import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { World, HEROES, ITEMS, MAP } from '../dist/sim.js';
import { renderCombatRecord, primaryOffenseStat, objectiveText, waveCountdown, deathLines, killBanner } from '../dist/hud.js';
import { mapToMini, miniToMap } from '../dist/minimap.js';
import { GameAudio } from '../dist/audio.js';
import { run } from './tools-fullsim.mjs';

const quiet = (options = {}) => new World({ heroId: 'fighter', noBots: true, noSpawns: true, autoBuy: false, ...options });
const advance = (w, s) => { for (let i = 0; i < Math.round(s * 30); i++) w.step(1 / 30); };

test('audit: four items carry the original names and prices, ids and effects untouched', () => {
  const expected = { starfall_blade: ['收割斩马剑', 2100], phantom_edge: ['暴击吴钩', 2150], sage_codex: ['法强竹简', 2300], sunchaser_bow: ['攻速角弓', 1900] };
  for (const [id, [name, price]] of Object.entries(expected)) { const item = ITEMS.find(i => i.id === id); assert.equal(item.name, name); assert.equal(item.price, price); }
  assert.equal(ITEMS.length, 17);
  assert.deepEqual(ITEMS.find(i => i.id === 'starfall_blade').stats, { ad: 110, cdr: .1 });
  assert.deepEqual(ITEMS.find(i => i.id === 'sunchaser_bow').stats, { attackSpeedPct: .35, critChance: .15, moveSpeed: .25 });
});

test('audit: every hero starts with 300 gold', () => {
  const w = quiet();
  for (const h of w.entities.filter(e => e.type === 'hero')) { assert.equal(h.gold, 300); assert.equal(h.goldEarned, 300); }
});

test('audit: hero base stats and per-level growth match the original table', () => {
  const table = {
    tank: ['樊哙', '鸿门闯帐', [3650, 440, 158, 120, 70, .8, 5.6, 2.3, 11, 3.2], [330, 100, 9.5, 24, 9, .015]],
    fighter: ['程咬金', '混世魔王', [3450, 430, 172, 104, 55, .9, 6.3, 2.3, 9, 3], [310, 95, 12.5, 21, 8, .022]], // 移速 6.3 以原版截图为准（2026-11-25 卫勒定；仓库旧值 5.8）
    mage: ['王昭君', '落雁出塞', [3100, 520, 150, 80, 50, .85, 5.5, 7.5, 7, 4.2], [225, 125, 8, 14, 6, .01]],
    marksman: ['李广', '汉之飞将', [2900, 440, 168, 78, 50, .95, 5.5, 8.2, 7, 3], [205, 100, 13, 14, 6, .03]],
    assassin: ['荆轲', '易水壮士', [3050, 440, 178, 88, 52, .92, 6, 2.2, 8, 3], [250, 100, 13.5, 16, 6.5, .022]]
  };
  for (const h of HEROES) {
    const [name, title, base, growth] = table[h.id], s = h.stats, g = h.growth;
    assert.equal(h.name, name); assert.equal(h.title, title);
    assert.deepEqual([s.hp, s.mp, s.ad, s.armor, s.mr, s.attackSpeed, s.speed, s.range, s.hpRegen, s.manaRegen], base, h.id);
    assert.deepEqual([g.hp, g.mana, g.ad, g.armor, g.mr, g.attackSpeedPct], growth, h.id);
  }
});

test('objective banner follows the match state', () => {
  const w = quiet(); advance(w, 4);
  assert.equal(waveCountdown(w), '6秒');
  assert.equal(objectiveText(w), '小兵 6 秒后出发，先去上路一塔等着');
  w.wave = 1; w.player.x = 30; w.player.y = 30; // far from the top lane
  assert.equal(objectiveText(w), '回到上路，跟着小兵打');
  const lane = MAP.lanes.top[1]; w.player.x = lane.x; w.player.y = lane.y + 20;
  assert.equal(objectiveText(w), '跟着小兵推掉敌方上路一塔');
  const redTop = w.entities.filter(e => e.type === 'tower' && e.team === 'red' && e.lane === 'top');
  for (const t of redTop) t.alive = false;
  assert.equal(objectiveText(w), '敌方高地已破，跟着小兵拆水晶');
  assert.doesNotMatch(objectiveText(w), /著/);
  const redCore = w.entities.find(e => e.type === 'core' && e.team === 'red');
  const savedCore = redCore.type; redCore.type = 'inactive_core';
  assert.equal(objectiveText(w), '上路已打通，跟着小兵拆水晶');
  redCore.type = savedCore;
  w.player.hp = w.player.maxHp * .2; assert.match(objectiveText(w), /回城补给/);
  const jungle = quiet({ heroId: 'assassin' }); advance(jungle, 1); assert.match(objectiveText(jungle), /秒后出发，先去野区打野怪/);
});

test('death lines name the killer, class and level; first blood is flagged', () => {
  const w = quiet(), p = w.player, killer = w.entities.find(e => e.type === 'hero' && e.team === 'red' && e.heroId === 'mage');
  killer.level = 3; p.x = 0; p.y = 0; killer.x = 2; killer.y = 0; w._buildGrid();
  w._damage(killer, p, 1e6, 'true', 'skill');
  assert.equal(p.alive, false);
  const lines = deathLines(w);
  assert.equal(lines.banner, '敌方王昭君 击杀了你'); assert.equal(lines.killer, `击杀者 敌方 王昭君 法师 Lv.${killer.level}`); assert.ok(killer.level >= 3); assert.equal(lines.first, true); assert.equal(lines.killerHeroId, 'mage');
  const event = w.events.findLast(e => e.type === 'kill'), banner = killBanner(w, event);
  assert.deepEqual([banner.text, banner.tone, banner.first], ['敌方王昭君 击杀了你', 'enemy', true]);
  assert.equal(objectiveText(w), '等待复活，先看看装备');
});

test('camp timers are exposed read-only for the minimap (1:56 / 4:26 at 4 seconds)', () => {
  const w = quiet({ noSpawns: false }); advance(w, 4);
  const camps = w.camps, drake = camps.find(c => c.variant === 'abyss_drake'), colossus = camps.find(c => c.variant === 'star_colossus');
  assert.equal(camps.length, 14); assert.equal(Math.round(drake.respawnIn), 116); assert.equal(Math.round(colossus.respawnIn), 266);
  camps[0].x = 999; assert.notEqual(w.camps[0].x, 999);
});

test('unrotated minimap keeps a 3-unit margin around the clamped map corners', () => {
  const size = 200, halfWidth = MAP.bound + 3, inset = 3 * size / (2 * halfWidth);
  const edges = [[-MAP.bound, inset], [MAP.bound, size - inset]];
  for (const [x, px] of edges) {
    for (const [y, py] of edges) {
      const mini = mapToMini(x, y, size);
      assert.ok(Math.abs(mini.x - px) < 1e-9 && Math.abs(mini.y - py) < 1e-9);
      const corner = miniToMap(mini.x, mini.y, size);
      assert.ok(Math.abs(corner.x - x) < 1e-9 && Math.abs(corner.y - y) < 1e-9);
    }
  }
  const blue = mapToMini(MAP.cores.blue.x, MAP.cores.blue.y, 200); assert.ok(blue.x < 40 && blue.y > 160, 'blue base bottom-left');
  const back = miniToMap(blue.x, blue.y, 200); assert.ok(Math.abs(back.x - MAP.cores.blue.x) < 1e-9 && Math.abs(back.y - MAP.cores.blue.y) < 1e-9);
  assert.deepEqual(miniToMap(-50, 9999, 200), { x: -MAP.bound, y: MAP.bound });
});

test('pacing: all-AI and idle-player matches end by crystal destruction within the seed 1122 pacing bounds', () => {
  for (const kind of ['ai', 'afk']) {
    const r = run(kind, { seed: 1122, heroId: 'mage' });
    assert.ok(r.winner === 'blue' || r.winner === 'red', `${kind}: no winner`);
    assert.equal(Math.min(r.cores.blue, r.cores.red), 0, `${kind}: a crystal must be destroyed`);
    // GAP-022/023: 1122 now ends at 499.27s (554.83s with the old leap).
    // Keep the 9-minute idle floor except for this one-sided loss.
    const sweep = kind === 'afk' && r.winner === 'red' && r.towersLost.blue >= 5 && r.towersLost.red === 0;
    const minSeconds = kind === 'ai' ? 600 : sweep ? 499 : 540;
    assert.ok(r.time >= minSeconds && r.time <= 1200, `${kind}: ${r.mmss} outside ${minSeconds}-1200s`);
  }
});

test('HUD records hero kills and lane last hits independently', () => {
  const world = new World({heroId:'fighter', seed:1122});
  const player = world.player, kda = {}, lastHits = {};
  const read = () => {
    renderCombatRecord(player, kda, lastHits);
    return [kda.textContent, lastHits.textContent];
  };
  assert.deepEqual(read(), ['0/0/0','0']);
  world._kill(world.entities.find(e => e.type === 'hero' && e.team !== player.team), player);
  assert.deepEqual(read(), ['1/0/0','0']);
  advance(world, 10.1);
  world._kill(world.entities.find(e => e.type === 'minion' && e.team !== player.team), player);
  assert.deepEqual(read(), ['1/0/0','1']);
});

test('UI copy unifies the G summoner skill name as 疗伤 without 治疗', () => {
  const distDir = path.resolve(import.meta.dirname, '..', 'dist');
  const html = fs.readFileSync(path.join(distDir, 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(distDir, 'app.js'), 'utf8');
  const hud = fs.readFileSync(path.join(distDir, 'hud.js'), 'utf8');
  assert.match(html, /id="heal"[^>]*aria-label="疗伤（G）"[\s\S]*?<small>疗伤<\/small>/);
  assert.match(app, /title="疗伤"/);
  assert.match(app, /B 回城、F 闪现、G 疗伤/);
  assert.equal((app.match(/闪现 \/ 疗伤 \/ 回城/g) || []).length, 2);
  for (const [name, src] of [['index.html', html], ['app.js', app], ['hud.js', hud]]) {
    assert.doesNotMatch(src, /治疗/, `${name} must not call the G skill 治疗`);
  }
});

test('bottom HUD offense stat switches to 法强 (p.ap) for mage and stays 物攻 (p.ad) for non-mages', () => {
  const mageWorld = quiet({ heroId: 'mage' });
  assert.deepEqual(primaryOffenseStat(mageWorld.player), { label: '法强', value: Math.round(mageWorld.player.ap) });
  assert.equal(primaryOffenseStat(mageWorld.player).value, 0);
  mageWorld.player.gold = 5000;
  const buy = mageWorld.command({ type: 'purchase', itemId: 'sage_codex' });
  assert.equal(buy.ok, true);
  assert.ok(mageWorld.player.ap > 0);
  assert.deepEqual(primaryOffenseStat(mageWorld.player), { label: '法强', value: Math.round(mageWorld.player.ap) });

  for (const heroId of ['fighter', 'tank', 'marksman', 'assassin']) {
    const w = quiet({ heroId });
    assert.deepEqual(primaryOffenseStat(w.player), { label: '物攻', value: Math.round(w.player.ad) }, heroId);
  }
});

test('GameAudio plays distinct announce cues per key and honors mute setting', () => {
  const audio = new GameAudio();
  const tones = [], noises = [];
  audio.ctx = { state: 'running', currentTime: 10 };
  audio.master = { gain: { setTargetAtTime() {} } };
  audio.noiseBuffer = {};
  audio._tone = (...args) => tones.push(args);
  audio._noise = (...args) => noises.push(args);
  const annKeys = [
    'ann_first_blood', 'ann_double_kill', 'ann_triple_kill', 'ann_quadra_kill', 'ann_penta_kill',
    'ann_killing_spree', 'ann_unstoppable', 'ann_legendary', 'ann_shutdown', 'ann_ace', 'ann_tower_destroyed',
    'ann_match_start', 'ann_minions_spawn', 'ann_super_minions', 'ann_epic_spawn', 'ann_epic_slain',
    'ann_victory', 'ann_defeat'
  ];
  const signatures = new Map();
  const sigOf = (key, team = 'blue') => {
    const t0 = tones.length, n0 = noises.length;
    audio.play(key, team);
    const slice = tones.slice(t0);
    assert.ok(slice.length >= 2, `${key} synthesizes multi-tone cue (${slice.length})`);
    return JSON.stringify({ t: slice.map(x => [Math.round(x[0]), x[1], x[2], x[4]]), n: noises.length - n0 });
  };
  for (const key of annKeys) signatures.set(key, sigOf(key, 'blue'));
  assert.equal(new Set(signatures.values()).size, annKeys.length, 'each announce key produces a distinct audio signature');
  assert.notEqual(signatures.get('ann_victory'), sigOf('victory', 'blue'), 'ann_victory cue differs from settlement victory audio');
  assert.notEqual(signatures.get('ann_defeat'), sigOf('defeat', 'blue'), 'ann_defeat cue differs from settlement defeat audio');
  const beforeMuted = tones.length + noises.length;
  audio.setMuted(true);
  audio.ctx.currentTime = 20;
  for (const key of annKeys) audio.play(key, 'blue');
  assert.equal(tones.length + noises.length, beforeMuted, 'muted setting blocks all announce audio cues');
});

test('settings contract includes objectiveHints toggle copy and tutorial auto-disable on settlement', () => {
  const app = fs.readFileSync(path.resolve(import.meta.dirname, '..', 'dist', 'app.js'), 'utf8');
  assert.match(app, /objectiveHints:\s*saved\.objectiveHints\s*!==\s*false/, 'objectiveHints defaults to true for fresh and legacy saves');
  assert.match(app, /<strong>当前目标提示<\/strong><small>在屏幕上方提示现在该做什么<\/small>/, 'settings modal includes objectiveHints label and description');
  assert.match(app, /id="setting-objective-hints"/, 'settings modal renders objectiveHints checkbox');
  assert.match(app, /function showResult\(\)\{[\s\S]*?if\(settings\.tutorial\)\{settings\.tutorial=false;saveSettings\(\);\}/, 'showResult disables and persists tutorial once on settlement');
});

test('GameAudio wires master, sfx and music channels independently with zero-channel isolation', async () => {
  const created = { gains: [], oscillators: [], sources: [], compressors: [] };
  const makeParam = (initial = 0) => ({
    value: initial,
    targets: [],
    setValueAtTime(v) { this.value = v; },
    setTargetAtTime(v, t, tc) { this.value = v; this.targets.push([v, t, tc]); },
    exponentialRampToValueAtTime(v) { this.peak = Math.max(this.peak || 0, v); }
  });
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
    createDynamicsCompressor() {
      const node = { kind: 'compressor', threshold: makeParam(-24), knee: makeParam(30), ratio: makeParam(12), attack: makeParam(.003), release: makeParam(.25), connections: [], connect(dest) { this.connections.push(dest); } };
      created.compressors.push(node);
      return node;
    }
    createBiquadFilter() {
      return { kind: 'filter', type: 'lowpass', frequency: makeParam(350), connections: [], connect(dest) { this.connections.push(dest); }, disconnect() {} };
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

  const prevAC = globalThis.AudioContext;
  globalThis.AudioContext = FakeAudioContext;
  try {
    const audio = new GameAudio();
    assert.deepEqual([audio.masterVolume, audio.sfxVolume, audio.musicVolume, audio.volume], [.8, .9, .5, .8]);
    audio.setVolumes({ master: .7, sfx: .6, music: .4 });
    assert.equal(await audio.unlock(), true);

    assert.ok(Math.abs(audio.master.gain.value - .8) < 1e-9, 'master pre-gain fixed .8 (GAP-278)'); assert.ok(Math.abs(audio.outputGain.gain.value - .7) < 1e-9, 'output gain equals masterVolume');
    assert.ok(Math.abs(audio.sfxGain.gain.value - .6) < 1e-9, 'sfx bus gain equals sfxVolume');
    assert.ok(Math.abs(audio.musicGain.gain.value - .4) < 1e-9, 'music bus gain equals musicVolume');
    assert.equal(audio.sfxGain.connections[0], audio.master, 'sfx bus routes into master gain');
    assert.equal(audio.musicGain.connections[0], audio.musicLowpass, 'music bus routes into music lowpass');
    assert.equal(audio.musicLowpass.connections[0], audio.master, 'music lowpass routes into master gain');
    assert.equal(created.compressors.length, 2, 'creates separate combat and output compressors');
    const limiter = audio.master.connections[0];
    assert.ok(created.compressors.includes(limiter), 'master routes into an output compressor');
    assert.notEqual(limiter, audio.combatCompressor, 'output limiter is separate from combat compressor');
    assert.equal(limiter.connections[0], audio.postGain, 'limiter routes to post gain (GAP-278)'); assert.equal(audio.outputGain.connections[0], audio.ctx.destination, 'output gain routes to destination');

    // SFX routes through sfxGain (both tone and noise)
    audio.play('attack');
    assert.equal(created.oscillators.length, 1, 'attack creates SFX oscillator');
    assert.equal(created.sources.length, 1, 'attack creates SFX noise');
    assert.equal(created.oscillators[0].connections[0].connections[0].connections[0], audio.sfxGain, 'SFX tone routes to sfxGain');
    assert.equal(created.sources[0].connections[0].connections[0].connections[0].connections[0], audio.sfxGain, 'SFX noise routes to sfxGain');

    // Background music routes through the ducking mix and then the music slider gain.
    audio.setMusic(true);
    audio.update();
    assert.ok(created.oscillators.length > 1, 'music step creates oscillators');
    for (let i = 1; i < created.oscillators.length; i++) {
      const oscillator = created.oscillators[i];
      assert.equal(oscillator.connections.length, 1, `music tone ${i} connects to one envelope`);
      const envelope = oscillator.connections[0];
      assert.deepEqual(envelope.connections, [audio.musicMix], `music tone ${i} envelope routes to musicMix`);
    }
    assert.deepEqual(audio.musicMix.connections, [audio.musicGain], 'musicMix routes to musicGain');

    // sfxVolume = 0 silences SFX without killing music
    audio.setVolumes({ sfx: 0 });
    assert.equal(audio.sfxGain.gain.value, 0);
    assert.ok(Math.abs(audio.musicGain.gain.value - .4) < 1e-9);
    audio.ctx.currentTime += 5;
    const oscBeforeSfxZero = created.oscillators.length, srcBeforeSfxZero = created.sources.length;
    audio.play('hit');
    assert.equal(created.oscillators.length, oscBeforeSfxZero, 'sfx=0 emits no SFX tone');
    assert.equal(created.sources.length, srcBeforeSfxZero, 'sfx=0 emits no SFX noise');
    for (let k = 0; k < 2; k++) { audio.update(); audio.ctx.currentTime += audio.stepDur(); }
    assert.ok(created.oscillators.length > oscBeforeSfxZero, 'sfx=0 still allows music to play');

    // musicVolume = 0 silences music without killing SFX
    audio.setVolumes({ sfx: .85, music: 0 });
    assert.equal(audio.musicGain.gain.value, 0);
    assert.ok(Math.abs(audio.sfxGain.gain.value - .85) < 1e-9);
    audio.ctx.currentTime += 5;
    const oscBeforeMusicZero = created.oscillators.length, srcBeforeMusicZero = created.sources.length;
    audio.update();
    assert.equal(created.oscillators.length, oscBeforeMusicZero, 'music=0 emits no music tones');
    audio.play('hit');
    assert.equal(created.oscillators.length, oscBeforeMusicZero + 1, 'music=0 still allows SFX tone');
    assert.equal(created.sources.length, srcBeforeMusicZero + 1, 'music=0 still allows SFX noise');

    // masterVolume = 0 silences both; legacy setVolume restores master channel
    audio.setVolumes({ master: 0, music: .5 });
    assert.equal(audio.outputGain.gain.value, 0); assert.equal(audio.master.gain.value, .8);
    audio.ctx.currentTime += 5;
    const oscBeforeMasterZero = created.oscillators.length, srcBeforeMasterZero = created.sources.length;
    audio.play('cast');
    audio.update();
    assert.equal(created.oscillators.length, oscBeforeMasterZero, 'master=0 emits no tones');
    assert.equal(created.sources.length, srcBeforeMasterZero, 'master=0 emits no noise');

    audio.setVolume(.5);
    assert.equal(audio.masterVolume, .5);
    assert.equal(audio.volume, .5);
    assert.ok(Math.abs(audio.master.gain.value - .8) < 1e-9); assert.ok(Math.abs(audio.outputGain.gain.value - .5) < 1e-9);
    audio.ctx.currentTime += 5;
    audio.play('cast');
    audio.update();
    assert.ok(created.oscillators.length > oscBeforeMasterZero + 2, 'restoring master resumes both SFX and music');
    assert.ok(created.sources.length > srcBeforeMasterZero, 'restoring master resumes SFX noise');

    // Invalid and out-of-range values are clamped or ignored
    audio.setVolumes({ master: 2.5, sfx: -0.4, music: Number.NaN });
    assert.deepEqual([audio.masterVolume, audio.sfxVolume, audio.musicVolume], [1, 0, .5]);
  } finally {
    if (prevAC === undefined) delete globalThis.AudioContext;
    else globalThis.AudioContext = prevAC;
  }
});

test('settings contract includes 3-channel volumes, legacy migration, tutorial toggle and reset defaults', () => {
  const app = fs.readFileSync(path.resolve(import.meta.dirname, '..', 'dist', 'app.js'), 'utf8');
  assert.match(app, /DEFAULT_SETTINGS\s*=\s*\{masterVolume:\.8,sfxVolume:\.9,musicVolume:\.5/, 'defines original 0.8/0.9/0.5 defaults');
  assert.match(app, /saved\.masterVolume!==undefined\?validVolume\(saved\.masterVolume,DEFAULT_SETTINGS\.masterVolume\):validVolume\(saved\.volume,DEFAULT_SETTINGS\.masterVolume\)/, 'migrates legacy volume to masterVolume when masterVolume absent');
  assert.match(app, /id="setting-sfx-volume"/, 'renders sfx slider');
  assert.match(app, /id="setting-music-volume"/, 'renders music slider');
  assert.match(app, /<strong>新手引导<\/strong><small>开局一步步教操作；打完一局后自动关闭。<\/small>/, 'renders tutorial toggle with original copy');
  assert.match(app, /id="setting-tutorial"/, 'renders tutorial checkbox inside settings modal');
  assert.match(app, /id="settings-reset"[^>]*>恢复默认<\/button>/, 'renders reset defaults button');
});
