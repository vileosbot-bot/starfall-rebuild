import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GameAudio,
  DEATH_MUSIC_CUTOFF_HZ,
  NORMAL_MUSIC_CUTOFF_HZ,
  REVERB_DURATION_SEC,
  makeReverbImpulse,
  reverbSendFor,
  MAX_VOICES,
  POLY_LIMITS,
  polyLimitFor,
  voicePriorityFor,
  SYNTH_PRIMITIVES,
  RECALL_FADE_SEC,
  MONSTER_SOUNDS,
  FX_ALIAS_MAP,
  HERO_SKILL_FX_KEYS,
  resolveFxKey
} from '../dist/audio.js';
import { World } from '../dist/sim.js';

function makeParam(initial = 1) {
  return {
    value: initial,
    events: [],
    setValueAtTime(v, t) { this.value = v; this.events.push(['set', v, t]); },
    linearRampToValueAtTime(v, t) { this.value = v; this.events.push(['linear', v, t]); },
    exponentialRampToValueAtTime(v, t) { this.value = v; this.events.push(['exp', v, t]); },
    setTargetAtTime(v, t, tc) { this.value = v; this.events.push(['target', v, t, tc]); },
    cancelScheduledValues(t) { this.events.push(['cancel', t]); }
  };
}

function makeNode(extra = {}) {
  return {
    connections: [],
    disconnects: 0,
    connect(target) { this.connections.push(target); return target; },
    disconnect() { this.disconnects++; },
    ...extra
  };
}

function makeSource(extra = {}) {
  return makeNode({
    starts: [],
    stops: [],
    start(t) { this.starts.push(t); },
    stop(t) { this.stops.push(t); },
    finish() { this.onended?.(); },
    ...extra
  });
}

class FullFakeAudioContext {
  constructor() {
    this.state = 'running';
    this.currentTime = 1;
    this.sampleRate = 48000;
    this.destination = makeNode({ kind: 'destination' });
    this.gains = [];
    this.filters = [];
    this.oscillators = [];
    this.sources = [];
    this.convolvers = [];
    this.buffers = [];
  }
  async resume() { this.state = 'running'; }
  createGain() {
    const n = makeNode({ kind: 'gain', gain: makeParam(1) });
    this.gains.push(n);
    return n;
  }
  createBiquadFilter() {
    const n = makeNode({ kind: 'filter', type: 'lowpass', frequency: makeParam(1000), Q: makeParam(1) });
    this.filters.push(n);
    return n;
  }
  createDelay(maxDelayTime = 1) {
    return makeNode({ kind: 'delay', maxDelayTime, delayTime: makeParam(0) });
  }
  createDynamicsCompressor() {
    return makeNode({
      kind: 'compressor',
      threshold: makeParam(-24), knee: makeParam(30), ratio: makeParam(12),
      attack: makeParam(.003), release: makeParam(.25)
    });
  }
  createWaveShaper() {
    return makeNode({ kind: 'waveshaper', curve: null });
  }
  createStereoPanner() {
    return makeNode({ kind: 'panner', pan: makeParam(0) });
  }
  createConvolver() {
    const n = makeNode({ kind: 'convolver', buffer: null });
    this.convolvers.push(n);
    return n;
  }
  createBuffer(channels, length, sampleRate) {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    const buf = { numberOfChannels: channels, length, sampleRate, getChannelData: i => data[i] };
    this.buffers.push(buf);
    return buf;
  }
  createOscillator() {
    const n = makeSource({ kind: 'osc', type: 'sine', frequency: makeParam(440) });
    this.oscillators.push(n);
    return n;
  }
  createBufferSource() {
    const n = makeSource({ kind: 'bufsrc', buffer: null, loop: false });
    this.sources.push(n);
    return n;
  }
}

async function unlockFull(audio = new GameAudio()) {
  const prev = Object.getOwnPropertyDescriptor(globalThis, 'AudioContext');
  Object.defineProperty(globalThis, 'AudioContext', { configurable: true, value: FullFakeAudioContext });
  try {
    assert.equal(await audio.unlock(), true);
    return audio;
  } finally {
    if (prev) Object.defineProperty(globalThis, 'AudioContext', prev);
    else delete globalThis.AudioContext;
  }
}

test('GAP-130: player death sets toneDead & 700Hz lowpass, respawn restores 20000Hz via setMusicTone', async () => {
  assert.equal(DEATH_MUSIC_CUTOFF_HZ, 700);
  assert.equal(NORMAL_MUSIC_CUTOFF_HZ, 20000);
  const audio = await unlockFull();
  assert.equal(audio.toneDead, false);
  assert.equal(audio.musicLowpass.frequency.value, 20000);

  assert.equal(audio.setMusicTone(700), 700);
  assert.equal(audio.musicToneHz, 700);
  assert.deepEqual(audio.musicLowpass.frequency.events.at(-1), ['target', 700, 1, .09]);

  assert.equal(audio.setMusicTone(20000), 20000);
  assert.deepEqual(audio.musicLowpass.frequency.events.at(-1), ['target', 20000, 1, .09]);

  const world = new World({ heroId: 'mage', noBots: true, noSpawns: true });
  const enemy = world.entities.find(e => e.type === 'hero' && e.team !== world.player.team);
  audio.setTrack('battle');
  audio.tickBattleSounds(world);
  assert.equal(audio.toneDead, false);

  world._damage(enemy, world.player, world.player.maxHp * 3, 'true');
  assert.equal(world.player.alive, false);
  world.step(1 / 30);
  audio.tickBattleSounds(world);
  assert.equal(audio.toneDead, true);
  assert.equal(audio.musicToneHz, 700);
  assert.equal(audio.musicLowpass.frequency.events.at(-1)[1], 700);

  world.player.alive = true;
  world.player.hp = world.player.maxHp;
  world.step(1 / 30);
  audio.tickBattleSounds(world);
  assert.equal(audio.toneDead, false);
  assert.equal(audio.musicToneHz, 20000);
  assert.equal(audio.musicLowpass.frequency.events.at(-1)[1], 20000);
});

test('GAP-132 / GAP-433: 2.4s Convolver reverb buses isolate music & SFX returns and preserve per-cue send gain', async () => {
  assert.equal(REVERB_DURATION_SEC, 2.4);
  const audio = await unlockFull();
  const { ctx } = audio;
  // GAP-433: sharing a convolver would mix the two wet tails before
  // music-only slider/duck/lowpass, so they must be independently returned.
  // Both use exactly the old 2-channel, 2.4-second impulse (same buffer).
  assert.equal(ctx.convolvers.length, 2);
  assert.equal(audio.reverb, ctx.convolvers[0]);
  assert.equal(audio.musicReverb, ctx.convolvers[1]);
  assert.notEqual(audio.reverb, audio.musicReverb);
  assert.equal(audio.musicReverb.buffer, audio.reverb.buffer);
  for (const convolver of ctx.convolvers) {
    assert.equal(convolver.buffer.numberOfChannels, 2);
    assert.equal(convolver.buffer.length, Math.floor(ctx.sampleRate * 2.4));
    const ch0 = convolver.buffer.getChannelData(0);
    const earlyEnergy = ch0.slice(0, 1000).reduce((a, v) => a + Math.abs(v), 0);
    const lateEnergy = ch0.slice(-1000).reduce((a, v) => a + Math.abs(v), 0);
    assert.ok(earlyEnergy > lateEnergy * 10, 'impulse response decays exponentially over 2.4s');
  }

  assert.deepEqual(audio.musicReverbSend.connections, [audio.musicReverb]);
  assert.equal(audio.musicReverbSend.gain.value, .28);
  assert.deepEqual(audio.musicReverb.connections, [audio.musicReverbReturn]);
  assert.equal(audio.musicReverbReturn.gain.value, .65);
  assert.deepEqual(audio.musicReverbReturn.connections, [audio.musicMix]);
  assert.deepEqual(audio.musicMix.connections, [audio.musicGain]);
  assert.deepEqual(audio.musicGain.connections, [audio.musicLowpass]);
  assert.deepEqual(audio.musicLowpass.connections, [audio.master]);
  assert.deepEqual(audio.sfxReverbSend.connections, [audio.reverb]);
  assert.deepEqual(audio.reverb.connections, [audio.reverbReturn]);
  assert.deepEqual(audio.reverbReturn.connections, [audio.master]);
  assert.equal(audio.reverbReturn.gain.value, .65);

  // Real menu source: keep the direct dry route and a distinct reverb tap.
  audio.update();
  assert.ok(ctx.oscillators.length > 0);
  for (const oscillator of ctx.oscillators) {
    const envelope = oscillator.connections[0];
    assert.equal(envelope.connections[0], audio.musicMix);
    assert.ok(envelope.connections.includes(audio.musicReverbSend));
  }
  // Muting music must not change the SFX wet gain or its return path.
  const sfxWet = audio.sfxReverbSend.gain.value;
  audio.setVolumes({ music: 0 });
  assert.equal(audio.musicGain.gain.value, 0);
  assert.equal(audio.sfxReverbSend.gain.value, sfxWet);
  assert.deepEqual(audio.reverbReturn.connections, [audio.master]);

  // Dry cue (ui) has zero reverb send; announcement sends into sfxReverbSend.
  assert.equal(reverbSendFor('ui'), 0);
  assert.ok(reverbSendFor('ann_first_blood') > .3);
  const gainsBeforeUi = ctx.gains.length;
  audio.play('ui');
  assert.equal(ctx.gains.slice(gainsBeforeUi).some(g => g.connections.includes(audio.sfxReverbSend)), false);

  const gainsBeforeAnn = ctx.gains.length;
  audio.play('ann_first_blood');
  const sendNode = ctx.gains.slice(gainsBeforeAnn).find(g => g.connections.includes(audio.sfxReverbSend));
  assert.ok(sendNode, 'reverberant cue creates a per-cue send tap into sfxReverbSend');
  assert.equal(sendNode.gain.value, reverbSendFor('ann_first_blood'));

  // Direct makeReverbImpulse helper validation.
  const custom = makeReverbImpulse(ctx, 2.4);
  assert.equal(custom.length, Math.floor(ctx.sampleRate * 2.4));
});

test('GAP-138: per-key poly concurrency cap rejects excess simultaneous instances as throttled', async () => {
  const audio = await unlockFull();
  assert.equal(POLY_LIMITS.ui, 3);
  assert.equal(polyLimitFor('ui'), 3);
  assert.equal(polyLimitFor('fx_tank_s1_impact'), 3);

  // Use positioned skill impact cues at separated positions to bypass cooldown/spatial merge and hit poly limit directly.
  const listener = { x: 0, y: 0 };
  for (let i = 0; i < 3; i++) {
    assert.equal(audio.play('fx_tank_s1_impact', 'blue', { x: i * 8, y: 0 }, listener), true);
  }
  assert.equal(audio.activeVoiceCount('fx_tank_s1_impact'), 3);
  // 4th concurrent instance must be throttled by per-key poly limit (3).
  // Advance past combat burst window (0.12s) while earlier 0.52s voices remain active.
  audio.ctx.currentTime += .15;
  assert.equal(audio.play('fx_tank_s1_impact', 'blue', { x: 0, y: 8 }, listener), false);
  assert.equal(audio.stats.throttled, 1);

  // Once active voices finish, the key can play again.
  audio.ctx.currentTime += 1;
  assert.equal(audio.activeVoiceCount('fx_tank_s1_impact'), 0);
  assert.equal(audio.play('fx_tank_s1_impact', 'blue', { x: 0, y: 8 }, listener), true);
});

test('GAP-139: global ZS=28 voice pool caps equal/lower priority and steals lowest priority for high priority', async () => {
  assert.equal(MAX_VOICES, 28);
  assert.ok(voicePriorityFor('ann_penta_kill') > voicePriorityFor('fx_tank_ult_land'));
  assert.ok(voicePriorityFor('fx_tank_ult_land') > voicePriorityFor('ui'));

  const audio = await unlockFull();
  audio.maxVoices = 4;
  // Fill pool with 4 low-priority cues (prio 25..35) using distinct keys.
  assert.equal(audio.play('ui'), true);
  assert.equal(audio.play('coin'), true);
  assert.equal(audio.play('coin_big'), true);
  assert.equal(audio.play('hit'), true);
  assert.equal(audio.activeVoiceCount(), 4);

  // Equal/lower priority cue (prio 25) cannot steal and is recorded as capped.
  audio.ctx.currentTime += .06;
  assert.equal(audio.play('ui'), false);
  assert.equal(audio.stats.capped, 1);
  assert.equal(audio.stats.stolen, 0);

  // Higher priority cue (ann_first_blood, prio 90) steals oldest lowest-priority voice (ui).
  assert.equal(audio.play('ann_first_blood'), true);
  assert.equal(audio.stats.stolen, 1);
  assert.equal(audio.activeVoiceCount(), 4);
  assert.equal(audio.activeVoiceCount('ann_first_blood'), 1);
  assert.equal(audio.activeVoiceCount('ui'), 0);
});

test('GAP-142: expanded synthesis tools (ring/horn/bell/timp/cym/chord/fm/filter-sweep/brown-noise)', async () => {
  assert.deepEqual(SYNTH_PRIMITIVES, ['tone', 'noise', 'ring', 'horn', 'bell', 'timp', 'cym', 'chord', 'fm']);
  const audio = await unlockFull();
  const { ctx } = audio;
  assert.ok(audio.brownNoiseBuffer, 'unlock creates brown noise buffer');
  assert.notEqual(audio.brownNoiseBuffer, audio.noiseBuffer);

  // Brown noise has much smaller sample-to-sample delta than white noise.
  const avgDelta = buf => {
    const d = buf.getChannelData(0);
    let s = 0;
    for (let i = 1; i < 2000; i++) s += Math.abs(d[i] - d[i - 1]);
    return s / 1999;
  };
  assert.ok(avgDelta(audio.brownNoiseBuffer) < avgDelta(audio.noiseBuffer) * .25, 'brown noise is strongly low-frequency correlated');

  // FM synthesis wires modulator -> modGain -> carrier.frequency.
  const oscBefore = ctx.oscillators.length;
  audio._fm(440, 220, 180, .2, .1);
  const [carrier, mod] = ctx.oscillators.slice(oscBefore);
  assert.ok(carrier && mod, '_fm creates carrier and modulator oscillators');
  assert.equal(mod.connections[0].connections[0], carrier.frequency);

  // Horn uses lowpass filter frequency sweep.
  const filtersBefore = ctx.filters.length;
  audio._horn(220, .4, .12);
  const hornFilter = ctx.filters[filtersBefore];
  assert.ok(hornFilter, '_horn inserts a filter node');
  assert.ok(hornFilter.frequency.events.some(e => e[0] === 'exp'), '_horn sweeps filter cutoff');

  // Ring, bell, timp, cym, chord all synthesize without error.
  for (const fn of [
    () => audio._ring(660, .35, .1),
    () => audio._bell(880, .5, .1),
    () => audio._timp(110, .35, .16),
    () => audio._cym(.4, .08),
    () => audio._chord([261.63, 329.63, 392], .4)
  ]) {
    const before = ctx.oscillators.length + ctx.sources.length;
    fn();
    assert.ok(ctx.oscillators.length + ctx.sources.length > before);
  }

  // ann_tower_destroyed uses brown noise + filter sweep.
  const srcBefore = ctx.sources.length;
  audio.play('ann_tower_destroyed');
  const addedSources = ctx.sources.slice(srcBefore);
  assert.ok(addedSources.some(s => s.buffer === audio.brownNoiseBuffer), 'ann_tower_destroyed uses brown noise buffer');
  assert.ok(addedSources.some(s => s.connections[0]?.frequency?.events?.some(e => e[0] === 'exp')), 'ann_tower_destroyed sweeps noise filter');
});

test('GAP-146: abyss_drake breath wires fx_drake_breath_warn, independent breathVoice, and stops on end or death', async () => {
  const audio = await unlockFull();
  const played = [];
  const origPlay = audio.play.bind(audio);
  audio.play = (key, ...rest) => {
    const res = origPlay(key, ...rest);
    if (res) played.push(key);
    return res;
  };

  const world = new World({ heroId: 'tank', noBots: true, noSpawns: true });
  const camp = world._camps.find(c => c.variant === 'abyss_drake');
  world._spawnCamp(camp);
  const drake = world.getEntity(camp.members[0]);
  world.player.x = drake.x + 4;
  world.player.y = drake.y;
  world._buildGrid();

  // Trigger drake breath telegraph via sim.js.
  drake.targetId = world.player.id;
  drake._specialAt = world.time;
  world.step(1 / 30);
  audio.ctx.currentTime += 1 / 30;
  audio.tickBattleSounds(world);

  assert.ok(played.includes('fx_drake_breath_warn'), 'telegraph emits fx_drake_breath_warn');
  assert.equal(audio.breathVoice, null, 'breathVoice does not start during 0.9s telegraph');

  // Advance past 0.9s telegraph into active spray window (0.9s..1.7s).
  for (let i = 0; i < 30; i++) {
    world.step(1 / 30);
    audio.ctx.currentTime += 1 / 30;
    audio.tickBattleSounds(world);
  }
  assert.ok(audio.breathVoice, 'independent breathVoice starts during spray');
  assert.ok(played.includes('fx_drake_breath'), 'breath onset emits fx_drake_breath');
  assert.equal(audio.areaVoices.size, 0, 'breathVoice is managed independently of areaVoices');

  // Killing the drake mid-breath stops and fades out breathVoice immediately.
  const voice = audio.breathVoice;
  drake.alive = false;
  audio.tickBattleSounds(world);
  assert.equal(audio.breathVoice, null, 'drake death clears breathVoice');
  assert.ok(voice.sources.every(s => s.stops.length === 1), 'breathVoice sources scheduled to stop');
});

test('GAP-147: recall starts sustained recall_channel voice and fades out with stop(.12) on cancel, complete and death', async () => {
  assert.equal(RECALL_FADE_SEC, .12);
  const audio = await unlockFull();
  const world = new World({ heroId: 'fighter', noBots: true, noSpawns: true });
  const player = world.player;
  player.x = 0; player.y = 0;

  // Start recall.
  assert.ok(world.command({ type: 'recall' }).ok);
  assert.ok(player.recallTimer > 0);
  audio.tickBattleSounds(world);
  const v1 = audio.recallVoice;
  assert.ok(v1, 'recall starts sustained recallVoice');
  assert.equal(v1.key, 'recall_channel');

  // Cancel recall by moving -> stop(.12) fadeout.
  audio.ctx.currentTime = 2;
  world._cancelRecall(player);
  audio.tickBattleSounds(world);
  assert.equal(audio.recallVoice, null);
  assert.ok(v1.sources.every(s => Math.abs(s.stops[0] - 2.12) < 1e-9), 'cancel stops recallVoice after 0.12s fade');

  // Start recall again, then player dies -> stop(.12) fadeout.
  player.recallCooldown = 0;
  assert.ok(world.command({ type: 'recall' }).ok);
  audio.ctx.currentTime = 3;
  audio.tickBattleSounds(world);
  const v2 = audio.recallVoice;
  assert.ok(v2);
  player.alive = false;
  audio.ctx.currentTime = 3.5;
  audio.tickBattleSounds(world);
  assert.equal(audio.recallVoice, null);
  assert.ok(v2.sources.every(s => Math.abs(s.stops[0] - 3.62) < 1e-9), 'death stops recallVoice after 0.12s fade');

  // Start recall again and let it complete (5s) -> stop(.12) fadeout.
  player.alive = true;
  player.recallCooldown = 0;
  player.recallTimer = 0;
  assert.ok(world.command({ type: 'recall' }).ok);
  audio.ctx.currentTime = 5;
  audio.tickBattleSounds(world);
  const v3 = audio.recallVoice;
  assert.ok(v3);
  for (let i = 0; i < 160 && player.recallTimer > 0; i++) {
    world.step(1 / 30);
    audio.ctx.currentTime += 1 / 30;
    audio.tickBattleSounds(world);
  }
  assert.equal(player.recallTimer, 0);
  assert.equal(audio.recallVoice, null, 'completed recall clears recallVoice');
  assert.ok(v3.sources.every(s => s.stops.length === 1));
});

test('GAP-151: 5 monster_* cues synthesize distinctly and wire melee/ranged attacks & normal camp spawns', async () => {
  assert.deepEqual(Object.values(MONSTER_SOUNDS), [
    'monster_swing', 'monster_hit', 'monster_spit', 'monster_spit_hit', 'monster_spawn'
  ]);

  // Distinct non-default synthesis for all 5 keys.
  const audio = await unlockFull();
  const sigs = new Set();
  for (const key of Object.values(MONSTER_SOUNDS)) {
    const o0 = audio.ctx.oscillators.length, s0 = audio.ctx.sources.length;
    assert.equal(audio.play(key), true, key);
    const oscs = audio.ctx.oscillators.slice(o0).map(o => [o.type, Math.round(o.frequency.events[0]?.[1] ?? o.frequency.value)]);
    const srcs = audio.ctx.sources.slice(s0).map(s => s.buffer === audio.brownNoiseBuffer ? 'brown' : 'white');
    assert.ok(oscs.length > 0 && oscs[0][1] !== 480, `${key} does not fall through to default 480Hz`);
    sigs.add(JSON.stringify({ oscs, srcs }));
    audio.ctx.currentTime += 1;
  }
  assert.equal(sigs.size, 5, 'all 5 monster_* keys produce distinct signatures');

  // Live simulation wiring: normal camp spawn, melee swing+hit (mossback), ranged spit+spit_hit (glimwing).
  const played = [];
  const origPlay = audio.play.bind(audio);
  audio.play = (key, ...rest) => {
    const res = origPlay(key, ...rest);
    if (res) played.push(key);
    return res;
  };
  const world = new World({ heroId: 'tank', noBots: true, noSpawns: true });
  const meleeCamp = world._camps.find(c => c.variant === 'mossback');
  world.player.x = meleeCamp.x + 1.5;
  world.player.y = meleeCamp.y;
  world._spawnCamp(meleeCamp);
  audio.tickBattleSounds(world);
  assert.equal(played.filter(k => k === 'monster_spawn').length, 1, 'normal camp spawn emits monster_spawn once');

  const moss = world.getEntity(meleeCamp.members[0]);
  moss.targetId = world.player.id;
  moss.x = world.player.x - 1.2;
  moss.y = world.player.y;
  world._buildGrid();
  assert.ok(world._basicAttack(moss, world.player));
  // r251: GAP-062 requires the simulation to release the accepted attack.
  {
    assert.equal(moss._basicWindup?.targetId, world.player.id);
    const releaseAt = moss._basicWindup.at;
    const elapsed = releaseAt - world.time;
    assert.ok(elapsed > 0, "monster attack has a positive windup");
    world._advanceEffects(elapsed);
    world.time = releaseAt;
    world._timers(moss, elapsed);
    assert.equal(world._advanceBasicWindup(moss), true);
    assert.equal(moss._basicWindup, null);
    assert.ok(world.effects.some(fx => fx.kind === "hit" && fx.sourceId === moss.id &&
      fx.targetId === world.player.id && fx.life === fx.maxLife), "released attack emits a fresh monster hit");
    assert.ok(world.effects.some(fx => fx.kind === "slash" && fx.team === moss.team &&
      fx.x === moss.x && fx.y === moss.y && fx.life === fx.maxLife), "released attack emits a fresh monster slash");
  }
  audio.ctx.currentTime += .5;
  audio.tickBattleSounds(world);
  assert.ok(played.includes('monster_swing'), 'melee monster emits monster_swing');
  assert.ok(played.includes('monster_hit'), 'melee monster emits monster_hit');

  // Ranged monster (glimwing) emits monster_spit on launch and monster_spit_hit on projectile impact.
  const rangedCamp = world._camps.find(c => c.variant === 'glimwing');
  world.player.x = rangedCamp.x + 3.5;
  world.player.y = rangedCamp.y;
  world._spawnCamp(rangedCamp);
  const moth = world.getEntity(rangedCamp.members[0]);
  moth.x = rangedCamp.x; moth.y = rangedCamp.y;
  world._buildGrid();
  audio.ctx.currentTime += 1;
  assert.ok(world._basicAttack(moth, world.player));
  // r253: GAP-062 requires the ranged attack to release before audio consumption.
  {
    assert.equal(moth._basicWindup?.targetId, world.player.id);
    const releaseAt = moth._basicWindup.at;
    const elapsed = releaseAt - world.time;
    assert.ok(elapsed > 0, "ranged monster attack has a positive windup");
    world._advanceEffects(elapsed);
    world.time = releaseAt;
    world._timers(moth, elapsed);
    const priorEffects = new Set(world.effects);
    const priorJobs = new Set(world._pending);
    assert.equal(world._advanceBasicWindup(moth), true);
    assert.equal(moth._basicWindup, null);
    const projectile = world.effects.find(fx => !priorEffects.has(fx) &&
      fx.kind === "projectile" && fx.team === moth.team &&
      fx.x === moth.x && fx.y === moth.y && fx.life === fx.maxLife);
    assert.ok(projectile, "released ranged monster attack emits a fresh projectile");
    const jobs = world._pending.filter(job => !priorJobs.has(job) && job.kind === "basic" &&
      job.sourceId === moth.id && job.targetId === world.player.id);
    assert.equal(jobs.length, 1, "released ranged monster attack queues exactly one basic impact");
    assert.ok(jobs[0].at > world.time, "ranged impact remains pending after launch");
    assert.equal(jobs[0].at, world.time + projectile.maxLife, "projectile and job share launch timing");
  }
  audio.tickBattleSounds(world);
  assert.ok(played.includes('monster_spit'), 'ranged monster launch emits monster_spit');
  for (let i = 0; i < 12 && !played.includes('monster_spit_hit'); i++) {
    world.step(1 / 30);
    audio.ctx.currentTime += 1 / 30;
    audio.tickBattleSounds(world);
  }
  assert.ok(played.includes('monster_spit_hit'), 'ranged monster projectile arrival emits monster_spit_hit');
});

test('GAP-154: expanded hero fx_* phase definitions, original codename aliases and tickBattleSounds wiring', async () => {
  assert.ok(HERO_SKILL_FX_KEYS.length >= 42, `expected >= 42 fx_* keys, got ${HERO_SKILL_FX_KEYS.length}`);
  assert.equal(resolveFxKey('fx_xingli_s1_cast'), 'cast_mage_s1');
  assert.equal(resolveFxKey('fx_fengling_s1_cast'), 'cast_marksman_s1');
  assert.ok(Object.keys(FX_ALIAS_MAP).length >= 35);

  const audio = await unlockFull();
  // Every single key in HERO_SKILL_FX_KEYS synthesizes non-default audio.
  for (const key of HERO_SKILL_FX_KEYS) {
    const o0 = audio.ctx.oscillators.length;
    assert.equal(audio.play(key), true, key);
    const added = audio.ctx.oscillators.slice(o0);
    assert.ok(added.length > 0, `${key} creates oscillator(s)`);
    assert.notEqual(Math.round(added[0].frequency.events[0]?.[1] ?? added[0].frequency.value), 480, `${key} does not hit default 480Hz`);
    audio.ctx.currentTime += 1;
  }

  // Verify live World skill casts trigger newly wired phase cues in tickBattleSounds.
  const observed = new Set();
  const origPlay = audio.play.bind(audio);
  audio.play = (key, ...rest) => {
    const res = origPlay(key, ...rest);
    if (res) observed.add(key);
    return res;
  };

  for (const [heroId, slots] of [
    ['tank', [0, 1, 2]],
    ['fighter', [0, 1]],
    ['mage', [0, 1]],
    ['marksman', [0, 1]],
    ['assassin', [0, 1, 2]]
  ]) {
    const world = new World({ heroId, noBots: true, noSpawns: true });
    const p = world.player;
    const enemy = world.entities.find(e => e.type === 'hero' && e.team !== p.team);
    p.x = 0; p.y = 0;
    enemy.x = 3; enemy.y = 0;
    enemy.visibleTo[p.team] = true;
    p.skillLevels = [1, 1, 1];
    p.mp = p.maxMp;
    world._buildGrid();

    for (const slot of slots) {
      p.cooldowns = [0, 0, 0];
      p.mp = p.maxMp;
      p._castingUntil = 0;
      p.stunTimer = 0;
      p._dash = null;
      p._roll = null;
      p._leap = null;
      p.x = 0; p.y = 0;
      enemy.x = 3; enemy.y = 0;
      enemy.hp = enemy.maxHp;
      enemy.alive = true;
      world._buildGrid();
      assert.ok(world.command({ type: 'cast', slot, x: enemy.x, y: enemy.y }).ok, `${heroId} slot ${slot}`);
      for (let step = 0; step < 12; step++) {
        audio.ctx.currentTime += 1 / 30;
        audio.tickBattleSounds(world);
        world.step(1 / 30);
      }
      audio.ctx.currentTime += 1;
    }
  }

  for (const expected of [
    'fx_tank_s1_dash', 'fx_tank_s2_burst', 'fx_tank_ult_leap',
    'fx_fighter_s1_slash', 'fx_fighter_s1_hit', 'fx_fighter_s2_dash',
    'fx_mage_s1_wave', 'fx_mage_s1_hit', 'fx_mage_s2_well',
    'fx_marksman_s1_arrow', 'fx_marksman_s2_roll',
    'fx_assassin_s1_dash', 'fx_assassin_s2_dagger', 'fx_assassin_ult_vanish'
  ]) {
    assert.ok(observed.has(expected), `expected tickBattleSounds to wire ${expected}`);
  }
});
