// Keep the offline single-player pack and the two networked entries separate.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const coopFiles = Object.freeze([
  'coop.html', 'coop-app.js', 'coop-protocol.js', 'coop-host.js', 'sim.js', 'controls.js', 'touch.js',
  'coop-game.html', 'coop-game-net.js', 'coop-game-lobby.js', 'coop-game-world.js', 'coop-game-codec.js', 'coop-game-display.js', 'display.js',
]);

export function copyCoop(repo, output) {
  mkdirSync(output, { recursive: true });
  for (const file of coopFiles) copyFileSync(path.join(repo, 'dist', file), path.join(output, file));
}

export function verifyHomeEntry(html) {
  if (!/<a\b(?=[^>]*\sid="dual-mode")(?=[^>]*\shref="\/coop-game\.html")[^>]*>\s*双人模式\s*<\/a>/.test(html)) {
    throw new Error('index.html is missing the 双人模式 link to /coop-game.html');
  }
}

function verifyCoopEntries(output) {
  const mvp = readFileSync(path.join(output, 'coop.html'), 'utf8');
  if (!mvp.includes('<script type="module" src="./coop-app.js"></script>')) {
    throw new Error('coop.html is not the MVP room entry');
  }
  const formal = readFileSync(path.join(output, 'coop-game.html'), 'utf8');
  if (!/<button\b(?=[^>]*\sid="host")[^>]*>\s*新建房间\s*<\/button>/.test(formal) ||
      !formal.includes('<script type="module" src="./coop-game-net.js"></script>')) {
    throw new Error('coop-game.html is not the formal room entry');
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const repo = path.resolve(process.argv[2] ?? '.');
  const output = path.resolve(process.argv[3] ?? path.join(repo, 'pages-dist'));
  execFileSync(process.execPath, [path.join(repo, 'scripts', 'build-single.mjs'), repo, path.join(output, 'index.html')], {
    cwd: repo,
    stdio: 'inherit',
  });
  copyCoop(repo, output);
  verifyCoopEntries(output);
  verifyHomeEntry(readFileSync(path.join(output, 'index.html'), 'utf8'));
}
