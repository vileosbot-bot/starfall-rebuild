import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {makeHostGame} from '../dist/coop-game-world.js';
import {prepareSnapshotWire,decodeSnapshotWire,makeSnapshotCodecState} from '../dist/coop-game-codec.js';

if (!process.execArgv.includes('--experimental-vm-modules')) {
  test('formal E singleton input epochs and unchanged 10 Hz', () => {
    const env={...process.env}; delete env.NODE_TEST_CONTEXT;
    const proc=spawnSync(process.execPath,['--experimental-vm-modules','--test',fileURLToPath(import.meta.url)],
      {env,encoding:'utf8',timeout:30000});
    console.log(proc.stdout); assert.equal(proc.status,0,(proc.error?.message||'')+proc.stdout+proc.stderr);
  });
} else {
  const {SourceTextModule,SyntheticModule,createContext}=await import('node:vm');
  const filename=process.env.COOP_E_BASE ? pathToFileURL(resolve(process.env.COOP_E_BASE,'dist/coop-game-net.js')) :
    new URL('../dist/coop-game-net.js',import.meta.url);
  const source=readFileSync(filename,'utf8');
  const addon=`
    export const probe = {
      host(w, sdk, codec=false) {
        role='host'; started=true; mode='pk'; peer='guest'; match='same-match'; host=w;
        peerSnapshotCodec=codec; wireRoom(sdk,role,generation);
      },
      guest(sdk) {
        role='guest'; started=true; mode='pk'; peer='host'; match='same-match';
        guest={world:{},accept:()=>true,localInput(){},discardInputIntent(){this.cleared=(this.cleared||0)+1;},telemetry(){return {cleared:this.cleared||0};}};
        wireRoom(sdk,role,generation);
      },
      frame(n, epoch) {tryAccept({tick:n,value:{tick:n,entities:[],inputEpoch:epoch}});},
      start:publish, reset:resetTransport, lose:()=>losePeer(false), restore:restorePeer,
    };`;
  async function client(){
    const channel=new Map(),sends=[],nodes=new Map(); let ms=0;
    const sdk={makeAction(name){
      const action={onMessage(fn){channel.set(name,fn);},async send(data,{target,metadata}){sends.push({name,data:structuredClone(data),target,metadata});}};
      return action;
    },onPeerJoin(f){channel.set('join',f);},onPeerLeave(){},onError(){},getPeers(){return {};},async leave(){}};
    const context=createContext({window:{addEventListener(){}},document:{createElement(){return {};},body:{append(){}},getElementById(k){if(!nodes.has(k))nodes.set(k,{});return nodes.get(k);}},
      performance:{now:()=>ms},structuredClone,TextEncoder,setTimeout(){},setInterval(){},clearTimeout(){},clearInterval(){}});
    const m=new SourceTextModule(source+addon,{context});
    await m.link(async key=>{
      const ns=await import(new URL(key,filename));
      return new SyntheticModule(Object.keys(ns),function(){for (const [k,v] of Object.entries(ns))this.setExport(k,v);},{context});
    });
    await m.evaluate();
    return {probe:m.namespace.probe,sdk,sends,bridge:context.window.__starfallCoopBridge,view:()=>context.window.coopGame.view(),
      join:peerId=>channel.get('join')({peerId}), emit:(name,data,peerId)=>channel.get(name)(structuredClone(data),{peerId}),time:t=>{ms=t;}};
  }
  const flush=()=>new Promise(r=>setImmediate(r));
  const auth=()=>makeHostGame({mode:'pk',hostHero:'tank',guestHero:'mage',seed:91});
  // This focused transport probe uses the JSON lane. Keep the wire fixture
  // below its production legacy size ceiling while executing the real World.
  const commandAuthority=()=>{const w=auth();w.snapshot=()=>({tick:w.tick,entities:[],effects:[]});return w;};
  test('10Hz snapshots carry only a transport fence, not a speed negotiation or extra input copies',async()=>{
    const c=await client();let t=0;
    c.probe.host({world:{player:{}},step(){t++;},snapshot(){return {tick:t,entities:[],effects:[]};}},c.sdk);
    c.probe.start();await flush();
    for(let i=1;i<=300;i++){c.time(i*1000/30);c.bridge.advance(1/30);await flush();}
    const sent=c.sends.filter(p=>p.name==='game-snap').map(s=>s.data);
    assert.deepEqual(sent.map(p=>p.tick),Array.from({length:101},(_,i)=>i*3));
    assert.ok(sent.every(p=>p.publishEvery===3&&p.value.inputEpoch===0));
    const g=await client();g.probe.guest(g.sdk);g.probe.frame(0,7);g.bridge.command({type:'stop'});
    assert.deepEqual(Object.keys(g.sends.at(-1).data).sort(),['inputEpoch','match','mode','packet','v']);
    g.probe.frame(3,undefined);g.bridge.command({type:'stop'}); // legacy host
    assert.deepEqual(Object.keys(g.sends.at(-1).data).sort(),['match','mode','packet','v']);
    const w=auth(),value=w.snapshot();value.inputEpoch=7;
    const wire=await prepareSnapshotWire({v:3,mode:'pk',match:'same-match',tick:w.tick,value,publishEvery:3},true);
    const decoded=await decodeSnapshotWire(wire.packet,wire.meta,makeSnapshotCodecState());
    assert.equal(decoded.publishEvery,3);assert.equal(decoded.value.inputEpoch,7);
  });
  test('a transport cut clears both unstepped seats; stale same-seat input cannot cross a resumed generation',async()=>{
    const h=await client(),w=commandAuthority(),g=await client();h.probe.host(w,h.sdk);g.probe.guest(g.sdk);g.probe.frame(0,0);
    assert.ok(h.bridge.command({type:'purchase',itemId:'boots'}).ok);
    assert.ok(g.bridge.command({type:'purchase',itemId:'boots'}).ok);
    const stale=g.sends.at(-1).data;h.emit('game-input',stale,'guest');
    const oldNoTag={...stale};delete oldNoTag.inputEpoch;oldNoTag.packet={...stale.packet,seq:17};
    h.probe.lose();h.probe.restore();await flush(); // 2 epoch bumps, same logical match/peer
    const epoch=h.sends.filter(s=>s.name==='game-snap').at(-1).data.value.inputEpoch;
    assert.ok(epoch>0);assert.equal(h.view().disconnected,false);
    const rejected=h.view().rejected;
    for(const item of [{...stale,packet:{...stale.packet,seq:16}},oldNoTag])h.emit('game-input',item,'guest');
    assert.equal(h.view().rejected,rejected+2);
    h.bridge.advance(1/30);
    assert.equal(w.lastApplied.host,null);assert.equal(w.lastApplied.guest,null);
    assert.ok([w.hostId,w.guestId].every(id=>!w.world.getEntity(id).items.includes('boots')));
    h.emit('game-input',{...stale,inputEpoch:epoch,packet:{...stale.packet,seq:18,tick:1}},'guest');
    h.bridge.advance(1/30);assert.equal(w.lastApplied.guest.seq,18);assert.ok(w.world.getEntity(w.guestId).items.includes('boots'));
    h.emit('game-input',{...oldNoTag,packet:{...oldNoTag.packet,seq:19,tick:2,command:{type:'stop'}}},'guest');
    h.bridge.advance(1/30);assert.equal(w.lastApplied.guest.seq,19,'old peers work again with a post-fence tick');
  });
  test('host-only cut resets guest intent once, without faking UI connection changes or losing the next genuine input',async()=>{
    const g=await client();g.probe.guest(g.sdk);
    let held=true,clears=0;const notices=[];
    g.bridge.observeConnection(x=>notices.push(x.state));
    g.bridge.observeInputEpoch(()=>{held=false;clears++;});
    g.probe.frame(0,1);g.probe.frame(3,1);assert.ok(held);
    g.bridge.setInput({x:1,y:0});g.probe.frame(6,2);g.probe.frame(9,2);
    assert.ok(!held);assert.equal(clears,1);assert.deepEqual(notices,['ready']);
    assert.equal(g.view().playback.cleared,1);
    g.bridge.setInput({x:0,y:0});assert.equal(g.sends.at(-1).data.inputEpoch,2);
    assert.deepEqual(g.sends.at(-1).data.packet.command,{type:'joystick',x:0,y:0});
    g.time(100);g.bridge.setInput({x:1,y:0});assert.equal(g.sends.at(-1).data.packet.command.x,1);
  });
  test('repeat RESUME ACK can be lost and sent again without discarding fresh same-seat commands',async()=>{
    const h=await client(),w=commandAuthority();h.probe.host(w,h.sdk);
    const resume={v:3,mode:'pk',match:'same-match',kind:'resume',nonce:'d'.repeat(32)};
    h.emit('game-ctrl',resume,'guest');await flush();
    const first=h.sends.filter(s=>s.name==='game-snap').at(-1).data.value.inputEpoch;
    const good={...resume,kind:undefined,inputEpoch:first,packet:{seq:1,tick:0,command:{type:'purchase',itemId:'boots'}}};
    h.emit('game-input',good,'guest');h.emit('game-ctrl',resume,'guest');await flush();
    assert.equal(h.sends.filter(s=>s.data.kind==='resume-ack').length,2);
    h.bridge.advance(1/30);assert.equal(w.lastApplied.guest?.type,'purchase');assert.equal(w.lastApplied.guest?.ok,true);
    assert.ok(w.world.getEntity(w.guestId).items.includes('boots'));
  });
}

test('10Hz remote ordinary travel and repair share one Euclidean .420 budget without altering the 2-tick forecast',async()=>{
  const {makeGuestGame}=await import('../dist/coop-game-world.js');
  const g=makeGuestGame({mode:'pk',guestHero:'fighter',difficulty:'normal'});
  const next=(tick)=>({tick,time:tick/30,mode:'pk',difficulty:'normal',viewId:1,viewTeam:'red',
    entities:[{id:1,type:'hero',team:'red',heroId:'fighter',isPlayer:true,alive:true,x:-17,y:-12,facing:0,radius:.55},
      {id:2,type:'hero',team:'blue',heroId:'tank',alive:true,x:-19+Math.max(0,Math.min(2.5,tick/30-.7))*9,y:-13,facing:0,radius:.55,moving:true}],
    events:[],effects:[],attacks:[],motion:[0,0,6.3,0]});
  let tick=0,last,max=0,forecast=0;
  for(let frame=0;frame<60;frame++){
    const ms=frame*1000/12;
    while(tick*1000/30+40<=ms+1e-6){if(tick<54||tick>60)assert.ok(g.accept(next(tick),tick*1000/30+40,3));tick+=3;}
    g.advance(1/12,ms);
    const p=g.world.getEntity(2);
    if(last&&p)max=Math.max(max,Math.hypot(p.x-last.x,p.y-last.y));last=p;
    forecast=Math.max(forecast,g.telemetry().extrapolationTicks);
  }
  assert.ok(max>.419,'fixture must exercise the combined cap rather than pass vacuously');
  assert.ok(max<=.420+1e-9,'ordinary remote step='+max);
  assert.ok(forecast<=2,'E keeps C forecast ceiling: '+forecast);
});
