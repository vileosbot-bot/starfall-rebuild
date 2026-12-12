import test from 'node:test';
import assert from 'node:assert/strict';
import { objectiveTarget, guideArrowModel, GUIDE_SAFE, AIM_CANCEL, isAimCancelDrag, aimCancelState, TOAST_MAX, TOAST_LEAVE_MS, TOAST_ICONS, toastDurationMs, pushToast, removeToast } from '../dist/hud.js';

const approx = (actual, expected) => assert.ok(Math.abs(actual - expected) <= 1e-9, `${actual} != ${expected}`);
const arrow = (sx, sy, wasEdge=false) => guideArrowModel({sx,sy,w:1000,h:500,wasEdge});

function fakeWorld() {
  const player = {x:0,y:0,team:'blue',lane:'mid',alive:true,hp:1000,maxHp:1000,recallTimer:0};
  const entities = [
    {type:'core',team:'blue',x:-43,y:43,alive:true},
    {type:'core',team:'red',x:43,y:-43,alive:true}
  ];
  for (const team of ['blue','red']) {
    const sign = team === 'blue' ? -1 : 1;
    for (const lane of ['top','mid','bot']) {
      for (let tier=1;tier<=3;tier++) {
        entities.push({type:'tower',team,lane,tier,x:sign*12*tier,y:-sign*12*tier,alive:true});
      }
    }
  }
  return {player,entities,winner:null,wave:3,time:60,camps:[]};
}

test('guide and cancel geometry constants', () => {
  assert.deepEqual(GUIDE_SAFE,{x:.07,top:.14,bottom:.2,relax:.035});
  assert.deepEqual(AIM_CANCEL,{size:1.16,right:4.4,bottom:2.7});
});

test('guide arrow points down above an on-screen objective', () => {
  assert.deepEqual(arrow(500,250),{mode:'on',x:500,y:250,angleDeg:90});
});

test('guide arrow intersects the right and top safe edges', () => {
  const right=arrow(1400,235);
  assert.equal(right.mode,'edge'); approx(right.x,930); approx(right.y,235); approx(right.angleDeg,0);
  const top=arrow(500,-100);
  assert.equal(top.mode,'edge'); approx(top.x,500); approx(top.y,70); approx(top.angleDeg,-90);
});

test('guide arrow hysteresis uses relaxed exit and strict entry', () => {
  assert.equal(arrow(950,235,false).mode,'on');
  const edge=arrow(950,235,true);
  assert.equal(edge.mode,'edge'); approx(edge.x,930);
  assert.equal(arrow(900,235,true).mode,'on');
  assert.equal(arrow(970,235,false).mode,'edge');
});

test('guide arrow mirrors a behind-camera projection toward the true direction', () => {
  const m=guideArrowModel({sx:900,sy:100,w:1000,h:600,wasEdge:false,behind:true});
  assert.equal(m.mode,'edge');
  approx(m.x,70); approx(m.y,477.65);
  assert.ok(m.x<500&&m.y>300);
  approx(m.angleDeg,Math.atan2(182,-400)*180/Math.PI);
  assert.ok(Math.abs(m.angleDeg-155.5)<.1);
});

test('guide arrow never uses on mode for a behind-camera target inside the safe area', () => {
  for (const wasEdge of [false,true]) {
    const args={sx:600,sy:300,w:1000,h:600,wasEdge};
    assert.equal(guideArrowModel(args).mode,'on');
    assert.equal(guideArrowModel({...args,behind:true}).mode,'edge');
  }
});

test('guide arrow uses the bottom safe edge for a centered behind-camera projection', () => {
  for (const wasEdge of [false,true]) {
    assert.deepEqual(guideArrowModel({sx:500,sy:282,w:1000,h:600,wasEdge,behind:true}),
      {mode:'edge',x:500,y:480,angleDeg:90});
  }
});

test('guide arrow preserves front-camera behavior with behind false or omitted', () => {
  for (const [sx,sy,wasEdge] of [[500,250,false],[1400,235,false],[500,-100,false],
    [950,235,false],[950,235,true],[900,235,true],[970,235,false],[NaN,235,false],[500,Infinity,false]]) {
    const args={sx,sy,w:1000,h:500,wasEdge};
    assert.deepEqual(guideArrowModel({...args,behind:false}),guideArrowModel(args));
  }
});

test('guide arrow rejects invalid viewport or projection', () => {
  assert.equal(guideArrowModel({sx:500,sy:250,w:0,h:500,wasEdge:false}),null);
  assert.equal(guideArrowModel({sx:500,sy:250,w:1000,h:0,wasEdge:false}),null);
  assert.equal(arrow(NaN,235),null);
  assert.equal(arrow(500,Infinity),null);
});

test('aim cancel preserves the original dx/dy thresholds', () => {
  assert.equal(isAimCancelDrag(46,-95),false);
  assert.equal(isAimCancelDrag(46,-96),true);
  assert.equal(isAimCancelDrag(45,-96),false);
  assert.equal(isAimCancelDrag(0,0),false);
});

test('aim cancel area is visible and hot only during skill drag', () => {
  assert.deepEqual(aimCancelState(true,0,true),{visible:true,hot:true});
  assert.deepEqual(aimCancelState(true,1,false),{visible:true,hot:false});
  assert.deepEqual(aimCancelState(false,0,true),{visible:false,hot:false});
  assert.deepEqual(aimCancelState(true,null,true),{visible:false,hot:false});
});

test('objective target is hidden without player, at game end, on death or recall', () => {
  assert.equal(objectiveTarget(null),null);
  let w=fakeWorld(); w.winner='blue'; assert.equal(objectiveTarget(w),null);
  w=fakeWorld(); w.player.alive=false; assert.equal(objectiveTarget(w),null);
  w=fakeWorld(); w.player.recallTimer=2; assert.equal(objectiveTarget(w),null);
});

test('low health guides the player to the own core', () => {
  const w=fakeWorld(); w.player.hp=200;
  assert.deepEqual(objectiveTarget(w),{x:-43,y:43,label:'我方水晶',kind:'home'});
  w.entities=w.entities.filter(e=>!(e.type==='core'&&e.team==='blue'));
  assert.equal(objectiveTarget(w),null);
});

test('opening wave points to the own lane tier-one tower', () => {
  const w=fakeWorld(); w.wave=0;
  assert.deepEqual(objectiveTarget(w),{x:-12,y:12,label:'中路一塔',kind:'tower'});
  w.entities.find(e=>e.type==='tower'&&e.team==='blue'&&e.lane==='mid'&&e.tier===1).alive=false;
  assert.deepEqual(objectiveTarget(w),{x:12,y:-12,label:'敌方中路一塔',kind:'tower'});
});

test('opening jungle points to the nearest own camp even before spawn', () => {
  const w=fakeWorld(); w.wave=0; w.player.lane='jungle';
  w.camps=[{side:'blue',x:3,y:4,alive:false},{side:'blue',x:30,y:40,alive:true}];
  assert.deepEqual(objectiveTarget(w),{x:3,y:4,label:'野怪营地',kind:'camp'});
  w.wave=3;
  assert.deepEqual(objectiveTarget(w),{x:30,y:40,label:'野怪营地',kind:'camp'});
  w.camps=[];
  assert.deepEqual(objectiveTarget(w),{x:12,y:-12,label:'敌方中路一塔',kind:'tower'});
});

test('objective target follows enemy lane towers then the core', () => {
  const w=fakeWorld();
  const mid=w.entities.filter(e=>e.type==='tower'&&e.team==='red'&&e.lane==='mid');
  assert.deepEqual(objectiveTarget(w),{x:12,y:-12,label:'敌方中路一塔',kind:'tower'});
  mid[0].alive=false;
  assert.deepEqual(objectiveTarget(w),{x:24,y:-24,label:'敌方中路二塔',kind:'tower'});
  mid[1].alive=false;
  assert.deepEqual(objectiveTarget(w),{x:36,y:-36,label:'敌方中路高地塔',kind:'tower'});
  mid[2].alive=false;
  assert.deepEqual(objectiveTarget(w),{x:43,y:-43,label:'敌方水晶',kind:'core'});
});

test('defending the own core takes priority over an exposed enemy core', () => {
  const w=fakeWorld();
  for (const team of ['blue','red']) w.entities.find(e=>e.type==='tower'&&e.team===team&&e.lane==='top'&&e.tier===3).alive=false;
  w.entities.push({type:'hero',team:'red',x:-42,y:42,alive:true});
  assert.deepEqual(objectiveTarget(w),{x:-43,y:43,label:'我方水晶',kind:'home'});
});

test('off-lane objective is the closest point on the mid lane', () => {
  const w=fakeWorld(); w.player.x=0; w.player.y=45;
  const target=objectiveTarget(w);
  assert.equal(target.kind,'lane'); assert.equal(target.label,'中路兵线');
  approx(target.x,-22.5); approx(target.y,22.5);
});

test('toast constants and icon kinds', () => {
  assert.equal(TOAST_MAX,3);
  assert.equal(TOAST_LEAVE_MS,260);
  assert.deepEqual(TOAST_ICONS,{warn:'!',info:'i',good:'✓'});
});

test('toast duration follows text length with a 1700 ms minimum', () => {
  assert.equal(toastDurationMs(''),1700);
  assert.equal(toastDurationMs('技能尚未冷却'),1700);
  assert.equal(toastDurationMs('a'.repeat(10)),2100);
  assert.equal(toastDurationMs('a'.repeat(20)),3300);
});

test('toast queue keeps the latest three entries in arrival order', () => {
  let list=[];
  for(const [id,text] of [[1,'a'],[2,'bb'],[3,'c'.repeat(10)]]) {
    list=pushToast(list,{id,text,kind:'info'},0);
  }
  assert.deepEqual(list,[
    {id:1,text:'a',kind:'info',expiresAt:1700,again:false},
    {id:2,text:'bb',kind:'info',expiresAt:1700,again:false},
    {id:3,text:'c'.repeat(10),kind:'info',expiresAt:2100,again:false}
  ]);
  const next=pushToast(list,{id:4,text:'d',kind:'good'},0);
  assert.equal(next.length,3);
  assert.deepEqual(next.map(t=>t.id),[2,3,4]);
  assert.deepEqual(next.map(t=>t.text),['bb','c'.repeat(10),'d']);
  assert.equal(next[2].again,false);
  assert.equal(next[2].expiresAt,1700);
});

test('duplicate toast refreshes kind and expiry and moves to the end', () => {
  let list=pushToast([],{id:1,text:'a',kind:'info'},0);
  list=pushToast(list,{id:2,text:'b',kind:'good'},0);
  const next=pushToast(list,{id:3,text:'a',kind:'warn'},1000);
  assert.deepEqual(next,[
    {id:2,text:'b',kind:'good',expiresAt:1700,again:false},
    {id:3,text:'a',kind:'warn',expiresAt:1000+toastDurationMs('a'),again:true}
  ]);
  assert.deepEqual(next[0],list[1]);
});

test('unknown or omitted toast kind defaults to info', () => {
  const unknown=pushToast([],{id:1,text:'a',kind:'bogus'},0);
  const omitted=pushToast([],{id:2,text:'b'},0);
  assert.equal(unknown[0].kind,'info');
  assert.equal(omitted[0].kind,'info');
});

test('empty toast text returns an unchanged copy of the queue', () => {
  const list=pushToast([],{id:1,text:'a',kind:'info'},0);
  const next=pushToast(list,{id:2,text:'',kind:'warn'},1000);
  assert.deepEqual(next,list);
  assert.notStrictEqual(next,list);
});

test('removeToast removes only the matching id and preserves order', () => {
  let list=[];
  for(const [id,text] of [[1,'a'],[2,'b'],[3,'c']])list=pushToast(list,{id,text},0);
  const next=removeToast(list,2);
  assert.deepEqual(next,[list[0],list[2]]);
  const missing=removeToast(list,999);
  assert.deepEqual(missing,list);
  assert.notStrictEqual(missing,list);
});

test('toast helpers do not mutate the input queue or its entries', () => {
  const a=Object.freeze({id:1,text:'a',kind:'info',expiresAt:1700,again:false});
  const b=Object.freeze({id:2,text:'b',kind:'good',expiresAt:1700,again:false});
  const c=Object.freeze({id:3,text:'c',kind:'warn',expiresAt:1700,again:false});
  const list=Object.freeze([a,b,c]);
  const refreshed=pushToast(list,{id:4,text:'a',kind:'warn'},1000);
  const overflow=pushToast(list,{id:5,text:'d',kind:'info'},1000);
  const removed=removeToast(list,2);
  assert.notStrictEqual(refreshed,list);
  assert.notStrictEqual(overflow,list);
  assert.notStrictEqual(removed,list);
  assert.deepEqual(refreshed.map(t=>t.id),[2,3,4]);
  assert.deepEqual(overflow.map(t=>t.id),[2,3,5]);
  assert.deepEqual(removed.map(t=>t.id),[1,3]);
  assert.deepEqual(list,[
    {id:1,text:'a',kind:'info',expiresAt:1700,again:false},
    {id:2,text:'b',kind:'good',expiresAt:1700,again:false},
    {id:3,text:'c',kind:'warn',expiresAt:1700,again:false}
  ]);
});
