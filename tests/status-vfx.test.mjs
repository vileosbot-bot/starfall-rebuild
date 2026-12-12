import test from 'node:test';
import assert from 'node:assert/strict';
import { STATUS_VFX, VfxController } from '../dist/vfx.js';
import { Renderer3D } from '../dist/render3d.js';

function setup(fields) {
  const unit = { id: 1, alive: true, type: 'hero', x: 10, y: 20, ...fields };
  const world = { entities: [unit], time: 10 };
  const vfx = new VfxController();
  const tick = () => {
    vfx.update(world, .125);
    return vfx.statusFx.get(unit.id);
  };
  return { unit, world, vfx, tick };
}

test('status registry reserves root and maps all eight live sim states', () => {
  assert.equal(STATUS_VFX.root, null);
  const { tick } = setup({
    stunTimer: .3, slowTimer: 1, hasteTimer: 2, recallTimer: 5, _restore: { ticksLeft: 8 },
    _towerFocus: new Map([[2, { stacks: 3, until: 11 }]]),
    _untargetableUntil: 11, _unstoppableUntil: 12,
  });
  const active = tick();
  assert.deepEqual([...active.keys()].sort(),
    ['haste', 'recall', 'restore', 'slow', 'stun', 'tower_focus', 'unstoppable', 'untargetable']);
  assert.equal(active.get('restore').value, 8);
});

test('refresh reuses instances, cancellation releases independently and reentry starts fresh', () => {
  const { unit, tick, vfx } = setup({ stunTimer: 1, _restore: { ticksLeft: 3 } });
  const first = tick().get('stun');
  unit.stunTimer = 2;
  unit._restore = null;
  const active = tick();
  assert.equal(active.size, 1);
  assert.equal(active.get('stun'), first);
  assert.equal(first.age, .25);
  assert.equal(first.value, 2);
  unit.stunTimer = 0;
  tick();
  assert.equal(vfx.statusFx.size, 0);
  unit.stunTimer = 1;
  assert.notEqual(tick().get('stun'), first);
});

test('death, removal and world replacement discard all persistent status effects', () => {
  const { unit, world, tick, vfx } = setup({ slowTimer: 1, hasteTimer: 2 });
  assert.equal(tick().size, 2);
  unit.alive = false;
  assert.equal(tick(), undefined);
  unit.alive = true;
  assert.equal(tick().size, 2);
  world.entities = [];
  assert.equal(tick(), undefined);
  world.entities.push(unit);
  tick();
  vfx.update({ entities: [] });
  assert.equal(vfx.statusFx.size, 0);
});

test('sim deadlines expire inclusively, spin suppresses slow and tower stacks stay per source', () => {
  const { world, tick } = setup({
    heroId: 'marksman', _passiveStacks: 5, _passiveUntil: 12,
    _shieldSlowUntil: 12, _spinUntil: 11, _untargetableUntil: 11, _unstoppableUntil: 11,
    _towerFocus: new Map([[1, { stacks: 4, until: 11 }], [2, { stacks: 2, until: 12 }]]),
  });
  const active = tick();
  assert.equal(active.has('slow'), false);
  assert.equal(active.get('tower_focus').value, 4);
  world.time = 11;
  assert.deepEqual([...tick().keys()].sort(), ['haste', 'slow', 'tower_focus']);
  assert.equal(active.get('tower_focus').value, 2);
  world.time = 12;
  assert.equal(tick(), undefined);
});

test('recall rune shrinks around the visual position with a crossed pillar and releases on cancel', () => {
  const { unit, tick } = setup({ recallTimer: 5 });
  const r = Object.create(Renderer3D.prototype);
  const flats = [], pillars = [];
  r._flat = (...args) => flats.push(args);
  r._quad3d = (...args) => pillars.push(args);
  const draw = () => r._drawStatuses(tick(), {}, {}, 11, 22, 0, 0, unit);
  draw();
  assert.deepEqual(flats[0].slice(1, 3), [11, 22]);
  assert.equal(pillars.length, 2);
  unit.recallTimer = 1;
  draw();
  assert.ok(flats[2][3] < flats[0][3]);
  unit.recallTimer = 0;
  assert.equal(tick(), undefined);
});
