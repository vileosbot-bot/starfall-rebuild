import test from 'node:test';
import assert from 'node:assert/strict';
import { GameAudio } from '../dist/audio.js';
import { makeGuestGame, makeHostGame } from '../dist/coop-game-world.js';
import { Renderer3D } from '../dist/render3d.js';

const fighterSwing='atk_chijin_swing', fighterHit='atk_chijin_hit';
const DT=1/60, CONTACT=.55;
const atom = v => JSON.parse(JSON.stringify(v));
const audioNode=()=>({gain:{},frequency:{},connect(){},disconnect(){}});
function fixture() {
  const host=makeHostGame({mode:'pk',hostHero:'tank',guestHero:'fighter'}), w=host.world;
  w.options.noBots=w.options.noSpawns=true;
  const source=w.getEntity(host.guestId), target=w.getEntity(host.hostId);
  Object.assign(source,{x:0,y:0,attackSpeed:2.5});
  Object.assign(target,{x:1.4,y:0,hp:50000,maxHp:50000});
  w._updateVisibility();
  w._buildGrid();
  const guest=makeGuestGame({mode:'pk',guestHero:'fighter'}), calls=[], slots=[], played=[];
  const renderer=Object.assign(Object.create(Renderer3D.prototype),{state:new Map(),time:0});
  const audio=new GameAudio();
  audio.ctx={state:'running',currentTime:1,createGain:audioNode,createBiquadFilter:audioNode};
  audio._tone=()=>{};audio._noise=()=>{};audio.jitterRandom=()=>.5;
  const actualPlay=audio.play.bind(audio);
  audio.play=(cue,...args)=>{
    if(cue===fighterSwing||cue===fighterHit) calls.push([Math.round((audio.ctx.currentTime-1)*1000),cue]);
    const audible=actualPlay(cue,...args);
    if(audible&&(cue===fighterSwing||cue===fighterHit)) played.push([Math.round((audio.ctx.currentTime-1)*1000),cue]);
    return audible;
  };
  const pushes=[], starts=[], releases=[], cancellations=[], resetAt=[], seen=new Set();
  const realRelease=w._releaseBasic.bind(w), realCancel=w._cancelBasicWindup.bind(w);
  w._releaseBasic=(e,...args)=>{
    if(e===source) releases.push([host.tick,w.time]);
    return realRelease(e,...args);
  };
  w._cancelBasicWindup=e=>{
    if(e===source&&(e._basicWindup||e._minionWindup)) cancellations.push([host.tick,w.time]);
    return realCancel(e);
  };
  const push=ms=>{
    const snapshot=atom(host.snapshot());
    pushes.push([host.tick,+(w.time.toFixed(3)),snapshot.attacks?.filter(row=>row[0]===source.id)??[]]);
    assert.ok(guest.accept(snapshot,ms));
  };
  function draw(ms) {
    guest.advance(DT,ms);
    audio.ctx.currentTime=1+ms/1000;
    audio.tickBattleSounds(guest.world);
    renderer.time=guest.world.time;
    const view=guest.world.getEntity(source.id);
    seen.add(view);
    const p=renderer._state(view,DT,view.x,view.y);
    slots.push({ms:Math.round(ms),time:guest.world.presentationTime??null,phase:p.atk,cycle:p.atkCount,seq:p.coopAttackSeq??null});
  }
  function run({frames=210, strike=[1,14,27,40,53,66,79], drop=[], cancelAt=[], reset=[]}={}) {
    push(0);
    for(let f=1;f<=frames;f++) {
      const ms=f*1000/60;
      if(f%2===0) {
        if(strike.includes(host.tick)) {
          source.attackSpeed=2.5; // World refreshes stats during a step; use the real cap at each authored start.
          assert.ok(w._basicAttack(source,target), 'real authoritative attack '+host.tick);
          assert.equal(source.attackTimer,.4);
          starts.push([host.tick,w.time,source._basicWindup?.at]);
        }
        if(cancelAt.includes(host.tick)) source.stunTimer=.08;
        assert.ok(host.step());
        if(reset.includes(host.tick)) {
          guest.resetPlayback();resetAt.push(Math.round(ms));
        }
        if(host.tick%3===0&&!drop.includes(host.tick)) push(ms);
      }
      draw(ms);
    }
    const groups=new Map();
    let restarts=0;
    for(const row of slots) {
      if(row.phase<0||row.seq===null) continue;
      const group=groups.get(row.seq)??[];
      if(group.length&&group.at(-1).cycle!==row.cycle) restarts++;
      group.push(row);groups.set(row.seq,group);
    }
    const visible=[...groups.values()].filter(g=>g.some(r=>r.phase>=CONTACT)).length;
    const summaries=[...groups.entries()].map(([seq,rows])=>({seq,firstMs:rows[0].ms,start:rows[0].phase,
      winding:rows.filter(r=>r.phase<CONTACT).length,striking:rows.filter(r=>r.phase>=CONTACT).length,
      cycle:rows[0].cycle}));
    return {starts,releases,cancellations,resetAt,playerObjects:seen.size,visible,restarts,
      summaries,audioAttempts:calls,played,nonIdleDraws:slots.filter(r=>r.phase>=0).length,
      targetHp:target.hp,pushes};
  }
  return {host,w,guest,source,target,push,draw,run,calls};
}
test('fighter guest: full windup and strike at max attack speed across one, two and three missing snapshots plus an in-session rebase',t=>{
  const cases=[[3],[3,6],[3,6,9],[3,6,9,12]].map(drop=>{
    const f=fixture(), result=f.run({drop}), {pushes,...report}=result;
    t.diagnostic(JSON.stringify({...report,droppedSnapshots:drop,
      recoveredFirst:pushes.find(([tick])=>tick===drop.at(-1)+3)?.[2]?.[0]??null}));
    return {f,result};
  });
  for(const {f,result} of cases) {
    assert.equal(result.visible,result.releases.length,'every real release visibly crosses fighter contact');
    assert.equal(result.visible,result.starts.length);
    assert.equal(result.restarts,0);
    assert.ok(result.playerObjects>40,'real guest draw continually reconstructs entities');
    assert.ok(result.summaries.every(p=>p.winding>=3&&p.striking>=1&&p.start===0));
    assert.equal(result.audioAttempts.filter(([,cue])=>cue===fighterSwing).length,result.starts.length);
    assert.equal(result.audioAttempts.filter(([,cue])=>cue===fighterHit).length,result.releases.length);
    assert.equal(result.played.filter(([,cue])=>cue===fighterHit).length,result.releases.length);
    assert.ok(result.targetHp<f.target.maxHp);
  }
});

test('cancelled fighter windup never reaches contact and delivers no false damage or hit cue',t=>{
  const f=fixture(), result=f.run({frames:95,strike:[1,14],cancelAt:[3]}),{pushes,...report}=result;
  t.diagnostic(JSON.stringify({...report,cancelRows:pushes.flatMap(p=>p[2]).filter(row=>row[4]===2).slice(0,3)}));
  assert.equal(result.starts.length,2);
  assert.equal(result.cancellations.length,1);
  assert.equal(result.releases.length,1);
  assert.equal(result.visible,1);
  assert.equal(result.audioAttempts.filter(([,cue])=>cue===fighterHit).length,1);
  assert.equal(result.audioAttempts.filter(([,cue])=>cue===fighterSwing).length,2);
  const cancelled=pushes.flatMap(p=>p[2]).find(row=>row[4]===2);
  assert.ok(cancelled&&cancelled[8]===0);
  assert.ok(result.summaries.find(row=>row.seq===cancelled[1])?.striking===0);
});

test('same match connection reset must not re-play the old journal or an expired cue',t=>{
  const f=fixture(), result=f.run({frames:115,strike:[1,35],reset:[21]});
  const {pushes,...report}=result;
  const retained=pushes.find(([tick])=>tick===21)?.[2];
  t.diagnostic(JSON.stringify({...report,retained}));
  assert.ok(retained?.some(row=>row[4]===1),'reconnect packet really still carries old release');
  assert.equal(result.visible,2);
  assert.equal(result.audioAttempts.filter(([,cue])=>cue===fighterSwing).length,2);
  assert.equal(result.audioAttempts.filter(([,cue])=>cue===fighterHit).length,2);
  assert.equal(result.restarts,0);
});

test('field minion and monster get independent stable start and terminal rows',()=>{
  const {host,w,source}=fixture(), target=w.getEntity(host.hostId);
  w._spawnMinion({kind:'spawn',team:source.team,lane:'mid',variant:'melee',x:-10,y:10});
  const minion=w.entities.find(e=>e.type==='minion');
  Object.assign(minion,{x:.1,y:0});minion.visibleTo.red=true;
  const camp=w._camps[0]; w._spawnCamp(camp);
  const monster=w.getEntity(camp.members[0]); Object.assign(monster,{x:0,y:.2});monster.visibleTo.red=true;
  assert.ok(w._basicAttack(minion,target));
  assert.ok(w._basicAttack(monster,source));
  const first=host.snapshot().attacks;
  const byId=(rows,id)=>rows.find(row=>row[0]===id);
  assert.equal(byId(first,minion.id)[4],0);
  assert.equal(byId(first,monster.id)[4],0);
  assert.notEqual(byId(first,minion.id)[1],byId(first,monster.id)[1]);
  w._cancelBasicWindup(monster);
  w.time=.4;
  assert.equal(w._advanceBasicWindup(minion),true);
  const terminal=host.snapshot().attacks;
  assert.deepEqual([byId(terminal,minion.id)[1],byId(terminal,monster.id)[1]],[byId(first,minion.id)[1],byId(first,monster.id)[1]]);
  assert.deepEqual([byId(terminal,minion.id)[4],byId(terminal,monster.id)[4]],[1,2]);
});

test('PK attack rows remove hidden target and its hit/position, and no ghost replay on re-entry',()=>{
  const f=fixture(), {host,w,source,target}=f;
  f.push(0);
  assert.ok(host.step());
  assert.ok(w._basicAttack(source,target));
  for(let i=0;i<6;i++) assert.ok(host.step());
  target.visibleTo.red=false;
  const hidden=host.snapshot(), row=hidden.attacks.find(row=>row[0]===source.id);
  assert.ok(hidden.entities.find(e=>e.id===target.id).hidden);
  assert.deepEqual([row[7],row[8]],[0,0],'fog removes locked target id and hit time');
  assert.ok(!hidden.effects.some(fx=>fx.atkSeq===row[1]),'no tagged slash/hit with hidden target location');
  assert.ok(f.guest.accept(hidden,300));
  for(let i=1;i<15;i++) f.draw(300+i*1000/60);
  assert.ok(!f.guest.world.effects.some(fx=>fx.atkSeq===row[1]));
  for(let i=0;i<3;i++) assert.ok(host.step());
  target.visibleTo.red=true;
  const revealed=host.snapshot(), old=revealed.attacks.find(action=>action[1]===row[1]);
  assert.ok(!revealed.entities.find(e=>e.id===target.id).hidden);
  assert.deepEqual([old[7],old[8]],[0,0],'per-action target redaction stays latched after re-entry');
  assert.ok(f.guest.accept(revealed,550));
  for(let i=1;i<25;i++) f.draw(550+i*1000/60);
  assert.equal(f.calls.filter(([,cue])=>cue===fighterHit).length,0,'no retroactive fogged hit');
});
