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

test('lane positions settle at quiet anchors and heroes alternate harassment, trading and farming in a live match', t => {
  const w = new World({ demo: true, seed: 1122, difficulty: 'normal' });
  const heroes = w.entities.filter(e => e.type === 'hero' && e.lane !== 'jungle');
  const records = new Map(heroes.map(h => [h, { quiet: 0, actions: new Set() }]));
  let settled = 0, quiet = 0, releases = 0, kites = 0, rangedApproaches = 0, rangedStops = 0, retreats = 0;
  const pokers = new Set();
  for (let frame = 1; frame <= 4800; frame++) {
    w.step(.05);
    if (frame % 4) continue;
    for (const h of heroes) {
      const r = records.get(h), target = w.getEntity(h.targetId);
      if (!h.alive || w.time < 25) { r.quiet = 0; r.poking = false; r.approaching = null; r.inside = null; r.fleeStart = null; continue; }
      if (h._fleeUntil > w.time && h.hp/h.maxHp < .3 && !r.fleeStart && h.moveTarget) {
        r.fleeStart = { x: h.x, y: h.y }; r.safe = { ...h.moveTarget };
      }
      if (r.fleeStart && dist(h,r.safe)+1 < dist(r.fleeStart,r.safe)) {
        retreats++; r.fleeStart = null;
      }
      if (!(h._fleeUntil > w.time)) r.fleeStart = null;
      // Heroes update before minions. Check the stop on the next sample, after
      // the bot has had a decision tick to react to crossing the range boundary.
      if (h.range >= 4 && target?.type === 'minion' && h._anchor && h._attackOrder) {
        const gap = dist(h,target)-target.radius;
        if (r.inside === target.id && gap <= h.range) {
          rangedApproaches++;
          if (gap >= h.range-2 && !h.moving) rangedStops++;
          r.inside = null; r.approaching = null;
        } else if (gap > h.range && h.moving) {
          r.approaching = target.id; r.inside = null;
        } else if (gap <= h.range && r.approaching === target.id) r.inside = target.id;
      } else { r.inside = null; r.approaching = null; }
      if (target?.type === 'hero' && h._anchor && h._attackOrder) {
        r.poking = true; pokers.add(h.id); r.actions.add('harass');
      } else if (r.poking && h._anchor && target?.type !== 'hero') {
        releases++; r.poking = false;
      }
      if (target?.type === 'minion') r.actions.add('farm');
      if (target?.type === 'hero' && h._trading && !h._anchor) r.actions.add('trade');
      if (h._kite && h.moveTarget && h.moving) { r.actions.add('kite'); kites++; }
      // Allow travel from spawn and after a lane reassignment. Measure the hero's actual
      // position after a quiet anchor has stayed within a two-unit area for three seconds.
      if (!h._anchor || h.targetId || w.time-h._lastCombat < 3 || dist(h, MAP.fountains[h.team]) < 15) {
        r.quiet = 0; continue;
      }
      if (!r.quiet || dist(h._anchor,r.center)>2) { r.center = h._anchor; r.quiet = 1; }
      else r.quiet++;
      if (r.quiet >= 15) {
        quiet++;
        if (dist(h,h._anchor)<=3) settled++;
      }
    }
  }
  const styles = heroes.map(h => [h.team,h.heroId,[...records.get(h).actions].sort().join('/')]);
  t.diagnostic(JSON.stringify({ seconds: w.time, quiet, settled, rangedApproaches, rangedStops, retreats, pokers: pokers.size, releases, kites, styles }));
  assert.ok(w.time >= 180);
  assert.ok(quiet >= 50 && settled / quiet > .7, 'heroes return to settled anchors between fights');
  assert.ok(rangedApproaches >= 5 && rangedStops/rangedApproaches > .75, 'ranged farmers stop at attack range');
  assert.ok(retreats > 0, 'low-health heroes move toward safety');
  assert.ok(pokers.size >= 2 && releases >= 2, 'multiple heroes harass and then release their targets');
  assert.ok(kites > 0 && new Set(styles.map(s => s[2])).size >= 3, 'ranged kiting and distinct action sequences occur');
});

test('same-lane anchor follows 35% of a small wave change and yields space to a ranged harasser', () => {
  const w = new World({ demo: true, seed: 25 });
  w._teamTick();
  const h = w.player, state = { ...w._teams.blue.lanes.mid }, base = state.total/2;
  const foe = w.entities.find(e => e.team === 'red' && e.heroId === 'marksman');
  const sense = { close: [], foes: [], adv: 1.1 };
  const profile = { harass: .55 };
  w.wave = 2; Object.assign(h,{ x: 0, y: 0, _laneSide: 0 });
  Object.assign(state,{ allyFront: base, enemyFront: base+2 });
  w._laneAnchor(h,state,'lane',sense,profile);
  const first = h._anchorP;
  state.allyFront += 2; state.enemyFront += 2;
  w._laneAnchor(h,state,'lane',sense,profile);
  assert.ok(Math.abs(h._anchorP-first-.7)<1e-8);
  Object.assign(foe,{ x: 0, y: 0 });
  Object.assign(h,{ _poker: foe.id, _pokedUntil: 1 });
  sense.foes = [foe];
  for (let i=0; i<15; i++) w._laneAnchor(h,state,'lane',sense,profile);
  assert.ok(h._anchorP < first-4);
});

test('teams remember a two-hero tower threat, expire it and advance phases on tower losses', () => {
  const w = new World({ demo: true });
  w._teamTick();
  const brain = w._teams.blue, tower = brain.lanes.mid.own;
  const foes = w.entities.filter(e => e.team === 'red' && e.type === 'hero').slice(0,2);
  for (const foe of foes) { Object.assign(foe,{ x: tower.x+2, y: tower.y }); foe.visibleTo.blue = true; }
  w.time = 100; w._teamTick();
  assert.equal(brain.lanes.mid.attackingHeroes,2);
  for (const foe of foes) foe.visibleTo.blue = false;
  w.time = 117.99; w._teamTick(); assert.equal(brain.lanes.mid.threat,4);
  w.time = 118; w._teamTick(); assert.equal(brain.lanes.mid.threat,0);
  const towers = w.entities.filter(e => e.type === 'tower');
  towers[0].alive = false;
  w.time = 188; w._teamTick(); assert.equal(brain.phase,'lane');
  w.time = 189; w._teamTick(); assert.equal(brain.phase,'mid');
  towers.slice(1,5).forEach(e => { e.alive = false; });
  w.time = 456; w._teamTick(); assert.equal(brain.phase,'late');
});
