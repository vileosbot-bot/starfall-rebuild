// Keep the original long-invite wire version; manually entered codes use a
// separate room namespace and verify mode/roles before opening the game iframe.
export const LEGACY_GAME_VERSION = 1;
export const GAME_VERSION = 3;
export const GAME_MODES = Object.freeze(['coop', 'pk']);
export const DEFAULT_GAME_DIFFICULTY = 'normal';
export const gameDifficultyOk = value => value === 'easy' || value === 'normal' || value === 'hard';
export const GAME_SEATS = Object.freeze({
  host: Object.freeze({ id: 'host', team: 'blue' }),
  guest: Object.freeze({ id: 'guest', team: 'blue' }),
  versus: Object.freeze({ id: 'versus', team: 'red' }),
});
export const modeOk = mode => GAME_MODES.includes(mode);
export const teamForSeat = (mode, seat) => seat === 'host' ? 'blue' : mode === 'pk' ? 'red' : 'blue';

export const roomKeyOk = key => typeof key === 'string' && /^[a-f0-9]{32}$/.test(key);
export const newRoomKey = () => [...crypto.getRandomValues(new Uint8Array(16))]
  .map(x => x.toString(16).padStart(2, '0')).join('');

export function normalizeRoomCode(value) {
  if (typeof value !== 'string') return null;
  const code = value.trim().toLowerCase();
  return /^[a-z0-9]{4,32}$/.test(code) ? code : null;
}

export async function codeRoom(value) {
  const code = normalizeRoomCode(value);
  if (!code) return null;
  // Do not put the raw code in the room name or URL. A short code is still
  // guessable; the digest namespaces matchmaking, not an access guarantee.
  const bytes = new TextEncoder().encode('starfall-formal-code-v3:' + code);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const roomId = 'formal-code-v3-' + [...hash].map(x => x.toString(16).padStart(2, '0')).join('');
  return { version:GAME_VERSION, roomId, password:code, appId:'starfall-formal-code-3' };
}

export function legacyRoom(key) {
  return roomKeyOk(key) ? {
    mode:'coop', version:LEGACY_GAME_VERSION, roomId:'formal-' + key,
    password:key, appId:'starfall-formal-coop-1',
  } : null;
}

export const picksConflict = (mode, first, second) =>
  first === second && teamForSeat(mode, 'host') === teamForSeat(mode, 'guest');

export function createDraft(heroIds, mode = 'coop') {
  const allowed = new Set(heroIds);
  const picks = { host: null, guest: null };
  let locked = false, difficulty = DEFAULT_GAME_DIFFICULTY;
  return {
    setDifficulty(seat, value) {
      if (seat !== 'host' || picks.host || locked || !gameDifficultyOk(value)) return false;
      difficulty = value;
      return true;
    },
    get difficulty() { return difficulty; },
    get hostConfirmed() { return picks.host !== null; },
    pick(seat, hero) {
      if (!(seat === 'host' || seat === 'guest') || !allowed.has(hero)) return { ok:false, reason:'invalid-pick' };
      const other = seat === 'host' ? 'guest' : 'host';
      if (locked || picks[seat]) return { ok:false, reason:'locked-pick' };
      if (picksConflict(mode, picks[other], hero)) return { ok:false, reason:'taken-pick' };
      picks[seat] = hero;
      locked = !!picks.host && !!picks.guest;
      return { ok:true, ready:locked };
    },
    get picks() { return { ...picks }; },
    get locked() { return locked; },
  };
}
