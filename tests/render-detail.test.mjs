import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_FRAME_DT, Renderer } from '../dist/render.js';
import { MAP } from '../dist/sim.js';
import { fieldUnitScale } from '../dist/models3d.js';
import { VfxController } from '../dist/vfx.js';

function recordingContext() {
  const calls = [], stack = [];
  const ctx = {
    globalAlpha: 1, dash: [], x: 0, y: 0, sx: 1, sy: 1,
    save() {
      const { globalAlpha, dash, x, y, sx, sy, fillStyle, strokeStyle, lineWidth,
        lineJoin, textAlign, textBaseline, font } = this;
      stack.push({ globalAlpha, dash, x, y, sx, sy, fillStyle, strokeStyle, lineWidth,
        lineJoin, textAlign, textBaseline, font });
    },
    restore() { Object.assign(this, stack.pop()); },
    setTransform(sx, _b, _c, sy, x, y) { Object.assign(this, { sx, sy, x, y }); },
    translate(x, y) { this.x += x * this.sx; this.y += y * this.sy; },
    scale(x, y) { this.sx *= x; this.sy *= y; },
    rotate() {},
    setLineDash(dash) { this.dash = dash; },
    beginPath() { this.oval = undefined; this.points = []; },
    closePath() {},
    moveTo(x, y) { this.points.push([x, y]); },
    lineTo(x, y) { this.points.push([x, y]); },
    arc(...args) { this.points.push(args); },
    ellipse(x, y, rx, ry, angle, start, end) {
      this.oval = {
        x: this.x + x * this.sx, y: this.y + y * this.sy,
        rx: rx * this.sx, ry: ry * this.sy, angle, start, end,
      };
    },
    fill() { record('fill', this.fillStyle, this.oval); },
    stroke() { record('stroke', this.strokeStyle, this.oval); },
    fillRect(...rect) { record('fillRect', this.fillStyle, rect); },
    strokeRect(...rect) { record('strokeRect', this.strokeStyle, rect); },
    fillText(...args) { record('fillText', this.fillStyle, args); },
    strokeText(...args) { record('strokeText', this.strokeStyle, args); },
    drawImage() {},
    createRadialGradient() { return { addColorStop() {} }; },
  };
  function record(kind, color, geometry) {
    const stroke = kind.startsWith('stroke');
    calls.push({ kind, color, geometry, alpha: ctx.globalAlpha,
      dash: stroke ? ctx.dash : [], width: stroke ? ctx.lineWidth : undefined,
      points: geometry === undefined ? ctx.points : undefined,
      font: kind.endsWith('Text') ? ctx.font : undefined,
      join: kind === 'strokeText' ? ctx.lineJoin : undefined });
  }
  return { ctx, calls };
}

function scene() {
  const { ctx, calls } = recordingContext();
  const vfx = new VfxController();
  const renderer = Object.assign(Object.create(Renderer.prototype), {
    ctx, vfx, terrain: {}, worldExtent: 68,
    width: 960, height: 540, scale: 24, dpr: 1, originX: 480, originY: 270,
    frame: 0, manualTime: 0, camera: { x: 0, y: 0 },
    cameraShake: { enabled: true, trauma: 0, time: 0 },
    decorations: [], riverMarks: [], riverFlow: [], previous: new Map(), fieldModels: new Map(),
    _drawVfxGround() {}, _drawVfxAir() {}, _drawFloatingTexts() {},
    _hero(c, e) { calls.push({ kind: 'hero', id: e.id, y: c.y, alpha: c.globalAlpha }); },
  });
  const player = {
    id: 1, x: 0, y: 0, type: 'hero', heroId: 'mage', team: 'blue',
    alive: true, hp: 500, maxHp: 1000, range: 7.5,
  };
  const world = { time: 0, player, entities: [player], events: [] };
  function draw(options) {
    calls.length = 0;
    renderer.draw(world, { dt: 0, ...options });
    return calls;
  }
  return { renderer, player, world, draw };
}

test('2D river motion skips unbaked caches on partial renderer instances', () => {
  const { ctx } = recordingContext();
  for (const cache of [{}, { riverFlow: [] }, { riverMarks: [] }]) {
    const renderer = Object.assign(Object.create(Renderer.prototype), cache);
    assert.doesNotThrow(() => renderer._drawRiverMotion(ctx));
    assert.equal(ctx.globalAlpha, 1);
  }
});

test('2D foreground grass reveals the living player and restores opacity after leaving', () => {
  const { renderer, player, world, draw } = scene();
  renderer.decorations = [
    { kind: 'bush', x: 0, y: 1, size: 1, seed: 4000, pts: [
      { x: -1, y: -.4 }, { x: 1, y: -.4 }, { x: 1, y: 2.4 }, { x: -1, y: 2.4 },
    ] },
    { kind: 'bush', x: 8, y: 1, size: 1, seed: 4001 },
  ];
  world.entities.push(
    { ...player, id: 2, x: 8, team: 'red', visibleTo: { blue: false } },
    { ...player, id: 3, x: 8, team: 'red', visibleTo: { blue: true } },
  );
  const blades = calls => calls.filter(c => c.kind === 'fill' && !c.geometry);
  const alpha = calls => new Set(blades(calls).map(c => c.alpha));
  const inside = draw();
  const grassIndex = inside.indexOf(blades(inside)[0]);
  assert.ok(grassIndex > inside.findIndex(c => c.kind === 'hero' && c.id === 1));
  const [nearPatch, farPatch] = renderer.decorations;
  const nearBlades = blades(inside).slice(0, nearPatch.blades.length);
  assert.ok(nearBlades.every(c => c.alpha > 0 && c.alpha < 1));
  assert.equal(blades(inside).length, nearPatch.blades.length + farPatch.blades.length);
  assert.ok(blades(inside).slice(nearPatch.blades.length).every(c => c.alpha === 1));
  for (const blade of nearPatch.blades) {
    assert.ok(blade.x >= -1 && blade.x <= 1 && blade.y >= -1.4 && blade.y <= 1.4);
  }
  for (const blade of farPatch.blades) {
    assert.ok(blade.x ** 2 + (blade.y / .85) ** 2 < 1);
  }
  assert.equal(inside.find(c => c.kind === 'hero' && c.id === 3).alpha, 1);
  assert.equal(inside.some(c => c.kind === 'hero' && c.id === 2), false);
  assert.ok(inside.filter(c => c.kind === 'strokeRect').every(c => c.alpha === 1));

  player.y = -.6;
  assert.ok([...alpha(draw())].some(a => a < 1), 'blades still overlap just outside the polygon');
  player.y = -5;
  const upright = draw();
  assert.deepEqual(alpha(upright), new Set([1]));
  for (const [i, pressed] of nearBlades.entries()) {
    const [root, tip] = [pressed.points[0], pressed.points[2]];
    const full = blades(upright)[i].points;
    assert.deepEqual(root, full[0]);
    assert.ok(root[1] - tip[1] < full[0][1] - full[2][1]);
  }
  player.y = 0;
  player.alive = false;
  assert.deepEqual(alpha(draw()), new Set([1]));
});

test('2D bush edge fades continuously and an elevated player clears the grass', () => {
  const { renderer, player, draw } = scene();
  renderer.decorations = [{
    kind: 'bush', x: 0, y: 1, size: 1,
    blades: [{ x: 0, y: 0, height: .9, lean: 0, phase: 0, color: '#4f7c3e' }],
  }];
  const grass = () => draw().find(c => c.color === '#4f7c3e');
  const samples = [0, 1, 1.15, 1.35, 1.65, 2].map(x => {
    player.x = x;
    return grass().alpha;
  });
  assert.ok(samples[0] < .5);
  for (let i = 2; i <= 4; i++) assert.ok(samples[i] > samples[i - 1]);
  assert.equal(samples[4], 1);
  player.x = 0;
  renderer.vfx.motions.set(player.id, { kind: 'leap', startX: 0, startY: 0,
    toX: 0, toY: 0, age: .35, dur: .7, peakY: 4.2 });
  assert.equal(grass().alpha, 1);
});

test('2D projected jungle wall fades and recovers without changing other draw state', () => {
  const { renderer, player, world, draw } = scene();
  function wall(x, y) {
    const pts = [[-2, -.8], [2, -.8], [1.7, .8], [-1.7, .8]];
    return { kind: 'wall', x, y, height: 1.5, pts,
      outline: pts.map(([dx, dy]) => ({ x: x + dx, y: y + dy })) };
  }
  renderer.decorations = [wall(0, -.2), wall(0, 1.5), wall(9, 1.5)];
  const opacities = calls => calls.filter(c => c.color === '#a3ad8c').map(c => c.alpha);
  // Renderer.draw clamps each frame to MAX_FRAME_DT; advance one second in capped frames.
  const drawOneSecond = () => {
    let calls;
    const steps = Math.ceil(1 / MAX_FRAME_DT);
    for (let i = 0; i < steps; i++) calls = draw({ dt: 1 / steps });
    return calls;
  };
  assert.deepEqual(opacities(draw()), [1, 1, 1]);
  const first = draw({ dt: 1 / 60 });
  const [rear, front, far] = opacities(first);
  assert.deepEqual([rear, far], [1, 1]);
  assert.ok(front > .28 && front < 1);
  assert.ok(first.filter(c => c.color === '#263c3b30').every(c => c.alpha === 1));
  assert.ok(first.findIndex(c => c.color === '#a3ad8c' && c.alpha < 1) >
    first.findIndex(c => c.kind === 'hero' && c.id === player.id));
  const stronger = opacities(draw({ dt: .2 }))[1];
  assert.ok(stronger < front && stronger >= .28);
  assert.equal(opacities(draw())[1], stronger, 'a zero-delta redraw preserves fade progress');

  player.x = 2.4; // outside the polygon, within the projected falloff
  const edge = opacities(draw({ dt: 1 }))[1];
  assert.ok(edge > stronger && edge < 1);
  player.x = 4;
  const recovering = opacities(draw({ dt: 1 / 60 }))[1];
  assert.ok(recovering > edge && recovering < 1);
  assert.deepEqual(opacities(drawOneSecond()), [1, 1, 1]);

  // The live dash position overlaps even while the simulation destination is elsewhere.
  const castFx = { toX: 4, toY: 0 };
  player._dash = { castFx };
  renderer.vfx.motions.set(player.id, { kind: 'dash', startX: 0, startY: 0,
    ...castFx, age: 0, dur: 2, castFx });
  assert.ok(opacities(draw({ dt: 1 / 60 }))[1] < 1);
  assert.equal(renderer.ctx.globalAlpha, 1);
  assert.equal(world.player.x, 4);
  player.alive = false;
  assert.deepEqual(opacities(drawOneSecond()), [1, 1, 1]);
});

const shadows = calls => calls.filter(c => c.kind === 'fill' && c.color?.startsWith('rgba(29, 52, 57,'));
const shadowOpacity = shadow => Number(shadow.color.split(',').at(-1).slice(0, -1));
const shadowScale = lift => 1 / (1 + lift * .35);
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} ≠ ${expected}`);

test('2D leaping hero shadows scale and fade on both axes, then recover on landing', () => {
  const { renderer, player, draw } = scene();
  const ground = shadows(draw());
  assert.equal(ground.length, 2);
  const groundModelY = draw().find(c => c.kind === 'hero').y;
  const motion = {
    kind: 'leap', startX: 0, startY: 0, toX: 0, toY: 0,
    age: 0, dur: .7, peakY: 4.2,
  };
  renderer.vfx.motions.set(player.id, motion);
  let lastWidth = ground[0].geometry.rx;
  for (const age of [.12, .24, .35]) {
    motion.age = age;
    const inAir = draw();
    const high = shadows(inAir);
    const { lift } = renderer.vfx.visualPos(player);
    assert.equal(high[0].geometry.x, ground[0].geometry.x);
    assert.equal(high[0].geometry.y, ground[0].geometry.y);
    assert.ok(high[0].geometry.rx < lastWidth);
    lastWidth = high[0].geometry.rx;
    for (const [i, shadow] of high.entries()) {
      close(shadow.geometry.rx / ground[i].geometry.rx, shadowScale(lift));
      close(shadow.geometry.ry / ground[i].geometry.ry, shadowScale(lift));
      close(shadowOpacity(shadow) / shadowOpacity(ground[i]), shadowScale(lift));
    }
    assert.ok(high[1].geometry.x > ground[1].geometry.x);
    assert.ok(high[1].geometry.y > ground[1].geometry.y);
    assert.ok(inAir.find(c => c.kind === 'hero').y < groundModelY);
  }
  motion.age = motion.dur;
  assert.deepEqual(shadows(draw()), ground);
});

test('2D field-unit shadow follows the height of the cached flying pose', t => {
  const { world, renderer, draw } = scene();
  const originalDocument = globalThis.document;
  globalThis.document = {
    createElement: () => ({
      getContext: () => ({
        createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        putImageData() {},
      }),
    }),
  };
  t.after(() => {
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
  });
  const monster = { id: 0, x: 0, y: 0, radius: .6, type: 'monster', variant: 'glimwing',
    team: 'neutral', alive: true, hp: 80, maxHp: 100 };
  world.entities = [monster];
  const shadow = () => shadows(draw())[0];
  const low = shadow();
  world.time = .31;
  const high = shadow();
  assert.equal(high.geometry.x, low.geometry.x);
  assert.equal(high.geometry.y, low.geometry.y);
  assert.ok(high.geometry.rx < low.geometry.rx && high.geometry.ry < low.geometry.ry);

  const baseRx = monster.radius * .86 * renderer.scale;
  const hover = .68 * fieldUnitScale('monster', 'glimwing');
  assert.ok(low.geometry.rx < baseRx * shadowScale(hover - .1));
  world.time = 0;
  assert.deepEqual(shadow(), low);

  monster.variant = 'mossback';
  const grounded = shadow();
  world.time = .31;
  monster.x = 1;
  const walking = shadow();
  close(grounded.geometry.rx, baseRx);
  assert.equal(walking.geometry.rx, grounded.geometry.rx);
  assert.equal(walking.geometry.ry, grounded.geometry.ry);
  assert.equal(walking.geometry.x - grounded.geometry.x, renderer.scale);
});

test('2D attack range is a dashed ground guide below skill aim, player selection and model', () => {
  const { renderer, player, draw } = scene();
  const aim = { castType: 'position', x: 2, y: 2, range: 10, radius: 2 };
  const calls = draw({ aim, showRanges: true });
  const range = calls.find(c => c.kind === 'stroke' && c.dash.length);
  const skill = calls.find(c => c.kind === 'stroke' && c.geometry?.rx === aim.range * renderer.scale);
  const selection = calls.filter(c => c.kind === 'stroke' && c.geometry?.rx === .98 * renderer.scale);
  assert.equal(range.geometry.rx, player.range * renderer.scale);
  assert.equal(range.geometry.x, selection[1].geometry.x);
  assert.equal(range.geometry.y, selection[1].geometry.y);
  assert.equal(skill.dash.length, 0);
  assert.equal(selection.length, 2);
  assert.equal(selection[1].dash.length, 0);
  assert.ok(range.width < selection[1].width);
  assert.ok(selection[1].width < selection[0].width);
  assert.ok(calls.indexOf(range) < calls.indexOf(skill));
  assert.ok(calls.indexOf(skill) < calls.indexOf(selection[0]));
  assert.ok(calls.indexOf(selection[1]) < calls.findIndex(c => c.kind === 'hero'));

  assert.equal(draw({ aim }).some(c => c.dash?.length), false);
  assert.ok(draw({ showRanges: true }).some(c => c.dash?.length));

  const castFx = { toX: player.x, toY: player.y };
  player._dash = { castFx };
  renderer.vfx.motions.set(player.id, {
    kind: 'dash', heroId: 'fighter', startX: -6, startY: 3, ...castFx,
    age: .2, dur: .4, castFx,
  });
  const visualPos = renderer.vfx.visualPos(player);
  const center = renderer.worldToScreen(visualPos.x, visualPos.y);
  const duringDash = draw({ showRanges: true });
  const dashRange = duringDash.find(c => c.dash?.length);
  const dashSelection = duringDash.find(c => c.kind === 'stroke' && c.geometry?.rx === .98 * renderer.scale);
  assert.notDeepEqual(center, renderer.worldToScreen(player.x, player.y));
  for (const ring of [dashRange, dashSelection]) {
    assert.equal(ring.geometry.x, center.x);
    assert.equal(ring.geometry.y, center.y);
  }

  player.alive = false;
  assert.equal(draw({ aim, showRanges: true }).some(c => c.dash?.length), false);
});

test('2D HP outline frames the full track at partial, full and zero health', () => {
  const { ctx, calls } = recordingContext();
  const renderer = Object.assign(Object.create(Renderer.prototype), {
    scale: 24, previous: new Map(), vfx: new VfxController(), worldToScreen: () => ({ x: 160, y: 140 }),
  });
  for (const type of ['hero', 'tower', 'core', 'monster', 'minion']) {
    const hpValues = type === 'minion' ? [0, 50] : [0, 50, 100];
    for (const hp of hpValues) {
      calls.length = 0;
      renderer._healthbar(ctx, { type, team: 'blue', hp, maxHp: 100, mp: 25, maxMp: 100 }, type === 'hero');
      const [track, fill, highlight, outline] = calls;
      const [x, y, w, h] = track.geometry;
      assert.equal(fill.geometry[2], Math.round(w * hp / 100));
      assert.equal(highlight.geometry[2], fill.geometry[2]);
      assert.equal(outline.kind, 'strokeRect');
      assert.equal(outline.width, 1);
      assert.deepEqual(outline.geometry, [x - .5, y - .5, w + 1, h + 1]);
      assert.ok(outline.color !== track.color && outline.color !== fill.color);
      if (type === 'hero') {
        assert.deepEqual(calls[4].geometry, [x, y + h + 2, w, 2]);
        assert.deepEqual(calls[5].geometry, [x, y + h + 2, Math.round(w / 4), 2]);
        assert.deepEqual(calls[6].geometry, [x - .5, y + h + 1.5, w + 1, 3]);
        assert.equal(calls[6].width, 1);
      }
    }
  }
  calls.length = 0;
  renderer._healthbar(ctx, { type: 'minion', team: 'blue', hp: 100, maxHp: 100 }, false);
  assert.equal(calls.length, 0);
});


test('2D cached river details follow the waterline and animate off the roads only', t => {
  const { renderer, world, draw } = scene();
  const { ctx, calls } = recordingContext();
  const originalDocument = globalThis.document;
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
  t.after(() => {
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
  });
  Object.assign(renderer, { terrainResolution: 14, paths: MAP.lanes, bound: MAP.bound });
  renderer._makeTerrain();
  const walls = renderer.decorations.filter(decoration => decoration.kind === 'wall');
  assert.equal(walls.length, MAP.walls.length);
  for (const wall of walls) {
    assert.ok(MAP.walls.some(outline => outline.length === wall.outline.length &&
      outline.every(({ x, y }, i) => x === wall.outline[i].x && y === wall.outline[i].y)));
    for (const [i, [x, y]] of wall.pts.entries()) {
      close(x + wall.x, wall.outline[i].x);
      close(y + wall.y, wall.outline[i].y);
    }
  }
  const bushes = renderer.decorations.filter(decoration => decoration.kind === 'bush');
  assert.equal(bushes.length, MAP.bushes.length);
  for (const { blades, pts, x, y } of bushes) {
    assert.ok(blades.length > 0);
    for (const blade of blades) {
      const px = blade.x + x, py = blade.y + y;
      const crossings = pts.filter((a, i) => {
        const b = pts[(i + 1) % pts.length];
        return (a.y > py) !== (b.y > py) && px < a.x + (b.x - a.x) * (py - a.y) / (b.y - a.y);
      });
      assert.equal(crossings.length % 2, 1);
    }
  }
  const shore = calls.filter(call => call.color === '#eefbf277');
  assert.ok(shore.length > 0);
  assert.ok(calls.some(call => call.color === '#548759' && call.kind === 'fill'));
  const foam = renderer.riverMarks.filter(mark => mark.side);
  const ripples = renderer.riverMarks.filter(mark => !mark.side);
  assert.ok(foam.length > 0 && ripples.length > 0);
  assert.deepEqual(new Set(foam.map(mark => mark.side)), new Set([-1, 1]));
  const distanceToLine = (mark, a, b) => {
    const dx = b.x - a.x, dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((mark.x - a.x) * dx + (mark.y - a.y) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(mark.x - a.x - t * dx, mark.y - a.y - t * dy);
  };
  for (const mark of renderer.riverMarks) {
    const across = Math.abs(mark.x - mark.y) * Math.SQRT1_2;
    assert.ok(across + (mark.side ? .125 + .12 : (mark.size + .55)) < MAP.riverWidth / 2);
    for (const lane of Object.values(MAP.lanes)) {
      assert.ok(lane.slice(1).every((b, i) => distanceToLine(mark, lane[i], b) > 4.2));
    }
  }
  const water = () => draw().filter(call => ['#eefbf2', '#c7f6eb'].includes(call.color));
  const still = water();
  world.time = .4;
  const moving = water();
  assert.equal(still.length, renderer.riverMarks.length);
  assert.ok(still.some((call, i) => call.color === '#eefbf2' && call.geometry.x !== moving[i].geometry.x));
  assert.ok(still.some((call, i) => call.color === '#c7f6eb' && call.geometry.rx !== moving[i].geometry.rx));
  assert.equal(renderer.ctx.globalAlpha, 1);

  const glints = () => draw().filter(call => call.color === '#d9fff0');
  const flow = renderer.riverFlow;
  assert.ok(flow.length > 15);
  const { ux, uy, phase, speed, travel } = flow[0];
  const period = 2 * travel / speed;
  const wrapTime = (1 - phase) * period;
  world.time = wrapTime - period * .5;
  if (world.time < 0) world.time += period;
  const before = glints();
  const afterDt = .1;
  world.time += afterDt;
  const after = glints();
  assert.equal(before.length, flow.length);
  const [x, y] = before[0].points[0], [nextX, nextY] = after[0].points[0];
  close(nextX - x, ux * speed * afterDt);
  close(nextY - y, uy * speed * afterDt);
  assert.ok(before[0].alpha > .25);
  world.time = wrapTime - .001;
  assert.ok(glints()[0].alpha < 1e-5);
  world.time = wrapTime + .001;
  assert.ok(glints()[0].alpha < 1e-5);
  for (const time of [0, .5, 1, 2, 4, 8, 16]) {
    world.time = time;
    for (const { points, width } of glints()) for (const [x, y] of points) {
      assert.ok(Math.abs(x - y) * Math.SQRT1_2 + width / 2 < MAP.riverWidth / 2);
      for (const lane of Object.values(MAP.lanes)) {
        assert.ok(lane.slice(1).every((b, i) => distanceToLine({ x, y }, lane[i], b) > 4.2 + width / 2));
      }
    }
  }
  assert.equal(renderer.ctx.globalAlpha, 1);
});

test('2D name, level and protection glyph use dark round outlines at label coordinates', () => {
  const { renderer, player, world, draw } = scene();
  player.name = '长风';
  player.level = 12;
  world.entities.push(
    { ...player, id: 2, x: 8, team: 'red', name: '', level: 2 },
    { ...player, id: 3, x: 12, type: 'tower', protected: true },
    { ...player, id: 4, x: -12, team: 'red', name: '隐形', visibleTo: { blue: false } },
  );
  const labels = calls => calls.filter(c => c.kind.endsWith('Text'));
  const painted = labels(draw());
  assert.equal(painted.length, 10);
  for (let i = 0; i < painted.length; i += 2) {
    const [stroke, fill] = painted.slice(i, i + 2);
    assert.equal(stroke.kind, 'strokeText');
    assert.equal(fill.kind, 'fillText');
    assert.deepEqual(stroke.geometry, fill.geometry);
    assert.equal(stroke.join, 'round');
    assert.ok(stroke.width >= 2);
    assert.equal(stroke.color, '#080f18');
    assert.equal(stroke.alpha, 1);
  }
  const labelTexts = painted.filter(c => c.kind === 'fillText').map(c => c.geometry[0]);
  assert.deepEqual(labelTexts, ['长风', '12', '王昭君', '2', '◆']);
  assert.match(painted[0].font, /^800 12px /);
  assert.match(painted[4].font, /^700 12px /);

  const initial = painted[1].geometry;
  const castFx = { toX: player.x, toY: player.y };
  player._dash = { castFx };
  renderer.vfx.motions.set(player.id, {
    kind: 'dash', heroId: 'fighter', startX: -6, startY: 3, ...castFx,
    age: .2, dur: .4, castFx,
  });
  const pos = renderer.vfx.visualPos(player), screen = renderer.worldToScreen(pos.x, pos.y);
  const [name, x, y] = labels(draw())[1].geometry;
  assert.equal(name, initial[0]);
  assert.equal(x, Math.round(screen.x));
  assert.equal(y, Math.round(screen.y - renderer.scale * 2.7) - 5);
  assert.notEqual(x, initial[1]);

  player._dash = null;
  renderer.vfx.motions.set(player.id, { kind: 'leap', startX: 0, startY: 0,
    toX: 0, toY: 0, age: .35, dur: .7, peakY: 4.2 });
  const leaping = labels(draw())[1].geometry;
  assert.equal(leaping[1], initial[1]);
  assert.ok(leaping[2] < initial[2] - 30);
});
