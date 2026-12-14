import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { createJoystick } from '../dist/touch.js';
import { World } from '../dist/sim.js';
import { statsTooltip, hudState } from '../dist/hud.js';

const source = name => readFileSync(new URL('../dist/' + name, import.meta.url), 'utf8');
const app = source('app.js'), css = source('hud.css');

test('状态卡读取实际英雄，并随属性变化刷新全部 15 项和两条说明', () => {
  const p = new World({heroId:'fighter', seed:1122}).player;
  const initial = statsTooltip(p);
  assert.doesNotMatch(initial, /NaN|undefined/);
  assert.match(initial, /暴击伤害 200%/);
  Object.assign(p, {
    ad:121, ap:78, armor:97, mr:54, attackSpeed:1.125, speed:5.6,
    cdr:.3, lifesteal:.2, critChance:.25, critDamage:2.3,
    armorPen:.35, magicPen:.12, hpRegen:11.6, manaRegen:3.2, range:6.5
  });
  assert.deepEqual(statsTooltip(Object.freeze(p)).split('\n'), [
    '物攻 121','法强 78','护甲 97','魔抗 54','攻速 1.13 次/秒','移速 5.6',
    '冷却缩减 30%（上限 40%）','吸血 20%（只对普攻生效）',
    '暴击 25%','暴击伤害 230%','物穿 35%','法穿 12%',
    '回血 11.6/秒','回蓝 3.2/秒','射程 6.5'
  ]);
  assert.match(app, /\$\('\.hc-stats'\),tip=statsTooltip\(p\);\s*if\(stats.title!==tip\)stats.title=tip/);
});

test('未启用、缺少玩家、阵亡、暂停均禁止战斗指令，复活和继续时解除', () => {
  const w = {player:{alive:true}, paused:false};
  const locked = {isOver:false,inputBlocked:true};
  const active = {isOver:false,inputBlocked:false};
  assert.deepEqual(hudState(null,true),locked);
  assert.deepEqual(hudState({},true),locked);
  assert.deepEqual(hudState(w,false),locked);
  assert.deepEqual(hudState(w,true),active);
  w.player.alive=false;
  assert.deepEqual(hudState(w,true),locked);
  w.paused=true;
  w.player.alive=true;
  assert.deepEqual(hudState(w,true),locked);
  w.paused=false;
  assert.deepEqual(hudState(w,true),active);
});

test('双方获胜均立即锁定并淡出，下一局清除终局状态', () => {
  for(const winner of ['red','blue']){
    const w = {player:{alive:true},winner};
    assert.deepEqual(hudState(w,true),{isOver:true,inputBlocked:true});
    w.winner=null;
    assert.deepEqual(hudState(w,true),{isOver:false,inputBlocked:false});
  }
  const fade = css.match(/#battle\.is-over :is\(([^)]+)\)\{([^}]+)\}/);
  for(const id of ['skill-controls','joystick','shop-bag','quick-buy','gold-chip','hero-card','buffs'])
    assert.ok(fade[1].split(',').includes('#'+id), id);
  assert.match(fade[2], /opacity:0;/);
  assert.match(fade[2], /transition:opacity \.5s/);
  assert.match(fade[2], /pointer-events:none/);
});

test('仅锁战场和战斗控件，暂停入口、终局横幅与弹窗可命中', () => {
  assert.match(app, /battle.classList.toggle\('is-over',isOver\)/);
  assert.match(app, /battle.classList.toggle\('is-locked',locked\)/);
  assert.match(app, /world\.paused=true;(?:renderTime=0;)?syncBattleState\(\)/);
  assert.match(app, /world\.paused=false;(?:renderTime=0;)?syncBattleState\(\)/);
  assert.match(app, /function updateHUD\(\)\{\s*syncBattleState\(\)/);
  assert.match(app, /if\(locked[^{}]+\{\s*pressed.clear\(\);joystick\?\.reset\(\);autoAttackHeld=false/);
  assert.match(app, /function issueAt[^{]+\{\s*if\(modalType\|\|battleState\(\).inputBlocked\)return/);
  const lock = css.match(/#battle\.is-locked #battlefield,[^{]+\{pointer-events:none!important\}/)[0];
  for(const id of ['mini-wrap','skill-controls','joystick','gold-chip','hero-card','buffs'])
    assert.ok(lock.includes('#'+id), id);
  assert.doesNotMatch(lock, /#hud|pause-button|banner|overlay|modal/);
  assert.doesNotMatch(css, /#battle\.is-locked #hud \*/);
  assert.match(css, /#battle\.is-locked #pause-button\{pointer-events:auto\}/);
  assert.match(css, /#battle\.is-over #announce-banner\{pointer-events:auto\}/);
  assert.doesNotMatch(css.match(/#battle\.is-over :is\([^)]+\)/)[0], /banner|pause-button|overlay|modal/);
  assert.match(source('index.html'), /id="battle"[\s\S]*?id="hud"[\s\S]*?<\/section>\s*<div id="overlay"/);
});

test('多指操作和阵亡保留摇杆，进入暂停、终局或离场时各清一次', () => {
  const classes = new Set();
  const classList = {
    contains: name => classes.has(name),
    toggle: (name, on) => on ? classes.add(name) : classes.delete(name)
  };
  const root = Object.assign(new EventTarget(), {
    classList, getBoundingClientRect: () => ({left:0,top:0,width:100,height:100})
  });
  const joystick = createJoystick(root, {style:{}});
  const touch = (type, pointerId) => root.dispatchEvent(Object.assign(new Event(type), {
    pointerId, clientX:84, clientY:50
  }));
  const world = {player:{alive:true}, paused:false};
  let resets = 0, followCalls = 0;
  const ctx = {
    world, screen:'battle', hudState, battle:{classList,dataset:{}}, pressed:new Set(),
    pausedMatch:null, pauseForModal:false, document:{hidden:false}, interruptBattleSampling(){},
    joystick:{reset(){ resets++; joystick.reset(); }},
    syncAimCancel(){}, skillPresses:[], peek:{pointerId:6}, followHero(){ followCalls++; }
  };
  runInNewContext(app.slice(app.indexOf('function battleState('), app.indexOf('function changeScreen(')), ctx);
  const sync = ctx.syncBattleState;
  sync();
  touch('pointerdown', 2);
  touch('pointerdown', 3);
  touch('pointerdown', 4);
  sync();
  touch('pointerup', 4);
  touch('pointerup', 3);
  sync();
  assert.equal(joystick.pointerId, 2);
  world.player.alive = false;
  sync();
  assert.equal(ctx.battleState().inputBlocked, true);
  assert.equal(joystick.pointerId, 2);
  assert.equal(resets, 0);
  ctx.pauseForModal = true;
  ctx.syncMatchPause(); sync();
  assert.equal(world.paused, true);
  assert.equal(ctx.battle.dataset.matchState, 'paused');
  assert.equal(joystick.pointerId, null);
  assert.equal(resets, 1);
  assert.equal(followCalls, 1);
  ctx.pauseForModal = false;
  world.player.alive = true;
  ctx.syncMatchPause();
  assert.equal(world.paused, false);
  assert.equal(ctx.battle.dataset.matchState, 'running');
  touch('pointerdown', 5);
  world.winner = 'blue';
  sync(); sync();
  assert.ok(classes.has('is-over') && classes.has('is-locked'));
  assert.equal(joystick.pointerId, null);
  assert.equal(resets, 2);
  world.winner = null;
  sync();
  touch('pointerdown', 6);
  ctx.screen = 'home';
  sync(); sync();
  assert.equal(joystick.pointerId, null);
  assert.equal(resets, 3);
});
