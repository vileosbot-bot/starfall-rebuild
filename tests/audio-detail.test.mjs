import assert from 'node:assert/strict';
import test from 'node:test';
import { GameAudio } from '../dist/audio.js';
import { HEROES, World } from '../dist/sim.js';

function fixture() {
  const audio = new GameAudio();
  audio.ctx = { state:'running', currentTime:1 };
  const tones = [], noises = [], automation = [];
  audio._tone = (...args) => tones.push(args);
  audio._noise = (...args) => noises.push(args);
  audio.jitterRandom = () => .5;
  audio.routineGain = { gain:{
    cancelScheduledValues: (...args) => automation.push(['cancel',...args]),
    setTargetAtTime: (...args) => automation.push(['target',...args]),
    setValueAtTime: (...args) => automation.push(['set',...args])
  } };
  return { audio, tones, noises, automation };
}

test('basic hit variants share a burst budget and scale both synthesis layers', () => {
  const {audio,tones,noises} = fixture();
  audio.play('hit');
  audio.play('hit_magic');
  audio.play('atk_yeque_hit');
  audio.play('hit_physical');
  assert.deepEqual(tones.map(tone=>tone[3]), [.14,.1*.65,.065*.65,.08*.38]);
  assert.deepEqual(noises.map(noise=>noise[1]), [.07,.055*.65,.09*.38]);
  assert.ok(tones.every(tone=>tone[7]===audio.routineGain));
  assert.ok(noises.every(noise=>noise[6]===audio.routineGain));
  assert.equal(audio.last.has('hit_physical'),false);

  audio.play('hit_crit');
  assert.equal(tones[4][3],.2);
  assert.equal(tones[4][7],null);
  audio.ctx.currentTime=1.12;
  audio.play('hit_physical');
  assert.equal(tones.at(-2)[3],.14);
  audio.play('hit_physical');
  assert.equal(tones.length,9);
});

test('strummed releases retain note and onset while sharing a release budget', () => {
  const {audio,tones} = fixture();
  audio.play('atk_xingli_charge');
  for(let i=0;i<4;i++) audio.play('atk_xingli_fire','blue',null,null,undefined,i,1,.035);
  const releases=tones.slice(1).filter(tone=>tone[2]==='triangle');
  assert.equal(releases.length,3);
  assert.ok(releases[0][0]<releases[1][0]&&releases[1][0]<releases[2][0]);
  assert.deepEqual(releases.map(tone=>tone[3]),[.14,.14*.65,.14*.38]);
  assert.ok(releases.every(tone=>tone[4]===.035));
});

test('foreground cues duck the running routine bus and stop resets the mix', () => {
  const {audio,tones,automation} = fixture();
  audio.play('attack');
  audio.play('execute','blue',null,null,undefined,null,1,.05);
  audio.play('ui');
  audio.play('cast_tank_ult');
  assert.equal(tones[0][7],audio.routineGain);
  assert.ok(tones.slice(1).every(tone=>tone[7]===null));
  assert.deepEqual(automation,[
    ['cancel',1.05],['target',.42,1.05,.012],['target',1,1.05+.34,.10]
  ]);

  audio.stop();
  assert.deepEqual(automation.slice(-2),[['cancel',1],['set',1,1]]);
  audio.play('atk_yeque_swing');
  assert.equal(tones.at(-1)[3],.05);
});

test('heartbeat uses two low transients, pauses with the match and starts when audible', () => {
  const {audio,tones,noises} = fixture();
  const world={player:{alive:true,hp:12.5,maxHp:100},time:1,paused:true};
  audio.tickPlayerBeds(world);
  world.paused=false;
  audio.setMuted(true);
  audio.tickPlayerBeds(world);
  assert.equal(tones.length,0);
  audio.setMuted(false);
  audio.tickPlayerBeds(world);
  assert.deepEqual(tones.map(tone=>tone[4]),[0,.17]);
  assert.deepEqual(noises.map(noise=>[noise[1],noise[2],noise[3]]),[
    [.057*.8,420,0],[.041*.8,360,.17]
  ]);
  audio.tickPlayerBeds(world);
  assert.equal(tones.length,2);
});

test('荆轲命中可见残血敌方英雄提示一次，回复到被动阈值后重新提示', () => {
  const {audio,tones} = fixture();
  const threshold=HEROES.find(hero=>hero.id==='assassin').passive.values.threshold;
  const world=new World({heroId:'assassin',noBots:true,noSpawns:true});
  const {player}=world;
  const target=world.entities.find(unit=>unit.type==='hero'&&unit.team!==player.team);
  const hit=(source=player)=>world._effect('hit',target,{sourceId:source.id,targetId:target.id});
  const tick=()=>{
    audio.ctx.currentTime+=1;
    audio.tickBattleSounds(world);
    for(const fx of world.effects) fx.life=fx.maxLife/2;
  };
  const cues=()=>tones.filter(tone=>tone[0]===1480).length;

  target.hp=target.maxHp*threshold;
  hit(); tick();
  target.hp-=1;
  target.visibleTo[player.team]=false;
  hit(); tick();
  target.visibleTo[player.team]=true;
  hit(target); tick();
  assert.equal(cues(),0);
  hit(); tick();
  hit(); tick();
  assert.equal(cues(),1);
  target.hp=target.maxHp*threshold;
  tick();
  target.hp-=1;
  tick();
  assert.equal(cues(),1);
  hit(); tick();
  assert.equal(cues(),2);
  target.alive=false;
  target.hp=0;
  hit(); tick();
  assert.equal(cues(),2);
});

test('auto purchase plays once from a World event and manual purchase keeps its command cue', () => {
  const {audio,tones} = fixture();
  const world=new World({heroId:'tank',noBots:true,noSpawns:true});
  world.player.gold=1e4;
  assert.ok(world._purchase(world.player,'boots').ok);
  audio.play('purchase'); // Existing manual command path.
  audio.ctx.currentTime+=1;
  audio.tickBattleSounds(world);
  assert.equal(tones.length,4);
  assert.ok(world._purchase(world.player,'boots_fury',true).ok);
  audio.tickBattleSounds(world);
  audio.ctx.currentTime+=1;
  audio.tickBattleSounds(world);
  assert.equal(tones.length,8);
});

test('purchase, level and coin cues have distinct synthesis and separate cooldowns', () => {
  const {audio,tones,noises} = fixture();
  audio.play('purchase');
  assert.deepEqual(tones.filter(tone=>tone[2]==='triangle').map(tone=>tone[0]),[784,1174.66]);
  const purchaseTail=Math.max(...tones.map(tone=>tone[1]+tone[4]));
  assert.equal(noises.length,1);
  tones.length=0;
  audio.play('level_up');
  assert.equal(tones[0][0],261.63);
  assert.deepEqual(tones.filter(tone=>tone[2]==='triangle').map(tone=>tone[0]),[523.25,659.25,783.99,1046.5]);
  assert.ok(Math.max(...tones.map(tone=>tone[1]+tone[4]))>purchaseTail*2);
  tones.length=0;
  audio.play('coin');
  assert.deepEqual(tones.map(tone=>tone[0]),[1568,2093]);
});
