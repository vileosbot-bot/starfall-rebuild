import { cancelSkillPress, hasSkillPress, inStickZone, skillTap } from './touch.js';
import { HEROES } from './sim.js';

/** Pick the visible rendered body, including its elevation above the ground. */
export function pickEntityAt(entities, renderer, sx, sy, team='blue') {
  let chosen=null,best=Infinity;
  for(const e of entities){
    if(!e.alive||e.team===team||e.visibleTo?.[team]===false||(e.invisibleTimer||0)>0)continue;
    const p=renderer.worldToScreen(e.x,e.y),scale=renderer.scale||30;
    const tall={hero:2.5,minion:1.3,tower:4.0,core:5.2,monster:2.6}[e.type]||1.5;
    const height=Math.max(20,tall*scale),halfWidth=Math.max(15,(e.radius||.5)*scale*1.35);
    const dx=(sx-p.x)/halfWidth,dy=(sy-(p.y-height*.43))/(height*.63);
    const score=Math.hypot(dx,dy);
    if(score<=1&&score<best){best=score;chosen=e;}
  }
  return chosen;
}

export function nearestAimTarget(entities, player, maxRange=14){
  let target=null,distance=maxRange;
  for(const e of entities){
    if(!e.alive||e.team===player.team||e.visibleTo?.[player.team]===false||(e.invisibleTimer||0)>0||!['hero','minion','monster'].includes(e.type))continue;
    const d=Math.hypot(e.x-player.x,e.y-player.y);
    if(d<distance){distance=d;target=e;}
  }
  return target;
}

// The app samples world.input once per frame. Its live input getter reads the same
// key set and stick immediately, including a key pressed or released this frame.
export function movementAim(world, slot, x, y, range) {
  const player = world.player;
  const app = globalThis.window?.__starfall;
  const live = !world._coopAim && app?.world === world;
  const press = !world._coopAim && skillTap?.slot === slot ? skillTap : null;
  // Online controls already resolved their own cursor. Never read another seat's UI.
  if (world._coopAim && Number.isFinite(x) && Number.isFinite(y)) return { x, y };
  // A skill drag supplies an explicit world target. Only taps inherit movement.
  if (press?.dragged && Number.isFinite(x) && Number.isFinite(y)) return { x, y };
  const held = press ?? (live ? app.input : world.input);
  const length = Math.hypot(held.x, held.y);
  if (length > 0) {
    if (player.heroId === 'assassin' && slot === 2) {
      // This finisher needs a hero. Never acquire one behind the escape direction.
      let target = null, bestDistance = Infinity;
      for (const e of world.entities) {
        if (e.type !== 'hero' || !world._validTarget(player, e)) continue;
        const dx = e.x - player.x, dy = e.y - player.y, distance = Math.hypot(dx, dy);
        const forward = (dx * held.x + dy * held.y) / length;
        const lateral = Math.abs(dx * held.y - dy * held.x) / length;
        if (forward > 0 && lateral <= e.radius && distance <= range + e.radius && distance < bestDistance) {
          target = e; bestDistance = distance;
        }
      }
      return target || null;
    }
    return { x: player.x + range * held.x / length, y: player.y + range * held.y / length };
  }
  // A quick flash has no targeting phase. Its UI coordinates may be a stale cursor.
  const event = live && globalThis.window.event;
  const quickCast = (press && !press.dragged) || (event && (slot === 'flash' || event.type === 'keydown' || event.type === 'click'));
  if (!quickCast && Number.isFinite(x) && Number.isFinite(y))
    return { x, y };
  const units = player.heroId === 'assassin' && slot === 2
    ? world.entities.filter(e => e.type === 'hero' && world._validTarget(player, e)) : world.entities;
  return nearestAimTarget(units, player) || {
    x: player.x + range * Math.cos(player.facing), y: player.y + range * Math.sin(player.facing)
  };
}

// Signed ground-Y offset for a viewport-local pointer (CSS pixels, down positive).
// Unit output by default. The camera supplies its world-space limit and reach state.
export function pointerPan(pointerY, height, { reach = false, maxOffset = 1 } = {}) {
  if (reach || !Number.isFinite(pointerY) || !Number.isFinite(height) || height <= 0 ||
      !Number.isFinite(maxOffset) || maxOffset <= 0) return 0;
  const y = 2 * (pointerY / height) - 1;
  const t = Math.min(1, Math.abs(y));
  return Math.sign(y) * maxOffset * t * t * (3 - 2 * t);
}

// Inject the minimap projection so the input module stays independent of the minimap UI.
// Call on minimap pointerdown before claiming the pointer for camera peek.
export function minimapMoveCommand(event, rect, miniToMap) {
  if (event.button !== 2 || event.pointerType !== 'mouse') return null;
  const { left, top, width, height } = rect;
  if (![left, top, width, height, event.clientX, event.clientY].every(Number.isFinite) ||
      width <= 0 || height <= 0) return null;
  const u = (event.clientX - left) / width, v = (event.clientY - top) / height;
  if (u < 0 || u > 1 || v < 0 || v > 1) return null;
  const { x, y } = miniToMap(u, v, 1);
  return { type: 'move', x, y };
}

const MOVE_KEYS = new Set(['w', 'a', 's', 'd', 'arrowup', 'arrowleft', 'arrowdown', 'arrowright']);
const SKILL_KEYS = ['q', 'e', 'r'];
const ATTACK_KEYS = new Set([' ', 'j']);
const BATTLE_KEYS = new Set([...MOVE_KEYS, ...SKILL_KEYS, ...ATTACK_KEYS, 'f', 'g', 'b', 'p', 'c', 'tab', 'escape']);
const RIGHT_MOVE_MS = 90;
const ATTACK_REPEAT_MS = 150;

function battleKey(event) {
  const { code, key } = event;
  if (code === 'Space') return ' ';
  if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase();
  return (code?.startsWith('Arrow') ? code : key || '').toLowerCase();
}

export function bindKeyboardMouse(view) {
  const doc = view.document;
  const heldAttacks = new Set();
  const hudPointers = new Map();
  const forwarded = new WeakSet();
  let aim = null, right = null, mouse = null, attackTimer = null;
  let pendingRight = null;
  let attackSuppressed = false;
  let conflictNotice = null, conflictTimer = null;

  const app = () => view.__starfall;
  const issue = (world, command) => app().coopTeam ? app().inputCommand(command) : world.command(command);
  const field = () => doc.getElementById('battlefield');
  const activeWorld = () => {
    const game = app(), world = game?.world;
    return game?.screen === 'battle' && world?.player?.alive && !world.paused && !world.winner ? world : null;
  };
  const blocked = () => doc.hidden || !activeWorld() || doc.getElementById('overlay')?.hidden === false;
  const point = (event, canvas) => {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  function warnConflict(message) {
    const toast = doc.getElementById('toast');
    if (!toast || conflictNotice?.parentNode === toast) return;
    const notice = doc.createElement('div');
    notice.className = 'toast-item is-warn';
    notice.textContent = message;
    toast.appendChild(notice);
    conflictNotice = notice;
    view.clearTimeout(conflictTimer);
    conflictTimer = view.setTimeout(() => notice.remove(), 2200);
  }

  // app.js owns aim rendering, sounds, tutorial actions and the modal stack.
  // Forward a tap to those existing handlers when an input gesture completes.
  function forward(target, event) {
    forwarded.add(event);
    target.dispatchEvent(event);
  }
  function keyEvent(type, key, target = field()) {
    forward(target, new view.KeyboardEvent(type, { key, bubbles: true, cancelable: true }));
  }
  function clickField(button, { clientX, clientY } = {}) {
    forward(field(), new view.PointerEvent('pointerdown', {
      button, clientX, clientY, pointerType: 'mouse', bubbles: true, cancelable: true
    }));
  }
  function endRight() {
    if (!right) return;
    const { canvas, id } = right;
    right = null;
    if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
  }
  function cancelAim() {
    if (!aim) return;
    const { world, self } = aim;
    aim = null;
    if (self || world !== app()?.world || world.paused || world.winner || app().screen !== 'battle' ||
        doc.getElementById('overlay')?.hidden === false) return;
    if (!doc.fullscreenElement) keyEvent('keydown', 'Escape');
    else if (activeWorld()) clickField(2, mouse);
  }
  function cancelHudPointer(pointerId, target) {
    forward(target, new view.PointerEvent('pointercancel', { pointerId, bubbles: true }));
  }
  function endHudAttack() {
    for (const [id, target] of hudPointers) {
      if (target.id === 'attack-button') cancelHudPointer(id, target);
    }
  }
  function suppressAttack() {
    if (heldAttacks.size) attackSuppressed = true;
  }
  function endAttack(key) {
    heldAttacks.delete(key);
    if (heldAttacks.size) return;
    view.clearInterval(attackTimer);
    attackTimer = null;
    attackSuppressed = false;
  }
  function repeatAttack(world) {
    if (!heldAttacks.size) return;
    if (world !== app()?.world || blocked()) {
      heldAttacks.clear();
      endAttack();
      return;
    }
    const { x, y } = app().input;
    if (!attackSuppressed && Math.hypot(x, y) <= .05) issue(world, { type: 'attack' });
  }
  function startAttack(key) {
    if (heldAttacks.has(key)) return;
    heldAttacks.add(key);
    const { world, input } = app();
    if (Math.hypot(input.x, input.y) <= .05) {
      if (aim || hasSkillPress(doc)) issue(world, { type: 'attack' });
      else {
        keyEvent('keydown', ' ');
        keyEvent('keyup', ' ');
      }
    }
    view.clearInterval(attackTimer);
    attackTimer = view.setInterval(() => repeatAttack(world), ATTACK_REPEAT_MS);
    attackSuppressed = false;
  }

  view.addEventListener('keydown', event => {
    const game = app();
    if (forwarded.has(event) || game?.screen !== 'battle' || !game.world) return;
    const key = battleKey(event);
    const reported = event.key?.toLowerCase();
    if (!BATTLE_KEYS.has(key)) {
      if (BATTLE_KEYS.has(reported)) event.stopImmediatePropagation();
      return;
    }
    if (doc.hidden) {
      event.stopImmediatePropagation();
      return;
    }
    const consume = () => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    if (event.ctrlKey || event.metaKey || event.altKey ||
        event.target?.closest?.('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) {
      event.stopImmediatePropagation();
      return;
    }
    if (key === 'escape' && (aim || hasSkillPress(doc))) {
      consume();
      if (!event.repeat) {
        cancelAim();
        cancelSkillPress(doc, event);
      }
      return;
    }
    if (blocked()) return;
    if (ATTACK_KEYS.has(key)) {
      consume();
      if (!event.repeat) startAttack(key);
      return;
    }
    if (SKILL_KEYS.includes(key)) {
      consume();
      if (event.repeat || aim?.key === key) return;
      if (hasSkillPress(doc)) {
        warnConflict(`按键冲突 · ${key.toUpperCase()}：请先释放或取消当前技能`);
        return;
      }
      endHudAttack();
      const { world } = game, slot = SKILL_KEYS.indexOf(key);
      const { player } = world, skill = HEROES.find(hero => hero.id === player.heroId).skills[slot];
      const previousKey = aim?.key;
      cancelAim();
      const rank = player.skillLevels[slot];
      const ready = rank > 0 && player.cooldowns[slot] <= .05 &&
        player.mp >= (skill.manaCosts?.[rank - 1] ?? skill.mana);
      if (ready) aim = { key, world, self: skill.castType === 'self' };
      if (!aim?.self) keyEvent('keydown', key);
      if (previousKey) {
        const action = ready ? '已替换' : '已中断';
        warnConflict(`按键冲突 · ${key.toUpperCase()} ${action} ${previousKey.toUpperCase()}`);
      }
      return;
    }
    if ((key === 'p' || key === 'tab') && !event.repeat) {
      cancelAim();
      cancelSkillPress(doc, event);
      endRight();
      suppressAttack();
    }
    if (key !== reported) {
      consume();
      if (!event.repeat) keyEvent('keydown', key);
    }
  });

  view.addEventListener('keyup', event => {
    if (forwarded.has(event)) return;
    const key = battleKey(event);
    if (ATTACK_KEYS.has(key)) endAttack(key);
    const reported = event.key?.toLowerCase();
    if (key !== reported && app()?.screen === 'battle' && (MOVE_KEYS.has(key) || MOVE_KEYS.has(reported))) {
      event.stopImmediatePropagation();
      if (MOVE_KEYS.has(key)) keyEvent('keyup', key);
    }
    if (aim?.key !== key) return;
    const { self, world } = aim;
    if (world !== app()?.world || blocked()) {
      cancelAim();
      return;
    }
    aim = null;
    if (self || mouse?.world !== world) keyEvent('keydown', key);
    else clickField(0, mouse);
  });

  view.addEventListener('pointerdown', event => {
    if (forwarded.has(event)) return;
    const canvas = field();
    if (event.pointerType === 'mouse' && event.button === 2 &&
        (aim || hasSkillPress(doc)) && !blocked()) {
      event.preventDefault();
      event.stopImmediatePropagation();
      cancelAim();
      cancelSkillPress(doc, event);
      return;
    }
    if (event.target !== canvas) {
      const hud = event.target?.closest?.('.sk-skill[data-skill], #attack-button, #joystick, #minimap, #flash, #heal, #recall');
      if (hud && app()?.screen === 'battle') {
        const isSkill = hud.matches('.sk-skill');
        const primary = event.pointerType !== 'mouse' || event.button === 0;
        if (!blocked() && primary && ((isSkill && aim) ||
            ((isSkill || hud.id === 'attack-button') && hasSkillPress(doc)))) {
          event.preventDefault();
          event.stopImmediatePropagation();
          warnConflict('按键冲突 · 请先释放或取消当前技能');
          return;
        }
        if (primary && isSkill && !blocked()) endHudAttack();
        if (primary && hud.id === 'attack-button') cancelAim();
        if (hud.id === 'minimap' && event.button === 2) suppressAttack();
        hudPointers.set(event.pointerId, hud);
      }
      return;
    }
    if (blocked()) return;
    if (event.pointerType !== 'mouse') {
      // A field touch can still acquire the stick while keyboard aim is held.
      if (aim && !inStickZone(canvas, event)) event.stopImmediatePropagation();
      return;
    }
    if (hasSkillPress(doc)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (event.button !== 0 && event.button !== 2) {
      event.stopImmediatePropagation();
      return;
    }
    const { world, renderer } = app();
    mouse = { world, clientX: event.clientX, clientY: event.clientY };
    if (aim) {
      // The left click confirms once and disarms the key release.
      if (aim.self) {
        const key = aim.key;
        aim = null;
        event.preventDefault();
        event.stopImmediatePropagation();
        keyEvent('keydown', key);
      } else aim = null;
      return;
    }
    const { x, y } = point(event, canvas);
    const target = pickEntityAt(world.entities, renderer, x, y, world.player.team);
    if (target) suppressAttack();
    if (event.button === 2 && !target) pendingRight = { event, goal: world.player.moveTarget };
  }, true);

  view.addEventListener('pointerdown', event => {
    if (pendingRight?.event !== event) return;
    const { goal } = pendingRight;
    pendingRight = null;
    // The canvas may have consumed the right click to cancel a HUD aim.
    const game = app(), {world} = game;
    if (game.coopTeam ? !game.acceptedOnlineGroundClick(event)
      : !world.player.moveTarget || world.player.moveTarget === goal) return;
    suppressAttack();
    endRight();
    const canvas = field(), id = event.pointerId;
    right = { canvas, world, id, time: event.timeStamp };
    try { canvas.setPointerCapture(id); } catch {}
  });

  view.addEventListener('click', event => {
    if (blocked()) return;
    if (event.target?.closest?.('#pause-button, #scoreboard-button, #shop-bag, #gold-chip, #inventory button')) {
      cancelAim();
      cancelSkillPress(doc, event);
      return;
    }
    if (!aim || !event.target?.closest?.('.sk-skill[data-skill]')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    warnConflict('按键冲突 · 请先释放或取消当前技能');
  }, true);

  view.addEventListener('pointermove', event => {
    const canvas = field();
    if (event.target !== canvas || event.pointerType !== 'mouse' || app()?.screen !== 'battle') return;
    mouse = { world: app().world, clientX: event.clientX, clientY: event.clientY };
    if (hasSkillPress(doc)) {
      event.stopImmediatePropagation();
      return;
    }
    if (aim || right?.id !== event.pointerId) return;
    if (!(event.buttons & 2) || right.world !== app().world || blocked()) {
      endRight();
      return;
    }
    if (event.timeStamp - right.time < RIGHT_MOVE_MS) return;
    const p = point(event, canvas);
    const { x, y } = app().renderer.screenToWorld(p.x, p.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    right.time = event.timeStamp;
    issue(right.world, { type: 'move', x, y });
  }, true);

  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    view.addEventListener(type, event => {
      if (right?.id === event.pointerId) endRight();
      hudPointers.delete(event.pointerId);
    }, true);
  }

  function reset() {
    cancelAim();
    cancelSkillPress(doc);
    endRight();
    heldAttacks.clear();
    endAttack();
    mouse = null;
    pendingRight = null;
    if (app()?.world) app().world.input = { x: 0, y: 0 };
    for (const [pointerId, target] of hudPointers) {
      cancelHudPointer(pointerId, target);
    }
    // The stock keyup only dismisses a scoreboard opened by a held Tab.
    if (app()?.screen === 'battle') keyEvent('keyup', 'Tab', view);
  }
  // A network input epoch is not a blur: disarm the input owners without
  // synthesizing Escape, a right click, or a scoreboard hotkey on resume.
  function discardRoomGestures() {
    aim=null; pendingRight=null; mouse=null;
    endRight(); heldAttacks.clear(); endAttack();
    cancelSkillPress(doc);
    for (const [id,target] of hudPointers) cancelHudPointer(id,target);
    hudPointers.clear();
  }
  view.addEventListener('blur', reset);
  doc.addEventListener('visibilitychange', () => {
    if (doc.hidden) reset();
  });
  return discardRoomGestures;
}

export const discardCoopGestures = typeof window !== 'undefined' && window.document
  ? bindKeyboardMouse(window) : null;
