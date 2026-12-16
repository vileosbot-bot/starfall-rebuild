import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {bannerTierTiming,markBannerOut,mergeKillBannerDeath} from '../dist/hud.js';

const app=readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
function section(start,end){
  const a=app.indexOf(start),b=app.indexOf(end,a+start.length);
  assert.ok(a>=0&&b>a,`source section: ${start} -> ${end}`);
  return app.slice(a,b);
}
function classes(){
  const values=new Set();
  return {add:k=>values.add(k),remove:k=>values.delete(k),contains:k=>values.has(k),toggle(k,on){if(on)values.add(k);else values.delete(k);}};
}
function clock(){
  let now=0,seq=0;const tasks=new Map();
  return {performance:{now:()=>now},setTimeout(fn,ms){const id=++seq;tasks.set(id,{fn,at:now+ms});return id;},
    clearTimeout:id=>tasks.delete(id),advance(ms){const end=now+ms;for(;;){const next=[...tasks].sort((a,b)=>a[1].at-b[1].at)[0];if(!next||next[1].at>end)break;now=next[1].at;tasks.delete(next[0]);next[1].fn();}now=end;}};
}
function keyHarness(){
  const calls=[],handlers={};
  const state={modalType:'result',screen:'battle',world:{player:{},paused:false,winner:null},
    shopSellSelection:null,scoreboardPinned:false,heldScoreboard:false,aimSlot:null,flashAim:false,pressed:new Set(),
    document:{fullscreenElement:null},window:{addEventListener:(k,fn)=>handlers[k]=fn},
    basicAttack:()=>calls.push('attack'),useSkill:slot=>calls.push(['skill',slot]),useFlash:()=>calls.push('flash'),
    command:order=>calls.push(order.type),openShop:()=>calls.push('shop'),followHero:()=>calls.push('follow'),
    $:s=>({click:()=>calls.push(s)}),closeModal:()=>calls.push('close'),trapModalTab:()=>calls.push('tab'),
    purchaseSelectedShopItem:()=>calls.push('purchase'),openSettings:()=>calls.push('settings'),
    battleState:()=>({inputBlocked:false}),openScoreboard:()=>calls.push('scoreboard')};
  runInNewContext(section("window.addEventListener('keydown',e=>{","window.addEventListener('keyup',e=>{"),state);
  const upStart=app.indexOf("window.addEventListener('keyup',e=>{"),upEnd=app.indexOf('\n});',upStart);
  assert.ok(upStart>=0&&upEnd>upStart);
  runInNewContext(app.slice(upStart,upEnd+4),state);
  const key=(key,opts={})=>{
    const {button='',editable=false,...rest}=opts;
    let prevented=false;
    handlers.keydown({key,repeat:false,preventDefault(){prevented=true;},target:{matches:()=>editable,
      closest:s=>s==='button:focus-visible'&&button?{id:button}:s==='#buy-item'&&button==='buy-item'?{id:button}:null},...rest});
    return prevented;
  };
  return {state,calls,key,keyUp:key=>handlers.keyup({key})};
}

test('GAP-496 result Enter/Esc route to the existing actions; repeat and native button activation are guarded',()=>{
  const {state,calls,key}=keyHarness();
  assert.equal(key('Enter'),true);assert.deepEqual(calls,['#result-replay']);
  assert.equal(key('Enter',{repeat:true}),true);assert.equal(calls.length,1);
  assert.equal(key('Enter',{button:'result-home'}),false);assert.equal(calls.length,1);
  state.aimSlot=0;
  assert.equal(key('Escape'),true);assert.equal(calls.at(-1),'#result-home');
  assert.equal(key('Escape',{repeat:true}),true);assert.equal(calls.length,2);
  state.document.fullscreenElement={};assert.equal(key('Escape'),false);assert.equal(calls.length,2);
});

test('GAP-497 modal tab routes before editable and gameplay guards; hold scoreboard still closes on keyup',()=>{
  const {state,calls,key,keyUp}=keyHarness();
  state.modalType='settings';key('Tab',{editable:true});assert.deepEqual(calls,['tab']);
  assert.equal(key(' ',{button:'settings-done'}),false,'native Space activation is not swallowed');
  state.modalType='scoreboard';state.heldScoreboard=true;
  assert.equal(key('Tab',{repeat:true}),true);assert.deepEqual(calls,['tab']);
  keyUp('Tab');assert.equal(state.heldScoreboard,false);assert.deepEqual(calls,['tab','close']);
  state.scoreboardPinned=true;state.heldScoreboard=true;key('Tab');keyUp('Tab');assert.deepEqual(calls,['tab','close','tab']);
});

// r257-rework: keyboard-mouse.test.mjs executes the actual app listener without modal state.
// controls.js forwards KeyboardEvents with key (no physical code); test that same shape.
test('r257 rework: non-modal gameplay and forwarded keyboard events do not require modal timer state',()=>{
  const {state,calls,key,keyUp}=keyHarness();state.modalType=null;
  assert.equal('modalLeavingTimer' in state,false);
  key('w');assert.equal(state.pressed.has('w'),true);keyUp('w');assert.equal(state.pressed.has('w'),false);
  for(const k of ['q','e','r','f','g','b',' ','p','c'])key(k);
  assert.deepEqual(JSON.parse(JSON.stringify(calls)),[['skill',0],['skill',1],['skill',2],'flash','heal','recall','attack','shop','follow']);
  state.aimSlot=0;key('Escape');assert.equal(state.aimSlot,null);assert.equal(calls.includes('settings'),false);
  key('Tab');assert.equal(state.heldScoreboard,true);assert.equal(calls.at(-1),'scoreboard');
});

test('r257 rework: only the inert leaving overlay blocks input, and input resumes once cleared',()=>{
  const {state,calls,key}=keyHarness(),overlay={inert:true};state.modalType=null;
  state.document.getElementById=id=>id==='overlay'?overlay:null;
  key('q');key('w');assert.equal(key(' '),true);assert.equal(key('Escape'),true);
  assert.equal(state.pressed.size,0);assert.deepEqual(calls,[]);
  overlay.inert=false;key('q');key('w');assert.deepEqual(calls,[['skill',0]]);assert.equal(state.pressed.has('w'),true);
});

test('r257 rework: Escape cancels aim before dismissing a non-result modal (GAP-174)',()=>{
  const {state,calls,key}=keyHarness();state.modalType='shop';state.aimSlot=0;state.flashAim=true;
  assert.equal(key('Escape',{repeat:true}),true);assert.equal(state.aimSlot,0);assert.deepEqual(calls,[]);
  assert.equal(key('Escape'),true);assert.equal(state.aimSlot,null);assert.equal(state.flashAim,false);assert.deepEqual(calls,[]);
  assert.equal(key('Escape'),true);assert.deepEqual(calls,['close']);
});

function modalHarness(){
  const timer=clock(),handlers={},doc={hidden:false,activeElement:null,addEventListener:(k,fn)=>handlers[k]=fn};
  function node({tabIndex=0,visible=true,disabled=false,focusVisible=true}={}){
    return {tabIndex,disabled,hidden:!visible,isConnected:true,classList:classes(),setAttribute(){},
      matches:s=>s===':focus-visible'?focusVisible:s===':disabled'?disabled:false,
      closest:()=>null,getClientRects:()=>visible?[{}]:[],focus(){doc.activeElement=this;}};
  }
  const opener=node(),first=node(),last=node(),disabled=node({disabled:true}),hidden=node({visible:false}),outside=node(),modal=node(),overlay=node(),canvas=node();
  modal.querySelectorAll=()=>[first,disabled,hidden,last];modal.contains=el=>[modal,first,disabled,hidden,last].includes(el);modal.animate=()=>({cancel(){}});
  const state={...timer,document:doc,modalType:null,pauseForModal:false,heldScoreboard:false,scoreboardPinned:false,screen:'battle',world:{player:{}},
    renderTime:0,pressed:new Set(['w']),canvas,syncMatchPause(){},getComputedStyle:()=>({visibility:'visible'}),escape:String,
    $:s=>s==='#modal'?modal:s==='#overlay'?overlay:null};
  doc.activeElement=opener;
  runInNewContext(section('// GAP-497: orig-ref X8',"$('#overlay').addEventListener('pointerdown'"),state);
  const tab=(shiftKey=false)=>{let prevented=false;state.trapModalTab({shiftKey,preventDefault(){prevented=true;}});return prevented;};
  return {state,timer,doc,handlers,opener,first,last,outside,modal,overlay,tab};
}

test('GAP-497 focus entry, both Tab boundaries, focusin containment, 180ms leaving and focus restoration',()=>{
  const h=modalHarness(),{state,doc,modal,overlay,opener,first,last,outside}=h;
  state.showModal('settings','',{title:'设置',pause:true});
  assert.equal(modal.tabIndex,-1);assert.equal(doc.activeElement,modal);assert.equal(overlay.hidden,false);assert.equal(state.pressed.size,0);
  assert.equal(h.tab(),true);assert.equal(doc.activeElement,first);
  assert.equal(h.tab(),false,'interior Tab may use native navigation');
  last.focus();assert.equal(h.tab(),true);assert.equal(doc.activeElement,first);
  assert.equal(h.tab(true),true);assert.equal(doc.activeElement,last);
  outside.focus();h.handlers.focusin({target:outside});assert.equal(doc.activeElement,modal);
  state.closeModal();assert.equal(state.modalType,null);assert.equal(overlay.inert,true);assert.equal(modal.classList.contains('is-leaving'),true);
  h.timer.advance(179);assert.equal(overlay.hidden,false);assert.notEqual(doc.activeElement,opener);
  h.timer.advance(1);assert.equal(overlay.hidden,true);assert.equal(overlay.inert,false);assert.equal(doc.activeElement,opener);
});

test('GAP-497 replacing or reopening a modal cancels obsolete leave timer and preserves outer opener',()=>{
  const h=modalHarness(),{state,doc,modal,opener,overlay}=h;
  state.showModal('settings','',{pause:true});state.showModal('quit','',{pause:true});
  state.closeModal();h.timer.advance(90);state.showModal('help','');
  h.timer.advance(180);assert.equal(overlay.hidden,false);assert.equal(doc.activeElement,modal);
  state.closeModal({immediate:true});assert.equal(overlay.hidden,true);assert.equal(doc.activeElement,opener);
});

function shopHarness(){
  const items=[{id:'boots',name:'鞋',price:250,category:'boots',description:'鞋'},{id:'armor',name:'甲',price:1000,category:'defense',description:'甲'},{id:'blade',name:'剑',price:600,category:'attack',description:'剑'}];
  const player={heroId:'fighter',items:['boots','armor',null,null,null,null],gold:1500,autoBuy:true};
  const buttons=[],nodes=new Map(),calls=[];
  function node(){return {innerHTML:'',textContent:'',hidden:false,disabled:false,handlers:{},dataset:{},addEventListener(k,fn){this.handlers[k]=fn;}};}
  for(const id of ['#modal','#shop-categories','#shop-grid','#shop-prog','#item-detail','#shop-inventory','#shop-balance','#item-price','.dt-save','#buy-item','#sell-item','#sell-warning'])nodes.set(id,node());
  for(let i=0;i<6;i++){const b=node();b.dataset.sell=String(i);buttons.push(b);}
  const lookup=id=>items.find(i=>i.id===id);
  const state={world:{player,paused:false,winner:null},modalType:'shop',shopCategory:'全部',shopItemId:'blade',ITEMS:items,settings:{autoBuy:true},document:{activeElement:null},
    getHero:()=>({build:['boots','blade']}),getItem:lookup,escape:String,iconSVG:()=>'<svg></svg>',audio:{play(){}},
    buildSteps:()=>[{item:items[0],done:true,number:1},{item:items[2],next:true,number:2}],
    shopOffer:(p,item)=>({price:item.price,ratio:Math.min(1,p.gold/item.price),reason:p.gold<item.price?'还差金币':''}),
    shopCard:()=>({owned:false,status:'可购买',use:'',price:600}),
    $:s=>s==='#buy-item'&&!nodes.get('#item-detail').innerHTML.includes('id="buy-item"')?null:s==='#sell-item'&&!nodes.get('#item-detail').innerHTML.includes('id="sell-item"')?null:nodes.get(s),
    $$:s=>s==='[data-sell]'?buttons:[],notify(){},saveSettings(){calls.push('save');},updateHUD(){},
    command(c){calls.push({...c});if(c.type==='sell'){const item=lookup(player.items[c.slot]);player.items[c.slot]=null;player.gold+=Math.floor(item.price*.6);if(item.id==='boots')player.autoBuy=false;}
      else if(c.type==='purchase'){player.gold-=lookup(c.itemId).price;}return {ok:true,message:'ok'};}};
  runInNewContext(section("let shopInventoryKey=","$('#gold-chip').addEventListener('click',openShop)"),state);
  state.renderShop();return {state,player,calls,nodes,buttons};
}

test('GAP-499 inventory selection is non-destructive; explicit sale shows exact refund and recommendation warning',()=>{
  const h=shopHarness(),{state,player,calls,nodes,buttons}=h;
  buttons[0].handlers.click();assert.equal(player.items[0],'boots');assert.deepEqual(calls,[]);
  assert.match(nodes.get('#shop-inventory').innerHTML,/data-sell="0"[^>]*aria-pressed="true"/);
  assert.match(nodes.get('#item-detail').innerHTML,/class="secondary danger"[^>]*>出售 \+150/);
  assert.equal(nodes.get('#sell-warning').hidden,false);assert.equal(state.purchaseSelectedShopItem(),false);
  nodes.get('#sell-item').handlers.click();assert.equal(player.items[0],null);assert.equal(player.autoBuy,false);assert.equal(state.settings.autoBuy,false);
  assert.equal(calls[0].type,'sell');assert.equal(calls[0].slot,0);assert.equal(calls[1],'save');
  player.autoBuy=true;buttons[1].handlers.click();assert.equal(nodes.get('#sell-warning').hidden,true);
  player.items[1]='blade';assert.equal(state.sellSelectedShopItem(),false,'stale slot selection must never sell its replacement');
  assert.equal(player.items[1],'blade');assert.equal(calls.filter(c=>c.type==='sell').length,1);
});

test('GAP-499 non-recommended sale preserves auto-buy and a disabled recommendation has no warning',()=>{
  const {player,state,nodes,buttons}=shopHarness();
  buttons[1].handlers.click();assert.equal(nodes.get('#sell-warning').hidden,true);assert.equal(state.sellSelectedShopItem(),true);
  assert.equal(player.autoBuy,true);assert.equal(state.settings.autoBuy,true);
  player.autoBuy=false;buttons[0].handlers.click();assert.equal(nodes.get('#sell-warning').hidden,true);
});

test('GAP-500 keyboard purchase routes Enter and NumpadEnter only to buy selection, and preserves native control activation',()=>{
  const {state,calls,key}=keyHarness();state.modalType='shop';
  assert.equal(key('Enter'),true);assert.equal(key('Enter',{code:'NumpadEnter'}),true);
  for(const opts of [{repeat:true},{ctrlKey:true},{shiftKey:true},{altKey:true},{metaKey:true},{editable:true},{button:'category'}])key('Enter',opts);
  assert.deepEqual(calls,['purchase','purchase']);
  state.shopSellSelection={slot:0,id:'boots'};key('Enter');assert.equal(calls.length,2);
  state.modalType='settings';key('Enter');assert.equal(calls.length,2);
});

test('GAP-500 shared purchase handler gates paused/winner/insufficient gold/sell selection and renders Enter key cap',()=>{
  const {state,player,calls,nodes,buttons}=shopHarness();
  assert.match(nodes.get('#item-detail').innerHTML,/aria-keyshortcuts="Enter"/);
  assert.match(nodes.get('#buy-item').innerHTML,/<kbd>回车<\/kbd>/);
  state.world.paused=true;assert.equal(state.purchaseSelectedShopItem(),false);state.world.paused=false;
  state.world.winner='blue';assert.equal(state.purchaseSelectedShopItem(),false);state.world.winner=null;
  player.gold=1;assert.equal(state.purchaseSelectedShopItem(),false);player.gold=1500;
  buttons[0].handlers.click();assert.equal(state.purchaseSelectedShopItem(),false);
  assert.deepEqual(calls,[]);
  const h=shopHarness();assert.equal(h.state.purchaseSelectedShopItem(),true);assert.equal(h.calls[0].itemId,'blade');
});

function bannerHarness(){
  let html='',banner=null;
  const timer=clock(),wrap={hidden:true,get innerHTML(){return html;},
    set innerHTML(value){html=value;banner=value?{id:'announce-banner',classList:classes(),style:{}}:null;},
    querySelector:()=>banner},hud={classList:classes()},kill={hidden:true,dataset:{}},kbText={textContent:'敌方王昭君 击杀了你'};
  const player={id:1},world={player,events:[],getEntity:id=>({id,name:id===2?'王昭君':'程咬金'})},audioInputs=[];
  const state={...timer,world,screen:'battle',battle:{dataset:{}},announceBannerTimer:null,announceBannerOutTimer:null,activeAnnounce:null,fallbackKillPending:null,
    bannerTierTiming,markBannerOut,mergeKillBannerDeath,
    ANNOUNCE_BANNERS:{},ANNOUNCE_VOICE_DELAY_SEC:0,ensureAnnounceBannerWrap:()=>wrap,escape:String,extractActorName:s=>String(s).startsWith('王昭君')?'王昭君':String(s).startsWith('程咬金')?'程咬金':'',
    buildAnnounceBannerSpec:e=>({key:e.key,title:e.key,tone:'ally',tier:e.tier??2,priority:e.priority??20,subHTML:''}),
    $:s=>({'#hud':hud,'#announce-banner-wrap':wrap,'#kill-banner':kill,'#kb-text':kbText}[s]),
    audio:{voice:{stop(){}}},planAnnounceBatch:(entries)=>{audioInputs.push(entries.map(e=>e.key));return {interrupt:false,plays:[],slots:[]};}};
  runInNewContext(section('let announceSlots=[];','function shakeStrengthForPos('),state);
  const pending=()=>JSON.parse(runInNewContext('JSON.stringify(pendingVisualAnnounces.map(b=>b.key))',state));
  const push=(key,priority,tier,time=1)=>state.showAnnounceBanner({key,priority,tier,time,team:'blue',text:key});
  return {state,timer,wrap,kill,kbText,pending,push,audioInputs};
}

test('GAP-551 pairs exact preceding same-time kill only; sticky death merges with duplicate announce while unrelated event remains distinct',()=>{
  const h=bannerHarness(),{state,kill,kbText,wrap}=h;
  const k={type:'kill',id:10,time:2,killerId:2,victimId:1,team:'red',firstBlood:false};
  const e={type:'announce',id:11,time:2,key:'double_kill',team:'red',text:'王昭君 · 双杀',priority:70,tier:3};
  state.world.events=[k,e];assert.equal(state.pairedAnnounceKill(state.world,e),k);
  for(const change of [{victimId:99},{killerId:3},{time:3},{key:'tower_destroyed'},{team:'blue'}])assert.equal(state.pairedAnnounceKill(state.world,{...e,...change}),null);
  state.battle.dataset.deathBanner='1';kill.hidden=false;kill.dataset.killEventId='10';
  assert.equal(state.showAnnounceBanner(e,k),true);assert.equal(wrap.hidden,true);assert.match(kbText.textContent,/double_kill$/);
  assert.equal(state.showAnnounceBanner({...e,id:12,text:'王昭君 双杀'},k),false,'duplicate announce for same kill is absorbed');
  assert.equal(kbText.textContent.match(/double_kill/g).length,1);
  const other={...e,id:14,time:4};const k2={...k,id:13,time:4};
  assert.equal(state.showAnnounceBanner(other,k2),true,'a different kill is not deduplicated');assert.equal(wrap.hidden,false);
});

test('GAP-552 four pending visual slots evict lowest tier, replay after dwell, and terminal clears queue',()=>{
  const h=bannerHarness(),{state,timer,pending,push}=h;
  push('ace',90,4);push('weak',10,1);push('medium',40,2);push('double_kill',70,3);push('triple_kill',75,3);push('tower',45,2);
  assert.equal(state.activeAnnounce.key,'ace');assert.deepEqual(pending(),['medium','double_kill','triple_kill','tower']);
  const fading=()=>h.wrap.querySelector()?.classList.contains('is-out');
  timer.advance(2999);assert.equal(state.activeAnnounce.key,'ace');assert.equal(fading(),false);
  timer.advance(1);assert.equal(fading(),true);assert.equal(h.wrap.querySelector().style.animationDuration,'240ms');
  timer.advance(239);assert.equal(state.activeAnnounce.key,'ace');
  timer.advance(1);assert.equal(state.activeAnnounce.key,'triple_kill');
  timer.advance(2639);assert.equal(state.activeAnnounce.key,'triple_kill');assert.equal(fading(),true);
  timer.advance(1);assert.equal(state.activeAnnounce.key,'double_kill');
  assert.equal(push('victory',100,4),true);assert.deepEqual(pending(),['victory']);
  timer.advance(1599);assert.equal(state.activeAnnounce.key,'double_kill');assert.equal(fading(),false);
  timer.advance(1);assert.equal(fading(),true);
  timer.advance(239);assert.equal(state.activeAnnounce.key,'double_kill');
  timer.advance(1);assert.equal(state.activeAnnounce.key,'victory');assert.deepEqual(pending(),[]);
  timer.advance(2999);assert.equal(fading(),false);
  timer.advance(1);assert.equal(fading(),true);
  timer.advance(239);assert.equal(h.wrap.hidden,false);
  timer.advance(1);assert.equal(state.activeAnnounce,null);assert.equal(h.wrap.hidden,true);
});

test('GAP-552 visual batching keeps all audio entries and queues lower priorities without replaying audio on dequeue',()=>{
  const h=bannerHarness(),{state,timer,audioInputs,pending}=h;
  const batch=[{event:{key:'double_kill',priority:70,tier:3,time:4},prio:70},{event:{key:'penta_kill',priority:85,tier:4,time:4},prio:85}];
  state.playAnnounceBatch(batch);assert.equal(state.activeAnnounce.key,'penta_kill');assert.deepEqual(pending(),['double_kill']);
  assert.deepEqual(JSON.parse(JSON.stringify(audioInputs)),[['double_kill','penta_kill']]);
  timer.advance(3239);assert.equal(state.activeAnnounce.key,'penta_kill');
  assert.equal(h.wrap.querySelector().classList.contains('is-out'),true);
  timer.advance(1);assert.equal(state.activeAnnounce.key,'double_kill');assert.equal(audioInputs.length,1);
  state.clearAnnounceBanner();assert.deepEqual(pending(),[]);assert.equal(state.activeAnnounce,null);assert.equal(h.wrap.hidden,true);
  timer.advance(500);assert.equal(h.wrap.hidden,true);
});
