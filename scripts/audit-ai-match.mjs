// Round 30. Run one real match per process. All observations follow World.step.
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { MAP, World } from '../dist/sim.js';

export function auditMatch(seed, mode) {
  assert.ok(['idle', 'walk', 'demo'].includes(mode));
  const w = new World({ seed, demo: mode === 'demo' });
  assert.equal(w.entities.filter(e => e.type === 'hero').length, 10);
  const bots = w.entities.filter(e => e.type === 'hero' && (!e.isPlayer || mode === 'demo'));
  const distance = (a, b) => Math.hypot(a.x-b.x, a.y-b.y);
  const records = new Map(bots.map(h => [h, { start: { x: h.x, y: h.y } }]));
  const events = {};
  const count = name => { events[name] = (events[name] ?? 0) + 1; };
  const phases = {};
  const teams = new Map();
  // An epic can be selected and cancelled within one team tick. Snapshot
  // eligibility before movement, then check the actual orders after the step.
  const candidates = new Map();
  const refreshEpic = w._refreshEpic;
  w._refreshEpic = function (brain, heroes, ...args) {
    refreshEpic.call(this, brain, heroes, ...args);
    candidates.set(brain, brain.epic ? heroes.filter(h => h.hp >= h.maxHp * .5 &&
      distance(h, brain.epic) < (h.isPlayer && !this.options.demo ? 14 : 55)) : []);
  };
  let openingTravel = 0, openingMoveSamples = 0, orders = 0;
  const waitingForWave = new Set(bots.filter(h => h.lane !== 'jungle'));
  let waveSamples = 0, maxWaveLead = 0;
  for (let frame = 0; frame < 12001 && !w.winner; frame++) {
    if (mode === 'walk' && frame % 160 === 0) {
      const points = [[-12,12],[3,-3],[-4,2],[-22,22]];
      const [x,y] = points[(frame/160) % points.length];
      if (w.command({ type: 'move', x, y }).ok) orders++;
    }
    w.step(.05);
    const updated = brain => Number.isFinite(brain.lastUpdate) && brain.lastUpdate === w.time;
    for (const brain of Object.values(w._teams)) {
      // A team's first bot think may not have happened yet.
      if (!updated(brain) || !brain.lanes) continue;
      assert.equal(brain.nextUpdate, brain.lastUpdate + .8);
      phases[brain.phase] ??= Math.round(w.time);
      const previous = teams.get(brain) ?? {};
      teams.set(brain, previous);
      for (const key of ['turtle','squad','epic','push']) {
        const value = key === 'epic' ? brain.epic?.variant : brain[key];
        if (value && previous[key] !== value) count(key+'_'+value);
        previous[key] = value;
      }
    }
    for (const h of waitingForWave) {
      const lane = w._teams[h.team].lanes?.[h.lane];
      if (!lane || !Number.isFinite(lane.allyFront)) continue;
      if (lane.allyFront >= lane.ownP) { waitingForWave.delete(h); continue; }
      // Project both hero and live wave onto the first lane segment; the team
      // snapshot may be 0.8 seconds old, so use it only to end observations.
      const points = MAP.lanes[h.lane];
      const [a,b] = h.team === 'blue' ? points : [points.at(-1),points.at(-2)];
      const along = u => ((u.x-a.x)*(b.x-a.x)+(u.y-a.y)*(b.y-a.y))/distance(a,b);
      const front = Math.max(...w.entities.filter(e => e.alive && e.type === 'minion' &&
        e.team === h.team && e.lane === h.lane).map(along));
      if (Number.isFinite(front)) {
        waveSamples++;
        maxWaveLead = Math.max(maxWaveLead,along(h)-front);
      }
    }
    for (const h of bots) {
      const r = records.get(h);
      // Inspect orders on the team decision tick, before another decision can
      // replace them. Held defense and epic assignments have higher priority.
      const brain = w._teams[h.team];
      if (!Number.isFinite(brain.lastUpdate) || !brain.lanes) continue;
      if (h.alive && updated(brain) && !(h._defendUntil > w.time) && h._task !== 'epic') {
        if (brain.turtle && brain.phase === 'late') {
          count('turtleDefenderOrders');
          if (h._task !== 'defend' || h._taskLane !== brain.defend) count('wrongTeamOrder');
        } else if (!brain.turtle && brain.phase !== 'lane' && brain.aliveAllies >= brain.aliveFoes+2) {
          const eligible = candidates.get(brain).filter(e => !(e._defendUntil > w.time));
          if (!brain.epic && brain.epicAt === w.time + 8 && eligible.length < brain.epicNeed && eligible.includes(h)) {
            count('advantageEpicFallbacks');
            const jungle = h.lane === 'jungle';
            if (h._task !== (jungle ? 'jungle' : 'lane') || h._taskLane !== (jungle ? 'mid' : h.lane)) count('wrongTeamOrder');
          } else {
            count('advantagePushOrders');
            if (h._task !== 'push' || h._taskLane !== brain.push) count('wrongTeamOrder');
          }
        }
      }
      if (!h.alive) { Object.assign(r, { leave: null, retreat: null, recalling: false, returned: false, action: null }); continue; }
      if (!w.wave && h.lane !== 'jungle') {
        openingTravel = Math.max(openingTravel,distance(h,r.start));
        if (h.moveTarget || h.moving) openingMoveSamples++;
      }
      if (h._leaveTower && h._leaveTower !== r.leave) {
        const cover = w._towerCover(h,h._leaveTower);
        r.exitReason = !cover.tankers ? 'Empty' : cover.tankHp < 450 ? 'Low' : 'Focus';
        count('leave'+r.exitReason);
        r.exited = false;
      }
      const leaving = h._leaveTower || r.leave;
      if (!r.exited && leaving?.alive && distance(leaving,h) > leaving.range+3) {
        count('exit'); count('exit'+r.exitReason); r.exited = true;
      }
      r.leave = h._leaveTower;
      if (r.recalling && !h.recallTimer && distance(h,MAP.fountains[h.team]) < 1) {
        count('recallHome'); r.returned = true;
      }
      if (r.returned && h._anchor && distance(h,MAP.fountains[h.team]) > 15) {
        count('backToLane'); r.returned = false;
      }
      r.recalling = h.recallTimer > 0;
      if (h._fleeUntil > w.time && h.hp < .3*h.maxHp && h.moveTarget) {
        if (!r.retreat) r.retreat = { goal: { ...h.moveTarget }, start: { x: h.x, y: h.y } };
        if (!r.retreat.moved && distance(h,r.retreat.goal)+1 < distance(r.retreat.start,r.retreat.goal)) {
          count('retreated'); r.retreat.moved = true;
        }
      } else r.retreat = null;
      if (h._task !== r.task) { count('task_'+h._task); r.task = h._task; }
      const target = w.getEntity(h.targetId);
      const action = h._fleeUntil > w.time && h.hp/h.maxHp < .3 ? 'fleeLow' :
        target?.type === 'hero' ? (h._anchor ? 'poke' : h._trading ? 'trade' : 'engage') :
        target?.type === 'monster' ? target.variant :
        h._gankId ? 'gank' : h._assistId && h._assistUntil > w.time ? 'assist' :
        h._anchor && distance(h,h._anchor)<1.25 ? 'atAnchor' : 'other';
      if (action !== r.action) {
        count(action);
        if (r.action === 'poke' && h._anchor && target?.type !== 'hero') count('resumeLane');
        if (h._kite && h.moving) count('kite');
        r.action = action;
      }
    }
  }
  assert.ok(w.time >= 600, 'match ended before ten minutes');
  return { seed, mode, bots: bots.length, seconds: +w.time.toFixed(2),
    difficulties: ['blue','red'].map(team => w._botDifficulty(team)), orders, openingTravel, openingMoveSamples, waveSamples, maxWaveLead: +maxWaveLead.toFixed(2), phases, events };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(auditMatch(Number(process.argv[2] ?? 301), process.argv[3] ?? 'idle')));
}
