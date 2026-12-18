// Multi-touch regression (brief section E): real touch points are injected through CDP
// Input.dispatchTouchEvent, so the browser produces genuine Pointer Events with distinct
// pointerIds. The joystick must keep its finger while other fingers tap the buttons.
import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../dist/sim.js';
import { serveDist, launch, openGame, startFrozen } from './browser-harness.mjs';

async function touchPointers(context, page) {
  const cdp = await context.newCDPSession(page);
  const active = new Map(); // id -> {x,y}: CDP wants the full list of touching points on start/move
  const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([id, p]) => ({ id, x: p.x, y: p.y, radiusX: 9, radiusY: 9, force: 1 })) });
  const down = async (id, p) => { active.set(id, p); await send('touchStart', [...active]); };
  const move = async (id, p) => { active.set(id, p); await send('touchMove', [...active]); };
  // Lifting ONE finger: touchEnd that lists exactly the lifted point (verified against Chromium: the other
  // fingers stay down and keep their pointerIds). An empty touchEnd lifts everything.
  const up = async id => { const p = active.get(id); active.delete(id); await send('touchEnd', [[id, p]]); };
  return { active, send, down, move, up };
}

test('flash from behind an ally snaps a blocked destination to the nearby legal node', () => {
  const w = new World({ heroId: 'fighter', seed: 1122 }), h = w.player;
  const core = w.entities.find(e => e.type === 'core' && e.team === h.team);
  for (let i = 0; i < 15; i++) w.step(1/30);
  w.input = { x: Math.SQRT1_2, y: -Math.SQRT1_2 };
  for (let i = 0; i < 26; i++) w.step(1/30);
  const aimX = h.x + 5*w.input.x, aimY = h.y + 5*w.input.y;
  assert.ok(Math.hypot(aimX-core.x, aimY-core.y) < h.radius + core.radius);
  assert.equal(w._offset({ ...h, x: aimX, y: aimY }, 0, 0), false);
  assert.ok(w.command({ type: 'flash' }).ok);
  // GAP-100/234: the .25-unit lattice is centered on the requested endpoint.
  // The nearest legal sample is the outward diagonal, not an absolute path-grid node.
  assert.deepEqual([h.x, h.y], [aimX - 1.5, aimY + 1.5]);
  assert.ok(Math.hypot(h.x-core.x, h.y-core.y) >= h.radius + core.radius);
  assert.ok(w._offset({ ...h }, 0, 0), 'landing clears terrain and every live structure');
  assert.equal(h.flashCooldown, 110);
});

test('multi-touch: joystick held + skill/flash/heal/recall taps work together', async t => {
  const { browser, skip } = await launch(); if (skip) { t.skip(skip); return; }
  const server = await serveDist();
  try {
    const { context, page, errors } = await openGame(browser, server.url, { width: 844, height: 390, touch: true });
    const { active, send, down, move, up } = await touchPointers(context, page);
    const tap = async (id, p) => { await down(id, p); await page.waitForTimeout(40); await up(id); };
    const centre = sel => page.evaluate(s => { const b = document.querySelector(s).getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; }, sel);
    // software WebGL frames can be slow, so waits are expressed in simulation time, not wall time
    const waitSim = seconds => page.evaluate(() => window.__starfall.world.time).then(t0 => page.waitForFunction(([t, s]) => window.__starfall.world.time >= t + s, [t0, seconds], { timeout: 30000 }));
    const state = () => page.evaluate(() => { const s = window.__starfall, p = s.world.player; return { x: p.x, y: p.y, flash: p.flashCooldown, heal: p.healCooldown, cd: [...p.cooldowns], mp: p.mp, recall: p.recallTimer, stick: s.joystick.pointerId, vec: s.joystick.vector, input: s.input, knob: document.querySelector('#joystick-knob').style.transform, cmds: [...window.__cmds], t: s.world.time }; });

    await page.evaluate(async () => {
      await window.__starfall.start({ heroId: 'fighter', seed: 1122 });
      const w = window.__starfall.world, original = w.command.bind(w); window.__cmds = [];
      // Keep the held-stick, full-range flash on the open mid lane.
      Object.assign(w.player, { x: -8, y: 8 });
      w.command = c => {
        const { x, y } = w.player;
        const r = original(c);
        if (c.type === 'flash' && r.ok) window.__jump = { x: w.player.x - x, y: w.player.y - y };
        window.__cmds.push(`${c.type}${c.slot ?? ''}:${r.ok ? 'ok' : 'no'}`);
        return r;
      };
    });
    await page.locator('#match-loading').waitFor({ state: 'hidden', timeout: 7000 });
    // touch-action must be none on every touch control so the browser never steals the gesture
    const actions = await page.evaluate(() => ['#joystick', '#flash', '#heal', '#recall', '#attack-button', '.sk-skill[data-skill="0"]', '#battlefield', '#minimap'].map(s => getComputedStyle(document.querySelector(s)).touchAction));
    assert.deepEqual([...new Set(actions)], ['none']);

    // 1. finger A holds the joystick towards the lane (up-right on screen)
    const stick = await centre('#joystick'), A = 11, B = 12, before = await state();
    await down(A, stick); await move(A, { x: stick.x + 34, y: stick.y - 34 });
    await waitSim(.7);
    const held = await state();
    assert.notEqual(held.stick, null, 'joystick owns a pointer');
    assert.ok(held.vec.x > .5 && held.vec.y < -.5, `joystick vector ${JSON.stringify(held.vec)}`);
    assert.ok(held.x - before.x > .8 && before.y - held.y > .8, `hero moved with the stick: ${JSON.stringify([before.x, before.y, held.x, held.y])}`);
    assert.match(held.knob, /translate\((?!0(\.0)?px,0(\.0)?px)/, 'knob is offset');

    // 2. finger B taps Flash while A is still down: it must fire at once, along the held direction
    await tap(B, await centre('#flash'));
    const flashed = await state();
    assert.ok(flashed.flash > 100, `flash went on cooldown (${flashed.flash})`);
    assert.ok(flashed.cmds.includes('flash:ok'));
    const jump = await page.evaluate(() => window.__jump);
    assert.ok(Math.abs(Math.hypot(jump.x, jump.y) - 5) < 1e-8, 'flash travels its full range');
    assert.ok(jump.x > 0 && jump.y < 0, 'flash followed the joystick direction');
    assert.equal(flashed.stick, held.stick, 'joystick kept its pointer during the tap');
    await waitSim(.4);
    const afterFlash = await state();
    assert.ok(afterFlash.x - flashed.x > .4, 'hero keeps walking after the tap');
    assert.ok(afterFlash.vec.x > .5, 'joystick vector intact');

    // 3. heal, skill Q and recall, each with the second finger, joystick still held
    await tap(B, await centre('#heal'));
    const healed = await state(); assert.ok(healed.heal > 50, 'heal fired'); assert.ok(healed.cmds.includes('heal:ok'));
    await tap(B, await centre('.sk-skill[data-skill="0"]'));
    const cast = await state(); assert.ok(cast.cd[0] > 1, `Q went on cooldown (${cast.cd[0]})`); assert.ok(cast.mp < healed.mp + 5 && cast.cmds.includes('cast0:ok'));
    await tap(B, await centre('#recall'));
    const recalled = await state(); assert.ok(recalled.cmds.includes('recall:ok'), 'recall command reached the sim');
    assert.equal(recalled.stick, held.stick);

    // 4. buttons on cooldown / locked do nothing, and never disturb the joystick
    const count = recalled.cmds.filter(c => c === 'flash:ok').length;
    await tap(B, await centre('#flash')); await tap(B, await centre('.sk-skill[data-skill="0"]')); await tap(B, await centre('.sk-skill[data-skill="2"]'));
    await waitSim(.3);
    const blocked = await state();
    assert.equal(blocked.cmds.filter(c => c === 'flash:ok').length, count, 'flash on cooldown did not fire again');
    assert.equal(blocked.cmds.filter(c => c === 'cast0:ok').length, 1, 'Q on cooldown did not fire again');
    assert.ok(!blocked.cmds.some(c => c.startsWith('cast2:ok')), 'locked ultimate did not fire');
    assert.equal(blocked.stick, held.stick); assert.ok(blocked.vec.x > .5 && blocked.x > recalled.x, 'still moving');

    // 5. two extra fingers at once (attack held + another tap) while the joystick stays down
    const attack = await centre('#attack-button'); await down(B, attack); await tap(13, await centre('#heal')); await up(B);
    assert.equal((await state()).stick, held.stick, 'joystick survived three simultaneous touches');

    // 6. releasing finger A recentres the stick and stops the hero
    await up(A); await waitSim(.15);
    const released = await state(); await waitSim(.4); const still = await state();
    assert.equal(released.stick, null); assert.deepEqual(released.vec, { x: 0, y: 0 }); assert.deepEqual(released.input, { x: 0, y: 0 });
    assert.match(released.knob, /translate\(0(\.0)?px,\s*0(\.0)?px\)/);
    assert.ok(Math.hypot(still.x - released.x, still.y - released.y) < .05, 'hero stopped');

    // 7. pointercancel releases too; a button finger lifting first must not reset a later joystick finger
    await down(21, await centre('#attack-button')); await down(22, stick); await move(22, { x: stick.x - 30, y: stick.y });
    await up(21); await waitSim(.12);
    const second = await state(); assert.notEqual(second.stick, null); assert.ok(second.vec.x < -.5, 'joystick unaffected by the other finger lifting');
    active.clear(); await send('touchCancel', []); await waitSim(.12);
    const cancelled = await state(); assert.equal(cancelled.stick, null); assert.deepEqual(cancelled.vec, { x: 0, y: 0 });

    assert.deepEqual(errors, [], 'no page errors');
    await context.close();
  } finally { await browser.close(); await server.close(); }
});

test('orientation hot zones and three-finger skill cancellation preserve movement', async t => {
  const { browser, skip } = await launch();
  if (skip) return t.skip(skip);
  const server = await serveDist();
  try {
    for (const [width, height] of [[844, 390], [390, 844]]) {
      const portrait = height > width;
      const { context, page, errors } = await openGame(browser, server.url, { width, height, touch: true, query: '?renderer=2d' });
      await startFrozen(page, {
        beforeAdvance: () => page.waitForFunction(() => document.querySelector('#match-loading').hidden,
          null, { polling: 50, timeout: 7000 })
      });
      await page.evaluate(() => {
        const w = window.__starfall.world;
        const command = w.command.bind(w);
        window.__touchCommands = [];
        w.command = cmd => { window.__touchCommands.push(cmd.type); return command(cmd); };
      });
      const { down, move, up } = await touchPointers(context, page);
      const stick = () => page.evaluate(() => {
        const { pointerId, vector } = window.__starfall.joystick;
        return { pointerId, vector };
      });
      const touches = () => page.evaluate(() => window.__touchCommands);
      const onField = async ({ x, y }) => assert.equal(
        await page.evaluate(([x, y]) => document.elementFromPoint(x, y).id, [x, y]), 'battlefield');
      const low = { x: width * .53, y: height * .60 };
      const high = { x: width * .40, y: height * .36 };
      const outside = portrait ? high : low;
      const origin = portrait ? low : high;

      await onField(outside);
      await down(1, outside);
      assert.equal((await stick()).pointerId, null);
      await up(1);
      await page.evaluate(() => { window.__touchCommands.length = 0; });
      await onField(origin);
      await down(2, origin);
      const held = await stick();
      assert.notEqual(held.pointerId, null);
      assert.deepEqual(held.vector, { x: 0, y: 0 });
      await move(2, { x: origin.x + 45, y: origin.y - 45 });
      const moving = await stick();
      assert.ok(moving.vector.x > .5 && moving.vector.y < -.5);

      const q = page.locator('.sk-skill[data-skill="0"]');
      const bounds = await q.boundingBox();
      const skill = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
      const disc = page.locator('#aim-cancel');
      await down(3, skill);
      await move(3, { x: skill.x - 24, y: skill.y });
      // CDP touchMove can return before the renderer dispatches pointermove.
      await disc.waitFor({ state: 'visible', timeout: 3000 });
      assert.ok(await disc.isVisible());
      const circle = await disc.boundingBox();
      const centre = { x: circle.x + circle.width / 2, y: circle.y + circle.height / 2 };
      await onField(centre);
      await down(4, centre);
      assert.ok(await disc.isHidden());
      await up(4);
      await up(3);
      assert.deepEqual(await stick(), moving);
      assert.deepEqual(await touches(), []);

      await down(5, skill);
      await move(5, { x: skill.x - 24, y: skill.y });
      await disc.waitFor({ state: 'visible', timeout: 3000 });
      assert.ok(await disc.isVisible());
      // Left of the printed circle, inside its enlarged touch radius.
      await move(5, { x: centre.x - circle.width * .55, y: centre.y });
      await up(5);
      assert.ok(await disc.isHidden());
      assert.deepEqual(await touches(), []);

      await down(6, skill);
      await move(6, { x: skill.x - 24, y: skill.y });
      await up(6);
      assert.deepEqual(await touches(), ['cast']);
      assert.deepEqual(await stick(), moving);
      await up(2);
      assert.deepEqual(await stick(), { pointerId: null, vector: { x: 0, y: 0 } });
      assert.deepEqual(errors, []);
      await context.close();
    }
  } finally { await browser.close(); await server.close(); }
});

test('HUD hit targets, live record and central play area in both orientations', async t => {
  const {browser, skip} = await launch();
  if (skip) return t.skip(skip);
  const server = await serveDist();
  try {
    for (const [width,height] of [[390,844],[844,390],[1280,720]]) {
      const {page,context} = await openGame(browser,server.url,{width,height,touch:true,query:'?renderer=2d'});
      await page.locator('#tutorial-toggle').check();
      await page.evaluate(() => Object.defineProperty(document,'fullscreenEnabled',{configurable:true,value:false}));
      await page.locator('#start').click();
      await page.locator('#enter-match').click();
      await page.locator('#tutorial').waitFor();
      const bounds = await page.evaluate(() => {
        const ids = ['#minimap','#scorebar','#wave-time','#kda','#cs','#gold-chip','#pause-button','#fullscreen-button','#scoreboard-button','#tutorial','#objective','#hero-card','#joystick','#flash','#heal','#recall','.sk-q','.sk-e','.sk-r','#attack-button'];
        const els = ids.map(id => document.querySelector(id));
        const cluster = document.querySelector('#skill-controls');
        return els.map((el,i) => {
          const r = el.getBoundingClientRect().toJSON();
          return {
            id: ids[i], ...r,
            cx: r.left + r.width / 2, cy: r.top + r.height / 2,
            isSkill: !!(cluster && cluster.contains(el) && el.classList.contains('sk')),
            ancestor: els.findIndex((o,j) => j !== i && o.contains(el))
          };
        });
      });
      for (const [i,a] of bounds.entries()) {
        assert.ok(a.width > 0 && a.left >= 0 && a.top >= 0 && a.right <= width && a.bottom <= height, a.id);
        for (const [j,b] of bounds.entries()) {
          if (j <= i) continue;
          if (a.ancestor === j || b.ancestor === i) continue; // nested label (e.g. #wave-time under #scorebar) is intentional, not a collision
          if (a.isSkill && b.isSkill) {
            assert.ok(Math.hypot(a.cx - b.cx, a.cy - b.cy) >= (a.width + b.width) / 2 - 1, a.id + ' circle overlaps ' + b.id);
          } else {
            assert.ok(a.right <= b.left+1 || b.right <= a.left+1 || a.bottom <= b.top+1 || b.bottom <= a.top+1, a.id+' overlaps '+b.id);
          }
        }
      }
      assert.equal(await page.locator('#card-gold,.hc-gold').count(),0);
      // Tap the bottom-right padding below the equipment, not an equipment slot.
      const card = bounds.find(r => r.id === '#hero-card');
      const x = card.right-24, y = card.bottom-3;
      const hit = await page.evaluate(([x,y]) => document.elementFromPoint(x,y).closest('button,canvas,.hc-gold')?.id ?? null,[x,y]);
      assert.equal(hit,null);
      await page.touchscreen.tap(x,y);
      assert.equal(await page.locator('#overlay').isHidden(),true);
      await page.evaluate(() => {
        const w = window.__starfall.world;
        w._kill(w.entities.find(e => e.type === 'hero' && e.team !== w.player.team),w.player);
      });
      await page.waitForFunction(() => document.querySelector('#kda').textContent === '1/0/0');
      assert.equal(await page.locator('#cs').textContent(),'0');
      await context.close();
    }
  } finally { await browser.close(); await server.close(); }
});
