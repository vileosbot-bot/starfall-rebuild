import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../dist/sim.js';
import { GameAudio, skillSoundName } from '../dist/audio.js';
import { VfxController, aimGeometry, prepareFloatingTexts, VFX_PALETTES } from '../dist/vfx.js';
import { launch, serveDist, openGame } from './browser-harness.mjs';

function makeArena() {
  const world = new World({ heroId: 'fighter', noBots: true, noSpawns: true, autoBuy: false, seed: 202619 });
  const player = world.player;
  const enemy = world.entities.find(e => e.type === 'hero' && e.team === 'red');
  player.level = 6;
  player.skillLevels = [3, 3, 2];
  player.mp = player.maxMp = 9999;
  Object.assign(player, { x: 0, y: 0, facing: 0 });
  Object.assign(enemy, { x: 3.5, y: 0 });
  enemy.hp = enemy.maxHp = 12000;
  enemy.visibleTo.blue = player.visibleTo.red = true;
  world._buildGrid();
  return { world, player, enemy };
}

test('audio: Cheng Yaojin typed skill and whirlwind tick cues synthesize distinct oscillator/noise graphs', async () => {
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
    assert.equal(skillSoundName('fighter', 0), 'cast_fighter_s1');
    assert.equal(skillSoundName('fighter', 1), 'cast_fighter_s2');
    assert.equal(skillSoundName('fighter', 2), 'cast_fighter_ult');

    const audio = new GameAudio();
    await audio.unlock();
    for (const cue of ['cast_fighter_s1', 'cast_fighter_s2', 'cast_fighter_ult', 'fx_fighter_ult_tick']) {
      const oscBefore = created.osc.length;
      const noiseBefore = created.noise.length;
      audio.play(cue, 'blue');
      assert.ok(created.osc.length > oscBefore, `${cue} synthesizes oscillator tones`);
      assert.ok(created.noise.length > noiseBefore, `${cue} synthesizes procedural noise bursts`);
      audio.ctx.currentTime += 1;
    }
  } finally {
    if (prevAC === undefined) delete globalThis.AudioContext;
    else globalThis.AudioContext = prevAC;
  }
});

test('Cheng Yaojin (fighter): s1 dual axe arcs + cone scorch + 14 dust + 6 tangential sparks, s2 28%/54%/80% ±1.05rad alternating slashes + start/end dust + dual ribbons, ult 12rad/s dual halos + 2.1m vortex cone + orbiting particles + rotating facing fix', () => {
  const { world, player, enemy } = makeArena();
  const vfx = new VfxController();

  // Aim geometry check for all 3 skills
  const s1Aim = aimGeometry({ slot: 0, castType: 'cone', range: 5.5, angle: 110 * Math.PI / 180, x: 4, y: 0 }, player, world.entities);
  assert.equal(s1Aim.castType, 'cone');
  assert.ok(Math.abs(s1Aim.angle - 110 * Math.PI / 180) < .01, 's1 aim uses 110° cone');
  const s2Aim = aimGeometry({ slot: 1, castType: 'direction', range: 5.5, width: 2, x: 5, y: 0 }, player, world.entities);
  assert.equal(s2Aim.castType, 'direction');
  assert.equal(s2Aim.width, 2, 's2 aim uses width 2 direction corridor');
  const ultAim = aimGeometry({ slot: 2, castType: 'self', range: 4.2, radius: 4.2, x: 0, y: 0 }, player, world.entities);
  assert.equal(ultAim.castType, 'self');
  assert.equal(ultAim.radius, 4.2, 'ult aim uses radius 4.2 self ring');

  // --- s1: 拦腰一斧 ---
  const hpBeforeS1 = enemy.hp;
  assert.ok(world.command({ type: 'cast', slot: 0, x: 5, y: 0 }).ok);
  assert.equal(enemy.hp, hpBeforeS1);
  for (let i = 0; i < 2; i++) world.step(.05);
  assert.ok(enemy.hp < hpBeforeS1, 's1 physical damage settlement preserved');
  assert.ok(enemy.slowTimer > 0 && Math.abs(enemy.slowAmount - .3) < 1e-6, 's1 30% slow preserved');
  vfx.update(world, 1 / 60, 'high', 'blue');

  assert.equal(vfx.stats.fighterS1Casts, 1);
  assert.equal(vfx.stats.magicCirclesSpawned, 0, 's1 spawns zero magic circles');
  assert.ok(vfx.stats.hitsPhysical >= 1, 's1 hit triggers physical hit tier');

  const scorch = vfx.decals.find(d => d.kind === 'coneScorch');
  assert.ok(scorch, 's1 stamps ground coneScorch decal');
  assert.equal(scorch.radius, 5.5, 's1 coneScorch radius is 5.5');
  assert.equal(scorch.life, .6, 's1 coneScorch lasts 0.6s');
  assert.equal(scorch.color, VFX_PALETTES.fighter.glow, 's1 coneScorch uses #ff5a1e');
  assert.equal(scorch.under, VFX_PALETTES.fighter.dark, 's1 coneScorch has charred dark base #26100e');

  const s1Arcs = vfx.shapes.filter(s => s.kind === 'axeArc' && s.tag === 'fighter_s1_arc');
  assert.equal(s1Arcs.length, 2, 's1 spawns dual-layer 3D axe arcs');
  assert.equal(s1Arcs[0].color, '#ff5a1e', 's1 inner arc is blazing orange #ff5a1e');
  assert.equal(s1Arcs[0].life, .34, 's1 inner arc lasts 0.34s');
  assert.equal(s1Arcs[1].color, '#ffae38', 's1 outer arc is hot orange-gold #ffae38');
  assert.equal(s1Arcs[1].life, .19, 's1 outer arc lasts 0.19s');
  assert.ok(Math.abs(s1Arcs[0].tilt - .06) < 1e-6, 's1 axe arcs tilt 0.06 rad');

  const s1Dust = vfx.particles.filter(p => p.kind === 'dust' && p.tag === 'fighter_s1_dust');
  assert.equal(s1Dust.length, 14, `s1 emits 14 outer-arc dust puffs (got ${s1Dust.length})`);
  const s1Sparks = vfx.particles.filter(p => p.kind === 'streak' && p.tag === 'fighter_s1_spark');
  assert.equal(s1Sparks.length, 6, `s1 emits 6 tangential blade-edge streaks (got ${s1Sparks.length})`);
  assert.ok(vfx.particles.some(p => p.kind === 'flash' && p.life === .14), 's1 spawns 0.14s axe-tip flash');

  // --- s2: 半路杀出 ---
  world.effects.length = 0;
  world.hitShakes.length = 0;
  vfx.reset(world);
  player.cooldowns[1] = 0; player._castingUntil = 0; player.mp = player.maxMp;
  Object.assign(player, { x: 0, y: 0, facing: 0 });
  Object.assign(enemy, { x: 3.0, y: 0 });
  world._buildGrid();

  const hpBeforeS2 = enemy.hp;
  assert.ok(world.command({ type: 'cast', slot: 1, x: 5.5, y: 0 }).ok);
  assert.equal(enemy.hp, hpBeforeS2, 'dash damage waits for contact');
  assert.ok(player.attackBuffTimer > 3.5, 's2 4s attack speed buff preserved');
  assert.ok(world.hitShakes.some(s => s.kind === 'dash' && s.heroId === 'fighter' && s.amount === .08), 's2 pushes 0.08 player dash shake');

  vfx.update(world, 1 / 60, 'high', 'blue');
  assert.equal(vfx.stats.fighterS2Dashes, 1);
  const midPos = vfx.visualPos(player);
  assert.equal(midPos.active, true, 's2 smoothly interpolates dash visually');
  assert.ok(midPos.x > 0 && midPos.x < 5.5, 'dash visual is between start and maximum range');

  const s2Streak = vfx.decals.find(d => d.kind === 'streak' && d.life === .6 && d.width === 2);
  assert.ok(s2Streak, 's2 stamps width-2 0.6s ground fiery sweep streak');
  assert.ok(vfx.ribbons.some(rb => rb.kind === 'dust' && rb.followId === player.id), 's2 attaches dust trail ribbon');
  assert.ok(vfx.ribbons.some(rb => rb.kind === 'energy' && rb.followId === player.id && rb.color === '#ff5a1e'), 's2 attaches blazing orange energy ribbon');
  assert.equal(vfx.particles.filter(p => p.tag === 'fighter_s2_start_dust').length, 5, 's2 kicks up 5 takeoff dust puffs');

  const s2Slashes = vfx.shapes.filter(s => s.kind === 'axeArc' && s.tag === 'fighter_s2_slash');
  assert.equal(s2Slashes.length, 3, 's2 schedules 3 alternating diagonal axe slashes');
  assert.deepEqual(s2Slashes.map(s => s.progress), [.28, .54, .80], 's2 slashes placed at 28%/54%/80% progress');
  assert.deepEqual(s2Slashes.map(s => s.tilt), [1.05, -1.05, 1.05], 's2 slashes alternate ±1.05 rad tilt');
  assert.ok(s2Slashes[0].delay < s2Slashes[1].delay && s2Slashes[1].delay < s2Slashes[2].delay, 's2 slashes are staggered in time');

  // Step through full dash duration (~0.23s) -> all 3 slashes fire + endpoint braking dust & 5 sparks
  for (let i = 0; i < 18; i++) {
    world.step(1 / 60);
    vfx.update(world, 1 / 60, 'high', 'blue');
  }
  assert.ok(enemy.hp < hpBeforeS2, 'dash damage settles on contact');
  assert.equal(vfx.stats.fighterS2Slashes, 3, 'all 3 staggered diagonal slashes fired');
  assert.ok(vfx.particles.filter(p => p.tag === 'fighter_s2_end_dust').length >= 3, 's2 arrival emits 3 braking dust puffs');
  assert.ok(vfx.particles.filter(p => p.tag === 'fighter_s2_end_spark').length >= 5, 's2 arrival emits 5 forward sparks');

  // --- ult: 抡圆了砍 ---
  world.effects.length = 0;
  world.hitShakes.length = 0;
  vfx.reset(world);
  player.cooldowns[2] = 0; player._castingUntil = 0; player.mp = player.maxMp;
  Object.assign(player, { x: 0, y: 0, facing: .25 });
  Object.assign(enemy, { x: 2.5, y: 0, hp: 15000, maxHp: 15000 });
  world._buildGrid();

  assert.ok(world.command({ type: 'cast', slot: 2, x: 0, y: 0 }).ok);
  assert.ok(world.hitShakes.some(s => s.kind === 'ult' && s.heroId === 'fighter'), 'ult pushes high-tier fighter ult shake');

  vfx.update(world, 1 / 60, 'high', 'blue');
  assert.equal(vfx.stats.fighterUltCasts, 1);
  assert.equal(vfx.stats.magicCirclesSpawned, 0, 'ult spawns zero magic circles');
  assert.equal(vfx.particles.filter(p => p.tag === 'fighter_ult_start_dust').length, 12, 'ult cast emits 12 radial dust puffs');
  assert.equal(vfx.particles.filter(p => p.kind === 'streak' && p.orbit).length, 12, 'ult cast emits 12 orbiting whirling streaks');
  assert.equal(vfx.shapes.filter(s => s.tag === 'fighter_ult_start_arc').length, 2, 'ult cast spawns dual expanding spin axe arcs');

  const aura = vfx.spinAuras.get(player.id);
  assert.ok(aura, 'ult creates continuous spinAuras entry');
  assert.equal(aura.radius, 4.2, 'spinAuras radius is 4.2');
  assert.equal(aura.coneHeight, 2.1, 'spinAuras inverted cone height is 2.1');
  assert.equal(aura.coneSpin, 7, 'spinAuras cone spin speed is 7 rad/s');
  assert.equal(aura.haloSpeed, 12, 'spinAuras dual axe halo angular speed is 12 rad/s');

  // Advance full 3.1s (10 ticks every 0.3s) and verify rotating facing angles + orbiting particle rate + merged floating texts
  let sawOrbitDust = false, sawOrbitSpark = false, maxPreparedTexts = 0;
  for (let i = 0; i < 96; i++) {
    world.step(1 / 30);
    vfx.update(world, 1 / 30, 'high', 'blue');
    if (vfx.particles.some(p => p.orbit && p.kind === 'dust' && p.color === '#d8c49a')) sawOrbitDust = true;
    if (vfx.particles.some(p => p.orbit && p.kind === 'ember' && p.color === '#ffc060')) sawOrbitSpark = true;
    const prepared = prepareFloatingTexts(world.effects);
    if (prepared.length > maxPreparedTexts) maxPreparedTexts = prepared.length;
  }

  assert.equal(vfx.stats.fighterUltTicks, 10, `ult fires 10 spinning damage pulses over 3s (got ${vfx.stats.fighterUltTicks})`);
  const facings = vfx.stats.fighterUltTickFacings;
  assert.equal(facings.length, 10, 'recorded facing for all 10 ult ticks');
  const uniqueFacings = new Set(facings.map(f => Math.round(f * 100)));
  assert.ok(uniqueFacings.size >= 8, `ult tick facings rotate genuinely instead of staying fixed (unique=${uniqueFacings.size}, raw=${facings.map(f => f.toFixed(2)).join(',')})`);
  assert.ok(vfx.stats.fighterUltOrbitParticles >= 45, `ult emits continuous ~22/s orbiting particles over 3s (got ${vfx.stats.fighterUltOrbitParticles})`);
  assert.equal(sawOrbitDust, true, 'ult emits orbiting sand dust particles (#d8c49a)');
  assert.equal(sawOrbitSpark, true, 'ult emits orbiting warm spark particles (#ffc060)');
  assert.equal(vfx.spinAuras.has(player.id), false, 'spinAuras cleanly closes after 3s duration');
  assert.ok(maxPreparedTexts >= 1 && maxPreparedTexts <= 6, `rapid 10-tick damage numbers stay merged/staggered without flooding (peak=${maxPreparedTexts})`);
});

test('Cheng Yaojin 3D WebGL2 & 2D Canvas2D dual-backend e2e rendering with zero errors', async (t) => {
  const launched = await launch();
  if (launched.skip) return t.skip(launched.skip);
  const server = await serveDist();
  try {
    for (const mode of [{ name: '3d', query: '' }, { name: '2d', query: '?renderer=2d' }]) {
      const { context, page, errors } = await openGame(launched.browser, server.url, { width: 1280, height: 720, query: mode.query });
      try {
        const res = await page.evaluate(async () => {
          await window.__starfall.start({ heroId: 'fighter', seed: 1901 });
          window.__starfall.freeze(true);
          const w = window.__starfall.world, r = window.__starfall.renderer, p = w.player;
          const enemy = w.entities.find(e => e.type === 'hero' && e.team === 'red');
          p.level = 6; p.skillLevels = [3, 3, 2]; p.mp = p.maxMp = 9999;
          p.x = 0; p.y = 0; p.facing = 0; enemy.x = 3.5; enemy.y = 0; enemy.hp = enemy.maxHp = 15000;
          enemy.visibleTo.blue = p.visibleTo.red = true;
          w._buildGrid(); r.resetCamera(p);

          // 1. Cone aim indicator for s1
          r.draw(w, { aim: { slot: 0, castType: 'cone', range: 5.5, angle: 110 * Math.PI / 180, x: 4, y: 0, cancel: false }, showRanges: true, quality: 'high', dt: 1 / 60 });
          const s1AimType = r.lastAimType;

          // 2. s1 cast + draw
          w.command({ type: 'cast', slot: 0, x: 5, y: 0 });
          r.draw(w, { quality: 'high', dt: 1 / 60 });
          const s1HasScorch = r.vfx.decals.some(d => d.kind === 'coneScorch' && d.radius === 5.5);
          const s1ArcCount = r.vfx.shapes.filter(s => s.kind === 'axeArc' && s.tag === 'fighter_s1_arc').length;
          const s1DustCount = r.vfx.particles.filter(pt => pt.tag === 'fighter_s1_dust').length;
          const s1SparkCount = r.vfx.particles.filter(pt => pt.tag === 'fighter_s1_spark').length;
          for (let i = 0; i < 12; i++) r.draw(w, { quality: 'high', dt: 1 / 60 });

          // 3. s2 direction aim + cast + draw through dash
          p.cooldowns[1] = 0; p._castingUntil = 0; p.x = 0; p.y = 0; enemy.x = 3.0; enemy.y = 0;
          w._buildGrid(); r.resetCamera(p);
          r.draw(w, { aim: { slot: 1, castType: 'direction', range: 5.5, width: 2, x: 5.5, y: 0, cancel: false }, showRanges: true, quality: 'high', dt: 1 / 60 });
          const s2AimType = r.lastAimType;
          w.command({ type: 'cast', slot: 1, x: 5.5, y: 0 });
          r.draw(w, { quality: 'high', dt: 1 / 60 });
          const s2Slashes = r.vfx.shapes.filter(s => s.kind === 'axeArc' && s.tag === 'fighter_s2_slash').map(s => ({ p: s.progress, tilt: s.tilt }));
          const s2RibbonCount = r.vfx.ribbons.length;
          for (let i = 0; i < 20; i++) { w.step(1 / 60); r.draw(w, { quality: 'high', dt: 1 / 60 }); }
          const s2FiredSlashes = r.vfx.stats.fighterS2Slashes;

          // 4. ult self aim + cast + 0.30 shake + 3s continuous whirlwind + rotating ticks
          p.cooldowns[2] = 0; p._castingUntil = 0; p.x = 0; p.y = 0; enemy.x = 2.5; enemy.y = 0;
          w._buildGrid(); r.resetCamera(p); r.clearShake(); w.hitShakes.splice(0);
          r.draw(w, { aim: { slot: 2, castType: 'self', range: 4.2, radius: 4.2, x: 0, y: 0, cancel: false }, showRanges: true, quality: 'high', dt: 1 / 60 });
          const ultAimType = r.lastAimType;
          w.command({ type: 'cast', slot: 2, x: 0, y: 0 });
          window.__starfall.hud();
          const ultTrauma = r.cameraShake.trauma;
          r.draw(w, { quality: 'high', dt: 1 / 60 });
          const hasSpinAura = r.vfx.spinAuras.has(p.id);
          const haloSpeed = r.vfx.spinAuras.get(p.id)?.haloSpeed || 0;
          const coneHeight = r.vfx.spinAuras.get(p.id)?.coneHeight || 0;
          for (let i = 0; i < 96; i++) { w.step(1 / 30); r.draw(w, { quality: 'high', dt: 1 / 30 }); }
          const ultTickCount = r.vfx.stats.fighterUltTicks;
          const uniqueFacings = new Set(r.vfx.stats.fighterUltTickFacings.map(f => Math.round(f * 100))).size;
          const orbitParticles = r.vfx.stats.fighterUltOrbitParticles;

          return {
            is3D: !!r.is3D,
            magicCircles: r.vfx.stats.magicCirclesSpawned,
            s1AimType, s1HasScorch, s1ArcCount, s1DustCount, s1SparkCount,
            s2AimType, s2Slashes, s2RibbonCount, s2FiredSlashes,
            ultAimType, ultTrauma, hasSpinAura, haloSpeed, coneHeight,
            ultTickCount, uniqueFacings, orbitParticles,
          };
        });

        assert.equal(res.is3D, mode.name === '3d', `${mode.name}: expected renderer backend`);
        assert.equal(res.magicCircles, 0, `${mode.name}: zero magic circles`);
        assert.equal(res.s1AimType, 'cone', `${mode.name}: s1 cone aim`);
        assert.equal(res.s1HasScorch, true, `${mode.name}: s1 coneScorch rendered`);
        assert.equal(res.s1ArcCount, 2, `${mode.name}: s1 dual axe arcs`);
        assert.equal(res.s1DustCount, 14, `${mode.name}: s1 14 dust puffs`);
        assert.equal(res.s1SparkCount, 6, `${mode.name}: s1 6 tangential sparks`);
        assert.equal(res.s2AimType, 'direction', `${mode.name}: s2 direction aim`);
        assert.deepEqual(res.s2Slashes, [{ p: .28, tilt: 1.05 }, { p: .54, tilt: -1.05 }, { p: .80, tilt: 1.05 }], `${mode.name}: s2 3 staggered ±1.05rad slashes`);
        assert.ok(res.s2RibbonCount >= 2, `${mode.name}: s2 dual ribbons`);
        assert.equal(res.s2FiredSlashes, 3, `${mode.name}: s2 all 3 slashes fire`);
        assert.equal(res.ultAimType, 'self', `${mode.name}: ult self aim`);
        assert.ok(Math.abs(res.ultTrauma - .3) < .02, `${mode.name}: ult opening trauma=0.30 (got ${res.ultTrauma})`);
        assert.equal(res.hasSpinAura, true, `${mode.name}: ult continuous spinAura active`);
        assert.equal(res.haloSpeed, 12, `${mode.name}: ult dual axe halo 12 rad/s`);
        assert.equal(res.coneHeight, 2.1, `${mode.name}: ult inverted vortex cone height 2.1`);
        assert.equal(res.ultTickCount, 10, `${mode.name}: ult 10 ticks over 3s`);
        assert.ok(res.uniqueFacings >= 8, `${mode.name}: ult tick facings rotate (unique=${res.uniqueFacings})`);
        assert.ok(res.orbitParticles >= 45, `${mode.name}: ult continuous orbiting particles (${res.orbitParticles})`);
        assert.deepEqual(errors, [], `${mode.name}: zero console/page errors`);
      } finally {
        await context.close();
      }
    }
  } finally {
    await server.close();
    await launched.browser.close();
  }
});
