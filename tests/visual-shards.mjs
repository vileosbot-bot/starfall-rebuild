// Use the same positive filters for CI execution and the partition check.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const groups = {
  'visual-scenes': ['visual regression:', 'announce banner:'],
  'visual-ui': [
    'selection layout:', 'title layout:', 'kill banner and killfeed layout:',
    'killfeed portraits,', 'settings:', 'settings r11:',
  ],
};
const pattern = prefixes => '^(?:' + prefixes.map(RegExp.escape).join('|') + ')';
const shard = process.argv[2];
if (shard) {
  assert.ok(Object.hasOwn(groups, shard), `Unknown visual shard: ${shard}`);
  console.log(pattern(groups[shard]));
} else {
  // Collect real top-level registrations, including generated names, without
  // running callbacks or requiring a browser in the check job (Node 24).
  const stub = 'data:text/javascript,export const names = []; export default name => names.push(name)';
  const { names } = await import(stub);
  const hook = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === 'node:test') return { url: stub, shortCircuit: true };
      return next(specifier, context);
    },
  });
  await import('./visual.test.mjs');
  hook.deregister();

  assert.equal(new Set(names).size, names.length, 'Duplicate visual test name');
  const seen = new Set();
  for (const [id, prefixes] of Object.entries(groups)) {
    const filter = new RegExp(pattern(prefixes));
    const selected = names.filter(name => filter.test(name));
    assert.ok(selected.length, `Empty shard: ${id}`);
    for (const name of selected) {
      assert.ok(!seen.has(name), `Overlapping visual test: ${name}`);
      seen.add(name);
    }
    console.log(`${id}: ${selected.length}`);
  }
  for (const name of names) assert.ok(seen.has(name), `Unassigned visual test: ${name}`);
}
