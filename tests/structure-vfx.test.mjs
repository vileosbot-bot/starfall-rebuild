import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../dist/sim.js';
import { VfxController } from '../dist/vfx.js';

for (const quality of ['high', 'low']) {
  test(`structure deaths dispatch distinct bursts once at ${quality} quality`, () => {
    const world = new World();
    const vfx = new VfxController();
    const targets = world.entities.filter(e => e.team === 'red' &&
      (e.type === 'core' || (e.type === 'tower' && e.lane === 'mid')));
    targets.sort((a, b) => (a.tier ?? 4) - (b.tier ?? 4));
    assert.equal(targets.length, 4);
    for (const target of targets) {
      const core = target.type === 'core';
      world._damage(world.player, target, 1e7, 'true');
      const deaths = world.effects.filter(f => f.kind === 'death' && f.unitId === target.id);
      assert.equal(deaths.length, 1);
      const [fx] = deaths;
      assert.equal(fx.vfx, core ? 'core_destroyed' : 'tower_destroyed');
      assert.deepEqual([fx.x, fx.y, fx.team], [target.x, target.y, target.team]);
      vfx.update(world, 0, quality);
      vfx.update(world, .016, quality);
      const atTarget = d => d.x === target.x && d.y === target.y && d.color === fx.color;
      assert.deepEqual(vfx.decals.filter(atTarget).map(d => d.kind), ['ring', core ? 'ripple' : 'cracks']);
      assert.equal(vfx.shapes.filter(s => s.kind === 'pillar' && s.x === target.x && s.z === target.y).length, core ? 1 : 0);
      assert.ok(vfx.particles.some(p => p.color === fx.color && p.kind === (core ? 'mote' : 'debris')));
      for (let frame = 0; frame < 90; frame++) vfx.update(world, 1 / 60, quality);
      assert.equal(vfx.decals.length, 0);
      assert.equal(vfx.shapes.length, 0);
      assert.equal(vfx.particles.length, 0);
    }
  });
}
