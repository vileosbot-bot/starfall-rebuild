import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Exercise the actual app templates and HUD helper without starting WebGL or the UI.
const app = readFileSync(new URL('../dist/app.js', import.meta.url), 'utf8');
const hud = readFileSync(new URL('../dist/hud.js', import.meta.url), 'utf8');
const scoreboardRowState = Function(hud.slice(hud.indexOf('export function scoreboardRowState('),
  hud.indexOf('const worldFeedback')).replace('export function', 'function') + '\nreturn scoreboardRowState;')();
const helpers = app.slice(app.indexOf('function boardSlots('), app.indexOf('function openScoreboard('));
const { resultModel, resultBoardHTML } = Function(
  'scoreboardRowState', 'getItem', 'iconSVG', 'portrait', 'escape', 'fmt',
  helpers + '\nreturn {resultModel, resultBoardHTML};'
)(scoreboardRowState, id => ({id, name:id}), id => id,
  id => `<img alt="${id}">`, s => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;'), String);

function fixture(winner = 'blue') {
  const entities = ['blue','red'].flatMap((team, side) => Array.from({length:5}, (_, i) => ({
    type:'hero', id:side*5+i, heroId:['tank','fighter','mage','marksman','assassin'][i],
    name:`${team} & ${i}`, team, isPlayer:side===0 && i===1, alive:i!==2,
    level:1+side*5+i, cs:side*10+i, goldEarned:1000+side*1000+i*123+.9, gold:50+i,
    items:[null,'boots'], kills:i, deaths:1, assists:2, heroDamage:(i+1)*25,
    damageTaken:(i+1)*50, structureDamage:(i+1)*10
  })));
  entities[0].goldEarned=0; // Zero is a real counter, not a missing ledger.
  delete entities[5].goldEarned; // Legacy/incomplete ledger uses available gold.
  delete entities[5].cs;
  entities.push({type:'tower',team:'red',alive:false});
  return {entities, score:{blue:7,red:3}, time:120, winner};
}

test('GAP-555: settlement model exposes per-hero level, last hits and cumulative earned gold for both teams', () => {
  const w=fixture(), teams=resultModel(w);
  assert.deepEqual(teams.map(t=>[t.team,t.kills,t.towers,t.rows.length]),[['blue',7,1,5],['red',3,0,5]]);
  assert.deepEqual(teams[0].rows.map(r=>[r.level,r.cs,r.gold]),[[1,0,0],[2,1,1123],[3,2,1246],[4,3,1369],[5,4,1492]]);
  assert.deepEqual(teams[1].rows.map(r=>[r.level,r.cs,r.gold]),[[6,0,50],[7,11,2123],[8,12,2246],[9,13,2369],[10,14,2492]]);
  assert.equal(teams[0].rows[1].player,true);
  assert.deepEqual(teams[0].rows[1].slots,[null,'boots',null,null,null,null]);
  assert.equal(teams[0].rows[1].kda,'1 / 1 / 2');
  assert.deepEqual(teams[0].rows[1].bars.map(b=>b.percent),[40,40,40]);
});

test('GAP-555: result HTML has ten avatar-level badges and labeled CS/economy cells, retaining KDA, meters and winner indices', () => {
  for (const winner of ['blue','red']) {
    const w=fixture(winner), html=resultBoardHTML(w), teams=resultModel(w);
    const headers=[...html.matchAll(/<thead>[\s\S]*?<\/thead>/g)][0][0];
    assert.deepEqual([...headers.matchAll(/<th>([^<]+)<\/th>/g)].map(m=>m[1]),
      ['英雄','装备','K / D / A','对英雄伤害','承受伤害','推塔伤害','补刀','经济','胜负']);
    const rows=[...html.matchAll(/<tr class="[^"]*">([\s\S]*?)<\/tr>/g)].map(m=>m[1]);
    assert.equal(rows.length,10);
    for (const [i,row] of rows.entries()) {
      const model=teams.flatMap(t=>t.rows)[i];
      const cells=[...row.matchAll(/<(th|td)\b[^>]*>[\s\S]*?<\/\1>/g)].map(m=>m[0]);
      assert.equal(cells.length,9);
      assert.ok(cells[0].includes(`<span class="score-avatar"><img alt="${model.heroId}"><span class="result-level" aria-label="等级 ${model.level}">${model.level}</span></span>`));
      assert.match(cells[0],/&amp;/);
      assert.match(cells[1],/class="score-slots"/);
      assert.equal((cells[1].match(/class="score-slot(?: is-empty)?"/g)||[]).length,6);
      assert.equal(cells[2],`<td>${model.kda}</td>`); // portraits.js observeResultMvp reads cells[2].
      assert.deepEqual(cells.slice(3,6).map(c=>c.match(/data-label="([^"]+)"/)[1]),['对英雄伤害','承受伤害','推塔伤害']);
      assert.equal(cells[6],`<td class="result-count result-cs" data-label="补刀">${model.cs}</td>`);
      assert.equal(cells[7],`<td class="result-count result-gold" data-label="经济">${model.gold.toLocaleString('zh-CN')}</td>`);
      assert.ok(cells[8].includes(`class="result-badge ${model.won?'win':'loss'}"`));
    }
    assert.equal((html.match(/class="result-meter"/g)||[]).length,30);
    assert.equal((html.match(/class="result-badge win"/g)||[]).length,5);
    assert.doesNotMatch(html,/NaN|undefined|复活中/);
    assert.match(html,/\.result-level\{position:absolute;right:0;bottom:0;[^}]*background:rgba\(8,16,30,\.78\)/);
    assert.match(html,/@media\(orientation:portrait\),\(max-width:680px\)\{[\s\S]*?\.result-cs\{grid-area:4\/1\/5\/4\}[\s\S]*?\.result-gold\{grid-area:4\/4\/5\/7\}[\s\S]*?content:attr\(data-label\)/);
  }
  assert.match(app,/showModal\('result'.*boardHTML\(false\)/);
});
