import test from 'node:test';
import assert from 'node:assert/strict';
import { M } from '../dist/glkit.js';
import { Renderer3D, MAP_TRIANGLE_BUDGET } from '../dist/render3d.js';
import { HEROES } from '../dist/sim.js';

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9,
  `${actual} != ${expected}`);

// Exercise the production state and unit-draw methods; mock only the GL/model
// sinks, just as the r262 xray regression fixture does.
function fixture(heroId = 'tank') {
  const quads = [], rings = [], batch = {};
  const r = Object.assign(Object.create(Renderer3D.prototype), {
    clock: 0, time: 0, state: new Map(), rootMatrix: M.ident(), partMatrix: M.ident(),
    vfx: { visualPos() { return { active: false }; }, spinAuras: new Map() },
    _hero() { return { rig: 'humanoid16', worldScale: 1 }; },
    _drawModel() { return 1; },
    _quad3d(...args) { quads.push(args); },
    _flat(...args) { rings.push(args); },
  });
  const e = { id: 1, type: 'hero', heroId, team: 'blue', alive: true, x: 0, y: 0,
    facing: 0, radius: .6, shield: 500, maxHp: 1000 };
  function step(dt = 1 / 60) {
    r.clock += dt;
    r.time = r.clock;
    return r._state(e, dt);
  }
  function draw(st, { xray = null, shadow = false, fa = batch } = {}) {
    quads.length = rings.length = 0;
    r._unit(e, st, e, r.clock, fa, 1 / 60, 'high', xray, shadow);
    return { quads, rings };
  }
  function body(st, radius, alpha) {
    draw(st);
    assert.equal(quads.length, 12, 'one segmented shield body');
    assert.equal(rings.length, 2, 'two shield boundary rings');
    near(Math.hypot(quads[0][1] - st.x, quads[0][3] - st.y), radius);
    near(quads[0][11][3], alpha);
    near(rings[0][3], radius);
    near(rings[0][5][3], alpha * 1.6);
    near(rings[1][5][3], alpha * 1.2);
  }
  function empty(st, options) {
    draw(st, options);
    assert.equal(quads.length, 0);
    assert.equal(rings.length, 0);
  }
  return { r, e, step, draw, body, empty };
}

test('GAP-313: tank and other heroes draw the live radius- and shield-scaled body', () => {
  for (const id of ['tank', 'mage']) {
    const f = fixture(id);
    f.body(f.step(), 1.44, .36);
    f.e.radius = .8;
    f.e.shield = 100;
    f.body(f.step(), 1.92, .144);
    assert.equal(f.r.state.get(f.e.id).shieldBodyBreak, null);
  }
});

test('GAP-313: shield depletion retains the last amount, expands and fades, then stops', () => {
  for (const id of ['tank', 'mage']) {
    const f = fixture(id);
    f.step();
    f.e.shield = 0;
    f.body(f.step(), 1.44, .36);
    assert.equal(f.r.state.get(f.e.id).shieldBodyBreak.t, 0);
    f.body(f.step(.225), 1.44 * 1.125, .18);
    f.empty(f.step(.225));
    assert.equal(f.r.state.get(f.e.id).shieldBodyBreak, null);
    f.empty(f.step());
  }
});

test('GAP-313: reacquisition cancels break; death and missed visibility do not replay it', () => {
  const f = fixture();
  f.step();
  f.e.shield = 0;
  f.step();
  f.body(f.step(.225), 1.44 * 1.125, .18);
  f.e.shield = 100;
  f.body(f.step(), 1.44, .144);
  assert.equal(f.r.state.get(f.e.id).shieldBodyBreak, null);
  f.e.alive = false;
  f.e.shield = 0;
  f.empty(f.step());
  f.e.alive = true;
  f.empty(f.step());
  f.e.shield = 500;
  f.step();
  // draw() does not call _state for a unit omitted by culling/fog.
  f.r.clock += .5;
  f.e.shield = 0;
  f.empty(f.step());
  assert.equal(f.r.state.get(f.e.id).shieldBodyBreak, null);
  const first = fixture();
  first.e.shield = 0;
  first.empty(first.step());
});

test('GAP-313: body is emitted once in opaque-unit flow, never in xray/shadow or without FX batch', () => {
  const f = fixture();
  const st = f.step();
  f.empty(st, { xray: { alpha: .5, rgb: [0, 0, 1], dt: 1 / 60 } });
  f.empty(st, { shadow: true });
  f.empty(st, { fa: null });
  f.body(st, 1.44, .36);
  f.e.shield = 0;
  const broken = f.step();
  f.empty(broken, { xray: { alpha: .5, rgb: [0, 0, 1], dt: 1 / 60 } });
  f.empty(broken, { shadow: true });
  assert.equal(broken.shieldBodyBreak.t, 0, 'prepasses cannot advance break time');
  f.body(broken, 1.44, .36);
});

test('r270: contract constants remain unchanged', () => {
  assert.equal(MAP_TRIANGLE_BUDGET, 90000);
  assert.equal(HEROES.find(h => h.id === 'fighter').stats.speed, 6.3);
});
