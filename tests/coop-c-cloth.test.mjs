import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { M } from '../dist/glkit.js';
import * as cloth from '../dist/cloth3d.js';
import { World } from '../dist/sim.js';
import { HERO_BUILDERS } from '../dist/models3d.js';

// Observe actual angular integrations; retain all production pose/model/cloth code.
const probe = Symbol.for('coop-c:angular-steps');
const hook = registerHooks({ load(url, context, next) {
  const result = next(url, context);
  if (!url.endsWith('/dist/render3d.js')) return result;
  const src = Buffer.from(result.source).toString();
  const re = /(function stepSimpleCape\([^)]*\)\s*\{)/;
  assert.ok(re.test(src));
  return { ...result, source: src.replace(re, "$1\n  globalThis[Symbol.for('coop-c:angular-steps')]++;") };
} });
const { Renderer3D } = await import('../dist/render3d.js');
hook.deregister();

test('cloth-history scratch copies independent Verlet chains, reuses private storage and solves identically', () => {
  const DT=1/60, rig=cloth.CAPES.fighter, live={0:{}}, step=(state,i) =>
    cloth.solveCloth(state,rig,M.trs(i*.03,2,1,i*.01,1),DT,i*DT,2,.8,1,[],0);
  for(let i=0;i<40;i++) step(live[0],i);
  const scratch=cloth.copyClothHistory(live), oracle=structuredClone(live);
  assert.notEqual(scratch[0],live[0]);
  assert.equal(scratch[0].matrices,undefined);
  for (const key of ['p','prev','rest']) {
    assert.deepEqual(scratch[0][key],live[0][key]);
    assert.notEqual(scratch[0][key],live[0][key]);
    for(let i=0;i<live[0][key].length;i++) assert.notEqual(scratch[0][key][i],live[0][key][i]);
  }
  const before=structuredClone(live);
  assert.deepEqual(step(scratch[0],40),step(oracle[0],40));
  assert.deepEqual(live,before);
  const storage=scratch[0].p[1], matrices=scratch[0].matrices;
  assert.equal(cloth.copyClothHistory(live,scratch),scratch);
  assert.equal(scratch[0].p[1],storage);
  assert.equal(scratch[0].matrices,matrices);
  assert.deepEqual(step(scratch[0],40),step(live[0],40));
  assert.notEqual(scratch[0].matrices[0],live[0].matrices[0]);
});

function rig() {
  const w=new World({heroId:'fighter',noSpawns:true,noBots:true,seed:1122}), p=w.player;
  const m=HERO_BUILDERS.fighter(p.team); m.meshes=m.groups; m.extraMeshes=m.extras;
  const r=Object.assign(Object.create(Renderer3D.prototype),{
    state:new Map(),time:0,_renderPos:e=>e, vfx:{visualPos:()=>null,spinAuras:new Map()},
    _jointMats:Object.fromEntries(m.joints.map(j=>[j,M.ident()])),_hero:()=>m,_meshMaterial(){},_draw(){},
    gl:{uniform1i(){},uniformMatrix4fv(){}},shadowP:{u:{}},meshP:{u:{}}
  });
  for(const k of ['rootMatrix','partMatrix','_rotBuf','_localBuf','_offBuf','_heroRootBuf'])r[k]=M.ident();
  const dt=1/60;
  return { r,p, begin(i) {
    const T=1+i*dt; w.time=r.time=T; p.x+=.03; p.facing=i*.019;
    r._updateUnitAnimation(w,[p],new Set([p.id]),dt,1,T,'low');
    return [T,r.state.get(p.id)];
  }, draw(state,T,pass) {
    const shadow=pass==='shadow'; r._shadowPass=shadow;
    r._unit(p,state,p,T,null,pass==='opaque'?dt:0,'low',pass==='xray'?{alpha:.2,rgb:[1,1,1],dt}:null,shadow);
    return Array.from(r._jointMats.cape2);
  }};
}

test('low quality forced shadow, X-ray, opaque retain bind shadow, publish once and match an opaque-only actor', t => {
  const three=rig(), ref=rig(), rows=[];
  for(let i=0;i<12;i++) {
    const [T,s]=three.begin(i), [,ordinary]=ref.begin(i);
    ordinary.heroFrame=null; // Baseline opaque-only code; actual production single pass.
    globalThis[probe]=0;
    const opaqueReference=ref.draw(ordinary,T,'opaque');
    assert.equal(globalThis[probe],1);
    const before=structuredClone(s.simpleCape);
    globalThis[probe]=0;
    const shadow=three.draw(s,T,'shadow'), afterShadow=globalThis[probe];
    assert.deepEqual(s.simpleCape,before);
    const xray=three.draw(s,T,'xray'), afterXray=globalThis[probe];
    assert.deepEqual(s.simpleCape,before,'prepass must not publish to the live actor');
    const opaque=three.draw(s,T,'opaque'), afterOpaque=globalThis[probe];
    rows.push([afterShadow,afterXray-afterShadow,afterOpaque-afterXray]);
    assert.deepEqual([afterShadow,afterXray,afterOpaque],[0,1,1]);
    assert.notDeepEqual(shadow,opaque,'forced low-quality shadow retains its bind pose');
    assert.deepEqual(xray,opaque);
    assert.deepEqual(opaque,opaqueReference);
    assert.deepEqual(s.simpleCape,ordinary.simpleCape);
    assert.notEqual(s.simpleCape,ordinary.simpleCape);
  }
  t.diagnostic(JSON.stringify({frames:rows.length,angularStepsByPass:rows}));
});
