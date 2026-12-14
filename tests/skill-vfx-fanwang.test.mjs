import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { HEROES, World } from '../dist/sim.js';
import { GameAudio, skillSoundName } from '../dist/audio.js';
import { VfxController, aimGeometry, prepareFloatingTexts, VFX_PALETTES } from '../dist/vfx.js';
import { launch, serveDist, openGame } from './browser-harness.mjs';

function makeArena(heroId = 'tank') {
  const world = new World({ heroId, noBots: true, noSpawns: true, autoBuy: false, seed: 202616 });
  const player = world.player;
  const enemy = world.entities.find(e => e.type === 'hero' && e.team === 'red');
  player.level = 6;
  player.skillLevels = [3, 3, 2];
  player.mp = player.maxMp = 9999;
  Object.assign(player, { x: 0, y: 0, facing: 0 });
  Object.assign(enemy, { x: 5, y: 0 });
  enemy.hp = enemy.maxHp = 6000;
  enemy.visibleTo.blue = player.visibleTo.red = true;
  world._buildGrid();
  return { world, player, enemy };
}

test('common base: no hero cast ever spawns a western magic circle', () => {
  const r3dSrc = fs.readFileSync(path.resolve(import.meta.dirname, '..', 'dist', 'render3d.js'), 'utf8');
  const r2dSrc = fs.readFileSync(path.resolve(import.meta.dirname, '..', 'dist', 'render.js'), 'utf8');
  assert.doesNotMatch(r3dSrc, /PURPLE_CASTERS/, 'render3d removes PURPLE_CASTERS magic circle mapping');
  assert.doesNotMatch(r3dSrc, /this\.circles\.push/, 'render3d no longer spawns magic circles on cast');
  assert.doesNotMatch(r2dSrc, /for\(let i=0;i<6;i\+\+\)\{const a=i\*TAU\/6\+this\.time/, 'render2d removes 6-spoke magic circle on cast');

  for (const hero of HEROES) {
    const { world, player, enemy } = makeArena(hero.id);
    const vfx = new VfxController();
    Object.assign(enemy, { x: 4, y: 0 });
    world._buildGrid();
    for (let slot = 0; slot < 3; slot++) {
      player.cooldowns[slot] = 0;
      player._castingUntil = 0;
      player.mp = player.maxMp;
      const res = world.command({ type: 'cast', slot, x: enemy.x, y: enemy.y });
      assert.equal(res.ok, true, `${hero.id} slot ${slot} cast ok`);
      vfx.update(world, 1 / 60, 'high', player.team);
      for (let i = 0; i < 7 && player._dash; i++) world.step(.05);
    }
    assert.equal(vfx.stats.magicCirclesSpawned, 0, `${hero.id} spawns zero magic circles`);
    assert.ok(!vfx.decals.some(d => d.kind === 'magicCircle' || d.kind === 'circle'), `${hero.id} has no magic circle decal`);
  }
});

test('common base: 5 aiming indicator geometries + normal cyan-blue vs cancel red', () => {
  const player = { id: 1, x: 0, y: 0, facing: 0, alive: true, team: 'blue' };
  const target = { id: 9, x: 5, y: 1, radius: .75, alive: true, team: 'red' };
  const cases = [
    { castType: 'direction', range: 7.5, width: 2.2, x: 6, y: 0 },
    { castType: 'cone', range: 5.5, angle: 110 * Math.PI / 180, x: 4, y: 2 },
    { castType: 'position', range: 9.5, radius: 4.5, x: 20, y: 0 },
    { castType: 'target', range: 8, targetId: 9, x: 5, y: 1 },
    { castType: 'self', range: 4.5, radius: 4.5, x: 0, y: 0 },
  ];
  for (const c of cases) {
    const g = aimGeometry(c, player, [player, target]);
    assert.equal(g.castType, c.castType);
    assert.equal(g.color, '#2ab8ff');
    assert.equal(g.bright, '#6fd8ff');
    assert.equal(g.cancel, false);
    if (c.castType === 'position') assert.ok(Math.hypot(g.targetX - player.x, g.targetY - player.y) <= c.range + 1e-6);
    if (c.castType === 'target') assert.equal(g.targetEntity?.id, 9);
    const cancelled = aimGeometry({ ...c, cancel: true }, player, [player, target]);
    assert.equal(cancelled.cancel, true);
    assert.equal(cancelled.color, '#ff4a3a');
  }
});

test('common base: 3-tier hit VFX (physical/magic/crit), floating text merge/crit/stagger, and team-colored telegraph', () => {
  const { world, player, enemy } = makeArena('tank');
  const vfx = new VfxController();

  // Physical, magic, and crit hits
  world._damage(player, enemy, 120, 'physical', 'attack', false, false);
  vfx.update(world, 1 / 60, 'high', 'blue');
  assert.equal(vfx.stats.hitsPhysical, 1);
  assert.ok(vfx.particles.some(p => p.kind === 'crescent' && p.color === VFX_PALETTES.common.physWarm), 'physical hit emits warm orange crescent');
  assert.ok(vfx.decals.some(d => d.kind === 'ring' && d.color === VFX_PALETTES.common.physWarm), 'physical hit emits ground ring');

  world._damage(player, enemy, 150, 'magic', 'skill', false, false);
  vfx.update(world, 1 / 60, 'high', 'blue');
  assert.equal(vfx.stats.hitsMagic, 1);
  assert.ok(vfx.particles.some(p => p.kind === 'mote' && p.color2 === VFX_PALETTES.common.magicIce), 'magic hit emits ice-blue motes');
  assert.ok(vfx.decals.some(d => d.kind === 'ring' && d.color === VFX_PALETTES.common.magicIce), 'magic hit emits magic ground ring');

  world._damage(player, enemy, 320, 'physical', 'attack', false, true);
  vfx.update(world, 1 / 60, 'high', 'blue');
  assert.equal(vfx.stats.hitsCrit, 1);
  assert.ok(vfx.particles.some(p => p.kind === 'streak' && p.color2 === VFX_PALETTES.common.critGold), 'crit hit emits diagonal slash streak');

  // Floating text: 0.3s same-source merge + crit 31px italic '!' + anti-overlap stagger
  const merged = prepareFloatingTexts([
    { id: 1, kind: 'text', x: 5, y: 0, life: .7, maxLife: .75, text: '100', amount: 100, dtype: 'physical', critical: false, sourceId: 1, targetId: 2, createdAt: 1.0 },
    { id: 2, kind: 'text', x: 5, y: 0, life: .74, maxLife: .75, text: '80', amount: 80, dtype: 'physical', critical: false, sourceId: 1, targetId: 2, createdAt: 1.2 },
    { id: 3, kind: 'text', x: 5, y: 0, life: .75, maxLife: .75, text: '320', amount: 320, dtype: 'physical', critical: true, sourceId: 1, targetId: 2, createdAt: 1.25 },
  ]);
  assert.equal(merged.length, 2, 'two same-source physical hits within 0.3s merge into one; crit stays distinct');
  assert.equal(merged[0].label, '180');
  assert.equal(merged[0].mergedCount, 2);
  assert.equal(merged[1].label, '320!');
  assert.equal(merged[1].fontSizeBase, 31);
  assert.equal(merged[1].italic, true);
  assert.notEqual(merged[0].liftY, merged[1].liftY, 'adjacent floating numbers stagger vertically');

  // Telegraph enemy red vs ally green-blue
  vfx._spawnTelegraph(2, 2, 4.5, .65, true);
  vfx._spawnTelegraph(-2, -2, 4.5, .65, false);
  const tele = vfx.decals.filter(d => d.kind === 'telegraph');
  assert.equal(tele.length, 2);
  assert.equal(tele[0].color, '#ff4a3a', 'enemy telegraph is red');
  assert.equal(tele[1].color, '#32d6a0', 'ally telegraph is green-blue');
});

test('audio: typed cast_<hero>_<slot> and hit_physical/magic/crit synthesize distinct oscillator nodes', async () => {
  const created = { osc: [], noise: [] };
  const makeParam = v => ({ value: v, setValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} });
  class FakeAudioContext {
    constructor() { this.state = 'running'; this.currentTime = 1; this.sampleRate = 44100; this.destination = {}; }
    async resume() { this.state = 'running'; }
    createGain() { return { gain: makeParam(1), connect() {}, disconnect() {} }; }
    createDynamicsCompressor() { return { threshold: makeParam(0), knee: makeParam(0), ratio: makeParam(1), attack: makeParam(0), release: makeParam(0), connect() {} }; }
    createBiquadFilter() { return { type: 'lowpass', frequency: makeParam(1000), connect() {}, disconnect() {} }; }
    createBuffer(ch, len) { return { getChannelData: () => new Float32Array(len) }; }
    createOscillator() { const n = { type: 'sine', frequency: makeParam(440), connect() {}, disconnect() {}, start() {}, stop() {} }; created.osc.push(n); return n; }
    createBufferSource() { const n = { buffer: null, connect() {}, disconnect() {}, start() {}, stop() {} }; created.noise.push(n); return n; }
  }
  const prevAC = globalThis.AudioContext;
  globalThis.AudioContext = FakeAudioContext;
  try {
    assert.equal(skillSoundName('tank', 0), 'cast_tank_s1');
    assert.equal(skillSoundName('mage', 2), 'cast_mage_ult');
    const audio = new GameAudio();
    await audio.unlock();
    const cues = [
      'hit_physical', 'hit_magic', 'hit_crit',
      'cast_tank_s1', 'fx_tank_s1_impact', 'cast_tank_s2', 'fx_tank_shield_break', 'cast_tank_ult', 'fx_tank_ult_land',
      'cast_mage_s1', 'fx_mage_passive_burst', 'cast_mage_s2', 'fx_mage_s2_burst', 'cast_mage_ult', 'fx_mage_ult_meteor',
    ];
    for (const cue of cues) {
      const before = created.osc.length;
      audio.play(cue, 'blue');
      assert.ok(created.osc.length > before, `${cue} synthesizes oscillator tones`);
      audio.ctx.currentTime += 1;
    }
  } finally {
    if (prevAC === undefined) delete globalThis.AudioContext;
    else globalThis.AudioContext = prevAC;
  }
});

test('Fan Kuai: s1 interpolated dash + cracks/ring, s2 3 orbiting shields + shatter, ult telegraph-before-land + shield mark + 3 rings + 3s fissure + 0.45 shake', () => {
  const { world, player, enemy } = makeArena('tank');
  const vfx = new VfxController();

  // s1: dash intermediate state + impact cracks & ring
  Object.assign(enemy, { x: 6, y: 0 });
  world._buildGrid();
  const hpBefore = enemy.hp;
  assert.ok(world.command({ type: 'cast', slot: 0, x: 7, y: 0 }).ok);
  assert.equal(enemy.hp, hpBefore, 'dash damage waits for contact');
  vfx.update(world, 1 / 60, 'high', 'blue');
  const mid = vfx.visualPos(player);
  assert.equal(mid.active, true, 's1 dash interpolates visually instead of teleporting');
  assert.ok(mid.x > 0 && mid.x < 7.5, 'dash visual is between start and maximum range');
  assert.ok(vfx.ribbons.length >= 2, 's1 spawns dual ribbons');
  assert.ok(vfx.shapes.some(s => s.kind === 'shieldPlate'), 's1 spawns front 3D shield plate');
  // Advance past dash duration to trigger impact
  for (let i = 0; i < 30; i++) {
    world.step(1 / 60);
    vfx.update(world, 1 / 60, 'high', 'blue');
  }
  assert.ok(enemy.hp < hpBefore, 'dash damage settles on contact');
  assert.equal(vfx.stats.tankS1Impacts, 1);
  assert.ok(vfx.decals.some(d => d.kind === 'cracks' && d.life === 1.4), 's1 impact generates 1.4s ground cracks');
  assert.ok(vfx.decals.some(d => d.kind === 'ring' && d.radius === 2.6), 's1 impact generates full-radius 2.6 shock ring');
  assert.ok(vfx.shapes.filter(s => s.kind === 'groundWave').length >= 4, 's1 impact spawns 4 radial ground waves');

  // s2: 5 burst plates + 3 orbiting shield plates + shatter when broken
  player.cooldowns[1] = 0; player._castingUntil = 0;
  assert.ok(world.command({ type: 'cast', slot: 1, x: player.x, y: player.y }).ok);
  assert.ok(player.shield > 0);
  vfx.update(world, 1 / 60, 'high', 'blue');
  const aura = vfx.orbitShields.get(player.id);
  assert.ok(aura, 's2 creates persistent orbiting shield aura');
  assert.equal(aura.plates, 3, 's2 has 3 orbiting 3D shield plates');
  assert.equal(aura.orbitRadius, 2.05);
  assert.equal(aura.angularSpeed, 1.1);
  const angle0 = aura.phase + aura.age * aura.angularSpeed;
  vfx.update(world, .25, 'high', 'blue');
  assert.ok(aura.phase + aura.age * aura.angularSpeed > angle0, 'orbiting shield plates rotate over time');
  // Break shield with true damage -> shatter triggers
  world._damage(enemy, player, player.shield + 50, 'true', 'attack');
  vfx.update(world, 1 / 60, 'high', 'blue');
  assert.equal(player.shield, 0);
  assert.ok(vfx.stats.tankShieldBreaks >= 1, 'breaking shield triggers shatter burst');
  assert.equal(vfx.orbitShields.has(player.id), false, 'orbiting shields clear when shield breaks');

  // ult: telegraph before landing, parabolic leap, landing shield mark + 3 rings + 3s fissure + high-tier shake
  player.cooldowns[2] = 0; player._castingUntil = 0;
  Object.assign(player, { x: 0, y: 0 });
  Object.assign(enemy, { x: 8, y: 0 });
  world._buildGrid();
  world.hitShakes.splice(0);
  assert.ok(world.command({ type: 'cast', slot: 2, x: 8, y: 0 }).ok);
  assert.ok(!world.hitShakes.some(h => h.kind === 'ult' && h.heroId === 'tank'), 'tank ult hitShake is delayed until landing');
  assert.ok(!world.effects.some(e => e.kind === 'ring' && e.zone === 'tank'), 'tank ult fissure zone is delayed until landing');

  vfx.update(world, 1 / 60, 'high', 'blue');
  const landing = vfx.decals.find(d => d.kind === 'telegraph' && d.radius === 4.5);
  assert.ok(landing, 'ult telegraph appears immediately before landing');
  assert.equal(player.x, 0);
  assert.equal(vfx.stats.tankUltLands, 0, 'landing burst has not fired yet during leap');
  const leapMid = vfx.visualPos(player);
  vfx.update(world, .3, 'high', 'blue');
  const leapApex = vfx.visualPos(player);
  assert.ok(leapApex.lift > 2.5, `Fan Kuai leaps along parabolic arc (lift=${leapApex.lift})`);
  assert.ok(leapApex.x > leapMid.x && leapApex.x < landing.x);

  // Resolve the simulation landing before checking its shock rings and ground waves.
  let ultShake;
  for (let i = 0; i < 14; i++) {
    world.step(.05);
    ultShake ||= world.hitShakes.find(h => h.kind === 'ult' && h.heroId === 'tank');
  }
  vfx.update(world, 1 / 30, 'high', 'blue');
  assert.equal(vfx.stats.tankUltLands, 1, 'ult landing fires after 0.65s leap');
  assert.ok(vfx.decals.some(d => d.kind === 'shieldMark' && Math.abs(d.radius - 2.7) < .05 && d.life === 1.9), 'landing stamps radius 2.7 double-arc shield mark');
  assert.ok(vfx.decals.some(d => d.kind === 'cracks' && d.radius > 4.6 && d.life >= 3.3), 'landing stamps giant 4.68 cracks for 3.4s');
  const landRings = vfx.decals.filter(d => d.kind === 'ring' && d.x === landing.x && d.y === landing.y);
  assert.ok(landRings.length >= 3, `landing generates 3 staggered shock rings (got ${landRings.length})`);
  const landWaves = vfx.shapes.filter(s => s.kind === 'groundWave');
  assert.ok(landWaves.length >= 12, `landing generates 2x6=12 radial ground waves (got ${landWaves.length})`);

  assert.ok(ultShake, 'tank ult emits high-tier ult hitShake entry');
  assert.deepEqual([ultShake.x, ultShake.y], [landing.x, landing.y]);
  const fissureZone = world.effects.find(e => e.kind === 'ring' && e.zone === 'tank');
  assert.ok(fissureZone && fissureZone.maxLife === 3, 'ult leaves 3s fissure zone');
});

test('Wang Zhaojun: s1 advancing wave + passive 3-stack pillar, s2 shrinking hoop + empty-target burst at 0.6s, ult moon/geese + 5 waves randomized diving geese', () => {
  const { world, player, enemy } = makeArena('mage');
  const vfx = new VfxController();

  // s1: advancing sonic wave (non-static) + 3rd stack triggers passive golden pillar
  Object.assign(enemy, { x: 6, y: 0 });
  world._buildGrid();
  for (let stack = 1; stack <= 3; stack++) {
    player.cooldowns[0] = 0; player._castingUntil = 0; player.mp = player.maxMp;
    assert.ok(world.command({ type: 'cast', slot: 0, x: 10, y: 0 }).ok);
    vfx.update(world, .05, 'high', 'blue');
    if (stack === 1) {
      const wave = vfx.shapes.find(s => s.kind === 'sonicWave');
      assert.ok(wave, 's1 creates advancing sonicWave shape');
      const x1 = wave.x;
      vfx.update(world, .12, 'high', 'blue');
      assert.ok(wave.x > x1 && wave.x < wave.toX, `s1 sonic wave advances smoothly (${x1} -> ${wave.x} -> ${wave.toX})`);
      assert.equal(wave.echo, 2, 's1 sonic wave carries 2 echo afterimages');
    }
    // Settle each projectile after its original flight-shape checks, then ingest its hit effects.
    for (let i = 0; i < 7; i++) world.step(.05);
    vfx.update(world, .05, 'high', 'blue');
  }
  assert.equal(vfx.stats.magePassiveBursts, 1, '3 stacks of passive trigger resonance burst');
  assert.ok(vfx.shapes.some(s => s.kind === 'pillar' && s.color === VFX_PALETTES.mage.accent), 'passive burst creates golden sky pillar');
  assert.ok(enemy.stunTimer > 0, 'passive 3-stack stun settlement unchanged');

  // s2: shrinking hoop during 0.6s windup + mandatory burst at 0.6s with ZERO targets hit
  player.cooldowns[1] = 0; player._castingUntil = 0; player.mp = player.maxMp;
  Object.assign(enemy, { x: -30, y: -30 }); // far away so 0 targets in s2
  world._buildGrid();
  assert.ok(world.command({ type: 'cast', slot: 1, x: 5, y: 4 }).ok);
  vfx.update(world, .1, 'high', 'blue');
  const wellHoop = vfx.shapes.find(s => s.kind === 's2WellHoop');
  assert.ok(wellHoop, 's2 windup creates shrinking 3D sound hoop');
  assert.ok(vfx.decals.some(d => d.kind === 'swirl'), 's2 windup creates rotating ground swirl');
  assert.equal(vfx.stats.mageS2Bursts, 0);
  // Step sim to 0.6s settlement
  for (let i = 0; i < 22; i++) {
    world.step(1 / 30);
    vfx.update(world, 1 / 30, 'high', 'blue');
  }
  assert.equal(vfx.stats.mageS2Bursts, 1, 's2 burst fires at 0.6s even when 0 enemies are hit');
  assert.ok(vfx.shapes.some(s => s.kind === 'pillar' && s.height === 5.5), 's2 burst spawns 5.5m moon-white center pillar');
  assert.ok(vfx.particles.some(p => p.kind === 'plume'), 's2 burst scatters goose plumes');

  // ult: cast moon + V-formation geese + 0.5s telegraph + 5 waves x 3 randomized diving geese
  player.cooldowns[2] = 0; player._castingUntil = 0; player.mp = player.maxMp;
  const cx = 6, cy = -3;
  assert.ok(world.command({ type: 'cast', slot: 2, x: cx, y: cy }).ok);
  vfx.update(world, .08, 'high', 'blue');
  assert.equal(vfx.stats.mageUltCasts, 1);
  assert.ok(vfx.decals.some(d => d.kind === 'moon' && d.radius === 2.1), 'ult cast creates moon decal under Wang Zhaojun');
  assert.ok(vfx.shapes.filter(s => s.kind === 'goose' && !s.diving).length >= 3, 'ult cast launches V-formation takeoff geese');
  assert.ok(vfx.decals.some(d => d.kind === 'telegraph' && d.radius === 5.2), 'ult creates 0.5s telegraph warning circle');

  // Step through all 5 waves (0.5s delay + 2.5s duration)
  for (let i = 0; i < 105; i++) {
    world.step(1 / 30);
    vfx.update(world, 1 / 30, 'high', 'blue');
  }
  assert.equal(vfx.stats.mageUltWaves, 5, 'ult triggers all 5 waves');
  assert.ok(vfx.stats.mageUltGeese >= 15, `ult spawns 3 diving geese per wave (got ${vfx.stats.mageUltGeese})`);
  const landings = vfx.stats.lastGeeseLandings;
  assert.ok(landings.length >= 15);
  for (const pt of landings) {
    assert.ok(Math.hypot(pt.x - cx, pt.y - cy) <= 5.2, 'each diving goose lands within ult storm radius');
  }
  const uniqueCoords = new Set(landings.map(p => `${p.x.toFixed(2)},${p.y.toFixed(2)}`));
  assert.ok(uniqueCoords.size >= 10, `diving geese landing spots are distributed randomly (unique=${uniqueCoords.size})`);
});

test('3D WebGL2 & 2D Canvas2D e2e: common base, Fan Kuai & Wang Zhaojun VFX render cleanly on both backends', async t => {
  const launched = await launch();
  if (launched.skip) return t.skip(launched.skip);
  const server = await serveDist();
  try {
    for (const mode of [{ name: '3d', query: '' }, { name: '2d', query: '?renderer=2d' }]) {
      const { context, page, errors } = await openGame(launched.browser, server.url, { width: 1280, height: 720, query: mode.query });
      try {
        // 1. Fan Kuai in 3D/2D + 5 aim indicator types + ult landing and hit shake
        const tankRes = await page.evaluate(async () => {
          await window.__starfall.start({ heroId: 'tank', seed: 1122 });
          window.__starfall.freeze(true);
          const w = window.__starfall.world, r = window.__starfall.renderer, p = w.player;
          const enemy = w.entities.find(e => e.type === 'hero' && e.team === 'red');
          p.level = 6; p.skillLevels = [3, 3, 2]; p.mp = p.maxMp = 9999;
          p.x = 0; p.y = 0; enemy.x = 6; enemy.y = 0; enemy.hp = enemy.maxHp = 8000;
          enemy.visibleTo.blue = p.visibleTo.red = true;
          w._buildGrid(); r.resetCamera(p);

          // Test all 5 aim indicator geometries + cancel state
          const aimTypesRendered = [];
          for (const spec of [
            { slot: 0, castType: 'direction', range: 7.5, width: 2.2, x: 5, y: 0, cancel: false },
            { slot: 0, castType: 'cone', range: 5.5, angle: 1.9, x: 4, y: 2, cancel: false },
            { slot: 2, castType: 'position', range: 9.5, radius: 4.5, x: 6, y: 0, cancel: true },
            { slot: 2, castType: 'target', range: 8, targetId: enemy.id, x: 6, y: 0, cancel: false },
            { slot: 1, castType: 'self', range: 4.5, radius: 4.5, x: 0, y: 0, cancel: false },
          ]) {
            r.draw(w, { aim: spec, showRanges: true, quality: 'high', dt: 1 / 60 });
            aimTypesRendered.push(r.lastAimType);
          }

          // Fan Kuai s1 dash + intermediate render frame + arrival impact
          w.command({ type: 'cast', slot: 0, x: 7, y: 0 });
          r.draw(w, { quality: 'high', dt: 1 / 60 });
          const s1Mid = r.vfx.visualPos(p);
          for (let i = 0; i < 24; i++) { w.step(1 / 60); r.draw(w, { quality: 'high', dt: 1 / 60 }); }
          const s1ImpactCracks = r.vfx.decals.some(d => d.kind === 'cracks');

          // Fan Kuai s2 3 orbiting shields + shatter
          p.cooldowns[1] = 0; p._castingUntil = 0;
          w.command({ type: 'cast', slot: 1, x: p.x, y: p.y });
          r.draw(w, { quality: 'high', dt: 1 / 60 });
          const s2Plates = r.vfx.orbitShields.get(p.id)?.plates || 0;
          w._damage(enemy, p, p.shield + 50, 'true', 'attack');
          r.draw(w, { quality: 'high', dt: 1 / 60 });
          const s2Broken = r.vfx.stats.tankShieldBreaks;

          // Fan Kuai ult telegraph before land + leap + landing + accumulated shake check
          p.cooldowns[2] = 0; p._castingUntil = 0; p.x = 0; p.y = 0; enemy.x = 7; enemy.y = 0;
          w._buildGrid(); r.resetCamera(p); r.clearShake();
          w.hitShakes.splice(0);
          w.command({ type: 'cast', slot: 2, x: 7, y: 0 });
          r.draw(w, { quality: 'high', dt: 1 / 60 });
          const ultTelegraphBeforeLand = r.vfx.decals.some(d => d.kind === 'telegraph') && r.vfx.stats.tankUltLands === 0;
          let ultTrauma = 0;
          for (let i = 0; i < 14; i++) {
            w.step(.05);
            if (w.hitShakes.some(h => h.kind === 'ult' && h.heroId === 'tank' && h.sourceId === p.id)) {
              window.__starfall.hud(); // drains landing and damage hitShakes together
              ultTrauma = r.cameraShake.trauma;
            }
          }
          r.draw(w, { quality: 'high', dt: 1 / 60 });
          const ultLanded = r.vfx.stats.tankUltLands >= 1 && r.vfx.decals.some(d => d.kind === 'shieldMark');

          return {
            is3D: !!r.is3D,
            aimTypesRendered,
            magicCircles: r.vfx.stats.magicCirclesSpawned,
            s1Interpolated: s1Mid.active && s1Mid.x < p.x,
            s1ImpactCracks,
            s2Plates,
            s2Broken,
            ultTrauma,
            ultTelegraphBeforeLand,
            ultLanded,
          };
        });

        assert.equal(tankRes.is3D, mode.name === '3d', `${mode.name}: expected backend`);
        assert.deepEqual(tankRes.aimTypesRendered, ['direction', 'cone', 'position', 'target', 'self'], `${mode.name}: all 5 aim types rendered`);
        assert.equal(tankRes.magicCircles, 0, `${mode.name}: zero magic circles`);
        assert.equal(tankRes.s1Interpolated, true, `${mode.name}: Fan Kuai s1 interpolates`);
        assert.equal(tankRes.s1ImpactCracks, true, `${mode.name}: Fan Kuai s1 impact cracks`);
        assert.equal(tankRes.s2Plates, 3, `${mode.name}: Fan Kuai s2 3 orbiting shields`);
        assert.ok(tankRes.s2Broken >= 1, `${mode.name}: Fan Kuai s2 shield shatter`);
        // GAP-124: sum ult landing (0.45) and skill damage to the enemy (0.12) = 0.57.
        assert.ok(Math.abs(tankRes.ultTrauma - .57) < .02, `${mode.name}: Fan Kuai ult shake trauma=0.57 (got ${tankRes.ultTrauma})`);
        assert.equal(tankRes.ultTelegraphBeforeLand, true, `${mode.name}: Fan Kuai ult telegraph precedes landing`);
        assert.equal(tankRes.ultLanded, true, `${mode.name}: Fan Kuai ult landing shield mark`);

        // 2. Wang Zhaojun in 3D/2D
        const mageRes = await page.evaluate(async () => {
          await window.__starfall.start({ heroId: 'mage', seed: 1122 });
          window.__starfall.freeze(true);
          const w = window.__starfall.world, r = window.__starfall.renderer, p = w.player;
          const enemy = w.entities.find(e => e.type === 'hero' && e.team === 'red');
          p.level = 6; p.skillLevels = [3, 3, 2]; p.mp = p.maxMp = 9999;
          p.x = 0; p.y = 0; enemy.x = 6; enemy.y = 0; enemy.hp = enemy.maxHp = 8000;
          enemy.visibleTo.blue = p.visibleTo.red = true;
          w._buildGrid(); r.resetCamera(p);

          // s1 x3 -> advancing wave + passive burst
          let s1Mid = false;
          for (let k = 0; k < 3; k++) {
            p.cooldowns[0] = 0; p._castingUntil = 0; p.mp = p.maxMp;
            w.command({ type: 'cast', slot: 0, x: 10, y: 0 });
            r.draw(w, { quality: 'high', dt: .05 });
            if (k === 0) {
              const wv = r.vfx.shapes.find(s => s.kind === 'sonicWave');
              const x0 = wv?.x ?? 0;
              r.draw(w, { quality: 'high', dt: .1 });
              s1Mid = !!wv && wv.x > x0 && wv.x < wv.toX;
            }
          }
          // All three hits are due at 0.08 + 6 / 26 s. Drawing alone leaves the frozen sim at t=0.
          for (let i = 0; i < 7; i++) w.step(.05);
          r.draw(w, { quality: 'high', dt: .05 });
          const passiveBursts = r.vfx.stats.magePassiveBursts;

          // s2 empty target -> shrinking hoop + burst at 0.6s
          enemy.x = -30; enemy.y = -30; w._buildGrid();
          p.cooldowns[1] = 0; p._castingUntil = 0; p.mp = p.maxMp;
          w.command({ type: 'cast', slot: 1, x: 5, y: 3 });
          r.draw(w, { quality: 'high', dt: .05 });
          const hasWellHoop = r.vfx.shapes.some(s => s.kind === 's2WellHoop');
          for (let i = 0; i < 22; i++) { w.step(1 / 30); r.draw(w, { quality: 'high', dt: 1 / 30 }); }
          const s2Bursts = r.vfx.stats.mageS2Bursts;

          // ult -> moon + geese takeoff + 5 waves diving geese
          p.cooldowns[2] = 0; p._castingUntil = 0; p.mp = p.maxMp;
          w.command({ type: 'cast', slot: 2, x: 6, y: -2 });
          r.draw(w, { quality: 'high', dt: .06 });
          const hasMoon = r.vfx.decals.some(d => d.kind === 'moon');
          const takeoffGeese = r.vfx.shapes.filter(s => s.kind === 'goose' && !s.diving).length;
          for (let i = 0; i < 105; i++) { w.step(1 / 30); r.draw(w, { quality: 'high', dt: 1 / 30 }); }

          return {
            magicCircles: r.vfx.stats.magicCirclesSpawned,
            s1Mid,
            passiveBursts,
            hasWellHoop,
            s2Bursts,
            hasMoon,
            takeoffGeese,
            ultWaves: r.vfx.stats.mageUltWaves,
            ultGeese: r.vfx.stats.mageUltGeese,
          };
        });

        assert.equal(mageRes.magicCircles, 0, `${mode.name}: Wang Zhaojun zero magic circles`);
        assert.equal(mageRes.s1Mid, true, `${mode.name}: Wang Zhaojun s1 sonic wave advances`);
        assert.equal(mageRes.passiveBursts, 1, `${mode.name}: Wang Zhaojun 3-stack passive burst`);
        assert.equal(mageRes.hasWellHoop, true, `${mode.name}: Wang Zhaojun s2 shrinking well hoop`);
        assert.equal(mageRes.s2Bursts, 1, `${mode.name}: Wang Zhaojun s2 mandatory burst at 0.6s`);
        assert.equal(mageRes.hasMoon, true, `${mode.name}: Wang Zhaojun ult moon decal`);
        assert.ok(mageRes.takeoffGeese >= 3, `${mode.name}: Wang Zhaojun ult V-formation takeoff geese`);
        assert.equal(mageRes.ultWaves, 5, `${mode.name}: Wang Zhaojun ult 5 waves`);
        assert.ok(mageRes.ultGeese >= 15, `${mode.name}: Wang Zhaojun ult diving geese >= 15`);
        assert.deepEqual(errors, [], `${mode.name}: zero page/console errors`);
      } finally {
        await context.close();
      }
    }
  } finally {
    await server.close();
    await launched.browser.close();
  }
});
