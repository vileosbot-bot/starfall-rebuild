import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {mkdir,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {startTurnImpairment} from './coop-turn-impairment.mjs';
import {startLocalSignaling,usePinnedTrystero,installRtcProbe} from './coop-local-signaling.mjs';
const mode=process.argv[2]||'public';
if(mode!=='public'&&mode!=='local') throw Error('choose public or local');
const dist=path.resolve(process.argv[3]||fileURLToPath(new URL('../dist/',import.meta.url)));
const output=path.resolve(process.env.COOP_RTC_OUTPUT||'.');await mkdir(output,{recursive:true});
const relayPort=process.env.TURN_PORT?Number(process.env.TURN_PORT):null;
if(relayPort!==null&&(!Number.isInteger(relayPort)||relayPort<1024||relayPort>65535))throw Error('invalid loopback TURN port');
const jitterMobile=process.env.COOP_RTC_MOBILE_JITTER?Number(process.env.COOP_RTC_MOBILE_JITTER):12.5;
if(!Number.isFinite(jitterMobile)||jitterMobile<0||jitterMobile>1000)throw Error('invalid mobile jitter');

const {chromium}=createRequire(process.env.PLAYWRIGHT_MODULE?path.join(process.env.PLAYWRIGHT_MODULE,'deps.cjs'):import.meta.url)('playwright');
const route=mode==='local'?await startLocalSignaling():null;
const proxy=mode==='local'&&process.env.TURN_PROXY?await startTurnImpairment({upstreamPort:relayPort}):null;
const mime={'.html':'text/html','.js':'text/javascript','.svg':'image/svg+xml','.webp':'image/webp','.png':'image/png','.css':'text/css'};
const server=http.createServer(async (req,res)=>{
 const url=new URL(req.url,'http://fixture.invalid');
 const file=path.resolve(dist,'.'+url.pathname);
 if(!file.startsWith(dist+'/')||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);return res.end();}
 res.writeHead(200,{'content-type':mime[path.extname(file)]||'application/octet-stream','cache-control':'no-store'}); fs.createReadStream(file).pipe(res);
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const site='http://127.0.0.1:'+server.address().port+'/coop-game.html';
const launch=()=>chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader','--allow-loopback-in-peer-connection','--disable-features=WebRtcHideLocalIpsWithMdns','--force-webrtc-ip-handling-policy='+(process.env.RTC_IP_POLICY||'default')]});
const apps=[], browsers=[], issues=[];
const emit=(label,data)=>console.log(JSON.stringify({label,mode,data}));
try {
 for (const role of ['host','guest']){
   const b=await launch(); browsers.push(b);
   const c=await b.newContext({viewport:{width:844,height:390}});
   await usePinnedTrystero(c);
  await c.route(/\/index\.html\?coop=1$/,r=>r.fulfill({status:302,headers:{location:r.request().url()+'&renderer=2d'},body:''}));
   await c.addInitScript(installRtcProbe);
   if(route){
    const opts=relayPort?{iceServers:[{urls:'turn:127.0.0.1:'+(role==='guest'&&proxy?proxy.port:relayPort)+'?transport=tcp',username:process.env.COOP_RTC_TURN_USER||'starfall-fixture',credential:process.env.COOP_RTC_TURN_PASS||'dot-local-test-only'}],iceTransportPolicy:'relay'}:{iceServers:[]};
    await c.addInitScript(options=>window.__COOP_NETWORK_TEST=options,{signalUrl:route.url,...opts});
   }
   const p=await c.newPage();apps.push(p);
   p.on('pageerror',e=>issues.push([role,'pageerror',e.message]));
   p.on('console',m=>{if(m.type()==='error'||m.type()==='warning')issues.push([role,m.type(),m.text().slice(0,500)]);});
   p.on('requestfailed',r=>{try{const u=new URL(r.url()); issues.push([role,'requestfailed',u.origin+u.pathname,r.failure()?.errorText]);}catch{}});
   await p.goto(site,{timeout:15000,waitUntil:'domcontentloaded'});
 }
 const [host,guest]=apps;
 const code=String(111111+Math.floor(Math.random()*888888));
 await host.locator('#host').click();await host.locator('#mode-pk').check();
 await host.locator('#key').fill(code);await host.locator('#room-submit').click();
 await host.waitForFunction(()=>window.coopGame?.view()?.stage==='connecting',{},{timeout:6000});
 await guest.locator('#join').click();await guest.locator('#key').fill(code);await guest.locator('#room-submit').click();
 let failed=false;
 let firstReceived=0;
 try {
  await Promise.all(apps.map(p=>p.frameLocator('#game').locator('#selection').waitFor({timeout:18000})));
  emit('authentic room/draft joined',true);
  if(mode==='local'){
   const g=guest.frameLocator('#game'), h=host.frameLocator('#game');
   await Promise.all([g.locator('[data-hero="fighter"]').click(),h.locator('[data-hero="mage"]').click()]);
   await Promise.all([g.locator('#enter-match').click(),h.locator('#enter-match').click()]);
   await guest.waitForFunction(()=>coopGame.view().received>=8,{},{timeout:60000});
   firstReceived=await guest.evaluate(()=>coopGame.view().received);
   emit('native snapshots received',firstReceived);
   if(proxy){
    const profiles=[
     ['same-city',15,5,0],['provincial',22.5,7.5,0],['mobile',37.5,jitterMobile,0],['weak',75,15,.035]
    ];
    const get=p=>p.evaluate(()=>{const v=coopGame.view();return {at:performance.now(),mode:v.mode,stage:v.stage,connection:v.connection,sent:v.sent,received:v.received,tick:v.hostTick??v.guestTick,rendered:v.renderedTick,publishing:v.publishing,playback:v.playback,route:v.route};});
    for(const [name,oneWayMs,jitterMs,drop] of profiles){
     proxy.clear();proxy.setShape({oneWayMs,jitterMs,drop});
     await guest.waitForTimeout(300);
     const start=await Promise.all(apps.map(get)), progress=[];
     const until=Date.now()+12000;
     while(Date.now()<until){progress.push(await Promise.all(apps.map(get)));await new Promise(r=>setTimeout(r,125));}
     const end=await Promise.all(apps.map(get));
     const m=proxy.view(), frames=m.raw.filter(x=>x.kind==='channel'&&x.targetMs!==undefined), forwarded=frames.filter(x=>x.forwardAt);
     const delays=forwarded.map(x=>+(x.forwardAt-x.at).toFixed(3)).sort((a,b)=>a-b);
     const [s,e]=[start[1],end[1]], [h0,h1]=[start[0],end[0]];
     const secs=(e.at-s.at)/1000, pbDelta=(k)=>e.playback[k]-s.playback[k], deltaFrames=pbDelta('playbackFrames'), uf=pbDelta('underrunFrames');
     const stats={profile:name,secs,received:e.received-s.received,arriveHz:(e.received-s.received)/secs,sent:h1.sent-h0.sent,publishHz:(h1.sent-h0.sent)/((h1.at-h0.at)/1000),deltaFrames,uf,
       underrun:deltaFrames>0?uf/deltaFrames:null,count:frames.length,drops:frames.filter(x=>x.dropped).length,
       actualOneWayP50:delays[Math.floor(delays.length*.5)],actualOneWayP95:delays[Math.floor(delays.length*.95)],errors:m.errors,
       guestDraw:e.playback.drawGapMs,arrival:e.playback.arrivalMs,bytes:e.publishing.receiveWireBytes,
       guestRtc:await guest.evaluate(()=>__rtcEvidence.view())};
     await writeFile(path.join(output,'profile-'+name+'.json'),JSON.stringify({stats,start,end,progress,impairment:m},null,2));
     emit('native-turn-profile',stats);
    }
    proxy.setShape({oneWayMs:0,jitterMs:0,drop:0});
   }
   if(!proxy){await guest.evaluate(()=>__rtcEvidence.closePeers());await guest.waitForTimeout(11000);}
   emit('post-close states',await Promise.all(apps.map(p=>p.evaluate(()=>({stage:coopGame.view().stage, status:coopGame.view().connection, events:coopGame.view().events, received:coopGame.view().received, sent:coopGame.view().sent})))));
  }
 } catch(e) {failed=true;emit('room failure',String(e));}
 const views=[];
 for (const [i,p] of apps.entries()){
   const row=await p.evaluate(async()=>({room:coopGame.view().stage,peer:coopGame.view().route,received:coopGame.view().received,network:await __rtcEvidence.view()}));
   views.push(row);emit(i?'guest native':'host native',row);
 }
 const channelUsed=views.length===2&&views.every(v=>v.network.connections.some(c=>c.connection==='connected'&&c.channels.some(d=>d.state==='open'&&d.messagesSent>0&&d.messagesReceived>0)));
 const reconnectTested=mode==='local'&&!proxy;
 const recovered=reconnectTested?!!(views[1]?.room==='live'&&views[1].received>firstReceived&&views[1].network.connections.some(c=>c.connection==='closed')&&channelUsed):null;
 emit('transport-gate',{channelUsed,reconnectTested,recovered,initialFailure:failed});
 if(failed||!channelUsed||(reconnectTested&&!recovered))process.exitCode=1;
 emit('issues',issues);
 if(route)emit('local signaling',{errors:route.errors,messages:route.messages.map(m=>m.type)});
} finally {
 await Promise.allSettled(browsers.map(b=>b.close()));
 if(proxy)await proxy.close();
 if(route)await route.close();
 await new Promise(r=>server.close(r));
}
