// Pure HUD text helpers (no DOM): objective banner, wave countdown, death and kill banners.
import { MAP, ITEMS, HEROES, World, WORLD_SAVE_VERSION, saveChecksum } from './sim.js';
import { relativeTeam, viewedLane } from './minimap.js';

// Five fixed slots; use an explicit envelope version as well as a versioned key.
export const SAVE_SLOTS = Object.freeze([1, 2, 3, 4, 5]);
export const SAVE_SLOT_VERSION = 1;
export function saveSlotKey(slot) {
  if (!SAVE_SLOTS.includes(slot)) throw new RangeError('无效存档位');
  return 'sf-rebuild-save-v' + SAVE_SLOT_VERSION + '-' + slot;
}
function validSaveMeta(m) {
  return !!m && HEROES.some(h => h.id === m.heroId) &&
    [m.level, m.kills, m.deaths, m.assists].every(n => Number.isSafeInteger(n) && n >= 0) && m.level >= 1 &&
    Number.isFinite(m.time) && m.time >= 0 && Number.isFinite(m.savedAt) && Number.isFinite(new Date(m.savedAt).getTime());
}
function validSaveTutorial(t) {
  return !!t && Number.isSafeInteger(t.step) && t.step >= 0 && typeof t.visible === 'boolean' &&
    (t.start === null || (t.start && Number.isFinite(t.start.x) && Number.isFinite(t.start.y)));
}
export function readSaveSlot(store, slot) {
  const key = saveSlotKey(slot);
  let raw;
  try { raw = store.getItem(key); }
  catch { return { status: 'unavailable', message: '无法访问本地存储' }; }
  if (raw === null) return { status: 'empty' };
  try {
    const record = JSON.parse(raw);
    if (record?.version !== SAVE_SLOT_VERSION || record.payload?.snapshot?.version !== WORLD_SAVE_VERSION)
      return { status: 'invalid', message: '存档版本不兼容' };
    const p = record.payload;
    if (!validSaveMeta(p.meta) || !p.settings || typeof p.settings !== 'object' || Array.isArray(p.settings) ||
        !validSaveTutorial(p.tutorial) || record.checksum !== saveChecksum(JSON.stringify(p)))
      return { status: 'invalid', message: '存档数据损坏' };
    return { status: 'valid', meta: p.meta, payload: p };
  } catch { return { status: 'invalid', message: '存档数据损坏' }; }
}
export function writeSaveSlot(store, slot, world, settings, tutorial, savedAt = Date.now()) {
  const key = saveSlotKey(slot);
  if (!world?.player || world.winner) throw new Error('没有可保存的进行中对局');
  const p = world.player;
  const meta = { heroId: p.heroId, level: p.level, time: world.time, kills: p.kills, deaths: p.deaths, assists: p.assists, savedAt };
  if (!validSaveMeta(meta) || !validSaveTutorial(tutorial)) throw new Error('存档信息无效');
  const payload = { meta, settings: { ...settings }, tutorial, snapshot: world.serialize() };
  const json = JSON.stringify(payload);
  // One atomic setItem: quota failures must never delete the previous slot.
  store.setItem(key, JSON.stringify({ version: SAVE_SLOT_VERSION, checksum: saveChecksum(json), payload }));
  return meta;
}
export function loadSaveSlot(store, slot) {
  const result = readSaveSlot(store, slot);
  if (result.status !== 'valid') throw new Error(result.message || '该档位为空');
  const { meta, settings, tutorial, snapshot } = result.payload;
  const world = World.deserialize(snapshot), p = world.player;
  if (world.winner || p.heroId !== meta.heroId || p.level !== meta.level || world.time !== meta.time ||
      p.kills !== meta.kills || p.deaths !== meta.deaths || p.assists !== meta.assists)
    throw new Error('存档对局信息不一致');
  return { world, settings, tutorial };
}
export function deleteSaveSlot(store, slot) { store.removeItem(saveSlotKey(slot)); }

export function skillManaState(skill, rank, mp) {
  const cost = rank ? (skill.manaCosts?.[rank - 1] ?? skill.mana ?? 0) : 0;
  return { cost, lowMana: !!rank && mp < cost };
}

export function autoBuyNote(enabled, player) {
  if (enabled) return { text: '金币够了自动购买推荐出装的下一件，阵亡时也会买', warn: false };
  if (player && player.items.filter(Boolean).length < 6) {
    const owned = ITEMS.filter(item => player.items.includes(item.id));
    const build = HEROES.find(hero => hero.id === player.heroId)?.build || [];
    const affordable = build.map(id => ITEMS.find(item => item.id === id)).find(item =>
      item && item.price <= player.gold && !owned.includes(item) &&
      !(item.category === 'boots' && owned.some(i => i.category === 'boots')));
    if (affordable) return { text: `自动出装已关闭，金币足够购买「${affordable.name}」，请到商店手动购买。`, warn: true };
  }
  return { text: '自动出装已关闭，请在商店手动购买装备。', warn: false };
}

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
  const lane = p.lane === 'jungle' ? 'mid' : p.lane, name = LANE_NAMES[viewedLane(lane, p.team)] || '中路', enemy = p.team === 'blue' ? 'red' : 'blue';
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

export function lastDeath(world) {
  const p = world.player;
  for (let i = world.events.length - 1; i >= 0; i--) {
    const e = world.events[i];
    if (e.type !== 'kill' || e.victimId !== p.id) continue;
    const assists = (Array.isArray(e.assists) ? e.assists : [])
      .map(id => world.getEntity(id))
      .filter(h => h?.type === 'hero' && h.heroId && h.id !== e.killerId && h.id !== e.victimId)
      .slice(0, 4).map(({ id, heroId, name }) => ({ id, heroId, name }));
    return { killer: e.killerId != null ? world.getEntity(e.killerId) : null, first: !!e.firstBlood, time: e.time, assists };
  }
  return null;
}
export function deathLines(world, autoBuy = world.player.autoBuy) {
  const d = lastDeath(world), k = d?.killer;
  return {
    banner: k ? `敌方${k.name} 击杀了你` : '你被防御塔或野怪击杀',
    killer: k ? `击杀者 敌方 ${k.name} ${k.role} Lv.${k.level}` : '击杀者 防御塔 / 野怪',
    first: !!d?.first, killerHeroId: k?.heroId || null,
    assists: d?.assists || [],
    tip: autoBuy ? '阵亡期间金币照涨，自动出装照买。' : '阵亡期间金币照涨，可以打开商店买装备。'
  };
}

export function respawnRingProgress(timer, total) {
  if (!Number.isFinite(total) || total <= 0 || !Number.isFinite(timer)) return 0;
  return Math.min(1, Math.max(0, timer / total));
}

const towerLanes = { top: '上路', mid: '中路', bot: '下路' };
const towerTiers = { 1: '一塔', 2: '二塔', 3: '高地塔' };
const epicNames = { abyss_drake: '河道巨龙', star_colossus: '星陨巨灵' };
const cleanName = value => typeof value === 'string' ? value.trim() : '';

export function localTowerName(e, viewerTeam) {
  const named = cleanName(e.towerName);
  const lane = Object.hasOwn(towerLanes, e.lane) ? towerLanes[e.lane] : '',
    displayed = lane ? towerLanes[viewedLane(e.lane, viewerTeam)] : '';
  const tier = Object.hasOwn(towerTiers, e.tier) ? towerTiers[e.tier] : '';
  if (named) return lane && displayed && named.startsWith(lane) ? displayed + named.slice(lane.length) : named;
  return displayed && tier ? displayed + tier : '';
}

export function feedObjectiveModel(e, myTeam) {
  if (e?.team !== 'blue' && e?.team !== 'red') return null;
  const ally = e.team === myTeam;
  if (e.type === 'tower') {
    const name = localTowerName(e, myTeam) || cleanName(e.text).replace(/^(我方|敌方|蓝方|红方)摧毁/, '').trim() || '防御塔';
    return { kind: 'tower', side: ally ? '我方摧毁' : '敌方摧毁', name, icon: 'tower', deadIcon: true };
  }
  if (e.type === 'monster') {
    const name = cleanName(e.monsterName) || cleanName(epicNames[e.variant]) || cleanName(e.text).replace(/^(我方|敌方|蓝方|红方)击败/, '').trim() || '史诗野怪';
    return { kind: 'epic', side: ally ? '我方击败' : '敌方击败', name, icon: 'magic', deadIcon: false };
  }
  return null;
}

export function scoreboardRowState(hero) {
  const dead = !hero.alive;
  const slots = Array.from({ length: 6 }, (_, i) => hero.items?.[i] || null);
  const respawnText = dead ? `复活中 ${Math.max(0, Math.ceil(hero.respawnTimer || 0))}s` : '';
  return { dead, respawnText, slots, itemCount: slots.filter(Boolean).length };
}

const worldFeedback = new WeakMap();

/** The installed HUD owns the visible queue; external callers can still read a death model. */
export function killBanner(world, e, { managedDeath = false } = {}) {
  const controller = worldFeedback.get(world);
  if (controller) {
    controller.syncBanners(world);
    if (managedDeath || e.victimId !== world.player.id) return null;
  }
  return killBannerModel(world, e);
}
export function mergeKillBannerDeath(world, eventId, suffix) {
  return worldFeedback.get(world)?.mergeDeath(eventId, suffix) ?? false;
}

function killBannerModel(world, e) {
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

// Original overhead bars hold briefly after each hit (.32s), then ease toward current HP.
export const HEALTH_TRAIL_DELAY = .32;
export const HEALTH_TRAIL_RATE = .9;
export function stepHealthTrail(state, hp, maxHp, dt) {
  const target = Math.max(0, hp || 0);
  if (!state || target >= state.value) return { value: target, hold: 0 };
  const elapsed = Math.max(0, dt || 0);
  const hit = state.hp !== undefined && target < state.hp - .5;
  const hold = hit ? 0 : Math.max(0, state.hold || 0);
  const sinceHit = hit ? 0 : elapsed;
  const moveTime = Math.max(0, sinceHit - Math.max(0, HEALTH_TRAIL_DELAY - hold));
  // Integrate the original constant + proportional catch-up rate over elapsed time.
  const base = Math.max(1, maxHp || 1) * HEALTH_TRAIL_RATE / 4;
  const gap = (state.value - target + base) * Math.exp(-4 * moveTime) - base;
  if (gap <= 0) return { value: target, hold: 0 };
  return { value: target + gap, hold: Math.min(HEALTH_TRAIL_DELAY, hold + sinceHit), hp: target };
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
  const lane = p.lane === 'jungle' ? 'mid' : p.lane, name = LANE_NAMES[viewedLane(lane, p.team)] || '中路', enemy = p.team === 'blue' ? 'red' : 'blue';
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
export function guideArrowModel({sx,sy,w,h,wasEdge,behind=false}) {
  if (!(w>0)||!(h>0)||!Number.isFinite(sx)||!Number.isFinite(sy)) return null;
  if (behind) { sx=w-sx; sy=.94*h-sy; }
  const {x,top,bottom,relax}=GUIDE_SAFE, r=wasEdge?0:relax;
  if (!behind&&sx>=(x-r)*w&&sx<=(1-x+r)*w&&sy>=(top-r)*h&&sy<=(1-bottom+r)*h) {
    return {mode:'on',x:sx,y:sy,angleDeg:90};
  }
  const left=x*w,right=(1-x)*w,minY=top*h,maxY=(1-bottom)*h;
  const cx=w/2,cy=.47*h,dx=sx-cx,dy=sy-cy;
  if (behind&&dx===0&&dy===0) return {mode:'edge',x:cx,y:maxY,angleDeg:90};
  const tx=dx>0?(right-cx)/dx:dx<0?(left-cx)/dx:Infinity;
  const ty=dy>0?(maxY-cy)/dy:dy<0?(minY-cy)/dy:Infinity;
  const t=Math.min(tx,ty), px=cx+dx*t, py=cy+dy*t;
  return {mode:'edge',x:px,y:py,angleDeg:(behind?Math.atan2(dy,dx):Math.atan2(sy-py,sx-px))*180/Math.PI};
}

// GAP-161: original polar skill-cluster layout (orig-ref/index.html N2/R3/N4 @1596067),
// measured in --sk units from the cluster's bottom-right corner.
// F4 summoner-slot alternate coordinates have an undetermined activation condition and are not enabled here.
export const SKILL_CLUSTER_F4_ENABLED = false;
export const SKILL_CLUSTER_LAYOUT = Object.freeze({
  anchor: Object.freeze({ x: .86, y: .86 }),
  innerRadius: 1.52,
  outerRadius: 2.62,
  buttons: Object.freeze({
    attack: Object.freeze({ angleDeg: null, radius: 0, diameter: 1.62 }),
    q: Object.freeze({ angleDeg: 187, radius: 1.52, diameter: 1 }),
    e: Object.freeze({ angleDeg: 138.5, radius: 1.52, diameter: 1 }),
    r: Object.freeze({ angleDeg: 90, radius: 1.52, diameter: 1.16 }),
    flash: Object.freeze({ angleDeg: 159.5, radius: 2.62, diameter: .84 }),
    heal: Object.freeze({ angleDeg: 138.5, radius: 2.62, diameter: .84 }),
    recall: Object.freeze({ angleDeg: 117.5, radius: 2.62, diameter: .84 }),
  }),
});

export function skillClusterPositions(layout = SKILL_CLUSTER_LAYOUT) {
  const { anchor, buttons } = layout;
  const out = {};
  let width = 0, height = 0;
  for (const [key, spec] of Object.entries(buttons)) {
    const rad = spec.angleDeg == null ? 0 : spec.angleDeg * Math.PI / 180;
    const right = spec.radius ? anchor.x - Math.cos(rad) * spec.radius : anchor.x;
    const bottom = spec.radius ? anchor.y + Math.sin(rad) * spec.radius : anchor.y;
    const half = spec.diameter / 2;
    width = Math.max(width, right + half);
    height = Math.max(height, bottom + half);
    out[key] = { right, bottom, diameter: spec.diameter, angleDeg: spec.angleDeg, radius: spec.radius };
  }
  return { buttons: out, width, height };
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

export const BUFF_MAX=10;
// T3 尚未挖出（U-01）；本地优先级，非原版排序。负面状态优先展示。
export const BUFF_PRIORITY=Object.freeze(['stun','slow','blessing','frost','burn','shield','invulnerable','reduction','attack-speed','haste','empowered','crit','passive-stacks']);

export function normalizeBuffs(entries){
  const byId=new Map();
  for(const entry of entries){
    if(!entry?.id||(Number.isFinite(entry.timeLeft)&&entry.timeLeft<=0))continue;
    const prev=byId.get(entry.id);
    if(!prev||(entry.timeLeft??-Infinity)>(prev.timeLeft??-Infinity))byId.set(entry.id,entry);
  }
  const priority=id=>{
    const i=BUFF_PRIORITY.indexOf(id);
    return i<0?BUFF_PRIORITY.length:i;
  };
  return [...byId.values()]
    .sort((a,b)=>priority(a.id)-priority(b.id))
    .slice(0,BUFF_MAX)
    .map(entry=>({...entry,fraction:entry.total>0&&entry.timeLeft!=null
      ?Math.max(0,Math.min(1,entry.timeLeft/entry.total)):1}));
}

export function buffModel(world){
  if(!world?.player)return [];
  const p=world.player, now=world.time||0;
  const entries=[];
  const add=(id,name,icon,kind,timeLeft,total,stacks,effect)=>entries.push({id,name,icon,kind,timeLeft,total,stacks,effect});
  const blessing=world._blessing?.[p.team]||0;
  if(p.stunTimer>0)add('stun','眩晕','晕','bad',p.stunTimer,null,1,'无法移动与施放');
  if(p.slowTimer>0)add('slow','减速','缓','bad',p.slowTimer,null,1,`移速降低 ${Math.round(p.slowAmount*100)}%`);
  if(blessing>now)add('blessing','星陨祝福','星','good',blessing-now,80,1,'伤害提高 15%，持续回复生命');
  if(p._frostUntil>now)add('frost','蓝色增益','蓝','good',p._frostUntil-now,70,1,'冷却缩减 +20%，法力回复提升');
  if(p._burnUntil>now)add('burn','红色增益','红','good',p._burnUntil-now,70,1,'普攻使目标减速');
  if(p.shield>0)add('shield','护盾','盾','good',p.shieldTimer>0?p.shieldTimer:null,null,1,`护盾 ${Math.ceil(p.shield)}`);
  if(p.invulnerableTimer>0)add('invulnerable','无敌','无','good',p.invulnerableTimer,null,1,'不受伤害');
  if(p.reductionTimer>0)add('reduction','伤害减免','减','good',p.reductionTimer,null,1,`所受伤害降低 ${Math.round(p.reduction*100)}%`);
  if(p.attackBuffTimer>0)add('attack-speed','攻速提升','速','good',p.attackBuffTimer,null,1,`攻击速度 +${Math.round(p.attackBuff*100)}%`);
  if(p.hasteTimer>0)add('haste','移速提升','疾','good',p.hasteTimer,null,1,`移动速度 +${Math.round(p.hasteAmount*100)}%`);
  if(p._empoweredUntil>now)add('empowered','重斧就绪','斧','good',p._empoweredUntil-now,4,1,'下一次普攻变为重斧');
  if(p._critUntil>now)add('crit','必定暴击','暴','good',p._critUntil-now,null,1,'下一次普攻必定暴击');
  if(p.heroId==='marksman'&&p._passiveUntil>now&&p._passiveStacks>0)add('passive-stacks','猿臂连射','连','good',p._passiveUntil-now,3,p._passiveStacks,'每层提高攻击速度，满层提高移速');
  return normalizeBuffs(entries);
}

export function buffTooltip(entry){
  if(!entry)return '';
  const lines=[`${entry.name}${entry.stacks>1?` ×${entry.stacks}`:''}`];
  if(entry.timeLeft!=null)lines.push(`剩余 ${Math.ceil(entry.timeLeft)} 秒`);
  if(entry.effect)lines.push(entry.effect);
  return lines.join('\n');
}

export const LEVEL_UP_MS=900;
// U-03: original is-new duration not extracted; 2400 ms is a local design choice.
export const NEW_ITEM_MS=2400;

export function passiveTooltip(heroDef){
  const passive=heroDef?.passive;
  return passive?`被动 · ${passive.name}\n${passive.desc}`:'';
}

export function xpTooltip(player){
  if(!player)return '';
  if(player.level>=15)return `等级 ${player.level} · 已满级`;
  return `等级 ${player.level} · 经验 ${Math.floor(player.xp||0)}/${player.xpToNext||0}`;
}

export function itemTooltip(item){
  if(!item)return '空装备栏';
  const lines=[`${item.name}`,`${item.description}`];
  if(item.passive?.name)lines.push(`装备效果 · ${item.passive.name}`);
  lines.push(`售价 ${item.price} 金币 · 出售返还 ${Math.floor(item.price*.6)} 金币`);
  return lines.join('\n');
}

export function levelUpTriggered(prevLevel,level){
  return prevLevel!=null&&level>prevLevel;
}

export function newItemSlots(prevItems,items){
  if(prevItems==null)return [];
  const slots=[];
  for(let i=0;i<items.length;i++){
    if(items[i]&&items[i]!==prevItems[i])slots.push(i);
  }
  return slots;
}

// Shop previews mirror World._purchase. Only the existing purchase command spends gold.
const shopItems = new Map(ITEMS.map(item => [item.id, item]));
const itemUses = {
  boots:'跑得更快', boots_guard:'少吃物理伤害', boots_arcane:'更快再放技能', boots_fury:'普攻出手更快',
  starfall_blade:'追击残血更疼', sunchaser_bow:'普攻附带法伤', blood_scythe:'边普攻边回血',
  piercing_spear:'打高护甲更疼', phantom_edge:'暴击更狠', astral_staff:'多放几轮技能',
  void_crown:'打高魔抗更疼', winter_scepter:'技能减速留人', sage_codex:'大幅提高法强',
  guardian_plate:'让对手攻速变慢', starweave_cloak:'残血开盾保命', undying_heart:'脱战自动回血', thorn_mail:'挨普攻能反伤',
};

export function savingRatio(gold, price) {
  return price <= 0 ? 1 : Math.min(1, Math.max(0, gold / price));
}

export function shopOffer(player, item) {
  const boot = item.category === 'boots' && player.items.map(id => shopItems.get(id)).find(i => i?.category === 'boots');
  const blocked = boot && (item.tier === 1 || boot.id === item.id);
  const full = !boot && player.items.filter(Boolean).length >= 6;
  const price = item.price - (boot && !blocked ? Math.floor(boot.price * .6) : 0);
  const short = player.gold + 1e-7 < price ? Math.ceil(price - player.gold) : 0;
  const reason = blocked ? '已装备鞋类' : full ? '装备栏已满' : short ? `还差 ${short}` : '';
  return { price, reason, ratio:savingRatio(player.gold, price), full, blocked:!!blocked };
}

export const AUTOBUY_PILL_SEC = 3.2;
let lastHudWorld = null;
let lastShopPlayer = null;

export function buildSteps(player) {
  lastShopPlayer = player || null;
  const build = HEROES.find(h => h.id === player.heroId)?.build || [];
  const boots = player.items.map(id => shopItems.get(id)).find(i => i?.category === 'boots');
  let found = false;
  return build.map((id, index) => {
    const item = shopItems.get(id);
    // Any tier-two pair satisfies both shoe steps, as in _autoPurchase.
    const done = item.category === 'boots' ? (boots?.tier || 0) >= item.tier : player.items.includes(id);
    const next = !done && !found && !shopOffer(player, item).full;
    if (next) found = true;
    return { item, number:index + 1, done, next };
  });
}

export function recentAutoPurchase(world, windowSec = AUTOBUY_PILL_SEC) {
  const events = world?.events;
  if (!Array.isArray(events) || !Number.isFinite(world?.time)) return null;
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    if (e?.type !== 'purchase' || !e.auto) continue;
    const age = world.time - e.time;
    if (!(age >= 0 && age <= windowSec)) return null;
    const item = shopItems.get(e.itemId);
    if (!item) return null;
    const upgraded = typeof e.text === 'string' && e.text.startsWith('已自动升级');
    const tag = upgraded ? '已自动升级' : '已自动购买';
    const price = upgraded && item.category === 'boots' ? Math.max(0, item.price - Math.floor(250 * .6)) : item.price;
    return { item, price, warn: false, tag, time: e.time, age };
  }
  return null;
}

// Original-aligned auto-buy pill: transient toast on auto-purchase; small manual button when auto-buy is off.
export function autoBuyModel({ item, offer, saving } = {}, world) {
  const liveWorld = world !== undefined ? world : (lastHudWorld && lastHudWorld.player === lastShopPlayer ? lastHudWorld : null);
  if (!saving && item && offer && !offer.blocked && !offer.full && !offer.reason) {
    return { item, price: offer.price, warn: true, tag: '推荐 · 可购买' };
  }
  if (saving || liveWorld?.player?.autoBuy || world !== undefined) {
    const recent = recentAutoPurchase(liveWorld);
    if (recent) return { item: recent.item, price: recent.price, warn: false, tag: recent.tag };
  }
  return null;
}

export function shopCard(player, item, steps) {
  const step = steps.find(s => s.item === item);
  const offer = shopOffer(player, item);
  const owned = player.items.includes(item.id);
  const status = owned ? '已装备' : step?.done ? '已达成' : offer.blocked ? '已有鞋' :
    offer.full ? '已满' : step?.next ? '下一件' : offer.reason ? '攒钱中' : '可购买';
  return { ...offer, owned, status, number:step?.number, use:itemUses[item.id], shoeTier:item.category === 'boots' ? item.tier : 0 };
}

export function quickPurchase(world, modalOpen) {
  const p = world?.player;
  const base = MAP.fountains[p?.team];
  if (!p?.alive || !base || p.autoBuy || modalOpen || world.paused || world.winner ||
      !(dist(p, base) <= MAP.fountainRadius)) return null;
  const step = buildSteps(p).find(s => s.next);
  if (!step) return null;
  const { price, reason } = shopOffer(p, step.item);
  return reason ? null : { item:step.item, price, tag:price < step.item.price ? '升级' : '快购' };
}

// The hero stores rates as fractions and critDamage as the total multiplier.
export function statsTooltip(p) {
  const number = n => Math.round(n * 100) / 100;
  const percent = n => number(n * 100) + '%';
  return [
    `物攻 ${number(p.ad)}`, `法强 ${number(p.ap)}`,
    `护甲 ${number(p.armor)}`, `魔抗 ${number(p.mr)}`,
    `攻速 ${number(p.attackSpeed)} 次/秒`, `移速 ${number(p.speed)}`,
    `冷却缩减 ${percent(p.cdr)}（上限 40%）`,
    `吸血 ${percent(p.lifesteal)}（只对普攻生效）`,
    `暴击 ${percent(p.critChance)}`, `暴击伤害 ${percent(p.critDamage)}`,
    `物穿 ${percent(p.armorPen)}`, `法穿 ${percent(p.magicPen)}`,
    `回血 ${number(p.hpRegen)}/秒`, `回蓝 ${number(p.manaRegen)}/秒`,
    `射程 ${number(p.range)}`
  ].join('\n');
}

export function hudState(world, enabled) {
  lastHudWorld = world && Array.isArray(world.events) ? world : null;
  worldFeedback.get(world)?.syncBanners(world);
  const isOver = !!world?.winner;
  const inputBlocked = !enabled || !world?.player?.alive || !!world.paused || isOver;
  return { isOver, inputBlocked };
}

// r129: unified battle HUD translucency ceilings & skill cooldown readability sizing.
// Local polish spec extending r101 (orig-ref/index.html not present in sandbox; aligns with r101/r105 ledger).
export const HUD_TRANSLUCENCY_TIERS = Object.freeze({
  ambientMaxAlpha: 0.60,
  alertMaxAlpha: 0.68,
  modalMaxAlpha: 0.78,
});

export function skillCooldownDisplay(cd, maxCd = 1, { summoner = false } = {}) {
  const active = Number.isFinite(cd) && cd > 0.05;
  if (!active) return { active: false, text: '', digits: 0, ratio: 0, fontScale: summoner ? 0.28 : 0.38 };
  const text = cd >= 1 ? String(Math.ceil(cd)) : cd.toFixed(1);
  const ratio = Number.isFinite(maxCd) && maxCd > 0 ? Math.min(1, Math.max(0, cd / maxCd)) : 1;
  return { active: true, text, digits: text.length, ratio, fontScale: summoner ? 0.28 : 0.38 };
}

const DAMAGE_TYPES = new Set(['physical', 'magic', 'true']);
export const DAMAGE_MERGE_SEC = .301;
export const DAMAGE_DOT_MERGE_SEC = .75;
export const DAMAGE_LIFE_NORMAL = .95;
export const DAMAGE_LIFE_CRIT = 1.15;

// Keep each total alive independently of the effects backing its individual hits.
export function createDamageFloats() {
  let match, lastId = 0, lastTime = 0, active = [];
  return world => {
    if (!world) return [];
    const now = Number.isFinite(world.time) ? world.time : 0;
    if (match !== world || now < lastTime) {
      match = world;
      lastId = 0;
      active = [];
    }
    lastTime = now;
    const passthrough = [];
    for (const effect of world.effects || []) {
      const { id, kind, amount, dtype, targetId, sourceId, critical, createdAt } = effect;
      if (kind !== 'text') continue;
      if (!DAMAGE_TYPES.has(dtype) || targetId == null || !Number.isFinite(amount) || !Number.isFinite(createdAt)) {
        passthrough.push(effect);
        continue;
      }
      if (id != null && id <= lastId) continue;
      if (id != null) lastId = id;
      const host = active.findLast(group => {
        const age = createdAt - group.ageOrigin;
        return group.effect.targetId === targetId && group.effect.sourceId === sourceId &&
          group.effect.dtype === dtype && group.effect.critical === critical &&
          age >= 0 &&
          (age <= DAMAGE_MERGE_SEC || (age < DAMAGE_DOT_MERGE_SEC && Math.abs(group.lastAmount - amount) < 1));
      });
      if (host) {
        host.effect.amount += amount;
        host.effect.text = String(Math.round(host.effect.amount));
        host.effect.x = effect.x;
        host.effect.y = effect.y;
        host.ageOrigin = Math.max(host.ageOrigin, createdAt - .04);
        host.lastAmount = amount;
        host.hits++;
      } else {
        const maxLife = critical ? DAMAGE_LIFE_CRIT : DAMAGE_LIFE_NORMAL;
        active.push({
          effect: { ...effect, amount, text: String(Math.round(amount)), maxLife },
          ageOrigin: createdAt,
          lastAmount: amount,
          hits: 1
        });
      }
    }
    active = active.filter(group => now - group.ageOrigin < group.effect.maxLife);
    return [...passthrough, ...active.map(({ effect, ageOrigin, hits }) => ({
      ...effect,
      hits,
      life: Math.max(0, effect.maxLife - Math.max(0, now - ageOrigin))
    }))];
  };
}

const feedbackRenderers = new WeakSet();
export function installDamageFloats(renderer) {
  if (!renderer || feedbackRenderers.has(renderer)) return;
  feedbackRenderers.add(renderer);
  const damageFloats = createDamageFloats();
  // Supply the same text effects to both existing canvas drawers. Only these
  // passes receive the presentation data; the match and other VFX keep raw effects.
  if (renderer._drawFloatingTexts) {
    const draw = renderer._drawFloatingTexts;
    renderer._drawFloatingTexts = function (context, world) {
      return draw.call(this, context, { ...world, effects: damageFloats(world) });
    };
  } else if (renderer._overlay) {
    const draw = renderer._overlay;
    renderer._overlay = function (world, ...args) {
      return draw.call(this, { ...world, effects: damageFloats(world) }, ...args);
    };
  }
}

// GAP-553: orig-ref banner @1638214, seconds of full visibility, minimum dwell, and exit.
const BANNER_TIERS = Object.freeze([
  { duration: 1.6, minStay: 1, out: .24 },
  { duration: 2, minStay: 1.25, out: .24 },
  { duration: 2.4, minStay: 1.6, out: .24 },
  { duration: 3, minStay: 2.1, out: .24 },
].map(tier => Object.freeze(tier)));
export function bannerTierTiming(tier) {
  return BANNER_TIERS[tier - 1] ?? BANNER_TIERS[1];
}
export function killBannerTier(first, assist = false) { return first ? 4 : assist ? 1 : 2; }

const bannerFades = new WeakMap();
export function resetBannerOut(node) {
  bannerFades.get(node)?.cancel();
  bannerFades.delete(node);
  node.classList.remove('is-out');
  if (node.style) node.style.opacity = '';
}

export function markBannerOut(node, durationMs) {
  if (!node) return;
  node.classList.add('is-out');
  const reduced = node.ownerDocument?.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (node.id === 'announce-banner') {
    if (node.style) {
      if (reduced) { node.style.animation = 'none'; node.style.opacity = '0'; }
      else node.style.animationDuration = `${durationMs}ms`;
    }
    return;
  }
  if (node.animate && !reduced) {
    bannerFades.set(node, node.animate([{ opacity: 1 }, { opacity: 0 }], { duration: durationMs, easing: 'ease-in', fill: 'forwards' }));
  } else if (node.style) node.style.opacity = '0';
}

export const PERSONAL_BANNER_MS = 1600; // Explicit duration override retained for integrations.
export const PERSONAL_BANNER_MAX_QUEUE = 6;
export const HIT_FLASH_MS = 140;
export const SKILL_READY_FLASH_MS = 460;

export function killBannerEntry(world, event) {
  if (!world?.player || event?.type !== 'kill') return null;
  const player = world.player;
  if (event.victimId === player.id) return null;
  const ownKill = event.killerId === player.id;
  const assist = !ownKill && Array.isArray(event.assists) && event.assists.includes(player.id);
  const first = !!event.firstBlood;
  if (!ownKill && !assist && !first) return null;
  const model = killBannerModel(world, event);
  if (!model) return null;
  const kind = ownKill ? 'kill' : assist ? 'assist' : 'first';
  return {
    ...model,
    kind,
    assist,
    eventId: event.id ?? null,
    text: assist ? `助攻 · ${model.text}` : model.text
  };
}

export function createKillBannerQueue({ durationMs, maxPending = PERSONAL_BANNER_MAX_QUEUE, includeDeath = false } = {}) {
  let match = null, lastEventId = -1, seen = new WeakSet(), active = null, shownAt = null, pending = [];
  const priority = entry => entry.sticky ? 5 : entry.tier;

  function reset(world = null) {
    match = world;
    lastEventId = -1;
    seen = new WeakSet();
    active = null;
    shownAt = null;
    pending = [];
  }

  function nextIndex() {
    let best = 0;
    if (durationMs === undefined)
      for (let i = 1; i < pending.length; i++) if (priority(pending[i]) > priority(pending[best])) best = i;
    return best;
  }

  function mergeDeath(eventId, suffix) {
    const entry = [active, ...pending].find(item => item?.sticky && String(item.eventId) === String(eventId));
    if (!entry) return null;
    if (suffix) entry.text += ` · ${suffix}`;
    return entry;
  }

  function step(world, nowMs, { paused = false, clearedExternally = false } = {}) {
    if (world !== match) reset(world);
    if (!world || !world.player) return { active: null, changed: false, pendingCount: 0 };
    const { player } = world, events = world.events || [];
    const deathEvent = includeDeath && !player.alive
      ? events.findLast(event => event?.type === 'kill' && event.victimId === player.id) : null;

    for (const event of events) {
      if (!event) continue;
      if (event.id != null) {
        if (event.id <= lastEventId) continue;
        lastEventId = event.id;
      } else {
        if (seen.has(event)) continue;
        seen.add(event);
      }
      const death = event === deathEvent;
      const entry = death ? { ...killBannerModel(world, event), sticky: true, eventId: event.id } : killBannerEntry(world, event);
      if (!entry) continue;
      const tier = killBannerTier(entry.first, entry.assist);
      const timing = bannerTierTiming(tier);
      pending.push({ ...entry, tier, minLeft: timing.minStay * 1000, outMs: timing.out * 1000,
        remaining: entry.sticky ? Infinity : durationMs ?? timing.duration * 1000 });
      if (pending.length > maxPending) {
        // Keep a pending death over unrelated kills; otherwise retain the old FIFO overflow rule.
        const oldestOrdinary = pending.findIndex(item => !item.sticky);
        pending.splice(Math.max(0, oldestOrdinary), 1);
      }
    }

    if (world.winner) {
      const had = active !== null;
      active = null;
      shownAt = null;
      pending = [];
      return { active: null, changed: had, pendingCount: 0 };
    }

    let changed = false, preferChallenger = false;
    if (clearedExternally && active) {
      active = null;
      shownAt = null;
    }
    if (includeDeath && player.alive) {
      if (pending.some(entry => entry.sticky)) pending = pending.filter(entry => !entry.sticky);
      if (active?.sticky) { active = null; shownAt = null; changed = true; }
    }

    if (active && shownAt !== null) {
      const elapsed = Math.max(0, nowMs - shownAt);
      active.minLeft -= elapsed;
      active.remaining -= elapsed;
      shownAt = nowMs;
      const challenger = pending[nextIndex()];
      const canPreempt = challenger && priority(challenger) > priority(active) && active.minLeft <= 0;
      if (!active.exiting && durationMs === undefined && (active.remaining <= 0 || canPreempt)) {
        active.exiting = true;
        active.preempted = canPreempt;
        active.remaining = active.outMs;
      } else if (active.remaining <= 0) {
        preferChallenger = active.preempted;
        active = null;
        shownAt = null;
        changed = true;
      }
    }

    if (paused || (!player.alive && (!includeDeath || (!active && !pending.some(entry => entry.sticky))))) {
      if (shownAt !== null) changed = true;
      shownAt = null;
      return { active: null, changed, pendingCount: pending.length + (active ? 1 : 0) };
    }

    if (shownAt === null) {
      if (!active && pending.length) active = pending.splice(preferChallenger || !player.alive ? nextIndex() : 0, 1)[0];
      if (active) {
        shownAt = nowMs;
        changed = true;
      }
    }

    const challenger = pending[nextIndex()];
    const wakeIn = active && !active.exiting && durationMs === undefined && challenger && priority(challenger) > priority(active)
      ? Math.min(active.remaining, Math.max(0, active.minLeft)) : active?.remaining;
    return { active, changed, pendingCount: pending.length, wakeIn };
  }

  return { reset, step, mergeDeath };
}

function installCombatFeedback(document, readGame, portraitURL) {
  const view = document.defaultView || globalThis;
  const hud = document.querySelector('#hud'), banner = document.querySelector('#kill-banner');
  const first = banner.querySelector('#kb-first'), text = banner.querySelector('#kb-text');
  const killer = banner.querySelector('#kb-killer'), victim = banner.querySelector('#kb-victim');
  const healthBar = document.querySelector('#health-bar');
  const skills = [...hud.querySelectorAll('.sk-skill[data-skill], #flash, #heal, #recall')];
  const cooling = new Map();
  const skillFlashTimers = new Map();
  const queue = createKillBannerQueue({ includeDeath: true });
  let match, previousHp, wasAlive, bannerTimer, hitFlashTimer;

  banner.setAttribute('aria-live', 'polite');
  function face(element, heroId) {
    element.replaceChildren();
    if (!heroId) return;
    const img = document.createElement('img');
    img.src = portraitURL(heroId);
    img.alt = '';
    element.append(img);
  }

  function hidePersonal() {
    view.clearTimeout(bannerTimer);
    bannerTimer = undefined;
    if (banner.dataset.feedbackOwned !== '1') return;
    resetBannerOut(banner);
    delete banner.dataset.feedbackOwned;
    banner.hidden = true;
    hud.classList.remove('has-kill-banner');
  }

  function clearSkillFlash(button) {
    const timer = skillFlashTimers.get(button);
    if (timer !== undefined) {
      view.clearTimeout(timer);
      skillFlashTimers.delete(button);
    }
    button.classList.remove('is-cooldown-ready');
  }

  function pulse(element, className) {
    element.classList.remove(className);
    void element.offsetWidth;
    element.classList.add(className);
  }

  function pulseHitFlash() {
    view.clearTimeout(hitFlashTimer);
    pulse(healthBar, 'is-hit-flash');
    hitFlashTimer = view.setTimeout(() => {
      hitFlashTimer = undefined;
      healthBar.classList.remove('is-hit-flash');
    }, HIT_FLASH_MS);
  }

  function pulseSkillReady(button) {
    clearSkillFlash(button);
    pulse(button, 'is-cooldown-ready');
    skillFlashTimers.set(button, view.setTimeout(() => {
      skillFlashTimers.delete(button);
      button.classList.remove('is-cooldown-ready');
    }, SKILL_READY_FLASH_MS));
  }

  function syncBanners(world) {
    const game = readGame();
    if (!world || game?.screen !== 'battle' || game?.world !== world) return;
    const now = view.performance.now();
    const clearedExternally = banner.dataset.feedbackOwned === '1' && banner.hidden;
    const { active, changed, wakeIn } = queue.step(world, now, { clearedExternally });
    if (!active) {
      hidePersonal();
      return;
    }
    if (changed || banner.hidden || banner.dataset.feedbackOwned !== '1') {
      resetBannerOut(banner);
      banner.className = 'kill-banner';
      void banner.offsetWidth;
      banner.className = `kill-banner${active.sticky ? '' : ' is-personal'} ${active.tone}${active.assist ? ' is-assist' : ''}${active.first ? ' first' : ''}`;
      banner.dataset.feedbackOwned = '1';
      banner.dataset.killEventId = String(active.eventId ?? '');
      text.textContent = active.text;
      first.hidden = !active.first;
      face(killer, active.killerHeroId);
      face(victim, active.victimHeroId);
      banner.hidden = false;
      hud.classList.add('has-kill-banner');
    }
    if (active.exiting && !banner.classList.contains('is-out')) markBannerOut(banner, active.outMs);
    view.clearTimeout(bannerTimer);
    if (Number.isFinite(wakeIn)) bannerTimer = view.setTimeout(() => syncBanners(world), Math.max(1, Math.ceil(wakeIn)));
  }

  const controller = {
    syncBanners,
    mergeDeath(eventId, suffix) {
      const entry = queue.mergeDeath(eventId, suffix);
      if (!entry) return false;
      if (banner.dataset.feedbackOwned === '1' && banner.dataset.killEventId === String(eventId)) text.textContent = entry.text;
      return true;
    }
  };

  return () => {
    const game = readGame();
    const world = game?.world;
    if (world !== match || game?.screen !== 'battle') {
      match = world;
      previousHp = wasAlive = undefined;
      cooling.clear();
      queue.reset(world);
      hidePersonal();
      view.clearTimeout(hitFlashTimer);
      hitFlashTimer = undefined;
      healthBar.classList.remove('is-hit-flash');
      for (const button of skills) clearSkillFlash(button);
    }
    if (!world || game.screen !== 'battle') return;
    worldFeedback.set(world, controller);
    installDamageFloats(game.renderer);
    const { player } = world;
    if (!world.winner && wasAlive && player.hp < previousHp - .5) pulseHitFlash();
    if (!wasAlive && player.alive) {
      view.clearTimeout(hitFlashTimer);
      hitFlashTimer = undefined;
      healthBar.classList.remove('is-hit-flash');
    }
    previousHp = player.hp;
    for (const button of skills) {
      const locked = button.classList.contains('locked');
      const onCooldown = !locked && (button.classList.contains('on-cooldown') || button.classList.contains('channeling'));
      if (!player.alive || world.winner || locked || onCooldown) clearSkillFlash(button);
      // Recall has a channel but no cooldown. The other slots use app's cooldown edge.
      if (button.id !== 'recall' && wasAlive && player.alive && !world.winner && !locked &&
          cooling.get(button) && !onCooldown) pulseSkillReady(button);
      cooling.set(button, onCooldown);
    }
    wasAlive = player.alive;
    syncBanners(world);
  };
}

const GUIDE_STEPS = ['移动', '普攻补兵', '放技能', '回城与出装', '推塔', '获胜'];

function guideLesson(world, step, goals, touch) {
  const { player } = world;
  const late = world._teams[player.team].phase === 'late';
  switch (step) {
    case 0:
      return {
        text: touch ? '拖动左下角摇杆移动英雄。' : '按 W A S D 移动，或鼠标右键点地面。',
        target: '#joystick',
        done: dist(player, goals.origin) > 2
      };
    case 1: {
      const jungle = player.lane === 'jungle';
      const count = jungle ? goals.monsters : player.cs - goals.cs;
      const total = jungle ? 1 : 2;
      const attack = touch ? '轻点普攻键' : '按空格普攻';
      return {
        title: jungle ? '清理野怪' : GUIDE_STEPS[step],
        text: jungle ? `${attack}，击杀野区营地的怪物。` : `${attack}，给残血小兵最后一击。`,
        count: `${Math.min(count, total)}/${total}`,
        target: '#attack-button',
        done: count >= total
      };
    }
    case 2:
      return {
        text: touch ? '轻点一技能释放，按住拖动可以瞄准。' : '按 Q 瞄准，再点击释放一技能。',
        target: '.sk-q',
        done: player._castAt[0] !== goals.castAt
      };
    case 3: {
      const equipped = player.items.some(Boolean);
      const recall = touch ? '点回城按钮' : '按 B 回城';
      const buy = player.autoBuy ? '金币够了会自动购买，钱袋可打开商店。'
        : touch ? '点小地图下的钱袋购买装备。' : '按 P 打开商店购买装备。';
      return {
        text: goals.recalled ? buy : `${recall}，站定 5 秒返回泉水。之后可购置装备。`,
        count: `${Number(goals.recalled) + Number(equipped)}/2`,
        target: goals.recalled ? '#shop-bag' : '#recall',
        done: goals.recalled && equipped
      };
    }
    case 4:
      return {
        text: late ? '等己方小兵进塔再打塔，塔下没兵就退出来。' : '跟随己方兵线推进，等小兵承受塔的攻击再打塔。',
        done: world.entities.some(unit => unit.type === 'tower' && unit.team !== player.team && !unit.alive)
      };
    default:
      return { text: '沿同一路拆掉一塔、二塔和高地塔，再摧毁敌方水晶即可获胜。' };
  }
}

export const RESULT_BAR_ANIM_MS = 620;
export const RESULT_ROW_STAGGER_MS = 28;

function compareRatio(blue, red) {
  const b = Math.max(0, Number(blue) || 0);
  const r = Math.max(0, Number(red) || 0);
  const total = b + r;
  const bluePct = total > 0 ? Math.round((100 * b) / total) : 50;
  return {
    blue: b,
    red: r,
    bluePct,
    redPct: 100 - bluePct,
    lead: b > r ? 'blue' : r > b ? 'red' : 'even',
    diff: Math.abs(b - r)
  };
}

function formatCompactGold(value) {
  const n = Math.max(0, Math.round(Number(value) || 0));
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
}

/** Deterministic match MVP / SVP & peak metric model for the settlement screen. */
export function computeMatchMvp(world) {
  const heroes = (world?.entities || []).filter(e => e && e.type === 'hero');
  if (!heroes.length) {
    return { mvp: null, svp: null, peaks: { heroDamage: 0, damageTaken: 0, structureDamage: 0 }, rows: [] };
  }
  const num = v => Math.max(0, Number(v) || 0);
  const maxDmg = Math.max(0, ...heroes.map(h => num(h.heroDamage)));
  const maxTaken = Math.max(0, ...heroes.map(h => num(h.damageTaken)));
  const maxStruct = Math.max(0, ...heroes.map(h => num(h.structureDamage)));
  const teamKills = { blue: 0, red: 0 };
  for (const team of ['blue', 'red']) {
    const sum = heroes.filter(h => h.team === team).reduce((s, h) => s + num(h.kills), 0);
    teamKills[team] = Math.max(num(world?.score?.[team]), sum);
  }

  const rows = heroes.map((h, order) => {
    const kills = num(h.kills), deaths = num(h.deaths), assists = num(h.assists);
    const heroDamage = Math.round(num(h.heroDamage));
    const damageTaken = Math.round(num(h.damageTaken));
    const structureDamage = Math.round(num(h.structureDamage));
    const activity = kills + assists + heroDamage + damageTaken + structureDamage;
    const kp = teamKills[h.team] > 0 ? Math.min(100, Math.round((100 * (kills + assists)) / teamKills[h.team])) : 0;
    const score = kills * 2.6 + assists * 1.6 - deaths * 1.2 +
      (maxDmg > 0 ? (heroDamage / maxDmg) * 4.0 : 0) +
      (maxTaken > 0 ? (damageTaken / maxTaken) * 2.0 : 0) +
      (maxStruct > 0 ? (structureDamage / maxStruct) * 2.5 : 0);
    let tag = '全场焦点';
    if (maxDmg > 0 && heroDamage === maxDmg) tag = '输出最高';
    else if (maxStruct > 0 && structureDamage === maxStruct) tag = '推塔先锋';
    else if (maxTaken > 0 && damageTaken === maxTaken) tag = '承伤之盾';
    else if (kp >= 65) tag = `参团 ${kp}%`;
    return {
      id: h.id,
      heroId: h.heroId,
      name: h.name,
      team: h.team,
      isPlayer: world?.player?.id!=null?h.id===world.player.id:Boolean(h.isPlayer),
      kills,
      deaths,
      assists,
      kda: `${kills} / ${deaths} / ${assists}`,
      heroDamage,
      damageTaken,
      structureDamage,
      activity,
      kp,
      tag,
      score,
      order,
      isMvp: false,
      isSvp: false
    };
  });

  const pickBest = team => {
    const candidates = rows.filter(r => r.team === team && r.activity > 0);
    if (!candidates.length) return null;
    candidates.sort((a, b) =>
      (b.score - a.score) ||
      (b.kills - a.kills) ||
      (b.assists - a.assists) ||
      (a.deaths - b.deaths) ||
      (b.heroDamage - a.heroDamage) ||
      (Number(b.isPlayer) - Number(a.isPlayer)) ||
      (a.order - b.order)
    );
    return candidates[0];
  };

  let mvp = null, svp = null;
  if (world?.winner === 'blue' || world?.winner === 'red') {
    mvp = pickBest(world.winner);
    svp = pickBest(world.winner === 'blue' ? 'red' : 'blue');
    if (mvp) mvp.isMvp = true;
    if (svp) svp.isSvp = true;
  }

  return {
    mvp,
    svp,
    peaks: { heroDamage: maxDmg, damageTaken: maxTaken, structureDamage: maxStruct },
    rows
  };
}

/** Team & per-hero comparison bar model for the live scoreboard. */
export function scoreboardCompareModel(world) {
  const entities = world?.entities || [];
  const heroes = entities.filter(e => e && e.type === 'hero');
  const blueHeroes = heroes.filter(h => h.team === 'blue');
  const redHeroes = heroes.filter(h => h.team === 'red');
  const goldOf = h => Math.max(0, Math.floor(Number(h.goldEarned || h.gold) || 0));
  const blueGold = Math.round(blueHeroes.reduce((s, h) => s + Math.max(0, Number(h.goldEarned || h.gold) || 0), 0));
  const redGold = Math.round(redHeroes.reduce((s, h) => s + Math.max(0, Number(h.goldEarned || h.gold) || 0), 0));
  const blueKills = world?.score?.blue ?? blueHeroes.reduce((s, h) => s + Math.max(0, Number(h.kills) || 0), 0);
  const redKills = world?.score?.red ?? redHeroes.reduce((s, h) => s + Math.max(0, Number(h.kills) || 0), 0);
  const blueTowers = entities.filter(e => e && e.type === 'tower' && e.team === 'red' && !e.alive).length;
  const redTowers = entities.filter(e => e && e.type === 'tower' && e.team === 'blue' && !e.alive).length;

  const damageOf = h => Math.max(0, Math.round(Number(h.heroDamage) || 0));
  const maxDamage = Math.max(0, ...heroes.map(damageOf));
  const maxGold = Math.max(0, ...heroes.map(goldOf));
  const teamMax = {
    blue: Math.max(0, ...blueHeroes.map(goldOf)),
    red: Math.max(0, ...redHeroes.map(goldOf))
  };
  const mapHero = h => {
    const gold = goldOf(h);
    const damage = damageOf(h);
    return {
      id: h.id,
      heroId: h.heroId,
      name: h.name,
      team: h.team,
      isPlayer: Boolean(h.isPlayer),
      gold,
      damage,
      damagePercent: maxDamage ? Math.round(100 * damage / maxDamage) : 0,
      percent: maxGold > 0 ? Math.min(100, Math.round((100 * gold) / maxGold)) : 0,
      isGoldLeader: maxGold > 0 && gold === maxGold,
      isTeamLeader: teamMax[h.team] > 0 && gold === teamMax[h.team]
    };
  };

  return {
    kills: compareRatio(blueKills, redKills),
    gold: compareRatio(blueGold, redGold),
    towers: compareRatio(blueTowers, redTowers),
    maxGold,
    heroes: {
      blue: blueHeroes.map(mapHero),
      red: redHeroes.map(mapHero)
    }
  };
}

function makeCompareTrack(doc, bluePct, redPct) {
  const track = doc.createElement('div');
  track.className = 'r146-dual-bar';
  track.setAttribute('aria-hidden', 'true');
  const blueFill = doc.createElement('span');
  blueFill.className = 'r146-dual-blue';
  blueFill.style.setProperty('--pct', `${bluePct}%`);
  const redFill = doc.createElement('span');
  redFill.className = 'r146-dual-red';
  redFill.style.setProperty('--pct', `${redPct}%`);
  track.append(blueFill, redFill);
  return track;
}

/** Decorate #modal.result-modal with banner hierarchy, MVP/SVP badges & bar animations. */
export function decorateResultModal(modal, world, portraitURL) {
  if (!modal || !world || !modal.classList.contains('result-modal')) return false;
  const heroBanner = modal.querySelector('.result-hero');
  if (!heroBanner || heroBanner.querySelector('.result-banner-ornament')) return false;
  const doc = modal.ownerDocument || globalThis.document;
  modal.dataset.r146Result = '1';

  const won = world.winner === (world.player?.team || 'blue');
  modal.classList.toggle('is-victory', won);
  modal.classList.toggle('is-defeat', !won);

  // 1. Victory/Defeat banner layering: ornate wings + crest halo + MVP callout strip
  if (!heroBanner.querySelector('.result-banner-ornament')) {
    const ornament = doc.createElement('div');
    ornament.className = 'result-banner-ornament';
    ornament.setAttribute('aria-hidden', 'true');
    const leftWing = doc.createElement('span');
    leftWing.className = 'result-wing left';
    const rightWing = doc.createElement('span');
    rightWing.className = 'result-wing right';
    ornament.append(leftWing, rightWing);
    heroBanner.prepend(ornament);
  }

  const mvpData = computeMatchMvp(world);
  const compare = scoreboardCompareModel(world);
  if (mvpData.mvp && !heroBanner.querySelector('.result-mvp-strip')) {
    const strip = doc.createElement('div');
    strip.className = `result-mvp-strip team-${relativeTeam(mvpData.mvp.team, world.player?.team)}`;
    const crest = doc.createElement('span');
    crest.className = 'result-mvp-crest';
    crest.textContent = 'MVP';
    const avatar = doc.createElement('span');
    avatar.className = 'result-mvp-avatar';
    if (typeof portraitURL === 'function' && mvpData.mvp.heroId) {
      const img = doc.createElement('img');
      img.src = portraitURL(mvpData.mvp.heroId);
      img.alt = '';
      avatar.append(img);
    }
    const name = doc.createElement('strong');
    name.className = 'result-mvp-name';
    name.textContent = `${mvpData.mvp.name}${mvpData.mvp.isPlayer ? ' · 你' : ''}`;
    const kda = doc.createElement('span');
    kda.className = 'result-mvp-kda';
    kda.textContent = mvpData.mvp.kda;
    const tag = doc.createElement('em');
    tag.className = 'result-mvp-tag';
    tag.textContent = mvpData.mvp.tag;
    strip.append(crest, avatar, name, kda, tag);
    heroBanner.append(strip);
  }

  // 2. Summary stats dual-side comparison bars (kills & towers)
  const statCells = [...modal.querySelectorAll('.result-stats > div')];
  if (statCells.length >= 3) {
    if (!statCells[0].querySelector('.r146-dual-bar')) {
      statCells[0].append(makeCompareTrack(doc, compare.kills.bluePct, compare.kills.redPct));
    }
    if (!statCells[2].querySelector('.r146-dual-bar')) {
      statCells[2].append(makeCompareTrack(doc, compare.towers.bluePct, compare.towers.redPct));
    }
  }

  // 3. Table rows: stagger entrance, MVP/SVP row badges & animated peak-highlighted meters
  const byTeam = {
    blue: mvpData.rows.filter(r => r.team === 'blue'),
    red: mvpData.rows.filter(r => r.team === 'red')
  };
  let globalRow = 0;
  for (const team of ['blue', 'red']) {
    const trs = [...modal.querySelectorAll(`.result-table tbody.${team} tr`)];
    const teamRows = byTeam[team];
    trs.forEach((tr, idx) => {
      const info = teamRows[idx];
      tr.classList.add('r146-row');
      tr.style.setProperty('--row-i', String(globalRow));
      if (info?.isMvp) {
        tr.classList.add('is-mvp');
        const headCell = tr.querySelector('th');
        if (headCell && !headCell.querySelector('.result-mvp')) {
          const badge = doc.createElement('span');
          badge.className = 'result-mvp';
          badge.setAttribute('aria-label', '全场 MVP');
          badge.textContent = 'MVP';
          headCell.append(badge);
        }
      } else if (info?.isSvp) {
        tr.classList.add('is-svp');
        const headCell = tr.querySelector('th');
        if (headCell && !headCell.querySelector('.result-svp')) {
          const badge = doc.createElement('span');
          badge.className = 'result-svp';
          badge.setAttribute('title', '败方最佳表现');
          badge.setAttribute('aria-label', '败方 MVP');
          badge.textContent = 'SVP';
          headCell.append(badge);
        }
      }
      const meters = [...tr.querySelectorAll('.result-meter')];
      const values = info ? [info.heroDamage, info.damageTaken, info.structureDamage] : [0, 0, 0];
      const peaks = [mvpData.peaks.heroDamage, mvpData.peaks.damageTaken, mvpData.peaks.structureDamage];
      meters.forEach((td, mIdx) => {
        const bar = td.querySelector('i');
        if (bar) {
          bar.style.setProperty('--bar-delay', `${120 + globalRow * RESULT_ROW_STAGGER_MS + mIdx * 55}ms`);
        }
        if (peaks[mIdx] > 0 && values[mIdx] >= peaks[mIdx]) {
          td.classList.add('is-peak');
        }
      });
      globalRow++;
    });
  }
  return true;
}

function boardComparisons(cmp) {
  const leadLabel = cmp.gold.lead === 'even'
    ? '经济均势'
    : `${cmp.gold.lead === 'blue' ? '蓝' : '红'} +${formatCompactGold(cmp.gold.diff)}`;
  return [
    { key: 'kills', label: '击杀', data: cmp.kills, left: String(cmp.kills.blue), right: String(cmp.kills.red), note: '' },
    { key: 'gold', label: '团队经济', data: cmp.gold, left: formatCompactGold(cmp.gold.blue), right: formatCompactGold(cmp.gold.red), note: leadLabel },
    { key: 'towers', label: '推塔', data: cmp.towers, left: String(cmp.towers.blue), right: String(cmp.towers.red), note: '' }
  ];
}

// Update the leading text node itself. In particular, assigning textContent to a
// gold cell would also detach its comparison bar and replay its entrance.
function boardText(el, value) {
  const next = String(value);
  if (el.firstChild?.nodeType !== 3) el.prepend(next);
  else if (el.firstChild.data !== next) el.firstChild.data = next;
}
function boardPercent(el, key, percent) {
  const value = `${percent}%`;
  if (el.style.getPropertyValue(key) !== value) el.style.setProperty(key, value);
}

/** Patch an already decorated board. Only a new roster needs a fresh table. */
export function refreshScoreboard(content, world, clock, boardSlots) {
  const cmp = scoreboardCompareModel(world);
  const tables = [...content.querySelectorAll('.score-table')];
  if (!content.querySelector('.sb-compare') || tables.length !== 2) return false;
  for (const table of tables) {
    const models = cmp.heroes[table.dataset.team], rows = table.tBodies[0].rows;
    if (models.length !== rows.length || models.some((m, i) => rows[i].dataset.scoreId !== String(m.id))) return false;
  }
  boardText(content.querySelector('time'), clock);
  for (const s of boardComparisons(cmp)) {
    const item = content.querySelector(`.sb-compare-item.is-${s.key}`);
    boardText(item.querySelector('.is-blue'), s.left);
    boardText(item.querySelector('.is-red'), s.right);
    if (s.note) {
      const label = item.querySelector('.sb-compare-label');
      boardText(label, `${s.label} · ${s.note}`);
      const classes = `sb-compare-label lead-${s.data.lead}`;
      if (label.className !== classes) label.className = classes;
    }
    boardPercent(item.querySelector('.r146-dual-blue'), '--pct', s.data.bluePct);
    boardPercent(item.querySelector('.r146-dual-red'), '--pct', s.data.redPct);
  }
  for (const table of tables) {
    const team = table.dataset.team, heading = table.previousElementSibling;
    boardText(heading.querySelector('strong'), `${team === 'blue' ? '蓝方' : '红方'} · ${team === (world.player?.team || 'blue') ? '我方' : '敌方'}　${cmp.kills[team]}`);
    boardText(heading.querySelector('span'), `团队经济 ${cmp.gold[team].toLocaleString()}　推塔 ${cmp.towers[team]}`);
    cmp.heroes[team].forEach((model, i) => {
      const hero = world.getEntity(model.id), state = scoreboardRowState(hero);
      const row = table.tBodies[0].rows[i];
      const [name, level, kda, cs, items, damage, gold] = row.cells;
      boardText(level, hero.level);
      boardText(kda, `${hero.kills} / ${hero.deaths} / ${hero.assists}`);
      boardText(cs, hero.cs || 0);
      boardText(damage, model.damage.toLocaleString('zh-CN'));
      boardPercent(damage, '--share', model.damagePercent);
      boardText(gold, model.gold);
      const bar = gold.querySelector('.sb-gold-bar');
      bar.classList.toggle('is-leader', model.isGoldLeader);
      boardPercent(bar.firstElementChild, '--p', model.percent);

      row.classList.toggle('is-dead', state.dead);
      let badge = name.querySelector('.score-respawn');
      if (!state.dead) badge?.remove();
      else {
        if (!badge) {
          badge = content.ownerDocument.createElement('span');
          badge.className = 'score-respawn';
          name.append(badge);
        }
        boardText(badge, state.respawnText);
      }
      const equipLabel = `装备 ${state.itemCount}/6`;
      if (items.getAttribute('aria-label') !== equipLabel) items.setAttribute('aria-label', equipLabel);
      const slots = items.querySelectorAll('.score-slot');
      state.slots.forEach((id, slot) => {
        if (slots[slot].dataset.scoreItem !== (id || '')) slots[slot].outerHTML = boardSlots([id], true);
      });
    });
  }
  return true;
}

/** Decorate #modal.scoreboard-modal with team comparison bars, per-row economy bars & hover metadata. */
export function decorateScoreboardModal(modal, world, { animate = false } = {}) {
  if (!modal || !world || !modal.classList.contains('scoreboard-modal')) return false;
  const content = modal.querySelector('#board-content');
  if (!content) return false;
  const tables = [...content.querySelectorAll('.score-table')];
  if (!tables.length) return false;
  if (content.querySelector('.sb-compare')) return false;
  const doc = modal.ownerDocument || globalThis.document;
  content.classList.toggle('r146-animate', Boolean(animate));

  const cmp = scoreboardCompareModel(world);

  // 1. Insert opposing team comparison bar strip below .sb-head
  if (!content.querySelector('.sb-compare')) {
    const wrap = doc.createElement('div');
    wrap.className = 'sb-compare';
    wrap.setAttribute('aria-label', '双方关键指标对比');
    for (const s of boardComparisons(cmp)) {
      const item = doc.createElement('div');
      item.className = `sb-compare-item is-${s.key}`;
      const meta = doc.createElement('div');
      meta.className = 'sb-compare-meta';
      const blueVal = doc.createElement('b');
      blueVal.className = 'is-blue';
      blueVal.textContent = s.left;
      const title = doc.createElement('span');
      title.className = 'sb-compare-label';
      title.textContent = s.note ? `${s.label} · ${s.note}` : s.label;
      if (s.note) title.classList.add(`lead-${s.data.lead}`);
      const redVal = doc.createElement('b');
      redVal.className = 'is-red';
      redVal.textContent = s.right;
      meta.append(blueVal, title, redVal);
      item.append(meta, makeCompareTrack(doc, s.data.bluePct, s.data.redPct));
      wrap.append(item);
    }
    const head = content.querySelector('.sb-head');
    if (head && typeof head.after === 'function') head.after(wrap);
    else if (head && head.parentNode) head.parentNode.insertBefore(wrap, head.nextSibling);
    else content.prepend(wrap);
  }

  // 2. Annotate team tables, row player marker & per-hero gold comparison bar
  const teamOrder = ['blue', 'red'];
  tables.forEach((table, tIdx) => {
    const team = teamOrder[tIdx] || 'blue';
    table.dataset.team = team;
    const heroModels = cmp.heroes[team] || [];
    const header = table.querySelector('thead tr');
    if (header) {
      const damage = doc.createElement('th');
      damage.className = 'sb-damage';
      damage.textContent = '对英雄伤害';
      header.insertBefore(damage, header.lastElementChild);
    }
    const trs = [...table.querySelectorAll('tbody tr')];
    trs.forEach((tr, rIdx) => {
      const cells = [...tr.querySelectorAll('td')];
      if (cells[0]?.classList.contains('you')) tr.classList.add('is-you');
      const goldCell = cells[cells.length - 1];
      const model = heroModels[rIdx];
      if (goldCell && model && !goldCell.querySelector('.sb-gold-bar')) {
        const damage = doc.createElement('td');
        damage.className = 'sb-damage';
        damage.textContent = model.damage.toLocaleString('zh-CN');
        damage.style.setProperty('--share', `${model.damagePercent}%`);
        tr.insertBefore(damage, goldCell);
        goldCell.classList.add('sb-gold-cell');
        const bar = doc.createElement('span');
        bar.className = `sb-gold-bar${model.isGoldLeader ? ' is-leader' : ''}`;
        bar.setAttribute('aria-hidden', 'true');
        const fill = doc.createElement('i');
        fill.style.setProperty('--p', `${model.percent}%`);
        bar.append(fill);
        goldCell.append(bar);
      }
    });
  });
  return true;
}

function installSettleAndBoard(document, readGame, portraitURL) {
  const overlay = document.querySelector('#overlay');
  const dialog = document.querySelector('#modal');
  if (!overlay || !dialog) return () => {};
  let decorating = false;
  let wasHidden = overlay.hidden;
  let boardAnimated = false;

  const sync = () => {
    if (decorating) return;
    if (overlay.hidden) {
      wasHidden = true;
      boardAnimated = false;
      delete dialog.dataset.r146Result;
      dialog.classList.remove('is-victory', 'is-defeat');
      return;
    }
    const world = readGame()?.world;
    if (!world) return;
    decorating = true;
    try {
      if (dialog.classList.contains('result-modal')) {
        decorateResultModal(dialog, world, portraitURL);
      } else {
        delete dialog.dataset.r146Result;
        dialog.classList.remove('is-victory', 'is-defeat');
        if (dialog.classList.contains('scoreboard-modal')) {
          const shouldAnimate = wasHidden || !boardAnimated;
          if (decorateScoreboardModal(dialog, world, { animate: shouldAnimate })) {
            boardAnimated = true;
          }
        }
      }
      wasHidden = false;
    } finally {
      decorating = false;
    }
  };

  new MutationObserver(sync).observe(dialog, { childList: true, subtree: true });
  return sync;
}

// Original 32-unit outlines in Q, E, R, passive order. Both screens use
// iconSVG's existing canvas so button handlers and keyboard labels stay intact.
const skillPaths = {
  tank: [
    'M3 10h6M2 16h7M4 22h6M12 7l9-3 8 4-2 12-7 8-7-8zM17 11l6 5-6 5',
    'M16 3L4 8l2 12 10 9 10-9 2-12zM8 13l6 3m10-3-6 3M12 22l4-3 4 3',
    'M8 4h16l-2 11-6 6-6-6zM16 7v9m-3-3 3 3 3-3M3 17l5 5-5 3 10 2m16-10-5 5 5 3-10 2',
    'M16 3l7 7-7 8-7-8zM9 16c-11 6 25 6 14 0M5 19c-12 12 34 12 22 0'
  ],
  fighter: [
    'M5 28L24 4M14 8Q24 13 28 22L18 25Q20 16 9 14zM5 23l5 5',
    'M3 25Q6 8 26 5L15 13l5 1zM13 27l13-12-1 6 4-1-8 7',
    'M5 18A12 12 0 0 1 24 7l-1-5m1 5-6 1M27 14A12 12 0 0 1 8 25l1 5m-1-5 6-1M10 18l9-9-1 6 5-1-9 9 1-6z',
    'M5 26l5-7 4 4 6-9 3 4 5-12M21 8l7-2 1 7M4 16l8-11m-2 10 6-8'
  ],
  mage: [
    'M3 22Q11 3 19 17T29 9M3 15Q9 3 16 9M7 25q5-9 10-3M23 3v9m-4-5h8',
    'M28 13C25-2 3 3 4 17s22 14 21 1-16-10-14-1q2 6 7 2M15 15l3 4-4 2',
    'M3 7l13 6 13-6-7 10-6 2-6-2zM16 3v6M4 21l12 7 12-7M16 19v5',
    'M7 21V8l13-4v12M7 21a3 3 0 1 1-3-3h3M20 16a3 3 0 1 1-3-3h3M23 11q6 6-1 11M27 8q8 11-6 19'
  ],
  marksman: [
    'M5 27L27 5l-2 8-6-6 8-2M5 21v6h6M3 9Q23 9 23 29L10 22z',
    'M2 19L17 4l-2 8 14-4-11 10-8 2 4-5zM8 28l9-6 7-2-5 6z',
    'M16 3v25m-4-6 4 6 4-6M4 6l4 18-5-5m5 5 2-7M28 6l-4 18 5-5m-5 5-2-7',
    'M3 7h18l-4-4m4 4-4 4M7 16h22l-5-4m5 4-5 4M3 25h18l-4-4m4 4-4 4'
  ],
  assassin: [
    'M2 24L22 4l-5 11 13-6-20 19 5-11zM4 14l6-7m12 18 6-7',
    'M3 8l10 5 1 10-8-6zM16 2l4 10-4 8-4-8zM29 8l-10 5-1 10 8-6zM13 27h6',
    'M5 4l11 6 10 14-4 2L8 12zM27 4l-11 6-10 14 4 2 14-14zM4 20l10 9m14-9-10 9',
    'M5 19L20 4l7 1-1 7-15 15 2-10zM13 17l9-8M3 27l4-4m10 5 10-10'
  ]
};

export function decorateSkillIcons(container, heroId) {
  const paths = skillPaths[heroId];
  if (!paths) return;
  for (const button of container.querySelectorAll('[data-detail-skill], [data-skill]')) {
    const slot = button.dataset.detailSkill ?? button.dataset.skill;
    const path = paths[slot === 'passive' ? 3 : Number(slot)];
    const svg = button.querySelector('svg');
    if (svg && path) svg.innerHTML = `<path d="${path}" stroke="var(--skill-ink)" stroke-width="2.1"/>`;
  }
}

// The app owns the match and the tutorial setting. Upgrade its existing HUD nodes
// at the same boundaries it already publishes through the DOM.
export function installMatchHud(document, readGame, portraitURL) {
  const find = selector => document.querySelector(selector);
  const tutorial = find('#tutorial');
  const title = find('#tutorial-title'), text = find('#tutorial-text'), steps = find('#tutorial-steps');
  const count = find('#tutorial-count'), next = find('#tutorial-next');
  const battle = find('#battle'), modal = find('#overlay');
  const touch = document.defaultView.matchMedia('(pointer: coarse)');
  let world, goals, step = 0, active = false, highlighted = null;
  const setText = (node, value) => { if (node.textContent !== value) node.textContent = value; };

  const detail = find('#hero-detail'), controls = find('#skill-controls');
  if (detail) {
    new MutationObserver(() => {
      const selected = find('#roster [aria-selected="true"]');
      decorateSkillIcons(detail, selected?.dataset.hero);
    }).observe(detail, { childList: true });
  }
  if (controls) {
    // The app labels each skill after installing its default SVG.
    new MutationObserver(() => {
      decorateSkillIcons(controls, readGame()?.world?.player.heroId);
    }).observe(controls, { subtree: true, attributeFilter: ['aria-label'] });
  }

  function resetGuide(match) {
    const { x, y, cs, _castAt } = match.player;
    step = 0;
    goals = { origin: { x, y }, cs, castAt: _castAt[0], monsters: 0, recalled: false,
      eventId: match.events.at(-1)?.id ?? 0 };
  }

  function renderGuide() {
    const game = readGame();
    if (!game) return;
    if (world !== game.world) {
      world = game.world;
      active = !!world && !tutorial.hidden;
      if (world) resetGuide(world);
    }
    const visible = active && step < GUIDE_STEPS.length && game.screen === 'battle' && !world?.winner;
    if (tutorial.hidden === visible) tutorial.hidden = !visible;
    let target = null;
    if (visible) {
      for (let i = world.events.length - 1; i >= 0 && world.events[i].id > goals.eventId; i--) {
        const event = world.events[i];
        if (event.type === 'gold' && event.reason === 'monster' && event.unitId === world.player.id) goals.monsters++;
        if (event.type === 'recall' && event.team === world.player.team) goals.recalled = true;
      }
      goals.eventId = world.events.at(-1)?.id ?? goals.eventId;
      const isTouch = touch.matches || document.defaultView.navigator.maxTouchPoints > 0;
      let lesson = guideLesson(world, step, goals, isTouch);
      while (lesson.done && step < GUIDE_STEPS.length - 1) {
        step++;
        lesson = guideLesson(world, step, goals, isTouch);
      }
      setText(steps, `${step + 1}/${GUIDE_STEPS.length}`);
      setText(title, lesson.title ?? GUIDE_STEPS[step]);
      setText(text, lesson.text);
      setText(count, lesson.count ?? '');
      if (count.hidden === Boolean(lesson.count)) count.hidden = !lesson.count;
      setText(next, step === GUIDE_STEPS.length - 1 ? '收起引导' : '下一步');
      if (lesson.target && world.player.alive && modal.hidden) target = find(lesson.target);
    }
    if (target !== highlighted) {
      highlighted?.classList.remove('is-guide-target');
      highlighted = target;
      highlighted?.classList.add('is-guide-target');
    }
  }

  tutorial.addEventListener('click', event => {
    const id = event.target.id;
    if (id !== 'tutorial-next' && id !== 'close-tutorial') return;
    event.stopPropagation();
    if (id === 'tutorial-next') step++;
    else active = false;
    renderGuide();
  }, true);
  document.addEventListener('click', event => {
    if (event.target.id !== 'tutorial-replay' || !world) return;
    resetGuide(world);
    active = true;
    renderGuide();
  });
  document.addEventListener('change', event => {
    if (event.target.id !== 'setting-tutorial' || !world || readGame().screen !== 'battle') return;
    active = event.target.checked;
    if (active && step >= GUIDE_STEPS.length) resetGuide(world);
    renderGuide();
  });

  const loading = find('#loading'), panel = find('#match-loading');
  const progress = find('#loading-progress'), percent = find('#loading-percent');
  const blue = find('#loading-blue'), red = find('#loading-red'), tip = find('#loading-tip');
  const track = find('#loading-track'), stage = find('#loading-stage');
  const view = document.defaultView;
  let previousWorld, loadId = 0, closeTimer, decodeTimer, progressTimer, completionTimer, paintTimer, paintFrame;
  let middleTimer, middleFrame, deadlineTimer, deadlineFrame, interruptHold;
  document.addEventListener?.('visibilitychange', () => interruptHold?.());
  // A wide battle HUD can transiently expand a mobile layout viewport
  // beyond the glass. Keep this fixed panel on the visible viewport only.
  function fitLoadingPanel() {
    const vp = view?.visualViewport;
    if (!(vp?.width > 0 && vp.height > 0) || !panel.style) return;
    const x = Math.floor(vp.offsetLeft ?? 0), y = Math.floor(vp.offsetTop ?? 0);
    // If an axis needs no correction, let fixed inset:0 follow the layout
    // viewport immediately. A same-width resize can precede the height event.
    const layout = document.documentElement;
    const fitX = (vp.offsetLeft ?? 0) === 0 && vp.width === layout?.clientWidth;
    const fitY = (vp.offsetTop ?? 0) === 0 && vp.height === layout?.clientHeight;
    panel.style.left = fitX ? '' : x + 'px';
    panel.style.top = fitY ? '' : y + 'px';
    panel.style.width = fitX ? '' : Math.ceil((vp.offsetLeft ?? 0) + vp.width) - x + 'px';
    panel.style.height = fitY ? '' : Math.ceil((vp.offsetTop ?? 0) + vp.height) - y + 'px';
  }
  function refitVisiblePanel() { if (!panel.hidden) fitLoadingPanel(); }
  view?.visualViewport?.addEventListener?.('resize', refitVisiblePanel);
  view?.visualViewport?.addEventListener?.('scroll', refitVisiblePanel);
  let shown = 0, target = 0, shownAt = 0;
  const portraitTimeout = 2200;
  const progressDuration = 900, minVisible = 1350, finalHold = 300, finalPaintTimeout = 500;
  const middleHold = 200, middlePaintTimeout = 400, closeDeadline = 2500;
  const hasClock = typeof view?.performance?.now === 'function';

  // Keep the native timer path, but also let a battle RAF service overdue
  // tasks when the renderer monopolizes timer turns. Each task is consumed
  // once, and a task created in this pass is not run in the same pass.
  const loadingTasks = new Map();
  function queueTask(callback, delay, { frameEligible = true, meter = false } = {}) {
    const task = {
      due: hasClock ? view.performance.now() + Math.max(0, delay) : Infinity,
      frameEligible,
      run() {
        if (loadingTasks.get(id) !== task) return;
        cancelTask(id);
        callback();
      }
    };
    const id = setTimeout(task.run, delay);
    loadingTasks.set(id, task);
    // Battle completion can outlive both RAF and ordinary timer turns.
    // Race the same one-shot task on the browser's prioritized queue,
    // including holds armed before portrait readiness. Keep meter ticks
    // at normal priority so they cannot crowd out paint or input.
    if (loading.hidden && !meter && view?.scheduler?.postTask) {
      view.scheduler.postTask(() => {
        // A scheduler wake is a hint, not the task's clock. Leave early
        // wakes armed on the timer and RAF paths until the hold is due.
        if (!hasClock || view.performance.now() >= task.due) task.run();
      }, { priority: 'user-blocking', delay: Math.ceil(delay) });
    }
    return id;
  }
  function cancelTask(id) {
    loadingTasks.delete(id);
    clearTimeout(id);
  }
  function serviceLoadingTasks() {
    const now = view.performance.now();
    const due = [...loadingTasks.values()].filter(task => task.frameEligible && task.due <= now);
    due.sort((a, b) => a.due - b.due);
    for (const task of due) task.run();
  }

  // Preserve native milestones for assistive technology. Interpolate only the
  // visible meter, never crossing a stage boundary before its signal.
  function paintProgress(value) {
    if (hasClock && (shown !== value || value === 0)) shownAt = view.performance.now();
    shown = value;
    setText(stage, value === 100 ? '准备就绪' : value >= 50 ? '点亮星辉与光影…' : '汇聚星辰…');
    setText(percent, `${value}%`);
    track?.style?.setProperty('--loaded', `${value}%`);
  }
  function animateProgress(onComplete, onMiddle, onExpire) {
    const start = view.performance.now();
    let last = start, value = shown;
    function draw() {
      if (panel.hidden || onExpire?.()) return;
      const now = view.performance.now();
      const elapsed = Math.max(0, now - start);
      // A slow or missing portrait can consume the remaining wait budget.
      const ceiling = target === 0 ? 48 * elapsed / (elapsed + 145)
        : target + Math.max(0, 99 - target) * Math.min(1, elapsed / portraitTimeout);
      // Advance at the same rate as the normal 60fps meter, not per rendered
      // frame. Timers keep updating even if the battle renderer stops RAF.
      value = Math.min(ceiling, value + Math.max(0, now - last) * 100 / progressDuration);
      // Completion owns the 100% paint: a late timer must not jump over the
      // readable middle of the battle-stage meter.
      if (value >= 100 && onComplete) {
        onComplete();
        return;
      }
      paintProgress(Math.floor(value));
      if (shown >= 50) onMiddle?.();
      if (panel.hidden) return;
      last = now;
      progressTimer = queueTask(draw, 16, { meter: true });
    }
    progressTimer = queueTask(draw, 16, { meter: true });
  }
  function stopProgress() {
    interruptHold = undefined;
    for (const id of loadingTasks.keys()) cancelTask(id);
    for (const frame of [middleFrame, paintFrame, deadlineFrame]) {
      if (frame != null) view.cancelAnimationFrame(frame);
    }
    middleFrame = paintFrame = deadlineFrame = undefined;
  }
  // GAP-184: orig-ref @1549152, is-closing fades out over .4s.
  // Keep the empty #loading element as the load-state signal, not the visual panel.
  function hideLoadingPanel() {
    stopProgress();
    panel.hidden = true;
    panel.classList.remove('is-closing');
  }
  const setProgress = value => {
    target = progress.value = value;
    if (value === 0 || !hasClock) paintProgress(value);
  };

  const laneNames = { top: '上路', mid: '中路', bot: '下路', jungle: '打野' };
  const redLaneNames = { ...laneNames, top: laneNames.bot, bot: laneNames.top };
  function renderMatchInfo(hero, difficulty) {
    const level = { easy: '简单', normal: '普通', hard: '困难' }[difficulty] || '普通';
    setText(find('#loading-hero'), hero.name + ' · ' + hero.role);
    setText(find('#loading-difficulty'), level);
    setText(find('#loading-enemy'), readGame()?.coopTeam ? '' : level);
  }

  function renderTeam(list, heroes) {
    const badge = hero => hero.isPlayer ? '你' : hero.isHuman ? '玩家' : 'AI';
    // Preserve decoded preview images when the real match confirms the lineup.
    if (list.children?.length === heroes.length && heroes.every((hero, i) => {
      const card = list.children[i];
      return card.firstChild.src === portraitURL(hero.heroId) && card.querySelector('.loading-name').textContent === hero.name &&
        card.classList.contains('is-player') === !!hero.isPlayer &&
        (!hero.isHuman || card.querySelector('.loading-badge').textContent === badge(hero));
    })) return Array.from(list.children, card => card.firstChild);
    const displayLanes = readGame()?.coopTeam === 'red' ? redLaneNames : laneNames;
    const cards = heroes.map(hero => {
      const card = document.createElement('li');
      const img = document.createElement('img');
      const info = HEROES.find(h => h.id === hero.heroId);
      img.src = portraitURL(hero.heroId);
      img.alt = '';
      card.classList.toggle('is-player', !!hero.isPlayer);
      function field(tag, className, text) {
        const el = document.createElement(tag);
        el.className = className;
        el.textContent = text;
        return el;
      }
      card.append(img,
        field('b', 'loading-badge', badge(hero)),
        field('em', 'loading-role role-' + info.id, info.role),
        field('span', 'loading-name', hero.name),
        field('small', 'loading-title', info.title),
        field('small', 'loading-lane lane-' + info.lane, displayLanes[info.lane]));
      return card;
    });
    list.replaceChildren(...cards);
    return cards.map(card => card.firstChild);
  }

  // Decode during the preview, before the GPU prewarm. Only reuse promises
  // for the very same image nodes when the actual roster is confirmed.
  let previewDecodes;
  async function decodePortrait(img) { await img.decode(); }
  function renderLoading() {
    const game = readGame();
    if (!game) return;
    const id = ++loadId;
    stopProgress();
    panel.classList.remove('is-closing');
    fitLoadingPanel();
    const onlineTeam = game.coopTeam;
    if (onlineTeam) {
      setText(find('#loading-blue-side'), onlineTeam === 'blue' ? '我方' : '敌方');
      setText(find('#loading-red-side'), onlineTeam === 'red' ? '我方' : '敌方');
    }
    if (!loading.hidden) {
      previousWorld = game.world;
      // Mirror the selected-first order in World while the renderer starts.
      const selectedId = find('#roster [aria-selected="true"]')?.dataset?.hero || 'fighter';
      const selected = HEROES.find(hero => hero.id === selectedId) || HEROES[0];
      renderMatchInfo(selected, find('[data-difficulty][aria-checked="true"]')?.dataset?.difficulty);
      const order = [selected, ...HEROES.filter(hero => hero !== selected)];
      const preview = team => order.map(hero => ({
        ...hero, heroId: hero.id, isPlayer: team === (onlineTeam || 'blue') && hero === selected,
      }));
      const cache = previewDecodes = new WeakMap();
      for (const img of [...renderTeam(blue, preview('blue')), ...renderTeam(red, preview('red'))]) {
        const decoding = decodePortrait(img);
        cache.set(img, decoding);
        decoding.catch(() => cache.delete(img));
      }
      setText(tip, '小贴士 · 等己方小兵进入塔下，再跟上打塔。');
      setProgress(0);
      panel.hidden = false;
      if (hasClock) animateProgress();
      return;
    }
    if (game.screen !== 'battle' || game.world === previousWorld) {
      hideLoadingPanel();
      return;
    }
    const match = game.world;
    renderMatchInfo(HEROES.find(hero => hero.id === match.player.heroId), match.options?.difficulty);
    // Resume can toggle hidden twice in the same task.
    if (panel.hidden) {
      panel.hidden = false;
      setProgress(0);
      setText(tip, '小贴士 · 等己方小兵进入塔下，再跟上打塔。');
    }
    const started = hasClock ? view.performance.now() : 0;
    const current = () => id === loadId && readGame().world === match && readGame().screen === 'battle' && !panel.hidden;
    let fadeScheduled = false, completionRequested = false, middleStarted = false, middleReady = false;
    // The portrait timeout itself can be overdue. Anchor the hard deadline
    // at battle entry, then only tighten it when native readiness arrives.
    // The budget is at most 2200 + 2500ms, never restarted by a late decode.
    let deadline = hasClock ? started + portraitTimeout + closeDeadline : Infinity;
    // Decode completion is not presentation: a covered or backgrounded
    // lineup must not spend the readable hold. Keep the existing absolute
    // deadline for missing frames, broken layouts and suspended pages.
    let visibleFrom = started, visibleFrames = 0;
    const canProbe = hasClock && typeof document.elementFromPoint === 'function' &&
      typeof view.getComputedStyle === 'function' && typeof panel.getBoundingClientRect === 'function';
    function interrupt() {
      visibleFrames = 0;
      visibleFrom = null;
    }
    if (canProbe) interruptHold = interrupt;
    function exposed(el) {
      if (!el) return false;
      const r = el.getBoundingClientRect(), s = view.getComputedStyle(el);
      const viewport = view.visualViewport;
      const left = viewport?.offsetLeft ?? 0, top = viewport?.offsetTop ?? 0;
      const right = left + (viewport?.width ?? view.innerWidth);
      const bottom = top + (viewport?.height ?? view.innerHeight);
      const fits = el === panel
        ? r.left <= left && r.top <= top && r.right >= right && r.bottom >= bottom
        : r.left >= left && r.top >= top && r.right <= right && r.bottom <= bottom;
      return fits && s.display !== 'none' && s.visibility === 'visible' && +s.opacity >= .95 &&
        r.width > 0 && r.height > 0 &&
        el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
    }
    function sampleLineup(frame) {
      if (!canProbe || target !== 100 || panel.classList.contains('is-closing')) return;
      if (document.hidden || blue.children.length !== HEROES.length || red.children.length !== HEROES.length ||
          !exposed(panel) || !exposed(blue) || !exposed(red) || !exposed(percent) || !exposed(track)) {
        interrupt();
      } else if (frame && visibleFrames < 2) {
        // The second RAF follows a paint opportunity. A single RAF or
        // timer-only browser still has an independent route to closure.
        visibleFrames++;
        visibleFrom = view.performance.now();
      } else if (visibleFrom == null) visibleFrom = view.performance.now();
    }
    function expire() {
      if (!current() || !hasClock || view.performance.now() < deadline) return false;
      if (target < 100) setProgress(100);
      paintProgress(100);
      hideLoadingPanel();
      return true;
    }
    function enforceDeadline() {
      if (!current() || expire()) return;
      deadlineTimer = queueTask(enforceDeadline, Math.ceil(deadline - view.performance.now()));
    }
    function armDeadline() {
      cancelTask(deadlineTimer);
      deadlineTimer = queueTask(enforceDeadline, Math.max(0, Math.ceil(deadline - view.performance.now())));
    }
    // Keep each wake-up one-shot. A frame scheduler may defer recurring
    // callbacks through a timer, which would stall both recovery paths.
    function armFrame() {
      deadlineFrame = view.requestAnimationFrame(() => watchFrame());
    }
    function watchFrame() {
      if (!current() || expire()) return;
      deadlineFrame = undefined;
      sampleLineup(true);
      serviceLoadingTasks();
      if (current() && !expire()) armFrame();
    }
    function noteMiddle() {
      if (!current() || middleStarted || expire()) return;
      middleStarted = true;
      let holding = false;
      function release() {
        if (!current() || middleReady || expire()) return;
        middleReady = true;
        cancelTask(middleTimer);
        if (middleFrame != null) view.cancelAnimationFrame(middleFrame);
        middleFrame = undefined;
        if (completionRequested) finishWhenPaced();
      }
      // If no RAF arrives, keep the timer-only path bounded. Otherwise start
      // the readable hold in a task *after* the witnessing RAF, not when the
      // DOM text was assigned (or before the rest of that frame has drawn).
      function beginMiddleHold() {
        if (!current() || middleReady || holding || expire()) return;
        holding = true;
        cancelTask(middleTimer);
        if (middleFrame != null) view.cancelAnimationFrame(middleFrame);
        middleFrame = undefined;
        middleTimer = queueTask(release, middleHold);
      }
      middleTimer = queueTask(release, middlePaintTimeout);
      if (view?.requestAnimationFrame) {
        middleFrame = view.requestAnimationFrame(() => {
          if (!current() || middleReady || expire()) return;
          cancelTask(middleTimer);
          // Do not let the RAF task pump run this zero-delay task in the
          // witnessing batch. If timers starve, the NEXT native RAF may
          // start the hold instead, after that batch's paint opportunity.
          middleTimer = queueTask(beginMiddleHold, 0, { frameEligible: false });
          middleFrame = view.requestAnimationFrame(beginMiddleHold);
        });
      }
    }
    function finishWhenPaced() {
      if (!current() || fadeScheduled || expire()) return;
      // The watchdog may have stopped the meter at 75 (or an earlier
      // ordinary value). Its final jump must obey the same 1% / 9ms rate
      // as draw(), not just the minimum middle hold. Leave one meter tick
      // for publication/observer ordering on large catch-up jumps.
      const delta = 100 - shown;
      const elapsed = Math.max(0, view.performance.now() - shownAt);
      const wait = delta > 15 ? delta * progressDuration / 100 + 16 - elapsed : 0;
      if (wait > 0) completionTimer = queueTask(finishWhenPaced, wait);
      else scheduleFade();
    }
    function publishMiddle() {
      if (!current() || expire()) return;
      const elapsed = Math.max(0, view.performance.now() - shownAt);
      const reachable = shown + Math.max(15, Math.floor((elapsed - 16) * 100 / progressDuration));
      // A watchdog firing just after a partial tick must not introduce
      // another large jump to 75 in the same turn.
      if (reachable < 50) {
        completionTimer = queueTask(publishMiddle, (50 - shown) * progressDuration / 100 + 16 - elapsed);
        return;
      }
      paintProgress(Math.max(shown, Math.min(75, reachable)));
      noteMiddle();
    }
    function requestCompletion() {
      if (!current() || completionRequested || expire()) return;
      completionRequested = true;
      cancelTask(progressTimer);
      cancelTask(completionTimer);
      if (!middleStarted) publishMiddle();
      if (middleReady) finishWhenPaced();
    }
    function scheduleFade() {
      if (!current() || fadeScheduled || expire()) return;
      fadeScheduled = true;
      cancelTask(progressTimer);
      cancelTask(completionTimer);
      paintProgress(100);
      // Preserve a paint opportunity for the 100% label before its hold,
      // but never make the fade depend on another animation frame arriving.
      let holding = false;
      function beginHold() {
        if (!current() || holding || expire()) return;
        holding = true;
        cancelTask(paintTimer);
        if (paintFrame != null) view.cancelAnimationFrame(paintFrame);
        paintFrame = undefined;
        function remainingHold() {
          if (!hasClock) return 0;
          if (visibleFrom == null) return 50;
          return Math.ceil(minVisible - (view.performance.now() - visibleFrom));
        }
        function tryFade() {
          if (!current() || expire()) return;
          sampleLineup(false);
          const remaining = remainingHold();
          if (remaining > 0) {
            closeTimer = queueTask(tryFade, remaining);
            return;
          }
          panel.classList.add('is-closing');
          closeTimer = queueTask(() => {
            if (current()) hideLoadingPanel();
          }, 400);
        }
        closeTimer = queueTask(tryFade, hasClock ? Math.max(finalHold, remainingHold()) : minVisible);
      }
      if (view?.requestAnimationFrame) {
        paintTimer = queueTask(beginHold, finalPaintTimeout);
        paintFrame = view.requestAnimationFrame(() => {
          if (!current() || holding || expire()) return;
          cancelTask(paintTimer);
          paintTimer = queueTask(beginHold, 0, { frameEligible: false });
          paintFrame = view.requestAnimationFrame(beginHold);
        });
      } else beginHold();
    }
    if (hasClock) {
      armDeadline();
      animateProgress(requestCompletion, noteMiddle, expire);
      if (view?.requestAnimationFrame) armFrame();
    }
    if (match.player.lane === 'jungle') setText(tip, '小贴士 · 清理野怪可以获得金币和经验。');
    setProgress(50);
    const team = side => match.entities.filter(unit => unit.type === 'hero' && unit.team === side)
      .map(unit => onlineTeam ? { ...unit, isPlayer: unit.id === match.player.id, isHuman: unit.isHuman || unit.isPlayer } : unit);
    const images = [...renderTeam(blue, team('blue')), ...renderTeam(red, team('red'))]
      .map(img => previewDecodes?.get(img) ?? decodePortrait(img));
    previewDecodes = undefined;
    let settled = 0;
    const ready = Promise.allSettled(images.map(image => image.finally(() => {
      if (id === loadId && target < 100) target = 50 + Math.floor(46 * ++settled / images.length);
    })));
    // Portraits are optional once the world is playable.
    const timeout = new Promise(resolve => { decodeTimer = queueTask(resolve, portraitTimeout); });
    Promise.race([ready, timeout]).then(() => {
      if (!current()) return;
      cancelTask(decodeTimer);
      setProgress(100);
      // Native ready may shorten, but never extend, the battle-entry
      // budget. Both a timer and the independent RAF pump enforce it.
      if (hasClock) {
        visibleFrom = view.performance.now();
        deadline = Math.min(deadline, visibleFrom + closeDeadline);
        if (expire()) return;
        armDeadline();
        // Decoding runs alongside the meter. A late ready signal must not
        // start a second 900ms wait or depend on another meter tick.
        const remaining = started + progressDuration - view.performance.now();
        if (remaining <= 0) requestCompletion();
        else completionTimer = queueTask(requestCompletion, remaining);
      } else scheduleFade();
    });
  }

  const renderFeedback = installCombatFeedback(document, readGame, portraitURL);
  const renderSettleAndBoard = installSettleAndBoard(document, readGame, portraitURL);

  document.addEventListener('keydown', event => {
    if (panel.hidden) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
  new MutationObserver(() => {
    renderGuide();
    renderFeedback();
  }).observe(find('#match-time'), { childList: true });
  new MutationObserver(renderGuide).observe(tutorial, {
    attributes: true, attributeFilter: ['hidden'], childList: true, subtree: true
  });
  const screenObserver = new MutationObserver(() => {
    if (battle.hidden && loading.hidden) {
      ++loadId;
      hideLoadingPanel();
    }
    renderGuide();
    renderFeedback();
    renderSettleAndBoard();
  });
  screenObserver.observe(battle, { attributes: true, attributeFilter: ['hidden'] });
  screenObserver.observe(modal, { attributes: true, attributeFilter: ['hidden'] });
  new MutationObserver(renderLoading).observe(loading, { attributes: true, attributeFilter: ['hidden'] });
}
