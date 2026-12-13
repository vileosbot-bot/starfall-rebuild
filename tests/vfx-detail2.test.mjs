import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../dist/sim.js';
import { VfxController } from '../dist/vfx.js';

function arena(heroId = 'fighter') {
  const world = new World({ heroId, noBots: true, noSpawns: true, autoBuy: false });
  const player = world.player;
  const enemy = world.entities.find(e => e.type === 'hero' && e.team === 'red');
  for (const unit of world.entities) {
    if (unit !== player && unit !== enemy) unit.alive = false;
  }
  Object.assign(player, { x: 0, y: 0, level: 4, xpToNext: 340, skillLevels: [1, 1, 1] });
  Object.assign(enemy, { x: 6, y: 0, visibleTo: { blue: true }, hp: enemy.maxHp });
  world._buildGrid();
  return { world, player, enemy, vfx: new VfxController() };
}

function frames(world, count, render = () => {}) {
  for (let i = 0; i < count; i++) {
    world.step(.05);
    render();
  }
}

const telegraphs = vfx => vfx.decals.filter(d => d.kind === 'telegraph');
const columns = vfx => vfx.shapes.filter(s => s.kind === 'pillar');

test('tank: warning and leap precede the real landing, which dispatches once', () => {
  const { world, vfx } = arena('tank');
  assert.ok(world.command({ type: 'cast', slot: 2, x: 6, y: 0 }).ok);
  vfx.update(world, 0, 'high', 'red');
  const [warning] = telegraphs(vfx);
  assert.equal(warning.hostile, true);
  assert.equal(warning.radius, 4.5);
  assert.equal(vfx.stats.tankUltLands, 0);
  vfx.update(world, .8, 'high', 'red');
  assert.equal(warning.age, 0, 'the warning timer follows simulation time');
  assert.equal(vfx.stats.tankUltLands, 0);
  frames(world, 14);
  const landing = world.effects.find(fx => fx.kind === 'ring' && fx.zone === 'tank');
  assert.ok(landing);
  vfx.update(world, 0, 'high', 'red');
  assert.equal(telegraphs(vfx).length, 0);
  const shockRings = vfx.decals.filter(d => d.kind === 'ring' && d.x === landing.x && d.y === landing.y);
  assert.ok(shockRings.length >= 3);
  vfx.update(world, 0, 'high', 'red');
  assert.equal(vfx.stats.tankUltLands, 1);
});

test('tank: a leap cancelled by death clears its warning and has no landing burst', () => {
  const { world, player, vfx } = arena('tank');
  assert.ok(world.command({ type: 'cast', slot: 2, x: 6, y: 0 }).ok);
  vfx.update(world, .02);
  assert.equal(telegraphs(vfx).length, 1);
  world._kill(player, null);
  vfx.update(world, 0);
  assert.equal(telegraphs(vfx).length, 0);
  assert.equal(vfx.visualPos(player).active, false);
  frames(world, 14);
  vfx.update(world, 0);
  assert.equal(vfx.stats.tankUltLands, 0);
});

test('assassin: the warning follows the mark, and strike and blink use their different resolved endpoints', () => {
  const { world, enemy, player, vfx } = arena('assassin');
  assert.ok(world.command({ type: 'cast', slot: 2, targetId: enemy.id, x: enemy.x, y: enemy.y }).ok);
  vfx.update(world, 0);
  const [warning] = telegraphs(vfx);
  assert.equal(warning.followId, enemy.id);
  assert.equal(warning.hostile, false);
  enemy.y = 2;
  vfx.update(world, .5);
  assert.equal(warning.y, 2);
  assert.equal(vfx.stats.assassinUltStrikes, 0);
  frames(world, 8);
  const strike = world.effects.find(fx => fx.vfx === 'assassin_ult_strike');
  const blink = world.effects.find(fx => fx.vfx === 'assassin_ult_blink');
  assert.ok(strike && blink);
  vfx.update(world, 0);
  assert.equal(telegraphs(vfx).length, 0);
  assert.equal(vfx.visualPos(player).active, false);
  const slash = vfx.shapes.find(s => s.kind === 'vertSlash');
  assert.deepEqual([slash.x, slash.z], [strike.x, strike.y]);
  const [arrival] = columns(vfx);
  assert.deepEqual([arrival.x, arrival.z], [blink.toX, blink.toY]);
  assert.notDeepEqual([slash.x, slash.z], [arrival.x, arrival.z]);
  vfx.update(world, 0);
  assert.equal(vfx.stats.assassinUltStrikes, 1);
});

test('assassin: a dead mark removes the warning without a false impact', () => {
  const { world, enemy, vfx } = arena('assassin');
  assert.ok(world.command({ type: 'cast', slot: 2, x: enemy.x, y: enemy.y }).ok);
  vfx.update(world, 0);
  assert.equal(telegraphs(vfx).length, 1);
  world._kill(enemy, null);
  vfx.update(world, 0);
  assert.equal(telegraphs(vfx).length, 0);
  frames(world, 8);
  vfx.update(world, 0);
  assert.equal(vfx.stats.assassinUltStrikes, 0);
  assert.equal(columns(vfx).length, 0);
});

for (const [hero, zone, fallingKind, waves, points, impactRadius] of [
  ['mage', 'mage', 'goose', 'mageUltWaves', 'lastGeeseLandings', 1.75],
  ['marksman', 'arrows', 'rainArrow', 'marksmanUltWaves', 'lastArrowLandings', .95],
]) {
  test(`${hero}: the zone warns before the first wave, then highlights separate touchdown points`, () => {
    const { world, vfx } = arena(hero);
    assert.ok(world.command({ type: 'cast', slot: 2, x: 6, y: 0 }).ok);
    const ring = world.effects.find(fx => fx.kind === 'ring' && fx.zone === zone);
    frames(world, 2);
    vfx.update(world, 0);
    const [warning] = telegraphs(vfx);
    assert.deepEqual([warning.x, warning.y, warning.radius], [ring.x, ring.y, ring.radius]);
    assert.ok(Math.abs(warning.age - .1) < 1e-8);
    assert.equal(vfx.stats[waves], 0);
    const impacts = () => vfx.decals.filter(d => d.kind === 'ring' && d.radius === impactRadius);
    assert.equal(impacts().length, 0);
    frames(world, Math.ceil((ring.delay - .1) / .05));
    vfx.update(world, 0);
    assert.equal(vfx.stats[waves], 1);
    assert.equal(telegraphs(vfx).length, 0);
    assert.ok(vfx.shapes.some(s => s.kind === fallingKind && (hero !== 'mage' || s.diving)));
    assert.equal(impacts().length, 0);
    for (let i = 0; i < 7; i++) vfx.update(world, .04);
    assert.ok(impacts().length >= 2);
    for (const d of impacts()) {
      assert.ok(vfx.stats[points].some(p => p.x === d.x && p.y === d.y));
      assert.ok(Math.hypot(d.x - ring.x, d.y - ring.y) <= ring.radius);
    }
    assert.equal(vfx.stats[waves], 1);
    assert.equal(telegraphs(vfx).length, 0);
  });
}

test('fighter: a brief following warning precedes the first spin tick', () => {
  const { world, vfx } = arena();
  assert.ok(world.command({ type: 'cast', slot: 2 }).ok);
  vfx.update(world, 0);
  assert.ok(vfx.decals.some(d => d.kind === 'ring' && d.radius === 4.2 && d.radius0 < 1));
  assert.equal(vfx.stats.fighterUltTicks, 0);
  assert.equal(telegraphs(vfx)[0].followId, world.player.id);
  frames(world, 2);
  vfx.update(world, 0);
  assert.equal(vfx.stats.fighterUltTicks, 1);
  assert.equal(telegraphs(vfx).length, 0);
});

test('recall: channel follows progress and movement, cancels cleanly and lights the real destination once', () => {
  const { world, player, vfx } = arena();
  assert.ok(world.command({ type: 'recall' }).ok);
  vfx.update(world, 0);
  const [channel] = columns(vfx);
  const width = channel.radius0;
  frames(world, 20);
  player.x = 2;
  vfx.update(world, .05);
  assert.deepEqual(columns(vfx), [channel]);
  assert.equal(channel.x, 2);
  assert.ok(channel.height > 4.8 && channel.radius0 < width);
  world._cancelRecall(player);
  vfx.update(world, 0);
  assert.equal(columns(vfx).length, 0);
  assert.ok(world.command({ type: 'recall' }).ok);
  vfx.update(world, 0);
  assert.notEqual(columns(vfx)[0], channel);
  frames(world, 100);
  vfx.update(world, 0);
  const [arrival] = columns(vfx);
  assert.equal(columns(vfx).length, 1);
  assert.equal(arrival.followId, undefined);
  assert.deepEqual([arrival.x, arrival.z], [player.x, player.y]);
  vfx.update(world, .06);
  assert.deepEqual(columns(vfx), [arrival]);
  vfx.update(world, .6);
  assert.equal(columns(vfx).length, 0);
});

test('recall: visible bot channels are removed on fog, death or a new world', () => {
  const { world, enemy, vfx } = arena();
  assert.ok(world._recall(enemy, 2, '#89cfff').ok);
  vfx.update(world, 0);
  assert.equal(columns(vfx).length, 1);
  enemy.visibleTo.blue = false;
  vfx.update(world, 0);
  assert.equal(columns(vfx).length, 0);
  enemy.visibleTo.blue = true;
  vfx.update(world, 0);
  assert.equal(columns(vfx).length, 1);
  world._kill(enemy, null);
  vfx.update(world, 0);
  assert.equal(columns(vfx).length, 0);
  assert.ok(world.command({ type: 'recall' }).ok);
  vfx.update(world, 0);
  vfx.update(arena().world, 0);
  assert.equal(columns(vfx).length, 0);
});

test('recall: a bot arrival produces the destination column without a player notice', () => {
  const { world, enemy, vfx } = arena();
  assert.ok(world._recall(enemy, 2, '#89cfff').ok);
  frames(world, 100);
  assert.ok(!world.events.some(ev => ev.type === 'recall'));
  const arrival = world.effects.find(fx => fx.kind === 'heal' && fx.color === '#b6e8ff');
  assert.ok(arrival);
  vfx.update(world, 0);
  assert.deepEqual(columns(vfx).map(s => [s.x, s.z]), [[arrival.x, arrival.y]]);
});

test('flash: two fixed columns use the actual beam endpoints, without upgrading unrelated beams or heals', () => {
  const { world, player, vfx } = arena();
  world._effect('beam', player, { toX: 3, toY: 1, life: .25, radius: .5 });
  world._effect('heal', player, { color: '#b1dfff', radius: 2.5, life: .8 });
  vfx.update(world, 0);
  assert.equal(columns(vfx).length, 0);
  assert.ok(world.command({ type: 'flash', x: 3, y: 0 }).ok);
  const blink = world.effects.find(fx => fx.kind === 'beam' && fx.radius === .7);
  vfx.update(world, 0);
  assert.deepEqual(columns(vfx).map(s => [s.x, s.z]), [[blink.x, blink.y], [blink.toX, blink.toY]]);
  player.x += 1;
  vfx.update(world, .05);
  assert.equal(columns(vfx)[1].x, blink.toX);
});

test('level: golden hoops follow visible units and coalesce same-frame upgrades without replay', () => {
  const { world, player, enemy, vfx } = arena();
  enemy.visibleTo.blue = false;
  world._gainXp(enemy, enemy.xpToNext);
  world._gainXp(player, player.xpToNext + 1000);
  assert.ok(world.events.filter(e => e.type === 'level' && e.unitId === player.id).length > 1);
  vfx.update(world, 0);
  const hoops = vfx.shapes.filter(s => s.kind === 'hoop');
  assert.equal(hoops.length, 2);
  assert.equal(columns(vfx).length, 1);
  assert.ok(hoops.every(s => s.followId === player.id && s.rise > 0));
  const initialHeight = hoops[0].y;
  player.x = 3;
  enemy.visibleTo.blue = true;
  vfx.update(world, .2);
  assert.equal(vfx.shapes.filter(s => s.kind === 'hoop').length, 2);
  assert.equal(hoops[0].x, 3);
  assert.ok(hoops[0].y > initialHeight);
  vfx.update(world, 1);
  assert.equal(vfx.shapes.length, 0);
  world.time += 2;
  vfx.update(arena().world, 0);
  vfx.update(world, 0);
  assert.equal(vfx.shapes.length, 0, 'old entries do not replay after attachment');
});

test('quality caps apply during delayed ult emissions, mixed bursts and environment writes', () => {
  const vfx = new VfxController();
  const world = { effects: Array.from({ length: 80 }, (_, id) => ({ id: id + 1, kind: 'heal', x: id, y: 0 })) };
  for (const [quality, cap] of [['high', 440], ['medium', 320], ['low', 200]]) {
    vfx.update({ ...world }, 0, quality);
    assert.equal(vfx.particles.length, cap);
  }
  const { world: arenaWorld } = arena('marksman');
  assert.ok(arenaWorld.command({ type: 'cast', slot: 2, x: 6, y: 0 }).ok);
  frames(arenaWorld, 12);
  for (const fx of world.effects) arenaWorld._effect(fx.kind, fx);
  vfx.update(arenaWorld, 0, 'high');
  assert.ok(vfx.delayed.length > 0);
  const addParticle = vfx._addParticle.bind(vfx);
  let delayedWrites = 0;
  vfx._addParticle = (particle, tier) => {
    addParticle(particle, tier);
    assert.ok(vfx.particles.length <= 200);
    if (tier === 'high') delayedWrites++;
  };
  vfx.update(arenaWorld, .18, 'low');
  assert.ok(delayedWrites > 0);
  vfx.emitEnvFx([{ id: 1, type: 'wade-droplet', count: 4, x: 0, y: 0, radius: 1 }], 'low');
  assert.ok(vfx.particles.length <= 200);
});
