/** Small, original Web Audio score and game effects. Audio starts only after unlock(). */
import { HEROES, MAP } from './sim.js';

const clampVolume = (value, fallback) => typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : fallback;

/** MIDI note number to frequency in Hz (ref: orig-ref/game-only.js It @8163). */
export const midiToFreq = n => 440 * Math.pow(2, (n - 69) / 12);

/** Title-track 16-bar chord progression (ref: orig-ref/game-only.js aT @95806). */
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

// GAP-432: independent original battle arrangement; 16 bars on the existing 256-step grid.
// Unlike the title theme, the battle cue uses an E-minor progression, sustained
// phrases and off-beat melodic entries. hold=0 continues the preceding pad.
const BATTLE_HARMONY = [
  { bass:40, pad:[52,55,59,66], hold:2 },
  { bass:40, pad:[52,55,59,66], hold:0 },
  { bass:36, pad:[48,55,59,64], hold:1 },
  { bass:38, pad:[50,57,62,67], hold:1 },
  { bass:43, pad:[55,59,62,69], hold:2 },
  { bass:43, pad:[55,59,62,69], hold:0 },
  { bass:45, pad:[57,60,64,71], hold:1 },
  { bass:47, pad:[59,62,66,69], hold:1 },
  { bass:40, pad:[52,55,59,64], hold:1 },
  { bass:38, pad:[50,54,57,64], hold:1 },
  { bass:36, pad:[48,55,60,64], hold:2 },
  { bass:36, pad:[48,55,60,64], hold:0 },
  { bass:45, pad:[45,52,60,67], hold:1 },
  { bass:43, pad:[43,50,59,62], hold:1 },
  { bass:47, pad:[47,54,62,66], hold:1 },
  { bass:47, pad:[47,54,63,69], hold:1 }
];
// Per-bar [sixteenth-step offset, MIDI, length in sixteenths, velocity] phrases.
// The material is deliberately separate from the title and reference melodies.
const BATTLE_PHRASES = [
  [[1,71,5,.76],[7,67,3,.68],[11,66,4,.71]],
  [[0,64,7,.74],[9,66,3,.58],[13,71,3,.77]],
  [[1,72,5,.78],[8,76,4,.83],[13,71,3,.62]],
  [[3,69,3,.69],[7,74,5,.80],[14,66,2,.66]],
  [[0,67,6,.74],[7,71,5,.80],[13,74,3,.76]],
  [[2,78,5,.85],[9,76,3,.72],[13,74,3,.69]],
  [[1,72,4,.72],[6,76,4,.79],[11,79,4,.85]],
  [[0,78,6,.8],[8,74,3,.7],[12,71,4,.77]],
  [[0,76,5,.86],[6,79,3,.78],[10,83,5,.9]],
  [[1,81,5,.82],[7,78,3,.74],[11,74,4,.73]],
  [[2,76,3,.72],[6,72,5,.8],[12,67,4,.75]],
  [[0,71,7,.78],[9,72,3,.68],[13,76,3,.82]],
  [[1,81,4,.84],[6,79,3,.78],[10,76,5,.77]],
  [[0,74,5,.76],[6,71,4,.72],[12,79,4,.82]],
  [[2,78,5,.82],[8,74,3,.72],[12,71,4,.78]],
  [[1,75,4,.80],[6,78,4,.85],[11,81,3,.86],[14,75,2,.67]]
];
const BATTLE_MELODY_BY_STEP = (() => {
  const buckets=Array.from({length:256},()=>[]);
  BATTLE_PHRASES.forEach((phrase,bar)=>{
    for(const [offset,midi,length,velocity] of phrase) {
      const step=bar*16+offset;
      buckets[step].push([step,midi,length,velocity]);
    }
  });
  return buckets;
})();
const BATTLE_ARP_PATTERN=[0,2,1,3,1,2,3,0];

// GAP-433: conventional per-instrument sends and stereo placement, independent
// of the score. Combat send targets are the technical mix spec in the brief
// (orig-ref/index.html fm/chan @~98950, gT channels @~104900).
const BATTLE_CHANNELS = {
  ePad:    {layer:'exploration',gain:1,rev:.26,dly:.08,pan:-.12},
  eBass:   {layer:'exploration',gain:1,rev:.08},
  eMelody: {layer:'exploration',gain:1,rev:.3,dly:.24,pan:.15},
  eArp:    {layer:'exploration',gain:1,rev:.15,dly:.18,pan:-.25},
  cBass:   {layer:'battle',gain:.35},
  cDrum:   {layer:'battle',gain:.4,rev:.16},
  cSnare:  {layer:'battle',gain:.7,rev:.22,pan:-.1},
  cHat:    {layer:'battle',gain:1.8,rev:.08,pan:.25},
  cStr:    {layer:'battle',gain:1.28,rev:.25,pan:-.2},
  cBrass:  {layer:'battle',gain:.4,rev:.35,dly:.12},
  cLow:    {layer:'battle',gain:.37,rev:.3}
};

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
// GAP-131: orig-ref/index.html unlock @117484 starts a 60ms independent pump.
const MUSIC_PUMP_MS = 60;
const MUSIC_LATE_SKIP_SEC = .1;
const COMBAT_MUSIC_HOLD_SEC = 2;
const COMBAT_MUSIC_RISE_PER_SEC = 1.5;
const COMBAT_MUSIC_FALL_PER_SEC = .4;
// GAP-130 (ref: orig-ref/index.html @131000): toneDead -> setMusicTone(700), respawn -> 20000Hz.
export const DEATH_MUSIC_CUTOFF_HZ = 700;
export const NORMAL_MUSIC_CUTOFF_HZ = 20000;
// GAP-132 (ref: orig-ref/index.html Ny @93457): 2.4s Convolver reverb impulse & per-cue sends.
export const REVERB_DURATION_SEC = 2.4;
export function makeReverbImpulse(ctx, duration = REVERB_DURATION_SEC, decay = 2.6) {
  const sr = Number.isFinite(ctx?.sampleRate) && ctx.sampleRate > 0 ? ctx.sampleRate : 44100;
  const length = Math.max(1, Math.floor(sr * (Number.isFinite(duration) && duration > 0 ? duration : REVERB_DURATION_SEC)));
  const buffer = ctx.createBuffer(2, length, sr);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let seed = ch === 0 ? 13379 : 42891;
    for (let i = 0; i < length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const env = Math.pow(1 - i / length, decay);
      data[i] = ((seed / 4294967296) * 2 - 1) * env;
    }
  }
  return buffer;
}
export const REVERB_SEND = Object.freeze({
  ui: 0, coin: 0, coin_big: 0, heartbeat: 0, player_hurt: 0, player_hurt_heavy: 0, fx_heal: 0,
  attack: .08, hit: .08, hit_physical: .08, hit_magic: .12, hit_crit: .18,
  purchase: .08, execute: .2, recall: .24, recall_channel: .28,
  kill: .26, death: .3, tower: .32, level_up: .28, start: .38,
  epic_roar: .4, epic_fall: .4, core_destroyed: .45, victory: .42, defeat: .42,
  fx_drake_breath_warn: .28, fx_drake_breath: .32,
  monster_swing: .1, monster_hit: .12, monster_spit: .14, monster_spit_hit: .14, monster_spawn: .2
});
export function reverbSendFor(key) {
  const k = resolveFxKey(key);
  if (typeof k !== 'string') return .12;
  if (Object.hasOwn(REVERB_SEND, k)) return REVERB_SEND[k];
  if (k.startsWith('ann_')) return .38;
  if (k.includes('_ult')) return .28;
  if (k.startsWith('fx_') || k.startsWith('cast_')) return .18;
  if (k.startsWith('atk_')) return .08;
  if (k.startsWith('monster_')) return .12;
  return .12;
}
// GAP-437 (ref: orig-ref/index.html Ny.setVolumes @97164, a1): uiBus & announcement loudness/gap/poly config.
export const ANNOUNCE_BUS_SPEC = Object.freeze({ bus: 'ui', loud: -15, gap: .4, poly: 1, prio: 3, rev: .26 });
export const SFX_REF_LOUD_DB = -12;
export const dbToGain = db => Math.pow(10, db / 20);
export function announceLoudGain(loudDb = ANNOUNCE_BUS_SPEC.loud, refDb = SFX_REF_LOUD_DB) {
  const db = Number.isFinite(loudDb) ? loudDb : ANNOUNCE_BUS_SPEC.loud;
  const ref = Number.isFinite(refDb) ? refDb : SFX_REF_LOUD_DB;
  return dbToGain(db - ref);
}
const UI_BUS_KEYS = new Set(['ui', 'coin', 'coin_big', 'purchase', 'level_up']);
export function busForKey(key) {
  const k = resolveFxKey(key);
  if (typeof k !== 'string') return 'sfx';
  if (k.startsWith('ann_')) return 'announce';
  if (UI_BUS_KEYS.has(k)) return 'ui';
  return 'sfx';
}
// GAP-491 (ref: orig-ref/index.html RS @13732, kit.reseed(Date.now()) @117745): 2.5s crossfaded RMS-normalized noise buffer.
export const NOISE_BUFFER_DURATION_SEC = 2.5;
export const NOISE_CROSSFADE_SEC = .02;
export const NOISE_TARGET_RMS = .35;
let _noiseSeedSalt = 0;
export function makeNoiseBuffer(ctx, color = 'white', seed = (Date.now() ^ (++_noiseSeedSalt * 2654435761)) >>> 0, duration = NOISE_BUFFER_DURATION_SEC, fadeSec = NOISE_CROSSFADE_SEC, targetRms = NOISE_TARGET_RMS) {
  const sr = Number.isFinite(ctx?.sampleRate) && ctx.sampleRate > 0 ? ctx.sampleRate : 44100;
  const dur = Number.isFinite(duration) && duration > 0 ? duration : NOISE_BUFFER_DURATION_SEC;
  const length = Math.max(1, Math.floor(sr * dur));
  const fade = Math.min(Math.max(0, Math.floor(sr * (Number.isFinite(fadeSec) ? fadeSec : NOISE_CROSSFADE_SEC))), Math.floor(length / 4));
  const buffer = ctx.createBuffer(1, length, sr);
  const out = buffer.getChannelData(0);
  const total = length + fade;
  const raw = new Float32Array(total);
  let s = (Number.isFinite(seed) ? (seed >>> 0) : 1) || 1;
  let lastOut = 0;
  for (let i = 0; i < total; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const white = (s / 4294967296) * 2 - 1;
    if (color === 'brown') {
      lastOut = (lastOut + .02 * white) / 1.02;
      raw[i] = lastOut;
    } else {
      raw[i] = white;
    }
  }
  for (let i = 0; i < length; i++) {
    if (i < fade && fade > 0) {
      const alpha = i / fade;
      out[i] = raw[i] * alpha + raw[length + i] * (1 - alpha);
    } else {
      out[i] = raw[i];
    }
  }
  let sumSq = 0;
  for (let i = 0; i < length; i++) sumSq += out[i] * out[i];
  const rms = Math.sqrt(sumSq / length);
  const goal = Number.isFinite(targetRms) && targetRms > 0 ? targetRms : NOISE_TARGET_RMS;
  if (rms > 1e-6) {
    const scale = goal / rms;
    for (let i = 0; i < length; i++) out[i] *= scale;
  }
  return buffer;
}
// GAP-539 (ref: orig-ref/index.html L1.env @16522): linear attack (.002s default) + optional hold + setTarget(d/5+.00674) + .008s linear zero tail.
export const ENV_DEFAULT_ATTACK_SEC = .002;
export const ENV_DECAY_FLOOR_SEC = .00674;
export const ENV_TAIL_SEC = .008;
export function applyEnvelope(param, t, level, decaySec, opts = null) {
  const attack = Math.max(0, Number.isFinite(opts?.attack) ? opts.attack : ENV_DEFAULT_ATTACK_SEC);
  const hold = Math.max(0, Number.isFinite(opts?.hold) ? opts.hold : 0);
  const decay = Math.max(.001, Number.isFinite(decaySec) ? decaySec : .1);
  const tail = Math.max(0, Number.isFinite(opts?.tail) ? opts.tail : ENV_TAIL_SEC);
  const peak = Math.max(.0002, level);
  const tAttackEnd = t + attack;
  const tDecayStart = tAttackEnd + hold;
  const tc = decay / 5 + ENV_DECAY_FLOOR_SEC;
  const tDecayEnd = tDecayStart + decay;
  const tTailEnd = tDecayEnd + tail;
  const hasLinear = typeof param?.linearRampToValueAtTime === 'function';
  const hasTarget = typeof param?.setTargetAtTime === 'function';
  if (hasLinear) {
    param.setValueAtTime(0, t);
    if (attack > 0) param.linearRampToValueAtTime(peak, tAttackEnd);
    else param.setValueAtTime(peak, tAttackEnd);
  } else {
    param.setValueAtTime(.0001, t);
    param.exponentialRampToValueAtTime?.(peak, tAttackEnd);
  }
  if (hold > 0) param.setValueAtTime(peak, tDecayStart);
  if (hasTarget) {
    param.setTargetAtTime(0, tDecayStart, tc);
    if (tail > 0) {
      const decayed = peak * Math.exp(-decay / tc);
      if (hasLinear) {
        param.setValueAtTime(decayed, tDecayEnd);
        param.linearRampToValueAtTime(0, tTailEnd);
      } else {
        param.setValueAtTime(0, tTailEnd);
      }
    }
  } else {
    param.exponentialRampToValueAtTime?.(.0001, tDecayEnd);
  }
  return tTailEnd;
}
// GAP-138/139 (ref: orig-ref/index.html Ny.play @93457): per-key poly limit (throttled) and ZS=28 global voice cap with prio stealing (capped/stolen).
export const MAX_VOICES = 28;
export const POLY_LIMITS = Object.freeze({
  ui: 3, coin: 4, coin_big: 2, purchase: 2, level_up: 2, heartbeat: 1,
  player_hurt: 1, player_hurt_heavy: 1, fx_heal: 1,
  recall: 1, recall_channel: 1, execute: 2, kill: 2, death: 1, tower: 2,
  start: 1, victory: 1, defeat: 1, epic_roar: 1, epic_fall: 1, core_destroyed: 1,
  attack: 4, hit: 4, hit_physical: 4, hit_magic: 4, hit_crit: 3, cast: 3,
  fx_mage_ult_meteor: 4, fx_marksman_ult_tick: 4, fx_fighter_ult_tick: 4,
  fx_drake_breath_warn: 1, fx_drake_breath: 2,
  monster_swing: 3, monster_hit: 3, monster_spit: 3, monster_spit_hit: 3, monster_spawn: 2
});
export function polyLimitFor(key) {
  const k = resolveFxKey(key);
  if (typeof k !== 'string') return 3;
  if (Object.hasOwn(POLY_LIMITS, k)) return POLY_LIMITS[k];
  if (k.startsWith('ann_')) return 2;
  if (k.startsWith('atk_')) return 4;
  if (k.startsWith('cast_')) return 4;
  if (k.startsWith('fx_')) return 3;
  if (k.startsWith('monster_')) return 3;
  return 3;
}
export function voicePriorityFor(key) {
  const k = resolveFxKey(key);
  if (typeof k !== 'string') return 40;
  if (k === 'victory' || k === 'defeat' || k === 'core_destroyed' || k === 'ann_victory' || k === 'ann_defeat' || k === 'ann_penta_kill' || k === 'ann_ace') return 100;
  if (k.startsWith('ann_')) return 90;
  if (k === 'epic_roar' || k === 'epic_fall' || k === 'fx_drake_breath' || k === 'fx_drake_breath_warn' || k === 'kill' || k === 'death' || k === 'tower' || k === 'start' || k === 'level_up' || k === 'execute') return 80;
  if (k.includes('_ult') || k === 'recall_channel' || k === 'player_hurt_heavy') return 70;
  if (k === 'player_hurt') return 60;
  // Local player skill confirmation beats routine attacks, not health cues or warnings.
  if (k === 'skill_hit') return 50;
  if (k.startsWith('fx_') || k.startsWith('cast_') || k === 'cast' || k === 'hit_crit' || k === 'recall' || k === 'purchase' || k === 'heartbeat') return 60;
  if (k.startsWith('atk_') || k.startsWith('monster_') || k === 'attack') return 45;
  if (k === 'hit' || k === 'hit_physical' || k === 'hit_magic') return 35;
  if (k === 'ui' || k === 'coin' || k === 'coin_big') return 25;
  return 40;
}
// GAP-142 (ref: orig-ref/index.html IS @20827): expanded synthesis primitives.
export const SYNTH_PRIMITIVES = Object.freeze(['tone', 'noise', 'ring', 'horn', 'bell', 'timp', 'cym', 'chord', 'fm']);
// GAP-147 (ref: orig-ref/index.html @116500/@131000, recall_channel @90673): channel fadeout duration.
export const RECALL_FADE_SEC = .12;
// GAP-151 (ref: orig-ref/index.html monster_swing @35019): 5 dedicated monster audio cues.
export const MONSTER_SOUNDS = Object.freeze({
  swing: 'monster_swing', hit: 'monster_hit', spit: 'monster_spit', spitHit: 'monster_spit_hit', spawn: 'monster_spawn'
});
// GAP-154 (ref: orig-ref/index.html fx_xingli_s1_cast @63824, fx_fengling_s1_cast @65171): hero skill phase keys & original codename aliases.
export const FX_ALIAS_MAP = Object.freeze({
  fx_panyue_s1_cast: 'cast_tank_s1', fx_panyue_s1_dash: 'fx_tank_s1_dash', fx_panyue_s1_impact: 'fx_tank_s1_impact',
  fx_panyue_s2_cast: 'cast_tank_s2', fx_panyue_s2_burst: 'fx_tank_s2_burst', fx_panyue_shield_break: 'fx_tank_shield_break',
  fx_panyue_ult_cast: 'cast_tank_ult', fx_panyue_ult_leap: 'fx_tank_ult_leap', fx_panyue_ult_land: 'fx_tank_ult_land',
  fx_chijin_s1_cast: 'cast_fighter_s1', fx_chijin_s1_slash: 'fx_fighter_s1_slash', fx_chijin_s1_hit: 'fx_fighter_s1_hit',
  fx_chijin_s2_cast: 'cast_fighter_s2', fx_chijin_s2_dash: 'fx_fighter_s2_dash', fx_chijin_s2_hit: 'fx_fighter_s2_hit',
  fx_chijin_ult_cast: 'cast_fighter_ult', fx_chijin_ult_tick: 'fx_fighter_ult_tick',
  fx_xingli_s1_cast: 'cast_mage_s1', fx_xingli_s1_wave: 'fx_mage_s1_wave', fx_xingli_s1_hit: 'fx_mage_s1_hit',
  fx_xingli_s2_cast: 'cast_mage_s2', fx_xingli_s2_well: 'fx_mage_s2_well', fx_xingli_s2_burst: 'fx_mage_s2_burst',
  fx_xingli_passive_burst: 'fx_mage_passive_burst', fx_xingli_ult_cast: 'cast_mage_ult', fx_xingli_ult_meteor: 'fx_mage_ult_meteor',
  fx_fengling_s1_cast: 'cast_marksman_s1', fx_fengling_s1_arrow: 'fx_marksman_s1_arrow', fx_fengling_s1_hit: 'fx_marksman_s1_hit',
  fx_fengling_s2_cast: 'cast_marksman_s2', fx_fengling_s2_roll: 'fx_marksman_s2_roll', fx_fengling_s2_land: 'fx_marksman_s2_land',
  fx_fengling_ult_cast: 'cast_marksman_ult', fx_fengling_ult_tick: 'fx_marksman_ult_tick',
  fx_yeque_s1_cast: 'cast_assassin_s1', fx_yeque_s1_dash: 'fx_assassin_s1_dash', fx_yeque_s1_hit: 'fx_assassin_s1_hit',
  fx_yeque_s2_cast: 'cast_assassin_s2', fx_yeque_s2_dagger: 'fx_assassin_s2_dagger', fx_yeque_s2_hit: 'fx_assassin_s2_hit',
  fx_yeque_ult_cast: 'cast_assassin_ult', fx_yeque_ult_vanish: 'fx_assassin_ult_vanish', fx_yeque_ult_strike: 'fx_assassin_ult_strike'
});
export function resolveFxKey(key) {
  if (typeof key !== 'string') return key;
  return Object.hasOwn(FX_ALIAS_MAP, key) ? FX_ALIAS_MAP[key] : key;
}
const ANN_VARIANT=new Set(['ann_first_blood','ann_double_kill','ann_triple_kill','ann_quadra_kill','ann_penta_kill','ann_killing_spree','ann_unstoppable','ann_legendary','ann_shutdown','ann_ace','ann_tower_destroyed','ann_epic_slain','ann_super_minions']);
export const ANN_VARIANT_KEYS=Object.freeze([...ANN_VARIANT]);
export function isEnemyVariant(key,team) { return team==='red'&&ANN_VARIANT.has(key); }
// GAP-276 (ref: orig-ref/index.html @129500/@117000, ann_first_blood @23819): explicit v=0/1 timbre variant index for IT whitelist announcements.
export function announceVariant(key,team) { return isEnemyVariant(key,team)?1:0; }
// U-05: conservative per-sound defaults, not exact original values.
export const JITTER_BY_KEY=Object.freeze({attack:.03,hit:.03,hit_physical:.03,hit_magic:.03,hit_crit:.03,cast:.02,kill:.01,death:.01,tower:.01,ui:0,coin:0,coin_big:0,purchase:0,level_up:0,execute:0,start:0,recall:0,victory:0,defeat:0});
const SKILL_IMPACTS=new Set([
  'fx_tank_s1_dash','fx_tank_s1_impact','fx_tank_s2_burst','fx_tank_shield_break','fx_tank_ult_leap','fx_tank_ult_land',
  'fx_mage_passive_burst','fx_mage_s1_wave','fx_mage_s1_hit','fx_mage_s2_well','fx_mage_s2_burst','fx_mage_ult_meteor',
  'fx_marksman_s1_arrow','fx_marksman_s1_hit','fx_marksman_s2_roll','fx_marksman_s2_land','fx_marksman_ult_tick',
  'fx_assassin_s1_dash','fx_assassin_s1_hit','fx_assassin_s2_dagger','fx_assassin_s2_hit','fx_assassin_ult_vanish','fx_assassin_ult_strike',
  'fx_fighter_s1_slash','fx_fighter_s1_hit','fx_fighter_s2_dash','fx_fighter_s2_hit','fx_fighter_ult_tick'
]);
export const HERO_SKILL_FX_KEYS = Object.freeze([...new Set([...SKILL_IMPACTS, ...Object.keys(FX_ALIAS_MAP)])]);
export function jitterFor(key) {
  if(typeof key!=='string') return .02;
  const k=resolveFxKey(key);
  if(k.startsWith('ann_')) return 0;
  if(Object.hasOwn(JITTER_BY_KEY,k)) return JITTER_BY_KEY[k];
  if(k.startsWith('atk_')&&k.endsWith('_hit')) return .04;
  if(k==='monster_hit'||k==='monster_spit_hit') return .04;
  if(k==='monster_swing'||k==='monster_spit') return .03;
  if(k==='monster_spawn') return .015;
  if(SKILL_IMPACTS.has(k)) return .035;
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
const OBJECTIVE_SOUND_FLOORS = new Map([['epic_roar',.3],['epic_fall',.3],['core_destroyed',.6],['fx_drake_breath_warn',.2],['fx_drake_breath',.2]]);
// GAP-490: orig-ref/index.html Ny.play @94893 does not synthesize unknown keys.
// These families enumerate every dispatch case below; aliases are resolved first.
const PLAYABLE_CUES = new Set([
  'ui','coin','coin_big','start','heartbeat','execute','attack','hit','skill_hit',
  'player_hurt','player_hurt_heavy','fx_heal',
  'hit_physical','hit_magic','hit_crit','cast','recall_channel','kill','death','tower',
  'recall','purchase','level_up','victory','defeat','epic_roar','epic_fall','core_destroyed',
  'fx_drake_breath_warn','fx_drake_breath',
  ...Object.values(BASIC_SOUNDS).flatMap(cues=>Object.values(cues)),
  ...Object.values(FX_ALIAS_MAP), ...SKILL_IMPACTS, ...Object.values(MONSTER_SOUNDS),
  ...Object.keys(ANNOUNCE_LEN).map(key=>'ann_'+key)
]);
const BASIC_PHASE_DELAY_SEC = .035;
const BASIC_IMPACT_GAP_SEC = .015;
const COMBAT_WINDOW_SEC = .12;
const COMBAT_BURST_GAINS = [1,.65,.38];
const SKILL_MERGE_WINDOW_SEC = .12;
const SKILL_MERGE_RADIUS = 5;
const FOREGROUND_CUES = new Set([
  'heartbeat','execute','level_up','kill','death','tower','victory','defeat',
  'epic_roar','epic_fall','core_destroyed','fx_tank_ult_land','fx_assassin_ult_strike',
  'fx_drake_breath_warn','fx_drake_breath'
]);
const EXECUTE_THRESHOLD = HEROES.find(hero=>hero.id==='assassin').passive.values.threshold;
const EFFECT_COOLDOWNS = new Map(Object.entries({
  attack:.10,hit:.10,hit_physical:.09,hit_magic:.09,hit_crit:.09,cast:.14,
  ui:.05,tower:.45,kill:.35,death:.6,purchase:.18,level_up:.3,coin:.06,coin_big:.15,
  execute:.35,fx_mage_ult_meteor:.07,player_hurt:.16,fx_heal:.20
}));

function combatGroup(key) {
  if(typeof key!=='string') return null;
  const k=resolveFxKey(key);
  if(k==='fx_heal') return null; // Local feedback is independent of the skill impact burst budget.
  if(k==='hit_crit'||k.startsWith('fx_')) return 'impact';
  if(k==='cast'||k.startsWith('cast_')) return 'cast';
  if(k==='attack'||k.endsWith('_swing')) return 'swing';
  if(k==='hit'||k.startsWith('hit_')||k.startsWith('atk_')&&k.endsWith('_hit')||k==='monster_hit'||k==='monster_spit_hit') return 'hit';
  if(k.startsWith('atk_')) return k.endsWith('_charge')?'charge':'release';
  if(k==='monster_spit') return 'release';
  return null;
}

// Audible ranges in world units, independent of gameplay reach.
export function soundRange(key) {
  const k=resolveFxKey(key);
  if(k?.startsWith('atk_')) return k.endsWith('_charge') ? 12 : k.endsWith('_hit') ? 16 : 18;
  if(k?.startsWith('monster_')) return k==='monster_spawn' ? 22 : k.endsWith('_hit') ? 18 : 20;
  if(k==='fx_drake_breath_warn'||k==='fx_drake_breath') return 32;
  if(k==='cast'||k?.startsWith('cast_')) {
    return k.endsWith('_ult')||k.endsWith('_2')?24:20;
  }
  if(SKILL_IMPACTS.has(k)) return k.includes('_ult')?28:22;
  if(k?.includes('_ult')) return 24;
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
// GAP-492 (ref: orig-ref/index.html Ny.sweep/dispose @97836): return all created nodes so they disconnect when the voice ends.
function spatialInput(ctx,target,{gain,pan,lp}) {
  const input=ctx.createGain();
  input.gain.value=gain;
  const nodes=[input];
  let output=input;
  // GAP-541: orig-ref Ny.play @94893 only filters below 16 kHz, Q=.5.
  if(Number.isFinite(lp)&&lp<16000) {
    const filter=ctx.createBiquadFilter();
    filter.type='lowpass';
    filter.frequency.value=lp;
    if(filter.Q)filter.Q.value=.5;
    output.connect(filter);
    output=filter;
    nodes.push(filter);
  }
  if(pan && typeof ctx.createStereoPanner==='function') {
    try {
      const panner=ctx.createStereoPanner();
      panner.pan.value=pan;
      output.connect(panner);
      output=panner;
      nodes.push(panner);
    } catch { /* Some contexts expose the factory but cannot create a panner. */ }
  }
  output.connect(target);
  return {input,nodes};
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
  ambient_brush: { cutoff:3400, noise:.026, filterType:'bandpass', attack:.22 },
  ambient_base: { type:'sine', hz:130.81, cutoff:520, tone:.023, noise:.013, attack:.22 }
};
const ZONE_SOUNDS = new Map([
  ['tank','area_tank_ult'], ['spin','area_fighter_ult'],
  ['mage','area_mage_ult'], ['arrows','area_marksman_ult']
]);
const RIVER_BED = Symbol('river');
const BRUSH_BED = Symbol('brush');
const BASE_BED = Symbol('base');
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

const BRUSH_MOVE_SPEED_MIN = .25;
const BRUSH_MOVE_DIST_MIN = .01;

function contains(p, polygon) {
  let inside=false;
  for(let i=0,j=polygon.length-1;i<polygon.length;j=i++) {
    const a=polygon[i], b=polygon[j];
    if((a.y>p.y)!==(b.y>p.y)
      &&p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x) inside=!inside;
  }
  return inside;
}

export function isInBush(player) {
  if(!player||!Number.isFinite(player.x)||!Number.isFinite(player.y)) return false;
  for(const brush of MAP.bushes) {
    if(contains(player,brush)) return true;
  }
  return false;
}

function brushMoveSpeed(player, prev=null, now=null) {
  if(!player) return 0;
  if(Number.isFinite(player._vx)&&Number.isFinite(player._vy)) {
    return Math.hypot(player._vx,player._vy);
  }
  if(Number.isFinite(player.vx)&&Number.isFinite(player.vy)) {
    return Math.hypot(player.vx,player.vy);
  }
  if(prev&&prev.player===player&&Number.isFinite(prev.x)&&Number.isFinite(prev.y)) {
    const dist=Math.hypot(player.x-prev.x,player.y-prev.y);
    if(dist<BRUSH_MOVE_DIST_MIN) return 0;
    const dt=Number.isFinite(now)&&Number.isFinite(prev.time)?now-prev.time:0;
    return dt>1e-4?dist/dt:dist*30;
  }
  return 0;
}

export function brushMix(player, prev=null, now=null) {
  if(!isInBush(player)) return {gain:0,pan:0};
  if(brushMoveSpeed(player,prev,now)<BRUSH_MOVE_SPEED_MIN) return {gain:0,pan:0};
  return {gain:1,pan:0};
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

const AREA_ATTACK_SEC = .06;
const AREA_RELEASE_SEC = .25;

// Ey @30268: the mage's eight-note MIDI phrase.
export const STRUM_NOTES=Object.freeze([76,79,81,83,86,83,81,79]);
export function strumNote(v) { return midiToFreq(STRUM_NOTES[v%STRUM_NOTES.length]); }

// Repeating the same target and time constant only adds AudioParam automation
// events. Scope the last target to the actual voice, not its reusable zone ID.
function updateLoopSpatial(voice,mix,now,smoothing) {
  if(voice.lastMixGain===mix.gain&&voice.lastMixPan===mix.pan&&voice.lastMixSmoothing===smoothing) return;
  voice.spatial.gain.setTargetAtTime(mix.gain,now,smoothing);
  voice.panner?.pan.setTargetAtTime(mix.pan,now,smoothing);
  voice.lastMixGain=mix.gain;
  voice.lastMixPan=mix.pan;
  voice.lastMixSmoothing=smoothing;
}

// Guest painting replaces entity objects but retains one world per match.
// Scope player IDs to that world without holding the world after leaving it.
const battleAudioWorldKeys=new WeakMap();
function battleAudioActor(world) {
  let match=battleAudioWorldKeys.get(world);
  if(!match) battleAudioWorldKeys.set(world,match={});
  const player=world.player, id=player?.id;
  return {match,ref:id==null?player:null,id,team:player?.team,heroId:player?.heroId};
}
function sameBattleAudioActor(actor,world) {
  if(!actor||actor.match!==battleAudioWorldKeys.get(world)) return false;
  const p=world.player;
  return actor.id==null ? actor.ref===p : actor.id===p?.id&&actor.team===p.team&&actor.heroId===p.heroId;
}

export class GameAudio {
  constructor() {
    this.ctx=null;
    this.master=null;
    this.sfxGain=null;
    this.uiBus=null;
    this.announceBus=null;
    this.limiter=null;
    this.routineGain=null;
    this.combatCompressor=null;
    this.recentSkills=new Map();
    this.combatBursts=new Map();
    this.executeTargets=new Set();
    this.musicGain=null;
    this.musicMix=null;
    this.musicLowpass=null;
    this.musicMuffled=false;
    this.toneDead=false;
    this.musicToneHz=NORMAL_MUSIC_CUTOFF_HZ;
    this.explorationGain=null;
    this.battleLayerGain=null;
    this.explorationLevel=1;
    this.battleLayerLevel=0;
    this.battleEmotion=0;
    this.lastBattleMusicTime=null;
    this.battleMusicActor=null;
    this.musicDelay=null;
    this.musicDelayRight=null;
    this.musicDelayIn=null;
    this.musicDelayLp=null;
    this.musicDelayFb=null;
    this.musicDelayFbRight=null;
    this.musicDelayWet=null;
    this.musicDelaySend=null;
    this.musicReverb=null;
    this.musicReverbReturn=null;
    this.musicEffectNodes=[];
    this.musicLayerSends={};
    this.musicChannels={};
    this.reverb=null;
    this.reverbReturn=null;
    this.musicReverbSend=null;
    this.sfxReverbSend=null;
    this.masterVolume=.8;
    this.sfxVolume=.9;
    this.musicVolume=.5;
    this.uiVolume=this.sfxVolume;
    this._uiVolumeExplicit=false;
    this.ambienceVolume=1;
    this.voiceVolume=1;
    this.volume=this.masterVolume;
    this.muted=false;
    this.disposed=false;
    this.musicEnabled=true;
    this.track='menu';
    this.active=new Set();
    this.musicActive=new Set();
    this.voices=new Set();
    this.maxVoices=MAX_VOICES;
    this.stats={played:0,throttled:0,capped:0,stolen:0,peakVoices:0};
    this._currentVoice=null;
    this._currentSend=null;
    this.last=new Map();
    this.musicPump=null;
    this.nextMusic=0;
    this.musicStep=0;
    this.musicBar=0;
    this.trackFadeStart=0;
    this.trackFadeDur=0;
    this.rngState=20261206;
    // GAP-491 (ref: orig-ref/index.html kit.reseed(Date.now()) @117745): randomize noise seed per instance.
    this.noiseSeed=((Date.now()^(++_noiseSeedSalt*2654435761))>>>0)||1;
    this._noiseRng=this.noiseSeed;
    this.noiseBuffer=null;
    this.brownNoiseBuffer=null;
    this.jitterRandom=Math.random;
    this.strums=new WeakMap();
    this.basicEffects=new WeakSet();
    this.basicWindups=new WeakSet();
    this.chargedWindups=new Map();
    this.skillEffects=new WeakSet();
    this.basicFlights=new Map();
    this.skillHits=new Map();
    this.skillConfirmations=new WeakSet();
    this.playerHealthSeen=new WeakSet();
    this.seenMonsters=new Set();
    this.monstersSeeded=false;
    this.lastObjectiveEvent=0;
    this.areaVoices=new Map();
    this._brushTrack=null;
    this.breathVoice=null;
    this._drakeWarned=new WeakSet();
    this._drakeBreathingId=null;
    this.recallVoice=null;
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
  _noiseRand() {
    this._noiseRng=(Math.imul(this._noiseRng,1664525)+1013904223)>>>0;
    return this._noiseRng/4294967296;
  }
  // GAP-491 (ref: orig-ref/index.html kit.reseed(Date.now()) @117745): reseed noise PRNG and rebuild buffers if unlocked.
  reseed(seed=Date.now()) {
    const next=(Number.isFinite(seed)?(Math.floor(seed)>>>0):((Date.now()^(++_noiseSeedSalt*2654435761))>>>0))||1;
    this.noiseSeed=next;
    this._noiseRng=next;
    if(this.ctx&&typeof this.ctx.createBuffer==='function') {
      this.noiseBuffer=makeNoiseBuffer(this.ctx,'white',next);
      this.brownNoiseBuffer=makeNoiseBuffer(this.ctx,'brown',(next^0x5bd1e995)>>>0);
    }
    return this.noiseSeed;
  }
  stepDur(track=this.track) {
    const cfg=TRACK_CONFIG[track]||TRACK_CONFIG.menu;
    // GAP-432: gT @104900 (brief): the existing normalized combat emotion drives tension.
    const tension=track==='battle'?clampVolume(this.battleEmotion,0):0;
    return 60/(cfg.bpm*(1+.07*tension))/cfg.stepsPerBeat;
  }
  async unlock() {
    if(this.disposed) return false;
    try {
      if(!this.ctx) {
        const AC=(typeof window!=='undefined'&&(window.AudioContext||window.webkitAudioContext))||globalThis.AudioContext||globalThis.webkitAudioContext;
        if(!AC) return false;
        // GAP-158: orig-ref/index.html unlock @117484.
        this.ctx=new AC({latencyHint:"interactive"});
        this.master=this.ctx.createGain();
        this.master.gain.value=MASTER_CHAIN.preGain;
        this.sfxGain=this.ctx.createGain();
        this.sfxGain.gain.value=this.sfxVolume;
        this.musicGain=this.ctx.createGain();
        this.musicGain.gain.value=this.musicEnabled?this.musicVolume:0;
        this.sfxGain.connect(this.master);
        // GAP-437 (ref: orig-ref/index.html Ny.setVolumes @97164, a1): dedicated uiBus + announceBus (-15dB loudness trim).
        this.uiBus=this.ctx.createGain();
        this.uiBus.gain.value=this.uiVolume;
        this.uiBus.connect(this.master);
        this.announceBus=this.ctx.createGain();
        this.announceBus.gain.value=announceLoudGain();
        this.announceBus.connect(this.uiBus);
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
        this.musicToneHz=this._musicCutoff();
        this.musicLowpass.frequency.value=this.musicToneHz;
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
        if(typeof this.ctx.createDelay==='function') this._initMusicDelay();
        // GAP-132: retain the SFX convolution bus. A separate music return
        // shares its impulse but cannot leak around the music slider or duck.
        if(typeof this.ctx.createConvolver==='function') {
          const impulse=makeReverbImpulse(this.ctx,REVERB_DURATION_SEC);
          this.reverb=this.ctx.createConvolver();
          this.reverb.buffer=impulse;
          this.reverbReturn=this.ctx.createGain();
          this.reverbReturn.gain.value=.65;
          this.reverb.connect(this.reverbReturn);
          this.reverbReturn.connect(this.master);
          this.sfxReverbSend=this.ctx.createGain();
          this.sfxReverbSend.gain.value=this.sfxVolume*.35;
          this.sfxReverbSend.connect(this.reverb);
          this._initMusicReverb(impulse);
        }
        this._initBattleChannels();
        const limiter=this.ctx.createDynamicsCompressor();
        this.limiter=limiter;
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
        // GAP-491 (ref: orig-ref/index.html RS @13732, kit.reseed(Date.now()) @117745): 2.5s crossfaded RMS-normalized white & brown noise buffers.
        this.noiseBuffer=makeNoiseBuffer(this.ctx,'white',this.noiseSeed);
        this.brownNoiseBuffer=makeNoiseBuffer(this.ctx,'brown',(this.noiseSeed^0x5bd1e995)>>>0);
      }
      if(shouldResumeAudio(this.ctx.state,globalThis.document?.hidden)) await this.ctx.resume();
      const running=!this.disposed&&this.ctx?.state==='running';
      if(running) this._startMusicPump();
      return running;
    } catch { return false; }
  }
  // Own every persistent music effect node so dispose() also breaks the
  // feedback cycle and disconnects optional panners and channel sends.
  _keepMusicNode(node) { this.musicEffectNodes.push(node); return node; }
  _musicGainNode(value) {
    const node=this._keepMusicNode(this.ctx.createGain());
    node.gain.value=value;
    return node;
  }
  _musicPan(input,pan) {
    if(pan&&typeof this.ctx.createStereoPanner==='function') {
      try {
        const node=this._keepMusicNode(this.ctx.createStereoPanner());
        node.pan.value=pan;
        input.connect(node);
        return node;
      } catch { /* Mono contexts still have an intact dry/send path. */ }
    }
    return input;
  }
  _initMusicDelay() {
    // GAP-433: ping-pong delay parameters from brief (fm @~98800):
    // L -> .4 -> 2600Hz LP -> R -> .4 -> L; stereo taps, not a
    // second feedback path through the duck/volume/output filter.
    const cfg=TRACK_CONFIG[this.track]||TRACK_CONFIG.menu;
    const delaySec=Math.min(1.4,(60/cfg.bpm)*cfg.delayBeats);
    this.musicDelayIn=this._musicGainNode(1);
    this.musicDelay=this._keepMusicNode(this.ctx.createDelay(1.5));
    this.musicDelayRight=this._keepMusicNode(this.ctx.createDelay(1.5));
    this.musicDelay.delayTime.value=delaySec;
    this.musicDelayRight.delayTime.value=delaySec;
    this.musicDelayFb=this._musicGainNode(.4);
    this.musicDelayFbRight=this._musicGainNode(.4);
    this.musicDelayLp=this._keepMusicNode(this.ctx.createBiquadFilter());
    this.musicDelayLp.type='lowpass';
    this.musicDelayLp.frequency.value=2600;
    this.musicDelayWet=this._musicGainNode(1);
    this.musicDelayIn.connect(this.musicDelay);
    this.musicDelay.connect(this.musicDelayFb);
    this.musicDelayFb.connect(this.musicDelayLp);
    this.musicDelayLp.connect(this.musicDelayRight);
    this.musicDelayRight.connect(this.musicDelayFbRight);
    this.musicDelayFbRight.connect(this.musicDelay);
    this._musicPan(this.musicDelay,-.65).connect(this.musicDelayWet);
    this._musicPan(this.musicDelayRight,.65).connect(this.musicDelayWet);
    this.musicDelayWet.connect(this.musicMix);
    // Menu/result voices retain their direct dry route and a conservative send.
    this.musicDelaySend=this._musicGainNode(.12);
    this.musicDelaySend.connect(this.musicDelayIn);
  }
  _initMusicReverb(impulse) {
    this.musicReverb=this._keepMusicNode(this.ctx.createConvolver());
    this.musicReverb.buffer=impulse;
    this.musicReverbReturn=this._musicGainNode(.65);
    this.musicReverb.connect(this.musicReverbReturn);
    this.musicReverbReturn.connect(this.musicMix);
    this.musicReverbSend=this._musicGainNode(.28);
    this.musicReverbSend.connect(this.musicReverb);
  }
  _initBattleChannels() {
    for(const [layer,level] of [['exploration',this.explorationLevel],['battle',this.battleLayerLevel]]) {
      const sends={};
      if(this.musicDelayIn) {
        sends.dly=this._musicGainNode(level);
        sends.dly.connect(this.musicDelayIn);
      }
      if(this.musicReverb) {
        sends.rev=this._musicGainNode(level);
        sends.rev.connect(this.musicReverb);
      }
      this.musicLayerSends[layer]=sends;
    }
    for(const [name,cfg] of Object.entries(BATTLE_CHANNELS)) {
      const input=this._musicGainNode(cfg.gain);
      this.musicChannels[name]=input;
      const output=this._musicPan(input,cfg.pan);
      output.connect(cfg.layer==='battle'?this.battleLayerGain:this.explorationGain);
      for(const kind of ['rev','dly']) {
        const target=this.musicLayerSends[cfg.layer][kind];
        if(cfg[kind]>0&&target) {
          const send=this._musicGainNode(cfg[kind]);
          output.connect(send);
          send.connect(target);
        }
      }
    }
  }
  _musicChannel(name,fallback) { return this.musicChannels[name]||fallback; }
  _setMusicLayerSends(layer,level,now) {
    for(const node of Object.values(this.musicLayerSends[layer]||{})) {
      node.gain.setTargetAtTime(level,now,MASTER_CHAIN.smoothing);
    }
  }
  _connectDirectMusicSends(node) {
    if(this.musicDelaySend) node.connect(this.musicDelaySend);
    if(this.musicReverbSend) node.connect(this.musicReverbSend);
  }
  _startMusicPump() {
    if(this.musicPump!==null||this.disposed||this.ctx?.state!=='running') return;
    this.musicPump=globalThis.setInterval(()=>this.update(),MUSIC_PUMP_MS);
    // Node-based audio fixtures must not keep the process alive.
    this.musicPump?.unref?.();
  }
  _stopMusicPump() {
    if(this.musicPump===null) return;
    globalThis.clearInterval(this.musicPump);
    this.musicPump=null;
  }
  // GAP-494: use the same finite-number/clamp policy as setVolumes and AnnounceVoice.
  setVolume(value) { this.setVolumes({master:value}); }
  // GAP-437 (ref: orig-ref/index.html Ny.setVolumes @97164): 6-channel volume control including independent uiBus.
  setVolumes({ master, sfx, music, ui, ambience, voice } = {}) {
    if(master!==undefined) {
      this.masterVolume=clampVolume(master,this.masterVolume);
      this.volume=this.masterVolume;
    }
    if(sfx!==undefined) {
      this.sfxVolume=clampVolume(sfx,this.sfxVolume);
      if(!this._uiVolumeExplicit) this.uiVolume=this.sfxVolume;
    }
    if(ui!==undefined) {
      this.uiVolume=clampVolume(ui,this.uiVolume);
      this._uiVolumeExplicit=true;
    }
    if(ambience!==undefined) this.ambienceVolume=clampVolume(ambience,this.ambienceVolume);
    if(voice!==undefined) this.voiceVolume=clampVolume(voice,this.voiceVolume);
    if(music!==undefined) {
      const prev=this.musicVolume;
      this.musicVolume=clampVolume(music,this.musicVolume);
      if(prev>0&&this.musicVolume<=0) this._fadeOutMusic(.08);
      // GAP-542: volume changes do not seek the music timeline.
    }
    this._gain();
    this._syncVoiceVolume();
  }
  setMuted(value) { this.muted=!!value; this._gain(); this._syncVoiceVolume(); }
  _syncVoiceVolume(){this.voice?.setVolume(this.muted?0:this.masterVolume*this.sfxVolume*this.voiceVolume);}
  sayAnnounce(key,team,delaySec){return this.voice?this.voice.say(key,team,delaySec):false;}
  _gain() {
    if(!this.ctx) return;
    const now=this.ctx.currentTime;
    if(this.outputGain) this.outputGain.gain.setTargetAtTime(this.muted?0:Math.max(0,Math.min(1,this.masterVolume)),now,.03);
    if(this.sfxGain) this.sfxGain.gain.setTargetAtTime(this.sfxVolume,now,.03);
    if(this.musicGain) this.musicGain.gain.setTargetAtTime(this.musicEnabled?this.musicVolume:0,now,.03);
    this._syncReverbGain(now);
  }
  _syncReverbGain(now) {
    if(this.sfxReverbSend) this.sfxReverbSend.gain.setTargetAtTime(this.sfxVolume*.35,now,MASTER_CHAIN.smoothing);
    if(this.uiBus) this.uiBus.gain.setTargetAtTime(this.uiVolume,now,MASTER_CHAIN.smoothing);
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
      this._setMusicLayerSends('exploration',explorationLevel,now);
    }
    if(battleLevel!==this.battleLayerLevel) {
      this.battleLayerLevel=battleLevel;
      this.battleLayerGain?.gain.setTargetAtTime(battleLevel,now,MASTER_CHAIN.smoothing);
      this._setMusicLayerSends('battle',battleLevel,now);
    }
  }
  _musicCutoff() {
    const maxHz=Math.min(NORMAL_MUSIC_CUTOFF_HZ,this.ctx?.sampleRate?this.ctx.sampleRate/2:NORMAL_MUSIC_CUTOFF_HZ);
    return this.toneDead?DEATH_MUSIC_CUTOFF_HZ:maxHz;
  }
  // GAP-130 (ref: orig-ref/index.html @131000): explicit music lowpass cutoff control (700Hz dead / 20000Hz alive).
  setMusicTone(hz,smoothing=.09) {
    const maxHz=Math.min(NORMAL_MUSIC_CUTOFF_HZ,this.ctx?.sampleRate?this.ctx.sampleRate/2:NORMAL_MUSIC_CUTOFF_HZ);
    const next=Number.isFinite(hz)?Math.max(80,Math.min(maxHz,hz)):maxHz;
    this.musicToneHz=next;
    this.musicLowpass?.frequency.setTargetAtTime(next,this.ctx?.currentTime??0,smoothing);
    return next;
  }
  _setMusicMuffled(muffled) {
    const dead=!!muffled;
    if(dead===this.musicMuffled&&dead===this.toneDead) return;
    this.musicMuffled=dead;
    this.toneDead=dead;
    this.setMusicTone(dead?DEATH_MUSIC_CUTOFF_HZ:NORMAL_MUSIC_CUTOFF_HZ,.09);
  }
  _resetBattleMusic() {
    this.lastBattleMusicTime=null;
    this.battleMusicActor=null;
    this.battleEmotion=0;
    this._setMusicMuffled(false);
    this.setBattleMusicMix({exploration:1,battle:0});
  }
  /** Switch between the menu, battle, and one-shot result scores. */
  setTrack(track) {
    const next=typeof track==='string'&&Object.hasOwn(TRACK_CONFIG,track)?track:'menu';
    if(next===this.track) return;
    this.track=next;
    // GAP-128: orig-ref/index.html setTrack @111540 distinguishes normal and result fades.
    const settlement=!!TRACK_CONFIG[next].score;
    this._fadeOutMusic(settlement?.12:.45);
    this._resetBattleMusic();
    this.musicStep=0;
    this.musicBar=0;
    this.nextMusic=0;
    if(this.ctx) {
      const now=this.ctx.currentTime;
      this.trackFadeStart=now;
      this.trackFadeDur=settlement?.02:.3;
      const cfg=TRACK_CONFIG[next];
      const delaySec=Math.min(1.4,(60/cfg.bpm)*cfg.delayBeats);
      for(const node of [this.musicDelay,this.musicDelayRight]) {
        const param=node?.delayTime;
        if(!param) continue;
        if(typeof param.setTargetAtTime==='function') param.setTargetAtTime(delaySec,now,.15);
        else param.value=delaySec;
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
  // GAP-138/139/492 (ref: orig-ref/index.html Ny.play @93457, Ny.sweep): voice pool lifecycle, spatial node disconnect, per-key poly cap and ZS=28 priority stealing.
  _pruneVoices(now=this.ctx?.currentTime??0) {
    for(const voice of this.voices) {
      if(voice.stopped||(Number.isFinite(now)&&now>=voice.endAt-1e-9)) {
        this.voices.delete(voice);
        voice.disconnectNodes?.();
      }
    }
  }
  sweep(now=this.ctx?.currentTime??0) {
    this._pruneVoices(now);
    for(const entry of this.musicActive) {
      if(Number.isFinite(entry.endAt)&&now>=entry.endAt-1e-9) this.musicActive.delete(entry);
    }
  }
  activeVoiceCount(key=null) {
    this._pruneVoices(this.ctx?.currentTime??0);
    if(key==null) return this.voices.size;
    const k=resolveFxKey(key);
    let count=0;
    for(const voice of this.voices) if(voice.key===k) count++;
    return count;
  }
  _acquireVoice(key,now,prio=voicePriorityFor(key)) {
    this._pruneVoices(now);
    const limit=polyLimitFor(key);
    let same=0;
    for(const voice of this.voices) if(voice.key===key) same++;
    if(same>=limit) {
      this.stats.throttled++;
      return null;
    }
    if(this.voices.size>=this.maxVoices) {
      let victim=null;
      for(const voice of this.voices) {
        if(voice.prio>=prio) continue;
        if(!victim||voice.prio<victim.prio||(voice.prio===victim.prio&&voice.startedAt<victim.startedAt)) victim=voice;
      }
      if(!victim) {
        this.stats.capped++;
        return null;
      }
      victim.stop(now);
      this.voices.delete(victim);
      this.stats.stolen++;
    }
    const audio=this;
    const voice={
      key, prio, startedAt:now, endAt:now+.05,
      sources:new Set(), gains:new Set(), nodes:[], send:null, stopped:false,
      disconnectNodes() {
        for(const n of this.nodes) { try { n?.disconnect?.(); } catch {} }
        this.nodes.length=0;
        if(this.send) { try { this.send.disconnect?.(); } catch {} this.send=null; }
      },
      releaseIfDone() {
        if(this.sources.size===0&&!this.stopped) {
          this.stopped=true;
          audio.voices.delete(this);
          this.disconnectNodes();
        }
      },
      stop(at=audio.ctx?.currentTime??now) {
        if(this.stopped) return;
        this.stopped=true;
        for(const g of this.gains) {
          try {
            g.gain?.cancelScheduledValues?.(at);
            g.gain?.setTargetAtTime?.(.0001,at,.012);
          } catch {}
        }
        for(const s of this.sources) {
          audio.active.delete(s);
          try { s.stop(at+.03); } catch {}
        }
        this.sources.clear();
        this.gains.clear();
        this.disconnectNodes();
      }
    };
    this.voices.add(voice);
    this.stats.played++;
    // GAP-141: orig-ref/index.html Ny @93457 tracks peak concurrent cue voices.
    this.stats.peakVoices=Math.max(this.stats.peakVoices,this.voices.size);
    return voice;
  }
  _busGain(bus) {
    if(bus==='music') return this.musicMix||this.musicGain;
    if(bus==='announce') return this.announceBus||this.uiBus||this.sfxGain;
    if(bus==='ui') return this.uiBus||this.sfxGain;
    return this.sfxGain;
  }
  _tone(freq,duration=.15,type='sine',level=.2,delay=0,endFreq=null,bus='sfx',input=null,opts=null) {
    if(!this.ctx||this.ctx.state!=='running') return;
    const isMusic=bus==='music';
    const busGain=this._busGain(bus);
    const target=input||busGain||this.master;
    if(!target) return;
    const busVol=isMusic?this.musicVolume:(bus==='ui'||bus==='announce')?this.uiVolume:this.sfxVolume;
    const scaled=busGain?level:level*busVol;
    if(scaled<=0) return;
    const t=this.ctx.currentTime+delay;
    const oscillator=this.ctx.createOscillator(), envelope=this.ctx.createGain();
    oscillator.type=type;
    oscillator.frequency.setValueAtTime(Math.max(20,freq),t);
    if(endFreq) oscillator.frequency.exponentialRampToValueAtTime(Math.max(20,endFreq),t+duration);
    const envEnd=applyEnvelope(envelope.gain,t,scaled,duration,opts);
    const stopAt=Math.max(t+duration+.02,envEnd+.01);
    let filter=null;
    if(opts?.filterFreq&&typeof this.ctx.createBiquadFilter==='function') {
      filter=this.ctx.createBiquadFilter();
      filter.type=opts.filterType||'lowpass';
      if(filter.Q&&Number.isFinite(opts.q)) filter.Q.value=opts.q;
      filter.frequency.setValueAtTime(Math.max(20,opts.filterFreq),t);
      if(opts.filterEnd) filter.frequency.exponentialRampToValueAtTime(Math.max(20,opts.filterEnd),t+duration);
      oscillator.connect(filter); filter.connect(envelope);
    } else {
      oscillator.connect(envelope);
    }
    envelope.connect(target);
    if(isMusic&&!input) this._connectDirectMusicSends(envelope);
    const send=!isMusic?this._currentSend:null;
    if(send) envelope.connect(send);
    this.active.add(oscillator);
    const voice=!isMusic?this._currentVoice:null;
    if(voice) {
      voice.sources.add(oscillator);
      voice.gains.add(envelope);
      voice.endAt=Math.max(voice.endAt,stopAt);
    }
    const musicEntry=isMusic?{source:oscillator,gain:envelope,endAt:stopAt}:null;
    if(musicEntry) this.musicActive.add(musicEntry);
    oscillator.onended=()=>{
      this.active.delete(oscillator);
      if(musicEntry) this.musicActive.delete(musicEntry);
      if(voice) { voice.sources.delete(oscillator); voice.gains.delete(envelope); voice.releaseIfDone(); }
      try { oscillator.disconnect?.(); filter?.disconnect?.(); envelope.disconnect?.(); } catch {}
    };
    oscillator.start(t); oscillator.stop(stopAt);
  }
  _noise(duration=.12,level=.1,cutoff=1400,delay=0,bus='sfx',filterType='lowpass',input=null,endCutoff=null,color='white',opts=null) {
    const buffer=color==='brown'&&this.brownNoiseBuffer?this.brownNoiseBuffer:this.noiseBuffer;
    if(!this.ctx||!buffer||this.ctx.state!=='running') return;
    const isMusic=bus==='music';
    const busGain=this._busGain(bus);
    const target=input||busGain||this.master;
    if(!target) return;
    const busVol=isMusic?this.musicVolume:(bus==='ui'||bus==='announce')?this.uiVolume:this.sfxVolume;
    const scaled=busGain?level:level*busVol;
    if(scaled<=0) return;
    const t=this.ctx.currentTime+delay, source=this.ctx.createBufferSource(), filter=this.ctx.createBiquadFilter(), gain=this.ctx.createGain();
    source.buffer=buffer; filter.type=filterType;
    // GAP-540: L1.noise @18203 (brief): default resonance is .8.
    if(filter.Q) filter.Q.value=Number.isFinite(opts?.q)?opts.q:.8;
    if(endCutoff&&Number.isFinite(endCutoff)&&typeof filter.frequency.setValueAtTime==='function'&&typeof filter.frequency.exponentialRampToValueAtTime==='function') {
      filter.frequency.setValueAtTime(Math.max(20,cutoff),t);
      filter.frequency.exponentialRampToValueAtTime(Math.max(20,endCutoff),t+duration);
    } else {
      filter.frequency.value=cutoff;
    }
    const envEnd=applyEnvelope(gain.gain,t,scaled,duration,opts);
    const stopAt=Math.max(t+duration+.015,envEnd+.01);
    source.connect(filter); filter.connect(gain); gain.connect(target);
    if(isMusic&&!input) this._connectDirectMusicSends(gain);
    const send=!isMusic?this._currentSend:null;
    if(send) gain.connect(send);
    this.active.add(source);
    const voice=!isMusic?this._currentVoice:null;
    if(voice) {
      voice.sources.add(source);
      voice.gains.add(gain);
      voice.endAt=Math.max(voice.endAt,stopAt);
    }
    const musicEntry=isMusic?{source,gain,endAt:stopAt}:null;
    if(musicEntry) this.musicActive.add(musicEntry);
    source.onended=()=>{
      this.active.delete(source);
      if(musicEntry) this.musicActive.delete(musicEntry);
      if(voice) { voice.sources.delete(source); voice.gains.delete(gain); voice.releaseIfDone(); }
      try { source.disconnect?.(); filter.disconnect?.(); gain.disconnect?.(); } catch {}
    };
    const bufDur=Number.isFinite(buffer?.duration)&&buffer.duration>0
      ?buffer.duration
      :(Number.isFinite(buffer?.length)&&this.ctx?.sampleRate>0?buffer.length/this.ctx.sampleRate:0);
    if(bufDur>0) {
      source.loop=true;
      // GAP-538: orig-ref L1.noise @18203 leaves a .3s offset margin.
      source.start(t,this._noiseRand()*Math.max(0,bufDur-.3));
    } else {
      source.start(t);
    }
    source.stop(stopAt);
  }
  // GAP-142 (ref: orig-ref/index.html IS @20827): ring, horn(zl), bell(en), timp(Lo), cym(rm), chord($3), fm primitives.
  _ring(freq,duration=.45,level=.1,delay=0,ratios=[1,2.02,2.76,4.18],bus='sfx',input=null) {
    ratios.forEach((ratio,i)=>{
      const decay=duration*Math.pow(.72,i);
      const amp=level*Math.pow(.52,i);
      this._tone(freq*ratio,decay,'sine',amp,delay,null,bus,input);
    });
  }
  _horn(freq,duration=.5,level=.12,delay=0,endFreq=null,bus='sfx',input=null) {
    const opts={filterType:'lowpass',filterFreq:Math.min(6000,freq*4.5),filterEnd:Math.max(260,freq*1.6),attack:Math.min(.04,duration*.18)};
    this._tone(freq,duration,'sawtooth',level*.68,delay,endFreq,bus,input,opts);
    this._tone(freq*2,duration*.85,'triangle',level*.32,delay,endFreq?endFreq*2:null,bus,input);
  }
  _bell(freq,duration=.65,level=.11,delay=0,bus='sfx',input=null) {
    this._ring(freq,duration,level,delay,[1,2,3.01,4.16],bus,input);
  }
  _timp(freq,duration=.42,level=.18,delay=0,endFreq=null,bus='sfx',input=null) {
    const drop=endFreq??Math.max(32,freq*.62);
    this._tone(freq,duration,'sine',level,delay,drop,bus,input);
    this._tone(freq*1.5,duration*.45,'triangle',level*.28,delay,drop*1.4,bus,input);
    this._noise(Math.min(.06,duration*.25),level*.35,Math.min(1800,freq*9),delay,bus,'bandpass',input,Math.max(180,freq*2),'brown');
  }
  _cym(duration=.55,level=.08,cutoff=5200,delay=0,bus='sfx',input=null) {
    this._noise(duration,level,cutoff,delay,bus,'highpass',input,Math.max(1600,cutoff*.45),'white');
    [1,1.34,1.69].forEach((r,i)=>this._tone(2400*r,duration*(.65-i*.12),'triangle',level*.18/(i+1),delay,null,bus,input));
  }
  _chord(freqs,duration=.6,type='triangle',level=.1,delay=0,stagger=.025,bus='sfx',input=null) {
    freqs.forEach((f,i)=>this._tone(f,duration,type,level,delay+i*stagger,null,bus,input));
  }
  _fm(carrierFreq,modFreq,modIndex,duration=.25,level=.12,delay=0,endFreq=null,bus='sfx',input=null,opts=null) {
    if(!this.ctx||this.ctx.state!=='running') return;
    if(typeof this.ctx.createOscillator!=='function'||typeof this.ctx.createGain!=='function') {
      this._tone(carrierFreq,duration,'sine',level,delay,endFreq,bus,input,opts);
      return;
    }
    const isMusic=bus==='music';
    const busGain=this._busGain(bus);
    const target=input||busGain||this.master;
    if(!target) return;
    const busVol=isMusic?this.musicVolume:(bus==='ui'||bus==='announce')?this.uiVolume:this.sfxVolume;
    const scaled=busGain?level:level*busVol;
    if(scaled<=0) return;
    const t=this.ctx.currentTime+delay;
    const carrier=this.ctx.createOscillator(), mod=this.ctx.createOscillator();
    const modGain=this.ctx.createGain(), env=this.ctx.createGain();
    carrier.type='sine'; mod.type='sine';
    carrier.frequency.setValueAtTime(Math.max(20,carrierFreq),t);
    if(endFreq) carrier.frequency.exponentialRampToValueAtTime(Math.max(20,endFreq),t+duration);
    mod.frequency.setValueAtTime(Math.max(1,modFreq),t);
    modGain.gain.setValueAtTime(Math.max(.001,modIndex),t);
    modGain.gain.exponentialRampToValueAtTime(.001,t+duration);
    const envEnd=applyEnvelope(env.gain,t,scaled,duration,opts);
    const stopAt=Math.max(t+duration+.02,envEnd+.01);
    mod.connect(modGain); modGain.connect(carrier.frequency);
    carrier.connect(env); env.connect(target);
    const send=!isMusic?this._currentSend:null;
    if(send) env.connect(send);
    this.active.add(carrier); this.active.add(mod);
    const voice=!isMusic?this._currentVoice:null;
    if(voice) {
      voice.sources.add(carrier); voice.sources.add(mod); voice.gains.add(env);
      voice.endAt=Math.max(voice.endAt,stopAt);
    }
    let left=2;
    const done=src=>{
      this.active.delete(src);
      if(voice) voice.sources.delete(src);
      if(--left===0) {
        if(voice) { voice.gains.delete(env); voice.releaseIfDone(); }
        try { carrier.disconnect?.(); mod.disconnect?.(); modGain.disconnect?.(); env.disconnect?.(); } catch {}
      }
    };
    carrier.onended=()=>done(carrier);
    mod.onended=()=>done(mod);
    carrier.start(t); mod.start(t);
    carrier.stop(stopAt); mod.stop(stopAt);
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
  areaEnd(id,immediate=false) {
    const voice=this.areaVoices.get(id);
    if(!voice) return false;
    this.areaVoices.delete(id);
    const now=this.ctx?.currentTime??0;
    const running=!immediate&&this.ctx?.state==='running';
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
      try { source.stop(end); } catch {}
      if(!running) {
        this.active.delete(source);
        source.onended=null;
      }
    }
    if(!running) voice.disconnect();
    return true;
  }
  syncAreaSounds(world) {
    let live=null;
    let trackedBrush=false;
    if(world?.player&&!world.paused&&!world.winner&&this.ctx&&this.ctx.state!=='closed') {
      live=new Set();
      const {player}=world;
      const sync=(id,key,mix,smoothing=.03)=>{
        live.add(id);
        const voice=this.areaVoices.get(id);
        if(!voice) {
          this.areaStart(id,key,mix);
        } else if(this.ctx.state==='running') {
          updateLoopSpatial(voice,mix,this.ctx.currentTime,smoothing);
        }
      };
      if(player.alive!==false&&Number.isFinite(player.x)&&Number.isFinite(player.y)&&this.ambienceVolume>0) {
        const now=this.ctx.currentTime;
        const amb=m=>this.ambienceVolume===1?m:{...m,gain:m.gain*this.ambienceVolume};
        // Camp proximity is not movement through brush. Monster cues are event-driven.
        const river=amb(riverMix(player));
        const brush=amb(brushMix(player,this._brushTrack,now)), base=amb(baseMix(player));
        this._brushTrack={player,x:player.x,y:player.y,time:now};
        trackedBrush=true;
        if(river.gain>0) sync(RIVER_BED,'ambient_river',river,.12);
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
    if(!trackedBrush) this._brushTrack=null;
    for(const id of this.areaVoices.keys()) {
      if(!live || !live.has(id)) this.areaEnd(id);
    }
    this._syncDrakeBreath(world);
    this._syncRecallChannel(world);
  }
  // GAP-146 (ref: orig-ref/index.html @116500/@131000, fx_drake_breath @79496): independent drake breath sustained voice.
  startBreathVoice(position=null,listener=null) {
    const ctx=this.ctx;
    if(this.breathVoice||!this.sfxGain||ctx?.state!=='running'||typeof ctx.createOscillator!=='function'
      ||this.muted||this.masterVolume<=0||this.sfxVolume<=0) return false;
    const mix=position&&listener?locate(position.x-listener.x,position.y-listener.y,32,.2):{gain:1,pan:0};
    if(!(mix.gain>.004)) return false;
    const started=ctx.currentTime, attack=.06, level=.16;
    const envelope=ctx.createGain(), spatial=ctx.createGain();
    const sources=[], nodes=[envelope,spatial];
    const rumble=ctx.createOscillator();
    rumble.type='sawtooth';
    rumble.frequency.value=64;
    const rumbleLp=ctx.createBiquadFilter();
    rumbleLp.type='lowpass';
    rumbleLp.frequency.value=420;
    rumble.connect(rumbleLp); rumbleLp.connect(envelope);
    sources.push(rumble); nodes.push(rumble,rumbleLp);
    const buf=this.brownNoiseBuffer||this.noiseBuffer;
    if(buf&&typeof ctx.createBufferSource==='function') {
      const fire=ctx.createBufferSource(), fireFilter=ctx.createBiquadFilter(), fireGain=ctx.createGain();
      fire.buffer=buf; fire.loop=true;
      fireFilter.type='bandpass'; fireFilter.frequency.value=920;
      fireGain.gain.value=1.15;
      fire.connect(fireFilter); fireFilter.connect(fireGain); fireGain.connect(envelope);
      sources.push(fire); nodes.push(fire,fireFilter,fireGain);
    }
    envelope.gain.setValueAtTime(0,started);
    envelope.gain.linearRampToValueAtTime(level,started+attack);
    envelope.connect(spatial);
    spatial.gain.value=mix.gain;
    let panner;
    try { panner=ctx.createStereoPanner?.(); } catch {}
    const target=this.sfxGain;
    if(panner) {
      panner.pan.value=mix.pan;
      spatial.connect(panner); panner.connect(target);
      nodes.push(panner);
    } else spatial.connect(target);
    if(this.sfxReverbSend) {
      const send=ctx.createGain();
      send.gain.value=reverbSendFor('fx_drake_breath');
      spatial.connect(send); send.connect(this.sfxReverbSend);
      nodes.push(send);
    }
    const disconnect=()=>{
      for(const node of nodes) node.disconnect();
      if(this.breathVoice===voice) this.breathVoice=null;
    };
    const voice={key:'fx_drake_breath',sources,envelope,spatial,panner,started,level,attack,disconnect};
    let remaining=sources.length;
    for(const source of sources) {
      this.active.add(source);
      source.onended=()=>{
        this.active.delete(source);
        if(--remaining===0) disconnect();
      };
      source.start(started);
    }
    this.breathVoice=voice;
    return true;
  }
  stopBreathVoice(fadeSec=.15,immediate=false) {
    const voice=this.breathVoice;
    if(!voice) return false;
    this.breathVoice=null;
    const now=this.ctx?.currentTime??0;
    const running=!immediate&&this.ctx?.state==='running';
    const end=running?now+Math.max(.02,fadeSec):now;
    if(running) {
      const param=voice.envelope.gain;
      const level=voice.level*Math.min(1,Math.max(0,(now-voice.started)/voice.attack));
      param.cancelScheduledValues(now);
      param.setValueAtTime(level,now);
      param.linearRampToValueAtTime(0,end);
    }
    for(const source of voice.sources) {
      try { source.stop(end); } catch {}
      if(!running) {
        this.active.delete(source);
        source.onended=null;
      }
    }
    if(!running) voice.disconnect();
    return true;
  }
  _syncDrakeBreath(world) {
    if(!world?.player||world.paused||world.winner||!this.ctx||this.ctx.state==='closed') {
      if(this.breathVoice) this.stopBreathVoice(.15);
      this._drakeBreathingId=null;
      return;
    }
    const {player}=world;
    // Detect breath warning telegraph (0.9s cone cast by abyss_drake).
    for(const fx of world.effects??[]) {
      if(fx.kind!=='cast'||!fx.cone||!fx.sourceId||this._drakeWarned.has(fx)) continue;
      const src=world.getEntity?.(fx.sourceId);
      if(src?.variant!=='abyss_drake') continue;
      this._drakeWarned.add(fx);
      this.play('fx_drake_breath_warn','neutral',src,player);
    }
    // Active breath spray window: sim.js sets _breathUntil = t + 1.7 (0.9s warn + 0.8s spray).
    const activeDrake=(world.entities??[]).find(e=>
      e.type==='monster'&&e.variant==='abyss_drake'&&e.alive&&Number.isFinite(e._breathUntil)
      &&e._breathUntil>world.time+1e-8&&world.time>=e._breathUntil-.8-1e-5
    );
    if(activeDrake) {
      if(!this.breathVoice) {
        this.startBreathVoice(activeDrake,player);
        if(this._drakeBreathingId!==activeDrake._breathUntil) {
          this._drakeBreathingId=activeDrake._breathUntil;
          this.play('fx_drake_breath','neutral',activeDrake,player);
        }
      } else if(this.ctx.state==='running') {
        const mix=locate(activeDrake.x-player.x,activeDrake.y-player.y,32,.2);
        updateLoopSpatial(this.breathVoice,mix,this.ctx.currentTime,.04);
      }
    } else {
      if(this.breathVoice) this.stopBreathVoice(.15);
      this._drakeBreathingId=null;
    }
  }
  // GAP-147 (ref: orig-ref/index.html @116500/@131000, recall_channel @90673): sustained recall channel voice with stop(.12) fadeout.
  startRecallChannel(mix={gain:1,pan:0}) {
    const ctx=this.ctx;
    if(this.recallVoice||!this.sfxGain||ctx?.state!=='running'||typeof ctx.createOscillator!=='function'
      ||this.muted||this.masterVolume<=0||this.sfxVolume<=0||!(mix.gain>.004)) return false;
    const started=ctx.currentTime, attack=.08, level=.085;
    const envelope=ctx.createGain(), spatial=ctx.createGain();
    const sources=[], nodes=[envelope,spatial];
    const base=ctx.createOscillator(), fifth=ctx.createOscillator();
    base.type='sine'; base.frequency.value=261.63;
    fifth.type='triangle'; fifth.frequency.value=392;
    const fifthGain=ctx.createGain(); fifthGain.gain.value=.48;
    base.connect(envelope);
    fifth.connect(fifthGain); fifthGain.connect(envelope);
    sources.push(base,fifth); nodes.push(base,fifth,fifthGain);
    if(this.noiseBuffer&&typeof ctx.createBufferSource==='function') {
      const shimmer=ctx.createBufferSource(), filter=ctx.createBiquadFilter(), airGain=ctx.createGain();
      shimmer.buffer=this.noiseBuffer; shimmer.loop=true;
      filter.type='bandpass'; filter.frequency.value=2400;
      airGain.gain.value=.28;
      shimmer.connect(filter); filter.connect(airGain); airGain.connect(envelope);
      sources.push(shimmer); nodes.push(shimmer,filter,airGain);
    }
    envelope.gain.setValueAtTime(0,started);
    envelope.gain.linearRampToValueAtTime(level,started+attack);
    envelope.connect(spatial);
    spatial.gain.value=mix.gain;
    let panner;
    try { panner=ctx.createStereoPanner?.(); } catch {}
    if(panner) {
      panner.pan.value=mix.pan;
      spatial.connect(panner); panner.connect(this.sfxGain);
      nodes.push(panner);
    } else spatial.connect(this.sfxGain);
    if(this.sfxReverbSend) {
      const send=ctx.createGain();
      send.gain.value=reverbSendFor('recall_channel');
      spatial.connect(send); send.connect(this.sfxReverbSend);
      nodes.push(send);
    }
    const disconnect=()=>{
      for(const node of nodes) node.disconnect();
      if(this.recallVoice===voice) this.recallVoice=null;
    };
    const voice={key:'recall_channel',sources,envelope,spatial,panner,started,level,attack,disconnect};
    let remaining=sources.length;
    for(const source of sources) {
      this.active.add(source);
      source.onended=()=>{
        this.active.delete(source);
        if(--remaining===0) disconnect();
      };
      source.start(started);
    }
    this.recallVoice=voice;
    return true;
  }
  stopRecallChannel(fadeSec=RECALL_FADE_SEC,immediate=false) {
    const voice=this.recallVoice;
    if(!voice) return false;
    this.recallVoice=null;
    const now=this.ctx?.currentTime??0;
    const running=!immediate&&this.ctx?.state==='running';
    const end=running?now+Math.max(.02,fadeSec):now;
    if(running) {
      const param=voice.envelope.gain;
      const level=voice.level*Math.min(1,Math.max(0,(now-voice.started)/voice.attack));
      param.cancelScheduledValues(now);
      param.setValueAtTime(level,now);
      param.linearRampToValueAtTime(0,end);
    }
    for(const source of voice.sources) {
      try { source.stop(end); } catch {}
      if(!running) {
        this.active.delete(source);
        source.onended=null;
      }
    }
    if(!running) voice.disconnect();
    return true;
  }
  _syncRecallChannel(world) {
    const player=world?.player;
    const channeling=!!(player&&!world.paused&&!world.winner&&player.alive!==false&&player.recallTimer>0
      &&this.ctx&&this.ctx.state==='running');
    if(channeling) {
      if(!this.recallVoice) this.startRecallChannel();
    } else if(this.recallVoice) {
      this.stopRecallChannel(RECALL_FADE_SEC);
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
  _uiAudible() {
    return this.ctx?.state==='running'&&!this.muted&&this.masterVolume>0&&this.uiVolume>0;
  }
  tickPlayerBeds(world) {
    const p=world.player;
    if(world.winner || !p?.alive || !(p.hp>0 && p.hp<p.maxHp*.25)) {
      this.beatActor=null;
      return;
    }
    if(world.paused||!this._sfxAudible()) return;
    const {interval,gain}=heartbeatCurve(p.hp/p.maxHp);
    const same=sameBattleAudioActor(this.beatActor,world);
    if(same&&world.time>=this.lastBeat&&world.time<this.lastBeat+interval) return;
    if(!same) this.beatActor=battleAudioActor(world);
    this.lastBeat=world.time;
    this.play('heartbeat',p.team,null,null,undefined,null,gain);
  }
  _tickExecuteCue(world,effects,start) {
    const {player}=world;
    if(player?.heroId!=='assassin'||!player.alive||world.winner) {
      this.executeTargets.clear();
      return;
    }
    for(const id of this.executeTargets) {
      const target=world.getEntity(id);
      // A fog placeholder is not evidence that a target healed above the threshold.
      if(!target?.alive||(!target.hidden&&target.hp>=target.maxHp*EXECUTE_THRESHOLD)) this.executeTargets.delete(id);
    }
    if(!this._sfxAudible()) return;
    for(let i=start;i<effects.length;i++) {
      const fx=effects[i];
      if(fx.kind!=='hit'||fx.sourceId!==player.id) continue;
      const target=world.getEntity(fx.targetId);
      if(target?.type!=='hero'||target.team===player.team||!target.alive||target.visibleTo?.[player.team]===false
        ||!(target.hp>0&&target.hp<target.maxHp*EXECUTE_THRESHOLD)||this.executeTargets.has(target.id)) continue;
      this.executeTargets.add(target.id);
      this.play('execute',player.team);
    }
  }
  _tickBattleMusic(world) {
    const player=world.player, now=world.time;
    if(this.track!=='battle'||world.winner||!player||!Number.isFinite(now)) return;
    if(!sameBattleAudioActor(this.battleMusicActor,world)||now<this.lastBattleMusicTime) {
      this._resetBattleMusic();
      this.battleMusicActor=battleAudioActor(world);
    }
    const previous=this.lastBattleMusicTime??now;
    this.lastBattleMusicTime=now;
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
  // GAP-411 (ref: orig-ref/index.html ET/RT/CT @114399): trigger charge/swing at windup onset when _basicWindup is present.
  _tickBasicWindups(world) {
    for(const [id,entry] of this.chargedWindups) {
      if(world.time>entry.at+.15) this.chargedWindups.delete(id);
    }
    for(const e of world.entities??[]) {
      const windup=e._basicWindup;
      if(!windup||!e.alive||this.basicWindups.has(windup)) continue;
      this.basicWindups.add(windup);
      if(e.type==='hero') {
        const cues=BASIC_SOUNDS[e.heroId];
        if(cues?.charge) {
          this.play(cues.charge,e.team,e,world.player);
          this.chargedWindups.set(e.id,{at:windup.at,audioAt:this.ctx?.currentTime??0,kind:'charge'});
        } else if(cues?.swing) {
          this.play(cues.swing,e.team,e,world.player);
          this.chargedWindups.set(e.id,{at:windup.at,audioAt:this.ctx?.currentTime??0,kind:'swing'});
        }
      } else if(e.type==='monster'&&!(e.range>3)) {
        this.play(MONSTER_SOUNDS.swing,'neutral',e,world.player);
        this.chargedWindups.set(e.id,{at:windup.at,audioAt:this.ctx?.currentTime??0,kind:'swing'});
      }
    }
  }
  _tickReplicatedBasics(world) {
    if (!world.drainCoopAttackCues) return;
    const seen=this.coopBasicCues??=new Set();
    for(const event of world.drainCoopAttackCues()) {
      const owner=world.getEntity(event.sourceId);
      if(!owner||owner.hidden||owner.visibleTo?.[world.player?.team]===false) continue;
      const basic=BASIC_SOUNDS[owner.heroId], monster=owner.type==='monster';
      if(!basic&&!monster) continue; // Minions' authored basics have no cue.
      const ranged=monster ? owner.range>3 : !!basic.fire;
      const target=event.phase==='hit'?world.getEntity(event.targetId):null;
      if(event.phase==='hit'&&(!target||target.hidden||target.visibleTo?.[world.player?.team]===false)) continue;
      const cue=event.phase==='start' ? (monster ? (!ranged&&MONSTER_SOUNDS.swing) : basic.charge||basic.swing)
        : event.phase==='release' ? (monster ? (ranged&&MONSTER_SOUNDS.spit) : basic.fire)
        : monster ? (ranged?MONSTER_SOUNDS.spitHit:MONSTER_SOUNDS.hit) : basic.hit;
      if(!cue) continue;
      const key=event.seq+':'+event.phase;
      if(seen.has(key)) continue;
      seen.add(key);
      if(seen.size>1024) seen.delete(seen.values().next().value);
      const note=event.phase==='release'&&owner.heroId==='mage'?this.strum(owner,world.presentationTime):null;
      this.play(cue,owner.team,target??owner,world.player,undefined,note);
    }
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
      // GAP-151: ranged monsters emit dedicated monster_spit launch & monster_spit_hit arrival cues.
      if(!onlyHero && owner?.type==='monster') {
        this.basicEffects.add(fx);
        this.basicFlights.set(job,(this.ctx?.currentTime??0)+BASIC_PHASE_DELAY_SEC);
        this.play(MONSTER_SOUNDS.spit,'neutral',fx,world.player);
        continue;
      }
      const cues=BASIC_SOUNDS[owner?.heroId];
      if(!cues?.fire || (onlyHero && owner.heroId!==onlyHero)) continue;
      this.basicEffects.add(fx);
      // GAP-411: if windup already fired charge at onset, emit fire immediately on projectile spawn; otherwise stagger by 35ms.
      const charged=this.chargedWindups.get(owner.id);
      const preCharged=!!(charged&&charged.kind==='charge'&&world.time<=charged.at+.15);
      if(preCharged) this.chargedWindups.delete(owner.id);
      const releaseDelay=preCharged?Math.max(0,charged.audioAt+BASIC_IMPACT_GAP_SEC-(this.ctx?.currentTime??0)):BASIC_PHASE_DELAY_SEC;
      this.basicFlights.set(job,(this.ctx?.currentTime??0)+releaseDelay);
      if(!preCharged) this.play(cues.charge,fx.team,fx,world.player);
      const note=owner.heroId==='mage'?this.strum(owner,world.time):null;
      this.play(cues.fire,fx.team,fx,world.player,undefined,note,1,releaseDelay);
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
  _tickMonsterSpawns(world) {
    // GAP-151 (ref: orig-ref/index.html monster_swing @35019): play monster_spawn once per normal camp respawn.
    const spawnedCamps=new Set();
    for(const e of world.entities??[]) {
      if(e.type!=='monster'||!e.alive) continue;
      if(this.seenMonsters.has(e.id)) continue;
      this.seenMonsters.add(e.id);
      if(e.variant==='abyss_drake'||e.variant==='star_colossus') continue;
      const campKey=e.campId??e.id;
      if(spawnedCamps.has(campKey)) continue;
      spawnedCamps.add(campKey);
      this.play(MONSTER_SOUNDS.spawn,'neutral',e,world.player);
    }
  }
  _tickSkillPhases(world,effects,start) {
    // GAP-154: wire missing hero skill phase effects (cast/dash/flight/well/slash/hit) in tickBattleSounds.
    const player=world.player;
    for(const job of world._pending??[]) {
      if(job.kind!=='skill_hit'||this.skillHits.has(job)) continue;
      const src=world.getEntity?.(job.sourceId);
      if(src?.heroId==='fighter'&&job.fan) this.skillHits.set(job,'fx_fighter_s1_hit');
      else if(src?.heroId==='mage'&&job.line) this.skillHits.set(job,'fx_mage_s1_hit');
    }
    for(const [job,cue] of this.skillHits) {
      if(job.at>world.time+1e-8) continue;
      this.skillHits.delete(job);
      for(let i=start;i<effects.length;i++) {
        const fx=effects[i];
        if(fx.kind==='hit'&&fx.sourceId===job.sourceId&&fx.targetId===job.targetId&&!this.skillEffects.has(fx)) {
          this.skillEffects.add(fx);
          this.play(cue,fx.team??world.getEntity?.(job.sourceId)?.team??'blue',fx,player);
          break;
        }
      }
    }
    for(let i=start;i<effects.length;i++) {
      const fx=effects[i];
      if(this.skillEffects.has(fx)) continue;
      let cue=null;
      if(fx.vfx==='tank_s2_burst') cue='fx_tank_s2_burst';
      else if(fx.vfx==='tank_ult_leap') cue='fx_tank_ult_leap';
      else if(fx.vfx==='fighter_s1_slash') cue='fx_fighter_s1_slash';
      else if(fx.vfx==='mage_s1_wave') cue='fx_mage_s1_wave';
      else if(fx.vfx==='mage_s2_well') cue='fx_mage_s2_well';
      else if(fx.vfx==='marksman_s1_arrow') cue='fx_marksman_s1_arrow';
      else if(fx.vfx==='assassin_s2_dagger'&&fx.bladeIdx===0) cue='fx_assassin_s2_dagger';
      else if(fx.kind==='cast'&&!fx.zone) {
        if(fx.heroId==='tank'&&fx.slot===0&&fx.impactRadius) cue='fx_tank_s1_dash';
        else if(fx.heroId==='fighter'&&fx.slot===1) cue='fx_fighter_s2_dash';
        else if(fx.heroId==='marksman'&&fx.slot===1&&fx.dashSpeed) cue='fx_marksman_s2_roll';
        else if(fx.heroId==='assassin'&&fx.slot===0) cue='fx_assassin_s1_dash';
        else if(fx.heroId==='assassin'&&fx.slot===2&&fx.vanish) cue='fx_assassin_ult_vanish';
      }
      if(!cue) continue;
      this.skillEffects.add(fx);
      this.play(cue,fx.team??'blue',fx,player);
    }
  }
  // GAP-545: orig-ref/index.html handleEvents damage @122442 (brief).
  // World._damage records successful hero skill hits in the per-step shake queue.
  // Read it without draining; mage resonance appends another shake for the same hit.
  playPlayerSkillHits(world) {
    const player=world?.player;
    if(!player||world.paused) return;
    const targets=new Set();
    for(const hit of world.hitShakes??[]) {
      if(hit.kind!=='skill'||hit.sourceId!==player.id||this.skillConfirmations.has(hit)) continue;
      this.skillConfirmations.add(hit);
      const target=world.getEntity?.(hit.targetId);
      if(target?.type!=='hero'||target.team===player.team||target.visibleTo?.[player.team]!==true||target.invisibleTimer>0||targets.has(target.id)) continue;
      targets.add(target.id);
      this.play('skill_hit',player.team);
    }
  }
  _playPlayerHealthSounds(world) {
    const events=world.playerHealthEvents, player=world.player;
    if(!events?.length||!player) return;
    let hurt=0, heal=false;
    for(const event of events) {
      if(this.playerHealthSeen.has(event)) continue;
      this.playerHealthSeen.add(event);
      if(event.kind==='hurt') hurt=Math.max(hurt,event.amount/event.maxHp);
      else if(event.kind==='heal') heal=true;
    }
    // GAP-544: strongest actual loss, not a sum of simultaneous small hits.
    // The existing variation slot carries intensity for the light synthesis.
    if(hurt>=.1) this.play('player_hurt_heavy',player.team,null,null,undefined,null,Math.min(1,.7+hurt*1.5));
    else if(hurt>=.008) this.play('player_hurt',player.team,null,null,undefined,Math.min(1,hurt*10),Math.min(1,.55+hurt*4));
    if(heal) this.play('fx_heal',player.team,null,null,undefined,null,.8);
  }
  tickBattleSounds(world) {
    if(!sameBattleAudioActor(this.soundActor,world)||world.time<this.lastSoundTime) {
      if(this.soundActor) this._resetCombatMix();
      this.soundActor=battleAudioActor(world);
      this.beatActor=null;
      this.basicFlights.clear();
      this.coopBasicCues?.clear();
      this.chargedWindups.clear();
      this.skillHits.clear();
      this.seenMonsters.clear();
      this.executeTargets.clear();
      this.lastObjectiveEvent=0;
      this.last.delete('player_hurt');
      this.last.delete('fx_heal');
    }
    this.lastSoundTime=world.time;
    this._tickBattleMusic(world);
    this.tickPlayerBeds(world);
    this._syncDrakeBreath(world);
    this._syncRecallChannel(world);
    if(world.paused) return;
    this._playPlayerHealthSounds(world);
    this.playBattleEvents(world);
    this._tickMonsterSpawns(world);
    this._tickBasicWindups(world);
    this.playBasicLaunches(world);
    this._tickReplicatedBasics(world);
    const effects=world.effects;
    let start=effects.length;
    while(start && effects[start-1].life===effects[start-1].maxLife) start--;
    this._tickExecuteCue(world,effects,start);
    this._tickSkillPhases(world,effects,start);
    const impact=(owner,fx,delay)=>{
      this.basicEffects.add(fx);
      const cue=owner.type==='monster'
        ?(owner.range>3?MONSTER_SOUNDS.spitHit:MONSTER_SOUNDS.hit)
        :BASIC_SOUNDS[owner.heroId].hit;
      this.play(cue,owner.team,fx,world.player,undefined,null,1,delay);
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
      if(slash.kind!=='slash' || slash.vfx || this.basicEffects.has(slash) ||
         slash.atkSeq!==undefined&&world.drainCoopAttackCues) continue;
      const owner=world.entities.find(e=>e.team===slash.team && (BASIC_SOUNDS[e.heroId]?.swing||e.type==='monster') &&
        (slash.sourceId != null ? e.id === slash.sourceId : e.attackFlash===slash.maxLife && e.facing===slash.facing && Math.hypot(e.x-slash.x,e.y-slash.y)<1));
      if(!owner) continue;
      this.basicEffects.add(slash);
      // GAP-411: if windup already played swing at onset, play hit directly at actual impact timestamp without replaying swing.
      const swung=this.chargedWindups.get(owner.id);
      const preSwung=!!(swung&&swung.kind==='swing'&&world.time<=swung.at+.15);
      if(preSwung) this.chargedWindups.delete(owner.id);
      const swingCue=owner.type==='monster'?MONSTER_SOUNDS.swing:BASIC_SOUNDS[owner.heroId].swing;
      if(!preSwung) this.play(swingCue,owner.team,slash,world.player);
      const hitDelay=preSwung?Math.max(0,swung.audioAt+BASIC_IMPACT_GAP_SEC-(this.ctx?.currentTime??0)):BASIC_PHASE_DELAY_SEC;
      for(let k=start;k<i;k++) {
        const fx=effects[k];
        if(fx.kind==='hit' && fx.sourceId===owner.id && fx.x===slash.toX && fx.y===slash.toY && !this.basicEffects.has(fx)) {
          // Swing and damage share a simulation tick when no windup occurred; stagger fallback by 35ms.
          impact(owner,fx,hitDelay);
          break;
        }
      }
    }
    this.playPlayerSkillHits(world);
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
  /** Effect names: ui, start, attack, cast, hit, hit_physical, hit_magic, hit_crit, cast_<hero>_<slot>, fx_*, monster_*, recall_channel, kill, death, tower, victory, defeat, recall, purchase and ann_* cues. */
  play(name,team='blue',position=null,listener=null,range=position?.soundRange??soundRange(name),strumIndex=null,gain=1,delaySec=0) {
    if(this.disposed) return false;
    if(this.track==='battle'&&(name==='victory'||name==='defeat')) this.setTrack(name);
    let key=resolveFxKey(name);
    if(typeof key==='string'&&key.startsWith('cast_')) {
      const m=key.match(/^cast_([a-z]+)_([a-z0-9]+)$/);
      if(m) {
        key=skillSoundName(m[1],m[2]);
        if(key==='cast') return false; // malformed typed cast is not the explicit generic cue
      }
    }
    if(!PLAYABLE_CUES.has(key)) return false;
    const cueBus=busForKey(key);
    const audible=cueBus==='ui'||cueBus==='announce'?this._uiAudible():this._sfxAudible();
    if(!this.ctx||this.ctx.state!=='running'||!(gain>0)) return false;
    const floor=OBJECTIVE_SOUND_FLOORS.get(key)??OBJECTIVE_SOUND_FLOORS.get(name)??0;
    const spatial=position&&listener?locate(position.x-listener.x,position.y-listener.y,range,floor):null;
    if(spatial && !(spatial.gain>.004)) return false;
    const now=this.ctx.currentTime;
    const strummed=(key==='attack'||key==='atk_xingli_fire') && strumIndex!==null;
    const family=combatGroup(key);
    const onset=now+delaySec;
    // Use audible onset and world-space proximity for overlapping skill cues.
    const positionedSkill=spatial&&(family==='cast'||SKILL_IMPACTS.has(key));
    const cooldownKey=key==='player_hurt_heavy'?'player_hurt':key;
    const defaultCooldown=cueBus==='announce'?ANNOUNCE_BUS_SPEC.gap:(EFFECT_COOLDOWNS.get(cooldownKey)??.08);
    const cooldown=floor||strummed||positionedSkill?0:defaultCooldown;
    if(cooldown&&now<(this.last.get(cooldownKey)??-Infinity)+cooldown) {
      this.stats.throttled++;
      return false;
    }
    let recent;
    if(positionedSkill) {
      recent=(this.recentSkills.get(key)??[]).filter(cue=>now<cue.onset+SKILL_MERGE_WINDOW_SEC);
      if(recent.some(cue=>onset<cue.onset+SKILL_MERGE_WINDOW_SEC
        &&cue.onset<onset+SKILL_MERGE_WINDOW_SEC
        &&Math.hypot(position.x-cue.x,position.y-cue.y)<=SKILL_MERGE_RADIUS)) {
        this.stats.throttled++;
        return false;
      }
    }
    const foreground=FOREGROUND_CUES.has(key)||(typeof key==='string'&&key.startsWith('ann_'));
    const group=foreground?null:(strummed?'release':family);
    if(group) {
      gain*=this._combatBurstGain(group,now);
      if(!gain) {
        this.stats.throttled++;
        return false;
      }
    }
    // GAP-543: orig-ref Ny.play @94893 consumes eligible cues even at zero gain.
    // Keep GAP-493's false return for silent cues (the announcement queue must
    // not reserve an audible slot); consume cooldown/merge without silent nodes.
    if(!audible){
      if(cooldown)this.last.set(cooldownKey,now);
      if(recent){recent.push({x:position.x,y:position.y,onset});this.recentSkills.set(key,recent);}
      return false;
    }
    // GAP-138/139: enforce per-key poly cap and global ZS=28 voice pool with prio stealing.
    const voice=this._acquireVoice(key,now,voicePriorityFor(key));
    if(!voice) return false;
    if(cooldown) this.last.set(cooldownKey,now);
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
    const v=announceVariant(key,team);
    const pitch=strummed?1:resolvePitch(key,team,this.jitterRandom());
    const combatInput=group
      ? (group==='cast'||group==='impact'?this.combatCompressor:this.routineGain)
      : null;
    const spatialChain=spatial?spatialInput(this.ctx,combatInput||this._busGain(cueBus)||this.master,spatial):null;
    const input=spatialChain?spatialChain.input:combatInput;
    if(spatialChain) voice.nodes.push(...spatialChain.nodes);
    // GAP-132: per-cue reverb send tap when Convolver bus is active.
    const sendLevel=reverbSendFor(key);
    let cueSend=null;
    if(this.reverb&&this.sfxReverbSend&&sendLevel>0&&typeof this.ctx.createGain==='function') {
      cueSend=this.ctx.createGain();
      cueSend.gain.value=sendLevel*(spatial?spatial.gain:1);
      cueSend.connect(this.sfxReverbSend);
      voice.send=cueSend;
    }
    // GAP-540: L1.noise @18203 (brief): both filter endpoints follow the same pitch multiplier as the tones.
    const trackEnd=(delay,dur)=>{ voice.endAt=Math.max(voice.endAt,onset+delay+dur+.02); };
    const noise=(duration,level,cutoff,delay=0,type='lowpass',endCutoff=null,color='white',opts=null)=>{
      trackEnd(delay,duration);
      if(opts) {
        this._noise(duration,level*gain,cutoff*pitch,delaySec+delay,cueBus,type,input,endCutoff?endCutoff*pitch:null,color,opts);
      } else if(endCutoff!==null||color!=='white') {
        this._noise(duration,level*gain,cutoff*pitch,delaySec+delay,cueBus,type,input,endCutoff?endCutoff*pitch:null,color);
      } else {
        this._noise(duration,level*gain,cutoff*pitch,delaySec+delay,cueBus,type,input);
      }
    };
    const tone=(f,d,t,v,delay=0,end=null,opts=null)=>{
      trackEnd(delay,d);
      const level=variantLevel(key,team,f,t,v)*gain;
      if(level>0) {
        if(opts) this._tone(f*pitch,d,t,level,delaySec+delay,end?end*pitch:null,cueBus,input,opts);
        else this._tone(f*pitch,d,t,level,delaySec+delay,end?end*pitch:null,cueBus,input);
      }
      if(variant&&t==='triangle') this._tone(f*pitch/2,d,'sine',v*.35*gain,delaySec+delay,end?end*pitch/2:null,cueBus,input);
    };
    const pluck=(f,d,v,delay=0,end=null)=>{
      tone(f,d,'triangle',v,delay,end);
      tone(f*2,d*.45,'sine',v*.32,delay,end?end*2:null);
    };
    const ring=(f,d,v,delay=0,ratios)=>{
      trackEnd(delay,d);
      this._ring(f*pitch,d,v*gain,delaySec+delay,ratios,cueBus,input);
    };
    const horn=(f,d,v,delay=0,end=null)=>{
      trackEnd(delay,d);
      this._horn(f*pitch,d,v*gain,delaySec+delay,end?end*pitch:null,cueBus,input);
    };
    const bell=(f,d,v,delay=0)=>{
      trackEnd(delay,d);
      this._bell(f*pitch,d,v*gain,delaySec+delay,cueBus,input);
    };
    const timp=(f,d,v,delay=0,end=null)=>{
      trackEnd(delay,d);
      this._timp(f*pitch,d,v*gain,delaySec+delay,end?end*pitch:null,cueBus,input);
    };
    const cym=(d,v,cutoff=5200,delay=0)=>{
      trackEnd(delay,d);
      this._cym(d,v*gain,cutoff*pitch,delaySec+delay,cueBus,input);
    };
    const chord=(freqs,d,t='triangle',v=.1,delay=0,stagger=.025)=>{
      trackEnd(delay+freqs.length*stagger,d);
      this._chord(freqs.map(n=>n*pitch),d,t,v*gain,delaySec+delay,stagger,cueBus,input);
    };
    const fm=(c,m,idx,d,v,delay=0,end=null)=>{
      trackEnd(delay,d);
      this._fm(c*pitch,m*pitch,idx,d,v*gain,delaySec+delay,end?end*pitch:null,cueBus,input);
    };
    this._currentVoice=voice;
    this._currentSend=cueSend;
    try {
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
      case 'skill_hit':
        tone(1046.5,.055,'sine',.105,0,1396.91); tone(1567.98,.075,'triangle',.055,.025,2093); break;
      case 'player_hurt': {
        const intensity=clampVolume(strumIndex,0);
        tone(205-55*intensity,.08,'triangle',.17,0,108-30*intensity);
        noise(.05,.075,2350-850*intensity,0,'bandpass'); break;
      }
      case 'player_hurt_heavy':
        tone(96,.14,'triangle',.24,0,42); tone(62,.13,'sine',.15,0,35);
        // Keep the two bass voices; reuse the noise slot for a short, wider mid-band attack.
        noise(.085,.115,2100,0,'bandpass',1250,'white',{q:.45}); break;
      case 'fx_heal':
        tone(523.25,.12,'sine',.13); tone(659.25,.12,'sine',.105,.04); tone(783.99,.14,'triangle',.075,.08); break;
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
      // GAP-154: additional per-hero skill phase cues (cast/dash/flight/burst/slash/hit/vanish).
      case 'fx_tank_s1_dash':
        timp(116,.18,.14,0,62); noise(.2,.09,1100,0,'bandpass',540,'brown'); break;
      case 'fx_tank_s2_burst':
        timp(104,.28,.16,0,48); ring(392,.36,.08,.02); noise(.16,.08,1400,0,'lowpass',480,'brown'); break;
      case 'fx_tank_ult_leap':
        horn(146.83,.32,.1,0,220); noise(.28,.09,900,0,'bandpass',2200,'brown'); break;
      case 'fx_fighter_s1_slash':
        fm(180,310,160,.2,.12,0,78); noise(.24,.12,2400,0,'bandpass',900); break;
      case 'fx_fighter_s1_hit':
        timp(136,.22,.19,0,52); ring(640,.14,.055,.01); noise(.11,.1,2200,0,'bandpass',800); break;
      case 'fx_fighter_s2_dash':
        tone(148,.16,'triangle',.13,0,240); noise(.22,.1,1900,0,'bandpass',3200); break;
      case 'fx_fighter_s2_hit':
        timp(160,.18,.16,0,66); noise(.09,.095,2600,0,'highpass'); break;
      case 'fx_mage_s1_wave':
        bell(880,.28,.075,0); noise(.22,.055,3400,0,'bandpass',1800); break;
      case 'fx_mage_s1_hit':
        ring(1174.66,.26,.08,0); tone(587.33,.18,'sine',.1,0,880); noise(.1,.05,3600,0,'bandpass'); break;
      case 'fx_mage_s2_well':
        chord([392,523.25,659.25],.42,'sine',.065,0,.04); noise(.26,.04,2400,.02,'bandpass',1200); break;
      case 'fx_marksman_s1_arrow':
        fm(920,460,220,.16,.075,0,420); noise(.18,.085,4200,0,'highpass',2000); break;
      case 'fx_marksman_s2_roll':
        tone(340,.14,'triangle',.09,0,520); noise(.16,.08,2100,0,'bandpass',950); break;
      case 'fx_assassin_s1_dash':
        fm(420,980,260,.15,.085,0,180); noise(.16,.09,3600,0,'highpass',1800); break;
      case 'fx_assassin_s1_hit':
        ring(2200,.14,.06,0); tone(210,.12,'triangle',.14,0,82); noise(.06,.085,4200,0,'highpass'); break;
      case 'fx_assassin_s2_dagger':
        ring(2850,.13,.05,0); noise(.12,.075,4600,0,'highpass',2200); break;
      case 'fx_assassin_ult_vanish':
        fm(240,115,140,.26,.1,0,90); noise(.28,.07,2600,0,'bandpass',700,'brown'); break;
      // GAP-146 (ref: orig-ref/index.html fx_drake_breath @79496 & fx_drake_breath_warn): drake breath telegraph & blast.
      case 'fx_drake_breath_warn':
        horn(98,.75,.15,0,146.83); fm(120,58,95,.65,.11,.05,190);
        noise(.7,.09,620,0,'bandpass',1800,'brown'); break;
      case 'fx_drake_breath':
        timp(74,.48,.2,0,42); horn(82.41,.68,.13,.04,65.41);
        noise(.72,.15,1400,0,'bandpass',650,'brown');
        noise(.5,.07,3200,.04,'highpass',1400); break;
      // GAP-147 (ref: orig-ref/index.html recall_channel @90673): recall channel harmonic shimmer.
      case 'recall_channel':
        chord([261.63,392,523.25],.75,'sine',.075,0,.05);
        bell(783.99,.6,.05,.08);
        noise(.45,.035,2400,0,'bandpass',3200); break;
      // GAP-151 (ref: orig-ref/index.html monster_swing @35019): 5 dedicated monster combat & respawn cues.
      case 'monster_swing':
        tone(145,.15,'triangle',.12,0,58);
        noise(.16,.095,1150,0,'lowpass',480,'brown'); break;
      case 'monster_hit':
        timp(118,.2,.17,0,44);
        noise(.085,.095,1450,0,'lowpass',520,'brown'); break;
      case 'monster_spit':
        fm(520,240,180,.14,.1,0,260);
        noise(.12,.075,2600,0,'bandpass',1200); break;
      case 'monster_spit_hit':
        tone(290,.12,'sine',.13,0,110);
        noise(.11,.09,1900,0,'bandpass',750); break;
      case 'monster_spawn':
        timp(88,.34,.14,0,52);
        tone(176,.32,'triangle',.07,.04,132);
        noise(.24,.065,880,.02,'lowpass',360,'brown'); break;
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
      // GAP-276 (ref: orig-ref/index.html @129500/@117000, ann_first_blood @23819): explicit v=0/1 timbre variants across all 13 IT whitelist announcements.
      case 'ann_first_blood':
        tone(440,.14,'triangle',.16,0,659.25); tone(880,.36,'triangle',.15,.08);
        tone(1318.5,.32,'sine',.09,.22); tone(146.83,.34,'sine',.2); noise(.065,.06,2800);
        if(!v) { ring(880,.38,.055,.14); cym(.24,.035,4800,.08); }
        else { tone(98,.38,'sine',.14,.04,73.42); }
        break;
      case 'ann_double_kill':
        tone(130.81,.16,'sine',.12,0,98); noise(.055,.05,2200,0,'bandpass');
        tone(523.25,.16,'triangle',.14,.045); tone(659.25,.38,'triangle',.16,.16);
        tone(1046.5,.3,'sine',.08,.24);
        if(!v) ring(1046.5,.28,.045,.2);
        else tone(98,.26,'sine',.11,.12,82.41);
        break;
      case 'ann_triple_kill':
        tone(130.81,.22,'sine',.14,0,98);
        [523.25,659.25,783.99].forEach((n,i)=>tone(n,i===2?.46:.17,'triangle',.15,i*.105));
        tone(1567.98,.34,'sine',.07,.22); noise(.11,.05,3200,.2);
        if(!v) bell(783.99,.42,.055,.21);
        else horn(196,.38,.055,.18,164.81);
        break;
      case 'ann_quadra_kill':
        tone(130.81,.25,'sine',.15,0,98);
        [440,554.37,659.25,880].forEach((n,i)=>tone(n,i===3?.62:.18,'triangle',.15,i*.1));
        tone(146.83,.58,'sine',.21,.28); tone(1318.5,.45,'sine',.08,.31); noise(.16,.065,2800,.29);
        if(!v) { ring(1318.5,.42,.05,.3); horn(440,.42,.06,.28); }
        else horn(220,.48,.075,.28,185);
        break;
      case 'ann_penta_kill':
        timp(110,.32,.17,0,82.41);
        [440,554.37,659.25,880,1108.73].forEach((n,i)=>tone(n,i===4?.95:.2,'triangle',.16,i*.1));
        chord([220,329.63,440,659.25],1.15,'sine',.11,.4,.03);
        tone(110,.9,'sine',.23,.4);
        if(!v) { bell(1760,.65,.07,.46); cym(.4,.075,3400,.4); }
        else { horn(164.81,.75,.09,.4,130.81); noise(.35,.07,900,.4,'lowpass',320,'brown'); }
        break;
      case 'ann_killing_spree':
        tone(146.83,.18,'sine',.11,0,110); noise(.055,.04,2300,0,'bandpass');
        [587.33,587.33,739.99].forEach((n,i)=>tone(n,i===2?.4:.13,'triangle',.13,i*.11));
        tone(293.66,.35,'sine',.14,.22);
        if(!v) ring(1174.66,.3,.045,.22);
        else timp(110,.3,.12,.18,82.41);
        break;
      case 'ann_unstoppable':
        tone(110,.22,'sine',.13,0,82.41); noise(.07,.045,2300,0,'bandpass');
        [587.33,659.25,739.99,880].forEach((n,i)=>tone(n,i===3?.55:.15,'triangle',.145,i*.095));
        tone(220,.5,'sine',.18,.28); tone(1318.5,.35,'sine',.07,.3);
        if(!v) bell(1318.5,.36,.05,.28);
        else horn(196,.42,.065,.26,164.81);
        break;
      case 'ann_legendary':
        timp(110,.28,.15,0,82.41);
        [523.25,659.25,783.99,987.77,1046.5].forEach((n,i)=>tone(n,i===4?.85:.18,'triangle',.15,i*.095));
        tone(130.81,.85,'sine',.21,.36);
        if(!v) { bell(1567.98,.52,.065,.38); ring(2093,.48,.05,.45); cym(.3,.06,3000,.36); }
        else { horn(146.83,.72,.085,.34,110); noise(.32,.07,850,.36,'lowpass',280,'brown'); }
        break;
      case 'ann_shutdown':
        tone(783.99,.18,'triangle',.15,0,659.25); tone(523.25,.45,'triangle',.15,.12,392);
        timp(130.81,.42,.2,.12,98); noise(.14,.09,1800,.06,'lowpass',720,'brown');
        if(!v) ring(1046.5,.28,.045,.08);
        else horn(146.83,.38,.06,.12,110);
        break;
      case 'ann_ace':
        [146.83,146.83,220].forEach((n,i)=>tone(n,i===2?1.25:.26,'triangle',.15,i*.22));
        chord([110,164.81,220,329.63],1.45,'sine',.13,.42,.04);
        tone(73.42,1.5,'sine',.25,0,65.41); noise(.45,.12,620,.38,'lowpass',240,'brown');
        if(!v) { ring(880,.7,.055,.45); horn(220,.95,.09,.42); }
        else horn(146.83,1.05,.1,.42,110);
        break;
      case 'ann_tower_destroyed':
        timp(92,.33,.135,0,55); noise(.085,.05,850,0,'bandpass');
        tone(246.94,.24,'triangle',.13,.11); tone(369.99,.62,'triangle',.14,.32);
        if(!v) { horn(246.94,.42,.065,.18,220); bell(987.77,.42,.045,.36); }
        else horn(185,.48,.075,.18,146.83);
        tone(493.88,.48,'sine',.075,.39); noise(.30,.04,480,.24,'lowpass',220,'brown'); break;
      case 'ann_match_start':
        [293.66,440,587.33,880].forEach((n,i)=>tone(n,i===3?.85:.24,'triangle',.14,i*.13));
        horn(293.66,.65,.075,.14);
        tone(146.83,.95,'sine',.2,0); bell(1174.66,.55,.06,.4); noise(.18,.06,2400,.38); break;
      case 'ann_minions_spawn':
        [392,392,523.25].forEach((n,i)=>tone(n,i===2?.44:.12,'triangle',.125,i*.11));
        tone(196,.42,'sine',.14,.22); break;
      case 'ann_super_minions':
        [220,261.63,329.63].forEach((n,i)=>tone(n,i===2?.62:.19,'triangle',.14,i*.14));
        if(!v) { horn(164.81,.55,.07,.14); ring(659.25,.42,.045,.28); }
        else horn(130.81,.62,.08,.14,110);
        tone(110,.7,'sine',.22,0,98); noise(.16,.07,1100,.26,'lowpass',480,'brown'); break;
      case 'epic_roar':
        tone(76,.7,'triangle',.16,0,48); horn(76,.72,.14,0,48);
        noise(.52,.11,860,0,'bandpass',380,'brown'); break;
      case 'epic_fall':
        timp(68,.62,.23,0,33); noise(.4,.14,560,0,'lowpass',220,'brown'); break;
      case 'core_destroyed':
        timp(104,.66,.2,0,37); horn(98,.75,.1,.08,49);
        noise(.54,.14,1050,0,'lowpass',320,'brown');
        noise(.34,.09,2200,.085,'bandpass'); break;
      case 'ann_epic_spawn':
        horn(98,1.15,.12,0,130.81);
        tone(98,1.15,'sine',.24,0,130.81); tone(233.08,.75,'triangle',.12,.16,293.66);
        tone(349.23,.85,'sine',.11,.36,392); noise(.42,.085,900,.08,'lowpass',380,'brown'); break;
      case 'ann_epic_slain':
        [329.63,440,554.37,659.25].forEach((n,i)=>tone(n,i===3?.78:.17,'triangle',.15,i*.09));
        tone(164.81,.85,'sine',.22,.24);
        if(!v) { bell(1318.5,.5,.07,.3); cym(.26,.07,2600,.26); }
        else { horn(164.81,.65,.08,.24,130.81); noise(.28,.065,800,.26,'lowpass',300,'brown'); }
        break;
      case 'ann_victory':
        timp(110,.38,.24,0,82.41);
        chord([329.63,493.88,659.25,987.77],.46,'triangle',.15,0,.035);
        bell(1318.51,.42,.09,.12); cym(.24,.08,3800,0); break;
      case 'ann_defeat':
        timp(98,.52,.26,0,49);
        horn(164.81,.55,.09,.1,130.81);
        tone(220,.38,'triangle',.15,0,185);
        tone(164.81,.55,'triangle',.14,.14,130.81);
        noise(.32,.11,760,0,'lowpass',280,'brown'); break;

    }
    return true;
    } finally {
      this._currentVoice=null;
      this._currentSend=null;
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
        // GAP-431: orig-ref/index.html lT @~101300 uses the full pad duration.
        const padDur=isLast?s*4:s*8;
        chord.pad.forEach((n,i)=>this._tone(midiToFreq(n),padDur,'triangle',.052*fade,delay+i*.015,null,'music'));
        this._tone(midiToFreq(chord.bass),s*7,'triangle',.16*fade,delay,null,'music');
      }
      if(isLast&&r===4) {
        TURNAROUND_PAD.forEach((n,i)=>this._tone(midiToFreq(n),s*4,'triangle',.052*fade,delay+i*.015,null,'music'));
      }
      if(r===4&&bar%2===1&&!isLast) {
        this._tone(midiToFreq(chord.bass+7),s*3,'triangle',.08*fade,delay,null,'music');
      }
      if(!(cycle%4===2&&bar<4)) {
        for(const note of MELODY_BY_STEP[pos]) {
          const dur=note[2]*s;
          if(cycle%2===0) this._tone(midiToFreq(note[1]),Math.max(1.6,dur*1.5),'triangle',note[3]*.08*fade,delay,null,'music');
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
        const offset=this._rand()*s*.6;
        const vel=.024+this._rand()*.02;
        this._tone(midiToFreq(starMidi),1.3,'sine',vel*fade,delay+offset,null,'music');
      }
      return;
    }
    // Battle track: 108 BPM sixteenth-note grid (16 steps/bar, 256 steps/cycle)
    // GAP-436: orig-ref/index.html gT u() adds (rnd-.5)*.006 to rhythmic voices.
    // Never request an onset before AudioContext.currentTime when the pump is late.
    const humanized=()=>Math.max(0,delay+(this._rand()-.5)*.006);
    const cycle=Math.floor(step/256), pos=step%256, bar=pos>>4, r=pos&15;
    const chord=BATTLE_HARMONY[bar];
    const explore=name=>this._musicChannel(name,this.explorationGain);
    const combat=name=>this._musicChannel(name,this.battleLayerGain);
    this.musicBar=bar;
    if(r===0&&chord.hold>0) {
      const padDur=s*16*chord.hold;
      chord.pad.forEach((n,i)=>this._tone(midiToFreq(n),padDur,'triangle',.048*fade,delay+i*.01,null,'music',explore('ePad')));
      this._tone(midiToFreq(chord.bass),padDur*.85,'triangle',.17*fade,delay,null,'music',explore('eBass'));
    }
    if(r===14&&(bar===15||BATTLE_HARMONY[bar+1].hold>0)) {
      this._tone(midiToFreq(chord.bass+12),s*1.6,'triangle',.08*fade,delay,null,'music',explore('eBass'));
    }
    for(const note of BATTLE_MELODY_BY_STEP[pos]) {
      const dur=note[2]*s;
      if(cycle%2===0) this._tone(midiToFreq(note[1]),Math.max(.55,dur*1.15),'triangle',note[3]*.075*fade,delay,null,'music',explore('eMelody'));
      else this._tone(midiToFreq(note[1]-12),dur*.92,'sine',note[3]*.09*fade,delay,null,'music',explore('eMelody'));
    }
    if((r&1)===0&&(cycle>0||bar>=4)) {
      const index=BATTLE_ARP_PATTERN[((r>>1)+(bar%2)*4)&7];
      const vel=r%4===0?.55:.38;
      this._tone(midiToFreq(chord.pad[index]+12),.28,'triangle',vel*.105*fade,humanized(),null,'music',explore('eArp'));
    }
    // Keep the established rhythmic grid and add independently voiced combat
    // accents. The combat-layer gain controls all of these voices and sends.
    if(r%4===0) {
      this._tone(150,.18,'sine',.22*fade,humanized(),50,'music',combat('cDrum'));
    }
    if(r===4||r===12) {
      const snareDelay=humanized();
      this._noise(.12,.11*fade,1600,snareDelay,'music','bandpass',combat('cSnare'));
      this._tone(195,.075,'triangle',.075*fade,snareDelay,125,'music',combat('cSnare'));
    }
    if(r%4===2) {
      this._noise(.045,.052*fade,7000,humanized(),'music','highpass',combat('cHat'));
    } else if(r%4===0) {
      this._noise(.032,.034*fade,7000,humanized(),'music','highpass',combat('cHat'));
    } else if(r===7||r===15) {
      this._noise(.03,.022*fade,7500,humanized(),'music','highpass',combat('cHat'));
    }
    if(r===2||r===6||r===10||r===14) {
      const bass=chord.bass+(r===6||r===14?12:0);
      this._tone(midiToFreq(bass),s*1.5,'triangle',.14*fade,humanized(),null,'music',combat('cBass'));
    }
    if(r===8) {
      this._tone(midiToFreq(chord.pad[2]),s*6,'triangle',.035*fade,delay,null,'music',combat('cStr'));
      this._tone(midiToFreq(chord.pad[3]),s*6,'triangle',.035*fade,delay,null,'music',combat('cStr'));
    }
    if(r===6||r===10) {
      this._tone(midiToFreq(chord.pad[r===6?1:2]+12),s*2,'triangle',.085*fade,humanized(),null,'music',combat('cBrass'));
    }
    if(r===10) this._tone(midiToFreq(chord.bass-12),s*4,'sine',.12*fade,delay,null,'music',combat('cLow'));
    // A distinct four-hit tom roll leads into the next eight-bar phrase.
    if((bar===7||bar===15)&&r>=12) {
      const pitch=120+(r-12)*23;
      this._tone(pitch,.10,'sine',(.085+(r-12)*.015)*fade,humanized(),pitch*.65,'music',combat('cDrum'));
    }
  }
  /** Audio-clock pump; the render-loop call remains a compatible, idempotent entry point. */
  update() {
    if(this.disposed||!this.ctx||this.ctx.state!=='running') return;
    const now=this.ctx.currentTime;
    this.sweep(now);
    if(!this.musicEnabled) return;
    // GAP-542: DT.pump @117484 (brief) advances the clock with zero master gain.
    // Keep the existing no-synthesis behavior while silent, not the frozen phase.
    const audible=!this.muted&&this.masterVolume>0&&this.musicVolume>0;
    const s=this.stepDur();
    const {score,stepsPerBar}=TRACK_CONFIG[this.track];
    const bars=this.track==='battle'?BATTLE_HARMONY.length:CHORD_PROGRESSION.length;
    if(score&&this.musicStep>=score.length) return;
    if(this.nextMusic<=0) this.nextMusic=now;
    else if(this.nextMusic<now-MUSIC_LATE_SKIP_SEC) {
      // GAP-434: fm.schedule @100714 (brief): skip expired grid steps, never replay a backlog.
      // Treat floating-point roundoff at an exact grid boundary as the boundary itself.
      const elapsed=(now-this.nextMusic)/s;
      const nearest=Math.round(elapsed);
      const gridTime=this.nextMusic+nearest*s;
      const roundoff=Number.EPSILON*Math.max(1,Math.abs(now),Math.abs(gridTime))*8;
      const missed=Math.abs(gridTime-now)<=roundoff?nearest:Math.ceil(elapsed);
      const skipped=score?Math.min(missed,score.length-this.musicStep):missed;
      this.nextMusic+=skipped*s;
      this.musicStep+=skipped;
      if(!score) this.musicBar=Math.floor((this.musicStep-1)/stepsPerBar)%bars;
    }
    let guard=0;
    while(this.nextMusic<now+LOOKAHEAD_SEC&&guard++<8&&(!score||this.musicStep<score.length)) {
      if(audible) this._stepMusic(this.musicStep,this.nextMusic,s,now);
      else if(!score) this.musicBar=Math.floor(this.musicStep/stepsPerBar)%bars;
      this.nextMusic+=s;
      this.musicStep++;
    }
  }
  /** Stops scheduled effects without closing the reusable audio context. */
  stop() {
    this._stopMusicPump();
    this.voice?.stop();
    this.syncAreaSounds(null);
    this._resetCombatMix();
    this.executeTargets.clear();
    this.skillHits.clear();
    this.chargedWindups.clear();
    this.seenMonsters.clear();
    this.beatActor=null;
    for(const voice of this.voices) voice.stop(this.ctx?.currentTime??0);
    this.voices.clear();
    for(const source of this.active) { try { source.stop(); } catch {} }
    this.active.clear(); this.musicActive.clear(); this.nextMusic=0; this.musicStep=0; this.musicBar=0; this.last.clear();
    this._resetBattleMusic();
  }
  // GAP-492 (ref: orig-ref/index.html Ny.dispose @97836): tear down all voices, sustained loops, audio graph nodes, TTS and AudioContext.
  dispose() {
    if(this.disposed) return;
    this.disposed=true;
    for(const id of [...this.areaVoices.keys()]) this.areaEnd(id,true);
    this.stopBreathVoice(0,true);
    this.stopRecallChannel(0,true);
    this.stop();
    this.voice?.dispose?.();
    const graphNodes=[
      this.outputGain,this.waveshaper,this.trimGain,this.postGain,this.limiter,
      this.master,this.sfxGain,this.uiBus,this.announceBus,this.combatCompressor,this.routineGain,
      this.musicGain,this.musicMix,this.musicLowpass,this.explorationGain,this.battleLayerGain,
      ...this.musicEffectNodes,
      this.reverb,this.reverbReturn,this.sfxReverbSend
    ];
    for(const node of graphNodes) { try { node?.disconnect?.(); } catch {} }
    this.outputGain=this.waveshaper=this.trimGain=this.postGain=this.limiter=null;
    this.master=this.sfxGain=this.uiBus=this.announceBus=this.combatCompressor=this.routineGain=null;
    this.musicGain=this.musicMix=this.musicLowpass=this.explorationGain=this.battleLayerGain=null;
    this.musicDelay=this.musicDelayRight=this.musicDelayIn=this.musicDelayLp=null;
    this.musicDelayFb=this.musicDelayFbRight=this.musicDelayWet=this.musicDelaySend=null;
    this.musicReverb=this.musicReverbReturn=this.musicReverbSend=null;
    this.musicEffectNodes.length=0;
    this.musicLayerSends={};
    this.musicChannels={};
    this.reverb=this.reverbReturn=this.sfxReverbSend=null;
    this.noiseBuffer=this.brownNoiseBuffer=null;
    this.recentSkills.clear();
    this.combatBursts.clear();
    this.basicFlights.clear();
    this.chargedWindups.clear();
    const ctx=this.ctx;
    this.ctx=null;
    try { ctx?.close?.()?.catch?.(()=>{}); } catch {}
  }
}
