import test from 'node:test';
import assert from 'node:assert/strict';
import { GameAudio, locate } from '../dist/audio.js';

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
  const {gain}=locate(17.6,0);
  assert.ok(gain>0 && gain<=.004);
  audio.play('attack','blue',{x:21.6,y:5},listener);
  assert.equal(audio.active.size,0);
  assert.equal(audio.last.has('attack'),false);
  audio.play('attack','blue',{x:21.4,y:5},listener);
  assert.equal(audio.active.size,2);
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
