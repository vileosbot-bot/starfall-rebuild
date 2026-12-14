// Pointer capture lets movement and skill aiming run independently.

// Snapshot for the skill button currently dispatching a release.
export let skillTap = null;
let stickDirection = { x: 0, y: 0 };
let activeSkill = null;

export function hasSkillPress(doc) {
  return !!activeSkill && activeSkill.doc === doc;
}

export function cancelSkillPress(doc, event) {
  if (hasSkillPress(doc)) activeSkill.cancel(event);
}

export function inStickZone(field, e) {
  const { left, top, width, height } = field.getBoundingClientRect();
  if (!(width > 0 && height > 0)) return false;
  const x = (e.clientX - left) / width, y = (e.clientY - top) / height;
  const portrait = height >= width;
  return x >= 0 && x < (portrait ? .56 : .5) && y > (portrait ? .45 : .3) && y <= 1;
}

/**
 * Virtual joystick. Owns exactly one pointerId while held; other pointers are ignored.
 * onVector({x,y}) receives a vector with length 0..1 (screen axes: +x right, +y down).
 */
export function createJoystick(root, knob, { onVector = () => {}, deadzone = .14, travel = .34 } = {}) {
  const state = { pointerId: null, x: 0, y: 0 };
  let origin = null;
  const set = (x, y, px = 0, py = 0) => {
    state.x = x; state.y = y; knob.style.transform = `translate(${px.toFixed(1)}px,${py.toFixed(1)}px)`;
    root.classList.toggle('active', state.pointerId !== null); stickDirection = { x, y }; onVector({ x, y });
  };
  const update = e => {
    const b = root.getBoundingClientRect();
    const dx = e.clientX - (origin?.x ?? b.left + b.width / 2);
    const dy = e.clientY - (origin?.y ?? b.top + b.height / 2);
    const max = Math.min(b.width, b.height) * travel, len = Math.hypot(dx, dy);
    if (!(max > 0 && len > 0)) return set(0, 0);
    const k = len > max ? max / len : 1, n = Math.min(1, len / max);
    if (n <= deadzone) return set(0, 0);
    const t = (n - deadzone) / (1 - deadzone);
    const strength = t * (.65 + .35 * t);
    set(dx / len * strength, dy / len * strength, dx * k, dy * k);
  };
  const release = e => {
    if (state.pointerId === null || (e && e.pointerId !== state.pointerId)) return; // another finger lifting must not reset the stick
    const id = state.pointerId; state.pointerId = null; origin = null;
    if (id !== null) { try { root.releasePointerCapture(id); } catch {} }
    set(0, 0);
  };
  const start = (e, fromField = false) => {
    if (state.pointerId !== null) return; // already owned by another finger
    state.pointerId = e.pointerId;
    origin = fromField ? { x: e.clientX, y: e.clientY } : null;
    try { root.setPointerCapture(e.pointerId); } catch {}
    update(e);
  };
  root.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    start(e);
  });
  const field = root.ownerDocument?.getElementById('battlefield');
  field?.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'touch' && e.pointerType !== 'pen') return;
    // Only bare battlefield touches reach this listener. HUD buttons keep their own hit targets.
    const aiming = hasSkillPress(field.ownerDocument);
    const hitCancel = aiming && onCancelDisc(field, e);
    const canStart = inStickZone(field, e);
    if (!hitCancel && !canStart && !aiming) return;
    e.preventDefault();
    e.stopImmediatePropagation(); // The canvas must not issue a move or cast for this touch.
    if (hitCancel) cancelSkillPress(field.ownerDocument, e);
    else if (canStart) start(e, true);
  }, { capture: true });
  root.addEventListener('pointermove', e => { if (e.pointerId === state.pointerId) { e.preventDefault(); update(e); } });
  root.addEventListener('pointerup', release); root.addEventListener('pointercancel', release);
  root.addEventListener('lostpointercapture', e => { if (e.pointerId === state.pointerId) release(e); });
  root.addEventListener('contextmenu', e => e.preventDefault());
  return { get vector() { return { x: state.x, y: state.y }; }, get pointerId() { return state.pointerId; }, reset: () => release(null) };
}

// The visible cancel disc ignores pointer events. Use its current CSS bounds for hit testing.
function onCancelDisc(el, e) {
  const rect = el.ownerDocument?.getElementById('aim-cancel')?.getBoundingClientRect();
  if (!rect || !rect.width || !rect.height) return false;
  const x = (e.clientX - rect.left) / rect.width - .5;
  const y = (e.clientY - rect.top) / rect.height - .5;
  const radius = e.pointerType === 'mouse' ? .5 : .6;
  return x * x + y * y <= radius * radius;
}

/**
 * Pointer-driven button. Fires `down` immediately on pointerdown and tracks only the pointer
 * that pressed it: `drag(dx,dy,e)` once the finger travels past `threshold`, then `up({dragged})`
 * or `cancel()`. Keyboard activation (Enter/Space) arrives as a click with detail 0 -> `key`.
 */
export function bindPress(el, { down, up, drag, cancel, key, threshold } = {}) {
  let id = null, sx = 0, sy = 0, dragged = false, pressDirection, world;
  const skill = el.dataset.skill !== undefined;
  let aimX, aimY, slop;
  const updateDrag = e => {
    if (!drag) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if (Math.hypot(dx, dy) > slop) {
      dragged = true;
      aimX = dx; aimY = dy;
    }
    // Inside the deadzone keep the last deliberate direction, even on release.
    if (dragged) drag(aimX, aimY, e);
  };
  const finish = (e, cancelled) => {
    if (id === null) return;
    const game = el.ownerDocument?.defaultView?.__starfall;
    if (skill && game && (game.world !== world || game.screen !== 'battle' ||
        !world?.player.alive || world.paused || world.winner ||
        el.ownerDocument.getElementById('overlay')?.hidden === false)) cancelled = true;
    if (skill && !cancelled) {
      // A fast swipe can finish without a final pointermove. Recompute the
      // world target from the current player position before dispatching up.
      updateDrag(e);
      cancelled = dragged && onCancelDisc(el, e);
    }
    const captured = id;
    id = null;
    if (skill) activeSkill = null;
    try { el.releasePointerCapture(captured); } catch {}
    el.classList.remove('pressed');
    if (cancelled) cancel?.(e);
    else {
      const previous = skillTap;
      if (skill)
        skillTap = { slot: Number(el.dataset.skill), ...pressDirection, dragged };
      try { up?.({ dragged, event: e }); } finally { skillTap = previous; }
    }
    dragged = false;
  };
  el.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    if (id !== null || (skill && activeSkill)) return;
    id = e.pointerId; sx = e.clientX; sy = e.clientY; dragged = false; el.classList.add('pressed');
    slop = threshold ?? (skill && e.pointerType !== 'mouse' ? 12 : 14);
    try { el.setPointerCapture(id); } catch {}
    if (skill) {
      activeSkill = { doc: el.ownerDocument, cancel: event => finish(event, true) };
      const game = el.ownerDocument?.defaultView?.__starfall;
      world = game?.world;
      const { x, y } = game?.input || globalThis.window?.__starfall?.input || stickDirection;
      pressDirection = { x, y };
    }
    down?.(e);
  });
  el.addEventListener('pointermove', e => {
    if (e.pointerId !== id || !drag) return;
    updateDrag(e);
  });
  el.addEventListener('pointerup', e => { if (e.pointerId === id) finish(e, false); });
  el.addEventListener('pointercancel', e => { if (e.pointerId === id) finish(e, true); });
  el.addEventListener('lostpointercapture', e => { if (e.pointerId === id) finish(e, true); });
  el.addEventListener('click', e => {
    if (e.detail === 0 && !e.pointerType && !(skill && activeSkill)) key?.(e);
    else e.preventDefault();
  });
  el.addEventListener('contextmenu', e => e.preventDefault());
  return { get pointerId() { return id; } };
}
