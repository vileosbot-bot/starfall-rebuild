import test from 'node:test';
import assert from 'node:assert/strict';
import { launch, serveDist, openGame, startFrozen } from './browser-harness.mjs';

test('responsive HUD keeps key digits and controls visible without overlapping purchase/guide pills', async t => {
  const { browser, skip } = await launch();
  if (skip) { t.skip(skip); return; }
  const server = await serveDist();
  const apart=(a,b)=>a.right<=b.left+1||b.right<=a.left+1||a.bottom<=b.top+1||b.bottom<=a.top+1;
  try {
    for (const view of [
      {width:640,height:320,touch:true},
      {width:844,height:390,touch:true},
      {width:800,height:720,touch:true},
      {width:1280,height:720,touch:false}
    ]) {
      const tag=`${view.width}x${view.height}`;
      const {context,page,errors}=await openGame(browser,server.url,{...view,query:'?renderer=2d'});
      try {
        await startFrozen(page,{heroId:'fighter',seed:1122});
        // GAP-438: the opening announcement intentionally makes the coach HUD yield.
        // Freeze stops simulation, not the wall-clock banner timer. Measure the
        // settled layout, but keep the visibility assertions below unconditional.
        await page.waitForFunction(()=>{
          const hud=document.querySelector('#hud');
          const kill=document.querySelector('#kill-banner');
          const announce=document.querySelector('#announce-banner-wrap');
          return !hud.classList.contains('has-kill-banner') &&
            !hud.classList.contains('has-announce-banner') &&
            (!kill || kill.hidden) && (!announce || announce.hidden);
        });
        const result=await page.evaluate(()=>{
          const s=window.__starfall,w=s.world,p=w.player;
          w.command({type:'autoBuy',enabled:false});
          Object.assign(p,{x:0,y:0,items:[],gold:12345,kills:12,deaths:3,assists:14,cs:123});
          w.score.blue=23;w.score.red=19;
          const original=s.renderer.worldToScreen;
          s.renderer.worldToScreen=()=>({x:s.renderer.width/2,y:-100,behind:false});
          try {
            s.hud();s.hud();
            // Do not wait on the objective itself: failure to restore it is a regression.
            const objective=document.querySelector('#objective');
            const rect=el=>{
              const r=el.getBoundingClientRect();
              let visible=r.width>0&&r.height>0;
              for(let e=el;e;e=e.parentElement){
                const c=getComputedStyle(e);
                visible=visible&&c.display!=='none'&&c.visibility!=='hidden'&&Number(c.opacity)>0;
              }
              return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,visible,text:el.textContent,
                clipped:el.scrollWidth>el.clientWidth+1};
            };
            const selectors=['#minimap','#scorebar','#wave-time','#objective','.hud-top-right',
              '#hero-card','#joystick','#skill-controls','#hud-autobuy','#guide-label','#shop-bag'];
            const boxes=Object.fromEntries(selectors.map(k=>[k,rect(document.querySelector(k))]));
            const digits=['#kda','#cs','#gold','#blue-score','#red-score','#match-time','#wave-time',
              '#health-text','#mana-text','#stat-ad','#stat-armor','#stat-mr','#stat-speed','#objective-text'];
            return {boxes,objectiveInert:objective.inert,
              duplicate:document.querySelectorAll('#card-gold,.hc-gold').length,
              balances:document.querySelectorAll('.hud-top-right #gold-chip > #gold').length,
              goldMotion:getComputedStyle(document.querySelector('#gold')).animationName,
              digits:Object.fromEntries(digits.map(k=>[k,rect(document.querySelector(k))])),
              skills:[...document.querySelectorAll('#skill-controls .sk')].map(rect)};
          } finally { s.renderer.worldToScreen=original; }
        });
        for(const [name,r] of [...Object.entries(result.boxes),...Object.entries(result.digits),
          ...result.skills.map((r,i)=>[`skill ${i}`,r])]){
          assert.ok(r.visible,`${tag}: ${name} is visible`);
          assert.ok(r.left>=-1&&r.top>=-1&&r.right<=view.width+1&&r.bottom<=view.height+1,
            `${tag}: ${name} is inside viewport: ${JSON.stringify(r)}`);
        }
        assert.equal(result.objectiveInert,false,`${tag}: objective exits coach yield`);
        assert.equal(result.digits['#kda'].text,'12/3/14');
        assert.equal(result.digits['#cs'].text,'123');
        assert.equal(result.digits['#gold'].text,'12,345');
        assert.equal(result.duplicate,0,tag);
        assert.equal(result.balances,1,tag);
        assert.equal(result.goldMotion,'none',tag);
        assert.equal(result.digits['#blue-score'].text,'23');
        assert.equal(result.digits['#red-score'].text,'19');
        assert.equal(result.digits['#objective-text'].clipped,false,`${tag}: objective text not truncated`);
        assert.equal(result.skills.length,7);
        const entries=Object.entries(result.boxes);
        for(let i=0;i<entries.length;i++)for(let j=i+1;j<entries.length;j++){
          const [a,ar]=entries[i],[b,br]=entries[j];
          // The wave badge intentionally attaches to the lower border of the scorebar.
          if(a==='#scorebar'&&b==='#wave-time')continue;
          assert.ok(apart(ar,br),`${tag}: ${a} overlaps ${b}: ${JSON.stringify([ar,br])}`);
        }
        assert.deepEqual(errors,[],`${tag}: no page errors`);
      } finally { await context.close(); }
    }
  } finally { await browser.close(); await server.close(); }
});
