// Optional test fixture. Actual native DTLS/SCTP remains untouched: the
// loopback TCP front of coturn forwards each full STUN or ChannelData frame,
// delaying/dropping only opaque ChannelData after the test enables shaping.
// This emulates application tunnel record loss, not a production IP path.
import net from 'node:net';
import { performance } from 'node:perf_hooks';
import { once } from 'node:events';
const UPPER=2*1024*1024;
export async function startTurnImpairment({upstreamPort,seed=42}={}){
  if(!Number.isInteger(upstreamPort)||upstreamPort<1024||upstreamPort>65535) throw Error('need localhost TURN upstream port');
  let shape={oneWayMs:0,jitterMs:0,drop:0}, raw=[], errors=[], opened=0;
  let blackhole=false;
  const pairs=new Set();
  let rng=seed>>>0;
  const next=()=>{rng=(Math.imul(rng,1664525)+1013904223)>>>0;return rng/2**32;};
  const emit=row=>{if(raw.length>=50000)raw.shift();raw.push(row);};
  const server=net.createServer(client=>{
    const relay=net.connect(upstreamPort,'127.0.0.1'), id=++opened;
    client.setNoDelay();relay.setNoDelay();
    pairs.add(client);pairs.add(relay);
    client.on('error',e=>{errors.push(String(e));relay.destroy();});
    relay.on('error',e=>{errors.push(String(e));client.destroy();});
    client.on('close',()=>{pairs.delete(client);relay.end();});
    relay.on('close',()=>{pairs.delete(relay);client.end();});
    pipe(client,relay,'up',id);
    pipe(relay,client,'down',id);
  });
  function pipe(src,dst,direction,id){
    let b=Buffer.alloc(0), tail=-Infinity, scheduled=0;
    const timers=new Set();
    src.on('close',()=>{for(const t of timers)clearTimeout(t);timers.clear();});
    src.on('data',part=>{
      if(b.length+part.length>UPPER){errors.push('oversized fixture buffer');src.destroy();dst.destroy();return;}
      b=b.length?Buffer.concat([b,part]):part;
      while(b.length>=4){
        const head=b.readUInt16BE(0), n=b.readUInt16BE(2), channel=(head&0xc000)===0x4000;
        // TURN over TCP: ChannelData length excludes padding, STUN message
        // length excludes its fixed 20-byte header (already 4-byte aligned).
        if(!channel&&((head&0xc000)!==0||n%4)){errors.push('unexpected TURN stream framing');src.destroy();dst.destroy();return;}
        if(!channel&&b.length<20)return;
        if(!channel&&b.readUInt32BE(4)!==0x2112a442){errors.push('invalid STUN magic cookie');src.destroy();dst.destroy();return;}
        const frameBytes=channel?4+((n+3)&~3):20+n;
        if(b.length<frameBytes)return;
        const frame=b.subarray(0,frameBytes);
        b=b.subarray(frameBytes);
        const at=performance.now(), row={id,direction,at,kind:channel?'channel':'stun',bytes:frameBytes,payloadBytes:n};
        emit(row);
        // The timed hard-outage experiment gates every relayed peer datagram,
        // even during new allocation/ICE. STUN Send/Data indications can
        // carry peer payload before ChannelBind; never let these bypass the cut.
        if(blackhole&&(channel||head===0x0016||head===0x0017)) {
          row.blackhole=true;row.dropped=true;continue;
        }
        const enabled=channel&&(shape.oneWayMs||shape.jitterMs||shape.drop);
        if(!enabled&&scheduled===0){try{dst.write(frame);row.forwardAt=performance.now();}catch(e){row.error=String(e);}continue;}
        const chance=(enabled?next():1), delay=enabled?Math.max(0,shape.oneWayMs+shape.jitterMs*(next()*2-1)):0;
        row.targetMs=delay;
        if(enabled&&chance<shape.drop){row.dropped=true;continue;}
        const due=Math.max(at+delay,tail+.02);
        tail=due;row.scheduledMs=due-at;
        scheduled+=frame.length;
        if(scheduled>UPPER){errors.push('oversized impairment queue');src.destroy();dst.destroy();return;}
        const timer=setTimeout(()=>{
          timers.delete(timer);scheduled-=frame.length;
          if(dst.destroyed||!dst.writable){row.closed=true;return;}
          if(blackhole&&(channel||head===0x0016||head===0x0017)){row.blackhole=true;row.dropped=true;return;}
          try{dst.write(frame);row.forwardAt=performance.now();}catch(e){row.error=String(e);}
        },Math.max(0,due-performance.now()));
        timers.add(timer);
      }
    });
  }
  server.listen(0,'127.0.0.1');await once(server,'listening');
  return {
    port:server.address().port,
    setShape(p){
      const next={...shape,...p};
      if(![next.oneWayMs,next.jitterMs,next.drop].every(Number.isFinite)
         ||next.oneWayMs<0||next.oneWayMs>1000||next.jitterMs<0||next.jitterMs>1000||next.drop<0||next.drop>1)
          throw Error('invalid local impairment');
      shape=next;
    },
    setBlackhole(on){blackhole=!!on;},
    clear(){raw=[];},
    view(){return {shape:{...shape},opened,errors:[...errors],raw:[...raw]};},
    close(){for(const s of pairs)s.destroy();return new Promise(r=>server.close(r));}
  };
}
