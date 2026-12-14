import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ANNOUNCE_MAX_PER_BATCH, ANNOUNCE_MAX_WAIT_SEC, ANNOUNCE_LEN_FACTOR, ANNOUNCE_LEN,
  UNLOCK_GESTURES, scheduleAnnounces, planAnnounceBatch, shouldResumeAudio,
  ANNOUNCE_VOICE_TEXT, ANNOUNCE_VOICE_NAMES, ANNOUNCE_VOICE_RATE, ANNOUNCE_VOICE_DELAY_SEC,
  pickAnnounceVoice, announceVoiceParams, AnnounceVoice, GameAudio,
} from '../dist/audio.js';

function approx(actual,expected){
  assert.ok(Math.abs(actual-expected)<=1e-9,actual+' ≈ '+expected);
}

test('A1 播报常量与解锁手势',()=>{
  assert.equal(ANNOUNCE_MAX_PER_BATCH,2);
  assert.equal(ANNOUNCE_MAX_WAIT_SEC,2.4);
  assert.equal(ANNOUNCE_LEN_FACTOR,.75);
  assert.equal(Object.keys(ANNOUNCE_LEN).length,18);
  assert.equal(ANNOUNCE_LEN.first_blood,1.9);
  assert.equal(ANNOUNCE_LEN.ace,3.2);
  assert.equal(ANNOUNCE_LEN.victory,2.6);
  assert.equal(ANNOUNCE_LEN.match_start,2.8);
  assert.deepEqual(UNLOCK_GESTURES,['pointerdown','touchend','keydown']);
});

test('A2 同批降序，最多两条',()=>{
  const entries=[{key:'tower_destroyed',priority:45},{key:'ace',priority:90},{key:'double_kill',priority:70}];
  const {plays,freeAtSec}=scheduleAnnounces(entries,100,0);
  assert.deepEqual(plays.map(play=>play.key),['ace','double_kill']);
  approx(plays[0].delaySec,0);
  approx(plays[1].delaySec,2.4);
  approx(freeAtSec,100+2.4+1.3*.75);
});

test('A3 跨批等待与过期占位',()=>{
  const entries=[{key:'ace',priority:90}];
  approx(scheduleAnnounces(entries,100,101).plays[0].delaySec,1);
  approx(scheduleAnnounces(entries,100,99).plays[0].delaySec,0);
});

test('跨批高优先级立即播放，胜利打断团灭并取消待播双杀',()=>{
  const spree=planAnnounceBatch([{key:'killing_spree',priority:58}],100,[]);
  const ace=planAnnounceBatch([{key:'ace',priority:90}],100,spree.slots);
  const double=planAnnounceBatch([{key:'double_kill',priority:70}],100,ace.slots);
  const victory=planAnnounceBatch([{key:'victory',priority:100}],100,double.slots);
  const batches=[spree,ace,double,victory];
  assert.deepEqual(batches.map(b=>b.interrupt),[false,true,false,true]);
  assert.deepEqual(batches.flatMap(b=>b.plays.filter(p=>p.delaySec===0).map(p=>p.key)),
    ['killing_spree','ace','victory']);
  approx(double.plays[0].delaySec,2.4);
  assert.deepEqual(victory.slots.map(s=>s.priority),[100]);
});

test('同级串行，已过期的高优先级不再保护队尾，空闲时无需打断',()=>{
  const ace={key:'ace',priority:90},double={key:'double_kill',priority:70};
  const first=planAnnounceBatch([ace],0,[]);
  const equal=planAnnounceBatch([ace],0,first.slots);
  assert.equal(equal.interrupt,false);
  approx(equal.plays[0].delaySec,2.4);
  const batch=planAnnounceBatch([double,ace],0,[]);
  const incoming=[double,{key:'triple_kill',priority:75}];
  assert.deepEqual(planAnnounceBatch(incoming,0,batch.slots).plays,[]);
  assert.equal(planAnnounceBatch(incoming,2.4,batch.slots).interrupt,true);
  const idle=planAnnounceBatch(incoming,4,batch.slots);
  assert.equal(idle.interrupt,false);
  assert.equal(idle.plays[0].delaySec,0);
});

test('A4 等待超过 2.4 秒才丢弃余下条目',()=>{
  const entries=[{key:'ace',priority:90},{key:'first_blood',priority:68}];
  assert.deepEqual(scheduleAnnounces(entries,100,102.41),{plays:[],freeAtSec:102.41});
  const {plays}=scheduleAnnounces(entries,100,100+2.4);
  assert.equal(plays.length,1);
  approx(plays[0].delaySec,2.4);
  approx(scheduleAnnounces(entries,0,0).plays[1].delaySec,2.4);
});

test('A5 胜负跳过队列 duck',()=>{
  for(const key of ['victory','defeat','ace','first_blood']){
    const {plays}=scheduleAnnounces([{key,priority:90}],0,0);
    assert.equal(plays[0].duck,['ace','first_blood'].includes(key));
  }
});

test('A6 稳定排序保留输入和引用，空批不改变占位',()=>{
  const entries=[{key:'ace',priority:NaN},{key:'double_kill',priority:70},{key:'first_blood',priority:70}];
  const [a,b,c]=entries;
  const {plays}=scheduleAnnounces(entries,0,0);
  assert.deepEqual(entries,[a,b,c]);
  assert.equal(plays[0].entry,b);
  assert.equal(plays[1].entry,c);
  for(const batch of [[],null,{}])assert.deepEqual(scheduleAnnounces(batch,0,1),{plays:[],freeAtSec:1});
  assert.deepEqual(scheduleAnnounces([],NaN,Infinity),{plays:[],freeAtSec:0});
});

test('A7 未知键不占名额，正 len 覆盖表值',()=>{
  const entries=[{key:'nope',priority:99},{key:'ace',priority:90}];
  assert.deepEqual(scheduleAnnounces(entries,0,0).plays.map(play=>play.key),['ace']);
  assert.equal(scheduleAnnounces([...entries,{key:'double_kill',priority:70}],0,0).plays.length,2);
  approx(scheduleAnnounces([{key:'ace',priority:90,len:1}],0,0).plays[0].occupySec,.75);
});

test('A8 可见且音频状态可恢复时才 resume',()=>{
  for(const state of ['suspended','interrupted'])assert.equal(shouldResumeAudio(state,false),true);
  for(const state of ['running','closed',null,undefined])assert.equal(shouldResumeAudio(state,false),false);
  assert.equal(shouldResumeAudio('suspended',true),false);
});

test('B1 英文语音常量',()=>{
  assert.equal(Object.keys(ANNOUNCE_VOICE_TEXT).length,12);
  assert.equal(ANNOUNCE_VOICE_TEXT.first_blood,'First blood!');
  assert.equal(ANNOUNCE_VOICE_TEXT.defeat,'Defeat.');
  assert.equal(ANNOUNCE_VOICE_NAMES.length,11);
  assert.equal(ANNOUNCE_VOICE_NAMES[0],'google uk english male');
  assert.equal(ANNOUNCE_VOICE_RATE,.92);
  assert.equal(ANNOUNCE_VOICE_DELAY_SEC,.12);
});

test('B2 英文声线按名单和地区优先级选择，保留输入',()=>{
  const voices=[{name:'Microsoft David',lang:'en-US'},{name:'Google UK English Male',lang:'en-GB'}];
  const [a,b]=voices;
  assert.equal(pickAnnounceVoice(voices),b);
  assert.deepEqual(voices,[a,b]);
  assert.equal(pickAnnounceVoice([{name:'Tingting',lang:'zh-CN'}]),null);
  const x={name:'X',lang:'en-AU'},y={name:'Y',lang:'en-US'};
  assert.equal(pickAnnounceVoice([x,y]),y);
  assert.equal(pickAnnounceVoice([x]),x);
  assert.equal(pickAnnounceVoice({}),null);
  assert.equal(pickAnnounceVoice(null),null);
});

test('B3 语音参数按敌方白名单降调，过滤无文案和低音量',()=>{
  assert.deepEqual(announceVoiceParams('first_blood','blue',.72),{text:'First blood!',rate:.92,pitch:.75,volume:.72});
  assert.equal(announceVoiceParams('first_blood','red',.72).pitch,.5);
  assert.equal(announceVoiceParams('victory','red',.72).pitch,.75);
  assert.equal(announceVoiceParams('tower_destroyed','red',.72),null);
  for(const volume of [.01,0,NaN])assert.equal(announceVoiceParams('ace','blue',volume),null);
  assert.equal(announceVoiceParams('ace','blue',2).volume,1);
});

test('B4 显式缺失和 Node 无全局语音时可安全停止和释放',()=>{
  for(const voice of [new AnnounceVoice({synth:null}),new AnnounceVoice()]){
    assert.equal(voice.available,false);
    assert.equal(voice.say('ace'),false);
    assert.doesNotThrow(()=>voice.stop());
    assert.doesNotThrow(()=>voice.dispose());
  }
});

function fakeSynth(){
  return {
    voices:[{name:'Daniel',lang:'en-GB'}],spoken:[],cancelled:0,
    getVoices(){return this.voices;},
    speak(u){assert.equal(this.cancelled,this.spoken.length+1);this.spoken.push(u);},
    cancel(){this.cancelled++;},
    addEventListener(){},removeEventListener(){}
  };
}

test('B5 立即说话前先 cancel，使用选定声线和参数',()=>{
  const synth=fakeSynth();
  const voice=new AnnounceVoice({synth,makeUtterance:text=>({text})});
  voice.setVolume(.72);
  assert.equal(voice.say('ace','red',0),true);
  assert.equal(synth.cancelled,1);
  assert.deepEqual(synth.spoken,[{text:'Ace!',lang:'en-GB',voice:synth.voices[0],rate:.92,pitch:.5,volume:.72}]);
  assert.equal(synth.spoken[0].voice,synth.voices[0]);
  assert.equal(voice.say('tower_destroyed','blue',0),false);
  assert.equal(synth.spoken.length,1);
});

test('B6 延迟到点才说，停止清挂起回调，释放后拒绝播报',()=>{
  const synth=fakeSynth(),timers=new Set();
  const voice=new AnnounceVoice({
    synth,makeUtterance:text=>({text}),
    setTimer(fn,ms){approx(ms,1320);timers.add(fn);return fn;},
    clearTimer(id){timers.delete(id);}
  });
  assert.equal(voice.say('double_kill','blue',1.32),true);
  assert.equal(synth.spoken.length,0);
  assert.equal(synth.cancelled,0);
  for(const fn of timers){timers.delete(fn);fn();}
  assert.equal(synth.spoken.length,1);
  assert.equal(synth.spoken[0].text,'Double kill!');
  assert.equal(voice.timers.size,0);
  assert.equal(voice.say('double_kill','blue',1.32),true);
  assert.equal(timers.size,1);
  voice.stop();
  assert.equal(timers.size,0);
  assert.equal(voice.timers.size,0);
  assert.equal(synth.cancelled,2);
  assert.equal(synth.spoken.length,1);
  voice.dispose();
  assert.equal(voice.say('ace'),false);
});

test('B7 GameAudio 同步主音量、音效音量及静音状态',()=>{
  const audio=new GameAudio();
  approx(audio.voice.volume,.72);
  audio.setVolumes({master:.5,sfx:.4});
  approx(audio.voice.volume,.2);
  audio.setMuted(true);
  approx(audio.voice.volume,0);
  audio.setMuted(false);
  approx(audio.voice.volume,.2);
  assert.equal(audio.sayAnnounce('tower_destroyed','blue',0),false);
  audio.setVolume(.75);
  approx(audio.voice.volume,.3);
});

test('queued speech reads live volume and cannot return after mute or zero SFX',()=>{
  const audio=new GameAudio(), pending=new Set(), spoken=[];
  let cancellations=0;
  audio.voice=new AnnounceVoice({
    synth:{getVoices:()=>[],speak:utterance=>spoken.push(utterance),cancel:()=>cancellations++},
    makeUtterance:text=>({text}),
    setTimer(fn){pending.add(fn);return fn;},
    clearTimer(fn){pending.delete(fn);}
  });
  audio.setVolumes({master:.8,sfx:.5});
  assert.equal(audio.sayAnnounce('double_kill','red',.5),true);
  audio.setVolumes({master:.4});
  for(const fire of [...pending]) {
    pending.delete(fire);
    fire();
  }
  assert.equal(spoken.length,1);
  assert.equal(spoken[0].volume,.2);
  assert.equal(spoken[0].pitch,.5);

  assert.equal(audio.sayAnnounce('ace','blue',.5),true);
  audio.setMuted(true);
  assert.equal(cancellations,2);
  assert.equal(pending.size,0);
  audio.setMuted(false);
  assert.equal(audio.sayAnnounce('ace','blue',.5),true);
  audio.setVolumes({sfx:0});
  assert.equal(cancellations,3);
  assert.equal(pending.size,0);
  audio.setVolumes({sfx:.5});
  assert.equal(spoken.length,1);
  assert.equal(audio.sayAnnounce('ace','blue'),true);
  assert.equal(spoken[1].volume,.2);
});
