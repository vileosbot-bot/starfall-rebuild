import test from 'node:test';
import assert from 'node:assert/strict';
import { GameAudio } from '../dist/audio.js';
import { MAP, World } from '../dist/sim.js';

const KEYS = new Set(['player_hurt', 'player_hurt_heavy', 'fx_heal']);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

function arena(heroId = 'mage') {
  const world = new World({ heroId, noBots: true, noSpawns: true, autoBuy: false });
  const player = world.player;
  Object.assign(player, { x: 0, y: 0, maxHp: 10000, hp: 10000, hpRegen: 0, _buyTimer: Infinity });
  const enemy = world.entities.find(e => e.type === 'hero' && e.team !== player.team);
  return { world, player, enemy };
}

function audioFixture() {
  const audio = new GameAudio(), tones = [], noises = [], attempts = [];
  audio.ctx = { state: 'running', currentTime: 1 };
  audio.jitterRandom = () => .5;
  audio._tone = (...args) => tones.push(args);
  audio._noise = (...args) => noises.push(args);
  const play = audio.play.bind(audio);
  audio.play = (...args) => {
    const played = play(...args);
    if (KEYS.has(args[0])) attempts.push({ key: args[0], v: args[5], gain: args[6], played });
    return played;
  };
  const heard = () => attempts.filter(e => e.played).map(e => e.key);
  return { audio, tones, noises, attempts, heard };
}

function advance(world, audio, steps) {
  for (let i = 0; i < steps; i++) {
    world.step(.05);
    audio.ctx.currentTime += .05;
    audio.tickBattleSounds(world);
  }
}

test('GAP-544: exact light/heavy thresholds, gain and light timbre intensity from settled HP', () => {
  const examples = [
    [79.9, null], [80, 'player_hurt'], [300, 'player_hurt'], [999.9, 'player_hurt'],
    [1000, 'player_hurt_heavy'], [2500, 'player_hurt_heavy']
  ];
  for (const [damage, key] of examples) {
    const { world, player, enemy } = arena();
    const { audio, attempts, heard } = audioFixture();
    assert.equal(world._damage(enemy, player, damage, 'true'), damage);
    audio.tickBattleSounds(world);
    assert.deepEqual(heard(), key ? [key] : [], `amount ${damage}`);
    if (!key) continue;
    const p = damage / player.maxHp;
    const light = key === 'player_hurt';
    near(attempts[0].gain, Math.min(1, light ? .55 + p * 4 : .7 + p * 1.5));
    assert.equal(attempts[0].v, light ? Math.min(1, p * 10) : null);
  }
});

test('GAP-544: full absorption stays silent, partial shields, mitigation and overkill each use actual loss', () => {
  for (const [hp, shield, armor, raw, dtype, actual, keys] of [
    [10000, 1800, 0, 1800, 'true', 0, []],
    [10000, 1750, 0, 1800, 'true', 50, []],
    [10000, 1700, 0, 1800, 'true', 100, ['player_hurt']],
    [10000, 0, 600, 1800, 'physical', 900, ['player_hurt']],
    [90, 0, 0, 1800, 'true', 90, ['player_hurt']]
  ]) {
    const { world, player, enemy } = arena();
    const { audio, heard } = audioFixture();
    Object.assign(player, { hp, armor });
    if (shield) world._addShield(player, 'fixture', shield, 1);
    assert.equal(world._damage(enemy, player, raw, dtype), actual);
    audio.tickBattleSounds(world);
    assert.deepEqual(heard(), keys);
  }
});

test('GAP-544: same-tick hits use the strongest loss, never sum, drain or replay', () => {
  for (const [packets, key, gain] of [
    [[600, 600], 'player_hurt', .79], [[150, 1100, 800], 'player_hurt_heavy', .865]
  ]) {
    const { world, player, enemy } = arena();
    const { audio, heard, attempts } = audioFixture();
    for (const amount of packets) world._damage(enemy, player, amount, 'true');
    const ally = world.entities.find(e => e.type === 'hero' && e.team === player.team && e !== player);
    world._damage(enemy, ally, 3500, 'true');
    const prior = [world.events.slice(), world.hitShakes.slice()];
    const mailbox = world.playerHealthEvents?.slice();
    audio.tickBattleSounds(world);
    audio.ctx.currentTime += .5;
    audio.tickBattleSounds(world);
    assert.deepEqual(heard(), [key]);
    near(attempts[0].gain, gain);
    assert.deepEqual(world.playerHealthEvents, mailbox);
    assert.deepEqual([world.events, world.hitShakes], prior);
  }
});

test('GAP-544: hurt cues share a real-clock cooldown, and throttled cues are never deferred', () => {
  const { world, player, enemy } = arena();
  const { audio, heard } = audioFixture();
  const take = (sim, now, amount) => {
    world.time = sim;
    audio.ctx.currentTime = now;
    world._damage(enemy, player, amount, 'true');
    audio.tickBattleSounds(world);
  };
  take(0, 1, 210);
  take(.03, 1.03, 1100);
  assert.deepEqual(heard(), ['player_hurt']);
  audio.ctx.currentTime = 1.2;
  audio.tickBattleSounds(world);
  assert.deepEqual(heard(), ['player_hurt']);
  take(.20, 1.2, 1200);
  take(.24, 1.24, 220);
  assert.deepEqual(heard(), ['player_hurt', 'player_hurt_heavy']);
});

test('GAP-546: lifesteal at exactly 4% cues, lower/overheal/healing the enemy do not', () => {
  for (const [hp, raw, keys] of [
    [6000, 1999, []], [6000, 2000, ['fx_heal']], [9700, 2100, []], [10000, 2100, []]
  ]) {
    const { world, player, enemy } = arena();
    const { audio, attempts, heard } = audioFixture();
    player.hp = hp;
    player.lifesteal = .2;
    world._damage(player, enemy, raw, 'true');
    near(player.hp, Math.min(10000, hp + raw * .2));
    audio.tickBattleSounds(world);
    assert.deepEqual(heard(), keys);
    if (keys.length) assert.equal(attempts[0].gain, .8);
  }
  const { world, player, enemy } = arena();
  const { audio, heard } = audioFixture();
  const ally = world.entities.find(e => e.type === 'hero' && e.team === player.team && e !== player);
  enemy.hp = 1200;
  enemy.lifesteal = .5;
  world._damage(enemy, ally, 400, 'true');
  assert.equal(enemy.hp, 1400);
  audio.tickBattleSounds(world);
  assert.deepEqual(heard(), []);
});

test('GAP-546: empowered fighter basic and assassin takedown preserve effective burst heal cues', () => {
  for (const role of ['fighter', 'assassin']) {
    const { world, player, enemy } = arena(role);
    const { audio, heard } = audioFixture();
    player.hp = 5000;
    // Keep the focused kill away from the fixture's altered max-HP stat refresh.
    player.xpToNext = 9999;
    if (role === 'fighter') {
      player._empoweredUntil = 1;
      world._applyBasic(player, enemy, 150, 'true', false);
    } else {
      world._damage(player, enemy, enemy.hp + 1, 'true');
    }
    assert.equal(player.hp, role === 'fighter' ? 5500 : 5800);
    audio.tickBattleSounds(world);
    assert.deepEqual(heard(), ['fx_heal'], role);
  }
});

test('GAP-546: one Restore audibly settles on cumulative effective 4%, not the cast or continuous ticks', () => {
  const { world, player } = arena();
  const { audio, heard } = audioFixture();
  player.hp = 5000;
  assert.ok(world.command({ type: 'heal' }).ok);
  audio.tickBattleSounds(world);
  assert.equal(player.hp, 5000);
  assert.deepEqual(heard(), []);
  advance(world, audio, 10);
  assert.equal(player.hp, 5300);
  assert.deepEqual(heard(), []);
  advance(world, audio, 10);
  assert.equal(player.hp, 5600);
  assert.deepEqual(heard(), ['fx_heal']);
  advance(world, audio, 80);
  assert.equal(player.hp, 8000);
  assert.deepEqual(heard(), ['fx_heal']);
});

test('GAP-546: canceled Restore, capped small Restore and fountain/base regen never accumulate unrelated healing', () => {
  for (const mode of ['cancelled', 'capped', 'fountain', 'regen']) {
    const { world, player, enemy } = arena();
    const { audio, heard } = audioFixture();
    player.hp = mode === 'capped' ? 9750 : 5000;
    if (mode === 'fountain') {
      Object.assign(player, MAP.fountains[player.team]);
    } else if (mode === 'regen') {
      player.hpRegen = 400;
    } else {
      assert.ok(world.command({ type: 'heal' }).ok);
    }
    advance(world, audio, 10);
    if (mode === 'cancelled') {
      world._damage(enemy, player, 1, 'true');
      assert.equal(player._restore, null);
    }
    advance(world, audio, 20);
    assert.equal(player.hp, { cancelled: 5299, capped: 10000, fountain: 6800, regen: 5600 }[mode]);
    assert.deepEqual(heard(), [], mode);
  }
});

test('GAP-546: saves carry only per-cast Restore progress, not sounds already triggered', () => {
  const { world, player } = arena();
  player.hp = 5000;
  assert.ok(world.command({ type: 'heal' }).ok);
  const active = audioFixture();
  advance(world, active.audio, 10);
  const restored = World.deserialize(JSON.parse(JSON.stringify(world.serialize())));
  const pending = audioFixture();
  advance(restored, pending.audio, 10);
  assert.deepEqual(pending.heard(), ['fx_heal'], 'the first tick counts after loading');
  const afterSound = JSON.parse(JSON.stringify(restored.serialize()));
  const continued = World.deserialize(afterSound);
  assert.deepEqual(continued.serialize(), afterSound);
  const resumed = audioFixture();
  resumed.audio.tickBattleSounds(continued);
  advance(continued, resumed.audio, 80);
  assert.deepEqual(resumed.heard(), [], 'past and remaining ticks of a cued cast are silent');
});

test('GAP-544/546: the health queue stays bounded and a reload plays no stale hit or respawn heal', () => {
  const { world, player, enemy } = arena();
  for (let i = 0; i < 100; i++) {
    player.hp = player.maxHp;
    world.time = i / 30;
    world._damage(enemy, player, 700, 'true');
  }
  assert.ok(world.playerHealthEvents?.length <= 16);
  const continued = World.deserialize(JSON.parse(JSON.stringify(world.serialize())));
  const { audio, heard } = audioFixture();
  audio.tickBattleSounds(continued);
  assert.deepEqual(heard(), []);
  continued.player.alive = false;
  continued.player.hp = 0;
  continued.player.respawnTimer = 0;
  advance(continued, audio, 1);
  assert.equal(continued.player.hp, continued.player.maxHp);
  assert.deepEqual(heard(), []);
});

test('GAP-544/546: synthesis is distinct, intensity affects light hurt, and heal is not impact-burst limited', () => {
  const light = audioFixture(), dimmer = audioFixture(), heavy = audioFixture(), heal = audioFixture();
  assert.equal(light.audio.play('player_hurt', 'blue', null, null, undefined, .9), true);
  assert.equal(dimmer.audio.play('player_hurt', 'blue', null, null, undefined, .1), true);
  assert.equal(heavy.audio.play('player_hurt_heavy'), true);
  assert.ok(heavy.tones[0][0] < light.tones[0][0]);
  assert.ok(heavy.tones[0][3] > light.tones[0][3]);
  assert.ok(light.tones[0][0] < dimmer.tones[0][0]);
  for (let i = 0; i < 3; i++) assert.ok(heal.audio._combatBurstGain('impact', heal.audio.ctx.currentTime) > 0);
  assert.equal(heal.audio.play('fx_heal', 'blue', null, null, undefined, null, .8), true);
  assert.equal(heal.audio.play('fx_heal'), false, 'dedicated cooldown still applies');
  assert.deepEqual(heal.tones.map(p => p[0]), [523.25, 659.25, 783.99]);
  near(heal.tones[0][3], .13 * .8);
  assert.ok([light, heavy, heal].every(fixture => fixture.tones.every(args => args[6] === 'sfx')));
});
