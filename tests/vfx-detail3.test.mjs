import test from 'node:test';
import assert from 'node:assert/strict';
import { World, MAP } from '../dist/sim.js';
import { EnvFxTracker, rewardFloatSpec, VfxController } from '../dist/vfx.js';

function arena() {
  return new World({ noBots: true, noSpawns: true, autoBuy: false });
}

function rewardScene(reason, dead = false) {
  const world = arena();
  const vfx = new VfxController();
  const player = world.player;
  const ally = world.entities.find(e => e.type === 'hero' && e.team === player.team && e !== player);
  const enemy = world.entities.find(e => e.type === 'hero' && e.team !== player.team);
  vfx.update(world, 0);
  if (reason === 'assist') {
    world._damage(player, enemy, 10, 'true', 'skill');
    if (dead) world._kill(player, null);
  }
  world._kill(enemy, reason === 'kill' ? player : ally);
  vfx.update(world, 0);
  const event = world.events.find(e => e.type === 'gold' && e.isPlayer);
  assert.equal(event.reason, reason);
  return { world, vfx, player, event };
}

test('real kills and assists keep the amount and coin while using distinct text and particle layers', () => {
  const kill = rewardScene('kill');
  const assist = rewardScene('assist');
  const full = rewardFloatSpec(kill.event), shared = rewardFloatSpec(assist.event);
  for (const [scene, spec] of [[kill, full], [assist, shared]]) {
    assert.equal(spec.label, '+' + scene.event.amount);
    assert.equal(spec.icon, 'coin');
    assert.equal(scene.world.effects.filter(e => e.dtype === 'gold').length, 1);
  }
  assert.ok(full.scale > shared.scale && full.life > shared.life);
  assert.notEqual(full.color, shared.color);
  const fullLayer = kill.vfx.particles.filter(p => p.unitAnchor?.id === kill.player.id);
  const sharedLayer = assist.vfx.particles.filter(p => p.unitAnchor?.id === assist.player.id);
  assert.equal(fullLayer.filter(p => p.kind === 'flash').length, 1);
  assert.ok(sharedLayer.length > 0 && sharedLayer.every(p => p.kind === 'glint'));
  assert.ok(fullLayer.filter(p => p.kind === 'glint').length > sharedLayer.length);
  assert.ok(fullLayer.some(p => p.delay > 0));
  const flash = fullLayer.find(p => p.kind === 'flash');
  kill.player.x += 2;
  kill.vfx.update(kill.world, .1);
  assert.equal(flash.x, kill.player.x);
  assert.deepEqual(kill.vfx.particles.filter(p => p.unitAnchor?.id === kill.player.id), fullLayer);
});

test('fresh non-combat gold keeps its existing presentation and stale kills skip combat particles', () => {
  const world = arena(), vfx = new VfxController();
  vfx.update(world, 0);
  world._earnGold(world.player, 60, 'lastHit');
  world._earnGold(world.player, 21, 'share');
  vfx.update(world, 0);
  assert.deepEqual(
    world.events.filter(e => e.type === 'gold').map(rewardFloatSpec),
    [
      { kind: 'gold', label: '+60', scale: 1, life: 1.2, color: '#ffd866', icon: 'coin' },
      { kind: 'gold', label: '+21', scale: .8, life: 1.2, color: '#ffd866', icon: 'coin' },
    ],
  );
  assert.equal(vfx.particles.length, 0);
  world._earnGold(world.player, 200, 'kill');
  world.time = 1;
  vfx.update(world, 0);
  assert.equal(vfx.particles.length, 0);
});

test('a posthumous assist lights the reward position without following a respawn', () => {
  const { world, vfx, event } = rewardScene('assist', true);
  const sparks = vfx.particles.filter(p => p.kind === 'glint' && p.y === 2.65);
  assert.ok(sparks.length > 0);
  assert.ok(sparks.every(p => Math.hypot(p.x - event.x, p.z - event.y) < .4));
  assert.ok(vfx.particles.every(p => p.unitAnchor == null));
  Object.assign(world.player, { alive: true, x: event.x + 10 });
  vfx.update(world, .1);
  assert.ok(sparks.every(p => Math.hypot(p.x - event.x, p.z - event.y) < 1));
});

test('real tower destruction throws debris, dust and embers at the destroyed tower once', () => {
  const world = arena(), vfx = new VfxController();
  const tower = world.entities.find(e => e.type === 'tower' && e.team === 'red');
  vfx.update(world, 0);
  world._kill(tower, world.player);
  vfx.update(world, 0);
  assert.deepEqual(new Set(vfx.particles.map(p => p.kind)), new Set(['flash', 'ember', 'debris', 'dust', 'stone']));
  assert.equal(vfx.stats.towerDestroyed, 1);
  assert.equal(vfx.particles.filter(p => p.kind === 'stone').length, 8);
  for (const p of vfx.particles) {
    const distance = Math.hypot(p.x - tower.x, p.z - tower.y);
    if (p.kind === 'dust') {
      assert.ok(distance >= .6 - 1e-9 && distance <= 2.0 + 1e-9, `tower dust radius ${distance}`);
    } else {
      assert.ok(distance <= tower.radius, `${p.kind} radius ${distance}`);
    }
  }
  assert.ok(vfx.decals.some(d => d.kind === 'cracks' && d.x === tower.x && d.y === tower.y));
  const initial = [...vfx.particles];
  vfx.update(world, .16);
  assert.deepEqual(vfx.particles, initial);
  assert.ok(initial.some(p => p.kind === 'debris' && p.age > 0 && p.gravity > 0));
});

test('core converges and then erupts after the match stops, with a larger team-colored burst', () => {
  const world = arena(), vfx = new VfxController();
  const core = world.entities.find(e => e.type === 'core' && e.team === 'blue');
  const tower = world.entities.find(e => e.type === 'tower' && e.team === 'red');
  world._kill(tower, world.player);
  vfx.update(world, 0);
  const towerCount = vfx.particles.length;
  const towerRadius = vfx.decals.find(d => d.kind === 'ripple').radius;
  world._kill(core, null);
  vfx.update(world, 0);
  assert.equal(world.winner, 'red');
  const coreParticles = vfx.particles.slice(towerCount);
  assert.ok(coreParticles.length > towerCount);
  const streak = coreParticles.find(p => p.kind === 'streak');
  assert.equal(streak.color, '#d5f3ff');
  assert.ok(streak.delay >= .5);
  const orbit = coreParticles.find(p => p.orbit);
  const startRadius = Math.hypot(orbit.x - core.x, orbit.z - core.y);
  vfx.update(world, .25);
  assert.ok(Math.hypot(orbit.x - core.x, orbit.z - core.y) < startRadius);
  assert.equal(streak.age, 0);
  vfx.update(world, .4);
  assert.ok(streak.age > 0);
  assert.ok(vfx.decals.some(d => d.kind === 'ripple' && d.x === core.x && d.radius > towerRadius && d.delay <= 0));
  assert.equal(world.time, 0);
  for (let i = 0; i < 25; i++) vfx.update(world, .1);
  assert.equal(vfx.particles.length, 0);
  assert.equal(vfx.decals.length, 0);
  assert.equal(world.time, 0);

  const next = arena();
  next._kill(next.entities.find(e => e.type === 'core'), null);
  vfx.update(next, 0);
  assert.ok(vfx.particles.some(p => p.delay >= .5));
  vfx.update(arena(), .6);
  assert.equal(vfx.particles.length, 0);
  assert.equal(vfx.decals.length, 0);
});

test('WebGL environment snapshots add distinct grass entry and exit ripples alongside leaves', () => {
  const tracker = new EnvFxTracker(), vfx = new VfxController();
  function frame(x, bushId, extra) {
    const snapshots = [{ id: 9, x, y: 3, radius: .6, bushId, motion: null, alive: true, ...extra }];
    vfx.emitEnvFx(tracker.update(snapshots, .02));
  }
  frame(0, -1);
  assert.equal(vfx.decals.length, 0);
  frame(1, 0);
  frame(5, 1);
  frame(6, -1);
  frame(6, -1);
  frame(5, 1, { vanished: true });
  frame(5, 1);
  assert.deepEqual(vfx.decals.map(d => d.x), [1, 1, 5, 6]);
  const [entry, exit] = vfx.decals;
  assert.ok(entry.radius > exit.radius && entry.life > exit.life);
  assert.notEqual(entry.color, exit.color);
  assert.ok(vfx.decals.every(d => d.kind === 'ripple' && d.y === 3));
  assert.equal(vfx.stats.envLeaves, 18);
});

test('Canvas fallback tracks simulation grass transitions and drops hidden units without false crossings', () => {
  const world = arena(), vfx = new VfxController();
  const player = world.player;
  const enemy = world.entities.find(e => e.type === 'hero' && e.team !== player.team);
  const center = MAP.bushes[0].reduce((p, corner, _, points) => ({
    x: p.x + corner.x / points.length, y: p.y + corner.y / points.length,
  }), { x: 0, y: 0 });
  world._updateVisibility();
  vfx.update(world, 0);
  Object.assign(player, center);
  Object.assign(enemy, { inBush: 0, visibleTo: { [player.team]: false } });
  world._updateVisibility();
  enemy.visibleTo[player.team] = false;
  vfx.update(world, 0);
  assert.equal(vfx.decals.length, 1);
  assert.equal(vfx.decals[0].x, center.x);
  enemy.visibleTo[player.team] = true;
  vfx.update(world, 0);
  assert.equal(vfx.decals.length, 1);
  Object.assign(player, { x: 0, y: 0, inBush: -1 });
  vfx.update(world, 0);
  assert.equal(vfx.decals.length, 2);

  const webgl = new VfxController();
  webgl.update(world, 0);
  webgl.emitEnvFx([]);
  player.inBush = 0;
  webgl.update(world, 0);
  assert.equal(webgl.decals.length, 0);
});

test('mixed structure, reward and grass particles share the 440/320/200 tier caps', () => {
  const world = arena();
  for (const unit of world.entities.filter(e => e.type === 'tower' || e.type === 'core')) {
    world._kill(unit, null);
  }
  world._earnGold(world.player, 220, 'kill');
  world._earnGold(world.player, 80, 'assist');
  const vfx = new VfxController();
  vfx.update(world, 0);
  assert.equal(vfx.particles.length, 440);
  assert.ok(vfx.particles.some(p => p.delay > .5));
  vfx.update(world, .16, 'medium');
  assert.equal(vfx.particles.length, 320);
  vfx.emitEnvFx([{ type: 'bush-leaf', id: 1, x: 0, y: 0, radius: .6, prevBushId: -1, bushId: 0, count: 6 }], 'low');
  assert.equal(vfx.particles.length, 200);
  vfx.update(world, .5, 'low');
  assert.ok(vfx.particles.length <= 200);
  assert.ok(vfx.particles.some(p => p.kind === 'streak' && p.age > 0));
  for (const [quality, cap] of [['medium', 320], ['low', 200]]) {
    const fresh = new VfxController();
    fresh.update(world, 0, quality);
    assert.equal(fresh.particles.length, cap);
  }
});
