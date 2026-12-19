import test from 'node:test';
import assert from 'node:assert/strict';
import { makeHostGame, makeGuestGame } from '../dist/coop-game-world.js';
import { MAP } from '../dist/sim.js';
import { Renderer } from '../dist/render.js';
import { Renderer3D, buildBaseDecorDetails } from '../dist/render3d.js';
import { mapToMini, drawMinimap } from '../dist/minimap.js';
import { objectiveTarget, feedObjectiveModel, killBanner } from '../dist/hud.js';
import { VfxController, aimGeometry, VFX_PALETTES } from '../dist/vfx.js';
import { Geo, M, VERTEX_STRIDE, hex } from '../dist/glkit.js';
import { TEAM } from '../dist/models3d.js';

function recorder() {
  const calls = [];
  const ctx = new Proxy({ calls, globalAlpha: 1 }, {
    get(t, k) {
      return t[k] ?? ((...args) => calls.push({ op:k, args, fill:t.fillStyle, stroke:t.strokeStyle }));
    }
  });
  return ctx;
}

function hudProbes(e, viewer) {
  const c = recorder(), names = [];
  const r2 = Object.assign(Object.create(Renderer.prototype), {
    scale: 38, paletteViewer:viewer.team, relativeNames:true, previous:new Map(),
    worldToScreen:()=>({x:200,y:240}), vfx:{ visualPos:u=>u }
  });
  r2._healthbar(c,e,e===viewer);
  const c3 = recorder();
  const r3 = Object.assign(Object.create(Renderer3D.prototype), {
    octx:c3,width:440,height:360,scale:44,models:new Map(),_rewardFloats:[],
    state:new Map([[e.id,{x:e.x,y:e.y,gy:0,fade:1}]]),
    project:()=>({x:200,y:170,w:1}),
    _nameSprite:(name,size,color)=>{names.push(color);return {canvas:{},w:40,h:20};},
  });
  r3._overlay({},[e],viewer,viewer.team);
  return {
    canvasHP:c.calls.filter(x=>x.op==='fillRect')[1].fill,
    name2D:c.calls.find(x=>x.op==='fillText'&&x.args[0]===e.name)?.fill,
    webglHP:c3.calls.filter(x=>x.op==='fillRect')[1].fill,
    name3D:names[0],
  };
}
function miniProbes(e, p, sign, camp) {
  const c = recorder();
  const prev = globalThis.document;
  globalThis.document = { createElement:()=>({getContext:()=>recorder()}) };
  try {
    drawMinimap({ width:172,getContext:()=>c },{player:p,entities:[e],camps:camp?[camp]:[]},{ viewSign:sign });
  } finally { if(prev===undefined)delete globalThis.document;else globalThis.document=prev; }
  return c.calls;
}
function direct3dModel(e,p) {
  const draws = [], models = [];
  const r=Object.assign(Object.create(Renderer3D.prototype),{
    time:0, rootMatrix:M.ident(), partMatrix:M.ident(), vfx:{visualPos:()=>null,spinAuras:new Map()},
    _hero:(id,team)=>{models.push([id,team]);return {worldScale:1,team,teamBaked:true};},
    _meleeMinionAsset:()=>null,_rangedMinionAsset:()=>null,
    _model:key=>{models.push(key);return {};}, _drawModel:()=>1
  });
  const n=r._unit(e,{x:e.x,y:e.y,gy:0,yaw:0},p,0,null);
  assert.equal(n,1);
  return models[0];
}

function baseVertices(viewerTeam) {
  const decal = new Geo();
  buildBaseDecorDetails({ viewerTeam, decal, addChunk:()=>new Geo() });
  let upperRight = new Set(), lowerLeft = new Set();
  for(let i=0;i<decal.n;i+=VERTEX_STRIDE) {
    const [x,,z] = decal.buf.subarray(i,i+3);
    const rgb = [...decal.buf.subarray(i+6,i+9)].map(x=>Math.round(x*255)).join(',');
    (x>0&&z<0?upperRight:lowerLeft).add(rgb);
  }
  return { upperRight:[...upperRight],lowerLeft:[...lowerLeft] };
}
const structures=['tower','core'];
const basis=(e)=>({ hp:40,maxHp:100,alive:true,mp:20,maxMp:100,protected:false });
for (const mode of ['pk','coop']) for (const seat of ['host','guest']) {
  test(`relative palette render probe ${mode}/${seat}`,()=>{
    const match=makeHostGame({mode,hostHero:'fighter',guestHero:'marksman'});
    const replay=makeGuestGame({mode,hostHero:'fighter',guestHero:'marksman'});
    assert.equal(replay.accept(match.snapshot('guest'),0),true);
    const active=seat==='host'?match.world:replay.world;
    const p=Object.assign({...active.player},basis());
    const team=mode==='pk'&&seat==='guest'?'red':'blue', sign=team==='red'?-1:1;
    const enemy=team==='blue'?'red':'blue';
    assert.equal(p.team,team);
    const rows=[];
    for(const [kind,actor,other] of [['hero','friend',team],['hero','opponent',enemy],['minion','friend',team],
      ['minion','opponent',enemy],...structures.flatMap(kind=>[[kind,'friend',team],[kind,'opponent',enemy]]),
      ['monster','neutral','neutral']]) {
      const e={...basis(),id:400+rows.length, x:10, y:-12, type:kind, team:other, name:actor, heroId:'fighter',variant:kind==='monster'?'abyss_drake':'melee'};
      const friend=other===team, pal=other==='neutral'?'neutral':friend?'blue':'red';
      const hp=hudProbes(e,p);
      assert.equal(hp.canvasHP,{blue:'#43bded',red:'#f17261',neutral:'#d1b36f'}[pal],`${kind} Canvas HP ${actor}`);
      assert.equal(hp.webglHP,{blue:'#3f9bff',red:'#f04a40',neutral:'#e2b53e'}[pal]);
      if(kind==='hero') {
        assert.equal(hp.name2D,friend?'#cfe6ff':'#ffd0cb');
        assert.equal(hp.name3D,friend?'#cfe6ff':'#ffd0cb');
      }
      const model = structures.includes(kind) ? null : direct3dModel(e,p);
      if(kind==='hero')assert.deepEqual(model,['fighter',pal]);
      if(kind==='minion')assert.equal(model,'minion:melee:'+pal);
      if(kind==='monster')assert.equal(model,'monster:abyss_drake:neutral');
      const mini=miniProbes(e,p,sign);
      const marker=kind==='minion'?(friend?'#7fc0ff':'#ff8a8a'):(friend?'#3f9bff':'#f0483e');
      if(kind!=='monster')assert.ok(mini.some(c=>(c.op==='fill'||c.op==='fillRect')&&c.fill===marker),kind+' marker '+actor);
      rows.push({kind,actor,team:other,hp,model,marker:kind==='monster'?null:marker});
    }
    const self=hudProbes(p,p);
    assert.deepEqual(self,{ canvasHP:'#b5dc6c', name2D:'#fff4bb', webglHP:'#4fdc5c',name3D:'#ffe9a6' });
    const ownMini=miniProbes(p,p,sign);
    assert.ok(ownMini.some(c=>c.op==='stroke'&&c.stroke==='rgba(120,255,140,.9)'));
    const front=[...active.entities].filter(e=>e.type==='hero'&&e.lane).map(e=>[e.id,e.team,e.lane]);
    // Label rotates, coordinates and authoritative lane IDs remain identical.
    const t=MAP.towers.find(e=>e.team===team&&e.lane==='top'&&e.tier===1);
    const goal=objectiveTarget({player:{...p,lane:'top'}, wave:0, entities:[{...t,type:'tower',alive:true}]});
    const laneTitle=team==='red'?'下路一塔':'上路一塔';
    assert.deepEqual(goal,{x:t.x,y:t.y,kind:'tower',label:laneTitle});
    assert.equal(feedObjectiveModel({team,type:'tower',lane:'top',tier:1},team).name,laneTitle);
    const victim={id:999,team:enemy,name:'对手',heroId:'mage'};
    const actorKill={type:'kill',team,killerId:p.id,victimId:victim.id};
    assert.equal(killBanner({player:p,getEntity:id=>id===p.id?p:id===victim.id?victim:null},actorKill)?.tone,'ally');
    const camps=MAP.camps.filter(c=>['abyss_drake','star_colossus'].includes(c.variant)).map(c=>{
      const coords=mapToMini(c.x,c.y,172,sign);
      const calls=miniProbes({...p,alive:false},p,sign,{...c,alive:true});
      const point=calls.find(x=>x.op==='moveTo');
      assert.equal(point.args[0],coords.x);
      return {name:c.variant,world:[c.x,c.y],mini:coords};
    });
    assert.ok(sign===1?camps[0].mini.y<camps[1].mini.y:camps[0].mini.y>camps[1].mini.y);
    const vertexColor=name=>hex(TEAM[name]).slice(0,3).map(x=>Math.round(x*255)).join(',');
    const decor=baseVertices(team);
    assert.ok((team==='red'?decor.upperRight:decor.lowerLeft).includes(vertexColor('blue')),'friendly fountain/base decal');
    assert.ok((team==='red'?decor.lowerLeft:decor.upperRight).includes(vertexColor('red')),'enemy fountain/base decal');
    const vfx = new VfxController();
    const shieldPeers=[{...p,id:995,shield:200},{...p,id:996,team:enemy,shield:200,visibleTo:{[team]:true}}];
    vfx._updateShieldAuras({entities:shieldPeers},team);
    const shield = shieldPeers.map(x=>vfx.shieldAuras.get(x.id).color);
    assert.deepEqual(shield,['#58b4ff','#ff6a42']);
    const aim=aimGeometry({x:2,y:1,castType:'direction'},p);
    assert.equal(aim.color,VFX_PALETTES.common.aimMain);
    const ownBase=mapToMini(MAP.fountains[team].x,MAP.fountains[team].y,172,sign);
    assert.ok(ownBase.x<86&&ownBase.y>86);
    if(process.env.COOP_COLOR_MATRIX)console.log(JSON.stringify({mode,seat,team,sign,self,rows,goal,laneTitle,camps,front,shield,aim:aim.color,ownBase}));
  });
}
