import test from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const source=process.env.COOP_REPLAY_BASELINE
  ? pathToFileURL(resolve(process.env.COOP_REPLAY_BASELINE,'dist/coop-game-world.js'))
  : new URL('../dist/coop-game-world.js',import.meta.url);
const {makeGuestGame,makeHostGame}=await import(source);
const spec={mode:'pk',guestHero:'marksman'};
const packet=(seq,tick,type,args={})=>({seq,tick,command:{type,...args}});
function frame(tick,{x=0,motion=[0,0,6.3,0],other={},own={},winner=null}={}) {
  return {tick,time:tick/30,winner,mode:'pk',difficulty:'normal',viewTeam:'red',viewId:1,motion,
    entities:[
      {id:1,type:'hero',isPlayer:true,heroId:'marksman',team:'red',alive:true,moving:false,facing:0,x,y:0,radius:.55,...own},
      {id:2,type:'hero',team:'red',alive:true,moving:true,facing:0,x:tick*.1,y:8,radius:.55,...other},
    ]};
}
const walk=(g,total,start=0,step=10)=>{
  for(let elapsed=step;elapsed<=total;elapsed+=step)g.advance(step/1000,start+elapsed);
};
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
test('weak arrival trace: reduces repeated poses and removes snap jumps without rewinding',()=>{
  const g=makeGuestGame(spec);
  const arrivals=[0,100,200,390,400,500,700,800,900,1090,1100,1200,1400,1500,1600,1790,1800,1900,2000,2100];
  let i=0,last,lastX,max=0,maxStep=0,holds=0,jumps=0,steps=0;
  for(let ms=0;ms<=2100;ms+=10) {
    if(arrivals[i]===ms)assert.equal(g.accept(frame(i++*3),ms),true);
    g.advance(ms?.01:0,ms);
    g.noteDraw?.(ms);
    const now=g.renderedTick,x=g.world.getEntity(2).x;
    if(ms>210) {
      const d=now-last;
      assert.ok(d>=-1e-8);
      max=Math.max(max,d); maxStep=Math.max(maxStep,Math.abs(x-lastX)); steps++;
      if (Math.abs(x-lastX)<1e-8)holds++;
      if(d>.65)jumps++;
    }
    last=now;lastX=x;
  }
  console.log(JSON.stringify({scenario:'ordered 10 Hz jitter/burst, 10 ms draw',steps,holds,jumps,maxTickStep:max,maxRemoteStep:maxStep,playback:g.telemetry?.()}));
  assert.equal(jumps,0);
  assert.ok(holds<=20);
  assert.ok(maxStep<=.04);
});
test('arrival and draw metrics distinguish cadence, underrun, and capped extrapolation',()=>{
  const g=makeGuestGame(spec);
  g.accept(frame(0),0);g.accept(frame(3),100);g.accept(frame(6),200);
  walk(g,510,200);
  assert.equal(g.renderedTick,8);
  const at=g.world.getEntity(2).x;
  assert.ok(at>.6 && at<=.8+.0001);
  g.advance(.02,730);
  assert.equal(g.world.getEntity(2).x,at);
  [730,746,900].forEach(ms=>g.noteDraw(ms));
  const m=g.telemetry();
  assert.equal(m.arrivalMs.p95,100);
  assert.equal(m.arrivalJitterMs.p95,0);
  assert.equal(m.drawGapMs.max,154);
  assert.equal(m.extrapolationTicks,2);
  assert.ok(m.underrunFrames>m.cappedFrames && m.cappedFrames>0);
});
test('before a host ACK, red guest movement displays immediately while authoritative input is not yet consumed',()=>{
  const g=makeGuestGame(spec);
  const a=frame(0,{x:2});
  g.accept(a,0);
  const original={...g.world.player};
  g.localInput?.(packet(1,0,'joystick',{x:-1,y:0}),1);
  g.advance(.016,17);
  const first=g.world.player.x;
  const displacement=original.x-first;
  console.log(JSON.stringify({scenario:'red guest first frame before ACK',inputMs:1,firstDrawMs:17,displacement,authorityX:a.entities[0].x}));
  assert.ok(displacement>.04,displacement);
  assert.equal(a.entities[0].x,2);
  assert.equal(g.world.player.team,'red');
  assert.equal(g.world.player.hp,original.hp);
  assert.equal(g.world.step,undefined);
  assert.equal(g.telemetry().movementAck.stick,0);

  // Unacknowledged movement cannot run indefinitely from one anchor.
  walk(g,140,17);
  assert.ok(dist(g.world.player,a.entities[0])<=6.3*.125+.001);
  // Direction is pre-mirrored by the app; the first released frame doesn't
  // continue walking even before a zero-vector has reached the host.
  const before=g.world.player.x;
  g.localInput(packet(2,0,'joystick',{x:0,y:0}),158);
  g.advance(.016,174);
  assert.ok(g.world.player.x>=before-1e-8);
  // With an ordered update there is no large snap for small divergence.
  const smoother=g.world.player.x;
  g.accept(frame(3,{x:smoother-.06,motion:[2,0,6.3,0]}),180);
  g.advance(.016,196);
  assert.ok(Math.abs(g.world.player.x-smoother)<.05);
  assert.deepEqual(g.telemetry().movementAck,{stick:2,order:0});
});
test('joystick ACK only covers the stepped stick; FIFO orders maintain a distinct watermark',()=>{
  const h=makeHostGame({...spec,hostHero:'fighter'});
  const a=h.snapshot();
  assert.deepEqual(a.motion.slice(0,2),[0,0]);
  assert.equal('motion' in h.snapshot('host'),false);
  assert.ok(h.enqueue('guest',packet(1,0,'move',{x:50,y:-47})));
  assert.ok(h.enqueue('guest',packet(2,0,'purchase',{itemId:'boots'})));
  assert.ok(h.enqueue('guest',packet(3,0,'joystick',{x:-1,y:0})));
  assert.deepEqual(h.snapshot().motion.slice(0,2),[0,0]);
  h.step(); assert.deepEqual(h.snapshot().motion.slice(0,2),[3,1]);
  h.step(); assert.deepEqual(h.snapshot().motion.slice(0,2),[3,2]);
  assert.equal(h.enqueue('guest',packet(4,2,'joystick',{x:0,y:1})),true);
  h.dropGuest(); h.step();
  assert.deepEqual(h.snapshot().motion.slice(0,2),[3,2]);
  assert.equal(h.enqueue('guest',packet(4,3,'joystick',{x:0,y:1})),false);
});
test('click prediction is direct only; snapshot discontinuities and old hosts clear local guesses',()=>{
  const g=makeGuestGame(spec);
  g.accept(frame(0,{x:3}),0);
  g.localInput(packet(1,0,'move',{x:0,y:0}),1);
  g.advance(.016,17);
  assert.ok(g.world.player.x<2.96);
  g.accept(frame(3,{x:3,motion:null}),100);
  g.localInput(packet(2,3,'joystick',{x:0,y:0}),105);
  g.accept(frame(6,{x:3,motion:[1,1,6.3,0]}),200);
  g.advance(.016,216);
  assert.equal(g.world.player.x,3);
  g.localInput(packet(3,6,'joystick',{x:-1,y:0}),217);
  g.advance(.016,233);
  assert.ok(g.world.player.x<3);
  g.resetPlayback();
  assert.equal(g.accept(frame(6,{x:99}),235),false);
  g.accept(frame(9,{x:3,motion:[3,1,6.3,0]}),310);
  g.advance(.016,326);
  assert.equal(g.world.player.x,3);
  g.accept(frame(12,{x:23,own:{_teleportedAt:.4},other:{x:0,y:0,hidden:true}}),400);
  assert.equal(g.world.player.x,23);
  assert.equal(g.world.getEntity(2).x,0);
  assert.equal(g.world.getEntity(2).hidden,true);
  g.accept(frame(15,{x:23,own:{alive:false},winner:'blue'}),500);
  g.advance(.016,516);
  assert.equal(g.world.player.alive,false);
  assert.equal(g.world.winner,'blue');
});
test('prediction does not cross map edge or visible bodies and stops on host lock',()=>{
  const g=makeGuestGame(spec);
  g.accept(frame(0,{x:56.94,own:{radius:.55}}),0);
  g.localInput(packet(1,0,'joystick',{x:1,y:0}),1);
  walk(g,150);
  assert.ok(g.world.player.x<56.95);
  g.accept(frame(3,{x:3,other:{x:2,y:0}}),200);
  g.localInput(packet(2,3,'joystick',{x:-1,y:0}),201);
  walk(g,150,200);
  assert.ok(g.world.player.x>=2+.85*(.55+.55)-1e-8);
  g.accept(frame(6,{x:3,motion:[2,0,6.3,1],own:{stunTimer:.4}}),400);
  g.advance(.016,416);
  assert.equal(g.world.player.x,3);
});

test('missing host movement ACK expires held prediction even if snapshots and held refreshes continue',()=>{
  const g=makeGuestGame(spec);
  g.accept(frame(0,{x:2}),0);
  for(let ms=10;ms<=580;ms+=10){
    if(ms===10 || ms===250 || ms===500) g.localInput(packet(ms,0,'joystick',{x:-1,y:0}),ms);
    if(ms%100===0)g.accept(frame(ms*.03,{x:2}),ms);
    g.advance(.01,ms);
    if(ms===40)assert.ok(g.world.player.x<1.95);
  }
  assert.equal(g.world.player.x,2);
});
