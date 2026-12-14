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
function setup(quality, search = '') {
  const sizes = [], posts = [], draws = [], counter = {};
  const ctx = {
    resolveDisplayTier, settings:{quality}, query:new URLSearchParams(search),
    devicePixelRatio:3, screen:'battle', canvas:{}, overlayCanvas:{},
    battle:{dataset:{}, getBoundingClientRect:()=>({width:800,height:450})},
    webgl2Available:()=>true, setupStars(){}, $:()=>counter,
    Renderer3D:class {
      constructor(canvas, overlay, options) { this.options = {...options}; }
      resize(...args) { sizes.push(args); }
      setPostOptions(options) { posts.push({...options}); }
      draw(world, options) { draws.push({...options}); }
    },
    fps:60, frameCount:23, fpsTime:.9, lastFrame:0,
    document: { hidden: false }, stepDelayedShakes() {},
    world:{}, peek:{step(){}}, modalType:null, renderTime:.1, frozen:false,
    pointerSeen:false, aim:null, aimSlot:null, alpha:1,
  };
  runInNewContext([
    section('function displayTier()', 'async function startMatch('),
    section('function resize(){', "window.addEventListener('resize'"),
    section('function fpsClass(', "if(screen==='battle'&&world&&renderer){") + '}',
    'function drawFrame(){' + section('if(!modalType||renderTime>.1)', 'if(moveRipples.size)') + '}',
    'var renderer=makeRenderer(); resize();',
  ].join('\n'), ctx);
  return {ctx, sizes, posts, draws, counter};
}

test('quality changes update the main DPR and draw options independently of overlay DPR', () => {
  const {ctx, sizes, draws, posts} = setup('high');
  assert.deepEqual(ctx.renderer.options, {antialias:true, groundDetail:2, msaaSamples:4});
  for (const [quality,dpr,groundDetail,msaaSamples] of [
    ['low',1,0,0], ['medium',1.5,1,2], ['high',2,2,4],
  ]) {
    ctx.settings.quality = quality;
    ctx.resize();
    ctx.drawFrame();
    assert.deepEqual(sizes.at(-1), [800,450,dpr,2]);
    assert.deepEqual(posts.at(-1), {quality,fps:60});
    const draw = draws.at(-1);
    assert.deepEqual([draw.quality,draw.groundDetail,draw.msaaSamples], [quality,groundDetail,msaaSamples]);
  }
  ctx.devicePixelRatio = 1.25;
  ctx.resize();
  assert.deepEqual(sizes.at(-1), [800,450,1.25,1.25]);
});

test('aa=0 explicitly disables sampling across quality changes without lowering ground detail', () => {
  const {ctx, draws} = setup('high','?aa=0');
  assert.deepEqual(ctx.renderer.options, {antialias:false,groundDetail:2,msaaSamples:0});
  ctx.settings.quality = 'medium';
  ctx.resize();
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
  ctx.resize();
  ctx.fpsTime = .9;
  ctx.frameCount = 49;
  ctx.frame(200);
  assert.equal(counter.textContent, '50 FPS');
  assert.equal(posts.length, 2);
});
