import { HEROES } from './sim.js';
import { LEGACY_GAME_VERSION, GAME_SEATS, codeRoom, legacyRoom, normalizeRoomCode, roomKeyOk,
  newRoomKey, createDraft } from './coop-game-lobby.js';
import { makeHostGame, makeGuestGame } from './coop-game-world.js';

const SDK = {
  public: 'https://esm.sh/trystero@0.27.0/es2022/trystero.bundle.mjs',
  local: 'https://esm.sh/@trystero-p2p/ws-relay@0.27.0/es2022/ws-relay.bundle.mjs',
};
const $ = id => document.getElementById(id);
const heroIds = HEROES.map(h => h.id), fixed = 1 / 30;
const testing = window.__COOP_NETWORK_TEST;
delete window.__COOP_NETWORK_TEST;
const signalUrl = testing?.signalUrl;
if (signalUrl && !/^ws:\/\/(127\.0\.0\.1|localhost):[0-9]+\/?$/.test(signalUrl)) throw Error('非回环测试信令');

let role, stage = 'lobby', room, control, inputs, snapshots, peer, match, frame;
let mode, version, helloNonce, pending, connectTimeout;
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
const legacy = () => version === LEGACY_GAME_VERSION;
const peerLabel = () => mode === 'pk' ? '对手' : '队友';
const send = (action, data, target=peer) => target && action.send({
  v:version, match, ...(legacy() ? {} : {mode}), ...data,
}, { target });
async function safeSend(action, data, target) {
  try { await send(action, data, target); }
  catch { record('send-failed', { kind:data.kind || 'packet' }); }
}
async function installFrame() {
  if (frame) return;
  frame = document.createElement('iframe');
  frame.id = 'game';
  frame.title = mode === 'pk' ? '星陨战纪 PK 对局' : '星陨战纪正式对局';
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
    if (generation !== run) return;
    inFlight = false;
    // A previous in-flight frame may still be settling at the terminal tick.
    if (host?.world.winner && tick !== tickAtSend) publish();
  });
  metrics.bytesMax = Math.max(metrics.bytesMax, new TextEncoder().encode(JSON.stringify(value)).length);
}
function settleHost() {
  if (!draft.locked || host || !peer || disconnected) return;
  picks = draft.picks;
  const seed = new Uint32Array(1);
  crypto.getRandomValues(seed);
  host = makeHostGame({ seed: seed[0], hostHero: picks.host, guestHero: picks.guest, mode });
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
  const error = new Error(reason === 'taken-pick' ? '这名英雄已被' + peerLabel() + '选中，请换一位。' :
    reason === 'disconnected' ? peerLabel() + '已断开。' : '选人未能确认。');
  if (pickWait) { pickWait.reject(error); pickWait = null; }
  requested = null;
}
function bootGuest(picked) {
  if (!picked || picked.guest !== requested || picked.host === picked.guest ||
      !heroIds.includes(picked.guest) || !heroIds.includes(picked.host)) return;
  picks = { host: picked.host, guest: picked.guest };
  guest ||= makeGuestGame({ guestHero:picks.guest, mode, legacy:legacy() });
  if (newestFrame) tryAccept(newestFrame);
}
function tryAccept(message) {
  if (!Number.isSafeInteger(message.tick) || message.tick <= remoteTick || message.value?.tick !== message.tick) return;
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
  get mode() { return mode; },
  get team() { return mode === 'pk' && role === 'guest' ? 'red' : 'blue'; },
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
function lockLobby(busy) {
  for (const id of ['host', 'join', 'mode-coop', 'mode-pk']) {
    const input = $(id);
    if (input) input.disabled = busy;
  }
  if ($('key')) $('key').readOnly = busy;
  if ($('leave-room')) {
    $('leave-room').hidden = !busy;
    $('leave-room').disabled = !busy;
  }
  if ($('copy-code')) $('copy-code').disabled = !busy || role !== 'host' || legacy();
}
function enterDraft() {
  clearTimeout(connectTimeout);
  stage = 'draft';
  void installFrame();
}
async function open(side, spec) {
  if (role || !spec) return;
  role = side;
  ({mode, version} = spec);
  disconnected = false;
  stage = 'connecting';
  lockLobby(true);
  status(side === 'host'
    ? '房间已创建，等' + peerLabel() + '输入相同模式和口令加入。'
    : legacy() ? '正在通过邀请加入房间……' : '正在查找同一模式和口令的房间……');
  const run = ++generation;
  if (side === 'host') { match = newRoomKey(); draft = createDraft(heroIds); }
  else if (!legacy()) helloNonce = newRoomKey();
  // Bound unresolved joins, including the case where there is no real host.
  if (side === 'guest') connectTimeout = setTimeout(() => {
    if (generation === run && stage === 'connecting')
      void close('没找到房主，请确认已建房、模式和口令一致后重试。');
  }, 20000);
  try {
    const { joinRoom } = await import(signalUrl ? SDK.local : SDK.public);
    if (generation !== run) return;
    const config = { appId:spec.appId, password:spec.password, identity:'none', maxUsers:2, trickleIce:true };
    if (signalUrl) config.relayConfig = { urls:[signalUrl] };
    if (testing?.iceServers) config.rtcConfig = { iceServers:testing.iceServers, iceTransportPolicy:testing.iceTransportPolicy ?? 'all' };
    wireRoom(joinRoom(config, spec.roomId), side, run);
  } catch {
    if (generation === run) {
      void close(side === 'host' ? '开房失败，请重试。' : '加入失败，请重试。');
    }
  }
}
function wireRoom(current, side, run) {
  room = current;
  control = current.makeAction('game-ctrl');
  inputs = current.makeAction('game-input');
  snapshots = current.makeAction('game-snap');
  const fresh = () => room === current && generation === run;
  const rightRoom = msg => msg?.v === version && (legacy() || msg.mode === mode);
  const valid = (msg, from) => fresh() && rightRoom(msg) && from === peer && msg.match === match && !disconnected;
  current.onPeerJoin(({ peerId }) => {
    if (!fresh() || peer || disconnected) return;
    if (side === 'guest') {
      if (legacy()) { peer = peerId; void safeSend(control, { kind:'hello' }); }
      else void safeSend(control, {kind:'hello', nonce:helloNonce}, peerId);
    } else if (!legacy()) {
      void safeSend(control, {kind:'room-host'}, peerId);
    }
  }, { replay:true });
  control.onMessage((msg, { peerId: from }) => {
    if (!fresh() || !rightRoom(msg) || disconnected) return;
    if (side === 'host' && stage === 'connecting' && !legacy() && msg.kind === 'room-host') {
      status('检测到相同口令的另一个房主。请取消并换一个口令。');
      return;
    }
    if (side === 'host' && msg.kind === 'hello' && !started && (!peer || peer === from)) {
      if (legacy()) {
        peer = from;
        void safeSend(control, {kind:'welcome'});
        enterDraft();
      } else if (stage === 'connecting' && roomKeyOk(msg.nonce) &&
                 (!pending || pending.from === from || pending.expires < performance.now())) {
        pending = {from, nonce:msg.nonce, expires:performance.now()+10000};
        void safeSend(control, {kind:'welcome', nonce:msg.nonce}, from);
      }
      return;
    }
    if (side === 'guest' && stage === 'connecting' && msg.kind === 'welcome' && !match &&
        roomKeyOk(msg.match) && (legacy() ? from === peer : msg.nonce === helloNonce)) {
      peer = from;
      match = msg.match;
      if (!legacy()) void safeSend(control, {kind:'ack', nonce:helloNonce});
      enterDraft();
      return;
    }
    if (side === 'host' && !legacy() && stage === 'connecting' && msg.kind === 'ack' &&
        msg.match === match && pending?.from === from && msg.nonce === pending.nonce &&
        pending.expires >= performance.now()) {
      peer = from;
      pending = null;
      enterDraft();
      return;
    }
    if (!valid(msg, from)) return;
    if (side === 'host' && msg.kind === 'pick' && !started) {
      try {
        const result = acceptPick(msg.heroId, 'guest');
        if (!result.ok) void safeSend(control, {kind:'pick-rejected', reason:result.reason});
      } catch (error) { notice('开局失败，请重新建房。'); record('host-start-error', {error:error.message}); }
    }
    if (side === 'guest' && msg.kind === 'draft' && !started) picks = msg.picks;
    if (side === 'guest' && msg.kind === 'pick-rejected' && !started) rejectPick(msg.reason);
    if (side === 'guest' && msg.kind === 'start' && !started) bootGuest(msg.picks);
  });
  inputs.onMessage((msg, { peerId:from }) => {
    if (!valid(msg, from) || side !== 'host' || !host || !started) return;
    const ok = host.enqueue('guest', msg.packet);
    if (ok === true || ok?.ok) record('input-accepted', {seq:msg.packet.seq, type:msg.packet.command?.type, tick});
    else rejected++;
  });
  snapshots.onMessage((msg, { peerId:from }) => {
    if (side === 'guest' && valid(msg, from)) tryAccept(msg);
  });
  current.onPeerLeave(({ peerId }) => {
    if (!fresh()) return;
    if (pending?.from === peerId) pending = null;
    if (peerId !== peer) return;
    disconnected = true; route = null;
    host?.dropGuest?.();
    if (pickWait) rejectPick('disconnected');
    if (!frame) { void close(peerLabel() + '已断开，请重新加入。'); return; }
    notice(peerLabel() + '已断开，本局请返回并重新开房。');
  });
  current.onError(error => {
    if (!fresh()) return;
    record('transport-error', {code:error.code || 'unknown'});
    if (!peer) status('正在尝试连接信令；若一直未连接，请检查网络后重试。');
  });
  poll = setInterval(() => { void inspectPair().catch(() => {}); }, 350);
}
async function close(message='已离开联机房间。') {
  generation++;
  clearInterval(poll);
  clearTimeout(connectTimeout);
  if (pickWait) rejectPick('disconnected');
  frame?.remove(); frame = null;
  const existing = room;
  room = role = peer = match = host = guest = route = picks = newestFrame = requested = draft = null;
  mode = version = helloNonce = pending = null;
  resultLog = []; metrics.bytesMax = 0;
  started = disconnected = inFlight = false;
  tick = seq = sent = received = submitted = rejected = accumulator = 0; lastSentTick = remoteTick = -1;
  lastRx = lastStickAt = -Infinity; inputVec = null;
  history.replaceState(null, '', location.pathname + location.search);
  $('lobby').hidden = false; lockLobby(false); $('copy').disabled = true; $('invite').value = '';
  notice(''); stage = 'lobby'; status(message);
  if (existing) await existing.leave().catch(() => {});
}
window.coopGame = Object.freeze({ view: () => structuredClone({
  role, mode, roomCodeMode:role ? legacy() ? 'legacy' : 'manual' : null, stage, picks, seats:GAME_SEATS,
  viewTeam:role==='host'&&host ? host.world.player.team : guest?.world.player?.team??null,
  route, hostTick:host ? tick : null,
  guestTick:guest ? remoteTick : null, renderedTick:guest?.renderedTick ?? null,
  received, sent, submitted, rejected,
  hostId:host?.hostId ?? null, guestId:host?.guestId ?? null, lastApplied:host?.lastApplied ?? null,
  events:resultLog, bytesMax:metrics.bytesMax, disconnected,
}) });
function manual(side) {
  if (role) return;
  const key = $('key'), code = normalizeRoomCode(key?.value);
  if (!code) {
    status('请输入 4–32 位英文字母或数字作为口令，例如 1234。');
    key?.focus();
    return;
  }
  const chosen = $('mode-pk')?.checked ? 'pk' : 'coop';
  void codeRoom(chosen, code).then(spec => open(side, spec)).catch(() => {
    if (!role) status('口令房间需要 HTTPS 或本地安全环境。');
  });
}
$('host').onclick = () => manual('host');
if ($('join')) $('join').onclick = () => manual('guest');
if ($('leave-room')) $('leave-room').onclick = () => { void close(); };
if ($('copy-code')) $('copy-code').onclick = async () => {
  try { await navigator.clipboard.writeText(normalizeRoomCode($('key').value)); }
  catch { $('key').select(); }
};
$('copy').onclick = async () => {
  try { await navigator.clipboard.writeText($('invite').value); }
  catch { $('invite').select(); }
};
window.addEventListener('pagehide', () => { void room?.leave().catch(() => {}); });
lockLobby(false);
const invitation = legacyRoom(keyFromURL());
if (invitation) {
  $('invite').value = location.href;
  $('copy').disabled = false;
  void open('guest', invitation);
}
