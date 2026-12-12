import test from 'node:test';
import assert from 'node:assert/strict';
import {enterLandscape, resolveDisplayTier} from '../dist/display.js';

test('mobile entry requests fullscreen before locking landscape', async () => {
  const calls = [];
  const root = {ownerDocument:{}, async requestFullscreen() { calls.push('fullscreen'); }};
  const orientation = {async lock(mode) { calls.push(mode); }};
  assert.equal(await enterLandscape(root,orientation,true),true);
  assert.deepEqual(calls,['fullscreen','landscape']);
  calls.length = 0;
  assert.equal(await enterLandscape(root,orientation,false),true);
  assert.deepEqual(calls,['fullscreen']);
});

test('unsupported or denied display APIs select the rotation fallback', async () => {
  const root = {ownerDocument:{}};
  assert.equal(await enterLandscape(root,undefined,true),false);
  let locked = false;
  const orientation = {lock() { locked = true; }};
  root.requestFullscreen = async () => { throw Error('denied'); };
  assert.equal(await enterLandscape(root,orientation,true),false);
  assert.equal(locked,false);
  root.requestFullscreen = async () => {};
  assert.equal(await enterLandscape(root,undefined,true),false);
  assert.equal(await enterLandscape(root,{lock:async () => { throw Error('unsupported'); }},true),false);
});

test('switching display tiers updates DPR, MSAA and ground detail together', () => {
  const high = {dprCap: 2, dpr: 2, msaaSamples: 4, groundDetail: 2};
  const medium = {dprCap: 1.5, dpr: 1.5, msaaSamples: 2, groundDetail: 1};
  const low = {dprCap: 1, dpr: 1, msaaSamples: 0, groundDetail: 0};
  for (const [quality, expected] of [
    ['high', high], ['medium', medium], ['low', low], ['medium', medium], ['high', high],
  ]) {
    assert.deepEqual(resolveDisplayTier(quality, 3), expected, quality);
  }
});

test('display DPR preserves native values below the cap and handles defaults', () => {
  assert.equal(resolveDisplayTier('medium', 1.25).dpr, 1.25);
  assert.equal(resolveDisplayTier('high', 1.8).dpr, 1.8);
  assert.equal(resolveDisplayTier('low', 0.75).dpr, 0.75);
  assert.equal(resolveDisplayTier('low', 0.25).dpr, 0.5);
  for (const deviceDpr of [undefined, 0, -1, NaN, Infinity]) {
    assert.equal(resolveDisplayTier('medium', deviceDpr).dpr, 1);
  }
  for (const quality of [undefined, 'unknown', 'toString']) {
    assert.deepEqual(resolveDisplayTier(quality), resolveDisplayTier('high'));
  }
});

test('MSAA can be explicitly switched between off, 2x and 4x within a tier', () => {
  for (const msaaSamples of [0, 2, 4, 2]) {
    assert.deepEqual(resolveDisplayTier('medium', 2, {msaaSamples}), {
      dprCap: 1.5, dpr: 1.5, msaaSamples, groundDetail: 1,
    });
  }
  assert.equal(resolveDisplayTier('high', 2, {msaaSamples: 0}).msaaSamples, 0);
  assert.equal(resolveDisplayTier('high', 2).msaaSamples, 4);
  for (const msaaSamples of [-1, 1, 3, 8, '2', null]) {
    assert.throws(() => resolveDisplayTier('high', 2, {msaaSamples}), RangeError);
  }
});
