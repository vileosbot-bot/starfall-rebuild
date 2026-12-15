import test from 'node:test';
import assert from 'node:assert/strict';
import { HEROES, World } from '../dist/sim.js';

const skill = (h, slot) => HEROES.find(d => d.id === h.heroId).skills[slot];
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);
const advance = (w, frames) => { for (let i = 0; i < frames; i++) w.step(.05); };

function scene(heroId = 'mage', enemyCount = 0) {
  const w = new World({ heroId, noBots: true, noSpawns: true, autoBuy: false });
  const h = w.player, foes = w.entities.filter(e => e.type === 'hero' && e.team === 'red');
  Object.assign(h, { x: 0, y: 0, facing: 0, skillLevels: [1, 1, 1], _buyTimer: 10, hpRegen: 0, manaRegen: 0 });
  const enemies = foes.slice(0, enemyCount);
  for (const [i, e] of enemies.entries()) {
    Object.assign(e, { x: -5, y: -5-i*2, hpRegen: 0, _buyTimer: 10 });
    e.visibleTo.blue = true;
  }
  w.entities = [h, ...enemies]; w._buildings = []; w._buildGrid();
  return { w, h, enemies };
}
function colossus(w) {
  const camp = w._camps.find(c => c.variant === 'star_colossus');
  w._spawnCamp(camp);
  const e = w.getEntity(camp.members[0]);
  assert.equal(e.radius, 2.4);
  return e;
}

test('GAP-383: circle hits the colossus outer band but not beyond its body', () => {
  const { w, h } = scene(), e = colossus(w), hp = e.hp;
  Object.assign(e, { x: 5.2, y: 0 }); w._buildGrid();
  w._circleDamage(h, h, 3, 100, 'true');
  assert.equal(e.hp, hp-100);
  Object.assign(e, { x: 5.41, y: 0 }); w._buildGrid();
  w._circleDamage(h, h, 3, 100, 'true');
  assert.equal(e.hp, hp-100);
});

test('GAP-383: fighter fan queues and settles the colossus edge, rejects beyond it', () => {
  for (const hit of [true, false]) {
    const { w, h } = scene('fighter'), e = colossus(w), hp = e.hp;
    Object.assign(e, { x: skill(h,0).range + (hit ? 2.2 : 2.41), y: 0 });
    w._buildGrid();
    assert.ok(w._cast(h, 0, 3, 0).ok);
    assert.equal(w._pending.some(j => j.kind === 'skill_hit' && j.targetId === e.id), hit);
    assert.equal(e.hp, hp, 'windup remains delayed');
    w.time += .1; w._processPending();
    if (hit) assert.ok(e.hp < hp);
    else assert.equal(e.hp, hp);
  }
});

const node = (x,y) => Math.round((y+58)/.5)*233 + Math.round((x+58)/.5);
test('GAP-384: building clearance is capped at .8 for motion and grid nodes', () => {
  const { w, h } = scene();
  w._buildings = [{ alive: true, x: 0, y: 0, radius: 1 }];
  Object.assign(h, { x: 2, y: 0, radius: 2.4 });
  assert.equal(w._offset(h, -.15, 0), true);
  near(h.x, 1.85);
  assert.equal(w._offset(h, -.1, 0), false);
  near(h.x, 1.85);
  const grid = w._buildingGrid(h.radius);
  assert.equal(grid[node(1.5,0)], 0);
  assert.equal(grid[node(2.5,0)], 1);
  const small = scene().w;
  small._buildings = [{ alive: true, x: 0, y: 0, radius: 1.5 }];
  assert.equal(small._buildingGrid(.5)[node(2,.5)], 1, 'no extra half diagonal');
});

test('GAP-384: A* cannot cut a live building between two open grid nodes', () => {
  const { w, h } = scene();
  // Scale the same between-node obstacle to the .5-unit lattice.
  const b = { alive: true, x: .25, y: 0, radius: .08 };
  w._buildings = [b]; h.radius = .08;
  const grid = w._buildingGrid(h.radius);
  assert.equal(grid[node(0,0)], 1);
  assert.equal(grid[node(.5,0)], 1);
  w._setGoal(h, .5, 0, true);
  assert.ok(h._path.length > 1);
  let a = { x: 0, y: 0 };
  for (const p of h._path) {
    const dx = p.x-a.x, dy = p.y-a.y, len2 = dx*dx+dy*dy;
    const t = len2 ? Math.max(0, Math.min(1, ((b.x-a.x)*dx+(b.y-a.y)*dy)/len2)) : 0;
    assert.ok(Math.hypot(b.x-a.x-t*dx,b.y-a.y-t*dy) >= b.radius+h.radius-1e-8);
    a = p;
  }
  near(a.x, .5); near(a.y, 0);
});

test('GAP-390: stun interrupts a normal roll immediately and discards landing buffs/queue', () => {
  const { w, h, enemies: [e] } = scene('marksman', 1);
  assert.ok(w._cast(h, 1, 5, 0).ok);
  advance(w, 1);
  const x = h.x, y = h.y;
  assert.ok(w._flash(h, x, y+5).queued);
  w._skillHit(e, h, 0, 'magic', { stun: .01 });
  assert.equal(h._roll, null);
  assert.equal(h._pendingCast, null);
  assert.ok(h.stunTimer > 0);
  advance(w, 8);
  near(h.x, x); near(h.y, y);
  assert.equal(h.hasteTimer, 0); assert.equal(h._critUntil, 0);
  assert.equal(h.flashCooldown, 0);
  assert.ok(!w.effects.some(f => f.vfx === 'marksman_s2_land'));
});

test('GAP-390: timer-entry stun interrupts even when shorter than dt; slow does not', () => {
  const { w, h, enemies: [e] } = scene('marksman', 1);
  assert.ok(w._cast(h, 1, 5, 0).ok);
  w._skillHit(e, h, 0, 'magic', { slow: .4, slowDur: 1 });
  assert.ok(h._roll);
  h.stunTimer = .01;
  advance(w, 1);
  assert.equal(h._roll, null);
  assert.equal(h.x, 0); assert.equal(h.hasteTimer, 0);
  const tank = scene('tank', 1);
  assert.ok(tank.w._cast(tank.h, 2, 2, 0).ok);
  const leap = tank.h._leap;
  tank.w._skillHit(tank.enemies[0], tank.h, 0, 'magic', { stun: 1 });
  assert.equal(tank.h._leap, leap);
  assert.equal(tank.h.stunTimer, 0);
});

test('GAP-392: lock queues heal with no early recovery, then executes on unlock', () => {
  const { w, h } = scene();
  h._castingUntil = w.time+.2; h.hp = h.maxHp/2;
  assert.deepEqual(w.command({ type: 'heal' }), { ok: true, queued: true });
  assert.deepEqual(h._pendingCast, { type: 'heal', until: w.time+.6 });
  assert.equal(h.healCooldown, 0); assert.ok(!h._restore);
  advance(w, 3);
  assert.equal(h.healCooldown, 0); assert.ok(!h._restore);
  advance(w, 1);
  assert.equal(h.healCooldown, 60);
  assert.equal(h._pendingCast, null);
  assert.equal(h._restore.ticksLeft, 10);
  near(h._restore.nextTick, w.time+.5);
});

test('GAP-392: locked flash keeps its direction and executes only after unlock', () => {
  const { w, h } = scene();
  h._castingUntil = w.time+.2;
  assert.ok(w._flash(h, 0, -5).queued);
  advance(w, 3);
  assert.deepEqual([h.x,h.y,h.flashCooldown], [0,0,0]);
  advance(w, 1);
  near(h.x, 0); near(h.y, -5);
  assert.equal(h.flashCooldown, 110);
  assert.equal(h._pendingCast, null);
});

test('GAP-392: summoner queue expires, rejects changed cooldown and short control', () => {
  for (const action of ['heal', 'flash']) for (const mode of ['expired', 'cooldown', 'stun']) {
    const { w,h } = scene();
    h._castingUntil = mode === 'expired' ? .8 : .2;
    assert.ok(w.command({ type: action, x: 5, y: 0 }).queued);
    if (mode === 'cooldown') h[action+'Cooldown'] = 5;
    if (mode === 'stun') h.stunTimer = .01;
    advance(w, 18);
    assert.equal(h._pendingCast, null);
    assert.ok(!h._restore);
    assert.deepEqual([h.x,h.y],[0,0]);
    if (mode !== 'cooldown') assert.equal(h[action+'Cooldown'], 0);
    else assert.ok(h[action+'Cooldown'] < 5 && h[action+'Cooldown'] > 0);
  }
});

test('GAP-392: newest summoner replaces earlier skill/roll queue and preserves endpoint-relative flash', () => {
  const { w,h } = scene('marksman');
  assert.ok(w._cast(h,1,5,0).ok);
  assert.ok(w._cast(h,0,5,0).ok);
  assert.equal(h._roll.next.type, 'cast');
  assert.ok(w._healAbility(h).queued);
  assert.equal(h._roll.next, undefined);
  assert.ok(w._flash(h,0,-5).queued);
  assert.equal(h._pendingCast.type, 'flash');
  assert.equal(h.flashCooldown, 0); assert.equal(h.healCooldown, 0);
  advance(w,4);
  near(h.x,5); near(h.y,-5);
  assert.equal(h.flashCooldown,110);
  assert.equal(h.healCooldown,0);
  assert.equal(h.cooldowns[0],0);
  assert.equal(h._pendingCast,null);
});

test('GAP-474: no-input target cast chooses the in-range hero with lowest HP ratio', () => {
  const { w,h,enemies:[a,b] } = scene('assassin',2);
  Object.assign(a,{ x:2,y:0,hp:a.maxHp*.9 });
  Object.assign(b,{ x:5,y:0,hp:b.maxHp*.2 });
  w._buildGrid();
  assert.ok(w._cast(h,2).ok);
  assert.equal(w._pending.find(j => j.kind === 'assassin_ult_strike').targetId,b.id);
  const empty = scene('assassin',1);
  Object.assign(empty.enemies[0],{ x:skill(empty.h,2).range+.6,y:0 });
  empty.w._buildGrid();
  assert.equal(empty.w._cast(empty.h,2).ok,false);
  assert.equal(empty.h.cooldowns[2],0);
});

test('GAP-474: no-input cone prefers low-HP hero and direction falls back to nearest nonhero', () => {
  const { w,h,enemies:[a,b] } = scene('fighter',2);
  Object.assign(a,{x:2,y:0,hp:a.maxHp*.9});
  Object.assign(b,{x:0,y:3,hp:b.maxHp*.2});
  w._buildGrid();
  assert.ok(w._cast(h,0).ok);
  near(h.facing,Math.PI/2);
  const m = scene();
  const close = m.w._unit('minion','red',0,2,'near');
  const far = m.w._unit('minion','red',4,0,'far');
  m.w.entities.push(close,far); m.w._buildGrid();
  assert.ok(m.w._cast(m.h,0).ok);
  near(m.h.facing,Math.PI/2);
});

test('GAP-474: no-input position leads by .3s and uses .6 range when no target', () => {
  const { w,h,enemies:[e] } = scene('mage',1);
  Object.assign(e,{x:2,y:0,_vx:2,_vy:3});
  w._buildGrid();
  assert.ok(w._cast(h,1).ok);
  const job = w._pending.find(j => j.kind === 'circle');
  near(job.x,2.6); near(job.y,.9);
  const empty = scene();
  assert.ok(empty.w._cast(empty.h,1).ok);
  const fallback = empty.w._pending.find(j => j.kind === 'circle');
  near(fallback.x,skill(empty.h,1).range*.6); near(fallback.y,0);
});
