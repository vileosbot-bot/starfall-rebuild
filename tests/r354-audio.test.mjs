import test from 'node:test';
import assert from 'node:assert/strict';
import { BASIC_SOUNDS, GameAudio, locate, MAX_VOICES } from '../dist/audio.js';
import { MAP, World } from '../dist/sim.js';

function fixture() {
  const audio = new GameAudio();
  const param = () => ({
    value: 0, writes: [],
    setTargetAtTime(...v) { this.writes.push(v); },
    setValueAtTime() {}, cancelScheduledValues() {},
    linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {},
  });
  const node = () => ({
    connect() {}, disconnect() {}, start() {}, stops: [],
    stop(at) { this.stops.push(at); },
  });
  audio.ctx = {
    state: 'running', currentTime: 1,
    createGain: () => ({ ...node(), gain: param() }),
    createBiquadFilter: () => ({ ...node(), frequency: param(), Q: param() }),
    createStereoPanner: () => ({ ...node(), pan: param() }),
    createOscillator: () => ({ ...node(), frequency: param() }),
    createBufferSource: node,
  };
  audio.noiseBuffer = {};
  audio.sfxGain = node();
  return audio;
}

const writes = voice => voice.spatial.gain.writes.length + (voice.panner?.pan.writes.length ?? 0);

test('stationary area writes collapse to one update pair without dropping movement or lifecycle', () => {
  const audio = fixture(), zone = { x: 6, y: 0, style: 'spin' };
  const world = { player: { x: 0, y: 0 }, _zones: [zone] };
  audio.ambienceVolume = 0;
  audio.syncAreaSounds(world);
  const voice = audio.areaVoices.get(zone);
  assert.ok(voice);
  // 180 render polls at 60 Hz; do not count initialization .value writes.
  for (let i = 1; i <= 180; i++) {
    audio.ctx.currentTime = 1 + i / 60;
    audio.syncAreaSounds(world);
  }
  assert.equal(writes(voice), 2, '180 unchanged polls retain just the first automation pair');
  world.player.x = 1;
  audio.syncAreaSounds(world);
  assert.equal(writes(voice), 4);
  assert.deepEqual(voice.spatial.gain.writes.at(-1), [locate(5, 0, 24).gain, 4, .03]);
  assert.deepEqual(voice.panner.pan.writes.at(-1), [locate(5, 0, 24).pan, 4, .03]);
  world.paused = true;
  audio.syncAreaSounds(world);
  assert.equal(audio.areaVoices.has(zone), false);
  assert.ok(voice.sources.every(source => source.stops[0] === 4.25));
  world.paused = false;
  audio.syncAreaSounds(world);
  assert.notEqual(audio.areaVoices.get(zone), voice);
});

test('dragon spatial polling from sim/render deduplicates without delaying warning, spray or death', () => {
  const audio = fixture(), player = { x: 0, y: 0 }, cues = [];
  const drake = { id: 2, type: 'monster', variant: 'abyss_drake', alive: true, x: 8, y: 0, _breathUntil: 1.7 };
  const cast = { kind: 'cast', cone: true, sourceId: 2 };
  const world = { player, time: .2, entities: [drake], effects: [cast], getEntity: () => drake };
  audio.ambienceVolume = 0;
  audio.play = key => { cues.push(key); return true; };
  audio._syncDrakeBreath(world);
  audio.syncAreaSounds(world);
  assert.deepEqual(cues, ['fx_drake_breath_warn']);
  assert.equal(audio.breathVoice, null);
  world.time = .9;
  audio._syncDrakeBreath(world);
  const voice = audio.breathVoice;
  assert.ok(voice);
  assert.deepEqual(cues, ['fx_drake_breath_warn', 'fx_drake_breath']);
  for (let i = 1; i <= 30; i++) {
    audio.ctx.currentTime = 1 + i / 60;
    audio._syncDrakeBreath(world);
    audio.syncAreaSounds(world);
  }
  assert.equal(writes(voice), 2, '60 unchanged hot updates retain just the first automation pair');
  player.y = 1;
  audio._syncDrakeBreath(world);
  assert.equal(writes(voice), 4);
  drake.alive = false;
  audio._syncDrakeBreath(world);
  assert.equal(audio.breathVoice, null);
  assert.deepEqual(cues, ['fx_drake_breath_warn', 'fx_drake_breath']);
  assert.ok(voice.sources.every(source => source.stops[0] === 1.65));
});

test('twelve normal camps emit no area nodes from idle, movement or stop', () => {
  const camps = MAP.camps.filter(c => c.side !== 'neutral');
  assert.equal(camps.length, 12);
  for (const { id, x, y, radius } of camps) {
    const audio = fixture(), world = new World({ heroId: 'fighter', noBots: true, noSpawns: true });
    const player = world.player;
    Object.assign(player, { x, y });
    const check = moving => {
      world.step(1 / 30);
      audio.ctx.currentTime += 1 / 30;
      assert.ok(Math.hypot(player.x - x, player.y - y) < radius, id);
      assert.equal(Math.hypot(player._vx, player._vy) > .25, moving, id);
      audio.syncAreaSounds(world);
      assert.equal(audio.areaVoices.size, 0, id);
      assert.equal(audio.active.size, 0, id);
    };
    check(false);
    assert.ok(world.command({ type: 'move', x: 0, y: 0 }).ok);
    check(true);
    assert.ok(world.command({ type: 'stop' }).ok);
    check(false);
  }
});

test('remote routine traffic leaves local hit confirmation and drake warning playable', () => {
  const audio = fixture(), player = { id: 1, team: 'blue', x: 0, y: 0 };
  const victim = { id: 2, type: 'hero', team: 'red', visibleTo: { blue: true } };
  const drake = { id: 3, variant: 'abyss_drake', x: 18, y: 2 };
  const hit = { kind: 'skill', sourceId: 1, targetId: 2 };
  const warning = { kind: 'cast', cone: true, sourceId: 3 };
  const world = { player, hitShakes: [hit], effects: [warning], getEntity: id => id === 2 ? victim : drake };
  const play = audio.play.bind(audio), outcomes = [];
  audio.play = (key, ...args) => {
    const accepted = play(key, ...args);
    outcomes.push([key, accepted]);
    return accepted;
  };
  for (const [i, hero] of ['mage', 'marksman', 'fighter', 'tank', 'assassin'].entries()) {
    const attacker = { x: 13 + i, y: i };
    const sounds = BASIC_SOUNDS[hero];
    audio.play(sounds.swing ?? sounds.charge, 'red', attacker, player);
    if (sounds.fire) audio.play(sounds.fire, 'red', attacker, player, undefined, null, 1, .035);
    audio.play(sounds.hit, 'red', attacker, player);
  }
  assert.ok(outcomes.filter(([, accepted]) => accepted).length >= 5);
  audio.playPlayerSkillHits(world);
  audio._syncDrakeBreath(world);
  audio.playPlayerSkillHits(world);
  audio._syncDrakeBreath(world);
  assert.deepEqual(outcomes.filter(([key]) => key === 'skill_hit' || key === 'fx_drake_breath_warn'), [
    ['skill_hit', true], ['fx_drake_breath_warn', true],
  ]);
  assert.equal(audio.stats.capped, 0);
  assert.equal(audio.maxVoices, MAX_VOICES);
  assert.equal(MAX_VOICES, 28);
});

test('spatial update remains correct without a stereo panner', () => {
  const audio = fixture();
  audio.ctx.createStereoPanner = undefined;
  audio.ambienceVolume = 0;
  const zone = { x: 8, y: 0 };
  const world = { player: { x: 0, y: 0 }, _zones: [zone] };
  audio.syncAreaSounds(world);
  const voice = audio.areaVoices.get(zone);
  assert.equal(voice.panner, undefined);
  audio.ctx.currentTime = 2;
  world.player.x = 2;
  audio.syncAreaSounds(world);
  assert.deepEqual(voice.spatial.gain.writes.at(-1), [locate(6, 0, 24).gain, 2, .03]);
});
