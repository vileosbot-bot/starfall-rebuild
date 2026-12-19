// Optional local-only dependency setup:
// npm install --prefix "${STARFALL_RTC_DEPS}" --no-audit --no-fund @trystero-p2p/ws-relay@0.27.0 ws@8.22.2
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
export async function startLocalSignaling({ deps=process.env.STARFALL_RTC_DEPS, host='127.0.0.1' }={}) {
  if(host!=='127.0.0.1') throw Error('RTC fixture must bind loopback');
  const req=deps ? createRequire(path.join(path.resolve(deps),'deps-anchor.cjs')) : createRequire(import.meta.url);
  const { createWsRelayServer }=await import(pathToFileURL(req.resolve('@trystero-p2p/ws-relay/server')).href);
  const errors=[], messages=[];
  const relay=createWsRelayServer({host,port:0,onError:e=>errors.push(String(e))});
  relay.wss.on('connection',s=>s.on('message',bytes=>{
    try { const {type}=JSON.parse(String(bytes));messages.push({type,bytes:bytes.length}); }
    catch { messages.push({type:'parse-error',bytes:bytes.length}); }
  }));
  await relay.ready;
  return {url:`ws://${host}:${relay.address().port}`,close:()=>relay.close(),errors,messages};
}
// Optional cache for the exact two SDK module URLs already used in product.
// This route must do nothing except serve upstream bytes or continue normally.
export async function usePinnedTrystero(context, dir=process.env.STARFALL_RTC_BUNDLES) {
  if (!dir) return;
  for (const [url,name] of [
    ['https://esm.sh/trystero@0.27.0/es2022/trystero.bundle.mjs','public.bundle.mjs'],
    ['https://esm.sh/@trystero-p2p/ws-relay@0.27.0/es2022/ws-relay.bundle.mjs','relay.bundle.mjs']
  ]) {
    const body=await readFile(path.join(dir,name));
    await context.route(url, route=>route.fulfill({contentType:'text/javascript; charset=utf-8',headers:{'Access-Control-Allow-Origin':'*'},body}));
  }
}
// All success traffic still traverses a genuine browser RTCDataChannel.
// Shaping is a test-only pre-SCTP queue; deliberate application-message omission
// does not emulate IP loss, SCTP retransmission, congestion, or TURN.
export function installRtcProbe({seed=42}={}) {
  const NativePC=window.RTCPeerConnection;
  const NativeWS=window.WebSocket;
  const originalSend=RTCDataChannel.prototype.send;
  const peers=[], sockets=[], tx=[], rx=[];
  const channelIds=new WeakMap(), tail=new WeakMap();
  let counter=0, rng=seed>>>0;
  const next=()=>{rng=(Math.imul(rng,1664525)+1013904223)>>>0;return rng / 2**32;};
  const size=data=>typeof data==='string'?new TextEncoder().encode(data).byteLength:data?.size??data?.byteLength??0;
  const boundedPush=(array,value)=>{if(array.length>=20000)array.shift();array.push(value);};
  // Trystero 0.27.0 v3 inline binary 'game-snap' header (36 bytes).
  // Record only the public simulation tick, never room, credentials or payload.
  const decoder=new TextDecoder(), snap=[103,97,109,101,45,115,110,97,112,0];
  const snapshotTick=(data)=>{
    try{
      const u=data instanceof ArrayBuffer?new Uint8Array(data):ArrayBuffer.isView(data)?new Uint8Array(data.buffer,data.byteOffset,data.byteLength):null;
      if(!u||u.length<36||u[0]!==3||u[1]!==32||!snap.every((v,i)=>u[i+2]===v))return {};
      const n=(u[34]<<8)|u[35];if(!n||n>2048||n>u.length-36)return {};
      const t=JSON.parse(decoder.decode(u.subarray(36,36+n))).tick;
      return Number.isSafeInteger(t)&&t>=0?{tick:t}:{};
    }catch{return {};}
  };
  function trackChannel(dc) {
    if(channelIds.has(dc)) return dc;
    const id=++counter;
    channelIds.set(dc,id);
    dc.addEventListener('message', e=>boundedPush(rx,{at:performance.now(),id,bytes:size(e.data),...snapshotTick(e.data)}));
    return dc;
  }
  window.RTCPeerConnection=class extends NativePC {
    constructor(...a){super(...a);peers.push(this);this.addEventListener('datachannel',e=>trackChannel(e.channel));}
    createDataChannel(...a){return trackChannel(super.createDataChannel(...a));}
  };
  window.WebSocket=class extends NativeWS {
    constructor(...a){
      super(...a);
      let endpoint;
      try{const u=new URL(a[0],location.href);endpoint=u.origin+u.pathname;}catch{endpoint=String(a[0]);}
      const row={endpoint,state:'connecting'};
      sockets.push(row);
      this.addEventListener('open',()=>row.state='open');
      this.addEventListener('error',()=>row.errored=true);
      this.addEventListener('close',e=>Object.assign(row,{state:'closed',code:e.code,clean:e.wasClean}));
    }
  };
  let shape={oneWayMs:0,jitterMs:0,drop:0};
  const pushTx=row=>boundedPush(tx,row);
  RTCDataChannel.prototype.send=function(data) {
    const id=channelIds.get(this);
    const bytes=size(data), at=performance.now();
    if(!id) return originalSend.call(this,data);
    if(!(shape.oneWayMs||shape.jitterMs||shape.drop)) { originalSend.call(this,data);pushTx({at,id,bytes,wireAt:performance.now(),targetMs:0,...snapshotTick(data)});return; }
    // Keep small control/ack/input frames reliable even on loss tiers. A lost
    // large user message dies here, not within SCTP. Delay all frames by tier.
    const chance=next(), delay=Math.max(0,shape.oneWayMs+shape.jitterMs*(next()*2-1));
    if(bytes>=1024&&chance<shape.drop){pushTx({at,id,bytes,drop:true,targetMs:delay});return;}
    const target=Math.max(at+delay,(tail.get(this)??-Infinity)+.02);
    tail.set(this,target);
    if(data instanceof ArrayBuffer) data=data.slice(0);
    else if(ArrayBuffer.isView(data)) data=new Uint8Array(data.buffer,data.byteOffset,data.byteLength).slice();
    const row={at,id,bytes,targetMs:delay,scheduledMs:target-at};
    pushTx(row);
    setTimeout(()=>{
      if(this.readyState!=='open') {row.closed=true;return;}
      try{originalSend.call(this,data);row.wireAt=performance.now();}catch(e){row.error=String(e);}
    },Math.max(0,target-performance.now()));
  };
  window.__rtcEvidence={
    shape(params){shape={...shape,...params};},
    closePeers(){let count=0;for(const pc of peers)if(pc.connectionState!=='closed'){pc.close();count++;}return count;},
    async view({traffic=false}={}){
      const connections=[];
      for(const pc of peers){
        let stats;
        try{stats=await pc.getStats();}catch{}
        const pair=stats&&[...stats.values()].find(s=>s.type==='transport'&&s.selectedCandidatePairId);
        const selected=pair&&stats.get(pair.selectedCandidatePairId);
        const candidate=which=>selected&&stats.get(selected[which])?.candidateType||null;
        connections.push({connection:pc.connectionState,ice:pc.iceConnectionState,gathering:pc.iceGatheringState,signaling:pc.signalingState,
          selected:{local:candidate('localCandidateId'),remote:candidate('remoteCandidateId'),rttMs:selected?.currentRoundTripTime==null?null:1000*selected.currentRoundTripTime},
          channels:stats?[...stats.values()].filter(s=>s.type==='data-channel').map(s=>({label:s.label,state:s.state,messagesSent:s.messagesSent,messagesReceived:s.messagesReceived,bytesSent:s.bytesSent,bytesReceived:s.bytesReceived})):[]});
      }
      return {connections,sockets:[...sockets],shape:{...shape},...(traffic?{tx:[...tx],rx:[...rx]}:{txCount:tx.length,rxCount:rx.length})};
    }
  };
}
