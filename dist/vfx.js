import { relativeTeam } from './minimap.js';

// Only these legacy action colors encode faction. Hero/element accents,
// status tones and neutral effects keep their authored palette.
const ALLEGIANCE_FX = {
  projectile: ['#91d7ff', '#ff9286'],
  death: ['#86bdff', '#ff9d98'],
};
export function viewerEffectColor(fx, viewerTeam) {
  const colors = ALLEGIANCE_FX[fx.kind];
  if (viewerTeam !== 'red' || !colors || (fx.team !== 'blue' && fx.team !== 'red')) return fx.color;
  const canonical = fx.team === 'blue' ? 0 : 1;
  return fx.color === colors[canonical] ? colors[1 - canonical] : fx.color;
}

export const ENV_FX = { bigRadius: .7, rippleMove: .25, rippleIdle: 1.2, rippleDash: .12, leafCount: 6, landDustCount: 8, landSplashCount: 10 };

export class EnvFxTracker {
  constructor() { this.state = new Map(); }
  reset() { this.state.clear(); }

  update(snapshots, dt) {
    dt = Number.isFinite(+dt) ? Math.max(0, +dt) : 0;
    const events = [], seen = new Set();
    for (const s of snapshots) {
      const { id, x, y, radius, alive, moving, inRiver, motion, vanished } = s;
      // Invisible frames cannot establish ground contact or a pending landing.
      if (!alive || vanished || motion === 'vanish') continue;
      seen.add(id);
      const bushId = motion === 'leap' ? -1 : s.bushId;
      let state = this.state.get(id);
      const first = !state;
      if (first) {
        state = { x, y, bushId, motion, inRiver, rippleAcc: 0 };
        this.state.set(id, state);
      }
      // Unit displacement gives a bounded direction even on a long frame.
      const prevX = state.x, prevY = state.y;
      const dx = x - prevX, dy = y - prevY;
      const distance = Math.hypot(dx, dy);
      const dirX = distance > .001 ? dx / distance : 0;
      const dirY = distance > .001 ? dy / distance : 0;
      state.x = x;
      state.y = y;
      const emit = (type, count, extra = {}) => events.push({ type, id, x, y, radius, count, dirX, dirY, ...extra });
      if (!first && bushId !== state.bushId) {
        emit('bush-leaf', ENV_FX.leafCount, { bushId, prevBushId: state.bushId, prevX, prevY });
      }
      state.bushId = bushId;

      let landSplash = false;
      if (!first && motion === null && (state.motion === 'dash' || state.motion === 'roll' || state.motion === 'leap')) {
        if (inRiver) {
          emit('land-splash', ENV_FX.landSplashCount, { motion: state.motion });
          landSplash = true;
        } else if (radius >= ENV_FX.bigRadius) {
          emit('land-dust', ENV_FX.landDustCount, { motion: state.motion });
        }
      }

      if (!inRiver || landSplash || motion === 'leap') {
        state.rippleAcc = 0;
      } else {
        const dashing = motion === 'dash' || motion === 'roll';
        const period = dashing ? ENV_FX.rippleDash : moving ? ENV_FX.rippleMove : ENV_FX.rippleIdle;
        const wade = () => {
          emit('wade-ripple', 1);
          if (dashing) emit('wade-droplet', 3);
          else if (radius >= ENV_FX.bigRadius) emit('wade-droplet', 2);
        };
        if (first || !state.inRiver) {
          wade();
          state.rippleAcc = 0;
        } else {
          state.rippleAcc += dt;
          let n = 0;
          while (state.rippleAcc + 1e-9 >= period && n < 4) {
            wade();
            state.rippleAcc = Math.max(0, state.rippleAcc - period);
            n++;
          }
          if (n === 4) state.rippleAcc = 0;
        }
      }
      state.inRiver = inRiver;
      state.motion = motion;
    }
    for (const id of this.state.keys()) {
      if (!seen.has(id)) this.state.delete(id);
    }
    return events;
  }
}

// Procedural hero-specific VFX engine shared by WebGL2 (render3d.js) and Canvas2D (render.js).
// Purely visual: interpolates dashes/leaps/projectiles and drives decals, 3D shapes, ribbons and particles
// without altering any simulation state, damage, timing, or hit detection.

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

/** Hero palettes aligned with reference color tiers (orig-ref ws.panyue @769776, ws.chijin @769850, ws.xingli @769925, ws.fengling @770003, ws.yeque @770080). */
export const VFX_PALETTES = {
  tank: {
    glow: '#ff9218',
    hot: '#ffc44e',
    deep: '#d9580a',
    accent: '#f2b75a',
    dark: '#2e2218',
    bronze: '#e0a848',
    dust: '#b8a688',
    dustDark: '#7a6c56',
    earth: '#9a7c58',
    earthDark: '#5b4731',
  },
  fighter: {
    glow: '#ff5a1e',
    hot: '#ffae38',
    deep: '#cc1e12',
    accent: '#ff9428',
    dark: '#26100e',
    spark: '#ffc060',
    spinOrange: '#e8b070',
    sand: '#d8c49a',
    dust: '#b8a688',
    dustDark: '#7a6c56',
  },
  mage: {
    glow: '#8cc4ff',
    hot: '#f2f8ff',
    deep: '#3a4a9c',
    accent: '#ffd98a',
    dark: '#141a3c',
    stringGold: '#ffe2a0',
    plume: '#fbfaf4',
    sand: '#d8c49a',
    sandDark: '#9a8460',
  },
  assassin: {
    glow: '#8a5cf0',
    hot: '#e8f0ff',
    deep: '#3a2a78',
    steel: '#bfe9e2',
    ink: '#0e0a16',
    cinnabar: '#c8322a',
    silk: '#f0e6cc',
    paper: '#cdbf88',
  },
  marksman: {
    glow: '#2ee096',
    hot: '#7ef6be',
    deep: '#1f9670',
    accent: '#e9c46a',
    dark: '#0e3428',
    plume: '#fbfaf4',
    grass: '#a8c060',
    stone: '#d0ccc4',
    stoneDark: '#8a8680',
    dust: '#c4b89c',
  },
  common: {
    aimMain: '#2ab8ff',
    aimBright: '#6fd8ff',
    aimCancel: '#ff4a3a',
    aimCancelBright: '#ff8a7d',
    teleEnemy: '#ff4a3a',
    teleAlly: '#32d6a0',
    physWarm: '#ffb866',
    physDeep: '#ff7a20',
    magicIce: '#8cc4ff',
    magicDeep: '#4c7ef0',
    critGold: '#ffd866',
    critDeep: '#ff881a',
  },
};

/** Compute normalized aiming indicator geometry for all 5 cast types (ref: orig-ref MP @817553). */
export function aimGeometry(aim, player, entities = []) {
  if (!aim || !player || !player.alive) return null;
  const cancel = aim.cancel === true;
  const castType = aim.castType || 'position';
  const range = Math.max(1, Number(aim.range) || 6);
  const radius = Math.max(.6, Number(aim.radius) || 1.4);
  const width = Math.max(.6, Number(aim.width) || 1.6);
  const angle = Number(aim.angle) > 0 ? Number(aim.angle) : Math.PI * .6;
  const ax = Number.isFinite(aim.x) ? aim.x : player.x + Math.cos(player.facing || 0) * range;
  const ay = Number.isFinite(aim.y) ? aim.y : player.y + Math.sin(player.facing || 0) * range;
  let dx = ax - player.x, dy = ay - player.y, dist = Math.hypot(dx, dy);
  if (dist < 1e-4) { dx = Math.cos(player.facing || 0); dy = Math.sin(player.facing || 0); dist = 1; }
  const dirX = dx / dist, dirY = dy / dist;
  const yaw = Math.atan2(dirY, dirX);
  const clampedDist = Math.min(dist, range);
  const targetX = player.x + dirX * clampedDist, targetY = player.y + dirY * clampedDist;
  let targetEntity = null;
  if (castType === 'target' && aim.targetId != null) {
    targetEntity = entities.find(e => e.id === aim.targetId && e.alive) || null;
  }
  return {
    castType,
    cancel,
    color: cancel ? VFX_PALETTES.common.aimCancel : VFX_PALETTES.common.aimMain,
    bright: cancel ? VFX_PALETTES.common.aimCancelBright : VFX_PALETTES.common.aimBright,
    x: player.x,
    y: player.y,
    dirX,
    dirY,
    yaw,
    range,
    radius,
    width,
    angle,
    targetX,
    targetY,
    targetEntity,
  };
}

/**
 * Merge same-source non-crit floating damage numbers within 0.3 s and compute anti-overlap stagger/lift
 * plus crit styling (31 px italic with '!'). (Ref: orig-ref Ez @923819).
 */
export const RING_GAP_HALF = 0.42;
export const RING_TICK_COUNT = 12;
export const RING_TICK_SPEED = 0.9;
export const RING_TICK_R = 0.82;
export const RING_TICK_HALF = 0.07;
export const RING_TICK_WIDTH = 0.10;

export function groundRingPlan({ role = 'ally', yaw = 0, time = 0 } = {}) {
  if (role !== 'player' && role !== 'ally' && role !== 'enemy' && role !== 'minion') role = 'ally';
  if (!Number.isFinite(yaw)) yaw = 0;
  if (!Number.isFinite(time)) time = 0;
  const player = role === 'player', minion = role === 'minion';
  const style = player ? 3 : minion ? 1 : 2;
  const beat = player ? Math.sin(time * 4) : 0;
  return {
    style,
    ringR: player ? 1.25 : minion ? 1.32 : 1.05,
    pulse: 1 + beat * .04,
    color: player ? [.35, 1, .45, .95] : minion ? null : role === 'enemy' ? [1, .32, .28, .75] : [.35, .65, 1, .75],
    halo: player ? { rScale: 1.45, alpha: .16 + beat * .02 } : minion ? { rScale: 1.35, alpha: .10 } : { rScale: 1.4, alpha: .13 },
    gap: style === 2 ? { a0: yaw + RING_GAP_HALF, a1: yaw + Math.PI * 2 - RING_GAP_HALF } : null,
    arrow: style === 2 ? { angle: yaw, rIn: 0.98, rOut: 1.34, half: 0.20 } : null,
    ticks: player ? Array.from({ length: RING_TICK_COUNT }, (_, i) => time * RING_TICK_SPEED + i * Math.PI * 2 / RING_TICK_COUNT) : null,
    fill: player ? { r: 1.05, color: [.3, 1, .4, .22], scale: 1.35 } : null,
  };
}

export const GOLD_FLOAT_LIFE = 1.2;
export const LEVEL_FLOAT_LIFE = 1.5;
export const GOLD_FLOAT_PASSIVE_SCALE = 0.8;

const COMBAT_REWARD_STYLES = {
  kill: { scale: 1.28, life: 1.35, color: '#ffe69a', spark: '#fff6ca', count: 8 },
  assist: { scale: GOLD_FLOAT_PASSIVE_SCALE, life: 1.1, color: '#f3cb80', spark: '#ffe6ad', count: 3 },
};

export function rewardFloatSpec(ev) {
  if (!ev) return null;
  if (ev.type === 'gold' && ev.isPlayer && Number.isFinite(ev.amount) && ev.amount > 0) {
    const style = Object.hasOwn(COMBAT_REWARD_STYLES, ev.reason) ? COMBAT_REWARD_STYLES[ev.reason] : null;
    return {
      kind: 'gold', label: '+' + Math.round(ev.amount),
      scale: style?.scale ?? (ev.reason === 'share' ? GOLD_FLOAT_PASSIVE_SCALE : 1),
      life: style?.life ?? GOLD_FLOAT_LIFE, color: style?.color ?? '#ffd866', icon: 'coin',
    };
  }
  if (ev.type === 'level' && Number.isFinite(ev.level) && ev.level >= 2) {
    return {
      kind: 'level', label: 'Lv.' + Math.round(ev.level), scale: 1,
      life: LEVEL_FLOAT_LIFE, color: '#ffe9a6', icon: null,
    };
  }
  return null;
}

export const DECAL_XRAY_ALPHA = 0.5;
export const DECAL_HOLD_FADE_IN = 0.12;
export const DECAL_RELEASE_FADE = 0.18;
export function advanceDecal(d, dt, follow = null) {
  if (!Number.isFinite(dt) || dt <= 0) dt = 0;
  let { age, delay, x, y, fadeRate } = d;
  let mode = d.mode === 'hold' || d.mode === 'releasing' ? d.mode : 'timed';
  let vis = clamp(d.vis ?? 1, 0, 1);
  if (delay > 0) return { alive: true, age, delay: delay - dt, x, y, mode, vis, fadeRate };

  if (Number.isFinite(follow?.x) && Number.isFinite(follow?.y)) {
    x = follow.x + (d.offX || 0);
    y = follow.y + (d.offY || 0);
  } else if (follow === null && d.followId != null && mode === 'timed') {
    mode = 'releasing';
    fadeRate = 1 / DECAL_RELEASE_FADE;
  }
  let alive = true;
  if (mode === 'timed') {
    age += dt;
    vis = 1;
    alive = age < (Number.isFinite(d.life) ? d.life : Infinity);
  } else if (mode === 'hold') {
    const fadeIn = fadeRate > 0 ? 1 / fadeRate : DECAL_HOLD_FADE_IN;
    vis = Math.min(1, vis + dt / fadeIn);
  } else {
    const fadeOut = fadeRate > 0 ? 1 / fadeRate : DECAL_RELEASE_FADE;
    vis = Math.max(0, vis - dt / fadeOut);
    alive = vis > 0;
  }
  return { alive, age, delay, x, y, mode, vis, fadeRate };
}

// P7 renderer-facing contract. Separate from lifecycle admission below:
// a downstream caller must pass its existing visibility/liveness
// result as `visible: true`; these helpers never authorize fog or X-ray access.
export const VFX_DECAL_CAPACITY = 160; // Matches VfxController._addDecal.
export const VFX_CUE_PRIORITY = Object.freeze({
  inactive: -1, decorative: 0, heroImpact: 1, allyWarning: 2, hostileWarning: 3,
});

// X1: a scheduled warning or a held warning still fading in is not yet
// drawable, but needs its slot. Never use pool priority as visibility.
function poolPriority(d, controller) {
  const p = VFX_CUE_PRIORITY;
  if (d.kind !== 'telegraph' || d.alive === false || d.mode === 'releasing'
      || (d.mode !== 'hold' && !(Number.isFinite(d.life) && d.life > 0 && d.age < d.life))) {
    return p.decorative;
  }
  // Ingestion precedes update's expiry sweep. Reuse the same owner,
  // world-clock and visible-follow rules without exposing hidden targets.
  const world = controller.world;
  if (world && d.warningStart != null && world.time - d.warningStart + 1e-8 >= d.life) return p.decorative;
  if (world && (d.warningOwner != null || (d.visibleFollow && d.followId != null))) {
    const units = controller._warningUnits ??= new Map((world.entities || []).map(u => [u.id, u]));
    if (d.warningOwner != null && !units.get(d.warningOwner)?.alive) return p.decorative;
    if (d.visibleFollow && d.followId != null) {
      const u = units.get(d.followId);
      if (!u?.alive || !effectVisible(u, controller._warningTeam)) return p.decorative;
    }
  }
  return d.hostile === true ? p.hostileWarning
    : d.hostile === false ? p.allyWarning : p.decorative;
}

function activeDecalCue(decal, visible) {
  if (visible !== true || !decal || decal.alive === false || (decal.delay ?? 0) > 0
      || !((decal.vis ?? 1) > 0)) return false;
  if (decal.mode === 'hold' || decal.mode === 'releasing') return true;
  return Number.isFinite(decal.life) && (decal.age ?? 0) < decal.life && decal.life > 0;
}

// The input envelope is { decal, visible, heroImpact? }. For an existing
// hit-created ground ring, set heroImpact only with known hit provenance,
// never by the ring kind alone. Missing eligibility is deliberately inactive.
export function classifyDecalCue(input) {
  const { decal, visible, heroImpact } = input ?? {};
  const p = VFX_CUE_PRIORITY;
  if (!activeDecalCue(decal, visible)) return p.inactive;
  if (decal.kind === 'telegraph') {
    // A warning already fading out need not evict an active warning.
    if (decal.mode === 'releasing') return p.decorative;
    return decal.hostile === true ? p.hostileWarning
      : decal.hostile === false ? p.allyWarning : p.inactive;
  }
  return heroImpact === true ? p.heroImpact : p.decorative;
}

// Plan a drawable list only, not controller admission: delayed or initially
// transparent held decals must remain in the existing lifecycle pool.
// Inspect caller-owned envelopes in oldest-first order; no array/decal
// mutation. On overflow select the oldest member of the *lowest* tier.
// A same-tier active warning keeps its slot; ordinary equal tiers rotate FIFO.
export function planVisibleDecalAdmission(current, incoming) {
  const priority = classifyDecalCue(incoming);
  const p = VFX_CUE_PRIORITY;
  if (priority === p.inactive || !Array.isArray(current) || current.length > VFX_DECAL_CAPACITY) {
    return { admit: false, evictIndex: -1 };
  }
  if (current.length < VFX_DECAL_CAPACITY) return { admit: true, evictIndex: -1 };
  let weakest = Infinity, evictIndex = -1;
  for (let i = 0; i < current.length; i++) {
    const candidate = classifyDecalCue(current[i]);
    if (candidate < weakest) { weakest = candidate; evictIndex = i; }
  }
  if (priority < weakest || (priority === weakest && priority >= p.allyWarning)) {
    return { admit: false, evictIndex: -1 };
  }
  return { admit: true, evictIndex };
}

// A legacy warning submits 24 fill quads (one nondegenerate triangle each)
// and one textured outline quad (two), totals 25 quads / 26 useful triangles.
// Hostile draws eight 22.5-degree two-endpoint chords as one quad each at the
// existing radius, plus eight fill sectors: 16 quads / 24 useful triangles.
// Do not use adaptive arc subdivisions or change the normalized radii/alpha.
const ALLY_WARNING_CUE = Object.freeze({
  outline: 'continuous', dashCount: 0, dashDuty: 1, maxQuadsPerDash: 0,
  outlineQuads: 1, fillSegments: 24, maxNondegenerateTriangles: 26, edgeRadiusScale: 1.11, fillMinRatio: .08,
  edgeAlpha: .78, fillAlphaBase: .12, fillAlphaRise: .14,
});
const HOSTILE_WARNING_CUE = Object.freeze({
  outline: 'dashed', dashCount: 8, dashDuty: .5, maxQuadsPerDash: 1,
  outlineQuads: 8, fillSegments: 8, maxNondegenerateTriangles: 24, edgeRadiusScale: 1.11, fillMinRatio: .08,
  edgeAlpha: .92, fillAlphaBase: .16, fillAlphaRise: .20,
});

export function telegraphReadabilityPlan(input) {
  const { decal, visible } = input ?? {};
  if (decal?.kind !== 'telegraph' || !activeDecalCue(decal, visible)) return null;
  if (decal.hostile === true) return HOSTILE_WARNING_CUE;
  if (decal.hostile === false) return ALLY_WARNING_CUE;
  return null;
}

// Nominate exactly one primary motif from the existing hit layers. Plans
// replace, never stack with, the existing primary of known hit provenance.
// secondaryBudget caps the debris/mote loop before scaleN; it does not
// change controller limits, event age, damage, or visibility semantics.
const CRIT_HIT_CUE = Object.freeze({
  tier: 'crit', primaryLayer: 'particle', primaryKind: 'streak',
  life: .14, size0: .55, size1: .16, secondaryBudget: 8,
});
const MAGIC_HIT_CUE = Object.freeze({
  tier: 'magic', primaryLayer: 'decal', primaryKind: 'ring',
  life: .24, radius0: .3, radius: 1.08, secondaryBudget: 4,
});
const MAGIC_SMALL_HIT_CUE = Object.freeze({ ...MAGIC_HIT_CUE, radius: .78, secondaryBudget: 2 });
const PHYSICAL_HIT_CUE = Object.freeze({
  tier: 'physical', primaryLayer: 'particle', primaryKind: 'crescent',
  life: .14, size0: .7, size1: 1.45, secondaryBudget: 5,
});
const PHYSICAL_SMALL_HIT_CUE = Object.freeze({
  tier: 'physical', primaryLayer: 'particle', primaryKind: 'flash',
  life: .12, size0: .45, size1: 1.15, secondaryBudget: 3,
});

export function hitReadabilityPlan(input) {
  const { effect, visible } = input ?? {};
  if (visible !== true || effect?.kind !== 'hit' || !(effect.life > 0) || !Number.isFinite(effect.life)) return null;
  const tier = effect.hitType || (effect.critical ? 'crit' : effect.dtype === 'magic' ? 'magic' : 'physical');
  if (tier === 'crit') return CRIT_HIT_CUE;
  const small = effect.isHeroTarget === false;
  if (tier === 'magic') return small ? MAGIC_SMALL_HIT_CUE : MAGIC_HIT_CUE;
  return small ? PHYSICAL_SMALL_HIT_CUE : PHYSICAL_HIT_CUE;
}

export const XRAY_PULL = 0.7;
export const XRAY_ALPHA = 0.6;
export const XRAY_COLORS = { self: '#9dff5a', ally: '#58aaff', enemy: '#ff5a48', neutral: '#f2c860' };
export function xrayPlan({ isPlayer = false, team = 'neutral', playerTeam = 'blue', alive = false, dying = false, spawnT = 1, visible = false } = {}) {
  if (!Number.isFinite(spawnT)) spawnT = 1;
  if (visible !== true || alive !== true || dying === true || spawnT < 1) return null;
  if (team !== 'blue' && team !== 'red') team = 'neutral';
  if (playerTeam !== 'blue' && playerTeam !== 'red') playerTeam = 'neutral';
  const role = isPlayer ? 'self' : team === 'neutral' ? 'neutral' : team === playerTeam ? 'ally' : 'enemy';
  return { role, color: XRAY_COLORS[role], alpha: XRAY_ALPHA, pull: XRAY_PULL };
}

export const SHIELD_BODY_COLORS = { blue: '#58b4ff', red: '#ff6a42' };
export function shieldBodyPlan({ kind = 'hero', team = 'blue', radius = .6, shield = 0, maxHp = 1, opacity = 1, breakT = 0 } = {}) {
  if (!Number.isFinite(shield) || shield <= 0 || team === 'neutral') return null;
  const baseY = kind === 'core' ? .95 : .36;
  radius = kind === 'core' ? 3.05 : clamp((Number.isFinite(radius) && radius > 0 ? radius : .6) * 2.4, 1.2, 2.1);
  const height = kind === 'core' ? 5.4 : 2.6;
  const segments = kind === 'core' ? 16 : 12;
  const strength = clamp(shield / Math.max(1, maxHp) * 4, .35, 1);
  breakT = Number.isFinite(breakT) ? clamp(breakT, 0, 1) : 0;
  return { baseY, radius: radius * (1 + .25 * breakT), height, segments, color: SHIELD_BODY_COLORS[team] || SHIELD_BODY_COLORS.blue, alpha: .36 * strength * clamp(opacity, 0, 1) * (1 - breakT), strength };
}

// 原版 attach 挂点表（orig-ref/index.html @1160830/@1177054/@1193722/@1230319）：语义名 -> 关节 + 关节局部偏移。
export const ATTACH_POINTS = {
  chest:  { joint: 'torso',   offset: [0, .08, 0] },
  head:   { joint: 'head',    offset: [0, .25, 0] },
  handL:  { joint: 'foreL',   offset: [0, -.07, 0] },
  handR:  { joint: 'foreR',   offset: [0, -.07, 0] },
  // +z 向前，折中采用 orig-ref/index.html @1193722 weapon .95 与 @1230535 muzzle .9。
  weapon: { joint: 'weaponR', offset: [0, 0, .45] },
  muzzle: { joint: 'weaponR', offset: [0, 0, .9] },
};
export const ATTACH_FALLBACK = {
  chest:  { forward: 0, side: 0, height: .55 },
  head:   { forward: 0, side: 0, height: .92 },
  handL:  { forward: .3, side: -.35, height: .5 },
  handR:  { forward: .3, side: .35, height: .5 },
  weapon: { forward: 1, side: 0, height: .5 },
  muzzle: { forward: 1, side: 0, height: .5 },
};
// GAP-312 (orig-ref/index.html @1230319/@826902): per-model attach tables + vent anchor & vent/muzzle VFX priority.
export const ATTACH_VENT_FALLBACK = Object.freeze({ forward: 1, side: 0, height: .54 });
export const ATTACH_FX_PRIORITY = Object.freeze(['vent', 'muzzle', 'weapon']);
const VALID_ATTACH_NAMES = new Set([...Object.keys(ATTACH_POINTS), 'vent']);
const freezeAnchor = (joint, offset) => Object.freeze({ joint, offset: Object.freeze(offset) });
const DEFAULT_MODEL_ATTACH = Object.freeze({
  chest:  freezeAnchor('torso',   [0, .08, 0]),
  head:   freezeAnchor('head',    [0, .25, 0]),
  handL:  freezeAnchor('foreL',   [0, -.07, 0]),
  handR:  freezeAnchor('foreR',   [0, -.07, 0]),
  weapon: freezeAnchor('weaponR', [0, 0, .45]),
  muzzle: freezeAnchor('weaponR', [0, 0, .9]),
  vent:   freezeAnchor('weaponR', [0, 0, .9]),
});
export const MODEL_ATTACH_POINTS = Object.freeze({
  tank: Object.freeze({
    chest:  freezeAnchor('torso',   [0, .35, .08]),
    head:   freezeAnchor('head',    [0, .28, 0]),
    handL:  freezeAnchor('foreL',   [0, -.34, .04]),
    handR:  freezeAnchor('foreR',   [0, -.34, .04]),
    weapon: freezeAnchor('weaponR', [0, 0, .58]),
    muzzle: freezeAnchor('weaponR', [0, 0, 1.05]),
    vent:   freezeAnchor('weaponL', [0, .05, .28]),
  }),
  fighter: Object.freeze({
    chest:  freezeAnchor('torso',   [0, .31, .06]),
    head:   freezeAnchor('head',    [0, .26, 0]),
    handL:  freezeAnchor('foreL',   [0, -.31, .04]),
    handR:  freezeAnchor('foreR',   [0, -.31, .04]),
    weapon: freezeAnchor('weaponR', [0, .96, 0]),
    muzzle: freezeAnchor('weaponR', [0, 1.32, 0]),
    vent:   freezeAnchor('weaponR', [0, 1.0, .12]),
  }),
  mage: Object.freeze({
    chest:  freezeAnchor('torso',   [0, .30, .06]),
    head:   freezeAnchor('head',    [0, .25, 0]),
    handL:  freezeAnchor('foreL',   [0, -.29, .04]),
    handR:  freezeAnchor('foreR',   [0, -.29, .04]),
    weapon: freezeAnchor('weaponL', [0, .14, .28]),
    muzzle: freezeAnchor('weaponL', [0, .22, .56]),
    vent:   freezeAnchor('weaponL', [0, .10, .38]),
  }),
  marksman: Object.freeze({
    chest:  freezeAnchor('torso',   [0, .30, .05]),
    head:   freezeAnchor('head',    [0, .25, 0]),
    handL:  freezeAnchor('foreL',   [0, -.36, .04]),
    handR:  freezeAnchor('foreR',   [0, -.36, .04]),
    weapon: freezeAnchor('weaponL', [0, 0, .42]),
    muzzle: freezeAnchor('weaponL', [0, .02, .92]),
    vent:   freezeAnchor('weaponL', [0, .02, .96]),
  }),
  assassin: Object.freeze({
    chest:  freezeAnchor('torso',   [0, .30, .05]),
    head:   freezeAnchor('head',    [0, .24, 0]),
    handL:  freezeAnchor('foreL',   [0, -.30, .04]),
    handR:  freezeAnchor('foreR',   [0, -.30, .04]),
    weapon: freezeAnchor('weaponR', [0, .04, .46]),
    muzzle: freezeAnchor('weaponR', [0, .06, .78]),
    vent:   freezeAnchor('weaponR', [0, .05, .62]),
  }),
  mossback: Object.freeze({
    chest:  freezeAnchor('body', [0, .56, .18]),
    head:   freezeAnchor('head', [0, .04, .24]),
    handL:  freezeAnchor('body', [-.38, .28, .48]),
    handR:  freezeAnchor('body', [.38, .28, .48]),
    weapon: freezeAnchor('head', [0, -.03, .54]),
    muzzle: freezeAnchor('head', [0, -.03, .64]),
    vent:   freezeAnchor('head', [0, -.03, .64]),
  }),
  glimwing: Object.freeze({
    chest:  freezeAnchor('body', [0, .68, 0]),
    head:   freezeAnchor('head', [0, .04, .16]),
    handL:  freezeAnchor('body', [-.42, .68, .12]),
    handR:  freezeAnchor('body', [.42, .68, .12]),
    weapon: freezeAnchor('head', [0, 0, .28]),
    muzzle: freezeAnchor('head', [0, 0, .34]),
    vent:   freezeAnchor('head', [0, -.02, .36]),
  }),
  frost_golem: Object.freeze({
    chest:  freezeAnchor('body', [0, 1.22, .22]),
    head:   freezeAnchor('head', [0, .08, .22]),
    handL:  freezeAnchor('body', [-.42, .72, .55]),
    handR:  freezeAnchor('body', [.42, .72, .55]),
    weapon: freezeAnchor('head', [0, -.04, .56]),
    muzzle: freezeAnchor('head', [0, -.04, .64]),
    vent:   freezeAnchor('body', [0, 1.24, .58]),
  }),
  ember_golem: Object.freeze({
    chest:  freezeAnchor('body', [0, .92, .28]),
    head:   freezeAnchor('head', [0, .06, .28]),
    handL:  freezeAnchor('body', [-.62, .56, .68]),
    handR:  freezeAnchor('body', [.62, .56, .68]),
    weapon: freezeAnchor('head', [0, -.04, .76]),
    muzzle: freezeAnchor('head', [0, -.04, .86]),
    vent:   freezeAnchor('body', [0, .96, .72]),
  }),
  abyss_drake: Object.freeze({
    chest:  freezeAnchor('body', [0, .95, .36]),
    head:   freezeAnchor('head', [0, .08, .38]),
    handL:  freezeAnchor('body', [-.58, .55, .78]),
    handR:  freezeAnchor('body', [.58, .55, .78]),
    weapon: freezeAnchor('head', [0, -.04, .82]),
    muzzle: freezeAnchor('head', [0, -.04, .92]),
    vent:   freezeAnchor('head', [0, -.04, .96]),
  }),
  star_colossus: Object.freeze({
    chest:  freezeAnchor('body', [0, 1.04, .46]),
    head:   freezeAnchor('head', [0, .30, .14]),
    handL:  freezeAnchor('armL', [-.68, -.32, .12]),
    handR:  freezeAnchor('armR', [.68, -.32, .12]),
    weapon: freezeAnchor('armR', [.72, -.24, .28]),
    muzzle: freezeAnchor('body', [0, 1.04, .56]),
    vent:   freezeAnchor('body', [0, 1.04, .52]),
  }),
});

export function modelAttachPoints(modelId) {
  return typeof modelId === 'string' && Object.hasOwn(MODEL_ATTACH_POINTS, modelId)
    ? MODEL_ATTACH_POINTS[modelId] : DEFAULT_MODEL_ATTACH;
}

export function attachFallback(unit, name) {
  const spec = name === 'vent' ? ATTACH_VENT_FALLBACK
    : (typeof name === 'string' && Object.hasOwn(ATTACH_FALLBACK, name) ? ATTACH_FALLBACK[name] : ATTACH_FALLBACK.chest);
  const x = Number.isFinite(unit?.x) ? unit.x : 0;
  const y = Number.isFinite(unit?.y) ? unit.y : 0;
  const facing = Number.isFinite(unit?.facing) ? unit.facing : 0;
  const radius = Number.isFinite(unit?.radius) && unit.radius > 0 ? unit.radius : .6;
  const height = Number.isFinite(unit?.height) && unit.height > 0 ? unit.height : 2.8;
  // orig-ref/index.html @826902
  const dist = name === 'weapon' || name === 'muzzle' || name === 'vent' ? radius * 1.3 + .6 : spec.forward;
  const dx = Math.cos(facing), dy = Math.sin(facing);
  return { x: x + dx * dist - dy * spec.side, y: height * spec.height, z: y + dy * dist + dx * spec.side };
}

export function resolveAttachPoint(record, unit, name) {
  const candidates = Array.isArray(name) ? name : [name];
  let primary = null;
  for (const key of candidates) {
    if (typeof key !== 'string' || !VALID_ATTACH_NAMES.has(key)) continue;
    if (primary === null) primary = key;
    const r = record && Object.hasOwn(record, key) ? record[key] : null;
    if (Array.isArray(r) && r.length === 3 && Number.isFinite(r[0]) && Number.isFinite(r[1]) && Number.isFinite(r[2])) {
      return { x: r[0], y: r[1], z: r[2], source: 'attach' };
    }
  }
  return { ...attachFallback(unit, primary || 'chest'), source: 'fallback' };
}

// 原版 prewarm 空渲染 2 帧（orig-ref/index.html @705777）。
export const PREWARM_FRAMES = 2;
export const PREWARM_STEPS = ['ground', 'mesh', 'meshFlat', 'hero', 'fx'];
export function prewarmPlan({ lost = false, done = false } = {}) {
  if (lost || done) return null;
  return { frames: PREWARM_FRAMES, steps: [...PREWARM_STEPS] };
}

export function prepareFloatingTexts(effects = [], { excludeGold = false } = {}) {
  const raw = [];
  for (const fx of effects) {
    if (fx.kind !== 'text') continue;
    if (excludeGold && fx.dtype === 'gold') continue;
    const maxLife = fx.maxLife || .75;
    const age = clamp(maxLife - (fx.life ?? maxLife), 0, maxLife);
    const createdAt = Number.isFinite(fx.createdAt) ? fx.createdAt : (fx.id || 0) * .01;
    const numeric = Number.isFinite(fx.amount) ? fx.amount : Number(String(fx.text || '').replace(/[^0-9.-]/g, ''));
    raw.push({ fx, age, maxLife, createdAt, numeric });
  }
  const merged = [];
  for (const item of raw) {
    const { fx } = item;
    const canMerge = !fx.critical && fx.sourceId != null && fx.targetId != null && Number.isFinite(item.numeric);
    let host = null;
    if (canMerge) {
      for (let i = merged.length - 1; i >= 0; i--) {
        const m = merged[i];
        if (!m.critical && m.sourceId === fx.sourceId && m.targetId === fx.targetId && m.dtype === fx.dtype
          && Math.abs(item.createdAt - m.createdAt) <= .301) {
          host = m;
          break;
        }
      }
    }
    if (host) {
      host.amount += item.numeric;
      host.label = String(Math.round(host.amount));
      host.age = Math.min(host.age, item.age);
      host.life = Math.max(host.life, fx.life ?? .75);
      host.maxLife = Math.max(host.maxLife, item.maxLife);
      host.x = fx.x;
      host.y = fx.y;
      host.mergedCount++;
    } else {
      const amount = Number.isFinite(item.numeric) ? item.numeric : 0;
      const critical = !!fx.critical;
      const baseLabel = fx.text != null ? String(fx.text) : String(Math.round(amount));
      merged.push({
        id: fx.id,
        x: fx.x,
        y: fx.y,
        life: fx.life ?? .75,
        maxLife: item.maxLife,
        age: item.age,
        createdAt: item.createdAt,
        sourceId: fx.sourceId ?? null,
        targetId: fx.targetId ?? null,
        dtype: fx.dtype || 'physical',
        critical,
        amount,
        label: critical && !baseLabel.endsWith('!') ? `${baseLabel}!` : baseLabel,
        color: fx.color || (critical ? '#ffd866' : fx.dtype === 'magic' ? '#8cc4ff' : '#ffb866'),
        fontSizeBase: critical ? 31 : 17,
        italic: critical,
        mergedCount: 1,
        staggerX: 0,
        liftY: 0,
      });
    }
  }
  // Stagger nearby active numbers on the same target so multi-hits remain readable.
  const perTarget = new Map();
  for (const m of merged) {
    const key = m.targetId != null ? `t:${m.targetId}` : `p:${Math.round(m.x)}:${Math.round(m.y)}`;
    const idx = perTarget.get(key) || 0;
    perTarget.set(key, idx + 1);
    const lane = idx % 5;
    const sign = lane === 0 ? 0 : (lane % 2 === 1 ? 1 : -1);
    const mag = Math.ceil(lane / 2);
    m.staggerX = sign * mag * .42;
    m.liftY = idx * .38;
  }
  return merged;
}

function makeRng(seed) {
  let s = (seed >>> 0) || 1337;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// A positive value keeps an effect alive. Timers and stack counts are sampled
// from sim time, while animation age advances with the renderer.
export const STATUS_VFX = Object.freeze({
  stun: e => e.stunTimer,
  root: null, // No independent root state in sim.
  slow: (e, now) => !(e._spinUntil > now) && (e.slowTimer > 0 || e._shieldSlowUntil > now),
  haste: (e, now) => e.hasteTimer > 0 ||
    (e.heroId === 'marksman' && e._passiveStacks >= 5 && e._passiveUntil > now),
  recall: e => e.recallTimer,
  restore: e => e._restore?.ticksLeft,
  tower_focus: (e, now) => {
    let stacks = 0;
    if (e._towerFocus) for (const mark of e._towerFocus.values()) {
      if (mark.until > now) stacks = Math.max(stacks, mark.stacks);
    }
    return stacks;
  },
  untargetable: (e, now) => e._untargetableUntil > now,
  unstoppable: (e, now) => e._unstoppableUntil > now,
});
const statusReaders = Object.entries(STATUS_VFX).filter(([, read]) => read);
const controlIcons = {
  stun: { kind: 'glint', color: '#ffdd75', height: 2.52, rise: .6, radius: .6, interval: .19, size: .32 },
  slow: { kind: 'streak', color: '#8cdcff', height: .73, rise: -1.25, radius: .8, interval: .26, size: .24 },
};

const RECALL_CHANNEL = 5;
const RECALL_LIGHT = '#81d7ff';
const LEVEL_LIGHT = '#ffc65e';
const LEVEL_LIGHT_LIFE = .9;

function effectVisible(unit, team) {
  return unit.team === team || unit.team === 'neutral' ||
    (unit.visibleTo?.[team] !== false && !(unit.invisibleTimer > 0));
}

// ---- Structured Gameplay Event VFX (GAP-394~403) ----------------------------
// Defensive structured event consumer for monster_slain, buff_gain, epicSlain,
// tower_destroyed, and core_destroyed. Supports both structured events and
// current sim.js legacy/announce events with deduplication.
export const VFX_EVENT_TYPES = Object.freeze([
  'monster_slain',
  'buff_gain',
  'epicSlain',
  'tower_destroyed',
  'core_destroyed',
]);

export const VFX_EVENT_PALETTES = Object.freeze({
  monster: Object.freeze({
    mossback: Object.freeze({ glow: '#c8d870', hot: '#fff2b8', deep: '#5a7838', dust: '#b8a688', dustDark: '#6b604e' }),
    glimwing: Object.freeze({ glow: '#7ef6be', hot: '#e8fff4', deep: '#28a878', dust: '#a8c0a8', dustDark: '#52685a' }),
    frost_golem: Object.freeze({ glow: '#5ec8ff', hot: '#d8f4ff', deep: '#2a6fd6', dust: '#9cb8d4', dustDark: '#4f647a' }),
    ember_golem: Object.freeze({ glow: '#ff6828', hot: '#ffd478', deep: '#b82610', dust: '#b89480', dustDark: '#6a4838' }),
    default: Object.freeze({ glow: '#c8d870', hot: '#fff2b8', deep: '#5a7838', dust: '#b8a688', dustDark: '#6b604e' }),
  }),
  buff: Object.freeze({
    blue: Object.freeze({ glow: '#4eb8ff', hot: '#d6f2ff', deep: '#2860e8', accent: '#9ae2ff' }),
    red: Object.freeze({ glow: '#ff5c28', hot: '#ffd266', deep: '#c81e12', accent: '#ff9c54' }),
    epic: Object.freeze({ glow: '#c888ff', hot: '#ffe9a6', deep: '#6a38d8', accent: '#e8c4ff' }),
    generic: Object.freeze({ glow: '#7ef6be', hot: '#fff4cc', deep: '#2ea878', accent: '#c0ffe0' }),
  }),
  epic: Object.freeze({
    abyss_drake: Object.freeze({ glow: '#48d2ff', hot: '#ffe28a', deep: '#2658d8', under: '#10203a', accent: '#9cecff' }),
    star_colossus: Object.freeze({ glow: '#b86eff', hot: '#fff0a8', deep: '#5a24c8', under: '#1c1238', accent: '#e0b8ff' }),
  }),
  tower: Object.freeze({
    blue: Object.freeze({ glow: '#5cb8ff', hot: '#dff4ff', deep: '#2864d8', stone: '#a8a296', stoneDark: '#5a554c', dust: '#c4b89c', dustDark: '#7a6c56', under: '#1e2430' }),
    red: Object.freeze({ glow: '#ff6448', hot: '#ffe0a8', deep: '#c82418', stone: '#9a8e82', stoneDark: '#524942', dust: '#c4b29c', dustDark: '#766454', under: '#2a1c1a' }),
  }),
  core: Object.freeze({
    blue: Object.freeze({ glow: '#48b8ff', hot: '#ffffff', deep: '#2854e8', accent: '#ffe48a', shard: '#a8d8ff', shardDark: '#3658a0', dust: '#c4d2e0', dustDark: '#5e6b7c', under: '#121c34' }),
    red: Object.freeze({ glow: '#ff4a36', hot: '#fff2cc', deep: '#b81814', accent: '#ffd066', shard: '#ff9c88', shardDark: '#7a221c', dust: '#d4b8b0', dustDark: '#6c4e48', under: '#2e1214' }),
  }),
});

const MONSTER_DEFAULT_RADIUS = Object.freeze({
  mossback: .9,
  glimwing: .6,
  frost_golem: 1.3,
  ember_golem: 1.3,
  abyss_drake: 2.0,
  star_colossus: 2.4,
});

function _otherTeam(team) {
  return team === 'blue' ? 'red' : team === 'red' ? 'blue' : null;
}

function _readPos(obj) {
  return obj && Number.isFinite(obj.x) && Number.isFinite(obj.y) ? { x: obj.x, y: obj.y } : null;
}

function _normBuffType(raw, text) {
  const s = String(raw || '').toLowerCase();
  if (s === 'blue' || s === 'frost' || s === 'mana' || s === 'frost_golem') return 'blue';
  if (s === 'red' || s === 'burn' || s === 'ember' || s === 'ember_golem') return 'red';
  if (s === 'epic' || s === 'blessing' || s === 'colossus' || s === 'star_colossus' || s === 'drake' || s === 'abyss_drake') return 'epic';
  const t = String(text || '');
  if (/蓝|霜|frost|blue/i.test(t)) return 'blue';
  if (/红|焰|burn|red|ember/i.test(t)) return 'red';
  if (/星陨|巨灵|巨龙|blessing|epic/i.test(t)) return 'epic';
  return 'generic';
}

function _latestByDeadAt(list) {
  let best = null;
  for (const e of list) {
    if (!best || (e._deadAt ?? -Infinity) > (best._deadAt ?? -Infinity)) best = e;
  }
  return best;
}

/**
 * Defensively classify & normalize a raw world event into one of the five
 * gameplay VFX event descriptors (or null when unrecognized / unlocatable).
 */
export function normalizeVfxEvent(ev, world = null) {
  if (!ev || typeof ev !== 'object') return null;
  const entities = Array.isArray(world?.entities) ? world.entities : [];
  const camps = Array.isArray(world?.camps) ? world.camps : [];
  const findUnit = id => (id != null ? entities.find(e => e && e.id === id) || null : null);

  // 1. monster_slain (defensive structured event; sim.js currently has no non-epic monster_slain event)
  if (ev.type === 'monster_slain' || ev.key === 'monster_slain') {
    const unit = findUnit(ev.unitId ?? ev.monsterId ?? ev.targetId);
    const killer = findUnit(ev.killerId ?? ev.sourceId);
    const variant = ev.variant || ev.monsterVariant || unit?.variant || 'mossback';
    const camp = ev.campId != null ? camps.find(c => c && c.id === ev.campId) || null : null;
    const pos = _readPos(ev) || _readPos(ev.pos) || _readPos(unit) || _readPos(camp);
    if (!pos) return null;
    const radius = Number.isFinite(ev.radius) && ev.radius > 0
      ? ev.radius
      : (Number.isFinite(unit?.radius) && unit.radius > 0 ? unit.radius : (MONSTER_DEFAULT_RADIUS[variant] || .9));
    const unitId = unit?.id ?? ev.unitId ?? ev.monsterId ?? null;
    return {
      kind: 'monster_slain',
      x: pos.x,
      y: pos.y,
      radius,
      variant,
      team: ev.team || killer?.team || 'neutral',
      killerId: killer?.id ?? ev.killerId ?? ev.sourceId ?? null,
      unitId,
      dedupeKey: unitId != null ? `monster_slain:${unitId}` : null,
      dedupeWindow: .5,
      source: ev.type === 'monster_slain' ? 'structured' : 'key',
    };
  }

  // 2. buff_gain (structured buff_gain or legacy sim.js type:'buff')
  if (ev.type === 'buff_gain' || ev.key === 'buff_gain' || ev.type === 'buff') {
    const buffType = _normBuffType(ev.buffType ?? ev.buff ?? ev.buffId ?? ev.kind ?? ev.variant, ev.text);
    let unit = findUnit(ev.unitId ?? ev.targetId ?? (typeof ev.heroId === 'number' ? ev.heroId : null));
    if (!unit && entities.length) {
      const teamFilter = e => e && e.type === 'hero' && e.alive && (!ev.team || e.team === ev.team);
      if (typeof ev.text === 'string' && ev.text.length) {
        unit = entities.find(e => teamFilter(e) && e.name && ev.text.startsWith(e.name)) || null;
      }
      if (!unit && (buffType === 'blue' || buffType === 'red')) {
        const now = Number.isFinite(world?.time) ? world.time : 0;
        const field = buffType === 'blue' ? '_frostUntil' : '_burnUntil';
        let bestUntil = now;
        for (const e of entities) {
          if (teamFilter(e) && (e[field] || 0) > bestUntil) {
            bestUntil = e[field];
            unit = e;
          }
        }
      }
    }
    const pos = _readPos(ev) || _readPos(ev.pos) || _readPos(unit);
    if (!pos) return null;
    const followId = unit?.id ?? (ev.unitId != null ? ev.unitId : null);
    const duration = Number.isFinite(ev.duration) && ev.duration > 0 ? ev.duration : 70;
    return {
      kind: 'buff_gain',
      x: pos.x,
      y: pos.y,
      buffType,
      team: ev.team || unit?.team || 'blue',
      unitId: followId,
      followId,
      duration,
      dedupeKey: `buff_gain:${followId ?? `${Math.round(pos.x)}_${Math.round(pos.y)}`}:${buffType}`,
      dedupeWindow: .3,
      source: ev.type === 'buff_gain' ? 'structured' : (ev.key === 'buff_gain' ? 'key' : 'legacy_buff'),
    };
  }

  // 3. epicSlain (structured epicSlain / epic_slain or sim.js announce key:'epic_slain')
  if (ev.type === 'epicSlain' || ev.type === 'epic_slain' || ev.key === 'epicSlain' || ev.key === 'epic_slain') {
    const unit = findUnit(ev.unitId ?? ev.monsterId ?? ev.targetId);
    const killer = findUnit(ev.killerId ?? ev.sourceId);
    const variant = ev.variant || ev.monsterVariant || unit?.variant ||
      (/巨灵|colossus/i.test(`${ev.monsterName || ''} ${ev.text || ''}`) ? 'star_colossus' : 'abyss_drake');
    const deadEpic = !unit
      ? _latestByDeadAt(entities.filter(e => e && e.type === 'monster' && !e.alive && e.variant === variant))
      : null;
    const camp = camps.find(c => c && c.variant === variant) || null;
    const pos = _readPos(ev) || _readPos(ev.pos) || _readPos(unit) || _readPos(deadEpic) || _readPos(camp) || _readPos(killer);
    if (!pos) return null;
    const unitId = unit?.id ?? deadEpic?.id ?? ev.unitId ?? ev.monsterId ?? null;
    const team = (ev.team === 'blue' || ev.team === 'red') ? ev.team : (killer?.team || 'neutral');
    return {
      kind: 'epicSlain',
      x: pos.x,
      y: pos.y,
      variant,
      team,
      killerId: killer?.id ?? ev.killerId ?? ev.sourceId ?? null,
      unitId,
      monsterName: ev.monsterName || unit?.name || deadEpic?.name || '',
      dedupeKey: `epicSlain:${unitId ?? `${variant}:${Math.round(pos.x)}_${Math.round(pos.y)}`}`,
      dedupeWindow: 1.0,
      source: (ev.type === 'epicSlain' || ev.type === 'epic_slain') ? 'structured' : 'announce',
    };
  }

  // 4. tower_destroyed (structured tower_destroyed, announce key:'tower_destroyed', or legacy type:'tower')
  if (ev.type === 'tower_destroyed' || ev.key === 'tower_destroyed' || ev.type === 'tower') {
    const unit = findUnit(ev.unitId ?? ev.towerId ?? ev.targetId);
    const hintedTowerTeam = (ev.targetTeam === 'blue' || ev.targetTeam === 'red')
      ? ev.targetTeam
      : (ev.towerTeam === 'blue' || ev.towerTeam === 'red')
        ? ev.towerTeam
        : (unit?.team === 'blue' || unit?.team === 'red')
          ? unit.team
          : _otherTeam(ev.team);
    let tower = unit;
    if (!tower && entities.length) {
      const candidates = entities.filter(e =>
        e && e.type === 'tower' &&
        (ev.lane == null || e.lane === ev.lane) &&
        (!Number.isFinite(ev.tier) || e.tier === ev.tier) &&
        (!hintedTowerTeam || e.team === hintedTowerTeam)
      );
      tower = _latestByDeadAt(candidates.filter(e => !e.alive)) || candidates[0] || null;
    }
    const pos = _readPos(ev) || _readPos(ev.pos) || _readPos(tower);
    if (!pos) return null;
    const towerTeam = hintedTowerTeam || tower?.team || 'red';
    const attackerTeam = (ev.team === 'blue' || ev.team === 'red') ? ev.team : (_otherTeam(towerTeam) || 'blue');
    const lane = ev.lane ?? tower?.lane ?? null;
    const tier = Number.isFinite(ev.tier) ? ev.tier : (tower?.tier ?? 1);
    const unitId = tower?.id ?? ev.unitId ?? ev.towerId ?? null;
    return {
      kind: 'tower_destroyed',
      x: pos.x,
      y: pos.y,
      lane,
      tier,
      team: attackerTeam,
      towerTeam,
      killerId: ev.killerId ?? ev.sourceId ?? null,
      unitId,
      towerName: ev.towerName || tower?.name || '',
      dedupeKey: `tower_destroyed:${unitId ?? `${towerTeam}_${lane ?? 'x'}_${tier}_${Math.round(pos.x)}_${Math.round(pos.y)}`}`,
      dedupeWindow: 1.0,
      source: ev.type === 'tower_destroyed' ? 'structured' : (ev.key === 'tower_destroyed' ? 'announce' : 'legacy_tower'),
    };
  }

  // 5. core_destroyed (structured core_destroyed or legacy sim.js victory / announce victory|defeat)
  if (ev.type === 'core_destroyed' || ev.key === 'core_destroyed' ||
      ev.type === 'victory' || (ev.type === 'announce' && (ev.key === 'victory' || ev.key === 'defeat'))) {
    const unit = findUnit(ev.unitId ?? ev.coreId ?? ev.targetId);
    const hintedCoreTeam = (ev.targetTeam === 'blue' || ev.targetTeam === 'red')
      ? ev.targetTeam
      : (ev.coreTeam === 'blue' || ev.coreTeam === 'red')
        ? ev.coreTeam
        : (unit?.team === 'blue' || unit?.team === 'red')
          ? unit.team
          : (_otherTeam(ev.winner) || _otherTeam(ev.team));
    let core = unit;
    if (!core && entities.length) {
      const deadCores = entities.filter(e => e && e.type === 'core' && !e.alive);
      core = deadCores.find(e => !hintedCoreTeam || e.team === hintedCoreTeam)
        || (hintedCoreTeam ? entities.find(e => e && e.type === 'core' && e.team === hintedCoreTeam) : null)
        || deadCores[0]
        || null;
    }
    const pos = _readPos(ev) || _readPos(ev.pos) || _readPos(core);
    if (!pos) return null;
    const coreTeam = hintedCoreTeam || core?.team || 'red';
    const winner = (ev.winner === 'blue' || ev.winner === 'red')
      ? ev.winner
      : ((ev.team === 'blue' || ev.team === 'red') && ev.team !== coreTeam ? ev.team : (_otherTeam(coreTeam) || 'blue'));
    const unitId = core?.id ?? ev.unitId ?? ev.coreId ?? null;
    return {
      kind: 'core_destroyed',
      x: pos.x,
      y: pos.y,
      team: winner,
      winner,
      coreTeam,
      unitId,
      dedupeKey: `core_destroyed:${unitId ?? coreTeam}`,
      dedupeWindow: 2.0,
      source: ev.type === 'core_destroyed' ? 'structured' : (ev.key === 'core_destroyed' ? 'key' : 'legacy_victory'),
    };
  }

  return null;
}

export class VfxController {
  constructor() {
    this.world = null;
    this.seenFx = 0;
    this.seenEvent = 0;
    this.seenEventId = 0;
    this._seenEventObjs = new Set();
    this._recentEventKeys = new Map();
    this._eventSeq = 0;
    this.seenLevelEvent = 0;
    this.time = 0;
    this.castCircles = []; // Legacy cast descriptors exposed by the 3D renderer.
    this.decals = [];
    this.shapes = [];
    this.particles = [];
    this.ribbons = [];
    this.anchorTrails = new Map(); // unitId -> finite dust/energy emission windows
    this.motions = new Map(); // unitId -> { kind, startX, startY, toX, toY, age, dur, peakY, ... }
    this.fallbackBushTracker = new EnvFxTracker();
    this.externalEnvFx = false;
    this.statusFx = new Map(); // unitId -> Map of active status instances
    this.shieldAuras = new Map(); // unitId -> pulsing ground decal
    this.shieldState = new Map(); // unitId -> { prevShield, active, angle }
    this.orbitShields = new Map(); // unitId -> { x, y, team, radius, age, plates: 3, angularSpeed: 1.1 }
    this.critAuras = new Map(); // unitId -> { unitId, x, y, team, age, moteAcc }
    this.spinAuras = new Map(); // unitId -> { unitId, x, y, team, radius, age, duration, phase, coneHeight, coneSpin, haloSpeed, particleAcc, rng }
    this.delayed = []; // scheduled render-side callbacks { at, fn }
    this.attachResolver = null;
    this.stats = {
      magicCirclesSpawned: 0,
      castsDispatched: 0,
      hitsPhysical: 0,
      hitsMagic: 0,
      hitsCrit: 0,
      telegraphsSpawned: 0,
      tankS1Dashes: 0,
      tankS1Impacts: 0,
      tankS2Bursts: 0,
      tankShieldBreaks: 0,
      tankUltLeaps: 0,
      tankUltLands: 0,
      fighterS1Casts: 0,
      fighterS2Dashes: 0,
      fighterS2Slashes: 0,
      fighterUltCasts: 0,
      fighterUltTicks: 0,
      fighterUltTickFacings: [],
      fighterUltOrbitParticles: 0,
      mageS1Waves: 0,
      magePassiveBursts: 0,
      mageS2Wells: 0,
      mageS2Bursts: 0,
      mageUltCasts: 0,
      mageUltWaves: 0,
      mageUltGeese: 0,
      lastGeeseLandings: [],
      assassinS1Dashes: 0,
      assassinS1Refunds: 0,
      assassinS2Casts: 0,
      assassinS2Daggers: 0,
      assassinS2Hits: 0,
      assassinS2Stuck: 0,
      assassinUltCasts: 0,
      assassinUltStrikes: 0,
      marksmanS1Casts: 0,
      marksmanS1Arrows: 0,
      marksmanS1Hits: 0,
      marksmanS1Stuck: 0,
      marksmanS2Rolls: 0,
      marksmanS2Lands: 0,
      marksmanUltCasts: 0,
      marksmanUltWaves: 0,
      marksmanUltVolleyArrows: 0,
      envRipples: 0,
      envDroplets: 0,
      envLeaves: 0,
      envLandSplashes: 0,
      envLandDust: 0,
      lastArrowLandings: [],
      attachHits: 0, attachFallbacks: 0,
      monsterSlain: 0,
      buffGains: 0,
      epicSlain: 0,
      towerDestroyed: 0,
      coreDestroyed: 0,
    };
  }

  reset(world) {
    this.world = world;
    this._warningUnits = null;
    this._warningTeam = 'blue';
    this.seenFx = 0;
    this.seenEvent = 0;
    this.seenEventId = 0;
    this._seenEventObjs.clear();
    this._recentEventKeys.clear();
    this._eventSeq = 0;
    this.seenLevelEvent = 0;
    this.time = 0;
    this.castCircles.length = 0;
    this.decals.length = 0;
    this.shapes.length = 0;
    this.particles.length = 0;
    this.ribbons.length = 0;
    this.anchorTrails.clear();
    this.motions.clear();
    this.fallbackBushTracker.reset();
    this.statusFx.clear();
    this.shieldAuras.clear();
    this.shieldState.clear();
    this.orbitShields.clear();
    this.critAuras.clear();
    this.spinAuras.clear();
    this.delayed.length = 0;
    this._envSeq = 0;
  }

  /** Return interpolated visual position { x, y, lift, vanished, alpha } for a unit during dash/leap/vanish. */
  visualPos(unit) {
    const m = this.motions.get(unit.id);
    if (!m) return { x: unit.x, y: unit.y, lift: 0, vanished: false, alpha: 1, active: false };
    const t = clamp(m.age / Math.max(.001, m.dur), 0, 1);
    const ease = m.kind === 'leap' ? t : (1 - Math.pow(1 - t, 1.35));
    const lift = m.kind === 'leap' ? 4 * (m.peakY || 4.2) * t * (1 - t) : 0;
    const vanished = m.kind === 'vanish';
    return {
      x: lerp(m.startX, m.toX, ease),
      y: lerp(m.startY, m.toY, ease),
      lift,
      t,
      kind: m.kind,
      vanished,
      alpha: vanished ? Math.max(.08, (1 - t) * .35) : 1,
      active: true,
    };
  }

  attachPoint(fx, name, fallbackUnit) {
    const record = this.attachResolver && fx?.unitId != null ? this.attachResolver(fx.unitId) : null;
    const pt = resolveAttachPoint(record, fallbackUnit || fx, name);
    if (pt.source === 'attach') this.stats.attachHits++; else this.stats.attachFallbacks++;
    return pt;
  }

  _cap(quality) {
    return quality === 'low' ? 200 : quality === 'medium' ? 320 : 440;
  }

  _setParticleQuality(quality) {
    this.particleCap = this._cap(quality);
    this._trimParticles(this.particleCap);
  }

  emitEnvFx(events, quality = 'high') {
    // WebGL supplies interpolated, visibility-filtered environment snapshots.
    this.externalEnvFx = true;
    this._setParticleQuality(quality);
    for (const ev of events) {
      this._envSeq = (this._envSeq || 0) + 1;
      const r = makeRng(((ev.id * 131 + this._envSeq * 17) >>> 0) || 1337);
      // Water trails behind the feet. Leaves and landing spray carry momentum.
      const { dirX = 0, dirY = 0 } = ev;
      const carry = ev.motion === 'leap' ? 0 : .85;
      if (ev.type === 'wade-ripple') {
        this._addDecal({ kind: 'ripple', x: ev.x - dirX * ev.radius * .35, y: ev.y - dirY * ev.radius * .35, radius0: .3, radius: .9 + ev.radius * .6, life: .55, color: VFX_PALETTES.common.magicIce });
        this.stats.envRipples++;
      } else if (ev.type === 'wade-droplet') {
        for (let i = 0; i < ev.count; i++) {
          const a = i / ev.count * TAU + r() * .6, spd = 1.2 + r() * 1.4;
          this._addParticle({ kind: 'droplet', x: ev.x + Math.cos(a) * ev.radius * .5, y: .12, z: ev.y + Math.sin(a) * ev.radius * .5, vx: Math.cos(a) * spd - 1.2 * dirX, vy: 2.2 + r() * 1.6, vz: Math.sin(a) * spd - 1.2 * dirY, gravity: 9.5, life: .42 + r() * .18, size0: .16, size1: .07, color: '#dff4ff', color2: VFX_PALETTES.common.magicIce }, quality);
        }
        this.stats.envDroplets += ev.count;
      } else if (ev.type === 'bush-leaf') {
        this._spawnBushRipples(ev);
        for (let i = 0; i < ev.count; i++) {
          const a = i / ev.count * TAU + r() * .5, spd = 1.6 + r() * 1.8;
          this._addParticle({ kind: 'grass', x: ev.x, y: .35 + r() * .5, z: ev.y, vx: Math.cos(a) * spd + 1.4 * dirX, vy: 2.0 + r() * 1.6, vz: Math.sin(a) * spd + 1.4 * dirY, gravity: 6.5, life: .55 + r() * .25, size0: .34, size1: .24, rot: r() * TAU, color: VFX_PALETTES.marksman.grass, color2: VFX_PALETTES.marksman.glow }, quality);
        }
        this.stats.envLeaves += ev.count;
      } else if (ev.type === 'land-splash') {
        this._addDecal({ kind: 'ripple', x: ev.x, y: ev.y, radius0: .4, radius: 1.5, life: .5, color: VFX_PALETTES.common.magicIce });
        for (let i = 0; i < ev.count; i++) {
          const a = i / ev.count * TAU + r() * .5, spd = 2.2 + r() * 2.2;
          this._addParticle({ kind: 'droplet', x: ev.x + Math.cos(a) * ev.radius * .5, y: .15, z: ev.y + Math.sin(a) * ev.radius * .5, vx: Math.cos(a) * spd + carry * dirX, vy: (ev.motion === 'leap' ? 3.8 : 3) + r() * 2, vz: Math.sin(a) * spd + carry * dirY, gravity: 9.5, life: .5 + r() * .2, size0: .18, size1: .08, color: '#dff4ff', color2: VFX_PALETTES.common.magicIce }, quality);
        }
        this.stats.envLandSplashes += ev.count;
      } else if (ev.type === 'land-dust') {
        for (let i = 0; i < ev.count; i++) {
          const a = i / ev.count * TAU + r() * .4, spd = 2.0 + r() * 1.6;
          this._addParticle({ kind: 'dust', x: ev.x + Math.cos(a) * ev.radius * .6, y: .22, z: ev.y + Math.sin(a) * ev.radius * .6, vx: Math.cos(a) * spd + carry * dirX, vy: (ev.motion === 'leap' ? 1 : .6) + r() * .9, vz: Math.sin(a) * spd + carry * dirY, life: .65 + r() * .25, size0: .7, size1: 1.45, color: VFX_PALETTES.tank.dust, color2: VFX_PALETTES.tank.dustDark }, quality);
        }
        this.stats.envLandDust += ev.count;
      }
    }
  }

  _spawnBushRipples(ev) {
    const enters = ev.bushId >= 0, exits = ev.prevBushId >= 0;
    if (exits) {
      this._addDecal({
        kind: 'ripple', x: enters ? ev.prevX ?? ev.x : ev.x, y: enters ? ev.prevY ?? ev.y : ev.y,
        radius0: ev.radius * .65, radius: ev.radius + 1, life: .46, color: '#93b768',
      });
    }
    if (enters) {
      this._addDecal({
        kind: 'ripple', x: ev.x, y: ev.y,
        radius0: ev.radius * .4, radius: ev.radius + 1.35, life: .58, color: '#c2dc85',
      });
    }
  }

  _updateFallbackBushRipples(world, playerTeam) {
    if (this.externalEnvFx) return;
    const snapshots = [];
    for (const unit of world.entities || []) {
      if (unit.type !== 'hero' || !unit.alive || !effectVisible(unit, playerTeam)) continue;
      const pos = this.visualPos(unit);
      snapshots.push({
        id: unit.id, x: pos.x, y: pos.y, radius: unit.radius || .6,
        bushId: unit.inBush ?? -1, motion: pos.kind ?? null, alive: true, vanished: pos.vanished,
      });
    }
    for (const ev of this.fallbackBushTracker.update(snapshots, 0)) {
      if (ev.type === 'bush-leaf') this._spawnBushRipples(ev);
    }
  }

  _addDecal(d) {
    const decal = { age: 0, rot: 0, alpha: 1, mode: 'timed', vis: 1, fadeRate: 0, offX: 0, offY: 0, ...d };
    if (decal.xray === undefined) decal.xray = decal.kind === 'telegraph';
    if (this.decals.length >= VFX_DECAL_CAPACITY) {
      // Oldest decoration first (ordinary FIFO); only an enemy warning may
      // displace an ally warning. Never rotate an all-hostile warning pool.
      let victim = -1;
      let weakest = poolPriority(decal, this);
      for (let i = 0; i < this.decals.length; i++) {
        const priority = poolPriority(this.decals[i], this);
        if (priority === VFX_CUE_PRIORITY.decorative) { victim = i; break; }
        if (priority < weakest) { victim = i; weakest = priority; }
      }
      if (victim < 0) return null;
      if (victim === 0) this.decals.shift();
      else this.decals.splice(victim, 1);
    }
    this.decals.push(decal);
    return decal;
  }

  holdDecal(d, fadeIn = DECAL_HOLD_FADE_IN) {
    return this._addDecal({ ...d, mode: 'hold', vis: fadeIn > 0 ? 0 : 1, fadeRate: fadeIn > 0 ? 1 / fadeIn : 0 });
  }

  releaseDecal(decal, fade = DECAL_RELEASE_FADE) {
    const i = this.decals.indexOf(decal);
    if (i < 0 || decal.mode === 'releasing') return false;
    if (fade <= 0) {
      this.decals.splice(i, 1);
      return true;
    }
    decal.mode = 'releasing';
    decal.fadeRate = 1 / fade;
    return true;
  }

  _addShape(s) {
    if (this.shapes.length >= 240) this.shapes.shift();
    this.shapes.push({ age: 0, delay: 0, ...s });
  }

  _addRibbon(r) {
    if (this.ribbons.length >= 96) this.ribbons.shift();
    this.ribbons.push({ age: 0, ...r });
  }

  // GAP-379: orig-ref/index.html anchor.trail @843556: dust c+.05/.45,
  // energy c+.06/1.2 (emission window / particle lifetime). Existing ribbons stay intact.
  startAnchorTrail(unitId, duration, dustColor, energyColor, origin = null) {
    if (unitId == null || !Number.isFinite(duration) || duration <= 0) return false;
    this.anchorTrails.set(unitId, { age: 0, next: 1/30, duration, dustColor, energyColor, previous: origin });
    return true;
  }

  _stepAnchorTrails(world, step, quality, playerTeam) {
    for (const [id, trail] of this.anchorTrails) {
      const unit = world.entities?.find(e => e.id === id);
      const pos = unit?.alive && effectVisible(unit, playerTeam) ? this.visualPos(unit) : null;
      if (!pos || pos.vanished) { this.anchorTrails.delete(id); continue; }
      const end = trail.age + step;
      // Fixed local sampling cadence. Interpolate between frame samples so a long
      // frame leaves a trail along the traversed path instead of a pile at its end.
      const previous = trail.previous || pos;
      while (trail.next <= Math.min(end, trail.duration + .06) + 1e-9) {
        const f = step > 0 ? clamp((trail.next - trail.age) / step, 0, 1) : 1;
        const x = lerp(previous.x, pos.x, f), z = lerp(previous.y, pos.y, f);
        const lift = lerp(previous.lift, pos.lift, f);
        const age = Math.max(0, end - trail.next);
        if (trail.next <= trail.duration + .05 + 1e-9 && age < .45) {
          this._addParticle({ kind: 'dust', tag: 'anchor_trail_dust', age, x, y: .2 + lift, z,
            life: .45, size0: .22, size1: .55, color: trail.dustColor }, quality);
        }
        if (age < 1.2) {
          this._addParticle({ kind: 'mote', tag: 'anchor_trail_energy', age, x, y: .95 + lift, z,
            life: 1.2, size0: .14, size1: .035, color: trail.energyColor }, quality);
        }
        trail.next += 1/30;
      }
      trail.age = end;
      trail.previous = pos;
      if (end >= trail.duration + .06) this.anchorTrails.delete(id);
    }
  }

  // Preserve not-yet-visible delayed particles; evict the oldest ready one first.
  _trimParticles(cap) {
    while (this.particles.length > cap) {
      const evictAt = this.particles.findIndex(p => !(Number.isFinite(p.delay) && p.delay > 0));
      this.particles.splice(evictAt >= 0 ? evictAt : 0, 1);
    }
  }

  _addParticle(p, quality) {
    // Delayed callbacks may have captured a different tier at cast time.
    const cap = this.particleCap ?? this._cap(quality);
    this.particles.push({ age: 0, delay: 0, vx: 0, vy: 0, vz: 0, gravity: 0, ...p });
    this._trimParticles(cap);
  }

  _after(delay, fn) {
    if (delay <= 0) { fn(); return; }
    this.delayed.push({ at: this.time + delay, fn });
  }

  _updateStatuses(world, step) {
    // Frame-drawn geometry and control particles share each status instance.
    // Deleting the entry invalidates any particles it owns.
    for (const effects of this.statusFx.values()) effects.seen = false;
    for (const e of world.entities || []) {
      if (!e.alive) continue;
      let effects = this.statusFx.get(e.id);
      for (const [kind, read] of statusReaders) {
        const value = read(e, world.time ?? 0);
        if (!(value > 0)) {
          effects?.delete(kind);
          continue;
        }
        if (!effects) this.statusFx.set(e.id, effects = new Map());
        let fx = effects.get(kind);
        if (!fx) {
          fx = { kind, age: 0, value };
          effects.set(kind, fx);
        }
        fx.age += step;
        fx.value = value;
        fx.unit = e;
      }
      if (effects) effects.seen = true;
    }
    for (const [id, effects] of this.statusFx) {
      if (!effects.seen || !effects.size) this.statusFx.delete(id);
    }
  }

  _emitControlIcons(world, quality, playerTeam) {
    for (const unit of world.entities || []) {
      if (!unit.alive || !effectVisible(unit, playerTeam)) continue;
      for (const fx of this.statusFx.get(unit.id)?.values() || []) {
        const spec = controlIcons[fx.kind];
        if (!spec || fx.age < (fx.nextIconAt ?? 0)) continue;
        fx.nextIconAt = fx.age + spec.interval * (quality === 'low' ? 1.65 : 1);
        const phase = unit.id * 1.7 + fx.age * 5.2;
        const size = unit.type === 'hero' ? 1 : clamp((unit.radius || .5) * 1.4, .55, 1.6);
        const vp = this.visualPos(unit);
        this._addParticle({
          kind: spec.kind, x: vp.x + Math.cos(phase) * spec.radius * size,
          y: vp.lift + spec.height * size, z: vp.y + Math.sin(phase) * spec.radius * size,
          vy: spec.rise * size,
          life: .38, size0: spec.size * size, size1: .07 * size, color: spec.color,
          control: { fx, phase, spec, size },
        }, quality);
      }
    }
  }

  _updateShieldAuras(world, playerTeam) {
    const active = new Set();
    for (const unit of world.entities || []) {
      if (!unit.alive || unit.type !== 'hero' || !(unit.shield > 0) || !effectVisible(unit, playerTeam)) continue;
      active.add(unit.id);
      let decal = this.shieldAuras.get(unit.id);
      if (!decal || !this.decals.includes(decal)) {
        const radius = clamp((unit.radius || .6) * 1.85, 1.1, 2.1);
        decal = this.holdDecal({
          kind: 'ripple', x: unit.x, y: unit.y, radius, followId: unit.id, life: Infinity,
          color: SHIELD_BODY_COLORS[relativeTeam(unit.team, playerTeam)] || SHIELD_BODY_COLORS.blue,
          pulseRadius: radius, pulseRate: 10,
        });
        if (!decal) continue; // Full warning pool: retry the aura next update.
        this.shieldAuras.set(unit.id, decal);
      }
      decal.pulseRate = unit.shieldTimer > 0 && unit.shieldTimer <= .8 ? 22 : 10;
    }
    for (const [id, decal] of this.shieldAuras) {
      if (active.has(id)) continue;
      this.shieldAuras.delete(id);
      this.releaseDecal(decal, 0);
    }
  }

  update(world, dt = 1 / 60, quality = 'high', playerTeam = 'blue') {
    if (!world) return;
    if (this.world !== world) this.reset(world);
    this._warningUnits = null;
    this._warningTeam = playerTeam;
    const seconds = Number(dt);
    const step = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
    this.time += step;
    this._setParticleQuality(quality);
    this._updateStatuses(world, step);
    const lowQ = quality === 'low';
    const scaleN = n => Math.max(1, Math.round(lowQ ? n * .55 : n));

    // 1. Ingest fresh simulation effects
    let maxSeen = this.seenFx;
    for (const fx of world.effects || []) {
      if (fx.id <= this.seenFx) continue;
      if (fx.id > maxSeen) maxSeen = fx.id;
      this._onEffect(fx, world, quality, playerTeam, scaleN);
    }
    this.seenFx = maxSeen;

    // 1b. Ingest fresh structured gameplay events (monster_slain, buff_gain, epicSlain, tower_destroyed, core_destroyed)
    this._consumeEvents(world, quality, playerTeam, scaleN);

    if (this.castCircles.length) {
      this.castCircles = this.castCircles.filter(circle => {
        circle.age += step;
        return circle.age < circle.life;
      });
    }

    // 2. Run scheduled delayed bursts
    if (this.delayed.length) {
      const keep = [];
      for (const job of this.delayed) {
        if (job.at <= this.time + 1e-6) job.fn();
        else keep.push(job);
      }
      this.delayed = keep;
    }

    // 3. Advance render-side motions and consume stepwise dash results
    for (const [uid, m] of this.motions.entries()) {
      const unit = world.entities?.find(e => e.id === uid);
      if (m.kind !== 'dash' && !unit?.alive) {
        this.motions.delete(uid);
        continue;
      }
      if (m.kind === 'dash') {
        const cast = m.castFx;
        // Simulation appends only first contacts, in order. Read each entry once.
        if (cast.hitPts) {
          while (m.hitsSeen < cast.hitPts.length) {
            const { x, y } = cast.hitPts[m.hitsSeen++];
            if (m.heroId === 'assassin') this._spawnAssassinS1Hit(x, y, m.yaw, quality, scaleN);
            else this._spawnFighterS2Hit(x, y, m.yaw, quality, scaleN);
          }
        }
        if (!unit?.alive || unit._dash?.castFx !== cast) {
          // A buffered flash can already have moved the unit past this endpoint.
          if (unit?.alive) m.onArrive?.(cast.toX, cast.toY);
          this.motions.delete(uid);
          continue;
        }
      }

      m.age += step;
      const t = clamp(m.age / Math.max(.001, m.dur), 0, 1);
      const pos = this.visualPos({ id: uid, x: m.toX, y: m.toY });
      if (m.kind === 'dash' && m.heroId === 'tank') {
        m.emitAcc = (m.emitAcc || 0) + step;
        const r = m.rng;
        while (m.emitAcc >= .04 && t < 1) {
          m.emitAcc -= .04;
          const dx = m.dirX, dy = m.dirY;
          this._addParticle({
            kind: 'dust', x: pos.x + (r() - .5) * .9, y: .25, z: pos.y + (r() - .5) * .9,
            vx: -dx * 2 + (r() - .5) * 1.4, vy: .5 + r() * .9, vz: -dy * 2 + (r() - .5) * 1.4,
            life: .45 + r() * .25, size0: .6, size1: 1.35, color: VFX_PALETTES.tank.dust, color2: VFX_PALETTES.tank.dustDark,
          }, quality);
          const side = r() < .5 ? 1 : -1;
          this._addParticle({
            kind: 'streak', x: pos.x + dx * .8 - dy * side * .7, y: .6 + r() * 1.2, z: pos.y + dy * .8 + dx * side * .7,
            vx: -dx * 8 - dy * side * 1.6, vy: (r() - .5) * .4, vz: -dy * 8 + dx * side * 1.6,
            life: .16, size0: .22, size1: .06, color: VFX_PALETTES.tank.hot, color2: VFX_PALETTES.tank.glow,
          }, quality);
        }
      }
      if (m.kind === 'leap' && m.heroId === 'tank') {
        m.emitAcc = (m.emitAcc || 0) + step;
        const r = m.rng;
        while (m.emitAcc >= .045 && t < 1) {
          m.emitAcc -= .045;
          this._addParticle({
            kind: 'ember', x: pos.x + (r() - .5) * .6, y: Math.max(.2, pos.lift + .6), z: pos.y + (r() - .5) * .6,
            vx: (r() - .5) * 1.2, vy: -.6, vz: (r() - .5) * 1.2,
            life: .32, size0: .28, size1: .08, color: VFX_PALETTES.tank.hot, color2: VFX_PALETTES.tank.deep,
          }, quality);
        }
      }
      if (m.kind === 'dash' && m.heroId === 'assassin') {
        m.emitAcc = (m.emitAcc || 0) + step;
        const r = m.rng;
        while (m.emitAcc >= .028 && t < 1) {
          m.emitAcc -= .028;
          const side = r() < .5 ? 1 : -1;
          const dx = m.dirX, dy = m.dirY;
          this._addParticle({
            kind: 'inkDot', x: pos.x + (r() - .5) * .5, y: .45 + r() * .6, z: pos.y + (r() - .5) * .5,
            vx: -dy * side * (2.6 + r() * 3.0) - dx * 1.5, vy: 1.4 + r() * 2.2, vz: dx * side * (2.6 + r() * 3.0) - dy * 1.5,
            gravity: 9.5, life: .42 + r() * .2, size0: .22, size1: .1, color: VFX_PALETTES.assassin.ink, color2: VFX_PALETTES.assassin.deep,
          }, quality);
        }
      }
      if (m.kind === 'dash' && m.heroId === 'fighter') {
        m.emitAcc = (m.emitAcc || 0) + step;
        const r = m.rng;
        while (m.emitAcc >= .035 && t < 1) {
          m.emitAcc -= .035;
          const dx = m.dirX, dy = m.dirY;
          this._addParticle({
            kind: 'ember', x: pos.x + (r() - .5) * .65, y: .55 + r() * .6, z: pos.y + (r() - .5) * .65,
            vx: -dx * (2.5 + r() * 2.5) + (r() - .5) * 2.0, vy: 1.2 + r() * 1.8, vz: -dy * (2.5 + r() * 2.5) + (r() - .5) * 2.0,
            gravity: 7, life: .28 + r() * .14, size0: .22, size1: .05, color: VFX_PALETTES.fighter.hot, color2: VFX_PALETTES.fighter.deep,
          }, quality);
        }
      }
      if (m.kind !== 'dash' && m.age >= m.dur) this.motions.delete(uid);
    }

    // 4. Maintain Fan Kuai s2 3-orbiting-shield aura & detect shield break
    const liveTankIds = new Set();
    for (const e of world.entities || []) {
      if (e.type !== 'hero' || e.heroId !== 'tank') continue;
      liveTankIds.add(e.id);
      const prev = this.shieldState.get(e.id) || { prevShield: 0 };
      const curShield = e.alive ? (e.shield || 0) : 0;
      if (prev.prevShield > 0 && curShield <= 0 && e.alive) {
        // Fallback shatter if broken by decay/damage without already triggering
        if (!prev.shatteredAt || this.time - prev.shatteredAt > .15) {
          prev.shatteredAt = this.time;
          this._spawnTankShieldBreak(e.x, e.y, e.id, quality, scaleN);
        }
      }
      prev.prevShield = curShield;
      this.shieldState.set(e.id, prev);
      if (curShield > 0 && e.alive) {
        let aura = this.orbitShields.get(e.id);
        if (!aura) {
          aura = {
            unitId: e.id, x: e.x, y: e.y, team: e.team, radius: 4.5,
            orbitRadius: 2.05, angularSpeed: 1.1, plates: 3, age: 0, phase: (e.id * 1.3) % TAU,
            dustAcc: 0, rng: makeRng(e.id * 997 + 17),
          };
          this.orbitShields.set(e.id, aura);
        }
        const vp = this.visualPos(e);
        aura.x = vp.x; aura.y = vp.y; aura.team = e.team; aura.age += step;
        aura.dustAcc += step;
        const rate = lowQ ? .3 : .16;
        while (aura.dustAcc >= rate) {
          aura.dustAcc -= rate;
          const a = aura.rng() * TAU, d = aura.radius * (.55 + aura.rng() * .45);
          this._addParticle({
            kind: 'dust', x: aura.x + Math.cos(a) * d, y: .18, z: aura.y + Math.sin(a) * d,
            vx: -Math.cos(a) * 1.4, vy: .42, vz: -Math.sin(a) * 1.4,
            life: .68, size0: .45, size1: .85, color: VFX_PALETTES.tank.dust, color2: VFX_PALETTES.tank.dustDark,
          }, quality);
        }
      } else {
        this.orbitShields.delete(e.id);
      }
    }
    for (const id of this.orbitShields.keys()) if (!liveTankIds.has(id)) this.orbitShields.delete(id);

    // 4b. Maintain Li Guang s2 guaranteed-crit bow-ready aura during critWindow
    const liveCritIds = new Set();
    for (const e of world.entities || []) {
      if (e.type !== 'hero' || e.heroId !== 'marksman' || !e.alive) continue;
      if ((e._critUntil || 0) > (world.time || 0)) {
        liveCritIds.add(e.id);
        let aura = this.critAuras.get(e.id);
        if (!aura) {
          aura = { unitId: e.id, x: e.x, y: e.y, team: e.team, age: 0, moteAcc: 0, rng: makeRng(e.id * 617 + 19) };
          this.critAuras.set(e.id, aura);
        }
        aura.x = e.x; aura.y = e.y; aura.team = e.team; aura.age += step;
        aura.moteAcc += step;
        const rate = lowQ ? .28 : .14;
        while (aura.moteAcc >= rate) {
          aura.moteAcc -= rate;
          const a = aura.rng() * TAU;
          this._addParticle({
            kind: 'mote', x: e.x + Math.cos(a) * .72, y: 1.0 + aura.rng() * .6, z: e.y + Math.sin(a) * .72,
            vx: Math.cos(a) * .5, vy: 1.3 + aura.rng() * .8, vz: Math.sin(a) * .5,
            life: .35, size0: .22, size1: .05, color: VFX_PALETTES.marksman.accent, color2: VFX_PALETTES.marksman.hot,
          }, quality);
        }
      }
    }
    for (const id of this.critAuras.keys()) if (!liveCritIds.has(id)) this.critAuras.delete(id);

    // 4c. Maintain Cheng Yaojin ult 3s spinning whirlwind aura (3D vortex cone + dual counter-rotating 12 rad/s axe halos + ~22/s orbiting sand/sparks)
    const liveSpinIds = new Set();
    const spinRings = new Map();
    for (const fx of world.effects || []) {
      if (fx.kind === 'ring' && fx.zone === 'spin' && fx.followId != null) spinRings.set(fx.followId, fx);
    }
    for (const e of world.entities || []) {
      if (e.type !== 'hero' || e.heroId !== 'fighter' || !e.alive) continue;
      const ringFx = spinRings.get(e.id);
      if ((e._spinUntil || 0) > (world.time || 0) || ringFx) {
        liveSpinIds.add(e.id);
        let aura = this.spinAuras.get(e.id);
        const rad = ringFx?.radius || 4.2;
        if (!aura) {
          aura = {
            unitId: e.id, x: e.x, y: e.y, team: e.team, radius: rad,
            age: 0, duration: ringFx?.maxLife || 3, phase: e.facing || 0,
            coneHeight: 2.1, coneSpin: 7, haloSpeed: 12,
            particleAcc: 0, rng: makeRng(e.id * 743 + 29),
          };
          this.spinAuras.set(e.id, aura);
        }
        const vp = this.visualPos(e);
        aura.x = vp.x; aura.y = vp.y; aura.team = e.team; aura.radius = rad;
        aura.age += step;
        aura.particleAcc += step;
        const P = VFX_PALETTES.fighter;
        const emitPerSec = lowQ ? 12 : 22;
        const interval = 1 / emitPerSec;
        while (aura.particleAcc >= interval) {
          aura.particleAcc -= interval;
          const r = aura.rng, ang = r() * TAU;
          this.stats.fighterUltOrbitParticles++;
          if (r() < .6) {
            const r0 = rad * (.45 + r() * .25), r1 = rad * (.9 + r() * .15);
            this._addParticle({
              kind: 'dust', orbit: true, centerId: e.id, cx: aura.x, cz: aura.y,
              x: aura.x + Math.cos(ang) * r0, y: .15 + r() * .45, z: aura.y + Math.sin(ang) * r0,
              r0, r1, ang, angVel: -5, vy: .3 + r() * .7,
              life: .4 + r() * .2, size0: .5, size1: 1.0, color: P.sand, color2: P.dustDark,
            }, quality);
          } else {
            const r0 = rad * (.7 + r() * .2), r1 = rad * (.95 + r() * .15);
            this._addParticle({
              kind: 'ember', orbit: true, centerId: e.id, cx: aura.x, cz: aura.y,
              x: aura.x + Math.cos(ang) * r0, y: .4 + r() * 1.0, z: aura.y + Math.sin(ang) * r0,
              r0, r1, ang, angVel: -9, vy: .5 + r() * 1.5,
              life: .16 + r() * .08, size0: .22, size1: .06, color: P.spark, color2: P.deep,
            }, quality);
          }
        }
      }
    }
    for (const [id, aura] of Array.from(this.spinAuras.entries())) {
      if (!liveSpinIds.has(id)) {
        this._spawnFighterUltEnd(aura.x, aura.y, aura.radius, id, quality);
        this.spinAuras.delete(id);
      }
    }

    // 5. Continuous zone emitters (Fan Kuai ult 3s fissure bubbling, Wang Zhaojun s2 shrinking well, ult storm plumes)
    for (const fx of world.effects || []) {
      if (fx.kind !== 'ring') continue;
      const maxLife = fx.maxLife || 1;
      const elapsed = maxLife - (fx.life ?? 0);
      if (fx.zone === 'tank') {
        const leapWait = fx.leapTime || 0;
        if (elapsed >= leapWait) {
          const r = makeRng((fx.id * 313 + Math.floor(this.time * 60)) >>> 0);
          const count = lowQ ? (step > 0 && r() < .35 ? 1 : 0) : (step > 0 && r() < Math.min(1, step * 12) ? 1 : 0);
          for (let i = 0; i < count; i++) {
            const a = r() * TAU, rad = (fx.radius || 4.5) * Math.sqrt(r()) * .92;
            const px = fx.x + Math.cos(a) * rad, pz = fx.y + Math.sin(a) * rad, roll = r();
            if (roll < .55) {
              this._addParticle({ kind: 'dust', x: px, y: .12, z: pz, vx: 0, vy: .6 + r() * .6, vz: 0, life: .85, size0: .48, size1: 1.1, color: VFX_PALETTES.tank.dust, color2: VFX_PALETTES.tank.dustDark }, quality);
            } else if (roll < .88) {
              this._addParticle({ kind: 'debris', x: px, y: .15, z: pz, vx: (r() - .5) * 1.2, vy: 2.2 + r() * 1.8, vz: (r() - .5) * 1.2, gravity: 8.5, life: .58, size0: .22, size1: .16, color: VFX_PALETTES.tank.earth, color2: VFX_PALETTES.tank.earthDark }, quality);
            } else {
              this._addParticle({ kind: 'ember', x: px, y: .15, z: pz, vx: (r() - .5) * .6, vy: 1.0 + r() * .9, vz: (r() - .5) * .6, life: .65, size0: .18, size1: .05, color: VFX_PALETTES.tank.hot, color2: VFX_PALETTES.tank.deep }, quality);
            }
          }
        }
      } else if (fx.vfx === 'mage_s2_well') {
        const r = makeRng((fx.id * 509 + Math.floor(this.time * 60)) >>> 0);
        const tries = lowQ ? 1 : 2;
        for (let i = 0; i < tries; i++) {
          if (step > 0 && r() < Math.min(1, step * 18)) {
            const a = r() * TAU, rad = (fx.radius || 3.4) * (.68 + r() * .35);
            const px = fx.x + Math.cos(a) * rad, pz = fx.y + Math.sin(a) * rad;
            this._addParticle({
              kind: 'mote', x: px, y: .2 + r() * .7, z: pz,
              vx: (-Math.cos(a) * 3.8 - Math.sin(a) * 2.2), vy: .5, vz: (-Math.sin(a) * 3.8 + Math.cos(a) * 2.2),
              life: .34, size0: .22, size1: .06, color: VFX_PALETTES.mage.hot, color2: VFX_PALETTES.mage.glow,
            }, quality);
          }
        }
      } else if (fx.zone === 'mage') {
        const delay = fx.delay || 0;
        if (elapsed >= delay) {
          const r = makeRng((fx.id * 701 + Math.floor(this.time * 60)) >>> 0);
          if (step > 0 && r() < Math.min(1, step * (lowQ ? 4 : 8))) {
            const a = r() * TAU, rad = (fx.radius || 5.2) * Math.sqrt(r()) * .9;
            this._addParticle({
              kind: 'plume', x: fx.x + Math.cos(a) * rad, y: 1.6 + r() * 1.4, z: fx.y + Math.sin(a) * rad,
              vx: (r() - .5) * .8, vy: -.55, vz: (r() - .5) * .8,
              life: 1.05, size0: .36, size1: .28, rot: r() * TAU, color: VFX_PALETTES.mage.plume, color2: VFX_PALETTES.mage.glow,
            }, quality);
          }
        }
      } else if (fx.zone === 'arrows') {
        const delay = fx.delay || 0;
        if (elapsed >= delay) {
          const r = makeRng((fx.id * 829 + Math.floor(this.time * 60)) >>> 0);
          // Continuous ~10 slanted falling arrows/sec during 3s arrow rain zone
          const rate = lowQ ? 5 : 10;
          if (step > 0 && r() < Math.min(1, step * rate)) {
            const a = r() * TAU, rad = (fx.radius || 5) * Math.sqrt(r()) * .92;
            const tx = fx.x + Math.cos(a) * rad, tz = fx.y + Math.sin(a) * rad;
            const sdx = fx.x - (fx.startX ?? fx.x - 4), sdz = fx.y - (fx.startY ?? fx.y);
            const slen = Math.hypot(sdx, sdz) || 1;
            const sxDir = sdx / slen, szDir = sdz / slen;
            this._spawnRainArrow(tx, tz, sxDir, szDir, 0, false, r, quality);
          }
          if ((fx.life ?? 0) <= step + .045 && !fx._finishRingDone) {
            fx._finishRingDone = true;
            this._addDecal({ kind: 'ring', x: fx.x, y: fx.y, radius0: (fx.radius || 5) * .45, radius: (fx.radius || 5) * 1.08, life: .42, color: VFX_PALETTES.marksman.glow });
          }
        }
      }
    }

    // 6. Advance decals, shapes, ribbons, particles
    this._updateRecallColumns(playerTeam);
    this._emitRewardEffects(world, quality, playerTeam, scaleN);
    this._updateShieldAuras(world, playerTeam);
    this.decals = this.decals.filter(d => {
      if (d.warningOwner != null && !world.entities?.find(e => e.id === d.warningOwner)?.alive) return false;
      if (d.warningStart != null) {
        d.age = Math.max(0, world.time - d.warningStart);
        if (d.age + 1e-8 >= d.life) return false;
      }
      let follow = null;
      if (d.followId != null) {
        const u = world.entities?.find(e => e.id === d.followId);
        if (u?.alive && (!(d.pulseRadius || d.visibleFollow) || effectVisible(u, playerTeam))) {
          const vp = this.visualPos(u);
          follow = { x: vp.x, y: vp.y };
        }
      }
      if ((d.pulseRadius || d.visibleFollow) && d.followId != null && !follow) return false;
      const s = advanceDecal(d, d.warningStart == null ? step : 0, follow);
      if (d.pulseRadius) {
        if (d.mode === 'hold') {
          s.age += step;
          s.vis = clamp(s.age / DECAL_HOLD_FADE_IN, 0, 1);
        }
        const phase = (d.pulsePhase || 0) + d.pulseRate * step;
        d.pulsePhase = phase % TAU;
        const pulse = .5 - .5 * Math.cos(d.pulsePhase);
        const growth = d.mode === 'hold' ? 1 : lerp(.82, 1.15, clamp(s.age / d.life, 0, 1));
        d.radius = d.radius0 = d.pulseRadius * growth * lerp(.91, 1.09, pulse);
        s.vis *= lerp(.58, 1, pulse);
      }
      d.age = s.age; d.delay = s.delay; d.x = s.x; d.y = s.y; d.mode = s.mode; d.vis = s.vis; d.fadeRate = s.fadeRate;
      return s.alive;
    });

    const shapeHooks = [];
    this.shapes = this.shapes.filter(s => {
      const u = s.followId == null ? null : world.entities?.find(e => e.id === s.followId);
      if (s.visibleFollow && (!u?.alive || !effectVisible(u, playerTeam))) return false;
      if (s.recall) {
        if (this.statusFx.get(u.id)?.get('recall') !== s.recall) return false;
        const progress = 1 - clamp(s.recall.value / RECALL_CHANNEL, 0, 1);
        s.height = lerp(4.8, 8, progress);
        s.radius0 = s.radius1 = lerp(.64, .26, progress);
      }
      if (s.delay > 0) { s.delay -= step; return true; }
      if (!s.recall) s.age += step;
      if (s.followId != null) {
        if (u) {
          const vp = this.visualPos(u);
          s.x = vp.x + (s.offX || 0);
          s.z = vp.y + (s.offZ || 0);
          s.y = (s.baseY ?? 0) + vp.lift + (s.rise || 0) * s.age;
        }
      } else {
        s.x += (s.vx || 0) * step;
        s.y += (s.vy || 0) * step;
        s.z += (s.vz || 0) * step;
        if (s.gravity) s.vy -= s.gravity * step;
      }
      if (s.spin) s.yaw = (s.yaw || 0) + s.spin * step;
      // Sonic wave mid-flight string sparks & target hit ripples
      if (s.kind === 'sonicWave') {
        const t = clamp(s.age / Math.max(.001, s.life), 0, 1);
        const wx = lerp(s.startX, s.toX, t), wz = lerp(s.startY, s.toY, t);
        s.x = wx; s.z = wz;
        s.sparkAcc = (s.sparkAcc || 0) + step;
        const rate = lowQ ? .06 : .032;
        while (s.sparkAcc >= rate && t < 1) {
          s.sparkAcc -= rate;
          const side = s.rng() < .5 ? 1 : -1;
          const spd = 4.2 + s.rng() * 3.0;
          this._addParticle({
            kind: 'string', x: wx - s.dirX * (.25 + s.rng() * .9), y: 1.15 + (s.rng() - .5) * .2, z: wz - s.dirY * (.25 + s.rng() * .9),
            vx: -s.dirY * side * spd, vy: (s.rng() - .5) * .4, vz: s.dirX * side * spd,
            life: .14, size0: .22, size1: .05, color: VFX_PALETTES.mage.stringGold, color2: VFX_PALETTES.mage.glow,
          }, quality);
        }
        if (Array.isArray(s.hitPts)) {
          const traveled = t * s.dist;
          for (const hp of s.hitPts) {
            if (!hp.triggered && traveled >= hp.d - .6) {
              hp.triggered = true;
              shapeHooks.push(() => this._spawnMageS1TargetHit(hp.x, hp.y, quality, scaleN));
            }
          }
        }
      } else if (s.kind === 'dagger') {
        const t = clamp(s.age / Math.max(.001, s.life), 0, 1);
        const wx = lerp(s.startX, s.toX, t), wz = lerp(s.startY, s.toY, t);
        s.x = wx; s.z = wz;
        s.roll = (s.roll || 0) + (s.rollSpeed || 3) * TAU * step;
        s.dotAcc = (s.dotAcc || 0) + step;
        const rate = lowQ ? .12 : (1 / 14);
        while (s.dotAcc >= rate && t < 1) {
          s.dotAcc -= rate;
          this._addParticle({
            kind: 'inkDot', x: wx + (s.rng() - .5) * .25, y: 1.05 + (s.rng() - .5) * .2, z: wz + (s.rng() - .5) * .25,
            vx: -s.dirX * 1.4 + (s.rng() - .5) * 1.2, vy: .3 + s.rng() * .8, vz: -s.dirY * 1.4 + (s.rng() - .5) * 1.2,
            gravity: 8, life: .32 + s.rng() * .16, size0: .18, size1: .08, color: VFX_PALETTES.assassin.ink, color2: VFX_PALETTES.assassin.deep,
          }, quality);
        }
        if (s.age >= s.life && !s.resolved) {
          s.resolved = true;
          shapeHooks.push(() => {
            if (s.hitTarget) this._spawnAssassinS2Hit(s.toX, s.toY, s.yaw, s.seedId, quality, scaleN);
            else this._spawnAssassinS2Stuck(s.toX, s.toY, s.yaw, s.seedId, quality, scaleN);
          });
        }
      } else if (s.kind === 'heavyArrow') {
        const t = clamp(s.age / Math.max(.001, s.life), 0, 1);
        const wx = lerp(s.startX, s.toX, t), wz = lerp(s.startY, s.toY, t);
        s.x = wx; s.z = wz;
        s.roll = (s.roll || 0) + (s.rollSpeed || 4) * TAU * step;
        s.grassAcc = (s.grassAcc || 0) + step;
        const rate = lowQ ? .11 : (1 / 16);
        while (s.grassAcc >= rate && t < 1) {
          s.grassAcc -= rate;
          const side = s.rng() < .5 ? 1 : -1;
          this._addParticle({
            kind: 'grass', x: wx - s.dirY * side * (.35 + s.rng() * .4), y: .18 + s.rng() * .25, z: wz + s.dirX * side * (.35 + s.rng() * .4),
            vx: -s.dirY * side * (2.0 + s.rng() * 2.2) + s.dirX * 1.8, vy: 1.8 + s.rng() * 1.8, vz: s.dirX * side * (2.0 + s.rng() * 2.2) + s.dirY * 1.8,
            gravity: 7.5, life: .48 + s.rng() * .2, size0: .32, size1: .22, rot: s.rng() * TAU,
            color: VFX_PALETTES.marksman.grass, color2: VFX_PALETTES.marksman.glow,
          }, quality);
        }
        if (s.age >= s.life && !s.resolved) {
          s.resolved = true;
          shapeHooks.push(() => {
            if (s.stoppedOnHero) this._spawnMarksmanS1Hit(s.toX, s.toY, s.yaw, s.seedId, quality, scaleN);
            else this._spawnMarksmanS1Stuck(s.toX, s.toY, s.yaw, s.seedId, quality, scaleN);
          });
        }
      }
      return s.age < s.life;
    });
    for (const fn of shapeHooks) fn();

    this.ribbons = this.ribbons.filter(r => {
      r.age += step;
      if (r.followId != null) {
        const u = world.entities?.find(e => e.id === r.followId);
        if (u) {
          const vp = this.visualPos(u);
          r.x1 = vp.x; r.y1 = vp.lift + (r.h1 ?? .9); r.z1 = vp.y;
        }
      }
      return r.age < r.life;
    });

    this.particles = this.particles.filter(p => {
      const anchor = p.unitAnchor && world.entities?.find(e => e.id === p.unitAnchor.id);
      if (p.unitAnchor && (!anchor?.alive || !effectVisible(anchor, playerTeam))) return false;
      // Only the part of this frame after the delay advances the particle.
      const activeStep = Math.max(0, step - p.delay);
      p.delay = Math.max(0, p.delay - step);
      if (p.delay > 0) return true;
      p.age += activeStep;
      if (!(p.age < p.life)) return false;
      if (anchor) {
        const vp = this.visualPos(anchor);
        p.x = vp.x + p.unitAnchor.dx + p.vx * p.age;
        p.y = vp.lift + p.unitAnchor.height + p.vy * p.age;
        p.z = vp.y + p.unitAnchor.dz + p.vz * p.age;
      } else if (p.control) {
        const { fx, phase, spec, size } = p.control;
        const { unit } = fx;
        if (this.statusFx.get(unit.id)?.get(fx.kind) !== fx || !effectVisible(unit, playerTeam)) return false;
        const vp = this.visualPos(unit);
        const a = phase + p.age * 3;
        p.x = vp.x + Math.cos(a) * spec.radius * size;
        p.y = vp.lift + (spec.height + spec.rise * p.age) * size;
        p.z = vp.y + Math.sin(a) * spec.radius * size;
      } else if (p.orbit) {
        if (p.centerId != null) {
          const cu = world.entities?.find(e => e.id === p.centerId);
          if (cu) { const vp = this.visualPos(cu); p.cx = vp.x; p.cz = vp.y; }
        }
        const t = clamp(p.age / Math.max(.001, p.life), 0, 1);
        p.ang = (p.ang || 0) + (p.angVel || -6) * activeStep;
        const rad = lerp(p.r0 ?? 1, p.r1 ?? 4, t);
        const nx = (p.cx ?? 0) + Math.cos(p.ang) * rad;
        const nz = (p.cz ?? 0) + Math.sin(p.ang) * rad;
        if (activeStep > 1e-5) { p.vx = (nx - p.x) / activeStep; p.vz = (nz - p.z) / activeStep; }
        p.x = nx; p.z = nz;
        p.y += (p.vy || 0) * activeStep;
      } else {
        p.x += p.vx * activeStep;
        p.y += p.vy * activeStep;
        p.z += p.vz * activeStep;
        if (p.gravity) {
          p.vy -= p.gravity * activeStep;
          if (p.y < .06) { p.y = .06; p.vy *= -.28; p.vx *= .7; p.vz *= .7; }
        }
      }
      return true;
    });
    this._stepAnchorTrails(world, step, quality, playerTeam);
    this._emitControlIcons(world, quality, playerTeam);
    this._updateFallbackBushRipples(world, playerTeam);
  }

  _updateRecallColumns(playerTeam) {
    for (const [id, statuses] of this.statusFx) {
      const recall = statuses.get('recall');
      if (!recall || !effectVisible(recall.unit, playerTeam) || this.shapes.some(s => s.recall === recall)) continue;
      this._addShape({
        kind: 'pillar', followId: id, visibleFollow: true, recall,
        life: Infinity, color: RECALL_LIGHT, color2: '#367fca',
      });
    }
  }

  _emitRewardEffects(world, quality, playerTeam, scaleN) {
    const leveled = new Map();
    let maxSeen = this.seenEvent;
    let maxSeenLevel = this.seenLevelEvent;
    for (const ev of world.events || []) {
      if (!ev || typeof ev !== 'object' || !Number.isFinite(ev.id)) continue;
      const isNewEvent = ev.id > this.seenEvent;
      const isNewLevelEvent = ev.id > this.seenLevelEvent;
      if (!isNewEvent && !isNewLevelEvent) continue;
      const age = Math.max(0, (world.time ?? 0) - (ev.time ?? 0));
      if (isNewEvent) {
        maxSeen = Math.max(maxSeen, ev.id);
        if (ev.type === 'gold' && ev.isPlayer === true && Object.hasOwn(COMBAT_REWARD_STYLES, ev.reason)
            && Number.isFinite(ev.amount) && ev.amount > 0 && age < .25) {
          this._spawnCombatReward(ev, world, quality, scaleN);
        }
      }
      if (isNewLevelEvent) {
        maxSeenLevel = Math.max(maxSeenLevel, ev.id);
        if (ev.type === 'level' && age < LEVEL_LIGHT_LIFE) leveled.set(ev.unitId, ev);
      }
    }
    this.seenEvent = maxSeen;
    this.seenLevelEvent = maxSeenLevel;
    for (const [id, ev] of leveled) {
      const unit = world.entities?.find(e => e.id === id);
      if (!unit?.alive || !effectVisible(unit, playerTeam)) continue;
      const { x, y } = this.visualPos(unit);
      const follow = { followId: id, visibleFollow: true };
      const age = Math.max(0, (world.time ?? 0) - (ev.time ?? 0));
      this._addDecal({ kind: 'ring', x, y, radius0: .55, radius: 2.2, life: LEVEL_LIGHT_LIFE, age, color: LEVEL_LIGHT, ...follow });
      for (let i = 0; i < 2; i++) {
        this._addShape({
          kind: 'hoop', x, z: y, y: .45 + i * .55, baseY: .45 + i * .55, rise: 2.4,
          scale0: 1.4, scale1: .75, life: LEVEL_LIGHT_LIFE, age,
          color: i === 0 ? LEVEL_LIGHT : '#fff2b0', ...follow,
        });
      }
      this._spawnLightColumn(x, y, LEVEL_LIGHT, '#fff2b0', 6.5, quality, follow, age);
    }
  }

  _spawnCombatReward(ev, world, quality, scaleN) {
    const unit = world.entities?.find(e => e.id === ev.unitId);
    const pos = unit?.alive ? this.visualPos(unit) : { x: ev.x, y: ev.y, lift: 0 };
    if (!Number.isFinite(pos.x) || !Number.isFinite(pos.y)) return;
    const style = COMBAT_REWARD_STYLES[ev.reason];
    const kill = ev.reason === 'kill';
    const height = kill ? 2.85 : 2.65;
    if (kill) {
      this._addParticle({
        kind: 'flash', x: pos.x, y: height + pos.lift, z: pos.y,
        unitAnchor: unit?.alive ? { id: unit.id, dx: 0, dz: 0, height } : null, vy: 1.3,
        life: .26, size0: .48, size1: 1.36, color: style.spark, color2: style.color,
      }, quality);
    }
    const r = makeRng(ev.id * 617 + 41), count = scaleN(style.count);
    for (let i = 0; i < count; i++) {
      const angle = i / count * TAU + r() * .36;
      const dx = Math.cos(angle) * .38, dz = Math.sin(angle) * .38;
      const speed = kill ? 1.7 : .7;
      this._addParticle({
        kind: 'glint', x: pos.x + dx, y: height + pos.lift, z: pos.y + dz,
        unitAnchor: unit?.alive ? { id: unit.id, dx, dz, height } : null,
        vx: Math.cos(angle) * speed, vz: Math.sin(angle) * speed, vy: 1.35 + r() * .75,
        delay: i * .035, life: kill ? .64 : .46, size0: kill ? .33 : .22, size1: .05,
        color: style.spark, color2: style.color,
      }, quality);
    }
  }

  _spawnLightColumn(x, y, color, hot, height, quality, follow = {}, age = 0) {
    if (age < .55) this._addShape({
      kind: 'pillar', x, y: 0, z: y, radius0: .58, radius1: .16, height, life: .55, age,
      color: hot, color2: color, ...follow,
    });
    if (follow.followId == null) {
      this._addDecal({ kind: 'ripple', x, y, radius0: .35, radius: 1.85, life: .48, color });
      this._addParticle({ kind: 'flash', x, y: .7, z: y, life: .2, size0: .7, size1: 1.7, color: hot, color2: color }, quality);
    }
  }

  _onEffect(fx, world, quality, playerTeam, scaleN) {
    // Generic hit layer (3 tiers: physical / magic / crit)
    if (fx.kind === 'hit') {
      this._spawnHit(fx, world, quality, scaleN);
      return;
    }
    if (fx.kind === 'heal') {
      // The legacy completion marker is emitted for both player and bot recalls.
      if (fx.color === '#b6e8ff' && fx.radius === 2.2 && fx.maxLife === .6) {
        this._spawnLightColumn(fx.x, fx.y, RECALL_LIGHT, '#e2fbff', 8, quality);
      }
      this._spawnHealPulse(fx, world, playerTeam, quality, scaleN);
      return;
    }
    if (fx.kind === 'death') {
      this._spawnDeathDissolve(fx, world, playerTeam, quality, scaleN);
      return;
    }

    // Legacy flash uses an untagged beam. Skill projectiles and dashes have tags.
    if (fx.kind === 'beam' && Number.isFinite(fx.toX) && Number.isFinite(fx.toY)) {
      if (!fx.vfx && fx.radius === .7 && fx.maxLife === .3) {
        this._spawnLightColumn(fx.x, fx.y, '#d18a40', '#ffda82', 3, quality);
        this._spawnLightColumn(fx.toX, fx.toY, '#d18a40', '#fff6c8', 5, quality);
      } else if (fx.vfx === 'assassin_ult_blink') {
        this._spawnLightColumn(fx.toX, fx.toY, '#8d79cf', '#ccecff', 4.2, quality);
      }
    }

    // Hero-specific cast dispatch (NEVER falls back to western magic circle!)
    if (fx.kind === 'cast' && !fx.zone && !fx.cone) {
      const purple = fx.heroId === 'mage' || fx.heroId === 'assassin';
      this.castCircles.push({
        x: fx.x, y: fx.y, r: clamp((fx.radius || 2) * 1.05, 3, 5.6),
        age: 0, life: 1, rot: fx.id, color: purple ? [.74, .45, 1] : [1, .82, .3], purple,
      });
      this.stats.castsDispatched++;
      if (fx.heroId === 'tank') {
        if (fx.slot === 0) this._spawnTankS1(fx, quality, scaleN);
        else if (fx.slot === 1) this._spawnTankS2(fx, quality, scaleN);
        else if (fx.slot === 2) this._spawnTankUlt(fx, world, quality, playerTeam, scaleN);
      } else if (fx.heroId === 'fighter') {
        if (fx.slot === 0) this._spawnFighterS1(fx, quality, scaleN);
        else if (fx.slot === 1) this._spawnFighterS2(fx, quality, scaleN);
        else if (fx.slot === 2) this._spawnFighterUltCast(fx, quality, scaleN);
      } else if (fx.heroId === 'mage') {
        if (fx.slot === 0) this._spawnMageS1Cast(fx, quality, scaleN);
        else if (fx.slot === 1) { /* handled by mage_s2_well ring */ }
        else if (fx.slot === 2) this._spawnMageUltCast(fx, quality, scaleN);
      } else if (fx.heroId === 'assassin') {
        if (fx.slot === 0) this._spawnAssassinS1(fx, quality, scaleN);
        else if (fx.slot === 1) this._spawnAssassinS2Cast(fx, quality, scaleN);
        else if (fx.slot === 2) this._spawnAssassinUltCast(fx, world, quality, playerTeam);
      } else if (fx.heroId === 'marksman') {
        if (fx.slot === 0) this._spawnMarksmanS1Cast(fx, quality, scaleN);
        else if (fx.slot === 1) this._spawnMarksmanS2Cast(fx, quality, scaleN);
        else if (fx.slot === 2) this._spawnMarksmanUltCast(fx, quality, scaleN);
      }
      return;
    }

    // Specific VFX tags
    if (fx.vfx === 'tank_s1_impact') {
      const m = this.motions.get(fx.unitId);
      const charge = m?.kind === 'dash' && m.heroId === 'tank' ? m : null;
      if (charge) this.motions.delete(fx.unitId);
      this._spawnTankS1Impact(fx.x, fx.y, fx.facing ?? charge?.yaw ?? 0, fx.radius || 2.6, charge?.castFx.id ?? fx.id, quality, scaleN);
    } else if (fx.kind === 'ring' && fx.zone === 'tank') {
      this.motions.delete(fx.unitId);
      const yaw = Math.atan2(fx.y - (fx.startY ?? fx.y), fx.x - (fx.startX ?? fx.x));
      this._spawnTankUltLand(fx.x, fx.y, yaw, fx.radius, fx.maxLife, fx.id, quality, scaleN);
    } else if (fx.vfx === 'assassin_ult_strike') {
      this.motions.delete(fx.unitId);
      this._spawnAssassinUltStrike(fx.startX ?? fx.x, fx.startY ?? fx.y, fx.x, fx.y, fx.facing ?? 0, fx.id, quality, scaleN);
    } else if (fx.vfx === 'tank_shield_break') {
      const st = this.shieldState.get(fx.unitId);
      if (st) st.shatteredAt = this.time;
      this._spawnTankShieldBreak(fx.x, fx.y, fx.unitId, quality, scaleN);
    } else if (fx.vfx === 'fighter_ult_tick') {
      this._spawnFighterUltTick(fx, quality);
    } else if (fx.vfx === 'mage_s1_wave') {
      this._spawnMageS1Wave(fx, quality);
    } else if (fx.vfx === 'mage_passive_burst') {
      this._spawnMagePassiveBurst(fx, quality, scaleN);
    } else if (fx.vfx === 'mage_s2_well') {
      this._spawnMageS2Well(fx, playerTeam);
    } else if (fx.vfx === 'mage_s2_burst') {
      this._spawnMageS2Burst(fx, quality, scaleN);
    } else if (fx.vfx === 'mage_ult_wave') {
      this._spawnMageUltWave(fx, quality, scaleN);
    } else if (fx.vfx === 'assassin_s2_dagger') {
      this._spawnAssassinS2Dagger(fx, quality);
    } else if (fx.vfx === 'marksman_s1_arrow') {
      this._spawnMarksmanS1Arrow(fx, quality);
    } else if (fx.vfx === 'marksman_s2_land') {
      this._spawnMarksmanS2Land(fx, quality, scaleN);
    } else if (fx.vfx === 'marksman_ult_wave') {
      this._spawnMarksmanUltWave(fx, quality, scaleN);
    } else if (fx.kind === 'ring' && fx.telegraph && fx.delay > 0) {
      if (fx.zone === 'mage' || fx.zone === 'arrows' || fx.zone === 'spin') {
        this._spawnUltTelegraph(fx, world, playerTeam, fx.delay, fx.followId);
      } else {
        this._spawnTelegraph(fx.x, fx.y, fx.radius || 4.5, fx.delay, fx.team !== playerTeam);
      }
    }
  }

  // ---- Common Base: Telegraph & 3-Tier Hit VFX ------------------------------

  _spawnUltTelegraph(fx, world, playerTeam, duration, followId) {
    const elapsed = Math.max(0, (fx.maxLife ?? 0) - (fx.life ?? 0));
    if (elapsed >= duration) return;
    const x = fx.targetX ?? fx.toX ?? fx.x, y = fx.targetY ?? fx.toY ?? fx.y;
    this._spawnTelegraph(x, y, fx.radius || 4.5, duration, fx.team !== playerTeam, {
      age: elapsed, warningStart: Number.isFinite(world.time) ? world.time - elapsed : undefined,
      warningOwner: followId != null || fx.heroId === 'tank' ? fx.unitId : undefined,
      followId, visibleFollow: followId != null,
    });
  }

  _spawnTelegraph(x, y, radius, dur, hostile, properties = {}) {
    this.stats.telegraphsSpawned++;
    this._addDecal({
      kind: 'telegraph',
      x, y,
      radius,
      life: dur,
      hostile,
      color: hostile ? VFX_PALETTES.common.teleEnemy : VFX_PALETTES.common.teleAlly,
      ...properties,
    });
  }

  _spawnHit(fx, world, quality, scaleN) {
    const r = makeRng((fx.id * 419 + 7) >>> 0);
    const tier = fx.hitType || (fx.critical ? 'crit' : fx.dtype === 'magic' ? 'magic' : 'physical');
    // Sim uses zero as a placeholder on source-less damage.
    let direction = fx.sourceId === null ? undefined : fx.dirAngle;
    if (!Number.isFinite(direction) && fx.sourceId != null) {
      const source = world.entities?.find(e => e.id === fx.sourceId);
      if (Number.isFinite(source?.x) && Number.isFinite(source?.y) && (source.x !== fx.x || source.y !== fx.y)) {
        direction = Math.atan2(fx.y - source.y, fx.x - source.x);
      }
    }
    const hasDirection = Number.isFinite(direction);
    const a = hasDirection ? direction : r() * TAU;
    const sparkAngle = (spread) => hasDirection ? a + (r() - .5) * spread : r() * TAU;
    const dx = Math.cos(a), dz = Math.sin(a);
    const big = fx.isHeroTarget !== false;
    // X2: only a sourced, explicitly classified sim hit opts into P7.
    // visible here means admitted to this effect path; rendering still owns fog.
    const classified = Number.isSafeInteger(fx.sourceId) && fx.sourceId > 0
      && (fx.hitType === 'physical' || fx.hitType === 'magic' || fx.hitType === 'crit')
      && typeof fx.isHeroTarget === 'boolean';
    const cap = classified ? hitReadabilityPlan({ effect: fx, visible: true })?.secondaryBudget : undefined;

    if (tier === 'crit') {
      this.stats.hitsCrit++;
      // Diagonal crit slash beam + huge flash + large crescent + shards + ground shock ring
      this._addParticle({
        kind: 'flash', x: fx.x, y: 1.15, z: fx.y,
        life: .18, size0: .85, size1: 2.2, color: '#ffffff', color2: VFX_PALETTES.common.critGold,
      }, quality);
      this._addParticle({
        kind: 'streak', x: fx.x - dx * .8, y: 1.65, z: fx.y - dz * .8,
        vx: dx * 16, vy: -9.5, vz: dz * 16,
        life: .14, size0: .55, size1: .16, rot: a, color: '#ffffff', color2: VFX_PALETTES.common.critGold,
      }, quality);
      this._addParticle({
        kind: 'crescent', x: fx.x, y: 1.1, z: fx.y,
        life: .22, size0: 1.2, size1: 2.6, rot: a, color: VFX_PALETTES.common.critGold, color2: VFX_PALETTES.common.critDeep,
      }, quality);
      this._addDecal({
        kind: 'ring', x: fx.x, y: fx.y, radius0: .4, radius: 1.6, life: .3, color: VFX_PALETTES.common.critDeep,
      });
      const n = scaleN(Math.min(12, cap ?? Infinity));
      for (let i = 0; i < n; i++) {
        const sp = sparkAngle(1.9), spd = 5 + r() * 7;
        this._addParticle({
          kind: 'debris', x: fx.x, y: 1.05, z: fx.y,
          vx: Math.cos(sp) * spd, vy: 1.5 + r() * 4.5, vz: Math.sin(sp) * spd, gravity: 11,
          life: .28 + r() * .16, size0: .24, size1: .06, color: VFX_PALETTES.common.critGold, color2: VFX_PALETTES.common.critDeep,
        }, quality);
      }
      return;
    }

    if (tier === 'magic') {
      this.stats.hitsMagic++;
      this._addParticle({
        kind: 'flash', x: fx.x, y: 1.05, z: fx.y,
        life: .14, size0: .5, size1: 1.25, color: '#ffffff', color2: VFX_PALETTES.common.magicIce,
      }, quality);
      this._addDecal({
        kind: 'ring', x: fx.x, y: fx.y, radius0: .3, radius: big ? 1.08 : .78, life: .24, color: VFX_PALETTES.common.magicIce,
      });
      const n = scaleN(Math.min(big ? 6 : 3, cap ?? Infinity));
      for (let i = 0; i < n; i++) {
        const sp = sparkAngle(2.2), spd = 2.4 + r() * 3.8;
        this._addParticle({
          kind: 'mote', x: fx.x, y: 1.0 + (r() - .5) * .35, z: fx.y,
          vx: Math.cos(sp) * spd, vy: 1.2 + r() * 2.6, vz: Math.sin(sp) * spd,
          life: .3 + r() * .15, size0: .26, size1: .05, color: '#e6f3ff', color2: VFX_PALETTES.common.magicIce,
        }, quality);
      }
      return;
    }

    // Physical hit: warm orange directional chips + ground ring + crescent mark
    this.stats.hitsPhysical++;
    this._addParticle({
      kind: 'flash', x: fx.x, y: 1.05, z: fx.y,
      life: .12, size0: .45, size1: 1.15, color: '#fff4de', color2: VFX_PALETTES.common.physWarm,
    }, quality);
    this._addDecal({
      kind: 'ring', x: fx.x, y: fx.y, radius0: .28, radius: big ? 1.05 : .75, life: .22, color: VFX_PALETTES.common.physWarm,
    });
    if (big) {
      this._addParticle({
        kind: 'crescent', x: fx.x, y: 1.05, z: fx.y,
        life: .14, size0: .7, size1: 1.45, rot: a, color: VFX_PALETTES.common.physWarm, color2: VFX_PALETTES.common.physDeep,
      }, quality);
    }
    const n = scaleN(Math.min(big ? 7 : 4, cap ?? Infinity));
    for (let i = 0; i < n; i++) {
      const sp = sparkAngle(1.4), spd = 4 + r() * 5.5;
      this._addParticle({
        kind: 'debris', x: fx.x, y: 1.0, z: fx.y,
        vx: Math.cos(sp) * spd, vy: 1.2 + r() * 3.2, vz: Math.sin(sp) * spd, gravity: 10,
        life: .22 + r() * .12, size0: .2, size1: .05, color: VFX_PALETTES.common.physWarm, color2: VFX_PALETTES.common.physDeep,
      }, quality);
    }
  }

  _spawnHealPulse(fx, world, playerTeam, quality, scaleN) {
    const followId = fx.followId ?? fx.unitId;
    const unit = followId == null ? null : world.entities?.find(e => e.id === followId);
    if (followId != null && (!unit?.alive || !effectVisible(unit, playerTeam))) return;
    const life = clamp(fx.maxLife ?? fx.life ?? .8, .3, 1.05);
    const radius = clamp(fx.radius || 1.8, .8, 2.5);
    const color = fx.color || '#72f2a3';
    const pos = unit ? this.visualPos(unit) : fx;
    this._addDecal({
      kind: 'ripple', x: pos.x, y: pos.y, radius, followId: unit?.id, life, color,
      pulseRadius: radius * .8, pulseRate: TAU * 2 / life,
    });
    const r = makeRng(fx.id * 499 + 31);
    const count = scaleN(7);
    for (let i = 0; i < count; i++) {
      const a = i * TAU / count + r() * .4, rad = radius * (.24 + r() * .2);
      const dx = Math.cos(a) * rad, dz = Math.sin(a) * rad;
      this._addParticle({
        kind: 'glint', x: pos.x + dx, y: .32 + (pos.lift || 0), z: pos.y + dz,
        vy: 1.7 + r() * 1.1, delay: i / count * life * .45, life: life * .65,
        size0: .27, size1: .11, color, color2: '#ddffe6',
        unitAnchor: unit ? { id: unit.id, dx, dz, height: .32 } : null,
      }, quality);
    }
  }

  _spawnDeathDissolve(fx, world, playerTeam, quality, scaleN) {
    if (fx.team !== 'blue' && fx.team !== 'red') return;
    const unit = world.entities?.find(e => e.alive === false && e.team === fx.team &&
      e.x === fx.x && e.y === fx.y && (e.type === 'tower' || e.type === 'core' || e.type === 'hero' || e.type === 'minion'));
    if (unit?.type === 'tower' || unit?.type === 'core') {
      this._spawnStructureCollapse(fx, unit, quality, scaleN, playerTeam);
      return;
    }
    if (unit && !effectVisible(unit, playerTeam)) return;
    const color = viewerEffectColor(fx, playerTeam) || (relativeTeam(fx.team, playerTeam) === 'red' ? '#ff9d98' : '#86bdff');
    const radius = clamp((fx.radius || 1.5) / 3, .28, 1.1);
    const hero = unit?.type === 'hero';
    const count = scaleN(hero ? 14 : 7);
    const r = makeRng(fx.id * 571 + 29);
    for (let i = 0; i < count; i++) {
      const a = i / count * TAU + r() * .4;
      const rad = radius * (.2 + r() * .8);
      const speed = .35 + r() * 1.15;
      this._addParticle({
        kind: i % 3 === 0 ? 'dust' : 'glint',
        x: fx.x + Math.cos(a) * rad, y: rad + r() * (hero ? 1.5 : .65), z: fx.y + Math.sin(a) * rad,
        vx: Math.cos(a) * speed, vy: .65 + r() * 1.45, vz: Math.sin(a) * speed,
        life: .38 + r() * (hero ? .56 : .31), delay: i / count * (hero ? .24 : .12),
        size0: i % 3 === 0 ? .4 : .25, size1: i % 3 === 0 ? .86 : .045, color,
      }, quality);
    }
  }

  _spawnStructureCollapse(fx, unit, quality, scaleN, playerTeam = 'blue') {
    const core = unit.type === 'core';
    const { x, y: z } = fx;
    const hostile = relativeTeam(unit.team, playerTeam) === 'red';
    const color = hostile ? '#ff745f' : '#6db5ff';
    const hot = hostile ? '#ffd5bd' : '#d5f3ff';
    const radius = unit.radius || (core ? 2.5 : 1.4);
    const delay = core ? .5 : 0;
    const r = makeRng(fx.id * 773 + 79);
    if (core) {
      this._addDecal({ kind: 'ring', x, y: z, radius0: radius * 2.4, radius: radius * .8, life: delay, color: hot });
      const count = scaleN(16);
      for (let i = 0; i < count; i++) {
        const ang = i / count * TAU + r() * .25;
        const r0 = radius * (1.35 + r() * .75);
        this._addParticle({
          kind: 'glint', orbit: true, cx: x, cz: z, ang, angVel: 4,
          r0, r1: radius * .14, x: x + Math.cos(ang) * r0, z: z + Math.sin(ang) * r0,
          y: 1.5 + r() * 3.5, vy: r() * 1.5, delay: r() * .07,
          life: delay, size0: .42, size1: .18, color: hot, color2: color,
        }, quality);
      }
    }
    this._addDecal({ kind: 'ripple', x, y: z, radius0: radius * .65, radius: radius * (core ? 4.3 : 3.35), life: core ? .9 : .62, delay, color: hot });
    this._addDecal({ kind: 'cracks', x, y: z, radius: radius * 2.4, life: core ? 2.4 : 1.65, delay, rot: r() * TAU, color, under: '#383136' });
    this._addParticle({
      kind: 'flash', x, y: core ? 3.4 : 2.2, z, delay, life: core ? .42 : .3,
      size0: radius * .75, size1: radius * 2.3, color: hot, color2: color,
    }, quality);
    const fragments = scaleN(core ? 32 : 20);
    for (let i = 0; i < fragments; i++) {
      const a = i / fragments * TAU + r() * .48;
      const dx = Math.cos(a), dz = Math.sin(a);
      const speed = (core ? 6.5 : 4.5) + r() * 5;
      const spark = i % 3 === 0;
      this._addParticle({
        kind: spark ? (core ? 'streak' : 'ember') : 'debris',
        x: x + dx * radius * .45, y: radius * (.65 + r()), z: z + dz * radius * .45,
        vx: dx * speed, vy: (core ? 4 : 2.6) + r() * 4, vz: dz * speed, gravity: spark ? 6 : 14,
        delay: delay + r() * .12, life: .47 + r() * (core ? 1 : .65),
        size0: spark ? .28 : .48 + r() * .45, size1: spark ? .04 : .18,
        color: spark ? hot : core ? color : '#a99682',
      }, quality);
    }
    const dust = scaleN(core ? 15 : 11);
    for (let i = 0; i < dust; i++) {
      const a = i / dust * TAU + r() * .4, dx = Math.cos(a), dz = Math.sin(a);
      this._addParticle({
        kind: 'dust', x: x + dx * radius * .6, y: .28, z: z + dz * radius * .6,
        vx: dx * 2.5, vy: .7 + r() * 1.7, vz: dz * 2.5, delay: delay + r() * .32,
        life: .85 + r() * .75, size0: radius * .55, size1: radius * (1 + r() * .65),
        color: core ? '#77798a' : '#887664',
      }, quality);
    }
  }

  // ---- Cheng Yaojin (fighter / chijin) VFX ----------------------------------

  _spawnFighterS1(fx, quality, scaleN) {
    this.stats.fighterS1Casts++;
    const P = VFX_PALETTES.fighter;
    const r = makeRng((fx.id * 521 + 13) >>> 0);
    const yaw = fx.facing || 0;
    const range = fx.range || 5.5;
    const angle = fx.angle || (110 * Math.PI / 180);

    // 1. Ground burning cone scorch decal (radius 5.5, 110°, 0.6s, blazing orange + charred dark base)
    this._addDecal({
      kind: 'coneScorch', x: fx.x, y: fx.y,
      radius: range, yaw, angle, life: .6,
      color: P.glow, hot: P.hot, under: P.dark,
    });

    // 2. Dual-layer 3D giant sweeping axe blade arcs (inner glow 0.34s + outer hot highlight 0.19s, full 110°, tilt 0.06 rad)
    this._addShape({
      kind: 'axeArc', x: fx.x, y: 1.08, z: fx.y,
      radius0: range * .42, radius1: range * 1.02,
      angle, yaw, tilt: .06, sweepDir: -1, life: .34,
      color: P.glow, color2: P.deep, layer: 'inner', tag: 'fighter_s1_arc',
    });
    this._addShape({
      kind: 'axeArc', x: fx.x, y: 1.15, z: fx.y,
      radius0: range * .62, radius1: range * 1.06,
      angle, yaw, tilt: .06, sweepDir: -1, life: .19,
      color: P.hot, color2: '#fff4cc', layer: 'outer', tag: 'fighter_s1_arc',
    });

    // 3. Fourteen sweeping dust puffs rolled right-to-left along the outer arc
    for (let i = 0; i < 14; i++) {
      const frac = i / 13;
      const ang = yaw + angle * .5 - frac * angle;
      const rad = range * (.82 + r() * .2);
      const tx = -Math.sin(ang), tz = Math.cos(ang);
      this._addParticle({
        kind: 'dust', tag: 'fighter_s1_dust',
        x: fx.x + Math.cos(ang) * rad, y: .2 + r() * .25, z: fx.y + Math.sin(ang) * rad,
        vx: -tx * (2.2 + r() * 1.8) + Math.cos(ang) * 1.4,
        vy: .65 + r() * 1.05,
        vz: -tz * (2.2 + r() * 1.8) + Math.sin(ang) * 1.4,
        delay: frac * .085,
        life: .5 + r() * .22, size0: .55, size1: 1.25,
        color: P.sand, color2: P.dustDark,
      }, quality);
    }

    // 4. Six high-speed tangential white->hot-orange blade-edge streaks
    for (let i = 0; i < 6; i++) {
      const frac = (i + .5) / 6;
      const ang = yaw + angle * .5 - frac * angle;
      const rad = range * (.78 + r() * .22);
      const tAng = ang - Math.PI * .42;
      const spd = 13 + r() * 6;
      this._addParticle({
        kind: 'streak', tag: 'fighter_s1_spark',
        x: fx.x + Math.cos(ang) * rad, y: 1.05 + (r() - .5) * .25, z: fx.y + Math.sin(ang) * rad,
        vx: Math.cos(tAng) * spd, vy: .6 + r() * 1.4, vz: Math.sin(tAng) * spd,
        life: .22 + r() * .08, size0: .34, size1: .08, rot: tAng,
        color: '#ffffff', color2: P.hot,
      }, quality);
    }

    // 5. Axe-tip flash 1.1m ahead (0.14s) + warm dynamic fiery ground pulse (0.3s)
    this._addParticle({
      kind: 'flash', x: fx.x + Math.cos(yaw) * 1.1, y: 1.15, z: fx.y + Math.sin(yaw) * 1.1,
      life: .14, size0: 1.0, size1: 2.25, color: '#ffffff', color2: P.hot,
    }, quality);
    this._addDecal({
      kind: 'ring', x: fx.x + Math.cos(yaw) * 1.2, y: fx.y + Math.sin(yaw) * 1.2,
      radius0: .6, radius: 3.4, life: .3, color: P.glow,
    });
  }

  _spawnFighterS2(fx, quality, scaleN) {
    this.stats.fighterS2Dashes++;
    const P = VFX_PALETTES.fighter;
    const r = makeRng((fx.id * 563 + 17) >>> 0);
    const sx = fx.startX ?? fx.x, sy = fx.startY ?? fx.y;
    const ex = fx.toX ?? fx.x, ey = fx.toY ?? fx.y;
    const dist = Math.hypot(ex - sx, ey - sy);
    const yaw = dist > .01 ? Math.atan2(ey - sy, ex - sx) : (fx.facing || 0);
    const dx = Math.cos(yaw), dy = Math.sin(yaw);
    const speed = fx.dashSpeed || 24;
    const dur = clamp(dist / speed, .14, .34);
    const width = fx.width || 2.0;

    // 1. Takeoff reverse-kicked dust (5 puffs)
    for (let i = 0; i < 5; i++) {
      const spd = 2.8 + r() * 3.2;
      this._addParticle({
        kind: 'dust', tag: 'fighter_s2_start_dust',
        x: sx + (r() - .5) * .75, y: .2 + r() * .3, z: sy + (r() - .5) * .75,
        vx: -dx * spd + (r() - .5) * 2.0, vy: .65 + r() * 1.1, vz: -dy * spd + (r() - .5) * 2.0,
        life: .48 + r() * .2, size0: .55, size1: 1.25, color: P.sand, color2: P.dustDark,
      }, quality);
    }

    // 2. Ground blazing-orange sweep streak matching corridor width (0.6s)
    this._addDecal({
      kind: 'streak', x: (sx + ex) * .5, y: (sy + ey) * .5,
      length: Math.max(2.0, dist), width, rot: yaw, life: .6,
      color: P.glow, under: P.dark,
    });

    // 3. Hero-bound dual ribbons: sand dust + blazing hot-orange energy
    this.startAnchorTrail(fx.unitId, dur, P.sand, P.glow, { x: sx, y: sy, lift: 0 });
    this._addRibbon({
      kind: 'dust', x0: sx, y0: .35, z0: sy, x1: sx, y1: .35, z1: sy, h1: .35,
      followId: fx.unitId, width: .62, life: dur + .2, color: P.sand, color2: P.dustDark,
    });
    this._addRibbon({
      kind: 'energy', x0: sx, y0: 1.05, z0: sy, x1: sx, y1: 1.05, z1: sy, h1: 1.05,
      followId: fx.unitId, width: 1.1, life: dur + .16, color: P.glow, color2: P.hot,
    });

    // 4. Three staggered alternating diagonal axe slashes at 28% / 54% / 80% with ±1.05 rad tilt + 2 forward sparks each
    const stages = [
      { idx: 0, progress: .28, tilt: 1.05 },
      { idx: 1, progress: .54, tilt: -1.05 },
      { idx: 2, progress: .80, tilt: 1.05 },
    ];
    for (const st of stages) {
      const delay = dur * st.progress;
      const px = lerp(sx, ex, st.progress), py = lerp(sy, ey, st.progress);
      this._addShape({
        kind: 'axeArc', tag: 'fighter_s2_slash',
        x: px, y: 1.12, z: py,
        radius0: .95, radius1: 2.75, angle: 2.05, yaw,
        tilt: st.tilt, progress: st.progress, slashIdx: st.idx,
        delay, life: .22, color: P.glow, color2: P.hot,
      });
      this._after(delay, () => {
        this.stats.fighterS2Slashes++;
        for (let k = 0; k < 2; k++) {
          const sp = yaw + (r() - .5) * .65, spd = 7 + r() * 4.5;
          this._addParticle({
            kind: 'ember', tag: 'fighter_s2_slash_spark',
            x: px + (r() - .5) * .35, y: 1.0 + r() * .4, z: py + (r() - .5) * .35,
            vx: Math.cos(sp) * spd, vy: 1.4 + r() * 1.8, vz: Math.sin(sp) * spd,
            gravity: 9, life: .24 + r() * .1, size0: .24, size1: .06,
            color: P.spark, color2: P.deep,
          }, quality);
        }
      });
    }

    // 5. Arrival收势 flash + 5 forward sparks + 3 braking dust puffs
    const spawnEnd = (endX = ex, endY = ey) => {
      this._addParticle({
        kind: 'flash', x: endX, y: 1.15, z: endY,
        life: .16, size0: .9, size1: 1.9, color: '#ffffff', color2: P.hot,
      }, quality);
      for (let i = 0; i < 5; i++) {
        const sp = yaw + (r() - .5) * .9, spd = 6.5 + r() * 5.0;
        this._addParticle({
          kind: 'ember', tag: 'fighter_s2_end_spark',
          x: endX, y: 1.0 + (r() - .5) * .3, z: endY,
          vx: Math.cos(sp) * spd, vy: 1.6 + r() * 2.2, vz: Math.sin(sp) * spd,
          gravity: 9.5, life: .28 + r() * .12, size0: .24, size1: .06,
          color: P.spark, color2: P.deep,
        }, quality);
      }
      for (let i = 0; i < 3; i++) {
        const sp = yaw + (r() - .5) * 1.1, spd = 2.4 + r() * 2.6;
        this._addParticle({
          kind: 'dust', tag: 'fighter_s2_end_dust',
          x: endX + (r() - .5) * .5, y: .22, z: endY + (r() - .5) * .5,
          vx: Math.cos(sp) * spd, vy: .7 + r() * 1.0, vz: Math.sin(sp) * spd,
          life: .46 + r() * .18, size0: .55, size1: 1.2, color: P.sand, color2: P.dustDark,
        }, quality);
      }
    };

    if (fx.unitId != null) {
      this.motions.set(fx.unitId, {
        kind: 'dash', heroId: 'fighter',
        startX: sx, startY: sy, toX: ex, toY: ey,
        dirX: dx, dirY: dy, yaw, age: 0, dur,
        castFx: fx, hitsSeen: 0,
        emitAcc: 0, rng: makeRng((fx.id * 577 + 3) >>> 0),
        onArrive: spawnEnd,
      });
    } else {
      spawnEnd();
    }
  }

  _spawnFighterS2Hit(x, y, yaw, quality, scaleN) {
    const P = VFX_PALETTES.fighter;
    const r = makeRng((Math.round(x * 71 + y * 137) + 5) >>> 0);
    this._addParticle({
      kind: 'flash', x, y: 1.1, z: y,
      life: .12, size0: .55, size1: 1.35, color: '#fff4de', color2: P.hot,
    }, quality);
    this._addDecal({
      kind: 'ring', x, y, radius0: .25, radius: 1.15, life: .22, color: P.glow,
    });
    for (let i = 0; i < scaleN(4); i++) {
      const sp = yaw + (r() - .5) * 1.2, spd = 5 + r() * 4.5;
      this._addParticle({
        kind: 'ember', x, y: 1.05, z: y,
        vx: Math.cos(sp) * spd, vy: 1.5 + r() * 2.2, vz: Math.sin(sp) * spd,
        gravity: 10, life: .24 + r() * .1, size0: .22, size1: .05,
        color: P.spark, color2: P.deep,
      }, quality);
    }
  }

  _spawnFighterUltCast(fx, quality, scaleN) {
    this.stats.fighterUltCasts++;
    const P = VFX_PALETTES.fighter;
    const r = makeRng((fx.id * 613 + 31) >>> 0);
    const rad = fx.radius || 4.2;
    const yaw = fx.facing || 0;

    // 1. Opening blazing-orange shock ring (radius 4.2)
    this._addDecal({
      kind: 'ring', followId: fx.unitId, x: fx.x, y: fx.y,
      radius0: .55, radius: rad, life: .38, color: P.glow,
    });

    // 2. Twelve radial dust puffs (Ha)
    for (let i = 0; i < 12; i++) {
      const a = i * TAU / 12 + (r() - .5) * .18;
      const spd = 4.2 + r() * 2.6;
      this._addParticle({
        kind: 'dust', tag: 'fighter_ult_start_dust',
        x: fx.x + Math.cos(a) * .85, y: .22, z: fx.y + Math.sin(a) * .85,
        vx: Math.cos(a) * spd, vy: .8 + r() * 1.1, vz: Math.sin(a) * spd,
        life: .52 + r() * .2, size0: .6, size1: 1.35, color: P.sand, color2: P.dustDark,
      }, quality);
    }

    // 3. Twelve orbiting whirling white->hot-orange streaks (Mt.streak.orbit)
    for (let i = 0; i < 12; i++) {
      const ang = i * TAU / 12;
      this._addParticle({
        kind: 'streak', orbit: true, centerId: fx.unitId, cx: fx.x, cz: fx.y,
        x: fx.x + Math.cos(ang) * rad * .35, y: .55 + (i % 3) * .35, z: fx.y + Math.sin(ang) * rad * .35,
        r0: rad * .35, r1: rad * 1.05, ang, angVel: -10, vy: .85,
        life: .32, size0: .32, size1: .08, color: '#ffffff', color2: P.hot,
      }, quality);
    }

    // 4. Dual-layer following expanding spinning axe arcs (spin 13 rad/s, 0.35r -> 0.95r)
    this._addShape({
      kind: 'axeArc', followId: fx.unitId, x: fx.x, z: fx.y, baseY: .92, y: .92,
      radius0: rad * .35, radius1: rad * .95, angle: Math.PI * 1.45,
      yaw, spin: 13, tilt: .12, life: .38, color: P.glow, color2: P.deep,
      tag: 'fighter_ult_start_arc',
    });
    this._addShape({
      kind: 'axeArc', followId: fx.unitId, x: fx.x, z: fx.y, baseY: 1.26, y: 1.26,
      radius0: rad * .42, radius1: rad * .98, angle: Math.PI * 1.35,
      yaw: yaw + Math.PI, spin: -13, tilt: -.12, life: .34, color: P.hot, color2: '#fff4cc',
      tag: 'fighter_ult_start_arc',
    });

    // 5. Huge opening flash (0.2s) + 10 radial sparks (O1)
    this._addParticle({
      kind: 'flash', x: fx.x, y: 1.2, z: fx.y,
      life: .2, size0: 1.4, size1: 3.1, color: '#ffffff', color2: P.hot,
    }, quality);
    for (let i = 0; i < 10; i++) {
      const a = i * TAU / 10 + (r() - .5) * .3, spd = 6 + r() * 5.5;
      this._addParticle({
        kind: 'ember', x: fx.x, y: 1.05, z: fx.y,
        vx: Math.cos(a) * spd, vy: 2.0 + r() * 2.6, vz: Math.sin(a) * spd,
        gravity: 9.5, life: .34 + r() * .16, size0: .26, size1: .06,
        color: P.spark, color2: P.deep,
      }, quality);
    }
  }

  _spawnFighterUltTick(fx, quality) {
    this.stats.fighterUltTicks++;
    const facing = Number.isFinite(fx.facing) ? fx.facing : 0;
    this.stats.fighterUltTickFacings.push(facing);
    if (this.stats.fighterUltTickFacings.length > 32) this.stats.fighterUltTickFacings.shift();
    const P = VFX_PALETTES.fighter;
    const r = makeRng((fx.id * 641 + (fx.tickIdx || 0) * 53 + 7) >>> 0);
    const rad = fx.radius || 4.2;
    const fid = fx.followId ?? fx.unitId;

    // 1. Following ground pulse ring
    this._addDecal({
      kind: 'ring', followId: fid, x: fx.x, y: fx.y,
      radius0: rad * .48, radius: rad * 1.04, life: .28, color: P.glow,
    });

    // 2. Dual-layer high-speed infill axe arcs (15 rad/s) seeded at true rotating facing
    this._addShape({
      kind: 'axeArc', followId: fid, x: fx.x, z: fx.y, baseY: .88, y: .88,
      radius0: rad * .42, radius1: rad * .96, angle: Math.PI * 1.35,
      yaw: facing, spin: 15, tilt: .1, life: .24,
      color: P.glow, color2: P.deep, tag: 'fighter_ult_tick_arc',
    });
    this._addShape({
      kind: 'axeArc', followId: fid, x: fx.x, z: fx.y, baseY: 1.28, y: 1.28,
      radius0: rad * .5, radius1: rad * 1.02, angle: Math.PI * 1.25,
      yaw: facing + Math.PI, spin: -15, tilt: -.1, life: .22,
      color: P.hot, color2: '#fff4cc', tag: 'fighter_ult_tick_arc',
    });

    // 3. Eight tangential outer-rim sparks
    for (let i = 0; i < 8; i++) {
      const ang = facing + i * TAU / 8 + (r() - .5) * .2;
      const px = fx.x + Math.cos(ang) * rad * .88, pz = fx.y + Math.sin(ang) * rad * .88;
      const tAng = ang - Math.PI * .45, spd = 6 + r() * 4.5;
      this._addParticle({
        kind: 'ember', x: px, y: .75 + r() * .6, z: pz,
        vx: Math.cos(tAng) * spd, vy: 1.2 + r() * 1.6, vz: Math.sin(tAng) * spd,
        gravity: 8, life: .24 + r() * .1, size0: .22, size1: .05,
        color: P.spark, color2: P.deep,
      }, quality);
    }
  }

  _spawnFighterUltEnd(x, y, radius, unitId, quality) {
    const P = VFX_PALETTES.fighter;
    const r = makeRng((unitId * 673 + 11) >>> 0);
    const rad = radius || 4.2;
    this._addDecal({
      kind: 'ring', x, y, radius0: rad * .35, radius: rad * 1.1, life: .42, color: P.accent,
    });
    for (let i = 0; i < 8; i++) {
      const a = i * TAU / 8 + (r() - .5) * .25, spd = 3.2 + r() * 2.2;
      this._addParticle({
        kind: 'dust', x: x + Math.cos(a) * rad * .5, y: .22, z: y + Math.sin(a) * rad * .5,
        vx: Math.cos(a) * spd, vy: .7 + r() * 1.0, vz: Math.sin(a) * spd,
        life: .52 + r() * .18, size0: .55, size1: 1.25, color: P.sand, color2: P.dustDark,
      }, quality);
    }
  }

  // ---- Fan Kuai (tank / panyue) VFX -----------------------------------------

  _spawnTankS1(fx, quality, scaleN) {
    this.stats.tankS1Dashes++;
    const P = VFX_PALETTES.tank;
    const r = makeRng((fx.id * 97 + 11) >>> 0);
    const sx = fx.startX ?? fx.x, sy = fx.startY ?? fx.y;
    const ex = fx.toX ?? fx.x, ey = fx.toY ?? fx.y;
    const dist = Math.hypot(ex - sx, ey - sy);
    const yaw = dist > .01 ? Math.atan2(ey - sy, ex - sx) : (fx.facing || 0);
    const dx = Math.cos(yaw), dy = Math.sin(yaw);
    const speed = fx.dashSpeed || 22;
    const dur = clamp(dist / speed, .14, .42);
    const width = fx.width || 2.2;

    // Takeoff reverse dust (7) & earth debris (4)
    for (let i = 0; i < scaleN(7); i++) {
      const spd = 3 + r() * 4;
      this._addParticle({
        kind: 'dust', x: sx + (r() - .5) * .9, y: .2 + r() * .4, z: sy + (r() - .5) * .9,
        vx: -dx * spd + (r() - .5) * 2.4, vy: .6 + r() * 1.4, vz: -dy * spd + (r() - .5) * 2.4,
        life: .55 + r() * .3, size0: .65, size1: 1.5, color: P.dust, color2: P.dustDark,
      }, quality);
    }
    for (let i = 0; i < scaleN(4); i++) {
      this._addParticle({
        kind: 'debris', x: sx + (r() - .5) * .6, y: .25, z: sy + (r() - .5) * .6,
        vx: -dx * (2 + r() * 3) + (r() - .5) * 3, vy: 2.8 + r() * 2.2, vz: -dy * (2 + r() * 3) + (r() - .5) * 3,
        gravity: 11, life: .45, size0: .26, size1: .18, color: P.earth, color2: P.earthDark,
      }, quality);
    }

    // Ground sweep streak (0.55s)
    this._addDecal({
      kind: 'streak', x: (sx + ex) * .5, y: (sy + ey) * .5,
      length: Math.max(1.5, dist), width: width * .95, rot: yaw, life: .55,
      color: P.glow, under: P.dark,
    });

    // Dual ribbons: dust + blazing gold energy
    this.startAnchorTrail(fx.unitId, dur, P.dust, P.hot, { x: sx, y: sy, lift: 0 });
    this._addRibbon({ kind: 'dust', x0: sx, y0: .35, z0: sy, x1: sx, y1: .35, z1: sy, followId: fx.unitId, width: .55, life: dur + .18, color: P.dust, color2: P.dustDark });
    this._addRibbon({ kind: 'energy', x0: sx, y0: 1.0, z0: sy, x1: sx, y1: 1.0, z1: sy, followId: fx.unitId, width: 1.15, life: dur + .14, color: P.hot, color2: P.deep });

    // Following 3D front shield plate + double slash wave
    this._addShape({
      kind: 'shieldPlate', followId: fx.unitId, offX: dx * .95, offZ: dy * .95, baseY: 1.1,
      x: sx + dx * .95, y: 1.1, z: sy + dy * .95, yaw, scale0: 1.9, scale1: 2.35, life: dur + .1,
      color: P.hot, color2: P.glow,
    });
    for (let i = 0; i < 2; i++) {
      this._addShape({
        kind: 'slashWave', followId: fx.unitId, offX: dx * (.55 - i * .35), offZ: dy * (.55 - i * .35), baseY: 1.2 - i * .35,
        x: sx, y: 1.2 - i * .35, z: sy, yaw, scale0: 1.4 + i * .4, scale1: 2.0 + i * .45, life: dur + .1,
        color: i === 0 ? P.hot : P.glow,
      });
    }

    if (fx.unitId != null) {
      this.motions.set(fx.unitId, {
        kind: 'dash', heroId: 'tank', startX: sx, startY: sy, toX: ex, toY: ey,
        dirX: dx, dirY: dy, yaw, age: 0, dur, rng: r, emitAcc: 0, castFx: fx,
      });
    }
  }

  _spawnTankS1Impact(x, y, yaw, radius, seedId, quality, scaleN) {
    this.stats.tankS1Impacts++;
    const P = VFX_PALETTES.tank;
    const r = makeRng((seedId * 131 + 29) >>> 0);
    const dx = Math.cos(yaw), dy = Math.sin(yaw);

    // Forward enlarged shield plate + forward shockwave arc
    this._addShape({
      kind: 'shieldPlate', x: x + dx * .9, y: 1.15, z: y + dy * .9,
      vx: dx * 2.5, vy: 0, vz: dy * 2.5, yaw, scale0: 2.2, scale1: 2.9, life: .28,
      color: P.hot, color2: P.glow,
    });
    this._addShape({
      kind: 'slashWave', x: x + dx * .2, y: 1.05, z: y + dy * .2,
      vx: dx * 3.0, vy: 0, vz: dy * 3.0, yaw, scale0: radius * .55, scale1: radius * 1.0, life: .28,
      color: P.hot,
    });

    // Impact flash + full-radius 2.6 shock ring + 1.4s ground cracks
    this._addParticle({ kind: 'flash', x: x + dx * .7, y: 1.05, z: y + dy * .7, life: .16, size0: 1.1, size1: 2.5, color: '#fff7dd', color2: P.hot }, quality);
    this._addDecal({ kind: 'ring', x, y, radius0: .5, radius, life: .42, color: P.glow });
    this._addDecal({ kind: 'cracks', x, y, radius: radius * .95, life: 1.4, rot: yaw, color: P.glow, under: P.dark });

    // 4 radial 90-degree ground waves
    for (let i = 0; i < 4; i++) {
      const a = yaw + Math.PI / 4 + i * TAU / 4;
      this._addShape({
        kind: 'groundWave', x: x + Math.cos(a) * .5, y: .45, z: y + Math.sin(a) * .5,
        vx: Math.cos(a) * 5.0, vy: 0, vz: Math.sin(a) * 5.0, yaw: a,
        scale0: .7, scale1: 1.35, life: .32, color: P.hot, color2: P.glow,
      });
    }

    // Ring dust (10), earth debris (10), bronze sparks (6)
    for (let i = 0; i < scaleN(10); i++) {
      const a = i / 10 * TAU + r() * .4, spd = 2.8 + r() * 2.8;
      this._addParticle({ kind: 'dust', x: x + Math.cos(a) * .5, y: .22, z: y + Math.sin(a) * .5, vx: Math.cos(a) * spd, vy: .6 + r() * .9, vz: Math.sin(a) * spd, life: .65 + r() * .25, size0: .7, size1: 1.45, color: P.dust, color2: P.dustDark }, quality);
    }
    for (let i = 0; i < scaleN(10); i++) {
      const a = r() * TAU, spd = 3.2 + r() * 4.2;
      this._addParticle({ kind: 'debris', x, y: .3, z: y, vx: Math.cos(a) * spd, vy: 3.4 + r() * 3.8, vz: Math.sin(a) * spd, gravity: 12, life: .5 + r() * .22, size0: .26, size1: .16, color: P.earth, color2: P.earthDark }, quality);
    }
    for (let i = 0; i < scaleN(6); i++) {
      const a = yaw + (r() - .5) * 1.8, spd = 5 + r() * 5;
      this._addParticle({ kind: 'bronze', x: x + dx * .6, y: .9, z: y + dy * .6, vx: Math.cos(a) * spd, vy: 2.2 + r() * 3.2, vz: Math.sin(a) * spd, gravity: 10, life: .35 + r() * .16, size0: .2, size1: .06, color: P.bronze, color2: P.deep }, quality);
    }
  }

  _spawnTankS2(fx, quality, scaleN) {
    this.stats.tankS2Bursts++;
    const P = VFX_PALETTES.tank;
    const r = makeRng((fx.id * 173 + 5) >>> 0);
    const radius = fx.radius || 4.5;
    const yaw = fx.facing || 0;

    // 5 staggered 3D shield plates evenly spaced at 72° pushing outward
    for (let i = 0; i < 5; i++) {
      const a = yaw + i * TAU / 5;
      this._addShape({
        kind: 'shieldPlate', followId: fx.unitId,
        offX: Math.cos(a) * 1.35, offZ: Math.sin(a) * 1.35, baseY: 1.05,
        x: fx.x + Math.cos(a) * 1.35, y: 1.05, z: fx.y + Math.sin(a) * 1.35,
        vx: Math.cos(a) * 1.4, vy: 0, vz: Math.sin(a) * 1.4,
        yaw: a, scale0: 1.65, scale1: 2.25, life: .5, delay: i * .015,
        color: i === 0 ? P.hot : P.accent, color2: P.glow,
      });
    }

    // Dual concentric expanding shock rings (second delayed 0.12s)
    this._addDecal({ kind: 'ring', x: fx.x, y: fx.y, radius0: .6, radius, life: .48, color: P.glow });
    this._addDecal({ kind: 'ring', x: fx.x, y: fx.y, radius0: .5, radius, life: .52, delay: .12, color: P.hot });

    // 6 upward rage light streaks above head
    for (let i = 0; i < scaleN(6); i++) {
      const a = r() * TAU, d = .2 + r() * .5;
      this._addParticle({
        kind: 'streak', x: fx.x + Math.cos(a) * d, y: 2.1 + r() * .3, z: fx.y + Math.sin(a) * d,
        vx: Math.cos(a) * 1.4, vy: 6.2 + r() * 3.4, vz: Math.sin(a) * 1.4,
        life: .22 + r() * .08, delay: r() * .06, size0: .2, size1: .05, color: '#ffffff', color2: P.hot,
      }, quality);
    }

    // Center flash + ring dust (10) + earth debris (5)
    this._addParticle({ kind: 'flash', x: fx.x, y: 1.3, z: fx.y, life: .18, size0: 1.2, size1: 2.4, color: '#ffffff', color2: P.hot }, quality);
    for (let i = 0; i < scaleN(10); i++) {
      const a = i / 10 * TAU + r() * .3, spd = 2.6 + r() * 2.2;
      this._addParticle({ kind: 'dust', x: fx.x + Math.cos(a) * 1.0, y: .2, z: fx.y + Math.sin(a) * 1.0, vx: Math.cos(a) * spd, vy: .5 + r() * .7, vz: Math.sin(a) * spd, life: .65, size0: .65, size1: 1.25, color: P.dust, color2: P.dustDark }, quality);
    }
    for (let i = 0; i < scaleN(5); i++) {
      const a = r() * TAU, spd = 2.8 + r() * 2.5;
      this._addParticle({ kind: 'debris', x: fx.x, y: .25, z: fx.y, vx: Math.cos(a) * spd, vy: 3.0 + r() * 2.2, vz: Math.sin(a) * spd, gravity: 11, life: .48, size0: .24, size1: .14, color: P.earth, color2: P.earthDark }, quality);
    }
  }

  _spawnTankShieldBreak(x, y, unitId, quality, scaleN) {
    this.stats.tankShieldBreaks++;
    const P = VFX_PALETTES.tank;
    const r = makeRng((Math.floor(this.time * 1000) + (unitId || 1) * 37) >>> 0);
    this._addDecal({ kind: 'ring', x, y, radius0: .4, radius: 2.3, life: .34, color: P.hot });
    this._addParticle({ kind: 'flash', x, y: 1.2, z: y, life: .16, size0: .9, size1: 2.1, color: '#fff8de', color2: P.hot }, quality);
    for (let i = 0; i < scaleN(12); i++) {
      const a = i / 12 * TAU + (r() - .5) * .3, spd = 4.2 + r() * 4.5;
      this._addParticle({
        kind: 'bronze', x: x + Math.cos(a) * .8, y: 1.0 + r() * .6, z: y + Math.sin(a) * .8,
        vx: Math.cos(a) * spd, vy: 2.0 + r() * 3.6, vz: Math.sin(a) * spd, gravity: 11,
        life: .4 + r() * .2, size0: .32, size1: .1, color: P.hot, color2: P.bronze,
      }, quality);
    }
  }

  _spawnTankUlt(fx, world, quality, playerTeam, scaleN) {
    this.stats.tankUltLeaps++;
    const P = VFX_PALETTES.tank;
    const r = makeRng((fx.id * 223 + 19) >>> 0);
    const sx = fx.startX ?? fx.x, sy = fx.startY ?? fx.y;
    const ex = fx.toX ?? fx.x, ey = fx.toY ?? fx.y;
    const leapTime = fx.leapTime || .65;
    const yaw = Math.hypot(ex - sx, ey - sy) > .01 ? Math.atan2(ey - sy, ex - sx) : (fx.facing || 0);

    // 1. Landing telegraph warning circle appears immediately (before landing!)
    this._spawnUltTelegraph(fx, world, playerTeam, leapTime);

    // 2. Takeoff burst at (sx, sy): flash + ring(2.5) + cracks(1.1s) + dust(11) + debris(6) + 2 rocks
    this._addParticle({ kind: 'flash', x: sx, y: .6, z: sy, life: .16, size0: 1.1, size1: 2.1, color: '#ffffff', color2: P.hot }, quality);
    this._addDecal({ kind: 'ring', x: sx, y: sy, radius0: .4, radius: 2.5, life: .36, color: P.glow });
    this._addDecal({ kind: 'cracks', x: sx, y: sy, radius: 2.0, life: 1.1, rot: yaw, color: P.glow, under: P.dark });
    for (let i = 0; i < scaleN(11); i++) {
      const a = i / 11 * TAU + r() * .3, spd = 2.8 + r() * 2.8;
      this._addParticle({ kind: 'dust', x: sx, y: .2, z: sy, vx: Math.cos(a) * spd, vy: .7 + r() * 1.1, vz: Math.sin(a) * spd, life: .75, size0: .7, size1: 1.45, color: P.dust, color2: P.dustDark }, quality);
    }
    for (let i = 0; i < scaleN(6); i++) {
      const a = r() * TAU, spd = 2.5 + r() * 3.5;
      this._addParticle({ kind: 'debris', x: sx, y: .25, z: sy, vx: Math.cos(a) * spd, vy: 4.0 + r() * 3.5, vz: Math.sin(a) * spd, gravity: 13, life: .55, size0: .28, size1: .18, color: P.earth, color2: P.earthDark }, quality);
    }

    // 3. Leap ribbons + parabolic leap interpolation
    this.startAnchorTrail(fx.unitId, leapTime, P.dust, P.hot, { x: sx, y: sy, lift: 0 });
    this._addRibbon({ kind: 'energy', x0: sx, y0: .9, z0: sy, x1: sx, y1: .9, z1: sy, followId: fx.unitId, width: 1.3, life: leapTime + .12, color: P.hot, color2: P.deep });
    this._addRibbon({ kind: 'dust', x0: sx, y0: .4, z0: sy, x1: sx, y1: .4, z1: sy, followId: fx.unitId, width: .5, life: leapTime * .65, color: P.dust, color2: P.dustDark });

    if (fx.unitId != null) {
      this.motions.set(fx.unitId, {
        kind: 'leap', heroId: 'tank', startX: sx, startY: sy, toX: ex, toY: ey,
        yaw, peakY: 4.2, age: 0, dur: leapTime, rng: r, emitAcc: 0,
      });
    }
  }

  _spawnTankUltLand(x, y, yaw, radius, zoneDur, seedId, quality, scaleN) {
    this.stats.tankUltLands++;
    const P = VFX_PALETTES.tank;
    const r = makeRng((seedId * 317 + 41) >>> 0);

    // Giant blaze flash + burst
    this._addParticle({ kind: 'flash', x, y: .9, z: y, life: .22, size0: radius * .45, size1: radius * .95, color: '#fff7de', color2: P.hot }, quality);

    // Giant double-arc ground shield mark (radius 2.7, 1.9s) + giant full-radius 4.68 cracks (3.4s)
    this._addDecal({ kind: 'shieldMark', x, y, radius: radius * .6, life: 1.9, rot: yaw, color: P.hot, under: P.dark });
    this._addDecal({ kind: 'cracks', x, y, radius: radius * 1.04, life: zoneDur + .4, rot: yaw + .2, color: P.glow, under: P.dark });

    // Three staggered shock rings (0s / 0.06s / 0.12s)
    this._addDecal({ kind: 'ring', x, y, radius0: .5, radius: radius * .5, life: .34, delay: 0, color: P.hot });
    this._addDecal({ kind: 'ring', x, y, radius0: .6, radius: radius * .78, life: .42, delay: .06, color: P.glow });
    this._addDecal({ kind: 'ring', x, y, radius0: .7, radius, life: .5, delay: .12, color: P.glow });

    // Double wave of 6 + 6 = 12 radial ground waves
    const baseA1 = r() * TAU, baseA2 = baseA1 + Math.PI / 6;
    for (let i = 0; i < 6; i++) {
      const a = baseA1 + i * TAU / 6;
      this._addShape({ kind: 'groundWave', x: x + Math.cos(a) * .6, y: .55, z: y + Math.sin(a) * .6, vx: Math.cos(a) * 6.8, vy: 0, vz: Math.sin(a) * 6.8, yaw: a, scale0: .9, scale1: 1.7, life: .34, delay: 0, color: P.hot, color2: P.glow });
    }
    for (let i = 0; i < 6; i++) {
      const a = baseA2 + i * TAU / 6;
      this._addShape({ kind: 'groundWave', x: x + Math.cos(a) * .9, y: .5, z: y + Math.sin(a) * .9, vx: Math.cos(a) * 5.2, vy: 0, vz: Math.sin(a) * 5.2, yaw: a, scale0: .85, scale1: 1.5, life: .3, delay: .1, color: P.glow, color2: P.deep });
    }

    // Flying rocks (4), earth debris (22), large dust (16), bronze sparks (8)
    for (let i = 0; i < scaleN(4); i++) {
      const a = i / 4 * TAU + r() * .5, spd = 3.5 + r() * 3.0;
      this._addParticle({ kind: 'rock', x: x + Math.cos(a) * .7, y: .4, z: y + Math.sin(a) * .7, vx: Math.cos(a) * spd, vy: 6.5 + r() * 2.8, vz: Math.sin(a) * spd, gravity: 15, life: .75 + r() * .2, size0: .46, size1: .4, color: P.earth, color2: P.earthDark }, quality);
    }
    for (let i = 0; i < scaleN(22); i++) {
      const a = r() * TAU, spd = 3.0 + r() * 6.5;
      this._addParticle({ kind: 'debris', x: x + (r() - .5) * 1.2, y: .3, z: y + (r() - .5) * 1.2, vx: Math.cos(a) * spd, vy: 4.5 + r() * 5.5, vz: Math.sin(a) * spd, gravity: 14, life: .55 + r() * .28, size0: .32, size1: .18, color: P.earth, color2: P.earthDark }, quality);
    }
    for (let i = 0; i < scaleN(16); i++) {
      const a = i / 16 * TAU + r() * .25, spd = 3.4 + r() * 3.8;
      this._addParticle({ kind: 'dust', x: x + Math.cos(a) * 1.1, y: .25, z: y + Math.sin(a) * 1.1, vx: Math.cos(a) * spd, vy: .9 + r() * 1.2, vz: Math.sin(a) * spd, life: .85 + r() * .35, size0: .95, size1: 2.1, color: P.dust, color2: P.dustDark }, quality);
    }
    for (let i = 0; i < scaleN(8); i++) {
      const a = r() * TAU, spd = 4.5 + r() * 4.5;
      this._addParticle({ kind: 'bronze', x, y: .6, z: y, vx: Math.cos(a) * spd, vy: 3.0 + r() * 4.0, vz: Math.sin(a) * spd, gravity: 11, life: .42 + r() * .18, size0: .22, size1: .07, color: P.bronze, color2: P.deep }, quality);
    }
  }

  // ---- Wang Zhaojun (mage / xingli) VFX -------------------------------------

  _spawnMageS1Cast(fx, quality) {
    const P = VFX_PALETTES.mage;
    const yaw = fx.facing || 0;
    const dx = Math.cos(yaw), dy = Math.sin(yaw);
    const ox = fx.x + dx * .8, oz = fx.y + dy * .8;
    const weapon = this.attachPoint(fx, 'weapon', { x: fx.x, y: fx.y, facing: yaw, radius: fx.radius });

    // Moon-white flash + expanding vertical sonic hoop + dual moon-white arcs + 4 parallel golden strings + ground streak
    this._addParticle({ kind: 'flash', x: weapon.x, y: weapon.y, z: weapon.z, life: .14, size0: .75, size1: 1.4, color: '#ffffff', color2: P.glow }, quality);
    this._addShape({
      kind: 'hoop', vertical: true, x: ox, y: 1.45, z: oz,
      vx: dx * 8, vy: 0, vz: dy * 8, yaw, scale0: .28, scale1: 1.15, life: .26,
      color: P.glow, color2: P.hot,
    });
    for (let i = 0; i < 2; i++) {
      this._addShape({
        kind: 'slashWave', x: ox, y: 1.4, z: oz,
        vx: dx * (9 - i * 3), vy: 0, vz: dy * (9 - i * 3), yaw,
        scale0: .85 - i * .15, scale1: 1.65 - i * .2, life: .24 + i * .04, delay: i * .05,
        color: P.hot, color2: P.glow,
      });
    }
    for (let i = 0; i < 4; i++) {
      const off = (i - 1.5) * .22;
      this._addParticle({
        kind: 'string', x: ox - dy * off - dx * .25, y: 1.45 + (i - 1.5) * .06, z: oz + dx * off - dy * .25,
        vx: dx * 17, vy: 0, vz: dy * 17,
        life: .16, delay: i * .012, size0: .22, size1: .06, color: P.stringGold, color2: P.accent,
      }, quality);
    }
    this._addDecal({
      kind: 'streak', x: ox + dx * 1.6, y: oz + dy * 1.6,
      length: 3.6, width: .6, rot: yaw, life: .26, color: P.accent, under: P.dark,
    });
  }

  _spawnMageS1Wave(fx, quality) {
    this.stats.mageS1Waves++;
    const P = VFX_PALETTES.mage;
    const sx = fx.x, sy = fx.y, ex = fx.toX ?? fx.x, ey = fx.toY ?? fx.y;
    const dist = Math.max(.5, Math.hypot(ex - sx, ey - sy));
    const yaw = Math.atan2(ey - sy, ex - sx);
    const dx = Math.cos(yaw), dy = Math.sin(yaw);
    const speed = fx.speed || 26;
    const dur = clamp(dist / speed, .18, .6);
    const hitPts = Array.isArray(fx.hitPts) ? fx.hitPts.map(p => ({ ...p, triggered: false })) : [];

    this._addShape({
      kind: 'sonicWave',
      startX: sx, startY: sy, toX: ex, toY: ey, dist,
      x: sx, y: 1.25, z: sy, dirX: dx, dirY: dy, yaw,
      width: fx.radius || 1.3, echo: 2, echoGap: .56,
      life: dur, color: P.hot, color2: P.glow, accent: P.stringGold,
      hitPts, sparkAcc: 0, rng: makeRng((fx.id * 257 + 3) >>> 0),
    });
    // End dissipation puff
    this._after(dur, () => {
      this._addDecal({ kind: 'ring', x: ex, y: ey, radius0: .3, radius: 1.5, life: .3, color: P.glow });
      const r = makeRng((fx.id * 271) >>> 0);
      for (let i = 0; i < (quality === 'low' ? 3 : 6); i++) {
        const a = r() * TAU, spd = 1.8 + r() * 2.4;
        this._addParticle({ kind: 'mote', x: ex, y: 1.1, z: ey, vx: Math.cos(a) * spd, vy: .8 + r() * 1.5, vz: Math.sin(a) * spd, life: .36, size0: .22, size1: .05, color: P.hot, color2: P.glow }, quality);
      }
    });
  }

  _spawnMageS1TargetHit(x, y, quality, scaleN) {
    const P = VFX_PALETTES.mage;
    const r = makeRng((Math.floor((x * 13 + y * 29) * 100)) >>> 0);
    // Dual expanding sound rings + ground water ripples + moonlight motes
    this._addShape({ kind: 'hoop', vertical: false, x, y: 1.15, z: y, scale0: .35, scale1: 1.9, life: .28, color: P.hot, color2: P.glow });
    this._addShape({ kind: 'hoop', vertical: false, x, y: 1.15, z: y, scale0: .25, scale1: 1.45, life: .3, delay: .07, color: P.glow, color2: P.deep });
    this._addDecal({ kind: 'ripple', x, y, radius0: .25, radius: 1.35, life: .38, color: P.glow });
    for (let i = 0; i < scaleN(4); i++) {
      const a = r() * TAU, spd = 2.0 + r() * 2.5;
      this._addParticle({ kind: 'mote', x, y: 1.0, z: y, vx: Math.cos(a) * spd, vy: .8 + r() * 2.0, vz: Math.sin(a) * spd, life: .38, size0: .22, size1: .05, color: P.hot, color2: P.glow }, quality);
    }
  }

  _spawnMagePassiveBurst(fx, quality, scaleN) {
    this.stats.magePassiveBursts++;
    const P = VFX_PALETTES.mage;
    const r = makeRng((fx.id * 353 + 13) >>> 0);
    // Golden string descending sky pillar + vertical ribbon + dual sound rings + 10 stardust motes
    this._addShape({ kind: 'pillar', x: fx.x, y: 0, z: fx.y, radius0: .42, radius1: .18, height: 5.4, life: .44, color: P.accent, color2: P.hot });
    this._addRibbon({ kind: 'string', x0: fx.x, y0: 5.6, z0: fx.y, x1: fx.x, y1: .1, z1: fx.y, width: .28, life: .26, color: P.stringGold, color2: P.accent });
    this._addParticle({ kind: 'flash', x: fx.x, y: 1.15, z: fx.y, life: .2, size0: 1.1, size1: 2.3, color: '#ffffff', color2: P.accent }, quality);
    this._addShape({ kind: 'hoop', x: fx.x, y: 1.1, z: fx.y, scale0: .5, scale1: 2.4, life: .32, color: P.hot, color2: P.glow });
    this._addShape({ kind: 'hoop', x: fx.x, y: 1.1, z: fx.y, scale0: .35, scale1: 1.8, life: .35, delay: .08, color: P.accent, color2: P.glow });
    this._addDecal({ kind: 'ripple', x: fx.x, y: fx.y, radius0: .4, radius: 2.3, life: .55, color: P.glow });
    for (let i = 0; i < scaleN(10); i++) {
      const a = i / 10 * TAU + r() * .3, spd = 2.6 + r() * 3.0;
      this._addParticle({ kind: 'mote', x: fx.x, y: 1.1, z: fx.y, vx: Math.cos(a) * spd, vy: 1.0 + r() * 2.8, vz: Math.sin(a) * spd, life: .45 + r() * .18, size0: .26, size1: .06, color: P.stringGold, color2: P.glow }, quality);
    }
  }

  _spawnMageS2Well(fx, playerTeam) {
    this.stats.mageS2Wells++;
    const P = VFX_PALETTES.mage;
    const delay = fx.delay || .6;
    const radius = fx.radius || 3.4;
    // 1. Enemy/ally telegraph countdown ring
    this._spawnTelegraph(fx.x, fx.y, radius, delay, fx.team !== playerTeam);
    // 2. Rotating ground swirl decal
    this._addDecal({ kind: 'swirl', x: fx.x, y: fx.y, radius, life: delay, spin: 2.6, color: P.glow, under: P.dark });
    // 3. Accelerating inward-shrinking rising 3D sound hoop (s = 1 - 0.72*t^2, y = 0.7 -> 1.3) + 4 orbiting gold points
    this._addShape({
      kind: 's2WellHoop', x: fx.x, y: .7, z: fx.y,
      radius, life: delay, color: P.glow, accent: P.accent, hot: P.hot,
      phase: (fx.id * 1.1) % TAU,
    });
  }

  _spawnMageS2Burst(fx, quality, scaleN) {
    this.stats.mageS2Bursts++;
    const P = VFX_PALETTES.mage;
    const radius = fx.radius || 3.4;
    const r = makeRng((fx.id * 401 + 7) >>> 0);

    // Phase 1 (0..0.1s): 8 converging golden strings from circumference to center + snap ring
    this._addDecal({ kind: 'ring', x: fx.x, y: fx.y, radius0: radius, radius: .4, life: .16, color: P.glow });
    const baseA = r() * TAU;
    for (let i = 0; i < 8; i++) {
      const a = baseA + i * TAU / 8;
      const spd = radius * .92 / .1;
      this._addParticle({
        kind: 'string', x: fx.x + Math.cos(a) * radius, y: .6, z: fx.y + Math.sin(a) * radius,
        vx: -Math.cos(a) * spd, vy: 0, vz: -Math.sin(a) * spd,
        life: .11, delay: i * .004, size0: .26, size1: .08, color: P.stringGold, color2: P.accent,
      }, quality);
    }

    // Phase 2 (+0.1s): center burst — moon-white flash, expanding 3D sound hoop, dual rings, 5.5m sky pillar, 3 plumes, 10 stardust
    this._after(.1, () => {
      this._addParticle({ kind: 'flash', x: fx.x, y: .95, z: fx.y, life: .2, size0: radius * .45, size1: radius * .9, color: '#ffffff', color2: P.glow }, quality);
      this._addShape({ kind: 'hoop', x: fx.x, y: .75, z: fx.y, scale0: radius * .2, scale1: radius * 1.0, life: .32, color: P.hot, color2: P.glow });
      this._addShape({ kind: 'pillar', x: fx.x, y: 0, z: fx.y, radius0: .52, radius1: .2, height: 5.5, life: .36, color: P.hot, color2: P.glow });
      this._addDecal({ kind: 'ring', x: fx.x, y: fx.y, radius0: .4, radius, life: .4, color: P.glow });
      this._addDecal({ kind: 'ripple', x: fx.x, y: fx.y, radius0: .3, radius: radius * .78, life: .45, delay: .04, color: P.accent });
      for (let i = 0; i < 3; i++) {
        const a = r() * TAU, spd = 1.6 + r() * 1.8;
        this._addParticle({ kind: 'plume', x: fx.x, y: 1.1, z: fx.y, vx: Math.cos(a) * spd, vy: 1.8 + r() * 1.4, vz: Math.sin(a) * spd, gravity: 2.2, life: .95, size0: .42, size1: .32, rot: r() * TAU, color: P.plume, color2: P.glow }, quality);
      }
      for (let i = 0; i < scaleN(10); i++) {
        const a = r() * TAU, spd = 2.6 + r() * 3.5;
        this._addParticle({ kind: 'mote', x: fx.x, y: 1.0, z: fx.y, vx: Math.cos(a) * spd, vy: 1.2 + r() * 2.8, vz: Math.sin(a) * spd, life: .48 + r() * .18, size0: .25, size1: .05, color: P.hot, color2: P.glow }, quality);
      }
    });
  }

  _spawnMageUltCast(fx, quality, scaleN) {
    this.stats.mageUltCasts++;
    const P = VFX_PALETTES.mage;
    const yaw = fx.facing || 0;
    const dx = Math.cos(yaw), dy = Math.sin(yaw);
    const r = makeRng((fx.id * 463 + 23) >>> 0);

    // Under-foot moon crescent decal (1.1s) + 9m moon-white sky pillar (0.6s) + 2 rising hoops
    this._addDecal({ kind: 'moon', x: fx.x, y: fx.y, followId: fx.unitId, radius: 2.1, life: 1.1, rot: yaw, color: P.hot, under: P.dark });
    this._addShape({ kind: 'pillar', followId: fx.unitId, offX: 0, offZ: 0, baseY: 0, x: fx.x, y: 0, z: fx.y, radius0: .42, radius1: .18, height: 9.0, life: .6, color: P.hot, color2: P.glow });
    for (let i = 0; i < 2; i++) {
      this._addShape({ kind: 'hoop', followId: fx.unitId, offX: 0, offZ: 0, baseY: .35, x: fx.x, y: .35, z: fx.y, vy: 4.5, scale0: 1.3 - i * .3, scale1: .55, life: .55, delay: i * .12, color: P.glow, color2: P.hot });
    }

    // V-formation geese silhouettes taking off behind Wang Zhaojun (3 in lowQ, 5 in high/med)
    const count = quality === 'low' ? 3 : 5;
    for (let i = 0; i < count; i++) {
      const rank = Math.ceil(i / 2);
      const side = i === 0 ? 0 : (i % 2 === 1 ? 1 : -1);
      const gx = fx.x - dx * (1.6 + rank * .9) - dy * side * rank * .85;
      const gz = fx.y - dy * (1.6 + rank * .9) + dx * side * rank * .85;
      this._addShape({
        kind: 'goose', x: gx, y: 2.8 + rank * .25, z: gz,
        vx: dx * 11, vy: 1.1, vz: dy * 11, yaw, scale0: 1.05, scale1: 1.2,
        life: .62, delay: .04 + rank * .03, color: P.hot, color2: P.glow,
      });
    }

    // Center flash + 8 stardust motes
    this._addParticle({ kind: 'flash', x: fx.x, y: 1.5, z: fx.y, life: .18, size0: 1.0, size1: 1.9, color: '#ffffff', color2: P.glow }, quality);
    for (let i = 0; i < scaleN(8); i++) {
      const a = r() * TAU, spd = 1.6 + r() * 2.2;
      this._addParticle({ kind: 'mote', x: fx.x, y: 1.3, z: fx.y, vx: Math.cos(a) * spd, vy: 1.2 + r() * 2.2, vz: Math.sin(a) * spd, life: .55, size0: .24, size1: .05, color: P.hot, color2: P.glow }, quality);
    }
  }

  _spawnMageUltWave(fx, quality, scaleN) {
    this.stats.mageUltWaves++;
    const P = VFX_PALETTES.mage;
    const radius = fx.radius || 5.2;
    const r = makeRng((fx.id * 613 + (fx.wave || 0) * 97 + 11) >>> 0);
    // 3 diving glowing geese per wave at randomized landing spots inside the storm radius
    const geesePerWave = 3;
    for (let i = 0; i < geesePerWave; i++) {
      const a = r() * TAU;
      const dist = radius * Math.sqrt(r()) * .82;
      const tx = fx.x + Math.cos(a) * dist;
      const tz = fx.y + Math.sin(a) * dist;
      const stagger = i * .09;
      this.stats.mageUltGeese++;
      this.stats.lastGeeseLandings.push({ x: tx, y: tz, wave: fx.wave ?? 0 });
      if (this.stats.lastGeeseLandings.length > 30) this.stats.lastGeeseLandings.shift();
      this._after(stagger, () => this._spawnDivingGoose(tx, tz, r, quality, scaleN));
    }
  }

  _spawnDivingGoose(tx, tz, r, quality, scaleN) {
    const P = VFX_PALETTES.mage;
    const ox = 4.2 + (r() - .5) * 1.4;
    const oz = -3.4 + (r() - .5) * 1.4;
    const startY = 7.6;
    const diveTime = .15;
    const vx = -ox / diveTime, vy = -(startY - .5) / diveTime, vz = -oz / diveTime;
    const yaw = Math.atan2(vz, vx);

    // Diving glowing goose silhouette
    this._addShape({
      kind: 'goose', diving: true,
      x: tx + ox, y: startY, z: tz + oz,
      vx, vy, vz, yaw, scale0: 1.9, scale1: 2.15, life: diveTime,
      color: P.hot, color2: P.glow,
    });
    // Dual wingtip moon-white ribbons
    const len = Math.hypot(ox, oz) || 1, wx = -oz / len * .72, wz = ox / len * .72;
    for (const side of [1, -1]) {
      this._addRibbon({
        kind: 'wing',
        x0: tx + ox * .5 + wx * side, y0: startY * .5 + .4, z0: tz + oz * .5 + wz * side,
        x1: tx + wx * side, y1: .55, z1: tz + wz * side,
        width: .2, life: diveTime + .16, color: P.hot, color2: P.glow,
      });
    }

    // Impact burst upon touchdown
    this._after(diveTime, () => {
      this._addParticle({ kind: 'flash', x: tx, y: .6, z: tz, life: .16, size0: 1.0, size1: 2.1, color: '#ffffff', color2: P.glow }, quality);
      this._addDecal({ kind: 'ring', x: tx, y: tz, radius0: .3, radius: 1.75, life: .36, color: P.glow });
      this._addDecal({ kind: 'ripple', x: tx, y: tz, radius0: .25, radius: 1.15, life: .42, delay: .03, color: P.accent });
      for (let i = 0; i < scaleN(3); i++) {
        const a = r() * TAU, spd = 1.1 + r() * 1.5;
        this._addParticle({ kind: 'sand', x: tx, y: .2, z: tz, vx: Math.cos(a) * spd, vy: .6 + r() * .8, vz: Math.sin(a) * spd, life: .52, size0: .55, size1: 1.05, color: P.sand, color2: P.sandDark }, quality);
      }
      for (let i = 0; i < 3; i++) {
        const a = r() * TAU, spd = 1.4 + r() * 1.6;
        this._addParticle({ kind: 'plume', x: tx, y: .85, z: tz, vx: Math.cos(a) * spd, vy: 1.4 + r() * 1.2, vz: Math.sin(a) * spd, gravity: 2.0, life: .85, size0: .38, size1: .28, rot: r() * TAU, color: P.plume, color2: P.glow }, quality);
      }
    });
  }

  // ---- Jing Ke (assassin / yeque) VFX ---------------------------------------

  _spawnAssassinS1(fx, quality, scaleN) {
    this.stats.assassinS1Dashes++;
    const P = VFX_PALETTES.assassin;
    const r = makeRng((fx.id * 521 + 17) >>> 0);
    const sx = fx.startX ?? fx.x, sy = fx.startY ?? fx.y;
    const ex = fx.toX ?? fx.x, ey = fx.toY ?? fx.y;
    const dist = Math.hypot(ex - sx, ey - sy);
    const yaw = dist > .01 ? Math.atan2(ey - sy, ex - sx) : (fx.facing || 0);
    const dx = Math.cos(yaw), dy = Math.sin(yaw);
    const speed = fx.dashSpeed || 30;
    const dur = clamp(dist / speed, .12, .3);

    // 1. Ground dry-brush calligraphy ink stroke (width 1.24, life 1.3s, ink base + cold-steel highlight)
    this._addDecal({
      kind: 'inkStroke', x: (sx + ex) * .5, y: (sy + ey) * .5,
      length: Math.max(1.5, dist), width: 1.24, rot: yaw, life: 1.3,
      color: P.ink, edge: P.hot, steel: P.steel,
    });

    // 2. Origin ink smoke cloud + ground ink blot
    this._addDecal({ kind: 'inkBlot', x: sx, y: sy, radius: 1.15, rot: r() * TAU, life: 1.1, color: P.ink, edge: P.deep });
    for (let i = 0; i < scaleN(4); i++) {
      const a = r() * TAU, spd = 1.4 + r() * 2.0;
      this._addParticle({
        kind: 'inkSmoke', x: sx + (r() - .5) * .6, y: .4 + r() * .5, z: sy + (r() - .5) * .6,
        vx: -dx * 1.4 + Math.cos(a) * spd, vy: .6 + r() * 1.0, vz: -dy * 1.4 + Math.sin(a) * spd,
        life: .52 + r() * .2, size0: .7, size1: 1.45, color: P.ink, color2: P.deep,
      }, quality);
    }

    // 3. Dual high-speed ribbons: dense dark ink + cold-steel white-cyan
    this._addRibbon({ kind: 'ink', x0: sx, y0: .75, z0: sy, x1: sx, y1: .75, z1: sy, followId: fx.unitId, width: .88, life: dur + .16, color: P.ink, color2: P.deep });
    this._addRibbon({ kind: 'steel', x0: sx, y0: 1.05, z0: sy, x1: sx, y1: 1.05, z1: sy, followId: fx.unitId, width: .34, life: dur + .14, color: P.hot, color2: P.steel });

    // 4. Along path: 10 dark ink droplets splashed to both sides + 3 cold-steel streaks
    for (let i = 0; i < 10; i++) {
      const frac = (i + .5) / 10;
      const px = lerp(sx, ex, frac), pz = lerp(sy, ey, frac);
      const side = i % 2 === 0 ? 1 : -1;
      const spd = 2.4 + r() * 2.8;
      this._addParticle({
        kind: 'inkDot', x: px, y: .55 + r() * .4, z: pz,
        vx: -dy * side * spd - dx * 1.2, vy: 1.5 + r() * 2.0, vz: dx * side * spd - dy * 1.2,
        gravity: 9.5, life: .45 + r() * .18, delay: frac * dur * .65,
        size0: .24, size1: .1, color: P.ink, color2: P.deep,
      }, quality);
    }
    for (let i = 0; i < 3; i++) {
      const frac = .2 + i * .3, side = (i - 1) * .45;
      this._addParticle({
        kind: 'streak', x: lerp(sx, ex, frac) - dy * side, y: .9 + i * .15, z: lerp(sy, ey, frac) + dx * side,
        vx: dx * 18, vy: (r() - .5) * .6, vz: dy * 18,
        life: .16, delay: frac * dur * .6, size0: .26, size1: .06, color: P.hot, color2: P.steel,
      }, quality);
    }

    // 5. Endpoint burst (cold-white flash + 5 forward ink dots + optional hero CD-refund glint)
    const onArrive = (endX = ex, endY = ey) => {
      this._addParticle({ kind: 'flash', x: endX, y: 1.05, z: endY, life: .15, size0: .85, size1: 1.9, color: '#ffffff', color2: P.steel }, quality);
      for (let i = 0; i < 5; i++) {
        const sp = yaw + (r() - .5) * .9, spd = 4.2 + r() * 3.8;
        this._addParticle({
          kind: 'inkDot', x: endX, y: .7 + r() * .4, z: endY,
          vx: Math.cos(sp) * spd, vy: 1.6 + r() * 2.0, vz: Math.sin(sp) * spd,
          gravity: 9.5, life: .42 + r() * .16, size0: .24, size1: .1, color: P.ink, color2: P.deep,
        }, quality);
      }
      if (fx.refunded) {
        this.stats.assassinS1Refunds++;
        this._addDecal({ kind: 'ring', x: endX, y: endY, radius0: .35, radius: 1.75, life: .32, color: P.steel });
        this._addParticle({ kind: 'glint', x: endX, y: 1.35, z: endY, life: .22, size0: .55, size1: 1.35, color: '#ffffff', color2: P.steel }, quality);
      }
    };
    if (fx.unitId != null) {
      this.motions.set(fx.unitId, {
        kind: 'dash', heroId: 'assassin', startX: sx, startY: sy, toX: ex, toY: ey,
        dirX: dx, dirY: dy, yaw, age: 0, dur, rng: r, emitAcc: 0, castFx: fx, hitsSeen: 0, onArrive,
      });
    } else {
      onArrive();
    }
  }

  _spawnAssassinS1Hit(x, y, yaw, quality, scaleN) {
    const P = VFX_PALETTES.assassin;
    const r = makeRng((Math.floor((x * 31 + y * 17) * 100) + 9) >>> 0);
    this._addParticle({ kind: 'crescent', x, y: 1.05, z: y, life: .18, size0: .85, size1: 1.85, rot: yaw, color: P.hot, color2: P.steel }, quality);
    for (let i = 0; i < scaleN(5); i++) {
      const sp = yaw + (r() - .5) * 1.4, spd = 5.0 + r() * 5.0;
      this._addParticle({
        kind: 'streak', x, y: 1.05, z: y,
        vx: Math.cos(sp) * spd, vy: 1.0 + r() * 2.2, vz: Math.sin(sp) * spd,
        life: .18, size0: .22, size1: .05, color: P.hot, color2: P.steel,
      }, quality);
    }
  }

  _spawnAssassinS2Cast(fx, quality, scaleN) {
    this.stats.assassinS2Casts++;
    const P = VFX_PALETTES.assassin;
    const r = makeRng((fx.id * 563 + 11) >>> 0);
    const yaw = fx.facing || 0;
    const spread = fx.spread || (16 * Math.PI / 180);
    const dx = Math.cos(yaw), dy = Math.sin(yaw);

    // Cold-white release flash + 3 fan-angled dual cold-steel light streaks
    const vent = this.attachPoint(fx, ATTACH_FX_PRIORITY, { x: fx.x, y: fx.y, facing: yaw, radius: fx.radius });
    this._addParticle({ kind: 'flash', x: vent.x, y: vent.y, z: vent.z, life: .14, size0: .7, size1: 1.5, color: '#ffffff', color2: P.steel }, quality);
    for (const turn of [-spread, 0, spread]) {
      const a = yaw + turn, adx = Math.cos(a), ady = Math.sin(a);
      this._addParticle({ kind: 'streak', x: fx.x + adx * .5, y: 1.15, z: fx.y + ady * .5, vx: adx * 22, vy: 0, vz: ady * 22, life: .13, size0: .26, size1: .06, color: P.hot, color2: P.steel }, quality);
      this._addParticle({ kind: 'streak', x: fx.x + adx * .35, y: 1.1, z: fx.y + ady * .35, vx: adx * 16, vy: 0, vz: ady * 16, life: .15, size0: .2, size1: .05, color: P.steel, color2: P.glow }, quality);
    }
    // 7 fan-splashed ink dots + ink smoke at feet
    for (let i = 0; i < 7; i++) {
      const a = yaw + (i - 3) * (spread * .45) + (r() - .5) * .12, spd = 4.2 + r() * 4.5;
      this._addParticle({
        kind: 'inkDot', x: fx.x + Math.cos(a) * .4, y: .9 + r() * .3, z: fx.y + Math.sin(a) * .4,
        vx: Math.cos(a) * spd, vy: 1.2 + r() * 1.8, vz: Math.sin(a) * spd,
        gravity: 9.5, life: .42 + r() * .16, size0: .22, size1: .09, color: P.ink, color2: P.deep,
      }, quality);
    }
    for (let i = 0; i < scaleN(3); i++) {
      this._addParticle({
        kind: 'inkSmoke', x: fx.x + dx * .5 + (r() - .5) * .6, y: .25, z: fx.y + dy * .5 + (r() - .5) * .6,
        vx: dx * 1.5 + (r() - .5) * 1.6, vy: .4 + r() * .6, vz: dy * 1.5 + (r() - .5) * 1.6,
        life: .45, size0: .55, size1: 1.15, color: P.ink, color2: P.deep,
      }, quality);
    }
  }

  _spawnAssassinS2Dagger(fx, quality) {
    this.stats.assassinS2Daggers++;
    const P = VFX_PALETTES.assassin;
    const sx = fx.x, sy = fx.y, ex = fx.toX ?? fx.x, ey = fx.toY ?? fx.y;
    const dist = Math.max(.4, Math.hypot(ex - sx, ey - sy));
    const yaw = Number.isFinite(fx.facing) ? fx.facing : Math.atan2(ey - sy, ex - sx);
    const dx = Math.cos(yaw), dy = Math.sin(yaw);
    const speed = fx.speed || 26;
    const dur = clamp(dist / speed, .06, .42);

    this._addShape({
      kind: 'dagger',
      startX: sx, startY: sy, toX: ex, toY: ey, dist,
      x: sx, y: 1.12, z: sy, dirX: dx, dirY: dy, yaw,
      scale: .86, roll: 0, rollSpeed: 3, life: dur,
      hitTarget: !!fx.hitTarget, seedId: fx.id, bladeIdx: fx.bladeIdx ?? 0,
      color: P.hot, color2: P.steel, trailColor: P.glow,
      dotAcc: 0, rng: makeRng((fx.id * 599 + (fx.bladeIdx || 0) * 31 + 7) >>> 0),
    });
  }

  _spawnAssassinS2Stuck(x, y, yaw, seedId, quality) {
    this.stats.assassinS2Stuck++;
    const P = VFX_PALETTES.assassin;
    const r = makeRng((seedId * 631 + 3) >>> 0);
    // Slanted dagger stuck in ground for 0.55s + ground ink blot
    this._addShape({
      kind: 'stuckDagger', x, y: .42, z: y, yaw, pitch: -.62, scale: .86,
      life: .55, color: P.hot, color2: P.steel,
    });
    this._addDecal({ kind: 'inkBlot', x, y, radius: .75, rot: r() * TAU, life: .9, color: P.ink, edge: P.deep });
    for (let i = 0; i < 3; i++) {
      const a = yaw + Math.PI + (r() - .5) * 1.4, spd = 1.6 + r() * 1.8;
      this._addParticle({
        kind: 'inkDot', x, y: .22, z: y,
        vx: Math.cos(a) * spd, vy: 1.5 + r() * 1.4, vz: Math.sin(a) * spd,
        gravity: 9.5, life: .36, size0: .18, size1: .08, color: P.ink, color2: P.deep,
      }, quality);
    }
  }

  _spawnAssassinS2Hit(x, y, yaw, seedId, quality, scaleN) {
    this.stats.assassinS2Hits++;
    const P = VFX_PALETTES.assassin;
    const r = makeRng((seedId * 647 + 19) >>> 0);
    // White->cold-steel flash + sharp cross glint (0.14s) + dense ink smoke burst + 5 splashed ink dots
    this._addParticle({ kind: 'flash', x, y: 1.1, z: y, life: .14, size0: .7, size1: 1.6, color: '#ffffff', color2: P.steel }, quality);
    this._addParticle({ kind: 'glint', x, y: 1.12, z: y, life: .14, size0: .75, size1: 1.65, rot: yaw, color: '#ffffff', color2: P.steel }, quality);
    for (let i = 0; i < scaleN(3); i++) {
      const a = r() * TAU, spd = 1.4 + r() * 1.8;
      this._addParticle({
        kind: 'inkSmoke', x, y: .95, z: y,
        vx: Math.cos(a) * spd, vy: .6 + r() * .8, vz: Math.sin(a) * spd,
        life: .44, size0: .65, size1: 1.35, color: P.ink, color2: P.deep,
      }, quality);
    }
    for (let i = 0; i < 5; i++) {
      const sp = yaw + (r() - .5) * 1.8, spd = 3.6 + r() * 4.2;
      this._addParticle({
        kind: 'inkDot', x, y: 1.0, z: y,
        vx: Math.cos(sp) * spd, vy: 1.4 + r() * 2.4, vz: Math.sin(sp) * spd,
        gravity: 10, life: .4 + r() * .16, size0: .22, size1: .09, color: P.ink, color2: P.deep,
      }, quality);
    }
  }

  _spawnAssassinUltCast(fx, world, quality, playerTeam) {
    this.stats.assassinUltCasts++;
    const P = VFX_PALETTES.assassin;
    const r = makeRng((fx.id * 677 + 29) >>> 0);
    const sx = fx.startX ?? fx.x, sy = fx.startY ?? fx.y;
    const tx = fx.targetX ?? fx.toX ?? fx.x, ty = fx.targetY ?? fx.toY ?? fx.y;
    const ex = fx.toX ?? tx, ey = fx.toY ?? ty;
    const vanish = fx.vanish || .35;
    const dist = Math.hypot(tx - sx, ty - sy);
    const yaw = dist > .01 ? Math.atan2(ty - sy, tx - sx) : (fx.facing || 0);

    // 1. Animated unrolling Dukang Map ancient parchment scroll decal (0.3s unroll, 0.8s life)
    this._addDecal({
      kind: 'scroll', x: (sx + tx) * .5, y: (sy + ty) * .5,
      startX: sx, startY: sy, toX: tx, toY: ty,
      length: clamp(dist, 2.8, 8.5), width: 2.05, rot: yaw,
      unrollDur: .3, life: .8, color: P.paper, ink: P.ink, cinnabar: P.cinnabar,
    });

    // 2. Origin high-speed spinning dark ink vortex cone (spin 11 rad/s, 0.38s)
    this._addShape({
      kind: 'inkVortex', x: sx, y: 0, z: sy,
      radius: 1.45, height: 2.8, spin: 11, life: .38,
      color: P.ink, color2: P.deep, edge: P.glow,
    });

    // 3. Two ink smoke clouds + 10 ink dots + 1.5s origin ink scorch stain + flash
    this._addParticle({ kind: 'flash', x: sx, y: 1.0, z: sy, life: .16, size0: .9, size1: 1.85, color: P.hot, color2: P.glow }, quality);
    this._addDecal({ kind: 'inkBlot', x: sx, y: sy, radius: 1.45, rot: r() * TAU, life: 1.5, color: P.ink, edge: P.deep });
    for (let i = 0; i < 2; i++) {
      const a = r() * TAU;
      this._addParticle({
        kind: 'inkSmoke', x: sx + Math.cos(a) * .35, y: .7 + i * .4, z: sy + Math.sin(a) * .35,
        vx: Math.cos(a) * 1.2, vy: 1.0 + i * .5, vz: Math.sin(a) * 1.2,
        life: .52, size0: .95, size1: 1.8, color: P.ink, color2: P.deep,
      }, quality);
    }
    for (let i = 0; i < 10; i++) {
      const a = i / 10 * TAU + r() * .3, spd = 2.8 + r() * 3.4;
      this._addParticle({
        kind: 'inkDot', x: sx, y: .8 + r() * .5, z: sy,
        vx: Math.cos(a) * spd, vy: 2.0 + r() * 2.4, vz: Math.sin(a) * spd,
        gravity: 9.5, life: .48 + r() * .2, size0: .24, size1: .1, color: P.ink, color2: P.deep,
      }, quality);
    }

    // The warning follows the marked unit. The strike event supplies its final position.
    this._spawnUltTelegraph({ ...fx, radius: 1.35 }, world, playerTeam, vanish, fx.targetId);
    if (fx.unitId != null) {
      this.motions.set(fx.unitId, {
        kind: 'vanish', heroId: 'assassin', startX: sx, startY: sy, toX: ex, toY: ey,
        yaw, age: 0, dur: vanish, rng: r,
      });
    }
  }

  _spawnAssassinUltStrike(sx, sy, tx, ty, yaw, seedId, quality, scaleN) {
    this.stats.assassinUltStrikes++;
    const P = VFX_PALETTES.assassin;
    const r = makeRng((seedId * 719 + 43) >>> 0);

    // 1. Ultra-thin incandescent-white -> cyan-steel flash ribbon from origin to target
    this._addRibbon({ kind: 'steel', x0: sx, y0: 1.1, z0: sy, x1: tx, y1: 1.15, z1: ty, width: .2, life: .26, color: '#ffffff', color2: P.steel });

    // 2. Large vertical cold-steel dagger slash arc (scale 2.1, steep vertical angle, oriented by facing)
    this._addShape({
      kind: 'vertSlash', x: tx, y: 1.25, z: ty, yaw,
      scale0: 1.75, scale1: 2.1, life: .34, color: '#ffffff', color2: P.steel, accent: P.hot,
    });
    // 2 upward-shooting cold-steel slash streaks
    for (let i = 0; i < 2; i++) {
      const off = (i === 0 ? -.28 : .28);
      this._addParticle({
        kind: 'streak', x: tx - Math.sin(yaw) * off, y: .7, z: ty + Math.cos(yaw) * off,
        vx: Math.cos(yaw) * 2.2, vy: 15.5 + i * 3.0, vz: Math.sin(yaw) * 2.2,
        life: .2, size0: .32, size1: .08, color: '#ffffff', color2: P.steel,
      }, quality);
    }

    // 3. Strong directional flash + bright dynamic light glow + 9 cold-steel shards
    this._addParticle({ kind: 'flash', x: tx, y: 1.25, z: ty, life: .3, size0: 1.6, size1: 3.4, color: '#ffffff', color2: P.steel }, quality);
    this._addParticle({ kind: 'glint', x: tx, y: 1.25, z: ty, life: .24, size0: 1.2, size1: 2.6, rot: yaw, color: '#ffffff', color2: P.hot }, quality);
    for (let i = 0; i < 9; i++) {
      const sp = yaw + (r() - .5) * 2.2, spd = 5.5 + r() * 6.5;
      this._addParticle({
        kind: 'debris', x: tx, y: 1.15, z: ty,
        vx: Math.cos(sp) * spd, vy: 2.2 + r() * 4.4, vz: Math.sin(sp) * spd,
        gravity: 11, life: .34 + r() * .16, size0: .26, size1: .07, color: P.hot, color2: P.steel,
      }, quality);
    }

    // 4. Five radiating 1.9m dry-brush ink slash marks centered on target (life 1.5s)
    for (let i = 0; i < 5; i++) {
      const a = yaw + i * TAU / 5 + (r() - .5) * .16;
      const distOff = .85;
      this._addDecal({
        kind: 'inkStroke', x: tx + Math.cos(a) * distOff, y: ty + Math.sin(a) * distOff,
        length: 1.9, width: .58, rot: a, life: 1.5,
        color: P.ink, edge: P.hot, steel: P.steel,
      });
    }

    // 5. Large ink smoke cloud + 10 dark ink dots + 5 vivid cinnabar red splash droplets (#c8322a)
    for (let i = 0; i < scaleN(4); i++) {
      const a = r() * TAU, spd = 1.6 + r() * 2.4;
      this._addParticle({
        kind: 'inkSmoke', x: tx, y: .9, z: ty,
        vx: Math.cos(a) * spd, vy: .8 + r() * 1.2, vz: Math.sin(a) * spd,
        life: .62, size0: 1.0, size1: 2.1, color: P.ink, color2: P.deep,
      }, quality);
    }
    for (let i = 0; i < 10; i++) {
      const a = i / 10 * TAU + r() * .3, spd = 3.5 + r() * 4.5;
      this._addParticle({
        kind: 'inkDot', x: tx, y: 1.05, z: ty,
        vx: Math.cos(a) * spd, vy: 2.2 + r() * 3.0, vz: Math.sin(a) * spd,
        gravity: 10, life: .52 + r() * .2, size0: .26, size1: .11, color: P.ink, color2: P.deep,
      }, quality);
    }
    for (let i = 0; i < 5; i++) {
      const a = yaw + (i - 2) * .52 + (r() - .5) * .25, spd = 4.0 + r() * 4.5;
      this._addParticle({
        kind: 'inkDot', cinnabar: true, x: tx, y: 1.15, z: ty,
        vx: Math.cos(a) * spd, vy: 2.6 + r() * 3.0, vz: Math.sin(a) * spd,
        gravity: 9.5, life: .62 + r() * .22, size0: .3, size1: .14, color: P.cinnabar, color2: '#ff4a3a',
      }, quality);
    }

    // 6. Five drifting pale silk cloth scraps (#f0e6cc)
    for (let i = 0; i < 5; i++) {
      const a = r() * TAU, spd = 1.6 + r() * 2.2;
      this._addParticle({
        kind: 'silk', x: tx + (r() - .5) * .8, y: 1.3 + r() * .7, z: ty + (r() - .5) * .8,
        vx: Math.cos(a) * spd, vy: 1.4 + r() * 1.4, vz: Math.sin(a) * spd,
        gravity: 1.6, life: 1.25 + r() * .35, size0: .46, size1: .36, rot: r() * TAU,
        color: P.silk, color2: '#ffffff',
      }, quality);
    }

    // 7. Lingering large ground ink stain (life 2.2s)
    this._addDecal({ kind: 'inkBlot', x: tx, y: ty, radius: 2.25, rot: r() * TAU, life: 2.2, color: P.ink, edge: P.deep });
  }

  // ---- Li Guang (marksman / fengling) VFX -----------------------------------

  _spawnMarksmanS1Cast(fx, quality, scaleN) {
    this.stats.marksmanS1Casts++;
    const P = VFX_PALETTES.marksman;
    const r = makeRng((fx.id * 761 + 13) >>> 0);
    const yaw = fx.facing || 0;
    const dx = Math.cos(yaw), dy = Math.sin(yaw);
    const ox = fx.x + dx * .85, oz = fx.y + dy * .85;
    const muzzle = this.attachPoint(fx, 'muzzle', { x: fx.x, y: fx.y, facing: yaw, radius: fx.radius });

    // 1. Bow muzzle y=1.4 white->bright-cyan flash + upright bowstring vibration arc
    this._addParticle({ kind: 'flash', x: muzzle.x, y: muzzle.y, z: muzzle.z, life: .15, size0: .85, size1: 1.7, color: '#ffffff', color2: P.hot }, quality);
    this._addShape({
      kind: 'bowArc', x: ox, y: 1.4, z: oz, yaw,
      scale0: 1.15, scale1: 1.55, life: .22, color: P.hot, color2: P.accent,
    });

    // 2. Forward-expanding white wind blast hoop (speed 12, life 0.22s)
    this._addShape({
      kind: 'hoop', vertical: true, x: ox, y: 1.38, z: oz,
      vx: dx * 12, vy: 0, vz: dy * 12, yaw, scale0: .35, scale1: 1.45, life: .22,
      color: P.plume, color2: P.hot,
    });

    // 3. Three ultra-fast forward airflow streaks (speed 20..28)
    for (let i = 0; i < 3; i++) {
      const off = (i - 1) * .32, spd = 20 + i * 4;
      this._addParticle({
        kind: 'streak', x: ox - dy * off, y: 1.38 + (i === 1 ? .14 : -.08), z: oz + dx * off,
        vx: dx * spd, vy: 0, vz: dy * spd,
        life: .14, size0: .24, size1: .06, color: P.plume, color2: P.hot,
      }, quality);
    }

    // 4. Four grass blades blown to left + four to right at feet (8 total)
    for (const side of [-1, 1]) {
      for (let i = 0; i < scaleN(4); i++) {
        const spd = 2.6 + r() * 3.2;
        this._addParticle({
          kind: 'grass', x: fx.x - dy * side * (.35 + r() * .4), y: .22, z: fx.y + dx * side * (.35 + r() * .4),
          vx: -dy * side * spd + dx * (1.2 + r() * 1.8), vy: 1.8 + r() * 1.8, vz: dx * side * spd + dy * (1.2 + r() * 1.8),
          gravity: 7.5, life: .52 + r() * .2, size0: .34, size1: .24, rot: r() * TAU,
          color: P.grass, color2: P.glow,
        }, quality);
      }
    }

    // 5. Ground 5.2m white gale sweep streak
    this._addDecal({
      kind: 'streak', x: fx.x + dx * 2.6, y: fx.y + dy * 2.6,
      length: 5.2, width: .92, rot: yaw, life: .34, color: P.plume, under: P.dark,
    });
  }

  _spawnMarksmanS1Arrow(fx, quality) {
    this.stats.marksmanS1Arrows++;
    const P = VFX_PALETTES.marksman;
    const sx = fx.x, sy = fx.y, ex = fx.toX ?? fx.x, ey = fx.toY ?? fx.y;
    const dist = Math.max(.5, Math.hypot(ex - sx, ey - sy));
    const yaw = Number.isFinite(fx.facing) ? fx.facing : Math.atan2(ey - sy, ex - sx);
    const dx = Math.cos(yaw), dy = Math.sin(yaw);
    const speed = fx.speed || 32;
    const dur = clamp(dist / speed, .08, .5);

    this._addShape({
      kind: 'heavyArrow',
      startX: sx, startY: sy, toX: ex, toY: ey, dist,
      x: sx, y: 1.38, z: sy, dirX: dx, dirY: dy, yaw,
      scale: 2.0, roll: 0, rollSpeed: 4, ribbonWidth: 1.25, life: dur,
      stoppedOnHero: !!fx.stoppedOnHero, seedId: fx.id,
      color: P.plume, color2: P.glow, hot: P.hot,
      grassAcc: 0, rng: makeRng((fx.id * 797 + 5) >>> 0),
    });
  }

  _spawnMarksmanS1Stuck(x, y, yaw, seedId, quality, scaleN) {
    this.stats.marksmanS1Stuck++;
    const P = VFX_PALETTES.marksman;
    const r = makeRng((seedId * 811 + 17) >>> 0);
    // Missed arrow embeds slanted into ground for 0.7s (pitch -0.62) + dust & grass kickup
    this._addShape({
      kind: 'stuckArrow', x, y: .45, z: y, yaw, pitch: -.62, scale: 2.0,
      life: .7, color: P.plume, color2: P.glow,
    });
    for (let i = 0; i < scaleN(3); i++) {
      const a = r() * TAU, spd = 1.6 + r() * 1.8;
      this._addParticle({
        kind: 'dust', x, y: .2, z: y,
        vx: Math.cos(a) * spd, vy: .8 + r() * 1.0, vz: Math.sin(a) * spd,
        life: .52, size0: .55, size1: 1.15, color: P.dust, color2: P.stoneDark,
      }, quality);
    }
    for (let i = 0; i < scaleN(4); i++) {
      const a = r() * TAU, spd = 2.0 + r() * 2.4;
      this._addParticle({
        kind: 'grass', x, y: .22, z: y,
        vx: Math.cos(a) * spd, vy: 2.0 + r() * 1.8, vz: Math.sin(a) * spd,
        gravity: 8, life: .52, size0: .32, size1: .22, rot: r() * TAU, color: P.grass, color2: P.glow,
      }, quality);
    }
  }

  _spawnMarksmanS1Hit(x, y, yaw, seedId, quality, scaleN) {
    this.stats.marksmanS1Hits++;
    const P = VFX_PALETTES.marksman;
    const r = makeRng((seedId * 823 + 31) >>> 0);

    // 1. Directional white->cyan flash + 6 cyan shards + radius 1.5 pale-cyan ground shock ring
    this._addParticle({ kind: 'flash', x, y: 1.2, z: y, life: .18, size0: 1.05, size1: 2.3, color: '#ffffff', color2: P.glow }, quality);
    this._addDecal({ kind: 'ring', x, y, radius0: .35, radius: 1.5, life: .36, color: P.glow });
    for (let i = 0; i < scaleN(6); i++) {
      const sp = yaw + (r() - .5) * 1.3, spd = 5.5 + r() * 5.5;
      this._addParticle({
        kind: 'debris', x, y: 1.15, z: y,
        vx: Math.cos(sp) * spd, vy: 1.8 + r() * 3.2, vz: Math.sin(sp) * spd,
        gravity: 11, life: .32 + r() * .14, size0: .24, size1: .07, color: P.hot, color2: P.glow,
      }, quality);
    }

    // 2. Twelve grey-white stone chunks spraying conically along arrow direction ("白羽没石")
    for (let i = 0; i < 12; i++) {
      const sp = yaw + (r() - .5) * 1.05, spd = 4.8 + r() * 6.2;
      this._addParticle({
        kind: 'stone', x, y: 1.05 + (r() - .5) * .35, z: y,
        vx: Math.cos(sp) * spd, vy: 2.4 + r() * 4.2, vz: Math.sin(sp) * spd,
        gravity: 13.5, life: .48 + r() * .22, size0: .3, size1: .2,
        color: P.stone, color2: P.stoneDark,
      }, quality);
    }

    // 3. Three stone-dust clouds + three drifting white feathers
    for (let i = 0; i < 3; i++) {
      const sp = yaw + (r() - .5) * 1.2, spd = 2.0 + r() * 2.4;
      this._addParticle({
        kind: 'dust', x, y: .6 + r() * .4, z: y,
        vx: Math.cos(sp) * spd, vy: .8 + r() * 1.1, vz: Math.sin(sp) * spd,
        life: .62, size0: .75, size1: 1.6, color: P.stone, color2: P.stoneDark,
      }, quality);
    }
    for (let i = 0; i < 3; i++) {
      const a = r() * TAU, spd = 1.6 + r() * 2.0;
      this._addParticle({
        kind: 'plume', x, y: 1.2, z: y,
        vx: Math.cos(a) * spd, vy: 1.8 + r() * 1.4, vz: Math.sin(a) * spd,
        gravity: 2.0, life: .95, size0: .42, size1: .32, rot: r() * TAU, color: P.plume, color2: P.hot,
      }, quality);
    }
  }

  _spawnMarksmanS2Cast(fx, quality, scaleN) {
    this.stats.marksmanS2Rolls++;
    const P = VFX_PALETTES.marksman;
    const r = makeRng((fx.id * 853 + 7) >>> 0);
    const sx = fx.startX ?? fx.x, sy = fx.startY ?? fx.y;
    const ex = fx.toX ?? fx.x, ey = fx.toY ?? fx.y;
    const dist = Math.hypot(ex - sx, ey - sy);
    const yaw = dist > .01 ? Math.atan2(ey - sy, ex - sx) : (fx.facing || 0);
    const dx = Math.cos(yaw), dy = Math.sin(yaw);
    const dur = clamp(dist / (fx.dashSpeed || 26), .12, .3);

    // 1. Takeoff 4 light dust + 5 reverse-kicked grass blades
    for (let i = 0; i < 4; i++) {
      const spd = 2.2 + r() * 2.4;
      this._addParticle({
        kind: 'dust', x: sx + (r() - .5) * .6, y: .2, z: sy + (r() - .5) * .6,
        vx: -dx * spd + (r() - .5) * 1.6, vy: .6 + r() * .9, vz: -dy * spd + (r() - .5) * 1.6,
        life: .48 + r() * .16, size0: .55, size1: 1.15, color: P.dust, color2: P.stoneDark,
      }, quality);
    }
    for (let i = 0; i < 5; i++) {
      const spd = 2.8 + r() * 3.0;
      this._addParticle({
        kind: 'grass', x: sx + (r() - .5) * .5, y: .22, z: sy + (r() - .5) * .5,
        vx: -dx * spd + (r() - .5) * 2.2, vy: 1.8 + r() * 1.8, vz: -dy * spd + (r() - .5) * 2.2,
        gravity: 7.5, life: .5 + r() * .18, size0: .32, size1: .22, rot: r() * TAU, color: P.grass, color2: P.glow,
      }, quality);
    }

    // 2. Ground cyan swift sweep streak (life 0.4s)
    this._addDecal({
      kind: 'streak', x: (sx + ex) * .5, y: (sy + ey) * .5,
      length: Math.max(1.8, dist), width: 1.0, rot: yaw, life: .4, color: P.glow, under: P.dark,
    });

    // 3. Dual lightweight ribbons following Li Guang during _roll: white + thin bright cyan
    this._addRibbon({ kind: 'plume', x0: sx, y0: .9, z0: sy, x1: sx, y1: .9, z1: sy, followId: fx.unitId, width: .55, life: dur + .2, color: P.plume, color2: P.hot });
    this._addRibbon({ kind: 'thin', x0: sx, y0: 1.15, z0: sy, x1: sx, y1: 1.15, z1: sy, followId: fx.unitId, width: .24, life: dur + .18, color: P.hot, color2: P.glow });
  }

  _spawnMarksmanS2Land(fx, quality) {
    this.stats.marksmanS2Lands++;
    const P = VFX_PALETTES.marksman;
    const r = makeRng((fx.id * 877 + 19) >>> 0);
    // Landing 2 light dust + 2 drifting white feathers + bowstring-ready flash & cyan-gold ring
    for (let i = 0; i < 2; i++) {
      const a = r() * TAU, spd = 1.5 + r() * 1.6;
      this._addParticle({
        kind: 'dust', x: fx.x, y: .2, z: fx.y,
        vx: Math.cos(a) * spd, vy: .6 + r() * .7, vz: Math.sin(a) * spd,
        life: .46, size0: .5, size1: 1.0, color: P.dust, color2: P.stoneDark,
      }, quality);
    }
    for (let i = 0; i < 2; i++) {
      const a = r() * TAU, spd = 1.4 + r() * 1.6;
      this._addParticle({
        kind: 'plume', x: fx.x, y: .95, z: fx.y,
        vx: Math.cos(a) * spd, vy: 1.4 + r() * 1.2, vz: Math.sin(a) * spd,
        gravity: 2.0, life: .85, size0: .38, size1: .28, rot: r() * TAU, color: P.plume, color2: P.hot,
      }, quality);
    }
    this._addParticle({ kind: 'flash', x: fx.x, y: 1.25, z: fx.y, life: .16, size0: .7, size1: 1.55, color: '#ffffff', color2: P.accent }, quality);
    this._addDecal({ kind: 'ring', x: fx.x, y: fx.y, radius0: .35, radius: 1.45, life: .34, color: P.hot });
  }

  _spawnMarksmanUltCast(fx, quality, scaleN) {
    this.stats.marksmanUltCasts++;
    const P = VFX_PALETTES.marksman;
    const r = makeRng((fx.id * 907 + 23) >>> 0);
    const yaw = fx.facing || 0;

    // 1. Twelve white-feathered cyan arrows staggered shooting straight up from above head (vy 26..36)
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * TAU + (r() - .5) * .35, rad = .25 + r() * .75;
      this._addShape({
        kind: 'skyArrow',
        x: fx.x + Math.cos(a) * rad, y: 1.8 + r() * .4, z: fx.y + Math.sin(a) * rad,
        vx: Math.cos(a) * 1.1, vy: 26 + r() * 10, vz: Math.sin(a) * 1.1,
        yaw: a, scale: 1.15, life: .34, delay: i * .014,
        color: P.plume, color2: P.glow, hot: P.hot,
      });
    }

    // 2. Skyward cyan pillar (height 9) + tilted upward bowstring light arc
    this._addShape({
      kind: 'pillar', followId: fx.unitId, offX: 0, offZ: 0, baseY: 0,
      x: fx.x, y: 0, z: fx.y, radius0: .46, radius1: .18, height: 9.0, life: .5,
      color: P.hot, color2: P.glow,
    });
    this._addShape({
      kind: 'bowArc', x: fx.x, y: 1.85, z: fx.y, yaw, upward: true,
      scale0: 1.4, scale1: 1.9, life: .3, color: P.hot, color2: P.accent,
    });

    // 3. Expanding cyan ring under feet + 5 white feathers + 5 grass blades + flash
    const vent = this.attachPoint(fx, ['vent', 'muzzle'], { x: fx.x, y: fx.y, facing: yaw, radius: fx.radius });
    this._addDecal({ kind: 'ring', x: fx.x, y: fx.y, radius0: .45, radius: 2.4, life: .42, color: P.glow });
    this._addParticle({ kind: 'flash', x: vent.x, y: vent.y, z: vent.z, life: .2, size0: 1.1, size1: 2.3, color: '#ffffff', color2: P.hot }, quality);
    for (let i = 0; i < 5; i++) {
      const a = r() * TAU, spd = 1.6 + r() * 2.0;
      this._addParticle({
        kind: 'plume', x: fx.x, y: 1.3, z: fx.y,
        vx: Math.cos(a) * spd, vy: 2.0 + r() * 1.8, vz: Math.sin(a) * spd,
        gravity: 2.0, life: .95, size0: .4, size1: .3, rot: r() * TAU, color: P.plume, color2: P.hot,
      }, quality);
    }
    for (let i = 0; i < scaleN(5); i++) {
      const a = r() * TAU, spd = 2.2 + r() * 2.5;
      this._addParticle({
        kind: 'grass', x: fx.x, y: .25, z: fx.y,
        vx: Math.cos(a) * spd, vy: 2.2 + r() * 1.8, vz: Math.sin(a) * spd,
        gravity: 8, life: .55, size0: .34, size1: .22, rot: r() * TAU, color: P.grass, color2: P.glow,
      }, quality);
    }
  }

  _spawnMarksmanUltWave(fx, quality) {
    this.stats.marksmanUltWaves++;
    const P = VFX_PALETTES.marksman;
    const radius = fx.radius || 5;
    const r = makeRng((fx.id * 941 + (fx.wave || 0) * 89 + 17) >>> 0);
    // Real slant direction from caster to zone center
    const sdx = fx.x - (fx.startX ?? fx.x - 4), sdz = fx.y - (fx.startY ?? fx.y);
    const slen = Math.hypot(sdx, sdz) || 1;
    const sxDir = sdx / slen, szDir = sdz / slen;

    // Outer ring pulse synchronized with each 0.5s volley
    this._addDecal({ kind: 'ring', x: fx.x, y: fx.y, radius0: radius * .82, radius: radius * 1.04, life: .36, color: P.hot });

    // 16 staggered arrows slamming down over 0.3s
    const count = 16;
    for (let i = 0; i < count; i++) {
      const a = r() * TAU, rad = radius * Math.sqrt(r()) * .92;
      const tx = fx.x + Math.cos(a) * rad, tz = fx.y + Math.sin(a) * rad;
      const stagger = (i / count) * .3 + r() * .018;
      this.stats.marksmanUltVolleyArrows++;
      this.stats.lastArrowLandings.push({ x: tx, y: tz, wave: fx.wave ?? 0 });
      if (this.stats.lastArrowLandings.length > 120) this.stats.lastArrowLandings.shift();
      this._spawnRainArrow(tx, tz, sxDir, szDir, stagger, i % 2 === 0, r, quality, i % 4 === 0);
    }
  }

  _spawnRainArrow(tx, tz, sxDir, szDir, delay, useGrass, r, quality, impact = false) {
    const P = VFX_PALETTES.marksman;
    const startY = 10.0;
    const slantDist = 3.2;
    const ox = -sxDir * slantDist, oz = -szDir * slantDist;
    const fallTime = .16;
    const vx = -ox / fallTime, vy = -(startY - .15) / fallTime, vz = -oz / fallTime;
    const yaw = Math.atan2(vz, vx);

    this._addShape({
      kind: 'rainArrow',
      x: tx + ox, y: startY, z: tz + oz,
      vx, vy, vz, yaw, scale: 1.25, life: fallTime, delay,
      color: P.plume, color2: P.glow, hot: P.hot,
    });

    this._after(delay + fallTime, () => {
      if (impact) {
        this._addDecal({ kind: 'ring', x: tx, y: tz, radius0: .2, radius: .95, life: .25, color: P.glow });
        this._addParticle({ kind: 'flash', x: tx, y: .32, z: tz, life: .14, size0: .52, size1: 1.18, color: P.hot, color2: P.glow }, quality);
      }
      // Touchdown dust + alternating grass or white-cyan chips
      this._addParticle({
        kind: 'dust', x: tx, y: .16, z: tz,
        vx: (r() - .5) * 1.2, vy: .7 + r() * .7, vz: (r() - .5) * 1.2,
        life: .38, size0: .42, size1: .88, color: P.dust, color2: P.stoneDark,
      }, quality);
      if (useGrass) {
        this._addParticle({
          kind: 'grass', x: tx, y: .18, z: tz,
          vx: (r() - .5) * 2.6, vy: 1.8 + r() * 1.5, vz: (r() - .5) * 2.6,
          gravity: 8, life: .44, size0: .3, size1: .2, rot: r() * TAU, color: P.grass, color2: P.glow,
        }, quality);
      } else {
        this._addParticle({
          kind: 'debris', x: tx, y: .2, z: tz,
          vx: (r() - .5) * 3.0, vy: 2.0 + r() * 1.8, vz: (r() - .5) * 3.0,
          gravity: 10, life: .32, size0: .2, size1: .06, color: P.hot, color2: P.glow,
        }, quality);
      }
    });
  }

  // ---- Structured Event Consumption & Dedicated VFX (GAP-394~403) -----------

  _consumeEvents(world, quality, playerTeam, scaleN) {
    const events = world?.events;
    if (!Array.isArray(events) || !events.length) return;
    let maxId = this.seenEventId;
    for (const ev of events) {
      if (!ev || typeof ev !== 'object') continue;
      if (Number.isFinite(ev.id)) {
        if (ev.id <= this.seenEventId) continue;
        if (ev.id > maxId) maxId = ev.id;
      } else {
        if (this._seenEventObjs.has(ev)) continue;
        this._seenEventObjs.add(ev);
      }
      this._dispatchEvent(ev, world, quality, playerTeam, scaleN);
    }
    this.seenEventId = maxId;
    if (this._recentEventKeys.size > 48) {
      for (const [k, at] of this._recentEventKeys) {
        if (this.time - at > 3.0) this._recentEventKeys.delete(k);
      }
    }
  }

  /** Direct defensive trigger for a single structured gameplay event (testable & reusable). */
  triggerEvent(ev, world = this.world, quality = 'high', playerTeam = 'blue') {
    const lowQ = quality === 'low';
    const scaleN = n => Math.max(1, Math.round(lowQ ? n * .55 : n));
    return this._dispatchEvent(ev, world, quality, playerTeam, scaleN);
  }

  _dispatchEvent(ev, world, quality, playerTeam, scaleN) {
    const spec = normalizeVfxEvent(ev, world);
    if (!spec) return false;
    if (spec.dedupeKey) {
      const prevAt = this._recentEventKeys.get(spec.dedupeKey);
      if (prevAt != null && (this.time - prevAt) < (spec.dedupeWindow ?? .5)) return false;
      this._recentEventKeys.set(spec.dedupeKey, this.time);
    }
    this._eventSeq = (this._eventSeq || 0) + 1;
    const seed = (((Number.isFinite(ev.id) ? ev.id : this._eventSeq) * 2654435761 + this._eventSeq * 97) >>> 0) || 1337;
    if (spec.kind === 'monster_slain') this._spawnMonsterSlain(spec, world, seed, quality, scaleN);
    else if (spec.kind === 'buff_gain') this._spawnBuffGain(spec, seed, quality, scaleN);
    else if (spec.kind === 'epicSlain') this._spawnEpicSlain(spec, world, seed, quality, scaleN);
    else if (spec.kind === 'tower_destroyed') this._spawnTowerDestroyed(spec, seed, quality, scaleN);
    else if (spec.kind === 'core_destroyed') this._spawnCoreDestroyed(spec, seed, quality, scaleN);
    else return false;
    return true;
  }

  _spawnMonsterSlain(spec, world, seed, quality, scaleN) {
    this.stats.monsterSlain++;
    const P = VFX_EVENT_PALETTES.monster[spec.variant] || VFX_EVENT_PALETTES.monster.default;
    const r = makeRng(seed);
    const { x, y, radius } = spec;

    // 1. Ground dissipation ring + swirling spirit release
    this._addDecal({
      kind: 'ring', x, y, radius0: radius * .35, radius: radius * 2.1, life: .52, color: P.glow,
      tag: 'monster_slain_ring', variant: spec.variant,
    });
    this._addDecal({
      kind: 'swirl', x, y, radius: radius * 1.45, life: .6, spin: 4.5, color: P.glow, under: P.deep,
      tag: 'monster_slain_swirl', variant: spec.variant,
    });

    // 2. Rising spirit pillar + core burst flash
    this._addShape({
      kind: 'pillar', x, y: 0, z: y,
      radius0: Math.max(.26, radius * .32), radius1: .08, height: 2.2 + radius * .9, life: .46,
      color: P.hot, color2: P.glow, tag: 'monster_slain_pillar', variant: spec.variant,
    });
    this._addParticle({
      kind: 'flash', x, y: .75 + radius * .35, z: y,
      life: .2, size0: .75 + radius * .35, size1: 1.65 + radius * .55,
      color: P.hot, color2: P.glow, tag: 'monster_slain_flash',
    }, quality);

    // 3. Rising essence motes & ground settling dust
    const moteCount = scaleN(10);
    for (let i = 0; i < moteCount; i++) {
      const a = (i / moteCount) * TAU + r() * .4, spd = 1.2 + r() * 2.0;
      this._addParticle({
        kind: 'mote', x: x + Math.cos(a) * radius * .35, y: .45 + r() * .65, z: y + Math.sin(a) * radius * .35,
        vx: Math.cos(a) * spd, vy: 2.0 + r() * 2.4, vz: Math.sin(a) * spd,
        life: .48 + r() * .26, size0: .26, size1: .06, color: P.hot, color2: P.glow,
        tag: 'monster_slain_mote',
      }, quality);
    }
    const dustCount = scaleN(5);
    for (let i = 0; i < dustCount; i++) {
      const a = r() * TAU, spd = 1.4 + r() * 1.6;
      this._addParticle({
        kind: 'dust', x: x + Math.cos(a) * radius * .4, y: .18, z: y + Math.sin(a) * radius * .4,
        vx: Math.cos(a) * spd, vy: .45 + r() * .55, vz: Math.sin(a) * spd,
        life: .52 + r() * .2, size0: .55, size1: 1.15, color: P.dust, color2: P.dustDark,
        tag: 'monster_slain_dust',
      }, quality);
    }

    // 4. Optional soul-essence tether ribbon toward nearby killer
    const killer = spec.killerId != null ? world?.entities?.find(e => e && e.id === spec.killerId && e.alive) : null;
    if (killer && Number.isFinite(killer.x) && Number.isFinite(killer.y)) {
      const dist = Math.hypot(killer.x - x, killer.y - y);
      if (dist > .4 && dist <= 18) {
        this._addRibbon({
          kind: 'glow', x0: x, y0: .9, z0: y, x1: killer.x, y1: 1.05, z1: killer.y,
          followId: killer.id, h1: 1.05, width: .28, life: .36, color: P.glow,
          tag: 'monster_slain_tether',
        });
      }
    }
  }

  _spawnBuffGain(spec, seed, quality, scaleN) {
    this.stats.buffGains++;
    const P = VFX_EVENT_PALETTES.buff[spec.buffType] || VFX_EVENT_PALETTES.buff.generic;
    const r = makeRng(seed);
    const { x, y, followId, buffType } = spec;
    const spinDir = buffType === 'blue' ? -1 : 1;

    // 1. Expanding aura ring + rotating rune swirl under recipient
    this._addDecal({
      kind: 'ring', x, y, followId, radius0: .45, radius: 2.25, life: .62, color: P.glow,
      tag: 'buff_gain_ring', buffType,
    });
    this._addDecal({
      kind: 'swirl', x, y, followId, radius: 1.75, life: .85, spin: 4.5 * spinDir, color: P.glow, under: P.deep,
      tag: 'buff_gain_swirl', buffType,
    });

    // 2. Ascension light pillar + dual staggered halo hoops following recipient
    this._addShape({
      kind: 'pillar', followId, offX: 0, offZ: 0, baseY: 0,
      x, y: 0, z: y, radius0: .55, radius1: .16, height: 3.8, life: .65,
      color: P.hot, color2: P.glow, tag: 'buff_gain_pillar', buffType,
    });
    this._addShape({
      kind: 'hoop', followId, offX: 0, offZ: 0, baseY: .55,
      x, y: .55, z: y, scale0: .55, scale1: 1.65, life: .48, color: P.glow,
      tag: 'buff_gain_hoop', buffType,
    });
    this._addShape({
      kind: 'hoop', followId, offX: 0, offZ: 0, baseY: 1.35, delay: .12,
      x, y: 1.35, z: y, scale0: .45, scale1: 1.5, life: .46, color: P.accent,
      tag: 'buff_gain_hoop', buffType,
    });

    // 3. Center glint + inward-spiraling rising motes
    this._addParticle({
      kind: 'glint', x, y: 1.4, z: y, life: .36, size0: .7, size1: 1.85,
      color: P.hot, color2: P.glow, tag: 'buff_gain_glint',
    }, quality);
    const moteCount = scaleN(12);
    for (let i = 0; i < moteCount; i++) {
      const ang = (i / moteCount) * TAU + r() * .3;
      const r0 = 1.45 + r() * .35, r1 = .45 + r() * .25;
      this._addParticle({
        kind: 'mote', orbit: true, centerId: followId, cx: x, cz: y,
        x: x + Math.cos(ang) * r0, y: .25 + r() * .4, z: y + Math.sin(ang) * r0,
        r0, r1, ang, angVel: 6.5 * spinDir, vy: 2.2 + r() * 1.1,
        life: .62 + r() * .22, size0: .26, size1: .06, color: P.hot, color2: P.glow,
        tag: 'buff_gain_mote', buffType,
      }, quality);
    }
  }

  _spawnEpicSlain(spec, world, seed, quality, scaleN) {
    this.stats.epicSlain++;
    const P = VFX_EVENT_PALETTES.epic[spec.variant] || VFX_EVENT_PALETTES.epic.abyss_drake;
    const r = makeRng(seed);
    const { x, y, variant, team } = spec;

    // Stage 1 (t=0): Grand celestial detonation at epic pit
    this._addDecal({
      kind: 'cracks', x, y, radius: 4.8, life: 1.5, rot: r() * TAU, color: P.glow, under: P.under,
      tag: 'epic_slain_cracks', variant,
    });
    this._addDecal({
      kind: 'ring', x, y, radius0: 1.0, radius: 7.5, life: .85, color: P.glow,
      tag: 'epic_slain_ring', variant,
    });
    this._addShape({
      kind: 'pillar', x, y: 0, z: y, radius0: 1.4, radius1: .35, height: 14.0, life: 1.1,
      color: P.hot, color2: P.glow, tag: 'epic_slain_pillar', variant,
    });
    this._addShape({
      kind: 'hoop', x, y: 1.2, z: y, scale0: 1.0, scale1: 5.8, life: .75, color: P.hot,
      tag: 'epic_slain_hoop', variant,
    });
    this._addParticle({
      kind: 'flash', x, y: 1.8, z: y, life: .32, size0: 2.2, size1: 4.8,
      color: '#ffffff', color2: P.glow, tag: 'epic_slain_flash',
    }, quality);
    this._addParticle({
      kind: 'glint', x, y: 2.0, z: y, life: .45, size0: 1.5, size1: 3.6,
      color: P.hot, color2: P.accent, tag: 'epic_slain_glint',
    }, quality);

    const streakCount = scaleN(14);
    for (let i = 0; i < streakCount; i++) {
      const a = (i / streakCount) * TAU + (r() - .5) * .25, spd = 7.5 + r() * 5.5;
      this._addParticle({
        kind: 'streak', x, y: 1.4 + r() * .8, z: y,
        vx: Math.cos(a) * spd, vy: 2.8 + r() * 4.2, vz: Math.sin(a) * spd,
        life: .34 + r() * .16, size0: .32, size1: .08, color: i % 2 === 0 ? P.hot : P.glow, color2: P.deep,
        tag: 'epic_slain_streak',
      }, quality);
    }

    const moteCount = scaleN(18);
    for (let i = 0; i < moteCount; i++) {
      const ang = (i / moteCount) * TAU + r() * .3, r0 = 1.1 + r() * 1.2, r1 = 3.6 + r() * 1.8;
      this._addParticle({
        kind: 'mote', orbit: true, cx: x, cz: y,
        x: x + Math.cos(ang) * r0, y: .4 + r() * 1.2, z: y + Math.sin(ang) * r0,
        r0, r1, ang, angVel: 5.2, vy: 2.4 + r() * 2.0,
        life: .85 + r() * .35, size0: .32, size1: .08, color: P.hot, color2: P.glow,
        tag: 'epic_slain_mote',
      }, quality);
    }

    // Team-wide blessing pulse on alive slaying teammates + local tether to killer
    if (team === 'blue' || team === 'red') {
      for (const h of world?.entities || []) {
        if (!h || h.type !== 'hero' || !h.alive || h.team !== team) continue;
        if (!Number.isFinite(h.x) || !Number.isFinite(h.y)) continue;
        this._addDecal({
          kind: 'ring', x: h.x, y: h.y, followId: h.id, radius0: .4, radius: 1.9, life: .55, color: P.hot,
          tag: 'epic_slain_blessing', variant,
        });
        if (h.id === spec.killerId) {
          const dist = Math.hypot(h.x - x, h.y - y);
          if (dist > .5 && dist <= 24) {
            this._addRibbon({
              kind: 'glow', x0: x, y0: 1.6, z0: y, x1: h.x, y1: 1.2, z1: h.y,
              followId: h.id, h1: 1.2, width: .42, life: .48, color: P.hot,
              tag: 'epic_slain_tether',
            });
          }
        }
      }
    }

    // Stage 2 (t=0.22s): Secondary shockwave ripple + elevated hoop + embers
    this._after(.22, () => {
      this._addDecal({
        kind: 'ripple', x, y, radius0: 1.6, radius: 9.2, life: .95, color: P.accent,
        tag: 'epic_slain_aftershock', variant,
      });
      this._addShape({
        kind: 'hoop', x, y: 2.6, z: y, scale0: 1.4, scale1: 6.4, life: .7, color: P.glow,
        tag: 'epic_slain_hoop', variant,
      });
      const emberCount = scaleN(10);
      for (let i = 0; i < emberCount; i++) {
        const a = r() * TAU, spd = 3.2 + r() * 4.5;
        this._addParticle({
          kind: 'ember', x, y: 2.2 + r() * 1.4, z: y,
          vx: Math.cos(a) * spd, vy: 3.5 + r() * 3.5, vz: Math.sin(a) * spd,
          gravity: 6.5, life: .65 + r() * .3, size0: .3, size1: .07, color: P.hot, color2: P.deep,
          tag: 'epic_slain_ember',
        }, quality);
      }
    });
  }

  _spawnTowerDestroyed(spec, seed, quality, scaleN) {
    this.stats.towerDestroyed++;
    const P = VFX_EVENT_PALETTES.tower[spec.towerTeam] || VFX_EVENT_PALETTES.tower.red;
    const r = makeRng(seed);
    const { x, y, towerTeam } = spec;

    // Stage 1 (t=0): Spire energy blast + masonry collapse
    this._addDecal({
      kind: 'cracks', x, y, radius: 4.4, life: 1.8, rot: r() * TAU, color: P.glow, under: P.under,
      tag: 'tower_destroyed_cracks', towerTeam,
    });
    this._addDecal({
      kind: 'ring', x, y, radius0: 1.1, radius: 6.2, life: .75, color: P.glow,
      tag: 'tower_destroyed_ring', towerTeam,
    });
    this._addShape({
      kind: 'pillar', x, y: 0, z: y, radius0: 1.15, radius1: .25, height: 8.5, life: .72,
      color: P.hot, color2: P.glow, tag: 'tower_destroyed_pillar', towerTeam,
    });
    this._addShape({
      kind: 'hoop', x, y: 1.6, z: y, scale0: .9, scale1: 4.8, life: .58, color: P.hot,
      tag: 'tower_destroyed_hoop', towerTeam,
    });
    this._addParticle({
      kind: 'flash', x, y: 2.8, z: y, life: .28, size0: 1.8, size1: 4.0,
      color: '#ffffff', color2: P.glow, tag: 'tower_destroyed_flash',
    }, quality);

    const debrisCount = scaleN(16);
    for (let i = 0; i < debrisCount; i++) {
      const a = (i / debrisCount) * TAU + (r() - .5) * .35, spd = 2.6 + r() * 4.8;
      this._addParticle({
        kind: i % 2 === 0 ? 'stone' : 'debris',
        x: x + Math.cos(a) * (.4 + r() * .9), y: 1.0 + r() * 3.5, z: y + Math.sin(a) * (.4 + r() * .9),
        vx: Math.cos(a) * spd, vy: 3.5 + r() * 4.0, vz: Math.sin(a) * spd,
        gravity: 13.5, life: .82 + r() * .38, size0: .42 + r() * .24, size1: .28,
        color: i % 3 === 0 ? P.stoneDark : P.stone, color2: P.stoneDark,
        tag: 'tower_destroyed_debris',
      }, quality);
    }

    const dustCount = scaleN(12);
    for (let i = 0; i < dustCount; i++) {
      const a = r() * TAU, rad = .6 + r() * 1.4, spd = 1.8 + r() * 2.4;
      this._addParticle({
        kind: 'dust', x: x + Math.cos(a) * rad, y: .3 + r() * 1.1, z: y + Math.sin(a) * rad,
        vx: Math.cos(a) * spd, vy: .7 + r() * 1.0, vz: Math.sin(a) * spd,
        life: 1.0 + r() * .45, size0: 1.0, size1: 2.4, color: P.dust, color2: P.dustDark,
        tag: 'tower_destroyed_dust',
      }, quality);
    }

    const sparkCount = scaleN(10);
    for (let i = 0; i < sparkCount; i++) {
      const a = r() * TAU, spd = 3.5 + r() * 4.5;
      this._addParticle({
        kind: 'ember', x, y: 2.2 + r() * 2.0, z: y,
        vx: Math.cos(a) * spd, vy: 2.8 + r() * 3.2, vz: Math.sin(a) * spd,
        gravity: 7.0, life: .48 + r() * .28, size0: .28, size1: .06, color: P.hot, color2: P.deep,
        tag: 'tower_destroyed_spark',
      }, quality);
    }

    // Stage 2 (t=0.28s): Secondary collapse wave & settling rubble
    this._after(.28, () => {
      this._addDecal({
        kind: 'ripple', x, y, radius0: 1.8, radius: 5.6, life: .68, color: P.glow,
        tag: 'tower_destroyed_aftershock', towerTeam,
      });
      const settleDust = scaleN(8);
      for (let i = 0; i < settleDust; i++) {
        const a = r() * TAU, spd = 2.0 + r() * 2.2;
        this._addParticle({
          kind: 'dust', x: x + Math.cos(a) * 1.0, y: .25, z: y + Math.sin(a) * 1.0,
          vx: Math.cos(a) * spd, vy: .55 + r() * .7, vz: Math.sin(a) * spd,
          life: .95 + r() * .35, size0: 1.1, size1: 2.5, color: P.dust, color2: P.dustDark,
          tag: 'tower_destroyed_rubble',
        }, quality);
      }
      const settleRock = scaleN(6);
      for (let i = 0; i < settleRock; i++) {
        const a = r() * TAU, spd = 1.8 + r() * 3.0;
        this._addParticle({
          kind: 'rock', x: x + Math.cos(a) * .7, y: 1.2 + r() * 1.2, z: y + Math.sin(a) * .7,
          vx: Math.cos(a) * spd, vy: 2.4 + r() * 2.4, vz: Math.sin(a) * spd,
          gravity: 12.0, life: .75 + r() * .3, size0: .36, size1: .24, color: P.stone, color2: P.stoneDark,
          tag: 'tower_destroyed_rubble',
        }, quality);
      }
    });
  }

  _spawnCoreDestroyed(spec, seed, quality, scaleN) {
    this.stats.coreDestroyed++;
    const P = VFX_EVENT_PALETTES.core[spec.coreTeam] || VFX_EVENT_PALETTES.core.red;
    const r = makeRng(seed);
    const { x, y, coreTeam } = spec;

    // Stage 1 (t=0): Climatic crystal fracture & nexus sky-beam
    this._addDecal({
      kind: 'cracks', x, y, radius: 7.5, life: 2.6, rot: r() * TAU, color: P.glow, under: P.under,
      tag: 'core_destroyed_cracks', coreTeam,
    });
    this._addDecal({
      kind: 'ring', x, y, radius0: 1.5, radius: 10.5, life: 1.0, color: P.glow,
      tag: 'core_destroyed_ring', coreTeam,
    });
    this._addShape({
      kind: 'pillar', x, y: 0, z: y, radius0: 2.1, radius1: .45, height: 18.0, life: 1.45,
      color: P.hot, color2: P.glow, tag: 'core_destroyed_pillar', coreTeam,
    });
    this._addShape({
      kind: 'hoop', x, y: 1.5, z: y, scale0: 1.2, scale1: 7.5, life: .95, color: P.glow,
      tag: 'core_destroyed_hoop', coreTeam,
    });
    this._addShape({
      kind: 'hoop', x, y: 3.4, z: y, vertical: true, yaw: r() * TAU, scale0: 1.2, scale1: 6.5, life: .88, color: P.accent,
      tag: 'core_destroyed_hoop', coreTeam,
    });
    this._addParticle({
      kind: 'flash', x, y: 3.4, z: y, life: .42, size0: 2.6, size1: 5.8,
      color: '#ffffff', color2: P.glow, tag: 'core_destroyed_flash',
    }, quality);
    this._addParticle({
      kind: 'glint', x, y: 3.6, z: y, life: .55, size0: 1.9, size1: 4.5,
      color: P.accent, color2: P.glow, tag: 'core_destroyed_glint',
    }, quality);

    const streakCount = scaleN(18);
    for (let i = 0; i < streakCount; i++) {
      const a = (i / streakCount) * TAU + (r() - .5) * .2, spd = 9.0 + r() * 7.0;
      this._addParticle({
        kind: 'streak', x, y: 2.2 + r() * 2.0, z: y,
        vx: Math.cos(a) * spd, vy: 3.2 + r() * 5.2, vz: Math.sin(a) * spd,
        life: .4 + r() * .2, size0: .36, size1: .09, color: i % 2 === 0 ? P.hot : P.glow, color2: P.deep,
        tag: 'core_destroyed_streak',
      }, quality);
    }

    const shardCount = scaleN(18);
    for (let i = 0; i < shardCount; i++) {
      const a = (i / shardCount) * TAU + (r() - .5) * .3, spd = 3.5 + r() * 6.0;
      this._addParticle({
        kind: 'debris', x: x + Math.cos(a) * (1.0 + r() * 1.2), y: 1.2 + r() * 4.0, z: y + Math.sin(a) * (1.0 + r() * 1.2),
        vx: Math.cos(a) * spd, vy: 4.5 + r() * 5.0, vz: Math.sin(a) * spd,
        gravity: 12.5, life: 1.05 + r() * .45, size0: .5 + r() * .28, size1: .28,
        color: i % 3 === 0 ? P.shardDark : P.shard, color2: P.deep,
        tag: 'core_destroyed_shard',
      }, quality);
    }

    // Stage 2 (t=0.30s): Secondary nexus shockwave + billowing smoke
    this._after(.30, () => {
      this._addDecal({
        kind: 'ripple', x, y, radius0: 2.2, radius: 13.0, life: 1.15, color: P.accent,
        tag: 'core_destroyed_wave', coreTeam,
      });
      this._addShape({
        kind: 'hoop', x, y: 4.0, z: y, scale0: 1.6, scale1: 9.0, life: .85, color: P.hot,
        tag: 'core_destroyed_hoop', coreTeam,
      });
      this._addParticle({
        kind: 'flash', x, y: 2.6, z: y, life: .34, size0: 2.0, size1: 4.6,
        color: P.hot, color2: P.accent, tag: 'core_destroyed_wave',
      }, quality);
      const dustCount = scaleN(14);
      for (let i = 0; i < dustCount; i++) {
        const a = r() * TAU, spd = 2.6 + r() * 3.4;
        this._addParticle({
          kind: 'dust', x: x + Math.cos(a) * 1.6, y: .4 + r() * 1.2, z: y + Math.sin(a) * 1.6,
          vx: Math.cos(a) * spd, vy: .9 + r() * 1.2, vz: Math.sin(a) * spd,
          life: 1.25 + r() * .45, size0: 1.35, size1: 3.1, color: P.dust, color2: P.dustDark,
          tag: 'core_destroyed_dust',
        }, quality);
      }
    });

    // Stage 3 (t=0.65s): Cascading crystal fallout finale
    this._after(.65, () => {
      this._addDecal({
        kind: 'ring', x, y, radius0: 3.0, radius: 14.5, life: 1.2, color: P.accent,
        tag: 'core_destroyed_finale', coreTeam,
      });
      const moteCount = scaleN(16);
      for (let i = 0; i < moteCount; i++) {
        const a = r() * TAU, rad = 1.0 + r() * 4.5;
        this._addParticle({
          kind: 'mote', x: x + Math.cos(a) * rad, y: .5 + r() * 2.5, z: y + Math.sin(a) * rad,
          vx: Math.cos(a) * (1.2 + r() * 1.6), vy: 2.2 + r() * 2.6, vz: Math.sin(a) * (1.2 + r() * 1.6),
          life: .95 + r() * .45, size0: .32, size1: .07, color: P.accent, color2: P.glow,
          tag: 'core_destroyed_fallout',
        }, quality);
      }
      const emberCount = scaleN(10);
      for (let i = 0; i < emberCount; i++) {
        const a = r() * TAU, spd = 2.5 + r() * 4.0;
        this._addParticle({
          kind: 'ember', x, y: 3.2 + r() * 2.0, z: y,
          vx: Math.cos(a) * spd, vy: 2.4 + r() * 2.8, vz: Math.sin(a) * spd,
          gravity: 5.5, life: .85 + r() * .35, size0: .28, size1: .06, color: P.glow, color2: P.deep,
          tag: 'core_destroyed_fallout',
        }, quality);
      }
    });
  }
}
