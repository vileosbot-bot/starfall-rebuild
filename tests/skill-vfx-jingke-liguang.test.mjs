import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../dist/sim.js';
import { GameAudio, skillSoundName } from '../dist/audio.js';
import { VfxController, aimGeometry, prepareFloatingTexts, VFX_PALETTES } from '../dist/vfx.js';
import { launch, serveDist, openGame } from './browser-harness.mjs';

function makeArena(heroId = 'assassin') {
  const world = new World({ heroId, noBots: true, noSpawns: true, autoBuy: false, seed: 202618 });
  const player = world.player;
  const enemy = world.entities.find(e => e.type === 'hero' && e.team === 'red');
  player.level = 6;
  player.skillLevels = [3, 3, 2];
  player.mp = player.maxMp = 9999;
  Object.assign(player, { x: 0, y: 0, facing: 0 });
  Object.assign(enemy, { x: 5, y: 0 });
  enemy.hp = enemy.maxHp = 8000;
  enemy.visibleTo.blue = player.visibleTo.red = true;
  world._buildGrid();
  return { world, player, enemy };
}

test('audio: Jing Ke & Li Guang typed skill and hit cues synthesize distinct oscillator/noise graphs', async () => {
  const created = { osc: [], noise: [] };
  const makeParam = v => ({ value: v, setValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} });
  class FakeAudioContext {
    constructor() { this.state = 'running'; this.currentTime = 1; this.sampleRate = 44100; this.destination = {}; }
    async resume() { this.state = 'running'; }
    createGain() { return { gain: makeParam(1), connect() {}, disconnect() {} }; }
    createDynamicsCompressor() { return { threshold: makeParam(0), knee: makeParam(0), ratio: makeParam(1), attack: makeParam(0), release: makeParam(0), connect() {} }; }
    createBiquadFilter() { return { type: 'lowpass', frequency: makeParam(1000), connect() {}, disconnect() {} }; }
    createBuffer(ch, len) { return { getChannelData: () => new Float32Array(len) }; }
    createOscillator() { const n = { type: 'sine', frequency: makeParam(440), connect() {}, disconnect() {}, start() {}, stop() {} }; created.osc.push(n); return n; }
    createBufferSource() { const n = { buffer: null, connect() {}, disconnect() {}, start() {}, stop() {} }; created.noise.push(n); return n; }
  }
  const prevAC = globalThis.AudioContext;
  globalThis.AudioContext = FakeAudioContext;
  try {
    assert.equal(skillSoundName('assassin', 0), 'cast_assassin_s1');
    assert.equal(skillSoundName('assassin', 1), 'cast_assassin_s2');
    assert.equal(skillSoundName('assassin', 2), 'cast_assassin_ult');
    assert.equal(skillSoundName('marksman', 0), 'cast_marksman_s1');
    assert.equal(skillSoundName('marksman', 1), 'cast_marksman_s2');
    assert.equal(skillSoundName('marksman', 2), 'cast_marksman_ult');

    const audio = new GameAudio();
    await audio.unlock();
    const cues = [
      'cast_assassin_s1', 'cast_assassin_s2', 'fx_assassin_s2_hit', 'cast_assassin_ult', 'fx_assassin_ult_strike',
      'cast_marksman_s1', 'fx_marksman_s1_hit', 'cast_marksman_s2', 'fx_marksman_s2_land', 'cast_marksman_ult', 'fx_marksman_ult_tick',
    ];
    for (const cue of cues) {
      const oscBefore = created.osc.length;
      const noiseBefore = created.noise.length;
      audio.play(cue, 'blue');
      assert.ok(created.osc.length > oscBefore, `${cue} synthesizes oscillator tones`);
      assert.ok(created.noise.length > noiseBefore, `${cue} synthesizes procedural noise bursts`);
      audio.ctx.currentTime += 1;
    }
  } finally {
    if (prevAC === undefined) delete globalThis.AudioContext;
    else globalThis.AudioContext = prevAC;
  }
});

test('Jing Ke (assassin): s1 ink stroke & 10+ ink dots + refund, s2 3 flying daggers with hit truncation & miss ground-stick, ult scroll + vanish + 5 ink strokes + 5 cinnabar dots + 5 silk scraps', () => {
  const { world, player, enemy } = makeArena('assassin');
  const vfx = new VfxController();

  // --- s1: 风萧易水 ---
  Object.assign(player, { x: 0, y: 0, facing: 0 });
  Object.assign(enemy, { x: 4, y: 0 });
  world._buildGrid();
  const hpBeforeS1 = enemy.hp;
  assert.ok(world.command({ type: 'cast', slot: 0, x: 7, y: 0 }).ok);
  assert.equal(enemy.hp, hpBeforeS1, 'dash damage waits for contact');
  vfx.update(world, 1 / 60, 'high', 'blue');

  const dashMid = vfx.visualPos(player);
  assert.equal(dashMid.active, true, 's1 visually interpolates dash');
  assert.ok(dashMid.x > 0 && dashMid.x < 6.5, 'dash visual is between start and maximum range');

  const s1Stroke = vfx.decals.find(d => d.kind === 'inkStroke');
  assert.ok(s1Stroke, 's1 stamps ground inkStroke decal');
  assert.equal(s1Stroke.width, 1.24, 's1 inkStroke width is 1.24');
  assert.equal(s1Stroke.life, 1.3, 's1 inkStroke lasts 1.3s');
  assert.equal(s1Stroke.color, VFX_PALETTES.assassin.ink, 's1 inkStroke uses dense ink #0e0a16');
  assert.equal(s1Stroke.edge, VFX_PALETTES.assassin.hot, 's1 inkStroke has cold-steel highlight #e8f0ff');
  assert.ok(vfx.ribbons.some(rb => rb.kind === 'ink' && rb.color === '#0e0a16'), 's1 spawns dark ink ribbon');
  assert.ok(vfx.ribbons.some(rb => rb.kind === 'steel' && rb.color === '#e8f0ff'), 's1 spawns cold-steel white ribbon');
  const s1InkDots = vfx.particles.filter(p => p.kind === 'inkDot' && p.color === '#0e0a16');
  assert.ok(s1InkDots.length >= 10, `s1 emits at least 10 splashed ink dots (got ${s1InkDots.length})`);

  // Finish dash -> endpoint flash, forward ink dots & cooldown refund glint
  for (let i = 0; i < 20; i++) {
    world.step(1 / 60);
    vfx.update(world, 1 / 60, 'high', 'blue');
  }
  assert.ok(enemy.hp < hpBeforeS1, 'dash damage settles on contact');
  assert.equal(vfx.stats.assassinS1Dashes, 1);
  assert.equal(vfx.stats.assassinS1Refunds, 1, 's1 hero hit triggers cooldown-refund cold glint');

  // --- s2: 引匕一掷 (hit truncation on center blade + miss ground-stick on side blades) ---
  world.effects.length = 0;
  vfx.reset(world);
  player.cooldowns[1] = 0; player._castingUntil = 0; player.mp = player.maxMp;
  Object.assign(player, { x: 0, y: 0, facing: 0 });
  Object.assign(enemy, { x: 6.0, y: 0 }); // center blade hits at x=6.0, ±16° blades miss (6*sin16°=1.65 > 1.2) and fly full 9m
  world._buildGrid();
  assert.ok(world.command({ type: 'cast', slot: 1, x: 9, y: 0 }).ok);
  vfx.update(world, 1 / 60, 'high', 'blue');

  const daggers = vfx.shapes.filter(s => s.kind === 'dagger');
  assert.equal(daggers.length, 3, 's2 spawns 3 flying 3D daggers');
  for (const d of daggers) assert.equal(d.scale, .86, 's2 dagger scale is 0.86');
  const hitBlade = daggers.find(d => d.hitTarget);
  const missBlades = daggers.filter(d => !d.hitTarget);
  assert.ok(hitBlade, 'center dagger detects first target hit');
  assert.ok(Math.hypot(hitBlade.toX - enemy.x, hitBlade.toY - enemy.y) < .2, `hit dagger truncates at enemy (${hitBlade.toX.toFixed(2)}, ${hitBlade.toY.toFixed(2)}) instead of full 9m`);
  assert.ok(hitBlade.dist < 6.8, `hit dagger travel distance (${hitBlade.dist.toFixed(2)}) truncated well below 9m`);
  assert.equal(missBlades.length, 2, 'two side blades fly full 9m');
  for (const mb of missBlades) assert.ok(mb.dist > 8.5, `missed blade travels full 9m (got ${mb.dist.toFixed(2)})`);

  // Advance past hit blade flight (~0.23s) -> hit glint + ink burst; then past 9m flight (~0.35s) -> stuck daggers
  for (let i = 0; i < 16; i++) vfx.update(world, 1 / 60, 'high', 'blue');
  assert.equal(vfx.stats.assassinS2Hits, 1, 'truncated blade fires dagger hit burst');
  assert.ok(vfx.particles.some(p => p.kind === 'glint' && p.life === .14), 's2 hit bursts sharp 0.14s cross glint');
  assert.ok(vfx.particles.filter(p => p.kind === 'inkDot' && p.color === '#0e0a16').length >= 5, 's2 hit splashes 5+ ink dots');

  for (let i = 0; i < 14; i++) vfx.update(world, 1 / 60, 'high', 'blue');
  assert.equal(vfx.stats.assassinS2Stuck, 2, '2 missed daggers stick slanted into ground');
  const stuckDaggers = vfx.shapes.filter(s => s.kind === 'stuckDagger');
  assert.equal(stuckDaggers.length, 2, '2 stuckDagger shapes active');
  assert.equal(stuckDaggers[0].life, .55, 'stuck dagger lingers 0.55s');
  assert.ok(vfx.decals.filter(d => d.kind === 'inkBlot').length >= 2, 'stuck daggers stain ground ink blots');

  // --- ult: 卷尽匕现 (target lock aim, 0.35s scroll/vortex/vanish -> vertical slash + 5 ink strokes + 5 cinnabar dots + 5 silk + 2.2s ink stain + 0.40 shake) ---
  world.effects.length = 0;
  vfx.reset(world);
  player.cooldowns[2] = 0; player._castingUntil = 0; player.mp = player.maxMp;
  Object.assign(player, { x: 0, y: 0, facing: 0 });
  Object.assign(enemy, { x: 6, y: 0 });
  world._buildGrid();

  const aimG = aimGeometry({ castType: 'target', range: 8, targetId: enemy.id, x: enemy.x, y: enemy.y }, player, world.entities);
  assert.equal(aimG.castType, 'target');
  assert.equal(aimG.targetEntity?.id, enemy.id, 'ult target aim locks onto enemy hero');

  world.hitShakes.splice(0);
  assert.ok(world.command({ type: 'cast', slot: 2, x: enemy.x, y: enemy.y }).ok);
  assert.ok(!world.hitShakes.some(h => h.kind === 'ult' && h.heroId === 'assassin'), 'assassin ult hitShake is delayed until strike');

  vfx.update(world, 1 / 60, 'high', 'blue');
  assert.equal(vfx.stats.assassinUltCasts, 1);
  assert.equal(vfx.stats.assassinUltStrikes, 0, 'execution strike waits through 0.35s vanish/unroll phase');
  const vpVanish = vfx.visualPos(player);
  assert.equal(vpVanish.vanished, true, 'Jing Ke enters vanished/afterimage transition during 0.35s');
  const scrollDecal = vfx.decals.find(d => d.kind === 'scroll');
  assert.ok(scrollDecal, 'ult unrolls Dukang Map scroll decal');
  assert.equal(scrollDecal.color, '#cdbf88', 'scroll uses ancient paper #cdbf88');
  assert.equal(scrollDecal.unrollDur, .3, 'scroll unrolls over 0.3s');
  assert.equal(scrollDecal.life, .8, 'scroll persists 0.8s');
  const vortex = vfx.shapes.find(s => s.kind === 'inkVortex');
  assert.ok(vortex && vortex.spin === 11 && vortex.life === .38, 'origin spawns 11 rad/s spinning ink vortex for 0.38s');

  // Resolve the simulation strike after the 0.35s vanish.
  let ultShake;
  for (let i = 0; i < 8; i++) {
    world.step(.05);
    ultShake ||= world.hitShakes.find(h => h.kind === 'ult' && h.heroId === 'assassin');
  }
  vfx.update(world, 1 / 60, 'high', 'blue');
  assert.equal(vfx.stats.assassinUltStrikes, 1, 'reveal strike fires after 0.35s vanish');
  const vSlash = vfx.shapes.find(s => s.kind === 'vertSlash');
  assert.ok(vSlash, 'reveal spawns vertical cold-steel dagger arc');
  assert.equal(vSlash.scale1, 2.1, 'vertical slash scale is 2.1');
  assert.ok(Math.abs(vSlash.yaw - player.facing) < .15, 'vertical slash inherits caster facing');

  const inkStrokes = vfx.decals.filter(d => d.kind === 'inkStroke');
  assert.equal(inkStrokes.length, 5, `ult strike stamps exactly 5 radiating ink strokes (got ${inkStrokes.length})`);
  for (const st of inkStrokes) {
    assert.equal(st.length, 1.9, 'each ult ink stroke is 1.9m long');
    assert.equal(st.life, 1.5, 'each ult ink stroke lasts 1.5s');
  }
  const cinnabarDots = vfx.particles.filter(p => p.kind === 'inkDot' && p.cinnabar && p.color === '#c8322a');
  assert.equal(cinnabarDots.length, 5, `ult strike splashes exactly 5 cinnabar red dots #c8322a (got ${cinnabarDots.length})`);
  const silkScraps = vfx.particles.filter(p => p.kind === 'silk' && p.color === '#f0e6cc');
  assert.equal(silkScraps.length, 5, `ult strike scatters 5 pale silk scraps #f0e6cc (got ${silkScraps.length})`);
  const bigStain = vfx.decals.find(d => d.kind === 'inkBlot' && d.life === 2.2);
  assert.ok(bigStain && bigStain.radius >= 2.0, 'ult strike leaves 2.2s large ground ink stain');
  assert.equal(vfx.stats.magicCirclesSpawned, 0, 'Jing Ke spawns zero magic circles');

  assert.ok(ultShake, 'assassin ult emits high-tier ult hitShake entry');
});

test('Li Guang (marksman): s1 heavy arrow flight + hero hit truncation + 12 stone chunks + miss ground-stick, s2 roll dual ribbons + landing + guaranteed crit VFX/text, ult 12 sky arrows + 0.5s telegraph + 6x16 rain volley', () => {
  const { world, player, enemy } = makeArena('marksman');
  const vfx = new VfxController();

  // --- s1 (HIT HERO): 白羽没石 truncates at first enemy hero & explodes with 12 stone chunks + dust + 3 plumes + cyan ring ---
  Object.assign(player, { x: 0, y: 0, facing: 0 });
  Object.assign(enemy, { x: 5.5, y: 0 }); // well inside 14m range
  world._buildGrid();
  const hpBeforeS1 = enemy.hp;
  assert.ok(world.command({ type: 'cast', slot: 0, x: 14, y: 0 }).ok);
  assert.equal(enemy.hp, hpBeforeS1);
  vfx.update(world, 1 / 60, 'high', 'blue');

  assert.equal(vfx.stats.marksmanS1Casts, 1);
  assert.ok(vfx.shapes.some(s => s.kind === 'bowArc'), 's1 cast emits upright bowstring arc');
  assert.ok(vfx.shapes.some(s => s.kind === 'hoop' && s.vertical), 's1 cast emits forward white wind blast hoop');
  assert.ok(vfx.decals.some(d => d.kind === 'streak' && d.length === 5.2), 's1 cast stamps 5.2m gale sweep streak');
  const heavyArrowHit = vfx.shapes.find(s => s.kind === 'heavyArrow');
  assert.ok(heavyArrowHit, 's1 spawns advancing 3D heavyArrow');
  assert.equal(heavyArrowHit.scale, 2.0, 'heavy arrow scale is 2.0');
  assert.equal(heavyArrowHit.stoppedOnHero, true, 'heavy arrow flags stoppedOnHero');
  assert.ok(Math.abs(heavyArrowHit.toX - enemy.x) < .1 && heavyArrowHit.dist < 6.5, `heavy arrow truncates at hero x=${heavyArrowHit.toX.toFixed(2)} (dist=${heavyArrowHit.dist.toFixed(2)}, NOT 14m)`);
  const xStart = heavyArrowHit.x;
  vfx.update(world, .05, 'high', 'blue');
  assert.ok(heavyArrowHit.x > xStart, 'heavy arrow advances smoothly in flight');

  // Finish flight to hero -> 12 stone chunks, 3 plumes, radius 1.5 cyan ring
  for (let i = 0; i < 14; i++) vfx.update(world, 1 / 60, 'high', 'blue');
  assert.equal(vfx.stats.marksmanS1Hits, 1, 'heavy arrow triggers stone-shatter hit on hero');
  const stones = vfx.particles.filter(p => p.kind === 'stone' && p.color === '#d0ccc4');
  assert.equal(stones.length, 12, `s1 hero hit sprays 12 grey-white stone chunks (got ${stones.length})`);
  const hitPlumes = vfx.particles.filter(p => p.kind === 'plume' && p.color === '#fbfaf4');
  assert.equal(hitPlumes.length, 3, `s1 hero hit scatters 3 white plumes (got ${hitPlumes.length})`);
  assert.ok(vfx.decals.some(d => d.kind === 'ring' && d.radius === 1.5 && d.color === '#2ee096'), 's1 hero hit emits radius 1.5 pale-cyan shock ring');
  // Simulation settlement has its own windup; do not age the short-lived flight shape before checking it.
  for (let i = 0; i < 6; i++) world.step(.05);
  assert.ok(enemy.hp < hpBeforeS1, 's1 damage settlement unchanged');

  // --- s1 (MISS): flies full 14m and sticks slanted into ground for 0.7s ---
  world.effects.length = 0;
  vfx.reset(world);
  player.cooldowns[0] = 0; player._castingUntil = 0; player.mp = player.maxMp;
  Object.assign(enemy, { x: 0, y: -30 }); // out of path
  world._buildGrid();
  assert.ok(world.command({ type: 'cast', slot: 0, x: 14, y: 0 }).ok);
  vfx.update(world, 1 / 60, 'high', 'blue');
  const heavyArrowMiss = vfx.shapes.find(s => s.kind === 'heavyArrow');
  assert.ok(heavyArrowMiss && !heavyArrowMiss.stoppedOnHero && heavyArrowMiss.dist > 13.5, `missed heavy arrow flies full 14m (got ${heavyArrowMiss?.dist?.toFixed(2)})`);
  for (let i = 0; i < 32; i++) vfx.update(world, 1 / 60, 'high', 'blue');
  assert.equal(vfx.stats.marksmanS1Stuck, 1, 'missed heavy arrow embeds slanted into ground');
  const stuckArrow = vfx.shapes.find(s => s.kind === 'stuckArrow');
  assert.ok(stuckArrow && stuckArrow.life === .7 && stuckArrow.pitch === -.62, 'stuckArrow lingers 0.7s at pitch -0.62');

  // --- s2: 飞将腾身 (takeoff dust/grass + dual ribbons + landing plumes + 4s crit window -> guaranteed crit basic attack!) ---
  world.effects.length = 0;
  vfx.reset(world);
  player.cooldowns[1] = 0; player._castingUntil = 0; player.mp = player.maxMp;
  Object.assign(player, { x: 0, y: 0, facing: 0 });
  Object.assign(enemy, { x: 9, y: 0 });
  world._buildGrid();
  assert.ok(world.command({ type: 'cast', slot: 1, x: 5, y: 0 }).ok);
  vfx.update(world, 1 / 60, 'high', 'blue');

  assert.equal(vfx.stats.marksmanS2Rolls, 1);
  assert.ok(vfx.ribbons.some(rb => rb.color === '#fbfaf4'), 's2 spawns white ribbon trail');
  assert.ok(vfx.ribbons.some(rb => rb.color === '#7ef6be'), 's2 spawns bright-cyan thin ribbon trail');
  assert.ok(vfx.decals.some(d => d.kind === 'streak' && d.life === .4 && d.color === '#2ee096'), 's2 stamps 0.4s cyan ground sweep');
  assert.ok(vfx.particles.filter(p => p.kind === 'grass').length >= 5, 's2 takeoff kicks 5 grass blades');

  // Step sim until _roll lands (~0.2s)
  for (let i = 0; i < 10; i++) {
    world.step(1 / 30);
    vfx.update(world, 1 / 30, 'high', 'blue');
  }
  assert.equal(vfx.stats.marksmanS2Lands, 1, 's2 landing event fires when _roll ends');
  assert.ok(player._critUntil > world.time, 'landing grants 4s guaranteed-crit window');
  assert.ok(vfx.critAuras.has(player.id), 'active crit window displays bow-ready aura');
  assert.ok(vfx.particles.filter(p => p.kind === 'plume' && p.color === '#fbfaf4').length >= 2, 's2 landing scatters 2 white plumes');

  // Fire next basic attack against enemy hero -> MUST trigger crit VFX + 31px italic '!' text + crit hitShake!
  player.critChance = 0; // force zero natural crit so only s2 critWindow can trigger it
  player.attackTimer = 0;
  world.hitShakes.splice(0);
  assert.ok(world._basicAttack(player, enemy), 'marksman fires empowered basic attack after s2');
  for (let i = 0; i < 16; i++) {
    world.step(1 / 30);
    vfx.update(world, 1 / 30, 'high', 'blue');
  }
  assert.ok(vfx.stats.hitsCrit >= 1, `post-s2 basic attack triggers crit hit VFX (hitsCrit=${vfx.stats.hitsCrit})`);
  const critTexts = prepareFloatingTexts(world.effects).filter(t => t.critical);
  assert.ok(critTexts.length >= 1, 'post-s2 basic attack produces crit floating damage text');
  assert.ok(critTexts[0].label.endsWith('!'), `crit floating text ends with '!' (${critTexts[0].label})`);
  assert.equal(critTexts[0].fontSizeBase, 31, 'crit floating text uses 31px base size');
  assert.equal(critTexts[0].italic, true, 'crit floating text is italic');

  // --- ult: 箭锁阴山 (12 sky arrows vy 26..36 + 9m pillar + 0.5s telegraph + 6 waves x 16 volley arrows inside radius 5) ---
  world.effects.length = 0;
  vfx.reset(world);
  player.cooldowns[2] = 0; player._castingUntil = 0; player.mp = player.maxMp;
  const ux = 6, uy = 2;
  assert.ok(world.command({ type: 'cast', slot: 2, x: ux, y: uy }).ok);
  vfx.update(world, 1 / 60, 'high', 'blue');

  assert.equal(vfx.stats.marksmanUltCasts, 1);
  const skyArrows = vfx.shapes.filter(s => s.kind === 'skyArrow');
  assert.equal(skyArrows.length, 12, `ult cast launches 12 skyward arrows (got ${skyArrows.length})`);
  for (const sa of skyArrows) assert.ok(sa.vy >= 26 && sa.vy <= 36, `skyArrow vy=${sa.vy.toFixed(1)} in 26..36`);
  assert.ok(vfx.shapes.some(s => s.kind === 'pillar' && s.height === 9), 'ult cast raises 9m cyan sky pillar');
  assert.ok(vfx.decals.some(d => d.kind === 'telegraph' && d.radius === 5 && d.life === .5), 'ult places 0.5s telegraph warning ring of radius 5');

  // Step through 0.5s delay + 3.0s duration (all 6 waves of 16 arrows)
  for (let i = 0; i < 115; i++) {
    world.step(1 / 30);
    vfx.update(world, 1 / 30, 'high', 'blue');
  }
  assert.equal(vfx.stats.marksmanUltWaves, 6, `ult triggers all 6 arrow rain waves (got ${vfx.stats.marksmanUltWaves})`);
  assert.equal(vfx.stats.marksmanUltVolleyArrows, 96, `ult drops 6x16=96 volley arrows (got ${vfx.stats.marksmanUltVolleyArrows})`);
  const landings = vfx.stats.lastArrowLandings;
  assert.ok(landings.length >= 96);
  for (const pt of landings) {
    assert.ok(Math.hypot(pt.x - ux, pt.y - uy) <= 5.05, 'every rain arrow lands within ult radius 5');
  }
  const uniqueSpots = new Set(landings.map(p => `${p.x.toFixed(2)},${p.y.toFixed(2)}`));
  assert.ok(uniqueSpots.size >= 50, `volley arrow landings are distributed across zone (unique=${uniqueSpots.size})`);
  assert.equal(vfx.stats.magicCirclesSpawned, 0, 'Li Guang spawns zero magic circles');
});

test('3D WebGL2 & 2D Canvas2D e2e: Jing Ke & Li Guang 6 skills, target lock, truncation, crit window, and 0.52 accumulated ult shake render cleanly on both backends', async t => {
  const launched = await launch();
  if (launched.skip) return t.skip(launched.skip);
  const server = await serveDist();
  try {
    for (const mode of [{ name: '3d', query: '' }, { name: '2d', query: '?renderer=2d' }]) {
      const { context, page, errors } = await openGame(launched.browser, server.url, { width: 1280, height: 720, query: mode.query });
      try {
        // 1. Jing Ke in 3D & 2D
        const jingkeRes = await page.evaluate(async () => {
          await window.__starfall.start({ heroId: 'assassin', seed: 1801 });
          window.__starfall.freeze(true);
          const w = window.__starfall.world, r = window.__starfall.renderer, p = w.player;
          const enemy = w.entities.find(e => e.type === 'hero' && e.team === 'red');
          p.level = 6; p.skillLevels = [3, 3, 2]; p.mp = p.maxMp = 9999;
          p.x = 0; p.y = 0; p.facing = 0; enemy.x = 4; enemy.y = 0; enemy.hp = enemy.maxHp = 8000;
          enemy.visibleTo.blue = p.visibleTo.red = true;
          w._buildGrid(); r.resetCamera(p);

          // Target-lock aim indicator for ult
          r.draw(w, { aim: { slot: 2, castType: 'target', range: 8, targetId: enemy.id, x: enemy.x, y: enemy.y, cancel: false }, showRanges: true, quality: 'high', dt: 1 / 60 });
          const ultAimType = r.lastAimType;

          // s1 ink dash
          w.command({ type: 'cast', slot: 0, x: 7, y: 0 });
          r.draw(w, { quality: 'high', dt: 1 / 60 });
          const s1HasInkStroke = r.vfx.decals.some(d => d.kind === 'inkStroke' && d.width === 1.24);
          const s1InkDots = r.vfx.particles.filter(pt => pt.kind === 'inkDot').length;
          for (let i = 0; i < 18; i++) { w.step(1 / 60); r.draw(w, { quality: 'high', dt: 1 / 60 }); }

          // s2 3 daggers (center truncated at x=6.0, sides full 9m -> stuck)
          p.cooldowns[1] = 0; p._castingUntil = 0; p.x = 0; p.y = 0; enemy.x = 6.0; enemy.y = 0;
          w._buildGrid(); r.resetCamera(p);
          w.command({ type: 'cast', slot: 1, x: 9, y: 0 });
          r.draw(w, { quality: 'high', dt: 1 / 60 });
          const s2Daggers = r.vfx.shapes.filter(s => s.kind === 'dagger');
          const s2Truncated = s2Daggers.some(d => d.hitTarget && d.dist < 6.8);
          for (let i = 0; i < 30; i++) r.draw(w, { quality: 'high', dt: 1 / 60 });
          const s2Hits = r.vfx.stats.assassinS2Hits;
          const s2Stuck = r.vfx.stats.assassinS2Stuck;

          // ult: strike and damage shake + scroll + vanish -> 5 ink strokes + 5 cinnabar dots + 5 silk
          p.cooldowns[2] = 0; p._castingUntil = 0; p.x = 0; p.y = 0; enemy.x = 6; enemy.y = 0;
          w._buildGrid(); r.resetCamera(p); r.clearShake(); w.hitShakes.splice(0);
          w.command({ type: 'cast', slot: 2, x: 6, y: 0 });
          r.draw(w, { quality: 'high', dt: 1 / 60 });
          const ultVanished = r.vfx.visualPos(p).vanished;
          const ultHasScroll = r.vfx.decals.some(d => d.kind === 'scroll' && d.color === '#cdbf88');
          let ultTrauma = 0;
          for (let i = 0; i < 8; i++) {
            w.step(.05);
            if (w.hitShakes.some(h => h.kind === 'ult' && h.heroId === 'assassin' && h.sourceId === p.id)) {
              window.__starfall.hud(); // drains delayed strike and damage hitShakes
              ultTrauma = r.cameraShake.trauma;
            }
          }
          r.draw(w, { quality: 'high', dt: 1 / 60 });
          const ultInkStrokes = r.vfx.decals.filter(d => d.kind === 'inkStroke' && d.length === 1.9).length;
          const ultCinnabar = r.vfx.particles.filter(pt => pt.kind === 'inkDot' && pt.cinnabar && pt.color === '#c8322a').length;
          const ultSilk = r.vfx.particles.filter(pt => pt.kind === 'silk').length;

          return {
            is3D: !!r.is3D,
            magicCircles: r.vfx.stats.magicCirclesSpawned,
            ultAimType,
            s1HasInkStroke,
            s1InkDots,
            s2Count: s2Daggers.length,
            s2Truncated,
            s2Hits,
            s2Stuck,
            ultTrauma,
            ultVanished,
            ultHasScroll,
            ultInkStrokes,
            ultCinnabar,
            ultSilk,
          };
        });

        assert.equal(jingkeRes.is3D, mode.name === '3d', `${mode.name}: expected backend`);
        assert.equal(jingkeRes.magicCircles, 0, `${mode.name}: Jing Ke zero magic circles`);
        assert.equal(jingkeRes.ultAimType, 'target', `${mode.name}: Jing Ke ult target-lock aim rendered`);
        assert.equal(jingkeRes.s1HasInkStroke, true, `${mode.name}: Jing Ke s1 ink stroke`);
        assert.ok(jingkeRes.s1InkDots >= 10, `${mode.name}: Jing Ke s1 ink dots >= 10`);
        assert.equal(jingkeRes.s2Count, 3, `${mode.name}: Jing Ke s2 spawns 3 daggers`);
        assert.equal(jingkeRes.s2Truncated, true, `${mode.name}: Jing Ke s2 hit dagger truncated`);
        assert.equal(jingkeRes.s2Hits, 1, `${mode.name}: Jing Ke s2 hit burst`);
        assert.equal(jingkeRes.s2Stuck, 2, `${mode.name}: Jing Ke s2 2 missed daggers stick in ground`);
        // GAP-124: sum ult strike (0.40) and skill damage to the enemy (0.12) = 0.52.
        assert.ok(Math.abs(jingkeRes.ultTrauma - .52) < .02, `${mode.name}: Jing Ke ult trauma=0.52 (got ${jingkeRes.ultTrauma})`);
        assert.equal(jingkeRes.ultVanished, true, `${mode.name}: Jing Ke ult 0.35s vanish phase visible`);
        assert.equal(jingkeRes.ultHasScroll, true, `${mode.name}: Jing Ke ult Dukang Map scroll`);
        assert.equal(jingkeRes.ultInkStrokes, 5, `${mode.name}: Jing Ke ult 5 radiating ink strokes`);
        assert.equal(jingkeRes.ultCinnabar, 5, `${mode.name}: Jing Ke ult 5 cinnabar red dots`);
        assert.equal(jingkeRes.ultSilk, 5, `${mode.name}: Jing Ke ult 5 pale silk scraps`);

        // 2. Li Guang in 3D & 2D
        const liguangRes = await page.evaluate(async () => {
          await window.__starfall.start({ heroId: 'marksman', seed: 1802 });
          window.__starfall.freeze(true);
          const w = window.__starfall.world, r = window.__starfall.renderer, p = w.player;
          const enemy = w.entities.find(e => e.type === 'hero' && e.team === 'red');
          p.level = 6; p.skillLevels = [3, 3, 2]; p.mp = p.maxMp = 9999;
          p.x = 0; p.y = 0; p.facing = 0; enemy.x = 5.5; enemy.y = 0; enemy.hp = enemy.maxHp = 8000;
          enemy.visibleTo.blue = p.visibleTo.red = true;
          w._buildGrid(); r.resetCamera(p);

          // s1 hit truncation + 12 stone chunks
          w.command({ type: 'cast', slot: 0, x: 14, y: 0 });
          r.draw(w, { quality: 'high', dt: 1 / 60 });
          const arrowHit = r.vfx.shapes.find(s => s.kind === 'heavyArrow');
          const s1Truncated = !!arrowHit && arrowHit.stoppedOnHero && arrowHit.dist < 6.5;
          for (let i = 0; i < 16; i++) r.draw(w, { quality: 'high', dt: 1 / 60 });
          const s1Stones = r.vfx.particles.filter(pt => pt.kind === 'stone' && pt.color === '#d0ccc4').length;

          // s1 miss -> stuckArrow
          p.cooldowns[0] = 0; p._castingUntil = 0; enemy.x = 0; enemy.y = -25; w._buildGrid();
          w.command({ type: 'cast', slot: 0, x: 14, y: 0 });
          for (let i = 0; i < 34; i++) r.draw(w, { quality: 'high', dt: 1 / 60 });
          const s1Stuck = r.vfx.stats.marksmanS1Stuck;

          // s2 roll ribbons + landing + guaranteed crit basic attack
          p.cooldowns[1] = 0; p._castingUntil = 0; p.x = 0; p.y = 0; enemy.x = 9; enemy.y = 0;
          p.critChance = 0; w._buildGrid(); r.resetCamera(p);
          w.command({ type: 'cast', slot: 1, x: 5, y: 0 });
          r.draw(w, { quality: 'high', dt: 1 / 60 });
          const s2Ribbons = r.vfx.ribbons.length;
          for (let i = 0; i < 10; i++) { w.step(1 / 30); r.draw(w, { quality: 'high', dt: 1 / 30 }); }
          const s2Landed = r.vfx.stats.marksmanS2Lands;
          const s2CritAura = r.vfx.critAuras.has(p.id);
          p.attackTimer = 0;
          w._basicAttack(p, enemy);
          for (let i = 0; i < 16; i++) { w.step(1 / 30); r.draw(w, { quality: 'high', dt: 1 / 30 }); }
          const critHits = r.vfx.stats.hitsCrit;

          // ult 12 sky arrows + 0.5s telegraph + 6x16 volley
          p.cooldowns[2] = 0; p._castingUntil = 0;
          w.command({ type: 'cast', slot: 2, x: 6, y: 2 });
          r.draw(w, { quality: 'high', dt: 1 / 60 });
          const ultSkyArrows = r.vfx.shapes.filter(s => s.kind === 'skyArrow').length;
          const ultTelegraph = r.vfx.decals.some(d => d.kind === 'telegraph' && d.radius === 5);
          for (let i = 0; i < 115; i++) { w.step(1 / 30); r.draw(w, { quality: 'high', dt: 1 / 30 }); }

          return {
            magicCircles: r.vfx.stats.magicCirclesSpawned,
            s1Truncated,
            s1Stones,
            s1Stuck,
            s2Ribbons,
            s2Landed,
            s2CritAura,
            critHits,
            ultSkyArrows,
            ultTelegraph,
            ultWaves: r.vfx.stats.marksmanUltWaves,
            ultVolleyArrows: r.vfx.stats.marksmanUltVolleyArrows,
          };
        });

        assert.equal(liguangRes.magicCircles, 0, `${mode.name}: Li Guang zero magic circles`);
        assert.equal(liguangRes.s1Truncated, true, `${mode.name}: Li Guang s1 heavy arrow truncates at hero`);
        assert.equal(liguangRes.s1Stones, 12, `${mode.name}: Li Guang s1 12 stone chunks`);
        assert.equal(liguangRes.s1Stuck, 1, `${mode.name}: Li Guang s1 missed arrow sticks in ground`);
        assert.ok(liguangRes.s2Ribbons >= 2, `${mode.name}: Li Guang s2 dual roll ribbons`);
        assert.equal(liguangRes.s2Landed, 1, `${mode.name}: Li Guang s2 landing VFX`);
        assert.equal(liguangRes.s2CritAura, true, `${mode.name}: Li Guang s2 crit-ready aura`);
        assert.ok(liguangRes.critHits >= 1, `${mode.name}: Li Guang post-s2 basic triggers crit VFX`);
        assert.equal(liguangRes.ultSkyArrows, 12, `${mode.name}: Li Guang ult 12 sky arrows`);
        assert.equal(liguangRes.ultTelegraph, true, `${mode.name}: Li Guang ult 0.5s telegraph`);
        assert.equal(liguangRes.ultWaves, 6, `${mode.name}: Li Guang ult 6 waves`);
        assert.equal(liguangRes.ultVolleyArrows, 96, `${mode.name}: Li Guang ult 96 volley arrows`);
        assert.deepEqual(errors, [], `${mode.name}: zero page/console errors`);
      } finally {
        await context.close();
      }
    }
  } finally {
    await server.close();
    await launched.browser.close();
  }
});
