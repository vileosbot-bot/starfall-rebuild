import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../dist/sim.js';

function arena() {
  const world = new World({ noBots: true, noSpawns: true, autoBuy: false });
  const allies = world.entities.filter(e => e.type === 'hero' && e.team === 'blue');
  const tower = world.entities.find(e => e.type === 'tower' && e.team === 'red');
  return { world, allies, tower };
}

// Index the heroes while alive, then resolve both deaths before the next grid rebuild.
function group(world, ...units) {
  for (const unit of units) Object.assign(unit, { x: 0, y: 0 });
  world._buildGrid();
}

function defeat(world, source, target) {
  world._damage(source, target, 1e7, 'true', 'skill');
  assert.equal(target.alive, false);
}

test('nearby minion rewards and XP shares count only living bystanders', () => {
  const { world, allies: [killer, living, dead], tower } = arena();
  world._spawnWave();
  world._processPending();
  const minion = world.entities.find(e => e.type === 'minion' && e.team === 'red' && e.variant === 'melee');
  group(world, killer, living, dead, minion);
  defeat(world, tower, dead);
  const startingGold = dead.gold;
  const livingGold = living.gold;
  defeat(world, killer, minion);
  assert.equal(dead.gold, startingGold);
  assert.equal(dead.xp, 0);
  assert.equal(living.gold - livingGold, Math.round(56 * .35));
  assert.equal(living.xp, 95 * .7);
  assert.equal(killer.xp, living.xp);
});

test('a nearby dead ally receives no monster XP and leaves the killer the full share', () => {
  const { world, allies: [killer, dead], tower } = arena();
  const camp = world._camps.find(c => c.variant === 'frost_golem');
  world._spawnCamp(camp);
  const monster = world.getEntity(camp.members[0]);
  group(world, killer, dead, monster);
  defeat(world, tower, dead);
  defeat(world, killer, monster);
  assert.equal(dead.xp, 0);
  assert.equal(killer.xp, 138);
});

test('a dead contributor retains hero assist credit while a dead bystander gets no XP', () => {
  const { world, allies: [killer, helper, bystander], tower } = arena();
  const victim = world.entities.find(e => e.type === 'hero' && e.team === 'red');
  group(world, killer, helper, bystander, victim);
  world._damage(helper, victim, 10, 'true', 'skill');
  defeat(world, tower, helper);
  defeat(world, tower, bystander);
  const helperGold = helper.gold;
  defeat(world, killer, victim);
  assert.equal(bystander.xp, 0);
  assert.equal(helper.assists, 1);
  assert.ok(helper.gold > helperGold);
  // GAP-238: two tower executions each grant victim 168 XP, raising victim to Lv.2 before the kill.
  assert.equal(helper.xp, 196 * .7);
  assert.equal(killer.xp, helper.xp);
});
