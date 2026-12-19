import { canFullscreen, normalizeScreenOrientation } from './display.js';

export const ROOM_ORIENTATION_KEY = 'sf-rebuild-orientation';

export function makeRoomDisplay(root) {
  const doc = root.ownerDocument, view = doc.defaultView;
  const orientation = view.screen?.orientation;
  let preferred = readPreferred(), phase = 'lobby', alive = true, optedOut = false;
  let wasActive = false, externalExit = false, pending, lockToken, locked, warned;
  const observers = new Set(), lifetime = new AbortController();
  const options = {signal:lifetime.signal};
  function readPreferred() {
    try { return normalizeScreenOrientation(JSON.parse(view.localStorage.getItem(ROOM_ORIENTATION_KEY))); }
    catch { return normalizeScreenOrientation(); }
  }
  const active = () => doc.fullscreenElement === root;
  wasActive = active();
  const orientationMatches = () => view.matchMedia('(orientation: ' + preferred + ')').matches;
  function state() {
    return { active:active(), enabled:canFullscreen(root), optedOut, phase,
      rotate:active() && warned === preferred && !orientationMatches() ? preferred : null };
  }
  function emit() { if (alive) for (const listener of observers) listener(state()); }
  async function lock() {
    if (!alive || !active() || doc.hidden || preferred === locked || preferred === lockToken?.preferred) return;
    const token = lockToken = {preferred};
    try {
      if (typeof orientation?.lock !== 'function') throw Error('orientation unavailable');
      await orientation.lock(token.preferred);
      if (!alive || lockToken !== token || !active() || preferred !== token.preferred) return;
      locked = preferred; warned = null;
    } catch {
      if (lockToken === token) warned = token.preferred;
    } finally {
      if (lockToken === token) { lockToken = null; emit(); }
    }
  }
  function restore({ gesture=false, retryOrientation=false } = {}) {
    if (!alive || doc.hidden || optedOut) { emit(); return; }
    if (gesture) externalExit = false;
    if (active()) {
      if (retryOrientation && !orientationMatches() && locked === preferred) locked = null;
      void lock(); emit(); return;
    }
    // A visibility/rotation/protocol callback is not a user gesture. Attempt
    // only when the browser says a transient activation still exists. After an
    // ambiguous system/Esc exit do not bounce straight back into fullscreen.
    if (pending || doc.fullscreenElement || externalExit || !canFullscreen(root) ||
      (!gesture && !view.navigator.userActivation?.isActive)) { emit(); return; }
    try {
      // Synchronous call in the originating gesture, before any room/hero work.
      const task = pending = Promise.resolve(root.requestFullscreen({navigationUI:'hide'}));
      task.then(() => {
        if (!alive || optedOut) {
          if (active()) void Promise.resolve(doc.exitFullscreen()).catch(() => {});
        } else if (active()) { wasActive = true; void lock(); }
      }, () => {}).finally(() => {
        if (pending === task) pending = null;
        emit();
      });
    } catch { emit(); }
  }
  function onFullscreenChange() {
    const next = active();
    if (wasActive && !next) {
      externalExit = !doc.hidden;
      locked = warned = lockToken = null;
    }
    wasActive = next;
    if (next) void lock();
    emit();
  }
  function onVisibility() {
    if (doc.hidden) { externalExit = false; return; }
    restore({retryOrientation:true});
  }
  function onOrientation() {
    if (!orientationMatches() && !warned) restore({retryOrientation:true});
    else emit();
  }
  doc.addEventListener('fullscreenchange', onFullscreenChange, options);
  doc.addEventListener('visibilitychange', onVisibility, options);
  view.addEventListener('orientationchange', onOrientation, options);
  orientation?.addEventListener?.('change', onOrientation, options);

  return Object.freeze({
    state,
    observe(listener) { observers.add(listener); listener(state()); return () => observers.delete(listener); },
    gesture(value) {
      preferred = value ? normalizeScreenOrientation(value) : readPreferred();
      restore({gesture:true});
    },
    orientation(value) {
      preferred = normalizeScreenOrientation(value);
      restore();
    },
    phase(next) { phase = next; restore(); },
    toggle() {
      if (!active()) { optedOut = false; restore({gesture:true}); return; }
      optedOut = true;
      void Promise.resolve(doc.exitFullscreen()).catch(() => { optedOut = false; emit(); });
    },
    dispose({keepFullscreen=false} = {}) {
      alive = false; lifetime.abort(); observers.clear();
      if (active() && !keepFullscreen) void Promise.resolve(doc.exitFullscreen()).catch(() => {});
    },
  });
}
