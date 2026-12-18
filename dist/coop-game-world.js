import { World, HEROES, ITEMS, MAP, coopDisplayPathClear } from './sim.js';
import { DEFAULT_GAME_DIFFICULTY, gameDifficultyOk, modeOk, picksConflict, teamForSeat } from './coop-game-lobby.js';
const zero = Object.freeze({x:0,y:0});
const anchor = (e, team) => e.team === team || e.visibleTo?.[team] === true && !(e.invisibleTimer > 0);
const entityFields = ('id type team heroId variant name role lane tier color x y radius hp maxHp mp maxMp facing alive moving visible visibleTo protected inBush ' +
  'isPlayer level xp xpToNext gold goldEarned kills deaths assists cs items cooldowns skillLevels flashCooldown healCooldown recallCooldown recallTimer respawnTimer ' +
  'autoBuy ad ap armor mr speed attackSpeed range attackFlash attackTimer lastHitTime invulnerableTimer invisibleTimer stunTimer slowTimer airborneTimer shield '+
  'crit critDamage lifesteal tenacity penetration magicPen cooldownReduction hpRegen mpRegen _teleportedAt _castAt _spinUntil _castingUntil _shieldSlowUntil _passiveUntil _passiveHits _passiveStacks _empoweredUntil _critUntil').split(' ');
const publicScoreFields = 'kills deaths assists cs goldEarned'.split(' ');
const resultFields = [...publicScoreFields, 'items', 'gold', 'heroDamage', 'damageTaken', 'structureDamage'];
const itemIds = new Set(ITEMS.map(x=>x.id));
const labelSet = new Set(HEROES.map(x=>x.id));
const boundedNum = (n, margin) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= MAP.bound + margin;
const worldNum = n => boundedNum(n, 2);
// Touch auto-aim uses an 8-unit point along facing, including at an outer
// fountain. The authoritative World still limits range to the chosen skill.
const skillAimNum = n => boundedNum(n, 8);
const coordinate = value => Math.round(value * 1000) / 1000;
const short = (v, names) => {
  const out = {};
  for (const k of names) if (v[k] !== undefined) out[k] = v[k];
  return out;
};
function sanitize(cmd) {
  if (!cmd || typeof cmd !== 'object') return null;
  const {type, x, y, slot, itemId, targetId, enabled} = cmd;
  if (type === 'joystick' && Number.isFinite(x) && Number.isFinite(y) && Math.abs(x)<=1 && Math.abs(y)<=1) return {type,x,y};
  if (type === 'purchase' && itemIds.has(itemId)) return {type,itemId};
  if (type === 'sell' && Number.isInteger(slot) && slot>=0 && slot<6) return {type,slot};
  if (type === 'autoBuy' && typeof enabled==='boolean') return {type,enabled};
  if (type === 'attack' && (targetId == null || Number.isSafeInteger(targetId) && targetId>0)) return {type,targetId};
  if (['stop','heal','recall'].includes(type)) return {type};
  if (type==='move' && worldNum(x) && worldNum(y)) return {type,x,y};
  if (type==='flash' && ((x==null && y==null) || worldNum(x)&&worldNum(y))) return {type,x,y};
  if (type==='cast' && Number.isInteger(slot) && slot>=0 && slot<3 &&
      ((x==null && y==null) || skillAimNum(x)&&skillAimNum(y))) return {type,slot,x,y};
  return null;
}
const eventFields = 'id type text team time key itemId reason auto unitId amount x y isPlayer killerId victimId assists streak firstBlood winner objective lane tier heroId viewSeatId'.split(' ');
const fxFields = 'id kind x y fromX fromY toX toY endX endY team life maxLife radius color sourceId targetId heroId createdAt crit critical dtype damageType followId text amount slot type angle deg rotation alpha width height spellKey vfx unitId facing startX startY speed dashSpeed critWindow delay telegraph zone wave tickIdx bladeIdx vanish'.split(' ');
export function makeHostGame({seed=1122,hostHero,guestHero,mode='coop',difficulty=DEFAULT_GAME_DIFFICULTY,hostAutoBuy=false,guestAutoBuy=false}={}) {
  if (!modeOk(mode)) throw RangeError('未知房间模式');
  if (!labelSet.has(hostHero)||!labelSet.has(guestHero)) throw RangeError('未知英雄');
  if (picksConflict(mode,hostHero,guestHero)) throw RangeError('同队需要两位不同的英雄');
  if (!gameDifficultyOk(difficulty)) throw RangeError('未知人机难度');
  const world = new World({seed,heroId:hostHero,difficulty,autoBuy:true});
  // Both teams' AI in a two-player match share the room's tier, including
  // team strategy and each bot's decisions. Single-player handicaps stay in World.
  world._botDifficulty = () => difficulty;
  const owner = world.player, guestTeam=teamForSeat(mode,'guest');
  const companion = world.entities.find(e=>e.type==='hero'&&e.team===guestTeam&&e.heroId===guestHero);
  companion.isPlayer = true;
  owner.isHuman = companion.isHuman = true;
  owner.autoBuy = hostAutoBuy === true;
  companion.autoBuy = guestAutoBuy === true;
  const state = Object.fromEntries(Object.keys({host:0,guest:0}).map(k=>[k,{seen:0,joystick:zero,stickSeq:0,steppedStickSeq:0,age:0,queue:[],applied:null,locomotionOrder:null}]));
  const baseTickHero=world._tickHero.bind(world);
  const privateTypes=new Set(['purchase','sell','reject','respawn','recall']);
  const baseEvent=world._event.bind(world);
  let eventActor=null;
  world._event=(type,text,team,extra={})=>baseEvent(type,text,team,
    eventActor?.isPlayer&&privateTypes.has(type)?{...extra,viewSeatId:eventActor.id}:extra);
  world._tickHero=(entity,dt)=>{
    const old=world.input, prevActor=eventActor;
    eventActor=entity;
    world.input=entity===owner?state.host.joystick:entity===companion?state.guest.joystick:zero;
    try { return baseTickHero(entity,dt); } finally { world.input=old; eventActor=prevActor; }
  };
  let tick=0;
  function enqueue(seat,p) {
    if (!(seat==='host'||seat==='guest') || world.winner) return false;
    const s=state[seat], c=sanitize(p?.command);
    if (!c||!Number.isSafeInteger(p.seq)||p.seq<=s.seen||!Number.isSafeInteger(p.tick)||p.tick<tick-90||p.tick>tick+4) return false;
    if(c.type!=='joystick'&&s.queue.length>=16)return false;
    s.seen=p.seq;
    if(c.type==='joystick'){s.joystick={x:c.x,y:c.y};s.stickSeq=p.seq;s.age=tick;}
    else s.queue.push({seq:p.seq,c});
    return true;
  }
  function step() {
    if(world.winner)return false;
    ++tick;
    for(const [seat,actor] of [['host',owner],['guest',companion]]){
      const s=state[seat];
      if(tick-s.age>25)s.joystick=zero;
      const next=s.queue.shift();
      if(!next)continue;
      const c=next.c;
      const target=c.targetId&&world.getEntity(c.targetId);
      let result={ok:false};
      if(c.type!=='attack'||!c.targetId||(target&&target.team!==actor.team&&anchor(target,actor.team))){
        world.player=actor;world.input=s.joystick;world._coopAim=true;eventActor=actor;
        try {result=world.command(c);} finally {world.player=owner;world.input=zero;world._coopAim=false;eventActor=null;}
      }
      s.applied={type:c.type,seq:next.seq,tick,ok:!!result.ok,actorId:actor.id};
      if (result.ok && ['move','stop','attack','recall','cast','flash'].includes(c.type)) s.locomotionOrder=c.type;
    }
    world.step(1/30);
    state.guest.steppedStickSeq=state.guest.stickSeq;
    return true;
  }
  function snapshot(seat='guest') {
    const viewer=seat==='host'?owner:companion, team=viewer.team;
    const entities=world.entities.filter(e=>anchor(e,team)||e.type==='hero'||e.type==='core'||e.type==='tower').map(e=>{
      if(!anchor(e,team)) {
        const fixed=e.type==='tower'||e.type==='core';
        return {...short(e, 'id type heroId team name role tier lane radius maxHp maxMp color level'.split(' ')),
          x:fixed?e.x:0,y:fixed?e.y:0,visible:false,visibleTo:{[team]:false},
          alive:e.alive,hp:fixed?e.hp:0,mp:0,isPlayer:false,isHuman:!!e.isHuman,hidden:true,items:[null,null,null,null,null,null],
          // Keep the same public scoreboard counters on both seats; fog still
          // removes position, current wallet, equipment and live damage data.
          ...(e.type==='hero' ? short(e,world.winner ? resultFields : publicScoreFields) : {})};
      }
      const values=short(e,entityFields);
      values.x=coordinate(e.x);values.y=coordinate(e.y);
      // On the thin client only its own entity is labeled as the local player.
      // The host simulation keeps both actors human-controlled.
      values.isPlayer=e===viewer;values.isHuman=!!e.isHuman;
      if (e.type==='hero' && (e._roll || e._dash || e._leap)) values._motionUnsafe=true;
      if (world.winner && e.type==='hero') Object.assign(values,short(e,resultFields));
      values.visible=true;values.visibleTo={[team]:true};
      return values;
    });
    const visible=new Set(entities.filter(e=>!e.hidden).map(e=>e.id));
    const human = state.guest;
    const waypoint = human.locomotionOrder === 'move' && !companion._attackOrder && !companion._pendingCast &&
      companion.moveTarget && companion._path?.[companion._pathIndex];
    // Compact, additive and seat-private. A received stick is not an ACK
    // until the host has stepped; the discrete queue has its own watermark.
    const motion = seat === 'guest' ? [
      human.steppedStickSeq, human.applied?.seq ?? 0, coordinate(world._moveSpeed(companion)),
      Number(!!(!companion.alive || companion.stunTimer > 0 || companion.airborneTimer > 0 ||
        companion.recallTimer > 0 || companion._castingUntil > world.time || companion._roll ||
        companion._dash || companion._leap || companion._attackOrder || companion._basicWindup)),
      ...(waypoint ? [coordinate(waypoint.x), coordinate(waypoint.y)] : []),
    ] : undefined;
    return JSON.parse(JSON.stringify({motion,tick,time:world.time,winner:world.winner,endTime:world.endTime,
      score:world.score,wave:world.wave,nextWave:world.nextWave,nextWaveIn:world.nextWaveIn,viewId:viewer.id,viewTeam:team,mode,difficulty,
      entities,events:world.events.filter(e=>e.viewSeatId==null||e.viewSeatId===viewer.id).slice(-32).map(e=>{
        const v=short(e,eventFields);
        if (e.team!==team && (!e.unitId||!visible.has(e.unitId))) {delete v.x;delete v.y;}
        return v;
      }),
      effects:world.effects.filter(e=>(e.team===team||e.sourceId&&visible.has(e.sourceId)||e.unitId&&visible.has(e.unitId))&&(!e.followId||visible.has(e.followId)))
        .slice(-100).map(e=>short(e,fxFields)),
      camps:world.camps?.map(e=>short(e,['id','variant','side','x','y','radius','alive','respawnIn']))||[],
      _blessing:world._blessing}));
  }
  return {world,enqueue,step,snapshot,mode,hostId:owner.id,guestId:companion.id,get tick(){return tick;},
    get lastApplied(){return {host:state.host.applied,guest:state.guest.applied};},
    dropGuest(){
      state.guest.joystick=zero;
      state.guest.stickSeq=state.guest.steppedStickSeq;
      state.guest.queue.length=0;
    }};
}
const ticksPerMs = .03;
const minDelay = 4.5, maxDelay = 8, maxExtrap = 2;
const history = limit => {
  const values = new Float64Array(limit);
  let count = 0, next = 0;
  return {
    push(value) { values[next] = value; next = (next+1)%limit; count = Math.min(limit,count+1); },
    reset() { count = next = 0; },
    summary() {
      const sorted = values.slice(0,count).sort(), sample = q => count ? +(sorted[Math.ceil(count*q)-1]).toFixed(2) : null;
      return {count, p50:sample(.5), p95:sample(.95), p99:sample(.99), max:sample(1)};
    },
  };
};
const cap = (x,min,max) => Math.min(max,Math.max(min,x));
const delta = (a,b) => Math.hypot(b.x-a.x,b.y-a.y);
const mix = (a,b,t) => a+(b-a)*t;
const steer = (from,to,d) => {
  const length = delta(from,to);
  if (length <= d) return to;
  const k = d/length;
  return {x:mix(from.x,to.x,k),y:mix(from.y,to.y,k)};
};
const sameMotion = (a,b) => a && b && !a.hidden && !b.hidden && a.alive === b.alive &&
  a._teleportedAt === b._teleportedAt && delta(a,b) <= 4;
const motionHeader = m => Array.isArray(m) && [4,6].includes(m.length) &&
  Number.isSafeInteger(m[0]) && m[0] >= 0 && Number.isSafeInteger(m[1]) && m[1] >= 0 &&
  Number.isFinite(m[2]) && m[2] >= 1.2 && m[2] <= 20 && (m[3] === 0 || m[3] === 1) &&
  (m.length === 4 || worldNum(m[4]) && worldNum(m[5]));

export function makeGuestGame({mode='coop',guestHero,legacy=false,difficulty=DEFAULT_GAME_DIFFICULTY}={}) {
  if (!modeOk(mode)) throw RangeError('未知房间模式');
  if (!gameDifficultyOk(difficulty)) throw RangeError('未知人机难度');
  const team=teamForSeat(mode,'guest');
  const world={entities:[],events:[],effects:[],hitShakes:[],camps:[],alerts:[],paused:false,input:zero,
    options:{difficulty},_pending:[],_zones:[],getEntity(id){return this.entities.find(e=>e.id===id);}};
  let samples=[], render=-1, viewId, lastTick=-1, now=0, lastArrival=null, lastDraw=null, lastDrawTick=null;
  let clock=null, delay=minDelay, jitter=0;
  const arrivals=history(128), jitterHistory=history(128), frames=history(240), corrections=history(128);
  const counts={snapshots:0, missingPublishTicks:0, playbackFrames:0, underrunFrames:0, cappedFrames:0,
    bufferOverruns:0, resets:0, longDrawGaps:0, predictedFrames:0, hardCorrections:0, unchangedDraws:0};
  let motion, actor, buildings=[], visibleBodies=[], pose, stick=zero, stickSeq=0, order, predictionStart=0, stickPendingAt=0;
  const clearIntent=()=>{ pose=undefined; stick=zero; stickSeq=0; order=undefined; };
  const at = ms => Number.isFinite(ms) ? (now=Math.max(now,ms)) : now;

  // Used on a connection epoch change. Keep event de-duplication and the
  // last accepted host tick, but never carry buffered poses or held inputs.
  function resetPlayback() {
    samples=[]; clock=null; delay=minDelay; jitter=0;
    lastArrival=null; lastDraw=null; lastDrawTick=null;
    motion=undefined; actor=undefined; clearIntent(); counts.resets++;
  }
  function noteDraw(ms) {
    if (!Number.isFinite(ms)) return;
    if (lastDraw !== null && ms > lastDraw) {
      const gap=ms-lastDraw;
      if (gap <= 5000) frames.push(gap);
      else counts.longDrawGaps++;
    }
    lastDraw=ms;
    if (lastDrawTick === render) counts.unchangedDraws++;
    lastDrawTick=render;
  }
  function localInput(packet, ms) {
    at(ms);
    if (!motion || !actor?.alive || world.winner || !Number.isSafeInteger(packet?.seq)) return;
    const c = sanitize(packet.command);
    if (!c) return;
    if (c.type === 'joystick') {
      if (stickSeq<=motion[0] || delta(stick,c)>.05) stickPendingAt=now;
      if (delta(stick,c) > .05) predictionStart=now;
      if (Math.hypot(c.x,c.y) > .05 && order && ['move','stop'].includes(order.type)) order=undefined;
      stick={x:c.x,y:c.y};
      stickSeq=packet.seq;
    } else if (['move','stop','attack','cast','flash','recall'].includes(c.type)) {
      order={...c,seq:packet.seq,at:now};
      if (c.type === 'move') predictionStart=now;
      if (c.type !== 'move' && c.type !== 'stop') pose=undefined;
    }
  }
  // Suppress local prediction for ambiguous combat or explicit movement
  // discontinuities. The host alone owns attack/chase, skills, and teleports.
  function predict(out, dt, newest) {
    if (!motion || !actor?.alive || newest.winner || motion[3] || now-newest.at > 260 ||
        order && !['move','stop'].includes(order.type) && order.seq > motion[1] && now-order.at < 350) {
      pose=undefined;
      return out;
    }
    const pendingStick=stickSeq>motion[0], pendingOrder=order && order.seq>motion[1];
    if (pendingStick && now-stickPendingAt>450) { pose=undefined; return out; }
    const stickHeld=Math.hypot(stick.x,stick.y)>.05;
    const waypoint=motion.length===6 ? {x:motion[4],y:motion[5]} : null;
    const move=pendingOrder && order.type==='move' && now-order.at < 260 ? order : null;
    const direction=stickHeld ? {x:actor.x+stick.x/Math.hypot(stick.x,stick.y)*5,
      y:actor.y+stick.y/Math.hypot(stick.x,stick.y)*5} :
      pendingOrder ? move : pendingStick ? null : waypoint;
    // With no movement request, or if an old host has no ACK, retain ordinary
    // interpolation unless finishing reconciliation from an existing pose.
    if (!direction && !pendingStick && !pendingOrder &&
        (!pose || delta(pose,actor)<.025 && delta(out,actor)<.05)) {
      pose=undefined;
      return out;
    }
    const radius=motion[2]*.125, age=Math.max(0,now-newest.at)/1000;
    const movementAge=cap((now-predictionStart)/1000,0,.125);
    const lead=direction ? Math.min(.125, movementAge, age+((pendingStick||pendingOrder) ? .015 : .045)) : 0;
    const candidate=direction ? steer(actor,direction,motion[2]*lead) : actor;
    const clear=(a,b)=>delta(a,b)<.001 || coopDisplayPathClear(actor,a,b,buildings,visibleBodies);
    const target=clear(actor,candidate) ? candidate : actor;
    if (!pose) {
      const initial=delta(out,actor)<=1.4 && clear(actor,out) ? out : actor;
      pose={x:initial.x,y:initial.y,facing:initial.facing};
    }
    let error=delta(pose,target);
    if (error>1.4 || !clear(actor,pose)) {
      if (error>.01) counts.hardCorrections++;
      pose={x:actor.x,y:actor.y,facing:actor.facing};
      error=delta(pose,target);
    }
    if (dt > 0) {
      // Integrate ordinary local motion first; use a bounded, time-normalized
      // correction toward the new host anchor + short current-input lead.
      const old=pose;
      const aim=stickHeld ? {x:old.x+stick.x*5,y:old.y+stick.y*5} : direction;
      const walked=aim ? steer(old,aim,motion[2]*dt) : old;
      const free=delta(actor,walked) <= radius+.001 && clear(old,walked) ? walked : old;
      const corrected=steer(free,target,Math.min(delta(free,target),2.5*dt,delta(free,target)*(1-Math.exp(-dt/.075))));
      const next=clear(free,corrected) ? corrected : free;
      const moved=delta(old,next);
      const walkedDistance=delta(old,free);
      pose={x:next.x,y:next.y,facing:walkedDistance>.001?Math.atan2(free.y-old.y,free.x-old.x):old.facing,
        moving:!!direction && moved>.001};
      counts.predictedFrames++;
      corrections.push(error);
    }
    return {...out,x:pose.x,y:pose.y,facing:pose.facing,moving:pose.moving??false};
  }
  function paint(dt) {
    if (!samples.length) return;
    const newest=samples.at(-1);
    // Project the local render cursor between snapshots. Extrapolation uses
    // the newest pair, never an older segment or an unbounded velocity guess.
    const i=samples.findIndex(s=>s.value.tick>=render);
    const b=i<0?newest:samples[i], a=i<0?samples[Math.max(0,samples.length-2)]:samples[Math.max(0,i-1)];
    const span=b.value.tick-a.value.tick;
    const ratio=span ? (render-a.value.tick)/span : 1;
    Object.assign(world,short(newest.value,['time','wave','nextWave','nextWaveIn','winner','endTime','score','events','effects','camps','_blessing']));
    world.entities=newest.value.entities.map(last=>{
      const x=a.byId.get(last.id),y=b.byId.get(last.id);
      if (!sameMotion(x,y) || !sameMotion(y,last) || newest.value.winner) return last;
      const angle=Math.atan2(Math.sin(y.facing-x.facing),Math.cos(y.facing-x.facing));
      let r=ratio;
      // Never extrapolate our own fallback, buildings, fog/death/teleports,
      // or uncorroborated/fast displacement (dash/knockback).
      if (r>1 && (last.id===viewId || !['hero','minion'].includes(last.type) || !last.alive || !x.moving ||
          !y.moving || x._motionUnsafe || y._motionUnsafe || y.stunTimer>0 || y.airborneTimer>0 || y.recallTimer>0 ||
          y._castingUntil>newest.value.time || span>6 || delta(x,y) > 12*span/30 || Math.abs(angle)>.8)) r=1;
      const to={x:mix(x.x,y.x,r),y:mix(x.y,y.y,r)};
      if (r>1 && !coopDisplayPathClear(last,y,to,buildings)) return y;
      return {...last,...to,facing:Number.isFinite(angle)?x.facing+Math.min(r,1)*angle:last.facing};
    });
    const player=world.entities.findIndex(e=>e.id===viewId);
    world.entities[player]=world.player=predict(world.entities[player],dt,newest);
  }
  function advance(dt=0, ms) {
    const seconds=Number.isFinite(dt)?cap(dt,0,.2):0;
    if (Number.isFinite(ms)) at(ms); else now+=seconds*1000;
    if (!samples.length) return;
    const first=samples[0].value.tick, newest=samples.at(-1).value.tick;
    const elapsed=cap(now-clock.at,0,200);
    const planned=now*ticksPerMs+clock.offset-delay;
    const drift=planned-render;
    let next=render+elapsed*ticksPerMs*cap(1+drift*.16,.65,1.16);
    if (!clock.primed && planned>first) { next=Math.min(next,planned); clock.primed=true; }
    // A short media hiatus can extrapolate two ticks, then holds until new
    // authority. At startup accumulate the desired headroom before advancing.
    if (elapsed>0 && (render>first || planned>first)) {
      counts.playbackFrames++;
      if (next>newest+1e-6) counts.underrunFrames++;
      if (next>newest+maxExtrap+1e-6) counts.cappedFrames++;
    }
    if (render>first || planned>first) render=Math.max(first,render,Math.min(newest+maxExtrap,next));
    clock.at=now;
    paint(Math.min(seconds,.05));
  }
  function accept(s, ms) {
    if (!s || !Number.isSafeInteger(s.tick) || s.tick<0 || !Number.isFinite(s.time) ||
        (s.difficulty === undefined ? difficulty !== DEFAULT_GAME_DIFFICULTY : s.difficulty !== difficulty) ||
        !Number.isSafeInteger(s.viewId) || (viewId!==undefined&&viewId!==s.viewId) ||
        (!(legacy && s.mode==null && s.viewTeam==null) && (s.mode!==mode||s.viewTeam!==team)) ||
        !Array.isArray(s.entities) || !s.entities.some(e=>e?.id===s.viewId&&e.team===team&&
          (!guestHero||e.heroId===guestHero)&&e.type==='hero'&&e.isPlayer&&!e.hidden) || s.tick<=lastTick) return false;
    at(ms);
    const jump=lastTick<0?0:s.tick-lastTick;
    const gap=lastArrival===null?0:now-lastArrival;
    if (lastArrival!==null && gap>0) {
      arrivals.push(gap);
      const variance=Math.abs(gap-jump/ticksPerMs);
      jitterHistory.push(variance);
      jitter+=.2*(variance-jitter);
      counts.missingPublishTicks+=Math.max(0,Math.round(jump/3)-1);
      const wanted=cap(minDelay+1.1*jitter*ticksPerMs + Math.max(0,Math.min(2,jump/3-1)),minDelay,maxDelay);
      delay+=Math.max(-.06,Math.min(.9,wanted-delay));
    }
    if (samples.length && (jump>12 || gap>850)) resetPlayback();
    viewId=s.viewId; lastTick=s.tick; lastArrival=now; counts.snapshots++;
    const byId=new Map(s.entities.map(e=>[e.id,e]));
    const nextActor=byId.get(viewId);
    if ((actor && !sameMotion(actor,nextActor)) || s.winner) clearIntent();
    if (s.motion?.[3]===1) pose=undefined;
    actor=nextActor;
    const validMotion=motionHeader(s.motion) && (!motion || s.motion[0]>=motion[0] && s.motion[1]>=motion[1]);
    if (!validMotion) clearIntent();
    if (validMotion && s.motion[0]>(motion?.[0]??0)) stickPendingAt=now;
    motion=validMotion ? s.motion : undefined;
    buildings=s.entities.filter(e=>e.type==='tower'||e.type==='core');
    visibleBodies=s.entities.filter(e=>!e.hidden&&e.alive&&e.type!=='tower'&&e.type!=='core');
    if (!clock) {
      clock={at:now,offset:s.tick-now*ticksPerMs};
      render=s.tick;
    } else {
      // Local monotonic arrival clock only. A late packet never shifts the
      // cursor back; phase follows normal cadence slowly, with bounded slew.
      const offset=s.tick-now*ticksPerMs;
      const drift=offset-clock.offset;
      clock.offset+=drift>0 ? Math.min(.25,drift*.15) : Math.max(-.08,drift*.035);
    }
    samples.push({value:s,at:now,byId});
    if (samples.length>12) {
      if (render<samples[1].value.tick) counts.bufferOverruns++;
      samples.shift();
    }
    render=Math.max(render,samples[0].value.tick);
    // Do not advance the presentation clock or count a frame from a packet.
    paint(0);
    return true;
  }
  function telemetry() {
    return {...counts,arrivalMs:arrivals.summary(),arrivalJitterMs:jitterHistory.summary(),drawGapMs:frames.summary(),
      correctionWorldUnits:corrections.summary(), targetBufferMs:+(delay/ticksPerMs).toFixed(1),
      bufferedMs:lastTick<0?null:+((lastTick-render)/ticksPerMs).toFixed(1),
      extrapolationTicks:+Math.max(0,render-lastTick).toFixed(3),
      movementAck:motion ? {stick:motion[0],order:motion[1]} : null};
  }
  return {world,accept,advance,localInput,noteDraw,resetPlayback,telemetry,get renderedTick(){return render;}};
}
