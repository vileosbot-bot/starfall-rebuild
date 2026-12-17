// Keep the offline single-player pack and the networked MVP separate.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const coopFiles = Object.freeze([
  'coop.html', 'coop-app.js', 'coop-protocol.js', 'coop-host.js', 'sim.js', 'controls.js', 'touch.js',
  'coop-game.html', 'coop-game-net.js', 'coop-game-lobby.js', 'coop-game-world.js',
]);

export function copyCoop(repo, output) {
  mkdirSync(output, { recursive: true });
  for (const file of coopFiles) copyFileSync(path.join(repo, 'dist', file), path.join(output, file));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const repo = path.resolve(process.argv[2] ?? '.');
  const output = path.resolve(process.argv[3] ?? path.join(repo, 'pages-dist'));
  execFileSync(process.execPath, [path.join(repo, 'scripts', 'build-single.mjs'), repo, path.join(output, 'index.html')], {
    cwd: repo,
    stdio: 'inherit',
  });
  copyCoop(repo, output);
}
