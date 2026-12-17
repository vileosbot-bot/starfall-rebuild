import test from 'node:test';
import assert from 'node:assert/strict';
import { VfxController, hitReadabilityPlan } from '../dist/vfx.js';
import { World } from '../dist/sim.js';

function render(effect, quality = 'high') {
  const fx = new VfxController();
  fx.update({ effects: [Object.freeze(effect)], entities: [] }, 0, quality);
  const secondary = p => p.kind === 'debris' || p.kind === 'mote';
  return {
    sparks: fx.particles.filter(secondary),
    main: fx.particles.filter(p => !secondary(p)),
    decals: fx.decals
  };
}

const base = { id: 17, kind: 'hit', life: .2, x: 1, y: 2, sourceId: 5, targetId: 8, dirAngle: 0 };
for (const [hitType, isHeroTarget, oldN, newN] of [
  ['crit', true, 12, 8], ['magic', true, 6, 4], ['magic', false, 3, 2],
  ['physical', true, 7, 5], ['physical', false, 4, 3]
]) {
  test(`X2: ${hitType} hero=${isHeroTarget} caps only secondary particles`, () => {
    const effect = { ...base, hitType, isHeroTarget };
    const plan = hitReadabilityPlan({ effect, visible: true });
    assert.equal(plan.secondaryBudget, newN);
    const legacy = render({ ...effect, sourceId: undefined });
    assert.equal(legacy.sparks.length, oldN);
    const current = render(effect);
    assert.equal(current.sparks.length, newN);
    assert.deepEqual(current.sparks, legacy.sparks.slice(0, newN));
    assert.deepEqual(current.main, legacy.main);
    assert.deepEqual(current.decals, legacy.decals);
    assert.equal(render(effect, 'low').sparks.length, Math.round(newN * .55));
  });
}

test('X2: absent provenance, unknown classification and color hints retain legacy budgets', () => {
  for (const sourceId of [null, undefined, NaN, 0]) {
    assert.equal(render({ ...base, sourceId, hitType: 'crit', isHeroTarget: true }).sparks.length, 12);
  }
  assert.equal(render({ ...base, hitType: 'magic' }).sparks.length, 6);
  assert.equal(render({ ...base, dtype: 'magic', isHeroTarget: false }).sparks.length, 3);
  assert.equal(render({ ...base, hitType: null, dtype: 'magic', isHeroTarget: false }).sparks.length, 3);
  assert.equal(render({ ...base, hitType: null, critical: true, isHeroTarget: true }).sparks.length, 12);
  assert.equal(render({ ...base, critical: true, isHeroTarget: true }).sparks.length, 12);
  assert.equal(render({ ...base, color: '#8cc4ff', hitType: 'other', isHeroTarget: true }).sparks.length, 7);
});

test('X2: real sim damage preserves captured direction for every surviving spark', () => {
  for (const [tier, count] of [['physical', 5], ['magic', 4], ['crit', 8]]) {
    const w = new World({ heroId: 'fighter', noBots: true, noSpawns: true, autoBuy: false });
    const target = w.entities.find(e => e.type === 'hero' && e.team !== w.player.team);
    Object.assign(w.player, { x: 0, y: 0 });
    Object.assign(target, { x: -3, y: 4 });
    w._damage(w.player, target, 100, tier === 'magic' ? tier : 'physical', 'attack', false, tier === 'crit');
    const fx = w.effects.find(e => e.kind === 'hit');
    const { sparks } = render(fx);
    assert.equal(sparks.length, count);
    for (const p of sparks) assert.ok(-3 * p.vx + 4 * p.vz > 0);
  }
});
