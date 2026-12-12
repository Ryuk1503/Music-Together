import test from 'node:test';
import assert from 'node:assert/strict';
import { seekHandlers } from './useSeekBar.js';

function setup() {
  const gesture = { current: null };
  const sent = [];
  let preview;
  const handlers = id => seekHandlers(gesture, p => { preview = p; }, id, 200, t => sent.push(t));
  return { handlers, sent, preview: () => preview };
}

const pointer = { isPrimary: true, button: 0, pointerId: 4, currentTarget: {} };
const position = value => ({ target: { value } });

test('drag previews locally across renders and commits once, even when released outside', () => {
  const { handlers, sent, preview } = setup();
  const down = handlers('track-1');
  down.onPointerDown(pointer);
  for (let i = 1; i <= 80; i++) down.onChange(position(i));
  assert.equal(preview().seconds, 160);
  assert.deepEqual(sent, []);
  const up = handlers('track-1');
  up.onPointerUp(pointer);
  up.onLostPointerCapture();
  assert.deepEqual(sent, [160]);
  assert.equal(preview(), null);
});

test('cancel, lost permissions and changing to a new play of the same track discard the draft', () => {
  const { handlers, sent } = setup();
  for (const id of [null, 'play-2', 'play-1']) {
    const h = handlers('play-1');
    h.onPointerDown(pointer);
    h.onChange(position(25));
    if (id === 'play-1') h.onPointerCancel();
    handlers(id).onPointerUp(pointer);
  }
  assert.deepEqual(sent, []);
});

test('keyboard repeat commits on keyup and independent accessibility changes work', () => {
  const { handlers, sent } = setup();
  const h = handlers('play-1');
  for (const n of [10, 11, 12]) {
    h.onKeyDown({ key: 'ArrowRight' });
    h.onChange(position(n));
  }
  assert.deepEqual(sent, []);
  h.onKeyUp({ key: 'ArrowRight' });
  h.onChange(position(0));
  assert.deepEqual(sent, [24, 0]);
});
