import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../dist/sim.js';

function scene(heroId, x = 6) {
  const w = new World({ noBots: true, noSpawns: true, autoBuy: false, heroId, seed: 7 });
  const h = w.player;
  const foes = w.entities.filter(e => e.type === 'hero' && e.team !== h.team);
  const t = foes.find(e => e.heroId === 'tank');
  for (const e of w.entities) if (e.type === 'hero' && e !== h) e.alive = false;
  Object.assign(h, { x: 0, y: 0, skillLevels: [1, 1, 1], cooldowns: [0, 0, 0], _nextCastAt: 0 });
  Object.assign(t, { alive: true, x, y: 0, shield: 0, visibleTo: { blue: true, red: true } });
  const add = (x, y = 0) => Object.assign(foes.find(e => !e.alive), { alive: true, x, y });
  function expect(slot, adv = 1) {
    w._buildGrid();
    const before = h.cooldowns.slice();
    assert.equal(w._aiSkills(h, t, true, 'normal', adv), slot === null ? undefined : true);
    assert.deepEqual(h.cooldowns.map((cd, i) => cd > before[i]), [0, 1, 2].map(i => i === slot));
  }
  return { w, h, t, add, expect };
}

test('tank chooses group leap or single charge at 9.6 and respects .35 control', () => {
  const pair = scene('tank', 9.6);
  pair.add(10);
  pair.expect(2);
  scene('tank', 9.6).expect(0);
  const held = scene('tank', 9.6);
  held.t.stunTimer = .35;
  held.expect(null);
});

test('tank leap forbids tower-covered landings regardless of dive permission and excludes exactly 3', () => {
  for (const dive of [true, false]) {
    const s = scene('tank', 13);
    s.w._covering = () => ({ type: 'tower' });
    s.w._diveOk = () => dive;
    // GAP-317: orig-ref/index.html nV @1805633. Tower cover vetoes the leap itself.
    s.expect(null, 1.5);
  }
  const safe = scene('tank', 13);
  safe.w._covering = () => undefined;
  safe.w._diveOk = () => false;
  safe.expect(2, 1.5);
  scene('tank', 3).expect(0, 1.5);
});

test('tank shield at low health follows current enemy orders, even without recent damage', () => {
  for (const focused of [true, false]) {
    const s = scene('tank', 11);
    s.h.hp *= .5;
    s.w.time = 5;
    s.h._lastHeroHitAt = focused ? -99 : 4;
    s.t.targetId = focused ? s.h.id : null;
    s.expect(focused ? 1 : null);
  }
});

test('fighter closes before ember wait and ult, including at maximum approach distance', () => {
  for (const d of [3.3, 8.2]) {
    const s = scene('fighter', d);
    Object.assign(s.h, { _burnUntil: 5, attackTimer: .1 });
    s.expect(1, 1.4);
  }
  const close = scene('fighter', 3.2);
  Object.assign(close.h, { _burnUntil: 5, attackTimer: .1 });
  close.expect(null, 1.4);
});

test('fighter counts enemy body at spin boundary', () => {
  for (const extra of [0, .01]) {
    const s = scene('fighter', 2);
    const other = s.add(0);
    other.x = 4.2 + other.radius + extra;
    s.expect(extra ? 0 : 2);
  }
});

test('fighter pass-through needs reach, no ember, target health and s1 cooldown', () => {
  for (const missing of ['none', 'reach', 'ember', 'hp', 'cd']) {
    const s = scene('fighter', 3.1);
    s.h.cooldowns = [missing === 'cd' ? 1.5 : 1.51, 0, 1];
    if (missing === 'reach') s.t.radius = .3;
    if (missing === 'ember') Object.assign(s.h, { _burnUntil: 5, attackTimer: .5 });
    if (missing === 'hp') s.t.hp *= .25;
    s.expect(missing === 'none' ? 1 : null);
  }
});

test('mage well uses exact melee midpoint and predicts a moving target once', () => {
  for (const x of [4, 6]) {
    const s = scene('mage', x);
    s.t._vx = 5;
    s.expect(1);
    const circle = s.w._pending.find(p => p.kind === 'circle');
    assert.equal(circle.x, x === 4 ? 2 : 8.4);
    assert.equal(circle.y, 0);
  }
});

test('mage rejects well beyond 10.7 and falls through to group ult or s1', () => {
  scene('mage', 10.7).expect(1);
  scene('mage', 10.71).expect(0);
  const pair = scene('mage', 11);
  pair.add(12);
  pair.expect(2);
  scene('mage', 15).expect(null);
  scene('mage', 15).expect(2, 1.4);
});

test('marksman evades nearest melee off target during combo gap and retries unsafe bearings', () => {
  const s = scene('marksman', 10);
  s.h._nextCastAt = 1;
  s.add(0, 2).range = 2;
  const ends = [];
  s.w._covering = (_, end) => {
    ends.push(end);
    return ends.length < 3 ? {} : null;
  };
  s.expect(1);
  assert.equal(s.h._nextCastAt, .5);
  assert.equal(ends.length, 3);
  assert.ok(ends[0].y < -4.99 && ends[1].x > 2 && ends[2].x < -2);
});

test('marksman gap exemption requires a nearby melee threat and a learned, affordable ready roll', () => {
  for (const reason of ['ranged', 'ranged-only', 'level', 'mana', 'cd', 'ready']) {
    const s = scene('marksman', 2);
    s.h._nextCastAt = 1;
    s.h.mp = 40;
    // GAP-320: orig-ref/index.html nV @1805633. A closer ranged foe cannot mask melee.
    if (reason === 'ranged') s.add(1).range = 7;
    if (reason === 'ranged-only') s.t.range = 7;
    if (reason === 'level') s.h.skillLevels[1] = 0;
    if (reason === 'mana') s.h.mp = 39;
    if (reason === 'cd') s.h.cooldowns[1] = 1;
    s.expect(['ranged', 'ready'].includes(reason) ? 1 : null);
  }
});

test('marksman pursuit follows s1 and ult, with strict radius-adjusted bounds', () => {
  for (const [offset, cds, slot] of [[1.05, [0, 0, 0], 0], [1, [1, 0, 0], 2],
    [.5, [1, 0, 1], null], [.51, [1, 0, 1], 1], [4.99, [1, 0, 1], 1], [5, [1, 0, 1], null]]) {
    const s = scene('marksman');
    s.t.x = s.h.range + s.t.radius + offset;
    s.t.hp *= .2;
    s.h.cooldowns = cds;
    s.expect(slot, 1.2);
  }
  scene('marksman', 13.2).expect(0);
  scene('marksman', 15).expect(2, 1.4);
});

test('assassin tests shielded execution at .9 and .6 with strict s1 cooldown', () => {
  // 340 + 1.2 * 100 + .2 * (800 - 400) = 540 before shields.
  for (const [shield, cd, slot] of [[200, 0, 2], [201, 0, 1], [500, .5, 1], [500, .51, 2], [501, .51, 1]]) {
    const s = scene('assassin');
    s.h.ad = 100;
    s.h.cooldowns[0] = cd;
    Object.assign(s.t, { armor: 0, maxHp: 800, hp: 400, shield });
    // For the .6 branch keep damage and effective health constant while lowering hp ratio.
    if (shield >= 500) Object.assign(s.t, { maxHp: 700, hp: 300, shield: shield + 100 });
    s.expect(slot);
  }
});

test('assassin tests predicted dagger line from 4.2, with dash as fallback', () => {
  for (const [x, vy, y, slot] of [[4.19, 0, 0, 1], [4.2, 0, 0, 0], [7, 10, 0, 1], [7, 10, 1.68, 0]]) {
    const s = scene('assassin', x);
    s.t._vy = vy;
    s.w.entities.push({ type: 'minion', alive: true, team: s.t.team, x: x / 2, y, radius: .3 });
    s.expect(slot);
  }
});

test('assassin checks dash path to distance plus one, capped at 6.5', () => {
  for (const x of [1.2, 3, 7.6]) {
    const s = scene('assassin', x);
    s.h.cooldowns[1] = 1;
    let end;
    s.w._covering = (_, p) => { end = p; return null; };
    s.expect(x === 1.2 ? null : 0);
    assert.equal(end?.x, x === 1.2 ? undefined : Math.min(6.5, x + 1));
  }
});

test('Zp predicts both enemies, suppressing implausible or controlled velocity', () => {
  const { w, h, t, add } = scene('mage', 5);
  const other = add(13);
  t._vx = 2;
  other._vx = -6;
  const center = delay => w._aoeCenter(h, t, 3, 9, delay, 'hard');
  assert.equal(center(0).hits, 1);
  assert.deepEqual(center(1), { x: 7, y: 0, hits: 2 });
  other.stunTimer = .06;
  t._vx = 13;
  assert.deepEqual(center(1), { x: 5, y: 0, hits: 1 });
});

test('Zp rejects excess shift and range, retaining the first equal best midpoint', () => {
  const { w, h, t, add } = scene('mage', 5);
  const other = add(10);
  const center = () => w._aoeCenter(h, t, 3, 7);
  assert.equal(w._aoeCenter(h, t, 3, 12).hits, 1);
  other.x = 9.2;
  assert.equal(center().hits, 1);
  other.x = 9;
  assert.deepEqual(center(), { x: 7, y: 0, hits: 2 });
  const third = add(1.5);
  assert.deepEqual(center(), { x: 7, y: 0, hits: 2 });
  third.alive = false;
  other.x = 6;
  assert.deepEqual(center(), { x: 5, y: 0, hits: 2 });
});

test('marksman rejects all five covered roll endpoints and preserves combo gap', () => {
  const s = scene('marksman', 2);
  s.h._nextCastAt = 1;
  let attempts = 0;
  s.w._covering = () => { attempts++; return {}; };
  s.w._diveOk = () => true;
  s.expect(null);
  assert.equal(attempts, 5);
  assert.equal(s.h._nextCastAt, 1);
});

test('mage and marksman ult count opponents converging over delay plus .3', () => {
  for (const id of ['mage', 'marksman']) {
    const s = scene(id, 8);
    s.h.cooldowns = [1, 1, 0];
    s.add(21.6)._vx = -12;
    s.expect(2);
  }
});
