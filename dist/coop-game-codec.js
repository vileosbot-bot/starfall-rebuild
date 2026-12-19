// Formal passcode room snapshot codec. The room/action protocol remains v3.
export const SNAPSHOT_CODEC='g1';
export const SNAPSHOT_WIRE_LIMIT=12*1024; // strict inequality, including the transport header
export const SNAPSHOT_DECODE_LIMIT=256*1024;
const encoder=new TextEncoder(), decoder=new TextDecoder('utf-8',{fatal:true});
const headerBytes=36; // Trystero 0.27.0 direct inline action, identity:'none'
const tickOk=tick=>Number.isSafeInteger(tick)&&tick>=0;
const jsonBytes=x=>encoder.encode(JSON.stringify(x));
export const snapshotActionBytes=(bodyBytes,meta)=>bodyBytes+headerBytes+(meta===undefined?0:jsonBytes(meta).byteLength);
const object=x=>x && typeof x==='object' && !Array.isArray(x);
const staticFields='type team heroId variant name role lane tier color radius isPlayer isHuman'.split(' ');
// Stable strings are shipped once in the codec, not in each snapshot. A
// per-packet profile table shares the uncommon fields among identical units.
// This is deliberately not a delta chain: a dropped packet cannot invalidate
// the next one, including an attack history, first frame or terminal frame.
const staticStrings=('hero tower core minion monster blue red neutral mage tank fighter marksman assassin melee ranged siege super top mid bot jungle '+
  '王昭君 樊哙 程咬金 李广 荆轲 法师 坦克 战士 射手 刺客 近战兵 远程兵 攻城兵 超级兵 我方水晶 敌方水晶 '+
  '上路1塔 上路2塔 上路高地塔 中路1塔 中路2塔 中路高地塔 下路1塔 下路2塔 下路高地塔 '+
  '#a9d4ff #ffcf70 #ff7a2a #9df5d2 #a886ff frost_golem glimwing mossback ember_golem').split(' ');
const staticCode=new Map(staticStrings.map((s,i)=>[s,i]));
const stringField=k=>k!=='tier'&&k!=='radius'&&k!=='isPlayer'&&k!=='isHuman';
const zeroFields=('mp maxMp xp xpToNext gold goldEarned kills deaths assists cs flashCooldown healCooldown recallCooldown recallTimer respawnTimer ad ap armor mr speed attackSpeed range attackFlash attackTimer lastHitTime invulnerableTimer invisibleTimer stunTimer slowTimer airborneTimer shield crit critDamage lifesteal tenacity penetration magicPen cooldownReduction hpRegen mpRegen _teleportedAt _castAt _spinUntil _castingUntil _shieldSlowUntil _passiveUntil _passiveHits _passiveStacks _empoweredUntil _critUntil').split(' ');
const timeFields='attackFlash attackTimer invulnerableTimer invisibleTimer stunTimer slowTimer airborneTimer recallTimer respawnTimer flashCooldown healCooldown recallCooldown'.split(' ');
const staticSet=new Set(staticFields), timeSet=new Set(timeFields);
const zeroIndexes=new Map(zeroFields.map((key,i)=>[key,i]));
const profileValue=value=>value===undefined?null:(staticCode.get(value)??value);
const quantize=(x,n)=>Number.isFinite(x)?Math.round(x*n)/n:x;
const sameArray=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((x,i)=>x===b[i]);
const sameRecord=(a,b)=>a&&b&&Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>a[k]===b[k]||sameArray(a[k],b[k]));

export const hasSnapshotCodec=()=>typeof CompressionStream==='function'&&typeof DecompressionStream==='function';
export function makeSnapshotCodecState() {
  return {tick:-1,events:new Map(),profiles:new Map(),serial:0,
    reset(){this.tick=-1;this.events.clear();this.profiles.clear();this.serial++;}};
}
export const isSnapshotBinary=packet=>ArrayBuffer.isView(packet)||Object.prototype.toString.call(packet)==='[object ArrayBuffer]';
const binaryView=packet=>ArrayBuffer.isView(packet)?new Uint8Array(packet.buffer,packet.byteOffset,packet.byteLength):new Uint8Array(packet);

async function transcode(input, service, limit) {
  const reader=new Blob([input]).stream().pipeThrough(service).getReader();
  const chunks=[];let size=0;
  try {
    for (;;) {
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.byteLength;
      if(size>limit){
        void reader.cancel().catch(()=>{});
        return null;
      }
      chunks.push(value);
    }
  } finally {reader.releaseLock();}
  const bytes=new Uint8Array(size);let offset=0;
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
  return bytes;
}

function compact(value,oldProfiles) {
  const {entities,events,...rest}=value;
  const table=[],known=new Map(),profiles=new Map();
  const rows=entities.map(e=>{
    let entry=oldProfiles.get(e.id);
    // Profile strings need not be serialized once per actor on every tick.
    // Verify every value against this full frame (including hidden/team
    // changes); the cache is an encoder detail and never a wire dependency.
    if(!entry || staticFields.some((k,i)=>profileValue(e[k])!==entry.profile[i])){
      const profile=staticFields.map(k=>profileValue(e[k]));
      entry={profile,key:JSON.stringify(profile)};
    }
    profiles.set(e.id,entry);
    let slot=known.get(entry.key);
    if(slot===undefined){slot=table.length;known.set(entry.key,slot);table.push(entry.profile);}
    const dynamic=Object.create(null),masks=[0,0];
    for(const key of Object.keys(e)){
      if(staticSet.has(key))continue;
      const value=e[key],index=value===0?zeroIndexes.get(key):undefined;
      if(index!==undefined){masks[index>>>5]|=1<<(index&31);continue;}
      dynamic[key]=key==='facing'?quantize(value,10000):timeSet.has(key)?quantize(value,1000):value;
    }
    return masks[0]||masks[1]?[slot,dynamic,masks[0]>>>0,masks[1]>>>0]:[slot,dynamic];
  });
  const eventMap=new Map();
  for(const event of events)eventMap.set(event.id,event);
  return {packed:{...rest,p:table,e:rows,u:[...eventMap.values()]},eventMap,profiles};
}

function expand(packed,state,tick) {
  if(!object(packed)||packed.tick!==tick||!Array.isArray(packed.p)||!Array.isArray(packed.e)||!Array.isArray(packed.u)||
     packed.e.length>2048||packed.p.length>packed.e.length||packed.u.length>32)return null;
  const {p,e,u,...rest}=packed;
  const profiles=[],ids=new Set(),eventMap=new Map(),entities=[],events=[];
  for(const source of p) {
    if(!Array.isArray(source)||source.length!==staticFields.length)return null;
    const profile={};
    for(let j=0;j<staticFields.length;j++){
      if(source[j]===null)continue;
      const key=staticFields[j], value=source[j];
      if(stringField(key)){
        if(typeof value==='string')profile[key]=value;
        else if(tickOk(value)&&typeof staticStrings[value]==='string')profile[key]=staticStrings[value];
        else return null;
      }else if(key==='isPlayer'||key==='isHuman'){
        if(typeof value!=='boolean')return null;
        profile[key]=value;
      }else{
        if(!Number.isFinite(value))return null;
        profile[key]=value;
      }
    }
    profiles.push(profile);
  }
  for(const row of e) {
    if(!Array.isArray(row)||(row.length!==2&&row.length!==4)||!tickOk(row[0])||!profiles[row[0]]||
       !object(row[1])||!tickOk(row[1].id)||ids.has(row[1].id)||
       (row.length===4&&![row[2],row[3]].every(x=>Number.isInteger(x)&&x>=0&&x<=0xffffffff)))return null;
    ids.add(row[1].id);
    const entity={...row[1],...profiles[row[0]]};
    if(row.length===4)for(let j=0;j<zeroFields.length;j++)if(row[2+(j>>>5)]&(1<<(j&31)))entity[zeroFields[j]]=0;
    entities.push(entity);
  }
  for(const event of u){
    if(!object(event)||!tickOk(event.id)||eventMap.has(event.id))return null;
    // Reuse only a fully equal, currently redacted event. Fog retracting a
    // position must replace the entry instead of leaking cached coordinates.
    const old=state.events.get(event.id), current=sameRecord(old,event)?old:event;
    eventMap.set(event.id,current);events.push(current);
  }
  return {value:{...rest,entities,events},eventMap};
}

function restoreState(state,serial,tick,eventMap,profiles){
  if(state.serial!==serial||tick<=state.tick)return false;
  state.tick=tick;state.events=eventMap;
  if(profiles)state.profiles=profiles;
  return true;
}

export async function prepareSnapshotWire(packet, capability, state=makeSnapshotCodecState()) {
  const serial=state.serial, tick=packet.tick;
  const {v,match,mode,final}=packet;
  if(capability===true && hasSnapshotCodec()){
    const {packed,eventMap,profiles}=compact(packet.value,state.profiles);
    const raw=jsonBytes({value:packed,picks:packet.picks,difficulty:packet.difficulty,publishEvery:packet.publishEvery});
    const meta={v,match,mode,tick,codec:SNAPSHOT_CODEC,...(final?{final:true}:{})};
    const overhead=snapshotActionBytes(0,meta);
    if(raw.byteLength>SNAPSHOT_DECODE_LIMIT)return {packet:null,codec:'gzip',rawBytes:raw.byteLength,wireBytes:null,reason:'decode-limit'};
    const bytes=await transcode(raw,new CompressionStream('gzip'),SNAPSHOT_DECODE_LIMIT);
    const wireBytes=bytes?bytes.byteLength+overhead:null;
    if(wireBytes===null||wireBytes>=SNAPSHOT_WIRE_LIMIT)return {packet:null,codec:'gzip',rawBytes:raw.byteLength,wireBytes,reason:'wire-limit'};
    return {packet:bytes,meta,codec:'gzip',rawBytes:raw.byteLength,wireBytes,keyframe:true,
      commit:()=>restoreState(state,serial,tick,eventMap,profiles)};
  }
  // An old receiver can read the original shape, but cannot decode a
  // compact substitute. Do not silently send a partial world or start the
  // SDK bulk transfer when that complete JSON frame does not fit.
  const plain=final?{v,match,mode,kind:'leave',final:{tick,value:packet.value}}:packet;
  const rawBytes=jsonBytes(plain).byteLength,wireBytes=snapshotActionBytes(rawBytes);
  return wireBytes>=SNAPSHOT_WIRE_LIMIT?{packet:null,codec:'json',rawBytes,wireBytes,reason:'wire-limit'}:
    {packet:plain,meta:undefined,codec:'json',rawBytes,wireBytes,keyframe:true};
}

export function sendSnapshotWire(action,wire,target){
  return action.send(wire.packet,{target,...(wire.meta?{metadata:wire.meta}:{})});
}

export async function decodeSnapshotWire(packet,meta,state,stillCurrent=()=>true){
  if(!isSnapshotBinary(packet)||meta?.codec!==SNAPSHOT_CODEC||!tickOk(meta.tick)||meta.tick<=state.tick)return null;
  const serial=state.serial, bytes=binaryView(packet);
  const wireBytes=snapshotActionBytes(bytes.byteLength,meta);
  if(wireBytes>=SNAPSHOT_WIRE_LIMIT||!hasSnapshotCodec())return null;
  try {
    const raw=await transcode(bytes,new DecompressionStream('gzip'),SNAPSHOT_DECODE_LIMIT);
    if(!raw||!stillCurrent()||serial!==state.serial||meta.tick<=state.tick)return null;
    const body=JSON.parse(decoder.decode(raw));
    const unpacked=expand(body?.value,state,meta.tick);
    if(!unpacked)return null;
    const {value,eventMap}=unpacked;
    if(!restoreState(state,serial,meta.tick,eventMap))return null;
    return {...meta,value,picks:body.picks,difficulty:body.difficulty,publishEvery:body.publishEvery,
      wireInfo:{rawBytes:raw.byteLength,wireBytes,codec:'gzip',keyframe:true}};
  }catch{return null;}
}
