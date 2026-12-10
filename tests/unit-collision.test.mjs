import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../dist/sim.js';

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
    assert.ok(distance(a, b) >= contact(a, b)-1e-7);
    assert.ok(Math.hypot(a.x+b.x, a.y+b.y) < 1e-7);
    return [a.x, a.y, b.x, b.y];
  }
  assert.deepEqual(encounter(), encounter());
});

test('holding forward stops a hero at the near side of a monster', () => {
  const w = scene(), h = w.player, monster = campMonster(w);
  Object.assign(h, { x: -3, y: 0 });
  Object.assign(monster, { x: 0, y: 0, _home: { x: 0, y: 0 } });
  w.input = { x: 1, y: 0 };
  for (let i = 0; i < 60; i++) {
    w.step(.05);
    assert.ok(h.x < monster.x && distance(h, monster) >= contact(h, monster)-1e-7);
  }
  assert.ok(Math.abs(distance(h, monster)-contact(h, monster)) < 1e-6);
});

test('a mixed pile separates and the wave continues toward its lane goal', () => {
  const w = scene(), monster = campMonster(w), h = w.player;
  const soldiers = Array.from({ length: 5 }, () => minion(w, 0, 0));
  const units = [h, monster, ...soldiers];
  for (const e of units) Object.assign(e, { x: 0, y: 0, stunTimer: .5 });
  for (let i = 0; i < 8; i++) w.step(.05);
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
  for (let i = 0; i < 25; i++) w.step(1/30);
  assert.ok(Math.abs(distance(h, ally) - contact(h, ally)) < 1e-6);
  assert.ok(w.command({ type: 'flash' }).ok);
  const landingX = h.x;
  for (let i = 0; i < 12; i++) {
    w.step(1/30);
    assert.ok(distance(h, core) >= h.radius + core.radius);
    assert.ok(distance(h, ally) >= contact(h, ally) - 1e-7);
  }
  assert.ok(h.x - landingX > .4, 'continuous input carries the hero around the core');
});
