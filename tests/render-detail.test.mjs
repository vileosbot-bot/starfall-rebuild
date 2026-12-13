import assert from 'node:assert/strict';
import test from 'node:test';
import { Renderer } from '../dist/render.js';
import { VfxController } from '../dist/vfx.js';

function recordingContext() {
  const calls = [], stack = [];
  const ctx = {
    globalAlpha: 1, dash: [], x: 0, y: 0, sx: 1, sy: 1,
    save() {
      const { globalAlpha, dash, x, y, sx, sy, fillStyle, strokeStyle, lineWidth } = this;
      stack.push({ globalAlpha, dash, x, y, sx, sy, fillStyle, strokeStyle, lineWidth });
    },
    restore() { Object.assign(this, stack.pop()); },
    setTransform(sx, _b, _c, sy, x, y) { Object.assign(this, { sx, sy, x, y }); },
    translate(x, y) { this.x += x * this.sx; this.y += y * this.sy; },
    scale(x, y) { this.sx *= x; this.sy *= y; },
    rotate() {},
    setLineDash(dash) { this.dash = dash; },
    beginPath() { this.oval = undefined; },
    closePath() {}, moveTo() {}, lineTo() {},
    ellipse(x, y, rx, ry) {
      this.oval = {
        x: this.x + x * this.sx, y: this.y + y * this.sy,
        rx: rx * this.sx, ry: ry * this.sy,
      };
    },
    fill() { record('fill', this.fillStyle, this.oval); },
    stroke() { record('stroke', this.strokeStyle, this.oval); },
    fillRect(...rect) { record('fillRect', this.fillStyle, rect); },
    strokeRect(...rect) { record('strokeRect', this.strokeStyle, rect); },
    fillText() {}, strokeText() {}, drawImage() {},
    createRadialGradient() { return { addColorStop() {} }; },
  };
  function record(kind, color, geometry) {
    const stroke = kind === 'stroke' || kind === 'strokeRect';
    calls.push({ kind, color, geometry, alpha: ctx.globalAlpha,
      dash: stroke ? ctx.dash : [], width: stroke ? ctx.lineWidth : undefined });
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
    decorations: [], previous: new Map(), fieldModels: new Map(),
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
  assert.ok(blades(inside).slice(0, 22).every(c => c.alpha > 0 && c.alpha < 1));
  assert.ok(blades(inside).slice(22).every(c => c.alpha === 1));
  assert.equal(inside.find(c => c.kind === 'hero' && c.id === 3).alpha, 1);
  assert.equal(inside.some(c => c.kind === 'hero' && c.id === 2), false);
  assert.ok(inside.filter(c => c.kind === 'strokeRect').every(c => c.alpha === 1));

  player.y = -.6;
  assert.ok([...alpha(draw())].some(a => a < 1), 'blades still overlap just outside the polygon');
  player.y = -5;
  assert.deepEqual(alpha(draw()), new Set([1]));
  player.y = 0;
  player.alive = false;
  assert.deepEqual(alpha(draw()), new Set([1]));
});

test('2D leaping hero shadow shrinks on both axes and stays at ground level', () => {
  const { renderer, player, draw } = scene();
  const shadow = calls => calls.find(c => c.kind === 'fill' && c.color?.startsWith('rgba(29, 52, 57,'));
  const ground = shadow(draw());
  const groundModelY = draw().find(c => c.kind === 'hero').y;
  const motion = {
    kind: 'leap', startX: 0, startY: 0, toX: 0, toY: 0,
    age: .35, dur: .7, peakY: 4.2,
  };
  renderer.vfx.motions.set(player.id, motion);
  const inAir = draw();
  const high = shadow(inAir);
  assert.equal(high.geometry.x, ground.geometry.x);
  assert.equal(high.geometry.y, ground.geometry.y);
  assert.ok(high.geometry.rx > 0 && high.geometry.rx < ground.geometry.rx);
  assert.ok(high.geometry.ry > 0 && high.geometry.ry < ground.geometry.ry);
  assert.ok(Math.abs(high.geometry.rx / ground.geometry.rx - high.geometry.ry / ground.geometry.ry) < 1e-10);
  assert.ok(inAir.find(c => c.kind === 'hero').y < groundModelY);
  motion.age = motion.dur;
  assert.deepEqual(shadow(draw()), ground);
});

test('2D field-unit shadow follows the height of the cached flying pose', t => {
  const { world, draw } = scene();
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
  world.entities = [{ id: 0, x: 0, y: 0, type: 'monster', variant: 'glimwing',
    team: 'neutral', alive: true, hp: 80, maxHp: 100 }];
  const shadow = () => draw().find(c => c.kind === 'fill' && c.color?.startsWith('rgba(29, 52, 57,'));
  const low = shadow();
  world.time = .31;
  const high = shadow();
  assert.equal(high.geometry.x, low.geometry.x);
  assert.equal(high.geometry.y, low.geometry.y);
  assert.ok(high.geometry.rx < low.geometry.rx && high.geometry.ry < low.geometry.ry);
  world.time = 0;
  assert.deepEqual(shadow(), low);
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
    scale: 24, previous: new Map(), worldToScreen: () => ({ x: 160, y: 140 }),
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
      if (type === 'hero') assert.deepEqual(calls[4].geometry, [x, y + h + 2, w, 2]);
    }
  }
  calls.length = 0;
  renderer._healthbar(ctx, { type: 'minion', team: 'blue', hp: 100, maxHp: 100 }, false);
  assert.equal(calls.length, 0);
});
