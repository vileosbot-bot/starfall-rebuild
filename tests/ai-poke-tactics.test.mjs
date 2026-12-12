import test from 'node:test';
import assert from 'node:assert/strict';
import { HEROES, World } from '../dist/sim.js';

function mageScene() {
  const w = new World({ noBots: true, noSpawns: true, autoBuy: false, heroId: 'mage', seed: 7 });
  const h = w.player;
  const target = w.entities.find(e => e.type === 'hero' && e.team !== h.team && e.heroId === 'tank');
  Object.assign(h, { x: 0, y: 0, skillLevels: [6, 6, 0], cooldowns: [0, 0, 0], maxMp: 1000, mp: 1000 });
  Object.assign(target, { x: 3, y: -3, slowTimer: 1, visibleTo: { blue: true, red: true } });
  w._buildGrid();
  return { w, h, target };
}

for (const [slot, reserve] of [[0, .35], [1, .5]]) {
  test(`mage s${slot + 1} poke requires a post-cast reserve of ${reserve} at rank 6`, () => {
    const { w, h, target } = mageScene();
    const skill = HEROES.find(hero => hero.id === 'mage').skills[slot];
    const cost = skill.manaCosts[h.skillLevels[slot] - 1];
    const threshold = h.maxMp * reserve + cost;
    const poke = () => w._aiSkills(h, target, true, 'normal', 1, [slot], true);

    h.mp = threshold - 1;
    assert.ok((h.mp - skill.mana) / h.maxMp >= reserve);
    assert.equal(poke(), undefined);
    assert.equal(h.cooldowns[slot], 0);
    assert.equal(h.mp, threshold - 1);

    h.mp = threshold;
    assert.equal(poke(), true);
    assert.equal(h.mp, h.maxMp * reserve);
    assert.ok(h.cooldowns[slot] > 0);
  });
}

for (const [difficulty, gap] of [['novice', .9], ['easy', .6], ['normal', .22], ['hard', .08]]) {
  test(`successful mage escape uses the ${difficulty} cast gap`, () => {
    const { w, h, target } = mageScene();
    w.time = 12;
    h.hp = h.maxHp * .2;
    w._sense = () => ({ foes: [target], adv: .4, danger: 1 });
    w._safeSpot = () => ({ x: -5, y: 5 });

    w._thinkHero(h, difficulty);
    assert.ok(h.cooldowns[1] > 0);
    assert.equal(h._nextCastAt, w.time + gap);
  });
}
