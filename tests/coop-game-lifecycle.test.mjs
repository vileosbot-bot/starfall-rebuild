import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

test('formal room lifecycle preserves authoritative play, retries, and settlement', () => {
  const scenario=fileURLToPath(new URL('./coop-game-lifecycle-fixture.mjs',import.meta.url));
  const result=spawnSync(process.execPath,['--experimental-vm-modules',scenario],{
    encoding:'utf-8',timeout:30000,
  });
  assert.equal(result.status,0,result.error?.message || result.stdout+'\n'+result.stderr);
  const cases=result.stdout.trim().split('\n').map(row=>JSON.parse(row));
  const summary=cases.pop();
  assert.deepEqual(summary,{tests:24,pass:24});
  assert.equal(cases.length,24);
});
