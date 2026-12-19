import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { runInNewContext } from 'node:vm';
import { ANN_VARIANT_KEYS, GameAudio, jitterFor, resolvePitch, strumNote } from '../dist/audio.js';
import { World } from '../dist/sim.js';

const app = fs.readFileSync(new URL('../dist/app.js', import.meta.url), 'utf8');
const scene = heroId => new World({ noBots: true, noSpawns: true, autoBuy: false, heroId });

test('GAP-269: only player flash emits a landing hitShake', () => {
  const w = scene('fighter'), h = w.player;
  const enemy = w.entities.find(e => e.type === 'hero' && e.team === 'red');
  Object.assign(h, { x: 0, y: 0, flashCooldown: 0 });
  Object.assign(enemy, { x: 0, y: 0, flashCooldown: 0 });
  w._buildGrid();
  assert.equal(w.command({ type: 'flash', x: 5, y: 0 }).ok, true);
  assert.ok(w.hitShakes.some(s => s.kind === 'flash' && s.amount === .08 && s.sourceId === h.id && s.targetId === h.id));
  const count = w.hitShakes.length;
  assert.equal(w._flash(enemy, 5, 0).ok, true);
  assert.equal(w.hitShakes.length, count);
});

test('GAP-273: player marksman s2 emits a dash hitShake', () => {
  const w = scene('marksman'), h = w.player;
  Object.assign(h, { x: 0, y: 0, skillLevels: [1, 1, 0], mp: h.maxMp, cooldowns: [0, 0, 0] });
  w._buildGrid();
  assert.equal(w._cast(h, 1, 5, 0).ok, true);
  assert.ok(w.hitShakes.some(s => s.kind === 'dash' && s.heroId === 'marksman' && s.amount === .08 && s.sourceId === h.id && s.targetId === h.id));
});

test('GAP-266/267/268: kill has no extra shake; victory and respawn have dedicated shakes', () => {
  assert.ok(!app.includes('renderer?.shake?.(.3)'));
  assert.ok(!app.includes('shake?.(.15,victim'));
  const victory = app.match(/if\(e\.type==='victory'\)\s*\{([\s\S]*?)\n\s*\}/)?.[1];
  assert.ok(victory);
  assert.match(victory, /shakeStrengthForPos\(core,\s*\.25,\s*0\)/);
  assert.match(victory, /queueShake\(core,\s*\.5,\s*\.5\)/);
  assert.match(victory, /for\([^\n]*<=\s*7[^\n]*queueShake\(core,\s*\.15,\s*\.5\s*\+\s*i\s*\*\s*\.27\)/);
  assert.match(app, /if\(e\.type==='respawn'\)\s*\{[^}]*shakeStrengthForPos\(p,\s*\.1,\s*0\)/);
});

test('GAP-270/271: epic slain and spawn shakes use variant delays', () => {
  const slain = app.match(/if\(e\.key==='epic_slain'\)\s*\{([\s\S]*?)\n\s*\}/)?.[1];
  const spawn = app.match(/if\(e\.key==='epic_spawn'\)\s*\{([\s\S]*?)\n\s*\}/)?.[1];
  assert.ok(slain);
  assert.ok(spawn);
  assert.match(slain, /if\(camp\)\s*queueShake\(camp,variant==='star_colossus'\?\.4:\.3,variant==='star_colossus'\?1:1\.8\)/);
  assert.match(spawn, /if\(camp\)\s*queueShake\(camp,variant==='star_colossus'\?\.3:\.2,variant==='star_colossus'\?1\.1:1\.7\)/);
});

const audio = fs.readFileSync(new URL('../dist/audio.js', import.meta.url), 'utf8');

test('GAP-280: audio unlock listeners are permanent and capture all three gestures', () => {
  const gestures = ['pointerdown', 'touchend', 'keydown'];
  const registrations = [];
  const window = new class extends EventTarget {
    addEventListener(type, listener, options) {
      registrations.push({ type, passive: options?.passive, capture: options?.capture, once: !!options?.once });
      super.addEventListener(type, listener, options);
    }
  }();
  const start = app.indexOf('const unlockAudio'), end = app.indexOf('const query', start);
  assert.ok(start >= 0 && end > start, 'audio gesture registration block');
  let unlocks = 0;
  runInNewContext(app.slice(start, end), { window, audio: { unlock() { unlocks++; } } });
  assert.deepEqual(registrations, gestures.map(type => ({ type, passive: true, capture: true, once: false })));
  for (const type of gestures) assert.ok(!app.includes(`removeEventListener('${type}',unlockAudio)`));
  function round(expectedDelta) {
    for (const type of gestures) {
      const before = unlocks;
      window.dispatchEvent(new Event(type));
      assert.equal(unlocks - before, expectedDelta, type);
    }
  }
  round(1); round(1);                 // Active page unlocks on every gesture, not just once.
  window.__starfallMobileRoom = {};   // Parked parent mixer must stay silent.
  round(0);
  delete window.__starfallMobileRoom;
  round(1);                          // Same listeners are still installed on return.
});

test('GAP-277/279: enemy pitch variants are whitelisted and announcements have zero jitter', () => {
  assert.deepEqual(ANN_VARIANT_KEYS, [
    'ann_first_blood', 'ann_double_kill', 'ann_triple_kill', 'ann_quadra_kill', 'ann_penta_kill',
    'ann_killing_spree', 'ann_unstoppable', 'ann_legendary', 'ann_shutdown', 'ann_ace',
    'ann_tower_destroyed', 'ann_epic_slain', 'ann_super_minions'
  ]);
  for (const key of [...ANN_VARIANT_KEYS, 'ann_match_start', 'ann_epic_spawn']) {
    assert.equal(jitterFor(key), 0, key);
    for (const random of [0, 1]) {
      assert.equal(resolvePitch(key, 'blue', random), 1, key);
      assert.equal(resolvePitch(key, 'red', random), ANN_VARIANT_KEYS.includes(key) ? .84 : 1, key);
    }
  }
});

test('attack and Xingli fire use fixed pitch only with a strum index', () => {
  const player = new GameAudio();
  player.ctx = { state: 'running', currentTime: 1 };
  const tones = [];
  player._tone = frequency => tones.push(frequency);
  player._noise = () => {};
  function firstTone(key, index = null) {
    player.ctx.currentTime++;
    tones.length = 0;
    player.play(key, 'blue', null, null, 18, index);
    return tones[0];
  }
  for (const random of [0, 1]) {
    player.jitterRandom = () => random;
    for (const key of ['attack', 'atk_xingli_fire']) {
      assert.equal(firstTone(key, 2), strumNote(2), key);
    }
    assert.equal(firstTone('attack'), 230 * (random ? 1.03 : .97));
    assert.equal(firstTone('atk_xingli_fire'), strumNote(0) * (random ? 1.02 : .98));
  }
});

test('GAP-278: compressor and volume smoothing match the specified constants', () => {
  assert.match(audio, /limiter\.threshold\.value\s*=\s*-9\s*;/);
  assert.match(audio, /limiter\.knee\.value\s*=\s*6\s*;/);
  assert.match(audio, /limiter\.ratio\.value\s*=\s*8\s*;/);
  assert.match(audio, /limiter\.attack\.value\s*=\s*\.003\s*;/);
  assert.match(audio, /limiter\.release\.value\s*=\s*\.2\s*;/);
  const gain = audio.match(/^[ \t]*_gain\(\)\s*\{([\s\S]*?)^[ \t]*\}/m)?.[1];
  assert.ok(gain);
  assert.equal((gain.match(/,now,\.03\)/g) || []).length, 3);
  assert.ok(!gain.includes(',now,.04)'));
});
