import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../dist/sim.js';
import { Renderer } from '../dist/render.js';
import { campMarker, createMinimapPeek, drawMinimap, drawMinimapMarkers, mapToMini } from '../dist/minimap.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

// Record the foreground separately from the cached terrain canvas.
function context() {
  const calls = [], stack = [];
  const c = { calls, globalAlpha: 1, lineDashOffset: 0, dash: [],
    save() {
      const { globalAlpha, lineDashOffset, dash, strokeStyle, fillStyle, lineWidth } = this;
      stack.push({ globalAlpha, lineDashOffset, dash, strokeStyle, fillStyle, lineWidth });
    },
    restore() { Object.assign(this, stack.pop()); },
    setLineDash(dash) { this.dash = dash; },
  };
  for (const name of ['setTransform','drawImage','beginPath','moveTo','lineTo','closePath','arc',
    'fill','stroke','fillRect','strokeText','fillText']) {
    c[name] = (...args) => calls.push({ name, args, alpha: c.globalAlpha, dash: c.dash, offset: c.lineDashOffset });
  }
  return c;
}

function draw(world, markers) {
  const c = context(), previous = globalThis.document;
  try {
    globalThis.document = { createElement: () => ({ getContext: () => new Proxy({}, { get: () => () => {} }) }) };
    drawMinimap({ width: 172, getContext: () => c }, world, null, markers);
  } finally {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
  return name => c.calls.filter(call => call.name === name);
}

test('live camp silhouettes and outer rings reach Canvas for all six variants', () => {
  for (const [variant, shape, rings, edges] of [
    ['mossback','diamond',0,3], ['glimwing','diamond',0,3],
    ['frost_golem','dot',1,0], ['ember_golem','dot',1,0],
    ['abyss_drake','triangle',1,2], ['star_colossus','diamond',2,3],
  ]) {
    const camp = { variant, alive: true, x: 0, y: 0 };
    assert.equal(campMarker(camp, 172).shape, shape);
    const calls = draw({ camps: [camp] });
    assert.equal(calls('stroke').length, 1 + rings);
    assert.equal(calls('lineTo').length, edges * (1 + rings));
    assert.equal(calls('arc').length, edges ? 0 : 1 + rings);
    if (rings === 2) near(calls('stroke')[2].alpha, .7);
  }
});

test('public camp snapshots use first spawn and later respawn durations separately', () => {
  const { id, variant, x, y } = MAP.camps.find(c => c.variant === 'star_colossus');
  for (const [time, respawnIn, label] of [[135,135,'2:15'], [400,105,'1:45']]) {
    const camp = Object.freeze({ id, variant, x, y, alive: false, respawnIn });
    const calls = draw({ time, camps: [camp] });
    const [, , , start, end] = calls('arc')[0].args;
    near(end - start, Math.PI);
    assert.equal(calls('fillText')[0].args[0], label);
    near(campMarker({ ...camp, respawnTotal: 4 * respawnIn }, 172, time).respawnProgress, .75);
    assert.equal(campMarker({ ...camp, respawnIn: NaN }, 172, time).respawnProgress, null);
  }
});

test('three-argument draw reads ping, projects player tether and animates two waves', () => {
  const ping = Object.freeze({ x: 0, y: 0, t0: 10 });
  const world = { time: 10.3, player: { x: -30, y: 0 }, ping };
  const calls = draw(world);
  assert.deepEqual(calls('moveTo')[0].args, Object.values(mapToMini(-30, 0, 172)));
  assert.deepEqual(calls('lineTo')[0].args, [86, 86]);
  assert.deepEqual(calls('stroke')[0].dash, [4, 3.5]);
  near(calls('stroke')[0].offset, -4.2);
  assert.deepEqual(calls('stroke')[2].dash, []);
  const arcs = calls('arc');
  assert.equal(arcs.length, 3);
  [6.75, 12.25, 5.6].forEach((r, i) => near(arcs[i].args[2], r));
  assert.equal(draw(world, null)('arc').length, 0);
  assert.equal(draw(world, { ping, now: 9 })('arc').length, 0);
  assert.equal(draw(world, { ping: { ...ping, fromX: 1, fromY: 0 } })('lineTo').length, 0);
});

test('alerts blink, fade and expire without leaking canvas state', () => {
  const alert = { kind: 'alert', x: 0, y: 0, t0: 50 };
  const alerts = [alert, { ...alert, kind: 'kill' }];
  for (const time of [50 + 1 / 6, 52.4]) assert.equal(draw({ time, alerts })('fillRect').length, 0);
  const c = context();
  c.globalAlpha = .6;
  c.fillStyle = 'blue';
  drawMinimapMarkers(c, {}, { now: 52, alerts }, 172);
  assert.deepEqual(c.calls.map(v => v.args), [[85,75,2,6], [85,82,2,2]]);
  for (const call of c.calls) near(call.alpha, .25);
  assert.equal(c.globalAlpha, .6);
  assert.equal(c.fillStyle, 'blue');
});

function setup() {
  const renderer = Object.assign(Object.create(Renderer.prototype), {
    bound: MAP.bound, camera: { x: 2, y: -4 }, manualTime: 0,
  });
  return { renderer, peek: createMinimapPeek(renderer) };
}

test('peek approaches at 14/s independently of frame subdivision and clamps before smoothing', () => {
  for (const frames of [1, 3, 6, 12]) {
    const { renderer, peek } = setup();
    renderer.camera.x = 25;
    assert.ok(peek.begin(0, { x: 100, y: -24 }));
    for (const dt of [0, -1, NaN, Infinity]) assert.equal(peek.step(dt), false);
    assert.deepEqual(renderer.camera, { x: 25, y: -4 });
    for (let i = 0; i < frames; i++) peek.step(.1 / frames);
    near(renderer.camera.x, 25 + (MAP.bound - 25) * (1 - Math.exp(-1.4)));
    near(renderer.camera.y, -4 - 20 * (1 - Math.exp(-1.4)));
  }
});

test('peek snaps beyond 45 units and still smooths at the threshold', () => {
  const atThreshold = setup();
  assert.ok(atThreshold.peek.begin(0, { x: 29, y: 32 }));
  atThreshold.peek.step(.01);
  near(atThreshold.renderer.camera.x, 2 + 27 * (1 - Math.exp(-.14)));
  near(atThreshold.renderer.camera.y, -4 + 36 * (1 - Math.exp(-.14)));

  const far = setup();
  assert.ok(far.peek.begin(0, { x: 29, y: 33 }));
  assert.deepEqual(far.renderer.camera, { x: 2, y: -4 });
  assert.equal(far.peek.step(0), false);
  far.peek.step(.01);
  assert.deepEqual(far.renderer.camera, { x: 29, y: 33 });
  assert.equal(far.renderer.manualTime, Infinity);
  assert.ok(far.peek.move(0, { x: 30, y: 33 }));
  far.peek.step(.01);
  near(far.renderer.camera.x, 29 + (1 - Math.exp(-.14)));
});

test('only owner may drag or release, stationary hold persists and follow cancels stale input', () => {
  const { renderer, peek } = setup();
  const point = { x: 10, y: 12 };
  assert.equal(peek.begin(1, { x: NaN, y: 0 }), false);
  assert.ok(peek.begin(1, point));
  assert.equal(peek.begin(2, point), false);
  assert.equal(peek.end(2), false);
  assert.equal(peek.move(2, point), false);
  assert.equal(peek.pointerId, 1);
  assert.ok(peek.move(1, { x: -10, y: 2 }));
  peek.step(5);
  near(renderer.camera.x, -10);
  assert.equal(renderer.manualTime, Infinity);
  assert.ok(peek.end(1));
  assert.equal(renderer.manualTime, 0);
  assert.equal(peek.step(.1), false);
  assert.ok(peek.begin(2, point));
  assert.ok(peek.cancel());
  assert.equal(peek.pointerId, null);
  assert.equal(peek.move(2, point), false);
  assert.equal(renderer.manualTime, 0);
});
