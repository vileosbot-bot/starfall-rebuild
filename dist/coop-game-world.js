import { World, HEROES, ITEMS, MAP } from './sim.js';
import { DEFAULT_GAME_DIFFICULTY, gameDifficultyOk, modeOk, picksConflict, teamForSeat } from './coop-game-lobby.js';
const zero = Object.freeze({x:0,y:0});
const anchor = (e, team) => e.team === team || e.visibleTo?.[team] === true && !(e.invisibleTimer > 0);
const entityFields = ('id type team heroId variant name role lane tier color x y radius hp maxHp mp maxMp facing alive moving visible visibleTo protected inBush ' +
  'isPlayer level xp xpToNext gold goldEarned kills deaths assists cs items cooldowns skillLevels flashCooldown healCooldown recallCooldown recallTimer respawnTimer ' +
  'autoBuy ad ap armor mr speed attackSpeed range attackFlash attackTimer lastHitTime invulnerableTimer invisibleTimer stunTimer slowTimer airborneTimer shield '+
  'crit critDamage lifesteal tenacity penetration magicPen cooldownReduction hpRegen mpRegen _castAt _spinUntil _castingUntil _shieldSlowUntil _passiveUntil _passiveHits _passiveStacks _empoweredUntil _critUntil').split(' ');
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
  const state = Object.fromEntries(Object.keys({host:0,guest:0}).map(k=>[k,{seen:0,joystick:zero,age:0,queue:[],applied:null}]));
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
    if(c.type==='joystick'){s.joystick={x:c.x,y:c.y};s.age=tick;}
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
    }
    world.step(1/30);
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
      if (world.winner && e.type==='hero') Object.assign(values,short(e,resultFields));
      values.visible=true;values.visibleTo={[team]:true};
      return values;
    });
    const visible=new Set(entities.filter(e=>!e.hidden).map(e=>e.id));
    return JSON.parse(JSON.stringify({tick,time:world.time,winner:world.winner,endTime:world.endTime,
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
    dropGuest(){state.guest.joystick=zero;state.guest.queue.length=0;}};
}
export function makeGuestGame({mode='coop',guestHero,legacy=false,difficulty=DEFAULT_GAME_DIFFICULTY}={}) {
  if (!modeOk(mode)) throw RangeError('未知房间模式');
  if (!gameDifficultyOk(difficulty)) throw RangeError('未知人机难度');
  const team=teamForSeat(mode,'guest');
  const world={entities:[],events:[],effects:[],hitShakes:[],camps:[],alerts:[],paused:false,input:zero,
    options:{difficulty},_pending:[],_zones:[],getEntity(id){return this.entities.find(e=>e.id===id);}};
  let samples=[], render=-1, age=0, viewId;
  const mix=(a,b,t)=>a+(b-a)*t;
  function advance(dt=0) {
    if(!samples.length)return;
    const first=samples[0], newest=samples.at(-1);
    age+=Math.max(0,Math.min(.2,Number(dt)||0));
    const target=Math.min(newest.tick,newest.tick-4.5+age*30);
    render=Math.max(first.tick,render,target);
    const b=samples.find(x=>x.tick>=render)||newest;
    const a=samples[Math.max(0,samples.indexOf(b)-1)];
    const ratio=b.tick===a.tick?1:(render-a.tick)/(b.tick-a.tick);
    const prior=new Map(a.entities.map(e=>[e.id,e]));
    const still=new Map(b.entities.map(e=>[e.id,e]));
    Object.assign(world,short(newest,['time','wave','nextWave','nextWaveIn','winner','endTime','score','events','effects','camps','_blessing']));
    world.entities=newest.entities.map(last=>{
      const x=prior.get(last.id),y=still.get(last.id);
      if(!x||!y||x.hidden||y.hidden||last.hidden||x.alive!==y.alive||y.alive!==last.alive||
        Math.hypot(y.x-x.x,y.y-x.y)>4)return last;
      const angle=Math.atan2(Math.sin(y.facing-x.facing),Math.cos(y.facing-x.facing));
      return {...last,x:mix(x.x,y.x,ratio),y:mix(x.y,y.y,ratio),facing:Number.isFinite(angle)?x.facing+ratio*angle:last.facing};
    });
    world.player=world.getEntity(newest.viewId);
  }
  function accept(s) {
    if (!s || !Number.isSafeInteger(s.tick) || s.tick<0 || !Number.isFinite(s.time) ||
        // Older builds did not include difficulty, and always use normal.
        (s.difficulty === undefined ? difficulty !== DEFAULT_GAME_DIFFICULTY : s.difficulty !== difficulty) ||
        !Number.isSafeInteger(s.viewId) || (viewId!==undefined&&viewId!==s.viewId) ||
        (!(legacy && s.mode==null && s.viewTeam==null) && (s.mode!==mode||s.viewTeam!==team)) ||
        !Array.isArray(s.entities) || !s.entities.some(e=>e?.id===s.viewId&&e.team===team&&
          (!guestHero||e.heroId===guestHero)&&e.type==='hero'&&e.isPlayer&&!e.hidden) ||
        s.tick<=(samples.at(-1)?.tick??-1))return false;
    viewId=s.viewId;
    if(samples.length&&s.tick-samples.at(-1).tick>12){samples=[];render=-1;}
    samples.push(s); age=0; if(samples.length>8)samples.shift();
    advance();
    return true;
  }
  return {world,accept,advance,get renderedTick(){return render;}};
}
