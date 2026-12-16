import test from 'node:test';
import assert from 'node:assert/strict';
import { Renderer3D } from '../dist/render3d.js';

const BG = 'rgba(8,12,22,.82)', TRAIL = 'rgba(238,188,100,.75)';
const BLUE = '#3f9bff', RED = '#f04a40', NEUTRAL = '#e2b53e';
const near = (actual, expected, eps = 1e-7) => assert.ok(Math.abs(actual - expected) <= eps, `${actual} != ${expected}`);
function unit(id, type, x, y, extra = {}) {
  return { id, type, x, y, name: `unit-${id}`, alive: true, team: 'blue',
    hp: 1000, maxHp: 1000, shield: 0, radius: 1, level: 1, ...extra };
}
function harness(units, player = null) {
  const ops = [], stack = [], ctx = {
    globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 1,
    setTransform() {}, clearRect() {},
    save() { stack.push({ globalAlpha: this.globalAlpha, fillStyle: this.fillStyle, strokeStyle: this.strokeStyle, lineWidth: this.lineWidth }); },
    restore() { assert.ok(stack.length, 'balanced Canvas save/restore'); Object.assign(this, stack.pop()); },
    fillRect(...args) { ops.push({ kind: 'rect', args, color: this.fillStyle, alpha: this.globalAlpha }); },
    strokeRect(...args) { ops.push({ kind: 'strokeRect', args, color: this.strokeStyle, alpha: this.globalAlpha }); },
    beginPath() {}, moveTo(...args) { this.from = args; }, lineTo(...args) { this.to = args; },
    arc(...args) { ops.push({ kind: 'arc', args, alpha: this.globalAlpha }); this.from = this.to = null; },
    fill() {}, stroke() { if (this.from && this.to) ops.push({ kind: 'line', args: [...this.from, ...this.to], color: this.strokeStyle }); this.from = this.to = null; },
    fillText(label, ...args) { ops.push({ kind: 'text', label, args, alpha: this.globalAlpha }); },
    strokeText() {}, drawImage(sprite, ...args) { ops.push({ kind: 'name', label: sprite.label, args, alpha: this.globalAlpha }); }
  };
  const r = Object.assign(Object.create(Renderer3D.prototype), {
    octx: ctx, width: 800, height: 600, scale: 44, overlayDpr: 1, models: new Map(), _rewardFloats: [],
    state: new Map(units.map(e => [e.id, { x: e.x, y: e.y, gy: 0, fade: 1, hidden: false }])),
    project(x, _height, y) { return { x, y, w: 1 }; },
    _nameSprite(label) { return { canvas: { label }, w: 50, h: 20 }; }
  });
  const world = { time: 0, effects: [], entities: units, player };
  const draw = time => {
    ops.length = 0; world.time = time; r._overlay(world, units, player, 'blue');
    assert.equal(stack.length, 0, 'all Canvas saves restored');
    assert.equal(ctx.globalAlpha, 1, 'alpha does not leak to floats/next frame');
    return ops;
  };
  const rects = color => ops.filter(op => op.kind === 'rect' && op.color === color);
  const names = () => ops.filter(op => op.kind === 'name');
  const heroY = e => names().find(op => op.label === e.name).args[1] + 20;
  return { r, world, draw, ops, rects, names, heroY };
}

// Original yz @916487, each test invokes the real overlay, not a duplicate model.
test('GAP-449 stable type order, player last, input order unchanged', () => {
  const p = unit(1, 'hero', 700, 400), other = unit(2, 'hero', 550, 400, { team: 'red' });
  const tower = unit(3, 'tower', 400, 300), monster = unit(4, 'monster', 250, 300, { team: 'neutral', hp: 500 });
  const minion = unit(5, 'minion', 100, 300), minion2 = unit(6, 'minion', 170, 300);
  const units = [p, tower, minion2, other, monster, minion];
  const h = harness(units, p); h.draw(0);
  assert.deepEqual(h.rects(BG).map(op => op.args[2]), [32, 32, 66, 102, 68, 68]);
  assert.deepEqual(h.rects(BG).slice(0, 2).map(op => op.args[0]), [154, 84], 'stable within minion bucket');
  assert.deepEqual(h.names().map(op => op.label), [other.name, p.name]);
  assert.deepEqual(units.map(e => e.id), [1, 3, 6, 2, 4, 5]);
});

test('GAP-450 strict 104x31 declutter, self fixed, crowd lift bounded', () => {
  const p = unit(1, 'hero', 200, 200), close = unit(2, 'hero', 200, 210);
  const side = unit(3, 'hero', 304, 200);
  const h = harness([close, side, p], p); h.draw(0);
  assert.equal(h.heroY(p), 200); assert.equal(h.heroY(close), 169);
  assert.equal(h.heroY(side), 200, '104px boundary is not overlapping');
  const exactY = unit(4, 'hero', 200, 169), boundary = harness([exactY, p], p); boundary.draw(0);
  assert.equal(boundary.heroY(exactY), 169, '31px boundary is not overlapping');
  const crowd = [p, ...Array.from({ length: 8 }, (_, i) => unit(10 + i, 'hero', 200, 200))];
  const dense = harness(crowd, p); dense.draw(0);
  assert.equal(dense.heroY(p), 200);
  for (const e of crowd) assert.ok(dense.heroY(e) <= 200 && dense.heroY(e) >= 200 - Math.ceil(2.1 * 31));
  assert.ok(crowd.some(e => dense.heroY(e) < 200));
});

test('GAP-451 status icons, mark cap, deduplicated slow, tower stacks, control time and expiry', () => {
  const e = unit(1, 'hero', 200, 300, { stunTimer: 2, airborneTimer: 1, slowTimer: 1.5, _shieldSlowUntil: 12,
    _burn: { until: 11 }, _marks: new Map([[1, { count: 5, until: 11 }], [2, { count: 1, until: 9 }]]),
    _towerFocus: new Map([[1, { stacks: 4, until: 11 }], [2, { stacks: 2, until: 12 }], [3, { stacks: 8, until: 9 }]]) });
  const h = harness([e]); h.draw(10);
  const icons = () => h.ops.filter(op => op.kind === 'text' && op.label !== '1');
  assert.deepEqual(icons().map(op => op.label), ['晕', '浮', '缓', '灼', '星', '星', '星', '塔4']);
  assert.ok(icons().every(op => op.args[1] < h.names()[0].args[1]), 'icons above name');
  assert.ok(h.rects('rgba(8,12,22,.72)').every(op => op.args[2] === 15 && op.args[3] === 15));
  assert.equal(h.rects('#ffdd75')[0].args[2], 44);
  e.stunTimer = 1.5; e.airborneTimer = .5; e.slowTimer = 1; h.draw(10.5);
  assert.equal(h.rects('#ffdd75')[0].args[2], 33, 'stun duration fraction');
  e.stunTimer = 0; e.airborneTimer = 0; e.slowTimer = 0; e._spinUntil = 13; h.draw(11.5);
  assert.deepEqual(icons().map(op => op.label), ['塔2'], 'expired marks/burn and immune slow gone');
  assert.equal(h.rects('#ffdd75').length, 0);
  h.draw(12); assert.equal(icons().length, 0);
});

test('GAP-452 damage threshold, .32s hold, .14s flash, chase and healing', () => {
  const e = unit(1, 'hero', 200, 300), h = harness([e]); h.draw(0);
  const state = () => h.r.state.get(e.id).worldBar;
  const flash = () => h.ops.some(op => op.kind === 'rect' && op.color.startsWith('rgba(255,255,255,'));
  e.hp = 999.5; h.draw(.5); assert.equal(flash(), false, 'exactly .5 damage does not flash');
  e.hp = 1000; h.draw(.6);
  e.hp = 700; h.draw(1); assert.equal(state().trail, 1000); assert.ok(flash());
  assert.ok(h.rects(TRAIL)[0].args[2] > 0);
  h.draw(1.14); assert.equal(flash(), false); assert.equal(state().trail, 1000);
  h.draw(1.32); near(state().trail, 1000);
  h.draw(1.42); near(state().trail, 790); // 1000 - (.9*1000 + 4*300)*.1
  e.hp = 900; h.draw(1.43); near(state().trail, 900); assert.equal(h.rects(TRAIL).length, 0);
  h.draw(2); near(state().trail, 900);
});

test('local hero overhead HP remains green across repeated hits without changing its trail, shield or other units', () => {
  const player = unit(1, 'hero', 500, 300);
  const ally = unit(2, 'hero', 200, 300);
  const h = harness([player, ally], player);
  const playerX = player.x - 33, allyX = ally.x - 33;
  const paintedWidth = (color, x) => h.rects(color).find(op => op.args[0] === x)?.args[2];
  const flashes = () => h.ops.filter(op => op.kind === 'rect' && op.color.startsWith('rgba(255,255,255,'))
    .map(op => op.args[0]);
  const trail = () => h.r.state.get(player.id).worldBar.trail;
  h.draw(0);
  assert.equal(paintedWidth('#4fdc5c', playerX), 66);
  for (const [when, hp, width] of [[1, 900, 59], [1.08, 780, 51], [1.16, 720, 48]]) {
    player.hp = ally.hp = hp;
    h.draw(when);
    assert.equal(paintedWidth('#4fdc5c', playerX), width, 'green HP width follows changing health');
    assert.deepEqual(flashes(), [allyX], 'only the other hero is overpainted, even during sustained hits');
    near(trail(), 1000);
    assert.equal(paintedWidth(TRAIL, playerX + width), 66 - width);
  }
  h.draw(1.25);
  assert.deepEqual(flashes(), [allyX], 'no local HP flicker between impacts');
  h.draw(1.30);
  assert.deepEqual(flashes(), [], 'remaining flash still expires after .14s');
  near(trail(), 1000);
  h.draw(1.48);
  near(trail(), 1000, 1e-7);
  h.draw(1.58);
  near(trail(), 798);
  assert.equal(paintedWidth(TRAIL, playerX + 48), 5, 'the damage trail still shrinks after the .32s hold');
  player.shield = 150;
  h.draw(1.58);
  assert.equal(paintedWidth('#f4f1dc', playerX + 48), 10);
  player.hp = 940; player.shield = 0;
  h.draw(1.63);
  near(trail(), 940);
  assert.equal(paintedWidth('#4fdc5c', playerX), 62, 'healing still restores green length');
});

test('GAP-453 opacity thresholds apply to complete bar group and do not leak', () => {
  const e = unit(1, 'hero', 200, 300), next = unit(2, 'hero', 500, 300, { team: 'red' });
  const h = harness([e, next]); const st = h.r.state.get(e.id); h.draw(0);
  st.fade = .4; h.draw(.1); assert.equal(h.rects(BLUE)[0].alpha, 1);
  st.fade = .2; h.draw(.2); assert.equal(h.rects(BLUE)[0].alpha, .5);
  assert.equal(h.names()[0].alpha, .5); assert.equal(h.rects(RED)[0].alpha, 1);
  // In the actual renderer, st.fade is advanced during death, not a new sim field.
  e.alive = false; e.hp = 0; st.fade = .1; h.draw(.3);
  assert.equal(h.names()[0].alpha, .25);
  st.fade = .02; h.draw(.4); assert.deepEqual(h.names().map(op => op.label), [next.name]);
  e.alive = true; e.hp = 1000; st.fade = 1; h.draw(.5);
  assert.equal(h.r.state.get(e.id).worldBar.trail, 1000);
  assert.equal(h.rects(TRAIL).length, 0, 'respawn drops old trail');
});

test('GAP-455 shield uses max(maxHp,hp+shield) and adjacent full-height segment', () => {
  const e = unit(1, 'hero', 200, 300, { hp: 800, shield: 400 }), h = harness([e]); h.draw(0);
  const hp = h.rects(BLUE)[0].args, shield = h.rects('#f4f1dc')[0].args;
  assert.deepEqual(hp, [167, 300, 44, 7]); assert.deepEqual(shield, [211, 300, 22, 7]);
  const e2 = unit(2, 'hero', 200, 300, { hp: 500, shield: 250 }), below = harness([e2]); below.draw(0);
  assert.deepEqual(below.rects(BLUE)[0].args, [167, 300, 33, 7]);
  assert.deepEqual(below.rects('#f4f1dc')[0].args, [200, 300, 17, 7]);
});

test('GAP-458 epic by variant regardless of radius; ordinary injured width and full-health hide', () => {
  const dragon = unit(1, 'monster', 100, 300, { variant: 'abyss_drake', radius: .5, team: 'neutral', name: '河道巨龙' });
  const giant = unit(2, 'monster', 250, 300, { variant: 'star_colossus', radius: .5, team: 'neutral', name: '星陨巨灵' });
  const full = unit(3, 'monster', 400, 300, { variant: 'ordinary', radius: 3, team: 'neutral' });
  const hurt = unit(4, 'monster', 550, 300, { radius: .8, hp: 500, team: 'neutral' });
  const h = harness([dragon, giant, full, hurt]); h.draw(0);
  assert.deepEqual(h.rects(BG).map(op => op.args.slice(2)), [[98, 10], [98, 10], [61, 7]]);
  assert.deepEqual(h.names().map(op => op.label), [dragon.name, giant.name]);
  assert.ok(h.names().every(op => op.args[1] + op.args[3] < 300));
});

test('GAP-459 full protected structures, dimensions, 9000 threshold, lock and dead ruin', () => {
  const tower = unit(1, 'tower', 150, 300, { hp: 9000, maxHp: 9000, protected: true });
  const core = unit(2, 'core', 400, 300, { hp: 9001, maxHp: 9001, protected: false });
  const h = harness([tower, core]); h.draw(0);
  assert.deepEqual(h.rects('#8998ab')[0].args, [100, 300, 100, 8]);
  assert.deepEqual(h.rects(BLUE)[0].args, [336, 300, 128, 9]);
  const lines = h.ops.filter(op => op.kind === 'line');
  assert.equal(lines.filter(op => op.args[0] < 300).length, 8);
  assert.equal(lines.filter(op => op.args[0] > 300).length, 4);
  assert.equal(h.ops.filter(op => op.kind === 'strokeRect')[0].args[2], 13);
  tower.alive = false; tower.hp = 0; h.draw(1);
  assert.equal(h.rects('#8998ab').length, 0); assert.equal(h.ops.filter(op => op.kind === 'strokeRect').length, 0);
});

test('GAP-460 top HUD avoidance in overlay coordinates; cascading blockers and epic name', () => {
  const tower = unit(1, 'tower', 400, 40), epic = unit(2, 'monster', 400, 40, { variant: 'abyss_drake', team: 'neutral' });
  const minion = unit(3, 'minion', 400, 40), away = unit(4, 'tower', 400, 150);
  const h = harness([tower, epic, minion, away]);
  const rect = (left, top, right, bottom) => ({ left, top, right, bottom, width: right-left, height: bottom-top });
  const boxes = { '#scorebar': rect(170, 20, 250, 45), '#kill-banner': rect(170, 50, 250, 65), '#announce-banner': rect(170, 70, 250, 85) };
  let queries = 0;
  h.r.overlay = { getBoundingClientRect: () => rect(10, 20, 410, 320), ownerDocument: { querySelector(sel) {
    queries++; return { hidden: sel === '#announce-banner', getBoundingClientRect: () => boxes[sel] };
  } } };
  h.draw(0); assert.equal(queries, 3, 'one HUD snapshot per frame');
  assert.deepEqual(h.rects(BLUE).map(op => op.args[1]), [40, 93, 150]);
  assert.equal(h.rects(NEUTRAL)[0].args[1], 116, 'epic bar also clears name sprite');
  assert.ok(h.names()[0].args[1] > 90, 'epic name below blocker');
});
