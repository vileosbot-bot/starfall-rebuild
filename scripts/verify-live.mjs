/**
 * Post-deployment smoke gate. Default: node scripts/verify-live.mjs --expect BUILD_ID
 * Loopback fixtures only: add --url http://127.0.0.1:PORT/ (not a deployment input).
 * Exit nonzero on every failed assertion; the JSON records failures and partial evidence.
 */
import { createHash } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';

const production = 'https://starfall-961.pages.dev/';
const viewports = [
  { name: 'inside-landscape', width: 1104, height: 920 },
  { name: 'inside-portrait', width: 920, height: 1104 },
  { name: 'outside-landscape', width: 844, height: 390 },
  { name: 'outside-portrait', width: 390, height: 844 },
];
const slow3g = {
  offline: false, latency: 200, downloadThroughput: 500_000 / 8,
  uploadThroughput: 500_000 / 8, connectionType: 'cellular3g',
};
const isBuildId = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:+-]{0,159}$/.test(value);
const fail = (code, message) => { throw Object.assign(new Error(message), { code }); };

function rootUrl(raw) {
  let url;
  try { url = new URL(raw); } catch { fail('BAD_TARGET', 'Expected the production root or an explicit loopback HTTP root'); }
  const loopback = url.protocol === 'http:' && ['127.0.0.1', '[::1]'].includes(url.hostname) && url.port &&
    url.href === `${url.origin}/`;
  if (url.href !== production && !loopback) {
    fail('BAD_TARGET', 'Only the exact production root or an explicit loopback HTTP root is allowed; no credentials, path, query or fragment');
  }
  return url.href;
}

async function waitForVersion(base, expect, attempts, observations) {
  const version = new URL('/version.json', base);
  for (let i = 1; i <= attempts; i++) {
    const row = { attempt: i, at: new Date().toISOString(), url: version.href };
    observations.push(row);
    try {
      // No cache-busting query, no fallback or redirect to another resource.
      const response = await fetch(version, { redirect: 'error', signal: AbortSignal.timeout(8_000) });
      row.httpStatus = response.status;
      row.contentType = response.headers.get('content-type');
      row.cacheStatus = response.headers.get('cf-cache-status');
      row.age = response.headers.get('age');
      if (response.status !== 200 || !/^application\/json(?:\s*;|$)/i.test(row.contentType || '')) {
        await response.body?.cancel();
        row.result = 'VERSION_UNAVAILABLE';
      } else {
        const json = await response.json();
        if (!isBuildId(json?.buildId)) row.result = 'VERSION_UNAVAILABLE';
        else {
          row.buildId = json.buildId;
          row.result = row.buildId === expect ? 'MATCH' : 'VERSION_MISMATCH';
        }
      }
    } catch {
      row.result = 'VERSION_UNAVAILABLE';
    }
    console.log(`[version ${i}/${attempts}] ${row.result} ${row.httpStatus ?? ''} ${row.buildId ?? row.contentType ?? ''}`.trimEnd());
    if (row.result === 'MATCH') return;
    if (i < attempts) await sleep(5_000);
  }
  const last = observations.at(-1);
  if (last.result === 'VERSION_MISMATCH') fail(last.result, `version.json expected ${expect}, received ${last.buildId}`);
  fail('VERSION_UNAVAILABLE', 'No matching version.json; the last response was not a usable build sidecar');
}

async function usingPage(browser, base, viewport, task, { touch = false } = {}) {
  const context = await browser.newContext({
    viewport, screen: viewport, deviceScaleFactor: 1, hasTouch: touch, isMobile: touch,
    serviceWorkers: 'block',
  });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(20_000);
    page.setDefaultNavigationTimeout(60_000);
    // Only initiate same-origin navigations to the root or room landing page.
    // Final destinations are also checked; no room creation/join action.
    const lobbyRoutes = ['/', '/coop-game.html', '/coop-game', '/coop-game/'];
    await page.route('**/*', route => {
      if (!route.request().isNavigationRequest()) return route.continue();
      const to = new URL(route.request().url());
      return to.origin === new URL(base).origin && lobbyRoutes.includes(to.pathname) && to.href === to.origin + to.pathname
        ? route.continue() : route.abort('blockedbyclient');
    });
    return await task(page, context);
  } finally {
    await context.close();
  }
}

async function home(page, base, expect, observation) {
  // `commit` exposes an unexpected destination early, but wait for the real
  // document to boot before comparing the direct, read-only build string.
  const response = await page.goto(base, { waitUntil: 'commit' });
  observation.requestedUrl = base;
  observation.finalUrl = page.url();
  observation.httpStatus = response?.status() ?? null;
  if (page.url() !== base || !response?.ok()) fail('HOME_UNAVAILABLE', 'The exact unparameterized homepage did not return successfully');
  await page.waitForLoadState('domcontentloaded', { timeout: 60_000 });
  observation.finalUrl = page.url();
  if (page.url() !== base) fail('HOME_UNAVAILABLE', 'The homepage no longer has the exact unparameterized URL');
  const build = await page.evaluate(() => {
    const desc = Object.getOwnPropertyDescriptor(window, '__STARFALL_BUILD__');
    const value = window.__STARFALL_BUILD__;
    const nav = performance.getEntriesByType('navigation')[0];
    return {
      buildId: typeof value === 'string' ? value : null,
      readOnly: !!desc && 'value' in desc && !desc.writable && !desc.configurable,
      navigation: nav && {
        receiveMs: nav.responseEnd - nav.responseStart, encodedBodyBytes: nav.encodedBodySize,
      },
    };
  });
  Object.assign(observation, build);
  if (build.buildId !== expect) {
    fail('VERSION_MISMATCH', `homepage expected ${expect}, received ${JSON.stringify(build.buildId?.slice(0, 160) ?? null)}`);
  }
  if (!build.readOnly) fail('VERSION_MUTABLE', 'Homepage build ID is not a read-only own data property');
}

async function checkLobby(page, base, expect, evidence) {
  await home(page, base, expect, evidence);
  const link = page.getByRole('link', { name: '双人模式', exact: true });
  await link.waitFor({ state: 'visible' });
  evidence.enabledBeforeClick = await link.isEnabled();
  if (!evidence.enabledBeforeClick) fail('ROOM_PANEL', 'The two-player entrance is disabled');
  evidence.href = await link.evaluate(el => el.href);
  const href = new URL(evidence.href);
  if (href.origin !== new URL(base).origin || href.href !== href.origin + href.pathname ||
      !['/coop-game.html', '/coop-game', '/coop-game/'].includes(href.pathname)) {
    fail('ROOM_PANEL', 'The entry does not point to the expected same-origin room panel without arguments');
  }
  if (await page.locator('#lobby').isVisible()) fail('ROOM_PANEL', 'Room panel must not be visible before the click');
  await link.click(); // Playwright actionability and trusted input; no force/JS click.
  const panel = page.locator('main#lobby');
  await panel.getByRole('heading', { name: '正式联机房间' }).waitFor({ state: 'visible' });
  for (const name of ['新建房间', '加入房间']) {
    const button = panel.getByRole('button', { name, exact: true });
    if (!await button.isVisible() || !await button.isEnabled()) fail('ROOM_PANEL', `${name} is missing or disabled`);
  }
  evidence.panelUrl = page.url();
  const landed = new URL(evidence.panelUrl);
  if (landed.origin !== href.origin || landed.href !== landed.origin + landed.pathname ||
      !['/coop-game.html', '/coop-game', '/coop-game/'].includes(landed.pathname)) {
    fail('ROOM_PANEL', 'Clicked entry did not stay on the expected room landing route');
  }
  evidence.panelVisible = true;
}

async function selectSolo(page, touch = false) {
  // Use the real UI. Fresh contexts do not share storage. No multiplayer match.
  const start = page.getByRole('button', { name: '单人模式', exact: true });
  if (touch) await start.tap();
  else await start.click();
  await page.locator('#enter-match').waitFor({ state: 'visible' });
}

async function observeMeter(page) {
  await page.evaluate(() => {
    const panel = document.querySelector('#match-loading');
    const track = document.querySelector('#loading-track');
    const percent = document.querySelector('#loading-percent');
    const enter = document.querySelector('#enter-match');
    const rect = r => ({ x: r.x, y: r.y, width: r.width, height: r.height });
    const read = () => {
      const box = track.getBoundingClientRect(), text = percent.textContent;
      // #loading-progress is intentionally clipped for AT; #loading-track is
      // the actual painted bar. Its pseudo-element width is the painted fill.
      const fill = parseFloat(getComputedStyle(track, '::before').width);
      const value = /^\d+%$/.test(text) ? Number(text.slice(0, -1)) : null;
      const visible = document.visibilityState === 'visible' && !panel.hidden &&
        !panel.classList.contains('is-closing') && [track, percent].every(el =>
          el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) &&
        box.width > 0 && box.height > 0 &&
        box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight &&
        panel.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
      return { timeMs: performance.now(), visible, box: rect(box), value, filledWidth: Number.isFinite(fill) ? fill : null };
    };
    const evidence = { timeOriginMs: performance.timeOrigin, clicked: false, states: [] };
    window.__liveGateMeter = evidence;
    enter.addEventListener('click', event => {
      evidence.clicked = event.isTrusted;
      const until = performance.now() + 20_000;
      const sample = () => {
        const next = read();
        if (next.visible || evidence.states.length) evidence.states.push(next);
        if (performance.now() < until && !(panel.hidden && evidence.states.length)) requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    }, { capture: true, once: true, passive: true });
  });
}

async function startScreencast(session) {
  // Subscribe before the genuine draw of interest. Asking for a one-shot
  // screenshot can wait through the whole brief loading animation.
  const frames = [];
  const stats = { received: 0, timestamped: 0, ackFailures: 0 };
  const onFrame = ({ data, metadata, sessionId }) => {
    session.send('Page.screencastFrameAck', { sessionId }).catch(() => { stats.ackFailures++; });
    stats.received++;
    if (!Number.isFinite(metadata.timestamp)) return;
    stats.timestamped++;
    frames.push({ data, epochMs: metadata.timestamp * 1000,
      width: metadata.deviceWidth, height: metadata.deviceHeight, scale: metadata.pageScaleFactor });
    if (frames.length > 32) frames.shift();
  };
  session.on('Page.screencastFrame', onFrame);
  await session.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });
  return {
    frames, stats,
    async close() {
      try { await session.send('Page.stopScreencast'); }
      finally { session.off('Page.screencastFrame', onFrame); }
    },
  };
}

async function saveFrame(frame, dir, filename) {
  const png = Buffer.from(frame.data, 'base64');
  if (png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') {
    fail('INVALID_SCREENSHOT', filename + ' is not a PNG');
  }
  await writeFile(join(dir, filename), png);
  return {
    file: filename, bytes: png.length, width: png.readUInt32BE(16), height: png.readUInt32BE(20),
    frameEpochMs: frame.epochMs, nativeViewport: { width: frame.width, height: frame.height, scale: frame.scale },
    sha256: createHash('sha256').update(png).digest('hex'),
  };
}

const screenshotFits = (shot, viewport) =>
  shot.width === viewport.width && shot.height === viewport.height &&
  shot.nativeViewport.width === viewport.width && shot.nativeViewport.height === viewport.height &&
  shot.nativeViewport.scale === 1;
// Inspect the actual native PNG without changing anything visible in the
// document. DOM/rAF witnesses alone do not prove a compositor buffer is fresh.
async function pixelWitness(page, frame, regions) {
  const inspection = page.evaluate(async ({ data, regions }) => {
    const bitmap = await createImageBitmap(new Blob([Uint8Array.fromBase64(data)], { type: 'image/png' }));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    return regions.map(({ box, tint }) => {
      const x = Math.ceil(box.x), y = Math.ceil(box.y);
      const w = Math.floor(box.x + box.width) - x, h = Math.floor(box.y + box.height) - y;
      if (x < 0 || y < 0 || w < 1 || h < 1 || x + w > canvas.width || y + h > canvas.height) {
        return { tint, total: 0, matches: 0, fraction: 0 };
      }
      const { data: rgba } = ctx.getImageData(x, y, w, h);
      if (tint === 'scene') {
        // Ignore HUD bands and verify the battle canvas actually painted
        // texture/contrast, rather than a uniform early GPU clear with a HUD.
        const buckets = new Set();
        let low = 255, high = 0, total = 0;
        for (let i = 0; i < rgba.length; i += 4 * 13) {
          const [r, g, b] = [rgba[i], rgba[i + 1], rgba[i + 2]];
          buckets.add(((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4));
          const light = .2126 * r + .7152 * g + .0722 * b;
          low = Math.min(light, low); high = Math.max(light, high); total++;
        }
        return { tint, total, colors: buckets.size, contrast: high - low,
          fraction: buckets.size >= 12 && high - low >= 30 ? 1 : 0 };
      }
      let matches = 0;
      for (let i = 0; i < rgba.length; i += 4) {
        const [r, g, b] = [rgba[i], rgba[i + 1], rgba[i + 2]];
        if (tint === 'green' ? g >= 88 && g >= r + 22 && g >= b + 14 :
            tint === 'blue' ? b >= 105 && b >= r + 25 && g >= r + 12 :
            r < 64 && g < 75 && b < 100) matches++;
      }
      return { tint, total: w * h, matches, fraction: matches / (w * h) };
    });
  }, { data: frame.data, regions });
  return Promise.race([
    inspection,
    sleep(8_000, null, { ref: false }).then(() => fail('IMAGE_READBACK_TIMEOUT', 'Could not inspect the actual compositor PNG')),
  ]);
}

const band = ({ x, y, width, height }, from, to) => ({
  x: x + width * from, y: y + height * .25, width: width * (to - from), height: height * .5,
});
const sceneBox = ({ x, y, width, height }) => ({
  x: x + width * .28, y: y + height * .31, width: width * .44, height: height * .23,
});
const positiveVisibleMeter = s => s?.visible && s.value >= 5 && s.value <= 95 && s.filledWidth > 0;
function loadingFrame(frames, evidence) {
  const { timeOriginMs, clicked, states } = evidence;
  if (!clicked || !states.some((s, i) => positiveVisibleMeter(s) && states.slice(0, i).some(earlier =>
    earlier.visible && earlier.value != null && earlier.value < s.value && earlier.filledWidth < s.filledWidth))) {
    return null;
  }
  for (const frame of frames) {
    // Chromium's frame-swap epoch time is not the Node arrival time. Accept
    // only a presented frame bounded by two native rAF observations of the
    // same visible mid-load meter in this document.
    const elapsed = frame.epochMs - timeOriginMs;
    const right = states.findIndex(s => s.timeMs >= elapsed);
    if (right <= 0) continue;
    const before = states[right - 1], after = states[right];
    if (positiveVisibleMeter(before) && positiveVisibleMeter(after) && after.timeMs - before.timeMs <= 500) {
      return { frame, before, after };
    }
  }
  return null;
}

async function checkSlowLoad(page, context, base, expect, evidence, out) {
  const session = await context.newCDPSession(page);
  await session.send('Network.enable');
  await session.send('Network.setCacheDisabled', { cacheDisabled: true });
  await session.send('Network.emulateNetworkConditions', slow3g);
  evidence.cdpAccepted = true;
  await home(page, base, expect, evidence);
  await selectSolo(page);
  await observeMeter(page);
  const cast = await startScreencast(session);
  evidence.screencast = cast.stats;
  try {
    await page.getByRole('button', { name: '开始对战', exact: true }).click();
    const until = performance.now() + 20_000;
    let selected, nearest;
    const tried = new Set();
    evidence.rejectedPixelFrames = [];
    do {
      evidence.frames = await page.evaluate(() => window.__liveGateMeter);
      const candidate = loadingFrame([...cast.frames].reverse().filter(frame => !tried.has(frame.epochMs)), evidence.frames);
      if (candidate) {
        const { frame, before, after } = candidate, box = before.box;
        tried.add(frame.epochMs);
        const fills = [before, after].map(s => s.filledWidth / box.width);
        const tests = await pixelWitness(page, frame, [
          { tint: 'blue', box: band(box, Math.min(...fills) * .20, Math.min(...fills) * .60) },
          { tint: 'dark', box: band(box, Math.max(...fills) + .02, .99) },
        ]);
        if (tests.every(test => test.fraction >= .5)) { selected = candidate; evidence.pixels = tests; break; }
        evidence.rejectedPixelFrames.push({ epochMs: frame.epochMs, tests });
      }
      const mid = evidence.frames.states.find(positiveVisibleMeter);
      if (mid) {
        const want = evidence.frames.timeOriginMs + mid.timeMs;
        const distance = frame => Math.abs(frame.epochMs - want);
        for (const frame of cast.frames) {
          if (!nearest || distance(frame) < distance(nearest)) nearest = frame;
        }
      }
      await sleep(50);
    } while (performance.now() < until);
    if (!selected) {
      if (nearest) evidence.diagnosticScreenshot = await saveFrame(nearest, out, 'diagnostic-loading-nearest.png');
      fail('LOADING_NOT_CAPTURED', 'No actual compositor frame could be bracketed by advancing, visible mid-load progress observations');
    }
    evidence.beforeFrame = selected.before;
    evidence.afterFrame = selected.after;
    evidence.screenshot = await saveFrame(selected.frame, out, 'loading-slow-3g.png');
    if (!screenshotFits(evidence.screenshot, evidence.viewport)) {
      fail('INVALID_SCREENSHOT', 'Loading image does not match the configured viewport');
    }
  } finally {
    evidence.screencast.frameEpochMs = cast.frames.map(frame => frame.epochMs);
    await cast.close();
  }
  await page.locator('#match-loading').waitFor({ state: 'hidden', timeout: 30_000 });
  await page.locator('#battle[data-match-state="running"]').waitFor({ state: 'visible' });
}

function measureBattle() {
  const box = r => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height });
  const viewport = { left: visualViewport.offsetLeft, top: visualViewport.offsetTop,
    right: visualViewport.offsetLeft + visualViewport.width, bottom: visualViewport.offsetTop + visualViewport.height,
    width: visualViewport.width, height: visualViewport.height, scale: visualViewport.scale };
  const fits = (r, outer, x = true, y = true) =>
    (!x || r.left >= outer.left && r.right <= outer.right) && (!y || r.top >= outer.top && r.bottom <= outer.bottom);
  const geometry = el => {
    const rect = box(el.getBoundingClientRect());
    const visible = el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    const clippedBy = [];
    if (!fits(rect, viewport)) clippedBy.push('visual-viewport');
    for (let p = el; p; p = p.parentElement) {
      const style = getComputedStyle(p);
      const name = p.id ? '#' + p.id : p.tagName.toLowerCase();
      if (style.clipPath !== 'none') clippedBy.push(name + ' clip-path');
      if (p === el || ['HTML', 'BODY'].includes(p.tagName)) continue;
      const clipX = style.overflowX !== 'visible', clipY = style.overflowY !== 'visible';
      if (!clipX && !clipY) continue;
      const r = p.getBoundingClientRect();
      const left = r.left + p.clientLeft, top = r.top + p.clientTop;
      if (!fits(rect, { left, top, right: left + p.clientWidth, bottom: top + p.clientHeight }, clipX, clipY)) clippedBy.push(name);
    }
    return { rect, visible, clippedBy };
  };
  const overlapArea = (a, b) =>
    Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
    Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  const battle = document.querySelector('#battle');
  const inventory = geometry(document.querySelector('#inventory'));
  const slotNodes = Array.from(document.querySelectorAll('#inventory button'));
  const slots = slotNodes.map(geometry);
  const slotHit = slotNodes.map((slot, index) => {
    const r = slots[index].rect;
    return slot.contains(document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2));
  });
  const meterBox = selector => {
    const r = document.querySelector(selector).getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  };
  const cluster = geometry(document.querySelector('#skill-controls'));
  const skills = Array.from(document.querySelectorAll('#skill-controls button'), geometry);
  const overlap = [inventory, ...slots].map(({ rect }) =>
    skills.map(skill => overlapArea(rect, skill.rect)));
  return {
    viewport, devicePixelRatio, renderer: battle.dataset.renderer, gameSeconds: Number(battle.dataset.matchTime),
    measuredAtEpochMs: performance.timeOrigin + performance.now(),
    inventory, slots, slotHit, cluster, skills, overlap,
    health: meterBox('#health-fill'), mana: meterBox('#mana-fill'), battlefield: meterBox('#battlefield'),
  };
}

async function checkFold(page, context, base, expect, viewport, evidence, out) {
  await home(page, base, expect, evidence);
  await selectSolo(page, true);
  await page.getByRole('button', { name: '开始对战', exact: true }).tap();
  const battle = page.locator('#battle[data-match-state="running"]');
  await battle.waitFor({ state: 'visible', timeout: 45_000 });
  await page.locator('#match-loading').waitFor({ state: 'hidden', timeout: 30_000 });
  await page.waitForFunction(() => {
    const battle = document.querySelector('#battle');
    const slots = [...document.querySelectorAll('#inventory button')];
    return battle.dataset.matchState === 'running' && Number(battle.dataset.matchTime) >= .45 &&
      document.querySelector('#match-loading').hidden && slots.length === 6 &&
      slots.every(el => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      });
  }, null, { timeout: 45_000 });
  await Promise.race([
    page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))),
    sleep(15_000, null, { ref: false }).then(() => fail('SCREENSHOT_TIMEOUT', viewport.name + ': no stable visible RAF after load')),
  ]);
  evidence.geometry = await page.evaluate(measureBattle);
  const session = await context.newCDPSession(page);
  const cast = await startScreencast(session);
  evidence.screencast = cast.stats;
  const filename = `inventory-${viewport.name}-${viewport.width}x${viewport.height}.png`;
  try {
    const until = performance.now() + 25_000;
    const tried = new Set();
    evidence.rejectedPixelFrames = [];
    let selected, diagnostic;
    do {
      // Skip the first readback after subscribing: it can be a buffered
      // loading UI surface even when DOM, world time and timestamp are newer.
      const frame = cast.frames.slice(1).reverse().find(frame =>
        frame.epochMs >= evidence.geometry.measuredAtEpochMs && !tried.has(frame.epochMs));
      if (frame) {
        tried.add(frame.epochMs);
        diagnostic = frame;
        const tests = await pixelWitness(page, frame, [
          { tint: 'green', box: band(evidence.geometry.health, .18, .38) },
          { tint: 'blue', box: band(evidence.geometry.mana, .18, .38) },
          { tint: 'scene', box: sceneBox(evidence.geometry.battlefield) },
        ]);
        if (tests.every(test => test.fraction >= .5)) { selected = frame; evidence.pixels = tests; break; }
        evidence.rejectedPixelFrames.push({ epochMs: frame.epochMs, tests });
      }
      await sleep(80);
    } while (performance.now() < until);
    if (!selected) {
      if (diagnostic) evidence.diagnosticScreenshot = await saveFrame(diagnostic, out, 'diagnostic-' + filename);
      fail('BATTLE_NOT_CAPTURED', viewport.name + ': no actual battle image confirmed by visible HUD pixels after loading');
    }
    evidence.screenshot = await saveFrame(selected, out, filename);
  } finally {
    evidence.screencast.frameEpochMs = cast.frames.map(frame => frame.epochMs);
    await cast.close();
  }
  const g = evidence.geometry, view = g.viewport;
  const hasArea = el => el.visible && el.rect.width > 0 && el.rect.height > 0;
  const fullyVisible = el => hasArea(el) && !el.clippedBy.length;
  if (view.width !== viewport.width || view.height !== viewport.height || view.scale !== 1 || g.devicePixelRatio !== 1 ||
      !screenshotFits(evidence.screenshot, viewport) ||
      g.slots.length !== 6 || !g.slotHit.every(Boolean) || g.skills.length < 7 || ![g.cluster, ...g.skills].every(hasArea) ||
      ![g.inventory, ...g.slots].every(fullyVisible) || g.overlap.flat().some(area => area > 0)) {
    fail('FOLD_GEOMETRY', `${viewport.name}: wrong viewport, hidden/clipped inventory, or overlap with skill controls`);
  }
}

async function main() {
  const { values: args } = parseArgs({
    options: {
      expect: { type: 'string' }, url: { type: 'string', default: production },
      out: { type: 'string', default: 'live-verify' }, attempts: { type: 'string', default: '24' },
    },
  });
  const attempts = Number(args.attempts);
  const out = args.out;
  await mkdir(out, { recursive: true });
  const inventoryImages = viewports.map(v => `inventory-${v.name}-${v.width}x${v.height}.png`);
  for (const filename of ['loading-slow-3g.png', 'diagnostic-loading-nearest.png',
    ...inventoryImages, ...inventoryImages.map(filename => 'diagnostic-' + filename)]) {
    await rm(join(out, filename), { force: true });
  }
  const report = {
    schemaVersion: 1, startedAt: new Date().toISOString(), status: 'failed',
    expectedBuildId: isBuildId(args.expect) ? args.expect : null, version: [], checks: [],
    slow3g: { latencyMs: 200, downloadKbps: 500, uploadKbps: 500 },
  };
  let phase = 'arguments';
  try {
    if (!report.expectedBuildId || !Number.isInteger(attempts) || attempts < 1 || attempts > 24) {
      fail('BAD_ARGUMENTS', 'Usage: node scripts/verify-live.mjs --expect BUILD_ID [--out DIR] [--attempts 1..24] [--url LOOPBACK_ROOT]');
    }
    const base = report.rootUrl = rootUrl(args.url);
    report.target = base === production ? 'production' : 'loopback';
    phase = 'version';
    await waitForVersion(base, report.expectedBuildId, attempts, report.version);
    phase = 'browser-launch';
    const { chromium } = await import('playwright-core');
    const desktop = { width: 1280, height: 720 };
    const check = async (name, viewport, fn, options) => {
      const entry = { name, viewport, status: 'failed' };
      report.checks.push(entry);
      let browser;
      try {
        // Mobile entry makes a native fullscreen request. Size the actual
        // Chromium window/screen as well as the CSS viewport; otherwise old
        // Headless Shell can crop a correct 844×390 DOM to an 800×600 surface.
        const dimensions = `${viewport.width}x${viewport.height}`;
        browser = await chromium.launch({
          headless: true, executablePath: process.env.CHROMIUM_PATH || undefined,
          args: [`--window-size=${viewport.width},${viewport.height}`, `--screen-info={0,0 ${dimensions}}`,
            '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
            '--ignore-gpu-blocklist', '--disable-dev-shm-usage'],
        });
        entry.browser = browser.version();
        report.browser ??= entry.browser;
        await usingPage(browser, base, viewport, (page, context) => fn(page, context, entry), options);
        entry.status = 'passed';
        console.log(`[pass] ${name}`);
      } catch (error) {
        entry.error = { code: error.code || 'BROWSER_CHECK_FAILED', message: String(error.message).split('\n')[0] };
        console.error(`[${entry.error.code}] ${name}: ${entry.error.message}`);
      } finally {
        await browser?.close().catch(() => {});
      }
      return entry;
    };
    phase = 'homepage-and-room';
    // A homepage version mismatch must not run UI tests against a stale build.
    const lobby = await check('homepage-and-room', desktop, (page, _ctx, entry) =>
      checkLobby(page, base, report.expectedBuildId, entry));
    if (lobby.status !== 'passed') fail(lobby.error.code, lobby.error.message);
    phase = 'ui';
    await check('slow-3g-match-load', { width: 844, height: 390 }, (page, context, entry) =>
      checkSlowLoad(page, context, base, report.expectedBuildId, entry, out));
    for (const viewport of viewports) {
      const { width, height } = viewport;
      await check(viewport.name, { width, height }, (page, context, entry) =>
        checkFold(page, context, base, report.expectedBuildId, viewport, entry, out), { touch: true });
    }
    const failed = report.checks.find(entry => entry.status !== 'passed');
    if (failed) fail(failed.error.code, `${failed.name}: ${failed.error.message}`);
    report.status = 'passed';
  } catch (error) {
    report.error = { phase, code: error.code || 'LIVE_VERIFY_FAILED', message: String(error.message).split('\n')[0] };
    console.error(`[${report.error.code}] ${report.error.message}`);
    process.exitCode = 1;
  } finally {
    report.finishedAt = new Date().toISOString();
    await writeFile(join(out, 'live-verify-report.json'), JSON.stringify(report, null, 2) + '\n');
  }
  if (report.status === 'passed') console.log(`live verification passed: ${report.rootUrl} @ ${report.expectedBuildId} (5 screenshots)`);
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
