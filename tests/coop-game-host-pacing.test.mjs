import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createContext,runInContext} from 'node:vm';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {makeHostPacing} from '../dist/coop-host-pacing.js';
import {makeHostGame} from '../dist/coop-game-world.js';
import {Renderer} from '../dist/render.js';
const original=process.env.D_HOST_REFERENCE
  ? (await import(pathToFileURL(join(process.env.D_HOST_REFERENCE,'dist/coop-game-world.js')))).makeHostGame : makeHostGame;
const app=readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
const setupSource=app.slice(app.indexOf('let hostPacing='),app.indexOf("window.addEventListener('pagehide',stopHostTimer);"));
const n=readFileSync(new URL('../dist/coop-game-net.js',import.meta.url),'utf8');
const advanceSource=n.slice(n.indexOf('  advance(dt, beforeStep) {'),n.indexOf('  noteDraw(')).trim().replace(/,$/,'');
const fixed=1/30;
const options={seed:7341,mode:'pk',hostHero:'fighter',guestHero:'marksman',difficulty:'normal'};
// Capture unrounded, per-tick game values (not a sampled render trajectory).
const trace=w=>w.entities.map(e=>[e.id,e.x,e.y,e.facing,e.hp,e.mp,e.gold,e.alive,e.cooldowns?.slice()]);
function buildHostTest(role='host'){
  const game=makeHostGame(options);let now=0,callback,clears=0,starts=0,last=null,seq=0,guestSeq=0;
  const inputTrace=[],stroke=[],trajectory=[],publication=[],timerIntervals=[],orders=[];
  const endStep=(seat,type,extra={})=>game.enqueue(seat,{seq:seat==='host'?++seq:++guestSeq,tick:game.tick,command:{type,...extra}});
  const ctx=createContext({role,host:game,disconnected:false,started:true,world:game.world,
    screen:'battle',frozen:false,document:{hidden:false},pressed:new Set(),modalType:null,window:{},autoAttackHeld:false,
    lastAutoBuy:0,makeHostPacing,battleState:()=>({inputBlocked:false}),$:()=>({hidden:true}),
    moveVector:()=>game.tick<20?{x:1,y:0}:game.tick<44?{x:0,y:1}:{x:0,y:0},
    performance:{now:()=>now},setInterval(fn,interval){starts++;timerIntervals.push(interval);callback=fn;return 3;},
    clearInterval(id){assert.equal(id,3);clears++;callback=null;},renderer:{snapshot(){stroke.push(game.tick);trajectory.push(trace(game.world));}},
    basicAttack(){orders.push(['host','attack',game.tick]);endStep('host','attack');},
    publish(){publication.push({tick:game.tick,ms:now});}, SNAPSHOT_EVERY_TICKS:3,
    fixed,accumulator:0,tick:0});
  ctx.coopBridge={role,advance:runInContext('({'+advanceSource+'}).advance',ctx),
    setInput(v){
      const vector=[v.x,v.y];
      if(!last||last[0]!==v.x||last[1]!==v.y||game.tick%6===0){
        inputTrace.push({tick:game.tick,v:vector});endStep('host','joystick',{...v});last=vector;
      }
      if(game.tick===12){const item={itemId:'boots'};endStep('guest','purchase',item);orders.push(['guest','purchase',game.tick,item]);}
      if(game.tick===38){const item={slot:0,x:game.world.player.x+3,y:game.world.player.y};endStep('host','cast',item);orders.push(['host','cast',game.tick,item]);}
    }};
  runInContext(setupSource+';startHostTimer();',ctx);
  return {ctx,game,stroke,trajectory,inputTrace,orders,publication,timerIntervals,get starts(){return starts;},get clears(){return clears;},
    pulse(t){now=t;callback?.();}};
}
test('host progresses with zero RAF callbacks; stalled main thread catches up without double-stepping or different authoritative outcomes',()=>{
  const t=buildHostTest();assert.equal(t.starts,1);runInContext('startHostTimer()',t.ctx);assert.equal(t.starts,1);
  // 230ms main-thread draw stall; no RAF drives this fixture before OR after it.
  for(let t1=12;t1<4501;t1+=12){if(t1>=1008&&t1<1240)continue;t.pulse(t1);}
  t.pulse(4500.01);
  assert.equal(t.game.tick,135);assert.deepEqual(t.stroke,Array.from({length:135},(_,i)=>i));
  assert.deepEqual(t.publication.map(w=>w.tick),Array.from({length:45},(_,i)=>(i+1)*3));
  // Recreate the independent reference script, not the candidate's input log.
  const old=original(options);let s1=0,s2=0;const expectTrace=[];
  for(let i=0;i<135;i++){
    assert.deepEqual(t.trajectory[i],trace(old.world),'trajectory mismatch before tick '+(i+1));
    if(i%6===0||i===20||i===44) {
      const [x,y]=i<20?[1,0]:i<44?[0,1]:[0,0];
      expectTrace.push({tick:i,v:[x,y]});assert.ok(old.enqueue('host',{seq:++s1,tick:i,command:{type:'joystick',x,y}}));
    }
    if(i===12)assert.ok(old.enqueue('guest',{seq:++s2,tick:i,command:{type:'purchase',itemId:'boots'}}));
    if(i===38)assert.ok(old.enqueue('host',{seq:++s1,tick:i,command:{type:'cast',slot:0,x:old.world.player.x+3,y:old.world.player.y}}));
    old.step(fixed);
  }
  assert.deepEqual(t.inputTrace,expectTrace);
  assert.deepEqual(t.orders.map(e=>e.slice(0,3)),[['guest','purchase',12],['host','cast',38]]);
  assert.ok(old.world.getEntity(old.guestId).items.includes('boots'));
  const snap=t.game.snapshot();assert.deepEqual(snap,old.snapshot());
  const w=new Map(t.game.world.entities.map(e=>[e.id,[e.type,e.team,e.x,e.y,e.hp,e.gold]]));
  assert.deepEqual(w,new Map(old.world.entities.map(e=>[e.id,[e.type,e.team,e.x,e.y,e.hp,e.gold]])));
  const v=runInContext('hostPacing.view("high")',t.ctx);
  assert.equal(v.frames,0);assert.equal(v.steps,135);assert.equal(v.discardedMs,0);assert.ok(v.maxDebtMs>=230);
  console.log(JSON.stringify({clock:'no RAF; deterministic 230ms simulated event-loop blackout',hostTicks:t.game.tick,elapsedMs:4500.01,
    inputChanges:t.inputTrace.length,orders:t.orders.map(e=>e.slice(0,3)),seatSnapshotSHA256:createHash('sha256').update(JSON.stringify(snap)).digest('hex'),...v}));
  t.ctx.world.winner='blue';t.pulse(4520);assert.equal(t.game.tick,135);
  assert.equal(t.publication.at(-1).tick,135,'terminal authority still gets its delivery attempt');
  runInContext('stopHostTimer()',t.ctx);t.pulse(4800);assert.equal(t.clears,1);assert.equal(t.game.tick,135);
  assert.equal(buildHostTest('guest').starts,0);assert.equal(buildHostTest(null).starts,0);
});
test('between-tick direction is latched once; release, focus loss, most recent held input and long-gap discard',()=>{
  const p=makeHostPacing();const v={x:1,y:0},z={x:0,y:0};
  const reverse={x:-1,y:0};
  p.latch(v);p.latch(z);p.latch(reverse);p.latch(z);
  assert.deepEqual(p.sampleVector(z),v);assert.deepEqual(p.sampleVector(z),reverse);assert.deepEqual(p.sampleVector(z),z);
  p.latch(v);assert.deepEqual(p.sampleVector(v),v);p.latch(z);assert.deepEqual(p.sampleVector(z),z);
  for(let n=0;n<9;n++){p.latch(n%2?reverse:v);p.latch(z);}
  assert.equal(p.view('low').pendingTaps,8);assert.equal(p.view('low').inputOverflow,1);
  p.sampleVector(z,true);assert.equal(p.view('low').pendingTaps,0);
  p.latch(v);assert.deepEqual(p.sampleVector(z,true),z);assert.deepEqual(p.sampleVector(z),z);
  p.latch(v);assert.deepEqual(p.sampleVector({x:0,y:-1}),{x:0,y:-1});
  let n=0;for(const ms of [0,12,6500,6512])p.pulse(ms,s=>{n+=s;return .3;});
  assert.equal(n,.024);assert.equal(p.view('high').discardedMs,6488);assert.equal(p.alpha(6512),.3);assert.equal(p.alpha(6800),1);
});
test('10 FPS and expensive rendering alone never reduce detail, even with sparse late sends',()=>{
  const p=makeHostPacing();
  for(let i=0;i<180;i++){
    const ms=i*100;
    if(i>60)p.noteSend(ms+(i%5===0?65:0));
    assert.equal(p.frame(ms),false);
    assert.ok(p.allowDraw(ms));p.didDraw(ms,80);
  }
  assert.ok(p.view('high').lateSends>20);
  assert.equal(p.view('high').transitions,0);
  assert.equal(p.scale,1);
});
test('sustained send pressure cuts effects before pixels and recovers one level per clean window',()=>{
  const p=makeHostPacing();let now=0;
  p.noteSend(now);
  const send=(gap,n)=>{for(let i=0;i<n;i++)p.noteSend(now+=gap);};
  for(const [i,scale] of [1,1,.95,.90,.85].entries()){
    send(160,4);assert.equal(p.level,i);
    send(160,1);assert.ok(p.frame(now));assert.equal(p.frame(now+1),false);
    assert.equal(p.level,i+1);assert.equal(p.scale,scale);
    assert.equal(p.quality('high'),i?'low':'medium');assert.equal(p.quality('low'),'low');
    p.didDraw(now,20);assert.equal(p.allowDraw(now+16),false);
    assert.ok(p.allowDraw(now+16,true),'layout and settlement redraws');
  }
  send(160,10);assert.equal(p.level,5);
  send(125,20);assert.equal(p.level,5,'dead band');
  send(136,1); // the previous nine must be clean before recovering
  for(let i=5;i>0;i--){
    send(100,8);assert.equal(p.level,i);
    send(100,1);assert.equal(p.level,i-1);
  }
  const view=p.view('high');
  assert.equal(view.transitions,10);assert.equal(view.downshifts,5);
  assert.deepEqual(view.entries,[1,2,2,2,2,1]);
  assert.equal(view.skipped,5);assert.equal(view.quality,'high');
});
test('partial send pressure cannot cross a reconnect or sleep boundary',()=>{
  for(const reset of [p=>p.resetSends(),p=>p.resetClock(),p=>p.noteSend(6500)]){
    const p=makeHostPacing();
    for(const t of [0,400,800])p.noteSend(t);
    reset(p);p.noteSend(6800);p.noteSend(7300);
    assert.equal(p.level,0);
  }
});
test('Canvas2D backing resolution falls only on an authorized host tier without moving CSS geometry, camera or input coordinates',()=>{
  const r={canvas:{},setCameraDistance(){},cameraDistance:'medium'};
  const resize=(tier,dpr=.6)=>Renderer.prototype.resize.call(r,844,390,dpr,1,tier);
  resize();assert.equal(r.dpr,1);const geometry=[r.width,r.height,r.originX,r.originY,r._baseScale];
  resize({hostReducedDpr:true});assert.deepEqual([r.canvas.width,r.canvas.height,r.dpr],[717,332,.85]);
  assert.deepEqual([r.width,r.height,r.originX,r.originY,r._baseScale],geometry);
  resize();assert.deepEqual([r.canvas.width,r.canvas.height,r.dpr],[844,390,1]);
});

test('connection lock clears a pending complete tap even while the authority is not advancing',()=>{
  const p=makeHostPacing(),z={x:0,y:0};
  p.latch({x:1,y:0});p.latch(z);assert.equal(p.view('low').pendingTaps,1);
  const g=createContext({hostPacing:p,battleState:()=>({isOver:false}),battleLocked:()=>true,
    pressed:new Set(),autoAttackHeld:false,aimSlot:null,aimDragging:false,aimCancel:false,flashAim:false,syncAimCancel(){},
    joystick:{reset(){}},peek:null,skillPresses:[],world:{},coopBridge:{setInput(){}},screen:'battle',
    battle:{classList:{contains(){return false;},toggle(){}},dataset:{}}});
  runInContext(app.slice(app.indexOf('function syncBattleState(){'),app.indexOf('function syncMatchPause(){'))+';syncBattleState()',g);
  assert.equal(p.view('low').pendingTaps,0);
  assert.deepEqual(p.sampleVector(z),z,'first restored tick receives neutral rather than pre-disconnect motion');
});

test('pre-loss and during-loss taps/held keys cannot cross the host reconnect epoch; initial ready is non-destructive',()=>{
  const t=buildHostTest(),ctx=t.ctx;
  ctx.pressed.add('d');runInContext('syncHostInputEpoch(false)',ctx);assert.equal(ctx.pressed.has('d'),true);
  runInContext('hostPacing.latch({x:1,y:0});hostPacing.latch({x:0,y:0});syncHostInputEpoch(true)',ctx);
  assert.equal(ctx.pressed.size,0);
  ctx.pressed.add('a');ctx.coopBridge.inputSuspended=true;
  runInContext('hostPacing.latch({x:-1,y:0});hostPacing.latch({x:0,y:0});',ctx);
  const adv=ctx.coopBridge.advance;ctx.coopBridge.advance=()=>1;t.pulse(60);
  assert.equal(runInContext('hostPacing.view("low").pendingTaps',ctx),0,'even when advance returns before calling beforeStep');
  ctx.coopBridge.advance=adv;ctx.moveVector=()=>({x:0,y:0});ctx.coopBridge.inputSuspended=false;
  runInContext('syncHostInputEpoch(false)',ctx);
  t.pulse(101);
  assert.equal(ctx.pressed.size,0);assert.deepEqual(t.inputTrace[0].v,[0,0]);assert.equal(t.game.tick,1);
});

test('both input owners discard native J/Space repeat timers and app-level held keys at a room boundary',async()=>{
  const {bindKeyboardMouse}=await import('../dist/controls.js');
  class K extends Event {constructor(type,init={}){super(type);Object.assign(this,{key:init.key||'',code:init.code||'',repeat:!!init.repeat});}}
  for(const role of ['host','guest']){
    const win=new EventTarget(),doc=new EventTarget(), canvas=new EventTarget();
    canvas.closest=()=>null;doc.getElementById=id=>id==='battlefield'?canvas:{hidden:true};
    const world={player:{alive:true}}, orders=[], timers=new Map();let id=0;
    Object.assign(win,{document:doc,KeyboardEvent:K,__starfall:{screen:'battle',world,coopTeam:'blue',input:{x:0,y:0},inputCommand:c=>orders.push(c)},
      setInterval(fn){timers.set(++id,fn);return id;},clearInterval(i){timers.delete(i);}});
    const discard=bindKeyboardMouse(win), ctx=createContext({window:win,document:doc,coopBridge:{role},pressed:new Set(),autoAttackHeld:false,discardCoopGestures:discard});
    runInContext(setupSource,ctx);
    const down=(key,repeat=false)=>win.dispatchEvent(new K('keydown',{key,code:key===' '?'Space':'KeyJ',repeat}));
    const up=key=>win.dispatchEvent(new K('keyup',{key,code:key===' '?'Space':'KeyJ'}));
    for(const key of [' ','j']){
      down(key);assert.equal(timers.size,1);
      const oldTimer=[...timers.values()][0];oldTimer();const before=orders.length;
      runInContext('syncHostInputEpoch(true)',ctx);
      up(key);down(key); // a new physical attack held only during countdown
      runInContext('syncHostInputEpoch(false)',ctx);
      assert.equal(timers.size,0);
      oldTimer();down(key,true);assert.equal(orders.length,before);assert.equal(timers.size,0);
      up(key);down(key);assert.equal(timers.size,1,'genuine subsequent press still works');
      for(const fire of timers.values())fire();
      assert.equal(orders.length,before+1);up(key);
    }
  }
});
