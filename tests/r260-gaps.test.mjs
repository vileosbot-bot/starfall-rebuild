import test from 'node:test';
import assert from 'node:assert/strict';
import { MESH_VS, MESH_FS } from '../dist/glkit.js';

// GLSL ES 3.00: default numeric precision is highp in a vertex shader;
// fragment int defaults to mediump, and fragment float has no default.
// A shared uniform must have the same type and effective precision in both
// stages. Testing only explicit float qualifiers missed r246's uMode.
function uniformSignature(source, stage, name) {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  const declaration = code.match(new RegExp(
    `\\buniform\\s+(?:(lowp|mediump|highp)\\s+)?(int|float|vec[234])\\s+${name}\\s*;`
  ));
  assert.ok(declaration, `${stage}: missing uniform ${name}`);
  const [, explicit, type] = declaration;
  const scalar = type === 'int' ? 'int' : 'float';
  const precision = code.match(new RegExp(`\\bprecision\\s+(lowp|mediump|highp)\\s+${scalar}\\s*;`))?.[1];
  const defaultPrecision = stage === 'vertex' ? 'highp' : scalar === 'int' ? 'mediump' : undefined;
  const effective = explicit ?? precision ?? defaultPrecision;
  assert.ok(effective, `${stage}: missing effective precision for ${name}`);
  return { type, precision: effective };
}

for (const [name, type] of [
  ['uMode', 'int'], ['uTint', 'vec4'], ['uAdd', 'vec3'],
  ['uEye', 'vec3'], ['uTime', 'float'],
]) {
  test(`r260 mesh program links compatible shared uniform ${name}`, () => {
    const vertex = uniformSignature(MESH_VS, 'vertex', name);
    const fragment = uniformSignature(MESH_FS, 'fragment', name);
    assert.equal(vertex.type, type);
    assert.equal(fragment.type, type);
    assert.deepEqual(vertex, fragment, `${name}: VS and FS effective precision must match for WebGL2 link`);
  });
}
