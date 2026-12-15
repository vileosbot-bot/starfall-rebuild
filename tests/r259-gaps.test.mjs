import test from 'node:test';
import assert from 'node:assert/strict';
import { HEROES, MAP } from '../dist/sim.js';
import { HERO_BUILDERS } from '../dist/models3d.js';
import {
  Renderer3D,
  HeroStage,
  groundY,
  evaluateHeroPose,
  PROJECTILE_MAX_ANCHOR_HEIGHT,
  PROJECTILE_DEFS,
  resolveProjectileDef,
  buildProjectileGeo,
  isPointVisibleToTeam,
  isProjectileVisible,
  computeProjectilePose,
  STAGE_CAMERA_FOV,
  STAGE_CAMERA_MARGINS,
  STAGE_PEDESTAL_CONSTRAINTS,
  HERO_STAGE_YAW_RANGES,
  HERO_STAGE_ACTIONS,
  HERO_STAGE_PRESETS,
  HERO_PORTRAIT_CAMERA,
  PORTRAIT_SUPERSAMPLE,
  PORTRAIT_COMPOSITE_SPEC,
  sampleHeroStageBounds,
  computeStageCamera,
  computePortraitCamera,
  compositePortrait2D,
  renderHeroPortraits,
  renderHeroPortrait,
  scheduleHeroPortraits,
  disposePortraitStage,
  clearPortraitCache,
} from '../dist/render3d.js';

const DEG = Math.PI / 180;
const HERO_IDS = ['tank', 'fighter', 'mage', 'marksman', 'assassin'];
const close = (a, b, eps = 1e-5, msg) => assert.ok(Math.abs(a - b) <= eps, msg || `expected ${a} ≈ ${b} (±${eps})`);

// ---- GAP-558: Projectile prevPos->pos interpolation, anchor height & arc parabola ----
test('r259 GAP-558: projectile pose interpolates prevPos->pos, clamps target anchor to a.y+min(height*0.5,3.2), and applies 4T(1-T)(1.6+dist*0.16)*arc', () => {
  // 1. Explicit prevPos -> pos interpolation
  const explicitFx = {
    kind: 'projectile', x: 0, y: 0, toX: 20, toY: 0,
    prevPos: { x: 4, y: 0 }, pos: { x: 8, y: 0 },
    life: 0.4, maxLife: 1.0, arc: 0,
  };
  const p0 = computeProjectilePose(explicitFx, { alpha: 0 });
  const pMid = computeProjectilePose(explicitFx, { alpha: 0.5 });
  const p1 = computeProjectilePose(explicitFx, { alpha: 1 });
  close(p0.x, 4, 1e-6);
  close(pMid.x, 6, 1e-6);
  close(p1.x, 8, 1e-6);

  // 2. Renderer3D.snapshot() tracks _projPrev for sim.js lifecycle projectiles
  const r = Object.create(Renderer3D.prototype);
  r.prevPos = new Map();
  r._projPrev = new Map();
  const projFx = { id: 77, kind: 'projectile', x: 0, y: 0, toX: 10, toY: 0, life: 0.8, maxLife: 1.0, team: 'blue' };
  const world = { entities: [{ id: 1, x: 0, y: 0, alive: true }], effects: [projFx] };
  r.fxWorld = world;
  r.snapshot(world); // prev at t = 0.2 -> x = 2
  projFx.life = 0.6; // cur at t = 0.4 -> x = 4
  const snapMid = computeProjectilePose(projFx, { alpha: 0.5, prevPos: r._projPrev.get(77) });
  close(snapMid.x, 3, 1e-6, 'snapshot interpolation places projectile halfway between t=0.2 and t=0.4');
  close(snapMid.T, 0.3, 1e-6);

  // 3. Target anchor height = groundY + min(height * 0.5, 3.2)
  assert.equal(PROJECTILE_MAX_ANCHOR_HEIGHT, 3.2);
  const shortTarget = { id: 2, type: 'minion', x: 10, y: 0, height: 2.0 };
  const tallTower = { id: 3, type: 'tower', x: 10, y: 0, height: 6.9 };
  const fountainTarget = { id: 4, type: 'hero', heroId: 'mage', x: MAP.fountains.blue.x, y: MAP.fountains.blue.y, height: 3.0 };

  const poseShort = computeProjectilePose({ kind: 'projectile', x: 0, y: 0, toX: 10, toY: 0, life: 0, maxLife: 1, arc: 0 }, { target: shortTarget });
  close(poseShort.endY, groundY(10, 0) + 1.0, 1e-6, 'short target anchor = ground + height*0.5');
  close(poseShort.y, poseShort.endY, 1e-6, 'at T=1 projectile arrives at endY');

  const poseTower = computeProjectilePose({ kind: 'projectile', x: 0, y: 0, toX: 10, toY: 0, life: 0, maxLife: 1, arc: 0 }, { target: tallTower });
  close(poseTower.endY, groundY(10, 0) + 3.2, 1e-6, 'tall target anchor clamped at 3.2');

  const poseDais = computeProjectilePose({ kind: 'projectile', x: -40, y: 40, toX: fountainTarget.x, toY: fountainTarget.y, life: 0, maxLife: 1, arc: 0 }, { target: fountainTarget });
  assert.ok(groundY(fountainTarget.x, fountainTarget.y) > 0.2, 'fountain dais is elevated');
  close(poseDais.endY, groundY(fountainTarget.x, fountainTarget.y) + 1.5, 1e-6, 'target anchor adds ground elevation');

  // 4. Exact parabolic arc: 4 * T * (1 - T) * (1.6 + dist * 0.16) * arc
  const dist = 15;
  const arc = 0.55;
  const expectedPeak = (1.6 + dist * 0.16) * arc; // 4 * 0.5 * 0.5 = 1
  const atStart = computeProjectilePose({ kind: 'projectile', x: 0, y: 0, toX: dist, toY: 0, life: 1, maxLife: 1, fromH: 1.5, toH: 1.5, arc });
  const atMid   = computeProjectilePose({ kind: 'projectile', x: 0, y: 0, toX: dist, toY: 0, life: 0.5, maxLife: 1, fromH: 1.5, toH: 1.5, arc });
  const atEnd   = computeProjectilePose({ kind: 'projectile', x: 0, y: 0, toX: dist, toY: 0, life: 0, maxLife: 1, fromH: 1.5, toH: 1.5, arc });
  close(atStart.arcLift, 0, 1e-6);
  close(atStart.y, 1.5, 1e-6);
  close(atMid.arcLift, expectedPeak, 1e-6, 'midpoint arc lift matches 4T(1-T)(1.6+dist*0.16)*arc');
  close(atMid.y, 1.5 + expectedPeak, 1e-6);
  close(atEnd.arcLift, 0, 1e-6);
  close(atEnd.y, 1.5, 1e-6);

  // Ascending pitches up (negative rotX tilts +Z upward), descending pitches down (positive rotX)
  const atRise = computeProjectilePose({ kind: 'projectile', x: 0, y: 0, toX: dist, toY: 0, life: 0.8, maxLife: 1, fromH: 1.5, toH: 1.5, arc });
  const atFall = computeProjectilePose({ kind: 'projectile', x: 0, y: 0, toX: dist, toY: 0, life: 0.2, maxLife: 1, fromH: 1.5, toH: 1.5, arc });
  assert.ok(atRise.pitch < 0, `ascending projectile tilts upward (pitch=${atRise.pitch})`);
  assert.ok(atFall.pitch > 0, `descending projectile tilts downward (pitch=${atFall.pitch})`);
});

// ---- GAP-559: Projectile visibility gate (ally || owner visible || pointVisible) ----
test('r259 GAP-559: enemy projectiles in fog are hidden unless ally team, owner visible, or pointVisible', () => {
  const ally = { id: 1, type: 'hero', team: 'blue', x: -30, y: 30, alive: true, visibleTo: { blue: true, red: true } };
  const hiddenEnemy = { id: 2, type: 'hero', heroId: 'marksman', team: 'red', x: 30, y: -30, alive: true, visibleTo: { blue: false, red: true } };
  const visibleEnemy = { id: 3, type: 'hero', heroId: 'mage', team: 'red', x: 25, y: -25, alive: true, visibleTo: { blue: true, red: true } };
  const world = { entities: [ally, hiddenEnemy, visibleEnemy], effects: [] };

  // Ally projectile always visible even far away
  const allyFx = { id: 10, kind: 'projectile', team: 'blue', ownerId: 1, x: 40, y: -40, toX: 45, toY: -45, life: 0.3, maxLife: 0.5 };
  assert.equal(isProjectileVisible(allyFx, world, 'blue', { x: 40, z: -40 }, ally), true);

  // Enemy projectile with hidden owner and point far from allies -> hidden
  const fogEnemyFx = { id: 11, kind: 'projectile', team: 'red', ownerId: 2, x: 30, y: -30, toX: 22, toY: -22, life: 0.3, maxLife: 0.5 };
  assert.equal(isPointVisibleToTeam(world, 'blue', 30, -30), false);
  assert.equal(isProjectileVisible(fogEnemyFx, world, 'blue', { x: 26, z: -26 }, hiddenEnemy), false, 'hidden enemy projectile outside vision must not render');

  // Enemy projectile with visible owner -> visible even if point is outside sight
  const visOwnerFx = { id: 12, kind: 'projectile', team: 'red', ownerId: 3, x: 25, y: -25, toX: 35, toY: -35, life: 0.3, maxLife: 0.5 };
  assert.equal(isProjectileVisible(visOwnerFx, world, 'blue', { x: 30, z: -30 }, visibleEnemy), true);

  // Enemy projectile with hidden owner BUT point enters ally vision radius (<= 13 for hero) -> visible
  assert.equal(isProjectileVisible(fogEnemyFx, world, 'blue', { x: -24, z: 30 }, hiddenEnemy), true);

  // Custom world.pointVisible hook is respected
  const customWorld = { entities: [ally, hiddenEnemy], pointVisible: (team, x, y) => team === 'blue' && x > 0 };
  assert.equal(isProjectileVisible(fogEnemyFx, customWorld, 'blue', { x: 5, z: -5 }, hiddenEnemy), true);
  assert.equal(isProjectileVisible(fogEnemyFx, customWorld, 'blue', { x: -5, z: -5 }, hiddenEnemy), false);

  // End-to-end _effects() gate verification
  const r = Object.create(Renderer3D.prototype);
  r.vfx = { decals: [], orbitShields: new Map(), critAuras: new Map(), spinAuras: new Map(), shapes: [], ribbons: [], particles: [] };
  r.attachPoints = new Map();
  r._projPrev = new Map();
  r.models = new Map();
  r.right = [1, 0, 0]; r.up = [0, 1, 0]; r.eye = [0, 10, 10];
  let bills = 0, ribbons = 0;
  r._bill = () => { bills++; };
  r._ribbon3d = () => { ribbons++; };
  const fxWorld = { entities: [ally, hiddenEnemy], effects: [fogEnemyFx] };
  r._effects(fxWorld, 1 / 60, null, null, ally, 'blue', null, 1);
  assert.equal(r._projDraws.length, 0, 'hidden enemy projectile queues zero 3D mesh draws');
  assert.equal(bills, 0, 'hidden enemy projectile emits zero glow billboards');
  assert.equal(ribbons, 0, 'hidden enemy projectile emits zero trail ribbons');

  // Visible ally projectile queues 1 mesh draw + supporting glow billboards + 3D trail
  fxWorld.effects = [allyFx];
  r._effects(fxWorld, 1 / 60, null, null, ally, 'blue', null, 1);
  assert.equal(r._projDraws.length, 1, 'visible projectile queues 3D mesh body');
  assert.equal(bills, 2, 'visible projectile emits BLOB + SPARK supporting glow');
  assert.equal(ribbons, 1, 'visible projectile emits 3D arc trail ribbon');
});

// ---- GAP-560: Per-type projectile 3D mesh, scale-in, yawSpin & roll ----
test('r259 GAP-560: per-type projectile meshes, scale-in min(1, age*12+.3), yawSpin and roll orientation', () => {
  const types = Object.keys(PROJECTILE_DEFS);
  assert.deepEqual(types.sort(), ['arrow', 'bolt', 'core', 'dagger', 'orb', 'siege', 'tower']);

  // Type resolution from entity source
  assert.equal(resolveProjectileDef({}, { type: 'hero', heroId: 'marksman' }).id, 'arrow');
  assert.equal(resolveProjectileDef({}, { type: 'hero', heroId: 'mage' }).id, 'orb');
  assert.equal(resolveProjectileDef({}, { type: 'hero', heroId: 'assassin' }).id, 'dagger');
  assert.equal(resolveProjectileDef({}, { type: 'tower' }).id, 'tower');
  assert.equal(resolveProjectileDef({}, { type: 'core' }).id, 'core');
  assert.equal(resolveProjectileDef({}, { type: 'minion', variant: 'siege' }).id, 'siege');
  assert.equal(resolveProjectileDef({}, { type: 'minion', variant: 'ranged' }).id, 'bolt');

  // Procedural 3D mesh geometry for every projectile type is non-empty and finite
  for (const type of types) {
    const geo = buildProjectileGeo(type);
    assert.ok(geo.count >= 12 && geo.count % 3 === 0, `${type} projectile mesh has valid triangles (verts=${geo.count})`);
    for (let i = 0; i < geo.n; i++) assert.ok(Number.isFinite(geo.buf[i]), `${type} vertex float ${i} finite`);
  }

  // Scale-in exact formula: min(1, age * 12 + 0.3)
  const fxAt0 = computeProjectilePose({ kind: 'projectile', x: 0, y: 0, toX: 10, toY: 0, age: 0, life: 1, maxLife: 1, style: 'orb' });
  const fxAt025 = computeProjectilePose({ kind: 'projectile', x: 0, y: 0, toX: 10, toY: 0, age: 0.025, life: 0.975, maxLife: 1, style: 'orb' });
  const fxAt02 = computeProjectilePose({ kind: 'projectile', x: 0, y: 0, toX: 10, toY: 0, age: 0.2, life: 0.8, maxLife: 1, style: 'orb' });
  close(fxAt0.scaleIn, 0.3, 1e-6);
  close(fxAt025.scaleIn, 0.6, 1e-6);
  close(fxAt02.scaleIn, 1.0, 1e-6);
  assert.ok(fxAt02.yawSpin > 0 && fxAt02.roll > 0, 'orb accumulates both yawSpin and roll over age');

  // Heading orientation: flying along +X => yaw = +PI/2
  close(fxAt02.yaw, Math.PI / 2, 1e-6);

  // _drawProjectileMeshes() draws each queued mesh with its transform
  const r = Object.create(Renderer3D.prototype);
  const drawn = [];
  r._projectileMesh = type => ({ type, count: 18 });
  r._draw = (m, mat, tint, add) => drawn.push({ m, mat: new Float32Array(mat), tint, add });
  r._projDraws = [{ meshType: 'arrow', x: 3, y: 2.5, z: -4, yaw: Math.PI / 2, pitch: -0.2, yawSpin: 0, roll: 1.0, scale: 0.8, tint: [1, 1, 1, 1], add: [0, 0, 0] }];
  const calls = r._drawProjectileMeshes();
  assert.equal(calls, 1);
  assert.equal(drawn[0].m.type, 'arrow');
  close(drawn[0].mat[12], 3, 1e-6);
  close(drawn[0].mat[13], 2.5, 1e-6);
  close(drawn[0].mat[14], -4, 1e-6);
});

// ---- GAP-503: HeroStage skinned bbox sampling & adaptive camera framing ----
test('r259 GAP-503: HeroStage samples skinned bbox (9 idle + 18 attack, +25% width clamp, pedestal a4) and adapts fov=28 camera to aspect/resize', () => {
  assert.equal(STAGE_CAMERA_FOV, 28);
  assert.deepEqual(STAGE_CAMERA_MARGINS, { side: 0.07, top: 0.06, bottom: 0.12 });
  assert.equal(STAGE_PEDESTAL_CONSTRAINTS.top, 3.2);
  assert.equal(STAGE_PEDESTAL_CONSTRAINTS.halfW, 1.2);

  for (const id of HERO_IDS) {
    const model = HERO_BUILDERS[id]('blue');
    const bounds = sampleHeroStageBounds(model, id);
    assert.equal(bounds.idleSamples, 9, `${id} samples 9 idle yaws`);
    assert.equal(bounds.attackSamples, 18, `${id} samples 2 variants x 3 progresses x 3 yaws`);
    assert.ok(bounds.clampedAtkHalfW <= bounds.idleHalfW * 1.25 + 1e-6, `${id} attack width clamped to <= idle * 1.25`);
    assert.ok(bounds.maxY >= 3.2 - 1e-6, `${id} respects pedestal constraint top >= 3.2`);
    assert.ok(bounds.halfW >= 1.2 - 1e-6, `${id} respects pedestal constraint halfW >= 1.2`);

    const wide = computeStageCamera(bounds, 16 / 9);
    const narrow = computeStageCamera(bounds, 9 / 16);
    assert.equal(wide.fov, 28);
    assert.equal(narrow.fov, 28);
    assert.ok(narrow.dist > wide.dist, `${id} narrow aspect pulls camera back (${narrow.dist.toFixed(2)} > ${wide.dist.toFixed(2)})`);
    const midY = (bounds.minY + bounds.maxY) * 0.5;
    assert.ok(wide.target[1] < midY, `${id} bottom margin (.12) > top (.06) shifts lookAt downward so hero sits slightly higher`);
  }

  // HeroStage.fitCamera / resize recalculates on resize and hero switch
  const stage = Object.create(HeroStage.prototype);
  stage.heroId = 'tank';
  stage.canvas = { width: 100, height: 100 };
  const cWide = stage.resize(1280, 720);
  const cNarrow = stage.resize(450, 800);
  assert.ok(cNarrow.dist > cWide.dist, 'resize to narrow viewport increases camera distance');
  stage.heroId = 'mage';
  const cMage = stage.fitCamera(1280 / 720);
  assert.equal(stage._lastFitHero, 'mage');
  assert.equal(cMage.fov, 28);
});

// ---- GAP-504: HeroStage external play(action), skill durations, leap/spin, attack variant & v3 yaw ----
test('r259 GAP-504: HeroStage play(action) supports cB skill mapping, tank leap / fighter spin, attack variant increment, return to idle, and v3 yaw ranges', () => {
  // v3 yaw ranges
  assert.deepEqual(HERO_STAGE_YAW_RANGES.tank, [-0.44, 0.44]);
  assert.deepEqual(HERO_STAGE_YAW_RANGES.fighter, [-0.38, 0.44]);
  for (const id of ['mage', 'marksman', 'assassin']) {
    assert.deepEqual(HERO_STAGE_YAW_RANGES[id], [0.25, 0.80]);
  }
  for (const id of HERO_IDS) {
    const p = HERO_STAGE_PRESETS[id];
    const [lo, hi] = HERO_STAGE_YAW_RANGES[id];
    close(p.baseYaw - p.swayAmp, lo, 1e-6, `${id} min yaw matches v3`);
    close(p.baseYaw + p.swayAmp, hi, 1e-6, `${id} max yaw matches v3`);
    assert.ok(p.actions.length >= 3, `${id} retains fallback auto-rotation actions`);
  }

  // cB durations
  assert.equal(HERO_STAGE_ACTIONS.tank.cast_ult.anim, 'leap');
  assert.equal(HERO_STAGE_ACTIONS.tank.cast_ult.dur, 1.0);
  assert.equal(HERO_STAGE_ACTIONS.fighter.cast_ult.anim, 'spin');
  assert.equal(HERO_STAGE_ACTIONS.fighter.cast_ult.dur, 1.7);

  // Tank leap play() with parabolic leap height + return to idle
  const stage = Object.create(HeroStage.prototype);
  stage.heroId = 'tank';
  stage.clock = 0;
  stage.actionIndex = 0;
  stage.stageBlend = { blendT: 1 };
  const leap = stage.play('cast_ult');
  assert.equal(leap.anim, 'leap');
  assert.equal(leap.dur, 1.0);
  leap.elapsed = 0.5;
  const stMid = stage.getShowcaseState(0.5);
  assert.equal(stMid.inAction, true);
  assert.equal(stMid.fromPlay, true);
  assert.equal(stMid.poseSt.skill, 'ult');
  close(stMid.leapY, 2.2, 1e-6, 'tank ult leap reaches peak parabolic height at p=0.5');

  // Completing play() returns cleanly to idle
  stage.activePlay = null;
  stage._lastPlayEndClock = 1.0;
  const stAfter = stage.getShowcaseState(1.2);
  assert.equal(stAfter.inAction, false, 'returns cleanly to idle after play() finishes');

  // Attack variant increments across calls
  const a0 = stage.play('attack');
  const a1 = stage.play('attack');
  const a2 = stage.play('attack');
  assert.deepEqual([a0.variant, a1.variant, a2.variant], [0, 1, 2], 'play("attack") increments variant each call');

  // Fighter spin play() (1.7s) drives spinAge in evaluateHeroPose
  stage.setHero('fighter');
  const spin = stage.play(2); // numeric slot 2 -> cast_ult
  assert.equal(spin.anim, 'spin');
  assert.equal(spin.dur, 1.7);
  spin.elapsed = 0.85;
  const stSpin = stage.getShowcaseState(0.85);
  assert.equal(stSpin.poseSt.spinAge, 0.85);
  const fModel = HERO_BUILDERS.fighter('blue');
  const fPose = evaluateHeroPose(fModel, stSpin.poseSt);
  assert.equal(fPose.action, 'ult');
  assert.ok(Math.abs(fPose.rootSpinY) > 1.0, 'fighter ult spin rotates hero around Y');
});

// ---- GAP-506: Portrait camera params (fB), channel/attack poses & head attach with headZ ----
test('r259 GAP-506: portrait cameras match orig fB (fov 24, per-hero params, channel/attack poses, posed head attach with headZ)', () => {
  const expected = {
    tank:     { drop: 0.30, dist: 3.80, yawDeg: -14, x:  0.06, fov: 24, action: 'channel' },
    fighter:  { drop: 0.26, dist: 3.00, yawDeg: -12, x: -0.08, fov: 24, action: undefined },
    mage:     { drop: 0.26, dist: 2.75, yawDeg: -18, x:  0.04, fov: 24, action: undefined },
    marksman: { drop: 0.24, dist: 2.75, yawDeg:  26, x:  0.06, fov: 24, action: 'channel' },
    assassin: { drop: 0.24, dist: 2.70, yawDeg: -22, x:  0.00, fov: 24, action: 'attack', atk: 0.17 },
  };

  for (const id of HERO_IDS) {
    const cam = HERO_PORTRAIT_CAMERA[id], exp = expected[id];
    close(cam.drop, exp.drop, 1e-6, `${id} drop`);
    close(cam.dist, exp.dist, 1e-6, `${id} dist`);
    close(cam.yaw, exp.yawDeg * DEG, 1e-6, `${id} yaw`);
    close(cam.x, exp.x, 1e-6, `${id} x`);
    assert.equal(cam.fov, exp.fov, `${id} fov === 24`);
    assert.equal(cam.pose.action, exp.action, `${id} portrait pose action`);
    if (exp.atk != null) close(cam.pose.atk, exp.atk, 1e-6, `${id} attack p=0.17`);

    const model = HERO_BUILDERS[id]('blue');
    const pc = computePortraitCamera(model, id);
    assert.equal(pc.fov, 24);
    assert.ok(Number.isFinite(pc.head.y) && pc.head.y > 1.5, `${id} posed head.y valid (${pc.head.y})`);
    assert.ok(Number.isFinite(pc.head.z), `${id} posed head.z finite`);
    close(pc.target[1], pc.head.y - cam.drop, 1e-6);
    close(pc.target[2], pc.head.z, 1e-6, `${id} lookAt target Z uses posed headZ`);
    close(pc.eye[2], pc.head.z + cam.dist, 1e-6, `${id} camera eye Z offsets from posed headZ`);
  }

  // Channel pose explicitly evaluated for tank & marksman
  const tankPose = evaluateHeroPose(HERO_BUILDERS.tank('blue'), HERO_PORTRAIT_CAMERA.tank.pose);
  assert.equal(tankPose.action, 'channel');
  const marksPose = evaluateHeroPose(HERO_BUILDERS.marksman('blue'), HERO_PORTRAIT_CAMERA.marksman.pose);
  assert.equal(marksPose.action, 'channel');
  assert.equal(marksPose.bowScale, 1, 'marksman channel portrait keeps bow full-scale');

  // Posed headZ is genuinely non-zero for forward-leaning poses (tank channel / assassin attack)
  const tankCam = computePortraitCamera(HERO_BUILDERS.tank('blue'), 'tank');
  assert.ok(Math.abs(tankCam.head.z) > 0.01, `tank channel headZ is non-zero (${tankCam.head.z})`);
});

// ---- GAP-507: Portrait 288 supersampling & composite layer spec ----
test('r259 GAP-507: portrait composites 288->192 supersampled bust with linear backdrop, 0.55 glow, 5 white slashes (0.08), and 0.5 bottom fade', () => {
  assert.equal(PORTRAIT_SUPERSAMPLE, 1.5);
  assert.equal(Math.round(192 * PORTRAIT_SUPERSAMPLE), 288);
  assert.deepEqual(PORTRAIT_COMPOSITE_SPEC, {
    supersample: 1.5, glowAlpha: 0.55, slashCount: 5, slashAlpha: 0.08, bottomFadeAlpha: 0.50,
  });

  const linearGrads = [], radialGrads = [], strokes = [], drawImages = [];
  const makeGrad = list => {
    const g = { stops: [], addColorStop(t, c) { this.stops.push([t, c]); } };
    list.push(g);
    return g;
  };
  const ctx = {
    strokeStyle: '', fillStyle: null, lineWidth: 1, imageSmoothingEnabled: false, imageSmoothingQuality: 'low',
    createLinearGradient: () => makeGrad(linearGrads),
    createRadialGradient: () => makeGrad(radialGrads),
    fillRect() {},
    save() {}, restore() {},
    beginPath() {}, moveTo() {}, lineTo() {},
    stroke() { strokes.push(this.strokeStyle); },
    drawImage(...args) { drawImages.push(args); },
  };
  const fakeSrc = { width: 288, height: 288 };
  compositePortrait2D(ctx, fakeSrc, HERO_PORTRAIT_CAMERA.fighter, 192, 288);

  assert.equal(linearGrads.length, 2, 'uses linear gradients for backdrop and bottom fade');
  assert.equal(linearGrads[0].stops[0][1], HERO_PORTRAIT_CAMERA.fighter.bgTop);
  assert.equal(linearGrads[0].stops[1][1], HERO_PORTRAIT_CAMERA.fighter.bgBot);
  assert.equal(linearGrads[1].stops[1][1], 'rgba(8,14,27,0.5)', 'bottom fade alpha is 0.5');

  assert.equal(radialGrads.length, 1, 'one radial glow halo');
  assert.match(radialGrads[0].stops[0][1], /,0\.55\)$/, 'glow halo peak alpha is 0.55');

  assert.equal(strokes.length, 5, 'draws 5 white diagonal slash lines');
  assert.ok(strokes.every(s => s === 'rgba(255,255,255,0.08)'), 'slash lines use white alpha 0.08');

  assert.equal(drawImages.length, 1);
  assert.deepEqual(drawImages[0].slice(1), [0, 0, 288, 288, 0, 0, 192, 192], 'downsamples 288x288 to 192x192');
  assert.equal(ctx.imageSmoothingEnabled, true);
  assert.equal(ctx.imageSmoothingQuality, 'high');
});

// ---- GAP-508: Portrait singleton renderer reuse + priority sync + idle batching ----
test('r259 GAP-508: portrait generator reuses singleton PortraitStage and schedules non-priority heroes via idle/timeout batching', () => {
  clearPortraitCache();
  disposePortraitStage();

  let created = 0, disposed = 0, lost = false;
  const renderedOrder = [];
  const stageFactory = () => {
    created++;
    return {
      isLost: () => lost,
      renderBust(id, size) {
        renderedOrder.push(`${id}:${size}`);
        return `data:image/png;base64,${id}_${size}`;
      },
      dispose() { disposed++; },
    };
  };

  // 1. scheduleHeroPortraits: priority hero renders synchronously, others queued 1-by-1 via requestIdleCallback(timeout 400)
  const idleCalls = [];
  const readyCallbacks = [];
  const job = scheduleHeroPortraits(['tank', 'fighter', 'mage', 'marksman', 'assassin'], {
    size: 192,
    priority: 'mage',
    onPortrait: (id, url) => readyCallbacks.push([id, url]),
    requestIdle: (cb, opts) => idleCalls.push({ cb, opts }),
    stageFactory,
  });

  assert.equal(created, 1, 'singleton stage constructed once');
  assert.equal(disposed, 0, 'singleton stage not disposed after priority render');
  assert.deepEqual(renderedOrder, ['mage:192'], 'only priority hero rendered synchronously');
  assert.equal(job.portraits.mage, 'data:image/png;base64,mage_192');
  assert.deepEqual(job.pending, ['tank', 'fighter', 'marksman', 'assassin']);
  assert.equal(idleCalls.length, 1, 'schedules next idle slice one at a time');
  assert.deepEqual(idleCalls[0].opts, { timeout: 400 }, 'requestIdleCallback uses timeout 400');

  // Drain all idle slices
  while (idleCalls.length) {
    const next = idleCalls.shift();
    next.cb();
  }
  assert.equal(created, 1, 'all 5 portraits rendered with the same reused singleton stage');
  assert.equal(disposed, 0);
  assert.equal(renderedOrder.length, 5);
  assert.equal(readyCallbacks.length, 5);

  // Subsequent sync call hits cache with zero new renders
  const cached = renderHeroPortraits(['tank', 'mage'], 192, { stageFactory });
  assert.equal(cached.tank, 'data:image/png;base64,tank_192');
  assert.equal(renderedOrder.length, 5, 'cache hit performs zero re-renders');

  // 2. Fallback to setTimeout(60) when requestIdleCallback is absent + rebuild when context lost
  clearPortraitCache();
  lost = true;
  const timers = [];
  const prevRIC = globalThis.requestIdleCallback;
  try {
    globalThis.requestIdleCallback = undefined;
    const job2 = scheduleHeroPortraits(['tank', 'fighter'], {
      size: 192,
      priority: 'tank',
      setTimer: (cb, delay) => timers.push({ cb, delay }),
      stageFactory,
    });
    assert.equal(created, 2, 'recreates singleton after context loss');
    assert.equal(job2.portraits.tank, 'data:image/png;base64,tank_192');
    assert.equal(timers.length, 1);
    assert.equal(timers[0].delay, 60, 'setTimeout fallback uses 60ms');
    timers[0].cb();
    assert.equal(job2.portraits.fighter, 'data:image/png;base64,fighter_192');
  } finally {
    globalThis.requestIdleCallback = prevRIC;
    clearPortraitCache();
    disposePortraitStage();
  }
});

// ---- Hard constraints guard ----
test('r259 constraints: Cheng Yaojin move speed remains 6.3 and renderHeroPortrait single-id wrapper works', () => {
  const fighter = HEROES.find(h => h.id === 'fighter');
  assert.equal(fighter.stats.speed, 6.3, 'Cheng Yaojin speed must stay 6.3');
  clearPortraitCache();
  disposePortraitStage();
  const url = renderHeroPortrait('fighter', 192, {
    stageFactory: () => ({ isLost: () => false, renderBust: id => `data:image/png;base64,${id}`, dispose() {} }),
  });
  assert.equal(url, 'data:image/png;base64,fighter');
  clearPortraitCache();
  disposePortraitStage();
});
