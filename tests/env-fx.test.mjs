import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EnvFxTracker, VfxController, ENV_FX, groundRingPlan } from '../dist/vfx.js';
import { Geo, VERTEX_STRIDE, rng, windOffset, MESH_VS, CLOUD_FS, GROUND_FS } from '../dist/glkit.js';
import { ENV_COLORS, CLOUD_SEA, cloudSeaGeometry, environmentQuality, addWindTree } from '../dist/render3d.js';

const snap = (over = {}) => ({ id: 1, x: 0, y: 0, radius: .58, alive: true, moving: false, inRiver: false, bushId: -1, motion: null, vanished: false, ...over });
const ofType = (events, type) => events.filter(e => e.type === type);
const types = events => events.map(e => e.type);
const feed = (over, dt, n) => {
  const tracker = new EnvFxTracker();
  return Array.from({ length: n }, () => tracker.update([snap(over)], dt)).flat();
};

test('GAP-306: moving wade emits on entry and every .25s', () => {
  const events = feed({ inRiver: true, moving: true }, .25, 4);
  assert.equal(ofType(events, 'wade-ripple').length, 4);
  assert.equal(ofType(events, 'wade-droplet').length, 0);
  assert.ok(events.every(e => e.count === 1));
});

test('GAP-306: idle wade emits on entry and every 1.2s', () => {
  const tracker = new EnvFxTracker(), s = snap({ inRiver: true });
  assert.deepEqual(types(tracker.update([s], .6)), ['wade-ripple']);
  assert.deepEqual(tracker.update([s], .6), []);
  assert.deepEqual(types(tracker.update([s], .6)), ['wade-ripple']);
});

test('GAP-306: dash and roll wade every .12s with three droplets; leap does not wade', () => {
  for (const motion of ['dash', 'roll']) {
    const events = feed({ inRiver: true, motion }, .12, 3);
    assert.deepEqual(types(events), Array.from({ length: 3 }, () => ['wade-ripple', 'wade-droplet']).flat());
    assert.deepEqual(ofType(events, 'wade-droplet').map(e => e.count), [3, 3, 3]);
  }
  assert.deepEqual(feed({ inRiver: true, motion: 'leap' }, .12, 3), []);
});

test('GAP-306: only large heroes splash while walking or idle; land emits nothing', () => {
  const big = feed({ inRiver: true, moving: true, radius: .75 }, .25, 2);
  assert.deepEqual(ofType(big, 'wade-droplet').map(e => e.count), [2, 2]);
  const idle = feed({ inRiver: true, radius: .75 }, .6, 3);
  assert.deepEqual(ofType(idle, 'wade-droplet').map(e => e.count), [2, 2]);
  const small = feed({ inRiver: true, moving: true, radius: .62 }, .25, 2);
  assert.equal(ofType(small, 'wade-droplet').length, 0);
  assert.deepEqual(feed({ inRiver: false, moving: true, radius: .75 }, .25, 4), []);
});

test('GAP-306: reentry emits immediately and spike is capped at four', () => {
  const tracker = new EnvFxTracker(), water = snap({ inRiver: true, moving: true });
  assert.deepEqual(types(tracker.update([water], .1)), ['wade-ripple']);
  assert.deepEqual(tracker.update([snap({ moving: true })], .1), []);
  assert.deepEqual(types(tracker.update([water], .1)), ['wade-ripple']);
  tracker.reset();
  const idle = snap({ inRiver: true });
  assert.deepEqual(types(tracker.update([idle], .1)), ['wade-ripple']);
  assert.equal(ofType(tracker.update([idle], 10), 'wade-ripple').length, 4);
  assert.deepEqual(tracker.update([idle], .1), []);
});

test('GAP-306: current period, retained remainder and clamped dt', () => {
  const tracker = new EnvFxTracker(), idle = snap({ inRiver: true });
  tracker.update([idle], 0);
  assert.deepEqual(tracker.update([idle], .5), []);
  assert.deepEqual(tracker.update([idle], -4), []);
  const moving = snap({ inRiver: true, moving: true });
  assert.equal(ofType(tracker.update([moving], .125), 'wade-ripple').length, 2);
  assert.deepEqual(tracker.update([moving], 'bad'), []);
  assert.deepEqual(types(tracker.update([moving], .125)), ['wade-ripple']);
});

test('GAP-307: exit, enter, change bush; forget hidden ids; no dead or vanished leaves', () => {
  const tracker = new EnvFxTracker();
  const events = [2, 2, -1, 3, 4].map(bushId => tracker.update([snap({ bushId })], .016)).flat();
  assert.equal(events.length, 3);
  assert.deepEqual(events.map(e => [e.type, e.prevBushId, e.bushId, e.count]), [
    ['bush-leaf', 2, -1, ENV_FX.leafCount],
    ['bush-leaf', -1, 3, ENV_FX.leafCount],
    ['bush-leaf', 3, 4, ENV_FX.leafCount],
  ]);
  assert.deepEqual(tracker.update([], .016), []);
  assert.deepEqual(tracker.update([snap({ bushId: 4 })], .016), []);
  assert.deepEqual(tracker.update([snap({ bushId: 2, alive: false })], .016), []);
  assert.deepEqual(tracker.update([snap({ bushId: 2 })], .016), []);
  assert.deepEqual(tracker.update([snap({ bushId: 3, vanished: true })], .016), []);
  assert.deepEqual(tracker.update([snap({ bushId: 3 })], .016), []);
});

test('GAP-306/307: leaf comes before wade; event position is the current map position', () => {
  const tracker = new EnvFxTracker();
  tracker.update([snap()], .016);
  const events = tracker.update([snap({ x: 3, y: 4, inRiver: true, bushId: 2, motion: 'dash' })], .016);
  assert.deepEqual(types(events), ['bush-leaf', 'wade-ripple', 'wade-droplet']);
  assert.ok(events.every(e => e.id === 1 && e.x === 3 && e.y === 4 && e.radius === .58));
  assert.deepEqual(tracker.update([snap({ alive: false, inRiver: true, moving: true })], 10), []);
  assert.deepEqual(tracker.update([snap({ vanished: true, inRiver: true, moving: true })], 10), []);
});

test('GAP-306/307: emit wade ripple, droplets and grass with exact counts', () => {
  const vfx = new VfxController();
  vfx.emitEnvFx([
    { type: 'wade-ripple', id: 1, x: 0, y: 0, radius: .58, count: 1 },
    { type: 'wade-droplet', id: 1, x: 0, y: 0, radius: .58, count: 3 },
    { type: 'bush-leaf', id: 1, x: 0, y: 0, radius: .58, count: 6, bushId: 0, prevBushId: -1 },
  ], 'high');
  assert.equal(vfx.decals.filter(d => d.kind === 'ripple').length, 2);
  assert.equal(vfx.particles.filter(p => p.kind === 'droplet').length, 3);
  assert.equal(vfx.particles.filter(p => p.kind === 'grass').length, 6);
  assert.deepEqual([vfx.stats.envRipples, vfx.stats.envDroplets, vfx.stats.envLeaves], [1, 3, 6]);
});

test('GAP-306/307: render3d wires tracker and droplet rendering', () => {
  const source = readFileSync(new URL('../dist/render3d.js', import.meta.url), 'utf8');
  assert.ok(source.includes('EnvFxTracker'));
  assert.ok(source.includes('emitEnvFx(this.envFx.update(envSnaps, dt), quality)'));
  assert.ok(source.includes("kind === 'droplet'"));
});

test('GAP-308: dash landing in water emits splash instead of wade, then restarts idle period', () => {
  const tracker = new EnvFxTracker();
  tracker.update([snap({ inRiver: true, motion: 'dash' })], .12);
  const s = snap({ inRiver: true });
  const events = tracker.update([s], .016);
  assert.deepEqual(types(events), ['land-splash']);
  assert.equal(events[0].count, ENV_FX.landSplashCount);
  assert.equal(events[0].count, 10);
  assert.equal(events[0].motion, 'dash');
  assert.deepEqual(tracker.update([s], .6), []);
  assert.deepEqual(types(tracker.update([s], .6)), ['wade-ripple']);
});

test('GAP-308: only large heroes raise dust on land', () => {
  for (const radius of [.75, .58, .62]) {
    const tracker = new EnvFxTracker();
    tracker.update([snap({ radius, motion: 'leap' })], .12);
    const events = tracker.update([snap({ radius })], .016);
    if (radius >= ENV_FX.bigRadius) {
      assert.deepEqual(types(events), ['land-dust']);
      assert.equal(events[0].count, 8);
      assert.equal(events[0].motion, 'leap');
    } else {
      assert.deepEqual(events, []);
    }
  }
});

test('GAP-308: vanish and motion-to-motion are not landings; dead transition emits nothing; roll lands', () => {
  const tracker = new EnvFxTracker();
  tracker.update([snap({ inRiver: true, motion: 'vanish' })], .12);
  assert.equal(ofType(tracker.update([snap({ inRiver: true })], .016), 'land-splash').length, 0);
  tracker.reset();
  tracker.update([snap({ inRiver: true, motion: 'dash' })], .12);
  const leap = tracker.update([snap({ inRiver: true, motion: 'leap' })], .016);
  assert.equal(ofType(leap, 'land-splash').length + ofType(leap, 'land-dust').length, 0);
  tracker.reset();
  tracker.update([snap({ radius: .75, motion: 'dash' })], .12);
  assert.deepEqual(tracker.update([snap({ radius: .75, motion: 'dash', alive: false })], .016), []);
  assert.deepEqual(tracker.update([snap({ radius: .75, alive: false })], .016), []);
  assert.deepEqual(tracker.update([snap({ radius: .75 })], .016), []);
  tracker.reset();
  tracker.update([snap({ radius: .75, motion: 'roll' })], .12);
  const roll = tracker.update([snap({ radius: .75 })], .016);
  assert.deepEqual(types(roll), ['land-dust']);
  assert.equal(roll[0].count, 8);
  assert.equal(roll[0].motion, 'roll');
});

test('GAP-308: bush-leaf precedes splash on leap landing in water', () => {
  const tracker = new EnvFxTracker();
  tracker.update([snap({ motion: 'leap' })], .12);
  const events = tracker.update([snap({ inRiver: true, bushId: 2, x: 3, y: 4 })], .016);
  assert.deepEqual(types(events), ['bush-leaf', 'land-splash']);
  assert.equal(events[1].motion, 'leap');
  assert.equal(events[1].count, 10);
  assert.equal(events[1].x, 3);
  assert.equal(events[1].y, 4);
});

test('GAP-308: emit one ripple, ten splash droplets and eight dust particles', () => {
  const vfx = new VfxController();
  vfx.emitEnvFx([
    { type: 'land-splash', id: 1, x: 0, y: 0, radius: .58, count: ENV_FX.landSplashCount, motion: 'dash' },
    { type: 'land-dust', id: 1, x: 0, y: 0, radius: .75, count: ENV_FX.landDustCount, motion: 'leap' },
  ], 'high');
  assert.equal(vfx.decals.filter(d => d.kind === 'ripple').length, 1);
  assert.equal(vfx.particles.filter(p => p.kind === 'droplet').length, 10);
  assert.equal(vfx.particles.filter(p => p.kind === 'dust').length, 8);
  assert.equal(vfx.stats.envLandSplashes, 10);
  assert.equal(vfx.stats.envLandDust, 8);
  assert.equal(vfx.stats.envRipples, 0);
  assert.equal(vfx.stats.envDroplets, 0);
});

test('GAP-374: gust and flutter add along X, cross wind moves Z, weights pin roots', () => {
  for (const [x, z, t] of [[0, 0, .5], [-4, 7, 1.25], [31, -12, 4]]) {
    const gust = .08 * Math.sin(1.8*t + .5*x + .4*z);
    const flutter = .018 * Math.sin(6.7*t + 2.3*x - 1.7*z);
    const cross = .035 * Math.sin(1.1*t - .35*x + .62*z);
    const [dx, dz] = windOffset(x, z, t, .8, .5);
    assert.ok(Math.abs(dx - .4*(gust + flutter)) < 1e-10);
    assert.ok(Math.abs(dz - .4*cross) < 1e-10);
    for (const args of [[0, 1], [1, 0]]) assert.ok(windOffset(x, z, t, ...args).every(v => v === 0));
  }
  assert.match(MESH_VS, /w\.xz \+= windOffset\(w\.xz, uTime\).*uWind.*aCol\.a - 2\.0/);
});

test('GAP-374: wall trees bend relative to planting height and leave earlier scenery rigid', () => {
  const g = new Geo();
  g.tri([0, 8, 0], [1, 8, 0], [0, 8, 1]);
  const start = g.n, before = g.buf.slice(0, start);
  addWindTree(g, 1, 3, 2, 1, rng(42));
  assert.deepEqual(g.buf.slice(0, start), before);
  let roots = 0, crowns = 0;
  for (let i = start; i < g.n; i += VERTEX_STRIDE) {
    if (g.buf[i + 1] < 3.5) { roots++; assert.ok(g.buf[i + 9] < 2); }
    if (g.buf[i + 1] > 5) { crowns++; assert.ok(g.buf[i + 9] > 2); }
  }
  assert.ok(roots && crowns);
});

test('GAP-375: cloud sea covers 900 units with 48 subdivisions and a five-color sky', () => {
  const g = cloudSeaGeometry();
  assert.equal(g.count, 48 * 48 * 6);
  assert.ok(CLOUD_SEA.height < 0);
  assert.deepEqual([...g.buf.slice(0, 3)], [-450, CLOUD_SEA.height, -450]);
  assert.deepEqual([...g.buf.slice(g.n - VERTEX_STRIDE, g.n - VERTEX_STRIDE + 3)], [450, CLOUD_SEA.height, 431.25]);
  for (const key of ['sun', 'sky', 'horizon', 'zenith', 'cloud']) {
    assert.equal(ENV_COLORS[key].length, 3);
    assert.ok(ENV_COLORS[key].every(c => c >= 0 && c <= 1));
  }
  assert.match(CLOUD_FS, /density = fbm[\s\S]*uLayers > 1[\s\S]*wisps = fbm/);
  assert.match(CLOUD_FS, /uSun, .*rim/);
  assert.match(GROUND_FS, /uCloudShadow > 0\..*cloudUV\(vW\)/);
});

test('GAP-374/375: low quality skips wind, second cloud layer and shadow', () => {
  for (const quality of ['high', 'medium']) {
    assert.deepEqual(environmentQuality(quality), { wind: 1, cloudLayers: 2, cloudShadow: .16 });
  }
  assert.deepEqual(environmentQuality('low'), { wind: 0, cloudLayers: 1, cloudShadow: 0 });
  const source = readFileSync(new URL('../dist/render3d.js', import.meta.url), 'utf8');
  assert.match(source, /uCloudShadow, env\.cloudShadow/);
  assert.match(source, /this\._drawCloudSea\(env\.cloudLayers\)/);
  assert.match(source, /uWind, env\.wind[\s\S]*this\.tuftChunks[\s\S]*uWind, 0/);
});

test('GAP-306: 60 Hz deadlines do not slip and infinite dt does not create a burst', () => {
  for (const [moving, frames] of [[true, 15], [false, 72]]) {
    const tracker = new EnvFxTracker();
    const water = Object.freeze(snap({ inRiver: true, moving }));
    tracker.update([water], 0);
    assert.deepEqual(tracker.update([water], Infinity), []);
    for (let i = 1; i < frames; i++) assert.deepEqual(tracker.update([water], 1 / 60), []);
    assert.deepEqual(types(tracker.update([water], 1 / 60)), ['wade-ripple']);
  }
});

test('GAP-306/307: wake trails movement while leaves follow it, even across a long step', () => {
  const tracker = new EnvFxTracker();
  tracker.update([snap()], 0);
  const events = tracker.update([snap({ x: 30, y: -40, motion: 'dash', inRiver: true, bushId: 0 })], .1);
  const moving = new VfxController(), still = new VfxController();
  moving.emitEnvFx(events);
  still.emitEnvFx(events.map(e => ({ ...e, dirX: 0, dirY: 0 })));
  const wake = moving.decals[1];
  assert.ok(wake.x < 30 && wake.y > -40);
  assert.equal(moving.particles.length, 9);
  moving.particles.forEach((p, i) => {
    const bias = p.kind === 'grass' ? 1.4 : -1.2;
    assert.ok(Math.abs(p.vx - still.particles[i].vx - .6 * bias) < 1e-9);
    assert.ok(Math.abs(p.vz - still.particles[i].vz + .8 * bias) < 1e-9);
  });
});

test('GAP-307/308: only takeoff and touchdown touch bushes during a leap', () => {
  const tracker = new EnvFxTracker();
  const frame = (bushId, motion) => tracker.update([snap({ bushId, motion, inRiver: true })], .3);
  frame(0, null);
  const exit = frame(0, 'leap');
  assert.deepEqual(types(exit), ['bush-leaf']);
  assert.equal(exit[0].prevBushId, 0);
  assert.deepEqual(frame(1, 'leap'), []);
  assert.deepEqual(frame(2, 'leap'), []);
  const landing = frame(2, null);
  assert.deepEqual(types(landing), ['bush-leaf', 'land-splash']);
  assert.equal(landing[0].bushId, 2);
  assert.deepEqual(frame(2, null), []);
});

test('GAP-307/308: dead or vanished samples cannot seed a later landing or bush exit', () => {
  for (const hidden of [{ alive: false }, { vanished: true }, { motion: 'vanish' }]) {
    const tracker = new EnvFxTracker();
    const dash = snap({ motion: 'dash', bushId: 2, radius: .75 });
    tracker.update([dash], 0);
    assert.deepEqual(tracker.update([{ ...dash, ...hidden }], .1), []);
    assert.deepEqual(tracker.update([snap({ radius: .75 })], .1), []);
  }
});

test('GAP-308: dash carries spray and dust forward, leap lifts them higher', () => {
  for (const inRiver of [true, false]) {
    const land = motion => {
      const tracker = new EnvFxTracker(), vfx = new VfxController();
      tracker.update([snap({ motion })], 0);
      vfx.emitEnvFx(tracker.update([snap({ x: 1, radius: .7, inRiver })], .05));
      return vfx.particles;
    };
    const dash = land('dash'), leap = land('leap');
    assert.equal(dash.length, inRiver ? 10 : 8);
    assert.equal(leap.length, dash.length);
    dash.forEach((p, i) => {
      assert.ok(p.vx > leap[i].vx && p.vy < leap[i].vy);
      assert.equal(p.vz, leap[i].vz);
    });
  }
});

test('GAP-306/307: simultaneous bush entry and capped dash catch-up cost at most 18 particles', () => {
  const tracker = new EnvFxTracker(), vfx = new VfxController();
  const water = snap({ motion: 'dash', inRiver: true });
  tracker.update([water], 0);
  const burst = tracker.update([{ ...water, bushId: 1 }], 10);
  vfx.emitEnvFx(burst, 'low');
  assert.equal(vfx.decals.length, 5);
  assert.equal(vfx.particles.length, 18);
  for (let i = 0; i < 12; i++) vfx.emitEnvFx(burst, 'low');
  assert.equal(vfx.particles.length, 200);
});

test('GAP-309: arrow stays inside the facing gap across wrap, player halo pulses with rotating ticks', () => {
  for (const role of ['ally', 'enemy']) {
    for (const yaw of [-Math.PI, 0, Math.PI, 2 * Math.PI]) {
      const { gap, arrow } = groundRingPlan({ role, yaw });
      assert.equal(arrow.angle, yaw);
      assert.ok(arrow.angle + arrow.half < gap.a0);
      assert.ok(arrow.angle - arrow.half > gap.a1 - 2 * Math.PI);
    }
  }
  const peak = groundRingPlan({ role: 'player', time: Math.PI / 8 });
  const trough = groundRingPlan({ role: 'player', time: 3 * Math.PI / 8 });
  assert.ok(peak.pulse > trough.pulse && peak.halo.alpha > trough.halo.alpha);
  assert.equal(peak.ticks.length, 12);
  peak.ticks.forEach((a, i) => assert.ok(Math.abs(trough.ticks[i] - a - .9 * Math.PI / 4) < 1e-9));
});
