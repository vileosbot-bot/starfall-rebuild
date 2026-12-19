import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lastDeath, deathLines, respawnRingProgress, feedObjectiveModel, scoreboardRowState } from '../dist/hud.js';

const read = file => readFileSync(new URL('../dist/' + file, import.meta.url), 'utf8');
const app = read('app.js'), css = read('hud.css'), html = read('index.html');
const board = app.slice(app.indexOf('function boardHTML('), app.indexOf('function openScoreboard('));
const auto = '阵亡期间金币照涨，自动出装照买。';
const manual = '阵亡期间金币照涨，可以打开商店买装备。';

test('GAP-290 最近一次死亡保留击杀字段，按序取四名有效助攻的快照', () => {
  const heroes = Array.from({ length: 7 }, (_, id) => ({ type:'hero', id, heroId:'h'+id, name:'英雄'+id }));
  Object.assign(heroes[1], { role:'法师', level:8 });
  heroes.push({ type:'tower', id:7, heroId:'tower' }, { type:'hero', id:8 });
  const world = {
    player:heroes[0], getEntity:id => heroes[id],
    events:[
      { type:'kill', victimId:0 },
      { type:'kill', victimId:0, killerId:1, firstBlood:true, time:10, assists:[1,0,7,5,8,99,3,2,6,4] },
      { type:'kill', victimId:2 }
    ]
  };
  const assists = [5,3,2,6].map(id => ({ id, heroId:'h'+id, name:'英雄'+id }));
  assert.deepEqual(lastDeath(world), { killer:heroes[1], first:true, time:10, assists });
  assert.deepEqual(deathLines(world, true), {
    banner:'敌方英雄1 击杀了你', killer:'击杀者 敌方 英雄1 法师 Lv.8',
    first:true, killerHeroId:'h1', assists, tip:auto
  });
});

test('GAP-290 非英雄击杀、缺事件与自动出装默认值', () => {
  const world = { player:{ id:1, autoBuy:true }, events:[{ type:'kill', victimId:1, assists:'bad' }] };
  assert.deepEqual(deathLines(world, false), {
    banner:'你被防御塔或野怪击杀', killer:'击杀者 防御塔 / 野怪',
    first:false, killerHeroId:null, assists:[], tip:manual
  });
  world.events = [];
  assert.equal(lastDeath(world), null);
  assert.deepEqual(deathLines(world).assists, []);
  assert.equal(deathLines(world).tip, auto);
  world.player.autoBuy = false;
  assert.equal(deathLines(world).tip, manual);
});

test('GAP-290 环进度钳位，非有限值归零', () => {
  for (const [timer, expected] of [[0,0],[5,.5],[10,1],[12,1],[-1,0],[NaN,0],[Infinity,0]])
    assert.equal(respawnRingProgress(timer,10),expected);
  for (const total of [0,-1,NaN,Infinity]) assert.equal(respawnRingProgress(5,total),0);
});

test('GAP-290 死亡界面接入提示、助攻与进度环', () => {
  for (const id of ['death-assists','death-tip','death-ring']) assert.ok(html.includes('id="'+id+'"'));
  assert.match(css, /\.death-ring\{[^}]*--p:1[^}]*conic-gradient\([^}]*var\(--p\)/);
  assert.match(css, /\.death-assists\[hidden\]\{display:none/);
  assert.ok(app.includes('deathLines(world,settings.autoBuy)'));
  assert.ok(app.includes('deathRingTotal=Math.max(deathRingTotal,p.respawnTimer||0)'));
});

test('GAP-291 塔以摧毁方判断敌我，按塔名、路与级别、文本依次回退', () => {
  const tower = fields => feedObjectiveModel({ type:'tower', team:'red', ...fields }, 'red');
  assert.deepEqual(tower({ lane:'top', tier:1 }), { kind:'tower', side:'我方摧毁', name:'下路一塔', icon:'tower', deadIcon:true });
  assert.equal(tower({ team:'blue' }).side, '敌方摧毁');
  assert.equal(tower({ lane:'mid', tier:2 }).name, '中路二塔');
  assert.equal(tower({ lane:'bot', tier:3 }).name, '上路高地塔');
  assert.equal(tower({ towerName:'指定塔', lane:'mid', tier:1 }).name, '指定塔');
  assert.equal(tower({ text:'敌方摧毁上路二塔' }).name, '上路二塔');
  assert.equal(tower({ text:'我方摧毁' }).name, '防御塔');
  assert.equal(tower({}).name, '防御塔');
});

test('GAP-291 仅有文本的塔和野怪事件剥离蓝红方动作前缀，保留目标阵营', () => {
  for (const [type, team, text, expected] of [
    ['tower', 'blue', '蓝方摧毁红方中路一塔', '我方摧毁红方中路一塔'],
    ['tower', 'red', '红方摧毁蓝方上路二塔', '敌方摧毁蓝方上路二塔'],
    ['monster', 'blue', '蓝方击败河道巨龙', '我方击败河道巨龙'],
    ['monster', 'red', '红方击败星陨巨灵', '敌方击败星陨巨灵'],
  ]) {
    const { side, name } = feedObjectiveModel({ type, team, text }, 'blue');
    assert.equal(side + name, expected, text);
  }
});

test('GAP-291 史诗名称与击败方，其他事件和非法队伍走纯文本', () => {
  const epic = fields => feedObjectiveModel({ type:'monster', team:'blue', ...fields }, 'blue');
  assert.deepEqual(epic({ text:'我方击败河道巨龙' }), { kind:'epic', side:'我方击败', name:'河道巨龙', icon:'magic', deadIcon:false });
  assert.equal(epic({ team:'red' }).side,'敌方击败');
  assert.equal(epic({ text:'敌方击败星陨巨灵' }).name,'星陨巨灵');
  assert.equal(epic({ variant:'abyss_drake' }).name,'河道巨龙');
  assert.equal(epic({ variant:'star_colossus' }).name,'星陨巨灵');
  assert.equal(epic({ monsterName:'指定名称', variant:'star_colossus' }).name,'指定名称');
  assert.equal(epic({}).name,'史诗野怪');
  for (const e of [null, {}, { type:'kill', team:'blue' }, { type:'tower' }, { type:'monster', team:'neutral' }])
    assert.equal(feedObjectiveModel(e,'blue'),null);
});

test('GAP-291 结构化目标播报保留原击杀头像分支', () => {
  assert.ok(app.includes('feedObjectiveModel(e,world.player.team)'));
  assert.match(app, /class="feed-tower is-dead"[^>]*>.*iconSVG\('tower'/);
  assert.ok(app.includes(`  if(killer?.heroId&&victim?.heroId){
    const assistHTML=assists.length?\`<span class="feed-assists">\${assists.map(h=>feedFace(h,'assist')).join('')}</span>\`:'';
    row.innerHTML=\`\${feedFace(killer,'killer')}\${assistHTML}<span class="feed-ico" aria-hidden="true">\${iconSVG('sword',{size:15,color:'currentColor'})}</span><span class="feed-text">\${escape(e.text)}</span>\${feedFace(victim,'victim dead')}\`;
  }else{`));
});

test('GAP-292 装备逐位补空或截断，只统计六格', () => {
  for (const [items,count] of [[undefined,0],[[],0],[['a',null,'b','c'],3],[[1,2,3,4,5,6],6],[[1,2,3,4,5,6,7],6]]) {
    const state = scoreboardRowState({ alive:true, items });
    assert.deepEqual(state.slots, [...(items || []), ...Array(6).fill(null)].slice(0,6));
    assert.equal(state.itemCount,count);
  }
  for (const token of ['score-slot','is-empty','iconSVG(item.id','aria-label="装备 ${state.itemCount}/6"'])
    assert.ok(board.includes(token));
  assert.ok(!board.includes('filter(Boolean).length}/6'));
});

test('GAP-293 存活隐藏、阵亡秒数向上取整且非负', () => {
  const live = scoreboardRowState({ alive:true, respawnTimer:10 });
  assert.equal(live.dead,false);
  assert.equal(live.respawnText,'');
  for (const [respawnTimer,seconds] of [[21.2,22],[.1,1],[0,0],[-2,0]]) {
    const state = scoreboardRowState({ alive:false, respawnTimer });
    assert.equal(state.dead,true);
    assert.equal(state.respawnText,'复活中 '+seconds+'s');
  }
});

test('GAP-293 实时战况刷新橙色胶囊，结算关闭倒计时', () => {
  assert.ok(board.includes('is-dead'));
  assert.match(board,/live&&state.dead.*score-respawn/);
  assert.ok(!board.includes(' †'));
  assert.ok(app.includes('lastBoard>.25'));
  assert.match(app,/showModal\('result'.*boardHTML\(false\)/);
  assert.match(css,/\.score-respawn\{[^}]*rgba\(197,86,30,\.95\)[^}]*#FF8C00/);
});

test('GAP-368 实时表头、职业图标与竖屏装备行', () => {
  assert.match(board,/head=live\?.*class="sb-head".*fmt\(world.time\).*松开 Tab 关闭/);
  assert.match(board,/roleIcons\[h.role\][\s\S]*class="sb-rolei".*iconSVG\(roleIcon/);
  for (const pair of ["坦克:'shield'","战士:'sword'","法师:'magic'","射手:'bow'","刺客:'dagger'"])
    assert.ok(board.includes(pair));
  assert.match(board,/sb-long.*击杀 .*sb-short.*K\/D\/A/);
  const portrait = css.match(/@media\(orientation:portrait\)\{\s*\.scoreboard-modal\b[\s\S]*?\n\}/)?.[0] ?? '';
  assert.match(portrait,/\.sb-hint,\.sb-long\{display:none/);
  assert.match(portrait,/\.sb-rolei\{display:inline-flex/);
  assert.match(portrait,/\.score-items\{grid-row:2;grid-column:1\/-1/);
  assert.match(css,/@media\(orientation:landscape\) and \(max-height:470px\)\{[\s\S]*?\.score-table td\{height:calc\(31 \* var\(--u\)\)/);
});

test('GAP-369 回城主副文、入场与五秒进度', () => {
  assert.match(html,/id="channel".*回城<small>移动或受到伤害会中断<\/small>.*class="channel-bar"><b><\/b>/);
  assert.ok(app.includes("channel.classList.toggle('is-on',recalling)"));
  assert.ok(app.includes("channel.style.setProperty('--p',1-p.recallTimer/5)"));
  assert.match(css,/\.channel\{[^}]*width:max\(200px,calc\(250 \* var\(--u\)\)\)/);
  assert.match(css,/\.channel b\{[^}]*transform-origin:left;transform:scaleX\(var\(--p,0\)\);background:linear-gradient/);
  assert.match(css,/\.channel\.is-on\{animation:recall-in \.2s/);
});

test('GAP-372 横屏常显战绩与补刀数并为双行控件留出播报间距', () => {
  const landscape = width => css.split(`@media(orientation:landscape) and (max-width:${width}px){`)[1]?.split('\n}')[0] || '';
  assert.match(html,/class="hud-cs"[^>]*>.*id="cs"/);
  assert.match(landscape(920),/\.sb-team>span,\.hud-top-right \.icon-button small\{display:none/);
  assert.match(landscape(920),/\.hud-top-right \.kda\{display:flex/);
  assert.match(landscape(920),/\.hud-top-right \.hud-cs\{display:inline-flex/);
  assert.match(landscape(920),/\.hud-cs #cs\{opacity:1;font-variant-numeric:tabular-nums\}/);
  assert.doesNotMatch(landscape(920),/\.hud-cs:[^ ]+\s+#cs\{[^}]*opacity:/);
  assert.match(landscape(760),/\.scorebar \.sb-icon\{display:none/);
  assert.match(landscape(760),/\.scorebar \.sb-wave\{font-size:10px;padding:1px 6px/);
  assert.doesNotMatch(landscape(760),/\.sb-wave\{[^}]*display:none/);
  assert.match(landscape(760),/\.hud-top-right\{flex-direction:column/);
  assert.match(landscape(760),/\.killfeed\{top:calc\(max\(10px,env\(safe-area-inset-top\)\) \+ 60px\);gap:2px/);
  assert.match(landscape(760),/\.killfeed \.feed-row\{padding-block:1px/);
});
