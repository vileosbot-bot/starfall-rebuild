import test from 'node:test';
import assert from 'node:assert/strict';
import { World, HEROES } from '../dist/sim.js';

const near = (a, b, eps = 1e-8) => assert.ok(Math.abs(a-b) <= eps, `${a} != ${b}`);
const scene = (options = {}) => new World({ noBots: true, noSpawns: true, autoBuy: false, heroId: 'marksman', seed: 7, ...options });
const advance = (w, ticks) => { for (let i=0; i<ticks; i++) w.step(.05); };

test('GAP-476: minion death FX supplies the full 1.5s independently of corpse removal', () => {
  const w = scene();
  w._spawnMinion({ team: 'red', lane: 'mid', variant: 'melee', x: 0, y: 0 });
  const m = w.entities.at(-1);
  w._kill(m, w.player);
  const death = w.effects.find(e => e.kind === 'death');
  assert.equal(death.maxLife, 1.5);
  assert.equal(death.life, 1.5);
  advance(w, 13);
  assert.equal(w.getEntity(m.id), undefined, 'unchanged corpse cleanup; independent FX survives');
  assert.ok(w.effects.includes(death));
  advance(w, 16);
  assert.ok(w.effects.includes(death));
  near(death.life, .05);
  advance(w, 1);
  assert.ok(!w.effects.includes(death) || death.life <= 1e-8);
  const foe = w.entities.find(e => e.type === 'hero' && e.team === 'red');
  w._kill(foe, w.player);
  assert.equal(w.effects.filter(e => e.kind === 'death').at(-1).maxLife, 1);
});

function combat(type) {
  const w = scene(); w.time = 20; w._buildings = [];
  const source = w._unit(type, type === 'monster' ? 'neutral' : 'blue', 0, 0, type);
  Object.assign(source, { variant: type === 'monster' ? 'mossback' : 'melee', lane: 'mid', range: 3, speed: 4,
    _think: 1, _home: { x: 0, y: 0 }, _campHome: { x: 0, y: 0 }, _aggroAt: w.time, _specialAt: -1 });
  const target = w._unit('minion', 'red', 1, 0, 'target');
  target.variant = 'melee'; source.targetId = target.id;
  source.attackTimer = 1; source.facing = 0;
  w.entities = [source,target]; w._buildGrid();
  const tick = () => type === 'minion' ? w._tickMinion(source, 0) : type === 'monster' ? w._tickMonster(source, 0) : w._tickStructure(source, 0);
  return { w, source, target, tick };
}
for (const [type, gap] of [['minion',477],['monster',478],['tower',482],['core',482]]) {
  test(`GAP-${gap}: ${type} faces its in-range moving target during cooldown and windup`, () => {
    const {w,source:s,target:t,tick} = combat(type);
    t.x = 0; t.y = 1; tick();
    near(s.facing, Math.PI/2); assert.equal(s.attackTimer, 1);
    const key = type === 'minion' ? '_minionWindup' : '_basicWindup';
    assert.equal(s[key], undefined); assert.equal(t.hp, 1);
    s[key] = { at: w.time+.2, targetId: t.id };
    t.x = -1; t.y = 0; tick(); near(s.facing, Math.PI);
    assert.equal(s[key].at, w.time+.2); assert.equal(t.hp, 1);
    s[key] = null; s.attackTimer = 1;
    t.x = 0; t.y = -1; s.stunTimer = 1; tick(); near(s.facing, Math.PI);
    s.stunTimer = 0; s._castingUntil = w.time+1; tick(); near(s.facing, Math.PI);
    s._castingUntil = w.time; s._disarmUntil = w.time+1; tick(); near(s.facing, -Math.PI/2);
    assert.equal(s[key], null); assert.equal(t.hp, 1);
  });
}

test('GAP-479: drake overlap and near-overlap keep current direction; ordinary aim follows target', () => {
  for (const [dx,dy,expected] of [[0,0,1.2],[0,1e-4,1.2],[0,.001,Math.PI/2]]) {
    const {w,source:d,target:t,tick} = combat('monster');
    Object.assign(d,{ variant: 'abyss_drake', facing: 1.2, _specialAt: w.time });
    Object.assign(t,{x:dx,y:dy}); tick();
    near(d.facing,expected); near(d._breathFacing,expected);
    const jobs = w._pending.filter(j=>j.kind==='breath'); assert.equal(jobs.length,4);
    for(const j of jobs) near(j.facing,expected);
    near(w.effects.find(f=>f.cone).facing,expected);
    t.x = 1; t.y = 0; w.time += .1; tick(); near(d.facing,expected);
  }
});

test('GAP-480: raw request is retained, marker tracks adopted path endpoint and stop clears it', () => {
  const w = scene(), h = w.player;
  w._buildings=[]; Object.assign(h,{ x:50,y:0 });
  assert.equal(w.command({type:'move',x:100,y:0}).ok,true);
  assert.deepEqual(h._requestedGoal,{x:100,y:0});
  assert.deepEqual(h.moveTarget,{x:56.6,y:0});
  assert.deepEqual(h._path.at(-1),{x:56.5,y:0});
  let marker=w.effects.at(-1); assert.deepEqual({x:marker.x,y:marker.y},h._path.at(-1));
  w.time+=2.1; w._move(h,.01); assert.deepEqual(h._requestedGoal,{x:100,y:0});
  assert.equal(w.command({type:'move',x:52,y:0}).ok,true);
  marker=w.effects.at(-1); assert.deepEqual({x:marker.x,y:marker.y},{x:52,y:0});
  assert.equal(w.command({type:'stop'}).ok,true); assert.equal(h._requestedGoal,null);
});

test('GAP-480: impossible A* retains GAP-262 legacy fallback but marker is not the raw click', () => {
  const w=scene(), h=w.player;
  Object.assign(h,{x:0,y:0});
  w.entities.find(e=>e.type==='core'&&e.team==='blue').radius=200;
  assert.equal(w.command({type:'move',x:100,y:-100}).ok,true);
  assert.deepEqual(h._requestedGoal,{x:100,y:-100});
  assert.deepEqual(h.moveTarget,{x:56.6,y:-56.6}); assert.deepEqual(h._path,[h.moveTarget]);
  const marker=w.effects.at(-1); assert.deepEqual({x:marker.x,y:marker.y},h.moveTarget);
});

test('GAP-481: independent haste sources add, expire independently, refresh and survive a save', () => {
  const w=scene(), h=w.player;
  const ally=w.entities.find(e=>e.type==='hero'&&e.team===h.team&&e!==h);
  w._applyHaste(h,ally,'test_a',.3,.5);
  h._roll={haste:.2,hasteDur:2,critWindow:4}; w._finishRoll(h,'arrived');
  near(h.hasteAmount,.5); assert.equal(h.hasteTimer,2); near(w._moveSpeed(h),h.speed*1.5);
  w._applyHaste(h,ally,'test_a',.3,.5); assert.equal(h._hastes.length,2); near(h.hasteAmount,.5);
  const loaded=World.deserialize(w.serialize()); near(loaded._moveSpeed(loaded.player),h.speed*1.5);
  w._timers(h,.5); near(h.hasteAmount,.2); near(h.hasteTimer,1.5); near(w._moveSpeed(h),h.speed*1.2);
  w._timers(h,1.5); assert.equal(h.hasteAmount,0); assert.equal(h.hasteTimer,0); near(w._moveSpeed(h),h.speed);
  h.hasteTimer=1; h.hasteAmount=.1; near(w._moveSpeed(h),h.speed*1.1);
  w._timers(h,.25); near(h.hasteTimer,.75); near(h.hasteAmount,.1);
  w._kill(h,w.entities.find(e=>e.type==='hero'&&e.team==='red'));
  assert.deepEqual(h._hastes,[]); assert.equal(h.hasteTimer,0); assert.equal(h.hasteAmount,0);
  assert.equal(HEROES.find(e=>e.id==='fighter').stats.speed,6.3);
});

test('GAP-511: recalling bot still senses and observes, while decision/action stage stays locked', () => {
  const w=scene({noBots:false,demo:true}), h=w.player;
  w.time=20; h._think=0; h.recallTimer=2;
  const foe=w.entities.find(e=>e.type==='hero'&&e.team==='red');
  Object.assign(h,{x:0,y:0}); Object.assign(foe,{x:2,y:0});
  foe.visibleTo.blue=true;
  w.entities=[h,foe]; foe._think=100; w._buildings=[]; w._buildGrid();
  w._dodgeArea=()=>assert.fail('recall reached decision/action stage');
  w._runBots(.05);
  assert.equal(h._senseAt,w.time); assert.equal(h._seen.get(foe.id).lastSeenAt,w.time);
  assert.equal(w._teams.blue.sight.get(foe.id).time,w.time); assert.equal(h.recallTimer,2);
  assert.equal(h.targetId,null); assert.equal(h._attackOrder,false);
  w.time+=.2; w._runBots(.2); assert.equal(h._seen.get(foe.id).lastSeenAt,w.time);
});

test('GAP-512: actual respawn resets bot countdown, next scheduler tick thinks', () => {
  const w=scene({noBots:false}), h=w.entities.find(e=>e.type==='hero'&&e.team==='red');
  w.time=20; w._kill(h,w.player); h.respawnTimer=.05; h._think=.15;
  const calls=[]; w._thinkHero=e=>calls.push(e.id);
  for(const e of w.entities) if(e!==h&&e.type==='hero') e._think=100;
  w._runBots(.05); assert.equal(calls.includes(h.id),false);
  w._tickHero(h,.05); assert.equal(h.alive,true); assert.equal(h._think,0);
  w.time+=.05; w._runBots(.05); assert.deepEqual(calls,[h.id]);
});

test('GAP-513: first bot think is no earlier than .5s with per-team .04s staggering', () => {
  const w=scene({noBots:false,demo:true}); const heroes=w.entities.filter(e=>e.type==='hero');
  const expected=new Map();
  for(const team of ['blue','red']) heroes.filter(h=>h.team===team).forEach((h,i)=>{
    near(h._think,.5+i*.04); expected.set(h.id,.5+i*.04);
  });
  const first=new Map(); w._thinkHero=h=>{if(!first.has(h.id))first.set(h.id,w.time);};
  for(let i=1;i<=70;i++){w.time=i*.01; w._runBots(.01);}
  for(const h of heroes) near(first.get(h.id),expected.get(h.id));
});

for(const [difficulty,team,interval] of [['easy','blue',.4],['easy','red',.3],['normal','red',.16],['hard','blue',.1]]) {
  test(`GAP-514: ${difficulty}/${team} reschedules from actual tick for 60s`,()=>{
    const w=scene({noBots:false,demo:true,difficulty});
    const h=w.entities.find(e=>e.type==='hero'&&e.team===team);
    w.entities=[h]; h._think=.5; const actual=[];
    w._thinkHero=()=>actual.push(w.time);
    const dt=1/30,expected=[]; let due=.5;
    for(let i=1;i<=1800;i++){
      w.time=i*dt; w._runBots(dt);
      if(w.time+1e-8>=due){expected.push(w.time);due=w.time+interval;}
    }
    assert.deepEqual(actual,expected);
    assert.ok(actual.length>100); near(actual[0],.5);
    for(let i=1;i<actual.length;i++)assert.ok(actual[i]-actual[i-1]>=interval-1e-8);
  });
}

test('GAP-516: focus scores and combat threshold remain active until team refresh',()=>{
  const w=scene(), h=w.player;
  w.time=10; Object.assign(h,{x:0,y:0,_focusMood:true});
  const foes=w.entities.filter(e=>e.type==='hero'&&e.team==='red'&&e.heroId!=='mage'&&e.heroId!=='marksman');
  const [a,b]=foes; Object.assign(a,{x:10,y:0}); Object.assign(b,{x:9.5,y:0});
  const brain=w._teams.blue; brain.focusId=a.id; brain.focusUntil=10.1;
  w._covering=()=>null; w._killDamageEstimate=()=>0; w._killWindow=()=>1e6; w._engageDist=()=>14;
  const profile={aggression:1};
  const sense={foes:[a,b],friends:[],adv:1.1};
  assert.equal(w._pickCombatTarget(h,sense,profile),a);
  w._teamTick(); w.time=10.2;
  assert.equal(w._pickCombatTarget(h,sense,profile),a);
  assert.equal(w._combat(h,{...sense,foes:[a]},profile),a);
  w.time=w._teamAt; w._teamTick(); assert.equal(brain.focusId,null);
  assert.equal(w._pickCombatTarget(h,sense,profile),b);
  assert.equal(w._combat(h,{...sense,foes:[a]},profile),undefined);
});
