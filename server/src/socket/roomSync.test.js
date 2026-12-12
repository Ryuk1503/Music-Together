const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const { Server } = require('socket.io');
const { io: connect } = require('../../../client/node_modules/socket.io-client');
const { setupSocket } = require('./handler');
const { getRoom, deleteRoom } = require('../utils/roomManager');

const ack = (socket, event, ...args) => socket.timeout(2500).emitWithAck(event, ...args);
const song = (letter = 'a') => ({ videoId: letter.repeat(11), title: letter, duration: '1:00' });
const add = (socket, letter) => ack(socket, 'queue:add', song(letter));

async function session(t, options = {}) {
  // Avoid flooding the test runner pipe with per-socket activity on Windows.
  t.mock.method(console, 'log', () => {});
  const server = http.createServer();
  const io = new Server(server);
  const sockets = [];
  const ids = [];
  setupSocket(io, {
    originAllowed: () => true,
    authenticateSession: async socket => ({ id: socket.handshake.auth.user, username: socket.handshake.auth.user }),
    artistMetadata: async () => null, persistPlayback: async () => {}, recommend: async () => [],
    ...options,
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    sockets.forEach(socket => socket.disconnect());
    await new Promise(resolve => io.close(resolve));
    ids.forEach(deleteRoom);
  });
  const client = async user => {
    const socket = connect('http://127.0.0.1:' + server.address().port, {
      transports: ['websocket'], auth: { user }, reconnection: false,
    });
    sockets.push(socket);
    await once(socket, 'connect');
    return socket;
  };
  const create = async socket => {
    const result = await ack(socket, 'room:create', { name: 'Music' });
    ids.push(result.room.id);
    return result.room.id;
  };
  const host = await client('host');
  const guest = await client('guest');
  const roomId = await create(host);
  const join = socket => ack(socket, 'room:join', { roomId });
  await join(guest);
  return { host, guest, roomId, client, create, join, room: getRoom(roomId) };
}

test('a burst of joins is acknowledged without broadcasting one lobby update per client', { timeout: 6000 }, async t => {
  const { host, client, join, room } = await session(t);
  const viewers = await Promise.all(Array.from({ length: 12 }, (_, i) => client('viewer' + i)));
  let updates = 0;
  host.on('rooms:updated', () => updates++);
  const notified = once(host, 'rooms:updated');
  const replies = await Promise.all(viewers.map(join));
  assert.ok(replies.every(reply => reply.success));
  assert.equal(room.members.size, 14);
  await notified;
  // A round trip drains notifications already queued on this transport.
  await ack(host, 'player:sync');
  assert.ok(updates >= 1 && updates < viewers.length, 'coalesce lobby invalidations');
});

test('two clients editing the same occurrence cannot remove or move the next duplicate', { timeout: 6000 }, async t => {
  const { host, guest, join, room } = await session(t);
  for (const letter of 'abbc') await add(host, letter);
  const { queue, queueVersion } = (await join(host)).playbackState;
  assert.notEqual(queue[1].queueId, queue[2].queueId);
  const target = { index: 1, queueId: queue[1].queueId, queueVersion };
  const results = await Promise.all([host, guest].map(socket => ack(socket, 'queue:remove', target)));
  assert.equal(results.filter(result => result.success).length, 1);
  assert.ok(results.some(result => result.code === 'STALE_QUEUE'));
  assert.equal(room.queue[1].queueId, queue[2].queueId);
  const move = { ...target, queueId: queue[2].queueId, fromIndex: 1, toIndex: 2 };
  assert.equal((await ack(guest, 'queue:move', move)).code, 'STALE_QUEUE');
  assert.equal((await ack(guest, 'queue:move', { ...move, queueVersion: room.queueVersion })).success, true);
  assert.equal(room.queue[2].queueId, queue[2].queueId);
});

test('old controls and duplicate ended cannot apply to a new play of the same video', { timeout: 6000 }, async t => {
  const { host, guest, room } = await session(t);
  await add(host, 'a');
  await add(guest, 'a');
  await add(guest, 'b');
  const old = { videoId: song().videoId, playbackId: room.playbackId };
  host.emit('player:ended', old);
  host.emit('player:ended', old);
  assert.equal((await ack(host, 'player:seek', { ...old, currentTime: 42 })).success, false);
  assert.notEqual(room.playbackId, old.playbackId);
  assert.equal((await ack(guest, 'player:pause', old)).success, false);
  assert.equal(room.currentIndex, 1);
  assert.equal(room.isPlaying, true);
  assert.ok(room.currentTime < 1);
  await ack(guest, 'player:pause', { playbackId: room.playbackId });
  assert.equal((await ack(guest, 'player:play', old)).success, false);
  assert.equal(room.isPlaying, false);
});

test('second host tab gains control only when the controlling socket leaves', { timeout: 6000 }, async t => {
  const { host, client, join, room } = await session(t);
  await add(host, 'a');
  const second = await client('host');
  assert.equal((await join(second)).room.hostSocketId, host.id);
  const seek = { playbackId: room.playbackId, currentTime: 27 };
  assert.equal((await ack(second, 'player:seek', seek)).success, false);
  const changed = once(second, 'room:hostChanged');
  host.disconnect();
  assert.equal((await changed)[0].hostSocketId, second.id);
  assert.equal((await ack(second, 'player:seek', seek)).success, true);
  assert.equal(room.currentTime, 27);
});

test('last track stops at the inferred end, replay starts a fresh occurrence', { timeout: 6000 }, async t => {
  const { host, room } = await session(t);
  await ack(host, 'player:toggleAutoplay');
  await add(host, 'a');
  const playbackId = room.playbackId;
  await ack(host, 'player:seek', { playbackId, currentTime: 15 });
  room.lastSyncedAt -= 45000;
  host.emit('player:ended', { playbackId });
  const stopped = await ack(host, 'player:sync');
  assert.equal(stopped.isPlaying, false);
  assert.ok(stopped.currentTime >= 60 && stopped.currentTime < 61);
  await ack(host, 'player:play', { playbackId });
  assert.notEqual(room.playbackId, playbackId);
  assert.equal(room.currentTime, 0);
});

test('room clock advances at end even when host disconnects and ENDED never arrives', { timeout: 6000 }, async t => {
  const { host, guest, room } = await session(t);
  await ack(host, 'queue:add', { ...song('a'), duration: '60' });
  await add(host, 'b');
  // Drain earlier queue events before simulating the missed ENDED.
  await ack(guest, 'player:sync');
  const changed = once(guest, 'player:songChanged');
  const lost = once(guest, 'room:hostChanged');
  host.disconnect();
  await lost;
  room.lastSyncedAt -= 60000;
  assert.equal((await changed)[0].playbackState.currentIndex, 1);
});

for (const repeat of [true, false]) {
  test('sleep ends the room before ' + (repeat ? 'repeat' : 'stopping the final track'), { timeout: 6000 }, async t => {
    const { host, guest, room } = await session(t);
    await add(host, 'a');
    if (repeat) await ack(host, 'player:cycleMode');
    else await ack(host, 'player:toggleAutoplay');
    const target = { playbackId: room.playbackId, enabled: true };
    assert.equal((await ack(guest, 'room:sleepAfterTrack', target)).success, false);
    assert.equal((await ack(host, 'room:sleepAfterTrack', target)).success, true);
    const ended = once(guest, 'room:ended');
    host.emit('player:ended', target);
    await ended;
    assert.equal(getRoom(room.id), null);
  });
}

test('late playlist query cannot pull a user out of their new room', { timeout: 6000 }, async t => {
  const started = Promise.withResolvers();
  const pending = Promise.withResolvers();
  const { host, guest, create } = await session(t, {
    loadPlaylist: () => { started.resolve(); return pending.promise; },
  });
  const other = await create(guest);
  const response = ack(host, 'room:create', { fromPlaylist: true, requestId: 'playlist' });
  await started.promise;
  assert.equal((await ack(host, 'room:join', { roomId: other })).success, true);
  pending.resolve([{ rows: [song()] }, { rows: [] }]);
  assert.equal((await response).success, false);
  assert.equal(getRoom(other).members.has(host.id), true);
});
