import test from 'node:test';
import assert from 'node:assert/strict';
import { createHostSession } from '../dist/coop-host.js';
import { decodeSnapshot, encodeSnapshot, makeInput, readInput, SnapshotBuffer } from '../dist/coop-protocol.js';

const move = (x,y) => ({type:'move', x,y});
const wire = (seq,tick,command) => makeInput(seq,tick,command);
const stop = {type:'stop'};
const sample = ({tick, x, hidden = false, alive = true, facing = 0}) => encodeSnapshot({
  tick, ack:0, viewId:1, winner:null, score:{blue:0,red:0}, bound:58,
  entities:[
    {id:1,x,y:4,hp:99,maxHp:100,alive,facing,type:'hero',variant:'fighter',team:'blue'},
    ...hidden ? [] : [{id:2,x:x+1,y:4,hp:79,maxHp:100,alive,facing,type:'hero',variant:'mage',team:'red'}]
  ]
});

test('input schema restricts time, types, ids and finite on-map points; extra identity is not forwarded',()=>{
  const msg = {...wire(1,60,{...move(4,-8),type:'move',actorId:300,admin:true}), seat:'host'};
  assert.deepEqual(readInput(msg,58,60),{seq:1,tick:60,command:move(4,-8)});
  for (const bad of [
    wire(0,60,stop),wire(1,29,stop),wire(1,73,stop),wire(1,60,move(59,6)),wire(1,60,move(NaN,0)),
    wire(1,60,{type:'flash',x:0,y:0}),wire(1,60,{type:'attack',targetId:NaN}),wire(1,60,{type:'cast',x:0,y:0,slot:3})
  ]) assert.equal(readInput(bad,58,60),null);
});

test('one World, two allied seats; sender controls only its bound hero; latest sequence wins, ordered application and ack',()=>{
  const s=createHostSession(), host=s.world.getEntity(s.hostId), guest=s.world.getEntity(s.guestId);
  assert.equal(host.team,guest.team);assert.equal(host.team,'blue');assert.notEqual(host.id,guest.id);
  assert.equal(s.world.entities.filter(x=>x.type==='hero'&&!x.isPlayer).length,8);
  const x=guest.x, h=host.x;
  assert.equal(s.enqueue('fake',wire(1,0,move(x+3,guest.y))),false);
  assert.equal(s.bindGuest('alice'),true);
  assert.equal(s.bindGuest('bob'),false);
  assert.equal(s.enqueue('alice',wire(2,4,move(x+4,guest.y))),true);
  assert.equal(s.enqueue('alice',wire(2,4,stop)),false);
  assert.equal(s.enqueue('alice',wire(1,4,stop)),false);
  assert.equal(s.enqueue('alice',wire(90,4,stop)),false);
  for(let i=0;i<3;i++)s.step();
  assert.equal(guest.x,x);
  s.step();assert.deepEqual(s.lastApplied.guest,{seq:2,tick:4,ok:true,type:'move'});
  assert.equal(s.world.player.id,host.id);
  assert.equal(host.x,h);assert.ok(guest.x>x);
  assert.equal(decodeSnapshot(s.snapshot()).ack,2);
  assert.equal(decodeSnapshot(s.snapshot('host')).ack,0);
  assert.equal(host.speed,6.3);
});

test('round trips compact JSON with quantization, sorted ids and no world internals; malformed snapshots rejected',()=>{
  const packet=sample({tick:19,x:2.3456,facing:.123456});
  const decoded=decodeSnapshot(JSON.parse(JSON.stringify(packet)));
  assert.equal(decoded.tick,19);
  assert.equal(decoded.entities[0].x,2.35);
  assert.equal(decoded.entities[0].facing,.123);
  assert.equal(decoded.entities[0].id,1);
  assert.deepEqual(Object.keys(decoded.entities[0]),['id','type','team','variant','x','y','hp','maxHp','alive','facing']);
  const duplicate=structuredClone(packet);duplicate[9][1][0]=1;
  assert.equal(decodeSnapshot(duplicate),null);
  const malformed=structuredClone(packet);malformed[9][0][4]=Infinity;
  assert.equal(decodeSnapshot(malformed),null);
  assert.equal(decodeSnapshot([1,'snap']),null);
});

test('hidden enemy and invisible unit never enter snapshot or become a valid network attack target',()=>{
  const s=createHostSession();s.bindGuest('unit');
  const guest=s.world.getEntity(s.guestId), enemy=s.world.entities.find(e=>e.type==='hero'&&e.team==='red');
  enemy.visibleTo.blue=false;
  assert.ok(!decodeSnapshot(s.snapshot()).entities.some(e=>e.id===enemy.id));
  assert.equal(s.enqueue('unit',wire(1,0,{type:'attack',targetId:enemy.id})),true);
  s.step();assert.equal(s.lastApplied.guest.ok,false);assert.notEqual(guest.targetId,enemy.id);
  enemy.visibleTo.blue=true;enemy.invisibleTimer=3;
  assert.ok(!decodeSnapshot(s.snapshot()).entities.some(e=>e.id===enemy.id));
});

test('interpolation uses linear positions and shortest angles, drops old snapshots, freezes without extrapolating',()=>{
  const b=new SnapshotBuffer(3);
  assert.equal(b.push(sample({tick:10,x:0,facing:3.1}),0),true);
  assert.equal(b.push(sample({tick:13,x:3,facing:-3.1}),100),true);
  assert.equal(b.push(sample({tick:10,x:9}),110),false);
  const mid=b.sample(150);
  assert.equal(mid.tick,11.5);
  assert.equal(mid.entities[0].x,1.5);
  assert.ok(Math.abs(mid.entities[0].facing)>3);
  assert.equal(b.sample(600).entities[0].x,3);
  assert.equal(b.sample(600).stalled,true);
  b.push(sample({tick:40,x:90}),1000);
  assert.equal(b.sample(1000).entities[0].x,90);
});

test('visibility gaps cannot ghost old enemies or tween newly reappearing units from stale positions',()=>{
  const b=new SnapshotBuffer(6);
  b.push(sample({tick:10,x:0}),0);
  b.push(sample({tick:13,x:2}),100);
  b.push(sample({tick:16,x:7,hidden:true}),200);
  assert.ok(!b.sample(200).entities.some(e=>e.id===2));
  b.push(sample({tick:19,x:22}),300);
  assert.equal(b.sample(300).entities.find(e=>e.id===2).x,23);
});

test('disconnect stops the old command and discards its queued future command; rebind fresh sequence into same World',()=>{
  const s=createHostSession(), ref=s.world, guest=ref.getEntity(s.guestId), x=guest.x, y=guest.y;
  assert.equal(s.bindGuest('before'),true);
  assert.ok(s.enqueue('before',wire(1,0,move(x+4,y))));
  assert.ok(s.enqueue('before',wire(2,12,move(x+10,y))));
  s.step();assert.ok(guest.moveTarget || guest._path.length);
  assert.ok(s.dropGuest('before'));assert.equal(s.enqueue('before',wire(3,1,stop)),false);
  s.step();assert.equal(guest.moveTarget,null);assert.equal(guest._path.length,0);
  for(let i=0;i<14;i++)s.step();
  const before=guest.x;assert.ok(Math.abs(before-x)<2);
  assert.ok(s.bindGuest('after'));assert.equal(s.world,ref);
  assert.equal(decodeSnapshot(s.snapshot()).ack,0);
  assert.ok(s.enqueue('after',wire(1,s.tick,move(x+4,y))));
  s.step();assert.equal(s.lastApplied.guest.seq,1);assert.ok(guest.x>before);
});

test('near-stale and future controls are bounded, continue 30 Hz time without a connected guest',()=>{
  const s=createHostSession();
  for(let i=0;i<90;i++)s.step();
  assert.ok(Math.abs(s.world.time - 3)<1e-10);
  s.bindGuest('late');
  assert.equal(s.enqueue('late',wire(1,59,stop)),false);
  assert.equal(s.enqueue('late',wire(1,103,stop)),false);
  assert.ok(s.enqueue('late',wire(1,93,stop)));
  s.step();assert.equal(s.lastApplied.guest,null);
  s.step();assert.equal(s.lastApplied.guest,null);
  s.step();assert.equal(s.lastApplied.guest.tick,93);
});
