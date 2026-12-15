import test from 'node:test';
import assert from 'node:assert/strict';
import { HEROES, World } from '../dist/sim.js';

const close = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-7, `${msg || ''}: ${a} != ${b}`);
const fixture = (heroId = 'tank') => new World({ heroId, noBots: true, noSpawns: true, autoBuy: false });
function arena(heroId = 'tank') {
  const w = fixture(heroId), h = w.player, foe = w.entities.find(e => e.type === 'hero' && e.team === 'red');
  w.time = 100;
  w.entities = [h, foe];
  w._buildings = [];
  for (const [e, x] of [[h, 0], [foe, 4]]) {
    Object.assign(e, { x, y: 0, hp: 10000, maxHp: 10000, mp: 10000, maxMp: 10000,
      armor: 0, mr: 0, items: [], shield: 0, _shields: [], _buyTimer: 100,
      hpRegen: 0, manaRegen: 0, lifesteal: 0, critChance: 0, targetId: null });
    e.visibleTo.blue = e.visibleTo.red = true;
  }
  w._buildGrid();
  return { w, h, foe };
}
function unit(w, type, team, x, attrs = {}) {
  const e = w._unit(type, team, x, 0, type);
  Object.assign(e, { hp: 1000, maxHp: 1000, ad: 100, range: 2, radius: .5, attackSpeed: 1, ...attrs });
  w.entities.push(e);
  w._buildGrid();
  return e;
}
const jobs = (w, source) => w._pending.filter(p => p.kind === 'basic' && p.sourceId === source.id);
function pendingFrame(w, dt) {
  w._advanceEffects(dt);
  w.time += dt;
  w._buildGrid();
  w._processPending();
}
function minionAttack() {
  const { w, foe } = arena();
  const m = unit(w, 'minion', 'blue', 0, { variant: 'melee', lane: 'mid', range: 1.9, targetId: foe.id });
  foe.x = 1.5;
  w._buildGrid();
  assert.ok(w._basicAttack(m, foe));
  assert.ok(m._minionWindup.at > w.time);
  return { w, m, foe, release: m._minionWindup.at };
}

// ij @1899475 / $m,yy @1899088 / Ga @1899204; GAP-044 already exists.
test('GAP-250: locked minion windup retains inclusive KW=2, then releases exactly once', () => {
  const { w, m, foe, release } = minionAttack(), hp = foe.hp, cd = m.attackTimer;
  foe.x = m.range + foe.radius + 2;
  w.time = release - .01;
  assert.equal(w._advanceBasicWindup(m), true);
  assert.equal(m._minionWindup.targetId, foe.id);
  assert.equal(m.attackTimer, cd);
  assert.equal(foe.hp, hp);
  w.time = release;
  assert.equal(w._advanceBasicWindup(m), true);
  assert.equal(m._minionWindup, null);
  close(hp - foe.hp, m.ad);
  assert.equal(w._advanceBasicWindup(m), false);
  close(hp - foe.hp, m.ad);
});

for (const mode of ['stun', 'death', 'missing', 'untargetable', 'range', 'disarm']) {
  test(`GAP-250: ${mode} cancels unreleased windup and resets atkCd`, () => {
    const { w, m, foe, release } = minionAttack(), hp = foe.hp;
    w.time = release - .01;
    if (mode === 'stun') m.stunTimer = 1;
    if (mode === 'death') { foe.alive = false; foe.hp = 0; }
    if (mode === 'missing') w.entities = w.entities.filter(e => e !== foe);
    if (mode === 'untargetable') foe._untargetableUntil = release + .1;
    if (mode === 'range') foe.x = m.range + foe.radius + 2 + .01;
    if (mode === 'disarm') m._disarmUntil = release + .1;
    if (mode === 'stun') w._tickMinion(m, .01);
    else assert.equal(w._advanceBasicWindup(m), false);
    assert.equal(m._minionWindup, null);
    assert.equal(m.attackTimer, 0);
    assert.equal(m.attackFlash, 0);
    assert.equal(jobs(w, m).length, 0);
    if (mode !== 'death') assert.equal(foe.hp, hp);
    if (mode === 'stun') {
      assert.equal(m.targetId, foe.id, 'stun preserves target selection (GAP-046)');
      m.attackTimer = .7;
      w._tickMinion(m, .01);
      close(m.attackTimer, .7, 'stun without a windup must not reset cooldown');
      m.attackTimer = 0;
      m.stunTimer = 0;
      assert.ok(w._basicAttack(m, foe), 'a cancelled windup can attack again');
    }
  });
}

const launchSpecs = [
  ['minion', 'ranged', 6.5, 18], ['minion', 'siege', 8, 14],
  ['monster', 'glimwing', 5, 18], ['tower', null, 9, 26], ['core', null, 9, 26],
];
function flightScene(type, variant, range, speed) {
  const { w, foe } = arena();
  const source = unit(w, type, type === 'monster' ? 'neutral' : 'blue', 0,
    { variant, range, tier: 1, lane: 'mid', targetId: foe.id });
  assert.ok(w._basicAttack(source, foe));
  const windup = source[type === 'minion' ? '_minionWindup' : '_basicWindup'];
  // Deliberately release on a slightly late frame: audio must still see exact pairing.
  w.time = windup.at + .005;
  assert.equal(w._advanceBasicWindup(source), true);
  const [job] = jobs(w, source);
  assert.equal(jobs(w, source).length, 1);
  assert.equal(job.flight.speed, speed);
  assert.equal(job.flight.lastAt, windup.at);
  assert.equal(job.flight.fx.kind, 'projectile');
  assert.equal(job.flight.fx.life, job.flight.fx.maxLife);
  assert.equal(job.at, w.time + job.flight.fx.maxLife, 'audio launch pairing');
  assert.equal(job.targetId, foe.id);
  return { w, foe, source, job };
}

for (const [type, variant, range, speed] of launchSpecs) {
  test(`GAP-251: ${variant || type} tracks moving target, not initial ETA`, () => {
    const { w, foe, source, job } = flightScene(type, variant, range, speed);
    const initialEta = job.at, hp = foe.hp, launch = job.flight.lastAt;
    foe.x = 12;
    pendingFrame(w, .05);
    close(job.flight.x, speed * (w.time - launch));
    assert.equal(foe.hp, hp);
    close((job.flight.fx.x + job.flight.fx.toX) / 2, job.flight.x, 'existing renderer midpoint');
    assert.ok(job.at > initialEta, 'audio ETA follows target movement');
    while (w.time <= initialEta) pendingFrame(w, .05);
    assert.equal(foe.hp, hp, 'old ETA does not settle a fleeing target');
    assert.deepEqual(jobs(w, source), [job]);
    // Turn toward a new position, then test the inclusive collision radius.
    const oldX = job.flight.x, oldY = job.flight.y;
    foe.x = oldX; foe.y = oldY + speed * .02 + foe.radius * .5 + .001;
    pendingFrame(w, .02);
    assert.equal(foe.hp, hp, 'just outside the per-frame hit threshold');
    close(job.flight.x, oldX);
    close(job.flight.y, oldY + speed * .02);
    foe.y = job.flight.y + speed * .02 + foe.radius * .5;
    pendingFrame(w, .02);
    close(hp - foe.hp, source.ad);
    assert.equal(jobs(w, source).length, 0);
    assert.equal(job.at, w.time, 'audio impact time is the actual hit frame');
    assert.ok(!w.effects.includes(job.flight.fx));
    pendingFrame(w, .05);
    close(hp - foe.hp, source.ad, 'no duplicate impact');
  });
  for (const mode of ['untargetable', 'death', 'missing']) {
    test(`GAP-252: ${variant || type} permanently drops ${mode} target before ETA`, () => {
      const { w, foe, source, job } = flightScene(type, variant, range, speed), hp = foe.hp;
      if (mode === 'untargetable') foe._untargetableUntil = w.time + .06;
      if (mode === 'death') { foe.alive = false; foe.hp = 0; }
      if (mode === 'missing') w.entities = w.entities.filter(e => e !== foe);
      pendingFrame(w, .02);
      assert.equal(jobs(w, source).length, 0);
      assert.ok(!w.effects.includes(job.flight.fx));
      assert.equal(job.at, w.time);
      if (mode === 'missing') w.entities.push(foe);
      foe.alive = true; foe.hp = hp; foe._untargetableUntil = 0;
      pendingFrame(w, .5);
      assert.equal(foe.hp, hp, 'reappearance cannot revive the flight');
      assert.equal(jobs(w, source).length, 0);
    });
  }
}

test('GAP-251: a tracked projectile survives source removal and save graph retains flight identity', () => {
  const { w, foe, source, job } = flightScene(...launchSpecs[0]);
  const restored = World.deserialize(w.serialize());
  const shot = restored._pending.find(p => p.sourceId === source.id);
  assert.equal(shot.flight.source, restored.getEntity(source.id));
  assert.equal(shot.flight.fx, restored.effects.find(fx => fx.id === job.flight.fx.id));
  const t = restored.getEntity(foe.id), hp = t.hp;
  shot.flight.source.alive = false;
  restored.entities = restored.entities.filter(e => e.id !== source.id);
  for (let i = 0; i < 12 && restored._pending.includes(shot); i++) pendingFrame(restored, .05);
  close(hp - t.hp, source.ad);
  assert.ok(!restored._pending.includes(shot));
});

test('GAP-252: fog alone is not untargetable; existing impact immunity still applies', () => {
  for (const immune of [false, true]) {
    const { w, foe, source } = flightScene(...launchSpecs[0]), hp = foe.hp;
    foe.visibleTo.blue = false;
    if (immune) foe.invulnerableTimer = 1;
    for (let i = 0; i < 12 && jobs(w, source).length; i++) pendingFrame(w, .05);
    assert.equal(jobs(w, source).length, 0);
    close(hp - foe.hp, immune ? 0 : source.ad);
  }
});

test('GAP-251 scope: hero basic retains its original timed impact after windup and fighter speed 6.3', () => {
  const { w, h, foe } = arena('marksman'), hp = foe.hp;
  assert.ok(w._basicAttack(h, foe));
  assert.ok(h._basicWindup);
  w.time = h._basicWindup.at;
  w._advanceBasicWindup(h);
  const [job] = jobs(w, h);
  assert.equal(job.flight, undefined);
  w.time = job.at - .001;
  w._processPending();
  assert.equal(foe.hp, hp);
  w.time = job.at;
  w._processPending();
  close(hp - foe.hp, h.ad);
  assert.equal(HEROES.find(def => def.id === 'fighter').stats.speed, 6.3);
});

// Bo @1896516: team timer plus personal status; death/respawn lifecycle.
test('GAP-257: personal blessing gates live, posthumous and respawned damage', () => {
  const { w, h, foe } = arena();
  w._blessing.blue = w.time + 80;
  assert.equal(w._damage(h, foe, 100, 'true', 'burn'), 100, 'team timer alone is insufficient');
  w._applyBlessing('blue', true);
  assert.equal(h._starBlessed, true);
  assert.equal(foe._starBlessed, false);
  close(w._damage(h, foe, 100, 'true', 'burn'), 115);
  w._kill(h, null);
  assert.equal(h._starBlessed, false);
  assert.ok(w._blessing.blue > w.time);
  w._applyBlessing('blue', true);
  assert.equal(h._starBlessed, false, 'dead hero cannot acquire personal blessing');
  close(w._damage(h, foe, 100, 'true', 'burn'), 100, 'posthumous burn has no blessing');
  h._starBlessed = true; // even a stale flag may not enhance a dead source
  close(w._damage(h, foe, 100, 'true', 'skill'), 100);
  h.respawnTimer = .05;
  w._tickHero(h, .05);
  assert.equal(h.alive, true);
  assert.equal(h._starBlessed, true);
  close(w._damage(h, foe, 100, 'true', 'burn'), 115);
  w.time = w._blessing.blue - .025;
  w._fountainAt = .5;
  w.step(.05);
  assert.equal(w._blessing.blue, 0);
  assert.equal(h._starBlessed, false, 'expiry clears hero even without minions');
  close(w._damage(h, foe, 100, 'true', 'burn'), 100);
});

test('GAP-257: old saves reconstruct personal blessing only for living heroes', () => {
  const w = fixture(), h = w.player;
  const dead = w.entities.find(e => e.type === 'hero' && e.team === h.team && e !== h);
  w._blessing[h.team] = w.time + 80;
  delete h._starBlessed; delete dead._starBlessed;
  dead.alive = false; dead.hp = 0; dead.respawnTimer = 10;
  const restored = World.deserialize(w.serialize());
  assert.equal(restored.player._starBlessed, true);
  assert.equal(restored.getEntity(dead.id)._starBlessed, false);
});

// wW @1881880. The current fallback promotes one recent damager to killer;
// a no-killer/nonempty-assists case is not reachable with ordinary Map entries.
function xpScene() {
  const w = fixture(), blue = w.entities.filter(e => e.type === 'hero' && e.team === 'blue');
  const victim = w.entities.find(e => e.type === 'hero' && e.team === 'red');
  w.time = 100;
  for (const h of w.entities.filter(e => e.type === 'hero')) { h.x = 40; h.y = 40; }
  Object.assign(victim, { x: 0, y: 0 });
  Object.assign(blue[0], { x: 2, y: 0 });
  Object.assign(blue[1], { x: 30, y: 0 });
  Object.assign(blue[2], { x: 3, y: 0 });
  w._buildGrid();
  return { w, victim, blue };
}
test('GAP-385: killer and far assist join nearby XP once each', () => {
  const { w, victim, blue: [killer, assist, nearby, far] } = xpScene();
  victim._damagers.set(killer.id, w.time - 1);
  victim._damagers.set(assist.id, w.time - 2);
  w._kill(victim, killer);
  for (const h of [killer, assist, nearby]) close(h.xp, 168 * .52);
  assert.equal(far.xp, 0);
  assert.equal(killer.kills, 1);
  assert.equal(assist.assists, 1);
});
test('GAP-385: execution with no killer still credits nearby live heroes, not stale damagers', () => {
  const { w, victim, blue: [near1, stale, near2, far] } = xpScene();
  victim._damagers.set(stale.id, w.time - 11);
  w._kill(victim, null);
  close(near1.xp, 168 * .7); close(near2.xp, 168 * .7);
  assert.equal(stale.xp, 0); assert.equal(far.xp, 0);
  assert.deepEqual(w.score, { blue: 0, red: 0 });
});

// regen_ooc @1934951, CV=5. Preserve the broad AI _lastCombat clock.
function regenScene() {
  const { w, h, foe } = arena();
  h.hp = 5000; h.items = ['undying_heart'];
  h._lastCombat = h._lastSupportCombat = h.lastHitTime = w.time - 10;
  return { w, h, foe };
}
for (const type of ['minion', 'monster']) {
  test(`GAP-414: outgoing ${type} damage is not a regen_ooc interruption`, () => {
    const { w, h } = regenScene();
    const target = unit(w, type, type === 'monster' ? 'neutral' : 'red', 2, { variant: type === 'monster' ? 'mossback' : 'melee' });
    assert.ok(w._damage(h, target, 10, 'true', 'attack') > 0);
    assert.equal(h._lastCombat, w.time);
    assert.equal(h._lastSupportCombat, w.time - 10);
    const hp = h.hp;
    w._tickHero(h, .05);
    close(h.hp - hp, h.maxHp * .02 * .05);
  });
}
for (const type of ['hero', 'tower', 'minion', 'monster', 'fountain', 'outgoing-hero']) {
  test(`GAP-414: ${type} interrupts regeneration until the exact five-second boundary`, () => {
    const { w, h, foe } = regenScene();
    const source = ['hero', 'outgoing-hero'].includes(type) ? foe : type === 'fountain' ? null :
      unit(w, type, type === 'monster' ? 'neutral' : 'red', 2, { variant: 'melee' });
    if (type === 'outgoing-hero') w._damage(h, foe, 10, 'true', 'attack');
    else w._damage(source, h, 10, 'true', type === 'fountain' ? 'fountain' : 'attack');
    if (['hero', 'tower', 'outgoing-hero'].includes(type)) assert.equal(h._lastSupportCombat, w.time);
    else assert.equal(h._lastSupportCombat, w.time - 10);
    const hitAt = w.time, hp = h.hp;
    w.time = hitAt + 4.999;
    w._tickHero(h, .05);
    assert.equal(h.hp, hp);
    w.time = hitAt + 5;
    w._tickHero(h, .05);
    close(h.hp - hp, h.maxHp * .02 * .05);
  });
}

// BW @1891953 / Bo @1896178: actual independent line-projectile producers.
for (const [heroId, slot, launchDelay] of [['mage', 0, .08], ['marksman', 0, .12], ['assassin', 1, .06]]) {
  test(`GAP-417: ${heroId} s${slot + 1} resolves after its caster dies in flight`, () => {
    const { w, h, foe } = arena(heroId);
    h.skillLevels = [1, 1, 0];
    // Isolate damage from XP level-up stat recalculation during the real _kill.
    foe.level = 15;
    assert.ok(w._cast(h, slot, foe.x, foe.y).ok);
    const hits = w._pending.filter(p => p.kind === 'skill_hit' && p.targetId === foe.id);
    assert.ok(hits.length > 0);
    assert.ok(hits.every(p => p.line && !p.fan));
    const hp = foe.hp;
    // Die after the authored launch offset, strictly before any impact.
    pendingFrame(w, launchDelay + .01);
    assert.ok(hits.every(p => p.at > w.time && w._pending.includes(p)));
    assert.equal(foe.hp, hp);
    w._kill(h, null);
    assert.equal(h.alive, false);
    assert.equal(foe.hp, hp, 'death bookkeeping is not projectile damage');
    for (const at of [...new Set(hits.map(p => p.at))].sort((a, b) => a - b)) {
      w.time = at; w._buildGrid(); w._processPending();
    }
    assert.ok(foe.hp < hp, 'cast already in flight still deals damage');
    assert.equal(w._pending.some(p => p.kind === 'skill_hit' && p.targetId === foe.id), false);
  });
}

// Wm @1922367 / UG @1788098: .25 * .4 = .1s delayed fan, not flight.
for (const mode of ['death', 'stun']) {
  test(`GAP-013/417: fighter s1 windup ${mode === 'death' ? 'cancels on death' : 'survives stun'}`, () => {
    const { w, h, foe } = arena('fighter'), hp = foe.hp, start = w.time;
    foe.level = 15; // prevent kill XP from changing the target's HP in this timing fixture
    assert.ok(w._cast(h, 0, foe.x, foe.y).ok);
    const job = w._pending.find(p => p.kind === 'skill_hit' && p.targetId === foe.id);
    assert.ok(job?.fan && !job.line);
    close(job.at - start, .1);
    pendingFrame(w, .05);
    assert.equal(foe.hp, hp);
    assert.equal(foe.slowTimer, 0);
    if (mode === 'death') {
      w._kill(h, null);
      assert.equal(h.alive, false);
      assert.equal(foe.hp, hp, 'death bookkeeping is not fan damage');
    } else h.stunTimer = 1;
    w.time = start + .1;
    w._buildGrid(); w._processPending();
    if (mode === 'death') {
      assert.equal(foe.hp, hp);
      assert.equal(foe.slowTimer, 0);
    } else {
      assert.ok(foe.hp < hp);
      assert.ok(foe.slowTimer > 0);
    }
    assert.ok(!w._pending.includes(job));
    const after = foe.hp;
    pendingFrame(w, .05);
    assert.equal(foe.hp, after, 'no repeated resolution');
  });
}
for (const mode of ['immunity', 'leave-line']) {
  test(`GAP-417: posthumous hit still checks ${mode}`, () => {
    const { w, h, foe } = arena('mage');
    assert.ok(w._cast(h, 0, foe.x, foe.y).ok);
    const job = w._pending.find(p => p.kind === 'skill_hit' && p.targetId === foe.id);
    assert.ok(job);
    w._kill(h, null);
    if (mode === 'immunity') foe.invulnerableTimer = 1;
    else foe.y = 50;
    const hp = foe.hp;
    w.time = job.at; w._buildGrid(); w._processPending();
    assert.equal(foe.hp, hp);
    assert.ok(!w._pending.includes(job));
  });
}

// Bo @1896146: shield absorption + capped HP loss; no structure/skill/dead-source heal.
test('GAP-524: fully shielded and mixed basic hits both count absorbed shields', () => {
  const { w, h, foe } = arena();
  h.hp = 500; h.lifesteal = .2; foe.shield = 80;
  const hp = foe.hp;
  assert.equal(w._damage(h, foe, 50, 'true', 'attack'), 0);
  assert.equal(foe.hp, hp); close(foe.shield, 30); close(h.hp, 510);
  assert.equal(w._damage(h, foe, 100, 'true', 'attack'), 70);
  close(h.hp, 530); close(foe.hp, hp - 70);
});
test('GAP-524: overkill caps HP component, structure and skills do not lifesteal', () => {
  const { w, h, foe } = arena();
  h.hp = 500; h.lifesteal = .2;
  const m = unit(w, 'minion', 'red', 2, { variant: 'melee', hp: 10, maxHp: 100, shield: 30 });
  assert.equal(w._damage(h, m, 100, 'true', 'attack'), 10);
  close(h.hp, 508);
  const tower = unit(w, 'tower', 'red', 3, { tier: 1, lane: 'mid' });
  assert.ok(w._damage(h, tower, 100, 'true', 'attack') > 0);
  close(h.hp, 508);
  assert.ok(w._damage(h, foe, 100, 'true', 'skill') > 0);
  close(h.hp, 508);
});
test('GAP-524: lethal thorn_mail reflection cannot heal the dead attacker', () => {
  const { w, h, foe } = arena();
  h.hp = 1; h.lifesteal = .2; foe.items = ['thorn_mail'];
  const taken = foe.damageTaken;
  assert.equal(w._damage(h, foe, 100, 'true', 'attack'), 100);
  assert.equal(h.alive, false);
  assert.equal(h.hp, 0);
  assert.equal(foe.damageTaken - taken, 100, 'original hit still settled');
});
