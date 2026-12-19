import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const read = name => readFileSync(new URL('../dist/' + name, import.meta.url), 'utf8');
const app = read('app.js'), audioSource = read('audio.js');
function section(src, start, end) {
  const a = src.indexOf(start), b = src.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, `${start} -> ${end}`);
  return src.slice(a, b);
}
function clock() {
  let now = 0, id = 0;
  const jobs = new Map();
  return { performance: { now: () => now },
    setTimeout(cb, delay) { jobs.set(++id, { cb, at: now + delay }); return id; },
    clearTimeout(key) { jobs.delete(key); },
    advance(ms) {
      const end = now + ms;
      for (;;) {
        const due = [...jobs].filter(([, j]) => j.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        jobs.delete(due[0]); now = due[1].at; due[1].cb();
      }
      now = end;
    }
  };
}
function element() {
  const classes = new Set(), handlers = {}, attrs = {};
  return { classes, handlers, attrs, style: {}, dataset: {}, textContent: '返回标题',
    classList: { add: k => classes.add(k), remove: k => classes.delete(k),
      toggle(k, on) { if (on) classes.add(k); else classes.delete(k); } },
    setAttribute(k, v) { attrs[k] = v; }, addEventListener(k, cb) { handlers[k] = cb; },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
    focus() {}, setPointerCapture() {} };
}

test('GAP-501: every ordinary shop entrance selects the current next recommendation, not stale category/item/sale', () => {
  const items = ['boots', 'blade', 'armor'].map(id => ({ id }));
  let steps = [{ item: items[0], done: true }, { item: items[1], next: true }];
  const opened = [], ctx = { world: { player: {} }, ITEMS: items, shopCategory: 'defense',
    shopItemId: 'armor', shopSellSelection: { slot: 1, id: 'armor' }, aimSlot: 1,
    clickSound() {}, buildSteps: () => steps, showModal: type => opened.push(type), renderShop() {} };
  runInNewContext(section(app, 'function openShop(', 'function selectedShopSale('), ctx);
  ctx.openShop();
  assert.deepEqual([ctx.shopCategory, ctx.shopItemId, ctx.shopSellSelection, ctx.aimSlot], ['推荐', 'blade', null, null]);
  ctx.shopCategory = 'magic'; ctx.shopItemId = 'armor'; steps = [{ item: items[2], next: true }];
  ctx.openShop(); assert.deepEqual([ctx.shopCategory, ctx.shopItemId], ['推荐', 'armor']);
  steps = [{ item: items[0], done: true }]; ctx.openShop(); assert.equal(ctx.shopItemId, 'boots');
  steps = []; ctx.openShop(); assert.equal(ctx.shopItemId, 'boots');
  ctx.world.winner = 'blue'; ctx.openShop(); assert.equal(opened.length, 4);
  assert.match(app, /\$\('#shop-bag'\)\.addEventListener\('click',openShop\)/);
  assert.match(app, /\$\('#gold-chip'\)\.addEventListener\('click',openShop\)/);
});

test('GAP-502: same paused modal confirms within 3 seconds; expiry and replacement require a fresh click', () => {
  const timer = clock(), calls = [];
  let btn = element(); btn.id = 'quit-match';
  const ctx = { ...timer, $: selector => selector === '#' + btn.id ? btn : null, modalType: 'settings', pauseForModal: true, screen: 'battle', world: {},
    closeModal() { calls.push('close'); ctx.modalType = null; ctx.pauseForModal = false; },
    changeScreen(v) { calls.push(v); ctx.screen = v; } };
  runInNewContext(section(app, 'function showQuit(', 'function openHelp('), ctx);
  ctx.showQuit(); assert.equal(btn.textContent, '再点一次确认退出'); assert.ok(btn.classes.has('danger')); assert.equal(btn.id, 'confirm-quit');
  assert.equal(ctx.modalType, 'settings'); assert.equal(ctx.pauseForModal, true); assert.deepEqual(calls, []);
  timer.advance(2999); assert.ok(btn.classes.has('danger')); timer.advance(1);
  assert.equal(btn.textContent, '返回标题'); assert.ok(!btn.classes.has('danger')); assert.equal(btn.id, 'quit-match');
  ctx.showQuit(); const old = btn; btn = element(); btn.id = 'quit-match'; ctx.showQuit();
  assert.deepEqual(calls, []); assert.ok(old.classes.has('danger')); assert.ok(btn.classes.has('danger'));
  timer.advance(2999); ctx.showQuit(); assert.deepEqual(calls, ['close', 'home']); assert.equal(ctx.world, null);
});

test('GAP-535: minimap feedback follows only the owning pointer and manual follow clears it', () => {
  const map = element(), zoom = element(), stick = element(), knob = element();
  const peek = { pointerId: null, begin(id, pos) { if (!pos) return false; this.pointerId = id; return true; },
    move() {}, end(id) { if (id === this.pointerId) this.pointerId = null; },
    cancel() { const active = this.pointerId !== null; this.pointerId = null; return active; } };
  let idleFollows = 0;
  const calls = [], ctx = { peek, world: {}, renderer: { follow() { idleFollows++; } }, canvas: element(),
    $: id => ({ '#minimap': map, '#camera-zoom': zoom, '#joystick': stick, '#joystick-knob': knob })[id],
    createJoystick: () => ({ reset() {} }), miniToMap: (x, y) => ({ x, y }), minimapMoveCommand: () => ({ type: 'move' }),
    battleState: () => ({ inputBlocked: false }), modalType: null,
    command(cmd) { calls.push(cmd.type); return { ok: true }; }, showMoveRipple() {} };
  runInNewContext(section(app, 'function followHero(', 'function setKillBannerVisible('), ctx);
  const fire = (type, pointerId, extra = {}) => map.handlers[type]({ pointerId, pointerType: 'touch', button: 0,
    clientX: 50, clientY: 50, preventDefault() {}, ...extra });
  assert.equal(map.attrs['aria-label'], '按住拖动可观察战场');
  fire('pointerdown', 1); assert.ok(map.classes.has('is-peek')); assert.match(map.style.boxShadow, /rgba/);
  fire('pointerup', 2); assert.ok(map.classes.has('is-peek')); assert.equal(peek.pointerId, 1);
  fire('pointercancel', 1); assert.equal(peek.pointerId, null); assert.ok(!map.classes.has('is-peek')); assert.equal(map.style.boxShadow, '');
  for (const type of ['pointerup', 'lostpointercapture']) {
    fire('pointerdown', 3); fire(type, 3); assert.ok(!map.classes.has('is-peek'));
  }
  fire('pointerdown', 4); ctx.followHero(); assert.equal(peek.pointerId, null); assert.ok(!map.classes.has('is-peek'));
  fire('pointerdown', 5, { pointerType: 'mouse', button: 2 }); assert.deepEqual(calls, ['move']); assert.ok(!map.classes.has('is-peek'));
  // Exercise the actual registered listeners; a parked home screen is effectively hidden too.
  const window = new EventTarget(), document = new EventTarget();
  Object.assign(ctx, { window, document, pressed: new Set(), heldScoreboard: false,
    audio: { syncAreaSounds() {} }, resize() {} });
  runInNewContext(section(app, "window.addEventListener('blur'", 'const starCanvas'), ctx);
  function assertPeek(id) {
    assert.equal(peek.pointerId, id);
    assert.equal(map.classes.has('is-peek'), id !== null);
    if (id === null) assert.equal(map.style.boxShadow, '');
    else assert.match(map.style.boxShadow, /rgba/);
  }
  document.hidden = false;
  fire('pointerdown', 6); document.dispatchEvent(new Event('visibilitychange')); assertPeek(6);
  window.dispatchEvent(new Event('blur')); assertPeek(null);
  fire('pointerdown', 7); document.hidden = true;
  document.dispatchEvent(new Event('visibilitychange')); assertPeek(null);
  document.hidden = false;
  fire('pointerdown', 8); window.__starfallMobileRoom = {};
  document.dispatchEvent(new Event('visibilitychange')); assertPeek(null);
  // followHero() would force renderer.follow() if called with no active peek.
  window.dispatchEvent(new Event('blur'));
  document.dispatchEvent(new Event('visibilitychange'));
  delete window.__starfallMobileRoom; document.hidden = true;
  document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(idleFollows, 0, 'blur, hidden and parked events must not recenter an idle camera');
});

function feedExpiryFixture(type) {
  const timer = clock(), row = element();
  const feed = {
    children: [],
    get firstElementChild() { return this.children[0]; },
    append(child) { this.children.push(child); child.parentElement = this; },
  };
  row.classList.contains = key => row.classes.has(key);
  row.parentElement = null;
  Object.defineProperty(row, 'isConnected', { get: () => row.parentElement !== null });
  row.remove = () => {
    if (!row.isConnected) return;
    feed.children.splice(feed.children.indexOf(row), 1);
    row.parentElement = null;
  };
  row.animate = () => assert.fail('CSS owns the feed exit animation');
  const code = section(app, "if(['kill','tower','monster'].includes(e.type)){", "    if(e.type==='kill'){playKillSound");
  const append = () => runInNewContext(code, { ...timer, e: { type }, buildFeedRow: () => row, $: () => feed });
  return { timer, row, append };
}

test('GAP-548: feed holds 6500ms, fades right for 400ms and removes after another 420ms', () => {
  const { timer, row, append } = feedExpiryFixture('kill');
  const css = read('hud.css');
  assert.match(css, /\.killfeed \.feed-row\.is-out\{animation:kf-out \.4s ease-in forwards\}/);
  assert.match(css, /@keyframes kf-out\{from\{opacity:1;transform:translateX\(0\)\}to\{opacity:0;transform:translateX\(12px\)\}\}/);
  append();
  timer.advance(6499); assert.ok(row.isConnected); assert.ok(!row.classes.has('is-out'));
  timer.advance(1); assert.ok(row.classes.has('is-out'));
  timer.advance(419); assert.ok(row.isConnected); timer.advance(1); assert.ok(!row.isConnected);
});

test('GAP-548: reduced motion avoids animation and previously removed rows are ignored', () => {
  const { timer, row, append } = feedExpiryFixture('tower');
  assert.match(read('hud.css'), /@media\(prefers-reduced-motion:reduce\)\{\.killfeed \.feed-row\.is-out\{animation:none;opacity:0\}\}/);
  append(); timer.advance(6500); assert.ok(row.classes.has('is-out')); assert.ok(row.isConnected);
  timer.advance(419); assert.ok(row.isConnected); timer.advance(1); assert.ok(!row.isConnected);
  row.classes.clear(); append(); row.remove(); timer.advance(6920); assert.ok(!row.classes.has('is-out'));
});

// Exercise actual audio implementation in a VM with only the unrelated simulation
// import replaced. This keeps the focused tests runnable without browser/audio hardware.
function audioFixture() {
  const sandbox = { HEROES: [{ id: 'assassin', passive: { values: { threshold: .15 } } }],
    MAP: { camps: [], fountains: {}, cores: {} } };
  const code = audioSource.replace(/^import[^\n]+\n/m, '').replace(/^export /gm, '');
  const { GameAudio, spatialInput, locate } = runInNewContext(code + '\n({GameAudio,spatialInput,locate})', sandbox);
  const audio = new GameAudio(), sources = [], filters = [];
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, setTargetAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {} });
  const node = () => ({ connect(next) { this.next = next; }, disconnect() {}, start(...args) { this.starts = args; }, stop(t) { this.stopped = t; } });
  audio.ctx = { state: 'running', currentTime: 1, sampleRate: 48000,
    createBufferSource() { const n = node(); sources.push(n); return n; },
    createBiquadFilter() { const n = { ...node(), frequency: param(), Q: param() }; filters.push(n); return n; },
    createGain: () => ({ ...node(), gain: param() }), createStereoPanner: () => ({ ...node(), pan: param() }),
    createOscillator: () => ({ ...node(), frequency: param() }) };
  audio.sfxGain = audio.ctx.createGain(); audio.noiseBuffer = { duration: 2.5 };
  return { audio, spatialInput, locate, sources, filters };
}

test('GAP-538: loop with seeded variable offsets strictly below duration minus .3, preserving stop', () => {
  const { audio, sources } = audioFixture();
  let i = 0; audio._noiseRand = () => [.1, .5, .99999][i++];
  for (let j = 0; j < 3; j++) audio._noise(.12, .1, 1400, .2);
  assert.equal(sources.length, 3);
  for (const s of sources) { assert.equal(s.loop, true); assert.equal(s.starts[0], 1.2); assert.ok(s.starts[1] >= 0 && s.starts[1] < 2.2); assert.ok(s.stopped > 1.32); }
  assert.equal(new Set(sources.map(s => s.starts[1])).size, 3);
  audio.noiseBuffer = { duration: .2 }; audio._noiseRand = () => .9;
  audio._noise(); assert.equal(sources.at(-1).starts[1], 0); assert.equal(sources.at(-1).loop, true);
});

test('GAP-541: spatial LP only below 16000 Hz, with Q=.5; preserves gain and pan', () => {
  const { audio, spatialInput, locate, filters } = audioFixture(), target = audio.sfxGain;
  for (const lp of [null, 17000, 16000]) {
    const { input, nodes } = spatialInput(audio.ctx, target, { gain: .6, pan: .3, lp });
    assert.equal(input.gain.value, .6); assert.equal(nodes.length, 2); assert.equal(input.next.pan.value, .3); assert.equal(input.next.next, target);
  }
  assert.equal(filters.length, 0);
  const loc = locate(14, 0); assert.ok(loc.lp < 16000);
  const { input, nodes } = spatialInput(audio.ctx, target, loc);
  assert.equal(nodes.length, 3); assert.equal(input.next.type, 'lowpass'); assert.equal(input.next.frequency.value, loc.lp); assert.equal(input.next.Q.value, .5); assert.equal(input.next.next.next, target);
});

test('GAP-543: silent qualifying cues consume cooldown, but do not allocate voices or claim an announce slot', () => {
  for (const mode of ['mute', 'master', 'sfx']) {
    const { audio } = audioFixture();
    if (mode === 'mute') audio.setMuted(true); else audio.setVolumes({ [mode]: 0 });
    assert.equal(audio.play('ui'), false); assert.equal(audio.last.get('ui'), 1); assert.equal(audio.active.size, 0); assert.equal(audio.stats.played, 0);
    assert.equal(audio.play('ann_first_blood'), false); assert.equal(audio.last.get('ann_first_blood'), 1);
    if (mode === 'mute') audio.setMuted(false); else audio.setVolumes({ [mode]: .8 });
    audio.ctx.currentTime = 1.02; assert.equal(audio.play('ui'), false); assert.equal(audio.stats.throttled, 1);
    audio.ctx.currentTime = 1.06; assert.equal(audio.play('ui'), true); assert.equal(audio.stats.played, 1);
  }
});

test('GAP-543: invalid, locked and out-of-range cues do not consume; muted positional skills merge on unmute', () => {
  const { audio } = audioFixture(), listener = { x: 0, y: 0 }, pos = { x: 1, y: 1 };
  audio.setMuted(true);
  assert.equal(audio.play('unknown'), false); assert.equal(audio.play('attack', 'blue', { x: 200, y: 0 }, listener), false);
  assert.equal(audio.play('ui', 'blue', null, null, undefined, null, 0), false); assert.equal(audio.last.size, 0);
  audio.ctx.state = 'suspended'; assert.equal(audio.play('ui'), false); assert.equal(audio.last.size, 0); audio.ctx.state = 'running';
  const key = 'fx_tank_s1_impact'; assert.equal(audio.play(key, 'blue', pos, listener), false);
  assert.equal(audio.recentSkills.get(key).length, 1); audio.setMuted(false);
  audio.ctx.currentTime = 1.05; assert.equal(audio.play(key, 'blue', pos, listener), false); assert.equal(audio.stats.throttled, 1);
});
