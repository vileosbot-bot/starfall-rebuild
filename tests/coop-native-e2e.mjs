// Opt-in cloud/desktop Chromium end-to-end run, not a default CI test.
// Run from project: node tests/coop-native-e2e.mjs [output-dir] [public|local|auto|functional]
// CHROMIUM_PATH and PLAYWRIGHT_MODULE are optional. Local signaling helper:
// COOP_E2E_RELAY=<absolute path> overrides the accompanying module.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {randomBytes} from 'node:crypto';
import {createReadStream,statSync} from 'node:fs';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';

const output=path.resolve(process.argv[2]||'coop-e2e-output');
const selection=process.argv[3]||'auto';
const profiles={
 'same-city':{oneWayMs:15,jitterMs:5,drop:0},
 provincial:{oneWayMs:22.5,jitterMs:7.5,drop:0},
 mobile:{oneWayMs:37.5,jitterMs:12.5,drop:0},
 weak:{oneWayMs:75,jitterMs:15,drop:.035},
 unshaped:{oneWayMs:0,jitterMs:0,drop:0},
 'relay-extra':{oneWayMs:55,jitterMs:5,drop:0},
};
// Optional larger identical A/B window. The stock 20-snapshot minimum cannot
// be lowered; expose window length alongside evidence. A long window measures
// live play after the scripted convergence, not a permanently fixed AI crowd.
const fightSnapshots=Number(process.env.COOP_E2E_FIGHT_SNAPSHOTS??20);
assert.ok(Number.isInteger(fightSnapshots)&&fightSnapshots>=20&&fightSnapshots<=600,'fight snapshot count 20..600 required');
const holdMs=Number(process.env.COOP_E2E_HARD_HOLD_MS||0);
assert.ok(Number.isInteger(holdMs)&&holdMs>=0&&holdMs<=60000);
const expectInterruption=process.env.COOP_E2E_EXPECT_INTERRUPTION==='1';
const chosen=process.env.COOP_E2E_COOP_ONLY?[]:(process.env.COOP_E2E_PROFILES||'same-city,provincial,mobile,weak').split(',');
for(const p of chosen)assert.ok(profiles[p],'unknown profile '+p);
const helper=await import(process.env.COOP_E2E_RELAY?pathToFileURL(path.resolve(process.env.COOP_E2E_RELAY)).href:
 new URL('./coop-local-signaling.mjs',import.meta.url).href);
const variant=process.env.COOP_E2E_VARIANT||'candidate';
const turnPort=process.env.COOP_E2E_TURN_PORT?Number(process.env.COOP_E2E_TURN_PORT):null;
if(turnPort!==null)assert.ok(Number.isInteger(turnPort)&&turnPort>1024&&turnPort<65536,'local TURN port invalid');
const iceServers=turnPort?[{urls:'turn:127.0.0.1:'+turnPort+'?transport=tcp',username:process.env.COOP_E2E_TURN_USER||'starfall-fixture',credential:process.env.COOP_E2E_TURN_PASS||'dot-local-test-only'}]:[];


assert.ok(['public','local','auto','functional'].includes(selection));
const require=createRequire(process.env.PLAYWRIGHT_MODULE
  ?path.join(process.env.PLAYWRIGHT_MODULE,'noop.cjs'):import.meta.url);
const {chromium}=require('playwright');
const dist=path.resolve(process.env.COOP_E2E_DIST||fileURLToPath(new URL('../dist',import.meta.url)));
await mkdir(output,{recursive:true});
const emit=(kind,fields={})=>console.log(JSON.stringify({kind,...fields}));
const now=()=>Number(process.hrtime.bigint()/1000000n);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const types={'.html':'text/html;charset=utf-8','.js':'text/javascript;charset=utf-8','.css':'text/css;charset=utf-8','.svg':'image/svg+xml','.png':'image/png'};
// Transport-isolated functional control only. This path never counts as
// WebRTC and never supplies mock snapshots: the product host is the producer.
const functionalSdk=`
const enc=x=>x instanceof Uint8Array?{bin:[...x]}:x;
const dec=x=>x?.bin?Uint8Array.from(x.bin):x;
export function joinRoom(config,roomId){
 const key=encodeURIComponent(config.appId+':'+roomId),id=crypto.randomUUID();
 const url='/functional/'+key+'/'+id,pipe=new EventSource(url),joins=[],leaves=[];
 const handlers=new Map();
 pipe.onmessage=({data})=>{
  const m=JSON.parse(data);
  if(m.event==='join')joins.forEach(f=>f({peerId:m.from}));
  if(m.event==='leave')leaves.forEach(f=>f({peerId:m.from}));
  if(m.event==='data')handlers.get(m.name)?.(dec(m.data),{peerId:m.from,metadata:m.metadata});
 };
 return {makeAction(name){return {
  send(data,{target,metadata}={}){return fetch(url,{method:'POST',body:JSON.stringify({name,data:enc(data),target,metadata})});},
  onMessage(f){handlers.set(name,f);}
 };},onPeerJoin(f){joins.push(f);},onPeerLeave(f){leaves.push(f);},onError(){},getPeers(){return{};},async leave(){pipe.close();}};
}
`;
const functionalRooms=new Map();
const functionalTraffic=[];
let functionalProfile=null, randomState=2352921;
const next=()=>{randomState=(Math.imul(randomState,1664525)+1013904223)>>>0;return randomState/2**32;};
const frameWrite=(r,m)=>!r.destroyed&&r.write('data:'+JSON.stringify(m)+'\n\n');
const http=createServer(async (req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1');
 const [,part,roomKey,id]=url.pathname.split('/');
 if(part==='functional'){
  if(!functionalRooms.has(roomKey))functionalRooms.set(roomKey,new Map());
  const room=functionalRooms.get(roomKey);
  if(req.method==='GET'){
   res.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-store'});
   res.write(': ready\n\n');
   for(const [p,r] of room){frameWrite(r,{event:'join',from:id});frameWrite(res,{event:'join',from:p});}
   room.set(id,res);
   res.on('close',()=>{room.delete(id);for(const r of room.values())frameWrite(r,{event:'leave',from:id});});
   return;
  }
  const parts=[];for await(const part of req)parts.push(part);
  const m=JSON.parse(Buffer.concat(parts));
  const shape=profiles[functionalProfile]||{oneWayMs:0,jitterMs:0,drop:0};
  const delay=Math.max(0,shape.oneWayMs+shape.jitterMs*(2*next()-1)), drop=m.name==='game-snap'&&next()<shape.drop;
  functionalTraffic.push({name:m.name,t:now(),delay,drop,bytes:m.data?.bin?.length??null});
  setTimeout(()=>{
   if(!drop)for(const [p,r] of room)if(p!==id&&(!m.target||p===m.target))frameWrite(r,{event:'data',from:id,...m});
   res.writeHead(204);res.end();
  },delay);
  return;
 }
 const file=path.resolve(dist,'.'+(url.pathname==='/'?'/index.html':url.pathname));
 try {
  if(!file.startsWith(dist+path.sep)||!statSync(file).isFile())throw Error('not found');
  res.writeHead(200,{'content-type':types[path.extname(file)]||'application/octet-stream','cache-control':'no-store'});
  createReadStream(file).pipe(res);
 } catch {res.writeHead(404);res.end();}
});
await new Promise(r=>http.listen(0,'127.0.0.1',r));
const site='http://127.0.0.1:'+http.address().port+'/';
const launch=()=>chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:[
 '--no-sandbox','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader',
 '--allow-loopback-in-peer-connection','--disable-features=WebRtcHideLocalIpsWithMdns','--force-webrtc-ip-handling-policy=default'
]});
const open=async(browser,{signalUrl,orientation,renderer,role,errors,functional=false})=>{
 const screen=orientation==='portrait'?{width:390,height:844}:{width:844,height:390};
 const context=await browser.newContext({
  viewport:screen,screen,isMobile:!!process.env.COOP_E2E_MOBILE_EMULATE,hasTouch:!!process.env.COOP_E2E_MOBILE_EMULATE,deviceScaleFactor:1
 });
 // Only the host's renderer choice is a test setting. No packet/SDK mocks
 // are substituted: the exact version imported by coop-game-net loads.
 await context.route(/\/index\.html\?coop=1$/,r=>r.fulfill({status:302,headers:{
  location:r.request().url()+'&renderer='+renderer},body:''}));
 if(functional){
   await context.route(/esm\.sh\/trystero@0\.27\.0\/.*trystero\.bundle\.mjs/,r=>r.fulfill({
     contentType:'text/javascript; charset=utf-8',headers:{'Access-Control-Allow-Origin':'*'},body:functionalSdk}));
 }else await helper.usePinnedTrystero(context);
 await context.addInitScript(helper.installRtcProbe,{seed:role==='host'?1411:3741});
 await context.addInitScript(({signalUrl,orientation,iceServers})=>{
  if(signalUrl)window.__COOP_NETWORK_TEST={signalUrl,iceServers,iceTransportPolicy:iceServers.length?'relay':'all'};
  localStorage.setItem('sf-rebuild-orientation',JSON.stringify(orientation));
  localStorage.setItem('sf-rebuild-settings-coop',JSON.stringify({muted:false,music:false,quality:'low',showFps:true}));
 },{signalUrl,orientation,iceServers:role==='guest'&&proxy?iceServers.map(s=>({...s,urls:'turn:127.0.0.1:'+proxy.port+'?transport=tcp'})):iceServers});
 const page=await context.newPage();
 page.setDefaultTimeout(65000);
 page.on('pageerror',e=>errors.push({role,source:'app',message:e.message}));
 page.on('requestfailed',r=>{
   // Avoid publishing relay room address, credentials, or peer IDs.
   if(/esm\.sh|trystero|\/fixture/.test(r.url()))
     errors.push({role,source:'request',host:new URL(r.url()).hostname,error:r.failure()?.errorText});
 });
 await page.goto(site+'coop-game.html',{waitUntil:'domcontentloaded'});
 return page;
};
const topInfo=async page=>page.evaluate(async()=>{
 const v=window.coopGame?.view?.()??{events:[]}, full=document.fullscreenElement, r=full?.getBoundingClientRect();
 const probe=await window.__rtcEvidence.view();
 const rtc=probe.connections.map(p=>({...p,data:p.channels}));
 const signaling=probe.sockets.map(s=>({host:new URL(s.endpoint).hostname,state:s.state,code:s.code,errored:s.errored}));
 const {role,mode,viewTeam,stage,connection,received,sent,hostTick,guestTick,renderedTick,playback,publishing,disconnected}=v;
 const panel=document.querySelector('#game')?.contentDocument?.querySelector('#coop-connection');
 const recoveryUI=panel&&!panel.hidden?{text:panel.querySelector('#coop-connection-status')?.textContent,
   exit:!!panel.querySelector('#coop-connection-exit')?.getClientRects().length}:null;
 return {t:performance.now(),recoveryUI,hostId:v.hostId,guestId:v.guestId,role,mode,viewTeam,stage,connection,received,sent,hostTick,guestTick,renderedTick,
  playback,publishing,disconnected,routeKind:v.route?.kind??null, events:v.events.map(e=>({type:e.type,code:e.code,tick:e.tick})),
  fullscreen:full?{tag:full.tagName,id:full.id,size:[r.width,r.height],view:[innerWidth,innerHeight]}:null,rtc,signaling};
});
const readFrame=page=>page.locator('#game').evaluate(frame=>{
 const s=frame.contentWindow.__starfall,w=s.world,p=w.player;
 return {hostPacing:s.hostPacing,dpr:s.renderer.dpr,time:w.time,player:{id:p.id,hero:p.heroId,team:p.team,x:p.x,y:p.y,hp:p.hp},winner:w.winner,score:w.score,
  nearby:w.entities.filter(e=>e.alive&&Math.hypot(e.x-p.x,e.y-p.y)<12).reduce((a,e)=>(a[e.type+'-'+e.team]=(a[e.type+'-'+e.team]||0)+1,a),{}),
  tail:w.events.slice(-32).map(e=>({id:e.id,type:e.type,key:e.key,auto:e.auto,team:e.team})),
  source:frame.contentDocument.querySelector('#battle')?.dataset.renderer};
});
const installDrawProbe=page=>page.locator('#game').evaluate(frame=>{
 const f=frame.contentWindow,s=f.__starfall,r=s.renderer,a=s.audio;
 const logs=f.__coopE2eLog={draws:[],sounds:[],input:[],accepted:[]};
 // Observe the thin client's authoritative time setter after validated decode.
 // World.step(1/30) runs only on the host; never touch that world's descriptor.
 // These timestamps describe application commit, NOT the wire receive callback.
 const parentClock=()=>frame.ownerDocument.defaultView.performance.now();
 logs.clock={frameTimeOrigin:f.performance.timeOrigin,parentTimeOrigin:frame.ownerDocument.defaultView.performance.timeOrigin};
 if(frame.ownerDocument.defaultView.__starfallCoopBridge?.role==='guest'){
   const w=s.world, desc=Object.getOwnPropertyDescriptor(w,'time');
   if(!desc?.configurable||!desc.writable||!Number.isFinite(desc.value))throw Error('unexpected thin-world time contract');
   let authoritative=desc.value;
   Object.defineProperty(w,'time',{configurable:true,enumerable:desc.enumerable,
     get(){return authoritative;},set(value){
       authoritative=value;
       logs.accepted.push({at:parentClock(),frameAt:f.performance.now(),worldTime:value,
         tickFromFixedStep:Math.round(value*30)});
     }});
 }
 f.addEventListener('keydown',e=>{
  if(e.repeat||!['KeyW','Space'].includes(e.code))return;
  const p=s.world.player;logs.input.push({t:f.performance.now(),code:e.code,x:p.x,y:p.y});
 },{capture:true});

 let prev=new Map();
 const origDraw=r.draw,origPlay=a.play,origBattle=a.tickBattleSounds;
 let soundWorld;
 a.tickBattleSounds=function(world,...args){
   soundWorld=world;
   try{return origBattle.call(this,world,...args);}finally{soundWorld=null;}
 };
 a.play=function(key,team,pos,...args){
   const value=origPlay.call(this,key,team,pos,...args);
   if(key==='purchase'||key==='monster_spawn'||/^atk_/.test(key)){
    let event=null;
    if(key==='purchase'&&soundWorld)event=soundWorld.events?.find(e=>e.id===this.lastObjectiveEvent&&e.type==='purchase'&&e.auto);
    logs.sounds.push({t:f.performance.now(),type:key,team,accepted:value===true,
     id:event?.id??pos?.id??null,time:soundWorld?.time??null});
   }
   return value;
 };
 r.draw=function(world,...args){
   const before=f.performance.now();
   const result=origDraw.call(this,world,...args);
   const after=f.performance.now(),p=world.player;
   const next=new Map(), remote=[];
   for(const e of world.entities)if(e.type==='hero'&&e.id!==p.id&&e.alive&&e.visible!==false&&e.visibleTo?.[p.team]!==false&&!(e.invisibleTimer>0)){
    const last=prev.get(e.id);
    next.set(e.id,{x:e.x,y:e.y,teleported:e._teleportedAt});
    if(last&&last.teleported===e._teleportedAt)
      remote.push({id:e.id,distance:Math.hypot(last.x-e.x,last.y-e.y),correction:e._coopSmoothRepair??null});
   }
   prev=next;
   const st=this.state?.get(p.id);
   logs.draws.push({t:before,call:after-before,worldTime:world.time,presentationTime:world.presentationTime,
    player:[p.x,p.y],seq:p._coopBasicAttack?.seq??0,phase:st?.atk??null,atkCount:st?.atkCount??null,remote});
   return result;
 };
});
const getLogs=page=>page.locator('#game').evaluate(f=>f.contentWindow.__coopE2eLog);
const quantile=(xs,p)=>xs.length?[...xs].sort((a,b)=>a-b)[Math.ceil(xs.length*p)-1]:null;
const stopBrowser=async b=>b?.close().catch(()=>{});
const rounds=[];
let local, proxy, browserA, browserB;
async function diagnostics(page,role) {
 const row={role,top:await topInfo(page)};
 if(await page.locator('#game').count())row.frame=await readFrame(page).catch(()=>null);
 return row;
}
const images=(a,b,suffix)=>Promise.all([a.screenshot({path:path.join(output,suffix+'-host.png')}),
 b.screenshot({path:path.join(output,suffix+'-guest.png')})]);
async function joinFlow(transport,mode='pk') {
 const errors=[];
 const host=await open(browserA,{signalUrl:transport.signalUrl,orientation:'landscape',renderer:'2d',role:'host',errors,functional:transport.kind==='functional-sse'});
 const guest=await open(browserB,{signalUrl:transport.signalUrl,orientation:process.env.COOP_E2E_BOTH_LANDSCAPE?'landscape':'portrait',renderer:mode==='pk'?'webgl2':'2d',role:'guest',errors,functional:transport.kind==='functional-sse'});
 const key=String(100000+randomBytes(4).readUInt32BE()%900000);
 const act=(p,s)=>p.locator(s).click();
 try{
  await act(host,'#host');await host.locator('#mode-'+mode).check();
  await host.locator('#key').fill(key);await act(host,'#room-submit');
  await host.waitForFunction(()=>coopGame.view().stage==='connecting');

  await act(guest,'#join');await guest.locator('#key').fill(key);await act(guest,'#room-submit');
  const hf=host.frameLocator('#game'),gf=guest.frameLocator('#game');
  await Promise.all([hf.locator('#selection').waitFor({timeout:transport.kind==='functional-sse'?45000:24000}),
   gf.locator('#selection').waitFor({timeout:transport.kind==='functional-sse'?45000:24000})]);
  return {host,guest,hf,gf,errors,mode,transport};
 }catch(error){
  const left=await diagnostics(host,'host'),right=await diagnostics(guest,'guest');
  emit('join-failed',{transport:transport.kind,error:error.message,left,right,errors});
  await Promise.all([host.context().close(),guest.context().close()]);
  throw error;
 }
}
async function round(flow) {
 const {host,guest,hf,gf,errors,mode,transport}=flow,timeline=[],gates={}, marks=[];
 let archivedGuestDraw,archivedGuestRtc;
 const label=variant+'-'+transport.kind+'-'+(transport.profile||'natural')+'-'+mode;
 if(transport.kind==='functional-sse')functionalProfile=transport.profile;
 if(proxy){proxy.clear();proxy.setShape({oneWayMs:0,jitterMs:0,drop:0});}
 // Avoid shaping initial application handshake, even after ICE is ready.


 const mark=async scene=>{
  const states=await Promise.all([diagnostics(host,'host'),diagnostics(guest,'guest')]);
  timeline.push({scene,clock:now(),host:states[0],guest:states[1]});
  emit('phase',{transport:transport.kind,profile:transport.profile??null,mode,scene,host:states[0].top.hostTick,guest:states[1].top.guestTick});
  return states;
 };
 try{
  await mark('draft');
  await images(host,guest,label+'-draft');
  await hf.locator('[data-difficulty="easy"]').click();
  const hostChoice=mode==='pk'?'fighter':'marksman';
  await gf.locator('[data-hero="fighter"]').click();await gf.locator('#enter-match').click();
  await hf.locator('[data-hero="'+hostChoice+'"]').click();await hf.locator('#enter-match').click();
  await Promise.all([hf.locator('#battle').waitFor(),gf.locator('#battle').waitFor()]);
  await Promise.all([hf.locator('#match-loading').waitFor({state:'hidden',timeout:90000}),
   gf.locator('#match-loading').waitFor({state:'hidden',timeout:90000})]);
  await guest.waitForFunction(()=>coopGame.view().received>=6,null,{timeout:65000});
  await Promise.all([installDrawProbe(host),installDrawProbe(guest)]);
  const initial=await mark('battle');
  gates.rtc=initial.every(({top})=>top.rtc.some(pc=>pc.data.some(d=>d.state==='open'&&d.messagesSent>0&&d.messagesReceived>0)));
  if(transport.kind!=='functional-sse')assert.ok(gates.rtc,'both native WebRTC DataChannels opened and transferred messages');
  else assert.equal(gates.rtc,false,'functional control never claims DataChannel');
  gates.fullscreen=initial.every(({top})=>!!top.fullscreen&&top.fullscreen.size.every((n,i)=>n===top.fullscreen.view[i]));
  gates.relationship=initial[0].frame.player.team==='blue'&&initial[1].frame.player.team===(mode==='pk'?'red':'blue');
  assert.ok(gates.relationship);
  if(transport.profile&&transport.kind!=='functional-sse'){
   const shape=profiles[transport.profile];
   if(proxy){proxy.clear();proxy.setShape(shape);}
   else await Promise.all([host,guest].map(p=>p.evaluate(params=>window.__rtcEvidence.shape(params),shape)));
  }

  await images(host,guest,label+'-battle');
  let sampling=false;
 const sample=setInterval(async()=>{
   if(sampling)return;sampling=true;
   try {marks.push({clock:now(),left:await topInfo(host),right:await topInfo(guest)});}catch{}finally{sampling=false;}
  },400);
  try{
   await guest.bringToFront();await guest.locator('#game').evaluate(f=>f.contentWindow.focus());
   const pre=(await readFrame(guest)).player;
   const moveAt=now();await guest.keyboard.down('KeyW');
   try {
    await guest.waitForFunction(({x,y})=>{
     const w=document.querySelector('#game')?.contentWindow.__starfall.world,p=w?.player;
     return !!p&&Math.hypot(p.x-x,p.y-y)>.05;
    },pre,{timeout:20000});
    gates.inputFirstMovementWallMs=now()-moveAt;
   } finally{await guest.keyboard.up('KeyW');}
   await mark('guest-input');
   if(mode==='pk'){
    // Do not teleport under an earlier, still-in-flight real joystick command.
    // First movement was already measured above. Require the host-controlled
    // guest actor to stay stationary for >=4 fixed simulation steps; never
    // erase input, fabricate an acknowledgement or widen the arrival assertion.
    const stabilized=await host.waitForFunction(()=>{
     const f=document.querySelector('#game')?.contentWindow,w=f?.__starfall.world;
     const e=w?.entities.find(x=>x.type==='hero'&&x.isHuman&&x.team==='red');
     if(!e)return false;
     const z=f.__coopE2eLog,p=z.quietAfterKeyUp;
     if(!p||e.moving||Math.hypot(e.x-p.x,e.y-p.y)>.01){z.quietAfterKeyUp={x:e.x,y:e.y,at:w.time};return false;}
     return w.time-p.at>=4/30-1e-7?{start:p.at,end:w.time,x:e.x,y:e.y}:false;
    },null,{timeout:10000});
    gates.hostStationaryBeforeFixture=await stabilized.jsonValue();await stabilized.dispose();
    // Arrange a reproducible nearby fight on the real host World. Do not
    // trigger attacks, manufacture snapshots, or toggle the renderer here.
    const arranged=await host.locator('#game').evaluate(f=>{
     const w=f.contentWindow.__starfall.world;
     const guest=w.entities.find(e=>e.type==='hero'&&e.team==='red'&&e.isHuman), p=w.player;
     w._stop(guest);w._stop(p);
     w._teleport(guest,-1,0);w._teleport(p,1,0);
     Object.assign(guest,{attackTimer:0,_attackOrder:null,autoBuy:true,gold:1000});
     w._buildGrid(); w._updateVisibility();
     return {guest:guest.id,host:p.id,beforeHp:p.hp,time:w.time};
    });
    await guest.waitForFunction(()=>{const p=document.querySelector('#game').contentWindow.__starfall.world.player;return Math.hypot(p.x+1,p.y)<2;},null,{timeout:25000});
    const started=now();
    await guest.keyboard.down('Space');
    await sleep(1200);
    await guest.keyboard.up('Space');
    let swing;
    try {
     await guest.waitForFunction(()=>{
      const logs=document.querySelector('#game').contentWindow.__coopE2eLog.draws, actions=new Map();
      for(const {seq,phase} of logs)if(seq&&phase>=0){
       const p=actions.get(seq)||{wind:false,contact:false};p.wind||=phase>0&&phase<.55;p.contact||=phase>=.55;
       if(p.wind&&p.contact)return true;actions.set(seq,p);
      }
      return false;
     },null,{timeout:11000});
    }catch{}
    const logs=await getLogs(guest);
    const phases=new Map();
    for(const {seq,phase,atkCount} of logs.draws)if(seq&&phase>=0){
     const p=phases.get(seq)||{phases:[],counts:[]};p.phases.push(phase);
     if(!p.counts.includes(atkCount))p.counts.push(atkCount);phases.set(seq,p);
    }
    swing=[...phases].map(([seq,v])=>({seq,...v,windup:v.phases.some(k=>k>0&&k<.55),contact:v.phases.some(k=>k>=.55)}));
    const hostAfter=await readFrame(host);
    gates.swing={arranged,elapsedMs:now()-started,actualDamage:arranged.beforeHp-hostAfter.player.hp,
     renderer:(await readFrame(guest)).source,replays:swing,full:swing.some(a=>a.windup&&a.contact)};
    await mark('guest-fighter-swing');

    // Use official World._spawnMinion for deterministic opposing mid waves;
    // AI continues running and all packets still come from the host tick loop.
    gates.clusterSetup=await host.locator('#game').evaluate(f=>{
     const w=f.contentWindow.__starfall.world, guest=w.entities.find(e=>e.type==='hero'&&e.team==='red'&&e.isHuman),p=w.player;
     const ais=w.entities.filter(e=>e.type==='hero'&&e.alive&&e!==guest&&e!==p);
     for(const [i,e] of ais.entries()) { w._stop(e);w._teleport(e,(i%4-1.5)*1.4,i<4?-3-i%3:3+i%3); }
     for(let i=0;i<24;i++){const team=i<12?'blue':'red',variant=i%3?'melee':'ranged',lane='mid';
      w._spawnMinion({team,variant,lane,x:(i%6-2.5)*1.1,y:(team==='blue'?-1:1)*(2+Math.floor(i%12/6))});
     }
     w._buildGrid();w._updateVisibility();
     return {time:w.time,total:w.entities.length,ai:ais.length,minions:w.entities.filter(e=>e.type==='minion'&&e.alive).length};
    });
    await guest.waitForFunction(()=>{
     const w=document.querySelector('#game').contentWindow.__starfall.world;
     return ['blue','red'].every(t=>w.entities.filter(e=>e.type==='minion'&&e.team===t&&e.alive).length>=5);
    },null,{timeout:50000});
    const fightStart=(await topInfo(guest)).received;
    const fightDrawStart=await guest.locator('#game').evaluate(f=>f.contentWindow.performance.now());
    await guest.keyboard.down('Space');await sleep(950);await guest.keyboard.up('Space');
    await guest.waitForFunction(target=>coopGame.view().received>=target,fightStart+fightSnapshots,
      {timeout:Math.max(45000,450* fightSnapshots)});
    gates.fightSnapshotTarget=fightSnapshots;
    gates.cluster=await mark('opposing-minion-waves-and-ai');
    gates.fightDrawRange=[fightDrawStart,await guest.locator('#game').evaluate(f=>f.contentWindow.performance.now())];
    await images(host,guest,label+'-cluster');
    const attemptRecovery=transport.kind.startsWith('local-rtc')&&transport.profile==='same-city';
    if(attemptRecovery){
     const prior=await topInfo(guest),priorHost=await topInfo(host),seatBefore=(await readFrame(guest)).player;
     const start=now(), cut={holdMs,expected:expectInterruption?'interrupted':'original-seat-and-settle',
       start, events:[], fixture:'ordinary: close original guest PC; timed holds: close both original PCs and gate all peer datagrams on guest TURN leg, leaving signaling live'};gates.hardCut=cut;
     if(holdMs){assert.ok(proxy?.setBlackhole,'timed hard cut requires native TURN proxy');proxy.setBlackhole(true);}
     try{
       const close=p=>p.evaluate(()=>window.__rtcEvidence.closePeers());
       const counts=await Promise.all(holdMs?[close(guest),close(host)]:[close(guest)]);
       assert.ok(counts.every(n=>n>0),'closed actual original native peer(s)');cut.closedOriginalCounts=counts;
       if(holdMs){
         // Keep the game page, authentic Trystero identities, close events and
         // all product timers live. Time the blackout from the wire AND the
         // original-seat recovery state transition on each side.
         const appCut=async p=>{
           const h=await p.waitForFunction(()=>{const v=coopGame.view();return v.disconnected&&v.connection==='reconnecting';},null,{timeout:7500});
           await h.dispose();return now()-start;
         };
         try{
           const entered=await Promise.all([appCut(host),appCut(guest)]);
           cut.observedRecoveryStartMs={host:entered[0],guest:entered[1]};
           await sleep(Math.max(0,Math.max(...entered)+holdMs-(now()-start)));
         }catch(e){cut.productLossDetectionError=e.message;await sleep(Math.max(0,holdMs-(now()-start)));}
       }
     }finally{if(holdMs)proxy.setBlackhole(false);cut.restoreMs=now()-start;}
     cut.blackholedDatagrams=proxy?.view().raw.filter(x=>x.blackhole).length??0;
     const dl=now()+(expectInterruption?7000:34000);
     let sig=null,firstResumedRx=null;
     while(now()<dl){
       const [left,right]=await Promise.all([topInfo(host),topInfo(guest)]);
       const id=[left.stage,left.connection,right.stage,right.connection,right.received].join('/');
       if(id!==sig){cut.events.push({elapsedMs:now()-start,left:[left.stage,left.connection,left.hostTick,left.recoveryUI],
           right:[right.stage,right.connection,right.guestTick,right.received,right.recoveryUI]});sig=id;}
       if(expectInterruption&&left.stage==='interrupted'&&right.stage==='interrupted'&&
         left.connection==='lost'&&right.connection==='lost'&&left.recoveryUI?.exit&&right.recoveryUI?.exit){
         const pair=await Promise.all([readFrame(host),readFrame(guest)]);
         cut.expiredWithoutWinner=pair.every(q=>!q.winner);cut.returnButtonAvailable=true;
         gates.reconnect={state:'expired',noWinner:cut.expiredWithoutWinner,bothDisconnected:true};break;
       }
       if(!expectInterruption&&left.events.some(e=>e.type==='reconnected')&&right.events.some(e=>e.type==='reconnected')&&right.connection==='ready'){
         firstResumedRx??=right.received;
         if(right.received>=firstResumedRx+4&&right.guestTick>prior.guestTick&&left.stage==='live'&&right.stage==='live'){
          const seat=(await readFrame(guest)).player;
          cut.originalSeat=Number.isSafeInteger(left.hostId)&&Number.isSafeInteger(left.guestId)&&left.hostId!==left.guestId&&left.hostId===priorHost.hostId&&left.guestId===priorHost.guestId&&seat.id===seatBefore.id&&
            seat.hero===seatBefore.hero&&seat.team===seatBefore.team;
          cut.newChannel=right.rtc.some(p=>p.connection==='closed')&&right.rtc.some(p=>p.connection==='connected'&&p.data.some(d=>d.state==='open'&&d.messagesReceived>0));
          gates.reconnect={state:'recovered',sameSeat:cut.originalSeat,newNativeChannel:cut.newChannel,
           received:[prior.received,firstResumedRx,right.received],guestTick:[prior.guestTick,right.guestTick],wallMs:now()-start};
          break;
         }
       }
       if(!expectInterruption&&(left.stage==='interrupted'||right.stage==='interrupted'))break;
       await sleep(180);
     }
     if(!gates.reconnect)gates.reconnect={state:'failed',expected:cut.expected};
     await mark('native-link-interruption');
    }
    if((await topInfo(guest)).connection==='ready'){
     // Controlled near-end fixture. The actual host attack command runs
     // through the app and the next World.step; never assign winner or call
     // damage outside the stock step (an already published tick must not be mutated).
     const arrangedEnd=await host.locator('#game').evaluate(f=>{
      const app=f.contentWindow.__starfall,w=app.world;
      const tower=w.entities.find(e=>e.type==='tower'&&e.team==='red'&&e.tier===3);
      const core=w.entities.find(e=>e.type==='core'&&e.team==='red');
      if(!tower||!core)throw Error('missing end-state fixture structures');
      tower.alive=false;tower.hp=0;core.hp=1;core.invulnerableTimer=0;
      const p=w.player; {
       const n=Math.max(1,Math.hypot(core.x,core.y));
       const near=Math.max(core.radius,p.radius)+.55;
       w._stop(p);w._teleport(p,core.x-near*core.x/n,core.y-near*core.y/n);
      }
      Object.assign(p,{attackTimer:0,invulnerableTimer:3,stunTimer:0,airborneTimer:0,_attackOrder:null});
      w._buildGrid();w._updateVisibility();
      const submitted=app.inputCommand({type:'attack',targetId:core.id});
      return {tick:w.time,source:p.id,target:core.id,range:p.range,distance:Math.hypot(core.x-p.x,core.y-p.y),submitted};
     });
     gates.settlementSetup=arrangedEnd;
     assert.ok(arrangedEnd.submitted?.ok,'actual host attack passed game command admission');
     await Promise.all([hf.locator('.result-hero').waitFor({timeout:50000}),
      gf.locator('.result-hero').waitFor({timeout:50000})]);
     const result=await Promise.all([readFrame(host),readFrame(guest)]);
     assert.deepEqual(result.map(r=>r.winner),['blue','blue']);
     gates.settlement={winner:result[0].winner,time:result[0].time,host:await hf.locator('.result-hero h2').textContent(),guest:await gf.locator('.result-hero h2').textContent()};
     assert.equal(gates.settlement.host,'胜利');assert.equal(gates.settlement.guest,'失败');
     await mark('authoritative-settlement');await images(host,guest,label+'-settle');
    }else gates.settlement='blocked after native interruption; separate profiles cover unbroken authoritative settlement';
    if(attemptRecovery){
     archivedGuestDraw=await getLogs(guest);archivedGuestRtc=await guest.evaluate(()=>window.__rtcEvidence.view({traffic:true}));
     await guest.reload({waitUntil:'domcontentloaded'});
     await guest.waitForFunction(()=>!!window.coopGame);
     const qr=await topInfo(guest);
     gates.refresh={isLobby:qr.stage==='lobby',rejoined:false};
     assert.equal(qr.stage,'lobby','fresh page cannot take over running seat');
     await mark('refresh-new-instance-is-lobby');
    }
   }
  }finally{clearInterval(sample);}
  const end=await mark('end');
  const perfEnd=timeline.find(x=>x.scene==='opposing-minion-waves-and-ai')||
   timeline.findLast(x=>x.guest.top.playback&&x.guest.top.connection==='ready')||
   timeline.findLast(x=>x.guest.top.playback)||timeline.at(-1);
  const [hostDraw,guestDraw]=await Promise.all([getLogs(host),await guest.locator('#game').count()?getLogs(guest):archivedGuestDraw??Promise.resolve({draws:[],sounds:[]})]);
  const captureRtc=page=>page.evaluate(()=>window.__rtcEvidence.view({traffic:true}));
  const traffic=[await captureRtc(host),archivedGuestRtc??await captureRtc(guest)];
  const impairment=proxy?.view()??null;
  const soundRows=guestDraw.sounds.filter(r=>r.id!==null&&(r.type==='purchase'||r.type==='monster_spawn'));
  const dup={};
  for(const {type,id} of soundRows)dup[type+'#'+id]=(dup[type+'#'+id]||0)+1;
  gates.soundReplay={scopedUnique:Object.keys(dup).length,repeatCalls:Object.values(dup).reduce((n,v)=>n+Math.max(0,v-1),0),counts:dup};
  const movementInput=guestDraw.input?.find(e=>e.code==='KeyW');
  const movementFirst=movementInput&&guestDraw.draws.find(d=>d.t>=movementInput.t&&Math.hypot(d.player[0]-movementInput.x,d.player[1]-movementInput.y)>.05);
  const attackInput=guestDraw.input?.find(e=>e.code==='Space');
  const swingFirst=attackInput&&guestDraw.draws.find(d=>d.t>=attackInput.t&&d.seq&&d.phase>0);
  gates.inputToDrawMs=movementFirst?movementFirst.t-movementInput.t:null;
  gates.attackInputToDrawMs=swingFirst?swingFirst.t-attackInput.t:null;
  const measured=(rows)=>{
   const gaps=rows.slice(1).map((x,i)=>x.t-rows[i].t), remote=rows.flatMap(x=>x.remote.map(y=>y.distance));
   return {samples:rows.length,drawGapP95Ms:quantile(gaps,.95),drawGapMaxMs:quantile(gaps,1),
    maxContinuousRemoteHeroStepUnits:quantile(remote,1),drawCPUCallP95Ms:quantile(rows.map(x=>x.call),.95)};
  };
  const first=initial.map(x=>x.top),last=[perfEnd.host.top,perfEnd.guest.top];
  const dt=(last[1].t-first[1].t)/1000;
  const measureDraws=gates.fightDrawRange?guestDraw.draws.filter(d=>d.t<=gates.fightDrawRange[1]):guestDraw.draws;
  const measureHold=rows=>rows.reduce((a,row)=>{
   if(row.presentationTime!==a.cursor){a.cursor=row.presentationTime;a.start=row.t;}
   a.max=Math.max(a.max,row.t-a.start);return a;
  },{cursor:null,start:0,max:0}).max;
  // Same-receiver clock, as in coop-game-clock-pressure. Only interpolate
  // between authoritative commits available by the start of this draw.
  const ages=[];
  for(const draw of measureDraws){
   const commits=guestDraw.accepted;
   for(let i=commits.length-1;i>0;i--){
    const a=commits[i-1],b=commits[i];
    if(b.frameAt>draw.t||draw.presentationTime<a.worldTime||draw.presentationTime>=b.worldTime)continue;
    const fraction=(draw.presentationTime-a.worldTime)/(b.worldTime-a.worldTime);
    ages.push(draw.t-a.frameAt-fraction*(b.frameAt-a.frameAt));
    break;
   }
  }
  const held=measureHold(measureDraws);
  const n=last[1].playback?.playbackFrames-first[1].playback?.playbackFrames;
  const fightDraws=gates.fightDrawRange?guestDraw.draws.filter(d=>d.t>=gates.fightDrawRange[0]&&d.t<=gates.fightDrawRange[1]):[];
  const totals={mode,variant,transport:transport.kind,profile:transport.profile??null,profileConfig:profiles[transport.profile]??null,impairmentType:proxy?'loopback TURN/TCP ChannelData':transport.kind==='functional-sse'?'SSE functional control':transport.profile?'pre-SCTP DataChannel dispatch':'none',
   relayImpairment:impairment?Object.fromEntries(['up','down'].map(direction=>{
    const rows=impairment.raw.filter(x=>x.kind==='channel'&&x.direction===direction&&x.targetMs!=null);
    const delays=rows.filter(x=>x.forwardAt!=null).map(x=>x.forwardAt-x.at);
    return [direction,{packets:rows.length,dropped:rows.filter(x=>x.dropped).length,actualDelayP50Ms:quantile(delays,.5),actualDelayP95Ms:quantile(delays,.95)}];
   })):null,gates,host:measured(hostDraw.draws),guest:measured(guestDraw.draws),
   hostPacing:perfEnd.host.frame.hostPacing,stateAgeP95Ms:quantile(ages,.95),stateAgeSamples:ages.length,
   fightDraw:measured(fightDraws),activeSeconds:dt,sendHz:(last[0].sent-first[0].sent)/dt,arrivalHz:(last[1].received-first[1].received)/dt,
   underrunPct:n>0?100*(last[1].playback.underrunFrames-first[1].playback.underrunFrames)/n:null,
   longestPresentationHoldMs:held,longestFightPresentationHoldMs:measureHold(fightDraws),
   freezeGate:{drawHoldCeilingMs:100,noLongStall:held<=100,
    ordinaryStepCeilingUnits:.6,maxRemoteStep:(last[1].playback?.remoteStepWorldUnits?.matchMax??null),
    noCorrectionFlash:(last[1].playback?.remoteCorrectionWorldUnits?.matchMax??Infinity)<=.12}, correctionWorldUnits:last[1].playback?.remoteCorrectionWorldUnits??null,
   snapshotWireBytes:last[0].publishing?.wireBytes,arrivalIntervalMs:last[1].playback?.arrivalMs,
   actualIntentionalOmission:traffic.map(t=>({large:t.tx.filter(s=>s.bytes>=1024).length,dropped:t.tx.filter(s=>s.drop).length})),
   browserErrors:errors.filter(e=>e.source==='app')};
  assert.deepEqual(totals.browserErrors,[]);
  await writeFile(path.join(output,label+'.raw.json'),JSON.stringify({totals,timeline,marks,hostDraw,guestDraw,traffic,impairment,errors},null,2)+'\n');
  rounds.push(totals);
  emit('round',totals);
  return totals;
 } catch(e){
  const safeLogs=page=>page.locator('#game').count().then(n=>n?getLogs(page).catch(()=>null):null);
  const capture=page=>page.evaluate(()=>window.__rtcEvidence.view({traffic:true})).catch(()=>null);
  await writeFile(path.join(output,label+'.partial.json'),JSON.stringify({timeline,marks,gates,errors,error:e.stack,
    host:await diagnostics(host,'host').catch(()=>null),guest:await diagnostics(guest,'guest').catch(()=>null),
    hostDraw:await safeLogs(host),guestDraw:archivedGuestDraw??await safeLogs(guest),
    traffic:[await capture(host),archivedGuestRtc??await capture(guest)],impairment:proxy?.view()??null},null,2)+'\n');
  throw e;
 } finally {await Promise.all([host.context().close(),guest.context().close()]);}
}

try{
 browserA=await launch();browserB=await launch();
 emit('browser',{version:browserA.version(),softwareWebGL:true,mode:selection,localTurnTcp:!!turnPort});
 let success=false;const incomplete=[];
 if(selection==='public'||selection==='auto'){
  try {
   const candidate=await joinFlow({kind:'public-sdk'});
   await round(candidate);success=true;
  } catch(e) {emit('public-unverified',{error:e.message});if(selection==='public')throw e;}
 }
 if(selection==='auto'||selection==='local'){
  local=await helper.startLocalSignaling();
  if(turnPort&&process.env.COOP_E2E_TURN_SHAPE){
   const impairment=await import(process.env.COOP_E2E_TURN_SHAPE==='1'
    ?new URL('./coop-turn-impairment.mjs',import.meta.url).href
    :pathToFileURL(path.resolve(process.env.COOP_E2E_TURN_SHAPE)).href);
   proxy=await impairment.startTurnImpairment({upstreamPort:turnPort,seed:671965});
  }

  for(const profile of chosen){
   proxy?.setShape({oneWayMs:0,jitterMs:0,drop:0});
   try{
    const spec={kind:turnPort?'local-rtc-turn-tcp':'local-rtc',signalUrl:local.url,profile};
    let candidate;
    for(let attempt=1;attempt<=2;attempt++){
      try{candidate=await joinFlow(spec);break;}
      catch(e){emit('native-signaling-attempt-failed',{profile,attempt,error:e.message});if(attempt===2)throw e;}
    }
    const review=await round(candidate);success=true;
    if(!review.gates.swing?.full||(expectInterruption?!(review.gates.reconnect?.state==='expired'&&review.gates.reconnect.noWinner):
      (typeof review.gates.settlement!=='object'||(profile==='same-city'&&!(review.gates.reconnect?.sameSeat&&review.gates.reconnect?.newNativeChannel)))))
     incomplete.push({profile,reason:'incomplete-swing-or-settlement'});
   }catch(e){incomplete.push({profile,reason:e.message});emit('profile-failed',{profile,error:e.message});}
  }
  if(!process.env.COOP_E2E_SKIP_COOP){
   const spec={kind:turnPort?'local-rtc-turn-tcp':'local-rtc',signalUrl:local.url,profile:'same-city'};
   proxy?.setShape({oneWayMs:0,jitterMs:0,drop:0});
   let candidate;
   for(let attempt=1;attempt<=2;attempt++){
    try{candidate=await joinFlow(spec,'coop');break;}
    catch(e){emit('native-coop-signaling-attempt-failed',{attempt,error:e.message});if(attempt===2)incomplete.push({mode:'coop',reason:e.message});}
   }
   if(candidate)try{await round(candidate);success=true;}catch(e){incomplete.push({mode:'coop',reason:e.message});}
  }
  await writeFile(path.join(output,variant+'-local-signaling.raw.json'),JSON.stringify({counts:local.messages.reduce((a,m)=>(a[m.type]=(a[m.type]||0)+1,a),{}),messages:local.messages,errors:local.errors},null,2)+'\n');
 }
 if(selection==='functional'){
  for(const profile of chosen){
   try{
    const control=await joinFlow({kind:'functional-sse',profile});
    await round(control);success=true;
   }catch(e){emit('functional-failed',{profile,error:e.message});}
  }
  await writeFile(path.join(output,'functional-sse.raw.json'),JSON.stringify(functionalTraffic,null,2)+'\n');
 }
 assert.ok(success,'no end-to-end completed game');
 emit('complete',{rounds,incomplete,note:'Native runs require actual DataChannel counters. Functional-SSE runs substitute transport only and never count as native results. Cluster/terminal states arranged; not a natural full match or hardware benchmark.'});
 if(incomplete.length)process.exitCode=1;
}finally{
 await Promise.all([stopBrowser(browserA),stopBrowser(browserB)]);
 await proxy?.close();
 await local?.close();
 await new Promise(r=>http.close(r));
}
