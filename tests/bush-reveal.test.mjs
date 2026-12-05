import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, World } from '../dist/sim.js';

function advance(world, ticks) {
  for (let i = 0; i < ticks; i++) world.step(.05);
}

function bushEncounter() {
  const world = new World({ heroId: 'mage', noBots: true, noSpawns: true, autoBuy: false });
  const caster = world.player;
  const observer = world.entities.find(e => e.type === 'hero' && e.team === 'red');
  const bush = MAP.bushes[0];
  caster.x = bush.reduce((sum, p) => sum + p.x, 0) / bush.length;
  caster.y = bush.reduce((sum, p) => sum + p.y, 0) / bush.length;
  observer.x = caster.x + 7;
  observer.y = caster.y;
  advance(world, 4);
  assert.equal(caster.inBush, 0);
  assert.equal(observer.inBush, -1);
  assert.equal(caster.visibleTo.red, false);
  return { world, caster, observer };
}

test('casting from a bush reveals the hero for 1.5 seconds even if the skill misses', () => {
  const { world, caster } = bushEncounter();
  const castTime = world.time;
  assert.equal(world.command({ type: 'cast', slot: 0, x: caster.x, y: caster.y + 5 }).ok, true);
  assert.equal(caster._revealedUntil, castTime + 1.5);
  advance(world, 4);
  assert.equal(caster.visibleTo.red, true);
  advance(world, 24);
  assert.equal(caster.visibleTo.red, true);
  advance(world, 4);
  assert.equal(caster.visibleTo.red, false);
});

test('a cast rejected on cooldown leaves a hidden hero concealed', () => {
  const { world, caster, observer } = bushEncounter();
  caster.cooldowns[0] = 2;
  const before = caster._revealedUntil;
  assert.equal(world.command({ type: 'cast', slot: 0, x: observer.x, y: observer.y }).ok, false);
  assert.equal(caster._revealedUntil, before);
  advance(world, 4);
  assert.equal(caster.visibleTo.red, false);
});
