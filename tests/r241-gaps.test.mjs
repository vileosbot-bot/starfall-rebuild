import test from 'node:test';
import assert from 'node:assert/strict';
import { HEROES, World } from '../dist/sim.js';

function scene(heroId, mana = 1) {
  const w = new World({ noBots: true, noSpawns: true, autoBuy: false, heroId, seed: 7 });
  w.time = 20;
  const h = w.player;
  Object.assign(h, { x: 0, y: 0, mp: h.maxMp * mana, skillLevels: [1, 1, 1],
    cooldowns: [0, 0, 0], _castingUntil: 0, _nextCastAt: 0 });
  w._buildGrid();
  return { w, h };
}
const monster = (x, y = 0, hp = 100) => ({ x, y, hp, radius: .5, alive: true, type: 'monster' });
function decision(heroId, mana = 1) {
  const { w, h } = scene(heroId, mana);
  const casts = [];
  // Isolate selection from actual skill costs, movement and later hit resolution.
  w._botCast = (_, slot, aim, difficulty) => {
    assert.equal(difficulty, 'normal');
    casts.push([slot, aim.x, aim.y]);
    return true;
  };
  const run = (pack, target = pack[0]) => w._jungleSkills(h, target, 'normal', pack);
  return { w, h, casts, run };
}

test('GAP-224: fighter uses the densest point, only s1, inclusive 4.5 and 25% gates', () => {
  const s = decision('fighter', .25);
  const weak = monster(-2, 0, 1), a = monster(3), b = monster(3, 1);
  assert.equal(s.run([weak, a, b]), true);
  assert.deepEqual(s.casts, [[0, 3, 0]]);
  s.casts.length = 0;
  assert.equal(s.run([monster(4.5)]), true);
  assert.deepEqual(s.casts, [[0, 4.5, 0]]);
  s.casts.length = 0;
  assert.equal(s.run([monster(4.501)]), false);
  assert.equal(s.run([monster(-1), monster(5), monster(5.1)]), false,
    'select the most populated point before applying the distance gate');
  s.h.cooldowns[0] = 1;
  assert.equal(s.run([monster(2)]), false, 'no s2 fallback');
  s.h.cooldowns[0] = 0;
  s.h.mp = s.h.maxMp * .249;
  assert.equal(s.run([monster(2)]), false);
  assert.deepEqual(s.casts, []);
  assert.equal(HEROES.find(d => d.id === 'fighter').stats.speed, 6.3);
});

test('GAP-225: mage prefers a counted line, including a candidate at range 12', () => {
  const s = decision('mage', .25);
  assert.equal(s.run([monster(12)]), true);
  assert.deepEqual(s.casts, [[0, 12, 0]]);
  s.casts.length = 0;
  assert.equal(s.run([monster(12.001)]), false);
  assert.equal(s.run([monster(8, 5), monster(3), monster(8)]), true);
  assert.deepEqual(s.casts, [[0, 3, 0]], 'cast along the counted ray, not the basic-attack target');
});

test('GAP-225: mage s2 requires two alive targets within 3.4, range 9 and 35% mana', () => {
  const s = decision('mage', .35);
  s.h.cooldowns[0] = 1;
  assert.equal(s.run([monster(4)]), false);
  assert.equal(s.run([monster(4), { ...monster(4, 1), alive: false }]), false);
  assert.equal(s.run([monster(4), monster(4, 3.401)]), false);
  assert.equal(s.run([monster(9.001), monster(9.001, 1)]), false);
  s.h.mp = s.h.maxMp * .349;
  assert.equal(s.run([monster(9), monster(9, 3.4)]), false);
  s.h.mp = s.h.maxMp * .35;
  assert.equal(s.run([monster(9), monster(9, 3.4)]), true);
  assert.deepEqual(s.casts, [[1, 9, 0]]);
});

test('GAP-225/228: mage uses its dedicated jungle branch at 25% mana, never the generic caster', () => {
  const s = decision('mage', .25);
  const target = monster(3);
  s.w._aiSkills = () => assert.fail('mage must not delegate jungle casting to _aiSkills');
  assert.equal(s.run([target]), true);
  assert.deepEqual(s.casts, [[0, 3, 0]]);
  s.h.mp = s.h.maxMp * .249;
  assert.equal(s.run([target]), false);
  assert.deepEqual(s.casts, [[0, 3, 0]]);
});

test('GAP-226: marksman uses a counted line within 12 and never rolls for a camp', () => {
  const s = decision('marksman', .25);
  assert.equal(s.run([monster(12)]), true);
  assert.deepEqual(s.casts, [[0, 12, 0]]);
  s.casts.length = 0;
  assert.equal(s.run([monster(12.001)]), false);
  assert.equal(s.run([monster(14)]), false);
  s.h.cooldowns[0] = 1;
  assert.equal(s.run([monster(2)]), false);
  assert.deepEqual(s.casts, []);
});

test('GAP-224/225/226: chosen s1 reaches the real cast path and uses cooldown', () => {
  for (const heroId of ['fighter', 'mage', 'marksman']) {
    const { w, h } = scene(heroId);
    const m = monster(3);
    const mp = h.mp;
    assert.equal(w._jungleSkills(h, m, 'normal'), true, heroId);
    assert.ok(h.cooldowns[0] > 0, heroId);
    assert.deepEqual(h.cooldowns.slice(1), [0, 0], heroId);
    assert.ok(h.mp < mp, heroId);
  }
});

test('GAP-227: nearest live monster opens s2 gate but aim is the weakest attack target', () => {
  const s = decision('assassin', .25);
  const weak = monster(5, 0, 1), near = monster(0, 4.1);
  assert.equal(s.run([weak, near], weak), true);
  assert.deepEqual(s.casts, [[1, 5, 0]]);
});

test('GAP-227: s1 requires distance strictly above .8, at most 6, and full dash clearance', () => {
  const s = decision('assassin', .25);
  s.h.cooldowns[1] = 1;
  s.w._buildings = [];
  assert.equal(s.run([monster(.8)]), false);
  assert.equal(s.run([monster(.801)]), true);
  assert.equal(s.run([monster(6)]), true);
  assert.equal(s.run([monster(6.001)]), false);
  s.casts.length = 0;
  // The wall is beyond the selected point but within the full 6.5 dash.
  s.w._buildings.push({ x: 5.5, y: 0, radius: .2, alive: true });
  assert.equal(s.run([monster(3)]), false);
  assert.deepEqual(s.casts, []);
  s.w._buildings.length = 0;
  assert.equal(s.run([monster(3)]), true);
  assert.deepEqual(s.casts, [[0, 3, 0]]);
});

function ultScene() {
  const { w, h } = scene('assassin');
  const e = w.entities.find(u => u.type === 'hero' && u.team !== h.team);
  Object.assign(h, { x: -3, y: 0 });
  Object.assign(e, { x: 3, y: 0, facing: 0, _revealedUntil: 100, visibleTo: { blue: true, red: true } });
  w.entities = [h, e];
  w._buildings = [];
  w._buildGrid();
  assert.equal(w._cast(h, 2, e.x, e.y).ok, true);
  const job = w._pending.find(j => j.kind === 'assassin_ult_strike');
  assert.ok(job);
  // Change the target position and direction after cast: use strike-time values.
  e.x = 2.5;
  e.facing = Math.PI / 2;
  const o = h.radius + e.radius + .3;
  const desired = { x: e.x + Math.cos(e.facing + Math.PI) * o, y: e.y + Math.sin(e.facing + Math.PI) * o };
  const strike = () => { w.time = job.at; w._buildGrid(); w._processPending(); };
  return { w, h, e, desired, strike };
}
const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

test('GAP-020: unblocked strike lands behind the target using its live facing', () => {
  const s = ultScene();
  s.strike();
  assert.ok(gap(s.h, s.desired) < 1e-8);
  const blink = s.w.effects.find(fx => fx.vfx === 'assassin_ult_blink');
  assert.ok(blink);
  assert.deepEqual([blink.toX, blink.toY], [s.h.x, s.h.y]);
});

test('GAP-020: blocked behind-target landing snaps near the desired point, not to ray backtrack', () => {
  const s = ultScene();
  const block = { x: s.desired.x + .2, y: s.desired.y, radius: .2, alive: true };
  s.w._buildings.push(block);
  const oldRayEnd = s.w._dashEnd(s.h, s.desired.x, s.desired.y, 99, true);
  // Tower coverage alone must not prohibit an ultimate landing.
  s.w._covering = () => assert.fail('ultimate landing must not check tower threat');
  s.strike();
  assert.ok(gap(s.h, block) >= s.h.radius + block.radius - 1e-8);
  assert.ok(gap(s.h, s.desired) > 0 && gap(s.h, s.desired) <= 3);
  assert.ok(gap(s.h, oldRayEnd) > 1e-6);
  const blink = s.w.effects.find(fx => fx.vfx === 'assassin_ult_blink');
  assert.deepEqual([blink.toX, blink.toY], [s.h.x, s.h.y]);
});
