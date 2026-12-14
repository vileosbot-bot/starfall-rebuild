import test from 'node:test';
import assert from 'node:assert/strict';
import { GameAudio, ANN_VARIANT_KEYS, isEnemyVariant, jitterFor, resolvePitch, variantLevel, MASTER_CHAIN, makeSoftClipCurve } from '../dist/audio.js';

const near=(x,y)=>Math.abs(x-y)<1e-9;
const approx=(x,y)=>assert.ok(near(x,y), `${x} != ${y}`);

function spied() {
  const audio=new GameAudio(), tones=[], noises=[];
  const gainNode=()=>({gain:{value:1,setTargetAtTime(){}}});
  audio.ctx={state:'running',currentTime:10};
  audio.master=gainNode();
  audio.sfxGain=gainNode();
  audio.musicGain=gainNode();
  audio.noiseBuffer={};
  audio._tone=(...a)=>tones.push(a);
  audio._noise=(...a)=>noises.push(a);
  audio.jitterRandom=()=>.5;
  function play(key,team) {
    audio.ctx.currentTime+=1;
    tones.length=0;
    noises.length=0;
    audio.play(key,team);
    return {tones:[...tones],noises:[...noises]};
  }
  return {audio,play};
}

const hasFreq=(tones,f)=>tones.some(a=>near(a[0],f));
const hasTone=(tones,f,t,v)=>tones.some(a=>near(a[0],f)&&a[2]===t&&near(a[3],v));

test('enemy announcement variant is restricted to the 13 frozen keys', () => {
  assert.deepEqual(ANN_VARIANT_KEYS,[
    'ann_first_blood','ann_double_kill','ann_triple_kill','ann_quadra_kill',
    'ann_penta_kill','ann_killing_spree','ann_unstoppable','ann_legendary',
    'ann_shutdown','ann_ace','ann_tower_destroyed','ann_epic_slain','ann_super_minions',
  ]);
  assert.ok(Object.isFrozen(ANN_VARIANT_KEYS));
  assert.equal(isEnemyVariant('ann_first_blood','red'),true);
  assert.equal(isEnemyVariant('ann_first_blood','blue'),false);
  assert.equal(isEnemyVariant('ann_match_start','red'),false);
  assert.equal(isEnemyVariant('cast_tank_s1','red'),false);
  assert.equal(isEnemyVariant(undefined,'red'),false);
});

test('jitter uses per-sound defaults and all announcements have zero jitter', () => {
  for(const [key,value] of [
    ['ann_penta_kill',0],['ann_epic_spawn',0],['attack',.03],['hit_crit',.03],
    ['cast_mage_ult',.02],['fx_tank_ult_land',.035],['atk_panyue_hit',.04],['kill',.01],['ui',0],
    ['coin_big',0],['unknown_key',.02],[undefined,.02],
  ]) assert.equal(jitterFor(key),value, String(key));
});

test('pitch applies enemy downshift only to whitelisted announcements', () => {
  approx(resolvePitch('ann_first_blood','red',0),.84);
  approx(resolvePitch('ann_first_blood','red',1),.84);
  assert.equal(resolvePitch('ann_first_blood','blue',0),1);
  assert.equal(resolvePitch('ann_match_start','red',0),1);
  approx(resolvePitch('hit','red',0),.97);
  approx(resolvePitch('hit','red',1),1.03);
  assert.equal(resolvePitch('hit','blue',.5),1);
  assert.equal(resolvePitch('attack','red',NaN),1);
  assert.equal(resolvePitch('attack','red',undefined),1);
  approx(resolvePitch('attack','red',-1),.97);
  approx(resolvePitch('attack','red',2),1.03);
});

test('enemy variant suppresses high sine layers and dims triangle tones', () => {
  assert.equal(variantLevel('ann_first_blood','red',1318.5,'sine',.09),0);
  approx(variantLevel('ann_first_blood','red',440,'triangle',.16),.136);
  assert.equal(variantLevel('ann_first_blood','red',146.83,'sine',.2),.2);
  assert.equal(variantLevel('ann_first_blood','blue',1318.5,'sine',.09),.09);
  assert.equal(variantLevel('ann_match_start','red',1174.66,'sine',.07),.07);
});

test('play wires enemy timbre, unchanged non-variant tones and hit jitter', () => {
  const {audio,play}=spied();
  const blue=play('ann_first_blood','blue');
  for(const f of [440,880,1318.5,146.83]) assert.ok(hasFreq(blue.tones,f));
  assert.ok(!hasFreq(blue.tones,220));
  const red=play('ann_first_blood','red');
  assert.ok(!hasFreq(red.tones,1318.5*.84));
  assert.ok(hasTone(red.tones,440*.84,'triangle',.16*.85));
  assert.ok(hasTone(red.tones,440*.84/2,'sine',.16*.35));
  assert.ok(hasTone(red.tones,146.83*.84,'sine',.2));
  const startBlue=play('ann_match_start','blue');
  const startRed=play('ann_match_start','red');
  assert.ok(startBlue.tones.length>0);
  assert.deepEqual(startRed.tones,startBlue.tones);
  audio.jitterRandom=()=>0;
  const hit=play('hit','red');
  assert.ok(hit.tones.length>0);
  approx(hit.tones[0][0],108*.97);
});

test('play samples its injected jitter random source once per playback', () => {
  assert.equal(new GameAudio().jitterRandom,Math.random);
  const {audio,play}=spied();
  let calls=0;
  audio.jitterRandom=()=>{ calls++; return .5; };
  play('ann_first_blood','red');
  play('hit','red');
  assert.equal(calls,2);
});

test('each basic and skill impact varies pitch coherently across its layers', () => {
  const {audio,play}=spied();
  for(const [key,spread] of [
    ['atk_panyue_hit',.04],['atk_chijin_hit',.04],['atk_yeque_hit',.04],
    ['atk_xingli_hit',.04],['atk_fengling_hit',.04],
    ['fx_tank_s1_impact',.035],['fx_mage_s2_burst',.035],['fx_marksman_s1_hit',.035],
    ['fx_assassin_s2_hit',.035],['fx_fighter_ult_tick',.035],['hit_magic',.03]
  ]) {
    let samples=0;
    const render=random=>{
      audio.jitterRandom=()=>{samples++;return random;};
      return play(key);
    };
    const mid=render(.5);
    assert.ok(mid.tones.length>0,key);
    for(const [random,ratio] of [[0,1-spread],[1,1+spread]]) {
      const variant=render(random);
      assert.equal(variant.tones.length,mid.tones.length,key);
      for(const [i,tone] of variant.tones.entries()) {
        approx(tone[0],mid.tones[i][0]*ratio);
        if(tone[5]!==null) approx(tone[5],mid.tones[i][5]*ratio);
        assert.deepEqual(tone.slice(1,5),mid.tones[i].slice(1,5),key);
      }
      assert.equal(variant.noises.length,mid.noises.length,key);
      for(const [i,noise] of variant.noises.entries()) approx(noise[2],mid.noises[i][2]*ratio);
    }
    assert.equal(samples,3,key);
  }
});

test('kill rises from a short accent while tower collapses into a delayed rubble tail', () => {
  const {play}=spied();
  const kill=play('kill');
  const melody=kill.tones.filter(tone=>tone[2]==='triangle');
  assert.ok(melody.length>=3);
  assert.ok(melody.every((tone,i)=>i===0?tone[4]>0:tone[0]>melody[i-1][0]&&tone[4]>melody[i-1][4]));
  assert.equal(kill.noises[0][3],0);
  assert.ok(kill.noises[0][0]<.06);

  const tower=play('tower');
  assert.ok(tower.tones.every(tone=>tone[5]<tone[0]));
  assert.equal(tower.noises[0][3],0);
  assert.ok(tower.noises.some(noise=>noise[3]>0&&noise[2]<tower.noises[0][2]&&noise[0]>tower.noises[0][0]));
});

test('queued kill and tower cues layer longer signatures over their short event feedback', () => {
  const {audio,play}=spied();
  const ducks=[];
  audio.duck=(...args)=>ducks.push(args);
  const lastEnd=({tones,noises})=>Math.max(
    ...tones.map(([,duration,,,delay])=>duration+delay),
    ...noises.map(([duration,,,delay])=>duration+delay)
  );
  const killEnd=lastEnd(play('kill'));
  const towerEnd=lastEnd(play('tower'));
  assert.deepEqual(ducks.splice(0),[[.65,.24],[.65,.24]]);

  for(const key of [
    'first_blood','double_kill','triple_kill','quadra_kill','penta_kill',
    'killing_spree','unstoppable','legendary','shutdown','ace'
  ]) {
    const cue=play('ann_'+key,'blue');
    assert.ok(cue.tones.some(([hz,,type])=>hz<200&&type==='sine'),key);
    assert.ok(cue.tones.some(([,,type,,delay])=>type==='triangle'&&delay>0),key);
    assert.ok(cue.noises.length>0,key);
    assert.ok(lastEnd(cue)>killEnd,key);
  }

  const tower=play('ann_tower_destroyed','blue');
  const enemyTower=play('ann_tower_destroyed','red');
  assert.ok(tower.noises[0][1]<.12);
  assert.ok(lastEnd(tower)>towerEnd);
  assert.ok(tower.noises.some(([duration,,cutoff,delay])=>duration>.25&&cutoff<600&&delay>.2));
  assert.ok(hasTone(enemyTower.tones,369.99*.84,'triangle',.14*.85));
  assert.deepEqual(ducks,[]);
});

function makeParam(value=0) {
  return {value,targets:[],cancelScheduledValues(){},setTargetAtTime(value,now,timeConstant){
    this.value=value;
    this.targets.push([value,now,timeConstant]);
  }};
}

function makeNode() {
  return {connections:[],connect(node){this.connections.push(node); return node;}};
}

class FakeCtx {
  constructor() {
    this.state='running';
    this.currentTime=1;
    this.sampleRate=44100;
    this.destination={};
    this.nodes=[];
  }
  createGain() {
    const node={...makeNode(),gain:makeParam(1)};
    this.nodes.push(node);
    return node;
  }
  createBiquadFilter() {
    const node={...makeNode(),frequency:makeParam()};
    this.nodes.push(node);
    return node;
  }
  createDynamicsCompressor() {
    const node={...makeNode(),threshold:makeParam(),knee:makeParam(),ratio:makeParam(),attack:makeParam(),release:makeParam()};
    this.nodes.push(node);
    return node;
  }
  createWaveShaper() {
    const node={...makeNode(),curve:null};
    this.nodes.push(node);
    return node;
  }
  createBuffer(channels,length,sampleRate) {
    const data=Array.from({length:channels},()=>new Float32Array(length));
    const buffer={length,sampleRate,numberOfChannels:channels,getChannelData(i){return data[i];}};
    this.nodes.push(buffer);
    return buffer;
  }
  async resume() { this.state='running'; }
}

class FakeCtxWithoutWaveShaper extends FakeCtx {
  constructor() {
    super();
    this.createWaveShaper=undefined;
  }
}

async function withFakeAudioContext(Ctx,fn) {
  const had=Object.hasOwn(globalThis,'AudioContext');
  const previous=globalThis.AudioContext;
  try {
    globalThis.AudioContext=Ctx;
    const audio=new GameAudio();
    assert.equal(await audio.unlock(),true);
    await fn(audio);
  } finally {
    if(had) globalThis.AudioContext=previous;
    else delete globalThis.AudioContext;
  }
}

test('master chain constants and soft clip curve match the specified formula', () => {
  assert.deepEqual(MASTER_CHAIN,{preGain:.8,postGain:1.13,trimGain:.5,smoothing:.03,variantPitch:.84});
  assert.ok(Object.isFrozen(MASTER_CHAIN));
  const curve=makeSoftClipCurve();
  assert.ok(curve instanceof Float32Array);
  assert.equal(curve.length,4097);
  const edge=(.72+.28*Math.tanh((2-.72)/.28))*.985;
  assert.equal(curve[0],Math.fround(-edge));
  assert.equal(curve[4096],Math.fround(edge));
  assert.ok(Math.abs(curve[0]+.985)<1e-4);
  assert.ok(Math.abs(curve[4096]-.985)<1e-4);
  assert.equal(curve[2048],0);
  for(let i=1;i<curve.length;i++) assert.ok(curve[i]>=curve[i-1]);
  assert.deepEqual([...makeSoftClipCurve(3)],[curve[0],0,curve[4096]]);
  assert.equal(makeSoftClipCurve(NaN).length,4097);
  assert.equal(makeSoftClipCurve(1).length,4097);
});

test('unlock wires buses through pre gain, compressor, post gain, trim, shaper and output', async () => {
  await withFakeAudioContext(FakeCtx,audio=>{
    assert.equal(audio.master.gain.value,.8);
    assert.equal(audio.sfxGain.connections[0],audio.master);
    assert.deepEqual(audio.routineGain.connections,[audio.combatCompressor]);
    assert.deepEqual(audio.combatCompressor.connections,[audio.sfxGain]);
    const {threshold,knee,ratio,attack,release}=audio.combatCompressor;
    assert.deepEqual([threshold.value,knee.value,ratio.value,attack.value,release.value],[-18,6,8,.003,.16]);
    assert.equal(audio.routineGain.gain.value,1);
    assert.deepEqual(audio.musicGain.connections,[audio.musicLowpass]);
    assert.deepEqual(audio.musicLowpass.connections,[audio.master]);
    const limiter=audio.master.connections[0];
    assert.deepEqual([limiter.threshold.value,limiter.knee.value,limiter.ratio.value,limiter.attack.value,limiter.release.value],[-9,6,8,.003,.2]);
    assert.equal(limiter.connections[0],audio.postGain);
    assert.equal(audio.postGain.gain.value,1.13);
    assert.equal(audio.postGain.connections[0],audio.trimGain);
    assert.equal(audio.trimGain.gain.value,.5);
    assert.equal(audio.trimGain.connections[0],audio.waveshaper);
    assert.equal(audio.waveshaper.curve.length,4097);
    assert.equal(audio.waveshaper.connections[0],audio.outputGain);
    assert.equal(audio.outputGain.gain.value,.8);
    assert.equal(audio.outputGain.connections[0],audio.ctx.destination);
  });
});

test('master volume and mute affect output gain without changing the pre gain', async () => {
  await withFakeAudioContext(FakeCtx,audio=>{
    audio.setVolumes({master:.7,sfx:.6,music:.4});
    assert.equal(audio.outputGain.gain.value,.7);
    assert.equal(audio.sfxGain.gain.value,.6);
    assert.equal(audio.musicGain.gain.value,.4);
    assert.equal(audio.master.gain.value,.8);
    for(const param of [audio.outputGain.gain,audio.sfxGain.gain,audio.musicGain.gain]) {
      assert.deepEqual(param.targets.at(-1),[param.value,1,.03]);
    }
    audio.setMuted(true);
    assert.equal(audio.outputGain.gain.targets.at(-1)[0],0);
    assert.equal(audio.master.gain.value,.8);
    audio.setMuted(false);
    audio.setVolumes({master:2.5});
    assert.equal(audio.outputGain.gain.targets.at(-1)[0],1);
    assert.equal(audio.master.gain.value,.8);
    assert.equal(audio.master.gain.targets.length,0);
    for(const param of [audio.outputGain.gain,audio.sfxGain.gain,audio.musicGain.gain]) {
      assert.ok(param.targets.every(a=>a[2]===.03));
    }
  });
});

test('unlock bypasses the shaper when createWaveShaper is unavailable', async () => {
  await withFakeAudioContext(FakeCtxWithoutWaveShaper,audio=>{
    assert.equal(audio.waveshaper,null);
    assert.equal(audio.trimGain.connections[0],audio.outputGain);
    assert.equal(audio.outputGain.connections[0],audio.ctx.destination);
  });
});

test('the combat compressor receives the mixed ordinary battle cues and leaves foreground cues direct', async () => {
  await withFakeAudioContext(FakeCtx,audio=>{
    const inputs=[];
    audio._tone=(...args)=>inputs.push(args[7]);
    audio._noise=(...args)=>inputs.push(args[6]);
    const sources=key=>{
      const start=inputs.length;
      audio.play(key);
      const added=inputs.slice(start);
      assert.ok(added.length>0,key);
      return new Set(added);
    };
    assert.deepEqual(sources('attack'),new Set([audio.routineGain]));
    assert.deepEqual(sources('cast_mage_s2'),new Set([audio.combatCompressor]));
    assert.deepEqual(sources('fx_mage_s2_burst'),new Set([audio.combatCompressor]));
    assert.deepEqual(sources('hit_crit'),new Set([audio.combatCompressor]));
    assert.deepEqual(sources('fx_tank_ult_land'),new Set([null]));
    assert.deepEqual(sources('ann_first_blood'),new Set([null]));
    assert.deepEqual(sources('ui'),new Set([null]));
  });
});
