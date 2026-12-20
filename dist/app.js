import { HEROES, ITEMS, MAP, World } from './sim.js';
import { installMatchHud, bannerTierTiming, killBannerTier, mergeKillBannerDeath, markBannerOut, resetBannerOut, SAVE_SLOTS, readSaveSlot, writeSaveSlot, loadSaveSlot, deleteSaveSlot } from './hud.js';
import { canFullscreen, DisplayPerformance, enterGameDisplay, normalizeScreenOrientation, resolveDisplayTier } from './display.js';
import { makeHostPacing } from './coop-host-pacing.js';
import { makeRoomDisplay } from './coop-game-display.js';
import { Renderer } from './render.js';
import { CAMERA_DISTANCE_ORDER, normalizeCameraDistance, Renderer3D, HeroStage, webgl2Available, scheduleHeroPortraits } from './render3d.js';
import { enableBattleAnimations } from './models3d.js';
import { drawMinimap, miniToMap, createMinimapPeek, viewedLane } from './minimap.js';
import { portraitSVG, portraitURL, iconSVG, enableHeroShowcase } from './portraits.js';
import { GameAudio, skillSoundName, planAnnounceBatch, scheduleAnnounces, ANNOUNCE_MAX_PER_BATCH, ANNOUNCE_MAX_WAIT_SEC, ANNOUNCE_VOICE_DELAY_SEC } from './audio.js';
import { pickEntityAt, nearestAimTarget, pointerPan, minimapMoveCommand, discardCoopGestures } from './controls.js';
import { createJoystick, bindPress } from './touch.js';
import { autoBuyModel, skillManaState, buildSteps, shopCard, shopOffer, quickPurchase, renderCombatRecord, primaryOffenseStat, objectiveText, waveCountdown, deathLines, respawnRingProgress, feedObjectiveModel, scoreboardRowState, refreshScoreboard, localTowerName, killBanner, healthBarModel, stepHealthTrail, objectiveTarget, guideArrowModel, isAimCancelDrag, aimCancelState, TOAST_LEAVE_MS, TOAST_ICONS, pushToast, removeToast, buffModel, buffTooltip, LEVEL_UP_MS, NEW_ITEM_MS, xpTooltip, itemTooltip, levelUpTriggered, newItemSlots, autoBuyNote, statsTooltip, hudState } from './hud.js';


// Keep the HUD in the bundled entry, including standalone deployments.
installMatchHud(document, () => window.__starfall, portraitURL);

// Only the dedicated same-origin room iframe opts in; the normal entry is unchanged.
const coopBridge = (() => {
  if (!window.parent || window.parent === window || typeof location === 'undefined' ||
      new URLSearchParams(location.search).get('coop') !== '1') return null;
  try { return window.parent.__starfallCoopBridge || null; } catch { return null; }
})();
let coopStarting = false;
// Present only in a formal host's embedded battle, never in guest or solo.
let hostPacing=null, hostInterval=null, hostWasSuspended=false;
function syncHostInputEpoch(suspended,force=false){
  if(!coopBridge)return;
  suspended=!!suspended;
  if(force||suspended!==hostWasSuspended){
    // Keyboard events can still reach the room during a reconnect notice.
    // Purge held state on BOTH edges, never on an initial ready notification.
    if(typeof discardCoopGestures==='function')discardCoopGestures();
    pressed.clear();if(typeof joystick!=='undefined')joystick?.reset();autoAttackHeld=false;
    if(typeof aimSlot!=='undefined'){aimSlot=null;aimDragging=aimCancel=flashAim=false;syncAimCancel();}
    hostPacing?.resetSends();
    hostPacing?.sampleVector(null,true);
    hostWasSuspended=suspended;
  }else if(suspended){hostPacing?.sampleVector(null,true);}
}
function stopHostTimer(){if(hostInterval!==null)clearInterval(hostInterval);hostInterval=null;hostPacing?.resetClock();}
function startHostTimer(){
  if(coopBridge?.role!=='host'||screen!=='battle'||!world||hostInterval!==null)return;
  hostPacing??=makeHostPacing();
  coopBridge.observeSnapshotSend?.(ms=>{
    if(!frozen&&!document.hidden&&!coopBridge.inputSuspended)hostPacing.noteSend(ms);
    else hostPacing.resetSends();
  });
  const pulse=()=>{
    if(screen!=='battle'||!world||frozen){hostPacing.resetClock();return;}
    syncHostInputEpoch(coopBridge.inputSuspended);
    hostPacing.pulse(performance.now(),seconds=>coopBridge.advance(seconds,()=>{
      hostPacing.step();
      const blocked=modalType||document.hidden||world.paused||world.winner||
        coopBridge.inputSuspended||battleState().inputBlocked||!$('#match-loading').hidden;
      coopBridge.setInput(hostPacing.sampleVector(blocked?{x:0,y:0}:moveVector(),blocked));
      if(!blocked&&(pressed.has(' ')||autoAttackHeld)&&world.time-lastAutoBuy>.25){basicAttack();lastAutoBuy=world.time;}
      renderer?.snapshot?.(world);
    }));
  };
  pulse();hostInterval=setInterval(pulse,12);
}
window.addEventListener('pagehide',stopHostTimer);
window.addEventListener('pageshow',e=>{if(e.persisted)startHostTimer();});

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const escape = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clamp = (x,a,b) => Math.max(a,Math.min(b,x));
const fmt = n => {const t=Math.max(0,Math.floor(n));return `${String(Math.floor(t/60)).padStart(2,'0')}:${String(t%60).padStart(2,'0')}`;};
const getHero = id => HEROES.find(h=>h.id===id) || HEROES[0];
const getItem = id => ITEMS.find(i=>i.id===id);
// Entries follow World._cast slot order (Q, E, R).
const skillDisplay = {
  fighter: [['axe','爆发'], ['dash','位移'], ['spin','大招']],
  tank: [['dash','位移'], ['shield','护盾'], ['impact','大招']],
  mage: [['wave','音波'], ['pull','聚敌'], ['chord','大招']],
  marksman: [['bow','重箭'], ['dash','位移'], ['volley','大招']],
  assassin: [['dash','位移'], ['fan','飞匕'], ['dagger','大招']]
};
const lanes = {top:'上路',mid:'中路',bot:'下路',jungle:'打野'};
const selectionLane = lane => lanes[typeof coopBridge!=='undefined'&&coopBridge?.team==='red'?viewedLane(lane,'red'):lane] || '';
const storage = {read(key,fallback){try{const v=JSON.parse(localStorage.getItem(key));return v ?? fallback;}catch{return fallback;}},write(key,v){try{localStorage.setItem(key,JSON.stringify(v));}catch{}}};
const DEFAULT_SETTINGS = {masterVolume:.8,sfxVolume:.9,musicVolume:.5,music:true,muted:false,quality:'high',showFps:false,cameraShake:true,cameraDistance:'medium',autoBuy:true,tutorial:true,objectiveHints:true};
const validVolume = (value,fallback) => typeof value==='number'&&Number.isFinite(value)?clamp(value,0,1):fallback;
// The solo settings slice can run without the optional room bridge.
const SETTINGS_KEY = typeof coopBridge !== 'undefined' && coopBridge ? 'sf-rebuild-settings-coop' : 'sf-rebuild-settings';
// On this device, the standalone page and its same-origin room iframe share screen preference.
const ORIENTATION_KEY = 'sf-rebuild-orientation';
const rawSaved = storage.read(SETTINGS_KEY,{});
const saved = rawSaved && typeof rawSaved==='object' && !Array.isArray(rawSaved) ? rawSaved : {};
const cameraPreset = typeof normalizeCameraDistance === 'function' ? normalizeCameraDistance : () => DEFAULT_SETTINGS.cameraDistance;
// Unversioned settings and match slots used distances 22 / 27.5 / 35.
// Preserve the closest physical view once; the new medium (35) must survive reloads.
const CAMERA_DISTANCE_VERSION = 2;
function readCameraDistance(values){
  const {cameraDistance:value,cameraDistanceVersion:version}=values;
  if(version==null){
    if(value==='far')return 'medium';
    if(value==='medium'||value==='near')return 'near';
  }
  return cameraPreset(value);
}
const settings = {
  screenOrientation:normalizeScreenOrientation(storage.read(ORIENTATION_KEY)),
  cameraDistance:readCameraDistance(saved),cameraDistanceVersion:CAMERA_DISTANCE_VERSION,
  masterVolume:saved.masterVolume!==undefined?validVolume(saved.masterVolume,DEFAULT_SETTINGS.masterVolume):validVolume(saved.volume,DEFAULT_SETTINGS.masterVolume),
  sfxVolume:validVolume(saved.sfxVolume,DEFAULT_SETTINGS.sfxVolume),
  musicVolume:validVolume(saved.musicVolume,DEFAULT_SETTINGS.musicVolume),
  music:typeof saved.music==='boolean'?saved.music:DEFAULT_SETTINGS.music,
  muted:typeof saved.muted==='boolean'?saved.muted:DEFAULT_SETTINGS.muted,
  quality:['high','medium','low'].includes(saved.quality)?saved.quality:DEFAULT_SETTINGS.quality,
  showFps:typeof saved.showFps==='boolean'?saved.showFps:DEFAULT_SETTINGS.showFps,
  cameraShake:typeof saved.cameraShake==='boolean'?saved.cameraShake:DEFAULT_SETTINGS.cameraShake,
  autoBuy:saved.autoBuy!==false,
  tutorial:saved.tutorial!==false,
  objectiveHints:saved.objectiveHints!==false
};
const audio = new GameAudio();
audio.setVolumes({master:settings.masterVolume,sfx:settings.sfxVolume,music:settings.musicVolume});audio.setMuted(settings.muted);audio.setMusic(settings.music);
let musicReturnTimer=null;
function clearMusicReturnTimer(){clearTimeout(musicReturnTimer);musicReturnTimer=null;}
const unlockAudio=()=>{if(!window.__starfallMobileRoom)audio.unlock();};
window.addEventListener('pointerdown',unlockAudio,{passive:true,capture:true});
window.addEventListener('touchend',unlockAudio,{passive:true,capture:true});
window.addEventListener('keydown',unlockAudio,{passive:true,capture:true});
const query = new URLSearchParams(location.search);
const battleMsaaOverride = query.get('aa') === '0' ? 0 : undefined;
let soloColdLoading = false, screenRevision = 0;
let screen='home', selectedHero='fighter', detailSkill=0, difficulty='normal', world=null, renderer=null, heroStage=null, heroStageFailed=false;
let modalType=null, pauseForModal=false, heldScoreboard=false, scoreboardPinned=false, aimSlot=null, aimCancel=false, flashAim=false;
let pausedMatch=null, guideWasEdge=false, aimDragging=false;
let pointer={x:0,y:0}, pointerSeen=false, lastPointerType='mouse', pressed=new Set(), joystickVector={x:0,y:0}, joystick=null;
let lastFrame=performance.now(), accumulator=0, hudTime=0, lastEventId=0, resultShown=false, lastAutoBuy=0;
let displayPerformance=null,battleDisplayDirty=false,battleScaleDirty=false;
let battleLayoutDirty=false,viewportResizePending=false;
let lastBoard=0, tutorialStep=0, tutorialStart=null, autoAttackHeld=false,lastSoundEffect=0,renderTime=0;
let shopCategory='全部',shopItemId=ITEMS[0]?.id, lastShopBalance=-1, announceTimer, bannerTimer, announceBannerTimer=null, announceBannerOutTimer=null, activeAnnounce=null, peek=null, frozen=false;
const delayedShakes = [];
let shakeTime = 0;
let lastBattleDraw=null;
const portraits = Object.fromEntries(HEROES.map(h=>[h.id,portraitURL(h.id)]));
let portraits3DAttempted = false, resumePortraitWarmup=null;
function ensurePortraits3D(){
  if(resumePortraitWarmup&&screen!=='battle'){
    const resume=resumePortraitWarmup;
    resumePortraitWarmup=null;
    resume();
  }
  if(portraits3DAttempted||query.get('renderer')==='2d')return;
  portraits3DAttempted=true;
  // Draw one bust at a time, after a natural paint opportunity. The click
  // handler can expose the roster and start button without synchronously
  // reading back and encoding every 3D card. Keep the same art when it arrives.
  const deferBust = draw => {
    const blocked=()=>document.hidden||soloColdLoading||!$('#loading').hidden||!$('#match-loading').hidden;
    const schedule=()=>nextLoadingFrame().then(()=>{
      const idle=()=>{
        if(blocked()){setTimeout(schedule,120);return;}
        // Do not move an entry hitch into a live match. On a quick start,
        // keep the same-source SVG until selection is visited again.
        if(screen==='battle'){resumePortraitWarmup=schedule;return;}
        draw();
      };
      if(window.scheduler?.postTask)window.scheduler.postTask(idle,{priority:'background'});
      else setTimeout(idle,60);
    });
    // Keep a quick room/selection handoff ahead of decorative GL readbacks.
    // No wait is imposed on either selection or the start button (also on
    // devices without scheduler.postTask).
    setTimeout(schedule,600);
  };
  scheduleHeroPortraits(HEROES.map(h=>h.id), {
    size:192, requestIdle:deferBust,
    onPortrait(id,url){
      portraits[id]=url;
      for(const image of $$('.starfall-portrait[data-portrait-hero="'+id+'"]'))image.src=url;
    },
  });
}
const portrait = (id,cls='') => { ensurePortraits3D(); return `<img class="${cls} starfall-portrait" data-portrait-hero="${id}" src="${portraits[id]}" alt="${escape(getHero(id).name)}" draggable="false">`; };

const battle = $('#battle'), overlayCanvas = $('#battle-overlay');
let canvas = $('#battlefield');

function syncObjectiveHints(){const hide=!settings.objectiveHints;$('#objective').hidden=hide;$('#hud').classList.toggle('no-objective',hide);}
// GAP-438 (orig-ref oG @1686300): both coach elements yield together.
// Keep their existing responsive positions and settings-driven hidden state.
function syncCoachYield(){
  const hud=$('#hud'),kill=$('#kill-banner'),announce=$('#announce-banner-wrap');
  const yielding=hud.classList.contains('has-kill-banner')||hud.classList.contains('has-announce-banner')||
    !!(kill&&!kill.hidden)||!!(announce&&!announce.hidden);
  for(const node of [$('#objective'),$('#tutorial')]){
    node.style.opacity=yielding?'0':'';
    node.inert=yielding;
  }
}
function installCoachYield(){
  const hud=$('#hud');
  const observer=new MutationObserver(records=>{
    if(records.some(({target})=>target===hud||target.id==='kill-banner'||target.id==='announce-banner-wrap'))syncCoachYield();
  });
  // r138's personal queue also changes banner visibility asynchronously.
  observer.observe(hud,{attributes:true,subtree:true,attributeFilter:['class','hidden']});
  syncCoachYield();
}
function saveSettings(){
  settings.cameraDistance=cameraPreset(settings.cameraDistance);
  renderer?.setCameraDistance?.(settings.cameraDistance);
  syncCameraDistanceUi();
  storage.write(SETTINGS_KEY,settings);audio.setVolumes({master:settings.masterVolume,sfx:settings.sfxVolume,music:settings.musicVolume});audio.setMuted(settings.muted);audio.setMusic(settings.music);$('#tutorial-toggle').checked=settings.tutorial;const st=$('#setting-tutorial');if(st)st.checked=settings.tutorial;$('#fps').hidden=!settings.showFps;renderer?.setCameraShake?.(settings.cameraShake);syncObjectiveHints();}
const cameraLabels={near:'近',medium:'中',far:'远'};
function syncCameraDistanceUi(){
  const button=$('#camera-zoom');
  if(!button)return;
  button.value=settings.cameraDistance;
  button.textContent=cameraLabels[button.value];
  button.setAttribute?.('aria-label','切换战场视角，当前'+button.textContent);
}
function cycleCameraDistance(){
  const order=CAMERA_DISTANCE_ORDER;
  chooseCameraDistance(order[(order.indexOf(settings.cameraDistance)+1)%order.length]);
  notify('视角：'+cameraLabels[settings.cameraDistance],'info',1200);
}
function chooseCameraDistance(preset){
  settings.cameraDistance=preset;
  saveSettings();
  clickSound();
}
// GAP-289 (orig-ref @1592772): toast announcements are assertive.
$('#toast')?.setAttribute?.('aria-live','assertive');
let toastList=[],toastSeq=0;const toastTimers=new Map();
function notify(message,kind='info',duration){
  if(!message)return;
  toastList=pushToast(toastList,{id:++toastSeq,text:String(message),kind},Date.now());
  if(duration)toastList.at(-1).expiresAt=Date.now()+duration;
  renderToasts();
}
function renderToasts(){
  const box=$('#toast'),live=new Set(toastList.map(t=>String(t.id)));
  for(const node of [...box.children])if(!live.has(node.dataset.id)&&!node.classList.contains('is-leave')){clearTimeout(toastTimers.get(node.dataset.id));toastTimers.delete(node.dataset.id);node.remove();}
  for(const t of toastList){
    let node=box.querySelector(`[data-id="${t.id}"]`);
    if(!node){
      node=document.createElement('div');node.dataset.id=String(t.id);
      node.innerHTML=`<span class="toast-ico"></span><span class="toast-text"></span>`;
      box.appendChild(node);
    }else box.appendChild(node);
    node.className=`toast-item is-${t.kind}`;
    node.querySelector('.toast-ico').textContent=TOAST_ICONS[t.kind];
    node.querySelector('.toast-text').textContent=t.text;
    if(t.again){node.classList.remove('is-again');void node.offsetWidth;node.classList.add('is-again');}
    clearTimeout(toastTimers.get(String(t.id)));
    toastTimers.set(String(t.id),setTimeout(()=>leaveToast(t.id),Math.max(0,t.expiresAt-Date.now())));
  }
}
function leaveToast(id){
  const node=$('#toast').querySelector(`[data-id="${id}"]`);
  toastList=removeToast(toastList,id);toastTimers.delete(String(id));
  if(!node)return;
  node.classList.add('is-leave');
  setTimeout(()=>node.remove(),TOAST_LEAVE_MS);
}
function announce(message){$('#announcement').textContent=message;$('#announcement').classList.add('show');clearTimeout(announceTimer);announceTimer=setTimeout(()=>$('#announcement').classList.remove('show'),2800);}
function clickSound(){audio.unlock();audio.play('ui');}
function battleState(){return hudState(world,screen==='battle');}
// Death blocks commands via hudState, but a held stick still owns its pointer.
function battleLocked(){
  return screen!=='battle'||!world?.player||!!world.paused||!!world.winner||
    (typeof coopBridge!=='undefined'&&!!coopBridge?.inputSuspended);
}
function syncBattleState(){
  const {isOver}=battleState();
  const locked=battleLocked();
  if(locked&&!battle.classList.contains('is-locked')){
    pressed.clear();joystick?.reset();autoAttackHeld=false;
    if(typeof hostPacing!=='undefined')hostPacing?.sampleVector(null,true); // peer loss: no step callback while disconnected
    aimSlot=null;aimDragging=aimCancel=flashAim=false;syncAimCancel();
    // CSS cannot cancel a skill drag that already owns pointer capture.
    for(const {btn,press} of skillPresses){
      const id=press.pointerId;
      if(id!==null&&btn.hasPointerCapture(id))btn.releasePointerCapture(id);
    }
    if(peek?.pointerId!=null)followHero();
    if(world){if(typeof coopBridge!=='undefined'&&coopBridge)coopBridge.setInput({x:0,y:0});else world.input={x:0,y:0};}
  }
  battle.classList.toggle('is-over',isOver);
  battle.classList.toggle('is-locked',locked);
  // GAP-367 (orig-ref @1781663): the two top-right actions also obey is-locked.
  // Keep the established death/held-stick policy and leave pause/settings usable.
  for(const id of ['scoreboard-button','fullscreen-button']){
    const button=battle.querySelector?.('#'+id);
    if(button){button.disabled=locked;button.inert=locked;}
  }
  if(screen==='battle'&&world)battle.dataset.matchState=world.winner?'finished':locked?'paused':'running';
}
function syncMatchPause(){
  if(typeof coopBridge!=='undefined'&&coopBridge){
    if(pauseForModal||document.hidden)coopBridge.setInput({x:0,y:0});
    syncBattleState();
    return;
  }
  const match=screen==='battle'?world:null;
  const shouldPause=match&&!match.winner&&(pauseForModal||document.hidden);
  // Only release a pause acquired here, and only after both reasons clear.
  let stateSynced=false;
  if(pausedMatch&&(pausedMatch!==match||!shouldPause)){
    if(pausedMatch===world){
      world.paused=false;renderTime=0;syncBattleState();
      // GAP-425: Sq.setPaused(false) resets the fixed-step remainder.
      if(typeof accumulator!=='undefined')accumulator=0;
      stateSynced=true;
    }else{
      pausedMatch.paused=false;
    }
    pausedMatch=null;
  }
  if(shouldPause&&!match.paused){
    world.paused=true;renderTime=0;syncBattleState();
    stateSynced=true;
    pausedMatch=match;
    interruptBattleSampling();
  }
  if(!stateSynced)syncBattleState();
}
function changeScreen(next){if(next!==screen)screenRevision++;if(next==='home'&&typeof coopBridge!=='undefined'&&coopBridge){coopBridge.leave?.();return;}clearMusicReturnTimer();if(next!=='battle'){if(typeof peek!=='undefined'&&peek?.pointerId!=null)followHero();resetDelayedShakes();interruptBattleSampling();audio.syncAreaSounds(null);audio.setTrack('menu');}screen=next;if(typeof syncMatchPause==='function')syncMatchPause();for(const id of ['home','selection','battle'])$('#'+id).hidden=id!==next;$('#stars').hidden=next==='battle';document.body.dataset.screen=next;if(next==='battle'&&renderer&&typeof resizeBattle==='function')resizeBattle(true);}
// GAP-497: orig-ref X8 @1394926. Preserve the outer opener across modal replacements.
let modalReturnFocus=null,modalLeavingTimer=null,modalLeavingAnimation=null;
function modalTabStops(modal){
  return [...modal.querySelectorAll('button,input,select,textarea,a[href],[tabindex],[contenteditable="true"]')]
    .filter(el=>el.tabIndex>=0&&!el.matches(':disabled')&&!el.closest('[hidden],[inert]')&&el.getClientRects().length>0&&getComputedStyle(el).visibility==='visible');
}
function trapModalTab(e){
  const modal=$('#modal'),stops=modalTabStops(modal),active=document.activeElement;
  const index=stops.indexOf(active);
  if(!stops.length||index<0||(e.shiftKey?index===0:index===stops.length-1)){
    e.preventDefault();(stops[e.shiftKey?stops.length-1:0]||modal).focus({preventScroll:true});
  }
}
function showModal(type,body,{title='',wide='',footer='',pause=false}={}){
  const replacing=!!modalType||modalLeavingTimer!==null;
  if(!replacing){const active=document.activeElement;modalReturnFocus=active?.matches?.(':focus-visible')?active:null;}
  clearTimeout(modalLeavingTimer);modalLeavingTimer=null;
  modalLeavingAnimation?.cancel();modalLeavingAnimation=null;
  const wasPausing=pauseForModal;
  modalType=type;heldScoreboard=false;scoreboardPinned=false;
  pauseForModal=!!(pause&&world&&!world.winner&&screen==='battle');
  if(wasPausing||pauseForModal){renderTime=0;syncMatchPause();}
  const modal=$('#modal'),overlay=$('#overlay');
  modal.className=`modal ${wide}`;modal.setAttribute('aria-label',title||'游戏对话框');modal.tabIndex=-1;
  modal.innerHTML=`${title?`<header class="modal-header"><h2>${escape(title)}</h2>${type==='shop'?'<span class="shop-balance" id="shop-balance"></span>':''}<button class="modal-close" aria-label="关闭" data-close>×</button></header>`:''}<div class="modal-body">${body}</div>${footer?`<footer class="modal-footer">${footer}</footer>`:''}`;
  overlay.hidden=false;overlay.inert=false;$('#modal [data-close]')?.addEventListener('click',closeModal);
  pressed.clear();modal.focus({preventScroll:true});
}
function closeModal({immediate=false}={}){
  if(!modalType&&modalLeavingTimer===null)return;
  if(!modalType&&!immediate)return;
  const wasPausing=pauseForModal,closingScreen=screen;
  pauseForModal=false;modalType=null;heldScoreboard=false;scoreboardPinned=false;
  if(wasPausing){renderTime=0;syncMatchPause();}
  pressed.clear();
  const modal=$('#modal'),overlay=$('#overlay');
  const finish=()=>{
    modalLeavingTimer=null;modalLeavingAnimation?.cancel();modalLeavingAnimation=null;
    overlay.hidden=true;overlay.inert=false;modal.classList.remove('is-leaving');modal.innerHTML='';
    const restore=modalReturnFocus;modalReturnFocus=null;
    if(document.hidden||screen!==closingScreen)return;
    if(restore?.isConnected&&!restore.matches(':disabled')&&!restore.closest('[hidden],[inert]')&&restore.getClientRects().length)restore.focus({preventScroll:true});
    else if(screen==='battle'&&!world?.winner)canvas.focus({preventScroll:true});
  };
  clearTimeout(modalLeavingTimer);modalLeavingAnimation?.cancel();modalLeavingAnimation=null;
  if(immediate){finish();return;}
  overlay.inert=true;modal.classList.add('is-leaving');
  modalLeavingAnimation=modal.animate?.([{opacity:1},{opacity:0}],{duration:180,fill:'forwards'})||null;
  modalLeavingTimer=setTimeout(finish,180);
}
document.addEventListener('focusin',e=>{
  const modal=$('#modal');
  if(modalType&&!modal.contains(e.target))modal.focus({preventScroll:true});
});
$('#overlay').addEventListener('pointerdown',e=>{if(e.target===$('#overlay')&&modalType!=='result')closeModal();});

function heroSelect(){
  // Submit before renderSelected constructs and links the showcase renderer.
  prepareBattle();
  changeScreen('selection');detailSkill=0;renderRoster();renderSelected();
}
function renderRoster(){
  $('#roster').innerHTML=HEROES.map(h=>`<button class="hero-card" data-hero="${h.id}" role="option" aria-selected="${h.id===selectedHero}" style="--hero:${h.color}"><span class="card-portrait">${portrait(h.id)}</span><span class="card-info"><strong>${escape(h.name)}<i class="card-role">${escape(h.role)}</i></strong><small>${escape(h.title)}</small><em><span>${selectionLane(h.lane)}</span></em><span class="difficulty-stars">${'★'.repeat(h.difficulty||1)}${'☆'.repeat(3-(h.difficulty||1))}</span></span></button>`).join('');
  $$('#roster button').forEach(btn=>btn.addEventListener('click',()=>{
    if(coopStarting)return;
    selectedHero=btn.dataset.hero;detailSkill=0;clickSound();renderRoster();renderSelected();
  }));
}
function setCoopHeroLock(locked){
  $$('#roster button,#hero-prev,#hero-next').forEach(button=>{button.disabled=locked;});
}
const SLOT_NAMES=['一技能','二技能','大招'];
function skillTags(s,label){
  const v=s.values||{},tags=[];
  tags.push(label);if(label!=='位移' && (v.dashSpeed||v.leapTime||v.vanish))tags.push('位移');if(v.slow)tags.push('减速');if(v.knockup||v.stun)tags.push('控制');if(v.shield&&label!=='护盾')tags.push('护盾');if(v.haste||v.asBonus)tags.push('加速');if(v.reduction)tags.push('减伤');
  tags.push({cone:'面前一片扇形',direction:'直线方向',position:'指定区域',self:'身边一圈',target:'指定敌方英雄'}[s.castType]||'');
  return tags.filter(Boolean);
}
const span=a=>Array.isArray(a)?(a[0]===a[a.length-1]?`${a[0]}`:`${a[0]}~${a[a.length-1]}`):`${a}`;
function skillNumbers(h,s){
  const v=s.values||{},parts=[],kind=(h.id==='tank' && s===h.skills[1]) || h.damageType==='magic'?'法术':'物理';
  if(v.damage){const ratio=v.adRatio?`(+${Math.round(v.adRatio*100)}%物攻)`:v.apRatio?`(+${Math.round(v.apRatio*100)}%法强)`:v.hpRatio&&!v.shield?`(+${Math.round(v.hpRatio*100)}%生命)`:'';parts.push(`造成 ${Array.isArray(v.damage)?v.damage.join('/'):v.damage}${ratio} 点${kind}伤害`);}
  if(v.shield)parts.push(`获得 ${Array.isArray(v.shield)?v.shield.join('/'):v.shield}(+${Math.round((v.hpRatio||0)*100)}%生命) 护盾，持续 ${v.duration} 秒`);
  if(v.slow)parts.push(`减速 ${Math.round(v.slow*100)}%${v.slowDur?`，持续 ${v.slowDur} 秒`:''}`);
  if(v.knockup)parts.push(`击飞 ${v.knockup} 秒`);if(v.asBonus)parts.push(`攻速提高 ${span(v.asBonus.map(value=>Math.round(value*100)))}%，持续 ${v.asDur} 秒`);
  if(v.haste)parts.push(`移速提高 ${Math.round(v.haste*100)}%，持续 ${v.hasteDur} 秒`);if(v.reduction)parts.push(`期间减伤 ${Math.round(v.reduction*100)}%`);
  return parts.join('，')+(parts.length?'。':'');
}
function radarSVG(values,labels){
  const n=values.length,pt=(i,r)=>{const a=-Math.PI/2+i*Math.PI*2/n;return `${(60+Math.cos(a)*r).toFixed(1)},${(60+Math.sin(a)*r).toFixed(1)}`;};
  const grid=[14,28,42].map(r=>`<polygon points="${values.map((_,i)=>pt(i,r)).join(' ')}" fill="none" stroke="#7f95c044"/>`).join('');
  return `<svg class="radar" viewBox="-14 -6 148 132" aria-hidden="true">${grid}${values.map((_,i)=>`<line x1="60" y1="60" x2="${pt(i,42).split(',')[0]}" y2="${pt(i,42).split(',')[1]}" stroke="#7f95c033"/>`).join('')}<polygon points="${values.map((v,i)=>pt(i,42*v/5)).join(' ')}" fill="#e7bd5540" stroke="#f1cf7a" stroke-width="1.5"/>${labels.map((t,i)=>{const [x,y]=pt(i,54).split(',');return `<text x="${x}" y="${y}" font-size="9.5" fill="#b9c8e2" text-anchor="middle" dominant-baseline="middle">${t}</text>`;}).join('')}</svg>`;
}
const contrastInk = hex => {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!m) return '#0b1224';
  const n = parseInt(m[1], 16);
  return (((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114) > 140 ? '#0b1224' : '#f8f4e8';
};
// Guidance is keyed by the local HEROES ids, independent of the selected skill tab.
const SELECTION_GUIDANCE = {
  tank: {
    roleBrief:'率先接敌、稳住战线，为身后的队友争取输出空间。',
    tip:'确认队友能跟上再进场。Q 或 R 击飞后用 E 护盾承压；连续普攻时利用第三击的减速留人。'
  },
  fighter: {
    roleBrief:'兼顾生存与近战伤害，适合在边路持续换血。',
    tip:'用 E 缩短距离，技能之间穿插普攻触发回复。R 期间可以减伤，但仍要避开敌塔的持续火力。'
  },
  mage: {
    roleBrief:'依赖法术射程与区域控制，在队友掩护下制造伤害。',
    tip:'先用 E 聚拢目标再放 R，Q 可穿过兵线。用连续命中触发三层被动的眩晕，并留足撤退距离。'
  },
  marksman: {
    roleBrief:'以远距离持续火力为主，需要安全的输出位置。',
    tip:'在安全距离连续命中以维持攻速层数；保留 E 拉开距离，翻跃后一击必暴。用 R 限制敌人的走位。'
  },
  assassin: {
    roleBrief:'游走寻找落单目标，擅长短时爆发而非正面抗伤。',
    tip:'先从野区积累等级优势，等敌人交出控制技能再切入。优先攻击低血量目标，击杀或助攻后利用刷新的 Q、E 转火。'
  }
};
function renderSelected(){
  const h=getHero(selectedHero),s=h.skills[detailSkill];$('#selection').style.setProperty('--hero',h.color);$('#selection').style.setProperty('--hero-ink',contrastInk(h.color));
  $('#stage-name').textContent=h.name;$('#stage-title').textContent=h.title;$('#stage-role').textContent=h.role;
  if(!heroStage&&!heroStageFailed){try{heroStage=new HeroStage($('#hero-stage-canvas'));enableHeroShowcase(heroStage);}catch(err){console.warn('hero stage falls back to 2D art',err);heroStageFailed=true;}}
  if(heroStage){heroStage.setHero(h.id);$('#hero-art').hidden=true;$('#hero-stage-canvas').hidden=false;}
  else{$('#hero-stage-canvas').hidden=true;$('#hero-art').hidden=false;$('#hero-art').innerHTML=portraitSVG(h.id,{idPrefix:'stage',full:false});}
  const ratings={tank:[5,2,2,4],fighter:[4,4,3,3],mage:[2,5,2,4],marksman:[2,5,3,2],assassin:[2,5,5,3]}[h.id],st=h.stats;
  const isPassive = detailSkill === 'passive';
  const guidance=SELECTION_GUIDANCE[h.id];
  const roleBrief=guidance?.roleBrief?`<p class="selection-role-brief"><strong>队伍职责：</strong>${escape(guidance.roleBrief)}</p>`:'';
  const heroTip=guidance?.tip?`<aside class="selection-hero-tip"><p><strong>实战建议：</strong>${escape(guidance.tip)}</p></aside>`:'';
  const description = isPassive
    ? `<h4>被动 · ${escape(h.passive.name)}</h4><p>${escape(h.passive.desc)}</p>`
    : `<h4>${escape(s.name)} <kbd>${s.key}</kbd> <em>${SLOT_NAMES[detailSkill]}</em></h4><div class="skill-tags">${skillTags(s,skillDisplay[h.id][detailSkill][1]).map(t=>`<i>${t}</i>`).join('')}</div><div class="skill-meta"><span>冷却 ${span(s.cooldowns||s.cooldown)} 秒</span><span>消耗 ${span(s.manaCosts||s.mana)}</span><span>${s.castType==='self'?'半径':'距离'} ${s.range} 米</span></div><p>${escape(s.description)}${skillNumbers(h,s)?'<br>'+escape(skillNumbers(h,s)):''}</p><p class="passive-line">被动 · ${escape(h.passive?.name||'')}</p>`;
  $('#hero-detail').innerHTML=`<div class="detail-eyebrow"><span>定位 <b class="role-tag">${escape(h.role)}</b></span><span>路线 <b>${selectionLane(h.lane)}</b></span><span><b>${h.attackType==='ranged'?'远程':'近战'}</b></span><span class="detail-stars">难度 ${'★'.repeat(h.difficulty||1)}${'☆'.repeat(3-(h.difficulty||1))}</span></div><p class="hero-description">${escape(h.description)}</p>${roleBrief}<h4 class="detail-h">技能</h4><div class="detail-skills">${h.skills.map((k,i)=>`<button class="detail-skill ${i===detailSkill?'selected':''}" data-detail-skill="${i}" aria-pressed="${i===detailSkill}" aria-label="${escape(k.name)}">${iconSVG(skillDisplay[h.id][i][0],{color:h.color})}<kbd>${k.key||['Q','E','R'][i]}</kbd></button>`).join('')}<button type="button" class="detail-skill passive ${isPassive?'selected':''}" data-detail-skill="passive" aria-pressed="${isPassive}" aria-label="被动：${escape(h.passive.name)}" title="被动：${escape(h.passive.name)}">${iconSVG('magic',{color:'#e7bd55'})}<kbd>被动</kbd></button><span class="detail-skill mini" title="闪现">${iconSVG('flash',{color:'#ffe09a'})}</span><span class="detail-skill mini" title="疗伤">${iconSVG('heal',{color:'#a0eab4'})}</span></div><div class="skill-description">${description}</div>${heroTip}<h4 class="detail-h">能力</h4><div class="ability">${radarSVG(ratings,['生存','输出','机动','控制'])}<div class="stat-grid"><span>生命<b>${st.hp}</b></span><span>法力<b>${st.mp}</b></span><span>物攻<b>${st.ad}</b></span><span>攻速<b>${st.attackSpeed.toFixed(2)}</b></span><span>护甲<b>${st.armor}</b></span><span>魔抗<b>${st.mr}</b></span><span>移速<b>${st.speed.toFixed(1)}</b></span><span>射程<b>${st.range.toFixed(1)}</b></span></div></div><p class="selection-note">2 级解锁二技能 · 4 级解锁大招 · 摧毁任意一路高地塔即可进攻敌方水晶。</p>`;
  $$('[data-detail-skill]').forEach(btn=>btn.addEventListener('click',()=>{
    const slot=btn.dataset.detailSkill;
    detailSkill=slot==='passive'?slot:Number(slot);
    clickSound();renderSelected();
    if(h.id==='fighter')heroStage?.play(slot==='passive'?'attack':detailSkill);
  }));
}
function cycleHero(step){if(coopStarting)return;const i=HEROES.findIndex(h=>h.id===selectedHero);selectedHero=HEROES[(i+step+HEROES.length)%HEROES.length].id;detailSkill=0;renderRoster();renderSelected();audio.play('ui');}
$('#hero-prev').addEventListener('click',()=>cycleHero(-1));$('#hero-next').addEventListener('click',()=>cycleHero(1));
const appRoot = $('#app');
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
$('#ios-hint').hidden = !isIOS || matchMedia('(display-mode: standalone)').matches;
// Mobile navigation unloads the active fullscreen document. Keep the home
// document as the fullscreen owner while its same-origin lobby takes over.
const duoLink = $('#dual-mode');
duoLink?.addEventListener('click', event => {
  const mobile = isIOS || /Android/.test(navigator.userAgent) || navigator.userAgentData?.mobile;
  if (!mobile || !event.isTrusted || event.defaultPrevented || event.button!==0 ||
      event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
      duoLink.hidden || !canFullscreen(document.documentElement)) return;
  const inherited = document.fullscreenElement === appRoot;
  if(document.fullscreenElement && !inherited && document.fullscreenElement !== document.documentElement)return;
  event.preventDefault();
  // Returning from a fullscreen solo draft can leave #app in the top layer.
  // Mount within that owner rather than hiding it and obscuring its sibling.
  const display = makeRoomDisplay(inherited ? appRoot : document.documentElement);
  display.gesture(preferredScreenOrientation());
  const room = document.createElement('iframe');
  room.id = 'mobile-duo-shell';
  room.title = '星陨战纪双人联机';
  room.allow = 'fullscreen; autoplay';
  const parkedChildren = inherited ? [...appRoot.children].map(node=>[node,node.inert]) : [];
  const close = owner => {
    if (owner !== room) return;
    display.dispose({keepFullscreen:inherited});
    room.remove();
    for(const [node,inert] of parkedChildren)node.inert=inert;
    if(!inherited)appRoot.hidden = false;
    delete window.__starfallMobileRoom;
    onVisibilityChange();
    duoLink.focus();
  };
  window.__starfallMobileRoom = Object.freeze({ display: owner => owner === room ? display : null, close });
  room.src = duoLink.href;
  for(const [node] of parkedChildren)node.inert=true;
  if(!inherited)appRoot.hidden = true;
  (inherited ? appRoot : document.body).append(room);
  onVisibilityChange();
});
// The fullscreen request must run synchronously in the actual entry gesture
// (not after cooperative signaling, hero confirmation or the loading panel).
let entryDisplay,displayGeneration=0;
const roomDisplayFrame=coopBridge?window.frameElement:null;
function preferredScreenOrientation(){
  return settings.screenOrientation=normalizeScreenOrientation(storage.read(ORIENTATION_KEY,settings.screenOrientation));
}
function showRotationFallback(preferred){
  if(!matchMedia('(orientation: '+preferred+')').matches)
    notify('请将设备转为'+(preferred==='portrait'?'竖屏':'横屏')+'游玩','warn');
}
function presentGameDisplay(preferred){
  const generation=++displayGeneration;
  const current=()=>generation===displayGeneration&&!document.hidden&&appRoot.isConnected&&
    (!roomDisplayFrame||roomDisplayFrame.isConnected)&&settings.screenOrientation===preferred;
  const touch=navigator.maxTouchPoints>0||matchMedia('(pointer: coarse)').matches;
  const mismatched=!matchMedia('(orientation: '+preferred+')').matches;
  // The native fullscreen request is issued synchronously. A permission prompt
  // may resolve after the player changed choice, hid the tab or left the room.
  return enterGameDisplay(appRoot,window.screen.orientation,touch||mismatched,preferred,current)
    .then(applied=>({applied,current:current(),touch}));
}
function requestEntryDisplay(){
  const preferred=preferredScreenOrientation();
  if(coopBridge?.displayGesture){coopBridge.displayGesture(preferred);return;}
  if(entryDisplay===preferred)return;
  entryDisplay=preferred;
  void presentGameDisplay(preferred).then(({applied,current,touch})=>{
    if(current&&!applied&&touch)showRotationFallback(preferred);
  });
}
// On resume we resize and keep playing, rather than forcing fullscreen without
// a new trusted user action. A fresh match or the HUD button can request it.
window.addEventListener('pagehide',()=>{displayGeneration++;});
document.addEventListener('visibilitychange',()=>{if(document.hidden)displayGeneration++;});
function beginSoloSelection(trusted){
  clickSound();
  if(trusted){entryDisplay=undefined;requestEntryDisplay();}
  heroSelect();
}
$('#start').addEventListener('click',event=>beginSoloSelection(event.isTrusted));
$('#back-home').addEventListener('click',()=>{clickSound();changeScreen('home');});
const difficultyNames={easy:'简单',normal:'普通',hard:'困难'};
const difficultyDescriptions={easy:'对手更宽容，适合第一次来到星陨高原',normal:'均衡的对抗，适合熟悉 MOBA 的玩家',hard:'更果断的对手，需要更好的走位与配合'};
function showDifficulty(value,{locked=false}={}){
  if(!Object.hasOwn(difficultyNames,value))return;
  difficulty=value;
  const role=coopBridge?.role, guest=role==='guest';
  const controls=$('#difficulty'), output=$('#coop-difficulty');
  if(role){
    controls.hidden=guest;
    controls.setAttribute('aria-label','人机难度');
    $('#difficulty-label').textContent='人机难度';
    output.hidden=!guest;
    if(guest)output.textContent=difficultyNames[value];
  }
  $$('[data-difficulty]').forEach(btn=>{
    btn.setAttribute('aria-checked',String(btn.dataset.difficulty===value));
    if(role)btn.disabled=locked||guest;
  });
  $('#difficulty-description').textContent=guest?'由房主设置':role==='host'
    ?locked?'人机难度已锁定':'由你为本局统一设置':difficultyDescriptions[value];
}
$$('[data-difficulty]').forEach(btn=>btn.addEventListener('click',()=>{
  if(coopBridge?.role){
    if(coopBridge.role==='host'&&coopBridge.setDifficulty?.(btn.dataset.difficulty))clickSound();
    return;
  }
  clickSound();showDifficulty(btn.dataset.difficulty);
}));
syncCameraDistanceUi();
$('#tutorial-toggle').checked=settings.tutorial;$('#tutorial-toggle').addEventListener('change',e=>{settings.tutorial=e.target.checked;saveSettings();});syncObjectiveHints();
installCoachYield();

// WebGL2 first; the original Canvas2D renderer remains the fallback (or ?renderer=2d).
function displayTier(){
  return resolveDisplayTier(settings.quality,devicePixelRatio,{msaaSamples:query.get('aa')==='0'?0:undefined});
}
let displayOptions;
function makeRenderer(){
  const room=typeof coopBridge!=='undefined'&&coopBridge,viewerTeam=room?.team||'blue';
  if(query.get('renderer')!=='2d'&&(battlePrograms||webgl2Available())){
    try{
      const displayTier=resolveBattleTier(displayPerformance?.resolutionScale);
      const r=new Renderer3D(canvas,overlayCanvas,{displayTier,antialias:displayTier.msaaSamples>0,viewerTeam});
      if(typeof enableBattleAnimations==='function')enableBattleAnimations(r);
      r.setCameraShake?.(settings.cameraShake);
      r.setCameraDistance?.(settings.cameraDistance,{immediate:true});
      overlayCanvas.hidden=false;battle.dataset.renderer='webgl2';return r;
    }
    catch(err){console.warn('WebGL2 renderer failed, falling back to Canvas2D',err);replaceBattleCanvas();}
    finally{battlePrograms?.dispose();battlePrograms=null;}
  }
  return makeBattleCanvas2D(viewerTeam, room);
}
function replaceBattleCanvas() {
  const fresh=canvas.cloneNode(false);canvas.replaceWith(fresh);canvas=fresh;bindCanvas(canvas);
}
function makeBattleCanvas2D(viewerTeam, room) {
  // Only the offscreen, write-once terrain bake needs a software surface.
  // Keep thousands of tiny paths out of the present queue during match entry;
  // the visible battle canvas keeps its normal accelerated context.
  class BattleCanvas extends Renderer {
    set terrain(surface) {
      surface.getContext('2d',{willReadFrequently:true});
      Object.defineProperty(this,'terrain',{value:surface,writable:true,configurable:true,enumerable:true});
    }
  }
  overlayCanvas.hidden=true;battle.dataset.renderer='canvas2d';const r=new BattleCanvas(canvas,{viewerTeam,online:!!room});r.setCameraDistance?.(settings.cameraDistance,{immediate:true});r.setCameraShake?.(settings.cameraShake);return r;
}
function nextLoadingFrame() {
  // Do not strand a tab whose frames are suspended, or invent frames or a
  // minimum progress-bar duration. A real frame gets one chance to present.
  if (document.hidden) return new Promise(resolve=>setTimeout(resolve,0));
  return new Promise(resolve=>{
    const fallback=setTimeout(()=>{cancelAnimationFrame(frame);resolve();},100);
    const frame=requestAnimationFrame(()=>{clearTimeout(fallback);setTimeout(resolve,0);});
  });
}
function releaseColdBatch(batch, discard) {
  if(!batch||battlePrograms!==batch)return;
  battlePrograms=null;
  if(discard&&typeof batch.cancel==='function')batch.cancel();
  else batch.dispose();
}
async function makeFreshSoloRenderer(canContinue) {
  const startupCanvas=canvas, batch=battlePrograms;
  let r, ready=false;
  try {
    const displayTier=resolveBattleTier(displayPerformance?.resolutionScale);
    r=await Renderer3D.createDuringLoad(startupCanvas,overlayCanvas,
      {displayTier,antialias:displayTier.msaaSamples>0,viewerTeam:'blue'},canContinue,nextLoadingFrame);
    if(r&&canContinue()){
      if(typeof enableBattleAnimations==='function')enableBattleAnimations(r);
      r.setCameraShake?.(settings.cameraShake);
      r.setCameraDistance?.(settings.cameraDistance,{immediate:true});
      overlayCanvas.hidden=false;battle.dataset.renderer='webgl2';
      ready=true;
      return r;
    }
  } catch(err) {
    console.warn('WebGL2 renderer failed, falling back to Canvas2D',err);
  } finally {
    releaseColdBatch(batch,!ready);
  }
  // Never publish or reuse a half-initialized GL canvas after cancellation.
  // Only replace the canvas that belonged to this still-exclusive startup.
  if(canvas===startupCanvas&&!renderer) replaceBattleCanvas();
  return canContinue() ? makeBattleCanvas2D('blue',false) : null;
}
let battlePrograms=null;
function prepareBattle(){
  if(renderer||battlePrograms||query.get('renderer')==='2d')return;
  try{battlePrograms=Renderer3D.prepare(canvas,resolveBattleTier().groundDetail);}
  catch(error){console.warn('Battle shader preparation failed',error);}
}
async function startMatch(options={}){
  if(soloColdLoading)return;
  const online=typeof coopBridge!=='undefined'&&coopBridge;
  if(online){
    if(coopStarting||world||options.resume)return;
    coopStarting=true;$('#enter-match').disabled=true;
    setCoopHeroLock(true);
    $('#enter-match').textContent='等对方确认英雄…';
  }
  closeModal();audio.unlock();pressed.clear();
  if(!online)$('#loading').hidden=false;
  const resumed=options.resume;
  const coldRevision=!online&&!resumed&&!renderer&&screen==='selection'&&query.get('renderer')!=='2d'?screenRevision:null;
  let coldWorld=null,coldBatch=null,coldSucceeded=false;
  const isCurrentColdLoad=()=>screen==='selection'&&screenRevision===coldRevision&&world===coldWorld;
  const paintLoading=()=>new Promise(resolve=>{
    // Give the opening panel a paint opportunity even on a slow display,
    // but don't strand match startup if animation frames are suspended.
    const fallback=setTimeout(()=>{cancelAnimationFrame(frameId);resolve();},500);
    const frameId=requestAnimationFrame(()=>{clearTimeout(fallback);setTimeout(resolve,80);});
  });
  if(coldRevision!==null)soloColdLoading=true;
  try{
    if(!online&&!resumed){
      prepareBattle();
      if(coldRevision!==null)coldBatch=battlePrograms;
      await paintLoading();
      if(coldRevision!==null&&(screen!=='selection'||screenRevision!==coldRevision))return;
    }
    audio.syncAreaSounds(null);
      resetDelayedShakes();renderTime=0;
      if(online){
        const selected=options.heroId||selectedHero;
        const lobby=await online.start({heroId:selected,autoBuy:settings.autoBuy});
        if(!lobby?.player)throw new Error('尚未收到联机战局');
        world=lobby;selectedHero=world.player.heroId;
        showDifficulty(world.options?.difficulty,{locked:true});
        // Draft waiting stays visible so a guest can see live room settings.
        // Reuse the loading panel only once both picks actually start the match.
        $('#loading').hidden=false;prepareBattle();await paintLoading();
      }else if(resumed){
        world=resumed.world;
        world.paused=false;world.input={x:0,y:0};
        selectedHero=world.player.heroId;
        showDifficulty(world.options.difficulty);
        Object.assign(settings,resumed.settings);settings.cameraDistance=normalizeCameraDistance(settings.cameraDistance);saveSettings();
      }else{
        if(options.heroId)selectedHero=options.heroId;
        world=new World({heroId:selectedHero,difficulty:options.difficulty||difficulty,seed:options.seed??Math.floor(Date.now()%2147483647)});
        if(coldRevision!==null)coldWorld=world;
        world.command({type:'autoBuy',enabled:settings.autoBuy});
      }
    if(coldRevision!==null)coldBatch=battlePrograms;
    if(battlePrograms)await battlePrograms.wait();
    if(coldRevision!==null&&!isCurrentColdLoad())return;
    if(!renderer&&coldRevision!==null&&query.get('renderer')!=='2d'&&(battlePrograms||webgl2Available())){
      const readyRenderer=await makeFreshSoloRenderer(isCurrentColdLoad);
      if(!readyRenderer)return;
      renderer=readyRenderer;
    }else renderer??=makeRenderer();
    // Rotate only the red online seat's view. Simulation and packets keep world coordinates.
    renderer.viewSign=online&&world.player.team==='red'?-1:1;
    renderer.setCameraDistance?.(settings.cameraDistance,{immediate:true});
    syncCameraDistanceUi();
    resetBattlePerformance();renderTime=0;
    peek??=createMinimapPeek(renderer);
    if(peek.pointerId!=null)followHero();
    renderer.setCameraShake?.(settings.cameraShake);changeScreen('battle');online?.displayPhase?.('battle');renderer.resetCamera(world.player);
    lastEventId=resumed?world._eventId-1:0;lastSoundEffect=resumed?world._effectId-1:0;
    resultShown=false;accumulator=0;hudTime=0;lastAutoBuy=0;
    frame.lastAlpha=0;
    // GAP-286: a new or restored match seeds feedback instead of comparing old matches.
    resetHudAcquisitionFeedback();updateHudCounters.previous=null;
    aimSlot=null;flashAim=false;autoAttackHeld=false;pointerSeen=false;resetTutorial();
    if(resumed){
      tutorialStep=resumed.tutorial.step;tutorialStart=resumed.tutorial.start||tutorialStart;
      healthTrail=healthTrailAt=null;buffSig=null;deathRingTotal=0;
      $('#respawn').hidden=true;battle.dataset.deathBanner='0';recommendationWindow=null;lastBoard=0;
      clearTimeout(bannerTimer);clearTimeout(announceTimer);
    }
    for(const ripple of moveRipples.keys())ripple.remove();
    moveRipples.clear();
    if(resumed){clearTimeout(tipsTimer);openingTips.hidden=true;}else showOpeningTips();
    setupPlayerUI();$('#killfeed').innerHTML='';$('#announcement').classList.remove('show');setKillBannerVisible(false);clearAnnounceBanner();
    if(!online&&settings.tutorial&&(resumed?resumed.tutorial.visible:options.tutorial!==false))showTutorial();else $('#tutorial').hidden=true;
    if(!resumed)audio.play('start');
    audio.setTrack('battle');updateHUD();canvas.focus({preventScroll:true});lastFrame=performance.now();
    if(online?.role==='host')startHostTimer();
    if(coldRevision!==null)coldSucceeded=true;
  }catch(err){
    if(coldRevision!==null&&coldWorld&&world===coldWorld)world=null;
    if(coldRevision!==null&&!renderer&&(screen!=='selection'||screenRevision!==coldRevision))return;
    if(online){world=null;notify(err?.message||'联机战场未就绪，请重试。','warn');}
    else{console.error(err);notify('战场载入遇到问题，请返回重试。','warn');}
    changeScreen('selection');
  }
  finally{
    if(online){coopStarting=false;setCoopHeroLock(false);$('#enter-match').disabled=false;$('#enter-match').textContent='确认英雄';}
    if(coldRevision!==null){
      try { releaseColdBatch(coldBatch,!coldSucceeded); }
      finally {
        if(!coldSucceeded&&coldWorld&&world===coldWorld)world=null;
        soloColdLoading=false;
        $('#loading').hidden=true;
      }
    }else $('#loading').hidden=true;
  }
}
$('#enter-match').addEventListener('click',event=>{
  if(event.isTrusted&&!coopStarting)requestEntryDisplay();
  startMatch();
});
function setupPlayerUI(){
  const h=getHero(world.player.heroId);$('#player-portrait').innerHTML=portrait(h.id);$('#player-name').textContent=h.name;
  const movementSlot = skillDisplay[h.id][0][1] === '位移' ? 0 : 1;
  $$('.sk-skill[data-skill]').forEach(btn => {
    const slot = Number(btn.dataset.skill);
    const [icon, label] = skillDisplay[h.id][slot];
    const skill = h.skills[slot];
    btn.querySelector('small').textContent = label;
    if (slot < 2) {
      btn.style.gridArea = slot === movementSlot ? 'move' : 'burst';
      btn.classList.toggle('sk-move', slot === movementSlot);
      btn.classList.toggle('sk-burst', slot !== movementSlot);
    }
    btn.querySelector('.skill-art').innerHTML = iconSVG(icon, {color:'#fff3d0'});
    btn.setAttribute('aria-label', `${skill.name}（${skill.key}）`);
    btn.title = `${skill.name}：${skill.description}`;
    let warning=btn.querySelector('.mana-tip');
    if(!warning){
      warning=document.createElement('span');
      warning.className='mana-tip is-warn';
      warning.setAttribute('aria-hidden','true');
      btn.append(warning);
    }
    warning.textContent=`${skill.name} · 法力不足`;
  });
  $('#inventory').innerHTML=Array.from({length:6},(_,i)=>`<button data-inventory="${i}" aria-label="装备栏 ${i+1}"></button>`).join('');
  $$('#inventory button').forEach(btn=>btn.addEventListener('click',openShop));
  const mates=world.entities.filter(e=>e.type==='hero'&&e.team===world.player.team&&e.id!==world.player.id);
  $('#team-strip').innerHTML=mates.map(m=>`<div class="ts-mate" data-mate="${m.id}">${portrait(m.heroId)}<i><b></b></i><em></em></div>`).join('');
  $('#fps').hidden=!settings.showFps;syncObjectiveHints();
}

// GAP-289 (orig-ref @1592772): consume reject and buff events without replaying
// an already handled synchronous command rejection on the next HUD refresh.
const handledRejectEvents=new WeakSet();
function notifyBattleToast(e,p){
  if(e.team!==p.team)return;
  if(e.type==='reject'&&!handledRejectEvents.has(e))notify(e.text,'warn');
  else if(e.type==='buff')notify(e.text,'good');
}
function command(cmd,{quiet=false}={}){
  const trade=cmd.type==='purchase'||cmd.type==='sell';
  if(!world||world.winner||world.paused||(!trade&&battleState().inputBlocked))return {ok:false};
  const before=world.events?.at(-1);
  const online=typeof coopBridge!=='undefined'&&coopBridge;
  const r=online?online.command(cmd):(world.command(cmd)||{ok:true});
  // A transport enqueue is not success in the sim. Use later HUD snapshots.
  if(online){if(!quiet&&!r?.ok)notify(r?.message||'暂时无法发送指令','warn');return r||{ok:false};}
  if(!r.ok){
    const rejection=world.events?.at(-1);
    if(rejection!==before&&rejection?.type==='reject')handledRejectEvents.add(rejection);
    if(!quiet)notify(r.message||'暂时无法执行此操作','warn');
  }
  if(r.ok){
    if(cmd.type==='cast'){
      const heroId=world.player.heroId;
      audio.play(skillSoundName(heroId,cmd.slot),world.player.team);
      // GAP-545: tank S2 resolves during command(), before step() resets hitShakes.
      audio.playPlayerSkillHits?.(world);
      advanceTutorial('skill');
    }else if(cmd.type==='recall')audio.play('recall');
    else if(cmd.type==='purchase'){audio.play('purchase');advanceTutorial('shop');}
  }
  return r;
}
function aimAt(auto=false){
  const p=world.player;
  if(!auto&&pointerSeen&&Math.hypot(pointer.x-p.x,pointer.y-p.y)>.5)return pointer;
  const target=nearestAimTarget(world.entities,p);
  if(target)return {x:target.x,y:target.y};
  return {x:p.x+Math.cos(p.facing||-Math.PI/4)*8,y:p.y+Math.sin(p.facing||-Math.PI/4)*8};
}
let cooldownTimer;
function showCooldownHint(){
  const hint=$('#cooldown-hint');
  hint.hidden=false;
  clearTimeout(cooldownTimer);
  cooldownTimer=setTimeout(()=>{hint.hidden=true;},1700);
}
function useSkill(slot,{instant=false}={}){
  if(battleState().inputBlocked)return;
  const s=getHero(world.player.heroId).skills[slot],rank=world.player.skillLevels?.[slot]??1;
  if(!rank){notify(slot===2?'大招将在 4 级解锁':'二技能将在 2 级解锁','warn');return;}
  if(world.player.cooldowns[slot]>.05){showCooldownHint();return;}
  if(world.player.mp<(s.manaCosts?.[rank-1]??s.mana)){notify('法力不足','warn');return;}
  if(s.castType==='self'||instant||aimSlot===slot){const target=aimAt(instant);command({type:'cast',slot,...target});aimSlot=null;aimCancel=false;flashAim=false;}
  else{aimSlot=slot;aimCancel=false;flashAim=false;notify(`${s.name}：点击目标位置释放，右键取消`);}
}
function basicAttack(){if(!world)return;aimSlot=null;flashAim=false;const r=command({type:'attack'},{quiet:true});if(r.ok)advanceTutorial('attack');}
const moveRipples=new Map();
function showMoveRipple(point){
  const ripple=document.createElement('div');
  ripple.className='sf-hud__ripple';
  ripple.setAttribute('aria-hidden','true');
  ripple.style.setProperty('--col','#b4f3c5');
  moveRipples.set(ripple,point);
  $('#hud').append(ripple);
  updateMoveRipples();
  setTimeout(()=>{moveRipples.delete(ripple);ripple.remove();},600);
}
function updateMoveRipples(){
  for(const [ripple,point] of moveRipples){
    const pos=renderer.worldToScreen(point.x,point.y);
    ripple.hidden=!!pos.behind;
    ripple.style.left=pos.x+'px';
    ripple.style.top=pos.y+'px';
  }
}
function issueAt(x,y,button='left',touch=false){
  if(modalType||battleState().inputBlocked)return;
  pointer=renderer.screenToWorld(x,y);pointerSeen=true;
  if(button==='right'&&(aimSlot!==null||flashAim)){aimSlot=null;flashAim=false;return;}
  if(aimSlot!==null){command({type:'cast',slot:aimSlot,...pointer});aimSlot=null;return;}
  if(flashAim){command({type:'flash',...pointer});flashAim=false;return;}
  const p=world.player,target=pickEntityAt(world.entities,renderer,x,y,p.team);
  if(target){command({type:'attack',targetId:target.id});advanceTutorial('attack');}
  else if(button==='right'||touch){
    if(command({type:'move',...pointer},{quiet:true}).ok){showMoveRipple(pointer);return true;}
  }
}
function moveVector(){
  let x=(pressed.has('d')||pressed.has('arrowright')?1:0)-(pressed.has('a')||pressed.has('arrowleft')?1:0)+joystickVector.x;
  let y=(pressed.has('s')||pressed.has('arrowdown')?1:0)-(pressed.has('w')||pressed.has('arrowup')?1:0)+joystickVector.y;
  if(renderer?.viewSign===-1){x=-x;y=-y;}
  const len=Math.hypot(x,y);return len>1?{x:x/len,y:y/len}:{x,y};
}
// Flash follows the held direction (joystick or keys) first, then the mouse cursor, then the facing.
function flashTarget(){
  const p=world.player,v=moveVector(),len=Math.hypot(v.x,v.y);
  if(len>.1)return {x:p.x+v.x/len*6,y:p.y+v.y/len*6};
  if(lastPointerType==='mouse'&&pointerSeen&&Math.hypot(pointer.x-p.x,pointer.y-p.y)>.5)return pointer;
  return {x:p.x+Math.cos(p.facing||0)*6,y:p.y+Math.sin(p.facing||0)*6};
}
function useFlash(){if(world)command({type:'flash',...flashTarget()});}
let pointerY=0, pointerHeight=0;
const acceptedOnlineGroundClicks=new WeakSet();
function bindCanvas(el){
  function localPoint(e){
    const rect=el.getBoundingClientRect(), x=e.clientX-rect.left, y=e.clientY-rect.top;
    if(e.pointerType==='mouse'){pointerY=y;pointerHeight=rect.height;}
    return {x,y};
  }
  el.addEventListener('contextmenu',e=>e.preventDefault());
  if(typeof interruptBattleSampling==='function')el.addEventListener('webglcontextlost',interruptBattleSampling);
  if(typeof battleDisplayDirty!=='undefined')el.addEventListener('webglcontextrestored',()=>{battleDisplayDirty=true;});
  el.addEventListener('pointermove',e=>{if(!renderer||e.pointerType!=='mouse')return;const {x,y}=localPoint(e);pointer=renderer.screenToWorld(x,y);pointerSeen=true;lastPointerType='mouse';});
  el.addEventListener('pointerdown',e=>{e.preventDefault();lastPointerType=e.pointerType;el.focus({preventScroll:true});const {x,y}=localPoint(e);const moved=issueAt(x,y,e.button===2?'right':'left',e.pointerType!=='mouse');if(moved&&typeof coopBridge!=='undefined'&&coopBridge)acceptedOnlineGroundClicks.add(e);});
}
bindCanvas(canvas);
// Every control below owns its own pointerId (see touch.js), so they work simultaneously.
const skillPresses=$$('.sk-skill[data-skill]').map(btn=>{
  const slot=Number(btn.dataset.skill);
  const press=bindPress(btn,{
    down:()=>{audio.unlock();},
    drag:(dx,dy)=>{if(battleState().inputBlocked)return;const s=getHero(world.player.heroId).skills[slot];if(!(world.player.skillLevels?.[slot])||world.player.cooldowns[slot]>.05)return;aimSlot=slot;const len=Math.hypot(dx,dy)||1,dist=Math.min(s.range||9,len/9),sign=renderer?.viewSign??1;aimCancel=isAimCancelDrag(dx,dy);aimDragging=true;syncAimCancel();pointer={x:world.player.x+sign*dx/len*dist,y:world.player.y+sign*dy/len*dist};pointerSeen=true;},
    up:({dragged,event})=>{aimDragging=false;if(modalType||battleState().inputBlocked)return;if(dragged&&aimSlot===slot){if(!aimCancel)command({type:'cast',slot,...pointer});aimSlot=null;aimCancel=false;}else useSkill(slot,{instant:event.pointerType!=='mouse'});syncAimCancel();},
    cancel:()=>{aimDragging=false;if(aimSlot===slot){aimSlot=null;aimCancel=false;}syncAimCancel();},
    key:()=>useSkill(slot)
  });
  return {btn,press};
});
bindPress($('#attack-button'),{down:()=>{audio.unlock();basicAttack();autoAttackHeld=true;},up:()=>{autoAttackHeld=false;},cancel:()=>{autoAttackHeld=false;},key:()=>basicAttack()});
bindPress($('#flash'),{down:()=>{audio.unlock();useFlash();},key:useFlash});
bindPress($('#heal'),{down:()=>{audio.unlock();command({type:'heal'});},key:()=>command({type:'heal'})});
bindPress($('#recall'),{down:()=>{audio.unlock();command({type:'recall'});},key:()=>command({type:'recall'})});
function followHero(){
  if(!peek?.cancel())renderer?.follow();
  setMinimapPeekVisual(false);
}
$('#camera-zoom').addEventListener('click',()=>{
  cycleCameraDistance();
  canvas.focus({preventScroll:true});
});
joystick=createJoystick($('#joystick'),$('#joystick-knob'),{onVector:v=>{joystickVector=v;if(v.x||v.y)lastPointerType='touch';if(typeof hostPacing!=='undefined')hostPacing?.latch(moveVector());}});
const minimap=$('#minimap');
// GAP-535: orig-ref mG @1705262 / CSS @1694569. Keep styling local to the
// existing minimap node (hud.css and index.html are outside this batch).
minimap.setAttribute?.('aria-label','按住拖动可观察战场');
function setMinimapPeekVisual(active){
  minimap.classList.toggle('is-peek',active);
  if(minimap.style){
    minimap.style.outline=active?'2px solid rgba(111,225,255,.9)':'';
    minimap.style.outlineOffset=active?'1px':'';
    minimap.style.boxShadow=active?'0 0 12px rgba(72,200,255,.6)':'';
  }
}
function viewedMiniToMap(x,y,size){return miniToMap(x,y,size,renderer?.viewSign);}
function minimapPoint(e){
  const rect=minimap.getBoundingClientRect();
  if(!(rect.width>0&&rect.height>0))return null;
  return viewedMiniToMap((e.clientX-rect.left)/rect.width,(e.clientY-rect.top)/rect.height,1);
}
minimap.addEventListener('contextmenu',e=>e.preventDefault());
minimap.addEventListener('pointerdown',e=>{
  if(!world||e.button===1)return;
  e.preventDefault();
  if(e.pointerType==='mouse'&&e.button===2){
    const cmd=minimapMoveCommand(e,minimap.getBoundingClientRect(),viewedMiniToMap);
    if(cmd&&!modalType&&!battleState().inputBlocked&&command(cmd,{quiet:true}).ok)showMoveRipple(cmd);
    return;
  }
  if(!peek||peek.pointerId!==null)return;
  if(e.pointerType==='mouse'&&e.button!==0)return;
  if(!peek.begin(e.pointerId,minimapPoint(e)))return;
  setMinimapPeekVisual(true);
  try{minimap.setPointerCapture(e.pointerId);}catch{}
});
minimap.addEventListener('pointermove',e=>{
  if(e.pointerId===peek?.pointerId)peek.move(e.pointerId,minimapPoint(e));
});
function endPan(e){
  if(!peek||e.pointerId!==peek.pointerId)return;
  peek.end(e.pointerId);setMinimapPeekVisual(false);
}
for(const type of ['pointerup','pointercancel','lostpointercapture'])minimap.addEventListener(type,endPan);

let fallbackKill=null,fallbackKillPending=null,fallbackKillOutTimer=null;
function setKillBannerVisible(visible){
  const el=$('#kill-banner');
  if(!visible){
    clearTimeout(bannerTimer);clearTimeout(fallbackKillOutTimer);
    fallbackKill=fallbackKillPending=null;
    resetBannerOut(el);
  }
  el.hidden=!visible;
  $('#hud').classList.toggle('has-kill-banner',!!visible);
}
function feedFace(hero,cls=''){
  const tone=hero.id===world.player.id?'me':hero.team===world.player.team?'ally':'enemy';
  return `<span class="feed-face ${tone}${cls?' '+cls:''}" title="${escape(hero.name)}">${portrait(hero.heroId)}</span>`;
}
let deathRingTotal=0;
function buildFeedRow(e){
  const row=document.createElement('div');
  const killer=e.type==='kill'&&e.killerId!=null?world.getEntity(e.killerId):null;
  const victim=e.type==='kill'&&e.victimId!=null?world.getEntity(e.victimId):null;
  const assists=e.type==='kill'&&Array.isArray(e.assists)?e.assists.map(id=>world.getEntity(id)).filter(h=>h?.type==='hero'&&h.heroId&&h.id!==killer?.id&&h.id!==victim?.id).slice(0,4):[];
  const involvesMe=e.type==='kill'&&(victim?.id===world.player.id||killer?.id===world.player.id||assists.some(h=>h.id===world.player.id));
  const tone=e.team==='blue'||e.team==='red'?(e.team===world.player.team?'blue':'red'):'';
  row.className=`feed-row${tone?' '+tone:''}${involvesMe?' is-me':''}${killer?.heroId&&victim?.heroId?' has-faces':''}`;
  if(killer?.heroId&&victim?.heroId){
    const assistHTML=assists.length?`<span class="feed-assists">${assists.map(h=>feedFace(h,'assist')).join('')}</span>`:'';
    row.innerHTML=`${feedFace(killer,'killer')}${assistHTML}<span class="feed-ico" aria-hidden="true">${iconSVG('sword',{size:15,color:'currentColor'})}</span><span class="feed-text">${escape(e.text)}</span>${feedFace(victim,'victim dead')}`;
  }else{
    const obj=feedObjectiveModel(e,world.player.team);
    if(obj){
      row.classList.add(`is-${obj.kind}`);
      const deadIcon=obj.deadIcon?`<span class="feed-tower is-dead" aria-hidden="true">${iconSVG('tower',{size:15,color:'currentColor'})}</span>`:'';
      row.innerHTML=`<span class="feed-text">${obj.side}</span><span class="feed-ico" aria-hidden="true">${iconSVG(obj.icon,{size:15,color:'currentColor'})}</span><span class="feed-text feed-obj-name">${escape(obj.name)}</span>${deadIcon}`;
    }else{
      row.textContent=e.text;
    }
  }
  return row;
}
function showKillBanner(e,sticky=false){
  const b=killBanner(world,e,{managedDeath:true});if(!b)return;
  const next={...b,eventId:String(e.id??''),sticky,tier:killBannerTier(b.first)};
  // Normally installMatchHud owns the queue, including delayed sticky deaths.
  // Keep the same tier contract for an uninstalled HUD.
  if(!fallbackKill){renderFallbackKill(next);return;}
  if(fallbackKill.sticky&&!sticky)return;
  if(!fallbackKillPending||sticky||(!fallbackKillPending.sticky&&next.tier>=fallbackKillPending.tier))fallbackKillPending=next;
  if(!fallbackKill.exiting&&(sticky||next.tier>=fallbackKill.tier)){
    clearTimeout(bannerTimer);
    bannerTimer=setTimeout(exitFallbackKill,Math.max(0,fallbackKill.minUntil-performance.now()));
  }
}
function renderFallbackKill(b){
  const el=$('#kill-banner'),timing=bannerTierTiming(b.tier);
  resetBannerOut(el);
  delete el.dataset.feedbackOwned;
  el.dataset.killEventId=b.eventId;
  el.className=`kill-banner ${b.tone}${b.first?' first':''}`;$('#kb-text').textContent=b.text;$('#kb-first').hidden=!b.first;
  $('#kb-killer').innerHTML=b.killerHeroId?portrait(b.killerHeroId):'';$('#kb-victim').innerHTML=b.victimHeroId?portrait(b.victimHeroId):'';
  fallbackKill={...b,match:world,minUntil:performance.now()+timing.minStay*1000,outMs:timing.out*1000};
  setKillBannerVisible(true);clearTimeout(bannerTimer);
  if(!b.sticky)bannerTimer=setTimeout(exitFallbackKill,timing.duration*1000);
}
function exitFallbackKill(){
  if(!fallbackKill||fallbackKill.exiting)return;
  const current=fallbackKill;
  current.exiting=true;
  markBannerOut($('#kill-banner'),current.outMs);
  fallbackKillOutTimer=setTimeout(()=>{
    if(fallbackKill!==current)return;
    const next=fallbackKillPending;fallbackKill=fallbackKillPending=null;
    if(next&&screen==='battle'&&world===current.match&&!world?.winner)renderFallbackKill(next);
    else setKillBannerVisible(false);
  },current.outMs);
}
const ANNOUNCE_PRIORITY={
  victory:100,defeat:100,ace:90,penta_kill:85,quadra_kill:80,legendary:78,
  triple_kill:75,unstoppable:72,double_kill:70,first_blood:68,shutdown:60,
  killing_spree:58,epic_slain:50,tower_destroyed:45,epic_spawn:40,match_start:35,
  super_minions:30,minions_spawn:20
};
const ANNOUNCE_BANNERS={
  first_blood:{title:'首杀',tier:4,sound:'ann_first_blood'},
  double_kill:{title:'双杀',tier:3,sound:'ann_double_kill'},
  triple_kill:{title:'三杀',tier:3,sound:'ann_triple_kill'},
  quadra_kill:{title:'四杀',tier:4,sound:'ann_quadra_kill'},
  penta_kill:{title:'五杀·星陨降临',tier:4,sound:'ann_penta_kill'},
  killing_spree:{title:'星芒乍现',tier:2,sound:'ann_killing_spree',streak:3},
  unstoppable:{title:'星火燎原',tier:3,sound:'ann_unstoppable',streak:5},
  legendary:{title:'星陨传说',tier:4,sound:'ann_legendary',streak:7},
  shutdown:{title:'终结',tier:2,sound:'ann_shutdown'},
  ace:{title:'团灭',tier:4,sound:'ann_ace'},
  tower_destroyed:{title:'防御塔告破',tier:2,sound:'ann_tower_destroyed'},
  match_start:{title:'对战开始',tier:1,sound:'ann_match_start'},
  minions_spawn:{title:'小兵出发',tier:1,sound:'ann_minions_spawn'},
  super_minions:{title:'超级兵出击',tier:1,sound:'ann_super_minions'},
  epic_spawn:{title:'史诗野怪已刷新',tier:1,sound:'ann_epic_spawn'},
  epic_slain:{title:'史诗野怪已被击败',tier:3,sound:'ann_epic_slain'},
  victory:{title:'敌方水晶已摧毁',tier:4,sound:'ann_victory'},
  defeat:{title:'我方水晶被摧毁',tier:4,sound:'ann_defeat'}
};
const EPIC_MONSTER_NAMES={abyss_drake:'河道巨龙',star_colossus:'星陨巨灵'};
function announceTone(team){
  const myTeam=world?.player?.team||'blue';
  if(!team||team==='neutral')return 'neutral';
  return team===myTeam?'ally':'foe';
}
function announceHeroSpan(hero){
  const myTeam=world?.player?.team||'blue';
  if(world?.player?.id!=null?hero.id===world.player.id:hero.isPlayer)return '<span class="is-me">你</span>';
  const ally=hero.team===myTeam;
  return `<span class="${ally?'is-blue':'is-red'}">${ally?'我方':'敌方'}${escape(hero.name)}</span>`;
}
function extractActorName(text){
  const s=String(text||'').trim();if(!s)return '';
  const found=HEROES.find(h=>s.startsWith(h.name));
  return found?found.name:'';
}
function towerBannerLabel(e){
  return localTowerName(e,world?.player?.team) || '防御塔';
}
function epicVariantKey(e){
  if(e.variant&&EPIC_MONSTER_NAMES[e.variant])return e.variant;
  const name=String(e.monsterName||'').trim();
  if(name==='河道巨龙')return 'abyss_drake';
  if(name==='星陨巨灵')return 'star_colossus';
  return '';
}
function epicBannerName(e){
  const explicit=String(e.monsterName||'').trim();
  if(explicit)return explicit;
  return EPIC_MONSTER_NAMES[e.variant]||'史诗野怪';
}
function buildAnnounceBannerSpec(e,pairedKill=null){
  const spec=e?.key?ANNOUNCE_BANNERS[e.key]:null;
  if(!spec)return null;
  const tone=announceTone(e.team),isAlly=tone==='ally',isFoe=tone==='foe';
  const killerId=e.killerId??e.unitId??pairedKill?.killerId;
  const victimId=e.victimId??pairedKill?.victimId;
  const killer=killerId!=null?world?.getEntity(killerId):null;
  const victim=victimId!=null?world?.getEntity(victimId):null;
  const teamCls=isAlly?'is-blue':isFoe?'is-red':'is-dim';
  let title=spec.title,subParts=[];
  switch(e.key){
    case 'match_start':
      title='对战开始';
      subParts=['<span>摧毁敌方水晶就赢</span>'];
      break;
    case 'minions_spawn':
      title='小兵出发';
      subParts=['<span>跟着小兵去打架更安全</span>'];
      break;
    case 'super_minions':
      title=isAlly?'我方超级兵出击':isFoe?'敌方超级兵出击':'超级兵出击';
      subParts=[isAlly?'<span>敌方高地塔已破，这一路的兵更强了</span>':isFoe?'<span>我方高地塔被破，注意回防</span>':`<span class="is-dim">${escape(e.text||'超级兵已加入兵线')}</span>`];
      break;
    case 'epic_spawn':{
      const monsterName=epicBannerName(e),variant=epicVariantKey(e);
      title=`${monsterName}已刷新`;
      if(variant==='abyss_drake'){
        subParts=['<span>打掉它：全队每人 +90 金币、+160 经验</span>','<span class="is-dim">· 别一个人去</span>'];
      }else if(variant==='star_colossus'){
        subParts=['<span>打掉它：全队 80 秒内伤害 +15%、</span>','<span>持续回血、小兵更强</span>','<span class="is-dim">· 别一个人去</span>'];
      }else{
        subParts=['<span>打掉它，全队都有奖励</span>','<span class="is-dim">· 别一个人去</span>'];
      }
      break;
    }
    case 'epic_slain':{
      const monsterName=epicBannerName(e),variant=epicVariantKey(e);
      title=isAlly?`我方击败${monsterName}`:isFoe?`敌方夺得${monsterName}`:`${monsterName}已被击败`;
      let rewardParts;
      if(variant==='abyss_drake'){
        rewardParts=[isAlly?'<span>全队 +90 金币 +160 经验</span>':isFoe?'<span>敌方全队 +90 金币 +160 经验</span>':'<span>全队 +90 金币 +160 经验</span>'];
      }else if(variant==='star_colossus'){
        rewardParts=isAlly?['<span>全队 80 秒内伤害 +15%、</span>','<span>持续回血、小兵更强</span>']:isFoe?['<span>敌方全队 80 秒内更强，先避一避</span>']:['<span>全队获得强力增益</span>'];
      }else{
        rewardParts=[isAlly?'<span>全队获得奖励</span>':isFoe?'<span>敌方获得奖励</span>':`<span class="is-dim">${escape(e.text||'史诗野怪已被击败')}</span>`];
      }
      subParts=isAlly&&killer?.type==='hero'?[announceHeroSpan(killer),'<span class="is-dim">拿下 ·</span>',...rewardParts]:rewardParts;
      break;
    }
    case 'ace':
      title='团灭';
      subParts=[isAlly?'<span>敌方全员阵亡，趁现在推塔！</span>':isFoe?'<span>我方全员阵亡，守住水晶！</span>':'<span class="is-dim">全员阵亡</span>'];
      break;
    case 'victory':
      title='敌方水晶已摧毁';
      subParts=['<span>我方获胜</span>'];
      break;
    case 'defeat':
      title='我方水晶被摧毁';
      subParts=['<span>敌方获胜</span>'];
      break;
    case 'tower_destroyed':{
      const label=towerBannerLabel(e);
      title=isAlly?`敌方${label}告破`:isFoe?`我方${label}失守`:`${label}已摧毁`;
      if(isAlly){
        subParts=killer?.type==='hero'?[announceHeroSpan(killer),'<span class="is-dim">拆掉了这座塔</span>']:['<span class="is-dim">我方小兵拆掉了这座塔</span>'];
      }else if(isFoe){
        subParts=['<span class="is-dim">被敌方拆掉了，注意防守</span>'];
      }else{
        subParts=[`<span class="is-dim">${escape(e.text||'防御塔已被摧毁')}</span>`];
      }
      break;
    }
    case 'shutdown':
      title='终结';
      if(killer?.type==='hero'&&victim?.type==='hero'){
        subParts=[announceHeroSpan(killer),'<span class="is-dim">终结了</span>',announceHeroSpan(victim),'<span class="is-dim">的连杀</span>'];
      }else if(e.text){
        const actor=extractActorName(e.text);
        if(actor&&e.text.length>actor.length){
          subParts=[`<span class="${teamCls}">${escape(actor)}</span>`,`<span class="is-dim">${escape(e.text.slice(actor.length).trim())}</span>`];
        }else{
          subParts=[`<span class="${teamCls}">${escape(e.text)}</span>`];
        }
      }else{
        subParts=['<span class="is-dim">连杀被终结</span>'];
      }
      break;
    case 'killing_spree':
    case 'unstoppable':
    case 'legendary':{
      const streak=Number(e.streak)||(killer?.type==='hero'&&killer._streak>=spec.streak?killer._streak:spec.streak);
      if(e.key==='legendary'&&streak>7)title=`${spec.title}·${streak}连杀`;
      if(killer?.type==='hero'){
        subParts=[announceHeroSpan(killer),`<span class="is-dim">已连续击杀 ${streak} 人</span>`];
      }else{
        const actor=extractActorName(e.text);
        if(actor){
          subParts=[`<span class="${teamCls}">${escape(actor)}</span>`,`<span class="is-dim">已连续击杀 ${streak} 人</span>`];
        }else if(e.text){
          subParts=[`<span class="is-dim">${escape(e.text)}</span>`];
        }else{
          subParts=[`<span class="is-dim">已连续击杀 ${streak} 人</span>`];
        }
      }
      break;
    }
    default:
      if(killer?.type==='hero'&&victim?.type==='hero'){
        subParts=[announceHeroSpan(killer),'<span class="is-dim">击杀了</span>',announceHeroSpan(victim)];
      }else if(e.text){
        const actor=extractActorName(e.text);
        if(actor&&e.text.length>actor.length){
          const rest=e.text.slice(actor.length).replace(/^\s*·?\s*/,'');
          subParts=[`<span class="${teamCls}">${escape(actor)}</span>`,...(rest?[`<span class="is-dim">${escape(rest)}</span>`]:[])];
        }else{
          subParts=[`<span class="${teamCls}">${escape(e.text)}</span>`];
        }
      }
      break;
  }
  return {
    key:e.key,title,subHTML:subParts.join(''),tone,tier:spec.tier,
    priority:ANNOUNCE_PRIORITY[e.key]??0,sound:spec.sound
  };
}
function ensureAnnounceBannerWrap(){
  let wrap=$('#announce-banner-wrap');
  if(!wrap){
    wrap=document.createElement('div');
    wrap.id='announce-banner-wrap';
    wrap.className='announce-banner-wrap';
    wrap.setAttribute('aria-live','polite');
    wrap.hidden=true;
    $('#hud').appendChild(wrap);
  }
  return wrap;
}
let announceSlots=[];const announceQueueTimers=new Set();
let announceActiveSlot=null;
const announceAudioQueue=[];
// GAP-493: orig-ref/index.html playAnnounces @129500. Only a successful play
// owns audible time. Queued entries are tentative and are removed on rejection.
function announceWait(wait){
  return Math.abs(wait-ANNOUNCE_MAX_WAIT_SEC)<=Number.EPSILON*ANNOUNCE_MAX_WAIT_SEC?ANNOUNCE_MAX_WAIT_SEC:wait;
}
function refreshAnnounceSlots(nowSec){
  if(announceActiveSlot&&announceActiveSlot.endSec<=nowSec)announceActiveSlot=null;
  announceSlots=announceActiveSlot?[announceActiveSlot]:[];
  let wait=announceActiveSlot?announceActiveSlot.endSec-nowSec:0;
  for(const {play} of announceAudioQueue){
    wait=announceWait(wait+play.occupySec);
    announceSlots.push({priority:play.entry.priority,endSec:nowSec+wait});
  }
}
function refillAnnounceAudio(group,nowSec){
  if(!group.remaining.length)return;
  // A rejected cue does not count towards the two-success batch cap. Keep the
  // original priority order, original admission deadline and FIFO between batches.
  let i=0,wait=0;
  while(i<announceAudioQueue.length&&announceAudioQueue[i].group===group){
    wait=announceWait(wait+announceAudioQueue[i++].play.occupySec);
  }
  const count=ANNOUNCE_MAX_PER_BATCH-group.accepted-i;
  if(count<=0)return;
  const {plays}=scheduleAnnounces(group.remaining,group.receivedSec,nowSec+wait);
  const replacements=[];
  // Do not let a replacement with a longer duration push an already-admitted
  // later batch beyond its own maximum wait. The rejected cue itself is gone.
  for(const play of plays.slice(0,count)){
    const nextWait=announceWait(wait+play.occupySec);
    let projected=nextWait;
    const fits=announceAudioQueue.slice(i).every(job=>{
      const delay=announceWait(nowSec+projected-job.group.receivedSec);
      projected=announceWait(projected+job.play.occupySec);
      return delay<=ANNOUNCE_MAX_WAIT_SEC;
    });
    if(!fits)break;
    replacements.push(play);wait=nextWait;
  }
  group.remaining=group.remaining.filter(entry=>!replacements.some(play=>play.entry===entry));
  announceAudioQueue.splice(i,0,...replacements.map(play=>({play,group})));
}
function drainAnnounceAudio(){
  for(const timer of announceQueueTimers)clearTimeout(timer);announceQueueTimers.clear();
  if(screen!=='battle'||(typeof document!=='undefined'&&document.hidden)){clearAnnounceAudio();return;}
  const nowSec=performance.now()/1000;
  refreshAnnounceSlots(nowSec);
  while(!announceActiveSlot&&announceAudioQueue.length){
    const {play,group}=announceAudioQueue.shift();
    const spec=ANNOUNCE_BANNERS[play.key];
    const team=announceTone(play.entry.event.team)==='foe'?'red':'blue';
    if(!spec||!audio.play(spec.sound,team)){
      refillAnnounceAudio(group,nowSec);
      continue;
    }
    group.accepted++;
    announceActiveSlot={priority:play.entry.priority,endSec:nowSec+announceWait(play.occupySec)};
    if(!group.voiceDone)group.voiceDone=audio.sayAnnounce(play.key,team,ANNOUNCE_VOICE_DELAY_SEC);
    if(play.duck)audio.duck(.5,play.occupySec);
  }
  // Rebuild from accepted sound plus the remaining jobs, so a failed slot cannot
  // leave an idle gap or block a subsequent batch. Do not schedule WebAudio ahead
  // of this cancellable timer: clearAnnounceAudio must still cancel queued SFX.
  refreshAnnounceSlots(nowSec);
  if(announceAudioQueue.length){
    const delay=Math.max(1,Math.ceil((announceActiveSlot.endSec-nowSec)*1000));
    const timer=setTimeout(()=>{announceQueueTimers.delete(timer);drainAnnounceAudio();},delay);
    announceQueueTimers.add(timer);
  }
}
function playAnnounceBatch(batch){
  // GAP-552: orig-ref banner @1638214. Visual backlog is independent of voice/SFX.
  for(const {event,pairedKill} of [...batch].sort((a,b)=>b.prio-a.prio))showAnnounceBanner(event,pairedKill);
  const entries=batch.map(({event,pairedKill,prio})=>({key:event.key,priority:prio,event,pairedKill}));
  const nowSec=performance.now()/1000;
  refreshAnnounceSlots(nowSec);
  const {interrupt,plays}=planAnnounceBatch(entries,nowSec,announceSlots);
  if(interrupt)clearAnnounceAudio();
  const group={receivedSec:nowSec,accepted:0,voiceDone:false,remaining:entries.filter(entry=>!plays.some(play=>play.entry===entry))};
  announceAudioQueue.push(...plays.map(play=>({play,group})));
  drainAnnounceAudio();
}
function clearAnnounceAudio(){
  for(const timer of announceQueueTimers)clearTimeout(timer);announceQueueTimers.clear();announceSlots=[];
  announceAudioQueue.length=0;announceActiveSlot=null;
  audio.voice?.stop();
}
const ANNOUNCE_PENDING_MAX=4;
let pendingVisualAnnounces=[],seenVisualAnnounces=new Set(),announceInterruptTimer=null;
function announceIsTerminal(b){return b.key==='victory'||b.key==='defeat';}
// GAP-551: orig-ref @1638214/@1641500. Only pair kill-related announces, never an objective/ace.
function pairedAnnounceKill(match,e){
  if(!['first_blood','double_kill','triple_kill','quadra_kill','penta_kill','killing_spree','unstoppable','legendary','shutdown'].includes(e.key))return null;
  const actor=extractActorName(e.text),killerId=e.killerId??e.unitId;
  if(killerId==null&&!actor)return null;
  // World emits kill before its announce at the same simulation time (sim.js:3938-3944).
  // The earlier event may have been consumed in a previous HUD tick.
  for(let i=match.events.length-1;i>=0;i--){
    const k=match.events[i];
    if(k.id>=e.id)continue;
    if(k.time!==e.time)break;
    if(k.type!=='kill')continue;
    if(k.team!==e.team||k.killerId==null||k.victimId==null)return null;
    if(killerId!=null&&k.killerId!==killerId)return null;
    if(e.victimId!=null&&k.victimId!==e.victimId)return null;
    if(actor&&match.getEntity(k.killerId)?.name!==actor)return null;
    if(e.key==='first_blood'&&!k.firstBlood)return null;
    return k;
  }
  return null;
}
function visualAnnounceIdentity(e,pairedKill){
  if(pairedKill)return JSON.stringify([e.key,pairedKill.id,pairedKill.killerId,pairedKill.victimId,pairedKill.time]);
  return JSON.stringify([e.key,e.team,e.time??e.id,e.killerId??e.unitId??null,
    e.victimId??null,e.lane,e.tier,e.variant,e.streak,e.text]);
}
function queueVisualAnnounce(b){
  pendingVisualAnnounces.push(b);
  if(pendingVisualAnnounces.length>ANNOUNCE_PENDING_MAX){
    let weakest=0;
    for(let i=1;i<pendingVisualAnnounces.length;i++){
      const a=pendingVisualAnnounces[i],w=pendingVisualAnnounces[weakest];
      if(a.tier<w.tier||(a.tier===w.tier&&a.priority<w.priority))weakest=i;
    }
    pendingVisualAnnounces.splice(weakest,1);
  }
}
function nextVisualAnnounce(){
  let best=0;
  for(let i=1;i<pendingVisualAnnounces.length;i++)if(pendingVisualAnnounces[i].priority>pendingVisualAnnounces[best].priority)best=i;
  return pendingVisualAnnounces.splice(best,1)[0];
}
function clearAnnounceBanner(){
  clearAnnounceAudio();
  clearTimeout(announceBannerTimer);announceBannerTimer=null;
  clearTimeout(announceBannerOutTimer);announceBannerOutTimer=null;
  clearTimeout(announceInterruptTimer);announceInterruptTimer=null;
  activeAnnounce=null;pendingVisualAnnounces=[];seenVisualAnnounces.clear();
  const wrap=$('#announce-banner-wrap');
  if(wrap){wrap.innerHTML='';wrap.hidden=true;}
  $('#hud')?.classList.remove('has-announce-banner');
}
function showAnnounceBanner(e,pairedKill=null){
  const b=buildAnnounceBannerSpec(e,pairedKill);
  if(!b)return false;
  // GAP-551: absorb identical visual announcements, without dropping the audio input.
  const identity=visualAnnounceIdentity(e,pairedKill);
  if(seenVisualAnnounces.has(identity))return false;
  seenVisualAnnounces.add(identity);
  if(seenVisualAnnounces.size>64)seenVisualAnnounces.delete(seenVisualAnnounces.values().next().value);
  if((activeAnnounce&&announceIsTerminal(activeAnnounce))||pendingVisualAnnounces.some(announceIsTerminal))return false;
  if(pairedKill&&pairedKill.victimId===world?.player?.id){
    const suffix=b.key==='first_blood'?'':b.title;
    if(mergeKillBannerDeath(world,pairedKill.id,suffix))return true;
    if(fallbackKillPending?.sticky&&fallbackKillPending.eventId===String(pairedKill.id)){
      if(suffix)fallbackKillPending.text+=` · ${suffix}`;
      return true;
    }
    if(battle.dataset.deathBanner==='1'&&$('#kill-banner').dataset.killEventId===String(pairedKill.id)&&!$('#kill-banner').hidden){
      if(suffix)$('#kb-text').textContent+=` · ${suffix}`;
      return true;
    }
  }
  // Terminal clears lower backlog as before, but even it respects current minimum dwell.
  if(announceIsTerminal(b))pendingVisualAnnounces=[];
  if(!activeAnnounce)return renderVisualAnnounce(b);
  queueVisualAnnounce(b);
  planVisualAnnounceInterrupt();
  return true;
}
function planVisualAnnounceInterrupt(){
  clearTimeout(announceInterruptTimer);announceInterruptTimer=null;
  const current=activeAnnounce;
  if(!current||current.exiting||!pendingVisualAnnounces.some(b=>b.priority>current.priority))return;
  const delay=current.minUntil-performance.now();
  if(delay>0){announceInterruptTimer=setTimeout(planVisualAnnounceInterrupt,Math.ceil(delay));return;}
  exitVisualAnnounce(current);
}
function exitVisualAnnounce(b){
  if(activeAnnounce!==b||b.exiting)return;
  b.exiting=true;
  clearTimeout(announceBannerTimer);announceBannerTimer=null;
  clearTimeout(announceInterruptTimer);announceInterruptTimer=null;
  const wrap=ensureAnnounceBannerWrap();
  markBannerOut(wrap.querySelector('#announce-banner'),b.outMs);
  announceBannerOutTimer=setTimeout(()=>{
    if(activeAnnounce!==b)return;
    announceBannerOutTimer=null;activeAnnounce=null;
    const mayAdvance=screen==='battle'&&world===b.match&&!announceIsTerminal(b)&&
      (!world?.winner||pendingVisualAnnounces.some(announceIsTerminal));
    if(mayAdvance&&pendingVisualAnnounces.length){renderVisualAnnounce(nextVisualAnnounce());return;}
    if(screen==='battle'&&world===b.match&&world?.winner&&announceIsTerminal(b))clearAnnounceAudio();
    pendingVisualAnnounces=[];
    wrap.innerHTML='';wrap.hidden=true;
    $('#hud')?.classList.remove('has-announce-banner');
  },b.outMs);
}
function renderVisualAnnounce(b){
  const wrap=ensureAnnounceBannerWrap(),timing=bannerTierTiming(b.tier);
  const duration=timing.duration*1000,outMs=timing.out*1000;
  const rays=b.tier>=3?'<i class="ab-rays" aria-hidden="true"></i>':'';
  const sparks=b.tier>=4?'<i class="ab-spark" aria-hidden="true"></i>'.repeat(4):'';
  wrap.innerHTML=`<div id="announce-banner" class="announce-banner is-${b.tone} is-t${b.tier}" data-key="${escape(b.key)}" data-tone="${b.tone}" data-tier="${b.tier}" data-duration="${duration}" data-priority="${b.priority}">${rays}${sparks}<div class="ab-text"><div class="ab-title" id="ab-title">${escape(b.title)}</div>${b.subHTML?`<div class="ab-sub" id="ab-sub">${b.subHTML}</div>`:''}</div></div>`;
  wrap.hidden=false;
  $('#hud').classList.add('has-announce-banner');
  const current={...b,match:world,minUntil:performance.now()+timing.minStay*1000,outMs};
  activeAnnounce=current;
  announceBannerTimer=setTimeout(()=>exitVisualAnnounce(current),duration);
  // The next pending priority may outrank this item (for example, after a same-tier exit).
  planVisualAnnounceInterrupt();
  return true;
}
function shakeStrengthForPos(pos,nearAmount,farFloor=0){
  if(!pos||!renderer?.camera)return nearAmount;
  const {camera,targetX,targetZ,groundOffset=0}=renderer;
  // WebGL raises its look-at along the view ray. Use the corresponding ground focus.
  const x=targetX??camera.x,y=targetZ==null?camera.y:targetZ-groundOffset*(renderer.viewSign??1);
  const dist=Math.hypot(pos.x-x,pos.y-y);
  const atten=dist<=12?1:dist>=32?0:1-(dist-12)/20;
  return farFloor+(nearAmount-farFloor)*atten;
}
function resetDelayedShakes(){
  delayedShakes.length=0;
  shakeTime=0;
}
function queueShake(pos,amount,delay){
  delayedShakes.push({pos,amount,at:shakeTime+delay});
}
function stepDelayedShakes(dt){
  if(dt<=0)return;
  shakeTime+=dt;
  let pending=0;
  for(const shake of delayedShakes){
    if(shake.at<=shakeTime+1e-9){
      const strength=shakeStrengthForPos(shake.pos,shake.amount);
      if(strength>0)renderer.shake(strength);
    }else delayedShakes[pending++]=shake;
  }
  delayedShakes.length=pending;
}
function hitShakeAmount(hit,playerId){
  if(!hit)return 0;
  const involvesPlayer=hit.sourceId===playerId||hit.targetId===playerId;
  if(hit.kind==='ult'&&hit.heroId==='tank')return involvesPlayer?.45:.3;
  if(hit.kind==='ult'&&hit.heroId==='fighter')return involvesPlayer?.3:.15;
  if(hit.kind==='ult'&&hit.heroId==='assassin')return involvesPlayer?.4:.25;
  if(hit.kind==='dash'&&(hit.heroId==='assassin'||hit.heroId==='fighter'||hit.heroId==='marksman'))return hit.sourceId===playerId?(hit.amount||.08):0;
  if(hit.kind==='flash')return hit.sourceId===playerId?(hit.amount||.08):0;
  if(hit.kind==='skill')return involvesPlayer?.12:.06;
  if(hit.kind==='tower')return hit.targetId===playerId?.1:0;
  if(hit.kind==='basic')return hit.critical&&involvesPlayer?.12:0;
  return 0;
}
function drainHitShakes(){
  const list=world?.hitShakes;
  if(!Array.isArray(list)||!list.length)return 0;
  const pid=world.player?.id;
  // GAP-124: orig-ref/index.html shake @879816 / WL.shake @671065.
  // Attenuate each impact before summing; the renderer caps existing trauma.
  let total=0;
  for(const h of list){
    const base=hitShakeAmount(h,pid);
    if(base<=0)continue;
    const pos=Number.isFinite(h.x)&&Number.isFinite(h.y)?h:null;
    const strength=shakeStrengthForPos(pos,base,0);
    if(strength>0)total+=strength;
  }
  list.splice(0);
  return Math.min(1,total);
}
function consumeHitShakes(){
  const total=drainHitShakes();
  if(total>0)renderer?.shake?.(total);
  return total;
}
// Keep the projected direction, but move an edge marker clear of the actual HUD boxes.
function fitEdgeGuide(el,m){
  const parts=[el.querySelector('.ga-arrow'),$('#guide-label')].map(e=>e.getBoundingClientRect());
  const box={left:Math.min(...parts.map(r=>r.left)),right:Math.max(...parts.map(r=>r.right)),
    top:Math.min(...parts.map(r=>r.top)),bottom:Math.max(...parts.map(r=>r.bottom))};
  const frame=battle.getBoundingClientRect(),gap=4;
  const blockers=['#minimap','.mini-tools','#scorebar','#wave-time','#objective','.hud-top-right',
    '#hero-card','#joystick','#skill-controls','#hud-autobuy','#quick-buy']
    .map(s=>$(s).getBoundingClientRect()).filter(r=>r.width>0&&r.height>0);
  const clear=(dx,dy)=>box.left+dx>=frame.left+gap&&box.right+dx<=frame.right-gap&&
    box.top+dy>=frame.top+gap&&box.bottom+dy<=frame.bottom-gap&&
    blockers.every(r=>box.right+dx<=r.left-gap||box.left+dx>=r.right+gap||
      box.bottom+dy<=r.top-gap||box.top+dy>=r.bottom+gap);
  if(clear(0,0))return;
  const xs=[0,frame.left+gap-box.left,frame.right-gap-box.right],
    ys=[0,frame.top+gap-box.top,frame.bottom-gap-box.bottom];
  for(const r of blockers){
    xs.push(r.left-gap-box.right,r.right+gap-box.left);
    ys.push(r.top-gap-box.bottom,r.bottom+gap-box.top);
  }
  let best=null,distance=Infinity;
  for(const dx of xs)for(const dy of ys){
    const d=dx*dx+dy*dy;
    if(d<distance&&clear(dx,dy)){best={dx,dy};distance=d;}
  }
  if(best)el.style.transform=`translate(${m.x+best.dx}px,${m.y+best.dy}px)`;
}
function updateGuideArrow(){
  const el=$('#guide-arrow');
  const target=world&&renderer&&settings.objectiveHints?objectiveTarget(world):null;
  if(!target){el.hidden=true;guideWasEdge=false;return;}
  const s=renderer.worldToScreen(target.x,target.y);
  const m=guideArrowModel({sx:s.x,sy:s.y,w:renderer.width,h:renderer.height,wasEdge:guideWasEdge,behind:s.behind});
  if(!m){el.hidden=true;guideWasEdge=false;return;}
  guideWasEdge=m.mode==='edge';
  el.hidden=false;
  el.classList.toggle('is-edge',m.mode==='edge');el.classList.toggle('is-on',m.mode==='on');
  el.style.transform=`translate(${m.x}px,${m.y}px)`;
  el.style.setProperty('--ga-angle',`${m.angleDeg}deg`);
  if(m.mode==='edge'){
    const label=$('#guide-label'),text=`${target.label} ${Math.round(Math.hypot(target.x-world.player.x,target.y-world.player.y))}`;
    if(label.textContent!==text)label.textContent=text;
    fitEdgeGuide(el,m);
  }
}
function syncAimCancel(){
  const s=aimCancelState(aimDragging,aimSlot,aimCancel),el=$('#aim-cancel');
  el.classList.toggle('is-on',s.visible);el.classList.toggle('is-hot',s.hot);
}
let buffSig='';
let hudPrevLevel=null,hudPrevItems=null,levelUpTimer=null;const newItemTimers=new Map();
function resetHudAcquisitionFeedback(){
  hudPrevLevel=hudPrevItems=null;clearTimeout(levelUpTimer);levelUpTimer=null;
  $('#hero-card').classList.remove('is-up');
  for(const timer of newItemTimers.values())clearTimeout(timer);
  newItemTimers.clear();
}
function updateBuffs(){
  const box=$('#buffs'),list=buffModel(world);
  const sig=list.map(b=>`${b.id}:${b.stacks}`).join('|');
  if(sig!==buffSig){
    buffSig=sig;box.replaceChildren();
    for(const b of list){
      const el=document.createElement('span');
      el.className=`buff is-${b.kind}`;el.dataset.id=b.id;
      el.innerHTML=`<i class="buff-ico"></i><b class="buff-stacks"></b>`;
      el.querySelector('.buff-ico').textContent=b.icon;
      box.appendChild(el);
    }
  }
  list.forEach((b,i)=>{
    const el=box.children[i];if(!el)return;
    el.style.setProperty('--t',String(b.fraction));
    el.title=buffTooltip(b);
    el.querySelector('.buff-stacks').textContent=b.stacks>1?String(b.stacks):'';
  });
}

let healthTrail=null,healthTrailAt=null;
const openingTips=$('#opening-tips');
let tipsTimer;
function showOpeningTips(){
  clearTimeout(tipsTimer);
  openingTips.classList.remove('is-leaving');
  openingTips.classList.toggle('touch',matchMedia('(pointer: coarse)').matches||navigator.maxTouchPoints>0);
  openingTips.hidden=false;
  $('#close-tips').disabled=false;
}
function dismissOpeningTips(){
  if(openingTips.hidden||openingTips.classList.contains('is-leaving'))return;
  openingTips.classList.add('is-leaving');
  $('#close-tips').disabled=true;
  tipsTimer=setTimeout(()=>{openingTips.hidden=true;},200);
}
$('#close-tips').addEventListener('click',dismissOpeningTips);

const autoBuyButton=$('#hud-autobuy');
autoBuyButton.addEventListener('click',()=>openShop());

// Manual recommendations are display-only; actual auto-purchase toasts keep their own lifetime.
let recommendationWindow=null;
function updateAutoBuy(model,now=performance.now()){
  if(model?.warn){
    const key=`${model.item.id}:${model.price}`;
    if(recommendationWindow?.world!==world||recommendationWindow?.key!==key)
      recommendationWindow={world,key,since:null};
    // The fountain quick-buy button takes precedence; start counting only when shown.
    if(!quickButton.hidden){autoBuyButton.hidden=true;return;}
    recommendationWindow.since??=now;
    if(now-recommendationWindow.since>=10000)model=null;
  }else recommendationWindow=null;
  autoBuyButton.hidden=!model;
  if(!model)return;
  const {item,price,warn,tag}=model;
  autoBuyButton.classList.toggle('is-warn',warn);
  if(autoBuyButton.dataset.id!==item.id){
    autoBuyButton.dataset.id=item.id;
    autoBuyButton.innerHTML=`${iconSVG(item.id,{color:item.color})}<strong>${escape(item.name)}</strong><span></span>`;
  }
  const label=autoBuyButton.querySelector('span'), text=`${tag} · ◈ ${price}`;
  if(label.textContent!==text)label.textContent=text;
}

function shopbarState(player){
  const next=buildSteps(player).find(step=>step.next);
  const offer=next && shopOffer(player,next.item);
  return {
    item:next?.item, offer,
    ready:!player.autoBuy && !!offer && !offer.reason,
    saving:player.autoBuy && !!offer,
    progress:offer?.ratio ?? 0
  };
}

function updateShopbar(player){
  const button=$('#shop-bag'), state=shopbarState(player), open=modalType==='shop';
  button.classList.toggle('is-ready',state.ready);
  button.classList.toggle('is-saving',state.saving);
  button.classList.toggle('is-open',open);
  button.setAttribute('aria-expanded',String(open));
  button.style.setProperty('--p',String(state.progress));
  return state;
}

// GAP-137: orig-ref/index.html @125700 (visibility and killer gate).
// Keep personal cues immediate; other deaths use the victim's available team sight
// and position. The event has no death-time visibility/position snapshot.
function playKillSound(e,p){
  if(e.victimId===p.id){audio.play('death');return;}
  if(e.killerId===p.id){audio.play('kill');return;}
  const victim=world.getEntity(e.victimId);
  if(!victim)return;
  if(victim.team!==p.team&&(victim.visibleTo?.[p.team]!==true||victim.invisibleTimer>0))return;
  audio.play('kill',e.team,victim,p);
}
// Scores bump independently. The shop balance is a plain, live counter.
function updateHudCounters(match,gold){
  const entries=[[$('#blue-score'),match.score.blue,$('#blue-score'),'is-bump',500],
    [$('#red-score'),match.score.red,$('#red-score'),'is-bump',500]];
  const balance=$('#gold');
  if(balance.textContent!==gold)balance.textContent=gold;
  const previous=updateHudCounters.previous;
  const sameMatch=previous?.match===match;
  const timers=updateHudCounters.timers??=new WeakMap();
  for(const [node,value,target,cls,ms] of entries){
    const text=String(value);
    const changed=sameMatch&&previous.values.get(node)!==text;
    node.textContent=text;
    if(!sameMatch||changed){
      clearTimeout(timers.get(target));timers.delete(target);target.classList.remove(cls);
      if(changed){
        void target.offsetWidth;target.classList.add(cls);
        timers.set(target,setTimeout(()=>{target.classList.remove(cls);timers.delete(target);},ms));
      }
    }
  }
  updateHudCounters.previous={match,values:new Map(entries.map(([node,value])=>[node,String(value)]))};
}
function updateHUD(){
  syncBattleState();
  if(!world)return;const p=world.player;
  if(!openingTips.hidden&&(world.wave>0||world.winner))dismissOpeningTips();
  $('#match-time').textContent=fmt(world.time);
  $('#wave-time').textContent=waveCountdown(world);$('#objective-text').textContent=objectiveText(world);syncObjectiveHints();
  updateGuideArrow();syncAimCancel();updateBuffs();
  const gold=Math.floor(p.gold).toLocaleString('en-US');
  const shopState=updateShopbar(p);
  if(!world.winner)updateQuickBuy(); // Let the visible offer fade with the shop buttons.
  updateAutoBuy(autoBuyModel(shopState));
  renderCombatRecord(p, $('#kda'), $('#cs'));
  updateHudCounters(world,gold);
  const offense=primaryOffenseStat(p);
  const stats=$('.hc-stats'),tip=statsTooltip(p);
  if(stats.title!==tip)stats.title=tip;
  $('#player-level').textContent=p.level;$('#stat-offense-label').textContent=offense.label;$('#stat-ad').textContent=offense.value;$('#stat-armor').textContent=Math.round(p.armor);$('#stat-mr').textContent=Math.round(p.mr);$('#stat-speed').textContent=(Math.round(p.speed*10)/10).toFixed(1);
  if(levelUpTriggered(hudPrevLevel,p.level)){
    const card=$('#hero-card');card.classList.remove('is-up');void card.offsetWidth;card.classList.add('is-up');
    clearTimeout(levelUpTimer);levelUpTimer=setTimeout(()=>card.classList.remove('is-up'),LEVEL_UP_MS);
  }
  hudPrevLevel=p.level;
  const health=healthBarModel(p);
  $('#health-fill').style.width=`${health.hpPct}%`;$('#mana-fill').style.width=`${clamp(p.mp/p.maxMp*100,0,100)}%`;
  const shieldEl=$('#health-shield');shieldEl.style.left=`${health.shieldLeftPct}%`;shieldEl.style.width=`${health.shieldPct}%`;
  $('#health-bar').style.setProperty('--hp-tick',`${health.tickPct.toFixed(3)}%`);
  $('#health-text').textContent=health.text;$('#mana-text').textContent=`${Math.floor(p.mp)}/${Math.floor(p.maxMp)}`;
  if(healthTrailAt!==null&&world.time<healthTrailAt)healthTrail=null;
  const trailDt=healthTrailAt===null?0:clamp(world.time-healthTrailAt,0,.25);healthTrailAt=world.time;
  healthTrail=stepHealthTrail(healthTrail,p.hp,p.maxHp,trailDt);
  $('#health-trail').style.width=`${clamp(healthTrail.value/health.denom*100,0,100)}%`;
  const healthBar=$('#health-bar');healthBar.classList.toggle('is-low',health.lowClass==='is-low');healthBar.classList.toggle('is-mid',health.lowClass==='is-mid');
  $('#lowhp').classList.toggle('is-on',health.lowHpOn);
  $('#xp-fill').style.width=`${p.level>=15?100:clamp((p.xp||0)/(p.xpToNext||1)*100,0,100)}%`;
  const xpTip=xpTooltip(p);$('#xp-bar').title=xpTip;$('#player-level').title=xpTip;
  const cdText=cd=>cd>=1?String(Math.ceil(cd)):cd.toFixed(1),heroDef=getHero(p.heroId);
  $$('.sk-skill[data-skill]').forEach(btn=>{const slot=Number(btn.dataset.skill),cd=p.cooldowns[slot]||0,rank=p.skillLevels?.[slot]??1,locked=!rank,cooling=!locked&&cd>.05;
    const sDef=heroDef.skills[slot],baseCd=sDef?.cooldowns?.[Math.max(0,rank-1)]??sDef?.cooldown??1,maxCd=Math.max(.1,baseCd*(1-(p.cdr||0)));
    const {lowMana,cost}=skillManaState(sDef,rank,p.mp);
    btn.setAttribute('aria-label',`${sDef.name}（${sDef.key}）${lowMana?`，法力不足，需要 ${cost} 点法力`:''}`);
    const banned=!locked&&p.stunTimer>0;
    btn.classList.toggle('is-ban',banned);
    btn.classList.toggle('is-mana',lowMana);
    btn.querySelectorAll('.sf-hud__sk-pips > i').forEach((pip,i)=>pip.classList.toggle('is-lit',i<rank));
    btn.classList.toggle('locked',locked);btn.classList.toggle('on-cooldown',cooling);btn.classList.toggle('aiming',slot===aimSlot);btn.querySelector('.cooldown').textContent=cooling?cdText(cd):'';
    btn.style.setProperty('--cd-pct',cooling?`${clamp(cd/maxCd*100,0,100).toFixed(1)}%`:'0%');
    btn.setAttribute('aria-disabled',String(locked||!p.alive||cooling||lowMana||banned));
  });
  for(const [id,cd,maxCd] of [['flash',p.flashCooldown,110],['heal',p.healCooldown,60]]){const b=$('#'+id),cooling=cd>.05;b.classList.toggle('on-cooldown',cooling);b.querySelector('.cooldown').textContent=cooling?cdText(cd):'';b.style.setProperty('--cd-pct',cooling?`${clamp(cd/maxCd*100,0,100).toFixed(1)}%`:'0%');b.setAttribute('aria-disabled',String(cooling||!p.alive));}
  $('#recall').classList.toggle('channeling',p.recallTimer>0);
  $('#skill-controls').classList.toggle('dead',!p.alive);battle.classList.toggle('player-dead',!p.alive&&!world.winner);
  const fresh=new Set(newItemSlots(hudPrevItems,p.items));
  $$('#inventory button').forEach((btn,i)=>{const id=p.items[i]||'';if(btn.dataset.item!==id){btn.dataset.item=id;btn.classList.toggle('filled',!!id);btn.innerHTML=id?iconSVG(id,{color:'#e6cc8b'}):'';btn.title=itemTooltip(getItem(id));btn.setAttribute('aria-label',id?`${getItem(id)?.name}，查看商店`:`空装备栏 ${i+1}`);
    if(fresh.has(i)){btn.classList.remove('is-new');void btn.offsetWidth;btn.classList.add('is-new');clearTimeout(newItemTimers.get(i));newItemTimers.set(i,setTimeout(()=>btn.classList.remove('is-new'),NEW_ITEM_MS));}
    else{btn.classList.remove('is-new');clearTimeout(newItemTimers.get(i));}
  }});
  hudPrevItems=[...p.items];
  $$('#team-strip .ts-mate').forEach(el=>{const m=world.getEntity(Number(el.dataset.mate));if(!m)return;el.classList.toggle('down',!m.alive);el.querySelector('b').style.width=`${clamp(m.hp/m.maxHp*100,0,100)}%`;el.querySelector('em').textContent=m.alive?'':Math.ceil(m.respawnTimer||0);});
  const channel=$('#channel'),recalling=p.recallTimer>0;
  channel.hidden=!recalling;
  channel.classList.toggle('is-on',recalling);
  if(recalling)channel.style.setProperty('--p',1-p.recallTimer/5);
  const dead=!p.alive&&!world.winner;
  if(dead&&$('#respawn').hidden){
    const d=deathLines(world,settings.autoBuy), assists=$('#death-assists');
    $('#death-killer').textContent=d.killer;
    $('#death-tip').textContent=d.tip;
    assists.hidden=!d.assists.length;
    assists.innerHTML=assists.hidden?'':'<span class="death-assists-label">助攻</span>'+d.assists.map(a=>world.getEntity(a.id)).filter(Boolean).map(h=>feedFace(h,'assist')).join('');
    deathRingTotal=Math.max(1,p.respawnTimer||0);
  }
  $('#respawn').hidden=!dead;
  if(dead){
    deathRingTotal=Math.max(deathRingTotal,p.respawnTimer||0);
    $('#death-ring').style.setProperty('--p',String(respawnRingProgress(p.respawnTimer||0,deathRingTotal)));
    $('#respawn-time').textContent=Math.ceil(p.respawnTimer||0);
  }else if(battle.dataset.deathBanner==='1'){
    battle.dataset.deathBanner='0';
    if($('#kill-banner').dataset.feedbackOwned!=='1')setKillBannerVisible(false);
  }
  battle.dataset.playerX=p.x.toFixed(2);battle.dataset.playerY=p.y.toFixed(2);battle.dataset.playerAlive=String(p.alive);battle.dataset.matchTime=world.time.toFixed(2);battle.dataset.matchState=world.winner?'finished':world.paused?'paused':'running';battle.dataset.entityCount=String(world.entities.length);
  if(!world.winner)updateQuickBuy(); // Let the visible offer fade with the shop buttons.
  if(modalType==='shop'){
    if(p.items.join()!==shopInventoryKey)renderShop();
    else if(Math.floor(p.gold)!==lastShopBalance)updateShopMoney();
  }
  if(modalType==='scoreboard'&&world.time-lastBoard>.25){updateScoreboard();lastBoard=world.time;}
  if(tutorialStep===0&&tutorialStart&&Math.hypot(p.x-tutorialStart.x,p.y-tutorialStart.y)>2)advanceTutorial('move');
  for(const fx of world.effects){
    if(fx.id<=lastSoundEffect)continue;
    lastSoundEffect=fx.id;
    if(audio.basicEffects.has(fx))continue;
    const playImpact=(name,delay)=>{
      const point={x:fx.toX??fx.x,y:fx.toY??fx.y};
      setTimeout(()=>{if(world?.player===p&&screen==='battle'&&!document.hidden)audio.play(name,fx.team,point,p);},delay);
    };
    if(fx.kind==='hit'){audio.play(fx.critical?'hit_crit':fx.dtype==='magic'?'hit_magic':'hit_physical',fx.team,fx,p);}
    else if(fx.kind==='cast'&&!fx.zone&&fx.heroId){
      if(fx.unitId!==p.id)audio.play(skillSoundName(fx.heroId,fx.slot),fx.team,fx,p);
      if(fx.heroId==='tank'&&fx.slot===2)playImpact('fx_tank_ult_land',650);
      if(fx.heroId==='assassin'&&fx.slot===2)playImpact('fx_assassin_ult_strike',350);
    }
    else if(fx.vfx==='tank_s1_impact')audio.play('fx_tank_s1_impact',fx.team,fx,p);
    else if(fx.vfx==='tank_shield_break')audio.play('fx_tank_shield_break',fx.team,fx,p);
    else if(fx.vfx==='mage_passive_burst')audio.play('fx_mage_passive_burst',fx.team,fx,p);
    else if(fx.vfx==='mage_s2_burst')audio.play('fx_mage_s2_burst',fx.team,fx,p);
    else if(fx.vfx==='mage_ult_wave')audio.play('fx_mage_ult_meteor',fx.team,fx,p);
    else if(fx.vfx==='marksman_s1_arrow'&&fx.stoppedOnHero)playImpact('fx_marksman_s1_hit',Math.round(Math.max(40,(fx.maxLife||fx.life||.15)*1000)));
    else if(fx.vfx==='marksman_s2_land')audio.play('fx_marksman_s2_land',fx.team,fx,p);
    else if(fx.vfx==='marksman_ult_wave')audio.play('fx_marksman_ult_tick',fx.team,fx,p);
    else if(fx.vfx==='assassin_s2_dagger'&&fx.hitTarget)playImpact('fx_assassin_s2_hit',Math.round(Math.max(40,(fx.maxLife||fx.life||.15)*1000)));
    else if(fx.vfx==='fighter_ult_tick')audio.play('fx_fighter_ult_tick',fx.team,fx,p);
    else if(fx.vfx==='fighter_s1_slash'||fx.vfx==='assassin_ult_strike'){}
    else if(fx.kind==='projectile'||fx.kind==='slash')audio.play('attack',fx.team,fx,p);
  }
  let pendingAnnounces=[];
  for(const e of world.events){if(e.id<=lastEventId)continue;lastEventId=e.id;
    if(e.viewSeatId!=null&&e.viewSeatId!==p.id)continue;
    if(['kill','tower','monster'].includes(e.type)){
      const feed=$('#killfeed'),row=buildFeedRow(e);
      if(row.classList.contains('has-faces')&&e.text){
        row.setAttribute('role','img');
        row.setAttribute('aria-label',e.text);
      }
      // GAP-547: new rows go at the bottom; evict the oldest, not the just-added row.
      feed.append(row);
      while(feed.children.length>4)feed.firstElementChild.remove();
      // GAP-548: orig-ref feed @1691375 / kf-out @1690108.
      setTimeout(()=>{
        if(!row.isConnected||row.parentElement!==feed)return;
        row.classList.add('is-out');
        setTimeout(()=>{if(row.parentElement===feed)row.remove();},420);
      },6500);
    }
    if(e.type==='kill'){playKillSound(e,p);
      if(e.victimId===p.id){showKillBanner(e,true);battle.dataset.deathBanner='1';}
      else{if(e.killerId===p.id||e.firstBlood)showKillBanner(e);}}
    if(e.type==='announce'){
      if(e.key==='epic_slain'){
        const variant=epicVariantKey(e),camp=MAP.camps?.find(c=>c.variant===variant);
        if(camp)queueShake(camp,variant==='star_colossus'?.4:.3,variant==='star_colossus'?1:1.8);
      }else if(e.key==='epic_spawn'){
        const variant=epicVariantKey(e),camp=MAP.camps?.find(c=>c.variant===variant);
        if(camp)queueShake(camp,variant==='star_colossus'?.3:.2,variant==='star_colossus'?1.1:1.7);
      }
      if(e.key&&ANNOUNCE_BANNERS[e.key]){
        // The simulation stores terminal labels from blue's view; keep the
        // shared event unchanged and resolve terminal feedback for this seat.
        const displayEvent=(e.key==='victory'||e.key==='defeat')&&(e.team==='blue'||e.team==='red')&&p.team==='red'
          ? {...e,key:e.team===p.team?'victory':'defeat'} : e;
        const prio=ANNOUNCE_PRIORITY[displayEvent.key]??0;
        const paired=pairedAnnounceKill(world,displayEvent);
        pendingAnnounces.push({event:displayEvent,pairedKill:paired,prio});
      }else if(e.text){announce(e.text);}
    }
    if(e.type==='tower'){
      audio.play('tower');advanceTutorial('push');
      const fallen=world.entities.find(u=>u.type==='tower'&&u.lane===e.lane&&u.tier===e.tier&&u.team!==e.team);
      renderer?.shake?.(shakeStrengthForPos(fallen,.45,0));
    }
    if(e.type==='respawn'){renderer?.shake?.(shakeStrengthForPos(p,.1,0));}
    if(e.type==='victory'){
      const core=world.entities.find(u=>u.type==='core'&&u.team!==e.team)||null;
      renderer?.shake?.(shakeStrengthForPos(core,.25,0));
      queueShake(core,.5,.5);
      for(let i=1;i<=7;i++)queueShake(core,.15,.5+i*.27);
    }
    // GAP-156: orig-ref/index.html fx_level_up @76042; use the existing dedicated local cue.
    if(e.type==='level'&&(e.unitId!=null?e.unitId===p.id:e.isPlayer)){audio.play('level_up');announce(e.text);}
    if(e.type==='purchase'){notify(e.text,'good');advanceTutorial('shop');}
    if(e.type==='reject'||e.type==='buff')notifyBattleToast(e,p);
    if(e.type==='gold'&&(e.unitId!=null?e.unitId===p.id:e.isPlayer)){audio.play(e.amount>=200?'coin_big':'coin');}
  }
  consumeHitShakes();
  if(pendingAnnounces.length)playAnnounceBatch(pendingAnnounces);
}

const tutorialSteps=[
  {key:'move',title:'移动',text:'按 W A S D 移动，或鼠标右键点地面。',touchText:'拖动左下角摇杆移动英雄，松开摇杆停止。'},
  {key:'attack',title:'普攻',text:'右键点敌人，或按空格 / 右下角普攻键攻击最近目标。',touchText:'轻点敌方单位或右下角普攻按钮，攻击最近的目标。'},
  {key:'skill',title:'技能',text:'按 Q / E / R 进入技能瞄准，再点击释放。',touchText:'轻点技能按钮施放；按住并拖动技能按钮可调整瞄准方向。'},
  {key:'shop',title:'装备',text:'点击小地图下方的钱袋（P）打开商店，购买装备。',touchText:'点击小地图下方的钱袋打开商店，选择装备购买。'},
  {key:'push',title:'推塔',text:'跟随小兵依次摧毁三座塔，破高地后拆水晶。B 回城、F 闪现、G 疗伤。',touchText:'跟随己方小兵推进，依次摧毁防御塔与水晶；使用右侧技能按钮作战。'}
];
function resetTutorial(){
  tutorialStep=0;
  tutorialStart={x:world.player.x,y:world.player.y};
}
function showTutorial(){if(tutorialStep>=tutorialSteps.length){$('#tutorial').hidden=true;return;}const t=tutorialSteps[tutorialStep],touch=matchMedia('(pointer: coarse)').matches||navigator.maxTouchPoints>0;$('#tutorial').classList.toggle('touch',touch);$('#tutorial').hidden=false;$('#tutorial-title').textContent=t.title;$('#tutorial-text').textContent=touch?(t.touchText||t.text):t.text;$('#tutorial-steps').textContent=`${tutorialStep+1}/${tutorialSteps.length}`;$('#tutorial-next').textContent=tutorialStep===tutorialSteps.length-1?'开始战斗':'下一步';}
function advanceTutorial(key){if(!settings.tutorial||$('#tutorial').hidden)return;if(tutorialSteps[tutorialStep]?.key===key){tutorialStep++;showTutorial();}}
$('#tutorial-next').addEventListener('click',()=>{tutorialStep++;showTutorial();});$('#close-tutorial').addEventListener('click',()=>$('#tutorial').hidden=true);


function validateSavedSettings(values){
  const clean={};
  for(const [key,def] of Object.entries(DEFAULT_SETTINGS)){
    if(key==='cameraDistance'){clean[key]=readCameraDistance(values);clean.cameraDistanceVersion=CAMERA_DISTANCE_VERSION;continue;}
    const value=values[key];
    if(typeof value!==typeof def||(typeof def==='number'&&(!Number.isFinite(value)||value<0||value>1))||
      (key==='quality'&&!['high','medium','low'].includes(value)))throw new Error('存档设置数据损坏');
    clean[key]=value;
  }
  return clean;
}
function openSaveSlots(message=''){
  if(typeof coopBridge!=='undefined'&&coopBridge){notify('联机对局不支持本地存读档。','warn');return;}
  const inMatch=screen==='battle'&&!!world&&!world.winner;
  let store=null;
  try{store=window.localStorage;}catch{}
  const rows=SAVE_SLOTS.map(slot=>({slot,...readSaveSlot(store,slot)}));
  const rowHTML=rows.map(({slot,status,meta,message:problem})=>{
    const valid=status==='valid',empty=status==='empty',available=status!=='unavailable';
    const info=valid
      ? `<strong>${escape(getHero(meta.heroId).name)} · Lv.${meta.level}</strong><span>局内 ${fmt(meta.time)} · K/D/A ${meta.kills}/${meta.deaths}/${meta.assists}</span><small>保存于 ${escape(new Date(meta.savedAt).toLocaleString('zh-CN',{hour12:false}))}</small>`
      : `<strong>${empty?'空档位':escape(problem||'存档不可用')}</strong>`;
    const button=(action,label,enabled)=>`<button type="button" class="secondary" data-save-op="${action}" data-save-slot="${slot}" ${enabled?'':'disabled'}>${label}</button>`;
    return `<div class="save-slot"><span class="save-slot-num">档位 ${slot}</span><div class="save-slot-meta">${info}</div><div class="save-slot-actions">${inMatch?button('save',empty?'存档':'覆盖',available):''}${button('load','读档',valid)}${button('delete','删档',available&&!empty)}</div></div>`;
  }).join('');
  showModal('saves',`<div class="save-slot-list">${rowHTML}</div>`,{
    title:inMatch?'存档 / 读档':'继续对局 · 存档管理',wide:'save-modal',pause:inMatch,
    footer:'<div id="save-confirm-box" class="save-confirm-box" hidden><span id="save-confirm-text"></span><button type="button" class="primary" id="save-confirm">确认</button><button type="button" class="secondary" id="save-cancel">取消</button></div><p id="save-status" class="save-status" role="status"></p><button type="button" class="secondary" id="save-back">返回</button>'
  });
  const statusEl=$('#save-status'),confirmBox=$('#save-confirm-box');
  statusEl.textContent=message||(rows.some(r=>r.status==='unavailable')?'无法访问浏览器本地存储。':'存档仅保存在当前浏览器，共 5 个档位。');
  let pending=null;
  const cancel=()=>{pending=null;confirmBox.hidden=true;};
  $('#save-back').addEventListener('click',()=>{if(inMatch)openSettings();else closeModal();});
  $('#save-cancel').addEventListener('click',cancel);
  $$('#modal [data-save-op]').forEach(button=>button.addEventListener('click',()=>{
    const slot=Number(button.dataset.saveSlot),action=button.dataset.saveOp;
    const current=readSaveSlot(store,slot);
    if(current.status==='unavailable'){statusEl.textContent=current.message;cancel();return;}
    if(action==='load'&&current.status!=='valid'){openSaveSlots(current.message||'该档位为空');return;}
    if(action==='delete'&&current.status==='empty'){openSaveSlots('该档位为空');return;}
    pending={slot,action};
    $('#save-confirm-text').textContent=action==='save'
      ? (current.status==='empty'?`保存当前对局到档位 ${slot}？`:`覆盖档位 ${slot} 的原存档？`)
      : action==='load'?`读取档位 ${slot}？${inMatch?'当前未保存的进度将丢失。':''}`:`删除档位 ${slot}？此操作不可撤销。`;
    confirmBox.hidden=false;$('#save-confirm').focus({preventScroll:true});
  }));
  $('#save-confirm').addEventListener('click',event=>{
    if(!pending)return;
    const {slot,action}=pending;cancel();
    try{
      if(action==='save'){
        if(!inMatch||!world?.paused||world.winner)throw new Error('请先暂停进行中的对局');
        writeSaveSlot(store,slot,world,settings,{step:tutorialStep,start:tutorialStart,visible:!$('#tutorial').hidden});
        openSaveSlots(`档位 ${slot} 保存成功`);
      }else if(action==='delete'){
        deleteSaveSlot(store,slot);openSaveSlots(`档位 ${slot} 已删除`);
      }else{
        // Complete validation before touching the current match or its settings.
        const loaded=loadSaveSlot(store,slot);
        loaded.settings=validateSavedSettings(loaded.settings);
        if(loaded.tutorial.step>tutorialSteps.length)throw new Error('存档引导数据损坏');
        if(event.isTrusted)requestEntryDisplay();
        startMatch({resume:loaded});
      }
    }catch(err){
      const quota=err?.name==='QuotaExceededError'||err?.name==='NS_ERROR_DOM_QUOTA_REACHED';
      statusEl.textContent=quota?'存储空间不足，原存档未改变。请先删除不用的档位。':`操作失败：${err?.message||'本地存储不可用'}`;
    }
  });
}


const DISPLAY_QUALITY_HINTS = {
  high:'更高的分辨率上限、更多地面细节，设备支持时使用最高 4× 抗锯齿。',
  medium:'适中的分辨率上限和地面细节，设备支持时使用最高 2× 抗锯齿。',
  low:'较低的分辨率上限和基础地面细节，关闭抗锯齿以减轻渲染负担。'
};
function openSettings(){
  clickSound();const inMatch=screen==='battle'&&world&&!world.winner;
  const online=typeof coopBridge!=='undefined'&&coopBridge;
  const pct=v=>String(Math.round(v*100));
  showModal('settings',`${inMatch?(online?'<div class="pause-label">联机战斗继续进行</div>':'<div class="pause-label">对局已暂停</div>'):''}
    <section class="setting-section" aria-labelledby="setting-group-assist"><h3 id="setting-group-assist">对战辅助</h3><div class="setting-row"><div><strong>推荐出装</strong><small id="autobuy-note" aria-live="polite"></small></div><input id="setting-autobuy" aria-describedby="autobuy-note" type="checkbox" ${settings.autoBuy?'checked':''} aria-label="推荐出装"></div><div class="setting-row"><div><strong>当前目标提示</strong><small>在屏幕上方提示现在该做什么</small></div><input id="setting-objective-hints" type="checkbox" ${settings.objectiveHints?'checked':''} aria-label="当前目标提示"></div><div class="setting-row"><div><strong>新手引导</strong><small>开局一步步教操作；打完一局后自动关闭。</small></div>
    ${inMatch?'<button type="button" id="tutorial-replay" aria-live="polite">重看</button>':''}
    <input id="setting-tutorial" type="checkbox" ${settings.tutorial?'checked':''} aria-label="新手引导"></div></section>
    <section class="setting-section" aria-labelledby="setting-group-display"><h3 id="setting-group-display">画面</h3><div class="setting-row"><div><strong>画面质量</strong><small id="setting-quality-note" aria-live="polite">${DISPLAY_QUALITY_HINTS[settings.quality]}</small><small id="setting-adaptive-note">3D 战场会随帧率自动降低或恢复分辨率。</small></div><select id="setting-quality" aria-label="画面质量" aria-describedby="setting-quality-note setting-adaptive-note"><option value="high" ${settings.quality==='high'?'selected':''}>高</option><option value="medium" ${settings.quality==='medium'?'selected':''}>中</option><option value="low" ${settings.quality==='low'?'selected':''}>低</option></select></div><div class="setting-row"><div><strong>显示帧率</strong><small>在战场上显示当前运行帧率</small></div><input id="setting-fps" type="checkbox" ${settings.showFps?'checked':''} aria-label="显示帧率"></div><div class="setting-row"><div><strong>镜头震动</strong><small>防御塔与水晶摧毁、玩家阵亡、史诗野怪倒下及技能命中与暴击时轻微震动</small></div><input id="setting-camera-shake" type="checkbox" ${settings.cameraShake?'checked':''} aria-label="镜头震动"></div><div class="setting-row"><div><strong>屏幕方向</strong><small id="setting-screen-orientation-note">全屏入场或全屏选人时应用；设备不支持时可手动转动。</small></div><select id="setting-screen-orientation" aria-label="屏幕方向" aria-describedby="setting-screen-orientation-note"><option value="landscape" ${settings.screenOrientation!=='portrait'?'selected':''}>横屏（默认）</option><option value="portrait" ${settings.screenOrientation==='portrait'?'selected':''}>竖屏</option></select></div></section>
    <section class="setting-section" aria-labelledby="setting-group-audio"><h3 id="setting-group-audio">声音</h3><div class="setting-row"><div><strong>主音量</strong><small>控制游戏全部声音的总音量</small></div><div class="setting-slider"><input id="setting-volume" type="range" min="0" max="100" value="${pct(settings.masterVolume)}" aria-label="主音量"><span class="setting-val" id="setting-volume-val">${pct(settings.masterVolume)}</span></div></div><div class="setting-row"><div><strong>音效</strong><small>技能、攻击、播报与界面音效</small></div><div class="setting-slider"><input id="setting-sfx-volume" type="range" min="0" max="100" value="${pct(settings.sfxVolume)}" aria-label="音效"><span class="setting-val" id="setting-sfx-volume-val">${pct(settings.sfxVolume)}</span></div></div><div class="setting-row"><div><strong>音乐</strong><small>背景音乐音量（需开启背景音乐）</small></div><div class="setting-slider"><input id="setting-music-volume" type="range" min="0" max="100" value="${pct(settings.musicVolume)}" aria-label="音乐"><span class="setting-val" id="setting-music-volume-val">${pct(settings.musicVolume)}</span></div></div><div class="setting-row"><div><strong>背景音乐</strong><small>默认开启的合成配乐，可随时关闭</small></div><input id="setting-music" type="checkbox" ${settings.music?'checked':''} aria-label="背景音乐"></div><div class="setting-row"><div><strong>静音</strong><small>关闭全部声音</small></div><input id="setting-muted" type="checkbox" ${settings.muted?'checked':''} aria-label="静音"></div></section>
    <p class="setting-note">电脑使用键鼠，手机使用摇杆。设置和对战记录保存在当前浏览器。</p>`,{title:inMatch?'暂停与设置':'设置',wide:'settings-modal',pause:!!inMatch,footer:`<button class="setting-reset" id="settings-reset" type="button">恢复默认</button>${inMatch?'<button class="quit-link" id="quit-match" type="button">返回标题</button>':''}<button class="primary" id="settings-done" type="button">${inMatch?'继续对战':'完成'}</button>`});
  const saveEntry=document.createElement('button');
  saveEntry.type='button';saveEntry.className='secondary save-menu-entry';
  saveEntry.textContent=inMatch?'存档 / 读档':'读档 / 管理存档';
  saveEntry.addEventListener('click',()=>openSaveSlots());
  if(!online)$('#modal .modal-body').prepend(saveEntry);
  const syncAutoBuyNote=()=>{
    const note=autoBuyNote(settings.autoBuy,inMatch?world.player:null);
    const hint=$('#autobuy-note');
    hint.textContent=note.text;
    hint.classList.toggle('is-warn',note.warn);
  };
  syncAutoBuyNote();
  const replay=$('#tutorial-replay');
  let replayTimer;
  replay?.addEventListener('click',()=>{
    settings.tutorial=true;saveSettings();
    resetTutorial();showTutorial();
    replay.textContent='已从头开始';
    clearTimeout(replayTimer);
    replayTimer=setTimeout(()=>{replay.textContent='重看';},1600);
  });
  const syncControls=()=>{
    for(const [id,prop] of [['volume','masterVolume'],['sfx-volume','sfxVolume'],['music-volume','musicVolume']]){
      const val=pct(settings[prop]);$('#setting-'+id).value=val;$('#setting-'+id+'-val').textContent=val;
    }
    for(const [id,prop] of [['music','music'],['muted','muted'],['autobuy','autoBuy'],['objective-hints','objectiveHints'],['tutorial','tutorial'],['fps','showFps'],['camera-shake','cameraShake']])$('#setting-'+id).checked=settings[prop];
    $('#setting-quality').value=settings.quality;
    $('#setting-screen-orientation').value=settings.screenOrientation;
  };
  for(const [id,prop,preview] of [['volume','masterVolume',true],['sfx-volume','sfxVolume',true],['music-volume','musicVolume',false]]){
    const input=$('#setting-'+id),valEl=$('#setting-'+id+'-val');
    input.addEventListener('input',e=>{const n=clamp(Number(e.target.value)/100,0,1);settings[prop]=n;valEl.textContent=pct(n);if(prop==='musicVolume'&&n>0&&settings.music)audio.unlock();saveSettings();});
    if(preview)input.addEventListener('change',()=>{audio.unlock();audio.play('purchase');});
  }
  for(const [id,prop] of [['music','music'],['muted','muted'],['autobuy','autoBuy'],['objective-hints','objectiveHints'],['tutorial','tutorial'],['fps','showFps'],['camera-shake','cameraShake']])$('#setting-'+id).addEventListener('change',e=>{
    settings[prop]=e.target.checked;if(prop==='music'&&settings.music)audio.unlock();saveSettings();
    if(prop==='autoBuy'){
      if(world)(online||world).command({type:'autoBuy',enabled:settings.autoBuy});
      syncAutoBuyNote();
    }
    if(prop==='tutorial'&&inMatch){if(settings.tutorial){if(tutorialStep>=tutorialSteps.length)tutorialStep=0;showTutorial();}else $('#tutorial').hidden=true;}
  });
  const setScreenOrientation=value=>{
    settings.screenOrientation=normalizeScreenOrientation(value);
    storage.write(ORIENTATION_KEY,settings.screenOrientation);
  };
  const applyOrientationInDraft=()=>{
    if(online?.displayOrientation){online.displayOrientation(settings.screenOrientation);return;}
    if(screen==='selection'&&document.fullscreenElement&&document.fullscreenElement===appRoot)
      requestEntryDisplay();
  };
  $('#setting-screen-orientation').addEventListener('change',e=>{
    setScreenOrientation(e.target.value);
    applyOrientationInDraft();
  });
  $('#setting-quality').addEventListener('change', e=>{
    setDisplayQuality(e.target.value);
    $('#setting-quality-note').textContent=DISPLAY_QUALITY_HINTS[settings.quality];
  });
  $('#settings-reset').addEventListener('click',()=>{
    const {quality:_q,tutorial:_t,...resettable}=DEFAULT_SETTINGS;
    Object.assign(settings,resettable);
    setScreenOrientation(undefined);
    applyOrientationInDraft();
    if(world)(online||world).command({type:'autoBuy',enabled:settings.autoBuy});
    if(world)battleDisplayDirty=true;
    saveSettings();syncControls();syncAutoBuyNote();clickSound();
  });
  $('#settings-done').addEventListener('click',closeModal);
  $('#quit-match')?.addEventListener('click',()=>showQuit());
}
function showQuit(){
  // GAP-502: orig-ref @1493859 confirms in the existing paused settings dialog.
  const btn=$('#quit-match')||$('#confirm-quit');
  if(!btn||modalType!=='settings'||screen!=='battle'||!world||world.winner)return;
  const now=performance.now();
  if(Number(btn.dataset.confirmUntil)>now){
    clearTimeout(btn.quitTimer);closeModal({immediate:true});world=null;changeScreen('home');return;
  }
  clearTimeout(btn.quitTimer);
  btn.dataset.confirmUntil=String(now+3000);
  // Keep the existing confirm-action ID, but on the same focused button.
  btn.id='confirm-quit';btn.textContent='再点一次确认退出';btn.classList.add('danger');
  btn.style.color='#ffb4a8';btn.style.borderColor='#a64b42';
  btn.quitTimer=setTimeout(()=>{
    delete btn.dataset.confirmUntil;btn.id='quit-match';btn.textContent='返回标题';btn.classList.remove('danger');
    btn.style.color='';btn.style.borderColor='';
  },3000);
}

function openHelp(tab='keys'){
  if(!['keys','touch','win'].includes(tab))tab='keys';
  clickSound();showModal('help',`<div class="help-tabs"><button data-help="keys" class="${tab==='keys'?'active':''}">键盘鼠标</button><button data-help="touch" class="${tab==='touch'?'active':''}">触屏操作</button><button data-help="win" class="${tab==='win'?'active':''}">怎么赢</button></div><div id="help-content"></div>`,{title:'操作说明',pause:screen==='battle'});
  const tables={keys:[['W A S D','移动英雄'],['右键','移动到地面，或追击并攻击目标'],['Space','普通攻击附近目标'],['Q / E / R','进入技能瞄准；点击释放，右键取消'],['F / G / B','闪现 / 疗伤 / 回城'],['P','打开或关闭装备商店'],['Tab','按住查看双方战况'],['C','镜头回到英雄'],['V','循环切换战场视角（远 → 中 → 近 → 远）'],['Esc','取消瞄准、关闭面板或暂停']],touch:[['左侧摇杆','拖动控制英雄移动'],['攻击键','点击或按住攻击附近目标'],['技能键','轻触智能施放；拖动瞄准后松手释放'],['闪现 / 疗伤 / 回城','使用通用技能，回城需要保持原地'],['小地图','按住观察战场，松开回到英雄'],['商店 / 金币','点钱袋买装备，点右侧的视角键切换远、中、近'],['右上角暂停','暂停对局、调整设置']]};
  // GAP-447: orig-ref sf-howto @1522697 has a figure and numbered instructions.
  // The diagrams use only existing control labels; no original artwork is copied.
  const figures={
    keys:`<figure class="help-figure help-keys" aria-hidden="true"><div class="help-keypad"><kbd>W</kbd><div><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd></div></div><div class="help-keypad"><div><kbd>Q</kbd><kbd>E</kbd><kbd>R</kbd></div><kbd class="help-space">Space</kbd></div><figcaption>移动 · 技能 · 普攻</figcaption></figure>`,
    touch:`<figure class="help-figure help-touch" aria-hidden="true"><div class="help-touch-field"><div class="help-stick"><i></i></div><div class="help-touch-skills"><i>Q</i><i>E</i><i>R</i><b>攻</b></div></div><figcaption>左侧摇杆 · 右侧技能与攻击键</figcaption></figure>`,
    win:`<figure class="help-figure help-win" aria-hidden="true"><div class="help-win-path"><span>兵线</span><b>↓</b><span>防御塔</span><b>↓</b><span>水晶</span></div><figcaption>发育 · 推塔 · 摧毁水晶</figcaption></figure>`
  };
  const instructions=tab==='win'?'<ol class="help-objectives"><li class="objective-step"><span>Ⅰ</span><div><h3>跟随兵线，获得成长</h3><p>每 30 秒生成一波小兵。补刀、击败敌人、参与团战和打野都能获得金币与经验。升级解锁更强技能。</p></div></li><li class="objective-step"><span>Ⅱ</span><div><h3>推塔需要一步一步</h3><p>每路三座塔依次解锁。敌塔优先攻击小兵，但你攻击塔下敌方英雄会引来塔的仇恨。没有己方小兵时，防御塔会获得减伤。</p></div></li><li class="objective-step"><span>Ⅲ</span><div><h3>攻破高地，摧毁水晶</h3><p>摧毁任意一路高地塔，即可攻击敌方水晶。摧毁水晶获得胜利。阵亡后会在泉水复活，回城也能恢复生命与法力。</p></div></li></ol>':`<ol class="help-steps">${tables[tab].map(([a,b])=>`<li><strong>${escape(a)}</strong><span>${escape(b)}</span></li>`).join('')}</ol>`;
  $('#help-content').innerHTML=`<div class="help-layout">${figures[tab]}${instructions}</div>`;
  $$('[data-help]').forEach(btn=>btn.addEventListener('click',()=>openHelp(btn.dataset.help)));
}
function openJournal(){
  clickSound();const records=storage.read(typeof coopBridge!=='undefined'&&coopBridge?'sf-rebuild-history-coop':'sf-rebuild-history',[]);const rows=Array.isArray(records)?records.slice(0,20):[];
  showModal('journal',rows.length?rows.map(r=>`<div class="history-row ${r.won?'win':'loss'}"><strong>${r.won?'胜利':'失败'}</strong><span>${escape(r.hero)}<br><small>${escape(r.kda)} · ${escape(r.duration)}</small></span><span class="history-meta">${escape(r.date)}<br>${escape(r.difficulty)}</span></div>`).join(''):'<div class="history-empty"><span style="font-size:40px;color:#c3a65d">✦</span><strong>你的传奇，由此开始</strong>完成一场对局后，可在这里查看结果与战绩。</div>',{title:'对战记录'});
}
$$('[data-action]').forEach(btn=>btn.addEventListener('click',()=>({settings:openSettings,help:openHelp,journal:openJournal,saves:()=>openSaveSlots()}[btn.dataset.action])()));
$('#pause-button').addEventListener('click',openSettings);
async function toggleBattleFullscreen(){
  if(battleLocked())return;
  if(typeof coopBridge!=='undefined'&&coopBridge?.displayToggle){coopBridge.displayToggle();return;}
  try{
    if(document.fullscreenElement){displayGeneration++;await document.exitFullscreen();return;}
    if(!canFullscreen(appRoot)){notify('当前浏览器不支持全屏显示','warn');return;}
    const preferred=preferredScreenOrientation();
    const {applied,current,touch}=await presentGameDisplay(preferred);
    if(current&&!applied){
      if(document.fullscreenElement!==appRoot)notify('全屏请求被浏览器拒绝','warn');
      else if(touch)showRotationFallback(preferred);
    }
  }catch{notify('全屏请求被浏览器拒绝','warn');}
}
function syncFullscreenButton(){
  const active=(typeof coopBridge!=='undefined'&&coopBridge?.displayState?.()?.active)??(document.fullscreenElement===appRoot),button=$('#fullscreen-button');
  button.setAttribute('aria-pressed',String(active));
  button.setAttribute('aria-label',active?'退出全屏':'切换全屏');
  button.title=active?'退出全屏（Esc）':'切换全屏';
}
$('#fullscreen-button').addEventListener('click',()=>{if(battleLocked())return;clickSound();toggleBattleFullscreen();});
document.addEventListener('fullscreenchange',()=>{syncFullscreenButton();resize();});

const quickButton=$('#quick-buy');
function updateQuickBuy(){
  const offer=quickPurchase(world,modalType);
  quickButton.hidden=!offer;
  if(!offer)return;
  const {item,price,tag}=offer;
  if(quickButton.dataset.id===item.id && Number(quickButton.dataset.price)===price)return;
  quickButton.dataset.id=item.id;
  quickButton.dataset.price=price;
  quickButton.innerHTML=`${iconSVG(item.id,{color:item.color})}<strong>${escape(item.name)}</strong><span>${tag} · ◈ ${price}</span>`;
}
quickButton.addEventListener('click',()=>{
  const offer=quickPurchase(world,modalType);
  if(!offer || offer.item.id!==quickButton.dataset.id || offer.price!==Number(quickButton.dataset.price))return;
  const result=command({type:'purchase',itemId:offer.item.id});
  if(result.ok){notify(result.message,'good');updateHUD();}
});

let shopInventoryKey='',shopSellSelection=null;
const shopCategories=[['全部','全部'],['推荐','推荐'],['attack','攻击'],['magic','法术'],['defense','防御'],['boots','移动']];
function openShop(){
  if(!world||world.winner)return;clickSound();aimSlot=null;shopSellSelection=null;
  // GAP-501: orig-ref setOpen @1755984 resets the shop at every entrance.
  const steps=buildSteps(world.player);
  shopCategory='推荐';shopItemId=(steps.find(s=>s.next)||steps[0])?.item.id??ITEMS[0]?.id;
  showModal('shop','<div id="shop-prog" class="sf-hud__shop-prog"></div><div class="shop-layout"><nav id="shop-categories" class="shop-categories" aria-label="装备分类"></nav><div class="shop-grid" id="shop-grid"></div><aside class="item-detail" id="item-detail"></aside></div><div class="shop-inventory" id="shop-inventory"></div><p class="setting-note" style="margin-top:22px">装备上限 6 件 · 鞋类可升级 · 出售返还 60% 金币</p>',{title:'装备商店',wide:'shop-modal'});renderShop();
}
// GAP-499: orig-ref @1745400/@1749513/@1750336. A slot selection never sells by itself.
function selectedShopSale(player){
  const selection=shopSellSelection;
  if(!selection||player.items[selection.slot]!==selection.id)return null;
  const item=getItem(selection.id);
  return item?{...selection,item,value:Math.floor(item.price*.6),warn:!!player.autoBuy&&getHero(player.heroId).build.includes(item.id)}:null;
}
function selectShopSale(slot){
  const id=world?.player?.items[slot];
  if(modalType!=='shop'||!Number.isInteger(slot)||slot<0||slot>=6||!getItem(id))return false;
  shopSellSelection={slot,id};renderShop();return true;
}
function sellSelectedShopItem(){
  if(modalType!=='shop'||!world||world.paused||world.winner)return false;
  const sale=selectedShopSale(world.player);
  if(!sale){shopSellSelection=null;renderShop();return false;}
  const r=command({type:'sell',slot:sale.slot});
  if(!r.ok)return false;
  shopSellSelection=null;settings.autoBuy=world.player.autoBuy;saveSettings();notify(r.message,'good');renderShop();updateHUD();return true;
}
// GAP-500: orig-ref @1755776. Mouse and keyboard use the same guarded purchase.
function purchaseSelectedShopItem(){
  if(modalType!=='shop'||!world||world.paused||world.winner||shopSellSelection)return false;
  const item=getItem(shopItemId);
  if(!item||shopOffer(world.player,item).reason)return false;
  const r=command({type:'purchase',itemId:shopItemId});
  if(!r.ok)return false;
  notify(r.message,'good');renderShop();updateHUD();return true;
}
function renderShopCard(item,steps){
  const card=shopCard(world.player,item,steps);
  const number=card.number?`<b class="item-number">${card.number}</b>`:'';
  const shoes=card.shoeTier?`<span class="shoe-stage" aria-label="${card.shoeTier}阶鞋">${card.shoeTier===1?'●○':'●●'}</span>`:'';
  return `<button class="item-card ${card.owned?'owned':''} ${!shopSellSelection&&item.id===shopItemId?'selected':''}" data-item="${item.id}">
    <span class="item-meta">${number}${shoes}<span class="item-status">${card.status}</span></span>
    <span class="item-art">${iconSVG(item.id,{color:item.color})}</span><strong>${escape(item.name)}</strong>
    <span class="item-use">${escape(card.use)}</span><small>◈ ${card.price}</small></button>`;
}
function renderShop(){
  if(modalType!=='shop'||!world)return;
  const focused=document.activeElement;
  const restoreFocus=focused&&$('#modal').contains(focused);
  $('#shop-categories').innerHTML=shopCategories.map(([id,label])=>`<button data-category="${id}" class="${id===shopCategory?'active':''}">${label}</button>`).join('');
  const player=world.player, steps=buildSteps(player), next=steps.find(s=>s.next);
  const sale=selectedShopSale(player);
  if(!sale)shopSellSelection=null;
  shopInventoryKey=player.items.join();
  const done=steps.filter(s=>s.done).length;
  const hint=next?`下一件 · ${next.item.name} ◈ ${shopOffer(player,next.item).price}`:done===steps.length?'出装完成':'装备栏已满';
  $('#shop-prog').innerHTML=`<strong>推荐出装 ${done}/${steps.length}</strong><span class="steps">${steps.map(s=>
    `<i class="${s.done?'is-done':s.next?'is-next':''}" title="${escape(s.item.name)}">${s.done?'✓':s.number}</i>`).join('')}</span><span>${escape(hint)}</span>`;
  const items=shopCategory==='推荐'?steps.map(s=>s.item):ITEMS.filter(i=>shopCategory==='全部'||i.category===shopCategory);
  if(!items.some(i=>i.id===shopItemId))shopItemId=items[0]?.id||ITEMS[0].id;
  $('#shop-grid').innerHTML=items.map(i=>renderShopCard(i,steps)).join('');
  const item=sale?.item||getItem(shopItemId);
  const action=sale?`<p class="setting-note is-warn" id="sell-warning" style="color:#ffb475" ${sale.warn?'':'hidden'}>出售推荐装备后将关闭自动出装</p><button class="secondary danger" id="sell-item" style="color:#ffb4a8;border-color:#a64b42">出售 +${sale.value}</button>`:'<progress class="dt-save" aria-label="攒钱进度" max="1"></progress><button class="primary" id="buy-item" aria-keyshortcuts="Enter">购买装备 <kbd>回车</kbd></button>';
  $('#item-detail').innerHTML=`<span class="item-art">${iconSVG(item.id,{color:item.color||'#ead58e'})}</span><h3>${escape(item.name)}</h3><p>${escape(item.description)}${item.passive?`<br><br><span style="color:#c3cfe2">${escape(item.passive.name||'装备效果')}</span>`:''}</p><div class="item-price" id="item-price"></div>${action}`;
  $('#shop-inventory').innerHTML='<span>当前装备</span>'+Array.from({length:6},(_,i)=>{const item=getItem(player.items[i]),selected=sale?.slot===i;return `<button data-sell="${i}" ${item?'':'disabled'} aria-pressed="${selected}" ${selected?'class="selected" style="outline:2px solid #e8cf90"':''} title="${item?escape(`选择 ${item.name}，返还 ${Math.floor(item.price*.6)} 金币`):'空装备栏'}" aria-label="${item?escape(`选择 ${item.name}`):'空装备栏'}">${item?iconSVG(item.id,{color:item.color||'#ecd79c'})+'<small>选择</small>':''}</button>`;}).join('');
  $$('[data-category]').forEach(b=>b.addEventListener('click',()=>{shopSellSelection=null;shopCategory=b.dataset.category;if(shopCategory==='推荐'&&next)shopItemId=next.item.id;renderShop();}));
  $$('#shop-grid [data-item]').forEach(b=>b.addEventListener('click',()=>{shopSellSelection=null;shopItemId=b.dataset.item;audio.play('ui');renderShop();}));
  $('#buy-item')?.addEventListener('click',purchaseSelectedShopItem);
  $('#sell-item')?.addEventListener('click',sellSelectedShopItem);
  $$('[data-sell]').forEach(b=>b.addEventListener('click',()=>selectShopSale(Number(b.dataset.sell))));
  lastShopBalance=-1;updateShopMoney();
  // Re-rendered controls must not strand keyboard focus on the document body.
  if(restoreFocus&&!focused.isConnected){
    const target=$$('#modal button').find(b=>!b.disabled&&(focused.id?b.id===focused.id:
      ['category','item','sell'].some(key=>focused.dataset[key]!==undefined&&b.dataset[key]===focused.dataset[key])));
    (target||$('#modal')).focus({preventScroll:true});
  }
}
function updateShopMoney(){
  if(modalType!=='shop'||!world)return;
  const player=world.player, steps=buildSteps(player);
  lastShopBalance=Math.floor(player.gold);
  $('#shop-balance').textContent=`◈ ${lastShopBalance}`;
  if(shopSellSelection){
    const sale=selectedShopSale(player);
    if(!sale){shopSellSelection=null;renderShop();return;}
    $('#item-price').textContent=`◈ +${sale.value}`;
    $('#sell-warning').hidden=!sale.warn;
    $('#sell-item').disabled=!!(world.paused||world.winner);
  }else{
    const {price,ratio,reason}=shopOffer(player,getItem(shopItemId));
    $('#item-price').textContent=`◈ ${price}`;
    $('.dt-save').value=ratio;
    $('#buy-item').disabled=!!reason||!!(world.paused||world.winner);
    $('#buy-item').innerHTML=reason?escape(reason):'购买装备 <kbd>回车</kbd>';
  }
  $$('#shop-grid [data-item]').forEach(button=>{
    const label=button.querySelector('.item-status');
    const {status}=shopCard(player,getItem(button.dataset.item),steps);
    if(label.textContent!==status)label.textContent=status;
  });
}
$('#gold-chip').addEventListener('click',openShop);$('#shop-bag').addEventListener('click',openShop);

function boardHTML(live=true){
  if(!world)return '';
  if(!live)return resultBoardHTML(world);
  const roleIcons={坦克:'shield',战士:'sword',法师:'magic',射手:'bow',刺客:'dagger'};
  const myTeam=world.player?.team||'blue';
  const head=live?`<div class="sb-head"><time>${fmt(world.time)}</time><small class="sb-hint">松开 Tab 关闭</small></div>`:'';
  return head+['blue','red'].map(team=>{const heroes=world.entities.filter(e=>e.type==='hero'&&e.team===team);const gold=heroes.reduce((sum,h)=>sum+(h.goldEarned||h.gold),0);const towers=world.entities.filter(e=>e.type==='tower'&&e.team!==team&&!e.alive).length;
    return `<div class="team-heading ${team}"><strong>${team==='blue'?'蓝方':'红方'} · ${team===myTeam?'我方':'敌方'}　${world.score[team]}</strong><span>团队经济 ${Math.round(gold).toLocaleString()}　推塔 ${towers}</span></div><table class="score-table" data-team="${team}"><thead><tr><th>英雄</th><th>等级</th><th><span class="sb-long">击杀 / 阵亡 / 助攻</span><span class="sb-short">K/D/A</span></th><th>补刀</th><th>装备</th><th>经济</th></tr></thead><tbody>${heroes.map(h=>{
      const state=scoreboardRowState(h);
      const isLocal=world.player?.id!=null?h.id===world.player.id:h.isPlayer;
      const roleIcon=roleIcons[h.role];
      const role=roleIcon?`<span class="sb-rolei" role="img" aria-label="${escape(h.role)}">${iconSVG(roleIcon,{size:14})}</span>`:'';
      return `<tr class="${state.dead?'is-dead':''}${isLocal?' is-you':''}" data-score-id="${escape(h.id)}">
        <td class="${isLocal?'you':''}"><span class="score-avatar">${portrait(h.heroId)}</span>${role}<span class="score-name">${escape(h.name)}${isLocal?'<span class="sb-long"> · 你</span>':''}</span>${live&&state.dead?`<span class="score-respawn">${state.respawnText}</span>`:''}</td>
        <td>${h.level}</td><td>${h.kills} / ${h.deaths} / ${h.assists}</td><td>${h.cs||0}</td>
        <td class="score-items" aria-label="装备 ${state.itemCount}/6"><span class="score-slots">${boardSlots(state.slots,true)}</span></td>
        <td>${Math.floor(h.goldEarned||h.gold)}</td>
      </tr>`;
    }).join('')}</tbody></table>`;
  }).join('');
}
function boardSlots(slots,live=false){
  return slots.map(id=>{
    const item=id?getItem(id):null;
    const label=item?escape(item.name):'空装备栏';
    return `<span class="score-slot${item?'':' is-empty'}" title="${label}" aria-label="${label}"${live?` data-score-item="${escape(id)}"`:''}>${item?iconSVG(item.id,{color:item.color||'#e1cf95'}):''}</span>`;
  }).join('');
}
function resultModel(match){
  const heroes=match.entities.filter(e=>e.type==='hero');
  const metrics=['heroDamage','damageTaken','structureDamage'];
  const maxima=metrics.map(key=>Math.max(0,...heroes.map(h=>Number(h[key])||0)));
  return ['blue','red'].map(team=>({
    team, kills:match.score[team],
    // GAP-389: orig-ref teams.gold starts at zero (@1937398), unlike goldEarned.
    // Each existing hero ledger includes the 300 starting gold (sim.js START_GOLD).
    earnedGold:Math.round(heroes.filter(h=>h.team===team).reduce((sum,h)=>sum+Math.max(0,(Number(h.goldEarned)||0)-300),0)),
    towers:match.entities.filter(e=>e.type==='tower'&&e.team!==team&&!e.alive).length,
    rows:heroes.filter(h=>h.team===team).map(h=>({
      heroId:h.heroId,name:h.name,player:match.player?.id!=null?h.id===match.player.id:h.isPlayer,won:match.winner===team,
      slots:scoreboardRowState(h).slots,kda:[h.kills,h.deaths,h.assists].join(' / '),
      // GAP-555: orig-ref/index.html result @1574280; same counters as boardHTML.
      level:h.level,cs:h.cs??0,gold:Math.floor(h.goldEarned??h.gold??0),
      bars:metrics.map((key,i)=>({value:Math.round(Number(h[key])||0),percent:maxima[i]?100*(Number(h[key])||0)/maxima[i]:0}))
    }))
  }));
}
function resultBoardHTML(match){
  const teams=resultModel(match), [blue,red]=teams;
  const labels=['对英雄伤害','承受伤害','推塔伤害'];
  return `<div class="result-stats">
    <div><small>击杀</small><strong><b>${blue.kills}</b> VS <b>${red.kills}</b></strong></div>
    <div><small>对战时长</small><strong>${fmt(match.time)}</strong></div>
    <div><small>推塔</small><strong><b>${blue.towers}</b> / <b>${red.towers}</b></strong></div>
  </div>
  <div class="result-team-economy"><small>团队经济</small><strong><b>${blue.earnedGold.toLocaleString('zh-CN')}</b> / <b>${red.earnedGold.toLocaleString('zh-CN')}</b></strong></div>
  <style>
    /* GAP-555: settlement-only rules; preserve the existing table column indices. */
    #overlay #modal.result-modal .result-table .score-avatar{position:relative}
    #overlay #modal.result-modal .result-level{position:absolute;right:0;bottom:0;z-index:1;padding:0 2px;border-radius:3px;background:rgba(8,16,30,.78);color:#fff3cb;font-size:10px;line-height:12px;font-weight:700}
    #overlay #modal.result-modal .result-count{white-space:nowrap;font-variant-numeric:tabular-nums}
    @media(orientation:landscape) and (min-width:681px){
      #overlay #modal.result-modal .result-meter{width:11%}
    }
    @media(orientation:portrait),(max-width:680px){
      #overlay #modal.result-modal .result-cs{grid-area:4/1/5/4}
      #overlay #modal.result-modal .result-gold{grid-area:4/4/5/7}
      #overlay #modal.result-modal .result-count::before{content:attr(data-label);display:block;color:#a7bdda;font-size:10.5px}
    }
  </style>
  <table class="result-table" aria-label="对战数据"><thead><tr><th>英雄</th><th>装备</th><th>K / D / A</th>
    ${labels.map(label=>`<th>${label}</th>`).join('')}<th>补刀</th><th>经济</th><th>胜负</th></tr></thead>
    ${teams.map(({team,rows})=>`<tbody class="${team}" aria-label="${team==='blue'?'蓝方':'红方'}">
      ${rows.map(row=>`<tr class="${row.player?'you':''}">
        <th scope="row"><span class="score-avatar">${portrait(row.heroId)}<span class="result-level" aria-label="等级 ${row.level}">${row.level}</span></span>${escape(row.name)}${row.player?' · 你':''}</th>
        <td><span class="score-slots">${boardSlots(row.slots)}</span></td><td>${row.kda}</td>
        ${row.bars.map(({value,percent},i)=>`<td class="result-meter" data-label="${labels[i]}">${value.toLocaleString('zh-CN')}<span><i style="width:${percent}%"></i></span></td>`).join('')}
        <td class="result-count result-cs" data-label="补刀">${row.cs}</td><td class="result-count result-gold" data-label="经济">${row.gold.toLocaleString('zh-CN')}</td>
        <td><span class="result-badge ${row.won?'win':'loss'}">${row.won?'胜利':'失败'}</span></td>
      </tr>`).join('')}</tbody>`).join('')}
  </table>`;
}
// GAP-174: orig-ref/index.html @1627390/@1627660; hold and pin are separate.
function openScoreboard({pinned=false}={}){
  if(battleLocked())return;
  showModal('scoreboard','<div id="board-content"></div>',{title:'双方战况',wide:'scoreboard-modal',footer:'<button type="button" class="secondary" id="scoreboard-pin" aria-pressed="false">固定战况</button>'});
  scoreboardPinned=pinned;
  const pin=$('#scoreboard-pin');
  const syncPin=()=>{
    pin.setAttribute('aria-pressed',String(scoreboardPinned));
    pin.textContent=scoreboardPinned?'取消固定':'固定战况';
  };
  syncPin();
  pin.addEventListener('click',()=>{
    scoreboardPinned=!scoreboardPinned;
    syncPin();
    if(!scoreboardPinned&&!heldScoreboard)closeModal();
  });
  updateScoreboard();
}
function updateScoreboard(){
  if(modalType!=='scoreboard')return;
  const board=$('#board-content');
  // Mount once per open. Keep the table, portraits, selection and scroll on live ticks.
  if(!board.firstElementChild||!refreshScoreboard(board,world,fmt(world.time),boardSlots)){
    board.innerHTML=boardHTML();
  }
}
$('#scoreboard-button').addEventListener('click',()=>{if(battleLocked())return;clickSound();openScoreboard({pinned:true});});
function showResult(){
  if(resultShown||!world?.winner)return;resultShown=true;const p=world.player,won=world.winner===(p?.team||'blue');audio.play(won?'victory':'defeat');clearMusicReturnTimer();musicReturnTimer=setTimeout(()=>{musicReturnTimer=null;audio.setTrack('menu');},won?2200:1800);
  $('#tutorial').hidden=true;
  if(settings.tutorial){settings.tutorial=false;saveSettings();}
  const old=storage.read(typeof coopBridge!=='undefined'&&coopBridge?'sf-rebuild-history-coop':'sf-rebuild-history',[]);storage.write(typeof coopBridge!=='undefined'&&coopBridge?'sf-rebuild-history-coop':'sf-rebuild-history',[{won,hero:p.name,kda:`${p.kills} / ${p.deaths} / ${p.assists}`,duration:fmt(world.time),date:new Date().toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}),difficulty:difficultyNames[difficulty]},...(Array.isArray(old)?old:[])].slice(0,30));
  showModal('result',`<div class="result-hero ${won?'':'defeat'}"><div class="result-symbol">✦</div><h2>${won?'胜利':'失败'}</h2><p>${won?'VICTORY':'DEFEAT'}</p></div>${boardHTML(false)}`,{wide:'result-modal',footer:'<button class="secondary" id="result-home">返回标题</button><button class="primary" id="result-replay">再来一局</button>'});
  $('#result-home').addEventListener('click',()=>{
    closeModal();world=null;changeScreen('home');
  });
  const replay=$('#result-replay');
  if(typeof coopBridge!=='undefined'&&coopBridge)replay.hidden=true;
  else replay.addEventListener('click',()=>{closeModal();world=null;heroSelect();});
}
function scheduleResult(){
  if(resultShown||!world?.winner)return;
  if((modalType&&modalType!=='result')||modalLeavingTimer!==null)closeModal({immediate:true});
  // Wait for the actual exit callback, not a planned timestamp on a delayed main thread.
  if((activeAnnounce&&announceIsTerminal(activeAnnounce))||pendingVisualAnnounces.some(announceIsTerminal))return;
  showResult();
}

window.addEventListener('keydown',e=>{
  if(window.__starfallMobileRoom)return;
  const key=e.key.toLowerCase(),enter=key==='enter'||e.code==='NumpadEnter';
  if(key==='escape'&&(document.fullscreenElement||
    (typeof coopBridge!=='undefined'&&coopBridge?.displayState?.()?.active)))return;
  // Modal keyboard navigation takes precedence over gameplay shortcuts.
  if(modalType){
    if(key==='tab'){
      if(modalType==='scoreboard'&&heldScoreboard&&!scoreboardPinned)e.preventDefault();
      else trapModalTab(e);
      return;
    }
    // GAP-496: orig-ref @1577710. Let a keyboard-focused button activate itself.
    if(modalType==='result'){
      if(key==='escape'){e.preventDefault();if(!e.repeat)$('#result-home').click();return;}
      if(enter){
        if(e.repeat){e.preventDefault();return;}
        if(!e.target.closest?.('button:focus-visible')){e.preventDefault();const replay=$('#result-replay');(replay.hidden?$('#result-home'):replay).click();}
      }
      return;
    }
    if(key==='escape'){
      e.preventDefault();if(e.repeat)return;
      // Preserve the existing aim-cancel-before-modal-close contract (GAP-174).
      if(aimSlot!==null||flashAim){aimSlot=null;flashAim=false;return;}
      closeModal();return;
    }
    if(e.target.matches('input,textarea,select,[contenteditable="true"]'))return;
    if(modalType==='shop'){
      if(key==='p'){e.preventDefault();if(!e.repeat)closeModal();return;}
      if(enter){
        if(e.repeat){e.preventDefault();return;}
        if(e.altKey||e.ctrlKey||e.metaKey||e.shiftKey){if(e.target.closest?.('#buy-item'))e.preventDefault();return;}
        const focusedButton=e.target.closest?.('button:focus-visible');
        if(focusedButton&&focusedButton.id!=='buy-item')return;
        if(!shopSellSelection){e.preventDefault();purchaseSelectedShopItem();}
      }
    }
    return;
  }
  // The inert overlay is the closing-state source of truth; gameplay input does not
  // depend on the modal timer binding (including controls.js forwarded key events).
  if(document.getElementById?.('overlay')?.inert===true){if(['tab',' ','arrowup','arrowdown','arrowleft','arrowright','escape','enter'].includes(key))e.preventDefault();return;}
  if(e.target.matches('input,textarea,select'))return;
  if(['tab',' ','arrowup','arrowdown','arrowleft','arrowright'].includes(key))e.preventDefault();
  // Browser autorepeat is not a new press after a room lock clears both seats.
  // A fresh space down remains repeatable; offline/solo shortcuts are unchanged.
  if(e.repeat&&(key!==' '||(typeof coopBridge!=='undefined'&&coopBridge&&!pressed.has(' '))))return;
  if(key==='escape'){
    e.preventDefault();if(aimSlot!==null||flashAim){aimSlot=null;flashAim=false;return;}
    if(screen==='battle'&&!world?.winner)openSettings();else if(screen==='selection')changeScreen('home');return;
  }
  if(screen==='home'&&key==='enter'&&!e.target.closest('button,input')){e.preventDefault();beginSoloSelection(e.isTrusted);return;}
  if(screen==='selection'){
    // GAP-498: orig-ref/index.html @1521493, Xx @1394866. A focused
    // non-hero button owns Enter; only the general/hero-card shortcut starts.
    if(key==='enter'){
      const focusedButton=e.target.closest?.('button:focus-visible');
      if(focusedButton&&!focusedButton.matches?.('.hero-card'))return;
      e.preventDefault();if(e.isTrusted&&!coopStarting)requestEntryDisplay();startMatch();return;
    }
    if(['arrowleft','arrowright','arrowup','arrowdown'].includes(key))cycleHero(['arrowleft','arrowup'].includes(key)?-1:1);return;
  }
  if(screen!=='battle'||!world||world.winner||world.paused)return;
  if(battleState().inputBlocked&&!['p','tab','c','v'].includes(key))return;
  if(['w','a','s','d','arrowup','arrowdown','arrowleft','arrowright'].includes(key)){pressed.add(key);if(typeof hostPacing!=='undefined')hostPacing?.latch(moveVector());}
  else if(key===' '){basicAttack();pressed.add(' ');}
  else if(['q','e','r'].includes(key))useSkill(['q','e','r'].indexOf(key));
  else if(key==='b')command({type:'recall'});
  else if(key==='f')useFlash();
  else if(key==='g')command({type:'heal'});
  else if(key==='p')openShop();
  else if(key==='tab'){openScoreboard();heldScoreboard=true;}
  else if(key==='c')followHero();
  else if(key==='v')cycleCameraDistance();
});
window.addEventListener('keyup',e=>{
  pressed.delete(e.key.toLowerCase());
  if(typeof hostPacing!=='undefined'&&hostPacing&&['w','a','s','d','arrowup','arrowdown','arrowleft','arrowright'].includes(e.key.toLowerCase()))hostPacing.latch(moveVector());
  if(e.key==='Tab'&&heldScoreboard){
    heldScoreboard=false;
    if(!scoreboardPinned&&modalType==='scoreboard')closeModal();
  }
});
window.addEventListener('blur',()=>{if(typeof hostPacing!=='undefined')hostPacing?.sampleVector(null,true);pressed.clear();joystick?.reset();autoAttackHeld=false;if(typeof peek!=='undefined'&&peek?.pointerId!=null)followHero();if(world){if(typeof coopBridge!=='undefined'&&coopBridge)coopBridge.setInput({x:0,y:0});else world.input={x:0,y:0};}});
function onVisibilityChange(){
  const hidden=()=>document.hidden||(typeof window!=='undefined'&&!!window.__starfallMobileRoom);
  lastFrame=null;accumulator=0;renderTime=0;
  if(typeof hostPacing!=='undefined')hostPacing?.sampleVector(null,true);
  pressed.clear();joystick?.reset();
  if(typeof interruptBattleSampling==='function')interruptBattleSampling();
  if(hidden()){
    if(typeof peek!=='undefined'&&peek?.pointerId!=null)followHero();
    if(heldScoreboard){
      heldScoreboard=false;
      if(!scoreboardPinned&&modalType==='scoreboard')closeModal();
    }
    if(typeof clearAnnounceAudio==='function')clearAnnounceAudio();
    else audio.voice?.stop();
    audio.syncAreaSounds(null);
  }else{
    resize();
  }
  syncVisibilityAudio(audio,hidden(),hidden);
  if(typeof syncMatchPause==='function')syncMatchPause();
}
// GAP-159: orig-ref DT.onVisibility @118438; operate on the actual final master gain.
function syncVisibilityAudio(mixer,hidden,isHidden=()=>document.hidden){
  const token=(syncVisibilityAudio.token??0)+1;syncVisibilityAudio.token=token;
  if(typeof clearTimeout==='function')clearTimeout(syncVisibilityAudio.timer);
  syncVisibilityAudio.timer=null;
  const ctx=mixer?.ctx;
  if(!ctx||ctx.state==='closed'||mixer.disposed)return;
  const current=()=>syncVisibilityAudio.token===token&&mixer.ctx===ctx&&!mixer.disposed;
  const fade=(value,seconds)=>{
    const gain=mixer.outputGain?.gain;
    if(!gain)return;
    const now=ctx.currentTime;
    if(gain.cancelAndHoldAtTime)gain.cancelAndHoldAtTime(now);
    else{const from=gain.value;gain.cancelScheduledValues(now);gain.setValueAtTime(from,now);}
    gain.linearRampToValueAtTime(value,now+seconds);
  };
  if(hidden){
    fade(0,.015);
    syncVisibilityAudio.timer=setTimeout(()=>{
      syncVisibilityAudio.timer=null;
      if(current()&&isHidden()&&ctx.state==='running'){
        try{Promise.resolve(ctx.suspend()).catch(()=>{});}catch{}
      }
    },90);
  }else{
    const restore=()=>{if(current()&&!isHidden()&&ctx.state==='running')fade(mixer.muted?0:mixer.masterVolume,.08);};
    try{
      // Always queue resume, even if state still reads running while suspend is pending.
      Promise.resolve(ctx.resume()).then(restore,()=>{});
    }catch{}
  }
}
document.addEventListener('visibilitychange',onVisibilityChange);

const starCanvas=$('#stars'),starContext=starCanvas.getContext('2d');let stars=[],meteors=[],starWidth=0,starHeight=0;
function setupStars(){starWidth=window.innerWidth;starHeight=window.innerHeight;const dpr=Math.min(devicePixelRatio||1,1.5);starCanvas.width=starWidth*dpr;starCanvas.height=starHeight*dpr;starContext.setTransform(dpr,0,0,dpr,0,0);let s=4181;const rand=()=>{s=(Math.imul(1664525,s)+1013904223)>>>0;return s/4294967296;};stars=Array.from({length:Math.min(390,Math.round(starWidth*starHeight/3400))},()=>({x:rand()*starWidth,y:rand()*starHeight,r:rand()<.06?1.5:rand()*.9+.2,a:rand(),phase:rand()*6.28}));meteors=[{x:.13,y:.65,len:.27,speed:.02,phase:0},{x:.88,y:.72,len:.18,speed:.012,phase:.4}];}
function drawStars(t){
  const ctx=starContext,w=starWidth,h=starHeight;ctx.fillStyle='#02050c';ctx.fillRect(0,0,w,h);
  const nebula=ctx.createRadialGradient(w*.5,h*.44,0,w*.5,h*.44,w*.56);nebula.addColorStop(0,'#19304a33');nebula.addColorStop(.5,'#0f1b2f22');nebula.addColorStop(1,'#02050c00');ctx.fillStyle=nebula;ctx.fillRect(0,0,w,h);
  for(const s of stars){const alpha=.25+s.a*.5+Math.sin(t*.6+s.phase)*.2;ctx.fillStyle=`rgba(197,225,241,${alpha})`;ctx.beginPath();ctx.arc(s.x,s.y,s.r,0,Math.PI*2);ctx.fill();if(s.r>1.3){ctx.strokeStyle=`rgba(217,238,251,${alpha*.6})`;ctx.lineWidth=.7;ctx.beginPath();ctx.moveTo(s.x-5,s.y);ctx.lineTo(s.x+5,s.y);ctx.moveTo(s.x,s.y-5);ctx.lineTo(s.x,s.y+5);ctx.stroke();}}
  for(const m of meteors){const phase=(t*m.speed+m.phase)%1;const x=(.95-phase)*w,y=(.03+phase*.7)*h;const len=w*m.len;const g=ctx.createLinearGradient(x,y,x+len,y-len*.57);g.addColorStop(0,'#deeee6b0');g.addColorStop(.15,'#b9e2df50');g.addColorStop(1,'#9fbcbe00');ctx.strokeStyle=g;ctx.lineWidth=1.3;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+len,y-len*.57);ctx.stroke();ctx.fillStyle='#e1f2ed';ctx.beginPath();ctx.arc(x,y,1.4,0,Math.PI*2);ctx.fill();}
  for(let i=0;i<18;i++){const x=(i*113.77+t*6)%w,y=(i*i*19.31-t*12+h*4)%h;ctx.strokeStyle=`rgba(225,192,116,${.08+(i%4)*.035})`;ctx.lineWidth=1.2;ctx.beginPath();ctx.moveTo(x,y);ctx.quadraticCurveTo(x+2,y-9,x+7,y-17);ctx.stroke();}
}
function setDisplayQuality(quality){
  if(settings.quality===quality)return;
  settings.quality=quality;storage.write(SETTINGS_KEY,settings);
  if(screen==='battle'){resetBattlePerformance();resizeBattle();}
}
function resolveBattleTier(resolutionScale=1){
  const pacer=typeof hostPacing!=='undefined'&&hostPacing;
  if(pacer){
    // Keep the user's pixel budget independent of effects and the solo FPS scaler.
    const base=resolveDisplayTier(settings.quality,window.devicePixelRatio,{resolutionScale:pacer.scale});
    const effects=resolveDisplayTier(pacer.quality(settings.quality),window.devicePixelRatio,{msaaSamples:battleMsaaOverride});
    return {...effects,dprCap:base.dprCap,dpr:base.dpr,hostReducedDpr:pacer.scale<1};
  }
  return resolveDisplayTier(settings.quality,window.devicePixelRatio,{msaaSamples:battleMsaaOverride,resolutionScale});
}
function resizeBattle(deferMsaa=false){
  const box=battle.getBoundingClientRect();
  if(!(box.width>0&&box.height>0)){battleLayoutDirty=true;return false;}
  if(battleLayoutDirty&&(renderer.width!==box.width||renderer.height!==box.height))interruptBattleSampling();
  const nativeDpr=Math.min(2,Math.max(1,window.devicePixelRatio||1));
  const tier=resolveBattleTier(displayPerformance?.resolutionScale);
  displayOptions={quality:settings.quality,groundDetail:tier.groundDetail,msaaSamples:tier.msaaSamples};
  renderer.resize(box.width,box.height,tier.dpr,nativeDpr,tier,deferMsaa);
  renderer.setPostOptions?.({quality:typeof hostPacing!=='undefined'&&hostPacing?hostPacing.quality(settings.quality):settings.quality,fps});
  battleLayoutDirty=battleScaleDirty=false;
  battleDisplayDirty=true;
  return true;
}
function queueBattleLayout(){
  if(screen!=='battle'||!renderer)return;
  battleLayoutDirty=true;
  // WebGL viewport and camera geometry must not wait for the battle draw
  // loop. Canvas2D retains its existing resize-and-paint frame behavior.
  // RAF still retries hidden/empty layout or a lost context.
  if(!renderer.is3D||queueBattleLayout.pending||typeof window.queueMicrotask!=='function')return;
  queueBattleLayout.pending=true;
  window.queueMicrotask(()=>{
    queueBattleLayout.pending=false;
    if(screen==='battle'&&renderer?.is3D&&!renderer.lost&&!document.hidden&&battleLayoutDirty)resizeBattle(true);
  });
}
function resize(){
  setupStars();
  if(typeof window==='undefined'){
    if(!renderer||screen!=='battle')return;
    const box=battle.getBoundingClientRect();
    const nativeDpr=Math.min(2,Math.max(1,devicePixelRatio||1));
    const tier=displayTier();
    displayOptions={quality:settings.quality,groundDetail:tier.groundDetail,msaaSamples:tier.msaaSamples};
    renderer.resize(box.width,box.height,tier.dpr,nativeDpr);
    renderer.setPostOptions?.({quality:settings.quality,fps});
    return;
  }
  viewportResizePending=true;
  queueBattleLayout();
}
window.addEventListener('resize',resize);
window.addEventListener('orientationchange',resize);
window.visualViewport?.addEventListener('resize',resize);
if(typeof ResizeObserver==='function')new ResizeObserver(queueBattleLayout).observe(battle);
setupStars();
function fpsClass(value){
  return value>=50?'':value>=30?'is-mid':'is-low';
}

function updateBattleFps(fps){
  if(screen==='battle')renderer?.setPostOptions?.({quality:typeof hostPacing!=='undefined'&&hostPacing?hostPacing.quality(settings.quality):settings.quality,fps});
  const counter=$('#fps');
  counter.textContent=`${fps} FPS`;
  counter.className=('fps '+fpsClass(fps)).trim();
}
function interruptBattleSampling(){
  if(typeof displayPerformance!=='undefined')displayPerformance?.resetSamples();
  lastBattleDraw=null;
}
function resetBattlePerformance(){
  displayPerformance=new DisplayPerformance({adaptiveResolution:renderer.is3D&&!navigator.webdriver&&
    !(typeof coopBridge!=='undefined'&&coopBridge?.role==='host')});
  lastBattleDraw=null;
  battleScaleDirty=false;
  updateBattleFps(displayPerformance.fps);
}
function sampleBattleFrame(now){
  if(lastBattleDraw!==null){
    const fps=displayPerformance.fps;
    // Resize before the next draw, since changing canvas size clears the frame just drawn.
    if(displayPerformance.sampleFrame((now-lastBattleDraw)/1000))battleScaleDirty=true;
    if(displayPerformance.fps!==fps)updateBattleFps(displayPerformance.fps);
  }
  lastBattleDraw=now;
}

function frame(now){
  if(document.hidden||(typeof window!=='undefined'&&window.__starfallMobileRoom)){
    if(lastBattleDraw!==null)interruptBattleSampling();
    requestAnimationFrame(frame);return;
  }
  const elapsed=lastFrame===null?0:Math.max(0,(now-lastFrame)/1000);lastFrame=now;
  // GAP-426: Sq @1941827 discards gaps strictly greater than five seconds.
  const gapReset=elapsed>5;
  if(gapReset){if(typeof accumulator!=='undefined')accumulator=0;frame.lastAlpha=0;renderTime=0;interruptBattleSampling();}
  const dt=gapReset?0:Math.min(.15,elapsed);
  // Keep expensive draws out of the entire fade and give the hidden
  // panel a paint opportunity before the first battle draw.
  const panel=document.getElementById?.('match-loading');
  const panelVisible=panel&&!panel.hidden;
  const loading=panelVisible||frame.wasLoading;
  frame.wasLoading=panelVisible;
  if(typeof viewportResizePending!=='undefined'&&viewportResizePending){viewportResizePending=false;setupStars();}
  // Legacy frame counters are present only in the older app-display harness.
  if(!gapReset&&typeof frameCount!=='undefined'&&typeof fpsTime!=='undefined'){
    frameCount++;fpsTime+=dt;
    if(fpsTime>=1){
      fps=Math.round(frameCount/fpsTime);frameCount=0;fpsTime=0;
      if(screen==='battle')renderer?.setPostOptions?.({quality:settings.quality,fps});
      const counter=$('#fps');
      counter.textContent=`${fps} FPS`;
      counter.className=('fps '+fpsClass(fps)).trim();
    }
  }
  if(screen==='battle'&&world&&renderer){
    let frameHitShake=0;
    const activeSim=!panelVisible&&!world.paused&&!world.winner&&!frozen;
    const online=typeof coopBridge!=='undefined'&&coopBridge;
    let onlineAlpha;
    const pacing=online?.role==='host'&&typeof hostPacing!=='undefined'&&hostPacing;
    if(pacing){
      onlineAlpha=pacing.alpha(now);
      if(!frozen){audio.tickBattleSounds(world);if(activeSim&&pacing.frame(now))battleScaleDirty=true;}
      if(battleLocked()!==battle.classList.contains('is-locked'))syncBattleState();
    }else if(online){
      const v=!activeSim||modalType||document.hidden||battleState().inputBlocked?{x:0,y:0}:moveVector();
      online.setInput({x:v.x,y:v.y});
      if(!frozen){
        renderer.snapshot?.(world);
        onlineAlpha=online.advance(dt,()=>renderer.snapshot?.(world));
        audio.tickBattleSounds(world);
      }
      if(battleLocked()!==battle.classList.contains('is-locked'))syncBattleState();
      if(activeSim&&(pressed.has(' ')||autoAttackHeld)&&!modalType&&world.time-lastAutoBuy>.25){basicAttack();lastAutoBuy=world.time;}
    }else if(activeSim){
      const v=modalType||battleState().inputBlocked?{x:0,y:0}:moveVector();world.input={x:v.x,y:v.y};
      accumulator+=dt;let steps=0;while(accumulator>=1/30&&steps<5){renderer.snapshot?.(world);world.step(1/30);audio.tickBattleSounds(world);frameHitShake=Math.min(1,frameHitShake+drainHitShakes());accumulator-=1/30;steps++;}
      if(steps===5)accumulator=0;
      if(steps&&battleLocked()!==battle.classList.contains('is-locked'))syncBattleState();
      if((typeof gapReset==='undefined'||!gapReset)&&(pressed.has(' ')||autoAttackHeld)&&!modalType&&world.time-lastAutoBuy>.25){basicAttack();lastAutoBuy=world.time;}
    }
    if(!frozen)frameHitShake=Math.min(1,frameHitShake+drainHitShakes());
    if(frameHitShake>0)renderer?.shake?.(frameHitShake);
    const alpha=activeSim?(online?(Number.isFinite(onlineAlpha)?clamp(onlineAlpha,0,1):1):clamp(accumulator*30,0,.999999)):(online||frozen)?1:(frame.lastAlpha??0);
    // GAP-425: Sq/kq @1941827/@1941239 retain interpolation through pause/winner.
    // The explicit debug freeze keeps its existing deterministic current-position snap.
    if(activeSim)frame.lastAlpha=alpha;
    const h=getHero(world.player.heroId);
    let aim=null;
    if(aimSlot!==null){
      const sk=h.skills[aimSlot];
      let targetId=null;
      if(sk.castType==='target'){
        let best=1.75;
        for(const e of world.entities){
          if(e.type!=='hero'||!e.alive||e.team===world.player.team||e.invisibleTimer>0||e.visibleTo?.[world.player.team]===false)continue;
          if(Math.hypot(e.x-world.player.x,e.y-world.player.y)>sk.range+(e.radius||.7))continue;
          const d=Math.hypot(e.x-pointer.x,e.y-pointer.y);
          if(d<best){best=d;targetId=e.id;}
        }
      }
      aim={slot:aimSlot,...pointer,range:sk.range,radius:sk.radius||1.4,width:sk.width||0,angle:sk.angle||0,castType:sk.castType||'position',targetId,cancel:aimCancel};
    }
    renderTime+=dt;
    if(!modalType||renderTime>.1){var drawBattle=true;}
    if(typeof battleDisplayDirty!=='undefined'&&battleDisplayDirty)drawBattle=true;
    const layoutPending=typeof battleLayoutDirty!=='undefined'&&battleLayoutDirty;
    const scalePending=typeof battleScaleDirty!=='undefined'&&battleScaleDirty;
    if(layoutPending||scalePending)drawBattle=true;
    // A frozen software frame can itself take longer than a frame interval.
    // Leave time after the fade and each completed draw for input and timers.
    const frozenCanvas=frozen&&!renderer.is3D;
    // Frozen WebGL has no clock to animate. Repaint changed views and
    // interactive previews, without flooding the GPU with identical frames.
    const preview=!!(aim||peek.pointerId!=null||moveRipples.size);
    const panInput=pointerSeen?pointerY:null;
    const frozenStill=frozen&&renderer.is3D&&!battleDisplayDirty&&!preview&&!frame.hadPreview&&
      frame.frozenWorld===world&&frame.frozenCamera===settings.cameraDistance&&frame.frozenPan===panInput;
    frame.hadPreview=preview;
    if(!frozen)frame.frozenWorld=null;
    const resting=!layoutPending&&!scalePending&&(frozenStill||(frozenCanvas&&now-frame.lastFrozenPaint<200));
    drawBattle=!loading&&!resting&&!!drawBattle&&!renderer.lost&&
      (!(layoutPending||scalePending)||resizeBattle());
    const skipHostPaint=drawBattle&&pacing&&!frozen&&!pacing.allowDraw(now,layoutPending||scalePending||world.winner);
    if(skipHostPaint)drawBattle=false;
    const refreshBattleHud=drawBattle&&typeof battleDisplayDirty!=='undefined'&&battleDisplayDirty;
    if(drawBattle){
      const drawTime=frozen?0:Math.min(renderTime,.1);
      peek.step(drawTime);
      const reach=!!(aim&&!aim.cancel&&aim.castType!=='self'&&world.player.alive);
      const panY=pointerSeen&&lastPointerType==='mouse'&&!aimDragging
        ?pointerPan(pointerY,pointerHeight,{reach,maxOffset:1}):0;
      if(typeof coopBridge!=='undefined')coopBridge?.noteDraw?.(now);
      const hostDraw=typeof hostPacing!=='undefined'&&hostPacing;
      const drawStart=hostDraw?performance.now():0;
      renderer.draw(world,{aim,panY,pointer:pointerSeen?pointer:null,...displayOptions,quality:hostDraw?hostDraw.quality(settings.quality):settings.quality,omitAmbient:hostDraw?.level>0,fps,fpsTier:frozen?'high':undefined,dt:drawTime,alpha,showRanges:aimSlot!==null});
      if(hostDraw)hostDraw.didDraw(now,performance.now()-drawStart);
      if(!document.hidden&&!world.paused&&!renderer.lost)stepDelayedShakes(drawTime);
      if(frozen&&renderer.is3D){frame.frozenWorld=world;frame.frozenCamera=settings.cameraDistance;frame.frozenPan=panInput;}
      renderTime=0;if(typeof battleDisplayDirty!=='undefined')battleDisplayDirty=false;
    }
    if(moveRipples.size)updateMoveRipples();
    if(drawBattle&&activeSim&&!world.winner&&!modalType&&!renderer.lost)sampleBattleFrame(now);
    else if(!skipHostPaint&&lastBattleDraw!==null)interruptBattleSampling();
    updateGuideArrow();
    hudTime+=dt;if(refreshBattleHud||hudTime>.1||(world.winner&&!resultShown&&lastEventId<(world.events?.at(-1)?.id??0))){updateHUD();hudTime=0;}
    if(!loading&&!resting&&!skipHostPaint)drawMinimap(minimap,world,renderer,{now:world.time,ping:world.ping,alerts:world.alerts});
    if(frozenCanvas&&(loading||drawBattle))frame.lastFrozenPaint=typeof performance!=='undefined'&&typeof performance?.now==='function'?performance.now():(Number.isFinite(now)?now:Date.now());
    if(world.winner&&!resultShown)scheduleResult();
  }else if(!loading){drawStars(frozen?0:now/1000);if(screen==='selection'&&heroStage&&!modalType)heroStage.draw(frozen?0:dt);}
  audio.syncAreaSounds(screen==='battle'&&!document.hidden&&!frozen?world:null);
  audio.update();requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
window.addEventListener('error',e=>{if(e.message&&!/ResizeObserver/.test(e.message))console.error('Game error:',e.message);});
// Read-mostly handle for automated tests and debugging (tests/*.test.mjs drive the game through it).
window.__starfall={
  get hostPacing(){return hostPacing?.view(settings.quality)??null;},
  get world(){return world;},get coopTeam(){return coopBridge?(coopBridge.team||'blue'):null;},get renderer(){return renderer;},get screen(){return screen;},get joystick(){return joystick;},get stage(){return heroStage;},get input(){return moveVector();},get audio(){return audio;},get settings(){return {...settings};},
  start:options=>startMatch({tutorial:false,...options}),select:()=>heroSelect(),
  // Repeated mouse/keyboard gestures must use the same queue as the initial tap.
  inputCommand:order=>command(order,{quiet:true}),
  acceptedOnlineGroundClick:event=>acceptedOnlineGroundClicks.has(event),
  freeze(value=true){if(frozen!==!!value)renderTime=0;frozen=!!value;if(frozen)interruptBattleSampling();},
  /** Advance the simulation deterministically (frame loop frozen), then redraw with a fixed clock and FPS tier. */
  advance(seconds=0,clock=null){if(typeof coopBridge!=='undefined'&&coopBridge)return;frozen=true;interruptBattleSampling();for(let i=0;i<Math.round(seconds*30);i++){world.step(1/30);audio.tickBattleSounds(world);}if(clock!==null)renderer.setClock?.(clock);renderer.resetCamera(world.player);renderer.draw(world,{...displayOptions,quality:settings.quality,fps,fpsTier:'high',dt:Math.min(.3,seconds)});if(clock!==null)renderer.setClock?.(clock);renderer.draw(world,{...displayOptions,quality:settings.quality,fps,fpsTier:'high',dt:0});updateHUD();renderer.clearShake?.();drawMinimap(minimap,world,renderer,{now:world.time,ping:world.ping,alerts:world.alerts});
    // The explicit redraw already presented the new lens at this clock.
    if(renderer.is3D){
      frame.frozenWorld=world;frame.frozenCamera=settings.cameraDistance;frame.frozenPan=null;
      if(!renderer.lost)battleDisplayDirty=false;
    }else frame.lastFrozenPaint=typeof performance!=='undefined'&&typeof performance?.now==='function'?performance.now():Date.now();
  },
  hud:()=>updateHUD()
};
// Use spare home-screen time even when selection is followed by an immediate start.
window.requestIdleCallback?.(()=>{if(!window.__starfallMobileRoom)prepareBattle();});
if(coopBridge){
  if(coopBridge.role){
    document.body.dataset.coopRole=coopBridge.role;
    const roomBadge=$('#coop-room-badge');
    const side=coopBridge.team==='red'?'red':'blue';
    document.body.dataset.coopSide=side;
    roomBadge.textContent=(coopBridge.mode==='pk'?'PK':'同队')+' · '+(coopBridge.role==='host'?'房主':'客人')+' · '+(side==='red'?'红方':'蓝方')+'（我方）';
    for(const team of ['blue','red']){
      const relation=team===side?'我方':'敌方', counter=$('#'+team+'-towers');
      const label=$('.sb-team.'+team+' > span');
      label.textContent=(team==='blue'?'蓝':'红')+'·'+relation;
      counter.title=relation+'已推掉的塔';
      counter.setAttribute('aria-label',counter.title+' '+counter.querySelector('small').textContent);
    }
    roomBadge.hidden=false;
    $('#enter-match').textContent='确认英雄';
    $('#back-home').setAttribute('aria-label','退出房间');
    coopBridge.observeDifficulty?.((value,locked)=>showDifficulty(value,{locked}));
    coopBridge.observeDisplay?.(()=>{syncFullscreenButton();resize();});
    const connectionPanel=$('#coop-connection');
    $('#coop-connection-exit').addEventListener('click',()=>coopBridge.leave?.());
    coopBridge.observeInputEpoch?.(()=>syncHostInputEpoch(!!coopBridge.inputSuspended,true));
    coopBridge.observeConnection?.(({state,text})=>{
      syncHostInputEpoch(state!=='ready');
      connectionPanel.hidden=state==='ready';
      $('#coop-connection-status').textContent=text;
      if(screen==='battle')syncBattleState();
    });
  }
  heroSelect();
}
