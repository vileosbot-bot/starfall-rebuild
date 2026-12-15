import test from 'node:test';
import { World } from '../dist/sim.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  GameAudio,
  scheduleAnnounces,
  STRUM_NOTES, strumNote,
  CHORD_PROGRESSION,
  MELODY_NOTES,
  ARP_PATTERNS,
  midiToFreq
} from '../dist/audio.js';

function makeParam(initial = 0) {
  return {
    value: initial,
    targets: [],
    cancelledAt: [],
    setValueAtTime(v) { this.value = v; },
    cancelScheduledValues(t) { this.cancelledAt.push(t); },
    setTargetAtTime(v, t, tc) { this.value = v; this.targets.push([v, t, tc]); },
    exponentialRampToValueAtTime(v) { this.peak = Math.max(this.peak || 0, v); }
  };
}

function createFakeAudioEnv() {
  const created = { gains: [], oscillators: [], sources: [], filters: [], delays: [], compressors: [], panners: [] };
  class FakeAudioContext {
    constructor() {
      this.state = 'running';
      this.currentTime = 1;
      this.sampleRate = 44100;
      this.destination = { kind: 'destination' };
    }
    async resume() { this.state = 'running'; }
    createGain() {
      const node = { kind: 'gain', gain: makeParam(1), connections: [], connect(dest) { this.connections.push(dest); }, disconnect() {} };
      created.gains.push(node);
      return node;
    }
    createDelay(maxDelayTime = 1) {
      const node = { kind: 'delay', maxDelayTime, delayTime: makeParam(0), connections: [], connect(dest) { this.connections.push(dest); }, disconnect() {} };
      created.delays.push(node);
      return node;
    }
    createStereoPanner() {
      const node = { kind: 'panner', pan: makeParam(0), connections: [], connect(dest) { this.connections.push(dest); }, disconnect() {} };
      created.panners.push(node);
      return node;
    }
    createDynamicsCompressor() {
      const node = { kind: 'compressor', threshold: makeParam(-24), knee: makeParam(30), ratio: makeParam(12), attack: makeParam(.003), release: makeParam(.25), connections: [], connect(dest) { this.connections.push(dest); } };
      created.compressors.push(node);
      return node;
    }
    createBiquadFilter() {
      const node = { kind: 'filter', type: 'lowpass', frequency: makeParam(350), connections: [], connect(dest) { this.connections.push(dest); }, disconnect() {} };
      created.filters.push(node);
      return node;
    }
    createBuffer(channels, length) {
      const data = new Float32Array(length);
      return { channels, length, getChannelData() { return data; } };
    }
    createOscillator() {
      const node = { kind: 'oscillator', type: 'sine', frequency: makeParam(440), connections: [], connect(dest) { this.connections.push(dest); }, disconnect() {}, start(t) { this.startedAt = t; }, stop(t) { this.stoppedAt = t; } };
      created.oscillators.push(node);
      return node;
    }
    createBufferSource() {
      const node = { kind: 'bufferSource', buffer: null, connections: [], connect(dest) { this.connections.push(dest); }, disconnect() {}, start(t) { this.startedAt = t; }, stop(t) { this.stoppedAt = t; } };
      created.sources.push(node);
      return node;
    }
  }
  return { FakeAudioContext, created };
}

function makeSpiedAudio() {
  const audio = new GameAudio();
  const tones = [];
  const noises = [];
  audio.ctx = { state: 'running', currentTime: 10 };
  audio.master = { gain: makeParam(.8 * .38) };
  audio.sfxGain = { gain: makeParam(.9) };
  audio.musicGain = { gain: makeParam(.5) };
  audio.noiseBuffer = {};
  audio._tone = (...args) => tones.push(args);
  audio._noise = (...args) => noises.push(args);
  return { audio, tones, noises };
}

test('aT 16-bar chord progression, oT melody, I1 arp patterns, and midiToFreq match reference data', () => {
  const expectedAT = [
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
  assert.equal(CHORD_PROGRESSION.length, 16);
  for (let i = 0; i < 16; i++) {
    assert.deepEqual(CHORD_PROGRESSION[i], expectedAT[i], `bar ${i} bass/pad matches original aT`);
  }
  assert.equal(MELODY_NOTES.length, 48);
  assert.deepEqual(MELODY_NOTES[0], [0, 74, 2, .8]);
  assert.deepEqual(MELODY_NOTES[47], [126, 72, 2, .55]);
  assert.deepEqual(ARP_PATTERNS, [
    [0, 1, 2, 3, 2, 1, 2, 3],
    [0, 2, 1, 3, 0, 2, 3, 1],
    [3, 2, 1, 0, 1, 2, 3, 2]
  ]);
  assert.equal(midiToFreq(69), 440);
  assert.ok(Math.abs(midiToFreq(57) - 220) < 1e-9);
  assert.ok(Math.abs(midiToFreq(60) - 261.6255653) < 1e-5);
});

test('step duration matches 66 BPM eighth-note for menu and 108 BPM sixteenth-note for battle', () => {
  const audio = new GameAudio();
  assert.equal(audio.track, 'menu');
  assert.ok(Math.abs(audio.stepDur() - 60 / 66 / 2) < 1e-12, 'menu stepDur = 60/66/2');
  assert.ok(Math.abs(audio.stepDur('battle') - 60 / 108 / 4) < 1e-12, 'battle stepDur = 60/108/4');
  audio.setTrack('battle');
  assert.equal(audio.track, 'battle');
  assert.ok(Math.abs(audio.stepDur() - 60 / 108 / 4) < 1e-12);
  audio.setTrack('menu');
  assert.equal(audio.track, 'menu');
  assert.ok(Math.abs(audio.stepDur() - 60 / 66 / 2) < 1e-12);
});

test('menu track schedules pad, bass, fifth bass, arp (from bar 5), and bell/flute melody across 16 bars with zero drums', () => {
  const { audio, tones, noises } = makeSpiedAudio();
  const s = audio.stepDur('menu');
  const perStep = [];
  for (let step = 0; step < 128; step++) {
    const before = tones.length;
    audio.update();
    perStep.push(tones.slice(before));
    audio.ctx.currentTime += s;
  }

  assert.equal(noises.length, 0, 'menu track emits zero drum noise');
  assert.equal(tones.filter(t => t[5] === 50 && t[0] === 150).length, 0, 'menu track emits zero kick drums');
  assert.ok(tones.every(t => t[6] === 'music'), 'all scheduled menu notes target music bus');

  // Pad & root bass at bar starts (steps 0, 8, 16, ..., 120)
  for (let bar = 0; bar < 16; bar++) {
    const stepTones = perStep[bar * 8];
    const chord = CHORD_PROGRESSION[bar];
    const rootBass = stepTones.find(t => Math.abs(t[0] - midiToFreq(chord.bass)) < 1e-3 && Math.abs(t[1] - s * 7) < 1e-6);
    assert.ok(rootBass, `bar ${bar} triggers root bass (MIDI ${chord.bass}) lasting 7 steps`);
    for (const midi of chord.pad) {
      const padTone = stepTones.find(t => Math.abs(t[0] - midiToFreq(midi)) < 1e-3 && t[1] > s * 3.5);
      assert.ok(padTone, `bar ${bar} triggers pad note MIDI ${midi}`);
    }
  }

  // Fifth bass on odd bars (1,3,5,7,9,11,13) at step 4, half velocity of root bass
  for (let bar = 1; bar < 15; bar += 2) {
    const stepTones = perStep[bar * 8 + 4];
    const fifth = stepTones.find(t => Math.abs(t[0] - midiToFreq(CHORD_PROGRESSION[bar].bass + 7)) < 1e-3 && Math.abs(t[1] - s * 3) < 1e-6);
    assert.ok(fifth, `odd bar ${bar} beat 5 triggers fifth bass (bass+7)`);
    assert.ok(Math.abs(fifth[3] - .08) < 1e-6, 'fifth bass has half level of root bass');
  }

  // Arp starts at bar 4 (5th bar), not before
  for (let step = 0; step < 32; step++) {
    const arpInEarly = perStep[step].filter(t => Math.abs(t[1] - .42) < 1e-6);
    assert.equal(arpInEarly.length, 0, `no arp in early step ${step} of cycle 0`);
  }
  let arpCount = 0;
  for (let bar = 4; bar < 16; bar++) {
    const pat = ARP_PATTERNS[(bar >> 2) % ARP_PATTERNS.length];
    for (let r = 0; r < 8; r++) {
      const expectedFreq = midiToFreq(CHORD_PROGRESSION[bar].pad[pat[r]] + 12);
      const expectedLevel = (r % 2 === 0 ? .55 : .38) * .11;
      const hit = perStep[bar * 8 + r].find(t => Math.abs(t[0] - expectedFreq) < 1e-3 && Math.abs(t[1] - .42) < 1e-6);
      assert.ok(hit, `bar ${bar} step ${r} triggers expected arp pitch`);
      assert.ok(Math.abs(hit[3] - expectedLevel) < 1e-6, `bar ${bar} step ${r} has alternating accent`);
      arpCount++;
    }
  }
  assert.equal(arpCount, 96, 'bars 4..15 trigger 96 arpeggio notes');

  // Cycle 0 melody plays all 48 notes as bell (triangle at original MIDI)
  for (const [step, midi] of MELODY_NOTES) {
    const bell = perStep[step].find(t => Math.abs(t[0] - midiToFreq(midi)) < 1e-3 && t[2] === 'triangle' && t[1] >= .85 - 1e-6);
    assert.ok(bell, `cycle 0 step ${step} plays bell melody MIDI ${midi}`);
  }

  // Cycle 1 melody switches to flute (sine one octave lower: midi - 12)
  const cycle1Start = tones.length;
  for (let step = 0; step < 8; step++) {
    audio.update();
    audio.ctx.currentTime += s;
  }
  const cycle1Bar0 = tones.slice(cycle1Start);
  const fluteFirst = cycle1Bar0.find(t => Math.abs(t[0] - midiToFreq(MELODY_NOTES[0][1] - 12)) < 1e-3 && t[2] === 'sine');
  assert.ok(fluteFirst, 'cycle 1 alternates melody to low-octave sine flute');
});

test('battle track schedules all melodic layers plus kick, snare, and highpass hi-hat across 16 bars', () => {
  const { audio, tones, noises } = makeSpiedAudio();
  audio.setTrack('battle');
  // Identify voice inputs in a clock-only fixture without loading the mix graph.
  const eMelody = {};
  audio.musicChannels.eMelody = eMelody;
  // Bypass initial crossfade attenuation to inspect steady-state amplitudes cleanly
  audio.trackFadeDur = 0;
  const s = audio.stepDur('battle');
  const stepTones = [];
  const stepNoises = [];
  for (let step = 0; step < 256; step++) {
    const t0 = tones.length, n0 = noises.length;
    audio.update();
    stepTones.push(tones.slice(t0));
    stepNoises.push(noises.slice(n0));
    audio.ctx.currentTime += s;
  }

  assert.ok(tones.every(t => t[6] === 'music'), 'all battle tones target music bus');
  assert.ok(noises.every(n => n[4] === 'music'), 'all battle drum noises target music bus');

  // Kicks: every beat (r % 4 === 0) => 64 kicks in 16 bars, 150 -> 50Hz sine 0.18s
  let kicks = 0, snares = 0, hats = 0;
  for (let step = 0; step < 256; step++) {
    const r = step & 15;
    const stepKicks = stepTones[step].filter(t => t[0] === 150 && t[5] === 50 && t[2] === 'sine' && Math.abs(t[1] - .18) < 1e-6);
    assert.equal(stepKicks.length, r % 4 === 0 ? 1 : 0, `kick at battle step ${step}`);
    kicks += stepKicks.length;

    const stepSnares = stepNoises[step].filter(n => Math.abs(n[0] - .12) < 1e-6 && n[5] === 'bandpass');
    assert.equal(stepSnares.length, (r === 4 || r === 12) ? 1 : 0, `snare at battle step ${step}`);
    snares += stepSnares.length;

    const stepHats = stepNoises[step].filter(n => n[0] >= .03 && n[0] <= .05 && n[5] === 'highpass');
    const expectHat = (r % 2 === 0 || r === 7 || r === 15) ? 1 : 0;
    assert.equal(stepHats.length, expectHat, `hi-hat at battle step ${step}`);
    hats += stepHats.length;
  }
  assert.equal(kicks, 64, '64 beat kicks across 16 bars');
  assert.equal(snares, 32, '32 backbeat snares across 16 bars');
  assert.equal(hats, 160, '160 highpass hi-hats across 16 bars');

  // Pad, bass, arp, melody all active in battle cycle
  const battleArps = tones.filter(t => Math.abs(t[1] - .28) < 1e-6 && t[2] === 'triangle');
  assert.equal(battleArps.length, 96, 'battle track triggers 96 arpeggio notes in bars 4..15');
  // GAP-432: the original r301 battle composition uses its own sixteenth
  // grid. Freeze the complete 49-note cue here, not a runtime-derived table.
  // All 256 steps (including rests) must match its note onsets, pitch,
  // duration and velocity; the 1e-3 Hz / 1e-6 s tolerances are unchanged.
  const phrases = [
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
  const expected = phrases.flatMap((notes, bar) => notes.map(([offset, ...note]) => [bar * 16 + offset, ...note]));
  assert.equal(expected.length, 49);
  assert.notDeepEqual(expected.map(([step, midi]) => [step, midi]), MELODY_NOTES.map(([step, midi]) => [step * 2, midi]));
  for (let step = 0; step < 256; step++) {
    const actual = stepTones[step].filter(t => t[7] === eMelody);
    const notes = expected.filter(note => note[0] === step);
    assert.equal(actual.length, notes.length, `battle melody note count at step ${step}`);
    for (const [i, [, midi, length, velocity]] of notes.entries()) {
      const hit = actual[i];
      assert.ok(Math.abs(hit[0] - midiToFreq(midi)) < 1e-3, `battle melody pitch at step ${step}`);
      assert.ok(Math.abs(hit[1] - Math.max(.55, length * s * 1.15)) < 1e-6, `battle melody duration at step ${step}`);
      assert.equal(hit[2], 'triangle');
      assert.ok(Math.abs(hit[3] - velocity * .075) < 1e-6, `battle melody velocity at step ${step}`);
    }
  }
});

test('musicEnabled defaults to true, setMusic toggles scheduling, and musicVolume=0 suppresses scheduling', () => {
  const { audio, tones, noises } = makeSpiedAudio();
  assert.equal(audio.musicEnabled, true, 'GameAudio defaults musicEnabled to true');

  const s = audio.stepDur();
  audio.update();
  assert.ok(tones.length > 0, 'schedules music immediately by default when unlocked');

  // Disable music -> no scheduling
  audio.setMusic(false);
  const countAfterDisable = tones.length + noises.length;
  audio.ctx.currentTime += s * 4;
  audio.update();
  assert.equal(tones.length + noises.length, countAfterDisable, 'setMusic(false) stops update() from scheduling');

  // Re-enable -> resumes immediately
  audio.setMusic(true);
  audio.ctx.currentTime += s;
  audio.update();
  assert.ok(tones.length > countAfterDisable, 'setMusic(true) resumes scheduling');

  // Zero music volume -> no scheduling; restoring volume resumes
  audio.setVolumes({ music: 0 });
  const countAtZero = tones.length + noises.length;
  audio.ctx.currentTime += s * 4;
  audio.update();
  assert.equal(tones.length + noises.length, countAtZero, 'musicVolume=0 suppresses scheduling');

  audio.setVolumes({ music: .5 });
  audio.ctx.currentTime += s;
  audio.update();
  assert.ok(tones.length > countAtZero, 'restoring musicVolume resumes scheduling');
});

test('major SFX duck the music mix and recover; spatial delay and track crossfade wire cleanly', async () => {
  const { FakeAudioContext, created } = createFakeAudioEnv();
  const prevAC = globalThis.AudioContext;
  globalThis.AudioContext = FakeAudioContext;
  try {
    const audio = new GameAudio();
    audio.setVolumes({ master: .8, sfx: .9, music: .6 });
    assert.equal(await audio.unlock(), true);

    // Dry and wet signals both pass through the music slider gain.
    assert.equal(audio.musicMix.connections[0], audio.musicGain);
    // The feedback delay and dry music share the music-only output filter.
    assert.equal(audio.musicGain.connections[0], audio.musicLowpass);
    assert.deepEqual(audio.musicLowpass.connections, [audio.master]);
    // GAP-433: two cross-fed delay nodes, with strictly specified feedback
    // and stereo taps. No volume-bus feedback loop or uncontrolled return.
    assert.deepEqual(created.delays, [audio.musicDelay, audio.musicDelayRight]);
    assert.notEqual(audio.musicDelay, audio.musicDelayRight);
    for (const delay of created.delays) {
      assert.ok(Math.abs(delay.delayTime.value - (60 / 66) * .75) < 1e-6, 'menu delayTime = dotted eighth at 66 BPM');
    }
    assert.deepEqual(audio.musicDelayIn.connections, [audio.musicDelay]);
    assert.equal(audio.musicDelayFb.gain.value, .4);
    assert.equal(audio.musicDelayFbRight.gain.value, .4);
    assert.equal(audio.musicDelayLp.type, 'lowpass');
    assert.equal(audio.musicDelayLp.frequency.value, 2600);
    assert.deepEqual(audio.musicDelayFb.connections, [audio.musicDelayLp]);
    assert.deepEqual(audio.musicDelayLp.connections, [audio.musicDelayRight]);
    assert.deepEqual(audio.musicDelayFbRight.connections, [audio.musicDelay]);
    const [leftPan, rightPan] = [audio.musicDelay, audio.musicDelayRight].map(delay =>
      delay.connections.find(n => n.kind === 'panner'));
    assert.ok(leftPan && rightPan);
    assert.notEqual(leftPan, rightPan);
    assert.equal(leftPan.pan.value, -.65);
    assert.equal(rightPan.pan.value, .65);
    assert.deepEqual(audio.musicDelay.connections, [audio.musicDelayFb, leftPan]);
    assert.deepEqual(audio.musicDelayRight.connections, [audio.musicDelayFbRight, rightPan]);
    assert.deepEqual(leftPan.connections, [audio.musicDelayWet]);
    assert.deepEqual(rightPan.connections, [audio.musicDelayWet]);
    assert.deepEqual(audio.musicMix.connections, [audio.musicGain], 'duck mix feeds the music slider');
    assert.deepEqual(audio.musicGain.connections, [audio.musicLowpass], 'slider gates the combined dry/wet output without feedback');
    assert.deepEqual(audio.musicDelayWet.connections, [audio.musicMix], 'duck and slider gate the delayed return');

    // Start menu music so active music voices exist
    audio.update();
    assert.ok(audio.musicActive.size > 0, 'tracks active music voices for crossfade');

    // Small SFX does NOT duck the music mix
    audio.musicMix.gain.targets.length = 0;
    audio.play('ui');
    assert.equal(audio.musicMix.gain.targets.length, 0, 'ui click does not duck music');

    for (const key of ['victory','defeat','first_blood']) {
      audio.ctx.currentTime += 3;
      const gain = audio.musicMix.gain;
      gain.targets.length = 0;
      const [play] = scheduleAnnounces([{key}],0,0).plays;
      audio.play('ann_'+key);
      assert.equal(gain.targets.length, 0, key+' has no inner duck');
      if (play.duck) audio.duck(.5,play.occupySec);
      const now = audio.ctx.currentTime;
      if (key === 'first_blood') {
        assert.deepEqual(gain.targets, [[.5,now,.04],[1,now+play.occupySec,.12]]);
      } else {
        audio.play(key);
        assert.deepEqual(gain.targets, [], key+' leaves music unchanged on both paths');
      }
    }
    const app = fs.readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
    assert.match(app,/if\(play\.duck\)audio\.duck\(\.5,play\.occupySec\)/);

    for (const key of ['kill','tower','fx_tank_ult_land']) {
      audio.ctx.currentTime += 2;
      audio.musicMix.gain.targets.length = 0;
      const tNow = audio.ctx.currentTime;
      audio.play(key);
      const targets = audio.musicMix.gain.targets;
      assert.equal(targets.length, 2, `${key} schedules duck-down and recovery targets on the music mix`);
      const [downVal, downT, downTc] = targets[0];
      const [upVal, upT, upTc] = targets[1];
      assert.ok(Math.abs(downVal - .65) < 1e-6, `${key} lowers the music mix by 35%`);
      assert.equal(downT, tNow, `${key} ducks immediately`);
      assert.ok(downTc <= .05, `${key} fast duck attack`);
      assert.ok(Math.abs(upVal - 1) < 1e-6, `${key} restores the music mix to unity`);
      assert.ok(upT === downT + .24, `${key} schedules recovery after brief hold`);
      assert.ok(upTc <= .35, `${key} recovers smoothly within 0.35s time constant`);
    }

    // Switching track crossfades out active menu voices and updates delay time for battle
    const activeBeforeSwitch = [...audio.musicActive];
    assert.ok(activeBeforeSwitch.length > 0);
    audio.setTrack('battle');
    assert.equal(audio.track, 'battle');
    assert.equal(audio.musicActive.size, 0, 'previous track voices cleared after fade-out scheduling');
    assert.ok(activeBeforeSwitch.every(e => e.gain.gain.targets.length > 0), 'previous track voices fade out via setTargetAtTime');
    for (const delay of created.delays) {
      assert.ok(Math.abs(delay.delayTime.value - (60 / 108) * .75) < 1e-6, 'battle delayTime updates to dotted eighth at 108 BPM');
    }
  } finally {
    if (prevAC === undefined) delete globalThis.AudioContext;
    else globalThis.AudioContext = prevAC;
  }
});

test('app.js defaults music to true while preserving explicit saved false and wiring track switches', () => {
  const app = fs.readFileSync(path.resolve(import.meta.dirname, '..', 'dist', 'app.js'), 'utf8');
  assert.match(app, /DEFAULT_SETTINGS\s*=\s*\{[^}]*music:true/, 'DEFAULT_SETTINGS sets music:true');
  assert.match(app, /music:typeof saved\.music==='boolean'\?saved\.music:DEFAULT_SETTINGS\.music/, 'preserves explicit saved music=false without overwriting');
  assert.match(app, /<strong>背景音乐<\/strong><small>默认开启[^<]*关闭<\/small>/, 'settings modal copy explains default-on and toggleable');
  assert.match(app, /audio\.setTrack\('battle'\)/, 'startMatch switches to battle track');
  assert.match(app, /audio\.setTrack\('menu'\)/, 'return/settlement switches back to menu track');
  assert.match(app, /addEventListener\('pointerdown',unlockAudio/, 'first pointer gesture unlocks audio on title screen');
  assert.match(app, /addEventListener\('keydown',unlockAudio/, 'first key gesture unlocks audio on title screen');
});

test('strum counts per owner, includes three seconds, resets on timeout and rewind', () => {
  const audio = new GameAudio();
  const a = {}, b = {};
  assert.deepEqual([audio.strum(a,1),audio.strum(a,4),audio.strum(b,4),audio.strum(a,6)], [0,1,0,2]);
  assert.equal(audio.strum(a,9.001),0);
  assert.equal(audio.strum(a,10),1);
  assert.equal(audio.strum(a,9),0);
  const phrase=[76,79,81,83,86,83,81,79];
  assert.deepEqual(STRUM_NOTES,phrase);
  for(const [i,note] of phrase.entries()) {
    assert.equal(strumNote(i),midiToFreq(note));
    assert.equal(strumNote(i+phrase.length),midiToFreq(note));
  }
});

test('each mage basic launch plays one successive pluck, even alongside another ranged attacker', () => {
  const world = new World({heroId:'mage', noBots:true, noSpawns:true});
  const mage = world.player;
  const ally = world.entities.find(e=>e.team===mage.team && e.heroId==='marksman');
  const enemy = world.entities.find(e=>e.type==='hero' && e.team!==mage.team);
  mage.x = ally.x = mage.y = ally.y = enemy.y = 0;
  enemy.x = 2;
  enemy.visibleTo[mage.team] = true;
  world._buildGrid();
  const audio = new GameAudio();
  const {FakeAudioContext} = createFakeAudioEnv();
  audio.ctx = new FakeAudioContext();
  const notes = [];
  audio._tone = (freq,duration,type)=>{ if(type==='triangle') notes.push(freq); };
  assert.ok(world.command({type:'attack',targetId:enemy.id}).ok);
  const stepUntilLaunch = (onStart) => {
    for (let s = 0; s < 16; s++) {
      const hadWindup = !!mage._basicWindup;
      world.step(1/30);
      if (!hadWindup && mage._basicWindup && onStart) onStart();
      if (hadWindup && !mage._basicWindup) return;
    }
    assert.fail('mage basic windup did not release');
  };
  stepUntilLaunch(() => {
    assert.ok(world._basicAttack(ally, enemy));
    ally._basicWindup.at = mage._basicWindup.at;
  });
  audio.playMageBasics(world);
  audio.playMageBasics(world);
  assert.deepEqual(notes,[midiToFreq(76)]);
  mage.attackTimer = 0;
  audio.ctx.currentTime += .15;
  stepUntilLaunch();
  audio.playMageBasics(world);
  assert.deepEqual(notes,[midiToFreq(76),midiToFreq(79)]);
  for(let i=2;i<=8;i++) {
    mage.attackTimer = 0;
    audio.ctx.currentTime += .15;
    stepUntilLaunch();
    audio.playMageBasics(world);
  }
  assert.deepEqual(notes,[76,79,81,83,86,83,81,79,76].map(midiToFreq));
});
