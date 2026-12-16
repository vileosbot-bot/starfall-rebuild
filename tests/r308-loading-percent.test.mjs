import { HEROES } from '../dist/sim.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { launch, openGame, serveDist } from './browser-harness.mjs';

for (const [width, height] of [[320, 880], [844, 390], [390, 844]]) {
  test(`loading percentage stays readable across battle entry at ${width}×${height}`, async t => {
    const { browser, skip } = await launch();
    if (skip) return t.skip(skip);
    const server = await serveDist();
    try {
      const { page, errors } = await openGame(browser, server.url, { width, height, touch: true });
      await page.evaluate(() => {
        window.__starfall.select();
        const panel = document.querySelector('#match-loading');
        const percent = document.querySelector('#loading-percent');
        const progress = document.querySelector('#loading-progress');
        const track = document.querySelector('#loading-track');
        function visible(el) {
          const r = el.getBoundingClientRect(), s = getComputedStyle(el);
          return !el.hidden && s.display !== 'none' && s.visibility === 'visible' && +s.opacity >= .95 &&
            r.width > 0 && r.height > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
        }
        document.querySelector('#enter-match').addEventListener('click', () => {
          const frames = [];
          const middle = { samples: [], end: null };
          const final = { samples: [], end: null };
          let updated = performance.now(), previousText = percent.textContent, opened = false;
          function observeText() {
            if (previousText !== percent.textContent) {
              previousText = percent.textContent;
              updated = performance.now();
            }
          }
          function snapshot(time) {
            const p = panel.getBoundingClientRect(), r = percent.getBoundingClientRect();
            return {
              time, updated, text: percent.textContent, screen: window.__starfall.screen,
              visible: visible(panel) && visible(percent) && r.top >= p.top && r.bottom <= p.bottom &&
                r.left >= p.left && r.right <= p.right && percent.scrollWidth <= percent.clientWidth
            };
          }
          function phaseState() {
            return { time: performance.now(), text: percent.textContent, screen: window.__starfall.screen,
              hidden: panel.hidden, closing: panel.classList.contains('is-closing'),
              native: progress.value, meter: track.style.getPropertyValue('--loaded') };
          }
          let textObserver, panelObserver, battleObserver, frame, finished = false;
          function observePhases(fromFrame = false) {
            if (finished) return;
            observeText();
            const state = phaseState(), value = parseInt(state.text, 10);
            const readableBattle = !state.hidden && !state.closing && state.screen === 'battle';
            opened ||= !state.hidden;
            // One layout snapshot per callback, shared by the RAF and phase
            // evidence. Use one timestamp for the transition and its frame.
            const middleNow = readableBattle && value >= 50 && value < 100;
            const finalNow = readableBattle && state.text === '100%';
            const frameNow = fromFrame && !state.hidden && !state.closing;
            const observed = (frameNow || middleNow || finalNow) ? snapshot(state.time) : null;
            if (frameNow) frames.push(observed);
            if (middleNow) {
              middle.samples.push(observed);
            } else if (middle.samples.length && middle.end == null) {
              middle.end = state;
            }
            if (finalNow) {
              final.samples.push({ ...observed, native: state.native, meter: state.meter });
            } else if (final.samples.length && final.end == null) {
              final.end = state;
            }
            // Hidden is a real DOM transition, not a promise to get another
            // RAF. A slow renderer can miss the entire visible 100% interval.
            if (state.hidden && (opened || (state.screen === 'battle' && state.native === 100))) {
              finished = true;
              textObserver.disconnect();
              panelObserver.disconnect();
              battleObserver.disconnect();
              cancelAnimationFrame(frame);
              window.loadingFrames = { frames, middle, final, hidden: state };
            }
          }
          textObserver = new MutationObserver(() => observePhases());
          textObserver.observe(percent, { childList: true });
          panelObserver = new MutationObserver(() => observePhases());
          panelObserver.observe(panel, { attributeFilter: ['hidden', 'class'] });
          battleObserver = new MutationObserver(() => observePhases());
          battleObserver.observe(document.querySelector('#battle'), { attributeFilter: ['hidden'] });
          function sample() {
            observePhases(true);
            if (!finished) frame = requestAnimationFrame(sample);
          }
          frame = requestAnimationFrame(sample);
        }, { once: true });
      });
      await page.evaluate(() => document.querySelector('#enter-match').click());
      await page.waitForFunction(() => window.loadingFrames, null, { polling: 50, timeout: 120000 });
      const samples = await page.evaluate(() => window.loadingFrames);
      assert.deepEqual(errors, []);
      assertLoadingSamples(samples);
    } finally {
      await browser.close();
      await server.close();
    }
  });
}

function assertLoadingSamples({ frames, middle, final, hidden }) {
  const values = frames.map(f => parseInt(f.text, 10));
  for (const [i, f] of frames.entries()) {
    assert.ok(f.visible && /^\d+%$/.test(f.text), JSON.stringify(f));
    if (i) {
      const elapsed = f.updated - frames[i - 1].updated;
      // Keep the old 15-point cap for normal frames. Sparse samples may span
      // many meter ticks; compare the last text-update timestamps, since a
      // RAF immediately after a blocked task may sample the previous text.
      // One tick of sampling phase plus rounding covers timer/frame ordering.
      const maxDelta = Math.max(15, Math.ceil((elapsed + 16) / 9) + 1);
      assert.ok(values[i] >= values[i - 1] && values[i] - values[i - 1] <= maxDelta,
        JSON.stringify({ previous: frames[i - 1], current: f, elapsedMs: elapsed,
          deltaPoints: values[i] - values[i - 1], maxDeltaPoints: maxDelta }));
    }
  }
  assert.ok(values[0] < 50);
  // Keep the battle-middle contract even if no RAF sampled its window:
  // real DOM geometry/opacity must be valid throughout the observed
  // middle, and it must persist for a readable interval (not a transient
  // 75%->100% in one task). If RAF did sample that interval it must agree.
  const diagnostic = JSON.stringify({ frames, middle, final, hidden });
  assert.ok(middle.samples.length && middle.end != null, diagnostic);
  assert.ok(middle.samples.every(f => f.visible && f.screen === 'battle' &&
    /^\d+%$/.test(f.text) && parseInt(f.text, 10) >= 50 && parseInt(f.text, 10) < 100), diagnostic);
  const middleStart = middle.samples[0].time;
  assert.ok(middle.end.time - middleStart >= 150, diagnostic);
  assert.equal(middle.end.text, '100%', diagnostic);
  assert.equal(middle.end.screen, 'battle', diagnostic);
  assert.equal(middle.end.hidden || middle.end.closing, false, diagnostic);
  for (const f of frames.filter(f => f.time > middleStart && f.time < middle.end.time)) {
    assert.ok(f.visible && f.screen === 'battle' && parseInt(f.text, 10) >= 50 && parseInt(f.text, 10) < 100,
      diagnostic);
  }
  // A frame sample must remain truthful, but need not land in the final
  // interval. Require a real visible 100% publication, native/track
  // agreement, a continuous readable interval, and actual hidden at
  // 100%. Unlike a hidden-state read alone this cannot pass 75 -> hidden
  // or a same-task 100 -> hidden. Preserve the elapsed/readout rate check.
  assert.ok(final.samples.length && final.end != null && hidden, diagnostic);
  assert.ok(final.samples.every(f => f.visible && f.text === '100%' &&
    f.screen === 'battle' && f.native === 100 && f.meter === '100%'), diagnostic);
  const firstFull = final.samples[0];
  assert.equal(firstFull.time, middle.end.time, diagnostic);
  assert.equal(middle.end.native, 100, diagnostic);
  assert.equal(middle.end.meter, '100%', diagnostic);
  // The old final frame is now either an actual RAF 100 or the independently
  // witnessed DOM 100. In both cases enforce the same catch-up rate cap.
  const terminal = frames.at(-1).text === '100%' ? frames.at(-1) : firstFull;
  assert.equal(terminal.text, '100%', diagnostic);
  if (terminal === firstFull) {
    const previous = frames.at(-1);
    assert.ok(previous.time <= terminal.time, diagnostic);
    const maxDelta = Math.max(15, Math.ceil((terminal.updated - previous.updated + 16) / 9) + 1);
    assert.ok(100 - values.at(-1) <= maxDelta, diagnostic);
  }
  assert.ok(final.end.time - firstFull.time >= 150, diagnostic);
  assert.ok(final.end.time - frames[0].time >= 1200, diagnostic);
  // The observed 100% interval ends only with the actual fade or the
  // emergency deadline. It must not end on a lower percentage.
  assert.equal(final.end.text, '100%', diagnostic);
  assert.equal(final.end.native, 100, diagnostic);
  assert.equal(final.end.meter, '100%', diagnostic);
  assert.equal(final.end.screen, 'battle', diagnostic);
  assert.ok(final.end.hidden || final.end.closing, diagnostic);
  assert.ok(hidden.hidden && !hidden.closing && hidden.time >= final.end.time, diagnostic);
  assert.equal(hidden.text, '100%', diagnostic);
  assert.equal(hidden.native, 100, diagnostic);
  assert.equal(hidden.meter, '100%', diagnostic);
  assert.equal(hidden.screen, 'battle', diagnostic);
}

test('r315 sparse final RAF requires real visible 100% evidence and hidden completion', () => {
  const sample = (time, updated, text, screen = 'battle') => ({ time, updated, text, screen, visible: true });
  const full = { ...sample(1050, 1050, '100%'), native: 100, meter: '100%' };
  const state = { time: 1400, text: '100%', screen: 'battle', hidden: false,
    closing: true, native: 100, meter: '100%' };
  const evidence = {
    frames: [sample(10, 10, '1%', 'selection'), sample(700, 700, '75%')],
    middle: { samples: [sample(700, 700, '75%')], end: { ...state, time: 1050, closing: false } },
    final: { samples: [full], end: state },
    hidden: { ...state, time: 1800, closing: false, hidden: true }
  };
  assert.equal(evidence.frames.at(-1).text, '75%'); // CI failure shape
  assert.doesNotThrow(() => assertLoadingSamples(evidence));
  // An actually stuck/aborted loader, transient or unreadable final text,
  // inaccurate native/track values, or insufficient middle dwell still fail.
  for (const change of [
    e => { e.final.samples = []; },
    e => { e.final.samples[0].visible = false; },
    e => { e.final.end.time = 1050; },
    e => { e.hidden.text = '75%'; },
    e => { e.hidden.hidden = false; },
    e => { e.hidden.meter = '99%'; },
    e => { e.middle.end.time = 800; },
    e => { e.final.samples[0].updated = 701; }
  ]) {
    const bad = structuredClone(evidence);
    change(bad);
    assert.throws(() => assertLoadingSamples(bad), assert.AssertionError);
  }
});

// Execute the real loading controller with a deterministic clock and a minimal
// DOM, so the deadline and load generation are tested even without Chromium.
function loadingClock({ rafDelay = Infinity, portraits = 'ready', stallMeter = false, prioritized = false, exposure } = {}) {
  const source = readFileSync(new URL('../dist/hud.js', import.meta.url), 'utf8');
  const start = source.indexOf("  const loading = find('#loading'), panel = find('#match-loading');");
  const end = source.indexOf('  const renderFeedback = installCombatFeedback', start);
  assert.ok(start >= 0 && end > start);
  let now = 0, next = 0;
  const timers = new Map(), milestones = [], paints = [], frames = [], phases = [];
  const schedule = (callback, delay, kind = 'timer') => {
    const id = ++next;
    if (!(stallMeter && kind === 'timer' && delay === 16)) timers.set(id, { callback, time: now + delay, kind });
    return id;
  };
  const cancel = id => timers.delete(id);
  const element = () => {
    const classes = new Set();
    return {
      hidden: true, textContent: '', style: { setProperty() {} },
      classList: {
        add: name => { classes.add(name); if (name === 'is-closing') phases.push({ time: now, closing: true }); },
        remove: name => classes.delete(name),
        contains: name => classes.has(name), toggle() {}
      },
      setAttribute() {}, replaceChildren() {},
      append(...children) { this.children = children; this.firstChild = children[0]; },
      querySelector(selector) { return this.children.find(el => '.' + el.className === selector); },
      decode: () => portraits === 'ready' ? Promise.resolve() : new Promise(() => {})
    };
  };
  const nodes = Object.fromEntries(['loading', 'match-loading', 'loading-progress', 'loading-percent',
    'loading-blue', 'loading-red', 'loading-tip', 'loading-track', 'loading-hero', 'loading-stage',
    'loading-difficulty', 'loading-enemy'].map(id => ['#' + id, element()]));
  const loading = nodes['#loading'], panel = nodes['#match-loading'];
  const progress = nodes['#loading-progress'], percent = nodes['#loading-percent'];
  let hidden = panel.hidden;
  Object.defineProperty(panel, 'hidden', {
    get() { return hidden; },
    set(value) {
      if (value && !hidden) phases.push({ time: now, hidden: true });
      hidden = value;
    }
  });
  Object.defineProperty(progress, 'value', {
    set(value) { milestones.push({ time: now, value }); }, get() { return milestones.at(-1)?.value; }
  });
  const game = { screen: 'selection', world: null };
  // Only the visibility cases supply browser geometry. Preserve the original
  // timer/RAF harness for hosts that cannot inspect a layout.
  if (exposure) {
    for (const node of Object.values(nodes)) {
      node.getBoundingClientRect = () => ({
        left: 0, top: 0, right: 320, bottom: 880, width: 320, height: 880
      });
      node.contains = hit => hit === panel;
    }
    for (const side of ['blue', 'red']) {
      nodes['#loading-' + side].replaceChildren = function (...cards) { this.children = cards; };
    }
  }
  const controller = runInNewContext(source.slice(start, end) + '\n({renderLoading})', {
    HEROES,
    document: {
      elementFromPoint: exposure && (() => exposure.covered ? null : panel),
      get hidden() { return exposure?.hidden; },
      defaultView: {
        innerWidth: exposure?.layout?.width ?? 320, innerHeight: exposure?.layout?.height ?? 880,
        visualViewport: exposure?.viewport,
        getComputedStyle: () => ({display: 'block', visibility: 'visible', opacity: '1'}),
        scheduler: prioritized ? { postTask: (cb, { delay }) => schedule(cb, delay, 'posted') } : undefined,
        performance: { now: () => now },
        requestAnimationFrame: cb => schedule(() => cb(now), rafDelay, 'raf'),
        cancelAnimationFrame: cancel
      },
      createElement: element
    },
    find: selector => nodes[selector],
    setText: (node, value) => {
      node.textContent = value;
      if (node === percent) paints.push({ time: now, value: parseInt(value, 10),
        screen: game.screen, hidden: panel.hidden, closing: panel.classList.contains('is-closing') });
    },
    readGame: () => game, portraitURL: () => '', setTimeout: schedule, clearTimeout: cancel
  });
  const flush = () => new Promise(resolve => setImmediate(resolve));
  async function advance(ms, { rafOnly = false, postedOnly = false } = {}) {
    const until = now + ms;
    await flush();
    for (;;) {
      const due = [...timers].filter(([, timer]) => timer.time <= until && (!rafOnly || timer.kind === 'raf')
        && (!postedOnly || timer.kind === 'posted'))
        .sort((a, b) => a[1].time - b[1].time || a[0] - b[0])[0];
      if (!due) break;
      const [id, timer] = due;
      timers.delete(id);
      // A due callback cannot run during a synchronous main-thread block;
      // after unblocking all overdue callbacks see the real, later clock.
      now = Math.max(now, timer.time);
      timer.callback();
      await flush();
    }
    now = Math.max(now, until);
  }
  async function enter() {
    loading.hidden = false;
    controller.renderLoading();
    await advance(80);
    game.screen = 'battle';
    game.world = { player: { heroId: 'mage', lane: 'mid' }, entities: [
      { type: 'hero', heroId: 'mage', team: 'blue', isPlayer: true }, { type: 'hero', heroId: 'mage', team: 'red' }
    ] };
    if (exposure) game.world.entities = Array.from({ length: 5 }, () => game.world.entities).flat();
    loading.hidden = true;
    controller.renderLoading();
    await advance(0);
  }
  const block = ms => { now += ms; };
  const sampleFrame = (drawWork = 0) => schedule(() => {
    frames.push({
      time: now, value: parseInt(percent.textContent, 10), screen: game.screen,
      hidden: panel.hidden, closing: panel.classList.contains('is-closing')
    });
    // Other callbacks/render work in the same RAF batch can block its
    // eventual paint. A timer posted from RAF cannot run until this work ends.
    now += drawWork;
  }, rafDelay, 'raf');
  return { advance, enter, block, sampleFrame, frames, game, panel, progress, percent, milestones, paints, timers, controller, loading, phases };
}

for (const rafDelay of [Infinity, 2000, 500, 1000/60]) {
  test(`r311 elapsed loading lifecycle with RAF interval ${rafDelay}ms`, async () => {
    const clock = loadingClock({ rafDelay });
    await clock.enter();
    assert.deepEqual(clock.milestones.map(p => p.value), [0, 50, 100]);
    assert.equal(clock.panel.hidden, false);
    await clock.advance(500);
    assert.ok(clock.paints.some(p => p.value >= 50 && p.value < 100));
    assert.ok(clock.paints.every((p, i, all) => !i || (p.value >= all[i-1].value && p.value - all[i-1].value <= 15)));
    await clock.advance(400);
    assert.equal(clock.percent.textContent, '100%');
    assert.equal(clock.panel.classList.contains('is-closing'), false);
    // The final paint opportunity is bounded even without RAF; the hold and
    // fade retain their own timers. Sample the exact closing state on the clock.
    const closingDeadline = 1700;
    let elapsed = 900;
    while (!clock.panel.classList.contains('is-closing') && elapsed < closingDeadline) {
      await clock.advance(10);
      elapsed += 10;
    }
    assert.equal(clock.panel.classList.contains('is-closing'), true);
    assert.equal(clock.panel.hidden, false);
    await clock.advance(400);
    assert.equal(clock.panel.hidden, true);
    assert.equal(clock.panel.classList.contains('is-closing'), false);
    assert.equal(clock.timers.size, 0);
  });
}

test('posted tasks finish a native-ready 66% panel when both timers and RAF stall', async () => {
  const clock = loadingClock({ rafDelay: 16, prioritized: true });
  await clock.enter();
  await clock.advance(528);
  assert.equal(clock.progress.value, 100);
  assert.equal(clock.percent.textContent, '66%');
  const middle = clock.paints.at(-1);
  await clock.advance(1972, { postedOnly: true });
  const full = clock.paints.find(p => p.value === 100);
  assert.ok(full && !full.hidden && !full.closing && full.time - middle.time >= 150);
  assert.ok(clock.phases.find(p => p.closing).time - full.time >= 50);
  assert.equal(clock.panel.hidden, true);
});

test('r311 completion watchdog works even when meter ticks never run', async () => {
  const clock = loadingClock({ stallMeter: true });
  await clock.enter();
  assert.equal(clock.progress.value, 100);
  assert.equal(clock.percent.textContent, '0%');
  await clock.advance(899);
  assert.equal(clock.panel.classList.contains('is-closing'), false);
  await clock.advance(1);
  assert.equal(clock.percent.textContent, '75%');
  assert.equal(clock.panel.hidden, false);
  await clock.advance(399);
  assert.equal(clock.percent.textContent, '75%');
  await clock.advance(1);
  assert.equal(clock.percent.textContent, '100%');
  await clock.advance(799);
  assert.equal(clock.panel.classList.contains('is-closing'), false);
  await clock.advance(1);
  assert.equal(clock.panel.classList.contains('is-closing'), true);
  await clock.advance(400);
  assert.equal(clock.panel.hidden, true);
  assert.equal(clock.timers.size, 0);
});

test('r312 overdue first battle tick and watchdog retain a middle frame before completion', async () => {
  const clock = loadingClock({ rafDelay: 200 });
  await clock.enter();
  assert.equal(clock.progress.value, 100);
  // Simulate a synchronous battle draw spanning both the 16ms meter tick
  // and the ready+900ms watchdog. No timers/RAF execute during the block.
  clock.block(1000);
  await clock.advance(0);
  assert.equal(clock.percent.textContent, '75%');
  assert.equal(clock.panel.hidden, false);
  clock.sampleFrame();
  await clock.advance(199);
  assert.equal(clock.percent.textContent, '75%');
  assert.equal(clock.panel.classList.contains('is-closing'), false);
  await clock.advance(1);
  // Gate and test sample run in the same RAF batch; completion must be a
  // later task, not change the text inside the witnessing RAF callback.
  assert.deepEqual(clock.frames, [{ time: 1280, value: 75, screen: 'battle', hidden: false, closing: false }]);
  assert.equal(clock.percent.textContent, '75%');
  await clock.advance(199);
  assert.equal(clock.percent.textContent, '75%');
  await clock.advance(1);
  assert.equal(clock.percent.textContent, '100%');
  const first = clock.paints.find(p => p.screen === 'battle' && !p.hidden && p.value >= 50 && p.value < 100);
  const final = clock.paints.find(p => p.value === 100);
  assert.ok(final.time - first.time >= 180);
  assert.ok(final.time - clock.frames[0].time >= 200);
  await clock.advance(900);
  assert.equal(clock.panel.hidden, true);
  assert.equal(clock.timers.size, 0);
});

test('r312 no frame within the middle window still holds the real middle and closes', async () => {
  const clock = loadingClock({ rafDelay: Infinity });
  await clock.enter();
  clock.block(1000);
  await clock.advance(0);
  assert.equal(clock.percent.textContent, '75%');
  await clock.advance(399);
  assert.equal(clock.percent.textContent, '75%');
  assert.equal(clock.panel.hidden, false);
  await clock.advance(1);
  assert.equal(clock.percent.textContent, '100%');
  await clock.advance(1200);
  assert.equal(clock.panel.hidden, true);
  assert.equal(clock.timers.size, 0);
});

test('r312 sparse RAF sampling can miss an otherwise readable middle interval', async () => {
  const clock = loadingClock({ rafDelay: 1100 });
  await clock.enter();
  clock.sampleFrame();
  await clock.advance(1100);
  const middle = clock.paints.find(p => p.screen === 'battle' && !p.hidden && !p.closing &&
    p.value >= 50 && p.value < 100);
  const final = clock.paints.find(p => p.value === 100);
  assert.ok(middle && final && final.time - middle.time >= 180);
  assert.equal(clock.frames.length, 1);
  assert.equal(clock.frames[0].value, 100); // sampling alone would falsely fail
  assert.equal(clock.frames[0].hidden, false);
  await clock.advance(1400);
  assert.equal(clock.panel.hidden, true);
});

test('r312 changing matches cancels a pending middle gate', async () => {
  const clock = loadingClock({ rafDelay: Infinity });
  await clock.enter();
  clock.block(1000);
  await clock.advance(0);
  assert.equal(clock.percent.textContent, '75%');
  await clock.enter();
  await clock.advance(320);
  // The old gate would now have expired; it must not paint 100 or close
  // the new match. Its own meter should still follow the new load.
  assert.ok(parseInt(clock.percent.textContent, 10) < 50);
  assert.equal(clock.panel.hidden, false);
  assert.equal(clock.panel.classList.contains('is-closing'), false);
  await clock.advance(2180);
  assert.equal(clock.panel.hidden, true);
  assert.equal(clock.timers.size, 0);
});

test('r313 slow 139ms witnessing RAF cannot consume the middle hold or violate the original rate', async () => {
  // The CI diagnostic had 75% sampled 139ms after its update and a 25-point
  // increase 180.6ms after that update (old allowed delta: 23 points).
  const clock = loadingClock({ rafDelay: 139 });
  await clock.enter();
  clock.block(1000);
  await clock.advance(0);
  assert.equal(clock.percent.textContent, '75%');
  clock.sampleFrame();
  await clock.advance(139);
  assert.equal(clock.frames[0].value, 75);
  await clock.advance(41.6);
  assert.equal(clock.percent.textContent, '75%');
  await clock.advance(160);
  assert.equal(clock.percent.textContent, '100%');
  const middle = clock.paints.find(p => p.screen === 'battle' && p.value === 75);
  const final = clock.paints.find(p => p.value === 100);
  const allowed = Math.max(15, Math.ceil((final.time - middle.time + 16) / 9) + 1);
  assert.ok(final.value - middle.value <= allowed);
  assert.ok(final.time - clock.frames[0].time >= 200);
  await clock.advance(1200);
  assert.equal(clock.panel.hidden, true);
  assert.equal(clock.timers.size, 0);
});

test('r313 fast witnessing RAF still waits for a rate-valid 75-to-100 transition', async () => {
  const clock = loadingClock({ rafDelay: 16 });
  await clock.enter();
  clock.block(1000);
  await clock.advance(0);
  assert.equal(clock.percent.textContent, '75%');
  clock.sampleFrame();
  await clock.advance(216); // first paint opportunity + 200ms hold
  assert.equal(clock.percent.textContent, '75%'); // 25 points still need more time
  await clock.advance(24);
  assert.equal(clock.percent.textContent, '75%');
  await clock.advance(1);
  assert.equal(clock.percent.textContent, '100%');
  const middle = clock.paints.find(p => p.screen === 'battle' && p.value === 75);
  const final = clock.paints.find(p => p.value === 100);
  assert.equal(final.time - middle.time, 241); // 25 * 9ms + publication allowance
  await clock.advance(1200);
  assert.equal(clock.panel.hidden, true);
});

test('r313 a blocked remainder of the witnessing RAF batch cannot spend the readable hold', async () => {
  const clock = loadingClock({ rafDelay: 139 });
  await clock.enter();
  clock.block(1000);
  await clock.advance(0);
  clock.sampleFrame(120);
  await clock.advance(139);
  await clock.advance(0); // drain tasks overdue during the expensive frame
  assert.equal(clock.percent.textContent, '75%');
  await clock.advance(199);
  assert.equal(clock.percent.textContent, '75%');
  await clock.advance(1);
  assert.equal(clock.percent.textContent, '100%');
  const final = clock.paints.find(p => p.value === 100);
  assert.ok(final.time - clock.frames[0].time >= 120 + 200);
  await clock.advance(1200);
  assert.equal(clock.panel.hidden, true);
  assert.equal(clock.timers.size, 0);
});

test('r313 native-ready deadline cannot restart the serial fade chain after a long main-thread block', async () => {
  const clock = loadingClock();
  await clock.enter();
  assert.equal(clock.progress.value, 100);
  clock.block(7000); // no JS work is possible here, including any timeout
  await clock.advance(0);
  // At the first available tasks after the absolute deadline, the panel
  // must be gone rather than starting a fresh middle/paint/hold/fade chain.
  assert.equal(clock.percent.textContent, '100%');
  assert.equal(clock.panel.hidden, true);
  assert.equal(clock.panel.classList.contains('is-closing'), false);
  assert.equal(clock.timers.size, 0);

  const late = loadingClock();
  await late.enter();
  await late.advance(900);
  assert.equal(late.percent.textContent, '100%');
  assert.equal(late.panel.hidden, false);
  late.block(1700); // late final-paint/hold callbacks must not add fresh waits
  await late.advance(0);
  assert.equal(late.panel.hidden, true);
  assert.equal(late.panel.classList.contains('is-closing'), false);
  assert.equal(late.timers.size, 0);
});

test('r313 a closing panel remains nonpersistent when the 400ms hide callback is overdue', async () => {
  const clock = loadingClock();
  await clock.enter();
  await clock.advance(1700);
  assert.equal(clock.panel.classList.contains('is-closing'), true);
  assert.equal(clock.panel.hidden, false);
  clock.block(7000);
  await clock.advance(0);
  assert.equal(clock.panel.hidden, true);
  assert.equal(clock.panel.classList.contains('is-closing'), false);
  assert.equal(clock.timers.size, 0);
});

test('r313 the absolute deadline is cancelled for a new load generation', async () => {
  const clock = loadingClock();
  await clock.enter();
  await clock.advance(1900);
  await clock.enter();
  await clock.advance(600); // crosses the previous generation's deadline
  assert.equal(clock.panel.hidden, false);
  assert.equal(clock.panel.classList.contains('is-closing'), false);
  await clock.advance(1900);
  assert.equal(clock.panel.hidden, true);
  assert.equal(clock.timers.size, 0);
});

test('r311 portrait timeout still closes and stale completion cannot hide a new match', async () => {
  const clock = loadingClock({ portraits: 'pending' });
  await clock.enter();
  await clock.advance(2199);
  assert.equal(clock.progress.value, 50);
  assert.equal(clock.panel.hidden, false);
  await clock.advance(1);
  assert.equal(clock.progress.value, 100);
  await clock.advance(2100);
  assert.equal(clock.panel.hidden, true);
  assert.equal(clock.timers.size, 0);

  const reentry = loadingClock();
  await reentry.enter();
  await reentry.advance(1700);
  assert.equal(reentry.panel.classList.contains('is-closing'), true);
  await reentry.enter(); // cancel the previous fade while it is in progress
  await reentry.advance(400);
  assert.equal(reentry.panel.hidden, false);
  assert.equal(reentry.panel.classList.contains('is-closing'), false);
  await reentry.advance(1700);
  assert.equal(reentry.panel.hidden, true);
  assert.equal(reentry.timers.size, 0);
});

test('r315 portrait timeout cannot start a fresh close budget after a blocked battle entry', async () => {
  const clock = loadingClock({ portraits: 'pending' });
  await clock.enter();
  assert.equal(clock.progress.value, 50);
  // Both decode deadline and entire battle-entry budget pass in the block.
  clock.block(5000);
  await clock.advance(0);
  assert.deepEqual(clock.milestones.map(p => p.value), [0, 50, 100]);
  assert.equal(clock.percent.textContent, '100%');
  assert.equal(clock.panel.hidden, true);
  assert.equal(clock.panel.classList.contains('is-closing'), false);
  assert.equal(clock.timers.size, 0);
});

for (const portraits of ['ready', 'pending']) {
  for (const rafDelay of [16, 139, 500]) {
    test(`r315 RAF-only battle scheduling recovers all overdue tasks (${portraits}, ${rafDelay}ms)`, async () => {
      const clock = loadingClock({ portraits, rafDelay });
      await clock.enter();
      // Execute no native timer callbacks, only real RAF deliveries on the
      // fake clock. A renderer monopolizing timer turns must still progress.
      await clock.advance(4700 + rafDelay, { rafOnly: true });
      assert.deepEqual(clock.milestones.map(p => p.value), [0, 50, 100]);
      const middle = clock.paints.find(p => p.screen === 'battle' && !p.hidden && p.value >= 50 && p.value < 100);
      const full = clock.paints.find(p => p.screen === 'battle' && !p.hidden && p.value === 100);
      const closed = clock.phases.find(p => p.hidden);
      const closing = clock.phases.find(p => p.closing);
      assert.ok(middle && full && closed, JSON.stringify(clock.paints));
      assert.ok(full.time - middle.time >= 150);
      assert.ok((closing?.time ?? closed.time) - full.time >= 150);
      assert.ok(closed.time <= 80 + 4700 + rafDelay);
      assert.equal(clock.percent.textContent, '100%');
      assert.equal(clock.panel.hidden, true);
      assert.equal(clock.panel.classList.contains('is-closing'), false);
      assert.equal(clock.timers.size, 0);
    });
  }
}

test('r315 an expensive final RAF batch cannot consume the 100% hold', async () => {
  const clock = loadingClock({ rafDelay: 139 });
  await clock.enter();
  clock.block(1000);
  await clock.advance(0);
  assert.equal(clock.percent.textContent, '75%');
  await clock.advance(339); // 139ms RAF witness + 200ms middle hold
  assert.equal(clock.percent.textContent, '100%');
  clock.sampleFrame(350);
  await clock.advance(139);
  await clock.advance(0); // overdue post-frame task, after the expensive batch
  assert.equal(clock.panel.hidden, false);
  assert.equal(clock.panel.classList.contains('is-closing'), false);
  await clock.advance(299);
  assert.equal(clock.panel.classList.contains('is-closing'), false);
  await clock.advance(1);
  assert.equal(clock.panel.classList.contains('is-closing'), true);
  await clock.advance(400);
  assert.equal(clock.panel.hidden, true);
  assert.equal(clock.timers.size, 0);
});

test('r311 loading reaches 100 and closes within 2.6s with RAF stopped', async t => {
  const { browser, skip } = await launch();
  if (skip) return t.skip(skip);
  const server = await serveDist();
  try {
    const { page, errors } = await openGame(browser, server.url, {
      query: '?renderer=2d', width: 844, height: 390, installClock: true
    });
    await page.evaluate(async () => {
      const panel = document.querySelector('#match-loading');
      const progress = document.querySelector('#loading-progress');
      const percent = document.querySelector('#loading-percent');
      const track = document.querySelector('#loading-track');
      const state = window.r311Loading = { milestones: [], middle: false };
      new MutationObserver(() => {
        state.milestones.push(progress.value);
        if (progress.value === 100) state.ready = performance.now();
      }).observe(progress, { attributeFilter: ['value'] });
      new MutationObserver(() => {
        const value = parseInt(percent.textContent, 10);
        if (!panel.hidden && value >= 50 && value < 100) state.middle = true;
      }).observe(percent, { childList: true });
      new MutationObserver(() => {
        if (panel.classList.contains('is-closing') && !state.closing) {
          state.closing = {
            time: performance.now(), text: percent.textContent,
            meter: track.style.getPropertyValue('--loaded'),
            passive: getComputedStyle(panel).pointerEvents
          };
        }
        if (panel.hidden && state.ready != null && state.hidden == null) {
          state.hidden = performance.now();
        }
      }).observe(panel, { attributeFilter: ['class', 'hidden'] });
      const game = window.__starfall;
      game.freeze();
      await game.start({ heroId: 'fighter', seed: 1122 });
      // App startup itself needs one RAF, so stall only once the world is
      // playable. Already queued callbacks may run once, but none can recur.
      window.requestAnimationFrame = () => 0;
    });
    await page.waitForFunction(() => window.r311Loading.ready != null, null, { polling: 50 });
    await page.clock.runFor(2600);
    const result = await page.evaluate(() => ({
      ...window.r311Loading, panelHidden: document.querySelector('#match-loading').hidden,
      stillClosing: document.querySelector('#match-loading').classList.contains('is-closing')
    }));
    assert.deepEqual(result.milestones, [0, 50, 100]);
    assert.ok(result.middle, JSON.stringify(result));
    assert.ok(result.closing && result.hidden != null, JSON.stringify(result));
    assert.equal(result.closing.text, '100%');
    assert.equal(result.closing.meter, '100%');
    assert.equal(result.closing.passive, 'auto');
    assert.ok(result.hidden - result.ready <= 2600, JSON.stringify(result));
    assert.ok(result.hidden - result.closing.time >= 390, JSON.stringify(result));
    assert.equal(result.panelHidden, true);
    assert.equal(result.stillClosing, false);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await server.close();
  }
});

test('covered, background or clipped time cannot spend the readable match-entry hold', async () => {
  for (const cause of ['covered', 'hidden', 'clipped']) {
    const exposure = { viewport: {width: 320, height: 880} };
    const clock = loadingClock({rafDelay: 16, exposure});
    await clock.enter();
    await clock.advance(250);
    if (cause === 'clipped') exposure.viewport.width = 200;
    else exposure[cause] = true;
    await clock.advance(300);
    exposure.viewport.width = 320;
    exposure[cause] = false;
    await clock.advance(1200);
    assert.equal(clock.panel.hidden, false, cause);
    assert.equal(clock.panel.classList.contains('is-closing'), false, cause);
    assert.equal(clock.percent.textContent, '100%', cause);
    await clock.advance(700);
    const fade = clock.phases.find(p => p.closing);
    assert.ok(fade && fade.time - (80 + 550) >= 1200, cause);
    assert.equal(clock.panel.hidden, true, cause);
    assert.equal(clock.timers.size, 0, cause);
  }
});

test('permanently covered entry keeps the native-ready hard deadline', async () => {
  const clock = loadingClock({rafDelay: 16, exposure: {covered: true}});
  await clock.enter();
  await clock.advance(2500);
  assert.equal(clock.panel.hidden, true);
  assert.equal(clock.percent.textContent, '100%');
  assert.equal(clock.timers.size, 0);
});

test('entry, resize and viewport pan fit the visible glass, not the wider layout', async () => {
  const events = new Map();
  const viewport = {
    width: 320, height: 880, offsetLeft: 0, offsetTop: 0,
    addEventListener(type, fn) { events.set(type, fn); }
  };
  const clock = loadingClock({rafDelay: 16, exposure: {viewport, layout: {width: 339, height: 933}}});
  await clock.enter();
  const box = () => ['left', 'top', 'width', 'height'].map(key => clock.panel.style[key]);
  assert.deepEqual(box(), ['0px', '0px', '320px', '880px']);
  Object.assign(viewport, {width: 310, height: 720});
  events.get('resize')();
  assert.deepEqual(box(), ['0px', '0px', '310px', '720px']);
  Object.assign(viewport, {offsetLeft: 7, offsetTop: 9});
  events.get('scroll')();
  assert.deepEqual(box(), ['7px', '9px', '310px', '720px']);
  await clock.advance(2500);
  assert.equal(clock.panel.hidden, true);
  viewport.offsetLeft = 10;
  events.get('scroll')();
  assert.equal(clock.panel.style.left, '7px', 'closed panel ignores viewport changes');
});
