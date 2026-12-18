import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { bindKeyboardMouse, nearestAimTarget, pickEntityAt } from '../dist/controls.js';
import { bindPress, createJoystick } from '../dist/touch.js';
import { isAimCancelDrag } from '../dist/hud.js';
import { HEROES, World } from '../dist/sim.js';

const app = readFileSync(new URL('../dist/app.js', import.meta.url), 'utf8');
function section(start, end) {
  const a = app.indexOf(start), b = app.indexOf(end, a);
  assert.ok(a >= 0 && b > a, start);
  return app.slice(a, b);
}

const handlers = [
  section('function aimAt(', 'const moveRipples'),
  section('function issueAt(', '// Every control below owns'),
  section('const skillPresses=', "bindPress($('#flash')"),
  section("window.addEventListener('keydown',e=>{", 'const starCanvas')
].join('\n');

class InputEvent {
  constructor(type, init = {}) { Object.assign(this, { type, ...init }); }
  preventDefault() { this.defaultPrevented = true; }
  stopImmediatePropagation() { this.stopped = true; }
}

function element(parent, id = '') {
  const listeners = [];
  const captured = new Set(), classes = new Set();
  return {
    id, hidden: true, dataset: {}, style: {}, children: [], focus() {},
    classList: {
      add: name => classes.add(name), remove: name => classes.delete(name),
      toggle: (name, on) => on ? classes.add(name) : classes.delete(name)
    },
    closest(selector) {
      return selector.split(',').some(s => s.trim() === '#' + id || this.matches(s.trim())) ? this : null;
    },
    matches(selector) { return selector.startsWith('.sk-skill') && this.dataset.skill !== undefined; },
    appendChild(child) { this.children.push(child); child.parentNode = this; },
    remove() {
      if (!this.parentNode) return;
      const siblings = this.parentNode.children;
      siblings.splice(siblings.indexOf(this), 1);
      this.parentNode = null;
    },
    getBoundingClientRect: () => ({ left: 10, top: 20, width: 1280, height: 720 }),
    setPointerCapture: pointerId => captured.add(pointerId),
    hasPointerCapture: pointerId => captured.has(pointerId),
    releasePointerCapture: pointerId => captured.delete(pointerId),
    addEventListener(type, fn, capture = false) { listeners.push({ type, fn, capture: capture === true || !!capture?.capture }); },
    dispatchEvent(event) {
      event.target = this;
      const run = (target, capture) => {
        for (const listener of target.listeners) {
          if (event.stopped) break;
          if (listener.type === event.type && listener.capture === capture) listener.fn(event);
        }
      };
      if (parent) run(parent, true);
      run(this, true);
      run(this, false);
      if (parent && event.bubbles) run(parent, false);
    },
    listeners
  };
}

function setup(heroId = 'mage') {
  const window = element(), document = element(), canvas = element(window, 'battlefield');
  const overlay = element(window, 'overlay'), joystick = element(window, 'joystick');
  const toast = element(window, 'toast'), disc = element(window, 'aim-cancel');
  const attack = element(window, 'attack-button');
  const skills = ['0', '1', '2'].map(slot => {
    const button = element(window);
    button.dataset.skill = slot;
    return button;
  });
  Object.assign(document, { hidden: false, defaultView: window, createElement: () => element() });
  document.getElementById = id => ({ battlefield: canvas, overlay, joystick, toast, 'aim-cancel': disc })[id];
  for (const el of [canvas, joystick, ...skills]) el.ownerDocument = document;
  joystick.getBoundingClientRect = () => ({ left: 20, top: 540, width: 100, height: 100 });
  disc.getBoundingClientRect = () => state.aimDragging
    ? { left: 800, top: 480, width: 42, height: 42 } : { width: 0, height: 0 };
  const timers = new Map(), notices = new Map();
  let nextTimer = 0;
  Object.assign(window, {
    document, KeyboardEvent: InputEvent, PointerEvent: InputEvent,
    setInterval(fn, ms) { const id = ++nextTimer; timers.set(id, { fn, ms }); return id; },
    clearInterval(id) { timers.delete(id); },
    setTimeout(fn, ms) { const id = ++nextTimer; notices.set(id, { fn, ms }); return id; },
    clearTimeout(id) { notices.delete(id); }
  });
  const world = new World({ heroId, seed: 1122, noBots: true }), calls = [];
  const renderer = {
    scale: 30,
    screenToWorld: (x, y) => ({ x: x / 10 - 60, y: y / 10 - 36 }),
    worldToScreen: (x, y) => ({ x: (x + 60) * 10, y: (y + 36) * 10 })
  };
  const command = world.command.bind(world);
  world.command = order => { calls.push({ ...order }); return command(order); };
  const state = {
    window, document, world, canvas, renderer, pickEntityAt, nearestAimTarget, screen: 'battle',
    lastFrame: 0, accumulator: 0, performance: { now: () => 0 },
    audio: { syncAreaSounds() {}, unlock() {} }, joystick: null, joystickVector: { x: 0, y: 0 },
    bindPress, isAimCancelDrag, $$: () => skills, $: () => attack, syncAimCancel() {}, aimDragging: false,
    aimSlot: null, aimCancel: false, flashAim: false, autoAttackHeld: false,
    modalType: null, heldScoreboard: false, scoreboardPinned: false, pointer: { x: 0, y: 0 }, pointerSeen: false,
    pressed: new Set(), lastPointerType: 'mouse',
    getHero: id => HEROES.find(h => h.id === id), command: order => world.command(order),
    notify() {}, advanceTutorial() {}, showMoveRipple() {},
    battleState: () => ({ inputBlocked: !world.player.alive || world.paused || !!world.winner }),
    openSettings() { state.modalType = 'settings'; overlay.hidden = false; },
    openScoreboard({pinned=false}={}) { state.modalType = 'scoreboard'; state.scoreboardPinned = pinned; overlay.hidden = false; },
    closeModal() { state.modalType = null; state.heldScoreboard = false; state.scoreboardPinned = false; overlay.hidden = true; state.pressed.clear(); }
  };
  window.__starfall = {
    get screen() { return state.screen; }, world, renderer,
    get input() { return state.moveVector(); }
  };
  bindKeyboardMouse(window);
  runInNewContext(handlers, state);

  function key(type, code, key, options = {}, target = canvas) {
    const event = new InputEvent(type, { bubbles: true, code, key, ...options });
    target.dispatchEvent(event);
    return event;
  }
  function mouse(type, timeStamp, options = {}) {
    canvas.dispatchEvent(new InputEvent(type, {
      bubbles: true, pointerId: 1, pointerType: 'mouse', button: 2, buttons: 2,
      clientX: 860, clientY: 380, timeStamp, ...options
    }));
  }
  function touch(target, type, pointerId, clientX, clientY) {
    const event = new InputEvent(type, { bubbles: true, pointerId, pointerType: 'touch', button: 0, clientX, clientY });
    target.dispatchEvent(event);
    return event;
  }
  return { state, world, window, document, overlay, canvas, joystick, renderer, calls, timers, key, mouse,
    toast, notices, skills, attack, touch };
}

test('physical skill keys aim and cast once on release, including self skills', () => {
  const { state, world, renderer, calls, key, mouse } = setup('tank');
  mouse('pointermove', 0);
  key('keydown', 'KeyQ', 'a');
  key('keydown', 'KeyQ', 'a', { repeat: true });
  assert.equal(state.aimSlot, 0);
  assert.deepEqual(calls, []);
  key('keyup', 'KeyQ', 'a');
  key('keyup', 'KeyQ', 'a');
  assert.deepEqual(calls, [{ type: 'cast', slot: 0, ...renderer.screenToWorld(850, 360) }]);
  assert.equal(state.aimSlot, null);

  world.player.skillLevels[1] = 1;
  key('keydown', 'KeyE', 'e');
  assert.equal(calls.length, 1);
  key('keyup', 'KeyE', 'e');
  assert.equal(calls[1].slot, 1);
});

test('a physical key release does not clear another key that reports the same character', () => {
  const { state, key } = setup();
  key('keydown', 'KeyA', 'q');
  key('keydown', 'KeyZ', 'a');
  key('keyup', 'KeyZ', 'a');
  assert.equal(state.moveVector().x, -1);
  key('keyup', 'KeyA', 'q');
  assert.equal(state.moveVector().x, 0);
});

test('right click or Escape cancels aim, and pressing a second skill replaces the first', () => {
  const { state, world, calls, key, mouse, toast } = setup();
  world.player.skillLevels[1] = 1;
  key('keydown', 'KeyQ', 'q');
  mouse('pointerdown', 0);
  mouse('pointermove', 100);
  key('keyup', 'KeyQ', 'q');
  key('keydown', 'KeyQ', 'q');
  key('keydown', 'Escape', 'Escape');
  key('keyup', 'KeyQ', 'q');
  assert.deepEqual(calls, []);
  assert.equal(state.modalType, null);
  key('keydown', 'KeyQ', 'q');
  key('keydown', 'KeyE', 'e');
  key('keyup', 'KeyQ', 'q');
  assert.equal(state.aimSlot, 1);
  assert.match(toast.children[0].textContent, /E 已替换 Q/);
  key('keyup', 'KeyE', 'e');
  assert.deepEqual(calls.map(o => o.slot), [1]);
});

test('R casts on release and a click while held still confirms an aimed skill once', () => {
  const { state, world, calls, key, mouse } = setup();
  world.player.skillLevels[2] = 1;
  key('keydown', 'KeyR', 'r');
  assert.equal(state.aimSlot, 2);
  assert.deepEqual(calls, []);
  key('keyup', 'KeyR', 'r');
  assert.deepEqual(calls.map(o => o.slot), [2]);
  world.player.cooldowns[2] = 0;
  key('keydown', 'KeyR', 'r');
  mouse('pointerdown', 0, { button: 0, buttons: 1 });
  key('keyup', 'KeyR', 'r');
  assert.deepEqual(calls.map(o => o.slot), [2, 2]);
});

test('F/G/B keep their actions; modifiers, editable focus and repeats do not fire shortcuts', () => {
  const { window, calls, key } = setup();
  const editor = element(window);
  editor.closest = () => editor;
  for (const [code, value, modifier] of [['KeyF', 'f', 'ctrlKey'], ['KeyG', 'g', 'metaKey'], ['KeyB', 'b', 'altKey']]) {
    assert.equal(key('keydown', code, value, { [modifier]: true }).defaultPrevented, undefined);
    key('keydown', code, value, {}, editor);
    key('keydown', code, value, { repeat: true });
  }
  assert.deepEqual(calls, []);
  for (const [code, value] of [['KeyF', 'f'], ['KeyG', 'g'], ['KeyB', 'b']]) key('keydown', code, value);
  assert.deepEqual(calls.map(o => o.type), ['flash', 'heal', 'recall']);
});

for (const end of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  test('right drag sends at most one move per 90 ms until ' + end, () => {
    const { canvas, world, renderer, calls, mouse } = setup();
    mouse('pointerdown', 100, { clientX: 820 });
    assert.equal(canvas.hasPointerCapture(1), true);
    mouse('pointermove', 189);
    mouse('pointermove', 190);
    mouse('pointermove', 280, { pointerId: 2 });
    mouse('pointermove', 280, { clientX: 900 });
    mouse(end, 290);
    mouse('pointermove', 380);
    assert.equal(canvas.hasPointerCapture(1), false);
    assert.deepEqual(calls, [820, 860, 900].map(x => ({ type: 'move', ...renderer.screenToWorld(x - 10, 360) })));

    const enemy = world.entities.find(unit => unit.type === 'hero' && unit.team === 'red');
    Object.assign(enemy, { x: -10, y: 5 });
    enemy.visibleTo.blue = true;
    const body = renderer.worldToScreen(enemy.x, enemy.y);
    mouse('pointerdown', 500, { clientX: body.x + 10, clientY: body.y + 20 - 32 });
    mouse('pointermove', 600);
    assert.equal(canvas.hasPointerCapture(1), false);
    assert.deepEqual(calls.slice(3), [{ type: 'attack', targetId: enemy.id }]);
  });
}

test('Space and J share the hold timer and yield to direction and explicit orders', () => {
  const { state, world, calls, timers, key, mouse } = setup();
  const enemy = world.entities.find(unit => unit.type === 'hero' && unit.team === 'red');
  Object.assign(enemy, { x: world.player.x + 2, y: world.player.y });
  enemy.visibleTo.blue = true;
  world._buildGrid();
  key('keydown', 'KeyJ', 'j');
  assert.equal(world.player.targetId, enemy.id);
  key('keydown', 'Space', ' ');
  key('keydown', 'Space', ' ', { repeat: true });
  key('keyup', 'KeyJ', 'j');
  assert.equal(timers.size, 1);
  const [{ fn, ms }] = timers.values();
  assert.equal(ms, 150);
  fn();
  key('keydown', 'KeyW', 'z');
  key('keydown', 'ArrowUp', 'ArrowUp');
  key('keyup', 'KeyW', 'z');
  assert.equal(state.moveVector().y, -1);
  fn();
  key('keyup', 'ArrowUp', 'ArrowUp');
  assert.equal(state.moveVector().y, 0);
  fn();
  mouse('pointerdown', 100);
  fn();
  assert.ok(world.player.moveTarget);
  assert.equal(world.player._attackOrder, false);
  assert.deepEqual(calls.map(o => o.type), ['attack', 'attack', 'attack', 'attack', 'move']);
  key('keyup', 'Space', ' ');
  assert.equal(timers.size, 0);
  key('keydown', 'KeyJ', 'j');
  assert.equal(world.player.targetId, enemy.id);
});

test('releasing directional movement stops that motion without clearing a new click destination', () => {
  const { state, world, key, mouse } = setup();
  const tick = () => {
    world.input = state.moveVector();
    world.step(1 / 30);
  };
  key('keydown', 'KeyD', 'd');
  tick();
  const x = world.player.x;
  key('keyup', 'KeyD', 'd');
  tick();
  assert.equal(world.player.x, x);

  mouse('pointerdown', 100);
  mouse('pointerup', 110);
  tick();
  assert.ok(world.player.moveTarget);
  assert.equal(world.input.x, 0);
});

for (const event of ['blur', 'visibilitychange']) {
  test(event + ' clears input, capture, queued key release and the held scoreboard', () => {
    const { state, world, window, document, canvas, joystick, calls, timers, key, mouse } = setup();
    const loseFocus = () => {
      if (event === 'blur') window.dispatchEvent(new InputEvent(event));
      else {
        document.hidden = true;
        document.dispatchEvent(new InputEvent(event));
        document.hidden = false;
      }
    };
    let canceled = 0;
    joystick.addEventListener('pointercancel', () => canceled++);
    mouse('pointerdown', 0);
    key('keydown', 'Space', ' ');
    key('keydown', 'KeyW', 'w');
    key('keydown', 'KeyQ', 'q');
    joystick.dispatchEvent(new InputEvent('pointerdown', { bubbles: true, pointerId: 3 }));
    world.input = { x: 0, y: -1 };
    assert.equal(canvas.hasPointerCapture(1), true);
    loseFocus();
    key('keyup', 'KeyQ', 'q');
    mouse('pointermove', 100);
    assert.equal(state.aimSlot, null);
    assert.equal(state.modalType, null);
    assert.equal(state.pressed.size, 0);
    assert.deepEqual({ ...world.input }, { x: 0, y: 0 });
    assert.equal(timers.size, 0);
    assert.equal(canvas.hasPointerCapture(1), false);
    assert.equal(canceled, 1);
    assert.deepEqual(calls.map(o => o.type), ['move', 'attack']);

    key('keydown', 'Tab', 'Tab');
    assert.equal(state.modalType, 'scoreboard');
    loseFocus();
    assert.equal(state.modalType, null);
  });
}

test('a dragged skill owns the aim across devices and the conflict notice clears', () => {
  const { state, world, skills, mouse, touch, key, calls, toast, notices } = setup();
  world.player.skillLevels[1] = 1;
  const [q, e] = skills;
  touch(q, 'pointerdown', 2, 900, 600);
  touch(q, 'pointermove', 2, 936, 600);
  assert.equal(state.aimSlot, 0);
  const aim = { ...state.pointer };

  key('keydown', 'KeyE', 'e');
  key('keydown', 'KeyE', 'e', { repeat: true });
  key('keyup', 'KeyE', 'e');
  touch(e, 'pointerdown', 3, 950, 600);
  touch(e, 'pointerup', 3, 950, 600);
  mouse('pointermove', 50);
  mouse('pointerdown', 60, { button: 0, buttons: 1 });
  assert.equal(state.aimSlot, 0);
  assert.deepEqual({ ...state.pointer }, aim);
  assert.equal(toast.children.length, 1);
  assert.match(toast.children[0].textContent, /按键冲突.*E/);
  assert.deepEqual(calls, []);

  touch(q, 'pointerup', 2, 901, 600);
  assert.deepEqual(calls, [{ type: 'cast', slot: 0, ...aim }]);
  const [{ fn, ms }] = notices.values();
  assert.equal(ms, 2200);
  fn();
  assert.equal(toast.children.length, 0);
});

test('keyboard aim refuses a skill touch and lets a separate touch acquire the stick', () => {
  const { state, skills, canvas, joystick, key, touch, mouse, calls, toast } = setup();
  state.joystick = createJoystick(joystick, element(), { onVector: v => { state.joystickVector = v; } });
  key('keydown', 'KeyQ', 'q');
  assert.ok(touch(skills[1], 'pointerdown', 2, 950, 620).stopped);
  touch(skills[1], 'pointerup', 2, 950, 620);
  assert.ok(touch(canvas, 'pointerdown', 3, 250, 520).stopped);
  touch(joystick, 'pointermove', 3, 284, 520);
  assert.deepEqual(state.joystick.vector, { x: 1, y: 0 });
  assert.ok(touch(canvas, 'pointerdown', 4, 900, 520).stopped);
  assert.equal(state.aimSlot, 0);
  assert.match(toast.children[0].textContent, /按键冲突/);
  assert.deepEqual(calls, []);
  mouse('pointermove', 100);
  key('keyup', 'KeyQ', 'q');
  assert.deepEqual(calls.map(o => [o.type, o.slot]), [['cast', 0]]);
  assert.equal(state.joystick.pointerId, 3);
  touch(joystick, 'pointerup', 3, 284, 520);
  assert.deepEqual(state.joystick.vector, { x: 0, y: 0 });
});

for (const cancel of ['Escape', 'right click', 'blur', 'pointercancel', 'lostpointercapture', 'shop']) {
  test(cancel + ' cancels a dragged skill without a cast on later release', () => {
    const { state, skills, window, key, mouse, touch, calls } = setup();
    const [q] = skills;
    touch(q, 'pointerdown', 2, 910, 620);
    touch(q, 'pointermove', 2, 945, 620);
    assert.equal(state.aimSlot, 0);
    if (cancel === 'Escape') key('keydown', 'Escape', 'Escape');
    else if (cancel === 'right click') mouse('pointerdown', 100);
    else if (cancel === 'blur') window.dispatchEvent(new InputEvent('blur'));
    else if (cancel === 'shop') element(window, 'shop-bag').dispatchEvent(new InputEvent('click', { bubbles: true }));
    else touch(q, cancel, 2, 945, 620);
    touch(q, 'pointerup', 2, 945, 620);
    assert.equal(state.aimSlot, null);
    assert.equal(state.modalType, null);
    assert.equal(q.hasPointerCapture(2), false);
    assert.deepEqual(calls, []);
    key('keydown', 'KeyQ', 'q');
    key('keyup', 'KeyQ', 'q');
    assert.equal(calls.length, 1);
  });
}

test('a third finger cancels a dragged skill without recentering the held stick', () => {
  const { state, skills, canvas, joystick, touch, calls } = setup();
  state.joystick = createJoystick(joystick, element(), { onVector: v => { state.joystickVector = v; } });
  touch(canvas, 'pointerdown', 1, 250, 520);
  touch(joystick, 'pointermove', 1, 284, 520);
  touch(skills[0], 'pointerdown', 2, 910, 620);
  touch(skills[0], 'pointermove', 2, 945, 620);
  // Slightly outside the visible cancel circle, inside the r122 touch hit area.
  touch(canvas, 'pointerdown', 3, 845, 501);
  touch(skills[0], 'pointerup', 2, 945, 620);
  assert.equal(state.aimSlot, null);
  assert.deepEqual(calls, []);
  assert.equal(state.joystick.pointerId, 1);
  assert.deepEqual(state.joystick.vector, { x: 1, y: 0 });
  touch(joystick, 'pointercancel', 1, 284, 520);
  assert.deepEqual(state.joystick.vector, { x: 0, y: 0 });
});

test('a skill press cannot release into a replacement match', () => {
  const { state, skills, window, touch, calls } = setup();
  touch(skills[0], 'pointerdown', 2, 910, 620);
  touch(skills[0], 'pointermove', 2, 945, 620);
  window.__starfall.world = new World({ heroId: 'tank', seed: 1123, noBots: true });
  touch(skills[0], 'pointerup', 2, 945, 620);
  assert.equal(state.aimSlot, null);
  assert.deepEqual(calls, []);
});

test('starting a skill cancels the prior HUD attack hold so it cannot clear the aim', () => {
  const { state, skills, attack, touch, calls } = setup();
  touch(attack, 'pointerdown', 1, 950, 620);
  assert.equal(state.autoAttackHeld, true);
  touch(skills[0], 'pointerdown', 2, 910, 620);
  touch(skills[0], 'pointermove', 2, 945, 620);
  assert.equal(attack.hasPointerCapture(1), false);
  assert.equal(state.autoAttackHeld, false);
  assert.equal(state.aimSlot, 0);
  touch(skills[0], 'pointerup', 2, 945, 620);
  assert.deepEqual(calls.map(order => order.type), ['attack', 'cast']);
});

test('red-side held keys, joystick, flash and touch aim resolve once into canonical world axes', () => {
  const { state,world,renderer,key,skills,touch }=setup('tank');
  renderer.viewSign=-1;
  key('keydown','KeyD','d');
  key('keydown','KeyW','w');
  let v=state.moveVector();
  assert.ok(v.x<-.7&&v.y>.7);
  const flash=state.flashTarget();
  assert.ok(flash.x<world.player.x-4&&flash.y>world.player.y+4);
  key('keyup','KeyD','d');
  key('keyup','KeyW','w');
  state.joystickVector={x:.75,y:-.6};
  v=state.moveVector();
  assert.deepEqual({...v},{x:-.75,y:.6});
  touch(skills[0],'pointerdown',5,900,600);
  touch(skills[0],'pointermove',5,936,574);
  assert.ok(state.pointer.x<world.player.x&&state.pointer.y>world.player.y);
});
