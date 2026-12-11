import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, World } from '../dist/sim.js';

function scene() {
  const w = new World({ noBots: true, noSpawns: true, autoBuy: false, heroId: 'mage' });
  const h = w.player;
  // Isolate the fountain from body separation and tower/core attacks.
  for (const e of w.entities) {
    if (e.type === 'hero' && e !== h && e.team === 'red') Object.assign(e, { x: 0, y: 0 });
    if (e.type === 'tower' || e.type === 'core') e.attackTimer = 10;
  }
  Object.assign(h, MAP.fountains.red);
  w._fountainAt = .5;
  return { w, h };
}

function fountainTick(w) {
  // step() caps dt at .05; allow one extra frame for floating-point residue.
  for (let i = 0; i < 11; i++) {
    w.step(.05);
    if (w._fountainAt === .5) return;
  }
  assert.fail('fountain tick did not fire');
}

test('GAP-265: fountain damage is environmental, interrupts recall but preserves restore and combat time', () => {
  const { w, h } = scene();
  const restore = { ticksLeft: 3, nextTick: w.time + 10 };
  const lastCombat = w.time - 100;
  Object.assign(h, { _restore: restore, _lastCombat: lastCombat, recallTimer: 2 });
  fountainTick(w);
  assert.ok(Math.abs(h.hp - h.maxHp * .8) < 1e-6);
  assert.equal(h._restore, restore);
  assert.equal(h._restore.ticksLeft, 3);
  assert.equal(h._lastCombat, lastCombat);
  assert.equal(h.recallTimer, 0);
  assert.equal(h._lastAttackerId, undefined);
});

test('GAP-265: hero damage still interrupts restore and refreshes combat time', () => {
  const { w, h } = scene();
  const foe = w.entities.find(e => e.type === 'hero' && e.team === 'red');
  Object.assign(h, { _restore: { ticksLeft: 3, nextTick: w.time + 10 }, _lastCombat: w.time - 100 });
  assert.ok(w._damage(foe, h, 10, 'physical', 'attack') > 0);
  assert.equal(h._restore, null);
  assert.equal(h._lastCombat, w.time);
  assert.equal(h._lastAttackerId, foe.id);
});

test('GAP-265: a lethal fountain tick has no hero killer without recent damagers', () => {
  const { w, h } = scene();
  h.hp = h.maxHp * .1;
  const score = w.score.red;
  assert.equal(h._damagers.size, 0);
  assert.doesNotThrow(() => fountainTick(w));
  assert.equal(h.alive, false);
  assert.equal(h.hp, 0);
  assert.equal(w.score.red, score);
  const event = w.events.find(e => e.type === 'kill' && e.victimId === h.id);
  assert.ok(event);
  assert.equal(event.killerId, undefined);
  assert.deepEqual(event.assists, []);
});
