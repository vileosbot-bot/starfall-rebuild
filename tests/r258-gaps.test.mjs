import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  GameAudio,
  ANN_VARIANT_KEYS,
  announceVariant,
  ANNOUNCE_BUS_SPEC,
  SFX_REF_LOUD_DB,
  dbToGain,
  announceLoudGain,
  busForKey,
  NOISE_BUFFER_DURATION_SEC,
  NOISE_CROSSFADE_SEC,
  NOISE_TARGET_RMS,
  makeNoiseBuffer,
  ENV_DEFAULT_ATTACK_SEC,
  ENV_DECAY_FLOOR_SEC,
  ENV_TAIL_SEC,
  applyEnvelope,
  scheduleAnnounces,
  BASIC_SOUNDS,
  MONSTER_SOUNDS
} from '../dist/audio.js';
import { World, MAP } from '../dist/sim.js';

const approx = (actual, expected, eps = 1e-9, msg) =>
  assert.ok(Math.abs(actual - expected) <= eps, msg || `${actual} != ${expected}`);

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
    start(t, offset) { this.starts.push(offset !== undefined ? [t, offset] : [t]); },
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
    this.closed = 0;
    this.destination = makeNode({ kind: 'destination' });
    this.gains = [];
    this.filters = [];
    this.panners = [];
    this.oscillators = [];
    this.sources = [];
    this.convolvers = [];
    this.buffers = [];
  }
  async resume() { this.state = 'running'; }
  async close() { this.closed++; this.state = 'closed'; }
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
    const n = makeNode({ kind: 'panner', pan: makeParam(0) });
    this.panners.push(n);
    return n;
  }
  createConvolver() {
    const n = makeNode({ kind: 'convolver', buffer: null });
    this.convolvers.push(n);
    return n;
  }
  createBuffer(channels, length, sampleRate) {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    const buf = {
      numberOfChannels: channels,
      length,
      sampleRate,
      duration: length / sampleRate,
      getChannelData: i => data[i]
    };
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

test('GAP-140 (closed regression): cross-key shared combat group burst throttling remains active', async () => {
  const audio = await unlockFull();
  assert.equal(audio.play('hit'), true);
  assert.equal(audio.play('hit_magic'), true);
  assert.equal(audio.play('atk_yeque_hit'), true);
  // 4th hit-family cue within the 0.12s group window is rejected.
  assert.equal(audio.play('hit_physical'), false);
  // Advancing past the 0.12s window reopens the shared group budget.
  audio.ctx.currentTime += .13;
  assert.equal(audio.play('hit_physical'), true);
});

test('GAP-143 (closed regression): queued announcements duck music to .5 for occupySec=len*.75 and skip victory/defeat', async () => {
  const audio = await unlockFull();
  const [fb] = scheduleAnnounces([{ key: 'first_blood', priority: 90 }], audio.ctx.currentTime, 0).plays;
  approx(fb.occupySec, 1.9 * .75);
  assert.equal(fb.duck, true);
  audio.musicMix.gain.events.length = 0;
  audio.play('ann_first_blood');
  assert.equal(audio.musicMix.gain.events.length, 0, 'announcement play itself does not double-duck');
  audio.duck(.5, fb.occupySec);
  const targets = audio.musicMix.gain.events.filter(e => e[0] === 'target');
  assert.deepEqual(targets, [
    ['target', .5, 1, .04],
    ['target', 1, 1 + 1.425, .12]
  ]);
  for (const key of ['victory', 'defeat']) {
    const [res] = scheduleAnnounces([{ key, priority: 100 }], 0, 0).plays;
    assert.equal(res.duck, false);
  }
  const appSrc = fs.readFileSync(new URL('../dist/app.js', import.meta.url), 'utf8');
  assert.match(appSrc, /if\(play\.duck\)audio\.duck\(\.5,play\.occupySec\)/);
});

test('GAP-276: all 13 IT whitelist announcements implement explicit v=0/1 timbre branches', async () => {
  assert.equal(ANN_VARIANT_KEYS.length, 13);
  for (const key of ANN_VARIANT_KEYS) {
    assert.equal(announceVariant(key, 'blue'), 0, `${key} ally v=0`);
    assert.equal(announceVariant(key, 'red'), 1, `${key} enemy v=1`);
  }
  for (const key of ['ann_match_start', 'ann_minions_spawn', 'ann_epic_spawn', 'ann_victory', 'ann_defeat']) {
    assert.equal(announceVariant(key, 'red'), 0, `${key} non-whitelist stays v=0`);
  }

  // Inspect per-cue synthesis calls for ally (v=0) vs enemy (v=1).
  const capture = async (key, team) => {
    const audio = await unlockFull();
    audio.jitterRandom = () => .5;
    const calls = { ring: 0, bell: 0, cym: 0, horn: 0, timp: 0, oscs: 0, noises: 0, brown: 0 };
    for (const m of ['_ring', '_bell', '_cym', '_horn', '_timp']) {
      const orig = audio[m].bind(audio);
      audio[m] = (...args) => { calls[m.slice(1)]++; return orig(...args); };
    }
    const o0 = audio.ctx.oscillators.length, s0 = audio.ctx.sources.length;
    assert.equal(audio.play(key, team), true, `${key} ${team}`);
    const oscs = audio.ctx.oscillators.slice(o0);
    const srcs = audio.ctx.sources.slice(s0);
    calls.oscs = oscs.length;
    calls.noises = srcs.length;
    calls.brown = srcs.filter(s => s.buffer === audio.brownNoiseBuffer).length;
    calls.oscTypes = oscs.map(o => o.type);
    return calls;
  };

  // ann_first_blood (@23819): v=0 has ring overtone + cym shimmer; v=1 omits ring & cym.
  const fbAlly = await capture('ann_first_blood', 'blue');
  const fbEnemy = await capture('ann_first_blood', 'red');
  assert.equal(fbAlly.ring, 1, 'ann_first_blood v=0 includes ring overtone layer');
  assert.equal(fbAlly.cym, 1, 'ann_first_blood v=0 includes cym shimmer layer');
  assert.equal(fbEnemy.ring, 0, 'ann_first_blood v=1 omits ring overtone layer');
  assert.equal(fbEnemy.cym, 0, 'ann_first_blood v=1 omits cym shimmer layer');

  // Every single one of the 13 IT whitelist keys differs structurally in synthesis primitives between v=0 and v=1.
  for (const key of ANN_VARIANT_KEYS) {
    const ally = await capture(key, 'blue');
    const enemy = await capture(key, 'red');
    const allyProfile = [ally.ring, ally.bell, ally.cym, ally.horn, ally.timp, ally.brown, ally.oscs];
    const enemyProfile = [enemy.ring, enemy.bell, enemy.cym, enemy.horn, enemy.timp, enemy.brown, enemy.oscs];
    assert.notDeepEqual(enemyProfile, allyProfile, `${key} must have distinct v=0/v=1 synthesis structure`);
  }

  // Non-whitelisted announcement keeps identical structure for blue and red.
  const msAlly = await capture('ann_match_start', 'blue');
  const msEnemy = await capture('ann_match_start', 'red');
  assert.deepEqual(msEnemy, msAlly, 'non-whitelist ann_match_start is identical across teams');
});

test('GAP-411: _basicWindup separates onset (charge/swing), launch (fire), and impact (hit) timestamps', async () => {
  // 1. Live World melee monster (mossback uses _basicWindup in sim.js): swing at windup start, hit at actual release.
  const audio = await unlockFull();
  const events = [];
  const origPlay = audio.play.bind(audio);
  audio.play = (key, team, pos, listener, range, strum, gain, delay = 0) => {
    const ok = origPlay(key, team, pos, listener, range, strum, gain, delay);
    if (ok) events.push({ key, at: audio.ctx.currentTime + delay, delay, worldTime: currentWorldTime });
    return ok;
  };
  let currentWorldTime = 0;

  const world = new World({ heroId: 'tank', noBots: true, noSpawns: true });
  const camp = world._camps.find(c => c.variant === 'mossback');
  world.player.x = camp.x + 1.2;
  world.player.y = camp.y;
  world._spawnCamp(camp);
  const moss = world.getEntity(camp.members[0]);
  moss.x = camp.x; moss.y = camp.y;
  moss.targetId = world.player.id;
  world._buildGrid();
  audio.tickBattleSounds(world); // consume monster_spawn
  events.length = 0;

  assert.ok(world._basicAttack(moss, world.player));
  assert.ok(moss._basicWindup, 'mossback enters _basicWindup');
  audio.ctx.currentTime = 2;
  currentWorldTime = world.time;
  audio.tickBattleSounds(world);
  assert.deepEqual(events.map(e => e.key), [MONSTER_SOUNDS.swing], 'swing plays immediately on windup start');
  approx(events[0].at, 2);
  assert.equal(events[0].delay, 0);

  // Advance until _basicWindup releases and deals damage.
  for (let i = 0; i < 20 && moss._basicWindup; i++) {
    world.step(1 / 30);
    audio.ctx.currentTime = 2 + world.time;
    currentWorldTime = world.time;
    audio.tickBattleSounds(world);
  }
  assert.equal(moss._basicWindup, null, 'windup completed');
  assert.deepEqual(events.map(e => e.key), [MONSTER_SOUNDS.swing, 'player_hurt', MONSTER_SOUNDS.hit],
    'swing is not replayed; the player hurt cue accompanies the impact');
  const [swing, hurt, hit] = events;
  assert.equal(hit.delay, 0, 'hit plays at exact actual hit timestamp without artificial 35ms offset');
  assert.ok(hit.at > swing.at + .15, 'swing and hit are separated by the real windup duration');
  assert.equal(hurt.at, hit.at, 'GAP-544: the player hurt cue lands at the same instant as the monster impact');

  // 2. Ranged hero with _basicWindup achieves full 3-timepoint ET/RT/CT separation: charge -> fire -> hit.
  const world2 = new World({ heroId: 'marksman', noBots: true, noSpawns: true });
  const p = world2.player;
  const enemy = world2.entities.find(e => e.type === 'hero' && e.team !== p.team);
  p.x = 0; p.y = 0; enemy.x = 6; enemy.y = 0;
  enemy.visibleTo[p.team] = true;
  world2._buildGrid();
  audio.ctx.currentTime = 10;
  audio.tickBattleSounds(world2);
  events.length = 0;

  // Simulate windup start at t=0, releasing at t=0.18.
  p._basicWindup = { at: world2.time + .18, targetId: enemy.id };
  currentWorldTime = world2.time;
  audio.tickBattleSounds(world2);
  assert.deepEqual(events.map(e => e.key), [BASIC_SOUNDS.marksman.charge], 'charge triggers at windup onset');
  approx(events[0].at, 10);

  // Advance to release time; release projectile via sim._releaseBasic.
  world2.time = p._basicWindup.at;
  p._basicWindup = null;
  world2._releaseBasic(p, enemy, world2.time);
  audio.ctx.currentTime = 10 + world2.time;
  currentWorldTime = world2.time;
  audio.tickBattleSounds(world2);
  assert.deepEqual(events.map(e => e.key), [BASIC_SOUNDS.marksman.charge, BASIC_SOUNDS.marksman.fire], 'projectile launch plays only fire without replaying charge');
  assert.equal(events[1].delay, 0, 'fire plays at exact projectile launch time');
  approx(events[1].at, 10.18);

  // Step until projectile arrives and damages target.
  for (let i = 0; i < 20 && events.length < 3; i++) {
    world2.step(1 / 30);
    audio.ctx.currentTime = 10 + world2.time;
    currentWorldTime = world2.time;
    audio.tickBattleSounds(world2);
  }
  assert.deepEqual(events.map(e => e.key), [
    BASIC_SOUNDS.marksman.charge,
    BASIC_SOUNDS.marksman.fire,
    BASIC_SOUNDS.marksman.hit
  ], 'full 3-timepoint separation: charge -> fire -> hit');
  assert.equal(events[2].delay, 0, 'hit plays at actual impact time');
  assert.ok(events[0].at < events[1].at && events[1].at < events[2].at, 'strictly increasing onset < launch < impact');

  // 3. Cancelled windup plays onset only, no phantom fire/hit.
  events.length = 0;
  audio.ctx.currentTime = 20;
  p._basicWindup = { at: world2.time + .2, targetId: enemy.id };
  audio.tickBattleSounds(world2);
  assert.deepEqual(events.map(e => e.key), [BASIC_SOUNDS.marksman.charge]);
  world2._cancelBasicWindup(p);
  world2.step(1 / 30);
  audio.ctx.currentTime += 1 / 30;
  audio.tickBattleSounds(world2);
  assert.equal(events.length, 1, 'cancelled windup emits no release or impact');
});

test('GAP-437: independent uiBus, announceBus (-15dB), 6-channel setVolumes, and 0.4s announcement gap', async () => {
  assert.deepEqual(ANNOUNCE_BUS_SPEC, { bus: 'ui', loud: -15, gap: .4, poly: 1, prio: 3, rev: .26 });
  approx(dbToGain(-15), Math.pow(10, -15 / 20));
  approx(announceLoudGain(-15, SFX_REF_LOUD_DB), Math.pow(10, -3 / 20));
  assert.equal(busForKey('ui'), 'ui');
  assert.equal(busForKey('coin'), 'ui');
  assert.equal(busForKey('ann_first_blood'), 'announce');
  assert.equal(busForKey('attack'), 'sfx');

  const audio = await unlockFull();
  assert.ok(audio.uiBus, 'unlock creates dedicated uiBus');
  assert.ok(audio.announceBus, 'unlock creates dedicated announceBus');
  assert.deepEqual(audio.uiBus.connections, [audio.master], 'uiBus feeds master');
  assert.deepEqual(audio.announceBus.connections, [audio.uiBus], 'announceBus feeds uiBus');
  approx(audio.announceBus.gain.value, announceLoudGain());

  // UI sound routes into uiBus, not sfxGain.
  const oscBeforeUi = audio.ctx.oscillators.length;
  assert.equal(audio.play('ui'), true);
  const uiOsc = audio.ctx.oscillators[oscBeforeUi];
  assert.ok(uiOsc.connections[0].connections.includes(audio.uiBus), 'ui routes to uiBus');
  assert.equal(uiOsc.connections[0].connections.includes(audio.sfxGain), false);

  // Announcement routes into announceBus -> uiBus, not sfxGain.
  const oscBeforeAnn = audio.ctx.oscillators.length;
  assert.equal(audio.play('ann_first_blood'), true);
  const annOsc = audio.ctx.oscillators[oscBeforeAnn];
  assert.ok(annOsc.connections[0].connections.includes(audio.announceBus), 'ann_* routes to announceBus');
  assert.equal(annOsc.connections[0].connections.includes(audio.sfxGain), false);

  // Announcement independent gap = 0.4s: rejected at +0.39s, allowed at +0.40s.
  audio.ctx.currentTime += .39;
  assert.equal(audio.play('ann_first_blood'), false, 'ann_* blocked within 0.4s gap');
  audio.ctx.currentTime += .01;
  assert.equal(audio.play('ann_first_blood'), true, 'ann_* allowed once 0.4s gap elapses');

  // 6-channel setVolumes: explicit ui works even when sfx=0; ambience=0 silences river bed; voice scales TTS.
  audio.ctx.currentTime += 1;
  audio.setVolumes({ master: .8, sfx: 0, music: .5, ui: .75, ambience: 0, voice: .5 });
  assert.equal(audio.uiVolume, .75);
  assert.equal(audio.ambienceVolume, 0);
  assert.equal(audio.voiceVolume, .5);
  assert.equal(audio.uiBus.gain.events.at(-1)[1], .75);
  assert.equal(audio.play('hit'), false, 'sfx=0 silences combat SFX');
  assert.equal(audio.play('ui'), true, 'explicit ui>0 stays audible when sfx=0');
  assert.equal(audio.play('ann_double_kill'), true, 'announcements stay audible via uiBus when sfx=0');

  audio.setVolumes({ sfx: .5 });
  assert.equal(audio.uiVolume, .75, 'explicit uiVolume is preserved when sfx changes');
  approx(audio.voice.volume, .8 * .5 * .5);

  // ambience=0 prevents ambient_river from starting while ambience=1 allows it.
  const world = { player: { ...MAP.river[1], alive: true } };
  audio.syncAreaSounds(world);
  assert.equal(audio.areaVoices.size, 0, 'ambience=0 suppresses ambient beds');
  audio.setVolumes({ ambience: 1 });
  audio.syncAreaSounds(world);
  assert.equal(audio.areaVoices.size, 1, 'ambience=1 restores ambient beds');
});

test('GAP-491: 2.5s noise buffers with 0.02s head-tail crossfade, RMS norm, randomized seed and playback offsets', async () => {
  assert.equal(NOISE_BUFFER_DURATION_SEC, 2.5);
  assert.equal(NOISE_CROSSFADE_SEC, .02);

  const a1 = await unlockFull(new GameAudio());
  const a2 = await unlockFull(new GameAudio());
  assert.notEqual(a1.noiseSeed, 731, 'seed is no longer hardcoded to 731');
  assert.notEqual(a1.noiseSeed, a2.noiseSeed, 'distinct GameAudio instances get randomized seeds');

  const expectedLen = Math.floor(a1.ctx.sampleRate * 2.5);
  assert.equal(a1.noiseBuffer.length, expectedLen, 'white noise buffer is 2.5s');
  assert.equal(a1.brownNoiseBuffer.length, expectedLen, 'brown noise buffer is 2.5s');

  // Verify RMS normalization for both white and brown buffers.
  const rmsOf = buf => {
    const d = buf.getChannelData(0);
    let sq = 0;
    for (let i = 0; i < d.length; i++) sq += d[i] * d[i];
    return Math.sqrt(sq / d.length);
  };
  approx(rmsOf(a1.noiseBuffer), NOISE_TARGET_RMS, 1e-4, 'white noise RMS normalized');
  approx(rmsOf(a1.brownNoiseBuffer), NOISE_TARGET_RMS, 1e-4, 'brown noise RMS normalized');

  // Verify 0.02s head-tail crossfade creates seamless loop boundary on brown noise & alters only fade region.
  const ctx = a1.ctx;
  const fadeSamples = Math.floor(ctx.sampleRate * .02);
  const withFade = makeNoiseBuffer(ctx, 'brown', 12345, 2.5, .02, NOISE_TARGET_RMS).getChannelData(0);
  const noFade = makeNoiseBuffer(ctx, 'brown', 12345, 2.5, 0, NOISE_TARGET_RMS).getChannelData(0);
  const seamJumpFade = Math.abs(withFade[0] - withFade[withFade.length - 1]);
  let maxStep = 0;
  for (let i = fadeSamples + 1; i < 4000; i++) maxStep = Math.max(maxStep, Math.abs(withFade[i] - withFade[i - 1]));
  assert.ok(seamJumpFade <= maxStep * 2, `seamless brown loop seam (${seamJumpFade} <= ${maxStep * 2})`);
  // Confirm head crossfade region genuinely blended head and tail.
  let fadeDiff = 0;
  for (let i = 0; i < fadeSamples; i++) fadeDiff += Math.abs(withFade[i] - noFade[i]);
  assert.ok(fadeDiff > 1, '0.02s head-tail crossfade modifies fade window');

  // reseed() deterministically rebuilds noise buffers.
  a1.reseed(424242);
  a2.reseed(424242);
  assert.deepEqual([...a1.noiseBuffer.getChannelData(0).slice(0, 64)], [...a2.noiseBuffer.getChannelData(0).slice(0, 64)]);
  a2.reseed(999999);
  assert.notDeepEqual([...a1.noiseBuffer.getChannelData(0).slice(0, 64)], [...a2.noiseBuffer.getChannelData(0).slice(0, 64)]);

  // _noise uses looping playback with varied randomized start offsets instead of always offset 0.
  const srcBefore = a1.ctx.sources.length;
  for (let i = 0; i < 5; i++) a1._noise(.1, .1, 1400);
  const added = a1.ctx.sources.slice(srcBefore);
  assert.equal(added.length, 5);
  assert.ok(added.every(s => s.loop === true), '_noise enables looping for seamless wraparound');
  const offsets = added.map(s => s.starts[0][1]);
  assert.ok(offsets.every(o => Number.isFinite(o) && o >= 0 && o < 2.5), 'offsets stay within 2.5s buffer');
  assert.equal(new Set(offsets).size, 5, 'consecutive _noise calls start at distinct buffer offsets');
});

test('GAP-492: spatialInput nodes disconnect when voice finishes or sweeps, and dispose() tears down entire graph', async () => {
  const audio = await unlockFull();
  const listener = { x: 0, y: 0 };

  // 1. Positioned attack (>8 units so gain + lowpass filter + panner are all created).
  const g0 = audio.ctx.gains.length, f0 = audio.ctx.filters.length, p0 = audio.ctx.panners.length;
  const o0 = audio.ctx.oscillators.length, s0 = audio.ctx.sources.length;
  assert.equal(audio.play('attack', 'blue', { x: 14, y: 0 }, listener), true);
  const osc = audio.ctx.oscillators[o0];
  const src = audio.ctx.sources[s0];
  const spatialGain = osc.connections[0].connections[0];
  const spatialFilter = spatialGain.connections[0];
  const spatialPanner = spatialFilter.connections[0];
  const cueSend = audio.ctx.gains.slice(g0).find(g => g.connections.includes(audio.sfxReverbSend));
  assert.ok(spatialGain && spatialFilter.kind === 'filter' && spatialPanner.kind === 'panner');
  assert.ok(audio.ctx.filters.length > f0 && audio.ctx.panners.length > p0);

  // While playing, spatial nodes remain connected.
  assert.equal(spatialGain.disconnects, 0);
  assert.equal(spatialFilter.disconnects, 0);
  assert.equal(spatialPanner.disconnects, 0);

  // Finishing only one of the two sources must not disconnect shared spatial chain yet.
  osc.finish();
  assert.equal(spatialGain.disconnects, 0);
  assert.equal(spatialFilter.disconnects, 0);
  assert.equal(spatialPanner.disconnects, 0);

  // Finishing the remaining source disconnects the entire spatial chain and send once.
  src.finish();
  assert.equal(spatialGain.disconnects, 1);
  assert.equal(spatialFilter.disconnects, 1);
  assert.equal(spatialPanner.disconnects, 1);
  assert.equal(cueSend.disconnects, 1);
  assert.equal(audio.activeVoiceCount(), 0);

  // 2. sweep() cleans up expired voices whose onended did not fire.
  audio.ctx.currentTime += 1;
  const o1 = audio.ctx.oscillators.length;
  assert.equal(audio.play('hit', 'blue', { x: -12, y: 0 }, listener), true);
  const hitSpatial = audio.ctx.oscillators[o1].connections[0].connections[0];
  const hitFilter = hitSpatial.connections[0];
  const hitPanner = hitFilter.connections[0];
  assert.equal(hitSpatial.disconnects, 0);
  audio.ctx.currentTime += 1;
  audio.sweep();
  assert.equal(hitSpatial.disconnects, 1);
  assert.equal(hitFilter.disconnects, 1);
  assert.equal(hitPanner.disconnects, 1);

  // 3. Global dispose() stops & disconnects persistent buses, sustained voices, TTS, and closes AudioContext.
  assert.equal(audio.areaStart('z1', 'area_mage_ult'), true);
  assert.equal(audio.startBreathVoice(), true);
  assert.equal(audio.startRecallChannel(), true);
  const areaVoice = audio.areaVoices.get('z1');
  const breathVoice = audio.breathVoice;
  const recallVoice = audio.recallVoice;
  audio.update(); // start music voices

  const persistentNodes = [
    audio.outputGain, audio.waveshaper, audio.trimGain, audio.postGain, audio.limiter,
    audio.master, audio.sfxGain, audio.uiBus, audio.announceBus, audio.combatCompressor, audio.routineGain,
    audio.musicGain, audio.musicMix, audio.musicLowpass, audio.explorationGain, audio.battleLayerGain,
    audio.musicDelay, audio.musicDelayLp, audio.musicDelayFb, audio.musicDelayWet,
    audio.reverb, audio.reverbReturn, audio.musicReverbSend, audio.sfxReverbSend
  ];
  const ctx = audio.ctx;
  audio.dispose();

  assert.equal(audio.disposed, true);
  assert.equal(audio.ctx, null);
  assert.equal(ctx.closed, 1, 'dispose closes AudioContext');
  assert.equal(audio.voice.disposed, true, 'dispose tears down AnnounceVoice');
  assert.equal(audio.areaVoices.size, 0);
  assert.equal(audio.breathVoice, null);
  assert.equal(audio.recallVoice, null);
  assert.equal(audio.voices.size, 0);
  assert.equal(audio.active.size, 0);
  assert.equal(audio.musicActive.size, 0);
  assert.ok(areaVoice.sources.every(s => s.disconnects >= 1), 'area voice sources disconnected');
  assert.ok(breathVoice.sources.every(s => s.disconnects >= 1), 'breathVoice sources disconnected');
  assert.ok(recallVoice.sources.every(s => s.disconnects >= 1), 'recallVoice sources disconnected');
  assert.ok(persistentNodes.every(n => n && n.disconnects === 1), 'all persistent graph nodes disconnected once');

  // Idempotent second dispose() and no-op after dispose.
  assert.doesNotThrow(() => audio.dispose());
  assert.equal(ctx.closed, 1);
  assert.equal(await audio.unlock(), false);
  assert.equal(audio.play('ui'), false);
});

test('GAP-539: shared applyEnvelope aligns L1.env (linear attack .002, hold, setTarget d/5+.00674, .008 zero tail)', async () => {
  assert.equal(ENV_DEFAULT_ATTACK_SEC, .002);
  assert.equal(ENV_DECAY_FLOOR_SEC, .00674);
  assert.equal(ENV_TAIL_SEC, .008);

  // Direct applyEnvelope with default attack/tail and explicit hold.
  const p1 = makeParam(1);
  const end1 = applyEnvelope(p1, 2, .25, .2, { hold: .05 });
  const expectedTc = .2 / 5 + .00674;
  approx(end1, 2 + .002 + .05 + .2 + .008);
  assert.equal(p1.events[0][0], 'set');
  assert.equal(p1.events[0][1], 0);
  approx(p1.events[0][2], 2);
  assert.equal(p1.events[1][0], 'linear');
  approx(p1.events[1][1], .25);
  approx(p1.events[1][2], 2.002);
  assert.equal(p1.events[2][0], 'set');
  approx(p1.events[2][1], .25);
  approx(p1.events[2][2], 2.052);
  assert.equal(p1.events[3][0], 'target');
  assert.equal(p1.events[3][1], 0);
  approx(p1.events[3][2], 2.052);
  approx(p1.events[3][3], expectedTc);
  assert.equal(p1.events[4][0], 'set');
  approx(p1.events[4][1], .25 * Math.exp(-.2 / expectedTc));
  approx(p1.events[4][2], 2.252);
  assert.equal(p1.events[5][0], 'linear');
  assert.equal(p1.events[5][1], 0);
  approx(p1.events[5][2], 2.26);

  // _tone, _noise, and _fm all share applyEnvelope (no exponential attack on _tone, no instant jump on _noise).
  const audio = await unlockFull();

  const o0 = audio.ctx.oscillators.length;
  audio._tone(440, .15, 'sine', .2, 0, null, 'sfx', null, { hold: .03 });
  const toneEnv = audio.ctx.oscillators[o0].connections[0].gain.events;
  assert.deepEqual(toneEnv.slice(0, 3).map(e => e[0]), ['set', 'linear', 'set'], '_tone uses linear attack + hold');
  approx(toneEnv[1][2], 1.002, 1e-9, '_tone default linear attack is 0.002s');
  assert.equal(toneEnv[3][0], 'target', '_tone decays via setTargetAtTime');
  approx(toneEnv[3][3], .15 / 5 + .00674, 1e-9, '_tone decay timeConstant is d/5 + 0.00674');
  assert.deepEqual(toneEnv.at(-1).slice(0, 2), ['linear', 0], '_tone closes with 0.008s linear zero tail');
  approx(toneEnv.at(-1)[2] - toneEnv.at(-2)[2], .008);

  const s0 = audio.ctx.sources.length;
  audio._noise(.12, .1, 1400);
  const noiseEnv = audio.ctx.sources[s0].connections[0].connections[0].gain.events;
  assert.equal(noiseEnv[0][0], 'set');
  assert.equal(noiseEnv[0][1], 0, '_noise starts from 0 rather than jumping directly to peak');
  assert.equal(noiseEnv[1][0], 'linear', '_noise has linear attack ramp');
  approx(noiseEnv[1][1], .1);
  approx(noiseEnv[1][2], 1.002, 1e-9, '_noise default attack is 0.002s');
  assert.equal(noiseEnv[2][0], 'target', '_noise decays via setTargetAtTime');
  approx(noiseEnv[2][3], .12 / 5 + .00674);
  assert.deepEqual(noiseEnv.at(-1).slice(0, 2), ['linear', 0], '_noise closes with 0.008s linear zero tail');
  approx(noiseEnv.at(-1)[2] - noiseEnv.at(-2)[2], .008);

  const fm0 = audio.ctx.oscillators.length;
  audio._fm(440, 220, 120, .2, .12, 0, null, 'sfx', null, { attack: .005, hold: .01 });
  const fmEnv = audio.ctx.oscillators[fm0].connections[0].gain.events;
  assert.equal(fmEnv[1][0], 'linear');
  approx(fmEnv[1][2], 1.005);
  assert.equal(fmEnv[2][0], 'set');
  approx(fmEnv[2][2], 1.015);
  assert.equal(fmEnv[3][0], 'target');
  approx(fmEnv[3][3], .2 / 5 + .00674);
  assert.deepEqual(fmEnv.at(-1).slice(0, 2), ['linear', 0]);

  // Graceful fallback on minimal AudioParam mocks lacking linearRampToValueAtTime/setTargetAtTime.
  const calls = [];
  const minimal = {
    setValueAtTime(...a) { calls.push(['set', ...a]); },
    exponentialRampToValueAtTime(...a) { calls.push(['exp', ...a]); }
  };
  assert.doesNotThrow(() => applyEnvelope(minimal, 1, .2, .1));
  assert.ok(calls.length >= 3);
});
