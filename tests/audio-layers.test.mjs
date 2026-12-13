import assert from 'node:assert/strict';
import test from 'node:test';
import { GameAudio, scheduleAnnounces } from '../dist/audio.js';

function param(value = 1) {
  return {
    value,
    targets: [],
    cancellations: [],
    setValueAtTime(value) { this.value = value; },
    exponentialRampToValueAtTime() {},
    setTargetAtTime(value, time, smoothing) { this.targets.push([value, time, smoothing]); },
    cancelScheduledValues(time) { this.cancellations.push(time); }
  };
}

function node(properties = {}) {
  return {
    connections: [],
    connect(target) { this.connections.push(target); },
    start() {},
    stop() {},
    ...properties
  };
}

class FakeAudioContext {
  state = 'running';
  currentTime = 1;
  sampleRate = 100;
  destination = node();
  oscillators = [];
  buffers = [];

  createGain() { return node({ gain: param() }); }
  createDelay() { return node({ delayTime: param() }); }
  createBiquadFilter() { return node({ frequency: param() }); }
  createDynamicsCompressor() {
    return node({ threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() });
  }
  createBuffer(channels, length) { return { getChannelData: () => new Float32Array(length) }; }
  createOscillator() {
    const oscillator = node({ frequency: param() });
    this.oscillators.push(oscillator);
    return oscillator;
  }
  createBufferSource() {
    const source = node();
    this.buffers.push(source);
    return source;
  }
}

async function unlock(audio = new GameAudio()) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'AudioContext');
  Object.defineProperty(globalThis, 'AudioContext', { configurable: true, value: FakeAudioContext });
  try {
    assert.equal(await audio.unlock(), true);
    return audio;
  } finally {
    if (previous) Object.defineProperty(globalThis, 'AudioContext', previous);
    else delete globalThis.AudioContext;
  }
}

test('menu bypasses the layer gains and both battle layers share one sequencer and output', async () => {
  const audio = await unlock();
  const { ctx, musicGain, explorationGain, battleLayerGain } = audio;
  assert.deepEqual(explorationGain.connections, [musicGain]);
  assert.deepEqual(battleLayerGain.connections, [musicGain]);
  assert.deepEqual(musicGain.connections, [audio.master, audio.musicDelay]);

  audio.update();
  assert.ok(ctx.oscillators.length > 0);
  assert.ok(ctx.oscillators.every(tone => tone.connections[0].connections[0] === musicGain));
  assert.equal(ctx.buffers.length, 0);

  audio.setTrack('battle');
  audio.setBattleMusicMix({ exploration: 1, battle: 0 });
  ctx.oscillators.length = 0;
  audio.update();
  const tones = ctx.oscillators;
  const kick = tones.find(tone => tone.frequency.value === 150);
  assert.ok(kick);
  assert.equal(kick.connections[0].connections[0], battleLayerGain);
  assert.ok(tones.length > 1);
  assert.ok(tones.filter(tone => tone !== kick).every(tone => tone.connections[0].connections[0] === explorationGain));
  assert.equal(ctx.buffers.length, 1);
  assert.equal(ctx.buffers[0].connections[0].connections[0].connections[0], battleLayerGain);

  const nextStep = audio.musicStep;
  const nextTime = audio.nextMusic;
  const active = audio.musicActive.size;
  audio.setBattleMusicMix({ exploration: .3, battle: 1 });
  assert.equal(audio.musicActive.size, active);
  assert.equal(audio.musicStep, nextStep);
  assert.equal(audio.nextMusic, nextTime);
  assert.deepEqual(explorationGain.gain.targets, [[.3, ctx.currentTime, .03]]);
  assert.deepEqual(battleLayerGain.gain.targets, [[0, ctx.currentTime, .03], [1, ctx.currentTime, .03]]);
});

test('mix inputs clamp at both ends, ignore invalid samples and reset with a new battle track', async () => {
  const audio = new GameAudio();
  audio.setTrack('battle');
  audio.setBattleMusicMix({ exploration: 1.5, battle: -.5 });
  await unlock(audio);
  const { explorationGain, battleLayerGain } = audio;
  assert.equal(explorationGain.gain.value, 1);
  assert.equal(battleLayerGain.gain.value, 0);

  audio.setBattleMusicMix({ exploration: Number.NaN, battle: Infinity });
  audio.setBattleMusicMix({ exploration: '0', battle: 0 });
  assert.deepEqual(explorationGain.gain.targets, []);
  assert.deepEqual(battleLayerGain.gain.targets, []);

  audio.setBattleMusicMix({ exploration: -3, battle: 3 });
  assert.deepEqual(explorationGain.gain.targets, [[0, 1, .03]]);
  assert.deepEqual(battleLayerGain.gain.targets, [[1, 1, .03]]);
  audio.setTrack('menu');
  audio.setBattleMusicMix({ exploration: 0, battle: 0 });
  audio.setTrack('battle');
  assert.deepEqual(explorationGain.gain.targets, [[0, 1, .03], [1, 1, .03]]);
  assert.deepEqual(battleLayerGain.gain.targets, [[1, 1, .03]]);
});

test('each eligible queued announcement schedules one shared duck and each result skips it', async () => {
  const audio = await unlock();
  audio.setTrack('battle');
  const { ctx, musicGain, explorationGain, battleLayerGain } = audio;
  const { plays } = scheduleAnnounces([
    { key: 'first_blood', priority: 2 },
    { key: 'double_kill', priority: 1 }
  ], ctx.currentTime, 0);

  assert.equal(plays.length, 2);
  const startedAt = ctx.currentTime;
  for (const play of plays) {
    ctx.currentTime = startedAt + play.delaySec;
    const previousTargets = musicGain.gain.targets.length;
    audio.play('ann_' + play.key);
    assert.equal(musicGain.gain.targets.length, previousTargets);
    if (play.duck) audio.duck(.5, play.occupySec);
    assert.deepEqual(musicGain.gain.targets.slice(previousTargets), [
      [.25, ctx.currentTime, .04],
      [.5, ctx.currentTime + play.occupySec, .12]
    ]);
  }
  assert.deepEqual(musicGain.gain.cancellations, plays.map(play => startedAt + play.delaySec));

  for (const key of ['victory', 'defeat']) {
    const [play] = scheduleAnnounces([{ key }], ctx.currentTime, 0).plays;
    assert.equal(play.duck, false);
    audio.play('ann_' + key);
    audio.play(key);
  }
  assert.equal(musicGain.gain.targets.length, 4);
  assert.deepEqual(explorationGain.gain.targets, []);
  assert.deepEqual(battleLayerGain.gain.targets, []);

  audio.setBattleMusicMix({ exploration: .6, battle: .8 });
  assert.equal(musicGain.gain.targets.length, 4);
  assert.equal(musicGain.gain.cancellations.length, 2);
});
