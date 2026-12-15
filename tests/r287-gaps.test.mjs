import test from 'node:test';
import assert from 'node:assert/strict';
import { GameAudio, AnnounceVoice, scheduleAnnounces, midiToFreq, CHORD_PROGRESSION, FX_ALIAS_MAP, BASIC_SOUNDS, MONSTER_SOUNDS, ANNOUNCE_LEN } from '../dist/audio.js';

const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-12, `${actual} != ${expected}`);
function spied() {
  const audio=new GameAudio();
  audio.ctx={state:'running',currentTime:10};
  audio.jitterRandom=()=>.5;
  const tones=[], noises=[];
  audio._tone=(...args)=>tones.push(args);
  audio._noise=(...args)=>noises.push(args);
  return {audio,tones,noises};
}
function param(value=0) {
  return {value,targets:[],setValueAtTime(v){this.value=v;},
    setTargetAtTime(...args){this.targets.push(args);this.value=args[0];},
    cancelScheduledValues(){},exponentialRampToValueAtTime(v){this.value=v;},
    linearRampToValueAtTime(v){this.value=v;}};
}
function node() {return {gain:param(1),frequency:param(),connect(){},disconnect(){}};}
class FakeContext {
  constructor(options) {this.options=options;this.currentTime=10;this.state='running';this.sampleRate=8000;this.destination=node();}
  createGain(){return node();}
  createBiquadFilter(){return node();}
  createDynamicsCompressor(){return {...node(),threshold:param(),knee:param(),ratio:param(),attack:param(),release:param()};}
  createBuffer(channels,length){const data=Array.from({length:channels},()=>new Float32Array(length));return {length,duration:length/this.sampleRate,getChannelData:i=>data[i]};}
  createOscillator(){return {...node(),start(){},stop(){}};}
  createBufferSource(){return {...node(),start(){},stop(){}};}
  async resume(){this.state='running';}
  async close(){this.state='closed';}
}

test('GAP-128 (fade portion): normal and settlement tracks use distinct fade lengths',()=>{
  const {audio}=spied();
  const fades=[];
  audio._fadeOutMusic=duration=>fades.push(duration);
  audio.setTrack('battle');
  assert.deepEqual(fades,[.45]);
  assert.equal(audio.trackFadeDur,.3);
  assert.equal(audio.trackFadeStart,10);
  audio.ctx.currentTime=12;
  audio.setTrack('victory');
  assert.deepEqual(fades,[.45,.12]);
  assert.equal(audio.trackFadeDur,.02);
  assert.equal(audio.trackFadeStart,12);
  audio.setTrack('victory');
  assert.deepEqual(fades,[.45,.12],'same track does not retrigger');
  audio.setTrack('defeat');
  assert.equal(audio.trackFadeDur,.02);
  audio.setTrack('menu');
  assert.deepEqual(fades,[.45,.12,.12,.45]);
  assert.equal(audio.trackFadeDur,.3);
});

test('GAP-131/158: interactive context, 60ms independent pump, no duplicate timer, stop and disposal cleanup',async()=>{
  const originals={AudioContext:Object.getOwnPropertyDescriptor(globalThis,'AudioContext'),setInterval:globalThis.setInterval,clearInterval:globalThis.clearInterval};
  const timers=new Map(), intervals=[], cleared=[];
  let nextId=0;
  globalThis.setInterval=(fn,ms)=>{const id=++nextId;intervals.push(ms);timers.set(id,fn);return id;};
  globalThis.clearInterval=id=>{cleared.push(id);timers.delete(id);};
  Object.defineProperty(globalThis,'AudioContext',{configurable:true,writable:true,value:FakeContext});
  const audio=new GameAudio(), steps=[];
  audio._stepMusic=(step,at)=>steps.push([step,at]);
  try {
    assert.equal(await audio.unlock(),true);
    assert.deepEqual(audio.ctx.options,{latencyHint:'interactive'});
    assert.deepEqual(intervals,[60]);
    assert.equal(timers.size,1);
    const tick=timers.get(1);
    assert.deepEqual(steps,[]);
    tick(); // no render update
    assert.deepEqual(steps,[[0,10]]);
    audio.update(); // legacy caller at the same audio time must not duplicate a note
    assert.deepEqual(steps,[[0,10]]);
    audio.ctx.currentTime+=audio.stepDur();
    tick();
    assert.deepEqual(steps.map(x=>x[0]),[0,1]);
    assert.equal(await audio.unlock(),true);
    assert.deepEqual(intervals,[60]);
    audio.ctx.state='suspended';
    audio.ctx.currentTime+=1;
    tick();
    assert.equal(steps.length,2);
    assert.equal(await audio.unlock(),true);
    assert.deepEqual(intervals,[60]);
    audio.stop();
    assert.deepEqual(cleared,[1]);
    assert.equal(timers.size,0);
    assert.equal(await audio.unlock(),true);
    assert.deepEqual(intervals,[60,60]);
    audio.dispose();
    assert.deepEqual(cleared,[1,2]);
    assert.equal(timers.size,0);
    assert.equal(await audio.unlock(),false);
  } finally {
    audio.dispose();
    globalThis.setInterval=originals.setInterval;
    globalThis.clearInterval=originals.clearInterval;
    if(originals.AudioContext) Object.defineProperty(globalThis,'AudioContext',originals.AudioContext);
    else delete globalThis.AudioContext;
  }
});

test('GAP-141: played, throttled, capped, stolen and peakVoices are separate lifetime counters',()=>{
  const {audio}=spied();
  audio.maxVoices=2;
  assert.deepEqual(audio.stats,{played:0,throttled:0,capped:0,stolen:0,peakVoices:0});
  assert.equal(audio.play('ui'),true);
  assert.equal(audio.play('ui'),false); // per-key cooldown
  assert.equal(audio.play('coin'),true);
  assert.equal(audio.play('coin_big'),false); // equal priority at global cap
  assert.equal(audio.play('ann_first_blood'),true); // steals oldest low-priority voice
  assert.deepEqual(audio.stats,{played:3,throttled:1,capped:1,stolen:1,peakVoices:2});
  assert.equal(audio.activeVoiceCount(),2);
  audio.ctx.currentTime+=10;
  audio.sweep();
  assert.equal(audio.activeVoiceCount(),0);
  assert.equal(audio.stats.peakVoices,2);
  audio.setMuted(true);
  assert.equal(audio.play('ui'),false);
  assert.equal(audio.stats.throttled,1,'muted is not a throttle');
});

test('GAP-141: shared combat burst and spatial skill merge count one rejection each',()=>{
  const {audio}=spied();
  for(const key of ['hit','hit_magic','atk_yeque_hit']) assert.equal(audio.play(key),true);
  assert.equal(audio.play('hit_physical'),false);
  assert.equal(audio.stats.throttled,1);
  audio.ctx.createGain=()=>node();
  const listener={x:0,y:0}, position={x:1,y:1};
  assert.equal(audio.play('fx_mage_s2_burst','blue',position,listener),true);
  assert.equal(audio.play('fx_mage_s2_burst','blue',position,listener),false);
  assert.equal(audio.stats.throttled,2);
});

test('GAP-144 (closed regression): settlement effects and announcement queue do not duck music',()=>{
  const {audio}=spied();
  const duck=[];
  audio.duck=(...args)=>duck.push(args);
  for(const key of ['victory','defeat']) {
    assert.equal(scheduleAnnounces([{key}],0,0).plays[0].duck,false);
    audio.setTrack('battle');
    assert.equal(audio.play('ann_'+key),true);
    assert.equal(audio.track,'battle');
    assert.equal(audio.play(key),true);
    assert.equal(audio.track,key);
    audio.ctx.currentTime+=3;
  }
  assert.deepEqual(duck,[]);
  assert.equal(scheduleAnnounces([{key:'first_blood'}],0,0).plays[0].duck,true);
  assert.equal(audio.play('kill'),true);
  assert.deepEqual(duck,[[.65,.24]]);
});

test('GAP-431 (pad/bell/star portion): menu durations and star offset match lT parameters',()=>{
  const {audio,tones}=spied();
  const s=audio.stepDur(), now=audio.ctx.currentTime;
  audio._rand=()=>.99; // no star
  audio._stepMusic(0,now,s,now);
  for(const midi of CHORD_PROGRESSION[0].pad) {
    assert.ok(tones.some(t=>t[0]===midiToFreq(midi)&&t[1]===s*8&&t[2]==='triangle'));
  }
  assert.ok(tones.some(t=>t[0]===midiToFreq(74)&&t[1]===Math.max(1.6,2*s*1.5)));
  tones.length=0;
  audio._stepMusic(120,now,s,now);
  assert.ok(CHORD_PROGRESSION[15].pad.every(midi=>tones.some(t=>t[0]===midiToFreq(midi)&&t[1]===s*4)));
  tones.length=0;
  audio._stepMusic(124,now,s,now);
  assert.ok([55,59,62,67].every(midi=>tones.some(t=>t[0]===midiToFreq(midi)&&t[1]===s*4)));
  tones.length=0;
  const rng=[0,.1,.5,.75,.2];
  audio._rand=()=>rng.shift();
  audio._stepMusic(1,now,s,now);
  assert.equal(tones.length,1);
  assert.equal(tones[0][1],1.3);
  near(tones[0][4],.75*s*.6);
  assert.deepEqual(rng,[]);
});

test('GAP-436 (rhythmic layers): signed +/-3ms arp, kick, snare and hats; snare layers share onset',()=>{
  for(const random of [0,1]) {
    const {audio,tones,noises}=spied();
    audio.setTrack('battle');
    audio.trackFadeDur=0;
    audio._rand=()=>random;
    const now=10, at=10.05, s=audio.stepDur(), offset=(random-.5)*.006;
    audio._stepMusic(68,at,s,now); // bar 4, beat 2: arp, kick, snare and hat
    const arp=tones.find(t=>t[1]===.28&&t[2]==='triangle');
    const kick=tones.find(t=>t[0]===150&&t[5]===50);
    const snare=tones.find(t=>t[0]===195&&t[5]===125);
    const snareNoise=noises.find(n=>n[5]==='bandpass');
    const hat=noises.find(n=>n[5]==='highpass');
    for(const delay of [arp[4],kick[4],snare[4],snareNoise[3],hat[3]]) near(delay,at-now+offset);
    assert.equal(snare[4],snareNoise[3]);
    tones.length=noises.length=0;
    audio._stepMusic(68,now,s,now);
    assert.ok(tones.every(t=>t[4]>=0));
    assert.ok(noises.every(n=>n[3]>=0));
  }
});

test('GAP-490: unknown keys reject before voice allocation, cooldown or synthesis; real aliases still work',()=>{
  const {audio,tones,noises}=spied();
  for(const key of ['unregistered','ann_not_real','fx_typo','atk_typo_hit','cast_fighter_9','cast_fake_s1','constructor','__proto__','']) {
    assert.equal(audio.play(key),false,key);
  }
  assert.deepEqual([tones.length,noises.length,audio.activeVoiceCount(),audio.last.size,audio.stats.played],[0,0,0,0,0]);
  assert.equal(audio.play('fx_chijin_s1_cast'),true);
  audio.ctx.currentTime+=2;
  assert.equal(audio.play('cast_fighter_0'),true);
  audio.ctx.currentTime+=2;
  assert.equal(audio.play('cast'),true);
  assert.ok(tones.length>0&&noises.length>0);
});

test('GAP-490: all existing cue families, canonical keys and aliases remain playable',()=>{
  const {audio,tones,noises}=spied();
  const keys=[...Object.values(BASIC_SOUNDS).flatMap(v=>Object.values(v)),...Object.values(MONSTER_SOUNDS),
    ...Object.keys(FX_ALIAS_MAP),...Object.values(FX_ALIAS_MAP),...Object.keys(ANNOUNCE_LEN).map(k=>'ann_'+k),
    'ui','coin','coin_big','start','heartbeat','execute','attack','hit','skill_hit','hit_physical','hit_magic','hit_crit','cast',
    'recall_channel','kill','death','tower','recall','purchase','level_up','victory','defeat','epic_roar','epic_fall','core_destroyed','fx_drake_breath_warn','fx_drake_breath'];
  // FM synthesizer uses actual oscillator factories; route it through the same spy in this dispatch-only test.
  audio._fm=(...args)=>tones.push(args);
  for(const key of new Set(keys)) {
    audio.ctx.currentTime+=10;
    tones.length=noises.length=0;
    assert.equal(audio.play(key),true,key);
    assert.ok(tones.length+noises.length>0,key+' produces a cue');
  }
});

test('GAP-494 (safe unified policy): all volume setters retain prior finite values on invalid input',()=>{
  const audio=new GameAudio(), voice=new AnnounceVoice();
  audio.setVolume(.65);
  voice.setVolume(.65);
  for(const invalid of [NaN,Infinity,-Infinity,'bad',null,undefined]) {
    audio.setVolume(invalid);
    audio.setVolumes({master:invalid,sfx:invalid,music:invalid});
    voice.setVolume(invalid);
    assert.deepEqual([audio.masterVolume,audio.volume,audio.sfxVolume,audio.musicVolume,voice.volume],[.65,.65,.9,.5,.65]);
  }
  audio.setVolume(2);
  assert.equal(audio.masterVolume,1);
  audio.setVolumes({master:-.2});
  assert.equal(audio.masterVolume,0);
  assert.equal(audio.volume,0);
  voice.dispose();
});
