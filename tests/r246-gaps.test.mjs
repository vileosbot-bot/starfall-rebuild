import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Geo, mesh, VERTEX_STRIDE, MAT, PATTERN, PATTERN_NAMES, PATTERN_SPEC,
  resolvePatternId, evaluatePatternResponse,
  XRAY_PULL_DEFAULT, xrayDitherMask,
  WATER_DETAIL_TIERS, resolveWaterDetail, causticTexture,
  MESH_VS, MESH_FS, GROUND_FS,
} from '../dist/glkit.js';
import {
  xrayPlan, XRAY_PULL, XRAY_ALPHA, XRAY_COLORS,
  ATTACH_POINTS, ATTACH_FALLBACK, ATTACH_FX_PRIORITY, MODEL_ATTACH_POINTS,
  modelAttachPoints, attachFallback, resolveAttachPoint, VfxController,
} from '../dist/vfx.js';
import {
  CAMP_MARKERS, campMarker, PING_PERIOD, pingModel, ALERT_HZ, alertModel, drawMinimapMarkers,
} from '../dist/minimap.js';
import { resolveDisplayEffects } from '../dist/display.js';
import { HEROES } from '../dist/sim.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} !~= ${b}`);

// ---- GAP-171 / GAP-172 / GAP-173 regression guards (already closed in minimap.js) ----

test('GAP-171 guard: minimap camp markers cover all 6 variants with epic 5.2d/+2.4d/+4.6d & dot +2d rings', () => {
  assert.deepEqual(Object.keys(CAMP_MARKERS).sort(), [
    'abyss_drake', 'ember_golem', 'frost_golem', 'glimwing', 'mossback', 'star_colossus',
  ]);
  const drake = campMarker({ variant: 'abyss_drake', alive: true }, 172);
  near(drake.r, 5.2);
  assert.equal(drake.shape, 'triangle');
  assert.equal(drake.rings.length, 1);
  near(drake.rings[0].radius, 7.6);

  const colossus = campMarker({ variant: 'star_colossus', alive: true }, 172);
  near(colossus.r, 5.2);
  assert.equal(colossus.shape, 'diamond');
  assert.equal(colossus.rings.length, 2);
  near(colossus.rings[0].radius, 7.6);
  near(colossus.rings[1].radius, 9.8);
  near(colossus.rings[1].alpha, 0.7);

  for (const buff of ['frost_golem', 'ember_golem']) {
    const m = campMarker({ variant: buff, alive: true }, 172);
    assert.equal(m.shape, 'dot');
    assert.equal(m.rings.length, 1);
    near(m.rings[0].radius, m.r + 2);
  }
});

test('GAP-172 & GAP-173 guard: minimap ping uses [4d,3.5d] flowing dash + 1.2s dual rings; alert blinks at 6Hz', () => {
  assert.equal(PING_PERIOD, 1.2);
  const p0 = pingModel({ x: 20, y: 0, fromX: -20, fromY: 0, t0: 10 }, 10.3, 172);
  assert.deepEqual(p0.dash, [4, 3.5]);
  assert.ok(p0.dashOffset < 0, 'dash offset flows over time');
  assert.equal(p0.rings.length, 2);
  near(p0.rings[1].phase - p0.rings[0].phase, 0.5);
  assert.equal(p0.showLine, true);

  assert.equal(ALERT_HZ, 6);
  const aOn = alertModel({ kind: 'alert', x: 0, y: 0, t0: 50 }, 50, 172);
  const aOff = alertModel({ kind: 'alert', x: 0, y: 0, t0: 50 }, 50 + 1 / 6, 172);
  assert.equal(aOn.visible, true);
  assert.equal(aOn.bars.length, 2);
  assert.equal(aOff.visible, false);
  assert.equal(alertModel({ kind: 'kill', x: 0, y: 0, t0: 50 }, 50, 172), null);

  const rects = [];
  const ctx = {
    globalAlpha: 1,
    save() {}, restore() {}, setLineDash() {}, beginPath() {}, moveTo() {}, lineTo() {}, arc() {}, stroke() {},
    fillRect(...args) { rects.push({ args, fillStyle: this.fillStyle }); },
  };
  drawMinimapMarkers(ctx, { time: 50 }, { now: 50, alerts: [{ kind: 'alert', x: 0, y: 0, t0: 50 }] }, 172);
  assert.equal(rects.length, 2);
  assert.equal(rects[0].fillStyle, '#fff1f1');
});

// ---- GAP-194: independent waterDetail 0/1/2 tiers & 256x256 procedural caustic texture ----

test('GAP-194: waterDetail 0/1/2 tiers align with display effects and GROUND_FS branches cleanly', () => {
  for (const [quality, expected] of [['low', 0], ['medium', 1], ['high', 2]]) {
    const wd = resolveDisplayEffects(quality).waterDetail;
    assert.equal(wd, expected);
    assert.equal(resolveWaterDetail(wd).detail, expected);
  }
  assert.equal(WATER_DETAIL_TIERS[0].waves, false);
  assert.equal(WATER_DETAIL_TIERS[0].caustics, false);
  assert.equal(WATER_DETAIL_TIERS[1].waves, true);
  assert.equal(WATER_DETAIL_TIERS[1].caustics, false);
  assert.equal(WATER_DETAIL_TIERS[2].waves, true);
  assert.equal(WATER_DETAIL_TIERS[2].caustics, true);
  assert.equal(resolveWaterDetail(-5).detail, 0);
  assert.equal(resolveWaterDetail(99).detail, 2);
  assert.equal(resolveWaterDetail(NaN).detail, 2);

  assert.match(GROUND_FS, /uniform int uWaterMode;/);
  assert.match(GROUND_FS, /uniform int uWaterDetail;/);
  assert.match(GROUND_FS, /uniform int uUseCaustic;/);
  assert.match(GROUND_FS, /uniform sampler2D uCaustic;/);
  assert.match(GROUND_FS, /int wd = effectiveWaterDetail\(uDetail\);/);
  assert.match(GROUND_FS, /if \(wd >= 1\)/);
  assert.match(GROUND_FS, /if \(wd >= 2\)/);
  assert.match(GROUND_FS, /sampleWaterCaustic\(along, across, uTime, wave, crossWave\)/);
});

test('GAP-194: causticTexture(256) generates deterministic seamless periodic 256x256 caustic webs', () => {
  const tex = causticTexture(256);
  const tex2 = causticTexture(256);
  assert.equal(tex.size, 256);
  assert.equal(tex.data.length, 256 * 256 * 4);
  assert.deepEqual(tex.data, tex2.data, 'procedural caustic texture is deterministic');

  let minR = 255, maxR = 0, sumR = 0, diffRG = 0;
  for (let i = 0; i < tex.data.length; i += 4) {
    const r = tex.data[i], g = tex.data[i + 1];
    if (r < minR) minR = r;
    if (r > maxR) maxR = r;
    sumR += r;
    if (Math.abs(r - g) > 10) diffRG++;
  }
  const meanR = sumR / (256 * 256);
  assert.ok(minR < 15 && maxR > 220, `high-contrast caustic filaments expected (min=${minR}, max=${maxR})`);
  assert.ok(meanR > 10 && meanR < 160, `caustic web should stay sparse/bright, not flat (mean=${meanR.toFixed(1)})`);
  assert.ok(diffRG > 10000, 'primary (R) and secondary (G) caustic webs are distinct layers');

  // Verify periodic seamless wrap across horizontal and vertical borders (border gradient <= interior ridge gradient).
  let maxHJump = 0, maxVJump = 0, interiorHMax = 0, interiorVMax = 0;
  for (let y = 0; y < 256; y++) {
    const left = tex.data[(y * 256 + 0) * 4];
    const right = tex.data[(y * 256 + 255) * 4];
    maxHJump = Math.max(maxHJump, Math.abs(left - right));
    for (let x = 1; x < 256; x++) {
      interiorHMax = Math.max(interiorHMax, Math.abs(tex.data[(y * 256 + x) * 4] - tex.data[(y * 256 + x - 1) * 4]));
    }
  }
  for (let x = 0; x < 256; x++) {
    const top = tex.data[(0 * 256 + x) * 4];
    const bot = tex.data[(255 * 256 + x) * 4];
    maxVJump = Math.max(maxVJump, Math.abs(top - bot));
    for (let y = 1; y < 256; y++) {
      interiorVMax = Math.max(interiorVMax, Math.abs(tex.data[(y * 256 + x) * 4] - tex.data[((y - 1) * 256 + x) * 4]));
    }
  }
  assert.ok(maxHJump <= interiorHMax * 1.1 && maxVJump <= interiorVMax * 1.1,
    `caustic texture wraps seamlessly across borders (H=${maxHJump}/${interiorHMax}, V=${maxVJump}/${interiorVMax})`);
});

// ---- GAP-563: independent surface pattern channel (8 En patterns, separate from MAT) ----

test('GAP-563: 8 independent surface patterns stay decoupled from VERTEX_STRIDE=14 and 7 MAT ids', () => {
  assert.equal(VERTEX_STRIDE, 14);
  assert.deepEqual(Object.keys(MAT), ['cloth', 'skin', 'leather', 'metal', 'crystal', 'fur', 'rock']);
  assert.deepEqual(PATTERN_NAMES, ['scale', 'strata', 'fur', 'weave', 'bark', 'lava', 'vein', 'meteor']);
  assert.equal(PATTERN.none, 0);
  PATTERN_NAMES.forEach((name, idx) => {
    assert.equal(PATTERN[name], idx + 1);
    assert.equal(PATTERN_SPEC[idx + 1].name, name);
    assert.equal(resolvePatternId(name), idx + 1);
    assert.equal(resolvePatternId(idx + 1), idx + 1);
  });
  for (const bad of ['unknown', 'constructor', -1, 9, NaN, null, undefined]) {
    assert.equal(resolvePatternId(bad), PATTERN.none);
  }

  // CPU mirror produces spatial variation for every pattern and emissive glow for lava/vein/meteor.
  assert.deepEqual(evaluatePatternResponse('none', 0.3, 0.5, 0.2), { gain: 1, emissive: [0, 0, 0] });
  for (const name of PATTERN_NAMES) {
    const gains = new Set();
    let maxEmit = 0;
    for (let ix = 0; ix < 8; ix++) for (let iy = 0; iy < 8; iy++) {
      const r = evaluatePatternResponse(name, ix * 0.055, iy * 0.05, (ix + iy) * 0.03, 1.2);
      gains.add(r.gain.toFixed(3));
      maxEmit = Math.max(maxEmit, ...r.emissive);
    }
    assert.ok(gains.size > 5, `${name} varies spatially across local coordinates`);
    if (name === 'lava' || name === 'vein' || name === 'meteor') {
      assert.ok(maxEmit > 0.05, `${name} emits accent glow (max=${maxEmit.toFixed(3)})`);
    } else {
      assert.equal(maxEmit, 0, `${name} has zero self-emission`);
    }
  }
});

test('GAP-563: Geo.pattern() and mesh() bind independent location=6 VBO without altering matId or stride', () => {
  const plain = new Geo().mat('rock').box(1, 1, 1);
  assert.equal(plain.patternData(), null, 'unpatterned geometry skips pattern VBO allocation');

  const g = new Geo()
    .style({ mat: 'rock', pattern: 'strata' }).tri([0, 0, 0], [1, 0, 0], [0, 1, 0])
    .style({ mat: 'metal', pattern: 'lava' }).tri([0, 0, 1], [1, 0, 1], [0, 1, 1])
    .resetStyle().tri([0, 0, 2], [1, 0, 2], [0, 1, 2]);

  assert.equal(g.count, 9);
  assert.equal(g.data().length, 9 * VERTEX_STRIDE);
  const pat = g.patternData();
  assert.ok(pat instanceof Float32Array && pat.length === 9);
  assert.deepEqual(Array.from(pat), [2, 2, 2, 6, 6, 6, 0, 0, 0]);
  // Verify matId in aMat.x stayed strictly intact (rock=6, metal=3, cloth=0).
  assert.equal(g.buf[0 * VERTEX_STRIDE + 10], MAT.rock);
  assert.equal(g.buf[3 * VERTEX_STRIDE + 10], MAT.metal);
  assert.equal(g.buf[6 * VERTEX_STRIDE + 10], MAT.cloth);

  const enabledAttrs = [];
  const gl = {
    ARRAY_BUFFER: 1, STATIC_DRAW: 2, FLOAT: 3,
    createVertexArray: () => ({}),
    createBuffer: () => ({ id: Math.random() }),
    bindVertexArray() {},
    bindBuffer() {},
    bufferData() {},
    enableVertexAttribArray(loc) { enabledAttrs.push(loc); },
    vertexAttribPointer() {},
  };
  const mPat = mesh(gl, g);
  assert.equal(mPat.hasPattern, true);
  assert.ok(mPat.patBuf !== null);
  assert.ok(enabledAttrs.includes(6), 'mesh enables independent attribute location 6 for patterns');

  enabledAttrs.length = 0;
  const mPlain = mesh(gl, plain);
  assert.equal(mPlain.hasPattern, false);
  assert.equal(mPlain.patBuf, null);
  assert.ok(!enabledAttrs.includes(6), 'unpatterned mesh leaves location 6 disabled');

  assert.match(MESH_VS, /layout\(location=6\) in float aPattern;/);
  assert.match(MESH_VS, /vPattern = aPattern;/);
  assert.match(MESH_FS, /uniform int uPatternOff;/);
  assert.match(MESH_FS, /evalSurfacePattern\(pat, vL, uTime, patEmit\)/);
  for (let i = 1; i <= 8; i++) assert.match(MESH_FS, new RegExp(`if \\(pat == ${i}\\)`));
});

// ---- GAP-302: xray occluded silhouette (uPull=0.7 + 4x4 Bayer dither + dying gate) ----

test('GAP-302: MESH_VS applies uPull=0.7 toward camera and MESH_FS renders Bayer dither xray silhouette', () => {
  assert.equal(XRAY_PULL_DEFAULT, 0.7);
  assert.equal(XRAY_PULL, 0.7);
  assert.equal(XRAY_ALPHA, 0.6);

  // Verify 4x4 Bayer dither coverage across a full 4x4 tile at key alpha values.
  const tileCount = alpha => {
    let pass = 0;
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) if (xrayDitherMask(x, y, alpha)) pass++;
    return pass;
  };
  assert.equal(tileCount(0), 0);
  assert.equal(tileCount(1), 16);
  const midPass = tileCount(XRAY_ALPHA);
  assert.ok(midPass >= 9 && midPass <= 10, `alpha=0.6 dither passes ~60% of 4x4 tile (got ${midPass}/16)`);
  assert.equal(xrayDitherMask(-1, -1, 0.6), xrayDitherMask(3, 3, 0.6));

  // Verify cross-stage uniform precision compatibility (mediump in MESH_VS matches precision mediump in MESH_FS).
  assert.match(MESH_VS, /uniform mediump vec4 uTint; uniform mediump vec3 uAdd; uniform mediump vec3 uEye; uniform mediump float uPull;/);
  assert.match(MESH_VS, /float pull = uPull > 0\.0 \? uPull : \(isXray \? 0\.7 : 0\.0\);/);
  assert.match(MESH_VS, /w\.xyz \+= \(toEye \/ dEye\) \* pull;/);
  assert.match(MESH_FS, /if \(xrayBayer4\(ivec2\(gl_FragCoord\.xy\)\) > xAlpha\) discard;/);
  assert.match(MESH_FS, /o = vec4\(uAdd, xAlpha\);/);
  // Standard decal branch stays untouched for non-xray uMode==1 draws.
  assert.match(MESH_FS, /o = vec4\(albedo \+ uAdd, vC\.a \* uTint\.a\);/);

  // xrayPlan rejects dying units while preserving exact legacy return shape and 4 role colors.
  const base = { team: 'red', playerTeam: 'blue', alive: true, spawnT: 1, visible: true };
  assert.equal(xrayPlan({ ...base, dying: true }), null);
  assert.deepEqual(xrayPlan({ ...base, dying: false }), { role: 'enemy', color: XRAY_COLORS.enemy, alpha: 0.6, pull: 0.7 });
  assert.equal(xrayPlan({ ...base, visible: false }), null);
});

// ---- GAP-312: per-model attach tables, vent anchor & vent/muzzle priority resolution ----

test('GAP-312: per-model attach tables define all 5 heroes + 6 monsters with vent while keeping legacy 6-key exports', () => {
  assert.deepEqual(Object.keys(ATTACH_POINTS).sort(), ['chest', 'handL', 'handR', 'head', 'muzzle', 'weapon']);
  assert.deepEqual(Object.keys(ATTACH_FALLBACK).sort(), ['chest', 'handL', 'handR', 'head', 'muzzle', 'weapon']);
  assert.deepEqual(ATTACH_FX_PRIORITY, ['vent', 'muzzle', 'weapon']);

  const allModels = [
    'tank', 'fighter', 'mage', 'marksman', 'assassin',
    'mossback', 'glimwing', 'frost_golem', 'ember_golem', 'abyss_drake', 'star_colossus',
  ];
  for (const id of allModels) {
    const tbl = modelAttachPoints(id);
    assert.equal(tbl, MODEL_ATTACH_POINTS[id]);
    assert.deepEqual(Object.keys(tbl).sort(), ['chest', 'handL', 'handR', 'head', 'muzzle', 'vent', 'weapon']);
    for (const spec of Object.values(tbl)) {
      assert.equal(typeof spec.joint, 'string');
      assert.ok(spec.offset.length === 3 && spec.offset.every(Number.isFinite));
    }
  }
  // Hero-specific mounts reflect real weapon geometry in models3d.js.
  assert.equal(MODEL_ATTACH_POINTS.mage.weapon.joint, 'weaponL');
  assert.equal(MODEL_ATTACH_POINTS.marksman.muzzle.joint, 'weaponL');
  assert.equal(MODEL_ATTACH_POINTS.tank.vent.joint, 'weaponL');
  assert.ok(MODEL_ATTACH_POINTS.fighter.muzzle.offset[1] > 1.2, 'Cheng Yaojin axe tip extends along +Y');
  assert.equal(MODEL_ATTACH_POINTS.abyss_drake.vent.joint, 'head');
  assert.equal(MODEL_ATTACH_POINTS.star_colossus.vent.joint, 'body');

  // Unknown and prototype keys degrade safely to default table with vent.
  for (const bad of ['unknown_unit', 'constructor', '__proto__', null]) {
    const def = modelAttachPoints(bad);
    assert.ok(def.vent && def.muzzle && def.chest);
  }
});

test('GAP-312: resolveAttachPoint & VfxController prioritize vent > muzzle > weapon with geometric fallback', () => {
  const unit = { x: 10, y: 20, facing: 0, radius: 0.6, height: 2.8 };
  // vent geometric fallback follows @826902 (radius*1.3 + 0.6 forward).
  const fbVent = attachFallback(unit, 'vent');
  near(fbVent.x, 11.38);
  near(fbVent.y, 2.8 * 0.54);
  near(fbVent.z, 20);

  // Priority array prefers vent, then muzzle, then weapon, then geometric fallback.
  assert.deepEqual(
    resolveAttachPoint({ vent: [1, 2, 3], muzzle: [4, 5, 6] }, unit, ['vent', 'muzzle']),
    { x: 1, y: 2, z: 3, source: 'attach' },
  );
  assert.deepEqual(
    resolveAttachPoint({ vent: [1, NaN, 3], muzzle: [4, 5, 6] }, unit, ['vent', 'muzzle']),
    { x: 4, y: 5, z: 6, source: 'attach' },
  );
  assert.deepEqual(
    resolveAttachPoint({ weapon: [7, 8, 9] }, unit, ATTACH_FX_PRIORITY),
    { x: 7, y: 8, z: 9, source: 'attach' },
  );
  assert.deepEqual(
    resolveAttachPoint({}, unit, ['vent', 'muzzle']),
    { ...fbVent, source: 'fallback' },
  );
  assert.deepEqual(
    resolveAttachPoint({ constructor: [1, 2, 3] }, unit, ['constructor']),
    { ...attachFallback(unit, 'chest'), source: 'fallback' },
  );

  // VfxController cast spawns (Assassin S2 & Marksman Ult) resolve vent/muzzle via attachResolver.
  const vfx = new VfxController();
  vfx.attachResolver = id => id === 42 ? { vent: [3.5, 1.9, -4.2], muzzle: [1, 1, 1] } : null;
  vfx._spawnAssassinS2Cast({ id: 1, unitId: 42, x: 0, y: 0, facing: 0, radius: 0.55 }, 'high', n => n);
  const flashS2 = vfx.particles.find(p => p.kind === 'flash');
  assert.ok(flashS2);
  near(flashS2.x, 3.5); near(flashS2.y, 1.9); near(flashS2.z, -4.2);
  assert.equal(vfx.stats.attachHits, 1);

  vfx.particles.length = 0;
  vfx.attachResolver = id => id === 99 ? { muzzle: [8.2, 2.1, 6.4] } : null;
  vfx._spawnMarksmanUltCast({ id: 2, unitId: 99, x: 0, y: 0, facing: 0, radius: 0.55 }, 'high', n => n);
  const flashUlt = vfx.particles.find(p => p.kind === 'flash');
  assert.ok(flashUlt);
  near(flashUlt.x, 8.2); near(flashUlt.y, 2.1); near(flashUlt.z, 6.4);
  assert.equal(vfx.stats.attachHits, 2);
});

// ---- Contract invariant guard ----

test('r246 contract: Cheng Yaojin movement speed stays 6.3', () => {
  assert.equal(HEROES.find(h => h.id === 'fighter').stats.speed, 6.3);
});
