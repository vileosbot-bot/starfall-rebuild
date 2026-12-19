// Square minimap drawn with Canvas2D. Shared by the WebGL2 and the Canvas2D renderer.
// Layout follows the original: near-black navy ground, green jungle, a diagonal blue river,
// sand-coloured lanes, grey wall outlines, camp countdowns, square towers,
// outlined heroes, tiny minion squares and diamond crystals.
import { MAP } from './sim.js';

const TAU = Math.PI * 2, BOUND = Number(MAP.bound || 57.5);
const B = BOUND + 3; // Half-width of the minimap projection, including its margin.
const COLORS = { blue: '#3f9bff', red: '#f0483e', neutral: '#e2b53e' };
// These are visual palette keys, never simulation teams. Neutral objectives
// remain neutral; the current viewer's army always uses the friendly palette.
export function relativeTeam(team, viewerTeam = 'blue') {
  if (team !== 'blue' && team !== 'red') return 'neutral';
  return team === viewerTeam ? 'blue' : 'red';
}
// Convert only directional labels. World paths, AI and objective IDs stay put.
export function viewedLane(lane, viewerTeam = 'blue') {
  return viewerTeam !== 'red' ? lane : lane === 'top' ? 'bot' : lane === 'bot' ? 'top' : lane;
}

const HERO_RIMS = { blue: '#c4e8ff', red: '#ffaaa3' };
const campSchedules = new Map(MAP.camps.map(c => [c.id, c]));
const CAMP_COUNTDOWN_WINDOW = 10;
let cache = null;

const mapPixel = (coord, size, viewSign) => (viewSign * coord + B) * (size / (2 * B));
export function mapToMini(x, y, size, viewSign = 1) { return { x: mapPixel(x, size, viewSign), y: mapPixel(y, size, viewSign) }; }
export function miniToMap(px, py, size, viewSign = 1) {
  const toWorld = pixel => viewSign * Math.max(-BOUND, Math.min(BOUND, pixel / size * 2 * B - B));
  return { x: toWorld(px), y: toWorld(py) };
}

export const PEEK_RATE = 14;
const PEEK_SNAP_DISTANCE = 45;

// One controller per renderer. Pointer events only set a world-space target.
// Step before renderer.draw, independently of the minimap refresh interval.
export function createMinimapPeek(renderer) {
  let owner = null, target = null;
  function setTarget(point) {
    if (!Number.isFinite(point?.x) || !Number.isFinite(point.y)) return false;
    const bound = renderer.bound ?? BOUND;
    const clamp = v => Math.max(-bound, Math.min(bound, v));
    target = { x: clamp(point.x), y: clamp(point.y) };
    return true;
  }
  function cancel() {
    if (owner === null) return false;
    owner = target = null;
    renderer.follow();
    return true;
  }
  return {
    get pointerId() { return owner; },
    begin(id, point) {
      if (owner !== null || id == null || !setTarget(point)) return false;
      owner = id;
      renderer.manualTime = Infinity;
      return true;
    },
    move(id, point) {
      return owner !== null && id === owner && setTarget(point);
    },
    step(dt) {
      if (!target || !Number.isFinite(dt) || dt <= 0) return false;
      const { x, y } = renderer.camera;
      const dx = target.x - x, dy = target.y - y;
      if (dx * dx + dy * dy > PEEK_SNAP_DISTANCE ** 2) {
        renderer.panTo(target.x, target.y);
      } else {
        const k = -Math.expm1(-PEEK_RATE * dt);
        renderer.panTo(x + dx * k, y + dy * k);
      }
      renderer.manualTime = Infinity; // panTo resets this to 3.5 seconds.
      return true;
    },
    end(id) { return id === owner && cancel(); },
    cancel,
  };
}

export const MINION_MARKER_COLORS = Object.freeze({ blue: '#7fc0ff', red: '#ff8a8a' });
export const CAMP_MARKERS = Object.freeze({
  mossback: { shape: 'diamond', color: '#e2cf7a' },
  glimwing: { shape: 'diamond', color: '#e2cf7a' },
  frost_golem: { shape: 'dot', color: '#4da3ff' },
  ember_golem: { shape: 'dot', color: '#ff5d5d' },
  abyss_drake: { shape: 'triangle', color: '#c09bff' },
  star_colossus: { shape: 'diamond', color: '#ffd76a' },
});

export function markerScale(size) { return size / 172; }

export function minionMarker(team, size) {
  const color = Object.hasOwn(MINION_MARKER_COLORS, team) ? MINION_MARKER_COLORS[team] : COLORS.neutral;
  return { shape: 'square', color, side: Math.max(3.2, 3.2 * markerScale(size)) };
}

export function campMarker(camp, size, now) {
  if (!camp) return null;
  const variant = camp.variant;
  const { shape, color } = Object.hasOwn(CAMP_MARKERS, variant) ? CAMP_MARKERS[variant] : { shape: 'dot', color: '#d9a441' };
  const epic = variant === 'abyss_drake' || variant === 'star_colossus';
  const alive = !!camp.alive, d = markerScale(size);
  const r = (epic ? 5.2 : shape === 'dot' ? 2.9 : 2.6) * d;
  const rings = [];
  if (alive && shape === 'dot') rings.push({ shape, radius: r + 2 * d, alpha: 1 });
  else if (alive && epic) {
    rings.push({ shape, radius: r + 2.4 * d, alpha: 1 });
    if (variant === 'star_colossus') rings.push({ shape, radius: r + 4.6 * d, alpha: .7 });
  }
  // Public camp snapshots omit durations. The first spawn has its own schedule.
  let total = camp.respawnTotal;
  if (!alive && total === undefined && Number.isFinite(now)) {
    const schedule = campSchedules.get(camp.id);
    if (schedule && schedule.variant === variant) total = now < schedule.firstSpawn ? schedule.firstSpawn : schedule.respawn;
  }
  const waiting = !alive && Number.isFinite(camp.respawnIn);
  const respawnProgress = waiting && Number.isFinite(total) && total > 0
    ? Math.max(0, Math.min(1, 1 - camp.respawnIn / total)) : null;
  const showTimer = waiting && camp.respawnIn > 0 && (epic || camp.respawnIn <= CAMP_COUNTDOWN_WINDOW);
  const timerText = showTimer ? campTimerText(camp.respawnIn) : null;
  return { variant, shape, color, epic, alive, r, rings, respawnProgress, timerText };
}

export function campTimerText(respawnIn) {
  const s = Math.ceil(respawnIn);
  return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : String(s);
}

export const PING_RGB = '255, 214, 130';
export const PING_PERIOD = 1.2;
const PING_DURATION = 2 * PING_PERIOD;
export const ALERT_DURATION = 2.4;
export const ALERT_HZ = 6;

export function pingModel(ping, now, size) {
  if (!Number.isFinite(now) || !Number.isFinite(ping?.x) || !Number.isFinite(ping.y) || !Number.isFinite(ping.t0) || now < ping.t0) return null;
  const { x, y, fromX, fromY } = ping;
  // Guides persist until cleared by their caller. Ordinary pings fade over two waves' periods.
  if (!ping.persistent && now >= ping.t0 + PING_DURATION) return null;
  const age = now - ping.t0, d = markerScale(size);
  const alpha = ping.persistent ? 1 : Math.max(0, 1 - age / PING_DURATION);
  const phase = ((age / PING_PERIOD) % 1 + 1) % 1;
  const rings = [0, 1].map(i => {
    const p = (phase + i * .5) % 1;
    return { phase: p, radius: (4 + p * 11) * d, alpha: (1 - p) * .95, lineWidth: Math.max(1.4, (2.6 - p * 1.4) * d) };
  });
  const coreRadius = 5.6 * d, dash = [4 * d, 3.5 * d], dashOffset = -(age * 14 * d);
  const from = Number.isFinite(fromX) && Number.isFinite(fromY) ? { x: fromX, y: fromY } : null;
  const showLine = from !== null && Math.hypot(x - from.x, y - from.y) * size / (2 * B) > 12 * d;
  return { x, y, age, alpha, phase, rings, coreRadius, dash, dashOffset, showLine, from };
}

export function alertModel(alert, now, size) {
  if (!Number.isFinite(alert?.x) || !Number.isFinite(alert.y) || !Number.isFinite(alert.t0)) return null;
  if (alert.kind !== undefined && alert.kind !== 'alert') return null;
  const { x, y, t0 } = alert;
  const age = now - t0, d = markerScale(size);
  // Compare boundaries on the original clock: (50 + 1/6) - 50 rounds below 1/6.
  if (!(age >= 0 && now < t0 + ALERT_DURATION)) return null;
  let i = Math.floor(age * ALERT_HZ);
  if (now >= t0 + (i + 1) / ALERT_HZ) i++;
  const visible = i % 2 === 0;
  const alpha = Math.min(1, (1 - age / ALERT_DURATION) * 2.5);
  const bars = [
    { dx: -d, dy: -11 * d, w: 2 * d, h: 6 * d },
    { dx: -d, dy: -4 * d, w: 2 * d, h: 2 * d },
  ];
  return { x, y, age, visible, alpha, bars };
}

function markerPath(c, shape, x, y, r) {
  c.beginPath();
  if (shape === 'triangle') { c.moveTo(x, y - r * 1.1); c.lineTo(x + r, y + r * .8); c.lineTo(x - r, y + r * .8); c.closePath(); }
  else if (shape === 'diamond') { c.moveTo(x, y - r); c.lineTo(x + r, y); c.lineTo(x, y + r); c.lineTo(x - r, y); c.closePath(); }
  else c.arc(x, y, r, 0, TAU);
}

function visibleToTeam(unit, team) {
  return unit.team === team || (unit.visibleTo?.[team] !== false && !(unit.invisibleTimer > 0));
}

function signalVisible(signal, world) {
  // Ground signals lack a targetId. Unit-bound signals use the viewer's current team vision.
  if (signal?.targetId == null) return true;
  const target = world?.entities?.find(unit => unit.id === signal.targetId);
  if (!target || target.alive === false) return false;
  return target.type === 'tower' || target.type === 'core' || visibleToTeam(target, world.player?.team || 'blue');
}

export function drawMinimapMarkers(c, world, markers, size, viewSign = 1) {
  if (!c || !markers) return;
  const now = Number.isFinite(markers.now) ? markers.now : (world?.time || 0);
  const d = markerScale(size), X = v => mapPixel(v, size, viewSign);
  c.save();
  const baseAlpha = c.globalAlpha;
  const ping = markers.ping && signalVisible(markers.ping, world) ? { ...markers.ping } : null;
  if (ping && (!Number.isFinite(ping.fromX) || !Number.isFinite(ping.fromY)) && world?.player) {
    ping.fromX = world.player.x; ping.fromY = world.player.y;
  }
  const m = pingModel(ping, now, size);
  if (m) {
    const x = X(m.x), y = X(m.y);
    c.globalAlpha = baseAlpha * m.alpha;
    if (m.showLine) {
      c.save(); c.setLineDash(m.dash); c.lineDashOffset = m.dashOffset;
      c.beginPath(); c.moveTo(X(m.from.x), X(m.from.y)); c.lineTo(x, y);
      c.strokeStyle = 'rgba(6, 10, 22, 0.75)'; c.lineWidth = Math.max(2.6, 3.2 * d); c.stroke();
      c.strokeStyle = `rgba(${PING_RGB}, 0.95)`; c.lineWidth = Math.max(1.4, 1.7 * d); c.stroke();
      c.restore();
    }
    for (const ring of m.rings) {
      c.beginPath(); c.arc(x, y, ring.radius, 0, TAU);
      c.strokeStyle = `rgba(${PING_RGB}, ${ring.alpha})`; c.lineWidth = ring.lineWidth; c.stroke();
    }
    c.beginPath(); c.arc(x, y, m.coreRadius, 0, TAU);
    c.strokeStyle = 'rgba(6, 10, 22, 0.8)'; c.lineWidth = Math.max(2.4, 2.8 * d); c.stroke();
    c.strokeStyle = `rgb(${PING_RGB})`; c.lineWidth = Math.max(1.2, 1.5 * d); c.stroke();
  }
  for (const a of markers.alerts || []) {
    if (!signalVisible(a, world)) continue;
    const m = alertModel(a, now, size);
    if (!m || !m.visible) continue;
    c.globalAlpha = baseAlpha * m.alpha; c.fillStyle = '#fff1f1';
    for (const bar of m.bars) c.fillRect(X(m.x) + bar.dx, X(m.y) + bar.dy, bar.w, bar.h);
  }
  c.restore();
}

function terrain(size, viewerTeam) {
  if (cache?.size === size && cache.team === viewerTeam) return cache.canvas;
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = size;
  const c = canvas.getContext('2d'), k = size / (2 * B), X = v => (v + B) * k;
  const path = (pts, close) => { c.beginPath(); pts.forEach((p, i) => c[i ? 'lineTo' : 'moveTo'](X(p.x), X(p.y))); if (close) c.closePath(); };
  c.fillStyle = '#070b18'; c.fillRect(0, 0, size, size);
  c.fillStyle = '#1f5a2c'; c.fillRect(X(-BOUND + 1.5), X(-BOUND + 1.5), (2 * BOUND - 3) * k, (2 * BOUND - 3) * k); // jungle
  c.lineCap = c.lineJoin = 'round';
  c.strokeStyle = '#2f8fd6'; c.lineWidth = (MAP.riverWidth || 10.6) * .8 * k; path([{ x: -46, y: -46 }, { x: 46, y: 46 }]); c.stroke(); // river
  c.strokeStyle = '#59b7ee'; c.lineWidth = Math.max(1, 1.2 * k); c.setLineDash([3 * k, 5 * k]); path([{ x: -44, y: -44 }, { x: 44, y: 44 }]); c.stroke(); c.setLineDash([]);
  c.strokeStyle = '#d9c38a'; c.lineWidth = 6.4 * k; for (const lane of Object.values(MAP.lanes)) { path(lane); c.stroke(); } // lanes
  c.strokeStyle = '#c4ad76'; c.lineWidth = Math.max(.6, .5 * k); for (const lane of Object.values(MAP.lanes)) { path(lane); c.stroke(); }
  for (const team of ['blue', 'red']) { const f = MAP.fountains[team], o = MAP.cores[team]; c.fillStyle = '#b9b3a2'; c.beginPath(); c.arc(X(o.x), X(o.y), 8.5 * k, 0, TAU); c.fill(); c.beginPath(); c.arc(X(f.x), X(f.y), 6.2 * k, 0, TAU); c.fill(); c.strokeStyle = COLORS[relativeTeam(team, viewerTeam)]; c.lineWidth = Math.max(1, .9 * k); c.beginPath(); c.arc(X(f.x), X(f.y), 4.2 * k, 0, TAU); c.stroke(); }
  c.fillStyle = '#2a6f33'; for (const b of MAP.bushes || []) { path(b, true); c.fill(); }
  c.fillStyle = '#4d5560'; c.strokeStyle = '#9aa3ad'; c.lineWidth = Math.max(.8, .55 * k); for (const w of MAP.walls || []) { path(w, true); c.fill(); c.stroke(); } // stone walls
  cache = { size, team: viewerTeam, canvas }; return canvas;
}

function drawTower(c, tower, x, y, d, color) {
  const r = 3.3 * d, edge = Math.max(1, d), side = 2 * r;
  const destroyed = tower.alive === false;
  c.fillStyle = 'rgba(6, 10, 22, 0.9)';
  c.fillRect(x - r - edge, y - r - edge, side + 2 * edge, side + 2 * edge);
  if (destroyed || tower.protected) {
    c.strokeStyle = color;
    c.lineWidth = edge;
    c.globalAlpha = destroyed ? .45 : 1;
    c.strokeRect(x - r, y - r, side, side);
    c.globalAlpha = 1;
  } else {
    c.fillStyle = color;
    c.fillRect(x - r, y - r, side, side);
  }
  if (destroyed) {
    const arm = r * .48;
    c.beginPath();
    c.moveTo(x - arm, y - arm); c.lineTo(x + arm, y + arm);
    c.moveTo(x - arm, y + arm); c.lineTo(x + arm, y - arm);
    c.strokeStyle = '#aeb8c9'; c.stroke();
  } else {
    const center = r * .38;
    const halfHeight = tower.protected ? Math.max(.5, .5 * d) : center;
    c.fillStyle = 'rgba(255, 255, 255, 0.85)';
    c.fillRect(x - center, y - halfHeight, 2 * center, 2 * halfHeight);
  }
}

function drawCore(c, core, x, y, d, color) {
  const r = 6.4 * d;
  markerPath(c, 'diamond', x, y, r + 2 * d);
  c.fillStyle = 'rgba(6, 10, 22, 0.85)'; c.fill();

  markerPath(c, 'diamond', x, y, r);
  c.lineWidth = Math.max(1, d);
  if (core.alive === false) {
    c.globalAlpha = .45;
    c.strokeStyle = color; c.stroke();
    c.globalAlpha = 1;
    const arm = r * .32;
    c.beginPath();
    c.moveTo(x - arm, y - arm); c.lineTo(x + arm, y + arm);
    c.moveTo(x - arm, y + arm); c.lineTo(x + arm, y - arm);
    c.strokeStyle = '#aeb8c9'; c.stroke();
  } else if (core.protected) {
    c.strokeStyle = color; c.stroke();
    c.fillStyle = 'rgba(255, 255, 255, 0.85)';
    c.fillRect(x - r * .38, y - .5 * d, r * .76, d);
  } else {
    c.fillStyle = color; c.fill();
    markerPath(c, 'diamond', x, y, r * .45);
    c.fillStyle = '#ffffff'; c.fill();
  }
}

function drawHero(c, hero, player, team, x, y, d, color) {
  const me = hero === player, ally = hero.team === team;
  const r = (me ? 7.4 : ally ? 6.2 : 5.4) * d;
  c.beginPath(); c.arc(x, y, r + 1.4 * d, 0, TAU);
  c.fillStyle = 'rgba(6, 10, 22, 0.92)'; c.fill();
  c.beginPath(); c.arc(x, y, r, 0, TAU);
  c.fillStyle = color; c.fill();
  c.strokeStyle = me ? '#ffffff' : (HERO_RIMS[relativeTeam(hero.team, team)] || color);
  c.lineWidth = Math.max(1.2, (ally ? 1.7 : 1.4) * d); c.stroke();
  if (me) {
    c.beginPath(); c.arc(x, y, r + 3 * d, 0, TAU);
    c.strokeStyle = 'rgba(120,255,140,.9)'; c.lineWidth = Math.max(1, 1.2 * d); c.stroke();
  }
}

export function drawMinimap(canvas, world, renderer, markers) {
  if (!canvas || !world) return;
  const size = canvas.width, c = canvas.getContext('2d'), d = markerScale(size);
  const sign = renderer?.viewSign ?? 1, team = world.player?.team || 'blue';
  const X = v => mapPixel(v, size, sign);
  // Rotate the cached terrain only. Markers and labels use rotated points but stay upright.
  const origin = sign < 0 ? size : 0;
  c.setTransform(sign, 0, 0, sign, origin, origin); c.globalAlpha = 1; c.drawImage(terrain(size, team), 0, 0);
  if (sign < 0) c.setTransform(1, 0, 0, 1, 0, 0);
  // Live silhouettes and waiting rings. Only imminent ordinary spawns need a label.
  c.textAlign = 'center'; c.textBaseline = 'middle';
  for (const camp of world.camps || []) {
    const m = campMarker(camp, size, world.time);
    if (!m) continue;
    const x = X(camp.x), y = X(camp.y);
    markerPath(c, m.shape, x, y, m.r);
    if (m.alive) {
      c.fillStyle = m.color; c.fill();
      c.strokeStyle = 'rgba(6, 10, 22, 0.9)'; c.lineWidth = Math.max(1, 1.2 * d); c.stroke();
      for (const ring of m.rings) {
        markerPath(c, ring.shape, x, y, ring.radius);
        c.globalAlpha = ring.alpha; c.strokeStyle = m.color; c.lineWidth = Math.max(1, d); c.stroke(); c.globalAlpha = 1;
      }
    } else {
      c.fillStyle = 'rgba(6, 10, 22, 0.6)'; c.fill();
      c.globalAlpha = .55; c.strokeStyle = m.color; c.lineWidth = Math.max(1, d); c.stroke(); c.globalAlpha = 1;
      if (m.respawnProgress != null) {
        const r = m.r + (m.shape === 'dot' ? 2 : 1.8) * d, start = -Math.PI / 2;
        c.beginPath(); c.arc(x, y, r, 0, TAU);
        c.strokeStyle = 'rgba(6, 10, 22, 0.85)'; c.lineWidth = Math.max(1, 1.3 * d); c.stroke();
        if (m.respawnProgress > 0) {
          c.beginPath(); c.arc(x, y, r, start, start + TAU * m.respawnProgress);
          c.strokeStyle = m.color; c.stroke();
        }
      }
    }
    if (m.timerText) {
      const dy = (m.epic ? 8 : 7) * d;
      c.font = `700 ${Math.max(6, Math.round((m.epic ? 8.5 : 7) * d))}px system-ui,sans-serif`;
      c.lineWidth = Math.max(2, 2.4 * d); c.strokeStyle = 'rgba(6, 10, 22, 0.9)';
      c.strokeText(m.timerText, x, y + m.r + dy);
      c.fillStyle = m.epic ? '#f4ecff' : '#fff4c6';
      c.fillText(m.timerText, x, y + m.r + dy);
    }
  }
  // Keep the view frame below the units and signals it points to.
  const corners = renderer?.viewCorners?.();
  if (corners) {
    c.beginPath();
    corners.forEach((p, i) => c[i ? 'lineTo' : 'moveTo'](X(p.x), X(p.y)));
    c.closePath();
    c.fillStyle = 'rgba(255,255,255,.07)'; c.fill();
    c.strokeStyle = 'rgba(255,255,255,.85)'; c.lineWidth = Math.max(1, 1.1 * d); c.stroke();
  }
  const order = { minion: 0, tower: 1, core: 2 };
  const layer = e => e.type === 'hero' ? (e === world.player ? 5 : e.team === team ? 4 : 3) : order[e.type];
  const list = (world.entities || []).filter(e => {
    if (e.type === 'tower' || e.type === 'core') return true;
    if (e.alive === false || e.type === 'monster') return false;
    if (e.type === 'minion' && e.team === team) return true;
    return visibleToTeam(e, team);
  }).sort((a, b) => layer(a) - layer(b));
  for (const e of list) {
    const x = X(e.x), y = X(e.y), paletteTeam = relativeTeam(e.team, team), col = COLORS[paletteTeam];
    if (e.type === 'minion') {
      const m = minionMarker(paletteTeam, size), left = x - m.side / 2, top = y - m.side / 2;
      c.fillStyle = m.color; c.fillRect(left, top, m.side, m.side);
      c.strokeStyle = 'rgba(6, 10, 22, 0.95)'; c.lineWidth = Math.max(.8, .8 * d);
      c.strokeRect(left, top, m.side, m.side);
    } else if (e.type === 'tower') drawTower(c, e, x, y, d, col);
    else if (e.type === 'core') drawCore(c, e, x, y, d, col);
    else if (e.type === 'hero') drawHero(c, e, world.player, team, x, y, d, col);
  }
  // An explicit overlay (including null to hide it) takes precedence over world data.
  if (markers === undefined && (world.ping || world.alerts?.length)) markers = world;
  if (markers) drawMinimapMarkers(c, world, markers, size, sign);
}
