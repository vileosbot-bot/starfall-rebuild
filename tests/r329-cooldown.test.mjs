import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = file => readFileSync(new URL('../dist/' + file, import.meta.url), 'utf8');

test('冷却提示固定在战场右侧中间，半透明且不拦截操作', () => {
  assert.match(source('index.html'), /id="cooldown-hint" role="status" hidden>技能尚未冷却<\/div>/);
  const rule = source('hud.css').match(/#cooldown-hint\{([^}]+)\}/)[1];
  assert.match(rule, /position:absolute;right:max\(8px,env\(safe-area-inset-right\)\)/);
  assert.match(rule, /top:50%;transform:translateY\(-50%\)/);
  assert.match(rule, /pointer-events:none/);
  assert.match(rule, /font-size:12px/);
  assert.match(rule, /background:rgba\(14,24,44,\.48\)/);
});

test('重复按技能刷新冷却提示时间，其他警告继续使用普通通知', () => {
  const app = source('app.js');
  const hint = { hidden: true }, timers = new Set(), messages = [];
  const player = { cooldowns: [3], mp: 0 };
  const ctx = {
    world: { player }, battleState: () => ({}), getHero: () => ({ skills: [{ mana: 10 }] }),
    $: selector => { assert.equal(selector, '#cooldown-hint'); return hint; },
    notify: (...args) => messages.push(args),
    setTimeout(fn, ms) { assert.equal(ms, 1700); timers.add(fn); return fn; },
    clearTimeout(fn) { timers.delete(fn); }
  };
  runInNewContext(app.slice(app.indexOf('let cooldownTimer;'), app.indexOf('function basicAttack(')), ctx);
  ctx.useSkill(0);
  assert.equal(hint.hidden, false);
  const [first] = timers;
  ctx.useSkill(0);
  assert.equal(timers.size, 1);
  assert.ok(!timers.has(first));
  assert.deepEqual(messages, []);
  const [expire] = timers;
  expire();
  assert.equal(hint.hidden, true);
  player.cooldowns[0] = 0;
  ctx.useSkill(0);
  assert.deepEqual(messages, [['法力不足', 'warn']]);
  assert.equal(hint.hidden, true);
});
