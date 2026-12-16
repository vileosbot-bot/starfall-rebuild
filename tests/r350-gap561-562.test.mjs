import test from 'node:test';
import assert from 'node:assert/strict';
import * as rendering from '../dist/render3d.js';
import { hex } from '../dist/glkit.js';

const { Renderer3D, PROJECTILE_DEFS, computeProjectilePose } = rendering;
const requireHelper = name => {
  assert.equal(typeof rendering[name], 'function', `${name} must be exported`);
  return rendering[name];
};
function near(a, b, eps = 1e-8) {
  assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);
}

const fx = { id: 9, kind: 'projectile', team: 'blue', style: 'arrow', fromX: 0, fromY: 0,
  x: 0, y: 0, toX: 10, toY: -3, fromH: 1.5, toH: 2.9, life: .24, maxLife: .6, color: '#45a8ff' };

test('GAP-561/562: visual tiers are per type, keep legacy def fields, and make common bolt echoes opt-out', () => {
  const legacy = {
    arrow: [1, .18, 0, 10, .90, .14], orb: [1, .12, 5.5, 3.5, 1.35, .22],
    tower: [1.25, .15, 4, 6, 1.5, .28], core: [1.55, .20, 4.5, 5, 1.8, .36],
    siege: [1.20, .55, 3, 7.5, 1.15, .24], dagger: [.95, .08, 14, 0, .95, .14],
    bolt: [.85, .14, 0, 8, 1.05, .16],
  };
  assert.deepEqual(Object.keys(PROJECTILE_DEFS), Object.keys(legacy));
  for (const [type, def] of Object.entries(PROJECTILE_DEFS)) {
    assert.equal(def.id, type);
    assert.equal(def.mesh, type);
    assert.deepEqual([def.scale, def.arc, def.yawSpin, def.rollSpeed, def.glowScale, def.trailW], legacy[type]);
    assert.ok(Number.isInteger(def.echoes) && def.echoes >= 0 && def.echoes <= 4);
    assert.ok(def.echoes * def.echoGap <= .18, 'echoes stay inside the old trail length');
    assert.match(def.tail, /^#[0-9a-f]{6}$/);
    assert.match(def.tail2, /^#[0-9a-f]{6}$/);
    assert.notEqual(def.tail, def.tail2);
  }
  for (const light of ['arrow', 'dagger']) {
    for (const heavy of ['tower', 'core']) {
      assert.ok(PROJECTILE_DEFS[light].echoes > PROJECTILE_DEFS[heavy].echoes);
      assert.ok(PROJECTILE_DEFS[light].echoGap < PROJECTILE_DEFS[heavy].echoGap);
      assert.ok(PROJECTILE_DEFS[light].ribbonWidth < PROJECTILE_DEFS[heavy].ribbonWidth);
    }
  }
  assert.equal(PROJECTILE_DEFS.bolt.echoes, 0);
});

test('GAP-561: interpolate head T then recover the same parabolic position, pose and decaying alpha/scale', () => {
  const echoes = requireHelper('computeProjectileEchoes');
  for (const style of ['arrow', 'dagger', 'orb', 'tower', 'core', 'siege']) {
    const sample = { ...fx, style, yawSpin: 2.8, rollSpeed: -4.5, radius: .30 };
    const head = computeProjectilePose(sample, { prevPos: { x: 4, y: -1.2, t: .4 }, alpha: .5 });
    near(head.T, .5);
    const tail = echoes(head);
    assert.equal(tail.length, head.def.echoes);
    for (const [k, ghost] of tail.entries()) {
      const offset = (k + 1) * head.def.echoGap;
      near(ghost.T, head.T - offset);
      near(ghost.alpha, .85 - k * .25);
      near(ghost.age, head.age - offset * sample.maxLife);
      const earlier = computeProjectilePose({ ...sample, t: ghost.T, age: ghost.age });
      for (const key of ['x', 'y', 'z', 'yaw', 'pitch', 'yawSpin', 'roll', 'scaleIn']) near(ghost[key], earlier[key]);
      assert.ok(ghost.scale > 0 && ghost.scale < (tail[k - 1]?.scale ?? head.scale));
    }
  }
});

test('GAP-561: include T=0, never cross launch, retain forced roll, and permit missing/disabled echoes', () => {
  const echoes = requireHelper('computeProjectileEchoes');
  const def = PROJECTILE_DEFS.arrow, gap = def.echoGap;
  const shot = t => computeProjectilePose({ ...fx, t, life: (1 - t) * fx.maxLife, roll: .7 });
  assert.deepEqual(echoes(shot(0)), []);
  assert.deepEqual(echoes(shot(gap - 1e-6)), []);
  const [one, start] = echoes(shot(gap * 2));
  near(one.T, gap);
  assert.equal(start.T, 0);
  near(start.x, fx.fromX); near(start.y, fx.fromH); near(start.z, fx.fromY);
  near(start.scaleIn, .3);
  near(start.roll, .7);
  assert.deepEqual(echoes(shot(.6), { trailW: .2 }), []);
  assert.deepEqual(echoes(shot(.6), { echoes: 4, echoGap: 0 }), []);
  assert.deepEqual(echoes(computeProjectilePose({ ...fx, style: 'bolt' })), []);
});

test('GAP-562: resolve two independently colored widths, legacy one layer, and explicit no ribbon', () => {
  const ribbon = requireHelper('resolveProjectileRibbon');
  for (const def of Object.values(PROJECTILE_DEFS)) {
    const plan = ribbon(def, fx.color);
    assert.equal(plan.width, def.ribbonWidth);
    assert.equal(plan.tail, def.tail);
    assert.equal(plan.inner.color, def.tail2);
    assert.notEqual(plan.tail, plan.inner.color);
    near(plan.inner.width, plan.width * .45);
  }
  assert.deepEqual(ribbon({ trailW: .2 }, fx.color), { width: .2, tail: fx.color, inner: null });
  assert.equal(ribbon({ ribbonWidth: 0, trailW: .3 }, fx.color), null);
  assert.equal(ribbon({}, fx.color), null);
});

function drawFx(shot, entities = [], pointVisible = undefined, prevPos = null, interp = 1) {
  const renderer = Object.create(Renderer3D.prototype);
  renderer.vfx = { decals: [], orbitShields: new Map(), critAuras: new Map(), spinAuras: new Map(),
    shapes: [], ribbons: [], particles: [] };
  renderer.attachPoints = new Map();
  renderer.eye = [3, 12, 8];
  renderer._projPrev = new Map(prevPos ? [[shot.id, prevPos]] : []);
  let bills = 0;
  renderer._bill = () => bills++;
  const buffer = { n: 0, max: 12, data: new Float32Array(12 * 9) };
  renderer._effects({ entities, pointVisible, effects: [shot] }, 1 / 60, null, buffer, null, 'blue', null, interp);
  return { renderer, buffer, bills };
}

test('GAP-561/562: actual effect path queues opaque body, translucent copies and two differently colored ribbon quads', () => {
  const shot = { ...fx, t: .4, age: .025 };
  const { renderer, buffer, bills } = drawFx(shot);
  const head = computeProjectilePose(shot);
  assert.equal(renderer._projDraws.length, 1, 'preserve opaque head');
  assert.equal(renderer._projDraws[0].tint[3], 1);
  assert.equal(bills, 2, 'preserve existing support glow billboards');
  assert.equal(buffer.n, 12, 'outer and inner quads have six vertices each');
  const vertices = i => Array.from(buffer.data.slice(i * 9, i * 9 + 9));
  const outerA = vertices(0), outerB = vertices(5), innerA = vertices(6), innerB = vertices(11);
  for (const [i, value] of hex(head.def.tail).slice(0, 3).entries()) near(outerA[i + 5], value, 1e-6);
  for (const [i, value] of hex(head.def.tail2).slice(0, 3).entries()) near(innerA[i + 5], value, 1e-6);
  const halfWidth = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / 2;
  near(halfWidth(outerA, outerB), head.def.ribbonWidth * head.scaleIn, 1e-6);
  near(halfWidth(innerA, innerB), head.def.ribbonWidth * head.scaleIn * .45, 1e-6);
  assert.deepEqual(renderer._projEchoDraws.map(e => e.tint[3]), [.85, .85 - .25, .85 - .5]);
  const drawn = [];
  renderer._projectileMesh = type => ({ type, count: 18 });
  renderer._draw = (mesh, matrix, tint) => drawn.push({ mesh, matrix: [...matrix], tint });
  assert.equal(renderer._drawProjectileMeshes(renderer._projEchoDraws), 3);
  for (const [i, echo] of renderer._projEchoDraws.entries()) {
    assert.equal(drawn[i].mesh.type, head.def.mesh);
    near(drawn[i].matrix[12], echo.x, 1e-6);
    near(drawn[i].matrix[13], echo.y, 1e-6);
    near(drawn[i].matrix[14], echo.z, 1e-6);
    assert.equal(drawn[i].tint[3], echo.alpha);
  }
});

test('GAP-561/562: explicit T ahead of an interpolated head cannot put echoes or ribbon in front', () => {
  const shot = { ...fx, toY: 0, t: .8, pos: { x: 8, y: 0 } };
  const prevPos = { x: 1, y: 0 };
  const head = computeProjectilePose(shot, { prevPos, alpha: .5 });
  near(head.x, 4.5);
  near(head.T, .8, 1e-8); // Preserve the authoritative T for the existing body height.
  const { renderer, buffer } = drawFx(shot, [], undefined, prevPos, .5);
  assert.equal(renderer._projEchoDraws.length, 3);
  near(renderer._projEchoDraws[0].x, 4.05);
  assert.ok(renderer._projEchoDraws.every(echo => echo.x < head.x));
  assert.equal(buffer.n, 12);
  near((buffer.data[0] + buffer.data[5 * 9]) / 2, 2.7, 1e-6);
});

test('GAP-559/561: fogged head adds nothing; a visible head cannot expose older points still in fog', () => {
  const owner = { id: 2, type: 'hero', heroId: 'marksman', team: 'red', x: 0, y: 0, alive: true, visibleTo: { blue: false } };
  const seen = (team, x) => team === 'blue' && x >= 5;
  const shot = { ...fx, team: 'red', ownerId: owner.id };
  const fog = drawFx({ ...shot, t: .49 }, [owner], seen);
  assert.equal(fog.renderer._projDraws.length, 0);
  assert.equal(fog.renderer._projEchoDraws.length, 0);
  assert.equal(fog.buffer.n, 0);
  assert.equal(fog.bills, 0);
  const crossing = drawFx({ ...shot, t: .55 }, [owner], seen);
  assert.equal(crossing.renderer._projDraws.length, 1);
  assert.equal(crossing.renderer._projEchoDraws.length, 1);
  near(crossing.renderer._projEchoDraws[0].x, 5.05);
  assert.equal(crossing.buffer.n, 12);
});
