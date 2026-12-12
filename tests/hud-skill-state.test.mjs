import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { World, HEROES } from '../dist/sim.js';

const read = name => readFileSync(new URL('../dist/' + name, import.meta.url), 'utf8');
const html = read('index.html');
const app = read('app.js');
// Run the skill loop in isolation so the test needs no canvas or match bootstrap.
const start = app.indexOf('const cdText=', app.indexOf('function updateHUD()'));
const end = app.indexOf('for(const [id,cd,maxCd]', start);
assert.ok(start >= 0 && end > start);

function element() {
  const classes = new Set();
  return { classes, classList: { toggle(name, on) { on ? classes.add(name) : classes.delete(name); } } };
}

function fixture() {
  const world = new World({ heroId: 'mage', noBots: true, noSpawns: true });
  const p = world.player;
  const buttons = [];
  for (const [, skill, body] of html.matchAll(/<button [^>]*data-skill="(\d)"[^>]*>([\s\S]*?)<\/button>/g)) {
    const row = body.match(/<span class="sf-hud__sk-pips"[^>]*>(.*?)<\/span>/)[1];
    const pips = Array.from(row.matchAll(/<i>/g), element);
    buttons[skill] = {
      ...element(), dataset: { skill }, pips, style: { setProperty() {} },
      querySelector() { return {}; },
      querySelectorAll(selector) { assert.equal(selector, '.sf-hud__sk-pips > i'); return pips; },
      setAttribute(name, value) { this[name] = value; }
    };
  }
  const update = () => runInNewContext(app.slice(start, end), {
    p, world, aimSlot: -1, getHero: id => HEROES.find(h => h.id === id),
    clamp: (x, min, max) => Math.min(max, Math.max(min, x)),
    $$: selector => selector === '.sk-skill[data-skill]' ? buttons : []
  });
  return { p, buttons, update };
}

test('skill pips follow slot caps and clear when ranks reset', () => {
  const { p, buttons, update } = fixture();
  assert.deepEqual(buttons.map(b => b.pips.length), [6, 6, 3]);
  for (const ranks of [[4, 3, 2], [6, 6, 3], [1, 0, 0]]) {
    p.skillLevels = ranks;
    update();
    buttons.forEach((b, slot) => b.pips.forEach((pip, i) =>
      assert.equal(pip.classes.has('is-lit'), i < ranks[slot])));
  }
});

test('mana uses current rank, clears at exact cost and skips locked slots', () => {
  const { p, buttons: [q, e], update } = fixture();
  p.skillLevels[0] = 6;
  const costs = HEROES.find(h => h.id === p.heroId).skills[0].manaCosts;
  p.mp = costs[5] - 1;
  assert.ok(p.mp >= costs[0]);
  update();
  assert.ok(q.classes.has('is-mana'));
  assert.equal(q['aria-disabled'], 'true');
  assert.ok(e.classes.has('locked') && !e.classes.has('is-mana'));
  p.mp = costs[5];
  update();
  assert.ok(!q.classes.has('is-mana'));
  assert.equal(q['aria-disabled'], 'false');
});

test('stun blocks learned skills independently of cooldown and mana', () => {
  const { p, buttons: [q, e, r], update } = fixture();
  p.skillLevels[1] = 1;
  p.stunTimer = 1;
  update();
  assert.ok(q.classes.has('is-ban') && e.classes.has('is-ban'));
  assert.ok(!r.classes.has('is-ban'));
  assert.equal(q['aria-disabled'], 'true');
  p.cooldowns[0] = 2;
  p.mp = 0;
  update();
  for (const state of ['on-cooldown', 'is-mana', 'is-ban']) assert.ok(q.classes.has(state));
  p.stunTimer = 0;
  p._spinUntil = p._disarmUntil = p._castingUntil = 5;
  update();
  assert.ok(!q.classes.has('is-ban'));
  assert.ok(q.classes.has('on-cooldown') && q.classes.has('is-mana'));
  p.mp = p.maxMp;
  update();
  assert.equal(e['aria-disabled'], 'false');
});
