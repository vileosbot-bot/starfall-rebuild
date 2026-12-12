import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  SKILL_CLUSTER_F4_ENABLED,
  SKILL_CLUSTER_LAYOUT,
  skillClusterPositions
} from '../dist/hud.js';

const read = name => readFileSync(new URL('../dist/' + name, import.meta.url), 'utf8');
const html = read('index.html');
const css = read('hud.css');

const approx = (actual, expected, eps = 1e-4, msg = '') =>
  assert.ok(Math.abs(actual - expected) <= eps, `${msg} (${actual} vs ${expected})`);

test('GAP-161: original N2/R3/N4 polar layout constants match orig-ref @1596067 and keep F4 disabled', () => {
  assert.equal(SKILL_CLUSTER_F4_ENABLED, false, 'F4 summoner alternate coordinates stay disabled');
  assert.deepEqual(SKILL_CLUSTER_LAYOUT.anchor, { x: 0.86, y: 0.86 });
  assert.equal(SKILL_CLUSTER_LAYOUT.innerRadius, 1.52);
  assert.equal(SKILL_CLUSTER_LAYOUT.outerRadius, 2.62);

  const b = SKILL_CLUSTER_LAYOUT.buttons;
  assert.deepEqual(b.attack, { angleDeg: null, radius: 0, diameter: 1.62 });
  assert.deepEqual(b.q, { angleDeg: 187, radius: 1.52, diameter: 1 });
  assert.deepEqual(b.e, { angleDeg: 138.5, radius: 1.52, diameter: 1 });
  assert.deepEqual(b.r, { angleDeg: 90, radius: 1.52, diameter: 1.16 });
  assert.deepEqual(b.flash, { angleDeg: 159.5, radius: 2.62, diameter: 0.84 });
  assert.deepEqual(b.heal, { angleDeg: 138.5, radius: 2.62, diameter: 0.84 });
  assert.deepEqual(b.recall, { angleDeg: 117.5, radius: 2.62, diameter: 0.84 });

  // Inner and outer arc angular symmetry + E/G ray alignment
  assert.equal(b.q.angleDeg - b.e.angleDeg, 48.5);
  assert.equal(b.e.angleDeg - b.r.angleDeg, 48.5);
  assert.equal(b.flash.angleDeg - b.heal.angleDeg, 21);
  assert.equal(b.heal.angleDeg - b.recall.angleDeg, 21);
  assert.equal(b.e.angleDeg, b.heal.angleDeg);
});

test('GAP-161: polar skill positions stay inside bounds and every pair of circles is strictly disjoint', () => {
  const pos = skillClusterPositions();
  const entries = Object.entries(pos.buttons);
  assert.equal(entries.length, 7);

  for (const [key, btn] of entries) {
    const r = btn.diameter / 2;
    assert.ok(btn.right - r >= 0, `${key} stays inside cluster right edge`);
    assert.ok(btn.bottom - r >= 0, `${key} stays inside cluster bottom edge`);
    assert.ok(btn.right + r <= pos.width + 1e-9, `${key} stays inside cluster left edge`);
    assert.ok(btn.bottom + r <= pos.height + 1e-9, `${key} stays inside cluster top edge`);
  }

  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) {
      const [k1, a] = entries[i], [k2, b] = entries[j];
      const dist = Math.hypot(a.right - b.right, a.bottom - b.bottom);
      const minGap = (a.diameter + b.diameter) / 2;
      assert.ok(dist >= minGap + 0.1, `${k1}-${k2} circular clearance (${(dist - minGap).toFixed(4)}*sk)`);
    }
  }

  // Verify recovered polar angle and radius from attack anchor
  const atk = pos.buttons.attack;
  for (const [key, spec] of Object.entries(SKILL_CLUSTER_LAYOUT.buttons)) {
    if (key === 'attack') continue;
    const btn = pos.buttons[key];
    const dx = atk.right - btn.right; // +x = right
    const dy = btn.bottom - atk.bottom; // +y = up
    approx(Math.hypot(dx, dy), spec.radius, 1e-6, `${key} radius`);
    let deg = Math.atan2(dy, dx) * 180 / Math.PI;
    if (deg < 0) deg += 360;
    approx(deg, spec.angleDeg, 1e-6, `${key} angle`);
  }
});

test('GAP-161: dist/hud.css polar rules match skillClusterPositions and preserve r101 + skill states', () => {
  const r101Idx = css.indexOf('/* r101:');
  const r105Idx = css.indexOf('/* r105:');
  const lockIdx = css.indexOf('#battle.is-locked #battlefield');
  assert.ok(r101Idx >= 0 && r105Idx > r101Idx && r105Idx < lockIdx,
    'r105 block sits after r101 translucency block and before battle lock / trailing portrait media');

  const block = css.slice(r105Idx, lockIdx);
  const pos = skillClusterPositions();

  // Cluster dimensions match computed polar envelope
  const wh = block.match(/width:calc\(var\(--sk\) \* ([\d.]+)\);height:calc\(var\(--sk\) \* ([\d.]+)\)/);
  assert.ok(wh, 'cluster width/height declared in --sk units');
  approx(Number(wh[1]), pos.width, 1e-3, 'cluster width');
  approx(Number(wh[2]), pos.height, 1e-3, 'cluster height');

  // Every button CSS custom property matches computed polar center and diameter
  const selectorMap = {
    attack: 'sk-attack',
    q: 'sk-q',
    e: 'sk-e',
    r: 'sk-r',
    flash: 'sk-flash',
    heal: 'sk-heal',
    recall: 'sk-recall'
  };
  for (const [key, cls] of Object.entries(selectorMap)) {
    const m = block.match(new RegExp(`\\.skill-cluster \\.${cls}\\{--sk-d:([.\\d]+);--sk-x:([.\\d]+);--sk-y:([.\\d]+)\\}`));
    assert.ok(m, `CSS polar coords declared for .${cls}`);
    const expected = pos.buttons[key];
    approx(Number(m[1]), expected.diameter, 1e-4, `${cls} diameter`);
    approx(Number(m[2]), expected.right, 1e-4, `${cls} right`);
    approx(Number(m[3]), expected.bottom, 1e-4, `${cls} bottom`);
  }

  // Absolute circular positioning & wrapper pass-through
  assert.match(block, /\.skill-cluster \.sc-col,\.skill-cluster \.sc-main\{display:contents\}/);
  assert.match(block, /\.skill-cluster \.sk\{[^}]*position:absolute[^}]*border-radius:50%/);

  // Skill state visuals & pips remain defined in hud.css and index.html
  assert.match(html, /<div class="skill-cluster" id="skill-controls" data-layout="polar">/);
  for (const state of ['.sk.on-cooldown', '.sk.locked', '.sk.is-mana', '.sk.is-ban', '.sf-hud__sk-pips']) {
    assert.ok(css.includes(state), `existing skill visual state preserved: ${state}`);
  }
});

test('GAP-161: responsive cluster clearance holds on desktop 1280x720 and mobile landscape 844x390', () => {
  const pos = skillClusterPositions();
  const cases = [
    { name: 'desktop 1280x720', w: 1280, h: 720, sk: Math.min(68, Math.max(44, 0.074 * 720)), rightPad: 14, heroW: Math.min(0.38 * 1280, 430), stickRight: 22 + Math.min(190, Math.max(118, 0.25 * 720)) },
    { name: 'mobile 844x390', w: 844, h: 390, sk: Math.min(68, Math.max(44, 0.074 * 390)), rightPad: 14, heroW: Math.min(0.40 * 844, 356, 844 - 28 - 44 * 7.64 - 28), stickRight: 22 + Math.min(190, Math.max(118, 0.25 * 390)) },
  ];
  for (const c of cases) {
    const clusterLeft = c.w - c.rightPad - pos.width * c.sk;
    const heroRight = c.w / 2 + c.heroW / 2;
    assert.ok(clusterLeft > heroRight + 40, `${c.name}: cluster clears hero card (${(clusterLeft - heroRight).toFixed(1)}px)`);
    assert.ok(clusterLeft > c.stickRight + 200, `${c.name}: cluster clears joystick (${(clusterLeft - c.stickRight).toFixed(1)}px)`);
  }
});
