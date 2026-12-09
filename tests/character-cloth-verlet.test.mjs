import test from 'node:test';
import assert from 'node:assert/strict';
import { M } from '../dist/glkit.js';
import { CAPES, clothRig, clothSpheres, solveCloth, plumeRig, tasselRig } from '../dist/cloth3d.js';
import { HERO_BUILDERS } from '../dist/models3d.js';
import { Renderer3D } from '../dist/render3d.js';

const delta = (a,b) => a.slice(0,3).map((v,k) => v-b[k]);
const length = v => Math.hypot(...v);
const distance = (a,b) => length(delta(a,b));
const dt = 1/60;

function verify(state, rig, spheres, label) {
  const {p, rest, matrices} = state;
  for (let i=1;i<p.length;i++) {
    const segment = delta(p[i],p[i-1]), bind = delta(rest[i],rest[i-1]);
    assert.ok(Math.abs(length(segment)-length(bind)) < 1e-6, label+' segment length');
    const cosine = segment.reduce((sum,v,k) => sum+v*bind[k],0)/(length(segment)*length(bind));
    assert.ok(cosine >= rig.cone-1e-6, label+' cone');
    if (i>1) {
      const parent = matrices[i-2];
      const prevAxis = delta(M.project(parent,...rig.points[i]), M.project(parent,...rig.points[i-1]));
      const localCos = segment.reduce((sum,v,k) => sum+v*prevAxis[k],0)/(length(segment)*length(prevAxis));
      assert.ok(localCos >= rig.cone-1e-5, label+' joint cone '+localCos+' < '+rig.cone);
    }
    for (const s of spheres) {
      const clearance = distance(p[i],s)-s[3];
      assert.ok(clearance >= -1e-5, label+' collision '+clearance);
    }
    const m = matrices[i-1];
    assert.ok(distance(M.project(m,...rig.points[i]),p[i]) < 1e-5, label+' rendered tip');
    assert.ok(distance(M.project(m,...rig.points[i-1]),p[i-1]) < 1e-5, label+' rendered root');
  }
}

test('contact pushes the free node clear while preserving length and cone', () => {
  const rig = clothRig([[0,0,0],[0,-1,0]],5,.9,8,70,0);
  const sphere = [0,-1,.05,.25], state = {};
  solveCloth(state,rig,M.ident(),dt,0,0,0,0,[sphere]);
  verify(state,rig,[sphere],'forced contact');
  assert.ok(state.p[1][2] <= -.19);
});

// Capture the actual draw's FK matrices, primary cape joints and accessory
// skinning palette, including skill spins/flip and both passes' shared inputs.
for (const [id,build] of Object.entries(HERO_BUILDERS)) test(id+' posed cloth through idle/run/turn/all skills', () => {
  const model = build(), r = Object.create(Renderer3D.prototype);
  model.meshes = model.groups;
  model.extraMeshes = model.extras;
  r._jointMats = Object.fromEntries(model.joints.map(j=>[j,M.ident()]));
  for (const k of ['_rotBuf','_localBuf','_offBuf','_heroRootBuf']) r[k] = M.ident();
  r._draw = () => {};
  const rigs = [CAPES[id], ...model.cloth.rigs];
  if (id === 'fighter') rigs.push(plumeRig,tasselRig);
  assert.equal(rigs.length, {tank:5,fighter:6,mage:4,assassin:5,marksman:4}[id]);
  const cloth = {}, scale = model.worldScale;
  const blendState = {blendT:1,blendDur:.12};
  const lastTip = [];
  let x=0, yaw=0;
  for (const [stage,action] of ['idle','run','turn','s1','s2','ult'].entries()) {
    const frames = action === 'ult' ? 180 : 60;
    for (let i=0;i<frames;i++) {
      const move = action==='run' || action==='turn' ? 1 : 0;
      x += move*dt*6;
      if (action==='turn') yaw += Math.PI*dt;
      const t = stage + i*dt;
      const root = M.chain(M.translate(x,0,0),M.rotY(yaw),M.scale(scale));
      blendState.blendT = Math.min(1,blendState.blendT + dt/blendState.blendDur);
      r._drawHero16(model,root,{cloth,blendState,clothDt:dt,t,move,atk:-1,walk:t*8,stride:t*8,
        skill:stage>=3?action:null,skillProg:i/(frames-1),spinAge:i*dt});
      for (const [j,rig] of rigs.entries()) {
        const tag = [id,action,i,j].join('/');
        const tip = delta(cloth[j].p.at(-1),cloth[j].p[0]);
        if (action === 'idle' && lastTip[j]) assert.ok(distance(tip,lastTip[j]) < .035*scale,tag+' idle tip jumped');
        lastTip[j] = tip;
        verify(cloth[j],rig,clothSpheres(rig,r._jointMats,scale),tag);
        if (j===0) for(let k=0;k<3;k++) assert.deepEqual(r._jointMats['cape'+k],cloth[j].matrices[k]);
      }
    }
  }
  // Fix the last pose and turn off the wind to isolate numerical settling.
  for (const [i,rig] of rigs.entries()) {
    const state = {}, frame = M.ident();
    for (let k=0;k<360;k++) solveCloth(state,rig,frame,dt,k*dt,.3,k<18?1:0,0,[]);
    assert.ok(distance(state.prev.at(-1),state.p.at(-1)) < 1e-6, id+' settled chain '+i);
  }
});

test('dual-frequency wind drives lateral motion and long gaps reseed the chain', () => {
  const rig = CAPES.assassin, windy = {}, still = {}, frame = M.ident();
  for (let i=0;i<180;i++) for (const [state,amplitude] of [[windy,1],[still,0]]) {
    solveCloth(state,rig,frame,dt,dt*i,.3,0,amplitude,[]);
  }
  assert.ok(windy.p.at(-1)[0]-still.p.at(-1)[0] > .01);
  frame[12] = 30;
  solveCloth(windy,rig,frame,.25,4,0,0,1,[]);
  verify(windy,rig,[],'teleport');
  assert.ok(Math.abs(windy.p.at(-1)[0]-30)<.2);
});
