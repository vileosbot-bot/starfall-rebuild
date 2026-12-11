import test from 'node:test';
import assert from 'node:assert/strict';
import { HEROES, World } from '../dist/sim.js';

const advance = (w, seconds) => { for (let i = 0; i < Math.round(seconds * 20); i++) w.step(.05); };
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-7, `${actual} != ${expected}`);
const skill = (h, slot) => HEROES.find(d => d.id === h.heroId).skills[slot];

function scene(heroId, d = 2) {
  const w = new World({ noBots: true, noSpawns: true, autoBuy: false, heroId });
  const h = w.player, e = w.entities.find(e => e.type === 'hero' && e.team === 'red');
  Object.assign(h, { x: 0, y: 0, skillLevels: [1, 1, 1], manaRegen: 0, _buyTimer: 10 });
  Object.assign(e, { x: d, y: 0, hpRegen: 0, _buyTimer: 10, _revealedUntil: 10 });
  // Prevent unrelated towers and heroes from damaging the test targets.
  w.entities = [h, e];
  e.visibleTo.blue = true;
  w._buildGrid();
  return { w, h, e };
}

test('GAP-244: ultimates use the full cast time', () => {
  for (const [id, expected] of [['mage', .4], ['tank', .65], ['marksman', .4], ['assassin', .35]]) {
    const { w, h } = scene(id);
    assert.equal(w._cast(h, 2, 2, 0).ok, true);
    near(h._castingUntil - w.time, expected);
  }
});

test('GAP-245: only the three specified mobility skills have zero lock', () => {
  for (const [id, slot] of [['tank', 0], ['marksman', 1], ['assassin', 0]]) {
    const { w, h } = scene(id);
    assert.equal(w._cast(h, slot, 2, 0).ok, true);
    assert.ok(h._castingUntil <= w.time);
  }
  const { w, h } = scene('fighter');
  assert.equal(w._cast(h, 1, 2, 0).ok, true);
  near(h._castingUntil - w.time, .05);
});

test('GAP-246: queue does not spend mana or start cooldown until execution', () => {
  const { w, h } = scene('mage');
  assert.equal(w._cast(h, 0, 2, 0).ok, true);
  const mp = h.mp;
  assert.deepEqual(w._cast(h, 1, 2, 0), { ok: true, queued: true });
  assert.equal(h.mp, mp);
  assert.equal(h.cooldowns[1], 0);
  assert.deepEqual(h._pendingCast, { slot: 1, x: 2, y: 0, until: w.time + .6 });
  advance(w, .15);
  assert.equal(h.mp, mp);
  assert.equal(h.cooldowns[1], 0);
  advance(w, .1);
  assert.ok(h.cooldowns[1] > 0);
  near(h.mp, mp - skill(h, 1).manaCosts[0]);
  assert.equal(h._pendingCast, null);
});

test('GAP-246: newest pending cast replaces the previous one', () => {
  const { w, h } = scene('mage');
  assert.equal(w._cast(h, 0, 2, 0).ok, true);
  assert.equal(w._cast(h, 1, 2, 0).queued, true);
  assert.equal(w._cast(h, 2, 3, 0).queued, true);
  assert.equal(h._pendingCast.slot, 2);
  advance(w, .25);
  assert.equal(h.cooldowns[1], 0);
  assert.ok(h.cooldowns[2] > 0);
  assert.equal(h._pendingCast, null);
});

test('GAP-246: expired, stunned and dead casters discard pending casts', () => {
  for (const mode of ['expired', 'stunned', 'dead']) {
    const { w, h } = scene('mage');
    assert.equal(w._cast(h, 0, 2, 0).ok, true);
    assert.equal(w._cast(h, 1, 2, 0).queued, true);
    if (mode === 'expired') h._castingUntil = w.time + 2;
    if (mode === 'stunned') h.stunTimer = 1;
    if (mode === 'dead') Object.assign(h, { alive: false, hp: 0, respawnTimer: 10 });
    advance(w, .7);
    assert.equal(h._pendingCast, null);
    assert.equal(h.cooldowns[1], 0);
  }
});

test('GAP-246: stun, cooldown and insufficient mana reject queue requests', () => {
  const { w, h } = scene('mage');
  assert.equal(w._cast(h, 0, 2, 0).ok, true);
  h.stunTimer = 1;
  assert.equal(w._cast(h, 1, 2, 0).ok, false);
  h.stunTimer = 0;
  assert.equal(w._cast(h, 0, 2, 0).ok, false);
  h.mp = 0;
  assert.equal(w._cast(h, 1, 2, 0).ok, false);
  assert.ok(!h._pendingCast);
});

test('GAP-246: execution rechecks current mana and cooldown', () => {
  for (const mode of ['mana', 'cooldown']) {
    const { w, h } = scene('mage');
    assert.equal(w._cast(h, 0, 2, 0).ok, true);
    assert.equal(w._cast(h, 1, 2, 0).queued, true);
    if (mode === 'mana') h.mp = 0;
    else h.cooldowns[1] = 5;
    const mp = h.mp;
    advance(w, .25);
    assert.equal(h._pendingCast, null);
    assert.equal(h.mp, mp);
    if (mode === 'mana') assert.equal(h.cooldowns[1], 0);
    else near(h.cooldowns[1], 4.75);
  }
});

const physical = (h, e, raw) => raw * 600 / (600 + Math.max(0, e.armor * (1 - (h.armorPen || 0))));

test('GAP-013: fighter s1 resolves after .1s; caster stun does not cancel', () => {
  for (const stunned of [false, true]) {
    const { w, h, e } = scene('fighter'), hp = e.hp;
    assert.equal(w._cast(h, 0, e.x, e.y).ok, true);
    assert.equal(e.hp, hp);
    assert.equal(e.slowTimer, 0);
    if (stunned) h.stunTimer = .5;
    advance(w, .05);
    assert.equal(e.hp, hp);
    advance(w, .10);
    assert.ok(e.hp < hp);
    assert.ok(e.slowTimer > 0);
    near(e.slowAmount, skill(h, 0).values.slow);
  }
});

test('GAP-013: death before the windup ends cancels fighter s1', () => {
  const { w, h, e } = scene('fighter'), hp = e.hp;
  assert.equal(w._cast(h, 0, e.x, e.y).ok, true);
  advance(w, .05);
  assert.equal(e.hp, hp);
  Object.assign(h, { alive: false, hp: 0, respawnTimer: 10 });
  advance(w, .1);
  assert.equal(e.hp, hp);
  assert.equal(e.slowTimer, 0);
  assert.ok(!w._pending.some(j => j.kind === 'skill_hit' && j.sourceId === h.id));
});

test('GAP-013: fan rechecks target position using the cast facing', () => {
  const { w, h, e } = scene('fighter'), hp = e.hp;
  assert.equal(w._cast(h, 0, e.x, e.y).ok, true);
  h.facing = Math.PI;
  advance(w, .15);
  assert.ok(e.hp < hp);
  const next = scene('fighter'), nextHp = next.e.hp;
  assert.equal(next.w._cast(next.h, 0, next.e.x, next.e.y).ok, true);
  next.e.y = 4;
  next.e.x = 0;
  next.w._buildGrid();
  advance(next.w, .15);
  assert.equal(next.e.hp, nextHp);
});

test('GAP-014: mage s1 waits for .08s plus travel time', () => {
  const { w, h, e } = scene('mage', 6), hp = e.hp;
  assert.equal(w._cast(h, 0, e.x, e.y).ok, true);
  assert.equal(e.hp, hp);
  advance(w, .2);
  assert.equal(e.hp, hp);
  advance(w, .1);
  assert.equal(e.hp, hp); // .30 < .08 + 6/26
  advance(w, .1);
  assert.ok(e.hp < hp);
});

test('GAP-014: leaving the cast line avoids the pending wave', () => {
  const { w, h, e } = scene('mage', 6), hp = e.hp;
  assert.equal(w._cast(h, 0, e.x, e.y).ok, true);
  e.y += 3;
  w._buildGrid();
  advance(w, .7);
  assert.equal(e.hp, hp);
  assert.ok(!w._pending.some(j => j.kind === 'skill_hit' && j.targetId === e.id));
});

test('GAP-015: arrow deals 60 percent to a front minion and stops at the hero', () => {
  const { w, h, e } = scene('marksman', 8);
  const spawn = x => {
    w._spawnMinion({ team: 'red', lane: 'mid', variant: 'melee', x, y: 0 });
    const m = w.entities.at(-1);
    assert.equal(m.type, 'minion');
    Object.assign(m, { stunTimer: 2, _revealedUntil: 10 });
    m.visibleTo.blue = true;
    return m;
  };
  const front = spawn(4), rear = spawn(10);
  w._buildGrid();
  const hp = e.hp, frontHp = front.hp, rearHp = rear.hp;
  const v = skill(h, 0).values, raw = v.damage[0] + v.adRatio * h.ad;
  assert.equal(w._cast(h, 0, e.x, e.y).ok, true);
  assert.deepEqual([front.hp, e.hp, rear.hp], [frontHp, hp, rearHp]);
  advance(w, .2);
  assert.deepEqual([front.hp, e.hp, rear.hp], [frontHp, hp, rearHp]);
  advance(w, .1); // .12 + 4/32 = .245, before the hero hit.
  near(frontHp - front.hp, physical(h, front, raw * .6));
  assert.equal(e.hp, hp);
  assert.equal(rear.hp, rearHp);
  advance(w, .05);
  assert.equal(e.hp, hp); // .35 < .12 + 8/32
  advance(w, .05);
  near(hp - e.hp, physical(h, e, raw));
  advance(w, .3);
  assert.equal(rear.hp, rearHp);
});

test('GAP-016: three delayed daggers use full, half and half damage', () => {
  const { w, h, e } = scene('assassin', 2), hp = e.hp;
  const v = skill(h, 1).values, raw = v.damage[0] + v.adRatio * h.ad;
  assert.equal(w._cast(h, 1, e.x, e.y).ok, true);
  assert.equal(e.hp, hp);
  const jobs = w._pending.filter(j => j.kind === 'skill_hit' && j.targetId === e.id);
  assert.equal(jobs.length, 3);
  for (const j of jobs) near(j.at - w.time, .06 + 2 / 26);
  near(jobs[0].amount, raw);
  near(jobs[1].amount, raw * .5);
  near(jobs[2].amount, raw * .5);
  advance(w, .10);
  assert.equal(e.hp, hp);
  advance(w, .05);
  near(hp - e.hp, physical(h, e, raw * (1 + 2 * .5)));
  assert.ok(e.slowTimer > 0);
});
