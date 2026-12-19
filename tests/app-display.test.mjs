import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { resolveDisplayTier } from '../dist/display.js';

const app = readFileSync(new URL('../dist/app.js', import.meta.url), 'utf8');
function section(start, end) {
  const a = app.indexOf(start), b = app.indexOf(end, a);
  assert.ok(a >= 0 && b > a, start);
  return app.slice(a, b);
}

// Execute the actual app handlers with a recording renderer and no browser loop.
const draw = section('if(drawBattle){', 'if(moveRipples.size)');
const frameFps = section('function frame(now){', "if(screen==='battle'&&world&&renderer){") + '}';

function setup(quality, search = '') {
  const sizes = [], posts = [], draws = [], counter = {};
  const window = {devicePixelRatio:3};
  const ctx = {
    resolveDisplayTier, settings:{quality}, query:new URLSearchParams(search), window,
    screen:'battle', canvas:{}, overlayCanvas:{},
    battle:{dataset:{}, getBoundingClientRect:()=>({width:800,height:450})},
    webgl2Available:()=>true, $:()=>counter,
    Renderer3D:class {
      constructor(canvas, overlay, {displayTier, antialias}) {
        this.options = {antialias, groundDetail:displayTier.groundDetail, msaaSamples:displayTier.msaaSamples};
        this.width = 800; this.height = 450; this.is3D = true;
      }
      resize(...args) { sizes.push(args); }
      setPostOptions(options) { posts.push({...options}); }
      draw(world, options) { draws.push({...options}); }
    },
    Renderer:class {},
    fps:60, frameCount:23, fpsTime:.9, lastFrame:0,
    document: {hidden:false}, requestAnimationFrame(){}, stepDelayedShakes() {},
    world:{player:{alive:true}}, peek:{step(){}}, modalType:null, renderTime:.1, frozen:false,
    pointerSeen:false, pointer:{}, lastPointerType:'mouse', aimDragging:false, pointerY:0, pointerHeight:0,
    aim:null, aimSlot:null, alpha:1,
  };
  runInNewContext([
    'var renderer; let displayOptions; let displayPerformance=null;',
    'let battleLayoutDirty=false,battleScaleDirty=false,battleDisplayDirty=false;',
    'const battleMsaaOverride=query.get(\"aa\")===\"0\"?0:undefined;',
    section('function makeRenderer(){', 'async function startMatch('),
    section('function resolveBattleTier(', 'function queueBattleLayout('),
    section('function fpsClass(', 'function interruptBattleSampling('),
    frameFps,
    'function drawFrame(){const drawBattle=true;' + draw + '}',
    'renderer=makeRenderer(); resizeBattle();',
  ].join('\n'), ctx);
  return {ctx, sizes, posts, draws, counter};
}

test('quality changes update the main DPR and draw options independently of overlay DPR', () => {
  const {ctx, sizes, draws, posts} = setup('high');
  assert.deepEqual(ctx.renderer.options, {antialias:true, groundDetail:2, msaaSamples:4});
  for (const [quality,dpr,dprCap,groundDetail,msaaSamples] of [
    ['low',1,1,0,0], ['medium',1.5,1.5,1,2], ['high',2,2,2,4],
  ]) {
    ctx.settings.quality = quality;
    ctx.resizeBattle();
    ctx.drawFrame();
    const resizeArgs = sizes.at(-1);
    assert.deepEqual(resizeArgs.slice(0,4), [800,450,dpr,2]);
    assert.deepEqual(resizeArgs[4], {dprCap,dpr,msaaSamples,groundDetail});
    assert.deepEqual(posts.at(-1), {quality,fps:60});
    const draw = draws.at(-1);
    assert.deepEqual([draw.quality,draw.groundDetail,draw.msaaSamples], [quality,groundDetail,msaaSamples]);
  }
  ctx.window.devicePixelRatio = 1.25;
  ctx.resizeBattle();
  const resizeArgs = sizes.at(-1);
  assert.deepEqual(resizeArgs.slice(0,4), [800,450,1.25,1.25]);
  assert.deepEqual(resizeArgs[4], {dprCap:2,dpr:1.25,msaaSamples:4,groundDetail:2});
});

test('aa=0 explicitly disables sampling across quality changes without lowering ground detail', () => {
  const {ctx, draws} = setup('high','?aa=0');
  assert.deepEqual(ctx.renderer.options, {antialias:false,groundDetail:2,msaaSamples:0});
  ctx.settings.quality = 'medium';
  ctx.resizeBattle();
  ctx.drawFrame();
  assert.equal(draws[0].msaaSamples, 0);
  assert.equal(draws[0].groundDetail, 1);
  assert.equal(setup('low').ctx.renderer.options.antialias, false);
});

test('FPS sampling forwards the existing value without changing quality or requiring post support', () => {
  const {ctx, posts, counter, draws} = setup('medium');
  Object.freeze(ctx.settings);
  ctx.frame(100);
  assert.deepEqual(posts, [{quality:'medium',fps:60}, {quality:'medium',fps:24}]);
  assert.equal(counter.className, 'fps is-low');
  ctx.drawFrame();
  assert.equal(draws[0].fps, 24);
  ctx.renderer.setPostOptions = undefined;
  ctx.resizeBattle();
  ctx.fpsTime = .9;
  ctx.frameCount = 49;
  ctx.frame(200);
  assert.equal(counter.textContent, '50 FPS');
  assert.equal(posts.length, 2);
});

test('host effects preserve manual DPR cap and ignore generic FPS scaling',()=>{
  const {ctx,sizes}=setup('high');
  ctx.hostPacing={quality:()=> 'low',scale:1};
  for(const scale of [1,.95,.9,.85]){
    ctx.hostPacing.scale=scale;
    const tier=ctx.resolveBattleTier(.6);
    assert.equal(tier.dpr,2*scale);
    assert.equal(tier.msaaSamples,0);
    ctx.resizeBattle();
    assert.deepEqual(sizes.at(-1).slice(2,4),[2*scale,2]);
  }
  ctx.settings.quality='medium';
  assert.equal(ctx.resolveBattleTier(.6).dpr,1.5*.85);
});
