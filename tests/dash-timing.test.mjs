import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../dist/sim.js';

function scene(heroId, x = 0, y = 0) {
  const w = new World({ heroId, noBots: true, noSpawns: true, autoBuy: false });
  const h = w.player, enemies = w.entities.filter(e => e.type === 'hero' && e.team === 'red');
  Object.assign(h, { x, y, skillLevels: [1, 1, 1] });
  const cast = () => {
    for (const e of enemies) { e.visibleTo.blue = true; e._revealedUntil = 1; }
    w._buildGrid();
    assert.ok(w.command({ type: 'cast', slot: heroId === 'fighter' ? 1 : 0, x: x + 10, y }).ok);
  };
  return { w, h, enemies, cast };
}
function advance(w, frames) { for (let i = 0; i < frames; i++) w.step(.05); }
function near(a, b) { assert.ok(Math.abs(a - b) < 1e-8, a + ' vs ' + b); }

for (const [id, speed, range] of [['tank', 22, 7.5], ['fighter', 24, 5.5], ['assassin', 30, 6.5]]) {
  test('GAP-097 ' + id + ' advances by speed times dt and clamps the final step', () => {
    const { w, h, cast } = scene(id);
    cast();
    assert.equal(h.x, 0);
    w.input.y = 1;
    for (let i = 1; i <= Math.ceil(range / speed * 30); i++) {
      w.step(1 / 30);
      near(h.x, Math.min(range, speed * i / 30));
      near(h.y, 0);
    }
    assert.equal(h._dash, null);
  });
}

test('GAP-097 wall at x=-46.5 stops the dash and triggers one impact', () => {
  const { w, h, cast } = scene('tank', -51, 21);
  cast();
  advance(w, 2);
  near(h.x, -48.8);
  assert.ok(h._dash);
  advance(w, 2);
  assert.equal(h._dash, null);
  const x = h.x;
  assert.ok(x > -47.5 && x <= -46.5 - Math.min(h.radius, .7));
  advance(w, 5);
  near(h.x, x);
  assert.deepEqual(w.effects.filter(f => f.vfx === 'tank_s1_impact').map(f => f.x), [x]);
});

test('GAP-098 tank stops on first hero entering mid-charge and hits nearby units once', () => {
  const { w, h, enemies: [far, close], cast } = scene('tank');
  Object.assign(far, { x: 6, y: 0 });
  Object.assign(close, { x: 4, y: 5 });
  cast();
  advance(w, 2);
  assert.equal(far.hp, far.maxHp);
  close.y = 0;
  w.step(.05);
  assert.equal(h._dash, null);
  near(h.x, 4 - 1.1 - close.radius);
  assert.ok(close.hp < close.maxHp && close.stunTimer > 0);
  assert.equal(far.hp, far.maxHp);
  advance(w, 4);
  assert.equal(w.effects.filter(f => f.vfx === 'tank_s1_impact').length, 1);
});

test('GAP-098 tank does not stop at a departed hero', () => {
  const { w, h, enemies: [e], cast } = scene('tank');
  Object.assign(e, { x: 5, y: 0 });
  cast();
  w.step(.05);
  e.y = 6;
  advance(w, 6);
  near(h.x, 7.5);
  assert.equal(e.hp, e.maxHp);
});

for (const id of ['assassin', 'fighter']) {
  test('GAP-098 ' + id + ' tracks entry and exit, pierces two heroes and hits each once', () => {
    const { w, h, enemies: [out, a, b], cast } = scene(id);
    Object.assign(out, { x: 4, y: 0 });
    Object.assign(a, { x: 4, y: 5 });
    Object.assign(b, { x: 6, y: 0 });
    cast();
    w.step(.05);
    assert.equal(out.hp, out.maxHp);
    if (id === 'assassin') near(h.cooldowns[0], 6.95);
    out.y = -5; a.y = 0;
    advance(w, 4);
    assert.equal(out.hp, out.maxHp);
    assert.ok(a.hp < a.maxHp && b.hp < b.maxHp);
    const fx = w.effects.find(f => f.kind === 'cast');
    assert.deepEqual(fx.hitPts.map(p => p.x), [4, 6]);
    if (id === 'assassin') near(h.cooldowns[0], 7 * .6 - .25);
  });
}

test('GAP-098 death clears an unfinished charge without settling impact', () => {
  const { w, h, cast } = scene('tank');
  cast();
  w.step(.05);
  w._kill(h, null);
  advance(w, 8);
  assert.equal(h._dash, null);
  assert.ok(!w.effects.some(f => f.vfx === 'tank_s1_impact'));
});

test('GAP-098 a grazing hit between frame endpoints deals the configured damage once', () => {
  const { w, h, enemies: [e], cast } = scene('assassin');
  Object.assign(e, { x: 2.25, y: 1 + e.radius - .03, armor: 0, hpRegen: 0 });
  const hp = e.hp, damage = 200 + h.ad;
  cast();
  w.step(.05);
  near(e.hp, hp);
  w.step(.05);
  near(e.hp, hp - damage);
  advance(w, 3);
  near(e.hp, hp - damage);
});

test('GAP-097 follow-up skill waits for the dash without spending mana twice', () => {
  const { w, h, cast } = scene('tank');
  cast();
  const mp = h.mp;
  assert.ok(w.command({ type: 'cast', slot: 1 }).ok);
  assert.equal(h.mp, mp);
  advance(w, 6);
  assert.equal(h.cooldowns[1], 0);
  advance(w, 2);
  near(h.x, 7.5);
  assert.ok(h.shield > 0 && h.cooldowns[1] > 0);
});

test('GAP-097 a buffered flash starts at the actual dash endpoint', () => {
  const { w, h, cast } = scene('fighter');
  cast();
  assert.ok(w.command({ type: 'flash', x: 0, y: -5 }).ok);
  assert.equal(h.flashCooldown, 0);
  advance(w, 5);
  near(h.x, 5.5);
  near(h.y, -5);
  assert.equal(h.flashCooldown, 110);
});
