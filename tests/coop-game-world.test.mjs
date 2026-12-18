import test from 'node:test';
import assert from 'node:assert/strict';
import { makeHostGame, makeGuestGame } from '../dist/coop-game-world.js';
import { MAP, World } from "../dist/sim.js";
const build=()=>makeHostGame({seed:1122,hostHero:'fighter',guestHero:'marksman'});
const input=(seq,tick,type,rest={})=>({seq,tick,command:{type,...rest}});

test('allied seats cannot share a hero even when bypassing the draft',()=>{
  assert.throws(()=>makeHostGame({mode:'coop',hostHero:'mage',guestHero:'mage'}), /同队/);
});

test('sole World drives two allied heroes, guest joystick, cast and real purchase with independent vector',()=>{
  const game=build(), w=game.world, guest=w.getEntity(game.guestId), local=w.getEntity(game.hostId);
  assert.notEqual(local.id,guest.id);
  assert.equal(local.team,guest.team);
  assert.equal(w.entities.filter(e=>e.type==='hero'&&e.isPlayer).length,2);
  const start=[local.x,local.y,guest.x,guest.y];
  assert.ok(game.enqueue('host',input(1,0,'joystick',{x:1,y:0})));
  assert.ok(game.enqueue('guest',input(1,0,'joystick',{x:0,y:-1})));
  for(let i=0;i<12;i++)game.step(1/30);
  assert.ok(local.x>start[0]+1);
  assert.ok(guest.y<start[3]-1);
  assert.ok(game.enqueue('guest',input(2,12,'joystick',{x:0,y:0})));
  const mp=guest.mp;
  assert.ok(game.enqueue('guest',input(3,12,'cast',{slot:0,x:guest.x+4,y:guest.y})));
  assert.ok(game.enqueue('guest',input(4,12,'purchase',{itemId:'boots'})));
  assert.equal(game.enqueue('guest',input(4,12,'purchase',{itemId:'boots'})),false);
  assert.equal(game.enqueue('versus',input(1,12,'joystick',{x:1,y:0})),false);
  game.step(1/30); assert.ok(guest.cooldowns[0]>0 && guest.mp<mp);
  assert.equal(local.cooldowns[0],0);
  game.step(1/30); assert.ok(guest.items.includes('boots')); assert.ok(guest.gold<local.gold);
  assert.ok(!local.items.includes('boots')); assert.equal(w.player,local);
});

test('guest presentation accepts fresh snapshots, interpolates authoritative samples and freezes at last sample',()=>{
  const game=build(), guest=makeGuestGame({hostHero:'fighter',guestHero:'marksman'});
  const a=game.snapshot('guest');
  assert.ok(guest.accept(a,0)!==false);
  const x=guest.world.player.x;
  assert.ok(game.enqueue('guest',input(1,0,'joystick',{x:1,y:0})));
  for(let i=0;i<3;i++)game.step(1/30);
  const b=game.snapshot('guest');
  assert.ok(guest.accept(b,100)!==false);
  assert.equal(guest.accept(a),false);
  assert.equal(guest.world.step,undefined);
  guest.advance(5/60);
  const interp=guest.world.player.x, end=b.entities.find(e=>e.id===game.guestId).x;
  assert.ok(interp>x && interp<end,[x,interp,end].join(','));
  for(let i=0;i<60;i++)guest.advance(1/60);
  const at=guest.world.player.x;
  assert.ok(at<=end+.001);
  guest.advance(.1); assert.equal(guest.world.player.x,at);
  const hidden=a.entities.find(e=>e.type==='hero'&&e.team==='red');
  assert.ok(!hidden || hidden.hidden || hidden.visibleTo?.blue);
});

test('PK runs both distinct human heroes in one host World, with red inputs, opposing target checks and seat-local flags',()=>{
  const game=makeHostGame({mode:'pk',seed:1122,hostHero:'fighter',guestHero:'marksman'});
  const w=game.world, blue=w.getEntity(game.hostId), red=w.getEntity(game.guestId);
  assert.equal(blue.team,'blue'); assert.equal(red.team,'red');
  assert.equal(w.entities.filter(e=>e.type==='hero'&&e.isPlayer).length,2);
  const begin={ bx:blue.x, ry:red.y };
  assert.ok(game.enqueue('host',input(1,0,'joystick',{x:1,y:0})));
  assert.ok(game.enqueue('guest',input(1,0,'joystick',{x:0,y:1})));
  for(let i=0;i<10;i++)game.step();
  assert.ok(blue.x>begin.bx+.25);
  assert.ok(red.y>begin.ry+.25);
  const tick=game.tick;
  assert.ok(game.enqueue('guest',input(3,tick,'purchase',{itemId:'boots'})));
  assert.equal(game.enqueue('guest',input(3,tick,'purchase',{itemId:'boots'})),false);
  assert.equal(game.enqueue('guest',input(2,tick,'joystick',{x:0,y:0})),false);
  game.step();
  assert.ok(red.items.includes('boots')); assert.ok(!blue.items.includes('boots'));
  assert.equal(w.player,blue);
  assert.equal(game.lastApplied.guest.actorId,red.id);
  const ally=w.entities.find(e=>e.type==='hero'&&e.team==='red'&&e.id!==red.id);
  assert.ok(game.enqueue('guest',input(4,game.tick,'attack',{targetId:ally.id})));
  game.step();
  assert.equal(game.lastApplied.guest.ok,false);
  const snap=game.snapshot('guest');
  assert.equal(snap.viewTeam,'red');
  assert.deepEqual(snap.entities.filter(e=>e.isPlayer).map(e=>e.id),[red.id]);
  assert.ok(snap.entities.find(e=>e.id===blue.id).isHuman);
  assert.ok(snap.entities.find(e=>e.id===blue.id).hidden);
  const guest=makeGuestGame({mode:'pk',guestHero:'marksman'});
  assert.equal(guest.accept({...snap,mode:'coop'}),false);
  assert.equal(guest.accept({...snap,viewId:blue.id}),false);
  assert.ok(guest.accept(snap));
  assert.equal(guest.world.player.id,red.id);
  assert.equal(guest.world.player.team,'red');
  assert.equal(guest.world.step,undefined);
});

test('PK hides opposing coordinates and ledgers until the terminal result',()=>{
  const game=makeHostGame({mode:'pk',hostHero:'fighter',guestHero:'marksman'});
  const w=game.world, blue=w.getEntity(game.hostId);
  blue.visibleTo.red=false;
  blue.heroDamage=123; blue.damageTaken=456; blue.structureDamage=789;
  blue.kills=3; blue.goldEarned=1500;
  const blueView=() => game.snapshot('guest').entities.find(e=>e.id===blue.id);
  assert.ok(blueView().hidden);
  assert.equal(blueView().x,0);
  assert.equal(blueView().heroDamage,undefined);
  assert.equal(blueView().gold,undefined);
  assert.deepEqual([blueView().kills,blueView().goldEarned],[3,1500]);
  w.winner='red';
  assert.equal(game.snapshot('guest').winner,'red');
  assert.equal(blueView().x,0);
  assert.deepEqual([blueView().heroDamage,blueView().damageTaken,blueView().structureDamage],[123,456,789]);
});

test('formal guest rejects snapshots without passcode protocol match metadata',()=>{
  const snapshot=build().snapshot('guest');
  const {mode,viewTeam,...old}=snapshot;
  const guest=makeGuestGame({guestHero:'marksman'});
  assert.equal(guest.accept(old),false);
  assert.equal(guest.accept({...old,mode}),false);
  assert.equal(guest.accept({...old,viewTeam}),false);
  assert.equal(makeGuestGame({legacy:true,guestHero:'marksman'}).accept(old),false,
    'the retired formal v1 option cannot bypass validation');
  assert.equal(guest.accept(snapshot),true);
});

test('red touch auto-aim at an outer fountain can cast without permitting off-map move inputs',()=>{
  const game=makeHostGame({mode:'pk',seed:1122,hostHero:'fighter',guestHero:'marksman'});
  const guest=game.world.getEntity(game.guestId);
  guest.x=MAP.bound-1; guest.y=-MAP.bound+1;
  const towardEdge={x:guest.x+8,y:guest.y};
  assert.equal(game.enqueue('guest',input(1,0,'move',towardEdge)),false);
  assert.equal(game.enqueue('guest',input(1,0,'cast',{slot:0,x:MAP.bound+9,y:guest.y})),false);
  const before=guest.mp;
  assert.ok(game.enqueue('guest',input(1,0,'cast',{slot:0,...towardEdge})));
  game.step();
  assert.equal(game.lastApplied.guest.ok,true);
  assert.ok(guest.mp<before);
});


test('host setting applies to all eight bots and to the guest view, without changing solo difficulty', () => {
  for (const mode of ['coop','pk']) for (const difficulty of ['easy','normal','hard']) {
    const host = makeHostGame({mode,difficulty,hostHero:'fighter',guestHero:'marksman'});
    const snapshot = host.snapshot();
    const guest = makeGuestGame({mode,difficulty,guestHero:'marksman'});
    assert.equal(host.world.entities.filter(e=>e.type==='hero'&&!e.isHuman).length,8);
    assert.equal(host.world.options.difficulty,difficulty);
    assert.equal(host.world._botDifficulty('blue'),difficulty);
    assert.equal(host.world._botDifficulty('red'),difficulty);
    assert.equal(snapshot.difficulty,difficulty);
    assert.equal(guest.accept({...snapshot,difficulty:difficulty==='hard'?'easy':'hard'}),false);
    assert.equal(guest.accept(snapshot),true);
    assert.equal(guest.world.options.difficulty,difficulty);
  }
  const solo = new World({seed:1122,heroId:'fighter',difficulty:'easy'});
  assert.equal(solo._botDifficulty('blue'),'novice');
  assert.equal(solo._botDifficulty('red'),'easy');
});
