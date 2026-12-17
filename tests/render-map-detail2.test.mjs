import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import '../dist/blender-assets.js';
import { VERTEX_STRIDE, GROUND_FS } from '../dist/glkit.js';
import {
  MAP_TRIANGLE_BUDGET, MAP_DETAIL_TIERS, RENDER_TIERS,
  resolveRenderProfile, buildMapDetailGeometry, Renderer3D,
} from '../dist/render3d.js';
import { MAP } from '../dist/sim.js';

function pointInPoly(x, z, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > z) !== (b.y > z) && x < (b.x - a.x) * (z - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

test('r147: GROUND_FS exposes uMapDetail shader passes with clean zero early-outs', () => {
  assert.match(GROUND_FS, /uniform vec4 uMapDetail;/);
  assert.match(GROUND_FS, /evalBridgeAndShoreDetail\(vW, col, stone, bank, shore, n1, n2, n3, gravel\)/);
  assert.match(GROUND_FS, /evalGrassAndPathDetail\(vW, col, a, b, bush, bushEdge, track, leaf, gravel, n3\)/);
  assert.match(GROUND_FS, /evalBasePlazaDetail\(vW, col, b\.g, n2, n3\)/);
  assert.match(GROUND_FS, /if \(uMapDetail\.x <= 0\.001\) return col;/);
  assert.match(GROUND_FS, /if \(uMapDetail\.y <= 0\.001 && uMapDetail\.z <= 0\.001\) return col;/);
  assert.match(GROUND_FS, /if \(uMapDetail\.w <= 0\.001 \|\| plazaMask <= 0\.10\) return col;/);
});

test('r147: MAP_DETAIL_TIERS and RENDER_TIERS scale from high to medium and turn off on low', () => {
  assert.equal(MAP_TRIANGLE_BUDGET, 90000);
  assert.equal(MAP_DETAIL_TIERS.high.mapDetail, true);
  assert.equal(MAP_DETAIL_TIERS.medium.mapDetail, true);
  assert.equal(MAP_DETAIL_TIERS.low.mapDetail, false);
  for (const ch of ['riverDetail', 'grassLayer', 'jungleDecal', 'baseDecor']) {
    assert.equal(MAP_DETAIL_TIERS.high[ch], 1);
    assert.ok(MAP_DETAIL_TIERS.medium[ch] > 0 && MAP_DETAIL_TIERS.medium[ch] < 1, `medium.${ch}`);
    assert.equal(MAP_DETAIL_TIERS.low[ch], 0, `low.${ch} must be 0`);
    assert.equal(RENDER_TIERS.high[ch], MAP_DETAIL_TIERS.high[ch]);
    assert.equal(RENDER_TIERS.medium[ch], MAP_DETAIL_TIERS.medium[ch]);
    assert.equal(RENDER_TIERS.low[ch], MAP_DETAIL_TIERS.low[ch]);
  }
});

test('r147: resolveRenderProfile gates map details by quality, FPS tier, master and per-channel overrides', () => {
  const hi = resolveRenderProfile({ quality: 'high', fps: 60 });
  assert.equal(hi.effectiveTier, 'high');
  assert.equal(hi.mapDetail, true);
  assert.equal(hi.riverDetail, 1);
  assert.equal(hi.grassLayer, 1);
  assert.equal(hi.jungleDecal, 1);
  assert.equal(hi.baseDecor, 1);

  const mid = resolveRenderProfile({ quality: 'high', fps: 38 });
  assert.equal(mid.effectiveTier, 'medium');
  assert.equal(mid.mapDetail, true);
  assert.equal(mid.riverDetail, MAP_DETAIL_TIERS.medium.riverDetail);
  assert.equal(mid.grassLayer, MAP_DETAIL_TIERS.medium.grassLayer);
  assert.equal(mid.jungleDecal, MAP_DETAIL_TIERS.medium.jungleDecal);
  assert.equal(mid.baseDecor, MAP_DETAIL_TIERS.medium.baseDecor);

  const fpsLow = resolveRenderProfile({ quality: 'high', fps: 22 });
  assert.equal(fpsLow.effectiveTier, 'low');
  assert.equal(fpsLow.mapDetail, false);
  for (const ch of ['riverDetail', 'grassLayer', 'jungleDecal', 'baseDecor']) {
    assert.equal(fpsLow[ch], 0, `fpsLow.${ch} must be 0`);
  }

  // Explicit low quality is never upgraded by high FPS
  const userLow = resolveRenderProfile({ quality: 'low', fps: 120 });
  assert.equal(userLow.effectiveTier, 'low');
  assert.equal(userLow.mapDetail, false);
  assert.equal(userLow.riverDetail, 0);
  assert.equal(userLow.baseDecor, 0);

  // Master mapDetail toggle disables/enables all 4 channels cleanly
  const forcedOff = resolveRenderProfile({ quality: 'high', mapDetail: false });
  assert.equal(forcedOff.mapDetail, false);
  for (const ch of ['riverDetail', 'grassLayer', 'jungleDecal', 'baseDecor']) {
    assert.equal(forcedOff[ch], 0);
  }
  const forcedOn = resolveRenderProfile({ quality: 'low', mapDetail: true });
  assert.equal(forcedOn.mapDetail, true);
  for (const ch of ['riverDetail', 'grassLayer', 'jungleDecal', 'baseDecor']) {
    assert.equal(forcedOn[ch], 1);
  }

  // Independent per-channel overrides
  const custom = resolveRenderProfile({ quality: 'high', mapDetail: false, riverDetail: true, baseDecor: 0.5 });
  assert.equal(custom.mapDetail, true);
  assert.equal(custom.riverDetail, 1);
  assert.equal(custom.baseDecor, 0.5);
  assert.equal(custom.grassLayer, 0);
  assert.equal(custom.jungleDecal, 0);
});

test('r147: procedural map details stay within 90000 triangle budget across full, fallback and tight budgets', () => {
  // Synthetic headroom for exercising the full-detail path, not the shipped scenery count.
  const fullBudget = MAP_TRIANGLE_BUDGET - 81732;
  const full = buildMapDetailGeometry({ bound: MAP.bound, budget: fullBudget });
  assert.equal(full.compact, false);
  assert.ok(full.counts.river > 200, `river detail triangles (${full.counts.river})`);
  assert.ok(full.counts.grass > 200, `grass layer triangles (${full.counts.grass})`);
  assert.ok(full.counts.jungleDecal > 150, `jungle decal triangles (${full.counts.jungleDecal})`);
  assert.ok(full.counts.base > 300, `base decor triangles (${full.counts.base})`);
  assert.equal(
    full.counts.total,
    full.counts.river + full.counts.grass + full.counts.jungleDecal + full.counts.base,
  );
  assert.ok(81732 + full.counts.total <= MAP_TRIANGLE_BUDGET,
    `full total ${81732 + full.counts.total} must stay <= ${MAP_TRIANGLE_BUDGET}`);

  // Fallback without BlenderAssets (89049 base -> 951 remaining) auto-switches to compact preset
  const fbBudget = MAP_TRIANGLE_BUDGET - 89049;
  const fb = buildMapDetailGeometry({ bound: MAP.bound, budget: fbBudget });
  assert.equal(fb.compact, true);
  assert.ok(fb.counts.total > 0 && fb.counts.total <= fbBudget,
    `fallback detail ${fb.counts.total} must fit remaining budget ${fbBudget}`);
  assert.ok(89049 + fb.counts.total <= MAP_TRIANGLE_BUDGET);

  // Zero budget gracefully skips geometry instead of exceeding cap
  const zero = buildMapDetailGeometry({ bound: MAP.bound, budget: 0 });
  assert.equal(zero.counts.total, 0);
});

test('r147: procedural geometry has finite vertices, wind weights, walkable bridge clearance and safe decals', () => {
  const built = buildMapDetailGeometry({ bound: MAP.bound, budget: MAP_TRIANGLE_BUDGET - 81732 });
  const allGeos = [
    ...[...built.riverMap.values()].map(c => c.geo),
    ...[...built.riverGrassMap.values()].map(c => c.geo),
    ...[...built.grassMap.values()].map(c => c.geo),
    ...[...built.baseMap.values()].map(c => c.geo),
    built.riverDecal, built.jungleDecal, built.baseDecal,
  ];
  for (const g of allGeos) {
    const d = g.data();
    assert.equal(d.length % (3 * VERTEX_STRIDE), 0);
    for (let i = 0; i < d.length; i++) {
      assert.ok(Number.isFinite(d[i]), `non-finite vertex float at ${i}`);
    }
  }

  // Every grass-layer & reed vertex uses wind alpha >= 2.0 (pinned roots at 2.0, bending tips > 2.0)
  let windMoved = 0;
  for (const map of [built.grassMap, built.riverGrassMap]) {
    for (const { geo } of map.values()) {
      const d = geo.data();
      for (let i = 0; i < d.length; i += VERTEX_STRIDE) {
        assert.ok(d[i + 9] >= 2.0 && d[i + 9] <= 3.2001, `grass wind alpha out of range: ${d[i + 9]}`);
        if (d[i + 9] > 2.001) windMoved++;
      }
    }
  }
  assert.ok(windMoved > 100, 'layered grass & reeds must carry animated tip weights');

  // Elevated mid-lane bridge parapets keep the walkable mid-lane center (|v| < 3.6) clear
  for (const { geo } of built.riverMap.values()) {
    const d = geo.data();
    for (let i = 0; i < d.length; i += VERTEX_STRIDE) {
      const x = d[i], y = d[i + 1], z = d[i + 2];
      const u = (x - z) * Math.SQRT1_2;
      const v = (x + z) * Math.SQRT1_2;
      if (Math.abs(u) <= 5.5 && y > 0.05) {
        assert.ok(Math.abs(v) >= 3.6, `bridge structure at (${x.toFixed(2)}, ${z.toFixed(2)}) encroaches mid-lane center (v=${v.toFixed(2)})`);
      }
    }
  }

  // Jungle path decals stay strictly outside wall polygons and near ground level
  const jd = built.jungleDecal.data();
  for (let i = 0; i < jd.length; i += 3 * VERTEX_STRIDE) {
    const cx = (jd[i] + jd[i + VERTEX_STRIDE] + jd[i + 2 * VERTEX_STRIDE]) / 3;
    const cy = (jd[i + 1] + jd[i + VERTEX_STRIDE + 1] + jd[i + 2 * VERTEX_STRIDE + 1]) / 3;
    const cz = (jd[i + 2] + jd[i + VERTEX_STRIDE + 2] + jd[i + 2 * VERTEX_STRIDE + 2]) / 3;
    assert.ok(cy > 0.01 && cy < 0.05, `jungle decal y=${cy} should lie flat on ground`);
    for (const w of MAP.walls) {
      assert.ok(!pointInPoly(cx, cz, w), `jungle decal (${cx.toFixed(2)}, ${cz.toFixed(2)}) inside wall polygon`);
    }
  }

  // Base decorative structures stay clear of spawn dais (DAIS_R=5.6) & core pedestal (R=3.5) on both teams
  let blueBaseVerts = 0, redBaseVerts = 0;
  for (const { geo } of built.baseMap.values()) {
    const d = geo.data();
    for (let i = 0; i < d.length; i += VERTEX_STRIDE) {
      const x = d[i], z = d[i + 2];
      if (x < 0 && z > 0) blueBaseVerts++;
      if (x > 0 && z < 0) redBaseVerts++;
      for (const t of ['blue', 'red']) {
        const f = MAP.fountains[t], c = MAP.cores[t];
        assert.ok(Math.hypot(x - f.x, z - f.y) > 5.75, `${t} base structure overlaps fountain dais at (${x.toFixed(2)}, ${z.toFixed(2)})`);
        assert.ok(Math.hypot(x - c.x, z - c.y) > 3.8, `${t} base structure overlaps core pedestal at (${x.toFixed(2)}, ${z.toFixed(2)})`);
      }
    }
  }
  assert.equal(blueBaseVerts, redBaseVerts, 'Blue and Red base decorations must be symmetric');
  assert.ok(blueBaseVerts > 0);
});

test('r147: Renderer3D wires _buildMapDetails, uMapDetail, setMapDetailOptions and total triangles <= 90000', () => {
  const src = readFileSync(new URL('../dist/render3d.js', import.meta.url), 'utf8');
  assert.equal(typeof Renderer3D.prototype.setMapDetailOptions, 'function');
  assert.ok(src.includes('gl.uniform4fv(G.u.uMapDetail, this._detailVec)'));
  assert.ok(src.includes('if (profile.riverDetail > 0.001 && this.detailRiverChunks)'));
  assert.ok(src.includes('if (profile.grassLayer > 0.001 && this.detailGrassChunks)'));
  assert.ok(src.includes('if (profile.jungleDecal > 0.001 && this.detailJungleDecals)'));
  assert.ok(src.includes('if (profile.baseDecor > 0.001 && this.detailBaseDecals)'));
  assert.ok(src.includes('this.stats.mapDetail = profile.mapDetail;'));

  const gl = {
    createVertexArray() {}, createBuffer() {}, bindVertexArray() {}, bindBuffer() {},
    enableVertexAttribArray() {}, vertexAttribPointer() {}, bufferData() {},
  };
  const r = { gl, bound: Number(MAP.bound), stats: {} };
  Renderer3D.prototype._buildScenery.call(r);
  assert.equal(r.triangles, 85294);
  Renderer3D.prototype._buildMapDetails.call(r);
  assert.equal(r.baseTriangles, 85294);
  assert.ok(r.detailTriangles > 0);
  for (const channel of ['river', 'grass', 'jungleDecal', 'base']) {
    assert.ok(r.detailCounts[channel] > 0, `live budget must preserve ${channel} details`);
  }
  assert.equal(r.triangles, r.baseTriangles + r.detailTriangles);
  assert.ok(r.triangles <= MAP_TRIANGLE_BUDGET, `total triangles ${r.triangles} <= ${MAP_TRIANGLE_BUDGET}`);
});
