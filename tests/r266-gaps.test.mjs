import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { World, MAP } from '../dist/sim.js';
import { bannerTierTiming, markBannerOut, mergeKillBannerDeath } from '../dist/hud.js';

const fixture = () => new World({ heroId: 'fighter', noBots: true, noSpawns: true, autoBuy: false });

test('r266 GAP-100/234: clear flash stays five units; blocked endpoint uses the nearest legal lattice sample', () => {
  const w = fixture(), h = w.player;
  h.x = h.y = 0; w.input = { x: 1, y: 0 }; w._buildings = [];
  assert.ok(w.command({ type: 'flash' }).ok);
  assert.deepEqual([h.x, h.y], [5, 0]);
  assert.equal(h.flashCooldown, 110);
  h.x = h.y = h.flashCooldown = 0;
  w._buildings = [{ alive: true, x: 5, y: 0, radius: 1 }];
  assert.equal(w._offset({ ...h, x: 5, y: 0 }, 0, 0), false);
  assert.ok(w.command({ type: 'flash' }).ok);
  assert.ok(w._offset({ ...h }, 0, 0));
  const correction = Math.hypot(h.x - 5, h.y);
  assert.ok(correction >= 1 + h.radius);
  assert.ok(correction < 2, 'enumeration covers every closer candidate');
  // Independently enumerate every strictly nearer sample of the .25 lattice.
  for (let i = -8; i <= 8; i++) for (let j = -8; j <= 8; j++) {
    if (Math.hypot(i / 4, j / 4) < correction - 1e-10) {
      assert.equal(w._offset({ ...h, x: 5 + i / 4, y: j / 4 }, 0, 0), false);
    }
  }
  assert.equal(h.flashCooldown, 110);
});

test('r266 GAP-100: valid boundary projection spends cooldown; exhausted search does not', () => {
  const w = fixture(), h = w.player;
  w._buildings = [];
  h.x = -MAP.bound + h.radius; h.y = 0; w.input = { x: -1, y: 0 };
  assert.ok(w.command({ type: 'flash' }).ok);
  assert.equal(h.x, -MAP.bound + h.radius);
  assert.ok(Math.abs(h.y) < 1e-8);
  assert.equal(h.flashCooldown, 110);
  h.x = h.y = h.flashCooldown = 0;
  w._buildings = [{ alive: true, x: 0, y: 0, radius: 30 }];
  const effects = w.effects.length;
  assert.equal(w.command({ type: 'flash' }).ok, false);
  assert.deepEqual([h.x, h.y, h.flashCooldown], [0, 0, 0]);
  assert.equal(w.effects.length, effects);
});

// Execute the actual app queue/renderer in a minimal DOM/timer fixture, as r257 does.
const app = readFileSync(new URL('../dist/app.js', import.meta.url), 'utf8');
function bannerHarness() {
  let now = 0, seq = 0;
  const tasks = new Map();
  const classList = () => {
    const values = new Set();
    return { add: key => values.add(key), remove: key => values.delete(key), contains: key => values.has(key) };
  };
  const hudClasses = classList();
  let html = '', banner = null;
  const wrap = {
    hidden: true,
    get innerHTML() { return html; },
    set innerHTML(value) { html = value; banner = value ? { id: 'announce-banner', classList: classList(), style: {} } : null; },
    querySelector: () => banner,
  };
  const state = {
    world: { player: { id: 1 }, winner: null }, screen: 'battle', battle: { dataset: {} },
    announceBannerTimer: null, announceBannerOutTimer: null, activeAnnounce: null,
    bannerTierTiming, markBannerOut, mergeKillBannerDeath, fallbackKillPending: null,
    performance: { now: () => now },
    setTimeout(fn, ms) { const id = ++seq; tasks.set(id, { fn, at: now + ms }); return id; },
    clearTimeout(id) { tasks.delete(id); },
    audio: { voice: { stop() {} } }, escape: String,
    ensureAnnounceBannerWrap: () => wrap,
    $: s => s === '#announce-banner-wrap' ? wrap : s === '#hud' ? { classList: hudClasses } : null,
    buildAnnounceBannerSpec: e => ({ key: e.key, title: e.key, tone: 'ally', tier: e.tier, priority: e.priority, subHTML: '' })
  };
  const start = app.indexOf('let announceSlots=[];'), end = app.indexOf('function shakeStrengthForPos(', start);
  assert.ok(start >= 0 && end > start);
  runInNewContext(app.slice(start, end), state);
  return {
    state, wrap,
    push(key, priority = 100, tier = 4) { return state.showAnnounceBanner({ key, priority, tier, team: 'blue', time: 1, text: key }); },
    pending() { return runInNewContext('pendingVisualAnnounces.length', state); },
    advance(ms) {
      const end = now + ms;
      for (;;) {
        const next = [...tasks].sort((a, b) => a[1].at - b[1].at)[0];
        if (!next || next[1].at > end) break;
        now = next[1].at; tasks.delete(next[0]); next[1].fn();
      }
      now = end;
    }
  };
}

for (const terminal of ['victory', 'defeat']) {
  test(`r266 GAP-552: ${terminal} owns active terminal banner, clears backlog and resets for a new match`, () => {
    const h = bannerHarness(), opposite = terminal === 'victory' ? 'defeat' : 'victory';
    assert.equal(h.push('ace', 90), true);
    assert.equal(h.push('tower_destroyed', 40, 2), true);
    assert.equal(h.pending(), 1);
    assert.equal(h.push(terminal), true);
    assert.equal(h.pending(), 1, 'terminal replaces the lower backlog but waits for ace');
    assert.equal(h.state.activeAnnounce.key, 'ace');
    assert.equal(h.push(opposite), false);
    assert.equal(h.push('match_start', 20, 1), false);
    h.advance(2099);
    assert.equal(h.state.activeAnnounce.key, 'ace');
    assert.equal(h.wrap.querySelector().classList.contains('is-out'), false);
    h.advance(1);
    assert.equal(h.wrap.querySelector().classList.contains('is-out'), true);
    assert.equal(h.wrap.querySelector().style.animationDuration, '240ms');
    h.advance(239);
    assert.equal(h.state.activeAnnounce.key, 'ace');
    h.advance(1);
    assert.match(h.wrap.innerHTML, new RegExp(`data-key="${terminal}"`));
    assert.equal(h.push(opposite), false);
    assert.equal(h.push('match_start', 20, 1), false);
    assert.equal(h.state.activeAnnounce.key, terminal);
    assert.equal(h.pending(), 0);
    h.advance(2999);
    assert.equal(h.wrap.querySelector().classList.contains('is-out'), false);
    h.advance(1);
    assert.equal(h.wrap.querySelector().classList.contains('is-out'), true);
    h.advance(239);
    assert.equal(h.wrap.hidden, false);
    h.advance(1);
    assert.equal(h.wrap.hidden, true);
    assert.equal(h.state.activeAnnounce, null);
    h.state.clearAnnounceBanner();
    h.state.world = { player: { id: 1 }, winner: null };
    assert.equal(h.push(opposite), true);
    assert.equal(h.state.activeAnnounce.key, opposite);
    assert.match(h.wrap.innerHTML, new RegExp(`data-key="${opposite}"`));
  });
}
