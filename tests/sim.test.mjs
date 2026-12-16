import test from 'node:test';
import assert from 'node:assert/strict';
import { World, HEROES, ITEMS, MAP } from '../dist/sim.js';

const fixture = (options = {}) => new World({ heroId: 'mage', noBots: true, noSpawns: true, autoBuy: false, ...options });
function advance(world, seconds) { for (let i = 0; i < Math.round(seconds * 30); i++) world.step(1 / 30); }
const tower = (w, team, lane, tier) => w.entities.find(e => e.type === 'tower' && e.team === team && e.lane === lane && e.tier === tier);
const enemy = w => w.entities.find(e => e.type === 'hero' && e.team === 'red');
function colocate(w, a, b, ax = 0, ay = 0, bx = 2, by = 0) {
  a.x = ax; a.y = ay; b.x = bx; b.y = by; a.visibleTo.red = true; b.visibleTo.blue = true; w._buildGrid();
}

test('complete initial roster and exact map structure', () => {
  const w = fixture();
  assert.equal(HEROES.length, 5); assert.equal(ITEMS.length, 17);
  assert.equal(w.entities.filter(e => e.type === 'hero').length, 10);
  assert.equal(w.entities.filter(e => e.type === 'tower').length, 18);
  assert.equal(w.entities.filter(e => e.type === 'core').length, 2);
  assert.equal(MAP.walls.length, 24); assert.equal(MAP.bushes.length, 22); assert.equal(MAP.camps.length, 14);
  assert.deepEqual(MAP.cores.blue, { x: -47, y: 47 });
  assert.equal(w.player.name, '王昭君'); assert.equal(w.player.gold, 300);
});

test('all five passive descriptions and mechanic values match the original roster', () => {
  const expected = {
    tank: {
      desc: '每第三次普攻改用大盾砸地，对目标额外造成自身 4% 最大生命的法术伤害并减速 30%，持续 1 秒。',
      values: { hits: 3, hpRatio: 0.04, slow: 0.3, slowDur: 1 },
    },
    fighter: {
      desc: '施放技能后，4 秒内的下一次普攻变为重斧：额外造成 80(+50%物攻) 点物理伤害，并回复自身 5% 最大生命。',
      values: { damage: 80, adRatio: 0.5, healHpRatio: 0.05, window: 4 },
    },
    mage: {
      desc: '技能命中敌人会留下一层余音(持续 5 秒)。叠满 3 层时弦音共振：造成目标 6% 最大生命的法术伤害(对非英雄上限 300)并眩晕 0.75 秒。',
      values: { stacks: 3, duration: 5, hpRatio: 0.06, cap: 300, stun: 0.75 },
    },
    marksman: {
      desc: '普攻命中获得一层连射(最多 5 层，持续 3 秒)，每层提高 6% 攻速。满层时移速提高 10%，且普攻额外造成 20(+每级 4) 点物理伤害。',
      values: { maxStacks: 5, duration: 3, asPerStack: 0.06, haste: 0.1, bonus: 20, bonusPerLevel: 4 },
    },
    assassin: {
      desc: '抱定死志：对生命值低于 40% 的敌人造成的伤害提高 18%。参与击杀英雄后，立即刷新一、二技能冷却并回复 8% 最大生命。对野怪造成的伤害提高 25%。',
      values: { threshold: 0.4, bonus: 0.18, healHpRatio: 0.08, monsterBonus: 0.25 },
    },
  };
  for (const [id, passive] of Object.entries(expected)) {
    const hero = HEROES.find(h => h.id === id);
    assert.equal(hero.passive.desc, passive.desc, id);
    assert.deepEqual(hero.passive.values, passive.values, id);
  }
});

test('each lane unlocks its own tower chain; other lanes remain protected', () => {
  const w = fixture(), h = w.player;
  assert.equal(w.command({ type: 'attack', targetId: tower(w, 'red', 'top', 2).id }).ok, false);
  const outer = tower(w, 'red', 'top', 1); outer.hp = 1;
  w._damage(h, outer, 1000, 'true');
  assert.equal(outer.alive, false);
  assert.equal(w.isStructureVulnerable(tower(w, 'red', 'top', 2)), true);
  assert.equal(w.isStructureVulnerable(tower(w, 'red', 'mid', 2)), false);
  assert.equal(w.isStructureVulnerable(tower(w, 'red', 'top', 3)), false);
});

test('destroying one complete lane unlocks the core and only core death ends match', () => {
  const w = fixture(), core = w.entities.find(e => e.type === 'core' && e.team === 'red');
  assert.equal(w.isStructureVulnerable(core), false);
  for (const tier of [1, 2, 3]) { const t = tower(w, 'red', 'mid', tier); t.hp = 1; w._damage(w.player, t, 1000, 'true'); }
  assert.equal(w.isStructureVulnerable(core), true);
  assert.equal(tower(w, 'red', 'top', 3).alive, true); assert.equal(w.winner, null);
  core.hp = 1; w._damage(w.player, core, 1000, 'true');
  assert.equal(w.winner, 'blue'); const time = w.time; advance(w, 1); assert.equal(w.time, time);
});

test('armor mitigation uses reference factor 600 and true damage bypasses it', () => {
  const w = fixture(), target = enemy(w); target.hp = target.maxHp = 10000; target.armor = 600;
  const physical = w._damage(w.player, target, 1000, 'physical');
  assert.equal(physical, 500); assert.equal(w._damage(w.player, target, 1000, 'true'), 1000);
});

test('no-minion structure defense reduces damage by sixty percent', () => {
  const w = fixture(), t = tower(w, 'red', 'mid', 1); t.armor = 0;
  assert.equal(w._damage(w.player, t, 1000, 'physical'), 400);
  const minion = { ...w._unit('minion', 'blue', t.x + 2, t.y, '测试小兵'), variant: 'melee' };
  w.entities.push(minion); w._buildGrid(); assert.equal(w._damage(w.player, t, 1000, 'physical'), 1000);
});

test('boot upgrades credit old sale value and do not consume an extra slot', () => {
  const w = fixture(); w.player.gold = 1000;
  assert.equal(w.command({ type: 'purchase', itemId: 'boots' }).ok, true);
  assert.equal(w.command({ type: 'purchase', itemId: 'boots_guard' }).ok, true);
  assert.deepEqual(w.player.items, ['boots_guard',null,null,null,null,null]); assert.equal(w.player.gold, 190);
  assert.equal(w.command({ type: 'purchase', itemId: 'boots_guard' }).ok, false);
  assert.equal(w.command({ type: 'purchase', itemId: 'boots' }).ok, false);
});

test('shop rejects insufficient gold and full inventory, sell returns sixty percent', () => {
  const w = fixture();
  assert.equal(w.command({ type: 'purchase', itemId: 'sage_codex' }).ok, false);
  w.player.gold = 100000;
  for (const id of ['boots', 'sage_codex', 'void_crown', 'astral_staff', 'winter_scepter', 'guardian_plate']) assert.equal(w.command({ type: 'purchase', itemId: id }).ok, true);
  const gold = w.player.gold; assert.equal(w.command({ type: 'purchase', itemId: 'thorn_mail' }).ok, false); assert.equal(w.player.gold, gold);
  assert.equal(w.command({ type: 'sell', slot: 1 }).ok, true); assert.equal(w.player.gold, gold + 1380); assert.equal(w.player.items.filter(Boolean).length, 5);
  assert.equal(w.player.items[1], null);
});

test('first skill consumes mana once and respects cooldown; locked skills consume nothing', () => {
  const w = fixture(), h = w.player;
  assert.equal(w.command({ type: 'cast', slot: 1, x: h.x + 2, y: h.y }).ok, false); assert.equal(h.mp, 520);
  assert.equal(w.command({ type: 'cast', slot: 0, x: h.x + 10, y: h.y }).ok, true);
  assert.equal(h.mp, 470); assert.equal(h.cooldowns[0], 6.3);
  assert.equal(w.command({ type: 'cast', slot: 0, x: h.x + 10, y: h.y }).ok, false); assert.equal(h.mp, 470);
});

test('empty target-ultimate aim never spends mana or cooldown', () => {
  const w = fixture({ heroId: 'assassin' }), h = w.player; h.level = 4; h.skillLevels = [2, 1, 1]; h.x = 0; h.y = 0; w._buildGrid();
  const mp = h.mp;
  assert.equal(w.command({ type: 'cast', slot: 2, x: 5, y: 0 }).ok, false);
  assert.equal(h.mp, mp); assert.equal(h.cooldowns[2], 0);
});

test('target-ultimate validates aim and damages a valid hero', () => {
  const w = fixture({ heroId: 'assassin' }), h = w.player, target = enemy(w); h.level = 4; h.skillLevels = [2, 1, 1];
  colocate(w, h, target, 0, 0, 4, 0); const hp = target.hp;
  assert.equal(w.command({ type: 'cast', slot: 2, x: 4, y: 0 }).ok, true);
  assert.equal(target.hp, hp);
  assert.equal(h.x, 0); assert.equal(h.mp, 340);
  advance(w, .4);
  assert.ok(target.hp < hp);
  const landingDist = Math.hypot(h.x - target.x, h.y - target.y);
  assert.ok(landingDist >= 1.3 && landingDist <= 1.6);
});

test('level progression learns the ultimate at level four', () => {
  const w = fixture(), h = w.player;
  w._gainXp(h, 160 + 220 + 280); assert.equal(h.level, 4); assert.deepEqual(h.skillLevels, [2, 1, 1]);
  w._gainXp(h, 100000); assert.equal(h.level, 15); assert.deepEqual(h.skillLevels, [6, 6, 3]);
});

test('recall completes after five seconds and movement cancels its channel', () => {
  const w = fixture(), h = w.player; h.x = 0; h.y = 0;
  assert.equal(w.command({ type: 'recall' }).ok, true); advance(w, 4.9); assert.ok(h.recallTimer > 0);
  advance(w, .1); assert.ok(Math.hypot(h.x - MAP.fountains.blue.x, h.y - MAP.fountains.blue.y) < .01);
  h.x = 0; h.y = 0; assert.ok(w.command({ type: 'recall' }).ok); w.input.x = 1; advance(w, .1); assert.equal(h.recallTimer, 0); assert.ok(h.x > 0);
});

test('damage and attack orders cancel recall', () => {
  const w = fixture(), h = w.player, target = enemy(w); colocate(w, h, target);
  assert.ok(w.command({ type: 'recall' }).ok);
  advance(w, 1.2);
  w._damage(target, h, 10, 'true');
  assert.equal(h.recallTimer, 0);
  assert.ok(w.command({ type: 'recall' }).ok);
  assert.ok(w.command({ type: 'attack', targetId: target.id }).ok);
  assert.equal(h.recallTimer, 0);
});

test('interrupted recall becomes available one second after the original cast', () => {
  const w = fixture(), h = w.player;
  h.x = h.y = 0;
  const recall = () => w.command({ type: 'recall' });
  assert.ok(recall().ok);
  advance(w, .4);
  assert.ok(w.command({ type: 'move', x: 2, y: 0 }).ok);
  assert.deepEqual(recall(), { ok: false, message: '回城还有 1 秒' });
  advance(w, 17 / 30);
  assert.ok(h.x > 0);
  assert.equal(recall().ok, false);
  advance(w, 1 / 30);
  assert.ok(recall().ok);
  advance(w, 5);
  assert.deepEqual([h.x, h.y], [MAP.fountains.blue.x, MAP.fountains.blue.y]);
});

test('retreating bot observes the same recall cooldown after interruption', () => {
  const w = fixture(), bot = enemy(w);
  bot.x = bot.y = 0;
  bot._retreating = true;
  w._buildGrid();
  w._thinkHero(bot, 'normal');
  assert.equal(bot.recallTimer, 5);
  w._cancelRecall(bot);
  w._thinkHero(bot, 'normal');
  assert.equal(bot.recallTimer, 0);
  advance(w, 1);
  w._thinkHero(bot, 'normal');
  advance(w, 5);
  assert.deepEqual([bot.x, bot.y], [MAP.fountains.red.x, MAP.fountains.red.y]);
});

test('dead hero cannot cast, move, heal or flash, but can buy and respawns', () => {
  const w = fixture(), h = w.player; w._kill(h, null);
  for (const command of [{ type: 'cast', slot: 0 }, { type: 'move', x: 0, y: 0 }, { type: 'heal' }, { type: 'flash', x: 0, y: 0 }]) assert.equal(w.command(command).ok, false);
  h.gold = 50;
  assert.equal(w.command({ type: 'purchase', itemId: 'boots' }).ok, false);
  h.gold = 250; assert.equal(w.command({ type: 'purchase', itemId: 'boots' }).ok, true);
  h.gold = 5000; assert.equal(w.command({ type: 'purchase', itemId: 'guardian_plate' }).ok, true); assert.equal(h.hp, 0);
  advance(w, 7.6); assert.equal(h.alive, true); assert.equal(h.hp, h.maxHp);
});

test('slow affects normal heroes and direct movement collides with terrain', () => {
  const w = fixture(), h = w.player; h.x = -5; h.y = 5; w.input.x = 1; h.slowTimer = 5; h.slowAmount = .5;
  advance(w, 1); assert.ok(Math.abs(h.x - (-5 + 5.5 * .5)) < .02);
  h.x = -39; h.y = 0; h.slowTimer = 0; w.input.x = -1; advance(w, 1); assert.ok(h.x > -41 && -39 - h.x < 2, `hero crossed rock wall at ${h.x}`);
});

test('waves start at ten seconds and repeat every thirty seconds', () => {
  const w = fixture({ noSpawns: false }); advance(w, 9.9); assert.equal(w.wave, 0);
  advance(w, .1); assert.equal(w.wave, 1); advance(w, 1.3); assert.equal(w.entities.filter(e => e.type === 'minion').length, 18);
  advance(w, 28.7); assert.equal(w.wave, 2);
});

test('paused match freezes gold, movement and cooldowns', () => {
  const w = fixture(), h = w.player; w.paused = true; h.cooldowns[0] = 5; w.input.x = 1;
  const before = [w.time, h.gold, h.x, h.cooldowns[0]]; advance(w, 3); assert.deepEqual([w.time, h.gold, h.x, h.cooldowns[0]], before);
});

test('seeded full simulation repeats and keeps finite bounded state', () => {
  const run = () => {
    const w = new World({ heroId: 'mage', seed: 1122, demo: true }); let peak = 0;
    for (let i = 0; i < 30 * 570; i++) {
      w.step(1 / 30); peak = Math.max(peak, w.entities.length);
      if (w.time >= 180 && w.score.blue + w.score.red > 0) break;
    }
    assert.ok(peak < 500); assert.ok(w.events.length <= 200); assert.ok(w.effects.length <= 400);
    for (const e of w.entities) assert.ok([e.x, e.y, e.hp, e.mp].every(Number.isFinite));
    assert.ok(w.entities.some(e => e.type === 'hero' && e.level > 1)); assert.ok(w.score.blue + w.score.red > 0);
    return JSON.stringify({ score: w.score, entities: w.entities.map(e => [e.id, e.x, e.y, e.hp, e.level, e.gold]), events: w.events });
  };
  assert.equal(run(), run());
});


test('all fifteen hero abilities execute without nonfinite state', () => {
  for (const def of HEROES) for (const slot of [0, 1, 2]) {
    const w = fixture({ heroId: def.id }), h = w.player, target = enemy(w);
    w._gainXp(h, 100000); h.mp = h.maxMp; target.hp = target.maxHp = 1000000; target._buyTimer = Infinity;
    colocate(w, h, target, 0, 0, 3, 0);
    const mana = h.mp; const result = w.command({ type: 'cast', slot, x: target.x, y: target.y });
    assert.equal(result.ok, true, `${def.id}/${slot}: ${result.message}`);
    assert.ok(h.mp < mana); assert.ok(h.cooldowns[slot] > 0);
    advance(w, 3.5);
    for (const e of w.entities) assert.ok([e.x, e.y, e.hp, e.mp].every(Number.isFinite), `${def.id}/${slot}`);
    if (!(def.id === 'marksman' && slot === 1)) assert.ok(target.hp < target.maxHp || h.shield > 0, `${def.id}/${slot} did not affect its target`);
  }
});

test('Li Guang gains stacks on impact including last hits, with bonus damage only after five', () => {
  const w = fixture({ heroId: 'marksman' }), h = w.player, target = enemy(w);
  colocate(w, h, target, 0, 0, 2, 0);
  target.armor = 0; target.hp = target.maxHp = 10000;
  h.critChance = 0;
  const shoot = unit => {
    h.attackTimer = 0;
    assert.ok(w._basicAttack(h, unit));
    assert.ok(h._basicWindup);
    w.time = h._basicWindup.at;
    w._advanceBasicWindup(h);
    const before = unit.hp;
    w.time += .1; w._processPending();
    return before - unit.hp;
  };
  for (let hit = 1; hit <= 5; hit++) {
    assert.equal(shoot(target), h.ad);
    assert.equal(h._passiveStacks, hit);
  }
  assert.equal(shoot(target), h.ad + 20 + 4 * h.level);
  assert.equal(h._passiveStacks, 5);
  w.time = h._passiveUntil - .05; // The stack expires while the arrow is in flight.
  assert.equal(shoot(target), h.ad);
  assert.equal(h._passiveStacks, 1);
  target.hp = 1;
  assert.equal(shoot(target), 1);
  assert.equal(h._passiveStacks, 2);
  const building = tower(w, 'red', 'mid', 1);
  h.x = building.x - 1; h.y = building.y;
  building.visibleTo.blue = true;
  h._critUntil = w.time + 4;
  shoot(building);
  assert.equal(h._passiveStacks, 3);
  assert.ok(h._critUntil > w.time, 'buildings preserve the empowered arrow');
  w._kill(h, null);
  assert.equal(h._passiveStacks, 0);
  assert.equal(h._critUntil, 0);
});

test('short aim gives a full roll and flash; landing grants the roll buffs', () => {
  const w = fixture({ heroId: 'marksman' }), h = w.player;
  h.x = h.y = 0; h.skillLevels[1] = 1;
  assert.ok(w.command({ type: 'cast', slot: 1, x: .2, y: 0 }).ok);
  w.step(1/30);
  assert.ok(Math.abs(h.x - 26/30) < 1e-8);
  assert.equal(h._critUntil, 0);
  advance(w, 5/30);
  assert.equal(h.x, 5);
  assert.equal(h.hasteTimer, 2);
  assert.equal(h._critUntil, w.time + 4);
  assert.ok(w.command({ type: 'flash', x: 4.9, y: 0 }).ok);
  assert.ok(Math.abs(h.x) < 1e-8);
  assert.equal(h.flashCooldown, 110);
  assert.equal(h.invulnerableTimer, 0);
});

test('one attack order sustains Li Guang’s combo and the sixth impact changes both HP and damage text', () => {
  const w = fixture({ heroId: 'marksman' }), h = w.player, t = enemy(w);
  colocate(w, h, t);
  t.hpRegen = 0;
  t._buyTimer = Infinity;
  assert.ok(w.command({ type: 'attack', targetId: t.id }).ok);
  const hits = [];
  for (let frame = 0; frame < 210 && hits.length < 7; frame++) {
    const before = t.hp;
    w.step(1 / 30);
    if (before > t.hp) {
      const damage = before - t.hp;
      const text = w.effects.filter(e => e.kind === 'text').at(-1);
      assert.equal(text.text, String(Math.round(damage)));
      hits.push(damage);
    }
  }
  const reduction = 600 / (600 + t.armor);
  assert.equal(hits.length, 7);
  hits.forEach((damage, i) => {
    const expected = (h.ad + (i >= 5 ? 20 + 4 * h.level : 0)) * reduction;
    assert.ok(Math.abs(damage - expected) < 1e-8);
  });
  assert.ok(hits[5] > hits[4]);
});

for (const hero of HEROES) {
  test(hero.name + ' flashes five units along held input, then auto-aims when idle', () => {
    const w = fixture({ heroId: hero.id }), h = w.player, t = enemy(w);
    colocate(w, h, t, 0, 0, 2, 0);
    w.input = { x: -.3, y: -.4 };
    assert.ok(w.command({ type: 'flash', x: t.x, y: t.y }).ok);
    assert.ok(Math.hypot(h.x + 3, h.y + 4) < 1e-8);
    assert.equal(h.flashCooldown, 110);
    assert.equal(h.invulnerableTimer, 0);
    assert.equal(w.command({ type: 'flash' }).ok, false);
    w.input = { x: 0, y: 0 };
    h.x = h.y = h.flashCooldown = 0;
    assert.ok(w.command({ type: 'flash' }).ok);
    assert.ok(Math.hypot(h.x - 5, h.y) < 1e-8);
    t.visibleTo.blue = false;
    h.x = h.y = h.flashCooldown = 0;
    h.facing = Math.PI / 2;
    assert.ok(w.command({ type: 'flash' }).ok);
    assert.ok(Math.hypot(h.x, h.y - 5) < 1e-8);
  });
}

test('flash corrects a blocked endpoint and map edge, preserving cooldown when no legal landing exists', () => {
  for (const hero of HEROES) {
    const w = fixture({ heroId: hero.id }), h = w.player;
    h.x = -41.45; h.y = 35; w.input.x = -1;
    assert.equal(w._offset({ ...h, x: -46.45, y: 35 }, 0, 0), false, 'requested endpoint is blocked');
    assert.ok(w.command({ type: 'flash' }).ok);
    // GAP-100/234: nearestFree corrects the requested endpoint, not the travel distance.
    assert.deepEqual([h.x, h.y], hero.id === 'tank' ? [-46.45, 35.75] : [-46.95, 35.5]);
    assert.ok(w._offset({ ...h }, 0, 0), 'corrected endpoint clears terrain and structures');
    assert.equal(h.flashCooldown, 110);
    h.x = -MAP.bound + Math.min(.7, h.radius); h.y = h.flashCooldown = 0;
    assert.equal(w.command({ type: 'flash' }).ok, true);
    assert.equal(h.x, -MAP.bound + Math.min(.8, h.radius));
    assert.ok(Math.abs(h.y) < 1e-8);
    assert.ok(w._offset({ ...h }, 0, 0), 'projected boundary is legal');
    assert.equal(h.flashCooldown, 110);
    // Synthetic sealed search: the blocker covers every candidate within the 24-unit search.
    h.x = h.y = h.flashCooldown = 0;
    w._buildings = [{ alive: true, x: 0, y: 0, radius: 30 }];
    assert.equal(w.command({ type: 'flash' }).ok, false);
    assert.deepEqual([h.x, h.y], [0, 0]);
    assert.equal(h.flashCooldown, 0);
  }
});

for (const [id, slot] of [['tank', 0], ['tank', 2], ['fighter', 1], ['marksman', 1], ['assassin', 0]]) {
  test(id + '/' + slot + ' follows escape input and quick-casts toward the nearest enemy when idle', () => {
    for (const held of [true, false]) {
      const w = fixture({ heroId: id }), h = w.player, t = enemy(w);
      h.skillLevels[slot] = 1;
      colocate(w, h, t, 0, 0, 3, id === 'tank' && slot === 0 ? .5 : 0);
      h.facing = Math.PI;
      w.input.x = held ? -1 : 0;
      const aim = held ? { x: t.x, y: t.y } : {};
      assert.ok(w.command({ type: 'cast', slot, ...aim }).ok);
      w.input.x = 0;
      if (id === 'tank' && slot === 2) {
        assert.equal(h.x, 0);
        // Clear the landing point so body separation cannot shift the caster.
        // The quick cast must retain the original target even as it moves away.
        t.x = 6;
        for (let i = 0; i < 13; i++) w.step(.05); // 0.65s to land
        if (!held) assert.equal(h.x, 3);
      }
      if (id === 'marksman') advance(w, 6/30);
      if (h._dash) advance(w, .4);
      const range = HEROES.find(hero => hero.id === id).skills[slot].range;
      if (held) assert.ok(Math.hypot(h.x + range, h.y) < 1e-8);
      else if (id === 'tank' && slot === 0) {
        assert.ok(h.x > 0 && h.x < t.x && t.stunTimer > 0);
        assert.ok(Math.abs(h.y - h.x * t.y / t.x) < 1e-8);
      } else assert.ok(h.x > 2.9 && Math.abs(h.y - h.x * t.y / t.x) < 1e-8);
    }
  });
}

test('tank charge stays on its axis at an off-centre impact; assassin finisher requires a hero along the held direction', () => {
  const w = fixture({ heroId: 'tank' }), h = w.player;
  colocate(w, h, enemy(w), 0, 0, 3, .6);
  w.input.x = 1;
  assert.ok(w.command({ type: 'cast', slot: 0 }).ok);
  w.input.x = 0;
  advance(w, .2);
  assert.ok(h.x > 0 && h.x < 3 && enemy(w).stunTimer > 0); assert.equal(h.y, 0);
  const a = fixture({ heroId: 'assassin' }), attacker = a.player, t = enemy(a);
  colocate(a, attacker, t);
  attacker.skillLevels[2] = 1; a.input.x = -1;
  assert.equal(a.command({ type: 'cast', slot: 2, x: t.x, y: t.y }).ok, false);
  assert.equal(attacker.x, 0); assert.equal(attacker.cooldowns[2], 0);
  colocate(a, attacker, t, 0, 0, -4, 0);
  assert.ok(a.command({ type: 'cast', slot: 2, x: 2, y: 0 }).ok);
  assert.equal(attacker.x, 0);
  a.input.x = 0;
  advance(a, .4);
  const landingDist = Math.hypot(attacker.x - t.x, attacker.y - t.y);
  assert.ok(landingDist >= 1.3 && landingDist <= 1.6);
});

test('battle keyboard and two-finger skill buttons use input at press time', async t => {
  const { serveDist, launch, openGame, startFrozen } = await import('./browser-harness.mjs');
  const { browser, skip } = await launch();
  if (skip) return t.skip(skip);
  const server = await serveDist();
  try {
    const { page, errors } = await openGame(browser, server.url, { width: 844, height: 390, touch: true, query: '?renderer=2d' });
    await startFrozen(page, {
      heroId: 'fighter',
      beforeAdvance: () => page.locator('#match-loading').waitFor({ state: 'hidden', timeout: 7000 })
    });
    const reset = () => page.evaluate(() => {
      const w = window.__starfall.world, h = w.player;
      h.x = h.y = 0; h.facing = Math.PI; h.skillLevels[1] = 1;
      h.cooldowns[1] = h.flashCooldown = h._castingUntil = 0; h.mp = h.maxMp;
      const target = w.entities.find(e => e.type === 'hero' && e.team === 'red');
      target.x = 2; target.y = 0; target.visibleTo.blue = true;
      w._buildGrid();
    });
    const x = () => page.evaluate(() => {
      const w = window.__starfall.world;
      for (let i = 0; i < 5 && w.player._dash; i++) w.step(.05);
      return w.player.x;
    });
    for (const key of ['ArrowLeft', 'a']) {
      await reset();
      await page.keyboard.down(key);
      await page.keyboard.press('e'); await page.keyboard.press('e');
      assert.ok(Math.abs(await x() + 5.5) < 1e-8);
      await page.keyboard.up(key);
      await reset();
      await page.keyboard.press('f');
      assert.equal(await x(), 5);
    }
    await reset();
    const result = await page.evaluate(() => {
      const stick = document.querySelector('#joystick'), skill = document.querySelector('[data-skill="1"].sk-skill');
      const rect = stick.getBoundingClientRect(), cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
      const send = (el, type, id, x, y) => el.dispatchEvent(new PointerEvent(type, {
        bubbles: true, cancelable: true, pointerType: 'touch', pointerId: id, clientX: x, clientY: y
      }));
      send(stick, 'pointerdown', 21, cx - rect.width * .4, cy);
      send(skill, 'pointerdown', 22, 10, 10);
      send(stick, 'pointerup', 21, cx, cy);
      send(skill, 'pointerup', 22, 10, 10);
      const w = window.__starfall.world;
      for (let i = 0; i < 5; i++) w.step(.05);
      return w.player.x;
    });
    assert.ok(Math.abs(result + 5.5) < 1e-8);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await server.close(); }
});

function strike(w, target) {
  const h = w.player;
  colocate(w, h, target, target.x - 1, target.y, target.x, target.y);
  h.attackTimer = 0;
  const hp = target.hp;
  assert.ok(w._basicAttack(h, target));
  assert.ok(h._basicWindup);
  w.time = h._basicWindup.at;
  w._advanceBasicWindup(h);
  return hp - target.hp;
}

test('Fan Kuai counts last hits, preserves charges on towers and slows on the third unit hit', () => {
  const w = fixture({ heroId: 'tank' }), h = w.player, t = enemy(w);
  h.critChance = 0;
  t.armor = 0; t.mr = 600;
  w._spawnMinion({ variant: 'melee', team: 'red', lane: 'mid', x: 0, y: 0 });
  const minion = w.entities.at(-1);
  minion.hp = 1;
  assert.equal(strike(w, minion), 1);
  assert.equal(strike(w, t), h.ad);
  strike(w, tower(w, 'red', 'mid', 1));
  w.time += 30;
  assert.equal(strike(w, t), h.ad + h.maxHp * .04 / 2);
  assert.equal(w._moveSpeed(t), t.speed * .7);
  w.time += 1;
  assert.equal(w._moveSpeed(t), t.speed);
  assert.equal(strike(w, t), h.ad);
  w._kill(h, null);
  assert.equal(h._passiveHits, 0);
});

test('Cheng Yaojin keeps the heavy axe on towers and heals on its first eligible hit within four seconds', () => {
  const w = fixture({ heroId: 'fighter' }), h = w.player, t = enemy(w);
  h.hp = 1000; h.critChance = 0; t.armor = 0;
  const cast = () => {
    h.cooldowns[0] = 0;
    assert.ok(w.command({ type: 'cast', slot: 0, x: h.x + 2, y: h.y }).ok);
  };
  cast();
  w.time += 1;
  strike(w, tower(w, 'red', 'mid', 1));
  assert.equal(h.hp, 1000);
  assert.equal(strike(w, t), h.ad + 80 + h.ad * .5);
  assert.equal(h.hp, 1000 + h.maxHp * .05);
  assert.equal(strike(w, t), h.ad);
  cast();
  w.time += 4;
  assert.equal(strike(w, t), h.ad);
  assert.equal(h.hp, 1000 + h.maxHp * .05);
});

test('Wang Zhaojun refreshes marks on skill hits, bursts at three, and respects expiry and epic stun immunity', () => {
  const w = fixture(), h = w.player, t = enemy(w);
  const spell = unit => {
    colocate(w, h, unit, 0, 0, 2, 0);
    h.cooldowns[0] = 0; h.mp = h.maxMp;
    const hp = unit.hp;
    assert.ok(w.command({ type: 'cast', slot: 0, x: 2, y: 0 }).ok);
    assert.equal(unit.hp, hp);
    for (let i = 0; i < 4; i++) w.step(.05);
    return hp - unit.hp;
  };
  t.hp = t.maxHp = 10000; t.mr = 0;
  // Keep the exact-damage fixture stable across the added simulation ticks.
  t.hpRegen = 0; t._buyTimer = Infinity;
  const base = spell(t);
  w.time += 4;
  assert.equal(spell(t), base);
  w.time += 5;
  assert.equal(spell(t), base);
  w.time += 4;
  assert.equal(spell(t), base);
  w.time += 4;
  assert.equal(spell(t), base + 600);
  // The impact step also decrements the freshly applied stun by .05s.
  assert.equal(t.stunTimer + .05, .75);
  w.entities = w.entities.filter(e => e !== t);
  for (const variant of ['abyss_drake', 'star_colossus']) {
    w._spawnCamp(w._camps.find(c => c.variant === variant));
    const epic = w.entities.at(-1);
    epic.mr = 0;
    // Colocate inside the leash, keep combat active, and suppress unrelated attacks.
    epic._home = { x: 2, y: 0 }; epic._campHome = { ...epic._home };
    epic.targetId = h.id; epic.attackTimer = Infinity;
    for (const expected of [base, base, base + 300]) {
      w.time += 1;
      assert.equal(spell(epic), expected);
    }
    assert.equal(epic.stunTimer, 0);
    w.entities = w.entities.filter(e => e !== epic);
  }
});

test('Jing Ke excludes structures, combines monster and low-health bonuses and refreshes on assist or kill', () => {
  const w = fixture({ heroId: 'assassin' }), h = w.player, t = enemy(w);
  const building = tower(w, 'red', 'mid', 1);
  const hit = unit => w._damage(h, unit, 100, 'true');
  const towerDamage = hit(building);
  building.hp = building.maxHp * .3;
  assert.equal(hit(building), towerDamage);
  w._spawnCamp(w._camps[0]);
  const monster = w.entities.at(-1);
  monster.hp = monster.maxHp * .4;
  assert.equal(hit(monster), 125);
  assert.equal(hit(monster), 147.5);
  w._gainXp(h, 100000);
  const ally = w.entities.find(e => e.team === h.team && e.type === 'hero' && e !== h);
  for (const killer of [ally, h]) {
    const victim = w.entities.find(e => e.team === t.team && e.type === 'hero' && e.alive);
    h.cooldowns = [5, 6, 7]; h.hp = 1000;
    hit(victim);
    w._damage(killer, victim, 100000, 'true');
    assert.deepEqual(h.cooldowns, [0, 0, 7]);
    assert.equal(h.hp, 1000 + h.maxHp * .08);
    const shadows = w.effects.filter(fx => fx.shadow && fx.followId === h.id);
    assert.equal(shadows.length, 1);
    assert.equal(shadows[0].life, 3);
    w._advanceEffects(1);
  }
  w._advanceEffects(2);
  assert.ok(!w.effects.some(fx => fx.shadow));
});

test('a breached lane adds a super minion while keeping both melee minions and the siege unit', () => {
  const w = fixture({ noSpawns: false });
  for (const tier of [1, 2, 3]) w._damage(w.player, tower(w, 'red', 'mid', tier), 1e6, 'true');
  assert.equal(tower(w, 'red', 'mid', 3).hp, 0);
  w.wave = 2;
  w.nextWave = 70;
  w.time = 69.95;
  advance(w, 2.6);
  const lineup = (team, lane) => w.entities.filter(e => e.type === 'minion' && e.team === team && e.lane === lane).map(e => e.variant);
  assert.deepEqual(lineup('blue', 'mid'), ['melee', 'melee', 'super', 'ranged', 'siege']);
  assert.deepEqual(lineup('red', 'mid'), ['melee', 'melee', 'ranged', 'siege']);
  assert.deepEqual(lineup('blue', 'top'), lineup('red', 'mid'));
});

test('monster XP includes the killer and living allies within twelve units', () => {
  const w = fixture(), killer = w.player;
  const camp = w._camps.find(c => c.variant === 'mossback');
  w._spawnCamp(camp);
  const monster = w.getEntity(camp.members[0]);
  const allies = w.entities.filter(h => h.type === 'hero' && h.team === killer.team && h !== killer);
  const [near, far, dead] = allies, rival = enemy(w);
  for (const [hero, offset] of [[killer, 13], [near, 12], [far, 12.01], [dead, 0], [rival, 0]]) {
    hero.x = monster.x + offset;
    hero.y = monster.y;
  }
  dead.alive = false;
  w._buildGrid();
  w._damage(killer, monster, 1e5, 'true');
  assert.equal(monster.hp, 0);
  assert.equal(killer.xp, 77 * .7);
  assert.equal(near.xp, killer.xp);
  for (const h of [far, dead, rival]) assert.equal(h.xp, 0);
  assert.equal(killer.gold, 354);
  assert.equal(near.gold, 300);
});

test('passive income starts at ten seconds and pays whole gold with fractional carry', () => {
  const w = fixture(), h = w.player;
  advance(w, 9.9);
  assert.equal(h.gold, 300);
  advance(w, .7);
  assert.equal(h.gold, 302);
  advance(w, .2);
  assert.equal(h.gold, 303);
  assert.equal(h.goldEarned, 303);
});

test('tower bolts switch to a recent attacker unless the current hero is still attacking allies', () => {
  for (const [age, currentAlsoHit, expectSwitch] of [[2, false, true], [2.01, false, false], [1, true, false]]) {
    const w = fixture(), t = tower(w, 'blue', 'mid', 1);
    const [current, attacker] = w.entities.filter(e => e.type === 'hero' && e.team === 'red');
    colocate(w, attacker, current, t.x + 1, t.y, t.x + 3, t.y);
    current.visibleTo.blue = attacker.visibleTo.blue = true;
    t.targetId = current.id;
    w._damage(attacker, w.player, 10, 'true');
    if (currentAlsoHit) w._damage(current, w.player, 10, 'true');
    const shot = expectSwitch ? attacker : current, spared = expectSwitch ? current : attacker;
    const before = shot.hp, safeHp = spared.hp;
    w.time = age;
    w._tickStructure(t, .1);
    w.time += .21;
    w._tickStructure(t, 0);
    w.time += .2;
    w._processPending();
    assert.ok(shot.hp < before, 'expected hero takes the bolt at age ' + age);
    assert.equal(spared.hp, safeHp);
  }
});

test('tower reacquires after a tenth of a second and its bolt hits the newly aggressive hero', () => {
  const w = fixture(), t = tower(w, 'blue', 'mid', 1), hero = enemy(w);
  const minion = w._unit('minion', 'red', t.x + 1, t.y, '小兵');
  minion.variant = 'melee';
  w.entities.push(minion);
  colocate(w, hero, minion, t.x + 2, t.y, minion.x, minion.y);
  hero.visibleTo.blue = true;
  t.attackTimer = .1;
  w._tickStructure(t, .01);
  assert.equal(t.targetId, minion.id);
  w._damage(hero, w.player, 10, 'true');
  w.time += .1;
  t.attackTimer = 0;
  w._tickStructure(t, .1);
  const before = hero.hp;
  w.time += .21;
  w._tickStructure(t, 0);
  w.time += .1;
  w._processPending();
  assert.ok(hero.hp < before);
  assert.equal(minion.hp, minion.maxHp);
});

test('tower focus survives target swaps and counts each tower separately from impact to impact', () => {
  const w = fixture(), t = tower(w, 'blue', 'mid', 1), other = tower(w, 'blue', 'top', 1);
  const [a, b] = w.entities.filter(e => e.type === 'hero' && e.team === 'red');
  other.x = t.x; other.y = t.y;
  colocate(w, a, b, t.x + 2, t.y, t.x + 2, t.y);
  for (const h of [a, b]) {
    h.visibleTo.blue = true;
    h.hp = h.maxHp = 20000;
    h.armor = 0;
  }
  function hit(at, source, target) {
    w.time = at;
    source.attackTimer = 0;
    const before = target.hp;
    assert.ok(w._basicAttack(source, target));
    w.time += .21;
    w._tickStructure(source, 0);
    w.time += .1;
    w._processPending();
    return before - target.hp;
  }
  assert.equal(hit(0, t, a), t.ad);
  assert.equal(hit(1, t, b), t.ad);
  assert.equal(hit(2, t, a), t.ad * 1.25);
  assert.equal(hit(2, other, a), other.ad);
  for (const [at, multiplier] of [[3, 1.5], [4, 1.75], [5, 2], [6, 2]]) {
    assert.equal(hit(at, t, a), t.ad * multiplier);
  }
  // Fire just before the mark expires. The bolt lands after expiry.
  a.x = t.x + 8;
  w.time = 9;
  t.attackTimer = 0;
  assert.ok(w._basicAttack(t, a));
  const before = a.hp;
  w.time += .21;
  w._tickStructure(t, 0);
  w.time += .32;
  w._processPending();
  assert.equal(before - a.hp, t.ad);
});

test('a tower with no current target picks a siege minion over infantry and ignores enemy buildings', () => {
  const w = fixture(), t = tower(w, 'blue', 'mid', 1), building = tower(w, 'red', 'mid', 1);
  const infantry = w._unit('minion', 'red', t.x + 1, t.y, '近战兵');
  const siege = w._unit('minion', 'red', t.x + 4, t.y, '攻城兵');
  infantry.variant = 'melee'; siege.variant = 'siege';
  w.entities.push(infantry, siege);
  building.x = t.x + 2; building.y = t.y;
  w._buildGrid();
  w._tickStructure(t, .1);
  w.time = .21;
  w._tickStructure(t, 0);
  w.time += .2;
  w._processPending();
  assert.equal(siege.alive, false);
  assert.equal(infantry.alive, true);
  infantry.alive = false;
  t.attackTimer = 0;
  w._tickStructure(t, .2);
  w.time += .21;
  w._tickStructure(t, 0);
  w.time += .2;
  w._processPending();
  assert.equal(building.hp, building.maxHp);
});

test('attack orders without a valid target still interrupt recall', () => {
  for (const command of [{ type: 'attack' }, { type: 'attack', targetId: -42 }]) {
    const w = fixture(), h = w.player;
    h.x = h.y = 0;
    assert.ok(w.command({ type: 'recall' }).ok);
    assert.equal(w.command(command).ok, false);
    advance(w, 5.1);
    assert.deepEqual([h.x, h.y], [0, 0]);
  }
});

test('only a successful heal interrupts recall', () => {
  const w = fixture(), h = w.player;
  h.x = h.y = 0;
  h.hp = h.maxHp / 2;
  assert.ok(w.command({ type: 'recall' }).ok);
  assert.ok(w.command({ type: 'heal' }).ok);
  advance(w, 5.1);
  assert.deepEqual([h.x, h.y], [0, 0]);
  assert.ok(h.hp >= h.maxHp * .8);
  assert.ok(w.command({ type: 'recall' }).ok);
  assert.equal(w.command({ type: 'heal' }).ok, false);
  advance(w, 5.1);
  assert.deepEqual([h.x, h.y], [MAP.fountains.blue.x, MAP.fountains.blue.y]);
});

function injuredPlayer(w) {
  const h = w.player;
  h.x = h.y = 0;
  h.hp = h.mp = 100;
  // Isolate spell recovery from passive regeneration and periodic stat recalculation.
  h.hpRegen = h.manaRegen = 0;
  h._buyTimer = 10;
  return h;
}

test('heal pays exactly ten half-second ticks across different simulation step sizes', () => {
  for (const framesPerSecond of [25, 30]) {
    const w = fixture(), h = injuredPlayer(w);
    assert.ok(w.command({ type: 'heal' }).ok);
    for (let frame = 1; frame <= 6 * framesPerSecond; frame++) {
      w.step(1 / framesPerSecond);
      const ticks = Math.min(10, Math.floor(2 * frame / framesPerSecond));
      assert.ok(Math.abs(h.hp - (100 + ticks * .03 * h.maxHp)) < 1e-7, 'HP at frame ' + frame);
      assert.ok(Math.abs(h.mp - (100 + ticks * .03 * h.maxMp)) < 1e-7, 'mana at frame ' + frame);
    }
  }
});

test('heal keeps earned ticks and only hero or structure damage stops future recovery', () => {
  for (const [kind, reason, stops] of [
    ['hero', 'attack', true], ['hero', 'skill', true], ['tower', 'attack', true],
    ['core', 'attack', true], ['minion', 'attack', false], ['monster', 'attack', false],
  ]) {
    const w = fixture(), h = injuredPlayer(w);
    w._spawnMinion({ team: 'red', lane: 'mid', variant: 'melee', x: 36, y: -36 });
    w._spawnCamp(w._camps[0]);
    const source = w.entities.find(e => e.type === kind && e.team !== h.team);
    assert.ok(w.command({ type: 'heal' }).ok);
    advance(w, .6);
    assert.equal(w._damage(source, h, 10, 'true', reason), 10);
    advance(w, 4.5);
    const fraction = stops ? .03 : .30;
    assert.ok(Math.abs(h.hp - (90 + fraction * h.maxHp)) < 1e-7, kind + ' HP');
    assert.ok(Math.abs(h.mp - (100 + fraction * h.maxMp)) < 1e-7, kind + ' mana');
  }
});

test('kill events carry the assisting entity IDs, including empty lists on unassisted deaths', () => {
  const w = fixture(), [killer, ally, second, late] = w.entities.filter(e => e.type === 'hero' && e.team === 'blue');
  const [victim, solo, uncredited] = w.entities.filter(e => e.type === 'hero' && e.team === 'red');
  w._damage(late, victim, 1, 'true');
  w.time = 11;
  for (const hero of [ally, second, ally]) w._damage(hero, victim, 1, 'true');
  w._damage(killer, victim, victim.maxHp * 2, 'true');
  w._damage(killer, solo, solo.maxHp * 2, 'true');
  w._damage(null, uncredited, uncredited.maxHp * 2, 'true');
  const kills = w.events.filter(e => e.type === 'kill');
  assert.deepEqual(kills.map(e => [e.victimId, e.assists]), [
    [victim.id, [ally.id, second.id]], [solo.id, []], [uncredited.id, []],
  ]);
});
