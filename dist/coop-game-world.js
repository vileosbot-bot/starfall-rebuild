import { World, HEROES, ITEMS, MAP, coopDisplayPathClear, coopDisplayEscapeOverlap } from './sim.js';
import { DEFAULT_GAME_DIFFICULTY, gameDifficultyOk, modeOk, picksConflict, teamForSeat } from './coop-game-lobby.js';
const zero = Object.freeze({x:0,y:0});
const anchor = (e, team) => e.team === team || e.visibleTo?.[team] === true && !(e.invisibleTimer > 0);
const entityFields = ('id type team heroId variant name role lane tier color x y radius hp maxHp mp maxMp facing alive moving visible visibleTo protected inBush ' +
  'isPlayer level xp xpToNext gold goldEarned kills deaths assists cs items cooldowns skillLevels flashCooldown healCooldown recallCooldown recallTimer respawnTimer ' +
  'autoBuy ad ap armor mr speed attackSpeed range attackFlash attackTimer lastHitTime invulnerableTimer invisibleTimer stunTimer slowTimer airborneTimer shield '+
  'crit critDamage lifesteal tenacity penetration magicPen cooldownReduction hpRegen mpRegen _teleportedAt _castAt _spinUntil _castingUntil _shieldSlowUntil _passiveUntil _passiveHits _passiveStacks _empoweredUntil _critUntil').split(' ');
const hiddenEntityFields = 'id type heroId team name role tier lane radius maxHp maxMp color level'.split(' ');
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

// Presentation-only combat journal. Times are simulation seconds; only a
// real World resolution can set release/cancel or emit a damage confirmation.
const attackHistoryTime=.85;
// Keep each original contact-to-end curve before a queued catch-up action.
const attackTail=e=>.42*(1-(e.type==='hero' ?
  (e.heroId==='marksman'?.4+(.35-.30)*.6/.7+1e-8:e.heroId==='mage'?.4+(.38-.30)*.6/.7:.55) :
  e.variant==='star_colossus'?.366:e.variant==='melee'||e.variant==='super'?.38:.5));
const actorVisible=(e,team)=>!!e && anchor(e,team);
const visionBits=e=>Number(actorVisible(e,'blue'))+2*Number(actorVisible(e,'red'));
const attackShape=(e,team)=>!!e && !e.hidden &&
  (e.team===team || e.visibleTo?.[team]!==false && !(e.invisibleTimer>0));
const attacksAllowed=new Set(['hero','minion','monster']);
function makeHostAttackJournal(world) {
  const bySeq=new Map();
  let seq=0;
  const trim=()=>{
    for(const [key,row] of bySeq) {
      // A ranged hit may be later than the windup/release replay window.
      const keep=row.ranged&&row.kind===1&&!row.hit ? 2 : attackHistoryTime;
      if(world.time-Math.max(row.start,row.resolved,row.hit)>keep) bySeq.delete(key);
    }
  };
  world._recordCoopBasic=(phase,source,target,value)=>{
    if(phase==='start') {
      trim();
      bySeq.set(++seq,{actor:source.id,target:target.id,start:world.time,due:value,kind:0,resolved:0,
        facing:source.facing,hit:0,sourceVision:visionBits(source),targetVision:visionBits(target),ranged:source.range>3});
      return seq;
    }
    const row=bySeq.get(value);
    if(!row || row.actor!==source.id) return;
    row.targetVision &= visionBits(target);
    if(phase==='hit') {
      if(row.kind===1) row.hit=world.time;
    } else {
      row.kind=phase==='release'?1:2;
      row.resolved=world.time;
      row.facing=source.facing;
    }
  };
  return (team,visible)=>{
    trim();
    const bit=team==='blue'?1:2, result=[];
    for(const [key,row] of bySeq) {
      // Visibility is monotonic per action. Re-entry can show a fresh
      // attack, not an old target or older facing that was hidden in between.
      if(!visible.has(row.actor)) row.sourceVision &= ~bit;
      if(!visible.has(row.target)) row.targetVision &= ~bit;
      if(!(row.sourceVision&bit)) continue;
      const target=row.targetVision&bit ? row.target : 0;
      const facing=target ? row.facing : world.getEntity(row.actor)?.facing ?? 0;
      result.push([row.actor,key,coordinate(row.start),coordinate(row.due),row.kind,coordinate(row.resolved),
        coordinate(facing),target,target ? coordinate(row.hit) : 0]);
    }
    return result;
  };
}
const legalAtkId=id=>Number.isSafeInteger(id)&&id>0;
function validAttackRow(row,time) {
  if(!Array.isArray(row)||row.length!==9||
     !legalAtkId(row[0])||!legalAtkId(row[1])||
     ![row[2],row[3],row[5],row[6],row[8]].every(Number.isFinite)||
     ![0,1,2].includes(row[4])||!(row[7]===0||legalAtkId(row[7]))) return false;
  const [,,start,due,kind,resolved,facing,,hit]=row;
  return start>=0&&start<=time+.002&&due>start&&due<=start+.8&&Math.abs(facing)<=3.142&&
    (kind!==0 ? resolved>=start&&resolved<=time+.002 : resolved===0)&&
    (hit===0||kind===1&&row[7]!==0&&hit>=resolved&&hit<=time+.002);
}
function makeGuestAttackPlayback(team) {
  // A short authority gap can deliver a completed windup late. Schedule a
  // full windup from its first presentation opportunity, never fake a release.
  const states=new Map(), hiddenAt=new Map(), cues=[];
  let active=false, cutoff=null;
  function reset() {
    states.clear(); hiddenAt.clear(); cues.length=0; cutoff=null;
  }
  function accept(snapshot,byId) {
    if(!Array.isArray(snapshot.attacks)) {reset(); active=false; return;}
    active=true;
    cutoff??=snapshot.time;
    // Drop both progress and spatial cues as soon as authority hides a source.
    for(const [id] of states) {
      const e=byId.get(id);
      if(!attackShape(e,team)||!e.alive) {states.delete(id);hiddenAt.set(id,snapshot.time);}
    }
    for(const [id,at] of hiddenAt) if(snapshot.time-at>attackHistoryTime*3) hiddenAt.delete(id);
    for(const e of byId.values()) if(attacksAllowed.has(e.type)&&(!attackShape(e,team)||!e.alive)) hiddenAt.set(e.id,snapshot.time);
    for(const row of snapshot.attacks) {
      if(!validAttackRow(row,snapshot.time)) continue;
      const [id,seq,start,due,kind,resolved,facing,rawTarget,hit]=row;
      const e=byId.get(id);
      if(!attackShape(e,team)||!e.alive||!attacksAllowed.has(e.type)||
         start<Math.max(cutoff,hiddenAt.get(id)??0)-.002) continue;
      let state=states.get(id);
      if(!state) {state={items:new Map(),queue:[],oldSeq:0};states.set(id,state);}
      const target=rawTarget!==id&&attackShape(byId.get(rawTarget),team)&&byId.get(rawTarget).team!==e.team?rawTarget:0;
      const existing=state.items.get(seq);
      if(!existing) {
        if(seq<=state.oldSeq||snapshot.time-start>attackHistoryTime) continue;
        const item={seq,start,due,kind,resolved,facing,target,hit:target?hit:0,
          playAt:null,finished:false,releaseSent:false,hitSent:false};
        state.items.set(seq,item);
        // Build the ordered list at packet acceptance, not in every draw for
        // every attacking minion. Recovered history can insert an older seq.
        let index=state.queue.length;
        while(index>0 && state.queue[index-1].seq>seq) index--;
        state.queue.splice(index,0,item);
      } else if(existing.start===start && existing.due===due &&
                (existing.kind===0||existing.kind===kind&&existing.resolved===resolved)) {
        Object.assign(existing,{kind,resolved,facing,target,hit:target?hit:0});
      }
    }
    // Strip any queued impact if its lawful target is no longer public.
    for(let i=cues.length-1;i>=0;--i) {
      const cue=cues[i];
      if(!attackShape(byId.get(cue.sourceId),team)||
          cue.phase==='hit'&&!attackShape(byId.get(cue.targetId),team)) cues.splice(i,1);
    }
  }
  function rebase(seconds) {
    // The receiver may re-anchor its sampler without reconnecting. Preserve
    // recent actions and compensate for the cursor's jump exactly once.
    for(const state of states.values()) for(const item of state.items.values()) {
      if(item.playAt!==null) item.playAt+=seconds;
    }
  }
  function project(e,time,authority, canStart) {
    if(!active||!attacksAllowed.has(e.type)) return e;
    const state=states.get(e.id);
    let pose=null;
    if(state && attackShape(e,team)&&e.alive) {
      for(let i=0;i<state.queue.length;i++) {
        const item=state.queue[i];
        if(item.finished && authority-item.start>attackHistoryTime*3) {
          state.oldSeq=Math.max(state.oldSeq,item.seq);
          state.items.delete(item.seq);
          state.queue.splice(i--,1);
          continue;
        }
        if(item.playAt===null) {
          if(!canStart||pose||time<item.start||item.finished) continue;
          // Do not restart a pending action from before reconnect/visibility.
          item.playAt=time;
          cues.push({sourceId:e.id,seq:item.seq,phase:'start'});
        }
        const offset=item.playAt-item.start;
        const resolvedAt=item.kind ? item.resolved+offset : Infinity;
        if(time>=resolvedAt && item.kind===1&&!item.releaseSent) {
          item.releaseSent=true;
          cues.push({sourceId:e.id,seq:item.seq,phase:'release'});
        }
        if(item.releaseSent && item.target && item.hit>0 && time>=item.hit+offset&&!item.hitSent) {
          item.hitSent=true;
          cues.push({sourceId:e.id,targetId:item.target,seq:item.seq,phase:'hit'});
        }
        if(item.finished) continue;
        if(item.kind===2&&time>=resolvedAt ||
           item.kind===0&&authority-item.due>attackHistoryTime ||
           item.kind===1&&time-resolvedAt>=attackTail(e)) {
          item.finished=true;
          continue;
        }
        if(pose) continue;
        pose={seq:item.seq,follow:item.kind===1&&time>=resolvedAt,
          progress:time>=resolvedAt ? time-resolvedAt :
            Math.min(.99998,Math.max(0,(time-item.playAt)/Math.max(.03,
              (item.kind===1?item.resolved:item.due)-item.start))), facing:item.facing};
      }
    }
    // Accepted snapshots already mark replicated actors idle; only an active
    // windup needs a new presentation object. Legacy snapshots are unmarked.
    return pose ? {...e,_coopBasicAttack:pose,facing:pose.facing} : e;
  }
  return {reset,accept,rebase,project,drain:()=>cues.splice(0)};
}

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
const fxFields = 'id kind x y fromX fromY toX toY endX endY team life maxLife radius color sourceId targetId atkSeq heroId createdAt crit critical dtype damageType followId text amount slot type angle deg rotation alpha width height spellKey vfx unitId facing startX startY speed dashSpeed critWindow delay telegraph zone wave tickIdx bladeIdx vanish'.split(' ');
export function makeHostGame({seed=1122,hostHero,guestHero,mode='coop',difficulty=DEFAULT_GAME_DIFFICULTY,hostAutoBuy=false,guestAutoBuy=false}={}) {
  if (!modeOk(mode)) throw RangeError('未知房间模式');
  if (!labelSet.has(hostHero)||!labelSet.has(guestHero)) throw RangeError('未知英雄');
  if (picksConflict(mode,hostHero,guestHero)) throw RangeError('同队需要两位不同的英雄');
  if (!gameDifficultyOk(difficulty)) throw RangeError('未知人机难度');
  const world = new World({seed,heroId:hostHero,difficulty,autoBuy:true});
  const snapshotAttacks = makeHostAttackJournal(world);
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
        return {...short(e, hiddenEntityFields),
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
    const attacks=snapshotAttacks(team,visible);
    return structuredClone({...(motion===undefined?{}:{motion}),attacks,tick,time:world.time,winner:world.winner,endTime:world.endTime,
      score:world.score,wave:world.wave,nextWave:world.nextWave,nextWaveIn:world.nextWaveIn,viewId:viewer.id,viewTeam:team,mode,difficulty,
      entities,events:world.events.filter(e=>e.viewSeatId==null||e.viewSeatId===viewer.id).slice(-32).map(e=>{
        const v=short(e,eventFields);
        if (e.team!==team && (!e.unitId||!visible.has(e.unitId))) {delete v.x;delete v.y;}
        return v;
      }),
      effects:world.effects.filter(e=>(e.team===team||e.sourceId&&visible.has(e.sourceId)||e.unitId&&visible.has(e.unitId))&&(!e.followId||visible.has(e.followId))&&
        (e.atkSeq===undefined||visible.has(e.sourceId)&&visible.has(e.targetId)))
        .slice(-100).map(e=>short(e,fxFields)),
      camps:world.camps?.map(e=>short(e,['id','variant','side','x','y','radius','alive','respawnIn']))||[],
      _blessing:world._blessing});
  }
  // Preserve the applied command/sequence ledger and simulation state. Only
  // unconsumed commands and the held stick belong to the lost input epoch.
  function dropSeatInput(s) {
    s.joystick=zero; s.stickSeq=s.steppedStickSeq; s.queue.length=0;
  }
  return {world,enqueue,step,snapshot,mode,hostId:owner.id,guestId:companion.id,get tick(){return tick;},
    get lastApplied(){return {host:state.host.applied,guest:state.guest.applied};},
    dropGuest(){dropSeatInput(state.guest);},
    dropPendingInputs(){dropSeatInput(state.host);dropSeatInput(state.guest);}
  };
}
const ticksPerMs = .03;
const maxDelay = 8, maxExtrap = 2;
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
const sameEpoch = (a,b) => a && b && !a.hidden && !b.hidden && a.alive === b.alive &&
  a.team === b.team && a.type === b.type && a.heroId === b.heroId && a._teleportedAt === b._teleportedAt;
const sameMotion = (a,b) => sameEpoch(a,b) && delta(a,b) <= 4;
const maxRemoteRepair = .12, remoteRepairRate = 6;
const worldFields=['time','wave','nextWave','nextWaveIn','winner','endTime','score','events','effects','camps','_blessing'];
const motionHeader = m => Array.isArray(m) && [4,6].includes(m.length) &&
  Number.isSafeInteger(m[0]) && m[0] >= 0 && Number.isSafeInteger(m[1]) && m[1] >= 0 &&
  Number.isFinite(m[2]) && m[2] >= 1.2 && m[2] <= 20 && (m[3] === 0 || m[3] === 1) &&
  (m.length === 4 || worldNum(m[4]) && worldNum(m[5]));

export function makeGuestGame({mode='coop',guestHero,difficulty=DEFAULT_GAME_DIFFICULTY}={}) {
  if (!modeOk(mode)) throw RangeError('未知房间模式');
  if (!gameDifficultyOk(difficulty)) throw RangeError('未知人机难度');
  const team=teamForSeat(mode,'guest');
  const attacks=makeGuestAttackPlayback(team);
  const world={entities:[],events:[],effects:[],hitShakes:[],camps:[],alerts:[],paused:false,input:zero,
    options:{difficulty},_pending:[],_zones:[],drainCoopAttackCues:attacks.drain,getEntity(id){return this.entities.find(e=>e.id===id);}};
  let samples=[], render=-1, viewId, lastTick=-1, now=0, lastArrival=null, lastDraw=null, lastDrawTick=null;
  let publishEvery=3, minDelay=4.5, clock=null, delay=minDelay, jitter=0;
  const arrivals=history(128), jitterHistory=history(128), frames=history(240), corrections=history(128);
  const remoteSteps=history(240), remoteRepairs=history(240), remoteErrors=history(240), remote=new Map();
  let maxRemoteStep=0, maxRemoteCorrection=0, currentRemoteError=0, maxRemoteError=0;
  const counts={snapshots:0, missingPublishTicks:0, playbackFrames:0, underrunFrames:0, cappedFrames:0,
    bufferOverruns:0, resets:0, longDrawGaps:0, predictedFrames:0, hardCorrections:0, unchangedDraws:0,
    remoteTeleports:0, remoteRespawns:0, remoteReacquired:0, remoteTerrainHolds:0, remoteTerrainDetours:0};
  // Window of receiver-local arrival stamps vs authoritative simulation ticks.
  // A host under renderer pressure may advance well below 30 simulation ticks
  // per wall second. Never run animation ahead simply because its tick quantum
  // is always 1/30s. The network doesn't share a wall clock with this peer.
  const timingSamples=[], horizons=[], quantileScratch=[];
  const ascending=(a,b)=>a-b, maxLookbehindMs=1000*16/30;
  let mediaRate=1, neededTicks=0;
  const clockTick = ms => clock.tick + (ms-clock.anchorAt)*ticksPerMs*mediaRate;
  let motion, actor, buildings=[], visibleBodies=[], pose, stick=zero, stickSeq=0, order, predictionStart=0, stickPendingAt=0;
  const clearIntent=()=>{ pose=undefined; stick=zero; stickSeq=0; order=undefined; };
  const at = ms => Number.isFinite(ms) ? (now=Math.max(now,ms)) : now;

  // Used on a connection epoch change. Keep event de-duplication and the
  // last accepted host tick, but never carry buffered poses or held inputs.
  function resetPlayback(attackClockShift=null, keepRemote=false) {
    samples=[]; clock=null; jitter=0;
    timingSamples.length=0; horizons.length=0; neededTicks=0;
    if (!keepRemote) mediaRate=1;
    delay=Math.min(minDelay,maxLookbehindMs*ticksPerMs*mediaRate);
    if(Number.isFinite(attackClockShift)) attacks.rebase(attackClockShift);
    else {
      attacks.reset();
      if(!keepRemote) remote.clear();
      world.entities=world.entities.map(e=>e._coopBasicAttack?{...e,_coopBasicAttack:null}:e);
      world.player=world.entities.find(e=>e.id===viewId);
    }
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
  function rememberRemote(track,next,tick) {
    if (!next.hidden && next.alive &&
        (!track.trail.length || delta(track.trail.at(-1),next)>.025)) {
      // Keep a bounded trace of already visible waypoints independent of the
      // interpolation ring; a brief correction can cross several brackets.
      track.trail.push({x:next.x,y:next.y,tick});
      if(track.trail.length>36) track.trail.shift();
    }
  }
  function updateRemote(byId,tick) {
    for (const [id,track] of remote) {
      const next=byId.get(id);
      if (!next || id===viewId || next.type!=='hero') { remote.delete(id); continue; }
      // Do not preserve any spatial state through fog, death, a real blink/
      // recall, or a new actor incarnation. No interpolation through them.
      if (!sameEpoch(track.last,next)) {
        if (track.last.hidden && !next.hidden) counts.remoteReacquired++;
        else if (!track.last.alive && next.alive && !next.hidden) counts.remoteRespawns++;
        else if (!track.last.hidden && !next.hidden && track.last._teleportedAt!==next._teleportedAt) counts.remoteTeleports++;
        track.since=tick; track.trailProgress=tick; track.detourSide=0;
        track.pose=next.hidden || !next.alive ? null : next;
        track.trail.length=0;
      }
      rememberRemote(track,next,tick);
      track.last=next;
    }
    for (const e of byId.values()) if (e.type==='hero' && e.id!==viewId && !remote.has(e.id)) {
      const track={last:e,since:tick,pose:e.hidden || !e.alive ? null : e,trail:[],trailProgress:tick,detourSide:0};
      rememberRemote(track,e,tick);
      remote.set(e.id,track);
    }
  }
  function detourRemote(last,track,from,target,budget) {
    const d=delta(from,target), len=Math.min(budget,d);
    if(len<.015 || d<.08) return from;
    const aim=Math.atan2(target.y-from.y,target.x-from.x);
    // Visual-only recovery around static obstacles. Preserve the chosen side
    // for the episode to prevent alternating between two tangent directions.
    const turn=track.detourSide ? [track.detourSide] : [1,-1];
    for(const offset of [Math.PI/8,Math.PI/4,Math.PI*3/8,Math.PI/2,Math.PI*5/8,Math.PI*3/4]) {
      for(const side of turn) {
        const angle=aim+offset*side;
        const point={x:from.x+len*Math.cos(angle),y:from.y+len*Math.sin(angle)};
        if (!coopDisplayPathClear(last,from,point,buildings)) continue;
        track.detourSide=side;
        return point;
      }
    }
    return from;
  }
  function paint(dt) {
    if (!samples.length) return;
    const newest=samples.at(-1);
    // Independent motion timeline; a large distance from the delayed bracket
    // to the latest authority is not a teleport. Only authoritative phase,
    // visibility, and incarnation changes invalidate the remote interval.
    const i=samples.findIndex(s=>s.value.tick>=render);
    const b=i<0?newest:samples[i], a=i<0?samples[Math.max(0,samples.length-2)]:samples[Math.max(0,i-1)];
    const span=b.value.tick-a.value.tick;
    const ratio=span ? (render-a.value.tick)/span : 1;
    world.presentationTime=render/30;
    let largestStep=0, largestRepair=0, largestError=0, remoteDrawn=false;
    world.entities=newest.value.entities.map(last=>{
      const x=a.byId.get(last.id),y=b.byId.get(last.id),own=last.id===viewId;
      const track=remote.get(last.id);
      let position=last, facing=last.facing, travelSpeed=0;
      const interpolates=!newest.value.winner && (track ?
        a.value.tick>=track.since && sameEpoch(x,y) && sameEpoch(y,last) :
        sameMotion(x,y) && sameMotion(y,last));
      if (interpolates) {
        const angle=Math.atan2(Math.sin(y.facing-x.facing),Math.cos(y.facing-x.facing));
        const distance=delta(x,y);
        let r=ratio;
        // Prediction never creates a blink or bypasses terrain/visible bodies.
        const extrapUnsafe=r>1 && (!['hero','minion'].includes(last.type) || !last.alive || !x.moving ||
          !y.moving || x._motionUnsafe || y._motionUnsafe || y.stunTimer>0 || y.airborneTimer>0 || y.recallTimer>0 ||
          y._castingUntil>newest.value.time || span>6 || distance>12*span/30 || Math.abs(angle)>.8 ||
          (own && (!motion || order?.type==='stop' || order && ['cast','flash','recall'].includes(order.type) && order.seq>motion[1] ||
            stickSeq>motion[0] && Math.hypot(stick.x,stick.y)<=.05)));
        if (extrapUnsafe) r=1;
        const to={x:mix(x.x,y.x,r),y:mix(x.y,y.y,r)};
        if (r>1 && !coopDisplayPathClear(last,y,to,buildings,own?visibleBodies:undefined)) {
          position=y; facing=y.facing;
        } else {
          position=to; facing=Number.isFinite(angle)?x.facing+Math.min(r,1)*angle:last.facing;
          // Motion budget is measured from the actual visible bracket, not a
          // large stale-authority distance. Exclude immobilized or held draws.
          const speedLimit=x._motionUnsafe||y._motionUnsafe ? 30 : 12;
          if (r<1 || ratio<=1 || !extrapUnsafe) travelSpeed=span ? Math.min(speedLimit,distance*30/span) : 0;
        }
      } else if(track && track.since>render && track.pose && !last.hidden && last.alive) {
        // Immediately show the first *visible* sample but hold it until the
        // delayed cursor enters this incarnation; never sample before fog.
        position=track.pose; facing=track.pose.facing;
      }
      if (track?.pose && !last.hidden && last.alive && !newest.value.winner) {
        const previous=track.pose;
        const error=delta(previous,position);
        // No correction on packet callbacks. During the next draws carry
        // ordinary velocity + at most 0.12u correction in addition; a large
        // error converges over multiple frames instead of a fake blink.
        const travelBudget=Math.min(.32,travelSpeed*dt);
        // Keep C's velocity, time base, extrapolation and playback budgets.
        // Only trim the repair slice when the total ordinary step would exceed .420.
        const repairBudget=Math.min(maxRemoteRepair,remoteRepairRate*dt,.420-travelBudget);
        let next=error>1e-6 && dt>0 ? steer(previous,position,travelBudget+repairBudget) : previous;
        // Validate all ordinary projected motion, even a sub-unit corner
        // stitch. An authoritative roll/dash/leap uses its own motion rules.
        if (next!==previous && !last._motionUnsafe && !coopDisplayPathClear(last,previous,next,buildings)) {
          // Recover along a previously observed point if a diagonal
          // correction would cut a wall. Prefer a hold over guessing a route.
          next=previous;
          let checks=0;
          for(let i=0;i<track.trail.length && checks<8;i++) {
            const anchor=track.trail[i];
            if(anchor.tick>render) break;
            if(anchor.tick<=track.trailProgress) continue;
            if(delta(previous,anchor)<.065){track.trailProgress=anchor.tick;continue;}
            checks++;
            // Validate the full waypoint segment, not just its first pixels.
            // This can follow a visible bend even when its first leg isn't
            // directly closer to the far side of the obstacle.
            if(coopDisplayPathClear(last,previous,anchor,buildings)) {
              next=steer(previous,anchor,travelBudget+repairBudget);
              if(delta(next,anchor)<.065) track.trailProgress=anchor.tick;
              if(i)track.trail.splice(0,i);
              break;
            }
          }
          if (next===previous) {
            // A real authority pose can start inside the conservative margin
            // (e.g. after a shove). Move only outward in that case; otherwise
            // don't fabricate a path across a wall after missing packets.
            next=coopDisplayEscapeOverlap(last,previous,position,travelBudget+repairBudget,buildings)??previous;
            if(next===previous) {
              next=detourRemote(last,track,previous,position,travelBudget+repairBudget);
              if(next===previous) counts.remoteTerrainHolds++;
              else counts.remoteTerrainDetours++;
            }
          }
        }
        const step=delta(previous,next), repair=Math.max(0,step-travelBudget);
        if(dt>0) {
          // Prune only after recovery, and keep the last accepted waypoint
          // before the cursor, so the next corner starts with valid history.
          if(delta(next,position)<.15) {
            track.detourSide=0;
            while(track.trail.length>1&&track.trail[1].tick<=render) track.trail.shift();
            const anchor=track.trail[0];
            if(anchor && anchor.tick<=render && delta(next,anchor)<.22)
              track.trailProgress=Math.max(track.trailProgress,anchor.tick);
          }
          largestStep=Math.max(largestStep,step); largestRepair=Math.max(largestRepair,repair);
          largestError=Math.max(largestError,delta(next,position));
          remoteDrawn=true;
        }
        position=next;
        track.pose=next;
      }
      let display=position.x===last.x && position.y===last.y && facing===last.facing ? last :
        {...last,x:position.x,y:position.y,facing};
      if(own) display=predict({...display},dt,newest);
      return attacks.project(display,world.presentationTime,newest.value.time,dt>0);
    });
    world.player=world.entities.find(e=>e.id===viewId);
    if(dt>0) currentRemoteError=largestError;
    if(remoteDrawn) {
      remoteSteps.push(largestStep); remoteRepairs.push(largestRepair); remoteErrors.push(largestError);
      maxRemoteError=Math.max(maxRemoteError,largestError);
      maxRemoteStep=Math.max(maxRemoteStep,largestStep); maxRemoteCorrection=Math.max(maxRemoteCorrection,largestRepair);
    }
  }
  function advance(dt=0, ms) {
    const seconds=Number.isFinite(dt)?cap(dt,0,.2):0;
    if (Number.isFinite(ms)) at(ms); else now+=seconds*1000;
    if (!samples.length) return;
    const first=samples[0].value.tick, newest=samples.at(-1).value.tick;
    const wallElapsed=cap(now-clock.at,0,1000), elapsed=Math.min(wallElapsed,200);
    const planned=clockTick(now)-delay;
    const nominal=elapsed*ticksPerMs*mediaRate;
    // Compare at the same instant: comparing against the previous draw time
    // advances an extra fraction of a frame under coarse/variable RAF.
    const drift=planned-(render+nominal);
    let next=render+nominal*cap(1+drift*.16,.5,1.16);
    if (!clock.primed && planned>first) {
      // An unpresented startup batch is not a move that the player saw.
      next=newest-render>delay+6 ? Math.min(newest,planned) : Math.min(next,planned);
      clock.primed=true;
    }
    // A busy tab can receive many snapshots during a long draw. Blindly
    // losing the part above 200ms forever makes a slow host look smooth
    // while the peer is actually showing old attacks seconds later. Locate
    // a lower cursor bound using the *arrival* timeline: packets predating
    // the target headroom plus half a publish interval are stale. This
    // bound can only advance toward already received authority; silence
    // continues down the normal (counted) extrapolate/hold path.
    if (clock.primed && samples.length>1) {
      const rate=ticksPerMs*mediaRate, freshnessMs=Math.min(750,(delay+publishEvery*.5)/rate);
      const cut=now-freshnessMs;
      if (samples[0].at<=cut) {
        let floor=first;
        for (let i=1;i<samples.length;i++) {
          const a=samples[i-1],b=samples[i],ta=a.value.tick,tb=b.value.tick;
          if (b.at<=cut) { floor=tb; continue; }
          floor=ta+(tb-ta)*cap((cut-a.at)/Math.max(.1,b.at-a.at),0,1); break;
        }
        // Spend the elapsed wall budget (not the animation pose delta) to
        // catch up, without a hard seek during an active battle.
        if(floor>next) next=Math.min(floor,render+wallElapsed*rate*1.5);
      }
    }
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
  function accept(s, ms, advertisedCadence) {
    if (!s || !Number.isSafeInteger(s.tick) || s.tick<0 || !Number.isFinite(s.time) ||
        (s.difficulty === undefined ? difficulty !== DEFAULT_GAME_DIFFICULTY : s.difficulty !== difficulty) ||
        !Number.isSafeInteger(s.viewId) || (viewId!==undefined&&viewId!==s.viewId) ||
        (s.mode!==mode||s.viewTeam!==team) ||
        !Array.isArray(s.entities) || !s.entities.some(e=>e?.id===s.viewId&&e.team===team&&
          (!guestHero||e.heroId===guestHero)&&e.type==='hero'&&e.isPlayer&&!e.hidden) || s.tick<=lastTick) return false;
    at(ms);
    // Older envelopes omit this additive hint; retain their 10 Hz baseline.
    if (advertisedCadence===2 || advertisedCadence===3) {
      publishEvery=advertisedCadence;
      minDelay=publishEvery===2 ? 4 : 4.5;
      if (!clock) delay=Math.min(minDelay,maxLookbehindMs*ticksPerMs*mediaRate);
    }
    const jump=lastTick<0?0:s.tick-lastTick;
    // Decode can finish after one or more draws. Keep its callback stamp
    // separate from the monotonic presentation clock advanced by RAF.
    const arrival=Number.isFinite(ms)?Math.max(lastArrival??0,ms):now;
    const gap=lastArrival===null?0:arrival-lastArrival;
    timingSamples.push({tick:s.tick,at:arrival});
    while(timingSamples.length>2 && (timingSamples.length>48 || arrival-timingSamples[1].at>2000))timingSamples.shift();
    const origin=timingSamples[0], windowMs=arrival-origin.at;
    if (windowMs>=520 && timingSamples.length>=4) {
      const width=Math.max(1,Math.floor(timingSamples.length/3));
      let dt=0,ticks=0;
      for(let i=0;i<width;i++) {
        const a=timingSamples[i],b=timingSamples[timingSamples.length-width+i];
        dt+=b.at-a.at;ticks+=b.tick-a.tick;
      }
      const measured=ticks/(dt*ticksPerMs);
      const target=measured>.92 ? 1 : cap(measured,.23,1);
      mediaRate+=cap((target-mediaRate)*.34,-.17,.1);
      // When the longer window already confirms a slow producer, respond
      // sooner to an additional collapse. A single late packet on an
      // otherwise 30 Hz host is not evidence that its simulation slowed.
      if(mediaRate<.8 && gap>350 && jump>0) {
        const recent=jump/(gap*ticksPerMs);
        if(recent<mediaRate*.65)mediaRate=Math.max(.23,recent+(mediaRate-recent)*.35);
      }
    }
    // Estimate authority's presentation phase in receiver-local time.
    // Project the short window to *this arrival* using the measured slope;
    // a forgotten 30Hz phase must not stay several seconds ahead of a 13Hz host.
    quantileScratch.length=timingSamples.length;
    for (let i=0;i<timingSamples.length;i++) {
      const o=timingSamples[i]; quantileScratch[i]=o.tick+(arrival-o.at)*ticksPerMs*mediaRate;
    }
    quantileScratch.sort(ascending);
    const phase=quantileScratch[Math.floor(.8*(quantileScratch.length-1))];
    if (lastArrival!==null && gap>0) {
      arrivals.push(gap);
      const variance=Math.abs(gap-jump/ticksPerMs);
      jitterHistory.push(variance);
      jitter+=.2*(variance-jitter);
      counts.missingPublishTicks+=Math.max(0,Math.round(jump/publishEvery)-1);
      const extra=cap((jitter-70)*.07,0,2.5);
      const ordinary=cap(minDelay+1.4*jitter*ticksPerMs + Math.max(0,Math.min(2,jump/publishEvery-1)),minDelay,maxDelay+extra);
      if (clock && gap<=850) {
        // At arrival, how far past the previous sample would nominal playout
        // have advanced? This includes sparse publication and delivery jitter.
        // Select the upper tail, not the largest single stall. The cap is a
        // deliberate latency budget; short outages still extrapolate/hold.
        horizons.push(cap(phase-lastTick,0,18)); if(horizons.length>24)horizons.shift();
        if (horizons.length>=5) {
          quantileScratch.length=horizons.length;
          for(let i=0;i<horizons.length;i++)quantileScratch[i]=horizons[i];
          neededTicks=quantileScratch.sort(ascending)[Math.ceil(.95*horizons.length)-1]+.5;
        }
      }
      // Convert the latency budget to *current* authority ticks. When the host
      // slows, yesterday's 12 ticks can suddenly cost a full second. Clamp
      // the target here; never jump the rendered pose to chase the budget.
      const budget=maxLookbehindMs*ticksPerMs*mediaRate, floor=Math.min(minDelay,budget);
      const wanted=cap(Math.max(floor,ordinary*mediaRate,neededTicks),floor,budget);
      delay=Math.min(budget,delay+cap(wanted-delay,-.08,2.5));
    }
    // Multiple decoded frames may have exactly the same receive stamp.
    // The slope still updates on those observations; its wall budget must
    // apply even where there is no new inter-arrival interval to sample.
    delay=Math.min(delay,maxLookbehindMs*ticksPerMs*mediaRate);
    if (samples.length && (gap>850 || jump>12 && gap>550)) {
      // A sparse tick sequence alone is not a reason to discard a healthy
      // playback clock. Rebase only after an actual media hiatus.
      // A timer rebase is not a transport reconnect: keep only previous
      // visible hero positions, never old authority/actions across a pause.
      resetPlayback(gap<=850 ? Math.max(0,s.tick-render)/30 : null,true);
    }
    viewId=s.viewId; lastTick=s.tick; lastArrival=arrival; counts.snapshots++;
    // One set of immutable presentation wrappers per accepted packet instead
    // of a second full entity map and copies at every render. Copy so the
    // accepted transport object remains untouched for diagnostics/replay.
    if (Array.isArray(s.attacks)) s={...s,entities:s.entities.map(e=>attacksAllowed.has(e.type)?{...e,_coopBasicAttack:null}:e)};
    const byId=new Map(); for (const e of s.entities) byId.set(e.id,e);
    attacks.accept(s,byId);
    updateRemote(byId,s.tick);
    Object.assign(world,short(s,worldFields));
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
      clock={at:now,anchorAt:arrival,tick:s.tick};
      render=Math.max(render,s.tick);
    } else {
      // The estimate may shift; only advance() moves the presentation cursor,
      // with bounded slew and a monotonic authority/extrapolation cap.
      clock.tick=phase;
      clock.anchorAt=arrival;
    }
    samples.push({value:s,at:arrival,byId});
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
    return {...counts,publishEvery,estimatedHostHz:+(30*mediaRate).toFixed(2), neededBufferMs:+(neededTicks/ticksPerMs).toFixed(1), targetWallMs:+(delay/ticksPerMs/mediaRate).toFixed(1),arrivalMs:arrivals.summary(),arrivalJitterMs:jitterHistory.summary(),drawGapMs:frames.summary(),
      correctionWorldUnits:corrections.summary(), remoteStepWorldUnits:{...remoteSteps.summary(),matchMax:+maxRemoteStep.toFixed(3)},
      remoteCorrectionWorldUnits:{...remoteRepairs.summary(),matchMax:+maxRemoteCorrection.toFixed(3)},
      remoteRemainingWorldUnits:{...remoteErrors.summary(),current:+currentRemoteError.toFixed(3),matchMax:+maxRemoteError.toFixed(3)}, targetBufferMs:+(delay/ticksPerMs).toFixed(1),
      bufferedMs:lastTick<0?null:+((lastTick-render)/ticksPerMs).toFixed(1),
      extrapolationTicks:+Math.max(0,render-lastTick).toFixed(3),
      movementAck:motion ? {stick:motion[0],order:motion[1]} : null};
  }
  return {world,accept,advance,localInput,noteDraw,resetPlayback,discardInputIntent:clearIntent,telemetry,get renderedTick(){return render;}};
}
