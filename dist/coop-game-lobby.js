// Formal co-op reserves the opposite seat ID for a future versus lobby.
// This version deliberately cannot launch versus.
export const GAME_SEATS = Object.freeze({
  host: Object.freeze({ id: 'host', team: 'blue' }),
  guest: Object.freeze({ id: 'guest', team: 'blue' }),
  versus: Object.freeze({ id: 'versus', team: 'red', enabled: false }),
});
export const GAME_VERSION = 1;
export const roomKeyOk = key => typeof key === 'string' && /^[a-f0-9]{32}$/.test(key);
export const newRoomKey = () => [...crypto.getRandomValues(new Uint8Array(16))]
  .map(x => x.toString(16).padStart(2, '0')).join('');

export function createDraft(heroIds) {
  const allowed = new Set(heroIds);
  const picks = { host: null, guest: null };
  let locked = false;
  return {
    pick(seat, hero) {
      if (!(seat === 'host' || seat === 'guest') || !allowed.has(hero)) return { ok:false, reason:'invalid-pick' };
      const other = seat === 'host' ? 'guest' : 'host';
      if (locked || picks[seat]) return { ok:false, reason:'locked-pick' };
      if (picks[other] === hero) return { ok:false, reason:'taken-pick' };
      picks[seat] = hero;
      locked = !!picks.host && !!picks.guest;
      return { ok:true, ready:locked };
    },
    get picks() { return { ...picks }; },
    get locked() { return locked; },
  };
}
