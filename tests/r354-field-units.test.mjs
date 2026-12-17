import test from 'node:test';
import assert from 'node:assert/strict';

import '../dist/blender-assets-extra.js';
import { M } from '../dist/glkit.js';
import { buildFieldUnit, enableBattleAnimations, fieldPartMatrix, fieldUnitPose } from '../dist/models3d.js';
import { Renderer3D } from '../dist/render3d.js';

const at = (variant, atk) => fieldUnitPose(variant, { atk, walk: 0, move: 0, t: 0 });
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test('shield, staff and siege rail have three distinct early loading gestures', () => {
  const peak = .125;
  close(at('melee', peak).armL, -.70);
  close(at('ranged', peak).armR, -.46 - .26 * (1 - Math.sin(Math.PI * peak)) - 1.17 * Math.sin(Math.PI * peak) + .24);
  close(at('siege', peak).slide, -.30 * Math.sin(Math.PI * peak) - .12);
  const shield = buildFieldUnit('minion', 'melee', 'blue');
  const m = phase => fieldPartMatrix('armL', shield.pivots.armL, at('melee', phase), M.ident());
  assert.notDeepEqual(m(peak), m(0));
});

test('loading returns to the original pose before release and never changes gait, feet or mesh topology', () => {
  const expected = { melee: [732, 7], ranged: [770, 8], siege: [620, 6] };
  for (const [variant, [faces, draws]] of Object.entries(expected)) {
    for (const team of ['blue', 'red']) {
      const { groups } = buildFieldUnit('minion', variant, team);
      assert.equal(Object.values(groups).reduce((sum, geo) => sum + geo.count / 3, 0), faces);
      assert.equal(Object.keys(groups).length, draws);
    }
    for (const phase of [0, .25, .5, .6, .875, 1]) {
      const { armL, armR, slide } = at(variant, phase);
      const strike = Math.sin(Math.PI * phase);
      if (variant === 'melee') close(armL, -.52);
      if (variant === 'ranged') close(armR, -.46 - .26 * (1 - strike) - 1.17 * strike);
      if (variant === 'siege') close(slide, -.30 * strike);
    }
    const legs = pose => Object.fromEntries(Object.entries(pose).filter(([key]) => key === 'lift' || key.startsWith('leg')));
    const walking = { walk: .9, move: .54, t: .7 };
    assert.deepEqual(legs(fieldUnitPose(variant, { ...walking, atk: .125 })),
      legs(fieldUnitPose(variant, { ...walking, atk: -1 })));
  }
});

test('the live packed staff gesture keeps three existing submissions and leaves boots unchanged', () => {
  const renderer = Object.create(Renderer3D.prototype);
  renderer.models = new Map();
  renderer.gl = { createVertexArray:()=>({}), createBuffer:()=>({}), bindVertexArray() {}, bindBuffer() {},
    enableVertexAttribArray() {}, vertexAttribPointer() {}, bufferData() {} };
  renderer.partMatrix = M.ident();
  renderer.bodyMatrix = M.ident();
  let draws;
  renderer._draw = (mesh, mat) => draws.push({ mesh, mat: Array.from(mat) });
  const root = M.translate(2, 0, 3);
  const run = (model, atk) => {
    draws = [];
    assert.equal(renderer._drawModel(model, root, { atk, move: 0, t: 0 }), model.drawCalls);
    return draws;
  };
  enableBattleAnimations(renderer);
  const ranged = renderer._rangedMinionAsset('blue');
  assert.equal(ranged.rig, 'ranged-boots');
  const staff = run(ranged, .125);
  assert.equal(staff.length, 3);
  assert.ok(Math.abs(staff[0].mat[2]) > .1, 'upper body preloads the packed staff');
  assert.equal(staff[1].mat[2], 0, 'left boot does not pivot with staff');
  assert.equal(staff[2].mat[2], 0, 'right boot does not pivot with staff');
  for (const phase of [-1, 0, .25, .5, .875, 1]) {
    assert.ok(run(ranged, phase).every(({ mat }) => mat[2] === 0));
  }
  assert.deepEqual(root, M.translate(2, 0, 3));
});
