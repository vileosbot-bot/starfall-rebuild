import test from 'node:test';
import assert from 'node:assert/strict';
import { Renderer } from '../dist/render.js';
import { MAP } from '../dist/sim.js';
import {
  drawMinimap, mapToMini, miniToMap, MINION_MARKER_COLORS, CAMP_MARKERS, markerScale, minionMarker, campMarker, campTimerText,
  PING_RGB, PING_PERIOD, ALERT_DURATION, ALERT_HZ, pingModel, alertModel,
} from '../dist/minimap.js';

function approx(actual, expected) {
  assert.ok(Math.abs(actual - expected) <= 1e-9, `${actual} ≈ ${expected}`);
}

test('minimap projects a three-unit margin and clamps inverse clicks to the battlefield', () => {
  const b = MAP.bound, s = b + 3;
  for (const size of [172, 344]) {
    const k = size / (2 * s);
    for (const [x, y] of [[-s, s], [b, -b], [0, 0], [-13.25, 21.5], [s, -s], [s - 1, 21.5]]) {
      const mini = mapToMini(x, y, size);
      approx(mini.x, (x + s) * k);
      approx(mini.y, (y + s) * k);
      const world = miniToMap(mini.x, mini.y, size);
      approx(world.x, Math.max(-b, Math.min(b, x)));
      approx(world.y, Math.max(-b, Math.min(b, y)));
    }
  }
});

test('marker palettes and scale', () => {
  assert.deepEqual(MINION_MARKER_COLORS, { blue: '#7fc0ff', red: '#ff8a8a' });
  assert.deepEqual(CAMP_MARKERS, {
    mossback: { shape: 'diamond', color: '#e2cf7a' },
    glimwing: { shape: 'diamond', color: '#e2cf7a' },
    frost_golem: { shape: 'dot', color: '#4da3ff' },
    ember_golem: { shape: 'dot', color: '#ff5d5d' },
    abyss_drake: { shape: 'triangle', color: '#c09bff' },
    star_colossus: { shape: 'diamond', color: '#ffd76a' },
  });
  assert.equal(markerScale(344), 2);
  assert.equal(markerScale(172), 1);
  assert.equal(markerScale(86), .5);
});

test('minion squares have a minimum side and neutral fallback', () => {
  assert.deepEqual(minionMarker('blue', 172), { shape: 'square', color: '#7fc0ff', side: 3.2 });
  assert.deepEqual(minionMarker('red', 86), { shape: 'square', color: '#ff8a8a', side: 3.2 });
  assert.deepEqual(minionMarker('blue', 344), { shape: 'square', color: '#7fc0ff', side: 6.4 });
  assert.equal(minionMarker('unknown', 344).color, '#e2b53e');

  const operations = [];
  const context = {
    globalAlpha: 1,
    setTransform() {},
    drawImage() {},
    fillRect(...args) { operations.push({ type: 'fillRect', args, fillStyle: this.fillStyle }); },
    strokeRect(...args) {
      operations.push({ type: 'strokeRect', args, strokeStyle: this.strokeStyle, lineWidth: this.lineWidth });
    },
  };
  const terrainContext = new Proxy({}, { get: () => () => {} });
  const previousDocument = globalThis.document;
  try {
    globalThis.document = {
      createElement: () => ({ width: 0, height: 0, getContext: () => terrainContext }),
    };
    drawMinimap(
      { width: 172, getContext: () => context },
      { player: { team: 'blue' }, camps: [], entities: [{ type: 'minion', team: 'blue', alive: true, x: 0, y: 0 }] },
      null,
    );
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }

  const fill = operations.find(operation => operation.type === 'fillRect');
  const outline = operations.find(operation => operation.type === 'strokeRect');
  assert.ok(fill);
  assert.ok(outline);
  assert.deepEqual(fill.args.slice(2), [3.2, 3.2]);
  assert.equal(fill.fillStyle, '#7fc0ff');
  assert.deepEqual(outline.args, fill.args);
  assert.equal(outline.strokeStyle, 'rgba(6, 10, 22, 0.95)');
  assert.equal(outline.lineWidth, 0.8);
});

test('live camp shapes, radii and rings follow variant', () => {
  for (const [variant, epic, r, rings] of [
    ['mossback', false, 5.2, []],
    ['glimwing', false, 5.2, []],
    ['frost_golem', false, 5.8, [[9.8, 1]]],
    ['ember_golem', false, 5.8, [[9.8, 1]]],
    ['abyss_drake', true, 10.4, [[15.2, 1]]],
    ['star_colossus', true, 10.4, [[15.2, 1], [19.6, .7]]],
  ]) {
    const m = campMarker({ variant, alive: true, respawnIn: 0, respawnTotal: 210 }, 344);
    assert.equal(m.variant, variant);
    assert.equal(m.shape, CAMP_MARKERS[variant].shape);
    assert.equal(m.color, CAMP_MARKERS[variant].color);
    assert.equal(m.epic, epic);
    assert.equal(m.alive, true);
    approx(m.r, r);
    assert.equal(m.timerText, null);
    assert.equal(m.respawnProgress, null);
    assert.equal(m.rings.length, rings.length);
    rings.forEach(([radius, alpha], i) => {
      assert.equal(m.rings[i].shape, m.shape);
      approx(m.rings[i].radius, radius);
      approx(m.rings[i].alpha, alpha);
    });
  }
});

test('waiting camps need a finite positive total for progress and ordinary labels appear at 10 seconds', () => {
  const camp = { variant: 'star_colossus', alive: false, respawnIn: 95 };
  const m = campMarker(camp, 344);
  assert.deepEqual(m.rings, []);
  assert.equal(m.timerText, '1:35');
  assert.equal(m.respawnProgress, null);
  for (const respawnTotal of [0, -1, Infinity, NaN]) {
    assert.equal(campMarker({ ...camp, respawnTotal }, 344).respawnProgress, null);
  }
  for (const [respawnIn, expected] of [[105, .5], [211, 0], [-1, 1]]) {
    approx(campMarker({ ...camp, respawnTotal: 210, respawnIn }, 344).respawnProgress, expected);
  }
  const normal = { ...camp, variant: 'mossback' };
  assert.equal(campMarker({ ...normal, respawnIn: 10.01 }, 344).timerText, null);
  assert.equal(campMarker({ ...normal, respawnIn: 10 }, 344).timerText, '10');
  assert.equal(campMarker({ ...normal, respawnIn: .01 }, 344).timerText, '1');
  assert.equal(campMarker({ ...normal, respawnIn: 0 }, 344).timerText, null);
  assert.equal(campMarker({ ...camp, respawnIn: 0 }, 344).timerText, null);
});

test('missing and unknown camps degrade without mutating inputs', () => {
  assert.equal(campMarker(null, 344), null);
  const camp = Object.freeze({ variant: 'unknown', side: 'neutral', alive: true });
  const m = campMarker(camp, 344);
  assert.equal(m.shape, 'dot');
  assert.equal(m.color, '#d9a441');
  assert.equal(m.epic, false);
  assert.deepEqual(camp, { variant: 'unknown', side: 'neutral', alive: true });
});

test('countdown rounds up before choosing the minute format', () => {
  assert.equal(campTimerText(59.2), '1:00');
  assert.equal(campTimerText(45), '45');
  assert.equal(campTimerText(60), '1:00');
  assert.equal(campTimerText(125), '2:05');
});

test('ping and alert constants', () => {
  assert.equal(PING_RGB, '255, 214, 130');
  assert.equal(PING_PERIOD, 1.2);
  assert.equal(ALERT_DURATION, 2.4);
  assert.equal(ALERT_HZ, 6);
});

test('persistent guide has two staggered waves, a core and flowing dashes', () => {
  const ping = { x: 10, y: -5, t0: 100, persistent: true };
  const m = pingModel(ping, 100, 344);
  assert.equal(m.x, 10);
  assert.equal(m.y, -5);
  assert.equal(m.age, 0);
  assert.equal(m.phase, 0);
  assert.equal(m.rings.length, 2);
  assert.deepEqual(m.rings[0], { phase: 0, radius: 8, alpha: .95, lineWidth: 5.2 });
  approx(m.rings[1].phase, .5);
  approx(m.rings[1].radius, 19);
  approx(m.rings[1].alpha, .475);
  approx(m.rings[1].lineWidth, 3.8);
  approx(pingModel(ping, 100.6, 344).phase, .5);
  approx(pingModel(ping, 101.2, 344).phase, 0);
  approx(m.coreRadius, 11.2);
  assert.deepEqual(m.dash, [8, 7]);
  assert.equal(pingModel(ping, 101, 344).dashOffset, -28);
  assert.equal(pingModel(ping, 1000, 86).rings[0].lineWidth, 1.4);
  assert.equal(pingModel(ping, 1000, 86).alpha, 1);
});

test('ordinary pings decay across two periods and expire on the original clock boundary', () => {
  const ping = { x: 10, y: -5, t0: 100 };
  for (const [age, alpha] of [[0, 1], [.6, .75], [1.2, .5], [1.8, .25]]) {
    approx(pingModel(ping, ping.t0 + age, 172).alpha, alpha);
  }
  assert.ok(pingModel(ping, 102.4 - 1e-9, 172).alpha > 0);
  assert.equal(pingModel(ping, 102.4, 172), null);
  assert.equal(pingModel(ping, 103, 172), null);
  assert.equal(pingModel({ ...ping, t0: 103 }, 103, 172).alpha, 1);
});

test('ping validates coordinates and time and only connects distant points', () => {
  const ping = Object.freeze({ x: 10, y: -5, t0: 100 });
  const m = pingModel(ping, 100, 344);
  assert.equal(m.from, null);
  assert.equal(m.showLine, false);
  assert.equal(pingModel({ ...ping, fromX: 7 }, 100, 344).from, null);
  assert.equal(pingModel({ ...ping, fromX: 7, fromY: -5 }, 100, 344).showLine, false);
  const far = pingModel({ ...ping, fromX: -10, fromY: -5 }, 100, 344);
  assert.deepEqual(far.from, { x: -10, y: -5 });
  assert.equal(far.showLine, true);
  assert.equal(pingModel(ping, 99, 344), null);
  for (const a of [null, { ...ping, x: NaN }, { ...ping, y: Infinity }, { ...ping, t0: NaN }]) {
    assert.equal(pingModel(a, 100, 344), null);
  }
  assert.deepEqual(ping, { x: 10, y: -5, t0: 100 });
});

test('alert bars blink on exact time boundaries and fade before expiry', () => {
  const alert = Object.freeze({ x: 0, y: 0, t0: 50 });
  const m = alertModel(alert, 50, 344);
  assert.equal(m.visible, true);
  assert.equal(m.alpha, 1);
  assert.deepEqual(m.bars, [{ dx: -2, dy: -22, w: 4, h: 12 }, { dx: -2, dy: -8, w: 4, h: 4 }]);
  assert.deepEqual(alertModel({ ...alert, kind: 'alert' }, 50, 344), m);
  assert.equal(alertModel(alert, 50 + 1 / 6 - 1e-9, 344).visible, true);
  assert.equal(alertModel(alert, 50 + 1 / 6, 344).visible, false);
  assert.equal(alertModel(alert, 50 + 2 / 6, 344).visible, true);
  approx(alertModel(alert, 52.39, 344).alpha, (1 - 2.39 / 2.4) * 2.5);
  assert.equal(alertModel(alert, 52.4, 344), null);
  assert.equal(alertModel(alert, 49, 344), null);
  for (const a of [null, { ...alert, kind: 'kill' }, { ...alert, x: NaN }, { ...alert, y: Infinity }, { ...alert, t0: NaN }]) {
    assert.equal(alertModel(a, 50, 344), null);
  }
  assert.deepEqual(alert, { x: 0, y: 0, t0: 50 });
});

test('rings and bars are independent on each call', () => {
  const ping = { x: 0, y: 0, t0: 0 };
  const { rings } = pingModel(ping, 0, 344);
  const { bars } = alertModel(ping, 0, 344);
  rings[0].radius = 0;
  bars[0].w = 0;
  const m = pingModel(ping, 0, 344);
  const a = alertModel(ping, 0, 344);
  assert.notEqual(m.rings, rings);
  assert.notEqual(a.bars, bars);
  assert.equal(m.rings[0].radius, 8);
  assert.equal(a.bars[0].w, 4);
});

function recordFootprint(renderer, width) {
  const calls = [];
  const ctx = {
    setTransform() {}, drawImage() {},
    beginPath() { calls.push(['begin']); },
    moveTo(x, y) { calls.push(['move', x, y]); },
    lineTo(x, y) { calls.push(['line', x, y]); },
    closePath() { calls.push(['close']); },
    fill() { calls.push(['fill', this.fillStyle]); },
    stroke() { calls.push(['stroke', this.strokeStyle, this.lineWidth]); },
  };
  const terrain = new Proxy({}, { get: () => () => {} });
  const previous = globalThis.document;
  try {
    globalThis.document = { createElement: () => ({ getContext: () => terrain }) };
    drawMinimap({ width, getContext: () => ctx }, {}, renderer);
  } finally {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
  return calls;
}

test('minimap fills and strokes the unclamped camera polygon across the padded bounds', () => {
  const b = MAP.bound + 3;
  const corners = [{ x: -b - 8, y: -b }, { x: b + 4, y: -b - 5 }, { x: 20, y: b + 3 }, { x: -25, y: b }];
  for (const [size, width] of [[86, 1], [172, 1.1], [344, 2.2]]) {
    const calls = recordFootprint({ viewCorners: () => corners }, size);
    assert.deepEqual(calls.map(c => c[0]), ['begin', 'move', 'line', 'line', 'line', 'close', 'fill', 'stroke']);
    corners.forEach(({ x, y }, i) => {
      approx(calls[i + 1][1], (x + b) * size / (2 * b));
      approx(calls[i + 1][2], (y + b) * size / (2 * b));
    });
    assert.deepEqual(calls.slice(-2), [['fill', 'rgba(255,255,255,.07)'], ['stroke', 'rgba(255,255,255,.85)', width]]);
  }
});

test('2D minimap uses the four screen corners including camera shake and an off-center origin', () => {
  const renderer = Object.assign(Object.create(Renderer.prototype), {
    width: 800, height: 450, scale: 20, originX: 390, originY: 260,
    camera: { x: 11, y: -8 }, cameraShake: { offset: { x: .3, y: -.2 } },
  });
  const calls = recordFootprint(renderer, 172);
  assert.deepEqual(calls.map(c => c[0]), ['begin', 'move', 'line', 'line', 'line', 'close', 'fill', 'stroke']);
  [[0, 0], [800, 0], [800, 450], [0, 450]].forEach(([px, py], i) => {
    const { x, y } = renderer.screenToWorld(px, py);
    const mini = mapToMini(x, y, 172);
    approx(calls[i + 1][1], mini.x);
    approx(calls[i + 1][2], mini.y);
  });
});
