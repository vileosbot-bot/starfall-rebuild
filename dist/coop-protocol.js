// Coop wire format is intentionally a display projection, never a World save.
export const COOP_VERSION = 1;
export const SIM_HZ = 30;
export const SNAP_EVERY = 3;
export const POSITION_SCALE = 100;
export const MAX_ENTITIES = 2048;
const ANGLE_SCALE = 1000;
const teams = ['neutral', 'blue', 'red'];
const types = ['hero', 'minion', 'monster', 'tower', 'core'];
const integer = (n, min, max) => Number.isSafeInteger(n) && n >= min && n <= max;
const positiveId = id => integer(id, 1, 0x7fffffff);
const normalizedAngle = a => Math.atan2(Math.sin(a), Math.cos(a));
const roundPos = n => Math.round(n * POSITION_SCALE);
const art = v => typeof v === 'string' && /^[a-z0-9_]{0,40}$/.test(v) ? v : '';

export function makeInput(seq, tick, command) {
  return { v: COOP_VERSION, kind: 'input', seq, tick, command };
}

// Never hand the raw object or extra fields from the network to World.command.
export function readInput(data, bound, nowTick) {
  if (!data || data.v !== COOP_VERSION || data.kind !== 'input' ||
      !integer(data.seq, 1, 0x7fffffff) || !integer(data.tick, Math.max(0, nowTick - 30), nowTick + 12)) return null;
  const c = data.command;
  if (!c || typeof c !== 'object') return null;
  const position = () => Number.isFinite(c.x) && Number.isFinite(c.y) &&
    Math.abs(c.x) <= bound && Math.abs(c.y) <= bound;
  let command;
  switch (c.type) {
    case 'move':
      if (!position()) return null;
      command = { type: 'move', x: c.x, y: c.y };
      break;
    case 'cast':
      if (!position() || !integer(c.slot, 0, 2)) return null;
      command = { type: 'cast', slot: c.slot, x: c.x, y: c.y };
      break;
    case 'attack':
      if (!positiveId(c.targetId)) return null;
      command = { type: 'attack', targetId: c.targetId };
      break;
    case 'stop': case 'heal':
      command = { type: c.type };
      break;
    default: return null;
  }
  return { seq: data.seq, tick: data.tick, command };
}

export function encodeSnapshot(s) {
  if (s.entities.length > MAX_ENTITIES) throw new RangeError('too many snapshot entities');
  const sorted = [...s.entities].sort((a, b) => a.id - b.id);
  const rows = sorted.map(e => [
    e.id, types.indexOf(e.type), teams.indexOf(e.team), art(e.variant),
    roundPos(e.x), roundPos(e.y), Math.round(Math.max(0, e.hp)), Math.round(e.maxHp),
    +!!e.alive, Math.round(normalizedAngle(e.facing) * ANGLE_SCALE),
  ]);
  return [COOP_VERSION, 'snap', s.tick, s.ack, s.viewId, teams.indexOf(s.winner || 'neutral'),
    s.score.blue, s.score.red, roundPos(s.bound), rows];
}

export function decodeSnapshot(p) {
  if (!Array.isArray(p) || p.length !== 10 || p[0] !== COOP_VERSION || p[1] !== 'snap' ||
      !integer(p[2], 0, 0x7fffffff) || !integer(p[3], 0, 0x7fffffff) || !positiveId(p[4]) ||
      !integer(p[5], 0, 2) || !integer(p[6], 0, 1e7) || !integer(p[7], 0, 1e7) ||
      !integer(p[8], 100, 1e5) || !Array.isArray(p[9]) || p[9].length > MAX_ENTITIES) return null;
  const maxCoord = p[8] + 5000;
  const entities = [];
  let prevId = 0;
  for (const row of p[9]) {
    if (!Array.isArray(row) || row.length !== 10 || !positiveId(row[0]) || row[0] <= prevId ||
        !integer(row[1], 0, types.length - 1) || !integer(row[2], 0, teams.length - 1) ||
        typeof row[3] !== 'string' || art(row[3]) !== row[3] ||
        !integer(row[4], -maxCoord, maxCoord) || !integer(row[5], -maxCoord, maxCoord) ||
        !integer(row[6], 0, 1e7) || !integer(row[7], 0, 1e7) ||
        !integer(row[8], 0, 1) || !integer(row[9], -3142, 3142)) return null;
    prevId = row[0];
    entities.push({ id: row[0], type: types[row[1]], team: teams[row[2]], variant: row[3],
      x: row[4] / POSITION_SCALE, y: row[5] / POSITION_SCALE, hp: row[6], maxHp: row[7],
      alive: row[8] === 1, facing: row[9] / ANGLE_SCALE });
  }
  if (!entities.some(e => e.id === p[4] && e.type === 'hero' && e.team === 'blue')) return null;
  return { tick: p[2], ack: p[3], viewId: p[4], winner: p[5] ? teams[p[5]] : null,
    score: { blue: p[6], red: p[7] }, bound: p[8] / POSITION_SCALE, entities };
}

export class SnapshotBuffer {
  constructor(delayTicks = 4.5) {
    this.delay = Math.max(0, Number.isFinite(delayTicks) ? delayTicks : 4.5);
    this.frames = [];
    this.latest = null;
    this.receivedAt = 0;
    this.renderTick = -Infinity;
  }
  push(packet, now = performance.now()) {
    const next = decodeSnapshot(packet);
    if (!next || !Number.isFinite(now) || (this.latest && next.tick <= this.latest.tick)) return false;
    if (this.latest && (next.tick - this.latest.tick > 12 || now - this.receivedAt > 400)) this.frames.length = 0;
    this.latest = next;
    this.receivedAt = now;
    this.frames.push({ snap: next, byId: new Map(next.entities.map(e => [e.id, e])) });
    if (this.frames.length > 8) this.frames.shift();
    return true;
  }
  sample(now = performance.now()) {
    if (!this.latest) return null;
    const last = this.latest, first = this.frames[0].snap;
    const age = Number.isFinite(now) ? Math.max(0, now - this.receivedAt) : 0;
    const target = Math.max(first.tick, this.renderTick, last.tick - this.delay + age * SIM_HZ / 1000);
    const tick = this.renderTick = Math.min(last.tick, target);
    let i = this.frames.findIndex(f => f.snap.tick >= tick);
    if (i < 0) i = this.frames.length - 1;
    const j = Math.max(0, i - 1), b = this.frames[i], a = this.frames[j];
    const segment = this.frames.slice(j);
    const f = a === b ? 0 : (tick - a.snap.tick) / (b.snap.tick - a.snap.tick);
    // Membership, alive state and combat labels reflect the newest snapshot:
    // a formerly visible enemy must not persist in the buffer during fog.
    const entities = last.entities.map(e => {
      const old = a.byId.get(e.id), fresh = b.byId.get(e.id);
      if (!old || !fresh || segment.some(f => f.byId.get(e.id)?.alive !== e.alive)) return e;
      const dx = fresh.x - old.x, dy = fresh.y - old.y;
      if (dx * dx + dy * dy > 9) return f < 1 ? { ...e, x: old.x, y: old.y, facing: old.facing } : e;
      const angle = normalizedAngle(fresh.facing - old.facing);
      return { ...e, x: old.x + dx * f, y: old.y + dy * f, facing: normalizedAngle(old.facing + angle * f) };
    });
    return { ...last, tick, sourceTick: last.tick, stalled: age >= 350, entities };
  }
}
