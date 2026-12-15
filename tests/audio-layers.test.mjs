import assert from 'node:assert/strict';
import test from 'node:test';
import { GameAudio, scheduleAnnounces } from '../dist/audio.js';
import { World } from '../dist/sim.js';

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
  sampleRate = 48000;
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
  const { ctx, musicMix, musicGain, explorationGain, battleLayerGain } = audio;
  assert.deepEqual(explorationGain.connections, [musicMix]);
  assert.deepEqual(battleLayerGain.connections, [musicMix]);
  assert.deepEqual(musicMix.connections, [musicGain]);
  // GAP-433: dry and ping-pong return share the duck/slider/filter path;
  // the slider is not itself a feedback send.
  assert.deepEqual(musicGain.connections, [audio.musicLowpass]);
  assert.deepEqual(audio.musicDelayWet.connections, [musicMix]);

  audio.update();
  assert.ok(ctx.oscillators.length > 0);
  assert.ok(ctx.oscillators.every(tone => tone.connections[0].connections[0] === musicMix));
  assert.equal(ctx.buffers.length, 0);

  audio.setTrack('battle');
  audio.setBattleMusicMix({ exploration: 1, battle: 0 });
  ctx.oscillators.length = 0;
  audio.update();
  const tones = ctx.oscillators;
  const kick = tones.find(tone => tone.frequency.value === 150);
  assert.ok(kick);
  // The mono fixture lacks StereoPanner: channel-specific sends keep the
  // same direct layer destination even when the pan node is unavailable.
  const { cDrum, cHat, ePad, eBass } = audio.musicChannels;
  assert.equal(kick.connections[0].connections[0], cDrum);
  assert.ok(cDrum.connections.includes(battleLayerGain));
  assert.ok(tones.length > 1);
  const melodic = tones.filter(tone => tone !== kick);
  assert.ok(melodic.every(tone => [ePad, eBass].includes(tone.connections[0].connections[0])));
  assert.equal(melodic.filter(tone => tone.connections[0].connections[0] === ePad).length, 4);
  assert.equal(melodic.filter(tone => tone.connections[0].connections[0] === eBass).length, 1);
  assert.ok(ePad.connections.includes(explorationGain));
  assert.ok(eBass.connections.includes(explorationGain));
  assert.equal(ctx.buffers.length, 1);
  assert.equal(ctx.buffers[0].connections[0].connections[0].connections[0], cHat);
  assert.ok(cHat.connections.includes(battleLayerGain));

  const nextStep = audio.musicStep;
  const nextTime = audio.nextMusic;
  const active = audio.musicActive.size;
  audio.setBattleMusicMix({ exploration: .3, battle: 1 });
  assert.equal(audio.musicActive.size, active);
  assert.equal(audio.musicStep, nextStep);
  assert.equal(audio.nextMusic, nextTime);
  assert.deepEqual(explorationGain.gain.targets, [[.3, ctx.currentTime, .03]]);
  assert.deepEqual(battleLayerGain.gain.targets, [[1, ctx.currentTime, .03]]);
  assert.deepEqual(audio.musicLayerSends.exploration.dly.gain.targets, explorationGain.gain.targets);
  assert.deepEqual(audio.musicLayerSends.battle.dly.gain.targets, battleLayerGain.gain.targets);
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
  assert.deepEqual(battleLayerGain.gain.targets, [[1, 1, .03], [0, 1, .03]]);
});

test('each eligible queued announcement schedules one shared duck and each result skips it', async () => {
  const audio = await unlock();
  audio.setTrack('battle');
  const { ctx, musicMix, explorationGain, battleLayerGain } = audio;
  const { plays } = scheduleAnnounces([
    { key: 'first_blood', priority: 2 },
    { key: 'double_kill', priority: 1 }
  ], ctx.currentTime, 0);

  assert.equal(plays.length, 2);
  const startedAt = ctx.currentTime;
  for (const play of plays) {
    ctx.currentTime = startedAt + play.delaySec;
    const previousTargets = musicMix.gain.targets.length;
    audio.play('ann_' + play.key);
    assert.equal(musicMix.gain.targets.length, previousTargets);
    if (play.duck) audio.duck(.5, play.occupySec);
    assert.deepEqual(musicMix.gain.targets.slice(previousTargets), [
      [.5, ctx.currentTime, .04],
      [1, ctx.currentTime + play.occupySec, .12]
    ]);
  }
  assert.deepEqual(musicMix.gain.cancellations, plays.map(play => startedAt + play.delaySec));

  for (const key of ['victory', 'defeat']) {
    const [play] = scheduleAnnounces([{ key }], ctx.currentTime, 0).plays;
    assert.equal(play.duck, false);
    audio.play('ann_' + key);
    audio.play(key);
  }
  assert.equal(musicMix.gain.targets.length, 4);
  assert.deepEqual(explorationGain.gain.targets, []);
  assert.deepEqual(battleLayerGain.gain.targets, []);

  audio.setTrack('battle');
  audio.setBattleMusicMix({ exploration: .6, battle: .8 });
  assert.equal(musicMix.gain.targets.length, 4);
  assert.equal(musicMix.gain.cancellations.length, 2);
});

test('slider zero and music off gate the delayed return during a pending duck recovery', async () => {
  const audio=await unlock();
  const {ctx,musicGain,musicMix}=audio;
  assert.deepEqual(audio.musicDelayWet.connections,[musicMix]);
  assert.deepEqual(musicMix.connections,[musicGain]);
  assert.deepEqual(musicGain.connections,[audio.musicLowpass]);
  audio.duck(.5,1);
  ctx.currentTime+=.1;
  audio.setVolumes({music:0});
  assert.deepEqual(musicGain.gain.targets.at(-1),[0,ctx.currentTime,.03]);
  ctx.currentTime+=.1;
  audio.setMusic(false);
  audio.setVolumes({music:.37});
  assert.deepEqual(musicGain.gain.targets.at(-1),[0,ctx.currentTime,.03]);
  assert.deepEqual(musicMix.gain.targets,[[.5,1,.04],[1,2,.12]]);

  ctx.currentTime=2.5;
  audio.setMusic(true);
  assert.deepEqual(musicGain.gain.targets.at(-1),[.37,2.5,.03]);
  audio.setMuted(true);
  assert.deepEqual(audio.outputGain.gain.targets.at(-1),[0,2.5,.03]);
  audio.setMuted(false);
  assert.deepEqual(audio.outputGain.gain.targets.at(-1),[.8,2.5,.03]);
});

function battleWorld() {
  return { time: 0, player: { alive: true, hp: 100, maxHp: 100, _lastSupportCombat: -100 },
    effects: [], _pending: [], entities: [] };
}

test('recent player combat raises emotion and crossfades the live layers, then idle time lowers it', async () => {
  const audio = await unlock();
  const world = battleWorld();
  audio.setTrack('battle');
  audio.tickBattleSounds(world);
  audio.update();
  const active = audio.musicActive.size, step = audio.musicStep, next = audio.nextMusic;
  const explore = audio.explorationGain.gain, battle = audio.battleLayerGain.gain;
  assert.equal(audio.battleEmotion, 0);
  assert.equal(explore.value, 1);
  assert.equal(battle.value, 0);

  world.player._lastSupportCombat = 0;
  world.time = .25;
  audio.tickBattleSounds(world);
  assert.equal(audio.battleEmotion, .375);
  assert.deepEqual(explore.targets.at(-1), [1 - .65 * .375, 1, .03]);
  assert.deepEqual(battle.targets.at(-1), [.375, 1, .03]);
  assert.deepEqual([audio.musicActive.size, audio.musicStep, audio.nextMusic], [active, step, next]);

  audio.tickBattleSounds(world);
  assert.equal(battle.targets.length, 1, 'same simulation time adds no gain automation');
  world.time = 1;
  audio.tickBattleSounds(world);
  assert.equal(audio.battleEmotion, 1);
  assert.equal(explore.targets.at(-1)[0], .35);
  world.time = 2.5;
  audio.tickBattleSounds(world);
  assert.equal(audio.battleEmotion, .8, 'tick crossing the two-second hold decays for only half a second');
  world.time = 5;
  audio.tickBattleSounds(world);
  assert.equal(audio.battleEmotion, 0);
  assert.equal(explore.targets.at(-1)[0], 1);
  assert.equal(battle.targets.at(-1)[0], 0);

  world.player._lastSupportCombat = 5;
  world.time = 5.5;
  audio.tickBattleSounds(world);
  assert.equal(audio.battleEmotion, .75);
  world.player = battleWorld().player;
  world.time = 0;
  audio.tickBattleSounds(world);
  assert.equal(audio.battleEmotion, 0, 'replacing the player resets the mix');
});

test('settlement selects distinct finite scores on the music bus independently of SFX settings', async () => {
  const phrases = [];
  for (const result of ['victory', 'defeat']) {
    const audio = await unlock();
    const { ctx } = audio;
    audio.setTrack('battle');
    audio.update();
    const battleTones = [...audio.musicActive];
    audio.setVolumes({ sfx: 0 });
    audio.play('ann_' + result);
    assert.equal(audio.track, 'battle');
    audio.play(result);
    assert.equal(audio.track, result);
    assert.equal(audio.musicActive.size, 0);
    assert.ok(battleTones.every(({ gain }) => gain.gain.targets.at(-1)[0] === .0001));

    ctx.oscillators.length = 0;
    audio.setMusic(false);
    audio.update();
    assert.equal(ctx.oscillators.length, 0);
    audio.setMusic(true);
    for (let i = 0; i < 8; i++) {
      ctx.currentTime = 1 + .5 * i;
      audio.update();
      audio.play(result);
    }
    assert.equal(ctx.oscillators.length, result === 'victory' ? 16 : 12);
    assert.ok(ctx.oscillators.every(tone => tone.connections[0].connections[0] === audio.musicMix));
    phrases.push(ctx.oscillators.slice(0, 4).map(tone => tone.frequency.value));

    audio.setVolumes({ music: 0 });
    audio.setVolumes({ music: .5 });
    audio.update();
    assert.equal(ctx.oscillators.length, result === 'victory' ? 16 : 12);
    audio.setTrack('menu');
    audio.update();
    assert.ok(ctx.oscillators.length > (result === 'victory' ? 16 : 12));
  }
  assert.notDeepEqual(phrases[0], phrases[1]);
});

test('player death muffles dry and delayed music, then restores cutoff on respawn and track switch', async () => {
  const audio = new GameAudio();
  const world = battleWorld();
  audio.setTrack('battle');
  world.player.alive = false;
  audio.tickBattleSounds(world);
  await unlock(audio);
  const filter = audio.musicLowpass;
  assert.equal(filter.type, 'lowpass');
  assert.equal(filter.frequency.value, 700, 'death before unlock applies at graph creation');
  assert.deepEqual(audio.musicDelayWet.connections, [audio.musicMix]);
  assert.deepEqual(audio.musicMix.connections, [audio.musicGain]);
  assert.deepEqual(audio.musicGain.connections, [filter]);
  assert.deepEqual(filter.connections, [audio.master]);
  assert.deepEqual(audio.sfxGain.connections, [audio.master]);

  audio.tickBattleSounds(world);
  assert.deepEqual(filter.frequency.targets, []);
  world.player.alive = true;
  audio.tickBattleSounds(world);
  world.player.alive = false;
  audio.tickBattleSounds(world);
  audio.play('defeat');
  assert.deepEqual(filter.frequency.targets, [[20000, 1, .09], [700, 1, .09], [20000, 1, .09]]);
});

test('battle sound ticks use the actual simulation hero-hit and death state', async () => {
  const audio = await unlock();
  const world = new World({ heroId: 'mage', noBots: true, noSpawns: true });
  const player = world.player;
  const enemy = world.entities.find(e => e.type === 'hero' && e.team !== player.team);
  audio.setTrack('battle');
  audio.tickBattleSounds(world);
  world._damage(player, enemy, 50, 'true');
  world.step(1/30);
  audio.tickBattleSounds(world);
  assert.ok(audio.battleLayerLevel > 0);
  world._damage(enemy, player, player.maxHp * 2, 'true');
  assert.equal(player.alive, false);
  world.step(1/30);
  audio.tickBattleSounds(world);
  assert.equal(audio.musicLowpass.frequency.targets.at(-1)[0], 700);
});
