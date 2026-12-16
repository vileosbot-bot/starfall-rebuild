import test from 'node:test';
import assert from 'node:assert/strict';
import { M, Q, TAU, VERTEX_STRIDE } from '../dist/glkit.js';
import { HERO_BUILDERS, enableBattleAnimations } from '../dist/models3d.js';
import { enableHeroShowcase, portraitSVG } from '../dist/portraits.js';
import { Renderer3D, HeroStage, evaluateHeroPose } from '../dist/render3d.js';
import '../dist/blender-assets-extra.js';

function close(a,b) {
  assert.ok(Math.abs(a-b)<1e-5, `${a} != ${b}`);
}

function battle() {
  const uploads=[], draws=[], noop=()=>{};
  const renderer=Object.assign(Object.create(Renderer3D.prototype), {
    models:new Map(), rootMatrix:M.ident(), bodyMatrix:M.ident(), partMatrix:M.ident(),
    gl:{
      createVertexArray:()=>({}), createBuffer:()=>({}), bindVertexArray:noop,
      bindBuffer:noop, enableVertexAttribArray:noop, vertexAttribPointer:noop,
      bufferData:(_,data)=>uploads.push(data),
    },
    _draw(mesh,matrix,...args) { draws.push({mesh,matrix:matrix.slice(),args}); },
  });
  enableBattleAnimations(renderer);
  const draw=renderer._drawModel;
  enableBattleAnimations(renderer);
  assert.equal(renderer._drawModel,draw);
  return {renderer,uploads,draws};
}

for (const team of ['blue','red']) {
  test('5 '+team+' ranged boots follow distance, share passes and stop despite residual move',()=>{
    const {renderer,uploads,draws}=battle();
    const unit={type:'minion',variant:'ranged',id:1,alive:true,team,lastHitTime:-99};
    const st={x:0,y:0,gy:0,yaw:Math.PI/2,move:1,atk:-1,fade:1,blendState:{},lastFlashStart:-99};
    function frame(walk,t) {
      st.walk=walk;
      draws.length=0;
      renderer._unit(unit,st,null,t,null);
      assert.equal(draws.length,3);
      assert.ok(draws.every(d=>d.args[4]===0));
      return draws.map(d=>d.matrix);
    }
    const idle=frame(0,0);
    const data=globalThis.BlenderAssetsExtra.load('rangedMinion'+(team==='red'?'Red':'Blue'));
    assert.equal(uploads.reduce((n,v)=>n+v.length,0),data.length);
    for (const leg of uploads.slice(1)) assert.equal(leg.length,44*3*VERTEX_STRIDE);
    const step=Math.PI/4, dt=step/(1.75*4);
    const fast=frame(step,dt);
    assert.deepEqual(frame(step,dt),fast);
    const angle=m=>Math.atan2(m[6],m[5]);
    close(angle(fast[1]),.58);
    close(angle(fast[2]),-.58);
    const slow=frame(3*step,5*dt);
    close(angle(slow[1]),-.29);
    close(angle(slow[2]),.29);
    const crossing=frame(4*step,6*dt);
    close(crossing[1][13],0);
    close(crossing[2][13],.085*idle[0][0]);
    assert.deepEqual(frame(4*step,7*dt),idle);
    st.atk=.5;
    for (const matrix of frame(4*step,8*dt)) close(angle(matrix),-.11);
    assert.equal(uploads.length,3);
  });
}

test('5 incompatible baked geometry falls back without repeated uploads',t=>{
  const {renderer,uploads}=battle();
  const registry=globalThis.BlenderAssetsExtra;
  t.after(()=>{globalThis.BlenderAssetsExtra=registry;});
  let calls=0;
  globalThis.BlenderAssetsExtra={load(){calls++;return new Float32Array(3*VERTEX_STRIDE);}};
  for(let i=0;i<2;i++) assert.equal(renderer._rangedMinionAsset('blue'),null);
  assert.equal(calls,1);
  assert.equal(uploads.length,0);
});

function stageFor(heroId,period) {
  const stage=Object.assign(Object.create(HeroStage.prototype),{heroId,clock:0,actionIndex:0,stageBlend:{blendT:1}});
  enableHeroShowcase(stage,period);
  return stage;
}

const fighter=HERO_BUILDERS.fighter('blue');
function checkCarry(pose) {
  assert.equal(pose.action,'idle');
  assert.equal(pose.twoHandGrip,1);
  assert.equal(pose.rootSpinY,0);
  const axis=M.chain(...['hips','torso','armR','foreR','weaponR'].map(j=>
    Q.toMat4(Q.fromEuler(...pose.joints[j]))));
  const degrees=Math.atan2(axis[4],axis[5])*360/TAU;
  assert.ok(degrees>66 && degrees<70, String(degrees));
}

test('12 fighter deceleration keeps diagonal idle without changing run, attack or skill',()=>{
  const {renderer}=battle();
  renderer._drawHero16=(model,root,st)=>evaluateHeroPose(model,st);
  const sample=st=>renderer._drawModel(fighter,M.ident(),st);
  for (const move of [0,.005,.006,.06,.12]) {
    for(let t=0;t<8;t+=.125) checkCarry(sample(Object.freeze({move,t,walk:1,atk:-1})));
  }
  for(const overrides of [{move:.121},{move:1},{atk:.4},{skill:'ult',skillProg:.5}]) {
    const st={t:2,walk:1,move:.1,atk:-1,...overrides};
    assert.deepEqual(sample(st),evaluateHeroPose(fighter,st));
  }
  assert.match(portraitSVG('fighter'),/data-part="fighter-axe-carry" transform="translate\(0 155\)"[^>]*>\s*<path[^>]+>\s*<path data-part="fighter-axe-blade"/);
});

test('12 fighter carries between automatic axe actions and honors explicit attack and spin',()=>{
  const stage=stageFor('fighter');
  const {preset}=stage.getShowcaseState();
  const actions=new Set();
  for(let i=0;i<preset.cycleDur*preset.actions.length*10;i++) {
    const t=i/10,state=stage.getShowcaseState(t),pose=evaluateHeroPose(fighter,state.poseSt);
    assert.equal(state.fromPlay,false);
    assert.equal(state.inAction,t%preset.cycleDur>preset.idleSpan+1e-9);
    if(!state.inAction)checkCarry(pose);
    else actions.add(pose.action==='attack'?'attack'+state.poseSt.atkVariant:pose.action);
  }
  assert.deepEqual([...actions],['attack0','attack1','s1']);
  for(const action of ['attack','cast_ult']) {
    const play=stage.play(action);
    play.elapsed=play.dur/2;
    const state=stage.getShowcaseState(2);
    assert.ok(state.fromPlay && state.inAction);
    assert.deepEqual(state.poseSt,HeroStage.prototype.getShowcaseState.call(stage,2).poseSt);
  }
});

test('13 continuous stage rotation follows clock across turns and hero changes',()=>{
  for(const period of [12,7]) {
    const stage=stageFor('fighter',period===12?undefined:period);
    const sample=stage.getShowcaseState;
    enableHeroShowcase(stage);
    assert.equal(stage.getShowcaseState,sample);
    for(const id of ['fighter','mage','tank','marksman','assassin']) {
      stage.setHero(id);
      for(let i=0;i<=32;i++) {
        stage.clock=i*period/8;
        const s=stage.getShowcaseState();
        close(s.yaw-s.preset.baseYaw,i*TAU/8);
        close(s.yawVel,TAU/period);
        assert.equal(stage.getShowcaseState().yaw,s.yaw);
        assert.deepEqual(s.poseSt,HeroStage.prototype.getShowcaseState.call(stage).poseSt);
      }
    }
  }
  for(const period of [0,-1,Infinity,NaN]) assert.throws(()=>stageFor('mage',period),RangeError);
});
