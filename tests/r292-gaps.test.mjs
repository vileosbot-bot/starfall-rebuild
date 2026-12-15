import test from 'node:test';
import assert from 'node:assert/strict';
import { World, MAP, HEROES } from '../dist/sim.js';

const world = (options = {}) => new World({ noBots: true, noSpawns: true, autoBuy: false, heroId: 'fighter', ...options });
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);
const gold = (w, h, reason) => w.events.filter(e => e.type === 'gold' && e.unitId === h.id && e.reason === reason);
const pos = (e) => ({ x: e.x, y: e.y });
const minion = (w, team = 'red', lane = 'mid', x = 0, y = 0) => {
  w._spawnMinion({ team, lane, variant: 'melee', x, y });
  return w.entities.at(-1);
};

test('GAP-249: a living population of 420 does not truncate the next spawn', () => {
  const w = world();
  // Fill the live population directly: this isolates the cap from pathfinding cost.
  for (let i = 0; i < 420; i++) w.entities.push(w._unit('minion', 'blue', -50, -50, 'pressure'));
  const next = minion(w, 'red');
  assert.equal(w.entities.filter(e => e.type === 'minion' && e.alive).length, 421);
  assert.equal(next.variant, 'melee');
  assert.equal(next.team, 'red');
  assert.ok(w._near(next.x, next.y, .01).includes(next));
});

test('GAP-253: birth facing follows each lane tangent for both teams', () => {
  for (const team of ['blue', 'red']) for (const lane of ['top', 'mid', 'bot']) {
    const w = world(), path = MAP.lanes[lane];
    const a = path[team === 'blue' ? 0 : path.length - 1];
    const b = path[team === 'blue' ? 1 : path.length - 2];
    const e = minion(w, team, lane, a.x, a.y);
    near(Math.cos(e.facing), (b.x - a.x) / Math.hypot(b.x - a.x, b.y - a.y));
    near(Math.sin(e.facing), (b.y - a.y) / Math.hypot(b.x - a.x, b.y - a.y));
  }
});

test('GAP-254: one monsterSpawn per camp refresh, including two-member and epic camps', () => {
  const w = world();
  for (const variant of ['glimwing', 'abyss_drake']) {
    const camp = w._camps.find(c => c.variant === variant);
    const spawned = () => w.events.filter(e => e.type === 'monsterSpawn' && e.campId === camp.id);
    for (let round = 1; round <= 2; round++) {
      w._spawnCamp(camp);
      assert.equal(camp.members.length, camp.count);
      assert.equal(spawned().length, round);
      const e = spawned().at(-1);
      assert.deepEqual({ campId: e.campId, monsterType: e.monsterType, pos: e.pos, x: e.x, y: e.y }, { campId: camp.id, monsterType: variant, pos: pos(camp), ...pos(camp) });
      for (const id of [...camp.members]) w._kill(w.getEntity(id), null);
      w.time = camp.spawnAt;
    }
  }
  assert.equal(w.events.filter(e => e.type === 'announce' && e.key === 'epic_spawn').length, 2);
});

test('GAP-255: death immediately clears red/blue buffs and personal blessing, with no red on queued basics', () => {
  const w = world(), h = w.player;
  const enemy = w.entities.find(e => e.type === 'hero' && e.team === 'red');
  h._frostUntil = h._burnUntil = w.time + 70;
  h._starBlessed = true; w._blessing.blue = w.time + 80;
  w._recalculate(h); near(h.cdr, .2);
  w._kill(h, null);
  assert.equal(h._frostUntil, 0); assert.equal(h._burnUntil, 0);
  assert.equal(h._starBlessed, false); near(h.cdr, 0);
  assert.equal(w._blessing.blue, 80); // team blessing is independent (GAP-257)
  w._applyBasic(h, enemy, 10, 'physical', false);
  assert.equal(enemy._burn, undefined);
  assert.equal(enemy.slowTimer, 0);
  h.respawnTimer = 0; w._tickHero(h, .01);
  assert.equal(h.alive, true); assert.equal(h._frostUntil, 0); assert.equal(h._burnUntil, 0);
  assert.equal(h._starBlessed, true); near(h.cdr, 0);
});

test('GAP-256: blue buff expires before the first pending-hit phase, independently of buy timer', () => {
  const w = world(), h = w.player;
  h.items[0] = 'boots_arcane'; h._frostUntil = .08; h._buyTimer = 10;
  w._recalculate(h); near(h.cdr, .35);
  let recalcs = 0, observed = [];
  const recalculate = w._recalculate.bind(w), pending = w._processPending.bind(w);
  w._recalculate = (unit, ...args) => { if (unit === h) recalcs++; return recalculate(unit, ...args); };
  w._processPending = () => { observed.push(h.cdr); return pending(); };
  w.step(.04); near(h.cdr, .35); assert.equal(recalcs, 0);
  w.step(.04); near(h.cdr, .15); assert.equal(h._frostUntil, 0); assert.equal(recalcs, 1);
  w.step(.04); assert.equal(recalcs, 1);
  assert.equal(observed.length, 3); near(observed[0], .35); near(observed[1], .15); near(observed[2], .15);
});

test('GAP-386: friendly hero cannot claim a minion last hit or XP; hostile nearby hero still shares', () => {
  const w = world(), friendly = w.player;
  const hostile = w.entities.find(e => e.type === 'hero' && e.team === 'red');
  Object.assign(friendly, { x: 2, y: 0 }); Object.assign(hostile, { x: 3, y: 0 });
  const e = minion(w, 'blue');
  const before = [friendly.cs, friendly.gold, friendly.xp], other = hostile.gold;
  w._kill(e, friendly);
  assert.deepEqual([friendly.cs, friendly.gold, friendly.xp], before);
  assert.equal(hostile.cs, 0); assert.equal(hostile.gold - other, Math.round(56 * .35)); assert.ok(hostile.xp > 0);
  const next = minion(w, 'red');
  w._kill(next, friendly);
  assert.equal(friendly.cs, before[0] + 1); assert.equal(friendly.gold - before[1], 56); assert.ok(friendly.xp > before[2]);
});

test('GAP-388: gold events and player fallback text use kill/share/tower/monster position; epic team gold uses hero position', () => {
  const w = world(), h = w.player;
  const ally = w.entities.find(e => e.type === 'hero' && e.team === 'blue' && e !== h);
  const enemy = w.entities.find(e => e.type === 'hero' && e.team === 'red');
  Object.assign(h, { x: 2, y: 0 }); Object.assign(ally, { x: 4, y: 0 }); Object.assign(enemy, { x: 8, y: 0 });
  const m = minion(w, 'red');
  const check = (recipient, reason, target) => {
    const e = gold(w, recipient, reason).at(-1); assert.ok(e, reason);
    assert.deepEqual(pos(e), pos(target));
    if (recipient.isPlayer) {
      const fx = w.effects.filter(f => f.dtype === 'gold' && f.targetId === recipient.id).at(-1);
      assert.deepEqual(pos(fx), pos(target));
    }
  };
  w._kill(m, h); check(h, 'lastHit', m); check(ally, 'share', m);
  const shared = minion(w, 'red'); w._kill(shared, ally); check(h, 'share', shared);
  enemy._damagers.set(ally.id, w.time);
  w._kill(enemy, h); check(h, 'kill', enemy); check(ally, 'assist', enemy);
  const enemy2 = w.entities.find(e => e.type === 'hero' && e.team === 'red' && e.alive);
  enemy2._damagers.set(h.id, w.time); w._kill(enemy2, ally); check(h, 'assist', enemy2);
  const tower = w.entities.find(e => e.type === 'tower' && e.team === 'red' && e.tier === 1);
  w._kill(tower, h); check(h, 'tower', tower); check(ally, 'tower', tower);
  const camp = w._camps.find(c => c.variant === 'abyss_drake'); w._spawnCamp(camp);
  const epic = w.getEntity(camp.members[0]); w._kill(epic, h);
  assert.deepEqual(pos(gold(w, h, 'monster').at(-1)), pos(epic));
  check(h, 'epic', h); check(ally, 'epic', ally);
});

test('GAP-401: towerDestroyed uses destroyed team/id/lane/tier/position, legacy announce retains attacking team', () => {
  for (const towerTeam of ['blue', 'red']) {
    const w = world(), t = w.entities.find(e => e.type === 'tower' && e.team === towerTeam && e.tier === 1);
    const source = w.entities.find(e => e.type === 'hero' && e.team !== towerTeam);
    w._damage(source, t, 1e7, 'true');
    const events = w.events.filter(e => e.type === 'towerDestroyed'); assert.equal(events.length, 1);
    const e = events[0]; assert.equal(e.team, towerTeam); assert.equal(e.unitId, t.id);
    assert.equal(e.lane, t.lane); assert.equal(e.tier, t.tier); assert.deepEqual(e.pos, pos(t)); assert.deepEqual(pos(e), pos(t));
    assert.equal(w.events.find(e => e.type === 'tower').team, source.team);
    assert.equal(w.events.find(e => e.key === 'tower_destroyed').team, source.team);
  }
});

test('GAP-403: finish records one gameOver and endTime, freezes time and survives save/load', () => {
  for (const team of ['blue', 'red']) {
    const w = world(); assert.equal(w.endTime, null); w.time = 42;
    const core = w.entities.find(e => e.type === 'core' && e.team === team);
    const source = w.entities.find(e => e.type === 'hero' && e.team !== team);
    for (const t of w.entities.filter(e => e.type === 'tower' && e.team === team && e.lane === 'mid')) w._kill(t, source);
    w._damage(source, core, 1e7, 'true');
    assert.equal(w.winner, source.team); assert.equal(w.endTime, 42);
    const finish = w.events.filter(e => e.type === 'gameOver'); assert.equal(finish.length, 1);
    assert.equal(finish[0].winner, source.team); assert.equal(finish[0].time, 42);
    w.step(.05); w._damage(source, core, 1e7, 'true');
    assert.equal(w.time, 42); assert.equal(w.events.filter(e => e.type === 'gameOver').length, 1);
    const restored = World.deserialize(w.serialize()); assert.equal(restored.endTime, 42); assert.equal(restored.winner, source.team);
  }
});

// Regression for the withdrawn GAP-412: movement helpers must not require a
// battle spatial grid or an entity collection in an isolated navigation world.
test('r292 rework: legal offset and sliced walk work without battle grid state', () => {
  const w = Object.create(World.prototype);
  Object.assign(w, { time: 0, _buildings: [], _navGrids: new Map() });
  const e = { id: 1, type: 'hero', x: 0, y: 0, radius: .5, alive: true };
  assert.equal(w._offset(e, .25, 0), true);
  near(e.x, .25); near(e.y, 0);
  assert.equal(w._walk(e, -.75, 0, true), true);
  near(e.x, -.5); near(e.y, 0);
  assert.equal(Object.hasOwn(w, '_grid'), false);
  assert.equal(Object.hasOwn(w, 'entities'), false);
});

test('GAP-413: on-hit magic shares shield, HP loss, reflection, and lifesteal settlement; buildings exempt', () => {
  const w = world(), h = w.player;
  const foe = w.entities.find(e => e.type === 'hero' && e.team === 'red');
  Object.assign(h, { hp: 1000, mr: 0, lifesteal: .2, armorPen: 0, magicPen: 0 });
  h.items[0] = 'sunchaser_bow';
  Object.assign(foe, { armor: 300, mr: 600, shield: 20, hp: 1000, invulnerableTimer: 0 });
  foe.items[0] = 'thorn_mail';
  const expected = 120 * 600 / 900 + 45 * 600 / 1200;
  w._applyBasic(h, foe, 120, 'physical', false);
  near(foe.hp, 1000 - (expected - 20)); near(foe.shield, 0);
  near(h.hp, 1000 - expected * .18 + expected * .2);
  near(h.heroDamage, expected - 20);
  assert.equal(w.effects.filter(f => f.kind === 'hit' && f.targetId === foe.id).length, 1);
  const t = w.entities.find(e => e.type === 'tower' && e.team === 'red' && e.tier === 1);
  let bonus; const damage = w._damage.bind(w);
  w._damage = (...args) => { if (args[1] === t) bonus = args[7]; return damage(...args); };
  w._applyBasic(h, t, 120, 'physical', false); assert.equal(bonus, 0);
});

test('GAP-413: magic bonus can kill in the same packet and contributes to capped lifesteal', () => {
  const w = world(), h = w.player;
  const foe = w.entities.find(e => e.type === 'hero' && e.team === 'red');
  h.items[0] = 'sunchaser_bow'; h.lifesteal = .2; h.hp = 1000;
  Object.assign(foe, { armor: 0, mr: 0, hp: 125 });
  // Keep XP level-up recovery outside this isolated damage assertion.
  h.level = 15;
  w._applyBasic(h, foe, 100, 'physical', false);
  assert.equal(foe.alive, false); near(h.hp, 1025); assert.equal(h.kills, 1);
  near(h.heroDamage, 125);
  assert.equal(w.effects.filter(f => f.kind === 'hit' && f.targetId === foe.id).length, 1);
});

test('r292 contract: Cheng Yaojin base move speed remains 6.3', () => {
  assert.equal(HEROES.find(h => h.id === 'fighter').stats.speed, 6.3);
  assert.equal(world().player.speed, 6.3);
});
