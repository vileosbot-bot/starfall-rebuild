import { HEROES } from './sim.js';
import { LEGACY_GAME_VERSION, GAME_SEATS, codeRoom, legacyRoom, normalizeRoomCode, roomKeyOk,
  newRoomKey, createDraft, picksConflict, modeOk, DEFAULT_GAME_DIFFICULTY, gameDifficultyOk } from './coop-game-lobby.js';
import { makeHostGame, makeGuestGame } from './coop-game-world.js';

const SDK = {
  public: 'https://esm.sh/trystero@0.27.0/es2022/trystero.bundle.mjs',
  local: 'https://esm.sh/@trystero-p2p/ws-relay@0.27.0/es2022/ws-relay.bundle.mjs',
};
const $ = id => document.getElementById(id);
const heroIds = HEROES.map(h => h.id), fixed = 1 / 30;
const SNAPSHOT_GRACE_MS = 1500, RECONNECT_GRACE_MS = 12000, RESUME_RETRY_MS = 900;
const testing = window.__COOP_NETWORK_TEST;
delete window.__COOP_NETWORK_TEST;
const signalUrl = testing?.signalUrl;
if (signalUrl && !/^ws:\/\/(127\.0\.0\.1|localhost):[0-9]+\/?$/.test(signalUrl)) throw Error('非回环测试信令');

let lobbySide, submitting = false, closing = false, role, stage = 'lobby', room, control, inputs, snapshots, peer, match, frame;
let mode, version, helloNonce, pending, connectTimeout;
const conflictedHosts = new Set();
let host, guest, draft, pickWait, requested, picks, seq = 0, tick = 0, remoteTick = -1;
let lastRx = -Infinity, lastSentTick = -1, accumulator = 0, generation = 0;
let inFlight = false, wireEpoch = 0, poll, route, newestFrame, started = false, disconnected = false;
let connectionListener, connection = { state:'ready', text:'' };
let recoveryDeadline = 0, recoveryTimer, resumeNonce, lastResumeAt = -Infinity;
let resultLog = [], rejected = 0, sent = 0, received = 0, submitted = 0, inputVec = null;
let lastStickAt = -Infinity;
let guestDifficulty = DEFAULT_GAME_DIFFICULTY, difficultyListener;
let hostAutoBuy = false, guestAutoBuy = false;
const roomDifficulty = () => (role === 'host' ? draft?.difficulty : guestDifficulty) ?? DEFAULT_GAME_DIFFICULTY;
const difficultyLocked = () => role !== 'host' || draft?.hostConfirmed || started;
function refreshDifficulty() {
  difficultyListener?.(roomDifficulty(), difficultyLocked());
}
function syncDraft() {
  void safeSend(control, { kind:'draft', picks, difficulty:roomDifficulty() });
  refreshDifficulty();
}
const metrics = { bytesMax: 0 };
function status(text) { $('status').textContent = text; }
function notice(text) { $('notice').textContent = text; $('notice').hidden = !text; }
function connectionStatus(state, text='') {
  if (connection.state === state && connection.text === text) return;
  connection = {state,text};
  notice(connectionListener ? '' : text);
  connectionListener?.(connection);
}
const roomWinner = () => host?.world.winner || guest?.world.winner;
function clearRecovery() {
  clearTimeout(recoveryTimer); recoveryTimer = undefined;
  recoveryDeadline = 0; resumeNonce = null; lastResumeAt = -Infinity;
}
function resetTransport() {
  wireEpoch++; inFlight = false; inputVec = null; lastStickAt = -Infinity;
}
function record(type, detail = {}) {
  resultLog = [...resultLog.slice(-39), { type, ...detail }];
}
const keyFromURL = () => new URLSearchParams(location.hash.slice(1)).get('invite');
const legacy = () => version === LEGACY_GAME_VERSION;
const peerLabel = () => mode === 'pk' ? '对手' : '队友';
const send = (action, data, target=peer) => target && action.send({
  v:version, match, ...(!legacy() && mode ? {mode} : {}), ...data,
}, { target });
async function safeSend(action, data, target) {
  const run = generation;
  try { await send(action, data, target); return true; }
  catch {
    if (run === generation) record('send-failed', { kind:data.kind || 'packet' });
    return false;
  }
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
  const run = generation, epoch = wireEpoch;
  const target = peer, tickAtSend = tick;
  Promise.resolve().then(() => {
    if (generation !== run || wireEpoch !== epoch || peer !== target || disconnected) return;
    return send(snapshots, { tick:tickAtSend, value, picks, difficulty:roomDifficulty() });
  }).then(() => {
    if (generation !== run || wireEpoch !== epoch || peer !== target || disconnected) return;
    lastSentTick = tickAtSend;
    sent++;
  }).catch(() => { if (generation === run && wireEpoch === epoch) record('snapshot-send-failed'); }).finally(() => {
    if (generation !== run || wireEpoch !== epoch) return;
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
  const difficulty = roomDifficulty();
  host = makeHostGame({ seed: seed[0], hostHero: picks.host, guestHero: picks.guest, mode, difficulty, hostAutoBuy, guestAutoBuy });
  started = true;
  stage = 'live';
  record('draft-locked', { ...picks });
  void safeSend(control, { kind: 'start', picks, difficulty });
  if (pickWait) { pickWait.resolve(host.world); pickWait = null; }
  publish();
}
function acceptPick(hero, seat, autoBuy = false) {
  const result = draft.pick(seat, hero);
  if (!result.ok) return result;
  if (seat === 'host') hostAutoBuy = autoBuy === true;
  else guestAutoBuy = autoBuy === true;
  picks = draft.picks;
  syncDraft();
  settleHost();
  return result;
}
function rejectPick(reason) {
  const error = new Error(reason === 'taken-pick' ? '这名英雄已被' + peerLabel() + '选中，请换一位。' :
    reason === 'disconnected' ? peerLabel() + '已断开。' : '选人未能确认。');
  if (pickWait) { pickWait.reject(error); pickWait = null; }
  requested = null;
}
function bootGuest(picked, difficulty) {
  if (!picked || picked.guest !== requested || picksConflict(mode, picked.host, picked.guest) ||
      !heroIds.includes(picked.guest) || !heroIds.includes(picked.host)) return;
  picks = { host: picked.host, guest: picked.guest };
  if (difficulty === undefined) difficulty = DEFAULT_GAME_DIFFICULTY;
  if (!gameDifficultyOk(difficulty)) return;
  guestDifficulty = difficulty;
  refreshDifficulty();
  guest ||= makeGuestGame({ guestHero:picks.guest, mode, legacy:legacy(), difficulty });
  if (newestFrame) {
    const buffered = newestFrame; newestFrame = null;
    tryAccept(buffered);
  }
}
function tryAccept(message) {
  if (!Number.isSafeInteger(message.tick) || message.tick <= remoteTick || message.value?.tick !== message.tick) return;
  if (!guest) {
    if (!newestFrame || newestFrame.tick < message.tick) newestFrame = message;
    // Data channels can deliver the first full snapshot before the START
    // control packet (or the initial control send can fail). The same
    // authoritative peer and draft identity are already checked above.
    if (pickWait && message.picks) bootGuest(message.picks,message.difficulty);
    return;
  }
  const arrivedAt = performance.now();
  if (guest.accept(message.value, arrivedAt) === false) return;
  remoteTick = message.tick;
  lastRx = arrivedAt;
  received++;
  if (connection.state === 'stalled' || guest.world.winner) connectionStatus('ready');
  if (pickWait) {
    started = true; stage = 'live';
    pickWait.resolve(guest.world); pickWait = null;
  }
}
function usable() {
  return started && !disconnected && connection.state === 'ready' && !!peer &&
    (role === 'host' ? !host.world.winner : !guest.world.winner && performance.now() - lastRx < SNAPSHOT_GRACE_MS);
}
function enqueue(command) {
  if (!usable() || !command || typeof command !== 'object') return { ok:false, message:'联机尚未就绪' };
  const packet = { seq: ++seq, tick: role === 'host' ? tick : remoteTick, command };
  if (role === 'host') {
    const accepted = host.enqueue('host', packet);
    return typeof accepted === 'object' ? accepted : { ok: accepted !== false };
  }
  submitted++;
  guest.localInput(packet, performance.now());
  void safeSend(inputs, { packet });
  return { ok:true, pending:true };
}
window.__starfallCoopBridge = {
  get role() { return role; },
  get mode() { return mode; },
  get team() { return mode === 'pk' && role === 'guest' ? 'red' : 'blue'; },
  get inputSuspended() { return connection.state !== 'ready'; },
  observeConnection(listener) {
    connectionListener = listener;
    notice(''); listener(connection);
  },
  observeDifficulty(listener) {
    difficultyListener = listener;
    refreshDifficulty();
  },
  setDifficulty(value) {
    if (role !== 'host' || disconnected || stage !== 'draft' || !draft?.setDifficulty('host',value)) return false;
    syncDraft();
    return true;
  },
  start({ heroId, autoBuy }) {
    if (disconnected || !peer || !heroIds.includes(heroId) || pickWait || started) return Promise.reject(Error('无法锁定英雄。'));
    return new Promise((resolve, reject) => {
      pickWait = { resolve, reject };
      requested = heroId;
      if (role === 'host') {
        try {
          const result = acceptPick(heroId, 'host', autoBuy);
          if (!result.ok) rejectPick(result.reason);
        } catch (err) { rejectPick('start-failed'); record('host-start-error',{error:err.message}); }
      } else {
        const run = generation, waiting = pickWait;
        void safeSend(control, { kind:'pick', heroId, autoBuy:autoBuy === true }).then(ok => {
          if (!ok && generation === run && pickWait === waiting)
            void close('英雄确认未送达，请重新加入房间。', {retry:true, farewell:true});
        });
      }
    });
  },
  advance(dt, beforeStep) {
    if (!started || disconnected) return 1;
    if (role === 'guest') {
      guest.advance(dt, performance.now());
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
  noteDraw(ms) { if (role === 'guest' && started && !disconnected) guest.noteDraw(ms); },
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
  leave: () => { void close(undefined, {retry:disconnected, farewell:true}); },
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
function updateLobby() {
  const busy = !!role || submitting || closing;
  $('room-entry').hidden = !!lobbySide || busy;
  $('room-form').hidden = !lobbySide;
  $('mode-panel').hidden = lobbySide !== 'host';
  $('room-role').textContent = lobbySide === 'host' ? '新建房间' : '加入房间';
  $('room-submit').textContent = lobbySide === 'host' ? '确认创建' : '确认加入';
  $('room-submit').disabled = busy;
  $('leave-room').textContent = role ? '退出房间' : '取消';
  $('leave-room').disabled = closing;
  for (const id of ['mode-coop','mode-pk']) $(id).disabled = busy || lobbySide !== 'host';
  $('key').readOnly = busy;
  $('copy-code').hidden = lobbySide !== 'host';
  $('copy-code').disabled = role !== 'host' || legacy() || conflictedHosts.size > 0;
}
function chooseSide(side) {
  if (role || submitting || closing) return;
  lobbySide = side;
  updateLobby();
  status(side === 'host' ? '选择对局模式，为本局设置口令。' : '输入房主给出的口令即可加入。');
  $('key').focus();
}
function enterDraft() {
  clearTimeout(connectTimeout);
  stage = 'draft';
  void installFrame();
}
function showHostWaiting() {
  updateLobby();
  status('房间已创建，等' + peerLabel() + '输入相同口令加入。');
}
async function open(side, spec, chosenMode) {
  if (role || closing || !spec || (side === 'host' && !modeOk(chosenMode))) return;
  conflictedHosts.clear();
  role = side;
  version = spec.version;
  mode = legacy() ? spec.mode : side === 'host' ? chosenMode : null;
  disconnected = false;
  stage = 'connecting';
  if (side === 'host') showHostWaiting();
  else {
    updateLobby();
    status(legacy() ? '正在通过邀请加入房间……' : '正在按口令查找房间……');
  }
  const run = ++generation;
  if (side === 'host') { match = newRoomKey(); draft = createDraft(heroIds, mode); }
  else if (!legacy()) helloNonce = newRoomKey();
  // Bound unresolved joins, including the case where there is no real host.
  if (side === 'guest') connectTimeout = setTimeout(() => {
    if (generation === run && stage === 'connecting')
      void close('未能加入。请确认房间已创建、口令一致且有空位；若口令相同请换一个。', {retry:true});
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
// Before either side gets a World, losing the guest never locks the old hero
// choices or forces the host to send a new passcode.
function resetHostDraft() {
  const keepDifficulty = roomDifficulty();
  if (pickWait) rejectPick('disconnected');
  frame?.remove(); frame = null;
  difficultyListener = connectionListener = null;
  pending = peer = requested = picks = null;
  route = null; disconnected = false; clearRecovery();
  match = newRoomKey(); draft = createDraft(heroIds, mode);
  hostAutoBuy = guestAutoBuy = false;
  draft.setDifficulty('host', keepDifficulty);
  stage = 'connecting';
  connectionStatus('ready');
  $('lobby').hidden = false; updateLobby();
  status(peerLabel() + '已离开，仍可用原口令重新加入；双方重新选英雄。');
}
function losePeer(explicit) {
  if (!started && !guest) {
    if (role === 'host' && stage === 'draft') resetHostDraft();
    else void close('房主已离开，请重新加入房间。', {retry:true});
    return;
  }
  if (disconnected && !explicit) return;
  disconnected = true; route = null;
  resetTransport(); host?.dropGuest?.(); guest?.resetPlayback();
  clearRecovery();
  if (explicit) {
    stage = 'interrupted';
    if (roomWinner()) connectionStatus('ready');
    else connectionStatus('lost', peerLabel() + '已离开，本局中断，不计胜负。');
    return;
  }
  recoveryDeadline = performance.now() + RECONNECT_GRACE_MS;
  if (!roomWinner()) connectionStatus('reconnecting', peerLabel() + '连接中断，正在等待原玩家恢复。');
  const run = generation;
  recoveryTimer = setTimeout(() => {
    if (generation !== run || !disconnected) return;
    clearRecovery(); stage = 'interrupted';
    if (!roomWinner()) connectionStatus('lost', '本局连接未恢复，不计胜负。请返回大厅重新开房。');
  }, RECONNECT_GRACE_MS);
}
const canResume = () => (started || !!guest) && (!disconnected || recoveryDeadline > performance.now());
function attemptResume() {
  const now = performance.now();
  if (disconnected && resumeNonce && canResume() && now - lastResumeAt >= RESUME_RETRY_MS) {
    lastResumeAt = now;
    void safeSend(control, {kind:'resume', nonce:resumeNonce}, peer);
  }
}
function restorePeer() {
  if (!disconnected) return;
  clearRecovery(); resetTransport();
  disconnected = false;
  record('reconnected');
  if (role === 'host') {
    lastSentTick = -1;
    connectionStatus('ready');
    publish();
  } else {
    connectionStatus('stalled', '正在同步房主画面…');
  }
}
function watchSnapshots() {
  if (role === 'guest' && started && !disconnected && !roomWinner() &&
      performance.now() - lastRx >= SNAPSHOT_GRACE_MS && connection.state !== 'stalled') {
    guest.resetPlayback();
    inputVec = null; lastStickAt = -Infinity;
    connectionStatus('stalled', '暂未收到房主画面，正在等待同步。');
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
  let waitingForReady = false;
  current.onPeerJoin(({ peerId }) => {
    if (!fresh()) return;
    if (side === 'host' && !legacy() && !disconnected && peerId !== peer)
      void safeSend(control, {kind:'room-host'}, peerId);
    if (peer) {
      // Trystero retains the peer ID for a transport rejoin within the same
      // room instance. A newly opened tab knows only the shared room code;
      // it is not the seat and never receives the existing match identity.
      if (peerId === peer && disconnected && canResume()) {
        resumeNonce ||= newRoomKey();
        attemptResume();
      }
      return;
    }
    if (disconnected) return;
    if (side === 'guest') {
      if (legacy()) { peer = peerId; void safeSend(control, { kind:'hello' }); }
      else void safeSend(control, {kind:'hello', nonce:helloNonce}, peerId);
    }
  }, { replay:true });
  control.onMessage((msg, { peerId: from }) => {
    if (!fresh() || msg?.v !== version) return;
    const sameSeat = from === peer && rightRoom(msg) && msg.match === match;
    if (sameSeat && msg.kind === 'leave') {
      if (side === 'guest' && started && msg.final?.value?.winner) tryAccept(msg.final);
      losePeer(true);
      return;
    }
    if (sameSeat && msg.kind === 'resume' && canResume() && roomKeyOk(msg.nonce)) {
      // Reply on the currently connected channel, bound to the original
      // peer and random match ID rather than just reusing the room code.
      void safeSend(control, {kind:'resume-ack', nonce:msg.nonce}, from).then(ok => {
        if (!ok || !fresh() || from !== peer || !canResume()) return;
        if (disconnected) restorePeer();
        else if (side === 'host') {
          // The far end may have lost its route while this side saw no
          // disconnect, even after the terminal tick was already sent.
          resetTransport(); lastSentTick = -1; publish();
        }
      });
      return;
    }
    if (sameSeat && msg.kind === 'resume-ack' && canResume() && resumeNonce && msg.nonce === resumeNonce) {
      restorePeer();
      return;
    }
    if (disconnected) return;
    if (side === 'host' && stage === 'connecting' && !legacy() && msg.kind === 'room-host' && modeOk(msg.mode)) {
      conflictedHosts.add(from);
      if (pending) {
        void safeSend(control, {kind:'room-conflict', nonce:pending.nonce}, pending.from);
        pending = null;
      }
      updateLobby();
      status('检测到相同口令的另一个房主。请退出并换一个口令。');
      return;
    }
    if (side === 'host' && msg.kind === 'hello' && !started && (!peer || peer === from)) {
      if (legacy()) {
        peer = from;
        void safeSend(control, {kind:'welcome', difficulty:roomDifficulty()});
        enterDraft();
      } else if (stage === 'connecting' && roomKeyOk(msg.nonce)) {
        if (conflictedHosts.size) void safeSend(control, {kind:'room-conflict', nonce:msg.nonce}, from);
        else if (!pending || pending.from === from || pending.expires < performance.now()) {
          pending = {from, nonce:msg.nonce, expires:performance.now()+10000};
          void safeSend(control, {kind:'welcome', nonce:msg.nonce, difficulty:roomDifficulty(), readyAck:true}, from);
        }
      }
      return;
    }
    if (side === 'guest' && stage === 'connecting' && !legacy() && msg.kind === 'room-conflict' &&
        msg.nonce === helloNonce && modeOk(msg.mode) && (!peer || (from === peer && msg.match === match))) {
      void close('发现多个房主使用同一口令。请与房主换一个口令后再加入。', {retry:true});
      return;
    }
    if (side === 'guest' && stage === 'connecting' && msg.kind === 'welcome' && !match &&
        roomKeyOk(msg.match) && (legacy() ? from === peer : msg.nonce === helloNonce && modeOk(msg.mode))) {
      peer = from;
      if (!legacy()) mode = msg.mode;
      match = msg.match;
      if (gameDifficultyOk(msg.difficulty)) guestDifficulty = msg.difficulty;
      // Older manual hosts do not advertise this additive confirmation.
      waitingForReady = !legacy() && msg.readyAck === true;
      if (!legacy()) void safeSend(control, {kind:'ack', nonce:helloNonce});
      if (!waitingForReady) enterDraft();
      return;
    }
    if (side === 'host' && !legacy() && stage === 'connecting' && msg.kind === 'ack' &&
        !conflictedHosts.size && rightRoom(msg) && msg.match === match && pending?.from === from &&
        msg.nonce === pending.nonce && pending.expires >= performance.now()) {
      peer = from;
      pending = null;
      enterDraft();
      void safeSend(control, {kind:'ready', nonce:msg.nonce});
      return;
    }
    if (!valid(msg, from)) return;
    if (side === 'guest' && waitingForReady && stage === 'connecting' && msg.kind === 'ready' && msg.nonce === helloNonce) {
      waitingForReady = false;
      enterDraft();
      return;
    }
    if (side === 'host' && msg.kind === 'pick' && !started) {
      try {
        const result = acceptPick(msg.heroId, 'guest', msg.autoBuy);
        if (!result.ok) void safeSend(control, {kind:'pick-rejected', reason:result.reason});
      } catch (error) { notice('开局失败，请重新建房。'); record('host-start-error', {error:error.message}); }
    }
    if (side === 'guest' && msg.kind === 'draft' && !guest) {
      picks = msg.picks;
      if (gameDifficultyOk(msg.difficulty)) {
        guestDifficulty = msg.difficulty;
        refreshDifficulty();
      }
    }
    if (side === 'guest' && msg.kind === 'pick-rejected' && !started) rejectPick(msg.reason);
    if (side === 'guest' && msg.kind === 'start' && !started) bootGuest(msg.picks, msg.difficulty);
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
    if (conflictedHosts.delete(peerId) && !conflictedHosts.size && side === 'host' && stage === 'connecting' && !peer) showHostWaiting();
    if (peerId !== peer) return;
    losePeer(false);
  });
  current.onError(error => {
    if (!fresh()) return;
    record('transport-error', {code:error.code || 'unknown'});
    if (!peer && !conflictedHosts.size) status('正在尝试连接信令；若一直未连接，请检查网络后重试。');
  });
  poll = setInterval(() => { attemptResume(); watchSnapshots(); void inspectPair().catch(() => {}); }, 350);
}
async function close(message='已离开联机房间。', {retry=false, farewell=false}={}) {
  if (closing) return;
  closing = true;
  const existing = room;
  const retrySide = retry && !legacy() ? role || lobbySide : null;
  let leaving;
  if (farewell && existing && peer) {
    const value = host?.world.winner ? host.snapshot('guest') : null;
    leaving = safeSend(control, {kind:'leave', ...(value ? {final:{tick:value.tick,value}} : {})}, peer);
  }
  generation++; resetTransport(); clearRecovery();
  clearInterval(poll);
  clearTimeout(connectTimeout);
  if (pickWait) rejectPick('disconnected');
  frame?.remove(); frame = null; difficultyListener = connectionListener = null; guestDifficulty = DEFAULT_GAME_DIFFICULTY;
  room = role = peer = match = host = guest = route = picks = newestFrame = requested = draft = null;
  mode = version = helloNonce = pending = null;
  conflictedHosts.clear();
  resultLog = []; metrics.bytesMax = 0;
  started = disconnected = inFlight = false;
  hostAutoBuy = guestAutoBuy = false;
  tick = seq = sent = received = submitted = rejected = accumulator = 0; lastSentTick = remoteTick = -1;
  lastRx = lastStickAt = -Infinity; inputVec = null;
  history.replaceState(null, '', location.pathname + location.search);
  lobbySide = retrySide; submitting = false;
  $('lobby').hidden = false; updateLobby(); $('copy').disabled = true; $('invite').value = '';
  connectionStatus('ready'); notice(''); stage = 'closing'; status(message);
  try {
    // A fast retry must not race teardown for the same Trystero room key.
    if (leaving) {
      let timer;
      try { await Promise.race([leaving, new Promise(resolve=>{timer=setTimeout(resolve,350);})]); }
      finally { clearTimeout(timer); }
    }
    if (existing) await existing.leave().catch(() => {});
  } finally {
    closing = false; stage = 'lobby'; updateLobby();
  }
}
window.coopGame = Object.freeze({ view: () => structuredClone({
  role, mode, difficulty:role ? roomDifficulty() : null, roomCodeMode:role ? legacy() ? 'legacy' : 'manual' : null, stage, picks, seats:GAME_SEATS,
  viewTeam:role==='host'&&host ? host.world.player.team : guest?.world.player?.team??null,
  route, connection:connection.state, hostTick:host ? tick : null,
  guestTick:guest ? remoteTick : null, renderedTick:guest?.renderedTick ?? null, playback:guest?.telemetry() ?? null,
  received, sent, submitted, rejected,
  hostId:host?.hostId ?? null, guestId:host?.guestId ?? null, lastApplied:host?.lastApplied ?? null,
  events:resultLog, bytesMax:metrics.bytesMax, disconnected,
}) });
async function manual() {
  const side = lobbySide;
  if (!side || role || submitting || closing) return;
  const key = $('key'), code = normalizeRoomCode(key.value);
  if (!code) {
    status('请输入 4–32 位英文字母或数字作为口令，例如 1234。');
    key.focus();
    return;
  }
  const chosen = side === 'host' ? ($('mode-pk').checked ? 'pk' : 'coop') : undefined;
  const run = generation;
  submitting = true;
  updateLobby();
  try {
    const spec = await codeRoom(code);
    if (generation === run) {
      submitting = false;
      void open(side, spec, chosen);
    }
  } catch {
    if (generation === run && !role) status('口令房间需要 HTTPS 或本地安全环境。');
  } finally {
    if (generation === run) {
      submitting = false;
      updateLobby();
    }
  }
}
$('room-form').onsubmit = event => { event.preventDefault(); void manual(); };
$('host').onclick = () => chooseSide('host');
$('join').onclick = () => chooseSide('guest');
$('leave-room').onclick = () => { void close(undefined, {farewell:true}); };
if ($('copy-code')) $('copy-code').onclick = async () => {
  try { await navigator.clipboard.writeText(normalizeRoomCode($('key').value)); }
  catch { $('key').select(); }
};
$('copy').onclick = async () => {
  try { await navigator.clipboard.writeText($('invite').value); }
  catch { $('invite').select(); }
};
window.addEventListener('pagehide', () => { void room?.leave().catch(() => {}); });
window.addEventListener('pageshow', event => {
  // Back/forward cache restores the JavaScript object but its old SDK room was
  // already left on pagehide. Present a usable lobby instead of a dead iframe.
  if (event.persisted && role) void close('已回到联机大厅，请重新加入房间。', {retry:true});
});
updateLobby();
const invitation = legacyRoom(keyFromURL());
if (invitation) {
  $('invite').value = location.href;
  $('copy').disabled = false;
  lobbySide = 'guest';
  void open('guest', invitation);
}
