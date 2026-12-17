import { World, MAP, HEROES } from './sim.js';
import { encodeSnapshot, readInput, SIM_HZ } from './coop-protocol.js';

export function createHostSession({ seed = 1122, hostHero = 'fighter', guestHero = 'marksman' } = {}) {
  if (hostHero === guestHero || ![hostHero, guestHero].every(id => HEROES.some(h => h.id === id)))
    throw new RangeError('choose two different blue heroes');
  const world = new World({ seed, heroId: hostHero, difficulty: 'normal', autoBuy: true });
  const host = world.player;
  const guest = world.entities.find(e => e.type === 'hero' && e.team === host.team && e.heroId === guestHero);
  if (!guest) throw new Error('guest seat missing');
  // Prototype routing: reserve one existing allied hero; do not spawn an 11th hero.
  guest.isPlayer = true;
  guest.autoBuy = true;
  const fresh = () => ({ received: 0, ack: 0, queue: [], applied: null });
  const local = fresh();
  let remote = fresh(), boundPeer = null, tick = 0, stopGuest = false;

  function bindGuest(peer) {
    if (typeof peer !== 'string' || !peer || peer === 'host' || (boundPeer !== null && boundPeer !== peer)) return false;
    if (boundPeer === peer) return true;
    boundPeer = peer;
    remote = fresh();
    return true;
  }
  function dropGuest(peer) {
    if (!peer || peer !== boundPeer) return false;
    boundPeer = null;
    remote = fresh();
    stopGuest = true;
    return true;
  }
  function enqueue(peer, data) {
    const slot = peer === 'host' ? local : peer && peer === boundPeer ? remote : null;
    if (!slot || world.winner) return false;
    const input = readInput(data, MAP.bound, tick);
    if (!input || input.seq <= slot.received || input.seq - slot.received > 64 || slot.queue.length >= 8) return false;
    slot.received = input.seq;
    // Client clock identifies stale traffic, but never rewinds or controls host time.
    // Preserve receive order even if target ticks are inconsistent.
    const due = Math.max(slot.queue.at(-1)?.due ?? tick + 1, input.tick);
    slot.queue.push({ ...input, due });
    return true;
  }
  const visible = (e, team) => e.team === team || (e.visibleTo?.[team] === true && !(e.invisibleTimer > 0));
  function apply(actor, command) {
    // Never allow a client-supplied ID to become a hidden target oracle.
    if (command.type === 'attack') {
      const target = world.getEntity(command.targetId);
      if (!target || target.team === actor.team || !visible(target, actor.team)) return false;
    }
    world.player = actor;
    try { return world.command(command).ok === true; }
    finally { world.player = host; }
  }
  function consume(slot, actor) {
    const item = slot.queue[0];
    if (!item || item.due > tick) return;
    slot.queue.shift();
    slot.ack = item.seq;
    slot.applied = { seq: item.seq, tick, ok: apply(actor, item.command), type: item.command.type };
  }
  function step() {
    if (world.winner) return false;
    tick++;
    if (stopGuest) { apply(guest, { type: 'stop' }); stopGuest = false; }
    consume(local, host);
    if (boundPeer) consume(remote, guest);
    world.step(1 / SIM_HZ);
    return true;
  }
  function snapshot(seat = 'guest') {
    const viewer = seat === 'host' ? host : guest;
    return encodeSnapshot({ tick, ack: seat === 'host' ? local.ack : remote.ack,
      viewId: viewer.id, winner: world.winner, score: world.score, bound: MAP.bound,
      entities: world.entities.filter(e => visible(e, viewer.team)).map(e => ({
        id: e.id, type: e.type, team: e.team, variant: e.heroId || e.variant || '',
        x: e.x, y: e.y, hp: e.hp, maxHp: e.maxHp, facing: e.facing, alive: e.alive,
      })),
    });
  }
  return { world, hostId: host.id, guestId: guest.id, bindGuest, dropGuest, enqueue, step, snapshot,
    get tick() { return tick; },
    get lastApplied() { return { host: local.applied, guest: remote.applied }; } };
}
