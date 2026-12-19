import { RADAR_AXES, heroRadarValues } from "./portraits.js";
import { buildFieldUnit, fieldUnitScale, fieldUnitPose, standardPose, TEAM, fieldPartMatrix } from './models3d.js';
import { campTerrain, M, VERTEX_STRIDE } from './glkit.js';
import { MAP, HEROES } from './sim.js';
import { drawMinimap as drawSharedMinimap, relativeTeam } from './minimap.js';
import { VfxController, aimGeometry, prepareFloatingTexts, VFX_PALETTES, viewerEffectColor } from './vfx.js';
import { computeCameraLens, CAMERA_DISTANCE_PRESETS, CAMERA_ZOOM_SMOOTH_RATE, normalizeCameraDistance } from './render3d.js';

// Original, dependency-free 2.5D renderer. Ground coordinates match the simulation.
const DEPTH = Math.sin(46 * Math.PI / 180);
const HEIGHT = Math.cos(46 * Math.PI / 180);
const TAU = Math.PI * 2;
const SHAKE_DECAY = 2.4;
export const MAX_FRAME_DT = 0.1;
export const CAMERA_FOLLOW_OFFSET_Y = -1.65;
export function clampFrameDt(dt = 1 / 60) {
  const n = Number(dt);
  return Number.isNaN(n) ? 0 : Math.max(0, Math.min(MAX_FRAME_DT, n));
}
const PALETTE = {
  blue: { light: '#bcf6ff', main: '#43bded', dark: '#185d90', glow: '#7fe7ff', stone: '#ced6d8', trim: '#e5c577' },
  red: { light: '#ffcfaf', main: '#f17261', dark: '#9b3943', glow: '#ff9b73', stone: '#70636b', trim: '#deb07d' },
  neutral: { light: '#ffe7a6', main: '#d1b36f', dark: '#716748', glow: '#ffe29d', stone: '#a2a599', trim: '#d7c494' },
};
const HERO_STYLE = {
  tank: { cloth: '#7a4e30', light: '#7c8898', metal: '#d9a441', dark: '#343b46', hair: '#221c1c', skin: '#d9a67c', lacquer: '#1b181d', red: '#a8302a', steel: '#c9d2da' },
  fighter: { cloth: '#cc3a26', light: '#7c767a', metal: '#e2a13a', dark: '#2c2729', hair: '#7a2e1c', skin: '#d99e72', redDark: '#8a2018', redLight: '#e9613a', steel: '#c8ccd4', edge: '#ffb057', shaft: '#5a2c22', robe: '#9a6a3c' },
  mage: { cloth: '#aa2448', light: '#f3ede0', metal: '#f0c060', dark: '#701737', hair: '#1c1a22', skin: '#f6d5c2', fur: '#faf7f0', trim: '#2f5d7c', wood: '#e2c08a', woodDeep: '#7c4a26' },
  marksman: { cloth: '#2f6f78', light: '#e9e2cf', metal: '#c99a45', dark: '#1d4a52', hair: '#2a2a2e', hairHi: '#6a6a70', skin: '#d9a47e', cap: '#1c1b20', pheasant: '#a07242', pheasantTip: '#2a1c12', leather: '#8a6238', lacquer: '#3a2a22', bone: '#e8dcc0', silk: '#b0342a', jade: '#e6efe0' },
  assassin: { cloth: '#242030', light: '#ece8de', metal: '#9fc2c8', dark: '#18141f', hair: '#18161c', skin: '#e2b690', sash: '#4a3a78', ink: '#1a1626', tube: '#5a2a1e', bronze: '#a8843c', edge: '#d8f4f2', plain: '#b8bcc4' },
};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smoothstep = (near, far, value) => {
  const t = clamp((value - near) / (far - near), 0, 1);
  return t * t * (3 - 2 * t);
};
const point = p => Array.isArray(p) ? { x: p[0], y: p[1] } : { x: Number(p.x ?? p.cx ?? 0), y: Number(p.y ?? p.z ?? p.cy ?? 0) };
const hash = value => { let n = 2166136261; for (const c of String(value)) { n ^= c.charCodeAt(0); n = Math.imul(n, 16777619); } return n >>> 0; };
const random = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let n = Math.imul(seed ^ seed >>> 15, 1 | seed); n = n + Math.imul(n ^ n >>> 7, 61 | n) ^ n; return ((n ^ n >>> 14) >>> 0) / 4294967296; };
const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
function polygon(ctx, pts, fill, stroke, width = .04) {
  if (!pts.length) return;
  ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath(); if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.stroke(); }
}
function line(ctx, pts, color, width, closed = false) {
  if (!pts.length) return;
  ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  if (closed) ctx.closePath(); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke();
}
function ellipse(ctx, x, y, rx, ry, fill, stroke, width = .04) {
  ctx.beginPath(); ctx.ellipse(x, y, Math.max(.001, rx), Math.max(.001, ry), 0, 0, TAU);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.stroke(); }
}
function unitShadow(ctx, rx, ry, lift, opacity) {
  const height = Math.max(0, lift);
  const scale = 1 / (1 + height * .35);
  const offset = rx * .38 + height * .5;
  ellipse(ctx, 0, 0, rx * scale, ry * scale, `rgba(29, 52, 57, ${opacity * scale})`);
  ellipse(ctx, offset, offset * .42, rx * 1.36 * scale, ry * 1.18 * scale,
    `rgba(29, 52, 57, ${opacity * .34 * scale})`);
}
function ringPoints(radius, sides = 8, phase = Math.PI / 8) { return Array.from({ length: sides }, (_, i) => [Math.cos(i * TAU / sides + phase) * radius, Math.sin(i * TAU / sides + phase) * radius]); }
function prism(ctx, pts, height, top = '#b7b6a1', front = '#858a80', right = '#687c77', base = 0) {
  const p0 = pts.map(([x, y]) => [x, y * DEPTH - base * HEIGHT]);
  const p1 = pts.map(([x, y]) => [x, y * DEPTH - (base + height) * HEIGHT]);
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length;
    if (pts[j][0] - pts[i][0] < .001 || pts[i][1] + pts[j][1] > 0) polygon(ctx, [p0[i], p0[j], p1[j], p1[i]], pts[j][0] > pts[i][0] ? front : right);
  }
  polygon(ctx, p1, top);
}
function segmentDistance(x, y, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = clamp(((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  return Math.hypot(x - a.x - t * dx, y - a.y - t * dy);
}
function insidePolygon(x, y, pts) {
  let yes = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const a = pts[i], b = pts[j]; if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y || 1) + a.x) yes = !yes; }
  return yes;
}
// Distance from the player's projected vertical span to the occluder's footprint,
// swept back from the projected surface by its height.
function distanceToColumn(pts, x, top, bottom) {
  if (insidePolygon(x, top, pts) || insidePolygon(x, bottom, pts)) return 0;
  let distance = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    if ((a.x > x) !== (b.x > x)) {
      const y = a.y + (b.y - a.y) * (x - a.x) / (b.x - a.x);
      if (y >= top && y <= bottom) return 0;
    }
    distance = Math.min(distance, Math.hypot(x - a.x, a.y - clamp(a.y, top, bottom)),
      segmentDistance(x, top, a, b), segmentDistance(x, bottom, a, b));
  }
  return distance;
}
function obstruction(decoration, player) {
  if (!player) return 0;
  const foot = player.y - player.lift * HEIGHT / DEPTH;
  const wall = decoration.kind === 'wall';
  if (wall && decoration.y <= player.y) return 0; // already painted behind the player
  const top = foot - .75;
  const bottom = foot + (wall ? decoration.height * HEIGHT : 1.15) / DEPTH;
  const pts = wall ? decoration.outline : decoration.pts;
  if (pts) return 1 - smoothstep(0, wall ? .8 : .65, distanceToColumn(pts, player.x, top, bottom));
  const dx = (player.x - decoration.x) / decoration.size;
  const dy = (decoration.y - clamp(decoration.y, top, bottom)) / (decoration.size * .85);
  return 1 - smoothstep(1, 1 + .65 / decoration.size, Math.hypot(dx, dy));
}
function bushBlades(bush) {
  const { x, y, size, pts, seed } = bush;
  const xs = pts?.map(p => p.x) || [x - size, x + size];
  const ys = pts?.map(p => p.y) || [y - size * .85, y + size * .85];
  const left = Math.min(...xs), top = Math.min(...ys);
  const width = Math.max(...xs) - left, depth = Math.max(...ys) - top;
  const r = random(seed), blades = [];
  for (let gy = top; gy < top + depth; gy += .44) {
    for (let gx = left; gx < left + width; gx += .44) {
      const px = gx + r() * .44, py = gy + r() * .44;
      if (!(pts ? insidePolygon(px, py, pts) : ((px - x) / size) ** 2 + ((py - y) / (size * .85)) ** 2 < 1)) continue;
      const edge = pts ? Math.min(...pts.map((p, i) => segmentDistance(px, py, p, pts[(i + 1) % pts.length])))
        : size * (1 - Math.hypot((px - x) / size, (py - y) / (size * .85)));
      blades.push({
        x: px - x, y: py - y, height: .35 + r() * .48 + clamp(edge, 0, 1) * .32,
        lean: (r() - .5) * .48, phase: r() * TAU,
        color: edge < .25 ? '#3f6b34' : ['#4f7c3e', '#668c43', '#789c50', '#9ab466'][Math.floor(r() * 4)],
      });
    }
  }
  return blades.sort((a, b) => a.y - b.y);
}
function lanePaths() {
  const paths = MAP.lanes || {};
  const defaults = {
    top: [[-52,42],[-52,-45],[-51,-49],[-49,-51],[-45,-52],[42,-52]],
    mid: [[-43,43],[-36,36],[0,0],[36,-36],[43,-43]],
    bot: [[-42,52],[45,52],[49,51],[51,49],[52,45],[52,-42]],
  };
  return Object.fromEntries(Object.keys(defaults).map(key => [key, (paths[key]?.path || paths[key] || defaults[key]).map(point)]));
}

// Bake small directional sprites on demand so the Canvas fallback can use the actual
// articulated meshes without a GL context or issuing triangle paths every frame.
const SPRITE_DENSITY = 24;
function fieldSprite(model, yaw, pose) {
  const view = M.chain(M.rotX(Math.atan2(DEPTH, HEIGHT)), M.rotY(yaw),
    M.translate(0, pose.lift || 0, pose.reach || 0));
  const parts = [], density = SPRITE_DENSITY;
  let left=Infinity, right=-Infinity, top=Infinity, bottom=-Infinity;
  for (const [name, geo] of Object.entries(model.groups)) {
    if (!geo.count) continue;
    const local = fieldPartMatrix(name, model.pivots[name], pose, M.ident());
    const m = M.mul(view,local), vertices = new Float32Array(geo.count*3), b = geo.buf;
    for (let i=0,j=0; i<geo.n; i+=VERTEX_STRIDE,j+=3) {
      const x=b[i], y=b[i+1], z=b[i+2];
      const sx=density*(m[0]*x+m[4]*y+m[8]*z+m[12]);
      const sy=-density*(m[1]*x+m[5]*y+m[9]*z+m[13]);
      vertices[j]=sx; vertices[j+1]=sy; vertices[j+2]=m[2]*x+m[6]*y+m[10]*z+m[14];
      left=Math.min(left,sx); right=Math.max(right,sx); top=Math.min(top,sy); bottom=Math.max(bottom,sy);
    }
    parts.push({geo,vertices});
  }
  left=Math.floor(left)-1; top=Math.floor(top)-1;
  const canvas=canvasOf(Math.ceil(right)-left+1, Math.ceil(bottom)-top+1);
  const ctx=canvas.getContext('2d'), pixels=ctx.createImageData(canvas.width,canvas.height);
  const depth=new Float32Array(canvas.width*canvas.height).fill(-Infinity);
  for (const {geo,vertices:v} of parts) {
    for (let i=0,k=0; i<v.length; i+=9,k+=3*VERTEX_STRIDE) {
      const ax=v[i]-left, ay=v[i+1]-top, bx=v[i+3]-left, by=v[i+4]-top, cx=v[i+6]-left, cy=v[i+7]-top;
      const det=(bx-ax)*(cy-ay)-(by-ay)*(cx-ax);
      if (Math.abs(det)<.001) continue;
      const b=geo.buf, light=.82+.18*b[k+4]+.14*Math.max(0,b[k+9]);
      const r=b[k+6]*255*light, g=b[k+7]*255*light, blue=b[k+8]*255*light;
      const x0=Math.floor(Math.min(ax,bx,cx)), x1=Math.ceil(Math.max(ax,bx,cx));
      const y0=Math.floor(Math.min(ay,by,cy)), y1=Math.ceil(Math.max(ay,by,cy));
      for (let y=y0; y<y1; y++) for (let x=x0; x<x1; x++) {
        const dx=x+.5-ax, dy=y+.5-ay;
        const u=(dx*(cy-ay)-dy*(cx-ax))/det, w=((bx-ax)*dy-(by-ay)*dx)/det;
        if (u<0 || w<0 || u+w>1) continue;
        const z=v[i+2]+u*(v[i+5]-v[i+2])+w*(v[i+8]-v[i+2]), index=y*canvas.width+x;
        if (z<depth[index]) continue;
        depth[index]=z;
        const j=index*4;
        pixels.data[j]=r; pixels.data[j+1]=g; pixels.data[j+2]=blue; pixels.data[j+3]=255;
      }
    }
  }
  ctx.putImageData(pixels,0,0);
  return {canvas,left,top,lift:pose.lift || 0};
}

export class Renderer {
  constructor(canvas, { viewerTeam = 'blue', online = false } = {}) {
    this.canvas = canvas;
    this.paletteViewer = viewerTeam;
    this.relativeNames = online;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.cameraDistance = 'medium';
    this._zoomMul = this._zoomMulTarget = 1;
    this._followOffsetY = this._followOffsetYTarget = CAMERA_FOLLOW_OFFSET_Y;
    this.width = 1; this.height = 1; this.dpr = 1; this.scale = 28;
    this.camera = { x: -47, y: 47 }; this.viewSign = 1; this.rig = { focus: this.camera }; this.manualTime = 0; this.hasCamera = false;
    this.cameraShake = { enabled: true, trauma: 0, time: 0, offset: { x: 0, y: 0, roll: 0 } };
    this.delayedShakes = []; this.minimap = null; this.minimapFrame = 0;
    this.time = 0; this.frame = 0; this.decorations = []; this.previous = new Map();
    this.fieldModels = new Map();
    this.vfx = new VfxController(); this.lastAimType = null;
    this.paths = lanePaths(); this.bound = Number(MAP.bound || 57.5); this.worldExtent = 68;
    // One fixed cache (about 19 MB desktop, 14.5 MB narrow screens), not per-frame textures.
    this.terrainResolution = (canvas.clientWidth || 1280) < 760 ? 14 : 16;
    this._makeTerrain();
    this.resize(canvas.clientWidth || 1280, canvas.clientHeight || 720, Math.min(window.devicePixelRatio || 1, 2));
  }

  resize(width, height, dpr = 1, _nativeDpr, tier) {
    this.width = Math.max(1, width); this.height = Math.max(1, height); this.dpr = clamp(dpr, tier?.hostReducedDpr ? .85 : 1, 2);
    this.canvas.width = Math.round(this.width * this.dpr); this.canvas.height = Math.round(this.height * this.dpr);
    this._baseScale = clamp(Math.min(this.width / 36, this.height / 23), 13, 52);
    this.originX = this.width * .5; this.originY = this.height * .51;
    this.setCameraDistance(this.cameraDistance, { immediate: true });
  }

  get rimExtent() { return 112; }
  getCameraDistance() { return this.cameraDistance ?? 'medium'; }
  setCameraDistance(preset, { immediate = false } = {}) {
    this.cameraDistance = normalizeCameraDistance(preset);
    const cfg = CAMERA_DISTANCE_PRESETS[this.cameraDistance];
    this._zoomMulTarget = cfg.scale2dMul;
    this._followOffsetYTarget = cfg.follow2dY;
    if (immediate || globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) this._stepCameraLens(0);
  }
  _applyScale() {
    // The former 10 px floor collapsed medium and far on narrow phones.
    // Leave room for 0.012 rad of roll and a shaken frame at either edge.
    const halfX = this.width * .5 + this.height * .007;
    const halfY = (this.height * .51 + this.width * .007) / DEPTH;
    const floor = Math.max(halfX, halfY) / (this.rimExtent - 2);
    // Lift the *base* uniformly on extreme aspect ratios. Clamping the
    // final scale instead would merge all three presets into one there.
    this.scale = Math.max(this._baseScale, floor / CAMERA_DISTANCE_PRESETS.far.scale2dMul) * this._zoomMul;
    this._halfViewX = 1.5 + halfX / this.scale;
    this._halfViewY = 1.5 + halfY / this.scale;
    this._cameraLimitX = Math.min(this.bound, this.rimExtent - this._halfViewX);
    this._cameraLimitY = Math.min(this.bound, this.rimExtent - this._halfViewY);
    this._clampCamera();
  }
  _clampCamera() {
    if (!this.camera || this._cameraLimitX == null) return;
    this.camera.x = clamp(this.camera.x, -this._cameraLimitX, this._cameraLimitX);
    this.camera.y = clamp(this.camera.y, -this._cameraLimitY, this._cameraLimitY);
  }
  _stepCameraLens(dt) {
    if (this._zoomMulTarget == null || (dt > 0 && this._zoomMul === this._zoomMulTarget)) return;
    const previous = this._followOffsetY ?? CAMERA_FOLLOW_OFFSET_Y;
    if (dt > 0 && Math.abs(previous - this._followOffsetYTarget) >= 1e-4) {
      const k = 1 - Math.exp(-dt * CAMERA_ZOOM_SMOOTH_RATE);
      this._zoomMul += (this._zoomMulTarget - this._zoomMul) * k;
      this._followOffsetY += (this._followOffsetYTarget - previous) * k;
    } else {
      this._zoomMul = this._zoomMulTarget;
      this._followOffsetY = this._followOffsetYTarget;
      if (this.hasCamera && !this.manualTime) this.camera.y += (this.viewSign ?? 1) * (this._followOffsetY - previous);
    }
    this._applyScale();
  }

  get cameraShakeEnabled() { return this.cameraShake.enabled; }
  setCameraShake(enabled) {
    this.cameraShake.enabled = !!enabled;
    if (!this.cameraShake.enabled) this.clearShake();
  }
  getCameraShake() { return this.cameraShake.enabled; }
  clearShake() {
    if (this.cameraShake) {
      this.cameraShake.trauma = 0;
      // GAP-486: WL.update @671250 keeps the noise phase across camera resets.
      this.cameraShake.offset = { x: 0, y: 0, roll: 0 };
    }
    if (this.delayedShakes) this.delayedShakes.length = 0;
  }
  getCameraShakeOffset() { const o = this.cameraShake.offset; return { x: o.x, y: o.y, roll: o.roll }; }
  _syncRigFocus() {
    if (!this.camera) return;
    this._clampCamera();
    if (!this.rig) this.rig = { focus: this.camera };
    else if (!this.rig.focus) this.rig.focus = this.camera;
    else if (this.rig.focus !== this.camera) {
      this.rig.focus.x = this.camera.x;
      if (Number.isFinite(this.rig.focus.z)) this.rig.focus.z = this.camera.y;
      else this.rig.focus.y = this.camera.y;
    }
  }
  _shakeFocus() {
    const focus = this.rig?.focus;
    if (focus && Number.isFinite(focus.x)) {
      const fy = Number.isFinite(focus.z) ? focus.z : focus.y;
      if (Number.isFinite(fy)) return { x: focus.x, y: fy };
    }
    if (this.camera && Number.isFinite(this.camera.x) && Number.isFinite(this.camera.y)) {
      return { x: this.camera.x, y: this.camera.y };
    }
    return null;
  }
  shakeAttenuation(x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return 1;
    const focus = this._shakeFocus();
    if (!focus) return 1;
    const dist = Math.hypot(x - focus.x, y - focus.y);
    return dist <= 12 ? 1 : dist >= 32 ? 0 : 1 - (dist - 12) / 20;
  }
  scheduleShake(delay, amount, x = null, y = null) {
    if (!this.cameraShake?.enabled) return false;
    const strength = Number(amount);
    if (!Number.isFinite(strength) || strength <= 0) return false;
    const wait = Number(delay);
    if (!Number.isFinite(wait) || wait <= 0) return this.shake(strength, x, y);
    (this.delayedShakes ??= []).push({
      remaining: wait,
      amount: strength,
      x: Number.isFinite(x) ? x : null,
      y: Number.isFinite(y) ? y : null,
    });
    return true;
  }
  _stepDelayedShakes(dt = 0) {
    const list = this.delayedShakes;
    if (!Array.isArray(list) || !list.length) return 0;
    if (!this.cameraShake?.enabled) { list.length = 0; return 0; }
    const step = clampFrameDt(dt);
    if (step <= 0) return 0;
    let fired = 0;
    for (let i = 0; i < list.length; ) {
      const item = list[i];
      item.remaining -= step;
      if (item.remaining <= 1e-9) {
        list.splice(i, 1);
        if (this.shake(item.amount, item.x, item.y)) fired++;
      } else {
        i++;
      }
    }
    return fired;
  }
  shake(amount, x = null, y = null, delay = 0) {
    if (Number(delay) > 0) return this.scheduleShake(delay, amount, x, y);
    if (!this.cameraShake.enabled) return false;
    const strength = Number(amount);
    if (!Number.isFinite(strength) || strength <= 0) return false;
    const scale = this.shakeAttenuation(x, y);
    if (scale <= 0) return false;
    this.cameraShake.trauma = Math.min(1, this.cameraShake.trauma + strength * scale);
    return true;
  }
  _stepShake(dt = 0) {
    const s = this.cameraShake;
    const step = clampFrameDt(dt);
    if (!s.enabled) {
      s.trauma = 0;
      s.offset = { x: 0, y: 0, roll: 0 };
      if (this.delayedShakes) this.delayedShakes.length = 0;
      return s.offset;
    }
    if (step > 0 && this.delayedShakes?.length) this._stepDelayedShakes(step);
    if (!(s.trauma > 0)) { s.trauma = 0; s.offset = { x: 0, y: 0, roll: 0 }; return s.offset; }
    s.time += step;
    // GAP-123: orig-ref/index.html WL.update @671065; use the same base lens as WebGL.
    // The Canvas projection converts the resulting world-unit offset to CSS pixels via scale.
    const aspect = this.width / Math.max(1, this.height);
    const { distance, fov } = computeCameraLens(aspect, this.cameraDistance);
    const unit = distance * Math.tan(fov / 2) * Math.min(1, aspect) / 10.4;
    const t = s.time, d = s.trauma * s.trauma;
    const h = Math.sin(t * 61.3) * .6 + Math.sin(t * 37.1 + 1.3) * .4;
    const u = Math.sin(t * 53.7 + 2.1) * .6 + Math.sin(t * 29.9 + .4) * .4;
    const m = Math.sin(t * 44.3 + 4.2);
    s.offset = { x: h * d * .55 * unit, y: u * d * .45 * unit, roll: m * d * .012 };
    s.trauma = Math.max(0, s.trauma - step * SHAKE_DECAY);
    return s.offset;
  }

  setMinimap(target, drawFn = null) {
    if (!target) { this.minimap = null; return null; }
    if (typeof target === 'function') {
      this.minimap = { canvas: null, draw: target, markers: undefined };
    } else if (typeof target === 'object' && ('canvas' in target || typeof target.draw === 'function')) {
      this.minimap = {
        canvas: target.canvas ?? null,
        draw: typeof target.draw === 'function' ? target.draw : (typeof drawFn === 'function' ? drawFn : null),
        markers: target.markers,
      };
    } else {
      this.minimap = {
        canvas: target,
        draw: typeof drawFn === 'function' ? drawFn : null,
        markers: undefined,
      };
    }
    return this.minimap;
  }
  refreshMinimap(world, markers = undefined, override = undefined) {
    if (!world || override === false || override === null) return false;
    let target = this.minimap;
    if (override !== undefined) {
      if (typeof override === 'function') target = { canvas: null, draw: override, markers: undefined };
      else if (typeof override === 'object' && ('canvas' in override || typeof override.draw === 'function')) target = override;
      else target = { canvas: override, draw: null, markers: undefined };
    }
    if (!target) return false;
    const effectiveMarkers = markers !== undefined
      ? markers
      : (target.markers !== undefined ? target.markers : { now: world.time || 0, ping: world.ping, alerts: world.alerts });
    if (typeof target.draw === 'function') {
      if (target.canvas) target.draw(target.canvas, world, this, effectiveMarkers);
      else target.draw(world, this, effectiveMarkers);
    } else if (target.canvas) {
      this.drawMinimap(target.canvas, world, effectiveMarkers);
    } else {
      return false;
    }
    this.minimapFrame = (this.minimapFrame || 0) + 1;
    return true;
  }

  // GAP-536: original WL.update @675055 / screenToGround @710857.
  // Positive camera roll rotates the projected scene in the opposite direction.
  screenToWorld(px, py) {
    const o = this.cameraShake.offset, angle = o.roll || 0;
    const x = px - this.originX - o.x * this.scale, y = py - this.originY - o.y * this.scale;
    const c = Math.cos(angle), s = Math.sin(angle);
    const sign = this.viewSign ?? 1;
    return { x: sign * (c * x - s * y) / this.scale + this.camera.x, y: sign * (s * x + c * y) / (this.scale * DEPTH) + this.camera.y };
  }
  viewCorners() { return [[0, 0], [this.width, 0], [this.width, this.height], [0, this.height]].map(([x, y]) => this.screenToWorld(x, y)); }
  worldToScreen(x, y, includeRoll = true) {
    const o = this.cameraShake.offset, angle = includeRoll ? -(o.roll || 0) : 0;
    const sign = this.viewSign ?? 1;
    const dx = sign * (x - this.camera.x) * this.scale, dy = sign * (y - this.camera.y) * this.scale * DEPTH;
    const c = Math.cos(angle), s = Math.sin(angle);
    return { x: c * dx - s * dy + this.originX + o.x * this.scale, y: s * dx + c * dy + this.originY + o.y * this.scale };
  }
  resetCamera(player) { this._stepCameraLens(0); if (player) { this.camera.x = player.x; this.camera.y = player.y + (this.viewSign ?? 1) * (this._followOffsetY ?? CAMERA_FOLLOW_OFFSET_Y); } this.hasCamera = true; this.manualTime = 0; this._syncRigFocus(); this.clearShake(); }
  panTo(x, y) { this.camera.x = clamp(x, -this.bound, this.bound); this.camera.y = clamp(y, -this.bound, this.bound); this.manualTime = 3.5; this.hasCamera = true; this._syncRigFocus(); }
  follow() { this.manualTime = 0; }

  _makeTerrain() {
    const r = this.terrainResolution, E = this.worldExtent;
    // Cover the widened viewport with a low-resolution forest skirt. Keep
    // the existing high-resolution cache (and its random stream) unchanged.
    const R = this.rimExtent, leaves = random(5105);
    this.rim = canvasOf(4 * R, 4 * R);
    const rim = this.rim.getContext('2d');
    rim.setTransform(2, 0, 0, 2, 2 * R, 2 * R);
    rim.fillStyle = '#41684c'; rim.fillRect(-R, -R, 2 * R, 2 * R);
    const shades = ['#203e36','#315241','#355d45','#406c48','#50784c'];
    for (let i = 0; i < 2400; i++) {
      const x = (2 * leaves() - 1) * R, y = (2 * leaves() - 1) * R;
      if (Math.max(Math.abs(x), Math.abs(y)) < E - 4) continue;
      const size = 1 + 3 * leaves();
      ellipse(rim, x, y, size, size * .78, shades[Math.floor(leaves() * shades.length)]);
    }
    this.terrain = canvasOf(2 * E * r, 2 * E * r);
    const c = this.terrain.getContext('2d'); c.setTransform(r, 0, 0, r, E * r, E * r);
    const rnd = random(220611), paths = Object.values(this.paths);
    const distanceToLane = (x, y) => Math.min(...paths.flatMap(p => p.slice(1).map((b, i) => segmentDistance(x, y, p[i], b))));
    c.fillStyle = '#41684c'; c.fillRect(-E, -E, E * 2, E * 2);
    c.fillStyle = '#789b56'; c.fillRect(-59, -59, 118, 118);
    for (let i = 0; i < 7000; i++) {
      const x = rnd() * 130 - 65, y = rnd() * 130 - 65, size = rnd() * 1.6 + .15;
      ellipse(c, x, y, size, size * (.4 + rnd()), ['#75994e','#83a25d','#8ba665','#6d934f','#a1ad66','#608848'][Math.floor(rnd() * 6)]);
    }
    const clearings = MAP.camps.map(campTerrain);
    for (const {trail} of clearings) {
      const pts = trail.map(p => [p.x,p.y]);
      line(c,pts,'#9b935955',2.8); line(c,pts,'#b69b6b88',1.6);
    }
    const riverPath = MAP.river?.path || MAP.river;
    const river = (Array.isArray(riverPath) && riverPath.length > 1
      ? riverPath : [[-57, -57], [0, 0], [57, 57]]).map(point);
    const riverWidth = Number(MAP.riverWidth || 10.6), halfRiver = riverWidth / 2;
    const riverPoints = river.map(p => [p.x, p.y]);
    for (const [extraWidth, color] of [
      [3.6, '#748c69'], [1.9, '#a5a27a'], [0, '#80c3b3'],
      [-1.1, '#58b1b1'], [-2.7, '#3c9da9'], [-5.1, '#308b9f'], [-7.9, '#2a8096'],
    ]) line(c, riverPoints, color, Math.max(.1, riverWidth + extraWidth));
    // Cache water details along the map's centerline. Roads are baked over the
    // static details, and animated marks are omitted at road crossings.
    const foamRnd = random(4451), lilyRnd = random(9959), flowRnd = random(10960);
    this.riverMarks = [];
    this.riverFlow = [];
    const riverSegments = river.slice(1).map((b, i) => {
      const a = river[i], length = Math.hypot(b.x - a.x, b.y - a.y);
      return { a, b, length, ux: (b.x - a.x) / length, uy: (b.y - a.y) / length };
    });
    const sampleRiver = ({ a, ux, uy }, along, across) => ({
      x: a.x + ux * along - uy * across,
      y: a.y + uy * along + ux * across,
    });
    let totalLength = 0;
    for (const segment of riverSegments) totalLength += segment.length;
    for (let i = 0; i < 650; i++) {
      let along = rnd() * totalLength, j = 0;
      while (j < riverSegments.length - 1 && along >= riverSegments[j].length) along -= riverSegments[j++].length;
      const segment = riverSegments[j];
      const across = (rnd() < .5 ? -1 : 1) * (halfRiver - .45 - rnd() * 2.55);
      const length = .35 + rnd() * 1.05, stroke = .025 + rnd() * .04;
      const a = sampleRiver(segment, along, across);
      const b = sampleRiver(segment, Math.min(segment.length, along + length), across);
      line(c, [[a.x, a.y], [b.x, b.y]], i % 3 ? '#b9ece343' : '#d2f4db7a', stroke);
    }
    for (const segment of riverSegments) {
      const { length, ux, uy } = segment;
      const angle = Math.atan2(uy, ux);
      for (let along = 3.4; along < length - 3.4; along += 1.65) {
        const travel = 1.45 + flowRnd() * .8, size = .42 + flowRnd() * .62;
        const across = (flowRnd() * 2 - 1) * halfRiver * .72;
        const center = sampleRiver(segment, along, across);
        const phase = flowRnd(), speed = .85 + flowRnd() * .65;
        // Reserve the whole swept stroke, including its lateral bend and round cap.
        if (distanceToLane(center.x, center.y) > 4.2 + travel + size + .18
          && Math.abs(across) + .18 < halfRiver) {
          this.riverFlow.push({ ...center, ux, uy, travel, size, phase, speed });
        }
      }
      for (const side of [-1, 1]) {
        for (let along = 1.2; along < length - 1; along += 1 + foamRnd() * 1.3) {
          const foam = sampleRiver(segment, along, side * (halfRiver - .3 - foamRnd() * .35));
          const size = .22 + foamRnd() * .56;
          c.beginPath(); c.ellipse(foam.x, foam.y, size, .09, angle, 0, Math.PI);
          c.strokeStyle = '#eefbf277'; c.lineWidth = .055; c.stroke();
          if (distanceToLane(foam.x, foam.y) > 4.2 && foamRnd() > .58) {
            this.riverMarks.push({ ...foam, ux, uy, angle, size, side, phase: foamRnd() * TAU });
          }
        }
        for (let along = 3 + lilyRnd() * 5; along < length - 2; along += 3 + lilyRnd() * 6) {
          const pad = sampleRiver(segment, along, side * halfRiver * (.58 + lilyRnd() * .17));
          if (distanceToLane(pad.x, pad.y) <= 4.2) continue;
          const radius = .18 + lilyRnd() * .22, turn = lilyRnd() * TAU;
          c.beginPath(); c.moveTo(pad.x, pad.y); c.arc(pad.x, pad.y, radius, turn + .35, turn + TAU - .35); c.closePath();
          c.fillStyle = '#548759'; c.strokeStyle = '#315e55'; c.lineWidth = .045; c.fill(); c.stroke();
          this.riverMarks.push({ ...pad, angle, size: radius, phase: lilyRnd() * TAU });
        }
      }
    }
    const distanceToRiver = (x, y) => {
      let distance = Infinity;
      for (const { a, b } of riverSegments) distance = Math.min(distance, segmentDistance(x, y, a, b));
      return distance;
    };
    // The roads follow the exact three lane paths from the simulation.
    const wear = random(8203);
    for (const path of paths) {
      const pts = path.map(p => [p.x,p.y]);
      line(c, pts, '#567a50', 8.2); line(c, pts, '#a4a57e', 7.5); line(c, pts, '#b8b494', 6.5); line(c, pts, '#c7bea1', 5.85);
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1], b = path[i], len = Math.hypot(b.x-a.x,b.y-a.y), angle = Math.atan2(b.y-a.y,b.x-a.x), steps = Math.ceil(len / 1.6);
        for (let j = 0; j < steps; j++) {
          const t = (j + .5) / steps, x = a.x + (b.x-a.x)*t, y = a.y+(b.y-a.y)*t;
          c.save(); c.translate(x,y); c.rotate(angle);
          for (let row = -1; row <= 1; row++) {
            const yy = row*1.78 + (rnd()-.5)*.16, xx=(rnd()-.5)*.12;
            polygon(c, [[xx-.73,yy-.78],[xx+.7,yy-.76],[xx+.78,yy+.78],[xx-.72,yy+.8]], ['#c4bba0','#bab69b','#ccc5aa','#b9b29a','#d0c7ac'][Math.floor(rnd()*5)], '#8f9276', .07);
            const chip = .05 + wear()*.22;
            line(c,[[xx-.65,yy-.66],[xx-.65,yy+.68-chip],[xx-.65+chip,yy+.68]],'#eee4c699',.07);
            line(c,[[xx+.64,yy-.65],[xx+.69,yy+.68]],'#766f5b88',j%2?.06:.12);
            if(distanceToRiver(x,y)<halfRiver) ellipse(c,xx,yy,.72,.71,'#286a7926');
            if(row){
              const verge = row*(3.28+wear()*.42);
              ellipse(c,xx,verge,.2+wear()*.46,.12+wear()*.16,'#71844999');
              ellipse(c,xx+.4,verge-row*.24,.12,.08,'#e0d7b3');
            }
            if(rnd()>.78) line(c, [[xx-.3,yy-.76],[xx-.15,yy-.25],[xx+.2,yy+.1]], '#7e8468', .04);
            ellipse(c,xx+(((j*7+row*3)%5)-2)*.22,yy+(((j*3-row*5)%5)-2)*.24,.07,.05,'#a49c84');
          }
          c.restore();
        }
      }
    }
    for (const [team, core] of Object.entries(MAP.cores || {blue:{x:-47,y:47},red:{x:47,y:-47}})) {
      const paletteTeam=relativeTeam(team,this.paletteViewer),p=point(core),pal=PALETTE[paletteTeam];
      ellipse(c,p.x,p.y,11.6,11.6, '#8a9e80'); ellipse(c,p.x,p.y,10.5,10.5, '#aeb39b','#788977',.35);
      ellipse(c,p.x,p.y,9.6,9.6, paletteTeam==='red'?'#a9a397':'#b8c4ae', '#d1d1b6',.16);
      for(let a=0;a<TAU;a+=Math.PI/8) line(c,[[p.x+Math.cos(a)*3,p.y+Math.sin(a)*3],[p.x+Math.cos(a)*9.5,p.y+Math.sin(a)*9.5]],'#889d8c',.12);
      ellipse(c,p.x,p.y,6.4,6.4,null,'#d4d3b4',.16); ellipse(c,p.x,p.y,3.6,3.6,'#9ea99a',pal.dark,.14);
      for(let i=0;i<8;i++){ const a=i*Math.PI/4; polygon(c,[[p.x+Math.cos(a)*8.7,p.y+Math.sin(a)*8.7],[p.x+Math.cos(a+.08)*9.2,p.y+Math.sin(a+.08)*9.2],[p.x+Math.cos(a+.16)*8.7,p.y+Math.sin(a+.16)*8.7]],pal.main); }
    }
    for(const [team, fountain] of Object.entries(MAP.fountains||{blue:{x:-54,y:54},red:{x:54,y:-54}})){
      const p=point(fountain),pal=PALETTE[relativeTeam(team,this.paletteViewer)];
      ellipse(c,p.x,p.y,4.6,4.6,'#8daba4','#ced7bc',.24);ellipse(c,p.x,p.y,3.7,3.7,'#507e87',pal.main,.16);ellipse(c,p.x,p.y,2.9,2.9,'#77c5ce',pal.light,.08);
      for(let i=0;i<12;i++){const a=i*TAU/12;line(c,[[p.x+Math.cos(a)*3.9,p.y+Math.sin(a)*3.9],[p.x+Math.cos(a)*4.4,p.y+Math.sin(a)*4.4]],pal.trim,.14);}
    }
    // Small grass blades, pebbles and flowers break up the procedural surface.
    for (let i=0;i<9000;i++){
      const x=rnd()*118-59,y=rnd()*118-59;if(distanceToLane(x,y)<3.6||Math.abs(x-y)<7.2)continue;
      if(Math.hypot(x+47,y-47)<11||Math.hypot(x-47,y+47)<11)continue;
      c.fillStyle=['#4e7747','#638948','#89a85c','#a7b574'][Math.floor(rnd()*4)];c.fillRect(x,y,.04+rnd()*.1,.13+rnd()*.24);
      if(i%35===0){ellipse(c,x,y,.1,.09,'#e6dba3');ellipse(c,x+.13,y+.14,.07,.06,'#aabce3');}
    }
    // Extra pebble and grass-clump speckles on open ground (own seed: keeps the rnd sequence intact).
    const speckRnd = random(77123);
    for (let i=0;i<2600;i++){
      const x=speckRnd()*118-59,y=speckRnd()*118-59;if(distanceToLane(x,y)<3.6||Math.abs(x-y)<7.2)continue;
      if(Math.hypot(x+47,y-47)<11||Math.hypot(x-47,y+47)<11)continue;
      if(speckRnd()>.62)ellipse(c,x,y,.09+speckRnd()*.1,.06+speckRnd()*.07,['#8d8a76','#a49c84','#7c7a68'][Math.floor(speckRnd()*3)]);
      else{c.fillStyle=['#3f6b3a','#557f42','#9db36a'][Math.floor(speckRnd()*3)];c.fillRect(x,y,.05+speckRnd()*.12,.16+speckRnd()*.3);}
    }
    const wallEntries = MAP.walls || [];
    for(let i=0;i<wallEntries.length;i++){
      const wall=wallEntries[i];const raw=Array.isArray(wall)?wall:(wall.points||wall.polygon||wall.vertices||[]);if(raw.length<3)continue;
      const pts=raw.map(point),cx=pts.reduce((n,p)=>n+p.x,0)/pts.length,cy=pts.reduce((n,p)=>n+p.y,0)/pts.length;
      polygon(c,pts.map(p=>[p.x,p.y]),'#64874e','#516f47',.5);
      this.decorations.push({kind:'wall',x:cx,y:cy,outline:pts,pts:pts.map(p=>[p.x-cx,p.y-cy]),height:1.0+rnd()*.9,seed:i});
      const count=Math.max(2,Math.floor(Math.hypot(pts[0].x-cx,pts[0].y-cy)*1.5));
      for(let j=0;j<count;j++){
        const q=pts[Math.floor(rnd()*pts.length)],x=cx+(q.x-cx)*rnd()*.85,y=cy+(q.y-cy)*rnd()*.85;
        if(j%3!==0)this.decorations.push({kind:'tree',x,y,height:2.8+rnd()*2.7,size:.9+rnd()*.65,seed:i*17+j});
      }
    }
    // Rim forests retain a finished battlefield boundary instead of empty canvas.
    for(let i=0;i<165;i++){
      const side=Math.floor(rnd()*4),t=rnd()*128-64,edge=60+rnd()*4;
      const x=side===0?-edge:side===1?edge:t,y=side===2?-edge:side===3?edge:t;
      this.decorations.push({kind:'tree',x,y,height:3.2+rnd()*2.8,size:1.2+rnd()*.6,seed:2000+i});
    }
    if(!wallEntries.length){
      for(let i=0;i<110;i++){const x=rnd()*102-51,y=rnd()*102-51;if(distanceToLane(x,y)>7&&Math.abs(x-y)>10&&Math.hypot(x+47,y-47)>14&&Math.hypot(x-47,y+47)>14)this.decorations.push({kind:i%5?'tree':'rock',x,y,height:2.4+rnd()*2,size:.8+rnd(),seed:i});}
    }
    for(let i=0;i<(MAP.bushes||[]).length;i++){
      const bush=MAP.bushes[i];let p,size,pts;
      if(Array.isArray(bush)&&bush.length&&typeof bush[0]==='object'){
        pts=bush.map(point);p={x:pts.reduce((n,v)=>n+v.x,0)/pts.length,y:pts.reduce((n,v)=>n+v.y,0)/pts.length};size=Math.max(...pts.map(v=>Math.hypot(v.x-p.x,v.y-p.y)))*.7;polygon(c,pts.map(v=>[v.x,v.y]),'#698a47','#3d5c33',.3);polygon(c,pts.map(v=>[p.x+(v.x-p.x)*.82,p.y+(v.y-p.y)*.82]),'#7a9a4f');
      }else{p=point(bush.center||bush);size=bush.radius||bush.r||2;ellipse(c,p.x,p.y,size,size*.85,'#698a47','#3d5c33',.3);ellipse(c,p.x,p.y,size*.82,size*.7,'#7a9a4f');}
      const patch = {kind:'bush',x:p.x,y:p.y,size,pts,seed:4000+i};
      patch.blades = bushBlades(patch);
      this.decorations.push(patch);
    }
    // Camps have recognizable circular earthen clearings.
    const soil = random(8202);
    MAP.camps.forEach(({x,y,radius,side},i) => {
      const R = radius+.7, earth = c.createRadialGradient(x,y,0,x,y,R);
      earth.addColorStop(0,'#aa9066'); earth.addColorStop(.76,'#897652'); earth.addColorStop(1,'#87935333');
      c.save();
      if(side==='neutral') c.globalAlpha=.38;
      ellipse(c,x,y,R,R,earth);
      ellipse(c,x,y,radius,radius,null,'#d0b789',.08);
      for(let j=0;j<75;j++){
        const a=soil()*TAU,d=Math.sqrt(soil())*(R+.5);
        ellipse(c,x+d*Math.cos(a),y+d*Math.sin(a),.05+soil()*.13,.07,d>R?'#527132':'#60482f55');
      }
      for(const p of clearings[i].stones){
        c.save(); c.translate(p.x,p.y); c.rotate(p.angle);
        ellipse(c,0,.05,p.size,p.size*1.3,'#645f48');
        ellipse(c,0,-.03,p.size*.85,p.size*1.18,'#b6ad90');
        c.restore();
      }
      c.restore();
    });
    this.decorations.sort((a,b)=>a.y-b.y);
  }

  draw(world, options = {}) {
    if(!world)return;
    const {aim=null,pointer=null,showRanges=false,quality='high',dt:rawDt=1/60,minimap=undefined,minimapMarkers=undefined}=options;
    const dt=clampFrameDt(rawDt),sign=this.viewSign??1;
    const ctx=this.ctx, p=world.player, playerTeam=p?.team||'blue'; this.paletteViewer=playerTeam; this.time=world.time||0;this.frame++;
    this._stepCameraLens(dt);
    if(!this.hasCamera&&p)this.resetCamera(p);
    if(this.manualTime>0)this.manualTime=Math.max(0,this.manualTime-dt);
    else if(p){const targetY=p.y+sign*(this._followOffsetY??CAMERA_FOLLOW_OFFSET_Y),dx=p.x-this.camera.x,dy=targetY-this.camera.y;if(dx*dx+dy*dy>2025){this.camera.x=p.x;this.camera.y=targetY;}else{const smooth=1-Math.exp(-dt*9);this.camera.x+=dx*smooth;this.camera.y+=dy*smooth;}}
    this._syncRigFocus();
    this._stepShake(dt);
    this.vfx.update(world,dt,quality,playerTeam);
    const playerPos=p?.alive ? this.vfx.visualPos(p) : null;
    for (const wall of this.decorations) {
      if (wall.kind !== 'wall') continue;
      const current = wall.reveal || 0, target = obstruction(wall, playerPos);
      // A faster fade-out keeps up with dashes. Recovery is gentler.
      const blend = 1 - Math.exp(-Math.max(0, dt) * (target > current ? 16 : 8));
      wall.reveal = current + (target - current) * blend;
      if (Math.abs(wall.reveal - target) < .001) wall.reveal = target;
    }
    ctx.setTransform(this.dpr,0,0,this.dpr,0,0);ctx.globalAlpha=1;ctx.fillStyle='#42674f';ctx.fillRect(0,0,this.width,this.height);
    // Rotate the entire battle layer once, including vertical sprites and air VFX.
    // Internal painters request unrolled screen coordinates; input/culling use the public projection.
    const roll = this.cameraShake.offset.roll || 0;
    if (roll) {
      const pivot = this.worldToScreen(this.camera.x, this.camera.y, false);
      ctx.save();ctx.translate(pivot.x,pivot.y);ctx.rotate(-roll);ctx.translate(-pivot.x,-pivot.y);
    }
    const E=this.worldExtent,worldOrigin=this.worldToScreen(0,0,false);
    ctx.save();ctx.translate(worldOrigin.x,worldOrigin.y);ctx.scale(sign*this.scale,sign*this.scale*DEPTH);ctx.imageSmoothingEnabled=true;
    if(this.rim && (Math.abs(this.camera.x)+this._halfViewX>E || Math.abs(this.camera.y)+this._halfViewY>E)){
      const R=this.rimExtent;
      ctx.drawImage(this.rim,-R,-R,R*2,R*2);
    }
    ctx.drawImage(this.terrain,-E,-E,E*2,E*2);
    if(!options.omitAmbient)this._drawRiverMotion(ctx);
    for(const[team,fountain]of Object.entries(MAP.fountains||{})){
      const f=point(fountain), pal=PALETTE[relativeTeam(team,playerTeam)];ctx.globalAlpha=.24+.07*Math.sin(this.time*2);ellipse(ctx,f.x,f.y,3.5,3.5,null,pal.light,.12);ctx.globalAlpha=1;
    }
    if(p&&p.alive){
      if(showRanges){
        const range=p.range||6;
        ctx.save();
        ctx.setLineDash([.24,.16]);
        ellipse(ctx,playerPos.x,playerPos.y,range,range,null,'#c3e6e292',.055);
        ctx.restore();
      }
      if(aim)this._drawAim(ctx,p,world,aim);
      if(p.recallTimer>0){const progress=clamp(1-p.recallTimer/5,0,1);ellipse(ctx,p.x,p.y,1.65,1.65,'#75ceff25','#a6efff',.09);ctx.beginPath();ctx.arc(p.x,p.y,1.82,-Math.PI/2,-Math.PI/2+TAU*progress);ctx.strokeStyle='#f3e4ac';ctx.lineWidth=.15;ctx.stroke();}
    }
    this._drawVfxGround(ctx,world,playerTeam);
    for(const effect of world.effects||[])if(effect.kind==='ring'||effect.kind==='cast'||effect.kind==='heal')this._groundEffect(ctx,effect,playerTeam);
    const target=p?.moveTarget||p?.destination;
    if(target&&Number.isFinite(target.x)&&Number.isFinite(target.y)){
      ctx.globalAlpha=.55+.2*Math.sin(this.time*6);const rr=.35+.09*Math.sin(this.time*9);ellipse(ctx,target.x,target.y,rr,rr,null,'#fff2ae',.06);line(ctx,[[target.x-.6,target.y],[target.x+.6,target.y]],'#fff2ae',.06);line(ctx,[[target.x,target.y-.6],[target.x,target.y+.6]],'#fff2ae',.06);ctx.globalAlpha=1;
    }
    ctx.restore();
    const units=(world.entities||[]).filter(e=>(e.alive!==false||e.type==='tower'||e.type==='core')&&(e.team===p?.team||e.team==='neutral'||((e.visibleTo?.[p?.team||'blue']!==false)&&!(e.invisibleTimer>0))));
    const visible=e=>{const vp=e.type==='hero'?this.vfx.visualPos(e):e;const s=this.worldToScreen(vp.x,vp.y);return s.x>-230&&s.x<this.width+230&&s.y>-100&&s.y<this.height+300;};
    const objects=[...this.decorations.filter(visible).map(item=>({isDecoration:true,item,y:item.y})),...units.filter(visible).map(item=>({item,y:item.type==='hero'?this.vfx.visualPos(item).y:item.y}))].sort((a,b)=>sign*(a.y-b.y));
    for(const entry of objects){
      const e=entry.item;
      const vp=!entry.isDecoration&&e.type==='hero'?this.vfx.visualPos(e):{x:e.x,y:e.y,lift:0};
      const s=this.worldToScreen(vp.x,vp.y,false);ctx.save();ctx.translate(s.x,s.y);ctx.scale(this.scale,this.scale);
      if(entry.isDecoration){
        if(e.kind==='tree'&&p&&Math.abs(e.x-p.x)<2.8&&sign*(e.y-p.y)>-.2&&sign*(e.y-p.y)<5)ctx.globalAlpha=.32;
        this._decoration(ctx,e,quality,playerPos);
      }
      else {if(vp.vanished)ctx.globalAlpha=vp.alpha||.22;else if(e.invisibleTimer>0)ctx.globalAlpha=.42;this._entity(ctx,e,e===p,dt,vp.lift||0);}
      ctx.restore();
    }
    // Effects above models: hero VFX shapes/ribbons/particles, projectiles, slashes and merged floating damage numbers.
    this._drawVfxAir(ctx);
    for(const e of world.effects||[])if(!['ring','cast','heal','hit','text'].includes(e.kind))this._effect(ctx,e);
    this._drawFloatingTexts(ctx,world);
    for(const e of units)if(e.alive!==false&&visible(e))this._healthbar(ctx,e,e===p);
    if(roll)ctx.restore();
    if(p&&p.alive===false){ctx.fillStyle='rgba(19,26,35,.22)';ctx.fillRect(0,0,this.width,this.height);}
    // A subtle peripheral shade helps the HUD and battlefield share one visual frame.
    const vignette=ctx.createRadialGradient(this.width*.5,this.height*.5,Math.min(this.width,this.height)*.22,this.width*.5,this.height*.5,Math.max(this.width,this.height)*.7);vignette.addColorStop(0,'rgba(9,20,25,0)');vignette.addColorStop(1,'rgba(9,20,25,.22)');ctx.fillStyle=vignette;ctx.fillRect(0,0,this.width,this.height);
    if(this.frame%120===0){const ids=new Set((world.entities||[]).map(e=>e.id));for(const id of this.previous.keys())if(!ids.has(id))this.previous.delete(id);}
    if(minimap!==false&&minimap!==null&&(minimap!==undefined||this.minimap)){this.refreshMinimap(world,minimapMarkers,minimap);}
  }

  _drawRiverMotion(c) {
    c.save();
    for (const { x, y, ux, uy, travel, size, phase, speed } of this.riverFlow || []) {
      const progress = (phase + this.time * speed / (2 * travel)) % 1;
      const drift = (2 * progress - 1) * travel;
      const cx = x + ux * drift, cy = y + uy * drift;
      // Both ends of the travel interval fall to zero before the wrap.
      c.globalAlpha = .31 * Math.sin(Math.PI * progress) ** 2;
      line(c, [[cx - ux * size, cy - uy * size], [cx - uy * .12, cy + ux * .12],
        [cx + ux * size, cy + uy * size]], '#d9fff0', .075);
    }
    for (const mark of this.riverMarks || []) {
      const { x, y, ux, uy, side, angle, size, phase } = mark;
      c.beginPath();
      if (side) {
        const wave = Math.sin(this.time * TAU / 3.5 + phase);
        const lap = side * wave * .125;
        c.globalAlpha = .16 + wave * .09;
        c.strokeStyle = '#eefbf2'; c.lineWidth = .06;
        c.ellipse(x - uy * lap, y + ux * lap, size, .12, angle, 0, Math.PI);
      } else {
        const progress = (this.time * .43 + phase / TAU) % 1;
        c.globalAlpha = .29 * (1 - progress);
        c.strokeStyle = '#c7f6eb'; c.lineWidth = .045;
        const radius = size + progress * .55;
        c.ellipse(x, y, radius * 1.35, radius, angle, 0, TAU);
      }
      c.stroke();
    }
    c.restore();
  }

  _decoration(c,d,quality,player){
    const sign=this.viewSign??1;
    if(d.kind==='wall'){
      const points=sign<0?d.pts.map(([x,y])=>[-x,-y]):d.pts;
      ellipse(c,.4,.55,Math.max(1,...points.map(p=>Math.abs(p[0]))),1.3,'#263c3b30');
      c.globalAlpha *= 1 - .72 * (d.reveal || 0);
      prism(c,points,d.height,'#a3ad8c','#7c8b79','#65786e');
      const top=points.map(([x,y])=>[x*.84,y*.84*DEPTH-d.height*HEIGHT]);polygon(c,top,'#7e965c');
      if(quality!=='low')for(let i=0;i<points.length;i+=2){const[x,y]=points[i];line(c,[[x,y*DEPTH-d.height*HEIGHT*.1],[x*.8,y*.8*DEPTH-d.height*HEIGHT*.9]],'#65786b',.05);}
      return;
    }
    if(d.kind==='rock'){
      ellipse(c,.3,.35,d.size*1.1,d.size*.5,'#21382d40');prism(c,ringPoints(d.size,6,d.seed),d.height*.55,'#b1b5a0','#8b9a8e','#65786b');return;
    }
    if(d.kind==='bush'){
      const blades = d.blades ??= bushBlades(d);
      const wind = this.time * 1.8, alpha = c.globalAlpha;
      const reveal = obstruction(d, player);
      for (const blade of blades) {
        const { x: dx, y: groundY, height, lean, phase, color } = blade;
        const x = sign * dx, y = sign * groundY * DEPTH;
        const distance = reveal ? Math.hypot(d.x + dx - player.x, d.y + groundY - player.y) : Infinity;
        const press = reveal * (1 - smoothstep(1.5, 3.4, distance));
        const h = height * (1 - .65 * press);
        const tip = x + lean + Math.sin(wind + phase) * .11;
        c.globalAlpha = alpha * (1 - .58 * press);
        polygon(c, [[x-.13,y],[x-.07,y-h*.63],[tip,y-h],[tip+.04,y-h*.48],[x+.13,y]], color);
      }
      c.globalAlpha = alpha;
      return;
    }
    if(d.kind==='tree'){
      const s=d.size,h=d.height;ellipse(c,.6,.65,s*1.55,s*.68,'#203b3445');
      polygon(c,[[-.17,.05],[.24,.04],[.14,-h*.7],[-.04,-h*.77]],'#776c4f');line(c,[[0,-h*.55],[-s*.5,-h*.82]],'#6d6749',.15);
      const base=-h*HEIGHT*.75;
      polygon(c,[[-s,base+.48],[-s*1.16,base-.33],[-s*.55,base-.95],[s*.08,base-1.3],[s*.82,base-.75],[s*1.12,base-.05],[s*.65,base+.5]],'#3e7453');
      polygon(c,[[-s*1.16,base-.33],[-s*.55,base-.95],[s*.08,base-1.3],[s*.2,base-.25],[-s*.25,base+.08]],'#6f9b58');
      polygon(c,[[s*.08,base-1.3],[s*.82,base-.75],[s*1.12,base-.05],[s*.38,base-.12],[s*.2,base-.25]],'#8bad66');
      polygon(c,[[-s*.25,base+.08],[s*.2,base-.25],[s*1.12,base-.05],[s*.65,base+.5]],'#46784c');
      if(quality!=='low'){polygon(c,[[-s*.7,base-.48],[-s*.47,base-.78],[s*.02,base-.87],[-s*.16,base-.5]],'#a0b675');polygon(c,[[s*.42,base-.58],[s*.62,base-.63],[s*.81,base-.38],[s*.52,base-.25]],'#a4b977');}
    }
  }

  _entity(c,e,isPlayer,dt,lift=0){
    if(e.type==='tower'){this._tower(c,e);return;}
    if(e.type==='core'){this._core(c,e);return;}
    if(e.alive===false)return;
    const pal=PALETTE[relativeTeam(e.team,this.paletteViewer)];
    if(e.type==='hero'){
      unitShadow(c,.66,.27,lift,.44);
      if(isPlayer){
        ellipse(c,0,0,.98,.98*DEPTH,'#e9e8a322','#172d35da',.18);
        ellipse(c,0,0,.98,.98*DEPTH,null,'#ffe9a9',.09);
      }
      else ellipse(c,0,0,.65,.65*DEPTH,null,pal.main+'bb',.04);
      const old=this.previous.get(e.id),moving=e.moving||(old&&Math.hypot(e.x-old.x,e.y-old.y)>.001);
      this.previous.set(e.id,{x:e.x,y:e.y});const bob=moving?Math.sin(this.time*11+hash(e.id))*.05:Math.sin(this.time*2.3)*.018;
      const attackLean=(this.viewSign??1)*Math.sin(clamp((e.attackFlash||0)/.24,0,1)*Math.PI)*.12;
      const spinAura=e.heroId==='fighter'?this.vfx.spinAuras.get(e.id):null;
      c.save();c.translate(Math.cos(e.facing||0)*attackLean,bob-lift*HEIGHT);c.rotate(spinAura?Math.sin(spinAura.age*12)*.35:(Math.cos(e.facing||0)*attackLean*.3));this._hero(c,e,moving);c.restore();
      if(e.stunTimer>0){for(let i=0;i<3;i++){const a=this.time*5+i*TAU/3;ellipse(c,Math.cos(a)*.35,-2.7-lift*HEIGHT+Math.sin(a)*.08,.04,.04,'#f7e7a9');}}
      if(e.recallTimer>0){const a=this.time*2;for(let i=0;i<5;i++){const t=a+i*TAU/5;ellipse(c,Math.cos(t)*.7,-.3-((this.time*.7+i*.4)%2),.025,.07,'#aeefff');}}
      return;
    }
    if(e.type==='minion' || e.type==='monster') this._fieldUnit(c,e);
  }

  _tower(c,e){
    const paletteTeam=relativeTeam(e.team,this.paletteViewer),p=PALETTE[paletteTeam];
    ellipse(c,.5,.6,2,1.1,'#263e3e40');prism(c,ringPoints(1.65,8),.32,'#c1c6b0','#9ba58f','#788c7d');prism(c,ringPoints(1.3,8),.24,p.stone,'#9ba9a2','#738a87',.32);
    if(e.alive===false||e.hp<=0){prism(c,ringPoints(.74,5,.3),.6,'#929c95','#687f78','#536b68',.56);polygon(c,[[.15,-.6],[.9,-.4],[.8,.2],[.4,.1]],'#8fa59c');return;}
    prism(c,ringPoints(.73,6),2.2,p.stone,paletteTeam==='red'?'#68565e':'#a4b9bb',paletteTeam==='red'?'#51434e':'#6f919d',.56);
    prism(c,ringPoints(.84,6),.18,p.trim,'#a89c76','#878469',.7);
    prism(c,ringPoints(.85,6),.23,p.trim,'#aaa17a','#7d8d83',2.6);
    for(let i=0;i<3;i++){const x=(i-1)*.35;polygon(c,[[x-.07,-.95],[x+.07,-.95],[x+.07,-1.72],[x-.07,-1.72]],p.dark);}
    ellipse(c,0,-2.34,.65,.21,p.dark,p.main,.08);
    const bob=Math.sin(this.time*2+e.x)*.05;
    c.save();c.translate(0,-2.6+bob);this._crystal(c,.66,1.2,p);c.restore();
    for(const sign of [-1,1])polygon(c,[[sign*.7,-1.96],[sign*1.0,-2.36],[sign*.82,-3.06],[sign*.58,-2.56]],p.stone,p.trim,.045);
    if(e.protected){ellipse(c,0,-1.28,1.25,2.0,'#aff1ff0b',p.main+'48',.025);}
  }

  _crystal(c,w,h,p){
    const glow=c.createRadialGradient(0,-h*.55,.01,0,-h*.55,h*1.1);glow.addColorStop(0,p.main+'77');glow.addColorStop(1,p.main+'00');c.fillStyle=glow;c.fillRect(-h*1.2,-h*1.8,h*2.4,h*2.5);
    polygon(c,[[0,-h],[w*.55,-h*.4],[0,.24],[-w*.55,-h*.4]],p.main);
    polygon(c,[[0,-h],[-w*.55,-h*.4],[0,-h*.2]],p.light);polygon(c,[[0,-h],[w*.55,-h*.4],[0,-h*.2]],p.main);polygon(c,[[0,-h*.2],[w*.55,-h*.4],[0,.24]],p.dark);polygon(c,[[0,-h*.2],[-w*.55,-h*.4],[0,.24]],p.glow);
    line(c,[[0,-h],[-w*.55,-h*.4],[0,.24]],p.light,.025);
  }

  _core(c,e){
    const p=PALETTE[relativeTeam(e.team,this.paletteViewer)];
    ellipse(c,.8,.7,3.3,1.55,'#20383d4d');prism(c,ringPoints(2.7,8),.4,'#adb9a7','#829e93','#6a8d89');prism(c,ringPoints(2.25,8),.3,p.stone,'#a3afa3','#768c87',.4);prism(c,ringPoints(1.7,6),.42,'#9aafa6','#6e9393','#456d7b',.7);
    if(e.alive===false||e.hp<=0){prism(c,ringPoints(.9,5),.65,'#8d9990','#6c837e','#506c6b',1.1);return;}
    ellipse(c,0,-.9,1.7,.6,p.dark,p.trim,.09);ellipse(c,0,-.97,1.35,.42,p.main+'70',p.light,.055);
    c.save();c.translate(0,-1.4+Math.sin(this.time*1.6)*.12);this._crystal(c,2.7,3.4,p);c.restore();
    for(let i=0;i<4;i++){const a=i*Math.PI/2+Math.PI/4,x=Math.cos(a)*1.95,y=Math.sin(a)*1.95*DEPTH;polygon(c,[[x-.22,y-.5],[x+.22,y-.5],[x+.13,y-1.7],[x,y-2],[x-.17,y-1.65]],p.stone,p.trim,.05);}
    for(let i=0;i<7;i++){const a=this.time*.4+i*TAU/7;ellipse(c,Math.cos(a)*1.8,Math.sin(a)*.55-2.1,.035,.035,p.light);}
  }

  _hero(c,e,moving){
    const id=e.heroId||'fighter',s=HERO_STYLE[id]||HERO_STYLE.fighter,team=PALETTE[relativeTeam(e.team||'blue',this.paletteViewer)];
    const face=Math.cos(e.facing||0)>=0?(this.viewSign??1):-(this.viewSign??1); c.save();c.scale(face,1);
    const step=moving?Math.sin(this.time*11+hash(e.id))* .12:0,bulky=id==='tank'?1.2:id==='fighter'?1.12:1;
    c.scale(bulky,1);
    // Layered capes/robes, boots and faceted armour produce silhouettes without bitmaps.
    polygon(c,[[-.4,-1.5],[.25,-1.5],[.55+step,-.23],[.07,-.09],[-.61-step,-.25]],s.dark);
    polygon(c,[[-.38,-1.45],[.04,-1.37],[-.05,-.2],[-.61-step,-.25]],s.cloth);
    polygon(c,[[-.28,-.76],[-.03,-.68],[-.03+step,-.05],[-.31+step,-.04]],'#334349');
    polygon(c,[[.06,-.75],[.32,-.69],[.32-step,-.04],[.09-step,-.02]],'#263842');
    ellipse(c,-.2+step,-.04,.2,.08,'#363b3c');ellipse(c,.24-step,-.02,.2,.08,'#3a4142');
    if(id==='mage'){
      // Outbound Han noblewoman: crimson cloak behind, moon-white Quju skirt + lotus-pink hem + indigo-teal trim + twin team ribbons
      polygon(c,[[-.44,-1.64],[.38,-1.64],[.62+step,-.18],[.08,-.05],[-.62-step,-.20]],s.cloth);
      polygon(c,[[-.30,-1.66],[.26,-1.65],[.46,-.16],[.08,-.03],[-.48,-.19]],s.light);
      polygon(c,[[-.46,-.34],[.44,-.32],[.46,-.16],[.08,-.03],[-.48,-.19]],'#d79aa0');
      line(c,[[-.48,-.18],[.08,-.04],[.46,-.16]],s.trim,.065);
      line(c,[[-.22,-1.62],[.14,-1.28],[.34,-.28]],s.trim,.045);
      line(c,[[-.12,-1.18],[-.22,-.42]],team.main,.055);
      line(c,[[.14,-1.18],[.24,-.40]],team.main,.055);
    }else{
      polygon(c,[[-.34,-1.65],[.27,-1.67],[.42,-.83],[.12,-.65],[-.36,-.85]],s.cloth);
      polygon(c,[[-.3,-1.56],[.04,-1.65],[.18,-1.0],[-.34,-1.08]],s.metal);
      polygon(c,[[.04,-1.65],[.27,-1.56],[.4,-.93],[.18,-1.0]],s.light);
      line(c,[[-.34,-.88],[.32,-.83]],'#bea666',.12);
      polygon(c,[[-.2,-.79],[.06,-.77],[.1,-.4],[-.28,-.44]],s.cloth);
    }
    // Neck, head, hair and visible brow.
    polygon(c,[[-.12,-1.9],[.14,-1.9],[.16,-1.6],[-.09,-1.6]],s.skin);
    ellipse(c,.01,-1.97,.25,.32,s.skin);
    polygon(c,[[-.25,-1.94],[-.26,-2.23],[-.1,-2.39],[.16,-2.36],[.3,-2.1],[.1,-2.18],[-.08,-2.13],[-.13,-1.91]],s.hair);
    line(c,[[.1,-2.05],[.23,-2.05]],'#343b42',.025);
    if(id==='tank'){
      // Bareheaded roaring Fan Kuai: bristling upward black mane + crimson headband & tie ribbons + full beard (NO helmet/horns)
      polygon(c,[[-.26,-2.22],[-.34,-2.52],[-.14,-2.42],[-.02,-2.66],[.10,-2.44],[.28,-2.56],[.24,-2.22]],s.hair);
      line(c,[[-.26,-2.16],[.02,-2.21],[.26,-2.15]],s.red,.075);
      line(c,[[-.24,-2.16],[-.40,-1.96]],s.red,.045);
      polygon(c,[[-.20,-1.88],[.22,-1.86],[.16,-1.60],[-.14,-1.64]],s.hair);
      // Layered Xuan-Tie lamellar pauldron
      polygon(c,[[-.48,-1.68],[-.20,-1.70],[-.36,-1.28],[-.64,-1.26]],s.dark,s.metal,.04);
      // Black-lacquer double-curved great shield (NO oval shield)
      polygon(c,[[-.92,-1.64],[-.66,-1.74],[-.40,-1.60],[-.38,-.44],[-.64,-.34],[-.94,-.46]],s.lacquer,s.red,.065);
      polygon(c,[[-.72,-1.62],[-.58,-1.62],[-.58,-.42],[-.72,-.42]],team.main);
      ellipse(c,-.65,-1.02,.12,.14,s.metal,'#94682a',.035);
      // Straight Han sword with bronze diamond crossguard & steel blade (NO halberd)
      // Lower the complete sword away from the face; rotate around the existing hilt base.
      line(c,[[.42,-1.05],[.59,-.903]],'#2c1f18',.08);
      line(c,[[.65,-1.009],[.505,-.785]],s.metal,.075);
      polygon(c,[[.604,-.941],[.569,-.847],[1.504,-.315],[1.634,-.321],[1.545,-.428]],s.steel,'#7c8894',.025);
      line(c,[[.605,-.887],[1.562,-.358]],'#eef3f8',.025);
    }else if(id==='fighter'){
      // Cheng Yaojin: Xuan-Tie dark iron cuirass + dual 3D brass round chest mirrors + round iron helmet with cheek guards & flowing red plume + wide toothy grin & reddish-brown beard + Xuanhua double axe with blazing orange edge & red tassel (NO bareheaded topknot!)
      // Xuan-Tie dark-iron cuirass + dual brass chest roundels (护心镜) + multi-plate war-skirt with team trim
      polygon(c,[[-.34,-1.64],[.28,-1.65],[.38,-.94],[-.35,-.96]],s.dark,s.light,.03);
      ellipse(c,-.12,-1.34,.11,.11,s.metal,'#ffd67a',.028);
      ellipse(c,.13,-1.34,.11,.11,s.metal,'#ffd67a',.028);
      polygon(c,[[-.22,-.82],[.18,-.82],[.22,-.36],[-.26,-.38]],s.cloth,team.main,.04);
      // Wide toothy grin + reddish-brown beard & curled mustache
      polygon(c,[[-.24,-1.93],[-.18,-1.68],[.15,-1.60],[.25,-1.83],[.02,-1.91]],s.hair);
      line(c,[[-.15,-1.84],[.02,-1.81],[.19,-1.84]],'#3a181c',.06);
      line(c,[[-.12,-1.84],[.16,-1.84]],'#f7f2e6',.035);
      // Round Xuan-Tie iron helmet + brass brow band + cheek guards + flowing multi-strand crimson plume
      polygon(c,[[-.29,-2.08],[-.26,-2.32],[-.08,-2.44],[.14,-2.42],[.29,-2.28],[.31,-2.08]],s.dark,s.light,.03);
      line(c,[[-.29,-2.10],[.01,-2.15],[.30,-2.09]],s.metal,.065);
      ellipse(c,.06,-2.22,.05,.05,s.metal);
      polygon(c,[[-.30,-2.08],[-.20,-2.08],[-.23,-1.82],[-.31,-1.88]],s.dark,s.light,.022);
      polygon(c,[[.20,-2.08],[.30,-2.08],[.29,-1.88],[.21,-1.84]],s.dark,s.light,.022);
      // Brass top finial + flowing flexible red plume (NOT rigid balls)
      polygon(c,[[-.05,-2.42],[.07,-2.42],[.05,-2.52],[-.03,-2.52]],s.metal);
      line(c,[[.01,-2.52],[-.18,-2.66],[-.46,-2.54]],s.redLight,.10);
      line(c,[[.01,-2.52],[-.24,-2.58],[-.50,-2.42]],s.cloth,.075);
      // Xuan-Tie layered pauldron with thin brass trim
      polygon(c,[[-.46,-1.67],[-.22,-1.65],[-.40,-1.14],[-.64,-1.20]],s.dark,s.metal,.035);
      // Bagua Xuanhua wide double-bladed axe + blazing orange glowing edges + brass boss + red axe tassel
      // Carry the complete axe at the right side, below the face (TU @1155517).
      line(c,[[.78,.42],[1.06,-1.46]],s.shaft,.11);
      polygon(c,[[.99,-1.34],[.56,-1.54],[.54,-1.06],[.94,-1.02],[1.13,-.98],[1.54,-1.08],[1.51,-1.56],[1.13,-1.36]],s.steel,'#676b76',.03);
      line(c,[[.57,-1.51],[.54,-1.07]],s.edge,.065);
      line(c,[[1.51,-1.54],[1.54,-1.09]],s.edge,.065);
      ellipse(c,1.04,-1.24,.09,.09,s.metal,'#ffd67a',.025);
      // Flowing red axe tassel hanging below axe collar
      line(c,[[1,-.98],[.9,-.72],[.8,-.52]],s.redLight,.075);
      line(c,[[1,-.98],[.96,-.7],[.9,-.48]],s.cloth,.055);
    }else if(id==='mage'){
      // Wang Zhaojun: snow-white fur collar & hat brim + double black chignon + gold buyao + huadian + cradled pear Pipa (NO crystal staff!)
      polygon(c,[[-.24,-2.16],[-.28,-1.84],[-.40,-1.12],[-.20,-1.24],[-.10,-1.90]],s.hair);
      ellipse(c,-.02,-2.36,.14,.11,s.hair);ellipse(c,-.02,-2.48,.09,.08,s.hair);
      // Snow-white fur hat brim + gold buyao hairpin & crimson huadian
      line(c,[[-.27,-2.18],[.01,-2.28],[.27,-2.17]],s.fur,.12);
      line(c,[[-.04,-2.40],[-.28,-2.50]],s.metal,.04);ellipse(c,-.27,-2.42,.04,.05,'#ffea98');
      ellipse(c,.03,-2.12,.03,.04,'#c8384a');
      // Plush snow-white fur collar around shoulders
      ellipse(c,0,-1.64,.36,.13,s.fur,'#c9cfdd',.03);
      // Crimson cloak sleeves & moon-white wide cuffs cradling Pipa
      polygon(c,[[-.34,-1.60],[-.48,-1.44],[-.34,-1.12],[-.18,-1.24]],s.light,s.fur,.035);
      polygon(c,[[.26,-1.60],[.44,-1.44],[.34,-1.10],[.14,-1.22]],s.light,s.fur,.035);
      // Pear-shaped four-string Pipa diagonally across chest (NO staff)
      c.save();c.translate(.08,-1.22);c.rotate(-.85);
      ellipse(c,0,.04,.19,.24,s.wood,s.woodDeep,.04);
      line(c,[[0,-.18],[0,-.56]],s.woodDeep,.065);
      line(c,[[-.05,.18],[-.02,-.48]],'#ffe9b8',.016);
      line(c,[[.00,.18],[.00,-.48]],'#ffe9b8',.016);
      line(c,[[.05,.18],[.02,-.48]],'#ffe9b8',.016);
      c.restore();
    }else if(id==='marksman'){
      // Li Guang: Han black-lacquer cap + dual tiger-striped pheasant feathers + frosted sideburns + asymmetric left pauldron + right-hip quiver + black-lacquer recurve horn bow (NO grass-green / bun / single white feather!)
      // Frosted grey sideburns & short goatee
      line(c,[[-.22,-2.04],[-.20,-1.86]],s.hairHi,.045);line(c,[[.21,-2.04],[.19,-1.86]],s.hairHi,.045);
      polygon(c,[[-.05,-1.74],[.06,-1.74],[.01,-1.60]],s.hair);
      // Han black-lacquer military cap + brass rivet + dual long tiger-striped pheasant feathers
      polygon(c,[[-.25,-2.18],[-.22,-2.34],[.12,-2.36],[.26,-2.18]],s.cap,s.metal,.025);
      polygon(c,[[-.14,-2.32],[-.10,-2.52],[.06,-2.52],[.10,-2.32]],s.cap);
      ellipse(c,-.08,-2.36,.04,.04,s.metal);
      line(c,[[-.08,-2.48],[-.34,-2.72],[-.58,-2.66]],s.pheasant,.065);
      line(c,[[-.38,-2.70],[-.58,-2.66]],s.pheasantTip,.055);
      line(c,[[.04,-2.48],[-.22,-2.80],[-.48,-2.78]],s.pheasant,.065);
      line(c,[[-.26,-2.79],[-.48,-2.78]],s.pheasantTip,.055);
      // Asymmetric left leather/iron lamellar pauldron & teal sleeve
      polygon(c,[[-.44,-1.66],[-.20,-1.66],[-.34,-1.28],[-.56,-1.32]],s.leather,'#59616b',.04);
      // Right-back hip leather quiver with white-fletched arrows
      polygon(c,[[.18,-1.18],[.34,-1.22],[.44,-.76],[.26,-.72]],s.leather,s.metal,.03);
      line(c,[[.22,-1.20],[.18,-1.44]],'#f4f1e8',.04);line(c,[[.30,-1.22],[.30,-1.46]],'#f4f1e8',.04);
      // Black-lacquer recurve horn bow with ivory bone tips, vermilion silk grip & white-fletched arrow
      c.save();c.translate(.56,-1.30);
      c.beginPath();c.moveTo(-.02,-.84);c.quadraticCurveTo(.32,-.44,.14,0);c.quadraticCurveTo(.32,.44,-.02,.84);
      c.strokeStyle=s.lacquer;c.lineWidth=.085;c.stroke();
      line(c,[[-.02,-.84],[.10,-.92]],s.bone,.065);line(c,[[-.02,.84],[.10,.92]],s.bone,.065);
      line(c,[[.14,-.14],[.14,.14]],s.silk,.09);
      line(c,[[-.02,-.82],[-.18,0],[-.02,.82]],'#f2ead6',.025);
      line(c,[[-.18,0],[.66,0]],'#c8a870',.038);polygon(c,[[.66,0],[.50,-.07],[.50,.07]],'#8f98a3');
      line(c,[[-.18,0],[-.06,-.06]],'#f4f1e8',.03);line(c,[[-.18,0],[-.06,.06]],'#f4f1e8',.03);
      c.restore();
    }else{
      // Jing Ke: bareheaded open face + topknot with white hair-tie + 4 loose locks (NO purple hood! NO black mask!) + long white-to-ink scarf + diagonal Dukang scroll tube + asymmetric cyan-steel reverse-grip main dagger & short plain-steel offhand dagger
      // Topknot bun + white cloth hair-tie ring & trailing ribbons
      ellipse(c,-.06,-2.38,.12,.11,s.hair);
      line(c,[[-.16,-2.34],[.05,-2.38]],s.light,.055);
      line(c,[[-.14,-2.34],[-.34,-2.12]],s.light,.04);
      // Long asymmetric white-to-ink neck scarf trailing back
      line(c,[[-.12,-1.66],[.14,-1.66]],s.light,.10);
      polygon(c,[[-.14,-1.64],[-.46,-1.44],[-.76,-.92],[-.58,-.86],[-.30,-1.34],[-.08,-1.56]],s.light);
      polygon(c,[[-.58,-.86],[-.76,-.92],[-.96,-.48],[-.76,-.44]],s.ink);
      // Diagonal vermilion-brown Dukang map scroll tube with bronze caps across back
      line(c,[[-.38,-1.56],[.30,-1.06]],s.tube,.11);
      ellipse(c,-.38,-1.56,.06,.06,s.bronze);ellipse(c,.30,-1.06,.06,.06,s.bronze);
      // Lean ink-purple sleeves
      polygon(c,[[-.36,-1.58],[-.56,-1.20],[-.40,-1.12],[-.18,-1.36]],s.cloth);
      polygon(c,[[.26,-1.58],[.46,-1.14],[.62,-1.20],[.44,-1.60]],s.cloth);
      // Left hand: short plain-steel offhand dagger
      line(c,[[-.54,-1.16],[-.64,-.96]],'#3e2e26',.065);
      polygon(c,[[-.64,-.96],[-.80,-.60],[-.50,-.88]],s.plain,'#5e7a82',.02);
      // Right hand: longer poisoned cyan-steel reverse-grip main dagger + cold-white edge
      line(c,[[.56,-1.16],[.70,-1.36]],'#3e2e26',.075);
      polygon(c,[[.70,-1.36],[1.06,-1.96],[.58,-1.48]],s.metal,s.edge,.028);
    }
    c.restore();
  }

  _fieldUnit(c,e) {
    const paletteTeam=relativeTeam(e.team,this.paletteViewer),key = `${e.type}:${e.variant}:${paletteTeam}`;
    let entry = this.fieldModels.get(key);
    if (!entry) {
      entry = {model:buildFieldUnit(e.type,e.variant,paletteTeam), sprites:new Map()};
      this.fieldModels.set(key,entry);
    }
    const variant=entry.model.variant, old=this.previous.get(e.id);
    const moving=old && Math.hypot(e.x-old.x,e.y-old.y)>.001;
    const angle=Math.round((Math.PI/2-(e.facing || 0))*8/TAU)+(this.viewSign===-1?4:0);
    const facing=(angle%8+8)%8;
    const airborne=variant==='glimwing' || variant==='abyss_drake';
    const speed=variant==='glimwing' ? 16 : variant==='abyss_drake' ? 3 : 8;
    const phase=(this.time+(e.id || 0))*speed;
    const attack=e.attackFlash>0, frame=attack ? Math.min(3,Math.floor(4*clamp(1-e.attackFlash/.24,0,1)))
      : moving || airborne || variant==='super' || variant==='ranged' ? (Math.floor(phase*4/TAU)%4+4)%4 : 0;
    const action=attack ? 'attack' : moving ? 'walk' : 'idle';
    const poseKey=`${facing}:${action}:${frame}`;
    let sprite=entry.sprites.get(poseKey);
    if (!sprite) {
      const cycle=(frame+.5)*TAU/4;
      const pose=fieldUnitPose(variant,{walk:cycle,move:action==='walk'?1:0,
        atk:attack?(frame+.5)/4:-1,t:cycle/speed});
      if (variant==='super') {
        // Warm each cached pose to the sampled wind phase with the shared solver.
        const states=[];
        for (let i=0;i<24;i++) pose.standards=standardPose(states,1/60,cycle/speed+(i-23)/60,action==='walk'?1:0);
      }
      sprite=fieldSprite(entry.model,facing*TAU/8,pose);
      entry.sprites.set(poseKey,sprite);
    }
    const worldScale=fieldUnitScale(e.type,e.variant),scale=worldScale/SPRITE_DENSITY;
    this.previous.set(e.id,{x:e.x,y:e.y,barHeight:.18-sprite.top*scale});
    const radius=e.radius || .6;
    // The moth is modeled hovering (belly at y=.68 before pose bob).
    // Grounded field poses lift the root to keep the feet planted during the gait.
    const lift = variant === 'glimwing' ? (.68 + sprite.lift) * worldScale : 0;
    unitShadow(c,radius*.86,radius*.42,lift,.33);
    if (e.type==='minion' && e.alive)
      ellipse(c,0,0,radius*1.15,radius*1.15*DEPTH,null,TEAM[paletteTeam],.085);
    c.drawImage(sprite.canvas,sprite.left*scale,sprite.top*scale,
      sprite.canvas.width*scale,sprite.canvas.height*scale);
  }

  _drawAim(c,p,world,aim){
    const g=aimGeometry(aim,p,world.entities||[]);
    if(!g)return;
    this.lastAimType=g.castType;
    c.save();
    if(g.castType==='direction'){
      c.translate(g.x,g.y);c.rotate(g.yaw);
      c.fillStyle=g.color+'2e';c.fillRect(0,-g.width/2,g.range,g.width);
      c.strokeStyle=g.bright;c.lineWidth=.09;c.strokeRect(0,-g.width/2,g.range,g.width);
      c.strokeStyle=g.bright;c.lineWidth=.07;
      for(const f of [.35,.65,.88]){const x=g.range*f;c.beginPath();c.moveTo(x-.45,-g.width*.3);c.lineTo(x,0);c.lineTo(x-.45,g.width*.3);c.stroke();}
    }else if(g.castType==='cone'){
      const half=g.angle*.5;
      c.beginPath();c.moveTo(g.x,g.y);c.arc(g.x,g.y,g.range,g.yaw-half,g.yaw+half);c.closePath();
      c.fillStyle=g.color+'2e';c.fill();c.strokeStyle=g.bright;c.lineWidth=.09;c.stroke();
    }else if(g.castType==='position'){
      ellipse(c,g.x,g.y,g.range,g.range,g.color+'12',g.color+'b0',.08);
      ellipse(c,g.targetX,g.targetY,g.radius,g.radius,g.color+'36',g.bright,.1);
      ellipse(c,g.targetX,g.targetY,g.radius*.45,g.radius*.45,g.bright+'28');
    }else if(g.castType==='target'){
      ellipse(c,g.x,g.y,g.range,g.range,g.color+'10',g.color+'b0',.08);
      if(g.targetEntity){
        const te=g.targetEntity,tr=(te.radius||.75)+.75;
        line(c,[[g.x,g.y],[te.x,te.y]],g.bright,.14);
        ellipse(c,te.x,te.y,tr,tr,g.color+'24',g.bright,.11);
      }
    }else{
      const r=Math.max(1.4,g.radius);
      ellipse(c,g.x,g.y,r,r,g.color+'2c',g.bright,.1);
      ellipse(c,g.x,g.y,r*.5,r*.5,g.bright+'22');
    }
    c.restore();
  }

  _drawVfxGround(c,world,playerTeam){
    const vfx=this.vfx;
    for(const d of vfx.decals){
      if(d.delay>0)continue;
      const t=clamp(d.age/Math.max(.001,d.life),0,1);
      c.save();
      if(d.kind==='telegraph'){
        c.globalAlpha=d.hostile?.9:.75;
        ellipse(c,d.x,d.y,d.radius,d.radius,null,d.color,.11);
        const fillR=d.radius*clamp(t,.08,1);
        c.globalAlpha=d.hostile?(.18+.22*t):(.13+.16*t);
        ellipse(c,d.x,d.y,fillR,fillR,d.color);
      }else if(d.kind==='cracks'){
        c.globalAlpha=(1-clamp((t-.65)/.35,0,1))*.88;
        c.translate(d.x,d.y);c.rotate(d.rot||0);
        for(let i=0;i<8;i++){
          const a=i*TAU/8+(i%2?.15:-.1),r=d.radius;
          const pts=[[0,0],[Math.cos(a+.08)*r*.4,Math.sin(a+.08)*r*.4],[Math.cos(a-.06)*r*.75,Math.sin(a-.06)*r*.75],[Math.cos(a)*r,Math.sin(a)*r]];
          if(d.under)line(c,pts,d.under,.14);
          line(c,pts,d.color,.065);
        }
      }else if(d.kind==='shieldMark'){
        const a=clamp(t/.08,0,1)*(1-clamp((t-.62)/.38,0,1));
        c.globalAlpha=a*.9;c.translate(d.x,d.y);c.rotate(d.rot||0);
        const r=d.radius;
        c.beginPath();c.moveTo(0,-r*.9);c.quadraticCurveTo(r*.78,-r*.6,r*.66,.08*r);c.quadraticCurveTo(r*.52,r*.66,0,r*.92);c.quadraticCurveTo(-r*.52,r*.66,-r*.66,.08*r);c.quadraticCurveTo(-r*.78,-r*.6,0,-r*.9);c.closePath();
        c.fillStyle=(d.under||'#2e2218')+'88';c.fill();c.strokeStyle=d.color;c.lineWidth=.14;c.stroke();
        line(c,[[0,-r*.75],[0,r*.8]],d.color,.09);line(c,[[-r*.48,-r*.08],[r*.48,-r*.08]],d.color,.09);
      }else if(d.kind==='streak'){
        c.globalAlpha=(1-clamp((t-.35)/.65,0,1))*.75;
        c.translate(d.x,d.y);c.rotate(d.rot||0);
        c.fillStyle=d.color+'55';c.fillRect(-d.length/2,-d.width/2,d.length,d.width);
        c.fillStyle=d.color+'bb';c.fillRect(-d.length/2,-d.width*.18,d.length,d.width*.36);
      }else if(d.kind==='moon'){
        const a=clamp(t/.12,0,1)*(1-clamp((t-.68)/.32,0,1));
        c.globalAlpha=a*.85;c.translate(d.x,d.y);c.rotate(d.rot||0);
        ellipse(c,0,0,d.radius,d.radius,null,d.color+'88',.07);
        c.beginPath();c.arc(0,0,d.radius*.7,Math.PI*.25,Math.PI*1.75);c.arc(d.radius*.26,0,d.radius*.54,Math.PI*1.65,Math.PI*.35,true);c.closePath();
        c.fillStyle=d.color;c.fill();
      }else if(d.kind==='swirl'){
        c.globalAlpha=clamp(t/.15,0,1)*(1-clamp((t-.85)/.15,0,1))*.82;
        c.translate(d.x,d.y);c.rotate(d.age*(d.spin||2.5));
        for(let arm=0;arm<4;arm++){
          const base=arm*TAU/4,pts=[];
          for(let i=0;i<=12;i++){const k=i/12,ang=base+k*Math.PI*1.35,rad=d.radius*(.15+.8*k);pts.push([Math.cos(ang)*rad,Math.sin(ang)*rad]);}
          line(c,pts,d.color,.085);
        }
      }else if(d.kind==='ring'||d.kind==='ripple'){
        const rad=(d.radius0??d.radius*.3)+(d.radius-(d.radius0??d.radius*.3))*t;
        c.globalAlpha=(1-t)*.88;
        ellipse(c,d.x,d.y,rad,rad,null,d.color,.1);
        if(d.kind==='ripple')ellipse(c,d.x,d.y,rad*.7,rad*.7,null,d.color,.065);
      }else if(d.kind==='inkStroke'){
        c.globalAlpha=clamp(t/.06,0,1)*(1-clamp((t-.65)/.35,0,1))*.92;
        c.translate(d.x,d.y);c.rotate(d.rot||0);
        const hl=d.length*.5,hw=(d.width||1)*.5;
        c.fillStyle=d.color||'#0e0a16';
        c.beginPath();c.moveTo(-hl,0);c.quadraticCurveTo(-hl*.2,-hw,hl,-hw*.14);c.quadraticCurveTo(hl*.2,hw,-hl,0);c.closePath();c.fill();
        if(d.edge){c.strokeStyle=d.steel||d.edge;c.lineWidth=Math.max(.06,hw*.24);c.beginPath();c.moveTo(-hl*.88,0);c.lineTo(hl*.9,0);c.stroke();}
      }else if(d.kind==='inkBlot'){
        c.globalAlpha=clamp(t/.08,0,1)*(1-clamp((t-.68)/.32,0,1))*.82;
        ellipse(c,d.x,d.y,d.radius,d.radius*.86,d.color||'#0e0a16');
      }else if(d.kind==='scroll'){
        const unroll=clamp(d.age/Math.max(.05,d.unrollDur||.3),.08,1);
        c.globalAlpha=clamp(t/.08,0,1)*(1-clamp((t-.72)/.28,0,1))*.92;
        const curLen=(d.length||4)*unroll,hw=(d.width||2)*.5;
        c.translate(d.startX??d.x,d.startY??d.y);c.rotate(d.rot||0);
        c.fillStyle=d.color||'#cdbf88';c.fillRect(0,-hw,curLen,hw*2);
        c.strokeStyle='#3c2a18';c.lineWidth=.09;c.strokeRect(0,-hw,curLen,hw*2);
        c.strokeStyle=d.ink||'#0e0a16';c.lineWidth=.07;
        c.beginPath();c.moveTo(curLen*.12,hw*.3);c.quadraticCurveTo(curLen*.4,-hw*.4,curLen*.82,hw*.2);c.stroke();
        c.fillStyle=d.cinnabar||'#c8322a';c.fillRect(curLen*.72,-hw*.55,Math.min(.42,curLen*.16),Math.min(.42,hw*.5));
      }else if(d.kind==='coneScorch'){
        const a=clamp(t/.06,0,1)*(1-clamp((t-.55)/.45,0,1));
        const half=(d.angle||1.92)*.5,a0=(d.yaw||0)-half,a1=(d.yaw||0)+half;
        c.globalAlpha=a*.82;
        c.beginPath();c.moveTo(d.x,d.y);c.arc(d.x,d.y,d.radius,a0,a1);c.closePath();
        c.fillStyle=(d.under||'#26100e')+'78';c.fill();
        c.fillStyle=(d.color||'#ff5a1e')+'42';c.fill();
        c.beginPath();c.arc(d.x,d.y,d.radius*.96,a0,a1);c.strokeStyle=d.hot||'#ffae38';c.lineWidth=.15;c.stroke();
      }
      c.restore();
    }
    for(const aura of vfx.orbitShields.values()){
      const hostile=aura.team!==playerTeam;
      ellipse(c,aura.x,aura.y,aura.radius,aura.radius,null,hostile?VFX_PALETTES.common.teleEnemy+'99':VFX_PALETTES.tank.accent+'99',.08);
    }
    for(const ca of vfx.critAuras.values()){
      const pulse=1+Math.sin(ca.age*8)*.08;
      ellipse(c,ca.x,ca.y,1.15*pulse,1.15*pulse,VFX_PALETTES.marksman.hot+'1c',VFX_PALETTES.marksman.accent,.08);
    }
    for(const sa of vfx.spinAuras.values()){
      const hostile=sa.team!==playerTeam,PF=VFX_PALETTES.fighter;
      ellipse(c,sa.x,sa.y,sa.radius,sa.radius,PF.dark+'38',hostile?VFX_PALETTES.common.teleEnemy:PF.glow,.1);
    }
  }

  _drawVfxAir(c){
    const vfx=this.vfx, yawOffset=this.viewSign===-1?Math.PI:0;
    const proj=(x,y,h=0)=>{const s=this.worldToScreen(x,y,false);return{x:s.x,y:s.y-h*this.scale*HEIGHT};};
    const drawPlate=(sx,sy,sz,col,col2)=>{
      c.save();c.translate(sx,sy);
      polygon(c,[[0,-sz*.9],[sz*.62,-sz*.55],[sz*.54,sz*.35],[0,sz*.9],[-sz*.54,sz*.35],[-sz*.62,-sz*.55]],col+'bb',col2||'#fff3cc',Math.max(1.5,sz*.08));
      c.restore();
    };
    // 1. Fan Kuai s2 3 orbiting shield plates
    for(const aura of vfx.orbitShields.values()){
      const appear=clamp(aura.age*5,0,1);
      for(let i=0;i<aura.plates;i++){
        const a=aura.phase+aura.age*aura.angularSpeed+i*TAU/aura.plates;
        const p=proj(aura.x+Math.cos(a)*aura.orbitRadius,aura.y+Math.sin(a)*aura.orbitRadius,1.05);
        drawPlate(p.x,p.y,this.scale*.65*appear,VFX_PALETTES.tank.hot,VFX_PALETTES.tank.glow);
      }
    }
    // 1b. Cheng Yaojin ult continuous 3s whirlwind (inverted cone + dual counter-rotating 12 rad/s axe halos)
    for(const sa of vfx.spinAuras.values()){
      const PF=VFX_PALETTES.fighter,coneH=sa.coneHeight||2.1;
      c.save();
      for(let lv=0;lv<4;lv++){
        const frac=lv/3,rad=(.55+frac*(sa.radius*.62-.55))*this.scale;
        const lp=proj(sa.x,sa.y,.25+frac*(coneH-.25));
        c.globalAlpha=.42+frac*.18;
        ellipse(c,lp.x,lp.y,rad,rad*DEPTH,null,lv%2===0?PF.spinOrange:PF.glow,Math.max(2,this.scale*.08));
      }
      const loAng=sa.phase+sa.age*(sa.haloSpeed||12),hiAng=sa.phase-sa.age*(sa.haloSpeed||12)+1.25;
      const pLo=proj(sa.x,sa.y,.85),pHi=proj(sa.x,sa.y,1.3);
      for(let b=0;b<2;b++){
        const la=loAng+b*Math.PI,ha=hiAng+b*Math.PI;
        c.save();c.globalAlpha=.86;c.translate(pLo.x,pLo.y);c.scale(1,DEPTH);
        c.beginPath();c.arc(0,0,sa.radius*.82*this.scale,la-1.2,la+1.2);c.strokeStyle=PF.glow;c.lineWidth=Math.max(4,this.scale*.3);c.lineCap='round';c.stroke();
        c.beginPath();c.arc(0,0,sa.radius*.92*this.scale,la-1.05,la+1.05);c.strokeStyle=PF.hot;c.lineWidth=Math.max(2,this.scale*.12);c.stroke();
        c.restore();
        c.save();c.globalAlpha=.8;c.translate(pHi.x,pHi.y);c.scale(1,DEPTH);
        c.beginPath();c.arc(0,0,sa.radius*.86*this.scale,ha-1.15,ha+1.15);c.strokeStyle=PF.hot;c.lineWidth=Math.max(3.5,this.scale*.24);c.lineCap='round';c.stroke();
        c.beginPath();c.arc(0,0,sa.radius*.95*this.scale,ha-.95,ha+.95);c.strokeStyle='#fff4cc';c.lineWidth=Math.max(1.8,this.scale*.1);c.stroke();
        c.restore();
      }
      c.restore();
    }
    // 2. Ribbons
    for(const rb of vfx.ribbons){
      const t=clamp(rb.age/Math.max(.001,rb.life),0,1);
      const p0=proj(rb.x0,rb.z0,rb.y0??.8),p1=proj(rb.x1,rb.z1,rb.y1??.8);
      c.save();c.globalAlpha=(1-t)*.8;c.strokeStyle=rb.color;c.lineWidth=Math.max(2,(rb.width||.4)*this.scale*(1-t*.35));c.lineCap='round';
      c.beginPath();c.moveTo(p0.x,p0.y);c.lineTo(p1.x,p1.y);c.stroke();c.restore();
    }
    // 3. Shapes
    for(const s of vfx.shapes){
      if(s.delay>0)continue;
      const t=clamp(s.age/Math.max(.001,s.life),0,1),a=clamp(t/.1,0,1)*(1-clamp((t-.65)/.35,0,1));
      const p=proj(s.x,s.z,s.y||0);
      c.save();c.globalAlpha=a;
      if(s.kind==='shieldPlate'){
        const sc=((s.scale0||1.8)+((s.scale1||2.4)-(s.scale0||1.8))*t)*.38*this.scale;
        drawPlate(p.x,p.y,sc,s.color,s.color2);
      }else if(s.kind==='slashWave'||s.kind==='groundWave'){
        const sc=((s.scale0||1.0)+((s.scale1||1.8)-(s.scale0||1.0))*t)*this.scale;
        c.translate(p.x,p.y);c.rotate((s.yaw||0)+yawOffset);
        c.beginPath();c.arc(0,0,sc*.7,-Math.PI*.48,Math.PI*.48);c.strokeStyle=s.color;c.lineWidth=Math.max(2.5,sc*.18);c.lineCap='round';c.stroke();
      }else if(s.kind==='hoop'){
        const sc=((s.scale0||.4)+((s.scale1||1.6)-(s.scale0||.4))*t)*this.scale;
        ellipse(c,p.x,p.y,sc,s.vertical?sc:sc*DEPTH,null,s.color,Math.max(2,this.scale*.09));
      }else if(s.kind==='s2WellHoop'){
        const sc=s.radius*(1-.72*t*t)*this.scale;
        const hp=proj(s.x,s.z,.7+t*.6);
        c.globalAlpha=.92;ellipse(c,hp.x,hp.y,sc,sc*DEPTH,null,s.color,Math.max(2.5,this.scale*.1));
        for(let i=0;i<4;i++){
          const ang=s.phase+s.age*(4+t*6)+i*TAU/4;
          const gp=proj(s.x+Math.cos(ang)*s.radius*(1-.72*t*t),s.z+Math.sin(ang)*s.radius*(1-.72*t*t),.75+t*.6);
          ellipse(c,gp.x,gp.y,this.scale*.22,this.scale*.22,s.accent,'#ffffff',1.5);
        }
      }else if(s.kind==='pillar'){
        const rad=((s.radius0||.4)+((s.radius1||.18)-(s.radius0||.4))*t)*this.scale;
        const h=(s.height||5.5)*this.scale*HEIGHT;
        c.globalAlpha=(1-clamp((t-.4)/.6,0,1))*.85;
        const gr=c.createLinearGradient(p.x,p.y,p.x,p.y-h);gr.addColorStop(0,s.color);gr.addColorStop(.65,s.color2||s.color);gr.addColorStop(1,'rgba(255,255,255,0)');
        c.fillStyle=gr;c.fillRect(p.x-rad,p.y-h,rad*2,h);
      }else if(s.kind==='sonicWave'){
        const sc=(s.width||1.3)*this.scale*1.05;
        const tail=proj(s.startX+(s.x-s.startX)*.35,s.startY+(s.z-s.startY)*.35,1.25);
        c.strokeStyle=s.accent;c.lineWidth=Math.max(2.5,this.scale*.22);c.globalAlpha=.65;c.beginPath();c.moveTo(tail.x,tail.y);c.lineTo(p.x,p.y);c.stroke();
        for(let ei=0;ei<=(s.echo||2);ei++){
          const lag=ei*(s.echoGap||.56),ep=proj(s.x-s.dirX*lag,s.z-s.dirY*lag,1.25);
          c.save();c.globalAlpha=(1-ei*.3)*(1-clamp((t-.82)/.18,0,1));c.translate(ep.x,ep.y);c.rotate((s.yaw||0)+yawOffset);
          c.beginPath();c.arc(0,0,sc*(1-ei*.08),-Math.PI*.48,Math.PI*.48);c.strokeStyle=ei===0?s.color:s.color2;c.lineWidth=Math.max(3,this.scale*(.18-ei*.03));c.lineCap='round';c.stroke();c.restore();
        }
      }else if(s.kind==='goose'){
        const sc=((s.scale0||1.2)+((s.scale1||1.6)-(s.scale0||1.2))*t)*this.scale*.62;
        c.translate(p.x,p.y);c.rotate(s.diving?Math.PI*.68:(s.yaw||0));
        polygon(c,[[sc*.9,0],[sc*.1,-sc*.16],[-sc*.45,-sc*.9],[-sc*.22,-sc*.12],[-sc*.85,-sc*.18],[-sc*.65,0],[-sc*.85,sc*.18],[-sc*.22,sc*.12],[-sc*.45,sc*.9],[sc*.1,sc*.16]],s.color,s.color2,1.5);
      }else if(s.kind==='dagger'){
        const sc=(s.scale||.86)*this.scale*.55;
        const tail=proj(s.startX+(s.x-s.startX)*.32,s.startY+(s.z-s.startY)*.32,1.12);
        c.strokeStyle=s.trailColor||VFX_PALETTES.assassin.glow;c.lineWidth=Math.max(2,this.scale*.11);c.globalAlpha=.72;c.beginPath();c.moveTo(tail.x,tail.y);c.lineTo(p.x,p.y);c.stroke();
        c.globalAlpha=.96;c.translate(p.x,p.y);c.rotate((s.yaw||0)+yawOffset);
        polygon(c,[[sc,0],[0,-sc*.28],[-sc*.75,0],[0,sc*.28]],s.color,s.color2,1.5);
      }else if(s.kind==='stuckDagger'){
        const sc=(s.scale||.86)*this.scale*.48;c.globalAlpha=1-clamp((t-.65)/.35,0,1);
        c.translate(p.x,p.y);c.rotate((s.yaw||0)+.65);
        polygon(c,[[sc,0],[0,-sc*.24],[-sc*.7,0],[0,sc*.24]],s.color2,s.color,1.2);
      }else if(s.kind==='inkVortex'){
        const va=clamp(t/.1,0,1)*(1-clamp((t-.72)/.28,0,1));
        c.globalAlpha=va*.88;
        for(let lv=0;lv<4;lv++){
          const lp=proj(s.x,s.z,.25+lv*.7),rad=(s.radius||1.45)*(.55+lv*.22)*(1-t*.25)*this.scale;
          ellipse(c,lp.x,lp.y,rad,rad*DEPTH,null,lv%2===0?(s.color||'#0e0a16'):(s.edge||'#8a5cf0'),Math.max(2,this.scale*.09));
        }
      }else if(s.kind==='vertSlash'){
        const sc=((s.scale0||1.75)+((s.scale1||2.1)-(s.scale0||1.75))*t)*this.scale*.82;
        c.translate(p.x,p.y);c.rotate((s.yaw||0)-Math.PI*.42);
        c.beginPath();c.arc(0,0,sc,-Math.PI*.46,Math.PI*.46);c.strokeStyle=s.color2||'#bfe9e2';c.lineWidth=Math.max(4,sc*.18);c.lineCap='round';c.stroke();
        c.beginPath();c.arc(0,0,sc*.9,-Math.PI*.42,Math.PI*.42);c.strokeStyle='#ffffff';c.lineWidth=Math.max(2,sc*.08);c.stroke();
      }else if(s.kind==='heavyArrow'){
        const sc=(s.scale||2.0)*this.scale*.44;
        const tail=proj(s.startX+(s.x-s.startX)*.25,s.startY+(s.z-s.startY)*.25,1.38);
        c.strokeStyle=s.color||'#fbfaf4';c.lineWidth=Math.max(3,(s.ribbonWidth||1.25)*this.scale*.28);c.globalAlpha=.78;c.beginPath();c.moveTo(tail.x,tail.y);c.lineTo(p.x,p.y);c.stroke();
        c.globalAlpha=.98;c.translate(p.x,p.y);c.rotate((s.yaw||0)+yawOffset);
        polygon(c,[[sc*1.1,0],[sc*.3,-sc*.34],[sc*.45,0],[sc*.3,sc*.34]],s.color,s.color2,1.5);
        line(c,[[-sc*.95,0],[sc*.5,0]],s.color,Math.max(2.5,sc*.14));
      }else if(s.kind==='stuckArrow'){
        const sc=(s.scale||2.0)*this.scale*.38;c.globalAlpha=1-clamp((t-.68)/.32,0,1);
        c.translate(p.x,p.y);c.rotate((s.yaw||0)+.65);
        line(c,[[-sc*.8,0],[sc*.7,0]],s.color,Math.max(2,sc*.12));
        polygon(c,[[sc*.9,0],[sc*.35,-sc*.22],[sc*.35,sc*.22]],s.color,s.color2,1);
      }else if(s.kind==='bowArc'){
        const sc=((s.scale0||1.15)+((s.scale1||1.65)-(s.scale0||1.15))*t)*this.scale*.68;
        c.translate(p.x,p.y);c.rotate(s.upward?-Math.PI/2:(s.yaw||0));
        c.beginPath();c.arc(-sc*.25,0,sc,-Math.PI*.42,Math.PI*.42);c.strokeStyle=s.color;c.lineWidth=Math.max(2.5,sc*.12);c.stroke();
      }else if(s.kind==='skyArrow'||s.kind==='rainArrow'){
        const sp=Math.hypot(s.vx||0,s.vy||0,s.vz||0)||1,sc=(s.scale||1.2)*1.5;
        const p0=proj(s.x-(s.vx||0)/sp*sc,s.z-(s.vz||0)/sp*sc,Math.max(0,(s.y||0)-(s.vy||0)/sp*sc));
        c.strokeStyle=s.color||'#fbfaf4';c.lineWidth=Math.max(2,this.scale*.08);c.lineCap='round';c.beginPath();c.moveTo(p0.x,p0.y);c.lineTo(p.x,p.y);c.stroke();
        ellipse(c,p.x,p.y,Math.max(2,this.scale*.09),Math.max(2,this.scale*.09),s.color2||'#2ee096');
      }else if(s.kind==='axeArc'){
        const half=(s.angle||1.92)*.5,yaw=(s.yaw||0)+yawOffset,grow=s.spin?(.45+.55*clamp(t/.35,0,1)):1;
        const rMid=((s.radius0||1.2)+(s.radius1||4.8))*.5*grow*this.scale;
        const band=Math.max(3,((s.radius1||4.8)-(s.radius0||1.2))*grow*this.scale*.55);
        const tilt=s.tilt||0;
        c.translate(p.x,p.y);c.rotate(Math.abs(tilt)>.4?tilt*.55:0);
        c.scale(1,Math.abs(tilt)>.4?.78:DEPTH);
        c.beginPath();c.arc(0,0,rMid,yaw-half,yaw+half);c.strokeStyle=s.color;c.lineWidth=band;c.lineCap='round';c.stroke();
        if(s.color2){c.beginPath();c.arc(0,0,rMid+band*.25,yaw-half*.9,yaw+half*.9);c.strokeStyle=s.color2;c.lineWidth=Math.max(2,band*.42);c.stroke();}
      }
      c.restore();
    }
    // 4. Particles
    for(const ptc of vfx.particles){
      if(ptc.delay>0)continue;
      const t=clamp(ptc.age/Math.max(.001,ptc.life),0,1);
      const sz=((ptc.size0??.3)+((ptc.size1??.1)-(ptc.size0??.3))*t)*this.scale*.55;
      const a=clamp(t/.08,0,1)*(1-clamp((t-.55)/.45,0,1));
      const p=proj(ptc.x,ptc.z,ptc.y||0);
      c.save();c.globalAlpha=a;
      if(ptc.kind==='dust'||ptc.kind==='sand'||ptc.kind==='inkSmoke'){
        ellipse(c,p.x,p.y,sz,sz*.75,ptc.color+'bb');
      }else if(ptc.kind==='inkDot'||ptc.kind==='stone'||ptc.kind==='debris'||ptc.kind==='rock'||ptc.kind==='bronze'||ptc.kind==='ember'||ptc.kind==='mote'){
        ellipse(c,p.x,p.y,Math.max(1.8,sz),Math.max(1.8,sz),ptc.color);
      }else if(ptc.kind==='glint'){
        c.translate(p.x,p.y);c.rotate(ptc.rot||0);
        c.strokeStyle=ptc.color||'#ffffff';c.lineWidth=Math.max(2,sz*.2);
        c.beginPath();c.moveTo(-sz*1.3,0);c.lineTo(sz*1.3,0);c.moveTo(0,-sz*1.3);c.lineTo(0,sz*1.3);c.stroke();
      }else if(ptc.kind==='flash'){
        ellipse(c,p.x,p.y,sz*1.1,sz*1.1,ptc.color2||ptc.color);ellipse(c,p.x,p.y,sz*.45,sz*.45,'#ffffff');
      }else if(ptc.kind==='crescent'){
        c.translate(p.x,p.y);c.rotate(ptc.rot||0);
        c.beginPath();c.arc(0,0,sz*1.1,-Math.PI*.48,Math.PI*.48);c.strokeStyle=ptc.color;c.lineWidth=Math.max(2.5,sz*.25);c.lineCap='round';c.stroke();
      }else if(ptc.kind==='streak'||ptc.kind==='string'){
        const p0=proj(ptc.x-ptc.vx*.06,ptc.z-ptc.vz*.06,Math.max(0,(ptc.y||0)-ptc.vy*.06));
        c.strokeStyle=ptc.color;c.lineWidth=Math.max(2,sz*.45);c.lineCap='round';c.beginPath();c.moveTo(p0.x,p0.y);c.lineTo(p.x,p.y);c.stroke();
      }else if(ptc.kind==='plume'||ptc.kind==='grass'||ptc.kind==='silk'){
        c.translate(p.x,p.y);c.rotate((ptc.rot||0)+ptc.age*1.8);
        ellipse(c,0,0,sz*1.2,sz*.42,ptc.color,ptc.color2,1);
      }
      c.restore();
    }
  }

  _drawFloatingTexts(c,world){
    const texts=prepareFloatingTexts(world.effects||[]);
    const k=clamp(this.scale/32,.75,1.45);
    for(const ft of texts){
      const t=clamp(ft.age/Math.max(.001,ft.maxLife),0,1);
      const s=this.worldToScreen(ft.x+ft.staggerX,ft.y,false);
      const y=s.y-this.scale*(1.8+ft.liftY*.7+t*1.4);
      const elastic=ft.critical?(1+.48*(1-clamp(t/.2,0,1))):(1+.28*(1-clamp(t/.18,0,1)));
      const size=Math.round(ft.fontSizeBase*k*elastic);
      c.save();c.globalAlpha=1-clamp((t-.6)/.4,0,1);
      c.font=`${ft.italic?'italic ':''}${ft.critical?900:700} ${size}px "Segoe UI",sans-serif`;
      c.textAlign='center';c.textBaseline='bottom';c.lineWidth=ft.critical?4:3;
      c.strokeStyle=ft.critical?'rgba(42,14,4,.92)':'#27383bcc';
      // GAP-314 (orig-ref/index.html @926782): the Canvas fallback also shows a coin with +N.
      // Keep the existing floating-text lifetime/merge contract until the shared reward tests can be updated.
      if(ft.dtype==='gold'){
        const textWidth=c.measureText(ft.label).width, r=size*.29, gap=size*.17;
        const cx=s.x-(textWidth+gap)*.5, cy=y-size*.45;
        ellipse(c,cx,cy,r,r,'#ffd866','#694517',Math.max(1,size*.085));
        ellipse(c,cx,cy,r*.55,r*.55,'#ffe9a6','#b17b27',Math.max(1,size*.06));
        const textX=s.x+r+gap*.5;
        c.strokeText(ft.label,textX,y);c.fillStyle=ft.color;c.fillText(ft.label,textX,y);
      }else{
        c.strokeText(ft.label,s.x,y);c.fillStyle=ft.color;c.fillText(ft.label,s.x,y);
      }
      c.restore();
    }
  }

  _groundEffect(c,e,playerTeam='blue'){
    // Uninstall western magic circle: cast effects without zone/cone are handled per hero in _drawVfxGround/_drawVfxAir.
    if(e.kind==='cast'&&!e.zone&&!e.cone)return;
    if(e.vfx==='mage_ult_wave'||e.vfx==='marksman_ult_wave'||e.vfx==='tank_s1_impact'||e.vfx==='tank_s2_burst'||e.vfx==='tank_shield_break'||e.vfx==='mage_s2_well'||e.vfx==='mage_s2_burst'||e.vfx==='mage_passive_burst'||e.vfx==='marksman_s2_land')return;
    const ratio=clamp((e.life??.3)/(e.maxLife||e.duration||1),0,1),color=e.color||PALETTE[relativeTeam(e.team||'blue',playerTeam)].glow,r=e.radius||1.5;
    if(e.kind==='ring'&&e.zone==='tank'){
      const elapsed=(e.maxLife||1)-(e.life??0);if(elapsed<(e.leapTime||0))return;
      const hostile=e.team!==playerTeam;
      c.save();c.globalAlpha=clamp(ratio*1.4,.12,.72);ellipse(c,e.x,e.y,r,r,(hostile?VFX_PALETTES.common.teleEnemy:VFX_PALETTES.tank.glow)+'1e',hostile?VFX_PALETTES.common.teleEnemy:VFX_PALETTES.tank.glow,.09);c.restore();return;
    }
    if(e.kind==='ring'&&e.zone==='mage'){
      const elapsed=(e.maxLife||1)-(e.life??0);if(elapsed<(e.delay||0))return;
      const hostile=e.team!==playerTeam;
      c.save();c.globalAlpha=clamp(ratio*1.4,.12,.78);
      ellipse(c,e.x,e.y,r,r,(hostile?VFX_PALETTES.common.teleEnemy:VFX_PALETTES.mage.glow)+'1c',hostile?VFX_PALETTES.common.teleEnemy:VFX_PALETTES.mage.glow,.09);
      c.beginPath();c.arc(e.x,e.y,r*.4,Math.PI*.25,Math.PI*1.75);c.arc(e.x+r*.15,e.y,r*.3,Math.PI*1.65,Math.PI*.35,true);c.closePath();
      c.fillStyle=VFX_PALETTES.mage.hot+'55';c.fill();c.restore();return;
    }
    if(e.kind==='ring'&&e.zone==='arrows'){
      const elapsed=(e.maxLife||1)-(e.life??0);if(elapsed<(e.delay||0))return;
      const hostile=e.team!==playerTeam;
      c.save();c.globalAlpha=clamp(ratio*1.4,.14,.82);
      ellipse(c,e.x,e.y,r,r,VFX_PALETTES.marksman.dark+'55',hostile?VFX_PALETTES.common.teleEnemy:VFX_PALETTES.marksman.glow,.1);
      c.restore();return;
    }
    if(e.kind==='ring'&&e.zone==='spin')return;
    if(e.kind==='cast'&&(e.zone==='tank'||e.zone==='mage'||e.zone==='arrows'))return;
    c.save();c.globalAlpha=clamp(ratio,.08,.7);ellipse(c,e.x,e.y,r*(1+(1-ratio)*.12),r*(1+(1-ratio)*.12),color+'22',color,.08);
    c.restore();
  }

  _effect(c,e){
    if(e.kind==='beam'&&(e.vfx==='tank_s1_dash'||e.vfx==='tank_ult_leap'||e.vfx==='fighter_s2_dash'||e.vfx==='mage_s1_wave'||e.vfx==='assassin_s1_dash'||e.vfx==='assassin_s2_dagger'||e.vfx==='assassin_ult_blink'||e.vfx==='marksman_s1_arrow'))return;
    if(e.kind==='slash'&&(e.vfx==='assassin_ult_strike'||e.vfx==='fighter_s1_slash'||e.vfx==='fighter_ult_tick'))return;
    const s=this.worldToScreen(e.x,e.y,false),ratio=clamp((e.life??.3)/(e.maxLife||e.duration||.7),0,1),color=viewerEffectColor(e,this.paletteViewer)||PALETTE[relativeTeam(e.team||'blue',this.paletteViewer)].glow;
    c.save();c.globalAlpha=clamp(ratio*1.5,0,1);c.lineCap='round';
    if(e.kind==='projectile'||e.kind==='beam'){
      const t=this.worldToScreen(e.toX??e.x,e.toY??e.y,false),k=e.kind==='beam'?1:1-ratio,x=s.x+(t.x-s.x)*k,y=s.y+(t.y-s.y)*k-this.scale*.9;
      c.strokeStyle=color;c.lineWidth=e.kind==='beam'?this.scale*.14:Math.max(2,this.scale*.055);c.shadowColor=color;c.shadowBlur=9;c.beginPath();c.moveTo(e.kind==='beam'?s.x:x-(t.x-s.x)*.08,e.kind==='beam'?s.y-this.scale*.9:y-(t.y-s.y)*.08);c.lineTo(x,y);c.stroke();ellipse(c,x,y,this.scale*.08,this.scale*.08,'#fff4cf');
    }else if(e.kind==='slash'){
      const rr=(e.radius||1.4)*this.scale;c.translate(s.x,s.y-this.scale);c.scale(1,.65);c.beginPath();c.arc(0,0,rr,-Math.PI*.85+((1-ratio)*.4),Math.PI*.2+(1-ratio)*.4);c.strokeStyle=color;c.lineWidth=this.scale*.12*ratio;c.shadowColor=color;c.shadowBlur=12;c.stroke();
    }else{
      const seed=hash(e.id||e.x),rng=random(seed);for(let i=0;i<7;i++){const a=rng()*TAU,r=(1-ratio)*this.scale*(e.kind==='death'?2.4:1.0),x=s.x+Math.cos(a)*r,y=s.y-this.scale+Math.sin(a)*r*.7;c.fillStyle=color;c.fillRect(x,y,2+ratio*3,2+ratio*3);}
      if(ratio>.4){ellipse(c,s.x,s.y-this.scale,this.scale*.13*ratio,this.scale*.4*ratio,'#fff6d9');ellipse(c,s.x,s.y-this.scale,this.scale*.4*ratio,this.scale*.1*ratio,color);}
    }
    c.restore();
  }

  _healthbar(c, e, isPlayer) {
    if (e.type === 'minion' && e.hp >= e.maxHp) return;
    const hero = e.type === 'hero', structure = e.type === 'tower' || e.type === 'core';
    const pos = hero ? this.vfx.visualPos(e) : e;
    const screen = this.worldToScreen(pos.x, pos.y, false), paletteTeam = relativeTeam(e.team,this.paletteViewer), palette = PALETTE[paletteTeam];
    const raise = e.type === 'core' ? 5.4 : e.type === 'tower' ? 4.25 : hero ? 2.7 : (this.previous.get(e.id)?.barHeight ?? 2.2);
    const w = Math.round(hero ? clamp(this.scale * 1.75, 48, 78)
      : structure ? clamp(this.scale * 2, 60, 92) : clamp(this.scale * 1.2, 27, 50));
    const h = hero ? 6 : 4, sx = Math.round(screen.x), x = Math.round(sx - w / 2);
    const y = Math.round(screen.y - this.scale * (raise + (pos.lift || 0) * HEIGHT));
    const hpWidth = Math.round(w * clamp(e.hp / e.maxHp, 0, 1));

    c.save();
    c.fillStyle = '#26343e'; c.fillRect(x, y, w, h);
    c.fillStyle = isPlayer ? '#b5dc6c' : palette.main; c.fillRect(x, y, hpWidth, h);
    c.fillStyle = '#ffffff25'; c.fillRect(x, y, hpWidth, Math.max(1, Math.round(h / 3)));
    c.strokeStyle = '#080f18'; c.lineWidth = 1; c.strokeRect(x - .5, y - .5, w + 1, h + 1);
    c.textAlign = 'center';
    c.lineJoin = 'round';
    if (hero) {
      const mp = clamp((e.mp || 0) / (e.maxMp || 1), 0, 1);
      c.fillStyle = '#203449'; c.fillRect(x, y + h + 2, w, 2);
      c.fillStyle = '#76bce7'; c.fillRect(x, y + h + 2, Math.round(w * mp), 2);
      c.strokeRect(x - .5, y + h + 1.5, w + 1, 3);

      const name = e.name || HEROES.find(h => h.id === e.heroId)?.name;
      if (name) {
        c.font = `${isPlayer ? 800 : 700} ${Math.round(clamp(this.scale * .3, 12, 15))}px "Microsoft YaHei","PingFang SC",sans-serif`;
        c.textBaseline = 'bottom'; c.lineWidth = 3;
        c.strokeText(name, sx, y - 5);
        c.fillStyle = isPlayer ? '#fff4bb' : this.relativeNames || this.paletteViewer==='red' ? (paletteTeam==='blue'?'#cfe6ff':'#ffd0cb') : '#fffdf3'; c.fillText(name, sx, y - 5);
      }
      c.fillStyle = '#182f36'; c.fillRect(x - 14, y - 2, 12, 12);
      c.fillStyle = '#fff4cf'; c.font = 'bold 10px sans-serif'; c.textBaseline = 'middle';
      c.lineWidth = 2;
      const level = String(e.level || 1);
      c.strokeText(level, x - 8, y + 4);
      c.fillText(level, x - 8, y + 4);
    }
    if (structure && e.protected) {
      c.font = '12px sans-serif'; c.textBaseline = 'bottom'; c.lineWidth = 2.5;
      c.strokeText('◆', sx, y - 5);
      c.fillStyle = '#e6f0dd'; c.fillText('◆', sx, y - 5);
    }
    c.restore();
  }

  drawMinimap(canvas, world, markers) {
    if (!canvas || !world) return false;
    return drawSharedMinimap(canvas, world, this, markers);
  }
}

export function drawMinimap(canvas, world, renderer, markers) {
  return renderer ? renderer.drawMinimap(canvas, world, markers) : false;
}

export function drawHeroPortrait(canvas, heroId, team = 'blue') {
  const c = canvas.getContext('2d'), w = canvas.width, h = canvas.height;
  const def = HEROES.find(hero => hero.id === heroId), color = def?.color || '#8ed6eb';
  c.setTransform(1,0,0,1,0,0); c.clearRect(0,0,w,h);
  const glow = c.createRadialGradient(w*.5,h*.35,0,w*.5,h*.45,w*.85);
  glow.addColorStop(0,color+'66');glow.addColorStop(.6,'#183248');glow.addColorStop(1,'#0a1224');c.fillStyle=glow;c.fillRect(0,0,w,h);
  c.strokeStyle=color+'38';c.lineWidth=Math.max(1,w/200);c.beginPath();c.ellipse(w*.5,h*.45,w*.41,h*.34,0,0,TAU);c.stroke();
  c.save();c.translate(w*.5,h*.94);const scale=Math.min(w/2.4,h/2.8);c.scale(scale,scale);
  ellipse(c,0,0,.8,.18,'#05121a66');
  const portraitRenderer = Object.create(Renderer.prototype); portraitRenderer.time = 0;
  portraitRenderer._hero(c,{heroId,id:heroId,team,facing:0},false);
  c.restore();
}

// Each axis starts at the center and reaches its own maximum at the outer ring.
export function radarVertices(values, radius = 42) {
  return RADAR_AXES.map(({ max }, i) => {
    const angle = i * 2 * Math.PI / RADAR_AXES.length - Math.PI / 2;
    const distance = radius * values[i] / max;
    return { x: 60 + distance * Math.cos(angle), y: 60 + distance * Math.sin(angle) };
  });
}

export function heroRadarSVG(hero) {
  const values = heroRadarValues(hero);
  const maxima = RADAR_AXES.map(axis => axis.max);
  const points = vertices => vertices.map(({x,y}) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const description = RADAR_AXES.map(({label,max}, i) => `${label} ${values[i]}/${max}`).join('，');
  const rings = [14,28,42].map(r =>
    `<polygon points="${points(radarVertices(maxima,r))}" fill="none" stroke="#7f95c044"/>`).join('');
  const spokes = radarVertices(maxima).map(({x,y}) =>
    `<line x1="60" y1="60" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#7f95c033"/>`).join('');
  const labels = radarVertices(maxima,56).map(({x,y}, i) =>
    `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="10" fill="#b9c8e2" text-anchor="middle" dominant-baseline="middle">${RADAR_AXES[i].label}</text>`).join('');
  return `<svg class="radar" viewBox="-14 -6 148 126" role="img" aria-label="${description}">${rings}${spokes}<polygon points="${points(radarVertices(values))}" fill="#e7bd5540" stroke="#f1cf7a" stroke-width="1.5"/>${labels}</svg>`;
}

// renderSelected replaces the direct children on both hero and skill changes.
// Replacing only the nested SVG leaves the skill handlers intact and does not retrigger this observer.
export function observeHeroRadar(root) {
  const detail = root.getElementById('hero-detail');
  if (!detail) return;
  function refresh() {
    const chart = detail.querySelector('.ability > svg.radar');
    const selected = root.querySelector('#roster [data-hero][aria-selected="true"]');
    const hero = HEROES.find(h => h.id === selected?.dataset.hero);
    if (chart && hero) chart.outerHTML = heroRadarSVG(hero);
  }
  const observer = new MutationObserver(refresh);
  observer.observe(detail, { childList: true });
  refresh();
  return observer;
}

if (typeof document !== 'undefined' && typeof MutationObserver !== 'undefined') {
  observeHeroRadar(document);
}
