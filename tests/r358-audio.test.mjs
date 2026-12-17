import test from 'node:test';
import assert from 'node:assert/strict';
import { GameAudio, MAX_VOICES, voicePriorityFor } from '../dist/audio.js';
import { World } from '../dist/sim.js';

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

function strike() {
  const world = new World({ heroId: 'fighter', noBots: true, noSpawns: true, autoBuy: false });
  const player = world.player;
  const enemy = world.entities.find(e => e.type === 'hero' && e.team !== player.team);
  Object.assign(player, { x: 0, y: 0 });
  Object.assign(enemy, { x: 1, y: 0 });
  enemy.visibleTo[player.team] = true;
  world._buildGrid();
  assert.ok(world._damage(player, enemy, 10, 'true', 'skill') > 0);
  assert.ok(world.hitShakes.some(h => h.kind === 'skill' && h.sourceId === player.id));
  return world;
}

// Two spatial bursts, with the first scheduled at the second's onset.
// Exercise real admission, per-key limits and burst windows; never insert pool entries.
for (const occupied of [27, 28]) test('r358: local skill confirmation at ' + occupied + '/28 occupied voices', () => {
  const audio = fixture(), world = strike();
  const remote = { x: 11, y: 1 };
  const cues = [
    'atk_chijin_swing', 'atk_panyue_swing', 'atk_yeque_swing',
    'atk_chijin_hit', 'atk_panyue_hit', 'atk_yeque_hit',
    'atk_xingli_charge', 'atk_fengling_charge',
    'atk_xingli_fire', 'atk_fengling_fire', 'monster_spit',
    'monster_spawn',
  ];
  const batches = [[...cues, 'cast_tank_s1', 'fx_drake_breath_warn'],
    [...cues, 'cast_fighter_s1', 'cast_mage_s1'].slice(0, occupied - 14)];
  for (const [i, batch] of batches.entries()) {
    audio.ctx.currentTime = i ? 1.125 : 1;
    for (const key of batch) {
      assert.equal(audio.play(key, 'red', remote, world.player, 24, null, 1, i ? 0 : .125), true, key);
    }
  }
  assert.equal(audio.voices.size, occupied);
  assert.equal(audio.stats.stolen, 0);
  const before = [...audio.voices];
  const warning = before.find(v => v.key === 'fx_drake_breath_warn');
  assert.ok(warning);
  assert.equal(Math.min(...before.map(v => v.prio)), 45);
  const play = audio.play.bind(audio);
  let attempts = 0;
  audio.play = (key, ...args) => {
    if (key === 'skill_hit') attempts++;
    return play(key, ...args);
  };
  audio.playPlayerSkillHits(world);
  const confirmations = () => [...audio.voices].filter(v => v.key === 'skill_hit');
  assert.equal(confirmations().length, 1, 'real local skill hit must receive a voice');
  assert.ok(audio.voices.has(warning));
  assert.ok(confirmations()[0].prio < warning.prio);
  assert.equal(audio.stats.capped, 0);
  assert.equal(audio.stats.stolen, occupied === 28 ? 1 : 0);
  assert.ok(before.filter(v => !audio.voices.has(v)).every(v => v.prio === 45));
  assert.equal(audio.voices.size, 28);
  assert.equal(audio.maxVoices, MAX_VOICES);
  assert.equal(MAX_VOICES, 28);
  assert.equal(play('skill_hit', world.player.team), false, 'same-onset cooldown retained');
  audio.ctx.currentTime += .25;
  audio.playPlayerSkillHits(world);
  assert.equal(attempts, 1, 'no replay after cooldown');
});

test('r358: skill confirmation does not displace damage, healing or warnings', () => {
  const confirmation = voicePriorityFor('skill_hit');
  assert.ok(confirmation > voicePriorityFor('attack'));
  for (const cue of ['player_hurt', 'fx_heal', 'fx_drake_breath_warn']) {
    assert.ok(confirmation < voicePriorityFor(cue), cue);
  }
});
