import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const source=process.env.COOP_REPLAY_BASELINE
  ? pathToFileURL(resolve(process.env.COOP_REPLAY_BASELINE,'dist/coop-game-world.js'))
  : new URL('../dist/coop-game-world.js', import.meta.url);
const {makeGuestGame}=await import(source);
const packet=tick=>({tick,time:tick/30,viewId:1,viewTeam:'red',mode:'pk',difficulty:'normal',
  entities:[{id:1,type:'hero',isPlayer:true,heroId:'fighter',team:'red',alive:true,x:0,y:0}]});

// Ordered delivery. Service time is separate from one-way flight time. Dropped
// application snapshots never reach accept(); they aren't claimed to be SCTP loss.
function trace({duration,hz=()=>30,service=[0],flight=[20],drop=0,drawEvery=[1000/60],stop=()=>false}) {
  const g=makeGuestGame({mode:'pk',guestHero:'fighter'}),step=1000/60;
  let carry=0,hostTick=0,lastSend=-1,sent=0,busy=0,pending=false,previousDue=-1,accepted=-1;
  let nextDraw=0,lastDraw=0,draw=0,prev=-1;
  const pipe=[],rows=[],commits=[];
  for(let f=0;f<=duration*60;f++) {
    const ms=f*step, was=hostTick;
    if(f)carry+=hz(ms)*step/1000;
    hostTick=Math.floor(carry+1e-8);
    if(Math.floor(hostTick/3)>Math.floor(was/3)||f===0)pending=true;
    if(pending&&busy<=ms+1e-8&&hostTick!==lastSend) {
      lastSend=hostTick; const n=sent++;
      busy=ms+service[n%service.length]; previousDue=Math.max(previousDue+.001,busy+flight[n%flight.length]);
      if(!stop(ms)&&(!drop||sent%drop!==0))pipe.push({tick:hostTick,at:previousDue});
      pending=false;
    }
    while(pipe[0]?.at<=ms+1e-8) {
      const p=pipe.shift(); assert.ok(g.accept(packet(p.tick),p.at,3)); accepted=p.tick; commits.push(p);
    }
    if(ms+1e-8<nextDraw)continue;
    nextDraw+=drawEvery[draw++%drawEvery.length]; g.advance((ms-lastDraw)/1000,ms);lastDraw=ms;
    const r=g.renderedTick;
    if(r<0)continue;
    assert.ok(r>=prev-1e-8,'playout must not rewind');
    assert.ok(r<=accepted+2+1e-6,'no more than two ticks without authority');
    const t=g.telemetry();
    rows.push({ms,r,hostTick,accepted,u:t.underrunFrames,p:t.playbackFrames,c:t.cappedFrames,
      age:stateAgeMs(commits,r,ms),rate:t.estimatedHostHz,budget:t.targetWallMs}); prev=r;
  }
  return rows;
}
function stateAgeMs(commits,tick,now) {
  // Same-receiver clock estimate, no sender clock/RTT assumption. Only
  // interpolate between authority samples already visible at this draw.
  for(let i=commits.length-1;i>0;i--) {
    const a=commits[i-1],b=commits[i];
    if(a.tick<=tick&&tick<b.tick) return now-(a.at+(b.at-a.at)*(tick-a.tick)/(b.tick-a.tick));
  }
  return null; // startup/actual extrapolation, not a zero-age state
}
const percentile=(xs,q)=>[...xs].sort((a,b)=>a-b)[Math.ceil(xs.length*q)-1];
function interval(rows,from,to) {
  const window=rows.filter(r=>r.ms>=from && r.ms<=to),a=window[0],b=window.at(-1),elapsed=b.ms-a.ms;
  return {u:b.u-a.u,n:b.p-a.p,hz:(b.r-a.r)*1000/elapsed,hostHz:(b.hostTick-a.hostTick)*1000/elapsed,last:b,
    fraction:(b.u-a.u)/(b.p-a.p),maxBudget:Math.max(...window.map(r=>r.budget??0))};
}
test('latest-only service pressure + jitter and omissions: below 3% without stalling the cursor',()=>{
  const rows=trace({duration:32,service:[50,110,180,250,50,50,110,180],flight:[31,58,80,109,47,31,93,59],drop:17});
  const m=interval(rows,1000,32000);
  console.log('pressure',JSON.stringify(m));
  assert.ok(m.n>=1850,'must count the active draws, not redefine the underrun denominator');
  assert.ok(m.fraction<.03,'same workload, under 3%');
  assert.ok(m.hz>29&&m.hz<31,'remote time cannot merely slow or freeze to suppress underruns');
  assert.ok(m.last.rate>28,'sparse sends do not imply a slow simulation');
});
test('slow host and coarse guest draws follow tick progress, not nominal 30Hz',()=>{
  for(const rate of [9,13,18]) {
    const rows=trace({duration:35,hz:()=>rate,service:[25],flight:[60,69,87,89,66,74,61,83],drop:29,drawEvery:[75,116,205,56,60,95,250]});
    const m=interval(rows,5000,35000);
    console.log('slow host',rate,JSON.stringify(m));
    assert.ok(m.fraction<.03,'only genuinely empty playout should underrun');
    assert.ok(m.n>220,'must continue advancing across a coarse RAF trace');
    assert.ok(Math.abs(m.hz-rate)<.5,'presentation must track actual world rate');
    assert.ok(Math.abs(m.last.rate-rate)<1,'snapshot-rate estimator must use authoritative tick deltas');
    assert.ok(m.maxBudget<534,'bounded requested wall-time latency');
  }
});
test('speed transition, outage and recovery: bounded buffer, real holds counted, normal rate restored',()=>{
  const rows=trace({duration:40,hz:ms=>ms<7000?30:ms<18000?12:30,flight:[25,70,35,65,50],
    stop:ms=>ms>=14500&&ms<18000});
  const slow=interval(rows,11500,14300),blackout=interval(rows,15800,17800),fast=interval(rows,28000,40000);
  console.log('transition',JSON.stringify({slow,blackout,fast}));
  assert.ok(Math.abs(slow.hz-12)<1);
  assert.equal(blackout.u,blackout.n,'a long outage must count every attempted draw');
  assert.ok(blackout.n>=115&&blackout.hz===0,'long outage must eventually hold');
  assert.ok(Math.abs(fast.hz-30)<.4&&fast.u===0,'no permanent slowdown or desync after recovery');
  assert.ok(rows.every(r=>r.budget<=533.4),'do not retain a one-second wall budget when host suddenly slows');
  assert.ok(fast.last.budget<230,'healthy link sheds extra buffer');
});

test('overloaded dual browser: 400–550ms draws may not accumulate seconds of already received state',()=>{
  const rows=trace({duration:40,hz:()=>14,service:[25],flight:[45,75,31,69,82,57],
    drawEvery:[400,515,450,550,425,490,470]}).filter(x=>x.ms>=5500);
  const m=interval(rows,rows[0].ms,rows.at(-1).ms),ages=rows.map(x=>x.age).filter(Number.isFinite);
  console.log('coarse RAF',JSON.stringify({u:m.u,n:m.n,cursorHz:m.hz,hostHz:m.hostHz,
    bracketed:ages.length,draws:rows.length,ageP95Ms:percentile(ages,.95)}));
  assert.ok(ages.length>=rows.length*.9,'must have real authority brackets');
  assert.ok(percentile(ages,.95)<750,'slow RAF may not leave a multi-second authority backlog');
  assert.ok(Math.abs(m.hz-m.hostHz)<.45&&m.fraction<.03);
});

test('captured TURN weak trace: lower receiver-side age AND <3% underrun on the same draw/commit schedule',()=>{
  const src=JSON.parse(readFileSync(new URL('./fixtures/coop-clock-busy-rtc.json',import.meta.url),'utf8'));
  const g=makeGuestGame({mode:'pk',guestHero:'fighter'}),commits=[],ages=[];
  let latest=src.initialTick,i=0,previous,last=-1,lo;
  // The observer was attached after initial load. Approximate this startup
  // batch, identically for original and candidate. Its synthetic timestamps
  // are never used for measuring receipt-to-presentation age.
  for(let tick=Math.max(0,src.initialTick-30);tick<=src.initialTick;tick+=3)
    g.accept(packet(tick),src.draw[0]-10+(tick-src.initialTick)*.3,3);
  for(const t of src.draw) {
    while(i<src.accept.length&&src.accept[i][0]<=t) {
      const [at,tick]=src.accept[i++];
      if(g.accept(packet(tick),at,3)) { latest=tick; commits.push({at,tick}); }
    }
    g.advance(previous==null?0:(t-previous)/1000,t);previous=t;
    const r=g.renderedTick;assert.ok(r>=last&&r<=latest+2+1e-6);last=r;
    const age=stateAgeMs(commits,r,t);if(age!==null)ages.push(age);
    lo??=g.telemetry();
  }
  const end=g.telemetry(),u=end.underrunFrames-lo.underrunFrames,n=end.playbackFrames-lo.playbackFrames;
  console.log('native trace replay',JSON.stringify({u,n,draws:src.draw.length,bracketed:ages.length,
    ageP50Ms:percentile(ages,.5),ageP95Ms:percentile(ages,.95)}));
  assert.ok(n>=44&&u/n<.03,'do not trade timekeeping for repeated extrapolation');
  assert.ok(ages.length>=src.draw.length*.8,'cannot omit most age samples');
  assert.ok(percentile(ages,.95)<1000,'an already accepted pose must not be shown 2s late');
});

test('coalesced callback timestamps cannot exceed the wall-time target as host speed changes',()=>{
  const g=makeGuestGame({mode:'pk',guestHero:'fighter'}); let tick=0,ms=0,max=0;
  for(let i=0;i<75;i++) {
    ms+=i<20?[30,150,100,20,40,300,60][i%7]:350;
    const burst=i>=20&&i%5===0?3:1;
    for(let b=0;b<burst;b++) {
      tick+=3; assert.ok(g.accept(packet(tick),ms,3));
      max=Math.max(max,g.telemetry().targetWallMs);
    }
    g.advance(.08,ms);
  }
  assert.ok(max<=533.4,'receive-stamp ties reported budget '+max+'ms');
});
