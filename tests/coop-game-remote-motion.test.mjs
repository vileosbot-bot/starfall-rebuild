import test from 'node:test';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';

const from=process.env.COOP_REMOTE_MOTION_BASE
  ? pathToFileURL(resolve(process.env.COOP_REMOTE_MOTION_BASE,'dist/coop-game-world.js'))
  : new URL('../dist/coop-game-world.js',import.meta.url);
const {makeHostGame,makeGuestGame}=await import(from);
const {coopDisplayPathClear,coopDisplayEscapeOverlap}=await import(new URL('sim.js',from));
const {makeSnapshotCodecState,prepareSnapshotWire,decodeSnapshotWire}=await import(new URL('coop-game-codec.js',from));
const spec={mode:'pk',guestHero:'fighter',hostHero:'tank',difficulty:'normal'};
const xOf=g=>g.world.getEntity(2)?.x;
const frame=(tick,x,other={})=>({
  tick,time:tick/30,mode:'pk',difficulty:'normal',viewId:1,viewTeam:'red',
  entities:[
    {id:1,type:'hero',team:'red',heroId:'fighter',isPlayer:true,alive:true,x:0,y:8,facing:0,radius:.55},
    {id:2,type:'hero',team:'blue',heroId:'tank',alive:true,x,y:8,facing:0,radius:.55,moving:true,visibleTo:{red:true},...other},
  ],events:[],effects:[],attacks:[],motion:[0,0,6.3,0],
});
const DT=1/60;
test('held snapshots cannot turn ordinary enemy travel into a one-frame flash; it converges without caps on true authority',t=>{
  const g=makeGuestGame(spec);
  const list=[[0,0,0],[6,.45,200],[24,6.45,450],[27,6.45,550],[30,6.45,650]];
  let index=0,last,max=0,arrivalBefore,arrivalAfter;
  const trace=[];
  for(let f=0;f<=140;f++) {
    const ms=f*DT*1000;
    while(index<list.length&&list[index][2]<=ms+1e-8) {
      const [tick,x,at]=list[index++];
      if(tick===24)arrivalBefore=xOf(g);
      assert.ok(g.accept(frame(tick,x),at,3));
      if(tick===24)arrivalAfter=xOf(g);
    }
    g.advance(DT,ms);
    const x=xOf(g);
    if(last!==undefined) max=Math.max(max,Math.abs(x-last));
    trace.push([ms,g.renderedTick,x]);
    last=x;
  }
  t.diagnostic(JSON.stringify({max,arrivalBefore,arrivalAfter,last,trace:trace.filter((_,i)=>i>=23&&i<=45)}));
  assert.ok(Math.abs(6.45-last)<.01,'bounded correction must converge');
  assert.equal(arrivalAfter,arrivalBefore,'no ordinary discontinuity on packet callback');
  assert.ok(max<=.44+1e-8,'no single-frame fake blink: '+max);
  assert.ok(g.telemetry().remoteCorrectionWorldUnits.matchMax<=.12);
});

test('long in-session pause is repaired visually; reconnect can reseed stale display immediately',()=>{
  const g=makeGuestGame(spec);
  g.accept(frame(0,0),0,3);
  g.advance(DT,17);
  g.accept(frame(60,3),1001,3);
  assert.equal(xOf(g),0,'packet pause is not a semantic blink or a new transport epoch');
  g.advance(DT,1018);
  assert.ok(xOf(g)>0&&xOf(g)<.13);
  g.resetPlayback();
  g.accept(frame(63,4),1101,3);
  assert.equal(xOf(g),4,'real reconnect must not replay stale spatial state');
});

test('actual host teleport, alive transition and sight changes are authoritative hard boundaries',()=>{
  const h=makeHostGame(spec),g=makeGuestGame(spec);
  const target=h.world.getEntity(h.hostId);
  const reveal=()=>{target.visibleTo.red=true;target.invisibleTimer=0;};
  const snapshot=(ms)=>{
    reveal();
    const s=h.snapshot();
    assert.equal(s.entities.find(e=>e.id===target.id).hidden,undefined);
    assert.ok(g.accept(s,ms,3));
    return s;
  };
  const blue=()=>g.world.getEntity(target.id);
  const a=snapshot(0);
  h.step();
  h.world._teleport(target,12,-8); // production _blink/_recall/respawn marker
  const b=snapshot(100);
  assert.notEqual(a.entities.find(e=>e.id===target.id)._teleportedAt,b.entities.find(e=>e.id===target.id)._teleportedAt);
  assert.deepEqual([blue().x,blue().y],[12,-8]);
  g.advance(DT,117);
  assert.deepEqual([blue().x,blue().y],[12,-8]);
  h.step();target.visibleTo.red=false;target.x=20;target.y=30;
  assert.ok(g.accept(h.snapshot(),200,3));
  assert.equal(blue().hidden,true);
  assert.deepEqual([blue().x,blue().y],[0,0]);
  h.step();target.x=22;target.y=30;snapshot(300);
  assert.deepEqual([blue().x,blue().y],[22,30]);
  g.advance(DT,317);
  assert.deepEqual([blue().x,blue().y],[22,30],'cannot project pre-fog trajectory');
  h.step();target.alive=false;snapshot(400);
  assert.equal(blue().alive,false);
  h.step();target.alive=true;h.world._teleport(target,-50,49);snapshot(500);
  assert.deepEqual([blue().x,blue().y],[-50,49]);
  g.advance(DT,517);
  assert.deepEqual([blue().x,blue().y],[-50,49]);
  if(!process.env.COOP_REMOTE_MOTION_BASE) {
    assert.equal(g.telemetry().remoteTeleports,1);
    assert.equal(g.telemetry().remoteReacquired,1);
    assert.equal(g.telemetry().remoteRespawns,1);
  }
});


test('at 7 FPS, an ordinary correction cannot cross known terrain or spend the next frame budget twice',()=>{
  const radius=.55, origin={x:-49,y:-39}, goal={x:-45,y:-39};
  assert.ok(coopDisplayPathClear({radius},origin,origin,[]));
  assert.ok(coopDisplayPathClear({radius},goal,goal,[]));
  assert.equal(coopDisplayPathClear({radius},origin,goal,[]),false,'line between two valid map points hits a real wall');

  const g=makeGuestGame(spec);
  const push=(tick,ms,x,extra={})=>g.accept(frame(tick,x,{y:origin.y,...extra}),ms,3);
  push(0,0,origin.x);
  push(12,400,goal.x);
  let previous=origin;
  for(let ms=420,f=0;f<18;f++,ms+=138){
    g.advance(.138,ms);
    const next=g.world.getEntity(2);
    assert.ok(Math.hypot(next.x-previous.x,next.y-previous.y)<=.44+1e-8);
    assert.ok(coopDisplayPathClear({radius},previous,next,[]),'corrected pose must not cross the tested wall');
    previous=next;
  }
  assert.ok(Math.hypot(previous.x-goal.x,previous.y-goal.y) < 4);
  assert.ok(g.telemetry().remoteCorrectionWorldUnits.matchMax<=.12);
  assert.ok(g.telemetry().remoteTerrainHolds+g.telemetry().remoteTerrainDetours>0);
  push(90,2900,goal.x,{_teleportedAt:3});
  assert.equal(xOf(g),goal.x,'authoritative blink lands immediately across the wall');
});

test('snapshot profile cache is encoder-local across redaction, reappearance and reset',async()=>{
  const h=makeHostGame(spec),tx=makeSnapshotCodecState();
  const packet=s=>({v:3,match:'7'.repeat(32),mode:spec.mode,tick:s.tick,value:s,difficulty:spec.difficulty,publishEvery:3});
  const host=h.world.getEntity(h.hostId);
  async function encode(tick,visible,radius) {
    while(h.tick<tick)h.step();
    host.visibleTo.red=visible;host.radius=radius;
    const s=h.snapshot(), value=s.entities.find(e=>e.id===host.id);
    assert.equal(!!value.hidden,!visible);
    const hot=await prepareSnapshotWire(packet(s),true,tx);
    const cold=await prepareSnapshotWire(packet(s),true,makeSnapshotCodecState());
    assert.deepEqual(hot.packet,cold.packet,'cache must not change this keyframe');
    assert.ok(hot.commit());
    return (await decodeSnapshotWire(hot.packet,hot.meta,makeSnapshotCodecState())).value.entities.find(e=>e.id===host.id);
  }
  const a=await encode(0,true,.55), b=await encode(3,false,.7);
  assert.notEqual(a.radius,b.radius);
  assert.equal(b.x,0);
  tx.reset();
  const c=await encode(6,true,.75);
  assert.equal(c.radius,.75);
  assert.notEqual(c.x,0);
});


test('sub-unit interpolation cannot cut a structure corner',()=>{
  const actor={radius:.55},tower={id:3,type:'tower',radius:.45,x:0,y:8.99,alive:true,team:'blue'};
  const origin={x:-.4,y:8},goal={x:.4,y:8};
  assert.ok(coopDisplayPathClear(actor,origin,origin,[tower]));
  assert.ok(coopDisplayPathClear(actor,goal,goal,[tower]));
  assert.equal(coopDisplayPathClear(actor,origin,goal,[tower]),false);
  function toward(tick,x,ms,extra={}) {
    const packet=frame(tick,x,extra);
    packet.entities.push(tower);
    return g.accept(packet,ms,3);
  }
  const g=makeGuestGame(spec);
  toward(0,origin.x,0);toward(6,goal.x,200,{moving:false});
  let previous=origin;
  for(let f=0;f<35;f++) {
    g.advance(DT,200+f*1000*DT);
    const now=g.world.getEntity(2);
    assert.ok(coopDisplayPathClear(actor,previous,now,[tower]),'ordinary sub-unit correction must not clip tower clearance');
    previous=now;
  }
  assert.ok(Math.hypot(previous.x-goal.x,previous.y-goal.y)<.06,'the legal detour must reach the authority');
  assert.ok(g.telemetry().remoteTerrainHolds+g.telemetry().remoteTerrainDetours>0);
  toward(27,goal.x,900,{_teleportedAt:.9});
  assert.equal(xOf(g),goal.x);
});


test('an already-overlapping authority pose can escape but cannot deepen penetration',()=>{
  const g=makeGuestGame(spec),actor={radius:.55};
  const a={x:-44.5,y:35.50},b={x:-44.5,y:35.72};
  assert.equal(coopDisplayPathClear(actor,a,a,[]),false);
  assert.ok(coopDisplayPathClear(actor,b,b,[]));
  const push=(tick,y,ms)=>g.accept(frame(tick,a.x,{y,moving:false}),ms,3);
  push(0,a.y,0); push(6,b.y,200);
  let prior=a;
  for(let f=0;f<40;f++) {
    g.advance(DT,200+f*1000*DT);
    const now=g.world.getEntity(2);
    assert.ok(now.y>=prior.y-1e-8);
    assert.ok(Math.hypot(now.x-prior.x,now.y-prior.y)<=.44+1e-8);
    prior=now;
  }
  assert.ok(coopDisplayPathClear(actor,prior,prior,[]));
  assert.ok(Math.abs(prior.y-b.y)<.005,'must leave pre-existing clearance overlap');
});

test('a previously visible bend still repairs safely after a clock rebase discards the interpolation ring',()=>{
  const g=makeGuestGame(spec),actor={radius:.55};
  const tower={id:3,type:'tower',radius:.45,x:0,y:8.99,alive:true,team:'blue'};
  const origin={x:-.4,y:8},goal={x:.4,y:8};
  assert.equal(coopDisplayPathClear(actor,origin,goal,[tower]),false);
  const push=(tick,x,y,ms)=>{
    const packet=frame(tick,x,{y,moving:false});packet.entities.push(tower);
    assert.ok(g.accept(packet,ms,3));
  };
  push(0,origin.x,origin.y,0);
  push(3,-.4,7.65,100);
  push(6,.4,7.65,200);
  push(33,goal.x,goal.y,1150); // true media hiatus, not a disconnect
  assert.equal(g.telemetry().resets,1);
  let previous=origin;
  for(let i=1;i<=45;i++) {
    g.advance(DT,1150+i*1000*DT);
    const next=g.world.getEntity(2);
    assert.ok(Math.hypot(next.x-previous.x,next.y-previous.y)<=.44+1e-8);
    assert.ok(coopDisplayPathClear(actor,previous,next,[tower]));
    previous=next;
  }
  assert.ok(Math.hypot(previous.x-goal.x,previous.y-goal.y)<.005);
});


test('escaping one overlap cannot enter a second nearby obstacle',()=>{
  const actor={radius:.55},a={alive:true,radius:.45,x:-.92,y:8},b={alive:true,radius:.45,x:1.02,y:8};
  const from={x:0,y:8},toward={x:.3,y:8};
  assert.equal(coopDisplayPathClear(actor,from,from,[a]),false);
  assert.ok(coopDisplayPathClear(actor,from,from,[b]));
  assert.equal(coopDisplayPathClear(actor,toward,toward,[b]),false);
  const next=coopDisplayEscapeOverlap(actor,from,toward,.15,[a,b]);
  assert.ok(next,'an outward/legal escape is available along the second barrier');
  assert.ok(coopDisplayPathClear(actor,from,next,[b]),'the new circle cannot be entered when exiting the old one');
  assert.ok(Math.hypot(next.x-a.x,next.y-a.y)>Math.hypot(from.x-a.x,from.y-a.y));
});
