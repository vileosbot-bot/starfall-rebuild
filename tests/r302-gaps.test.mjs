import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HEROES } from '../dist/sim.js';
import { launch, serveDist, openGame } from './browser-harness.mjs';

const asset = name => readFileSync(new URL('../dist/' + name, import.meta.url), 'utf8');
const app = asset('app.js');
const concepts = {
  tank: [/率先接敌.*队友/, /Q 或 R.*击飞.*E.*护盾.*第三击.*减速/],
  fighter: [/近战.*换血/, /E.*普攻.*回复.*R.*减伤/],
  mage: [/法术.*控制/, /E.*R.*Q.*三层.*眩晕/],
  marksman: [/远距离.*持续火力/, /攻速.*E.*必暴.*R/],
  assassin: [/落单.*爆发/, /野区.*低血量.*击杀或助攻.*Q、E/]
};

// Exercise the actual renderSelected template with the real hero data,
// without depending on a browser or touching the application bootstrap.
function selectionRenderer() {
  const nodes = new Map();
  const $ = key => {
    if (!nodes.has(key)) nodes.set(key, { style:{setProperty(){}}, innerHTML:'', textContent:'' });
    return nodes.get(key);
  };
  const slice = (start, end) => {
    const i = app.indexOf(start), j = app.indexOf(end, i+start.length);
    assert.ok(i >= 0 && j > i, 'selection source boundaries');
    return app.slice(i,j);
  };
  return Function('HEROES','$','$$','webgl2Available','portraitSVG','iconSVG',
    slice('const escape =', 'const clamp =') +
    slice('const getHero =', 'const getItem =') +
    slice('const skillDisplay =', 'const storage =') +
    "let selectedHero='fighter',detailSkill=0,heroStage=null,heroStageFailed=false;\n" +
    slice('const SLOT_NAMES=', 'function cycleHero(') +
    '\nreturn (id,slot) => { selectedHero=id; detailSkill=slot; renderSelected(); return $("#hero-detail").innerHTML; };'
  )(HEROES,$,()=>[],()=>false,()=>'',()=>'<svg></svg>');
}
function extractGuidance(html) {
  const role = [...html.matchAll(/<p class="selection-role-brief"><strong>队伍职责：<\/strong>([^<]+)<\/p>/g)];
  const tip = [...html.matchAll(/<aside class="selection-hero-tip"><p><strong>实战建议：<\/strong>([^<]+)<\/p><\/aside>/g)];
  assert.equal(role.length,1);
  assert.equal(tip.length,1);
  return [role[0][1],tip[0][1]];
}

test('GAP-556: all five selections have distinct role and hero advice, retained across every skill tab', () => {
  const render = selectionRenderer();
  assert.deepEqual(HEROES.map(h=>h.id).sort(),Object.keys(concepts).sort());
  const roles = new Set(), tips = new Set();
  for (const hero of HEROES) {
    const initial = render(hero.id,0);
    const guidance = extractGuidance(initial);
    for (const [i,expected] of concepts[hero.id].entries()) assert.match(guidance[i],expected);
    assert.notEqual(guidance[0],hero.description);
    roles.add(guidance[0]); tips.add(guidance[1]);
    for (const slot of [0,1,2,'passive']) {
      const html = render(hero.id,slot);
      assert.deepEqual(extractGuidance(html),guidance,hero.id+' '+slot);
      const sections = ['detail-eyebrow','hero-description','selection-role-brief',
        'detail-skills','skill-description','selection-hero-tip','ability','selection-note'];
      const offsets = sections.map(name=>html.indexOf('class="'+name+'"'));
      assert.ok(offsets.every((n,i)=>n>=0 && (!i||n>offsets[i-1])), 'guidance integrates with existing detail');
      assert.ok(html.includes('data-detail-skill="'+slot+'" aria-pressed="true"'));
      assert.ok(html.includes('2 级解锁二技能'));
      assert.doesNotMatch(html,/undefined|NaN/);
    }
  }
  assert.equal(roles.size,HEROES.length);
  assert.equal(tips.size,HEROES.length);
});

test('GAP-556: advice uses a selection-scoped translucent inset in normal document flow', () => {
  const css = asset('style.css');
  assert.match(css, /#selection \.selection-role-brief,\s*#selection \.selection-hero-tip\{[^}]*overflow-wrap:anywhere/);
  const rule = css.match(/#selection \.selection-hero-tip\{\s*padding:7px 9px;([^}]+)\}/);
  assert.ok(rule);
  const alpha = Number(rule[1].match(/background:rgba\(8,16,30,(\.\d+)\)/)?.[1]);
  assert.ok(alpha > 0 && alpha <= .60);
  assert.doesNotMatch(rule[1], /position\s*:|z-index\s*:|overflow\s*:\s*hidden/);
  assert.match(css, /#selection \.selection-hero-tip p\{\s*margin:0;/);
});

test('GAP-556: real selection refreshes advice with roster, arrows and tabs at desktop and mobile sizes', async t => {
  const { browser, skip } = await launch();
  if (!browser) return t.skip(skip);
  const server = await serveDist();
  try {
    for (const [width,height] of [[1280,720],[740,360],[390,844]]) {
      await t.test(width+'x'+height, async () => {
        const {context,page,errors} = await openGame(browser,server.url,{width,height,query:'?renderer=2d'});
        try {
          await page.evaluate(() => Object.defineProperty(document,'fullscreenEnabled',{configurable:true,value:false}));
          await page.click('#start');
          const role = page.locator('#hero-detail .selection-role-brief');
          const tip = page.locator('#hero-detail .selection-hero-tip');
          for (const hero of HEROES) {
            await page.click('#roster [data-hero="'+hero.id+'"]');
            assert.equal(await role.count(),1);
            assert.equal(await tip.count(),1);
            const current = [await role.innerText(),await tip.innerText()];
            assert.match(current[0],concepts[hero.id][0]);
            assert.match(current[1],concepts[hero.id][1]);
            await page.click('#hero-detail [data-detail-skill="passive"]');
            assert.deepEqual([await role.innerText(),await tip.innerText()],current);
            await tip.scrollIntoViewIfNeeded();
            const layout = await tip.evaluate(el=>{
              const css=getComputedStyle(el), r=el.getBoundingClientRect();
              return { position:css.position, background:css.backgroundColor,
                client:el.clientWidth, scroll:el.scrollWidth, top:r.top, bottom:r.bottom };
            });
            assert.equal(layout.position,'static');
            assert.match(layout.background,/^rgba\(8, 16, 30, 0\.3\)$/);
            assert.ok(layout.scroll <= layout.client+1,'no horizontal clipping');
            assert.ok(layout.top >= -1 && layout.bottom <= height+1,'tip reachable by scroll');
          }
          await page.click('#hero-next');
          assert.match(await role.innerText(),concepts[HEROES[0].id][0]);
          assert.match(await tip.innerText(),concepts[HEROES[0].id][1]);
          await page.keyboard.press('ArrowLeft');
          assert.match(await tip.innerText(),concepts[HEROES.at(-1).id][1]);
          await page.locator('#enter-match').scrollIntoViewIfNeeded();
          assert.ok(await page.isVisible('#enter-match'));
          assert.ok(await page.isEnabled('#enter-match'));
          assert.deepEqual(errors,[]);
        } finally {
          await context.close();
        }
      });
    }
  } finally {
    await browser.close();
    await server.close();
  }
});
