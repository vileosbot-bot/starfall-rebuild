import test from 'node:test';
import assert from 'node:assert/strict';
import { GameAudio, midiToFreq, CHORD_PROGRESSION, MELODY_NOTES } from '../dist/audio.js';

function spied() {
  const audio=new GameAudio(), tones=[], noises=[];
  audio.ctx={state:'running',currentTime:10};
  audio._tone=(...args)=>tones.push(args);
  audio._noise=(...args)=>noises.push(args);
  audio._rand=()=>.5;
  audio.setTrack('battle');
  audio.trackFadeDur=0;
  // Real graph nodes are exercised separately; label each scheduled voice.
  for(const name of ['ePad','eBass','eMelody','eArp','cBass','cDrum','cSnare','cHat','cStr','cBrass','cLow']) {
    audio.musicChannels[name]={name};
  }
  const s=audio.stepDur();
  function step(i) {
    tones.length=noises.length=0;
    audio._stepMusic(i,10,s,10);
    return {tones:[...tones],noises:[...noises]};
  }
  return {audio,s,step};
}
const onChannel=(tone,name)=>tone[7]?.name===name;
const pitch=t=>Math.round(69+12*Math.log2(t[0]/440));
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,`${a} != ${b}`);

test('GAP-432: independent 16-bar battle harmony, held pads and native 256-step melody',()=>{
  const {audio,s,step}=spied();
  const melody=[], harmony=[], held=[];
  for(let bar=0;bar<16;bar++) {
    for(let r=0;r<16;r++) {
      const when=bar*16+r, {tones}=step(when);
      assert.equal(audio.musicBar,bar);
      const pads=tones.filter(t=>onChannel(t,'ePad'));
      if(r!==0) assert.equal(pads.length,0);
      if(pads.length) {
        assert.equal(pads.length,4);
        assert.ok(pads.every(t=>t[1]===pads[0][1]));
        if(pads[0][1]===32*s) held.push(bar);
        else near(pads[0][1],16*s);
        harmony.push(pads.map(pitch));
      }
      for(const tone of tones.filter(t=>onChannel(t,'eMelody'))) melody.push([when,pitch(tone)]);
    }
  }
  assert.deepEqual(held,[0,4,10]);
  assert.equal(harmony.length,13);
  assert.notDeepEqual(harmony[0],CHORD_PROGRESSION[0].pad);
  assert.equal(step(16).tones.filter(t=>onChannel(t,'ePad')).length,0);
  assert.equal(step(80).tones.filter(t=>onChannel(t,'ePad')).length,0);
  assert.equal(step(176).tones.filter(t=>onChannel(t,'ePad')).length,0);
  assert.ok(melody.some(([when])=>when%2===1),'native sixteenth grid, not doubled title steps');
  assert.notDeepEqual(melody,MELODY_NOTES.map(([when,midi])=>[when*2,midi]));
  assert.equal(melody.length,49);
  assert.ok(melody.every(([when])=>when>=0&&when<256));
  assert.equal(step(256).tones.filter(t=>onChannel(t,'ePad')).length,4);
  assert.equal(audio.musicBar,0);
  const first=step(1).tones.find(t=>onChannel(t,'eMelody'));
  const next=step(257).tones.find(t=>onChannel(t,'eMelody'));
  assert.ok(first&&next);
  assert.equal(next[2],'sine');
  near(next[0],first[0]/2);
});

test('GAP-432: fills only close bars 7/15; combat accents use dedicated instruments',()=>{
  const {step}=spied();
  const fills=[], channels=new Set();
  for(let i=0;i<256;i++) {
    const {tones,noises}=step(i);
    for(const tone of tones) {
      channels.add(tone[7]?.name);
      if(onChannel(tone,'cDrum')&&tone[1]===.10) {
        assert.ok(tone[4]>=0);
        fills.push([i,tone[0]]);
      }
    }
    for(const noise of noises) channels.add(noise[6]?.name);
  }
  assert.deepEqual(fills.map(x=>x[0]),[124,125,126,127,252,253,254,255]);
  assert.equal(new Set(fills.slice(0,4).map(x=>x[1])).size,4);
  for(const name of ['ePad','eBass','eMelody','eArp','cBass','cDrum','cSnare','cHat','cStr','cBrass','cLow']) {
    assert.ok(channels.has(name),`missing ${name}`);
  }
});

test('GAP-432: combat tension changes subsequent step durations, not phase or other tracks',()=>{
  const {audio}=spied();
  audio.update();
  const phase=[audio.musicStep,audio.nextMusic];
  const world={time:0,player:{alive:true,_lastSupportCombat:-100}};
  audio._tickBattleMusic(world);
  near(audio.stepDur(),60/108/4);
  world.player._lastSupportCombat=0;
  world.time=.25;
  audio._tickBattleMusic(world);
  near(audio.battleEmotion,.375);
  near(audio.stepDur(),60/(108*(1+.07*.375))/4);
  assert.deepEqual([audio.musicStep,audio.nextMusic],phase);
  audio.ctx.currentTime=phase[1];
  audio.update();
  assert.equal(audio.musicStep,phase[0]+1);
  near(audio.nextMusic,phase[1]+audio.stepDur());
  world.time=1;
  audio._tickBattleMusic(world);
  near(audio.stepDur(),60/(108*1.07)/4);
  near(audio.stepDur('menu'),60/66/2);
  near(audio.stepDur('victory'),60/120);
  near(audio.stepDur('defeat'),60/120);
  world.time=5;
  audio._tickBattleMusic(world);
  near(audio.stepDur(),60/108/4);
});

function param(value=0) {
  return {value,targets:[],cancelled:[],
    setValueAtTime(v){this.value=v;},
    setTargetAtTime(v,t,tc){this.value=v;this.targets.push([v,t,tc]);},
    cancelScheduledValues(t){this.cancelled.push(t);},
    exponentialRampToValueAtTime(){},linearRampToValueAtTime(){}};
}
function node(kind,props={}) {
  return {kind,connections:[],disconnected:false,
    connect(target){assert.ok(target);this.connections.push(target);},
    disconnect(){this.disconnected=true;this.connections.length=0;},
    start(){},stop(){},...props};
}
class FakeAudioContext {
  state='running';
  currentTime=1;
  sampleRate=44100;
  destination=node('destination');
  oscillators=[];
  sources=[];
  createGain(){return node('gain',{gain:param(1)});}
  createDelay(){return node('delay',{delayTime:param()});}
  createBiquadFilter(){return node('filter',{frequency:param(),Q:param()});}
  createStereoPanner(){return node('panner',{pan:param()});}
  createConvolver(){return node('convolver');}
  createDynamicsCompressor(){return node('compressor',{
    threshold:param(),knee:param(),ratio:param(),attack:param(),release:param()});}
  createOscillator(){const n=node('oscillator',{frequency:param()});this.oscillators.push(n);return n;}
  createBufferSource(){const n=node('source');this.sources.push(n);return n;}
  createBuffer(channels,length,sampleRate){
    const data=Array.from({length:channels},()=>new Float32Array(length));
    return {length,duration:length/sampleRate,getChannelData:i=>data[i]};
  }
  async close(){this.state='closed';}
}

async function unlock(audio=new GameAudio(),AC=FakeAudioContext) {
  const prev=Object.getOwnPropertyDescriptor(globalThis,'AudioContext');
  Object.defineProperty(globalThis,'AudioContext',{configurable:true,value:AC});
  try {
    assert.equal(await audio.unlock(),true);
    return audio;
  } finally {
    if(prev) Object.defineProperty(globalThis,'AudioContext',prev);
    else delete globalThis.AudioContext;
  }
}
function connected(from,to) { assert.ok(from.connections.includes(to),`${from.kind} does not connect to ${to.kind}`); }
function reaches(from,to,seen=new Set()) {
  if(from===to) return true;
  if(seen.has(from)) return false;
  seen.add(from);
  return from.connections.some(next=>reaches(next,to,seen));
}
function channelPostPan(input) {
  return input.connections.find(n=>n.kind==='panner')||input;
}

test('GAP-433: two delay nodes cross-feed .4 through 2600Hz LP; panned taps and no slider feedback',async()=>{
  const a=await unlock();
  try {
    const {musicDelay:left,musicDelayRight:right,musicDelayIn:input,
      musicDelayLp:lp,musicDelayFb:fbLeft,musicDelayFbRight:fbRight,musicDelayWet:wet}=a;
    assert.notEqual(left,right);
    near(left.delayTime.value,60/66*.75);
    near(right.delayTime.value,60/66*.75);
    assert.equal(fbLeft.gain.value,.4);
    assert.equal(fbRight.gain.value,.4);
    assert.equal(lp.type,'lowpass');
    assert.equal(lp.frequency.value,2600);
    connected(input,left); connected(left,fbLeft); connected(fbLeft,lp);
    connected(lp,right); connected(right,fbRight); connected(fbRight,left);
    for(const [delay,pan] of [[left,-.65],[right,.65]]) {
      const panner=channelPostPan(delay);
      assert.equal(panner.kind,'panner');
      assert.equal(panner.pan.value,pan);
      connected(panner,wet);
    }
    assert.deepEqual(wet.connections,[a.musicMix]);
    assert.deepEqual(a.musicMix.connections,[a.musicGain]);
    assert.deepEqual(a.musicGain.connections,[a.musicLowpass]);
    assert.deepEqual(a.musicLowpass.connections,[a.master]);
    assert.equal(reaches(a.musicMix,input),false);
    assert.equal(reaches(a.musicGain,left),false);
    a.setTrack('battle');
    for(const delay of [left,right]) assert.deepEqual(delay.delayTime.targets.at(-1),[60/108*.75,1,.15]);
    a.setTrack('menu');
    for(const delay of [left,right]) assert.deepEqual(delay.delayTime.targets.at(-1),[60/66*.75,1,.15]);
  } finally {a.dispose();}
});

test('GAP-433: channel dry/reverb/delay gains and pan; layer automation applies to sends as well as dry',async()=>{
  const a=new GameAudio();
  a.setTrack('battle');
  a.setBattleMusicMix({exploration:.3,battle:.75});
  await unlock(a);
  try {
    const c=a.musicChannels,s=a.musicLayerSends;
    for(const [name,gain,rev,dly,pan] of [
      ['cBass',.35,0,0,0],['cDrum',.4,.16,0,0],['cSnare',.7,.22,0,-.1],
      ['cHat',1.8,.08,0,.25],['cStr',1.28,.25,0,-.2],
      ['cBrass',.4,.35,.12,0],['cLow',.37,.3,0,0]
    ]) {
      const input=c[name],output=channelPostPan(input);
      assert.equal(input.gain.value,gain);
      assert.equal(output.pan?.value??0,pan);
      connected(output,a.battleLayerGain);
      for(const [type,level] of [['rev',rev],['dly',dly]]) {
        const send=output.connections.find(n=>n.connections.includes(s.battle[type]));
        if(level) {assert.ok(send);assert.equal(send.gain.value,level);}
        else assert.equal(send,undefined);
      }
    }
    for(const name of ['ePad','eBass','eMelody','eArp']) connected(channelPostPan(c[name]),a.explorationGain);
    assert.equal(s.exploration.rev.gain.value,.3);
    assert.equal(s.exploration.dly.gain.value,.3);
    assert.equal(s.battle.rev.gain.value,.75);
    assert.equal(s.battle.dly.gain.value,.75);
    connected(s.battle.rev,a.musicReverb); connected(s.battle.dly,a.musicDelayIn);
    connected(s.exploration.rev,a.musicReverb); connected(s.exploration.dly,a.musicDelayIn);
    connected(a.musicReverb,a.musicReverbReturn);
    connected(a.musicReverbReturn,a.musicMix);
    assert.notEqual(a.musicReverb,a.reverb);
    assert.equal(a.musicReverb.buffer,a.reverb.buffer);
    connected(a.sfxReverbSend,a.reverb);
    connected(a.reverbReturn,a.master);
    assert.equal(reaches(a.sfxReverbSend,a.musicMix),false);
    a.setBattleMusicMix({exploration:.7,battle:0});
    for(const [group,level] of [['exploration',.7],['battle',0]]) {
      for(const n of [a[group==='battle'?'battleLayerGain':'explorationGain'],...Object.values(s[group])]) {
        assert.deepEqual(n.gain.targets.at(-1),[level,1,.03]);
      }
    }
    a.update();
    const kick=a.ctx.oscillators.find(n=>n.frequency.value===150);
    assert.ok(kick);
    connected(kick.connections[0],c.cDrum);
    assert.ok(a.ctx.oscillators.some(n=>n.connections[0].connections.includes(c.ePad)));
    assert.ok(a.ctx.sources.some(n=>n.connections[0].connections[0].connections.includes(c.cHat)));
  } finally {a.dispose();}
});

test('GAP-433: menu and settlement preserve dry routing; all music tails obey duck, slider, mute and death filter',async()=>{
  const a=await unlock();
  try {
    a.update();
    assert.ok(a.ctx.oscillators.length>0);
    assert.equal(a.ctx.sources.length,0);
    for(const n of a.ctx.oscillators) {
      const env=n.connections[0];
      assert.deepEqual(env.connections,[a.musicMix,a.musicDelaySend,a.musicReverbSend]);
    }
    for(const start of [a.musicDelayWet,a.musicReverbReturn,...Object.values(a.musicChannels)]) {
      assert.equal(reaches(start,a.ctx.destination),true);
      // Reachability from each music branch must be cut by either slider or duck.
      assert.equal(reaches(start,a.ctx.destination,new Set([a.musicGain])),false);
      assert.equal(reaches(start,a.ctx.destination,new Set([a.musicMix])),false);
      assert.equal(reaches(start,a.ctx.destination,new Set([a.musicLowpass])),false);
    }
    a.duck(.5,1);
    assert.deepEqual(a.musicMix.gain.targets.slice(-2),[[.5,1,.04],[1,2,.12]]);
    a.setVolumes({music:0});
    assert.equal(a.musicGain.gain.value,0);
    a.setMusic(false);
    a.setVolumes({music:.37});
    assert.equal(a.musicGain.gain.value,0);
    a.setMusic(true);
    assert.equal(a.musicGain.gain.value,.37);
    a.setMuted(true);
    assert.equal(a.outputGain.gain.value,0);
    a.setMuted(false);
    assert.equal(a.outputGain.gain.value,a.masterVolume);
    a.setTrack('battle');
    a._setMusicMuffled(true);
    assert.equal(a.musicLowpass.frequency.value,700);
    a.setTrack('victory');
    assert.equal(a.musicLowpass.frequency.value,20000);
    a.ctx.oscillators.length=0;
    a.update();
    assert.equal(a.ctx.oscillators.length,4);
    assert.ok(a.ctx.oscillators.every(n=>n.connections[0].connections[0]===a.musicMix));
  } finally {a.dispose();}
});

test('GAP-433: stereo-panner unavailable or throwing, optional effects missing, and dispose disconnects every owned node',async()=>{
  class NoPan extends FakeAudioContext {createStereoPanner=undefined;}
  class ThrowPan extends FakeAudioContext {createStereoPanner(){throw new Error('not supported');}}
  class DryOnly extends NoPan {createDelay=undefined;createConvolver=undefined;}
  for(const AC of [NoPan,ThrowPan,DryOnly]) {
    const a=await unlock(new GameAudio(),AC);
    const owned=[...a.musicEffectNodes];
    try {
      assert.ok(owned.length>0);
      const c=a.musicChannels;
      connected(c.cSnare,a.battleLayerGain);
      if(AC!==DryOnly) {
        connected(a.musicDelay,a.musicDelayWet);
        connected(a.musicDelayRight,a.musicDelayWet);
        connected(a.musicDelayWet,a.musicMix);
      } else {
        assert.equal(a.musicDelay,null);
        assert.equal(a.musicDelayRight,null);
        assert.deepEqual(a.musicLayerSends.battle,{});
        assert.equal(a.musicReverb,null);
      }
      a.setTrack('battle');
      a.setBattleMusicMix({exploration:.2,battle:.8});
      a.update();
      assert.ok(a.musicActive.size>0);
      assert.equal(await a.unlock(),true);
      assert.deepEqual(a.musicEffectNodes,owned,'re-unlock does not create a duplicate graph');
    } finally {a.dispose();}
    assert.ok(owned.every(n=>n.disconnected));
    assert.equal(a.musicDelay,null);
    assert.equal(a.musicDelayRight,null);
    assert.deepEqual(a.musicChannels,{});
    assert.deepEqual(a.musicLayerSends,{});
    assert.equal(a.musicEffectNodes.length,0);
  }
});
