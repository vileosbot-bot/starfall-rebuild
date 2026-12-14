import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { launch, serveDist, openGame, startFrozen } from './browser-harness.mjs';

const styleCss = readFileSync(new URL('../dist/style.css', import.meta.url), 'utf8');
const r117Block = styleCss.slice(styleCss.indexOf('/* r117:'));

function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

test('dist/style.css keeps balanced braces and preserves pre-r117 contracts', () => {
  const clean = stripComments(styleCss);
  let depth = 0;
  for (const ch of clean) {
    if (ch === '{') depth++;
    else if (ch === '}') depth--;
    assert.ok(depth >= 0, 'brace depth must never go negative');
  }
  assert.equal(depth, 0, 'all CSS blocks and @media queries in dist/style.css must be closed');
  assert.match(styleCss, /#battle\.is-over #hud-autobuy\{[^}]*opacity:0[^}]*pointer-events:none/);
  assert.ok(r117Block.length > 500, 'r117 polish block must be present at the end of dist/style.css');
});

test('r117 enforces >=44px hit targets on selection, settings and result interactive controls', () => {
  const mustHave44 = [
    /#overlay #modal \.modal-close\{[^}]*width:44px;[^}]*height:44px;/s,
    /#selection \.selection-header \.icon-button\{[^}]*width:44px;[^}]*height:44px;/s,
    /#selection \.stage-arrow\{[^}]*width:44px;[^}]*min-height:44px;/s,
    /#selection \.detail-skills button\.detail-skill\{[^}]*min-width:44px;[^}]*min-height:44px;/s,
    /#selection \.difficulty-seg button\{[^}]*min-height:44px;/s,
    /#selection \.selection-go \.primary\{[^}]*min-height:48px;/s,
    /#overlay #modal\.settings-modal \.setting-slider input\[type="range"\]\{[^}]*height:44px;/s,
    /#overlay #modal\.settings-modal \.setting-row input\[type="checkbox"\]\{[^}]*width:48px;[^}]*height:44px;/s,
    /#overlay #modal\.settings-modal \.setting-row select\{[^}]*min-height:44px;/s,
    /#overlay #modal\.settings-modal #tutorial-replay\{[^}]*min-height:44px;/s,
    /#overlay #modal\.settings-modal \.modal-footer button\{[^}]*min-height:44px;/s,
    /#overlay #modal\.result-modal \.modal-footer button\{[^}]*min-height:44px;/s,
  ];
  for (const re of mustHave44) {
    assert.match(r117Block, re, `expected >=44px rule matching ${re}`);
  }
  // Compact landscape & narrow portrait overrides must never shrink footer/difficulty buttons below 44px
  assert.doesNotMatch(r117Block, /min-height:(?:[1-3]\d|4[0-3])px/, 'r117 rules must not set min-height below 44px');
});

test('r117 unifies translucent frosted glass with HUD across overlay, selection, settings and result', () => {
  assert.match(r117Block, /--r117-blur:\s*blur\(14px\)/);
  assert.match(r117Block, /#overlay\.overlay\{[^}]*backdrop-filter:blur\(/s);
  assert.match(r117Block, /#overlay #modal\.settings-modal,\s*#overlay #modal\.result-modal\{[^}]*backdrop-filter:var\(--r117-blur\)/s);
  assert.match(r117Block, /#selection \.hero-detail\{[^}]*backdrop-filter:var\(--r117-blur\)/s);
  assert.match(r117Block, /#selection \.hero-card\{[^}]*backdrop-filter:blur\(/s);
  assert.match(r117Block, /#selection \.difficulty-row\{[^}]*backdrop-filter:blur\(/s);
  assert.match(r117Block, /#selection \.stage-arrow\{[^}]*backdrop-filter:blur\(/s);
});

test('r117 fixes landscape/portrait result modal layout and guards long text against overflow', () => {
  // Result modal must define flex-column layout, 3-col stats, table meters, and pinned footer outside portrait-only media
  const beforeMedia = r117Block.slice(0, r117Block.indexOf('@media(orientation:portrait),(max-width:680px)'));
  assert.match(beforeMedia, /#overlay #modal\.result-modal\{[^}]*display:flex;[^}]*flex-direction:column;[^}]*overflow:hidden;/s);
  assert.match(beforeMedia, /#overlay #modal\.result-modal \.result-stats\{[^}]*grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/s);
  assert.match(beforeMedia, /#overlay #modal\.result-modal \.result-table thead th\{[^}]*position:sticky;[^}]*top:0;/s);
  assert.match(beforeMedia, /#overlay #modal\.result-modal \.result-meter i\{[^}]*background:var\(--bar\)/s);
  assert.match(beforeMedia, /#overlay #modal\.result-modal \.modal-footer\{[^}]*flex:none;/s);
  // Portrait roster keeps explicit row height to prevent stage-plate overlap
  assert.match(r117Block, /@media\(orientation:portrait\)\{[\s\S]*grid-template-rows:84px[\s\S]*#selection \.roster\{[^}]*min-height:84px;/);
  // Checkbox pseudo-elements use border-box so setting-row has zero horizontal overflow
  assert.match(r117Block, /input\[type="checkbox"\]::before\{[^}]*box-sizing:border-box;[^}]*width:100%;/s);
  // Long-text wrapping & ellipsis protections
  assert.match(r117Block, /#selection \.skill-meta\{[^}]*flex-wrap:wrap;[\s\S]*#selection \.skill-meta span\{[^}]*white-space:nowrap;/);
  assert.match(r117Block, /#selection \.skill-description p\{[^}]*overflow-wrap:anywhere;/s);
  assert.match(r117Block, /#overlay #modal\.settings-modal \.setting-row>div:first-child\{[^}]*min-width:0;[^}]*overflow-wrap:anywhere;/s);
  assert.match(r117Block, /#overlay #modal\.result-modal \.result-table tbody th\{[^}]*overflow:hidden;[^}]*text-overflow:ellipsis;[^}]*white-space:nowrap;/s);
});

test('browser layout check: 844x390 and 390x844 selection/settings/result targets >=44px, frosted glass and zero overflow', async t => {
  const { browser, skip } = await launch();
  if (!browser) return t.skip(skip);
  const server = await serveDist();
  try {
    for (const view of [
      { width: 844, height: 390, touch: true },
      { width: 390, height: 844, touch: true }
    ]) {
      const { context, page, errors } = await openGame(browser, server.url, { ...view, query: '?renderer=2d' });
      await page.evaluate(() => { window.__starfall.freeze(true); window.__starfall.select(); });
      await page.waitForSelector('#roster .hero-card');
      const sel = await page.evaluate(() => {
        const btns = [...document.querySelectorAll('#selection button')].map(b => {
          const r = b.getBoundingClientRect();
          return { id: b.id || b.className, w: Math.round(r.width), h: Math.round(r.height) };
        });
        const roster = document.querySelector('#roster').getBoundingClientRect();
        const stage = document.querySelector('.hero-stage').getBoundingClientRect();
        const detCS = getComputedStyle(document.querySelector('#hero-detail'));
        return { btns, rosterB: roster.bottom, stageT: stage.top, bf: detCS.backdropFilter };
      });
      for (const b of sel.btns) {
        assert.ok(b.w >= 44 && b.h >= 44, `${view.width}x${view.height} selection button ${b.id} must be >=44x44 (got ${b.w}x${b.h})`);
      }
      assert.match(sel.bf, /blur\(/, 'hero detail uses frosted glass backdrop-filter');
      if (view.height > view.width) {
        assert.ok(sel.stageT >= sel.rosterB - 1, 'portrait hero stage sits below roster without overlap');
      }

      await startFrozen(page, { heroId: 'fighter', seed: 1122, seconds: 2, clock: 1.5 });
      await page.click('#pause-button');
      await page.waitForSelector('#settings-done');
      const setM = await page.evaluate(() => {
        const m = document.querySelector('#modal');
        const controls = [...m.querySelectorAll('button, select, input[type="checkbox"], input[type="range"]')].map(el => {
          const r = el.getBoundingClientRect();
          return { id: el.id || el.className, w: Math.round(r.width), h: Math.round(r.height) };
        });
        const overflow = [...m.querySelectorAll('.setting-row')].filter(r => r.scrollWidth > r.clientWidth + 1).length;
        return { controls, overflow, bf: getComputedStyle(m).backdropFilter };
      });
      for (const c of setM.controls) {
        assert.ok(c.w >= 44 && c.h >= 44, `${view.width}x${view.height} settings control ${c.id} must be >=44x44 (got ${c.w}x${c.h})`);
      }
      assert.equal(setM.overflow, 0, 'settings rows have zero horizontal overflow');
      assert.match(setM.bf, /blur\(/, 'settings modal uses frosted glass backdrop-filter');

      await page.click('#settings-done');
      await page.evaluate(() => {
        const w = window.__starfall.world;
        w.winner = 'blue';
        window.__starfall.advance(0.1, 1.5);
      });
      await page.waitForSelector('#modal.result-modal');
      const resM = await page.evaluate(() => {
        const m = document.querySelector('#modal');
        const mr = m.getBoundingClientRect();
        const fr = m.querySelector('.modal-footer').getBoundingClientRect();
        const btns = [...m.querySelectorAll('.modal-footer button')].map(b => {
          const r = b.getBoundingClientRect();
          return { id: b.id, w: Math.round(r.width), h: Math.round(r.height) };
        });
        return {
          modalB: mr.bottom, footB: fr.bottom,
          sw: m.scrollWidth, cw: m.clientWidth,
          btns, bf: getComputedStyle(m).backdropFilter
        };
      });
      assert.ok(resM.footB <= resM.modalB + 1, `${view.width}x${view.height} result footer stays visible inside modal`);
      assert.ok(resM.sw <= resM.cw + 1, `${view.width}x${view.height} result modal has no horizontal overflow`);
      for (const b of resM.btns) {
        assert.ok(b.w >= 44 && b.h >= 44, `${view.width}x${view.height} result button ${b.id} must be >=44x44 (got ${b.w}x${b.h})`);
      }
      assert.match(resM.bf, /blur\(/, 'result modal uses frosted glass backdrop-filter');

      assert.deepEqual(errors, []);
      await context.close();
    }
  } finally {
    await browser.close();
    await server.close();
  }
});
