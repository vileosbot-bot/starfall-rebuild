import test from 'node:test';
import assert from 'node:assert/strict';
import { M } from '../dist/glkit.js';
import { HERO_BUILDERS, FIGHTER_AXE_SPEC } from '../dist/models3d.js';
import { HeroStage, computeHeroJointMatrices } from '../dist/render3d.js';
import { enableHeroShowcase } from '../dist/portraits.js';
import { launch, serveDist, openGame } from './browser-harness.mjs';

test('feedback4: Q sweeps once in front with both hands on the axe; combat uses its existing arc',()=>{
  const stage=Object.assign(Object.create(HeroStage.prototype),{heroId:'fighter',actionIndex:0,clock:0});
  enableHeroShowcase(stage);
  const model=HERO_BUILDERS.fighter('blue'), {shoulderX,handY}=model.spec;
  const play=stage.play(0);
  const sample=st=>{
    const {pose,matrices:m}=computeHeroJointMatrices(model,M.ident(),st);
    const point=y=>M.project(m.weaponR,shoulderX,handY+y,.04);
    const left=M.project(m.foreL,-shoulderX,handY,.04), grip=point(FIGHTER_AXE_SPEC.gripLY);
    return {action:pose.action,yaw:Math.atan2(m.weaponR[4],m.weaponR[6])*180/Math.PI,
      head:point(FIGHTER_AXE_SPEC.headY),error:Math.hypot(...left.slice(0,3).map((x,i)=>x-grip[i]))};
  };
  const trace=[];
  for(let i=0;i<=100;i++){
    play.elapsed=play.dur*i/100;
    const f=sample(stage.getShowcaseState(play.elapsed).poseSt);
    assert.equal(f.action,'s1');
    assert.ok(f.error<.08,'left hand on shaft at '+i+'%');
    if(i>20&&i<=58)assert.ok(f.yaw>trace.at(-1).yaw,'one-way cut at '+i+'%');
    trace.push(f);
  }
  for(const [i,yaw] of [[20,-110],[40,6],[58,104],[74,104]])
    assert.ok(Math.abs(trace[i].yaw-yaw)<.01,'axe yaw at '+i+'%');
  assert.ok(trace[20].head[0]<-1&&trace[40].head[2]>1&&trace[58].head[0]>1);
  for(const [t,yaw] of [[.24,65],[.56,-55]]){
    const frame=sample({move:0,t,atk:-1,skill:'s1',skillProg:t});
    assert.ok(Math.abs(frame.yaw-yaw)<.01,'battle Q must not inherit the stage retarget');
  }
});

test('feedback4: real selection tabs replay Q/E/R and passive; switching heroes and no WebGL are safe',async t=>{
  const {browser,skip}=await launch();
  if(skip)return t.skip(skip);
  const server=await serveDist();
  try{
    const {page,context,errors}=await openGame(browser,server.url);
    await page.evaluate(()=>{window.__starfall.freeze();window.__starfall.select();});
    assert.equal(await page.locator('#hero-stage-canvas').isVisible(),true);
    const rows=await page.evaluate(()=>{
      const stage=window.__starfall.stage;
      const click=slot=>document.querySelector('[data-detail-skill="'+slot+'"]').click();
      const rows=[];
      for(const slot of ['0','0','1','2','passive']){
        click(slot);
        const {key,dur}=stage.activePlay;
        stage.draw(dur*.5);
        const mid=stage.getShowcaseState();
        stage.draw(dur*.5+.001);
        rows.push([key,dur,mid.fromPlay,mid.actProg,stage.getShowcaseState().inAction]);
      }
      click('2');
      document.querySelector('#roster [data-hero="marksman"]').click();
      click('0');
      rows.push([stage.heroId,stage.activePlay,stage.getShowcaseState().inAction]);
      return rows;
    });
    assert.deepEqual(rows,[
      ['cast_s1',.90,true,.5,false],['cast_s1',.90,true,.5,false],
      ['cast_s2',.55,true,.5,false],['cast_ult',1.7,true,.5,false],
      ['attack',.90,true,.5,false],['marksman',null,false],
    ]);
    await page.addInitScript(()=>{
      const get=HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext=function(type,...rest){
        return type==='webgl2'?null:get.call(this,type,...rest);
      };
    });
    await page.reload();
    await page.evaluate(()=>window.__starfall.select());
    await page.locator('[data-detail-skill="1"]').click();
    assert.equal(await page.locator('#hero-art').isVisible(),true);
    assert.equal(await page.locator('[data-detail-skill="1"]').getAttribute('aria-pressed'),'true');
    assert.deepEqual(errors,[]);
    await context.close();
  }finally{await browser.close();await server.close();}
});
