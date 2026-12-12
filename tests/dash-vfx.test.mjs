import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../dist/sim.js';
import { VfxController, VFX_PALETTES } from '../dist/vfx.js';

function scene(heroId, x = 0, y = 0) {
  const world = new World({ heroId, noBots: true, noSpawns: true, autoBuy: false });
  const player = world.player;
  Object.assign(player, { x, y, skillLevels: [1, 1, 1] });
  const enemies = world.entities.filter(e => e.type === 'hero' && e.team === 'red');
  for (const enemy of enemies) {
    enemy.visibleTo.blue = true;
    enemy._revealedUntil = 1;
  }
  const vfx = new VfxController();
  return {
    world, player, enemies, vfx,
    cast() {
      world._buildGrid();
      assert.ok(world.command({ type: 'cast', slot: heroId === 'fighter' ? 1 : 0, x: x + 10, y }).ok);
      vfx.update(world);
      return world.effects.find(fx => fx.kind === 'cast');
    },
    step() {
      world.step(.05);
      vfx.update(world, .05);
    },
  };
}

function finish({ player, step }) {
  for (let i = 0; i < 10 && player._dash; i++) step();
  assert.equal(player._dash, null);
}

const tankImpacts = vfx => vfx.decals.filter(d => d.kind === 'ring' && d.radius === 2.6);

for (const obstacle of ['hero', 'wall']) {
  test('tank charge emits one impact at the actual stop on a ' + obstacle, () => {
    const arena = obstacle === 'hero' ? scene('tank') : scene('tank', -51, 21);
    const { world, player, enemies: [enemy], vfx, cast, step } = arena;
    if (obstacle === 'hero') Object.assign(enemy, { x: 4, y: 5 });
    const fx = cast();
    const preview = fx.toX;
    assert.equal(vfx.stats.tankS1Impacts, 0);

    step();
    step();
    assert.ok(player._dash);
    assert.equal(vfx.stats.tankS1Impacts, 0);
    if (obstacle === 'hero') enemy.y = 0;

    finish({ player, step });
    const impact = world.effects.find(e => e.vfx === 'tank_s1_impact');
    assert.ok(impact.x < preview);
    assert.deepEqual([impact.x, impact.y], [fx.toX, fx.toY]);
    if (obstacle === 'hero') assert.ok(enemy.stunTimer > 0, 'the same stop resolves knockup');
    assert.deepEqual(tankImpacts(vfx).map(d => [d.x, d.y]), [[impact.x, impact.y]]);
    assert.deepEqual(vfx.decals.filter(d => d.kind === 'cracks').map(d => [d.x, d.y]), [[impact.x, impact.y]]);
    assert.equal(vfx.visualPos(player).active, false);

    vfx.update(world, .05);
    step();
    assert.equal(vfx.stats.tankS1Impacts, 1);
  });
}

for (const heroId of ['fighter', 'assassin']) {
  test(heroId + ' emits one VFX per first hit, including a target entering during the dash', () => {
    const { world, player, enemies: [entering, far], vfx, cast, step } = scene(heroId);
    Object.assign(entering, { x: 3.5, y: 5 });
    const farX = heroId === 'fighter' ? 6 : 7;
    Object.assign(far, { x: farX, y: 0 });
    const fx = cast();
    const seen = new Set();
    const hits = () => {
      if (heroId === 'fighter') {
        for (const d of vfx.decals) if (d.kind === 'ring' && d.radius === 1.15) seen.add(d);
        return Array.from(seen, d => [d.x, d.y]);
      }
      for (const p of vfx.particles) if (p.kind === 'crescent' && p.color === VFX_PALETTES.assassin.hot) seen.add(p);
      return Array.from(seen, p => [p.x, p.z]);
    };

    step();
    assert.equal(entering.hp, entering.maxHp);
    assert.deepEqual(hits(), []);
    entering.y = 0;
    for (let i = 0; i < 10 && !fx.hitPts.length && player._dash; i++) step();
    assert.ok(player._dash, 'first hit occurs before the end of the dash');
    assert.deepEqual(hits(), [[3.5, 0]]);
    vfx.update(world, 0);
    assert.deepEqual(hits(), [[3.5, 0]], 'a second render of the same simulation state emits no duplicate');

    finish({ player, step: () => { step(); hits(); } });
    assert.deepEqual(fx.hitPts.map(p => [p.x, p.y]), [[3.5, 0], [farX, 0]]);
    assert.deepEqual(hits(), [[3.5, 0], [farX, 0]], 'the last hit also emits, even beyond the dash endpoint');
    vfx.update(world, 0);
    assert.deepEqual(hits(), [[3.5, 0], [farX, 0]]);
  });
}

for (const [heroId, range] of [['tank', 7.5], ['fighter', 5.5], ['assassin', 6.5]]) {
  test(heroId + ' retains its full-range dash visuals and endpoint burst', () => {
    const { player, vfx, cast, step } = scene(heroId);
    const fx = cast();
    const midway = vfx.visualPos(player);
    assert.ok(midway.active && midway.x > 0 && midway.x < range);
    assert.ok(vfx.ribbons.filter(r => r.followId === player.id).length >= 2);
    assert.equal(fx.toX, range);
    finish({ player, step });
    assert.ok(Math.abs(fx.toX - range) < 1e-8);
    assert.equal(vfx.visualPos(player).active, false);

    if (heroId === 'tank') {
      assert.deepEqual(tankImpacts(vfx).map(d => [d.x, d.y]), [[fx.toX, fx.toY]]);
    } else {
      const size0 = heroId === 'fighter' ? .9 : .85;
      const flashes = vfx.particles.filter(p => p.kind === 'flash' && p.size0 === size0);
      assert.deepEqual(flashes.map(p => [p.x, p.z]), [[fx.toX, fx.toY]]);
    }
  });
}

test('fighter consumes hits after several simulation frames and arrives before a buffered flash', () => {
  const { world, player, enemies: [enemy], vfx, cast } = scene('fighter');
  Object.assign(enemy, { x: 4, y: 0 });
  const fx = cast();

  vfx.update(world, .3);
  assert.equal(vfx.particles.some(p => p.tag === 'fighter_s2_end_spark'), false);
  assert.ok(world.command({ type: 'flash', x: 0, y: -5 }).ok);
  finish({ player, step: () => world.step(.05) });
  assert.equal(player.y, -5);

  vfx.update(world, 0);
  assert.deepEqual(vfx.decals.filter(d => d.kind === 'ring' && d.radius === 1.15).map(d => [d.x, d.y]), [[4, 0]]);
  const sparks = vfx.particles.filter(p => p.tag === 'fighter_s2_end_spark');
  assert.equal(sparks.length, 5);
  assert.ok(sparks.every(p => p.x === fx.toX && p.z === fx.toY));
});

test('tank death during charge cancels the visual motion without an impact', () => {
  const { world, player, vfx, cast, step } = scene('tank');
  cast();
  step();
  world._kill(player, null);
  vfx.update(world, .4);
  assert.equal(vfx.visualPos(player).active, false);
  assert.equal(vfx.stats.tankS1Impacts, 0);
});
