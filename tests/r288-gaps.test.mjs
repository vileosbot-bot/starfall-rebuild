import test from 'node:test';
import assert from 'node:assert/strict';
import { VfxController, rewardFloatSpec } from '../dist/vfx.js';

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a-b) <= eps, `${a} != ${b}`);
async function camera(width=1280, height=720) {
  const { Renderer } = await import('../dist/render.js');
  return Object.assign(Object.create(Renderer.prototype), {
    width, height, scale: 30, originX: width/2, originY: height*.51,
    dpr: 1, camera: { x: 4, y: -3 }, bound: 57.5, hasCamera: true, manualTime: 0,
    delayedShakes: [], cameraShake: { enabled: true, trauma: 0, time: 0, offset: {x:0,y:0,roll:0} },
  });
}

test('GAP-123: Canvas shake derives its scale from the shared 32-44 degree lens and aspect', async () => {
  for (const [width,height] of [[1280,720],[800,1000],[720,1280]]) {
    const r = await camera(width,height);
    r.cameraDistance = 'near'; // Original 27.5 lens, including its portrait widening.
    const a = width/height, half = Math.max(27.5*Math.tan(16*Math.PI/180), 7.5/a);
    const unit = half * Math.min(1,a) / 10.4;
    r.shake(.5);
    const dt = 1/60, o = r._stepShake(dt);
    near(o.x, (Math.sin(dt*61.3)*.6 + Math.sin(dt*37.1+1.3)*.4)*.25*.55*unit);
    near(o.y, (Math.sin(dt*53.7+2.1)*.6 + Math.sin(dt*29.9+.4)*.4)*.25*.45*unit);
    near(o.roll, Math.sin(dt*44.3+4.2)*.25*.012);
    near(r.cameraShake.trauma, .5-dt*2.4);
  }
});

test('GAP-486: Canvas reset clears active/pending shake but does not reset phase', async () => {
  const r = await camera();
  r.shake(.6); r._stepShake(.1); r.scheduleShake(.3,.4);
  r.resetCamera({x:7,y:8});
  assert.equal(r.cameraShake.time,.1);
  assert.equal(r.cameraShake.trauma,0);
  assert.equal(r.delayedShakes.length,0);
  assert.deepEqual(r.getCameraShakeOffset(),{x:0,y:0,roll:0});
  r._stepShake(.1);
  assert.equal(r.cameraShake.time,.1);
  r.shake(.4); const next=r._stepShake(.02);
  near(r.cameraShake.time,.12);
  near(next.roll,Math.sin(.12*44.3+4.2)*.16*.012);
  r.clearShake();
  near(r.cameraShake.time,.12);
});

test('GAP-536: Canvas roll transforms projected points, inverse picks and the actual draw matrix', async () => {
  const r = await camera();
  r.cameraShake.offset={x:.17,y:-.11,roll:.012};
  for (const [x,y] of [[4,-3],[10,13],[-20,7],[30,-30]]) {
    const s=r.worldToScreen(x,y), w=r.screenToWorld(s.x,s.y);
    near(w.x,x); near(w.y,y);
    const p=r.worldToScreen(x,y,false), pivot=r.worldToScreen(4,-3,false);
    const dx=p.x-pivot.x,dy=p.y-pivot.y;
    near(s.x,pivot.x+Math.cos(.012)*dx+Math.sin(.012)*dy);
    near(s.y,pivot.y-Math.sin(.012)*dx+Math.cos(.012)*dy);
  }
  assert.notDeepEqual(r.worldToScreen(10,13),r.worldToScreen(10,13,false));
  for (const [i,c] of r.viewCorners().entries()) {
    const s=r.worldToScreen(c.x,c.y), expected=[[0,0],[r.width,0],[r.width,r.height],[0,r.height]][i];
    near(s.x,expected[0]); near(s.y,expected[1]);
  }
  // Capture the actual Canvas affine transform, including the terrain and entity paths.
  let m=[1,0,0,1,0,0], stack=[], terrainPoint, entityPoint, shadeMatrix;
  const mul=([a,b,c,d,e,f])=>{const [A,B,C,D,E,F]=m;m=[A*a+C*b,B*a+D*b,A*c+C*d,B*c+D*d,A*e+C*f+E,B*e+D*f+F];};
  const project=(x,y)=>({x:m[0]*x+m[2]*y+m[4],y:m[1]*x+m[3]*y+m[5]});
  const ctx=new Proxy({
    setTransform(...a){m=a;},save(){stack.push([...m]);},restore(){m=stack.pop();},
    translate(x,y){mul([1,0,0,1,x,y]);},scale(x,y){mul([x,0,0,y,0,0]);},
    rotate(t){mul([Math.cos(t),Math.sin(t),-Math.sin(t),Math.cos(t),0,0]);},
    drawImage(){terrainPoint=project(10,13);},
    createRadialGradient(){shadeMatrix=[...m];return {addColorStop(){}};},
  },{get(o,k){return k in o?o[k]:()=>{};}});
  const entity={id:3,type:'tower',team:'neutral',alive:true,x:10,y:13};
  Object.assign(r,{ctx,terrain:{},worldExtent:68,decorations:[],frame:0,previous:new Map(),
    vfx:{update(){},visualPos(e){return e;}},_stepShake(){return this.cameraShake.offset;},
    _drawRiverMotion(){},_drawVfxGround(){},_drawVfxAir(){},_drawFloatingTexts(){},
    _entity(){entityPoint=project(0,0);},_healthbar(){},
  });
  r.draw({time:0,entities:[entity],effects:[]},{dt:0,minimap:false});
  const expected=r.worldToScreen(10,13);
  for(const actual of [terrainPoint,entityPoint]) {near(actual.x,expected.x);near(actual.y,expected.y);}
  assert.deepEqual(shadeMatrix,[1,0,0,1,0,0]);
  assert.equal(stack.length,0);
});

test('GAP-314 partial: Canvas gold text draws its own coin and +N once, damage text stays plain', async () => {
  const r=await camera();
  const arcs=[], labels=[];
  const c=new Proxy({measureText(t){return {width:t.length*8};},ellipse(...a){arcs.push(a);},fillText(...a){labels.push(a);}},
    {get(o,k){return k in o?o[k]:()=>{};}});
  const effects=[{kind:'text',dtype:'gold',text:'+42',amount:42,life:.7,maxLife:.9,x:4,y:-3},
    {kind:'text',dtype:'physical',text:'17',amount:17,life:.5,maxLife:.75,x:5,y:4}];
  r._drawFloatingTexts(c,{effects});
  assert.equal(arcs.length,2,'one coin with its inner embossing; no coin on damage');
  assert.deepEqual(labels.map(a=>a[0]),['+42','17']);
  assert.ok(arcs[0][0]<labels[0][1]);
  assert.equal(rewardFloatSpec({type:'gold',isPlayer:true,amount:42,reason:'share'}).scale,.8);
});

test('GAP-379: dual anchor trail samples movement, uses distinct lifetimes and stops on expiry or invisibility', () => {
  const v=new VfxController();
  const u={id:7,type:'hero',team:'red',visibleTo:{blue:true},alive:true,x:0,y:1};
  const w={entities:[u],effects:[],events:[],time:0};
  v.reset(w);
  assert.equal(v.startAnchorTrail(u.id,.21,'#b8a688','#ff5a1e'),true);
  v._stepAnchorTrails(w,1/30,'high','blue');
  u.x=4; v._stepAnchorTrails(w,2/30,'high','blue');
  const dust=v.particles.filter(p=>p.tag==='anchor_trail_dust');
  const energy=v.particles.filter(p=>p.tag==='anchor_trail_energy');
  assert.equal(dust.length,3); assert.equal(energy.length,3);
  assert.deepEqual(dust.map(p=>p.life),[.45,.45,.45]);
  assert.deepEqual(energy.map(p=>p.life),[1.2,1.2,1.2]);
  for(const list of [dust,energy]) {near(list[0].x,0);near(list[1].x,2);near(list[2].x,4);}
  assert.ok(energy[0].y>dust[0].y);
  near(dust[1].age,1/30);
  v._stepAnchorTrails(w,.18,'high','blue');
  assert.equal(v.anchorTrails.size,0);
  assert.equal(v.particles.filter(p=>p.tag==='anchor_trail_dust').length,7);
  assert.equal(v.particles.filter(p=>p.tag==='anchor_trail_energy').length,8);
  const n=v.particles.length;
  v._stepAnchorTrails(w,1,'high','blue'); assert.equal(v.particles.length,n);
  v.startAnchorTrail(u.id,.20,'#b8a688','#ff5a1e');
  u.visibleTo.blue=false; v._stepAnchorTrails(w,.1,'high','blue');
  assert.equal(v.anchorTrails.size,0); assert.equal(v.particles.length,n);
  v.startAnchorTrail(u.id,.20,'#b8a688','#ff5a1e'); v.reset(w);
  assert.equal(v.anchorTrails.size,0); assert.equal(v.particles.length,0);
});

test('GAP-379: fighter S2 retains both original ribbons and registers the shared trail emitter', () => {
  const v=new VfxController();
  v._spawnFighterS2({id:5,unitId:7,x:0,y:0,toX:6,toY:0,dashSpeed:24},'high',n=>n);
  const trail=v.anchorTrails.get(7);
  assert.equal(trail.duration,.25);
  assert.equal(trail.energyColor,'#ff5a1e');
  assert.equal(v.ribbons.length,2);
  assert.deepEqual(v.ribbons.map(rb=>rb.kind),['dust','energy']);
  assert.ok(v.ribbons.every(rb=>rb.followId===7));
  assert.equal(v.particles.filter(p=>p.tag==='fighter_s2_start_dust').length,5);
});

test('GAP-565: procedural towers have four actual emissive faces, matching team colors and unchanged face counts', async () => {
  const {tower}=await import('../dist/models3d.js');
  const {MAT,VERTEX_STRIDE:S,hex}=await import('../dist/glkit.js');
  for(const team of ['blue','red']) for(const tier of [1,2,3]) {
    const {base}=tower(team,tier);
    assert.equal(base.count/3,tier===1?432:464);
    const expected=hex(team==='blue'?'#7fe7ff':'#ff9b73',.35), sides=new Map();
    for(let i=0;i<base.n;i+=S) {
      const b=base.buf;
      if(b[i+10]!==MAT.crystal || Math.abs(b[i+9]-.35)>1e-6 || b[i+12]!==0)continue;
      for(let k=0;k<4;k++)near(b[i+6+k],expected[k],1e-6);
      const x=b[i],z=b[i+2],key=`${Math.sign(x)},${Math.sign(z)}`;
      sides.set(key,(sides.get(key)||0)+1);
      assert.ok(b[i+1]>=1.93-1e-6&&b[i+1]<=3.29+1e-6);
      assert.ok(x*b[i+3]+z*b[i+5]>0,'window normal faces outwards');
    }
    assert.equal(sides.size,4);
    assert.deepEqual([...sides.values()],[12,12,12,12]);
  }
});
