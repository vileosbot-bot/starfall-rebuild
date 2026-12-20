import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {Renderer3D} from '../dist/render3d.js';

const app = fs.readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
const render = fs.readFileSync(new URL('../dist/render3d.js',import.meta.url),'utf8');
const defer=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};
const testCanvas={clientWidth:844,clientHeight:390};
const fakeRenderer=events=>({
  displayTier:{dpr:1.5},gl:{isContextLost:()=>false},
  *_initStages(){try{events.push('programs');yield;events.push('masks');yield;events.push('geometry');yield;}finally{events.push('iterator-closed');}},
  resize:(...args)=>events.push(['resize',...args]),
  prewarm:()=>events.push('hidden-prewarm'),
  _bindContextLifecycle:()=>events.push('publish-ready'),
});
const staged=Renderer3D.prototype._finishInLoadingStages;
test('cold renderer waits for actual jobs in order, is not made usable before the old warm pass',async()=>{
  const events=[],boundaries=[];
  const next=()=>{events.push('yield');const d=defer();boundaries.push(d);return d.promise;};
  const r=fakeRenderer(events);
  let returned=false;
  const result=staged.call(r,testCanvas,()=>true,next).then(ok=>{returned=true;return ok;});
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(events,['yield']);
  for(let i=0;i<4;i++){
    assert.equal(returned,false);
    assert.ok(!events.includes('publish-ready'));
    boundaries[i].resolve();
    await new Promise(resolve=>setImmediate(resolve));
  }
  assert.deepEqual(events,['yield','programs','yield','masks','yield','geometry','yield','iterator-closed',['resize',844,390,1.5],'yield']);
  assert.equal(returned,false);
  boundaries[4].resolve();
  assert.equal(await result,true);
  assert.deepEqual(events.slice(-2),['hidden-prewarm','publish-ready']);
});
test('cancellation stops pending GL stages, and loss aborts before publication',async()=>{
  const events=[],barrier=defer();let current=true,turns=0;
  const r=fakeRenderer(events);
  const result=staged.call(r,testCanvas,()=>current,()=>{
    if(++turns===2)return barrier.promise;
    return Promise.resolve();
  });
  await new Promise(resolve=>setImmediate(resolve));
  current=false;barrier.resolve();
  assert.equal(await result,false);
  assert.deepEqual(events,['programs','iterator-closed']);
  let lost=false;const lostR=fakeRenderer(events);
  lostR.gl.isContextLost=()=>lost;
  await assert.rejects(staged.call(lostR,testCanvas,()=>true,()=>{lost=true;return Promise.resolve();}),/context lost/);
  assert.ok(!events.includes('publish-ready'));
});
test('both default and restored startup finish ordered init/resize/warm; mask bytes and scales are not gate-driven',()=>{
  const find=(from,to)=>render.slice(render.indexOf(from),render.indexOf(to,render.indexOf(from)));
  const base=find('  constructor(canvas, overlay,','  async _finishInLoadingStages(');
  assert.ok(base.indexOf('this._init();')<base.indexOf('this.resize(')&&base.indexOf('this.resize(')<base.indexOf('this.prewarm();'));
  const restore=find("canvas.addEventListener('webglcontextrestored'","  static async createDuringLoad(");
  assert.match(restore,/this\._init\(\);[\s\S]*?this\._syncMsaaTarget\(\);[\s\S]*?this\.prewarm\(\);/);
  const masks=find('function* maskCanvases','export function battleGroundGeometry');
  assert.match(masks,/const S = 1024/);
  assert.match(masks,/\[512, 256\]/);
  assert.match(masks,/imageSmoothingEnabled = true; g\.drawImage\(src, 0, 0, n, n\)/);
  assert.match(masks,/const ma = soften\(ca\);\s*yield;\s*return \[ma, soften\(cb\)\];/);
  assert.doesNotMatch(app,/__liveGateObservation|loading-percent.*(?:textContent|style|value)\s*=/);
});
const start=app.slice(app.indexOf('async function startMatch('),app.indexOf("$('#enter-match').addEventListener"));
const loading=app.slice(app.indexOf('function releaseColdBatch('),app.indexOf('let battlePrograms=null;'));
const prepare=app.slice(app.indexOf('let battlePrograms=null;'),app.indexOf('async function startMatch('));
function evaluate(coopBridge,forcedRenderer=null,opts={}){
  const runtime={coopBridge,forcedRenderer,opts,log:[],batchLog:[],renderControl:defer(),paintControl:defer(),waitControl:defer(),console:{warn:(...a)=>runtime.log.push(['warn',...a]),error:(...a)=>runtime.log.push(['error',...a])}};
  runtime.queueMicrotask=queueMicrotask;
  vm.createContext(runtime);
  new vm.Script(`
    let screen='selection',screenRevision=0,soloColdLoading=false,renderer=null,world=null,selectedHero='tank',
        difficulty='normal',coopStarting=false,renderTime=0,peek=null,lastEventId,lastSoundEffect,
        resultShown,accumulator,hudTime,lastAutoBuy,aimSlot,flashAim,autoAttackHeld,pointerSeen,lastFrame,healthTrail,healthTrailAt,buffSig,deathRingTotal,
        recommendationWindow,lastBoard,tipsTimer,tutorialStart=0,tutorialStep=0,bannerTimer,announceTimer;
    let canvas={focus(){}}, overlayCanvas={}, battle={dataset:{}}; const displayPerformance=null;
    const query={get:()=>forcedRenderer}, settings={cameraDistance:'medium',tutorial:false}, pressed={clear(){}};
    const nodeMap=new Map();
    function $(name){if(!nodeMap.has(name))nodeMap.set(name,{});return nodeMap.get(name);}
    const noop=()=>{};
    const audio={unlock:noop,syncAreaSounds:noop,play:noop,setTrack:noop};
    const frame={}, openingTips={}, moveRipples=new Map();
    const closeModal=noop,resetDelayedShakes=noop,showDifficulty=noop,setCoopHeroLock=noop,saveSettings=noop;
    const normalizeCameraDistance=()=> 'medium',syncCameraDistanceUi=noop,resetBattlePerformance=noop;
    const createMinimapPeek=()=>({}),followHero=noop,resetHudAcquisitionFeedback=noop,updateHudCounters=noop,resetTutorial=noop;
    const showOpeningTips=noop,setupPlayerUI=noop,setKillBannerVisible=noop,clearAnnounceBanner=noop,showTutorial=noop,updateHUD=noop,startHostTimer=noop;
    const notify=noop,performance={now:()=>0},clearTimeout=noop;
    function requestAnimationFrame(f){queueMicrotask(f);return 1;} function cancelAnimationFrame(){}
    function setTimeout(f,n){if(n===80&&opts.paintHold)paintControl.promise.then(f);else if(n<500)queueMicrotask(f);}
    const resolveBattleTier=()=>({msaaSamples:4,groundDetail:2}),webgl2Available=()=>true,nextLoadingFrame=()=>Promise.resolve();
    function changeScreen(next){if(next!==screen)screenRevision++;screen=next;log.push(['screen',next]);}
    const fake=()=>({resetCamera:noop});
    function makeRenderer(){log.push(['synchronous']);battlePrograms?.dispose();battlePrograms=null;return fake();}
    function replaceBattleCanvas(){canvas={focus(){}};log.push(['replace']);}
    function makeBattleCanvas2D(team,room){log.push(['fallback',team,room]);return fake();}
    let batchCounter=0;
    const Renderer3D={
      prepare(){const id=++batchCounter;batchLog.push(['prepare',id]);
        return {id,wait(){batchLog.push(['wait',id]);if(id===1&&opts.rejectWait)throw Error('wait failed');return opts.waitHold?waitControl.promise:Promise.resolve();},
          dispose(){batchLog.push(['dispose',id]);},cancel(){batchLog.push(['cancel',id]);}};
      },
      async createDuringLoad(c,o,settings,canContinue){log.push(['stage-begin']);await renderControl.promise;if(!canContinue())return null;if(failNext)throw Error('GL lost');log.push(['stage-done']);return fake();}};
    let failNext=false;
    class World {constructor(){this.player={team:'blue',heroId:'tank'};log.push(['world']);} command(){} }
    const errorElements=$('#announcement');errorElements.classList={remove(){}};$('#respawn').dataset={};$('#battle').dataset={};
    ${loading}
    ${prepare}
    ${start}
    globalThis.run=startMatch;
    globalThis.status=()=>({screen,screenRevision,renderer:!!renderer,world:!!world,soloColdLoading,batch:battlePrograms?.id});
    globalThis.foreign=()=>{battlePrograms={id:'foreign',cancel(){batchLog.push(['foreign-cancel']);},dispose(){batchLog.push(['foreign-dispose']);}};};
    globalThis.go=changeScreen;
    globalThis.glLost=()=>{failNext=true;};
  `).runInContext(runtime);
  return runtime;
}
const turn=()=>new Promise(resolve=>setImmediate(resolve));
const events=r=>r.log.map(x=>Array.from(x));
test('fresh solo suspends publication and guards repeated trusted/programmatic starts',async()=>{
  const r=evaluate(undefined), pending=r.run();
  await turn();
  assert.deepEqual(events(r),[['world'],['stage-begin']]);
  await r.run(); // a second input while the real first route is awaiting
  assert.equal(r.status().renderer,false);
  assert.equal(r.status().screen,'selection');
  r.renderControl.resolve(); await pending;
  assert.deepEqual(events(r),[['world'],['stage-begin'],['stage-done'],['screen','battle']]);
  assert.equal(r.status().soloColdLoading,false);
});
test('leaving and returning while pending invalidates that generation without publishing or falling back',async()=>{
  const r=evaluate(undefined),pending=r.run();await turn();
  r.go('home');r.go('selection');r.renderControl.resolve();await pending;
  assert.deepEqual(events(r),[['world'],['stage-begin'],['screen','home'],['screen','selection'],['replace']]);
  assert.equal(r.status().renderer,false);
  assert.equal(r.status().world,false);
});
test('GL failure while current uses the old Canvas2D fallback; online works synchronously',async()=>{
  const r=evaluate(undefined);r.glLost();const pending=r.run();await turn();r.renderControl.resolve();await pending;
  assert.deepEqual(events(r).map(x=>x[0]),['world','stage-begin','warn','replace','fallback','screen']);
  assert.equal(r.status().screen,'battle');
  const online=evaluate({role:'guest',team:'blue',start:async()=>({player:{heroId:'mage',team:'blue'}}),displayPhase(){}});
  await online.run();
  assert.deepEqual(events(online),[['synchronous'],['screen','battle']]);
});

test('resume and expressly requested Canvas2D do not enter staged WebGL',async()=>{
  const resume=evaluate(undefined);
  const restored={world:{player:{heroId:'mage',team:'blue'},options:{difficulty:'normal'},_eventId:1,_effectId:1},
    settings:{},tutorial:{step:0,visible:false}};
  await resume.run({resume:restored});
  assert.deepEqual(events(resume),[['synchronous'],['screen','battle']]);
  const twoD=evaluate(undefined,'2d');
  await twoD.run();
  assert.deepEqual(events(twoD),[['world'],['synchronous'],['screen','battle']]);
});

const batches=r=>r.batchLog.map(e=>Array.from(e));
test('cancel during the original loading paint disposes the owned old batch; retry really prepares a new one',async()=>{
  const r=evaluate(undefined,null,{paintHold:true});
  const first=r.run();await turn();
  assert.deepEqual(batches(r),[['prepare',1]]);
  r.go('home');r.go('selection');
  r.paintControl.resolve();await first;
  assert.deepEqual(batches(r),[['prepare',1],['cancel',1]]);
  assert.equal(r.status().batch,undefined);
  r.renderControl.resolve();await r.run();
  assert.deepEqual(batches(r),[['prepare',1],['cancel',1],['prepare',2],['wait',2],['dispose',2]]);
});
test('cancel during shader wait releases only the current owned program batch and world',async()=>{
  const r=evaluate(undefined,null,{waitHold:true});
  const first=r.run();await turn();
  assert.equal(r.status().world,true);
  assert.deepEqual(batches(r),[['prepare',1],['wait',1]]);
  r.go('home');r.go('selection');
  r.waitControl.resolve();await first;
  assert.equal(r.status().world,false);
  assert.deepEqual(batches(r),[['prepare',1],['wait',1],['cancel',1]]);
  r.renderControl.resolve();await r.run();
  assert.deepEqual(batches(r),[['prepare',1],['wait',1],['cancel',1],['prepare',2],['wait',2],['dispose',2]]);
});
test('shader wait failure releases the failed cold world and never reuses its shader handles',async()=>{
  const r=evaluate(undefined,null,{rejectWait:true});
  await r.run();
  assert.equal(r.status().world,false);
  assert.equal(r.status().batch,undefined);
  assert.deepEqual(batches(r),[['prepare',1],['wait',1],['cancel',1]]);
  r.renderControl.resolve();await r.run();
  assert.equal(r.status().screen,'battle');
  assert.deepEqual(batches(r),[['prepare',1],['wait',1],['cancel',1],['prepare',2],['wait',2],['dispose',2]]);
});
test('aborted old continuation does not dispose a replaced global shader batch',async()=>{
  const r=evaluate(undefined,null,{waitHold:true});
  const first=r.run();await turn();
  r.go('home');r.foreign();
  r.waitControl.resolve();await first;
  assert.equal(r.status().batch,'foreign');
  assert.deepEqual(batches(r),[['prepare',1],['wait',1]]);
  assert.equal(r.status().screen,'home');
  assert.equal(r.status().world,false);
});

test('cancel stops its queued stone work without deleting a newer preparation on the same GL context',()=>{
  const prevIdle=globalThis.requestIdleCallback,prevMedia=globalThis.matchMedia;
  const queued=[],deleted=[];
  globalThis.requestIdleCallback=cb=>{queued.push(cb);};
  globalThis.matchMedia=()=>({matches:true});
  const gl={
    getExtension:()=>null,createProgram:()=>({}),createShader:()=>({}),
    shaderSource(){},compileShader(){},attachShader(){},deleteShader(){},linkProgram(){},flush(){},
    deleteProgram(p){deleted.push(p);},
  };
  const canvas={getContext:()=>gl}, deadline={timeRemaining:()=>0};
  try{
    const alone=Renderer3D.prepare(canvas,1);
    alone.cancel();
    queued.shift()(deadline);
    assert.equal(queued.length,0);
    const older=Renderer3D.prepare(canvas,1);
    const newer=Renderer3D.prepare(canvas,1);
    older.cancel();
    const [oldCallback,newCallback]=queued.splice(0);
    oldCallback(deadline);
    assert.equal(queued.length,0);
    newCallback(deadline);
    assert.equal(queued.length,1); // newer work still owns the idle position
    newer.cancel();
    queued.shift()(deadline);
    assert.equal(queued.length,0);
    assert.equal(deleted.length,27);
  }finally{
    if(prevIdle===undefined)delete globalThis.requestIdleCallback;else globalThis.requestIdleCallback=prevIdle;
    if(prevMedia===undefined)delete globalThis.matchMedia;else globalThis.matchMedia=prevMedia;
  }
});
