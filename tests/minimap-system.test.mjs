import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, World } from '../dist/sim.js';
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
    c[name] = (...args) => calls.push({
      name, args, alpha: c.globalAlpha, dash: c.dash, offset: c.lineDashOffset,
      fill: c.fillStyle, stroke: c.strokeStyle, width: c.lineWidth, font: c.font,
    });
  }
  return c;
}

function draw(world, markers, renderer = null) {
  const c = context(), previous = globalThis.document;
  try {
    globalThis.document = { createElement: () => ({ getContext: () => new Proxy({}, { get: () => () => {} }) }) };
    drawMinimap({ width: 172, getContext: () => c }, world, renderer, markers);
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
    const [track, progress] = calls('arc');
    near(track.args[4] - track.args[3], 2 * Math.PI);
    const [, , , start, end] = progress.args;
    near(end - start, Math.PI);
    assert.equal(calls('fillText')[0].args[0], label);
    near(campMarker({ ...camp, respawnTotal: 4 * respawnIn }, 172, time).respawnProgress, .75);
    assert.equal(campMarker({ ...camp, respawnIn: NaN }, 172, time).respawnProgress, null);
  }
});

test('ordinary camps draw an empty track initially and use a smaller countdown near spawn', () => {
  const world = new World({ noBots: true });
  const normal = world.camps.find(camp => camp.variant === 'mossback');
  const epic = world.camps.find(camp => camp.variant === 'abyss_drake');
  const initial = draw({ time: world.time, camps: [normal] });
  assert.equal(initial('arc').length, 1);
  assert.equal(initial('fillText').length, 0);
  world.time = 15;
  const soon = draw({ time: world.time, camps: world.camps.filter(camp => camp.id === normal.id || camp.id === epic.id) });
  const [ordinaryLabel, epicLabel] = soon('fillText');
  assert.equal(ordinaryLabel.args[0], '10');
  assert.equal(ordinaryLabel.font, '700 7px system-ui,sans-serif');
  assert.equal(epicLabel.args[0], '1:45');
  assert.equal(epicLabel.font, '700 9px system-ui,sans-serif');
  world.time = 25;
  world._spawnCamp(world._camps.find(camp => camp.id === normal.id));
  const spawned = world.camps.find(camp => camp.id === normal.id);
  assert.equal(spawned.alive, true);
  assert.equal(draw({ time: world.time, camps: [spawned] })('fillText').length, 0);
});

test('tower drawing follows protection changes when the outer tower is destroyed', () => {
  const world = new World();
  const [outer, inner] = world.entities.filter(e => e.type === 'tower' && e.team === 'red' && e.lane === 'mid');
  const markers = () => draw({ entities: [outer, inner] });
  const before = markers();
  assert.equal(before('strokeRect').length, 1);
  assert.equal(before('strokeRect')[0].alpha, 1);
  near(before('strokeRect')[0].args[0], mapToMini(inner.x, inner.y, 172).x - 3.3);
  assert.equal(before('fillRect').filter(call => call.fill === '#f0483e').length, 1);
  const centers = before('fillRect').filter(call => call.fill === 'rgba(255, 255, 255, 0.85)');
  near(centers[0].args[3], centers[0].args[2]);
  assert.ok(centers[1].args[3] < centers[1].args[2]);

  world._damage(world.player, outer, 1e6, 'true');
  assert.equal(outer.alive, false);
  assert.equal(inner.protected, false);
  const after = markers();
  assert.equal(after('strokeRect').length, 1);
  near(after('strokeRect')[0].alpha, .45);
  near(after('strokeRect')[0].args[0], mapToMini(outer.x, outer.y, 172).x - 3.3);
  assert.equal(after('lineTo').length, 2);
  const [active] = after('fillRect').filter(call => call.fill === '#f0483e');
  near(active.args[0], mapToMini(inner.x, inner.y, 172).x - 3.3);
  assert.equal(active.alpha, 1);
});

test('crystal redraws as protected, attackable and destroyed in one match', () => {
  const world = new World({ noBots: true });
  const core = world.entities.find(e => e.type === 'core' && e.team === 'red');
  const towers = world.entities.filter(e => e.type === 'tower' && e.team === 'red' && e.lane === 'mid');
  const markers = () => draw({ entities: [core] });
  const { x, y } = mapToMini(core.x, core.y, 172);

  const locked = markers();
  assert.deepEqual(locked('stroke').map(c => [c.stroke, c.alpha]), [['#f0483e', 1]]);
  const [bar] = locked('fillRect');
  assert.ok(bar.args[2] > bar.args[3]);
  near(bar.args[0] + bar.args[2] / 2, x);
  near(bar.args[1] + bar.args[3] / 2, y);
  assert.equal(world._damage(world.player, core, 1e6, 'true'), 0);

  for (const tower of towers) world._damage(world.player, tower, 1e6, 'true');
  assert.equal(core.protected, false);
  const open = markers();
  assert.deepEqual(open('fill').map(c => c.fill), ['rgba(6, 10, 22, 0.85)', '#f0483e', '#ffffff']);
  near(open('moveTo')[1].args[1], y - 6.4);
  assert.equal(open('fillRect').length, 0);

  world._damage(world.player, core, 1e6, 'true');
  assert.equal(core.alive, false);
  assert.equal(world.winner, 'blue');
  const fallen = markers();
  assert.deepEqual(fallen('stroke').map(c => [c.stroke, c.alpha]), [['#f0483e', .45], ['#aeb8c9', 1]]);
  assert.equal(fallen('lineTo').length, 8);
  assert.equal(fallen('fillRect').length, 0);
});

test('cached grass polygons are drawn above the river and lanes', () => {
  const c = context(), previous = globalThis.document;
  try {
    globalThis.document = { createElement: () => ({ getContext: () => c }) };
    drawMinimap({ width: 173, getContext: context }, {});
  } finally {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
  const firstGrass = c.calls.findIndex(call => call.name === 'fill' && call.fill === '#2a6f33');
  assert.equal(c.calls.filter(call => call.name === 'fill' && call.fill === '#2a6f33').length, MAP.bushes.length);
  for (const color of ['#2f8fd6', '#d9c38a', '#c4ad76']) {
    const index = c.calls.findLastIndex(call => call.name === 'stroke' && call.stroke === color);
    assert.ok(index >= 0 && index < firstGrass, color);
  }
});

test('peeking into a bush uses team sight for units and their signals, with the frame underneath', () => {
  const world = new World({ noBots: true }), player = world.player;
  const enemy = world.entities.find(e => e.type === 'hero' && e.team === 'red');
  const minion = world._unit('minion', 'red', -56, -35, 'Enemy minion');
  world.entities = [player, enemy, minion];
  Object.assign(player, { x: -50, y: -35 });
  Object.assign(enemy, { x: -56, y: -35 });
  const { renderer, peek } = setup();
  renderer.viewCorners = () => [
    { x: renderer.camera.x - 4, y: -39 }, { x: renderer.camera.x + 4, y: -39 },
    { x: renderer.camera.x + 4, y: -31 }, { x: renderer.camera.x - 4, y: -31 },
  ];
  assert.ok(peek.begin(1, enemy));
  peek.step(.1);
  near(renderer.camera.x, enemy.x);

  world.time = 10;
  const signal = { x: enemy.x, y: enemy.y, t0: 10 };
  const ping = { ...signal, targetId: enemy.id };
  const alert = { ...signal, targetId: minion.id };
  const drawMarkers = (markers = { ping, alerts: [alert] }) =>
    draw({ player, entities: world.entities, time: world.time }, markers, renderer);
  const strokes = calls => calls('stroke').map(call => call.stroke);
  const fills = calls => calls('fillRect').map(call => call.fill);
  const pingStroke = 'rgb(255, 214, 130)';

  world._updateVisibility();
  assert.equal(enemy.inBush, 0);
  assert.equal(enemy.visibleTo.blue, false);
  const hidden = drawMarkers();
  assert.deepEqual(strokes(hidden), ['rgba(255,255,255,.85)', '#ffffff', 'rgba(120,255,140,.9)']);
  assert.deepEqual(fills(hidden), []);
  const ground = drawMarkers({ ping: signal, alerts: [signal] });
  assert.ok(strokes(ground).includes(pingStroke));
  assert.deepEqual(fills(ground), ['#fff1f1', '#fff1f1']);

  player.x = -56;
  player.y = -38;
  world._updateVisibility();
  assert.equal(player.inBush, enemy.inBush);
  assert.equal(enemy.visibleTo.blue, true);
  const revealed = drawMarkers();
  assert.equal(strokes(revealed)[1], '#ffaaa3');
  assert.equal(strokes(revealed).at(-1), pingStroke);
  assert.deepEqual(fills(revealed), ['#ff8a8a', '#fff1f1', '#fff1f1']);

  enemy.invisibleTimer = 1;
  const stealth = drawMarkers();
  assert.ok(!strokes(stealth).includes('#ffaaa3'));
  assert.ok(!strokes(stealth).includes(pingStroke));
  minion.alive = false;
  world.entities = [player, minion];
  assert.deepEqual(fills(drawMarkers()), []);
  assert.ok(!strokes(drawMarkers()).includes(pingStroke));
});

test('visible enemy, teammate and player have ordered sizes and team rims for either side', () => {
  for (const [team, opponent, allyRim, enemyRim] of [
    ['blue', 'red', '#c4e8ff', '#ffaaa3'],
    ['red', 'blue', '#ffaaa3', '#c4e8ff'],
  ]) {
    const hero = { type: 'hero', team, x: 0, y: 0 };
    const player = { ...hero };
    const enemy = { ...hero, team: opponent };
    const hidden = { ...enemy, visibleTo: { [team]: false } };
    const stealth = { ...enemy, invisibleTimer: 1 };
    const dead = { ...hero, alive: false };
    const calls = draw({ player, entities: [player, hidden, hero, dead, enemy, stealth] });
    const strokes = calls('stroke');
    assert.deepEqual(strokes.map(call => call.stroke), [enemyRim, allyRim, '#ffffff', 'rgba(120,255,140,.9)']);
    assert.ok(strokes[0].width < strokes[1].width);
    const radii = calls('arc').map(call => call.args[2]);
    assert.equal(radii.length, 7);
    [6.8, 5.4, 7.6, 6.2, 8.8, 7.4, 10.4].forEach((r, i) => near(radii[i], r));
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
  for (const call of calls('stroke')) near(call.alpha, .875);
  assert.equal(draw({ ...world, time: 12.4 })('stroke').length, 0);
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
  const ping = { x: 0, y: 0, t0: 50.8 };
  drawMinimapMarkers(c, {}, { now: 52, alerts, ping }, 172);
  for (const call of c.calls.filter(call => call.name === 'stroke')) near(call.alpha, .3);
  const bars = c.calls.filter(call => call.name === 'fillRect');
  assert.deepEqual(bars.map(v => v.args), [[85,75,2,6], [85,82,2,2]]);
  for (const call of bars) near(call.alpha, .25);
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
    assert.equal(expected.filter(c => c.name === 'arc').length, 6, 'three player arcs (backplate, body, outer rim) and three ping rings');
    const actualPlayer = expected.find(c => c.name === 'arc').args;
    const miniPlayer = mapToMini(player.x, player.y, size);
    near(actualPlayer[0], miniPlayer.x);
    near(actualPlayer[1], miniPlayer.y);
    const footprintStroke = expected.findIndex(call => call.name === 'stroke' && call.stroke === 'rgba(255,255,255,.85)');
    assert.ok(footprintStroke >= 0, 'camera footprint stroke is recorded');
    const footprintStart = expected.findLastIndex((call, index) => index < footprintStroke && call.name === 'beginPath');
    assert.ok(footprintStart >= 0, 'camera footprint path is recorded');
    const projected = expected.slice(footprintStart + 1, footprintStroke)
      .filter(call => call.name === 'moveTo' || call.name === 'lineTo');
    assert.equal(projected.length, 4, 'camera footprint has four corners');
    const corners = renderer.viewCorners();
    assert.ok(corners.some(c => c.x > MAP.bound + 3 || c.y < -MAP.bound - 3));
    projected.forEach((call, i) => {
      const p = mapToMini(corners[i].x, corners[i].y, size);
      near(call.args[0], p.x);
      near(call.args[1], p.y);
    });
    const suppressed = record(canvas => drawCanvasMinimap(canvas, world, renderer, null));
    assert.deepEqual(suppressed, record(canvas => drawMinimap(canvas, world, renderer, null)));
    assert.equal(suppressed.filter(c => c.name === 'arc').length, 3);
  }
});

test('red minimap rotates terrain, camera frame and map points but keeps countdowns upright', () => {
  const { x,y,variant,id }=MAP.camps.find(c=>c.variant==='star_colossus');
  const camps=[{x,y,variant,id,alive:false,respawnIn:100}];
  const world={camps, time:100};
  const frame=[{x:2,y:12},{x:3,y:12},{x:3,y:13},{x:2,y:13}];
  const red=draw(world,{ping:{x,y,t0:100}}, {viewSign:-1,viewCorners:()=>frame});
  const blue=draw(world,{ping:{x,y,t0:100}}, {viewCorners:()=>frame});
  assert.deepEqual(red('setTransform').map(c=>c.args),[[-1,0,0,-1,172,172],[1,0,0,1,0,0]]);
  for (const prop of ['arc','fillText']) {
    assert.ok(red(prop).length>0);
    const a=red(prop)[0].args, b=blue(prop)[0].args;
    if (prop==='fillText') { assert.equal(a[0],b[0]); near(a[1]+b[1],172); }
    else { near(a[0]+b[0],172); near(a[1]+b[1],172); }
  }
  const a=red('moveTo').at(-1).args, b=blue('moveTo').at(-1).args;
  near(a[0]+b[0],172); near(a[1]+b[1],172);
});
