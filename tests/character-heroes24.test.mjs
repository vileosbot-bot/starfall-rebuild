// Regression tests for Round 24: Cheng Yaojin (fighter) refinement + 3D/2D/Portrait same-source convergence & HeroStage showcases.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { M, Q, VERTEX_STRIDE, MAT } from '../dist/glkit.js';
import {
  HERO_BUILDERS, HERO_SPECS, TANK_PALETTE, FIGHTER_PALETTE, MAGE_PALETTE, MARKSMAN_PALETTE, ASSASSIN_PALETTE,
  FIGHTER_AXE_SPEC,
} from '../dist/models3d.js';
import {
  HERO_GAIT, HERO_STAGE_PRESETS, HERO_PORTRAIT_CAMERA, evaluateHeroPose,
} from '../dist/render3d.js';
import { PORTRAIT_CAST, portraitSVG, portraitURL } from '../dist/portraits.js';
import { ROOT, serveDist, launch, openGame, startFrozen } from './browser-harness.mjs';

const DEG = Math.PI / 180;
const HERO_IDS = ['tank', 'fighter', 'mage', 'marksman', 'assassin'];

function computePoseFK(model, pose) {
  const P = model.pivots, parents = model.parents, W = {};
  const ho = pose.hipsOffset || [0, 0, 0];
  for (const j of model.joints) {
    const r = pose.joints[j] || [0, 0, 0];
    let loc = M.pivot(P[j], Q.toMat4(Q.fromEuler(r[0], r[1], r[2])));
    if (j === 'hips' && (ho[0] || ho[1] || ho[2])) {
      loc = M.mul(M.translate(ho[0], ho[1], ho[2]), loc);
    }
    W[j] = parents[j] ? M.mul(W[parents[j]], loc) : loc;
  }
  return W;
}

function geoBounds(geo, mat = null) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < geo.n; i += VERTEX_STRIDE) {
    let x = geo.buf[i], y = geo.buf[i + 1], z = geo.buf[i + 2];
    if (mat) {
      const p = M.project(mat, x, y, z);
      x = p[0]; y = p[1]; z = p[2];
    }
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  return { minX, maxX, minY, maxY, minZ, maxZ, dx: maxX - minX, dy: maxY - minY, dz: maxZ - minZ };
}

// ---- 1. Cheng Yaojin (fighter): kU proportions, worldH ~3.44 (2nd tallest), Xuan-Tie armor + dual 3D brass mirrors, helmet cheek/neck guards + flexible plume, toothy grin + 9-tuft reddish beard, multi-plate skirt, 1.86m Bagua axe + blazing edge + red tassel ----
test('r24 Cheng Yaojin (fighter): worldH ~3.44, kU proportions, Xuan-Tie armor + dual brass mirrors, cheek/neck helmet + flexible plume, grin + 9-tuft beard, 1.86m axe + tassel', () => {
  const cyj = HERO_BUILDERS.fighter('blue');
  const tank = HERO_BUILDERS.tank('blue');
  const mage = HERO_BUILDERS.mage('blue');
  const lg = HERO_BUILDERS.marksman('blue');
  const jk = HERO_BUILDERS.assassin('blue');

  // World height ~3.44, strictly 2nd tallest: tank > fighter > mage ≈ marksman > assassin
  assert.ok(cyj.worldHeight >= 3.38 && cyj.worldHeight <= 3.50, `Cheng Yaojin worldHeight ~3.44 (${cyj.worldHeight.toFixed(3)})`);
  assert.ok(tank.worldHeight > cyj.worldHeight && cyj.worldHeight > mage.worldHeight,
    `Height gradient tank(${tank.worldHeight.toFixed(2)}) > fighter(${cyj.worldHeight.toFixed(2)}) > mage(${mage.worldHeight.toFixed(2)})`);
  assert.ok(cyj.worldHeight > lg.worldHeight && cyj.worldHeight > jk.worldHeight);
  assert.ok(Math.abs(cyj.spec.shoulderX - 0.34) < 0.008, `Cheng Yaojin half-shoulder ~0.34 (${cyj.spec.shoulderX})`);
  assert.ok(Math.abs(cyj.spec.hipX - 0.15) < 0.008, `Cheng Yaojin hipX ~0.15 (${cyj.spec.hipX})`);
  const headRatio = cyj.height / cyj.headHeight;
  const legRatio = cyj.legHeight / cyj.height;
  assert.ok(headRatio >= 3.8 && headRatio <= 4.1, `head-body ratio ${headRatio.toFixed(2)} in [3.8, 4.1]`);
  assert.ok(legRatio >= 0.33 && legRatio <= 0.40, `leg ratio ${(legRatio * 100).toFixed(1)}% in [33%, 40%]`);

  // Grounded minY=0.0000 and all 6 materials present
  let minY = Infinity;
  const mats = new Set();
  for (const [k, geo] of Object.entries(cyj.groups)) {
    for (let i = 0; i < geo.n; i += VERTEX_STRIDE) {
      mats.add(Math.round(geo.buf[i + 10]));
      if (k !== 'weaponL' && k !== 'weaponR') minY = Math.min(minY, geo.buf[i + 1]);
    }
  }
  assert.ok(Math.abs(minY) < 0.005, `Cheng Yaojin grounded at minY=${minY.toFixed(4)}`);
  for (const m of [MAT.cloth, MAT.skin, MAT.leather, MAT.metal, MAT.crystal, MAT.fur]) {
    assert.ok(mats.has(m), `Cheng Yaojin uses material ${m}`);
  }

  // De-mismatch: Torso main armor is Xuan-Tie dark iron (NOT golden saint!), with TWO symmetric protruding 3D brass mirrors on front chest
  let xuanTieTorso = 0, mirrorL = 0, mirrorR = 0, goldenBackTorso = 0;
  for (let i = 0; i < cyj.groups.torso.n; i += VERTEX_STRIDE) {
    const x = cyj.groups.torso.buf[i], y = cyj.groups.torso.buf[i + 1], z = cyj.groups.torso.buf[i + 2];
    const r = cyj.groups.torso.buf[i + 6], g = cyj.groups.torso.buf[i + 7], b = cyj.groups.torso.buf[i + 8];
    const mat = Math.round(cyj.groups.torso.buf[i + 10]);
    if (mat === MAT.metal) {
      const isDarkIron = Math.abs(r - b) < 0.08 && r < 0.55;
      const isBrass = r > 0.55 && g > 0.35 && b < 0.52 && (r - b) > 0.25;
      if (isDarkIron) xuanTieTorso++;
      if (isBrass && y > 1.15 && y < 1.36 && z > 0.20) {
        if (x < -0.02) mirrorL++;
        if (x > 0.02) mirrorR++;
      }
      if (isBrass && z < 0.0) goldenBackTorso++; // Back of cuirass must be dark iron, not golden saint!
    }
  }
  assert.ok(xuanTieTorso > 500, `Torso cuirass is predominantly Xuan-Tie dark iron (${xuanTieTorso} verts)`);
  assert.ok(mirrorL > 100 && mirrorR > 100, `Dual symmetric 3D brass round chest mirrors (L=${mirrorL}, R=${mirrorR})`);
  assert.equal(goldenBackTorso, 0, 'Back of torso cuirass has ZERO golden-saint bright gold metal');

  // Head: iron helmet with dual cheek guards & rear neck guard, wide grinning teeth, reddish-brown 9-tuft beard, NO rigid red balls on head
  let ironCheekL = 0, ironCheekR = 0, ironNeckRear = 0, teethVerts = 0, redBeard = 0, rigidRedBall = 0;
  const hBase = cyj.spec.headBaseY, hH = cyj.spec.headH;
  for (let i = 0; i < cyj.groups.head.n; i += VERTEX_STRIDE) {
    const x = cyj.groups.head.buf[i], y = cyj.groups.head.buf[i + 1], z = cyj.groups.head.buf[i + 2];
    const r = cyj.groups.head.buf[i + 6], g = cyj.groups.head.buf[i + 7], b = cyj.groups.head.buf[i + 8];
    const mat = Math.round(cyj.groups.head.buf[i + 10]), line = cyj.groups.head.buf[i + 12];
    if (mat === MAT.metal && Math.abs(r - b) < 0.08 && r < 0.58) {
      if (y < hBase + hH * 0.62 && x < -0.18) ironCheekL++;
      if (y < hBase + hH * 0.62 && x > 0.18) ironCheekR++;
      if (y < hBase + hH * 0.60 && z < -0.20) ironNeckRear++;
    }
    if (mat === MAT.cloth && line <= 0.01 && r > 0.90 && g > 0.88 && b > 0.82 && y < hBase + hH * 0.35 && z > 0.16) teethVerts++;
    if (mat === MAT.fur && y < hBase + hH * 0.42 && r > g * 1.4 && r > b * 1.8) redBeard++;
    if (mat === MAT.fur && y > hBase + hH + 0.06 && z < -0.10) rigidRedBall++;
  }
  assert.ok(ironCheekL > 40 && ironCheekR > 40, `Iron helmet has dual cheek guards (L=${ironCheekL}, R=${ironCheekR})`);
  assert.ok(ironNeckRear > 40, `Iron helmet has rear neck guard (${ironNeckRear})`);
  assert.ok(teethVerts >= 18, `Wide toothy heroic grin present (${teethVerts} teeth verts)`);
  assert.ok(redBeard > 500, `9-tuft reddish-brown beard & curled mustache sculpted (${redBeard} verts)`);
  assert.equal(rigidRedBall, 0, 'Old rigid trailing red helmet spheres completely removed from static head');

  // Flexible multi-segment red helmet plume (plume0/1/2) & red axe tassel (tassel0/1) in model.extras
  for (const key of ['plume0', 'plume1', 'plume2', 'tassel0', 'tassel1']) {
    assert.ok(cyj.extras?.[key]?.count > 150, `Flexible chain extra '${key}' built (${cyj.extras?.[key]?.count} verts)`);
  }

  // Multi-plate war skirt (hips metal tassets + crimson swallowtail panels with team trim)
  assert.ok(cyj.groups.hips.count > 1800, `Multi-plate war skirt replaces old 4 flat quads (${cyj.groups.hips.count} hips verts)`);

  // 1.86m Bagua Xuanhua axe with blazing orange edge (#ffb057) & brass Bagua medallion
  const axeB = geoBounds(cyj.groups.weaponR);
  assert.ok(Math.abs(axeB.dy - FIGHTER_AXE_SPEC.length) < 0.08, `Xuanhua axe length ~1.86 (${axeB.dy.toFixed(3)})`);
  let blazingEdge = 0, baguaBrass = 0;
  for (let i = 0; i < cyj.groups.weaponR.n; i += VERTEX_STRIDE) {
    const r = cyj.groups.weaponR.buf[i + 6], g = cyj.groups.weaponR.buf[i + 7], b = cyj.groups.weaponR.buf[i + 8];
    const mat = Math.round(cyj.groups.weaponR.buf[i + 10]), line = cyj.groups.weaponR.buf[i + 12];
    if (mat === MAT.crystal && line <= 0.01 && r > 0.90 && g > 0.55 && b < 0.72) blazingEdge++;
    if (mat === MAT.metal && line <= 0.01 && r > 0.75 && g > 0.50 && b < 0.55) baguaBrass++;
  }
  assert.ok(blazingEdge > 100, `Xuanhua axe has blazing orange glowing edge (${blazingEdge} verts)`);
  assert.ok(baguaBrass > 150, `Xuanhua axe has brass Bagua medallion (${baguaBrass} verts)`);
  assert.equal(FIGHTER_PALETTE.ironDark, '#2c2729');
  assert.equal(FIGHTER_PALETTE.brass, '#e2a13a');
  assert.equal(FIGHTER_PALETTE.edge, '#ffb057');
});

// ---- 2. Cheng Yaojin bespoke poses: shoulder-carry run, axe-propped idle, two-handed combo (left-hand IK on shaft), s1/s2, ult horizontal axe 2.4 rev/s spin ----
test('r24 Cheng Yaojin poses: shoulder-carry run, TU stance-carry idle, two-handed atkA/atkB combo with left-hand IK, s1/s2 & ult horizontal axe spin', () => {
  const cyj = HERO_BUILDERS.fighter('blue');
  const s = cyj.spec, A = FIGHTER_AXE_SPEC;
  const gripErr = (pose, gY = A.gripLY) => {
    const W = computePoseFK(cyj, pose);
    const handL = M.project(W.foreL, -s.shoulderX, s.handY, 0.04);
    const gripL = M.project(W.weaponR, s.shoulderX, s.handY + gY, 0.04);
    return { err: Math.hypot(handL[0] - gripL[0], handL[1] - gripL[1], handL[2] - gripL[2]), W };
  };

  // Run: carry axe over right shoulder (axe head high & behind shoulder, left arm swinging freely)
  const runA = evaluateHeroPose(cyj, { move: 1, stride: 0.25, atk: -1, t: 1.0 });
  const runB = evaluateHeroPose(cyj, { move: 1, stride: 0.75, atk: -1, t: 1.0 });
  assert.equal(runA.action, 'run');
  const wRun = computePoseFK(cyj, runA);
  const runHead = M.project(wRun.weaponR, s.shoulderX, s.handY + A.headY, 0.04);
  assert.ok(runHead[1] > 1.45 && runHead[0] > 0.35 && runHead[2] < 0.05,
    `Run carries axe head over right shoulder (${runHead.slice(0, 3).map(v => v.toFixed(2))})`);
  assert.ok(Math.abs(runA.joints.armL[0] - runB.joints.armL[0]) > 40 * DEG, 'Left arm swings freely while right shoulder carries axe');
  assert.ok(HERO_GAIT.fighter.stride === 2.75 && HERO_GAIT.fighter.bob <= 0.06, 'Steady heavy stride parameters aligned with dw');

  // Idle: TU stance carry (orig TU @1155517), blade clear of the face, both hands on shaft
  const idle = evaluateHeroPose(cyj, { move: 0, atk: -1, t: 1.0 });
  assert.equal(idle.action, 'idle');
  const { err: idleErr, W: wIdle } = gripErr(idle);
  const idleButt = M.project(wIdle.weaponR, s.shoulderX, s.handY + A.buttY, 0.04);
  const idleHead = M.project(wIdle.weaponR, s.shoulderX, s.handY + A.headY, 0.04);
  assert.ok(idleButt[1] >= 0.9 && idleButt[1] <= 1.15 &&
    idleHead[1] >= 1.45 && idleHead[1] <= 1.75 && idleHead[0] > 1.0,
    `Original TU stance-carry keeps axe head clear of face (buttY=${idleButt[1].toFixed(2)}, headX=${idleHead[0].toFixed(2)}, headY=${idleHead[1].toFixed(2)})`);
  assert.ok(idleErr < 0.08, `Both hands rest on axe shaft in idle (left hand IK err=${idleErr.toFixed(3)}m)`);

  // Two-handed attack combo: atkA (vertical chop) & atkB (horizontal cleave) differ clearly, left hand IK locks on shaft
  const atkAWind = evaluateHeroPose(cyj, { move: 0, atk: 0.25, atkVariant: 0, t: 1.0 });
  const atkACut = evaluateHeroPose(cyj, { move: 0, atk: 0.56, atkVariant: 0, t: 1.0 });
  const atkBCut = evaluateHeroPose(cyj, { move: 0, atk: 0.58, atkVariant: 1, t: 1.0 });
  const { err: errAW, W: wAW } = gripErr(atkAWind);
  const { err: errAC, W: wAC } = gripErr(atkACut);
  const { err: errBC, W: wBC } = gripErr(atkBCut);
  const headAW = M.project(wAW.weaponR, s.shoulderX, s.handY + A.headY, 0.04);
  const headAC = M.project(wAC.weaponR, s.shoulderX, s.handY + A.headY, 0.04);
  const headBC = M.project(wBC.weaponR, s.shoulderX, s.handY + A.headY, 0.04);
  assert.ok(headAW[1] - headAC[1] > 1.5, `atkA executes massive vertical overhead chop (${headAW[1].toFixed(2)} -> ${headAC[1].toFixed(2)})`);
  assert.ok(Math.abs(headBC[1] - headAC[1]) > 0.45, `atkB horizontal cleave distinct from atkA vertical chop (${headBC[1].toFixed(2)} vs ${headAC[1].toFixed(2)})`);
  assert.ok(errAW < 0.08 && errAC < 0.08 && errBC < 0.08, `Two-handed combo left-hand IK stays locked on shaft (${errAW.toFixed(3)}/${errAC.toFixed(3)}/${errBC.toFixed(3)}m)`);

  // s1 wide slash & s2 forward dash lunge
  const s1Wind = evaluateHeroPose(cyj, { move: 0, skill: 's1', skillProg: 0.20, t: 1.0 });
  const s1Cut = evaluateHeroPose(cyj, { move: 0, skill: 's1', skillProg: 0.55, t: 1.0 });
  assert.equal(s1Cut.action, 's1');
  assert.ok(Math.abs(s1Cut.joints.torso[1] - s1Wind.joints.torso[1]) > 40 * DEG, 's1 executes wide torso-twisting horizontal slash');
  const s2 = evaluateHeroPose(cyj, { move: 0, skill: 's2', skillProg: 0.45, t: 1.0 });
  assert.equal(s2.action, 's2');
  assert.ok(s2.joints.hips[0] > 20 * DEG && gripErr(s2).err < 0.08, 's2 lunges forward gripping axe with both hands');

  // ult: two-handed horizontal axe high-speed self-spin (~2.4 rev/s)
  const ultEarly = evaluateHeroPose(cyj, { move: 0, skill: 'ult', spinAge: 0.5, t: 1.0 });
  const ultLate = evaluateHeroPose(cyj, { move: 0, skill: 'ult', spinAge: 1.5, t: 1.0 });
  assert.equal(ultLate.action, 'ult');
  const spinRateRevPerSec = Math.abs(ultLate.rootSpinY - ultEarly.rootSpinY) / (Math.PI * 2);
  assert.ok(Math.abs(spinRateRevPerSec - 2.4) < 0.05, `ult spins at 2.4 rev/s (${spinRateRevPerSec.toFixed(2)} rev/s)`);
  const { err: ultErr, W: wUlt } = gripErr(ultLate);
  const ultButt = M.project(wUlt.weaponR, s.shoulderX, s.handY + A.buttY, 0.04);
  const ultHead = M.project(wUlt.weaponR, s.shoulderX, s.handY + A.headY, 0.04);
  assert.ok(Math.abs(ultHead[1] - ultButt[1]) < 0.20, `ult holds axe horizontally flat (buttY=${ultButt[1].toFixed(2)}, headY=${ultHead[1].toFixed(2)})`);
  assert.ok(Math.hypot(ultHead[0], ultHead[2]) > 1.0, `ult sweeps axe wide outward (r=${Math.hypot(ultHead[0], ultHead[2]).toFixed(2)}m)`);
  assert.ok(ultErr < 0.08, `ult grips axe with both hands (left-hand IK err=${ultErr.toFixed(3)}m)`);
});

// ---- 3. 3D / 2D / Portrait SVG fallback same-source convergence (zero legacy mismatches across all 5 heroes) ----
test('r24 3D/2D/Portrait same-source convergence: render.js & portraits.js aligned with 3D *_PALETTE, HeroStage presets & portrait cameras', () => {
  // 2D render.js Cheng Yaojin sync: Xuan-Tie dark iron + dual brass mirrors + iron helmet + red plume + blazing axe edge + red tassel
  const renderSrc = fs.readFileSync(path.join(ROOT, 'dist', 'render.js'), 'utf8');
  assert.match(renderSrc, /fighter:\s*\{[^}]*cloth:\s*'#cc3a26'[^}]*metal:\s*'#e2a13a'[^}]*dark:\s*'#2c2729'/, 'render.js HERO_STYLE.fighter matches FIGHTER_PALETTE');
  assert.match(renderSrc, /#ffb057/, 'render.js draws Cheng Yaojin blazing orange axe edge');
  assert.match(renderSrc, /flowing flexible red plume/i, 'render.js draws Cheng Yaojin red-plume iron helmet');

  // Fallback SVG portraits.js: all 5 heroes match upgraded 3D palettes & signature props, zero legacy mismatches
  assert.equal(PORTRAIT_CAST.tank.color, TANK_PALETTE.bronze);
  assert.equal(PORTRAIT_CAST.fighter.color, FIGHTER_PALETTE.red);
  assert.equal(PORTRAIT_CAST.fighter.dark, FIGHTER_PALETTE.ironDark);
  assert.equal(PORTRAIT_CAST.mage.color, MAGE_PALETTE.cloak);
  assert.equal(PORTRAIT_CAST.marksman.color, MARKSMAN_PALETTE.robe);
  assert.equal(PORTRAIT_CAST.assassin.dark, ASSASSIN_PALETTE.suit);

  const svgTank = portraitSVG('tank', { full: true });
  assert.match(svgTank, /data-part="tank-mane"/);
  assert.match(svgTank, /data-part="tank-headband"/);
  assert.match(svgTank, /data-part="tank-lacquer-shield"/);
  assert.match(svgTank, /data-part="tank-han-sword"/);

  const svgFighter = portraitSVG('fighter', { full: true });
  assert.match(svgFighter, /data-part="fighter-helmet"/);
  assert.match(svgFighter, /data-part="fighter-plume"/);
  assert.match(svgFighter, /data-part="fighter-brass-mirrors"/);
  assert.match(svgFighter, /data-part="fighter-grin"/);
  assert.match(svgFighter, /data-part="fighter-axe-tassel"/);
  assert.match(svgFighter, /#ffb057/);

  const svgMage = portraitSVG('mage', { full: true });
  assert.match(svgMage, /data-part="mage-crimson-cloak"/);
  assert.match(svgMage, /data-part="mage-fur-collar"/);
  assert.match(svgMage, /data-part="mage-fur-brim"/);
  assert.match(svgMage, /data-part="mage-huadian"/);
  assert.match(svgMage, /data-part="mage-pipa"/);
  assert.doesNotMatch(svgMage, /#8bdaf4|#a4dce7|#b8f1ef/i, 'Wang Zhaojun SVG completely purged of old ice-blue crystal crown colors');

  const svgMarksman = portraitSVG('marksman', { full: true });
  assert.match(svgMarksman, /data-part="marksman-cap-feathers"/);
  assert.match(svgMarksman, /data-part="marksman-frosted-sideburns"/);
  assert.match(svgMarksman, /data-part="marksman-left-pauldron"/);
  assert.match(svgMarksman, /data-part="marksman-recurve-bow"/);
  assert.doesNotMatch(svgMarksman, /#91c992|#779a75/i, 'Li Guang SVG completely purged of old grass-green palette');

  const svgAssassin = portraitSVG('assassin', { full: true });
  assert.match(svgAssassin, /data-part="assassin-topknot"/);
  assert.match(svgAssassin, /data-part="assassin-bare-face"/);
  assert.match(svgAssassin, /data-part="assassin-ink-scarf"/);
  assert.match(svgAssassin, /data-part="assassin-scroll-tube"/);
  assert.match(svgAssassin, /data-part="assassin-main-dagger"/);
  assert.doesNotMatch(svgAssassin, /-hood\)/, 'Jing Ke SVG completely purged of western purple hood');

  for (const id of HERO_IDS) {
    assert.ok(portraitURL(id).startsWith('data:image/svg+xml'), `${id} fallback portraitURL valid`);
    assert.ok(HERO_STAGE_PRESETS[id]?.actions?.length >= 3, `${id} HeroStage preset defines >=3 rotating showcase actions`);
    assert.ok(HERO_PORTRAIT_CAMERA[id]?.dist > 2.0, `${id} offscreen 3D portrait camera configured`);
  }
});

// ---- 4. WebGL2 offscreen 3D portraits + HeroStage 5-hero showcase poses & action cycling + UI portrait source identity ----
test('r24 WebGL2 offscreen 3D portraits, HeroStage 5-hero showcase & select/HUD portrait convergence', async t => {
  const { browser, skip } = await launch();
  if (skip) { t.skip(skip); return; }
  const server = await serveDist();
  try {
    const { context, page, errors } = await openGame(browser, server.url, { width: 960, height: 540 });
    await page.evaluate(() => window.__starfall.select());
    // Stage readiness and the five independent 3D readbacks can now arrive
    // separately; wait for the real PNGs, not just for their stage sibling.
    await page.waitForFunction(() => {
      const imgs=[...document.querySelectorAll('#roster .hero-card img')];
      return !!window.__starfall.stage && imgs.length===5 &&
        imgs.every(img=>img.complete && img.naturalWidth===192 && img.src.startsWith('data:image/png;base64,'));
    }, null, { timeout: 30000 });

    const selectCheck = await page.evaluate(() => {
      const imgs = [...document.querySelectorAll('#roster .hero-card')].map(card => ({
        id: card.dataset.hero,
        src: card.querySelector('img')?.getAttribute('src') || '',
        w: card.querySelector('img')?.naturalWidth || 0,
      }));
      const stage = window.__starfall.stage;
      const stageResults = {};
      for (const id of ['tank', 'fighter', 'mage', 'marksman', 'assassin']) {
        stage.setHero(id);
        stage.clock = 1.0;
        const stIdle = stage.getShowcaseState(1.0);
        stage.draw(1 / 60);
        const stAct0 = stage.getShowcaseState(4.0);
        stage.draw(1 / 60);
        const stAct1 = stage.getShowcaseState(9.0);
        stageResults[id] = {
          idleAction: stIdle.inAction,
          act0: stAct0.actSpec.kind + ':' + (stAct0.actSpec.skill ?? stAct0.actSpec.variant),
          act1: stAct1.actSpec.kind + ':' + (stAct1.actSpec.skill ?? stAct1.actSpec.variant),
          baseYaw: stIdle.preset.baseYaw,
        };
      }
      return { imgs, stageResults };
    });

    assert.equal(selectCheck.imgs.length, 5, '5 hero cards rendered in roster');
    const uniqueSrcs = new Set(selectCheck.imgs.map(i => i.src));
    assert.equal(uniqueSrcs.size, 5, 'All 5 hero portraits are distinct rendered images');
    for (const img of selectCheck.imgs) {
      assert.ok(img.src.startsWith('data:image/png;base64,'), `${img.id} select portrait rendered from WebGL2 3D pipeline (not static mismatch)`);
      assert.ok(img.src.length > 4000, `${img.id} offscreen 3D portrait PNG is non-blank HD image (${img.src.length} chars)`);
    }
    for (const id of HERO_IDS) {
      const r = selectCheck.stageResults[id];
      assert.equal(r.idleAction, false, `${id} HeroStage starts in bespoke standing showcase stance at clock=1`);
      assert.notEqual(r.act0, r.act1, `${id} HeroStage cycles between distinct showcase actions (${r.act0} -> ${r.act1})`);
    }

    // Enter battle as Cheng Yaojin and verify HUD portrait src === select screen portrait src (100% same-source!)
    const selectFighterSrc = selectCheck.imgs.find(i => i.id === 'fighter').src;
    await startFrozen(page, { heroId: 'fighter', seed: 1122, seconds: 2, clock: 1.5 });
    const hudCheck = await page.evaluate(() => ({
      playerSrc: document.querySelector('#player-portrait img')?.getAttribute('src') || '',
      mates: [...document.querySelectorAll('#team-strip img')].map(el => el.getAttribute('src') || ''),
    }));
    assert.equal(hudCheck.playerSrc, selectFighterSrc, 'Battle HUD player portrait is byte-identical to hero-select 3D portrait');
    assert.ok(hudCheck.mates.length === 4 && hudCheck.mates.every(s => s.startsWith('data:image/png;base64,')), 'All 4 teammate HUD portraits use WebGL2 3D portraits');
    assert.deepEqual(errors, [], 'Zero console/page/WebGL2 errors across HeroStage & offscreen portrait pipeline');
    await context.close();
  } finally {
    await browser.close();
    await server.close();
  }
});

// ---- 5. WebGL2 Cheng Yaojin combat runtime: shoulder-carry run, combo, s1/s2/ult spin & 10-hero mirror match readability smoke ----
test('r24 WebGL2 Cheng Yaojin combat poses (s1/s2/ult spin) & 10-hero mirror team readability smoke', async t => {
  const { browser, skip } = await launch();
  if (skip) { t.skip(skip); return; }
  const server = await serveDist();
  try {
    const { context, page, errors } = await openGame(browser, server.url, { width: 960, height: 540 });
    await startFrozen(page, { heroId: 'fighter', seed: 1122, seconds: 2, clock: 1.5 });

    const combat = await page.evaluate(() => {
      const s = window.__starfall, w = s.world, r = s.renderer, p = w.player;
      p.level = 6; p.skillLevels = [1, 1, 1]; p.mp = p.maxMp; p.cooldowns = [0, 0, 0]; p._castingUntil = 0;
      // Trigger s1, s2, and ult spin and advance cleanly
      const c1 = w.command({ type: 'cast', slot: 0, x: p.x + 3, y: p.y });
      s.advance(0.18, 2.0);
      const stAfterS1 = r.state.get(p.id)?.skill || null;

      p.cooldowns[1] = 0; p.mp = p.maxMp; p._castingUntil = 0;
      const c2 = w.command({ type: 'cast', slot: 1, x: p.x + 4, y: p.y });
      s.advance(0.14, 2.2);

      p.cooldowns[2] = 0; p.mp = p.maxMp; p._castingUntil = 0;
      const c3 = w.command({ type: 'cast', slot: 2, x: p.x, y: p.y });
      s.advance(0.25, 2.5);
      const spinActive = !!r.vfx.spinAuras.get(p.id) || (p._spinUntil || 0) > r.time;

      // Gather all 10 heroes (blue 5 + red 5 mirror) into view and render 2 frames
      const heroes = w.entities.filter(e => e.type === 'hero' && e.alive);
      heroes.forEach((h, i) => {
        const ang = (i / heroes.length) * Math.PI * 2;
        h.x = p.x + Math.cos(ang) * 4.5;
        h.y = p.y + Math.sin(ang) * 4.5;
      });
      s.advance(1 / 30, 2.6);
      return {
        c1: c1.ok, c2: c2.ok, c3: c3.ok,
        stAfterS1, spinActive,
        heroCount: heroes.length,
        blueCount: heroes.filter(h => h.team === 'blue').length,
        redCount: heroes.filter(h => h.team === 'red').length,
        drawCalls: r.stats.drawCalls,
      };
    });

    assert.equal(combat.c1, true, 'Cheng Yaojin s1 cast succeeded');
    assert.equal(combat.c2, true, 'Cheng Yaojin s2 cast succeeded');
    assert.equal(combat.c3, true, 'Cheng Yaojin ult cast succeeded');
    assert.equal(combat.spinActive, true, 'Cheng Yaojin ult spin aura & spin pose active');
    assert.equal(combat.heroCount, 10, 'All 10 heroes (blue 5 + red 5) rendered together');
    assert.equal(combat.blueCount, 5);
    assert.equal(combat.redCount, 5);
    assert.ok(combat.drawCalls > 150, `10-hero teamfight rendered full articulated meshes + outlines (${combat.drawCalls} drawCalls)`);
    assert.deepEqual(errors, [], 'Zero WebGL2/page errors during Cheng Yaojin skill combat & 10-hero teamfight');
    await context.close();
  } finally {
    await browser.close();
    await server.close();
  }
});
