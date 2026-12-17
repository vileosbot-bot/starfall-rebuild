import { COOP_VERSION, SnapshotBuffer, decodeSnapshot, makeInput } from './coop-protocol.js';

const appId = 'starfall-20261217-coop-mvp-v1', stepMs = 1000 / 30;
const SDK = {
  public: 'https://esm.sh/trystero@0.27.0/es2022/trystero.bundle.mjs',
  local: 'https://esm.sh/@trystero-p2p/ws-relay@0.27.0/es2022/ws-relay.bundle.mjs',
};
const $ = id => document.getElementById(id);
const canvas = $('map'), ctx = canvas.getContext('2d');
const lanes = [
  [[-52,42],[-52,-45],[-51,-49],[-49,-51],[-45,-52],[42,-52]],
  [[-43,43],[-36,36],[0,0],[36,-36],[43,-43]],
  [[-42,52],[45,52],[49,51],[51,49],[52,45],[52,-42]],
];
const river = [[-52,-52],[0,0],[52,52]];
const names = { tank:'樊哙', fighter:'程咬金', mage:'星璃', marksman:'风翎', assassin:'影刃' };
const keyOk = value => typeof value === 'string' && /^[0-9a-f]{32}$/.test(value);
const randomKey = () => [...crypto.getRandomValues(new Uint8Array(16))].map(x=>x.toString(16).padStart(2,'0')).join('');
const version = COOP_VERSION, byte = new TextEncoder();
const clone = x => x == null ? x : structuredClone(x);
const testNetwork = window.__COOP_NETWORK_TEST;
delete window.__COOP_NETWORK_TEST;
const localURL = testNetwork?.signalUrl;
if (localURL && !/^ws:\/\/(127\.0\.0\.1|localhost):[0-9]+\/?$/.test(localURL)) throw Error('测试信令只允许回环');

let role = '', stage = '', room, control, inputs, states, selfId, remotePeer, host;
let activePeer, lease, deadline, epoch = 0, matchId, seq = 0, serial = 0, ready = false, inFlight, lastPublished = -1;
let latest = null, drawn = null, lastRx = -Infinity, pair = null, pipe = new SnapshotBuffer();
let simTimer, pollTimer, clockAt = 0, cursor = {x:0,y:0}, resumeFallback;
const telemetry = {steps:0,rendered:0,inputSent:0,inputQueued:0,inputRejected:0,
  snapshotSent:0,snapshotReceived:0,snapshotSkipped:0,minBytes:0,maxBytes:0,sameTeamSeats:null};
let events = [];

function note(kind, detail = {}) {
  events.push({ kind, ms:Math.round(performance.now()), ...detail });
  if(events.length>120) events.shift();
  $('log').textContent = events.slice(-13).map(e=>JSON.stringify(e)).join('\n');
}
function status(text) { $('status').textContent = text; paintControls(); }
const inviteKey = () => new URLSearchParams(location.hash.slice(1)).get('invite');
function inviteURL(key) { const url = new URL(location.href); url.hash = new URLSearchParams({invite:key}); return url.href; }
function showInvite() {
  const key=inviteKey();
  $('invite').value = keyOk(key) ? inviteURL(key) : '';
  $('copy').disabled = !keyOk(key);
}
function controlsEnabled() {
  return !!latest && !latest.winner && (role==='host' && !!host || role==='guest' && ready && performance.now()-lastRx<1000);
}
function paintControls() {
  $('host').disabled = !!role;
  $('join').disabled = !!role || !keyOk(inviteKey());
  $('leave').disabled = !role;
  $('heal').disabled = $('stop').disabled = !controlsEnabled();
}
function getResume(key) {
  try {
    const name=appId+':'+key;
    let token=sessionStorage.getItem(name);
    if(!keyOk(token)) { token=randomKey();sessionStorage.setItem(name,token); }
    return token;
  } catch {
    if(resumeFallback?.key!==key) resumeFallback={key,token:randomKey()};
    return resumeFallback.token;
  }
}
const send = (action, payload, target) => action.send({v:version, ...payload}, {target});
function patched(packet) { return {match:matchId,epoch,sender:selfId,packet}; }
const correct = (msg, from) => msg && msg.v===version && msg.match===matchId &&
  msg.epoch===epoch && msg.sender===from;
function setLatest(value) {
  if(!value)return;
  latest=value;
  $('score').textContent = `蓝方 ${value.score.blue} : ${value.score.red} 红方 · ${(value.tick/30).toFixed(1)} 秒${value.winner?' · '+(value.winner==='blue'?'蓝方胜':'红方胜'):''}`;
}
async function updatePair() {
  const peer=role==='host'?activePeer:remotePeer;
  const pc=room?.getPeers()[peer]?.connection;
  if(!pc){pair=null;return;}
  const report=await pc.getStats();
  if(room?.getPeers()[peer]?.connection!==pc)return;
  const source=[...report.values()].find(s=>s.type==='transport'&&s.selectedCandidatePairId);
  const selected=source&&report.get(source.selectedCandidatePairId);
  const l=selected&&report.get(selected.localCandidateId), r=selected&&report.get(selected.remoteCandidateId);
  pair=l?.candidateType&&r?.candidateType?{
    route:l.candidateType==='relay'||r.candidateType==='relay'?'relay':'direct', state:selected.state,
    local:l.candidateType,remote:r.candidateType,protocol:l.protocol,relayProtocol:l.relayProtocol??null,
    policy:pc.getConfiguration().iceTransportPolicy, verifiedBy:'transport.selectedCandidatePairId'
  }:null;
}
function stats() {
  $('link').textContent=JSON.stringify({role:role||null,peer:selfId||null,
    hostTick:host?.tick??null, receivedTick:latest?.tick??null, drawTick:drawn?.tick??null, sourceTick:drawn?.sourceTick??drawn?.tick??null,
    lastInputAck:latest?.ack??null, epoch:epoch||null, route:pair,
    snapshots:role==='guest'?telemetry.snapshotReceived:telemetry.snapshotSent,
    simSteps:telemetry.steps, frozen:role==='guest'&&(!ready||performance.now()-lastRx>=1000)},null,2);
  paintControls();
}
async function publish() {
  if(!host||!ready||!activePeer)return;
  if(inFlight){telemetry.snapshotSkipped++;return;}
  const token = {};inFlight=token;
  const tick=host.tick;
  try {
    const frame=patched(host.snapshot('guest'));
    const size=byte.encode(JSON.stringify({v:version,...frame})).length;
    await send(states,frame,activePeer);
    if(inFlight!==token)return;
    lastPublished=tick;
    telemetry.snapshotSent++;
    telemetry.minBytes=telemetry.minBytes?Math.min(size,telemetry.minBytes):size;
    telemetry.maxBytes=Math.max(size,telemetry.maxBytes);
  } catch {
    if(inFlight===token)note('snapshot-send-failed',{tick:host.tick});
  } finally { if(inFlight===token)inFlight=null; }
}
function startClock() {
  if(simTimer)return;
  clockAt=performance.now();
  simTimer=setInterval(()=>{
    if(!host)return;
    const now=performance.now();
    if(host.world.winner) {
      // An older in-flight snapshot may have deferred the terminal frame.
      if(ready&&!inFlight&&lastPublished!==host.tick&&now-clockAt>=100){
        clockAt=now;void publish();
      }
      return;
    }
    let due=0;
    while(now-clockAt>=stepMs && due++<5 && !host.world.winner) {
      clockAt+=stepMs;
      host.step();telemetry.steps++;
      if(host.tick%3===0||host.world.winner){
        setLatest(decodeSnapshot(host.snapshot('host')));
        void publish();
      }
    }
    if(now-clockAt>stepMs*5)clockAt=now;
  },stepMs/2);
}
function pushCommand(command) {
  if(!controlsEnabled())return false;
  const input=makeInput(++seq,role==='host'?host.tick:latest.tick,command);
  if(role==='host'){
    const result=host.enqueue('host',input);
    note('local-input',{seq,type:command.type,tick:host.tick});return result;
  }
  const target=remotePeer;
  if(!target)return false;
  telemetry.inputSent++;
  note('guest-input',{seq,type:command.type,tick:latest.tick});
  void send(inputs,patched(input),target).catch(()=>note('input-send-failed',{seq:input.seq}));
  return true;
}
function connected() {
  return keyOk(matchId)&&Number.isSafeInteger(epoch)&&epoch>0;
}
function disconnectPeer(from) {
  if(role==='host'&&from===activePeer){
    host?.dropGuest(from);
    activePeer=null;ready=false;inFlight=null;pair=null;deadline=performance.now()+30000;
    note('guest-disconnected',{tick:host?.tick??null,epoch});
    status('客人断开。房主继续；原客人可在 30 秒内重连。');
  }else if(role==='guest'&&from===remotePeer){
    remotePeer=null;ready=false;pair=null;
    note('host-disconnected',{tick:latest?.tick??null});
    status('房主断开，最后快照已冻结。房主若重开，需要新邀请。');
  }
}
async function join(side, key) {
  if(role||!keyOk(key))return;
  role=side;stage='joining';
  const run=++serial;
  if(side==='host')matchId=randomKey();
  status(side==='host'?'创建房间……':'通过邀请加入……');
  const {joinRoom}=await import(localURL?SDK.local:SDK.public);
  if(run!==serial)return;
  const config={appId,password:key,identity:'none',maxUsers:2,trickleIce:true};
  if(localURL) config.relayConfig={urls:[localURL]};
  if(testNetwork?.iceServers) config.rtcConfig={iceServers:testNetwork.iceServers,
    iceTransportPolicy:testNetwork.iceTransportPolicy??'all'};
  const current=room=joinRoom(config,'coop-'+key);
  const ids=current.getSelf();
  control=room.makeAction('coop-ctrl');
  inputs=room.makeAction('coop-input');
  states=room.makeAction('coop-state');
  const currentJoin=()=>serial===run&&room===current;
  control.onMessage(async(msg,{peerId:from})=>{
    if(!currentJoin()||!msg||msg.v!==version)return;
    if(side==='host'&&msg.kind==='resume'){
      if(!keyOk(msg.resume)||!Object.hasOwn(room.getPeers(),from))return;
      if((activePeer&&activePeer!==from)||(lease&&lease!==msg.resume)||(lease&&!activePeer&&performance.now()>deadline)){
        void send(control,{kind:'denied'},from).catch(()=>{});
        return;
      }
      if(activePeer!==from){
        activePeer=from;lease=msg.resume;epoch++;ready=false;inFlight=null;lastPublished=-1;
      }
      const generation=epoch;
      try{
        if(!host){
          const {createHostSession}=await import('./coop-host.js');
          if(!currentJoin()||activePeer!==from||epoch!==generation)return;
          if(!host)host=createHostSession({seed:1122,hostHero:'fighter',guestHero:'marksman'});
          telemetry.sameTeamSeats=[host.world.getEntity(host.hostId).team,host.world.getEntity(host.guestId).team];
        }
        await send(control,{kind:'welcome',match:matchId,epoch:generation,tick:host.tick},from);
      }catch{
        if(currentJoin())status('房主无法建立模拟。');
      }
    }
    if(side==='host'&&msg.kind==='ready'&&from===activePeer&&correct(msg,from)&&!ready&&host){
      if(host.bindGuest(from)===false)return;
      ready=true;stage='live';
      note('guest-ready',{peer:from,epoch,tick:host.tick});
      setLatest(decodeSnapshot(host.snapshot('host')));
      startClock();void publish();
      status('同队已开局，房主运行 30 Hz 模拟。');
    }
    if(side==='guest'&&msg.kind==='denied'&&from===remotePeer){
      ready=false;
      status('房主拒绝加入：客席已保留或重连已超时。');
    }
    if(side==='guest'&&msg.kind==='welcome'&&from===remotePeer&&keyOk(msg.match)&&Number.isSafeInteger(msg.epoch)&&msg.epoch>0){
      if(matchId&&(msg.match!==matchId||msg.epoch<epoch))return;
      if(matchId!==msg.match||epoch!==msg.epoch){
        matchId=msg.match;epoch=msg.epoch;seq=0;
        pipe=new SnapshotBuffer();lastRx=-Infinity;latest=drawn=null;
      }
      if(!selfId)selfId=(await ids).peerId;
      if(!currentJoin()||remotePeer!==from)return;
      ready=true;
      void send(control,{kind:'ready',match:matchId,epoch,sender:selfId},from).catch(()=>{});
      if(stage!=='live'){stage='syncing';status('已绑定客席，等待房主快照……');}
    }
  });
  inputs.onMessage((msg,{peerId:from})=>{
    if(!currentJoin()||side!=='host'||!host||!ready||from!==activePeer||!correct(msg,from))return;
    const result=host.enqueue(from,msg.packet);
    if(result===true||result?.ok){telemetry.inputQueued++;note('remote-input',{seq:msg.packet.seq,tick:host.tick,type:msg.packet.type??msg.packet.command?.type});}
    else telemetry.inputRejected++;
  });
  states.onMessage((msg,{peerId:from})=>{
    if(!currentJoin()||side!=='guest'||!ready||from!==remotePeer||!correct(msg,from))return;
    const arrival=performance.now();
    if(!pipe.push(msg.packet,arrival))return;
    lastRx=arrival;
    const first=stage!=='live';stage='live';telemetry.snapshotReceived++;
    setLatest(pipe.latest);
    if(first) {note('snapshot-first',{tick:latest.tick,epoch});status('同队已连接，客机从快照绘制。');}
  });
  current.onPeerJoin(({peerId:from})=>{
    if(!currentJoin())return;
    if(side==='guest'){
      remotePeer=from;
      void send(control,{kind:'resume',resume:getResume(key)},from).catch(()=>status('与房主握手失败，可重连。'));
    }
  },{replay:true});
  current.onPeerLeave(({peerId})=>{if(currentJoin())disconnectPeer(peerId);});
  current.onError(error=>{
    if(!currentJoin())return;
    note('trystero-error',{code:error.code||'unknown'});
    if(!ready)status(error.code==='relay-failed'?'信令尚未连通，可重试。':'连接尚未就绪，可看本地记录。');
  });
  selfId=(await ids).peerId;
  if(!currentJoin())return;
  if(stage==='joining'){stage='waiting';status(side==='host'?'房间已开，复制链接等客人加入。':'搜索邀请发起者……');}
  pollTimer=setInterval(()=>{
    void updatePair().catch(()=>{});
    stats();
  },500);
}
async function closeRoom() {
  if(!role)return;
  ++serial;
  clearInterval(pollTimer);clearInterval(simTimer);
  const old=room;
  if(role==='host'){latest=drawn=null;}
  room=control=inputs=states=host=null;
  selfId=remotePeer=activePeer=lease=matchId=null;
  epoch=seq=0;role=stage='';ready=false;pair=null;inFlight=null;simTimer=null;lastPublished=-1;
  if(old)await old.leave().catch(()=>{});
  note('local-leave');
  status('已离开。房主离开即结束本局。');stats();
}
function openHost() {
  if(role)return;
  events=[];Object.assign(telemetry,{steps:0,rendered:0,inputSent:0,inputQueued:0,inputRejected:0,snapshotSent:0,
    snapshotReceived:0,snapshotSkipped:0,minBytes:0,maxBytes:0,sameTeamSeats:null});
  const key=randomKey();
  history.replaceState(null,'',inviteURL(key));showInvite();
  void join('host',key).catch(()=>{void closeRoom();});
}
function openGuest() {
  const key=inviteKey();if(role||!keyOk(key))return;
  setLatest(null);pipe=new SnapshotBuffer();lastRx=-Infinity;
  void join('guest',key).catch(()=>{void closeRoom();});
}

const color = {blue:'#68c4ff',red:'#ff8179',neutral:'#b5a97c'};
function point(x,y,bound) {
  return [(x+bound)*canvas.width/(2*bound),(y+bound)*canvas.height/(2*bound)];
}
function drawPath(path,bound,width,tint) {
  ctx.beginPath();ctx.lineWidth=width;ctx.strokeStyle=tint;ctx.lineCap='round';ctx.lineJoin='round';
  path.forEach(([x,y],i)=>ctx[i?'lineTo':'moveTo'](...point(x,y,bound)));
  ctx.stroke();
}
function drawUnit(e, frame, bound) {
  if(!e.alive && e.type!=='tower' && e.type!=='core')return;
  const [x,y]=point(e.x,e.y,bound), c=color[e.team]??color.neutral;
  const r=e.type==='hero'?8:e.type==='tower'?7:e.type==='core'?12:e.type==='monster'?5:3;
  ctx.globalAlpha=e.alive?1:.28;ctx.fillStyle=c;
  if(e.type==='tower'||e.type==='core'){
    ctx.fillRect(x-r,y-r,2*r,2*r);
    if(e.type==='core'){ctx.fillStyle='#132836';ctx.fillRect(x-6,y-6,12,12);}
  }else{
    ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();
  }
  if(e.type==='hero'&&e.alive){
    ctx.strokeStyle=e.id===frame.viewId?'#fff4b1':'#253943';ctx.lineWidth=e.id===frame.viewId?3:1;
    ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+Math.cos(e.facing)*12,y+Math.sin(e.facing)*12);ctx.stroke();
    ctx.font='12px system-ui';ctx.textAlign='center';ctx.fillStyle='#ecf4fb';
    ctx.fillText(names[e.variant]??e.variant,x,y-15);
  }
  if(e.alive&&e.type!=='minion'&&e.maxHp>0){
    ctx.fillStyle='#12171b';ctx.fillRect(x-r,y+r+3,r*2,3);
    ctx.fillStyle=c;ctx.fillRect(x-r,y+r+3,r*2*Math.min(1,e.hp/e.maxHp),3);
  }
  ctx.globalAlpha=1;
}
function render(now) {
  const frame=role==='guest'?pipe.sample(now)??latest:latest;
  const bound=frame?.bound??57.5;
  ctx.fillStyle='#162820';ctx.fillRect(0,0,canvas.width,canvas.height);
  drawPath(river,bound,44,'#235a60');
  for(const l of lanes)drawPath(l,bound,36,'#3f4941');
  for(const l of lanes)drawPath(l,bound,1,'#788074');
  if(frame){
    for(const type of ['core','tower','monster','minion','hero'])
      for(const entity of frame.entities)if(entity.type===type)drawUnit(entity,frame,bound);
    drawn=frame;telemetry.rendered++;
  }
  requestAnimationFrame(render);
}
function locationFrom(e) {
  const rect=canvas.getBoundingClientRect(), box=Math.min(rect.width,rect.height), bound=latest?.bound??57.5;
  const x=(e.clientX-rect.left-(rect.width-box)/2)/box, y=(e.clientY-rect.top-(rect.height-box)/2)/box;
  if(x<0||x>1||y<0||y>1)return null;
  return {x:(x*2-1)*bound,y:(y*2-1)*bound};
}
canvas.addEventListener('pointermove',e=>{cursor=locationFrom(e)??cursor;});
canvas.addEventListener('pointerdown',e=>{
  if(e.button!==0||!controlsEnabled())return;
  const pos=locationFrom(e);if(!pos)return;
  cursor=pos;canvas.focus();
  const ordered=drawn?.entities.filter(a=>a.team!=='blue'&&a.alive)
    .map(a=>[a,Math.hypot(pos.x-a.x,pos.y-a.y)]).sort((a,b)=>a[1]-b[1]);
  if(ordered?.[0]?.[1]<1.75)pushCommand({type:'attack',targetId:ordered[0][0].id});
  else pushCommand({type:'move',...pos});
});
window.addEventListener('keydown',e=>{
  if(e.repeat||e.ctrlKey||e.metaKey||e.altKey||e.target instanceof HTMLInputElement)return;
  let command;
  if(['1','2','3'].includes(e.key))command={type:'cast',slot:+e.key-1,...cursor};
  if(e.code==='KeyH')command={type:'heal'};
  if(e.code==='KeyS')command={type:'stop'};
  if(command&&controlsEnabled()){e.preventDefault();pushCommand(command);}
});
$('host').onclick=openHost;$('join').onclick=openGuest;$('leave').onclick=closeRoom;
$('heal').onclick=()=>pushCommand({type:'heal'});$('stop').onclick=()=>pushCommand({type:'stop'});
$('copy').onclick=async()=>{
  try{await navigator.clipboard.writeText($('invite').value);note('invite-copied');}
  catch{$('invite').select();}
};
window.addEventListener('pagehide',()=>{void closeRoom();});
window.coopMvp=Object.freeze({view:()=>clone({role,stage,selfId,remotePeer,activePeer,epoch,ready,pair,
  hostTick:host?.tick??null,lastApplied:host?.lastApplied??null,hostId:host?.hostId??null,guestId:host?.guestId??null,
  snapTick:latest?.tick??null,drawTick:drawn?.tick??null,sourceTick:drawn?.sourceTick??drawn?.tick??null,ack:latest?.ack??null,
  rxAgeMs:Number.isFinite(lastRx)?Math.round(performance.now()-lastRx):null,
  summary:telemetry,latest,drawn,events})});
showInvite();stats();requestAnimationFrame(render);
if(keyOk(inviteKey()))openGuest();
