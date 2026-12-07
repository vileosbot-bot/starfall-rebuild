import test from 'node:test';
import assert from 'node:assert/strict';
import { World, HEROES } from '../dist/sim.js';
import { GameAudio, skillSoundName } from '../dist/audio.js';
import { VfxController, aimGeometry, prepareFloatingTexts } from '../dist/vfx.js';
import { launch, serveDist, openGame } from './browser-harness.mjs';

const EXPECTED_CAST_TYPES = {
  tank: ['direction', 'self', 'position'],
  fighter: ['cone', 'direction', 'self'],
  mage: ['direction', 'position', 'position'],
  marksman: ['direction', 'direction', 'position'],
  assassin: ['direction', 'direction', 'target'],
};

test('consistency: all 5 heroes x 3 skills (15 total) match expected aim castType, dispatch VFX with zero magic circles, and synthesize typed audio', async () => {
  assert.equal(HEROES.length, 5, 'roster has 5 heroes');
  const created = { osc: 0, noise: 0 };
  const makeParam = v => ({ value: v, setValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} });
  class FakeAudioContext {
    constructor() { this.state = 'running'; this.currentTime = 1; this.sampleRate = 44100; this.destination = {}; }
    async resume() { this.state = 'running'; }
    createGain() { return { gain: makeParam(1), connect() {}, disconnect() {} }; }
    createDynamicsCompressor() { return { threshold: makeParam(0), knee: makeParam(0), ratio: makeParam(1), attack: makeParam(0), release: makeParam(0), connect() {} }; }
    createBiquadFilter() { return { type: 'lowpass', frequency: makeParam(1000), connect() {}, disconnect() {} }; }
    createBuffer(ch, len) { return { getChannelData: () => new Float32Array(len) }; }
    createOscillator() { created.osc++; return { type: 'sine', frequency: makeParam(440), connect() {}, disconnect() {}, start() {}, stop() {} }; }
    createBufferSource() { created.noise++; return { buffer: null, connect() {}, disconnect() {}, start() {}, stop() {} }; }
  }
  const prevAC = globalThis.AudioContext;
  globalThis.AudioContext = FakeAudioContext;
  try {
    const audio = new GameAudio();
    await audio.unlock();

    for (const hero of HEROES) {
      const expectedTypes = EXPECTED_CAST_TYPES[hero.id];
      assert.ok(expectedTypes, `expected cast types defined for ${hero.id}`);
      assert.equal(hero.skills.length, 3, `${hero.id} has 3 skills`);

      for (let slot = 0; slot < 3; slot++) {
        const sk = hero.skills[slot];
        assert.equal(sk.castType, expectedTypes[slot], `${hero.id} s${slot + 1} (${sk.name}) castType=${expectedTypes[slot]}`);

        // Audio cue check
        const cue = skillSoundName(hero.id, slot);
        const o0 = created.osc, n0 = created.noise;
        audio.play(cue, 'blue');
        assert.ok(created.osc > o0 && created.noise > n0, `${cue} synthesizes both oscillator & noise`);
        audio.ctx.currentTime += 1;

        // Simulation + VfxController dispatch check (release + hit)
        const world = new World({ heroId: hero.id, noBots: true, noSpawns: true, autoBuy: false, seed: 1910 + slot });
        const p = world.player;
        const enemy = world.entities.find(e => e.type === 'hero' && e.team === 'red');
        p.level = 6; p.skillLevels = [3, 3, 2]; p.mp = p.maxMp = 9999;
        Object.assign(p, { x: 0, y: 0, facing: 0 });
        Object.assign(enemy, { x: 4, y: 0, hp: 12000, maxHp: 12000 });
        enemy.visibleTo.blue = p.visibleTo.red = true;
        world._buildGrid();

        const aim = aimGeometry({
          slot, castType: sk.castType, range: sk.range, radius: sk.radius,
          width: sk.width, angle: sk.angle, targetId: sk.castType === 'target' ? enemy.id : null,
          x: enemy.x, y: enemy.y,
        }, p, world.entities);
        assert.equal(aim.castType, expectedTypes[slot], `${hero.id} s${slot + 1} aimGeometry returns ${expectedTypes[slot]}`);

        const vfx = new VfxController();
        assert.ok(world.command({ type: 'cast', slot, x: enemy.x, y: enemy.y }).ok, `${hero.id} s${slot + 1} casts`);

        let peakPrimitives = 0;
        for (let i = 0; i < 45; i++) {
          world.step(1 / 30);
          vfx.update(world, 1 / 30, 'high', 'blue');
          const count = vfx.decals.length + vfx.shapes.length + vfx.particles.length + vfx.ribbons.length +
            vfx.orbitShields.size + vfx.critAuras.size + vfx.spinAuras.size;
          if (count > peakPrimitives) peakPrimitives = count;
        }
        assert.equal(vfx.stats.magicCirclesSpawned, 0, `${hero.id} s${slot + 1} spawns zero magic circles`);
        assert.ok(vfx.stats.castsDispatched >= 1, `${hero.id} s${slot + 1} dispatches cast VFX`);
        assert.ok(peakPrimitives >= 4, `${hero.id} s${slot + 1} emits rich VFX primitives (peak=${peakPrimitives})`);
        if (!(hero.id === 'marksman' && slot === 1)) {
          const hitTotal = vfx.stats.hitsPhysical + vfx.stats.hitsMagic + vfx.stats.hitsCrit;
          assert.ok(hitTotal >= 1, `${hero.id} s${slot + 1} triggers upgraded hit tier VFX (hits=${hitTotal})`);
        }
      }
    }
  } finally {
    if (prevAC === undefined) delete globalThis.AudioContext;
    else globalThis.AudioContext = prevAC;
  }
});

test('consistency e2e: all 15 skills across 3D WebGL2 & 2D Canvas2D, high/low quality, and 4 viewports render cleanly', async (t) => {
  const launched = await launch();
  if (launched.skip) return t.skip(launched.skip);
  const server = await serveDist();
  try {
    // 1. Dual-renderer full 15-skill audit (3D + 2D)
    for (const mode of [{ name: '3d', query: '' }, { name: '2d', query: '?renderer=2d' }]) {
      const { context, page, errors } = await openGame(launched.browser, server.url, { width: 1280, height: 720, query: mode.query });
      try {
        const results = await page.evaluate(async expectedMap => {
          const out = [];
          for (const [heroId, castTypes] of Object.entries(expectedMap)) {
            await window.__starfall.start({ heroId, seed: 1920 });
            window.__starfall.freeze(true);
            const w = window.__starfall.world, r = window.__starfall.renderer, p = w.player;
            const enemy = w.entities.find(e => e.type === 'hero' && e.team === 'red');
            p.level = 6; p.skillLevels = [3, 3, 2]; p.mp = p.maxMp = 9999;
            enemy.hp = enemy.maxHp = 25000;
            enemy.visibleTo.blue = p.visibleTo.red = true;

            for (let slot = 0; slot < 3; slot++) {
              p.cooldowns = [0, 0, 0]; p._castingUntil = 0; p.mp = p.maxMp;
              p.x = 0; p.y = 0; p.facing = 0; enemy.x = 4; enemy.y = 0;
              w.effects.length = 0; r.vfx.reset(w);
              w._buildGrid(); r.resetCamera(p);

              const castType = castTypes[slot];
              const aimDef = {
                slot, castType,
                range: castType === 'self' ? 4.2 : 8,
                radius: castType === 'self' || castType === 'position' ? 4.5 : 0,
                width: castType === 'direction' ? 2 : 0,
                angle: castType === 'cone' ? 110 * Math.PI / 180 : 0,
                targetId: castType === 'target' ? enemy.id : null,
                x: enemy.x, y: enemy.y, cancel: false,
              };
              r.draw(w, { aim: aimDef, showRanges: true, quality: 'high', dt: 1 / 60 });
              const renderedAim = r.lastAimType;

              w.command({ type: 'cast', slot, x: enemy.x, y: enemy.y });
              let peak = 0;
              for (let f = 0; f < 24; f++) {
                w.step(1 / 30);
                r.draw(w, { quality: 'high', dt: 1 / 30 });
                const n = r.vfx.decals.length + r.vfx.shapes.length + r.vfx.particles.length + r.vfx.ribbons.length +
                  r.vfx.orbitShields.size + r.vfx.critAuras.size + r.vfx.spinAuras.size;
                if (n > peak) peak = n;
              }
              out.push({
                heroId, slot, renderedAim, expectedAim: castType,
                magicCircles: r.vfx.stats.magicCirclesSpawned,
                peak,
                hits: r.vfx.stats.hitsPhysical + r.vfx.stats.hitsMagic + r.vfx.stats.hitsCrit,
                nameSprites: r.nameCache ? r.nameCache.size : -1,
              });
            }
          }
          return { is3D: !!window.__starfall.renderer.is3D, out };
        }, EXPECTED_CAST_TYPES);

        assert.equal(results.is3D, mode.name === '3d', `${mode.name}: expected backend`);
        assert.equal(results.out.length, 15, `${mode.name}: tested all 15 skills`);
        for (const item of results.out) {
          assert.equal(item.magicCircles, 0, `${mode.name} ${item.heroId} s${item.slot + 1}: zero magic circles`);
          assert.equal(item.renderedAim, item.expectedAim, `${mode.name} ${item.heroId} s${item.slot + 1}: aim=${item.expectedAim}`);
          assert.ok(item.peak >= 4, `${mode.name} ${item.heroId} s${item.slot + 1}: peak VFX primitives=${item.peak}`);
          if (!(item.heroId === 'marksman' && item.slot === 1)) {
            assert.ok(item.hits >= 1, `${mode.name} ${item.heroId} s${item.slot + 1}: hit VFX rendered`);
          }
          if (mode.name === '3d') assert.ok(item.nameSprites > 0, `${mode.name}: crisp hero name sprites cached`);
        }

        // 2. High/low quality + 4 viewports sweep on the live 3D backend (all 5 heroes' ults + s1 spot-checks)
        if (mode.name === '3d') {
          const viewports = [
            { label: 'phone-portrait', width: 390, height: 844 },
            { label: 'phone-landscape', width: 844, height: 390 },
            { label: 'tablet', width: 1024, height: 768 },
            { label: 'desktop', width: 1280, height: 720 },
          ];
          for (const vp of viewports) {
            await page.setViewportSize({ width: vp.width, height: vp.height });
            const vpReport = await page.evaluate(async ({ width, height }) => {
              window.dispatchEvent(new Event('resize'));
              const heroIds = ['tank', 'fighter', 'mage', 'marksman', 'assassin'];
              const rows = [];
              for (const quality of ['high', 'low']) {
                for (const heroId of heroIds) {
                  await window.__starfall.start({ heroId, seed: 1930 });
                  window.__starfall.freeze(true);
                  const w = window.__starfall.world, r = window.__starfall.renderer, p = w.player;
                  r.resize(width, height, 1, 1);
                  const enemy = w.entities.find(e => e.type === 'hero' && e.team === 'red');
                  p.level = 6; p.skillLevels = [3, 3, 2]; p.mp = p.maxMp = 9999;
                  p.x = 0; p.y = 0; p.facing = 0; enemy.x = 4; enemy.y = 0; enemy.hp = enemy.maxHp = 25000;
                  enemy.visibleTo.blue = p.visibleTo.red = true;
                  w._buildGrid(); r.resetCamera(p);

                  w.command({ type: 'cast', slot: 2, x: 4, y: 0 });
                  let sumMs = 0, frames = 0;
                  for (let f = 0; f < 10; f++) {
                    w.step(1 / 30);
                    const t0 = performance.now();
                    r.draw(w, { quality, dt: 1 / 30 });
                    sumMs += performance.now() - t0;
                    frames++;
                  }
                  p.cooldowns[0] = 0; p._castingUntil = 0;
                  w.command({ type: 'cast', slot: 0, x: 4, y: 0 });
                  for (let f = 0; f < 4; f++) {
                    w.step(1 / 30);
                    const t0 = performance.now();
                    r.draw(w, { quality, dt: 1 / 30 });
                    sumMs += performance.now() - t0;
                    frames++;
                  }
                  rows.push({
                    quality, heroId, width: r.width, height: r.height,
                    avgMs: +(sumMs / frames).toFixed(2),
                    magicCircles: r.vfx.stats.magicCirclesSpawned,
                    nameSprites: r.nameCache ? r.nameCache.size : 0,
                  });
                }
              }
              return rows;
            }, { width: vp.width, height: vp.height });

            assert.equal(vpReport.length, 10, `${vp.label}: 5 heroes x 2 qualities verified`);
            for (const row of vpReport) {
              assert.equal(row.width, vp.width, `${vp.label}: viewport width synced`);
              assert.equal(row.height, vp.height, `${vp.label}: viewport height synced`);
              assert.equal(row.magicCircles, 0, `${vp.label} ${row.quality} ${row.heroId}: zero magic circles`);
              assert.ok(Number.isFinite(row.avgMs) && row.avgMs > 0, `${vp.label} ${row.quality} ${row.heroId}: valid frame time`);
              assert.ok(row.nameSprites > 0, `${vp.label} ${row.quality} ${row.heroId}: hero name sprites cached`);
            }
            const hiAvg = (vpReport.filter(r => r.quality === 'high').reduce((a, b) => a + b.avgMs, 0) / 5).toFixed(2);
            const loAvg = (vpReport.filter(r => r.quality === 'low').reduce((a, b) => a + b.avgMs, 0) / 5).toFixed(2);
            console.log(`[viewport ${vp.label} ${vp.width}x${vp.height}] highAvgMs=${hiAvg} lowAvgMs=${loAvg}`);
          }
        }
        assert.deepEqual(errors, [], `${mode.name}: zero console/page errors across all 15 skills`);
      } finally {
        await context.close();
      }
    }
  } finally {
    await server.close();
    await launched.browser.close();
  }
});
