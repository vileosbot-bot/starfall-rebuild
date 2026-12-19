import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import * as hud from '../dist/hud.js';
import * as models from '../dist/models3d.js';
import { hex, MAT, VERTEX_STRIDE } from '../dist/glkit.js';

const app = readFileSync(new URL('../dist/app.js', import.meta.url), 'utf8');
const near = (a,b) => assert.ok(Math.abs(a-b)<1e-6,`${a} != ${b}`);
function section(start,end) {
  const a=app.indexOf(start),b=app.indexOf(end,a+start.length);
  assert.ok(a>=0&&b>a);
  return app.slice(a,b);
}
function worldFixture() {
  const [player,ally,enemy,other] = [
    [1,'blue','fighter','程咬金'],[2,'blue','mage','王昭君'],[3,'red','marksman','李广'],[4,'red','assassin','荆轲']
  ].map(([id,team,heroId,name])=>({id,team,heroId,name,type:'hero',alive:true,isPlayer:id===1}));
  return { player, winner:null, events:[], getEntity:id=>[player,ally,enemy,other].find(h=>h.id===id) };
}
const kill=(id,killerId=1,victimId=3,more={})=>({id,time:id,type:'kill',killerId,victimId,team:killerId<3?'blue':'red',...more});

function announceFixture() {
  let now=0,id=0,result=0,audioStops=0;
  const timers=new Map(),shown=new Set();
  const banner={id:'announce-banner',style:{},classList:{add:name=>shown.add(name)}};
  let markup='';
  const wrap={hidden:true,get innerHTML(){return markup;},set innerHTML(value){markup=value;shown.clear();},
    querySelector:()=>banner};
  const world=worldFixture();
  const ctx={world,screen:'battle',battle:{dataset:{}},HEROES:[],escape:String,
    announceBannerTimer:null,announceBannerOutTimer:null,activeAnnounce:null,fallbackKillPending:null,
    bannerTierTiming:hud.bannerTierTiming,markBannerOut:hud.markBannerOut,mergeKillBannerDeath:hud.mergeKillBannerDeath,
    localTowerName:hud.localTowerName,
    ensureAnnounceBannerWrap:()=>wrap,$:sel=>sel==='#announce-banner-wrap'?wrap:{classList:{add(){},remove(){}}},
    performance:{now:()=>now},
    setTimeout(fn,delay){timers.set(++id,{fn,at:now+delay});return id;},
    clearTimeout(i){timers.delete(i);},
    audio:{voice:{stop(){audioStops++;}}},
    resultShown:false,resultTimer:null,modalType:null,modalLeavingTimer:null,
    showResult(){result++;ctx.resultShown=true;},
  };
  runInNewContext([
    section('const ANNOUNCE_PRIORITY=', 'function ensureAnnounceBannerWrap('),
    section('let announceSlots=[];', 'function shakeStrengthForPos('),
    section('function scheduleResult(){', "window.addEventListener('keydown'")
  ].join('\n'),ctx);
  function go(target) {
    for (;;) {
      const next=[...timers].sort((a,b)=>a[1].at-b[1].at)[0];
      if(!next||next[1].at>target)break;
      now=next[1].at;timers.delete(next[0]);next[1].fn();
    }
    now=target;
  }
  const push=(key,id)=>ctx.showAnnounceBanner({type:'announce',key,id,time:id,text:key,team:'blue'});
  return {ctx,world,wrap,banner,shown,go,push,result:()=>result,audioStops:()=>audioStops,
    pending:()=>JSON.parse(runInNewContext('JSON.stringify(pendingVisualAnnounces.map(b=>b.key))',ctx))};
}

test('GAP-553: shared tier timing preserves the four originals and uses importance consistently',()=>{
  assert.equal(typeof hud.bannerTierTiming,'function');
  assert.deepEqual([1,2,3,4].map(tier=>hud.bannerTierTiming(tier)),[
    {duration:1.6,minStay:1,out:.24},{duration:2,minStay:1.25,out:.24},
    {duration:2.4,minStay:1.6,out:.24},{duration:3,minStay:2.1,out:.24}
  ]);
  assert.deepEqual([hud.killBannerTier(false,true),hud.killBannerTier(false),hud.killBannerTier(true,true)],[1,2,4]);
  const {ctx}=announceFixture();
  for(const [key,tier] of [['minions_spawn',1],['tower_destroyed',2],['triple_kill',3],['first_blood',4],['ace',4],['victory',4],['defeat',4]])
    assert.equal(ctx.buildAnnounceBannerSpec({key,team:'neutral'}).tier,tier,key);
});

test('GAP-553: actual personal queue delays a higher entry until minimum dwell and retains exact 240ms exit',()=>{
  const world=worldFixture(),queue=hud.createKillBannerQueue();
  world.events.push(kill(1));
  let state=queue.step(world,0);
  assert.equal(state.active.eventId,1);
  assert.equal(state.active.remaining,2000);
  world.events.push(kill(2,2,4,{firstBlood:true}));
  state=queue.step(world,100); assert.equal(state.active.eventId,1); assert.equal(state.pendingCount,1);
  state=queue.step(world,1249); assert.equal(state.active.eventId,1); assert.ok(!state.active.exiting);
  state=queue.step(world,1250); assert.equal(state.active.eventId,1); assert.equal(state.active.exiting,true);
  assert.equal(state.active.remaining,240);
  state=queue.step(world,1489); assert.equal(state.active.eventId,1);
  state=queue.step(world,1490); assert.equal(state.active.eventId,2); assert.equal(state.active.remaining,3000);
  state=queue.step(world,4490); assert.equal(state.active.exiting,true);
  state=queue.step(world,4730); assert.equal(state.active,null);
});

test('GAP-551/553: queued sticky death can merge, waits for minimum dwell, then lasts to respawn',()=>{
  const world=worldFixture(),queue=hud.createKillBannerQueue({includeDeath:true});
  world.events.push(kill(1)); assert.equal(queue.step(world,0).active.eventId,1);
  world.player.alive=false;
  world.events.push(kill(2,3,1));
  assert.equal(queue.step(world,200).active.eventId,1);
  assert.match(queue.mergeDeath(2,'双杀').text,/双杀$/);
  assert.equal(queue.mergeDeath(19,'不应出现'),null);
  assert.equal(queue.step(world,1249).active.eventId,1);
  assert.equal(queue.step(world,1250).active.exiting,true);
  const death=queue.step(world,1490).active;
  assert.equal(death.eventId,2); assert.equal(death.sticky,true);
  assert.match(death.text,/双杀$/);
  assert.equal(queue.step(world,7000).active.eventId,2);
  world.player.alive=true; assert.equal(queue.step(world,7001).active,null);
});

test('GAP-553: saved dead world reconstructs only the latest sticky player death',()=>{
  const world=worldFixture(),queue=hud.createKillBannerQueue({includeDeath:true});
  world.player.alive=false;
  world.events.push(kill(1,3,1),kill(8,4,1));
  const state=queue.step(world,0);
  assert.equal(state.active.eventId,8);
  assert.match(state.active.text,/荆轲/);
  assert.equal(state.pendingCount,0);
});

test('GAP-552/553: announcement backlog still caps at 4 and the highest item waits through min dwell and exit',()=>{
  const h=announceFixture();
  h.push('ace',1);
  for(const [i,key] of ['minions_spawn','epic_spawn','tower_destroyed','double_kill','triple_kill'].entries())h.push(key,i+2);
  assert.deepEqual(h.pending(),['epic_spawn','tower_destroyed','double_kill','triple_kill']);
  h.go(2999);assert.equal(h.ctx.activeAnnounce.key,'ace');assert.ok(!h.shown.has('is-out'));
  h.go(3000);assert.ok(h.shown.has('is-out'));
  assert.equal(h.banner.style.animationDuration,'240ms');
  h.go(3239);assert.equal(h.ctx.activeAnnounce.key,'ace');
  h.go(3240);assert.equal(h.ctx.activeAnnounce.key,'triple_kill');
});

test('GAP-553: queued terminal waits behind the current minimum and retains a full 3000ms + 240ms before results',()=>{
  const h=announceFixture();
  h.push('ace',1);h.go(100);h.push('tower_destroyed',2);
  h.world.winner='blue';h.push('victory',3);
  assert.equal(h.ctx.activeAnnounce.key,'ace');
  assert.deepEqual(h.pending(),['victory']);
  assert.equal(h.push('defeat',4),false);
  h.ctx.scheduleResult();assert.equal(h.result(),0);
  h.go(2099);assert.ok(!h.shown.has('is-out'));
  h.go(2100);assert.ok(h.shown.has('is-out'));
  h.go(2339);assert.equal(h.ctx.activeAnnounce.key,'ace');
  h.go(2340);assert.equal(h.ctx.activeAnnounce.key,'victory');
  h.ctx.scheduleResult();assert.equal(h.result(),0);
  h.go(5339);assert.ok(!h.shown.has('is-out'));
  h.go(5340);assert.ok(h.shown.has('is-out'));
  h.go(5579);h.ctx.scheduleResult();assert.equal(h.result(),0);
  h.go(5580);h.ctx.scheduleResult();assert.equal(h.result(),1);
  assert.equal(h.wrap.hidden,true);assert.equal(h.audioStops(),1);
});

test('GAP-553: reduced-motion exit keeps the common window but skips kill and announce animation',()=>{
  assert.equal(typeof hud.markBannerOut,'function');
  for(const id of ['kill-banner','announce-banner']){
    const classes=new Set(),node={id,style:{},classList:{add:c=>classes.add(c)},
      animate(){assert.fail('must not animate reduced motion');},
      ownerDocument:{defaultView:{matchMedia:()=>({matches:true})}}};
    hud.markBannerOut(node,240);
    assert.equal(node.style.opacity,'0');
    assert.equal(classes.has('is-out'),true);
    if(id==='announce-banner')assert.equal(node.style.animation,'none');
  }
});

test('GAP-564: actual tower mesh starts with the four-corner stepped profile up to y=3.6',()=>{
  assert.equal(models.TOWER_SHAFT_SIDES,4);
  assert.deepEqual(models.TOWER_TRIM_HEIGHTS,[1.25,2.75]);
  const profile=models.TOWER_PROFILE;
  assert.deepEqual([...new Set(profile.map(([r])=>r))],[.92,.78,.62,.54]);
  assert.equal(profile.at(-1)[1],3.6);
  const {base}=models.tower('blue',1);
  for(let j=0;j<profile.length-1;j++){
    const [r0,y0]=profile[j],[r1,y1]=profile[j+1];
    const corners=new Set();
    for(let i=j*24;i<(j+1)*24;i++){
      const off=i*VERTEX_STRIDE,[x,y,z]=base.buf.subarray(off,off+3);
      const expectedR=Math.abs(y-y0)<1e-6&&y0!==y1?r0:r1;
      assert.ok(Math.abs(y-y0)<1e-6||Math.abs(y-y1)<1e-6);
      if(y0===y1)assert.ok([r0,r1].some(r=>Math.abs(Math.hypot(x,z)-r)<1e-6));
      else near(Math.hypot(x,z),expectedR);
      const axis=Math.abs(x)<1e-6?0:1;
      assert.ok(Math.abs(x)<1e-6||Math.abs(z)<1e-6,'each ring has only four axis-aligned corners');
      corners.add(axis+':'+Math.sign(axis?x:z));
    }
    assert.equal(corners.size,4);
  }
});

test('GAP-564/565: trim is on both levels, window count/team/normal and gem sockets stay intact',()=>{
  for(const team of ['blue','red'])for(const tier of [1,2,3]){
    const {base,gem,gemY}=models.tower(team,tier);
    assert.ok(gem.count>0);near(gemY,1.35+2.5*(1+(tier-1)*.08)+1.2);
    const glow=hex(team==='blue'?'#7fe7ff':'#ff9b73',.35),trim=hex(models.TEAM[team],.35);
    const windows=new Map(),trimHeights=new Set(),ribs=new Set();
    for(let off=0;off<base.n;off+=VERTEX_STRIDE){
      const b=base.buf,[x,y,z,nx,ny,nz,r,g,blue,alpha,mat]=b.subarray(off,off+11);
      if(mat===MAT.rock&&Math.abs(y-1.98)<1e-6){
        const d=(Math.abs(x)+Math.abs(z))*Math.SQRT1_2-.78*Math.SQRT1_2;
        assert.ok(d>=-.017&&d<=.045,'rib stays seated on the .78 face just below the next step');
        ribs.add(`${Math.sign(x)},${Math.sign(z)}`);
      }
      if(Math.abs(alpha-.35)>1e-6)continue;
      if(mat===MAT.metal&&[r,g,blue].every((c,i)=>Math.abs(c-trim[i])<1e-6)){
        const level=models.TOWER_TRIM_HEIGHTS.find(h=>Math.abs(Math.abs(h-y)-.04)<1e-6);
        assert.ok(level!==undefined,'trim returns straddle the authored ring height');
        trimHeights.add(level);
      }
      if(mat!==MAT.crystal||b[off+12]!==0)continue;
      [r,g,blue].forEach((c,i)=>near(c,glow[i]));
      assert.ok(y>=1.93-1e-6&&y<=3.29+1e-6);
      assert.ok(x*nx+z*nz>0);
      const key=`${Math.sign(x)},${Math.sign(z)}`;
      windows.set(key,(windows.get(key)??0)+1);
    }
    assert.equal(ribs.size,4);
    assert.deepEqual([...trimHeights].sort(),[1.25,2.75]);
    assert.deepEqual([...windows.values()],[12,12,12,12]);
  }
});
