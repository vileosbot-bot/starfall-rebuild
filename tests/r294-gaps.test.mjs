import test from 'node:test';
import assert from 'node:assert/strict';
import { World, HEROES, MAP } from '../dist/sim.js';

const near = (a, b) => assert.ok(Math.abs(a-b) < 1e-8, `${a} != ${b}`);
function scene(heroId = 'mage', enemyId = 'fighter') {
  const w = new World({ heroId, noBots: true, noSpawns: true, autoBuy: false });
  const h = w.player, e = w.entities.find(u => u.type === 'hero' && u.team === 'red' && u.heroId === enemyId);
  Object.assign(h, { x: 0, y: 0, skillLevels: [1,1,1], manaRegen: 0, hpRegen: 0, _buyTimer: 100, facing: 0 });
  Object.assign(e, { x: 4, y: 0, skillLevels: [1,1,1], manaRegen: 0, hpRegen: 0, _buyTimer: 100, facing: 0 });
  e.visibleTo.blue = true;
  h.visibleTo.red = true;
  w.entities = [h,e]; w._buildings = []; w._buildGrid();
  return { w, h, e };
}

test('GAP-420: a successful pull invalidates the old order and does not resume the interrupted dash', () => {
  const {w,h,e} = scene();
  assert.ok(w._cast(e,1,10,0).ok);
  const dash = e._dash;
  const goal = { x: 10, y: 0 };
  Object.assign(e, { moveTarget: goal, _path: [goal], _pathIndex: 0, moving: true });
  w._circleDamage(h,{x:2,y:0},3,0,'magic',{pull:1.6});
  near(e.x,2.4); near(e.y,0);
  assert.equal(e._dash,null);
  assert.equal(dash.castFx.endReason,'interrupted');
  assert.equal(e.moveTarget,null); assert.deepEqual(e._path,[]);
  assert.equal(e._pathIndex,0); assert.equal(e.moving,false);
  w._move(e,.05); near(e.x,2.4);
});

test('GAP-420: rejected pull does not clear a valid pre-existing path', () => {
  const {w,h,e} = scene();
  const goal = {x:10,y:0}; Object.assign(e,{moveTarget:goal,_path:[goal],_pathIndex:0});
  e._unstoppableUntil = w.time+1;
  w._circleDamage(h,{x:2,y:0},3,0,'magic',{pull:1.6});
  near(e.x,4); assert.equal(e.moveTarget,goal); assert.deepEqual(e._path,[goal]);
});

test('GAP-421: A* smooths past 12 nodes on real terrain, stopping before an obstructed segment', () => {
  const {w,h} = scene();
  Object.assign(h,{x:-52,y:-45});
  w._setGoal(h,-30,-10,true);
  assert.deepEqual(h._path,[{x:-37.5,y:-31.5},{x:-29.5,y:-23},{x:-30,y:-10}]);
  assert.ok(Math.hypot(h._path[0].x-h.x,h._path[0].y-h.y)>12*.5*Math.SQRT2);
  for(let i=0;i<220 && h.moveTarget;i++) w._move(h,.05);
  near(h.x,-30); near(h.y,-10); assert.equal(h.moveTarget,null);
});

test('GAP-422 already aligned: sub-.08 overrun cannot advance past a waypoint', () => {
  const {w,h} = scene('fighter');
  assert.equal(HEROES.find(e=>e.id==='fighter').stats.speed,6.3);
  const budget = w._moveSpeed(h)*.05;
  const p = {x:budget+.04,y:0}, q={x:2,y:0};
  Object.assign(h,{moveTarget:q,_path:[p,q],_pathIndex:0});
  w._move(h,.05);
  near(h.x,budget); assert.equal(h._pathIndex,0);
  w._move(h,.05);
  near(h.x,2*budget); assert.equal(h._pathIndex,1);
});

test('GAP-424 already aligned: tower team rewards and player text originate at tower', () => {
  const w = new World({heroId:'mage',noBots:true,noSpawns:true,autoBuy:false});
  const h=w.player, tower=w.entities.find(e=>e.type==='tower'&&e.team==='red'&&e.tier===1);
  const before=h.gold; w._kill(tower,h);
  const events=w.events.filter(e=>e.type==='gold'&&e.reason==='tower');
  assert.equal(events.length,5); assert.equal(h.gold-before,220);
  for(const event of events) assert.deepEqual([event.x,event.y],[tower.x,tower.y]);
  const fx=w.effects.find(e=>e.kind==='text'&&e.targetId===h.id&&e.dtype==='gold');
  assert.deepEqual([fx.x,fx.y],[tower.x,tower.y]); assert.notDeepEqual([h.x,h.y],[tower.x,tower.y]);
});

function supportScene() {
  const w=new World({heroId:'fighter',noBots:true,noSpawns:true,autoBuy:false});
  const h=w.player, allies=w.entities.filter(e=>e.type==='hero'&&e.team==='blue'&&e!==h);
  const enemy=w.entities.find(e=>e.type==='hero'&&e.team==='red');
  const [locked,other]=allies;
  w.time=20;
  Object.assign(h,{x:0,y:0,_assistId:locked.id,_assistUntil:22,_assistAt:0,_task:'lane'});
  Object.assign(locked,{x:6.99,y:0,_lastSupportCombat:19});
  Object.assign(other,{x:0,y:13,_lastSupportCombat:19});
  Object.assign(enemy,{x:0,y:14});
  w.entities=[h,locked,other,enemy]; w._buildings=[];w._buildGrid();
  w._covering=()=>false;
  return {w,h,locked,other,enemy,sense:{visibleFoes:[enemy],advantageAt:()=>2},brain:{phase:'lane'},profile:{teamwork:1}};
}

test('GAP-467: arrival releases assist lock and starts six-second ban even without enemy near locked ally', () => {
  const {w,h,locked,sense,brain,profile}=supportScene();
  assert.ok(Math.hypot(locked.x-sense.visibleFoes[0].x,locked.y-sense.visibleFoes[0].y)>11);
  assert.equal(w._supportFight(h,sense,brain,profile),false);
  assert.equal(h._assistId,null); assert.equal(h._assistAt,26); assert.equal(h.moveTarget,null);
});

test('GAP-467: exact distance seven and out-of-combat do not trigger arrival ban', () => {
  for(const mode of ['boundary','not-in-combat']) {
    const {w,h,locked,sense,brain,profile}=supportScene();
    if(mode==='boundary') locked.x=7;
    else locked._lastSupportCombat=15;
    sense.visibleFoes=[];w._buildGrid();
    assert.equal(w._supportFight(h,sense,brain,profile),false);
    assert.equal(h._assistId,locked.id);assert.equal(h._assistAt,0);
  }
});

test('GAP-469: blink within a frame and direct blink zero small fake velocity immediately', () => {
  const {w,h,e}=scene();
  Object.assign(h,{_vx:4,_vy:3});
  w._blink(h,.2,0,5,null,{x:.2,y:0});
  near(h._vx,0);near(h._vy,0);
  w._runBots=()=>w._blink(h,.4,0,5,null,{x:.4,y:0});
  w.step(.05);near(h.x,.4);near(h._vx,0);near(h._vy,0);
  assert.deepEqual(w._predict(e,h,.5,0,'normal'),{x:h.x,y:h.y});
  w._runBots=()=>{}; w.input={x:1,y:0};w.step(.05);
  near(h._vx,w._moveSpeed(h));near(h._vy,0);
});

test('GAP-469: small recall and respawn displacement do not enter prediction', () => {
  for(const mode of ['recall','respawn']) {
    const {w,h}=scene();
    const base=mode==='recall'?MAP.fountains[h.team]:{x:2,y:0};
    Object.assign(h,{x:base.x+.2,y:base.y,_vx:4,_vy:0});
    if(mode==='recall') h.recallTimer=.02;
    else Object.assign(h,{spawn:base,alive:false,hp:0,respawnTimer:.02});
    w.step(.05);
    near(h.x,base.x);near(h.y,base.y);near(h._vx,0);near(h._vy,0);
  }
});

test('GAP-469: continuous roll displacement still produces real velocity', () => {
  const {w,h,e}=scene('marksman'); e.x=20;w._buildGrid();
  assert.ok(w._cast(h,1,5,0).ok);w.step(.05);
  near(h.x,26*.05);near(h._vx,26);near(h._vy,0);
  assert.deepEqual(w._predict(e,h,.3,0,'normal'),{x:h.x,y:h.y});
});

test('GAP-470: internal multi-kill count caps at five and resets after ten seconds', () => {
  const {w,h,e}=scene('tank','mage');
  for(let i=1;i<=7;i++) {
    w.time=i; Object.assign(e,{alive:true,hp:e.maxHp});w._buildGrid();w._kill(e,h);
    assert.equal(h._multiKill,Math.min(i,5));assert.equal(h.kills,i);
  }
  assert.equal(w.events.filter(e=>e.type==='announce'&&e.key==='penta_kill').length,3);
  w.time+=10.01;Object.assign(e,{alive:true,hp:e.maxHp});w._buildGrid();w._kill(e,h);
  assert.equal(h._multiKill,1);
});

test('GAP-472: mobility command validates unlock, cooldown and mana before missing direction target', () => {
  const {w,h,e}=scene('assassin');e.x=-4;w._buildGrid();w.input={x:1,y:0};
  const cmd={type:'cast',slot:2,x:8,y:0};
  h.skillLevels[2]=0; h.cooldowns[2]=2;h.mp=0;
  assert.deepEqual(w.command(cmd),{ok:false,message:'大招在 4 级解锁'});
  h.skillLevels[2]=1;
  assert.deepEqual(w.command(cmd),{ok:false,message:'技能还有 2 秒'});
  h.cooldowns[2]=0;
  assert.deepEqual(w.command(cmd),{ok:false,message:'法力不足'});
  h.mp=h.maxMp;
  assert.deepEqual(w.command(cmd),{ok:false,message:'移动方向上没有敌方英雄'});
  assert.equal(h.mp,h.maxMp); assert.equal(h.cooldowns[2],0);assert.ok(!h._pendingCast);
  e.x=4;w._buildGrid();assert.equal(w.command(cmd).ok,true);assert.ok(h.cooldowns[2]>0);
});

function rolling(){const s=scene('marksman');s.e.x=20;s.w._buildGrid();assert.ok(s.w._cast(s.h,1,5,0).ok);return s;}

test('GAP-473: roll skills have one authoritative .6s queue and execute only at arrival', () => {
  const {w,h}=rolling();const mp=h.mp;
  assert.deepEqual(w._cast(h,0,10,0),{ok:true,queued:true});
  assert.equal(h._roll.next,h._pendingCast);assert.equal(h._pendingCast.until,w.time+.6);
  assert.equal(h.mp,mp);assert.equal(h.cooldowns[0],0);
  for(let i=0;i<3;i++)w.step(.05);
  assert.ok(h._roll);assert.equal(h.cooldowns[0],0);
  w.step(.05);assert.equal(h._roll,null);assert.equal(h._pendingCast,null);
  assert.ok(h.cooldowns[0]>0);near(h.mp,mp-50);
});

test('GAP-473: expired or invalid roll skill is discarded without spending mana', () => {
  for(const mode of ['expired','mana','cooldown','locked','stun','stop']) {
    const {w,h}=rolling();const mp=h.mp;
    assert.ok(w._cast(h,0,10,0).queued);
    if(mode==='expired') {h._roll.speed=2;}
    if(mode==='mana') h.mp=0;
    if(mode==='cooldown')h.cooldowns[0]=5;
    if(mode==='locked')h.skillLevels[0]=0;
    if(mode==='stun')h.stunTimer=.01;
    if(mode==='stop')assert.ok(w.command({type:'stop'}).ok);
    if(mode==='expired') {for(let i=0;i<13;i++)w.step(.05);assert.ok(h._roll);assert.equal(h._roll.next,undefined);assert.equal(h._pendingCast,null);}
    for(let i=0;i<65&&h._roll;i++)w.step(.05);
    assert.equal(h._roll,null);assert.equal(h._pendingCast,null);
    if(mode==='cooldown')assert.ok(h.cooldowns[0]>0&&h.cooldowns[0]<5);else assert.equal(h.cooldowns[0],0);
    near(h.mp,mode==='mana'?0:mp);
  }
});

test('GAP-473: latest summoner replaces roll skill; later skill replaces summoner', () => {
  for(const last of ['flash','cast']) {
    const {w,h}=rolling();assert.ok(w._cast(h,0,10,0).queued);assert.ok(w._flash(h,0,-5).queued);
    assert.equal(h._roll.next,undefined);assert.equal(h._pendingCast.type,'flash');
    if(last==='cast'){assert.ok(w._cast(h,0,10,0).queued);assert.equal(h._roll.next,h._pendingCast);}
    for(let i=0;i<4;i++)w.step(.05);
    assert.equal(h._pendingCast,null);assert.equal(h._roll,null);
    if(last==='flash'){assert.equal(h.flashCooldown,110);assert.equal(h.cooldowns[0],0);near(h.x,5);near(h.y,-5);}
    else {assert.equal(h.flashCooldown,0);assert.ok(h.cooldowns[0]>0);}
  }
});

test('GAP-475: self cast preserves facing and cast VFX, directed cast still turns', () => {
  for(const [hero,slot] of [['tank',1],['fighter',2]]) {
    const {w,h}=scene(hero);h.facing=.71;
    assert.ok(w._cast(h,slot,-5,0).ok);near(h.facing,.71);
    near(w.effects.find(e=>e.kind==='cast'&&e.unitId===h.id).facing,.71);
  }
  const {w,h}=scene('fighter');h.facing=.71;
  assert.ok(w._cast(h,0,0,5).ok);near(h.facing,Math.PI/2);
});
