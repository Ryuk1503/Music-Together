import { EventEmitter } from 'node:events';
import assert from 'node:assert/strict';
import test from 'node:test';
import { controlsRoom, subscribeToSession } from './roomSession.js';

class Socket extends EventEmitter {
  connected = true;
  active = true;
  joins = [];
  timeout() {
    return { emit: (name, payload, cb) => this.joins.push({ name, payload, cb }) };
  }
}

test('transport errors preserve the room subscription and password until reconnect', () => {
  const s = new Socket();
  const events = [];
  const payload = { roomId: 'abc', password: 'test' };
  const stop = subscribeToSession(s, payload, () => events.push('joined'), assert.fail, () => events.push('retry'));
  s.joins[0].cb(null, { success: true });
  s.connected = false;
  s.emit('disconnect', 'transport close');
  s.emit('connect_error', new Error('offline'));
  s.connected = true;
  s.emit('connect');
  assert.deepEqual(s.joins[1].payload, payload);
  s.joins[1].cb(null, { success: true });
  assert.deepEqual(events, ['joined', 'retry', 'retry', 'joined']);
  stop();
  assert.equal(s.listenerCount('disconnect'), 0);
  assert.equal(s.listenerCount('connect_error'), 0);
  assert.equal(s.listenerCount('connect'), 0);
});

test('terminal disconnect, rejected session and missing room exit instead of retrying forever', () => {
  for (const failure of ['disconnect', 'connect_error', 'missing']) {
    const s = new Socket();
    const errors = [];
    const stop = subscribeToSession(s, {}, assert.fail, message => errors.push(message), assert.fail);
    if (failure === 'missing') s.joins[0].cb(null, { success: false, error: 'Room not found' });
    else {
      s.connected = s.active = false;
      s.emit(failure, 'io server disconnect');
    }
    assert.equal(errors.length, 1);
    stop();
  }
});

test('only the controlling tab can seek, including after transfer to a sibling tab', () => {
  const room = { hostId: 'one', hostSocketId: 'first' };
  const tab = { id: 'second' };
  assert.equal(controlsRoom(room, tab, 'one'), false);
  room.hostSocketId = null;
  assert.equal(controlsRoom(room, tab, 'one'), false);
  room.hostSocketId = 'second';
  assert.equal(controlsRoom(room, tab, 'one'), true);
});
