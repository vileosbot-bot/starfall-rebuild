import { Renderer3D } from './render3d.js';
import { MAP } from './sim.js';
import { VERTEX_STRIDE, mesh } from './glkit.js';
import { tower } from './models3d.js';
import { relativeTeam } from './minimap.js';

export function selectHighDetailTowerSpecs(camera, limit = 4) {
  const x = Number.isFinite(camera?.x) ? camera.x : 0;
  const y = Number.isFinite(camera?.y) ? camera.y : 0;
  const count = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 4;
  return MAP.towers
    .map((spec, index) => ({
      spec,
      index,
      distance: (spec.x - x) ** 2 + (spec.y - y) ** 2,
    }))
    .sort((a, b) => a.distance - b.distance || a.index - b.index)
    .slice(0, count)
    .map(entry => entry.spec);
}

const SOCKET_Y = 3.91, FAR_CROWN_Y = 4.8, FAR_SHAFT_Y = 3.24, GEM_CLEARANCE = .16;

// Move only the upper profile; keep the foot and shoulder width unchanged.
function scaleUpper(data, anchor, scale) {
  const vertices = new Float32Array(data);
  for (let i = 0; i < vertices.length; i += VERTEX_STRIDE) {
    if (vertices[i + 1] < anchor) continue;
    vertices[i + 1] = anchor + (vertices[i + 1] - anchor) * scale;
    const nY = vertices[i + 4] / scale;
    const length = Math.hypot(vertices[i + 3], nY, vertices[i + 5]) || 1;
    vertices[i + 3] /= length; vertices[i + 4] = nY / length; vertices[i + 5] /= length;
  }
  return vertices;
}

function maxY(geo) {
  const data = geo.data();
  let value = -Infinity;
  for (let i = 1; i < data.length; i += VERTEX_STRIDE) value = Math.max(value, data[i]);
  return value;
}

function maxRadius(geo) {
  const data = geo.data();
  let value = 0;
  for (let i = 0; i < data.length; i += VERTEX_STRIDE) {
    value = Math.max(value, Math.hypot(data[i], data[i + 2]));
  }
  return value;
}

function calibratedScale(source, dimensions) {
  const assetHeight = Number(dimensions?.[1]) || 4.5;
  const assetRadius = Math.max(Number(dimensions?.[0]) || 2.2, Number(dimensions?.[2]) || 2.2) * 0.5;
  const sourceHeight = Math.max(maxY(source.base), source.gemY + maxY(source.gem));
  const sourceRadius = maxRadius(source.base);
  return Math.min(sourceHeight / assetHeight, sourceRadius / assetRadius);
}

// gen_defense_tower.py:add_crystal shares the 3.91 socket plane with the crown.
// Only crystal faces have a vertex above that plane. Keep the source buffer intact.
export function splitTowerCrystal(data) {
  const base = [], gem = [], n = VERTEX_STRIDE;
  for (let i = 0; i < data.length; i += 3 * n) {
    const top = Math.max(data[i + 1], data[i + n + 1], data[i + 2 * n + 1]);
    (top > 3.92 ? gem : base).push(...data.subarray(i, i + 3 * n));
  }
  for (let i = 1; i < gem.length; i += n) gem[i] -= SOCKET_Y;
  return { base: new Float32Array(base), gem: new Float32Array(gem) };
}

const originalUnit = Renderer3D.prototype._unit;
if (typeof originalUnit !== 'function') {
  throw new Error('Renderer3D._unit is unavailable for defense tower integration');
}

Renderer3D.prototype._unit = function(e, st, p, T, fa, dt = 0, quality = 'high', xray = null, shadowOnly = false) {
  if (e?.type !== 'tower' || !e.alive || xray) {
    return originalUnit.call(this, e, st, p, T, fa, dt, quality, xray, shadowOnly);
  }

  const pack = globalThis.BlenderAssetPacks?.defenseTower;
  const assets = globalThis.BlenderAssets;
  if (!pack && !assets?.pieces?.towerBase) {
    return originalUnit.call(this, e, st, p, T, fa, dt, quality, xray, shadowOnly);
  }

  const paletteTeam = relativeTeam(e.team, p?.team || this.paletteViewer);
  const paired = !!(pack?.[paletteTeam] && assets?.pieces?.towerBase);
  const key = e.type + paletteTeam + (e.tier || 0);
  let model = this.towerModels.get(key);
  if (!model) {
    const source = tower(paletteTeam, e.tier || 1);
    const dimensions = pack?.metadata?.[paletteTeam]?.dimensionsXYZ;
    const fullScale = calibratedScale(source, dimensions);
    const gemY = paired ? SOCKET_Y * fullScale + GEM_CLEARANCE : source.gemY;
    const peak = maxY(source.gem);
    model = {
      base: mesh(this.gl, source.base),
      // Raise the crystal foot without lifting the original far crystal tip.
      gem: mesh(this.gl, paired ? scaleUpper(source.gem.data(), 0, (source.gemY + peak - gemY) / peak) : source.gem),
      ruin: mesh(this.gl, source.ruin),
      gemY,
      fullScale,
    };
    this.towerModels.set(key, model);
  }

  const selected = selectHighDetailTowerSpecs(this.camera, 4).some(spec =>
    spec.team === e.team && spec.lane === e.lane && spec.tier === e.tier
  );

  let replacement = null;

  if (selected && pack?.[paletteTeam]) {
    replacement = this._defenseTowerMeshes?.get(paletteTeam);
    if (!replacement) {
      this._defenseTowerMeshes ??= new Map();
      const parts = splitTowerCrystal(pack[paletteTeam]);
      replacement = { base: mesh(this.gl, parts.base), gem: mesh(this.gl, parts.gem) };
      this._defenseTowerMeshes.set(paletteTeam, replacement);
    }
    const scale = model.fullScale;
    replacement = { ...replacement, scale, gemY: SOCKET_Y * scale + GEM_CLEARANCE };
  } else if (assets?.pieces?.towerBase) {
    this._defenseTowerBaseMeshes ??= new Map();
    const crownY = paired ? SOCKET_Y * model.fullScale : FAR_CROWN_Y;
    let base = this._defenseTowerBaseMeshes.get(crownY);
    if (!base) {
      const data = assets.load('towerBase');
      base = mesh(this.gl, paired ? scaleUpper(data, FAR_SHAFT_Y,
        (crownY - FAR_SHAFT_Y) / (FAR_CROWN_Y - FAR_SHAFT_Y)) : data);
      this._defenseTowerBaseMeshes.set(crownY, base);
    }
    replacement = { ...model, base };
  }
  return originalUnit.call(this, e, st, p, T, fa, dt, quality, xray, shadowOnly, replacement);
};
