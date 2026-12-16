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
        function visible(el) {
          const r = el.getBoundingClientRect(), s = getComputedStyle(el);
          return !el.hidden && s.display !== 'none' && s.visibility === 'visible' && +s.opacity >= .95 &&
            r.width > 0 && r.height > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
        }
        document.querySelector('#enter-match').addEventListener('click', () => {
          const frames = [];
          const middle = { samples: [], end: null };
          let updated = performance.now();
          function snapshot() {
            const time = performance.now();
            const p = panel.getBoundingClientRect(), r = percent.getBoundingClientRect();
            return {
              time, updated, text: percent.textContent, screen: window.__starfall.screen,
              visible: visible(panel) && visible(percent) && r.top >= p.top && r.bottom <= p.bottom &&
                r.left >= p.left && r.right <= p.right && percent.scrollWidth <= percent.clientWidth
            };
          }
          function sampleMiddle() {
            const value = parseInt(percent.textContent, 10);
            if (!panel.hidden && !panel.classList.contains('is-closing') &&
                window.__starfall.screen === 'battle' && value >= 50 && value < 100) {
              middle.samples.push(snapshot());
            } else if (middle.samples.length && middle.end == null) {
              middle.end = { time: performance.now(), text: percent.textContent,
                screen: window.__starfall.screen, hidden: panel.hidden,
                closing: panel.classList.contains('is-closing') };
            }
          }
          // Observe the actual readable state, not just renderer cadence. A
          // software-GL RAF gap can contain the entire 50..99 interval.
          const textObserver = new MutationObserver(() => {
            updated = performance.now();
            sampleMiddle();
          });
          textObserver.observe(percent, { childList: true });
          const panelObserver = new MutationObserver(sampleMiddle);
          panelObserver.observe(panel, { attributeFilter: ['hidden', 'class'] });
          const battleObserver = new MutationObserver(sampleMiddle);
          battleObserver.observe(document.querySelector('#battle'), { attributeFilter: ['hidden'] });
          function sample() {
            if (panel.hidden && frames.length) {
              textObserver.disconnect();
              panelObserver.disconnect();
              battleObserver.disconnect();
              window.loadingFrames = { frames, middle };
              return;
            }
            if (!panel.hidden && !panel.classList.contains('is-closing')) frames.push(snapshot());
            requestAnimationFrame(sample);
          }
          requestAnimationFrame(sample);
        }, { once: true });
      });
      await page.evaluate(() => document.querySelector('#enter-match').click());
      await page.waitForFunction(() => window.loadingFrames, null, { timeout: 120000 });
      const { frames, middle } = await page.evaluate(() => window.loadingFrames);
      const values = frames.map(f => parseInt(f.text, 10));
      assert.deepEqual(errors, []);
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
      const diagnostic = JSON.stringify({ frames, middle });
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
      assert.equal(values.at(-1), 100);
      assert.ok(frames.at(-1).time - frames[0].time >= 950);
    } finally {
      await browser.close();
      await server.close();
    }
  });
}

// Execute the real loading controller with a deterministic clock and a minimal
// DOM, so the deadline and load generation are tested even without Chromium.
function loadingClock({ rafDelay = Infinity, portraits = 'ready', stallMeter = false } = {}) {
  const source = readFileSync(new URL('../dist/hud.js', import.meta.url), 'utf8');
  const start = source.indexOf("  const loading = find('#loading'), panel = find('#match-loading');");
  const end = source.indexOf('  const renderFeedback = installCombatFeedback', start);
  assert.ok(start >= 0 && end > start);
  let now = 0, next = 0;
  const timers = new Map(), milestones = [], paints = [], frames = [];
  const schedule = (callback, delay) => {
    const id = ++next;
    if (!(stallMeter && delay === 16)) timers.set(id, { callback, time: now + delay });
    return id;
  };
  const cancel = id => timers.delete(id);
  const element = () => {
    const classes = new Set();
    return {
      hidden: true, textContent: '', style: { setProperty() {} },
      classList: {
        add: name => classes.add(name), remove: name => classes.delete(name),
        contains: name => classes.has(name), toggle() {}
      },
      setAttribute() {}, replaceChildren() {},
      append(...children) { this.firstChild = children[0]; },
      decode: () => portraits === 'ready' ? Promise.resolve() : new Promise(() => {})
    };
  };
  const nodes = Object.fromEntries(['loading', 'match-loading', 'loading-progress', 'loading-percent',
    'loading-blue', 'loading-red', 'loading-tip', 'loading-track'].map(id => ['#' + id, element()]));
  const loading = nodes['#loading'], panel = nodes['#match-loading'];
  const progress = nodes['#loading-progress'], percent = nodes['#loading-percent'];
  Object.defineProperty(progress, 'value', {
    set(value) { milestones.push({ time: now, value }); }, get() { return milestones.at(-1)?.value; }
  });
  const game = { screen: 'selection', world: null };
  const controller = runInNewContext(source.slice(start, end) + '\n({renderLoading})', {
    document: {
      defaultView: {
        performance: { now: () => now },
        requestAnimationFrame: cb => schedule(() => cb(now), rafDelay),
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
  async function advance(ms) {
    const until = now + ms;
    await flush();
    for (;;) {
      const due = [...timers].filter(([, timer]) => timer.time <= until)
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
    game.world = { player: { lane: 'mid' }, entities: [
      { type: 'hero', team: 'blue', isPlayer: true }, { type: 'hero', team: 'red' }
    ] };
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
  }, rafDelay);
  return { advance, enter, block, sampleFrame, frames, game, panel, progress, percent, milestones, paints, timers, controller, loading };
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
    assert.equal(result.closing.passive, 'none');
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
