import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../dist/sim.js';

const match = () => new World({ noBots: true, noSpawns: true, autoBuy: false });
const heroes = (world, team) => world.entities.filter(unit => unit.type === 'hero' && unit.team === team);

function kill(world, killer, victim, expectedKey, label) {
  const start = world.events.length;
  world._damage(killer, victim, victim.maxHp * 2, 'true', 'test');
  const events = world.events.slice(start).filter(e => e.type === 'kill' || e.type === 'announce');
  assert.deepEqual(
    events.map(e => e.type === 'announce' ? e.key : e.type),
    expectedKey === 'penta_kill' ? ['kill', 'penta_kill', 'ace'] : expectedKey ? ['kill', expectedKey] : ['kill']
  );
  assert.equal(events[0].victimId, victim.id);
  if (expectedKey) {
    const event = events[1];
    assert.equal(event.key, expectedKey);
    assert.equal(event.team, killer.team);
    assert.ok(event.text.includes(killer.name));
    assert.ok(event.text.includes(label));
    if (expectedKey === 'shutdown') assert.ok(event.text.includes(victim.name));
  }
}

test('first blood and multi-kill take priority, including the exact ten-second boundary', () => {
  const w = match(), victims = heroes(w, 'red');
  const tiers = [['first_blood', '首杀'], ['double_kill', '双杀'], ['triple_kill', '三杀'],
    ['quadra_kill', '四杀'], ['penta_kill', '五杀·星陨降临']];
  for (const [i, tier] of tiers.entries()) {
    w.time = i * 10;
    kill(w, w.player, victims[i], ...tier);
  }
});

test('spaced kills announce streaks once at 3, 5 and 7 with no multi-kill outside the window', () => {
  const w = match(), victims = heroes(w, 'red');
  const tiers = [['first_blood', '首杀'], [], ['killing_spree', '星芒乍现'], [],
    ['unstoppable', '星火燎原'], [], ['legendary', '星陨传说'], []];
  for (const [i, tier] of tiers.entries()) {
    kill(w, w.player, victims[i % victims.length], ...tier);
    for (let tick = 0; tick < 301; tick++) w.step(1 / 30);
  }
});

test('shutdown uses the pre-death streak and yields to a multi-kill', () => {
  for (const [streak, multi, expected, label] of [
    [2, false, null], [3, false, 'shutdown', '终结'], [3, true, 'double_kill', '双杀'],
  ]) {
    const w = match(), blue = heroes(w, 'blue'), [victim, extra] = heroes(w, 'red');
    for (let i = 0; i < streak; i++) w._kill(blue[i], victim);
    const killer = blue[4];
    if (multi) w._kill(extra, killer);
    kill(w, killer, victim, expected, label);
  }
});
