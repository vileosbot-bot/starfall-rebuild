import test from 'node:test';
import assert from 'node:assert/strict';
import { World, MAP } from '../dist/sim.js';

const scene = () => new World({ noBots: true, noSpawns: true, seed: 28 });
const distance = (a, b) => Math.hypot(a.x-b.x, a.y-b.y);
const contact = (a, b) => .85 * (a.radius+b.radius);
function minion(w, x, y) {
  w._spawnMinion({ lane: 'mid', team: 'blue', variant: 'melee', x, y });
  return w.entities.at(-1);
}
function campMonster(w) {
  const camp = w._camps.find(c => c.variant === 'mossback');
  w._spawnCamp(camp);
  return w.getEntity(camp.members[0]);
}

test('opposing heroes spawned at one point separate deterministically', () => {
  function encounter() {
    const w = scene(), a = w.player, b = w.entities.find(e => e.type === 'hero' && e.team !== a.team);
    for (const e of [a, b]) Object.assign(e, { x: 0, y: 0 });
    w.step(.05);
    const angle = (a.id * 2.399963 + b.id) % (2*Math.PI);
    const push = (contact(a, b) - 1) / 4;
    assert.ok(Math.abs(a.x - push*Math.cos(angle)) < 1e-10);
    assert.ok(Math.abs(a.y - push*Math.sin(angle)) < 1e-10);
    assert.ok(Math.hypot(a.x+b.x, a.y+b.y) < 1e-7);
    return [a.x, a.y, b.x, b.y];
  }
  assert.deepEqual(encounter(), encounter());
});

test('holding forward carries a hero through monster contact', () => {
  const w = scene(), h = w.player, monster = campMonster(w);
  Object.assign(h, { x: -3, y: 0 });
  Object.assign(monster, { x: 0, y: 0, _home: { x: 0, y: 0 } });
  w.input = { x: 1, y: 0 };
  let closest = Infinity;
  for (let i = 0; i < 60; i++) {
    w.step(.05);
    closest = Math.min(closest, distance(h, monster));
  }
  assert.ok(closest < contact(h, monster));
  assert.ok(h.x > monster.x && distance(h, monster) > contact(h, monster));
});

test('a mixed pile separates and the wave continues toward its lane goal', () => {
  const w = scene(), monster = campMonster(w), h = w.player;
  const soldiers = Array.from({ length: 5 }, () => minion(w, 0, 0));
  const units = [h, monster, ...soldiers];
  for (const e of units) Object.assign(e, { x: 0, y: 0, stunTimer: 4.1 });
  for (let i = 0; i < 80; i++) {
    const before = units.map(e => ({ x: e.x, y: e.y }));
    w.step(.05);
    for (const [j, e] of units.entries()) assert.ok(distance(e, before[j]) <= .12 + 1e-10);
  }
  for (const [i, a] of units.entries()) for (const b of units.slice(i+1))
    assert.ok(distance(a, b) >= contact(a, b)-1e-5);
  for (let i = 0; i < 50; i++) w.step(.05);
  assert.ok(soldiers.every(e => Math.hypot(e.x,e.y) > 2));
});

test('destroyed tower immediately releases its footprint to walking units', () => {
  const w = scene(), h = w.player;
  const b = w.entities.find(e => e.type === 'tower' && e.team === 'blue' && e.lane === 'bot' && e.tier === 1);
  Object.assign(h, { x: b.x-4, y: b.y });
  w.input = { x: 1, y: 0 };
  for (let i = 0; i < 40; i++) w.step(.05);
  assert.ok(h.x < b.x && distance(h,b) >= h.radius+b.radius);
  w._kill(b, w.entities.find(e => e.type === 'hero' && e.team === 'red'));
  for (let i = 0; i < 25; i++) w.step(.05);
  assert.ok(h.x > b.x);
});

test('held diagonal stick skirts the allied core after flashing from behind a teammate', () => {
  const w = new World({ heroId: 'fighter', seed: 1122 }), h = w.player;
  const core = w.entities.find(e => e.type === 'core' && e.team === h.team);
  const ally = w.entities.find(e => e.team === h.team && e.heroId === 'marksman');
  for (let i = 0; i < 15; i++) w.step(1/30);
  w.input = { x: Math.SQRT1_2, y: -Math.SQRT1_2 };
  let closest = Infinity;
  for (let i = 0; i < 25; i++) {
    w.step(1/30);
    closest = Math.min(closest, distance(h, ally));
  }
  assert.ok(closest < contact(h, ally));
  assert.ok(w.command({ type: 'flash' }).ok);
  const landingX = h.x;
  for (let i = 0; i < 12; i++) {
    w.step(1/30);
    assert.ok(distance(h, core) >= h.radius + core.radius);
  }
  assert.ok(distance(h, ally) > contact(h, ally));
  assert.ok(h.x - landingX > .4, 'continuous input carries the hero around the core');
});

const tick = 1/30;
function match() { return new World({ heroId: 'fighter', seed: 32 }); }
function position(e) { return [e.x, e.y].map(n => n.toFixed(3)).join(','); }

test('opposing heroes cross under sustained stick and waypoint movement', t => {
  const w = match(), h = w.player;
  const other = w.entities.find(e => e.team === 'red' && e.heroId === h.heroId);
  Object.assign(h, { x: -2, y: 0 });
  Object.assign(other, { x: 2, y: 0, _think: 3 });
  w._setGoal(other, -6, 0, true);
  w.input = { x: 1, y: 0 };
  let min = Infinity;
  for (let i = 0; i < 30; i++) {
    w.step(tick);
    min = Math.min(min, distance(h, other));
  }
  assert.ok(min < contact(h, other));
  assert.ok(h.x > 2 && other.x < -2 && distance(h, other) > contact(h, other));
  t.diagnostic('heroes min=' + min.toFixed(4) + ' end=' + position(h) + ' / ' + position(other));
});

for (const [formation, spacingY, frames] of [['staggered', .15, 45], ['collinear', 0, 90]]) {
  test('sustained stick carries the player through a ' + formation + ' wave', t => {
    const w = match(), h = w.player;
    for (let i = 0; i < 420; i++) w.step(tick);
    const wave = w.entities.filter(e => e.type === 'minion' && e.team === h.team && e.lane === 'mid');
    assert.ok(wave.length >= 3);
    Object.assign(h, { x: -1, y: 0 });
    wave.forEach((e, i) => Object.assign(e, { x: -1 + .45*i, y: (i - 1)*spacingY, stunTimer: 1.6 }));
    w.input = { x: 1, y: 0 };
    let min = Infinity;
    for (let i = 0; i < frames; i++) {
      w.step(tick);
      min = Math.min(min, ...wave.map(e => distance(h, e)));
    }
    assert.ok(wave.every(e => e.alive && h.x - e.x > contact(h, e)));
    t.diagnostic('wave=' + wave.length + ' min=' + min.toFixed(4) + ' end=' + position(h) + ' vs ' + wave.map(position).join(' / '));
  });
}

test('path movement escapes the wedge between a live tower and lane wall', t => {
  const w = match(), h = w.player;
  const tower = w.entities.find(e => e.team === 'blue' && e.type === 'tower' && e.tier === 1 && e.lane === 'top');
  const goal = { x: -51, y: -20 };
  // Plan on the clear side, then reproduce a displacement into the wedge
  // with the original waypoint still active.
  Object.assign(h, { x: goal.x, y: -26.1 });
  assert.ok(w.command({ type: 'move', ...goal }).ok);
  assert.deepEqual(h._path, [goal]);
  Object.assign(h, { x: -47.2, y: -26.1 });
  let min = Infinity;
  for (let i = 0; i < 100; i++) {
    w.step(tick);
    min = Math.min(min, distance(h, tower) - h.radius - tower.radius);
    assert.ok(h.x + h.radius <= -46.5 && Math.abs(h.x) <= MAP.bound - h.radius);
  }
  assert.ok(min >= 0 && distance(h, goal) < .1);
  t.diagnostic('wedge min tower clearance=' + min.toFixed(4) + ' end=' + position(h));
});

for (const type of ['tower', 'core']) test(type + ' resists body pushes at its rim', t => {
  const w = match(), h = w.player;
  const b = w.entities.find(e => e.team === h.team && e.type === type && (type === 'core' || e.lane === 'bot' && e.tier === 1));
  const ally = w.entities.find(e => e.team === h.team && e.heroId === 'marksman');
  const rim = b.x - b.radius - h.radius;
  Object.assign(h, { x: rim - .01, y: b.y, stunTimer: 2 });
  Object.assign(ally, { x: rim - .4, y: b.y, _think: 2 });
  w._setGoal(ally, rim, b.y, true);
  let min = Infinity, contactFrames = 0;
  for (let i = 0; i < 45; i++) {
    w.step(tick);
    if (distance(h, ally) < contact(h, ally)) contactFrames++;
    for (const e of [h, ally]) min = Math.min(min, distance(e, b) - e.radius - b.radius);
  }
  assert.ok(min >= 0 && contactFrames === 45 && h.alive && ally.alive);
  t.diagnostic(type + ' contact frames=' + contactFrames + ' min clearance=' + min.toFixed(5) + ' end=' + position(h) + ' / ' + position(ally));
});
