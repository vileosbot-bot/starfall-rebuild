import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../dist/sim.js';
import {
  mapToMini, miniToMap,  MINION_MARKER_COLORS, CAMP_MARKERS, markerScale, minionMarker, campMarker, campTimerText,
  PING_RGB, PING_PERIOD, ALERT_DURATION, ALERT_HZ, pingModel, alertModel,
} from '../dist/minimap.js';

function approx(actual, expected) {
  assert.ok(Math.abs(actual - expected) <= 1e-9, `${actual} ≈ ${expected}`);
}

test('minimap includes three world units on each side and inverts clicks across the margin', () => {
  const b = MAP.bound, s = b + 3;
  for (const size of [172, 344]) {
    const k = size / (2 * s);
    for (const [x, y] of [[-s, s], [b, -b], [0, 0], [-13.25, 21.5], [s, -s]]) {
      const mini = mapToMini(x, y, size);
      approx(mini.x, (x + s) * k);
      approx(mini.y, (y + s) * k);
      const world = miniToMap(mini.x, mini.y, size);
      approx(world.x, x);
      approx(world.y, y);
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
  assert.deepEqual(minionMarker('blue', 344), { shape: 'square', color: '#7fc0ff', side: 4 });
  assert.deepEqual(minionMarker('red', 86), { shape: 'square', color: '#ff8a8a', side: 1.6 });
  assert.equal(minionMarker('unknown', 344).color, '#e2b53e');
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

test('dead camps require a finite positive total for progress and only epics count down', () => {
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
  assert.equal(campMarker({ ...camp, variant: 'mossback' }, 344).timerText, null);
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

test('epic countdown rounds up before choosing the minute format', () => {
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

test('persistent ping has two staggered waves, a core and flowing dashes', () => {
  const ping = { x: 10, y: -5, t0: 100 };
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
