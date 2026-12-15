import test from 'node:test';
import assert from 'node:assert/strict';
import { World, MAP } from '../dist/sim.js';

const scene = (options = {}) => new World({ noBots: true, noSpawns: true, autoBuy: false, heroId: 'tank', ...options });

function play({ anchor = MAP.fountains.blue, mode = 'defend', hero = {}, view = {}, targeted = false } = {}) {
  const w = scene();
  const h = w.entities.find(e => e.type === 'hero' && e.team === 'blue' && !e.isPlayer);
  Object.assign(h, { x: 54, y: -54, recallTimer: 0, recallCooldown: 0, moveTarget: null,
    _dmgRate: 0, stunTimer: 0, _roll: null, _castingUntil: 0, ...hero });
  const foe = w.entities.find(e => e.type === 'tower' && e.team === 'red');
  const state = { foe, foeHeroes: 0, threatMinions: 0 };
  const sense = { adv: 1, foes: [], minions: [], alliedMinions: [], friends: [],
    foeStruct: null, outnumbered: false, close: [], ...view };
  if (targeted) sense.minions.push({ x: 0, y: 0, targetId: h.id });
  const profile = { harass: .5, lastHitError: .1, lastHitSkip: 0 };
  w.wave = 2;
  w._laneAnchor = () => anchor;
  w._playLane(h,state,mode,sense,profile);
  return h;
}

function recalled(h) {
  assert.equal(h.recallTimer, 5);
  assert.equal(h.recallCooldown, 1);
  assert.equal(h.moveTarget, null);
}

test('远处回防时停步回城', () => recalled(play({ hero: { moveTarget: { x: 0, y: 0 } } })));

for (const [name, options] of [
  ['距离恰 60', { hero: { x: 6, y: 54 } }],
  ['泉水恰近 35', { anchor: { x: -28, y: 54 }, hero: { x: 33, y: 54 } }],
  ['推进模式', { mode: 'push' }],
  ['距离恰 17', { hero: { x: -37, y: 54 } }],
  ['敌方英雄距离 14', { view: { foes: [{ x: 40, y: -54 }] } }],
  ['建筑距离恰为 range + .4', { view: { foeStruct: { x: 54, y: -45, range: 8.6 } } }],
  ['正在受伤', { hero: { _dmgRate: .1 } }],
  ['远处小兵锁定本人', { targeted: true }],
  ['小兵距离 7', { view: { minions: [{ x: 47, y: -54, targetId: null }] } }],
  ['回城冷却', { hero: { recallCooldown: .1 } }],
  ['眩晕', { hero: { stunTimer: .1 } }],
  ['位移', { hero: { _roll: {} } }],
  ['施法锁', { hero: { _castingUntil: 1 } }],
]) {
  test(name + '时走向锚点', () => {
    const h = play(options);
    assert.equal(h.recallTimer, 0);
    // GAP-519: travel keeps the final anchor as trip; movement targets the
    // currently selected route point (or the trip itself if safePath fails).
    assert.deepEqual(h._trip, options.anchor ?? MAP.fountains.blue);
    assert.equal(h._routeAt, 0);
    assert.deepEqual(h.moveTarget, h._route?.[h._routeIdx] ?? h._trip);
  });
}

test('建筑距离 9 超出 8.5 + .4，允许回城', () => {
  recalled(play({ view: { foeStruct: { x: 54, y: -45, range: 8.5 } } }));
});
test('敌方英雄距离 14.01、小兵距离 7.01 时允许回城', () => {
  recalled(play({ view: { foes: [{ x: 39.99, y: -54 }], minions: [{ x: 46.99, y: -54, targetId: null }] } }));
});
test('保留正在进行的回城', () => {
  const h = play({ hero: { recallTimer: 3 } });
  assert.equal(h.recallTimer, 3);
  assert.equal(h.moveTarget, null);
});

function epic(epicNeed, extra = false) {
  const w = scene({ demo: true });
  w.time = 300;
  const blue = {};
  for (const h of w.entities.filter(e => e.type === 'hero')) {
    if (h.team === 'red') { h.alive = false; continue; }
    blue[h.heroId] = h;
    Object.assign(h, MAP.fountains.blue, { hp: h.maxHp });
  }
  Object.assign(blue.assassin, { x: 2, y: 0 });
  Object.assign(blue.mage, { x: 3, y: 0 });
  if (extra) {
    Object.assign(blue.fighter, { x: 4, y: 0 });
    Object.assign(blue.tank, { x: 5, y: 0 });
  }
  const brain = Object.assign(w._teams.blue, { epic: { x: 0, y: 0, alive: true }, epicNeed, epicSince: 300 });
  w._teamTick();
  return { brain, ...blue };
}

test('史诗人数不足时仅候选回退，8 秒后重试', () => {
  const { brain, assassin, mage, fighter, tank, marksman } = epic(3);
  assert.deepEqual([assassin._task, assassin._taskLane], ['jungle','mid']);
  assert.deepEqual([mage._task, mage._taskLane], ['lane','mid']);
  assert.equal(brain.epic, null);
  assert.equal(brain.epicAt, 308);
  for (const h of [fighter,tank,marksman]) assert.equal(h._task, 'push');
});
test('史诗人数恰够时保留任务', () => {
  const { brain, assassin, mage } = epic(2);
  assert.ok(brain.epic);
  for (const h of [assassin,mage]) assert.equal(h._task, 'epic');
});
test('史诗最多派 need + 1 人，其余保留推进任务', () => {
  const { assassin, mage, fighter, tank, marksman } = epic(2,true);
  for (const h of [assassin,mage,fighter]) assert.equal(h._task, 'epic');
  for (const h of [tank,marksman]) assert.equal(h._task, 'push');
});

function memory() {
  const w = scene();
  w.time = 100;
  const enemy = w.entities.find(e => e.team === 'red' && e.heroId === 'mage');
  enemy.visibleTo.blue = true;
  enemy.mp = enemy.maxMp;
  enemy.skillLevels = [1,0,0];
  const cast = () => w._cast(enemy,0,enemy.x+1,enemy.y);
  const observe = time => {
    w.time = time;
    w._observeBots('blue');
    return w._teams.blue.sight.get(enemy.id);
  };
  return { w, enemy, cast, observe };
}

function learned(last, time) {
  assert.equal(last.castStamp[0], time);
  assert.ok(Math.abs(last.readyAt[0] - (time + .9 * 6.3)) < 1e-9);
  assert.deepEqual(last.readyAt.slice(1), [0,0]);
  assert.ok(!('cd' in last));
}

test('从实际施法时刻按基础冷却推算，重复观察不变，下一次施法更新', () => {
  const { w, enemy, cast, observe } = memory();
  enemy.cdr = .3;
  assert.ok(cast().ok);
  assert.equal(enemy._castAt[0], 100);
  learned(observe(100.5), 100);
  learned(observe(101), 100);
  enemy.cooldowns[0] = 0;
  enemy._castingUntil = 0;
  w.time = 110;
  assert.ok(cast().ok);
  learned(observe(110), 110);
});

test('相邻观察间手动增加冷却不会产生施法记忆', () => {
  const { enemy, observe } = memory();
  observe(100);
  enemy.cooldowns[0] = 6.3;
  assert.equal(observe(100.5).readyAt[0], 0);
});

for (const [name, setup] of [
  ['蓝量不足', e => { e.mp = 0; }],
  ['冷却中', e => { e.cooldowns[0] = 6.3; }],
  ['未解锁', e => { e.skillLevels[0] = 0; }],
  ['眩晕', e => { e.stunTimer = .1; }],
]) {
  test(name + '施法失败不记时间', () => {
    const { enemy, cast } = memory();
    setup(enemy);
    assert.equal(cast().ok, false);
    assert.equal(enemy._castAt[0], -999);
  });
}

test('排队与位移续放尚未执行时不记时间', () => {
  const { w, enemy, cast } = memory();
  enemy._castingUntil = w.time + 1;
  assert.equal(cast().queued, true);
  assert.equal(enemy._castAt[0], -999);
  enemy._castingUntil = 0;
  enemy._roll = {};
  assert.ok(cast().ok);
  assert.equal(enemy._roll.next.type, 'cast');
  assert.equal(enemy._castAt[0], -999);
});

for (const time of [102,100.8,100.81]) {
  test('不可见时于 100 秒施法，首次可见于 ' + time + ' 秒', () => {
    const { enemy, cast, observe } = memory();
    enemy.visibleTo.blue = false;
    assert.ok(cast().ok);
    assert.equal(observe(100), undefined);
    enemy.visibleTo.blue = true;
    const last = observe(time);
    assert.equal(last.castStamp[0], 100);
    if (time === 100.8) learned(last, 100);
    else assert.equal(last.readyAt[0], 0);
  });
}

test('恰 60 秒保留，超过 60 秒或缺少时间则清理，再见时重建', () => {
  const { w, enemy, observe } = memory();
  const [other, untimed] = w.entities.filter(e => e.type === 'hero' && e.team === 'red' && e !== enemy);
  for (const e of [enemy,other,untimed]) e.visibleTo.blue = false;
  const sight = w._teams.blue.sight = new Map([
    [other.id, { time: 40 }], [enemy.id, { time: 39.99, readyAt: [45,0,0] }], [untimed.id, {}],
  ]);
  observe(100);
  assert.ok(sight.has(other.id));
  assert.ok(!sight.has(enemy.id));
  assert.ok(!sight.has(untimed.id));
  enemy.visibleTo.blue = true;
  const last = observe(101);
  assert.deepEqual(last.readyAt, [0,0,0]);
  assert.deepEqual(last.castStamp, [-999,-999,-999]);
});

test('可见旧记录补齐技能数组并删除冷却快照', () => {
  const { w, enemy, observe } = memory();
  w._teams.blue.sight = new Map([[enemy.id, { time: 100, cd: [0,0,0] }]]);
  const last = observe(100.5);
  assert.deepEqual(last.readyAt, [0,0,0]);
  assert.deepEqual(last.castStamp, [-999,-999,-999]);
  assert.ok(!('cd' in last));
});
