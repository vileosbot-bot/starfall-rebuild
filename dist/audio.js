/** Small, original Web Audio score and game effects. Audio starts only after unlock(). */
import { HEROES, MAP } from './sim.js';

const clampVolume = (value, fallback) => typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : fallback;

/** MIDI note number to frequency in Hz (ref: orig-ref/game-only.js It @8163). */
export const midiToFreq = n => 440 * Math.pow(2, (n - 69) / 12);

/** 16-bar chord progression shared by title and battle tracks (ref: orig-ref/game-only.js aT @95806). */
export const CHORD_PROGRESSION = [
  { bass: 41, pad: [57, 60, 64, 67] },
  { bass: 41, pad: [55, 59, 62, 67] },
  { bass: 40, pad: [55, 59, 62, 64] },
  { bass: 45, pad: [55, 59, 60, 64] },
  { bass: 41, pad: [57, 60, 64, 67] },
  { bass: 43, pad: [55, 59, 62, 64] },
  { bass: 45, pad: [55, 59, 60, 64] },
  { bass: 40, pad: [55, 60, 62, 64] },
  { bass: 38, pad: [53, 57, 60, 64] },
  { bass: 40, pad: [55, 59, 62, 64] },
  { bass: 41, pad: [57, 59, 60, 64] },
  { bass: 43, pad: [59, 62, 64, 67] },
  { bass: 38, pad: [53, 57, 60, 64] },
  { bass: 40, pad: [55, 59, 62, 64] },
  { bass: 41, pad: [57, 60, 64, 67] },
  { bass: 43, pad: [55, 60, 62, 67] }
];

/** 48-note melody table [step, midi, durationSteps, velocity] (ref: orig-ref/game-only.js oT @96265). */
export const MELODY_NOTES = [
  [0, 74, 2, .8], [2, 81, 3, .9], [5, 79, 1, .6], [6, 77, 2, .7],
  [8, 76, 2, .7], [10, 72, 2, .6], [12, 74, 4, .8], [16, 76, 2, .75],
  [18, 83, 3, .85], [21, 81, 1, .6], [22, 79, 2, .7], [24, 76, 2, .65],
  [26, 74, 2, .55], [28, 76, 4, .7], [32, 81, 2, .8], [34, 84, 3, .9],
  [37, 83, 1, .65], [38, 81, 2, .7], [40, 79, 3, .75], [43, 76, 1, .55],
  [44, 79, 4, .7], [48, 81, 6, .8], [54, 79, 2, .6], [56, 76, 8, .7],
  [64, 77, 3, .7], [67, 76, 1, .5], [68, 74, 4, .65], [72, 79, 3, .72],
  [75, 77, 1, .5], [76, 76, 4, .65], [80, 81, 3, .78], [83, 79, 1, .55],
  [84, 83, 4, .75], [88, 86, 4, .85], [92, 83, 2, .65], [94, 79, 2, .6],
  [96, 77, 3, .7], [99, 76, 1, .5], [100, 74, 2, .6], [102, 81, 2, .7],
  [104, 79, 6, .72], [110, 76, 2, .55], [112, 76, 2, .7], [114, 72, 2, .6],
  [116, 74, 4, .75], [120, 79, 4, .65], [124, 71, 2, .5], [126, 72, 2, .55]
];

/** Three rotating 8-step arpeggio index patterns (ref: orig-ref/game-only.js I1 @96933). */
export const ARP_PATTERNS = [
  [0, 1, 2, 3, 2, 1, 2, 3],
  [0, 2, 1, 3, 0, 2, 3, 1],
  [3, 2, 1, 0, 1, 2, 3, 2]
];

const TURNAROUND_PAD = [55, 59, 62, 67];

const MELODY_BY_STEP = (() => {
  const buckets = Array.from({ length: 128 }, () => []);
  for (const note of MELODY_NOTES) buckets[note[0]].push(note);
  return buckets;
})();

export const TRACK_CONFIG = {
  menu: { bpm: 66, stepsPerBeat: 2, stepsPerBar: 8, delayBeats: .75 },
  battle: { bpm: 108, stepsPerBeat: 4, stepsPerBar: 16, delayBeats: .75 },
  victory: { bpm: 120, stepsPerBeat: 1, stepsPerBar: 4, delayBeats: .75, score: [
    [.42, 48, 64, 67, 72], [.42, 53, 65, 69, 77],
    [.42, 55, 67, 71, 79], [.55, 48, 72, 76, 84]
  ] },
  defeat: { bpm: 120, stepsPerBeat: 1, stepsPerBar: 3, delayBeats: .75, score: [
    [.46, 44, 60, 63, 72], [.46, 43, 59, 62, 67], [.65, 36, 55, 60, 63]
  ] }
};

const LOOKAHEAD_SEC = .1;
const COMBAT_MUSIC_HOLD_SEC = 2;
const COMBAT_MUSIC_RISE_PER_SEC = 1.5;
const COMBAT_MUSIC_FALL_PER_SEC = .4;
const DEATH_MUSIC_CUTOFF_HZ = 800;
const ANN_VARIANT=new Set(['ann_first_blood','ann_double_kill','ann_triple_kill','ann_quadra_kill','ann_penta_kill','ann_killing_spree','ann_unstoppable','ann_legendary','ann_shutdown','ann_ace','ann_tower_destroyed','ann_epic_slain','ann_super_minions']);
export const ANN_VARIANT_KEYS=Object.freeze([...ANN_VARIANT]);
export function isEnemyVariant(key,team) { return team==='red'&&ANN_VARIANT.has(key); }
// U-05: conservative per-sound defaults, not exact original values.
export const JITTER_BY_KEY=Object.freeze({attack:.03,hit:.03,hit_physical:.03,hit_magic:.03,hit_crit:.03,cast:.02,kill:.01,death:.01,tower:.01,ui:0,coin:0,coin_big:0,purchase:0,level_up:0,execute:0,start:0,recall:0,victory:0,defeat:0});
const SKILL_IMPACTS=new Set([
  'fx_tank_s1_impact','fx_tank_shield_break','fx_tank_ult_land',
  'fx_mage_passive_burst','fx_mage_s2_burst','fx_mage_ult_meteor',
  'fx_marksman_s1_hit','fx_marksman_s2_land','fx_marksman_ult_tick',
  'fx_assassin_s2_hit','fx_assassin_ult_strike','fx_fighter_ult_tick'
]);
export function jitterFor(key) {
  if(typeof key!=='string') return .02;
  if(key.startsWith('ann_')) return 0;
  if(Object.hasOwn(JITTER_BY_KEY,key)) return JITTER_BY_KEY[key];
  if(key.startsWith('atk_')&&key.endsWith('_hit')) return .04;
  if(SKILL_IMPACTS.has(key)) return .035;
  return .02;
}
export function resolvePitch(key,team,rand) {
  const base=isEnemyVariant(key,team)?.84:1;
  const r=Number.isFinite(rand)?Math.max(0,Math.min(1,rand)):.5;
  return base*(1+(r*2-1)*jitterFor(key));
}
export function variantLevel(key,team,freq,type,level) {
  if(!isEnemyVariant(key,team)) return level;
  if(type==='sine'&&freq>=1000) return 0;
  if(type==='triangle') return level*.85;
  return level;
}
export const MASTER_CHAIN=Object.freeze({preGain:.8,postGain:1.13,trimGain:.5,smoothing:.03,variantPitch:.84});
export function makeSoftClipCurve(length=4097) {
  if(!Number.isFinite(length)||length<2) length=4097;
  const curve=new Float32Array(length);
  for(let s=0;s<length;s++) {
    const i=(s/(length-1)*2-1)*2;
    const a=Math.abs(i);
    const o=a<=.72?a:.72+.28*Math.tanh((a-.72)/.28);
    curve[s]=Math.sign(i)*o*.985;
  }
  return curve;
}

/** Map heroId + slot (0/1/2 or 's1'/'s2'/'ult') to typed cast sound key. */
export function skillSoundName(heroId, slot) {
  const hero = heroId === 'panyue' ? 'tank' : heroId === 'xingli' ? 'mage' : String(heroId || '');
  const s = slot === 0 || slot === '0' || slot === 's1' ? 's1'
    : slot === 1 || slot === '1' || slot === 's2' ? 's2'
    : slot === 2 || slot === '2' || slot === 'ult' ? 'ult' : '';
  return hero && s ? `cast_${hero}_${s}` : 'cast';
}

export const ANNOUNCE_MAX_PER_BATCH=2;
export const ANNOUNCE_MAX_WAIT_SEC=2.4;
export const ANNOUNCE_LEN_FACTOR=.75;
// 原版 orig-ref/index.html @23550 起，yi / At 的 len（秒）。
export const ANNOUNCE_LEN=Object.freeze({match_start:2.8,minions_spawn:1.5,first_blood:1.9,double_kill:1.3,triple_kill:1.5,quadra_kill:2,penta_kill:3,killing_spree:1.3,unstoppable:1.6,legendary:2.6,shutdown:1.4,ace:3.2,tower_destroyed:2.2,epic_spawn:2.4,epic_slain:2.2,super_minions:1.7,victory:2.6,defeat:2.8});
// app.js @52-54 三行字面量须与此一致，既有测试逐字锁定，保留逐行绑定。
export const UNLOCK_GESTURES=Object.freeze(['pointerdown','touchend','keydown']);

export function scheduleAnnounces(entries,nowSec,freeAtSec){
  const plays=[];
  if(!Number.isFinite(nowSec))nowSec=0;
  if(!Number.isFinite(freeAtSec))freeAtSec=0;
  if(!Array.isArray(entries)||!entries.length)return {plays,freeAtSec};
  // 原版原地排序，这里在副本上稳定排序，保留调用方顺序和条目引用。
  const priority=entry=>Number.isFinite(entry.priority)?entry.priority:0;
  let wait=Math.max(0,freeAtSec-nowSec);
  // 用绝对时刻识别跨批边界，避免 (100+2.4)-100 略大于 2.4。
  if(freeAtSec===nowSec+ANNOUNCE_MAX_WAIT_SEC)wait=ANNOUNCE_MAX_WAIT_SEC;
  for(const entry of entries.slice().sort((a,b)=>priority(b)-priority(a))){
    if(plays.length>=ANNOUNCE_MAX_PER_BATCH||wait>ANNOUNCE_MAX_WAIT_SEC)break;
    const key=entry.key;
    const len=Number.isFinite(entry.len)&&entry.len>0?entry.len:ANNOUNCE_LEN[key];
    if(!Number.isFinite(len))continue;
    const occupySec=len*ANNOUNCE_LEN_FACTOR;
    plays.push({entry,key,delaySec:wait,occupySec,duck:key!=='victory'&&key!=='defeat'});
    wait+=occupySec;
    // ace 的 3.2*.75 比 2.4 多一个浮点末位，仍应允许下一条。
    if(Math.abs(wait-ANNOUNCE_MAX_WAIT_SEC)<=Number.EPSILON*ANNOUNCE_MAX_WAIT_SEC)wait=ANNOUNCE_MAX_WAIT_SEC;
  }
  return {plays,freeAtSec:plays.length?nowSec+wait:freeAtSec};
}

// 只比较仍在播放或排队的条目，队尾的结束时刻就是下一批可用的时间。
export function planAnnounceBatch(entries,nowSec,slots){
  const pending=slots.filter(slot=>slot.endSec>nowSec);
  const interrupt=pending.length>0&&entries.some(entry=>pending.every(slot=>entry.priority>slot.priority));
  const next=interrupt?[]:pending;
  const announceFreeAtSec=next.at(-1)?.endSec??0;
  const {plays,freeAtSec}=scheduleAnnounces(entries,nowSec,announceFreeAtSec);
  for(const [i,play] of plays.entries()){
    // 队尾沿用调度器修正过浮点误差的 2.4 秒边界。
    const endSec=i===plays.length-1?freeAtSec:nowSec+plays[i+1].delaySec;
    next.push({priority:play.entry.priority,endSec});
  }
  return {interrupt,plays,slots:next};
}

export function shouldResumeAudio(state,hidden){
  return !!state&&state!=='running'&&state!=='closed'&&!hidden;
}

export const ANNOUNCE_VOICE_TEXT=Object.freeze({first_blood:'First blood!',double_kill:'Double kill!',triple_kill:'Triple kill!',quadra_kill:'Quadra kill!',penta_kill:'Penta kill!',killing_spree:'Killing spree!',unstoppable:'Unstoppable!',legendary:'Legendary!',shutdown:'Shut down!',ace:'Ace!',victory:'Victory!',defeat:'Defeat.'});
export const ANNOUNCE_VOICE_NAMES=Object.freeze(['google uk english male','daniel','microsoft guy','microsoft david','microsoft ryan','microsoft george','alex','aaron','arthur','fred','male']);
export const ANNOUNCE_VOICE_RATE=.92;
export const ANNOUNCE_VOICE_DELAY_SEC=.12;
const MIN_VOICE_VOLUME=.01;

export function pickAnnounceVoice(voices){
  if(!Array.isArray(voices))return null;
  const en=voices.filter(v=>/^en([-_]|$)/i.test(v?.lang||''));
  if(!en.length)return null;
  for(const name of ANNOUNCE_VOICE_NAMES){
    const voice=en.find(v=>String(v.name||'').toLowerCase().includes(name));
    if(voice)return voice;
  }
  return en.find(v=>/en[-_](us|gb)/i.test(v.lang))??en[0];
}

export function announceVoiceParams(key,team,volume){
  const text=ANNOUNCE_VOICE_TEXT[key];
  if(!text||!Number.isFinite(volume)||volume<=MIN_VOICE_VOLUME)return null;
  return {text,rate:ANNOUNCE_VOICE_RATE,pitch:isEnemyVariant('ann_'+key,team)?.5:.75,volume:Math.max(0,Math.min(1,volume))};
}

export class AnnounceVoice {
  constructor({synth,makeUtterance,setTimer,clearTimer}={}) {
    this.synth=synth!==undefined?synth:(globalThis.speechSynthesis??null);
    const Utterance=globalThis.SpeechSynthesisUtterance;
    this.makeUtterance=makeUtterance??(Utterance?text=>new Utterance(text):null);
    this.setTimer=setTimer??((fn,ms)=>globalThis.setTimeout(fn,ms));
    this.clearTimer=clearTimer??(id=>globalThis.clearTimeout(id));
    this.voice=null;this.volume=1;this.timers=new Set();this.disposed=false;
    this.refreshVoice=()=>{try{this.voice=this.synth?pickAnnounceVoice(this.synth.getVoices()):null;}catch{this.voice=null;}};
    if(this.synth){this.refreshVoice();try{this.synth.addEventListener?.('voiceschanged',this.refreshVoice);}catch{}}
  }
  get available(){return !this.disposed&&this.synth!==null&&this.makeUtterance!==null;}
  // 与原版透传不同，NaN 保留上次有效音量。
  setVolume(value){
    const previous=this.volume;
    this.volume=clampVolume(value,previous);
    if(previous>MIN_VOICE_VOLUME&&this.volume<=MIN_VOICE_VOLUME&&this.available)this.stop();
  }
  say(key,team='blue',delaySec=0){
    if(!this.available||!announceVoiceParams(key,team,this.volume))return false;
    const speak=()=>{const params=announceVoiceParams(key,team,this.volume);if(!this.available||!params)return;try{
      const utterance=this.makeUtterance(params.text);
      utterance.lang=this.voice?.lang??'en-US';
      if(this.voice)utterance.voice=this.voice;
      utterance.rate=params.rate;utterance.pitch=params.pitch;utterance.volume=params.volume;
      this.synth.cancel();this.synth.speak(utterance);
    }catch{}};
    if(!(delaySec>.02))speak();
    else{const timer=this.setTimer(()=>{this.timers.delete(timer);speak();},delaySec*1000);this.timers.add(timer);}
    return true;
  }
  stop(){for(const timer of this.timers)this.clearTimer(timer);this.timers.clear();try{this.synth?.cancel();}catch{}}
  dispose(){if(this.disposed)return;this.stop();try{this.synth?.removeEventListener?.('voiceschanged',this.refreshVoice);}catch{}this.disposed=true;}
}

export const BASIC_SOUNDS = Object.freeze({
  tank: { swing:'atk_panyue_swing', hit:'atk_panyue_hit' },
  fighter: { swing:'atk_chijin_swing', hit:'atk_chijin_hit' },
  assassin: { swing:'atk_yeque_swing', hit:'atk_yeque_hit' },
  mage: { charge:'atk_xingli_charge', fire:'atk_xingli_fire', hit:'atk_xingli_hit' },
  marksman: { charge:'atk_fengling_charge', fire:'atk_fengling_fire', hit:'atk_fengling_hit' }
});

// At @20469 sets the default. Specific local cue distances still override it.
const DEFAULT_SOUND_RANGE = 26;
const OBJECTIVE_SOUND_FLOORS = new Map([['epic_roar',.3],['epic_fall',.3],['core_destroyed',.6]]);
const BASIC_PHASE_DELAY_SEC = .035;
const BASIC_IMPACT_GAP_SEC = .015;
const COMBAT_WINDOW_SEC = .12;
const COMBAT_BURST_GAINS = [1,.65,.38];
const SKILL_MERGE_WINDOW_SEC = .12;
const SKILL_MERGE_RADIUS = 5;
const FOREGROUND_CUES = new Set([
  'heartbeat','execute','level_up','kill','death','tower','victory','defeat',
  'epic_roar','epic_fall','core_destroyed','fx_tank_ult_land','fx_assassin_ult_strike'
]);
const EXECUTE_THRESHOLD = HEROES.find(hero=>hero.id==='assassin').passive.values.threshold;
const EFFECT_COOLDOWNS = new Map(Object.entries({
  attack:.10,hit:.10,hit_physical:.09,hit_magic:.09,hit_crit:.09,cast:.14,
  ui:.05,tower:.45,kill:.35,death:.6,purchase:.18,level_up:.3,coin:.06,coin_big:.15,
  execute:.35,fx_mage_ult_meteor:.07
}));

function combatGroup(key) {
  if(typeof key!=='string') return null;
  if(key==='hit_crit'||key.startsWith('fx_')) return 'impact';
  if(key==='cast'||key.startsWith('cast_')) return 'cast';
  if(key==='attack'||key.endsWith('_swing')) return 'swing';
  if(key==='hit'||key.startsWith('hit_')||key.startsWith('atk_')&&key.endsWith('_hit')) return 'hit';
  if(key.startsWith('atk_')) return key.endsWith('_charge')?'charge':'release';
  return null;
}

// Audible ranges in world units, independent of gameplay reach.
export function soundRange(key) {
  if(key?.startsWith('atk_')) return key.endsWith('_charge') ? 12 : key.endsWith('_hit') ? 16 : 18;
  if(key==='cast'||key?.startsWith('cast_')) {
    return key.endsWith('_ult')||key.endsWith('_2')?24:20;
  }
  if(SKILL_IMPACTS.has(key)) return key.includes('_ult')?28:22;
  if(key?.includes('_ult')) return 24;
  return DEFAULT_SOUND_RANGE;
}

export function heartbeatCurve(ratio) {
  const urgency=1-clampVolume(ratio*4,1);
  return {interval:.95-.25*urgency,gain:.6+.4*urgency};
}

// Offsets are in world units relative to the listener.
export function locate(dx,dy,range=DEFAULT_SOUND_RANGE,floor=0) {
  const distance=Math.hypot(dx,dy);
  const gain=distance<=3?1:distance>=range?0:Math.pow(1-(distance-3)/(range-3),1.6);
  const pan=Math.max(-1,Math.min(1,dx/13))*.85;
  const lp=distance>8?17000*Math.pow(.13,Math.min(1,(distance-8)/18)):null;
  return {gain:Math.max(gain,clampVolume(floor,0)),pan,lp};
}

// All layers of a cue share one spatial chain before the SFX bus.
function spatialInput(ctx,target,{gain,pan,lp}) {
  const input=ctx.createGain();
  input.gain.value=gain;
  let output=input;
  if(lp!==null) {
    const filter=ctx.createBiquadFilter();
    filter.type='lowpass';
    filter.frequency.value=lp;
    output.connect(filter);
    output=filter;
  }
  if(pan && typeof ctx.createStereoPanner==='function') {
    try {
      const panner=ctx.createStereoPanner();
      panner.pan.value=pan;
      output.connect(panner);
      output=panner;
    } catch { /* Some contexts expose the factory but cannot create a panner. */ }
  }
  output.connect(target);
  return input;
}

// Sustained layers stay below the existing casts and impact cues.
const AREA_SOUNDS = {
  area_tank_ult: { type:'sine', hz:55, cutoff:480, tone:.09, noise:.10 },
  area_fighter_ult: { type:'triangle', hz:98, cutoff:1350, tone:.055, noise:.19 },
  area_mage_ult: { type:'sine', hz:261.63, cutoff:2750, tone:.052, noise:.13 },
  area_marksman_ult: { type:'triangle', hz:165, cutoff:4300, tone:.026, noise:.16 },
  area_mage_s2: { type:'sine', hz:392, cutoff:1050, tone:.060, noise:.07 },
  area_physical: { type:'triangle', hz:82.41, cutoff:900, tone:.06, noise:.11 },
  area_magic: { type:'sine', hz:220, cutoff:1900, tone:.065, noise:.09 },
  area_default: { type:'sine', hz:110, cutoff:700, tone:.04, noise:.08 },
  ambient_river: { cutoff:950, noise:.033, attack:.22 },
  ambient_jungle: { cutoff:2100, noise:.023, filterType:'bandpass' },
  ambient_brush: { cutoff:3400, noise:.026, filterType:'bandpass', attack:.22 },
  ambient_base: { type:'sine', hz:130.81, cutoff:520, tone:.023, noise:.013, attack:.22 }
};
const ZONE_SOUNDS = new Map([
  ['tank','area_tank_ult'], ['spin','area_fighter_ult'],
  ['mage','area_mage_ult'], ['arrows','area_marksman_ult']
]);
const RIVER_BED = Symbol('river');
const JUNGLE_BED = Symbol('jungle');
const BRUSH_BED = Symbol('brush');
const BASE_BED = Symbol('base');
const JUNGLE_CAMPS = MAP.camps.filter(camp=>camp.side!=='neutral');
const BASE_LINES = Object.entries(MAP.fountains).map(([team,fountain])=>[fountain,MAP.cores[team]]);

function segmentOffset({x,y},a,b) {
  const sx=b.x-a.x, sy=b.y-a.y;
  const t=clampVolume(((x-a.x)*sx+(y-a.y)*sy)/(sx*sx+sy*sy),0);
  const dx=a.x+sx*t-x, dy=a.y+sy*t-y;
  return {dx,dy,distance:Math.hypot(dx,dy)};
}

function riverMix(player) {
  let nearest={distance:Infinity};
  for(let i=1;i<MAP.river.length;i++) {
    const edge=segmentOffset(player,MAP.river[i-1],MAP.river[i]);
    if(edge.distance<nearest.distance) nearest=edge;
  }
  return locate(nearest.dx,nearest.dy,MAP.riverWidth/2+6);
}

function brushMix(player) {
  let nearest={distance:Infinity};
  for(const brush of MAP.bushes) {
    let inside=false;
    for(let i=0,j=brush.length-1;i<brush.length;j=i++) {
      const a=brush[j], b=brush[i];
      const edge=segmentOffset(player,a,b);
      if(edge.distance<nearest.distance) nearest=edge;
      if((a.y>player.y)!==(b.y>player.y)
        &&player.x<a.x+(player.y-a.y)*(b.x-a.x)/(b.y-a.y)) inside=!inside;
    }
    if(inside) return {gain:1,pan:0};
  }
  if(nearest.distance>=3) return {gain:0,pan:0};
  return {gain:(1-nearest.distance/3)**2,pan:locate(nearest.dx,nearest.dy).pan};
}

function baseMix(player) {
  let strongest={gain:0,pan:0};
  for(const [fountain,core] of BASE_LINES) {
    const {dx,dy}=segmentOffset(player,fountain,core);
    const mix=locate(dx,dy,MAP.fountainRadius+6);
    if(mix.gain>strongest.gain) strongest=mix;
  }
  return strongest;
}

function jungleMix(player) {
  let strongest={gain:0,pan:0};
  for(const camp of JUNGLE_CAMPS) {
    const mix=locate(camp.x-player.x,camp.y-player.y,camp.radius+10);
    if(mix.gain>strongest.gain) strongest=mix;
  }
  return strongest;
}

const AREA_ATTACK_SEC = .06;
const AREA_RELEASE_SEC = .25;

// Ey @30268: the mage's eight-note MIDI phrase.
export const STRUM_NOTES=Object.freeze([76,79,81,83,86,83,81,79]);
export function strumNote(v) { return midiToFreq(STRUM_NOTES[v%STRUM_NOTES.length]); }

export class GameAudio {
  constructor() {
    this.ctx=null;
    this.master=null;
    this.sfxGain=null;
    this.routineGain=null;
    this.combatCompressor=null;
    this.recentSkills=new Map();
    this.combatBursts=new Map();
    this.executeTargets=new Set();
    this.musicGain=null;
    this.musicMix=null;
    this.musicLowpass=null;
    this.musicMuffled=false;
    this.explorationGain=null;
    this.battleLayerGain=null;
    this.explorationLevel=1;
    this.battleLayerLevel=0;
    this.battleEmotion=0;
    this.lastBattleMusicTime=null;
    this.battleMusicPlayer=null;
    this.musicDelay=null;
    this.musicDelayLp=null;
    this.musicDelayFb=null;
    this.musicDelayWet=null;
    this.masterVolume=.8;
    this.sfxVolume=.9;
    this.musicVolume=.5;
    this.volume=this.masterVolume;
    this.muted=false;
    this.musicEnabled=true;
    this.track='menu';
    this.active=new Set();
    this.musicActive=new Set();
    this.last=new Map();
    this.nextMusic=0;
    this.musicStep=0;
    this.musicBar=0;
    this.trackFadeStart=0;
    this.trackFadeDur=0;
    this.rngState=20261206;
    this.noiseBuffer=null;
    this.jitterRandom=Math.random;
    this.strums=new WeakMap();
    this.basicEffects=new WeakSet();
    this.basicFlights=new Map();
    this.lastObjectiveEvent=0;
    this.areaVoices=new Map();
    this.postGain=null;
    this.trimGain=null;
    this.waveshaper=null;
    this.outputGain=null;
    this.voice=new AnnounceVoice();this._syncVoiceVolume();
  }
  _rand() {
    this.rngState=(Math.imul(this.rngState,1664525)+1013904223)>>>0;
    return this.rngState/4294967296;
  }
  stepDur(track=this.track) {
    const cfg=TRACK_CONFIG[track]||TRACK_CONFIG.menu;
    return 60/cfg.bpm/cfg.stepsPerBeat;
  }
  async unlock() {
    try {
      if(!this.ctx) {
        const AC=(typeof window!=='undefined'&&(window.AudioContext||window.webkitAudioContext))||globalThis.AudioContext||globalThis.webkitAudioContext;
        if(!AC) return false;
        this.ctx=new AC();
        this.master=this.ctx.createGain();
        this.master.gain.value=MASTER_CHAIN.preGain;
        this.sfxGain=this.ctx.createGain();
        this.sfxGain.gain.value=this.sfxVolume;
        this.musicGain=this.ctx.createGain();
        this.musicGain.gain.value=this.musicEnabled?this.musicVolume:0;
        this.sfxGain.connect(this.master);
        this.combatCompressor=this.ctx.createDynamicsCompressor();
        this.combatCompressor.threshold.value=-18;
        this.combatCompressor.knee.value=6;
        this.combatCompressor.ratio.value=8;
        this.combatCompressor.attack.value=.003;
        this.combatCompressor.release.value=.16;
        this.combatCompressor.connect(this.sfxGain);
        this.routineGain=this.ctx.createGain();
        this.routineGain.connect(this.sfxGain);
        this.musicLowpass=this.ctx.createBiquadFilter();
        this.musicLowpass.type='lowpass';
        this.musicLowpass.frequency.value=this._musicCutoff();
        this.musicGain.connect(this.musicLowpass);
        this.musicLowpass.connect(this.master);
        // Announcement ducking has its own envelope. The slider controls dry and delayed output.
        this.musicMix=this.ctx.createGain();
        this.musicMix.connect(this.musicGain);
        // Both layers pass through the same volume and duck envelope, including the delay send.
        this.explorationGain=this.ctx.createGain();
        this.explorationGain.gain.value=this.explorationLevel;
        this.explorationGain.connect(this.musicMix);
        this.battleLayerGain=this.ctx.createGain();
        this.battleLayerGain.gain.value=this.battleLayerLevel;
        this.battleLayerGain.connect(this.musicMix);
        if(typeof this.ctx.createDelay==='function') {
          const cfg=TRACK_CONFIG[this.track]||TRACK_CONFIG.menu;
          this.musicDelay=this.ctx.createDelay(1.5);
          this.musicDelay.delayTime.value=Math.min(1.4,(60/cfg.bpm)*cfg.delayBeats);
          this.musicDelayLp=this.ctx.createBiquadFilter();
          this.musicDelayLp.type='lowpass';
          this.musicDelayLp.frequency.value=2600;
          this.musicDelayFb=this.ctx.createGain();
          this.musicDelayFb.gain.value=.3;
          this.musicDelayWet=this.ctx.createGain();
          this.musicDelayWet.gain.value=.22;
          this.musicGain.connect(this.musicDelay);
          this.musicDelay.connect(this.musicDelayLp);
          this.musicDelayLp.connect(this.musicDelayFb);
          this.musicDelayFb.connect(this.musicDelay);
          this.musicDelayLp.connect(this.musicDelayWet);
          this.musicDelayWet.connect(this.musicGain);
        }
        const limiter=this.ctx.createDynamicsCompressor();
        limiter.threshold.value=-9; limiter.knee.value=6; limiter.ratio.value=8;
        limiter.attack.value=.003; limiter.release.value=.2;
        this.postGain=this.ctx.createGain(); this.postGain.gain.value=MASTER_CHAIN.postGain;
        this.trimGain=this.ctx.createGain(); this.trimGain.gain.value=MASTER_CHAIN.trimGain;
        this.outputGain=this.ctx.createGain();
        this.outputGain.gain.value=this.muted?0:Math.max(0,Math.min(1,this.masterVolume));
        this.master.connect(limiter); limiter.connect(this.postGain); this.postGain.connect(this.trimGain);
        if(typeof this.ctx.createWaveShaper==='function') {
          this.waveshaper=this.ctx.createWaveShaper();
          this.waveshaper.curve=makeSoftClipCurve();
          this.trimGain.connect(this.waveshaper); this.waveshaper.connect(this.outputGain);
        } else {
          this.trimGain.connect(this.outputGain);
        }
        this.outputGain.connect(this.ctx.destination);
        const length=Math.floor(this.ctx.sampleRate*.65);
        this.noiseBuffer=this.ctx.createBuffer(1,length,this.ctx.sampleRate);
        const data=this.noiseBuffer.getChannelData(0);
        let seed=731;
        for(let i=0;i<data.length;i++) { seed=(seed*1664525+1013904223)>>>0; data[i]=(seed/4294967296)*2-1; }
      }
      if(shouldResumeAudio(this.ctx.state,globalThis.document?.hidden)) await this.ctx.resume();
      return this.ctx.state==='running';
    } catch { return false; }
  }
  setVolume(value) {
    const num=Number(value);
    this.masterVolume=Number.isFinite(num)?Math.max(0,Math.min(1,num)):0;
    this.volume=this.masterVolume;
    this._gain();
    this._syncVoiceVolume();
  }
  setVolumes({ master, sfx, music } = {}) {
    if(master!==undefined) {
      this.masterVolume=clampVolume(master,this.masterVolume);
      this.volume=this.masterVolume;
    }
    if(sfx!==undefined) this.sfxVolume=clampVolume(sfx,this.sfxVolume);
    if(music!==undefined) {
      const prev=this.musicVolume;
      this.musicVolume=clampVolume(music,this.musicVolume);
      if(prev>0&&this.musicVolume<=0) this._fadeOutMusic(.08);
      if(prev<=0&&this.musicVolume>0&&this.musicEnabled) {
        this._restartMusicBar();
        this.nextMusic=0;
      }
    }
    this._gain();
    this._syncVoiceVolume();
  }
  setMuted(value) { this.muted=!!value; this._gain(); this._syncVoiceVolume(); }
  _syncVoiceVolume(){this.voice?.setVolume(this.muted?0:this.masterVolume*this.sfxVolume);}
  sayAnnounce(key,team,delaySec){return this.voice?this.voice.say(key,team,delaySec):false;}
  _gain() {
    if(!this.ctx) return;
    const now=this.ctx.currentTime;
    if(this.outputGain) this.outputGain.gain.setTargetAtTime(this.muted?0:Math.max(0,Math.min(1,this.masterVolume)),now,.03);
    if(this.sfxGain) this.sfxGain.gain.setTargetAtTime(this.sfxVolume,now,.03);
    if(this.musicGain) this.musicGain.gain.setTargetAtTime(this.musicEnabled?this.musicVolume:0,now,.03);
  }
  setMusic(value) {
    const next=!!value;
    if(next===this.musicEnabled) return;
    const prev=this.musicEnabled;
    this.musicEnabled=next;
    this._gain();
    if(!next) {
      this._fadeOutMusic(.12);
      this.nextMusic=0;
    } else {
      if(!prev) this._restartMusicBar();
      const spb=(TRACK_CONFIG[this.track]||TRACK_CONFIG.menu).stepsPerBar;
      this.musicStep-=this.musicStep%spb;
      this.nextMusic=0;
      if(this.ctx) {
        this.trackFadeStart=this.ctx.currentTime;
        this.trackFadeDur=.2;
      }
    }
  }
  _restartMusicBar() {
    const {score,stepsPerBar}=TRACK_CONFIG[this.track];
    if(!score) this.musicStep-=this.musicStep%stepsPerBar;
  }
  /** Apply normalized layer gains supplied by the combat music policy. */
  setBattleMusicMix({exploration,battle}={}) {
    if(this.track!=='battle') return;
    const now=this.ctx?.currentTime;
    const explorationLevel=clampVolume(exploration,this.explorationLevel);
    const battleLevel=clampVolume(battle,this.battleLayerLevel);
    if(explorationLevel!==this.explorationLevel) {
      this.explorationLevel=explorationLevel;
      this.explorationGain?.gain.setTargetAtTime(explorationLevel,now,MASTER_CHAIN.smoothing);
    }
    if(battleLevel!==this.battleLayerLevel) {
      this.battleLayerLevel=battleLevel;
      this.battleLayerGain?.gain.setTargetAtTime(battleLevel,now,MASTER_CHAIN.smoothing);
    }
  }
  _musicCutoff() {
    return this.musicMuffled?DEATH_MUSIC_CUTOFF_HZ:this.ctx.sampleRate/2;
  }
  _setMusicMuffled(muffled) {
    if(muffled===this.musicMuffled) return;
    this.musicMuffled=muffled;
    this.musicLowpass?.frequency.setTargetAtTime(this._musicCutoff(),this.ctx.currentTime,.09);
  }
  _resetBattleMusic() {
    this.lastBattleMusicTime=null;
    this.battleMusicPlayer=null;
    this.battleEmotion=0;
    this._setMusicMuffled(false);
    this.setBattleMusicMix({exploration:1,battle:0});
  }
  /** Switch between the menu, battle, and one-shot result scores. */
  setTrack(track) {
    const next=typeof track==='string'&&Object.hasOwn(TRACK_CONFIG,track)?track:'menu';
    if(next===this.track) return;
    this.track=next;
    this._fadeOutMusic(.3);
    this._resetBattleMusic();
    this.musicStep=0;
    this.musicBar=0;
    this.nextMusic=0;
    if(this.ctx) {
      const now=this.ctx.currentTime;
      this.trackFadeStart=now;
      this.trackFadeDur=.3;
      if(this.musicDelay?.delayTime) {
        const cfg=TRACK_CONFIG[next];
        const delaySec=Math.min(1.4,(60/cfg.bpm)*cfg.delayBeats);
        if(typeof this.musicDelay.delayTime.setTargetAtTime==='function') {
          this.musicDelay.delayTime.setTargetAtTime(delaySec,now,.15);
        } else {
          this.musicDelay.delayTime.value=delaySec;
        }
      }
    }
  }
  /** Temporarily duck the music mix during major announcements/events (ref: orig-ref/index.html Ny.duck @97597). */
  duck(ratio=.65,hold=.22) {
    if(!this.ctx||this.ctx.state!=='running'||!this.musicEnabled||this.muted||this.musicVolume<=0) return;
    const param=this.musicMix?.gain;
    if(!param) return;
    const now=this.ctx.currentTime;
    param.cancelScheduledValues(now);
    param.setTargetAtTime(clampVolume(ratio,.65),now,.04);
    param.setTargetAtTime(1,now+hold,.12);
  }
  _fadeOutMusic(duration=.3) {
    if(!this.ctx||!this.musicActive.size) return;
    const now=this.ctx.currentTime;
    const tc=Math.max(.02,duration/3.5);
    for(const entry of this.musicActive) {
      try {
        entry.gain?.gain?.cancelScheduledValues?.(now);
        entry.gain?.gain?.setTargetAtTime?.(.0001,now,tc);
        entry.source.stop(now+duration+.04);
      } catch {}
    }
    this.musicActive.clear();
  }
  _tone(freq,duration=.15,type='sine',level=.2,delay=0,endFreq=null,bus='sfx',input=null) {
    if(!this.ctx||this.ctx.state!=='running') return;
    const busGain=bus==='music'?this.musicMix||this.musicGain:this.sfxGain;
    const target=input||busGain||this.master;
    if(!target) return;
    const scaled=busGain?level:level*(bus==='music'?this.musicVolume:this.sfxVolume);
    if(scaled<=0) return;
    const t=this.ctx.currentTime+delay;
    const oscillator=this.ctx.createOscillator(), envelope=this.ctx.createGain();
    oscillator.type=type;
    oscillator.frequency.setValueAtTime(Math.max(20,freq),t);
    if(endFreq) oscillator.frequency.exponentialRampToValueAtTime(Math.max(20,endFreq),t+duration);
    const attack=Math.min(.025,duration*.15);
    envelope.gain.setValueAtTime(.0001,t);
    envelope.gain.exponentialRampToValueAtTime(Math.max(.0002,scaled),t+attack);
    envelope.gain.exponentialRampToValueAtTime(.0001,t+duration);
    oscillator.connect(envelope); envelope.connect(target);
    this.active.add(oscillator);
    const musicEntry=bus==='music'?{source:oscillator,gain:envelope}:null;
    if(musicEntry) this.musicActive.add(musicEntry);
    oscillator.onended=()=>{
      this.active.delete(oscillator);
      if(musicEntry) this.musicActive.delete(musicEntry);
      oscillator.disconnect(); envelope.disconnect();
    };
    oscillator.start(t); oscillator.stop(t+duration+.02);
  }
  _noise(duration=.12,level=.1,cutoff=1400,delay=0,bus='sfx',filterType='lowpass',input=null) {
    if(!this.ctx||!this.noiseBuffer||this.ctx.state!=='running') return;
    const busGain=bus==='music'?this.musicMix||this.musicGain:this.sfxGain;
    const target=input||busGain||this.master;
    if(!target) return;
    const scaled=busGain?level:level*(bus==='music'?this.musicVolume:this.sfxVolume);
    if(scaled<=0) return;
    const t=this.ctx.currentTime+delay, source=this.ctx.createBufferSource(), filter=this.ctx.createBiquadFilter(), gain=this.ctx.createGain();
    source.buffer=this.noiseBuffer; filter.type=filterType; filter.frequency.value=cutoff;
    gain.gain.setValueAtTime(Math.max(.0002,scaled),t); gain.gain.exponentialRampToValueAtTime(.0001,t+duration);
    source.connect(filter); filter.connect(gain); gain.connect(target);
    this.active.add(source);
    const musicEntry=bus==='music'?{source,gain}:null;
    if(musicEntry) this.musicActive.add(musicEntry);
    source.onended=()=>{
      this.active.delete(source);
      if(musicEntry) this.musicActive.delete(musicEntry);
      source.disconnect(); filter.disconnect(); gain.disconnect();
    };
    source.start(t); source.stop(t+duration+.015);
  }
  areaStart(id,key,mix={gain:1,pan:0}) {
    const ctx=this.ctx;
    if(id==null||this.areaVoices.has(id)||!this.sfxGain||ctx?.state!=='running'
      ||this.muted||this.masterVolume<=0||this.sfxVolume<=0||!(mix.gain>.004)
      ||!Object.hasOwn(AREA_SOUNDS,key)) return false;
    const {type,hz,cutoff,tone,noise,filterType='lowpass',attack=AREA_ATTACK_SEC}=AREA_SOUNDS[key];
    if(!hz&&!this.noiseBuffer) return false;
    const level=tone??noise;
    const started=ctx.currentTime;
    const envelope=ctx.createGain(), spatial=ctx.createGain();
    const sources=[], nodes=[envelope,spatial];
    if(hz) {
      const oscillator=ctx.createOscillator();
      oscillator.type=type;
      oscillator.frequency.value=hz;
      oscillator.connect(envelope);
      sources.push(oscillator);
      nodes.push(oscillator);
    }
    if(this.noiseBuffer) {
      const air=ctx.createBufferSource(), filter=ctx.createBiquadFilter(), airGain=ctx.createGain();
      air.buffer=this.noiseBuffer;
      air.loop=true;
      filter.type=filterType;
      filter.frequency.value=cutoff;
      airGain.gain.value=noise/level;
      air.connect(filter); filter.connect(airGain); airGain.connect(envelope);
      sources.push(air);
      nodes.push(air,filter,airGain);
    }
    envelope.gain.setValueAtTime(0,started);
    envelope.gain.linearRampToValueAtTime(level,started+attack);
    envelope.connect(spatial);
    spatial.gain.value=mix.gain;
    let panner;
    try { panner=ctx.createStereoPanner?.(); } catch { /* Stereo panning is optional. */ }
    const target=key.startsWith('area_')?this.combatCompressor||this.sfxGain:this.sfxGain;
    if(panner) {
      panner.pan.value=mix.pan;
      spatial.connect(panner); panner.connect(target);
      nodes.push(panner);
    } else spatial.connect(target);
    const disconnect=()=>{
      for(const node of nodes) node.disconnect();
      if(this.areaVoices.get(id)===voice) this.areaVoices.delete(id);
    };
    const voice={sources,envelope,spatial,panner,started,level,attack,disconnect};
    let remaining=sources.length;
    for(const source of sources) {
      this.active.add(source);
      source.onended=()=>{
        this.active.delete(source);
        if(--remaining===0) disconnect();
      };
      source.start(started);
    }
    this.areaVoices.set(id,voice);
    return true;
  }
  areaEnd(id) {
    const voice=this.areaVoices.get(id);
    if(!voice) return false;
    this.areaVoices.delete(id);
    const now=this.ctx.currentTime;
    const running=this.ctx.state==='running';
    const end=running?now+AREA_RELEASE_SEC:now;
    if(running) {
      const param=voice.envelope.gain;
      // Hold the current attack level even when the region ends during onset.
      const level=voice.level*Math.min(1,Math.max(0,(now-voice.started)/voice.attack));
      param.cancelScheduledValues(now);
      param.setValueAtTime(level,now);
      param.linearRampToValueAtTime(0,end);
    }
    for(const source of voice.sources) {
      source.stop(end);
      if(!running) {
        this.active.delete(source);
        source.onended=null;
      }
    }
    if(!running) voice.disconnect();
    return true;
  }
  syncAreaSounds(world) {
    const live=new Set();
    if(world?.player&&!world.paused&&!world.winner&&this.ctx&&this.ctx.state!=='closed') {
      const {player}=world;
      const sync=(id,key,mix,smoothing=.03)=>{
        live.add(id);
        const voice=this.areaVoices.get(id);
        if(!voice) {
          this.areaStart(id,key,mix);
        } else if(this.ctx.state==='running') {
          const now=this.ctx.currentTime;
          voice.spatial.gain.setTargetAtTime(mix.gain,now,smoothing);
          voice.panner?.pan.setTargetAtTime(mix.pan,now,smoothing);
        }
      };
      if(player.alive!==false&&Number.isFinite(player.x)&&Number.isFinite(player.y)) {
        const river=riverMix(player), jungle=jungleMix(player);
        const brush=brushMix(player), base=baseMix(player);
        if(river.gain>0) sync(RIVER_BED,'ambient_river',river,.12);
        if(jungle.gain>0) sync(JUNGLE_BED,'ambient_jungle',jungle,.12);
        if(brush.gain>0) sync(BRUSH_BED,'ambient_brush',brush,.12);
        if(base.gain>0) sync(BASE_BED,'ambient_base',base,.12);
      }
      const zoneMix=position=>locate(position.x-player.x,position.y-player.y,24);
      // The simulation preserves each zone and pending job object until it ends.
      for(const zone of world._zones??[]) {
        const key=ZONE_SOUNDS.get(zone.style)
          ??(zone.dtype==='magic'?'area_magic':zone.dtype==='physical'?'area_physical':'area_default');
        sync(zone,key,zoneMix(zone));
      }
      for(const job of world._pending??[]) {
        if(job.kind==='circle'&&job.vfx==='mage_s2_burst') sync(job,'area_mage_s2',zoneMix(job));
      }
    }
    for(const id of this.areaVoices.keys()) {
      if(!live.has(id)) this.areaEnd(id);
    }
  }
  strum(owner,now) {
    const last=this.strums.get(owner);
    const v=last && now>=last.time && now-last.time<=3 ? last.v+1 : 0;
    this.strums.set(owner,{time:now,v});
    return v;
  }
  _sfxAudible() {
    return this.ctx?.state==='running'&&!this.muted&&this.masterVolume>0&&this.sfxVolume>0;
  }
  tickPlayerBeds(world) {
    const p=world.player;
    if(world.winner || !p?.alive || !(p.hp>0 && p.hp<p.maxHp*.25)) {
      this.beatPlayer=null;
      return;
    }
    if(world.paused||!this._sfxAudible()) return;
    const {interval,gain}=heartbeatCurve(p.hp/p.maxHp);
    if(this.beatPlayer===p && world.time<this.lastBeat+interval) return;
    this.beatPlayer=p;
    this.lastBeat=world.time;
    this.play('heartbeat',p.team,null,null,undefined,null,gain);
  }
  _tickExecuteCue(world,effects,start) {
    const {player}=world;
    if(player?.heroId!=='assassin'||!player.alive||world.winner) {
      this.executeTargets.clear();
      return;
    }
    for(const target of this.executeTargets) {
      if(!target.alive||target.hp>=target.maxHp*EXECUTE_THRESHOLD) this.executeTargets.delete(target);
    }
    if(!this._sfxAudible()) return;
    for(let i=start;i<effects.length;i++) {
      const fx=effects[i];
      if(fx.kind!=='hit'||fx.sourceId!==player.id) continue;
      const target=world.getEntity(fx.targetId);
      if(target?.type!=='hero'||target.team===player.team||!target.alive||target.visibleTo?.[player.team]===false
        ||!(target.hp>0&&target.hp<target.maxHp*EXECUTE_THRESHOLD)||this.executeTargets.has(target)) continue;
      this.executeTargets.add(target);
      this.play('execute',player.team);
    }
  }
  _tickBattleMusic(world) {
    const player=world.player, now=world.time;
    if(this.track!=='battle'||world.winner||!player||!Number.isFinite(now)) return;
    if(player!==this.battleMusicPlayer||now<this.lastBattleMusicTime) this._resetBattleMusic();
    const previous=this.lastBattleMusicTime??now;
    this.lastBattleMusicTime=now;
    this.battleMusicPlayer=player;
    this._setMusicMuffled(player.alive===false);

    // Use the simulation's hero combat timestamp and clock so pausing the match pauses the mix.
    const hit=player._lastSupportCombat;
    const combatTime=player.alive&&Number.isFinite(hit)
      ?Math.max(0,Math.min(now,hit+COMBAT_MUSIC_HOLD_SEC)-Math.max(previous,hit)):0;
    // Decay before and after the combat interval, including when a tick straddles its end.
    const idleBefore=combatTime>0?Math.max(0,hit-previous):0;
    const idleAfter=Math.max(0,now-previous-combatTime-idleBefore);
    const start=Math.max(0,this.battleEmotion-idleBefore*COMBAT_MUSIC_FALL_PER_SEC);
    const peak=Math.min(1,start+combatTime*COMBAT_MUSIC_RISE_PER_SEC);
    this.battleEmotion=Math.max(0,peak-idleAfter*COMBAT_MUSIC_FALL_PER_SEC);
    this.setBattleMusicMix({exploration:1-.65*this.battleEmotion,battle:this.battleEmotion});
  }
  playMageBasics(world) {
    this.playBasicLaunches(world,'mage');
  }
  playBasicLaunches(world,onlyHero=null) {
    // Each ranged basic appends a job and a projectile in the same order.
    let j=world._pending.length;
    for(let i=world.effects.length-1;i>=0;i--) {
      const fx=world.effects[i];
      if(fx.life!==fx.maxLife) break;
      if(fx.kind!=='projectile') continue;
      while(j && world._pending[j-1].kind!=='basic') j--;
      if(!j) break;
      const job=world._pending[--j];
      if(job.at!==world.time+fx.maxLife || this.basicEffects.has(fx)) continue;
      const owner=world.getEntity(job.sourceId);
      const cues=BASIC_SOUNDS[owner?.heroId];
      if(!cues?.fire || (onlyHero && owner.heroId!==onlyHero)) continue;
      this.basicEffects.add(fx);
      // The projectile is the first available cue. Leave room for the charge
      // before the release, within the simulation's minimum 50 ms flight.
      this.basicFlights.set(job,(this.ctx?.currentTime??0)+BASIC_PHASE_DELAY_SEC);
      this.play(cues.charge,fx.team,fx,world.player);
      const note=owner.heroId==='mage'?this.strum(owner,world.time):null;
      this.play(cues.fire,fx.team,fx,world.player,undefined,note,1,BASIC_PHASE_DELAY_SEC);
    }
  }
  playBattleEvents(world) {
    const events=world.events??[];
    let start=events.length;
    while(start && events[start-1].id>this.lastObjectiveEvent) start--;
    for(let i=start;i<events.length;i++) {
      const event=events[i];
      this.lastObjectiveEvent=event.id;
      if(event.type==='announce' && (event.key==='epic_spawn'||event.key==='epic_slain')) {
        const slain=event.key==='epic_slain';
        const fallen=slain && world.entities.find(e=>e.type==='monster' && e.variant===event.variant &&
          !e.alive && e._deadAt===event.time);
        const position=fallen || world.camps?.find(c=>c.variant===event.variant);
        if(position) this.play(slain?'epic_fall':'epic_roar',position.team??'neutral',position,world.player);
      } else if(event.type==='purchase'&&event.auto===true) {
        // Manual purchases already have immediate feedback from the command handler.
        this.play('purchase',event.team);
      } else if(event.type==='victory') {
        const core=world.entities.find(e=>e.type==='core' && !e.alive && e.team!==event.team);
        if(core) this.play('core_destroyed',core.team,core,world.player);
      }
    }
  }
  tickBattleSounds(world) {
    this._tickBattleMusic(world);
    this.tickPlayerBeds(world);
    if(world.paused) return;
    if(this.soundPlayer!==world.player) {
      if(this.soundPlayer) this._resetCombatMix();
      this.soundPlayer=world.player;
      this.basicFlights.clear();
      this.executeTargets.clear();
      this.lastObjectiveEvent=0;
    }
    this.playBattleEvents(world);
    this.playBasicLaunches(world);
    const effects=world.effects;
    let start=effects.length;
    while(start && effects[start-1].life===effects[start-1].maxLife) start--;
    this._tickExecuteCue(world,effects,start);
    const impact=(owner,fx,delay)=>{
      this.basicEffects.add(fx);
      this.play(BASIC_SOUNDS[owner.heroId].hit,owner.team,fx,world.player,undefined,null,1,delay);
    };
    // Require a damage effect. Catch-up ticks can share the same audio clock.
    for(const [job,releaseAt] of this.basicFlights) {
      if(job.at>world.time+1e-8) continue;
      this.basicFlights.delete(job);
      const owner=world.getEntity(job.sourceId);
      if(!owner) continue;
      for(let i=start;i<effects.length;i++) {
        const fx=effects[i];
        if(fx.kind==='hit' && fx.sourceId===job.sourceId && fx.targetId===job.targetId && fx.dtype===job.dtype &&
          !this.basicEffects.has(fx)) {
          const delay=Math.max(0,releaseAt+BASIC_IMPACT_GAP_SEC-(this.ctx?.currentTime??0));
          impact(owner,fx,delay);
          break;
        }
      }
    }
    // _applyBasic emits damage immediately before the untagged melee slash.
    for(let i=start;i<effects.length;i++) {
      const slash=effects[i];
      if(slash.kind!=='slash' || slash.vfx || this.basicEffects.has(slash)) continue;
      const owner=world.entities.find(e=>e.team===slash.team && BASIC_SOUNDS[e.heroId]?.swing &&
        e.attackFlash===slash.maxLife && e.facing===slash.facing && Math.hypot(e.x-slash.x,e.y-slash.y)<1);
      if(!owner) continue;
      this.basicEffects.add(slash);
      this.play(BASIC_SOUNDS[owner.heroId].swing,owner.team,slash,world.player);
      for(let k=start;k<i;k++) {
        const fx=effects[k];
        if(fx.kind==='hit' && fx.sourceId===owner.id && fx.x===slash.toX && fx.y===slash.toY && !this.basicEffects.has(fx)) {
          // Swing and damage share a simulation tick, so stagger their audio.
          impact(owner,fx,BASIC_PHASE_DELAY_SEC);
          break;
        }
      }
    }
  }
  _combatBurstGain(group,now) {
    const recent=this.combatBursts.get(group)??[];
    while(recent.length&&now>=recent[0]+COMBAT_WINDOW_SEC) recent.shift();
    const gain=COMBAT_BURST_GAINS[recent.length]??0;
    if(gain) {
      recent.push(now);
      this.combatBursts.set(group,recent);
    }
    return gain;
  }
  _resetCombatMix() {
    this.combatBursts.clear();
    this.recentSkills.clear();
    const now=this.ctx?.currentTime;
    this.routineGain?.gain.cancelScheduledValues(now);
    this.routineGain?.gain.setValueAtTime(1,now);
  }
  /** Effect names: ui, start, attack, cast, hit, hit_physical, hit_magic, hit_crit, cast_<hero>_<slot>, fx_*, kill, death, tower, victory, defeat, recall, purchase and ann_* cues. */
  play(name,team='blue',position=null,listener=null,range=position?.soundRange??soundRange(name),strumIndex=null,gain=1,delaySec=0) {
    if(this.track==='battle'&&(name==='victory'||name==='defeat')) this.setTrack(name);
    if(!this.ctx||this.ctx.state!=='running'||this.muted||this.masterVolume<=0||this.sfxVolume<=0||!this._sfxAudible()||!(gain>0)) return;
    const floor=OBJECTIVE_SOUND_FLOORS.get(name)??0;
    const spatial=position&&listener?locate(position.x-listener.x,position.y-listener.y,range,floor):null;
    if(spatial && !(spatial.gain>.004)) return;
    let key=name;
    if(typeof key==='string'&&key.startsWith('cast_')) {
      const m=key.match(/^cast_([a-z]+)_([a-z0-9]+)$/);
      if(m) key=skillSoundName(m[1],m[2]);
    }
    const now=this.ctx.currentTime;
    const strummed=(key==='attack'||key==='atk_xingli_fire') && strumIndex!==null;
    const family=combatGroup(key);
    const onset=now+delaySec;
    // Use audible onset and world-space proximity for overlapping skill cues.
    const positionedSkill=spatial&&(family==='cast'||SKILL_IMPACTS.has(key));
    const cooldown=floor||strummed||positionedSkill?0:EFFECT_COOLDOWNS.get(key)??.08;
    if(cooldown&&now<(this.last.get(key)??-Infinity)+cooldown) return;
    let recent;
    if(positionedSkill) {
      recent=(this.recentSkills.get(key)??[]).filter(cue=>now<cue.onset+SKILL_MERGE_WINDOW_SEC);
      if(recent.some(cue=>onset<cue.onset+SKILL_MERGE_WINDOW_SEC
        &&cue.onset<onset+SKILL_MERGE_WINDOW_SEC
        &&Math.hypot(position.x-cue.x,position.y-cue.y)<=SKILL_MERGE_RADIUS)) return;
    }
    const foreground=FOREGROUND_CUES.has(key)||(typeof key==='string'&&key.startsWith('ann_'));
    const group=foreground?null:(strummed?'release':family);
    if(group) {
      gain*=this._combatBurstGain(group,now);
      if(!gain) return;
    }
    if(cooldown) this.last.set(key,now);
    if(recent) {
      recent.push({x:position.x,y:position.y,onset});
      this.recentSkills.set(key,recent);
    }
    // Lower routine attacks already under way as well as new ones.
    if(foreground&&this.routineGain) {
      const param=this.routineGain.gain;
      param.cancelScheduledValues(onset);
      param.setTargetAtTime(.42,onset,.012);
      param.setTargetAtTime(1,onset+.34,.10);
    }
    // Announcement ducking belongs to the queue. Settlement cues leave music alone.
    if(key==='kill'||key==='tower'||key==='fx_tank_ult_land') this.duck(.65,.24);
    const variant=isEnemyVariant(key,team);
    const pitch=strummed?1:resolvePitch(key,team,this.jitterRandom());
    const combatInput=group
      ? (group==='cast'||group==='impact'?this.combatCompressor:this.routineGain)
      : null;
    const input=spatial?spatialInput(this.ctx,combatInput||this.sfxGain||this.master,spatial):combatInput;
    // Vary the filtered transient along with the oscillator on impact cues.
    const impactPitch=jitterFor(key)>=.03?pitch:1;
    const noise=(duration,level,cutoff,delay=0,type='lowpass')=>
      this._noise(duration,level*gain,cutoff*impactPitch,delaySec+delay,'sfx',type,input);
    const tone=(f,d,t,v,delay=0,end=null)=>{
      const level=variantLevel(key,team,f,t,v)*gain;
      if(level>0) this._tone(f*pitch,d,t,level,delaySec+delay,end?end*pitch:null,'sfx',input);
      if(variant&&t==='triangle') this._tone(f*pitch/2,d,'sine',v*.35*gain,delaySec+delay,end?end*pitch/2:null,'sfx',input);
    };
    const pluck=(f,d,v,delay=0,end=null)=>{
      tone(f,d,'triangle',v,delay,end);
      tone(f*2,d*.45,'sine',v*.32,delay,end?end*2:null);
    };
    switch(key) {
      case 'ui': tone(640,.085,'sine',.12,0,830); break;
      case 'coin': tone(1568,.07,'sine',.10); tone(2093,.12,'sine',.10,.05); break;
      case 'coin_big': tone(1318,.10,'sine',.12); tone(1760,.12,'sine',.12,.06); tone(2637,.15,'sine',.12,.12); break;
      case 'start':
        [196,293.66,392,587.33].forEach((n,i)=>tone(n,.8,'triangle',.13,i*.13));
        tone(98,1.1,'sine',.22); noise(.28,.09,500); break;
      case 'heartbeat':
        tone(96,.16,'sine',.25,0,44); tone(78,.19,'sine',.18,.17,38);
        noise(.075,.057,420,0,'bandpass'); noise(.065,.041,360,.17,'bandpass'); break;
      case 'execute':
        noise(.04,.07,3600,0,'highpass'); tone(220,.13,'triangle',.16,0,110);
        tone(1480,.11,'sine',.10,.055,2190); break;
      case 'atk_panyue_swing':
        noise(.16,.095,950); tone(165,.15,'triangle',.11,0,66); break;
      case 'atk_panyue_hit':
        tone(128,.24,'sine',.23,0,42); noise(.09,.1,1300); break;
      case 'atk_chijin_swing':
        noise(.15,.09,1800,0,'bandpass'); tone(390,.13,'triangle',.09,0,112); break;
      case 'atk_chijin_hit':
        tone(205,.16,'triangle',.16,0,68); noise(.075,.11,2400); break;
      case 'atk_yeque_swing':
        noise(.065,.08,4400,0,'highpass'); tone(1800,.06,'sine',.05,0,720); break;
      case 'atk_yeque_hit':
        tone(2450,.08,'sine',.08,0,1050); noise(.06,.09,3300,0,'bandpass'); break;
      case 'atk_xingli_charge': tone(440,.05,'sine',.075,0,880); break;
      case 'atk_xingli_fire': pluck(strumNote(strumIndex??0),.24,.14); break;
      case 'atk_xingli_hit':
        pluck(1174.66,.18,.095); tone(1760,.14,'sine',.065,.02,2349); break;
      case 'atk_fengling_charge': noise(.055,.065,1250,0,'bandpass'); break;
      case 'atk_fengling_fire':
        tone(780,.09,'triangle',.11,0,230); noise(.085,.07,3400,0,'highpass'); break;
      case 'atk_fengling_hit':
        tone(310,.085,'triangle',.13,0,102); noise(.045,.095,2800); break;
      case 'attack':
        if(strummed) { pluck(strumNote(strumIndex),.24,.14); break; }
        tone(230,.07,'triangle',.13,0,90); noise(.065,.045,2200); break;
      case 'hit': tone(108,.085,'triangle',.14,0,62); noise(.08,.07,1500); break;
      // Three-tier generic hit synthesis (ref: orig-ref/index.html fx_hit_* @40986..41827)
      case 'hit_physical':
        tone(220,.055,'triangle',.14,0,115); tone(1320,.045,'sine',.055,0,880);
        noise(.045,.065,3400,0,'highpass'); break;
      case 'hit_magic':
        tone(880,.11,'sine',.1,0,1320); tone(1318.5,.12,'triangle',.065,.015,1760);
        noise(.085,.055,3000,0,'bandpass'); break;
      case 'hit_crit':
        tone(200,.2,'triangle',.2,0,60); tone(1200,.1,'sine',.1,.005,3100);
        tone(1800,.22,'triangle',.09,0,920);
        noise(.08,.11,2000,0,'bandpass');
        noise(.1,.06,5200,.005,'bandpass'); break;
      case 'cast':
        tone(350,.25,'sine',.14,0,980); tone(700,.28,'triangle',.055,.04,420); noise(.12,.035,3400); break;
      // Fan Kuai (tank / panyue) skill & impact synthesis (ref: orig-ref/index.html @56998, @59831)
      case 'cast_tank_s1':
        [0,.095,.185].forEach((d,i)=>tone(120-i*8,.11,'sine',.18-i*.03,d,50));
        tone(294,.26,'triangle',.13,.01,196); tone(440,.2,'triangle',.08,.09,294);
        noise(.26,.09,900,0,'lowpass'); break;
      case 'fx_tank_s1_impact':
        tone(108,.42,'sine',.24,0,34); tone(250,.2,'triangle',.16,0,85);
        tone(294,.52,'triangle',.12,.01,220); tone(1150,.11,'sine',.06,.03,720);
        noise(.28,.14,1800,0,'lowpass');
        noise(.04,.07,2600,0,'highpass'); break;
      case 'cast_tank_s2':
        tone(128,.24,'sine',.2,0,55); tone(262,.45,'triangle',.13,0,196);
        tone(196,.36,'triangle',.1,.1,147); tone(440,.42,'sine',.085,.1,660);
        noise(.14,.08,850,0,'lowpass'); break;
      case 'fx_tank_shield_break':
        tone(920,.16,'triangle',.14,0,280); tone(620,.22,'sine',.12,.03,180);
        tone(1480,.12,'sine',.08,0,640); noise(.14,.09,3200,0,'highpass'); break;
      case 'cast_tank_ult':
        [0,.09,.18].forEach((d,i)=>tone(98+i*14,.22,'sine',.17+i*.03,d,52));
        tone(196,.35,'triangle',.12,.14,294);
        noise(.38,.09,1200,.02,'bandpass'); break;
      case 'fx_tank_ult_land':
        tone(76,.85,'sine',.28,0,26); tone(150,.42,'triangle',.18,0,48);
        tone(56,.72,'sine',.18,.07,30); tone(220,.58,'triangle',.11,.02,147);
        noise(.52,.17,1400,0,'lowpass');
        noise(.18,.08,2800,.02,'bandpass'); break;
      // Wang Zhaojun (mage / xingli) skill & impact synthesis (ref: orig-ref/index.html @57702, @63824)
      case 'cast_mage_s1':
        pluck(587.33,.24,.14,0); pluck(880,.3,.15,.045);
        tone(150,.11,'sine',.09,0,70);
        noise(.18,.065,2800,.01,'bandpass'); break;
      case 'fx_mage_passive_burst':
        [587.33,880,1174.66,1760].forEach((n,i)=>pluck(n,.46,.12-i*.015,i*.02));
        tone(146.83,.28,'sine',.14,0,73.42);
        noise(.14,.055,3400,.01,'bandpass'); break;
      case 'cast_mage_s2':
        pluck(440,.52,.13,0,587.33); pluck(659.25,.38,.09,.14,523.25);
        noise(.24,.05,2200,.04,'bandpass'); break;
      case 'fx_mage_s2_burst':
        noise(.11,.085,2600,0,'bandpass');
        [440,523.25,659.25,880].forEach((n,i)=>pluck(n,.48,.13,0.09+i*.02));
        tone(124,.4,'sine',.18,.09,42);
        noise(.24,.09,1600,.09,'lowpass'); break;
      case 'cast_mage_ult':
        [523.25,587.33,783.99,1046.5].forEach((n,i)=>pluck(n,i===3?.68:.28,.12+i*.015,i*.07));
        tone(1318.5,.45,'sine',.07,.24,1567.98);
        noise(.42,.045,5600,.18,'highpass'); break;
      case 'fx_mage_ult_meteor':
        pluck(880,.32,.11,0,587.33); tone(150,.28,'sine',.14,.09,48);
        noise(.18,.065,2400,.09,'bandpass');
        noise(.22,.035,4500,.11,'highpass'); break;
      // Li Guang (marksman / fengling) skill & impact synthesis (ref: orig-ref/index.html @42596, @42766, @58108..58305, @65171..66067)
      case 'cast_marksman_s1':
        tone(123,.26,'sine',.17,0,58); tone(98,.24,'triangle',.12,0,147);
        tone(2200,.22,'sine',.05,.02,1150);
        noise(.26,.11,2400,.01,'bandpass');
        noise(.18,.075,3800,.02,'highpass'); break;
      case 'fx_marksman_s1_hit':
        tone(230,.12,'sine',.2,0,92); tone(430,.14,'triangle',.14,0,280);
        tone(172,.22,'triangle',.12,.01,110);
        noise(.18,.13,1800,0,'highpass');
        noise(.22,.11,950,.01,'lowpass'); break;
      case 'cast_marksman_s2':
        pluck(392,.14,.11,0,523.25); tone(587.33,.18,'triangle',.09,.04,440);
        noise(.22,.095,1800,0,'bandpass'); break;
      case 'fx_marksman_s2_land':
        tone(110,.09,'sine',.16,0,58); noise(.08,.09,520,0,'lowpass');
        tone(1900,.045,'sine',.12,.08,1300); tone(520,.07,'triangle',.1,.085,420);
        noise(.03,.08,3200,.08,'bandpass'); break;
      case 'cast_marksman_ult':
        [0,.075,.15].forEach((d,i)=>pluck(165+i*22,.24,.14,d,240+i*28));
        [0,.05,.1,.15].forEach((d,i)=>tone(1200+i*260,.26,'sine',.045,d+.02,2400+i*320));
        noise(.38,.1,2600,.04,'bandpass'); break;
      case 'fx_marksman_ult_tick':
        [0,.06,.12,.18,.24].forEach((d,i)=>{
          tone(160+(i%3)*24,.075,'sine',.11,d,72);
          noise(.055,.065,2800+(i%2)*900,d,'bandpass');
        });
        noise(.22,.08,650,.02,'bandpass'); break;
      // Jing Ke (assassin / yeque) skill & impact synthesis (ref: orig-ref/index.html @43354, @43489, @58430..58787, @66342..67262)
      case 'cast_assassin_s1':
        tone(98,.18,'sine',.18,0,52); tone(73.4,.26,'triangle',.12,0,55);
        tone(2900,.16,'sine',.06,.03,1850);
        noise(.18,.12,2600,0,'bandpass');
        noise(.24,.07,1400,.06,'bandpass'); break;
      case 'cast_assassin_s2':
        [0,.035,.07].forEach((d,i)=>{
          tone(3200+i*260,.09,'sine',.055,d,2100+i*180);
          noise(.05,.095,3200+i*450,d,'bandpass');
        });
        noise(.11,.075,620,0,'lowpass'); break;
      case 'fx_assassin_s2_hit':
        tone(3300,.16,'sine',.085,0,2200); tone(250,.09,'triangle',.16,0,95);
        noise(.04,.11,4500,0,'highpass');
        noise(.1,.07,720,.01,'bandpass'); break;
      case 'cast_assassin_ult':
        tone(62,.28,'sine',.18,.02,40); tone(92,.26,'triangle',.12,0,45);
        noise(.32,.11,2200,.02,'bandpass');
        noise(.26,.06,5500,.04,'highpass'); break;
      case 'fx_assassin_ult_strike':
        tone(84,.34,'sine',.24,0,32); tone(2600,.2,'sine',.09,.02,1650);
        tone(3900,.16,'triangle',.06,.025,2400);
        noise(.06,.14,3400,.01,'highpass');
        noise(.14,.11,5200,.02,'bandpass');
        noise(.22,.09,1400,.03,'lowpass'); break;
      // Cheng Yaojin (fighter / chijin) skill & whirlwind synthesis (ref: orig-ref/index.html @57441..57584, @62292..63170, @69383)
      case 'cast_fighter_s1':
        tone(110,.22,'sine',.2,0,55); tone(520,.26,'triangle',.09,.07,380);
        noise(.32,.13,1200,0,'bandpass');
        noise(.26,.09,2200,.02,'bandpass');
        [.09,.14,.2,.25].forEach(d=>noise(.025,.06,4200,d,'highpass')); break;
      case 'cast_fighter_s2':
        [0,.09,.18].forEach((d,i)=>tone(132-i*8,.09,'sine',.17,d,54));
        tone(340,.22,'triangle',.08,.03,240);
        noise(.3,.12,1800,0,'lowpass');
        noise(.24,.095,2900,.04,'bandpass'); break;
      case 'cast_fighter_ult':
        [0,.075,.15].forEach((d,i)=>tone(96+i*18,.18,'sine',.18,d,54));
        tone(294,.45,'triangle',.13,0,220); tone(440,.38,'triangle',.1,.07,330);
        tone(62,.42,'sine',.17,.14,115);
        noise(.55,.14,950,0,'bandpass');
        noise(.48,.11,340,.14,'bandpass'); break;
      case 'fx_fighter_ult_tick':
        tone(88,.18,'sine',.15,.02,64); tone(1620,.09,'sine',.045,.02,1280);
        noise(.24,.11,1150,0,'bandpass');
        noise(.03,.065,4200,.05,'highpass'); break;
      case 'kill':
        tone(98,.14,'sine',.16,0,57); noise(.037,.065,3100,0,'highpass');
        [392,493.88,587.33].forEach((n,i)=>tone(n,.10,'triangle',.10,.035+i*.043));
        tone(1174.66,.095,'sine',.035,.121); break;
      case 'death': tone(220,.65,'triangle',.15,0,55); tone(164.81,.65,'sine',.12,.08,41.2); noise(.2,.08,900); break;
      case 'tower':
        tone(82,.34,'sine',.23,0,35); noise(.072,.12,1250);
        tone(147,.19,'triangle',.095,.045,62);
        noise(.13,.085,2450,.044,'bandpass'); noise(.25,.065,570,.135); break;
      case 'recall': [261.63,392,523.25].forEach((n,i)=>tone(n,.7,'sine',.08,i*.13)); break;
      case 'purchase':
        noise(.027,.055,4500,0,'highpass');
        pluck(784,.105,.12); pluck(1174.66,.16,.10,.065); break;
      case 'level_up':
        tone(261.63,.28,'sine',.11);
        [523.25,659.25,783.99,1046.5].forEach((n,i)=>pluck(n,i===3?.36:.15,.12,.04+i*.07));
        tone(1318.5,.28,'sine',.055,.25,1567.98); break;
      case 'victory':
        [261.63,329.63,392,523.25,659.25,783.99,1046.5].forEach((n,i)=>tone(n,1.1,'triangle',.14,i*.17));
        [130.81,196,261.63].forEach((n,i)=>tone(n,1.8,'sine',.15,.5+i*.13)); break;
      case 'defeat':
        [392,349.23,311.13,261.63,196].forEach((n,i)=>tone(n,.9,'triangle',.12,i*.2)); tone(65.41,1.6,'sine',.2,.2); break;
      case 'ann_first_blood':
        tone(440,.14,'triangle',.16,0,659.25); tone(880,.36,'triangle',.15,.08);
        tone(1318.5,.32,'sine',.09,.22); tone(146.83,.34,'sine',.2); noise(.065,.06,2800); break;
      case 'ann_double_kill':
        tone(130.81,.16,'sine',.12,0,98); noise(.055,.05,2200,0,'bandpass');
        tone(523.25,.16,'triangle',.14,.045); tone(659.25,.38,'triangle',.16,.16);
        tone(1046.5,.3,'sine',.08,.24); break;
      case 'ann_triple_kill':
        tone(130.81,.22,'sine',.14,0,98);
        [523.25,659.25,783.99].forEach((n,i)=>tone(n,i===2?.46:.17,'triangle',.15,i*.105));
        tone(1567.98,.34,'sine',.07,.22); noise(.11,.05,3200,.2); break;
      case 'ann_quadra_kill':
        tone(130.81,.25,'sine',.15,0,98);
        [440,554.37,659.25,880].forEach((n,i)=>tone(n,i===3?.62:.18,'triangle',.15,i*.1));
        tone(146.83,.58,'sine',.21,.28); tone(1318.5,.45,'sine',.08,.31); noise(.16,.065,2800,.29); break;
      case 'ann_penta_kill':
        tone(110,.32,'sine',.17,0,82.41);
        [440,554.37,659.25,880,1108.73].forEach((n,i)=>tone(n,i===4?.95:.2,'triangle',.16,i*.1));
        [220,329.63,440,659.25].forEach((n,i)=>tone(n,1.15,'sine',.11,.4+i*.03));
        tone(1760,.65,'sine',.075,.46); tone(110,.9,'sine',.23,.4); noise(.26,.08,3400,.4); break;
      case 'ann_killing_spree':
        tone(146.83,.18,'sine',.11,0,110); noise(.055,.04,2300,0,'bandpass');
        [587.33,587.33,739.99].forEach((n,i)=>tone(n,i===2?.4:.13,'triangle',.13,i*.11));
        tone(293.66,.35,'sine',.14,.22); break;
      case 'ann_unstoppable':
        tone(110,.22,'sine',.13,0,82.41); noise(.07,.045,2300,0,'bandpass');
        [587.33,659.25,739.99,880].forEach((n,i)=>tone(n,i===3?.55:.15,'triangle',.145,i*.095));
        tone(220,.5,'sine',.18,.28); tone(1318.5,.35,'sine',.07,.3); break;
      case 'ann_legendary':
        tone(110,.28,'sine',.15,0,82.41);
        [523.25,659.25,783.99,987.77,1046.5].forEach((n,i)=>tone(n,i===4?.85:.18,'triangle',.15,i*.095));
        [1567.98,2093].forEach((n,i)=>tone(n,.52,'sine',.07,.38+i*.07));
        tone(130.81,.85,'sine',.21,.36); noise(.2,.06,3000,.36); break;
      case 'ann_shutdown':
        tone(783.99,.18,'triangle',.15,0,659.25); tone(523.25,.45,'triangle',.15,.12,392);
        tone(130.81,.42,'sine',.2,.12,98); noise(.14,.09,1800,.06); break;
      case 'ann_ace':
        [146.83,146.83,220].forEach((n,i)=>tone(n,i===2?1.25:.26,'triangle',.15,i*.22));
        [110,164.81,220,329.63].forEach((n,i)=>tone(n,1.45,'sine',.13,.42+i*.04));
        tone(73.42,1.5,'sine',.25,0,65.41); noise(.45,.12,620,.38); break;
      case 'ann_tower_destroyed':
        tone(92,.33,'sine',.135,0,55); noise(.085,.05,850,0,'bandpass');
        tone(246.94,.24,'triangle',.13,.11); tone(369.99,.62,'triangle',.14,.32);
        tone(493.88,.48,'sine',.075,.39); noise(.30,.04,480,.24); break;
      case 'ann_match_start':
        [293.66,440,587.33,880].forEach((n,i)=>tone(n,i===3?.85:.24,'triangle',.14,i*.13));
        tone(146.83,.95,'sine',.2,0); tone(1174.66,.55,'sine',.07,.4); noise(.18,.06,2400,.38); break;
      case 'ann_minions_spawn':
        [392,392,523.25].forEach((n,i)=>tone(n,i===2?.44:.12,'triangle',.125,i*.11));
        tone(196,.42,'sine',.14,.22); break;
      case 'ann_super_minions':
        [220,261.63,329.63].forEach((n,i)=>tone(n,i===2?.62:.19,'triangle',.14,i*.14));
        tone(110,.7,'sine',.22,0,98); noise(.16,.07,1100,.26); break;
      case 'epic_roar':
        tone(76,.7,'triangle',.16,0,48); noise(.52,.11,860,0,'bandpass'); break;
      case 'epic_fall':
        tone(68,.62,'sine',.23,0,33); noise(.4,.14,560); break;
      case 'core_destroyed':
        tone(104,.66,'triangle',.2,0,37); noise(.54,.14,1050);
        noise(.34,.09,2200,.085,'bandpass'); break;
      case 'ann_epic_spawn':
        tone(98,1.15,'sine',.24,0,130.81); tone(233.08,.75,'triangle',.12,.16,293.66);
        tone(349.23,.85,'sine',.11,.36,392); noise(.42,.085,900,.08); break;
      case 'ann_epic_slain':
        [329.63,440,554.37,659.25].forEach((n,i)=>tone(n,i===3?.78:.17,'triangle',.15,i*.09));
        tone(164.81,.85,'sine',.22,.24); tone(1318.5,.5,'sine',.08,.3); noise(.22,.075,2600,.26); break;
      case 'ann_victory':
        tone(110,.38,'sine',.24,0,82.41);
        [329.63,493.88,659.25,987.77].forEach((n,i)=>tone(n,.46,'triangle',.15,i*.035));
        tone(1318.51,.42,'sine',.1,.12); noise(.18,.09,3800,0); break;
      case 'ann_defeat':
        tone(98,.52,'sine',.26,0,49);
        tone(220,.38,'triangle',.15,0,185);
        tone(164.81,.55,'triangle',.14,.14,130.81);
        noise(.32,.11,760,0); break;
      default: tone(480,.1,'sine',.09); break;
    }
  }
  _stepMusic(step,stepTime,s,now) {
    let fade=1;
    if(this.trackFadeDur>0) {
      const elapsed=stepTime-this.trackFadeStart;
      if(elapsed>=this.trackFadeDur) this.trackFadeDur=0;
      else fade=Math.max(.15,Math.min(1,elapsed/this.trackFadeDur));
    }
    const delay=Math.max(0,stepTime-now);
    const result=TRACK_CONFIG[this.track].score?.[step];
    if(result) {
      const [duration,bass,...chord]=result;
      this._tone(midiToFreq(bass),duration,'sine',.16*fade,delay,null,'music');
      chord.forEach(n=>this._tone(midiToFreq(n),duration,'triangle',.075*fade,delay,null,'music'));
      return;
    }
    const isBattle=this.track==='battle';
    if(!isBattle) {
      const cycle=Math.floor(step/128), pos=step%128, bar=pos>>3, r=pos&7;
      const chord=CHORD_PROGRESSION[bar], isLast=bar===15;
      this.musicBar=bar;
      if(r===0) {
        const padDur=(isLast?s*4:s*8)*.95;
        chord.pad.forEach((n,i)=>this._tone(midiToFreq(n),padDur,'triangle',.052*fade,delay+i*.015,null,'music'));
        this._tone(midiToFreq(chord.bass),s*7,'triangle',.16*fade,delay,null,'music');
      }
      if(isLast&&r===4) {
        TURNAROUND_PAD.forEach((n,i)=>this._tone(midiToFreq(n),s*4*.95,'triangle',.052*fade,delay+i*.015,null,'music'));
      }
      if(r===4&&bar%2===1&&!isLast) {
        this._tone(midiToFreq(chord.bass+7),s*3,'triangle',.08*fade,delay,null,'music');
      }
      if(!(cycle%4===2&&bar<4)) {
        for(const note of MELODY_BY_STEP[pos]) {
          const dur=note[2]*s;
          if(cycle%2===0) this._tone(midiToFreq(note[1]),Math.max(.85,dur*1.25),'triangle',note[3]*.08*fade,delay,null,'music');
          else this._tone(midiToFreq(note[1]-12),dur*.95,'sine',note[3]*.095*fade,delay,null,'music');
        }
      }
      if(cycle>0||bar>=4) {
        const pat=ARP_PATTERNS[(cycle+(bar>>2))%ARP_PATTERNS.length];
        const arpMidi=chord.pad[pat[r]]+12;
        const vel=r%2===0?.55:.38;
        this._tone(midiToFreq(arpMidi),.42,'triangle',vel*.11*fade,delay,null,'music');
      }
      if(this._rand()<.17) {
        const base=chord.pad[Math.floor(this._rand()*chord.pad.length)];
        const starMidi=base+24+(this._rand()<.3?12:0);
        const offset=this._rand()*s*.55;
        const vel=.024+this._rand()*.02;
        this._tone(midiToFreq(starMidi),.9,'sine',vel*fade,delay+offset,null,'music');
      }
      return;
    }
    // Battle track: 108 BPM sixteenth-note grid (16 steps/bar, 256 steps/cycle)
    const cycle=Math.floor(step/256), pos=step%256, bar=pos>>4, r=pos&15;
    const chord=CHORD_PROGRESSION[bar], isLast=bar===15, s8=s*2;
    this.musicBar=bar;
    if(r===0) {
      const padDur=(isLast?s*8:s*16)*.92;
      chord.pad.forEach((n,i)=>this._tone(midiToFreq(n),padDur,'triangle',.048*fade,delay+i*.01,null,'music',this.explorationGain));
      this._tone(midiToFreq(chord.bass),s*14,'triangle',.17*fade,delay,null,'music',this.explorationGain);
    }
    if(isLast&&r===8) {
      TURNAROUND_PAD.forEach((n,i)=>this._tone(midiToFreq(n),s*8*.92,'triangle',.048*fade,delay+i*.01,null,'music',this.explorationGain));
    }
    if(r===8&&bar%2===1&&!isLast) {
      this._tone(midiToFreq(chord.bass+7),s*6,'triangle',.085*fade,delay,null,'music',this.explorationGain);
    }
    if((r&1)===0) {
      const pos8=pos>>1, r8=r>>1;
      if(!(cycle%4===2&&bar<4)) {
        for(const note of MELODY_BY_STEP[pos8]) {
          const dur=note[2]*s8;
          if(cycle%2===0) this._tone(midiToFreq(note[1]),Math.max(.55,dur*1.15),'triangle',note[3]*.075*fade,delay,null,'music',this.explorationGain);
          else this._tone(midiToFreq(note[1]-12),dur*.92,'sine',note[3]*.09*fade,delay,null,'music',this.explorationGain);
        }
      }
      if(cycle>0||bar>=4) {
        const pat=ARP_PATTERNS[(cycle+(bar>>2))%ARP_PATTERNS.length];
        const arpMidi=chord.pad[pat[r8]]+12;
        const vel=r8%2===0?.55:.38;
        this._tone(midiToFreq(arpMidi),.28,'triangle',vel*.105*fade,delay,null,'music',this.explorationGain);
      }
    }
    // Battle percussion: kick on every beat, snare on beats 2 & 4, eighth-biased highpass hi-hat
    if(r%4===0) {
      this._tone(150,.18,'sine',.22*fade,delay,50,'music',this.battleLayerGain);
    }
    if(r===4||r===12) {
      this._noise(.12,.11*fade,1600,delay,'music','bandpass',this.battleLayerGain);
      this._tone(195,.075,'triangle',.075*fade,delay,125,'music',this.battleLayerGain);
    }
    if(r%4===2) {
      this._noise(.045,.052*fade,7000,delay,'music','highpass',this.battleLayerGain);
    } else if(r%4===0) {
      this._noise(.032,.034*fade,7000,delay,'music','highpass',this.battleLayerGain);
    } else if(r===7||r===15) {
      this._noise(.03,.022*fade,7500,delay,'music','highpass',this.battleLayerGain);
    }
  }
  /** Called from the render loop. Uses AudioContext time; no timers are needed. */
  update() {
    if(!this.musicEnabled||!this.ctx||this.ctx.state!=='running'||this.muted||this.masterVolume<=0||this.musicVolume<=0) return;
    const now=this.ctx.currentTime;
    const s=this.stepDur();
    const score=TRACK_CONFIG[this.track].score;
    if(this.nextMusic<=0||this.nextMusic<now-.5) this.nextMusic=now;
    let guard=0;
    while(this.nextMusic<now+LOOKAHEAD_SEC&&guard++<8&&(!score||this.musicStep<score.length)) {
      this._stepMusic(this.musicStep,this.nextMusic,s,now);
      this.nextMusic+=s;
      this.musicStep++;
    }
  }
  /** Stops scheduled effects without closing the reusable audio context. */
  stop() {
    this.voice?.stop();
    this.syncAreaSounds(null);
    this._resetCombatMix();
    this.executeTargets.clear();
    this.beatPlayer=null;
    for(const source of this.active) { try { source.stop(); } catch {} }
    this.active.clear(); this.musicActive.clear(); this.nextMusic=0; this.musicStep=0; this.musicBar=0; this.last.clear();
    this._resetBattleMusic();
  }
}
