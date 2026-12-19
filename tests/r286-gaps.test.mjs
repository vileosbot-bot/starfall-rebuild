import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const app=readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
const css=readFileSync(new URL('../dist/hud.css',import.meta.url),'utf8');
function section(start,end){
  const a=app.indexOf(start),b=app.indexOf(end,a+start.length);
  assert.ok(a>=0&&b>a,`${start} -> ${end}`);
  return app.slice(a,b);
}
function timers(){
  let now=0,seq=0;const jobs=new Map();
  return {jobs,setTimeout(fn,ms){const id=++seq;jobs.set(id,{fn,at:now+ms});return id;},
    clearTimeout(id){jobs.delete(id);},advance(ms){const end=now+ms;
      while(true){const next=[...jobs].sort((a,b)=>a[1].at-b[1].at)[0];
        if(!next||next[1].at>end)break;now=next[1].at;jobs.delete(next[0]);next[1].fn();}
      now=end;
    }};
}
function node(){const classes=new Set();return {textContent:'',classes,reads:0,
  classList:{add:k=>classes.add(k),remove:k=>classes.delete(k),contains:k=>classes.has(k)},
  get offsetWidth(){this.reads++;return 10;}};}
function hudCounters(){
  const timer=timers(),nodes=new Map(['#blue-score','#red-score','#gold','#gold-chip'].map(id=>[id,node()]));
  const state={...timer,$:id=>nodes.get(id)};
  runInNewContext(section('function updateHudCounters(', 'function updateHUD('),state);
  return {timer,$:state.$,update:state.updateHudCounters};
}

test('GAP-166: separate scores animate only on changes, repeat changes restart .5s, new match seeds',()=>{
  const {timer,$,update}=hudCounters();const match={score:{blue:3,red:1}};
  update(match,'300');assert.equal($('#blue-score').textContent,'3');assert.equal($('#red-score').textContent,'1');
  assert.equal($('#blue-score').classes.size,0);assert.equal($('#red-score').classes.size,0);
  match.score.blue=4;update(match,'300');assert.ok($('#blue-score').classes.has('is-bump'));assert.equal($('#red-score').classes.size,0);
  timer.advance(200);update(match,'300');assert.equal($('#blue-score').reads,1);
  match.score.red=2;match.score.blue=5;update(match,'300');assert.equal($('#blue-score').reads,2);assert.ok($('#red-score').classes.has('is-bump'));
  timer.advance(499);assert.ok($('#blue-score').classes.has('is-bump'));assert.ok($('#red-score').classes.has('is-bump'));
  timer.advance(1);assert.equal($('#blue-score').classes.size,0);assert.equal($('#red-score').classes.size,0);
  match.score.blue=6;update(match,'300');update({score:{blue:0,red:0}},'300');assert.equal($('#blue-score').classes.size,0);assert.equal(timer.jobs.size,0);
  assert.match(css,/:is\(#blue-score,#red-score\)\.is-bump\{animation:sf-hud-bump \.5s/);
});

test('Feedback 4 supersedes GAP-169: live balance never pops, reflows or schedules a timer',()=>{
  const {timer,$,update}=hudCounters(),match={score:{blue:0,red:0}};
  for(const amount of ['300','1,300','1,300','1,050','0','12,345']){
    update(match,amount);
    assert.equal($('#gold').textContent,amount);
    for(const id of ['#gold','#gold-chip','#blue-score','#red-score']){
      assert.equal($(id).classes.size,0,id);
      assert.equal($(id).reads,0,id);
    }
    assert.equal(timer.jobs.size,0);
    timer.advance(200);
  }
  const html=readFileSync(new URL('../dist/index.html',import.meta.url),'utf8');
  assert.equal(html.match(/id="gold"/g)?.length,1);
  assert.doesNotMatch(html+app+css,/card-gold|hc-gold|sf-hud-goldpop|is-pop\b/);
});

function visibilityFixture(){
  const t=timers(),calls=[],doc={hidden:false};
  const ctx={state:'running',currentTime:10,suspend(){calls.push('suspend');this.state='suspended';return Promise.resolve();},
    resume(){calls.push('resume');this.state='running';return Promise.resolve();}};
  const mixer={ctx,masterVolume:.72,muted:false,outputGain:{gain:{
    cancelAndHoldAtTime(at){calls.push(['hold',at]);},linearRampToValueAtTime(v,at){calls.push(['ramp',v,at]);}}},
    voice:{stop(){calls.push('voice');}},syncAreaSounds(x){assert.equal(x,null);calls.push('areas');}};
  const state={...t,document:doc,audio:mixer,pressed:new Set(),joystick:null,heldScoreboard:false,resize(){calls.push('resize');},syncMatchPause(){}};
  runInNewContext(section('function onVisibilityChange(', "document.addEventListener('visibilitychange'"),state);
  return {t,calls,ctx,mixer,doc,state,hide(){doc.hidden=true;state.onVisibilityChange();},show(){doc.hidden=false;state.onVisibilityChange();}};
}

test('GAP-159: hide stops voice/areas, .015 fade then 90ms suspend, resume restores .08 master',async()=>{
  const f=visibilityFixture();f.hide();assert.deepEqual(f.calls,['voice','areas',['hold',10],['ramp',0,10.015]]);
  f.t.advance(89);assert.equal(f.ctx.state,'running');f.t.advance(1);assert.equal(f.ctx.state,'suspended');assert.equal(f.calls.at(-1),'suspend');
  f.show();await new Promise(setImmediate);assert.equal(f.ctx.state,'running');assert.deepEqual(f.calls.slice(-3),['resume',['hold',10],['ramp',.72,10.08]]);
  assert.equal(f.mixer.masterVolume,.72);assert.equal(f.mixer.muted,false);
});

test('GAP-159: fast show cancels pending suspend, stale async resume cannot fade a hidden page, mute retained',async()=>{
  const f=visibilityFixture();f.hide();f.t.advance(40);f.show();await new Promise(setImmediate);f.t.advance(100);
  assert.ok(!f.calls.includes('suspend'));assert.deepEqual(f.calls.at(-1),['ramp',.72,10.08]);
  f.mixer.muted=true;f.hide();f.t.advance(90);f.show();await new Promise(setImmediate);assert.deepEqual(f.calls.at(-1),['ramp',0,10.08]);
  let complete;f.ctx.resume=()=>new Promise(resolve=>{complete=resolve;});f.show();f.hide();complete();await new Promise(setImmediate);
  assert.deepEqual(f.calls.at(-1),['ramp',0,10.015]);f.t.advance(90);assert.equal(f.ctx.state,'suspended');
  f.mixer.ctx=null;assert.doesNotThrow(()=>f.show());
});

test('GAP-159: visibilitychange without global timers or an unlocked audio context still completes cleanup',()=>{
  const calls=[],doc={hidden:true};
  const state={document:doc,audio:{syncAreaSounds(x){assert.equal(x,null);calls.push('areas');}},
    lastFrame:12,accumulator:.02,renderTime:.1,pressed:new Set(['w']),joystick:{reset(){calls.push('joystick');}},
    heldScoreboard:true,scoreboardPinned:false,modalType:'scoreboard',closeModal(){calls.push('close');state.modalType=null;},
    resize(){calls.push('resize');},syncMatchPause(){calls.push('pause');}};
  runInNewContext(section('function onVisibilityChange(', "document.addEventListener('visibilitychange'"),state);
  assert.equal(runInNewContext('typeof clearTimeout',state),'undefined');
  assert.equal(runInNewContext('typeof setTimeout',state),'undefined');
  state.onVisibilityChange();
  assert.deepEqual(calls,['joystick','close','areas','pause']);
  assert.equal(state.pressed.size,0);assert.equal(state.heldScoreboard,false);assert.equal(state.modalType,null);
  assert.equal(state.lastFrame,null);assert.equal(state.accumulator,0);assert.equal(state.renderTime,0);
  doc.hidden=false;state.onVisibilityChange();assert.deepEqual(calls.slice(-3),['joystick','resize','pause']);
});

test('GAP-285: battle HUD omits the unused passive badge but keeps portrait, level, resources, skills, XP and equipment tooltips',()=>{
  const update=section('function updateHUD(', 'function resetTutorial(');
  const html=readFileSync(new URL('../dist/index.html',import.meta.url),'utf8');
  const portrait=html.match(/<div class="hc-portrait">([\s\S]*?)<\/div>/)?.[1];
  assert.ok(portrait,'portrait wrapper');
  assert.equal(/passive-icon|hc-passive/.test(html+css+update),false,'no passive badge or runtime binding');
  assert.doesNotMatch(portrait,/>\s*被\s*</);
  assert.match(portrait,/id="player-portrait"/);
  assert.match(portrait,/id="player-level"/);
  for(const id of ['health-bar','health-fill','health-text','mana-fill','mana-text','xp-bar','skill-controls']){
    assert.ok(html.includes(`id="${id}"`),id);
  }
  assert.match(update,/xpTooltip\(p\);\$\('#xp-bar'\)\.title=xpTip;\$\('#player-level'\)\.title=xpTip/);
  assert.match(update,/btn\.title=itemTooltip\(getItem\(id\)\)/);
});

test('GAP-286: every match entry resets previous level/items and cancels leftover feedback timers',()=>{
  const t=timers(),card=node(),state={...t,$:id=>{assert.equal(id,'#hero-card');return card;}};
  runInNewContext(section('let hudPrevLevel=', 'function updateBuffs(')+`\nthis.seed=()=>{hudPrevLevel=9;hudPrevItems=['boots'];levelUpTimer=setTimeout(()=>assert.fail('stale level'),900);newItemTimers.set(0,setTimeout(()=>assert.fail('stale item'),2400));};\nthis.inspect=()=>[hudPrevLevel,hudPrevItems,levelUpTimer,newItemTimers.size];`,state);
  card.classList.add('is-up');state.seed();state.resetHudAcquisitionFeedback();
  assert.deepEqual(Array.from(state.inspect()),[null,null,null,0]);assert.equal(card.classes.size,0);assert.equal(t.jobs.size,0);t.advance(2400);
  const start=section('async function startMatch(', "$('#enter-match').addEventListener");
  assert.ok(start.indexOf('resetHudAcquisitionFeedback();')<start.indexOf('if(resumed){\n      tutorialStep'));
  assert.ok(start.indexOf('resetHudAcquisitionFeedback();')<start.indexOf('setupPlayerUI();'));
  assert.match(css,/\.hero-card-hud\.is-up\{animation:hc-level-up \.9s/);
});

test('GAP-370: normal landscape is to map right; narrow and portrait variants remain in force',()=>{
  assert.match(css,/\.mini-wrap\{position:absolute;/);
  assert.match(css,/\.fps\{position:absolute;[^}]*left:calc\(100% \+ 6px\);right:auto;top:30px;bottom:auto/);
  assert.match(css,/\(orientation:landscape\) and \(max-width:700px\),\(orientation:portrait\)\{\s*\.fps\{position:static/);
  assert.match(css,/#hud:has\(#guide-arrow:not\(\[hidden\]\),#tutorial:not\(\[hidden\]\)\) \.fps\{\s*position:absolute;left:calc\(100% \+ 6px\)/);
  const state={};runInNewContext(section('function fpsClass(', 'function updateBattleFps('),state);
  for(const [fps,cls] of [[29,'is-low'],[30,'is-mid'],[49,'is-mid'],[50,'']])assert.equal(state.fpsClass(fps),cls);
});

function resultFixture(){
  const w={score:{blue:0,red:0},winner:'blue',time:0,entities:['blue','red'].flatMap(team=>Array.from({length:5},(_,i)=>({type:'hero',team,heroId:'fighter',name:team+i,level:1,kills:0,deaths:0,assists:0,heroDamage:0,damageTaken:0,structureDamage:0,goldEarned:300,gold:300,items:[]})))};
  const context={world:w,scoreboardRowState:h=>({slots:h.items,itemCount:0}),getItem:()=>null,iconSVG:()=>'',portrait:()=>'',escape:String,fmt:String};
  runInNewContext(section('function boardHTML(', 'function openScoreboard('),context);return {w,context};
}

test('GAP-389: settlement excludes opening gold, earned not current balance; live and individual gold unchanged',()=>{
  const {w,context:c}=resultFixture();assert.deepEqual(Array.from(c.resultModel(w),x=>x.earnedGold),[0,0]);
  assert.match(c.boardHTML(true),/团队经济 1,500/);
  w.entities[0].goldEarned=900;w.entities[0].gold=50;w.entities[6].goldEarned=850;w.entities[6].gold=0;
  const teams=c.resultModel(w);assert.deepEqual(Array.from(teams,x=>x.earnedGold),[600,550]);assert.equal(teams[0].rows[0].gold,900);
  const result=c.resultBoardHTML(w);assert.match(result,/class="result-team-economy"><small>团队经济<\/small><strong><b>600<\/b> \/ <b>550<\/b>/);
  assert.match(c.boardHTML(true),/团队经济 2,100/);assert.match(c.boardHTML(true),/团队经济 2,050/);
  assert.equal((result.match(/class="result-meter"/g)||[]).length,30);
});

function frameFixture(){
  const draws=[],peeks=[],steps=[],samples=[],world={player:{id:1,heroId:'fighter',alive:true},paused:false,winner:null,time:0,
    step(dt){steps.push(dt);this.time+=dt;}};
  const ctx={screen:'battle',world,renderer:{snapshot(){},draw(_,options){draws.push(options);}},peek:{step(dt){peeks.push(dt);}},
    document:{hidden:false},lastFrame:0,accumulator:0,renderTime:0,hudTime:0,lastBattleDraw:null,frozen:false,modalType:null,pauseForModal:false,pausedMatch:null,
    pressed:new Set(),autoAttackHeld:false,lastAutoBuy:0,aimSlot:null,pointerSeen:false,moveRipples:new Map(),settings:{quality:'high'},fps:60,
    displayOptions:{},battle:{classList:{contains:()=>false}},resultShown:true,resultTimer:null,minimap:{},
    moveVector:()=>({x:0,y:0}),battleState:()=>({inputBlocked:false}),battleLocked:()=>false,syncBattleState(){},
    audio:{tickBattleSounds(){},syncAreaSounds(){},update(){}},drainHitShakes:()=>0,getHero:()=>({}),clamp:(v,a,b)=>Math.min(b,Math.max(a,v)),
    stepDelayedShakes(){},sampleBattleFrame(now){samples.push(now);},interruptBattleSampling(){samples.push('reset');ctx.lastBattleDraw=null;},
    updateGuideArrow(){},updateHUD(){},drawMinimap(){},requestAnimationFrame(){},basicAttack(){assert.fail('unexpected attack');}};
  runInNewContext(section('function syncMatchPause(', 'function changeScreen(')+section('function frame(now){','\nrequestAnimationFrame(frame);'),ctx);
  return {ctx,world,draws,peeks,steps,samples};
}
function near(a,b){assert.ok(Math.abs(a-b)<1e-9,`${a} != ${b}`);}

test('frozen Canvas2D yields after loading and after slow draws without blocking live frames',()=>{
  const {ctx,draws}=frameFixture();
  const panel={hidden:false};
  let clock=0,maps=0;
  ctx.frozen=true;
  ctx.document.getElementById=()=>panel;
  ctx.performance={now:()=>clock};
  ctx.drawMinimap=()=>{maps++;clock+=300;};
  const tick=now=>{clock=now;ctx.frame(now);};
  tick(10);
  panel.hidden=true;
  tick(26);
  tick(42);
  assert.deepEqual([draws.length,maps],[0,0]);
  tick(226);
  tick(542); // RAF immediately after the slow draw
  assert.deepEqual([draws.length,maps],[1,1]);
  tick(726);
  assert.deepEqual([draws.length,maps],[2,2]);
  ctx.frozen=false;
  tick(1042);
  assert.deepEqual([draws.length,maps],[3,3]);
});

test('GAP-425: paused and finished frame retains last interpolation; resume clears remainder; camera dt still advances',()=>{
  const f=frameFixture(),{ctx,world,draws,steps}=f;
  ctx.frame(45);near(draws.at(-1).alpha,.35);assert.equal(steps.length,1);
  ctx.pauseForModal=true;ctx.syncMatchPause();assert.equal(world.paused,true);ctx.frame(65);
  near(draws.at(-1).alpha,.35);near(draws.at(-1).dt,.02);assert.equal(steps.length,1);
  ctx.pauseForModal=false;ctx.syncMatchPause();assert.equal(ctx.accumulator,0);assert.equal(world.paused,false);
  ctx.frame(75);near(draws.at(-1).alpha,.3);assert.equal(steps.length,1);
  world.winner='blue';ctx.frame(95);near(draws.at(-1).alpha,.3);near(draws.at(-1).dt,.02);assert.equal(steps.length,1);
});

test('GAP-426: >5s visible interruption discards the entire interval and remainder, exact 5s stays capped',()=>{
  const {ctx,draws,steps,samples}=frameFixture();ctx.frame(45);assert.equal(steps.length,1);
  ctx.frame(5050);assert.equal(steps.length,1);assert.equal(ctx.accumulator,0);assert.equal(draws.at(-1).alpha,0);assert.equal(draws.at(-1).dt,0);assert.ok(samples.includes('reset'));
  ctx.frame(5060);near(draws.at(-1).alpha,.3);assert.equal(steps.length,1);
  ctx.frame(10060);assert.ok(steps.length>1&&steps.length<=6);assert.ok(draws.at(-1).dt>0&&draws.at(-1).dt<=.1);
});
