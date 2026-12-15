import assert from 'node:assert/strict';
import test from 'node:test';
import { World, MAP, HEROES } from '../dist/sim.js';

const dist = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
const close = (a,b) => assert.ok(Math.abs(a-b)<1e-9, `${a} != ${b}`);
function scene() {
  const w = new World({ noBots: true, noSpawns: true, autoBuy: false, seed: 17 });
  const h = w.entities.find(e => e.type==='hero' && e.team==='blue' && !e.isPlayer);
  Object.assign(h, { x: 0, y: 0 });
  return { w,h };
}

test('GAP-518: first actual think owns each team clock; no global step refresh', () => {
  const { w,h:blue } = scene();
  const red = w.entities.find(e => e.type==='hero' && e.team==='red');
  const blue2 = w.entities.find(e => e.type==='hero' && e.team==='blue' && !e.isPlayer && e!==blue);
  w.options.noBots = false;
  for (const h of w.entities.filter(e=>e.type==='hero')) h._think=100;
  const calls=[];
  w._thinkHero = h => calls.push([h.team,w._teams[h.team].lastUpdate]);
  w.step(.05);
  assert.equal(w._teams.blue.lastUpdate,undefined);
  assert.equal(w._teams.red.lastUpdate,undefined);
  blue._think=0; blue2._think=0;
  w.step(.05);
  assert.deepEqual(calls,[['blue',w.time],['blue',w.time]]);
  const firstBlue=w.time;
  close(w._teams.blue.nextUpdate,firstBlue+.8);
  assert.equal(w._teams.red.lastUpdate,undefined);
  red._think=0;
  w.step(.05);
  const firstRed=w.time;
  assert.equal(w._teams.red.lastUpdate,firstRed);
  assert.equal(w._teams.blue.lastUpdate,firstBlue);
  close(w._teams.red.nextUpdate,firstRed+.8);
  for (const h of [blue,blue2,red]) h._think=100;
  w.time=firstBlue+.8; w._runBots(.01);
  assert.equal(w._teams.blue.lastUpdate,firstBlue,'expiry without a think never refreshes');
  w.time=firstRed+.8-.001; red._think=0; w._runBots(.01);
  assert.equal(w._teams.red.lastUpdate,firstRed,'red is not due');
  blue._think=0; w._runBots(.01);
  assert.equal(w._teams.blue.lastUpdate,w.time);
  assert.equal(w._teams.red.lastUpdate,firstRed);
  close(w._teams.blue.nextUpdate,w.time+.8);
  w.time=firstRed+.8; red._think=0; w._runBots(.01);
  assert.equal(w._teams.red.lastUpdate,w.time);
  close(w._teams.red.nextUpdate,w.time+.8);
  assert.notEqual(w._teams.blue.nextUpdate,w._teams.red.nextUpdate);
  // Explicit manual refresh remains unconditional, including on noBots worlds.
  w.options.noBots=true; w.time+=.01; w._teamTick();
  assert.equal(w._teams.blue.lastUpdate,w.time);
  assert.equal(w._teams.red.lastUpdate,w.time);
  assert.equal(w._teamAt,w.time+.8);
});

test('GAP-518: focus expires on its own team refresh and dead/noBots never schedule',()=>{
  const {w,h}=scene();
  const red=w.entities.find(e=>e.type==='hero'&&e.team==='red');
  w.time=10; w._teamTick();
  for(const side of ['blue','red']) Object.assign(w._teams[side],{focusId:123,focusUntil:10.1});
  for(const hero of w.entities.filter(e=>e.type==='hero')) hero._think=100;
  w._thinkHero=()=>{};
  w.time=11; h._think=red._think=0; w._runBots(.05);
  assert.equal(w._teams.blue.focusId,123);
  w.options.noBots=false; red.alive=false; w._runBots(.05);
  assert.equal(w._teams.blue.focusId,null);
  assert.equal(w._teams.red.focusId,123);
  red.alive=true; w._runBots(.05);
  assert.equal(w._teams.red.focusId,null);
});

test('GAP-519: cache trip, strict 5/3/4 thresholds and waypoint advancement at <1.8',()=>{
  const {w,h}=scene(); w.time=10;
  let plans=0;
  w._safePath=(_,p)=>{ plans++; return [{x:2,y:0},{x:10,y:0},{...p}]; };
  const orders=[]; w._setGoal=(_,x,y)=>orders.push({x,y});
  w._travel(h,20,0);
  assert.deepEqual(h._trip,{x:20,y:0}); assert.equal(h._routeAt,10); assert.equal(h._routeIdx,0);
  assert.deepEqual(orders.at(-1),{x:2,y:0});
  h.x=.2; w._travel(h,25,0);
  assert.equal(plans,1); assert.equal(h._routeIdx,0); // exactly 5 and 1.8
  h.x=.201; w.time=14; w._travel(h,25,0);
  assert.equal(plans,1); assert.equal(h._routeIdx,1);
  assert.deepEqual(orders.at(-1),{x:10,y:0});
  h.x=8.3; w._travel(h,25,0);
  assert.equal(h._routeIdx,2); assert.deepEqual(orders.at(-1),{x:20,y:0});
  w.time=14.001; w._travel(h,25,0);
  assert.equal(plans,2); assert.deepEqual(h._trip,{x:25,y:0}); close(h._routeAt,14.001);
  h.x=22; w._travel(h,25,0); assert.equal(plans,2); // exactly 3
  h.x=22.001; w._travel(h,25,0); assert.equal(plans,3);
  h.x=0; w._travel(h,30.001,0); assert.equal(plans,4);
  assert.deepEqual(h._trip,{x:30.001,y:0});
});

test('GAP-519: assist uses 2.5, null/empty routes retry and diving uses direct trip',()=>{
  const {w,h}=scene(); let plans=0; let result=null;
  w._safePath=(_,p)=>{plans++;return result===true?[{...p}]:result;};
  // Actual movement, not a fake act.moveTo, verifies fallback and human isolation.
  w._buildings=[]; w.time=1;
  w._travel(h,12,0); assert.equal(plans,1); assert.equal(h._route,null);
  assert.deepEqual(h.moveTarget,{x:12,y:0});
  result=[]; w._travel(h,12,0); assert.equal(plans,2);
  result=true; w._travel(h,12,0); assert.equal(plans,3);
  w._travel(h,14.5,0,2.5); assert.equal(plans,3);
  w._travel(h,14.501,0,2.5); assert.equal(plans,4);
  w._travel(h,25,0,5,true); assert.equal(plans,4); assert.equal(h._route,null);
  assert.deepEqual(h.moveTarget,{x:25,y:0});
  w._travel(w.player,4,0); assert.equal(plans,4); assert.equal(w.player._trip,undefined);
  assert.deepEqual(w.player.moveTarget,{x:4,y:0});
  const minion=w._unit('minion','blue',0,0,'test');
  w._travel(minion,2,0); assert.equal(plans,4); assert.equal(minion._trip,undefined);
});

const segmentGap=(p,a,b)=>{
  const dx=b.x-a.x,dy=b.y-a.y,den=dx*dx+dy*dy;
  const t=den?Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/den)):0;
  return dist(p,{x:a.x+t*dx,y:a.y+t*dy});
};
function assertClearRoute(start, route, zone, r) {
  let a=start;
  for(const b of route) {
    assert.ok(segmentGap(zone,a,b)>=r-1e-9, JSON.stringify({a,b,zone,r}));
    a=b;
  }
}
test('GAP-519: safePath detours attack coverage, caps radius at endpoints and never stamps common grid',()=>{
  const {w,h}=scene(); Object.assign(h,{x:-8,y:8});
  const tower={type:'tower',team:'red',alive:true,x:0,y:3,radius:1,range:4};
  w._buildings=[tower];
  const finish={x:8,y:-8}, baseGrid=w._buildingGrid(h.radius), snapshot=baseGrid.slice();
  const route=w._safePath(h,finish);
  assert.ok(route.length>1);
  assert.deepEqual(route.at(-1),finish);
  assertClearRoute(h,route,tower,5);
  assert.deepEqual(baseGrid,snapshot); assert.equal(w._buildingGrid(h.radius),baseGrid);
  // On the ordinary movement layer tactical zones do not exist.
  w._setGoal(h,finish.x,finish.y,true);
  assert.deepEqual(h._path,[finish]); assert.equal(h._trip,undefined);
  tower.team='blue';
  assert.deepEqual(w._safePath(h,finish),[finish]);
  tower.team='red'; tower.alive=false;
  assert.deepEqual(w._safePath(h,finish),[finish]);
  w._buildings=[];
  Object.assign(h,{x:49,y:-56}); const goal={x:56,y:-49}, fountain=MAP.fountains.red;
  const r=Math.min(MAP.fountainRadius+1,dist(h,fountain)-.4,dist(goal,fountain)-.4);
  const fountainRoute=w._safePath(h,goal);
  assert.ok(fountainRoute.length>1); assert.deepEqual(fountainRoute.at(-1),goal);
  assertClearRoute(h,fountainRoute,fountain,r);
});

test('GAP-519: support travel call selects the assist threshold; combat movement stays ordinary',()=>{
  const {w,h}=scene();
  const ally=w.player, foe=w.entities.find(e=>e.type==='hero'&&e.team==='red');
  Object.assign(ally,{x:8,y:0,_lastSupportCombat:99});
  Object.assign(foe,{x:9,y:0});
  w.time=100; h._task='lane'; h._assistAt=0; w._buildGrid();
  const calls=[]; w._travel=(...args)=>calls.push(args);
  w._covering=()=>null;
  assert.equal(w._supportFight(h,{visibleFoes:[foe],advantageAt:()=>2},{phase:'lane'},{}),true);
  assert.deepEqual(calls,[[h,8,0,2.5]]);
  assert.equal(h._assistId,ally.id);
  const src=World.prototype._thinkHero.toString();
  assert.ok(src.includes('this._setGoal(h,safe.x,safe.y)'));
  assert.ok(src.includes('this._setGoal(h,target.x,target.y)'));
});

const n=233, at=(x,y)=>(y+58)*2*n+(x+58)*2;
test('GAP-530: disconnected target picks the octile-nearest expanded endpoint, not Euclidean',()=>{
  const {w,h}=scene(), grid=new Uint8Array(n*n);
  const set=(x,y)=>{grid[at(x,y)]=1;};
  for(let y=2;y<=8;y+=.5)set(8,y);
  for(let x=5;x<=8;x+=.5)set(x,2);
  for(let x=0;x<=8;x+=.5)set(x,8);
  for(let y=5.5;y<=8;y+=.5)set(0,y);
  set(0,0);
  Object.assign(h,{x:8,y:8});
  w._buildings=[{type:'tower',team:'red',alive:true,x:4,y:4,radius:.5,range:1}];
  w._buildingGrid=()=>grid;
  w._setGoal(h,0,0,true);
  assert.equal(h._navIncomplete,true);
  assert.deepEqual(h._path.at(-1),{x:0,y:5.5}); // Euclidean would choose (5,2)
  assert.ok(Math.hypot(5,2)<5.5);
  assert.ok(5+(Math.SQRT2-1)*2>5.5);
});
test('GAP-530: seeded obstacle grid selects the 1.12-weighted octile route',()=>{
  const {w}=scene(),h=w.player, grid=new Uint8Array(n*n);
  let rng=3;
  const random=()=>((rng=(Math.imul(rng,1664525)+1013904223)>>>0)/2**32);
  for(let y=-7;y<=7;y+=.5)for(let x=-7;x<=7;x+=.5) {
    if(random()>.15&&Math.hypot(x,y)>2.8)grid[at(x,y)]=1;
  }
  grid[at(-5,5)]=grid[at(5,-5)]=1;
  Object.assign(h,{x:-5,y:5});
  const obstacle={type:'tower',team:'red',alive:true,x:0,y:0,radius:2,range:1};
  w._buildings=[obstacle]; w._buildingGrid=()=>grid;
  w._setGoal(h,5,-5,true);
  assert.equal(h._navIncomplete,false);
  assert.deepEqual(h._path,[{x:-1.5,y:-4},{x:5,y:-5}]); // weight 1 picks (-1.5,-3.5)
  assertClearRoute(h,h._path,obstacle,obstacle.radius+Math.min(h.radius,.8));
  assert.equal(HEROES.find(e=>e.id==='fighter').stats.speed,6.3);
});
