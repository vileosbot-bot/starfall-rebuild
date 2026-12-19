// Build the single-file trial build from dist/.
// 拟放位置：scripts/build-single.mjs（vileosbot-bot/starfall-rebuild）
// 来源：tracks/codex-iter-02/build-single.mjs（已验证的压缩版口径，线上 606K 版
// 就是这个口径；与 tools 下 pack-single.py 的不压缩 813K 版同源但尺寸不同）。
// 改动只在路径：相对路径 + 输出目录自动创建，不含任何 /home/hatch 绝对路径，
// 默认输出改为 pages-dist/index.html（供 CI 直接部署，不覆盖仓库里
// 已提交的 starfall-3d-single.html）。
//
// Single-file packaging:
//   - JS: esbuild bundle of dist/app.js, --format=esm, minified with UTF-8 output.
//   - CSS: two minified <style> blocks, style.css then hud.css, each followed by one newline.
//   - HTML: dist/index.html with the two <link> tags replaced by the style blocks
//     and the <script src="./app.js"> replaced by the inline bundle.
// Iron rule (AGENTS.md): String.replace MUST use a replacement FUNCTION,
// never a plain string, or "$$" in the bundle gets collapsed to "$".
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const repo = process.argv[2] || path.resolve(process.cwd());
const out = process.argv[3] || path.join(repo, 'pages-dist', 'index.html');
const esbuild = path.join(repo, 'node_modules', '.bin', 'esbuild');

const html = fs.readFileSync(path.join(repo, 'dist', 'index.html'), 'utf8');
function minify(input, flags = []) {
  return execFileSync(esbuild, [input, '--minify', '--charset=utf8', ...flags], {
    cwd: repo,
    stdio: ["ignore", "pipe", "inherit"],
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
}
const styleCss = minify('dist/style.css');
const hudCss = minify('dist/hud.css');
// Keep the literal $$ selector helper in the standalone build.
const bundle = minify('scripts/build-single-entry.mjs', ['--bundle', '--format=esm', '--minify-identifiers=false']);

const styleBlock =
  '  <style>\n' + styleCss + '\n</style>\n' +
  '  <style>\n' + hudCss + '\n</style>';
const linkTags =
  '  <link rel="stylesheet" href="./style.css">\n' +
  '  <link rel="stylesheet" href="./hud.css">';
if (!html.includes(linkTags)) throw new Error('link tags not found in dist/index.html');

const assetTag = '  <script src="./blender-assets.js"></script>';
const assets = fs.readFileSync(path.join(repo, 'dist/blender-assets.js'), 'utf8');
if (!html.includes(assetTag)) throw new Error('Blender asset tag missing');
const towerAssetTag = '  <script src="./blender-assets-towers.js"></script>';
const towerAssets = fs.readFileSync(path.join(repo, 'dist/blender-assets-towers.js'), 'utf8');
if (!html.includes(towerAssetTag)) throw new Error('tower asset tag missing');
const towerRenderTag = '  <script type="module" src="./defense-tower-render.js"></script>';
if (!html.includes(towerRenderTag)) throw new Error('tower renderer module tag missing');
const extraAssetTag = '  <script src="./blender-assets-extra.js"></script>';
const extraAssets = fs.readFileSync(path.join(repo, 'dist/blender-assets-extra.js'), 'utf8');
if (!html.includes(extraAssetTag)) throw new Error('Extra Blender asset tag missing');
const scriptTag = '  <script type="module" src="./app.js"></script>';
if (!html.includes(scriptTag)) throw new Error('script tag not found in dist/index.html');
const scriptBlock = '  <script type="module">\n' + bundle + '\n</script>';

// Replacement functions on purpose: the bundle contains "$$" (querySelectorAll
// helper) and a plain-string replacement would collapse it to "$".
const packed = html.replace(linkTags, () => styleBlock)
  .replace(assetTag, () => `  <script>${assets}</script>`)
  .replace(towerAssetTag, () => `  <script>${towerAssets}</script>`)
  .replace(towerRenderTag, () => '')
  .replace(extraAssetTag, () => `  <script>${extraAssets}</script>`)
  .replace(scriptTag, () => scriptBlock);
if (!packed.includes(bundle) || !bundle.includes('$$')) {
  throw new Error('Inline bundle or $$ selector helper changed during packaging');
}
if (packed.includes('href="./') || packed.includes('src="./') || /\b(?:from|import)\s*['"]\.\//.test(packed)) {
  throw new Error('Packed output still references local ./ assets');
}
// Hash every byte of the final UTF-8 document with ONLY the two ID values empty.
// Hashing the stamped bytes into their own ID would require a circular fixed point.
// version.json also records the ordinary SHA-256 of the exact bytes sent to Pages.
const charset = '  <meta charset="UTF-8">';
if (packed.split(charset).length !== 2) throw new Error('Expected exactly one charset insertion point');
const stamp = id => packed.replace(charset, () => charset + '\n' +
  `  <meta name="starfall-build-id" content="${id}">\n` +
  `  <script>Object.defineProperty(window,"__STARFALL_BUILD__",{value:"${id}",writable:false,configurable:false});</script>`);
const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const git = execFileSync('git', ['rev-parse','--short=12','HEAD'], { cwd: repo, encoding: 'utf8' }).trim();
if (!/^[0-9a-f]{12,64}$/.test(git)) throw new Error('Cannot identify checked-out commit');
const utc = new Date().toISOString();
const normalizedSha256 = digest(stamp(''));
const buildId = `${git}-${utc}-${normalizedSha256.slice(0, 8)}`;
const output = stamp(buildId);
const version = { buildId, sha256: digest(output), normalizedSha256 };
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, output);
fs.writeFileSync(path.join(path.dirname(out), 'version.json'), JSON.stringify(version, null, 2) + '\n');
console.log(JSON.stringify({ out, bytes: Buffer.byteLength(output), ...version }));
