import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MAP } from '../dist/sim.js';
import { Geo, VERTEX_STRIDE } from '../dist/glkit.js';
import { battleGroundGeometry, buildOuterRidge } from '../dist/render3d.js';
import { launch, serveDist, openGame, startFrozen } from './browser-harness.mjs';

function vertex(data, i) {
  return Array.from(data.subarray(i * VERTEX_STRIDE, i * VERTEX_STRIDE + 3));
}

test('ridge shares all four slopes at every join and piers cover the wall ends', () => {
  const ridges = [], piers = [], bounds = [];
  buildOuterRidge(MAP.bound, (x, z, pad) => {
    const g = new Geo();
    (pad < 2 ? piers : ridges).push(g);
    if (pad >= 2) bounds.push({ x, z, pad });
    return g;
  });
  assert.equal(ridges.length, 96);
  assert.equal(piers.length, 20);
  const radius = ([x, , z]) => Math.max(Math.abs(x), Math.abs(z));
  for (const [i, g] of ridges.entries()) {
    const a = g.data(), b = ridges[(i + 1) % ridges.length].data();
    assert.equal(g.count / 3, 26);
    for (let v = 0; v < g.count; v++) {
      const [x, y, z] = vertex(a, v);
      assert.ok(y >= -1 && y <= 10, 'ridge must stay inside scenery culling heights');
      const cell = bounds[i];
      assert.ok(Math.abs(x - cell.x) <= cell.pad && Math.abs(z - cell.z) <= cell.pad,
        'ridge must stay inside its chunk bounds');
    }
    assert.ok(radius(vertex(a, 0)) < MAP.bound + 9);
    assert.ok(radius(vertex(a, 23)) >= MAP.bound + 30);
    for (let v = 0; v < 24; v += 6) {
      assert.deepEqual(vertex(a, v + 1), vertex(b, v));
      assert.deepEqual(vertex(a, v + 2), vertex(b, v + 5));
      assert.ok(radius(vertex(a, v)) < radius(vertex(a, v + 5)));
    }
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    assert.ok(piers.some(g => {
      const data = g.data();
      const covers = (axis, sign) => {
        const coords = Array.from({ length: 36 }, (_, i) => vertex(data, i)[axis] * sign);
        return Math.min(...coords) <= MAP.bound + 2.6 && Math.max(...coords) >= MAP.bound + 3.9;
      };
      return covers(0, sx) && covers(2, sz);
    }), 'missing pier at ' + [sx, sz]);
  }
});

test('continuous floor extends past the far clipping distance from every playable corner', () => {
  const data = battleGroundGeometry().data();
  const corners = [0, 1, 2, 5].map(i => vertex(data, i));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    assert.ok(corners.some(([x, y, z]) => y === 0 && sx*x > MAP.bound + 900 && sz*z > MAP.bound + 900));
  }
});

test('cover screen WebGL captures have no exposed backing at the eight camera limits', async t => {
  const { browser, skip } = await launch();
  if (skip) return t.skip(skip);
  const server = await serveDist();
  try {
    const { page, errors } = await openGame(browser, server.url, { width: 880, height: 320, touch: true });
    await startFrozen(page);
    const output = process.env.EDGE_SHOTS;
    if (output) mkdirSync(output, { recursive: true });
    for (const [width, height] of [[880, 320], [320, 880]]) {
      await page.setViewportSize({ width, height });
      await page.waitForFunction(w => window.__starfall.renderer.width === w, width);
      for (const preset of ['far', 'medium', 'near']) {
        for (const dir of ['NW', 'N', 'NE', 'E', 'SE', 'S', 'SW', 'W']) {
          const name = [width, preset, dir].join('-');
          const result = await page.evaluate(([preset, dir, save]) => {
            const { renderer: r, world } = window.__starfall;
            if (!r.is3D) throw Error('Expected WebGL battlefield');
            const axis = (pos, neg) => r.bound * (Number(dir.includes(pos)) - Number(dir.includes(neg)));
            r.setCameraDistance(preset, { immediate: true });
            r.panTo(axis('E', 'W'), axis('S', 'N'));
            r.draw(world, { quality: 'high', fpsTier: 'high', dt: 0 });
            // Capture before compositing HUD and before WebGL discards the buffer.
            const { width: w, height: h } = r.canvas;
            const capture = new OffscreenCanvas(w, h);
            const ctx = capture.getContext('2d', { willReadFrequently: true });
            ctx.drawImage(r.canvas, 0, 0);
            const pixels = ctx.getImageData(0, 0, w, h).data;
            let longest = 0;
            for (const [start, step, count] of [[0, 1, w], [(h-1)*w, 1, w], [0, w, h], [w-1, w, h]]) {
              let run = 0;
              for (let i = 0; i < count; i++) {
                const k = (start + i * step) * 4;
                const matches = (r, g, b) => Math.abs(pixels[k]-r) <= 2 &&
                  Math.abs(pixels[k+1]-g) <= 2 && Math.abs(pixels[k+2]-b) <= 2;
                const voidPixel = !pixels[k+3] || matches(0,0,0) || matches(36,61,44) || matches(240,217,191);
                run = voidPixel ? run + 1 : 0;
                longest = Math.max(longest, run);
              }
            }
            if (r.getCameraDistance() !== preset || r.targetX !== axis('E', 'W') || r.targetZ !== axis('S', 'N') + r.groundOffset)
              throw Error('Camera did not reach ' + preset + ' ' + dir);
            return { longest, png: save ? r.canvas.toDataURL() : null, aspect: w/h };
          }, [preset, dir, !!output]);
          if (output) writeFileSync(join(output, name + '.png'), Buffer.from(result.png.split(',')[1], 'base64'));
          assert.ok(Math.abs(result.aspect - width/height) < .01, name);
          assert.ok(result.longest < 8, name + ' exposed pixels ' + result.longest);
        }
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await server.close();
  }
});
