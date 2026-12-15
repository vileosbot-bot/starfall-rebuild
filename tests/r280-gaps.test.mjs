import test from 'node:test';
import assert from 'node:assert/strict';
import { GameAudio, TRACK_CONFIG } from '../dist/audio.js';

function scheduler(track='menu') {
  const audio=new GameAudio();
  audio.setTrack(track);
  audio.ctx={state:'running',currentTime:10};
  const calls=[];
  audio._tone=()=>{};
  audio._noise=()=>{};
  const stepMusic=audio._stepMusic.bind(audio);
  audio._stepMusic=(step,at,duration,now)=>{
    calls.push({step,at,duration,now});
    stepMusic(step,at,duration,now);
  };
  return {audio,calls,update(time){audio.ctx.currentTime=time;audio.update();}};
}

test('GAP-432: battle tempo follows normalized combat tension without seeking the timeline', () => {
  const {audio,calls,update}=scheduler('battle');
  assert.equal(audio.stepDur(),60/108/4);
  update(10);
  const phase=[audio.musicStep,audio.nextMusic];
  const world={player:{alive:true,_lastSupportCombat:-100},time:0};
  audio._tickBattleMusic(world);
  world.player._lastSupportCombat=0;
  world.time=.25;
  audio._tickBattleMusic(world);
  assert.equal(audio.battleEmotion,.375);
  assert.equal(audio.stepDur(),60/(108*(1+.07*.375))/4);
  assert.deepEqual([audio.musicStep,audio.nextMusic],phase);
  update(phase[1]);
  assert.equal(calls.at(-1).step,phase[0]);
  assert.equal(calls.at(-1).duration,60/(108*(1+.07*.375))/4);
  assert.equal(audio.nextMusic,phase[1]+calls.at(-1).duration);
  world.time=1;
  audio._tickBattleMusic(world);
  assert.equal(audio.battleEmotion,1);
  assert.equal(audio.stepDur(),60/(108*1.07)/4);
  assert.equal(audio.stepDur('menu'),60/66/2);
  assert.equal(audio.stepDur('victory'),60/120);
  assert.equal(audio.stepDur('defeat'),60/120);
  world.time=5;
  audio._tickBattleMusic(world);
  assert.equal(audio.battleEmotion,0);
  assert.equal(audio.stepDur(),60/108/4);
  audio.setTrack('menu');
  assert.equal(audio.stepDur(),60/66/2);
});

for(const track of ['menu','battle']) {
  test(`GAP-434: ${track} skips expired steps after a sub-.5s stall and preserves grid phase`,()=>{
    const {audio,calls,update}=scheduler(track);
    update(10);
    const next=audio.nextMusic,s=audio.stepDur();
    // .2 seconds past the next scheduled step: both tracks must skip rather than replay.
    const now=next+.2;
    const missed=Math.ceil(.2/s), firstStep=1+missed, firstAt=next+missed*s;
    update(now);
    const scheduled=firstAt<now+.1?1:0;
    assert.equal(calls.length,1+scheduled);
    assert.equal(audio.musicStep,firstStep+scheduled);
    assert.equal(audio.nextMusic,firstAt+scheduled*s);
    if(scheduled) assert.deepEqual(calls[1],{step:firstStep,at:firstAt,duration:s,now});
    else {
      update(firstAt);
      assert.equal(calls[1].step,firstStep);
      assert.equal(calls[1].at,firstAt);
    }
  });
}

test('GAP-434: long stall advances across bars and cycles, including muted playback',()=>{
  const live=scheduler('battle'),silent=scheduler('battle');
  live.update(10); silent.update(10);
  silent.audio.setMuted(true);
  const s=live.audio.stepDur(), next=live.audio.nextMusic;
  // Exactly on a grid boundary after a full 256-step cycle plus 32 steps.
  const now=next+288*s;
  live.update(now); silent.update(now);
  assert.deepEqual(live.calls.map(x=>x.step),[0,289]);
  assert.equal(live.calls[1].at,now);
  assert.equal(live.audio.musicStep,290);
  assert.equal(silent.audio.musicStep,290);
  assert.equal(live.audio.musicBar,2);
  assert.equal(silent.audio.musicBar,2);
  assert.equal(silent.audio.nextMusic,live.audio.nextMusic);
  assert.deepEqual(silent.calls.map(x=>x.step),[0]);
  silent.audio.setMuted(false);
  silent.update(silent.audio.nextMusic);
  live.update(live.audio.nextMusic);
  assert.equal(silent.calls.at(-1).step,290);
  assert.deepEqual(silent.calls.at(-1),live.calls.at(-1));
});

test('GAP-434: exact late threshold is not skipped; large audio clocks preserve exact step boundaries',()=>{
  const short=scheduler('menu');
  short.audio.musicStep=3;
  short.audio.nextMusic=10;
  short.update(10.1);
  assert.equal(short.calls[0].step,3);
  assert.equal(short.calls[0].at,10);
  const long=scheduler('battle');
  long.update(100000);
  const s=long.audio.stepDur(), next=long.audio.nextMusic;
  long.update(next+3*s);
  assert.deepEqual(long.calls.map(x=>x.step),[0,4]);
  assert.equal(long.calls[1].at,next+3*s);
});

test('GAP-434: short scheduling jitter does not skip; track switch starts a fresh grid',()=>{
  const {audio,calls,update}=scheduler();
  update(10);
  const next=audio.nextMusic;
  update(next+.05);
  assert.equal(calls[1].step,1);
  assert.equal(calls[1].at,next);
  audio.setTrack('battle');
  update(50);
  assert.equal(calls.at(-1).step,0);
  assert.equal(calls.at(-1).at,50);
});

for(const track of ['victory','defeat']) {
  test(`GAP-434: ${track} skips expired finite-score steps, caps at the end and never restarts`,()=>{
    const {audio,calls,update}=scheduler(track);
    update(10);
    const next=audio.nextMusic, s=audio.stepDur(), count=TRACK_CONFIG[track].score.length;
    update(100);
    assert.deepEqual(calls.map(x=>x.step),[0]);
    assert.equal(audio.musicStep,count);
    assert.equal(audio.nextMusic,next+(count-1)*s);
    update(200);
    assert.equal(audio.musicStep,count);
    assert.equal(audio.nextMusic,next+(count-1)*s);
    assert.deepEqual(calls.map(x=>x.step),[0]);
  });
}

function param(value=0) {
  return {value,events:[],setValueAtTime(v,t){this.events.push(['set',v,t]);},
    exponentialRampToValueAtTime(v,t){this.events.push(['exp',v,t]);},
    linearRampToValueAtTime(v,t){this.events.push(['linear',v,t]);},
    setTargetAtTime(v,t,tc){this.events.push(['target',v,t,tc]);}};
}
function node(props={}) {return {connections:[],connect(n){this.connections.push(n);},disconnect(){},...props};}

test('GAP-540: noise defaults Q to .8, retains explicit Q and exponentially sweeps positive cutoffs',()=>{
  const audio=new GameAudio(), filters=[], sources=[];
  audio.ctx={state:'running',currentTime:2,
    createGain:()=>node({gain:param(1)}),
    createBufferSource:()=>{const n=node({start(){},stop(){}});sources.push(n);return n;},
    createBiquadFilter:()=>{const n=node({Q:param(1),frequency:param(350)});filters.push(n);return n;}};
  audio.sfxGain=node({gain:param(1)});
  audio.noiseBuffer={duration:2.5};
  audio.brownNoiseBuffer={duration:2.5};
  audio._noise(.25,.1,1200,.125,'sfx','bandpass',null,300,'brown');
  assert.equal(filters[0].Q.value,.8);
  assert.equal(filters[0].type,'bandpass');
  assert.deepEqual(filters[0].frequency.events,[['set',1200,2.125],['exp',300,2.375]]);
  assert.equal(sources[0].buffer,audio.brownNoiseBuffer);
  assert.equal(sources[0].connections[0],filters[0]);
  audio._noise(.2,.1,800,0,'sfx','lowpass',null,null,'white',{q:1.2});
  assert.equal(filters[1].Q.value,1.2);
  assert.equal(filters[1].frequency.value,800);
  assert.deepEqual(filters[1].frequency.events,[]);
  assert.equal(sources[1].buffer,audio.noiseBuffer);
  // Fake/older contexts without a Q AudioParam still produce the existing signal path.
  audio.ctx.createBiquadFilter=()=>node({frequency:param(350)});
  assert.doesNotThrow(()=>audio._noise(.1,.1,900));
  assert.equal(sources[2].connections[0].frequency.value,900);
});

test('GAP-540: cue pitch scales static and swept noise endpoints, even outside impact jitter',()=>{
  const audio=new GameAudio(), noises=[];
  audio.ctx={state:'running',currentTime:10};
  audio._tone=()=>{};
  audio._noise=(...args)=>noises.push(args);
  audio.jitterRandom=()=>0;
  assert.equal(audio.play('cast_fighter_s1'),true);
  assert.equal(noises[0][2],1200*.98);
  assert.equal(noises[1][2],2200*.98);
  audio.ctx.currentTime+=10; noises.length=0;
  assert.equal(audio.play('ann_tower_destroyed','red'),true);
  const sweep=noises.find(n=>n[8]==='brown'&&n[3]===.24);
  assert.ok(sweep);
  assert.equal(sweep[2],480*.84);
  assert.equal(sweep[7],220*.84);
});
