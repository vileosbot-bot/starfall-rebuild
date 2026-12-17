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
    assert.equal(await page.locator('#mode-coop').isChecked(), true);
    await page.locator('#mode-pk').check();
    assert.equal(await page.locator('#mode-pk').isChecked(), true);
    await page.locator('#key').fill('1234');
    assert.equal(await page.locator('#key').inputValue(), '1234');
    assert.equal(await page.getByRole('button', { name: '新建房间', exact: true }).isVisible(), true);
    assert.equal(await page.getByRole('button', { name: '加入房间', exact: true }).isVisible(), true);
    await page.locator('#back-single').click();
    await page.waitForFunction(() => window.__starfall?.screen === 'home');
    await page.locator('#portrait-start').click();
    await page.locator('#selection').waitFor();
    assert.equal(await page.locator('#battle').isVisible(), false);
  } finally {
    await browser.close();
    await server.close();
  }
});
