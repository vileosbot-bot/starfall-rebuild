import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../dist/sim.js';
import { SAVE_SLOTS, SAVE_SLOT_VERSION, saveSlotKey, readSaveSlot, writeSaveSlot, loadSaveSlot, deleteSaveSlot } from '../dist/hud.js';

class MemoryStorage {
  constructor() { this.data = new Map(); this.quota = false; }
  getItem(k) { return this.data.get(k) ?? null; }
  setItem(k, v) {
    if (this.quota) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' });
    this.data.set(k, String(v));
  }
  removeItem(k) { this.data.delete(k); }
}
const settings = { masterVolume: .7, sfxVolume: .8, musicVolume: .3, music: true, muted: true,
  quality: 'low', showFps: true, cameraShake: false, autoBuy: false, tutorial: true, objectiveHints: false };
const tutorial = { step: 2, start: { x: 1, y: 2 }, visible: true };
const timestamp = 1797163200000;

test('save slots: exactly five independent versioned slots, overwrite and delete', () => {
  const store = new MemoryStorage(), world = new World({ heroId: 'mage', seed: 8 });
  world.paused = true;
  world.command({ type: 'autoBuy', enabled: false });
  assert.deepEqual(SAVE_SLOTS, [1, 2, 3, 4, 5]);
  assert.throws(() => saveSlotKey(0), RangeError);
  assert.throws(() => saveSlotKey(6), RangeError);
  assert.equal(saveSlotKey(1), `sf-rebuild-save-v${SAVE_SLOT_VERSION}-1`);
  for (const slot of SAVE_SLOTS) {
    assert.equal(readSaveSlot(store, slot).status, 'empty');
    const meta = writeSaveSlot(store, slot, world, settings, tutorial, timestamp + slot);
    assert.deepEqual(meta, { heroId: 'mage', level: 1, time: 0, kills: 0, deaths: 0, assists: 0, savedAt: timestamp + slot });
  }
  const restored = loadSaveSlot(store, 3);
  assert.deepEqual(restored.world.serialize(), world.serialize());
  assert.deepEqual(restored.settings, settings);
  assert.deepEqual(restored.tutorial, tutorial);
  const raw2 = store.getItem(saveSlotKey(2));
  world.paused = false; world.step(1 / 30); world.paused = true;
  writeSaveSlot(store, 1, world, settings, tutorial, timestamp + 10);
  assert.equal(readSaveSlot(store, 1).meta.time, world.time);
  assert.equal(store.getItem(saveSlotKey(2)), raw2);
  deleteSaveSlot(store, 1);
  assert.equal(readSaveSlot(store, 1).status, 'empty');
  assert.equal(readSaveSlot(store, 2).status, 'valid');
  assert.throws(() => loadSaveSlot(store, 1), /为空/);
});

test('save slots: malformed/old/checksum-invalid records cannot load', () => {
  const store = new MemoryStorage(), world = new World(), key = saveSlotKey(1);
  store.setItem(key, '{bad json');
  assert.equal(readSaveSlot(store, 1).status, 'invalid');
  assert.throws(() => loadSaveSlot(store, 1), /损坏/);
  store.setItem(key, JSON.stringify({ version: SAVE_SLOT_VERSION - 1 }));
  assert.throws(() => loadSaveSlot(store, 1), /版本/);
  writeSaveSlot(store, 1, world, settings, tutorial, timestamp);
  const record = JSON.parse(store.getItem(key));
  record.payload.meta.level++;
  store.setItem(key, JSON.stringify(record));
  assert.equal(readSaveSlot(store, 1).status, 'invalid');
  assert.throws(() => loadSaveSlot(store, 1), /损坏/);
  assert.equal(readSaveSlot(null, 1).status, 'unavailable');
});

test('save slots: quota failure does not erase an existing slot', () => {
  const store = new MemoryStorage(), world = new World(), key = saveSlotKey(1);
  writeSaveSlot(store, 1, world, settings, tutorial, timestamp);
  const before = store.getItem(key);
  store.quota = true;
  assert.throws(() => writeSaveSlot(store, 1, world, settings, tutorial, timestamp + 1), { name: 'QuotaExceededError' });
  assert.equal(store.getItem(key), before);
  assert.equal(readSaveSlot(store, 1).status, 'valid');
  assert.throws(() => writeSaveSlot(store, 2, world, settings, tutorial, timestamp), { name: 'QuotaExceededError' });
  assert.equal(readSaveSlot(store, 2).status, 'empty');
});
