import test from 'node:test';
import assert from 'node:assert/strict';
import { HEROES, World } from '../dist/sim.js';

function scene(heroId) {
  const w = new World({ noBots: true, noSpawns: true, autoBuy: false, heroId, seed: 7 });
  const h = w.player;
  const t = w.entities.find(e => e.type === 'hero' && e.team !== h.team);
  Object.assign(h, { x: 0, y: 0 });
  Object.assign(t, { x: 6, y: 0, _vx: 0, _vy: 4, stunTimer: 0 });
  w._buildings = [];
  w.random = () => .5; // Zero angular aim error; hard aimLead is 1.
  return { w, h, t };
}

function close(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);
}

for (const [heroId, slot, speed] of [['mage', 0, 26], ['marksman', 0, 32], ['assassin', 1, 26]]) {
  test(`GAP-327: ${heroId} slot ${slot} uses the skill projectile speed, not basic attack speed`, () => {
    const { w, h, t } = scene(heroId);
    const skill = HEROES.find(e => e.id === heroId).skills[slot];
    assert.equal(skill.values.speed, speed);
    const aim = () => w._aimPoint(h, t, skill, 'hard', t);
    const initial = aim();
    close(initial.x, 6);
    close(initial.y, 4 * (skill.castTime + 6 / speed));
    t.x = 40;
    close(aim().y, 4); // Cap the lead time at one second.
    t.x = 6;
    t.stunTimer = .051;
    close(aim().y, 0);
    t.stunTimer = 0;
    t._vy = 12.01;
    close(aim().y, 0);
  });
}

// Preserve the baseline lead for non-projectile skills: original call-site
// speed arguments for these skills are not established by the supplied excerpt.
for (const [heroId, slot, castType, fallback] of [
  ['fighter', 0, 'cone', 24], ['tank', 0, 'direction', 24],
  ['marksman', 1, 'direction', 30], ['assassin', 0, 'direction', 24],
]) {
  test(`GAP-327 scope: ${heroId} slot ${slot} preserves non-projectile baseline aim`, () => {
    const { w, h, t } = scene(heroId);
    const skill = HEROES.find(e => e.id === heroId).skills[slot];
    assert.equal(skill.castType, castType);
    assert.equal(skill.values.speed, undefined);
    const aim = w._aimPoint(h, t, skill, 'hard', t);
    close(aim.x, 6);
    close(aim.y, 4 * Math.min(1, skill.castTime + 6 / fallback));
  });
}

test('GAP-330: offensive dash checks inclusive 1.2 tower margin and legal dive', () => {
  const { w, h, t } = scene('fighter');
  const end = { x: 3, y: 0 };
  const tower = { alive: true, type: 'tower', team: t.team, x: 3, y: 6.2, range: 5, radius: 1 };
  w._buildings = [tower];
  let checks = 0, dive = false;
  w._diveOk = (hero, foe, covered, adv) => {
    checks++;
    assert.equal(hero, h);
    assert.equal(foe, t);
    assert.equal(covered, tower);
    assert.equal(adv, 1.4);
    return dive;
  };
  const clear = (defensive = false) => w._dashClear(h, t, end, 1.4, 'normal', defensive);
  assert.equal(clear(), false);
  assert.equal(checks, 1);
  dive = true;
  assert.equal(clear(), true);
  assert.equal(checks, 2);
  tower.y = 6.201;
  assert.equal(clear(), true);
  assert.equal(checks, 2);
  // Defensive roll is not the offensive Cl branch; it still rejects actual cover.
  tower.y = 6.2;
  assert.equal(clear(true), true);
  tower.y = 5;
  assert.equal(clear(true), false);
  assert.equal(checks, 2);
});

test('GAP-330: obstructed dash line is rejected before tower permission', () => {
  const { w, h, t } = scene('fighter');
  w._buildings = [{ alive: true, type: 'tower', team: h.team, x: 1.5, y: 0, radius: 1, range: 5 }];
  w._covering = () => assert.fail('blocked path must return before cover');
  assert.equal(w._dashClear(h, t, { x: 3, y: 0 }, 1.4, 'normal'), false);
});
