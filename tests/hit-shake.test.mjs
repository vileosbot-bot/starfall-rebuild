import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../dist/sim.js';

function arena(heroId = 'fighter') {
  const world = new World({ heroId, noBots: true, noSpawns: true, autoBuy: false });
  const player = world.player;
  const enemy = world.entities.find(e => e.type === 'hero' && e.team === 'red');
  Object.assign(player, { x: 0, y: 0 });
  Object.assign(enemy, { x: 1, y: 0 });
  enemy.visibleTo.blue = player.visibleTo.red = true;
  world._buildGrid();
  return { world, player, enemy };
}

function hit(kind, source, target, critical = false) {
  return { x: target.x, y: target.y, kind, critical, sourceId: source.id, targetId: target.id };
}

test('hero skill records the target position and expires at the next step', () => {
  const { world, player, enemy } = arena();
  assert.deepEqual(world.hitShakes, []);
  assert.ok(world.command({ type: 'cast', slot: 0, x: enemy.x, y: enemy.y }).ok);
  assert.deepEqual(world.hitShakes, []);
  world.step(.05);
  assert.deepEqual(world.hitShakes, []);
  // Body separation runs after pending hits; capture the impact position before that step.
  const expectedHit = hit('skill', player, enemy);
  world.step(.05);
  assert.deepEqual(world.hitShakes, [expectedHit]);
  world.step(1 / 30);
  assert.deepEqual(world.hitShakes, []);
});

test('only a critical basic against a non-player records a hit', () => {
  const { world, player, enemy } = arena();
  assert.ok(world._basicAttack(player, enemy));
  assert.ok(player._basicWindup);
  world.time = player._basicWindup.at;
  world._advanceBasicWindup(player);
  assert.deepEqual(world.hitShakes, []);
  player.attackTimer = 0;
  player._critUntil = world.time + 1;
  assert.ok(world._basicAttack(player, enemy));
  assert.ok(player._basicWindup);
  assert.deepEqual(world.hitShakes, []);
  world.time = player._basicWindup.at;
  world._advanceBasicWindup(player);
  assert.deepEqual(world.hitShakes, [hit('basic', player, enemy, true)]);
});

test('marksman rolls once on projectile impact and records the current position', () => {
  const { world, player, enemy } = arena('marksman');
  player.critChance = .5;
  let rolls = 0;
  world.random = () => ++rolls === 1 ? .25 : .75;
  assert.ok(world._basicAttack(player, enemy));
  assert.ok(player._basicWindup);
  assert.equal(rolls, 0);
  assert.deepEqual(world.hitShakes, []);
  world.time = player._basicWindup.at;
  world._advanceBasicWindup(player);
  assert.equal(rolls, 0);
  assert.deepEqual(world.hitShakes, []);
  enemy.x += 2;
  world.time += 1;
  world._processPending();
  assert.deepEqual(world.hitShakes, [hit('basic', player, enemy, true)]);
  assert.equal(rolls, 1);
});

test('each basic or skill on the player records once and leaves announcements intact', () => {
  const { world, player, enemy } = arena();
  const events = world.events.slice();
  world._applyBasic(enemy, player, 50, 'physical', false);
  world._applyBasic(enemy, player, 50, 'physical', true);
  world._skillHit(enemy, player, 50, 'magic');
  assert.deepEqual(world.hitShakes.splice(0), [
    hit('basic', enemy, player), hit('basic', enemy, player, true), hit('skill', enemy, player),
  ]);
  assert.deepEqual(world.events, events);
});

test('tower hits on the player use tower kind even when a shield absorbs the blow', () => {
  const { world, player } = arena();
  const tower = world.entities.find(e => e.type === 'tower' && e.team === 'red');
  player.shield = 500;
  const hp = player.hp;
  world._applyBasic(tower, player, 50, 'physical', false);
  assert.equal(player.hp, hp);
  assert.deepEqual(world.hitShakes, [hit('tower', tower, player)]);
  player.invulnerableTimer = 1;
  world._applyBasic(tower, player, 50, 'physical', false);
  assert.equal(world.hitShakes.length, 1);
});

test('minion basics only record hits against the player', () => {
  const { world, player } = arena();
  world._spawnMinion({ variant: 'melee', team: 'red', lane: 'mid', x: 0, y: 1 });
  const minion = world.entities.at(-1);
  const ally = world.entities.find(e => e.type === 'hero' && e.team === player.team && e !== player);
  world._applyBasic(minion, ally, minion.ad, 'physical', false);
  world._applyBasic(minion, player, minion.ad, 'physical', false);
  assert.deepEqual(world.hitShakes, [hit('basic', minion, player)]);
});
