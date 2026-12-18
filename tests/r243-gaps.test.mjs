import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const app=readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
function section(start,end){
  const a=app.indexOf(start),b=app.indexOf(end,a+start.length);
  assert.ok(a>=0&&b>a,`missing source section: ${start}`);
  return app.slice(a,b);
}
function classes(){
  const values=new Set();
  return {contains:key=>values.has(key),add:key=>values.add(key),remove:key=>values.delete(key),
    toggle:(key,on)=>on?values.add(key):values.delete(key)};
}

test('GAP-289: live region is assertive and both supported event types are wired',()=>{
  assert.match(app,/\$\('#toast'\)\?\.setAttribute\?\.\('aria-live','assertive'\)/);
  assert.match(app,/if\(e\.type==='reject'\|\|e\.type==='buff'\)notifyBattleToast\(e,p\)/);
});

test('GAP-289: toast initialization tolerates missing DOM and audio-settings stubs',()=>{
  // Use the same source boundaries as tests/audio-settings.test.mjs.
  const init=section('function saveSettings()', 'let toastList=');
  for(const toast of [undefined,null,{}]){
    assert.doesNotThrow(()=>runInNewContext(init,{$:id=>{
      assert.equal(id,'#toast');return toast;
    }}));
  }
  const calls=[];
  const toast={setAttribute(name,value){assert.equal(this,toast);calls.push([name,value]);}};
  runInNewContext(init,{$:id=>{assert.equal(id,'#toast');return toast;}});
  assert.deepEqual(calls,[['aria-live','assertive']]);
});

test('GAP-289: reject event is shown once for UI commands, external rejects and buffs route by team',()=>{
  const notices=[],player={team:'blue',alive:true},world={player,events:[]};
  const makeReject=text=>({type:'reject',team:'blue',text});
  world.command=()=>{
    const e=makeReject('还差 10 金币');
    world.events.push(e);
    return {ok:false,message:e.text};
  };
  const ctx={world,battleState:()=>({inputBlocked:false}),notify:(...args)=>notices.push(args)};
  runInNewContext(section('const handledRejectEvents=', 'function aimAt('),ctx);
  ctx.command({type:'purchase',itemId:'boots'});
  ctx.notifyBattleToast(world.events.at(-1),player);
  assert.deepEqual(notices,[['还差 10 金币','warn']]);
  ctx.command({type:'purchase',itemId:'boots'});
  ctx.notifyBattleToast(world.events.at(-1),player);
  assert.equal(notices.length,2,'a new rejection with the same text still refreshes');
  ctx.command({type:'purchase'},{quiet:true});
  ctx.notifyBattleToast(world.events.at(-1),player);
  assert.equal(notices.length,2,'quiet command remains quiet');
  ctx.notifyBattleToast(makeReject('装备栏已满'),player);
  ctx.notifyBattleToast({type:'buff',team:'blue',text:'获得蓝色增益'},player);
  ctx.notifyBattleToast({type:'buff',team:'red',text:'敌方增益'},player);
  ctx.notifyBattleToast({type:'reject',team:'red',text:'敌方拒绝'},player);
  assert.deepEqual(notices.slice(2),[['装备栏已满','warn'],['获得蓝色增益','good']]);
  world.command=()=>({ok:false,message:'法力不足'});
  ctx.command({type:'cast',slot:0});
  assert.deepEqual(notices.at(-1),['法力不足','warn']);
});

test('GAP-367: scoreboard and fullscreen are inert and disabled on lock, not after unlock',()=>{
  const handlers={},score={},full={},pause={},pin={attrs:{}};
  const buttons={'#scoreboard-button':score,'#fullscreen-button':full,'#pause-button':pause,'#scoreboard-pin':pin};
  for(const [key,button] of Object.entries(buttons)){
    button.addEventListener=(type,fn)=>{handlers[key+':'+type]=fn;};
    button.setAttribute=(name,value)=>{if(button.attrs)button.attrs[name]=value;};
  }
  const world={player:{alive:true},paused:false,winner:null,input:{x:0,y:0}};
  let modalCalls=0,fullscreenCalls=0,sounds=0;
  const ctx={world,screen:'battle',hudState:(w,enabled)=>({
    isOver:!!w?.winner,inputBlocked:!enabled||!w?.player?.alive||!!w?.winner||!!w?.paused}),
    battle:{classList:classes(),dataset:{},querySelector:key=>buttons[key]},
    pressed:new Set(),joystick:{reset(){}},autoAttackHeld:false,skillPresses:[],peek:null,
    syncAimCancel(){},followHero(){},
    $:key=>buttons[key],clickSound(){sounds++;},showModal(){modalCalls++;},modalType:null,scoreboardPinned:false,
    document:{fullscreenElement:null},appRoot:{async requestFullscreen(){fullscreenCalls++;}},
    canFullscreen:()=>true,preferredScreenOrientation:()=> 'landscape',
    presentGameDisplay:async preferred=>{
      assert.equal(preferred,'landscape');fullscreenCalls++;return {applied:true,current:true,touch:false};
    },
    notify:()=>assert.fail('unexpected fullscreen toast')};
  runInNewContext(section('function battleState()', 'function syncMatchPause()')+
    section('async function toggleBattleFullscreen()', "document.addEventListener('fullscreenchange'")+
    section('function openScoreboard(', 'function showResult()'),ctx);
  ctx.syncBattleState();
  assert.equal(score.disabled,false);assert.equal(full.inert,false);
  world.paused=true;ctx.syncBattleState();
  for(const button of [score,full]){assert.equal(button.disabled,true);assert.equal(button.inert,true);}
  assert.equal(pause.disabled,undefined,'pause control remains available');
  handlers['#scoreboard-button:click']();handlers['#fullscreen-button:click']();
  ctx.openScoreboard();return Promise.resolve(ctx.toggleBattleFullscreen()).then(async()=>{
    assert.deepEqual([modalCalls,fullscreenCalls,sounds],[0,0,0]);
    world.paused=false;ctx.syncBattleState();
    assert.equal(score.inert,false);assert.equal(full.disabled,false);
    handlers['#scoreboard-button:click']();handlers['#fullscreen-button:click']();
    assert.deepEqual([modalCalls,fullscreenCalls,sounds],[1,1,2]);
    assert.equal(ctx.scoreboardPinned,true,'HUD entry preserves GAP-174 pinned mode');
    assert.equal(pin.attrs['aria-pressed'],'true');
    world.player.alive=false;ctx.syncBattleState();
    assert.equal(score.disabled,false,'preserve established death spectator exception');
    world.winner='blue';ctx.syncBattleState();
    assert.equal(full.inert,true);assert.equal(score.disabled,true);
    handlers['#scoreboard-button:click']();await ctx.toggleBattleFullscreen();
    assert.deepEqual([modalCalls,fullscreenCalls,sounds],[1,1,2]);
    world.winner=null;world.player.alive=true;ctx.syncBattleState();
    assert.equal(full.inert,false);assert.equal(score.disabled,false);
    ctx.screen='home';ctx.syncBattleState();
    assert.equal(full.inert,true);assert.equal(score.disabled,true);
  });
});

test('GAP-438: coach elements yield for either banner and restore only after both clear',()=>{
  const hud={id:'hud',classList:classes()},kill={id:'kill-banner',hidden:true};
  const objective={id:'objective',hidden:false,style:{}},tutorial={id:'tutorial',hidden:false,style:{}};
  const nodes={'#hud':hud,'#kill-banner':kill,'#objective':objective,'#tutorial':tutorial};
  let observer,observed;
  const ctx={$:key=>nodes[key],MutationObserver:class{
    constructor(cb){observer=cb;}
    observe(node,opts){observed={node,opts};}
  }};
  runInNewContext(section('function syncCoachYield()', 'function saveSettings()'),ctx);
  assert.match(app,/\ninstallCoachYield\(\);/);
  ctx.installCoachYield();
  assert.equal(observed.node,hud);assert.equal(observed.opts.subtree,true);
  assert.deepEqual(Array.from(observed.opts.attributeFilter),['class','hidden']);
  const expectYield=value=>{
    for(const node of [objective,tutorial]){
      assert.equal(node.style.opacity,value?'0':'');
      assert.equal(node.inert,value);
    }
  };
  expectYield(false);
  kill.hidden=false;observer([{target:kill}]);expectYield(true);
  const announce=nodes['#announce-banner-wrap']={id:'announce-banner-wrap',hidden:false};
  observer([{target:announce}]);expectYield(true);
  kill.hidden=true;observer([{target:kill}]);expectYield(true);
  announce.hidden=true;observer([{target:announce}]);expectYield(false);
  hud.classList.add('has-kill-banner');observer([{target:hud}]);expectYield(true);
  objective.hidden=true;tutorial.hidden=true;
  hud.classList.remove('has-kill-banner');observer([{target:hud}]);expectYield(false);
  assert.equal(objective.hidden,true,'objective setting remains off');
  assert.equal(tutorial.hidden,true,'dismissed tutorial is not reopened');
});
