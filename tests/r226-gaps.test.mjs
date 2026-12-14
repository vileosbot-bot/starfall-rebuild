import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../dist/sim.js';

const profile = { reaction: .12, dodge: .9, comboGap: .08, think: .1 };
function scene({ difficulty = 'hard', caster = 'mage', x = -10, y = .9 } = {}) {
  const w = new World({ heroId: 'tank', difficulty, noBots: true, noSpawns: true, autoBuy: false });
  const h = w.entities.find(e => e.team === 'blue' && e.heroId === 'assassin');
  const foe = w.entities.find(e => e.team === 'red' && e.heroId === caster);
  for (const e of w.entities) if (e.type === 'hero' && e !== h && e !== foe) {
    e.alive = false; e.respawnTimer = 100;
  }
  Object.assign(h, { x: 0, y, skillLevels: [1,1,1], _think: 0, visibleTo: { blue: true, red: true } });
  Object.assign(foe, { x, y: 0, skillLevels: [1,1,1], _think: 100, visibleTo: { blue: true, red: true } });
  w.time = 1; w.random = () => 0; w._teamAt = 100;
  w._buildGrid();
  return { w, h, foe };
}
function startAI(w, h, at) {
  w.time = at - .05;
  w.options.noBots = false;
  h._think = 0;
  w.step(.05);
}

test('GAP-208: a real mage cast makes the live hard bot dodge and evade the queued hit', () => {
  const { w, h, foe } = scene();
  assert.ok(w._cast(foe, 0, 2, 0).ok);
  const hits = w._pending.filter(j => j.kind === 'skill_hit');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].targetId, h.id);
  assert.equal(w._aiProjectiles.length, 1);
  assert.equal(w._aiProjectiles[0].targetId, undefined);
  const hp = h.hp;
  startAI(w, h, 1.2);
  assert.ok(h._dodgeDir?.y > 2);
  assert.ok(h.y > .9);
  w.step(.05);
  assert.ok(h.y > hits[0].line.width/2 + h.radius);
  while (w.time < hits[0].at) w.step(.05);
  assert.equal(h.hp, hp);
  assert.ok(!w._pending.includes(hits[0]));
});

test('GAP-208: missed free shot still threatens a bot entering its path; reaction and willingness are per shot', () => {
  const { w, h, foe } = scene({ y: 2.3 });
  assert.ok(w._cast(foe, 0, 2, 0).ok);
  assert.equal(w._pending.filter(j => j.kind === 'skill_hit').length, 0);
  const shot = w._aiProjectiles[0];
  h.y = .9;
  let rolls = 0;
  w.random = () => { rolls++; return 0; };
  w.time = shot.started + .05;
  assert.equal(w._dodgeArea(h, profile), false);
  assert.equal(rolls, 0);
  w.time = shot.started + .12;
  assert.ok(w._dodgeArea(h, profile));
  assert.equal(rolls, 1);
  w._stop(h);
  assert.ok(w._dodgeArea(h, profile));
  assert.equal(rolls, 1);
  w._stop(h);
  w.time = shot.at;
  assert.equal(w._dodgeArea(h, profile), false);
  w.step(.05);
  assert.equal(w._aiProjectiles.length, 0);
});

test('GAP-208: real arrow and three dagger rays register independently, with first-hit stopping', () => {
  const arrow = scene({ caster: 'marksman' });
  assert.ok(arrow.w._cast(arrow.foe, 0, 2, 0).ok);
  assert.equal(arrow.w._aiProjectiles.length, 1);
  const shot = arrow.w._aiProjectiles[0];
  assert.ok(shot.line.x2 < 1);
  assert.equal(shot.at, arrow.w._pending.find(j => j.kind === 'skill_hit').at);
  startAI(arrow.w, arrow.h, 1.2);
  assert.ok(arrow.h._dodgeDir?.y > 2);
  const daggers = scene({ caster: 'assassin', x: -8, y: 4 });
  assert.ok(daggers.w._cast(daggers.foe, 1, 2, 0).ok);
  assert.equal(daggers.w._pending.filter(j => j.kind === 'skill_hit').length, 0);
  assert.equal(daggers.w._aiProjectiles.length, 3);
  const [a,b,c] = daggers.w._aiProjectiles;
  assert.ok(a.line.y2 < b.line.y2 && b.line.y2 < c.line.y2);
  daggers.h.y = .8;
  startAI(daggers.w, daggers.h, 1.2);
  assert.ok(daggers.h._dodgeDir?.y > 2);
});

for (const difficulty of ['normal', 'hard']) {
  test(`GAP-209: actual ${difficulty} bot handles an imminent zone using its configured profile`, () => {
    const { w, h, foe } = scene({ difficulty, x: -8, y: 0 });
    w._addZone(foe, { x: -.5, y: .5 }, 2.5, 2, .5, 10, 'magic', {}, 'mage', false, .5);
    const z = w._zones[0], hp = h.hp, edge = z.radius + h.radius + .35;
    assert.equal(z.kind, 'circle');
    assert.equal(z.at, z.next);
    startAI(w, h, 1.35);
    if (difficulty === 'normal') {
      assert.ok(h._dodgeDir);
      assert.equal(h.cooldowns[0], 0);
      return;
    }
    assert.ok(h._dash && h.cooldowns[0] > 0);
    assert.equal(h._dodgeDir, null);
    const end = { x: h.x + h._dash.dx*h._dash.remaining, y: h.y + h._dash.dy*h._dash.remaining };
    assert.ok(Math.hypot(end.x-z.x, end.y-z.y) > edge);
    w.step(.05); w.step(.05);
    assert.ok(Math.hypot(h.x-z.x, h.y-z.y) > edge);
    w.step(.05);
    assert.equal(h.hp, hp);
    assert.equal(z.at, 2);
  });
}
