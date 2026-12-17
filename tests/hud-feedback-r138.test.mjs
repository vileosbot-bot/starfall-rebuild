import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  PERSONAL_BANNER_MS,
  bannerTierTiming,
  HIT_FLASH_MS,
  SKILL_READY_FLASH_MS,
  DAMAGE_MERGE_SEC,
  DAMAGE_DOT_MERGE_SEC,
  DAMAGE_LIFE_NORMAL,
  DAMAGE_LIFE_CRIT,
  killBanner,
  killBannerEntry,
  createKillBannerQueue,
  createDamageFloats,
  installDamageFloats,
  installMatchHud,
  hudState
} from '../dist/hud.js';
import { prepareFloatingTexts } from '../dist/vfx.js';

const read = name => readFileSync(new URL('../dist/' + name, import.meta.url), 'utf8');

function makeWorld() {
  const player = {
    id: 1, type: 'hero', team: 'blue', heroId: 'fighter', name: '程咬金', lane: 'top',
    isPlayer: true, alive: true, hp: 3000, maxHp: 3000, x: 0, y: 0, cs: 0,
    items: [], autoBuy: true, _castAt: [0, 0, 0]
  };
  const ally = { id: 2, type: 'hero', team: 'blue', heroId: 'mage', name: '王昭君', alive: true };
  const enemy1 = { id: 3, type: 'hero', team: 'red', heroId: 'marksman', name: '李广', alive: true };
  const enemy2 = { id: 4, type: 'hero', team: 'red', heroId: 'assassin', name: '荆轲', alive: true };
  const entities = [player, ally, enemy1, enemy2];
  return {
    time: 10,
    winner: null,
    player,
    entities,
    _teams: { blue: { phase: 'early' }, red: { phase: 'early' } },
    events: [],
    effects: [],
    getEntity(id) { return entities.find(e => e.id === id) || null; }
  };
}

function makeFakeElement(tag = 'div', id = '', classes = []) {
  const classSet = new Set(classes);
  const attrs = new Map();
  const listeners = new Map();
  let children = [];
  let hidden = false;
  let textContent = '';
  const el = {
    tagName: tag.toUpperCase(),
    id,
    dataset: {},
    value: 0,
    checked: false,
    offsetWidth: 0,
    get hidden() { return hidden; },
    set hidden(v) { hidden = !!v; },
    get textContent() { return textContent; },
    set textContent(v) { textContent = String(v ?? ''); },
    get className() { return [...classSet].join(' '); },
    set className(v) {
      classSet.clear();
      for (const name of String(v || '').split(/\s+/).filter(Boolean)) classSet.add(name);
    },
    get firstChild() { return children[0] || null; },
    get children() { return children; },
    classList: {
      add(...names) { for (const n of names) classSet.add(n); },
      remove(...names) { for (const n of names) classSet.delete(n); },
      toggle(name, force) {
        const next = force === undefined ? !classSet.has(name) : !!force;
        if (next) classSet.add(name); else classSet.delete(name);
        return next;
      },
      contains(name) { return classSet.has(name); }
    },
    setAttribute(name, val) { attrs.set(name, String(val)); },
    getAttribute(name) { return attrs.get(name) ?? null; },
    append(...nodes) { children.push(...nodes); },
    replaceChildren(...nodes) { children = [...nodes]; },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatch(type, event) {
      for (const fn of listeners.get(type) || []) fn(event);
    },
    decode() { return Promise.resolve(); },
    querySelector(sel) { return el._query?.(sel) ?? null; },
    querySelectorAll(sel) { return el._queryAll?.(sel) ?? []; }
  };
  return el;
}

function makeHudHarness() {
  let now = 1000;
  let nextTimerId = 1;
  const timers = new Map();
  const observers = [];

  class FakeMutationObserver {
    constructor(cb) { this.cb = cb; this.targets = []; observers.push(this); }
    observe(target) { this.targets.push(target); }
  }
  const prevMO = globalThis.MutationObserver;
  globalThis.MutationObserver = FakeMutationObserver;

  const battle = makeFakeElement('section', 'battle');
  const hud = makeFakeElement('div', 'hud');
  const overlay = makeFakeElement('div', 'overlay'); overlay.hidden = true;
  const matchTime = makeFakeElement('b', 'match-time');
  const tutorial = makeFakeElement('div', 'tutorial'); tutorial.hidden = false;
  const tutorialTitle = makeFakeElement('strong', 'tutorial-title');
  const tutorialText = makeFakeElement('span', 'tutorial-text');
  const tutorialSteps = makeFakeElement('b', 'tutorial-steps');
  const tutorialCount = makeFakeElement('small', 'tutorial-count');
  const tutorialNext = makeFakeElement('button', 'tutorial-next');
  const loading = makeFakeElement('div', 'loading'); loading.hidden = true;
  const matchLoading = makeFakeElement('section', 'match-loading'); matchLoading.hidden = true;
  const loadingProgress = makeFakeElement('progress', 'loading-progress');
  const loadingPercent = makeFakeElement('b', 'loading-percent');
  const loadingBlue = makeFakeElement('ul', 'loading-blue');
  const loadingRed = makeFakeElement('ul', 'loading-red');
  const loadingTip = makeFakeElement('p', 'loading-tip');
  const joystick = makeFakeElement('div', 'joystick');
  const attackButton = makeFakeElement('button', 'attack-button');
  const shopBag = makeFakeElement('button', 'shop-bag');

  const banner = makeFakeElement('div', 'kill-banner', ['kill-banner']); banner.hidden = true;
  const kbFirst = makeFakeElement('em', 'kb-first'); kbFirst.hidden = true;
  const kbText = makeFakeElement('b', 'kb-text');
  const kbKiller = makeFakeElement('span', 'kb-killer');
  const kbVictim = makeFakeElement('span', 'kb-victim');
  const healthBar = makeFakeElement('div', 'health-bar', ['hc-bar', 'hp']);

  const skQ = makeFakeElement('button', '', ['sk', 'sk-q', 'sk-skill']); skQ.dataset.skill = '0';
  const skE = makeFakeElement('button', '', ['sk', 'sk-e', 'sk-skill']); skE.dataset.skill = '1';
  const skR = makeFakeElement('button', '', ['sk', 'sk-r', 'sk-skill', 'locked']); skR.dataset.skill = '2';
  const skFlash = makeFakeElement('button', 'flash', ['sk', 'sk-flash']);
  const skHeal = makeFakeElement('button', 'heal', ['sk', 'sk-heal']);
  const skRecall = makeFakeElement('button', 'recall', ['sk', 'sk-recall']);
  const skillButtons = [skQ, skE, skR, skFlash, skHeal, skRecall];

  const bySelector = {
    '#battle': battle, '#hud': hud, '#overlay': overlay, '#match-time': matchTime,
    '#tutorial': tutorial, '#tutorial-title': tutorialTitle, '#tutorial-text': tutorialText,
    '#tutorial-steps': tutorialSteps, '#tutorial-count': tutorialCount, '#tutorial-next': tutorialNext,
    '#loading': loading, '#match-loading': matchLoading, '#loading-progress': loadingProgress,
    '#loading-percent': loadingPercent, '#loading-blue': loadingBlue, '#loading-red': loadingRed,
    '#loading-tip': loadingTip, '#joystick': joystick, '#attack-button': attackButton,
    '#shop-bag': shopBag, '#kill-banner': banner, '#kb-first': kbFirst, '#kb-text': kbText,
    '#kb-killer': kbKiller, '#kb-victim': kbVictim, '#health-bar': healthBar,
    '.sk-q': skQ, '#recall': skRecall
  };
  banner._query = sel => bySelector[sel] || null;
  hud._queryAll = sel => sel.includes('.sk-skill') ? skillButtons : [];

  const view = {
    performance: { now: () => now },
    navigator: { maxTouchPoints: 0 },
    matchMedia: () => ({ matches: false }),
    setTimeout(fn, delay) {
      const id = nextTimerId++;
      timers.set(id, { at: now + Math.max(0, delay || 0), fn });
      return id;
    },
    clearTimeout(id) { timers.delete(id); }
  };

  const docListeners = new Map();
  const document = {
    defaultView: view,
    querySelector: sel => bySelector[sel] || null,
    createElement: tag => makeFakeElement(tag),
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    }
  };

  function flushTarget(target) {
    for (const obs of observers) {
      if (obs.targets.includes(target)) obs.cb();
    }
  }
  function advanceMs(ms) {
    const target = now + ms;
    while (true) {
      let nextId = null, nextAt = Infinity;
      for (const [id, entry] of timers) {
        if (entry.at <= target && entry.at < nextAt) { nextAt = entry.at; nextId = id; }
      }
      if (nextId === null) break;
      const entry = timers.get(nextId);
      timers.delete(nextId);
      now = entry.at;
      entry.fn();
    }
    now = target;
  }

  return {
    document, battle, hud, banner, kbFirst, kbText, kbKiller, kbVictim,
    healthBar, skQ, skE, skR, skFlash, skHeal, skRecall,
    matchTime, tutorial, tutorialSteps, loading, matchLoading, loadingProgress,
    flushFrame: () => flushTarget(matchTime),
    flushLoading: () => flushTarget(loading),
    advanceMs,
    get now() { return now; },
    cleanup() { globalThis.MutationObserver = prevMO; }
  };
}

test('kill/assist banner queue serializes kills, assists and first blood without overlap', () => {
  const world = makeWorld();
  const q = createKillBannerQueue({ durationMs: PERSONAL_BANNER_MS, maxPending: 3 });

  world.events.push(
    { id: 1, type: 'kill', killerId: 2, victimId: 3, assists: [1], firstBlood: true },
    { id: 2, type: 'kill', killerId: 1, victimId: 4, assists: [] },
    { id: 3, type: 'kill', killerId: 2, victimId: 3, assists: [] } // neither player, assist, nor first blood
  );

  const s0 = q.step(world, 1000);
  assert.equal(s0.changed, true);
  assert.equal(s0.active.assist, true);
  assert.equal(s0.active.first, true);
  assert.match(s0.active.text, /^助攻 · 我方王昭君 击杀了 敌方李广$/);
  assert.equal(s0.pendingCount, 1);

  // Mid-duration: still showing first item, never overwritten by second.
  const s1 = q.step(world, 1000 + PERSONAL_BANNER_MS / 2);
  assert.equal(s1.changed, false);
  assert.equal(s1.active.eventId, 1);

  // Exact expiry: advances cleanly to the second queued item.
  const s2 = q.step(world, 1000 + PERSONAL_BANNER_MS);
  assert.equal(s2.changed, true);
  assert.equal(s2.active.eventId, 2);
  assert.equal(s2.active.assist, false);
  assert.equal(s2.active.text, '你 击杀了 敌方荆轲');
  assert.equal(s2.pendingCount, 0);

  // After second expires: queue is empty.
  const s3 = q.step(world, 1000 + PERSONAL_BANNER_MS * 2);
  assert.equal(s3.changed, true);
  assert.equal(s3.active, null);
});

test('killBannerEntry ignores player death and keeps enemy/ally first blood', () => {
  const world = makeWorld();
  assert.equal(killBannerEntry(world, { id: 1, type: 'kill', killerId: 3, victimId: 1, firstBlood: true }), null);
  const fb = killBannerEntry(world, { id: 2, type: 'kill', killerId: 3, victimId: 2, firstBlood: true });
  assert.equal(fb.kind, 'first');
  assert.equal(fb.first, true);
  assert.equal(fb.tone, 'enemy');
});

test('damage floats aggregate multi-hit and DoT without falling back when early hits expire', () => {
  const stepFloats = createDamageFloats();
  const world = {
    time: 10.0,
    effects: [
      { id: 1, kind: 'text', amount: 120, text: '120', dtype: 'physical', sourceId: 1, targetId: 3, critical: false, x: 5, y: 6, life: .75, createdAt: 10.0 },
      { id: 2, kind: 'text', amount: 40, text: '+40', dtype: 'gold', sourceId: null, targetId: 1, critical: false, x: 0, y: 0, life: .9, createdAt: 10.0 }
    ]
  };
  let out = stepFloats(world);
  assert.equal(out.length, 2);
  const dmg1 = out.find(e => e.dtype === 'physical');
  assert.equal(dmg1.amount, 120);
  assert.equal(dmg1.maxLife, DAMAGE_LIFE_NORMAL);
  assert.equal(dmg1.life, DAMAGE_LIFE_NORMAL);

  // Second hit within DAMAGE_MERGE_SEC merges and follows updated coordinates.
  world.time = 10.25;
  world.effects.push({
    id: 3, kind: 'text', amount: 150, text: '150', dtype: 'physical', sourceId: 1, targetId: 3, critical: false, x: 7, y: 8, life: .75, createdAt: 10.25
  });
  out = stepFloats(world);
  const dmg2 = out.find(e => e.dtype === 'physical');
  assert.equal(dmg2.amount, 270);
  assert.equal(dmg2.text, '270');
  assert.equal(dmg2.x, 7);
  assert.equal(dmg2.y, 8);
  assert.equal(dmg2.hits, 2);

  // Early sim effect expires and is removed from world.effects, yet total stays 270 (no drop-back to 150).
  world.time = 10.85;
  world.effects = world.effects.filter(e => e.id === 3);
  out = stepFloats(world);
  const dmg3 = out.find(e => e.dtype === 'physical');
  assert.equal(dmg3.amount, 270);
  assert.equal(dmg3.text, '270');
  assert.ok(dmg3.life > 0 && dmg3.life < DAMAGE_LIFE_NORMAL);
  const prepared = prepareFloatingTexts(out);
  assert.equal(prepared.length, 1);
  assert.equal(prepared[0].label, '270');
  assert.ok(prepared[0].age / prepared[0].maxLife > 0.6, 'enters tail fade-out window cleanly');

  // Same-damage DoT tick within DAMAGE_DOT_MERGE_SEC merges; different dtype stays separate.
  world.time = 10.9;
  world.effects.push(
    { id: 4, kind: 'text', amount: 150, text: '150', dtype: 'physical', sourceId: 1, targetId: 3, critical: false, x: 7.5, y: 8, life: .75, createdAt: 10.9 },
    { id: 5, kind: 'text', amount: 220, text: '220', dtype: 'magic', sourceId: 1, targetId: 3, critical: true, x: 7.5, y: 8, life: .75, createdAt: 10.9 }
  );
  out = stepFloats(world);
  assert.equal(out.find(e => e.dtype === 'physical').amount, 420);
  const crit = out.find(e => e.dtype === 'magic');
  assert.equal(crit.critical, true);
  assert.equal(crit.maxLife, DAMAGE_LIFE_CRIT);
  assert.equal(prepareFloatingTexts([crit])[0].label, '220!');

  // Past maxLife: expires cleanly.
  world.time = 12.2;
  world.effects = [];
  assert.equal(stepFloats(world).length, 0);
});

test('installDamageFloats wraps both 2D and 3D renderers idempotently without mutating world.effects', () => {
  const world = {
    time: 5.0,
    effects: [
      { id: 1, kind: 'text', amount: 80, text: '80', dtype: 'physical', sourceId: 1, targetId: 3, critical: false, x: 1, y: 1, life: .75, createdAt: 5.0 },
      { id: 2, kind: 'text', amount: 90, text: '90', dtype: 'physical', sourceId: 1, targetId: 3, critical: false, x: 1, y: 1, life: .75, createdAt: 5.1 }
    ]
  };
  let seen2d = null;
  const r2d = { _drawFloatingTexts(_ctx, w) { seen2d = w.effects; } };
  installDamageFloats(r2d);
  installDamageFloats(r2d); // idempotent
  r2d._drawFloatingTexts({}, world);
  assert.equal(seen2d.length, 1);
  assert.equal(seen2d[0].amount, 170);
  assert.equal(world.effects.length, 2, 'raw world.effects untouched');

  let seen3d = null;
  const r3d = { _overlay(w) { seen3d = w.effects; } };
  installDamageFloats(r3d);
  r3d._overlay(world, [], null, 'blue');
  assert.equal(seen3d.length, 1);
  assert.equal(seen3d[0].amount, 170);
});

test('installMatchHud wires synchronous kill/assist queue, hit flash, cooldown ready flash and keeps r113 intact', () => {
  const h = makeHudHarness();
  try {
    const world = makeWorld();
    const renderer = { _drawFloatingTexts(_ctx, w) { return w.effects; } };
    const game = { screen: 'battle', world, renderer };
    installMatchHud(h.document, () => game, id => `portrait:${id}`);

    // First frame registers world feedback and starts r113 guide step 1/6.
    h.flushFrame();
    assert.equal(h.tutorialSteps.textContent, '1/6');

    // Synchronous kill + assist in same frame: killBanner returns null (HUD owns personal queue) and shows #1 immediately.
    const assistEv = { id: 10, type: 'kill', killerId: 2, victimId: 3, assists: [1], firstBlood: false };
    const killEv = { id: 11, type: 'kill', killerId: 1, victimId: 4, assists: [], firstBlood: false };
    world.events.push(assistEv, killEv);
    assert.equal(killBanner(world, killEv), null);
    assert.equal(h.banner.hidden, false);
    assert.ok(h.hud.classList.contains('has-kill-banner'));
    assert.ok(h.banner.classList.contains('is-personal'));
    assert.ok(h.banner.classList.contains('is-assist'));
    assert.match(h.kbText.textContent, /^助攻 ·/);

    // The queued higher-tier kill waits for the assist's real minimum and 240 ms exit.
    const assist = bannerTierTiming(1), kill = bannerTierTiming(2);
    h.advanceMs(assist.minStay * 1000 - 1);
    assert.ok(h.banner.classList.contains('is-assist'));
    assert.ok(!h.banner.classList.contains('is-out'));
    h.advanceMs(1);
    assert.ok(h.banner.classList.contains('is-out'));
    h.advanceMs(assist.out * 1000 - 1);
    assert.ok(h.banner.classList.contains('is-assist'));
    h.advanceMs(1);
    assert.equal(h.banner.hidden, false);
    assert.ok(!h.banner.classList.contains('is-assist'));
    assert.equal(h.kbText.textContent, '你 击杀了 敌方荆轲');

    // With no challenger, the ordinary kill stays for its full real tier and exit.
    h.advanceMs(kill.duration * 1000 - 1);
    assert.equal(h.banner.hidden, false);
    assert.ok(!h.banner.classList.contains('is-out'));
    h.advanceMs(1);
    assert.ok(h.banner.classList.contains('is-out'));
    h.advanceMs(kill.out * 1000 - 1);
    assert.equal(h.banner.hidden, false);
    h.advanceMs(1);
    assert.equal(h.banner.hidden, true);
    assert.ok(!h.hud.classList.contains('has-kill-banner'));

    // The public helper still returns the death model; production HUD owns its visible queue.
    const deathEv = { id: 12, type: 'kill', killerId: 3, victimId: 1, assists: [] };
    world.events.push(deathEv);
    world.player.alive = false;
    const deathModel = killBanner(world, deathEv);
    assert.ok(deathModel && deathModel.text.includes('击杀了你'));

    // Respawn + HP hit flash pulses and auto-clears after HIT_FLASH_MS.
    world.player.alive = true;
    world.player.hp = 3000;
    h.flushFrame();
    assert.ok(!h.healthBar.classList.contains('is-hit-flash'));
    world.player.hp = 2600;
    h.flushFrame();
    assert.ok(h.healthBar.classList.contains('is-hit-flash'));
    h.advanceMs(HIT_FLASH_MS + 10);
    assert.ok(!h.healthBar.classList.contains('is-hit-flash'));

    // Skill cooldown completion flashes Q and Flash, never Recall, and clears after SKILL_READY_FLASH_MS.
    h.skQ.classList.add('on-cooldown');
    h.skFlash.classList.add('on-cooldown');
    h.skRecall.classList.add('channeling');
    h.flushFrame();
    assert.ok(!h.skQ.classList.contains('is-cooldown-ready'));
    h.skQ.classList.remove('on-cooldown');
    h.skFlash.classList.remove('on-cooldown');
    h.skRecall.classList.remove('channeling');
    h.flushFrame();
    assert.ok(h.skQ.classList.contains('is-cooldown-ready'));
    assert.ok(h.skFlash.classList.contains('is-cooldown-ready'));
    assert.ok(!h.skRecall.classList.contains('is-cooldown-ready'));
    assert.ok(!h.skR.classList.contains('is-cooldown-ready'));
    h.advanceMs(SKILL_READY_FLASH_MS + 10);
    assert.ok(!h.skQ.classList.contains('is-cooldown-ready'));
    assert.ok(!h.skFlash.classList.contains('is-cooldown-ready'));

    // hudState also syncs assist-only events synchronously when app.js skips killBanner.
    const assistOnly = { id: 13, type: 'kill', killerId: 2, victimId: 3, assists: [1], firstBlood: false };
    world.events.push(assistOnly);
    hudState(world, true);
    assert.equal(h.banner.hidden, false);
    assert.ok(h.banner.classList.contains('is-assist'));

    // Match end clears personal banner immediately.
    world.winner = 'blue';
    h.flushFrame();
    assert.equal(h.banner.hidden, true);
  } finally {
    h.cleanup();
  }
});

test('hud.css places r138 feedback rules before the trailing portrait media block and preserves translucency', () => {
  const css = read('hud.css');
  const hudJs = read('hud.js');
  const trailingPortrait = css.indexOf('#hud:has(#guide-arrow:not([hidden]),#tutorial:not([hidden])) .fps');
  assert.ok(trailingPortrait > 0);
  for (const token of [
    '.kill-banner.is-personal',
    '.kill-banner.is-assist',
    '.hc-bar.hp.is-hit-flash::before',
    '.sk.is-cooldown-ready .sk-face',
    '@keyframes hp-hit-flash',
    '@keyframes sk-ready-flash',
    '@media(prefers-reduced-motion:reduce)'
  ]) {
    const idx = css.lastIndexOf(token);
    assert.ok(idx > 0 && idx < trailingPortrait, `${token} must appear before trailing portrait @media`);
  }
  assert.match(css, /\.kill-banner\.is-assist\{[^}]*rgba\(38,156,198,\.62\)/);
  assert.match(css, /\.kill-banner\{background:linear-gradient\([^}]*rgba\(216,53,44,\.62\)/);
  assert.doesNotMatch(hudJs, /治疗/, 'hud.js must preserve 疗伤 terminology');
});
