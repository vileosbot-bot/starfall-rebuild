import test from 'node:test';
import assert from 'node:assert/strict';
import {buildFieldUnit, HERO_BUILDERS, fieldUnitPose, standardPose} from '../dist/models3d.js';
import {VERTEX_STRIDE as S} from '../dist/glkit.js';
import {MAP} from '../dist/sim.js';
import {Renderer3D} from '../dist/render3d.js';

// Both teams, three lanes, two melee and one of each optional unit per lane.
const wave = {melee:12,ranged:6,super:6,siege:6};
const baseline = {melee:759,ranged:814,super:846,siege:676,mossback:1444,glimwing:952,
  frost_golem:1236,ember_golem:1818,abyss_drake:1428,star_colossus:852};
const triangles = model => Object.values(model.groups).reduce((n,g)=>n+g.count/3,0);

test('each field mesh pays for its detail at any instance count', () => {
  for(const [name,build] of Object.entries(HERO_BUILDERS))
    assert.ok(triangles(build('blue'))<=8000,name);
  const instances={...wave};
  for(const camp of MAP.camps) instances[camp.variant]=(instances[camp.variant]??0)+camp.count;
  let before=0, after=0;
  for(const [name,old] of Object.entries(baseline)) {
    const model=buildFieldUnit(name in wave?'minion':'monster',name,'blue');
    const count=triangles(model);
    assert.ok(count>0 && count<=old && count<=8000,name);
    assert.ok(instances[name]>0,name);
    before+=old*instances[name];
    after+=count*instances[name];
    console.log(name,old,count,instances[name],(count-old)*instances[name]);
  }
  console.log('full wave + all camps',before,after,after-before);
  assert.ok(after<=before);
});

test('raised details carry vertex gradients on the moving parts', () => {
  const details={melee:['head','armL'],ranged:['body','flame'],super:['armL','armR'],
    siege:['body','slide'],mossback:['body','head'],glimwing:['wingR','hindL'],
    frost_golem:['body','head'],ember_golem:['body','head'],abyss_drake:['body','head'],
    star_colossus:['armL','armR']};
  for(const [name,parts] of Object.entries(details)) {
    const {groups}=buildFieldUnit(name in wave?'minion':'monster',name,'blue');
    for(const key of parts) {
      const {buf,n}=groups[key];
      assert.ok(buf.subarray(0,n).every(Number.isFinite));
      let colored=0;
      for(let i=0;i<n;i+=3*S) {
        if([6,7,8].some(c=>Math.abs(buf[i+c]-buf[i+2*S+c])>.05)) colored++;
      }
      assert.ok(colored>=8,name+' '+key+' gradient triangles '+colored);
    }
  }
});

test('GAP-378 scalar speed overrides move, saturates and leaves strikes independent', () => {
  for(const variant of Object.keys(baseline)) {
    const pose=speed=>fieldUnitPose(variant,{walk:Math.PI/2,t:.1,move:1,speed,atk:.5});
    const key=variant==='glimwing'?'wingR':'legL' in pose(0)?'legL':'legFL';
    const a=pose(0), b=pose(1), c=pose(2);
    assert.ok(c[key]>b[key] && b[key]>a[key],variant);
    assert.ok(Math.abs(c[key]+a[key]-2*b[key])<1e-9,variant);
    assert.deepEqual(pose(-1),a);
    assert.deepEqual(pose(12),pose(6));
    assert.equal(a.reach,c.reach);
    assert.equal(a.slide,c.slide);
  }
});

test('WebGL distance drives per-entity strides, repeated passes and immediate stops', () => {
  const gl=Object.assign(Object.create(Renderer3D.prototype),{state:new Map()});
  function sample(id,x,t) {
    const st=gl._state({type:'minion',id,x,y:0,alive:true},.1);
    const input={walk:st.walk,move:st.move,t,blendState:st.blendState};
    const pose=fieldUnitPose('melee',input);
    assert.deepEqual(fieldUnitPose('melee',{...input}),pose);
    return pose.legL/(.67*Math.sin(st.walk));
  }
  for(const id of [1,2]) assert.equal(Math.abs(sample(id,0,0)),0);
  assert.ok(Math.abs(sample(1,.1,.1)-.25)<1e-9);
  assert.ok(Math.abs(sample(2,.3,.1)-.75)<1e-9);
  assert.equal(Math.abs(sample(1,.1,.2)),0);
  assert.equal(Math.abs(sample(2,10,.2)),0);
});

test('super standards receive the same normalized speed as the stride', () => {
  const standards=[], expected=[];
  for(let i=0;i<20;i++) {
    const t=i/60;
    fieldUnitPose('super',{standards,speed:2,move:1,t,walk:t});
    assert.deepEqual(standardPose(standards,1/60,t,1),standardPose(expected,1/60,t,.5));
  }
});

test('r112 both team inventories including articulated hero extras and neutral monsters fit 90k', () => {
  let total=0;
  for (const team of ['blue','red']) {
    for (const [id,build] of Object.entries(HERO_BUILDERS)) {
      const model=build(team), arm=model.groups.armL;
      let top=0;
      for(let i=0;i<arm.n;i+=S) {
        if(arm.buf[i+1]>model.spec.shoulderY+.045 && arm.buf[i+11]>.9) top++;
      }
      assert.ok(top>=18,id+' visible shoulder paint above joint');
      const faces=triangles(model)+Object.values(model.extras??{}).reduce((n,g)=>n+g.count/3,0);
      assert.ok(faces<=8000,id);
      total+=faces;
    }
    for(const id of Object.keys(wave)) total+=triangles(buildFieldUnit('minion',id,team));
  }
  for(const id of new Set(MAP.camps.map(c=>c.variant))) total+=triangles(buildFieldUnit('monster',id,'neutral'));
  console.log('both teams + one of each neutral monster',total,'delta',total-73688);
  assert.ok(total<=90000);
});

test('r112 distinct idle carries and head motion converge to the original stride and strike', () => {
  const sample=(id,move,atk=-1)=>fieldUnitPose(id,{t:1.2,walk:0,move,atk});
  const soldiers=['melee','ranged','super'];
  const beasts=['mossback','frost_golem','ember_golem','abyss_drake','glimwing'];
  for(const [ids,key] of [[soldiers,'armR'],[beasts,'head']]) {
    const values=move=>new Set(ids.map(id=>sample(id,move)[key].toFixed(3)));
    assert.equal(values(0).size,ids.length);
    assert.equal(values(1).size,1);
    for(const id of ids) assert.equal(sample(id,0,.5)[key],sample(id,1,.5)[key]);
  }
});
