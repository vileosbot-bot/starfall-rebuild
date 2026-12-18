import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { launch, openGame, serveDist } from './browser-harness.mjs';

const packed = process.env.R331_HTML;
const shots = process.env.R331_SHOTS;
const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');

test('standalone entry includes the loading controller without sibling modules', () => {
  const html = packed ? readFileSync(packed, 'utf8') : read('dist/index.html');
  assert.doesNotMatch(html.match(/<script type="module">[\s\S]*?<\/script>/g)?.join('\n') || '',
    /\b(?:from|import)\s*['"]\.\/[^'"]+['"]/);
  const source = packed ? html : read('dist/app.js');
  assert.equal(source.match(/installMatchHud\(document,\s*\(\)\s*=>\s*window\.__starfall/g)?.length, 1);
  if (packed) assert.ok(source.includes('function installMatchHud('));
});

// Start sampling on the trusted click, before the app can switch screens.
// Only count consecutive intact frames up to the start of the fade.
function observeEntry() {
  const $ = selector => document.querySelector(selector);
  const panel = $('#match-loading'), percent = $('#loading-percent');
  $('#enter-match').addEventListener('click', () => {
    const start = performance.now(), elapsed = () => performance.now() - start;
    const data = window.entry = { frames: 0, gaps: 0, duration: 0 };
    const hit = (x,y) => panel.contains(document.elementFromPoint(x,y));
    function visible(el, opacity = .95) {
      const s = getComputedStyle(el), r = el.getBoundingClientRect();
      return s.display !== 'none' && s.visibility === 'visible' && +s.opacity >= opacity &&
        r.width > 0 && r.height > 0 && r.left >= 0 && r.top >= 0 &&
        r.right <= innerWidth && r.bottom <= innerHeight && hit(r.x+r.width/2,r.y+r.height/2);
    }
    const observer = new MutationObserver(() => {
      if (!panel.hidden) data.open ??= elapsed();
      if (panel.classList.contains('is-closing') || (panel.hidden && data.open != null)) {
        data.end ??= elapsed();
        if (data.full != null) data.duration = data.end - data.full;
        if (panel.hidden) { data.hidden = elapsed(); observer.disconnect(); }
      }
    });
    observer.observe(panel, { attributeFilter: ['hidden','class'] });
    function sample() {
      if (data.end != null || elapsed() > 7000) return;
      const s = getComputedStyle(panel), r = panel.getBoundingClientRect();
      const center = document.elementFromPoint(innerWidth/2,innerHeight/2);
      const top = visible(panel) && panel.contains(center) && hit(2,2) && hit(innerWidth-2,innerHeight-2);
      const cards = [...panel.querySelectorAll('li')];
      const lineup = ['blue','red'].every(side => $('#loading-'+side).children.length === 5) &&
        cards.every(card => {
          const img = card.querySelector('img'), name = card.querySelector('span');
          return img.complete && img.naturalWidth && visible(img,.8) && name.textContent && visible(name);
        });
      const frame = { ms: elapsed(), display:s.display, visibility:s.visibility, opacity:s.opacity,
        box:[r.x,r.y,r.width,r.height], center:center?.id || center?.tagName, top, lineup, text:percent.textContent };
      data.first ??= frame;
      data.last = frame;
      if (top && lineup && visible(percent) && /^\d+%$/.test(frame.text)) {
        data.full ??= frame.ms;
        data.lastFull = frame.ms;
        data.frames++;
        if (frame.text === '100%') data.complete = true;
      } else if (data.full != null) data.gaps++;
      if (window.__starfall.screen === 'battle' && window.__starfall.world.time > 0) data.simAdvanced = true;
      requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
  }, { once:true, capture:true });
}

for (const [width,height,query=''] of [[1280,720],[390,844],[844,390],[320,880],[880,320,'?renderer=2d'],[768,884,'?renderer=2d']]) {
  const tag = width+'x'+height+(query ? '-2d' : '');
  test('visible match entry '+tag, async t => {
    const { browser, skip } = await launch();
    if (skip && !shots && !packed) return t.skip(skip);
    assert.ok(browser, skip);
    const server = packed ? null : await serveDist();
    try {
      const touch = width !== 1280;
      const { page, errors } = await openGame(browser, server?.url ?? pathToFileURL(packed).href,
        { width,height,touch,query });
      const press = selector => touch ? page.tap(selector) : page.click(selector);
      await page.evaluate(() => Object.defineProperty(document,'fullscreenEnabled',{configurable:true,value:false}));
      await press('#start');
      await press('[data-hero="mage"]');
      const selected = await page.textContent('#stage-name');
      await page.evaluate(observeEntry);
      await press('#enter-match');
      await page.waitForFunction(() => window.entry?.full != null ||
        (window.__starfall.screen === 'battle' && window.entry?.first), null, { polling:25, timeout:7000 });
      // Battle readiness is a state transition. Leave RAF to the independent
      // visibility witness, even when software WebGL delays presentation.
      await page.waitForFunction(() => window.__starfall.screen === 'battle', null, { polling:25, timeout:7000 });
      if (await page.evaluate(() => window.entry.open != null)) await page.keyboard.press('Escape');
      if (shots) await page.screenshot({ path:shots+'/'+tag+'.png' });
      await page.waitForFunction(() => window.entry?.hidden != null ||
        (window.__starfall.screen === 'battle' && window.entry?.open == null), null, { polling:25, timeout:7000 });
      const data = await page.evaluate(() => ({
        ...window.entry, screen:window.__starfall.screen,
        players:[...document.querySelectorAll('#loading-blue .is-player span')].map(el => el.textContent),
        modal:!document.querySelector('#overlay').hidden,
        is3D:!!window.__starfall.renderer.is3D
      }));
      if (shots) writeFileSync(shots+'/'+tag+'.json', JSON.stringify({data,errors},null,2));
      const info = JSON.stringify(data);
      assert.deepEqual(errors, []);
      assert.ok(data.first.top && data.frames >= 2 && data.complete && !data.gaps, info);
      assert.ok(data.duration >= 1200 && data.lastFull - data.full >= 1200 && data.hidden <= 7000, info);
      assert.equal(data.screen,'battle');
      assert.ok(!data.simAdvanced && !data.modal, info);
      assert.deepEqual(data.players,[selected]);
      if (query) assert.equal(data.is3D,false);
    } finally {
      await browser.close();
      await server?.close();
    }
  });
}
