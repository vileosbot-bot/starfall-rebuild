import test from 'node:test';
import assert from 'node:assert/strict';
import { Renderer3D, HeroStage } from '../dist/render3d.js';
import { M } from '../dist/glkit.js';

const close = (actual, expected, eps = 1e-6) =>
  assert.ok(Math.abs(actual - expected) <= eps, `${actual} != ${expected}`);

function camera() {
  return Object.assign(Object.create(Renderer3D.prototype), {
    canvas: {}, overlay: null, camera: { x: 0, y: 0 }, bound: 57.5,
    view: M.ident(), vp: M.ident(), ivp: M.ident(),
  });
}

test('GAP-114 battle resize applies near=2/far=900, with distant points inside the frustum', () => {
  const r = camera();
  for (const [w, h] of [[1280, 720], [540, 960]]) {
    r.resize(w, h, 1, 1, null);
    const depth = z => {
      const c = M.project(r.proj, 0, 0, -z);
      return c[2] / c[3];
    };
    close(depth(2), -1);
    close(depth(900), 1);
    assert.ok(depth(1) < -1);
    assert.ok(depth(200) < 1 && depth(200) > -1, 'past the old far plane');
    assert.ok(depth(950) > 1);
    const s = r.worldToScreen(0, 0);
    const back = r.screenToWorld(s.x, s.y);
    close(back.x, 0, .001);
    close(back.y, 0, .001);
  }
});

test('GAP-428 3D visibility uses inclusive 1.05 NDC and positive clip w, preserving CSS-local coordinates', () => {
  const r = camera();
  Object.assign(r, { width: 400, height: 200 });
  // Clip x=world x, clip y=world z, w=20; use an exact 21/20 boundary.
  r.vp = M.ident();
  r.vp[5] = 0; r.vp[9] = 1; r.vp[15] = 20;
  for (const [x, y] of [[0, 0], [21, 21], [-21, -21], [21, -21], [-21, 21]]) {
    const s = r.worldToScreen(x, y);
    assert.equal(s.visible, true, `inclusive edge ${x},${y}`);
    assert.equal(s.behind, false);
    close(s.x, (x / 20 * .5 + .5) * 400);
    close(s.y, (1 - (y / 20 * .5 + .5)) * 200);
  }
  for (const [x, y] of [[21.001, 0], [-21.001, 0], [0, 21.001], [0, -21.001]]) {
    const s = r.worldToScreen(x, y);
    assert.equal(s.visible, false);
    assert.equal(s.behind, false, 'offscreen is not behind');
  }
  assert.deepEqual(r.project(0, 0, 0), { x: 200, y: 100, w: 20 }, 'internal project shape remains unchanged');
  for (const w of [0, -20]) {
    r.vp[15] = w;
    const s = r.worldToScreen(0, 0);
    assert.equal(s.visible, false);
    assert.equal(s.behind, true);
  }
});

function unit(id, type, x, maxHp, extra = {}) {
  return { id, type, x, y: 300, team: 'blue', name: `unit-${id}`, alive: true,
    hp: maxHp, maxHp, shield: 0, radius: 1, level: 1, ...extra };
}

function overlay(units, player) {
  const strokes = [], stack = [];
  const ctx = {
    globalAlpha: 1, lineWidth: 1, strokeStyle: '', fillStyle: '', path: null,
    setTransform() {}, clearRect() {}, fillRect() {}, fillText() {}, drawImage() {}, fill() {},
    save() { stack.push([this.globalAlpha, this.lineWidth, this.strokeStyle]); },
    restore() { [this.globalAlpha, this.lineWidth, this.strokeStyle] = stack.pop(); },
    beginPath() { this.path = {}; },
    moveTo(x, y) { this.path.from = [x, y]; },
    lineTo(x, y) { this.path.to = [x, y]; },
    arc(...args) { this.path.arc = args; },
    stroke() { strokes.push({ ...this.path, width: this.lineWidth, color: this.strokeStyle, alpha: this.globalAlpha }); },
  };
  const r = Object.assign(Object.create(Renderer3D.prototype), {
    octx: ctx, width: 1280, height: 720, scale: 44, overlayDpr: 1, models: new Map(), _rewardFloats: [],
    state: new Map(units.map(e => [e.id, { x: e.x, y: e.y, gy: 0, fade: 1, hidden: false }])),
    project(x, _height, y) { return { x, y, w: 1 }; },
    _nameSprite() { return { canvas: {}, w: 50, h: 20 }; },
  });
  r._overlay({ time: 0, effects: [], entities: units, player }, units, player, 'blue');
  assert.equal(stack.length, 0);
  assert.equal(ctx.globalAlpha, 1);
  return strokes;
}

test('GAP-456 every 5000 HP hero tick is wider and taller, structures retain 1000/2000 rules', () => {
  const hero = unit(1, 'hero', 200, 11000);
  const tower = unit(2, 'tower', 500, 9000);
  const core = unit(3, 'core', 800, 10001);
  const lines = overlay([hero, tower, core], hero).filter(op => op.from && op.to);
  const heroLines = lines.filter(op => op.from[0] < 300);
  assert.equal(heroLines.length, 10);
  for (const [i, op] of heroLines.entries()) {
    const major = (i + 1) % 5 === 0;
    assert.equal(op.width, major ? 2 : 1);
    assert.equal(op.to[1] - op.from[1], major ? 7 : 4);
    assert.ok(op.from[0] > 167 && op.from[0] < 233);
    assert.equal(op.from[0], op.to[0]);
  }
  const towerLines = lines.filter(op => op.from[0] > 400 && op.from[0] < 600);
  const coreLines = lines.filter(op => op.from[0] > 700);
  assert.equal(towerLines.length, 8);
  assert.equal(coreLines.length, 5);
  assert.ok(towerLines.every(op => op.width === 1 && op.to[1] - op.from[1] === 5));
  assert.ok(coreLines.every(op => op.width === 1 && op.to[1] - op.from[1] === 5));
});

test('GAP-454 partial: level badge outline distinguishes self from both allies and enemies', () => {
  const self = unit(1, 'hero', 200, 1000);
  const ally = unit(2, 'hero', 500, 1000);
  const enemy = unit(3, 'hero', 800, 1000, { team: 'red' });
  const badges = overlay([self, ally, enemy], self).filter(op => op.arc);
  assert.equal(badges.length, 3);
  assert.deepEqual(badges.map(op => op.color), ['#f0c860', '#f0c860', '#d8ff7a']);
  assert.ok(badges.every(op => op.alpha === 1));
});

function stageFixture(withExtension = true) {
  const calls = [], clothByVao = new Map([['hero-vao', 'cloth-buffer']]);
  let boundVao = null;
  const gl = {
    ARRAY_BUFFER: 0x8892, VERTEX_ATTRIB_ARRAY_BUFFER_BINDING: 0x889f,
    bindVertexArray(vao) { boundVao = vao; calls.push(['bindVao', vao]); },
    getVertexAttrib(index, pname) {
      assert.equal(index, 5); assert.equal(pname, this.VERTEX_ATTRIB_ARRAY_BUFFER_BINDING);
      return clothByVao.get(boundVao) || null;
    },
    bindBuffer(target, buf) { assert.equal(target, this.ARRAY_BUFFER); calls.push(['bindBuffer', buf]); },
    useProgram(p) { calls.push(['useProgram', p]); },
    deleteVertexArray(v) { calls.push(['vao', v]); },
    deleteBuffer(v) { calls.push(['buffer', v]); },
    deleteProgram(v) { calls.push(['program', v]); },
    deleteTexture(v) { calls.push(['texture', v]); },
    getExtension(name) {
      assert.equal(name, 'WEBGL_lose_context');
      return withExtension ? { loseContext() { calls.push(['lost']); } } : null;
    },
  };
  const main = { vao: 'hero-vao', buf: 'hero-buffer', outBuf: 'outline-buffer', patBuf: 'pattern-buffer' };
  const extra = { vao: 'extra-vao', buf: 'extra-buffer' };
  const canvas = { width: 320, height: 240 };
  const stage = Object.assign(Object.create(HeroStage.prototype), {
    gl, canvas, heroId: 'fighter', clock: 3, activePlay: { elapsed: 1 },
    models: new Map([['hero:fighter:blue', { meshes: { hips: main, torso: main }, extraMeshes: { weapon: extra, missing: null } }]]),
    _boundsCache: new Map([['fighter', {}]]), meshP: { p: 'mesh-program' }, outlineP: { p: 'outline-program' },
    dummyShadowTex: 'shadow-texture', _shadowState: {},
    pedestal: { vao: 'pedestal-vao', buf: 'pedestal-buffer' },
    innerRing: { vao: 'ring-vao', buf: 'ring-buffer' }, footShadow: { vao: 'shadow-vao', buf: 'shadow-buffer' },
    stageBlend: {}, stageCape: {}, stageCamera: {},
  });
  return { stage, calls, canvas };
}

test('GAP-509 releases all stage-owned VAOs, buffers (including cloth), programs and texture exactly once', () => {
  const { stage, calls, canvas } = stageFixture();
  stage.dispose();
  const values = kind => calls.filter(op => op[0] === kind).map(op => op[1]).sort();
  assert.deepEqual(values('vao'), ['extra-vao', 'hero-vao', 'pedestal-vao', 'ring-vao', 'shadow-vao']);
  assert.deepEqual(values('buffer'), ['cloth-buffer', 'extra-buffer', 'hero-buffer', 'outline-buffer', 'pattern-buffer', 'pedestal-buffer', 'ring-buffer', 'shadow-buffer']);
  assert.deepEqual(values('program'), ['mesh-program', 'outline-program']);
  assert.deepEqual(values('texture'), ['shadow-texture']);
  assert.equal(calls.filter(op => op[0] === 'lost').length, 1);
  assert.equal(stage.disposed, true);
  assert.equal(stage.models.size, 0); assert.equal(stage._boundsCache.size, 0);
  for (const k of ['gl', 'canvas', 'pedestal', 'innerRing', 'footShadow', 'meshP', 'outlineP', 'dummyShadowTex', 'activePlay', 'stageBlend', 'stageCape', 'stageCamera']) assert.equal(stage[k], null, k);
  const count = calls.length;
  stage.dispose(); stage.setHero('mage'); stage.play('s1'); stage.fitCamera(1); stage.resize(640, 480); stage.draw(1);
  assert.equal(stage.heroId, 'fighter'); assert.equal(stage.clock, 3);
  assert.deepEqual([canvas.width, canvas.height], [320, 240]);
  assert.equal(stage.activePlay, null); assert.equal(calls.length, count);
});

test('GAP-509 explicit release still works when WEBGL_lose_context is unavailable', () => {
  const { stage, calls } = stageFixture(false);
  stage.dispose();
  assert.equal(stage.gl, null);
  assert.equal(calls.filter(op => op[0] === 'vao').length, 5);
  assert.equal(calls.filter(op => op[0] === 'buffer').length, 8);
  assert.equal(calls.filter(op => op[0] === 'lost').length, 0);
  assert.doesNotThrow(() => stage.dispose());
});
