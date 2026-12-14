import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../dist/hud.css', import.meta.url), 'utf8');
// GAP-161: orig-ref/index.html N2/R3/N4 @1596067, units of --sk.
// Screen right/up polar angles, CSS distances from the cluster's right/bottom.
const polar = {
  attack: [0, 0, 1.62], q: [187, 1.52, 1], e: [138.5, 1.52, 1],
  r: [90, 1.52, 1.16], flash: [159.5, 2.62, .84],
  heal: [138.5, 2.62, .84], recall: [117.5, 2.62, .84],
};
const coords = Object.fromEntries(Object.entries(polar).map(([key, [angle, radius, d]]) => {
  const rad = angle * Math.PI / 180;
  return [key, { x: .86 - radius * Math.cos(rad), y: .86 + radius * Math.sin(rad), d }];
}));
const near = (actual, expected, tolerance, message) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message}: ${actual} != ${expected}`);

test('r228 GAP-161: polar is the only skill-cluster layout; original centers and hit diameters are retained', () => {
  assert.doesNotMatch(css, /\.skill-cluster\s*\{[^}]*\b(?:display\s*:\s*(?:grid|flex)|grid-template-areas\s*:)/);
  assert.doesNotMatch(css, /\.(?:sc-col|sc-main)\s*\{[^}]*\bdisplay\s*:\s*(?:grid|flex)/);
  assert.doesNotMatch(css, /\.sk-(?:flash|heal|recall|q|e|r|attack)\{[^}]*grid-area\s*:/);
  assert.match(css, /\.skill-cluster \.sc-col,\.skill-cluster \.sc-main\{display:contents\}/);
  const cluster = css.match(/\.skill-cluster\s*\{[^}]*display:block;[^}]*\}/);
  assert.ok(cluster, 'polar skill cluster');
  assert.match(cluster[0], /pointer-events:none/);
  assert.match(css, /\.skill-cluster \.sk\{[^}]*position:absolute;[^}]*pointer-events:auto/);
  for (const [key, { x, y, d }] of Object.entries(coords)) {
    const match = css.match(new RegExp(`\\.skill-cluster \\.sk-${key}\\{--sk-d:([.\\d]+);--sk-x:([.\\d]+);--sk-y:([.\\d]+)\\}`));
    assert.ok(match, `polar parameters for ${key}`);
    near(Number(match[1]), d, 1e-6, `${key} diameter`);
    near(Number(match[2]), x, 1e-6, `${key} right`);
    near(Number(match[3]), y, 1e-6, `${key} bottom`);
  }
  const entries = Object.values(coords);
  const width = Math.max(...entries.map(p => p.x + p.d / 2));
  const height = Math.max(...entries.map(p => p.y + p.d / 2));
  const envelope = cluster[0].match(/width:calc\(var\(--sk\) \* ([\d.]+)\);height:calc\(var\(--sk\) \* ([\d.]+)\)/);
  assert.ok(envelope, 'polar envelope');
  near(Number(envelope[1]), width, 1e-4, 'width');
  near(Number(envelope[2]), height, 1e-4, 'height');
});

test('r228 GAP-161: foldable cover-screen portrait and landscape keep skill and equipment art aligned', async t => {
  const { launch, serveDist, openGame, startFrozen } = await import('./browser-harness.mjs');
  const { browser, skip } = await launch();
  if (skip) { t.skip(skip); return; }
  const server = await serveDist();
  const views = [
    { width: 390, height: 844, sk: 39 }, { width: 844, height: 390, sk: 44 },
    { width: 320, height: 640, sk: 35 }, { width: 640, height: 320, sk: 42 },
  ];
  const apart = (a, b) => a.right <= b.left + 1 || b.right <= a.left + 1 ||
    a.bottom <= b.top + 1 || b.bottom <= a.top + 1;
  const inside = (a, b) => a.width > 0 && a.height > 0 && a.left >= b.left - 1 &&
    a.top >= b.top - 1 && a.right <= b.right + 1 && a.bottom <= b.bottom + 1;
  const center = r => ({ x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 });
  try {
    for (const { width, height, sk } of views) {
      const tag = `${width}x${height}`;
      const { context, page, errors } = await openGame(browser, server.url,
        { width, height, touch: true, query: '?renderer=2d' });
      try {
        await startFrozen(page, { heroId: 'fighter', seed: 1122 });
        const result = await page.evaluate(keys => {
          const s = window.__starfall, w = s.world;
          w.command({ type: 'autoBuy', enabled: false });
          // Valid six-item fixture; HUD must render actual item SVGs, not empty slots.
          w.player.items = ['sage_codex', 'boots', 'guardian_plate', 'astral_staff', 'thorn_mail', 'winter_scepter'];
          s.hud(); s.hud();
          const rect = el => {
            if (!el) return null;
            const { left, top, right, bottom, width, height } = el.getBoundingClientRect();
            return { left, top, right, bottom, width, height };
          };
          const get = selector => document.querySelector(selector);
          const cluster = get('#skill-controls');
          const skills = Object.fromEntries(keys.map(key => {
            const button = cluster.querySelector(`.sk-${key}`);
            const face = button.querySelector('.sk-face');
            const art = face.querySelector('.skill-art');
            const svg = face.querySelector('svg');
            return [key, { button: rect(button), face: rect(face), art: rect(art), svg: rect(svg),
              position: getComputedStyle(button).position,
              pointerEvents: getComputedStyle(button).pointerEvents }];
          }));
          const slots = [...get('#inventory').querySelectorAll('button.filled')].map(button =>
            ({ frame: rect(button), icon: rect(button.querySelector('svg')) }));
          return { cluster: rect(cluster), layout: getComputedStyle(cluster).display,
            clusterPointer: getComputedStyle(cluster).pointerEvents,
            card: rect(get('#hero-card')), stick: rect(get('#joystick')), map: rect(get('#minimap')),
            skills, slots };
        }, Object.keys(coords));
        const viewport = { left: 0, top: 0, right: width, bottom: height };
        assert.equal(result.layout, 'block', tag);
        assert.equal(result.clusterPointer, 'none', tag);
        for (const name of ['cluster', 'card', 'stick', 'map']) {
          assert.ok(inside(result[name], viewport), `${tag}: ${name} stays inside viewport`);
          if (name !== 'cluster') assert.ok(apart(result.cluster, result[name]), `${tag}: skill cluster clears ${name}`);
        }
        const buttons = [];
        for (const [key, { button, face, art, svg, position, pointerEvents }] of Object.entries(result.skills)) {
          const label = `${tag} ${key}`, p = coords[key], bc = center(button), fc = center(face);
          assert.equal(position, 'absolute', label);
          assert.equal(pointerEvents, 'auto', label);
          assert.ok(inside(button, result.cluster), `${label}: button bounds`);
          near(button.width, p.d * sk, 1, `${label}: hit diameter`);
          near(button.height, p.d * sk, 1, `${label}: hit height`);
          near(result.cluster.right - bc.x, p.x * sk, 1, `${label}: right polar center`);
          near(result.cluster.bottom - bc.y, p.y * sk, 1, `${label}: bottom polar center`);
          near(face.width, button.width, 1, `${label}: face width`);
          near(face.height, button.height, 1, `${label}: face height`);
          near(fc.x, bc.x, 1, `${label}: face center x`);
          near(fc.y, bc.y, 1, `${label}: face center y`);
          assert.ok(svg && inside(svg, face), `${label}: SVG inside frame`);
          const ic = center(svg);
          near(ic.x, fc.x, 1, `${label}: icon center x`);
          // Hero icons have the original 6% art-height lift to clear the rank pips.
          near(ic.y, fc.y - (art ? art.height * .06 : 0), 1, `${label}: icon center y`);
          buttons.push({ key, ...bc, d: button.width });
        }
        for (let i = 0; i < buttons.length; i++) for (let j = i + 1; j < buttons.length; j++) {
          const a = buttons[i], b = buttons[j];
          assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= (a.d + b.d) / 2,
            `${tag}: ${a.key}/${b.key} hit circles do not overlap`);
        }
        assert.equal(result.slots.length, 6, `${tag}: six filled equipment slots`);
        for (const { frame, icon } of result.slots) {
          assert.ok(inside(frame, result.card), `${tag}: equipment frame inside card`);
          assert.ok(icon && inside(icon, frame), `${tag}: equipment icon inside its frame`);
          near(center(icon).x, center(frame).x, 1, `${tag}: equipment icon center x`);
          near(center(icon).y, center(frame).y, 1, `${tag}: equipment icon center y`);
        }
        assert.deepEqual(errors, [], `${tag}: no page errors`);
      } finally { await context.close(); }
    }
  } finally { await browser.close(); await server.close(); }
});
