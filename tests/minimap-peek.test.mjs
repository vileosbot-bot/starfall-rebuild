import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { MAP, World } from '../dist/sim.js';
import { Renderer } from '../dist/render.js';
import { miniToMap, createMinimapPeek } from '../dist/minimap.js';
import { minimapMoveCommand, pointerPan } from '../dist/controls.js';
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
  section('let pointerY=', 'bindCanvas(canvas);'),
  'bindCanvas(canvas);',
  section('function followHero(', 'function setKillBannerVisible('),
  section("window.addEventListener('keydown',e=>{", "window.addEventListener('keyup'"),
].join('\n');
const draw = section('if(drawBattle){', 'if(moveRipples.size)');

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

function setup(press = {}) {
  const map = element(), stick = element(), canvas = element(), window = element();
  const elements = { '#minimap': map, '#joystick': stick, '#joystick-knob': element(), '#camera-zoom': element() };
  const renderer = Object.assign(Object.create(Renderer.prototype), {
    camera: {x:0,y:0}, bound: 57.5, screenToWorld: (x, y) => ({ x, y }),
  });
  const moves = [];
  const state = {
    window, canvas, renderer, displayOptions:{quality:"high"}, fps:60, minimapMoveCommand, pointerPan, aimDragging:false, $: id => elements[id], createJoystick, miniToMap,
    document: { hidden: false }, stepDelayedShakes() {},
    world: { player: { alive: true } }, screen: 'battle', pressed: new Set(), peek: createMinimapPeek(renderer),
    battleState: () => ({ isOver: false, inputBlocked: false }),
    modalType: null, aimSlot: null, flashAim: false, pickEntityAt: () => null,
    command(cmd) { moves.push(cmd.type); return { ok: true }; }, showMoveRipple() {},
    joystick: null, joystickVector: {}, lastPointerType: '', pointer: {}, pointerSeen: false,
    interruptBattleSampling() {}, drawBattle: true, battleDisplayDirty: false,
  };
  runInNewContext(handlers, state);
  map.fire('pointerdown', 1, press);
  assert.ok(renderer.manualTime > 3.5, 'stationary hold outlasts the default pan timeout');
  return { state, renderer, map, stick, canvas, moves, key: key => window.fire('keydown', 2, { key }) };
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
    const { map, renderer, state } = setup();
    map.fire(type, 2);
    assert.ok(renderer.manualTime > 0);
    map.fire(type);
    assert.equal(renderer.manualTime, 0);
    map.fire('pointerdown', 3);
    map.fire('lostpointercapture', 1);
    map.fire('pointermove', 3, { clientX: 25 });
    state.peek.step(.1);
    assert.ok(renderer.camera.x < 0 && renderer.manualTime > 0);
  });
}

test('mouse left hold suppresses camera follow until release, then follows on the next draw', () => {
  const { map, state, renderer } = setup({ pointerType: 'mouse', button: 0 });
  const noop = () => {};
  Object.assign(renderer, {
    frame: 0, decorations: [],
    riverMarks: [],
    vfx: {
      update: noop,
      visualPos: unit => ({ x: unit.x, y: unit.y, lift: 0, vanished: false, alpha: 1, active: false }),
    },
    width: 100, height: 100, originX: 50, originY: 50, scale: 1, dpr: 1, worldExtent: 64,
    cameraShake: { offset: { x: 0, y: 0 } },
    ctx: new Proxy({ createRadialGradient: () => ({ addColorStop: noop }) }, {
      get: (ctx, key) => ctx[key] ?? noop,
    }),
    _stepShake: noop, _drawVfxGround: noop, _drawVfxAir: noop, _drawFloatingTexts: noop,
  });
  Object.assign(state.world.player, { x: 0, y: 1.65 });
  assert.deepEqual(renderer.camera, { x: 0, y: 0 });
  const dt = .1;
  const view = miniToMap(75, 50, 100).x * (1 - Math.exp(-14 * dt));
  state.peek.step(dt);
  for (let i = 0; i < 40; i++) renderer.draw(state.world, { dt });
  assert.equal(renderer.manualTime, Infinity);
  assert.ok(Math.abs(renderer.camera.x - view) < 1e-9);

  map.fire('pointerup', 1, { pointerType: 'mouse', button: 0 });
  assert.equal(state.peek.pointerId, null);
  assert.equal(renderer.manualTime, 0);
  assert.equal(state.peek.step(dt), false);
  renderer.draw(state.world, { dt });
  assert.ok(Math.abs(renderer.camera.x - view * Math.exp(-9 * dt)) < 1e-9);
  assert.equal(renderer.camera.y, 0);
});

test('explicit follow cancels the gesture even before release', () => {
  const { map, renderer, key } = setup();
  key('c');
  map.fire('pointermove');
  assert.equal(renderer.manualTime, 0);
});

test('the app steps peek before drawing and forwards world markers', () => {
  assert.match(app, /peek\s*\?\?=createMinimapPeek\(renderer\)/);
  assert.match(app, /drawMinimap\(minimap,world,renderer,\{now:world.time,ping:world.ping,alerts:world.alerts\}\)/);
  const { state, renderer } = setup();
  const draws = [];
  renderer.draw = (_, options) => draws.push([renderer.camera.x, options.dt]);
  Object.assign(state, { frozen:true, renderTime:.1, aim:null, settings:{}, alpha:1 });
  runInNewContext(draw, state);
  state.frozen = false;
  state.renderTime = .25;
  runInNewContext(draw, state);
  assert.deepEqual(draws[0], [0, 0]);
  assert.ok(Math.abs(draws[1][0] - miniToMap(75,50,100).x * (1-Math.exp(-1.4))) < 1e-9);
  assert.equal(draws[1][1], .1);
});

test('right click moves quietly without capturing the map or stealing a peek', () => {
  assert.match(app, /minimapMoveCommand\(e,minimap.getBoundingClientRect\(\),viewedMiniToMap\)/);
  const { state, map, renderer } = setup();
  const calls = [], ripples = [];
  state.command = (cmd, options) => { calls.push([cmd, options.quiet]); return {ok:calls.length===1}; };
  state.showMoveRipple = cmd => ripples.push(cmd);
  map.setPointerCapture = () => assert.fail('right click captured');
  map.getBoundingClientRect = () => ({left:10,top:20,width:200,height:100});
  const click = () => map.fire('pointerdown', 2, {button:2,pointerType:'mouse',clientX:160,clientY:45});
  click();
  assert.equal(state.peek.pointerId, 1);
  assert.deepEqual(calls, [[{type:'move', ...miniToMap(75,25,100)}, true]]);
  assert.deepEqual(ripples, [calls[0][0]]);
  map.fire('pointerup', 2);
  assert.equal(state.peek.pointerId, 1);
  map.fire('pointerup');
  click();
  assert.equal(calls.length, 2);
  assert.equal(ripples.length, 1);
  state.battleState = () => ({inputBlocked:true});
  click();
  assert.equal(calls.length, 2);
  assert.equal(state.peek.pointerId, null);
  assert.equal(renderer.manualTime, 0);
  let prevented = false;
  map.fire('contextmenu', 2, {preventDefault(){prevented=true;}});
  assert.ok(prevented);
});

test('right-clicking the padded edge clamps both the move command and ripple', () => {
  const { state, map, renderer } = setup();
  map.fire('pointerup');
  const world = new World({ noBots: true });
  const orders = [], ripples = [];
  state.world = world;
  state.command = order => { orders.push(order); return world.command(order); };
  state.showMoveRipple = order => ripples.push(order);
  map.getBoundingClientRect = () => ({ left: 10, top: 20, width: 200, height: 100 });
  map.fire('pointerdown', 2, { button: 2, pointerType: 'mouse', clientX: 208, clientY: 21 });
  assert.deepEqual(orders, [{ type: 'move', x: MAP.bound, y: -MAP.bound }]);
  assert.deepEqual(ripples, orders);
  assert.deepEqual(world.player.moveTarget, { x: 56.6, y: -56.6 });
  assert.equal(state.peek.pointerId, null);
  assert.equal(renderer.manualTime, 0);
});

test('mouse pan uses viewport-local CSS pixels and yields to reach and touch', () => {
  assert.match(app, /pointerPan\(pointerY,pointerHeight,/);
  const { state, renderer, canvas, map } = setup();
  map.fire('pointerup');
  const offsets = [];
  renderer.draw = (_, options) => offsets.push(options.panY);
  Object.assign(state, {frozen:false, renderTime:.1, aim:null, settings:{}, alpha:1});
  canvas.getBoundingClientRect = () => ({left:30,top:40,width:300,height:200});
  canvas.fire('pointermove', 2, {pointerType:'mouse',clientY:90});
  runInNewContext(draw, state);
  state.aim = {castType:'position'};
  runInNewContext(draw, state);
  state.aim = null;
  canvas.fire('pointerdown', 3);
  runInNewContext(draw, state);
  assert.deepEqual(offsets, [-.5, 0, 0]);
});

test('middle mouse is ignored and pen barrel press peeks on a rectangular map', () => {
  const { map, state, renderer, moves } = setup();
  map.fire('pointerup');
  const captures = [];
  map.setPointerCapture = id => captures.push(id);
  map.getBoundingClientRect = () => ({left:10, top:20, width:200, height:100});
  map.fire('pointerdown', 2, {pointerType:'mouse', button:1});
  assert.equal(state.peek.pointerId, null);
  map.fire('pointerdown', 3, {pointerType:'pen', button:2, clientX:160, clientY:45});
  assert.deepEqual(captures, [3]);
  assert.deepEqual(moves, []);
  state.peek.step(10);
  assert.deepEqual(renderer.camera, miniToMap(.75, .25, 1));
  map.fire('pointermove', 3, {pointerType:'pen', clientX:60, clientY:95});
  state.peek.step(10);
  assert.deepEqual(renderer.camera, miniToMap(.25, .75, 1));
});

test('red side click-to-move and drag peek use the same mirrored minimap point', () => {
  const { state,map,renderer }=setup();
  map.fire('pointerup');
  renderer.viewSign=-1;
  let move;
  state.command=cmd=>{move=cmd;return {ok:true};};
  map.fire('pointerdown',2,{button:2,pointerType:'mouse',clientX:75,clientY:25});
  const point = miniToMap(25,75,100);
  assert.deepEqual(move,{type:'move',...point});
  map.fire('pointerdown',3,{button:0,pointerType:'mouse',clientX:75,clientY:25});
  state.peek.step(1);
  assert.ok(Math.abs(renderer.camera.x-point.x)<.001);
  assert.ok(Math.abs(renderer.camera.y-point.y)<.001);
});
