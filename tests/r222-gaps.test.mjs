import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../dist/sim.js';

function scene() {
  const w = new World({ noBots: true, noSpawns: true, autoBuy: false, heroId: 'tank' });
  const camp = w._camps.find(c => c.variant === 'abyss_drake');
  w._spawnCamp(camp);
  const drake = w.getEntity(camp.members[0]);
  return { w, drake, hero: w.player };
}

function engage(w, drake, hero, d) {
  w.time = 100;
  Object.assign(hero, { x: drake.x + d, y: drake.y });
  w._buildGrid();
  w._damage(hero, drake, 10, 'physical', 'attack');
  assert.equal(drake.targetId, hero.id);
  assert.equal(drake._specialAt, 104);
}

const breathJobs = (w, drake) => w._pending.filter(j => j.kind === 'breath' && j.sourceId === drake.id);
const basicJobs = (w, drake) => w._pending.filter(j => j.kind === 'basic' && j.sourceId === drake.id);

// GAP-065: zW @1887000, the trigger uses center distance <= 6.5, not < 8.
test('GAP-065: first breath requires both the combat timer and inclusive 6.5 range', () => {
  for (const [d, expected] of [[6.499, 4], [6.5, 4], [6.501, 0], [7, 0], [7.999, 0]]) {
    const { w, drake, hero } = scene();
    engage(w, drake, hero, d);
    w.time = 103.999;
    w._tickMonster(drake, 0);
    assert.equal(breathJobs(w, drake).length, 0, `not due at distance ${d}`);
    w.time = 104;
    w._tickMonster(drake, 0);
    assert.equal(breathJobs(w, drake).length, expected, `due at distance ${d}`);
    assert.equal(drake._specialAt, expected ? 116 : 104);
  }
});

// GAP-067: PW @1886399, completion gives a one-shot minimum attack cooldown.
test('GAP-067: breath completion prevents a basic attack for 0.5 seconds, without refreshing the lock', () => {
  const { w, drake, hero } = scene();
  engage(w, drake, hero, 3);
  w.time = 104;
  w._tickMonster(drake, 0);
  assert.equal(breathJobs(w, drake).length, 4);
  const end = drake._breathUntil;
  w.time = end - .01;
  w._tickMonster(drake, 0);
  assert.equal(drake.attackTimer, 0);
  assert.equal(basicJobs(w, drake).length, 0);
  w.time = end;
  w._tickMonster(drake, 0);
  assert.equal(drake.attackTimer, .5);
  assert.equal(basicJobs(w, drake).length, 0);
  w.time = end + .25;
  w._timers(drake, .25);
  w._tickMonster(drake, 0);
  assert.equal(drake.attackTimer, .25);
  assert.equal(basicJobs(w, drake).length, 0);
  w.time = end + .5;
  w._timers(drake, .25);
  w._tickMonster(drake, 0);
  assert.equal(basicJobs(w, drake).length, 0, 'recovery ends at windup start, not projectile launch');
  assert.ok(drake.attackTimer > .5, 'normal drake attack cooldown is installed after recovery');
  assert.ok(Math.abs(drake._basicWindup.at - (end + .5 + .245)) < 1e-8);
  w.time = end + .5 + .244;
  w._tickMonster(drake, 0);
  assert.equal(basicJobs(w, drake).length, 0);
  w.time = end + .5 + .245;
  w._tickMonster(drake, 0);
  assert.equal(basicJobs(w, drake).length, 1);
});

test('GAP-067: a longer current attack cooldown is not shortened at breath completion', () => {
  const { w, drake, hero } = scene();
  engage(w, drake, hero, 3);
  w.time = 104;
  w._tickMonster(drake, 0);
  assert.equal(breathJobs(w, drake).length, 4);
  w.time = drake._breathUntil;
  drake.attackTimer = .9;
  w._tickMonster(drake, 0);
  assert.equal(drake.attackTimer, .9);
  assert.equal(basicJobs(w, drake).length, 0);
});

function hitScene() {
  const { w, drake, hero } = scene();
  const enemy = w.entities.find(e => e.type === 'hero' && e.team === 'red');
  // Isolate hit resolution from unrelated map occupants and structure protection.
  w.entities = [drake, hero, enemy];
  Object.assign(drake, { x: 0, y: 0 });
  Object.assign(hero, { x: 30, y: 30 });
  Object.assign(enemy, { x: -30, y: -30 });
  return { w, drake, hero, enemy };
}

function unit(w, type, team, d, a = 0, radius = .5) {
  const e = w._unit(type, team, d * Math.cos(a), d * Math.sin(a), type);
  Object.assign(e, { hp: 1000, maxHp: 1000, radius });
  w.entities.push(e);
  return e;
}

function pulse(w, drake, facing = 0) {
  w._buildGrid();
  w._pending.push({ kind: 'breath', at: w.time, sourceId: drake.id,
    x: drake.x, y: drake.y, facing, damage: 100 });
  w._processPending();
  assert.equal(breathJobs(w, drake).length, 0);
}

// GAP-068: IW @1885926, both teams' heroes and minions, but not neutral/structures/dead units.
test('GAP-068: a breath pulse damages both teams of heroes and minions only', () => {
  const { w, drake, hero, enemy } = hitScene();
  Object.assign(hero, { x: 4, y: .2 });
  Object.assign(enemy, { x: 4, y: -.2 });
  const blue = unit(w, 'minion', 'blue', 4, .1);
  const red = unit(w, 'minion', 'red', 4, -.1);
  const neutralMinion = unit(w, 'minion', 'neutral', 4);
  const neutralMonster = unit(w, 'monster', 'neutral', 4);
  const tower = unit(w, 'tower', 'blue', 4);
  Object.assign(tower, { tier: 1, lane: 'mid' });
  const core = unit(w, 'core', 'red', 4);
  const dead = unit(w, 'minion', 'blue', 4);
  dead.alive = false;
  assert.ok(w.isStructureVulnerable(tower));
  assert.ok(w.isStructureVulnerable(core));
  const hp = [hero.hp, enemy.hp];
  pulse(w, drake);
  assert.ok(hero.hp < hp[0]);
  assert.ok(enemy.hp < hp[1]);
  assert.equal(blue.hp, 900);
  assert.equal(red.hp, 900);
  for (const e of [neutralMinion, neutralMonster, tower, core, dead]) assert.equal(e.hp, 1000, e.type);
});

// GAP-069: IW @1885926, the radius expands the angular edge by asin(r / d).
test('GAP-069: angular and radial boundary hits use each target radius', () => {
  const { w, drake, hero } = hitScene();
  const d = 4, r = .5, edge = Math.PI / 6 + Math.asin(r / d);
  const inner = unit(w, 'minion', 'blue', d, edge - .001, r);
  const mirror = unit(w, 'minion', 'red', d, -edge + .001, r);
  const outer = unit(w, 'minion', 'blue', d, edge + .001, r);
  const larger = unit(w, 'minion', 'red', d, edge + .001, .9);
  const radialIn = unit(w, 'minion', 'blue', 7.5 + r - .001, 0, r);
  const radialOut = unit(w, 'minion', 'blue', 7.5 + r + .001, 0, r);
  const heroAngle = Math.PI / 6 + Math.asin(hero.radius / d) - .001;
  Object.assign(hero, { x: d * Math.cos(heroAngle), y: d * Math.sin(heroAngle) });
  const heroHp = hero.hp;
  pulse(w, drake);
  for (const e of [inner, mirror, larger, radialIn]) assert.equal(e.hp, 900);
  for (const e of [outer, radialOut]) assert.equal(e.hp, 1000);
  assert.ok(hero.hp < heroHp, 'hero collision radius also extends the angular edge');
});

test('GAP-069: angle wrapping and a circle containing the cone origin remain finite', () => {
  const { w, drake } = hitScene();
  const facing = Math.PI - .02, d = 4, r = .5;
  const edge = Math.PI / 6 + Math.asin(r / d);
  const wrapped = unit(w, 'minion', 'blue', d, facing + edge - .001, r);
  const miss = unit(w, 'minion', 'red', d, facing + edge + .001, r);
  const origin = unit(w, 'minion', 'blue', 0, 0, r);
  pulse(w, drake, facing);
  assert.equal(wrapped.hp, 900);
  assert.equal(miss.hp, 1000);
  assert.equal(origin.hp, 900);
});
