import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  advanceDecal, DECAL_XRAY_ALPHA, DECAL_HOLD_FADE_IN, DECAL_RELEASE_FADE, VfxController,
  xrayPlan, shieldBodyPlan, XRAY_PULL, XRAY_ALPHA, XRAY_COLORS, SHIELD_BODY_COLORS,
} from '../dist/vfx.js';

const render = readFileSync(new URL('../dist/render3d.js', import.meta.url), 'utf8');
const vfx = readFileSync(new URL('../dist/vfx.js', import.meta.url), 'utf8');
const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-9);

test('decal constants', () => {
  assert.equal(DECAL_XRAY_ALPHA, 0.5);
  assert.equal(DECAL_HOLD_FADE_IN, 0.12);
  assert.equal(DECAL_RELEASE_FADE, 0.18);
});

test('timed decals expire at life and delay freezes all other progress', () => {
  const d = Object.freeze({ age: 0.4, life: 1, x: 1, y: 2 });
  const s = advanceDecal(d, 0.3);
  assert.equal(s.alive, true);
  near(s.age, 0.7);
  assert.equal(s.vis, 1);
  assert.equal(s.x, 1);
  assert.equal(s.y, 2);
  assert.equal(s.mode, 'timed');
  assert.equal(advanceDecal(d, 0.6).alive, false);
  assert.equal(advanceDecal(d, 1).alive, false);
  const delayed = advanceDecal({ ...d, delay: 0.2, vis: 0.4, followId: 7 }, 0.1, { x: 9, y: 9 });
  near(delayed.delay, 0.1);
  assert.equal(delayed.age, d.age);
  assert.equal(delayed.alive, true);
  assert.deepEqual([delayed.x, delayed.y, delayed.vis], [1, 2, 0.4]);
  for (const dt of [NaN, Infinity, -1, 0]) assert.equal(advanceDecal(d, dt).age, d.age);
  assert.equal(advanceDecal({ ...d, mode: 'unknown', life: NaN }, 10).alive, true);
});

test('follow uses offsets and releases timed decals only on target loss', () => {
  const d = { age: 0, life: 2, x: 0, y: 0, followId: 7, offX: 0.5, offY: -0.25 };
  const s = advanceDecal(d, 0.1, { x: 10, y: 20 });
  near(s.x, 10.5);
  near(s.y, 19.75);
  const lost = advanceDecal(d, 0.1, null);
  assert.equal(lost.mode, 'releasing');
  near(lost.fadeRate, 1 / 0.18);
  assert.ok(lost.vis < 1);
  assert.equal(lost.age, 0);
  assert.equal(advanceDecal({ ...d, followId: null }, 0.1, null).mode, 'timed');
  assert.equal(advanceDecal({ ...d, mode: 'hold' }, 0.1, null).mode, 'hold');
  assert.equal(advanceDecal(d, 0.1, { x: 10, y: NaN }).x, 0);
});

test('hold and release freeze age and fade within bounds', () => {
  const d = { mode: 'hold', vis: 0, fadeRate: 1 / 0.12, age: 0.3, life: 1 };
  const s = advanceDecal(d, 0.06);
  near(s.vis, 0.5);
  assert.equal(s.age, 0.3);
  assert.equal(s.alive, true);
  const held = advanceDecal({ ...d, ...s }, 10);
  assert.equal(held.alive, true);
  assert.equal(held.vis, 1);
  const releasing = { mode: 'releasing', vis: 1, fadeRate: 1 / 0.18, age: 0.3, life: 1 };
  const half = advanceDecal(releasing, 0.09);
  near(half.vis, 0.5);
  assert.equal(half.alive, true);
  assert.equal(half.age, 0.3);
  assert.equal(advanceDecal(releasing, 0.18).alive, false);
  assert.equal(advanceDecal(releasing, 1).vis, 0);
  near(advanceDecal({ ...d, fadeRate: 0, vis: -1 }, 0.06).vis, 0.5);
  near(advanceDecal({ ...releasing, fadeRate: 0, vis: 2 }, 0.09).vis, 0.5);
});

test('controller defaults, overrides and release handles', () => {
  const v = new VfxController();
  const d = { kind: 'telegraph', x: 0, y: 0, radius: 3, life: 1 };
  assert.equal(v._addDecal(d).xray, true);
  assert.equal(v._addDecal({ ...d, xray: false }).xray, false);
  const ring = { ...d, kind: 'ring', radius: 2 };
  assert.equal(v._addDecal(ring).xray, false);
  assert.equal(v._addDecal({ ...ring, xray: true }).xray, true);
  const handle = v.holdDecal(ring);
  assert.equal(handle.mode, 'hold');
  assert.equal(handle.vis, 0);
  assert.equal(v.releaseDecal(handle), true);
  assert.equal(handle.mode, 'releasing');
  assert.equal(v.releaseDecal(handle), false);
  const immediate = v.holdDecal(ring, 0);
  assert.equal(immediate.vis, 1);
  assert.equal(v.releaseDecal(immediate, 0), true);
  assert.equal(v.decals.includes(immediate), false);
  assert.equal(v.releaseDecal(immediate), false);
});

test('decal wiring', () => {
  for (const line of ['xray: this._fxBuffer(2048)', 'this._decalXray = d.xray && xb ? xb : null;',
    'gl.depthFunc(gl.GREATER)', 'a * decalVis', 'decalVis = 1; this._decalXray = null;', 'c[3] * DECAL_XRAY_ALPHA'])
    assert.ok(render.includes(line), line);
  for (const line of ['advanceDecal(d, d.warningStart == null ? step : 0, follow)', 'holdDecal(', 'releaseDecal('])
    assert.ok(vfx.includes(line), line);
});

test('xray and shield constants', () => {
  assert.equal(XRAY_PULL, 0.7);
  assert.equal(XRAY_ALPHA, 0.6);
  assert.deepEqual(XRAY_COLORS, { self: '#9dff5a', ally: '#58aaff', enemy: '#ff5a48', neutral: '#f2c860' });
  assert.deepEqual(SHIELD_BODY_COLORS, { blue: '#58b4ff', red: '#ff6a42' });
});

test('xray requires explicit visibility, life and completed spawn before role selection', () => {
  const d = { team: 'blue', playerTeam: 'blue', alive: true, spawnT: 1, visible: true };
  assert.deepEqual(xrayPlan({ ...d, isPlayer: true }), { role: 'self', color: '#9dff5a', alpha: 0.6, pull: 0.7 });
  for (const [team, role] of [['blue', 'ally'], ['red', 'enemy'], ['neutral', 'neutral'], ['unknown', 'neutral']]) {
    const plan = xrayPlan({ ...d, team });
    assert.equal(plan.role, role);
    assert.equal(plan.color, XRAY_COLORS[role]);
  }
  for (const gate of [{ visible: false }, { visible: 1 }, { visible: undefined }, { alive: false }, { alive: 1 }, { spawnT: 0.5 }])
    assert.equal(xrayPlan({ ...d, team: 'red', ...gate }), null);
  assert.equal(xrayPlan({ visible: true, alive: true }).role, 'neutral');
  assert.equal(xrayPlan({ ...d, spawnT: -Infinity, playerTeam: 'unknown' }).role, 'enemy');
});

test('shield dimensions, strength, color and break progress', () => {
  const d = { kind: 'hero', team: 'blue', radius: 0.6, shield: 500, maxHp: 1000 };
  const s = shieldBodyPlan(d);
  assert.equal(s.baseY, 0.36);
  near(s.radius, 1.44);
  assert.equal(s.height, 2.6);
  assert.equal(s.segments, 12);
  assert.equal(s.color, '#58b4ff');
  assert.equal(s.strength, 1);
  near(s.alpha, 0.36);
  near(shieldBodyPlan({ ...d, radius: 2 }).radius, 2.1);
  near(shieldBodyPlan({ ...d, radius: 0.1 }).radius, 1.2);
  near(shieldBodyPlan({ ...d, radius: NaN }).radius, 1.44);
  const weak = shieldBodyPlan({ ...d, shield: 10 });
  assert.equal(weak.strength, 0.35);
  near(weak.alpha, 0.126);
  const core = shieldBodyPlan({ ...d, kind: 'core' });
  assert.deepEqual([core.radius, core.height, core.segments, core.baseY], [3.05, 5.4, 16, 0.95]);
  for (const shield of [0, -1, Infinity, NaN]) assert.equal(shieldBodyPlan({ ...d, shield }), null);
  assert.equal(shieldBodyPlan({ ...d, team: 'neutral' }), null);
  const half = shieldBodyPlan({ ...d, breakT: 0.5 });
  near(half.alpha, s.alpha / 2);
  near(half.radius, s.radius * 1.125);
  assert.equal(shieldBodyPlan({ ...d, team: 'red' }).color, '#ff6a42');
  near(shieldBodyPlan({ ...d, opacity: 2, breakT: NaN }).alpha, s.alpha);
  near(shieldBodyPlan({ ...d, opacity: -1 }).alpha, 0);
  near(shieldBodyPlan({ ...d, breakT: 2 }).alpha, 0);
});

test('one xray pass rechecks gated units before flushing decals and restoring depth', () => {
  const pass = render.slice(render.indexOf('// xray pass'), render.indexOf('// additive glows, projectiles, beams'));
  for (const line of ['this._useMesh(1);', 'for (const e of units)', 'if (!st || st.hidden) continue;',
    "const friendly = e.team === team || e.team === 'neutral';",
    'const visible = friendly || (e.visibleTo?.[team] !== false && !(e.invisibleTimer > 0));',
    'xrayPlan({ isPlayer: e.id === this.playerId', 'spawnT: st.spawnT, visible'])
    assert.ok(pass.includes(line), line);
  assert.ok(!pass.includes('world.entities'));
  const unit = pass.indexOf('this._unit(e, st, p, T, fa, 0, quality');
  const flush = pass.indexOf('this._flush(this.fx.xray, false)');
  assert.ok(unit >= 0 && unit < flush && flush < pass.indexOf('gl.depthFunc(gl.LEQUAL)'));
  assert.equal(render.split('this._flush(this.fx.xray, false)').length, 2);
  assert.ok(render.includes('_shieldBody(fa, e, vx, st.gy + lift, vy)'));
  assert.ok(!render.includes('1.5, RING, [1, .9, .55, .36]'));
});
