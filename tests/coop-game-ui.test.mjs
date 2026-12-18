import assert from 'node:assert/strict';
import test from 'node:test';
import { launch, serveDist } from './browser-harness.mjs';

test('official co-op iframe forwards the hero choice, stick, skill and shop without calling World methods itself', async t => {
  const { browser, skip } = await launch();
  if (!browser) return t.skip(skip);
  const server = await serveDist();
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 640 }, hasTouch: true });
    const failures = [];
    page.on('pageerror', error => failures.push(error.message));
    await page.route('**/coop-ui-test', route => route.fulfill({
      contentType: 'text/html', body: `<!doctype html><style>body{margin:0}iframe{width:100vw;height:100vh;border:0}</style>
        <script type="module">
          import {World} from '/sim.js';
          const result=window.uiTest={choices:[],commands:[],axes:[],advances:0,leaves:0};
          let view;
          window.__starfallCoopBridge={
            async start(options){
              result.choices.push(options.heroId);view=new World({seed:1122,heroId:options.heroId,noBots:true,noSpawns:true,autoBuy:false});
              view.player.gold=2000;
              view.step=()=>{throw Error('iframe may not step');};
              view.command=()=>{throw Error('iframe may not command directly');};
              return view;
            },
            advance(){result.advances++;return 1;},
            setInput(v){if(Math.hypot(v.x,v.y)>0)result.axes.push(v);},
            command(c){result.commands.push(c);return {ok:true};},
            leave(){result.leaves++;document.querySelector('iframe').remove();}
          };
          const f=document.createElement('iframe');f.src='/index.html?coop=1';document.body.append(f);
        </script>`
    }));
    await page.goto(server.url + 'coop-ui-test');
    const game = page.frameLocator('iframe');
    await game.locator('#selection').waitFor();
    await game.locator('[data-hero="marksman"]').click();
    await game.locator('#enter-match').click();
    await game.locator('#battle').waitFor();
    await game.locator('#match-loading').waitFor({state:'hidden',timeout:30000});
    assert.equal(await game.locator('#battle').getAttribute('data-renderer'), 'webgl2');
    assert.equal(await game.locator('#player-name').textContent(), '李广');
    const box=await game.locator('#joystick').boundingBox();
    const pointer={pointerType:'touch',pointerId:101,button:0,clientX:box.x+box.width*.8,clientY:box.y+box.height*.5};
    await game.locator('#joystick').dispatchEvent('pointerdown',pointer);
    await page.waitForFunction(()=>uiTest.axes.some(v=>v.x>.25));
    await game.locator('#joystick').dispatchEvent('pointerup',pointer);
    const skill=game.locator('button[data-skill="0"]');
    await skill.dispatchEvent('pointerdown',{pointerType:'touch',pointerId:102,button:0});
    await skill.dispatchEvent('pointerup',{pointerType:'touch',pointerId:102,button:0});
    await page.waitForFunction(()=>uiTest.commands.some(c=>c.type==='cast'&&c.slot===0));
    await game.locator('#shop-bag').click();
    for(const card of await game.locator('.item-card').all()){
      await card.click();
      if(await game.locator('#buy-item').isEnabled()){await game.locator('#buy-item').click();break;}
    }
    const proof=await page.evaluate(()=>uiTest);
    assert.deepEqual(proof.choices,['marksman']);
    assert.ok(proof.advances>0&&proof.commands.some(c=>c.type==='purchase'&&c.itemId));
    assert.deepEqual(failures,[]);
  } finally { await browser.close(); await server.close(); }
});

test('single-player home links to both room choices without affecting the single-player start', async t => {
  const { browser, skip } = await launch();
  if (!browser) return t.skip(skip);
  const server = await serveDist();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
    await page.goto(server.url);
    const dual = page.getByRole('link', { name: '双人模式', exact: true });
    assert.equal(await dual.isVisible(), true);
    await dual.click();
    assert.match(new URL(page.url()).pathname, /\/coop-game\.html$/);
    assert.equal(await page.locator('#mode-panel').isVisible(), false);
    assert.equal(await page.getByRole('button', { name: '新建房间', exact: true }).isVisible(), true);
    await page.getByRole('button', { name: '加入房间', exact: true }).click();
    assert.equal(await page.locator('#mode-panel').isVisible(), false, 'guest must not see mode choices');
    assert.equal(await page.locator('#mode-pk').isEnabled(), false, 'no guest mode change by keyboard');
    await page.locator('#key').fill('1234');
    assert.equal(await page.locator('#key').inputValue(), '1234');
    await page.locator('#leave-room').click();
    await page.getByRole('button', { name: '新建房间', exact: true }).click();
    assert.equal(await page.locator('#mode-coop').isChecked(), true);
    await page.locator('#mode-pk').check();
    assert.equal(await page.locator('#mode-pk').isChecked(), true);
    await page.locator('#leave-room').click();
    await page.locator('#back-single').click();
    await page.waitForFunction(() => window.__starfall?.screen === 'home');
    await page.evaluate(() => Object.defineProperty(document,'fullscreenEnabled',{configurable:true,value:false}));
    await page.locator('#start').click();
    await page.locator('#selection').waitFor();
    assert.equal(await page.locator('#battle').isVisible(), false);
    assert.equal(await page.locator('#coop-room-badge').isVisible(), false);
    assert.equal(await page.locator('#coop-difficulty').isVisible(), false);
    await page.locator('[data-difficulty="hard"]').click();
    assert.equal(await page.locator('[data-difficulty="hard"]').getAttribute('aria-checked'),'true');
  } finally {
    await browser.close();
    await server.close();
  }
});

// The room client and iframe are real; only signaling/packet delivery are
// looped back in one browser context to keep this regression network-free.
const pairSdk = `
export function joinRoom(config, roomId) {
  window.testPairOpenCount=(window.testPairOpenCount||0)+1;
  const bus = new BroadcastChannel(config.appId + ':' + roomId), id = crypto.randomUUID();
  const peers = new Set(), joins = [], leaves = [], handlers = new Map();
  function publish(message) { bus.postMessage({ ...message, from:id }); }
  bus.onmessage = ({ data:m }) => {
    if (m.to && m.to !== id) return;
    if (m.type === 'presence') {
      if (!peers.has(m.from)) {
        peers.add(m.from);
        if (!m.to) publish({ type:'presence', to:m.from });
        joins.forEach(fn => fn({ peerId:m.from }));
      }
    }
    if (m.type === 'leave' && peers.delete(m.from)) leaves.forEach(fn => fn({peerId:m.from}));
    if (m.type === 'data') handlers.get(m.action)?.(m.data,{ peerId:m.from });
  };
  publish({ type:'presence' });
  return {
    makeAction(action) { return {
      async send(data, { target:to }) {
        if(data.kind==='ready' && window.testPairHoldReady) {
          await new Promise(resolve=>{window.testPairReleaseReady=resolve;});
        }
        publish({ type:'data',action,data,to });
      },
      onMessage(fn) { handlers.set(action,fn); },
    }; },
    onPeerJoin(fn) { joins.push(fn); },
    onPeerLeave(fn) { leaves.push(fn); },
    onError() {}, getPeers() { return {}; },
    async leave() { publish({type:'leave'});bus.close(); },
  };
}`;

test('host-only mode and AI difficulty reach both seats; joining needs only the code', async t => {
  const { browser, skip } = await launch();
  if (!browser) return t.skip(skip);
  const server = await serveDist();
  try {
    for(const [mode, difficulty, label, side] of [['coop','hard','困难','blue'],['pk','easy','简单','red']]) {
      const context = await browser.newContext({viewport:{width:1024,height:640}});
      const host = await context.newPage(), guest = await context.newPage();
      await context.route('https://esm.sh/trystero@0.27.0/es2022/trystero.bundle.mjs', route=>route.fulfill({
        headers: {'Access-Control-Allow-Origin':'*'}, contentType:'text/javascript', body:pairSdk
      }));
      // Keep browser test focused on room settings and startup, not WebGL runtime.
      await context.route(/\/index\.html\?coop=1$/, route => route.fulfill({
        status:302,headers:{location:route.request().url()+'&renderer=2d'},body:''
      }));
      // Fullscreen is exercised separately by screen-orientation.test.mjs. Keep both draft tabs interactive here.
      await context.addInitScript(()=>Object.defineProperty(document,'fullscreenEnabled',{value:false}));
      await Promise.all([host.goto(server.url+'coop-game.html'),guest.goto(server.url+'coop-game.html')]);
      await host.locator('#host').click();
      await host.locator('#mode-'+mode).check();
      await host.locator('#key').fill('1234');
      await host.locator('#room-submit').click();
      await host.waitForFunction(()=>window.coopGame?.view().stage==='connecting');
      await guest.locator('#join').click();
      assert.equal(await guest.locator('#mode-panel').isVisible(),false);
      assert.equal(await guest.locator('#mode-pk').isEnabled(),false);
      await guest.locator('#key').fill('1234');
      await guest.locator('#room-submit').click();
      const home=host.frameLocator('#game'), away=guest.frameLocator('#game');
      await Promise.all([home.locator('#selection').waitFor(),away.locator('#selection').waitFor()]);
      assert.equal(await home.locator('#coop-room-badge').textContent(), (mode==='pk'?'PK':'同队')+' · 房主');
      assert.equal(await away.locator('#coop-room-badge').textContent(), (mode==='pk'?'PK':'同队')+' · 客人');
      assert.equal(await away.locator('#difficulty').isVisible(),false);
      assert.equal(await away.locator('#coop-difficulty').textContent(),'普通');
      // A guest-side call to the shared bridge must fail as well as the hidden UI.
      assert.equal(await guest.evaluate(()=>window.__starfallCoopBridge.setDifficulty('hard')),false);
      if(mode==='pk'){
        await away.locator('[data-hero="marksman"]').click();
        await away.locator('#enter-match').click();
        await host.waitForFunction(()=>window.coopGame.view().picks?.guest==='marksman');
        assert.equal(await away.locator('#enter-match').textContent(),'等对方确认英雄…');
        assert.equal(await away.locator('#match-loading').isVisible(),false);
        assert.equal(await away.locator('[data-hero="mage"]').isEnabled(),false, 'guest cannot show a different hero after confirming');
        assert.equal(await away.locator('#hero-next').isEnabled(),false);
        await away.locator('#enter-match').press('ArrowRight');
        assert.equal(await away.locator('[data-hero="marksman"]').getAttribute('aria-selected'),'true');
      }
      await home.locator('[data-difficulty="'+difficulty+'"]').click();
      await away.getByText(label,{exact:true}).and(away.locator('#coop-difficulty')).waitFor();
      assert.equal(await away.locator('#difficulty-description').textContent(),'由房主设置');
      assert.equal(await guest.evaluate(()=>window.coopGame.view().difficulty),difficulty);
      await home.locator('#enter-match').click();
      await host.waitForFunction(()=>window.coopGame.view().picks?.host==='fighter');
      assert.equal(await home.locator('[data-difficulty="normal"]').isEnabled(),false);
      if(mode==='coop'){
        await away.locator('#enter-match').click();
        await away.getByText('这名英雄已被队友选中，请换一位。',{exact:true}).waitFor();
        assert.equal(await away.locator('[data-hero="marksman"]').isEnabled(),true, 'a rejected pick allows a new choice');
        assert.equal(await home.locator('[data-hero="marksman"]').isEnabled(),false, 'host confirmation is still locked');
        await away.locator('[data-hero="marksman"]').click();
        await away.locator('#enter-match').click();
      }
      await Promise.all([home.locator('#battle').waitFor(),away.locator('#battle').waitFor()]);
      for (const [page, expected] of [[host,'blue'], [guest,side]]) {
        assert.equal(await page.frameLocator('#game').locator('#battle').getAttribute('data-renderer'),'canvas2d');
        assert.deepEqual(await page.locator('#game').evaluate(frame=>{
          const p=frame.contentWindow.__starfall.world;
          return [p.options.difficulty,p.player.team];
        }),[difficulty,expected]);
      }
      await context.close();
    }
  } finally { await browser.close(); await server.close(); }
});

test('two hosts sharing a code cannot pair a guest ambiguously; cancel and retry restores the remaining host', async t => {
  const { browser, skip } = await launch();
  if (!browser) return t.skip(skip);
  const server = await serveDist();
  try {
    const context = await browser.newContext({viewport:{width:960,height:680}});
    await context.route('https://esm.sh/trystero@0.27.0/es2022/trystero.bundle.mjs', route=>route.fulfill({
      headers:{ 'Access-Control-Allow-Origin':'*' },contentType:'text/javascript',body:pairSdk,
    }));
    const [host, competingHost, guest] = await Promise.all([context.newPage(),context.newPage(),context.newPage()]);
    await Promise.all([host,competingHost,guest].map(p=>p.goto(server.url+'coop-game.html')));
    for (const [p,mode] of [[host,'coop'],[competingHost,'pk']]) {
      await p.locator('#host').click();
      await p.locator('#mode-'+mode).check();
      await p.locator('#key').fill('9471');
      await p.locator('#room-submit').click();
    }
    for (const p of [host,competingHost]) await p.locator('#status').filter({hasText:'相同口令'}).filter({hasText:'另一个房主'}).waitFor();

    await guest.locator('#join').click();
    await guest.locator('#key').fill('9471');
    await guest.locator('#room-submit').click();
    await guest.locator('#status').filter({hasText:'多个房主'}).waitFor({timeout:5000});
    for (const p of [host,competingHost,guest]) assert.equal(await p.locator('#game').count(),0);
    assert.equal(await guest.evaluate(()=>window.testPairOpenCount),1);
    assert.equal(await host.locator('#copy-code').isEnabled(),false,'a known conflicting code must not be shared');

    await competingHost.locator('#leave-room').click();
    await host.locator('#status').filter({hasText:'房间已创建'}).waitFor();
    assert.equal(await host.locator('#copy-code').isEnabled(),true);
    await host.evaluate(()=>{window.testPairHoldReady=true;});
    // A rejected attempt stays on the guest's form, with its code intact.
    // Wait for teardown to unlock it before repeating the actual submission.
    assert.equal(await guest.locator('#join').isVisible(),false);
    assert.equal(await guest.locator('#room-form').isVisible(),true);
    assert.equal(await guest.locator('#key').inputValue(),'9471');
    await guest.waitForFunction(()=>!document.querySelector('#room-submit').disabled);
    // Repeated keyboard/tap submission in the same UI event must open just
    // one connection, and closing the first network attempt must be complete.
    await guest.locator('#room-form').evaluate(form=>{form.requestSubmit();form.requestSubmit();});
    await host.waitForFunction(()=>typeof window.testPairReleaseReady==='function');
    assert.equal(await guest.locator('#game').count(),0,'guest waits until the host acknowledges the room');
    await host.evaluate(()=>window.testPairReleaseReady());
    await Promise.all([host,guest].map(p=>p.frameLocator('#game').locator('#selection').waitFor()));
    assert.equal(await guest.locator('#game').count(),1);
    assert.equal(await guest.evaluate(()=>window.testPairOpenCount),2);
    assert.equal(await guest.frameLocator('#game').locator('#coop-room-badge').textContent(),'同队 · 客人');
    assert.equal(await guest.frameLocator('#game').locator('#coop-difficulty').textContent(),'普通');
  } finally { await browser.close(); await server.close(); }
});

test('older long-invite host still opens the guest draft and match without the optional ready acknowledgement', async t => {
  const { browser, skip } = await launch();
  if (!browser) return t.skip(skip);
  const server = await serveDist();
  const key='a'.repeat(32), match='b'.repeat(32);
  try {
    const context = await browser.newContext({viewport:{width:960,height:680}});
    await context.route('https://esm.sh/trystero@0.27.0/es2022/trystero.bundle.mjs', route=>route.fulfill({
      headers:{ 'Access-Control-Allow-Origin':'*' },contentType:'text/javascript',body:pairSdk,
    }));
    await context.route(/\/index\.html\?coop=1$/, route=>route.fulfill({
      status:302,headers:{location:route.request().url()+'&renderer=2d'},body:''
    }));
    await context.addInitScript(()=>Object.defineProperty(document,'fullscreenEnabled',{value:false}));
    await context.route('**/legacy-room-host', route=>route.fulfill({
      contentType:'text/html',body:`<!doctype html><script type="module">
        import { joinRoom } from 'https://esm.sh/trystero@0.27.0/es2022/trystero.bundle.mjs';
        import { makeHostGame } from '/coop-game-world.js';
        const room=joinRoom({appId:'starfall-formal-coop-1',password:'${key}'},'formal-${key}');
        const control=room.makeAction('game-ctrl'), snaps=room.makeAction('game-snap');
        let peer, game;
        const envelope=data=>({v:1,match:'${match}',...data});
        control.onMessage(async(msg,{peerId})=>{
          if(msg.kind==='hello'&&!peer){
            peer=peerId;await control.send(envelope({kind:'welcome'}),{target:peer});
          }
          if(peer===peerId&&msg.kind==='pick'&&!game){
            const picks={host:'fighter',guest:msg.heroId};
            game=makeHostGame({hostHero:picks.host,guestHero:picks.guest});
            await control.send(envelope({kind:'start',picks}),{target:peer});
            setInterval(()=>{
              for(let i=0;i<3;i++)game.step();
              const {mode,viewTeam,difficulty,...value}=game.snapshot();
              void snaps.send(envelope({tick:value.tick,value}),{target:peer});
            },100);
          }
        });
        window.legacyFixtureReady=true;
      </script>`,
    }));
    const host=await context.newPage(), guest=await context.newPage();
    await host.goto(server.url+'legacy-room-host');
    await host.waitForFunction(()=>window.legacyFixtureReady);
    await guest.goto(server.url+'coop-game.html#invite='+key);
    const frame=guest.frameLocator('#game');
    await frame.locator('#selection').waitFor();
    assert.equal(await frame.locator('#coop-room-badge').textContent(),'同队 · 客人');
    assert.equal(await frame.locator('#coop-difficulty').textContent(),'普通');
    assert.equal(await guest.evaluate(()=>window.coopGame.view().roomCodeMode),'legacy');
    await frame.locator('[data-hero="marksman"]').click();
    await frame.locator('#enter-match').click();
    await frame.locator('#battle').waitFor();
    assert.deepEqual(await guest.locator('#game').evaluate(el=>{
      const w=el.contentWindow.__starfall.world;
      return [w.options.difficulty,w.player.heroId,w.player.team];
    }),['normal','marksman','blue']);
  } finally { await browser.close(); await server.close(); }
});
