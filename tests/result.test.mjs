import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { World, ITEMS } from '../dist/sim.js';
import { observeResultMvp } from '../dist/portraits.js';
import { scoreboardRowState } from '../dist/hud.js';

// Load the actual settlement functions without booting the browser UI.
const app = readFileSync(new URL('../dist/app.js', import.meta.url), 'utf8');
const helpers = app.slice(app.indexOf('function boardSlots('), app.indexOf('function openScoreboard('));
const { resultModel, resultBoardHTML } = Function(
  'scoreboardRowState', 'getItem', 'iconSVG', 'portrait', 'escape', 'fmt',
  helpers + '\nreturn {resultModel, resultBoardHTML};'
)(scoreboardRowState, id => ITEMS.find(item => item.id === id), id => id,
  id => `<img alt="${id}">`, String, String);

function fixture() {
  const w = new World({heroId:'mage', noBots:true, noSpawns:true});
  const enemy = type => w.entities.find(e => e.team === 'red' && e.type === type);
  return {w, p:w.player, h:enemy('hero'), core:enemy('core'),
    tower:w.entities.find(e => e.team === 'red' && e.type === 'tower' && e.tier === 1)};
}

test('对英雄伤害按实际扣血累加，承伤另含塔和无来源伤害', () => {
  const {w,p,h,tower} = fixture();
  h.shield = 30;
  assert.equal(w._damage(p,h,50,'true'),20);
  const hit = w._damage(p,h,100,'physical');
  assert.ok(hit > 0 && hit < 100);
  w._damage(tower,p,40,'true');
  w._damage(null,p,10,'true','fountain');
  const minion = w._unit('minion','red',0,0,'兵');
  minion.hp = 100;
  assert.equal(w._damage(p,minion,20,'true'),20);
  assert.deepEqual([p.heroDamage,p.damageTaken,p.structureDamage],[20+hit,50,0]);
  assert.deepEqual([h.heroDamage,h.damageTaken,h.structureDamage],[0,20+hit,0]);
});

test('免疫和过量伤害不计入统计', () => {
  const {w,p,h} = fixture();
  h.invulnerableTimer = 1;
  w._damage(p,h,50,'true');
  h.invulnerableTimer = 0;
  h.hp = 9;
  w._damage(p,h,100,'true');
  assert.equal(p.heroDamage,9);
  assert.equal(h.damageTaken,9);
});

test('塔和水晶共用建筑列，受保护时不计入', () => {
  const {w,p,core,tower} = fixture();
  assert.equal(w._damage(p,core,100),0);
  const first = w._damage(p,tower,100);
  for (const e of w.entities) if (e.type === 'tower' && e.team === 'red' && e.lane === tower.lane) e.alive = false;
  const second = w._damage(p,core,100);
  assert.ok(first > 0 && second > 0);
  assert.deepEqual([p.heroDamage,p.damageTaken,p.structureDamage],[0,0,first+second]);
});

test('十人行、胜负、装备位置、摘要与跨队分列归一', () => {
  const {w,p,h,tower,core} = fixture();
  w.winner = 'blue';
  w.score = {blue:7,red:3};
  tower.alive = core.alive = false;
  Object.assign(p,{kills:2,deaths:1,assists:4,heroDamage:25,damageTaken:200,structureDamage:80});
  p.items[2] = ITEMS[0].id;
  Object.assign(h,{heroDamage:100,damageTaken:100,structureDamage:8});
  const [blue,red] = resultModel(w);
  assert.deepEqual([blue.kills,red.kills,blue.towers,red.towers],[7,3,1,0]);
  assert.deepEqual([blue.rows.length,red.rows.length],[5,5]);
  assert.ok(blue.rows.every(r=>r.won) && red.rows.every(r=>!r.won));
  const row = blue.rows.find(r=>r.player);
  assert.deepEqual([row.heroId,row.name,row.kda,row.slots],[p.heroId,p.name,'2 / 1 / 4',p.items]);
  assert.deepEqual(row.bars.map(b=>b.percent),[25,100,100]);
  assert.deepEqual(red.rows[0].bars.map(b=>b.percent),[100,50,10]);
  const html = resultBoardHTML(w);
  assert.equal(html.match(/scope="row"/g).length,10);
  assert.equal(html.match(/class="result-meter"/g).length,30);
  assert.equal(html.match(/class="result-badge win"/g).length,5);
  assert.match(html,/width:25%/);
  assert.doesNotMatch(html,/评分|<details/);
});

test('全零列不产生无效宽度，红方胜利时徽章反转', () => {
  const {w} = fixture();
  w.winner = 'red';
  const teams = resultModel(w);
  for (const team of teams) for (const row of team.rows) {
    assert.equal(row.won,team.team === 'red');
    assert.ok(row.bars.every(b=>b.value === 0 && b.percent === 0));
  }
});

test('结算模板只给胜方最高分头像加框，支持换局、同英雄和同分', t => {
  const previous = globalThis.MutationObserver;
  t.after(() => {
    if (previous === undefined) delete globalThis.MutationObserver;
    else globalThis.MutationObserver = previous;
  });
  globalThis.MutationObserver = class {
    constructor(refresh) { this.refresh = refresh; }
    observe(node, options) {
      assert.equal(node,modal);
      assert.deepEqual(options,{ childList:true });
    }
  };
  const { w,p,h } = fixture();
  const ally = w.entities.find(e => e.type === 'hero' && e.team === 'blue' && e !== p);
  h.heroId = ally.heroId;
  Object.assign(ally,{kills:3,assists:4,heroDamage:12345,damageTaken:8670,structureDamage:2000});
  Object.assign(h,{kills:20,assists:5,heroDamage:98000,damageTaken:91000,structureDamage:11000});
  Object.assign(p,{kills:4,deaths:9,heroDamage:1200});
  w.winner = 'blue';

  let teams = [], resultOpen = false;
  const modal = {
    classList: { contains: name => name === 'result-modal' && resultOpen },
    querySelector(selector) {
      if (selector === '.result-badge.win') {
        const winner = teams.find(team => team.won);
        return winner && { closest: name => name === 'tbody' ? winner : null };
      }
      return teams.flatMap(team => team.rows).find(row => row.marked);
    },
  };
  function mount() {
    teams = Array.from(resultBoardHTML(w).matchAll(/<tbody class="(blue|red)"[^>]*>([\s\S]*?)<\/tbody>/g), ([,team,html]) => ({
      team, won:html.includes('result-badge win'),
      rows: Array.from(html.matchAll(/<tr class="[^"]*">([\s\S]*?)<\/tr>/g), ([,rowHTML]) => {
        const avatar = rowHTML.match(/<img alt="([^"]+)"/)[1];
        const kda = rowHTML.match(/<\/td><td>([\d /]+)<\/td>/)[1];
        const meters = Array.from(rowHTML.matchAll(/class="result-meter"[^>]*>([^<]+)/g), ([,textContent]) => ({ textContent }));
        const row = {
          avatar, badges: [],
          classList: { add: name => { assert.equal(name,'result-mvp'); row.marked = true; } },
          querySelectorAll: selector => selector === '.result-meter' ? meters : [],
          cells: [{ append: badge => row.badges.push(badge) }, {}, { textContent:kda }],
        };
        return row;
      }),
    }));
  }
  mount();
  const observer = observeResultMvp({ getElementById: id => id === 'modal' && modal, createElement: () => ({}) });
  const marked = () => teams.flatMap(team => team.rows).filter(row => row.marked);
  assert.equal(marked().length,0);
  resultOpen = true;
  observer.refresh();
  observer.refresh();
  assert.deepEqual(marked(),[teams[0].rows[1]]);
  assert.deepEqual(marked()[0].badges,[{className:'result-mvp-label',textContent:'MVP'}]);

  w.winner = 'red';
  mount();
  observer.refresh();
  assert.deepEqual(marked(),[teams[1].rows[0]]);
  assert.equal(marked()[0].avatar,ally.heroId);

  for (const hero of w.entities.filter(e => e.type === 'hero')) {
    Object.assign(hero,{kills:0,deaths:0,assists:0,heroDamage:0,damageTaken:0,structureDamage:0});
  }
  mount();
  observer.refresh();
  assert.deepEqual(marked(),[teams[1].rows[0]]);
});
