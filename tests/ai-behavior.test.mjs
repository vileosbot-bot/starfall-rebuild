import test from 'node:test';
import assert from 'node:assert/strict';
import { World, MAP } from '../dist/sim.js';

const advance = (w, seconds) => { for (let i = 0; i < seconds * 20; i++) w.step(.05); };
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function scene() {
  const w = new World({ noBots: true, noSpawns: true, autoBuy: false });
  const h = w.player;
  h._nextCastAt = Infinity;
  const t = w.entities.find(e => e.type === 'tower' && e.team === 'red' && e.tier === 1 && e.lane === 'mid');
  Object.assign(h, { x: t.x - 5, y: t.y + 4 });
  w.wave = 1;
  w._buildGrid();
  return { w, h, t };
}
test('lane bots wait for the first wave and follow in both directions', () => {
  const w = new World({ demo: true });
  const bots = w.entities.filter(e => e.type === 'hero' && e.lane !== 'jungle');
  const starts = bots.map(e => ({ x: e.x, y: e.y }));
  advance(w, 9.95);
  for (const [i, e] of bots.entries()) assert.equal(dist(e, starts[i]), 0);
  for (let i = 0; i < 100; i++) {
    w.step(.05);
    for (const h of bots) {
      const minions = w.entities.filter(e => e.alive && e.team === h.team && e.type === 'minion' && e.lane === h.lane);
      if (!minions.length) continue;
      // The first five seconds of each lane are straight. Project onto that segment.
      const points = [...MAP.lanes[h.lane]];
      if (h.team === 'red') points.reverse();
      const [a, b] = points;
      const along = e => ((e.x - a.x) * (b.x - a.x) + (e.y - a.y) * (b.y - a.y)) / dist(a,b);
      assert.ok(along(h) <= Math.max(...minions.map(along)) + .1);
    }
  }
  for (const [i, e] of bots.entries()) assert.ok(dist(e, starts[i]) > 3);
});
test('449 tanker HP triggers a full exit, 450 permits siege until the tower focuses the hero', () => {
  const { w, h, t } = scene();
  w._spawnMinion({ x: t.x - 3, y: t.y, team: h.team, lane: h.lane, variant: 'melee' });
  const m = w.entities.at(-1); w._buildGrid();
  m.hp = 450; w._thinkHero(h, 'normal'); assert.equal(h.targetId, t.id);
  t.targetId = h.id; w._thinkHero(h, 'normal'); assert.equal(h._leaveTower, t);
  t.targetId = null; m.hp = 449;
  for (let i = 0; i < 120 && dist(h, t) <= t.range + 3; i++) {
    w.time += .05; w._thinkHero(h, 'normal'); w._move(h, .05); w._buildGrid();
    assert.equal(h.targetId, null);
  }
  assert.ok(dist(h, t) > t.range + 3);
});
test('dive requires difficulty, burst, three-shot survival and advantage', () => {
  const { w, h, t } = scene();
  const enemy = w.entities.find(e => e.type === 'hero' && e.team === 'red');
  Object.assign(enemy, { x: t.x - 3, y: t.y + 3, hp: 1 });
  enemy.visibleTo.blue = true; w._buildGrid();
  for (const difficulty of ['easy', 'novice', 'normal', 'hard']) {
    h._seen = new Map([[enemy.id, -2]]); h.hp = h.maxHp;
    w._thinkHero(h, difficulty);
    assert.equal(h.targetId === enemy.id, ['normal','hard'].includes(difficulty));
  }
  h.hp = h.maxHp * .3 + 3 * t.ad * 1.5 * 600 / (600 + h.armor) - 1;
  w._thinkHero(h, 'hard'); assert.notEqual(h.targetId, enemy.id);
  h.hp = h.maxHp;
  assert.equal(w._diveOk(h, enemy, t, .89, { dive: true }), false);
  assert.equal(w._diveOk(h, enemy, w.entities.find(e => e.type === 'core'), 9, { dive: true }), false);
});
test('reaction restarts after losing sight and WG maps difficulty per team', () => {
  const { w, h } = scene(), e = w.entities.find(e => e.type === 'hero' && e.team === 'red');
  Object.assign(h, { x: 0, y: 0 }); Object.assign(e, { x: 2, y: 0, hp: 1 });
  e.visibleTo.blue = true; w._buildGrid();
  for (const [name, reaction] of Object.entries({ novice: .9, easy: .6, normal: .28, hard: .12 })) {
    e.visibleTo.blue = false; w._thinkHero(h, name); e.visibleTo.blue = true;
    w._thinkHero(h, name); assert.notEqual(h.targetId, e.id);
    w.time += reaction - .001; w._thinkHero(h, name); assert.notEqual(h.targetId, e.id);
    w.time += .001; w._thinkHero(h, name); assert.equal(h.targetId, e.id);
  }
  for (const [setting, blue, red] of [['easy','novice','easy'],['normal','normal','normal'],['hard','hard','normal']]) {
    w.options.difficulty = setting;
    assert.deepEqual([w._botDifficulty('blue'), w._botDifficulty('red')], [blue, red]);
  }
});
test('flee lock lasts 1.4s and shaken raises the poke threshold for four seconds', () => {
  const { w, h } = scene(), e = w.entities.find(e => e.type === 'hero' && e.team === 'red');
  Object.assign(h, { x: 0, y: 0, hp: .1 * h.maxHp, flashCooldown: 90 });
  Object.assign(e, { x: 2, y: 0 }); e.visibleTo.blue = true; w._buildGrid();
  w._thinkHero(h, 'normal'); assert.equal(h._fleeUntil, 1.4); h.hp = h.maxHp;
  e.hp = 1; w.time = 1.39; w._thinkHero(h, 'normal'); assert.equal(h.targetId, null);
  w.time = 1.41; h._respectUntil = 0; w._thinkHero(h, 'normal'); assert.equal(h.targetId, e.id);
  e.hp = e.maxHp;
  const sense = { friends: [], foes: [e], adv: 1.1 };
  assert.equal(w._combat(h, sense, { aggression: 1, dive: true }), undefined);
  w.time = 5.4; assert.equal(w._combat(h, sense, { aggression: 1, dive: true }), e);
});
test('fountain departure needs both 92% health and 80% mana', () => {
  const { w, h } = scene(); Object.assign(h, MAP.fountains.blue, { _retreating: true });
  for (const [hp, mp, wait] of [[.91,1,true],[1,.799,true],[.92,.8,false]]) {
    h.hp = hp * h.maxHp; h.mp = mp * h.maxMp;
    w._thinkHero(h, 'normal'); assert.equal(h._retreating, wait);
    assert.equal(h.moveTarget === null, wait);
  }
});
test('team phases, loss of two heroes and six-second threat assignment', () => {
  const { w, t } = scene(), enemy = w.entities.find(e => e.type === 'hero' && e.team === 'red');
  const own = w.entities.find(e => e.type === 'tower' && e.team === 'blue' && e.lane === 'mid' && e.tier === 1);
  Object.assign(enemy, { x: own.x + 5, y: own.y }); enemy.visibleTo.blue = true;
  for (const [time, phase] of [[269,'lane'],[270,'mid'],[570,'late']]) {
    w.time = time; w._teamTick(); assert.equal(w._teams.blue.phase, phase);
    assert.ok(w.entities.some(e => e.team === 'blue' && e._defendUntil === time + 6 && e._defendLane === t.lane));
  }
  w.entities.filter(e => e.type === 'hero' && e.team === 'blue').slice(1,3).forEach(e => { e.alive = false; });
  w._teamTick(); assert.equal(w._teams.blue.turtle, true);
});

test('headless match probe observes opening formation, unsupported tower exits and low-health flight', t => {
  const w = new World({ demo: true, seed: 1122, difficulty: 'normal' });
  const heroes = w.entities.filter(e => e.type === 'hero');
  const tracking = new Map(heroes.map(h => [h, { start: { x: h.x, y: h.y } }]));
  let entries = 0, exits = 0, unsupported = 0, lowHpFlees = 0, maxOpeningTravel = 0;
  let frontGap = Infinity;
  for (let frame = 1; frame <= 9000; frame++) {
    w.step(.05);
    for (const h of heroes) {
      const record = tracking.get(h);
      if (frame <= 200 && h.lane !== 'jungle') {
        maxOpeningTravel = Math.max(maxOpeningTravel, dist(h, record.start));
        const pts = [...MAP.lanes[h.lane]];
        if (h.team === 'red') pts.reverse();
        const [a,b] = pts;
        const along = u => ((u.x - a.x) * (b.x - a.x) + (u.y - a.y) * (b.y - a.y)) / dist(a,b);
        const wave = w.entities.filter(e => e.type === 'minion' && e.alive && e.lane === h.lane && e.team === h.team);
        if (wave.length) frontGap = Math.min(frontGap, Math.max(...wave.map(along)) - along(h));
      }
      const inside = h.alive && w._covering(h, h, h.radius);
      if (inside && inside !== record.inside) entries++;
      record.inside = inside;
      if (h._leaveTower && h.alive && h._leaveTower !== record.previousLeave && w._towerCover(h, h._leaveTower).tankers === 0) {
        unsupported++; record.leaving = h._leaveTower;
      }
      if (record.leaving && h.alive && record.leaving.alive && dist(h, record.leaving) > record.leaving.range + 3) {
        exits++; record.leaving = null;
      }
      if (!h.alive || !h._leaveTower || !record.leaving?.alive) record.leaving = null;
      record.previousLeave = h.alive && h._leaveTower;
      const fleeing = h.alive && h._fleeUntil > w.time && h.hp < h.maxHp * .3;
      if (fleeing && !record.fleeing) lowHpFlees++;
      record.fleeing = fleeing;
    }
  }
  t.diagnostic(JSON.stringify({ seconds: w.time.toFixed(2), seed: 1122, maxOpeningTravel,
    minimumWaveLeadAt10: +frontGap.toFixed(2), entries, unsupported, exits, lowHpFlees }));
  assert.ok(maxOpeningTravel < .5 && frontGap >= 0 && Number.isFinite(frontGap));
  assert.ok(exits > 0 && lowHpFlees > 0);
});

test('two tankers permit the alternative dive only with 1.8 advantage and over half health', () => {
  const { w, h, t } = scene();
  const enemy = w.entities.find(e => e.type === 'hero' && e.team === 'red');
  const profile = { dive: true };
  const spawnTanker = () => {
    w._spawnMinion({ x: t.x - 3, y: t.y + 2, team: h.team, lane: 'mid', variant: 'melee' });
    w._buildGrid();
  };
  spawnTanker();
  assert.equal(w._diveOk(h, enemy, t, 1.8, profile), false);
  spawnTanker();
  assert.equal(w._diveOk(h, enemy, t, 1.79, profile), false);
  h.hp = .5 * h.maxHp;
  assert.equal(w._diveOk(h, enemy, t, 1.8, profile), false);
  h.hp += 1;
  assert.equal(w._diveOk(h, enemy, t, 1.8, profile), true);
});

test('respect persists after danger clears and blocks fighting until expiry', () => {
  const { w, h } = scene();
  const enemy = w.entities.find(e => e.type === 'hero' && e.team === 'red');
  Object.assign(h, { x: 0, y: 0 });
  Object.assign(enemy, { x: 1, y: 0, ad: h.maxHp, hp: enemy.maxHp });
  enemy.visibleTo.blue = true; w._buildGrid();
  const danger = w._sense(h, { reaction: 0 });
  assert.ok(danger.danger >= .8 && danger.adv < 1.2);
  Object.assign(enemy, { hp: 1, ad: 1 });
  const safe = w._sense(h, { reaction: 0 });
  assert.ok(safe.adv > 1.2);
  assert.equal(w._combat(h, safe, { aggression: 1, dive: true }), undefined);
  w.time = 1.6;
  assert.equal(w._combat(h, safe, { aggression: 1, dive: true }), enemy);
});
