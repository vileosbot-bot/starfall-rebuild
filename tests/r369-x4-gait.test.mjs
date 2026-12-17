import test from 'node:test';
import assert from 'node:assert/strict';
import { M, VERTEX_STRIDE } from '../dist/glkit.js';
import { Renderer3D } from '../dist/render3d.js';
import { buildFieldUnit } from '../dist/models3d.js';

const GROUND = .02;
function sole(geo) {
  const vertices=[];
  for(let i=0;i<geo.n;i+=VERTEX_STRIDE)vertices.push([...geo.buf.slice(i,i+3)]);
  const min=Math.min(...vertices.map(x=>x[1]));
  const unique=[...new Map(vertices.filter(v=>Math.abs(v[1]-min)<1e-6).map(v=>[v.join(','),v])).values()];
  return [0,1,2].map(i=>unique.reduce((sum,v)=>sum+v[i],0)/unique.length);
}

function walkTrace(variant,hz,speed,cycles,side) {
  const model=buildFieldUnit('minion',variant,'blue');
  model.meshes=model.groups;
  model.drawCalls=Object.keys(model.meshes).length;
  const foot=(variant==='siege'?'legF':'leg')+side, pivot=sole(model.groups[foot]);
  const e={id:1,type:'minion',team:'blue',variant,alive:true,x:0,y:0,facing:Math.PI/2};
  let sent, low;
  const r=Object.assign(Object.create(Renderer3D.prototype),{
    time:0,state:new Map(),rootMatrix:M.ident(),bodyMatrix:M.ident(),partMatrix:M.ident(),
    _model:()=>model,
    _draw(g,m){
      if(g!==model.groups[foot])return;
      sent=M.project(m,...pivot);low=Infinity;
      for(let i=0;i<g.n;i+=VERTEX_STRIDE) low=Math.min(low,
        m[1]*g.buf[i]+m[5]*g.buf[i+1]+m[9]*g.buf[i+2]+m[13]);
    },
  });
  const points=[];
  const dt=1/hz;
  for(let i=0;i<Math.ceil(40*hz/speed);i++){
    const root=i*speed*dt;
    e.y=root;r.time=i*dt;
    const state=r._state(e,dt,0,root);
    state.gy=0; // isolate gait: the root traverses an exactly flat world plane
    r._unit(e,state,null,r.time,null,dt);
    assert.ok(sent?.slice(0,3).every(Number.isFinite));
    points.push({ raw:state.walk, root, p:sent.slice(0,3), low });
  }
  const stride=Math.PI/(cycles*1.75);
  const interpolate=(a,b,phase)=>{
    const f=(phase-a.raw)/(b.raw-a.raw);
    return {raw:phase,root:a.root+(b.root-a.root)*f,p:a.p.map((v,i)=>v+(b.p[i]-v)*f),low:a.low+(b.low-a.low)*f};
  };
  const segments=[];
  // Both versions use one complete backwards sweep. The corrected legs repeat
  // three times as often, and their outward/return half cycles are reversed.
  const center0=(+(cycles!==1)+ +(side==='R'))*Math.PI/cycles;
  for(let cycle=0;cycle<60&&segments.length<8;cycle++){
    const mid=center0+cycle*2*Math.PI/cycles, lo=mid-Math.PI/(2*cycles), hi=mid+Math.PI/(2*cycles);
    const l=points.findIndex(p=>p.raw>=lo), h=points.findIndex(p=>p.raw>=hi);
    if(l<=0||h<=l||points[l].root<1.25*stride)continue;
    const seg=[interpolate(points[l-1],points[l],lo),...points.slice(l,h),interpolate(points[h-1],points[h],hi)];
    let all=0, strict=0, kept=0, contact=0, contactTravel=0, maxCenter=0, minGround=Infinity, maxGround=-Infinity;
    for(let i=1;i<seg.length;i++){
      const a=seg[i-1],b=seg[i],d=Math.hypot(b.p[0]-a.p[0],b.p[2]-a.p[2]);
      all+=d;
      maxCenter=Math.max(maxCenter,a.p[1],b.p[1]);minGround=Math.min(minGround,a.low,b.low);maxGround=Math.max(maxGround,a.low,b.low);
      if(Math.max(Math.abs(a.low),Math.abs(b.low))<=GROUND){contact+=d;contactTravel+=b.root-a.root;}
      if(Math.max(a.p[1],b.p[1])<=GROUND){strict+=d;kept+=b.root-a.root;}
    }
    segments.push({all,strict,kept,contact,contactTravel,maxCenter,minGround,maxGround,travel:seg.at(-1).root-seg[0].root});
  }
  assert.equal(segments.length,8,variant);
  return {variant,hz,speed,cycles,side,segments,
    totals:Object.fromEntries(['all','strict','kept','contact','contactTravel','travel'].map(k=>[k,segments.reduce((acc,s)=>acc+s[k],0)]))};
}

for (const [variant,nominal] of [['siege',3.8],['super',4]]) {
  test('r369 '+variant+': rendered stationary-sole marker plants during sustained travel',t=>{
    const cycles=process.env.R369_OLD_CONTROL==='1'?1:3;
    for (const side of ['L','R']) for (const [hz,speed] of [[60,nominal],[120,nominal],[60,nominal*.5]]) {
      const v=walkTrace(variant,hz,speed,cycles,side), {all,strict,kept,contact,contactTravel,travel}=v.totals;
      t.diagnostic(JSON.stringify(v));
      assert.ok(contactTravel/travel>=.70, 'strict true-sole sample coverage '+contactTravel/travel);
      assert.ok(contact/contactTravel<=.15, 'strict true-sole slip '+contact/contactTravel);
      assert.ok(all/travel<=.15, 'unfiltered slip '+all/travel);
      assert.ok(strict/travel<=.15, 'strict slip '+strict/travel);
    }
  });
}
