import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../dist/sim.js';

for (const [team, opponent, key, text] of [
  ['blue', 'red', 'victory', '胜利 · 敌方水晶已摧毁'],
  ['red', 'blue', 'defeat', '失败 · 我方水晶已摧毁']
]) {
  test(`destroying the ${opponent} core announces ${key} once`, () => {
    const world = new World();
    const hero = side => world.entities.find(e => e.type === 'hero' && e.team === side);
    const core = side => world.entities.find(e => e.type === 'core' && e.team === side);
    for (const side of [team, opponent]) {
      const towers = world.entities.filter(e => e.type === 'tower' && e.team === side && e.lane === 'mid');
      for (const tower of towers.sort((a, b) => a.tier - b.tier)) {
        world._damage(hero(side === team ? opponent : team), tower, 1e7, 'true');
      }
      assert.ok(world.isStructureVulnerable(core(side)));
    }

    const start = world.events.length;
    world._damage(hero(team), core(opponent), 1e7, 'true');
    assert.equal(core(opponent).alive, false);
    // GAP-403 (orig-ref/index.html XW @1895233): the structured gameOver precedes legacy result cues.
    const expected = [{ type: 'gameOver', text: '', team, winner: team }, { type: 'victory', text, team }, { type: 'announce', key, text, team }];
    assert.equal(world.endTime, world.time);
    const endTime = world.endTime;
    const events = () => world.events.slice(start).map(({ id, time, ...payload }) => payload);
    assert.deepEqual(events(), expected);

    world._damage(hero(team), core(opponent), 1e7, 'true');
    world._damage(hero(opponent), core(team), 1e7, 'true');
    world.step(.05);
    assert.equal(world.winner, team);
    assert.equal(world.endTime, endTime);
    assert.equal(world.time, endTime);
    assert.deepEqual(events(), expected);
  });
}
