// Procedural hero-specific VFX engine shared by WebGL2 (render3d.js) and Canvas2D (render.js).
// Purely visual: interpolates dashes/leaps/projectiles and drives decals, 3D shapes, ribbons and particles
// without altering any simulation state, damage, timing, or hit detection.

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

/** Hero palettes aligned with reference color tiers (orig-ref ws.panyue @769776, ws.xingli @769925). */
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
export function prepareFloatingTexts(effects = []) {
  const raw = [];
  for (const fx of effects) {
    if (fx.kind !== 'text') continue;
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

export class VfxController {
  constructor() {
    this.world = null;
    this.seenFx = 0;
    this.time = 0;
    this.castCircles = []; // Legacy cast descriptors exposed by the 3D renderer.
    this.decals = [];
    this.shapes = [];
    this.particles = [];
    this.ribbons = [];
    this.motions = new Map(); // unitId -> { kind, startX, startY, toX, toY, age, dur, peakY, ... }
    this.shieldState = new Map(); // unitId -> { prevShield, active, angle }
    this.orbitShields = new Map(); // unitId -> { x, y, team, radius, age, plates: 3, angularSpeed: 1.1 }
    this.delayed = []; // scheduled render-side callbacks { at, fn }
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
      mageS1Waves: 0,
      magePassiveBursts: 0,
      mageS2Wells: 0,
      mageS2Bursts: 0,
      mageUltCasts: 0,
      mageUltWaves: 0,
      mageUltGeese: 0,
      lastGeeseLandings: [],
    };
  }

  reset(world) {
    this.world = world;
    this.seenFx = 0;
    this.time = 0;
    this.castCircles.length = 0;
    this.decals.length = 0;
    this.shapes.length = 0;
    this.particles.length = 0;
    this.ribbons.length = 0;
    this.motions.clear();
    this.shieldState.clear();
    this.orbitShields.clear();
    this.delayed.length = 0;
  }

  /** Return interpolated visual position { x, y, lift } for a unit during dash/leap. */
  visualPos(unit) {
    const m = this.motions.get(unit.id);
    if (!m) return { x: unit.x, y: unit.y, lift: 0, active: false };
    const t = clamp(m.age / Math.max(.001, m.dur), 0, 1);
    const ease = m.kind === 'leap' ? t : (1 - Math.pow(1 - t, 1.35));
    const lift = m.kind === 'leap' ? 4 * (m.peakY || 4.2) * t * (1 - t) : 0;
    return {
      x: lerp(m.startX, m.toX, ease),
      y: lerp(m.startY, m.toY, ease),
      lift,
      t,
      kind: m.kind,
      active: true,
    };
  }

  _cap(quality) {
    return quality === 'low' ? 200 : quality === 'medium' ? 320 : 440;
  }

  _addDecal(d) {
    if (this.decals.length >= 160) this.decals.shift();
    this.decals.push({ age: 0, rot: 0, alpha: 1, ...d });
  }

  _addShape(s) {
    if (this.shapes.length >= 180) this.shapes.shift();
    this.shapes.push({ age: 0, delay: 0, ...s });
  }

  _addRibbon(r) {
    if (this.ribbons.length >= 96) this.ribbons.shift();
    this.ribbons.push({ age: 0, ...r });
  }

  _addParticle(p, quality) {
    const cap = this._cap(quality);
    if (this.particles.length >= cap) {
      this.particles.splice(0, this.particles.length - cap + 1);
    }
    this.particles.push({ age: 0, delay: 0, vx: 0, vy: 0, vz: 0, gravity: 0, ...p });
  }

  _after(delay, fn) {
    if (delay <= 0) { fn(); return; }
    this.delayed.push({ at: this.time + delay, fn });
  }

  update(world, dt = 1 / 60, quality = 'high', playerTeam = 'blue') {
    if (!world) return;
    if (this.world !== world) this.reset(world);
    const step = Math.max(0, Number(dt) || 0);
    this.time += step;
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

    // 3. Advance render-side motions (Fan Kuai s1 dash, Fan Kuai ult leap)
    for (const [uid, m] of this.motions.entries()) {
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
      if (m.age >= m.dur) {
        if (!m.finished) {
          m.finished = true;
          m.onArrive?.();
        }
        this.motions.delete(uid);
      }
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
      }
    }

    // 6. Advance decals, shapes, ribbons, particles
    this.decals = this.decals.filter(d => {
      if (d.delay > 0) { d.delay -= step; return true; }
      d.age += step;
      if (d.followId != null) {
        const u = world.entities?.find(e => e.id === d.followId);
        if (u) { const vp = this.visualPos(u); d.x = vp.x; d.y = vp.y; }
      }
      return d.age < d.life;
    });

    this.shapes = this.shapes.filter(s => {
      if (s.delay > 0) { s.delay -= step; return true; }
      s.age += step;
      if (s.followId != null) {
        const u = world.entities?.find(e => e.id === s.followId);
        if (u) {
          const vp = this.visualPos(u);
          s.x = vp.x + (s.offX || 0);
          s.z = vp.y + (s.offZ || 0);
          s.y = (s.baseY ?? 0) + vp.lift;
        }
      } else {
        s.x += (s.vx || 0) * step;
        s.y += (s.vy || 0) * step;
        s.z += (s.vz || 0) * step;
        if (s.gravity) s.vy -= s.gravity * step;
      }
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
              this._spawnMageS1TargetHit(hp.x, hp.y, quality, scaleN);
            }
          }
        }
      }
      return s.age < s.life;
    });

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
      if (p.delay > 0) { p.delay -= step; return true; }
      p.age += step;
      p.x += p.vx * step;
      p.y += p.vy * step;
      p.z += p.vz * step;
      if (p.gravity) {
        p.vy -= p.gravity * step;
        if (p.y < .06) { p.y = .06; p.vy *= -.28; p.vx *= .7; p.vz *= .7; }
      }
      return p.age < p.life;
    });
  }

  _onEffect(fx, world, quality, playerTeam, scaleN) {
    // Generic hit layer (3 tiers: physical / magic / crit)
    if (fx.kind === 'hit') {
      this._spawnHit(fx, quality, scaleN);
      return;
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
        else if (fx.slot === 2) this._spawnTankUlt(fx, quality, playerTeam, scaleN);
      } else if (fx.heroId === 'mage') {
        if (fx.slot === 0) this._spawnMageS1Cast(fx, quality, scaleN);
        else if (fx.slot === 1) { /* handled by mage_s2_well ring */ }
        else if (fx.slot === 2) this._spawnMageUltCast(fx, quality, scaleN);
      }
      // Unimplemented heroes (fighter, marksman, assassin): intentionally no magic circle fallback.
      return;
    }

    // Specific VFX tags
    if (fx.vfx === 'tank_shield_break') {
      const st = this.shieldState.get(fx.unitId);
      if (st) st.shatteredAt = this.time;
      this._spawnTankShieldBreak(fx.x, fx.y, fx.unitId, quality, scaleN);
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
    } else if (fx.kind === 'ring' && fx.telegraph && fx.delay > 0) {
      // Generic delayed zone telegraph (e.g. Wang Zhaojun ult 0.5s pre-storm, or future delayed zones)
      this._spawnTelegraph(fx.x, fx.y, fx.radius || 4.5, fx.delay, fx.team !== playerTeam);
    }
  }

  // ---- Common Base: Telegraph & 3-Tier Hit VFX ------------------------------

  _spawnTelegraph(x, y, radius, dur, hostile) {
    this.stats.telegraphsSpawned++;
    this._addDecal({
      kind: 'telegraph',
      x, y,
      radius,
      life: dur,
      hostile,
      color: hostile ? VFX_PALETTES.common.teleEnemy : VFX_PALETTES.common.teleAlly,
    });
  }

  _spawnHit(fx, quality, scaleN) {
    const r = makeRng((fx.id * 419 + 7) >>> 0);
    const tier = fx.hitType || (fx.critical ? 'crit' : fx.dtype === 'magic' ? 'magic' : 'physical');
    const a = Number.isFinite(fx.dirAngle) ? fx.dirAngle : r() * TAU;
    const dx = Math.cos(a), dz = Math.sin(a);
    const big = fx.isHeroTarget !== false;

    if (tier === 'crit') {
      this.stats.hitsCrit++;
      // Diagonal crit slash beam + huge flash + large crescent + 12 shards + ground shock ring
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
      const n = scaleN(12);
      for (let i = 0; i < n; i++) {
        const sp = a + (r() - .5) * 1.9, spd = 5 + r() * 7;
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
      const n = scaleN(big ? 6 : 3);
      for (let i = 0; i < n; i++) {
        const sp = r() * TAU, spd = 2.4 + r() * 3.8;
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
    const n = scaleN(big ? 7 : 4);
    for (let i = 0; i < n; i++) {
      const sp = a + (r() - .5) * 1.4, spd = 4 + r() * 5.5;
      this._addParticle({
        kind: 'debris', x: fx.x, y: 1.0, z: fx.y,
        vx: Math.cos(sp) * spd, vy: 1.2 + r() * 3.2, vz: Math.sin(sp) * spd, gravity: 10,
        life: .22 + r() * .12, size0: .2, size1: .05, color: VFX_PALETTES.common.physWarm, color2: VFX_PALETTES.common.physDeep,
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
    const impactRadius = fx.impactRadius || 2.6;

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

    // Render-layer dash interpolation -> triggers impact burst upon arrival
    const spawnImpact = () => this._spawnTankS1Impact(ex, ey, yaw, impactRadius, fx.id, quality, scaleN);
    if (fx.unitId != null && dist > .2) {
      this.motions.set(fx.unitId, {
        kind: 'dash', heroId: 'tank', startX: sx, startY: sy, toX: ex, toY: ey,
        dirX: dx, dirY: dy, yaw, age: 0, dur, rng: r, emitAcc: 0, onArrive: spawnImpact,
      });
    } else {
      spawnImpact();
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

  _spawnTankUlt(fx, quality, playerTeam, scaleN) {
    this.stats.tankUltLeaps++;
    const P = VFX_PALETTES.tank;
    const r = makeRng((fx.id * 223 + 19) >>> 0);
    const sx = fx.startX ?? fx.x, sy = fx.startY ?? fx.y;
    const ex = fx.toX ?? fx.x, ey = fx.toY ?? fx.y;
    const radius = fx.radius || 4.5;
    const leapTime = fx.leapTime || .65;
    const zoneDur = fx.zoneDur || 3;
    const yaw = Math.hypot(ex - sx, ey - sy) > .01 ? Math.atan2(ey - sy, ex - sx) : (fx.facing || 0);

    // 1. Landing telegraph warning circle appears immediately (before landing!)
    this._spawnTelegraph(ex, ey, radius, leapTime, fx.team !== playerTeam);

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
    this._addRibbon({ kind: 'energy', x0: sx, y0: .9, z0: sy, x1: sx, y1: .9, z1: sy, followId: fx.unitId, width: 1.3, life: leapTime + .12, color: P.hot, color2: P.deep });
    this._addRibbon({ kind: 'dust', x0: sx, y0: .4, z0: sy, x1: sx, y1: .4, z1: sy, followId: fx.unitId, width: .5, life: leapTime * .65, color: P.dust, color2: P.dustDark });

    const spawnLand = () => this._spawnTankUltLand(ex, ey, yaw, radius, zoneDur, fx.id, quality, scaleN);
    if (fx.unitId != null) {
      this.motions.set(fx.unitId, {
        kind: 'leap', heroId: 'tank', startX: sx, startY: sy, toX: ex, toY: ey,
        yaw, peakY: 4.2, age: 0, dur: leapTime, rng: r, emitAcc: 0, onArrive: spawnLand,
      });
    } else {
      this._after(leapTime, spawnLand);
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

    // Moon-white flash + expanding vertical sonic hoop + dual moon-white arcs + 4 parallel golden strings + ground streak
    this._addParticle({ kind: 'flash', x: ox, y: 1.45, z: oz, life: .14, size0: .75, size1: 1.4, color: '#ffffff', color2: P.glow }, quality);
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
}
