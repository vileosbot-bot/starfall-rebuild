import test from 'node:test';
import assert from 'node:assert/strict';
import { GameAudio, brushMix, isInBush } from '../dist/audio.js';
import { MAP, World } from '../dist/sim.js';

function fixture() {
  const audio=new GameAudio();
  const param=()=>({
    value:0,
    events:[],
    setValueAtTime(...args){this.events.push(['set',...args]);},
    linearRampToValueAtTime(...args){this.events.push(['ramp',...args]);},
    cancelScheduledValues(...args){this.events.push(['cancel',...args]);},
    setTargetAtTime(...args){this.events.push(['target',...args]);}
  });
  const node=()=>({
    disconnects:0,
    connect(next){this.next=next;},
    disconnect(){this.disconnects++;this.next=null;}
  });
  const source=()=>({
    ...node(),starts:[],stops:[],
    start(t){this.starts.push(t);},
    stop(t){this.stops.push(t);},
    finish(){this.onended?.();}
  });
  const ctx={
    state:'running',currentTime:1,
    createGain:()=>({...node(),gain:param()}),
    createBiquadFilter:()=>({...node(),frequency:param()}),
    createStereoPanner:()=>({...node(),pan:param()}),
    createOscillator:()=>({...source(),frequency:param()}),
    createBufferSource:source
  };
  Object.assign(audio,{ctx,noiseBuffer:{},outputGain:ctx.createGain(),sfxGain:ctx.createGain()});
  return audio;
}

test('one loop per ID, with independent voices for overlapping areas',()=>{
  const audio=fixture();
  assert.ok(audio.areaStart(0,'area_fighter_ult'));
  assert.equal(audio.areaStart(0,'area_mage_ult'),false);
  assert.ok(audio.areaStart(1,'area_fighter_ult'));
  assert.equal(audio.areaVoices.size,2);
  assert.equal(audio.active.size,4);
  const voice=audio.areaVoices.get(0);
  const [tone,air]=voice.sources;
  assert.deepEqual(tone.starts,[1]);
  assert.deepEqual(air.starts,[1]);
  assert.deepEqual(tone.stops,[]);
  assert.equal(air.loop,true);
  assert.equal(voice.panner.next,audio.sfxGain);
  assert.equal(audio.areaStart(2,'cast_mage_ult'),false);
});

test('ending during attack fades for .25 seconds and releases the graph after both sources stop',()=>{
  const audio=fixture();
  audio.areaStart('zone','area_mage_ult');
  const voice=audio.areaVoices.get('zone');
  const [tone,air]=voice.sources;
  const nodes=[tone,air,air.next,air.next.next,voice.envelope,voice.spatial,voice.panner];
  audio.ctx.currentTime=1.03;
  assert.ok(audio.areaEnd('zone'));
  assert.equal(audio.areaEnd('zone'),false);
  assert.equal(audio.areaVoices.size,0);
  const [cancel,hold,ramp]=voice.envelope.gain.events.slice(-3);
  assert.deepEqual(cancel,['cancel',1.03]);
  assert.equal(hold[0],'set');
  assert.ok(Math.abs(hold[1]-.026)<1e-9);
  assert.equal(hold[2],1.03);
  assert.deepEqual(ramp,['ramp',0,1.28]);
  for(const source of voice.sources) assert.deepEqual(source.stops,[1.28]);
  tone.finish();
  assert.equal(nodes.some(node=>node.disconnects),false);
  air.finish();
  assert.equal(audio.active.size,0);
  assert.ok(nodes.every(node=>node.disconnects===1));
});

test('late completion of a fading voice preserves a reused ID',()=>{
  const audio=fixture();
  audio.areaStart('zone','area_tank_ult');
  const old=audio.areaVoices.get('zone');
  audio.ctx.currentTime=2;
  audio.areaEnd('zone');
  audio.areaStart('zone','area_mage_ult');
  const replacement=audio.areaVoices.get('zone');
  for(const source of old.sources) source.finish();
  assert.equal(audio.areaVoices.get('zone'),replacement);
  audio.stop();
  assert.equal(audio.areaVoices.size,0);
  assert.equal(audio.active.size,0);
});

test('locked, muted and out-of-range areas can start when audible, and suspended endings clean up immediately',()=>{
  const audio=fixture();
  const ctx=audio.ctx;
  const zone={style:'spin',x:52,y:-48};
  const world={_zones:[zone],player:{x:26,y:-48}};
  audio.ctx=null;
  audio.syncAreaSounds(world);
  assert.equal(audio.active.size,0);
  audio.ctx=ctx;
  audio.setMuted(true);
  audio.syncAreaSounds(world);
  assert.equal(audio.active.size,0);
  audio.setMuted(false);
  audio.syncAreaSounds(world);
  assert.equal(audio.active.size,0);
  world.player.x=46;
  audio.syncAreaSounds(world);
  const voice=audio.areaVoices.get(zone);
  assert.ok(voice);
  audio.setMuted(true);
  assert.deepEqual(audio.outputGain.gain.events.at(-1),['target',0,1,.03]);
  audio.setMuted(false);
  world.player.x=52;
  audio.syncAreaSounds(world);
  assert.equal(audio.areaVoices.get(zone),voice);
  assert.deepEqual(voice.panner.pan.events.at(-1),['target',0,1,.03]);
  ctx.state='suspended';
  audio.syncAreaSounds(null);
  assert.equal(audio.areaVoices.size,0);
  assert.equal(audio.active.size,0);
  for(const source of voice.sources) {
    assert.deepEqual(source.stops,[1]);
    assert.equal(source.disconnects,1);
  }
  ctx.state='running';
  audio.syncAreaSounds(world);
  assert.ok(audio.areaVoices.has(zone));
  world.winner='blue';
  audio.syncAreaSounds(world);
  assert.equal(audio.areaVoices.size,0);
});

function cast(heroId,slot) {
  const world=new World({heroId,noBots:true,noSpawns:true});
  const p=world.player;
  p.skillLevels[slot]=1;
  assert.ok(world.command({type:'cast',slot,x:p.x+1,y:p.y}).ok);
  return world;
}

function step(world,audio) {
  world.step(1/30);
  audio.ctx.currentTime+=1/30;
  audio.syncAreaSounds(world);
}

const ults=[
  ['fighter','spin',98],
  ['mage','mage',261.63],
  ['marksman','arrows',165],
  ['tank','tank',55]
];
for(const [hero,style,hz] of ults) {
  test(hero+' ult tracks the real area from creation to expiry',()=>{
    const audio=fixture(), world=cast(hero,2);
    if(hero==='tank') {
      audio.syncAreaSounds(world);
      assert.equal([...audio.areaVoices.keys()].some(id=>typeof id==='object'),false);
      for(let i=0;i<60&&!world._zones.length;i++) step(world,audio);
    } else audio.syncAreaSounds(world);
    const [zone]=world._zones;
    assert.equal(zone?.style,style);
    const voice=audio.areaVoices.get(zone);
    assert.equal(voice?.sources[0].frequency.value,hz);
    for(let i=0;i<300&&world._zones.includes(zone);i++) step(world,audio);
    assert.equal(world._zones.includes(zone),false);
    assert.equal(audio.areaVoices.has(zone),false);
    assert.deepEqual(voice.sources[0].stops,[audio.ctx.currentTime+.25]);
  });
}

test('the mage well ends at the burst',()=>{
  const audio=fixture();
  const mage=cast('mage',1);
  const job=mage._pending.find(job=>job.vfx==='mage_s2_burst');
  audio.syncAreaSounds(mage);
  assert.ok(audio.areaVoices.has(job));
  for(let i=0;i<60&&mage._pending.includes(job);i++) step(mage,audio);
  assert.ok(mage.effects.some(fx=>fx.vfx==='mage_s2_burst'));
  assert.equal(audio.areaVoices.has(job),false);
});

test('a following zone ends on caster death',()=>{
  const audio=fixture();
  const fighter=cast('fighter',2);
  const [zone]=fighter._zones;
  audio.syncAreaSounds(fighter);
  assert.ok(audio.areaVoices.has(zone));
  fighter.player.alive=false;
  fighter.player.respawnTimer=1;
  step(fighter,audio);
  assert.equal(fighter.player.alive,false);
  assert.equal(audio.areaVoices.has(zone),false);
});

test('pause ends live voices and resume only restarts areas still present',()=>{
  const audio=fixture();
  const world=cast('marksman',2), [zone]=world._zones;
  audio.syncAreaSounds(world);
  const first=audio.areaVoices.get(zone);
  assert.ok(first);
  world.paused=true;
  audio.syncAreaSounds(world);
  assert.equal(audio.areaVoices.size,0);
  assert.deepEqual(first.sources[0].stops,[1.25]);
  world.paused=false;
  audio.syncAreaSounds(world);
  assert.ok(audio.areaVoices.has(zone));
  assert.notEqual(audio.areaVoices.get(zone),first);
  world._zones.length=0;
  audio.syncAreaSounds(world);
  assert.equal(audio.areaVoices.has(zone),false);
});

test('unknown zone styles use damage-type beds with a generic fallback',()=>{
  const audio=fixture();
  const zones=['magic','physical','true'].map(dtype=>({dtype,x:54,y:-54}));
  audio.syncAreaSounds({_zones:zones,player:{x:54,y:-54}});
  assert.deepEqual(zones.map(zone=>audio.areaVoices.get(zone).sources[0].frequency.value),[220,82.41,110]);
  audio.syncAreaSounds(null);
  assert.equal(audio.areaVoices.size,0);
});


const ambience=(audio,cutoff)=>[...audio.areaVoices.values()].find(voice=>
  voice.sources.some(source=>source.loop&&source.next?.frequency?.value===cutoff));

test('river and moving brush can overlap skill zones without a proximity loop from a nearby camp',()=>{
  const audio=fixture(), world=new World({noBots:true,noSpawns:true});
  const player=world.player;
  audio.syncAreaSounds(world);
  assert.equal(ambience(audio,950),undefined);
  assert.equal(ambience(audio,2100),undefined);

  Object.assign(player,MAP.river[1]);
  audio.syncAreaSounds(world);
  const river=ambience(audio,950);
  assert.ok(river);
  assert.equal(river.sources[0].loop,true);
  assert.equal(river.panner.next,audio.sfxGain);
  assert.ok(river.level<=.04);
  assert.equal(river.spatial.gain.value,1);
  assert.equal(river.panner.pan.value,0);
  assert.deepEqual(river.envelope.gain.events,[['set',0,1],['ramp',river.level,1.22]]);

  Object.assign(player,{x:-10,y:4});
  const zone={style:'mage',x:player.x,y:player.y};
  world._zones.push(zone);
  audio.syncAreaSounds(world);
  // Inside the former jungle falloff around camp 2, but outside the brush.
  assert.equal(ambience(audio,2100),undefined);
  assert.equal(ambience(audio,3400),undefined);
  assert.equal(audio.areaVoices.size,2);
  assert.ok(audio.areaVoices.has(zone));
  assert.equal(ambience(audio,950),river);
  const [,riverGain,,smoothing]=river.spatial.gain.events.at(-1);
  assert.ok(riverGain>0&&riverGain<1);
  assert.equal(smoothing,.12);
  assert.ok(river.panner.pan.events.at(-1)[1]>0);

  Object.assign(player,{x:-12,y:0,_vx:1,_vy:0});
  audio.syncAreaSounds(world);
  const brush=ambience(audio,3400);
  assert.ok(brush);
  assert.ok(brush.level<river.level);
  assert.equal(brush.panner.next,audio.sfxGain);
  assert.equal(ambience(audio,950),river);
  assert.ok(audio.areaVoices.has(zone));
  assert.equal(audio.areaVoices.size,3);

  Object.assign(player,MAP.camps[2]);
  audio.ctx.currentTime=2;
  audio.syncAreaSounds(world);
  assert.equal(ambience(audio,2100),undefined);
  assert.equal(ambience(audio,3400),undefined);
  assert.ok(audio.areaVoices.has(zone));
  assert.equal(audio.areaVoices.size,1);
  assert.equal(ambience(audio,950),undefined);
  assert.deepEqual(river.sources[0].stops,[2.25]);
  river.sources[0].finish();
  assert.equal(river.sources[0].disconnects,1);

  Object.assign(player,MAP.fountains.blue);
  audio.syncAreaSounds(world);
  assert.equal(ambience(audio,2100),undefined);
  assert.deepEqual(brush.sources[0].stops,[2.25]);
});

test('all 12 jungle camps stay quiet at rest, on movement and on stopping in the real World',()=>{
  const camps=MAP.camps.filter(camp=>camp.side!=='neutral');
  assert.equal(camps.length,12);
  for(const camp of camps) {
    const audio=fixture(), world=new World({heroId:'fighter',noBots:true,noSpawns:true});
    const player=world.player;
    Object.assign(player,{x:camp.x,y:camp.y});
    const check=(phase,moving)=>{
      step(world,audio);
      const label=`camp ${camp.id}, ${phase}`;
      assert.ok(Math.hypot(player.x-camp.x,player.y-camp.y)<camp.radius,label);
      assert.equal(Math.hypot(player._vx,player._vy)>.25,moving,label);
      assert.equal(isInBush(player),false,label);
      // Test the whole mix, not just brushMix: the old 2100 Hz loop was independent.
      assert.equal(audio.areaVoices.size,0,label);
      assert.equal(audio.active.size,0,label);
    };
    check('idle',false);
    assert.ok(world.command({type:'move',x:0,y:0}).ok);
    check('moving',true);
    assert.ok(world.command({type:'stop'}).ok);
    check('stopped',false);
  }
});

test('brush ambience stays silent outside polygon edges, starts when moving inside, and releases smoothly during attack',()=>{
  const audio=fixture();
  const [brush]=MAP.bushes;
  const edge=Math.max(...brush.map(point=>point.x));
  const world={player:{x:edge+1,y:-35}};
  audio.syncAreaSounds(world);
  assert.equal(ambience(audio,3400),undefined);

  audio.ctx.currentTime=1.06;
  world.player.x=edge-1;
  audio.syncAreaSounds(world);
  const voice=ambience(audio,3400);
  assert.ok(voice);
  assert.equal(voice.spatial.gain.value,1);
  assert.equal(voice.panner.pan.value,0);

  audio.ctx.currentTime=1.11;
  world.player.x=edge-1.4;
  audio.syncAreaSounds(world);
  assert.equal(ambience(audio,3400),voice);
  assert.deepEqual(voice.spatial.gain.events.at(-1),['target',1,1.11,.12]);
  assert.deepEqual(voice.panner.pan.events.at(-1),['target',0,1.11,.12]);

  audio.ctx.currentTime=1.17;
  world.player.x=edge+1;
  audio.syncAreaSounds(world);
  assert.equal(ambience(audio,3400),undefined);
  assert.ok(Math.abs(voice.envelope.gain.events.at(-2)[1]-voice.level/2)<1e-9);
  assert.deepEqual(voice.sources[0].stops,[1.42]);
});

test('brushMix returns gain=0 outside bushes including <3 units from edge, jungle camp centers, river and lanes',()=>{
  const audio=fixture();
  for(const brushIndex of [0,16,17,18,19]) {
    const brush=MAP.bushes[brushIndex];
    const maxX=Math.max(...brush.map(point=>point.x));
    const midY=(Math.min(...brush.map(point=>point.y))+Math.max(...brush.map(point=>point.y)))/2;
    for(const gap of [.05,.5,1,2.5]) {
      const outside={x:maxX+gap,y:midY,_vx:6,_vy:0};
      assert.equal(isInBush(outside),false,`bush ${brushIndex} +${gap}`);
      assert.equal(brushMix(outside).gain,0,`bush ${brushIndex} +${gap}`);
      audio.syncAreaSounds({player:outside});
      assert.equal(ambience(audio,3400),undefined,`sync bush ${brushIndex} +${gap}`);
    }
  }

  for(const camp of MAP.camps) {
    const atCamp={x:camp.x,y:camp.y,_vx:6,_vy:0};
    assert.equal(isInBush(atCamp),false,`camp ${camp.id}`);
    assert.equal(brushMix(atCamp).gain,0,`camp ${camp.id}`);
    audio.syncAreaSounds({player:atCamp});
    assert.equal(ambience(audio,3400),undefined,`sync camp ${camp.id}`);
  }

  for(const point of [...MAP.river,{x:0,y:0},MAP.fountains.blue,MAP.fountains.red]) {
    const moving={x:point.x,y:point.y,_vx:6,_vy:0};
    assert.equal(isInBush(moving),false);
    assert.equal(brushMix(moving).gain,0);
  }
});

test('brushMix is silent when stationary or micro-jittering inside a bush and active when moving',()=>{
  const [brush]=MAP.bushes;
  const cx=(Math.min(...brush.map(p=>p.x))+Math.max(...brush.map(p=>p.x)))/2;
  const cy=(Math.min(...brush.map(p=>p.y))+Math.max(...brush.map(p=>p.y)))/2;
  assert.equal(isInBush({x:cx,y:cy}),true);
  assert.equal(brushMix({x:cx,y:cy}).gain,0);
  assert.equal(brushMix({x:cx,y:cy,_vx:0,_vy:0}).gain,0);
  assert.equal(brushMix({x:cx,y:cy,_vx:.05,_vy:.05}).gain,0);
  assert.equal(brushMix({x:cx,y:cy,_vx:1.2,_vy:0}).gain,1);
  assert.equal(brushMix({x:cx,y:cy,_vx:6,_vy:0}).gain,1);

  const audio=fixture();
  const world={player:{x:cx,y:cy}};
  audio.syncAreaSounds(world);
  assert.equal(ambience(audio,3400),undefined);

  audio.ctx.currentTime=1.06;
  world.player.x=cx+.002;
  audio.syncAreaSounds(world);
  assert.equal(ambience(audio,3400),undefined);

  audio.ctx.currentTime=1.12;
  world.player.y=cy+.4;
  audio.syncAreaSounds(world);
  const voice=ambience(audio,3400);
  assert.ok(voice);
  assert.equal(voice.spatial.gain.value,1);

  audio.ctx.currentTime=1.18;
  audio.syncAreaSounds(world);
  assert.equal(ambience(audio,3400),undefined);
});

test('real World bush audio matches sim inBush, sounds immediately on moving entry, and silences on stop or exit',()=>{
  const audio=fixture(), world=new World({heroId:'fighter',noBots:true,noSpawns:true});
  const player=world.player;
  assert.equal(player.speed,6.3);

  // Start <3 units outside center-left bush 16 (x in [-14,-10.5], y in [-4,4]).
  Object.assign(player,{x:-9.8,y:0});
  step(world,audio);
  assert.equal(isInBush(player),false);
  assert.equal(ambience(audio,3400),undefined);

  // Walk into bush 16: silent while outside (<3 units), immediate sound on entering frame.
  assert.ok(world.command({type:'move',x:-13.5,y:0}).ok);
  let enteredVoice=null;
  for(let i=0;i<20;i++) {
    step(world,audio);
    const voice=ambience(audio,3400);
    if(!isInBush(player)) {
      assert.equal(voice,undefined);
    } else {
      assert.ok(voice);
      assert.ok(voice.spatial.gain.value>0);
      enteredVoice=voice;
      break;
    }
  }
  assert.ok(enteredVoice);

  // Intermediate render frame without world.step must not stutter/drop the active brush voice.
  audio.ctx.currentTime+=1/60;
  audio.syncAreaSounds(world);
  assert.equal(ambience(audio,3400),enteredVoice);

  // Continue moving inside bush long enough for sim visibility tick (0.2s) to sync player.inBush.
  for(let i=0;i<8;i++) step(world,audio);
  assert.equal(isInBush(player),true);
  assert.equal(player.inBush,16);
  assert.equal(ambience(audio,3400),enteredVoice);

  // Stop inside bush: sim inBush stays 16, brush audio immediately ends.
  assert.ok(world.command({type:'stop'}).ok);
  step(world,audio);
  assert.equal(isInBush(player),true);
  assert.equal(player.inBush,16);
  assert.equal(ambience(audio,3400),undefined);
  for(let i=0;i<8;i++) {
    step(world,audio);
    assert.equal(player.inBush,16);
    assert.equal(ambience(audio,3400),undefined);
  }

  // Resume moving inside bush: brush audio comes back.
  assert.ok(world.command({type:'move',x:-10.8,y:0}).ok);
  step(world,audio);
  assert.equal(isInBush(player),true);
  assert.ok(ambience(audio,3400));

  // Walk back out of bush: silent on the first step outside even while <3 units from edge.
  assert.ok(world.command({type:'move',x:-9.2,y:0}).ok);
  let exited=false;
  for(let i=0;i<25;i++) {
    step(world,audio);
    if(!isInBush(player)) {
      assert.equal(ambience(audio,3400),undefined);
      exited=true;
      break;
    }
  }
  assert.ok(exited);
});

test('both bases share the same quiet tone and air with a falloff outside the core',()=>{
  for(const [team,direction] of [['blue',1],['red',-1]]) {
    const audio=fixture();
    const world={player:{...MAP.fountains[team]}};
    audio.syncAreaSounds(world);
    const voice=ambience(audio,520);
    assert.ok(voice,team);
    assert.equal(voice.sources[0].frequency.value,130.81);
    assert.equal(voice.sources[1].loop,true);
    assert.equal(voice.panner.next,audio.sfxGain);
    assert.equal(voice.spatial.gain.value,1);
    assert.deepEqual(voice.envelope.gain.events.at(-1),['ramp',voice.level,1.22]);

    audio.ctx.currentTime=2;
    const core=MAP.cores[team];
    Object.assign(world.player,{x:core.x+7*direction,y:core.y});
    audio.syncAreaSounds(world);
    assert.equal(ambience(audio,520),voice);
    const [,gain,,smoothing]=voice.spatial.gain.events.at(-1);
    assert.ok(gain>0&&gain<1);
    assert.equal(smoothing,.12);
    assert.ok(voice.panner.pan.events.at(-1)[1]*direction<0);

    audio.ctx.currentTime=3;
    world.player.x=core.x+12*direction;
    audio.syncAreaSounds(world);
    assert.equal(ambience(audio,520),undefined);
    for(const source of voice.sources) {
      assert.deepEqual(source.stops,[3.25]);
      source.finish();
    }
    assert.equal(voice.spatial.disconnects,1);
  }
});

test('ambient loops handle volume, missing buffers, battle lifecycle and stop through frame sync',()=>{
  const audio=fixture();
  const world={player:{...MAP.river[1],alive:true}};
  const buffer=audio.noiseBuffer;
  audio.noiseBuffer=null;
  audio.syncAreaSounds(world);
  assert.equal(audio.active.size,0);
  audio.noiseBuffer=buffer;
  audio.setVolumes({sfx:0});
  audio.syncAreaSounds(world);
  assert.equal(audio.active.size,0);
  audio.setVolumes({sfx:.9});

  for(const [state,key,off] of [
    [world,'paused',true],[world,'winner','blue'],[world.player,'alive',false]
  ]) {
    audio.syncAreaSounds(world);
    const voice=ambience(audio,950);
    assert.ok(voice);
    state[key]=off;
    audio.syncAreaSounds(world);
    assert.equal(audio.areaVoices.size,0);
    assert.deepEqual(voice.sources[0].stops,[audio.ctx.currentTime+.25]);
    voice.sources[0].finish();
    delete state[key];
  }

  audio.syncAreaSounds(world);
  const first=ambience(audio,950);
  audio.ctx.state='suspended';
  audio.syncAreaSounds(null);
  assert.equal(first.sources[0].disconnects,1);
  assert.equal(audio.active.size,0);
  audio.ctx.state='running';
  audio.syncAreaSounds(world);
  assert.ok(ambience(audio,950));
  audio.stop();
  assert.equal(audio.areaVoices.size,0);
  assert.equal(audio.active.size,0);
});

test('sustained skill sounds share combat compression while ambient beds feed SFX directly',()=>{
  const audio=fixture();
  audio.combatCompressor=audio.ctx.createGain();
  assert.ok(audio.areaStart('skill','area_fighter_ult'));
  assert.ok(audio.areaStart('river','ambient_river'));
  assert.equal(audio.areaVoices.get('skill').panner.next,audio.combatCompressor);
  assert.equal(audio.areaVoices.get('river').panner.next,audio.sfxGain);
});
