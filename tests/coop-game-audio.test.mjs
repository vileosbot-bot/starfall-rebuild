import test from 'node:test';
import assert from 'node:assert/strict';
import { GameAudio } from '../dist/audio.js';
import { makeGuestGame, makeHostGame } from '../dist/coop-game-world.js';
import { HEROES, World } from '../dist/sim.js';

function recordAudio() {
  const audio=new GameAudio(), calls=[], tones=[], cutoffs=[];
  const node=()=>({gain:{},frequency:{},connect(){},disconnect(){}});
  audio.ctx={state:'running',currentTime:1,createGain:node,createBiquadFilter:node};
  audio._tone=(hz,duration,shape)=>tones.push({hz,duration,shape});
  audio._noise=()=>{};
  audio.musicLowpass={frequency:{setTargetAtTime(hz){cutoffs.push(hz);}}};
  audio.jitterRandom=()=>.5;
  const play=audio.play.bind(audio);
  audio.play=(key,...args)=>{
    const before=tones.length;
    const played=play(key,...args);
    if(played) calls.push({key,ms:Math.round((audio.ctx.currentTime-1)*1000),tones:tones.slice(before)});
    return played;
  };
  return {audio,calls,cutoffs};
}

function pk(guestHero='fighter') {
  const host=makeHostGame({mode:'pk',hostHero:'tank',guestHero,guestAutoBuy:true});
  const guest=makeGuestGame({mode:'pk',guestHero});
  const player=host.world.getEntity(host.guestId);
  const step=(n=3)=>{for(let i=0;i<n;i++) assert.ok(host.step());};
  const accept=ms=>assert.ok(guest.accept(host.snapshot(),ms));
  return {host,guest,player,step,accept};
}

function drawGuest(s,rec,ms) {
  rec.audio.ctx.currentTime=1+ms/1000;
  s.guest.advance(1/60,ms);
  rec.audio.tickBattleSounds(s.guest.world);
  return s.guest.world.player;
}

function cues(rec,key) { return rec.calls.filter(entry=>entry.key===key); }
function cueTimes(rec,key) { return cues(rec,key).map(entry=>entry.ms); }

test('PK guest replay never replays one auto-purchase or the same visible camp on churn, even after reconnect',()=>{
  const s=pk(), rec=recordAudio(), seen=new Set();
  const camp=s.host.world._camps.find(c=>c.count===2);
  const putCampInHearing=()=>{
    for(const id of camp.members) {
      const unit=s.host.world.getEntity(id);
      unit.x=s.player.x-2;
      unit.y=s.player.y;
      unit.visibleTo.red=true;
    }
  };
  s.step(15); // Real _tickHero -> _autoPurchase; starts with 300 gold.
  const event=s.host.snapshot().events.find(e=>e.type==='purchase'&&e.auto);
  assert.ok(event&&event.viewSeatId===s.player.id);
  s.host.world._spawnCamp(camp);
  const oldMonsters=[...camp.members];
  for(let ms=0;ms<1000;ms+=20) {
    if(ms%100===0) {
      if(ms) s.step();
      if(ms===600) s.guest.resetPlayback();
      putCampInHearing();
      s.accept(ms);
    }
    seen.add(drawGuest(s,rec,ms));
  }
  const snapshots=s.guest.telemetry().snapshots;
  const old={event:[event.id,event.time,event.itemId,event.viewSeatId],monsters:oldMonsters,
    snapshots,frames:50,playerObjects:seen.size,purchase:cueTimes(rec,'purchase'),spawn:cueTimes(rec,'monster_spawn'),
    purchaseTones:cues(rec,'purchase')[0].tones};
  console.log('guest-cues before event tail advances',JSON.stringify(old));
  assert.ok(seen.size>snapshots,'player identity is rebuilt even between snapshots');
  assert.ok([...seen].every(e=>e.id===s.player.id&&e.team===s.player.team&&e.heroId===s.player.heroId));
  assert.deepEqual(old.purchaseTones.filter(t=>t.shape==='triangle').map(t=>t.hz),[784,1174.66]);

  // Replacing the tail with newer, silent events stops the old repeated purchase by itself.
  for(let i=0;i<32;i++) s.host.world._event('probe', '', 'neutral');
  assert.ok(!s.host.snapshot().events.some(e=>e.id===event.id));
  const afterEvictionStart=rec.calls.length;
  s.step(); putCampInHearing(); s.accept(1000); drawGuest(s,rec,1000);
  assert.deepEqual(rec.calls.slice(afterEvictionStart).filter(e=>e.key==='purchase'),[]);

  // A real new auto purchase and camp generation still play after the previous window.
  s.player.gold=1e4;
  s.host.world.entities=s.host.world.entities.filter(e=>!oldMonsters.includes(e.id));
  camp.members=[];
  s.host.world._spawnCamp(camp);
  s.step(15); putCampInHearing(); s.accept(1600); drawGuest(s,rec,1600);
  const newer=s.host.snapshot().events.filter(e=>e.type==='purchase'&&e.auto);
  assert.ok(newer.some(e=>e.id>event.id&&e.itemId!==event.itemId));
  assert.ok(camp.members.every(id=>!oldMonsters.includes(id)));
  assert.deepEqual(old.purchase,[0]);
  assert.deepEqual(old.spawn,[0]);
  assert.deepEqual(cueTimes(rec,'purchase'),[0,1600]);
  assert.deepEqual(cueTimes(rec,'monster_spawn'),[0,1600]);
});

test('audio resets on real guest rematch (identical ID/team/hero), local player replacement, and simulation rewind',()=>{
  const rec=recordAudio();
  let actor;
  for(let run=0;run<2;run++) {
    const s=pk(); s.step(15); s.accept(run*400);
    const p=drawGuest(s,rec,run*400);
    const identity=[p.id,p.team,p.heroId];
    if(actor) assert.deepEqual(identity,actor);
    actor=identity;
  }
  assert.deepEqual(cueTimes(rec,'purchase'),[0,400]);

  const a=new World({heroId:'tank',noBots:true,noSpawns:true,autoBuy:false});
  const b=new World({heroId:'tank',noBots:true,noSpawns:true,autoBuy:false});
  const paint=(world,ms)=>{rec.audio.ctx.currentTime=1+ms/1000;rec.audio.tickBattleSounds(world);};
  const buy=world=>{world.player.gold=1e4;assert.ok(world._purchase(world.player,'boots',true).ok);};
  a.time=20; b.time=21; buy(a); buy(b);
  assert.equal(a.player.id,b.player.id);
  paint(a,800); paint(b,1200); // Same actor ID, forward time; new World still resets.
  assert.deepEqual(cueTimes(rec,'purchase'),[0,400,800,1200]);

  b.events=[...b.events]; b.player=b.entities.find(e=>e.type==='hero'&&e.id!==b.player.id);
  paint(b,1600); // Same World, different actor, previous event IDs reused.
  assert.deepEqual(cueTimes(rec,'purchase'),[0,400,800,1200,1600]);
  b.time=0; paint(b,2000);
  assert.deepEqual(cueTimes(rec,'purchase'),[0,400,800,1200,1600,2000]);
});

test('low-health guest heartbeat follows simulation cadence, not frame identity',()=>{
  const s=pk(), rec=recordAudio();
  for(let ms=0;ms<=1200;ms+=20) {
    if(ms%100===0) {
      if(ms) s.step();
      s.player.hp=s.player.maxHp*.125;
      s.accept(ms);
    }
    drawGuest(s,rec,ms);
  }
  console.log('guest-heartbeat',JSON.stringify(cueTimes(rec,'heartbeat')));
  assert.deepEqual(cueTimes(rec,'heartbeat'),[0,900]);
  s.step(); s.player.hp=s.player.maxHp; s.accept(1300); drawGuest(s,rec,1300);
  s.step(); s.player.hp=s.player.maxHp*.125; s.accept(1400); drawGuest(s,rec,1400);
  assert.deepEqual(cueTimes(rec,'heartbeat'),[0,900,1400],'health recovery rearms the heartbeat');
});

test('dead guest music muffles only once, without alternating filters during hydration',()=>{
  const s=pk(), rec=recordAudio();
  rec.audio.setTrack('battle');
  for(let ms=0;ms<=600;ms+=20) {
    if(ms%100===0) {
      if(ms) s.step();
      s.player.alive=ms===0||ms===600;
      s.player.hp=s.player.alive?s.player.maxHp:0;
      s.player.respawnTimer=5;
      s.accept(ms);
    }
    drawGuest(s,rec,ms);
  }
  console.log('guest-music cutoffs',JSON.stringify(rec.cutoffs));
  assert.deepEqual(rec.cutoffs,[700,20000]);
});

test('guest execute cue is held by target identity across serialized hits, then rearms on healing',()=>{
  const s=pk('assassin'), rec=recordAudio(), target=s.host.world.player;
  const threshold=HEROES.find(hero=>hero.id==='assassin').passive.values.threshold;
  const emit=(ms,hp,withHit=true,visible=true)=>{
    if(ms) s.step(15);
    target.x=s.player.x-2; target.y=s.player.y;
    target.visibleTo.red=visible;
    target.hp=hp; target.alive=true;
    if(withHit)s.host.world._effect('hit',target,{team:'red',sourceId:s.player.id,targetId:target.id});
    s.accept(ms); drawGuest(s,rec,ms); drawGuest(s,rec,ms+20);
  };
  const low=target.maxHp*threshold-1;
  emit(0,low); emit(500,low); emit(1000,low,false,false); emit(1500,low);
  emit(2000,target.maxHp,false); emit(2500,low);
  console.log('guest-execute',JSON.stringify(cueTimes(rec,'execute')));
  assert.deepEqual(cueTimes(rec,'execute'),[0,2500]);
});

test('guest effect object reuse only consumes a snapshot onset once; host windup and jobs are not on wire',()=>{
  const s=pk(), rec=recordAudio();
  s.player._basicWindup={at:.4};
  const fx=s.host.world._effect('slash',s.player,{team:'red',vfx:'fighter_s1_slash',sourceId:s.player.id});
  const snap=s.host.snapshot();
  assert.equal(snap.entities.find(e=>e.id===s.player.id)._basicWindup,undefined);
  s.player._basicWindup=null;
  assert.ok(s.guest.accept(snap,0));
  drawGuest(s,rec,0);
  const onset=s.guest.world.effects.find(e=>e.id===fx.id);
  assert.equal(onset.life,onset.maxLife);
  drawGuest(s,rec,20);
  assert.equal(s.guest.world.effects.find(e=>e.id===fx.id),onset);
  assert.deepEqual(s.guest.world._pending,[]);
  s.step(); s.accept(100); drawGuest(s,rec,100);
  const later=s.guest.world.effects.find(e=>e.id===fx.id);
  assert.notEqual(later,onset);
  assert.ok(later.life<later.maxLife);
  assert.deepEqual(cueTimes(rec,'fx_fighter_s1_slash'),[0]);
});
