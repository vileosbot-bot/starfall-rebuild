import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../dist/sim.js';
import { VfxController } from '../dist/vfx.js';

const makeWorld = (heroId = 'fighter') => new World({ heroId, noBots: true, noSpawns: true, autoBuy: false });
const forward = (p, angle) => p.vx * Math.cos(angle) + p.vz * Math.sin(angle);

test('physical, magic and critical sparks use the direction captured by the sim', () => {
  for (const [tier, sparkKind] of [['physical', 'debris'], ['magic', 'mote'], ['crit', 'debris']]) {
    const world = makeWorld();
    const source = world.player;
    const target = world.entities.find(e => e.type === 'hero' && e.team === 'red');
    Object.assign(source, { x: 0, y: 0 });
    Object.assign(target, { x: -3, y: 4 });
    world._damage(source, target, 100, tier === 'magic' ? 'magic' : 'physical', 'attack', false, tier === 'crit');
    const hit = world.effects.find(fx => fx.kind === 'hit');
    assert.equal(hit.hitType, tier);
    source.x = -10;
    const vfx = new VfxController();
    vfx.update(world, 0);
    const sparks = vfx.particles.filter(p => p.kind === sparkKind);
    assert.ok(sparks.length >= 6);
    for (const p of sparks) assert.ok(forward(p, Math.atan2(4, -3)) > 0, tier);
  }
});

test('legacy hits recover source direction and source-less hits spread radially', () => {
  const vfx = new VfxController();
  const source = { id: 1, x: 8, y: 0 };
  const hit = { id: 10, kind: 'hit', x: 2, y: 0, sourceId: source.id };
  vfx.update({ entities: [source], effects: [hit] }, 0);
  assert.ok(vfx.particles.filter(p => p.kind === 'debris').every(p => p.vx < 0));
  vfx.update({ effects: [{ ...hit, sourceId: null, dirAngle: 0 }] }, 0);
  const sparks = vfx.particles.filter(p => p.kind === 'debris');
  assert.ok(sparks.some(p => p.vx < 0) && sparks.some(p => p.vx > 0));
});

test('real summoner heal emits a single pulsing ring and staggered rising crosses', () => {
  const world = makeWorld();
  const unit = world.player;
  unit.hp /= 2;
  assert.ok(world.command({ type: 'heal' }).ok);
  const vfx = new VfxController();
  vfx.update(world, 0);
  const [ring] = vfx.decals;
  assert.equal(ring.kind, 'ripple');
  assert.deepEqual([ring.x, ring.y], [unit.x, unit.y]);
  assert.equal(vfx.particles.length, 7);
  assert.ok(vfx.particles.every(p => p.kind === 'glint' && p.vy > 0));
  assert.ok(vfx.particles.some(p => p.delay > 0));
  const radius = ring.radius;
  const delayed = vfx.particles[3];
  const delay = delayed.delay;
  const initialHeight = delayed.y;
  vfx.update(world, .25);
  assert.equal(delayed.delay, 0);
  assert.ok(Math.abs(delayed.age - (.25 - delay)) < 1e-9);
  assert.ok(Math.abs(delayed.y - initialHeight - delayed.age * delayed.vy) < 1e-9);
  assert.ok(ring.radius > radius && ring.vis > .9);
  vfx.update(world, .25);
  assert.ok(ring.vis < .65);
  assert.equal(vfx.decals.length, 1);
  vfx.update(world, .6);
  assert.equal(vfx.decals.length, 0);
  assert.equal(vfx.particles.length, 0);
});

test('anchored healing follows movement and clears both active and delayed particles on fog or death', () => {
  const unit = { id: 2, alive: true, team: 'red', x: 1, y: 3 };
  const heal = { id: 8, kind: 'heal', x: 1, y: 3, followId: unit.id, life: .8 };
  const world = { entities: [unit], effects: [heal] };
  const vfx = new VfxController();
  vfx.update(world, .016);
  const dx = vfx.particles[0].x - unit.x;
  unit.x = 9;
  vfx.update(world, .1);
  assert.equal(vfx.decals[0].x, 9);
  assert.equal(vfx.particles[0].x, unit.x + dx);
  assert.ok(vfx.particles.some(p => p.delay > 0));
  unit.visibleTo = { blue: false };
  vfx.update(world, 0);
  assert.equal(vfx.decals.length, 0);
  assert.equal(vfx.particles.length, 0);
  unit.visibleTo.blue = true;
  world.effects.push({ ...heal, id: 9 });
  vfx.update(world, 0);
  assert.equal(vfx.particles.length, 7);
  unit.alive = false;
  vfx.update(world, 0);
  assert.equal(vfx.decals.length, 0);
  assert.equal(vfx.particles.length, 0);
});

test('shield pulse follows the unit, speeds up near expiry and releases on break or world reset', () => {
  const world = makeWorld('tank');
  const unit = world.player;
  const vfx = new VfxController();
  world._addShield(unit, 'test', 600, 3);
  vfx.update(world, .12);
  const ring = vfx.shieldAuras.get(unit.id);
  assert.equal(ring.kind, 'ripple');
  // Both renderers derive the ripple fade from age / life.
  assert.ok(1 - ring.age / Math.max(.001, ring.life) > 0);
  assert.equal(vfx.orbitShields.size, 1);
  const radius = ring.radius;
  unit.x += 2;
  vfx.update(world, .12);
  assert.equal(ring.x, unit.x);
  assert.notEqual(ring.radius, radius);
  const phase = ring.pulsePhase;
  unit.shieldTimer = .5;
  vfx.update(world, .1);
  assert.ok(Math.abs(ring.pulsePhase - phase - 2.2) < 1e-9);
  assert.equal(vfx.shieldAuras.size, 1);
  unit.shield = 0;
  vfx.update(world, .01);
  assert.equal(vfx.shieldAuras.size, 0);
  assert.ok(!vfx.decals.includes(ring));
  assert.equal(vfx.stats.tankShieldBreaks, 1);
  world._addShield(unit, 'test', 600, 3);
  vfx.update(world, .01);
  vfx.update({ entities: [] }, 0);
  assert.equal(vfx.shieldAuras.size, 0);
  assert.equal(vfx.decals.length, 0);
});

test('control icons follow live visible statuses and stop on expiry, fog, death and reset', () => {
  const unit = { id: 2, alive: true, type: 'hero', team: 'red', x: 1, y: 3, stunTimer: 1, slowTimer: 1 };
  const world = { entities: [unit] };
  const vfx = new VfxController();
  vfx.update(world, .016);
  assert.deepEqual(vfx.particles.map(p => p.kind), ['glint', 'streak']);
  assert.ok(vfx.particles[0].y > 2 && vfx.particles[1].y < 1 && vfx.particles[1].vy < 0);
  unit.x = 5;
  unit.stunTimer = 0;
  vfx.update(world, .05);
  assert.equal(vfx.particles.length, 1);
  assert.ok(Math.abs(vfx.particles[0].x - 5) < 1);
  unit.visibleTo = { blue: false };
  vfx.update(world, .3);
  assert.equal(vfx.particles.length, 0);
  unit.visibleTo.blue = true;
  vfx.update(world, .3);
  assert.equal(vfx.particles.length, 1);
  unit.alive = false;
  vfx.update(world, 0);
  assert.equal(vfx.particles.length, 0);
  unit.alive = true;
  vfx.update(world, 0);
  vfx.update({ entities: [] }, 0);
  assert.equal(vfx.particles.length, 0);
});

test('hero and minion deaths disperse once while neutral and structure deaths keep their own layer', () => {
  const world = makeWorld();
  const hero = world.player;
  world._kill(hero, null);
  const tower = world.entities.find(e => e.type === 'tower' && e.team === hero.team);
  const minion = { id: 999, type: 'minion', team: hero.team, x: 1, y: 2, alive: false, radius: .5 };
  world.entities.push(minion);
  world._effect('death', minion);
  tower.alive = false;
  world._effect('death', tower);
  world._effect('death', { x: 6, y: 5, team: 'neutral' });
  const vfx = new VfxController();
  vfx.update(world, 0);
  assert.equal(vfx.particles.length, 14 + 7);
  assert.ok(vfx.particles.every(p => p.vy > 0));
  assert.ok(vfx.particles.some(p => p.kind === 'dust' && p.size1 > p.size0));
  assert.ok(vfx.particles.some(p => p.kind === 'glint' && p.size1 < p.size0));
  const first = vfx.particles[0];
  const { x, y, z } = first;
  vfx.update(world, .1);
  assert.equal(vfx.particles.length, 21);
  assert.ok(first.y > y && Math.hypot(first.x - x, first.z - z) > 0);
  for (let i = 0; i < 12; i++) vfx.update(world, .1);
  assert.equal(vfx.particles.length, 0);
});

test('concurrent bursts and control icons share the hard quality limits, including a downgrade', () => {
  const entities = Array.from({ length: 120 }, (_, id) => ({ id, alive: true, x: id, y: 0, stunTimer: 1, slowTimer: 1 }));
  const effects = Array.from({ length: 100 }, (_, i) => ({ id: i + 1, kind: 'heal', x: i, y: 0, life: .8 }));
  for (const [quality, cap] of [['high', 440], ['medium', 320], ['low', 200]]) {
    const world = { entities, effects };
    const vfx = new VfxController();
    vfx.update(world, .016, quality);
    assert.equal(vfx.particles.length, cap);
    const expected = Math.min(cap, 200);
    vfx.update(world, 0, 'low');
    assert.equal(vfx.particles.length, expected);
  }
});
