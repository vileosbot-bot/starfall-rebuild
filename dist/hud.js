// Pure HUD text helpers (no DOM): objective banner, wave countdown, death and kill banners.
import { MAP } from './sim.js';

export const LANE_NAMES = { top: '上路', mid: '中路', bot: '下路', jungle: '野区' };
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function laneDistance(p, lane) {
  const pts = MAP.lanes[lane]; let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
    best = Math.min(best, Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t));
  }
  return best;
}
/** "6秒" style countdown to the next minion wave, shown under the score bar. */
export function waveCountdown(world) { return `${Math.max(0, Math.ceil((world.nextWaveIn ?? 0) - 1e-6))}秒`; }

/** Text for the "当前目标" banner. */
export function objectiveText(world) {
  const p = world.player; if (!p) return '';
  const lane = p.lane === 'jungle' ? 'mid' : p.lane, name = LANE_NAMES[lane] || '中路', enemy = p.team === 'blue' ? 'red' : 'blue';
  if (world.winner) return world.winner === p.team ? '胜利！敌方水晶已摧毁' : '我方水晶被摧毁';
  if (!p.alive) return '等待复活，先看看装备';
  if (p.recallTimer > 0) return '回城中，别动';
  if (p.hp / p.maxHp < .3) return '血量偏低，回城补给再出发';
  const towers = world.entities.filter(e => e.type === 'tower');
  const enemyCore = world.entities.find(e => e.type === 'core' && e.team === enemy), ownCore = world.entities.find(e => e.type === 'core' && e.team === p.team);
  if (ownCore && world.entities.some(e => e.type === 'hero' && e.team === enemy && e.alive && dist(e, ownCore) < 16) && ['top', 'mid', 'bot'].some(l => !towers.some(t => t.team === p.team && t.lane === l && t.tier === 3 && t.alive))) return '敌人打到家了，回防我方水晶';
  if (enemyCore && ['top', 'mid', 'bot'].some(l => !towers.some(t => t.team === enemy && t.lane === l && t.tier === 3 && t.alive))) return '敌方高地已破，跟着小兵拆水晶';
  if (world.wave === 0) {
    const n = Math.max(0, Math.ceil((world.nextWaveIn ?? 0) - 1e-6));
    return p.lane === 'jungle' ? `小兵 ${n} 秒后出发，先去野区打野怪` : `小兵 ${n} 秒后出发，先去${name}一塔等着`;
  }
  if (p.lane === 'jungle' && world.time < 390) {
    const camp = (world.camps || []).some(c => c.side === p.team && c.alive);
    if (camp) return '清理我方野区的野怪，再去支援中路';
  }
  if (laneDistance(p, lane) > 13) return `回到${name}，跟着小兵打`;
  const next = towers.filter(t => t.team === enemy && t.lane === lane && t.alive).sort((a, b) => a.tier - b.tier)[0];
  if (!next) return `${name}已打通，跟着小兵拆水晶`;
  return `跟着小兵推掉敌方${name}${next.tier === 3 ? '高地塔' : ['一', '二'][next.tier - 1] + '塔'}`;
}

/** Who killed the player most recently: { killer, first } from the event log, or null. */
export function lastDeath(world) {
  const p = world.player;
  for (let i = world.events.length - 1; i >= 0; i--) {
    const e = world.events[i];
    if (e.type === 'kill' && e.victimId === p.id) return { killer: e.killerId != null ? world.getEntity(e.killerId) : null, first: !!e.firstBlood, time: e.time };
  }
  return null;
}
export function deathLines(world) {
  const d = lastDeath(world), k = d?.killer;
  return {
    banner: k ? `敌方${k.name} 击杀了你` : '你被防御塔或野怪击杀',
    killer: k ? `击杀者 敌方 ${k.name} ${k.role} Lv.${k.level}` : '击杀者 防御塔 / 野怪',
    first: !!d?.first, killerHeroId: k?.heroId || null
  };
}
/** Banner text for a kill event from the player's point of view. */
export function killBanner(world, e) {
  const p = world.player, killer = e.killerId != null ? world.getEntity(e.killerId) : null, victim = world.getEntity(e.victimId);
  if (!victim) return null;
  const mine = killer && killer.team === p.team, side = t => t === p.team ? '我方' : '敌方';
  const text = victim.id === p.id ? (killer ? `敌方${killer.name} 击杀了你` : '你已阵亡') : killer?.id === p.id ? `你 击杀了 敌方${victim.name}` : killer ? `${side(killer.team)}${killer.name} 击杀了 ${side(victim.team)}${victim.name}` : `${side(victim.team)}${victim.name} 阵亡`;
  return { text, tone: mine ? 'ally' : 'enemy', first: !!e.firstBlood, killerHeroId: killer?.heroId || null, victimHeroId: victim.heroId || null };
}

export function renderCombatRecord(player, kda, lastHits) {
  kda.textContent = `${player.kills}/${player.deaths}/${player.assists}`;
  lastHits.textContent = String(player.cs);
}

/** Primary offense label and rounded value for the bottom hero status card: AP for mage, AD otherwise. */
export function primaryOffenseStat(player) {
  return player?.heroId === 'mage'
    ? { label: '法强', value: Math.round(player.ap || 0) }
    : { label: '物攻', value: Math.round(player?.ad || 0) };
}

export function healthBarModel(player) {
  const hp=Math.max(0,player?.hp||0);
  const maxHp=Math.max(1,player?.maxHp||1);
  const shield=Math.max(0,player?.shield||0);
  const denom=Math.max(maxHp,hp+shield);
  const hpPct=hp/denom*100,shieldPct=shield/denom*100,shieldLeftPct=hpPct;
  const tickPct=1000/denom*100;
  const text=shield>0?`${Math.ceil(hp)}+${Math.ceil(shield)}/${Math.ceil(maxHp)}`:`${Math.ceil(hp)}/${Math.ceil(maxHp)}`;
  const ratio=hp/maxHp;
  const lowClass=ratio<.25?'is-low':ratio<.5?'is-mid':'';
  const lowHpOn=!!player?.alive&&ratio<.25;
  return {denom,hpPct,shieldPct,shieldLeftPct,tickPct,text,ratio,lowClass,lowHpOn};
}

// Local design values, not original parameters: original trail timing not extracted (U-02).
// Hold for 0.35s, then catch up at maxHp * 0.5 per second.
export const HEALTH_TRAIL_DELAY=.35;
export const HEALTH_TRAIL_RATE=.5;
export function stepHealthTrail(state,hp,maxHp,dt) {
  const target=Math.max(0,hp||0);
  if(state==null)return {value:target,hold:0};
  if(target>=state.value)return {value:target,hold:0};
  const wait=Math.max(0,HEALTH_TRAIL_DELAY-(state.hold||0));
  const moveTime=Math.max(0,(dt||0)-wait);
  const value=Math.max(target,state.value-Math.max(1,maxHp||1)*HEALTH_TRAIL_RATE*moveTime);
  const hold=value<=target?0:Math.min(HEALTH_TRAIL_DELAY,(state.hold||0)+(dt||0));
  return {value,hold};
}

function closestLanePoint(p, lane) {
  const pts = MAP.lanes[lane]; let best = Infinity, closest = null;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
    const point = {x:a.x + dx * t,y:a.y + dy * t}, d = dist(p, point);
    if (d < best) { best = d; closest = point; }
  }
  return closest;
}

export function objectiveTarget(world) {
  const p = world?.player; if (!p) return null;
  const lane = p.lane === 'jungle' ? 'mid' : p.lane, name = LANE_NAMES[lane] || '中路', enemy = p.team === 'blue' ? 'red' : 'blue';
  if (world.winner) return null;
  if (!p.alive) return null;
  if (p.recallTimer > 0) return null;
  const towers = world.entities.filter(e => e.type === 'tower');
  const enemyCore = world.entities.find(e => e.type === 'core' && e.team === enemy), ownCore = world.entities.find(e => e.type === 'core' && e.team === p.team);
  if (p.hp / p.maxHp < .3) return ownCore ? {x:ownCore.x,y:ownCore.y,label:'我方水晶',kind:'home'} : null;
  if (ownCore && world.entities.some(e => e.type === 'hero' && e.team === enemy && e.alive && dist(e, ownCore) < 16) && ['top', 'mid', 'bot'].some(l => !towers.some(t => t.team === p.team && t.lane === l && t.tier === 3 && t.alive))) return {x:ownCore.x,y:ownCore.y,label:'我方水晶',kind:'home'};
  if (enemyCore && ['top', 'mid', 'bot'].some(l => !towers.some(t => t.team === enemy && t.lane === l && t.tier === 3 && t.alive))) return {x:enemyCore.x,y:enemyCore.y,label:'敌方水晶',kind:'core'};
  if (world.wave === 0) {
    if (p.lane === 'jungle') {
      const camp = (world.camps || []).filter(c => c.side === p.team).sort((a, b) => dist(p, a) - dist(p, b))[0];
      if (camp) return {x:camp.x,y:camp.y,label:'野怪营地',kind:'camp'};
    } else {
      const tower = towers.find(t => t.team === p.team && t.lane === lane && t.tier === 1 && t.alive);
      if (tower) return {x:tower.x,y:tower.y,label:`${name}一塔`,kind:'tower'};
    }
  }
  if (p.lane === 'jungle' && world.time < 390) {
    const camp = (world.camps || []).filter(c => c.side === p.team && c.alive).sort((a, b) => dist(p, a) - dist(p, b))[0];
    if (camp) return {x:camp.x,y:camp.y,label:'野怪营地',kind:'camp'};
  }
  if (laneDistance(p, lane) > 13) {
    const point = closestLanePoint(p, lane);
    return point ? {x:point.x,y:point.y,label:`${name}兵线`,kind:'lane'} : null;
  }
  const next = towers.filter(t => t.team === enemy && t.lane === lane && t.alive).sort((a, b) => a.tier - b.tier)[0];
  if (!next) return enemyCore ? {x:enemyCore.x,y:enemyCore.y,label:'敌方水晶',kind:'core'} : null;
  return {x:next.x,y:next.y,label:`敌方${name}${next.tier === 3 ? '高地塔' : ['一', '二'][next.tier - 1] + '塔'}`,kind:'tower'};
}

// GAP-287: original safe-area ratios and relax distance.
export const GUIDE_SAFE={x:.07,top:.14,bottom:.2,relax:.035};
export function guideArrowModel({sx,sy,w,h,wasEdge}) {
  if (!(w>0)||!(h>0)||!Number.isFinite(sx)||!Number.isFinite(sy)) return null;
  const {x,top,bottom,relax}=GUIDE_SAFE, r=wasEdge?0:relax;
  if (sx>=(x-r)*w&&sx<=(1-x+r)*w&&sy>=(top-r)*h&&sy<=(1-bottom+r)*h) {
    return {mode:'on',x:sx,y:sy,angleDeg:90};
  }
  const left=x*w,right=(1-x)*w,minY=top*h,maxY=(1-bottom)*h;
  const cx=w/2,cy=.47*h,dx=sx-cx,dy=sy-cy;
  const tx=dx>0?(right-cx)/dx:dx<0?(left-cx)/dx:Infinity;
  const ty=dy>0?(maxY-cy)/dy:dy<0?(minY-cy)/dy:Infinity;
  const t=Math.min(tx,ty), px=cx+dx*t, py=cy+dy*t;
  return {mode:'edge',x:px,y:py,angleDeg:Math.atan2(sy-py,sx-px)*180/Math.PI};
}

// GAP-288: original cancel-area geometry in skill-button units.
export const AIM_CANCEL={size:1.16,right:4.4,bottom:2.7};
// U-05: preserve the existing drag threshold.
export function isAimCancelDrag(dx,dy){return dy<-95&&dx>45;}
export function aimCancelState(dragging,aimSlot,hot) {
  return {visible:!!dragging&&aimSlot!==null,hot:!!dragging&&aimSlot!==null&&!!hot};
}

export const TOAST_MAX=3;
export const TOAST_LEAVE_MS=260;
export const TOAST_ICONS={warn:'!',info:'i',good:'✓'};
export function toastDurationMs(text) {
  return Math.round(Math.max(1.7,.9+String(text??'').length*.12)*1000);
}
export function pushToast(list,{id,text,kind},nowMs) {
  if(!text)return [...list];
  kind=['warn','info','good'].includes(kind)?kind:'info';
  const again=list.some(t=>t.text===text);
  const next=list.filter(t=>t.text!==text);
  next.push({id,text,kind,expiresAt:nowMs+toastDurationMs(text),again});
  return next.slice(-TOAST_MAX);
}
export function removeToast(list,id){return list.filter(t=>t.id!==id);}
