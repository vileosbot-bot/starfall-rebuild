import test from 'node:test';
import assert from 'node:assert/strict';
import { HEROES, World } from '../dist/sim.js';

const advance = (w, seconds) => { for (let i = 0; i < Math.round(seconds * 20); i++) w.step(.05); };
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const skill = (h, slot) => HEROES.find(d => d.id === h.heroId).skills[slot];

function scene(heroId) {
  const w = new World({ noBots: true, noSpawns: true, autoBuy: false, heroId });
  const h = w.player, e = w.entities.find(e => e.type === 'hero' && e.team === 'red');
  Object.assign(h, { x: 0, y: 0, skillLevels: [1, 1, 1] });
  Object.assign(e, { x: 2, y: 0 });
  e.visibleTo.blue = true;
  w._buildGrid();
  return { w, h, e };
}

test('GAP-017/024/025: spin delays the first tick, clears slow and disarms', () => {
  const { w, h, e } = scene('fighter'), hp = e.hp;
  const { duration, tick } = skill(h, 2).values;
  Object.assign(h, { slowTimer: 2, slowAmount: .4 });
  assert.equal(w._cast(h, 2, h.x, h.y).ok, true);
  assert.equal(h.slowTimer, 0);
  assert.equal(h.slowAmount, 0);
  const z = w._zones.find(z => z.sourceId === h.id && z.style === 'spin');
  assert.equal(z.remaining, Math.round(duration / tick));
  assert.ok(Math.abs(z.next - w.time - .1) < 1e-8);
  advance(w, .05); assert.equal(e.hp, hp);
  advance(w, .10); assert.ok(e.hp < hp);
  h.attackTimer = 0;
  assert.equal(w._basicAttack(h, e), false);
  assert.equal(duration, 3);
  advance(w, duration - .20);
  h.attackTimer = 0;
  assert.equal(w._basicAttack(h, e), false);
  advance(w, .05);
  assert.equal(z.remaining, 0);
  h.attackTimer = 0;
  assert.equal(w._basicAttack(h, e), true);
});

test('GAP-018: a pull of 1.6 reaches the center from distance 1', () => {
  const { w, h, e } = scene('mage'), center = { x: 1, y: 0 };
  assert.equal(dist(e, center), 1);
  w._circleDamage(h, center, 3.4, 0, 'magic', { pull: 1.6 });
  assert.ok(dist(e, center) < .05);
});

test('GAP-026/028: no building crit and no RNG call at zero crit chance', () => {
  const { w, h, e } = scene('fighter');
  const t = w.entities.find(e => e.type === 'tower' && e.team === 'red' && e.tier === 1 && e.lane === 'mid');
  const random = w.random.bind(w), apply = w._applyBasic.bind(w), hits = [];
  let calls = 0;
  w.random = () => { calls++; return random(); };
  w._applyBasic = (source, target, raw, dtype, critical) => {
    hits.push({ raw, critical });
    return apply(source, target, raw, dtype, critical);
  };
  Object.assign(h, { x: t.x - 2.5, y: t.y, critChance: 0 });
  w._buildGrid();
  for (let i = 0; i < 3; i++) {
    Object.assign(h, { attackTimer: 0, _critUntil: w.time + 5 });
    assert.equal(w._basicAttack(h, t), true);
    assert.equal(h._critUntil, 0);
  }
  Object.assign(h, { x: 0, y: 0, attackTimer: 0 });
  w._buildGrid();
  assert.equal(w._basicAttack(h, e), true);
  assert.deepEqual(hits, Array.from({ length: 4 }, () => ({ raw: h.ad, critical: false })));
  assert.equal(calls, 0);
});

test('GAP-027: assassin s1 subtracts 40 percent of CDR-adjusted maximum cooldown', () => {
  const { w, h, e } = scene('assassin'), def = skill(h, 0);
  h.cdr = .2;
  const cdMax = def.cooldowns[0] * (1 - h.cdr);
  const hit = w._skillHit.bind(w);
  let hitHero = false;
  w._skillHit = (source, target, ...args) => {
    hit(source, target, ...args);
    if (source === h && target === e) {
      assert.ok(Math.abs(h.cooldowns[0] - (cdMax - .05)) < 1e-8);
      h.cooldowns[0] = cdMax - .2;
      hitHero = true;
    }
  };
  assert.equal(w._cast(h, 0, e.x, e.y).ok, true);
  assert.equal(hitHero, false);
  w.step(.05);
  assert.equal(hitHero, true);
  assert.ok(Math.abs(h.cooldowns[0] - Math.max(0, cdMax - .2 - cdMax * .4)) < 1e-8);
});

test('GAP-022/023: tank lands after leapTime and takes damage during control immunity', () => {
  const { w, h, e } = scene('tank'), { leapTime } = skill(h, 2).values;
  e.x = 4; e.y = 0; h.visibleTo.red = true;
  e.items[0]='winter_scepter'; w._recalculate(e);
  w._buildGrid();
  const hp = e.hp;
  assert.equal(w._cast(h, 2, 2, 0).ok, true);
  assert.equal(e.hp, hp);
  assert.equal(e.stunTimer, 0);
  assert.equal(w._zones.some(z => z.style === 'tank'), false);
  assert.equal(w._validTarget(e, h), true);
  const ownHp = h.hp;
  w._skillHit(e, h, 100, 'physical', { stun: 1, slow: .4, slowDur: 1 });
  assert.ok(h.hp < ownHp);
  assert.equal(h.stunTimer, 0);
  assert.equal(h.slowTimer, 0);
  assert.equal(h.slowAmount, 0);
  assert.equal(leapTime, .65);
  assert.equal(h.x, 0);
  advance(w, .30);
  assert.ok(Math.abs(h.x - 2 * .30 / leapTime) < 1e-8);
  const airborneX = h.x;
  w._circleDamage(e, e, 5, 0, 'magic', { pull: 1.6 });
  assert.equal(h.x, airborneX);
  advance(w, leapTime - .35);
  assert.ok(h.x > airborneX && h.x < 2);
  assert.equal(e.hp, hp);
  assert.equal(e.stunTimer, 0);
  assert.equal(w._zones.some(z => z.style === 'tank'), false);
  advance(w, .05);
  assert.equal(h.x, 2);
  assert.ok(e.hp < hp);
  assert.ok(e.stunTimer > 0);
  assert.ok(e.slowTimer > 0);
  assert.ok(w._zones.some(z => z.sourceId === h.id && z.style === 'tank'));
  advance(w, .05);
  const landedHp = h.hp;
  w._skillHit(e, h, 100, 'physical', { stun: 1, slow: .4, slowDur: 1 });
  assert.ok(h.hp < landedHp);
  assert.equal(h.stunTimer, 0);
  assert.equal(h.slowTimer, 0);
  advance(w, .05);
  w._skillHit(e, h, 0, 'physical', { stun: 1, slow: .4, slowDur: 1 });
  assert.ok(h.stunTimer > 0);
  assert.ok(h.slowTimer > 0);
});

test('GAP-022: a dead tank cannot settle its pending landing', () => {
  const { w, h, e } = scene('tank'), hp = e.hp;
  assert.equal(w._cast(h, 2, 2, 0).ok, true);
  Object.assign(h, { hp: 0, alive: false, respawnTimer: 10 });
  advance(w, skill(h, 2).values.leapTime + .05);
  assert.equal(e.hp, hp);
  assert.equal(e.stunTimer, 0);
  assert.equal(w._zones.some(z => z.style === 'tank'), false);
  assert.equal(w._pending.some(job => job.kind === 'tank_ult_land'), false);
});

test('GAP-019/020/021: assassin vanishes then strikes behind the current target', () => {
  const { w, h, e } = scene('assassin'), def = skill(h, 2);
  const { vanish, missingRatio, damage, adRatio } = def.values;
  const start = { x: h.x, y: h.y }, hp = e.hp, ownHp = h.hp;
  h.visibleTo.red = true;
  assert.equal(w._validTarget(e, h), true);
  const applyDamage = w._damage.bind(w);
  const strikes = [];
  w._damage = (source, target, amount, dtype, reason, ...rest) => {
    if (source === h && target === e && reason === 'skill') strikes.push(amount);
    return applyDamage(source, target, amount, dtype, reason, ...rest);
  };
  assert.equal(w._cast(h, 2, e.x, e.y).ok, true);
  assert.equal(e.hp, hp);
  assert.equal(dist(h, start), 0);
  assert.equal(w._validTarget(e, h), false);
  w._skillHit(e, h, 100, 'physical', { stun: 1, slow: .4, slowDur: 1 });
  assert.equal(h.hp, ownHp);
  assert.equal(h.stunTimer, 0);
  assert.equal(h.slowTimer, 0);
  // Change position, facing and HP AFTER casting; settle against the live state.
  Object.assign(e, { x: 4, y: 0, facing: Math.PI / 2, hp: e.maxHp * .75, hpRegen: 0 });
  const strikeHp = e.hp;
  const expected = damage[0] + adRatio * h.ad + missingRatio * (e.maxHp - strikeHp);
  w._buildGrid();
  assert.equal(vanish, .35);
  advance(w, vanish - .05);
  assert.equal(e.hp, strikeHp);
  assert.equal(dist(h, start), 0);
  assert.equal(strikes.length, 0);
  advance(w, .05);
  assert.ok(e.hp < strikeHp);
  assert.equal(strikes.length, 1);
  assert.ok(Math.abs(strikes[0] - expected) < 1e-8);
  const offset = e.radius + h.radius + .3, a = e.facing + Math.PI;
  assert.ok(Math.abs(dist(h, e) - offset) < .05);
  assert.ok(dist(h, { x: e.x + Math.cos(a) * offset, y: e.y + Math.sin(a) * offset }) < .05);
  assert.ok(Math.abs(h.facing - Math.PI / 2) < .05);
  assert.equal(w._validTarget(e, h), true);
  w._skillHit(e, h, 0, 'physical', { stun: 1 });
  assert.ok(h.stunTimer > 0);
});

test('GAP-019: death of either participant cancels the pending strike', () => {
  for (const dead of ['target', 'source']) {
    const { w, h, e } = scene('assassin'), hp = e.hp;
    const start = { x: h.x, y: h.y };
    assert.equal(w._cast(h, 2, e.x, e.y).ok, true);
    advance(w, .30);
    Object.assign(dead === 'target' ? e : h, { hp: 0, alive: false, respawnTimer: 10 });
    advance(w, .05);
    assert.equal(dist(h, start), 0);
    assert.equal(e.hp, dead === 'target' ? 0 : hp);
    assert.equal(w._pending.some(job => job.kind === 'assassin_ult_strike'), false);
    assert.equal(w.effects.some(fx => fx.vfx === 'assassin_ult_strike'), false);
  }
});
