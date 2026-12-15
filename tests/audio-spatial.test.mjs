import test from 'node:test';
import assert from 'node:assert/strict';
import { GameAudio, locate, heartbeatCurve, BASIC_SOUNDS, soundRange } from '../dist/audio.js';
import { World, HEROES } from '../dist/sim.js';

const listener={x:4,y:5};

function fixture() {
  const audio=new GameAudio();
  const param=()=>({value:0,setValueAtTime(){},exponentialRampToValueAtTime(){}});
  const node=()=>({connect(next){this.next=next;},start(at){this.startedAt=at;},stop(){}});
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
  assert.equal(soundRange('attack'),26);
  assert.ok(Math.abs(locate(20,0).gain-Math.pow(6/23,1.6))<1e-12);
  assert.equal(locate(26,0).gain,0);
});

test('inaudible cues skip synthesis and leave the cooldown free',()=>{
  const audio=fixture();
  const {gain}=locate(25.5,0);
  assert.ok(gain>0 && gain<=.004);
  audio.play('attack','blue',{x:29.5,y:5},listener);
  assert.equal(audio.active.size,0);
  assert.equal(audio.last.has('attack'),false);
  audio.play('attack','blue',{x:24,y:5},listener);
  assert.equal(audio.active.size,2);
});

test('objective gain floors retain falloff, panning and lowpass beyond the range',()=>{
  assert.equal(locate(3,0,26,.6).gain,1);
  assert.equal(locate(10,0,26,.3).gain,locate(10,0,26).gain);
  assert.equal(locate(25,0,26,.3).gain,.3);
  assert.deepEqual(locate(-50,0,26,.6),{...locate(-50,0),gain:.6});

  for(const [key,floor] of [['epic_roar',.3],['epic_fall',.3],['core_destroyed',.6]]) {
    const audio=fixture();
    audio.play(key,'neutral',{x:54,y:5,soundRange:12},listener);
    assert.ok(audio.active.size>=2,key);
    const [tone]=audio.active;
    const input=tone.next.next;
    assert.equal(input.gain.value,floor);
    assert.equal(input.next.frequency.value,17000*.13);
    assert.equal(input.next.next.pan.value,.85);
  }
});

test('epic spawn, epic death and core destruction play once from world events',()=>{
  const audio=fixture(), calls=[];
  const play=audio.play.bind(audio);
  audio.play=(key,team,point,listener)=>{
    play(key,team,point,listener);
    calls.push([key,point.x,point.y]);
  };
  for(let match=0;match<2;match++) {
    const world=new World({heroId:'tank',noBots:true,noSpawns:true});
    const camp=world._camps.find(c=>c.variant==='abyss_drake');
    world._spawnCamp(camp);
    audio.tickBattleSounds(world);
    audio.tickBattleSounds(world);

    const drake=world.getEntity(camp.members[0]);
    drake.x+=2;
    world._damage(world.player,drake,1e6,'true');
    audio.tickBattleSounds(world);
    audio.tickBattleSounds(world);

    const core=world.entities.find(e=>e.type==='core' && e.team==='red');
    const inhibitor=world.entities.find(e=>e.type==='tower' && e.team==='red' && e.tier===3);
    inhibitor.alive=false;
    world._damage(world.player,core,1e6,'true');
    assert.equal(world.winner,'blue');
    audio.tickBattleSounds(world);
    audio.tickBattleSounds(world);
    assert.deepEqual(calls.splice(0),[
      ['epic_roar',camp.x,camp.y],['epic_fall',drake.x,drake.y],['core_destroyed',core.x,core.y]
    ]);
  }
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
  const point={x:17,y:5};
  const key=BASIC_SOUNDS.mage.charge;
  assert.equal(soundRange(key),12);
  audio.play(key,'blue',point,listener);
  assert.equal(audio.active.size,0);
  audio.play(key,'blue',{...point,soundRange:23},listener);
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
    audio.ctx.currentTime+=.2;
    audio.play(key);
    assert.ok(layers.length && layers[0][1]!==480,key);
    signatures.add(JSON.stringify(layers));
  }
  assert.equal(signatures.size,12);
});

function battle(heroId,{distance=2,noDamage=false,catchUp=false}={}) {
  const world=new World({heroId,noBots:true,noSpawns:true});
  const p=world.player, enemy=world.entities.find(e=>e.type==='hero' && e.team!==p.team);
  p.x=p.y=enemy.y=0;
  enemy.x=distance;
  if(noDamage) p.ad=0;
  enemy.visibleTo[p.team]=true;
  world._buildGrid();
  const audio=fixture(), calls=[];
  const play=audio.play.bind(audio);
  audio.play=(key,team,fx,...args)=>{
    const prior=new Set(audio.active);
    play(key,team,fx,...args);
    const started=[...audio.active].filter(source=>!prior.has(source)).map(source=>source.startedAt);
    calls.push({key,fx,start:Math.min(...started)});
  };
  assert.ok(world.command({type:'attack',targetId:enemy.id}).ok);
  function step() {
    world.step(1/30);
    if(!catchUp) audio.ctx.currentTime=1+world.time;
    audio.tickBattleSounds(world);
    audio.tickBattleSounds(world);
  }
  step();
  return {audio,world,enemy,calls,step};
}

for(const {id} of HEROES) test(id+' basic schedules distinct cue onsets from its observed effects',()=>{
  const {audio,calls,step,world,enemy}=battle(id);
  const cues=BASIC_SOUNDS[id];
  const keys=()=>calls.map(call=>call.key);
  const windup=world.player._basicWindup;
  assert.ok(windup);
  assert.ok(audio.basicWindups.has(windup));
  const onsetTime=1+world.time;
  if(cues.fire) {
    assert.deepEqual(keys(),[cues.charge]);
    assert.equal(calls[0].fx,world.player);
    assert.equal(calls[0].start,onsetTime);
    for(let i=0;i<12 && calls.length===1;i++) step();
    const releaseTime=1+world.time;
    assert.deepEqual(keys(),[cues.charge,cues.fire]);
    assert.equal(calls[1].fx.kind,'projectile');
    assert.equal(calls[1].start,releaseTime);
    assert.ok(calls[1].start>calls[0].start);
    const hp=enemy.hp;
    enemy.x+=.5;
    step();
    assert.equal(enemy.hp,hp);
    assert.deepEqual(keys(),[cues.charge,cues.fire]);
    for(let i=0;i<6 && calls.length===2;i++) step();
    assert.deepEqual(keys(),[cues.charge,cues.fire,cues.hit]);
    assert.equal(calls[2].fx.kind,'hit');
    assert.equal(calls[2].fx.x,enemy.x);
    assert.equal(calls[2].start,1+world.time);
    assert.ok(enemy.hp<hp);
    assert.ok(calls.slice(1).every(call=>audio.basicEffects.has(call.fx)));
  } else {
    assert.deepEqual(keys(),[cues.swing]);
    assert.equal(calls[0].fx,world.player);
    assert.equal(calls[0].start,onsetTime);
    for(let i=0;i<12 && calls.length===1;i++) step();
    assert.deepEqual(keys(),[cues.swing,cues.hit]);
    assert.equal(calls[1].fx.kind,'hit');
    assert.equal(calls[1].start,1+world.time);
    assert.ok(calls[1].start>calls[0].start);
    assert.equal(calls[1].fx.targetId,enemy.id);
    assert.ok(audio.basicEffects.has(calls[1].fx));
  }
});

test('short flight keeps charge, release and impact in order during catch-up ticks',()=>{
  const {calls,step}=battle('marksman',{distance:1,catchUp:true});
  for(let i=0;i<12 && calls.length<3;i++) step();
  assert.deepEqual(calls.map(call=>call.key),Object.values(BASIC_SOUNDS.marksman));
  for(const [i,time] of [1,1.015,1.03].entries()) {
    assert.ok(Math.abs(calls[i].start-time)<1e-12);
  }
});

test('expired projectile with a dead target produces no impact',()=>{
  const {calls,enemy,step}=battle('marksman');
  for(let i=0;i<12 && calls.length<2;i++) step();
  assert.equal(calls.length,2);
  enemy.alive=false;
  for(let i=0;i<6;i++) step();
  assert.equal(calls.length,2);
});

test('melee swing without damage produces no impact',()=>{
  const {calls,world,step}=battle('tank',{noDamage:true});
  for(let i=0;i<12 && world.player._basicWindup;i++) step();
  assert.equal(world.player._basicWindup,null);
  assert.deepEqual(calls.map(call=>call.key),[BASIC_SOUNDS.tank.swing]);
});

test('cast reach does not limit audible range',()=>{
  const audio=fixture();
  audio.play('cast_tank_ult','blue',{kind:'cast',x:17,y:5,range:4},listener);
  const [tone]=audio.active;
  assert.equal(tone.next.next.gain.value,locate(13,0,24).gain);
});

test('skill casts and impacts apply their listening ranges and preserve an event override',()=>{
  for(const [key,range] of [
    ['cast_mage_s2',20],['cast_mage_ult',24],['cast_xingli_2',24],
    ['fx_mage_s2_burst',22],['fx_mage_ult_meteor',28]
  ]) {
    const audio=fixture();
    const source=offset=>({x:listener.x+offset,y:listener.y});
    assert.equal(soundRange(key),range);
    audio.play(key,'red',source(range),listener);
    assert.equal(audio.active.size,0,key);

    audio.play(key,'red',source(-11),listener);
    const tone=[...audio.active].find(node=>node.frequency);
    const input=tone.next.next;
    const mix=locate(-11,0,range);
    assert.equal(input.gain.value,mix.gain,key);
    assert.equal(input.next.frequency.value,mix.lp,key);
    assert.equal(input.next.next.pan.value,mix.pan,key);

    const previous=new Set(audio.active);
    audio.play(key,'red',{...source(range),soundRange:range+8},listener);
    const newTone=[...audio.active].find(node=>!previous.has(node)&&node.frequency);
    assert.equal(newTone.next.next.gain.value,locate(range,0,range+8).gain,key);
  }
});

test('nearby duplicate skills merge by audible onset and separated cues still play',()=>{
  const audio=fixture(), origin={x:4,y:5};
  const play=(key,offset,delay=0,team='red')=>{
    const before=audio.active.size;
    audio.play(key,team,{x:origin.x+offset,y:origin.y},origin,undefined,null,1,delay);
    return audio.active.size>before;
  };
  assert.equal(play('cast_panyue_s1',0),true);
  assert.equal(play('cast_tank_s1',5,0,'blue'),false);
  assert.equal(play('cast_tank_s1',-6),true);
  assert.equal(play('fx_tank_s1_impact',0,.06),true);
  audio.ctx.currentTime=1.05;
  assert.equal(play('fx_tank_s1_impact',4),false);
  audio.ctx.currentTime=1.12;
  assert.equal(play('cast_tank_s1',0),true);
  assert.equal(play('fx_tank_s1_impact',0),false);
  audio.ctx.currentTime=1+.06+.12;
  assert.equal(play('fx_tank_s1_impact',0),true);
  audio.stop();
  assert.equal(play('cast_tank_s1',0),true);
});

test('a remote cast cannot suppress the local unpositioned command cue',()=>{
  const audio=fixture();
  audio.play('cast_tank_s1','red',{x:10,y:5},listener);
  const count=audio.active.size;
  audio.play('cast_tank_s1','blue');
  assert.ok(audio.active.size>count);
});

test('spatial rejection leaves the cast budget free and each fixture owns its audio clock',()=>{
  const crowded=fixture(), independent=fixture();
  const play=(audio,offset)=>{
    const count=audio.active.size;
    audio.play('cast_mage_s2','red',{x:listener.x+offset,y:listener.y},listener);
    return audio.active.size>count;
  };

  assert.equal(play(crowded,0),true);
  assert.equal(play(crowded,5),false);
  assert.equal(play(crowded,20),false);
  assert.equal(play(crowded,6),true);
  assert.equal(play(crowded,-6),true);
  assert.equal(play(crowded,12),false);

  crowded.ctx.currentTime+=.04;
  assert.equal(independent.ctx.currentTime,1);
  assert.equal(play(independent,0),true);
  assert.equal(play(crowded,0),false);

  crowded.ctx.currentTime=1.12;
  assert.equal(play(crowded,0),true);
  assert.equal(play(independent,0),false);
});
