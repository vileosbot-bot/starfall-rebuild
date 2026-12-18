import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { enterGameDisplay, normalizeScreenOrientation } from '../dist/display.js';
import { launch, serveDist } from './browser-harness.mjs';

test('display preference defaults to landscape and locks only after fullscreen is granted', async () => {
  const calls = [];
  let grant;
  const root = {ownerDocument:{}, requestFullscreen() {
    calls.push('fullscreen');
    return new Promise(resolve => { grant = resolve; });
  }};
  const orientation = {lock: async mode => { calls.push(mode); }};
  const entered = enterGameDisplay(root,orientation,true,'portrait');
  assert.deepEqual(calls,['fullscreen'], 'fullscreen is requested in the originating gesture, not in a later task');
  grant();
  assert.equal(await entered,true);
  assert.deepEqual(calls,['fullscreen','portrait']);
  assert.equal(normalizeScreenOrientation(undefined),'landscape');
  assert.equal(normalizeScreenOrientation('reverse-portrait'),'landscape');

  root.ownerDocument.fullscreenElement = root;
  calls.length = 0;
  assert.equal(await enterGameDisplay(root,orientation,true,'nonsense'),true);
  assert.deepEqual(calls,['landscape'], 'changing orientation on an already fullscreen app re-locks the screen');

  root.ownerDocument.fullscreenElement = null;
  root.requestFullscreen = () => Promise.reject(new Error('denied'));
  calls.length = 0;
  assert.equal(await enterGameDisplay(root,orientation,true,'portrait'),false);
  assert.deepEqual(calls,[], 'never calls orientation lock after fullscreen denial');
});

const ROOM_FIXTURE = `<!doctype html><meta charset="utf-8"><style>body{margin:0}iframe{width:100vw;height:100dvh;border:0;display:block}</style><script>
window.__starfallCoopBridge={
  role:'guest',mode:'pk',team:'red',
  setInput(){},advance(){return 1},observeDifficulty(cb){cb('hard',true)},
  async start({heroId}){
    this.entryTrace=Array.from(frames[0].displayCalls);
    const {World}=await import('/sim.js');
    const world=new World({heroId,difficulty:'hard',seed:501});world.player.team='red';
    return world;
  }
};
</script><iframe title="room" id="mock-room" allow="fullscreen; autoplay" src="/index.html?coop=1&amp;renderer=2d"></iframe>`;

test('trusted solo and same-origin room entries both use the stored orientation without another choice', async t => {
  const {browser,skip}=await launch();
  if(skip)return t.skip(skip);
  const server=await serveDist();
  const shot=process.env.STARFALL_ORIENTATION_SHOTS;
  try{
    const context=await browser.newContext({viewport:{width:844,height:390},hasTouch:true});
    await context.route('**/orientation-room-test',route=>route.fulfill({contentType:'text/html',body:ROOM_FIXTURE}));
    await context.addInitScript(()=>{
      window.displayCalls=[];
      // Record the screen-orientation API request; not a claim that headless Chromium drives a physical screen.
      Object.defineProperty(screen.orientation,'lock',{value:async mode=>{displayCalls.push(mode);}});
      const request=Element.prototype.requestFullscreen;
      Element.prototype.requestFullscreen=function(...args){
        displayCalls.push('fullscreen');
        return request.apply(this,args);
      };
      if(!localStorage.getItem('sf-rebuild-settings'))
        localStorage.setItem('sf-rebuild-settings',JSON.stringify({tutorial:false,muted:true}));
    });
    const page=await context.newPage();
    const errors=[];
    page.on('pageerror',err=>errors.push(String(err.message)));
    await page.goto(server.url+'?renderer=2d');
    await page.locator('#home [data-action="settings"]').click();
    const setting=page.getByRole('combobox',{name:'屏幕方向'});
    assert.equal(await setting.inputValue(),'landscape');
    assert.equal(await page.locator('#portrait-start').count(),0);
    if(shot)await page.screenshot({path:join(shot,'ort-01-default-settings.png')});
    await page.locator('#settings-done').click();
    const start=page.locator('#start');
    await start.click();
    await page.waitForFunction(()=>displayCalls.join(',')==='fullscreen,landscape',null,{timeout:4000});
    assert.equal(await page.evaluate(()=>document.fullscreenElement?.id),'app');
    assert.ok(await page.locator('#selection').isVisible());
    await page.locator('#enter-match').click();
    await page.waitForFunction(()=>window.__starfall.screen==='battle',null,{timeout:20000});
    assert.deepEqual(await page.evaluate(()=>[...displayCalls]),['fullscreen','landscape']);
    assert.ok(await page.locator('#overlay').isHidden());
    if(shot)await page.screenshot({path:join(shot,'ort-02-solo-native-fullscreen.png')});
    // Return to a physical portrait viewport and save the alternate preference in solo settings.
    await page.goto(server.url+'?renderer=2d');
    await page.setViewportSize({width:390,height:844});
    await page.locator('#home [data-action="settings"]').click();
    await setting.selectOption('portrait');
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('sf-rebuild-orientation'))),'portrait');
    if(shot)await page.screenshot({path:join(shot,'ort-03-explicit-portrait-settings.png')});

    // Real same-origin iframe and trusted click; only room transport/World creation is a fixture.
    await page.goto(server.url+'orientation-room-test');
    const game=page.frameLocator('#mock-room');
    await game.locator('#selection [data-action="settings"]').click();
    assert.equal(await game.getByRole('combobox',{name:'屏幕方向'}).inputValue(),'portrait');
    await game.locator('#settings-done').click();
    await game.locator('#enter-match').click();
    const child=page.frames().find(f=>f.parentFrame());
    await child.waitForFunction(()=>displayCalls.join(',')==='fullscreen,portrait',null,{timeout:4000});
    assert.equal(await child.evaluate(()=>document.fullscreenElement?.id),'app');
    assert.equal(await page.evaluate(()=>document.fullscreenElement?.id),'mock-room');
    const entryTrace=await page.evaluate(()=>window.__starfallCoopBridge.entryTrace);
    assert.equal(entryTrace[0],'fullscreen','fullscreen requested before starting any room work');
    await child.waitForFunction(()=>window.__starfall.screen==='battle',null,{timeout:20000});
    assert.ok(await game.locator('#overlay').isHidden());
    assert.deepEqual(errors,[]);
    if(shot)await page.screenshot({path:join(shot,'ort-04-room-portrait-native-fullscreen.png')});
    await context.close();
  }finally{await browser.close();await server.close();}
});

test('fullscreen rejection leaves solo gameplay usable without a new question', async t => {
  const {browser,skip}=await launch();
  if(skip)return t.skip(skip);
  const server=await serveDist();
  try{
    const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
    await page.addInitScript(()=>{
      window.displayCalls=[];
      Element.prototype.requestFullscreen=function(){
        displayCalls.push('fullscreen denied');
        return Promise.reject(new DOMException('fixture rejection','NotAllowedError'));
      };
      Object.defineProperty(screen.orientation,'lock',{value:async mode=>{displayCalls.push(mode);}});
    });
    await page.goto(server.url+'?renderer=2d');
    await page.locator('#start').click();
    assert.deepEqual(await page.evaluate(()=>[...displayCalls]),['fullscreen denied']);
    assert.ok(await page.locator('#selection').isVisible());
    await page.locator('#enter-match').click();
    await page.waitForFunction(()=>window.__starfall.screen==='battle',null,{timeout:20000});
    assert.ok(await page.locator('#battle').isVisible());
    assert.ok(await page.locator('#overlay').isHidden());
    assert.deepEqual(await page.evaluate(()=>[...displayCalls]),['fullscreen denied']);
    assert.equal(await page.evaluate(()=>document.fullscreenElement),null);
  }finally{await browser.close();await server.close();}
});
