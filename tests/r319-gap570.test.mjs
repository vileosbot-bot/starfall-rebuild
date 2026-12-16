import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, World } from '../dist/sim.js';

function scene(variant = 'abyss_drake', pull = 6) {
  const w = new World({ heroId: 'mage', noBots: true, noSpawns: true, autoBuy: false });
  w.time = 300;
  const camp = w._camps.find(c => c.variant === variant);
  w._spawnCamp(camp);
  const monster = w.getEntity(camp.members[0]);
  monster.x += pull;
  const blue = {};
  for (const h of w.entities.filter(e => e.type === 'hero')) {
    if (h.team === 'red') h.alive = false;
    else { blue[h.heroId] = h; h.level = 8; }
  }
  const place = (h, dx) => Object.assign(h, { x: camp.x + dx, y: camp.y });
  return { w, camp, monster, blue, place, brain: w._teams.blue };
}

for (const [role, callRadius, assignRadius] of [['fighter', 48, 55], ['mage', 14, 14]]) {
  test(`GAP-570: ${role} call requires strictly less than ${callRadius} from camp`, () => {
    for (const [d, pull, eligible] of [[callRadius - .01, -6, true], [callRadius, 0, false], [callRadius + 1, 6, false]]) {
      const { w, monster, blue, place, brain } = scene('abyss_drake', pull);
      const allies = [place(blue.tank, 1), place(blue[role], d)];
      // Inspect the call before assignment can cancel it at the same 14-unit boundary.
      w._refreshEpic(brain, allies, [], 1, { teamwork: 1 });
      assert.equal(brain.epic ?? null, eligible ? monster : null, `distance ${d}, pull ${pull}`);
    }
  });

  test(`GAP-570: active call assigns ${role} only within ${assignRadius} of camp`, () => {
    for (const [d, pull, eligible] of [[assignRadius - .01, -6, true], [assignRadius, 6, false]]) {
      const { w, monster, blue, place, brain } = scene('star_colossus', pull);
      Object.assign(brain, { epic: monster, epicNeed: 3, epicSince: w.time });
      place(blue.tank, 1);
      place(blue.marksman, 2);
      place(blue[role], d);
      w._teamTick('blue');
      assert.equal(blue[role]._task === 'epic', eligible, `distance ${d}, pull ${pull}`);
      assert.equal(brain.epic, eligible ? monster : null);
    }
  });
}

test('GAP-570: contest counts foes strictly inside 20 of camp, not the pulled drake', () => {
  for (const [d, pull, blocked] of [[19.99, -6, true], [20, 6, false]]) {
    const { w, camp, monster, blue, place, brain } = scene('abyss_drake', pull);
    const allies = [place(blue.tank, 1), place(blue.fighter, 2)];
    const foes = [camp, { x: camp.x + d, y: camp.y }];
    w._refreshEpic(brain, allies, foes, 1, { teamwork: 1 });
    assert.equal(brain.epic ?? null, blocked ? null : monster, `foe at ${d}`);
  }
});

test('GAP-570: jungle first, then camp distance; attacks still target the live drake', () => {
  const { w, monster, blue, place, brain } = scene();
  const { assassin, fighter, tank, marksman } = blue;
  place(assassin, 35);
  place(fighter, 2);
  place(tank, -5);
  place(marksman, 7); // Closest to the drake, farther from camp than tank.
  w._teamTick('blue');
  assert.equal(brain.epic, monster);
  for (const h of [assassin, fighter, tank]) assert.equal(h._task, 'epic');
  assert.notEqual(marksman._task, 'epic');
  monster.hp *= .9;
  assert.deepEqual(w._epicGoal(tank, brain.epic, MAP.fountains.blue, [], brain.epicNeed),
    { action: 'attack', x: monster.x, y: monster.y });
});

test('GAP-570: missing camp falls back to the monster for call and assignment', () => {
  const { w, monster, blue, place, brain } = scene();
  monster.campId = -1;
  place(blue.tank, 1);
  place(blue.mage, 15); // Nine from the monster; outside both player radii from the old camp.
  w._teamTick('blue');
  assert.equal(brain.epic, monster);
  assert.equal(blue.mage._task, 'epic');
});
