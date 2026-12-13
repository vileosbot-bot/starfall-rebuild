// Multi-touch input built on Pointer Events. Every control tracks its own pointerId, so a
// thumb holding the joystick never blocks (or is disturbed by) another finger on a button.

// Snapshot for the skill button currently dispatching a release.
export let skillTap = null;
let stickDirection = { x: 0, y: 0 };

/**
 * Virtual joystick. Owns exactly one pointerId while held; other pointers are ignored.
 * onVector({x,y}) receives a vector with length 0..1 (screen axes: +x right, +y down).
 */
export function createJoystick(root, knob, { onVector = () => {}, deadzone = .14, travel = .34 } = {}) {
  const state = { pointerId: null, x: 0, y: 0 };
  const set = (x, y, px = 0, py = 0) => {
    state.x = x; state.y = y; knob.style.transform = `translate(${px.toFixed(1)}px,${py.toFixed(1)}px)`;
    root.classList.toggle('active', state.pointerId !== null); stickDirection = { x, y }; onVector({ x, y });
  };
  const update = e => {
    const b = root.getBoundingClientRect(), dx = e.clientX - (b.left + b.width / 2), dy = e.clientY - (b.top + b.height / 2);
    const max = Math.min(b.width, b.height) * travel, len = Math.hypot(dx, dy);
    if (!(max > 0 && len > 0)) return set(0, 0);
    const k = len > max ? max / len : 1, n = Math.min(1, len / max);
    if (n < deadzone) set(0, 0, dx * k, dy * k); else set(dx / len * n, dy / len * n, dx * k, dy * k);
  };
  const release = e => {
    if (e && e.pointerId !== state.pointerId) return; // another finger lifting must not reset the stick
    const id = state.pointerId; state.pointerId = null;
    if (id !== null) { try { root.releasePointerCapture(id); } catch {} }
    set(0, 0);
  };
  root.addEventListener('pointerdown', e => {
    if (state.pointerId !== null) return; // already owned by another finger
    e.preventDefault(); state.pointerId = e.pointerId;
    try { root.setPointerCapture(e.pointerId); } catch {}
    update(e);
  });
  root.addEventListener('pointermove', e => { if (e.pointerId === state.pointerId) { e.preventDefault(); update(e); } });
  root.addEventListener('pointerup', release); root.addEventListener('pointercancel', release);
  root.addEventListener('lostpointercapture', e => { if (e.pointerId === state.pointerId) release(e); });
  root.addEventListener('contextmenu', e => e.preventDefault());
  return { get vector() { return { x: state.x, y: state.y }; }, get pointerId() { return state.pointerId; }, reset: () => release(null) };
}

// The visible cancel disc ignores pointer events and the skill owns capture.
// Test its actual CSS bounds on release, in addition to the app's drag shortcut.
function onCancelDisc(el, e) {
  const rect = el.ownerDocument?.getElementById('aim-cancel')?.getBoundingClientRect();
  if (!rect || !rect.width || !rect.height) return false;
  const x = (e.clientX - rect.left) / rect.width - .5;
  const y = (e.clientY - rect.top) / rect.height - .5;
  return x * x + y * y <= .25;
}

/**
 * Pointer-driven button. Fires `down` immediately on pointerdown and tracks only the pointer
 * that pressed it: `drag(dx,dy,e)` once the finger travels past `threshold`, then `up({dragged})`
 * or `cancel()`. Keyboard activation (Enter/Space) arrives as a click with detail 0 -> `key`.
 */
export function bindPress(el, { down, up, drag, cancel, key, threshold = 14 } = {}) {
  let id = null, sx = 0, sy = 0, dragged = false, pressDirection;
  const skill = el.dataset.skill !== undefined;
  let aimX, aimY;
  const updateDrag = e => {
    if (!drag) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if (Math.hypot(dx, dy) > threshold) {
      dragged = true;
      aimX = dx; aimY = dy;
    }
    // Inside the deadzone keep the last deliberate direction, even on release.
    if (dragged) drag(aimX, aimY, e);
  };
  const finish = (e, cancelled) => {
    if (id === null || e.pointerId !== id) return;
    if (skill && !cancelled) {
      // A fast swipe can finish without a final pointermove. Recompute the
      // world target from the current player position before dispatching up.
      updateDrag(e);
      cancelled = dragged && onCancelDisc(el, e);
    }
    id = null;
    try { el.releasePointerCapture(e.pointerId); } catch {}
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
    if (id !== null || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault(); id = e.pointerId; sx = e.clientX; sy = e.clientY; dragged = false; el.classList.add('pressed');
    try { el.setPointerCapture(id); } catch {}
    if (skill) {
      const { x, y } = globalThis.window?.__starfall?.input || stickDirection;
      pressDirection = { x, y };
    }
    down?.(e);
  });
  el.addEventListener('pointermove', e => {
    if (e.pointerId !== id || !drag) return;
    updateDrag(e);
  });
  el.addEventListener('pointerup', e => finish(e, false));
  el.addEventListener('pointercancel', e => finish(e, true));
  el.addEventListener('lostpointercapture', e => finish(e, true));
  el.addEventListener('click', e => { if (e.detail === 0) key?.(e); else e.preventDefault(); });
  el.addEventListener('contextmenu', e => e.preventDefault());
  return { get pointerId() { return id; } };
}
