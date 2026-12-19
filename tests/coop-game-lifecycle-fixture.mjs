import {SourceTextModule,SyntheticModule,createContext} from 'node:vm';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {readFileSync} from 'node:fs';
import {strict as assert} from 'node:assert';
const dir=resolve(process.argv[2]||fileURLToPath(new URL('../',import.meta.url)));
const entry=readFileSync(dir+'/dist/coop-game-net.js','utf8');
const namespaces=Object.fromEntries(await Promise.all(['./sim.js','./coop-game-lobby.js','./coop-game-world.js',...(/coop-game-codec/.test(entry)?['./coop-game-codec.js']:[]),...(/coop-game-display/.test(entry)?['./coop-game-display.js']:[])].map(async p=>[p,await import(pathToFileURL(dir+'/dist/'+p.slice(2)))])));
function setup(){
  let id=0,now=1,timerNo=0;
  const users=new Map(),timers=new Map(), failedPick=new Set(),failedStart=new Set(),failedResumeAck=new Set(),pausedSnapshots=new Set(),links=new Set(),leaveGates=new Map();
  const silentDrops=new Map(), delayedAckWrites=new Map(), selfByName=new Map(), rotateReplacement=new Set(), resumePackets=new Map();
  const bus={calls:[], traffic:[]},clients=[],deliveries=new Set();
  function deliver(receiver,action,data,from,metadata){
    const response=receiver.handlers[action]?.(structuredClone(data),{peerId:from,metadata:structuredClone(metadata)});
    if(response?.then){
      deliveries.add(response);
      void Promise.resolve(response).finally(()=>deliveries.delete(response)).catch(()=>{});
    }
  }
  const linkKey=(a,b)=>[a,b].sort().join(':');
  const lookup=id=>[...users.values()].flat().findLast(peer=>peer.id===id&&peer.member);
  function setLink(a,b,up,asymmetric=false) {
    const x=lookup(a),y=lookup(b),key=linkKey(a,b);
    assert.ok(x?.member&&y?.member,'only existing SDK room members can restore their transport');
    if(up) {links.delete(key);queue(()=>{if(!asymmetric)x.joined.forEach(f=>f({peerId:y.id}));y.joined.forEach(f=>f({peerId:x.id}));});}
    else {links.add(key);queue(()=>{if(!asymmetric)x.left.forEach(f=>f({peerId:y.id}));y.left.forEach(f=>f({peerId:x.id}));});}
  }
  const list=key=>users.get(key)||[];
  const queue=f=>queueMicrotask(f);
  const set=(f,d,repeat)=>{const i=++timerNo;timers.set(i,{f,at:now+Math.max(1,d),repeat});return i;};
  const clear=i=>timers.delete(i);
  function fakeJoin(cfg,key) {
    const others=list(key).slice(), members=users.get(key)||[];
    let alive=true;
    const name=cfg.relayConfig.urls[0], peerId=(!rotateReplacement.delete(name)&&selfByName.get(name))||'peer-'+(++id);
    const mine={id:peerId,member:true,handlers:{},joined:[],joinedIds:new Set(),left:[],errors:[],name};
    selfByName.set(name,peerId);
    members.push(mine);users.set(key,members);bus.calls.push(mine.name);
    queue(()=>{for(const w of others) {
      if(!alive||!w.member)continue;
      mine.joinedIds.add(w.id);w.joinedIds.add(mine.id);
      mine.joined.forEach(f=>f({peerId:w.id}));w.joined.forEach(f=>f({peerId:mine.id}));
    }});
    return {
      makeAction(action){return {
        async send(data,{target,metadata}) {
          if(!alive||links.has(linkKey(mine.id,target)))throw Error('closed room transport');
          if(action==='game-ctrl'&&data.kind==='pick'&&failedPick.delete(mine.name))throw Error('simulated local channel write failure');
          if(action==='game-ctrl'&&data.kind==='start'&&failedStart.delete(mine.name))throw Error('simulated START channel write failure');
          if(action==='game-ctrl'&&data.kind==='resume-ack'&&failedResumeAck.delete(mine.name))throw Error('simulated ACK write failure');
          const lossKey=mine.id+':'+data.kind,remaining=silentDrops.get(lossKey)||0;
          if(data.kind==='resume')resumePackets.set(mine.id,structuredClone(data));
          bus.traffic.push({from:mine.id,to:target,k:data.kind||action,at:now,dropped:remaining>0});
          if (remaining) { silentDrops.set(lossKey,remaining-1); return; }
          if (data.kind==='resume-ack'&&delayedAckWrites.has(mine.id)) {
            const pending=delayedAckWrites.get(mine.id);delayedAckWrites.delete(mine.id);
            return pending; // resolves only after this transport has been cut again
          }
          if(action==='game-snap'&&pausedSnapshots.has(target))return;
          const recv=list(key).find(x=>x.id===target&&x.member);
          if(!recv)throw Error('peer departed');
          queue(()=>{if(recv.member)deliver(recv,action,data,mine.id,metadata);});
        },
        onMessage(f){mine.handlers[action]=f;}
      };},
      onPeerJoin(f,opts){mine.joined.push(f);if(opts?.replay)for(const peerId of mine.joinedIds)queue(()=>f({peerId}));},onPeerLeave(f){mine.left.push(f);},onError(f){mine.errors.push(f);},getPeers(){return {};},
      async getSelf(){return {peerId:mine.id};},
      async leave(){
        if(!alive)return;
        const gate=leaveGates.get(mine.name);
        if(gate)await gate;
        alive=false;mine.member=false;
        for(const w of list(key))if(w.member)queue(()=>{w.joinedIds.delete(mine.id);w.left.forEach(f=>f({peerId:mine.id}));});
      }
    };
  }
  const settle=async()=>{
    const idle=()=>!deliveries.size&&!clients.some(c=>{
      const state=c.state();
      return (state.publishing?.inFlightTick??-1)>=0 || state.stage==='closing'&&!leaveGates.has(c.name);
    });
    // Let queued peer/control callbacks run before checking the real async
    // codec boundary; a fixed number of microtasks cannot drain gzip streams.
    for(let i=0;i<5;i++)await new Promise(r=>setImmediate(r));
    const deadline=Date.now()+2000;
    while(!idle()&&Date.now()<deadline)await new Promise(r=>setTimeout(r,1));
    assert.ok(idle(),'fixture codec and transport work must settle');
  };
  async function tick(ms) {
    now+=ms;
    for(const [i,t] of [...timers])if(t.at<=now){
      if(t.repeat&&timers.has(i))t.at=now+t.repeat;else timers.delete(i);
      t.f();
    }
    await settle();
  }
  async function client(n) {
    const nodes=new Map(),events=new Map(),frames=[];
    const elem=id=>{if(!nodes.has(id))nodes.set(id,{id,hidden:false,checked:false,disabled:false,value:'',textContent:'',focus(){},select(){}});return nodes.get(id);};
    elem('notice').hidden=true;const window={__COOP_NETWORK_TEST:{signalUrl:'ws://127.0.0.1:'+(8000+n)+'/'},addEventListener(k,f){events.set(k,f);}};
    const document={
      getElementById:elem,
      createElement(type){return {type,remove(){const ix=frames.indexOf(this);if(ix>=0)frames.splice(ix,1);}};},
      body:{append(x){frames.push(x);}}
    };
    const location={hash:'',pathname:'/coop-game.html',search:''};
    const ctx=createContext({window,document,location,URLSearchParams,history:{replaceState(){}},navigator:{},crypto,TextEncoder,CompressionStream,DecompressionStream,performance:{now:()=>now},structuredClone,
      setTimeout:(f,d)=>set(f,d,0),setInterval:(f,d)=>set(f,d,d),clearTimeout:clear,clearInterval:clear});
    const modules={};
    const make=(key,obj)=>modules[key]??(modules[key]=new SyntheticModule(Object.keys(obj),function(){for(const [a,v] of Object.entries(obj))this.setExport(a,v);},{context:ctx}));
    const module=new SourceTextModule(entry,{context:ctx,identifier:'coop-game-net.js',async importModuleDynamically(key){
      const s=make(key,{joinRoom:fakeJoin});
      if(s.status==='unlinked')await s.link(()=>{});
      if(s.status!=='evaluated')await s.evaluate();
      return s;
    }});
    await module.link(k=>make(k,namespaces[k]));await module.evaluate();
    const instance={
      id:n, name:window.__COOP_NETWORK_TEST?.signalUrl||'ws://127.0.0.1:'+(8000+n)+'/',
      elem,frames,events,bridge:window.__starfallCoopBridge,state:()=>window.coopGame.view(),
      select(side,code='join1234',mode='coop'){elem(side==='host'?'host':'join').onclick();elem('key').value=code;elem('mode-pk').checked=mode==='pk';},
      submit(){elem('room-form').onsubmit({preventDefault(){}});},
      async create(side,code,mode){
        this.select(side,code,mode);this.submit();
        for(let i=0;i<40;i++){
          await new Promise(r=>setTimeout(r,1));await settle();
          const {role,stage}=this.state();
          if(side==='host'&&role==='host'&&bus.calls.includes(this.name)||side==='guest'&&stage==='draft')break;
        }
      },
      leave(){this.bridge.leave();},pick(heroId, extra={}){return this.bridge.start({heroId,...extra});}
    };
    clients.push(instance);return instance;
  }
  function snap(c){return {stage:c.state().stage,role:c.state().role,mode:c.state().mode,picks:c.state().picks,tick:c.state().hostTick,remote:c.state().guestTick,disconnected:c.state().disconnected,frameCount:c.frames.length,notice:c.elem('notice').hidden?'':c.elem('notice').textContent,status:c.elem('status').textContent};}
  async function pair(mode='coop'){const host=await client(1),guest=await client(2);await host.create('host','join1234',mode);await guest.create('guest','join1234');assert.equal(host.state().stage,'draft');assert.equal(guest.state().stage,'draft');return {host,guest};}
  const failSdp=(mine,peerId)=>lookup(mine).errors.forEach(f=>f({code:'peer-connect-failed',peerId}));
  const restorePhysicalLink=(a,b)=>links.delete(linkKey(a,b));
  return {bus,client,pair,settle,tick,silentDrops,delayedAckWrites,failedPick,failedStart,failedResumeAck,pausedSnapshots,
    setLink,leaveGates,snap,failSdp,restorePhysicalLink,rotateReplacement,resumePackets,
    injectControl:(to,from,packet)=>deliver(lookup(to),'game-ctrl',packet,from),
  };
}
const results=[];
async function run(name, exercise) {
 try{const result=await exercise(setup());results.push({name,...result});}
 catch(e){results.push({name,error:e.message});}
}
await run('draft guest leaves then re-enters same code',async h=>{
  const {host,guest}=await h.pair('pk');
  assert.equal(host.bridge.setDifficulty('hard'),true);
  const prior=guest.pick('marksman').catch(e=>e.message);await h.settle();
  const hostBefore=h.snap(host); guest.leave();await h.settle();
  const hostAfter=h.snap(host);await guest.create('guest');await h.settle();
  const guestAgain=h.snap(guest);return {pass:hostAfter.stage==='connecting'&&guestAgain.stage==='draft'&&host.state().difficulty==='hard',hostBefore,hostAfter,guestAgain,oldPick:await prior};
});
await run('PK mirror picks start on separate teams before and after a draft reset',async h=>{
  for(const reset of [false,true]){
    const room=reset ? setup() : h;
    const {host,guest}=await room.pair('pk');
    if(reset){
      guest.leave();await room.settle();
      await guest.create('guest');await room.settle();
    }
    const [hw,gw]=await Promise.all([host.pick('mage'),guest.pick('mage')]);
    assert.equal(hw.player.heroId,'mage');
    assert.equal(gw.player.heroId,'mage');
    assert.equal(hw.player.team,'blue');
    assert.equal(gw.player.team,'red');
    assert.notEqual(hw.player.id,gw.player.id);
  }
  return {pass:true};
});
await run('active host quits then guest has a clear recovery route without manufactured winner',async h=>{
  const {host,guest}=await h.pair('pk');
  const H=host.pick('tank');const G=guest.pick('marksman'); const [hw,gw]=await Promise.all([H,G]);
  host.bridge.advance(.12);await h.settle();
  const guestBefore=h.snap(guest), before=gw.winner;
  host.leave();await h.settle();
  return {pass:guest.state().stage==='lobby'||guest.state().stage==='interrupted',guestBefore,after:h.snap(guest),before,afterWinner:gw.winner,hostWinner:hw.winner};
});
await run('plain collision clears survivor when other host leaves and accepts next ordinary guest',async h=>{
  const a=await h.client(1),b=await h.client(2),g=await h.client(3);
  await a.create('host','join1234','coop');await b.create('host','join1234','pk');
  const collision=[h.snap(a),h.snap(b)];b.leave();await h.settle();
  const survivor=h.snap(a);await g.create('guest');return {pass:/相同口令/.test(collision[0].status)&&/相同口令/.test(collision[1].status)&&!survivor.status.includes('另一个房主')&&g.state().stage==='draft',collision,survivor,joined:h.snap(g)};
});
await run('duplicate local join submission enters SDK only once',async h=>{
  const host=await h.client(1),g=await h.client(2);await host.create('host');
  g.select('guest');g.submit();g.submit();
  for(let i=0;i<5;i++)await new Promise(r=>setTimeout(r,1));await h.settle();
  const count=h.bus.calls.filter(x=>x===g.name).length;
  return {pass:count===1&&g.state().stage==='draft',count,end:h.snap(g)};
});
await run('room view BFCache return does not revive stale room',async h=>{
  const {host,guest}=await h.pair();
  guest.events.get('pagehide')?.({persisted:true});await h.settle();guest.events.get('pageshow')?.({persisted:true});await h.settle();
  return {pass:guest.state().stage==='lobby'&&guest.frames.length===0,host:h.snap(host),guest:h.snap(guest)};
});
await run('normal guest pick local send reject can recover out of pending state',async h=>{
  const {host,guest}=await h.pair();h.failedPick.add(guest.name);
  let state='pending';guest.pick('marksman').then(()=>state='resolved',e=>state=e.message);await h.settle();
  await h.tick(25000);
  return {pass:state!=='pending',result:state,host:h.snap(host),guest:h.snap(guest)};
});
await run('same peer brief snapshot silence gives connection state and recovers',async h=>{
  const {host,guest}=await h.pair('pk');const H=host.pick('tank');const G=guest.pick('marksman');await Promise.all([H,G]);
  h.pausedSnapshots.add('peer-2');await h.tick(2500);guest.bridge.advance(.025);
  const blocked=guest.bridge.command({type:'move',x:20,y:-20}),note=h.snap(guest).notice;
  h.pausedSnapshots.delete('peer-2');host.bridge.advance(.12);await h.settle();guest.bridge.advance(.025);
  const resumed=guest.bridge.command({type:'move',x:20,y:-20});
  return {pass:!blocked.ok&&note.length>0&&resumed.ok&&h.snap(guest).notice==='',blocked,note,resumed,final:h.snap(guest)};
});
await run('host and guest have independent initialized auto-buy settings',async h=>{
  const {host,guest}=await h.pair('pk');
  const H=host.pick('tank',{autoBuy:false});const G=guest.pick('marksman',{autoBuy:true});
  const [hw,gw]=await Promise.all([H,G]);const st=[hw.player.autoBuy,hw.getEntity(host.state().guestId).autoBuy,gw.player.autoBuy];
  return {pass:JSON.stringify(st)==='[false,true,true]',start:st};
});
await run('lost terminal snapshot recovers on a connected but stalled seat without leaving',async h=>{
  const {host,guest}=await h.pair('pk');
  const [hw,gw]=await Promise.all([host.pick('tank'),guest.pick('marksman')]);
  const core=hw.entities.find(e=>e.type==='core'&&e.team==='red');
  const step=hw.step.bind(hw);
  hw.step=dt=>{step(dt);if(!hw.winner)hw._kill(core,hw.player);};
  h.pausedSnapshots.add('peer-2');
  host.bridge.advance(.12);await h.settle();
  assert.equal(hw.winner,'blue');assert.equal(gw.winner,null);
  const before=host.state().sent;
  h.pausedSnapshots.delete('peer-2');
  await h.tick(1800);await h.tick(1800);
  assert.equal(host.state().sent,before+1);
  assert.equal(h.bus.traffic.filter(x=>x.k==='check-result').length,1);
  return {pass:gw.winner==='blue'&&guest.state().connection==='ready'&&
    guest.state().guestTick===host.state().hostTick&&gw.events.filter(e=>e.type==='gameOver').length===1};
});
await run('legitimate PK core elimination reaches both seats once for each winner',async h=>{
  const rows=[];
  for(const winTeam of ['blue','red']){
    const host=await h.client(winTeam==='blue'?1:3),guest=await h.client(winTeam==='blue'?2:4);
    await host.create('host',winTeam+'wins','pk');await guest.create('guest',winTeam+'wins');
    const H=host.pick('tank'),G=guest.pick('marksman');const [hw,gw]=await Promise.all([H,G]);
    const actor=hw.entities.find(e=>e.type==='hero'&&e.team===winTeam&&e.isHuman);
    const core=hw.entities.find(e=>e.type==='core'&&e.team!==winTeam);
    const step=hw.step.bind(hw);
    hw.step=dt=>{step(dt);if(!hw.winner)hw._kill(core,actor);};
    if(winTeam==='red')h.pausedSnapshots.add('peer-4');
    host.bridge.advance(.13);await h.settle();
    if(winTeam==='red'){
      assert.equal(gw.winner,null,'ordinary snapshots are blocked; only the terminal leave can carry the outcome');
      host.leave();await h.settle();
    }
    guest.bridge.advance(.025);
    rows.push({winner:winTeam,hostWinner:hw.winner,guestWinner:gw.winner,hostWon:hw.winner===hw.player.team,
      guestWon:gw.winner===gw.player.team,hostEnd:hw.endTime,guestEnd:gw.endTime,
      events:gw.events.filter(e=>e.type==='gameOver').map(e=>e.winner),guestTeam:gw.player.team});
    host.leave();await h.settle();
  }
  return {pass:rows.every(r=>r.hostWinner===r.winner&&r.guestWinner===r.winner&&r.hostWon!==r.guestWon
    &&r.hostEnd===r.guestEnd&&r.guestTeam==='red'&&r.events.length===1&&r.events[0]===r.winner),rows};
});
await run('the original live seats resume after a brief transport interruption; a new tab cannot take the seat',async h=>{
  const {host,guest}=await h.pair('pk');
  const [hw,gw]=await Promise.all([host.pick('tank'),guest.pick('marksman')]);
  const original=[host.state().hostId,host.state().guestId];
  const frames=[host.frames[0],guest.frames[0]];
  h.setLink('peer-1','peer-2',false);await h.settle();
  const paused=[h.snap(host),h.snap(guest)];
  const beforeTick=host.state().hostTick;
  host.bridge.advance(.12);await h.settle();
  const frozen=host.state().hostTick===beforeTick;
  const outsider=await h.client(3);await outsider.create('guest','join1234');
  assert.notEqual(outsider.state().stage,'draft');
  h.setLink('peer-1','peer-2',true);await h.settle();
  host.bridge.advance(.15);await h.settle();
  const after=[h.snap(host),h.snap(guest)];
  const move=guest.bridge.command({type:'move',x:30,y:-30});
  await h.settle(); host.bridge.advance(.12);await h.settle();
  return {pass:frozen&&paused.every(x=>x.disconnected&&x.notice.includes('原玩家'))&&after.every(x=>!x.disconnected&&x.stage==='live'&&!x.notice)&&
    host.frames[0]===frames[0]&&guest.frames[0]===frames[1]&&hw.getEntity(original[1])&&gw.player.team==='red'&&
    move.ok&&host.state().lastApplied.guest?.actorId===original[1]&&host.state().lastApplied.guest?.ok===true,
    paused,after,frozen,guestMove:move,othersStage:outsider.state().stage};
});
await run('expired transport interruption does not turn into a win or reattach the old match',async h=>{
  const {host,guest}=await h.pair();
  const [hw,gw]=await Promise.all([host.pick('tank'),guest.pick('marksman')]);
  h.setLink('peer-1','peer-2',false);await h.settle();
  assert.match(h.snap(guest).notice,/正在等待原玩家恢复.*30 秒/);
  await h.tick(29000);
  assert.match(h.snap(guest).notice,/正在等待原玩家恢复.*1 秒/);
  assert.equal(guest.state().connection,'reconnecting');
  await h.tick(1000);
  const timed=[h.snap(host),h.snap(guest)];
  assert.ok(timed.every(x=>x.stage==='interrupted'&&x.notice.includes('不计胜负')));
  await h.tick(5000); // the underlying transport only returns after 35 seconds
  h.setLink('peer-1','peer-2',true);await h.settle();
  assert.ok(!hw.winner&&!gw.winner,'connectivity cannot award a victory');
  return {pass:timed.every(x=>x.stage==='interrupted'&&x.disconnected)&&h.snap(guest).disconnected&&h.snap(host).disconnected,timed};
});
await run('the original seat survives 20s, lost RESUMEs and lost ACKs until 29s, without extending the deadline',async h=>{
  const {host,guest}=await h.pair('pk');
  const [hw,gw]=await Promise.all([host.pick('tank'),guest.pick('marksman')]);
  const id=host.state().guestId,frames=[host.frames[0],guest.frames[0]],messages=[];
  guest.bridge.observeConnection(s=>messages.push({...s}));
  h.setLink('peer-1','peer-2',false,true);await h.settle();
  assert.match(messages.at(-1).text,/正在等待原玩家恢复.*30 秒/);
  await h.tick(20000);
  assert.equal(guest.state().connection,'reconnecting');
  assert.match(messages.at(-1).text,/正在等待原玩家恢复.*10 秒/);
  h.silentDrops.set('peer-2:resume',5);
  h.silentDrops.set('peer-1:resume-ack',4);
  h.setLink('peer-1','peer-2',true,true);await h.settle();
  for(let n=1;n<=9;n++) {
    assert.equal(guest.state().connection,'reconnecting','lost write must not count as a confirmed return');
    await h.tick(1000);
  }
  host.bridge.advance(.15);await h.settle();
  assert.equal(guest.state().connection,'ready');
  assert.equal(host.state().guestId,id);
  assert.equal(gw.player.id,id);
  assert.equal(host.frames[0],frames[0]);assert.equal(guest.frames[0],frames[1]);
  const controls=h.bus.traffic.filter(x=>x.k==='resume'||x.k==='resume-ack');
  assert.deepEqual(controls.filter(x=>x.k==='resume').map(x=>x.dropped),[true,true,true,true,true,false,false,false,false,false]);
  assert.deepEqual(controls.filter(x=>x.k==='resume-ack').map(x=>x.dropped),[true,true,true,true,false]);
  assert.equal(guest.state().events.filter(x=>x.type==='reconnected').length,1);
  const cmd=guest.bridge.command({type:'move',x:30,y:-30});assert.ok(cmd.ok);
  await h.settle();host.bridge.advance(.15);await h.settle();
  assert.equal(h.bus.traffic.filter(x=>x.from==='peer-2'&&x.k==='game-input').length,1);
  assert.equal(host.state().lastApplied.guest?.actorId,id);
  await h.tick(5000);host.bridge.advance(.15);await h.settle();
  assert.equal(h.bus.traffic.filter(x=>x.k==='resume'||x.k==='resume-ack').length,controls.length);
  assert.ok(!hw.winner&&!gw.winner);
  return {pass:true,seat:id,countdowns:messages.filter(x=>x.state==='reconnecting').map(x=>x.text),controls};
});
for (const asymmetric of [true,false]) await run('a late ACK on an old channel cannot revive a second cut ('+(asymmetric?'one-sided':'two-sided')+')',async h=>{
  const {host,guest}=await h.pair('pk');
  await Promise.all([host.pick('tank'),guest.pick('marksman')]);
  h.setLink('peer-1','peer-2',false,asymmetric);await h.settle();
  await h.tick(20000);
  let completeWrite;
  h.delayedAckWrites.set('peer-1',new Promise(resolve=>{completeWrite=resolve;}));
  h.setLink('peer-1','peer-2',true,true);await h.settle();
  assert.ok(!h.delayedAckWrites.has('peer-1'),'first channel has a pending ACK write');
  h.setLink('peer-1','peer-2',false);await h.settle();
  const frozen=host.state().hostTick;
  completeWrite();await h.settle();host.bridge.advance(.15);await h.settle();
  assert.ok(host.state().disconnected&&guest.state().disconnected,'old ACK must never release the frozen seat');
  assert.equal(host.state().hostTick,frozen);
  await h.tick(10000);
  assert.equal(guest.state().stage,'interrupted','second cut does not renew a held seat');
  if (!asymmetric) assert.equal(host.state().stage,'interrupted');
  return {pass:true,host:h.snap(host),guest:h.snap(guest)};
});
for (const changedIdentity of [false,true]) await run('failed ICE retries discovery without changing the seat ('+
  (changedIdentity?'identity mismatch':'same identity')+')',async h=>{
  const {host,guest}=await h.pair('pk');
  const [hw,gw]=await Promise.all([host.pick('tank'),guest.pick('marksman')]);
  const frame=guest.frames[0],seat=host.state().guestId;
  h.setLink('peer-1','peer-2',false);await h.settle();
  await h.tick(20000);
  h.failSdp('peer-2','never-the-reserved-peer');await h.settle();
  assert.equal(h.bus.calls.filter(n=>n===guest.name).length,1,'wrong peer cannot provoke redial');
  // Release just the physical link, not the artificial onPeerJoin notification;
  // a new SDK join is required to produce the next discovery and connection.
  h.restorePhysicalLink('peer-1','peer-2');
  if(changedIdentity)h.rotateReplacement.add(guest.name);
  h.failSdp('peer-2','peer-1');h.failSdp('peer-2','peer-1');await h.settle();
  assert.equal(h.bus.calls.filter(n=>n===guest.name).length,2,'duplicates cannot reopen more than once');
  host.bridge.advance(.15);await h.settle();
  if(changedIdentity){
    assert.ok(host.state().disconnected&&guest.state().disconnected);
    assert.equal(h.bus.traffic.filter(x=>x.from==='peer-3'&&x.k==='resume').length,0);
    assert.equal(guest.state().events.filter(x=>x.type==='transport-redial').length,0);
    await h.tick(10000);
    assert.equal(guest.state().stage,'interrupted','the original deadline was not renewed');
    assert.ok(!hw.winner&&!gw.winner);
  }else{
    assert.equal(guest.state().connection,'ready');
    assert.equal(guest.state().events.filter(x=>x.type==='transport-redial').length,1);
    assert.equal(gw.player.id,seat);assert.equal(host.state().guestId,seat);assert.equal(guest.frames[0],frame);
  }
  return {pass:true,reconnects:guest.state().events.filter(x=>x.type==='reconnected').length,guest:h.snap(guest)};
});
await run('simultaneous SDK redials keep the same original seats and recover settlement once',async h=>{
  const {host,guest}=await h.pair('pk');
  const [hw,gw]=await Promise.all([host.pick('tank'),guest.pick('marksman')]);
  const frames=[host.frames[0],guest.frames[0]],seat=host.state().guestId;
  h.setLink('peer-1','peer-2',false);await h.settle();
  await h.tick(20000);
  h.restorePhysicalLink('peer-1','peer-2');
  h.failSdp('peer-1','peer-2');h.failSdp('peer-2','peer-1');await h.settle();
  assert.equal(h.bus.calls.filter(n=>n===guest.name).length,2);
  assert.equal(h.bus.calls.filter(n=>n===host.name).length,2);
  host.bridge.advance(.15);await h.settle();
  for(const [i,c] of [host,guest].entries()){
    assert.equal(c.frames[0],frames[i]);assert.equal(c.state().connection,'ready');
    assert.equal(c.state().events.filter(x=>x.type==='reconnected').length,1);
  }
  assert.equal(gw.player.id,seat);
  const step=hw.step.bind(hw);
  hw.step=dt=>{step(dt);if(!hw.winner)hw._kill(hw.entities.find(x=>x.type==='core'&&x.team==='blue'),hw.getEntity(seat));};
  host.bridge.advance(.15);await h.settle();
  assert.equal(hw.winner,'red');assert.equal(gw.winner,'red');
  assert.deepEqual(gw.events.filter(x=>x.type==='gameOver').map(x=>x.winner),['red']);
  return {pass:true,seat,winner:gw.winner,guest:h.snap(guest)};
});
for(const explicitExit of [false,true])await run('pending SDK teardown cannot resurrect a closed recovery ('+
  (explicitExit?'explicit exit':'expired')+')',async h=>{
  const {host,guest}=await h.pair('pk');
  await Promise.all([host.pick('tank'),guest.pick('marksman')]);
  h.setLink('peer-1','peer-2',false);await h.settle();
  await h.tick(20000);
  let complete;
  h.leaveGates.set(guest.name,new Promise(resolve=>{complete=resolve;}));
  h.failSdp('peer-2','peer-1');await h.settle();
  if(explicitExit){guest.leave();await h.settle();assert.equal(guest.state().stage,'lobby');}
  else {await h.tick(10000);assert.equal(guest.state().stage,'interrupted');}
  h.restorePhysicalLink('peer-1','peer-2');
  complete();await h.settle();
  const final=h.snap(guest);
  assert.equal(final.stage,explicitExit?'lobby':'interrupted');
  assert.equal(h.bus.calls.filter(n=>n===guest.name).length,1,'stale leave completion must not recreate a room');
  return {pass:true,final};
});
await run('same-room rediscovery still ignores replay from the wrong peer or match',async h=>{
  const {host,guest}=await h.pair('pk');
  await Promise.all([host.pick('tank'),guest.pick('marksman')]);
  h.setLink('peer-1','peer-2',false);await h.settle();
  await h.tick(20000);
  for (const key of ['peer-1:resume','peer-2:resume'])h.silentDrops.set(key,1);
  h.restorePhysicalLink('peer-1','peer-2');
  h.failSdp('peer-2','peer-1');await h.settle();
  const replay=h.resumePackets.get('peer-1');
  assert.ok(replay?.nonce&&replay?.match&&guest.state().disconnected&&host.state().disconnected);
  h.injectControl('peer-2','another-peer',replay);
  h.injectControl('peer-2','peer-1',{...replay,match:replay.match.slice(1)});
  await h.settle();
  assert.ok(guest.state().disconnected&&host.state().disconnected,'only the reserved room, match and peer can resume');
  assert.equal(h.bus.traffic.filter(x=>x.k==='resume-ack').length,0);
  await h.tick(1000);host.bridge.advance(.15);await h.settle();
  assert.equal(guest.state().connection,'ready');
  return {pass:true,guest:h.snap(guest)};
});
await run('a missed START control packet still starts the guest from the authoritative boot snapshot',async h=>{
  const {host,guest}=await h.pair('pk');
  h.failedStart.add(host.name);
  let gw;
  guest.pick('marksman',{autoBuy:true}).then(w=>gw=w);
  await h.settle();
  const hw=await host.pick('tank');
  await h.settle();
  return {pass:!!gw&&guest.state().stage==='live'&&hw.player.team==='blue'&&gw.player.team==='red'&&gw.player.autoBuy===true,
    host:h.snap(host),guest:h.snap(guest)};
});
await run('reopen waits for the previous room teardown to complete',async h=>{
  const {host,guest}=await h.pair();
  let finish;
  h.leaveGates.set(host.name,new Promise(resolve=>{finish=resolve;}));
  host.leave();await h.settle();
  const tryDuring=h.snap(host), previousCalls=h.bus.calls.filter(x=>x===host.name).length;
  host.select('host','join1234');host.submit();await h.settle();
  const duringCalls=h.bus.calls.filter(x=>x===host.name).length;
  finish();await h.settle();
  await host.create('host','join1234');
  const endCalls=h.bus.calls.filter(x=>x===host.name).length;
  return {pass:tryDuring.stage==='closing'&&duringCalls===previousCalls&&endCalls===previousCalls+1&&host.state().stage==='connecting',
    tryDuring,previousCalls,duringCalls,endCalls,guest:h.snap(guest)};
});
await run('one-sided reconnect retries a transient ACK failure and receives the final snapshot',async h=>{
  const {host,guest}=await h.pair('pk');
  const [hw,gw]=await Promise.all([host.pick('tank'),guest.pick('marksman')]);
  h.setLink('peer-1','peer-2',false,true);await h.settle();
  assert.ok(!host.state().disconnected&&guest.state().disconnected);
  // Terminal output is computed once by the real World; only delivery is
  // temporarily held, as when the host completes just as the guest drops.
  h.pausedSnapshots.add('peer-2');
  h.setLink('peer-1','peer-2',true,true);
  h.failedResumeAck.add(host.name);
  await h.settle();
  const worldStep=hw.step.bind(hw);
  hw.step=dt=>{
    worldStep(dt);
    if(!hw.winner)hw._kill(hw.entities.find(e=>e.type==='core'&&e.team==='blue'),hw.getEntity(host.state().guestId));
  };
  host.bridge.advance(.15);await h.settle();
  assert.equal(hw.winner,'red');
  assert.ok(!gw.winner&&guest.state().disconnected);
  h.pausedSnapshots.delete('peer-2');
  await h.tick(1000);
  const outcomes=gw.events.filter(e=>e.type==='gameOver').map(e=>e.winner);
  return {pass:!guest.state().disconnected&&gw.winner==='red'&&outcomes.length===1&&outcomes[0]==='red',
    host:h.snap(host),guest:h.snap(guest),outcomes};
});
for(const result of results)console.log(JSON.stringify(result));
console.log(JSON.stringify({tests:results.length,pass:results.filter(x=>x.pass).length}));
assert.deepEqual(results.filter(x=>!x.pass).map(x=>x.name),[]);
