import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const app = readFileSync(new URL('../dist/app.js', import.meta.url), 'utf8');
function section(start, end) {
  const a = app.indexOf(start), b = app.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, start);
  return app.slice(a, b);
}
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);
const shakeSource = section('function shakeStrengthForPos(', '// Keep the projected direction');
const hit = (x = 0, extra = {}) => ({ x, y: 0, kind: 'skill', sourceId: 1, targetId: 2, ...extra });
function shakeFixture() {
  const calls = [];
  const world = { player: { id: 1 }, hitShakes: [], time: 1 };
  const renderer = { camera: { x: 0, y: 0 }, trauma: 0, shake(n) {
    calls.push(n); this.trauma = Math.min(1, this.trauma + n);
  } };
  const ctx = { world, renderer };
  const fn = runInNewContext(shakeSource + '\n({ drainHitShakes, consumeHitShakes })', ctx);
  return { world, renderer, calls, ctx, ...fn };
}

test('GAP-124: each hit is attenuated before summation, drained once and capped', () => {
  const f = shakeFixture();
  f.world.hitShakes.push(hit(), hit(22), hit(32), hit(0, { kind: 'basic', critical: false }));
  near(f.consumeHitShakes(), .18); // .12 + .06 + 0 + 0
  assert.equal(f.world.hitShakes.length, 0);
  assert.equal(f.consumeHitShakes(), 0);
  assert.equal(f.calls.length, 1);
  f.renderer.trauma = .95;
  f.world.hitShakes.push(...Array.from({ length: 12 }, () => hit()));
  assert.equal(f.consumeHitShakes(), 1);
  assert.equal(f.renderer.trauma, 1);
});

test('GAP-124: catch-up simulation steps and the post-step drain accumulate within a frame', () => {
  const f = shakeFixture();
  let steps = 0;
  f.world.step = () => { steps++; f.world.hitShakes.push(hit(steps === 1 ? 0 : 22)); };
  Object.assign(f.ctx, {
    dt: .07, accumulator: 0, frozen: false, modalType: null, pressed: new Set(), autoAttackHeld: true,
    panelVisible: false, lastAutoBuy: 0, battleState: () => ({ inputBlocked: false }), moveVector: () => ({ x: 0, y: 0 }),
    audio: { tickBattleSounds() {} }, battleLocked: () => false,
    battle: { classList: { contains: () => false } }, syncBattleState() {},
    basicAttack: () => f.world.hitShakes.push(hit()),
  });
  const frameBody = section('let frameHitShake=0;', 'const alpha=activeSim?');
  runInNewContext(frameBody, f.ctx);
  assert.equal(steps, 2);
  assert.equal(f.calls.length, 1);
  near(f.calls[0], .30); // .12 + .06 + .12 (post-step attack)
  assert.equal(f.world.hitShakes.length, 0);
});

function killFixture() {
  const calls = [], p = { id: 1, team: 'blue', x: 0, y: 0 };
  const enemy = { id: 2, team: 'red', x: 12, y: 5, visibleTo: { blue: false } };
  const ally = { id: 3, team: 'blue', x: 9, y: 1 };
  const world = { getEntity: id => [p, enemy, ally].find(e => e.id === id) };
  const play = runInNewContext(section('function playKillSound(', 'function updateHUD(') + '\nplayKillSound', {
    world, audio: { play: (...args) => calls.push(args) },
  });
  return { calls, p, enemy, ally, play };
}

test('GAP-137: unseen or invisible enemy deaths and missing victims do not leak a generic kill cue', () => {
  const { calls, p, enemy, play } = killFixture();
  const event = { victimId: enemy.id, killerId: 3, team: 'blue' };
  play(event, p);
  enemy.visibleTo.blue = true;
  enemy.invisibleTimer = .2;
  play(event, p);
  play({ ...event, victimId: 99 }, p);
  assert.deepEqual(calls, []);
  enemy.invisibleTimer = 0;
  play(event, p);
  assert.deepEqual(calls, [['kill', 'blue', enemy, p]]);
  assert.match(app, /if\(e.type==='kill'\)\{playKillSound\(e,p\);/);
});

test('GAP-137: HUD kill event dispatch preserves the visibility gate without duplicate cues', () => {
  const { calls, p, enemy, ally } = killFixture();
  const world = { events: [], getEntity: id => [p, enemy, ally].find(e => e.id === id) };
  const feed = {
    children: [],
    get firstElementChild() { return this.children[0]; },
    append(row) { this.children.push(row); row.parentElement = this; },
  };
  const ctx = {
    p, world, lastEventId: 0, audio: { play: (...args) => calls.push(args) },
    buildFeedRow: () => ({
      classList: { contains: () => false },
      remove() {
        const siblings = this.parentElement.children;
        siblings.splice(siblings.indexOf(this), 1);
        this.parentElement = null;
      },
    }), $: () => feed, setTimeout() {},
    showKillBanner() {}, battle: { dataset: {} },
  };
  // Run the actual HUD event loop and its actual audio gate, not a mocked gate.
  const dispatch = runInNewContext(section('function playKillSound(', 'function updateHUD(') +
    '\n() => {\n' + section('let pendingAnnounces=[];', '  consumeHitShakes();') + '\n}', ctx);
  const kill = (victimId, killerId = ally.id, team = 'blue') => {
    world.events.push({ id: world.events.length + 1, type: 'kill', victimId, killerId, team });
    dispatch();
  };
  kill(enemy.id); // Unseen enemy.
  enemy.visibleTo.blue = true;
  enemy.invisibleTimer = .2;
  kill(enemy.id); // Visible flag alone cannot override invisibility.
  kill(99); // Missing victim.
  assert.deepEqual(calls, []);
  enemy.invisibleTimer = 0;
  kill(enemy.id);
  assert.deepEqual(calls, [['kill', 'blue', enemy, p]]);
  dispatch(); // Already consumed event must not replay the cue.
  assert.deepEqual(calls, [['kill', 'blue', enemy, p]]);
});

test('GAP-137: personal death/kill remain immediate and other allied deaths are positional', () => {
  const { calls, p, enemy, ally, play } = killFixture();
  play({ victimId: p.id, killerId: enemy.id, team: 'red' }, p);
  play({ victimId: enemy.id, killerId: p.id, team: 'blue' }, p);
  play({ victimId: ally.id, killerId: enemy.id, team: 'red' }, p);
  assert.deepEqual(calls, [['death'], ['kill'], ['kill', 'red', ally, p]]);
});

test('GAP-156: player level event uses the existing dedicated level sound, not purchase', () => {
  const source = section("if(e.type==='level'&&(e.unitId!=null?e.unitId===p.id:e.isPlayer))", "if(e.type==='purchase')");
  const p = { id: 'me' };
  function checkLevel(event, shouldPlay) {
    const sounds = [], announcements = [];
    const ctx = {
      p, e: { type: 'level', text: 'Lv.4', ...event },
      audio: { play: n => sounds.push(n) }, announce: s => announcements.push(s),
    };
    runInNewContext(source, ctx);
    assert.deepEqual(sounds, shouldPlay ? ['level_up'] : []);
    assert.deepEqual(announcements, shouldPlay ? ['Lv.4'] : []);
  }
  checkLevel({ unitId: p.id, isPlayer: false }, true);
  checkLevel({ unitId: 'other', isPlayer: true }, false);
  checkLevel({ isPlayer: true }, true);
  checkLevel({ isPlayer: false }, false);
  assert.match(app, /else if\(cmd.type==='purchase'\)\{audio.play\('purchase'\);/);
});

function boardFixture() {
  const elements = new Map(), handlers = {}, docHandlers = {}, timers = new Map();
  let now = 0, nextTimer = 0;
  const advance = ms => {
    const end = now + ms;
    for (;;) {
      const next = [...timers].sort((a, b) => a[1].at - b[1].at)[0];
      if (!next || next[1].at > end) break;
      now = next[1].at; timers.delete(next[0]); next[1].fn();
    }
    now = end;
  };
  const $ = id => {
    if (!elements.has(id)) elements.set(id, {
      hidden: true, inert: false, innerHTML: '', textContent: '', attrs: {},
      classList: { add() {}, remove() {} }, querySelectorAll: () => [],
      focus() { ctx.document.activeElement = this; }, contains(el) { return el === this; },
      setAttribute(k, v) { this.attrs[k] = v; },
      addEventListener(k, fn) { this[k] = fn; },
      click() {},
    });
    return elements.get(id);
  };
  const world = { winner: null, paused: false, player: { alive: true } };
  const ctx = {
    $, world, screen: 'battle', modalType: null, pauseForModal: false, heldScoreboard: false,
    scoreboardPinned: false, aimSlot: null, flashAim: false, pressed: new Set(), autoAttackHeld: false,
    document: { hidden: false, activeElement: null, getElementById: id => $('#' + id),
      addEventListener: (k, fn) => { docHandlers[k] = fn; } },
    setTimeout(fn, ms) { const id = ++nextTimer; timers.set(id, { fn, at: now + ms }); return id; },
    clearTimeout(id) { timers.delete(id); }, escape: String,
    window: { addEventListener: (k, fn) => { handlers[k] = fn; } },
    canvas: { focus() {} }, joystick: null, clickSound() {}, boardHTML: () => 'board',
    audio: { syncAreaSounds() {} }, resize() {},
    battleState: () => ({ inputBlocked: false }),
    openSettings() { ctx.modalType = 'settings'; },
    openShop() { ctx.modalType = 'shop'; },
  };
  runInNewContext([
    section('function battleLocked(', 'function syncBattleState('),
    section('// GAP-497: orig-ref X8', "$('#overlay').addEventListener"),
    section('function openScoreboard(', 'function showResult('),
    section("window.addEventListener('keydown',e=>{", 'const starCanvas'),
  ].join('\n'), ctx);
  function key(type, key) {
    handlers[type]({ key, repeat: false, target: { matches: () => false }, preventDefault() {} });
  }
  return { $, ctx, key, advance, hide() { ctx.document.hidden = true; docHandlers.visibilitychange(); } };
}

test('GAP-174: Tab is momentary, held scoreboard can be pinned, then keyup leaves it visible', () => {
  const { $, ctx, key, advance } = boardFixture();
  key('keydown', 'Tab');
  assert.equal(ctx.modalType, 'scoreboard');
  assert.equal($('#scoreboard-pin').attrs['aria-pressed'], 'false');
  key('keyup', 'Tab');
  assert.equal(ctx.modalType, null);
  // GAP-497 / X8 @1394926: wait for the real 180 ms leaving phase before reopening.
  advance(180);
  key('keydown', 'Tab');
  $('#scoreboard-pin').click();
  assert.equal(ctx.scoreboardPinned, true);
  assert.equal($('#scoreboard-pin').attrs['aria-pressed'], 'true');
  key('keyup', 'Tab');
  assert.equal(ctx.heldScoreboard, false);
  assert.equal(ctx.modalType, 'scoreboard');
  $('#scoreboard-pin').click();
  assert.equal(ctx.modalType, null);
  assert.equal(ctx.scoreboardPinned, false);
});

test('GAP-174: HUD entry pins and Tab or visibility loss only releases the held state', () => {
  const { $, ctx, key, hide } = boardFixture();
  $('#scoreboard-button').click();
  assert.equal(ctx.scoreboardPinned, true);
  key('keydown', 'Tab');
  key('keyup', 'Tab');
  assert.equal(ctx.modalType, 'scoreboard');
  key('keydown', 'Tab');
  hide();
  assert.equal(ctx.heldScoreboard, false);
  assert.equal(ctx.modalType, 'scoreboard');
  key('keydown', 'Escape');
  assert.equal(ctx.modalType, null);
  assert.equal(ctx.scoreboardPinned, false);
});

test('GAP-174: Escape cancels aim, closes shop, dismisses pinned board, then opens settings', () => {
  const { $, ctx, key, advance } = boardFixture();
  ctx.aimSlot = 0;
  ctx.modalType = 'shop';
  key('keydown', 'Escape');
  assert.equal(ctx.aimSlot, null);
  assert.equal(ctx.modalType, 'shop');
  key('keydown', 'Escape');
  assert.equal(ctx.modalType, null);
  $('#scoreboard-button').click();
  key('keydown', 'Escape');
  assert.equal(ctx.modalType, null);
  assert.equal(ctx.scoreboardPinned, false);
  advance(180);
  key('keydown', 'Escape');
  assert.equal(ctx.modalType, 'settings');
});
