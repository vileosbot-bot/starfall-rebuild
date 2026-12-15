import test from 'node:test';
import assert from 'node:assert/strict';
import { World, HEROES, MAP } from '../dist/sim.js';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);
const fixture = () => new World({ heroId: 'fighter', noBots: true, noSpawns: true, autoBuy: false });
const node = (x, y) => Math.round((y+58)/.5)*233 + Math.round((x+58)/.5);
function navScene(x, y) {
  const w = Object.create(World.prototype);
  Object.assign(w, { time: 0, _buildings: [], _navGrids: new Map() });
  const e = { id: 1, type: 'hero', x, y, radius: .6, alive: true, speed: 6,
    slowTimer: 0, slowAmount: 0, _path: [], _pathIndex: 0, _navAt: 0, moveTarget: null };
  return { w, e };
}

test('GAP-080: slow ceiling, movement floor and movement multiplier floor are independent', () => {
  const { w, e } = navScene(0, 0);
  e.speed = 30; e.slowTimer = 2; e.slowAmount = .99;
  close(w._moveSpeed(e), 3);
  e.speed = 6; close(w._moveSpeed(e), 1.2);
  e.speed = 30; e.slowTimer = 0; e.hasteTimer = 1; e.hasteAmount = -1;
  close(w._moveSpeed(e), 3);
  e.hasteTimer = 0; e.speed = 6.3; close(w._moveSpeed(e), 6.3);
  assert.equal(HEROES.find(h => h.id === 'fighter').stats.speed, 6.3);
});

test('GAP-081: resistance is clamped and applied before the effective slow ceiling', () => {
  const { w, e } = navScene(0, 0);
  Object.assign(e, { speed: 20, slowTimer: 1, slowAmount: .95, slowResist: .5 });
  close(w._moveSpeed(e), 20 * (1 - .95 * .5));
  e.slowResist = 2; close(w._moveSpeed(e), 20);
  e.slowResist = -.2; close(w._moveSpeed(e), 2);
  delete e.slowResist; close(w._moveSpeed(e), 2);
  e._spinUntil = 1; close(w._moveSpeed(e), 20);
});

test('GAP-086: .5 grid search can traverse a corridor requiring more than 7000 expansions', () => {
  const { w, e } = navScene(-55, -50);
  // A synthetic walkable grid isolates expansion count. The actual terrain
  // blocks the direct segment; the corridor requires over 15,000 nodes.
  const grid = new Uint8Array(233*233);
  for (let row = 0; row <= 70; row++) {
    const y = -50 + row;
    for (let x = -55; x <= 55; x += .5) grid[node(x, y)] = 1;
    if (row < 70) grid[node(row % 2 ? -55 : 55, y + .5)] = 1;
  }
  w._buildingGrid = () => grid;
  w._setGoal(e, 55, 20, true);
  assert.equal(e._navIncomplete, false);
  assert.deepEqual(e._path.at(-1), { x: 55, y: 20 });
  assert.ok(e._path.length > 1, 'must exercise A*, not the direct-line shortcut');
  close(e._navAt, .25);
});

for (const mode of ['empty', 'partial']) {
  test(`GAP-091: ${mode} plan delays automatic retry by one second beyond .25s`, () => {
    const { w, e } = navScene(20, 0);
    const grid = new Uint8Array(233*233);
    let calls = 0;
    w._buildingGrid = () => { calls++; return grid; };
    if (mode === 'partial') {
      grid[node(20, 0)] = grid[node(20.5, 0)] = grid[node(36, 0)] = 1;
    }
    w._setGoal(e, 36, 0);
    assert.equal(e._navIncomplete, true);
    assert.deepEqual(e._path, mode === 'partial' ? [{ x: 20.5, y: 0 }] : [{ x: 36, y: 0 }]);
    close(e._navAt, 1.25);
    w.time = .4;
    w._setGoal(e, 36, .8);
    assert.equal(calls, 1, 'shift cannot bypass the retry deadline');
    if (mode === 'partial') {
      w._move(e, .2);
      close(e.x, 20.5);
      assert.ok(e.moveTarget, 'retain the unfinished order at the partial endpoint');
      assert.equal(e._pathIndex, e._path.length);
    } else {
      w._walk = () => false;
      for (let i = 0; i < 8; i++) w._move(e, .05);
      assert.equal(calls, 1, 'stuck fallback cannot bypass the retry deadline');
    }
    w.time = 1.249;
    w._setGoal(e, 36, 0);
    assert.equal(calls, 1);
    w.time = 1.25;
    w._move(e, .05);
    assert.equal(calls, 2, 'movement can retry without another click');
    close(e._navAt, 2.5);
    w._stop(e);
    assert.equal(e._navIncomplete, false);
    w._setGoal(e, 21, 0, true);
    assert.equal(e._navIncomplete, false);
    close(e._navAt, 1.5);
  });
}

test('GAP-101/102: recall selects a free endpoint and resets both faction facings', () => {
  for (const team of ['blue', 'red']) for (const blocked of [false, true]) {
    const w = fixture();
    const h = w.entities.find(e => e.type === 'hero' && e.team === team);
    const base = MAP.fountains[team];
    w._buildings = blocked ? [{ ...base, radius: 1, alive: true }] : [];
    Object.assign(h, { x: 0, y: 0, facing: 1, recallTimer: .05 });
    w._setGoal(h, 1, 0, true);
    w._tickHero(h, .05);
    const d = Math.hypot(h.x-base.x, h.y-base.y);
    if (blocked) {
      assert.ok(d >= h.radius+1 && d < h.radius+1+.25, `nearest free landing: ${d}`);
    } else assert.deepEqual({ x: h.x, y: h.y }, base);
    close(h.facing, team === 'blue' ? Math.PI*.75 : -Math.PI*.25);
    assert.equal(h.recallTimer, 0);
    assert.equal(h.moveTarget, null);
    assert.ok(w.effects.some(fx => fx.kind === 'heal' && fx.x === h.x && fx.y === h.y));
  }
});

for (const type of ['tower', 'core']) {
  test(`GAP-106: ${type} rejects excess acquisition range but keeps the independent +2 windup`, () => {
    const w = fixture(), source = w.entities.find(e => e.type === type && e.team === 'red'), h = w.player;
    Object.assign(source, { x: 0, y: 0, attackTimer: 0 });
    Object.assign(h, { x: source.range+h.radius+.01, y: 0 });
    h.visibleTo.red = true;
    assert.equal(w._basicAttack(source, h), false);
    assert.equal(source.attackTimer, 0);
    h.x = source.range+h.radius;
    assert.equal(w._basicAttack(source, h), true);
    const at = source._basicWindup.at;
    h.x += 2;
    w.time = at;
    assert.equal(w._advanceBasicWindup(source), true);
    assert.ok(w._pending.some(j => j.sourceId === source.id && j.targetId === h.id));
    source.attackTimer = 0;
    h.x = source.range+h.radius;
    assert.ok(w._basicAttack(source, h));
    h.x += 2.01;
    assert.equal(w._advanceBasicWindup(source), false);
    assert.equal(source._basicWindup, null);
  });
}

test('GAP-108: core recovery starts at exactly 8 seconds, not earlier', () => {
  const w = fixture();
  const c = w.entities.find(e => e.type === 'core');
  c.hp = c.maxHp - 100; c.lastHitTime = 10;
  const before = c.hp;
  w.time = 17.999; w._tickStructure(c, .05); close(c.hp, before);
  w.time = 18; w._tickStructure(c, .05); close(c.hp, before + 2);
  w.time = 18.05; w._tickStructure(c, .05); close(c.hp, before + 4);
  c.hp = c.maxHp - 1; w._tickStructure(c, .05); close(c.hp, c.maxHp);
});

test('GAP-200: hidden-only ghost HP uses current effective HP divided by the floored HP ratio', () => {
  const w = fixture(), h = w.player;
  const foe = w.entities.find(e => e.type === 'hero' && e.team === 'red');
  // Isolate one ghost near its fountain; no towers, waves or visible enemies.
  w.entities = [h, foe]; w._buildings = [];
  Object.assign(h, { x: 30, y: -30 });
  foe.visibleTo.blue = false;
  h.skillLevels = [0, 0, 0];
  w._buildGrid();
  const adv = (ratio, shield) => {
    h.hp = h.maxHp * ratio; h.shield = shield;
    return w._sense(h, { reaction: 0, awareness: 1 }).adv;
  };
  const base = adv(1, 0);
  // With one ghost and fixed output, effective current HP cancels from the
  // power ratio. The .3 divisor floor binds below 30%, even with shields.
  close(adv(.2, 0), base*Math.sqrt(.3));
  close(adv(.3, 0), base*Math.sqrt(.3));
  close(adv(.6, 0), base*Math.sqrt(.6));
  close(adv(.2, 500), base*Math.sqrt(.3));
  close(adv(.6, 500), base*Math.sqrt(.6));
});
