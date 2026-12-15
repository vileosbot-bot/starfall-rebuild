import test from 'node:test';
import assert from 'node:assert/strict';
import { HEROES, World } from '../dist/sim.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);
function scene(heroId = 'mage') {
  const w = new World({ heroId, noBots: true, noSpawns: true, autoBuy: false, seed: 7 });
  const h = w.player, e = w.entities.find(u => u.type === 'hero' && u.team === 'red' && u.heroId === 'fighter');
  w.time = 20;
  Object.assign(h, { x: 0, y: 0, level: 15, critChance: 0, lifesteal: 0, skillLevels: [1, 1, 1], attackTimer: 0 });
  Object.assign(e, { x: h.range > 3 ? 6 : 2, y: 0, hp: 10000, maxHp: 10000, armor: 0, mr: 0, shield: 0 });
  e.visibleTo.blue = h.visibleTo.red = true;
  w._buildGrid();
  return { w, h, e };
}
const basics = (w, h) => w._pending.filter(j => j.kind === 'basic' && j.sourceId === h.id);
function start(w, h, e) {
  assert.equal(w._basicAttack(h, e), true);
  assert.ok(h._basicWindup);
  return h._basicWindup.at;
}
function launch(w, h, e) {
  w.time = start(w, h, e);
  assert.equal(w._advanceBasicWindup(h), true);
  assert.equal(h._basicWindup, null);
  const job = basics(w, h).at(-1), fx = w.effects.findLast(f => f.kind === 'projectile');
  assert.ok(job && fx);
  assert.equal(job.at, w.time + fx.maxLife, 'preserve audio launch pairing');
  return job;
}
function impact(w, job) {
  w.time = job.at;
  w._buildGrid();
  w._processPending();
  assert.ok(!w._pending.includes(job));
}

test('GAP-522: mage projectile uses hit-time AD, crit rate, crit multiplier, penetration and on-hit passive', () => {
  const { w, h, e } = scene();
  let rolls = 0;
  w.random = () => { rolls++; return .5; };
  Object.assign(h, { ad: 120, critChance: .1, critDamage: 2 });
  const hp = e.hp, job = launch(w, h, e);
  assert.equal(rolls, 0, 'no RNG during start or release');
  assert.equal(e.hp, hp);
  assert.deepEqual(Object.keys(job).sort(), ['at', 'dtype', 'kind', 'sourceId', 'targetId']);
  assert.equal(job.dtype, 'magic');
  Object.assign(h, { ad: 200, critChance: .75, critDamage: 2.3, magicPen: .25, items: ['sunchaser_bow'] });
  e.mr = 200;
  w.time = job.at - .001; w._processPending();
  assert.equal(rolls, 0); assert.equal(e.hp, hp);
  impact(w, job);
  assert.equal(rolls, 1);
  near(hp - e.hp, (200 * 2.3 + 45) * 600 / (600 + 200 * .75));
  assert.ok(w.effects.some(f => f.kind === 'hit' && f.targetId === e.id && f.critical && f.dtype === 'magic'));
});

test('GAP-522: losing crit chance or a guaranteed-crit window in flight does not freeze a crit', () => {
  const { w, h, e } = scene();
  let rolls = 0; w.random = () => { rolls++; return 0; };
  Object.assign(h, { ad: 100, critChance: 1, _critUntil: w.time + .25 });
  const hp = e.hp, job = launch(w, h, e);
  assert.ok(h._critUntil > w.time, 'release does not consume window');
  assert.ok(job.at > h._critUntil);
  h.ad = 140; h.critChance = 0;
  impact(w, job);
  assert.equal(rolls, 0); near(hp - e.hp, 140);
  assert.equal(h._critUntil, 0);
  assert.equal(w.effects.findLast(f => f.kind === 'hit' && f.targetId === e.id).critical, false);
});

test('GAP-522: marksman still consumes current guaranteed crit and full-stack bonus at impact', () => {
  const { w, h, e } = scene('marksman');
  let rolls = 0; w.random = () => { rolls++; return 0; };
  const hp = e.hp, job = launch(w, h, e);
  assert.equal(rolls, 0);
  assert.deepEqual(Object.keys(job).sort(), ['at', 'dtype', 'kind', 'sourceId', 'targetId']);
  assert.equal(job.dtype, 'physical');
  Object.assign(h, { ad: 210, critChance: .9, critDamage: 2, _critUntil: job.at + 1, _passiveStacks: 5, _passiveUntil: job.at + 1 });
  impact(w, job);
  near(hp - e.hp, 210 * 2 + 20 + h.level * 4);
  assert.equal(rolls, 0, 'forced crit does not roll');
  assert.equal(h._critUntil, 0); assert.equal(h._passiveStacks, 5);
  assert.equal(h._passiveUntil, w.time + 3);
});

test('GAP-522: invalid impacts do not roll crit, consume a window or trigger passive damage', () => {
  for (const mode of ['dead', 'invulnerable', 'invisible']) {
    const { w, h, e } = scene();
    let rolls = 0; w.random = () => { rolls++; return 0; };
    h.critChance = 1;
    const job = launch(w, h, e), hp = e.hp;
    h._critUntil = job.at + 1;
    if (mode === 'dead') e.alive = false;
    else e[mode === 'invulnerable' ? 'invulnerableTimer' : 'invisibleTimer'] = 1;
    impact(w, job);
    assert.equal(e.hp, hp, mode); assert.equal(rolls, 0, mode);
    assert.equal(h._critUntil, job.at + 1, mode);
    assert.ok(!w.effects.some(f => f.kind === 'hit' && f.targetId === e.id), mode);
  }
});

test('GAP-522: ranged heroes never crit structures; marksman keeps the forced crit for a unit', () => {
  for (const heroId of ['mage', 'marksman']) {
    const { w, h } = scene(heroId);
    const tower = w.entities.find(u => u.type === 'tower' && u.team === 'red' && u.tier === 1 && u.lane === 'mid');
    Object.assign(h, { x: tower.x - 4, y: tower.y, ad: 100, critChance: 1 });
    tower.visibleTo.blue = true; tower.armor = tower.mr = 0;
    w._buildGrid();
    let rolls = 0; w.random = () => { rolls++; return 0; };
    const hp = tower.hp, job = launch(w, h, tower);
    Object.assign(h, { ad: 250, _critUntil: job.at + 1 });
    impact(w, job);
    near(hp - tower.hp, 250 * .4);
    assert.equal(rolls, 0);
    assert.equal(h._critUntil, heroId === 'marksman' ? job.at + 1 : 0);
    assert.equal(w.effects.findLast(f => f.kind === 'hit' && f.targetId === tower.id).critical, false);
  }
});

test('GAP-522: a saved in-flight hero projectile resolves against restored current stats', () => {
  const { w, h, e } = scene();
  const job = launch(w, h, e), hp = e.hp;
  h.ad = 400;
  const restored = World.deserialize(JSON.parse(JSON.stringify(w.serialize())));
  const shot = basics(restored, restored.player)[0];
  assert.equal(shot.at, job.at);
  assert.deepEqual(Object.keys(shot).sort(), ['at', 'dtype', 'kind', 'sourceId', 'targetId']);
  assert.equal(shot.dtype, 'magic');
  impact(restored, shot);
  near(hp - restored.getEntity(e.id).hp, 400);
  assert.ok(restored.effects.some(f => f.kind === 'hit' && f.sourceId === shot.sourceId && f.targetId === shot.targetId && f.dtype === shot.dtype));
});

// audio.js tickBattleSounds matches the same retained job against newly emitted
// hit effects by sourceId, targetId and dtype, not by a frozen damage amount.
for (const [heroId, distance, dtype] of [['mage', 2, 'magic'], ['marksman', 2, 'physical'], ['marksman', 1, 'physical']]) {
  test(`GAP-522 audio contract: ${heroId} range ${distance} retains dtype through release and impact`, () => {
    const w = new World({ heroId, noBots: true, noSpawns: true });
    const h = w.player, e = w.entities.find(u => u.type === 'hero' && u.team !== h.team);
    Object.assign(h, { x: 0, y: 0 }); Object.assign(e, { x: distance, y: 0 });
    e.visibleTo[h.team] = true; w._buildGrid();
    assert.ok(w.command({ type: 'attack', targetId: e.id }).ok);
    let job;
    for (let i = 0; i < 12 && !job; i++) {
      w.step(1 / 30); job = basics(w, h)[0];
    }
    assert.ok(job, 'a real windup releases a pending projectile');
    assert.equal(job.dtype, dtype);
    assert.equal(Object.hasOwn(job, 'amount'), false, 'no frozen damage');
    assert.equal(Object.hasOwn(job, 'critical'), false, 'no frozen crit');
    const launchFx = w.effects.findLast(f => f.kind === 'projectile');
    assert.ok(launchFx); assert.equal(job.at, w.time + launchFx.maxLife);
    const hp = e.hp;
    e.x += .5; // audio must follow the actual hit position, not the launch point.
    for (let i = 0; i < 12 && w._pending.includes(job); i++) w.step(1 / 30);
    assert.ok(!w._pending.includes(job));
    assert.ok(e.hp < hp);
    const fresh = w.effects.filter(f => f.life === f.maxLife && f.kind === 'hit' &&
      f.sourceId === job.sourceId && f.targetId === job.targetId && f.dtype === job.dtype);
    assert.equal(fresh.length, 1, 'one fresh hit matches the audio flight key');
    assert.equal(fresh[0].x, e.x);
  });
}

test('GAP-523: successful cast, dash, roll, spin/disarm and flash cancel only an active windup', () => {
  const cases = [
    ['mage', (w, h, e) => w._cast(h, 0, e.x, e.y)],
    ['fighter', (w, h) => w._cast(h, 1, 5, 0)],
    ['fighter', (w, h) => w._cast(h, 2, h.x, h.y)],
    ['marksman', (w, h) => w._cast(h, 1, 5, 0)],
    ['mage', (w, h) => w._flash(h, 5, 0)],
  ];
  for (const [id, action] of cases) {
    for (const winding of [true, false]) {
      const { w, h, e } = scene(id);
      if (winding) start(w, h, e);
      else h.attackTimer = .7;
      const cd = h.attackTimer;
      assert.equal(action(w, h, e).ok, true, id);
      assert.equal(h._basicWindup ?? null, null, id);
      assert.equal(h.attackTimer, winding ? 0 : cd, id);
      if (winding) assert.equal(h.attackFlash, 0, id);
      assert.equal(basics(w, h).length, 0, id);
    }
  }
});

test('GAP-523: disarm cancels an existing windup; rejected casts and flash leave it intact', () => {
  const { w, h, e } = scene();
  const deadline = start(w, h, e), cd = h.attackTimer;
  h.cooldowns[0] = 2; h.flashCooldown = 2;
  assert.equal(w._cast(h, 0, e.x, e.y).ok, false);
  assert.equal(w._flash(h, 5, 0).ok, false);
  assert.equal(h._basicWindup.at, deadline); assert.equal(h.attackTimer, cd);
  h._disarmUntil = deadline + 1; w.time = deadline;
  assert.equal(w._advanceBasicWindup(h), false);
  assert.equal(h._basicWindup, null); assert.equal(h.attackTimer, 0); assert.equal(h.attackFlash, 0);
  assert.equal(basics(w, h).length, 0);
  h.attackTimer = .6;
  assert.equal(w._advanceBasicWindup(h), false); assert.equal(h.attackTimer, .6);
});

test('GAP-523: flash after release neither resets cooldown nor discards a launched basic', () => {
  const { w, h, e } = scene();
  const job = launch(w, h, e), cd = h.attackTimer, hp = e.hp;
  assert.ok(cd > 0);
  assert.equal(w._flash(h, 5, 0).ok, true);
  assert.equal(h.attackTimer, cd); assert.ok(w._pending.includes(job));
  impact(w, job); near(hp - e.hp, h.ad);
});

test('GAP-525: thorns uses absorbed shield plus capped HP loss, after resistance', () => {
  for (const [hp, shield, raw, actual] of [[1000, 100, 60, 40], [1000, 30, 150, 100], [10, 30, 150, 40], [10, 0, 150, 10]]) {
    const { w, h, e } = scene('tank');
    Object.assign(h, { hp: 2000, mr: 200, armorPen: 0, lifesteal: 0 });
    Object.assign(e, { hp, shield, armor: 300, magicPen: 0, items: ['thorn_mail'] });
    const lost = w._damage(h, e, raw, 'physical', 'attack');
    near(lost, Math.max(0, actual - Math.min(actual, shield)));
    near(2000 - h.hp, actual * .18 * 600 / 800);
    near(e.damageTaken, lost);
    assert.equal(e.alive, lost < hp);
  }
});

test('GAP-525: shield pools and mixed damage contribute once; skill and structure attackers remain exempt', () => {
  const { w, h, e } = scene('tank');
  Object.assign(h, { hp: 2000, mr: 0, armorPen: 0, magicPen: 0, items: ['sunchaser_bow'] });
  Object.assign(e, { hp: 20, armor: 300, mr: 600, magicPen: 0, items: ['thorn_mail'] });
  w._addShield(e, 'first', 10, 2); w._addShield(e, 'second', 20, 3);
  w._applyBasic(h, e, 150, 'physical', false);
  near(2000 - h.hp, 50 * .18); assert.equal(e.hp, 0); assert.equal(e.shield, 0);
  const other = scene('tank');
  other.e.items = ['thorn_mail']; other.h.mr = 0;
  const hp = other.h.hp;
  other.w._damage(other.h, other.e, 100, 'true', 'skill'); near(other.h.hp, hp);
  const tower = other.w.entities.find(u => u.type === 'tower' && u.team === 'blue');
  const towerHp = tower.hp;
  other.w._damage(tower, other.e, 100, 'true', 'attack'); near(tower.hp, towerHp);
});

test('GAP-526: neither skill cast nor tick evicts any queued wave, basic, breath or combat job', () => {
  const { w, h, e } = scene();
  w._spawnWave();
  const spawns = w._pending.filter(j => j.kind === 'spawn');
  assert.equal(spawns.length, 18);
  const shot = launch(w, h, e);
  const camp = w._camps.find(c => c.variant === 'abyss_drake');
  w._spawnCamp(camp);
  const drake = w.getEntity(camp.members[0]);
  Object.assign(drake, { x: 0, y: -3, _home: { x: 0, y: -3 }, _campHome: { x: 0, y: -3 }, targetId: h.id, _specialAt: w.time });
  w._buildGrid(); w._tickMonster(drake, 0);
  const breaths = w._pending.filter(j => j.kind === 'breath');
  assert.equal(breaths.length, 4);
  // Deliberate overload at both former thresholds, with valid future combat work.
  const filler = Array.from({ length: 520 }, () => ({ kind: 'skill_hit', at: w.time + 10, sourceId: e.id, targetId: h.id, amount: 1, dtype: 'true' }));
  w._pending.push(...filler);
  const before = [...w._pending];
  assert.ok(w._cast(h, 0, e.x, e.y).ok);
  assert.ok(before.every(j => w._pending.includes(j)), 'cast must not evict older jobs');
  const resolved = [];
  const damage = w._damage.bind(w);
  w._damage = (source, target, amount, dtype, reason, ...rest) => {
    if (source === drake && target === h && reason === 'skill') resolved.push(w.time);
    return damage(source, target, amount, dtype, reason, ...rest);
  };
  w.step(.05);
  assert.ok(w._pending.length > 512);
  assert.ok([shot, ...breaths, ...filler, ...spawns.filter(j => j.at > w.time)].every(j => w._pending.includes(j)), 'tick must not evict future jobs');
  for (let i = 0; i < 40; i++) w.step(.05);
  assert.equal(w.entities.filter(u => u.type === 'minion').length, 18);
  assert.ok(!w._pending.includes(shot));
  assert.equal(resolved.length, 4);
  assert.ok(breaths.every(j => !w._pending.includes(j)));
  assert.ok(filler.every(j => w._pending.includes(j)));
  // Execute the retained combat jobs exactly once, not merely keep references.
  h.hp = h.maxHp = 10000; h.invulnerableTimer = h.invisibleTimer = 0; h.shield = 0; h._shields = [];
  h.visibleTo.red = true;
  w.time = filler[0].at; w._buildGrid();
  w._processPending();
  assert.ok(filler.every(j => !w._pending.includes(j)));
  near(h.hp, 10000 - filler.length);
  w._processPending(); near(h.hp, 10000 - filler.length);
});

test('GAP-527: noWaves/noCamps are independent; noSpawns remains a master opt-out', () => {
  const cases = [
    [{}, true, true], [{ noSpawns: false }, true, true],
    [{ noWaves: true }, false, true], [{ noCamps: true }, true, false],
    [{ noWaves: true, noCamps: true }, false, false],
    [{ noSpawns: true }, false, false],
    [{ noSpawns: true, noWaves: false, noCamps: false }, false, false],
  ];
  for (const [options, waves, camps] of cases) {
    const w = new World({ noBots: true, autoBuy: false, ...options });
    w.time = 24.95; w.step(.05);
    const label = JSON.stringify(options);
    assert.equal(w.wave, waves ? 1 : 0, label);
    assert.equal(w.nextWave, waves ? 40 : 10, label);
    assert.equal(w.entities.filter(u => u.type === 'minion').length, waves ? 6 : 0, label);
    assert.equal(w._pending.filter(j => j.kind === 'spawn').length, waves ? 12 : 0, label);
    assert.equal(w._camps.filter(c => c.members.length).length, camps ? 12 : 0, label);
    assert.equal(w.entities.filter(u => u.type === 'monster').length, camps ? 16 : 0, label);
  }
  assert.equal(HEROES.find(h => h.id === 'fighter').stats.speed, 6.3);
});

test('GAP-527: noWaves allows camp respawn and noCamps allows subsequent waves', () => {
  const camps = new World({ noBots: true, noWaves: true, autoBuy: false });
  camps.time = 24.95; camps.step(.05);
  const camp = camps._camps.find(c => c.variant === 'mossback');
  const id = camp.members[0];
  assert.ok(id);
  camps._kill(camps.getEntity(id), camps.player);
  assert.deepEqual(camp.members, []);
  camps.time = camp.spawnAt - .05; camps.step(.05);
  assert.equal(camp.members.length, 1); assert.notEqual(camp.members[0], id);
  assert.equal(camps.wave, 0); assert.equal(camps.entities.filter(e => e.type === 'minion').length, 0);
  const waves = new World({ noBots: true, noCamps: true, autoBuy: false });
  waves.time = 9.95; waves.step(.05);
  assert.equal(waves.wave, 1);
  waves.time = 39.95; waves.step(.05);
  assert.equal(waves.wave, 2);
  assert.ok(waves._camps.every(c => c.members.length === 0));
  assert.equal(waves.entities.filter(e => e.type === 'monster').length, 0);
});
