import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { M, VERTEX_STRIDE, TAU } from '../dist/glkit.js';
import {
  buildFieldUnit, fieldPartMatrix, standardPose, fieldUnitPose, fieldUnitScale,
  HERO_SPECS, computeHeroWorldScale,
} from '../dist/models3d.js';
import { World } from '../dist/sim.js';
import { Renderer } from '../dist/render.js';
import { Renderer3D } from '../dist/render3d.js';

const soldiers = ['melee', 'ranged', 'super', 'siege'];
// Landmark vertices belong to the named animated part. Check their actual paint
// and position so a shared generic body cannot pass simply by relabeling parts.
const landmarks = [
  ['melee', 'armL', 'e2b64e', 2, .37],
  ['ranged', 'flame', '3f8cff', 1, 2.25],
  ['super', 'flagL1', '3f8cff', 1, 2.20],
  ['siege', 'slide', 'aabbd4', 2, 1.24],
  ['mossback', 'body', '8da155', 1, .96],
  ['glimwing', 'hindL', '93eada', 1, 1.01],
  ['frost_golem', 'head', 'a9f1ff', 1, 2.69],
  ['ember_golem', 'body', 'ffb34e', 1, 1.85],
  ['abyss_drake', 'tail', '456780', 2, -2.60],
  ['star_colossus', 'head', 'ffd76a', 1, 2.18],
];
function kind(variant) { return soldiers.includes(variant) ? 'minion' : 'monster'; }
function rgb(buf, i) {
  return [6,7,8].map(ch => Math.round(buf[i+ch]*255).toString(16).padStart(2,'0')).join('');
}

test('Field equipment, beast silhouettes and faction paint on the articulated meshes', () => {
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
        else if (blueColor === 'e0edff') assert.equal(redColor,'ab202e');
        else if (blueColor === '205fe0') assert.equal(redColor,'dc2330');
        else if (blueColor === 'b2ffff') assert.equal(redColor,'ffbf53');
        else assert.equal(redColor,blueColor);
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
  const siege=pose('siege');
  assert.equal(siege.slide,-.30);
  assert.ok(siege.legFL>0 && siege.legFL===siege.legBR && siege.legFR===-siege.legFL);
  assert.equal(siege.legFR,siege.legBL);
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
    let ringColor;
    const ctx = {beginPath(){},ellipse(){},fill(){},stroke(){ringColor=this.strokeStyle;},drawImage:(...args)=>{sprite=args;}};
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
      if (soldiers.includes(variant)) {
        assert.equal(ringColor,team==='blue' ? '#3f8cff' : '#f0483e');
        let painted=0,opaque=0;
        for (let i=0;i<canvas.pixels.length;i+=4) {
          const [r,g,b,a]=canvas.pixels.subarray(i,i+4);
          if (!a) continue;
          opaque++;
          if (team==='red' ? r>1.5*g && r>1.4*b : b>1.45*r && b>1.12*g) painted++;
        }
        assert.ok(painted/opaque>.19,variant+' visible team paint '+painted+'/'+opaque);
      }
      if (yaw===0) {
        assert.ok(!images.has(digest),variant+' '+team+' duplicates a rendered model');
        images.add(digest);
        soft._entity(ctx,{...e,name:'changed'},false,0);
        assert.equal(sprite[0],canvas,'localized names reuse the same rendered frame');
      }
      xmin=ymin=Infinity; xmax=ymax=-Infinity;
      const standards=[];
      if (variant==='super') for (let i=0;i<24;i++)
        standardPose(standards,1/60,time+e.id+(i-23)/60,moving?1:0);
      gl._unit(e,{standards,yaw,x:0,y:0,gy:0,walk:phase*TAU,move:moving?1:0,atk:moving?-1:phase},null,time,null);
      const pixel = fieldUnitScale(e.type,variant)/24;
      for (const [error,side] of [[xmin-left,'left'],[left+w-xmax,'right'],[ymin-top,'top'],[top+h-ymax,'bottom']]) {
        assert.ok(error>=-.0001 && error<=2.01*pixel,variant+' '+side+' margin '+error);
      }
    }
  }
  assert.equal(images.size,14,'distinct visible pixels for every type and team');
});

function extent(geo, axis) {
  let lo=Infinity,hi=-Infinity;
  for (let i=axis;i<geo.n;i+=VERTEX_STRIDE) {
    lo=Math.min(lo,geo.buf[i]); hi=Math.max(hi,geo.buf[i]);
  }
  return [lo,hi];
}

test('At combat scale shields, flame, twin standards and four planted feet give distinct profiles', () => {
  const [shield,caster,heavy,ballista]=soldiers.map(v=>buildFieldUnit('minion',v,'blue'));
  const width=geo=>{const [a,b]=extent(geo,0);return b-a;};
  assert.ok(width(caster.groups.head)<.81*width(shield.groups.head));
  assert.ok(width(shield.groups.armL)>.6);
  assert.ok(extent(caster.groups.flame,1)[1]>2.52);
  assert.notEqual(fieldUnitPose('ranged',{t:0}).flame,fieldUnitPose('ranged',{t:.2}).flame);
  assert.ok(width(heavy.groups.armR)>.7);
  assert.ok(fieldUnitScale('minion','super')*width(heavy.groups.body) >
    1.8*fieldUnitScale('minion','melee')*width(shield.groups.body));
  assert.deepEqual(Object.keys(ballista.groups).sort(),['body','legBL','legBR','legFL','legFR','slide']);
  const feet=new Set();
  for (const name of ['legFL','legFR','legBL','legBR']) {
    const geo=ballista.groups[name];
    assert.equal(extent(geo,1)[0],0);
    feet.add([0,2].map(axis=>Math.sign(extent(geo,axis)[0])).join(','));
  }
  assert.equal(feet.size,4);
  const states=[];
  for (let frame=0;frame<50;frame++) standardPose(states,1/60,frame/60,1);
  for (const [index,side] of ['L','R'].entries()) {
    const state=states[index];
    assert.deepEqual(state.p[0],state.rest[0]);
    assert.ok(Math.hypot(...state.p[2].map((v,k)=>v-state.rest[2][k]))>.015);
    assert.ok(heavy.groups['flag'+side+'0'].count && heavy.groups['flag'+side+'1'].count);
  }
});

test('Second-pass monster shapes extend the distinguishing parts on the shared meshes', () => {
  const monsters=v=>buildFieldUnit('monster',v,'neutral').groups;
  const dragon=monsters('abyss_drake'), moth=monsters('glimwing'), deer=monsters('frost_golem');
  assert.ok(extent(dragon.tail,2)[0]<-3.32 && extent(dragon.head,1)[1]>2.74);
  assert.ok(extent(moth.hindL,2)[0]<-1.18 && extent(moth.hindR,2)[0]<-1.18);
  const antlers=extent(deer.head,0);
  assert.ok(antlers[0]<-.76 && antlers[1]>.76);
  const bear=monsters('ember_golem'), badger=monsters('mossback'), giant=monsters('star_colossus');
  assert.ok(extent(bear.body,0)[1]>.83);
  assert.ok(extent(badger.head,2)[1]>1.28);
  assert.ok(extent(giant.armR,0)[1]>.88 && extent(giant.armL,0)[0]<-.88);
});

test('R31 combat heights relative to Wang Zhaojun and proposed proportional contact radii', () => {
  const heroHeight = computeHeroWorldScale(HERO_SPECS.mage).worldHeight;
  const world = new World({ noBots: true, noSpawns: true, seed: 31 });
  // Expected world height, hero ratio, pre-review scale and proposed simulation radius.
  const cases = [
    ['melee', 1.733, .530, .62, .650],
    ['ranged', 1.556, .476, .62, .573],
    ['super', 2.765, .846, .96, 1.013],
    ['siege', 1.637, .501, .95, 1.044],
    ['mossback', 1.869, .571, 1, 1.603],
    ['glimwing', 1.907, .583, .95, .964],
    ['frost_golem', 4.612, 1.411, .92, 2.398],
    ['ember_golem', 3.445, 1.054, .92, 2.541],
    ['abyss_drake', 5.720, 1.749, 1.25, 3.250],
    ['star_colossus', 8.174, 2.500, 1.75, 4.917],
  ];
  for (const [variant, expectedHeight, ratio, oldScale, proposedRadius] of cases) {
    const type = kind(variant);
    const model = buildFieldUnit(type, variant, 'blue');
    const scale = fieldUnitScale(type, variant);
    const height = (variant === 'ranged' ? extent(model.groups.head, 1)[1] : model.height) * scale;
    assert.ok(Math.abs(height - expectedHeight) < .001, variant + ' world height');
    assert.ok(Math.abs(height / heroHeight - ratio) < .002, variant + ' hero ratio');
    if (variant === 'super') assert.ok(height < .85 * heroHeight);
    if (variant === 'ranged') assert.ok(extent(model.groups.flame, 1)[1] * scale < 2.06);
    if (type === 'minion') world._spawnMinion({ team: 'blue', lane: 'mid', variant, x: 0, y: 0 });
    else world._spawnCamp(world._camps.find(camp => camp.variant === variant));
    // Until separately approved, live radii are the input to the proposal.
    const entity = world.entities.at(-1);
    assert.equal(entity.variant, variant);
    assert.ok(Math.abs(entity.radius * scale / oldScale - proposedRadius) < .0006,
      variant + ' proportional radius proposal');
  }
});

test('r168 low-cost articulated detail remains attached to the shared field rig', () => {
  const cases = [
    ['melee','cape'], ['ranged','cape'], ['siege','slide'],
    ['abyss_drake','tail'], ['abyss_drake','wingL'], ['star_colossus','cape'],
  ];
  for (const [variant,part] of cases) {
    const model=buildFieldUnit(kind(variant),variant,'blue');
    const geo=model.groups[part], pivot=model.pivots[part];
    assert.ok(geo.count>0 && pivot.every(Number.isFinite),variant+' '+part);
    const a=fieldUnitPose(variant,{t:0,walk:0,move:0,atk:-1});
    const b=fieldUnitPose(variant,{t:.3,walk:Math.PI/2,move:1,atk:.5});
    const ma=fieldPartMatrix(part,pivot,a,M.ident());
    const mb=fieldPartMatrix(part,pivot,b,M.ident());
    assert.notDeepEqual(ma,mb,variant+' '+part+' moves');
    assert.ok(ma.every(Number.isFinite) && mb.every(Number.isFinite));
    let gradient=0;
    for(let i=0;i<geo.n;i+=3*VERTEX_STRIDE)
      if ([6,7,8].some(c=>Math.abs(geo.buf[i+c]-geo.buf[i+VERTEX_STRIDE+c])>.05 ||
        Math.abs(geo.buf[i+c]-geo.buf[i+2*VERTEX_STRIDE+c])>.05)) gradient++;
    assert.ok(gradient>=4,variant+' '+part+' vertex gradients');
  }
});
