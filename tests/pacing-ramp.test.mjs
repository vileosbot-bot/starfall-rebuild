import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../dist/sim.js';

function worldAt(time) {
  const world = new World({ noBots: true, noSpawns: true, autoBuy: false });
  world.time = time;
  return world;
}

function spawnMelee(world, x = 0, y = 0) {
  world._spawnMinion({ team: 'blue', lane: 'mid', variant: 'melee', x, y });
  return world.entities.at(-1);
}

function outerTower(world) {
  return world.entities.find(e => e.type === 'tower' && e.team === 'red' && e.lane === 'mid' && e.tier === 1);
}

test('outer tower damage ramps continuously after 660 seconds', () => {
  for (const [time, expectedDamage] of [[659, 60], [660, 60], [700, 68], [900, 108]]) {
    const world = worldAt(time);
    const tower = outerTower(world);
    spawnMelee(world, tower.x + 1, tower.y);
    world._buildGrid();
    const hp = tower.hp;
    world._damage(world.player, tower, 60, 'true');
    assert.ok(Math.abs(hp - tower.hp - expectedDamage) < 1e-8, 'tower damage at ' + time);
  }
});

test('nearby attacking minion removes the 60% backdoor reduction', () => {
  const world = worldAt(660);
  const tower = outerTower(world);
  world._buildGrid();
  assert.equal(world._damage(world.player, tower, 100, 'true'), 40);
  spawnMelee(world, tower.x + 1, tower.y);
  world._buildGrid();
  assert.equal(world._damage(world.player, tower, 100, 'true'), 100);
});

test('melee minion at 720 seconds gains one minute of 22% overtime growth', () => {
  const minion = spawnMelee(worldAt(720));
  const hp = (1100 + 12 * 75) * 1.22;
  assert.equal(minion.hp, hp);
  assert.equal(minion.maxHp, hp);
  assert.equal(minion.ad, (58 + 12 * 4) * 1.22);
});

test('melee minion at 90 seconds has 1.5 minutes of base growth', () => {
  const minion = spawnMelee(worldAt(90));
  assert.deepEqual([minion.hp, minion.maxHp, minion.ad], [1212.5, 1212.5, 64]);
});

test('mossback at 90 seconds has 1.5 minutes of base growth', () => {
  const world = worldAt(90);
  const camp = world._camps.find(c => c.variant === 'mossback');
  world._spawnCamp(camp);
  const monster = world.entities.find(e => e.id === camp.members[0]);
  assert.deepEqual([monster.hp, monster.maxHp, monster.ad], [2425, 2425, 77.5]);
});
