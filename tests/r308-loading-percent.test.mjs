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
          let updated = performance.now();
          new MutationObserver(() => { updated = performance.now(); }).observe(percent, { childList: true });
          function sample() {
            if (panel.hidden && frames.length) {
              window.loadingFrames = frames;
              return;
            }
            if (!panel.hidden && !panel.classList.contains('is-closing')) {
              const p = panel.getBoundingClientRect(), r = percent.getBoundingClientRect();
              frames.push({
                time: Math.round(performance.now()), updated, text: percent.textContent, screen: window.__starfall.screen,
                visible: visible(panel) && visible(percent) && r.top >= p.top && r.bottom <= p.bottom &&
                  r.left >= p.left && r.right <= p.right && percent.scrollWidth <= percent.clientWidth
              });
            }
            requestAnimationFrame(sample);
          }
          requestAnimationFrame(sample);
        }, { once: true });
      });
      await page.evaluate(() => document.querySelector('#enter-match').click());
      await page.waitForFunction(() => window.loadingFrames, null, { timeout: 120000 });
      const frames = await page.evaluate(() => window.loadingFrames);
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
            JSON.stringify({ previous: frames[i - 1], current: f, maxDelta }));
        }
      }
      assert.ok(values[0] < 50);
      assert.ok(frames.some((f, i) => f.screen === 'battle' && values[i] >= 50 && values[i] < 100));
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
  const timers = new Map(), milestones = [], paints = [];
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
      if (node === percent) paints.push({ time: now, value: parseInt(value, 10) });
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
      now = timer.time;
      timer.callback();
      await flush();
    }
    now = until;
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
  return { advance, enter, game, panel, progress, percent, milestones, paints, timers, controller, loading };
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
  assert.equal(clock.percent.textContent, '100%');
  await clock.advance(799);
  assert.equal(clock.panel.classList.contains('is-closing'), false);
  await clock.advance(1);
  assert.equal(clock.panel.classList.contains('is-closing'), true);
  await clock.advance(400);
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
