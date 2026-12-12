const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { Server } = require('socket.io');
const { io: connect } = require('../../../client/node_modules/socket.io-client');
const jwt = require('jsonwebtoken');
const { setupSocket: productionSetup } = require('./handler');
const { getRoom, deleteRoom } = require('../utils/roomManager');

function setupSocket(io, options) {
  productionSetup(io, {
    ...options,
    originAllowed: () => true,
    authenticateSession: async socket => {
      const decoded = jwt.verify(socket.handshake.auth.token, process.env.JWT_SECRET);
      return { id: decoded.userId, username: decoded.username, token_hash: 'test-session', is_admin: !!decoded.isAdmin };
    },
  });
}

test('malformed socket payloads do not crash server and queue permissions/validation hold', { timeout: 8000 }, async t => {
  process.env.JWT_SECRET = 'sec-test';
  const server = http.createServer();
  const io = new Server(server);
  setupSocket(io, { artistMetadata: async () => null, prefetch: () => {} });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const sockets = [], roomIds = [];
  t.after(async () => {
    sockets.forEach(s => s.disconnect());
    await new Promise(resolve => io.close(resolve));
    roomIds.forEach(deleteRoom);
  });

  for (const username of ['Host', 'Member']) {
    const socket = connect(`http://127.0.0.1:${server.address().port}`, {
      transports: ['websocket'],
      auth: { token: jwt.sign({ userId: username, username }, process.env.JWT_SECRET) },
    });
    sockets.push(socket);
    await new Promise(resolve => socket.once('connect', resolve));
  }
  const [host, member] = sockets;
  const ack = (socket, event, data) => socket.timeout(2000).emitWithAck(event, data);

  // 1. Malformed null payloads and missing callbacks must not crash the server
  host.emit('room:create', null);
  host.emit('room:join', null);
  host.emit('room:join', { roomId: 'nonexistent' }); // no ack callback
  host.emit('player:seek', null);
  host.emit('queue:remove', null);
  host.emit('queue:move', null);
  host.emit('member:kick', null);
  host.emit('member:restrict', null);
  host.emit('member:transferHost', null);
  host.emit('chat:message', null);

  // 2. room:create validation
  assert.equal((await ack(host, 'room:create', { name: '' })).success, false);
  assert.equal((await ack(host, 'room:create', { name: 'a'.repeat(61) })).success, false);
  assert.equal((await ack(host, 'room:create', { name: 'Valid', password: 'p'.repeat(101) })).success, false);

  const created = await ack(host, 'room:create', { name: 'Security Room' });
  assert.equal(created.success, true);
  const roomId = created.room.id;
  roomIds.push(roomId);
  assert.equal((await ack(member, 'room:join', { roomId })).success, true);

  // 3. queue:add validation and sanitization
  assert.equal((await ack(host, 'queue:add', null)).success, false);
  assert.equal((await ack(host, 'queue:add', { videoId: 'bad-id' })).success, false);
  assert.equal(
    (await ack(host, 'queue:add', {
      videoId: 'aaaaaaaaaaa',
      title: 'Song 1',
      thumbnail: 'javascript:alert(1)',
      evilProp: 'injected',
    })).success,
    true
  );
  const song1 = getRoom(roomId).queue[0];
  assert.equal(song1.thumbnail, undefined);
  assert.equal(song1.evilProp, undefined);

  assert.equal((await ack(host, 'queue:add', { videoId: 'bbbbbbbbbbb', title: 'Song 2' })).success, true);
  assert.equal((await ack(host, 'queue:add', { videoId: 'ccccccccccc', title: 'Song 3' })).success, true);

  // 4. Restricted member cannot remove or move queue items
  assert.equal((await ack(host, 'member:restrict', { targetUserId: 'Member' })).success, true);
  assert.equal((await ack(member, 'queue:remove', { index: 1 })).success, false);
  assert.equal((await ack(member, 'queue:move', { fromIndex: 1, toIndex: 2 })).success, false);
  assert.equal(getRoom(roomId).queue.length, 3);

  // Host can still remove
  const room = getRoom(roomId);
  assert.equal((await ack(host, 'queue:remove', { index: 1 })).success, false, 'an old index alone is ambiguous');
  assert.equal((await ack(host, 'queue:remove', { index: 1, queueId: room.queue[1].queueId, queueVersion: room.queueVersion })).success, true);
  assert.equal(getRoom(roomId).queue.length, 2);
});
