import test from 'node:test';
import assert from 'node:assert/strict';
import { M } from '../dist/glkit.js';
import { Renderer3D, groundY } from '../dist/render3d.js';

const dt = 1 / 60;
const unit = (extra = {}) => ({ id: 1, type: 'hero', heroId: 'fighter', team: 'red',
  alive: true, x: 0, y: 0, facing: 0, radius: .6, visibleTo: { blue: true }, ...extra });

// Real frame admission and real _state; substitute only drawing sinks, camera
// movement, and VFX output. Identity VP makes the cull/reentry deterministic.
function fixture(e) {
  const world = { player: null, entities: [e], time: 0, events: [], effects: [] };
  const draws = [];
  const noop = () => {};
  const gl = { drawingBufferWidth: 4, drawingBufferHeight: 4,
    enable: noop, disable: noop, depthFunc: noop, depthMask: noop,
    bindFramebuffer: noop, viewport: noop, colorMask: noop, clearColor: noop,
    clear: noop, uniform1f: noop, uniform1i: noop, uniformMatrix4fv: noop,
    useProgram: noop, activeTexture: noop, bindTexture: noop, blendFunc: noop,
    bindVertexArray: noop };
  const r = Object.assign(Object.create(Renderer3D.prototype), {
    gl, clock: 0, time: 0, lost: false, fxWorld: world, state: new Map(), stats: {},
    _rimFlash: { blue: 0, red: 0 }, _rewardFloats: [], _rimEventId: 0,
    camera: { x: 0, y: 0 }, hasCamera: true, manualTime: 0, vp: M.ident(),
    _atmoVec: [], _detailVec: [], chunks: [], tuftChunks: [],
    vfx: { update: noop, emitEnvFx: noop, visualPos: () => ({ active: false }), statusFx: new Map() },
    envFx: { update: () => [] },
    fx: { ground: { n: 0 }, glow: { n: 0 }, xray: { n: 0 } },
    meshP: { u: {} }, fxP: { p: {}, u: {} },
    _stepReach: noop, _detectTallFocus: noop, _stepTallFocus: noop, _stepShake: noop, _updateCamera: noop,
    _resolveFrameProfile: () => ({ shadow: false, bloom: false, props: 0, foliage: 0, windScale: 1 }),
    _drawGround: noop, _drawCloudSea: noop, _draw: noop, _flat: noop, _ringArc: noop,
    _drawMapAtmosphereFx: noop, _effects: noop, _presentBattlePass: noop, _overlay: noop,
    _useMesh: noop, _flush: noop, _drawProjectileMeshes: () => 0,
    _unit(entity, st, p, t, fa, step, quality, xray) {
      if (!xray) draws.push(entity.id);
      return 1;
    },
  });
  return { r, world, draws, frame() {
    draws.length = 0;
    world.time += dt;
    r.draw(world, { dt, quality: 'high' });
    return r.state.get(e.id);
  } };
}

for (const reason of ['frustum', 'fog']) {
  test(`GAP-376: ${reason} reentry snaps once, not on consecutive visible frames`, () => {
    const e = unit(), f = fixture(e), st = f.frame();
    assert.ok(st);
    assert.deepEqual(f.draws, [e.id]);
    const previousBlend = { action: 'walk', curPose: { old: true }, fromPose: { old: true }, blendT: .25, blendDur: 1 };
    const previousCape = { old: true }, previousSimple = { old: true };
    Object.assign(st, { blendState: previousBlend, cape: previousCape, simpleCape: previousSimple,
      lastClothTime: f.r.clock, move: .8, moveHold: .085 });
    f.frame();
    assert.equal(st.blendState, previousBlend, 'continuous visibility preserves blending');
    assert.equal(st.cape, previousCape);
    assert.equal(st.simpleCape, previousSimple);

    if (reason === 'frustum') e.x = 30;
    else e.visibleTo.blue = false;
    f.frame();
    assert.deepEqual(f.draws, [], 'excluded unit never enters opaque pass');
    assert.equal(st.poseCulled, true);
    assert.equal(st.blendState, previousBlend, 'cull records, but does not advance/reset the pose');
    assert.equal(st.cape, previousCape);

    e.x = .5; e.y = -.25; e.facing = 1.4; e.visibleTo.blue = true;
    f.world.effects.push({ kind: 'cast', slot: 0, unitId: e.id, heroId: e.heroId });
    assert.equal(f.frame(), st, 'retain the existing unit state and gameplay-derived bookkeeping');
    assert.deepEqual(f.draws, [e.id]);
    assert.equal(st.poseCulled, false);
    assert.deepEqual(st.blendState, { action: null, curPose: null, fromPose: null, blendT: 1, blendDur: .12 });
    assert.equal(st.cape, null);
    assert.equal(st.simpleCape, null);
    assert.equal(st.lastClothTime, undefined);
    assert.deepEqual([st.x, st.y, st.gy], [e.x, e.y, groundY(e.x, e.y)]);
    assert.equal(st.yaw, e.facing);
    assert.equal(st.yawVel, 0);
    assert.equal(st.move, 0, 'unobserved motion is not interpreted as current gait speed');
    assert.equal(st.moveHold, 0);
    assert.equal(st.skill, 's1', 'a freshly ingested cast is not lost by pose snap');
    assert.equal(st.skillT, dt);

    const nextBlend = st.blendState, nextCape = { new: true };
    st.cape = nextCape;
    f.frame();
    assert.equal(st.blendState, nextBlend, 'no repeated snap while visible');
    assert.equal(st.cape, nextCape);
  });
}

test('GAP-376: reentry resets a super-minion standard chain, not its gait phase', () => {
  const e = unit({ type: 'minion', variant: 'super' }), f = fixture(e), st = f.frame();
  const oldStandards = [{ old: true }], walk = st.walk;
  st.standards = oldStandards;
  e.x = 30; f.frame();
  assert.equal(st.poseCulled, true);
  assert.equal(st.standards, oldStandards);
  e.x = .5; f.frame();
  assert.equal(st.standards, null);
  assert.equal(st.walk, walk, 'reentry does not synthesize a walk step');
});

test('GAP-376: fresh units and offscreen structures are not stale movable poses', () => {
  const e = unit({ x: 30 }), f = fixture(e);
  assert.equal(f.frame(), undefined, 'do not allocate a pose for a never-seen offscreen unit');
  e.x = 0;
  assert.equal(f.frame().poseCulled, undefined);
  const tower = unit({ type: 'tower' }), g = fixture(tower), st = g.frame();
  tower.x = 30; g.frame();
  assert.equal(st.poseCulled, undefined, 'structure shadow ownership is unchanged');
});
