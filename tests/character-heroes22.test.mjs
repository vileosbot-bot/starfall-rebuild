// Regression tests for Round 22: Fan Kuai (tank) + Wang Zhaojun (mage) high-gap hero remodels.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { M, Q, VERTEX_STRIDE, MAT } from '../dist/glkit.js';
import {
  HERO_BUILDERS, HERO_SPECS, HERO_JOINTS, TANK_PALETTE, MAGE_PALETTE,
  TANK_STANCE_ARM_L, MAGE_CRADLE_POSE,
} from '../dist/models3d.js';
import { HERO_GAIT, evaluateHeroPose } from '../dist/render3d.js';

const DEG = Math.PI / 180;

// Helper: compute world-space joint FK matrices for a posed 16-joint hero model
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

// Helper: bounding box of a Geo transformed by optional 4x4 matrix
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

// ---- 1. Fan Kuai (tank): proportions, no horns/mace, curved great shield & Han sword ----
test('r22 Fan Kuai (tank): tallest >=3.6, DU proportions, no Viking horns/mace, black-lacquer curved shield & Han sword', () => {
  const tank = HERO_BUILDERS.tank('blue');
  const others = ['fighter', 'mage', 'marksman', 'assassin'].map(id => HERO_BUILDERS[id]('blue'));

  // World height tallest across all 5 heroes & >= 3.6 (~3.80)
  assert.ok(tank.worldHeight >= 3.6, `Fan Kuai worldHeight ${tank.worldHeight.toFixed(3)} >= 3.6`);
  for (const o of others) {
    assert.ok(tank.worldHeight > o.worldHeight, `Fan Kuai (${tank.worldHeight.toFixed(2)}) > ${o.id} (${o.worldHeight.toFixed(2)})`);
  }

  // DU proportions: half-shoulder 0.47, hipX 0.19, head:body in [3.8, 4.3], leg ~33-38%
  assert.ok(Math.abs(tank.spec.shoulderX - 0.47) < 0.015, `Fan Kuai half-shoulder ~0.47 (${tank.spec.shoulderX})`);
  assert.ok(Math.abs(tank.spec.hipX - 0.19) < 0.015, `Fan Kuai hipX ~0.19 (${tank.spec.hipX})`);
  const headRatio = tank.height / tank.headHeight;
  const legRatio = tank.legHeight / tank.height;
  assert.ok(headRatio >= 3.8 && headRatio <= 4.3, `Fan Kuai head-body ratio ${headRatio.toFixed(2)} in [3.8, 4.3]`);
  assert.ok(legRatio >= 0.32 && legRatio <= 0.39, `Fan Kuai leg ratio ${(legRatio * 100).toFixed(1)}%`);

  // No Viking helmet horns (no MAT.rock on head), has crimson headband + dark bristling fur hair/beard
  const headGeo = tank.groups.head;
  let rockVerts = 0, furVerts = 0, redBandVerts = 0;
  for (let i = 0; i < headGeo.n; i += VERTEX_STRIDE) {
    const mat = Math.round(headGeo.buf[i + 10]);
    const r = headGeo.buf[i + 6], g = headGeo.buf[i + 7], b = headGeo.buf[i + 8];
    if (mat === MAT.rock) rockVerts++;
    if (mat === MAT.fur) furVerts++;
    if (mat === MAT.cloth && r > 0.5 && g < 0.25 && b < 0.25) redBandVerts++;
  }
  assert.equal(rockVerts, 0, 'Fan Kuai has zero Viking horn (MAT.rock) vertices on head');
  assert.ok(furVerts > 500, `Fan Kuai has sculpted bristling mane & 7-tuft beard MAT.fur (${furVerts})`);
  assert.ok(redBandVerts > 60, `Fan Kuai has crimson headband MAT.cloth (${redBandVerts})`);

  // Han straight sword in weaponR: length ~1.185 (no short club/mace)
  const swB = geoBounds(tank.groups.weaponR);
  assert.ok(swB.dz >= 1.12 && swB.dz <= 1.26, `Fan Kuai Han sword length ${swB.dz.toFixed(3)} matches ~1.185`);
  assert.ok(swB.dx < 0.28, `Fan Kuai Han sword crossguard/blade stays sleek (${swB.dx.toFixed(3)}), not bulky mace head`);
  assert.equal(tank.style.weapon, 'han_sword');
  assert.equal(tank.style.offhand, 'double_curved_shield');

  // Double-curved black-lacquer great shield in weaponL (posed in stance: height ~1.45, width ~0.90, curved & lacquer+team)
  const stancePose = evaluateHeroPose(tank, { move: 0, atk: -1, t: 0 });
  const W = computePoseFK(tank, stancePose);
  const shB = geoBounds(tank.groups.weaponL, W.weaponL);
  assert.ok(shB.dy >= 1.25 && shB.dy <= 1.65, `Fan Kuai great shield posed height ${shB.dy.toFixed(3)} (~1.45)`);
  assert.ok(shB.dx >= 0.65 && shB.dx <= 1.05, `Fan Kuai great shield posed width ${shB.dx.toFixed(3)} (~0.90)`);
  let darkLacquer = 0, teamShield = 0;
  const shGeo = tank.groups.weaponL;
  for (let i = 0; i < shGeo.n; i += VERTEX_STRIDE) {
    const r = shGeo.buf[i + 6], g = shGeo.buf[i + 7], b = shGeo.buf[i + 8];
    const mat = Math.round(shGeo.buf[i + 10]), tw = shGeo.buf[i + 11];
    if (mat === MAT.leather && r < 0.26 && g < 0.24 && b < 0.28) darkLacquer++;
    if (tw > 0.5) teamShield++;
  }
  assert.ok(darkLacquer > 100, `Fan Kuai shield uses black lacquer face (${darkLacquer} verts)`);
  assert.ok(teamShield >= 24, `Fan Kuai shield carries localized team stripe (${teamShield} verts)`);
  assert.ok(TANK_PALETTE.lacquer === '#1b181d' && TANK_PALETTE.red === '#a8302a');
});

// ---- 2. Wang Zhaojun (mage): slender OU proportions, crimson cloak + snow-white fur + cradled Pipa, no ice crown/staff ----
test('r22 Wang Zhaojun (mage): narrow shoulder 0.265, no ice crown/staff, crimson cloak, snow-white fur collar/brim & cradled Pipa', () => {
  const mage = HERO_BUILDERS.mage('blue');

  // OU slender proportions: half-shoulder 0.265, hipX 0.105, worldHeight ~3.27, head:body in [3.8, 4.3]
  assert.ok(Math.abs(mage.spec.shoulderX - 0.265) < 0.008, `Wang Zhaojun half-shoulder ~0.265 (${mage.spec.shoulderX})`);
  assert.ok(Math.abs(mage.spec.hipX - 0.105) < 0.008, `Wang Zhaojun hipX ~0.105 (${mage.spec.hipX})`);
  assert.ok(mage.worldHeight >= 3.18 && mage.worldHeight <= 3.36, `Wang Zhaojun worldHeight ~3.27 (${mage.worldHeight.toFixed(3)})`);
  const headRatio = mage.height / mage.headHeight;
  assert.ok(headRatio >= 3.8 && headRatio <= 4.3, `Wang Zhaojun head-body ratio ${headRatio.toFixed(2)} in [3.8, 4.3]`);

  // No ice-blue crystal crown on top of head! (MAT.crystal on head only allowed in eye band, never above forehead)
  const headGeo = mage.groups.head;
  const crownFloorY = mage.spec.headBaseY + mage.spec.headH * 0.72;
  let crownCrystals = 0, whiteFurBrim = 0, goldHairpin = 0;
  for (let i = 0; i < headGeo.n; i += VERTEX_STRIDE) {
    const y = headGeo.buf[i + 1], r = headGeo.buf[i + 6], g = headGeo.buf[i + 7], b = headGeo.buf[i + 8];
    const mat = Math.round(headGeo.buf[i + 10]);
    if (mat === MAT.crystal && y > crownFloorY) crownCrystals++;
    if (mat === MAT.fur && r > 0.75 && g > 0.75 && b > 0.75) whiteFurBrim++;
    if (mat === MAT.metal && r > 0.65 && g > 0.45 && b < 0.55) goldHairpin++;
  }
  assert.equal(crownCrystals, 0, 'Wang Zhaojun has zero ice-blue crystals on head crown');
  assert.ok(whiteFurBrim > 200, `Wang Zhaojun has snow-white fur hat brim (${whiteFurBrim} verts)`);
  assert.ok(goldHairpin > 60, `Wang Zhaojun has gold buyao hairpin & chignon ring (${goldHairpin} verts)`);

  // Plush snow-white fur collar on torso + crimson cloak on cape0/1/2 + snow-white fur hem
  let whiteCollar = 0, crimsonCloak = 0;
  for (let i = 0; i < mage.groups.torso.n; i += VERTEX_STRIDE) {
    const r = mage.groups.torso.buf[i + 6], g = mage.groups.torso.buf[i + 7], b = mage.groups.torso.buf[i + 8];
    const mat = Math.round(mage.groups.torso.buf[i + 10]);
    if (mat === MAT.fur && r > 0.75 && g > 0.75 && b > 0.75) whiteCollar++;
  }
  for (const seg of ['cape0', 'cape1', 'cape2']) {
    const geo = mage.groups[seg];
    for (let i = 0; i < geo.n; i += VERTEX_STRIDE) {
      const r = geo.buf[i + 6], g = geo.buf[i + 7], b = geo.buf[i + 8];
      if (r > 0.40 && g < 0.25 && b > 0.15 && b < 0.45) crimsonCloak++;
    }
  }
  assert.ok(whiteCollar > 200, `Wang Zhaojun has snow-white fur collar (${whiteCollar} verts)`);
  assert.ok(crimsonCloak > 60, `Wang Zhaojun has crimson 3-segment cloak (${crimsonCloak} verts)`);

  // Pipa in weaponL (warm wood + glowing gold strings, NO staff in weaponR)
  assert.equal(mage.groups.weaponR.count, 0, 'Wang Zhaojun has NO staff in weaponR');
  assert.ok(mage.groups.weaponL.count > 400, `Wang Zhaojun has detailed pear Pipa in weaponL (${mage.groups.weaponL.count} verts)`);
  assert.equal(mage.style.weapon, 'pipa');
  let stringVerts = 0;
  for (let i = 0; i < mage.groups.weaponL.n; i += VERTEX_STRIDE) {
    const mat = Math.round(mage.groups.weaponL.buf[i + 10]), line = mage.groups.weaponL.buf[i + 12];
    if (mat === MAT.crystal && line <= 0.001) stringVerts++;
  }
  assert.ok(stringVerts >= 60, `Pipa has 4 glowing no-outline strings (${stringVerts} verts)`);
  assert.ok(MAGE_PALETTE.cloak === '#aa2448' && MAGE_PALETTE.fur === '#faf7f0');
});

// ---- 3. Fan Kuai bespoke poses: heavy gait, 3-variant attack, s1 charge, s2/guard, ult 3.4m leap ----
test('r22 Fan Kuai bespoke poses: heavy gait, 3-variant attack/slam, s1 30deg charge, guard, ult 3.4m leap', () => {
  const tank = HERO_BUILDERS.tank('blue');
  assert.equal(HERO_GAIT.tank.stride, 2.9);
  assert.equal(HERO_GAIT.tank.stance, 0.44);
  assert.ok(Math.abs(HERO_GAIT.tank.bob - 0.07) < 1e-4);
  assert.ok(Math.abs(HERO_GAIT.tank.sway - 0.06) < 1e-4);

  // Move: left shield arm sways ±5°, right sword arm ∓12°
  const m0 = evaluateHeroPose(tank, { move: 1, stride: 0.0, atk: -1, t: 0 });
  const mHalf = evaluateHeroPose(tank, { move: 1, stride: 0.5, atk: -1, t: 0 });
  assert.equal(m0.action, 'run');
  const shSwingDeg = Math.abs(m0.joints.armL[0] - mHalf.joints.armL[0]) / DEG;
  const swSwingDeg = Math.abs(m0.joints.armR[0] - mHalf.joints.armR[0]) / DEG;
  assert.ok(shSwingDeg >= 8 && shSwingDeg <= 12, `shield arm total swing ${shSwingDeg.toFixed(1)}° (~10° = ±5°)`);
  assert.ok(swSwingDeg >= 20 && swSwingDeg <= 28, `sword arm total swing ${swSwingDeg.toFixed(1)}° (~24° = ∓12°)`);

  // atkA overhead cleave: armR winds up near -150° then cleaves through to ~-28°
  const atkAWind = evaluateHeroPose(tank, { move: 0, atk: 0.23, atkKind: 'atkA', t: 0 });
  const atkAFollow = evaluateHeroPose(tank, { move: 0, atk: 0.62, atkKind: 'atkA', t: 0 });
  assert.equal(atkAWind.action, 'attack');
  assert.ok(atkAWind.joints.armR[0] / DEG <= -135, `atkA windup armR ${(atkAWind.joints.armR[0] / DEG).toFixed(1)}° near -150°`);
  assert.ok(atkAFollow.joints.armR[0] / DEG >= -45 && atkAFollow.joints.armR[0] / DEG <= -15, `atkA cleave armR ${(atkAFollow.joints.armR[0] / DEG).toFixed(1)}° near -28°`);

  // atkB side backhand slash differs clearly from atkA
  const atkB = evaluateHeroPose(tank, { move: 0, atk: 0.52, atkKind: 'atkB', t: 0 });
  assert.ok(atkB.joints.armR[2] / DEG > 50, `atkB sweeps armR outward (${(atkB.joints.armR[2] / DEG).toFixed(1)}°)`);

  // slam two-arm smash: armL ~-150°, armR ~-120° at windup, hips drop -0.24 at smash
  const slamWind = evaluateHeroPose(tank, { move: 0, atk: 0.25, atkKind: 'slam', t: 0 });
  const slamHit = evaluateHeroPose(tank, { move: 0, atk: 0.55, atkKind: 'slam', t: 0 });
  assert.ok(slamWind.joints.armL[0] / DEG <= -135 && slamWind.joints.armR[0] / DEG <= -110, 'slam windup raises both arms (-150°/-120°)');
  assert.ok(slamHit.hipsOffset[1] <= -0.22, `slam impact drops hips to ${slamHit.hipsOffset[1].toFixed(3)} (~-0.24)`);

  // s1 shield charge: forward lean 30°, drop ~0.16, shield forward
  const s1 = evaluateHeroPose(tank, { move: 0, atk: -1, skill: 's1', skillProg: 0.5, t: 0.2 });
  assert.equal(s1.action, 's1');
  const totalLeanDeg = (s1.joints.hips[0] + s1.joints.torso[0]) / DEG;
  assert.ok(totalLeanDeg >= 27 && totalLeanDeg <= 33, `s1 charge total lean ${totalLeanDeg.toFixed(1)}° (~30°)`);
  assert.ok(s1.hipsOffset[1] <= -0.12 && s1.hipsOffset[1] >= -0.20, `s1 charge hip drop ${s1.hipsOffset[1].toFixed(3)} (~-0.16)`);

  // s2 & guard stance raise shield in front
  const guardPose = evaluateHeroPose(tank, { move: 0, atk: -1, guard: true, t: 0 });
  const idlePose = evaluateHeroPose(tank, { move: 0, atk: -1, guard: false, t: 0 });
  assert.equal(guardPose.action, 'guard');
  assert.ok(guardPose.joints.armL[0] < idlePose.joints.armL[0] - 15 * DEG, 'guard raises shield arm higher than idle');
  assert.ok(guardPose.joints.foreL[1] > idlePose.joints.foreL[1] + 20 * DEG, 'guard swings shield across chest');

  // ult leap shield-slam peaks at 3.4m liftY
  const ultPeak = evaluateHeroPose(tank, { move: 0, atk: -1, skill: 'ult', skillProg: 0.5, t: 0.5 });
  assert.equal(ultPeak.action, 'ult');
  assert.ok(Math.abs(ultPeak.liftY - 3.4) < 0.02, `ult leap peak liftY ${ultPeak.liftY.toFixed(3)} (~3.4m)`);
  assert.ok(ultPeak.joints.armL[0] / DEG <= -110 && ultPeak.joints.armR[0] / DEG <= -135, 'ult mid-air raises shield & sword high');
});

// ---- 4. Wang Zhaojun bespoke poses: dignified gait, 2.78s pluck, pipa anti-clipping, s1 +42°, ult 7Hz tremolo ----
test('r22 Wang Zhaojun bespoke poses: dignified gait, 2.78s idle pluck, anti-clipping Pipa cradle, s1 +42°, ult 7Hz tremolo & 3.6x glow', () => {
  const mage = HERO_BUILDERS.mage('blue');
  assert.equal(HERO_GAIT.mage.stride, 2.1);
  assert.equal(HERO_GAIT.mage.lift, 0.14);
  assert.ok(Math.abs(HERO_GAIT.mage.bob - 0.028) < 1e-4);
  assert.ok(Math.abs(HERO_GAIT.mage.twist - 4 * DEG) < 1e-4);
  assert.ok(Math.abs(HERO_GAIT.mage.lean - 11 * DEG) < 1e-4);

  // Walk: pipa rocks gently ±1.5°
  const wA = evaluateHeroPose(mage, { move: 1, stride: 0.125, atk: -1, t: 0 });
  const wB = evaluateHeroPose(mage, { move: 1, stride: 0.375, atk: -1, t: 0 });
  assert.equal(wA.action, 'run');
  const rockDeg = Math.abs(wA.joints.weaponL[0] - wB.joints.weaponL[0]) / DEG;
  assert.ok(rockDeg >= 2.4 && rockDeg <= 3.6, `walk pipa rock ${rockDeg.toFixed(2)}° (~3.0° = ±1.5°)`);

  // Idle: 2.78s gentle pluck nods head +2° and brightens strings
  const idleRest = evaluateHeroPose(mage, { move: 0, atk: -1, t: 0.1 });
  const idlePluck = evaluateHeroPose(mage, { move: 0, atk: -1, t: 0.5 / 0.36 }); // cycle = 0.5 peak
  assert.ok(idlePluck.stringGlow > idleRest.stringGlow + 0.5, `idle 2.78s pluck brightens strings (${idleRest.stringGlow.toFixed(2)} -> ${idlePluck.stringGlow.toFixed(2)})`);
  assert.ok((idlePluck.joints.head[0] - idleRest.joints.head[0]) / DEG > 1.2, 'idle pluck nods head ~+2°');

  // Normal attack: pipa tilts -8° -> +14°, NEVER flung overhead!
  const atkWind = evaluateHeroPose(mage, { move: 0, atk: 0.19, t: 0 });
  const atkPush = evaluateHeroPose(mage, { move: 0, atk: 0.54, t: 0 });
  assert.equal(atkWind.action, 'attack');
  assert.ok(atkWind.joints.weaponL[0] / DEG <= -5 && atkWind.joints.weaponL[0] / DEG >= -10, `atk windup pipa ${(atkWind.joints.weaponL[0] / DEG).toFixed(1)}° (~-8°)`);
  assert.ok(atkPush.joints.weaponL[0] / DEG >= 10 && atkPush.joints.weaponL[0] / DEG <= 16, `atk push pipa ${(atkPush.joints.weaponL[0] / DEG).toFixed(1)}° (~+14°)`);

  // Anti-clipping FK check across idle, run, attack, s1, s2, ult: Pipa stays cradled in chest zone, never overhead!
  for (const [label, st] of [
    ['idle', { move: 0, atk: -1, t: 0 }],
    ['run', { move: 1, stride: 0.25, atk: -1, t: 0 }],
    ['atk_wind', { move: 0, atk: 0.2, t: 0 }],
    ['atk_hit', { move: 0, atk: 0.55, t: 0 }],
    ['s1', { move: 0, atk: -1, skill: 's1', skillProg: 0.5, t: 0 }],
    ['s2', { move: 0, atk: -1, skill: 's2', skillProg: 0.6, t: 0 }],
    ['ult', { move: 0, atk: -1, skill: 'ult', skillProg: 0.5, t: 0.2 }],
  ]) {
    const pose = evaluateHeroPose(mage, st);
    assert.ok(Math.abs(pose.joints.armL[0] - MAGE_CRADLE_POSE.armL[0]) < 22 * DEG, `${label}: left arm stays in Pipa cradle range (no club swing)`);
    const W = computePoseFK(mage, pose);
    const pb = geoBounds(mage.groups.weaponL, W.weaponL);
    const cy = (pb.minY + pb.maxY) * 0.5;
    assert.ok(cy >= 0.72 && cy <= 1.55, `${label}: Pipa center Y=${cy.toFixed(2)} stays cradled across chest, never overhead`);
  }

  // s1 wide-arm forward push: pipa surges to +42°
  const s1 = evaluateHeroPose(mage, { move: 0, atk: -1, skill: 's1', skillProg: 0.55, t: 0 });
  assert.equal(s1.action, 's1');
  assert.ok(s1.joints.weaponL[0] / DEG >= 38 && s1.joints.weaponL[0] / DEG <= 45, `s1 push pipa ${(s1.joints.weaponL[0] / DEG).toFixed(1)}° (~+42°)`);

  // s2 lift pipa
  const s2 = evaluateHeroPose(mage, { move: 0, atk: -1, skill: 's2', skillProg: 0.60, t: 0 });
  assert.equal(s2.action, 's2');
  assert.ok(s2.joints.weaponL[0] / DEG <= -12, `s2 lifts pipa (${(s2.joints.weaponL[0] / DEG).toFixed(1)}°)`);

  // ult: 7Hz tremolo (sin(t*44)*0.035), chest resonance ±1.2°, stringGlow up to 3.6x
  const tPos = Math.PI / (2 * 44);
  const tNeg = (3 * Math.PI) / (2 * 44);
  const uPos = evaluateHeroPose(mage, { move: 0, atk: -1, skill: 'ult', skillProg: 0.35, t: tPos });
  const uNeg = evaluateHeroPose(mage, { move: 0, atk: -1, skill: 'ult', skillProg: 0.35, t: tNeg });
  assert.equal(uPos.action, 'ult');
  assert.ok(uPos.tremolo > 0.02 && uNeg.tremolo < -0.02, `ult drives 7Hz tremolo (${uPos.tremolo.toFixed(4)} / ${uNeg.tremolo.toFixed(4)})`);
  const chestResDeg = Math.abs(uPos.joints.torso[1] - uNeg.joints.torso[1]) / DEG;
  assert.ok(chestResDeg >= 1.4 && chestResDeg <= 2.6, `ult chest resonance swing ${chestResDeg.toFixed(2)}° (~±1.2°)`);
  assert.ok(uPos.stringGlow >= 3.3 && uPos.stringGlow <= 3.7, `ult string glow peaks near 3.6x (${uPos.stringGlow.toFixed(2)})`);
});

// ---- 5. 3D/2D visual consistency check (dist/render.js matches 3D palettes & weapons) ----
test('r22 3D/2D consistency: dist/render.js uses aligned palettes & Han sword/curved shield + crimson cloak/Pipa (no halberd/staff)', () => {
  const renderSrc = fs.readFileSync(path.join(process.cwd(), 'dist', 'render.js'), 'utf8');
  // Tank 2D palette & silhouette: black lacquer, crimson headband, Han sword steel, no old teal-blue #306a85
  assert.ok(!renderSrc.includes('#306a85'), '2D tank no longer uses old teal-blue #306a85');
  assert.ok(renderSrc.includes('#1b181d') && renderSrc.includes('#a8302a') && renderSrc.includes('#c9d2da'), '2D tank uses 3D-aligned lacquer/crimson/Han-steel colors');
  // Mage 2D palette & silhouette: crimson cloak #aa2448, snow-white fur #faf7f0, moon-white #f3ede0, Pipa wood #e2c08a, NO ice-blue #86bfd3 or crystal staff
  assert.ok(!renderSrc.includes('#86bfd3'), '2D mage no longer uses old ice-blue #86bfd3');
  assert.ok(renderSrc.includes('#aa2448') && renderSrc.includes('#faf7f0') && renderSrc.includes('#f3ede0') && renderSrc.includes('#e2c08a'), '2D mage uses 3D-aligned crimson cloak / white fur / moon-white robe / Pipa wood');
  const mageBranch = renderSrc.slice(renderSrc.indexOf("else if(id==='mage')"), renderSrc.indexOf("else if(id==='marksman')"));
  assert.ok(!mageBranch.includes('_crystal('), '2D mage branch no longer draws crystal staff');
  assert.ok(mageBranch.includes('#ffe9b8'), '2D mage branch draws bright-gold Pipa strings');
});
