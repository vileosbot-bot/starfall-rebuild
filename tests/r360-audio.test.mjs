import test from 'node:test';
import assert from 'node:assert/strict';
import { GameAudio } from '../dist/audio.js';

function fixture() {
  const audio = new GameAudio(), tones = [], noises = [];
  audio.ctx = { state: 'running', currentTime: 1 };
  audio.jitterRandom = () => .5;
  audio._tone = (...args) => tones.push(args);
  audio._noise = (...args) => noises.push(args);
  return { audio, tones, noises };
}

for (const ms of [159, 160, 161]) {
  test(`A2: light to heavy at ${ms} ms uses shared audible cooldown`, () => {
    const { audio, tones, noises } = fixture();
    assert.equal(audio.play('player_hurt'), true);
    audio.ctx.currentTime += ms / 1000;
    assert.equal(audio.play('player_hurt_heavy'), ms >= 160);
    assert.equal(noises.length, ms < 160 ? 1 : 2);
    assert.equal(tones.length, ms < 160 ? 1 : 3);
  });
}

test('A2: preserve both low tones and shape one short mid-band attack without extra gain', () => {
  const { audio, tones, noises } = fixture();
  assert.equal(audio.play('player_hurt_heavy'), true);
  assert.deepEqual(tones.map(t => t[0]), [96, 62]);
  assert.equal(noises.length, 1);
  const [duration, gain, start, delay, bus, filter, , end, color, options] = noises[0];
  assert.equal(filter, 'bandpass');
  assert.equal(color, 'white');
  assert.ok(options.q > 0 && options.q < .8, 'broaden the existing filter rather than raise peak gain');
  assert.equal(bus, 'sfx');
  assert.equal(delay, 0);
  assert.ok(start >= 1600 && start <= 3000 && end >= 700 && end <= 1600 && end < start);
  assert.ok(duration > 0 && duration < .095 && gain > 0 && gain <= .115);
});
