import assert from 'node:assert/strict';
import test from 'node:test';
import {gzipSync} from 'node:zlib';
import {makeGuestGame,makeHostGame} from '../dist/coop-game-world.js';
import {SNAPSHOT_CODEC,SNAPSHOT_DECODE_LIMIT,SNAPSHOT_WIRE_LIMIT,decodeSnapshotWire,
  makeSnapshotCodecState,prepareSnapshotWire,sendSnapshotWire} from '../dist/coop-game-codec.js';

const match='abcd'.repeat(8),spec={mode:'pk',hostHero:'mage',guestHero:'fighter'};
const env=(value,more={})=>({v:3,match,mode:spec.mode,tick:value.tick,value,
  picks:{host:spec.hostHero,guest:spec.guestHero},difficulty:'normal',publishEvery:3,...more});
const bytes=o=>new TextEncoder().encode(JSON.stringify(o)).byteLength;
const wireMeta=tick=>({v:3,match,mode:'pk',tick,codec:SNAPSHOT_CODEC});

test('the former inline threshold is never used by a representative compressed formal snapshot',async()=>{
  const host=makeHostGame(spec);
  for(let i=0;i<1100;i++)host.step();
  const s=host.snapshot();
  assert.ok(s.entities.length>30);
  const raw=env(s),encoded=await prepareSnapshotWire(raw,true);
  assert.ok(bytes(raw)+36>16*1024);
  assert.ok(encoded.packet instanceof Uint8Array);
  assert.equal(encoded.wireBytes,encoded.packet.byteLength+bytes(encoded.meta)+36);
  assert.ok(encoded.wireBytes<=8*1024);
  let send;
  await sendSnapshotWire({send:(data,opts)=>send={data,opts}},encoded,'guest');
  assert.deepEqual(send,{data:encoded.packet,opts:{target:'guest',metadata:encoded.meta}});
  const decoded=await decodeSnapshotWire(encoded.packet.buffer,encoded.meta,makeSnapshotCodecState());
  assert.equal(decoded.value.entities.length,s.entities.length);
  assert.equal(decoded.value.effects.length,s.effects.length);
  assert.equal(decoded.value.events.length,s.events.length);
  for(const e of s.entities){
    const q=decoded.value.entities.find(x=>x.id===e.id);
    for(const k of ['id','type','team','heroId','name','x','y','hp','maxHp','mp','items','level','alive','hidden','visibleTo','isPlayer'])
      assert.deepEqual(q[k],e[k],k);
    if(Number.isFinite(e.facing))assert.ok(Math.abs(e.facing-q.facing)<=0.000051);
    if(Number.isFinite(e.attackTimer))assert.ok(Math.abs(e.attackTimer-q.attackTimer)<=0.000501);
  }
});

test('dropping three transmitted binary snapshots does not break decoding, recovery or attack history',async()=>{
  const host=makeHostGame(spec),guest=makeGuestGame({mode:'pk',guestHero:spec.guestHero});
  const tx=makeSnapshotCodecState(),rx=makeSnapshotCodecState(),prepared=[];
  for(let i=0;i<5;i++){
    if(i)for(let k=0;k<3;k++)host.step();
    const s=host.snapshot();
    // The codec treats the action lane as opaque presentation-only rows.
    s.attacks=[[s.viewId,7,0,.12,1,.12,0,0,.12]];
    const wire=await prepareSnapshotWire(env(s),true,tx);
    assert.ok(wire.commit());
    prepared.push(wire);
  }
  for(const index of [0,4]){
    const wire=prepared[index];
    const message=await decodeSnapshotWire(wire.packet,wire.meta,rx);
    assert.ok(message);
    assert.ok(guest.accept(message.value,index*100)!==false);
    assert.equal(message.value.attacks[0][1],7);
  }
  assert.equal(await decodeSnapshotWire(prepared[1].packet,prepared[1].meta,rx),null);
  rx.reset();
  const resumed=await decodeSnapshotWire(prepared[4].packet,prepared[4].meta,rx);
  assert.ok(resumed);
  assert.equal(resumed.value.tick,12);
});

test('same-ID events reuse equivalent data but never preserve a retracted fog position',async()=>{
  const host=makeHostGame(spec),state=makeSnapshotCodecState();
  const snapshot=host.snapshot();
  const hidden=snapshot.entities.find(x=>x.hidden&&x.type==='hero');
  assert.ok(hidden);
  const sampleEvent={id:900,type:'test',team:'blue',time:0,unitId:hidden.id,x:13,y:15};
  const decode=async(t,event)=>{
    const wire=await prepareSnapshotWire(env({...snapshot,tick:t,events:[event,event]}),true);
    return (await decodeSnapshotWire(wire.packet,wire.meta,state)).value;
  };
  const visible={...hidden,hidden:false,x:10,y:12};
  const proposedVisible={...snapshot,entities:snapshot.entities.map(e=>e.id===hidden.id?visible:e)};
  Object.assign(snapshot,proposedVisible);
  const a=await decode(1,sampleEvent),b=await decode(2,{...sampleEvent});
  assert.equal(a.events.length,1);
  assert.equal(a.events[0],b.events[0]);
  snapshot.entities=snapshot.entities.map(e=>e.id===hidden.id?hidden:e);
  const {x,y,...redacted}=sampleEvent;
  const c=await decode(3,redacted);
  assert.notEqual(c.events[0],a.events[0]);
  assert.equal(c.events[0].x,undefined);
  assert.equal(c.entities.find(e=>e.id===hidden.id).x,0);
});

test('full binary final snapshot can recover without previous frames and old JSON fallback enforces its cap',async()=>{
  const host=makeHostGame(spec);
  host.world.winner='red';host.world.endTime=33.125;
  const final=host.snapshot(),compressed=await prepareSnapshotWire(env(final,{final:true}),true);
  assert.equal(compressed.meta.final,true);
  const decoded=await decodeSnapshotWire(compressed.packet,compressed.meta,makeSnapshotCodecState());
  assert.equal(decoded.value.winner,'red');
  assert.equal(decoded.value.endTime,33.125);
  const small={...final,entities:[final.entities.find(e=>e.id===final.viewId)],camps:[],events:[],effects:[]};
  const plain=await prepareSnapshotWire(env(small,{final:true}),false);
  assert.ok(plain.packet);
  assert.equal(plain.codec,'json');
  assert.deepEqual(plain.packet.final,{tick:small.tick,value:small});
  const large=await prepareSnapshotWire(env(final),false);
  assert.equal(large.packet,null);
  assert.equal(large.reason,'wire-limit');
  assert.ok(large.wireBytes>=SNAPSHOT_WIRE_LIMIT);
});

test('cap and decoder bounds reject incompressible, overinflated, stale and invalid payloads',async()=>{
  const host=makeHostGame(spec),s=host.snapshot(),state=makeSnapshotCodecState();
  const tooLarge=await prepareSnapshotWire(env({...s,field:'x'.repeat(SNAPSHOT_DECODE_LIMIT+1)}),true);
  assert.equal(tooLarge.reason,'decode-limit');
  const overBudgetPayload=gzipSync('x'.repeat(SNAPSHOT_DECODE_LIMIT+4096));
  assert.ok(overBudgetPayload.byteLength<SNAPSHOT_WIRE_LIMIT);
  assert.equal(await decodeSnapshotWire(overBudgetPayload,wireMeta(0),state),null);
  assert.equal(await decodeSnapshotWire(new Uint8Array(SNAPSHOT_WIRE_LIMIT),wireMeta(0),state),null);
  assert.equal(await decodeSnapshotWire(Uint8Array.of(1,2,3),wireMeta(0),state),null);
  const nearRandom=Array.from({length:6000},(_,i)=>(((i*123456789)^(i*i*78999))>>>0).toString(36)).join('|');
  const overWire=await prepareSnapshotWire(env({...s,field:nearRandom}),true);
  assert.equal(overWire.reason,'wire-limit');
  const ok=await prepareSnapshotWire(env(s),true);
  assert.equal(await decodeSnapshotWire(ok.packet,wireMeta(1),state),null,'outer and inner tick must match');
  assert.equal(await decodeSnapshotWire(ok.packet,ok.meta,state,()=>false),null,'generation/peer epoch changed while decoding');
  assert.ok(await decodeSnapshotWire(ok.packet,ok.meta,state));
  assert.equal(await decodeSnapshotWire(ok.packet,ok.meta,state),null,'same or earlier tick never reapplied');
});
