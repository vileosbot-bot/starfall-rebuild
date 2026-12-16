import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../dist/sim.js';

function scene() {
  const w = new World({ heroId: 'mage', noBots: true, noSpawns: true, autoBuy: false });
  w.time = 300;
  const heroes = team => w.entities.filter(e => e.type === 'hero' && e.team === team);
  const red = heroes('red');
  for (const h of red) h.visibleTo.blue = true;
  return { w, red, blue: heroes('blue'), brain: w._teams.blue };
}

test('GAP-569: only live, visible, targetable heroes create lane pressure; strength still counts protected foes', () => {
  const { w, red, blue, brain } = scene();
  for (const [i, h] of red.entries()) Object.assign(h, { x: -9 + i, y: 9 - i });
  red[1].invulnerableTimer = 1e-9; // Any positive timer protects; only vanish uses the epsilon.
  red[2]._untargetableUntil = w.time + 2e-8;
  red[3].visibleTo.blue = false;
  red[4].alive = false;
  for (const h of blue.slice(2)) h.alive = false;
  w._teamTick('blue');
  const mid = brain.lanes.mid;
  assert.deepEqual([mid.foeHeroes, mid.attackingHeroes, mid.threat], [1, 1, 2]);
  assert.ok(!(mid.threatUntil > w.time));
  assert.notEqual(brain.massLane, 'mid');
  assert.deepEqual([brain.aliveAllies, brain.aliveFoes, brain.turtle, brain.phase], [2, 4, true, 'mid']);

  w.time += .8;
  red[1].invulnerableTimer = 0;
  red[2]._untargetableUntil = w.time + 1e-8;
  w._teamTick('blue');
  assert.deepEqual([mid.foeHeroes, mid.attackingHeroes, mid.threat], [3, 3, 6]);
  assert.equal(brain.massLane, 'mid');
  assert.equal(mid.threatUntil, w.time + 18);
});

test('GAP-569: protected enemy minions affect neither front nor threat; missing timers are safe', () => {
  const { w, red, brain } = scene();
  for (const h of red) h.visibleTo.blue = false;
  function spawn(team, x) {
    w._spawnMinion({ team, lane: 'mid', variant: 'melee', x, y: -x });
    const m = w.entities.at(-1);
    m.visibleTo.blue = true;
    return m;
  }
  spawn('blue', -15).invulnerableTimer = 2;
  spawn('red', -13).invulnerableTimer = 2;
  spawn('red', -11)._untargetableUntil = w.time + 1;
  w._teamTick('blue');
  const mid = brain.lanes.mid;
  assert.deepEqual([mid.enemyFront, mid.threatMinions, mid.threat], [Infinity, 0, 0]);
  assert.ok(Number.isFinite(mid.allyFront));

  const ordinary = spawn('red', -7);
  delete ordinary.invulnerableTimer;
  delete ordinary._untargetableUntil;
  w._teamTick('blue');
  assert.ok(Number.isFinite(mid.enemyFront));
  assert.deepEqual([mid.threatMinions, mid.threat], [1, .35]);
});

test('GAP-569: protected foes do not tip squad scoring toward their side lane', () => {
  const { w, red, brain } = scene();
  w.random = () => .5; // Identical tower health and random terms; only hero counts differ.
  for (const [i, h] of red.entries()) {
    const lane = i === 0 ? 'top' : 'bot';
    const tower = w._buildings.find(b => b.team === 'blue' && b.lane === lane && b.tier === 1);
    Object.assign(h, { x: tower.x, y: tower.y });
  }
  red[1].invulnerableTimer = 2;
  red[2]._untargetableUntil = w.time + 1;
  red[3].visibleTo.blue = red[4].visibleTo.blue = false;
  w._teamTick('blue');
  assert.equal(brain.squad, 'top');
});

for (const protection of ['invulnerableTimer', '_untargetableUntil']) {
  test(`GAP-569: ${protection} excludes a drake contestant until protection expires`, () => {
    for (const protectedNow of [true, false]) {
      const { w, red, blue, brain } = scene();
      const camp = w._camps.find(c => c.variant === 'abyss_drake');
      w._spawnCamp(camp);
      // Exactly two eligible allies; 5v2 overall makes the call independent of the tie roll.
      for (const h of blue) h.hp = h.maxHp * .4;
      for (const [i, h] of blue.filter(h => !h.isPlayer).slice(0, 2).entries())
        Object.assign(h, { x: camp.x + i + 1, y: camp.y, level: 5, hp: h.maxHp });
      for (const [i, h] of red.entries()) Object.assign(h, { x: camp.x - i - 1, y: camp.y, alive: i < 2 });
      red[1][protection] = (protection === 'invulnerableTimer' ? 0 : w.time) + Number(protectedNow);
      w._teamTick('blue');
      assert.equal(brain.aliveFoes, 2);
      assert.equal(brain.epic?.id ?? null, protectedNow ? camp.members[0] : null);
    }
  });
}
