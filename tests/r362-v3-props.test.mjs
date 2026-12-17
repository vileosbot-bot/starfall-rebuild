import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Offline contract only. Blender computes the packed triangle count and AABB
// independently via Prop.export when running props_v3_r362.py headlessly.
const read = name => readFileSync(new URL('../scripts/blender/' + name, import.meta.url), 'utf8');
const reference = read('props_r353.py');
const source = () => read('props_v3_r362.py');

function bounds(text, name) {
  const literal = text.match(new RegExp('^' + name + ' = (.+)$', 'm'))?.[1];
  assert.ok(literal, name);
  const vectors = Array.from(literal.matchAll(/\(([^()]+)\)/g), m => m[1].split(',').map(Number));
  assert.equal(vectors.length, 2);
  for (const v of vectors) {
    assert.equal(v.length, 3);
    assert.ok(v.every(Number.isFinite));
  }
  return vectors;
}

function specs(text) {
  const block = text.match(/^SPECS = \{\n([^}]+)\}/m)?.[1];
  assert.ok(block, 'missing V3 spec table');
  const rows = Array.from(block.matchAll(/^ +"(\w+)": \((\d+), (\d+), (\w+)\),$/gm),
    ([, name, seed, triangles, box]) => ({ name, seed: Number(seed), triangles: Number(triangles), box }));
  assert.deepEqual(rows.map(r => r.name), ['tree_forest', 'tree_river', 'rock_cracked', 'rock_flat']);
  return rows;
}

test('r362: fixed distinct authoring seeds feed the original Prop constructor', () => {
  const text = source();
  const rows = specs(text);
  assert.equal(new Set(rows.map(r => r.seed)).size, 4);
  assert.match(text, /seed, count, bounds = SPECS\[name\]\s+return Prop\(seed, bounds, count\)/);
  for (const { name } of rows) {
    const body = text.split('def ' + name + '():')[1]?.split('\ndef ')[0];
    assert.ok(body?.includes('p = _new("' + name + '")'), name);
  }
});

for (const family of ['tree', 'rock']) {
  test('r362: ' + family + ' variants preserve packed bounds and exact reference budget', () => {
    const text = source(), key = family.toUpperCase();
    const budget = family === 'tree' ? 148 : 72;
    assert.ok(reference.includes('Prop(seed, ' + key + '_BOUNDS, ' + budget + ')'));
    const expected = bounds(reference, key + '_BOUNDS');
    for (const row of specs(text).filter(r => r.name.startsWith(family + '_'))) {
      assert.equal(row.triangles, budget, row.name);
      assert.equal(row.box, key + '_AABB');
      assert.deepEqual(bounds(text, row.box), expected, row.name);
    }
  });
}
