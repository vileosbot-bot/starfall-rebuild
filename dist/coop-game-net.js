import { HEROES } from './sim.js';
import { GAME_VERSION, GAME_SEATS, codeRoom, normalizeRoomCode, roomKeyOk,
  newRoomKey, createDraft, picksConflict, modeOk, DEFAULT_GAME_DIFFICULTY, gameDifficultyOk } from './coop-game-lobby.js';
import { makeHostGame, makeGuestGame } from './coop-game-world.js';
import { makeRoomDisplay } from './coop-game-display.js';
import { SNAPSHOT_CODEC, SNAPSHOT_WIRE_LIMIT, SNAPSHOT_DECODE_LIMIT, decodeSnapshotWire, hasSnapshotCodec, isSnapshotBinary,
  makeSnapshotCodecState, snapshotActionBytes, prepareSnapshotWire, sendSnapshotWire } from './coop-game-codec.js';

const SDK = {
  public: 'https://esm.sh/trystero@0.27.0/es2022/trystero.bundle.mjs',
  local: 'https://esm.sh/@trystero-p2p/ws-relay@0.27.0/es2022/ws-relay.bundle.mjs',
};
const $ = id => document.getElementById(id);
const embeddedRoom = (() => {
  try { return window.frameElement && window.parent.__starfallMobileRoom; } catch { return null; }
})();
const roomDisplay = embeddedRoom?.display(window.frameElement) ||
  (document.documentElement ? makeRoomDisplay(document.documentElement) : null);
let displayListener;
if (roomDisplay) {
  $('room-display').onclick = event => { if (event.isTrusted) roomDisplay.toggle(); };
  roomDisplay.observe(({active,enabled,optedOut,phase,rotate}) => {
    const bar = $('room-display-bar'), button = $('room-display'), note = $('room-display-note');
    button.hidden = !enabled;
    button.textContent = active ? '退出全屏' : '进入全屏';
    button.setAttribute('aria-pressed', String(active));
    note.textContent = rotate ? '请手动转为' + (rotate === 'portrait' ? '竖屏' : '横屏') :
      !enabled ? '当前浏览器不支持全屏，可继续游玩。' :
      !active && !optedOut ? '轻点恢复全屏' : '';
    note.hidden = !note.textContent;
    document.body.dataset.roomDisplayPhase = phase;
    bar.hidden = active && phase === 'battle' && !rotate;
    displayListener?.();
  });
  if (embeddedRoom) $('back-single').onclick = event => {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    embeddedRoom.close(window.frameElement);
  };
}
const heroIds = HEROES.map(h => h.id), fixed = 1 / 30;
const SNAPSHOT_EVERY_TICKS = 3; // 15 Hz needs a measured wire-size and weak-link gate.
const SNAPSHOT_GRACE_MS = 1500, RECONNECT_GRACE_MS = 30000, RESUME_RETRY_MS = 900;
const testing = window.__COOP_NETWORK_TEST;
delete window.__COOP_NETWORK_TEST;
const signalUrl = testing?.signalUrl;
if (signalUrl && !/^ws:\/\/(127\.0\.0\.1|localhost):[0-9]+\/?$/.test(signalUrl)) throw Error('非回环测试信令');

let lobbySide, submitting = false, closing = false, role, stage = 'lobby', room, control, inputs, snapshots, peer, match, frame;
let mode, helloNonce, pending, connectTimeout;
const localSnapshotCodec=hasSnapshotCodec();
let peerSnapshotCodec=false;
const snapshotTx=makeSnapshotCodecState(),snapshotRx=makeSnapshotCodecState();
const conflictedHosts = new Set();
let host, guest, draft, pickWait, requested, picks, seq = 0, tick = 0, remoteTick = -1;
let lastRx = -Infinity, lastSentTick = -1, accumulator = 0, generation = 0;
let inFlightTick = -1, pendingPublishTick = -1, wireEpoch = 0, poll, route, newestFrame, started = false, disconnected = false;
let snapshotListener, inputEpochListener, connectionListener, connection = { state:'ready', text:'' };
let recoveryDeadline = 0, recoveryTimer, resumeNonce, lastResumeAt = -Infinity, redialAttempted = false;
let resultLog = [], rejected = 0, sent = 0, received = 0, submitted = 0, inputVec = null;
let lastStickAt = -Infinity;
// A payload prepared for a previous live transport must not become a new
// command when the same seat resumes. Older clients cannot echo an epoch:
// after a reset, accept them only past the last pre-resume authority tick.
let guestInputEpoch = null, legacyInputFloor = -1, acknowledgedResume = null;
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
// Bounded rolling histograms are diagnostic only; no per-packet logs or
// growing buffers are needed to inspect transport pressure during a match.
const samples = () => {
  const data = new Float64Array(256);
  let next = 0, count = 0, max = 0;
  return {
    add(value) {
      if (!Number.isFinite(value) || value < 0) return;
      data[next] = value;
      next = (next + 1) % data.length;
      count = Math.min(count + 1, data.length);
      max = Math.max(max, value);
    },
    summary() {
      const values = data.slice(0, count).sort();
      const at = q => count ? +values[Math.ceil(count * q) - 1].toFixed(2) : null;
      return { count, p50:at(.5), p95:at(.95), max:count ? +max.toFixed(2) : null };
    },
  };
};
const newPublishMetrics = () => ({
  attempts:0, inFlightSkipped:0, overwritten:0, refused:0, failed:0,
  prepareMs:samples(), sendPromiseMs:samples(), rawBytes:samples(), wireBytes:samples(),
  entities:samples(), effects:samples(), codecs:{},
  receiveRawBytes:samples(), receiveWireBytes:samples(), receiveEntities:samples(), receiveEffects:samples(),
});
let metrics = newPublishMetrics();
function publishMetrics() {
  return {
    cadenceTicks:SNAPSHOT_EVERY_TICKS,
    attempts:metrics.attempts, inFlightSkipped:metrics.inFlightSkipped, overwritten:metrics.overwritten,
    refused:metrics.refused, failed:metrics.failed, inFlightTick, pendingTick:pendingPublishTick,
    codecs:{...metrics.codecs},
    ...Object.fromEntries(['prepareMs','sendPromiseMs','rawBytes','wireBytes','entities','effects',
      'receiveRawBytes','receiveWireBytes','receiveEntities','receiveEffects']
      .map(k => [k, metrics[k].summary()])),
  };
}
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
  recoveryDeadline = 0; resumeNonce = null; lastResumeAt = -Infinity; redialAttempted = false;
}
function resetTransport() {
  wireEpoch++; inFlightTick = pendingPublishTick = -1; inputVec = null; lastStickAt = -Infinity;
  snapshotTx.reset(); snapshotRx.reset();
  guestInputEpoch = null; legacyInputFloor = host ? tick : -1;
}
function record(type, detail = {}) {
  resultLog = [...resultLog.slice(-39), { type, ...detail }];
}
const peerLabel = () => mode === 'pk' ? '对手' : '队友';
const send = (action, data, target=peer) => target && action.send({
  v:GAME_VERSION, match, ...(mode ? {mode} : {}), ...data,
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
  roomDisplay?.phase('draft');
}
function publish() {
  if (!host || !peer || !started || disconnected || lastSentTick === tick ||
      inFlightTick === tick || pendingPublishTick === tick) return;
  metrics.attempts++;
  if (inFlightTick >= 0) {
    metrics.inFlightSkipped++;
    if (pendingPublishTick >= 0) metrics.overwritten++;
    // Do not construct, compress or queue obsolete world states. The slot
    // merely says that the authority has changed while we were occupied.
    pendingPublishTick = tick;
    return;
  }
  void sendLatestSnapshot();
}
async function sendLatestSnapshot() {
  if (!host || !peer || !started || disconnected || inFlightTick >= 0 || lastSentTick === tick) return;
  const run = generation, epoch = wireEpoch, target = peer, sendingHost = host;
  const valid = () => generation === run && wireEpoch === epoch && peer === target &&
    host === sendingHost && !disconnected;
  const tickAtSend = tick;
  inFlightTick = tickAtSend;
  pendingPublishTick = -1;
  const prepareAt = performance.now();
  try {
    const value = sendingHost.snapshot('guest');
    value.inputEpoch = epoch;
    const outbound = await prepareSnapshotWire({
      v:GAME_VERSION, match, mode, tick:tickAtSend, value, picks, difficulty:roomDifficulty(),
      publishEvery:SNAPSHOT_EVERY_TICKS,
    }, peerSnapshotCodec, snapshotTx);
    if (!valid()) return;
    metrics.prepareMs.add(performance.now() - prepareAt);
    metrics.entities.add(value.entities.length);
    metrics.effects.add(value.effects.length);
    metrics.rawBytes.add(outbound?.rawBytes);
    if (!outbound?.packet) {
      metrics.refused++;
      record('snapshot-size-refused', { tick:tickAtSend, bytes:outbound?.wireBytes, reason:outbound?.reason });
      if (outbound?.codec === 'json' && outbound.reason === 'wire-limit')
        void close('当前对端版本不支持联机画面，请双方刷新后重试。', {retry:true, farewell:true});
      return;
    }
    metrics.wireBytes.add(outbound.wireBytes);
    const codec = outbound.codec;
    metrics.codecs[codec] = (metrics.codecs[codec] || 0) + 1;
    const sentAt = performance.now();
    try {
      await sendSnapshotWire(snapshots, outbound, target);
    } finally {
      if (valid()) metrics.sendPromiseMs.add(performance.now() - sentAt);
    }
    if (!valid()) return;
    outbound.commit?.();
    lastSentTick = tickAtSend;
    sent++;
    snapshotListener?.(sentAt);
  } catch {
    if (valid()) { metrics.failed++; record('snapshot-send-failed', { tick:tickAtSend }); }
  } finally {
    if (valid()) {
      inFlightTick = -1;
      if (pendingPublishTick > tickAtSend) void sendLatestSnapshot();
      else pendingPublishTick = -1;
    }
  }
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
  guest ||= makeGuestGame({ guestHero:picks.guest, mode, difficulty });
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
  const arrivedAt = message.arrivedAt ?? performance.now();
  if (guest.accept(message.value, arrivedAt, message.publishEvery) === false) return;
  metrics.receiveRawBytes.add(message.wireInfo?.rawBytes);
  metrics.receiveWireBytes.add(message.wireInfo?.wireBytes);
  metrics.receiveEntities.add(message.value.entities.length);
  metrics.receiveEffects.add(message.value.effects?.length);
  const epoch = message.value.inputEpoch;
  const nextInputEpoch = Number.isSafeInteger(epoch) && epoch >= 0 ? epoch : null;
  if (guestInputEpoch !== null && nextInputEpoch !== null && nextInputEpoch !== guestInputEpoch) {
    // Only the host may have observed a short physical cut. Invalidate old
    // intent silently, without rebasing C's presentation clock or opening UI.
    inputVec = null; lastStickAt = -Infinity; guest.discardInputIntent?.();
    inputEpochListener?.();
  }
  guestInputEpoch = nextInputEpoch;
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
  void safeSend(inputs, guestInputEpoch === null ? { packet } : { packet, inputEpoch:guestInputEpoch });
  return { ok:true, pending:true };
}
window.__starfallCoopBridge = {
  get role() { return role; },
  get mode() { return mode; },
  get team() { return mode === 'pk' && role === 'guest' ? 'red' : 'blue'; },
  get inputSuspended() { return connection.state !== 'ready'; },
  displayGesture(value) { roomDisplay?.gesture(value); },
  displayOrientation(value) { roomDisplay?.orientation(value); },
  displayPhase(phase) { roomDisplay?.phase(phase); },
  displayToggle() { roomDisplay?.toggle(); },
  displayState() { return roomDisplay?.state(); },
  observeDisplay(listener) { displayListener = listener; listener(); },
  observeSnapshotSend(listener) { snapshotListener = listener; },
  observeInputEpoch(listener) { inputEpochListener = listener; },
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
      if (tick % SNAPSHOT_EVERY_TICKS === 0) publish();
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
    if (role === 'guest' && (x || y) && now-lastStickAt<33) return;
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
  $('copy-code').disabled = role !== 'host' || conflictedHosts.size > 0;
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
  mode = side === 'host' ? chosenMode : null;
  disconnected = false;
  stage = 'connecting';
  if (side === 'host') showHostWaiting();
  else {
    updateLobby();
    status('正在按口令查找房间……');
  }
  const run = ++generation;
  if (side === 'host') { match = newRoomKey(); draft = createDraft(heroIds, mode); }
  else helloNonce = newRoomKey();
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
    const joinCurrentRoom = () => joinRoom(config, spec.roomId);
    wireRoom(joinCurrentRoom(), side, run, joinCurrentRoom);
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
  difficultyListener = snapshotListener = inputEpochListener = connectionListener = null;
  pending = peer = requested = picks = null;
  peerSnapshotCodec=false;
  route = null; disconnected = false; clearRecovery();
  match = newRoomKey(); draft = createDraft(heroIds, mode);
  hostAutoBuy = guestAutoBuy = false;
  draft.setDifficulty('host', keepDifficulty);
  stage = 'connecting';
  connectionStatus('ready');
  $('lobby').hidden = false; roomDisplay?.phase('lobby'); updateLobby();
  status(peerLabel() + '已离开，仍可用原口令重新加入；双方重新选英雄。');
}
function losePeer(explicit) {
  if (!started && !guest) {
    if (role === 'host' && stage === 'draft') resetHostDraft();
    else void close('房主已离开，请重新加入房间。', {retry:true});
    return;
  }
  if (disconnected && !explicit) {
    // A replacement transport can disappear while its RESUME/ACK is still in flight.
    // Invalidate the old nonce and write completions, but never renew the seat deadline.
    resetTransport(); resumeNonce = null; lastResumeAt = -Infinity;
    return;
  }
  disconnected = true; route = null;
  resetTransport(); host?.dropPendingInputs?.(); guest?.resetPlayback();
  clearRecovery();
  if (explicit) {
    stage = 'interrupted';
    if (roomWinner()) connectionStatus('ready');
    else connectionStatus('lost', peerLabel() + '已离开，本局中断，不计胜负。');
    return;
  }
  recoveryDeadline = performance.now() + RECONNECT_GRACE_MS;
  refreshRecoveryNotice(performance.now());
  const run = generation;
  recoveryTimer = setTimeout(() => {
    if (generation !== run || !disconnected) return;
    clearRecovery(); stage = 'interrupted';
    if (!roomWinner()) connectionStatus('lost', '本局连接未恢复，不计胜负。请返回大厅重新开房。');
  }, RECONNECT_GRACE_MS);
}
const canResume = () => (started || !!guest) && (!disconnected || recoveryDeadline > performance.now());
function refreshRecoveryNotice(now) {
  if (!disconnected || recoveryDeadline <= now || roomWinner()) return;
  // Derive from the seat's absolute deadline, not a counter that drifts when a tab is hidden.
  const seconds = Math.ceil((recoveryDeadline - now) / 1000);
  connectionStatus('reconnecting', peerLabel() + '连接中断，正在等待原玩家恢复（剩余 ' + seconds + ' 秒）。');
}
function attemptResume() {
  const now = performance.now();
  refreshRecoveryNotice(now);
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
    // A lost last snapshot has no later tick to replace it. Ask once on
    // entering a stall, without changing seats or the input epoch.
    void safeSend(control,{kind:'check-result'});
  }
}
function wireRoom(current, side, run, joinCurrentRoom) {
  room = current;
  control = current.makeAction('game-ctrl');
  inputs = current.makeAction('game-input');
  snapshots = current.makeAction('game-snap');
  const fresh = () => room === current && generation === run;
  async function redial() {
    if (!disconnected || !canResume() || resumeNonce || redialAttempted || typeof current.getSelf !== 'function') return;
    redialAttempted = true;
    const deadline = recoveryDeadline;
    const seatStillWaiting = () => generation === run && disconnected && recoveryDeadline === deadline && canResume();
    let replacement;
    try {
      const {peerId: originalSelf} = await current.getSelf();
      if (!originalSelf || !fresh() || !seatStillWaiting() || resumeNonce || current.getPeers()[peer]) return;
      room = null;
      resetTransport();
      await current.leave();
      if (!seatStillWaiting()) return;
      // A fresh SDK membership pulses discovery again. The same SDK module
      // and room use the existing ephemeral identity. Confirm this before any
      // match messages; never change the remote peer, match or deadline.
      replacement = room = joinCurrentRoom();
      const {peerId: replacementSelf} = await replacement.getSelf();
      if (room === replacement && seatStillWaiting() && replacementSelf === originalSelf) {
        record('transport-redial');
        wireRoom(replacement, side, run, joinCurrentRoom);
        return;
      }
      if (room === replacement) room = null;
      await replacement.leave();
    } catch {
      if (replacement && room === replacement) {
        room = null;
        await replacement.leave().catch(() => {});
      }
      if (generation === run) record('transport-redial-failed');
    }
  }
  const rightRoom = msg => msg?.v === GAME_VERSION && msg.mode === mode;
  const valid = (msg, from) => fresh() && rightRoom(msg) && from === peer && msg.match === match && !disconnected;
  // Bound the SDK's incoming offer before it begins assembling a payload.
  // Legacy hosts can still send their original JSON, with a separate ceiling.
  const codecHeader=(h,from,terminal=false)=>peerSnapshotCodec&&fresh()&&rightRoom(h)&&from===peer&&h.match===match&&
    (!disconnected||terminal&&canResume())&&h.codec===SNAPSHOT_CODEC&&Number.isSafeInteger(h.tick)&&h.tick>=0;
  snapshots.onReceive?.(({peerId:from,metadata,byteLength})=>side==='guest'&&fresh()&&from===peer&&!disconnected&&
    (metadata===undefined ? !peerSnapshotCodec&&byteLength<=SNAPSHOT_DECODE_LIMIT :
      codecHeader(metadata,from)&&metadata.final!==true&&snapshotActionBytes(byteLength,metadata)<SNAPSHOT_WIRE_LIMIT));
  control.onReceive?.(({peerId:from,metadata,byteLength})=>metadata?.final===true ?
    side==='guest'&&codecHeader(metadata,from,true)&&snapshotActionBytes(byteLength,metadata)<SNAPSHOT_WIRE_LIMIT :
    fresh()&&byteLength<=SNAPSHOT_DECODE_LIMIT);
  let resultResent = false;
  let waitingForReady = false, decodeTail=Promise.resolve(), decodePending=0;
  function receiveBinary(data,meta,from,arrivedAt) {
    const final=meta?.final===true;
    if (!codecHeader(meta,from,final) || snapshotActionBytes(data.byteLength,meta)>=SNAPSHOT_WIRE_LIMIT ||
        (!final && (meta.tick<=remoteTick || decodePending>=12))) return;
    const epoch=wireEpoch;
    const originalSeat=()=>fresh()&&from===peer&&rightRoom(meta)&&meta.match===match;
    const current=()=>originalSeat()&&wireEpoch===epoch&&!disconnected;
    if(final) {
      // A terminal control keyframe is independent of pending data. The
      // original peer may close its RTC channel while gzip is still decoding.
      return decodeSnapshotWire(data,meta,makeSnapshotCodecState(),originalSeat).then(message=>{
        if(!originalSeat())return;
        if(message?.value?.winner)tryAccept({...message,arrivedAt});
        losePeer(true);
      });
    }
    decodePending++;
    return decodeTail=decodeTail.then(async()=>{
      if(!current()||meta.tick<=remoteTick)return;
      const message=await decodeSnapshotWire(data,meta,snapshotRx,current);
      if(message&&current())tryAccept({...message,arrivedAt});
    }).catch(()=>{}).finally(()=>decodePending--);
  }
  current.onPeerJoin(({ peerId }) => {
    if (!fresh()) return;
    if (side === 'host' && !disconnected && peerId !== peer)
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
    if (side === 'guest') void safeSend(control, {kind:'hello', nonce:helloNonce,
      ...(localSnapshotCodec?{snapshotCodec:SNAPSHOT_CODEC}:{})}, peerId);
  }, { replay:true });
  control.onMessage((msg, { peerId: from, metadata }) => {
    if (side==='guest'&&metadata?.final===true&&isSnapshotBinary(msg)) {
      return receiveBinary(msg,metadata,from,performance.now());
    }
    if (!fresh() || msg?.v !== GAME_VERSION) return;
    const sameSeat = from === peer && rightRoom(msg) && msg.match === match;
    if (sameSeat && msg.kind === 'leave') {
      if (side === 'guest' && started && msg.final?.value?.winner) tryAccept(msg.final);
      losePeer(true);
      return;
    }
    if (sameSeat && msg.kind === 'resume' && canResume() && roomKeyOk(msg.nonce)) {
      // Reply on the currently connected channel, bound to the original
      // peer and random match ID rather than just reusing the room code.
      const epoch = wireEpoch;
      void safeSend(control, {kind:'resume-ack', nonce:msg.nonce}, from).then(ok => {
        if (!ok || !fresh() || wireEpoch !== epoch || from !== peer || !canResume()) return;
        // The ACK itself may have been lost. Always retransmit it, but do
        // not rotate the live epoch or discard newly accepted input twice.
        if (acknowledgedResume === msg.nonce) {
          // A terminal host has no advancing tick to naturally resend.
          if (side === 'host' && !disconnected && roomWinner()) { lastSentTick=-1; publish(); }
          return;
        }
        acknowledgedResume = msg.nonce;
        if (disconnected) restorePeer();
        else if (side === 'host') {
          // The far end may have lost its route while this side saw no
          // disconnect, even after the terminal tick was already sent.
          resetTransport(); host?.dropGuest?.(); lastSentTick = -1; publish();
        }
      });
      return;
    }
    if (sameSeat && msg.kind === 'resume-ack' && canResume() && resumeNonce && msg.nonce === resumeNonce) {
      restorePeer();
      return;
    }
    if (disconnected) return;
    if (sameSeat && side === 'host' && msg.kind === 'check-result') {
      if (started && host?.world.winner && !resultResent && lastSentTick === tick) {
        resultResent = true;
        lastSentTick = -1;
        publish();
      }
      return;
    }
    if (side === 'host' && stage === 'connecting' && msg.kind === 'room-host' && modeOk(msg.mode)) {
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
      if (stage === 'connecting' && roomKeyOk(msg.nonce)) {
        if (conflictedHosts.size) void safeSend(control, {kind:'room-conflict', nonce:msg.nonce}, from);
        else if (!pending || pending.from === from || pending.expires < performance.now()) {
          const codec=localSnapshotCodec&&msg.snapshotCodec===SNAPSHOT_CODEC;
          pending = {from, nonce:msg.nonce, expires:performance.now()+10000, codec};
          void safeSend(control, {kind:'welcome', nonce:msg.nonce, difficulty:roomDifficulty(), readyAck:true,
            ...(codec?{snapshotCodec:SNAPSHOT_CODEC}:{})}, from);
        }
      }
      return;
    }
    if (side === 'guest' && stage === 'connecting' && msg.kind === 'room-conflict' &&
        msg.nonce === helloNonce && modeOk(msg.mode) && (!peer || (from === peer && msg.match === match))) {
      void close('发现多个房主使用同一口令。请与房主换一个口令后再加入。', {retry:true});
      return;
    }
    if (side === 'guest' && stage === 'connecting' && msg.kind === 'welcome' && !match &&
        roomKeyOk(msg.match) && msg.nonce === helloNonce && modeOk(msg.mode)) {
      peer = from;
      mode = msg.mode;
      match = msg.match;
      if (gameDifficultyOk(msg.difficulty)) guestDifficulty = msg.difficulty;
      // Earlier passcode hosts do not advertise this additive confirmation.
      waitingForReady = msg.readyAck === true;
      peerSnapshotCodec=localSnapshotCodec&&msg.snapshotCodec===SNAPSHOT_CODEC;
      void safeSend(control, {kind:'ack', nonce:helloNonce,...(peerSnapshotCodec?{snapshotCodec:SNAPSHOT_CODEC}:{})});
      if (!waitingForReady) enterDraft();
      return;
    }
    if (side === 'host' && stage === 'connecting' && msg.kind === 'ack' &&
        !conflictedHosts.size && rightRoom(msg) && msg.match === match && pending?.from === from &&
        msg.nonce === pending.nonce && pending.expires >= performance.now()) {
      peer = from;
      peerSnapshotCodec=pending.codec&&msg.snapshotCodec===SNAPSHOT_CODEC;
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
    if (msg.inputEpoch !== undefined ? msg.inputEpoch !== wireEpoch :
        !(msg.packet?.tick > legacyInputFloor)) { rejected++; return; }
    const ok = host.enqueue('guest', msg.packet);
    if (ok === true || ok?.ok) record('input-accepted', {seq:msg.packet.seq, type:msg.packet.command?.type, tick});
    else rejected++;
  });
  snapshots.onMessage((msg, { peerId:from, metadata }) => {
    if (side !== 'guest') return;
    const arrivedAt=performance.now();
    if (isSnapshotBinary(msg)) return !metadata?.final ? receiveBinary(msg,metadata,from,arrivedAt) : undefined;
    if (!peerSnapshotCodec&&valid(msg,from)) tryAccept({...msg,arrivedAt});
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
    if (error.code === 'peer-connect-failed' && error.peerId === peer) void redial();
    if (!peer && !conflictedHosts.size) status('正在尝试连接信令；若一直未连接，请检查网络后重试。');
  });
  clearInterval(poll);
  poll = setInterval(() => { attemptResume(); watchSnapshots(); void inspectPair().catch(() => {}); }, 350);
}
async function close(message='已离开联机房间。', {retry=false, farewell=false}={}) {
  if (closing) return;
  closing = true;
  const existing = room;
  const retrySide = retry ? role || lobbySide : null;
  let leaving;
  if (farewell && existing && peer) {
    const value = host?.world.winner ? host.snapshot('guest') : null;
    if(!value) leaving=safeSend(control,{kind:'leave'},peer);
    else {
      const channel=control,target=peer,capable=peerSnapshotCodec;
      const packet={v:GAME_VERSION,match,mode,tick:value.tick,value,final:true};
      const leave={v:GAME_VERSION,match,mode,kind:'leave'};
      leaving=(async()=>{
        try {
          const wire=await prepareSnapshotWire(packet,capable);
          if(wire.packet) await sendSnapshotWire(channel,wire,target);
          else await channel.send(leave,{target});
        }catch{ /* the normal room teardown still proceeds */ }
      })();
    }
  }
  generation++; resetTransport(); clearRecovery();
  clearInterval(poll);
  clearTimeout(connectTimeout);
  if (pickWait) rejectPick('disconnected');
  frame?.remove(); frame = null; difficultyListener = snapshotListener = inputEpochListener = connectionListener = displayListener = null; guestDifficulty = DEFAULT_GAME_DIFFICULTY;
  room = role = peer = match = host = guest = route = picks = newestFrame = requested = draft = null;
  mode = helloNonce = pending = null;
  peerSnapshotCodec=false;
  conflictedHosts.clear();
  resultLog = []; metrics = newPublishMetrics(); legacyInputFloor = -1; acknowledgedResume = null;
  started = disconnected = false;
  hostAutoBuy = guestAutoBuy = false;
  tick = seq = sent = received = submitted = rejected = accumulator = 0; lastSentTick = remoteTick = -1;
  lastRx = lastStickAt = -Infinity; inputVec = null;
  lobbySide = retrySide; submitting = false;
  $('lobby').hidden = false; roomDisplay?.phase('lobby'); updateLobby();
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
  role, mode, difficulty:role ? roomDifficulty() : null, roomCodeMode:role ? 'manual' : null, stage, picks, seats:GAME_SEATS,
  viewTeam:role==='host'&&host ? host.world.player.team : guest?.world.player?.team??null,
  route, connection:connection.state, hostTick:host ? tick : null,
  guestTick:guest ? remoteTick : null, renderedTick:guest?.renderedTick ?? null, playback:guest?.telemetry() ?? null,
  received, sent, submitted, rejected,
  hostId:host?.hostId ?? null, guestId:host?.guestId ?? null, lastApplied:host?.lastApplied ?? null,
  events:resultLog, bytesMax:metrics.rawBytes.summary().max ?? 0, publishing:publishMetrics(), disconnected,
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
$('room-form').onsubmit = event => {
  event.preventDefault(); if (event.isTrusted) roomDisplay?.gesture(); void manual();
};
$('host').onclick = event => { if (event?.isTrusted) roomDisplay?.gesture(); chooseSide('host'); };
$('join').onclick = event => { if (event?.isTrusted) roomDisplay?.gesture(); chooseSide('guest'); };
$('leave-room').onclick = () => { void close(undefined, {farewell:true}); };
if ($('copy-code')) $('copy-code').onclick = async () => {
  try { await navigator.clipboard.writeText(normalizeRoomCode($('key').value)); }
  catch { $('key').select(); }
};
window.addEventListener('pagehide', () => { void room?.leave().catch(() => {}); });
window.addEventListener('pageshow', event => {
  // Back/forward cache restores the JavaScript object but its old SDK room was
  // already left on pagehide. Present a usable lobby instead of a dead iframe.
  if (event.persisted && role) void close('已回到联机大厅，请重新加入房间。', {retry:true});
});
updateLobby();
