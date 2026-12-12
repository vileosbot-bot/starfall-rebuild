import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { Renderer } from '../dist/render.js';
import { miniToMap } from '../dist/minimap.js';
import { createJoystick } from '../dist/touch.js';

// Run the app's input handlers without booting the menu, audio or animation loop.
const app = readFileSync(new URL('../dist/app.js', import.meta.url), 'utf8');
function section(start, end) {
  const a = app.indexOf(start), b = app.indexOf(end, a);
  assert.ok(a >= 0 && b > a, start);
  return app.slice(a, b);
}
const handlers = [
  section('function issueAt(', 'function moveVector('),
  section('function bindCanvas(', 'bindCanvas(canvas);'),
  'bindCanvas(canvas);',
  section('function followHero(', 'function setKillBannerVisible('),
  section("window.addEventListener('keydown',e=>{", "window.addEventListener('keyup'"),
].join('\n');

function element() {
  const listeners = new Map();
  return {
    style: {}, classList: { toggle() {} }, focus() {}, matches: () => false,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
    setPointerCapture() {}, releasePointerCapture() {},
    addEventListener(type, fn) { listeners.set(type, fn); },
    fire(type, pointerId = 1, extra = {}) {
      listeners.get(type)({ currentTarget: this, target: this, preventDefault() {},
        pointerId, pointerType: 'touch', clientX: 75, clientY: 50, ...extra });
    },
  };
}

function setup() {
  const map = element(), stick = element(), button = element(), canvas = element(), window = element();
  const elements = { '#minimap': map, '#joystick': stick, '#joystick-knob': element(), '#camera-follow': button };
  const renderer = Object.assign(Object.create(Renderer.prototype), {
    camera: {}, bound: 57.5, screenToWorld: (x, y) => ({ x, y }),
  });
  const moves = [];
  const state = {
    window, canvas, renderer, $: id => elements[id], createJoystick, miniToMap,
    world: { player: { alive: true } }, screen: 'battle', pressed: new Set(), panPointer: null,
    battleState: () => ({ isOver: false, inputBlocked: false }),
    modalType: null, aimSlot: null, flashAim: false, pickEntityAt: () => null,
    command(cmd) { moves.push(cmd.type); return { ok: true }; }, showMoveRipple() {},
    joystick: null, joystickVector: {}, lastPointerType: '', pointer: {}, pointerSeen: false,
  };
  runInNewContext(handlers, state);
  map.fire('pointerdown');
  assert.ok(renderer.manualTime > 3.5, 'stationary hold outlasts the default pan timeout');
  return { state, renderer, map, stick, button, canvas, moves, key: key => window.fire('keydown', 2, { key }) };
}

test('moving the hero preserves a held minimap view', () => {
  const { state, renderer, stick, canvas, moves, key } = setup();
  const camera = { ...renderer.camera };
  canvas.fire('pointerdown', 2, { pointerType: 'mouse', button: 2 });
  assert.ok(renderer.manualTime > 0);
  canvas.fire('pointerdown', 3);
  assert.deepEqual(moves, ['move', 'move']);
  assert.ok(renderer.manualTime > 0);
  stick.fire('pointerdown', 4);
  assert.ok(state.joystickVector.x > 0);
  assert.ok(renderer.manualTime > 0);
  for (const k of ['w', 'a', 's', 'd', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) {
    key(k);
    assert.ok(state.pressed.has(k.toLowerCase()));
    assert.ok(renderer.manualTime > 0, k);
  }
  assert.deepEqual(renderer.camera, camera);
});

for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  test(type + ' ends even a short peek only for its owning pointer', () => {
    const { map, renderer } = setup();
    map.fire(type, 2);
    assert.ok(renderer.manualTime > 0);
    map.fire(type);
    assert.equal(renderer.manualTime, 0);
    map.fire('pointerdown', 3);
    map.fire('lostpointercapture', 1);
    map.fire('pointermove', 3, { clientX: 25 });
    assert.ok(renderer.camera.x < 0 && renderer.manualTime > 0);
  });
}

test('explicit follow cancels the gesture even before release', () => {
  for (const via of ['button', 'keyboard']) {
    const { map, renderer, key, button } = setup();
    if (via === 'button') button.fire('click');
    else key('c');
    map.fire('pointermove');
    assert.equal(renderer.manualTime, 0, via);
  }
});
