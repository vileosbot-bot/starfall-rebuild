// Idle-pose regression: use the production mesh matrices, not authored Euler angles alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../dist/sim.js';
import { M } from '../dist/glkit.js';
import { HERO_BUILDERS, MARKSMAN_BOW_SPEC } from '../dist/models3d.js';
import { Renderer3D, evaluateHeroPose } from '../dist/render3d.js';

const DEG = Math.PI / 180;
const TAU = Math.PI * 2;
const times = Array.from({ length: 33 }, (_, i) => TAU * i / 32);

// Same draw-matrix probe as character-attack-pose.test.mjs.
function rig(model) {
  const renderer = Object.create(Renderer3D.prototype);
  Object.assign(renderer, {
    state: new Map(), time: 0, _hero: () => model,
    vfx: { visualPos: () => null, spinAuras: new Map() },
    _jointMats: Object.fromEntries(model.joints.map(j => [j, M.ident()])),
  });
  for (const key of ['rootMatrix', 'partMatrix', '_rotBuf', '_localBuf', '_offBuf', '_heroRootBuf']) renderer[key] = M.ident();
  model.meshes = model.groups;
  model.extraMeshes = model.extras;
  const drawn = new Map();
  renderer._draw = (mesh, matrix) => drawn.set(mesh, new Float32Array(matrix));
  const world = new World({ heroId: model.id, noSpawns: true, noBots: true, seed: 1122 });
  const p = world.player;
  p.x = p.y = 0;
  p.facing = Math.PI / 2; // Unit root yaw = 0, so model right is world +X.
  p.attackFlash = 0;
  p.shield = 0;
  const st = renderer._state(p, 1 / 60);
  delete st.blendState;
  Object.assign(st, { move: 0, atk: -1, skill: null });
  return {
    st,
    sample(t) {
      drawn.clear();
      renderer.time = t;
      // _unit sets poseInput.t = T + e.id: sample the requested phase exactly.
      renderer._unit(p, st, p, t - p.id, null, 0, 'low');
      return drawn;
    },
  };
}

// Geo stores non-indexed triangle vertices (14 floats per vertex; glkit.js).
function vertices(geo, matrix, keep = () => true) {
  assert.ok(matrix, 'mesh was drawn');
  const result = [];
  for (let i = 0; i < geo.n; i += 14) {
    const x = geo.buf[i], y = geo.buf[i + 1], z = geo.buf[i + 2];
    if (keep(x, y, z)) result.push(M.project(matrix, x, y, z));
  }
  assert.ok(result.length > 0, 'nonempty geometry sample');
  return result;
}

// TU @1155517 / al @1155456: the actual axe blade, not its shaft, clears the face.
// FU/UU @1188677,1192238: Fan Kuai actually carries a Han sword along local +Z.
for (const id of ['fighter', 'tank']) {
  test(id + ' idle blade stays outside the head cylinder throughout breathing', () => {
    const model = HERO_BUILDERS[id]('blue');
    const { sample } = rig(model);
    const s = model.spec;
    const clearance = (Math.max(s.headRx, s.headRz) + 0.04) * model.worldScale;
    for (const t of times) {
      const drawn = sample(t);
      const head = M.project(drawn.get(model.groups.head), 0, s.headBaseY + s.headH * 0.52, 0);
      const blade = vertices(model.groups.weaponR, drawn.get(model.groups.weaponR),
        (x, y, z) => id === 'fighter' ? y >= s.handY + 0.62 : z >= 0.04 + 0.095);
      const lateral = Math.min(...blade.map(v => v[0] - head[0]));
      const radial = Math.min(...blade.map(v => Math.hypot(v[0] - head[0], v[2] - head[2])));
      assert.ok(lateral > clearance && radial > clearance,
        JSON.stringify({ id, t, lateral, radial, clearance }));
    }
  });
}

// LU @1173179: the real bow limbs span local Z, not the arrow's local -Y axis.
test('marksman idle bow hangs down and both tips stay below the shoulder', () => {
  const model = HERO_BUILDERS.marksman('blue');
  const { sample, st } = rig(model);
  const s = model.spec, B = MARKSMAN_BOW_SPEC;
  for (const t of times) {
    const drawn = sample(t);
    const upM = drawn.get(model.extras.bowUp), dnM = drawn.get(model.extras.bowDn);
    assert.ok(upM && dnM, 'both bow limbs were drawn');
    const up = M.project(upM, -s.shoulderX, s.handY + B.string - 0.075, 0.04 + B.tip + 0.125);
    const dn = M.project(dnM, -s.shoulderX, s.handY + B.string - 0.075, 0.04 - B.tip - 0.125);
    const axis = dn.slice(0, 3).map((v, i) => v - up[i]);
    const length = Math.hypot(...axis);
    const angle = Math.acos(Math.max(-1, Math.min(1, -axis[1] / length)));
    const shoulder = M.project(drawn.get(model.groups.armL), ...model.pivots.armL);
    const points = [
      ...vertices(model.groups.weaponL, drawn.get(model.groups.weaponL)),
      ...vertices(model.extras.bowUp, upM),
      ...vertices(model.extras.bowDn, dnM),
    ];
    const high = Math.max(...points.map(v => v[1]));
    const low = Math.min(...points.map(v => v[1]));
    assert.ok(angle < 25 * DEG, JSON.stringify({ t, angle: angle / DEG }));
    assert.ok(high < shoulder[1], JSON.stringify({ t, high, shoulder: shoulder[1] }));
    assert.ok(low > st.gy, JSON.stringify({ t, low, ground: st.gy }));
  }
});

// PU @1174718: run, attack and skill targets retain the full-size bow.
test('marksman idle-only bow adjustment does not enter combat or run target poses', () => {
  const model = HERO_BUILDERS.marksman('blue');
  for (const st of [{ move: 1 }, { atk: 0.35 },
    { skill: 's1', skillProg: 0.35 }, { skill: 's2', skillProg: 0.35 },
    { skill: 'ult', skillProg: 0.35 }]) {
    assert.equal(evaluateHeroPose(model, { t: 0, move: 0, atk: -1, ...st }).bowScale ?? 1, 1);
  }
});

// WU @1218192: the single local torso joint represents spine 5° + chest 4°.
test('assassin idle torso has the single WU forward-lean angle throughout breathing', () => {
  const model = HERO_BUILDERS.assassin('blue');
  const { sample } = rig(model);
  for (const t of times) {
    const drawn = sample(t);
    const relative = M.mul(M.invert(drawn.get(model.groups.hips)), drawn.get(model.groups.torso));
    const rx = Math.asin(Math.max(-1, Math.min(1, -relative[9])));
    assert.ok(Math.abs(rx - 9 * DEG) < 1e-5, JSON.stringify({ t, rx: rx / DEG }));
    const pose = evaluateHeroPose(model, { t, move: 0, atk: -1 });
    const idleY = -0.10 + Math.sin(t * 2.1 * 0.9) * 0.6 * 0.006;
    assert.ok(Math.abs(pose.hipsOffset[1] - idleY) < 1e-9);
  }
});

// WU @1218192 / ww @1218116: one interpolation from idle to run, not two.
test('assassin locomotion interpolates hip height once and retains the 24 degree full-run lean', () => {
  const model = HERO_BUILDERS.assassin('blue');
  for (const t of times) {
    const stride = 0.25;
    const idleY = -0.10 + Math.sin(t * 2.1 * 0.9) * 0.6 * 0.006;
    const runY = -0.12 + 0.04 * Math.cos(stride * 2 * TAU);
    const half = evaluateHeroPose(model, { t, move: 0.5, stride, atk: -1 });
    assert.ok(Math.abs(half.hipsOffset[1] - (idleY + runY) * 0.5) < 1e-9);
    const run = evaluateHeroPose(model, { t, move: 1, stride, atk: -1 });
    assert.ok(Math.abs(run.hipsOffset[1] - runY) < 1e-9);
    assert.ok(Math.abs(run.joints.hips[0] + run.joints.torso[0] - 24 * DEG) < 1e-9);
  }
});

// $U @1206730: the mage cradles the pipa; retain its existing geometry and pose.
test('mage idle pipa geometry does not enter the face cylinder', () => {
  const model = HERO_BUILDERS.mage('blue');
  const { sample } = rig(model);
  const s = model.spec;
  for (const t of times) {
    const drawn = sample(t);
    const toHead = M.mul(M.invert(drawn.get(model.groups.head)), drawn.get(model.groups.weaponL));
    for (const [x, y, z] of vertices(model.groups.weaponL, toHead)) {
      if (y < s.headBaseY || y > s.headBaseY + s.headH) continue;
      assert.ok(Math.hypot(x, z) > Math.max(s.headRx, s.headRz),
        JSON.stringify({ t, x, y, z }));
    }
  }
});

test('r112 resting palms meet the pipa fretboard, strings and recessed shield handle', () => {
  for (const id of ['mage','tank']) {
    const m = HERO_BUILDERS[id]('blue'), {sample} = rig(m);
    const mount = id === 'mage'
      ? M.chain(M.translate(.07,1.02,.30), M.rotY(-8*DEG), M.rotX(-14*DEG), M.rotZ(52*DEG), M.scale(1.12))
      : M.chain(M.translate(-.54,.98,.56), M.rotY(-24*DEG), M.rotX(-6*DEG));
    for (const t of [0,.5,2,3]) {
      const draw = sample(t);
      const local = M.invert(M.mul(draw.get(m.groups.torso),mount));
      const palm = side => M.project(M.mul(local,draw.get(m.groups['fore'+side])),
        (side==='L' ? -1 : 1)*m.spec.shoulderX, m.spec.handY-(id==='mage' ? .01 : 0), .02);
      const [x,y,z] = palm('L');
      if (id==='tank') {
        assert.ok(Math.hypot(x,z+.15)<.035 && Math.abs(y-.04)<.08, 'hand surrounds shield grip');
      } else {
        assert.ok(Math.hypot(x,y-.36,z-.03)<.04, 'left hand on fourth fret');
        const [u,v,w] = palm('R');
        assert.ok(Math.abs(u)<.045 && v>-.16 && v<.08 && Math.abs(w-.06)<.05, 'right hand at strings');
      }
    }
  }
});
