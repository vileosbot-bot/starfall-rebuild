import { Renderer3D } from './render3d.js';
import { MAP } from './sim.js';
import { M, VERTEX_STRIDE, mesh } from './glkit.js';
import { tower } from './models3d.js';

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

  const key = e.type + e.team + (e.tier || 0);
  let model = this.towerModels.get(key);
  if (!model) {
    const source = tower(e.team, e.tier || 1);
    const dimensions = pack?.metadata?.[e.team]?.dimensionsXYZ;
    model = {
      base: mesh(this.gl, source.base),
      gem: mesh(this.gl, source.gem),
      ruin: mesh(this.gl, source.ruin),
      gemY: source.gemY,
      fullScale: calibratedScale(source, dimensions),
    };
    this.towerModels.set(key, model);
  }

  const selected = selectHighDetailTowerSpecs(this.camera, 4).some(spec =>
    spec.team === e.team && spec.lane === e.lane && spec.tier === e.tier
  );

  let replacement = null;
  let fullDetail = false;
  if (selected && pack?.[e.team]) {
    replacement = this._defenseTowerMeshes?.get(e.team);
    if (!replacement) {
      this._defenseTowerMeshes ??= new Map();
      replacement = mesh(this.gl, pack[e.team]);
      this._defenseTowerMeshes.set(e.team, replacement);
    }
    fullDetail = true;
  } else if (assets?.pieces?.towerBase) {
    replacement = this._defenseTowerBaseMesh;
    if (!replacement) {
      replacement = mesh(this.gl, assets.load('towerBase'));
      this._defenseTowerBaseMesh = replacement;
    }
  }

  if (!replacement) {
    return originalUnit.call(this, e, st, p, T, fa, dt, quality, xray, shadowOnly);
  }

  const previousDraw = this._draw;
  this._draw = function(geo, matrix, tint, hit) {
    if (geo === model.base) {
      if (fullDetail) {
        return previousDraw.call(this, replacement, M.trs(e.x, 0, e.y, 0, model.fullScale), tint, hit);
      }
      return previousDraw.call(this, replacement, matrix, tint, hit);
    }
    if (fullDetail && geo === model.gem) return;
    return previousDraw.call(this, geo, matrix, tint, hit);
  };

  try {
    return originalUnit.call(this, e, st, p, T, fa, dt, quality, xray, shadowOnly);
  } finally {
    this._draw = previousDraw;
  }
};
