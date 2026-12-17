import test from 'node:test';
import assert from 'node:assert/strict';
import * as vfx from '../dist/vfx.js';

const envelope = (decal, options = {}) => Object.freeze({
  decal: Object.freeze({ age: .2, life: 1, ...decal }),
  visible: true, ...options,
});
const deco = envelope({ kind: 'ring' });
const impact = envelope({ kind: 'ring' }, { heroImpact: true });
const ally = envelope({ kind: 'telegraph', hostile: false, radius: 4.5 });
const hostile = envelope({ kind: 'telegraph', hostile: true, radius: 4.5 });
const pool = (...a) => Object.freeze(a);
const full = (cue, ...others) => pool(...Array(160 - others.length).fill(cue), ...others);

test('P7 classifies visible warning/impact/decor and rejects expired, delayed or ineligible warnings', () => {
  assert.deepEqual([deco, impact, ally, hostile].map(x => vfx.classifyDecalCue(x)), [0, 1, 2, 3]);
  assert.deepEqual([undefined, null, { decal: hostile.decal }, { ...hostile, visible: 1 },
    { ...hostile, visible: false }, envelope({ ...hostile.decal, delay: .1 }),
    envelope({ ...hostile.decal, age: 1 }), envelope({ ...hostile.decal, vis: 0 }),
    envelope({ ...hostile.decal, alive: false }),
  ].map(x => vfx.classifyDecalCue(x)), Array(9).fill(-1));
  assert.equal(vfx.classifyDecalCue(envelope({ ...hostile.decal, mode: 'releasing' })), 0);
});

test('P7 measured 160-cap FIFO failure contrast: pure priority plan picks the lowest tier, then oldest', () => {
  assert.equal(vfx.VFX_DECAL_CAPACITY, 160);
  const mixed = pool(hostile, impact, deco, deco, ...Array(156).fill(ally));
  assert.deepEqual(vfx.planVisibleDecalAdmission(mixed, ally), { admit: true, evictIndex: 2 });
  assert.deepEqual(vfx.planVisibleDecalAdmission(full(ally, impact), hostile), { admit: true, evictIndex: 159 });
  assert.deepEqual(vfx.planVisibleDecalAdmission(full(hostile, ally), hostile), { admit: true, evictIndex: 159 });
  assert.deepEqual(vfx.planVisibleDecalAdmission(full(impact, deco), deco), { admit: true, evictIndex: 159 });
  assert.deepEqual(vfx.planVisibleDecalAdmission(full(ally, hostile), impact), { admit: false, evictIndex: -1 });
  assert.deepEqual(vfx.planVisibleDecalAdmission(full(hostile), hostile), { admit: false, evictIndex: -1 });
  assert.deepEqual(vfx.planVisibleDecalAdmission(full(deco), { ...hostile, visible: false }), { admit: false, evictIndex: -1 });
  assert.deepEqual(vfx.planVisibleDecalAdmission(pool(), envelope({ kind: 'ring', mode: 'hold', vis: 0 })), { admit: false, evictIndex: -1 });
  assert.deepEqual(vfx.planVisibleDecalAdmission(pool(), envelope({ ...hostile.decal, delay: .1 })), { admit: false, evictIndex: -1 });
  assert.deepEqual(vfx.planVisibleDecalAdmission(pool(), impact), { admit: true, evictIndex: -1 });
  assert.deepEqual(vfx.planVisibleDecalAdmission(pool(...full(deco), deco), hostile), { admit: false, evictIndex: -1 });
  assert.equal(mixed.length, 160);
  assert.strictEqual(mixed[0], hostile);
});

test('P7 telegraph shape proposal is distinguishable without opening new visibility or changing its source', () => {
  const before = JSON.stringify([ally, hostile]);
  const enemyCue = vfx.telegraphReadabilityPlan(hostile), allyCue = vfx.telegraphReadabilityPlan(ally);
  assert.equal(enemyCue.outline, 'dashed');
  assert.equal(allyCue.outline, 'continuous');
  assert.equal(enemyCue.dashCount, 8);
  assert.equal(enemyCue.dashDuty, .5);
  assert.equal(enemyCue.dashCount * enemyCue.maxQuadsPerDash, enemyCue.outlineQuads);
  assert.equal(enemyCue.outlineQuads + enemyCue.fillSegments, 16);
  assert.equal(allyCue.outlineQuads + allyCue.fillSegments, 25);
  for (const cue of [allyCue, enemyCue]) {
    assert.ok(cue.outlineQuads + cue.fillSegments <= 25);
    assert.equal(cue.outlineQuads * 2 + cue.fillSegments, cue.maxNondegenerateTriangles);
    assert.ok(cue.maxNondegenerateTriangles <= 26);
    assert.equal(cue.edgeRadiusScale, 1.11);
    assert.equal(cue.fillMinRatio, .08);
  }
  assert.equal(enemyCue.edgeAlpha, .92);
  assert.equal(allyCue.edgeAlpha, .78);
  assert.ok(Object.isFrozen(enemyCue) && Object.isFrozen(allyCue));
  assert.equal(vfx.telegraphReadabilityPlan({ decal: hostile.decal }), null);
  assert.equal(vfx.telegraphReadabilityPlan({ ...hostile, visible: false }), null);
  assert.equal(vfx.telegraphReadabilityPlan(envelope({ ...hostile.decal, age: 1 })), null);
  assert.equal(vfx.telegraphReadabilityPlan(deco), null);
  assert.equal(JSON.stringify([ally, hostile]), before);
});

test('P7 hit proposals choose one existing main layer and consume fewer secondary accents than each legacy tier', () => {
  const cue = (effect, visible = true) => vfx.hitReadabilityPlan({ effect: Object.freeze({ kind: 'hit', life: .2, ...effect }), visible });
  const hits = [
    [cue({ critical: true }), 'crit', 'particle', 'streak', .14, 12, 8],
    [cue({ dtype: 'magic' }), 'magic', 'decal', 'ring', .24, 6, 4],
    [cue({ dtype: 'magic', isHeroTarget: false }), 'magic', 'decal', 'ring', .24, 3, 2],
    [cue({}), 'physical', 'particle', 'crescent', .14, 7, 5],
    [cue({ isHeroTarget: false }), 'physical', 'particle', 'flash', .12, 4, 3],
  ];
  for (const [spec, tier, layer, kind, life, oldN, newN] of hits) {
    assert.ok(Object.isFrozen(spec));
    assert.deepEqual([spec.tier, spec.primaryLayer, spec.primaryKind, spec.life, spec.secondaryBudget], [tier, layer, kind, life, newN]);
    assert.ok(spec.secondaryBudget < oldN);
    const controller = new vfx.VfxController();
    const original = { id: 100, x: 0, y: 0, life: .2, hitType: tier, isHeroTarget: oldN !== 3 && oldN !== 4 };
    controller._spawnHit(original, { entities: [] }, 'high', n => n);
    const layerPool = layer === 'decal' ? controller.decals : controller.particles;
    const primary = layerPool.find(p => p.kind === kind);
    const authored = layer === 'decal' ? ['radius0', 'radius'] : ['size0', 'size1'];
    assert.deepEqual([primary.life, ...authored.map(k => primary[k])], [spec.life, ...authored.map(k => spec[k])]);
    assert.equal(controller.particles.filter(p => p.kind === (tier === 'magic' ? 'mote' : 'debris')).length, oldN);
  }
  assert.equal(cue({ hitType: 'physical', critical: true, dtype: 'magic' }).tier, 'physical');
  assert.equal(cue({ hitType: 'unrecognized', critical: true, dtype: 'magic' }).tier, 'physical');
  assert.equal(cue({ kind: 'ring' }), null);
  assert.equal(cue({ life: 0 }), null);
  assert.equal(cue({}, false), null);
  assert.equal(vfx.hitReadabilityPlan({ effect: { kind: 'hit', life: .2 } }), null);
});

test('P7/P8 integration guard: production keeps the enemy warning and rotates decoration within cap', () => {
  const controller = new vfx.VfxController();
  const first = controller._addDecal(hostile.decal);
  const decoration = Array.from({ length: 160 }, () => controller._addDecal(deco.decal));
  assert.equal(controller.decals.length, 160);
  assert.equal(controller.decals.includes(first), true);
  assert.equal(controller.decals.includes(decoration[0]), false);
  controller.decals.forEach((decal, i) => assert.equal(decal, i === 0 ? first : decoration[i]));
});
