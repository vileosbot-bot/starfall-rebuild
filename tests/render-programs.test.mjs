import test from 'node:test';
import assert from 'node:assert/strict';
import { program, MESH_VS, MESH_FS } from '../dist/glkit.js';
import { Renderer3D } from '../dist/render3d.js';

function context(parallel = true) {
  const linked = [], deleted = [], checks = [];
  const gl = {
    VERTEX_SHADER: 1, FRAGMENT_SHADER: 2, LINK_STATUS: 3,
    getExtension(name) {
      assert.equal(name, 'KHR_parallel_shader_compile');
      return parallel ? { COMPLETION_STATUS_KHR: 4 } : null;
    },
    createVertexArray: () => ({}),
    createProgram: () => ({}), createShader: type => ({ type }),
    shaderSource(shader, source) { shader.source = source; },
    compileShader() {}, attachShader(p, shader) { p[shader.type] = shader.source; },
    deleteShader() {}, linkProgram(p) { linked.push(p); },
    flush() { assert.equal(linked.length, 9); },
    isContextLost: () => false,
    getProgramParameter(p, key) {
      checks.push(key);
      return key === 4 ? p.ready : !p.failed;
    },
    getUniformLocation: (_, name) => name,
    getProgramInfoLog: () => 'bad link',
    deleteProgram(p) { deleted.push(p); },
  };
  const canvas = { getContext(type, attrs) {
    assert.equal(type, 'webgl2');
    assert.equal(attrs.alpha, true);
    assert.equal(attrs.antialias, false);
    return gl;
  } };
  return { gl, canvas, linked, deleted, checks };
}

test('r331 queues all nine links, yields while pending and consumes each handle once', async () => {
  const { gl, canvas, linked, deleted, checks } = context();
  const batch = Renderer3D.prepare(canvas);
  assert.equal(linked.length, 9);
  assert.deepEqual(checks, []);
  let ticked = false;
  setTimeout(() => {
    ticked = true;
    for (const p of linked) p.ready = true;
  }, 0);
  await batch.wait();
  assert.ok(ticked);
  assert.ok(checks.length >= 10 && checks.every(key => key === 4));
  const renderer = Object.assign(Object.create(Renderer3D.prototype), { gl });
  renderer._initEffects();
  assert.equal(renderer.shadowP.p, linked[5]);
  assert.equal(renderer.bloomCompositeP.p, linked[8]);
  for (const p of linked.slice(0, 5).reverse()) {
    const result = program(gl, p[1], p[2], ['uVP']);
    assert.equal(result.p, p);
    assert.equal(result.u.uVP, 'uVP');
  }
  assert.equal(linked.length, 9);
  batch.dispose();
  assert.deepEqual(deleted, []);
  assert.notEqual(program(gl, MESH_VS, MESH_FS, []).p, linked[0]);
});

test('r331 without KHR defers link validation, isolates contexts and frees unused handles', async () => {
  const { gl, canvas, linked, deleted, checks } = context(false);
  const batch = Renderer3D.prepare(canvas);
  await batch.wait();
  assert.deepEqual(checks, []);
  const other = context(false);
  assert.notEqual(program(other.gl, MESH_VS, MESH_FS, []).p, linked[0]);
  linked[0].failed = true;
  assert.throws(() => program(gl, MESH_VS, MESH_FS, []), /bad link/);
  assert.deepEqual(checks, [gl.LINK_STATUS]);
  batch.dispose();
  batch.dispose();
  assert.deepEqual(deleted, linked);
});
