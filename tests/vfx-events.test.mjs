import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../dist/sim.js';
import {
  VfxController,
  VFX_EVENT_TYPES,
  VFX_EVENT_PALETTES,
  normalizeVfxEvent,
} from '../dist/vfx.js';

const RENDERER_DECAL_KINDS = new Set([
  'telegraph', 'cracks', 'shieldMark', 'streak', 'moon', 'swirl',
  'ring', 'ripple', 'inkStroke', 'inkBlot', 'scroll', 'coneScorch',
]);
const RENDERER_SHAPE_KINDS = new Set([
  'shieldPlate', 'slashWave', 'groundWave', 'hoop', 's2WellHoop', 'pillar',
  'sonicWave', 'goose', 'dagger', 'stuckDagger', 'inkVortex', 'vertSlash',
  'heavyArrow', 'stuckArrow', 'bowArc', 'skyArrow', 'rainArrow', 'axeArc',
]);
const RENDERER_PARTICLE_KINDS = new Set([
  'dust', 'sand', 'inkSmoke', 'inkDot', 'debris', 'rock', 'stone',
  'bronze', 'ember', 'glint', 'flash', 'crescent', 'streak', 'string',
  'mote', 'plume', 'grass', 'droplet', 'silk',
]);
const HEX6 = /^#[0-9a-f]{6}$/i;

function assertRenderablePrimitives(vfx, label) {
  for (const d of vfx.decals) {
    assert.ok(RENDERER_DECAL_KINDS.has(d.kind), `${label}: supported decal kind ${d.kind}`);
    assert.ok(Number.isFinite(d.x) && Number.isFinite(d.y), `${label}: finite decal pos`);
    if (d.color) assert.match(d.color, HEX6, `${label}: decal color hex6`);
  }
  for (const s of vfx.shapes) {
    assert.ok(RENDERER_SHAPE_KINDS.has(s.kind), `${label}: supported shape kind ${s.kind}`);
    assert.ok(Number.isFinite(s.x) && Number.isFinite(s.z), `${label}: finite shape pos`);
    if (s.color) assert.match(s.color, HEX6, `${label}: shape color hex6`);
  }
  for (const p of vfx.particles) {
    assert.ok(RENDERER_PARTICLE_KINDS.has(p.kind), `${label}: supported particle kind ${p.kind}`);
    assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z), `${label}: finite particle pos`);
    if (p.color) assert.match(p.color, HEX6, `${label}: particle color hex6`);
  }
  for (const rb of vfx.ribbons) {
    assert.ok(Number.isFinite(rb.x0) && Number.isFinite(rb.z0) && Number.isFinite(rb.x1) && Number.isFinite(rb.z1), `${label}: finite ribbon endpoints`);
    if (rb.color) assert.match(rb.color, HEX6, `${label}: ribbon color hex6`);
  }
}

test('VFX_EVENT_TYPES and normalizeVfxEvent cover all 5 categories and reject invalid inputs defensively', () => {
  assert.deepEqual([...VFX_EVENT_TYPES], [
    'monster_slain',
    'buff_gain',
    'epicSlain',
    'tower_destroyed',
    'core_destroyed',
  ]);
  for (const bad of [null, undefined, 42, 'tower', {}, { type: 'unknown', x: 1, y: 2 }, { type: 'monster_slain' }, { type: 'monster_slain', x: NaN, y: 5 }, { type: 'buff_gain' }, { type: 'epicSlain' }, { type: 'tower_destroyed' }, { type: 'core_destroyed' }]) {
    assert.equal(normalizeVfxEvent(bad, { entities: [] }), null);
  }
  // Defensive controller update on missing/malformed events must never throw or spawn
  const vfx = new VfxController();
  const stubWorld = { entities: [], effects: [], events: [null, {}, { id: 1, type: 'monster_slain' }, { id: 2, type: 'core_destroyed', x: Infinity, y: 0 }] };
  vfx.update(stubWorld, 1 / 60);
  assert.equal(vfx.decals.length + vfx.shapes.length + vfx.particles.length + vfx.ribbons.length, 0);
  assert.equal(vfx.stats.monsterSlain + vfx.stats.buffGains + vfx.stats.epicSlain + vfx.stats.towerDestroyed + vfx.stats.coreDestroyed, 0);
});

test('GAP-394/395 monster_slain: consumes structured stub events with variant palettes, tether and scaling', () => {
  const killer = { id: 101, type: 'hero', team: 'blue', alive: true, x: 14, y: 8 };
  const world = {
    time: 40,
    entities: [killer],
    effects: [],
    events: [
      { id: 1, type: 'monster_slain', variant: 'frost_golem', x: 10, y: 8, radius: 1.3, killerId: killer.id, unitId: 501 },
    ],
  };
  const vfx = new VfxController();
  vfx.update(world, 0, 'high', 'blue');

  assert.equal(vfx.stats.monsterSlain, 1);
  assert.equal(vfx.stats.magicCirclesSpawned, 0);
  const ring = vfx.decals.find(d => d.tag === 'monster_slain_ring');
  const swirl = vfx.decals.find(d => d.tag === 'monster_slain_swirl');
  const pillar = vfx.shapes.find(s => s.tag === 'monster_slain_pillar');
  const tether = vfx.ribbons.find(r => r.tag === 'monster_slain_tether');
  const motes = vfx.particles.filter(p => p.tag === 'monster_slain_mote');
  const dust = vfx.particles.filter(p => p.tag === 'monster_slain_dust');

  assert.ok(ring && swirl && pillar && tether, 'ring, swirl, pillar and killer tether emitted');
  assert.equal(ring.color, VFX_EVENT_PALETTES.monster.frost_golem.glow);
  assert.equal(ring.x, 10);
  assert.equal(ring.y, 8);
  assert.equal(tether.followId, killer.id);
  assert.ok(motes.length >= 8 && dust.length >= 4);
  assertRenderablePrimitives(vfx, 'monster_slain:frost_golem');

  // Re-updating same frame does not duplicate
  vfx.update(world, 0, 'high', 'blue');
  assert.equal(vfx.stats.monsterSlain, 1);

  // Second smaller variant (glimwing) without id uses object dedupe and smaller radius
  const vfxSmall = new VfxController();
  const smallWorld = {
    time: 45,
    entities: [],
    effects: [],
    events: [{ type: 'monster_slain', variant: 'glimwing', x: -12, y: 6 }],
  };
  vfxSmall.update(smallWorld, 0, 'high', 'blue');
  vfxSmall.update(smallWorld, 0, 'high', 'blue');
  assert.equal(vfxSmall.stats.monsterSlain, 1);
  const smallRing = vfxSmall.decals.find(d => d.tag === 'monster_slain_ring');
  assert.equal(smallRing.color, VFX_EVENT_PALETTES.monster.glimwing.glow);
  assert.ok(smallRing.radius < ring.radius, 'smaller monster yields proportionally smaller ring');
  assertRenderablePrimitives(vfxSmall, 'monster_slain:glimwing');
});

test('GAP-396/397 buff_gain: consumes structured stubs and legacy sim buff events, follows hero, and deduplicates', () => {
  // 1. Structured stub event with moving hero tracking
  const hero = { id: 7, type: 'hero', team: 'blue', alive: true, x: 5, y: -4, name: '樊哙' };
  const stubWorld = {
    time: 60,
    entities: [hero],
    effects: [],
    events: [
      { id: 1, type: 'buff_gain', buffType: 'red', unitId: hero.id, team: 'blue', duration: 70 },
      // Companion legacy buff event in same tick must be deduplicated
      { id: 2, type: 'buff', text: '樊哙 获得红色增益', team: 'blue' },
    ],
  };
  const vfx = new VfxController();
  vfx.update(stubWorld, 0, 'high', 'blue');
  assert.equal(vfx.stats.buffGains, 1, 'structured buff_gain + legacy buff deduplicated to 1');

  const ring = vfx.decals.find(d => d.tag === 'buff_gain_ring');
  const swirl = vfx.decals.find(d => d.tag === 'buff_gain_swirl');
  const pillar = vfx.shapes.find(s => s.tag === 'buff_gain_pillar');
  const hoops = vfx.shapes.filter(s => s.tag === 'buff_gain_hoop');
  const motes = vfx.particles.filter(p => p.tag === 'buff_gain_mote');
  assert.ok(ring && swirl && pillar && hoops.length === 2 && motes.length >= 10);
  assert.equal(ring.color, VFX_EVENT_PALETTES.buff.red.glow);
  assert.equal(ring.followId, hero.id);
  assert.equal(pillar.followId, hero.id);
  assert.ok(motes.every(m => m.orbit && m.centerId === hero.id));
  assertRenderablePrimitives(vfx, 'buff_gain:red');

  // Move hero and step: following decals/pillar/orbit motes track new position
  hero.x = 9.5;
  hero.y = -1.5;
  vfx.update(stubWorld, .08, 'high', 'blue');
  assert.equal(ring.x, 9.5);
  assert.equal(ring.y, -1.5);
  assert.equal(pillar.x, 9.5);
  assert.equal(pillar.z, -1.5);
  assert.ok(motes.every(m => m.cx === 9.5 && m.cz === -1.5));

  // 2. Real World integration: killing frost_golem emits legacy type:'buff' (no x/y/unitId), defensively resolved
  const world = new World({ heroId: 'tank', noBots: true, noSpawns: true, autoBuy: false, seed: 1211 });
  const p = world.player;
  p.x = -20; p.y = 12;
  const golem = { id: 9001, type: 'monster', team: 'neutral', variant: 'frost_golem', name: '霜晶巨鹿 · 蓝', x: -18, y: 12, radius: 1.3, alive: true, hp: 100, maxHp: 4200, _damagers: new Map() };
  world.entities.push(golem);
  const vfxSim = new VfxController();
  vfxSim.update(world, 0, 'high', 'blue');
  world._kill(golem, p);
  vfxSim.update(world, .016, 'high', 'blue');

  assert.equal(vfxSim.stats.buffGains, 1, 'real sim frost_golem kill triggers blue buff_gain VFX');
  const blueRing = vfxSim.decals.find(d => d.tag === 'buff_gain_ring');
  assert.ok(blueRing);
  assert.equal(blueRing.color, VFX_EVENT_PALETTES.buff.blue.glow);
  assert.equal(blueRing.followId, p.id);
  assertRenderablePrimitives(vfxSim, 'buff_gain:sim_blue');
});

test('GAP-398/399 epicSlain: consumes structured epicSlain & real sim announce(epic_slain) with 2-stage VFX and dedupe', () => {
  // 1. Real World kill of star_colossus (emits type:'monster' + announce key:'epic_slain' without x/y)
  const world = new World({ heroId: 'fighter', noBots: true, noSpawns: true, autoBuy: false, seed: 1212 });
  const p = world.player;
  p.x = -14; p.y = -14;
  const colossus = { id: 9010, type: 'monster', team: 'neutral', variant: 'star_colossus', name: '星陨巨灵', x: -16, y: -16, radius: 2.4, alive: true, hp: 100, maxHp: 16000, _damagers: new Map() };
  world.entities.push(colossus);
  const vfx = new VfxController();
  vfx.update(world, 0, 'high', 'blue');
  world._kill(colossus, p);
  // Also append a future structured epicSlain event in the same frame to verify deduplication
  world.events.push({ id: world._eventId++, type: 'epicSlain', variant: 'star_colossus', x: colossus.x, y: colossus.y, team: 'blue', killerId: p.id, unitId: colossus.id });
  vfx.update(world, 0, 'high', 'blue');

  assert.equal(vfx.stats.epicSlain, 1, 'announce(epic_slain) + structured epicSlain deduplicated to 1');
  const cracks = vfx.decals.find(d => d.tag === 'epic_slain_cracks');
  const ring = vfx.decals.find(d => d.tag === 'epic_slain_ring');
  const pillar = vfx.shapes.find(s => s.tag === 'epic_slain_pillar');
  const blessings = vfx.decals.filter(d => d.tag === 'epic_slain_blessing');
  const tether = vfx.ribbons.find(r => r.tag === 'epic_slain_tether');
  assert.ok(cracks && ring && pillar && tether);
  assert.equal(cracks.x, colossus.x);
  assert.equal(cracks.y, colossus.y);
  assert.equal(ring.color, VFX_EVENT_PALETTES.epic.star_colossus.glow);
  assert.equal(pillar.height, 14.0);
  assert.ok(blessings.length >= 1, 'alive teammates receive blessing ring');
  assert.equal(vfx.decals.some(d => d.tag === 'epic_slain_aftershock'), false, 'stage 2 waits until 0.22s');
  assertRenderablePrimitives(vfx, 'epicSlain:stage1');

  // Advance to 0.25s -> stage 2 aftershock ripple + elevated hoop + embers
  vfx.update(world, .25, 'high', 'blue');
  assert.ok(vfx.decals.some(d => d.tag === 'epic_slain_aftershock'));
  assert.ok(vfx.particles.some(p => p.tag === 'epic_slain_ember'));
  assertRenderablePrimitives(vfx, 'epicSlain:stage2');

  // 2. Structured stub for abyss_drake uses distinct drake palette
  const vfxDrake = new VfxController();
  vfxDrake.update({ entities: [], effects: [], events: [{ id: 1, type: 'epicSlain', variant: 'abyss_drake', x: 16, y: 16, team: 'red' }] }, 0);
  assert.equal(vfxDrake.stats.epicSlain, 1);
  assert.equal(vfxDrake.decals.find(d => d.tag === 'epic_slain_ring').color, VFX_EVENT_PALETTES.epic.abyss_drake.glow);
  assertRenderablePrimitives(vfxDrake, 'epicSlain:drake');
});

test('GAP-400/401 tower_destroyed: consumes real sim tower events & structured stubs with 2-stage collapse and dedupe', () => {
  const world = new World({ heroId: 'marksman', noBots: true, noSpawns: true, autoBuy: false, seed: 1213 });
  const enemyTower = world.entities.find(e => e.type === 'tower' && e.team === 'red' && e.lane === 'mid' && e.tier === 1);
  assert.ok(enemyTower);

  const vfx = new VfxController();
  vfx.update(world, 0, 'high', 'blue');
  world._kill(enemyTower, world.player);
  // Real sim emitted BOTH type:'tower' and announce(key:'tower_destroyed'); add structured stub too
  world.events.push({ id: world._eventId++, type: 'tower_destroyed', x: enemyTower.x, y: enemyTower.y, unitId: enemyTower.id, targetTeam: 'red', team: 'blue', lane: 'mid', tier: 1 });
  vfx.update(world, 0, 'high', 'blue');

  assert.equal(vfx.stats.towerDestroyed, 1, 'tower + announce(tower_destroyed) + structured tower_destroyed deduplicated to 1');
  const cracks = vfx.decals.find(d => d.tag === 'tower_destroyed_cracks');
  const ring = vfx.decals.find(d => d.tag === 'tower_destroyed_ring');
  const pillar = vfx.shapes.find(s => s.tag === 'tower_destroyed_pillar');
  const debris = vfx.particles.filter(p => p.tag === 'tower_destroyed_debris');
  const dust = vfx.particles.filter(p => p.tag === 'tower_destroyed_dust');

  assert.ok(cracks && ring && pillar);
  assert.equal(cracks.x, enemyTower.x);
  assert.equal(cracks.y, enemyTower.y);
  assert.equal(ring.color, VFX_EVENT_PALETTES.tower.red.glow);
  assert.ok(debris.length >= 12 && debris.every(p => p.gravity > 0));
  assert.ok(dust.length >= 8);
  assert.equal(vfx.decals.some(d => d.tag === 'tower_destroyed_aftershock'), false);
  assertRenderablePrimitives(vfx, 'tower_destroyed:stage1');

  // Advance to 0.30s -> stage 2 secondary ripple & settling rubble
  vfx.update(world, .30, 'high', 'blue');
  assert.ok(vfx.decals.some(d => d.tag === 'tower_destroyed_aftershock'));
  assert.ok(vfx.particles.some(p => p.tag === 'tower_destroyed_rubble'));
  assertRenderablePrimitives(vfx, 'tower_destroyed:stage2');

  // Blue tower structured stub uses blue palette
  const vfxBlue = new VfxController();
  vfxBlue.update({ entities: [], effects: [], events: [{ id: 1, type: 'tower_destroyed', x: -24, y: 24, targetTeam: 'blue', lane: 'bot', tier: 2 }] }, 0);
  assert.equal(vfxBlue.stats.towerDestroyed, 1);
  assert.equal(vfxBlue.decals.find(d => d.tag === 'tower_destroyed_ring').color, VFX_EVENT_PALETTES.tower.blue.glow);
  assertRenderablePrimitives(vfxBlue, 'tower_destroyed:blue');
});

test('GAP-402/403 core_destroyed: consumes real sim victory & structured core_destroyed with 3-stage finale and dedupe', () => {
  const world = new World({ heroId: 'mage', noBots: true, noSpawns: true, autoBuy: false, seed: 1214 });
  const redCore = world.entities.find(e => e.type === 'core' && e.team === 'red');
  assert.ok(redCore);

  const vfx = new VfxController();
  vfx.update(world, 0, 'high', 'blue');
  world._kill(redCore, world.player);
  // Real sim emitted victory + announce(victory); also push structured core_destroyed to test dedupe
  world.events.push({ id: world._eventId++, type: 'core_destroyed', x: redCore.x, y: redCore.y, unitId: redCore.id, targetTeam: 'red', winner: 'blue' });
  vfx.update(world, 0, 'high', 'blue');

  assert.equal(vfx.stats.coreDestroyed, 1, 'victory + announce + core_destroyed deduplicated to 1');
  const cracks = vfx.decals.find(d => d.tag === 'core_destroyed_cracks');
  const ring = vfx.decals.find(d => d.tag === 'core_destroyed_ring');
  const pillar = vfx.shapes.find(s => s.tag === 'core_destroyed_pillar');
  const hoops = vfx.shapes.filter(s => s.tag === 'core_destroyed_hoop');
  const shards = vfx.particles.filter(p => p.tag === 'core_destroyed_shard');
  assert.ok(cracks && ring && pillar && hoops.length === 2 && shards.length >= 14);
  assert.equal(cracks.x, redCore.x);
  assert.equal(cracks.y, redCore.y);
  assert.equal(ring.color, VFX_EVENT_PALETTES.core.red.glow);
  assert.equal(pillar.height, 18.0);
  assert.ok(hoops.some(h => h.vertical === true) && hoops.some(h => !h.vertical));
  assertRenderablePrimitives(vfx, 'core_destroyed:stage1');

  // Stage 2 at 0.30s
  vfx.update(world, .32, 'high', 'blue');
  assert.ok(vfx.decals.some(d => d.tag === 'core_destroyed_wave'));
  assert.ok(vfx.particles.some(p => p.tag === 'core_destroyed_dust'));
  assert.equal(vfx.decals.some(d => d.tag === 'core_destroyed_finale'), false);
  assertRenderablePrimitives(vfx, 'core_destroyed:stage2');

  // Stage 3 at 0.65s
  vfx.update(world, .35, 'high', 'blue');
  assert.ok(vfx.decals.some(d => d.tag === 'core_destroyed_finale'));
  assert.ok(vfx.particles.some(p => p.tag === 'core_destroyed_fallout'));
  assertRenderablePrimitives(vfx, 'core_destroyed:stage3');

  // Blue core structured stub uses blue palette
  const vfxBlue = new VfxController();
  vfxBlue.update({ entities: [], effects: [], events: [{ id: 1, type: 'core_destroyed', x: -46, y: 46, targetTeam: 'blue', winner: 'red' }] }, 0);
  assert.equal(vfxBlue.stats.coreDestroyed, 1);
  assert.equal(vfxBlue.decals.find(d => d.tag === 'core_destroyed_ring').color, VFX_EVENT_PALETTES.core.blue.glow);
  assertRenderablePrimitives(vfxBlue, 'core_destroyed:blue');
});

test('event VFX respects low quality scaling, cleans up completely on expiry, and resets cleanly across worlds', () => {
  const highVfx = new VfxController();
  const lowVfx = new VfxController();
  const makeStub = () => ({
    entities: [],
    effects: [],
    events: [{ id: 1, type: 'core_destroyed', x: 46, y: -46, targetTeam: 'red', winner: 'blue' }],
  });
  highVfx.update(makeStub(), 0, 'high', 'blue');
  lowVfx.update(makeStub(), 0, 'low', 'blue');
  assert.ok(lowVfx.particles.length < highVfx.particles.length, 'low quality emits fewer particles');
  assert.ok(lowVfx.decals.length >= 2 && lowVfx.shapes.length >= 3, 'low quality retains core decals and shapes');

  // Advance 4 seconds: all timed decals, shapes, particles, ribbons and delayed jobs must expire cleanly
  for (let i = 0; i < 40; i++) highVfx.update(highVfx.world, .1, 'high', 'blue');
  assert.equal(highVfx.decals.length, 0);
  assert.equal(highVfx.shapes.length, 0);
  assert.equal(highVfx.particles.length, 0);
  assert.equal(highVfx.ribbons.length, 0);
  assert.equal(highVfx.delayed.length, 0);

  // World replacement resets event cursors & allows fresh id=1 events to fire
  const nextWorld = {
    entities: [],
    effects: [],
    events: [{ id: 1, type: 'monster_slain', variant: 'mossback', x: 3, y: 4 }],
  };
  highVfx.update(nextWorld, 0, 'high', 'blue');
  assert.equal(highVfx.stats.monsterSlain, 1);
  assert.ok(highVfx.decals.some(d => d.tag === 'monster_slain_ring'));
});

test('direct triggerEvent, key aliases, ember_golem sim red buff, and abyss_drake camp coordinate fallback', () => {
  const vfx = new VfxController();
  assert.equal(vfx.triggerEvent(null), false);
  assert.equal(vfx.triggerEvent({ type: 'unknown', x: 1, y: 2 }), false);
  assert.equal(vfx.triggerEvent({ type: 'announce', key: 'monster_slain', variant: 'ember_golem', x: 12, y: -12 }), true);
  assert.equal(vfx.stats.monsterSlain, 1);
  assert.equal(vfx.decals.find(d => d.tag === 'monster_slain_ring').color, VFX_EVENT_PALETTES.monster.ember_golem.glow);

  // Real World: ember_golem red buff + abyss_drake camp fallback when entity is already pruned
  const world = new World({ heroId: 'assassin', noBots: true, noSpawns: true, autoBuy: false, seed: 1215 });
  const p = world.player;
  p.x = 12; p.y = 14;
  const ember = { id: 9020, type: 'monster', team: 'neutral', variant: 'ember_golem', name: '炽焰巨熊 · 红', x: 13, y: 14, radius: 1.3, alive: true, hp: 50, maxHp: 4200, _damagers: new Map() };
  world.entities.push(ember);
  const vfxSim = new VfxController();
  vfxSim.update(world, 0, 'high', 'blue');
  world._kill(ember, p);
  vfxSim.update(world, 0, 'high', 'blue');
  assert.equal(vfxSim.stats.buffGains, 1);
  assert.equal(vfxSim.decals.find(d => d.tag === 'buff_gain_ring').color, VFX_EVENT_PALETTES.buff.red.glow);

  // Camp coordinate fallback for announce(key:'epic_slain') when dead monster is no longer in entities
  const drakeCamp = world.camps.find(c => c.variant === 'abyss_drake');
  assert.ok(drakeCamp, 'world exposes abyss_drake camp');
  const norm = normalizeVfxEvent({ type: 'announce', key: 'epic_slain', variant: 'abyss_drake', team: 'blue' }, world);
  assert.ok(norm);
  assert.equal(norm.kind, 'epicSlain');
  assert.equal(norm.x, drakeCamp.x);
  assert.equal(norm.y, drakeCamp.y);
  assert.equal(vfxSim.triggerEvent({ type: 'announce', key: 'epic_slain', variant: 'abyss_drake', team: 'blue' }, world), true);
  assert.equal(vfxSim.stats.epicSlain, 1);
  assertRenderablePrimitives(vfxSim, 'direct_and_camp_fallback');
});

