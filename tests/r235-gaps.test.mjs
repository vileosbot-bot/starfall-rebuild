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
    lastAutoBuy: 0, battleState: () => ({ inputBlocked: false }), moveVector: () => ({ x: 0, y: 0 }),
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
  assert.match(app, /if\(e.type==='kill'\)\{recentKill=e;playKillSound\(e,p\);/);
});

test('GAP-137: personal death/kill remain immediate and other allied deaths are positional', () => {
  const { calls, p, enemy, ally, play } = killFixture();
  play({ victimId: p.id, killerId: enemy.id, team: 'red' }, p);
  play({ victimId: enemy.id, killerId: p.id, team: 'blue' }, p);
  play({ victimId: ally.id, killerId: enemy.id, team: 'red' }, p);
  assert.deepEqual(calls, [['death'], ['kill'], ['kill', 'red', ally, p]]);
});

test('GAP-156: player level event uses the existing dedicated level sound, not purchase', () => {
  const sounds = [], announcements = [];
  const source = section("if(e.type==='level'&&e.isPlayer)", "if(e.type==='purchase')");
  const ctx = { e: { type: 'level', isPlayer: true, text: 'Lv.4' }, audio: { play: n => sounds.push(n) }, announce: s => announcements.push(s) };
  runInNewContext(source, ctx);
  ctx.e = { type: 'level', isPlayer: false, text: 'Lv.4' };
  runInNewContext(source, ctx);
  assert.deepEqual(sounds, ['level_up']);
  assert.deepEqual(announcements, ['Lv.4']);
  assert.match(app, /else if\(cmd.type==='purchase'\)\{audio.play\('purchase'\);/);
});

function boardFixture() {
  const elements = new Map(), handlers = {}, docHandlers = {};
  const $ = id => {
    if (!elements.has(id)) elements.set(id, {
      hidden: true, innerHTML: '', textContent: '', attrs: {},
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
    document: { hidden: false, addEventListener: (k, fn) => { docHandlers[k] = fn; } },
    window: { addEventListener: (k, fn) => { handlers[k] = fn; } },
    canvas: { focus() {} }, joystick: null, clickSound() {}, boardHTML: () => 'board',
    audio: { syncAreaSounds() {} }, resize() {},
    battleState: () => ({ inputBlocked: false }),
    showModal(type, html, opts) {
      if (ctx.modalType) ctx.closeModal();
      ctx.modalType = type; $('#overlay').hidden = false; $('#modal').innerHTML = html + opts.footer;
    },
    openSettings() { ctx.modalType = 'settings'; },
    openShop() { ctx.modalType = 'shop'; },
  };
  runInNewContext([
    section('function battleLocked(', 'function syncBattleState('),
    section('function closeModal(', "$('#overlay').addEventListener"),
    section('function openScoreboard(', 'function showResult('),
    section("window.addEventListener('keydown',e=>{", 'const starCanvas'),
  ].join('\n'), ctx);
  function key(type, key) {
    handlers[type]({ key, repeat: false, target: { matches: () => false }, preventDefault() {} });
  }
  return { $, ctx, key, hide() { ctx.document.hidden = true; docHandlers.visibilitychange(); } };
}

test('GAP-174: Tab is momentary, held scoreboard can be pinned, then keyup leaves it visible', () => {
  const { $, ctx, key } = boardFixture();
  key('keydown', 'Tab');
  assert.equal(ctx.modalType, 'scoreboard');
  assert.equal($('#scoreboard-pin').attrs['aria-pressed'], 'false');
  key('keyup', 'Tab');
  assert.equal(ctx.modalType, null);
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
  const { $, ctx, key } = boardFixture();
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
  key('keydown', 'Escape');
  assert.equal(ctx.modalType, 'settings');
});
