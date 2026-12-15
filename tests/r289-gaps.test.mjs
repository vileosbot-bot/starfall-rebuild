import test from 'node:test';
import assert from 'node:assert/strict';
import { World, MAP, HEROES } from '../dist/sim.js';

const dist = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
const close = (a,b) => assert.ok(Math.abs(a-b)<1e-9, `${a} != ${b}`);
const profile = { comboGap: .22, harass: 1, lastHitError: 0, lastHitSkip: 0 };
const view = (overrides = {}) => ({ adv: 1.2, danger: 0, foes: [], visibleFoes: [], friends: [], close: [],
  minions: [], alliedMinions: [], foeStruct: null, aggro: 0, outnumbered: false, ...overrides });
function scene(heroId = 'fighter') {
  const w = new World({ heroId, noBots: true, noSpawns: true, autoBuy: false, seed: 7 });
  const h = w.player;
  Object.assign(h, { x: 0, y: 0, skillLevels: [1,1,1], cooldowns: [0,0,0] });
  w.time = 100; w.wave = 2; w.random = () => .99;
  w._buildGrid();
  return { w,h };
}
function thinkScene(heroId = 'fighter') {
  const { w,h } = scene(heroId);
  const sense = view();
  w._sense = () => sense;
  w._dodgeArea = () => false;
  w._finish = () => false;
  w._combat = () => undefined;
  w._supportFight = () => false;
  w._teams[h.team].lanes = { mid: {} };
  h._task = 'lane'; h._taskLane = 'mid';
  w._playLane = () => {};
  return { w,h,sense };
}

// orig-ref/index.html idle @1839811: active interruption vs new idle roll.
for (const [why,foeDist,dmg] of [['damage',8,1],['near enemy',5.999,0]]) {
  test(`GAP-211: ${why} clears idle time and never resumes the interrupted idle`, () => {
    const { w,h,sense } = thinkScene();
    h._idleUntil = 110; h._dmgRate = dmg;
    sense.foes = [{ x: foeDist, y: 0 }];
    let thinks = 0; w._dodgeArea = () => { thinks++; return true; };
    w._thinkHero(h,'easy');
    assert.equal(h._idleUntil,0); assert.equal(thinks,1);
    h._dmgRate = 0; sense.foes = []; w.time++;
    w._thinkHero(h,'easy'); assert.equal(thinks,2);
  });
}
test('GAP-211: damage during an action lock also clears the active idle', () => {
  const { w,h } = thinkScene();
  Object.assign(h,{ _idleUntil: 110, _dmgRate: 1, stunTimer: 1 });
  w._dodgeArea = () => assert.fail('action lock must still prevent decisions');
  w._thinkHero(h,'easy'); assert.equal(h._idleUntil,0);
});
for (const d of [6,8,11.999]) {
  test(`GAP-380: distance ${d} does not interrupt idle or prohibit a new idle`, () => {
    const { w,h,sense } = thinkScene();
    sense.foes = [{ x: d, y: 0 }]; h._idleUntil = 110;
    w._dodgeArea = () => assert.fail('active idle must hold');
    w._thinkHero(h,'easy'); assert.equal(h._idleUntil,110);
    h._idleUntil = 0; w.random = () => 0;
    w._thinkHero(h,'easy'); assert.equal(h._idleUntil,w.time+.7);
  });
}

// enemyStructureCovering @1863894; advantageAt @1837238.
test('GAP-215: first living enemy structure in roster order wins overlap', () => {
  const { w,h } = scene();
  const tower = { type:'tower', alive:true, team:'red', x:4, y:0, range:4 };
  const core = { type:'core', alive:true, team:'red', x:1, y:0, range:9 };
  w._buildings = [{ ...tower, team:'blue' },tower,core];
  assert.equal(w._covering(h,h),tower);
  tower.alive = false; assert.equal(w._covering(h,h),core);
  core.alive = false; assert.equal(w._covering(h,h),undefined);
});
test('GAP-215: enemy advantage cover includes exactly .5 extra, own cover is unchanged', () => {
  const { w,h } = scene();
  const foe = w.entities.find(e => e.team === 'red' && e.type === 'hero');
  for (const e of w.entities) if (e.type === 'hero' && e !== h && e !== foe) e.alive = false;
  Object.assign(foe,{x:2,y:0,visibleTo:{blue:true,red:true}});
  w._buildings = []; w._buildGrid();
  const sample = () => w._sense(h,{ reaction:0, awareness:0 }).advantageAt(h);
  const neutral = sample();
  const tower = { alive:true, type:'tower', team:'red', x:9, y:0, range:8.5, ad:420, attackSpeed:1 };
  w._buildings = [tower];
  const edge = sample(); assert.ok(edge < neutral, `${edge} must include tower output`);
  tower.x = 9.001; close(sample(),neutral);
  tower.team = 'blue'; tower.x = 9; close(sample(),neutral);
  tower.x = 8.5; assert.ok(sample() > neutral);
});

// a6 @1811680 / Kd @1811409: five directional candidates, fixed tank leap.
test('GAP-216: a blocked first line with clear endpoint tries the next legal direction', () => {
  const { w,h } = scene();
  // Own structure intersects only the straight path, not its endpoint.
  w._buildings = [{alive:true,type:'tower',team:h.team,x:3,y:0,range:1,radius:.1}];
  const calls=[]; w._cast = (hero,slot,x,y) => { calls.push({hero,slot,x,y}); return {ok:true}; };
  assert.equal(w._escapeMobility(h,{x:10,y:0},profile),true);
  assert.equal(calls.length,1); assert.equal(calls[0].hero,h); assert.equal(calls[0].slot,1);
  close(Math.atan2(calls[0].y,calls[0].x),.5); close(dist(h,calls[0]),5.5);
  assert.equal(h._nextCastAt,w.time+profile.comboGap);
});
for (const allowLast of [true,false]) {
  test(`GAP-216: ordered 0,+.5,-.5,+1,-1 candidates; final permitted=${allowLast}`, () => {
    const { w,h } = scene(); w._buildings=[];
    const angles=[], casts=[];
    w._covering = (_,point) => { const a=Math.atan2(point.y-h.y,point.x-h.x); angles.push(a); return !(allowLast && Math.abs(a+1)<1e-9); };
    w._cast = (_,slot,x,y) => { casts.push({slot,x,y}); return {ok:true}; };
    assert.equal(w._escapeMobility(h,{x:10,y:0},profile),allowLast);
    assert.equal(angles.length,5); angles.forEach((a,i)=>close(a,[0,.5,-.5,1,-1][i]));
    assert.equal(casts.length,Number(allowLast));
    if (allowLast) close(Math.atan2(casts[0].y,casts[0].x),-1);
  });
}
test('GAP-216: low-HP tank fallback uses a fixed 9.5 aim and nearest walkable correction', () => {
  const { w,h } = scene('tank'); w._buildings=[];
  h.hp = h.maxHp*.24; h.cooldowns[0]=1;
  const calls=[]; w._nearestWalkable = (_,p) => { close(dist(h,p),9.5); return {x:8.8,y:0}; };
  w._cast = (_,slot,x,y) => { calls.push({slot,x,y}); return {ok:true}; };
  assert.equal(w._escapeMobility(h,{x:1,y:0},profile),true);
  assert.deepEqual(calls,[{slot:2,x:8.8,y:0}]);
  h.hp = h.maxHp*.25; calls.length=0;
  assert.equal(w._escapeMobility(h,{x:1,y:0},profile),false); assert.equal(calls.length,0);
});

function laneScene() {
  const { w,h } = scene();
  const foe = { id:101, type:'tower', alive:true, team:'red', x:3,y:0, radius:1.6, range:8.5 };
  const state = { foe, own:{ id:102 }, foeHeroes:1, threatMinions:0, allyFront:0 };
  w._validTarget = () => true; w._towerCover = () => ({ unsafe:false, tankers:2,tankHp:1000 });
  w._unsafeApproach = () => false;
  w._setGoal = (_,x,y) => { h.moveTarget={x,y}; };
  return { w,h,foe,state };
}
test('GAP-220: legal siege yields to anchor only when gap exceeds 17', () => {
  for (const gap of [17,17.001]) {
    const { w,h,foe,state } = laneScene();
    w._laneAnchor = () => ({x:-gap,y:0});
    w._playLane(h,state,'push',view({foeStruct:foe}),profile,'normal');
    if (gap>17) { assert.deepEqual(h.moveTarget,{x:-gap,y:0}); assert.equal(h.targetId,null); }
    else { assert.equal(h.targetId,foe.id); assert.equal(h._attackOrder,true); }
  }
});

// doTask @1834025 / hV @1820334: no epic goal is a stop, not a lane task.
for (const status of ['missing target','dead target','missing camp','empty camp','live']) {
  test(`GAP-229: epic task with ${status}`, () => {
    const { w,h } = thinkScene();
    h._task='epic'; h.targetId=999; h._attackOrder=true; h.moveTarget={x:3,y:0};
    const camp=w._camps.find(c=>c.variant==='abyss_drake'); w._spawnCamp(camp);
    const e=w.getEntity(camp.members[0]);
    const brain=w._teams[h.team]; brain.epic=e; brain.epicNeed=2;
    if(status==='missing target') brain.epic=null;
    if(status==='dead target') e.alive=false;
    if(status==='missing camp') w._camps=w._camps.filter(c=>c!==camp);
    if(status==='empty camp') camp.members=[];
    w._playLane=()=>assert.fail('stale epic must not clear lane');
    let goals=0; w._epicGoal=()=>{goals++; return {action:'attack'};};
    w._jungleSkills=()=>{}; w._setGoal=(_,x,y)=>{h.moveTarget={x,y};};
    w._thinkHero(h,'normal');
    if(status==='live') { assert.equal(goals,1); assert.equal(h.targetId,e.id); }
    else { assert.equal(goals,0); assert.equal(h.targetId,null); assert.equal(h._attackOrder,false); assert.equal(h.moveTarget,null); }
    assert.equal(h._task,'epic');
  });
}

// cV @1817344 / stats.moveSpeed @1880049.
function camps(w,h,spawnDelay,distA,distB) {
  w._camps=[{id:80,side:h.team,variant:'mossback',x:distA,y:0,spawnAt:w.time+spawnDelay,members:[]},
    {id:81,side:h.team,variant:'mossback',x:distB,y:0,spawnAt:w.time,members:[999999]}];
  h._campId=null; w._gank=()=>false; w._setGoal=()=>{};
}
test('GAP-381: slow/haste alter wait and score through actual moveSpeed, not base speed', () => {
  const { w,h } = scene('assassin'); h.speed=6;
  camps(w,h,4,3,15);
  h.slowTimer=3; h.slowAmount=.5;
  close(w._moveSpeed(h),3);
  assert.equal(w._jungleDecision(h,'normal',view()),true); assert.equal(h._campId,80);
  h._campId=null; h.slowTimer=0; h.hasteTimer=3; h.hasteAmount=.5;
  close(w._moveSpeed(h),9);
  assert.equal(w._jungleDecision(h,'normal',view()),true); assert.equal(h._campId,81);
  // Waiting above six seconds is rejected, even if no alternative is available.
  camps(w,h,8,3,15); w._camps.pop();
  assert.equal(w._jungleDecision(h,'normal',view()),false);
});
test('GAP-381: the score uses a 1-unit floor even with a lower speed provider', () => {
  const { w,h } = scene('assassin'); camps(w,h,2,1,1.5);
  w._moveSpeed=()=>.1;
  assert.equal(w._jungleDecision(h,'normal',view()),true); assert.equal(h._campId,81);
  assert.equal(HEROES.find(e=>e.id==='fighter').stats.speed,6.3);
});

// sustain @1844900: only radius-.5 halts while either resource is missing.
for (const [d,hp,mp,expected] of [[4,.91,1,'stop'],[4.001,.91,1,'home'],[4.5,1,.799,'home'],[4.25,.92,.8,'lane']]) {
  test(`GAP-463: d=${d} hp=${hp} mp=${mp} => ${expected}`, () => {
    const { w,h } = thinkScene(); const base=MAP.fountains[h.team];
    Object.assign(h,{x:base.x+d,y:base.y,hp:hp*h.maxHp,mp:mp*h.maxMp,_retreating:true,moveTarget:{x:0,y:0}});
    w._setGoal=(_,x,y)=>{h.moveTarget={x,y};};
    let lane=0; w._playLane=()=>{lane++;};
    w._thinkHero(h,'normal');
    if(expected==='stop') assert.equal(h.moveTarget,null);
    if(expected==='home') assert.deepEqual(h.moveTarget,base);
    if(expected==='lane') { assert.equal(lane,1); assert.equal(h._retreating,false); }
    else assert.equal(lane,0);
  });
}

// oV @1813897 / sense @1834528: skill gate is not basic safeToHit.
for (const [margin,skill,basic] of [[.4,false,false],[.5,true,false],[.621,true,true]]) {
  test(`GAP-464: structure margin ${margin} keeps distinct skill and basic gates`, () => {
    const { w,h,foe,state } = laneScene();
    foe.x=foe.range+margin; w._buildings=[foe];
    const enemy={id:500,type:'hero',x:1,y:0,hp:50,maxHp:100,radius:.58};
    h._harassUntil=w.time+1; h._harass=true; h.attackTimer=0;
    w._laneAnchor=()=>({x:h.x,y:h.y});
    const calls=[]; w._aiSkills=(...args)=>calls.push(args);
    w._playLane(h,state,'lane',view({foes:[enemy]}),profile,'normal');
    assert.equal(calls.length,Number(skill));
    if(skill) assert.equal(calls[0][1],enemy);
    assert.equal(h.targetId,basic?enemy.id:null); assert.equal(h._attackOrder,basic);
  });
}

// assign @1827600: no-threat expiry cleanup only applies to living heroes.
test('GAP-466: dead hero retains hold through a no-threat tick and resumes on revival', () => {
  const { w,h } = scene();
  const ally=w.entities.find(e=>e.team===h.team && e.type==='hero' && e!==h);
  for(const e of w.entities) if(e.type==='hero'&&e.team==='red') e.visibleTo.blue=false;
  Object.assign(h,{alive:false,_defendUntil:106,_defendLane:'mid'});
  Object.assign(ally,{_defendUntil:106,_defendLane:'mid'});
  w._teamTick();
  assert.equal(w._teams.blue.lanes.mid.threat,0);
  assert.equal(h._defendUntil,106); assert.equal(ally._defendUntil,0);
  const own=w._teams.blue.lanes.mid.own;
  w._spawnMinion({x:own.x,y:own.y,team:'red',lane:'mid',variant:'melee'});
  const minion=w.entities.at(-1); minion.visibleTo.blue=true;
  h.alive=true; w.time++;
  w._teamTick(); assert.equal(w._teams.blue.lanes.mid.threat,.35);
  assert.equal(h._defendUntil,106); assert.equal(h._task,'defend'); assert.equal(h._taskLane,'mid');
  minion.alive=false; w.time++;
  w._teamTick(); assert.equal(h._defendUntil,0);
});
