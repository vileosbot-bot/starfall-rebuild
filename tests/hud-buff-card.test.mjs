import test from 'node:test';
import assert from 'node:assert/strict';
import { BUFF_MAX, BUFF_PRIORITY, normalizeBuffs, buffModel, buffTooltip, LEVEL_UP_MS, NEW_ITEM_MS, passiveTooltip, xpTooltip, itemTooltip, levelUpTriggered, newItemSlots } from '../dist/hud.js';

const approx=(actual,expected)=>assert.ok(Math.abs(actual-expected)<=1e-9,`${actual} != ${expected}`);
const entry=(id,timeLeft,total=null,extra={})=>({id,name:id,icon:'测',kind:'good',timeLeft,total,stacks:1,effect:'测试',...extra});
const ids=list=>list.map(b=>b.id);
const emptyPlayer=()=>({
  team:'blue',heroId:'tank',shield:0,shieldTimer:0,
  _frostUntil:0,_burnUntil:0,_empoweredUntil:0,_critUntil:0,_passiveUntil:0,_passiveStacks:0,
  stunTimer:0,slowTimer:0,slowAmount:0,attackBuffTimer:0,attackBuff:0,
  hasteTimer:0,hasteAmount:0,reductionTimer:0,reduction:0,invulnerableTimer:0,
});

test('buff constants prioritize negative effects and cap the row at ten',()=>{
  assert.equal(BUFF_MAX,10);
  assert.deepEqual(BUFF_PRIORITY.slice(0,2),['stun','slow']);
  for(const id of ['blessing','shield','passive-stacks'])assert.ok(BUFF_PRIORITY.includes(id));
});

test('normalizeBuffs keeps the longest remaining entry and the first on ties',()=>{
  const shorter=entry('frost',3,70,{effect:'shorter'});
  const longer=entry('frost',7,70,{effect:'longer'});
  const tied=entry('frost',7,70,{effect:'later tie'});
  const list=normalizeBuffs([shorter,longer,tied,entry('shield',null),entry('shield',2)]);
  assert.deepEqual(ids(list),['frost','shield']);
  assert.equal(list[0].timeLeft,7);
  assert.equal(list[0].effect,'longer');
  assert.equal(list[1].timeLeft,2);
});

test('normalizeBuffs removes expired or unnamed entries and caps by priority',()=>{
  assert.deepEqual(normalizeBuffs([entry('stun',0),entry('slow',-1),entry('',2)]),[]);
  const twelve=BUFF_PRIORITY.slice(0,12).reverse().map(id=>entry(id,1));
  const list=normalizeBuffs(twelve);
  assert.equal(list.length,10);
  assert.deepEqual(ids(list),BUFF_PRIORITY.slice(0,10));
});

test('normalizeBuffs sorts known ids and preserves unknown id order',()=>{
  const list=normalizeBuffs(['shield','stun','unknown-a','frost','unknown-b'].map(id=>entry(id,1)));
  assert.deepEqual(ids(list),['stun','frost','shield','unknown-a','unknown-b']);
});

test('normalizeBuffs computes clamped fractions and handles unknown durations',()=>{
  const list=normalizeBuffs([entry('frost',35,70),entry('burn',90,70),entry('shield',2),entry('crit',null,70)]);
  approx(list.find(b=>b.id==='frost').fraction,.5);
  approx(list.find(b=>b.id==='burn').fraction,1);
  approx(list.find(b=>b.id==='shield').fraction,1);
  approx(list.find(b=>b.id==='crit').fraction,1);
});

test('normalizeBuffs does not mutate the array or its entries',()=>{
  const input=Object.freeze([Object.freeze(entry('shield',2)),Object.freeze(entry('frost',35,70))]);
  const before=input.map(b=>({...b}));
  const list=normalizeBuffs(input);
  assert.notStrictEqual(list,input);
  assert.deepEqual(input,before);
  assert.equal(input.length,2);
  for(const b of list)assert.notStrictEqual(b,input.find(e=>e.id===b.id));
});

test('buffModel derives slow, team blessing, frost and aggregate shield',()=>{
  const world={time:100,player:{...emptyPlayer(),shield:500,shieldTimer:2.5,_frostUntil:135,slowTimer:1.2,slowAmount:.35},_blessing:{blue:140,red:0}};
  const list=buffModel(world);
  assert.deepEqual(ids(list),['slow','blessing','frost','shield']);
  const frost=list.find(b=>b.id==='frost');
  assert.equal(frost.timeLeft,35);
  approx(frost.fraction,.5);
  assert.equal(list.find(b=>b.id==='shield').effect,'护盾 500');
  assert.ok(list.find(b=>b.id==='slow').effect.includes('35%'));
});

test('buffModel returns an empty list for inactive or missing player state',()=>{
  assert.deepEqual(buffModel({time:100,player:emptyPlayer()}),[]);
  assert.deepEqual(buffModel(null),[]);
  assert.deepEqual(buffModel({}),[]);
});

test('buffModel gates passive stacks by marksman, expiry and positive stacks',()=>{
  const p={...emptyPlayer(),heroId:'marksman',_passiveStacks:4,_passiveUntil:101.5};
  const world={time:100,player:p};
  const list=buffModel(world);
  assert.deepEqual(ids(list),['passive-stacks']);
  assert.equal(list[0].stacks,4);
  approx(list[0].fraction,.5);
  assert.deepEqual(buffModel({...world,player:{...p,heroId:'tank'}}),[]);
  assert.deepEqual(buffModel({...world,player:{...p,_passiveUntil:100}}),[]);
  assert.deepEqual(buffModel({...world,player:{...p,_passiveStacks:0}}),[]);
});

test('buffTooltip formats stacks, rounded remaining seconds and effect',()=>{
  const b=entry('passive-stacks',1.2,3,{name:'猿臂连射',stacks:4,effect:'每层提高攻击速度，满层提高移速'});
  assert.deepEqual(buffTooltip(b).split('\n'),['猿臂连射 ×4','剩余 2 秒',b.effect]);
  assert.equal(buffTooltip({...b,timeLeft:null}),`猿臂连射 ×4\n${b.effect}`);
  assert.equal(buffTooltip({...b,stacks:1,timeLeft:null,effect:''}),'猿臂连射');
  assert.equal(buffTooltip(null),'');
});

test('card feedback constants match the CSS animation durations',()=>{
  assert.equal(LEVEL_UP_MS,900);
  assert.equal(NEW_ITEM_MS,2400);
});

test('passiveTooltip describes the hero passive and handles missing definitions',()=>{
  assert.equal(passiveTooltip({passive:{name:'覆盾震地',desc:'每第三次普攻…'}}),'被动 · 覆盾震地\n每第三次普攻…');
  assert.equal(passiveTooltip(null),'');
  assert.equal(passiveTooltip({}),'');
  assert.equal(passiveTooltip({passive:null}),'');
});

test('xpTooltip floors XP and reports max level',()=>{
  assert.equal(xpTooltip({level:3,xp:120.7,xpToNext:280}),'等级 3 · 经验 120/280');
  assert.equal(xpTooltip({level:15,xp:0,xpToNext:0}),'等级 15 · 已满级');
  assert.equal(xpTooltip(null),'');
});

test('itemTooltip reports details, passive and 60 percent sale return',()=>{
  const item={name:'移速草鞋',description:'移动速度 +0.5',price:250,passive:null};
  assert.deepEqual(itemTooltip(item).split('\n'),['移速草鞋','移动速度 +0.5','售价 250 金币 · 出售返还 150 金币']);
  assert.deepEqual(itemTooltip({...item,passive:{name:'收割'}}).split('\n'),['移速草鞋','移动速度 +0.5','装备效果 · 收割','售价 250 金币 · 出售返还 150 金币']);
  assert.equal(itemTooltip(null),'空装备栏');
  assert.equal(itemTooltip(undefined),'空装备栏');
});

test('levelUpTriggered requires a previous level and a strict increase',()=>{
  assert.equal(levelUpTriggered(null,1),false);
  assert.equal(levelUpTriggered(1,1),false);
  assert.equal(levelUpTriggered(1,2),true);
  assert.equal(levelUpTriggered(2,5),true);
  assert.equal(levelUpTriggered(5,1),false);
});

test('newItemSlots detects additions and replacements without mutating either input',()=>{
  assert.deepEqual(newItemSlots(null,['boots',null]),[]);
  assert.deepEqual(newItemSlots([null,null],['boots',null]),[0]);
  const prev=Object.freeze(['boots',null]);
  const next=Object.freeze(['boots_guard','blood_scythe']);
  assert.deepEqual(newItemSlots(prev,next),[0,1]);
  assert.deepEqual(prev,['boots',null]);
  assert.deepEqual(next,['boots_guard','blood_scythe']);
  assert.deepEqual(newItemSlots(['boots'],[null]),[]);
  assert.deepEqual(newItemSlots(['boots',null],['boots',null]),[]);
});
