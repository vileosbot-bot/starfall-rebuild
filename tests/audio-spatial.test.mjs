import test from 'node:test';
import assert from 'node:assert/strict';
import { GameAudio, locate, heartbeatCurve, BASIC_SOUNDS, soundRange } from '../dist/audio.js';
import { World, HEROES } from '../dist/sim.js';

const listener={x:4,y:5};

function fixture() {
  const audio=new GameAudio();
  const param=()=>({value:0,setValueAtTime(){},exponentialRampToValueAtTime(){}});
  const node=()=>({connect(next){this.next=next;},start(){},stop(){}});
  audio.ctx={
    state:'running',currentTime:1,
    createGain:()=>({...node(),gain:param()}),
    createBiquadFilter:()=>({...node(),frequency:param()}),
    createStereoPanner:()=>({...node(),pan:param()}),
    createOscillator:()=>({...node(),frequency:param()}),
    createBufferSource:node,
  };
  audio.noiseBuffer={};
  audio.sfxGain=node();
  return audio;
}

test('full gain through three units, then power decay to the specified range',()=>{
  assert.equal(locate(0,0).gain,1);
  assert.equal(locate(0,-3).gain,1);
  assert.equal(locate(6,8,17).gain,Math.pow(.5,1.6));
  assert.equal(locate(17,0,17).gain,0);
  assert.equal(locate(18,0,17).gain,0);
});

test('inaudible cues skip synthesis and leave the cooldown free',()=>{
  const audio=fixture();
  const {gain}=locate(25.3,0);
  assert.ok(gain>0 && gain<=.004);
  audio.play('attack','blue',{x:29.3,y:5},listener);
  assert.equal(audio.active.size,0);
  assert.equal(audio.last.has('attack'),false);
  audio.play('attack','blue',{x:29.2,y:5},listener);
  assert.equal(audio.active.size,2);
  assert.equal(locate(26,0).gain,0);
});

test('pan clamps at both ends and is centered on the listener',()=>{
  assert.equal(locate(-15,0).pan,-.85);
  assert.equal(locate(0,7).pan,0);
  assert.equal(locate(6.5,0).pan,.425);
  assert.equal(locate(15,0).pan,.85);
});

test('lowpass begins beyond eight units and stops falling at 26',()=>{
  assert.equal(locate(0,8).lp,null);
  assert.equal(locate(0,17).lp,17000*Math.pow(.13,.5));
  assert.equal(locate(0,30,40).lp,17000*.13);
});

test('tone and noise share the event gain, lowpass and stereo panner',()=>{
  const audio=fixture();
  audio.play('attack','blue',{x:-13,y:5},listener,31);
  const [tone,noise]=audio.active;
  const input=tone.next.next;
  assert.equal(noise.next.next.next,input);
  assert.equal(input.gain.value,Math.pow(.5,1.6));
  assert.equal(input.next.type,'lowpass');
  assert.equal(input.next.frequency.value,17000*Math.pow(.13,.5));
  assert.equal(input.next.next.pan.value,-.85);
  assert.equal(input.next.next.next,audio.sfxGain);
});

test('positioned cues beyond 18 units use their offset from the listener for stereo',()=>{
  for(const side of [-1,1]) {
    const audio=fixture();
    const player={x:40,y:50,facing:Math.PI};
    audio.play('hit_magic','red',{x:player.x+side*6.5,y:player.y+19},player);
    const tone=[...audio.active].find(source=>source.frequency);
    const input=tone.next.next;
    assert.equal(input.gain.value,Math.pow(1-(Math.hypot(6.5,19)-3)/23,1.6));
    assert.equal(input.next.next.pan.value,side*.425);
  }
});

test('missing or failing stereo panner leaves a connected signal',()=>{
  for(const factory of [undefined,()=>{throw new Error('unsupported');}]) {
    const audio=fixture();
    audio.ctx.createStereoPanner=factory;
    audio.play('attack','blue',{x:10,y:5},listener);
    const [tone]=audio.active;
    assert.equal(tone.next.next.next,audio.sfxGain);
  }
});

test('unpositioned UI and announcement tones feed the SFX bus directly',()=>{
  for(const key of ['ui','ann_match_start']) {
    const audio=fixture();
    audio.play(key);
    const [tone]=audio.active;
    assert.equal(tone.next.next,audio.sfxGain);
  }
});

test('event range overrides cue defaults before cutoff and panning',()=>{
  const audio=fixture();
  const point={x:17,y:5,soundRange:12};
  const key=BASIC_SOUNDS.mage.charge;
  assert.equal(soundRange(key),26);
  audio.play(key,'blue',point,listener);
  assert.equal(audio.active.size,0);
  audio.play(key,'blue',point,listener,23);
  const input=[...audio.active][0].next.next;
  assert.equal(input.gain.value,Math.pow(.5,1.6));
  assert.equal(input.next.next.pan.value,.85);
});

test('heartbeat curve, strict threshold, simulation clock and reset',()=>{
  assert.deepEqual(heartbeatCurve(.25),{interval:.95,gain:.6});
  assert.deepEqual(heartbeatCurve(.125),{interval:.825,gain:.8});
  assert.deepEqual(heartbeatCurve(0),{interval:.7,gain:1});
  const audio=fixture(), player={alive:true,hp:25,maxHp:100};
  const world={time:0,player};
  const levels=[];
  audio._tone=(f,d,t,v,delay)=>{if(!delay) levels.push(v);};
  const tick=time=>{
    audio.ctx.currentTime=1+time;
    world.time=time;
    audio.tickPlayerBeds(world);
  };
  tick(0);
  player.hp=12.5;
  tick(1); tick(1.824); tick(1.825);
  assert.deepEqual(levels,[.2,.2]);
  player.alive=false;
  tick(3);
  player.alive=true;
  tick(3.1);
  world.winner='red';
  tick(5);
  assert.equal(levels.length,3);
});

test('heartbeat keeps the interval set at the last beat and reads fresh HP on the next beat',()=>{
  const audio=fixture();
  const world=new World({heroId:'tank',noBots:true,noSpawns:true});
  const p=world.player, beats=[];
  audio._tone=(f,d,t,v,delay)=>{if(!delay) beats.push(v);};
  const tick=time=>{
    world.time=time;
    audio.ctx.currentTime=1+time;
    audio.tickBattleSounds(world);
  };

  p.hp=p.maxHp*.125;
  audio.ctx.state='suspended';
  tick(1);
  assert.deepEqual(beats,[]);
  audio.ctx.state='running';
  tick(1.1);
  assert.deepEqual(beats,[.2]);

  p.hp=p.maxHp*.0625;
  tick(1.85);
  tick(1.9);
  assert.deepEqual(beats,[.2]);
  tick(1.93);
  assert.deepEqual(beats,[.2,.225]);

  world.paused=true;
  tick(3);
  assert.equal(beats.length,2);
  world.paused=false;
  tick(3);
  assert.equal(beats.length,3);
  p.hp=p.maxHp*.25;
  tick(3.1);
  p.hp=p.maxHp*.125;
  tick(3.2);
  assert.deepEqual(beats,[.2,.225,.225,.2]);

  const next=new World({heroId:'tank',noBots:true,noSpawns:true});
  next.player.hp=next.player.maxHp*.125;
  audio.ctx.currentTime+=.2;
  audio.tickBattleSounds(next);
  assert.equal(beats.length,5);
});

test('five heroes have twelve distinct synthesized basic cues',()=>{
  assert.deepEqual(Object.keys(BASIC_SOUNDS).sort(),HEROES.map(h=>h.id).sort());
  const keys=Object.values(BASIC_SOUNDS).flatMap(Object.values);
  assert.equal(new Set(keys).size,12);
  const audio=fixture(), signatures=new Set();
  audio.jitterRandom=()=>.5;
  for(const key of keys) {
    assert.match(key,/^atk_/);
    const layers=[];
    audio._tone=(...args)=>layers.push(['tone',...args]);
    audio._noise=(...args)=>layers.push(['noise',...args]);
    audio.play(key);
    assert.ok(layers.length && layers[0][1]!==480,key);
    signatures.add(JSON.stringify(layers));
  }
  assert.equal(signatures.size,12);
});

function battle(heroId) {
  const world=new World({heroId,noBots:true,noSpawns:true});
  const p=world.player, enemy=world.entities.find(e=>e.type==='hero' && e.team!==p.team);
  p.x=p.y=enemy.y=0;
  enemy.x=2;
  enemy.visibleTo[p.team]=true;
  world._buildGrid();
  const audio=new GameAudio(), calls=[];
  audio.play=(key,team,fx)=>calls.push([key,fx.kind]);
  assert.ok(world.command({type:'attack',targetId:enemy.id}).ok);
  function step() {
    world.step(1/30);
    audio.tickBattleSounds(world);
    audio.tickBattleSounds(world);
  }
  step();
  return {world,enemy,calls,step};
}

for(const {id} of HEROES) test(id+' basic emits each phase once at its effect',()=>{
  const {calls,step}=battle(id);
  const cues=BASIC_SOUNDS[id];
  if(id==='mage'||id==='marksman') {
    assert.deepEqual(calls,[[cues.charge,'projectile'],[cues.fire,'projectile']]);
    for(let i=0;i<6;i++) step();
    assert.deepEqual(calls.slice(2),[[cues.hit,'hit']]);
  } else assert.deepEqual(calls,[[cues.swing,'slash'],[cues.hit,'hit']]);
});

test('expired projectile with a dead target produces no impact',()=>{
  const {calls,enemy,step}=battle('marksman');
  enemy.alive=false;
  for(let i=0;i<6;i++) step();
  assert.equal(calls.length,2);
});

test('cast reach does not limit audible range',()=>{
  const audio=fixture();
  audio.play('cast_tank_ult','blue',{kind:'cast',x:17,y:5,range:4},listener);
  const [tone]=audio.active;
  assert.equal(tone.next.next.gain.value,locate(13,0,26).gain);
});
