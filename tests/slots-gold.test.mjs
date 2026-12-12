import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../dist/sim.js';

const scene = () => new World({ noBots: true, noSpawns: true, autoBuy: false, heroId: 'tank' });

test('GAP-240: sell leaves a hole and purchase fills the first empty slot', () => {
  const w = scene(), h = w.player;
  assert.deepEqual(h.items, Array(6).fill(null));
  h.gold = 100000;
  assert.equal(w._purchase(h, 'sage_codex').ok, true);
  assert.equal(w._purchase(h, 'guardian_plate').ok, true);
  assert.deepEqual(h.items, ['sage_codex', 'guardian_plate', null, null, null, null]);
  assert.equal(w._sell(h, 0).ok, true);
  assert.deepEqual(h.items, [null, 'guardian_plate', null, null, null, null]);
  assert.equal(w._sell(h, 0).ok, false);
  assert.equal(w._purchase(h, 'astral_staff').ok, true);
  assert.deepEqual(h.items, ['astral_staff', 'guardian_plate', null, null, null, null]);
});

test('GAP-240: a full inventory rejects purchases but permits in-place boot upgrades', () => {
  const w = scene(), h = w.player;
  h.gold = 100000;
  const ids = ['sage_codex', 'boots', 'guardian_plate', 'astral_staff', 'thorn_mail', 'winter_scepter'];
  for (const id of ids) assert.equal(w._purchase(h, id).ok, true);
  assert.deepEqual(h.items, ids);
  assert.deepEqual(w._purchase(h, 'blood_scythe'), { ok: false, message: '装备栏已满', reason: 'full' });
  assert.equal(w._purchase(h, 'boots_guard').ok, true);
  assert.deepEqual(h.items, ['sage_codex', 'boots_guard', 'guardian_plate', 'astral_staff', 'thorn_mail', 'winter_scepter']);
});

test('GAP-241: active player gold emits an event and floating text; passive gold is silent', () => {
  const w = scene(), h = w.player, gold = h.gold, earned = h.goldEarned;
  const eventStart = w.events.length, effectStart = w.effects.length;
  w._earnGold(h, 123.4, 'lastHit');
  assert.equal(h.gold, gold + 123);
  assert.equal(h.goldEarned, earned + 123);
  const events = w.events.slice(eventStart).filter(e => e.type === 'gold');
  assert.equal(events.length, 1);
  const { unitId, amount, reason, x, y, isPlayer, text } = events[0];
  assert.deepEqual({ unitId, amount, reason, x, y, isPlayer, text },
    { unitId: h.id, amount: 123, reason: 'lastHit', x: h.x, y: h.y, isPlayer: true, text: '' });
  const texts = w.effects.slice(effectStart).filter(e => e.kind === 'text');
  assert.equal(texts.length, 1);
  assert.equal(texts[0].text, '+123');
  assert.equal(texts[0].targetId, h.id);
  assert.equal(texts[0].dtype, 'gold');
  const n = w.events.length, m = w.effects.length;
  w._earnGold(h, 5);
  assert.equal(h.gold, gold + 128);
  assert.equal(h.goldEarned, earned + 128);
  assert.equal(w.events.length, n);
  assert.equal(w.effects.length, m);
});

test('GAP-241: non-player active gold emits an event without floating text', () => {
  const w = scene(), h = w.entities.find(e => e.type === 'hero' && e.team === 'red');
  const n = w.events.length, m = w.effects.length;
  w._earnGold(h, 240, 'kill');
  const events = w.events.slice(n).filter(e => e.type === 'gold');
  assert.equal(events.length, 1);
  assert.equal(events[0].unitId, h.id);
  assert.equal(events[0].amount, 240);
  assert.equal(events[0].reason, 'kill');
  assert.equal(events[0].isPlayer, false);
  assert.equal(w.effects.length, m);
});
