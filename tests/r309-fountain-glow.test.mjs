import test from 'node:test';
import assert from 'node:assert/strict';
import { Geo, VERTEX_STRIDE } from '../dist/glkit.js';
import { addSpawnDais, core } from '../dist/models3d.js';
import { BATTLE_GROUND_FS, evaluateBaseAuraPlan } from '../dist/render3d.js';
import { MAP } from '../dist/sim.js';

for (const team of ['blue', 'red']) {
  test(`${team} fountain stone and unlit markings stay subdued`, () => {
    const stone = new Geo(), markings = new Geo();
    addSpawnDais(stone, markings, 0, 0, 5.6, .28, team);
    assert.ok(stone.n && markings.n);
    for (let i = 0; i < stone.n; i += VERTEX_STRIDE) {
      assert.equal(stone.buf[i + 9], 0, 'stone emissive');
      assert.ok(Math.max(...stone.buf.subarray(i + 6, i + 9)) <= .56, 'stone albedo');
    }
    for (let i = 9; i < markings.n; i += VERTEX_STRIDE) {
      assert.ok(markings.buf[i] > 0 && markings.buf[i] <= .46, 'decal alpha');
    }
  });

  test(`${team} adjacent core has a dim halo and small bright accents`, () => {
    const { gem } = core(team);
    let bright = 0;
    for (let i = 9; i < gem.n; i += VERTEX_STRIDE) {
      if (gem.buf[i] > .29) bright++;
    }
    // The four tiny orbiting crystals still use the brighter accent material.
    assert.ok(bright < .25 * gem.n / VERTEX_STRIDE);
    for (let i = 0; i < 180; i++) {
      const { glow } = evaluateBaseAuraPlan(i / 30, team, MAP.cores[team], null);
      for (const p of glow) assert.ok(p.color[3] <= (p.r > 1 ? .09 : .18));
    }
  });

  test(`${team} fountain glow stays capped throughout the pulse`, () => {
    for (const strength of [.65, 1]) for (let i = 0; i < 240; i++) {
      const { ground, glow } = evaluateBaseAuraPlan(i / 30, team, null, MAP.fountains[team], strength);
      assert.ok(ground[0].color[3] <= .035);
      assert.ok(glow[0].color[3] <= .018);
      assert.ok(glow[1].color[3] > 0 && glow[1].color[3] <= .04);
      assert.ok(glow.slice(2).every(p => p.color[3] <= .08));
    }
  });
}

test('battle ground fountain pulse peaks below .16', () => {
  const [, base, amplitude] = BATTLE_GROUND_FS.match(/float pulseF = ([\d.]+) \+ ([\d.]+) \* sin/);
  assert.ok(+base + +amplitude < .16);
});
