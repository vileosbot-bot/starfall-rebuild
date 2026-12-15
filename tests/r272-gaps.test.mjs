import test from 'node:test';
import assert from 'node:assert/strict';
import { HEROES, MAP, World } from '../dist/sim.js';

function close(actual, expected, eps = 1e-8, msg) {
  assert.ok(Math.abs(actual - expected) <= eps, msg || `expected ${actual} ≈ ${expected} (±${eps})`);
}

function arena(heroId = 'tank', enemyHeroId = 'fighter') {
  const w = new World({ heroId, noBots: true, noSpawns: true });
  const h = w.player;
  const foe = w.entities.find(e => e.type === 'hero' && e.team !== h.team && e.heroId === enemyHeroId)
    || w.entities.find(e => e.type === 'hero' && e.team !== h.team);
  h.x = 0; h.y = 0; h.attackTimer = 0; h.critChance = 0;
  foe.x = 2; foe.y = 0; foe.hp = foe.maxHp; foe.armor = 0; foe.mr = 0; foe.hpRegen = 0;
  foe.visibleTo[h.team] = true;
  h.visibleTo[foe.team] = true;
  w._buildGrid();
  return { w, h, foe };
}

// ============================================================================
// GAP-521: 五英雄普攻前摇状态机
// ============================================================================

test('GAP-521: HEROES declare exact per-hero attackWindup ratios and fighter keeps speed 6.3', () => {
  const expected = { tank: 0.38, fighter: 0.33, mage: 0.30, marksman: 0.28, assassin: 0.30 };
  for (const [id, ratio] of Object.entries(expected)) {
    const def = HEROES.find(h => h.id === id);
    assert.ok(def, `missing hero ${id}`);
    assert.equal(def.attackWindup, ratio, `${id} attackWindup`);
  }
  assert.equal(HEROES.find(h => h.id === 'fighter').stats.speed, 6.3);
});

test('GAP-521: all 5 heroes enter windup without early damage/reveal, release at exact deadline, and pair ranged audio job.at', () => {
  const expectedRatios = { tank: 0.38, fighter: 0.33, mage: 0.30, marksman: 0.28, assassin: 0.30 };
  for (const [id, ratio] of Object.entries(expectedRatios)) {
    const { w, h, foe } = arena(id);
    const ranged = h.range > 3;
    const hpBefore = foe.hp;
    const startTime = w.time;
    h._revealedUntil = -1;

    assert.equal(w._basicAttack(h, foe), true, id);
    assert.ok(h._basicWindup, `${id} creates _basicWindup`);
    assert.equal(h._minionWindup, undefined, `${id} does not use _minionWindup`);
    const expectedAt = startTime + Math.min(h.attackTimer, 0.7) * ratio;
    close(h._basicWindup.at, expectedAt, 1e-12, `${id} windup deadline`);
    assert.equal(h._basicWindup.targetId, foe.id);
    assert.ok(h.attackTimer > 0 && h.attackFlash > 0);
    assert.ok(h._revealedUntil <= startTime, `${id} does not reveal on windup start`);
    assert.equal(foe.hp, hpBefore, `${id} deals no damage before windup ends`);
    assert.equal(w._pending.filter(j => j.kind === 'basic' && j.sourceId === h.id).length, 0);

    // Move target slightly sideways before release so facing refresh on release is observable.
    foe.y = 1.2;
    w.time = expectedAt - 0.01;
    w._tickHero(h, 0.01);
    assert.ok(h._basicWindup, `${id} remains in windup before deadline`);
    assert.equal(foe.hp, hpBefore);
    assert.ok(h._revealedUntil <= w.time);

    // Advance past deadline.
    w.time = expectedAt + 0.005;
    w._tickHero(h, 0.015);
    assert.equal(h._basicWindup, null, `${id} clears windup on release`);
    close(h._revealedUntil, w.time + 1.5, 1e-12, `${id} reveals on release`);
    const expectedFacing = Math.atan2(foe.y - h.y, foe.x - h.x);
    close(h.facing, expectedFacing, 1e-12, `${id} refreshes facing at release`);

    if (ranged) {
      const proj = w.effects.findLast(fx => fx.kind === 'projectile');
      const job = w._pending.findLast(j => j.kind === 'basic' && j.sourceId === h.id);
      assert.ok(proj && job, `${id} spawns projectile and basic job on release`);
      assert.equal(job.at, w.time + proj.maxLife, `${id} keeps audio.js playBasicLaunches pairing`);
    } else {
      assert.ok(foe.hp < hpBefore, `${id} melee deals damage on release`);
    }
  }
});

test('GAP-521: move, stop, joystick, cast, recall, short stun, disarm, death and KW=2 range cancel windup and reset attackTimer', () => {
  const cases = [
    'move', 'stop', 'joystick', 'cast', 'recall', 'short_stun', 'disarm',
    'target_dead', 'retreat_beyond_kw2', 'caster_dead'
  ];
  for (const mode of cases) {
    const { w, h, foe } = arena('marksman');
    h.level = 4; h.skillLevels = [1, 1, 1]; h.mp = h.maxMp;
    h._revealedUntil = -1;
    const hpBefore = foe.hp;
    let foeDamaged = false;
    const origDmg = w._damage.bind(w);
    w._damage = (source, target, amount, dtype, reason, ...rest) => {
      const dealt = origDmg(source, target, amount, dtype, reason, ...rest);
      if (target === foe && dealt > 0) foeDamaged = true;
      return dealt;
    };
    assert.equal(w._basicAttack(h, foe), true, mode);
    assert.ok(h._basicWindup, mode);
    const windupAt = h._basicWindup.at;

    if (mode === 'move') {
      assert.ok(w.command({ type: 'move', x: -5, y: 0 }).ok);
    } else if (mode === 'stop') {
      assert.ok(w.command({ type: 'stop' }).ok);
    } else if (mode === 'joystick') {
      w.input = { x: -1, y: 0 };
      w.step(1 / 30);
      w.input = { x: 0, y: 0 };
    } else if (mode === 'cast') {
      assert.ok(w.command({ type: 'cast', slot: 0, x: foe.x, y: foe.y }).ok);
    } else if (mode === 'recall') {
      assert.ok(w.command({ type: 'recall' }).ok);
    } else if (mode === 'short_stun') {
      h.stunTimer = 0.005; // Shorter than dt = 0.05; _timers must cancel before decay.
      w.step(0.05);
    } else if (mode === 'disarm') {
      h._disarmUntil = w.time + 0.5;
      w.step(0.05);
    } else if (mode === 'target_dead') {
      foe.alive = false; foe.hp = 0;
      w.step(0.05);
    } else if (mode === 'retreat_beyond_kw2') {
      // Exact KW=2 boundary stays valid; exceeding it cancels.
      foe.x = h.x + h.range + foe.radius + 2 - 1e-4;
      w._tickHero(h, 0.01);
      assert.ok(h._basicWindup, 'within KW=2 tolerance keeps windup');
      foe.x = h.x + h.range + foe.radius + 2 + 0.01;
      w._tickHero(h, 0.01);
    } else if (mode === 'caster_dead') {
      w._kill(h, null);
    }

    assert.equal(h._basicWindup, null, `${mode}: windup cleared`);
    assert.equal(h.attackTimer, 0, `${mode}: attackTimer reset`);
    assert.equal(h.attackFlash, 0, `${mode}: attackFlash reset`);
    assert.equal(w._pending.filter(j => j.kind === 'basic' && j.sourceId === h.id).length, 0, `${mode}: no basic projectile`);
    if (mode !== 'target_dead' && mode !== 'cast') {
      assert.equal(foeDamaged, false, `${mode}: no basic damage`);
      assert.ok(foe.hp >= hpBefore, `${mode}: foe HP did not drop`);
    }
    if (mode !== 'cast') assert.ok(h._revealedUntil < 0, `${mode}: cancelled windup does not reveal`);
    // Advance past original windup deadline to confirm no stale release fires.
    w.time = windupAt + 0.05;
    w._processPending();
    assert.equal(w._pending.filter(j => j.kind === 'basic' && j.sourceId === h.id).length, 0, `${mode}: no delayed launch`);
  }
});

// ============================================================================
// GAP-528: 跳跃期间独占运动隔离
// ============================================================================

test('GAP-528: tank ult leap exclusively owns movement, blocks basic/recall/flash/AI, queues cast, and preserves regen/cd', () => {
  const { w, h, foe } = arena('tank', 'fighter');
  h.level = 4; h.skillLevels = [1, 1, 1]; h.mp = h.maxMp;
  h.hp = h.maxHp * 0.5; h.hpRegen = 20;
  h.cooldowns[0] = 2.0;
  h.cooldowns[1] = 0;
  foe.x = 8; foe.y = 0;

  assert.ok(w.command({ type: 'cast', slot: 2, x: 8, y: 0 }).ok);
  assert.ok(h._leap, 'tank ult creates _leap');
  const leapEndX = h._leap.x, leapEndY = h._leap.y;

  // Blocked actions while airborne.
  assert.equal(w._basicAttack(h, foe), false, 'cannot basic attack during leap');
  assert.equal(w.command({ type: 'recall' }).ok, false, 'cannot recall during leap');
  assert.equal(w.command({ type: 'flash', x: 0, y: 5 }).ok, false, 'cannot flash during leap');
  assert.equal(w._recallNow(h, { foes: [], foeStruct: null, minions: [] }), false, 'AI cannot recall during leap');

  // Issue conflicting move order and perpendicular joystick input during flight.
  assert.ok(w.command({ type: 'move', x: 0, y: 12 }).ok);
  w.input = { x: 0, y: 1 };

  const hpMidStart = h.hp;
  const cd0Start = h.cooldowns[0];
  w.step(0.05);
  assert.ok(h._leap, 'still airborne at 0.05s');
  assert.equal(h.moving, true, 'moving flag stays true during leap');
  close(h.y, 0, 1e-8, 'joystick and move goal cannot deflect Y during leap');
  assert.ok(h.x > 0 && h.x < leapEndX, 'leap advances X toward endpoint');
  assert.equal(h._basicWindup ?? null, null);
  assert.ok(h.hp > hpMidStart, 'HP regen still runs during leap');
  assert.ok(h.cooldowns[0] < cd0Start, 'cooldowns still tick during leap');

  // Verify AI thinking is also blocked for the leaping hero.
  let aiThought = false;
  const origThink = w._thinkHero.bind(w);
  w._thinkHero = (hero, ...args) => { if (hero === h) aiThought = true; return origThink(hero, ...args); };
  w.options.noBots = false;
  w.options.demo = true;
  h._think = 0;
  w.step(0.05);
  assert.equal(aiThought, false, 'AI think does not run during leap');
  w.options.noBots = true;
  w.options.demo = false;
  w.input = { x: 0, y: 0 };

  // Queue another skill (S2) mid-leap (within the 0.6s pending-cast window before 0.65s landing):
  // must queue, wait while airborne, then execute on landing.
  const castQueued = w.command({ type: 'cast', slot: 1, x: 0, y: 0 });
  assert.equal(castQueued.ok, true);
  assert.equal(castQueued.queued, true);
  assert.equal(h.cooldowns[1], 0, 'queued S2 does not fire during leap');
  w.step(0.05);
  assert.ok(h._leap, 'still airborne at 0.15s');
  assert.equal(h.cooldowns[1], 0, 'queued S2 still waits while airborne');

  // Advance until landing; conflicting move/joystick never deflect Y while airborne, and queued S2 executes after landing.
  for (let i = 0; i < 20 && h._leap; i++) {
    w.step(0.05);
    if (h._leap) close(h.y, 0, 1e-8, 'airborne tick keeps exact leap trajectory Y=0');
  }
  assert.equal(h._leap, null, 'leap completed');
  const landZone = w._zones.at(-1);
  assert.ok(landZone, 'tank ult landing zone created');
  close(landZone.x, leapEndX, 1e-6);
  close(landZone.y, leapEndY, 1e-6);
  assert.ok(h.cooldowns[1] > 0, 'queued S2 executes after leap lands');
});

test('GAP-528: death during leap clears _leap and prevents landing impact', () => {
  const { w, h, foe } = arena('tank', 'fighter');
  h.level = 4; h.skillLevels = [1, 1, 1]; h.mp = h.maxMp;
  foe.x = 6; foe.y = 0;
  assert.ok(w.command({ type: 'cast', slot: 2, x: 6, y: 0 }).ok);
  assert.ok(h._leap);
  w.step(0.05);
  let foeDamaged = false;
  const origDmg = w._damage.bind(w);
  w._damage = (source, target, amount, dtype, reason, ...rest) => {
    const dealt = origDmg(source, target, amount, dtype, reason, ...rest);
    if (target === foe && dealt > 0) foeDamaged = true;
    return dealt;
  };
  w._kill(h, null);
  assert.equal(h._leap, null, '_kill clears _leap');
  for (let i = 0; i < 16; i++) w.step(0.05);
  assert.equal(foeDamaged, false, 'dead tank does not settle landing damage');
});

// ============================================================================
// GAP-529: 翻滚被眩晕打断
// ============================================================================

test('GAP-529: non-forced marksman roll interrupted by stun, resonance, short stun, or death stops in place without landing buffs or next', () => {
  for (const mode of ['skill_stun', 'resonance', 'short_stun', 'death']) {
    const { w, h, foe } = arena('marksman', 'mage');
    h.level = 4; h.skillLevels = [1, 1, 1]; h.mp = h.maxMp;
    foe.level = 4; foe.skillLevels = [1, 1, 1]; foe.mp = foe.maxMp;
    foe.x = 0; foe.y = 10; // Keep foe out of body-separation range during roll.
    h.flashCooldown = 0;

    assert.ok(w.command({ type: 'cast', slot: 1, x: 10, y: 0 }).ok);
    assert.ok(h._roll, `${mode}: roll started`);
    const rollEnd = { ...h._roll.end };
    const castFx = h._roll.castFx;
    assert.ok(castFx, `${mode}: castFx attached to roll`);
    // Queue a follow-up flash that must NOT fire on interrupt.
    assert.ok(w.command({ type: 'flash', x: 15, y: 0 }).ok);
    assert.equal(h._pendingCast?.type, 'flash', `${mode}: buffered next action`);

    // Move partway through the roll.
    w.step(0.05);
    assert.ok(h._roll, `${mode}: still rolling after 0.05s`);
    const midX = h.x, midY = h.y;
    assert.ok(midX > 0 && midX < rollEnd.x - 0.5, `${mode}: mid-roll position`);

    if (mode === 'skill_stun') {
      w._skillHit(foe, h, 50, 'magic', { stun: 0.5 });
    } else if (mode === 'resonance') {
      h._marks = new Map([[foe.id, { count: 2, until: w.time + 5 }]]);
      w._markResonance(foe, h);
    } else if (mode === 'short_stun') {
      h.stunTimer = 0.005; // Shorter than dt = 0.05; _timers interrupts before decay.
      w.step(0.05);
    } else if (mode === 'death') {
      w._kill(h, foe);
    }

    assert.equal(h._roll, null, `${mode}: roll cleared`);
    close(h.x, midX, 1e-8, `${mode}: stopped in place X, not snapped to rollEnd`);
    close(h.y, midY, 1e-8, `${mode}: stopped in place Y`);
    assert.equal(h.hasteTimer, 0, `${mode}: no landing haste`);
    assert.ok((h._critUntil || 0) <= w.time, `${mode}: no landing crit window`);
    assert.equal(h.flashCooldown, 0, `${mode}: queued flash did not fire`);
    assert.equal(h._pendingCast, null, `${mode}: buffered action discarded`);
    assert.equal(w.effects.some(fx => fx.vfx === 'marksman_s2_land'), false, `${mode}: no landing ring VFX`);
    close(castFx.toX, midX, 1e-8, `${mode}: castFx.toX synced to interrupt pos`);
    close(castFx.toY, midY, 1e-8, `${mode}: castFx.toY synced to interrupt pos`);
    assert.equal(castFx.endReason, 'interrupted', `${mode}: castFx.endReason`);
  }
});

test('GAP-529: uninterrupted roll and forced roll complete normally with arrival buffs and buffered next', () => {
  for (const forced of [false, true]) {
    const { w, h, foe } = arena('marksman', 'mage');
    h.level = 4; h.skillLevels = [1, 1, 1]; h.mp = h.maxMp;
    assert.ok(w.command({ type: 'cast', slot: 1, x: 10, y: 0 }).ok);
    const castFx = h._roll.castFx;
    const rollEnd = { ...h._roll.end };
    if (forced) h._roll.forced = true;
    else assert.ok(w.command({ type: 'flash', x: 15, y: 0 }).ok);

    w.step(0.05);
    if (forced) {
      // Stun must NOT interrupt a forced roll.
      w._skillHit(foe, h, 10, 'magic', { stun: 0.4 });
      assert.ok(h._roll, 'forced roll survives stun');
    }

    for (let i = 0; i < 20 && h._roll; i++) w.step(0.05);
    assert.equal(h._roll, null);
    assert.equal(castFx.endReason, 'arrived');
    close(castFx.toX, rollEnd.x, 1e-6);
    close(castFx.toY, rollEnd.y, 1e-6);
    assert.ok(h.hasteTimer > 0, 'arrival grants haste');
    assert.ok(h._critUntil > w.time, 'arrival grants crit window');
    assert.equal(w.effects.some(fx => fx.vfx === 'marksman_s2_land'), true, 'arrival emits land VFX');
    if (!forced) assert.ok(h.flashCooldown > 0, 'uninterrupted roll executes buffered flash');
  }
});

// ============================================================================
// GAP-532: 泉水伤害倒计时浮点误差
// ============================================================================

test('GAP-532: 30Hz fountain damage triggers strictly every 15 ticks (0.5s) with zero 16-tick drift', () => {
  const w = new World({ heroId: 'tank', noBots: true, noSpawns: true });
  const h = w.player;
  const redFountain = MAP.fountains.red;
  h.x = redFountain.x; h.y = redFountain.y;

  const origDamage = w._damage.bind(w);
  let fountainHitsThisTick = 0;
  w._damage = (source, target, amount, dtype, reason, ...rest) => {
    const dealt = origDamage(source, target, amount, dtype, reason, ...rest);
    if (target === h && reason === 'fountain' && dealt > 0) {
      fountainHitsThisTick++;
      close(dealt, h.maxHp * 0.2, 1e-8);
    }
    return dealt;
  };

  const hitTicks = [];
  for (let tick = 1; tick <= 91; tick++) {
    h.hp = h.maxHp;
    fountainHitsThisTick = 0;
    w.step(1 / 30);
    if (fountainHitsThisTick > 0) {
      assert.equal(fountainHitsThisTick, 1);
      hitTicks.push(tick);
      assert.equal(w._fountainAt, 0.5, `tick ${tick}: _fountainAt resets cleanly to 0.5`);
    }
  }
  assert.deepEqual(hitTicks, [1, 16, 31, 46, 61, 76, 91]);
});

test('GAP-532: non-dividing dt carries overshoot without negative carry on initial tick', () => {
  const w = new World({ heroId: 'tank', noBots: true, noSpawns: true });
  const h = w.player;
  const redFountain = MAP.fountains.red;
  h.x = redFountain.x; h.y = redFountain.y;

  const origDamage = w._damage.bind(w);
  let fountainHitsThisTick = 0;
  w._damage = (source, target, amount, dtype, reason, ...rest) => {
    const dealt = origDamage(source, target, amount, dtype, reason, ...rest);
    if (target === h && reason === 'fountain' && dealt > 0) fountainHitsThisTick++;
    return dealt;
  };

  const hitTicks = [];
  // Tick 1 (dt=0.04): initial uninitialized trigger must set _fountainAt === 0.5 (no negative carry).
  h.hp = h.maxHp;
  w.step(0.04);
  assert.equal(fountainHitsThisTick, 1);
  hitTicks.push(1);
  assert.equal(w._fountainAt, 0.5);

  // Subsequent ticks at dt=0.04: 13*0.04 = 0.52 (carry -0.02 -> 0.48), then 12*0.04 = 0.48 (exact -> 0.50).
  for (let tick = 2; tick <= 51; tick++) {
    h.hp = h.maxHp;
    fountainHitsThisTick = 0;
    w.step(0.04);
    if (fountainHitsThisTick > 0) {
      assert.equal(fountainHitsThisTick, 1);
      hitTicks.push(tick);
    }
  }
  // Exact intervals: +13 (tick 14, t=0.56), +12 (tick 26, t=1.04), +13 (tick 39, t=1.56), +12 (tick 51, t=2.04)
  assert.deepEqual(hitTicks, [1, 14, 26, 39, 51]);
});

// ============================================================================
// GAP-533: 终局 winner 门禁扩展到所有单位
// ============================================================================

test('GAP-533: once winner is set, _damage returns 0 for all unit types (hero, minion, monster, tower, core)', () => {
  const w = new World({ heroId: 'tank', noBots: true, noSpawns: true });
  const h = w.player;
  const foeHero = w.entities.find(e => e.type === 'hero' && e.team === 'red');
  const redTower = w.entities.find(e => e.type === 'tower' && e.team === 'red' && e.tier === 1 && e.lane === 'mid');
  const blueCore = w.entities.find(e => e.type === 'core' && e.team === 'blue');
  w._spawnMinion({ variant: 'melee', team: 'red', lane: 'mid', x: 0, y: 0 });
  const minion = w.entities.at(-1);
  w._spawnCamp(w._camps[0]);
  const monster = w._camps[0].members[0];

  // Make blue core vulnerable too so only winner blocks damage.
  for (const t of w.entities.filter(e => e.type === 'tower' && e.team === 'blue' && e.lane === 'mid')) {
    t.alive = false; t.hp = 0;
  }

  w.winner = 'blue';
  for (const target of [foeHero, minion, monster, redTower, blueCore]) {
    const hp = target.hp;
    assert.equal(w._damage(h, target, 500, 'true', 'skill'), 0, `${target.type} blocked by winner`);
    assert.equal(target.hp, hp, `${target.type} HP unchanged`);
  }
});

test('GAP-533: core destruction during step() halts same-frame zones, entity ticks and fountain damage', () => {
  const w = new World({ heroId: 'mage', noBots: true, noSpawns: true });
  const h = w.player;
  const foeHero = w.entities.find(e => e.type === 'hero' && e.team === 'red');
  const redCore = w.entities.find(e => e.type === 'core' && e.team === 'red');

  // Unlock red core by removing mid lane towers.
  for (const t of w.entities.filter(e => e.type === 'tower' && e.team === 'red' && e.lane === 'mid')) {
    t.alive = false; t.hp = 0;
  }
  redCore.hp = 10;

  // Put foeHero inside an active blue damage zone AND inside blue fountain ready to tick this frame.
  const blueFountain = MAP.fountains.blue;
  foeHero.x = blueFountain.x; foeHero.y = blueFountain.y;
  foeHero.hp = foeHero.maxHp = 5000; foeHero.hpRegen = 0;
  w._addZone(h, { x: foeHero.x, y: foeHero.y }, 5, 2, 0.01, 500, 'true', {}, 'mage');
  w._zones[0].nextTick = w.time; // Would fire on this step if not gated!
  w._fountainAt = 0.01; // Would fire on this step if not gated!

  // Also queue a hero basic attack ready to release in the entity loop on this same frame.
  const blueAlly = w.entities.find(e => e.type === 'hero' && e.team === 'blue' && e.id !== h.id);
  blueAlly.x = foeHero.x - 1; blueAlly.y = foeHero.y;
  blueAlly._basicWindup = { at: w.time, targetId: foeHero.id };

  // Queue a pending basic hit that destroys redCore during _processPending().
  w._pending.push({ kind: 'basic', at: w.time, sourceId: h.id, targetId: redCore.id, amount: 500, dtype: 'true', critical: false });

  const foeHpBefore = foeHero.hp;
  w.step(0.05);

  assert.equal(w.winner, 'blue', 'red core death sets winner');
  assert.equal(redCore.alive, false);
  assert.equal(foeHero.hp, foeHpBefore, 'same-frame zone, basic release and fountain do not damage after winner');

  // Subsequent step() must also remain completely frozen.
  const endTime = w.time;
  w.step(0.05);
  assert.equal(w.time, endTime, 'time freezes after winner');
  assert.equal(foeHero.hp, foeHpBefore);
});
