import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../dist/sim.js';

function scene(heroId = 'assassin') {
  const w = new World({ noBots: true, noSpawns: true, autoBuy: false, heroId, seed: 7 });
  w.time = 20;
  const h = w.player;
  Object.assign(h, { x: 0, y: 0, skillLevels: [1, 1, 0], mp: h.maxMp / 4 });
  w._buildGrid();
  return { w, h };
}

function monster(x, y = 0) {
  return { x, y, radius: .5, type: 'monster', alive: true };
}

test('GAP-227: jungle attacks and aims s2 at the weakest when the nearest living monster is in range', () => {
  const { w, h } = scene();
  const camp = w._camps.find(c => c.count >= 2);
  Object.assign(camp, { x: 2, y: 0 });
  w._spawnCamp(camp);
  h._campId = camp.id;
  const [weak, near] = camp.members.map(id => w.getEntity(id));
  Object.assign(weak, { hp: 1, x: 5, y: 0 });
  Object.assign(near, { x: 0, y: 3 });
  const casts = [];
  w._cast = (_, ...args) => { casts.push(args); return { ok: true }; };
  assert.equal(w._jungleDecision(h, 'normal', {}), true);
  assert.equal(h.targetId, weak.id);
  assert.deepEqual(casts, [[1, 5, 0]]);
});

test('GAP-227/228: epic accepts exactly 25% mana and inclusive s2 radius', () => {
  const { w, h } = scene();
  const camp = w._camps.find(c => c.variant === 'abyss_drake');
  w._spawnCamp(camp);
  const dragon = w.getEntity(camp.members[0]);
  Object.assign(dragon, { x: 3.6 + dragon.radius, y: 0 });
  h.mp--;
  assert.equal(w._jungleSkills(h, dragon, 'normal'), false);
  assert.deepEqual(h.cooldowns, [0, 0, 0]);
  h.mp++;
  assert.equal(w._jungleSkills(h, dragon, 'normal'), true);
  assert.ok(h.cooldowns[1] > 0);
  assert.equal(h.cooldowns[0], 0);
});

for (const [x, expected] of [[.799, false], [.8, false], [.801, true], [4.101, true], [6, true], [6.001, false]]) {
  test(`GAP-227: s1 distance ${x} with one monster`, () => {
    const { w, h } = scene();
    if (x <= 4.1) h.cooldowns[1] = 1;
    assert.equal(w._jungleSkills(h, monster(x), 'normal'), expected);
    assert.equal(h.cooldowns[0] > 0, expected);
  });
}

test('GAP-227: s1 chooses the densest line and requires a clear path', () => {
  const { w, h } = scene();
  h.skillLevels[1] = 0;
  const pack = [monster(0, 2), monster(3), monster(5)];
  const casts = [];
  const cast = w._cast.bind(w);
  w._cast = (hero, ...args) => { casts.push(args); return cast(hero, ...args); };
  w._buildings.push({ x: 2, y: 0, radius: .6, alive: true });
  assert.equal(w._jungleSkills(h, pack[0], 'normal', pack), false);
  w._buildings.pop();
  assert.equal(w._jungleSkills(h, pack[0], 'normal', pack), true);
  assert.deepEqual(casts, [[0, 5, 0]]);
});

test('GAP-223/228: tank self-casts only s2 at 25% mana without generic delegation', () => {
  const { w, h } = scene('tank');
  const target = monster(3);
  const casts = [];
  w._aiSkills = () => assert.fail('tank must not delegate jungle casting to _aiSkills');
  w._botCast = (...args) => { casts.push(args); return true; };
  assert.equal(w._jungleSkills(h, target, 'normal'), true);
  assert.deepEqual(casts, [[h, 1, h, 'normal']]);
  h.mp--;
  assert.equal(w._jungleSkills(h, target, 'normal'), false);
  assert.deepEqual(casts, [[h, 1, h, 'normal']]);
});

test('GAP-228: generic jungle fallback retains its 25% mana gate for an unrecognized hero ID', () => {
  const { w, h } = scene('tank');
  // Synthetic ID exercises the fallback only; all five playable heroes have dedicated branches.
  h.heroId = 'future-hero';
  const target = monster(3);
  const calls = [];
  w._aiSkills = (...args) => calls.push(args);
  w._jungleSkills(h, target, 'normal');
  assert.deepEqual(calls, [[h, target, false, 'normal']]);
  h.mp--;
  assert.equal(w._jungleSkills(h, target, 'normal'), false);
  assert.deepEqual(calls, [[h, target, false, 'normal']]);
});

function supportScene() {
  const { w, h } = scene();
  const ally = w.entities.find(e => e.type === 'hero' && e !== h && e.team === h.team);
  const foe = w.entities.find(e => e.type === 'hero' && e.team !== h.team);
  Object.assign(h, { x: -10, _task: 'lane' });
  Object.assign(ally, { x: 0, y: 0 });
  Object.assign(foe, { x: 1, y: 0 });
  w._buildGrid();
  const support = () => w._supportFight(h, { visibleFoes: [foe], advantageAt: () => 2 }, { phase: 'lane' }, {});
  return { w, ally, foe, support };
}

test('GAP-217: hero combat counts for both sides until strictly before five seconds', () => {
  const { w, ally, foe, support } = supportScene();
  assert.equal(support(), false);
  w._damage(ally, foe, 10, 'true');
  assert.equal(ally._lastSupportCombat, w.time);
  assert.equal(foe._lastSupportCombat, w.time);
  w.time = 24.999;
  assert.equal(support(), true);
  w.time = 25;
  assert.equal(support(), false);
});

for (const type of ['tower', 'core']) {
  test(`GAP-217: ${type} damage records only the victim`, () => {
    const { w, ally, support } = supportScene();
    const source = w.entities.find(e => e.type === type && e.team !== ally.team);
    w._damage(source, ally, 10, 'true');
    assert.equal(source._lastSupportCombat, undefined);
    assert.equal(ally._lastSupportCombat, w.time);
    assert.equal(support(), true);
  });
}

for (const type of ['minion', 'monster']) {
  test(`GAP-217: ${type} damage in either direction only refreshes the healing timer`, () => {
    const { w, ally, foe, support } = supportScene();
    const unit = w._unit(type, type === 'monster' ? 'neutral' : foe.team, 2, 0, type);
    unit.hp = unit.maxHp = 100;
    w._damage(foe, ally, 10, 'true');
    w.time += 5;
    for (const [from, to] of [[unit, ally], [ally, unit]]) {
      w.time++;
      assert.ok(w._damage(from, to, 10, 'true') > 0);
      assert.equal(ally._lastCombat, w.time);
      assert.equal(ally._lastSupportCombat, 20);
      assert.equal(support(), false);
    }
  });
}
