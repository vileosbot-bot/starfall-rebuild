import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { enterGameDisplay } from '../dist/display.js';
import { makeRoomDisplay } from '../dist/coop-game-display.js';
import { launch, serveDist } from './browser-harness.mjs';

test('a fullscreen grant does not lock the orientation for an expired entry', async () => {
  const calls = [];
  let grant, current = true;
  const root = {ownerDocument:{},requestFullscreen(){
    calls.push('fullscreen');
    return new Promise(resolve => { grant = resolve; });
  }};
  const request = enterGameDisplay(root,{lock:async mode=>{calls.push(mode);}},true,'landscape',()=>current);
  assert.deepEqual(calls,['fullscreen']);
  current = false; // navigation/teardown or a superseding local choice
  grant();
  assert.equal(await request,false);
  assert.deepEqual(calls,['fullscreen']);
});

function testRoomDisplay() {
  const doc = new EventTarget(), view = new EventTarget(), changes = new EventTarget();
  const calls = [], pending = [];
  doc.defaultView = view; doc.fullscreenEnabled = true; doc.hidden = false; doc.fullscreenElement = null;
  view.navigator = { userActivation: { isActive:false } };
  view.screen = { orientation:changes };
  view.localStorage = { getItem:()=>null };
  view.matchMedia = () => ({matches:true});
  changes.lock = async value => { calls.push(['lock',value]); };
  const setFull = el => { doc.fullscreenElement=el; doc.dispatchEvent(new Event('fullscreenchange')); };
  const root = {ownerDocument:doc,requestFullscreen:options=>{
    calls.push(['request',options.navigationUI]);
    return new Promise(resolve=>pending.push(()=>{setFull(root);resolve();}));
  }};
  doc.exitFullscreen = async () => { calls.push(['exit']);setFull(null); };
  const display=makeRoomDisplay(root);
  return {display,view,doc,calls,pending,setFull,flush:()=>new Promise(resolve=>setImmediate(resolve))};
}

test('room restore uses an active gesture only, and an explicit or ambiguous exit does not bounce', async () => {
  const h=testRoomDisplay(), asActive=value=>{h.view.navigator.userActivation.isActive=value;};
  h.display.phase('draft');
  h.view.dispatchEvent(new Event('orientationchange'));
  assert.equal(h.calls.length,0,'no automatic invalid request or browser prompt');
  asActive(true); h.display.phase('battle'); h.pending.shift()(); await h.flush();
  assert.deepEqual(h.calls,[['request','hide'],['lock','landscape']]);
  h.setFull(null); h.view.dispatchEvent(new Event('orientationchange')); h.display.phase('draft');
  assert.equal(h.calls.length,2,'ambiguously expired browser fullscreen never bounces straight back in');
  h.display.gesture('portrait'); h.pending.shift()(); await h.flush();
  assert.deepEqual(h.calls.at(-1),['lock','portrait']);
  h.display.toggle();
  h.doc.dispatchEvent(new Event('visibilitychange')); h.display.phase('battle');
  assert.equal(h.display.state().optedOut,true);
  assert.equal(h.calls.at(-1)[0],'exit');
  assert.equal(h.pending.length,0,'explicit desktop/mobile opt-out survives stage and resume');
  h.display.toggle(); h.pending.shift()(); await h.flush();
  assert.equal(h.display.state().active,true);
  h.display.dispose();
});

test('leaving the mobile room before a native fullscreen grant releases the late fullscreen', async () => {
  const h=testRoomDisplay();
  h.display.gesture();
  h.display.dispose();
  h.pending.shift()(); await h.flush();
  assert.deepEqual(h.calls,[['request','hide'],['exit']]);
  assert.equal(h.doc.fullscreenElement,null,'a delayed native grant cannot strand solo home in room fullscreen');
});

function installDisplayProbe() {
  window.displayCalls = [];
  Object.defineProperty(screen.orientation,'lock',{value:async mode=>displayCalls.push(mode)});
  const nativeRequest = Element.prototype.requestFullscreen;
  Element.prototype.requestFullscreen = function(...args){
    displayCalls.push('requestFullscreen');
    return nativeRequest.apply(this,args);
  };
  if(!localStorage.getItem('sf-rebuild-settings'))
    localStorage.setItem('sf-rebuild-settings',JSON.stringify({tutorial:false,muted:true}));
}
const ROOM = `<!doctype html><meta charset="utf-8"><style>body{margin:0}iframe{width:100vw;height:100dvh;border:0;display:block}</style>
<button id="rejoin">重新加入</button><script>
const game = () => document.querySelector('#game');
window.__starfallCoopBridge={
  role:'guest',mode:'pk',team:'red',setInput(){},advance(){return 1},observeDifficulty(cb){cb('hard',true)},
  async start(){
    // Keep the real in-frame draft visible until the other browser confirms.
    return new Promise((resolve,reject)=>{this.disconnect=()=>reject(Error('对手已断开。'));});
  },
  leave(){this.disconnect?.();game()?.remove();document.querySelector('#rejoin').hidden=false;}
};
function joinRoom(){
  const frame=document.createElement('iframe');
  frame.id='game';frame.allow='fullscreen; autoplay';frame.src='/index.html?coop=1&renderer=2d';
  document.querySelector('#rejoin').hidden=true;
  document.body.append(frame);
}
document.querySelector('#rejoin').onclick=joinRoom;joinRoom();
</script>`;

test('solo returns from native fullscreen, rotates, and re-enters with the saved orientation', async t => {
  const {browser,skip}=await launch();
  if(skip)return t.skip(skip);
  const server=await serveDist();
  const shot=process.env.STARFALL_ORIENTATION_LIFE_SHOTS;
  try{
    const context=await browser.newContext({viewport:{width:844,height:390},hasTouch:true});
    await context.addInitScript(installDisplayProbe);
    const page=await context.newPage(),errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(server.url+'?renderer=2d');
    await page.locator('#start').click();
    await page.waitForFunction(()=>displayCalls.join(',')==='requestFullscreen,landscape',null,{timeout:6000});
    await page.locator('#enter-match').click();
    await page.waitForFunction(()=>window.__starfall.screen==='battle',null,{timeout:20000});
    await page.locator('#match-loading').waitFor({state:'hidden',timeout:12000});
    const full=page.locator('#fullscreen-button');
    assert.equal(await full.getAttribute('aria-pressed'),'true');
    await full.click();
    await page.waitForFunction(()=>!document.fullscreenElement);
    const prev=await page.evaluate(()=>{
      const {world}=window.__starfall;
      window.beforeHideWorld=world;
      // Exercise the same page lifecycle notifications used on device while
      // headless Chromium gets an actual portrait viewport resize.
      Object.defineProperty(document,'hidden',{configurable:true,value:true});
      document.dispatchEvent(new Event('visibilitychange'));
      return world.time;
    });
    await page.setViewportSize({width:390,height:844});
    await page.evaluate(()=>{
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForFunction(prior=>{
      const {renderer,world}=window.__starfall;
      return renderer.height>renderer.width&&world===window.beforeHideWorld&&world.time>prior;
    },prev);
    assert.equal(await page.evaluate(()=>document.fullscreenElement),null,'resume does not steal fullscreen');
    await page.locator('#pause-button').click();
    await page.getByRole('combobox',{name:'屏幕方向'}).selectOption('portrait');
    await page.locator('#settings-done').click();
    await full.click();
    await page.waitForFunction(()=>document.querySelector('#fullscreen-button').getAttribute('aria-pressed')==='true'&&
      displayCalls.at(-1)==='portrait',
      null,{timeout:6000});
    assert.deepEqual(await page.evaluate(()=>[...displayCalls]),['requestFullscreen','landscape','requestFullscreen','portrait']);
    assert.equal(await page.evaluate(()=>document.fullscreenElement?.id),'app');
    assert.deepEqual(errors,[]);
    if(shot)await page.screenshot({path:join(shot,'orientation-lifecycle-solo-portrait.png')});
    await context.close();
  }finally{await browser.close();await server.close();}
});

test('guest can change orientation while waiting, then leave fullscreen and re-enter a fresh draft', async t => {
  const {browser,skip}=await launch();
  if(skip)return t.skip(skip);
  const server=await serveDist();
  const shot=process.env.STARFALL_ORIENTATION_LIFE_SHOTS;
  try{
    const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true});
    await context.addInitScript(installDisplayProbe);
    await context.route('**/orientation-room-life-test',r=>r.fulfill({contentType:'text/html',body:ROOM}));
    const page=await context.newPage(),errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(server.url+'orientation-room-life-test');
    const game=page.frameLocator('#game');
    let frame=page.frames().find(f=>f.parentFrame());
    await game.locator('#enter-match').click();
    await frame.waitForFunction(()=>displayCalls.join(',')==='requestFullscreen,landscape',null,{timeout:6000});
    assert.equal(await game.locator('#enter-match').textContent(),'等对方确认英雄…');
    assert.equal(await page.evaluate(()=>document.fullscreenElement?.id),'game');
    await game.locator('#selection [data-action="settings"]').click();
    await game.getByRole('combobox',{name:'屏幕方向'}).selectOption('portrait');
    await game.locator('#settings-done').click();
    assert.deepEqual(await frame.evaluate(()=>[...displayCalls]),['requestFullscreen','landscape','portrait']);
    assert.equal(await game.locator('#enter-match').textContent(),'等对方确认英雄…');
    assert.equal(await game.locator('#coop-difficulty').textContent(),'困难');
    if(shot)await page.screenshot({path:join(shot,'orientation-lifecycle-guest-waiting-portrait.png')});
    await game.locator('#back-home').click();
    await page.waitForFunction(()=>!document.fullscreenElement&&!document.querySelector('#game'));
    await page.locator('#rejoin').click();
    frame=page.frames().find(f=>f.parentFrame());
    await game.locator('#enter-match').click();
    await frame.waitForFunction(()=>displayCalls.join(',')==='requestFullscreen,portrait',null,{timeout:6000});
    assert.equal(await game.locator('#enter-match').textContent(),'等对方确认英雄…');
    assert.deepEqual(errors,[]);
    await context.close();
  }finally{await browser.close();await server.close();}
});
