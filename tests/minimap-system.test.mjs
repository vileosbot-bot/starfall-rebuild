import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../dist/sim.js';
import { Renderer, drawMinimap as drawCanvasMinimap } from '../dist/render.js';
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
    'fill','stroke','fillRect','strokeRect','strokeText','fillText']) {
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
    assert.ok(peek.begin(0, { x: 100, y: -24 }));
    for (const dt of [0, -1, NaN, Infinity]) assert.equal(peek.step(dt), false);
    assert.deepEqual(renderer.camera, { x: 2, y: -4 });
    for (let i = 0; i < frames; i++) peek.step(.1 / frames);
    near(renderer.camera.x, 2 + (MAP.bound - 2) * (1 - Math.exp(-1.4)));
    near(renderer.camera.y, -4 - 20 * (1 - Math.exp(-1.4)));
  }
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


test('Canvas minimap entry points share terrain, markers, and the active camera footprint', t => {
  const originalDocument = globalThis.document;
  globalThis.document = { createElement: () => ({ getContext: () => new Proxy({}, { get: () => () => {} }) }) };
  t.after(() => {
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
  });
  const renderer = Object.assign(Object.create(Renderer.prototype), {
    bound: MAP.bound, camera: { x: 0, y: 0 }, manualTime: 0,
    cameraShake: { offset: { x: 0, y: 0 } },
    width: 844, height: 390, scale: 17, originX: 422, originY: 198.9,
  });
  renderer.panTo(54, -51);
  const player = { type: 'hero', team: 'blue', x: -47, y: 45 };
  const world = {
    time: 120.05, player, ping: { x: 0, y: 0, t0: 120 },
    alerts: [{ x: 4, y: 6, t0: 120 }],
    entities: [
      player, { type: 'tower', team: 'red', x: 40, y: -30, visibleTo: { blue: false } },
      { type: 'minion', team: 'blue', x: 0, y: -10 },
      { type: 'hero', team: 'red', x: 10, y: 10, invisibleTimer: 1 },
    ],
    camps: [{ variant: 'abyss_drake', x: 20, y: 20, respawnIn: 76 }],
  };
  for (const size of [140, 280]) {
    const record = draw => {
      const ctx = context();
      draw({ width: size, height: size, getContext: () => ctx });
      return ctx.calls;
    };
    const expected = record(canvas => drawMinimap(canvas, world, renderer));
    assert.deepEqual(record(canvas => renderer.drawMinimap(canvas, world)), expected);
    assert.deepEqual(record(canvas => drawCanvasMinimap(canvas, world, renderer)), expected);
    assert.ok(expected.some(c => c.name === 'fillText' && c.args[0] === '1:16'));
    assert.equal(expected.filter(c => c.name === 'arc').length, 5, 'two player rings and three ping rings');
    const actualPlayer = expected.find(c => c.name === 'arc').args;
    const miniPlayer = mapToMini(player.x, player.y, size);
    near(actualPlayer[0], miniPlayer.x);
    near(actualPlayer[1], miniPlayer.y);
    const projected = expected.filter(call => call.name === 'moveTo' || call.name === 'lineTo').slice(-4);
    const corners = renderer.viewCorners();
    assert.ok(corners.some(c => c.x > MAP.bound + 3 || c.y < -MAP.bound - 3));
    projected.forEach((call, i) => {
      const p = mapToMini(corners[i].x, corners[i].y, size);
      near(call.args[0], p.x);
      near(call.args[1], p.y);
    });
    const suppressed = record(canvas => drawCanvasMinimap(canvas, world, renderer, null));
    assert.deepEqual(suppressed, record(canvas => drawMinimap(canvas, world, renderer, null)));
    assert.equal(suppressed.filter(c => c.name === 'arc').length, 2);
  }
});
