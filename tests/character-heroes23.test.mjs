// Regression tests for Round 23: Jing Ke (assassin) + Li Guang (marksman) Guofeng hero remodels.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { M, Q, VERTEX_STRIDE, MAT } from '../dist/glkit.js';
import {
  HERO_BUILDERS, HERO_SPECS, ASSASSIN_PALETTE, MARKSMAN_PALETTE,
  ASSASSIN_SCROLL_SPEC, MARKSMAN_BOW_SPEC,
} from '../dist/models3d.js';
import { HERO_GAIT, evaluateHeroPose } from '../dist/render3d.js';

const DEG = Math.PI / 180;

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

// ---- 1. Jing Ke (assassin): lean GU proportions, bareheaded topknot, Dukang scroll tube, long ink-dipped scarf, asymmetric reverse-grip daggers ----
test('r23 Jing Ke (assassin): worldH ~3.18, GU proportions, no hood/mask, Dukang scroll tube & unroll extras, ink-dipped scarf & asymmetric daggers', () => {
  const jk = HERO_BUILDERS.assassin('blue');

  // World height ~3.18, half-shoulder 0.275, hipX 0.11, head:body in [3.8, 4.3], leg ~33-40%
  assert.ok(jk.worldHeight >= 3.12 && jk.worldHeight <= 3.24, `Jing Ke worldHeight ~3.18 (${jk.worldHeight.toFixed(3)})`);
  assert.ok(Math.abs(jk.spec.shoulderX - 0.275) < 0.008, `Jing Ke half-shoulder ~0.275 (${jk.spec.shoulderX})`);
  assert.ok(Math.abs(jk.spec.hipX - 0.11) < 0.008, `Jing Ke hipX ~0.11 (${jk.spec.hipX})`);
  const headRatio = jk.height / jk.headHeight;
  const legRatio = jk.legHeight / jk.height;
  assert.ok(headRatio >= 3.8 && headRatio <= 4.3, `Jing Ke head-body ratio ${headRatio.toFixed(2)} in [3.8, 4.3]`);
  assert.ok(legRatio >= 0.33 && legRatio <= 0.40, `Jing Ke leg ratio ${(legRatio * 100).toFixed(1)}%`);

  // No purple hood / no black face mask on head: MAT.cloth on head is ONLY white hair-tie & eye sclera/lashes (never dark purple hood dome or lower-face mask!)
  const headGeo = jk.groups.head;
  let darkPurpleHood = 0, darkMask = 0, whiteHairTie = 0, hairFur = 0;
  for (let i = 0; i < headGeo.n; i += VERTEX_STRIDE) {
    const y = headGeo.buf[i + 1], z = headGeo.buf[i + 2];
    const r = headGeo.buf[i + 6], g = headGeo.buf[i + 7], b = headGeo.buf[i + 8];
    const mat = Math.round(headGeo.buf[i + 10]), line = headGeo.buf[i + 12];
    if (mat === MAT.cloth && line > 0.5) {
      if (b > r * 1.15 && r < 0.45 && g < 0.35) darkPurpleHood++;
      if (z > 0.10 && y < jk.spec.headBaseY + jk.spec.headH * 0.40 && r < 0.30 && g < 0.30 && b < 0.35) darkMask++;
      if (r > 0.72 && g > 0.70 && b > 0.65 && z < -0.05) whiteHairTie++;
    }
    if (mat === MAT.fur) hairFur++;
  }
  assert.equal(darkPurpleHood, 0, 'Jing Ke has ZERO western purple hood cloth vertices on head');
  assert.equal(darkMask, 0, 'Jing Ke has ZERO black face mask vertices covering lower face');
  assert.ok(whiteHairTie > 80, `Jing Ke has white cloth hair-tie & trailing ribbons (${whiteHairTie} verts)`);
  assert.ok(hairFur > 350, `Jing Ke has sculpted topknot & 4 loose hair strands (${hairFur} verts)`);

  // Diagonal Dukang map scroll tube on back of torso (vermilion-brown lacquer + bronze caps at z < -0.17)
  let tubeLacquer = 0, tubeBronze = 0;
  for (let i = 0; i < jk.groups.torso.n; i += VERTEX_STRIDE) {
    const z = jk.groups.torso.buf[i + 2];
    const r = jk.groups.torso.buf[i + 6], g = jk.groups.torso.buf[i + 7], b = jk.groups.torso.buf[i + 8];
    const mat = Math.round(jk.groups.torso.buf[i + 10]);
    if (z < -0.17 && mat === MAT.leather && r > g * 1.3 && r > b * 1.5) tubeLacquer++;
    if (z < -0.17 && mat === MAT.metal && r > 0.4 && g > 0.3 && b < 0.3) tubeBronze++;
  }
  assert.ok(tubeLacquer > 40, `Jing Ke carries vermilion-brown Dukang scroll tube on back (${tubeLacquer} verts)`);
  assert.ok(tubeBronze > 60, `Dukang scroll tube has dual bronze caps (${tubeBronze} verts)`);

  // Long asymmetric white-to-ink scarf across cape0/1/2 reaching calf back (z <= -0.85)
  const c0B = geoBounds(jk.groups.cape0), c2B = geoBounds(jk.groups.cape2);
  assert.ok(c2B.minZ <= -0.85, `Jing Ke long scarf trails back to z=${c2B.minZ.toFixed(2)} (<= -0.85)`);
  let whiteTop = 0, inkTip = 0;
  for (let i = 0; i < jk.groups.cape0.n; i += VERTEX_STRIDE) {
    if (jk.groups.cape0.buf[i + 6] > 0.78 && jk.groups.cape0.buf[i + 7] > 0.75) whiteTop++;
  }
  for (let i = 0; i < jk.groups.cape2.n; i += VERTEX_STRIDE) {
    if (jk.groups.cape2.buf[i + 6] < 0.22 && jk.groups.cape2.buf[i + 7] < 0.22) inkTip++;
  }
  assert.ok(whiteTop > 20 && inkTip > 12, `Scarf gradients from white (${whiteTop}) to ink-dipped tip (${inkTip})`);

  // Asymmetric twin daggers: weaponR (poisoned cyan-steel reverse-grip) longer than weaponL (short plain-steel), no neon purple #b48cff
  const rB = geoBounds(jk.groups.weaponR), lB = geoBounds(jk.groups.weaponL);
  assert.ok(rB.dz > lB.dz + 0.10, `Main dagger (${rB.dz.toFixed(3)}) is clearly longer than offhand dagger (${lB.dz.toFixed(3)})`);
  assert.ok(rB.minZ < -0.40, `Main dagger points backward in reverse grip (minZ=${rB.minZ.toFixed(3)})`);
  let neonPurple = 0, coldEdge = 0;
  for (const wp of [jk.groups.weaponR, jk.groups.weaponL]) {
    for (let i = 0; i < wp.n; i += VERTEX_STRIDE) {
      const r = wp.buf[i + 6], g = wp.buf[i + 7], b = wp.buf[i + 8];
      if (r > 0.55 && b > 0.85 && g < 0.65) neonPurple++;
      if (wp === jk.groups.weaponR && Math.round(wp.buf[i + 10]) === MAT.crystal && g > 0.85 && b > 0.85) coldEdge++;
    }
  }
  assert.equal(neonPurple, 0, 'No neon-purple glow #b48cff on Jing Ke daggers');
  assert.ok(coldEdge > 20, `Main dagger has cold-white poisoned edge (${coldEdge} verts)`);

  // Dynamic unrolling Dukang silk scroll extras (furlTop + 5 furlRows + furlBot)
  assert.ok(jk.extras && jk.extras.furlTop.count > 20 && jk.extras.furlBot.count > 40, 'Jing Ke has Dukang scroll top & bottom rollers');
  for (let r = 0; r < ASSASSIN_SCROLL_SPEC.rows; r++) {
    assert.ok(jk.extras[`furlRow${r}`]?.count > 12, `Dukang scroll furlRow${r} built`);
  }
  assert.equal(jk.style.headgear, 'bare_topknot');
  assert.equal(jk.style.scrollTube, 'dukang_map');
  assert.equal(ASSASSIN_PALETTE.steel, '#9fc2c8');
});

// ---- 2. Li Guang (marksman): ape-arm RU proportions, Han black-lacquer cap + dual striped pheasant feathers, left pauldron, right-hip quiver, jade thumb ring, recurve horn bow ----
test('r23 Li Guang (marksman): worldH ~3.26, ape-arm RU proportions, dual pheasant cap, asymmetric left pauldron, right-hip quiver, jade ring & recurve bow', () => {
  const lg = HERO_BUILDERS.marksman('blue');
  const tank = HERO_BUILDERS.tank('blue');

  // World height ~3.26, half-shoulder 0.31, hipX 0.125, ape-arm reach (elbowY 1.05, wristY 0.76, handY 0.67)
  assert.ok(lg.worldHeight >= 3.20 && lg.worldHeight <= 3.34, `Li Guang worldHeight ~3.26 (${lg.worldHeight.toFixed(3)})`);
  assert.ok(Math.abs(lg.spec.shoulderX - 0.31) < 0.008, `Li Guang half-shoulder ~0.31 (${lg.spec.shoulderX})`);
  assert.ok(Math.abs(lg.spec.hipX - 0.125) < 0.008, `Li Guang hipX ~0.125 (${lg.spec.hipX})`);
  assert.ok(Math.abs(lg.spec.elbowY - 1.05) < 0.02, `Li Guang ape-arm elbowY ~1.05 (${lg.spec.elbowY})`);
  assert.ok(Math.abs(lg.spec.wristY - 0.76) < 0.02, `Li Guang ape-arm wristY ~0.76 (${lg.spec.wristY})`);
  assert.ok(Math.abs(lg.spec.handY - 0.67) < 0.02, `Li Guang ape-arm handY ~0.67 (${lg.spec.handY})`);
  assert.ok((lg.spec.shoulderY - lg.spec.handY) >= 0.69, `Li Guang ape-arm length ${(lg.spec.shoulderY - lg.spec.handY).toFixed(3)} >= 0.69`);
  const headRatio = lg.height / lg.headHeight;
  const legRatio = lg.legHeight / lg.height;
  assert.ok(headRatio >= 3.8 && headRatio <= 4.3, `Li Guang head-body ratio ${headRatio.toFixed(2)} in [3.8, 4.3]`);
  assert.ok(legRatio >= 0.33 && legRatio <= 0.40, `Li Guang leg ratio ${(legRatio * 100).toFixed(1)}%`);

  // Dual tiger-striped pheasant feathers on head (both -X and +X reaching back z < -0.50) + black-lacquer cap
  const headB = geoBounds(lg.groups.head);
  assert.ok(headB.minZ < -0.50, `Dual 0.60 pheasant feathers sweep back to z=${headB.minZ.toFixed(2)}`);
  assert.ok(headB.maxY * lg.worldScale < tank.worldHeight * 1.15, 'Pheasant feathers stay below Fan Kuai tallest height');
  let capBlack = 0, featherL = 0, featherR = 0, frostedHair = 0;
  for (let i = 0; i < lg.groups.head.n; i += VERTEX_STRIDE) {
    const x = lg.groups.head.buf[i], z = lg.groups.head.buf[i + 2];
    const r = lg.groups.head.buf[i + 6], g = lg.groups.head.buf[i + 7], b = lg.groups.head.buf[i + 8];
    const mat = Math.round(lg.groups.head.buf[i + 10]);
    if (mat === MAT.leather && r < 0.25 && g < 0.25 && b < 0.28) capBlack++;
    if (mat === MAT.fur && z < -0.25 && r > g * 1.1 && r > b * 1.3) {
      if (x < -0.05) featherL++;
      if (x > 0.05) featherR++;
    }
    if (mat === MAT.fur && Math.abs(r - g) < 0.05 && r > 0.35 && r < 0.55) frostedHair++;
  }
  assert.ok(capBlack > 150, `Li Guang wears Han black-lacquer cap (${capBlack} verts)`);
  assert.ok(featherL > 80 && featherR > 80, `Li Guang wears DUAL striped pheasant tail feathers (L=${featherL}, R=${featherR})`);
  assert.ok(frostedHair > 40, `Li Guang has frosted grey sideburns (${frostedHair} verts)`);

  // Asymmetric LEFT shoulder pauldron ONLY (armL has iron/leather lamellar armor, armR has zero metal pauldron)
  let armLMetal = 0, armRMetal = 0;
  for (let i = 0; i < lg.groups.armL.n; i += VERTEX_STRIDE) if (Math.round(lg.groups.armL.buf[i + 10]) === MAT.metal) armLMetal++;
  for (let i = 0; i < lg.groups.armR.n; i += VERTEX_STRIDE) if (Math.round(lg.groups.armR.buf[i + 10]) === MAT.metal) armRMetal++;
  assert.ok(armLMetal > 100 && armRMetal === 0, `Asymmetric left pauldron only (armL metal=${armLMetal}, armR metal=${armRMetal})`);

  // Right-back hip quiver on hips (x > 0.16, z < -0.05), NO quiver on back of torso
  let hipQuiverArrows = 0, torsoBackQuiver = 0;
  for (let i = 0; i < lg.groups.hips.n; i += VERTEX_STRIDE) {
    const x = lg.groups.hips.buf[i], z = lg.groups.hips.buf[i + 2];
    if (x > 0.16 && z < -0.05 && Math.round(lg.groups.hips.buf[i + 10]) === MAT.fur) hipQuiverArrows++;
  }
  for (let i = 0; i < lg.groups.torso.n; i += VERTEX_STRIDE) {
    const z = lg.groups.torso.buf[i + 2];
    if (z < -0.22 && Math.round(lg.groups.torso.buf[i + 10]) === MAT.leather) torsoBackQuiver++;
  }
  assert.ok(hipQuiverArrows > 80, `Right-hip quiver holds white-fletched arrows (${hipQuiverArrows} verts)`);
  assert.equal(torsoBackQuiver, 0, 'Old back-of-torso quiver completely removed');

  // Right thumb white jade archer ring on foreR
  let jadeRing = 0;
  for (let i = 0; i < lg.groups.foreR.n; i += VERTEX_STRIDE) {
    if (Math.round(lg.groups.foreR.buf[i + 10]) === MAT.crystal) jadeRing++;
  }
  assert.ok(jadeRing > 40, `Right hand wears white jade thumb ring (${jadeRing} verts)`);

  // Black-lacquer recurve horn bow + movable extras (bowUp, bowDn, bowStrUp, bowStrDn, arrow)
  assert.ok(lg.groups.weaponL.count > 60, 'weaponL holds vermilion silk bow grip');
  for (const k of ['bowUp', 'bowDn', 'bowStrUp', 'bowStrDn', 'arrow']) {
    assert.ok(lg.extras?.[k]?.count > 20, `Li Guang bow extra '${k}' built (${lg.extras?.[k]?.count})`);
  }
  assert.equal(lg.style.weapon, 'recurve_horn_bow');
  assert.equal(lg.style.quiver, 'right_hip');
  assert.equal(MARKSMAN_PALETTE.robe, '#2f6f78');
});

// ---- 3. Jing Ke bespoke poses: 24° stealth sprint, low crouch idle, atkA/atkB dual combo, s1 dash, s2 fan throw, ult scroll unroll + -120° spin ----
test('r23 Jing Ke bespoke poses: 24° stealth sprint, low crouch idle, atkA/atkB combo, s1/s2 & ult Dukang scroll unroll + -120° spin', () => {
  const jk = HERO_BUILDERS.assassin('blue');
  assert.equal(HERO_GAIT.assassin.stride, 3.0);
  assert.ok(Math.abs(HERO_GAIT.assassin.lean - 24 * DEG) < 1e-4, 'assassin gait lean is 24°');
  assert.equal(HERO_GAIT.assassin.drop, 0.12);
  assert.equal(HERO_GAIT.assassin.lift, 0.30);

  // Idle: low crouch (-0.10) + hip twist (+20°), furl hidden
  const idle = evaluateHeroPose(jk, { move: 0, atk: -1, t: 0 });
  assert.equal(idle.action, 'idle');
  assert.ok(Math.abs(idle.hipsOffset[1] - (-0.10)) < 0.015, `idle hipsOffset Y ${idle.hipsOffset[1].toFixed(3)} (~-0.10)`);
  assert.ok(Math.abs(idle.joints.hips[1] / DEG - 20) < 2, `idle hip twist ${(idle.joints.hips[1] / DEG).toFixed(1)}° (~+20°)`);
  assert.equal(idle.furlScale, 0, 'Dukang scroll hidden in idle');

  // Stealth sprint: total forward lean 24°, left arm swings ±16° (~32°), right dagger arm steady ∓5° (~10°)
  const run0 = evaluateHeroPose(jk, { move: 1, stride: 0.0, atk: -1, t: 0 });
  const runHalf = evaluateHeroPose(jk, { move: 1, stride: 0.5, atk: -1, t: 0 });
  assert.equal(run0.action, 'run');
  const leanDeg = (run0.joints.hips[0] + run0.joints.torso[0]) / DEG;
  assert.ok(Math.abs(leanDeg - 24) < 1.5, `stealth sprint total lean ${leanDeg.toFixed(1)}° (~24°)`);
  const armLSwing = Math.abs(run0.joints.armL[0] - runHalf.joints.armL[0]) / DEG;
  const armRSwing = Math.abs(run0.joints.armR[0] - runHalf.joints.armR[0]) / DEG;
  assert.ok(armLSwing >= 28 && armLSwing <= 36, `left arm sprint swing ${armLSwing.toFixed(1)}° (~32° = ±16°)`);
  assert.ok(armRSwing >= 8 && armRSwing <= 12, `right dagger arm steady ${armRSwing.toFixed(1)}° (~10° = ∓5°)`);

  // Dual-stage normal attack combo: atkA (armR 10° -> -74°, torsoY +14° -> -30°) vs atkB (armL 30° -> -84°, wepL -> -176°)
  const atkAWind = evaluateHeroPose(jk, { move: 0, atk: 0.22, atkKind: 'atkA', t: 0 });
  const atkASlash = evaluateHeroPose(jk, { move: 0, atk: 0.57, atkKind: 'atkA', t: 0 });
  assert.equal(atkAWind.action, 'attack');
  assert.ok(atkAWind.joints.armR[0] / DEG >= 5, `atkA windup armR ${(atkAWind.joints.armR[0] / DEG).toFixed(1)}° (~+10°)`);
  assert.ok(atkASlash.joints.armR[0] / DEG <= -68, `atkA slash armR ${(atkASlash.joints.armR[0] / DEG).toFixed(1)}° (~-74°)`);
  assert.ok(atkAWind.joints.torso[1] / DEG >= 10 && atkASlash.joints.torso[1] / DEG <= -25, 'atkA chest twists +14° -> -30°');

  const atkBWind = evaluateHeroPose(jk, { move: 0, atk: 0.22, atkKind: 'atkB', t: 0 });
  const atkBCut = evaluateHeroPose(jk, { move: 0, atk: 0.57, atkKind: 'atkB', t: 0 });
  assert.ok(atkBWind.joints.armL[0] / DEG >= 24, `atkB windup armL ${(atkBWind.joints.armL[0] / DEG).toFixed(1)}° (~+30°)`);
  assert.ok(atkBCut.joints.armL[0] / DEG <= -78, `atkB cut armL ${(atkBCut.joints.armL[0] / DEG).toFixed(1)}° (~-84°)`);
  assert.ok(atkBCut.joints.weaponL[0] / DEG <= -165, `atkB offhand dagger whips to ${(atkBCut.joints.weaponL[0] / DEG).toFixed(1)}° (~-176°)`);

  // s1 dart dash & s2 triple-dagger throw
  const s1 = evaluateHeroPose(jk, { move: 0, atk: -1, skill: 's1', skillProg: 0.5, t: 0 });
  assert.equal(s1.action, 's1');
  assert.ok(s1.hipsOffset[1] <= -0.22 && (s1.joints.hips[0] + s1.joints.torso[0]) / DEG >= 58, 's1 skims low to ground');
  const s2 = evaluateHeroPose(jk, { move: 0, atk: -1, skill: 's2', skillProg: 0.55, t: 0 });
  assert.equal(s2.action, 's2');
  assert.ok(s2.joints.armL[0] / DEG <= -75 && s2.joints.torso[1] / DEG <= -24, 's2 spreads arm to throw 3 daggers');

  // ult Dukang map unroll (0.07..0.30 unroll, 0.55..0.77 roll back) + -120° self-spin
  const ultStart = evaluateHeroPose(jk, { move: 0, atk: -1, skill: 'ult', skillProg: 0.05, t: 0 });
  const ultMid = evaluateHeroPose(jk, { move: 0, atk: -1, skill: 'ult', skillProg: 0.42, t: 0 });
  const ultRoll = evaluateHeroPose(jk, { move: 0, atk: -1, skill: 'ult', skillProg: 0.68, t: 0 });
  const ultEnd = evaluateHeroPose(jk, { move: 0, atk: -1, skill: 'ult', skillProg: 1.0, t: 0 });
  assert.equal(ultMid.action, 'ult');
  assert.ok(ultStart.furlUnroll === 0 && ultMid.furlScale > 0.95 && ultMid.furlUnroll > 0.95, `ult unrolls Dukang scroll fully at p=0.42 (scale=${ultMid.furlScale}, unroll=${ultMid.furlUnroll})`);
  assert.ok(ultRoll.furlUnroll > 0.2 && ultRoll.furlUnroll < 0.9, `ult progressively rolls back scroll at p=0.68 (${ultRoll.furlUnroll.toFixed(2)})`);
  assert.equal(ultEnd.furlScale, 0, 'ult hides scroll by p=1.0');
  assert.ok(Math.abs(ultEnd.rootSpinY / DEG - (-120)) < 1.5, `ult spins hero -120° (${(ultEnd.rootSpinY / DEG).toFixed(1)}°)`);
});

// ---- 4. Li Guang bespoke poses: brisk stride, full-draw bow + limb bend + IK hand lock + string twang, s1 heavy shot, ult skyward volley, s2 360° backflip ----
test('r23 Li Guang bespoke poses: stride, full-draw bow bend/twang/IK lock, s1 0.62 recoil, ult 104° skyward & s2 360° backflip', () => {
  const lg = HERO_BUILDERS.marksman('blue');
  assert.equal(HERO_GAIT.marksman.stride, 2.8);
  assert.ok(Math.abs(HERO_GAIT.marksman.lean - 14 * DEG) < 1e-4, 'marksman gait lean is 14°');

  // Stride: left bow-arm ±6° (~12°), right arm ∓34° (~68°), right elbow ∓14° (~28°)
  const m0 = evaluateHeroPose(lg, { move: 1, stride: 0.0, atk: -1, t: 0 });
  const mHalf = evaluateHeroPose(lg, { move: 1, stride: 0.5, atk: -1, t: 0 });
  assert.equal(m0.action, 'run');
  const bowArmSwing = Math.abs(m0.joints.armL[0] - mHalf.joints.armL[0]) / DEG;
  const drawArmSwing = Math.abs(m0.joints.armR[0] - mHalf.joints.armR[0]) / DEG;
  const drawElbSwing = Math.abs(m0.joints.foreR[0] - mHalf.joints.foreR[0]) / DEG;
  assert.ok(bowArmSwing >= 10 && bowArmSwing <= 14, `left bow-arm steady ${bowArmSwing.toFixed(1)}° (~12° = ±6°)`);
  assert.ok(drawArmSwing >= 64 && drawArmSwing <= 72, `right draw-arm swing ${drawArmSwing.toFixed(1)}° (~68° = ∓34°)`);
  assert.ok(drawElbSwing >= 24 && drawElbSwing <= 32, `right elbow swing ${drawElbSwing.toFixed(1)}° (~28° = ∓14°)`);

  // Normal attack full-draw: sideways hips +48°, head/neck -80°, armL 88°, bowDraw ~0.54, bowBend ~17.3°, arrow visible, right hand IK locked to nock!
  const drawFull = evaluateHeroPose(lg, { move: 0, atk: 0.42, t: 0 }); // a ≈ 0.323 (near releaseAt=0.35 full draw)
  assert.equal(drawFull.action, 'attack');
  assert.ok(Math.abs(drawFull.joints.hips[1] / DEG - 48) < 3, `sideways hips ${(drawFull.joints.hips[1] / DEG).toFixed(1)}° (~+48°)`);
  assert.ok(Math.abs(drawFull.joints.head[1] / DEG + 80) < 3, `head lookback ${(drawFull.joints.head[1] / DEG).toFixed(1)}° (~-80°)`);
  assert.ok(Math.abs(Math.abs(drawFull.joints.armL[2] / DEG) - 88) < 3, `left bow arm raise ${Math.abs(drawFull.joints.armL[2] / DEG).toFixed(1)}° (~88°)`);
  assert.ok(drawFull.bowDraw >= 0.50 && drawFull.bowDraw <= 0.56, `full draw nock pull ${drawFull.bowDraw.toFixed(3)} (~0.54)`);
  assert.ok(drawFull.bowBendDeg >= 16.5 && drawFull.bowBendDeg <= 18.0, `bow limb bend ${drawFull.bowBendDeg.toFixed(2)}° (~17.3°)`);
  assert.ok(drawFull.arrowScale > 0.95, `nocked arrow appears during draw (scale=${drawFull.arrowScale})`);

  // Verify right hand IK actually locks onto pulled bowstring nock in world FK space!
  const W = computePoseFK(lg, drawFull);
  const handRPos = M.project(W.foreR, lg.spec.shoulderX, lg.spec.handY, 0);
  const nockPos = M.project(W.weaponL, -lg.spec.shoulderX, lg.spec.handY + MARKSMAN_BOW_SPEC.string + drawFull.bowDraw, 0.04);
  const handNockDist = Math.hypot(handRPos[0] - nockPos[0], handRPos[1] - nockPos[1], handRPos[2] - nockPos[2]);
  assert.ok(handNockDist < 0.08, `Right hand IK locks onto pulled bowstring nock (dist=${handNockDist.toFixed(4)} < 0.08m)`);

  // Post-release damped string vibration sin(2.5πt) + arrow hidden
  const postNeg = evaluateHeroPose(lg, { move: 0, atk: 0.47, t: 0 }); // a ≈ 0.382 (u ≈ 0.26 -> sin > 0 -> draw < 0)
  const postPos = evaluateHeroPose(lg, { move: 0, atk: 0.51, t: 0 }); // a ≈ 0.428 (u ≈ 0.65 -> sin < 0 -> draw > 0)
  assert.equal(postNeg.arrowScale, 0, 'arrow leaves bow after release');
  assert.ok(postNeg.bowDraw < -0.01 && postPos.bowDraw > 0.005, `string twangs damped oscillation (${postNeg.bowDraw.toFixed(4)} -> ${postPos.bowDraw.toFixed(4)})`);

  // s1 low heavy piercing shot: draw ~0.62, bend ~19.8°, crouched -0.18, post-release recoil
  const s1Draw = evaluateHeroPose(lg, { move: 0, atk: -1, skill: 's1', skillProg: 0.38, t: 0 });
  const s1Rec = evaluateHeroPose(lg, { move: 0, atk: -1, skill: 's1', skillProg: 0.51, t: 0 });
  assert.equal(s1Draw.action, 's1');
  assert.ok(s1Draw.bowDraw >= 0.60 && s1Draw.bowDraw <= 0.63, `s1 heavy draw ${s1Draw.bowDraw.toFixed(3)} (~0.62)`);
  assert.ok(s1Draw.bowBendDeg >= 19.0 && s1Draw.bowBendDeg <= 20.5, `s1 bow bend ${s1Draw.bowBendDeg.toFixed(2)}° (~19.8°)`);
  assert.ok(s1Draw.hipsOffset[1] <= -0.16, `s1 crouches low (${s1Draw.hipsOffset[1].toFixed(3)})`);
  assert.ok(s1Rec.joints.weaponL[2] / DEG >= 8, `s1 bow recoils ${(s1Rec.joints.weaponL[2] / DEG).toFixed(1)}° (~+10°)`);

  // ult skyward volley: armL ~104°, head/neck ~-34°, draw ~0.58
  const ult = evaluateHeroPose(lg, { move: 0, atk: -1, skill: 'ult', skillProg: 0.38, t: 0 });
  assert.equal(ult.action, 'ult');
  assert.ok(Math.abs(Math.abs(ult.joints.armL[2] / DEG) - 104) < 3, `ult skyward armL ${Math.abs(ult.joints.armL[2] / DEG).toFixed(1)}° (~104°)`);
  assert.ok(Math.abs(ult.joints.head[0] / DEG + 34) < 3, `ult skyward head ${(ult.joints.head[0] / DEG).toFixed(1)}° (~-34°)`);
  assert.ok(ult.bowDraw >= 0.56 && ult.bowDraw <= 0.59, `ult full draw ${ult.bowDraw.toFixed(3)} (~0.58)`);

  // s2 360° mid-air tucked backflip
  const flipMid = evaluateHeroPose(lg, { move: 0, atk: -1, skill: 's2', skillProg: 0.5, t: 0 });
  const flipEnd = evaluateHeroPose(lg, { move: 0, atk: -1, skill: 's2', skillProg: 1.0, t: 0 });
  assert.equal(flipMid.action, 's2');
  assert.ok(Math.abs(flipMid.rootFlipX / DEG - 180) < 1e-3, 's2 mid-air reaches 180° rotation');
  assert.ok(Math.abs(flipEnd.rootFlipX / DEG - 360) < 1e-3, 's2 completes full 360° rotation');
  assert.ok(Math.abs(flipMid.liftY - 1.55) < 0.02, `s2 flip arc peaks at 1.55m (2*0.7+0.15; got ${flipMid.liftY.toFixed(3)})`);
  assert.ok(flipMid.joints.shinL[0] / DEG >= 90 && flipMid.joints.shinR[0] / DEG >= 95, 's2 tucks legs tightly during backflip');
});

// ---- 5. 3D/2D visual consistency check (dist/render.js matches 3D palettes, headgear & weapons) ----
test('r23 3D/2D consistency: dist/render.js uses aligned palettes, bareheaded Jing Ke + Dukang scroll tube & Han pheasant-cap Li Guang + recurve bow', () => {
  const renderSrc = fs.readFileSync(path.join(process.cwd(), 'dist', 'render.js'), 'utf8');
  // Marksman 2D: teal-cyan #2f6f78, black cap #1c1b20, pheasant #a07242/#2a1c12, lacquer bow #3a2a22, ivory #e8dcc0, silk #b0342a; NO old grass-green #587f53
  assert.ok(!renderSrc.includes('#587f53'), '2D marksman no longer uses old grass-green #587f53');
  assert.ok(renderSrc.includes('#2f6f78') && renderSrc.includes('#1c1b20') && renderSrc.includes('#a07242') && renderSrc.includes('#3a2a22') && renderSrc.includes('#b0342a'),
    '2D marksman uses 3D-aligned teal robe, Han cap, pheasant tail & recurve bow colors');
  // Assassin 2D: ink-purple #242030, white-to-ink scarf #ece8de/#1a1626, Dukang scroll tube #5a2a1e/#a8843c, cyan-steel #9fc2c8 & edge #d8f4f2; NO old light-violet #695177
  assert.ok(!renderSrc.includes('#695177'), '2D assassin no longer uses old light-violet #695177');
  assert.ok(renderSrc.includes('#242030') && renderSrc.includes('#ece8de') && renderSrc.includes('#1a1626') && renderSrc.includes('#5a2a1e') && renderSrc.includes('#9fc2c8'),
    '2D assassin uses 3D-aligned ink-purple suit, white-to-ink scarf, Dukang scroll tube & cyan-steel dagger');
});
