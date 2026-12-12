import test from 'node:test';
import assert from 'node:assert/strict';
import { pointerPan, minimapMoveCommand, movementAim } from '../dist/controls.js';
import { miniToMap } from '../dist/minimap.js';
import { bindPress, createJoystick, skillTap } from '../dist/touch.js';

test('pointerPan smoothsteps each half of the viewport, saturates and yields to reach', () => {
  assert.deepEqual([-5, 0, 75, 100, 125, 200, 250].map(y => pointerPan(y, 200)),
    [-1, -1, -.15625, 0, .15625, 1, 1]);
  assert.equal(pointerPan(150, 200, { maxOffset: 6 }), 3);
  assert.equal(pointerPan(0, 200, { maxOffset: 6, reach: true }), 0);
  assert.equal(pointerPan(0, 0), 0);
  assert.equal(pointerPan(NaN, 200), 0);
});

const rect = { left: 30, top: 10, width: 200, height: 100 };
function move(x, y, button = 2, pointerType = 'mouse', bounds = rect) {
  return minimapMoveCommand({ clientX: x, clientY: y, button, pointerType }, bounds, miniToMap);
}

test('minimap right down uses CSS coordinates and the existing map margins', () => {
  assert.deepEqual(move(130, 60), { type: 'move', x: 0, y: 0 });
  assert.deepEqual(move(80, 85), { type: 'move', ...miniToMap(25, 75, 100) });
  assert.deepEqual(move(230, 10), { type: 'move', ...miniToMap(100, 0, 100) });
});

test('only an in-bounds mouse right click can produce a move command', () => {
  for (const args of [[80, 85, 0], [80, 85, 1], [80, 85, 2, 'touch'], [80, 85, 2, 'pen'], [80, 85, 2, ''],
    [29, 10], [130, 111], [NaN, 10], [30, 10, 2, 'mouse', { ...rect, width: 0 }]]) {
    assert.equal(move(...args), null);
  }
});

function element(dataset = {}) {
  const listeners = new Map();
  return {
    dataset, style: {}, classList: { add() {}, remove() {}, toggle() {} },
    getBoundingClientRect: () => rect,
    setPointerCapture() {}, releasePointerCapture() {},
    addEventListener(type, fn) { listeners.set(type, fn); },
    fire(type, clientX, clientY, pointerId = 1) {
      listeners.get(type)({ pointerId, clientX, clientY, pointerType: 'touch', preventDefault() {} });
    }
  };
}

test('stick deadzone, short-axis travel, capture ownership and zero-size reset', () => {
  const root = element(), knob = element(), stick = createJoystick(root, knob);
  root.fire('pointerdown', 134, 60);
  assert.deepEqual(stick.vector, { x: 0, y: 0 });
  root.fire('pointermove', 135, 60);
  assert.equal(stick.vector.x, 5 / 34);
  root.fire('pointermove', 130, -50);
  root.fire('pointerup', 130, 60, 2);
  assert.deepEqual(stick.vector, { x: 0, y: -1 });
  assert.equal(knob.style.transform, 'translate(0.0px,-34.0px)');
  root.getBoundingClientRect = () => ({ ...rect, width: 0 });
  root.fire('pointermove', 30, 60);
  assert.deepEqual(stick.vector, { x: 0, y: 0 });
  root.fire('lostpointercapture');
  assert.equal(stick.pointerId, null);
});

function skillButton() {
  const el = element({ skill: '1' });
  const world = { player: { x: 0, y: 0 }, input: { x: -1, y: 0 }, entities: [] };
  let target;
  const results = [];
  bindPress(el, {
    drag(dx, dy) { target = { x: dx / 9, y: dy / 9 }; },
    cancel() { results.push('cancel'); },
    up() { results.push(movementAim(world, 1, target?.x, target?.y, 5)); }
  });
  return { el, results };
}

test('tap snapshots the stick while a deliberate drag overrides it and locks through jitter', () => {
  const root = element(), stick = createJoystick(root, element());
  const { el, results } = skillButton();
  root.fire('pointerdown', 180, 60, 2);
  el.fire('pointerdown', 100, 100);
  root.fire('pointermove', 30, 60, 2);
  el.fire('pointerup', 114, 100);
  assert.deepEqual(results, [{ x: 5, y: 0 }]);
  el.fire('pointerdown', 100, 100);
  el.fire('pointermove', 100, 64);
  el.fire('pointerup', 200, 100, 2);
  el.fire('pointermove', 101, 101);
  el.fire('pointerup', 100, 100);
  assert.deepEqual(results[1], { x: 0, y: -4 });
  assert.equal(skillTap, null);
  assert.equal(stick.pointerId, 2);
  stick.reset();
});

test('fast release uses the final point, including the visible cancel disc but excluding corners', () => {
  const { el, results } = skillButton();
  el.ownerDocument = { getElementById: id => id === 'aim-cancel' && {
    getBoundingClientRect: () => ({ left: 44, top: 62, width: 20, height: 20 })
  } };
  for (const [x, y] of [[54, 72], [64, 72], [45, 63]]) {
    el.fire('pointerdown', 90, 90);
    el.fire('pointerup', x, y);
  }
  assert.deepEqual(results, ['cancel', 'cancel', { x: -5, y: -3 }]);
});

test('cancel and lost capture discard the gesture exactly once', () => {
  const { el, results } = skillButton();
  for (const type of ['pointercancel', 'lostpointercapture']) {
    el.fire('pointerdown', 0, 0);
    el.fire('pointermove', 40, 40);
    el.fire(type);
    el.fire('pointerup', 40, 40);
  }
  assert.deepEqual(results, ['cancel', 'cancel']);
});
