import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_SEATS, GAME_VERSION, createDraft, roomKeyOk, codeRoom, normalizeRoomCode, teamForSeat } from '../dist/coop-game-lobby.js';
import * as formalLobby from '../dist/coop-game-lobby.js';

test('only teammates block a matching pick, in either confirmation order', () => {
  for (const [first, second] of [['host','guest'], ['guest','host']]) {
    for (const mode of ['coop','pk']) {
      const draft = createDraft(['mage','tank'], mode);
      assert.deepEqual(draft.pick(first,'mage'), {ok:true,ready:false});
      if (mode === 'coop') {
        assert.deepEqual(draft.pick(second,'mage'), {ok:false,reason:'taken-pick'});
        assert.equal(draft.pick(second,'tank').ready, true);
      } else {
        assert.deepEqual(draft.pick(second,'mage'), {ok:true,ready:true});
        assert.deepEqual(draft.picks, {host:'mage',guest:'mage'});
      }
      assert.equal(draft.pick(first,'tank').reason, 'locked-pick');
    }
  }
});

test('both seats lock distinct heroes before one match; PK maps the guest role to red', () => {
  const party = createDraft(['fighter','marksman','mage']);
  assert.deepEqual(party.picks, {host:null,guest:null});
  assert.deepEqual(party.pick('guest','marksman'), {ok:true,ready:false});
  assert.deepEqual(party.pick('host','marksman'), {ok:false,reason:'taken-pick'});
  assert.deepEqual(party.pick('host','fighter'), {ok:true,ready:true});
  assert.deepEqual(party.pick('guest','mage'), {ok:false,reason:'locked-pick'});
  assert.deepEqual(party.pick('versus','mage'), {ok:false,reason:'invalid-pick'});
  assert.deepEqual(party.picks, {host:'fighter',guest:'marksman'});
  assert.equal(GAME_SEATS.host.team, GAME_SEATS.guest.team);
  assert.deepEqual(GAME_SEATS.versus, {id:'versus',team:'red'});
  assert.equal(teamForSeat('coop','guest'),'blue');
  assert.equal(teamForSeat('pk','guest'),'red');
  assert.equal(teamForSeat('pk','host'),'blue');
});
test('invalid hero does not reserve a seat, match and handshake IDs still use 128-bit syntax', () => {
  const party = createDraft(['fighter']);
  assert.equal(party.pick('host','other').ok, false);
  assert.equal(party.locked, false);
  assert.equal(party.picks.host, null);
  assert.equal(roomKeyOk('a'.repeat(32)), true);
  assert.equal(roomKeyOk('a'.repeat(31)), false);
});

test('only the host changes the shared difficulty and only before confirming a hero', () => {
  const party = createDraft(['fighter','marksman']);
  assert.equal(party.difficulty, 'normal');
  assert.equal(party.setDifficulty('guest','hard'), false);
  assert.equal(party.setDifficulty('host','legendary'), false);
  assert.equal(party.setDifficulty('host','hard'), true);
  party.pick('guest','marksman');
  assert.equal(party.setDifficulty('host','easy'), true);
  assert.equal(party.pick('host','marksman').reason, 'taken-pick');
  assert.equal(party.setDifficulty('host','hard'), true, 'rejected hero choice must not lock difficulty');
  assert.equal(party.pick('host','fighter').ready,true);
  assert.equal(party.setDifficulty('host','easy'), false);
  assert.equal(party.difficulty, 'hard');
});

test('manual room 1234 pairs by code alone, without a local mode on the guest', async () => {
  const host = await codeRoom('1234');
  const guest = await codeRoom(' 1234 ');
  assert.deepEqual(host, guest);
  assert.equal(host.version,GAME_VERSION);
  assert.equal(host.password,'1234');
  assert.equal('mode' in guest,false);
  assert.match(host.roomId,/^formal-code-v3-[a-f0-9]{64}$/);
  assert.notEqual(host.roomId,(await codeRoom('1235')).roomId);
  assert.equal((await codeRoom('abcD')).roomId,(await codeRoom('ABCD')).roomId);
  for (const invalid of ['', '123', '中文口令', 'a b c d', 'a'.repeat(33)]) {
    assert.equal(normalizeRoomCode(invalid),null,invalid);
    assert.equal(await codeRoom(invalid),null,invalid);
  }
});

test('formal lobby only exposes the passcode matchmaking protocol', async () => {
  assert.equal(formalLobby.LEGACY_GAME_VERSION,undefined,'old wire version is retired');
  assert.equal(formalLobby.legacyRoom,undefined,'old room namespace is retired');
  const spec = await codeRoom('1234');
  assert.equal(spec.appId,'starfall-formal-code-3');
  assert.equal(spec.version,3);
});
