import { HEROES } from './sim.js';
import { GAME_VERSION, GAME_SEATS, roomKeyOk, newRoomKey, createDraft } from './coop-game-lobby.js';
import { makeHostGame, makeGuestGame } from './coop-game-world.js';

const SDK = {
  public: 'https://esm.sh/trystero@0.27.0/es2022/trystero.bundle.mjs',
  local: 'https://esm.sh/@trystero-p2p/ws-relay@0.27.0/es2022/ws-relay.bundle.mjs',
};
const $ = id => document.getElementById(id);
const heroIds = HEROES.map(h => h.id), version = GAME_VERSION, fixed = 1 / 30;
const testing = window.__COOP_NETWORK_TEST;
delete window.__COOP_NETWORK_TEST;
const signalUrl = testing?.signalUrl;
if (signalUrl && !/^ws:\/\/(127\.0\.0\.1|localhost):[0-9]+\/?$/.test(signalUrl)) throw Error('非回环测试信令');

let role, stage = 'lobby', room, control, inputs, snapshots, peer, match, frame;
let host, guest, draft, pickWait, requested, picks, seq = 0, tick = 0, remoteTick = -1;
let lastRx = -Infinity, lastSentTick = -1, accumulator = 0, generation = 0;
let inFlight = false, poll, route, newestFrame, started = false, disconnected = false;
let resultLog = [], rejected = 0, sent = 0, received = 0, submitted = 0, inputVec = null;
let lastStickAt = -Infinity;
const metrics = { bytesMax: 0 };
function status(text) { $('status').textContent = text; }
function notice(text) { $('notice').textContent = text; $('notice').hidden = !text; }
function record(type, detail = {}) {
  resultLog = [...resultLog.slice(-39), { type, ...detail }];
}
const keyFromURL = () => new URLSearchParams(location.hash.slice(1)).get('invite');
const send = (action, data) => peer && action.send({ v: version, match, ...data }, { target: peer });
async function safeSend(action, data) {
  try { await send(action, data); }
  catch { record('send-failed', { kind:data.kind || 'packet' }); }
}
async function installFrame() {
  if (frame) return;
  frame = document.createElement('iframe');
  frame.id = 'game';
  frame.title = '星陨战纪正式对局';
  frame.allow = 'fullscreen; autoplay';
  frame.src = './index.html?coop=1';
  $('lobby').hidden = true;
  document.body.append(frame);
}
function publish() {
  if (!host || !peer || !started || disconnected || inFlight || lastSentTick === tick) return;
  const value = host.snapshot('guest');
  inFlight = true;
  const run = generation;
  const target = peer, tickAtSend = tick;
  Promise.resolve().then(() => {
    if (generation !== run || peer !== target) return;
    return send(snapshots, { tick:tickAtSend, value });
  }).then(() => {
    if (generation !== run || peer !== target) return;
    lastSentTick = tickAtSend;
    sent++;
  }).catch(() => record('snapshot-send-failed')).finally(() => {
    if (generation === run) inFlight = false;
  });
  metrics.bytesMax = Math.max(metrics.bytesMax, new TextEncoder().encode(JSON.stringify(value)).length);
}
function settleHost() {
  if (!draft.locked || host || !peer || disconnected) return;
  picks = draft.picks;
  const seed = new Uint32Array(1);
  crypto.getRandomValues(seed);
  host = makeHostGame({ seed: seed[0], hostHero: picks.host, guestHero: picks.guest });
  started = true;
  stage = 'live';
  record('draft-locked', { ...picks });
  void safeSend(control, { kind: 'start', picks });
  if (pickWait) { pickWait.resolve(host.world); pickWait = null; }
  publish();
}
function acceptPick(hero, seat) {
  const result = draft.pick(seat, hero);
  if (!result.ok) return result;
  picks = draft.picks;
  void safeSend(control, { kind: 'draft', picks });
  settleHost();
  return result;
}
function rejectPick(reason) {
  const error = new Error(reason === 'taken-pick' ? '这名英雄已被队友选中，请换一位。' : '选人未能确认。');
  if (pickWait) { pickWait.reject(error); pickWait = null; }
  requested = null;
}
function bootGuest(picked) {
  if (!picked || picked.guest !== requested || picked.host === picked.guest ||
      !heroIds.includes(picked.guest) || !heroIds.includes(picked.host)) return;
  picks = { host: picked.host, guest: picked.guest };
  guest ||= makeGuestGame({ hostHero: picks.host, guestHero: picks.guest });
  if (newestFrame) tryAccept(newestFrame);
}
function tryAccept(message) {
  if (!Number.isSafeInteger(message.tick) || message.tick <= remoteTick) return;
  if (!guest) { if (!newestFrame || newestFrame.tick < message.tick) newestFrame = message; return; }
  if (guest.accept(message.value) === false) return;
  remoteTick = message.tick;
  lastRx = performance.now();
  received++;
  if (pickWait) {
    started = true; stage = 'live';
    pickWait.resolve(guest.world); pickWait = null;
  }
}
function usable() {
  return started && !disconnected && !!peer &&
    (role === 'host' ? !host.world.winner : !guest.world.winner && performance.now() - lastRx < 1500);
}
function enqueue(command) {
  if (!usable() || !command || typeof command !== 'object') return { ok:false, message:'联机尚未就绪' };
  const packet = { seq: ++seq, tick: role === 'host' ? tick : remoteTick, command };
  if (role === 'host') {
    const accepted = host.enqueue('host', packet);
    return typeof accepted === 'object' ? accepted : { ok: accepted !== false };
  }
  submitted++;
  void safeSend(inputs, { packet });
  return { ok:true, pending:true };
}
window.__starfallCoopBridge = {
  get role() { return role; },
  start({ heroId }) {
    if (disconnected || !peer || !heroIds.includes(heroId) || pickWait || started) return Promise.reject(Error('无法锁定英雄。'));
    return new Promise((resolve, reject) => {
      pickWait = { resolve, reject };
      requested = heroId;
      if (role === 'host') {
        try {
          const result = acceptPick(heroId, 'host');
          if (!result.ok) rejectPick(result.reason);
        } catch (err) { rejectPick('start-failed'); record('host-start-error',{error:err.message}); }
      } else void safeSend(control, { kind:'pick', heroId });
    });
  },
  advance(dt, beforeStep) {
    if (!started || disconnected) return 1;
    if (role === 'guest') {
      guest.advance(dt);
      return 1;
    }
    accumulator += Math.min(.16, Math.max(0, dt || 0));
    let count = 0;
    while (!host.world.winner && accumulator >= fixed && count++ < 5) {
      beforeStep?.();
      host.step(fixed);
      tick++;
      accumulator -= fixed;
      if (tick % 3 === 0) publish();
    }
    if (host.world.winner) publish();
    return Math.min(1, accumulator / fixed);
  },
  command: enqueue,
  setInput(input) {
    const a = Number(input?.x) || 0, b = Number(input?.y) || 0;
    const x = Math.round(Math.max(-1, Math.min(1, a)) * 100) / 100;
    const y = Math.round(Math.max(-1, Math.min(1, b)) * 100) / 100;
    const now = performance.now();
    if (inputVec && x === inputVec.x && y === inputVec.y && now-lastStickAt<250) return;
    // Coalesce rapid changes, but never delay a release. Periodically refresh a held
    // direction so a transient stale/queue rejection cannot stick a vector forever.
    if ((x || y) && now-lastStickAt<33) return;
    if (enqueue({ type:'joystick', x, y }).ok) { inputVec = { x, y }; lastStickAt = now; }
  },
  leave: () => { void close(); },
};
async function inspectPair() {
  const pc = room?.getPeers()[peer]?.connection;
  if (!pc) return;
  const stats = await pc.getStats();
  if (room?.getPeers()[peer]?.connection !== pc) return;
  const selected = [...stats.values()].find(r => r.type === 'transport' && r.selectedCandidatePairId);
  const p = selected && stats.get(selected.selectedCandidatePairId);
  const a = p && stats.get(p.localCandidateId), b = p && stats.get(p.remoteCandidateId);
  if (a?.candidateType && b?.candidateType) route = {
    kind: a.candidateType === 'relay' || b.candidateType === 'relay' ? 'relay' : 'direct',
    local: a.candidateType, remote: b.candidateType, protocol: a.protocol,
  };
}
async function open(side, key) {
  if (role || !roomKeyOk(key)) return;
  role = side;
  disconnected = false;
  stage = 'connecting';
  $('host').disabled = true;
  status(side === 'host' ? '房间已创建，复制邀请，等队友加入。' : '正在通过邀请加入房间……');
  const run = ++generation;
  if (side === 'host') { match = newRoomKey(); draft = createDraft(heroIds); }
  const { joinRoom } = await import(signalUrl ? SDK.local : SDK.public);
  if (generation !== run) return;
  const config = { appId:'starfall-formal-coop-1', password:key, identity:'none', maxUsers:2, trickleIce:true };
  if (signalUrl) config.relayConfig = { urls:[signalUrl] };
  if (testing?.iceServers) config.rtcConfig = { iceServers:testing.iceServers, iceTransportPolicy:testing.iceTransportPolicy ?? 'all' };
  const current = room = joinRoom(config, 'formal-' + key);
  control = current.makeAction('game-ctrl');
  inputs = current.makeAction('game-input');
  snapshots = current.makeAction('game-snap');
  const fresh = () => room === current && generation === run;
  const valid = (msg, from) => fresh() && msg?.v === version && from === peer && msg.match === match && !disconnected;
  current.onPeerJoin(({ peerId }) => {
    if (!fresh() || peer || disconnected) return;
    if (side === 'guest') { peer = peerId; void safeSend(control, { kind:'hello' }); }
  }, { replay:true });
  control.onMessage((msg, { peerId: from }) => {
    if (!fresh() || msg?.v !== version) return;
    if (side === 'host' && msg.kind === 'hello' && !started && !disconnected && (!peer || peer === from)) {
      peer = from;
      stage = 'draft';
      void safeSend(control, { kind:'welcome' });
      void installFrame();
      return;
    }
    if (side === 'guest' && msg.kind === 'welcome' && from === peer && !match && roomKeyOk(msg.match)) {
      match = msg.match; stage = 'draft'; void installFrame(); return;
    }
    if (!valid(msg, from)) return;
    if (side === 'host' && msg.kind === 'pick' && !started) {
      try {
        const result = acceptPick(msg.heroId, 'guest');
        if (!result.ok) void safeSend(control, { kind:'pick-rejected', reason:result.reason });
      } catch (error) { notice('开局失败，请重新建房。'); record('host-start-error', { error:error.message }); }
    }
    if (side === 'guest' && msg.kind === 'draft' && !started) picks = msg.picks;
    if (side === 'guest' && msg.kind === 'pick-rejected' && !started) rejectPick(msg.reason);
    if (side === 'guest' && msg.kind === 'start' && !started) bootGuest(msg.picks);
  });
  inputs.onMessage((msg, { peerId:from }) => {
    if (!valid(msg, from) || side !== 'host' || !host || !started) return;
    const ok = host.enqueue('guest', msg.packet);
    if (ok === true || ok?.ok) record('input-accepted', { seq:msg.packet.seq, type:msg.packet.command?.type, tick });
    else rejected++;
  });
  snapshots.onMessage((msg, { peerId:from }) => {
    if (side === 'guest' && valid(msg, from)) tryAccept(msg);
  });
  current.onPeerLeave(({ peerId }) => {
    if (!fresh() || peerId !== peer) return;
    disconnected = true; route = null;
    host?.dropGuest?.();
    if (pickWait) rejectPick('disconnected');
    notice('队友已断开，本阶段请重新开房。');
    status('队友已断开，请刷新并创建新房间。');
  });
  current.onError(error => {
    if (fresh()) record('transport-error', { code:error.code || 'unknown' });
    if (!peer) status('正在尝试连接信令；若一直未连接，请重新开房。');
  });
  poll = setInterval(() => { void inspectPair().catch(() => {}); }, 350);
}
async function close() {
  generation++;
  clearInterval(poll);
  if (pickWait) rejectPick('disconnected');
  frame?.remove(); frame = null;
  const existing = room;
  room = role = peer = match = host = guest = route = picks = newestFrame = requested = draft = null;
  resultLog = []; metrics.bytesMax = 0;
  started = disconnected = inFlight = false;
  tick = seq = sent = received = submitted = rejected = accumulator = 0; lastSentTick = remoteTick = -1;
  lastRx = lastStickAt = -Infinity; inputVec = null;
  history.replaceState(null, '', location.pathname + location.search);
  $('lobby').hidden = false; $('host').disabled = false; $('copy').disabled = true; $('invite').value = '';
  notice(''); stage = 'lobby'; status('已离开联机房间。');
  if (existing) await existing.leave().catch(() => {});
}
window.coopGame = Object.freeze({ view: () => structuredClone({
  role, stage, picks, seats:GAME_SEATS, route, hostTick:host ? tick : null,
  guestTick:guest ? remoteTick : null, renderedTick:guest?.renderedTick ?? null,
  received, sent, submitted, rejected,
  hostId:host?.hostId ?? null, guestId:host?.guestId ?? null, lastApplied:host?.lastApplied ?? null,
  events:resultLog, bytesMax:metrics.bytesMax, disconnected,
}) });
$('host').onclick = () => {
  const key = newRoomKey(), invite = new URL(location.href);
  invite.hash = new URLSearchParams({ invite:key });
  history.replaceState(null, '', invite);
  $('invite').value = invite.href;
  $('copy').disabled = false;
  void open('host', key).catch(error => { status('开房失败，请刷新重试。'); record('open-error',{error:error.message}); });
};
$('copy').onclick = async () => {
  try { await navigator.clipboard.writeText($('invite').value); }
  catch { $('invite').select(); }
};
window.addEventListener('pagehide', () => { void room?.leave().catch(() => {}); });
const key = keyFromURL();
if (roomKeyOk(key)) void open('guest', key).catch(error => { status('加入失败，请刷新重试。'); record('open-error',{error:error.message}); });
