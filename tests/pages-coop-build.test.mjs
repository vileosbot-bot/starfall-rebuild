import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { coopFiles } from '../scripts/build-pages.mjs';

const repo = fileURLToPath(new URL('../', import.meta.url));

test('Pages packaging still targets the single-player builder and explicitly includes the coop page', () => {
  const workflow = readFileSync(path.join(repo, '.github/workflows/deploy.yml'), 'utf8');
  const build = readFileSync(path.join(repo, 'scripts/build-pages.mjs'), 'utf8');
  assert.match(workflow, /run: node scripts\/build-pages\.mjs \. pages-dist/);
  assert.match(workflow, /pages deploy pages-dist\b/);
  assert.match(build, /'build-single\.mjs'[^\n]*'index\.html'/);
  assert.ok(coopFiles.includes('coop.html'));
});

test('coop Pages artifacts contain the complete local static and lazy module closure unchanged', t => {
  const fixture = mkdtempSync(path.join(os.tmpdir(), 'starfall-coop-pages-'));
  t.after(() => rmSync(fixture, { recursive: true, force: true }));
  const staging = path.join(fixture, 'pages-dist');
  cpSync(path.join(repo, 'dist'), path.join(fixture, 'dist'), { recursive: true });
  mkdirSync(path.join(fixture, 'scripts'));
  // Stub only the esbuild-dependent standalone packer. Execute the shipping
  // Pages entrypoint itself, so dropping either build or copy fails this test.
  const standalone = '<!doctype html><title>standalone index fixture</title>';
  writeFileSync(path.join(fixture, 'scripts', 'build-single.mjs'), `
    import { mkdirSync, writeFileSync } from 'node:fs';
    import { dirname } from 'node:path';
    const output = process.argv[3];
    mkdirSync(dirname(output), { recursive: true });
    writeFileSync(output, ${JSON.stringify(standalone)});
  `);
  execFileSync(process.execPath, [path.join(repo, 'scripts', 'build-pages.mjs'), fixture, staging]);
  const names = readdirSync(staging).sort();
  assert.deepEqual(names, [
    'controls.js', 'coop-app.js', 'coop-game-lobby.js', 'coop-game-net.js',
    'coop-game-world.js', 'coop-game.html', 'coop-host.js', 'coop-protocol.js', 'coop.html',
    'index.html', 'sim.js', 'touch.js',
  ]);
  assert.equal(readFileSync(path.join(staging, 'index.html'), 'utf8'), standalone);
  const html = readFileSync(path.join(staging, 'coop.html'), 'utf8');
  assert.match(html, /<title>星陨战纪｜同队联机 MVP<\/title>/);
  const gameHtml = readFileSync(path.join(staging, 'coop-game.html'), 'utf8');
  assert.match(gameHtml, /<title>星陨战纪｜正式同队联机<\/title>/);
  const pending = [...(html + gameHtml).matchAll(/<script\b[^>]+src=["']\.\/([^"']+)["']/g)].map(m => m[1]);
  assert.ok(pending.includes('coop-app.js'));
  assert.ok(pending.includes('coop-game-net.js'));
  const closure = new Set(['coop.html', 'coop-game.html']);
  while (pending.length) {
    const file = pending.pop();
    if (closure.has(file)) continue;
    closure.add(file);
    const src = readFileSync(path.join(staging, file), 'utf8');
    for (const match of src.matchAll(/(?:\b(?:from|import)\s+|\bimport\(\s*)["']\.\/([^"']+)["']/g)) {
      pending.push(match[1]);
    }
  }
  assert.deepEqual([...closure].sort(), names.filter(name => name !== 'index.html'));
  assert.ok(closure.has('coop-host.js'), 'ship the dynamically imported host module');
  for (const file of closure) {
    assert.deepEqual(readFileSync(path.join(staging, file)), readFileSync(path.join(repo, 'dist', file)), file);
  }
});
