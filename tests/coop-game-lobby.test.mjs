import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_SEATS, GAME_VERSION, createDraft, roomKeyOk, codeRoom, legacyRoom, normalizeRoomCode, teamForSeat } from '../dist/coop-game-lobby.js';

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
test('invalid hero does not reserve a seat, invite syntax keeps 128-bit room identifier', () => {
  const party = createDraft(['fighter']);
  assert.equal(party.pick('host','other').ok, false);
  assert.equal(party.locked, false);
  assert.equal(party.picks.host, null);
  assert.equal(roomKeyOk('a'.repeat(32)), true);
  assert.equal(roomKeyOk('a'.repeat(31)), false);
});

test('manually entered room code 1234 works; normalized code pairs only in the same mode namespace', async () => {
  const host = await codeRoom('coop','1234');
  const guest = await codeRoom('coop',' 1234 ');
  const pk = await codeRoom('pk','1234');
  assert.deepEqual(host, guest);
  assert.equal(host.version,GAME_VERSION);
  assert.equal(host.password,'1234');
  assert.match(host.roomId,/^formal-code-v2-[a-f0-9]{64}$/);
  assert.notEqual(host.roomId,pk.roomId);
  assert.notEqual(host.roomId,(await codeRoom('coop','1235')).roomId);
  assert.equal((await codeRoom('pk','abcD')).roomId,(await codeRoom('pk','ABCD')).roomId);
  for (const invalid of ['', '123', '中文口令', 'a b c d', 'a'.repeat(33)])
    assert.equal(normalizeRoomCode(invalid),null,invalid);
  assert.equal(await codeRoom('other','1234'),null);
  assert.equal(await codeRoom('pk','123'),null);
  const old = legacyRoom('a'.repeat(32));
  assert.deepEqual(old,{ mode:'coop', version:1, roomId:'formal-'+'a'.repeat(32),
    password:'a'.repeat(32), appId:'starfall-formal-coop-1' });
  assert.equal(legacyRoom('1234'),null);
});
