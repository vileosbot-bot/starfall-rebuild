import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Renderer3D } from '../dist/render3d.js';

// Exercise the production ESM methods (including their dependencies), without
// constructing a GL context. Only Canvas/DOM measurement and projection are doubles.
const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
afterEach(() => {
  if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
  else delete globalThis.document;
});

function harness(dpr = 1) {
  const canvases = [], measured = [], images = [], stack = [];
  const document = { createElement(tag) {
    assert.equal(tag, 'canvas');
    const calls = [], ctx = {
      measureText(text) { measured.push({ text, font: this.font }); return { width: 34.25 }; },
      setTransform(...args) { calls.push(['transform', ...args]); },
      strokeText(...args) { calls.push(['stroke', this.font, this.lineWidth, this.strokeStyle, ...args]); },
      fillText(...args) { calls.push(['fill', this.font, this.fillStyle, ...args]); },
    };
    const canvas = { width: 0, height: 0, ctx, calls, getContext(type) { assert.equal(type, '2d'); return ctx; } };
    canvases.push(canvas);
    return canvas;
  } };
  Object.defineProperty(globalThis, 'document', { configurable: true, value: document });
  const octx = {
    globalAlpha: 1, setTransform() {}, clearRect() {}, fillRect() {}, fillText() {},
    beginPath() {}, moveTo() {}, lineTo() {}, arc() {}, fill() {}, stroke() {},
    save() { stack.push(this.globalAlpha); },
    restore() { assert.ok(stack.length); this.globalAlpha = stack.pop(); },
    drawImage(canvas, ...args) { images.push({ canvas, args, alpha: this.globalAlpha }); },
  };
  const r = Object.assign(Object.create(Renderer3D.prototype), {
    nameCache: new Map(), _nameCacheDpr: dpr, overlayDpr: dpr, dpr: 1,
    // An unchanged CSS viewport exercises resize's actual DPR/cache path,
    // stopping before unrelated camera/projection construction.
    width: 800, height: 600, proj: {}, canvas: {}, overlay: {},
    octx, scale: 44, models: new Map(), state: new Map(), _rewardFloats: [],
    project(x, _height, y) { return { x, y, w: 1 }; },
  });
  return { r, canvases, measured, images, stack };
}

// Original fz @910032: ceil(size * .22) + 2, max(2, size * .24).
test('GAP-566 sprite dimensions, minimum and proportional outline, logical coordinates and DPR', () => {
  for (const [size, dpr, w, h, pixelW, pixelH, lineWidth] of [
    [8, 1, 43, 15, 43, 15, 2],
    [13, 1.5, 45, 23, 68, 35, 3.12],
    [19, 2, 49, 33, 98, 66, 4.56],
  ]) {
    const { r, measured } = harness(dpr);
    const text = '程咬金', fill = '#ffe9a6';
    const font = `700 ${size}px "Microsoft YaHei","PingFang SC",system-ui,sans-serif`;
    const s = r._nameSprite(text, size, fill);
    assert.deepEqual([s.w, s.h, s.canvas.width, s.canvas.height], [w, h, pixelW, pixelH]);
    assert.deepEqual(measured, [{ text, font }]);
    assert.equal(s.canvas.ctx.textAlign, 'center');
    assert.equal(s.canvas.ctx.textBaseline, 'middle');
    assert.equal(s.canvas.ctx.lineJoin, 'round');
    assert.deepEqual(s.canvas.calls, [
      ['transform', dpr, 0, 0, dpr, 0, 0],
      ['stroke', font, lineWidth, 'rgba(6,10,20,.92)', text, w / 2, h / 2 + .5],
      ['fill', font, fill, text, w / 2, h / 2 + .5],
    ]);
  }
});

test('GAP-566 font weight drives measurement and rasterization, and all sprite inputs key the cache', () => {
  const { r, canvases, measured } = harness();
  const fill = '#cfe6ff', text = '樊哙';
  const normal = r._nameSprite(text, 13, fill);
  assert.strictEqual(r._nameSprite(text, 13, fill, 700), normal);
  assert.equal(canvases.length, 2, 'a hit creates neither a measure nor a sprite canvas');
  const light = r._nameSprite(text, 13, fill, 400);
  const heavy = r._nameSprite(text, 13, fill, 900);
  assert.notStrictEqual(light, normal);
  assert.notStrictEqual(heavy, light);
  assert.notStrictEqual(heavy, normal);
  for (const [sprite, weight, index] of [[light, 400, 1], [heavy, 900, 2]]) {
    const font = `${weight} 13px "Microsoft YaHei","PingFang SC",system-ui,sans-serif`;
    assert.equal(measured[index].font, font);
    assert.equal(sprite.canvas.ctx.font, font);
    assert.equal(sprite.canvas.calls[1][1], font);
    assert.equal(sprite.canvas.calls[2][1], font);
    assert.strictEqual(r._nameSprite(text, 13, fill, weight), sprite);
  }
  assert.notStrictEqual(r._nameSprite('李广', 13, fill), normal);
  assert.notStrictEqual(r._nameSprite(text, 14, fill), normal);
  assert.notStrictEqual(r._nameSprite(text, 13, '#ffd0cb'), normal);
  r.overlayDpr = 2;
  const hidpi = r._nameSprite(text, 13, fill);
  assert.notStrictEqual(hidpi, normal);
  assert.equal(hidpi.canvas.width, normal.w * 2);
  r.overlayDpr = 1;
  assert.strictEqual(r._nameSprite(text, 13, fill), normal);
  assert.equal(r.nameCache.size, 7);
});

test('GAP-566 187-entry viewport/name/color workload stays cached; the next miss at 400 clears all', () => {
  const { r, canvases } = harness();
  const entries = [];
  for (let size = 9; size <= 19; size++) {
    for (const name of ['樊哙', '程咬金', '王昭君', '李广', '荆轲']) {
      for (const fill of ['#ffe9a6', '#cfe6ff', '#ffd0cb']) entries.push([name, size, fill]);
    }
    for (const name of ['河道巨龙', '星陨巨灵']) entries.push([name, size, '#ffe9a6']);
  }
  const sprites = entries.map(args => r._nameSprite(...args));
  assert.equal(r.nameCache.size, 187);
  for (let i = 0; i < entries.length; i++) assert.strictEqual(r._nameSprite(...entries[i]), sprites[i]);
  assert.equal(canvases.length, 188, 'one measure canvas plus one canvas per unique name sprite');
  for (let i = 187; i < 400; i++) r._nameSprite(`stress-${i}`, 13, '#ffe9a6');
  assert.equal(r.nameCache.size, 400);
  assert.strictEqual(r._nameSprite(...entries[0]), sprites[0], 'a hit at the cap never clears');
  assert.equal(r.nameCache.size, 400);
  const overflow = r._nameSprite('overflow', 13, '#ffe9a6');
  assert.equal(r.nameCache.size, 1);
  assert.deepEqual([...r.nameCache.values()], [overflow]);
  assert.strictEqual(r._nameSprite('overflow', 13, '#ffe9a6'), overflow);
  assert.notStrictEqual(r._nameSprite(...entries[0]), sprites[0]);
});

test('GAP-566 resize retains sprites at unchanged overlay DPR and invalidates them when it changes', () => {
  const { r } = harness();
  const a = r._nameSprite('王昭君', 13, '#ffe9a6');
  r.resize(800, 600, .75, 1);
  assert.equal(r.nameCache.size, 1);
  assert.strictEqual(r._nameSprite('王昭君', 13, '#ffe9a6'), a);
  r.resize(800, 600, .75, 2);
  assert.equal(r.nameCache.size, 0);
  assert.equal(r._nameCacheDpr, 2);
  assert.equal(r.overlay.width, 1600);
  const b = r._nameSprite('王昭君', 13, '#ffe9a6');
  assert.notStrictEqual(b, a);
  assert.equal(b.canvas.height, 2 * a.h);
  r.resize(800, 600, 1, 2);
  assert.strictEqual(r._nameSprite('王昭君', 13, '#ffe9a6'), b);
});

test('GAP-566 real overlay uses the new sprite dimensions for heroes and both epic variants', () => {
  const { r, images, stack } = harness();
  const unit = (id, name, type, team, x, extra = {}) => ({ id, name, type, team, x, y: 300,
    alive: true, hp: 1000, maxHp: 1000, ...extra });
  const player = unit(1, '程咬金', 'hero', 'blue', 100);
  const ally = unit(2, '王昭君', 'hero', 'blue', 230);
  const enemy = unit(3, '荆轲', 'hero', 'red', 360);
  const dragon = unit(4, '河道巨龙', 'monster', 'neutral', 490, { variant: 'abyss_drake' });
  const giant = unit(5, '', 'monster', 'neutral', 620, { variant: 'star_colossus' });
  const units = [player, ally, enemy, dragon, giant];
  for (const e of units) r.state.set(e.id, { x: e.x, y: e.y, gy: 0, fade: e === enemy ? .2 : 1 });
  r._overlay({ time: 0, effects: [] }, units, player, 'blue');
  assert.equal(images.length, 5);
  const expected = [
    [dragon, '河道巨龙', '#ffe9a6', 273, 1], [giant, '星陨巨灵', '#ffe9a6', 273, 1],
    [ally, ally.name, '#cfe6ff', 279, 1], [enemy, enemy.name, '#ffd0cb', 279, .5],
    [player, player.name, '#ffe9a6', 279, 1],
  ];
  for (let i = 0; i < expected.length; i++) {
    const [e, name, fill, y, alpha] = expected[i];
    const img = images[i];
    const cached = r._nameSprite(name, 13, fill);
    assert.strictEqual(img.canvas, cached.canvas);
    assert.deepEqual(img.args, [Math.round(e.x - 45 / 2), y, 45, 23]);
    assert.equal(img.alpha, alpha);
  }
  assert.equal(r.nameCache.size, 5);
  assert.equal(stack.length, 0);
  assert.equal(r.octx.globalAlpha, 1);
});

test('GAP-566 overlay resolves field-model heights from the viewer-relative model cache', () => {
  const { r } = harness();
  const p = { id: 1, team: 'red' };
  const units = [
    { id: 2, team: 'red', type: 'minion', variant: 'melee' },
    { id: 3, team: 'blue', type: 'minion', variant: 'ranged' },
    { id: 4, team: 'neutral', type: 'monster', variant: 'abyss_drake' },
  ].map(e => ({ ...e, alive: true, hp: 500, maxHp: 500 }));
  for (const e of units) r.state.set(e.id, { x: 80 * e.id, y: 300, gy: 0, fade: 1 });
  const keys = [];
  r.models = { get(key) { keys.push(key); return { height: 2 }; } };
  r._overlay({ time: 0, effects: [] }, units, p, p.team);
  assert.deepEqual(keys, ['minion:melee:blue', 'minion:ranged:red', 'monster:abyss_drake:neutral']);
});
