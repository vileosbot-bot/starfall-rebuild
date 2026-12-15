import test from 'node:test';
import assert from 'node:assert/strict';
import { World, MAP } from '../dist/sim.js';
import { auditMatch } from '../scripts/audit-ai-match.mjs';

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
test('reaction survives brief sight loss and restarts after more than .7s, and WG maps difficulty per team', () => {
  const { w, h } = scene(), e = w.entities.find(e => e.type === 'hero' && e.team === 'red');
  Object.assign(h, { x: 0, y: 0 }); Object.assign(e, { x: 2, y: 0, hp: 1 });
  e.visibleTo.blue = true; w._buildGrid();
  for (const [name, reaction] of Object.entries({ novice: .9, easy: .6, normal: .28, hard: .12 })) {
    // GAP-198（orig-ref/index.html sense @1834276）：超过 .7s 未见才重置，每档从首次发现开始计时。
    e.visibleTo.blue = false; w._thinkHero(h, name);
    w.time += .701; e.visibleTo.blue = true;
    w._thinkHero(h, name); assert.notEqual(h.targetId, e.id);
    w.time += reaction / 2; w._thinkHero(h, name); assert.notEqual(h.targetId, e.id);
    w.time += reaction / 2 - .001; w._thinkHero(h, name); assert.notEqual(h.targetId, e.id);
    w.time += .001; w._thinkHero(h, name); assert.equal(h.targetId, e.id);
    e.visibleTo.blue = false; w._thinkHero(h, name); assert.notEqual(h.targetId, e.id);
    w.time += .1; e.visibleTo.blue = true; w._thinkHero(h, name); assert.equal(h.targetId, e.id);
  }
  for (const [setting, blue, red] of [['easy','novice','easy'],['normal','normal','normal'],['hard','hard','normal']]) {
    w.options.difficulty = setting;
    assert.deepEqual([w._botDifficulty('blue'), w._botDifficulty('red')], [blue, red]);
  }
});
test('flee lock lasts 1.4s but breaks for a killable enemy in engage range, and shaken raises the poke threshold for four seconds', () => {
  const { w, h } = scene(), e = w.entities.find(e => e.type === 'hero' && e.team === 'red');
  Object.assign(h, { x: 0, y: 0, hp: .1 * h.maxHp, flashCooldown: 90 });
  Object.assign(e, { x: 2, y: 0 }); e.visibleTo.blue = true; w._buildGrid();
  h._seen = new Map([[e.id,-1]]);
  w._thinkHero(h, 'normal'); assert.equal(h._fleeUntil, 1.4); h.hp = h.maxHp;
  // GAP-198（orig-ref/index.html sense @1834276）：锁定期间持续看见敌人，两次观察间隔均不超过 .7s。
  w.time = .695; w._thinkHero(h, 'normal'); assert.equal(h._forceFight, null);
  e.hp = 1; w.time = 1.39; w._thinkHero(h, 'normal');
  // 原版 survive() @1842663：逃跑锁定期内每 think 重评 forceFight。
  assert.equal(h._forceFight, e.id);
  assert.equal(h.targetId, e.id);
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
  Object.assign(w.player, MAP.fountains.blue); // Leave mid unoccupied for the six-second assignment.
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

test('respect persists but permits a kill window or retaliation before expiry', () => {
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
  assert.equal(w._combat(h, safe, { aggression: 1, dive: true }), enemy);
  enemy.hp = enemy.maxHp;
  const trading = { foes: [enemy], friends: [], adv: 1.10 };
  assert.equal(w._combat(h,trading,{ aggression: 1, dive: true }), undefined);
  enemy.targetId = h.id;
  assert.equal(w._combat(h,trading,{ aggression: 1, dive: true }), enemy);
  assert.equal(h._trading,true);
  enemy.targetId = null;
  w.time = 1.6;
  assert.equal(w._combat(h, safe, { aggression: 1, dive: true }), enemy);
});

test('lane positions settle at quiet anchors and heroes alternate harassment, trading and farming in a live match', t => {
  // GAP-512/513/514/516 change the seeded AI trajectory; under r296, red tank
  // first trades at 251.35s in seed 1122, outside the unchanged 240s window.
  // Seed 309 covers farm/trade for all eight laners and kiting for both marksmen.
  const w = new World({ demo: true, seed: 309, difficulty: 'normal' });
  const heroes = w.entities.filter(e => e.type === 'hero' && e.lane !== 'jungle');
  const records = new Map(heroes.map(h => [h, { quiet: 0, actions: new Set() }]));
  let settled = 0, quiet = 0, traveling = 0, releases = 0, kites = 0, rangedApproaches = 0, rangedStops = 0, retreats = 0;
  const pokers = new Set();
  for (let frame = 1; frame <= 6000; frame++) {
    w.step(.05);
    if (frame % 4) continue;
    for (const h of heroes) {
      const r = records.get(h), target = w.getEntity(h.targetId);
      if (!h.alive || w.time < 25) { r.quiet = 0; r.poking = false; r.approaching = null; r.inside = null; r.fleeStart = null; continue; }
      // Close melee pressure can arrive later. Only kiting gets a fifth minute.
      if (h._kite && h.moveTarget && h.moving) { r.actions.add('kite'); kites++; }
      if (frame > 4800) continue;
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
      // Measure after a quiet anchor has stayed within a two-unit area for three seconds.
      if (!h._anchor || h.targetId || w.time-h._lastCombat < 3 || dist(h, MAP.fountains[h.team]) < 15) {
        r.quiet = 0; continue;
      }
      if (!r.quiet || dist(h._anchor,r.center)>2) { r.center = h._anchor; r.quiet = 1; }
      else r.quiet++;
      if (r.quiet >= 15) {
        const gap = dist(h,h._anchor);
        // Original E1 @1816384 uses travel beyond 17. Exclude only actual progress
        // toward the current anchor. Stalls and movement away still count as misses.
        if (gap > 17 && gap < dist(r.previous,h._anchor)) traveling++;
        else {
          quiet++;
          if (gap <= 3) settled++;
        }
      }
      r.previous = { x: h.x, y: h.y };
    }
  }
  const styles = heroes.map(h => [h.team,h.heroId,[...records.get(h).actions].sort().join('/')]);
  t.diagnostic(JSON.stringify({ seconds: w.time, quiet, settled, traveling, rangedApproaches, rangedStops, retreats, pokers: pokers.size, releases, kites, styles }));
  assert.ok(w.time >= 300);
  assert.ok(quiet >= 50 && settled / quiet > .7, 'heroes return to settled anchors between fights');
  assert.ok(rangedApproaches >= 5 && rangedStops/rangedApproaches > .75, 'ranged farmers stop at attack range');
  assert.ok(retreats > 0, 'low-health heroes move toward safety');
  assert.ok(pokers.size >= 2 && releases >= 2, 'multiple heroes harass and then release their targets');
  assert.ok(kites > 0, 'ranged heroes kite in combat');
  for (const h of heroes) {
    const actions = records.get(h).actions;
    assert.ok(actions.has('farm') && actions.has('trade'), h.heroId + ' farms and trades');
    if (actions.has('kite')) assert.ok(h.range >= 4, h.heroId + ' needs ranged attacks to kite');
  }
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

test('all ten heroes spawn with 300 gold and the player can buy opening boots', () => {
  const w = new World();
  const heroes = w.entities.filter(e => e.type === 'hero');
  assert.equal(heroes.length, 10);
  for (const hero of heroes) assert.equal(hero.gold, 300);
  assert.ok(w.command({ type: 'purchase', itemId: 'boots' }).ok);
  assert.deepEqual(w.player.items, ['boots',null,null,null,null,null]);
  assert.equal(w.player.gold, 50);
});

test('understaffed drake candidates resume home assignments even with a two-hero advantage', () => {
  const w = new World({ demo: true, noBots: true, noSpawns: true });
  const camp = w._camps.find(c => c.variant === 'abyss_drake');
  w._spawnCamp(camp);
  const allies = w.entities.filter(e => e.type === 'hero' && e.team === 'blue');
  const jungler = allies.find(h => h.lane === 'jungle');
  const laner = allies.find(h => h.lane === 'top');
  for (const foe of w.entities.filter(e => e.type === 'hero' && e.team === 'red').slice(0, 2)) foe.alive = false;
  for (const h of allies) h.hp = h.maxHp * .4;
  for (const h of [jungler, laner]) Object.assign(h, { x: camp.x + 2, y: camp.y, level: 5, hp: h.maxHp });
  w.time = 300;
  w._teamTick();
  const brain = w._teams.blue;
  assert.equal(brain.epic, w.getEntity(camp.members[0]));
  assert.deepEqual([jungler._task, laner._task], ['epic', 'epic']);
  for (const [remaining, other, task, lane] of [[jungler, laner, 'jungle', 'mid'], [laner, jungler, 'lane', 'top']]) {
    other.hp = other.maxHp * .4;
    w.time += .8;
    w._teamTick();
    assert.equal(brain.epic, null);
    assert.equal(brain.epicAt, w.time + 8);
    assert.deepEqual([remaining._task, remaining._taskLane], [task, lane]);
    assert.equal(other._task, 'push');
    other.hp = other.maxHp;
    w.time = brain.epicAt;
    w._teamTick();
    assert.equal(brain.epic, w.getEntity(camp.members[0]));
  }
});

test('ten-minute match with player move orders exercises lane, retreat and objective decisions', () => {
  // r293 GAP-415/418: 301 ends normally at 562.75s; 302 reaches ten minutes with all existing coverage.
  const { seconds, bots, orders, openingMoveSamples, waveSamples, maxWaveLead, phases, events } = auditMatch(302, 'walk');
  assert.equal(bots, 9);
  assert.ok(seconds >= 600 && orders > 0 && phases.late <= 600);
  assert.equal(openingMoveSamples, 0, 'laners wait for the wave even when a passing ally pushes them');
  assert.ok(waveSamples > 0 && maxWaveLead === 0);
  assert.ok(events.advantagePushOrders > 0);
  assert.equal(events.wrongTeamOrder ?? 0,0);
  assert.ok(events.exitEmpty > 0 && events.exitLow > 0, 'leave the tower by range + 3');
  assert.ok(events.atAnchor > 0 && events.resumeLane > 0, 'settle and resume lane after harassment');
  assert.ok(events.engage > 0 && events.trade > 0, 'take fights away from the lane anchor');
  assert.ok(events.retreated > 0 && events.recallHome > 0 && events.backToLane > 0);
  assert.ok(events.epic_abyss_drake > 0 && events.abyss_drake > 0, 'assign and attack the drake');
});

test('tower cover only counts living tankers within the hero perception radius', () => {
  const { w, h, t } = scene();
  Object.assign(h, { x: t.x - t.range, y: t.y });
  w._spawnMinion({ x: h.x+14.01, y: t.y, team: h.team, lane: 'mid', variant: 'melee' });
  const m = w.entities.at(-1);
  w._buildGrid();
  assert.equal(w._towerCover(h,t).tankers, 0);
  m.x = h.x+14;
  assert.equal(w._towerCover(h,t).tankHp, m.hp);
});

test('E1 anchor requires over 450 local tanker HP, remote anchors use lane pressure', () => {
  const { w,h,t } = scene();
  w._teamTick(); w.wave = 2;
  const state = { ...w._teams.blue.lanes.mid, atFoeStruct: true };
  state.allyFront = state.foeP+4;
  const sense = { foes: [], close: [], adv: 2, foeStruct: t };
  w._spawnMinion({ x: t.x-2, y: t.y, team: h.team, lane: 'mid', variant: 'melee' });
  const m = w.entities.at(-1); w._buildGrid();
  const anchor = () => {
    h._anchorLane = null;
    w._laneAnchor(h,state,'lane',sense,{ harass: .55 });
    return h._anchorP;
  };
  m.hp = 450;
  assert.equal(anchor(),state.foeP-t.range-2);
  m.hp++;
  assert.ok(anchor() > state.foeP-t.range-2);
  sense.foeStruct = null; m.hp = 1;
  assert.ok(anchor() > state.foeP-t.range-2);
  state.atFoeStruct = false;
  assert.equal(anchor(),state.foeP-t.range-2);
});

test('lane assignment counts an allied laner within 24 even under enemy tower cover', () => {
  const {w,h,t} = scene();
  w._teamTick();
  const own = w._teams.blue.lanes.mid.own;
  Object.assign(h,{ x: own.x+21, y: own.y });
  Object.assign(t,{ x: h.x+2, y: h.y });
  const enemy = w.entities.find(e => e.type === 'hero' && e.team === 'red');
  Object.assign(enemy,{ x: own.x+4, y: own.y }); enemy.visibleTo.blue = true;
  w.time = 60; w._buildGrid(); w._teamTick();
  assert.ok(w._teams.blue.lanes.mid.threat >= 2);
  assert.ok(w._covering(h,h));
  assert.equal(w.entities.some(e => e.team === 'blue' && e._defendLane === 'mid'),false);
  h.x = own.x+25; w.time += .8; w._teamTick();
  assert.ok(w.entities.some(e => e.team === 'blue' && e._defendLane === 'mid'));
});

test('a safe low-mana hero can stay when heal is ready, then recall when it is unavailable', () => {
  const {w,h} = scene();
  Object.assign(h,{ x: 0, y: 0, hp: .7*h.maxHp, mp: .1*h.maxMp });
  w._buildGrid(); w._thinkHero(h,'normal');
  assert.equal(h.recallTimer,0);
  h.healCooldown = 10; w._thinkHero(h,'normal');
  assert.equal(h.recallTimer,5);
});

test('drake call needs two healthy allies averaging level five and waits for the higher-HP opener', () => {
  const w = new World({demo:true, noBots:true, noSpawns:true});
  const camp = w._camps.find(c => c.variant === 'abyss_drake');
  w._spawnCamp(camp);
  const dragon = w.getEntity(camp.members[0]);
  const heroes = w.entities.filter(e => e.type === 'hero' && e.team === 'blue').slice(0,2);
  const [a,b] = heroes;
  for (const h of heroes) Object.assign(h,{x:camp.x+2,y:camp.y,level:4});
  b.level = 5;
  w.time = 140; w._teamTick();
  const brain = w._teams.blue;
  const evaluate = roster => {
    w.time += 5;
    w._refreshEpic(brain,roster,[],1,{teamwork:.7});
  };
  evaluate(heroes);
  assert.ok(!brain.epic);
  b.level = 6;
  evaluate([a]); assert.ok(!brain.epic);
  evaluate(heroes); assert.equal(brain.epic,dragon);
  a.hp = a.maxHp*.6; b.hp = b.maxHp;
  assert.ok(a.hp < b.hp);
  a._task = b._task = 'epic'; w._buildGrid();
  w._thinkHero(a,'normal'); assert.equal(a.targetId,null);
  w._thinkHero(b,'normal'); assert.equal(b.targetId,dragon.id);
});

// 原版 survive() @1842663：锁定期内每 think 重评 forceFight，击杀窗口出现时不再继续逃跑。
function tankScene() {
  const w = new World({ heroId: 'tank', noBots: true, noSpawns: true, autoBuy: false });
  const h = w.player;
  h._nextCastAt = Infinity;
  const enemies = w.entities.filter(e => e.type === 'hero' && e.team === 'red');
  const enemy = enemies.find(e => e.heroId === 'tank');
  for (const foe of enemies) {
    if (foe !== enemy) { foe.alive = false; foe.visibleTo.blue = false; }
  }
  enemy.visibleTo.blue = true;
  h._seen = new Map([[enemy.id, w.time - 1]]);
  return { w, h, enemy, enemies };
}

function stackBlueAllies(w, h) {
  w.entities.filter(e => e.type === 'hero' && e.team === h.team && e !== h).forEach((ally, i) => {
    Object.assign(ally, { x: h.x + 1 + i * .2, y: h.y + 1 + i * .2 });
  });
}

test('tank breaks a flee lock to fight a newly killable enemy in engage range', () => {
  const { w, h, enemy } = tankScene();
  Object.assign(h, { x: 0, y: 0, hp: h.maxHp, _fleeUntil: w.time + 1, _respectUntil: w.time - 1 });
  Object.assign(enemy, { x: 3, y: 0, hp: 1, shield: 0 });
  w._buildGrid(); h._seen = new Map([[enemy.id, w.time - 1]]);
  const sense = w._sense(h, { reaction: .28, awareness: .4, dodge: .6 });
  assert.ok(sense.adv >= .55, `adv ${sense.adv} must meet the original forceFight gate`);
  assert.ok(w._threatReach(h, enemy) - h.radius - .8 + 3.5 >= Math.hypot(h.x-enemy.x, h.y-enemy.y));
  h._seen = new Map([[enemy.id, w.time - 1]]);
  w._thinkHero(h, 'normal');
  assert.equal(h._forceFight, enemy.id);
  assert.equal(h.targetId, enemy.id);
  assert.equal(h._fleeUntil, w.time + 1);
});

// 原版 survive() @1842663、engageDist @1846211：初次逃跑门使用技能就绪后的 engageDist。
test('tank uses skill-aware engage distance at the initial flee gate', () => {
  const { w, h, enemy, enemies } = tankScene();
  const tower = w.entities.find(e => e.type === 'tower' && e.team === 'red' && e.tier === 1 && e.lane === 'mid');
  Object.assign(h, { x: tower.x - 8, y: tower.y, hp: h.maxHp, _respectUntil: w.time - 1 });
  Object.assign(enemy, { x: h.x - 8, y: h.y, hp: 400, shield: 0, targetId: h.id });
  const extra = enemies.find(e => e.heroId === 'mage');
  extra.alive = true; extra.visibleTo.blue = true;
  Object.assign(extra, { x: h.x + 14.9, y: h.y, hp: extra.maxHp, targetId: null });
  w._spawnMinion({ x: h.x + 4, y: h.y, team: h.team, lane: 'mid', variant: 'melee' });
  w._buildGrid(); h._seen = new Map([[enemy.id, w.time - 1], [extra.id, w.time - 1]]);
  const sense = w._sense(h, { reaction: .28, awareness: .4, dodge: .6 });
  assert.ok(h.skillLevels[0] > 0 && h.cooldowns[0] <= 0, 'tank s1 must be ready');
  const engageDist = w._threatReach(h, enemy) - h.radius - .8 + 3.5;
  const oldRange = h.range + enemy.radius + 2.5;
  assert.ok(sense.adv >= .55 && sense.adv <= .85, `adv ${sense.adv} must be in the original escape-trigger window`);
  assert.ok(Math.hypot(h.x-enemy.x, h.y-enemy.y) > oldRange);
  assert.ok(Math.hypot(h.x-enemy.x, h.y-enemy.y) <= engageDist);
  assert.equal(enemy.targetId, h.id);
  assert.equal(w._covering(h, enemy), undefined);
  assert.equal(w._towerCover(h, tower).unsafe, false);
  h._seen = new Map([[enemy.id, w.time - 1], [extra.id, w.time - 1]]);
  w._thinkHero(h, 'normal');
  assert.equal(h._forceFight, enemy.id);
  assert.equal(h.targetId, enemy.id);
});

// 原版 combat() @1847694：被敌方英雄压制且 adv >= .95 时允许 fightBack。
test('tank retaliates against an enemy hero targeting it when advantage is at least .95', () => {
  const { w, h, enemy } = tankScene();
  Object.assign(h, { x: 0, y: 0, _respectUntil: w.time - 1 });
  Object.assign(enemy, { x: 2.5, y: 0, hp: 1, targetId: h.id });
  w._buildGrid(); h._seen = new Map([[enemy.id, w.time - 1]]);
  const sense = w._sense(h, { reaction: .28, awareness: .4, dodge: .6 });
  assert.ok(sense.adv >= .95, `adv ${sense.adv} must meet the original fightBack gate`);
  assert.ok(Math.hypot(h.x-enemy.x, h.y-enemy.y) <= h.range + enemy.radius + 1);
  assert.equal(w._combat(h, sense, { aggression: 1, dive: true }), enemy);
});

// 原版 combat() @1847694：adv >= 1.08 且 respect 已过期时允许主动接战。
test('tank engages a nearby enemy when advantage reaches the press threshold', () => {
  const { w, h, enemy } = tankScene();
  Object.assign(h, { x: 0, y: 0, _respectUntil: w.time - 1 });
  Object.assign(enemy, { x: 2.5, y: 0, hp: enemy.maxHp, targetId: null });
  stackBlueAllies(w, h);
  w._buildGrid(); h._seen = new Map([[enemy.id, w.time - 1]]);
  const sense = w._sense(h, { reaction: .28, awareness: .4, dodge: .6 });
  assert.ok(sense.adv >= 1.08, `adv ${sense.adv} must meet the original press threshold`);
  assert.ok(Math.hypot(h.x-enemy.x, h.y-enemy.y) <= h.range + enemy.radius + 1);
  assert.ok(!(h._respectUntil > w.time));
  h._seen = new Map([[enemy.id, w.time - 1]]);
  w._thinkHero(h, 'normal');
  assert.equal(h.targetId, enemy.id);
});

// 原版 survive() @1842663：低于 fleeHp 且 12 范围内有敌方英雄时触发撤退。
test('tank retreats at critical health while an enemy hero is nearby', () => {
  const { w, h, enemy } = tankScene();
  Object.assign(h, { x: 0, y: 0, hp: h.maxHp * .15, flashCooldown: 90 });
  Object.assign(enemy, { x: 3, y: 0, hp: enemy.maxHp });
  w._buildGrid(); h._seen = new Map([[enemy.id, w.time - 1]]);
  w._thinkHero(h, 'normal');
  assert.ok(h._fleeUntil > w.time);
  assert.equal(h.targetId, null);
});

// 原版 survive() @1842663：低血量分支不以 lastHitTime 单独作为逃跑条件。
test('recent lastHitTime alone does not trigger low-health flight without a current threat', () => {
  const { w, h, enemies } = tankScene();
  Object.assign(h, { x: 0, y: 0, hp: h.maxHp * .15, lastHitTime: w.time - .5 });
  for (const foe of enemies) { foe.alive = false; foe.visibleTo.blue = false; }
  assert.equal(enemies.some(foe => foe.alive && Math.hypot(h.x-foe.x, h.y-foe.y) < 12), false);
  assert.equal(w._buildings.some(b => b.alive && b.team !== h.team && Math.hypot(h.x-b.x, h.y-b.y) <= b.range + .4), false);
  h._senseHp = h.hp; h._dmgRate = 0;
  w._buildGrid();
  w._thinkHero(h, 'normal');
  assert.equal(h._dmgRate, 0);
  assert.equal(h._fleeUntil, undefined);
});

// 第 34 轮回归：normal 的真实感知参数，不注入 adv 或替换判定函数。
const gapProfile = { reaction: .28, awareness: .4, dodge: .6, aggression: 1, dive: true };
function gapSense(w, h, enemy) {
  w._buildGrid();
  h._seen = new Map([[enemy.id, w.time - 1]]);
  const sense = w._sense(h, gapProfile);
  assert.ok(sense.foes.includes(enemy), 'fixture must pass visibility and reaction gates');
  return sense;
}

// 高血量、低输出目标：真实 adv 足以 press，但无法在交战窗口内击杀。
function gapTradeScene() {
  const { w, h, enemy } = tankScene();
  Object.assign(h, { x: 0, y: 0, _respectUntil: -1, _shakenUntil: -1 });
  Object.assign(enemy, { x: 2.5, y: 0, hp: 20000, maxHp: 20000, shield: 0,
    ad: 5, skillLevels: [0, 0, 0], targetId: null });
  const sense = gapSense(w,h,enemy);
  assert.ok(sense.adv >= 1.08, 'fixture must permit press: ' + sense.adv);
  assert.ok(dist(h,enemy) <= h.range+enemy.radius);
  assert.equal(w._covering(h,h,.3), undefined);
  assert.equal(w._combat(h,sense,gapProfile), enemy);
  assert.equal(h._trading, true, 'first decision must really enter trading');
  return { w, h, enemy };
}

const gapTradeState = h => [h._trading, h._tradeStart, h._tradeEnd];

// 原版 combat @1847694：本轮 g=false 时，开打门返回前也要清掉 trading。
test('GAP-205 clears stale trading when the next decision rejects engagement', () => {
  const { w,h,enemy } = gapTradeScene();
  w.time += .5;
  enemy.x = h.x+h.range+enemy.radius+2;
  h._respectUntil = w.time+1.6;
  const sense = gapSense(w,h,enemy);
  assert.ok(dist(h,enemy) > h.range+enemy.radius+1, 'outside the poke gate');
  assert.ok(dist(h,enemy) <= w._engageDist(h,enemy), 'must reach the engagement gate');
  assert.ok(h._respectUntil > w.time, 'press is blocked by respect');
  assert.ok(!sense.foes.some(e => e.targetId === h.id) && w.time-h.lastHitTime >= 1.2);
  assert.equal(h._trading, true);
  const previous = gapTradeState(h);
  assert.equal(w._combat(h,sense,gapProfile), undefined);
  assert.equal(h._trading, false);
  assert.deepEqual(gapTradeState(h).slice(1), previous.slice(1));
});

// 原版 combat @1847694：commit 已成立，但越塔掩护门拒绝时 g 仍必须更新。
test('GAP-205 updates trading before a tower-cover rejection', () => {
  const { w,h,enemy } = gapTradeScene();
  const tower = w.entities.find(e => e.type === 'tower' && e.team === 'red' && e.tier === 1 && e.lane === 'mid');
  w.time += .5;
  Object.assign(h, { x: tower.x-5, y: tower.y+4, hp: h.maxHp*.5 });
  Object.assign(enemy, { x: h.x+2, y: h.y, hp: 1, shield: 0 });
  const sense = gapSense(w,h,enemy);
  assert.ok(sense.adv >= 1.2, 'one-HP target must permit commit: ' + sense.adv);
  assert.ok(dist(h,enemy) <= h.range+enemy.radius);
  assert.equal(w._covering(h,h,.3), tower);
  assert.equal(w._diveOk(h,enemy,tower,sense.adv,gapProfile), false);
  assert.equal(h._trading, true);
  const previous = gapTradeState(h);
  assert.equal(w._combat(h,sense,gapProfile), undefined);
  assert.equal(h._trading, false, 'commit is not trading even when cover rejects the attack');
  assert.deepEqual(gapTradeState(h).slice(1), previous.slice(1));
});

// 原版 combat @1847694：通过路径仍为 poke/fightBack=true、commit=false 的 trading 语义。
test('GAP-205 successful press, retaliation and commit retain their trading semantics', () => {
  const { w,h,enemy } = gapTradeScene(); // 已实算 press 并进入 trading。
  w.time += .5;
  h._respectUntil = w.time+1.6;
  enemy.targetId = h.id;
  const retaliate = gapSense(w,h,enemy);
  assert.ok(retaliate.adv >= .95);
  assert.equal(w._combat(h,retaliate,gapProfile), enemy);
  assert.equal(h._trading, true);
  assert.equal(h._tradeStart, w.time);
  assert.equal(h._tradeEnd, w.time);
  const previous = gapTradeState(h);
  w.time += .5;
  enemy.hp = 1; enemy.targetId = null;
  const commit = gapSense(w,h,enemy);
  assert.ok(commit.adv >= 1.2);
  assert.equal(w._combat(h,commit,gapProfile), enemy);
  assert.equal(h._trading, false);
  assert.deepEqual(gapTradeState(h).slice(1), previous.slice(1));
});

// 真实中路外塔场景：stackBlueAllies 提高真实 adv；不生成抗塔小兵。
// edgeOffset 是相对于塔射程的距离，angle=0 时远离塔与回泉水同向。
function gapTowerScene(edgeOffset, angle = 0) {
  const { w,h,enemy } = tankScene();
  const t = w.entities.find(e => e.type === 'tower' && e.team === 'red' && e.tier === 1 && e.lane === 'mid');
  const base = MAP.fountains[h.team];
  const heading = Math.atan2(base.y-t.y,base.x-t.x)+angle;
  const ux = Math.cos(heading), uy = Math.sin(heading), r = t.range+edgeOffset;
  Object.assign(h, { x: t.x+ux*r, y: t.y+uy*r, hp: h.maxHp, flashCooldown: 90,
    _trading: true, _tradeStart: w.time-1, _tradeEnd: w.time-.5 });
  Object.assign(enemy, { x: h.x-2*ux, y: h.y-2*uy, hp: enemy.maxHp, shield: 0,
    ad: 5, skillLevels: [0, 0, 0], targetId: null });
  stackBlueAllies(w,h);
  return { w,h,t,enemy,base };
}

// 只记录真实 _combat 的调用时机；原方法照常执行，不伪造返回值。
function traceGapCombat(w) {
  const original = w._combat, calls = [];
  w._combat = function(h,sense,profile) {
    calls.push({ leave: h._leaveTower });
    return original.call(this,h,sense,profile);
  };
  return calls;
}

// 原版 survive @1841852 / leaveTower @1842794：撤离优先于有状态 combat。
test('GAP-214 unsafe tower exit uses original displacement and does not run combat', () => {
  for (const [offset,angle] of [[-2,0],[.2,0],[-2,.55]]) {
    const { w,h,t,enemy,base } = gapTowerScene(offset,angle);
    const sense = gapSense(w,h,enemy);
    assert.equal(sense.foeStruct,t);
    assert.ok(dist(h,t) <= t.range+.4);
    assert.ok(sense.adv >= 1.1 && sense.danger < 1, 'must not enter the flee branch');
    assert.equal(w._towerCover(h,t).unsafe,true);
    assert.ok(dist(t,enemy) <= t.range+enemy.radius);
    assert.equal(w._diveOk(h,enemy,t,sense.adv,gapProfile),false);
    const before = gapTradeState(h);
    assert.equal(w._pickCombatTarget(h,sense,gapProfile),enemy);
    assert.deepEqual(gapTradeState(h),before,'candidate selection has no trading side effects');
    const calls = traceGapCombat(w);
    const start = { x: h.x, y: h.y }, d = dist(start,t), home = dist(start,base);
    const dx = (start.x-t.x)/d+.9*(base.x-start.x)/home;
    const dy = (start.y-t.y)/d+.9*(base.y-start.y)/home;
    const norm = Math.hypot(dx,dy), step = Math.max(3,t.range+3-d);
    const goal = { x: start.x+dx/norm*step, y: start.y+dy/norm*step };
    w._thinkHero(h,'normal');
    assert.equal(h._leaveTower,t);
    assert.equal(h.targetId,null);
    assert.equal(calls.length,0,'survive must return before stateful combat');
    assert.deepEqual(gapTradeState(h),before);
    assert.ok(h.moveTarget);
    assert.ok(dist(h.moveTarget,goal) < 1e-8, 'original vector displacement');
    assert.ok(Math.abs(dist(h.moveTarget,start)-step) < 1e-8, 'original exit step');
    assert.ok(dist(h.moveTarget,t) > d, 'goal moves away from the tower');
    if (angle === 0) {
      assert.ok(Math.abs(dist(h.moveTarget,t)-Math.max(d+3,t.range+3)) < 1e-8);
    }
  }
});

// 原版 survive @1841852 / combat @1847694：合法越塔例外仍进入正式 combat。
test('GAP-214 legal dive skips exit and runs combat once after the survive branch', () => {
  const { w,h,t,enemy } = gapTowerScene(-2);
  enemy.hp = 1;
  h._leaveTower = t;
  const sense = gapSense(w,h,enemy);
  assert.equal(w._towerCover(h,t).unsafe,true);
  assert.ok(sense.adv >= .9);
  assert.ok(dist(t,enemy) <= t.range+enemy.radius);
  assert.equal(w._diveOk(h,enemy,t,sense.adv,gapProfile),true);
  const calls = traceGapCombat(w);
  w._thinkHero(h,'normal');
  assert.equal(h._leaveTower,null);
  assert.equal(h.targetId,enemy.id);
  assert.equal(h._attackOrder,true);
  assert.equal(h._trading,false);
  assert.deepEqual(calls,[{ leave: null }], 'one combat call only after exit state is cleared');
});

// 原版 leaveTower @1842794：已超出 range+3，不再被旧撤离状态锁住。
test('GAP-214 resumes combat after passing the tower exit boundary', () => {
  const { w,h,t,enemy } = gapTowerScene(3.1);
  enemy.hp = 1;
  h._leaveTower = t;
  const sense = gapSense(w,h,enemy);
  assert.equal(sense.foeStruct,t);
  assert.ok(dist(h,t) > t.range+3);
  assert.equal(w._towerCover(h,t).unsafe,true);
  assert.ok(sense.adv >= 1.2);
  assert.equal(w._covering(h,h,.3),undefined);
  const calls = traceGapCombat(w);
  w._thinkHero(h,'normal');
  assert.equal(h._leaveTower,null);
  assert.equal(h.targetId,enemy.id);
  assert.equal(h._attackOrder,true);
  assert.deepEqual(calls,[{ leave: null }]);
});

// 原版 engageDist @1846211：共享函数只是提取已修好的公式，不能改变结果。
test('GAP-203 shared engage distance preserves ready melee, cooldown melee and ranged values', () => {
  const { w,h,enemy } = tankScene();
  const ranged = w.entities.find(e => e.type === 'hero' && e.team === h.team && e.heroId === 'mage');
  const check = (hero,expected) => {
    const actual = w._engageDist(hero,enemy);
    const old = w._threatReach(hero,enemy)-hero.radius-.8+(hero.range >= 4 ? 2.5 : 3.5);
    assert.equal(actual,old,'exactly preserve the previous expression');
    assert.ok(Math.abs(actual-expected) < 1e-10, 'original range components');
  };
  assert.ok(h.range < 4 && h.skillLevels[0] > 0);
  h.cooldowns[0] = 0;
  check(h,h.range+enemy.radius+3.5+9);
  h.cooldowns[0] = 1;
  check(h,h.range+enemy.radius+3.5);
  assert.ok(ranged.range >= 4);
  check(ranged,ranged.range+enemy.radius+2.5);
});
