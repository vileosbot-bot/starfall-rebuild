// Exercise the production unit transforms, including weapon mounts and renderer facing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../dist/sim.js';
import { M, Q } from '../dist/glkit.js';
import { HERO_BUILDERS, MAGE_CRADLE_POSE } from '../dist/models3d.js';
import { Renderer } from '../dist/render.js';
import { Renderer3D } from '../dist/render3d.js';

const ids = ['tank', 'fighter', 'mage', 'assassin', 'marksman'];
const directions = [[1, 0], [-1, 0], [0.8, -0.6], [-0.8, 0.6]];
const radians = Math.PI / 180;

function attack(id, dx, dy) {
  const world = new World({ heroId: id, noSpawns: true, noBots: true, seed: 1122 });
  const p = world.player;
  const enemy = world.entities.find(e => e.type === 'hero' && e.team !== p.team);
  p.x = 0; p.y = 0; enemy.x = dx * 1.6; enemy.y = dy * 1.6;
  enemy.visibleTo[p.team] = true;
  world._buildGrid();
  assert.ok(world.command({ type: 'attack', targetId: enemy.id }).ok);
  world.step(1 / 30);
  assert.ok(p.attackFlash > 0, 'simulation started the attack');
  return p;
}

// Probe exactly the matrix passed to the mesh draw, after the unit root and pose hierarchy.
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
  renderer._draw = (mesh, matrix) => drawn.set(mesh, matrix);
  return { renderer, drawn };
}

// The soundboard is baked in the inverse left-arm cradle frame by the mage builder.
const cradle = MAGE_CRADLE_POSE;
const pipaNormal = M.project(M.chain(
  M.invert(M.mul(Q.toMat4(Q.fromEuler(...cradle.armL)), Q.toMat4(Q.fromEuler(...cradle.foreL)))),
  M.rotY(-8 * radians), M.rotX(-14 * radians),
), 0, 0, 1).slice(0, 3);

for (const id of ids) {
  test('3D ' + id + ' strikes into the target hemisphere', () => {
    const model = HERO_BUILDERS[id]('blue');
    const { renderer, drawn } = rig(model);
    for (const [dx, dy] of directions) {
      const p = attack(id, dx, dy);
      renderer.state.clear();
      const st = renderer._state(p, 1 / 60);
      delete st.blendState; // Sample authored keyframes, independent of the preceding action.
      function measure(phase, variant, skill = null) {
        Object.assign(st, { atk: phase, atkCount: variant, skill, skillT: phase, skillDur: 1 });
        renderer._unit(p, st, p, 1, null);
        const offhand = id === 'assassin' && (skill === 's2' || variant === 1);
        const joint = offhand || id === 'marksman' || id === 'mage' ? 'weaponL' : 'weaponR';
        const axis = { tank: [0, 0, 1], fighter: [0, 1, 0], assassin: [0, 0, -1], marksman: [0, -1, 0], mage: pipaNormal }[id];
        const m = drawn.get(model.groups[joint]);
        const hand = M.project(m, ...model.pivots[joint]);
        const [x, y, z] = M.project(m, ...axis).map((v, i) => v - m[12 + i]);
        const length = Math.hypot(x, y, z);
        return { forward: (x * dx + z * dy) / length, up: y / length, hand: (hand[0] - p.x) * dx + (hand[2] - p.y) * dy };
      }
      const variants = { tank: 3, fighter: 3, assassin: 2, mage: 1, marksman: 1 }[id];
      for (let variant = 0; variant < variants; variant++) {
        for (const phase of [.55, .58, .60, .62]) {
          const m = measure(phase, variant);
          assert.ok(m.forward > .15 && m.hand > 0, JSON.stringify({ id, variant, phase, ...m }));
          if (id === 'fighter' && variant === 1) assert.ok(Math.abs(m.up) < .15, 'backhand axe stays level');
        }
      }
      if (id === 'marksman') {
        for (const skill of [null, 's1', 'ult']) for (let i = 0; i <= 100; i++) {
          const m = measure(i / 100, 0, skill);
          assert.ok(m.forward > .55 && m.hand > 0, 'draw, release and recovery all face forward');
        }
        assert.ok(measure(.35, 0).forward > .97);
        assert.ok(measure(.38, 0, 'ult').up > .4, 'volley aims above the forward horizon');
      }
      if (id === 'fighter') {
        for (const phase of [.28, .40, .56, .65]) {
          const m = measure(phase, 0, 's1');
          assert.ok(m.forward > .4 && Math.abs(m.up) < .1, 'waist-high sweep travels across the front');
        }
      }
      if (id === 'assassin') {
        assert.ok(measure(.55, 0, 's1').forward > .75);
        assert.ok(measure(.55, 0, 's2').forward > .95, 'released offhand dagger points downrange');
      }
    }
  });
}

// Capture actual painted geometry after all Canvas transforms, including the attack lean.
// Identify each weapon by its painted material and measure its grip-to-tip direction.
function weaponPath(id, p) {
  let matrix = M.ident(), points = [], weapon;
  const stack = [];
  const style = { tank: '#c9d2da', fighter: '#5a2c22', mage: '#e2c08a', assassin: '#9fc2c8', marksman: '#c8a870' }[id];
  const point = (x, y) => points.push(M.project(matrix, x, y, 0)[0]);
  const keep = color => { if (color === style) weapon = [...points]; };
  const ctx = {
    save() { stack.push(matrix); }, restore() { matrix = stack.pop(); },
    scale(x,y) { matrix = M.mul(matrix, M.scale(x,y,1)); },
    translate(x,y) { matrix = M.mul(matrix, M.translate(x,y,0)); },
    rotate(a) { matrix = M.mul(matrix, M.rotZ(a)); },
    beginPath() { points = []; }, closePath() {}, moveTo: point, lineTo: point,
    ellipse: point, quadraticCurveTo(cx, cy, x, y) { point(x,y); },
    fill() { keep(this.fillStyle); }, stroke() { keep(this.strokeStyle); },
  };
  const r = Object.assign(Object.create(Renderer.prototype), { previous: new Map(), time: 1, vfx: { spinAuras: new Map() } });
  r._entity(ctx, p, false, 0);
  assert.ok(weapon?.length, id + ' drew its weapon');
  if (id === 'mage') return weapon[0]; // The cradled soundbox lies on the facing side of the body.
  const tip = id === 'tank' ? 3 : 1;
  return weapon[tip] - weapon[0];
}

for (const id of ids) {
  test('2D ' + id + ' attack draws its weapon on the target side', () => {
    for (const [dx, dy] of directions) {
      const p = attack(id, dx, dy);
      p.attackFlash *= .5;
      assert.ok(weaponPath(id, p) * Math.sign(dx) > .03, 'weapon faces target at ' + p.facing);
    }
  });
}
