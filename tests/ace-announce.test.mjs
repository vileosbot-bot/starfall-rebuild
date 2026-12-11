import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../dist/sim.js';

const match = () => new World({ noBots: true, noSpawns: true, autoBuy: false });
const heroes = (world, team) => world.entities.filter(unit => unit.type === 'hero' && unit.team === team);
const aces = world => world.events.filter(event => event.type === 'announce' && event.key === 'ace');

function strike(world, source, victim) {
  world._damage(source, victim, victim.maxHp * 2, 'true', 'skill');
}

for (const [winningTeam, losingTeam] of [['blue', 'red'], ['red', 'blue']]) {
  test(`${winningTeam} scores one ace alongside the fifth kill`, () => {
    const world = match();
    const [killer] = heroes(world, winningTeam);
    const victims = heroes(world, losingTeam);
    assert.equal(victims.length, 5);
    for (const victim of victims.slice(0, 4)) strike(world, killer, victim);
    assert.equal(victims.filter(hero => hero.alive).length, 1);
    assert.equal(aces(world).length, 0);

    const start = world.events.length;
    strike(world, killer, victims[4]);
    const announcements = world.events.slice(start).filter(event => event.type === 'announce');
    assert.deepEqual(announcements.map(event => event.key), ['penta_kill', 'ace']);
    const [ace] = aces(world);
    assert.equal(ace.text, '团灭');
    assert.equal(ace.team, winningTeam);
    strike(world, killer, victims[4]);
    assert.equal(aces(world).length, 1);
  });
}

test('a second wipe after respawn awards another ace, including tower kills without hero credit', () => {
  const world = match();
  const tower = world.entities.find(unit => unit.type === 'tower' && unit.team === 'red');
  const victims = heroes(world, 'blue');
  for (const victim of victims) strike(world, tower, victim);
  assert.equal(aces(world).length, 1);

  const wait = Math.max(...victims.map(victim => victim.respawnTimer)) + 4;
  for (let i = 0; i < Math.ceil(wait * 30); i++) world.step(1 / 30);
  assert.ok(victims.every(victim => victim.alive));
  for (const victim of victims.slice(0, 4)) strike(world, tower, victim);
  assert.equal(aces(world).length, 1);
  strike(world, tower, victims[4]);
  assert.deepEqual(aces(world).map(event => event.team), ['red', 'red']);
});

test('ace coexists with a streak or shutdown on the last hero death', () => {
  for (const expected of ['killing_spree', 'shutdown']) {
    const world = match();
    const [killer, helper, ...allies] = heroes(world, 'blue');
    const victims = heroes(world, 'red');
    const last = victims[4];
    if (expected === 'shutdown') {
      for (const ally of allies) strike(world, last, ally);
    } else {
      for (const victim of victims.slice(0, 2)) strike(world, killer, victim);
      const wait = Math.max(11, victims[0].respawnTimer + 2);
      for (let i = 0; i < Math.ceil(wait * 30); i++) world.step(1 / 30);
    }
    for (const victim of victims.slice(0, 4)) strike(world, helper, victim);
    const start = world.events.length;
    strike(world, killer, last);
    const announcements = world.events.slice(start).filter(event => event.type === 'announce');
    assert.deepEqual(announcements.map(event => event.key), [expected, 'ace']);
  }
});
