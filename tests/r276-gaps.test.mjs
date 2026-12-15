import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GameAudio, TRACK_CONFIG, skillSoundName } from '../dist/audio.js';
import { World } from '../dist/sim.js';

function audioFixture() {
  const audio = new GameAudio();
  audio.ctx = { state: 'running', currentTime: 1 };
  audio.jitterRandom = () => .5;
  const tones = [], noises = [], steps = [];
  audio._tone = (...args) => tones.push(args);
  audio._noise = (...args) => noises.push(args);
  const stepMusic = audio._stepMusic.bind(audio);
  audio._stepMusic = (...args) => { steps.push(args[0]); stepMusic(...args); };
  return { audio, tones, noises, steps };
}

const phase = a => [a.musicStep, a.nextMusic, a.musicBar];
const silenceModes = [
  ['mute', a => a.setMuted(true), a => a.setMuted(false)],
  ['master slider', a => a.setVolumes({ master: 0 }), a => a.setVolumes({ master: .8 })],
  ['legacy master setter', a => a.setVolume(0), a => a.setVolume(.8)],
  ['music slider', a => a.setVolumes({ music: 0 }), a => a.setVolumes({ music: .5 })]
];
for (const track of ['menu', 'battle']) {
  for (const [label, silence, restore] of silenceModes) {
    test(`GAP-542: ${track} ${label} advances phase without scheduling and resumes the same step`, () => {
      const a = audioFixture(), ref = audioFixture();
      a.audio.setTrack(track);
      ref.audio.setTrack(track);
      const duration = a.audio.stepDur();
      const update = t => {
        a.audio.ctx.currentTime = ref.audio.ctx.currentTime = t;
        a.audio.update(); ref.audio.update();
        assert.deepEqual(phase(a.audio), phase(ref.audio));
      };
      update(1);
      silence(a.audio);
      const before = [a.tones.length, a.noises.length, a.steps.length];
      const count = TRACK_CONFIG[track].stepsPerBar * 2 + 3;
      for (let i = 1; i <= count; i++) update(1 + i * duration);
      assert.ok(a.audio.musicStep >= count, 'the muted timeline did not freeze');
      assert.deepEqual([a.tones.length, a.noises.length, a.steps.length], before,
        'silent volume does not create music synthesis nodes');
      const atRestore = phase(a.audio);
      restore(a.audio);
      assert.deepEqual(phase(a.audio), atRestore, 'changing gain never seeks to a bar or resets nextMusic');
      const refCount = ref.steps.length;
      for (let i = count + 1; i <= count + 4; i++) update(1 + i * duration);
      assert.ok(a.steps.length > before[2]);
      assert.deepEqual(a.steps.slice(before[2]), ref.steps.slice(refCount), 'resumption uses the live phase');
    });
  }
}

test('GAP-542: zero gain advances a finite result score to its end without replaying it', () => {
  for (const track of ['victory', 'defeat']) {
    const { audio, tones, noises, steps } = audioFixture();
    audio.setTrack(track);
    audio.setMuted(true);
    const duration = audio.stepDur();
    for (let i = 0; i < TRACK_CONFIG[track].score.length + 2; i++) {
      audio.ctx.currentTime = 1 + i * duration;
      audio.update();
    }
    assert.equal(audio.musicStep, TRACK_CONFIG[track].score.length);
    audio.setMuted(false);
    audio.ctx.currentTime += duration;
    audio.update();
    assert.deepEqual([tones.length, noises.length, steps.length], [0, 0, 0]);
  }
});

function arena(heroId = 'fighter') {
  const world = new World({ heroId, noBots: true, noSpawns: true, autoBuy: false });
  const player = world.player;
  const enemy = world.entities.find(e => e.type === 'hero' && e.team !== player.team);
  const ally = world.entities.find(e => e.type === 'hero' && e.team === player.team && e !== player);
  Object.assign(player, { x: 0, y: 0 });
  Object.assign(enemy, { x: 1, y: 0 });
  enemy.visibleTo[player.team] = true;
  world._buildGrid();
  player.skillLevels = [1, 1, 1];
  player.mp = player.maxMp;
  return { world, player, enemy, ally };
}

function spyCues(audio) {
  const calls = [];
  audio.play = (key, ...args) => { calls.push([key, ...args]); return true; };
  return { calls, confirmations: () => calls.filter(([key]) => key === 'skill_hit') };
}

test('GAP-545: only successful player skill hits against visible enemy heroes confirm; no replay or queue drain', () => {
  const { world, player, enemy, ally } = arena();
  const { audio } = audioFixture();
  const { confirmations } = spyCues(audio);
  world._damage(player, enemy, 10, 'true', 'attack', false, true);
  world._damage(enemy, player, 10, 'true', 'skill');
  world._damage(player, enemy, 10, 'true', 'passive');
  audio.playPlayerSkillHits(world);
  assert.equal(confirmations().length, 0);

  enemy.visibleTo[player.team] = false;
  world._damage(player, enemy, 10, 'true', 'skill');
  audio.playPlayerSkillHits(world);
  enemy.visibleTo[player.team] = true;
  audio.playPlayerSkillHits(world);
  assert.equal(confirmations().length, 0, 'hidden hits are not replayed on reveal');

  const tower = world.entities.find(e => e.type === 'tower');
  const shake = targetId => ({ kind: 'skill', sourceId: player.id, targetId });
  world.hitShakes.push(shake(ally.id), shake(tower.id), shake(-1));
  enemy.invisibleTimer = 1;
  world.hitShakes.push(shake(enemy.id));
  audio.playPlayerSkillHits(world);
  enemy.invisibleTimer = 0;
  assert.equal(confirmations().length, 0);

  assert.ok(world._damage(player, enemy, 10, 'true', 'skill') > 0);
  world.hitShakes.push({ ...world.hitShakes.at(-1) }); // resonance's additional shake
  const before = world.hitShakes.slice();
  audio.playPlayerSkillHits(world);
  audio.playPlayerSkillHits(world);
  assert.deepEqual(confirmations(), [['skill_hit', player.team]]);
  assert.deepEqual(world.hitShakes, before, 'camera shake ownership stays with app');
});

test('GAP-545: actual synchronous tank S2 command and subsequent audio tick confirm exactly once', () => {
  const { world, player, enemy } = arena('tank');
  const { audio } = audioFixture();
  const { confirmations, calls } = spyCues(audio);
  const app = fs.readFileSync(new URL('../dist/app.js', import.meta.url), 'utf8');
  const start = app.indexOf('function command(cmd,{quiet=false}={}){');
  const end = app.indexOf('\nfunction aimAt', start);
  assert.ok(start >= 0 && end > start);
  const command = new Function('world', 'audio', 'battleState', 'skillSoundName',
    'advanceTutorial', 'handledRejectEvents', 'notify', `${app.slice(start, end)}\nreturn command;`)(
    world, audio, () => ({ inputBlocked: false }), skillSoundName, () => {}, new WeakSet(), () => {});
  const hp = enemy.hp;
  assert.ok(command({ type: 'cast', slot: 1, x: enemy.x, y: enemy.y }).ok);
  assert.ok(enemy.hp < hp);
  assert.equal(calls[0][0], skillSoundName(player.heroId, 1));
  assert.equal(confirmations().length, 1, 'immediate cast confirms before step clears hitShakes');
  audio.tickBattleSounds(world);
  assert.equal(confirmations().length, 1, 'audio tick does not confirm the command twice');
});

test('GAP-545: delayed fighter skill confirms at real impact, not cast or repeated audio ticks', () => {
  const { world, player, enemy } = arena();
  const { audio } = audioFixture();
  const { confirmations } = spyCues(audio);
  assert.ok(world.command({ type: 'cast', slot: 0, x: enemy.x, y: enemy.y }).ok);
  audio.tickBattleSounds(world);
  assert.equal(confirmations().length, 0);
  world.step(.05);
  audio.tickBattleSounds(world);
  assert.equal(confirmations().length, 0);
  world.step(.05);
  audio.tickBattleSounds(world);
  audio.tickBattleSounds(world);
  assert.deepEqual(confirmations(), [['skill_hit', player.team]]);
});

test('GAP-545: skill_hit has its own two-note SFX synthesis and no repeat inside cooldown', () => {
  const { audio, tones, noises } = audioFixture();
  assert.equal(audio.play('skill_hit'), true);
  assert.equal(audio.play('skill_hit'), false);
  assert.deepEqual(tones.map(t => t[0]), [1046.5, 1567.98]);
  assert.ok(tones.every(t => t[6] === 'sfx'));
  assert.equal(noises.length, 0);
});
