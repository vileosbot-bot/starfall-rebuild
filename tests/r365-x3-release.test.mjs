import assert from 'node:assert/strict';
import test from 'node:test';
import '../dist/blender-assets-extra.js';
import { M, VERTEX_STRIDE } from '../dist/glkit.js';
import { enableBattleAnimations } from '../dist/models3d.js';
import { Renderer3D } from '../dist/render3d.js';
import { World } from '../dist/sim.js';

const minions = ['melee', 'ranged', 'siege', 'super'];
const variants = [...minions, 'mossback', 'glimwing', 'frost_golem', 'ember_golem', 'abyss_drake', 'star_colossus'];

function arena(variant) {
  const world = new World({ seed: 1122, noBots: true, noSpawns: true });
  if (minions.includes(variant)) world._spawnMinion({ variant, team: 'blue', lane: 'mid', x: 0, y: 0 });
  else world._spawnCamp(world._camps.find(c => c.variant === variant));
  const actor = world.entities.find(e => e.variant === variant);
  const target = world._unit('minion', 'red', 0, actor.range + .45, 'dummy');
  Object.assign(target, { lane: 'mid', variant: 'melee', hp: 1e7, maxHp: 1e7, stunTimer: 100 });
  Object.assign(actor, { x: 0, y: 0, facing: Math.PI / 2, targetId: target.id, _think: 0,
    _home: { x: 0, y: 0 }, _campHome: { x: 0, y: 0 } });
  world.entities = [actor, target];
  world._buildGrid();
  const renderer = Object.assign(Object.create(Renderer3D.prototype), { state: new Map() });
  return { world, actor, target, renderer };
}

// Capture the submitted model matrices facing +Z. Only the GL upload/draw is stubbed.
function probe(r, e) {
  const v = e.variant, packed = v === 'ranged', cart = v === 'siege';
  let model, marker, reach;
  Object.assign(r, {
    models: new Map(), rootMatrix: M.ident(), bodyMatrix: M.ident(), partMatrix: M.ident(),
    gl: { createVertexArray: () => ({}), createBuffer: () => ({}), bindVertexArray() {},
      bindBuffer() {}, enableVertexAttribArray() {}, vertexAttribPointer() {}, bufferData() {} },
    _model(key, build) {
      if (!model) {
        model = build();
        model.meshes = model.groups;
        model.drawCalls = Object.keys(model.meshes).length;
      }
      return model;
    },
    _draw(mesh, m) {
      const parts = model.meshes;
      if (e.type === 'monster' && !parts.armR && mesh === parts.body) reach = m[14];
      if (packed || cart) {
        if (mesh === (cart ? parts.slide : parts.body)) marker = cart ? -m[14] : m[14];
      } else if (mesh === (parts.armR || parts.head)) {
        marker = -Infinity;
        for (let i = 0; i < mesh.n; i += VERTEX_STRIDE) {
          const z = m[2] * mesh.buf[i] + m[6] * mesh.buf[i+1] + m[10] * mesh.buf[i+2] + m[14];
          marker = Math.max(marker, z);
        }
      }
    },
  });
  enableBattleAnimations(r);
  if (packed) {
    model = r._rangedMinionAsset(e.team);
    assert.equal(model.rig, 'ranged-boots');
  }
  return (st, t, dt) => {
    reach = marker = undefined;
    const calls = r._unit(e, st, null, t, null, dt);
    assert.equal(calls, model.drawCalls);
    assert.ok(Number.isFinite(marker));
    return { z: marker, reach };
  };
}

function trace(variant, fps, fast = false) {
  const { world: w, actor: e, renderer: r } = arena(variant), sample = probe(r, e);
  if (fast) e.attackSpeed = 2.5;
  let frame = 0;
  const rows = [], release = w._releaseBasic.bind(w);
  w._releaseBasic = (src, target, due) => {
    if (src === e) {
      const row = rows.at(-1);
      assert.equal(row.due, due);
      row.release = frame - row.start;
    }
    return release(src, target, due);
  };
  const dt = 1 / fps;
  for (; frame < fps * 18; frame++) {
    if (frame % (fps / 30) === 0) w.step(1 / 30);
    const pending = e._minionWindup || e._basicWindup;
    if (pending && pending.at !== rows.at(-1)?.due) rows.push({ start: frame, due: pending.at, samples: [] });
    r.time = w.time;
    const st = r._state(e, dt);
    const row = rows.at(-1);
    if (!row) continue;
    row.samples.push({ f: frame - row.start, atk: st.atk, ...sample(st, frame * dt, dt) });
    if (rows.length === 6 && row.release != null && frame - row.start > row.release + fps * .18) break;
  }
  assert.equal(rows.length, 6);
  const arm = ['melee', 'super', 'star_colossus'].includes(variant);
  return rows.map(({ start, release, samples }) => {
    assert.ok(Number.isFinite(release));
    // Isolate the arm's first forward lobe after the backswing, not its return to rest.
    const sweep = samples.filter(s => arm ? s.atk >= .19 && s.atk <= .55 : s.atk >= 0);
    const peak = key => sweep.reduce((a, b) => a[key] >= b[key] ? a : b).f;
    const front = peak('z');
    const beast = e.type === 'monster' && !arm;
    if (beast) assert.ok(sweep.every(s => Number.isFinite(s.reach)));
    const visual = beast ? peak('reach') : front;
    return { start, release, visual, delta60: (visual - release) * 60 / fps,
      ...(beast ? { head: front, headDelta60: (front - release) * 60 / fps } : {}) };
  });
}

for (const variant of variants) for (const fps of [30, 60, 120]) {
  test(`r365 ${variant}: 6 consecutive attacks at ${fps} fps vs 30 Hz releases`, t => {
    const rows = trace(variant, fps);
    t.diagnostic(JSON.stringify(rows));
    for (const row of rows) {
      assert.equal(row.release * 60 / fps, 16);
      assert.ok(Math.abs(row.delta60) <= 1, JSON.stringify(row));
      if (variant === 'mossback') assert.ok(Math.abs(row.headDelta60) <= 1, JSON.stringify(row));
    }
  });
}

test('r365: shortened windups still follow release, not a stretched .42 clip', () => {
  for (const variant of ['ranged', 'siege', 'melee', 'star_colossus', 'mossback', 'super']) {
    for (const row of trace(variant, 60, true)) {
      assert.equal(row.release, 10);
      assert.ok(Math.abs(row.delta60) <= 1, variant + ' ' + JSON.stringify(row));
    }
  }
});

for (const variant of ['siege', 'mossback']) {
  for (const mode of ['cancel', 'death', 'fog-pending', 'fog-released', 'fog-tail']) {
    test(`r365 ${variant}: ${mode} clears immediately, never replays`, () => {
      const { world: w, actor: e, target, renderer: r } = arena(variant);
      const render = (dt = 1/60) => { r.time = w.time; return r._state(e, dt); };
      let releases = 0;
      const release = w._releaseBasic.bind(w);
      w._releaseBasic = (...args) => { releases++; return release(...args); };
      assert.ok(w._basicAttack(e, target));
      const st = render();
      for (let i = 1; i <= 3; i++) { w.step(1/30); render(1/30); }
      assert.ok(st.atk > 0 && st.atk < .5);
      if (mode === 'cancel') {
        e.stunTimer = 1;
        assert.equal(w._advanceBasicWindup(e), false);
        assert.equal(e.attackTimer, 0);
      } else if (mode === 'death') {
        w._damage(target, e, 1e8, 'true', 'basic');
        assert.equal(e.alive, false);
      } else {
        // Same exclusion signal set in draw's frustum/visibility loop.
        if (mode === 'fog-tail') {
          while (!releases && w.time < .5) { w.step(1/30); render(1/30); }
          assert.equal(st.atk, .5);
        }
        st.poseCulled = true;
        const steps = mode === 'fog-released' ? 6 : 1;
        for (let i = 0; i < steps; i++) w.step(1/30);
      }
      assert.equal(render(0).atk, -1);
      for (let i = 0; i < 12; i++) { w.step(1/30); assert.equal(render(1/30).atk, -1); }
      assert.equal(releases, mode.startsWith('fog') ? 1 : 0);
    });
  }

  test(`r365 ${variant}: a new attack on re-entry can fire and recover normally`, () => {
    const { world: w, actor: e, renderer: r } = arena(variant);
    const next = () => { w.step(1/30); r.time = w.time; return r._state(e, 1/30); };
    const st = r._state(e, 1/30);
    st.poseCulled = true;
    assert.equal(next().atk, 0);
    for (let i = 0; i < 8; i++) next();
    assert.equal(st.atk, .5);
    assert.ok(Math.abs(next().atk - (.5 + 1 / 30 / .42)) < 1e-10);
    for (let i = 0; i < 7; i++) next();
    assert.equal(st.atk, -1);
  });
}

test('r365: a vanished pending before its deadline cannot be a release', () => {
  const { world: w, actor: e, renderer: r } = arena('ranged');
  w.step(1/30);
  r.time = w.time;
  assert.ok(r._state(e, 1/30).atk >= 0);
  e._minionWindup = null; // Simulate a lost pending without a release callback.
  assert.ok(e.attackTimer > 0);
  assert.equal(r._state(e, 0).atk, -1);
  r.time += .3;
  assert.equal(r._state(e, 1/30).atk, -1);
});

test('r365: a pending first observed in fog cannot replay on re-entry within the same sim tick', () => {
  const { world: w, actor: e, renderer: r } = arena('ranged');
  const st = r._state(e, 0);
  w.player.team = 'red';
  w.step(1/30);
  const pending = e._minionWindup;
  assert.ok(pending);
  assert.equal(e.attackFlash, .24);
  e.visibleTo.red = false;
  // Run the real draw exclusion loop; stop at the boundary before GL passes.
  const stop = new Error('before GL');
  Object.assign(r, { fxWorld: w, clock: 0, _rimFlash: { blue: 0, red: 0 }, _rimEventId: Infinity,
    _rewardFloats: [], hasCamera: true, manualTime: 1, vp: M.ident(), _renderPos: unit => unit,
    _stepReach() {}, _detectTallFocus() {}, _stepCameraLens() {}, _stepTallFocus() {},
    _stepShake() {}, _updateCamera() {}, _resolveFrameProfile() {},
    vfx: { update() {}, emitEnvFx() {} }, envFx: { update() {} },
    _updateUnitAnimation(world, units, seen) {
      assert.ok(!seen.has(e.id));
      throw stop;
    },
  });
  assert.throws(() => r.draw(w, { dt: 1/120 }), error => error === stop);
  assert.equal(st.poseCulled, true);
  e.visibleTo.red = true;
  assert.equal(e._minionWindup, pending);
  assert.equal(r._state(e, 1/120).atk, -1);
  for (let i = 0; i < 8; i++) {
    w.step(1/30);
    r.time = w.time;
    assert.equal(r._state(e, 1/30).atk, -1);
  }
  assert.equal(e._minionWindup, null);
  assert.ok(e.attackTimer > 0);
});
