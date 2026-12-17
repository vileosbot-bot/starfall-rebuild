import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_SEATS, createDraft, roomKeyOk } from '../dist/coop-game-lobby.js';

test('both seats lock distinct heroes before one allied match; versus reserved but never selectable', () => {
  const party = createDraft(['fighter','marksman','mage']);
  assert.deepEqual(party.picks, {host:null,guest:null});
  assert.deepEqual(party.pick('guest','marksman'), {ok:true,ready:false});
  assert.deepEqual(party.pick('host','marksman'), {ok:false,reason:'taken-pick'});
  assert.deepEqual(party.pick('host','fighter'), {ok:true,ready:true});
  assert.deepEqual(party.pick('guest','mage'), {ok:false,reason:'locked-pick'});
  assert.deepEqual(party.pick('versus','mage'), {ok:false,reason:'invalid-pick'});
  assert.deepEqual(party.picks, {host:'fighter',guest:'marksman'});
  assert.equal(GAME_SEATS.host.team, GAME_SEATS.guest.team);
  assert.deepEqual(GAME_SEATS.versus, {id:'versus',team:'red',enabled:false});
});
test('invalid hero does not reserve a seat, invite syntax keeps 128-bit room identifier', () => {
  const party = createDraft(['fighter']);
  assert.equal(party.pick('host','other').ok, false);
  assert.equal(party.locked, false);
  assert.equal(party.picks.host, null);
  assert.equal(roomKeyOk('a'.repeat(32)), true);
  assert.equal(roomKeyOk('a'.repeat(31)), false);
});
