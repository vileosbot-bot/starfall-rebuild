import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../dist/sim.js';

function announcements(world, key) {
  return world.events.filter(event => event.type === 'announce' && event.key === key)
    .map(({ id, time, ...payload }) => payload);
}

function expected(key, text, team, extra = {}) {
  return { type: 'announce', key, text, team, ...extra };
}

function defeat(world, source, target) {
  world._damage(source, target, 1e7, 'true');
  assert.equal(target.alive, false);
}

test('match start and first wave each announce once alongside the original events', () => {
  const world = new World();
  assert.equal(world.events.filter(e => e.type === 'start').length, 1);
  assert.deepEqual(announcements(world, 'minions_spawn'), []);
  world._spawnWave();
  const first = [expected('minions_spawn', '小兵出发', 'neutral')];
  assert.deepEqual(announcements(world, 'minions_spawn'), first);
  world._spawnWave();
  assert.deepEqual(announcements(world, 'minions_spawn'), first);
  assert.deepEqual(announcements(world, 'match_start'), [expected('match_start', '对战开始', 'neutral')]);
  assert.equal(world.events.filter(e => e.type === 'wave').length, 2);
});

test('tower announcements credit both teams and identify hero and minion last hits', () => {
  const world = new World();
  world._spawnWave();
  world._processPending();
  const destroyed = [], events = [];
  for (const [team, type, lane] of [['blue', 'hero', 'mid'], ['red', 'hero', 'bot'], ['red', 'minion', 'top']]) {
    const source = world.entities.find(e => e.team === team && e.type === type);
    const tower = world.entities.find(e => e.type === 'tower' && e.team !== team && e.lane === lane && e.tier === 1);
    defeat(world, source, tower);
    destroyed.push(expected('tower_destroyed', '摧毁防御塔', team, {
      killerId: type === 'hero' ? source.id : null, lane, tier: 1, towerName: tower.name
    }));
    events.push({
      type: 'towerDestroyed', text: '', team, time: world.time, towerId: tower.id, towerTeam: tower.team,
      x: tower.x, y: tower.y, killerId: type === 'hero' ? source.id : null, lane, tier: 1, towerName: tower.name
    });
    world._damage(source, tower, 1e7, 'true');
    assert.deepEqual(world.events.filter(e => e.type === 'towerDestroyed').map(({ id, ...event }) => event), events);
    assert.deepEqual(announcements(world, 'tower_destroyed'), destroyed);
  }
  assert.equal(world.events.filter(e => e.type === 'tower').length, destroyed.length);
});

test('first super lineup announces independently for each team and lane', () => {
  const world = new World();
  world._spawnWave();
  const seen = [];
  for (const [team, lane] of [['blue', 'mid'], ['red', 'mid'], ['blue', 'top']]) {
    const hero = world.entities.find(e => e.team === team && e.type === 'hero');
    const towers = world.entities.filter(e => e.team !== team && e.type === 'tower' && e.lane === lane);
    for (const tower of towers.sort((a, b) => a.tier - b.tier)) defeat(world, hero, tower);
    assert.deepEqual(announcements(world, 'super_minions'), seen);
    world._spawnWave();
    seen.push(expected('super_minions', '超级兵出击', team, { lane }));
    assert.deepEqual(announcements(world, 'super_minions'), seen);
    world._spawnWave();
    assert.deepEqual(announcements(world, 'super_minions'), seen);
  }
});

test('epic camps announce every spawn and hero kill with monster and team details', () => {
  for (const [variant, team] of [['abyss_drake', 'blue'], ['star_colossus', 'red']]) {
    const world = new World();
    const camp = world._camps.find(c => c.variant === variant);
    const hero = world.entities.find(e => e.type === 'hero' && e.team === team);
    world._spawnCamp(camp);
    const monster = world.getEntity(camp.members[0]);
    const details = { monsterName: monster.name, variant };
    const spawn = expected('epic_spawn', monster.name + '已刷新', 'neutral', details);
    assert.deepEqual(announcements(world, 'epic_spawn'), [spawn]);
    defeat(world, hero, monster);
    const slain = expected('epic_slain', (team === 'blue' ? '我方击败' : '敌方夺得') + monster.name,
      team, { ...details, killerId: hero.id });
    assert.deepEqual(announcements(world, 'epic_slain'), [slain]);
    world.time = camp.spawnAt;
    world._spawnCamp(camp);
    assert.deepEqual(announcements(world, 'epic_spawn'), [spawn, spawn]);
    world._spawnWave();
    world._processPending();
    defeat(world, world.entities.find(e => e.type === 'minion'), world.getEntity(camp.members[0]));
    assert.deepEqual(announcements(world, 'epic_slain'), [slain]);
    assert.equal(world.events.filter(e => e.type === 'spawn').length, 2);
    assert.equal(world.events.filter(e => e.type === 'monster').length, 1);
  }
});

test('ordinary camp spawns and hero kills produce no epic announcements', () => {
  const world = new World();
  const camp = world._camps.find(c => c.variant === 'frost_golem');
  world._spawnCamp(camp);
  defeat(world, world.player, world.getEntity(camp.members[0]));
  assert.deepEqual(announcements(world, 'epic_spawn'), []);
  assert.deepEqual(announcements(world, 'epic_slain'), []);
});
