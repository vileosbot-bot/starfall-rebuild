import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

// Always use the production publisher and its real lifecycle functions. The
// test module alone supplies an isolated authority and virtual transport.
if (!process.execArgv.includes('--experimental-vm-modules')) {
  test('formal latest-only publisher under controlled send pressure', () => {
    const environment={...process.env};
    delete environment.NODE_TEST_CONTEXT;
    const p=spawnSync(process.execPath,['--experimental-vm-modules','--test',fileURLToPath(import.meta.url)],
      {encoding:'utf8',timeout:30000,env:environment});
    assert.match(p.stdout,/latest-only drains newest completed tick with 250 ms send/);
    console.log(p.stdout);
    assert.equal(p.status,0,(p.error?.message || '')+p.stdout+p.stderr);
  });
} else {
  const {SourceTextModule,SyntheticModule,createContext}=await import('node:vm');
  const root=process.env.COOP_PUBLISH_BASELINE || fileURLToPath(new URL('../',import.meta.url));
  const gameWorld=await import(pathToFileURL(join(root,'dist','coop-game-world.js')));
  const {makeGuestGame}=gameWorld;
  const net=readFileSync(join(root,'dist','coop-game-net.js'),'utf8');
  const old=!net.includes('function sendLatestSnapshot()');
  const addon=`
    export const probe = {
      start(source, output, target='peer-1') {
        room = {leave:async()=>{}};
        host=source;
        snapshots=output;
        if (typeof peerSnapshotCodec !== 'undefined') peerSnapshotCodec=true;
        peer=target;
        started=true;
        role='host';
        mode='pk';
        match='test-match';
        publish();
      },
      replaceWire(output, target) {
        resetTransport();
        lastSentTick=-1;
        peer=target;
        snapshots=output;
        publish();
      }
    };`;
  const testingNamespace = net.includes("from './coop-game-codec.js'") ? '' : old ? '' : `
    let peerSnapshotCodec=true;
    const snapshotTx={};
    const {prepareSnapshotWire,sendSnapshotWire}=globalThis.testingCodec;
  `;
  async function room(hold) {
    let now=0, authorityTick=0, pending=[], sends=[], commits=[], prepareGate;
    let active=0, peak=0;
    const roomHost={hostId:1,guestId:2,world:{player:{team:'blue'},winner:null},
      step(){authorityTick++;},
      snapshot(){return {tick:authorityTick,winner:this.world.winner,entities:[{id:1}],effects:[{kind:'test'}]};}};
    const wire={async send(packet,{target}){
      const row={tick:packet.tick,target,start:now,worldTick:authorityTick,winner:packet.value?.winner};
      sends.push(row);active++;peak=Math.max(peak,active);
      await new Promise(resolve=>pending.push({at:now+hold,resolve}));
      active--; row.end=now;
    }};
    const testingCodec={
      makeSnapshotCodecState:()=>({reset(){}}),
      canUseSnapshotCodec:()=>true,
      canCompressSnapshots:()=>true,
      async prepareSnapshotWire(value) {
        if (prepareGate) {
          const wait=prepareGate;
          prepareGate=null;
          await wait;
        }
        return {packet:value,codec:'gzip',rawBytes:40_000,wireBytes:5_000,commit(){commits.push(value.tick);}};
      },
      sendSnapshotWire:(action,outbound,target)=>action.send(outbound.packet,{target}),
    };
    const nodes=new Map();
    const context=createContext({
      window:{addEventListener(){}},
      document:{getElementById(key){
        if(!nodes.has(key))nodes.set(key,{focus(){}});
        return nodes.get(key);
      }},
      performance:{now:()=>now},structuredClone,TextEncoder,testingCodec,
      setTimeout(){},clearTimeout(){},setInterval(){},clearInterval(){},
    });
    const module=new SourceTextModule(net+testingNamespace+addon,{context});
    await module.link(async key=>{
      const ns=key.includes('codec') ? {...await import(pathToFileURL(join(root,'dist',key.slice(2)))),...testingCodec} :
        await import(pathToFileURL(join(root,'dist',key.slice(2))));
      return new SyntheticModule(Object.keys(ns),function(){
        for(const [name,val] of Object.entries(ns))this.setExport(name,val);
      },{context});
    });
    await module.evaluate();
    const {probe}=module.namespace;
    const view=()=>context.window.coopGame.view();
    const flush=async()=>{
      const ready=pending.filter(p=>now>=p.at);
      pending=pending.filter(p=>now<p.at);
      for(const p of ready)p.resolve();
      for(let i=0;i<10;i++) await Promise.resolve();
    };
    const advance=()=>context.window.__starfallCoopBridge.advance(1/30);
    for(let i=0;i<2;i++)await flush();
    const dispatches=[];
    if(!process.env.COOP_PUBLISH_BASELINE)
      context.window.__starfallCoopBridge.observeSnapshotSend(ms=>dispatches.push(ms));
    return {view,sends,commits,dispatches,get peak(){return peak;},roomHost,wire,probe,advance,flush,
      time(ms){now=ms;}, holdPrepare(){let finish;prepareGate=new Promise(r=>{finish=r;});return finish;}};
  }
  for(const hold of [50,110,180,250])test(`latest-only drains newest completed tick with ${hold} ms send`,async()=>{
    const c=await room(hold);
    c.probe.start(c.roomHost,c.wire);
    await c.flush();
    for(let ms=2;ms<=1620;ms+=2){
      c.time(ms);
      // 30 host ticks per second; rounding to the nearest 2 ms here only
      // affects scheduling, never the authoritative fixed-step dt.
      if (ms<=1200 && Math.floor(ms*.03)>Math.floor((ms-2)*.03)) c.advance();
      await c.flush();
    }
    const data={hold,peak:c.peak,sends:c.sends,commits:c.commits,publishing:c.view().publishing};
    console.log(JSON.stringify(data));
    assert.equal(c.peak,1);
    assert.equal(c.sends[0].tick,0);
    assert.ok(c.sends.every((s,i)=>s.tick===s.worldTick && (i===0 || s.tick>c.sends[i-1].tick)));
    assert.equal(c.sends.at(-1).tick,36);
    assert.equal(c.view().sent,c.sends.length);
    if(!process.env.COOP_PUBLISH_BASELINE)
      assert.deepEqual(c.dispatches,c.sends.map(s=>s.start),'record dispatch start, not promise completion');
    if(hold>=110)assert.ok(c.sends.some((s,i)=>i>0&&s.start===c.sends[i-1].end),
      'pending send drains immediately on promise settlement');
    assert.ok(data.publishing,'latest-only telemetry is present');
    assert.equal(data.publishing.sendPromiseMs.p95,hold);
    assert.equal(data.publishing.rawBytes.p95,40000);
    assert.equal(data.publishing.wireBytes.p95,5000);
    assert.equal(data.publishing.pendingTick,-1);
    assert.equal(data.publishing.inFlightTick,-1);
    if(hold>=110)assert.ok(data.publishing.inFlightSkipped>0);
    if(hold>=180)assert.ok(data.publishing.overwritten>0);
  });
  test('reset during preparation or during an old send cannot drain into the new wire',async()=>{
    assert.ok(!old,'baseline has no async codec/epoch guard test path');
    const c=await room(110), finish=c.holdPrepare();
    c.probe.start(c.roomHost,c.wire);
    await c.flush();
    assert.deepEqual(c.sends,[]);
    c.time(20);
    c.probe.replaceWire(c.wire,'peer-2');
    await c.flush();
    assert.deepEqual(c.sends.map(s=>s.target),['peer-2']);
    finish();
    await c.flush();
    assert.deepEqual(c.sends.map(s=>s.target),['peer-2']);
    c.time(50);
    c.advance(); c.advance(); c.advance();
    c.probe.replaceWire(c.wire,'peer-3');
    await c.flush();
    assert.deepEqual(c.sends.map(s=>s.target),['peer-2','peer-3']);
    c.time(130); await c.flush();
    assert.equal(c.view().publishing.inFlightTick,3);
    assert.equal(c.view().sent,0);
    c.time(160); await c.flush();
    assert.equal(c.view().sent,1);
    assert.equal(c.view().publishing.inFlightTick,-1);
    assert.deepEqual(c.commits,[3]);
    if(!process.env.COOP_PUBLISH_BASELINE)
      assert.deepEqual(c.dispatches,[50],'only the current transport can influence host resolution');
  });
  test('authoritative final tick replaces any queued ordinary snapshot',async()=>{
    const c=await room(110);
    c.probe.start(c.roomHost,c.wire);
    await c.flush();
    c.time(40);c.advance();c.advance();c.advance();
    c.time(80);c.advance();
    c.roomHost.world.winner='blue';
    c.advance();
    await c.flush();
    c.time(110);await c.flush();
    c.time(220);await c.flush();
    assert.deepEqual(c.sends.map(s=>[s.tick,s.winner]),[[0,null],[4,'blue']]);
    assert.equal(c.view().sent,2);
  });

  const own=(e={})=>({id:1,type:'hero',isPlayer:true,isHuman:true,heroId:'tank',team:'red',alive:true,
    x:54.6,y:52,radius:.55,facing:Math.PI,moving:true,...e});
  const snapshot=(tick,entity,enemies=[])=>({tick,time:tick/30,mode:'pk',difficulty:'normal',
    viewId:1,viewTeam:'red',motion:[0,0,6.3,1],entities:[entity,...enemies]});
  test('combat-lock fallback extrapolates only ordinary travel, never walls, bodies or displacement',()=>{
    const base=(config={})=>makeGuestGame({mode:'pk',guestHero:'tank',...config});
    const simulate=(a,b,extra=[])=>{
      const g=base();
      assert.ok(g.accept(snapshot(0,a,extra),0,2));
      assert.ok(g.accept(snapshot(2,b,extra),100,2));
      for(let ms=110;ms<=800;ms+=10)g.advance(.01,ms);
      assert.equal(g.telemetry().extrapolationTicks,2);
      assert.equal(g.telemetry().publishEvery,2);
      return g.world.player;
    };
    assert.ok(simulate(own(),own({x:54.2})).x < 54);
    assert.equal(simulate(own(),own({x:54.2,_motionUnsafe:true})).x,54.2);
    assert.equal(simulate(own(),own({x:54.2,_teleportedAt:1})).x,54.2);
    assert.equal(simulate(own(),own({x:54.2,stunTimer:1})).x,54.2);
    const blocker={id:2,type:'minion',team:'blue',alive:true,x:53.2,y:52,radius:.55};
    assert.equal(simulate(own(),own({x:54.2}),[blocker]).x,54.2);
    assert.equal(simulate(own({x:56.5,facing:0}),own({x:56.9,facing:0})).x,56.9);
  });
  test('async decode does not pollute callback-to-callback arrival intervals',()=>{
    const g=makeGuestGame({mode:'pk',guestHero:'tank'});
    g.accept(snapshot(0,own()),10,2);
    g.advance(.119,119);
    g.accept(snapshot(2,own()),90,2);
    g.advance(.160,279);
    g.accept(snapshot(4,own()),170,2);
    assert.equal(g.telemetry().arrivalMs.p95,80);
  });
}
