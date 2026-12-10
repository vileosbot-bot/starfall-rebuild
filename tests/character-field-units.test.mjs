import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { M, VERTEX_STRIDE, TAU } from '../dist/glkit.js';
import { buildFieldUnit, fieldPartMatrix, fieldUnitPose, fieldUnitScale } from '../dist/models3d.js';
import { Renderer } from '../dist/render.js';
import { Renderer3D } from '../dist/render3d.js';

const soldiers = ['melee', 'ranged', 'super', 'siege'];
// Landmark vertices belong to the named animated part. Check their actual paint
// and position so a shared generic body cannot pass simply by relabeling parts.
const landmarks = [
  ['melee', 'armL', 'e2b64e', 2, .37],
  ['ranged', 'head', '3f8cff', 1, 2.25],
  ['super', 'body', '3f8cff', 1, 2.20],
  ['siege', 'slide', 'aabbd4', 2, 1.24],
  ['mossback', 'body', '8da155', 1, .96],
  ['glimwing', 'hindL', '93eada', 1, 1.01],
  ['frost_golem', 'head', 'a9f1ff', 1, 2.69],
  ['ember_golem', 'body', 'ffb34e', 1, 1.85],
  ['abyss_drake', 'body', '456780', 2, -2.60],
  ['star_colossus', 'head', 'ffd76a', 1, 2.18],
];
function kind(variant) { return soldiers.includes(variant) ? 'minion' : 'monster'; }
function rgb(buf, i) {
  return [6,7,8].map(ch => Math.round(buf[i+ch]*255).toString(16).padStart(2,'0')).join('');
}

test('R27 equipment, beast silhouettes and faction paint on the articulated meshes', () => {
  for (const [variant, part, color, axis, limit] of landmarks) {
    const {groups} = buildFieldUnit(kind(variant), variant, 'blue');
    const g = groups[part];
    let found = false;
    for (let i=0; i<g.n; i+=VERTEX_STRIDE) {
      const position = g.buf[i+axis];
      if ((limit < 0 ? position < limit : position > limit) && rgb(g.buf,i) === color) found = true;
    }
    assert.ok(found, variant + ' ' + part + ' landmark');
    if (!soldiers.includes(variant)) continue;
    const red = buildFieldUnit('minion', variant, 'red');
    let painted = 0;
    for (const [name, blue] of Object.entries(groups)) {
      const other = red.groups[name];
      assert.equal(other.n, blue.n);
      for (let i=0; i<blue.n; i+=VERTEX_STRIDE) {
        const blueColor = rgb(blue.buf,i), redColor = rgb(other.buf,i);
        if (blueColor === '3f8cff') { assert.equal(redColor,'f0483e'); painted++; }
        else if (name !== 'cape') assert.equal(redColor,blueColor);
        assert.deepEqual(other.buf.subarray(i,i+3), blue.buf.subarray(i,i+3));
      }
    }
    assert.ok(painted > 20, variant + ' team accents');
  }
});

test('R27 ground contact throughout the stride, hovering moth and local recoil', () => {
  for (const [variant] of landmarks) {
    const {groups,pivots} = buildFieldUnit(kind(variant),variant,'blue');
    for (let frame=0; frame<=16; frame++) {
      const phase=frame/16, pose=fieldUnitPose(variant,{walk:phase*TAU, move:1, atk:phase, t:phase});
      let floor=Infinity;
      for (const [name,g] of Object.entries(groups)) {
        const m=fieldPartMatrix(name,pivots[name],pose,M.ident());
        for (let i=0; i<g.n; i+=VERTEX_STRIDE) {
          const y=m[1]*g.buf[i]+m[5]*g.buf[i+1]+m[9]*g.buf[i+2]+m[13]+(pose.lift || 0);
          floor=Math.min(floor,y);
        }
      }
      assert.ok(variant==='glimwing' ? floor>.45 && floor<.85 : Math.abs(floor)<.016, variant+' floor '+floor);
    }
  }
  const input = {walk:Math.PI/2, move:1, atk:.5, t:0};
  const pose = v => fieldUnitPose(v,input);
  assert.ok(pose('super').legL < pose('ranged').legL && pose('ranged').legL < pose('melee').legL);
  assert.ok(pose('ember_golem').reach > pose('mossback').reach);
  assert.ok(pose('frost_golem').legFL > pose('abyss_drake').legFL);
  assert.notEqual(pose('glimwing').hindL,pose('glimwing').wingL);
  assert.deepEqual(pose('siege'),{slide:-.30});
});

// Exercise both production entity dispatchers. Only replace the GL draw call
// and the browser ImageData destination. Project the submitted 3D mesh bounds
// into the Canvas camera at the same direction and quantized attack phase.
test('R27 Canvas sprites match GL part bounds, team and variant for all 14 models', t => {
  const soft=Object.assign(Object.create(Renderer.prototype),{fieldModels:new Map(),previous:new Map(),time:0});
  globalThis.document = { createElement:() => {
    const canvas={getContext:() => ({
      createImageData:(w,h) => ({data:new Uint8ClampedArray(w*h*4)}),
      putImageData:image => { canvas.pixels=image.data; },
    })};
    return canvas;
  }};
  t.after(() => { delete globalThis.document; });
  const images=new Set(), pitch=46*Math.PI/180;
  for (const [variant] of landmarks) for (const team of soldiers.includes(variant)?['blue','red']:['neutral']) {
    const e = {id:1,type:kind(variant),variant,team,name:'same name',x:0,y:0,alive:true};
    const speed = variant==='glimwing' ? 16 : variant==='abyss_drake' ? 3 : 8;
    const phase = .375;
    const time = phase*TAU/speed-e.id;
    soft.time = time;
    let sprite;
    const ctx = {beginPath(){},ellipse(){},fill(){},drawImage:(...args)=>{sprite=args;}};
    let xmin, xmax, ymin, ymax;
    const gl = Object.assign(Object.create(Renderer3D.prototype), {
      rootMatrix:M.ident(), bodyMatrix:M.ident(), partMatrix:M.ident(), time,
      _model(key,build) {
        const model = build();
        assert.equal(model.variant,variant);
        return {...model,meshes:model.groups};
      },
      _draw(g,m) {
        for (let i=0; i<g.n; i+=VERTEX_STRIDE) {
          const [x,y,z] = M.project(m,g.buf[i],g.buf[i+1],g.buf[i+2]);
          const sy = z*Math.sin(pitch)-y*Math.cos(pitch);
          xmin=Math.min(xmin,x); xmax=Math.max(xmax,x);
          ymin=Math.min(ymin,sy); ymax=Math.max(ymax,sy);
        }
      },
    });
    const poses = new Set();
    for (const [yaw,moving] of [[0,false],[Math.PI,false],[-Math.PI/4,true]]) {
      Object.assign(e,{facing:yaw,attackFlash:moving ? 0 : .15});
      soft.previous.set(e.id,{x:moving ? -.1 : 0,y:0});
      soft._entity(ctx,e,false,0);
      const [canvas,left,top,w,h] = sprite;
      assert.ok(canvas.pixels.some((v,i)=>i%4===3 && v===255),variant+' visible');
      const digest = createHash('sha256').update(canvas.pixels).digest('hex');
      assert.ok(!poses.has(digest),variant+' turn or stride must change pixels');
      poses.add(digest);
      if (yaw===0) {
        assert.ok(!images.has(digest),variant+' '+team+' duplicates a rendered model');
        images.add(digest);
        soft._entity(ctx,{...e,name:'changed'},false,0);
        assert.equal(sprite[0],canvas,'localized names reuse the same rendered frame');
      }
      xmin=ymin=Infinity; xmax=ymax=-Infinity;
      gl._unit(e,{yaw,x:0,y:0,gy:0,walk:phase*TAU,move:moving?1:0,atk:moving?-1:phase},null,time,null);
      const pixel = fieldUnitScale(e.type,variant)/24;
      for (const [error,side] of [[xmin-left,'left'],[left+w-xmax,'right'],[ymin-top,'top'],[top+h-ymax,'bottom']]) {
        assert.ok(error>=-.0001 && error<=2.01*pixel,variant+' '+side+' margin '+error);
      }
    }
  }
  assert.equal(images.size,14,'distinct visible pixels for every type and team');
});
