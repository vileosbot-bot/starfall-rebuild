// WebGL2 3D renderer for Starfall. Same public interface as the Canvas2D Renderer in
// render.js (see CONTRACT.md), so app.js can fall back to it when WebGL2 is unavailable.
// All geometry, textures and shaders are generated procedurally at start-up.
import { CAPES, plumeRig, tasselRig, clothRig, clothSpheres, copyClothHistory, solveCloth } from './cloth3d.js';
import { HEROES, MAP } from './sim.js';
import { resolveDisplayEffects, resolveDisplayTier } from './display.js';
import { addJungleWall } from './glkit.js';
import { campTerrain, Geo, VERTEX_STRIDE, MAT, M, Q, TAU, clamp, lerp, smooth, hex, shade, rng, preparePrograms, program, mesh, canvasTexture, noiseTexture, stoneTextureJob, dataTexture, SUN_DIR, computeShadowVP, createDummyShadowTex, createShadowTarget, disposeShadowTarget, createPostTarget, disposePostTarget, MESH_VS, MESH_FS, SHADOW_VS, SHADOW_FS, OUTLINE_VS, OUTLINE_FS, OUTLINE_DEFAULTS, GROUND_VS, GROUND_FS, CLOUD_FS, FX_VS, FX_FS, POST_VS, BLOOM_EXTRACT_FS, BLOOM_BLUR_FS, BLOOM_COMPOSITE_FS } from './glkit.js';
import { HERO_BUILDERS, HERO_JOINTS, HERO_SPECS, TEAM_MAIN, TANK_STANCE_ARM_L, MAGE_CRADLE_POSE, ASSASSIN_SCROLL_SPEC, MARKSMAN_BOW_SPEC, FIGHTER_AXE_SPEC, computeHeroWorldScale, buildFieldUnit, fieldUnitScale, fieldUnitPose, standardPose, fieldPartMatrix, tower, core, addTree, addRock, addMushroom, addGrassTuft, addLilyPad, addWall, addSpawnDais, addCampMark, TEAM } from './models3d.js';
import { drawMinimap, relativeTeam } from './minimap.js';
import { VfxController, EnvFxTracker, aimGeometry, prepareFloatingTexts, VFX_PALETTES, groundRingPlan, RING_TICK_R, RING_TICK_HALF, RING_TICK_WIDTH, rewardFloatSpec, DECAL_XRAY_ALPHA, xrayPlan, shieldBodyPlan, ATTACH_POINTS, MODEL_ATTACH_POINTS, prewarmPlan, classifyDecalCue, telegraphReadabilityPlan, VFX_CUE_PRIORITY, viewerEffectColor } from './vfx.js';
function drawUnitTriangles(gl, mesh, count) {
  if (mesh.indexBuf) gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0);
  else gl.drawArrays(gl.TRIANGLES, 0, count);
}


export const CAMERA_PITCH = 46 * Math.PI / 180;
export const CAMERA_FOV = 32 * Math.PI / 180;
export const CAMERA_MAX_FOV = 44 * Math.PI / 180; // GAP-110: orig-ref/index.html applyLens @670900 (PL = 44°)
export const CAMERA_MIN_HALF_SPAN = 7.5;          // GAP-110: orig-ref/index.html applyLens @670900
const CAMERA_DISTANCE = 27.5, CAMERA_TARGET_HEIGHT = 1.2;
// GAP-119: orig-ref/index.html @714500 w() + update @671065 (7/s enter, 5/s reset)
export const REACH_ENTER_RATE = 7;
export const REACH_RESET_RATE = 5;
// GAP-121: orig-ref/index.html @714500 E() + update @671065
export const TALL_ENTER_RANGE = 9.5;
export const TALL_EXIT_RANGE = 11.5;
export const TALL_MIN_RADIUS = 1.8;
export const TALL_EPIC_RADIUS = 2.3;
export const TALL_SMOOTH_RATE = 6;
export const TALL_DIST_SCALE = 0.13;
export const TALL_FOCUS_OFFSET = -2.6;
export const HERO_SCREEN_FRACTION = 1 / 10;   // legacy reference only
export const SHAKE_DECAY = 2.4;               // trauma/s; aligned with original WL.update (2.4/s)
// Hit flash & character pose constants (aligned with original s4/YO @1333982, Rm @1118162, Yo @1120702, Wh/jh @1119247).
export const HIT_FLASH_DURATION = 0.16;
export const HIT_FLASH_COOLDOWN = 0.25;
export const HIT_FLASH_BOOST = 0.85;
export const HIT_FLASH_ADD = 0.10;
export const DEATH_DURATION = 1.2;
export const AIRBORNE_PEAK_Y = 2.2;
const DEG = Math.PI / 180;
// Procedural melee minion: 2.15 m x 0.806 = 1.7329 m world height.
const MELEE_MINION_ASSET_SCALE = 1.7329 / 1.6;
const RANGED_MINION_ASSET_SCALE = 2.56 * fieldUnitScale('minion', 'ranged') / 1.6;
export const GAIT_DEFAULTS = {
  stride: 2.6, stance: 0.36, lift: 0.26, bob: 0.045, drop: 0.07,
  lean: 12 * DEG, sway: 0.03, twist: 9 * DEG, arm: 38 * DEG, elbow: 70 * DEG,
};
export const HERO_GAIT = {
  // Fan Kuai heavy gait y3 (index.html@1188521): stride 2.9, stance 0.44, lift 0.22, bob 0.07, drop 0.08, sway 0.06, width 0.22
  tank:     { ...GAIT_DEFAULTS, stride: 2.9,  stance: 0.44, lift: 0.22, bob: 0.070, drop: 0.08,  lean: 10 * DEG, sway: 0.060, twist: 7 * DEG,  arm: 12 * DEG, armLScale: 0.42, elbow: 40 * DEG, stepWidth: 0.22 },
  // Cheng Yaojin hearty heavy stride dw (index.html@1155351): stride 2.75, stance 0.40, bob 0.055, lean 14°, twist 12°, carry axe on right shoulder
  fighter:  { ...GAIT_DEFAULTS, stride: 2.75, stance: 0.40, lift: 0.26, bob: 0.055, drop: 0.070, lean: 14 * DEG, sway: 0.050, twist: 12 * DEG, arm: 34 * DEG, armLScale: 1.0, elbow: 56 * DEG, stepWidth: 0.16 },
  // Wang Zhaojun dignified gait bw (index.html@1204633): stride 2.1, stance 0.42, lift 0.14, bob 0.028, drop 0.03, lean 11°, twist 4°, sway 0.02
  mage:     { ...GAIT_DEFAULTS, stride: 2.1,  stance: 0.42, lift: 0.14, bob: 0.028, drop: 0.03,  lean: 11 * DEG, sway: 0.020, twist: 4 * DEG,  arm: 6 * DEG,  armLScale: 0.0,  elbow: 62 * DEG, stepWidth: 0.10 },
  // Li Guang brisk frontier stride mw (index.html@1173179): stride 2.8, lean 14°, left bow-arm ±6°, right arm ∓34°
  marksman: { ...GAIT_DEFAULTS, stride: 2.8,  stance: 0.33, lift: 0.28, bob: 0.050, drop: 0.05,  lean: 14 * DEG, sway: 0.030, twist: 9 * DEG,  arm: 34 * DEG, armLScale: 0.18, elbow: 70 * DEG, stepWidth: 0.12 },
  // Jing Ke low stealth sprint ww (index.html@1218100): stride 3.0, lean 24° (lowest), drop 0.12, lift 0.30
  assassin: { ...GAIT_DEFAULTS, stride: 3.0,  stance: 0.30, lift: 0.30, bob: 0.040, drop: 0.12,  lean: 24 * DEG, sway: 0.024, twist: 8 * DEG,  arm: 16 * DEG, armLScale: 1.0,  elbow: 78 * DEG, stepWidth: 0.10 },
};
// Per-hero smoothstep SLERP transition durations (0.05s..0.20s; original class of @1323392).
export const HERO_POSE_BLEND = {
  tank:     { default: 0.16, attack: 0.10, s1: 0.08, s2: 0.10, ult: 0.08, guard: 0.14, stunned: 0.10, airborne: 0.08, dead: 0.06 },
  fighter:  { default: 0.13, attack: 0.07, s1: 0.08, s2: 0.07, ult: 0.14, stunned: 0.09, airborne: 0.08, dead: 0.05 },
  mage:     { default: 0.14, attack: 0.08, s1: 0.07, s2: 0.08, ult: 0.08, stunned: 0.10, airborne: 0.08, dead: 0.06 },
  marksman: { default: 0.13, attack: 0.06, s1: 0.07, s2: 0.05, ult: 0.07, stunned: 0.09, airborne: 0.07, dead: 0.05 },
  assassin: { default: 0.12, attack: 0.06, s1: 0.06, s2: 0.07, ult: 0.08, stunned: 0.08, airborne: 0.06, dead: 0.05 },
};
export function heroBlendDuration(heroId, nextAction) {
  const b = HERO_POSE_BLEND[heroId] || HERO_POSE_BLEND.fighter;
  return clamp(b[nextAction] ?? b.default, 0.05, 0.20);
}
/** Quadratic hit-flash decay (1 at t=0 -> 0 at t=0.16s). */
export function computeHitFlash(elapsed, duration = HIT_FLASH_DURATION) {
  if (!(elapsed >= 0) || elapsed >= duration) return 0;
  const u = 1 - elapsed / duration;
  return u * u;
}

export const SPAWN_POSE_DURATION = 1.0;
export const HIT_POSE_DURATION = 0.30;

export function computeHitPoseAmp(elapsed, duration = HIT_POSE_DURATION) {
  if (!(elapsed >= 0) || elapsed >= duration) return 0;
  const u = 1 - elapsed / duration;
  return u * u;
}

export function applyPoseOverlay(pose, { spawnT = null, hitAmp = 0 } = {}) {
  if (!pose || pose.action === 'dead') return pose;
  if (Number.isFinite(spawnT) && spawnT >= 0 && spawnT < 1) {
    const p = spawnT;
    const k = (1 - p) * (1 - p);
    pose.hipsOffset[1] -= 0.34 * k;
    pose.joints.torso[0] -= 18 * DEG * k;
    pose.joints.head[0] -= 10 * DEG * k;
    pose.joints.hips[0] -= 6 * DEG * k;
    pose.joints.head[2] += Math.sin(p * TAU * 3) * 6 * DEG * (1 - p);
    pose.joints.head[1] += Math.sin(p * TAU * 1.5) * 5 * DEG * (1 - p);
    pose.joints.armL[2] -= 10 * DEG * k;
    pose.joints.armR[2] += 10 * DEG * k;
  }
  const a = clamp(Number(hitAmp) || 0, 0, 1);
  if (a > 0) {
    pose.joints.head[0] -= 14 * DEG * a;
    pose.joints.torso[0] -= 8 * DEG * a;
    pose.joints.hips[2] += 6 * DEG * a;
    pose.hipsOffset[0] += 0.05 * a;
    pose.hipsOffset[2] -= 0.06 * a;
  }
  return pose;
}

export const RIM_BLESSING = 0.52;
export const RIM_PULSE_WINDOW = 5;
export const RIM_MINION_GLOW = 1.3;
export const RIM_FLASH_DURATION = 1.0;
export const RIM_GOLD_DARK = [0.45, 0.32, 0.10];
export const RIM_GOLD_BRIGHT = [1.0, 0.82, 0.35];

export function computeRim({ blessingLeft = 0, rimLeft = 0, isMinion = false } = {}) {
  let bless = 0;
  if (Number.isFinite(blessingLeft) && blessingLeft > 0) {
    bless = blessingLeft > RIM_PULSE_WINDOW ? RIM_BLESSING : 0.3 + 0.22 * Math.cos((RIM_PULSE_WINDOW - blessingLeft) * TAU);
  }
  const flash = clamp((Number(rimLeft) || 0) / RIM_FLASH_DURATION, 0, 1);
  const rim = Math.max(bless, flash);
  const gold = flash > bless ? RIM_GOLD_BRIGHT : RIM_GOLD_DARK;
  const glow = Math.min(1, rim * (isMinion ? RIM_MINION_GLOW : 1));
  return { rim, gold, glow };
}

export function outlineColorForRim(rimInfo) {
  const rim = clamp(rimInfo.rim, 0, 1);
  return [0, 1, 2].map(i => lerp(OUTLINE_DEFAULTS.color[i], rimInfo.gold[i], rim));
}
/** Distance-driven stride phase advancement (prevents foot sliding; original lB @1342095). */
export function advanceStride(st, dist, defStride = GAIT_DEFAULTS.stride, worldScale = 1) {
  const stepLen = Math.max(0.1, defStride * worldScale);
  st.stride = ((st.stride || 0) + Math.max(0, dist) / stepLen) % 1;
  st.walk = st.stride * TAU;
  return st.stride;
}
/** Exact 2-bone analytical leg IK in the Y-Z plane (fixed thigh/shin lengths L1/L2, feet grounded at y=0, shin bends backward +rotX). */
export function solveLegIK2D(hipY, kneeY, targetZ, targetY, hipOffsetY = 0) {
  const L1 = Math.max(0.05, hipY - kneeY), L2 = Math.max(0.05, kneeY);
  const curHipY = hipY + hipOffsetY;
  const dz = targetZ, dy = curHipY - targetY;
  const dist = clamp(Math.hypot(dz, dy), 0.10, (L1 + L2) * 0.996);
  const cosKnee = clamp((L1 * L1 + L2 * L2 - dist * dist) / (2 * L1 * L2), -1, 1);
  const kneeFlex = Math.PI - Math.acos(cosKnee);
  const cosAlpha = clamp((L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist), -1, 1);
  const alpha = Math.acos(cosAlpha);
  const baseAng = Math.atan2(dz, dy);
  const thighRx = -(baseAng + alpha);
  const shinRx = kneeFlex;
  const ky = curHipY - L1 * Math.cos(-thighRx), kz = L1 * Math.sin(-thighRx);
  const sAng = -(thighRx + shinRx);
  const footY = ky - L2 * Math.cos(sAng), footZ = kz + L2 * Math.sin(sAng);
  return { thighRx, shinRx, kneeFlex, footY, footZ };
}
/** 2-segment angular-velocity damped cape/ribbon follower (cape1 & cape2 follow cape0 with lag; windBoost > 1 enables Jing Ke high-wind 80° scarf). */
function stepSimpleCape(cs, dt, move = 0, yawVel = 0, t = 0, phase = 0, windBoost = 1.0) {
  const h = clamp(dt || 0, 0, 0.05);
  const wb = clamp(windBoost || 1.0, 0.5, 1.8);
  const max1 = wb > 1.1 ? 1.25 : 0.85;
  const max2 = wb > 1.1 ? 1.38 : 0.90; // up to ~80 deg for Jing Ke long scarf (orig wind:3.4 / maxAngle:80°)
  const b0 = (Math.sin(t * 2.3 + phase) * 0.035 + Math.sin(t * 5.7 + phase * 1.7) * 0.015) * wb;
  const b1 = (Math.sin(t * 2.3 + phase - 0.85) * 0.05 + Math.sin(t * 5.7 + phase * 1.7 - 1.1) * 0.022) * wb;
  const b2 = (Math.sin(t * 2.3 + phase - 1.7) * 0.065 + Math.sin(t * 5.7 + phase * 1.7 - 2.1) * 0.03) * wb;
  const rx0 = clamp((0.08 + move * 0.24) * wb + b0, -0.04, wb > 1.1 ? 0.90 : 0.55);
  const rz0 = clamp(-yawVel * 0.04 * wb, -0.32, 0.32);
  const tgtRx1 = clamp((0.06 + move * 0.34) * wb + b1, -0.04, max1);
  const tgtRz1 = clamp(-yawVel * 0.09 * wb + Math.sin(t * 1.9 + phase) * 0.02 * wb, -0.55, 0.55);
  if (h > 0) {
    // Segment 1 (cape1): stiffer & faster response
    cs.vx1 += (38 * (tgtRx1 - cs.rx1) - 9.0 * cs.vx1) * h;
    cs.rx1 = clamp(cs.rx1 + cs.vx1 * h, -0.06, max1);
    cs.vz1 += (34 * (tgtRz1 - cs.rz1) - 8.5 * cs.vz1) * h;
    cs.rz1 = clamp(cs.rz1 + cs.vz1 * h, -0.60, 0.60);
    // Segment 2 (cape2): softer spring-damper following segment 1 for secondary wave lag
    const tgtRx2 = clamp(cs.rx1 * 0.65 + move * 0.16 * wb + b2, -0.05, max2);
    const tgtRz2 = clamp(cs.rz1 * 0.75 - yawVel * 0.07 * wb, -0.60, 0.60);
    cs.vx2 += (24 * (tgtRx2 - cs.rx2) - 7.0 * cs.vx2) * h;
    cs.rx2 = clamp(cs.rx2 + cs.vx2 * h, -0.06, max2);
    cs.vz2 += (22 * (tgtRz2 - cs.rz2) - 6.8 * cs.vz2) * h;
    cs.rz2 = clamp(cs.rz2 + cs.vz2 * h, -0.65, 0.65);
  }
  return { cape0: [rx0, 0, rz0], cape1: [cs.rx1, 0, cs.rz1], cape2: [cs.rx2, 0, cs.rz2] };
}
function newSimpleCape() { return { rx1: 0.08, vx1: 0, rz1: 0, vz1: 0, rx2: 0.06, vx2: 0, rz2: 0, vz2: 0 }; }

// Legacy callers supply speed/yaw without a posed skeleton. Move a synthetic
// anchor and report the segment inclination in the original Euler-array shape.
const follower = clothRig([[0,0,0],[0,-.24,0],[0,-.48,0],[0,-.72,0]],5,.88,8,70,2.4);
follower.carry = 0;
export function newCapeState() { return {}; }
export function stepCapeChain(cs, dt, move = 0, yawVel = 0, t = 0, phase = 0, windBoost = 1) {
  const frame = cs.frame ??= M.ident();
  frame[14] += move * clamp(dt,0,1/24) * .65;
  frame[12] += yawVel * clamp(dt,0,1/24) * .04;
  solveCloth(cs, follower, frame, dt, t, phase, move, windBoost, []);
  const angles = {};
  for (let i=0; i<3; i++) {
    const a = cs.p[i], b = cs.p[i+1];
    angles['cape'+i] = [Math.atan2(a[2]-b[2], a[1]-b[1]), 0, Math.atan2(b[0]-a[0], a[1]-b[1])];
  }
  return angles;
}

function emptyPose() {
  const joints = {};
  for (const name of HERO_JOINTS) joints[name] = [0, 0, 0];
  return { joints, hipsOffset: [0, 0, 0], liftY: 0, action: 'idle' };
}
function poseToQuats(pose) {
  const quats = {};
  for (const name of HERO_JOINTS) {
    const r = pose.joints[name] || [0, 0, 0];
    quats[name] = Q.fromEuler(r[0], r[1], r[2]);
  }
  // 原版 LU @1173179 / PU @1174718：收弓与满弓之间沿现有姿态过渡。
  return { quats, hipsOffset: [...pose.hipsOffset], liftY: pose.liftY || 0, action: pose.action,
    ...(pose.bowScale == null ? {} : { bowScale: pose.bowScale }) };
}
/** Smoothstep quaternion SLERP blend between two hero poses. */
export function blendHeroPose(fromQ, toQ, alpha) {
  const u = smooth(0, 1, alpha);
  const quats = {};
  for (const name of HERO_JOINTS) quats[name] = Q.slerp(fromQ.quats[name], toQ.quats[name], u);
  const hipsOffset = [
    lerp(fromQ.hipsOffset[0], toQ.hipsOffset[0], u),
    lerp(fromQ.hipsOffset[1], toQ.hipsOffset[1], u),
    lerp(fromQ.hipsOffset[2], toQ.hipsOffset[2], u),
  ];
  // 原版 LU @1173179 / PU @1174718：本地收弓比例随现有 smoothstep 过渡，满弓目标为 1。
  const bowScale = fromQ.bowScale == null && toQ.bowScale == null ? null
    : lerp(fromQ.bowScale ?? 1, toQ.bowScale ?? 1, u);
  return { quats, hipsOffset, liftY: lerp(fromQ.liftY || 0, toQ.liftY || 0, u), action: toQ.action,
    ...(bowScale == null ? {} : { bowScale }) };
}

function bellPulse(x, center, halfWidth) {
  const u = Math.abs(x - center) / Math.max(1e-4, halfWidth);
  return u >= 1 ? 0 : (1 + Math.cos(u * Math.PI)) * 0.5;
}

// ---- Fan Kuai (tank, orig panyue FU/UU @1188677, 1192238) bespoke pose overlay ----
function applyTankPose(pose, spec, st, t, move, stride, br, base) {
  const J = pose.joints;
  const hipY = spec.hipY, kneeY = spec.kneeY;
  const channel = !!(st.channel || st.action === 'channel');
  const guard = !!(st.guard || st.action === 'guard' || channel);
  const skill = st.skill || (st.action === 's1' || st.action === 's2' || st.action === 'ult' ? st.action : null);
  const sp = clamp(st.skillProg ?? st.p ?? 0.5, 0, 1);
  const phase = st.atk ?? -1;

  // Base stance / guard arm posture (left arm holds curved great shield, right arm holds Han sword)
  const shArmL = guard ? [-48 * DEG, 0, -8 * DEG] : [...TANK_STANCE_ARM_L.armL];
  const shForeL = guard ? [-84 * DEG, 72 * DEG, 0] : [...TANK_STANCE_ARM_L.foreL];
  let armL = [...shArmL], foreL = [...shForeL], wepL = [0, 0, 0];
  let armR = guard ? [-20 * DEG, 0, 22 * DEG] : [-8 * DEG, 0, 16 * DEG];
  let foreR = guard ? [-48 * DEG, 0, 0] : [-26 * DEG, 0, 0];
  let wepR = guard ? [50 * DEG, 18 * DEG, 0] : [58 * DEG, 10 * DEG, 0];
  let hipOffX = base.hipOffX, hipOffY = base.hipOffY - (guard ? 0.12 : 0.05) * (1 - move), hipOffZ = channel ? 0.04 : 0;
  let hipsR = [base.hipsRx + (guard ? 6 : 3) * DEG * (1 - move), base.hipsRy + (guard ? 16 : 12) * DEG * (1 - move), 0];
  let torsoR = [base.torsoRx + (channel ? 9 : guard ? 6 : 2) * DEG * (1 - move), base.torsoRy - (guard ? 10 : 8) * DEG * (1 - move), 0];
  let headR = [base.headRx - (channel ? 2 : 0) * DEG * (1 - move), base.headRy - 4 * DEG * (1 - move), 0];
  let thighLRx = base.thighLRx, shinLRx = base.shinLRx, thighRRx = base.thighRRx, shinRRx = base.shinRRx;

  // Grounded heavy stance knees when idle
  if (move <= 0.005) {
    const ikL = solveLegIK2D(hipY, kneeY, 0.14, 0, hipOffY);
    const ikR = solveLegIK2D(hipY, kneeY, -0.12, 0, hipOffY);
    thighLRx = ikL.thighRx; shinLRx = ikL.shinRx;
    thighRRx = ikR.thighRx; shinRRx = ikR.shinRx;
    // Heavy idle breathing sword sway (0.75x freq, 1.5x amp already in br)
    wepR[0] += Math.sin(t * 1.1) * 2 * DEG;
    // 原版 FU/UU @1188677,1192238；本地为汉剑，非斧。仅非格挡、非战斗待机向体侧收剑。
    if (!guard && !skill && phase < 0) {
      armR = [-8 * DEG, 0, 22 * DEG];
      foreR = [-18 * DEG, 0, 0];
      wepR = aimWrist(hipsR, torsoR, armR, foreR, wepR,
        M.chain(M.rotY(55 * DEG), M.rotX((25 + br * 2) * DEG)), 1);
    }
    pose.action = channel ? 'channel' : guard ? 'guard' : 'idle';
  } else {
    // Heavy shield-warrior walk: shield arm sways ±5°, Han sword arm sways ∓12°, sword ∓5° (UU @1192238)
    const c = Math.cos(stride * TAU);
    armL[0] = shArmL[0] + c * 5 * DEG;
    foreL = [...shForeL];
    armR = [0 - c * 12 * DEG, 0, 18 * DEG];
    foreR = [-40 * DEG, 0, 0];
    wepR = [50 * DEG - c * 5 * DEG, 10 * DEG, 0];
    pose.action = 'run';
  }

  // ---- Skill 1 / Dash: Shield Charge (NU @1188521: lean 30°, drop 0.16, shield locked forward) ----
  if (skill === 's1') {
    pose.action = 's1';
    const chargeStride = (t * 3.4) % 1;
    const zAmp = 0.28;
    const legT = u => u < 0.36 ? { z: lerp(zAmp, -zAmp, u / 0.36), y: 0 } : { z: -Math.cos(((u - 0.36) / 0.64) * Math.PI) * zAmp, y: 0.26 * Math.sin(((u - 0.36) / 0.64) * Math.PI) };
    hipOffY = -0.16 + 0.03 * Math.cos(chargeStride * 2 * TAU);
    hipOffZ = 0.08;
    const ikL = solveLegIK2D(hipY, kneeY, legT(chargeStride).z, legT(chargeStride).y, hipOffY);
    const ikR = solveLegIK2D(hipY, kneeY, legT((chargeStride + 0.5) % 1).z, legT((chargeStride + 0.5) % 1).y, hipOffY);
    thighLRx = ikL.thighRx; shinLRx = ikL.shinRx; thighRRx = ikR.thighRx; shinRRx = ikR.shinRx;
    hipsR = [10 * DEG, 6 * DEG, 0];
    torsoR = [20 * DEG, -6 * DEG, 0]; // total forward lean = 30°
    headR = [-16 * DEG, 0, 0];
    armL = [-58 * DEG, 0, -2 * DEG];
    foreL = [-84 * DEG, 62 * DEG, 0];
    wepL = [0, 0, 8 * DEG];
    armR = [44 * DEG, 0, 26 * DEG];
    foreR = [-20 * DEG, 0, 0];
    wepR = [96 * DEG, 10 * DEG, 0];
  } else if (skill === 's2') {
    // ---- Skill 2: Shield Bash into Guard Stance (FU x @1188677) ----
    pose.action = 's2';
    const wind = smooth(0, 0.30, sp) * (1 - smooth(0.30, 0.55, sp));
    const slam = smooth(0.30, 0.55, sp) * (1 - smooth(0.82, 1.0, sp));
    hipOffY = lerp(-0.05, 0.02, wind) + lerp(0, -0.21, slam);
    hipOffZ = lerp(0, -0.05, wind) + lerp(0, 0.09, slam);
    hipsR = [lerp(3, 14, slam) * DEG, lerp(12, 14, slam) * DEG, 0];
    torsoR = [lerp(2, -12, wind) * DEG + lerp(0, 12, slam) * DEG, -6 * DEG, 0];
    headR = [lerp(0, 6, wind) * DEG + lerp(0, -24, slam) * DEG, 0, 0];
    armL = [lerp(-24, -62, wind) * DEG + lerp(0, -22, slam) * DEG, 0, lerp(-16, -26, wind) * DEG + lerp(0, 12, slam) * DEG];
    foreL = [lerp(-76, -96, wind) * DEG + lerp(0, -10, slam) * DEG, lerp(38, 60, wind) * DEG + lerp(0, 24, slam) * DEG, 0];
    armR = [lerp(-8, 10, slam) * DEG, 0, lerp(16, 48, Math.max(wind, slam)) * DEG];
    foreR = [lerp(-26, -48, wind) * DEG, 0, 0];
    const ikL = solveLegIK2D(hipY, kneeY, 0.16, 0, hipOffY);
    const ikR = solveLegIK2D(hipY, kneeY, -0.14, 0, hipOffY);
    thighLRx = ikL.thighRx; shinLRx = ikL.shinRx; thighRRx = ikR.thighRx; shinRRx = ikR.shinRx;
  } else if (skill === 'ult') {
    // ---- Ultimate: Leap Shield-Slam (3.4m peak air height; FU _ @1188677) ----
    pose.action = 'ult';
    pose.liftY = 4 * 3.4 * sp * (1 - sp);
    if (sp < 0.22) {
      const u = smooth(0, 0.22, sp);
      hipOffY = lerp(-0.06, -0.28, u);
      hipsR = [lerp(3, 18, u) * DEG, 0, 0];
      torsoR = [lerp(2, 10, u) * DEG, 0, 0];
      armL = [lerp(-24, -40, u) * DEG, 0, -18 * DEG];
      armR = [lerp(-8, 20, u) * DEG, 0, 30 * DEG];
    } else if (sp < 0.68) {
      const u = smooth(0.22, 0.42, sp);
      hipOffY = lerp(-0.28, 0.0, u);
      hipsR = [lerp(18, -16, u) * DEG, 0, 0];
      torsoR = [lerp(10, -14, u) * DEG, 0, 0];
      headR = [lerp(0, 12, u) * DEG, 0, 0];
      armR = [lerp(20, -150, u) * DEG, 0, lerp(30, 68, u) * DEG];
      foreR = [-30 * DEG, 0, 0];
      wepR = [-20 * DEG, 0, 0];
      armL = [lerp(-40, -120, u) * DEG, 0, lerp(-18, -58, u) * DEG];
      foreL = [-60 * DEG, 40 * DEG, 0];
      thighLRx = -46 * DEG * u; shinLRx = 74 * DEG * u;
      thighRRx = 22 * DEG * u; shinRRx = 80 * DEG * u;
    } else {
      const u = smooth(0.68, 0.90, sp);
      hipOffY = lerp(0, -0.32, u);
      hipOffZ = lerp(0, 0.16, u);
      hipsR = [lerp(-16, 30, u) * DEG, 0, 0];
      torsoR = [lerp(-14, 14, u) * DEG, 0, 0];
      headR = [lerp(12, -30, u) * DEG, 0, 0];
      armL = [lerp(-120, -58, u) * DEG, 0, lerp(-58, -4, u) * DEG];
      foreL = [-60 * DEG, lerp(40, 82, u) * DEG, 0];
      wepL = [0, 0, 28 * DEG * u];
      armR = [lerp(-150, -40, u) * DEG, 0, lerp(68, 56, u) * DEG];
      foreR = [-30 * DEG, 0, 0];
      wepR = [40 * DEG * u, 20 * DEG * u, 0];
      const ikL = solveLegIK2D(hipY, kneeY, 0.32, 0, hipOffY);
      const ikR = solveLegIK2D(hipY, kneeY, -0.18, 0, hipOffY);
      thighLRx = ikL.thighRx; shinLRx = ikL.shinRx; thighRRx = ikR.thighRx; shinRRx = ikR.shinRx;
    }
  } else if (phase >= 0) {
    // ---- 3-Variant Normal Attack: atkA (overhead cleave), atkB (backhand slash), slam (two-arm smash) ----
    pose.action = 'attack';
    const a = phase < 0.24 ? (phase / 0.24) * 0.30 : phase < 0.40 ? 0.30 : 0.30 + 0.70 * (phase - 0.40) / 0.60;
    const kind = st.atkKind || ((st.atkVariant ?? 0) % 3 === 2 ? 'slam' : (st.atkVariant ?? 0) % 2 === 1 ? 'atkB' : 'atkA');
    const k = (p0, p1, v0, v1) => lerp(v0, v1, smooth(p0, p1, a));

    if (kind === 'slam') {
      // Enhanced two-arm slam: armL -150°, armR -120° -> heavy smash with hips drop -0.24 (FU h @1188677)
      const w = a < 0.30 ? smooth(0, 0.30, a) : 1 - smooth(0.30, 0.44, a);
      const s = a < 0.30 ? 0 : a < 0.68 ? smooth(0.30, 0.44, a) : 1 - smooth(0.68, 1.0, a);
      hipOffY = -0.05 + w * 0.05 - s * 0.19; // reaches -0.24 at smash!
      hipOffZ = -0.08 * w + 0.16 * s;
      hipsR = [(3 - 13 * w + 23 * s) * DEG, 6 * DEG, 0];
      torsoR = [(2 - 16 * w + 12 * s) * DEG, 0, 0];
      headR = [(10 * w - 28 * s) * DEG, 0, 0];
      armL = [(-24 - 126 * w - 34 * s) * DEG, 0, (-16 + 0 * w + 10 * s) * DEG]; // peaks at -150°!
      foreL = [(-76 + 26 * w + 10 * s) * DEG, (38 + 42 * w + 46 * s) * DEG, 0];
      wepL = [0, 0, 18 * DEG * s];
      armR = [(-8 - 112 * w - 22 * s) * DEG, 0, (16 + 24 * w + 14 * s) * DEG]; // peaks at -120°!
      foreR = [(-26 - 34 * w - 14 * s) * DEG, 0, 0];
      wepR = [(58 - 48 * w + 12 * s) * DEG, (10 + 10 * s) * DEG, 0];
      const ikL = solveLegIK2D(hipY, kneeY, lerp(0.14, 0.32, s), 0, hipOffY);
      const ikR = solveLegIK2D(hipY, kneeY, lerp(-0.12, -0.16, s), 0, hipOffY);
      thighLRx = ikL.thighRx; shinLRx = ikL.shinRx; thighRRx = ikR.thighRx; shinRRx = ikR.shinRx;
    } else if (kind === 'atkB') {
      // Side backhand sweep (FU c @1188677)
      armR = [
        (a < 0.28 ? k(0, 0.28, -8, -50) : a < 0.62 ? -50 : k(0.62, 1, -50, -8)) * DEG,
        (a < 0.28 ? k(0, 0.28, 0, -58) : a < 0.50 ? k(0.28, 0.50, -58, 46) : k(0.62, 1, 46, 0)) * DEG,
        (a < 0.28 ? k(0, 0.28, 16, 20) : a < 0.50 ? k(0.28, 0.50, 20, 74) : k(0.62, 1, 74, 16)) * DEG,
      ];
      foreR = [(a < 0.28 ? k(0, 0.28, -26, -50) : a < 0.50 ? k(0.28, 0.50, -50, -10) : k(0.62, 1, -10, -26)) * DEG, 0, 0];
      wepR = [
        (a < 0.28 ? k(0, 0.28, 58, 54) : a < 0.50 ? k(0.28, 0.50, 54, 50) : k(0.62, 1, 50, 58)) * DEG,
        (a < 0.28 ? k(0, 0.28, 10, -42) : a < 0.50 ? k(0.28, 0.50, -42, 28) : k(0.62, 1, 28, 10)) * DEG, 0,
      ];
      torsoR[1] += (a < 0.28 ? k(0, 0.28, 0, 12) : a < 0.55 ? k(0.28, 0.55, 12, -16) : k(0.55, 1, -16, 0)) * DEG;
      // Keep the backhand across the forward arc as the elbow opens to the side.
      const sweep = smooth(0.28, 0.50, a);
      const reach = sweep * (1 - smooth(0.62, 1, a));
      armR[1] -= 46 * DEG * reach;
      wepR = aimWrist(hipsR, torsoR, armR, foreR, wepR,
        M.chain(M.rotY(32 * DEG), M.rotX(-12 * DEG)), reach);
      hipOffY = -0.05 - 0.09 * Math.sin(a * Math.PI);
      hipOffZ = 0.12 * smooth(0.26, 0.50, a) * (1 - smooth(0.62, 1.0, a));
    } else {
      // atkA: Overhead cleave (FU o @1188677: armR -150° -> -28°, stride 0.30)
      const lunge = smooth(0.28, 0.48, a) * (1 - smooth(0.62, 1.0, a));
      hipOffY = -0.05 - 0.10 * lunge;
      hipOffZ = -0.06 * (1 - lunge) * smooth(0, 0.25, a) + 0.14 * lunge;
      armR = [
        (a < 0.28 ? k(0, 0.28, -8, -150) : a < 0.56 ? k(0.28, 0.56, -150, -28) : k(0.56, 1, -28, -8)) * DEG,
        (a < 0.28 ? 0 : a < 0.56 ? k(0.28, 0.56, 0, -60) : k(0.56, 1, -60, 0)) * DEG,
        (a < 0.28 ? k(0, 0.28, 16, 44) : a < 0.56 ? k(0.28, 0.56, 44, 12) : k(0.56, 1, 12, 16)) * DEG,
      ];
      foreR = [(a < 0.28 ? k(0, 0.28, -26, -70) : a < 0.56 ? k(0.28, 0.56, -70, -18) : k(0.56, 1, -18, -26)) * DEG, 0, 0];
      wepR = [(a < 0.28 ? k(0, 0.28, 58, -10) : a < 0.56 ? k(0.28, 0.56, -10, 82) : k(0.56, 1, 82, 58)) * DEG, (a < 0.28 ? 16 : -30 * lunge) * DEG, 0];
      torsoR[0] += (a < 0.28 ? k(0, 0.28, 0, -8) : a < 0.56 ? k(0.28, 0.56, -8, 12) : k(0.56, 1, 12, 0)) * DEG;
      torsoR[1] += (a < 0.28 ? k(0, 0.28, 0, -14) : a < 0.56 ? k(0.28, 0.56, -14, 18) : k(0.56, 1, 18, 0)) * DEG;
      const ikL = solveLegIK2D(hipY, kneeY, lerp(0.14, 0.30, lunge), 0, hipOffY);
      const ikR = solveLegIK2D(hipY, kneeY, -0.12, 0, hipOffY);
      thighLRx = ikL.thighRx; shinLRx = ikL.shinRx; thighRRx = ikR.thighRx; shinRRx = ikR.shinRx;
    }
  }

  pose.hipsOffset = [hipOffX, hipOffY, hipOffZ];
  J.hips = hipsR; J.torso = torsoR; J.head = headR;
  J.thighL = [thighLRx, 0, 0]; J.shinL = [shinLRx, 0, 0];
  J.thighR = [thighRRx, 0, 0]; J.shinR = [shinRRx, 0, 0];
  J.armL = armL; J.foreL = foreL; J.weaponL = wepL;
  J.armR = armR; J.foreR = foreR; J.weaponR = wepR;
  return pose;
}

// ---- Wang Zhaojun (mage, orig xingli HU/$U @1204733, 1206730) bespoke pipa-cradling pose overlay ----
function applyMagePose(pose, spec, st, t, move, stride, br, base) {
  const J = pose.joints;
  const hipY = spec.hipY, kneeY = spec.kneeY;
  const skill = st.skill || (st.action === 's1' || st.action === 's2' || st.action === 'ult' ? st.action : null);
  const sp = clamp(st.skillProg ?? st.p ?? 0.5, 0, 1);
  const phase = st.atk ?? -1;

  // Hands ALWAYS stay anchored to MAGE_CRADLE_POSE so Pipa stays cradled across chest (ZERO overhead club clipping!)
  let armL = [...MAGE_CRADLE_POSE.armL];
  let foreL = [...MAGE_CRADLE_POSE.foreL];
  let wepL = [0, 0, 0];
  let armR = [...MAGE_CRADLE_POSE.armR];
  let foreR = [...MAGE_CRADLE_POSE.foreR];
  let wepR = [0, 0, 0];
  let hipOffX = base.hipOffX, hipOffY = base.hipOffY, hipOffZ = 0;
  let hipsR = [base.hipsRx, base.hipsRy + 8 * DEG * (1 - move), -Math.sin(t * 0.8) * 1.2 * DEG * (1 - move)];
  let torsoR = [base.torsoRx + 2 * DEG * (1 - move), base.torsoRy - 6 * DEG * (1 - move), 0];
  let headR = [base.headRx + 4 * DEG * (1 - move), base.headRy - 4 * DEG * (1 - move), 2 * DEG * (1 - move)];
  let thighLRx = base.thighLRx, shinLRx = base.shinLRx, thighRRx = base.thighRRx, shinRRx = base.shinRRx;
  let stringGlow = 1.0 + 0.08 * Math.sin(t * 2.6);

  if (move > 0.005) {
    // Dignified small-step walk: steady 11° cradle lean, pipa rocks only ±1.5° ($U @1206730)
    wepL = [(-6 + Math.sin(stride * 2 * TAU) * 1.5) * DEG, 0, -4 * DEG];
    headR[0] -= 4 * DEG * move;
    pose.action = 'run';
  } else {
    // Idle: gentle pluck every ~2.78s (t * 0.36 cycle), head nods +2°, strings softly glow ($U @1206730)
    const cycle = (t * 0.36) % 1;
    const pluck = bellPulse(cycle, 0.5, 0.07);
    headR[0] += pluck * 2 * DEG;
    armR[0] += pluck * 5 * DEG;
    foreR[0] += pluck * 9 * DEG;
    wepL[0] += pluck * 2 * DEG;
    stringGlow += pluck * 0.78;
    pose.action = 'idle';
  }

  if (skill === 'ult') {
    // ---- Ultimate: 7Hz High-Frequency Right-Hand Tremolo (轮指 sin(t*44)*0.035) + Chest Resonance ±1.2° + 3.6x Glow ----
    pose.action = 'ult';
    const rise = smooth(0, 0.35, sp);
    const env = Math.min(1, sp * 3) * (1 - 0.5 * sp);
    const trem = Math.sin(t * 44) * 0.035 * env; // exact 7Hz (44 rad/s) tremolo
    hipOffY = lerp(hipOffY, 0.03, rise);
    hipOffZ = lerp(0, -0.02, rise);
    hipsR = [lerp(hipsR[0], -4 * DEG, rise), 0, 0];
    torsoR = [lerp(torsoR[0], -10 * DEG, rise), Math.sin(t * 44) * 1.2 * DEG * env, 0]; // exact ±1.2° chest resonance!
    headR = [lerp(headR[0], -18 * DEG, rise), 0, 0];
    armL = [MAGE_CRADLE_POSE.armL[0] - 8 * DEG * rise, MAGE_CRADLE_POSE.armL[1], MAGE_CRADLE_POSE.armL[2]];
    wepL = [-10 * DEG * rise, -4 * DEG * rise, -12 * DEG * rise];
    armR = [MAGE_CRADLE_POSE.armR[0] - 6 * DEG * rise + trem * 3.5, MAGE_CRADLE_POSE.armR[1], MAGE_CRADLE_POSE.armR[2]];
    foreR = [MAGE_CRADLE_POSE.foreR[0] + trem * 8.0, MAGE_CRADLE_POSE.foreR[1] + trem * 4.0, 0];
    stringGlow = 1.0 + 2.6 * Math.min(1, sp * 3) * (0.8 + 0.2 * Math.sin(t * 44)); // peaks at 3.6x!
    pose.tremolo = trem;
  } else if (skill === 's1') {
    // ---- Skill 1: Wide-Arm Forward Push (pipa +42°, stride 0.26; HU l @1204733) ----
    pose.action = 's1';
    const w = sp < 0.26 ? smooth(0, 0.26, sp) : 1 - smooth(0.26, 0.42, sp);
    const push = sp < 0.24 ? 0 : sp < 0.74 ? smooth(0.24, 0.42, sp) : 1 - smooth(0.74, 1.0, sp);
    hipOffY = -0.03 * w - 0.07 * push;
    hipOffZ = -0.05 * w + 0.12 * push;
    hipsR = [(-2 * w + 8 * push) * DEG, (20 * w - 6 * push) * DEG, 0];
    torsoR = [(-6 * w + 10 * push) * DEG, (12 * w - 12 * push) * DEG, 0];
    headR = [(2 * w - 10 * push) * DEG, (-24 * w + 14 * push) * DEG, 0];
    wepL = [(-12 * w + 42 * push) * DEG, 8 * DEG * push, (-8 * w + 6 * push) * DEG]; // pipa surges to +42°!
    armL = [MAGE_CRADLE_POSE.armL[0] + 6 * DEG * push, MAGE_CRADLE_POSE.armL[1], MAGE_CRADLE_POSE.armL[2]];
    armR = [MAGE_CRADLE_POSE.armR[0] - 10 * DEG * push, MAGE_CRADLE_POSE.armR[1] - 12 * DEG * push, MAGE_CRADLE_POSE.armR[2] + 22 * DEG * push];
    foreR = [MAGE_CRADLE_POSE.foreR[0] + 32 * DEG * push, MAGE_CRADLE_POSE.foreR[1] + 28 * DEG * push, 0];
    const ikL = solveLegIK2D(hipY, kneeY, lerp(0.06, 0.26, push), 0, hipOffY);
    const ikR = solveLegIK2D(hipY, kneeY, lerp(-0.05, -0.14, push), 0, hipOffY);
    thighLRx = ikL.thighRx; shinLRx = ikL.shinRx; thighRRx = ikR.thighRx; shinRRx = ikR.shinRx;
    stringGlow = 1.0 + 2.4 * bellPulse(sp, 0.44, 0.34);
  } else if (skill === 's2') {
    // ---- Skill 2: Lift Pipa & Gather Resonant Well (HU d @1204733) ----
    pose.action = 's2';
    const fwd = sp < 0.32 ? smooth(0, 0.32, sp) : 1 - smooth(0.32, 0.50, sp);
    const lift = sp < 0.30 ? 0 : sp < 0.78 ? smooth(0.30, 0.50, sp) : 1 - smooth(0.78, 1.0, sp);
    hipOffY = -0.03 * fwd - 0.02 * lift;
    hipOffZ = 0.05 * fwd - 0.07 * lift;
    hipsR = [(4 * fwd - 6 * lift) * DEG, (4 * fwd + 14 * lift) * DEG, 0];
    torsoR = [(8 * fwd - 8 * lift) * DEG, (-6 * fwd + 6 * lift) * DEG, 0];
    headR = [(-4 * fwd - 12 * lift) * DEG, (4 * fwd - 10 * lift) * DEG, 0];
    wepL = [(20 * fwd - 16 * lift) * DEG, -6 * DEG * lift, (6 * fwd - 16 * lift) * DEG];
    armL = [MAGE_CRADLE_POSE.armL[0] - 10 * DEG * lift, MAGE_CRADLE_POSE.armL[1], MAGE_CRADLE_POSE.armL[2]];
    armR = [MAGE_CRADLE_POSE.armR[0] - 14 * DEG * lift, MAGE_CRADLE_POSE.armR[1] - 6 * DEG * fwd, MAGE_CRADLE_POSE.armR[2] + 10 * DEG * fwd];
    foreR = [MAGE_CRADLE_POSE.foreR[0] + 18 * DEG * fwd - 10 * DEG * lift, MAGE_CRADLE_POSE.foreR[1], 0];
    stringGlow = 1.0 + 2.4 * bellPulse(sp, 0.50, 0.36);
  } else if (phase >= 0) {
    // ---- Normal Attack: Pluck & Push Soundwave (pipa -8° -> +14°; HU a @1204733) ----
    pose.action = 'attack';
    const a = phase < 0.24 ? (phase / 0.24) * 0.30 : phase < 0.40 ? 0.30 : 0.30 + 0.70 * (phase - 0.40) / 0.60;
    const k = (p0, p1, v0, v1) => lerp(v0, v1, smooth(p0, p1, a));
    const pipaPitch = a < 0.24 ? k(0, 0.24, 0, -8) : a < 0.46 ? k(0.24, 0.46, -8, 14) : k(0.46, 1.0, 14, 0);
    const pipaRoll = a < 0.24 ? k(0, 0.24, 0, 4) : a < 0.46 ? k(0.24, 0.46, 4, -4) : k(0.46, 1.0, -4, 0);
    wepL = [pipaPitch * DEG, 0, -pipaRoll * DEG];
    torsoR[0] += (a < 0.24 ? k(0, 0.24, 0, -2) : a < 0.46 ? k(0.24, 0.46, -2, 6) : k(0.46, 1.0, 6, 0)) * DEG;
    torsoR[1] -= (a < 0.24 ? k(0, 0.24, 0, -6) : a < 0.46 ? k(0.24, 0.46, -6, 10) : k(0.46, 1.0, 10, 0)) * DEG;
    // Right hand plucks downward across strings and sweeps outward gracefully (left arm NEVER swings overhead!)
    const pluckSweep = a < 0.24 ? k(0, 0.24, 0, -12) : a < 0.52 ? k(0.24, 0.52, -12, 16) : k(0.52, 1.0, 16, 0);
    armR[0] += pluckSweep * DEG * 0.65;
    foreR[0] += pluckSweep * DEG;
    foreR[1] += (a < 0.52 ? k(0.24, 0.52, 0, 12) : k(0.52, 1.0, 12, 0)) * DEG;
    hipOffZ = 0.04 * smooth(0.24, 0.46, a) * (1 - smooth(0.55, 1.0, a));
    stringGlow = 1.0 + 1.8 * bellPulse(a, 0.38, 0.22);
  }

  pose.stringGlow = stringGlow;
  pose.hipsOffset = [hipOffX, hipOffY, hipOffZ];
  J.hips = hipsR; J.torso = torsoR; J.head = headR;
  J.thighL = [thighLRx, 0, 0]; J.shinL = [shinLRx, 0, 0];
  J.thighR = [thighRRx, 0, 0]; J.shinR = [shinRRx, 0, 0];
  J.armL = armL; J.foreL = foreL; J.weaponL = wepL;
  J.armR = armR; J.foreR = foreR; J.weaponR = wepR;
  return pose;
}

// ---- Math helpers for r23 bespoke poses (linear ramp ma, YXZ Euler extraction, 2-bone right-arm bow-draw IK, segment transform) ----
function ramp01(v, a, b) { return clamp((v - a) / Math.max(1e-4, b - a), 0, 1); }

function mat3ToEulerYXZ(X, Y, Z) {
  const rx = Math.asin(clamp(-Z[1], -1, 1));
  if (Math.abs(Math.cos(rx)) > 1e-4) {
    return [rx, Math.atan2(Z[0], Z[2]), Math.atan2(X[1], Y[1])];
  }
  return [rx, Math.atan2(-X[2], X[0]), 0];
}

// Retarget a model-space weapon rotation into the animated wrist's parent frame.
function aimWrist(hips, torso, arm, fore, wrist, target, weight) {
  if (weight <= 0) return wrist;
  const parent = M.chain(...[hips, torso, arm, fore].map(r => Q.toMat4(Q.fromEuler(...r))));
  const local = M.mul(M.invert(parent), target);
  const euler = m => mat3ToEulerYXZ(m.subarray(0, 3), m.subarray(4, 7), m.subarray(8, 11));
  const aimed = euler(local);
  if (weight >= 1) return aimed;
  return euler(Q.toMat4(Q.slerp(Q.fromEuler(...wrist), Q.fromEuler(...aimed), weight)));
}

/** Analytical 2-bone 3D arm IK for Li Guang's right hand locking onto the pulled bowstring nock (orig P0 @1174718). */
function solveRightArmIK(spec, targetInTorso, pole = [0.55, 0.35, -0.75]) {
  const S = [spec.shoulderX, spec.shoulderY, 0];
  const L1 = Math.max(0.08, spec.shoulderY - spec.elbowY);
  const L2 = Math.max(0.08, spec.elbowY - spec.handY);
  const vx = targetInTorso[0] - S[0], vy = targetInTorso[1] - S[1], vz = targetInTorso[2] - S[2];
  const rawD = Math.hypot(vx, vy, vz) || 1e-4;
  const d = clamp(rawD, 0.12, (L1 + L2) * 0.992);
  const dx = vx / rawD, dy = vy / rawD, dz = vz / rawD;
  const cosElb = clamp((L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2), -1, 1);
  const elbowBend = Math.PI - Math.acos(cosElb);
  const cosA = clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  const dotP = pole[0] * dx + pole[1] * dy + pole[2] * dz;
  let px = pole[0] - dx * dotP, py = pole[1] - dy * dotP, pz = pole[2] - dz * dotP;
  let pl = Math.hypot(px, py, pz);
  if (pl < 1e-4) { px = 1; py = 0; pz = 0; pl = 1; }
  px /= pl; py /= pl; pz /= pl;
  const ex = S[0] + dx * (L1 * cosA) + px * (L1 * sinA);
  const ey = S[1] + dy * (L1 * cosA) + py * (L1 * sinA);
  const ez = S[2] + dz * (L1 * cosA) + pz * (L1 * sinA);
  const ux = (ex - S[0]) / L1, uy = (ey - S[1]) / L1, uz = (ez - S[2]) / L1;
  const fx = (targetInTorso[0] - ex) / L2, fy = (targetInTorso[1] - ey) / L2, fz = (targetInTorso[2] - ez) / L2;
  // armR local -Y aligns with uArm => Y = -uArm; forearm bends toward local +Z => Z aligns with component of uFore perp to Y
  const Y = [-ux, -uy, -uz];
  const df = fx * Y[0] + fy * Y[1] + fz * Y[2];
  let zx = fx - Y[0] * df, zy = fy - Y[1] * df, zz = fz - Y[2] * df;
  let zl = Math.hypot(zx, zy, zz);
  if (zl < 1e-4) {
    // Straight-arm fallback perpendicular to Y
    zx = -Y[2]; zy = 0; zz = Y[0]; zl = Math.hypot(zx, zy, zz) || 1;
  }
  const Z = [zx / zl, zy / zl, zz / zl];
  const X = [Y[1] * Z[2] - Y[2] * Z[1], Y[2] * Z[0] - Y[0] * Z[2], Y[0] * Z[1] - Y[1] * Z[0]];
  return { armR: mat3ToEulerYXZ(X, Y, Z), foreR: [-elbowBend, 0, 0] };
}

/** Analytical 2-bone 3D arm IK for Cheng Yaojin's left hand genuinely gripping the Xuanhua axe shaft (orig P0 @1158767). */
function solveLeftArmIK(spec, targetInTorso, pole = [-0.55, -0.35, -0.65]) {
  const S = [-spec.shoulderX, spec.shoulderY, 0];
  const L1 = Math.max(0.08, spec.shoulderY - spec.elbowY);
  const L2 = Math.max(0.08, spec.elbowY - spec.handY);
  const vx = targetInTorso[0] - S[0], vy = targetInTorso[1] - S[1], vz = targetInTorso[2] - S[2];
  const rawD = Math.hypot(vx, vy, vz) || 1e-4;
  const d = clamp(rawD, 0.12, (L1 + L2) * 0.992);
  const dx = vx / rawD, dy = vy / rawD, dz = vz / rawD;
  const cosElb = clamp((L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2), -1, 1);
  const elbowBend = Math.PI - Math.acos(cosElb);
  const cosA = clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  const dotP = pole[0] * dx + pole[1] * dy + pole[2] * dz;
  let px = pole[0] - dx * dotP, py = pole[1] - dy * dotP, pz = pole[2] - dz * dotP;
  let pl = Math.hypot(px, py, pz);
  if (pl < 1e-4) { px = -1; py = 0; pz = 0; pl = 1; }
  px /= pl; py /= pl; pz /= pl;
  const ex = S[0] + dx * (L1 * cosA) + px * (L1 * sinA);
  const ey = S[1] + dy * (L1 * cosA) + py * (L1 * sinA);
  const ez = S[2] + dz * (L1 * cosA) + pz * (L1 * sinA);
  const ux = (ex - S[0]) / L1, uy = (ey - S[1]) / L1, uz = (ez - S[2]) / L1;
  const fx = (targetInTorso[0] - ex) / L2, fy = (targetInTorso[1] - ey) / L2, fz = (targetInTorso[2] - ez) / L2;
  const Y = [-ux, -uy, -uz];
  const df = fx * Y[0] + fy * Y[1] + fz * Y[2];
  let zx = fx - Y[0] * df, zy = fy - Y[1] * df, zz = fz - Y[2] * df;
  let zl = Math.hypot(zx, zy, zz);
  if (zl < 1e-4) {
    zx = Y[2]; zy = 0; zz = -Y[0]; zl = Math.hypot(zx, zy, zz) || 1;
  }
  const Z = [zx / zl, zy / zl, zz / zl];
  const X = [Y[1] * Z[2] - Y[2] * Z[1], Y[2] * Z[0] - Y[0] * Z[2], Y[0] * Z[1] - Y[1] * Z[0]];
  return { armL: mat3ToEulerYXZ(X, Y, Z), foreL: [-elbowBend, 0, 0] };
}

// ---- Cheng Yaojin (fighter, orig chijin TU/AU @1155517, 1158767) bespoke pose overlay ----
// Idle: TU stance carry with both hands on shaft, blade clear of the face; combat keys retain their existing prop-axe anchors.
// Run: carry Xuanhua axe over right shoulder (elbow bent, left arm swinging freely, steady low-bob stride).
// Attacks: two-handed combo (atkA vertical chop, atkB backhand horizontal cleave, atkX heavy slam) with left-hand 2-bone IK locked on shaft.
// Skills: s1 wide horizontal windup slash, s2 forward leap-lunge cleave, ult two-handed horizontal axe high-speed spin (2.4 rev/s).
function applyFighterPose(pose, spec, st, t, move, stride, br, base) {
  const J = pose.joints;
  const hipY = spec.hipY, kneeY = spec.kneeY;
  const A = FIGHTER_AXE_SPEC;
  const skill = st.skill || (st.action === 's1' || st.action === 's2' || st.action === 'ult' || st.action === 'spin' ? (st.action === 'spin' ? 'ult' : st.action) : null);
  const sp = clamp(st.skillProg ?? st.p ?? 0.5, 0, 1);
  const phase = st.atk ?? -1;
  const variant = st.atkVariant ?? 0;

  let hipOffX = base.hipOffX, hipOffY = base.hipOffY, hipOffZ = 0;
  let hipsR = [base.hipsRx, base.hipsRy, 0];
  let torsoR = [base.torsoRx, base.torsoRy, 0];
  let headR = [base.headRx, base.headRy, 0];
  let thighLRx = base.thighLRx, shinLRx = base.shinLRx;
  let thighRRx = base.thighRRx, shinRRx = base.shinRRx;

  const lerp3 = (a, b, u) => [lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u)];

  // Compute left-hand target point on the Xuanhua axe shaft in torso coordinates given right-arm + weaponR angles
  const axePointInTorso = (aR, fR, wR, localY) => {
    const mA = M.pivot([spec.shoulderX, spec.shoulderY, 0], Q.toMat4(Q.fromEuler(aR[0], aR[1], aR[2])));
    const mF = M.pivot([spec.shoulderX, spec.elbowY, 0], Q.toMat4(Q.fromEuler(fR[0], fR[1], fR[2])));
    const mW = M.pivot([spec.shoulderX, spec.handY, 0.04], Q.toMat4(Q.fromEuler(wR[0], wR[1], wR[2])));
    return M.project(M.mul(M.mul(mA, mF), mW), spec.shoulderX, spec.handY + localY, 0.04);
  };

  // ---- 原版 TU @1155517：保留旧拄斧插值锚点供现有攻击/移动使用，纯待机在分支末尾单独收斧。 ----
  const heftCycle = ((t * 0.28) % 1 + 1) % 1;
  const heft = bellPulse(heftCycle, 0.5, 0.07);
  const idleArmR = [-8 * DEG - heft * 4 * DEG, -18 * DEG, -10 * DEG + br * 1.2 * DEG];
  const idleForeR = [-16 * DEG - heft * 3 * DEG, 0, 0];
  const idleWepR = [24 * DEG + heft * 4 * DEG + Math.sin(t * 1.3) * 1.0 * DEG, 0, 12 * DEG];
  // Left hand rests steadily on the upper-mid axe shaft (localY = +0.22) during idle
  const idleGripL = axePointInTorso(idleArmR, idleForeR, idleWepR, 0.22);
  const idleIKL = solveLeftArmIK(spec, idleGripL, [-0.65, -0.25, -0.70]);
  const idleArmL = idleIKL.armL;
  const idleForeL = idleIKL.foreL;

  // ---- Run baseline: Carry axe over right shoulder (扛斧于右肩奔跑: axe head rests up & back over right shoulder, left arm swings freely) ----
  const sw = Math.sin(stride * TAU);
  const bounce = Math.sin(stride * 2 * TAU) * 2.5 * DEG;
  const runArmR = [-52 * DEG, -14 * DEG, 18 * DEG];
  const runForeR = [-86 * DEG, 8 * DEG, 0];
  const runWepR = [68 * DEG + bounce, 6 * DEG, -10 * DEG];
  const runArmL = [-sw * 34 * DEG, 0, -14 * DEG];
  const runForeL = [-(56 * DEG * (0.65 + 0.35 * Math.max(0, -sw))), 0, 0];

  let armR = lerp3(idleArmR, runArmR, move);
  let foreR = lerp3(idleForeR, runForeR, move);
  let wepR = lerp3(idleWepR, runWepR, move);
  let armL = lerp3(idleArmL, runArmL, move);
  let foreL = lerp3(idleForeL, runForeL, move);
  let wepL = [0, 0, 0];
  let twoHandGrip = move < 0.25 ? 1 : 0; // 1 = left hand grips shaft via IK
  let rootSpinY = 0;
  let axeGlow = 1.0 + 0.12 * Math.sin(t * 3);
  let plumeWhip = move * 0.45;
  let tasselSwing = move * 0.35;

  if (move > 0.12 && !skill && phase < 0) {
    pose.action = 'run';
    // Hearty warrior shoulder-carry counter-roll (orig AU move @1159450)
    const roll = Math.cos(stride * TAU);
    torsoR[2] += roll * 3 * DEG * move;
    headR[2] -= roll * 2 * DEG * move;
  } else {
    pose.action = 'idle';
  }

  // Helper to apply two-handed axe pose with exact left-hand 2-bone IK gripping shaft
  const lockLeftHand = (yOff = A.gripLY, pole = [-0.55, -0.35, -0.65]) => {
    const tgt = axePointInTorso(armR, foreR, wepR, yOff);
    const ik = solveLeftArmIK(spec, tgt, pole);
    armL = ik.armL;
    foreL = ik.foreL;
    pose.gripLPos = tgt;
  };

  if (skill === 'ult') {
    // ---- Ultimate: Two-Handed Horizontal Axe High-Speed Spin (双手平抡斧高速自旋 2.4 rev/s, orig TU/AU spin @1158767) ----
    pose.action = 'ult';
    const spinT = st.spinAge ?? (sp * 3.0);
    const revs = spinT < 0.15 ? (spinT * spinT / 0.3) * 2.4 : (spinT - 0.075) * 2.4;
    rootSpinY = -revs * TAU;
    hipOffY = -0.12;
    hipsR = [4 * DEG, 0, 0];
    torsoR = [-6 * DEG, 0, Math.sin(spinT * 9) * 4 * DEG];
    headR = [6 * DEG, 0, 0];
    const ikL = solveLegIK2D(hipY, kneeY, 0.10, 0, hipOffY);
    const ikR = solveLegIK2D(hipY, kneeY, -0.10, 0, hipOffY);
    thighLRx = ikL.thighRx; shinLRx = ikL.shinRx;
    thighRRx = ikR.thighRx; shinRRx = ikR.shinRx;
    // Extend Xuanhua axe horizontally outward in sweeping plane, both hands gripping shaft tightly in front of chest
    armR = [-54 * DEG, -24 * DEG, -10 * DEG];
    foreR = [-42 * DEG, 0, 0];
    wepR = [94 * DEG, 0, -88 * DEG];
    lockLeftHand(-0.24, [-0.65, -0.25, -0.75]);
    twoHandGrip = 1;
    axeGlow = 2.6;
    plumeWhip = 1.4;
    tasselSwing = 1.5;
  } else if (skill === 's1') {
    // ---- Skill 1 (拦腰一斧): Wide Horizontal Waist-Level Cleave (orig TU.s1 @1156780) ----
    pose.action = 's1';
    // Selection only: wind, cross the front, follow through, hold, then recover.
    const windEnd = st.showcase ? .20 : .24, holdEnd = st.showcase ? .74 : .68;
    const wA = smooth(0, windEnd, sp), cA = smooth(windEnd, st.showcase ? .58 : .56, sp), rA = smooth(holdEnd, 1, sp);
    const windAR = [-54 * DEG, -18 * DEG, -8 * DEG], windFR = [-42 * DEG, 0, 0], windWR = [94 * DEG, 18 * DEG, -88 * DEG];
    const cutAR = [-54 * DEG, -30 * DEG, -14 * DEG], cutFR = [-40 * DEG, 0, 0], cutWR = [94 * DEG, -122 * DEG, -88 * DEG];
    if (sp < windEnd) {
      hipOffY = lerp(0, -0.14, wA);
      if (st.showcase) hipOffZ = -.04 * wA;
      hipsR = [lerp(0, 4 * DEG, wA), lerp(0, -32 * DEG, wA), 0];
      torsoR = [lerp(0, -4 * DEG, wA), lerp(0, -28 * DEG, wA), 0];
      headR = [0, lerp(0, 48 * DEG, wA), 0];
      armR = lerp3(idleArmR, windAR, wA); foreR = lerp3(idleForeR, windFR, wA); wepR = lerp3(idleWepR, windWR, wA);
    } else if (sp < holdEnd) {
      hipOffY = lerp(-0.14, -0.18, cA);
      hipOffZ = lerp(-0.04, 0.16, cA);
      hipsR = [lerp(4 * DEG, 10 * DEG, cA), lerp(-32 * DEG, 34 * DEG, cA), 0];
      torsoR = [lerp(-4 * DEG, 8 * DEG, cA), lerp(-28 * DEG, 32 * DEG, cA), 0];
      headR = [lerp(0, -6 * DEG, cA), lerp(48 * DEG, -46 * DEG, cA), 0];
      armR = lerp3(windAR, cutAR, cA); foreR = lerp3(windFR, cutFR, cA); wepR = lerp3(windWR, cutWR, cA);
    } else {
      hipOffY = lerp(-0.18, 0, rA);
      hipOffZ = lerp(0.16, 0, rA);
      hipsR = [lerp(10 * DEG, 0, rA), lerp(34 * DEG, 0, rA), 0];
      torsoR = [lerp(8 * DEG, 0, rA), lerp(32 * DEG, 0, rA), 0];
      headR = [lerp(-6 * DEG, 0, rA), lerp(-46 * DEG, 0, rA), 0];
      armR = lerp3(cutAR, idleArmR, rA); foreR = lerp3(cutFR, idleForeR, rA); wepR = lerp3(cutWR, idleWepR, rA);
    }
    const ikL = solveLegIK2D(hipY, kneeY, 0.28 * cA * (1 - rA), 0, hipOffY);
    const ikR = solveLegIK2D(hipY, kneeY, -0.22 * cA * (1 - rA), 0, hipOffY);
    thighLRx = ikL.thighRx; shinLRx = ikL.shinRx;
    thighRRx = ikR.thighRx; shinRRx = ikR.shinRx;
    // A waist-level cut rotates around model Y. The axe head lies on local +Y.
    if (st.showcase) {
      // The prop-axe combat anchors would leave a gap at the off hand as the
      // preview returns to the two-handed diagonal carry. Start/end in that grip.
      const reach = wA * (1 - rA);
      const grip = [lerp(.31, .03, reach), lerp(1.17 + br * .006, 1.14, reach), lerp(.26, .36, reach)];
      const right = solveRightArmIK(spec, grip, [.65, -.35, -.7]);
      armR = right.armR; foreR = right.foreR;
      wepR = aimWrist(hipsR, torsoR, armR, foreR, wepR, M.rotZ((-68 + br * 1.2) * DEG), 1);
    }
    // Preview yaw runs with the grip from left to right. Retain the combat arc.
    const sweepYaw = DEG * (!st.showcase ? lerp(65, -55, cA)
      : sp < .40 ? lerp(-110, 6, ramp01(sp, .20, .40) ** 2)
      : lerp(104, 6, (1 - ramp01(sp, .40, .58)) ** 2));
    wepR = aimWrist(hipsR, torsoR, armR, foreR, wepR,
      M.chain(M.rotY(sweepYaw), M.rotX(Math.PI / 2)), wA * (1 - rA));
    lockLeftHand(-0.24);
    twoHandGrip = 1;
    axeGlow = 1 + 2.4 * bellPulse(sp, 0.42, 0.30);
    plumeWhip = 0.85;
    tasselSwing = 1.1;
  } else if (skill === 's2') {
    // ---- Skill 2 (暴跳劈砍): Forward Dash-Lunge Two-Handed Cleave (orig TU.dash @1157400) ----
    pose.action = 's2';
    const dIn = smooth(0, 0.20, sp), dOut = smooth(0.75, 1.0, sp), w = dIn * (1 - dOut);
    hipOffY = -0.18 * w;
    hipOffZ = 0.12 * w;
    hipsR = [30 * DEG * w, -12 * DEG * w, 0];
    torsoR = [12 * DEG * w, 8 * DEG * w, 0];
    headR = [-22 * DEG * w, 4 * DEG * w, 0];
    const ikL = solveLegIK2D(hipY, kneeY, 0.38 * w, 0.04 * w, hipOffY);
    const ikR = solveLegIK2D(hipY, kneeY, -0.36 * w, 0.18 * w, hipOffY);
    thighLRx = lerp(thighLRx, ikL.thighRx, w); shinLRx = lerp(shinLRx, ikL.shinRx, w);
    thighRRx = lerp(thighRRx, ikR.thighRx, w); shinRRx = lerp(shinRRx, ikR.shinRx, w);
    armR = lerp3(armR, [-74 * DEG, -24 * DEG, -14 * DEG], w);
    foreR = lerp3(foreR, [-26 * DEG, 0, 0], w);
    wepR = lerp3(wepR, [168 * DEG, 0, -10 * DEG], w);
    lockLeftHand(-0.24);
    twoHandGrip = 1;
    axeGlow = 2.4;
    plumeWhip = 1.1;
    tasselSwing = 1.2;
  } else if (phase >= 0) {
    // ---- Normal Attack Combo: Two-Handed Axe Chop (atkA vertical) / Backhand Horizontal Cleave (atkB) / Heavy Slam (atkX) ----
    pose.action = 'attack';
    const a = phase < 0.24 ? (phase / 0.24) * 0.30 : phase < 0.40 ? 0.30 : 0.30 + 0.70 * (phase - 0.40) / 0.60;
    const isHoriz = (variant % 3) === 1;
    const isHeavy = (variant % 3) === 2;
    if (isHoriz) {
      // atkB: Backhand horizontal cleave (左低蓄力 -> 暴力横劈)
      const wA = smooth(0, 0.28, a), cA = smooth(0.28, 0.58, a), rA = smooth(0.58, 1.0, a);
      const windAR = [-56 * DEG, -28 * DEG, -14 * DEG], windFR = [-40 * DEG, 0, 0], windWR = [94 * DEG, -118 * DEG, -88 * DEG];
      const cutAR = [-54 * DEG, -20 * DEG, -8 * DEG], cutFR = [-42 * DEG, 0, 0], cutWR = [94 * DEG, 16 * DEG, -88 * DEG];
      if (a < 0.28) {
        hipOffY = lerp(0, -0.12, wA);
        hipsR = [lerp(0, 6 * DEG, wA), lerp(0, 24 * DEG, wA), 0];
        torsoR = [lerp(0, 6 * DEG, wA), lerp(0, 22 * DEG, wA), 0];
        headR = [0, lerp(0, -28 * DEG, wA), 0];
        armR = lerp3(idleArmR, windAR, wA); foreR = lerp3(idleForeR, windFR, wA); wepR = lerp3(idleWepR, windWR, wA);
      } else if (a < 0.58) {
        hipOffY = lerp(-0.12, -0.06, cA);
        hipOffZ = lerp(-0.04, 0.12, cA);
        hipsR = [lerp(6 * DEG, -4 * DEG, cA), lerp(24 * DEG, -24 * DEG, cA), 0];
        torsoR = [lerp(6 * DEG, -8 * DEG, cA), lerp(22 * DEG, -26 * DEG, cA), 0];
        headR = [lerp(0, 6 * DEG, cA), lerp(-28 * DEG, 32 * DEG, cA), 0];
        armR = lerp3(windAR, cutAR, cA); foreR = lerp3(windFR, cutFR, cA); wepR = lerp3(windWR, cutWR, cA);
      } else {
        hipOffY = lerp(-0.06, 0, rA);
        hipOffZ = lerp(0.12, 0, rA);
        hipsR = [lerp(-4 * DEG, 0, rA), lerp(-24 * DEG, 0, rA), 0];
        torsoR = [lerp(-8 * DEG, 0, rA), lerp(-26 * DEG, 0, rA), 0];
        headR = [lerp(6 * DEG, 0, rA), lerp(32 * DEG, 0, rA), 0];
        armR = lerp3(cutAR, idleArmR, rA); foreR = lerp3(cutFR, idleForeR, rA); wepR = lerp3(cutWR, idleWepR, rA);
      }
      const ikL = solveLegIK2D(hipY, kneeY, 0.24 * cA * (1 - rA), 0, hipOffY);
      thighLRx = ikL.thighRx; shinLRx = ikL.shinRx;
      wepR = aimWrist(hipsR, torsoR, armR, foreR, wepR,
        M.chain(M.rotY(lerp(-55, 45, cA) * DEG), M.rotX(Math.PI / 2)), wA * (1 - rA));
      lockLeftHand(-0.24);
    } else {
      // atkA (vertical overhead chop) & atkX (deeper heavy flame chop)
      const wA = smooth(0, 0.28, a), cA = smooth(0.28, 0.56, a), rA = smooth(0.56, 1.0, a);
      const liftDeg = isHeavy ? -144 : -132;
      const slamDrop = isHeavy ? -0.20 : -0.14;
      const windAR = [liftDeg * DEG, -22 * DEG, -14 * DEG], windFR = [-26 * DEG, 0, 0], windWR = [160 * DEG, 0, 8 * DEG];
      const cutAR = [(isHeavy ? -42 : -48) * DEG, -24 * DEG, -14 * DEG], cutFR = [-24 * DEG, 0, 0], cutWR = [(isHeavy ? 196 : 186) * DEG, 0, -6 * DEG];
      if (a < 0.28) {
        hipOffY = lerp(0, -0.06, wA);
        hipsR = [lerp(0, -4 * DEG, wA), lerp(0, -22 * DEG, wA), 0];
        torsoR = [lerp(0, (isHeavy ? -14 : -9) * DEG, wA), lerp(0, -18 * DEG, wA), 0];
        headR = [lerp(0, 4 * DEG, wA), lerp(0, 26 * DEG, wA), 0];
        armR = lerp3(idleArmR, windAR, wA); foreR = lerp3(idleForeR, windFR, wA); wepR = lerp3(idleWepR, windWR, wA);
      } else if (a < 0.56) {
        hipOffY = lerp(-0.06, slamDrop, cA);
        hipOffZ = lerp(-0.05, 0.14, cA);
        hipsR = [lerp(-4 * DEG, (isHeavy ? 16 : 12) * DEG, cA), lerp(-22 * DEG, 16 * DEG, cA), 0];
        torsoR = [lerp(-9 * DEG, (isHeavy ? 16 : 12) * DEG, cA), lerp(-18 * DEG, 14 * DEG, cA), 0];
        headR = [lerp(4 * DEG, -10 * DEG, cA), lerp(26 * DEG, -16 * DEG, cA), 0];
        armR = lerp3(windAR, cutAR, cA); foreR = lerp3(windFR, cutFR, cA); wepR = lerp3(windWR, cutWR, cA);
      } else {
        hipOffY = lerp(slamDrop, 0, rA);
        hipOffZ = lerp(0.14, 0, rA);
        hipsR = [lerp(12 * DEG, 0, rA), lerp(16 * DEG, 0, rA), 0];
        torsoR = [lerp(12 * DEG, 0, rA), lerp(14 * DEG, 0, rA), 0];
        headR = [lerp(-10 * DEG, 0, rA), lerp(-16 * DEG, 0, rA), 0];
        armR = lerp3(cutAR, idleArmR, rA); foreR = lerp3(cutFR, idleForeR, rA); wepR = lerp3(cutWR, idleWepR, rA);
      }
      const ikL = solveLegIK2D(hipY, kneeY, 0.28 * cA * (1 - rA), 0, hipOffY);
      const ikR = solveLegIK2D(hipY, kneeY, -0.12 * cA * (1 - rA), 0, hipOffY);
      thighLRx = ikL.thighRx; shinLRx = ikL.shinRx;
      thighRRx = ikR.thighRx; shinRRx = ikR.shinRx;
      lockLeftHand(-0.24);
    }
    twoHandGrip = 1;
    axeGlow = 1 + (isHeavy ? 3.0 : 1.4) * bellPulse(a, 0.38, 0.22);
    plumeWhip = 0.75;
    tasselSwing = 0.95;
  } else if (twoHandGrip) {
    if (move <= 0.005) {
      // 原版 TU @1155517 / al @1155456：待机扛斧，副手握点 -0.24；本地 +Y 为斧轴。
      const right = solveRightArmIK(spec, [0.31, 1.17 + br * 0.006, 0.26], [0.65, -0.35, -0.7]);
      armR = right.armR;
      foreR = right.foreR;
      wepR = aimWrist(hipsR, torsoR, armR, foreR, wepR,
        M.rotZ((-68 + br * 1.2) * DEG), 1);
      lockLeftHand(A.gripLY);
    } else {
      pose.gripLPos = idleGripL;
    }
  }

  pose.rootSpinY = rootSpinY;
  pose.axeGlow = axeGlow;
  pose.twoHandGrip = twoHandGrip;
  pose.plumeWhip = plumeWhip;
  pose.tasselSwing = tasselSwing;
  pose.hipsOffset = [hipOffX, hipOffY, hipOffZ];
  J.hips = hipsR; J.torso = torsoR; J.head = headR;
  J.thighL = [thighLRx, 0, 0]; J.shinL = [shinLRx, 0, 0];
  J.thighR = [thighRRx, 0, 0]; J.shinR = [shinRRx, 0, 0];
  J.armL = armL; J.foreL = foreL; J.weaponL = wepL;
  J.armR = armR; J.foreR = foreR; J.weaponR = wepR;
  return pose;
}

/** Build affine 4x4 matrix mapping local unit cylinder (0,0,0)->(0,1,0) onto world/model segment p0->p1 (zero VBO upload for dynamic bowstring). */
function segmentMat(p0, p1, out = new Float32Array(16)) {
  const yx = p1[0] - p0[0], yy = p1[1] - p0[1], yz = p1[2] - p0[2];
  const len = Math.hypot(yx, yy, yz) || 1e-5;
  const ux = yx / len, uy = yy / len, uz = yz / len;
  const ref = Math.abs(ux) < 0.85 ? [1, 0, 0] : [0, 0, 1];
  let xx = uy * ref[2] - uz * ref[1], xy = uz * ref[0] - ux * ref[2], xz = ux * ref[1] - uy * ref[0];
  const xl = Math.hypot(xx, xy, xz) || 1;
  xx /= xl; xy /= xl; xz /= xl;
  const zx = xy * uz - xz * uy, zy = xz * ux - xx * uz, zz = xx * uy - xy * ux;
  out[0] = xx; out[1] = xy; out[2] = xz; out[3] = 0;
  out[4] = yx; out[5] = yy; out[6] = yz; out[7] = 0;
  out[8] = zx; out[9] = zy; out[10] = zz; out[11] = 0;
  out[12] = p0[0]; out[13] = p0[1]; out[14] = p0[2]; out[15] = 1;
  return out;
}

// ---- Jing Ke (assassin, orig yeque WU/jU @1218192, 1220602) bespoke stealth, dual-combo & Dukang-scroll-unroll pose overlay ----
function applyAssassinPose(pose, spec, st, t, move, stride, br, base) {
  const J = pose.joints;
  const hipY = spec.hipY, kneeY = spec.kneeY;
  const skill = st.skill || (st.action === 's1' || st.action === 's2' || st.action === 'ult' ? st.action : null);
  const sp = clamp(st.skillProg ?? st.p ?? 0.5, 0, 1);
  const phase = st.atk ?? -1;

  // Low-center half-crouch stealth idle stance (orig WU stance: hipsPos -0.10, hips twist -20°, micro breath 0.6x)
  const brLow = Math.sin(t * 2.1 * 0.9) * 0.6;
  let hipOffX = base.hipOffX + Math.sin(t * 1.1) * 0.006 * (1 - move);
  // 原版 WU @1218192：非战斗髋高已由通用 gait 插值一次；不要再次对 move 插值。
  const locomotion = !skill && phase < 0;
  let hipOffY = locomotion ? base.hipOffY : lerp(-0.10 + brLow * 0.006, base.hipOffY, move);
  let hipOffZ = 0;
  let hipsR = [lerp(6 * DEG + brLow * 0.6 * DEG, 8.4 * DEG, move), lerp(20 * DEG, base.hipsRy, move), 0];
  // 原版 WU @1218192：本地 torso 合并 spine(5°) 与 chest(4°)，非战斗只保留 9°。
  let torsoR = [lerp(9 * DEG + (locomotion ? 0 : brLow * 1.4 * DEG), 15.6 * DEG, move), lerp(-16 * DEG, base.torsoRy, move), 0];
  let headR = [lerp(-12 * DEG - brLow * 0.8 * DEG, -13 * DEG, move), lerp(-8 * DEG - Math.sin(t * 0.7) * 2.5 * DEG, base.headRy, move), 0];
  let thighLRx = base.thighLRx, shinLRx = base.shinLRx, thighRRx = base.thighRRx, shinRRx = base.shinRRx;

  let armL = [-14 * DEG, 0, -14 * DEG], foreL = [-40 * DEG, 10 * DEG, 0], wepL = [10 * DEG, 0, 0];
  let armR = [-6 * DEG, 0, 18 * DEG], foreR = [-70 * DEG, -30 * DEG, 0], wepR = [6 * DEG, 0, 0];
  let furlScale = 0, furlUnroll = 0, rootSpinY = 0;

  if (move <= 0.005) {
    const ikL = solveLegIK2D(hipY, kneeY, 0.16, 0, hipOffY);
    const ikR = solveLegIK2D(hipY, kneeY, -0.16, 0, hipOffY);
    thighLRx = ikL.thighRx; shinLRx = ikL.shinRx; thighRRx = ikR.thighRx; shinRRx = ikR.shinRx;
    pose.action = 'idle';
  } else {
    // Iconic 24° ultra-low stealth sprint: left arm swings ±16°, right dagger arm stays steady ∓5° (orig ww/jU @1218100, 1220602)
    const u = Math.cos(stride * TAU);
    armL = [(-34 + u * 16) * DEG, 0, -18 * DEG];
    foreL = [-30 * DEG, 0, 0];
    wepL = [10 * DEG, 0, 0];
    armR = [(10 - u * 5) * DEG, 0, 16 * DEG];
    foreR = [-90 * DEG, -30 * DEG, 0];
    wepR = [10 * DEG, 0, 0];
    pose.action = 'run';
  }

  if (skill === 'ult') {
    // ---- Ultimate: Dukang Map Scroll Unroll (0.07..0.30 unroll, 0.55..0.77 roll back) + Self-Spin -120° (orig WU u / jU cast_ult) ----
    pose.action = 'ult';
    const show = smooth(0, 0.28, sp) * (1 - smooth(0.50, 0.72, sp));
    const crouch = smooth(0.50, 0.75, sp);
    hipOffY = lerp(-0.10, -0.34, crouch);
    hipOffZ = lerp(0, 0.04, show);
    hipsR = [lerp(6, 24, crouch) * DEG, lerp(-10, 0, crouch) * DEG, 0];
    torsoR = [lerp(4, 24, crouch) * DEG, lerp(-6, 0, crouch) * DEG, 0];
    headR = [lerp(6, 10, crouch) * DEG, lerp(6, 0, crouch) * DEG, 0];
    armL = [lerp(-80, -30, crouch) * DEG, 0, lerp(-10, -50, crouch) * DEG];
    foreL = [lerp(-10, -100, crouch) * DEG, lerp(0, 30, crouch) * DEG, 0];
    wepL = [0, 0, 0];
    armR = [lerp(-60, -30, crouch) * DEG, 0, lerp(20, 50, crouch) * DEG];
    foreR = [lerp(-60, -100, crouch) * DEG, lerp(-20, -30, crouch) * DEG, 0];
    wepR = [lerp(-40, 0, crouch) * DEG, 0, 0];
    const ikL = solveLegIK2D(hipY, kneeY, 0.14, 0, hipOffY);
    const ikR = solveLegIK2D(hipY, kneeY, -0.14, 0, hipOffY);
    thighLRx = ikL.thighRx; shinLRx = ikL.shinRx; thighRRx = ikR.thighRx; shinRRx = ikR.shinRx;
    rootSpinY = -ramp01(sp, 0.50, 1.0) * 120 * DEG;
    furlScale = Math.min(ramp01(sp, 0.03, 0.09), 1 - ramp01(sp, 0.76, 0.82));
    const h = Math.min(ramp01(sp, 0.07, 0.30), 1 - ramp01(sp, 0.55, 0.77));
    furlUnroll = h * (2 - h);
  } else if (skill === 's1') {
    // ---- Skill 1 / Dash: Ground-Skimming Dart Thrust (orig WU x @1218192) ----
    pose.action = 's1';
    hipOffY = -0.26;
    hipOffZ = 0.12;
    hipsR = [48 * DEG, -24 * DEG, 0];
    torsoR = [16 * DEG, 20 * DEG, 0];
    headR = [-52 * DEG, 6 * DEG, 0];
    armR = [-110 * DEG, -20 * DEG, 16 * DEG];
    foreR = [-10 * DEG, 0, 0];
    wepR = [-150 * DEG, 0, 0];
    armL = [70 * DEG, 0, -30 * DEG];
    foreL = [-10 * DEG, 0, 0];
    wepL = [30 * DEG, 0, 0];
    const ikL = solveLegIK2D(hipY, kneeY, 0.34, 0.02, hipOffY);
    thighLRx = ikL.thighRx; shinLRx = ikL.shinRx;
    thighRRx = 38 * DEG; shinRRx = 68 * DEG;
  } else if (skill === 's2') {
    // ---- Skill 2: Spread-Arm Triple-Dagger Fan Throw (orig WU f @1218192) ----
    pose.action = 's2';
    const w = sp < 0.30 ? smooth(0, 0.30, sp) : 1 - smooth(0.30, 0.48, sp);
    const thr = sp < 0.28 ? 0 : smooth(0.28, 0.52, sp);
    hipOffY = lerp(-0.10, -0.16, thr);
    hipOffZ = lerp(0, 0.10, thr);
    hipsR = [lerp(8, 12, thr) * DEG, (-26 * w + 24 * thr) * DEG, 0];
    torsoR = [lerp(4, 8, thr) * DEG, (-30 * w + 30 * thr) * DEG, 0];
    headR = [lerp(-8, -10, thr) * DEG, (40 * w - 40 * thr) * DEG, 0];
    armL = [(40 * w - 84 * thr) * DEG, (30 * w + 50 * thr) * DEG, (-30 * w - 40 * thr) * DEG];
    foreL = [(-90 * w - 6 * thr) * DEG, 0, 0];
    wepL = [(30 * w - 30 * thr) * DEG, 0, 0];
    armR = [lerp(-6, 20, thr) * DEG, 0, lerp(18, 40, thr) * DEG];
    foreR = [lerp(-70, -80, thr) * DEG, -30 * DEG, 0];
    const ikL = solveLegIK2D(hipY, kneeY, lerp(0.16, 0.28, thr), 0, hipOffY);
    const ikR = solveLegIK2D(hipY, kneeY, -0.16, 0, hipOffY);
    thighLRx = ikL.thighRx; shinLRx = ikL.shinRx; thighRRx = ikR.thighRx; shinRRx = ikR.shinRx;
  } else if (phase >= 0) {
    // ---- Two-Stage Normal Attack Combo: atkA (right reverse-grip slash) / atkB (left offhand reverse cut) ----
    pose.action = 'attack';
    const a = phase < 0.22 ? (phase / 0.22) * 0.28 : phase < 0.38 ? 0.28 : 0.28 + 0.72 * (phase - 0.38) / 0.62;
    const kind = st.atkKind || ((st.atkVariant ?? 0) % 2 === 1 ? 'atkB' : 'atkA');
    const k = (p0, p1, v0, v1) => lerp(v0, v1, smooth(p0, p1, a));

    if (kind === 'atkB') {
      // atkB: Left offhand dagger reverse cut (armL 30° -> -84°, propL -> -176°, chest +24° -> -30°; orig WU r)
      const lunge = smooth(0.24, 0.48, a) * (1 - smooth(0.58, 1.0, a));
      hipOffY = -0.10 - 0.08 * lunge;
      hipOffZ = 0.16 * lunge;
      hipsR = [
        (a < 0.26 ? k(0, 0.26, 6, 8) : a < 0.50 ? k(0.26, 0.50, 8, 16) : k(0.50, 1, 16, 6)) * DEG,
        (a < 0.26 ? k(0, 0.26, -20, 14) : a < 0.50 ? k(0.26, 0.50, 14, -40) : k(0.50, 1, -40, -20)) * DEG, 0,
      ];
      torsoR = [
        (a < 0.26 ? 4 : a < 0.50 ? k(0.26, 0.50, 4, 10) : k(0.50, 1, 10, 4)) * DEG,
        (a < 0.26 ? k(0, 0.26, 10, 24) : a < 0.50 ? k(0.26, 0.50, 24, -30) : k(0.50, 1, -30, 10)) * DEG, 0,
      ];
      headR = [-12 * DEG, (a < 0.26 ? -30 : 64 * lunge) * DEG, 0];
      armL = [
        (a < 0.26 ? k(0, 0.26, -14, 30) : a < 0.50 ? k(0.26, 0.50, 30, -84) : k(0.50, 1, -84, -14)) * DEG,
        (a < 0.26 ? 0 : a < 0.50 ? k(0.26, 0.50, 0, 24) : k(0.50, 1, 24, 0)) * DEG,
        (a < 0.26 ? k(0, 0.26, -14, -40) : a < 0.50 ? k(0.26, 0.50, -40, -10) : k(0.50, 1, -10, -14)) * DEG,
      ];
      foreL = [(a < 0.26 ? k(0, 0.26, -40, -110) : a < 0.50 ? k(0.26, 0.50, -110, -8) : k(0.50, 1, -8, -40)) * DEG, 0, 0];
      wepL = [(a < 0.26 ? k(0, 0.26, 10, -60) : a < 0.50 ? k(0.26, 0.50, -60, -176) : k(0.50, 1, -176, 10)) * DEG, 0, 0];
      armR = [lerp(-6, 30, lunge) * DEG, 0, lerp(18, 40, lunge) * DEG];
      const ikL = solveLegIK2D(hipY, kneeY, lerp(0.16, 0.34, lunge), 0, hipOffY);
      const ikR = solveLegIK2D(hipY, kneeY, -0.16, 0, hipOffY);
      thighLRx = ikL.thighRx; shinLRx = ikL.shinRx; thighRRx = ikR.thighRx; shinRRx = ikR.shinRx;
    } else {
      // atkA: Right-hand reverse-grip horizontal slash (armR 10° -> -74°, chest -14° -> +30°; orig WU i)
      const lunge = smooth(0.24, 0.48, a) * (1 - smooth(0.58, 1.0, a));
      hipOffY = -0.10 - 0.07 * lunge;
      hipOffZ = 0.14 * lunge;
      hipsR = [
        (a < 0.26 ? k(0, 0.26, 6, 8) : a < 0.50 ? k(0.26, 0.50, 8, 14) : k(0.50, 1, 14, 6)) * DEG,
        (a < 0.26 ? k(0, 0.26, -20, -40) : a < 0.50 ? k(0.26, 0.50, -40, 16) : k(0.50, 1, 16, -20)) * DEG, 0,
      ];
      torsoR = [
        (a < 0.26 ? 4 : a < 0.50 ? k(0.26, 0.50, 4, 10) : k(0.50, 1, 10, 4)) * DEG,
        (a < 0.26 ? k(0, 0.26, 10, -14) : a < 0.50 ? k(0.26, 0.50, -14, 30) : k(0.50, 1, 30, 10)) * DEG, 0,
      ];
      headR = [-12 * DEG, (a < 0.26 ? 46 : -40 * lunge) * DEG, 0];
      armR = [
        (a < 0.26 ? k(0, 0.26, -6, 10) : a < 0.50 ? k(0.26, 0.50, 10, -74) : k(0.50, 1, -74, -6)) * DEG,
        (a < 0.26 ? 0 : a < 0.50 ? k(0.26, 0.50, 0, -60) : k(0.50, 1, -60, 0)) * DEG,
        (a < 0.26 ? k(0, 0.26, 18, 80) : a < 0.50 ? k(0.26, 0.50, 80, 20) : k(0.50, 1, 20, 18)) * DEG,
      ];
      foreR = [(a < 0.26 ? k(0, 0.26, -70, -100) : a < 0.50 ? k(0.26, 0.50, -100, -40) : k(0.50, 1, -40, -70)) * DEG, -20 * DEG, 0];
      wepR = [(a < 0.26 ? 0 : a < 0.50 ? k(0.26, 0.50, 0, -30) : k(0.50, 1, -30, 6)) * DEG, (a < 0.26 ? 40 : -40 * lunge) * DEG, 0];
      armL = [lerp(-14, 20, lunge) * DEG, 0, lerp(-14, -36, lunge) * DEG];
      const ikL = solveLegIK2D(hipY, kneeY, lerp(0.16, 0.34, lunge), 0, hipOffY);
      const ikR = solveLegIK2D(hipY, kneeY, -0.16, 0, hipOffY);
      thighLRx = ikL.thighRx; shinLRx = ikL.shinRx; thighRRx = ikR.thighRx; shinRRx = ikR.shinRx;
    }
  }

  if (phase >= 0 || skill) {
    // WU combat keys use +X for the left shoulder. The arms already use -X.
    hipsR[1] *= -1;
    torsoR[1] *= -1;
    headR[1] *= -1;
    if (skill === 's2') {
      // The thrown offhand blade points along local -Z.
      wepL = aimWrist(hipsR, torsoR, armL, foreL, wepL, M.rotX(Math.PI),
        smooth(0.30, 0.52, sp));
    }
  }

  pose.furlScale = furlScale;
  pose.furlUnroll = furlUnroll;
  pose.rootSpinY = rootSpinY;
  pose.hipsOffset = [hipOffX, hipOffY, hipOffZ];
  J.hips = hipsR; J.torso = torsoR; J.head = headR;
  J.thighL = [thighLRx, 0, 0]; J.shinL = [shinLRx, 0, 0];
  J.thighR = [thighRRx, 0, 0]; J.shinR = [shinRRx, 0, 0];
  J.armL = armL; J.foreL = foreL; J.weaponL = wepL;
  J.armR = armR; J.foreR = foreR; J.weaponR = wepR;
  return pose;
}

// ---- Li Guang (marksman, orig fengling LU/PU @1173276, 1174718) bespoke full-draw bow, limb bend, string vibration, IK draw & 360° backflip pose overlay ----
function applyMarksmanPose(pose, spec, st, t, move, stride, br, base) {
  const J = pose.joints;
  const hipY = spec.hipY, kneeY = spec.kneeY;
  const B = MARKSMAN_BOW_SPEC;
  const skill = st.skill || (st.action === 's1' || st.action === 's2' || st.action === 'ult' ? st.action : null);
  const sp = clamp(st.skillProg ?? st.p ?? 0.5, 0, 1);
  const phase = st.atk ?? -1;

  // Ready frontier archer stance (orig LU stance)
  let hipOffX = base.hipOffX;
  let hipOffY = lerp(-0.02 + base.hipOffY, base.hipOffY, move);
  let hipOffZ = 0;
  let hipsR = [base.hipsRx, lerp(22 * DEG, base.hipsRy, move), lerp(2 * DEG - Math.sin(t * 0.8) * 1.2 * DEG, 0, move)];
  let torsoR = [base.torsoRx - 2 * DEG * (1 - move), lerp(-8 * DEG, base.torsoRy, move), -(1 - move) * DEG];
  let headR = [base.headRx - 2 * DEG * (1 - move), lerp(-18 * DEG + base.headRy, base.headRy, move), 0];
  let thighLRx = base.thighLRx, shinLRx = base.shinLRx, thighRRx = base.thighRRx, shinRRx = base.shinRRx;

  let armL = [-6 * DEG, 0, -22 * DEG], foreL = [-30 * DEG, 0, 0], wepL = [(-50 + Math.sin(t * 1.1) * 2) * DEG, 0, 30 * DEG];
  let armR = [22 * DEG, 0, 14 * DEG], foreR = [-24 * DEG, 0, 0], wepR = [0, 0, 0];
  let bowDraw = 0, bowBendDeg = 0, arrowScale = 0, rootFlipX = 0, flipOffZ = 0;

  if (move <= 0.005) {
    const ikL = solveLegIK2D(hipY, kneeY, 0.12, 0, hipOffY);
    const ikR = solveLegIK2D(hipY, kneeY, -0.10, 0, hipOffY);
    thighLRx = ikL.thighRx; shinLRx = ikL.shinRx; thighRRx = ikR.thighRx; shinRRx = ikR.shinRx;
    pose.action = 'idle';
  } else {
    // Brisk stride (orig mw/PU move): left bow-arm steady ±6°, right arm wide swing ∓34° & elbow ∓14°
    const c = Math.cos(stride * TAU);
    armL = [(-20 + c * 6) * DEG, 0, -14 * DEG];
    foreL = [-50 * DEG, 0, 0];
    wepL = [(-30 + c * 3) * DEG, 0, -20 * DEG];
    armR = [(0 - c * 34) * DEG, 0, 12 * DEG];
    foreR = [(-70 - c * 14) * DEG, 0, 0];
    pose.action = 'run';
  }

  // Helper: full-draw archery evaluator (orig PU r @1174718)
  const applyDrawShot = (p, releaseAt, maxDraw, aimMode) => {
    const m = ramp01(p, 0, releaseAt * 0.42);
    const x = ramp01(p, Math.min(0.90, releaseAt + 0.30), 1.0);
    const env = m * m * (3 - 2 * m) * (1 - x * x * (3 - 2 * x));
    const drawing = p < releaseAt;
    if (drawing) {
      const u = ramp01(p, releaseAt * 0.30, releaseAt * 0.95);
      bowDraw = maxDraw * (1 - (1 - u) * (1 - u));
      arrowScale = p > releaseAt * 0.20 ? Math.min(1, ramp01(p, releaseAt * 0.20, releaseAt * 0.30) * 1.2) : 0;
    } else {
      const u = (p - releaseAt) / 0.12;
      bowDraw = u < 1 ? -0.035 * Math.sin(u * Math.PI * 2.5) * (1 - u) : 0; // exact sin(2.5πt) damped string twang!
      arrowScale = 0;
    }
    bowBendDeg = (bowDraw / 0.50) * 16; // ±17.3° at 0.54, ±18.6° at 0.58, ±19.8° at 0.62!

    // The bow arm extends along -X. Mirror the pelvis, spine/chest and neck/head
    // together so that the arrow points along model +Z at full draw.
    const aimHipY = aimMode === 'low' ? -0.18 : aimMode === 'up' ? -0.12 : -0.08;
    const aimArmZ = aimMode === 'up' ? -104 * DEG : -88 * DEG;
    const aimHeadRx = aimMode === 'up' ? -34 * DEG : 0;
    const aimTorsoRz = aimMode === 'up' ? -32 * DEG : 0;
    const footLz = aimMode === 'low' ? 0.38 : 0.30;
    const footRz = aimMode === 'low' ? -0.32 : -0.26;

    hipOffY = lerp(hipOffY, aimHipY, env);
    hipOffZ = lerp(0, aimMode === 'up' ? -0.04 : aimMode === 'low' ? -0.02 : 0, env);
    hipsR = [lerp(hipsR[0], 0, env), lerp(hipsR[1], 48 * DEG, env), lerp(hipsR[2], 0, env)];
    torsoR = [lerp(torsoR[0], (aimMode === 'low' ? 2 : -2) * DEG, env), lerp(torsoR[1], 38 * DEG, env), lerp(torsoR[2], aimTorsoRz, env)];
    headR = [lerp(headR[0], aimHeadRx, env), lerp(headR[1], -80 * DEG, env), aimMode === 'up' ? 8 * DEG * env : 0];
    armL = [lerp(armL[0], 0, env), lerp(armL[1], -6 * DEG, env), lerp(armL[2], aimArmZ, env)];
    foreL = [lerp(foreL[0], 0, env), 0, 0];
    wepL = [lerp(wepL[0], 0, env), lerp(wepL[1], -90 * DEG, env), lerp(wepL[2], 0, env)];

    // s1 heavy shot post-release recoil (propL -10°, armL +6°)
    if (aimMode === 'low' && p > releaseAt) {
      const rec = Math.sin(ramp01(p, releaseAt, releaseAt + 0.22) * Math.PI);
      wepL[2] += rec * 10 * DEG;
      armL[1] -= rec * 6 * DEG;
    }

    const ikL = solveLegIK2D(hipY, kneeY, lerp(0.12, footLz, env), 0, hipOffY);
    const ikR = solveLegIK2D(hipY, kneeY, lerp(-0.10, footRz, env), 0, hipOffY);
    thighLRx = ikL.thighRx; shinLRx = ikL.shinRx; thighRRx = ikR.thighRx; shinRRx = ikR.shinRx;

    // Right-hand 2-bone IK locking jade thumb ring onto pulled bowstring nock (orig P0 @1174718)
    if (env > 0.02) {
      const pL = [-spec.shoulderX, spec.shoulderY, 0];
      const pFL = [-spec.shoulderX, spec.elbowY, 0];
      const pWL = [-spec.shoulderX, spec.handY, 0.04];
      const mArmL = M.pivot(pL, Q.toMat4(Q.fromEuler(armL[0], armL[1], armL[2])));
      const mForeL = M.pivot(pFL, Q.toMat4(Q.fromEuler(foreL[0], foreL[1], foreL[2])));
      const mWepL = M.pivot(pWL, Q.toMat4(Q.fromEuler(wepL[0], wepL[1], wepL[2])));
      const mBow = M.mul(M.mul(mArmL, mForeL), mWepL);
      const releaseFollow = drawing ? 0 : (0.14 + 0.24 * ramp01(p, releaseAt, releaseAt + 0.16)) * env;
      const nockLocal = [-spec.shoulderX, spec.handY + B.string + bowDraw + releaseFollow, 0.04];
      const nockTorso = M.project(mBow, nockLocal[0], nockLocal[1], nockLocal[2]);
      const ik = solveRightArmIK(spec, nockTorso);
      const blendIK = drawing ? ramp01(p, releaseAt * 0.08, releaseAt * 0.30) : env;
      armR = [lerp(armR[0], ik.armR[0], blendIK), lerp(armR[1], ik.armR[1], blendIK), lerp(armR[2], ik.armR[2], blendIK)];
      foreR = [lerp(foreR[0], ik.foreR[0], blendIK), 0, 0];
    }
  };

  if (skill === 's2') {
    // ---- Skill 2 / Dash: Full 360° Mid-Air Tucked Backflip (orig LU tuck + PU cast_s2: root rotX 360*p, r=0.7 flip arc) ----
    pose.action = 's2';
    const u = sp * TAU, rFlip = 0.70;
    hipOffY = -0.16;
    hipsR = [34 * DEG, 0, 0];
    torsoR = [38 * DEG, 0, 0];
    headR = [24 * DEG, 0, 0];
    thighLRx = -66 * DEG; shinLRx = 96 * DEG;
    thighRRx = -54 * DEG; shinRRx = 104 * DEG;
    armL = [-40 * DEG, 0, -30 * DEG]; foreL = [-70 * DEG, 0, 0]; wepL = [-20 * DEG, 0, -30 * DEG];
    armR = [-34 * DEG, 0, 26 * DEG]; foreR = [-90 * DEG, 0, 0];
    rootFlipX = 360 * sp * DEG;
    pose.liftY = rFlip * (1 - Math.cos(u)) + 0.15 * Math.sin(sp * Math.PI);
    flipOffZ = -rFlip * Math.sin(u);
  } else if (skill === 's1') {
    // ---- Skill 1: Low Heavy Piercing Arrow (full draw 0.62 + recoil propL -10°; orig PU cast_s1) ----
    pose.action = 's1';
    applyDrawShot(sp, 0.40, 0.62, 'low');
  } else if (skill === 'ult') {
    // ---- Ultimate: Skyward Arrow-Rain Volley (armL 104°, head -24°, draw 0.58; orig PU cast_ult) ----
    pose.action = 'ult';
    applyDrawShot(sp, 0.40, 0.58, 'up');
  } else if (phase >= 0) {
    // ---- Normal Attack: Full-Draw Archery Shot (draw 0.54, bend ±17.3°, IK draw, string twang; orig PU attack) ----
    pose.action = 'attack';
    const a = phase < 0.24 ? (phase / 0.24) * 0.30 : phase < 0.40 ? 0.30 : 0.30 + 0.70 * (phase - 0.40) / 0.60;
    applyDrawShot(a, 0.35, 0.54, 'aim');
  } else if (st.action === 'channel' || st.channel) {
    // GAP-506: orig fB @1348101 fengling portrait channel pose (poised bow-ready draw)
    pose.action = 'channel';
    applyDrawShot(0.24, 0.35, 0.36, 'aim');
    pose.bowScale = 1;
  } else if (move <= 0.005) {
    // 原版 LU @1173179：闲置左臂下垂。左肩在 -X，故外展用负 Z；弓长轴实际为 Z。
    armL = [-6 * DEG, 0, -12 * DEG];
    foreL = [-10 * DEG, 0, 0];
    wepL = aimWrist(hipsR, torsoR, armL, foreL, wepL,
      M.chain(M.rotZ((-8 + br * 1.2) * DEG), M.rotX(-Math.PI / 2)), 1);
    // 本地几何适配：两梢长 2*(0.86+0.125)，全长竖持会高过肩或穿地；仅收弓显示比例 0.60。
    pose.bowScale = 0.60;
  }

  pose.bowDraw = bowDraw;
  pose.bowBendDeg = bowBendDeg;
  pose.arrowScale = arrowScale;
  pose.rootFlipX = rootFlipX;
  pose.flipOffZ = flipOffZ;
  pose.hipsOffset = [hipOffX, hipOffY, hipOffZ];
  J.hips = hipsR; J.torso = torsoR; J.head = headR;
  J.thighL = [thighLRx, 0, 0]; J.shinL = [shinLRx, 0, 0];
  J.thighR = [thighRRx, 0, 0]; J.shinR = [shinRRx, 0, 0];
  J.armL = armL; J.foreL = foreL; J.weaponL = wepL;
  J.armR = armR; J.foreR = foreR; J.weaponR = wepR;
  return pose;
}

/** Universal 16-joint hero pose evaluator: breathing idle, knee-bend gait, attack, stunned, airborne, 1.2s death, plus r22 bespoke hero poses. */
export function evaluateHeroPose(model, st) {
  const pose = emptyPose();
  const J = pose.joints;
  const spec = model.spec || HERO_SPECS[model.id] || HERO_SPECS.fighter;
  const style = model.style || {};
  const heroId = model.id || 'fighter';
  const g = HERO_GAIT[heroId] || GAIT_DEFAULTS;
  const t = st.t || 0;
  const move = clamp(st.move || 0, 0, 1);
  const stride = ((st.stride ?? ((st.walk || 0) / TAU)) % 1 + 1) % 1;
  const hipY = spec.hipY, kneeY = spec.kneeY;

  // Cape chain angles (if pre-stepped in st.capeAngles, otherwise gentle default)
  const ca = st.capeAngles || { cape0: [0.08 + move * 0.2, 0, 0], cape1: [0.08 + move * 0.25, 0, 0], cape2: [0.06 + move * 0.2, 0, 0] };
  J.cape0 = [...ca.cape0]; J.cape1 = [...ca.cape1]; J.cape2 = [...ca.cape2];

  // ---- 1. 1.2s 3-stage kneel-to-lie-flat death animation (original @1119750) ----
  if (st.dead > 0 || st.action === 'dead') {
    pose.action = 'dead';
    const p = clamp((st.dead || 0) / DEATH_DURATION, 0, 1);
    const s1 = smooth(0.0, 0.40, p);  // kneel drop
    const s2 = smooth(0.40, 0.78, p); // collapse back to flat
    const s3 = smooth(0.78, 1.0, p);  // settle on ground
    const kneelDrop = -(hipY - kneeY * 0.84);
    const lieDrop = -(hipY - 0.17);
    pose.hipsOffset[1] = lerp(lerp(0, kneelDrop, s1), lieDrop, s2);
    J.hips[0] = lerp(0, -84 * DEG, s2);
    J.torso[0] = lerp(lerp(0, 26 * DEG, s1), 4 * DEG, s2);
    J.head[0] = lerp(lerp(0, 22 * DEG, s1), -6 * DEG, s2);
    J.head[1] = 18 * DEG * s3;
    J.head[2] = 10 * DEG * s3;
    J.thighL[0] = lerp(lerp(0, -18 * DEG, s1), 12 * DEG, s2);
    J.thighR[0] = lerp(lerp(0, -16 * DEG, s1), 16 * DEG, s2);
    J.shinL[0] = lerp(lerp(0, 108 * DEG, s1), 36 * DEG, s2);
    J.shinR[0] = lerp(lerp(0, 104 * DEG, s1), 22 * DEG, s2);
    J.armL[0] = lerp(lerp(0, 12 * DEG, s1), -10 * DEG, s2);
    J.armR[0] = lerp(lerp(0, 16 * DEG, s1), -6 * DEG, s2);
    J.armL[2] = -42 * DEG * s2;
    J.armR[2] = 48 * DEG * s2;
    J.foreL[0] = lerp(-24 * DEG, -15 * DEG, s3);
    J.foreR[0] = lerp(-28 * DEG, -14 * DEG, s3);
    J.cape0[0] = lerp(0.08, -0.15, s2); J.cape1[0] = 0.04; J.cape2[0] = 0.02;
    return pose;
  }

  // ---- 2. Airborne knockup pose (-24 deg lean-back + flung limbs + 2.2m parabola @1341440) ----
  if ((st.airborne || 0) > 0 || st.action === 'airborne') {
    pose.action = 'airborne';
    const prog = clamp(st.airborneProg ?? 0.5, 0, 1);
    pose.liftY = 4 * AIRBORNE_PEAK_Y * prog * (1 - prog);
    const flail = Math.sin(t * 11);
    J.hips[0] = -10 * DEG;
    J.torso[0] = -24 * DEG;
    J.head[0] = -14 * DEG;
    J.armL[0] = -36 * DEG + flail * 10 * DEG;
    J.armR[0] = -32 * DEG - flail * 10 * DEG;
    J.armL[2] = -58 * DEG;
    J.armR[2] = 58 * DEG;
    J.foreL[0] = -28 * DEG;
    J.foreR[0] = -26 * DEG;
    J.thighL[0] = -28 * DEG + flail * 8 * DEG;
    J.thighR[0] = 18 * DEG - flail * 8 * DEG;
    J.shinL[0] = 46 * DEG;
    J.shinR[0] = 32 * DEG;
    J.cape0[0] = 0.50; J.cape1[0] = 0.45; J.cape2[0] = 0.40;
    return pose;
  }

  // ---- 3. Stunned crouch (12% leg drop) + hunched back + 5.2 rad/s dizzy sway (Wh/jh @1119247) ----
  if (st.stunned || st.action === 'stunned') {
    pose.action = 'stunned';
    const crouchY = -0.12 * hipY;
    const swX = Math.sin(t * 5.2), swZ = Math.cos(t * 5.2);
    pose.hipsOffset[1] = crouchY;
    J.hips[0] = swX * 4 * DEG;
    J.hips[2] = swZ * 5 * DEG;
    J.torso[0] = 22 * DEG + swX * 3 * DEG;
    J.torso[2] = swZ * 3 * DEG;
    J.head[0] = 12 * DEG + Math.sin(t * 5.2 + 0.7) * 6 * DEG;
    J.head[2] = Math.cos(t * 5.2 + 0.7) * 8 * DEG;
    const ikL = solveLegIK2D(hipY, kneeY, 0.04, 0, crouchY);
    const ikR = solveLegIK2D(hipY, kneeY, -0.04, 0, crouchY);
    J.thighL[0] = ikL.thighRx; J.shinL[0] = ikL.shinRx;
    J.thighR[0] = ikR.thighRx; J.shinR[0] = ikR.shinRx;
    J.armL[0] = -18 * DEG + swX * 6 * DEG; J.armL[2] = -14 * DEG;
    J.armR[0] = -14 * DEG - swX * 6 * DEG; J.armR[2] = 14 * DEG;
    J.foreL[0] = -52 * DEG; J.foreR[0] = -48 * DEG;
    return pose;
  }

  // ---- 4. Breathing Idle (Yo @1120702: 2.1 rad/s chest ±1.4°, spine ±0.6°, hip ±0.006, head ∓0.8° + 0.7 rad/s ±3°, arms ±1.2°) ----
  const bFreq = heroId === 'tank' ? 2.1 * 0.75 : 2.1;
  const bAmp = heroId === 'tank' ? 1.5 : heroId === 'assassin' ? 0.75 : 1.0;
  const br = Math.sin(t * bFreq);
  // 原版 WU @1218192 / ww @1218116：非战斗使用 WU 髋高作为唯一 gait 起点；保留战斗锚点。
  const assassinLocomotion = heroId === 'assassin' && (st.atk ?? -1) < 0 && !st.skill &&
    !['s1', 's2', 'ult'].includes(st.action);
  const idleHipY = assassinLocomotion ? -0.10 + Math.sin(t * 2.1 * 0.9) * 0.6 * 0.006
    : br * 0.006 * bAmp - (heroId === 'assassin' ? 0.04 : 0);
  const idleSpineRx = br * 0.6 * DEG * bAmp;
  const idleChestRx = br * 1.4 * DEG * bAmp + (heroId === 'assassin' && !assassinLocomotion ? 6 * DEG : 0);
  const idleHeadRx = -br * 0.8 * DEG * bAmp;
  const idleHeadRy = Math.sin(t * 0.7) * 3.0 * DEG;
  const idleArmAbd = br * 1.2 * DEG * bAmp;
  const idleElb = -(style.elbowBase ?? 0.35);

  let hipOffX = 0, hipOffY = idleHipY;
  let hipsRx = idleSpineRx, hipsRy = 0;
  let torsoRx = idleChestRx, torsoRy = 0;
  let headRx = idleHeadRx, headRy = idleHeadRy;
  let thighLRx = 0, shinLRx = 0, thighRRx = 0, shinRRx = 0;
  if (heroId === 'assassin') {
    const ik = solveLegIK2D(hipY, kneeY, 0, 0, idleHipY);
    thighLRx = thighRRx = ik.thighRx; shinLRx = shinRRx = ik.shinRx;
  }
  let armLRx = style.armLBase ?? 0, armRRx = style.armBase ?? 0;
  let armLRz = -idleArmAbd - 0.05, armRRz = idleArmAbd + 0.05;
  let foreLRx = idleElb, foreRRx = idleElb;
  let wepLRx = 0, wepRRx = 0;

  // ---- 5. Distance-Driven Knee-Bend Gait (Rm/Mf @1118162, 1118607) ----
  if (move > 0.005) {
    const legTarget = (u) => {
      const zAmp = Math.min(0.36, g.stride * 0.115);
      if (u < g.stance) {
        const s = u / g.stance;
        return { z: lerp(zAmp, -zAmp, s), y: 0 };
      }
      const s = (u - g.stance) / (1 - g.stance);
      return { z: -Math.cos(s * Math.PI) * zAmp, y: g.lift * Math.sin(s * Math.PI) };
    };
    const runHipY = -g.drop + g.bob * Math.cos(stride * 2 * TAU);
    const runSway = g.sway * Math.sin(stride * TAU);
    const fL = legTarget(stride), fR = legTarget((stride + 0.5) % 1);
    const ikL = solveLegIK2D(hipY, kneeY, fL.z, fL.y, runHipY);
    const ikR = solveLegIK2D(hipY, kneeY, fR.z, fR.y, runHipY);
    const sw = Math.sin(stride * TAU);

    hipOffX = lerp(0, runSway, move);
    hipOffY = lerp(idleHipY, runHipY, move);
    hipsRx = lerp(idleSpineRx, g.lean * 0.35, move);
    hipsRy = lerp(0, g.twist * 0.4 * sw, move);
    torsoRx = lerp(idleChestRx, g.lean * 0.65, move);
    torsoRy = lerp(0, -g.twist * sw, move);
    headRx = lerp(idleHeadRx, -g.lean * 0.55 + Math.sin(stride * 2 * TAU) * 2 * DEG, move);
    headRy = lerp(idleHeadRy, g.twist * 0.5 * sw, move);
    thighLRx = lerp(thighLRx, ikL.thighRx, move);
    shinLRx = lerp(shinLRx, ikL.shinRx, move);
    thighRRx = lerp(thighRRx, ikR.thighRx, move);
    shinRRx = lerp(shinRRx, ikR.shinRx, move);

    const armLMult = g.armLScale ?? 1.0;
    const runArmL = (style.armLBase ?? 0) - sw * g.arm * armLMult;
    const runArmR = (style.armBase ?? 0) + sw * g.arm;
    armLRx = lerp(armLRx, runArmL, move);
    armRRx = lerp(armRRx, runArmR, move);
    foreLRx = lerp(foreLRx, -(g.elbow * (0.65 + 0.35 * Math.max(0, -sw))), move);
    foreRRx = lerp(foreRRx, -(g.elbow * (0.65 + 0.35 * Math.max(0, sw))), move);
    if (style.twoHanded) { armLRx = armRRx; foreLRx = foreRRx; }
  }

  // ---- 5b. Bespoke Hero Pose Overlays (r22: Fan Kuai tank + Wang Zhaojun mage; r23: Jing Ke assassin + Li Guang marksman) ----
  if (heroId === 'tank') {
    return applyTankPose(pose, spec, st, t, move, stride, br, {
      hipOffX, hipOffY, hipsRx, hipsRy, torsoRx, torsoRy, headRx, headRy,
      thighLRx, shinLRx, thighRRx, shinRRx,
    });
  }
  if (heroId === 'fighter') {
    return applyFighterPose(pose, spec, st, t, move, stride, br, {
      hipOffX, hipOffY, hipsRx, hipsRy, torsoRx, torsoRy, headRx, headRy,
      thighLRx, shinLRx, thighRRx, shinRRx,
    });
  }
  if (heroId === 'mage') {
    return applyMagePose(pose, spec, st, t, move, stride, br, {
      hipOffX, hipOffY, hipsRx, hipsRy, torsoRx, torsoRy, headRx, headRy,
      thighLRx, shinLRx, thighRRx, shinRRx,
    });
  }
  if (heroId === 'assassin') {
    return applyAssassinPose(pose, spec, st, t, move, stride, br, {
      hipOffX, hipOffY, hipsRy, torsoRy, headRy,
      thighLRx, shinLRx, thighRRx, shinRRx,
    });
  }
  if (heroId === 'marksman') {
    return applyMarksmanPose(pose, spec, st, t, move, stride, br, {
      hipOffX, hipOffY, hipsRx, hipsRy, torsoRx, torsoRy, headRx, headRy,
      thighLRx, shinLRx, thighRRx, shinRRx,
    });
  }

  // ---- 6. Attack Overlay on 16-Joint Skeleton (windup hold + fast release + bent elbows + wrist flick) ----
  const phase = st.atk ?? -1;
  if (phase >= 0) {
    pose.action = 'attack';
    const a = style.hero ? (phase < .24 ? phase / .24 * .30 : phase < .43 ? .30 : .30 + .70 * (phase - .43) / .57) : phase;
    const k = (p0, p1, v0, v1) => lerp(v0, v1, smooth(p0, p1, a));
    torsoRx += -.10 * smooth(0, .25, phase) + .34 * smooth(.43, .56, phase) - .36 * smooth(.56, .73, phase) + .12 * smooth(.73, 1, phase);
    if (style.attack === 'swing') {
      armRRx = a < .32 ? k(0, .32, armRRx, -2.55) : a < .62 ? k(.32, .62, -2.55, -.25) : k(.62, 1, -.25, armRRx);
      foreRRx = a < .32 ? k(0, .32, foreRRx, -0.95) : a < .62 ? k(.32, .62, -0.95, -0.22) : k(.62, 1, -0.22, foreRRx);
      wepRRx = a < .32 ? k(0, .32, 0, -0.35) : a < .62 ? k(.32, .62, -0.35, 0.45) : k(.62, 1, 0.45, 0);
      torsoRy += a < .32 ? k(0, .32, 0, -.38) : a < .62 ? k(.32, .62, -.38, .34) : k(.62, 1, .34, 0);
      if (style.twoHanded) { armLRx = armRRx; foreLRx = foreRRx; }
    } else if (style.attack === 'stab') {
      armRRx = a < .3 ? k(0, .3, armRRx, .35) : a < .55 ? k(.3, .55, .35, -1.48) : k(.55, 1, -1.48, armRRx);
      foreRRx = a < .3 ? k(0, .3, foreRRx, -1.05) : a < .55 ? k(.3, .55, -1.05, -0.18) : k(.55, 1, -0.18, foreRRx);
      if (style.dual) {
        armLRx = a < .5 ? k(.2, .5, armLRx, -1.42) : k(.5, 1, -1.42, armLRx);
        foreLRx = a < .5 ? k(.2, .5, foreLRx, -0.25) : k(.5, 1, -0.25, foreLRx);
      }
      torsoRy += Math.sin(a * Math.PI) * .30;
    } else if (style.attack === 'cast') {
      const up = Math.sin(a * Math.PI);
      armRRx = lerp(armRRx, -2.15, up); foreRRx = lerp(foreRRx, -0.45, up);
      armLRx = lerp(armLRx, -1.05, up * .55); foreLRx = lerp(foreLRx, -0.65, up * .55);
      wepLRx = up * 0.25;
    } else if (style.attack === 'shoot') {
      const draw = smooth(0, .25, a) * (1 - smooth(.8, 1, a));
      armLRx = lerp(armLRx, -1.52, draw); foreLRx = lerp(foreLRx, -0.12, draw);
      armRRx = a < .45 ? k(0, .45, armRRx, -1.45) : k(.45, 1, -.85, armRRx);
      foreRRx = a < .45 ? k(0, .45, foreRRx, -1.25) : k(.45, 1, -0.4, foreRRx);
      torsoRy += -.52 * Math.sin(a * Math.PI);
      headRy += .45 * Math.sin(a * Math.PI);
    }
  } else {
    pose.action = move > 0.12 ? 'run' : 'idle';
  }

  pose.hipsOffset[0] = hipOffX;
  pose.hipsOffset[1] = hipOffY;
  J.hips = [hipsRx, hipsRy, 0];
  J.torso = [torsoRx, torsoRy, 0];
  J.head = [headRx, headRy, 0];
  J.thighL = [thighLRx, 0, 0]; J.shinL = [shinLRx, 0, 0];
  J.thighR = [thighRRx, 0, 0]; J.shinR = [shinRRx, 0, 0];
  J.armL = [armLRx, 0, armLRz]; J.foreL = [foreLRx, 0, 0]; J.weaponL = [wepLRx, 0, 0];
  J.armR = [armRRx, 0, armRRz]; J.foreR = [foreRRx, 0, 0]; J.weaponR = [wepRRx, 0, 0];
  return pose;
}

const HERO_SCALE = 1.12, HERO_HEIGHT = 2.5 * HERO_SCALE, EXTENT = 72, DAIS_R = 5.6, DAIS_H = .28, EDGE = 2.6; // EDGE: the perimeter wall sits this far outside the walkable bound
const HERO_COLOR = Object.fromEntries(HEROES.map(h => [h.id, h.color]));
const pt = p => [p.x, p.y];
function segDist(x, y, a, b) { const dx = b.x - a.x, dy = b.y - a.y, t = clamp(((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1); return Math.hypot(x - a.x - dx * t, y - a.y - dy * t); }
function polyDist(x, y, pts) { let d = Infinity; for (let i = 1; i < pts.length; i++) d = Math.min(d, segDist(x, y, pts[i - 1], pts[i])); return d; }
function inside(x, y, poly) { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) c = !c; } return c; }
function edgeDist(x, y, poly) { let d = Infinity; for (let i = 0; i < poly.length; i++) d = Math.min(d, segDist(x, y, poly[i], poly[(i + 1) % poly.length])); return d; }
const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const RIVER = [{ x: -57, y: -57 }, { x: 0, y: 0 }, { x: 57, y: 57 }];

// Match the painted water and the stone crossings, including the two curved lane ends.
const DECK_HALF = 4.24, LANE_HALF = 3.9;
export function isRiverSurface(x, z) {
  if (polyDist(x, z, RIVER) > (MAP.riverWidth || 10.6) * .43) return false;
  if (Math.abs(x + z) * Math.SQRT1_2 <= DECK_HALF) return false;
  return polyDist(x, z, MAP.lanes.top) > LANE_HALF && polyDist(x, z, MAP.lanes.bot) > LANE_HALF;
}

// Narrow the grout and lower step faces without modifying the shared mesh.
export function softenLaneSteps(source) {
  const steps = source.slice();
  // Blend both ends of the packed steps into the stone / earth transition.
  // Bake into RGB once: leave the shared asset, surface height and normals intact.
  const contact = hex('#807b64');
  for (let i = 0; i < steps.length; i += VERTEX_STRIDE) {
    steps[i + 1] *= .45;
    const row = Math.round(steps[i + 2] / .87);
    steps[i + 2] += (steps[i + 2] - row * .87) * .045;
    const k = .18 * smooth(.4, 1.74, Math.abs(steps[i + 2]));
    for (let j = 0; j < 3; j++) steps[i + 6 + j] = lerp(steps[i + 6 + j], contact[j], k);
  }
  return steps;
}

// Shared cross sections meet at mitred corners. Keep the near bank below the wall.
export function buildOuterTerraces(bound, addChunk) {
  const random = rng(303), sections = [];
  for (let side = 0; side < 4; side++) {
    for (let i = 0; i < 24; i++) {
      const u = (i + (i ? (random() - .5) * .56 : 0)) / 12 - 1;
      const dx = [u, 1, -u, -1][side], dz = [-1, u, 1, -u][side];
      const point = (offset, h) => [(bound + offset) * dx, h, (bound + offset) * dz];
      const h = (.55 + random() * .95) * (dz > .78 ? .37 : 1);
      sections.push([point(1.8, -.06), point(4.1 + random(), h),
        point(5.3 + random() * 1.6, h * .82), point(9 + random() * 2, -.12)]);
    }
  }
  for (let i = 0; i < sections.length; i++) {
    const a = sections[i], b = sections[(i + 1) % sections.length];
    const x = (a[1][0] + b[1][0]) / 2, z = (a[1][2] + b[1][2]) / 2;
    const g = addChunk(x, z, 11);
    g.resetStyle().mat(MAT.rock).color('#676652').quad(a[0], b[0], b[1], a[1]);
    g.color(random() < .5 ? '#556e3f' : '#607844').quad(a[1], b[1], b[2], a[2]);
    g.color('#43583d').quad(a[2], b[2], b[3], a[3]);
    if (i % 6 === 2) addRiverBoulder(g, x, .05, z, 1.15, a[1][1] + .11, random() * TAU, '#66695a', '#84925c', 4);
    g.resetStyle();
  }
}

const WALL_SECTIONS = 5;

// One closed skyline. Every side owns its starting corner, including the
// pier that fills the square between the two perpendicular wall ends.
export function buildOuterRidge(bound, addChunk) {
  const random = rng(310), foothill = rng(311), sections = [];
  for (let side = 0; side < 4; side++) {
    for (let i = 0; i < 24; i++) {
      const u = i / 12 - 1;
      const dx = [u, 1, -u, -1][side], dz = [-1, u, 1, -u][side];
      const point = (d, h) => [dx * (bound + d), h, dz * (bound + d)];
      const lift = dz > .8 ? .32 : 1;
      const peak = lift * (2.2 + random() * 3.6);
      sections.push([point(6, .025), point(12 + random() * 3, peak * .32),
        point(17 + random() * 4, peak), point(23 + random() * 3, peak * .68), point(30 + foothill() * 8, -.2)]);
    }
    // Centre the caps on the actual wall joints. Only the corner pier
    // extends beyond the ends of both walls.
    for (let i = 0; i < WALL_SECTIONS; i++) {
      const d = bound + EDGE + .65;
      const u = i ? (bound + EDGE) * (2 * i / WALL_SECTIONS - 1) : -d;
      const x = [u, d, -u, -d][side], z = [-d, u, d, -u][side];
      const g = addChunk(x, z, 1.1);
      g.resetStyle().mat(MAT.rock).color('#77786e').box(1.62, 1.04, 1.62, x, 0, z)
        .color('#bcb9a6').box(1.86, .19, 1.86, x, 1.04, z).resetStyle();
    }
  }
  sections.forEach((a, i) => {
    const b = sections[(i + 1) % sections.length];
    const [, [x, , z]] = a;
    const g = addChunk(x, z, 34);
    g.resetStyle().mat(MAT.rock);
    const colors = ['#314d39', random() < .5 ? '#365142' : '#3c5544', '#39574d', '#304943'];
    colors.forEach((color, j) => g.color(color).quad(a[j], b[j], b[j+1], a[j+1]));
    // Two staggered stands, with darker pines below the crest. Embed
    // the bases in the slope so no trunks or undersides float into view.
    for (let k = 0; k < 3; k++) {
      const row = k === 2 ? 2 : 1;
      const t = (k === 1 ? .5 : 0) + random() * (row === 2 ? 1 : .5);
      const at = axis => lerp(a[row][axis], b[row][axis], t);
      const high = at(1), size = 1.6 + random() * 1.45;
      const height = Math.min(9.8 - high, (at(2) > bound ? .7 : 1.65) * size);
      const tint = row === 2 ? '#416359' : random() < .5 ? '#315637' : '#42683b';
      // A shared upward tip normal avoids radial seams on these six faces.
      const phase = random() * TAU, tip = [at(0), high + height, at(2)];
      const leaf = hex(tint), base = shade(leaf, .72), sunlit = shade(leaf, 1.16);
      const rim = Array.from({ length: 6 }, (_, j) => {
        const angle = phase + j * TAU / 6, dx = Math.cos(angle), dz = Math.sin(angle);
        return { p: [tip[0] + size * dx, high * .4, tip[2] + size * dz], n: [dx, .6, dz] };
      });
      rim.forEach(({ p, n }, j) => {
        const next = rim[(j + 1) % rim.length];
        g.tri(p, tip, next.p, n, [0, 1, 0], next.n, base, sunlit, base);
      });
    }
    g.resetStyle();
  });
}

// The simulation advances at 30 Hz while rendering commonly runs at 60 Hz.
// Keep a short movement hold across the intervening zero-displacement render
// frames so the hero's gait blend does not alternate between moving and idle.
export function updateLocomotion(st, speed, dt, alive = true, teleported = false) {
  if (!alive || teleported) st.moveHold = 0;
  else if (speed > .6) st.moveHold = .085;
  else st.moveHold = Math.max(0, (st.moveHold || 0) - dt);
  const moving = alive && !teleported && st.moveHold > 0;
  st.move += ((moving ? 1 : 0) - st.move) * (1 - Math.exp(-dt * 12));
  return moving;
}

export function stepCameraShake(state, dt, unit = 1) {
  if (!state.enabled || !(state.trauma > 0)) {
    state.trauma = 0;
    state.offset = { x: 0, y: 0, roll: 0 };
    return state.offset;
  }
  const step = Math.max(0, Number(dt) || 0);
  state.time += step;
  const t = state.time, d = state.trauma * state.trauma;
  const h = Math.sin(t * 61.3) * .6 + Math.sin(t * 37.1 + 1.3) * .4;
  const u = Math.sin(t * 53.7 + 2.1) * .6 + Math.sin(t * 29.9 + .4) * .4;
  const m = Math.sin(t * 44.3 + 4.2);
  state.offset = { x: h * d * .55 * unit, y: u * d * .45 * unit, roll: m * d * .012 };
  state.trauma = Math.max(0, state.trauma - step * SHAKE_DECAY);
  return state.offset;
}

export function webgl2Available() {
  // Reuse a real, live context rather than forcing a probe canvas through
  // creation and context loss behind the selection stage's queued draws.
  // Disposal or loss invalidates this hint; never pin an outage or a probe.
  if (_portraitStageSingleton instanceof PortraitStage && !_portraitStageSingleton.isLost()) return true;
  try { const c = document.createElement('canvas'), gl = c.getContext('webgl2'); if (!gl) return false; gl.getExtension('WEBGL_lose_context')?.loseContext(); return true; } catch { return false; }
}
/** Height of the walkable surface: only the two spawn daises are raised. */
export function groundY(x, y) {
  let h = 0;
  for (const f of Object.values(MAP.fountains)) h = Math.max(h, DAIS_H * (1 - smooth(DAIS_R, DAIS_R + .5, Math.hypot(x - f.x, y - f.y))));
  return h;
}

// GAP-374/375. Static scenery shares a single mesh program with units.
export const ENV_COLORS = {
  sun: [1, .83, .58], sky: [.47, .72, .88], horizon: [.94, .85, .75],
  zenith: [.25, .48, .75], cloud: [.98, .98, 1],
};
export const CLOUD_SEA = { size: 900, segments: 48, height: -6 };
export function cloudSeaGeometry() {
  const { size, segments, height } = CLOUD_SEA, geo = new Geo();
  const step = size / segments;
  for (let i = 0; i < segments; i++) for (let j = 0; j < segments; j++) {
    const x = i * step - size / 2, z = j * step - size / 2;
    geo.quad([x, height, z], [x, height, z + step], [x + step, height, z + step], [x + step, height, z]);
  }
  return geo;
}

const ENV_QUALITY = {
  high:   { wind: 1, cloudLayers: 2, cloudShadow: .16 },
  medium: { wind: 1, cloudLayers: 2, cloudShadow: .16 },
  low:    { wind: 0, cloudLayers: 1, cloudShadow: 0 },
};
export function environmentQuality(quality) {
  return ENV_QUALITY[quality] ?? ENV_QUALITY.high;
}

// GAP-186/189 & r130: tier-switchable real-time directional shadows (low falls back to blob),
// lightweight quarter-res bloom (medium/high on), and map atmosphere
// (river flow/reflection, jungle fog & lighting hierarchy, grass-wall wind sway, base glow).
export const SHADOW_HALF_EXTENT = 26;
export const MAP_TRIANGLE_BUDGET = 90000;
export const ATMOSPHERE_TIERS = Object.freeze({
  high:   Object.freeze({ atmosphere: true,  riverAnim: 1.0,  jungleFog: 1.0,  jungleLight: 1.0,  grassWind: 1.0, windScale: 1.0,  baseGlow: 1.0 }),
  medium: Object.freeze({ atmosphere: true,  riverAnim: 0.65, jungleFog: 0.55, jungleLight: 0.70, grassWind: 0.6, windScale: 0.75, baseGlow: 0.65 }),
  low:    Object.freeze({ atmosphere: false, riverAnim: 0,    jungleFog: 0,    jungleLight: 0,    grassWind: 0,   windScale: 0,    baseGlow: 0 }),
});
export const MAP_DETAIL_TIERS = Object.freeze({
  high:   Object.freeze({ mapDetail: true,  riverDetail: 1.0,  grassLayer: 1.0,  jungleDecal: 1.0,  baseDecor: 1.0 }),
  medium: Object.freeze({ mapDetail: true,  riverDetail: 0.75, grassLayer: 0.70, jungleDecal: 0.80, baseDecor: 0.80 }),
  low:    Object.freeze({ mapDetail: false, riverDetail: 0,    grassLayer: 0,    jungleDecal: 0,    baseDecor: 0 }),
});
// GAP-195/196: orig-ref/index.html @699636-700520 via dist/display.js (foliage/props 0.5/0.75/1, sceneryRank 1/2/3).
// Note: sceneryRank is surfaced in profile/stats; unverified asset-rank filtering rules remain deferred.
export const SCENERY_DENSITY_TIERS = Object.freeze({
  high:   Object.freeze({ foliage: resolveDisplayEffects('high').foliage,   props: resolveDisplayEffects('high').props,   sceneryRank: resolveDisplayEffects('high').sceneryRank }),
  medium: Object.freeze({ foliage: resolveDisplayEffects('medium').foliage, props: resolveDisplayEffects('medium').props, sceneryRank: resolveDisplayEffects('medium').sceneryRank }),
  low:    Object.freeze({ foliage: resolveDisplayEffects('low').foliage,    props: resolveDisplayEffects('low').props,    sceneryRank: resolveDisplayEffects('low').sceneryRank }),
});
// orig-ref/index.html sI @678378 and quality presets @699636–700520.
function renderTier(tier) {
  const fx = resolveDisplayEffects(tier), high = tier === 'high';
  return Object.freeze({
    tier, shadow: fx.shadows, shadowSize: fx.shadowMapSize, shadowPcf: fx.shadows,
    shadowType: fx.shadowType, shadowRadius: fx.shadowRadius,
    shadowBias: high ? -0.0006 : -0.0005, normalBias: high ? 0.07 : 0.06,
    shadowStrength: fx.shadows ? (high ? 0.44 : 0.38) : 0, blobFallback: !fx.shadows,
    bloom: fx.post && fx.bloom > 0, bloomIntensity: fx.bloom, bloomLevels: fx.bloomLevels,
    bloomThreshold: fx.bloomThreshold, bloomScale: 0.25,
    ...ATMOSPHERE_TIERS[tier], ...MAP_DETAIL_TIERS[tier], ...SCENERY_DENSITY_TIERS[tier],
  });
}
export const RENDER_TIERS = Object.freeze({
  high: renderTier('high'), medium: renderTier('medium'), low: renderTier('low'),
});

/** Deterministic nested density bucket in {0,1,2} for low (0.5) / medium (0.75) / high (1.0) without consuming PRNG. */
export function sceneryDensityBucket(x, z, salt = 0) {
  const h = Math.sin(x * 12.9898 + z * 78.233 + salt * 37.719) * 43758.5453123;
  const u = h - Math.floor(h);
  return u < 0.5 ? 0 : u < 0.75 ? 1 : 2;
}

/** Vertex count to draw from a 3-tier nested scenery chunk at the given density (0..1). */
export function sceneryDrawCount(chunk, density = 1) {
  if (!chunk?.mesh) return 0;
  const counts = chunk.counts;
  if (!counts) return chunk.mesh.count;
  const d = Number.isFinite(density) ? clamp(density, 0, 1) : 1;
  if (d <= 0) return counts.base ?? 0;
  if (d <= 0.5 + 1e-6) return counts.low;
  if (d <= 0.75 + 1e-6) return counts.medium;
  return counts.high;
}

export const CAMERA_DISTANCE_ORDER = Object.freeze(['far', 'medium', 'near']);
export const CAMERA_ZOOM_SMOOTH_RATE = 10;
const sharedLens = { fov: CAMERA_FOV, maxFov: CAMERA_MAX_FOV };
export const CAMERA_DISTANCE_PRESETS = Object.freeze({
  near: Object.freeze({ ...sharedLens, distance: CAMERA_DISTANCE, pitchWide: CAMERA_PITCH, pitchNarrow: 54 * DEG,
    minHalfSpan: CAMERA_MIN_HALF_SPAN, leadWide: -2.87, leadNarrow: -6.36, tallDistScale: TALL_DIST_SCALE, scale2dMul: 1, follow2dY: -1.65 }),
  medium: Object.freeze({ ...sharedLens, distance: 35, pitchWide: 50 * DEG, pitchNarrow: 57 * DEG,
    minHalfSpan: 9, leadWide: -3.50, leadNarrow: -7.50, tallDistScale: .08, scale2dMul: .78, follow2dY: -2 }),
  // Keep pitch and FOV; scale *both* distance and portrait half-span by 1.25.
  far: Object.freeze({ ...sharedLens, distance: 43.75, pitchWide: 50 * DEG, pitchNarrow: 57 * DEG,
    minHalfSpan: 11.25, leadWide: -4.375, leadNarrow: -9.375, tallDistScale: .08, scale2dMul: .624, follow2dY: -2.5 }),
});
export function normalizeCameraDistance(value) {
  return CAMERA_DISTANCE_ORDER.includes(value) ? value : 'medium';
}

// GAP-110: widen FOV first, then pull back to preserve the horizontal half-span.
export function computeCameraLens(aspect, preset = 'medium') {
  const a = Number.isFinite(aspect) && aspect > 0 ? aspect : 16 / 9;
  const cfg = CAMERA_DISTANCE_PRESETS[normalizeCameraDistance(preset)];
  let { fov, distance } = cfg;
  const needV = cfg.minHalfSpan / a;
  if (distance * Math.tan(fov / 2) < needV) {
    fov = Math.min(cfg.maxFov, 2 * Math.atan(needV / distance));
    distance = needV / Math.tan(fov / 2);
  }
  return { fov, distance };
}
const TIER_RANK = { low: 0, medium: 1, high: 2 };
const RANK_TIER = ['low', 'medium', 'high'];

function resolveAtmoChannel(override, current, highDefault) {
  if (typeof override === 'boolean') return override ? (current > 0 ? current : highDefault) : 0;
  if (typeof override === 'number' && Number.isFinite(override)) return clamp(override, 0, 1);
  return current;
}

/** Maps numeric FPS to tier using the same 50 / 30 thresholds as app.js fpsClass(). */
export function fpsToTier(fps) {
  if (typeof fps !== 'number' || !Number.isFinite(fps) || fps < 0) return null;
  return fps >= 50 ? 'high' : fps >= 30 ? 'medium' : 'low';
}

/** Read-only inspection of #fps element updated by app.js without modifying app.js. */
export function readFpsTierFromDom(doc = typeof document !== 'undefined' ? document : null) {
  const el = doc?.getElementById?.('fps');
  if (!el) return null;
  const cls = String(el.className || '');
  if (/\bis-low\b/.test(cls)) return 'low';
  if (/\bis-mid\b/.test(cls)) return 'medium';
  const text = String(el.textContent || '').trim();
  const m = text.match(/(\d+(?:\.\d+)?)\s*fps/i);
  if (m) return fpsToTier(Number(m[1]));
  return text ? 'high' : null;
}

export function createFpsTierState() {
  return { tier: null, candidate: null, holdSec: 0, liveSec: 0 };
}

/** Hysteresis step for live DOM FPS tiering (2s warmup, 2s downgrade, 4s upgrade). */
export function stepFpsTierState(state, sampleTier, dt) {
  if (!state || !(dt > 0) || !Number.isFinite(dt)) return state?.tier ?? null;
  const step = Math.min(dt, 0.25);
  state.liveSec += step;
  if (state.liveSec < 2.0 || !sampleTier || !(sampleTier in TIER_RANK)) return state.tier;
  if (sampleTier === state.tier) { state.candidate = null; state.holdSec = 0; return state.tier; }
  if (state.candidate !== sampleTier) { state.candidate = sampleTier; state.holdSec = step; return state.tier; }
  state.holdSec += step;
  const currentRank = state.tier ? TIER_RANK[state.tier] : TIER_RANK.high;
  const needed = TIER_RANK[sampleTier] < currentRank ? 2.0 : 4.0;
  if (state.holdSec >= needed) { state.tier = sampleTier; state.candidate = null; state.holdSec = 0; }
  return state.tier;
}

// Apply a short presentation-only dwell even when an explicit FPS override
// bypasses DOM FPS hysteresis. This never changes controller quality or age.
export function stepVfxDecorationTier(state, effectiveTier, dt) {
  if (!Object.hasOwn(TIER_RANK, effectiveTier)) return state.tier ?? 'high';
  if (!state.tier || state.tier === effectiveTier) {
    state.tier = effectiveTier; state.candidate = null; state.elapsed = 0;
  } else if (Number.isFinite(dt) && dt > 0) {
    if (state.candidate !== effectiveTier) { state.candidate = effectiveTier; state.elapsed = 0; }
    state.elapsed += Math.min(dt, .25);
    const hold = TIER_RANK[effectiveTier] < TIER_RANK[state.tier] ? .25 : .5;
    if (state.elapsed + 1e-8 >= hold) {
      state.tier = effectiveTier; state.candidate = null; state.elapsed = 0;
    }
  }
  return state.tier;
}

/** Resolve effective shadow + bloom + atmosphere + map-detail profile from quality setting, FPS tier, and optional overrides. */
export function resolveRenderProfile({
  quality = 'high', fpsTier = null, fps = null,
  shadows = undefined, bloom = undefined,
  atmosphere = undefined, riverAnim = undefined, jungleFog = undefined,
  jungleLight = undefined, grassWind = undefined, baseGlow = undefined,
  mapDetail = undefined, riverDetail = undefined, grassLayer = undefined,
  jungleDecal = undefined, baseDecor = undefined,
  foliage = undefined, props = undefined, sceneryRank = undefined,
} = {}) {
  const qualityTier = (quality in RENDER_TIERS) ? quality : 'high';
  const fpsGrade = (fpsTier && (fpsTier in RENDER_TIERS)) ? fpsTier : fpsToTier(fps);
  const effectiveRank = fpsGrade ? Math.min(TIER_RANK[qualityTier], TIER_RANK[fpsGrade]) : TIER_RANK[qualityTier];
  const effectiveTier = RANK_TIER[effectiveRank];
  const base = { ...RENDER_TIERS[effectiveTier], qualityTier, fpsTier: fpsGrade, effectiveTier };
  if (typeof shadows === 'boolean') {
    if (shadows) {
      base.shadow = base.shadowPcf = true;
      base.shadowSize = base.shadowSize || RENDER_TIERS.medium.shadowSize;
      base.shadowStrength = base.shadowStrength || RENDER_TIERS.medium.shadowStrength;
      base.blobFallback = false;
    } else {
      base.shadow = false;
      base.shadowSize = 0;
      base.shadowPcf = false;
      base.shadowStrength = 0;
      base.blobFallback = true;
    }
  }
  if (typeof bloom === 'boolean') {
    if (bloom) {
      base.bloom = true;
      base.bloomIntensity ||= RENDER_TIERS.medium.bloomIntensity;
      base.bloomLevels ||= RENDER_TIERS.medium.bloomLevels;
    } else {
      base.bloom = false;
      base.bloomIntensity = base.bloomLevels = 0;
    }
  }
  if (typeof atmosphere === 'boolean') {
    const src = atmosphere ? ATMOSPHERE_TIERS.high : ATMOSPHERE_TIERS.low;
    base.riverAnim = atmosphere ? (base.riverAnim || src.riverAnim) : 0;
    base.jungleFog = atmosphere ? (base.jungleFog || src.jungleFog) : 0;
    base.jungleLight = atmosphere ? (base.jungleLight || src.jungleLight) : 0;
    base.grassWind = atmosphere ? (base.grassWind || src.grassWind) : 0;
    base.windScale = atmosphere ? (base.windScale || src.windScale) : 0;
    base.baseGlow = atmosphere ? (base.baseGlow || src.baseGlow) : 0;
  }
  base.riverAnim = resolveAtmoChannel(riverAnim, base.riverAnim, ATMOSPHERE_TIERS.high.riverAnim);
  base.jungleFog = resolveAtmoChannel(jungleFog, base.jungleFog, ATMOSPHERE_TIERS.high.jungleFog);
  base.jungleLight = resolveAtmoChannel(jungleLight, base.jungleLight, ATMOSPHERE_TIERS.high.jungleLight);
  base.grassWind = resolveAtmoChannel(grassWind, base.grassWind, ATMOSPHERE_TIERS.high.grassWind);
  base.baseGlow = resolveAtmoChannel(baseGlow, base.baseGlow, ATMOSPHERE_TIERS.high.baseGlow);
  if (typeof grassWind === 'boolean' || typeof grassWind === 'number') {
    base.windScale = base.grassWind > 0 ? Math.max(base.windScale, base.grassWind) : 0;
  }
  base.atmosphere = base.riverAnim > 0 || base.jungleFog > 0 || base.jungleLight > 0 || base.grassWind > 0 || base.baseGlow > 0;
  if (typeof mapDetail === 'boolean') {
    const dsrc = mapDetail ? MAP_DETAIL_TIERS.high : MAP_DETAIL_TIERS.low;
    base.riverDetail = mapDetail ? (base.riverDetail || dsrc.riverDetail) : 0;
    base.grassLayer = mapDetail ? (base.grassLayer || dsrc.grassLayer) : 0;
    base.jungleDecal = mapDetail ? (base.jungleDecal || dsrc.jungleDecal) : 0;
    base.baseDecor = mapDetail ? (base.baseDecor || dsrc.baseDecor) : 0;
  }
  base.riverDetail = resolveAtmoChannel(riverDetail, base.riverDetail, MAP_DETAIL_TIERS.high.riverDetail);
  base.grassLayer = resolveAtmoChannel(grassLayer, base.grassLayer, MAP_DETAIL_TIERS.high.grassLayer);
  base.jungleDecal = resolveAtmoChannel(jungleDecal, base.jungleDecal, MAP_DETAIL_TIERS.high.jungleDecal);
  base.baseDecor = resolveAtmoChannel(baseDecor, base.baseDecor, MAP_DETAIL_TIERS.high.baseDecor);
  base.mapDetail = base.riverDetail > 0 || base.grassLayer > 0 || base.jungleDecal > 0 || base.baseDecor > 0;
  if (typeof foliage === 'number' && Number.isFinite(foliage)) base.foliage = clamp(foliage, 0, 1);
  if (typeof props === 'number' && Number.isFinite(props)) base.props = clamp(props, 0, 1);
  if (typeof sceneryRank === 'number' && Number.isFinite(sceneryRank)) base.sceneryRank = clamp(Math.round(sceneryRank), 1, 3);
  return base;
}

/** Deterministic low-cost drifting ground mist quads around jungle camps (zero static triangles, r130). */
export function evaluateJungleMistPlan(time, camps = MAP.camps, strength = 1) {
  const s = clamp(Number(strength) || 0, 0, 1);
  if (!(s > 0.001) || !Array.isArray(camps)) return [];
  const t = Number.isFinite(time) ? time : 0;
  const puffs = [];
  const layers = s >= 0.85 ? 2 : 1;
  for (let i = 0; i < camps.length; i++) {
    const c = camps[i];
    if (!c || c.side === 'neutral') continue;
    const blue = c.side === 'blue';
    const col = blue ? [0.42, 0.78, 0.82] : [0.70, 0.74, 0.64];
    for (let k = 0; k < layers; k++) {
      const phase = i * 1.73 + k * 2.91;
      const orbit = (c.radius || 3) * (0.72 + k * 0.38);
      const ang = phase + t * (0.14 + k * 0.05) * (k % 2 ? -1 : 1);
      const x = c.x + Math.cos(ang) * orbit;
      const z = c.y + Math.sin(ang) * orbit;
      const r = (c.radius || 3) * (1.08 + k * 0.36) * (0.94 + 0.06 * Math.sin(t * 0.7 + phase));
      const alpha = (k === 0 ? 0.095 : 0.070) * (0.85 + 0.15 * Math.sin(t * 0.55 + phase)) * s;
      puffs.push({ x, y: 0.055 + k * 0.015, z, r, alpha, color: col, rot: ang * 0.35 });
    }
  }
  return puffs;
}

/** Deterministic base crystal & fountain sanctuary aura plan (zero static triangles, r130). */
export function evaluateBaseAuraPlan(time, team, corePos, fountainPos, strength = 1, coreAlive = true) {
  const s = clamp(Number(strength) || 0, 0, 1);
  if (!(s > 0.001)) return { ground: [], glow: [] };
  const t = Number.isFinite(time) ? time : 0;
  const isBlue = team === 'blue';
  const mainCol = isBlue ? [0.16, 0.58, 1.00] : [1.00, 0.26, 0.20];
  const rimCol  = isBlue ? [0.36, 0.78, 1.00] : [1.00, 0.56, 0.34];
  const goldCol = [1.00, 0.86, 0.48];
  const ground = [], glow = [];
  const highDetail = s >= 0.85;
  if (fountainPos && Number.isFinite(fountainPos.x) && Number.isFinite(fountainPos.y)) {
    const pulse = 0.88 + 0.12 * Math.sin(t * 2.3 + (isBlue ? 0 : 1.5));
    const y = DAIS_H + 0.045;
    glow.push({ kind: 'flat', sprite: 'BLOB', x: fountainPos.x, y, z: fountainPos.y, r: DAIS_R * 0.91 * (0.97 + 0.03 * pulse), color: [...mainCol, 0.018 * pulse * s] });
    glow.push({ kind: 'flat', sprite: 'RING', x: fountainPos.x, y: y + 0.01, z: fountainPos.y, r: DAIS_R * (0.86 + 0.035 * Math.sin(t * 1.8)), color: [...rimCol, 0.04 * pulse * s] });
    ground.push({ kind: 'flat', sprite: 'RING', x: fountainPos.x, y: 0.04, z: fountainPos.y, r: DAIS_R * 1.10, color: [...goldCol, 0.035 * pulse * s] });
    if (highDetail) {
      for (let i = 0; i < 6; i++) {
        const u = ((t * 0.28 + i / 6) % 1 + 1) % 1;
        const a = t * 0.45 + i * TAU / 6;
        const rad = DAIS_R * (0.58 + 0.36 * (1 - u * 0.25));
        const fade = Math.sin(u * Math.PI);
        glow.push({
          kind: 'bill', sprite: i % 2 ? 'GLINT' : 'SPARK',
          x: fountainPos.x + Math.cos(a) * rad,
          y: DAIS_H + 0.35 + u * 1.65,
          z: fountainPos.y + Math.sin(a) * rad,
          r: (0.28 + 0.16 * (1 - u)) * (i % 2 ? 1.15 : 0.9),
          color: [...(i % 3 === 0 ? goldCol : rimCol), 0.08 * fade * s],
        });
      }
    }
  }
  if (coreAlive && corePos && Number.isFinite(corePos.x) && Number.isFinite(corePos.y)) {
    const pulse = 0.86 + 0.14 * Math.sin(t * 2.0 + (isBlue ? 0.6 : 2.1));
    const waveU = ((t * 0.38) % 1 + 1) % 1;
    glow.push({ kind: 'flat', sprite: 'BLOB', x: corePos.x, y: 0.06, z: corePos.y, r: 7.4 * (0.96 + 0.04 * pulse), color: [...mainCol, 0.055 * pulse * s] });
    glow.push({ kind: 'flat', sprite: 'RING', x: corePos.x, y: 0.075, z: corePos.y, r: 3.6 + waveU * 3.4, color: [...rimCol, 0.09 * (1 - waveU) * s] });
    glow.push({ kind: 'bill', sprite: 'BLOB', x: corePos.x, y: 4.1, z: corePos.y, r: 4.4 * (0.95 + 0.05 * pulse), color: [...mainCol, 0.055 * pulse * s] });
    glow.push({ kind: 'bill', sprite: 'BLOB', x: corePos.x, y: 4.6, z: corePos.y, r: 3.0 * pulse, color: [...rimCol, 0.065 * pulse * s] });
    if (highDetail) {
      for (let i = 0; i < 5; i++) {
        const a = t * 0.65 + i * TAU / 5;
        const bob = Math.sin(t * 2.1 + i * 1.4) * 0.45;
        glow.push({
          kind: 'bill', sprite: i % 2 ? 'SPARK' : 'GLINT',
          x: corePos.x + Math.cos(a) * 2.55,
          y: 2.8 + (i % 3) * 0.85 + bob,
          z: corePos.y + Math.sin(a) * 2.55,
          r: 0.42 + 0.10 * Math.sin(t * 3.2 + i),
          color: [...(i % 2 ? rimCol : goldCol), 0.18 * s],
        });
      }
    }
  }
  return { ground, glow };
}

// ---- r147 procedural map details (low-poly, budget-guarded, low-tier toggleable) ----
// Original references not present in sandbox; constructed procedurally per r147 brief & MAP layout.
function addOpenBox(g, w, h, d, x = 0, y = 0, z = 0) {
  const x0 = x - w / 2, x1 = x + w / 2, y0 = y, y1 = y + h, z0 = z - d / 2, z1 = z + d / 2;
  return g
    .quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1])
    .quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0])
    .quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1])
    .quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0])
    .quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]);
}
function addFlatStone(g, x, z, rx, rz, yaw, y, col, sides = 5, r = null) {
  const up = [0, 1, 0], c = Math.cos(yaw), s = Math.sin(yaw);
  const pts = [];
  for (let i = 0; i < sides; i++) {
    const a = i / sides * TAU + (r ? (r() - 0.5) * 0.28 : 0);
    const k = r ? 0.84 + r() * 0.30 : (i % 2 ? 0.90 : 1.04);
    const lx = Math.cos(a) * rx * k, lz = Math.sin(a) * rz * k;
    pts.push([x + c * lx + s * lz, y, z - s * lx + c * lz]);
  }
  g.color(col);
  for (let i = 0; i < sides; i++) {
    g.tri([x, y, z], pts[(i + 1) % sides], pts[i], up, up, up);
  }
}
function addRiverBoulder(g, x, y, z, r, h, yaw, col, mossCol, sides = 5) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const base = [], top = [];
  for (let i = 0; i < sides; i++) {
    const a = i / sides * TAU;
    const kr = 0.85 + ((i * 7) % 3) * 0.11;
    const lx0 = Math.cos(a) * r * kr, lz0 = Math.sin(a) * r * kr;
    const lx1 = lx0 * 0.64, lz1 = lz0 * 0.64;
    base.push([x + c * lx0 + s * lz0, y, z - s * lx0 + c * lz0]);
    top.push([x + c * lx1 + s * lz1, y + h * (0.88 + (i % 2) * 0.18), z - s * lx1 + c * lz1]);
  }
  const crown = [x, y + h * 1.08, z], up = [0, 1, 0];
  g.resetStyle().mat(MAT.rock).color(col);
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    g.quad(base[i], base[j], top[j], top[i]);
  }
  g.color(mossCol);
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    g.tri(crown, top[j], top[i], up, up, up);
  }
  g.resetStyle();
}
function addReedClump(g, x, z, s, rand, withCattail = true) {
  const up = [0, 1, 0], n = 4;
  for (let i = 0; i < n; i++) {
    const ang = rand() * TAU, ax = Math.cos(ang), az = Math.sin(ang);
    const d = (0.06 + rand() * 0.24) * s;
    const bx = x + ax * d, bz = z + az * d;
    const h = (0.72 + rand() * 0.44) * s, w = 0.055 * s;
    const p = (side, lift, bend) => [bx + az * w * side + ax * bend * h, lift * h, bz - ax * w * side + az * bend * h];
    const root = hex('#1f4d2d', 2);
    const mid = hex('#3d753b', 2 + clamp(0.55 * h, 0, 1.2));
    const tip = hex('#79a949', 2 + clamp(h, 0, 1.2));
    const a = p(-1, 0, 0), b = p(1, 0, 0), c = p(0.45, 0.58, 0.09), e = p(-0.45, 0.58, 0.09);
    g.tri(a, b, c, up, up, up, root, root, mid).tri(a, c, e, up, up, up, root, mid, mid)
      .tri(e, c, p(0, 1, 0.26), up, up, up, mid, mid, tip);
  }
  if (withCattail) {
    const ang = rand() * TAU, bx = x + Math.cos(ang) * 0.14 * s, bz = z + Math.sin(ang) * 0.14 * s;
    const h0 = 0.62 * s, h1 = 0.94 * s, rw = 0.055 * s;
    const cLow = hex('#6b4125', 2 + clamp(h0, 0, 1.2)), cHigh = hex('#4f2d18', 2 + clamp(h1, 0, 1.2));
    const pts0 = [[bx - rw, h0, bz], [bx + rw, h0, bz], [bx, h0, bz - rw], [bx, h0, bz + rw]];
    const tip = [bx, h1, bz];
    g.tri(pts0[0], pts0[1], tip, null, null, null, cLow, cLow, cHigh)
      .tri(pts0[1], pts0[3], tip, null, null, null, cLow, cLow, cHigh)
      .tri(pts0[3], pts0[2], tip, null, null, null, cLow, cLow, cHigh)
      .tri(pts0[2], pts0[0], tip, null, null, null, cLow, cLow, cHigh);
  }
}
function addUnderstoryFern(g, x, z, s, rand) {
  const up = [0, 1, 0], baseAng = rand() * TAU;
  for (let i = 0; i < 4; i++) {
    const ang = baseAng + i * TAU / 4 + (rand() - 0.5) * 0.35;
    const ax = Math.cos(ang), az = Math.sin(ang);
    const len = (0.62 + rand() * 0.28) * s, h = (0.36 + rand() * 0.22) * s, w = 0.17 * s;
    const root = hex('#123218', 2);
    const mid = hex('#225824', 2 + clamp(h * 0.7, 0, 1.2));
    const tip = hex('#438036', 2 + clamp(h * 0.9, 0, 1.2));
    const midN = [ax * 0.24, 0.94, az * 0.24];
    const tipN = [ax * 0.40, 0.86, az * 0.40];
    const a = [x - az * w * 0.55, 0.02, z + ax * w * 0.55];
    const b = [x + az * w * 0.55, 0.02, z - ax * w * 0.55];
    const m1 = [x + ax * len * 0.55 + az * w, h, z + az * len * 0.55 - ax * w];
    const m0 = [x + ax * len * 0.55 - az * w, h, z + az * len * 0.55 + ax * w];
    const t = [x + ax * len, h * 0.66, z + az * len];
    g.tri(a, b, m1, up, up, midN, root, root, mid).tri(a, m1, m0, up, midN, midN, root, mid, mid)
      .tri(m0, m1, t, midN, midN, tipN, mid, mid, tip);
  }
}
function addFringeTuft(g, x, z, s, rand, flower = false, outDir = null) {
  const up = [0, 1, 0], n = 3;
  for (let i = 0; i < n; i++) {
    const ang = rand() * TAU, ax = Math.cos(ang), az = Math.sin(ang);
    const d = rand() * 0.28 * s, bx = x + ax * d, bz = z + az * d;
    const h = (0.42 + rand() * 0.26) * s, w = 0.092 * s;
    const lx = outDir ? ax * 0.45 + outDir[0] * 0.55 : ax;
    const lz = outDir ? az * 0.45 + outDir[1] * 0.55 : az;
    const ll = Math.hypot(lx, lz) || 1;
    const fx = lx / ll, fz = lz / ll;
    const bend = outDir ? 0.44 + i * 0.12 : 0.36;
    const p = (side, lift, b) => [bx + fz * w * side + fx * b * h, lift * h, bz - fx * w * side + fz * b * h];
    const root = hex('#183f1d', 2);
    const tip = hex(outDir ? '#7ab84a' : '#8ec652', 2 + clamp(h, 0, 1.2));
    const tipN = [fx * 0.30, 0.95, fz * 0.30];
    const a = p(-1, 0, 0), b = p(1, 0, 0), t = p(0, 1, bend);
    g.tri(a, b, t, up, up, tipN, root, root, tip);
  }
  if (flower) {
    const h = (0.48 + rand() * 0.22) * s, rw = 0.145 * s;
    const pal = ['#f8ee9e', '#bfe4fb', '#f0a68a'];
    const fc = hex(pal[Math.floor(rand() * pal.length)], 2 + clamp(h, 0, 1.2));
    const c = [x, h, z];
    for (let i = 0; i < 3; i++) {
      const a0 = i * TAU / 3, a1 = (i + 1) * TAU / 3;
      g.tri(c, [x + Math.cos(a1) * rw, h + 0.05, z + Math.sin(a1) * rw], [x + Math.cos(a0) * rw, h + 0.05, z + Math.sin(a0) * rw], up, up, up, fc, fc, fc);
    }
  }
}
function addSanctuaryPillar(g, x, z, yaw, team, { height = 2.0, banner = false, lantern = true, wide = false } = {}) {
  const tc = TEAM[team], stone = '#c5c0b3', stoneDark = '#8d887c', gold = '#e3b84f';
  const pw = wide ? 1.05 : 0.78, colR0 = wide ? 0.36 : 0.27, colR1 = wide ? 0.29 : 0.22;
  g.resetStyle().at(M.trs(x, 0, z, yaw, 1));
  g.mat(MAT.rock).color(stoneDark); addOpenBox(g, pw, 0.28, pw, 0, 0, 0);
  g.color(stone); addOpenBox(g, pw * 0.78, 0.18, pw * 0.78, 0, 0.28, 0);
  g.cyl(colR0, colR1, height, 4, 0, 0.46, 0, { caps: false, smooth: false, phase: Math.PI / 4 });
  const topY = 0.46 + height;
  g.mat(MAT.metal).color(gold).cyl(colR1 * 1.18, colR1 * 1.24, 0.14, 4, 0, topY - 0.16, 0, { caps: false, smooth: false, phase: Math.PI / 4 });
  g.mat(MAT.rock).color(stoneDark); addOpenBox(g, pw * 0.80, 0.18, pw * 0.80, 0, topY, 0);
  if (lantern) {
    g.mat(MAT.crystal).color(hex(tc, 0.82)).crystal(wide ? 0.28 : 0.20, wide ? 0.72 : 0.54, 4, 0, topY + 0.16, 0, 0.38);
  }
  if (banner) {
    const by1 = topY - 0.14, by0 = Math.max(0.55, topY - 1.32), bz = colR1 * 0.92 + 0.04, bw = wide ? 0.34 : 0.25;
    g.mat(MAT.cloth).color(tc)
      .quad([-bw, by0 + 0.24, bz], [bw, by0 + 0.24, bz], [bw, by1, bz], [-bw, by1, bz])
      .tri([-bw, by0 + 0.24, bz], [0, by0, bz + 0.04], [bw, by0 + 0.24, bz]);
    g.mat(MAT.metal).color(gold)
      .quad([-bw * 1.06, by1 - 0.08, bz + 0.01], [bw * 1.06, by1 - 0.08, bz + 0.01], [bw * 1.06, by1 + 0.03, bz + 0.01], [-bw * 1.06, by1 + 0.03, bz + 0.01]);
  }
  g.at(null).resetStyle();
}

/** Pure procedural builder for r147 river bridge deck & shoreline details. */
export function buildRiverBridgeAndShoreDetails({ addChunk, addGrassChunk, decal, bound = MAP.bound, compact = false }) {
  const r = rng(14701);
  const walls = MAP.walls || [], bushes = MAP.bushes || [], camps = MAP.camps || [];
  const shoreHalf = (MAP.riverWidth || 10.6) * 0.86 / 2;
  const bridgeMat = M.rotY(Math.PI / 4); // local +X = mid-lane (+u), local +Z = river (+v)
  const bridgeGeo = addChunk(0, 0, 8.5);
  // 1. Mid-lane stone bridge deck parapets, lantern corner piers & waterline cutwater piers at (0, 0)
  bridgeGeo.resetStyle().at(bridgeMat);
  for (const side of [-1, 1]) {
    const vz = side * 4.18;
    // Continuous low dressed-stone curb outside the 7.8-wide stone roadway
    bridgeGeo.mat(MAT.rock).color('#bab4a3');
    addOpenBox(bridgeGeo, 10.6, 0.26, 0.56, 0, 0, vz);
    // Low arched central parapet rail segments + bronze top trim
    if (!compact) {
      for (const [ux, bw, bh] of [[-2.5, 2.35, 0.20], [0, 2.55, 0.30], [2.5, 2.35, 0.20]]) {
        bridgeGeo.mat(MAT.rock).color('#cbc5b5');
        addOpenBox(bridgeGeo, bw, bh, 0.34, ux, 0.26, vz);
        bridgeGeo.mat(MAT.metal).color('#cca34e');
        addOpenBox(bridgeGeo, bw * 0.94, 0.05, 0.38, ux, 0.26 + bh, vz);
      }
      // Central keystone post
      bridgeGeo.mat(MAT.rock).color('#a7a192');
      addOpenBox(bridgeGeo, 0.52, 0.72, 0.52, 0, 0, side * 4.24);
      bridgeGeo.mat(MAT.metal).color('#e2b855');
      addOpenBox(bridgeGeo, 0.58, 0.09, 0.58, 0, 0.72, side * 4.24);
    }
    // Corner carved lantern pillars at u = ±5.05
    for (const ux of [-5.05, 5.05]) {
      if (!compact) {
        bridgeGeo.mat(MAT.rock).color('#928d80');
        addOpenBox(bridgeGeo, 0.74, 0.28, 0.74, ux, 0, side * 4.24);
      }
      bridgeGeo.mat(MAT.rock).color('#c7c1b2');
      addOpenBox(bridgeGeo, 0.50, 0.86, 0.50, ux, compact ? 0 : 0.28, side * 4.24);
      if (!compact) {
        bridgeGeo.mat(MAT.metal).color('#e2b855');
        addOpenBox(bridgeGeo, 0.58, 0.10, 0.58, ux, 1.14, side * 4.24);
      }
      bridgeGeo.mat(MAT.crystal).color(hex('#ffe08c', 0.82)).crystal(0.17, 0.44, 4, ux, compact ? 0.86 : 1.24, side * 4.24, 0.4);
    }
    // Submerged cutwater buttress piers anchoring bridge into river water
    if (!compact) {
      for (const ux of [-2.85, 2.85]) {
        bridgeGeo.mat(MAT.rock).color('#526a58');
        addOpenBox(bridgeGeo, 0.82, 0.22, 0.62, ux, 0, side * 4.62);
        bridgeGeo.color('#858277');
        addOpenBox(bridgeGeo, 0.68, 0.32, 0.46, ux, 0.22, side * 4.56);
      }
    }
  }
  bridgeGeo.at(null).resetStyle();

  // Bridge deck surface decals (curb border lines, wet-shore abutment joints, central sunburst inlay)
  decal.resetStyle().at(bridgeMat);
  decal.color(hex('#ded8c6', 0.64));
  for (const side of [-1, 1]) decal.line(-5.15, side * 3.84, 5.15, side * 3.84, 0.28, 0.032);
  for (const ux of (compact ? [-4.75, 0, 4.75] : [-4.85, -2.1, 0, 2.1, 4.85])) {
    const abutment = Math.abs(ux) > 4.0;
    decal.color(hex(abutment ? '#7d7964' : '#7e7869', abutment ? 0.44 : 0.18));
    decal.line(ux, -3.70, ux, 3.70, abutment ? 0.42 : 0.09, abutment ? 0.030 : 0.036);
  }
  if (!compact) decal.color(hex('#d6b86a', 0.50)).ring(1.45, 1.68, 16, 0, 0.040, 0).star(1.42, 8, 0.08, 0, 0.044, 0, 0, 3);
  decal.at(null).resetStyle();

  // 2. NW & SE river-head stone culvert curbs (frame outer-lane river turns)
  if (!compact) {
    for (const end of [-1, 1]) {
      const along = end * 45.2;
      const gx = along * Math.SQRT1_2, gz = along * Math.SQRT1_2;
      const cg = addChunk(gx, gz, 5.5);
      cg.resetStyle().at(M.chain(M.translate(gx, 0, gz), M.rotY(Math.PI / 4)));
      for (const side of [-1, 1]) {
        const ax = side * (shoreHalf + 0.35);
        cg.mat(MAT.rock).color('#9f9a8c');
        addOpenBox(cg, 0.72, 0.42, 2.6, ax, 0, 0);
        cg.mat(MAT.metal).color('#d6b055');
        addOpenBox(cg, 0.54, 0.10, 0.54, ax, 0.42, -end * 1.1);
      }
      cg.at(null).resetStyle();
    }
  }
  if (compact) return;

  // 3. Shoreline cobble boulders, bank posts, reeds/cattails & wet-shore decals along both banks
  const step = 3.5;
  const rockCols = ['#85857b', '#767a72', '#959184'];
  const mossCols = ['#5a6f4c', '#6a7c54', '#7d836b'];
  const blocked = (x, z, pad = 0.5) => Math.abs(x) > bound - 1.2 || Math.abs(z) > bound - 1.2 ||
    walls.some(w => inside(x, z, w) || edgeDist(x, z, w) < pad) ||
    camps.some(c => Math.hypot(x - c.x, z - c.y) < c.radius + 0.8);
  const inBush = (x, z) => bushes.some(b => inside(x, z, b) || edgeDist(x, z, b) < 0.2);
  for (const half of [-1, 1]) {
    for (const side of [-1, 1]) {
      for (let dist = 7.4; dist <= 40.0; dist += step) {
        const along = half * (dist + (r() - 0.5) * 1.1);
        // Existing Blender riverBank covers half=-1,side=1 and half=1,side=-1 at dist 9..21: keep boulders hugging waterline there
        const hasBankPiece = ((half < 0 && side > 0) || (half > 0 && side < 0)) && dist >= 7.5 && dist <= 23.5;
        const off = shoreHalf + (hasBankPiece ? -0.22 + r() * 0.22 : 0.02 + r() * 0.48);
        const x = (along + side * off) * Math.SQRT1_2;
        const z = (along - side * off) * Math.SQRT1_2;
        if (blocked(x, z, 0.45)) continue;
        const idx = Math.floor(r() * 3);
        const cg = addChunk(x, z, 1.4);
        const rad = (hasBankPiece ? 0.34 : 0.48) + r() * 0.24;
        const bh = (hasBankPiece ? 0.14 : 0.22) + r() * 0.16;
        const bankTangent = -Math.PI / 4;
        addRiverBoulder(cg, x, 0, z, rad, bh, bankTangent + (r() - 0.5) * 0.65, rockCols[idx], mossCols[idx], 5);
        if (!hasBankPiece && r() < 0.58) {
          const sx = x + (r() - 0.5) * 0.9, sz = z + (r() - 0.5) * 0.9;
          addRiverBoulder(cg, sx, 0, sz, rad * 0.64, bh * 0.68, bankTangent + (r() - 0.5) * 0.75, rockCols[(idx + 1) % 3], mossCols[(idx + 2) % 3], 5);
        }
        // Wet-shore silt/pebble transition decal aligned along the riverbank tangent
        if (!hasBankPiece) {
          addFlatStone(decal, x, z, rad * 1.72, rad * 0.94, bankTangent + (r() - 0.5) * 0.28, 0.028, hex('#7d7964', 0.52), 5, r);
        }
        // Riverbank reed/cattail clump tucked right along the shallow water edge
        if (r() < 0.78) {
          const rxOff = shoreHalf + (hasBankPiece ? -0.30 : -0.10) + r() * 0.36;
          const ra = along + (r() - 0.5) * 1.4;
          const rx = (ra + side * rxOff) * Math.SQRT1_2;
          const rz = (ra - side * rxOff) * Math.SQRT1_2;
          if (!blocked(rx, rz, 0.35) && !inBush(rx, rz)) {
            const gg = addGrassChunk(rx, rz, 1.0);
            addReedClump(gg, rx, rz, 0.95 + r() * 0.35, r, r() < 0.78);
          }
        }
        // Occasional weathered wooden/stone bank bollard at key bends
        if (!hasBankPiece && (Math.abs(dist - 10.9) < 2.0 || Math.abs(dist - 28.4) < 2.0)) {
          const px = (along + side * (shoreHalf + 0.72)) * Math.SQRT1_2;
          const pz = (along - side * (shoreHalf + 0.72)) * Math.SQRT1_2;
          if (!blocked(px, pz, 0.50) && !inBush(px, pz)) {
            const pg = addChunk(px, pz, 0.9);
            pg.resetStyle().mat(MAT.rock).color('#786852');
            addOpenBox(pg, 0.34, 0.62, 0.34, px, 0, pz);
            pg.color('#b5ac98');
            addOpenBox(pg, 0.40, 0.09, 0.40, px, 0.62, pz);
          }
        }
      }
    }
  }
}

/** Pure procedural builder for r147 grass wall layering (understory fern core + stepped outer fringe + wildflower accents). */
export function buildGrassLayerDetails({ addGrassChunk, compact = false }) {
  const r = rng(14702);
  const bushes = MAP.bushes || [];
  const coreStep = compact ? 5.2 : 2.35;
  const edgeStep = compact ? 5.5 : 1.75;
  for (const b of bushes) {
    if (!b || b.length < 3) continue;
    const xs = b.map(p => p.x), zs = b.map(p => p.y);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    let cx = 0, cz = 0; for (const p of b) { cx += p.x; cz += p.y; } cx /= b.length; cz /= b.length;
    // Layer 1: deep dark-emerald understory fern/shrub rosettes in the bush core
    let corePlaced = 0;
    for (let x = x0 + 0.5; x <= x1 - 0.5; x += coreStep) {
      for (let z = z0 + 0.5; z <= z1 - 0.5; z += coreStep) {
        const px = x + (r() - 0.5) * 0.85, pz = z + (r() - 0.5) * 0.85;
        if (!inside(px, pz, b) || edgeDist(px, pz, b) < 0.42) continue;
        const g = addGrassChunk(px, pz, 1.0);
        addUnderstoryFern(g, px, pz, 0.88 + r() * 0.36, r);
        corePlaced++;
      }
    }
    if (!corePlaced && inside(cx, cz, b)) {
      const g = addGrassChunk(cx, cz, 1.0);
      addUnderstoryFern(g, cx, cz, 0.95, r);
    }
    if (compact) continue;
    // Layer 2 & 3: stepped shorter outer fringe skirt + occasional pale wildflower buds along bush perimeter
    for (let i = 0; i < b.length; i++) {
      const a = b[i], q = b[(i + 1) % b.length];
      const dx = q.x - a.x, dz = q.y - a.y, len = Math.hypot(dx, dz);
      if (!(len > 0.5)) continue;
      const count = Math.max(1, Math.floor(len / edgeStep));
      for (let j = 0; j < count; j++) {
        const u = (j + 0.3 + r() * 0.4) / count;
        const ex = a.x + dx * u, ez = a.y + dz * u;
        const ix = cx - ex, iz = cz - ez, il = Math.hypot(ix, iz) || 1;
        const inset = 0.06 + r() * 0.24;
        const px = ex + ix / il * inset, pz = ez + iz / il * inset;
        if (!inside(px, pz, b)) continue;
        const g = addGrassChunk(px, pz, 0.9);
        addFringeTuft(g, px, pz, 0.92 + r() * 0.34, r, !compact && r() < 0.44, [-ix / il, -iz / il]);
      }
    }
  }
}

/** Pure procedural builder for r147 jungle path decals (worn stepping flagstones, companion pebbles & camp threshold arcs). */
export function buildJunglePathDecals({ decal, compact = false }) {
  const r = rng(14703);
  const walls = MAP.walls || [], bushes = MAP.bushes || [], camps = MAP.camps || [], lanes = Object.values(MAP.lanes || {});
  const safePathPt = (x, z, wallPad = 0.42, campPad = 0.72) =>
    !walls.some(w => inside(x, z, w) || edgeDist(x, z, w) < wallPad) &&
    !bushes.some(b => inside(x, z, b)) &&
    !camps.some(c => Math.hypot(x - c.x, z - c.y) < c.radius + campPad) &&
    !lanes.some(l => polyDist(x, z, l) < 4.5);
  const stoneCols = ['#b0a68e', '#9c947f', '#a69c84'];
  const pebCols = ['#847c69', '#6f6b5c'];
  const step = compact ? 4.4 : 2.15;

  for (const camp of MAP.camps || []) {
    const { trail } = campTerrain(camp);
    if (!trail || trail.length < 2) continue;
    // Trailhead 3-stone arc where trail meets the camp perimeter
    const p0 = trail[0], p1 = trail[1];
    const hdx = p1.x - p0.x, hdz = p1.y - p0.y, hl = Math.hypot(hdx, hdz) || 1;
    const hux = hdx / hl, huz = hdz / hl, hnx = -huz, hnz = hux;
    const mouthDist = camp.radius + 0.92;
    const mx = camp.x + hux * mouthDist, mz = camp.y + huz * mouthDist;
    const mYaw = Math.atan2(-huz, hux);
    if (safePathPt(mx, mz, 0.35)) {
      addFlatStone(decal, mx, mz, 0.56, 0.36, mYaw, 0.025, hex('#b6ac94', 0.78), 5, r);
      if (!compact) {
        for (const s of [-1, 1]) {
          const sx = mx + hnx * s * 0.76 - hux * 0.18, sz = mz + hnz * s * 0.76 - huz * 0.18;
          if (safePathPt(sx, sz, 0.30)) addFlatStone(decal, sx, sz, 0.34, 0.24, mYaw + s * 0.35, 0.025, hex('#9a927d', 0.70), 5, r);
        }
      }
    }
    if (compact) continue;
    // Stepping flagstones and companion gravel chips along every trail segment
    for (let i = 1; i < trail.length; i++) {
      const a = trail[i - 1], b = trail[i];
      const dx = b.x - a.x, dz = b.y - a.y, segLen = Math.hypot(dx, dz);
      if (!(segLen > 0.4)) continue;
      const ux = dx / segLen, uz = dz / segLen, nx = -uz, nz = ux;
      const yaw = Math.atan2(-uz, ux);
      const count = Math.max(1, Math.floor(segLen / step));
      for (let j = 0; j < count; j++) {
        const t = (j + 0.5) / count;
        const lateral = (r() - 0.5) * 0.52;
        const px = a.x + dx * t + nx * lateral, pz = a.y + dz * t + nz * lateral;
        if (Math.hypot(px - camp.x, pz - camp.y) < camp.radius + 1.15) continue;
        if (!safePathPt(px, pz)) continue;
        const rx = 0.48 + r() * 0.20, rz = 0.34 + r() * 0.15;
        const stoneYaw = yaw + (r() - 0.5) * 0.45;
        const col = hex(stoneCols[Math.floor(r() * stoneCols.length)], 0.82 + r() * 0.10);
        if (!compact) addFlatStone(decal, px, pz, rx * 1.24, rz * 1.24, stoneYaw, 0.022, hex('#4e4635', 0.42), 5, r);
        addFlatStone(decal, px, pz, rx, rz, stoneYaw, 0.025, col, 5, r);
        if (!compact) {
          for (let k = 0; k < 2; k++) {
            const side = k ? 1 : -1;
            const qx = px + nx * side * (0.45 + r() * 0.42) + ux * (r() - 0.5) * 0.65;
            const qz = pz + nz * side * (0.45 + r() * 0.42) + uz * (r() - 0.5) * 0.65;
            if (!safePathPt(qx, qz, 0.32)) continue;
            addFlatStone(decal, qx, qz, 0.15 + r() * 0.09, 0.12 + r() * 0.07, r() * TAU, 0.025, hex(pebCols[k], 0.62), 3, r);
          }
        }
      }
    }
  }
  // Subtle mossy stepping clusters at the 4 open river-to-jungle corridor entries
  if (!compact) {
    for (const [fx, fz] of [[-12.5, -5.5], [5.5, 12.5], [-5.5, -12.5], [12.5, 5.5]]) {
      if (!safePathPt(fx, fz, 0.4)) continue;
      for (let k = 0; k < 3; k++) {
        const ang = k * TAU / 3 + 0.4, sx = fx + Math.cos(ang) * 0.72, sz = fz + Math.sin(ang) * 0.72;
        if (safePathPt(sx, sz, 0.35)) addFlatStone(decal, sx, sz, 0.36, 0.25, ang, 0.024, hex('#a59e88', 0.68), 5, r);
      }
    }
  }
}

/** Pure procedural builder for r147 base building decorative details (fountain columns, core obelisks, banners, gate pilasters & plaza inlays). */
export function buildBaseDecorDetails({ addChunk, decal, compact = false, viewerTeam = 'blue' }) {
  for (const team of ['blue', 'red']) {
    const s = team === 'blue' ? 1 : -1;
    const paletteTeam = relativeTeam(team, viewerTeam), tc = TEAM[paletteTeam], gold = '#e4ba52', stoneTrim = '#ded8c6';
    const corePos = MAP.cores[team], fntPos = MAP.fountains[team];
    const baseChunk = addChunk(corePos.x, corePos.y, 16);
    const fntChunk = addChunk(fntPos.x, fntPos.y, 10);

    // 1. Fountain sanctuary flanking brazier columns & corner monument stele (strictly outside DAIS_R = 5.6)
    const fntCols = compact
      ? [{ x: -59.0 * s, z: 59.0 * s, wide: true, h: 2.80 }]
      : [
          { x: -58.8 * s, z: 48.0 * s, wide: false, h: 2.20 },
          { x: -48.0 * s, z: 58.8 * s, wide: false, h: 2.20 },
          { x: -59.0 * s, z: 59.0 * s, wide: true,  h: 2.85 },
        ];
    for (const p of fntCols) {
      const yaw = Math.atan2(fntPos.x - p.x, fntPos.y - p.z);
      addSanctuaryPillar(fntChunk, p.x, p.z, yaw, paletteTeam, { height: p.h, banner: !compact || p.wide, lantern: true, wide: p.wide });
    }
    // Low carved stone courtyard wall plinths along perimeter sides (clear of fountain dais & top/bot lanes)
    if (!compact) {
      for (const [cx, cz, ry] of [[-59.2 * s, 44.2 * s, Math.PI / 2], [-44.2 * s, 59.2 * s, 0]]) {
        fntChunk.resetStyle().at(M.trs(cx, 0, cz, ry, 1));
        fntChunk.mat(MAT.rock).color('#9f9a8e'); addOpenBox(fntChunk, 4.4, 0.40, 0.58, 0, 0, 0);
        fntChunk.mat(MAT.metal).color(gold); addOpenBox(fntChunk, 4.1, 0.07, 0.64, 0, 0.40, 0);
        fntChunk.at(null).resetStyle();
      }
    }

    // 2. Core crystal sanctuary obelisks with draped team banners (4 lane-clear cardinal positions)
    const coreObelisks = compact
      ? [[-47.0 * s, 41.3 * s]]
      : [[-47.0 * s, 41.3 * s], [-41.3 * s, 47.0 * s], [-52.7 * s, 47.4 * s], [-47.4 * s, 52.7 * s]];
    for (const [ox, oz] of coreObelisks) {
      const yaw = Math.atan2(corePos.x - ox, corePos.y - oz);
      addSanctuaryPillar(baseChunk, ox, oz, yaw, paletteTeam, { height: 2.35, banner: true, lantern: true, wide: false });
    }

    // 3. Base lane-gate guardian lantern pilasters framing Top / Mid / Bot base thresholds
    if (!compact) {
      const gatePosts = [
        [-46.8 * s, 36.2 * s], [-42.0 * s, 36.2 * s],
        [-36.2 * s, 46.8 * s], [-36.2 * s, 42.0 * s],
      ];
      for (const [gx, gz] of gatePosts) {
        const gc = addChunk(gx, gz, 2.5);
        const yaw = Math.atan2(corePos.x - gx, corePos.y - gz);
        addSanctuaryPillar(gc, gx, gz, yaw, paletteTeam, { height: 1.78, banner: false, lantern: true, wide: false });
      }
    }

    // 4. Base plaza ceremonial floor decals (core sanctuary rings, compass ticks, fountain->core processional runner)
    const y = 0.022;
    decal.resetStyle();
    decal.color(hex(gold, 0.72)).ring(4.12, 4.38, compact ? 12 : 24, corePos.x, y, corePos.y);
    if (!compact) decal.color(hex(tc, 0.56)).ring(5.26, 5.48, 24, corePos.x, y, corePos.y);
    if (!compact) {
      decal.color(hex(stoneTrim, 0.52));
      for (let i = 0; i < 8; i++) {
        const a = i * TAU / 8;
        decal.line(
          corePos.x + Math.cos(a) * 4.44, corePos.y + Math.sin(a) * 4.44,
          corePos.x + Math.cos(a) * 5.20, corePos.y + Math.sin(a) * 5.20,
          0.16, y + 0.001,
        );
      }
    }
    // Sanctuary threshold medallion bridging the fountain dais and core sanctuary ring
    const mx = (fntPos.x + corePos.x) * 0.5, mz = (fntPos.y + corePos.y) * 0.5;
    decal.color(hex(gold, 0.68)).ring(0.74, 0.96, 12, mx, y + 0.001, mz);
    decal.color(hex(tc, 0.45)).ring(0, 0.72, 12, mx, y, mz);
    decal.color(hex(stoneTrim, 0.62)).ring(0, 0.34, 4, mx, y + 0.002, mz);
    // Double-bordered stone & team threshold inlays at top / mid / bot base exits
    if (!compact) {
      const thresholds = [
        [-54.8 * s, 38.2 * s, -49.2 * s, 38.2 * s],
        [-38.2 * s, 54.8 * s, -38.2 * s, 49.2 * s],
        [-42.0 * s, 37.8 * s, -37.8 * s, 42.0 * s],
      ];
      for (const [ax, az, bx, bz] of thresholds) {
        decal.color(hex('#6d695e', 0.55)).line(ax, az, bx, bz, 0.58, y);
        decal.color(hex(gold, 0.58)).line(ax, az, bx, bz, 0.16, y + 0.001);
        decal.color(hex(tc, 0.70)).ring(0, 0.36, 4, (ax + bx) * 0.5, y + 0.002, (az + bz) * 0.5);
      }
    }
  }
}

/** Build all r147 procedural map details, automatically respecting the remaining triangle budget (<= 90000 total). */
export function buildMapDetailGeometry({ bound = MAP.bound, budget = Infinity, compact = false, viewerTeam = 'blue' } = {}) {
  const buildPass = (useCompact) => {
    const CH = 24;
    const riverMap = new Map(), riverGrassMap = new Map(), baseMap = new Map(), grassMap = new Map();
    const riverDecal = new Geo(), jungleDecal = new Geo(), baseDecal = new Geo();
    const getChunk = (map, x, z, pad) => {
      const key = `${Math.floor((x + EXTENT) / CH)},${Math.floor((z + EXTENT) / CH)}`;
      let c = map.get(key);
      if (!c) map.set(key, c = { geo: new Geo(), x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity });
      c.x0 = Math.min(c.x0, x - pad); c.x1 = Math.max(c.x1, x + pad);
      c.z0 = Math.min(c.z0, z - pad); c.z1 = Math.max(c.z1, z + pad);
      return c.geo;
    };
    const addRiver = (x, z, pad = 1.5) => getChunk(riverMap, x, z, pad);
    const addRiverGrass = (x, z, pad = 1.2) => getChunk(riverGrassMap, x, z, pad);
    const addBase = (x, z, pad = 2.5) => getChunk(baseMap, x, z, pad);
    const addGrass = (x, z, pad = 1.2) => getChunk(grassMap, x, z, pad);
    buildRiverBridgeAndShoreDetails({ addChunk: addRiver, addGrassChunk: addRiverGrass, decal: riverDecal, bound, compact: useCompact });
    buildGrassLayerDetails({ addGrassChunk: addGrass, compact: useCompact });
    buildJunglePathDecals({ decal: jungleDecal, compact: useCompact });
    buildBaseDecorDetails({ addChunk: addBase, decal: baseDecal, compact: useCompact, viewerTeam });

    const sumMap = m => [...m.values()].reduce((n, c) => n + c.geo.count / 3, 0);
    const riverMeshTris = sumMap(riverMap);
    const riverGrassTris = sumMap(riverGrassMap);
    const grassLayerTris = sumMap(grassMap);
    const baseMeshTris = sumMap(baseMap);
    const riverDecalTris = riverDecal.count / 3;
    const jungleDecalTris = jungleDecal.count / 3;
    const baseDecalTris = baseDecal.count / 3;
    const counts = {
      river: riverMeshTris + riverGrassTris + riverDecalTris,
      grass: grassLayerTris,
      jungleDecal: jungleDecalTris,
      base: baseMeshTris + baseDecalTris,
      total: riverMeshTris + riverGrassTris + grassLayerTris + baseMeshTris + riverDecalTris + jungleDecalTris + baseDecalTris,
    };
    return { riverMap, riverGrassMap, baseMap, grassMap, riverDecal, jungleDecal, baseDecal, counts, compact: useCompact };
  };
  let res = buildPass(compact);
  if (!compact && Number.isFinite(budget) && res.counts.total > budget) {
    res = buildPass(true);
  }
  if (Number.isFinite(budget) && res.counts.total > budget) {
    const empty = {
      riverMap: new Map(), riverGrassMap: new Map(), baseMap: new Map(), grassMap: new Map(),
      riverDecal: new Geo(), jungleDecal: new Geo(), baseDecal: new Geo(),
      counts: { river: 0, grass: 0, jungleDecal: 0, base: 0, total: 0 }, compact: true,
    };
    return empty;
  }
  return res;
}

// Bake just the new tree into the same channel used by addGrassTuft.
// Height is relative to the planting surface, including raised walls.
export function addWindTree(geo, x, y, z, size, random, segments) {
  const start = geo.n;
  addTree(geo, x, y, z, size, random, segments);
  applyTreeWind(geo, start, y, size);
}

function applyTreeWind(geo, start, y, size) {
  const wind = .75 * size;
  for (let i = start; i < geo.n; i += VERTEX_STRIDE) {
    const windByHeight = smooth(.95, 3, (geo.buf[i + 1] - y) / size);
    if (windByHeight > 0) geo.buf[i + 9] = 2 + wind * windByHeight;
  }
}

const MESH_UNIFORMS = ['uWind', 'uGrassWind', 'uAtmo', 'uCloth[0]', 'uClothActive', 'uVP', 'uM', 'uTint', 'uAdd', 'uMode', 'uEye', 'uTime', 'uViewport', 'uTeamCol', 'uTeamMix', 'uFlash', 'uShadowMap', 'uLightVP', 'uShadowStrength', 'uShadowTexel', 'uShadowPcf', 'uShadowBias', 'uNormalBias', 'uShadowRadius'];
const SHADOW_UNIFORMS = ['uWind', 'uGrassWind', 'uCloth[0]', 'uClothActive', 'uLightVP', 'uM', 'uTime'];
const OUTLINE_UNIFORMS = ['uCloth[0]', 'uClothActive', 'uVP', 'uM', 'uViewport', 'uProjY', 'uOutlinePx', 'uTint', 'uAdd', 'uEye', 'uTeamCol', 'uTeamMix', 'uOutlineCol', 'uFlash'];
const OUTLINE_COLOR = new Float32Array(OUTLINE_DEFAULTS.color);

// ---- Projectile 3D presentation (GAP-558 / GAP-559 / GAP-560, orig projectiles @881407, @888936) ----
export const PROJECTILE_MAX_ANCHOR_HEIGHT = 3.2; // orig @888936: a.y + min(height * .5, 3.2)
// GAP-561/562 (orig projectiles @881434, @881496, @888936): per-type echoes and dual ribbon.
// These local visual tiers tune density and width; they are not projectile simulation values.
export const PROJECTILE_DEFS = Object.freeze({
  arrow:  Object.freeze({ id: 'arrow',  mesh: 'arrow',  scale: 1.00, arc: 0.18, yawSpin: 0.0,  rollSpeed: 10.0, glowScale: 0.90, trailW: 0.14, echoes: 3, echoGap: .045, ribbonWidth: .14, tail: '#ffc36a', tail2: '#fff2cf' }),
  orb:    Object.freeze({ id: 'orb',    mesh: 'orb',    scale: 1.00, arc: 0.12, yawSpin: 5.5,  rollSpeed: 3.5,  glowScale: 1.35, trailW: 0.22, echoes: 2, echoGap: .075, ribbonWidth: .22, tail: '#55c4fa', tail2: '#d8f6ff' }),
  tower:  Object.freeze({ id: 'tower',  mesh: 'tower',  scale: 1.25, arc: 0.15, yawSpin: 4.0,  rollSpeed: 6.0,  glowScale: 1.50, trailW: 0.28, echoes: 1, echoGap: .12,  ribbonWidth: .28, tail: '#dba84e', tail2: '#fff4d4' }),
  core:   Object.freeze({ id: 'core',   mesh: 'core',   scale: 1.55, arc: 0.20, yawSpin: 4.5,  rollSpeed: 5.0,  glowScale: 1.80, trailW: 0.36, echoes: 1, echoGap: .14,  ribbonWidth: .36, tail: '#a480df', tail2: '#f9e9ff' }),
  siege:  Object.freeze({ id: 'siege',  mesh: 'siege',  scale: 1.20, arc: 0.55, yawSpin: 3.0,  rollSpeed: 7.5,  glowScale: 1.15, trailW: 0.24, echoes: 2, echoGap: .09,  ribbonWidth: .24, tail: '#e38448', tail2: '#ffd8a1' }),
  dagger: Object.freeze({ id: 'dagger', mesh: 'dagger', scale: 0.95, arc: 0.08, yawSpin: 14.0, rollSpeed: 0.0,  glowScale: 0.95, trailW: 0.14, echoes: 4, echoGap: .035, ribbonWidth: .14, tail: '#9a68ed', tail2: '#f1cdff' }),
  bolt:   Object.freeze({ id: 'bolt',   mesh: 'bolt',   scale: 0.85, arc: 0.14, yawSpin: 0.0,  rollSpeed: 8.0,  glowScale: 1.05, trailW: 0.16, echoes: 0, echoGap: 0,    ribbonWidth: .16, tail: '#b89060', tail2: '#fff0c7' }),
});

export function resolveProjectileDef(fx, source = null) {
  const key = fx?.projType || fx?.style || fx?.mesh;
  if (key && Object.hasOwn(PROJECTILE_DEFS, key)) return PROJECTILE_DEFS[key];
  if (source?.type === 'core') return PROJECTILE_DEFS.core;
  if (source?.type === 'tower') return PROJECTILE_DEFS.tower;
  if (source?.type === 'hero') {
    if (source.heroId === 'marksman') return PROJECTILE_DEFS.arrow;
    if (source.heroId === 'mage') return PROJECTILE_DEFS.orb;
    if (source.heroId === 'assassin') return PROJECTILE_DEFS.dagger;
    return PROJECTILE_DEFS.bolt;
  }
  if (source?.type === 'minion' && source.variant === 'siege') return PROJECTILE_DEFS.siege;
  if ((fx?.radius || 0) >= 0.35) return PROJECTILE_DEFS.core;
  return PROJECTILE_DEFS.bolt;
}

export function buildProjectileGeo(type = 'bolt') {
  const g = new Geo();
  const white = [1, 1, 1, 0.72], hot = [1, 1, 1, 0.95], trim = [0.86, 0.90, 0.96, 0.55];
  if (type === 'arrow') {
    // Sleek arrow along +Z: shaft + sharp cone head + crossed fletchings
    g.color(trim).at(M.chain(M.translate(0, 0, -0.45), M.rotX(Math.PI / 2))).cyl(0.024, 0.022, 0.78, 6).at(null);
    g.color(hot).at(M.chain(M.translate(0, 0, 0.32), M.rotX(Math.PI / 2))).cyl(0.075, 0.002, 0.24, 6).at(null);
    g.color(white)
      .quad([0, -0.09, -0.48], [0, 0.09, -0.48], [0, 0.04, -0.24], [0, -0.04, -0.24])
      .quad([-0.09, 0, -0.48], [0.09, 0, -0.48], [0.04, 0, -0.24], [-0.04, 0, -0.24]);
  } else if (type === 'orb') {
    // Faceted resonant orb + tilted energy halo ring
    g.color(hot).sphere(0.19, 0.19, 0.22, 0, 0, 0, 8, 5);
    g.color(trim).at(M.rotX(Math.PI * 0.35)).ring(0.21, 0.29, 10, 0, 0, 0).at(null);
  } else if (type === 'tower') {
    // Heavy double-ended crystal lance along +Z
    g.color(hot).at(M.chain(M.translate(0, 0, 0.0), M.rotX(Math.PI / 2))).cyl(0.14, 0.004, 0.52, 6).at(null);
    g.color(white).at(M.chain(M.translate(0, 0, 0.0), M.rotX(-Math.PI / 2))).cyl(0.14, 0.02, 0.42, 6).at(null);
    g.color(trim).at(M.rotX(Math.PI / 2)).ring(0.15, 0.24, 8, 0, 0, 0).at(null);
  } else if (type === 'core') {
    // Large starfall prism bolt with twin fins
    g.color(hot).at(M.chain(M.translate(0, 0, -0.05), M.rotX(Math.PI / 2))).cyl(0.18, 0.005, 0.64, 6).at(null);
    g.color(white).at(M.chain(M.translate(0, 0, -0.05), M.rotX(-Math.PI / 2))).cyl(0.18, 0.03, 0.46, 6).at(null);
    g.color(trim).at(M.rotX(Math.PI / 2)).ring(0.20, 0.32, 8, 0, 0, 0).at(null);
  } else if (type === 'siege') {
    // Lobbed siege stone/fire shot
    g.color(white).sphere(0.23, 0.21, 0.23, 0, 0, 0, 8, 5);
    g.color(hot).at(M.rotZ(0.45)).ring(0.18, 0.27, 8, 0, 0, 0).at(null);
  } else if (type === 'dagger') {
    // Flat spinning throwing blade along +Z
    g.color(hot).box(0.05, 0.02, 0.52, 0, -0.01, 0.08);
    g.color(trim).box(0.22, 0.03, 0.05, 0, -0.015, -0.14);
    g.color(white).box(0.05, 0.03, 0.16, 0, -0.015, -0.24);
  } else {
    // Default streamlined bolt along +Z
    g.color(hot).at(M.chain(M.translate(0, 0, -0.04), M.rotX(Math.PI / 2))).cyl(0.10, 0.003, 0.42, 6).at(null);
    g.color(white).at(M.chain(M.translate(0, 0, -0.04), M.rotX(-Math.PI / 2))).cyl(0.10, 0.015, 0.30, 6).at(null);
  }
  return g;
}

export function isEntityVisibleToTeam(e, team = 'blue') {
  if (!e) return false;
  if (e.team === team) return true;
  if (e.visibleTo && e.visibleTo[team] === false) return false;
  if (e.visible === false && e.visibleTo?.[team] !== true) return false;
  if (e.invisibleTimer > 0) return false;
  return true;
}

// GAP-559: mirrors sim.js _updateVisibility (hero/core 13, tower 11, minion 9 + bush 2.2 / same-bush) when world.pointVisible is absent.
export function isPointVisibleToTeam(world, team = 'blue', x = 0, y = 0) {
  if (typeof world?.pointVisible === 'function') return !!world.pointVisible(team, x, y);
  const entities = world?.entities;
  if (!Array.isArray(entities) || !entities.length) return false;
  const bushes = MAP.bushes || [];
  const bushIdx = bushes.findIndex(poly => inside(x, y, poly));
  for (const a of entities) {
    if (!a?.alive || a.team !== team) continue;
    const sight = (a.type === 'hero' || a.type === 'core') ? 13 : a.type === 'tower' ? 11 : 9;
    const d = Math.hypot(a.x - x, a.y - y);
    if (d > sight) continue;
    if (bushIdx < 0 || d <= 2.2 || inside(a.x, a.y, bushes[bushIdx])) return true;
  }
  return false;
}

// GAP-559 (orig projectiles @888936): draw only if ally team OR owner visible OR pointVisible.
export function isProjectileVisible(fx, world, playerTeam = 'blue', pos = null, owner = null) {
  if (!fx) return false;
  if (fx.team === playerTeam) return true;
  let src = owner;
  if (!src && world?.entities) {
    const oid = fx.ownerId ?? fx.sourceId ?? fx.unitId;
    if (oid != null) src = world.entities.find(e => e.id === oid) || null;
  }
  if (src && isEntityVisibleToTeam(src, playerTeam)) return true;
  const px = pos ? pos.x : (fx.pos?.x ?? fx.x ?? 0);
  const pz = pos ? (pos.z ?? pos.y ?? 0) : (fx.pos?.y ?? fx.pos?.z ?? fx.y ?? 0);
  return isPointVisibleToTeam(world, playerTeam, px, pz);
}

function entityRenderHeight(e, modelHeight = null) {
  if (!e) return 2.5;
  if (Number.isFinite(e.height) && e.height > 0) return e.height;
  if (e.type === 'hero') return HERO_SPECS[e.heroId] ? computeHeroWorldScale(HERO_SPECS[e.heroId], e.heroId).worldHeight : HERO_HEIGHT;
  if (e.type === 'tower') return 6.9;
  if (e.type === 'core') return 7.6;
  if (e.type === 'minion' || e.type === 'monster') return (modelHeight?.(e) || 2.3) * fieldUnitScale(e.type, e.variant);
  return 2.5;
}

function projectileArcLift(T, dist, arc) {
  return arc > 0 ? 4 * T * (1 - T) * (1.6 + dist * 0.16) * arc : 0;
}
function projectilePitch(T, startY, endY, dist, arc) {
  const dy = (endY - startY) + (arc > 0 ? 4 * (1 - 2 * T) * (1.6 + dist * 0.16) * arc : 0);
  return -Math.atan2(dy, Math.max(dist, 1e-4));
}
function projectilePoint(pose, T) {
  return {
    x: lerp(pose.fromX, pose.toX, T),
    y: lerp(pose.startY, pose.endY, T) + projectileArcLift(T, pose.dist, pose.arc),
    z: lerp(pose.fromZ, pose.toZ, T),
  };
}

// GAP-558 & GAP-560 (orig projectiles @888936): prevPos->pos interpolation, start->target anchor height, arc parabola, scale-in, yaw/pitch/spin/roll.
export function computeProjectilePose(fx, { alpha = 1, prevPos = null, source = null, target = null, attachPoints = null, def = null, modelHeight = null } = {}) {
  const interp = clamp(Number.isFinite(alpha) ? alpha : 1, 0, 1);
  const maxLife = Math.max(1e-4, fx.maxLife || fx.duration || 0.45);
  const rawLife = fx.life ?? maxLife;
  const age = fx.age != null ? Math.max(0, fx.age) : Math.max(0, maxLife - rawLife);
  const tCur = fx.t != null ? clamp(fx.t, 0, 1) : clamp(1 - rawLife / maxLife, 0, 1);
  const fromX = fx.fromX ?? fx.startX ?? fx.x ?? 0;
  const fromZ = fx.fromY ?? fx.startY ?? fx.y ?? 0;
  const toX = fx.toX ?? target?.x ?? fx.pos?.x ?? fromX;
  const toZ = fx.toY ?? target?.y ?? fx.pos?.y ?? fromZ;
  const dist = Math.hypot(toX - fromX, toZ - fromZ);

  let x, z, T;
  if (fx.pos) {
    const curX = fx.pos.x, curZ = fx.pos.y ?? fx.pos.z ?? fromZ;
    const prev = fx.prevPos || prevPos;
    x = prev ? lerp(prev.x, curX, interp) : curX;
    z = prev ? lerp(prev.y ?? prev.z ?? curZ, curZ, interp) : curZ;
    T = fx.t != null ? clamp(fx.t, 0, 1) : (dist > 1e-4 ? clamp(Math.hypot(x - fromX, z - fromZ) / dist, 0, 1) : tCur);
  } else {
    const curX = lerp(fromX, toX, tCur), curZ = lerp(fromZ, toZ, tCur);
    if (prevPos) {
      x = lerp(prevPos.x, curX, interp);
      z = lerp(prevPos.y ?? prevPos.z ?? curZ, curZ, interp);
      T = prevPos.t != null ? clamp(lerp(prevPos.t, tCur, interp), 0, 1)
        : (dist > 1e-4 ? clamp(Math.hypot(x - fromX, z - fromZ) / dist, 0, 1) : tCur);
    } else {
      x = curX; z = curZ; T = tCur;
    }
  }

  const pDef = def || resolveProjectileDef(fx, source);
  const startGround = groundY(fromX, fromZ);
  const targetGround = groundY(toX, toZ);
  const muzzle = source?.id != null ? attachPoints?.get?.(source.id)?.muzzle : null;
  const srcH = source ? entityRenderHeight(source, modelHeight) : (Number.isFinite(fx.sourceHeight) ? fx.sourceHeight : 2.5);
  const startY = Number.isFinite(fx.fromH) ? fx.fromH
    : Number.isFinite(fx.startH) ? fx.startH
    : muzzle ? muzzle[1]
    : source?.type === 'core' ? startGround + 5.6
    : source?.type === 'tower' ? startGround + 4.8
    : startGround + Math.min(srcH * 0.55, PROJECTILE_MAX_ANCHOR_HEIGHT);

  const tgtH = target ? entityRenderHeight(target, modelHeight) : (Number.isFinite(fx.targetHeight) ? fx.targetHeight : 2.5);
  // orig @888936: target anchor height = a.y + min(height * 0.5, 3.2)
  const endY = Number.isFinite(fx.toH) ? fx.toH
    : (targetGround + Math.min(tgtH * 0.5, PROJECTILE_MAX_ANCHOR_HEIGHT));

  const arc = fx.arc != null ? Math.max(0, Number(fx.arc) || 0) : (pDef.arc || 0);
  // orig @888936: 4 * T * (1 - T) * (1.6 + dist * 0.16) * arc
  const arcLift = projectileArcLift(T, dist, arc);
  const y = lerp(startY, endY, T) + arcLift;

  const dx = toX - fromX, dz = toZ - fromZ;
  const yaw = (dx * dx + dz * dz) > 1e-8 ? Math.atan2(dx, dz) : 0;
  const pitch = projectilePitch(T, startY, endY, dist, arc);
  // orig @888936: scale-in min(1, age * 12 + .3)
  const scaleIn = Math.min(1, age * 12 + 0.3);
  const yawSpinRate = fx.yawSpin ?? pDef.yawSpin ?? 0;
  const rollRate = fx.roll != null ? null : (fx.rollSpeed ?? pDef.rollSpeed ?? 0);
  const yawSpin = yawSpinRate * age;
  const roll = rollRate == null ? fx.roll : rollRate * age;
  const radiusScale = clamp((fx.radius || 0.22) / 0.22, 0.75, 1.8);
  const scale = pDef.scale * radiusScale * scaleIn;

  return {
    x, y, z, T, age, dist, startY, endY, arc, arcLift,
    yaw, pitch, yawSpin, roll, scaleIn, scale, def: pDef,
    fromX, fromZ, toX, toZ, maxLife, yawSpinRate, rollRate,
  };
}

function projectileTrailHeadT(pose) {
  const dx = pose.toX - pose.fromX, dz = pose.toZ - pose.fromZ;
  const distSq = dx * dx + dz * dz;
  if (distSq < 1e-8) return pose.T;
  const projectedT = ((pose.x - pose.fromX) * dx + (pose.z - pose.fromZ) * dz) / distSq;
  // An explicit fx.t can be ahead of interpolated fx.pos; never sample past
  // the rendered head. Ignore round-off from projecting an on-curve point.
  return projectedT + 1e-8 < pose.T ? Math.max(0, projectedT) : pose.T;
}

// GAP-561: sample the same resolved trajectory behind the interpolated head.
export function computeProjectileEchoes(pose, def = pose?.def) {
  const echoes = [];
  if (!Number.isFinite(pose?.T) || !(def?.echoes > 0) || !(def.echoGap > 0)) return echoes;
  const headT = projectileTrailHeadT(pose);
  for (let k = 0; k < def.echoes; k++) {
    const T = headT - (k + 1) * def.echoGap;
    const alpha = .85 - k * .25;
    if (T < 0 || alpha <= 0) break;
    const age = Math.max(0, pose.age - (pose.T - T) * pose.maxLife);
    const scaleIn = Math.min(1, age * 12 + .3);
    echoes.push({
      ...projectilePoint(pose, T), T, alpha, age, scaleIn,
      yaw: pose.yaw,
      pitch: projectilePitch(T, pose.startY, pose.endY, pose.dist, pose.arc),
      yawSpin: pose.yawSpinRate * age,
      roll: pose.rollRate == null ? pose.roll : pose.rollRate * age,
      scale: pose.scale / pose.scaleIn * scaleIn * (.90 - k * .12),
    });
  }
  return echoes;
}

// GAP-562: retain a legacy single-color trail for defs without a secondary color.
export function resolveProjectileRibbon(def, color) {
  const width = def?.ribbonWidth ?? def?.trailW ?? 0;
  if (!(width > 0)) return null;
  return {
    width,
    tail: def.tail || color || '#ffffff',
    inner: def.tail2 ? { width: width * .45, color: def.tail2 } : null,
  };
}

// Shared GL plumbing for the battlefield renderer and the hero-select stage.
function rendererContext(canvas, attrs) {
  return canvas.getContext('webgl2', { antialias: true, alpha: false, depth: true, stencil: false, powerPreference: 'high-performance', ...attrs });
}
class GLBase {
  constructor(canvas, attrs) {
    this.canvas = canvas;
    const gl = this.gl = rendererContext(canvas, attrs);
    if (!gl) throw new Error('WebGL2 unavailable');
    this.meshP = program(gl, MESH_VS, MESH_FS, MESH_UNIFORMS);
    this.outlineP = program(gl, OUTLINE_VS, OUTLINE_FS, OUTLINE_UNIFORMS);
    this.dummyShadowTex = createDummyShadowTex(gl);
    this.lightVP = M.ident();
    this._shadowState = { active: false, tex: this.dummyShadowTex, strength: 0, texel: 1, pcf: 0 };
    this._shadowPass = false;
    this._atmoVec = new Float32Array(4);
    this.outlineEnabled = true;
    this.outlinePx = OUTLINE_DEFAULTS.px;
    this.projY = 1 / Math.tan(CAMERA_FOV / 2);
    this.rootMatrix = M.ident(); this.bodyMatrix = M.ident(); this.partMatrix = M.ident();
    this._rotBuf = M.ident(); this._localBuf = M.ident(); this._offBuf = M.ident();
    this._heroRootBuf = M.ident(); this._extraBuf = M.ident();
    this._jointMats = Object.fromEntries(HERO_JOINTS.map(j => [j, new Float32Array(16)]));
    this.view = M.ident(); this.ivp = M.ident();
    this.models = new Map(); this.vp = M.ident(); this.eye = [0, 10, 10];
  }
  _bindShadowUniforms(u) {
    if (!u || u.uShadowMap === undefined) return;
    const gl = this.gl, sh = this._shadowState;
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, sh.tex || this.dummyShadowTex);
    gl.uniform1i(u.uShadowMap, 4);
    gl.uniformMatrix4fv(u.uLightVP, false, this.lightVP);
    gl.uniform1f(u.uShadowStrength, sh.active ? sh.strength : 0);
    gl.uniform2f(u.uShadowTexel, sh.texel, sh.texel);
    gl.uniform1i(u.uShadowPcf, sh.pcf);
    gl.uniform1f(u.uShadowBias, sh.bias ?? 0);
    gl.uniform1f(u.uNormalBias, sh.normalBias ?? 0);
    gl.uniform1f(u.uShadowRadius, sh.radius ?? 1);
    gl.activeTexture(gl.TEXTURE0);
  }
  _model(key, build, { outline = false } = {}) {
    let m = this.models.get(key);
    if (!m) {
      const src = build();
      const meshes = Object.fromEntries(Object.entries(src.groups).map(([k, g]) => [k, g.count ? mesh(this.gl, g, { outline, indexedUnit: true }) : null]));
      const extraMeshes = src.extras ? Object.fromEntries(Object.entries(src.extras).map(([k, g]) => [k, g.count ? mesh(this.gl, g, { outline, indexedUnit: true }) : null])) : null;
      m = { ...src, hasOutline: outline, meshes, extraMeshes };
      m.drawCalls = Object.values(m.meshes).filter(Boolean).length;
      this.models.set(key, m);
    }
    return m;
  }
  _meleeMinionAsset(team) {
    return this._minionAsset('melee', team);
  }
  _rangedMinionAsset(team) {
    return this._minionAsset('ranged', team);
  }
  _minionAsset(variant, team) {
    if (!(this.models instanceof Map)) this.models = new Map();
    const faction = team === 'red' ? 'red' : 'blue';
    const key = `minion:${variant}:blender:${faction}`;
    if (this.models.has(key)) return this.models.get(key);
    const assets = globalThis.BlenderAssetsExtra;
    if (!assets?.load) { this.models.set(key, null); return null; }
    let data;
    try { data = assets.load(`${variant}Minion${faction === 'red' ? 'Red' : 'Blue'}`); }
    catch { this.models.set(key, null); return null; }
    if (!(data instanceof Float32Array) || !data.length || data.length % VERTEX_STRIDE) {
      this.models.set(key, null);
      return null;
    }
    if (!this.gl || typeof this.gl.createVertexArray !== 'function') {
      this.models.set(key, null);
      return null;
    }
    const model = { rig: 'rigid-minion', variant, team: faction, teamBaked: true, mesh: mesh(this.gl, data, { indexedUnit: true }), drawCalls: 1 };
    this.models.set(key, model);
    return model;
  }
  _useMesh(mode = 0) {
    const gl = this.gl, P = this.meshP; gl.useProgram(P.p); gl.uniformMatrix4fv(P.u.uVP, false, this.vp); gl.uniform3fv(P.u.uEye, this.eye); gl.uniform1i(P.u.uMode, mode);
    gl.uniform1f(P.u.uTime, this.clock); gl.uniform2f(P.u.uViewport, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.uniform4f(P.u.uTint, 1, 1, 1, 1); gl.uniform3f(P.u.uAdd, 0, 0, 0);
    gl.uniform3f(P.u.uTeamCol, 0.25, 0.56, 1.0); gl.uniform1f(P.u.uTeamMix, 0.0); gl.uniform1f(P.u.uFlash, 0.0);
    gl.uniform1f(P.u.uGrassWind, 0.0);
    gl.uniform4fv(P.u.uAtmo, this._atmoVec);
    this._bindShadowUniforms(P.u);
  }
  _meshMaterial(tint, add, flash, teamCol, teamMix) {
    const gl = this.gl, u = this.meshP.u;
    gl.uniform4fv(u.uTint, tint || WHITE);
    gl.uniform3fv(u.uAdd, add || ZERO);
    gl.uniform1f(u.uFlash, flash || 0);
    gl.uniform1f(u.uTeamMix, teamMix || 0);
    if (teamCol) gl.uniform3f(u.uTeamCol, teamCol[0], teamCol[1], teamCol[2]);
  }
  _draw(m, matrix, tint, add, flash = 0, teamCol = null, teamMix = 0, materialBound = false, count = null) {
    if (!m) return;
    const drawCount = count == null ? m.count : Math.min(m.count, Math.max(0, count | 0));
    if (!(drawCount > 0)) return;
    const gl = this.gl;
    if (this._shadowPass) {
      gl.uniformMatrix4fv(this.shadowP.u.uM, false, matrix);
      gl.bindVertexArray(m.vao);
      drawUnitTriangles(gl, m, drawCount);
      return;
    }
    if (!materialBound) this._meshMaterial(tint, add, flash, teamCol, teamMix);
    gl.uniformMatrix4fv(this.meshP.u.uM, false, matrix);
    gl.bindVertexArray(m.vao);
    drawUnitTriangles(gl, m, drawCount);
  }
  // Hierarchical 16-joint hero draw + backface-extruded screen-constant outline pass.
  _drawHero16(model, root, st, tint, add, flash = 0, teamCol = null, teamMix = 0, allowOutline = true, rimCol = null) {
    const shadowPass = !!this._shadowPass;
    const frame = st.heroFrame;
    let { targetPose, finalQ } = frame?.pose || {};
    if (!targetPose) {
      targetPose = applyPoseOverlay(evaluateHeroPose(model, st), { spawnT: st.spawnT, hitAmp: st.hitAmp });
      const targetQ = poseToQuats(targetPose);
      finalQ = targetQ;
      if (st.blendState) {
        const bs = st.blendState;
        if (!shadowPass || frame) {
          if (bs.curPose && bs.action !== targetPose.action) {
            bs.fromPose = bs.curPose;
            bs.blendDur = heroBlendDuration(model.id, targetPose.action);
            bs.blendT = 0;
            bs.action = targetPose.action;
          } else if (!bs.action) {
            bs.action = targetPose.action;
          }
        }
        if (bs.fromPose && bs.blendT < 1) finalQ = blendHeroPose(bs.fromPose, targetQ, bs.blendT);
        if (!shadowPass || frame) bs.curPose = finalQ;
      }
      if (frame) frame.pose = { targetPose, finalQ };
    }
    const P = model.pivots, parents = model.parents, G = model.meshes, W = this._jointMats;
    const rot = this._rotBuf, loc = this._localBuf, off = this._offBuf;
    const ho = finalQ.hipsOffset;
    // Apply optional bespoke root spin/backflip transforms (Jing Ke ult -120° spin, Li Guang s2 360° backflip arc)
    let effRoot = root;
    const spinY = targetPose.rootSpinY || 0;
    const flipX = targetPose.rootFlipX || 0;
    const flipZ = targetPose.flipOffZ || 0;
    const liftY = (model.id === 'marksman' && targetPose.action === 's2') ? (targetPose.liftY || 0) : 0;
    if (spinY || flipX || flipZ || liftY) {
      effRoot = this._heroRootBuf;
      effRoot.set(root);
      if (liftY || flipZ) M.mul(effRoot, M.translate(0, liftY, flipZ, off), effRoot);
      if (spinY) M.mul(effRoot, M.rotY(spinY, off), effRoot);
      if (flipX) M.mul(effRoot, M.pivot([0, model.spec?.hipY ?? 0.79, 0], M.rotX(flipX, rot), off), effRoot);
    }
    for (const j of model.joints) {
      const p = parents[j], piv = P[j];
      Q.toMat4(finalQ.quats[j], rot);
      M.pivot(piv, rot, loc);
      if (j === 'hips' && (ho[0] || ho[1] || ho[2])) {
        M.mul(M.translate(ho[0], ho[1], ho[2], off), loc, loc);
      }
      if (p) M.mul(W[p], loc, W[j]);
      else M.mul(effRoot, loc, W[j]);
    }
    // 原版 LU @1173179 / PU @1174718：收弓姿态的本地比例仅作用于弓握点及其附属弓臂/弦。
    if (model.id === 'marksman' && (finalQ.bowScale ?? 1) !== 1) {
      const k = finalQ.bowScale;
      M.mul(W.weaponL, M.pivot(P.weaponL, M.scale(k, k, k), loc), W.weaponL);
    }
    if (!shadowPass && st.attachId != null) {
      const leftWeapon = model.id === 'mage' || model.id === 'marksman';
      const record = {};
      for (const [name, spec] of Object.entries(ATTACH_POINTS)) {
        const joint = leftWeapon && (name === 'weapon' || name === 'muzzle') ? 'weaponL' : spec.joint;
        const piv = P[joint], o = spec.offset;
        const m = W[joint], x = piv[0] + o[0], y = piv[1] + o[1], z = piv[2] + o[2];
        record[name] = [
          m[0] * x + m[4] * y + m[8] * z + m[12],
          m[1] * x + m[5] * y + m[9] * z + m[13],
          m[2] * x + m[6] * y + m[10] * z + m[14],
        ];
      }
      (this.attachPoints ??= new Map()).set(st.attachId, record);
    }
    const cloth = st.cloth;
    const scale = Math.hypot(root[0],root[1],root[2]);
    const step = (rig, frame, index) => {
      const state = cloth[index] ??= {};
      const spheres = clothSpheres(rig, W, scale, state.spheres ??= []);
      return solveCloth(state, rig, frame, st.clothDt, st.t, st.phase || 0, st.move || 0, 1, spheres, index);
    };
    let palette = null;
    if (cloth) {
      if (frame?.palette) {
        palette = frame.palette;
        for (let i = 0; i < 3; i++) W['cape'+i].set(palette.subarray(16*(i+1),16*(i+2)));
      } else if (shadowPass && !frame) {
        palette = cloth.palette || null;
      } else {
        const anchor = model.id === 'tank' ? W.hips : W.torso;
        const main = step(CAPES[model.id], anchor, 0);
        palette = cloth.palette ??= new Float32Array(16 * model.cloth.slots);
        palette.set(anchor);
        for (let i=0; i<3; i++) {
          W['cape'+i].set(main[i]);
          palette.set(main[i],16*(i+1));
        }
        let offset = 64;
        for (const [i, rig] of model.cloth.rigs.entries()) {
          palette.set(W[rig.parent], offset);
          offset += 16;
          for (const mat of step(rig,W[rig.parent],i+1)) {
            palette.set(mat, offset);
            offset += 16;
          }
        }
        if (frame) frame.palette = palette;
      }
    }
    const uploadCloth = u => {
      this.gl.uniform1i(u.uClothActive, !!(cloth && palette));
      if (cloth && palette) this.gl.uniformMatrix4fv(u['uCloth[0]'], false, palette);
    };
    if (shadowPass) { if (this.shadowP) uploadCloth(this.shadowP.u); }
    else if (this.meshP) uploadCloth(this.meshP.u);
    // Prepare dynamic extra sub-meshes (Jing Ke unrolling Dukang map scroll; Li Guang bending recurve bow limbs, taut bowstring & nocked arrow)
    const extraDraws = [];
    const EM = model.extraMeshes;
    if (EM && model.id === 'assassin' && (targetPose.furlScale || 0) > 0.01) {
      const s = model.spec || HERO_SPECS.assassin;
      const fs = targetPose.furlScale, fu = clamp(targetPose.furlUnroll || 0, 0, 1);
      const { rows: R, span: S } = ASSASSIN_SCROLL_SPEC;
      const fBase = M.chain(W.foreL, M.translate(-s.shoulderX, s.handY - 0.02, 0.04), M.scale(fs, fs, fs));
      if (EM.furlTop) extraDraws.push({ mesh: EM.furlTop, mat: fBase });
      const curvePt = v => [0, -v * S, 0.05 + 0.30 * Math.sin(v * Math.PI * 0.55)];
      const h = fu * R, idx = Math.min(R - 1, Math.floor(h)), frac = h - idx;
      const pA = curvePt(idx / R), pB = curvePt((idx + 1) / R);
      const curTip = [lerp(pA[0], pB[0], frac), lerp(pA[1], pB[1], frac), lerp(pA[2], pB[2], frac)];
      for (let r = 0; r < R; r++) {
        const rm = EM[`furlRow${r}`]; if (!rm) continue;
        const rp = (r + 1) <= h ? curvePt((r + 1) / R) : curTip;
        extraDraws.push({ mesh: rm, mat: M.mul(fBase, M.translate(rp[0], rp[1], rp[2])) });
      }
      if (EM.furlBot) extraDraws.push({ mesh: EM.furlBot, mat: M.mul(fBase, M.translate(curTip[0], curTip[1], curTip[2])) });
    } else if (EM && model.id === 'marksman') {
      const s = model.spec || HERO_SPECS.marksman;
      const B = MARKSMAN_BOW_SPEC;
      const bx = -s.shoulderX, by = s.handY, bz = 0.04;
      const bendRad = (targetPose.bowBendDeg || 0) * DEG;
      const draw = targetPose.bowDraw || 0;
      const mUpLocal = M.pivot([bx, by, bz + B.limbPivotZ], M.rotX(-bendRad));
      const mDnLocal = M.pivot([bx, by, bz - B.limbPivotZ], M.rotX(bendRad));
      if (EM.bowUp) extraDraws.push({ mesh: EM.bowUp, mat: M.mul(W.weaponL, mUpLocal) });
      if (EM.bowDn) extraDraws.push({ mesh: EM.bowDn, mat: M.mul(W.weaponL, mDnLocal) });
      // Transform bent upper/lower tips and pulled nock cleanly into dynamic taut bowstring segments
      const tipUp = M.project(mUpLocal, bx, by + B.string, bz + B.tip);
      const tipDn = M.project(mDnLocal, bx, by + B.string, bz - B.tip);
      const nockPt = [bx, by + B.string + draw, bz];
      if (EM.bowStrUp) extraDraws.push({ mesh: EM.bowStrUp, mat: M.mul(W.weaponL, segmentMat(tipUp, nockPt)) });
      if (EM.bowStrDn) extraDraws.push({ mesh: EM.bowStrDn, mat: M.mul(W.weaponL, segmentMat(tipDn, nockPt)) });
      const aScale = targetPose.arrowScale || 0;
      if (EM.arrow && aScale > 0.01) {
        const mArr = M.chain(W.weaponL, M.translate(0, draw, 0), M.pivot([bx, by + B.string, bz], M.scale(aScale, aScale, aScale)));
        extraDraws.push({ mesh: EM.arrow, mat: mArr });
      }
    } else if (EM && model.id === 'fighter') {
      // Cheng Yaojin dynamic flexible multi-segment helmet plume (plume0/1/2) & red axe tassel (tassel0/1)
      const s = model.spec || HERO_SPECS.fighter;
      const A = FIGHTER_AXE_SPEC;
      for (const [name, rig, base] of [
        ['plume', plumeRig, M.mul(W.head, M.translate(...A.plumePivot))],
        ['tassel', tasselRig, M.mul(W.weaponR, M.translate(s.shoulderX,s.handY+A.tasselY,.04))],
      ]) {
        const index = model.cloth.rigs.length + (name === 'plume' ? 1 : 2);
        const mats = frame && cloth
          ? ((frame.extraCloth ??= [])[index] ??= step(rig, base, index))
          : !shadowPass && cloth && step(rig, base, index);
        for (let i=0; i<rig.points.length-1; i++) {
          const mat = M.mul(mats ? mats[i] : base, M.translate(...rig.points[i]));
          extraDraws.push({mesh: EM[name+i], mat});
        }
      }
    }
    let calls = 0;
    if (shadowPass) {
      for (const j of model.joints) { const mj = G[j]; if (!mj) continue; this._draw(mj, W[j]); calls++; }
      for (const ex of extraDraws) { this._draw(ex.mesh, ex.mat); calls++; }
      if (this.shadowP) this.gl.uniform1i(this.shadowP.u.uClothActive, 0);
      return calls;
    }
    const tc = teamCol || hex(model.teamColor || TEAM_MAIN.blue);
    // Optional warm golden bloom on Wang Zhaojun's pipa strings during pluck / ult tremolo (stringGlow up to 3.6x)
    const glowBoost = targetPose.stringGlow > 1.08 ? clamp((targetPose.stringGlow - 1.0) / 2.6, 0, 1) : 0;
    // All shaded hero submeshes share the same material uniforms, except the glowing pipa.
    if (this.meshP) this._meshMaterial(tint,add,flash,tc,teamMix);
    for (const j of model.joints) {
      const mj = G[j]; if (!mj) continue;
      let jAdd = add;
      if (glowBoost > 0 && j === 'weaponL' && model.id === 'mage') {
        const ba = add || ZERO;
        jAdd = [ba[0] + 0.14 * glowBoost, ba[1] + 0.10 * glowBoost, ba[2] + 0.04 * glowBoost];
      }
      if (this.meshP && jAdd !== add) this.gl.uniform3fv(this.meshP.u.uAdd, jAdd);
      this._draw(mj, W[j], tint, jAdd, flash, tc, teamMix, true);
      if (this.meshP && jAdd !== add) this.gl.uniform3fv(this.meshP.u.uAdd, add || ZERO);
      calls++;
    }
    for (const ex of extraDraws) {
      this._draw(ex.mesh, ex.mat, tint, add, flash, tc, teamMix, true);
      calls++;
    }
    // Pass 2: backface-extruded screen-constant pixel outline pass
    if (allowOutline && this.outlineEnabled && this.outlinePx > 0.001 && model.hasOutline) {
      const gl = this.gl, O = this.outlineP, u = O.u;
      gl.useProgram(O.p);
      uploadCloth(u);
      gl.uniformMatrix4fv(u.uVP, false, this.vp);
      gl.uniform2f(u.uViewport, gl.drawingBufferWidth, gl.drawingBufferHeight);
      gl.uniform1f(u.uProjY, this.projY);
      gl.uniform1f(u.uOutlinePx, this.outlinePx);
      gl.uniform3fv(u.uEye, this.eye);
      gl.uniform3fv(u.uOutlineCol, rimCol || OUTLINE_COLOR);
      gl.uniform4fv(u.uTint, tint || WHITE);
      gl.uniform3fv(u.uAdd, add || ZERO);
      gl.uniform3f(u.uTeamCol, tc[0], tc[1], tc[2]);
      gl.uniform1f(u.uTeamMix, teamMix || 0);
      gl.uniform1f(u.uFlash, flash || 0);
      gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT);
      for (const j of model.joints) {
        const mj = G[j]; if (!mj || !mj.hasOutline) continue;
        gl.uniformMatrix4fv(u.uM, false, W[j]);
        gl.bindVertexArray(mj.vao);
        drawUnitTriangles(gl, mj, mj.count);
        calls++;
      }
      for (const ex of extraDraws) {
        if (!ex.mesh.hasOutline) continue;
        gl.uniformMatrix4fv(u.uM, false, ex.mat);
        gl.bindVertexArray(ex.mesh.vao);
        drawUnitTriangles(gl, ex.mesh, ex.mesh.count);
        calls++;
      }
      gl.disable(gl.CULL_FACE); gl.cullFace(gl.BACK);
      gl.useProgram(this.meshP.p);
    }
    return calls;
  }
  // Pose and draw a humanoid / beast / cart model. st: { walk, move, atk (0..1 or -1), t }
  _drawModel(model, root, st, tint, add, flash = 0, teamCol = null, teamMix = 0, allowOutline = true, rimCol = null) {
    if (model.rig === 'humanoid16') return this._drawHero16(model, root, st, tint, add, flash, teamCol, teamMix, allowOutline, rimCol);
    if (model.rig === 'rigid-minion') {
      const pose = fieldUnitPose(model.variant || 'melee', st);
      const move = clamp(st.move || 0, 0, 1);
      const bob = Math.sin((st.walk || 0) * 2) * .022 * move + .012 * Math.sin((st.t || 0) * 2.4);
      const strike = st.atk >= 0 ? Math.sin(Math.PI * clamp(st.atk, 0, 1)) : 0;
      const body = M.mul(root, M.translate(0, (pose.lift || 0) + bob, .035 * strike, this.partMatrix), this.bodyMatrix);
      if (strike > 0) M.mul(body, M.rotX(-.11 * strike, this.partMatrix), body);
      this._draw(model.mesh, body, tint, add, flash, teamCol, teamMix);
      return 1;
    }
    const pose = fieldUnitPose(model.variant, st);
    if (!this._shadowPass && st.standards) pose.standards = standardPose(st.standards,st.clothDt,st.t,st.move);
    const body = M.mul(root, M.translate(0, pose.lift || 0, pose.reach || 0, this.partMatrix), this.bodyMatrix);
    for (const [name, mesh] of Object.entries(model.meshes)) {
      if (!mesh) continue;
      const local = fieldPartMatrix(name, model.pivots[name], pose, this.partMatrix);
      this._draw(mesh, M.mul(body, local, local), tint, add);
    }
    return model.drawCalls;
  }
  _hero(id, team = 'blue') {
    const tKey = team || 'blue';
    return this._model(`hero:${id}:${tKey}`, () => {
      const model = (HERO_BUILDERS[id] || HERO_BUILDERS.fighter)(tKey);
      model.style.hero = true;
      return model;
    }, { outline: true });
  }
}
const WHITE = new Float32Array([1, 1, 1, 1]), ZERO = new Float32Array([0, 0, 0]);

function atlasCanvas() { // 5x5 procedural VFX atlas (25 cells of 204px on a 1024x1024 power-of-2 canvas, zero external assets)
  const N = 5, S = 204, c = document.createElement('canvas'); c.width = c.height = 1024; const g = c.getContext('2d', { willReadFrequently: true });
  const glow = (draw, w) => { for (const [k, a] of [[3.0, .12], [1.9, .22], [1, 1]]) { g.globalAlpha = a; g.lineWidth = w * k; draw(); } g.globalAlpha = 1; };
  const cell = (i, fn) => { g.save(); g.translate((i % N) * S + S / 2, Math.floor(i / N) * S + S / 2); g.beginPath(); g.rect(-S / 2, -S / 2, S, S); g.clip(); fn(S / 2 - 4); g.restore(); };
  g.strokeStyle = g.fillStyle = '#fff'; g.lineCap = 'round'; g.lineJoin = 'round';
  // 0: BLOB (soft radial glow)
  cell(0, R => { const gr = g.createRadialGradient(0, 0, 0, 0, 0, R); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.55, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(-R, -R, R * 2, R * 2); });
  // 1: RING (crisp shock/zone ring)
  cell(1, R => { glow(() => { g.beginPath(); g.arc(0, 0, R * .88, 0, TAU); g.stroke(); }, R * .065); g.globalAlpha = .25; g.lineWidth = R * .03; g.beginPath(); g.arc(0, 0, R * .75, 0, TAU); g.stroke(); g.globalAlpha = 1; });
  // 2: CRACKS (jagged ground fissure decal)
  cell(2, R => {
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, R * .88); gr.addColorStop(0, 'rgba(255,255,255,.32)'); gr.addColorStop(.6, 'rgba(255,255,255,.08)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.beginPath(); g.arc(0, 0, R * .9, 0, TAU); g.fill();
    const rays = 9;
    for (let i = 0; i < rays; i++) {
      const base = i * TAU / rays + (i % 2 ? .14 : -.1);
      glow(() => {
        g.beginPath(); g.moveTo(0, 0);
        let px = 0, py = 0;
        for (let s = 1; s <= 4; s++) {
          const frac = s / 4, jag = ((i * 7 + s * 13) % 5 - 2) * .09;
          px = Math.cos(base + jag) * R * .92 * frac; py = Math.sin(base + jag) * R * .92 * frac;
          g.lineTo(px, py);
        }
        g.stroke();
      }, R * (i % 2 ? .032 : .045));
      if (i % 2 === 0) {
        g.lineWidth = R * .02; g.globalAlpha = .8; g.beginPath();
        const midR = R * .48, mx = Math.cos(base) * midR, my = Math.sin(base) * midR;
        g.moveTo(mx, my); g.lineTo(mx + Math.cos(base + .55) * R * .34, my + Math.sin(base + .55) * R * .34); g.stroke(); g.globalAlpha = 1;
      }
    }
  });
  // 3: SPARK (four-point star)
  cell(3, R => { const gr = g.createRadialGradient(0, 0, 0, 0, 0, R * .6); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.3, 'rgba(255,255,255,.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(-R, -R, R * 2, R * 2);
    g.fillStyle = '#fff'; g.beginPath(); for (let i = 0; i < 8; i++) { const a = i * TAU / 8, r = i % 2 ? R * .1 : R * .95; g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); } g.closePath(); g.fill(); });
  // 4: CRESCENT (curved slash/sonic wave arc)
  cell(4, R => {
    g.beginPath(); g.arc(0, 0, R * .86, -Math.PI * .52, Math.PI * .52); g.arc(-R * .24, 0, R * .72, Math.PI * .42, -Math.PI * .42, true); g.closePath();
    const gr = g.createRadialGradient(R * .35, 0, R * .05, R * .1, 0, R * .95); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.55, 'rgba(255,255,255,.78)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fill();
  });
  // 5: SHIELD_MARK (Fan Kuai double-curved shield ground stamp)
  cell(5, R => {
    const drawShield = s => {
      g.beginPath();
      g.moveTo(0, -R * .9 * s);
      g.quadraticCurveTo(R * .78 * s, -R * .62 * s, R * .68 * s, R * .08 * s);
      g.quadraticCurveTo(R * .54 * s, R * .66 * s, 0, R * .92 * s);
      g.quadraticCurveTo(-R * .54 * s, R * .66 * s, -R * .68 * s, R * .08 * s);
      g.quadraticCurveTo(-R * .78 * s, -R * .62 * s, 0, -R * .9 * s);
      g.closePath();
    };
    g.fillStyle = 'rgba(255,255,255,.26)'; drawShield(1); g.fill();
    glow(() => { drawShield(1); g.stroke(); }, R * .055);
    g.lineWidth = R * .035; drawShield(.72); g.stroke();
    g.beginPath(); g.moveTo(0, -R * .78); g.lineTo(0, R * .82); g.moveTo(-R * .48, -R * .08); g.lineTo(R * .48, -R * .08); g.stroke();
    g.beginPath(); g.arc(0, -R * .08, R * .16, 0, TAU); g.fillStyle = '#fff'; g.fill();
  });
  // 6: SHIELD_PLATE (3D upright glowing shield barrier plate)
  cell(6, R => {
    const drawPlate = s => {
      g.beginPath();
      g.moveTo(0, -R * .92 * s);
      g.lineTo(R * .72 * s, -R * .64 * s);
      g.lineTo(R * .64 * s, R * .35 * s);
      g.lineTo(0, R * .92 * s);
      g.lineTo(-R * .64 * s, R * .35 * s);
      g.lineTo(-R * .72 * s, -R * .64 * s);
      g.closePath();
    };
    const gr = g.createLinearGradient(0, -R, 0, R); gr.addColorStop(0, 'rgba(255,255,255,.95)'); gr.addColorStop(.5, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,.85)');
    g.fillStyle = gr; drawPlate(.92); g.fill();
    glow(() => { drawPlate(.96); g.stroke(); }, R * .05);
    g.lineWidth = R * .04; g.beginPath(); g.moveTo(0, -R * .74); g.lineTo(0, R * .74); g.moveTo(-R * .42, -R * .24); g.lineTo(0, -R * .48); g.lineTo(R * .42, -R * .24); g.stroke();
  });
  // 7: MOON (crescent moon + fine lunar halo for Wang Zhaojun)
  cell(7, R => {
    g.globalAlpha = .38; g.lineWidth = R * .025; g.beginPath(); g.arc(0, 0, R * .88, 0, TAU); g.stroke(); g.globalAlpha = 1;
    g.save();
    g.beginPath(); g.arc(0, 0, R * .7, 0, TAU); g.fillStyle = '#fff'; g.fill();
    g.globalCompositeOperation = 'destination-out';
    g.beginPath(); g.arc(R * .28, -R * .14, R * .56, 0, TAU); g.fill();
    g.restore();
    g.globalAlpha = .25; g.beginPath(); g.arc(0, 0, R * .82, 0, TAU); g.strokeStyle = '#fff'; g.lineWidth = R * .02; g.stroke(); g.globalAlpha = 1;
  });
  // 8: SWIRL (4-arm vortex spiral for Wang Zhaojun s2 well)
  cell(8, R => {
    for (let arm = 0; arm < 4; arm++) {
      const base = arm * TAU / 4;
      glow(() => {
        g.beginPath();
        for (let i = 0; i <= 28; i++) {
          const t = i / 28, ang = base + t * Math.PI * 1.45, rad = R * (.14 + .78 * t);
          g[i ? 'lineTo' : 'moveTo'](Math.cos(ang) * rad, Math.sin(ang) * rad);
        }
        g.stroke();
      }, R * .038);
    }
    g.globalAlpha = .5; g.lineWidth = R * .03; g.beginPath(); g.arc(0, 0, R * .88, 0, TAU); g.stroke(); g.globalAlpha = 1;
  });
  // 9: GOOSE (outstretched wild goose silhouette facing +X)
  cell(9, R => {
    g.fillStyle = '#fff';
    g.beginPath();
    g.moveTo(R * .92, 0); // beak/head
    g.quadraticCurveTo(R * .45, -R * .16, R * .12, -R * .16);
    g.quadraticCurveTo(-R * .08, -R * .78, -R * .46, -R * .92); // left wingtip
    g.quadraticCurveTo(-R * .3, -R * .38, -R * .24, -R * .14);
    g.lineTo(-R * .86, -R * .2); g.lineTo(-R * .68, 0); g.lineTo(-R * .86, R * .2); // tail
    g.lineTo(-R * .24, R * .14);
    g.quadraticCurveTo(-R * .3, R * .38, -R * .46, R * .92); // right wingtip
    g.quadraticCurveTo(-R * .08, R * .78, R * .12, R * .16);
    g.quadraticCurveTo(R * .45, R * .16, R * .92, 0);
    g.closePath(); g.fill();
  });
  // 10: PLUME (delicate curved feather)
  cell(10, R => {
    g.fillStyle = '#fff';
    g.beginPath(); g.moveTo(-R * .82, R * .18); g.quadraticCurveTo(0, -R * .48, R * .85, -R * .06); g.quadraticCurveTo(R * .12, R * .48, -R * .82, R * .18); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(180,210,255,.7)'; g.lineWidth = R * .04; g.beginPath(); g.moveTo(-R * .86, R * .2); g.quadraticCurveTo(0, -R * .04, R * .82, -R * .06); g.stroke();
  });
  // 11: DUST (organic layered puff)
  cell(11, R => {
    for (const [ox, oy, rr, a] of [[0, 0, .72, .85], [-.28, -.16, .48, .6], [.3, -.12, .45, .58], [.08, .28, .48, .55], [-.22, .22, .42, .5]]) {
      const gr = g.createRadialGradient(ox * R, oy * R, 0, ox * R, oy * R, rr * R);
      gr.addColorStop(0, `rgba(255,255,255,${a})`); gr.addColorStop(.6, `rgba(255,255,255,${a * .45})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(ox * R, oy * R, rr * R, 0, TAU); g.fill();
    }
  });
  // 12: STREAK (tapered high-speed light/string/wind streak along X)
  cell(12, R => {
    const gr = g.createLinearGradient(-R, 0, R, 0);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(.35, 'rgba(255,255,255,.75)'); gr.addColorStop(.78, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.beginPath(); g.moveTo(-R * .95, 0); g.quadraticCurveTo(0, -R * .22, R * .95, 0); g.quadraticCurveTo(0, R * .22, -R * .95, 0); g.closePath(); g.fill();
  });
  // 13: DEBRIS (angular rock/bronze/chip polygon)
  cell(13, R => {
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, -R * .84); g.lineTo(R * .68, -R * .28); g.lineTo(R * .48, R * .72); g.lineTo(-R * .38, R * .82); g.lineTo(-R * .76, R * .06); g.lineTo(-R * .45, -R * .68); g.closePath(); g.fill();
  });
  // 14: RECT_GUIDE (bordered direction aim corridor pointing +X)
  cell(14, R => {
    const w = R * 1.84, h = R * 1.64;
    const gr = g.createLinearGradient(-w / 2, 0, w / 2, 0);
    gr.addColorStop(0, 'rgba(255,255,255,.14)'); gr.addColorStop(.8, 'rgba(255,255,255,.32)'); gr.addColorStop(1, 'rgba(255,255,255,.55)');
    g.fillStyle = gr; g.fillRect(-w / 2, -h / 2, w, h);
    g.strokeStyle = '#fff'; g.lineWidth = R * .09; g.strokeRect(-w / 2 + R * .05, -h / 2 + R * .05, w - R * .1, h - R * .1);
    g.lineWidth = R * .07; g.globalAlpha = .85;
    for (const cx of [-.25, .25, .62]) {
      g.beginPath(); g.moveTo((cx - .18) * R, -R * .42); g.lineTo(cx * R, 0); g.lineTo((cx - .18) * R, R * .42); g.stroke();
    }
    g.globalAlpha = 1;
  });
  // 15: LOCK_RING (segmented target-lock reticle)
  cell(15, R => {
    glow(() => {
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 2 + Math.PI / 4;
        g.beginPath(); g.arc(0, 0, R * .84, a - .42, a + .42); g.stroke();
      }
    }, R * .065);
    g.lineWidth = R * .055;
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2;
      g.beginPath(); g.moveTo(Math.cos(a) * R * .68, Math.sin(a) * R * .68); g.lineTo(Math.cos(a) * R * .95, Math.sin(a) * R * .95); g.stroke();
    }
  });
  // 16: INK_STROKE (calligraphic dry-brush ink slash along X)
  cell(16, R => {
    const gr = g.createLinearGradient(-R, 0, R, 0);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(.14, 'rgba(255,255,255,.95)'); gr.addColorStop(.72, 'rgba(255,255,255,.88)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.beginPath(); g.moveTo(-R * .96, 0); g.quadraticCurveTo(-R * .2, -R * .42, R * .94, -R * .06); g.quadraticCurveTo(R * .25, R * .38, -R * .96, 0); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(255,255,255,.65)';
    for (const [oy, w] of [[-.26, .04], [.22, .035], [-.1, .025], [.12, .03]]) {
      g.lineWidth = R * w; g.beginPath(); g.moveTo(-R * .85, oy * R * .5); g.quadraticCurveTo(0, oy * R * 1.15, R * .9, oy * R * .4); g.stroke();
    }
  });
  // 17: INK_BLOT (organic ragged ink puddle stain)
  cell(17, R => {
    const gr = g.createRadialGradient(0, 0, R * .1, 0, 0, R * .9);
    gr.addColorStop(0, 'rgba(255,255,255,.95)'); gr.addColorStop(.62, 'rgba(255,255,255,.72)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.beginPath();
    const pts = 18;
    for (let i = 0; i <= pts; i++) {
      const a = i / pts * TAU, rad = R * (.58 + ((i * 37) % 11) * .032);
      g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * rad, Math.sin(a) * rad);
    }
    g.closePath(); g.fill();
    for (let i = 0; i < 6; i++) {
      const a = i * TAU / 6 + .3, d = R * (.65 + (i % 3) * .1);
      g.beginPath(); g.arc(Math.cos(a) * d, Math.sin(a) * d, R * (.07 + (i % 2) * .04), 0, TAU); g.fill();
    }
  });
  // 18: SCROLL (ancient Dukang Map parchment scroll with rolled ends & ink brushwork)
  cell(18, R => {
    const w = R * 1.76, h = R * 1.24;
    g.fillStyle = 'rgba(255,255,255,.92)'; g.fillRect(-w / 2, -h / 2, w, h);
    g.strokeStyle = 'rgba(60,42,24,.75)'; g.lineWidth = R * .06; g.strokeRect(-w / 2 + R * .04, -h / 2 + R * .04, w - R * .08, h - R * .08);
    // Rolled scroll rods at left & right edges
    g.fillStyle = 'rgba(130,96,52,.92)';
    g.fillRect(-w / 2 - R * .08, -h / 2 - R * .08, R * .14, h + R * .16);
    g.fillRect(w / 2 - R * .06, -h / 2 - R * .08, R * .14, h + R * .16);
    // Mountain-river ink map strokes
    g.strokeStyle = 'rgba(24,18,32,.78)'; g.lineWidth = R * .04;
    g.beginPath(); g.moveTo(-w * .36, h * .18); g.quadraticCurveTo(-w * .14, -h * .28, w * .04, h * .05); g.quadraticCurveTo(w * .22, -h * .22, w * .34, h * .14); g.stroke();
    g.beginPath(); g.moveTo(-w * .32, -h * .24); g.lineTo(-w * .18, -h * .02); g.lineTo(-w * .05, -h * .26); g.lineTo(w * .12, -h * .04); g.stroke();
    // Vermilion seal square
    g.fillStyle = 'rgba(200,50,42,.92)'; g.fillRect(w * .22, -h * .32, R * .22, R * .22);
  });
  // 19: DAGGER (sleek ancient leaf-bladed dagger pointing +X)
  cell(19, R => {
    g.fillStyle = '#fff';
    g.beginPath();
    g.moveTo(R * .94, 0);
    g.quadraticCurveTo(R * .45, -R * .24, -R * .22, -R * .18);
    g.lineTo(-R * .28, -R * .34); g.lineTo(-R * .4, -R * .34); g.lineTo(-R * .4, -R * .1);
    g.lineTo(-R * .86, -R * .1); g.lineTo(-R * .94, 0); g.lineTo(-R * .86, R * .1);
    g.lineTo(-R * .4, R * .1); g.lineTo(-R * .4, R * .34); g.lineTo(-R * .28, R * .34); g.lineTo(-R * .22, R * .18);
    g.quadraticCurveTo(R * .45, R * .24, R * .94, 0);
    g.closePath(); g.fill();
    g.strokeStyle = 'rgba(130,180,220,.7)'; g.lineWidth = R * .045;
    g.beginPath(); g.moveTo(-R * .2, 0); g.lineTo(R * .72, 0); g.stroke();
  });
  // 20: ARROW (white-feathered heavy arrow pointing +X)
  cell(20, R => {
    g.fillStyle = '#fff';
    // Broad steel arrowhead
    g.beginPath(); g.moveTo(R * .96, 0); g.lineTo(R * .42, -R * .26); g.lineTo(R * .54, 0); g.lineTo(R * .42, R * .26); g.closePath(); g.fill();
    // Shaft
    g.fillRect(-R * .82, -R * .055, R * 1.4, R * .11);
    // White fletching feathers
    g.beginPath(); g.moveTo(-R * .42, -R * .06); g.lineTo(-R * .88, -R * .32); g.lineTo(-R * .96, -R * .08); g.lineTo(-R * .62, -R * .06); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(-R * .42, R * .06); g.lineTo(-R * .88, R * .32); g.lineTo(-R * .96, R * .08); g.lineTo(-R * .62, R * .06); g.closePath(); g.fill();
  });
  // 21: GLINT (razor-sharp 4-point cold-steel cross glint)
  cell(21, R => {
    g.fillStyle = '#fff';
    g.beginPath();
    g.moveTo(0, -R * .96); g.lineTo(R * .11, -R * .11); g.lineTo(R * .96, 0); g.lineTo(R * .11, R * .11);
    g.lineTo(0, R * .96); g.lineTo(-R * .11, R * .11); g.lineTo(-R * .96, 0); g.lineTo(-R * .11, -R * .11);
    g.closePath(); g.fill();
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, R * .48);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, R * .48, 0, TAU); g.fill();
  });
  // 22: GRASS (slender curved grass blade)
  cell(22, R => {
    g.fillStyle = '#fff';
    g.beginPath(); g.moveTo(-R * .86, R * .26); g.quadraticCurveTo(-R * .05, -R * .44, R * .88, -R * .14); g.quadraticCurveTo(R * .02, R * .12, -R * .86, R * .26); g.closePath(); g.fill();
  });
  // 23: SILK (wavy fluttering pale silk scrap)
  cell(23, R => {
    g.fillStyle = 'rgba(255,255,255,.92)';
    g.beginPath();
    g.moveTo(-R * .86, -R * .24);
    g.bezierCurveTo(-R * .25, -R * .58, R * .25, R * .16, R * .86, -R * .18);
    g.lineTo(R * .78, R * .3);
    g.bezierCurveTo(R * .2, R * .62, -R * .25, -R * .12, -R * .82, R * .26);
    g.closePath(); g.fill();
  });
  // 24: BOW_ARC (taut curved bowstring energy arc facing +X)
  cell(24, R => {
    glow(() => {
      g.beginPath(); g.arc(-R * .35, 0, R * .92, -Math.PI * .42, Math.PI * .42); g.stroke();
    }, R * .06);
    g.lineWidth = R * .03; g.globalAlpha = .85;
    g.beginPath(); g.moveTo(R * .02, -R * .82); g.lineTo(-R * .18, 0); g.lineTo(R * .02, R * .82); g.stroke();
    g.globalAlpha = 1;
  });
  return c;
}
const ATLAS_STEP = 204 / 1024;
const CELL = i => { const u = (i % 5) * ATLAS_STEP, v = Math.floor(i / 5) * ATLAS_STEP, e = .0025; return [u + e, v + e, u + ATLAS_STEP - e, v + ATLAS_STEP - e]; };
const UV = Array.from({ length: 25 }, (_, i) => CELL(i));
const BLOB = 0, RING = 1, CRACKS = 2, SPARK = 3, CRESCENT = 4, SHIELD_MARK = 5, SHIELD_PLATE = 6, MOON = 7, SWIRL = 8, GOOSE = 9, PLUME = 10, DUST = 11, STREAK = 12, DEBRIS = 13, RECT_GUIDE = 14, LOCK_RING = 15, INK_STROKE = 16, INK_BLOT = 17, SCROLL = 18, DAGGER = 19, ARROW = 20, GLINT = 21, GRASS = 22, SILK = 23, BOW_ARC = 24;

function* maskCanvases(trees) {
  const S = 1024, k = S / (EXTENT * 2), X = v => (v + EXTENT) * k, mk = () => { const c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#000'; g.fillRect(0, 0, S, S); g.globalCompositeOperation = 'lighter'; g.lineCap = g.lineJoin = 'round'; return [c, g]; };
  // Edges are softened by a two-step downsample (1024 -> 512 -> 256) instead of a blur filter; the shader
  // thresholds the bilinear gradient and adds noise, so 256 px is plenty.
  const soften = c => { let src = c; for (const n of [512, 256]) { const d = document.createElement('canvas'); d.width = d.height = n; const g = d.getContext('2d', { willReadFrequently: true }); g.imageSmoothingEnabled = true; g.drawImage(src, 0, 0, n, n); src = d; } return src; };
  const [ca, a] = mk(), [cb, b] = mk();
  const path = (g, pts, close) => { g.beginPath(); pts.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](X(p.x), X(p.y))); if (close) g.closePath(); };
  a.strokeStyle = '#f00'; a.lineWidth = 2 * LANE_HALF * k; for (const lane of Object.values(MAP.lanes)) { path(a, lane); a.stroke(); }
  a.lineCap = 'butt'; a.strokeStyle = '#0f0'; a.lineWidth = (MAP.riverWidth || 10.6) * .86 * k; path(a, RIVER); a.stroke();
  a.fillStyle = '#00f'; for (const poly of MAP.bushes || []) { path(a, poly, true); a.fill(); a.strokeStyle = '#00f'; a.lineWidth = .8 * k; a.stroke(); }
  // Low red values mark tracks. Draw all tracks in one stroke so junctions stay soft.
  const clearings = MAP.camps.map(campTerrain);
  b.beginPath();
  for (const {trail} of clearings) trail.forEach((p,i) => b[i?'lineTo':'moveTo'](X(p.x),X(p.y)));
  b.strokeStyle = '#200'; b.lineWidth = 2.8*k; b.stroke();
  b.strokeStyle = '#300'; b.lineWidth = 1.5*k; b.stroke();
  b.globalCompositeOperation = 'source-over';
  MAP.camps.forEach((c,i) => {
    b.fillStyle = '#a00'; b.beginPath(); b.arc(X(c.x),X(c.y),(c.radius+.7)*k,0,TAU); b.fill();
    b.fillStyle = '#f00';
    for (const p of clearings[i].stones) {
      b.beginPath(); b.ellipse(X(p.x),X(p.y),p.size*k,p.size*1.36*k,p.angle,0,TAU); b.fill();
    }
  });
  b.globalCompositeOperation = 'lighter';
  b.fillStyle = '#0f0'; for (const team of ['blue', 'red']) { const c = MAP.cores[team], f = MAP.fountains[team]; b.beginPath(); b.arc(X(c.x), X(c.y), 10.5 * k, 0, TAU); b.fill(); b.beginPath(); b.arc(X(f.x), X(f.y), 9 * k, 0, TAU); b.fill(); }
  b.fillStyle = '#00f'; const B = MAP.bound + EDGE; b.fillRect(X(-B), X(-B), B * 2 * k, B * 2 * k);
  // Store remaining ground light in B alpha, preserving the three coverage channels.
  b.globalCompositeOperation = 'destination-out';
  b.filter = 'blur(2px)';
  // Limit each filtered fill to its bounds plus a 5-sigma halo for blur(2px).
  // Do not clip the wall strokes: their antialiasing depends on raster origin.
  function clipShadow(x0,y0,x1,y1) {
    const pad=10, clip=new Path2D();
    const left=Math.floor(x0)-pad, top=Math.floor(y0)-pad;
    clip.rect(left,top,Math.ceil(x1)+pad-left,Math.ceil(y1)+pad-top);
    b.save(); b.clip(clip);
  }
  function shadePoly(poly) {
    let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
    for (const p of poly) {
      const x=X(p.x), y=X(p.y);
      x0=Math.min(x0,x); y0=Math.min(y0,y); x1=Math.max(x1,x); y1=Math.max(y1,y);
    }
    clipShadow(x0,y0,x1,y1);
    path(b,poly,true); b.fill();
    b.restore();
  }
  b.fillStyle = 'rgba(0,0,0,.36)';
  b.save();
  // Softer grass-side penumbra, tighter rock contact. The two existing
  // destination-out strokes still remove ~27.1% light where they overlap.
  b.strokeStyle = 'rgba(0,0,0,.08)'; b.lineWidth = 3.45*k;
  for (const w of MAP.walls) { path(b,w,true); b.stroke(); }
  b.strokeStyle = 'rgba(0,0,0,.208)'; b.lineWidth = 1.55*k;
  for (const w of MAP.walls) { path(b,w,true); b.stroke(); }
  b.translate(.84*k,-.86*k);
  for (const w of MAP.walls) shadePoly(w);
  b.restore();
  b.fillStyle = 'rgba(0,0,0,.20)';
  for (const bush of MAP.bushes) shadePoly(bush);
  function shadeDisk(x,z,r,amount) {
    const grad=b.createRadialGradient(X(x),X(z),0,X(x),X(z),r*k);
    grad.addColorStop(0,`rgba(0,0,0,${amount})`); grad.addColorStop(1,'transparent');
    const left=X(x-r), top=X(z-r), size=2*r*k;
    clipShadow(left,top,left+size,top+size);
    b.fillStyle=grad; b.fillRect(left,top,size,size);
    b.restore();
  }
  for (const [x,z,r] of trees) shadeDisk(x+.65*r,z-.65*r,1.65*r,.42);
  for (const t of MAP.towers) shadeDisk(t.x+.45,t.y-.45,3.4,.50);
  const ma = soften(ca);
  yield;
  return [ma, soften(cb)];
}

// Preserve the existing high-detail ground and trim its grass layers on lower tiers.
// Keep the painted masks at their original scale. Extend only the mesh,
// past the visible floor even at the far lens on a wide cover screen.
export function battleGroundGeometry() {
  const g = new Geo(), d = 1024;
  return g.quad([-d, 0, -d], [-d, 0, d], [d, 0, d], [d, 0, -d]);
}
export const BATTLE_GROUND_FS = GROUND_FS.replace(
  /^(  col \*= 0\.90[^\n]*\n)(  float speck = [^\n]*\n  col = [^\n]*\n  col = [^\n]*\n)/m,
  (_, coarse, fine) => `  if (uDetail >= 1) {
${coarse.trimEnd()}
  }
  if (uDetail >= 2) {
${fine.trimEnd()}
  }
`,
)
.replace('void main(){', `void main(){
  float edge = max(abs(vW.x), abs(vW.y));
  if (edge > uExtent - 1.) {
    vec2 uvForest = vW / 92.;
    vec3 n = texture(uNoise, uvForest).rgb;
    vec3 shadow = texture(uNoise, uvForest + vec2(.005, -.005)).rgb;
    float groves = smoothstep(.25, .76, n.r * .72 + n.g * .28);
    vec3 floorColor = mix(vec3(.21,.32,.27), vec3(.36,.48,.39), groves);
    floorColor *= 1. + dot(n - shadow, vec3(.24,.16,.08));
    float haze = smoothstep(80., 145., edge + n.r * 8.);
    o = vec4(mix(floorColor, vec3(.39,.51,.54), haze * .76), 1.);
    return;
  }`)
// Reserve the full deck up to the parapets, even on the lowest detail tier.
.replace('float shoulder =', `
  bool crossing = abs(vW.x-vW.y)*.70710678 <= 5.3 &&
                  (abs(vW.x+vW.y)*.70710678 <= ${DECK_HALF} || a.r >= .5);
  if (crossing) { stone = 1.; a.g = 0.; }
  float shoulder =`)
// Keep irregular flagstones and wear, without periodic full-width risers.
.replace(/    float axis = [^]*?    float wear =/, `    s *= 1. + road * (n1 - .5) * .06;
    float wear =`)
.replace('seam * 0.28', 'seam * 0.10')
.replace('rib * 0.15', 'rib * 0.055')
.replace('float pulseF = 0.88 + 0.12', 'float pulseF = 0.12 + 0.03')
.replaceAll('Fnt / 34.0', 'Fnt / 20.0');

// r307: bush membership is independent of enemy reveal and death fade.
export function bushOpacity(e) {
  return e.alive && e.type === 'hero' && e.inBush >= 0 ? .45 : 1;
}

const preparedStones = new WeakMap();
function stoneSize() {
  return navigator.maxTouchPoints > 0 || matchMedia('(pointer: coarse)').matches ? 256 : 512;
}
const battleContextAttributes = { alpha: true, antialias: false };
const stagedColdStart = Symbol('staged cold renderer start');
export class Renderer3D extends GLBase {
  static prepare(canvas, groundDetail = 0) {
    const gl = rendererContext(canvas, battleContextAttributes);
    if (!gl) return null;
    const batch = preparePrograms(gl, [
      [MESH_VS, MESH_FS], [OUTLINE_VS, OUTLINE_FS], [GROUND_VS, CLOUD_FS],
      [GROUND_VS, BATTLE_GROUND_FS], [FX_VS, FX_FS], [SHADOW_VS, SHADOW_FS],
      [POST_VS, BLOOM_EXTRACT_FS], [POST_VS, BLOOM_BLUR_FS], [POST_VS, BLOOM_COMPOSITE_FS],
    ]);
    let stonePreparation;
    if (groundDetail > 0 && globalThis.requestIdleCallback) {
      const size = stoneSize(), job = stoneTextureJob(size);
      stonePreparation = { size, job };
      preparedStones.set(gl, stonePreparation);
      requestIdleCallback(function bake(deadline) {
        if (preparedStones.get(gl)?.job !== job) return;
        while (deadline.timeRemaining() > 2) if (job.step()) return;
        requestIdleCallback(bake);
      });
    }
    return {
      ...batch,
      cancel() {
        if (stonePreparation && preparedStones.get(gl) === stonePreparation) preparedStones.delete(gl);
        batch.dispose();
      },
    };
  }

  _bindContextLifecycle(canvas) {
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost = true; });
    canvas.addEventListener('webglcontextrestored', () => {
      this.models.clear();
      this._projMeshes?.clear();
      this.meshP = program(this.gl, MESH_VS, MESH_FS, MESH_UNIFORMS);
      this.outlineP = program(this.gl, OUTLINE_VS, OUTLINE_FS, OUTLINE_UNIFORMS);
      this.dummyShadowTex = createDummyShadowTex(this.gl);
      this._shadowState = { active: false, tex: this.dummyShadowTex, strength: 0, texel: 1, pcf: 0 };
      this._init();
      this._msaaTarget = null;
      this.lost = false;
      this._syncMsaaTarget();
      this._prewarmed = false;
      this.prewarm();
      const focus = this.fxWorld?.player;
      this.resetCamera(focus);
      if (!focus) this.hasCamera = false;
    });
  }
  static async createDuringLoad(canvas, overlay, options, canContinue, nextFrame) {
    if (!canContinue()) return null;
    const renderer = new Renderer3D(canvas, overlay, options, stagedColdStart);
    return await renderer._finishInLoadingStages(canvas, canContinue, nextFrame) ? renderer : null;
  }

  constructor(canvas, overlay, { antialias = true, displayTier, groundDetail, msaaSamples, viewerTeam = 'blue' } = {}, startMode) {
    // Match RGBA8 when resolving to the canvas. Scene draws only write RGB.
    super(canvas, battleContextAttributes);
    const initialQuality = groundDetail === 0 ? 'low' : groundDetail === 1 ? 'medium' : 'high';
    this.displayTier = displayTier ?? resolveDisplayTier(initialQuality, window.devicePixelRatio, {
      msaaSamples: msaaSamples ?? (antialias ? undefined : 0),
    });
    this._msaaTarget = null;
    this._antialias = false;
    this.paletteViewer = viewerTeam;
    this.overlay = overlay; this.octx = overlay?.getContext('2d') || null; this.is3D = true;
    this.width = 1; this.height = 1; this.dpr = 1; this.overlayDpr = 1; this.scale = 40; this.bound = Number(MAP.bound || 57.5);
    this.camera = { x: -47, y: 47 }; this.viewSign = 1; this.manualTime = 0; this.hasCamera = false; this.clock = 0; this.time = 0;
    this.reachX = 0; this.reachZ = 0; this.reachWantX = 0; this.reachWantZ = 0;
    this.cameraDistance = 'medium';
    this._lensTarget = null;
    this.tallWant = 0; this.tallK = 0;
    this.cameraShake = { enabled: true, trauma: 0, time: 0, offset: { x: 0, y: 0, roll: 0 } };
    this.state = new Map(); this.prevPos = new Map(); this._projPrev = new Map(); this._projDraws = []; this._projEchoDraws = []; this._projMeshes = new Map(); this.nameCache = new Map(); this._nameCacheDpr = 0; this.vfx = new VfxController(); this.fxWorld = null; this.envFx = new EnvFxTracker(); this._blessing = null; this._rimFlash = { blue: 0, red: 0 }; this._rimEventId = 0; this._rewardFloats = [];
    this.attachPoints = new Map(); this.vfx.attachResolver = id => this.attachPoints.get(id) || null;
    this._detailVec = new Float32Array(4);
    this._postOverrides = {
      shadows: undefined, bloom: undefined, autoFpsTier: true,
      atmosphere: undefined, riverAnim: undefined, jungleFog: undefined,
      jungleLight: undefined, grassWind: undefined, baseGlow: undefined,
      mapDetail: undefined, riverDetail: undefined, grassLayer: undefined,
      jungleDecal: undefined, baseDecor: undefined,
      foliage: undefined, props: undefined, sceneryRank: undefined,
    };
    this._fpsState = createFpsTierState();
    this._renderProfile = resolveRenderProfile({ quality: 'high' });
    this.stats = {
      drawCalls: 0, frameMs: 0, shadow: false, shadowSize: 0, blobFallback: true, bloom: false, renderTier: 'high',
      atmosphere: true, riverAnim: 1, jungleFog: 1, jungleLight: 1, grassWind: 1, baseGlow: 1,
      mapDetail: true, riverDetail: 1, grassLayer: 1, jungleDecal: 1, baseDecor: 1, detailTriangles: 0, triangles: 0,
      foliage: 1, props: 1, sceneryRank: 3,
    };
    if (startMode === stagedColdStart) return;
    this._init();
    this._bindContextLifecycle(canvas);
    this.resize(canvas.clientWidth || 1280, canvas.clientHeight || 720, this.displayTier.dpr);
    this.prewarm();
  }
  async _finishInLoadingStages(canvas, canContinue, nextFrame) {
    const between = async () => {
      if (!canContinue()) return false;
      await nextFrame();
      if (!canContinue()) return false;
      if (this.gl.isContextLost()) throw new Error('WebGL context lost during cold start');
      return true;
    };
    // The object is local to the loading task, never the active renderer. The
    // old batches stay ordered; only give the browser a frame between jobs.
    if (!await between()) return false;
    for (const _ of this._initStages()) if (!await between()) return false;
    this.resize(canvas.clientWidth || 1280, canvas.clientHeight || 720, this.displayTier.dpr);
    if (!await between()) return false;
    this.prewarm();
    if (this.gl.isContextLost()) throw new Error('WebGL context lost during cold start');
    this._bindContextLifecycle(canvas);
    return true;
  }
  _init() {
    for (const _ of this._initStages()) { /* default and context restore are synchronous */ }
  }
  *_initStages() {
    const gl = this.gl;
    this.cloudP = program(gl, GROUND_VS, CLOUD_FS, ['uVP', 'uEye', 'uHeight', 'uNoise', 'uTime', 'uLayers',
      'uSun', 'uSky', 'uHorizon', 'uZenith', 'uCloud']);
    this.cloudSea = mesh(gl, cloudSeaGeometry());
    this.groundP = program(gl, GROUND_VS, BATTLE_GROUND_FS, ['uCloudShadow', 'uVP', 'uMaskA', 'uMaskB', 'uNoise', 'uStone', 'uTime', 'uExtent', 'uDetail', 'uViewport', 'uEye', 'uShadowMap', 'uLightVP', 'uShadowStrength', 'uShadowTexel', 'uShadowPcf', 'uShadowBias', 'uNormalBias', 'uShadowRadius', 'uAtmo', 'uMapDetail']);
    this.fxP = program(gl, FX_VS, FX_FS, ['uVP', 'uTex']);
    this._initEffects();
    yield;
    const trees = this._buildScenery();
    this._buildMapDetails();
    yield;
    const [ma, mb] = yield* maskCanvases(trees);
    this.maskA = canvasTexture(gl, ma, { mip: false }); this.maskB = canvasTexture(gl, mb, { mip: false }); this.atlas = canvasTexture(gl, atlasCanvas()); this.noiseTex = dataTexture(gl, noiseTexture()); this.stoneTex = null;
    this.ground = mesh(gl, battleGroundGeometry());
    this.fx = { ground: this._fxBuffer(8192), glow: this._fxBuffer(8192), xray: this._fxBuffer(2048) };
    this.towerModels = new Map(); this.coreModels = new Map();
    yield;
  }
  _initEffects() {
    const gl = this.gl;
    this._shadowTarget = null;
    this._postTarget = null;
    this._postVao = null;
    this._shadowSize = 0;
    this._postKey = null;
    this.shadowP = this.bloomExtractP = this.bloomBlurP = this.bloomCompositeP = null;
    try {
      this.shadowP = program(gl, SHADOW_VS, SHADOW_FS, SHADOW_UNIFORMS);
      this.bloomExtractP = program(gl, POST_VS, BLOOM_EXTRACT_FS, ['uScene', 'uTexel', 'uThreshold']);
      this.bloomBlurP = program(gl, POST_VS, BLOOM_BLUR_FS, ['uTex', 'uStep']);
      this.bloomCompositeP = program(gl, POST_VS, BLOOM_COMPOSITE_FS, ['uScene', 'uBloom[0]', 'uLevels', 'uIntensity']);
      this._postVao = gl.createVertexArray();
    } catch (error) {
      console.warn('Using blob shadows without bloom', error);
      for (const key of ['shadowP', 'bloomExtractP', 'bloomBlurP', 'bloomCompositeP']) {
        if (this[key]) gl.deleteProgram(this[key].p);
        this[key] = null;
      }
    }
  }
  _buildMapDetails() {
    this.baseTriangles = this.triangles || 0;
    const budget = Math.max(0, MAP_TRIANGLE_BUDGET - this.baseTriangles);
    const built = buildMapDetailGeometry({ bound: this.bound, budget, viewerTeam: this.paletteViewer });
    const bake = map => [...map.values()].filter(c => c.geo.count).map(c => ({ mesh: mesh(this.gl, c.geo), x0: c.x0, x1: c.x1, z0: c.z0, z1: c.z1 }));
    this.detailRiverChunks = bake(built.riverMap);
    this.detailRiverGrassChunks = bake(built.riverGrassMap);
    this.detailBaseChunks = bake(built.baseMap);
    this.detailGrassChunks = bake(built.grassMap);
    this.detailRiverDecals = built.riverDecal.count ? mesh(this.gl, built.riverDecal) : null;
    this.detailJungleDecals = built.jungleDecal.count ? mesh(this.gl, built.jungleDecal) : null;
    this.detailBaseDecals = built.baseDecal.count ? mesh(this.gl, built.baseDecal) : null;
    this.detailCounts = built.counts;
    this.detailTriangles = built.counts.total;
    this.triangles = this.baseTriangles + this.detailTriangles;
    if (this.stats) {
      this.stats.detailTriangles = this.detailTriangles;
      this.stats.triangles = this.triangles;
    }
    return built.counts;
  }
  setPostOptions({
    shadows = undefined, bloom = undefined, autoFpsTier = undefined,
    atmosphere = undefined, riverAnim = undefined, jungleFog = undefined,
    jungleLight = undefined, grassWind = undefined, baseGlow = undefined,
    mapDetail = undefined, riverDetail = undefined, grassLayer = undefined,
    jungleDecal = undefined, baseDecor = undefined,
    foliage = undefined, props = undefined, sceneryRank = undefined,
  } = {}) {
    const arg = arguments.length ? arguments[0] : null;
    if (arg) {
      for (const k of ['shadows', 'bloom', 'atmosphere', 'riverAnim', 'jungleFog', 'jungleLight', 'grassWind', 'baseGlow', 'mapDetail', 'riverDetail', 'grassLayer', 'jungleDecal', 'baseDecor', 'foliage', 'props', 'sceneryRank']) {
        if (k in arg) this._postOverrides[k] = arg[k];
      }
    }
    if (autoFpsTier !== undefined) this._postOverrides.autoFpsTier = !!autoFpsTier;
  }
  setAtmosphereOptions(opts = {}) { this.setPostOptions(opts); }
  setMapDetailOptions(opts = {}) { this.setPostOptions(opts); }
  get renderProfile() { return this._renderProfile; }
  _ensureShadowTarget(size) {
    // Cache incomplete allocations too, until the request changes or GL is restored.
    if (size !== this._shadowSize) {
      disposeShadowTarget(this.gl, this._shadowTarget);
      this._shadowSize = size;
      this._shadowTarget = this.shadowP && size > 0 ? createShadowTarget(this.gl, size) : null;
    }
    return this._shadowTarget;
  }
  _ensurePostTarget(w, h, bloomScale, bloomLevels) {
    const key = this._postVao && w > 1 && h > 1 && bloomLevels > 0
      ? [w, h, bloomScale, bloomLevels].join('/') : null;
    if (key !== this._postKey) {
      disposePostTarget(this.gl, this._postTarget);
      this._postKey = key;
      this._postTarget = key ? createPostTarget(this.gl, w, h, {
        antialias: this._antialias, bloomScale, bloomLevels,
      }) : null;
    }
    return this._postTarget;
  }
  _resolveFrameProfile(quality, options, dt) {
    let fpsTier = null;
    let fps = null;
    if (options.fpsTier !== undefined) fpsTier = options.fpsTier;
    else if (options.fps !== undefined) fps = options.fps;
    else if (this._postOverrides.autoFpsTier !== false && options.useDomFps !== false) {
      fpsTier = dt > 0 ? stepFpsTierState(this._fpsState, readFpsTierFromDom(), dt) : this._fpsState.tier;
    }
    const shadows = options.shadows !== undefined ? options.shadows : this._postOverrides.shadows;
    const bloom = options.bloom !== undefined ? options.bloom : this._postOverrides.bloom;
    const atmosphere = options.atmosphere !== undefined ? options.atmosphere : this._postOverrides.atmosphere;
    const riverAnim = options.riverAnim !== undefined ? options.riverAnim : this._postOverrides.riverAnim;
    const jungleFog = options.jungleFog !== undefined ? options.jungleFog : this._postOverrides.jungleFog;
    const jungleLight = options.jungleLight !== undefined ? options.jungleLight : this._postOverrides.jungleLight;
    const grassWind = options.grassWind !== undefined ? options.grassWind : this._postOverrides.grassWind;
    const baseGlow = options.baseGlow !== undefined ? options.baseGlow : this._postOverrides.baseGlow;
    const mapDetail = options.mapDetail !== undefined ? options.mapDetail : this._postOverrides.mapDetail;
    const riverDetail = options.riverDetail !== undefined ? options.riverDetail : this._postOverrides.riverDetail;
    const grassLayer = options.grassLayer !== undefined ? options.grassLayer : this._postOverrides.grassLayer;
    const jungleDecal = options.jungleDecal !== undefined ? options.jungleDecal : this._postOverrides.jungleDecal;
    const baseDecor = options.baseDecor !== undefined ? options.baseDecor : this._postOverrides.baseDecor;
    const foliage = options.foliage !== undefined ? options.foliage : this._postOverrides.foliage;
    const props = options.props !== undefined ? options.props : this._postOverrides.props;
    const sceneryRank = options.sceneryRank !== undefined ? options.sceneryRank : this._postOverrides.sceneryRank;
    this._renderProfile = resolveRenderProfile({
      quality, fpsTier, fps, shadows, bloom,
      atmosphere, riverAnim, jungleFog, jungleLight, grassWind, baseGlow,
      mapDetail, riverDetail, grassLayer, jungleDecal, baseDecor,
      foliage, props, sceneryRank,
    });
    return this._renderProfile;
  }
  _renderShadowPass(world, units, p, T, quality, env, profile) {
    const target = this._ensureShadowTarget(profile.shadowSize);
    if (!target) return { ok: false, calls: 0 };
    const gl = this.gl, S = this.shadowP;
    // fitShadow @679845: use the current lens, pan and aspect, including camera shake.
    const corners = this.viewCorners();
    const xs = corners.map(c => c.x), zs = corners.map(c => c.y);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const cz = (Math.min(...zs) + Math.max(...zs)) / 2;
    const radius = Math.max(...corners.map(c => Math.hypot(c.x - cx, c.y - cz)));
    // Reserve space for elevated casters and the texture edge fade. Quantize zoom.
    const extent = Math.min(48, Math.ceil((radius + 6) / 0.84));
    computeShadowVP(cx, cz, extent, target.size, SUN_DIR, this.lightVP);
    const pad = radius + 12;
    const nearShadow = (x0, x1, z0, z1) => x1 >= cx - pad && x0 <= cx + pad && z1 >= cz - pad && z0 <= cz + pad;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.viewport(0, 0, target.size, target.size);
    gl.colorMask(false, false, false, false);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
    gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
    gl.clearDepth(1.0); gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(S.p);
    gl.uniformMatrix4fv(S.u.uLightVP, false, this.lightVP);
    gl.uniform1f(S.u.uTime, T);
    gl.uniform1f(S.u.uWind, env.wind * profile.windScale);
    gl.uniform1f(S.u.uGrassWind, 0);
    gl.uniform1i(S.u.uClothActive, 0);
    this._shadowPass = true;
    let calls = 0;
    try {
      for (const c of this.chunks) if (nearShadow(c.x0, c.x1, c.z0, c.z1)) {
        const n = sceneryDrawCount(c, profile.props);
        if (n > 0) { this._draw(c.mesh, IDENT, null, null, 0, null, 0, false, n); calls++; }
      }
      gl.uniform1f(S.u.uWind, 0);
      if (profile.riverDetail > 0.001 && this.detailRiverChunks) {
        for (const c of this.detailRiverChunks) if (nearShadow(c.x0, c.x1, c.z0, c.z1)) { this._draw(c.mesh, IDENT); calls++; }
      }
      if (profile.baseDecor > 0.001 && this.detailBaseChunks) {
        for (const c of this.detailBaseChunks) if (nearShadow(c.x0, c.x1, c.z0, c.z1)) { this._draw(c.mesh, IDENT); calls++; }
      }
      const castIds = new Set();
      for (const e of units) {
        castIds.add(e.id);
        const st = this.state.get(e.id);
        if (!st || st.hidden || st.fade < 0.15) continue;
        calls += this._unit(e, st, p, T, null, 0, quality, null, true);
      }
      // Include nearby offscreen towers/cores inside the shadow frustum so long shadows do not pop at screen edges.
      for (const e of world.entities || []) {
        if ((e.type !== 'tower' && e.type !== 'core') || castIds.has(e.id)) continue;
        if (!nearShadow(e.x - 4, e.x + 4, e.y - 4, e.y + 4)) continue;
        const st = this.state.get(e.id) || this._state(e, 0, e.x, e.y);
        calls += this._unit(e, st, p, T, null, 0, quality, null, true);
      }
    } finally {
      this._shadowPass = false;
      gl.colorMask(true, true, true, true);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    this._shadowState = { active: true, tex: target.tex, strength: profile.shadowStrength, texel: 1 / target.size, pcf: profile.shadowType === 'pcfsoft' ? 2 : 1,
      bias: profile.shadowBias, normalBias: profile.normalBias, radius: profile.shadowRadius };
    return { ok: true, calls };
  }
  _applyBloomPass(post, profile) {
    const gl = this.gl;
    gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(this._postVao);
    if (this._battlePassForFrame) {
      const target = this._msaaTarget;
      gl.colorMask(true, true, true, true);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, target.framebuffer);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, post.scene.fbo);
      gl.blitFramebuffer(0, 0, target.width, target.height, 0, 0, post.w, post.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
      this._battlePassForFrame = false;
    }
    if (post.msaa) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, post.msaa.fbo);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, post.scene.fbo);
      gl.blitFramebuffer(0, 0, post.w, post.h, 0, 0, post.w, post.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    }
    // 1. Bright extract + 4-tap downsample to quarter resolution
    gl.bindFramebuffer(gl.FRAMEBUFFER, post.levels[0].a.fbo);
    gl.viewport(0, 0, post.bw, post.bh);
    const E = this.bloomExtractP;
    gl.useProgram(E.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, post.scene.tex);
    gl.uniform1i(E.u.uScene, 0);
    gl.uniform2f(E.u.uTexel, 1 / post.w, 1 / post.h);
    gl.uniform1f(E.u.uThreshold, profile.bloomThreshold);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // 2. Downsample the preceding blurred level during the horizontal pass.
    const B = this.bloomBlurP;
    gl.useProgram(B.p);
    gl.uniform1i(B.u.uTex, 0);
    let source = post.levels[0].a;
    for (const { a, b } of post.levels) {
      gl.viewport(0, 0, a.w, a.h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, b.fbo);
      gl.bindTexture(gl.TEXTURE_2D, source.tex);
      gl.uniform2f(B.u.uStep, 1 / a.w, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindFramebuffer(gl.FRAMEBUFFER, a.fbo);
      gl.bindTexture(gl.TEXTURE_2D, b.tex);
      gl.uniform2f(B.u.uStep, 0, 1 / a.h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      source = a;
    }
    // 3. Composite bloom onto default framebuffer with highlight shoulder protection
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    const C = this.bloomCompositeP;
    gl.useProgram(C.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, post.scene.tex); gl.uniform1i(C.u.uScene, 0);
    post.levels.forEach(({ a }, i) => {
      gl.activeTexture(gl.TEXTURE0 + 1 + i);
      gl.bindTexture(gl.TEXTURE_2D, a.tex);
    });
    gl.uniform1iv(C.u['uBloom[0]'], [1, 2, 3, 4, post.levels.length === 5 ? 5 : 4]);
    gl.uniform1i(C.u.uLevels, post.levels.length);
    gl.uniform1f(C.u.uIntensity, profile.bloomIntensity);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.activeTexture(gl.TEXTURE0); gl.bindVertexArray(null);
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
    return 2 + 2 * post.levels.length;
  }
  _syncMsaaTarget() {
    if (this.lost) return;
    const gl = this.gl, width = gl.drawingBufferWidth, height = gl.drawingBufferHeight;
    const requested = this.displayTier.msaaSamples;
    const prev = this._msaaTarget;
    if (prev?.width === width && prev.height === height && prev.requested === requested) return;
    if (prev?.framebuffer) {
      gl.deleteFramebuffer(prev.framebuffer);
      gl.deleteRenderbuffer(prev.color);
      gl.deleteRenderbuffer(prev.depth);
    }

    const target = this._msaaTarget = { width, height, requested, framebuffer: null, samples: 0 };
    if (!requested || !width || !height) return;
    const depthCounts = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, gl.SAMPLES) ?? [];
    const colorCounts = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA8, gl.SAMPLES) ?? [];
    // WebGL may expose only 4x. Never round a medium request up to high.
    for (const samples of colorCounts) {
      if (samples < 2 || samples > requested || !depthCounts.includes(samples)) continue;
      const framebuffer = gl.createFramebuffer(), color = gl.createRenderbuffer(), depth = gl.createRenderbuffer();
      if (framebuffer && color && depth) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
        gl.bindRenderbuffer(gl.RENDERBUFFER, color);
        gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA8, width, height);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color);
        gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
        gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, width, height);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
        const complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
        gl.bindRenderbuffer(gl.RENDERBUFFER, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        if (complete) {
          Object.assign(target, { framebuffer, color, depth, samples });
          return;
        }
      }
      gl.deleteFramebuffer(framebuffer);
      gl.deleteRenderbuffer(color);
      gl.deleteRenderbuffer(depth);
    }
  }
  _beginBattlePass() {
    const gl = this.gl;
    const { framebuffer, width, height } = this._msaaTarget;
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.viewport(0, 0, width, height);
    gl.colorMask(true, true, true, true);
    gl.clearColor(...ENV_COLORS.horizon, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.colorMask(true, true, true, false);
  }
  _presentBattlePass() {
    const gl = this.gl;
    const { framebuffer, width, height } = this._msaaTarget;
    if (!this._battlePassForFrame || !framebuffer) return;
    this._battlePassForFrame = false;
    gl.colorMask(true, true, true, true);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
  }
  _drawGround(env) {
    if (typeof env === 'number') env = { cloudShadow: env };
    const gl = this.gl, G = this.groundP, { p, u } = G, detail = this.displayTier.groundDetail;
    gl.useProgram(p);
    gl.uniformMatrix4fv(u.uVP, false, this.vp);
    gl.uniform1f(u.uTime, this.clock);
    gl.uniform2f(u.uViewport, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.uniform3fv(u.uEye, this.eye);
    gl.uniform1f(u.uExtent, EXTENT);
    gl.uniform1i(u.uDetail, detail);
    gl.uniform1f(u.uCloudShadow, env.cloudShadow);
    if (G.u.uAtmo !== undefined) gl.uniform4fv(G.u.uAtmo, this._atmoVec);
    if (G.u.uMapDetail !== undefined) gl.uniform4fv(G.u.uMapDetail, this._detailVec);
    this._bindShadowUniforms(u);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.maskA); gl.uniform1i(u.uMaskA, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.maskB); gl.uniform1i(u.uMaskB, 1);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.noiseTex); gl.uniform1i(u.uNoise, 2);
    gl.activeTexture(gl.TEXTURE3);
    if (!this.stoneTex && detail > 0) {
      const size = stoneSize(), prepared = preparedStones.get(gl);
      preparedStones.delete(gl);
      const job = prepared?.size === size ? prepared.job : stoneTextureJob(size);
      this.stoneTex = dataTexture(gl, job.finish());
    }
    gl.bindTexture(gl.TEXTURE_2D, this.stoneTex || this.noiseTex); gl.uniform1i(u.uStone, 3);
    gl.bindVertexArray(this.ground.vao); gl.drawArrays(gl.TRIANGLES, 0, this.ground.count);
  }
  // Draw after opaque terrain so covered pixels fail depth before sampling fbm.
  // The ground pass already has the procedural noise bound on texture unit 2.
  _drawCloudSea(layers) {
    const gl = this.gl, { p, u } = this.cloudP;
    gl.useProgram(p);
    gl.uniformMatrix4fv(u.uVP, false, this.vp);
    gl.uniform3fv(u.uEye, this.eye);
    gl.uniform1f(u.uHeight, CLOUD_SEA.height);
    gl.uniform1i(u.uNoise, 2);
    gl.uniform1f(u.uTime, this.clock);
    gl.uniform1i(u.uLayers, layers);
    gl.uniform3fv(u.uSun, ENV_COLORS.sun);
    gl.uniform3fv(u.uSky, ENV_COLORS.sky);
    gl.uniform3fv(u.uHorizon, ENV_COLORS.horizon);
    gl.uniform3fv(u.uZenith, ENV_COLORS.zenith);
    gl.uniform3fv(u.uCloud, ENV_COLORS.cloud);
    gl.bindVertexArray(this.cloudSea.vao);
    gl.drawArrays(gl.TRIANGLES, 0, this.cloudSea.count);
  }
  // GAP-316: warm every program + hero model build at load (orig prewarm @705777:
  // force-visible + no frustum cull + 2 empty frames, then restore state).
  prewarm() {
    const plan = prewarmPlan({ lost: !!this.lost, done: !!this._prewarmed });
    if (!plan) return false;
    const gl = this.gl;
    try {
      for (let frame = 0; frame < plan.frames; frame++) {
        this._beginBattlePass();
        // Warm the real programs and meshes without shading two discarded
        // full-resolution frames on the match-entry critical path.
        gl.viewport(0, 0, Math.min(64, gl.drawingBufferWidth), Math.min(64, gl.drawingBufferHeight));
        gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
        this._atmoVec.fill(0);
        this._detailVec.fill(0);
        this._drawGround(0);
        this._drawCloudSea(ENV_QUALITY.high.cloudLayers);
        // mesh program, both modes, bypassing near() culling
        this._useMesh(0); if (this.chunks[0]) this._draw(this.chunks[0].mesh, IDENT);
        this._useMesh(1); this._draw(this.decals, IDENT);
        // hero models (lazy build + upload) and outline program, parked below ground
        this._useMesh(0);
        for (const id of ['tank', 'fighter', 'mage', 'assassin', 'marksman']) {
          const model = this._hero(id, 'blue');
          this._drawModel(model, M.translate(0, -100, 0), { walk: 0, stride: 2.6, move: 0, atk: -1, t: 0, dead: 0, spawnT: 1, cloth: null });
        }
        // fx program via one billboard quad through the real flush path
        gl.enable(gl.BLEND); gl.depthMask(false);
        gl.useProgram(this.fxP.p); gl.uniformMatrix4fv(this.fxP.u.uVP, false, this.vp); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.atlas); gl.uniform1i(this.fxP.u.uTex, 0);
        this._bill(this.fx.glow, 0, -100, 0, 1, BLOB, [1, 1, 1, 1]);
        this._flush(this.fx.glow, true);
      }
    } finally {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      gl.disable(gl.BLEND); gl.depthMask(true); gl.depthFunc(gl.LEQUAL); gl.disable(gl.CULL_FACE);
      gl.bindVertexArray(null); gl.activeTexture(gl.TEXTURE0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.colorMask(true, true, true, true);
      gl.clearColor(...ENV_COLORS.horizon, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    }
    this._prewarmed = true;
    return true;
  }
  _fxBuffer(quads) {
    const gl = this.gl, data = new Float32Array(quads * 6 * 9), vao = gl.createVertexArray(), buf = gl.createBuffer();
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 36, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 36, 12); gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 36, 20);
    gl.bindVertexArray(null); return { data, vao, buf, n: 0, max: quads * 6 };
  }
  // ---- static world ---------------------------------------------------------
  _buildScenery() {
    const scenerySeed = 20261122;
    const r = rng(scenerySeed), CH = 24, chunks = new Map(), decal = new Geo(), tufts = new Map();
    const chunk = (map, x, z) => { const key = `${Math.floor((x + EXTENT) / CH)},${Math.floor((z + EXTENT) / CH)}`; let c = map.get(key); if (!c) map.set(key, c = { geo: new Geo(), tiers: [new Geo(), new Geo(), new Geo()], x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity }); return c; };
    const tierGeo = (c, x, z, salt) => c.tiers[sceneryDensityBucket(x, z, salt)];
    const grow = (c, x, z, pad) => { c.x0 = Math.min(c.x0, x - pad); c.x1 = Math.max(c.x1, x + pad); c.z0 = Math.min(c.z0, z - pad); c.z1 = Math.max(c.z1, z + pad); };
    const lanes = Object.values(MAP.lanes), walls = MAP.walls || [], bushes = MAP.bushes || [], camps = MAP.camps || [];
    const open = (x, z, pad = 0) => Math.abs(x) < this.bound - 1 && Math.abs(z) < this.bound - 1 && !lanes.some(l => polyDist(x, z, l) < 5.2 + pad) && polyDist(x, z, RIVER) > 5.6 + pad &&
      !walls.some(w => inside(x, z, w) || edgeDist(x, z, w) < .5 + pad) && !camps.some(c => Math.hypot(x - c.x, z - c.y) < c.radius + 1.3 + pad) &&
      !['blue', 'red'].some(t => Math.hypot(x - MAP.cores[t].x, z - MAP.cores[t].y) < 12 || Math.hypot(x - MAP.fountains[t].x, z - MAP.fountains[t].y) < 10) && !MAP.towers.some(t => Math.hypot(x - t.x, z - t.y) < 3.2);
    const assets = globalThis.BlenderAssets;
    const grassWall = assets?.load('grassWall'), jungleWall = assets?.load('jungleWall');
    const jungleTree = assets?.pieces?.jungleTree && assets.load('jungleTree');
    const jungleRock = assets?.pieces?.jungleRock && assets.load('jungleRock');
    const treeForest = assets?.pieces?.jungleTreeForest && assets.load('jungleTreeForest');
    const treeRiver = assets?.pieces?.jungleTreeRiver && assets.load('jungleTreeRiver');
    const rockCracked = assets?.pieces?.jungleRockCracked && assets.load('jungleRockCracked');
    const rockFlat = assets?.pieces?.jungleRockFlat && assets.load('jungleRockFlat');
    // Use the existing river centerline and a six-unit belt beyond the nominal bank.
    const nearRiver = (x, z) => polyDist(x, z, RIVER) <= MAP.riverWidth / 2 + 6;
    // Quantize to sixteenths of a world unit, then hash with the fixed map seed.
    // Use the high bit of the mixed integer, independently of chunk/quality.
    const crackedRock = (x, z) => {
      let h = scenerySeed ^ Math.imul(Math.round(x * 16), 0x9e3779b1) ^ Math.imul(Math.round(z * 16), 0x85ebca77);
      h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
      return (h ^ (h >>> 15)) < 0;
    };
    function bakePiece(geo, data, transform, brightness = 1) {
      geo.resetStyle().at(transform);
      const triple = i => data.subarray(i, i + 3);
      const color = i => [data[i+6] * brightness, data[i+7] * brightness, data[i+8] * brightness];
      for (let i = 0; i < data.length; i += 3 * VERTEX_STRIDE) {
        const j = i + VERTEX_STRIDE, k = j + VERTEX_STRIDE;
        geo.tri(triple(i), triple(j), triple(k),
          triple(i + 3), triple(j + 3), triple(k + 3), color(i), color(j), color(k));
      }
      geo.at(null);
    }
    const trees = [];
    function plantTree(geo, x, y, z, size) {
      trees.push([x, z, size]);
      if (y === 0) return addWindTree(geo, x, y, z, size, r);
      const tree = (nearRiver(x, z) ? treeRiver : treeForest) ?? jungleTree;
      if (!tree) return addWindTree(geo, x, y, z, size, r);
      const light = r(), yaw = r(), species = r();
      if (species < .20) {
        const rolls = [light, yaw, species];
        return addWindTree(geo, x, y, z, size, () => rolls.shift());
      }
      const start = geo.n;
      bakePiece(geo, tree, M.trs(x, y, z, yaw * TAU, size), .9 + light * .22);
      applyTreeWind(geo, start, y, size);
    }
    function plantGrass(geo, x, y, z, size, edgeFactor = 1, outX = 0, outZ = 0) {
      const start = geo.n;
      if (!grassWall) addGrassTuft(geo, x, y, z, size, r);
      else {
        // Keep the original blade count and three draws per blade for later placements.
        const blades = 5 + Math.floor(r() * 2), yaw = r() * TAU;
        for (let i = 1; i < 3 * blades; i++) r();
        bakePiece(geo, grassWall, M.trs(x, y, z, yaw, size));
        for (let i = start; i < geo.n; i += VERTEX_STRIDE)
          geo.buf[i + 9] = 2 + clamp(geo.buf[i + 1] - y, 0, 1.2);
      }
      if (edgeFactor < 0.999) {
        for (let i = start; i < geo.n; i += VERTEX_STRIDE) {
          const h = clamp(geo.buf[i + 1] - y, 0, 1.2);
          const lean = (1 - edgeFactor) * 0.22 * h;
          geo.buf[i] += outX * lean;
          geo.buf[i + 2] += outZ * lean;
          const grad = lerp(0.84, 1.04, clamp(h / 0.85, 0, 1));
          const mix = lerp(grad, 1, edgeFactor);
          geo.buf[i + 6] *= mix;
          geo.buf[i + 7] *= lerp(mix * 1.03, 1, edgeFactor);
          geo.buf[i + 8] *= mix;
        }
      }
    }
    // Layered jungle cliffs: visual mesh only; the sim keeps its original wall footprints.
    const WALL_H = 1.15; // low enough that a hero standing behind a wall keeps head and shoulders visible
    for (const w of walls) {
      let cx = 0, cz = 0; for (const p of w) { cx += p.x; cz += p.y; } cx /= w.length; cz /= w.length;
      const c = chunk(chunks, cx, cz), footprint = w.map(pt);
      const wallStart = c.geo.n;
      if (!addJungleWall(c.geo, footprint, WALL_H, r)) addWall(c.geo, footprint, WALL_H, r);
      for (let i = wallStart; i < c.geo.n; i += VERTEX_STRIDE) {
        const h = clamp(c.geo.buf[i + 1] / WALL_H, 0, 1);
        if (h < 0.28) {
          const k = lerp(0.86, 1, smooth(0, 0.28, h));
          c.geo.buf[i + 6] *= k; c.geo.buf[i + 7] *= lerp(k * 1.02, 1, h / 0.28); c.geo.buf[i + 8] *= k;
        }
      }
      for (const p of w) grow(c, p.x, p.y, 1);
      // One static Blender detail segment per polygon; the procedural wall
      // remains the complete visual/collision footprint and shares this chunk draw.
      if (jungleWall) {
        let bestA = null, bestB = null, bestLength = -Infinity;
        for (let i = 0; i < w.length; i++) {
          const a = w[i], b = w[(i + 1) % w.length];
          const length = Math.hypot(b.x - a.x, b.y - a.y);
          if (length > bestLength) { bestA = a; bestB = b; bestLength = length; }
        }
        if (bestA && bestLength > 0) {
          const dx = bestB.x - bestA.x, dz = bestB.y - bestA.y;
          const mx = (bestA.x + bestB.x) * .5, mz = (bestA.y + bestB.y) * .5;
          let nx = -dz / bestLength, nz = dx / bestLength;
          if ((cx - mx) * nx + (cz - mz) * nz < 0) { nx = -nx; nz = -nz; }
          const yaw = Math.atan2(-dz, dx);
          const wStart = c.geo.n;
          bakePiece(c.geo, jungleWall, M.trs(mx + nx * .12, 0, mz + nz * .12, yaw));
          for (let i = wStart; i < c.geo.n; i += VERTEX_STRIDE) {
            const h = clamp(c.geo.buf[i + 1] / WALL_H, 0, 1);
            const stratum = lerp(0.84, 1.0, smooth(0, 0.35, h)) * lerp(1.0, 1.06, smooth(0.72, 1.0, h));
            c.geo.buf[i + 6] *= stratum;
            c.geo.buf[i + 7] *= stratum * lerp(1.0, 1.03, smooth(0.65, 1.0, h));
            c.geo.buf[i + 8] *= stratum;
          }
          grow(c, mx, mz, 2.6);
        }
      }
      const xs = w.map(p => p.x), zs = w.map(p => p.y), x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs), placed = [];
      for (let i = 0; i < (x1 - x0) * (z1 - z0) * .5; i++) {
        const x = lerp(x0, x1, r()), z = lerp(z0, z1, r()); if (!inside(x, z, w)) continue; const ed = edgeDist(x, z, w);
        if (ed > 1.5 && !placed.some(p => Math.hypot(p[0] - x, p[1] - z) < 3.1)) { placed.push([x, z]); plantTree(c.geo, x, WALL_H - .02, z, .85 + r() * .5); }
        else if (ed > .9 && ed < 1.5 && r() < .16) addRock(tierGeo(c, x, z, 3), x, WALL_H - .05, z, .7 + r() * .6, r);
        else if (ed > 1.0 && r() < .1) addGrassTuft(tierGeo(c, x, z, 4), x, WALL_H - .03, z, .8, r);
      }
    }
    // perimeter wall and the forest beyond the playable square
    const B = this.bound + EDGE;
    for (const [ax, az, bx, bz] of [[-B, -B, B, -B], [B, -B, B, B], [B, B, -B, B], [-B, B, -B, -B]]) for (let i = 0; i < WALL_SECTIONS; i++) {
      const t0 = i / WALL_SECTIONS, t1 = (i + 1) / WALL_SECTIONS, x0 = lerp(ax, bx, t0), z0 = lerp(az, bz, t0), x1 = lerp(ax, bx, t1), z1 = lerp(az, bz, t1), nx = (bz - az) / (2 * B) * 1.3, nz = -(bx - ax) / (2 * B) * 1.3;
      const c = chunk(chunks, (x0 + x1) / 2, (z0 + z1) / 2); addWall(c.geo, [[x0, z0], [x1, z1], [x1 + nx, z1 + nz], [x0 + nx, z0 + nz]], .9, r, false); grow(c, x0, z0, 2); grow(c, x1, z1, 2);
    }
    // Reducing 31 broadleaf crowns from 14 to 6 sides funds the ridge
    // (96 × 26) and capped piers (20 × 24) without shifting the map RNG.
    let reducedCrowns = 0;
    const outerRocks = [];
    for (let i = 0; i < 135; i++) { // side 2 is the south edge, nearest the camera: only low rocks there so nothing blocks the view
      const side = Math.floor(r() * 4), u = lerp(-EXTENT + 3, EXTENT - 3, r()), v = this.bound + EDGE + 2.4 + r() * 8, x = side === 0 ? u : side === 1 ? v : side === 2 ? u : -v, z = side === 0 ? -v : side === 1 ? u : side === 2 ? v : u;
      const c = chunk(chunks, x, z), g = tierGeo(c, x, z, 5); grow(c, x, z, 2);
      if (side === 2 || z > this.bound - 6) {
        // Save addRock's three samples so later trees and grass keep their positions.
        if (r() < .5) outerRocks.push({ g, x, z, size: .6 + r() * .8, rolls: [r(), r(), r()] });
      } else {
        const size = .96 + r() * .56, rolls = [r(), r(), r()];
        const reduce = rolls[2] >= .2 && reducedCrowns < 31 && v > this.bound + 7;
        if (reduce) reducedCrowns++;
        trees.push([x, z, size]);
        const tStart = g.n;
        addWindTree(g, x, 0, z, size, () => rolls.shift(), reduce ? 6 : 14);
        for (let j = tStart; j < g.n; j += VERTEX_STRIDE) {
          if (g.buf[j + 1] > size * 0.85) {
            g.buf[j + 6] = lerp(g.buf[j + 6], 0.24, 0.28);
            g.buf[j + 7] = lerp(g.buf[j + 7], 0.39, 0.28);
            g.buf[j + 8] = lerp(g.buf[j + 8], 0.25, 0.28);
          }
        }
      }
    }
    // Simplify 12 outer rocks (76 to 12 faces each), starting with extra
    // detail tiers and keeping the nearest low-tier silhouettes intact.
    // The 768 saved triangles cover all four terraces.
    const distance = p => Math.max(Math.abs(p.x), Math.abs(p.z));
    const tier = p => sceneryDensityBucket(p.x, p.z, 5);
    outerRocks.sort((a, b) => tier(b) - tier(a) || distance(b) - distance(a));
    for (const [i, { g, x, z, size, rolls }] of outerRocks.entries()) {
      if (i < 12) {
        addRiverBoulder(g, x, 0, z, size * .8, size * .55, rolls[1] * TAU, '#737467', '#889361', 4);
        g.resetStyle();
      } else addRock(g, x, 0, z, size, () => rolls.shift());
    }
    const outerChunk = (x, z, radius) => {
      const cell = chunk(chunks, x, z);
      grow(cell, x, z, radius);
      return cell.geo;
    };
    buildOuterTerraces(this.bound, outerChunk);
    buildOuterRidge(this.bound, outerChunk);
    // jungle dressing: rocks, red mushrooms, loose trees in open pockets (GAP-196: props 0.5 / 0.75 / 1)
    for (let i = 0; i < 2600; i++) {
      const x = lerp(-this.bound, this.bound, r()), z = lerp(-this.bound, this.bound, r()), k = r(); if (!open(x, z, .2)) continue; const c = chunk(chunks, x, z); grow(c, x, z, 1.5);
      if (k < .2) {
        const size = .45 + r() * .7, g = tierGeo(c, x, z, 6);
        const rock = (crackedRock(x, z) ? rockCracked : rockFlat) ?? jungleRock;
        if (rock) {
          const light = .8 + r() * .35, yaw = r() * TAU, tilt = (r() - .5) * .5;
          bakePiece(g, rock, M.chain(M.trs(x, 0, z, yaw, size), M.rotZ(tilt)), light);
        } else addRock(g, x, 0, z, size, r);
      } else if (k < .42) addMushroom(tierGeo(c, x, z, 7), x, 0, z, .9 + r() * .9, r);
    }
    // tall grass: dense upright blade clusters filling every bush polygon, plus loose tufts (GAP-195: foliage 0.5 / 0.75 / 1)
    for (const b of bushes) {
      const xs = b.map(p => p.x), zs = b.map(p => p.y), x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
      let bcx = 0, bcz = 0; for (const p of b) { bcx += p.x; bcz += p.y; } bcx /= b.length; bcz /= b.length;
      for (let x = x0; x <= x1; x += .695) for (let z = z0; z <= z1; z += .695) {
        const px = x + (r() - .5) * .5, pz = z + (r() - .5) * .5; if (!inside(px, pz, b)) continue;
        const c = chunk(tufts, px, pz), ef = smooth(0, 1.25, edgeDist(px, pz, b));
        const ox = px - bcx, oz = pz - bcz, ol = Math.hypot(ox, oz) || 1;
        plantGrass(tierGeo(c, px, pz, 1), px, 0, pz, (.90 + .39 * ef) + r() * .5, ef, ox / ol, oz / ol);
        grow(c, px, pz, 1);
      }
    }
    for (let i = 0; i < 1760; i++) { const x = lerp(-this.bound, this.bound, r()), z = lerp(-this.bound, this.bound, r()); if (!open(x, z, -.3)) continue; const c = chunk(tufts, x, z); addGrassTuft(tierGeo(c, x, z, 2), x, 0, z, .45 + r() * .4, r); grow(c, x, z, 1); }
    // river: lily pads (GAP-196: props 0.5 / 0.75 / 1)
    for (let i = 0; i < 150; i++) {
      const t = lerp(-44, 44, r()), o = (r() - .5) * 6.4, x = t + o * .707, z = t - o * .707;
      if (Math.abs(t) < 5.5 || lanes.some(l => polyDist(x, z, l) < 4.4)) continue;
      const c = chunk(chunks, x, z), lg = tierGeo(c, x, z, 8), lStart = lg.n;
      addLilyPad(lg, x, .035, z, .62 + r() * .48, r);
      for (let j = lStart; j < lg.n; j += VERTEX_STRIDE) {
        if (lg.buf[j + 7] > lg.buf[j + 6] * 1.05) {
          lg.buf[j + 6] = lerp(lg.buf[j + 6], 0.28, 0.24);
          lg.buf[j + 7] = lerp(lg.buf[j + 7], 0.42, 0.24);
          lg.buf[j + 8] = lerp(lg.buf[j + 8], 0.24, 0.24);
        }
      }
      grow(c, x, z, 1);
    }
    // spawn daises and camp markings
    for (const team of ['blue', 'red']) { const f = MAP.fountains[team], c = chunk(chunks, f.x, f.y); addSpawnDais(c.geo, decal, f.x, f.y, DAIS_R, DAIS_H, relativeTeam(team, this.paletteViewer)); grow(c, f.x, f.y, DAIS_R + 1); }
    for (const c of camps) {
      const cmStart = decal.n;
      addCampMark(decal,c.x,c.y,c.radius);
      for (let j = cmStart; j < decal.n; j += VERTEX_STRIDE) {
        if (decal.buf[j + 1] < 0.028) decal.buf[j + 1] = 0.028;
      }
      for (let i=0;i<4;i++) {
        const angle=i*TAU/4+.38, x=c.x+Math.cos(angle)*c.radius*1.08, z=c.y+Math.sin(angle)*c.radius*1.08;
        const block=chunk(chunks,x,z), bStart = block.geo.n;
        block.geo.color('#6f7165').cyl(.26,.19,.24,5,x,0,z);
        for (let j = bStart; j < block.geo.n; j += VERTEX_STRIDE) {
          if (block.geo.buf[j + 1] > 0.14) {
            block.geo.buf[j + 6] = 0.494; block.geo.buf[j + 7] = 0.533; block.geo.buf[j + 8] = 0.376;
          }
        }
        grow(block,x,z,.3);
      }
    }
    // Bake the vertex-coloured pieces into the same culling cells as the terrain props.
    if (assets) {
      const steps = softenLaneSteps(assets.load('laneSteps'));
      const bank = assets.load('riverBank');
      const place = (data, x, z, yaw, radius) => {
        const cell = chunk(chunks, x, z);
        bakePiece(cell.geo, data, M.trs(x, 0, z, yaw));
        grow(cell, x, z, radius);
      };
      place(steps, MAP.lanes.top[0].x, -35, 0, 4.1);
      place(steps, -5, 5, -Math.PI / 4, 4.1);
      place(steps, 35, MAP.lanes.bot[0].y, -Math.PI / 2, 4.1);
      // Mirror two 18-unit runs along the diagonal. Local +Z faces the water.
      const shore = MAP.riverWidth * .86 / 2;
      for (const side of [-1, 1]) {
        for (const along of [9, 15, 21]) {
          const x = side * (shore - along) * Math.SQRT1_2;
          const z = side * (-shore - along) * Math.SQRT1_2;
          place(bank, x, z, side > 0 ? -Math.PI / 4 : 3 * Math.PI / 4, 3.3);
        }
      }
    }
    const bake = map => [...map.values()].map(c => {
      const parts = [c.geo, ...c.tiers];
      const totalFloats = parts.reduce((n, g) => n + g.n, 0);
      if (!totalFloats) return null;
      const data = new Float32Array(totalFloats);
      let offset = 0;
      for (const g of parts) {
        if (g.n) { data.set(g.data(), offset); offset += g.n; }
      }
      const base = c.geo.count;
      const low = base + c.tiers[0].count;
      const medium = low + c.tiers[1].count;
      const high = medium + c.tiers[2].count;
      return {
        mesh: mesh(this.gl, data),
        counts: { base, low, medium, high },
        x0: c.x0, x1: c.x1, z0: c.z0, z1: c.z1,
      };
    }).filter(Boolean);
    this.chunks = bake(chunks); this.tuftChunks = bake(tufts); this.decals = mesh(this.gl, decal);
    const triCount = map => [...map.values()].reduce((n, c) => n + (c.geo.count + c.tiers[0].count + c.tiers[1].count + c.tiers[2].count) / 3, 0);
    this.triangles = triCount(chunks) + triCount(tufts);
    return trees;
  }
  // ---- camera ---------------------------------------------------------------
  resize(width, height, dpr = 1, overlayDpr = null, displayTier = this.displayTier, deferMsaa = false) {
    this.displayTier = displayTier;
    width = Math.max(1, width); height = Math.max(1, height);
    const layoutChanged = !this.proj || this.width !== width || this.height !== height;
    this.width = width; this.height = height; this.dpr = clamp(dpr, .5, 2);
    const nativeDpr = Math.min(2, Math.max(1, typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1));
    this.overlayDpr = clamp(overlayDpr ?? Math.max(this.dpr, nativeDpr), 1, 2);
    const w = Math.round(this.width * this.dpr), h = Math.round(this.height * this.dpr);
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
    if (this.overlay) {
      const ow = Math.round(this.width * this.overlayDpr), oh = Math.round(this.height * this.overlayDpr);
      if (this.overlay.width !== ow) this.overlay.width = ow;
      if (this.overlay.height !== oh) this.overlay.height = oh;
    }
    if (this._nameCacheDpr !== this.overlayDpr) { this.nameCache?.clear(); this._nameCacheDpr = this.overlayDpr; }
    // Format queries and framebuffer validation can stall behind the old
    // viewport's draws. Commit projection now and coalesce GPU work until draw.
    this._msaaPending = deferMsaa;
    if (displayTier && !deferMsaa) this._syncMsaaTarget();
    // DPR and MSAA affect the buffers. Camera projection follows the CSS viewport.
    if (!layoutChanged && !this._lensTarget) return;
    this.setCameraDistance(this.cameraDistance, { immediate: true });
  }
  getCameraDistance() { return this.cameraDistance ?? 'medium'; }
  _computeLensTarget(aspect, preset) {
    const cfg = CAMERA_DISTANCE_PRESETS[preset];
    const narrow = clamp((16 / 9 - aspect) / (16 / 9 - 9 / 16), 0, 1);
    const { fov, distance } = computeCameraLens(aspect, preset);
    return { fov, baseDistance: distance, pitch: lerp(cfg.pitchWide, cfg.pitchNarrow, narrow),
      lead: lerp(cfg.leadWide, cfg.leadNarrow, narrow), tallDistScale: cfg.tallDistScale };
  }
  setCameraDistance(preset, { immediate = false } = {}) {
    this.cameraDistance = normalizeCameraDistance(preset);
    this._lensTarget = this._computeLensTarget(this.width / this.height, this.cameraDistance);
    if (immediate || !this.proj || globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      this._stepCameraLens(0);
      this._updateCamera();
    }
  }
  _stepCameraLens(dt) {
    const target = this._lensTarget;
    if (!target) return;
    const previousFov = this.fov;
    const k = dt > 0 ? 1 - Math.exp(-dt * CAMERA_ZOOM_SMOOTH_RATE) : 1;
    let done = true;
    for (const key in target) {
      const value = k === 1 ? target[key] : lerp(this[key], target[key], k);
      this[key] = Math.abs(value - target[key]) < 1e-4 ? target[key] : value;
      if (this[key] !== target[key]) done = false;
    }
    if (done) this._lensTarget = null;
    this.groundOffset = CAMERA_TARGET_HEIGHT / Math.tan(this.pitch);
    if (dt <= 0 || this.fov !== previousFov) {
      this.proj = M.perspective(this.fov, this.width / this.height, 2, 900);
      this.projY = this.proj[5];
    }
  }
  // GAP-119: orig-ref/index.html @714500 w() + update @671065 — set reach target, 7/s enter, 5/s reset.
  setReach(x = 0, z = 0) {
    this.reachWantX = Number.isFinite(x) ? x : 0;
    this.reachWantZ = Number.isFinite(z) ? z : 0;
  }
  _stepReachTarget(dt) {
    if (!(dt > 0) || !Number.isFinite(dt)) return;
    const tx = this.reachWantX || 0, tz = this.reachWantZ || 0;
    const rate = (tx !== 0 || tz !== 0) ? REACH_ENTER_RATE : REACH_RESET_RATE;
    const k = 1 - Math.exp(-dt * rate);
    this.reachX = lerp(this.reachX ?? 0, tx, k);
    this.reachZ = lerp(this.reachZ ?? 0, tz, k);
  }
  _stepReach(aim, player, pos, entities, dt) {
    let x = 0, z = 0;
    if (aim && !aim.cancel && aim.castType !== 'self' && player?.alive && !this.manualTime) {
      const g = aimGeometry(aim, { ...pos, alive: true, facing: player.facing }, entities);
      const dx = (g.targetEntity?.x ?? aim.x) - pos.x;
      const dz = (g.targetEntity?.y ?? aim.y) - pos.y;
      const distance = Math.hypot(dx, dz);
      if (distance > 0 && Number.isFinite(distance)) {
        // Frame the midpoint, respecting both the cast range and the lead budget.
        let reach = Math.min(Math.min(distance, g.range) / 2, -this.lead);
        const viewZ = dz * (this.viewSign ?? 1);
        if (viewZ < 0) {
          const room = Math.max(0, this.nearGroundSpan + this.lead - (player.radius || 0));
          reach = Math.min(reach, room * distance / -viewZ);
        }
        x = dx / distance * reach;
        z = dz / distance * reach;
      }
    }
    this.setReach(x, z);
    this._stepReachTarget(dt);
  }
  // GAP-121: orig-ref/index.html @714500 E() + update @671065 — epic monster camera pull-back & focus lift.
  setTallFocus(t) {
    const v = Number(t);
    this.tallWant = Number.isFinite(v) ? Math.max(0, v) : 0;
  }
  _detectTallFocus(player, pos, entities, team = 'blue') {
    let want = 0;
    if (player?.alive && pos && !this.manualTime) {
      const range = (this.tallWant || 0) > 0 ? TALL_EXIT_RANGE : TALL_ENTER_RANGE;
      const rangeSq = range * range;
      for (const e of entities || []) {
        if (!e || e.type !== 'monster' || !e.alive) continue;
        const r = Number(e.radius) || 0;
        if (r < TALL_MIN_RADIUS) continue;
        if (e.visible === false || e.visibleTo?.[team] === false || e.invisibleTimer > 0) continue;
        const dx = e.x - pos.x, dz = e.y - pos.y;
        if (dx * dx + dz * dz <= rangeSq) {
          want = Math.max(want, r >= TALL_EPIC_RADIUS ? 1.5 : 1);
        }
      }
    }
    this.setTallFocus(want);
    return want;
  }
  _stepTallFocus(dt) {
    if (!(dt > 0) || !Number.isFinite(dt)) return this.tallK || 0;
    const k = 1 - Math.exp(-dt * TALL_SMOOTH_RATE);
    this.tallK = lerp(this.tallK ?? 0, this.tallWant ?? 0, k);
    return this.tallK;
  }
  _updateCamera() {
    const pitch = this.pitch ?? CAMERA_PITCH;
    if (this.baseDistance == null && Number.isFinite(this.distance)) this.baseDistance = this.distance;
    const tallK = this.tallK || 0;
    const baseDist = this.baseDistance ?? this.distance;
    const d = this.distance = baseDist * (1 + (this.tallDistScale ?? TALL_DIST_SCALE) * tallK);
    if (this.fov && this.height) {
      const halfSpan = Math.tan(this.fov / 2);
      const groundDistance = d + CAMERA_TARGET_HEIGHT / Math.sin(pitch);
      this.nearGroundSpan = groundDistance * halfSpan / (Math.sin(pitch) + halfSpan * Math.cos(pitch));
      this.viewSpan = d * 2 * halfSpan;
      this.scale = this.height / this.viewSpan;
    }
    // Keep the actual ground focus (including aim and follow offsets) inside
    // the field, without moving the tracking anchor or clipping a minimap peek.
    // The continuous 1024-unit floor then covers the whole 900-unit far plane.
    const bound = this.bound ?? MAP.bound;
    const tx = clamp(this.camera.x + (this.reachX || 0), -bound, bound), ty = CAMERA_TARGET_HEIGHT;
    // The lookAt point is above the ground. Offset it along the view ray so
    // the center pixel hits the intended ground point even as pitch changes.
    const sign = this.viewSign ?? 1;
    const groundZ = this.camera.y + sign * (this.manualTime > 0 ? 0 : (this.lead ?? 0) + TALL_FOCUS_OFFSET * tallK) + (this.reachZ || 0);
    const tz = this.targetZ = clamp(groundZ, -bound, bound) + sign * (this.groundOffset ?? 0);
    this.targetX = tx;
    const { x: ox = 0, y: oy = 0, roll = 0 } = this.cameraShake?.offset || {};
    const dx = ox, dy = oy * Math.cos(pitch), dz = -oy * Math.sin(pitch);
    this.eye = [tx + sign * dx, ty + Math.sin(pitch) * d + dy, tz + sign * (Math.cos(pitch) * d + dz)];
    M.lookAt(this.eye, [tx, ty, tz], roll ? [sign * Math.sin(roll), Math.cos(roll), 0] : undefined, this.view); M.mul(this.proj, this.view, this.vp); M.invert(this.vp, this.ivp);
    const v = this.view; this.right = [v[0], v[4], v[8]]; this.up = [v[1], v[5], v[9]];
  }
  get circles() { return this.vfx.castCircles; }
  get cameraShakeEnabled() { return this.cameraShake.enabled; }
  setCameraShake(enabled) {
    this.cameraShake.enabled = !!enabled;
    if (!this.cameraShake.enabled) this.clearShake();
  }
  getCameraShake() { return this.cameraShake.enabled; }
  clearShake() {
    this.cameraShake.trauma = 0; this.cameraShake.time = 0; this.cameraShake.offset = { x: 0, y: 0, roll: 0 };
    if (this.proj && this.distance) this._updateCamera();
  }
  getCameraShakeOffset() { const o = this.cameraShake.offset; return { x: o.x, y: o.y, roll: o.roll }; }
  shake(amount, x = null, y = null) {
    if (!this.cameraShake.enabled) return false;
    const strength = Number(amount);
    if (!Number.isFinite(strength) || strength <= 0) return false;
    let scale = 1;
    if (Number.isFinite(x) && Number.isFinite(y)) {
      const dist = Math.hypot(x - this.camera.x, y - this.camera.y);
      scale = dist <= 12 ? 1 : dist >= 32 ? 0 : 1 - (dist - 12) / 20;
    }
    if (scale <= 0) return false;
    this.cameraShake.trauma = Math.min(1, this.cameraShake.trauma + strength * scale);
    return true;
  }
  _stepShake(dt) {
    const aspect = this.width / Math.max(1, this.height);
    const unit = (this.distance || CAMERA_DISTANCE) * Math.tan((this.fov ?? CAMERA_FOV) / 2) * Math.min(1, aspect) / 10.4;
    return stepCameraShake(this.cameraShake, dt, unit);
  }
  /** Fraction of the viewport height covered by a hero standing at the camera target. */
  heroScreenFraction() { const a = this.project(this.camera.x, 0, this.camera.y), b = this.project(this.camera.x, HERO_HEIGHT, this.camera.y); return Math.abs(a.y - b.y) / this.height; }
  get pitchDegrees() { const dy = this.eye[1] - CAMERA_TARGET_HEIGHT, dz = this.eye[2] - this.targetZ; return Math.atan2(dy, Math.hypot(dz, this.eye[0] - this.targetX)) * 180 / Math.PI; }
  project(x, y, z, withVisibility = false) {
    const c = M.project(this.vp, x, y, z), w = c[3] || 1e-6;
    const nx = c[0] / w, ny = c[1] / w;
    const p = { x: (nx * .5 + .5) * this.width, y: (1 - (ny * .5 + .5)) * this.height, w: c[3] };
    // GAP-428: orig-ref/index.html worldToScreen @711184. Camera-space z < 0
    // is clip w > 0 here. Keep CSS-local coordinates for the existing app API.
    if (withVisibility) p.visible = c[3] > 0 && Math.abs(nx) <= 1.05 && Math.abs(ny) <= 1.05;
    return p;
  }
  worldToScreen(x, y) {
    const p = this.project(x, groundY(x, y), y, true);
    return { x: p.x, y: p.y, behind: p.w <= 0, visible: p.visible };
  }
  screenToWorld(px, py) {
    const nx = px / this.width * 2 - 1, ny = 1 - py / this.height * 2, a = M.project(this.ivp, nx, ny, -1), b = M.project(this.ivp, nx, ny, 1);
    const p0 = [a[0] / a[3], a[1] / a[3], a[2] / a[3]], p1 = [b[0] / b[3], b[1] / b[3], b[2] / b[3]], dy = p1[1] - p0[1];
    const t = Math.abs(dy) < 1e-6 ? 0 : -p0[1] / dy;
    return { x: clamp(p0[0] + (p1[0] - p0[0]) * t, -this.bound - 20, this.bound + 20), y: clamp(p0[2] + (p1[2] - p0[2]) * t, -this.bound - 20, this.bound + 20) };
  }
  resetCamera(player) { this.reachX = this.reachZ = 0; this.reachWantX = this.reachWantZ = 0; this.tallWant = 0; this.tallK = 0; if (player) { this.camera.x = player.x; this.camera.y = player.y; } this.hasCamera = true; this.manualTime = 0; this.prevPos?.clear(); this._projPrev?.clear(); this.cameraShake.trauma = 0; this.cameraShake.time = 0; this.cameraShake.offset = { x: 0, y: 0, roll: 0 }; this._stepCameraLens(0); this._updateCamera(); }
  snapshot(world) {
    if (!world?.entities) return;
    if (this.fxWorld !== world) { this.prevPos.clear(); this._projPrev?.clear(); }
    const live = new Set();
    for (const e of world.entities) {
      live.add(e.id);
      const p = this.prevPos.get(e.id);
      if (p) { p.x = e.x; p.y = e.y; p.alive = !!e.alive; }
      else this.prevPos.set(e.id, { x: e.x, y: e.y, alive: !!e.alive });
      // Catch-up may execute start and release before anything is drawn.
      // Keep the latest actual pending windup in the existing per-unit record.
      if (e.type === 'hero' && e._basicWindup) this.prevPos.get(e.id).basicWindup = e._basicWindup;
    }
    for (const id of this.prevPos.keys()) if (!live.has(id)) this.prevPos.delete(id);
    // GAP-558: snapshot projectile positions for prevPos -> pos render interpolation
    if (!this._projPrev) this._projPrev = new Map();
    const liveProj = new Set();
    for (const fx of world.effects || []) {
      if (fx?.kind !== 'projectile' || fx.id == null) continue;
      liveProj.add(fx.id);
      const maxLife = Math.max(1e-4, fx.maxLife || fx.duration || 0.45);
      const t = fx.t != null ? clamp(fx.t, 0, 1) : clamp(1 - (fx.life ?? maxLife) / maxLife, 0, 1);
      const px = fx.pos ? fx.pos.x : lerp(fx.fromX ?? fx.startX ?? fx.x ?? 0, fx.toX ?? fx.x ?? 0, t);
      const py = fx.pos ? (fx.pos.y ?? fx.pos.z ?? 0) : lerp(fx.fromY ?? fx.startY ?? fx.y ?? 0, fx.toY ?? fx.y ?? 0, t);
      const prev = this._projPrev.get(fx.id);
      if (prev) { prev.x = px; prev.y = py; prev.t = t; }
      else this._projPrev.set(fx.id, { x: px, y: py, t });
    }
    for (const id of this._projPrev.keys()) if (!liveProj.has(id)) this._projPrev.delete(id);
  }
  _renderPos(e, alpha) {
    if (alpha >= 1 - 1e-4) return { x: e.x, y: e.y };
    const prev = this.prevPos?.get(e.id);
    if (!prev || prev.alive !== !!e.alive) return { x: e.x, y: e.y };
    const dx = e.x - prev.x, dy = e.y - prev.y;
    if (dx * dx + dy * dy > 9) return { x: e.x, y: e.y };
    return { x: prev.x + dx * alpha, y: prev.y + dy * alpha };
  }
  panTo(x, y) { this.reachX = this.reachZ = 0; this.reachWantX = this.reachWantZ = 0; this.camera.x = clamp(x, -this.bound, this.bound); this.camera.y = clamp(y, -this.bound, this.bound); this.manualTime = 3.5; this.hasCamera = true; this._updateCamera(); }
  follow() { this.manualTime = 0; }
  setClock(t) { this.clock = t; }
  /** Ground-plane footprint of the viewport, used by the minimap view frame. */
  viewCorners() { return [[0, 0], [this.width, 0], [this.width, this.height], [0, this.height]].map(([x, y]) => this.screenToWorld(x, y)); }
  drawMinimap(canvas, world) { drawMinimap(canvas, world, this); }

  // ---- effect quads ------------------------------------------------------------
  _push(b, p, uv, c) { // p: 4 corners [x,y,z], uv rect, colour rgba
    if (b.n + 6 > b.max) return; const d = b.data; let o = b.n * 9;
    const put = (q, u, v) => { d[o++] = q[0]; d[o++] = q[1]; d[o++] = q[2]; d[o++] = u; d[o++] = v; d[o++] = c[0]; d[o++] = c[1]; d[o++] = c[2]; d[o++] = c[3]; };
    put(p[0], uv[0], uv[1]); put(p[1], uv[2], uv[1]); put(p[2], uv[2], uv[3]); put(p[0], uv[0], uv[1]); put(p[2], uv[2], uv[3]); put(p[3], uv[0], uv[3]); b.n += 6;
    if (this._decalXray && b !== this._decalXray) this._push(this._decalXray, p, uv, [c[0], c[1], c[2], c[3] * DECAL_XRAY_ALPHA]);
  }
  _flat(b, x, z, r, cell, c, rot = 0, y = null, stretch = 1) { // quad lying on the ground
    const gy = (y ?? groundY(x, z)) + .045, cs = Math.cos(rot) * r, sn = Math.sin(rot) * r;
    this._push(b, [[x - cs*stretch + sn, gy, z - sn*stretch - cs], [x + cs*stretch + sn, gy, z + sn*stretch - cs], [x + cs*stretch - sn, gy, z + sn*stretch + cs], [x - cs*stretch - sn, gy, z - sn*stretch + cs]], UV[cell], c);
  }
  _bill(b, x, y, z, r, cell, c) { // camera-facing quad
    const R = this.right, U = this.up;
    this._push(b, [[x - R[0] * r + U[0] * r, y - R[1] * r + U[1] * r, z - R[2] * r + U[2] * r], [x + R[0] * r + U[0] * r, y + R[1] * r + U[1] * r, z + R[2] * r + U[2] * r], [x + R[0] * r - U[0] * r, y + R[1] * r - U[1] * r, z + R[2] * r - U[2] * r], [x - R[0] * r - U[0] * r, y - R[1] * r - U[1] * r, z - R[2] * r - U[2] * r]], UV[cell], c);
  }
  _ribbon(b, x0, z0, x1, z1, y, w, c) { // horizontal streak between two points, soft across its width
    const dx = x1 - x0, dz = z1 - z0, l = Math.hypot(dx, dz) || 1, nx = -dz / l * w, nz = dx / l * w, u = UV[BLOB], um = (u[0] + u[2]) / 2;
    this._push(b, [[x0 - nx, y, z0 - nz], [x1 - nx, y, z1 - nz], [x1 + nx, y, z1 + nz], [x0 + nx, y, z0 + nz]], [um, u[1], um + .001, u[3]], c);
  }
  _ribbon3d(b, x0, y0, z0, x1, y1, z1, w, c, inner = null) { // camera-aligned 3D ribbon between two 3D endpoints
    const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
    const vx = this.eye[0] - (x0 + x1) * .5, vy = this.eye[1] - (y0 + y1) * .5, vz = this.eye[2] - (z0 + z1) * .5;
    let nx = dy * vz - dz * vy, ny = dz * vx - dx * vz, nz = dx * vy - dy * vx;
    const nl = Math.hypot(nx, ny, nz) || 1; nx = nx / nl * w; ny = ny / nl * w; nz = nz / nl * w;
    const u = UV[BLOB], um = (u[0] + u[2]) / 2, uv = [um, u[1], um + .001, u[3]];
    this._push(b, [[x0 - nx, y0 - ny, z0 - nz], [x1 - nx, y1 - ny, z1 - nz], [x1 + nx, y1 + ny, z1 + nz], [x0 + nx, y0 + ny, z0 + nz]], uv, c);
    if (inner) {
      const s = inner.width / w; nx *= s; ny *= s; nz *= s;
      this._push(b, [[x0 - nx, y0 - ny, z0 - nz], [x1 - nx, y1 - ny, z1 - nz], [x1 + nx, y1 + ny, z1 + nz], [x0 + nx, y0 + ny, z0 + nz]], uv, inner.color);
    }
  }
  _quad3d(b, cx, cy, cz, rx, ry, rz, ux, uy, uz, cell, c) { // arbitrary 3D oriented quad
    this._push(b, [
      [cx - rx + ux, cy - ry + uy, cz - rz + uz],
      [cx + rx + ux, cy + ry + uy, cz + rz + uz],
      [cx + rx - ux, cy + ry - uy, cz + rz - uz],
      [cx - rx - ux, cy - ry - uy, cz - rz - uz],
    ], UV[cell], c);
  }
  _rectGround(b, x, z, y, length, width, rot, cell, c) { // ground-aligned oriented rectangle
    const cs = Math.cos(rot), sn = Math.sin(rot), hl = length * .5, hw = width * .5;
    const lx = cs * hl, lz = sn * hl, wx = -sn * hw, wz = cs * hw;
    this._push(b, [[x - lx - wx, y, z - lz - wz], [x + lx - wx, y, z + lz - wz], [x + lx + wx, y, z + lz + wz], [x - lx + wx, y, z - lz + wz]], UV[cell], c);
  }
  _sector(b, x, z, y, r, a0, a1, c, segs = 16) { // filled ground circular sector/wedge
    const u = UV[BLOB], um = (u[0] + u[2]) / 2, vm = (u[1] + u[3]) / 2, uv = [um, vm, um + .001, vm + .001];
    for (let i = 0; i < segs; i++) {
      const t0 = lerp(a0, a1, i / segs), t1 = lerp(a0, a1, (i + 1) / segs);
      const p1 = [x + Math.cos(t0) * r, y, z + Math.sin(t0) * r], p2 = [x + Math.cos(t1) * r, y, z + Math.sin(t1) * r];
      this._push(b, [[x, y, z], p1, p2, [x, y, z]], uv, c);
    }
  }
  _ringArc(b, x, z, y, r0, r1, a0, a1, c) {
    const n = Math.max(2, Math.ceil(Math.abs(a1 - a0) / (Math.PI / 24)));
    const u = UV[BLOB], um = (u[0] + u[2]) / 2;
    for (let i = 0; i < n; i++) {
      const a = a0 + (a1 - a0) * i / n, next = a0 + (a1 - a0) * (i + 1) / n;
      const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(next), sb = Math.sin(next);
      this._push(b, [
        [x + ca * r1, y, z + sa * r1],
        [x + cb * r1, y, z + sb * r1],
        [x + cb * r0, y, z + sb * r0],
        [x + ca * r0, y, z + sa * r0],
      ], [um, u[1], um, u[3]], c);
    }
  }
  _arc(b, x, z, y, r0, r1, a0, a1, c) { // swoosh sector made of short ribbons
    const n = 10, u = UV[BLOB], um = (u[0] + u[2]) / 2;
    for (let i = 0; i < n; i++) { const t0 = lerp(a0, a1, i / n), t1 = lerp(a0, a1, (i + 1) / n), k = Math.sin((i + .5) / n * Math.PI), cc = [c[0], c[1], c[2], c[3] * k];
      this._push(b, [[x + Math.cos(t0) * r0, y, z + Math.sin(t0) * r0], [x + Math.cos(t1) * r0, y, z + Math.sin(t1) * r0], [x + Math.cos(t1) * r1, y, z + Math.sin(t1) * r1], [x + Math.cos(t0) * r1, y, z + Math.sin(t0) * r1]], [um, u[1], um + .001, (u[1] + u[3]) / 2], cc); }
  }
  _arc3d(b, x, y, z, r0, r1, a0, a1, tilt, yaw, c, segs = 14) { // 3D tilted axe/blade swoosh arc
    const cy = Math.cos(yaw), sy = Math.sin(yaw), ct = Math.cos(tilt), st = Math.sin(tilt);
    const pt = (ang, r) => {
      const d = ang - yaw, lx = Math.cos(d) * r, lz = Math.sin(d) * r;
      const wy = y + st * lz, lz2 = ct * lz;
      return [x + cy * lx - sy * lz2, wy, z + sy * lx + cy * lz2];
    };
    const u = UV[BLOB], um = (u[0] + u[2]) / 2, vm = (u[1] + u[3]) / 2;
    for (let i = 0; i < segs; i++) {
      const t0 = lerp(a0, a1, i / segs), t1 = lerp(a0, a1, (i + 1) / segs);
      const k = Math.sin((i + .5) / segs * Math.PI);
      const cc = [c[0], c[1], c[2], c[3] * k];
      this._push(b, [pt(t0, r0), pt(t1, r0), pt(t1, r1), pt(t0, r1)], [um, u[1], um + .001, vm], cc);
    }
  }
  _flush(b, additive) {
    if (!b.n) return; const gl = this.gl;
    gl.blendFunc(gl.SRC_ALPHA, additive ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(b.vao); gl.bindBuffer(gl.ARRAY_BUFFER, b.buf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, b.data, 0, b.n * 9); gl.drawArrays(gl.TRIANGLES, 0, b.n); b.n = 0;
  }

  // ---- frame ----------------------------------------------------------------
  draw(world, options = {}) {
    if (!world || this.lost) return;
    if (this._msaaPending) {
      this._syncMsaaTarget();
      this._msaaPending = false;
    }
    const t0 = performance.now(), { aim = null, showRanges = false, quality = 'high', dt = 1 / 60, alpha = 1 } = options, gl = this.gl, p = world.player, team = p?.team || 'blue';
    const interp = clamp(Number.isFinite(alpha) ? alpha : 1, 0, 1);
    this.playerId = p?.id;
    this.paletteViewer = team;
    this.clock += dt; this.time = world.time || 0; const T = this.clock;
    if (this.fxWorld !== world) { this.fxWorld = world; this._vfxDecorationState = null; this._vfxMutedSparks = null; this.state.clear(); this.prevPos.clear(); this._projPrev?.clear(); this.attachPoints.clear(); this.vfx.reset(world); this.envFx.reset(); this._rewardFloats = []; this._rimFlash = { blue: 0, red: 0 }; this._rimEventId = (world.events || []).reduce((m, ev) => Math.max(m, ev.id || 0), 0); }
    this._blessing = world._blessing || null;
    for (const team of ['blue', 'red']) this._rimFlash[team] = Math.max(0, this._rimFlash[team] - dt);
    for (const f of this._rewardFloats) f.age += dt;
    this._rewardFloats = this._rewardFloats.filter(f => f.age < f.life);
    for (const ev of world.events || []) {
      if (!(ev.id > this._rimEventId)) continue;
      this._rimEventId = ev.id;
      if (ev.key === 'epic_slain' && (ev.variant === 'abyss_drake' || ev.variant === 'star_colossus') && (ev.team === 'blue' || ev.team === 'red')) {
        this._rimFlash[ev.team] = RIM_FLASH_DURATION;
      }
      const spec = rewardFloatSpec(ev);
      if (spec) {
        const unit = (world.entities || []).find(e => e.id === ev.unitId);
        const fx = Number.isFinite(ev.x) ? ev.x : unit?.x, fy = Number.isFinite(ev.y) ? ev.y : unit?.y;
        if (Number.isFinite(fx) && Number.isFinite(fy)) {
          this._rewardFloats.push({ ...spec, unitId: ev.unitId, x: fx, y: fy, age: 0 });
          if (this._rewardFloats.length > 24) this._rewardFloats.splice(0, this._rewardFloats.length - 24);
        }
      }
    }
    const pPos = p ? this._renderPos(p, interp) : null;
    if (!this.hasCamera && pPos) this.resetCamera(pPos);
    if (this.manualTime > 0) this.manualTime = Math.max(0, this.manualTime - dt);
    else if (pPos) {
      const targetY = pPos.y + (options.panY ?? 0) * (this.viewSign ?? 1);
      const dx = pPos.x - this.camera.x, dy = targetY - this.camera.y;
      if (dx * dx + dy * dy > 2025) { this.camera.x = pPos.x; this.camera.y = targetY; }
      else { const k = 1 - Math.exp(-dt * 9); this.camera.x += dx * k; this.camera.y += dy * k; }
    }
    this._stepReach(aim, p, pPos, world.entities, dt);
    this._detectTallFocus(p, pPos, world.entities, team);
    this._stepCameraLens(dt);
    this._stepTallFocus(dt);
    this._stepShake(dt);
    this._updateCamera();
    // Test conservative world bounds against the four sides of the actual view.
    // Padding covers crowns, weapons, structure glows and head bars at the edge.
    const vp = this.vp, planes = [];
    for (const row of [0,1]) for (const sign of [-1,1]) {
      planes.push([vp[3]+sign*vp[row],vp[7]+sign*vp[row+4],
        vp[11]+sign*vp[row+8],vp[15]+sign*vp[row+12]]);
    }
    const near = (x0,x1,z0,z1) => planes.every(([x,y,z,w]) =>
      x*(x>0 ? x1 : x0) + Math.max(y*10,-y) + z*(z>0 ? z1 : z0) + w >= 0);

    const env = environmentQuality(quality);
    const profile = this._resolveFrameProfile(quality, options, dt);
    // gather visible units & advance per-frame animation/VFX state before shadow & color passes
    const units = [], seen = new Set();
    for (const e of world.entities || []) {
      const pad = Math.max(4,(e.radius || 1)*2);
      const structure = e.type === 'tower' || e.type === 'core';
      const friendly = e.team === team || e.team === 'neutral', vis = friendly || (e.visibleTo?.[team] !== false && !(e.invisibleTimer > 0));
      if (!near(e.x-pad,e.x+pad,e.y-pad,e.y+pad) || (!vis && !structure)) {
        // GAP-376: remember a skipped movable unit; do not advance its pose offscreen.
        const st = this.state.get(e.id);
        if (st && !structure) {
          st.poseCulled = true;
          if (e.type === 'minion' || e.type === 'monster') st.windup = e._minionWindup || e._basicWindup;
        }
        continue;
      }
      units.push(e); seen.add(e.id);
    }
    // Advance hero-specific & common VFX before drawing units so dash/leap interpolation applies this frame
    this.vfx.update(world, dt, quality, team);
    const envSnaps = [];
    for (const e of units) {
      if (e.type !== 'hero') continue;
      const vp = this.vfx.visualPos(e), ex = vp.active ? vp.x : e.x, ey = vp.active ? vp.y : e.y;
      envSnaps.push({ id: e.id, x: ex, y: ey, radius: e.radius || .6, alive: !!e.alive, moving: !!e.moving,
        inRiver: isRiverSurface(ex, ey),
        bushId: (MAP.bushes || []).findIndex(poly => inside(ex, ey, poly)),
        motion: vp.active ? vp.kind : (e._roll ? 'roll' : null), vanished: !!vp.vanished });
    }
    this.vfx.emitEnvFx(this.envFx.update(envSnaps, dt), quality);
    this._updateUnitAnimation(world, units, seen, dt, interp, T, quality);

    // Pass 0 (GAP-186): directional shadow map on high/medium tiers; low tier falls back to blob shadow
    let calls = 0, shadowActive = false;
    if (profile.shadow) {
      const sh = this._renderShadowPass(world, units, p, T, quality, env, profile);
      shadowActive = sh.ok;
      calls += sh.calls;
    }
    if (!profile.shadow) this._ensureShadowTarget(0);
    if (!shadowActive) {
      this._shadowState = { active: false, tex: this.dummyShadowTex, strength: 0, texel: 1, pcf: 0 };
    }
    const useBlobFallback = profile.blobFallback || !shadowActive;

    // Optional offscreen target for lightweight bloom (GAP-189: high tier on, medium/low off)
    const postTarget = this._ensurePostTarget(gl.drawingBufferWidth, gl.drawingBufferHeight,
      profile.bloomScale, profile.bloom ? profile.bloomLevels : 0);
    this._battlePassForFrame = !!this._msaaTarget?.framebuffer;
    if (this._battlePassForFrame) this._beginBattlePass();
    else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, postTarget ? postTarget.scene.fbo : null);
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      gl.colorMask(true, true, true, true);
      gl.clearColor(...ENV_COLORS.horizon, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    }
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);

    // ground
    this._atmoVec[0] = profile.riverAnim;
    this._atmoVec[1] = profile.jungleFog;
    this._atmoVec[2] = profile.baseGlow;
    this._atmoVec[3] = profile.jungleLight;
    this._detailVec[0] = profile.riverDetail;
    this._detailVec[1] = profile.grassLayer;
    this._detailVec[2] = profile.jungleDecal;
    this._detailVec[3] = profile.baseDecor;
    this._drawGround(env);
    this._drawCloudSea(env.cloudLayers);
    // static scenery
    this._useMesh(0); const I = IDENT; calls += 2;
    // _useMesh(0) binds the neutral material used by every static chunk below.
    gl.uniform1f(this.meshP.u.uWind, env.wind);
    if (profile.windScale !== 1) gl.uniform1f(this.meshP.u.uWind, env.wind * profile.windScale);
    gl.uniform1f(this.meshP.u.uGrassWind, 0);
    for (const c of this.chunks) if (near(c.x0, c.x1, c.z0, c.z1)) {
      const n = sceneryDrawCount(c, profile.props);
      if (n > 0) { this._draw(c.mesh, I, null, null, 0, null, 0, true, n); calls++; }
    }
    if (profile.riverDetail > 0.001 && this.detailRiverChunks) {
      for (const c of this.detailRiverChunks) if (near(c.x0, c.x1, c.z0, c.z1)) { this._draw(c.mesh, I, null, null, 0, null, 0, true); calls++; }
    }
    if (profile.baseDecor > 0.001 && this.detailBaseChunks) {
      for (const c of this.detailBaseChunks) if (near(c.x0, c.x1, c.z0, c.z1)) { this._draw(c.mesh, I, null, null, 0, null, 0, true); calls++; }
    }
    gl.uniform1f(this.meshP.u.uGrassWind, profile.grassWind);
    if (profile.foliage > 0) for (const c of this.tuftChunks) if (near(c.x0, c.x1, c.z0, c.z1)) {
      const n = sceneryDrawCount(c, profile.foliage);
      if (n > 0) { this._draw(c.mesh, I, null, null, 0, null, 0, true, n); calls++; }
    }
    if (profile.riverDetail > 0.001 && this.detailRiverGrassChunks) {
      for (const c of this.detailRiverGrassChunks) if (near(c.x0, c.x1, c.z0, c.z1)) { this._draw(c.mesh, I, null, null, 0, null, 0, true); calls++; }
    }
    if (profile.grassLayer > 0.001 && this.detailGrassChunks) {
      for (const c of this.detailGrassChunks) if (near(c.x0, c.x1, c.z0, c.z1)) { this._draw(c.mesh, I, null, null, 0, null, 0, true); calls++; }
    }

    gl.uniform1f(this.meshP.u.uWind, 0);
    gl.uniform1f(this.meshP.u.uGrassWind, 0);
    // ground decals (inlays, shadows, rings, typed aiming indicators, hero VFX decals)
    gl.enable(gl.BLEND); gl.depthMask(false);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); this._useMesh(1); this._draw(this.decals, I); calls++;
    if (profile.riverDetail > 0.001 && this.detailRiverDecals) { this._draw(this.detailRiverDecals, I); calls++; }
    if (profile.jungleDecal > 0.001 && this.detailJungleDecals) { this._draw(this.detailJungleDecals, I); calls++; }
    if (profile.baseDecor > 0.001 && this.detailBaseDecals) { this._draw(this.detailBaseDecals, I); calls++; }
    const fg = this.fx.ground, fa = this.fx.glow;
    for (const e of units) {
      const st = this.state.get(e.id), structure = e.type === 'tower' || e.type === 'core';
      if (!st || st.hidden) continue;
      const vp = e.type === 'hero' ? this.vfx.visualPos(e) : null;
      const vx = vp?.active ? vp.x : st.x, vy = vp?.active ? vp.y : st.y, lift = vp?.active ? vp.lift : 0;
      const statuses = this.vfx.statusFx.get(e.id);
      if (statuses) this._drawStatuses(statuses, fg, fa, vx, vy, lift, st.yaw, e);
      if (useBlobFallback) {
        const shadowScale = lift > 0 ? clamp(1 - lift * .08, .55, 1) : 1;
        const r = (structure ? e.radius * 1.5 : e.type === 'hero' ? .95 : (e.radius || .5) * 1.5) * shadowScale;
        this._flat(fg, vx + .17 * r, vy - .17 * r, r, BLOB, [0, 0, 0, .45 * st.fade * shadowScale], -Math.PI / 4, groundY(vx, vy), 1.35);
      }
      if (e.alive && (e.type === 'minion' || e.type === 'hero')) {
        const role = e.type === 'minion' ? 'minion' : e === p ? 'player' : e.team === team ? 'ally' : 'enemy';
        const plan = groundRingPlan({ role, yaw: st.yaw, time: T });
        const ringR = (role === 'minion' ? e.radius * plan.ringR : plan.ringR) * plan.pulse;
        const ringCol = plan.color || (relativeTeam(e.team, team) === 'blue' ? [.20, .52, 1, 1] : [1, .16, .13, 1]);
        const gy = groundY(vx, vy) + .045;
        this._flat(fg, vx, vy, ringR * plan.halo.rScale, BLOB, [ringCol[0], ringCol[1], ringCol[2], plan.halo.alpha]);
        if (plan.fill) this._flat(fg, vx, vy, plan.fill.r * plan.fill.scale, BLOB, plan.fill.color);
        if (plan.gap) this._ringArc(fg, vx, vy, gy, ringR * .92, ringR * 1.08, plan.gap.a0, plan.gap.a1, ringCol);
        else this._flat(fg, vx, vy, ringR, RING, ringCol);
        if (plan.arrow) this._ringArc(fg, vx, vy, gy, ringR * plan.arrow.rIn, ringR * plan.arrow.rOut, plan.arrow.angle - plan.arrow.half, plan.arrow.angle + plan.arrow.half, ringCol);
        if (plan.ticks) for (const a of plan.ticks) this._ringArc(fg, vx, vy, gy, ringR * (RING_TICK_R - RING_TICK_WIDTH / 2), ringR * (RING_TICK_R + RING_TICK_WIDTH / 2), a - RING_TICK_HALF, a + RING_TICK_HALF, ringCol);
      }
    }
    if (p && p.alive && pPos) {
      if (aim) this._drawAim(fg, fa, { ...p, x: pPos.x, y: pPos.y }, world, aim);
      else if (showRanges) this._flat(fg, pPos.x, pPos.y, (p.range || 6) * 1.11, RING, [.55, .92, 1, .7]);
      const mt = p.moveTarget; if (mt && Number.isFinite(mt.x)) this._flat(fg, mt.x, mt.y, .45 + Math.sin(T * 9) * .08, RING, [1, .95, .68, .8]);
    }
    this._drawMapAtmosphereFx(fg, fa, world, T, profile, near);
    const decorationTier = stepVfxDecorationTier(this._vfxDecorationState ??= {}, profile.effectiveTier, dt);
    this._effects(world, dt, fg, fa, p, team, this.fx.xray, interp, decorationTier);
    gl.useProgram(this.fxP.p); gl.uniformMatrix4fv(this.fxP.u.uVP, false, this.vp); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.atlas); gl.uniform1i(this.fxP.u.uTex, 0);
    this._flush(fg, false); calls++;
    gl.disable(gl.BLEND); gl.depthMask(true);

    // Structures are opaque occluders, like the terrain already in the depth buffer.
    const isStructure = e => e.type === 'tower' || e.type === 'core';
    this._useMesh(0);
    for (const e of units) {
      if (!isStructure(e)) continue;
      const st = this.state.get(e.id); if (!st || st.hidden) continue;
      calls += this._unit(e, st, p, T, fa, dt, quality);
    }
    // xray pass (GAP-302/310): compare against scenery/structure depth, never unit self-depth.
    // Draw before movable units so their visible opaque fragments also cover any xray behind them.
    gl.enable(gl.BLEND); gl.depthMask(false); gl.depthFunc(gl.GREATER);
    this._useMesh(1);
    for (const e of units) {
      const st = this.state.get(e.id); if (!st || st.hidden) continue;
      if (isStructure(e)) continue;
      const friendly = e.team === team || e.team === 'neutral';
      const visible = friendly || (e.visibleTo?.[team] !== false && !(e.invisibleTimer > 0));
      const plan = e.type === 'hero' ? st.heroFrame?.xray
        : xrayPlan({ isPlayer: e.id === this.playerId, team: e.team, playerTeam: team, alive: !!e.alive, spawnT: st.spawnT, visible });
      if (plan) calls += this._unit(e, st, p, T, fa, 0, quality, { alpha: plan.alpha, rgb: hex(plan.color).slice(0, 3), dt });
    }
    if (this.fx.xray.n) {
      gl.useProgram(this.fxP.p); gl.uniformMatrix4fv(this.fxP.u.uVP, false, this.vp); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.atlas); gl.uniform1i(this.fxP.u.uTex, 0);
      this._flush(this.fx.xray, false); calls++;
    }
    gl.depthFunc(gl.LEQUAL);
    // Movable units: normal opaque material/depth writes, after the occlusion-only pass.
    gl.disable(gl.BLEND); gl.depthMask(true);
    this._useMesh(0);
    for (const e of units) {
      if (isStructure(e)) continue;
      const st = this.state.get(e.id); if (!st || st.hidden) continue;
      // r307: constant alpha also covers opaque mesh parts and outlines.
      const opacity = bushOpacity(e);
      if (opacity < 1) {
        gl.enable(gl.BLEND);
        gl.blendColor(0, 0, 0, opacity);
        gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);
      }
      calls += this._unit(e, st, p, T, fa, dt, quality);
      if (opacity < 1) {
        gl.disable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      }
    }
    // GAP-560: opaque projectile mesh bodies after the xray pass, before additive glow billboards.
    calls += this._drawProjectileMeshes();
    gl.enable(gl.BLEND); gl.depthMask(false);
    // GAP-561: depth-tested ghost meshes do not write depth. Sort far to near
    // in view space so nearer ghosts blend over earlier ones.
    if (this._projEchoDraws?.length) {
      const v = this.view;
      this._projEchoDraws.sort((a, b) => (a.x - b.x) * v[2] + (a.y - b.y) * v[6] + (a.z - b.z) * v[10]);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      calls += this._drawProjectileMeshes(this._projEchoDraws);
    }
    // additive glows, projectiles, beams
    gl.useProgram(this.fxP.p); gl.uniformMatrix4fv(this.fxP.u.uVP, false, this.vp); gl.bindTexture(gl.TEXTURE_2D, this.atlas);
    this._flush(fa, true); calls++;
    gl.disable(gl.BLEND); gl.depthMask(true); gl.bindVertexArray(null);
    if (postTarget) calls += this._applyBloomPass(postTarget, profile);

    this._presentBattlePass();
    this._overlay(world, units, p, team);
    if ((this._gc = (this._gc || 0) + 1) % 180 === 0) { const ids = new Set((world.entities || []).map(e => e.id)); for (const id of this.state.keys()) if (!ids.has(id)) this.state.delete(id); }
    this.stats.drawCalls = calls; this.stats.frameMs = performance.now() - t0; this.stats.units = units.length;
    this.stats.shadow = shadowActive; this.stats.shadowSize = shadowActive ? profile.shadowSize : 0;
    this.stats.blobFallback = useBlobFallback; this.stats.bloom = !!postTarget;
    this.stats.renderTier = profile.effectiveTier;
    this.stats.atmosphere = profile.atmosphere;
    this.stats.riverAnim = profile.riverAnim;
    this.stats.jungleFog = profile.jungleFog;
    this.stats.jungleLight = profile.jungleLight;
    this.stats.grassWind = profile.grassWind;
    this.stats.baseGlow = profile.baseGlow;
    this.stats.mapDetail = profile.mapDetail;
    this.stats.riverDetail = profile.riverDetail;
    this.stats.grassLayer = profile.grassLayer;
    this.stats.jungleDecal = profile.jungleDecal;
    this.stats.baseDecor = profile.baseDecor;
    this.stats.detailTriangles = this.detailTriangles || 0;
    this.stats.triangles = this.triangles || 0;
    this.stats.foliage = profile.foliage;
    this.stats.props = profile.props;
    this.stats.sceneryRank = profile.sceneryRank;
  }
  _drawMapAtmosphereFx(fg, fa, world, T, profile, near) {
    if (profile.jungleFog > 0.001) {
      const puffs = evaluateJungleMistPlan(T, MAP.camps, profile.jungleFog);
      for (const m of puffs) {
        if (!near(m.x - m.r, m.x + m.r, m.z - m.r, m.z + m.r)) continue;
        this._flat(fg, m.x, m.z, m.r, DUST, [m.color[0], m.color[1], m.color[2], m.alpha], m.rot, m.y);
      }
    }
    if (profile.baseGlow > 0.001) {
      const spriteMap = { BLOB, RING, SPARK, GLINT };
      const entities = world.entities || [];
      for (const t of ['blue', 'red']) {
        const coreEnt = entities.find(e => e.type === 'core' && e.team === t);
        const corePos = coreEnt ? { x: coreEnt.x, y: coreEnt.y } : MAP.cores[t];
        const fntPos = MAP.fountains[t];
        if (!near(Math.min(corePos.x, fntPos.x) - 10, Math.max(corePos.x, fntPos.x) + 10,
                  Math.min(corePos.y, fntPos.y) - 10, Math.max(corePos.y, fntPos.y) + 10)) continue;
        const plan = evaluateBaseAuraPlan(T, relativeTeam(t, world.player?.team), corePos, fntPos, profile.baseGlow, coreEnt ? !!coreEnt.alive : true);
        for (const q of plan.ground) {
          this._flat(fg, q.x, q.z, q.r, spriteMap[q.sprite] ?? BLOB, q.color, 0, q.y);
        }
        for (const q of plan.glow) {
          const sp = spriteMap[q.sprite] ?? BLOB;
          if (q.kind === 'flat') this._flat(fa, q.x, q.z, q.r, sp, q.color, 0, q.y);
          else this._bill(fa, q.x, q.y, q.z, q.r, sp, q.color);
        }
      }
    }
  }
  _updateUnitAnimation(world, units, seen, dt, interp, T, quality) {
    for (const e of units) {
      const pos = this._renderPos(e, interp);
      this._state(e, dt, pos.x, pos.y);
      const st = this.state.get(e.id);
      if (e.type === 'hero' && st) {
        // Only X-ray duplicates the solve. With no X-ray the established opaque-only
        // update and previous shadow palette avoid allocating/cloning any scratch cloth.
        const playerTeam = world.player?.team || 'blue';
        const visible = e.team === playerTeam || e.team === 'neutral' ||
          (e.visibleTo?.[playerTeam] !== false && !(e.invisibleTimer > 0));
        const willXray = !st.hidden && xrayPlan({
          isPlayer: e.id === world.player?.id, team: e.team, playerTeam, alive: !!e.alive, spawnT: st.spawnT, visible,
        });
        // X-ray actors share one scratch sample with the shadow and opaque passes;
        // only the opaque pass may publish that sample to the live state.
        st.heroFrame = willXray ? { T, dt, xray: willXray } : null;
      }
    }
    this._ingestHeroSkills(world, seen, dt);
  }
  _ingestHeroSkills(world, seen, dt = 0) {
    if (!this._seenFx) this._seenFx = new WeakSet();
    // _state has advanced older poses; new effects enter the same frame at dt,
    // matching the former ingest-before-step timing without losing new actors.
    const age = Math.max(0, dt);
    for (const fx of world.effects || []) {
      if (!fx || this._seenFx.has(fx)) continue;
      this._seenFx.add(fx);
      const uid = fx.unitId;
      // Consume effects of culled/hidden units without posing them or replaying
      // their old casts when visible again. Newly visible states already exist.
      if (!uid || (seen && !seen.has(uid))) continue;
      const st = this.state.get(uid);
      if (!st) continue;
      const hid = fx.heroId;
      if (hid === 'tank') {
        if (fx.vfx === 'tank_s1_dash' || (fx.kind === 'cast' && fx.slot === 0)) { st.skill = 's1'; st.skillT = age; st.skillDur = 0.55; }
        else if (fx.vfx === 'tank_s2_burst' || (fx.kind === 'cast' && fx.slot === 1)) { st.skill = 's2'; st.skillT = age; st.skillDur = 0.65; }
        else if (fx.vfx === 'tank_ult_leap' || (fx.kind === 'cast' && fx.slot === 2)) { st.skill = 'ult'; st.skillT = age; st.skillDur = 0.85; }
      } else if (hid === 'fighter') {
        if (fx.vfx === 'fighter_s1_slash' || (fx.kind === 'cast' && fx.slot === 0)) { st.skill = 's1'; st.skillT = age; st.skillDur = 0.58; }
        else if (fx.vfx === 'fighter_s2_dash' || (fx.kind === 'cast' && fx.slot === 1)) { st.skill = 's2'; st.skillT = age; st.skillDur = 0.48; }
        else if (fx.vfx === 'fighter_ult_tick' || (fx.kind === 'cast' && fx.slot === 2)) { st.skill = 'ult'; st.skillT = age; st.skillDur = Math.max(st.skillDur || 0, 1.2); }
      } else if (hid === 'mage') {
        if (fx.vfx === 'mage_s1_wave' || (fx.kind === 'cast' && fx.slot === 0)) { st.skill = 's1'; st.skillT = age; st.skillDur = 0.65; }
        else if (fx.vfx === 'mage_s2_well' || (fx.kind === 'cast' && fx.slot === 1)) { st.skill = 's2'; st.skillT = age; st.skillDur = 0.72; }
        else if (fx.vfx === 'mage_ult_wave' || (fx.kind === 'cast' && fx.slot === 2)) { st.skill = 'ult'; st.skillT = age; st.skillDur = Math.max(st.skillDur || 0, 1.4); }
      } else if (hid === 'assassin') {
        if (fx.vfx === 'assassin_s1_dash' || (fx.kind === 'cast' && fx.slot === 0)) { st.skill = 's1'; st.skillT = age; st.skillDur = 0.45; }
        else if (fx.vfx === 'assassin_s2_dagger' || (fx.kind === 'cast' && fx.slot === 1)) { st.skill = 's2'; st.skillT = age; st.skillDur = 0.52; }
        else if (fx.vfx === 'assassin_ult_blink' || fx.vfx === 'assassin_ult_strike' || (fx.kind === 'cast' && fx.slot === 2)) { st.skill = 'ult'; st.skillT = age; st.skillDur = Math.max(st.skillDur || 0, 0.95); }
      } else if (hid === 'marksman') {
        if (fx.vfx === 'marksman_s1_arrow' || (fx.kind === 'cast' && fx.slot === 0)) { st.skill = 's1'; st.skillT = age; st.skillDur = 0.62; }
        else if (fx.kind === 'cast' && fx.slot === 1) { st.skill = 's2'; st.skillT = age; st.skillDur = 0.52; }
        else if (fx.vfx === 'marksman_s2_land' && st.skill !== 's2') { st.skill = 's2'; st.skillT = 0.36 + age; st.skillDur = 0.52; }
        else if (fx.vfx === 'marksman_ult_wave' || (fx.kind === 'cast' && fx.slot === 2)) { st.skill = 'ult'; st.skillT = age; st.skillDur = Math.max(st.skillDur || 0, 0.72); }
      }
    }
  }
  _state(e, dt, rx = e.x, ry = e.y) {
    let st = this.state.get(e.id);
    const culled = st?.poseCulled;
    if (!st) {
      st = {
        yaw: e.facing || 0, yawVel: 0, walk: (e.id * 1.7) % TAU, stride: ((e.id * 0.27) % 1), move: 0,
        x: rx, y: ry, atk: -1, atkCount: 0, flash: 0, dead: 0, fade: 1, hidden: false, gy: groundY(rx, ry),
        lastSeenHit: -99, lastFlashStart: -99, airborneDur: 0, airborneProg: 0, spawnT: 1, wasAlive: !!e.alive,
        skill: null, skillT: 0, skillDur: 0.6,
        cape: null,
        blendState: { action: null, curPose: null, fromPose: null, blendT: 1, blendDur: 0.12 },
      };
      this.state.set(e.id, st);
    } else if (st.poseCulled) {
      // GAP-376: orig-ref/index.html @1342095 (brief: culled/fresh puppet.snap).
      // Drop the previous pose and secondary motion before the first new frame.
      // Do not interpret the unobserved displacement as a frame of locomotion.
      st.poseCulled = false;
      st.x = rx; st.y = ry; st.gy = groundY(rx, ry);
      st.yaw = e.facing || 0; st.yawVel = 0; st.move = 0; st.moveHold = 0;
      st.blendState = { action: null, curPose: null, fromPose: null, blendT: 1, blendDur: 0.12 };
      st.cape = st.spareCape = null; st.simpleCape = null; st.standards = null;
      if (e.type === 'hero') {
        st.basicWindup = null; st.atk = -1;
        st.basicSnapshot = this.prevPos?.get(e.id)?.basicWindup;
        st.skill = null; st.skillT = 0;
      }
      delete st.lastClothTime;
    }
    // GAP-313: orig-ref/index.html @1343283 supplies shield/shieldBreak to the body.
    // Retain the last visible shield during the existing local .45s break cue
    // (sim.js tank_shield_break); like VfxController, observe depletion/expiry.
    // Advance once in frame state, never in the shadow or xray draw passes.
    if (e.type === 'hero') {
      const shield = e.alive && Number.isFinite(e.shield) && e.shield > 0 ? e.shield : 0;
      const step = Number.isFinite(dt) ? Math.max(0, dt) : 0;
      const gap = Number.isFinite(this.clock) && Number.isFinite(st.shieldBodySeenAt) &&
        (this.clock < st.shieldBodySeenAt || this.clock - st.shieldBodySeenAt > step + 1e-6);
      // Do not replay a break after culling/fog, death or a new shield.
      if (!e.alive || gap || shield > 0) st.shieldBodyBreak = null;
      else if (st.shieldBodyValue > 0) st.shieldBodyBreak = { shield: st.shieldBodyValue, t: 0 };
      else if (st.shieldBodyBreak) {
        st.shieldBodyBreak.t = Math.min(1, st.shieldBodyBreak.t + step / .45);
        if (st.shieldBodyBreak.t >= 1) st.shieldBodyBreak = null;
      }
      st.shieldBodyValue = shield;
      st.shieldBodySeenAt = this.clock;
    }
    if (e.type === 'hero') this._updateBasicPose(e, st, dt);
    const field = e.type === 'minion' || e.type === 'monster';
    if (field) {
      const w = e.type === 'minion' ? e._minionWindup : e._basicWindup;
      const cue = e.variant === 'star_colossus' ? .366 : e.variant === 'melee' || e.variant === 'super' ? .38 : .5;
      if (e._coopBasicAttack !== undefined) {
        this._updateCoopBasicPose(e, st, cue);
      } else if (!e.alive || (culled && (!w || w === st.windup || e.attackFlash !== .24))) {
        st.windup = w; st.atk = -1; // Ignore old pending identities on re-entry.
      } else if (w) {
        if (w !== st.windup) {
          st.windup = w; st.atk = 0; st.atkCount = (st.atkCount + 1) % 3;
          // Interpolate to the first eligible 30 Hz tick, never past the gate.
          st.rate = 30 * cue / Math.max(1, Math.ceil((w.at - this.time) * 30 - 1e-8));
        } else if (st.atk >= 0) st.atk = Math.min(.97 * cue, st.atk + dt * st.rate);
      } else if (st.windup) {
        st.atk = st.atk >= 0 && this.time + 1e-8 >= st.windup.at &&
          Number.isFinite(e.attackTimer) && e.attackTimer > 0 ? cue : -1;
        st.windup = null;
      } else if (st.atk >= 0) {
        st.atk += dt / .42;
        if (st.atk >= 1) st.atk = -1;
      }
    }
    if (dt > 0) {
      const d = Math.hypot(rx - st.x, ry - st.y), speed = d / dt, teleported = d > 3; st.x = rx; st.y = ry;
      const isPlayer = e.id === this.playerId;
      const moving = isPlayer ? updateLocomotion(st, speed, dt, e.alive, teleported) : e.alive && !teleported && speed > .6;
      if (!isPlayer) st.move += ((moving ? 1 : 0) - st.move) * (1 - Math.exp(-dt * 12));
      if (e.type === 'hero') {
        const g = HERO_GAIT[e.heroId] || GAIT_DEFAULTS;
        const ws = HERO_SPECS[e.heroId] ? computeHeroWorldScale(HERO_SPECS[e.heroId], e.heroId).worldScale : HERO_SCALE;
        if (moving && !teleported) advanceStride(st, Math.min(d, 12 * dt), g.stride, ws);
      } else if (moving) {
        st.walk += Math.min(speed, 12) * dt * 1.75;
      }
      const prevYaw = st.yaw;
      st.yaw += angDiff(e.facing || 0, st.yaw) * (1 - Math.exp(-dt * 14));
      st.yawVel = angDiff(st.yaw, prevYaw) / Math.max(dt, 1e-4);
      if (!field && e.type !== 'hero') {
        if ((e.attackFlash || 0) > st.flash + .05) { st.atk = 0; st.atkCount = ((st.atkCount || 0) + 1) % 3; }
        st.flash = e.attackFlash || 0;
        if (st.atk >= 0) { st.atk += dt / .42; if (st.atk >= 1) st.atk = -1; }
      }
      if (st.skill) { st.skillT = (st.skillT || 0) + dt; if (st.skillT >= (st.skillDur || 0.6)) { st.skill = null; st.skillT = 0; } }
      st.gy += (groundY(rx, ry) - st.gy) * (1 - Math.exp(-dt * 16));
      // Hit-flash cooldown gate (0.25s cooldown, 0.16s quadratic decay)
      const hitT = e.lastHitTime ?? -99;
      if (hitT !== st.lastSeenHit) {
        if (hitT - st.lastFlashStart >= HIT_FLASH_COOLDOWN || hitT < st.lastFlashStart) st.lastFlashStart = hitT;
        st.lastSeenHit = hitT;
      }
      // Airborne knockup arc progression
      if (e.airborneTimer > 0 && e.alive) {
        st.airborneDur = Math.max(st.airborneDur || 0, e.airborneTimer);
        st.airborneProg = clamp(1 - e.airborneTimer / Math.max(0.05, st.airborneDur), 0, 1);
      } else {
        st.airborneDur = 0; st.airborneProg = 0;
      }
      if (e.type === 'hero') {
        if (e.alive && !st.wasAlive) st.spawnT = 0;
        else if (e.alive) st.spawnT = Math.min(1, (st.spawnT ?? 1) + dt / SPAWN_POSE_DURATION);
        st.wasAlive = !!e.alive;
      }
      // Pose blend progress & 2-segment damped cape chain update
      if (st.blendState.blendT < 1) st.blendState.blendT = Math.min(1, st.blendState.blendT + dt / Math.max(0.05, st.blendState.blendDur));
      if (!e.alive && e.type !== 'tower' && e.type !== 'core') {
        st.dead += dt;
        st.fade = 1 - smooth(e.type === 'hero' ? 1.8 : .35, e.type === 'hero' ? 2.6 : .6, st.dead);
        st.hidden = st.fade <= .01;
      } else {
        st.dead = 0; st.fade = 1; st.hidden = false;
      }
    } else {
      st.x = rx; st.y = ry; st.gy = groundY(rx, ry);
      const hitT = e.lastHitTime ?? -99;
      if (hitT !== st.lastSeenHit) {
        if (hitT - st.lastFlashStart >= HIT_FLASH_COOLDOWN || hitT < st.lastFlashStart) st.lastFlashStart = hitT;
        st.lastSeenHit = hitT;
      }
    }
    return st;
  }
  _updateCoopBasicPose(e, st, cue) {
    const pose=e._coopBasicAttack;
    if(!e.alive||!pose) {st.atk=-1;return;}
    if(st.coopAttackSeq!==pose.seq) {
      st.coopAttackSeq=pose.seq;
      st.atkCount=((st.atkCount||0)+1)%3;
    }
    const phase=pose.follow ? cue+pose.progress/.42 : Math.min(cue-1e-5,cue*pose.progress);
    st.atk=phase>=1 ? -1 : phase;
  }
  _updateBasicPose(e, st, dt) {
    if (!e.alive) { st.basicWindup = null; st.atk = -1; return; }
    // Marksman's arrow separates at authored a=.35; mage's pluck glow peaks
    // at a=.38. The melee contact key is phase .55. Keep these pose curves.
    const cue = e.heroId === 'marksman' ? .4 + (.35 - .30) * .6 / .7 + 1e-8
      : e.heroId === 'mage' ? .4 + (.38 - .30) * .6 / .7 : .55;
    if(e._coopBasicAttack!==undefined) {this._updateCoopBasicPose(e,st,cue);return;}
    const pending = e._basicWindup;
    if (Number.isFinite(pending?.at)) {
      st.basicSnapshot = pending;
      if (st.basicWindup?.pending !== pending) {
        // attackFlash is only a start-age hint, not the release or cancellation signal.
        const age = .24 - clamp(e.attackFlash || 0, 0, .24);
        st.basicWindup = { pending, start: Math.min(this.time - age, pending.at) };
        st.atkCount = ((st.atkCount || 0) + 1) % 3;
      }
      st.atk = Math.min(cue - 1e-5, cue * clamp((this.time - st.basicWindup.start) /
        Math.max(1e-8, pending.at - st.basicWindup.start), 0, 1));
      return;
    }
    if (st.basicWindup) {
      const { pending: resolved } = st.basicWindup;
      st.basicWindup = null;
      // Simulation clears a cancelled windup and zeroes attackTimer; a
      // released attack retains its cooldown. Do not animate a fake strike.
      st.atk = e.attackTimer > 0 && this.time + 1e-8 >= resolved.at ? cue : -1;
      return;
    }
    const snapshot = this.prevPos?.get(e.id)?.basicWindup;
    if (snapshot && snapshot !== st.basicSnapshot) {
      st.basicSnapshot = snapshot;
      if (e.attackTimer > 0 && e.attackFlash > 0 && this.time + 1e-8 >= snapshot.at) {
        st.atkCount = ((st.atkCount || 0) + 1) % 3;
        st.atk = cue;
        return;
      }
    }
    if (st.atk >= 0) {
      st.atk += dt / .42; // Keep the prior authored follow-through speed.
      if (st.atk >= 1) st.atk = -1;
    }
  }
  _unit(e, st, p, T, fa, dt = 0, quality = 'high', xray = null, shadowOnly = false, towerVariant = null) {
    const isHero = e.type === 'hero', paletteTeam = relativeTeam(e.team || 'blue', p?.team || this.paletteViewer);
    const heroFlash = !shadowOnly && isHero && e.alive ? computeHitFlash(this.time - st.lastFlashStart) : 0;
    const hit = !shadowOnly && !isHero && this.time - (e.lastHitTime ?? -9) < .09 && e.alive ? HIT_ADD : null, tm = TEAM[paletteTeam];
    if (e.type === 'tower' || e.type === 'core') {
      if (xray) return 0;
      const key = e.type + paletteTeam + (e.tier || 0); let m = towerVariant || this.towerModels.get(key);
      if (!m) { const src = e.type === 'tower' ? tower(paletteTeam, e.tier || 1) : core(paletteTeam); m = { base: mesh(this.gl, src.base), gem: mesh(this.gl, src.gem), ruin: mesh(this.gl, src.ruin), gemY: src.gemY }; this.towerModels.set(key, m); }
      const root = M.translate(e.x, 0, e.y, this.rootMatrix);
      if (!e.alive) { this._draw(m.ruin, root); return 1; }
      this._draw(m.base, m.scale ? M.trs(e.x, 0, e.y, 0, m.scale) : root, null, hit);
      const c = hex(tm), bob = Math.sin(T * 1.6 + e.id) * .12, shielded = e.protected ? .55 : 1;
      if (e.type === 'tower') {
        const y = m.gemY + bob;
        this._draw(m.gem, M.trs(e.x, y, e.y, T * .9 + e.id, m.scale || 1), [shielded, shielded, shielded, 1], hit);
        if (!shadowOnly && fa) {
          const center = y + (m.scale ? .30 * m.scale : .7);
          this._bill(fa, e.x, center, e.y, 1.7, BLOB, [...c.slice(0, 3), (.30 + Math.sin(T * 2) * .05) * shielded]);
          if (quality !== 'low') this._bill(fa, e.x, 2 * center - y, e.y, .68 + Math.sin(T * 3) * .12, SPARK, [1, 1, 1, .58 * shielded]);
        }
      } else {
        this._draw(m.gem, M.mul(M.translate(e.x, m.gemY + bob * .6, e.y, root), M.rotY(T * .35, this.partMatrix), root), null, hit);
        if (!shadowOnly && fa) {
          this._bill(fa, e.x, m.gemY + 2.6, e.y, 3.6, BLOB, [c[0], c[1], c[2], .07 + Math.sin(T * 2) * .01]);
          this._bill(fa, e.x, m.gemY + 4.4, e.y, 1.1 + Math.sin(T * 3) * .1, SPARK, [1, 1, 1, .2]);
        }
      }
      return 2;
    }
    // The occlusion prepass predicts the same frame pose without advancing the live
    // cape/flag solvers or blend state before the opaque draw (even dt=0 can mutate them).
    // Low quality uses a simple angular cape only in the color passes.
    // An explicitly forced shadow still uses the original bind pose.
    const frame = isHero && st.heroFrame?.T === T && !(shadowOnly && quality === 'low') ? st.heroFrame : null;
    if (xray && ((isHero && !frame) || e.variant === 'super')) st = structuredClone(st);
    if (xray) dt = xray.dt ?? dt;
    let model, scale = 1;
    if (isHero) { model = this._hero(e.heroId, paletteTeam); scale = model.worldScale || HERO_SCALE; }
    else {
      const isMeleeMinion = e.type === 'minion' && (e.variant || 'melee') === 'melee';
      const isRangedMinion = e.type === 'minion' && e.variant === 'ranged';
      if (isMeleeMinion) model = this._meleeMinionAsset(paletteTeam);
      else if (isRangedMinion) model = this._rangedMinionAsset(paletteTeam);
      if (model) scale = isRangedMinion ? RANGED_MINION_ASSET_SCALE : MELEE_MINION_ASSET_SCALE;
      else {
        scale = fieldUnitScale(e.type, e.variant);
        model = this._model(`${e.type}:${e.variant}:${paletteTeam}`, () => buildFieldUnit(e.type, e.variant, paletteTeam));
      }
    }
    const vp = isHero ? this.vfx.visualPos(e) : null;
    const stealth = e.invisibleTimer > 0 || !!vp?.vanished;
    if (shadowOnly && stealth) return 0;
    const vx = vp?.active ? vp.x : st.x, vy = vp?.active ? vp.y : st.y;
    const airborneLift = isHero && e.alive && e.airborneTimer > 0 ? 4 * AIRBORNE_PEAK_Y * st.airborneProg * (1 - st.airborneProg) : 0;
    const lift = (vp?.active ? vp.lift : 0) + airborneLift;
    const isRig16 = model.rig === 'humanoid16';
    const fall = e.alive || isRig16 ? 0 : smooth(0, .3, st.dead);
    const sink = e.alive ? 0 : (1 - st.fade) * (isRig16 ? .45 : .9);
    const root = M.translate(vx, st.gy + lift - sink, vy, this.rootMatrix), part = this.partMatrix;
    const spinAura = isHero && e.heroId === 'fighter' && e.alive ? this.vfx.spinAuras.get(e.id) : null;
    const fighterSpinning = !!(isHero && e.heroId === 'fighter' && e.alive && (spinAura || (e._spinUntil || 0) > this.time));
    const spinExtra = !isRig16 && fighterSpinning ? (spinAura ? spinAura.age * (spinAura.haloSpeed || 12) : T * 12) : 0;
    M.mul(root, M.rotY(Math.PI / 2 - st.yaw - spinExtra, part), root);
    if (spinExtra) M.mul(root, M.rotX(.12, part), root);
    if (fall > 0) {
      M.mul(root, M.rotX(-fall * 1.5, part), root);
      M.mul(root, M.translate(0, fall * .1, 0, part), root);
    }
    if (!isRig16 && e.stunTimer > 0 && e.alive) M.mul(root, M.rotZ(Math.sin(T * 14) * .06, part), root);
    M.mul(root, M.scale(scale, scale, scale, part), root);
    const tint = vp?.vanished ? VANISH_TINT : stealth ? STEALTH : e.alive ? null : [.62, .62, .66, 1];
    const teamHex = TEAM_MAIN[paletteTeam] || TEAM_MAIN.blue;
    const teamMix = model.teamBaked && model.team === paletteTeam ? 0 : 1;
    const activeSkill = !e.alive ? null : (
      fighterSpinning ? 'ult'
      : vp?.active && vp.kind === 'dash' && (e.heroId === 'tank' || e.heroId === 'assassin') ? 's1'
      : vp?.active && vp.kind === 'dash' && e.heroId === 'fighter' ? 's2'
      : vp?.active && vp.kind === 'leap' && e.heroId === 'tank' ? 'ult'
      : vp?.active && vp.kind === 'roll' && e.heroId === 'marksman' ? 's2'
      : st.skill
    );
    const activeSkillProg = fighterSpinning ? clamp((spinAura ? spinAura.age : (T % 3)) / 3, 0, 1)
      : vp?.active && ((activeSkill === 's1' && (e.heroId === 'tank' || e.heroId === 'assassin')) || (activeSkill === 's2' && (e.heroId === 'fighter' || e.heroId === 'marksman')) || (activeSkill === 'ult' && e.heroId === 'tank')) ? vp.t
      : (st.skill ? clamp((st.skillT || 0) / Math.max(0.05, st.skillDur || 0.6), 0, 1) : 0);
    if (frame && !frame.prepared) {
      frame.prepared = true;
      frame.blendState = st.blendState ? { ...st.blendState } : null;
      if (quality === 'low') {
        frame.cloth = null;
        frame.simpleCape = st.simpleCape ? { ...st.simpleCape } : newSimpleCape();
        frame.angles = stepSimpleCape(frame.simpleCape, frame.dt, st.move, st.yawVel, T, e.id*.9);
      } else {
        frame.cloth = !st.cape || T - st.lastClothTime > .15 || T < st.lastClothTime
          ? newCapeState() : (shadowOnly || xray ? copyClothHistory(st.cape, st.spareCape ?? undefined) : st.cape);
      }
    }
    if (!frame && isHero && !shadowOnly) {
      if (quality === 'low') st.cape = null;
      else if (!st.cape || T - st.lastClothTime > .15 || T < st.lastClothTime) st.cape = newCapeState();
      st.lastClothTime = T;
    }
    const poseInput = {
      walk: st.walk, stride: st.stride, move: e.alive ? st.move : 0, atk: e.alive ? st.atk : -1, atkVariant: st.atkCount || 0,
      skill: activeSkill, skillProg: activeSkillProg, spinAge: spinAura ? spinAura.age : (fighterSpinning ? (T % 3) : undefined),
      guard: e.alive && e.heroId === 'tank' && (e.shield || 0) > 0,
      t: T + e.id,
      dead: e.alive ? 0 : st.dead, stunned: e.alive && e.stunTimer > 0 && !(e.airborneTimer > 0),
      airborne: e.alive && e.airborneTimer > 0 ? e.airborneTimer : 0, airborneProg: st.airborneProg,
      standards: !shadowOnly && e.variant === 'super' ? (st.standards ??= []) : null,
      cloth: frame ? frame.cloth : st.cape, clothDt: frame ? frame.dt : dt, phase: e.id * .9,
      heroFrame: frame,
      capeAngles: frame?.angles ?? (!shadowOnly && quality === 'low' && isHero
        ? stepSimpleCape(st.simpleCape ??= newSimpleCape(), dt, st.move, st.yawVel, T, e.id*.9) : null),
      spawnT: isHero ? st.spawnT : 1,
      hitAmp: isHero && e.alive ? computeHitPoseAmp(this.time - st.lastFlashStart) : 0,
      blendState: frame ? frame.blendState : st.blendState,
      attachId: !xray && isHero && e.alive ? e.id : null,
    };
    if (shadowOnly) return this._drawModel(model, root, poseInput, null, null, 0, null, 0, false, null);
    const blessingLeft = this._blessing && (e.team === 'blue' || e.team === 'red') ? Math.max(0, (this._blessing[e.team] || 0) - this.time) : 0;
    const rimInfo = e.alive ? computeRim({ blessingLeft, rimLeft: this._rimFlash?.[e.team] || 0, isMinion: e.type === 'minion' }) : null;
    const rimCol = isHero && rimInfo && rimInfo.rim > 0 ? outlineColorForRim(rimInfo) : null;
    const goldAdd = !isHero && e.type === 'minion' && rimInfo && rimInfo.glow > 0
      ? [rimInfo.gold[0] * rimInfo.glow * 0.35, rimInfo.gold[1] * rimInfo.glow * 0.35, rimInfo.gold[2] * rimInfo.glow * 0.35] : null;
    const unitAdd = goldAdd ? [(hit?.[0] || 0) + goldAdd[0], (hit?.[1] || 0) + goldAdd[1], (hit?.[2] || 0) + goldAdd[2]] : hit;
    const calls = xray
      ? this._drawModel(model, root, poseInput, [0, 0, 0, xray.alpha], xray.rgb, 0, null, 0, false, null)
      : this._drawModel(model, root, poseInput, tint, unitAdd, heroFlash, hex(teamHex), teamMix, !stealth, rimCol);
    if (!xray && frame) {
      // Swap only after the opaque pass. The other passes share the same
      // solve without advancing or overwriting the live cloth.
      if (st.cape !== frame.cloth) st.spareCape = st.cape;
      st.cape = frame.cloth;
      if (frame.simpleCape) st.simpleCape = frame.simpleCape;
      st.blendState = frame.blendState;
      st.lastClothTime = T;
    }
    if (!xray && fa && isHero && e.alive && (e.shield > 0 || st.shieldBodyBreak)) this._shieldBody(fa, e, vx, st.gy + lift, vy);
    return calls;
  }
  _shieldBody(fa, e, x, gy, z) {
    const live = Number.isFinite(e.shield) && e.shield > 0;
    const broken = live ? null : this.state?.get(e.id)?.shieldBodyBreak;
    const plan = shieldBodyPlan({ kind: e.type, team: relativeTeam(e.team, this.paletteViewer), radius: e.radius,
      shield: live ? e.shield : (broken?.shield ?? 0), maxHp: e.maxHp, breakT: broken?.t ?? 0 });
    if (!plan) return;
    const c = hex(plan.color), col = [c[0], c[1], c[2], plan.alpha];
    for (let i = 0; i < plan.segments; i++) {
      const a = i / plan.segments * TAU, px = x + Math.cos(a) * plan.radius, pz = z + Math.sin(a) * plan.radius;
      const tx = -Math.sin(a) * plan.radius * Math.PI / plan.segments, tz = Math.cos(a) * plan.radius * Math.PI / plan.segments;
      this._quad3d(fa, px, gy + plan.baseY + plan.height / 2, pz, tx, 0, tz, 0, plan.height / 2, 0, BLOB, col);
    }
    this._flat(fa, x, z, plan.radius, RING, [c[0], c[1], c[2], plan.alpha * 1.6], 0, gy + plan.baseY + plan.height);
    this._flat(fa, x, z, plan.radius, RING, [c[0], c[1], c[2], plan.alpha * 1.2], 0, gy + plan.baseY);
  }
  _drawAim(fg, fa, p, world, aim) {
    const g = aimGeometry(aim, p, world.entities || []);
    if (!g) return;
    const col = (c, a) => { const h = hex(c); return [h[0], h[1], h[2], a]; };
    const gy = groundY(g.x, g.y) + .065;
    const main = col(g.color, .82), fill = col(g.color, .22), bright = col(g.bright, .96);
    this.lastAimType = g.castType;
    if (g.castType === 'direction') {
      const cx = g.x + g.dirX * g.range * .5, cz = g.y + g.dirY * g.range * .5;
      this._rectGround(fg, cx, cz, gy, g.range, g.width, g.yaw, RECT_GUIDE, main);
      this._rectGround(fa, cx, cz, gy + .01, g.range, g.width * .62, g.yaw, RECT_GUIDE, col(g.bright, .36));
      return;
    }
    if (g.castType === 'cone') {
      const half = g.angle * .5, a0 = g.yaw - half, a1 = g.yaw + half;
      this._sector(fg, g.x, g.y, gy, g.range, a0, a1, fill, 18);
      this._arc(fg, g.x, g.y, gy + .01, g.range * .9, g.range * 1.03, a0, a1, bright);
      this._ribbon(fg, g.x, g.y, g.x + Math.cos(a0) * g.range, g.y + Math.sin(a0) * g.range, gy + .015, .09, bright);
      this._ribbon(fg, g.x, g.y, g.x + Math.cos(a1) * g.range, g.y + Math.sin(a1) * g.range, gy + .015, .09, bright);
      return;
    }
    if (g.castType === 'position') {
      this._flat(fg, g.x, g.y, g.range * 1.11, RING, col(g.color, .68), 0, gy);
      this._flat(fg, g.targetX, g.targetY, g.radius, BLOB, col(g.color, .28), 0, gy + .01);
      this._flat(fg, g.targetX, g.targetY, g.radius * 1.11, RING, bright, 0, gy + .015);
      return;
    }
    if (g.castType === 'target') {
      this._flat(fg, g.x, g.y, g.range * 1.11, RING, col(g.color, .68), 0, gy);
      if (g.targetEntity) {
        const te = g.targetEntity, ty = groundY(te.x, te.y) + .08;
        this._flat(fg, te.x, te.y, (te.radius || .75) + .85, LOCK_RING, bright, this.clock * 1.4, ty);
        this._ribbon3d(fa, g.x, groundY(g.x, g.y) + 1.1, g.y, te.x, groundY(te.x, te.y) + 1.1, te.y, .16, col(g.bright, .88));
      }
      return;
    }
    // self
    const r = Math.max(1.4, g.radius);
    this._flat(fg, g.x, g.y, r, BLOB, col(g.color, .26), 0, gy);
    this._flat(fg, g.x, g.y, r * 1.11, RING, bright, 0, gy + .01);
  }
  // Only called for visible units, using the same interpolated origin as their shadow.
  _drawStatuses(statuses, fg, fa, x, z, lift, yaw, e) {
    const gy = groundY(x, z), y = gy + lift;
    const scale = e.type === 'hero' ? 1 : clamp((e.radius || .5) * 1.4, .55, 1.6);
    for (const { kind, age, value } of statuses.values()) {
      const pulse = 1 + .08 * Math.sin(age * 7);
      if (kind === 'stun') {
        for (let i = 0; i < 3; i++) {
          const a = age * 4 + i * TAU / 3;
          this._bill(fa, x + .65 * scale * Math.cos(a), y + (2.6 + .13 * Math.sin(a * 2)) * scale,
            z + .65 * scale * Math.sin(a), .34 * scale, GLINT, [1, .78, .15, 1]);
        }
      } else if (kind === 'slow') {
        this._flat(fg, x, z, 1.18 * scale, CRACKS, [.35, .72, 1, .85]);
        this._flat(fa, x, z, 1.26 * scale, RING, [.28, .75, 1, .55 * pulse], 0, gy + .03);
      } else if (kind === 'haste') {
        const dx = Math.cos(yaw), dz = Math.sin(yaw);
        for (const side of [-.48, .48]) {
          const px = x - dz * side, pz = z + dx * side;
          this._ribbon(fa, px, pz, px - dx * 1.55 * pulse, pz - dz * 1.55 * pulse,
            y + .24, .12, [.32, 1, .72, .84]);
        }
      } else if (kind === 'recall') {
        const r = .48 + 1.62 * clamp(value / 5, 0, 1);
        this._flat(fa, x, z, r, LOCK_RING, [.25, .8, 1, .95], age * 1.6);
        this._flat(fa, x, z, r, SWIRL, [.55, .9, 1, .65], -age * 2);
        for (let i = 0; i < 2; i++) {
          this._quad3d(fa, x, gy + 2.5, z, i ? r : 0, 0, i ? 0 : r, 0, 2.5, 0,
            BLOB, [.18, .68, 1, .42 * pulse]);
        }
      } else if (kind === 'restore') {
        for (let i = 0; i < 3; i++) {
          const t = (age + i / 3) % 1, a = age * 2 + i * TAU / 3;
          this._bill(fa, x + .78 * Math.cos(a), y + .2 + t * 2, z + .78 * Math.sin(a),
            .32, GLINT, [.22, 1, .42, Math.sin(t * Math.PI)]);
        }
      } else if (kind === 'tower_focus') {
        for (let i = 0; i < value; i++) {
          this._bill(fa, x + (i - (value - 1) / 2) * .34, y + 3.15, z, .2 * pulse, SPARK, [1, .22, .06, 1]);
        }
      } else if (kind === 'untargetable') {
        this._flat(fa, x, z, 1.1 * pulse, SWIRL, [.7, .42, 1, .68], -age * 6, y + .16);
      } else if (kind === 'unstoppable') {
        this._flat(fa, x, z, 1.28, SHIELD_MARK, [1, .68, .18, .85], yaw, y + .12);
      }
    }
  }
  _projectileMesh(type) {
    if (!this._projMeshes) this._projMeshes = new Map();
    let m = this._projMeshes.get(type);
    if (!m && this.gl) {
      m = mesh(this.gl, buildProjectileGeo(type));
      this._projMeshes.set(type, m);
    }
    return m || null;
  }
  _drawProjectileMeshes(list = this._projDraws) {
    if (!list || !list.length) return 0;
    let calls = 0;
    for (const item of list) {
      const m = this._projectileMesh(item.meshType);
      if (!m) continue;
      const mat = M.chain(
        M.translate(item.x, item.y, item.z),
        M.rotY(item.yaw),
        M.rotX(item.pitch),
        item.yawSpin ? M.rotY(item.yawSpin) : IDENT,
        item.roll ? M.rotZ(item.roll) : IDENT,
        M.scale(item.scale),
      );
      this._draw(m, mat, item.tint, item.add);
      calls++;
    }
    return calls;
  }
  _resolveProjectileEndpoints(fx, entities, byId) {
    let source = null, target = null;
    const sid = fx.ownerId ?? fx.sourceId ?? fx.unitId;
    if (sid != null) source = byId.get(sid) || null;
    if (fx.targetId != null) target = byId.get(fx.targetId) || null;
    if (!source && entities.length) {
      let bestD = Infinity;
      for (const e of entities) {
        if (!e.alive || (fx.team && e.team !== fx.team)) continue;
        const d = Math.hypot(e.x - fx.x, e.y - fx.y);
        const tol = Math.max((e.radius || 0.6) + 1.2, 2.0);
        if (d <= tol && d < bestD) { bestD = d; source = e; }
      }
    }
    if (!target && fx.toX != null && fx.toY != null && entities.length) {
      let bestD = Infinity;
      for (const e of entities) {
        if (fx.team && e.team === fx.team) continue;
        const d = Math.hypot(e.x - fx.toX, e.y - fx.toY);
        const tol = Math.max((e.radius || 0.6) + 1.5, 2.2);
        if (d <= tol && d < bestD) { bestD = d; target = e; }
      }
    }
    return { source, target };
  }
  _warningOutline(fg, d, plan, y, color) {
    const outer = d.radius * plan.edgeRadiusScale;
    if (plan.outline === 'continuous') {
      this._flat(fg, d.x, d.y, outer, RING, color, 0, y);
      return;
    }
    // One chord quad per dash. Sample the existing ring's radial cross-section;
    // no _ringArc subdivision and no broader/more opaque replacement texture.
    const innerRatio = .72; // includes both the bright and secondary atlas bands
    const inner = outer * innerRatio;
    const step = TAU / plan.dashCount;
    const u = UV[RING], mid = (u[0] + u[2]) * .5;
    const uv = [mid, u[3], mid, lerp((u[1] + u[3]) * .5, u[3], innerRatio)];
    for (let i = 0; i < plan.dashCount; i++) {
      const a = i * step, b = a + step * plan.dashDuty;
      const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
      this._push(fg, [
        [d.x + ca * outer, y + .045, d.y + sa * outer],
        [d.x + cb * outer, y + .045, d.y + sb * outer],
        [d.x + cb * inner, y + .045, d.y + sb * inner],
        [d.x + ca * inner, y + .045, d.y + sa * inner],
      ], uv, color);
    }
  }
  _optionalSparkOffscreen(x, y, z, r) {
    // Same four corners that _bill would submit. Reject only if the whole quad
    // is beyond one common side plane, with a little edge guard. Near-plane /
    // nonfinite inputs stay on the old path. Never use this on long segments.
    let left = true, right = true, top = true, bottom = true;
    const R = this.right, U = this.up;
    if (!R || !U || !this.vp || !Number.isFinite(r) || r < 0 || r > .3) return false;
    for (const side of [-1, 1]) for (const height of [-1, 1]) {
      const c = M.project(this.vp, x + (side * R[0] + height * U[0]) * r,
        y + (side * R[1] + height * U[1]) * r, z + (side * R[2] + height * U[2]) * r);
      if (!(c[3] > 0) || !Number.isFinite(c[0]) || !Number.isFinite(c[1])) return false;
      const lim = c[3] * 1.05;
      left &&= c[0] < -lim; right &&= c[0] > lim;
      top &&= c[1] > lim; bottom &&= c[1] < -lim;
    }
    return left || right || top || bottom;
  }
  _effects(world, dt, fg, fa, p, playerTeam = 'blue', xb = null, interp = 1, decorationTier = 'high') {
    let decalVis = 1;
    const col = (c, a) => { const h = hex(c || '#ffffff'); return [h[0], h[1], h[2], a * decalVis]; };
    const vfx = this.vfx;
    this._projDraws = []; this._projEchoDraws = [];

    // 1. Render procedural decals (telegraphs, cracks, shield marks, moon emblems, swirls, shock rings)
    for (const d of vfx.decals) {
      if (d.delay > 0) continue;
      decalVis = d.vis ?? 1;
      if (decalVis <= 0) continue;
      this._decalXray = d.xray && xb ? xb : null;
      const t = clamp(d.age / Math.max(.001, d.life), 0, 1);
      const y = groundY(d.x, d.y) + .055;
      if (d.kind === 'telegraph') {
        // Eligibility has already been determined above. Priority does not
        // grant visibility, and releasing cues retain their outline style.
        const cue = { decal: d, visible: true };
        if (classifyDecalCue(cue) === VFX_CUE_PRIORITY.inactive) continue;
        const plan = telegraphReadabilityPlan(cue);
        if (!plan) continue;
        this._warningOutline(fg, d, plan, y + .02, col(d.color, plan.edgeAlpha));
        this._sector(fg, d.x, d.y, y + .01, d.radius * clamp(t, plan.fillMinRatio, 1),
          0, TAU, col(d.color, plan.fillAlphaBase + plan.fillAlphaRise * t), plan.fillSegments);
      } else if (d.kind === 'cracks') {
        const a = (1 - smooth(.65, 1, t)) * .92;
        if (d.under) this._flat(fg, d.x, d.y, d.radius * 1.04, CRACKS, col(d.under, a * .85), d.rot, y);
        this._flat(fa, d.x, d.y, d.radius, CRACKS, col(d.color, a * .9), d.rot, y + .015);
      } else if (d.kind === 'shieldMark') {
        const a = smooth(0, .08, t) * (1 - smooth(.62, 1, t));
        if (d.under) this._flat(fg, d.x, d.y, d.radius * 1.06, SHIELD_MARK, col(d.under, a * .85), d.rot, y + .01);
        this._flat(fa, d.x, d.y, d.radius, SHIELD_MARK, col(d.color, a * .95), d.rot, y + .02);
      } else if (d.kind === 'streak') {
        const a = (1 - smooth(.35, 1, t)) * .85;
        if (d.under) this._rectGround(fg, d.x, d.y, y, d.length, d.width, d.rot, STREAK, col(d.under, a * .5));
        this._rectGround(fa, d.x, d.y, y + .015, d.length, d.width * .75, d.rot, STREAK, col(d.color, a));
      } else if (d.kind === 'moon') {
        const a = smooth(0, .12, t) * (1 - smooth(.68, 1, t));
        if (d.under) this._flat(fg, d.x, d.y, d.radius * 1.08, MOON, col(d.under, a * .45), d.rot, y);
        this._flat(fa, d.x, d.y, d.radius, MOON, col(d.color, a * .92), d.rot, y + .018);
      } else if (d.kind === 'swirl') {
        const a = smooth(0, .15, t) * (1 - smooth(.85, 1, t));
        if (d.under) this._flat(fg, d.x, d.y, d.radius * 1.02, SWIRL, col(d.under, a * .38), d.age * (d.spin || 2.5), y);
        this._flat(fa, d.x, d.y, d.radius, SWIRL, col(d.color, a * .85), d.age * (d.spin || 2.5), y + .015);
      } else if (d.kind === 'ring' || d.kind === 'ripple') {
        const rad = lerp(d.radius0 ?? d.radius * .3, d.radius, smooth(0, 1, t));
        const a = (1 - t) * .92;
        this._flat(fa, d.x, d.y, rad * 1.11, RING, col(d.color, a), 0, y + .02);
        if (d.kind === 'ripple') this._flat(fa, d.x, d.y, rad * .72 * 1.11, RING, col(d.color, a * .65), 0, y + .022);
      } else if (d.kind === 'inkStroke') {
        const a = smooth(0, .06, t) * (1 - smooth(.65, 1, t));
        this._rectGround(fg, d.x, d.y, y + .01, d.length, d.width, d.rot, INK_STROKE, col(d.color || '#0e0a16', a * .92));
        if (d.edge) this._rectGround(fa, d.x, d.y, y + .022, d.length * .92, d.width * .26, d.rot, STREAK, col(d.steel || d.edge, a * .78));
      } else if (d.kind === 'inkBlot') {
        const a = smooth(0, .08, t) * (1 - smooth(.68, 1, t));
        this._flat(fg, d.x, d.y, d.radius, INK_BLOT, col(d.color || '#0e0a16', a * .85), d.rot || 0, y + .008);
      } else if (d.kind === 'scroll') {
        const unroll = clamp(d.age / Math.max(.05, d.unrollDur || .3), .08, 1);
        const a = smooth(0, .08, t) * (1 - smooth(.72, 1, t));
        const curLen = (d.length || 4) * unroll;
        const cx = (d.startX ?? d.x) + Math.cos(d.rot || 0) * curLen * .5;
        const cz = (d.startY ?? d.y) + Math.sin(d.rot || 0) * curLen * .5;
        this._rectGround(fg, cx, cz, y + .014, curLen, d.width || 2.0, d.rot || 0, SCROLL, col(d.color || '#cdbf88', a * .95));
        this._rectGround(fa, cx, cz, y + .022, curLen * .96, (d.width || 2.0) * .16, d.rot || 0, STREAK, col(VFX_PALETTES.assassin.hot, a * .45 * (1 - unroll * .5)));
      } else if (d.kind === 'coneScorch') {
        const a = smooth(0, .06, t) * (1 - smooth(.55, 1, t));
        const half = (d.angle || 1.92) * .5, a0 = (d.yaw || 0) - half, a1 = (d.yaw || 0) + half;
        this._sector(fg, d.x, d.y, y + .006, d.radius, a0, a1, col(d.under || '#26100e', a * .54), 18);
        this._sector(fa, d.x, d.y, y + .014, d.radius * .96, a0, a1, col(d.color || '#ff5a1e', a * .34), 18);
        this._arc(fa, d.x, d.y, y + .02, d.radius * .84, d.radius * 1.02, a0, a1, col(d.hot || '#ffae38', a * .88));
      }
    }

    decalVis = 1; this._decalXray = null;

    // 2. Render Fan Kuai s2 3-orbiting 3D shield plates + team-colored aura ring, and Li Guang crit-ready aura
    for (const aura of vfx.orbitShields.values()) {
      const y = groundY(aura.x, aura.y);
      const hostile = aura.team !== playerTeam;
      const zoneCol = hostile ? VFX_PALETTES.common.teleEnemy : VFX_PALETTES.tank.accent;
      this._flat(fg, aura.x, aura.y, aura.radius * 1.11, RING, col(zoneCol, .5), 0, y + .05);
      const appear = clamp(aura.age * 5, 0, 1);
      for (let i = 0; i < aura.plates; i++) {
        const a = aura.phase + aura.age * aura.angularSpeed + i * TAU / aura.plates;
        const px = aura.x + Math.cos(a) * aura.orbitRadius, pz = aura.y + Math.sin(a) * aura.orbitRadius;
        const tx = -Math.sin(a) * .72 * appear, tz = Math.cos(a) * .72 * appear;
        this._quad3d(fa, px, y + 1.05, pz, tx, 0, tz, 0, .92 * appear, 0, SHIELD_PLATE, col(VFX_PALETTES.tank.hot, .9));
        this._quad3d(fg, px, y + 1.05, pz, tx * .88, 0, tz * .88, 0, .82 * appear, 0, SHIELD_PLATE, col(VFX_PALETTES.tank.deep, .45));
      }
    }
    for (const ca of vfx.critAuras.values()) {
      const y = groundY(ca.x, ca.y), pulse = 1 + Math.sin(ca.age * 8) * .08;
      this._flat(fa, ca.x, ca.y, 1.38 * pulse, RING, col(VFX_PALETTES.marksman.accent, .72), ca.age * 2, y + .08);
      this._bill(fa, ca.x, y + 1.45, ca.y, .72 * pulse, GLINT, col(VFX_PALETTES.marksman.hot, .55));
    }
    // Cheng Yaojin ult continuous 3s whirlwind: team zone ring + center inverted cone (h=2.1, 7 rad/s) + dual counter-rotating 12 rad/s axe halos
    for (const sa of vfx.spinAuras.values()) {
      const y = groundY(sa.x, sa.y), PF = VFX_PALETTES.fighter;
      const hostile = sa.team !== playerTeam;
      const zoneCol = hostile ? VFX_PALETTES.common.teleEnemy : PF.glow;
      this._flat(fg, sa.x, sa.y, sa.radius * 1.11, RING, col(zoneCol, .84), 0, y + .05);
      this._flat(fg, sa.x, sa.y, sa.radius * .94, SWIRL, col(PF.dark, .34), -sa.age * 5, y + .04);
      // Center inverted-cone whirlwind (height 2.1, spin 7 rad/s)
      const coneH = sa.coneHeight || 2.1, coneSpin = sa.coneSpin || 7;
      for (let lv = 0; lv < 5; lv++) {
        const frac = lv / 4;
        const rad = lerp(.55, sa.radius * .62, frac);
        const ly = y + .22 + frac * (coneH - .22);
        const rot = sa.age * coneSpin + lv * .95;
        this._flat(fa, sa.x, sa.y, rad, SWIRL, col(lv % 2 === 0 ? PF.spinOrange : PF.glow, .46 + frac * .18), rot, ly);
      }
      for (let w = 0; w < 3; w++) {
        const a0 = sa.age * coneSpin + w * TAU / 3, a1 = a0 + 1.1;
        this._ribbon3d(fa, sa.x + Math.cos(a0) * .6, y + .25, sa.y + Math.sin(a0) * .6, sa.x + Math.cos(a1) * (sa.radius * .58), y + coneH, sa.y + Math.sin(a1) * (sa.radius * .58), .22, col(PF.spinOrange, .55));
      }
      // Dual counter-rotating 360° axe blade halos (12 rad/s, heights 0.85 & 1.30, tilts ±0.10)
      const loAng = sa.phase + sa.age * (sa.haloSpeed || 12);
      const hiAng = sa.phase - sa.age * (sa.haloSpeed || 12) + 1.25;
      for (let b = 0; b < 2; b++) {
        const la = loAng + b * Math.PI, ha = hiAng + b * Math.PI;
        this._arc3d(fa, sa.x, y + .85, sa.y, sa.radius * .48, sa.radius * .98, la - 1.25, la + 1.25, .10, la, col(PF.glow, .88), 12);
        this._arc3d(fa, sa.x, y + .87, sa.y, sa.radius * .72, sa.radius * 1.02, la - 1.1, la + 1.1, .10, la, col(PF.hot, .72), 10);
        this._arc3d(fa, sa.x, y + 1.30, sa.y, sa.radius * .54, sa.radius * 1.01, ha - 1.2, ha + 1.2, -.10, ha, col(PF.hot, .82), 12);
        this._arc3d(fa, sa.x, y + 1.32, sa.y, sa.radius * .78, sa.radius * 1.04, ha - 1.0, ha + 1.0, -.10, ha, col('#fff4cc', .64), 10);
      }
    }

    // 3. Render 3D shapes (shield plates, slash waves, radial ground waves, sonic hoops, pillars, waves, geese)
    for (const s of vfx.shapes) {
      if (s.delay > 0) continue;
      const t = clamp(s.age / Math.max(.001, s.life), 0, 1);
      const a = smooth(0, .1, t) * (1 - smooth(.65, 1, t));
      const gy = groundY(s.x, s.z);
      if (s.kind === 'shieldPlate') {
        const sc = lerp(s.scale0 || 1.8, s.scale1 || 2.4, t) * .45;
        const rx = -Math.sin(s.yaw || 0) * sc, rz = Math.cos(s.yaw || 0) * sc;
        this._quad3d(fa, s.x, gy + (s.y || 1.05), s.z, rx, 0, rz, 0, sc * 1.18, 0, SHIELD_PLATE, col(s.color, a * .95));
      } else if (s.kind === 'slashWave') {
        const sc = lerp(s.scale0 || 1.2, s.scale1 || 2.0, t);
        this._flat(fa, s.x, s.z, sc, CRESCENT, col(s.color, a * .9), s.yaw || 0, gy + (s.y || 1.0));
      } else if (s.kind === 'groundWave') {
        const sc = lerp(s.scale0 || .8, s.scale1 || 1.5, t);
        const rx = -Math.sin(s.yaw) * sc * .7, rz = Math.cos(s.yaw) * sc * .7;
        this._quad3d(fa, s.x, gy + .45 * sc, s.z, rx, 0, rz, Math.cos(s.yaw) * .22 * sc, sc * .68, Math.sin(s.yaw) * .22 * sc, CRESCENT, col(s.color, a * .92));
      } else if (s.kind === 'hoop') {
        const sc = lerp(s.scale0 || .4, s.scale1 || 1.6, t);
        if (s.vertical) {
          const rx = -Math.sin(s.yaw || 0) * sc, rz = Math.cos(s.yaw || 0) * sc;
          this._quad3d(fa, s.x, gy + (s.y || 1.4), s.z, rx, 0, rz, 0, sc, 0, RING, col(s.color, a * .95));
        } else {
          this._flat(fa, s.x, s.z, sc * 1.11, RING, col(s.color, a * .92), 0, gy + (s.y || .9));
        }
      } else if (s.kind === 's2WellHoop') {
        const sc = s.radius * (1 - .72 * t * t);
        const hy = gy + .7 + t * .6;
        this._flat(fa, s.x, s.z, sc * 1.11, RING, col(s.color, .95), s.age * 3, hy);
        for (let i = 0; i < 4; i++) {
          const ang = s.phase + s.age * (4 + t * 6) + i * TAU / 4;
          const ox = s.x + Math.cos(ang) * sc, oz = s.z + Math.sin(ang) * sc;
          this._bill(fa, ox, hy + .08, oz, .52, BLOB, col(s.accent, .92));
          this._bill(fa, ox, hy + .08, oz, .28, SPARK, col(s.hot, 1));
        }
      } else if (s.kind === 'pillar') {
        const rad = lerp(s.radius0 || .4, s.radius1 || .18, t), h = s.height || 5.5;
        const pa = (1 - smooth(.4, 1, t)) * .92;
        this._quad3d(fa, s.x, gy + h * .5, s.z, rad, 0, 0, 0, h * .5, 0, BLOB, col(s.color, pa));
        this._quad3d(fa, s.x, gy + h * .5, s.z, 0, 0, rad, 0, h * .5, 0, BLOB, col(s.color2 || s.color, pa));
        this._bill(fa, s.x, gy + .45, s.z, rad * 2.4, BLOB, col(s.color, pa * .7));
      } else if (s.kind === 'sonicWave') {
        const sc = (s.width || 1.3) * 1.15;
        // Main moonlight crescent + 2 echo afterimages + golden string ribbon + ground reflection
        for (let eIdx = 0; eIdx <= (s.echo || 2); eIdx++) {
          const lag = eIdx * (s.echoGap || .56);
          const ex = s.x - s.dirX * lag, ez = s.z - s.dirY * lag;
          const ea = (1 - eIdx * .3) * (1 - smooth(.82, 1, t));
          this._flat(fa, ex, ez, sc * (1 - eIdx * .08), CRESCENT, col(eIdx === 0 ? s.color : s.color2, ea * .95), s.yaw, gy + 1.25);
        }
        const tx = lerp(s.startX, s.x, .35), tz = lerp(s.startY, s.z, .35);
        this._ribbon3d(fa, tx, gy + 1.25, tz, s.x, gy + 1.25, s.z, .55, col(s.accent, .72));
        this._flat(fa, s.x, s.z, sc * .9, BLOB, col(s.color2, .35), 0, gy + .08);
      } else if (s.kind === 'goose') {
        const sc = lerp(s.scale0 || 1.2, s.scale1 || 1.6, t);
        const cs = Math.cos(s.yaw || 0), sn = Math.sin(s.yaw || 0);
        const pitch = s.diving ? -.55 : .12;
        this._quad3d(fa, s.x, gy + s.y, s.z, cs * sc, Math.sin(pitch) * sc, sn * sc, -sn * sc, 0, cs * sc, GOOSE, col(s.color, a * .96));
        this._bill(fa, s.x, gy + s.y, s.z, sc * .75, BLOB, col(s.color2, a * .42));
      } else if (s.kind === 'dagger') {
        const sc = (s.scale || .86) * .85;
        const cs = Math.cos(s.yaw || 0), sn = Math.sin(s.yaw || 0);
        const rollW = (.45 + .55 * Math.abs(Math.cos(s.roll || 0))) * sc * .52;
        this._quad3d(fa, s.x, gy + (s.y || 1.12), s.z, cs * sc, 0, sn * sc, -sn * rollW, rollW * .65, cs * rollW, DAGGER, col(s.color, .98));
        this._bill(fa, s.x, gy + (s.y || 1.12), s.z, sc * .55, BLOB, col(s.color2, .5));
        const tx = lerp(s.startX, s.x, .32), tz = lerp(s.startY, s.z, .32);
        this._ribbon3d(fa, tx, gy + 1.12, tz, s.x, gy + 1.12, s.z, .22, col(s.trailColor || VFX_PALETTES.assassin.glow, .72));
      } else if (s.kind === 'stuckDagger') {
        const sc = (s.scale || .86) * .82, fa0 = 1 - smooth(.65, 1, t);
        const cs = Math.cos(s.yaw || 0), sn = Math.sin(s.yaw || 0);
        this._quad3d(fg, s.x, gy + .42, s.z, cs * sc * .7, -.62 * sc, sn * sc * .7, -sn * sc * .32, sc * .32, cs * sc * .32, DAGGER, col(s.color2, fa0 * .92));
        this._quad3d(fa, s.x, gy + .42, s.z, cs * sc * .7, -.62 * sc, sn * sc * .7, -sn * sc * .24, sc * .24, cs * sc * .24, DAGGER, col(s.color, fa0 * .65));
      } else if (s.kind === 'inkVortex') {
        const va = smooth(0, .1, t) * (1 - smooth(.72, 1, t));
        for (let lv = 0; lv < 4; lv++) {
          const frac = lv / 3, rad = (s.radius || 1.45) * (.55 + frac * .75) * (1 - t * .28);
          const ly = gy + .25 + frac * (s.height || 2.8) * (.65 + t * .35);
          const rot = s.age * (s.spin || 11) + lv * 1.1;
          this._flat(fg, s.x, s.z, rad, SWIRL, col(lv % 2 === 0 ? s.color : s.color2, va * .88), rot, ly);
        }
        this._flat(fa, s.x, s.z, (s.radius || 1.45) * .9, SWIRL, col(s.edge || VFX_PALETTES.assassin.glow, va * .55), s.age * (s.spin || 11), gy + 1.2);
      } else if (s.kind === 'vertSlash') {
        const sc = lerp(s.scale0 || 1.75, s.scale1 || 2.1, t);
        const cs = Math.cos(s.yaw || 0), sn = Math.sin(s.yaw || 0);
        // Steep vertical slash plane oriented along facing yaw
        this._quad3d(fa, s.x, gy + (s.y || 1.25), s.z, cs * sc * .95, sc * .55, sn * sc * .95, -sn * sc * .28, sc * 1.15, cs * sc * .28, CRESCENT, col(s.color, a * .98));
        this._quad3d(fa, s.x, gy + (s.y || 1.25), s.z, cs * sc * .8, sc * .45, sn * sc * .8, -sn * sc * .22, sc * .95, cs * sc * .22, CRESCENT, col(s.color2, a * .85));
      } else if (s.kind === 'heavyArrow') {
        const sc = (s.scale || 2.0) * .72;
        const cs = Math.cos(s.yaw || 0), sn = Math.sin(s.yaw || 0);
        const rollW = (.5 + .5 * Math.abs(Math.cos(s.roll || 0))) * sc * .42;
        this._quad3d(fa, s.x, gy + (s.y || 1.38), s.z, cs * sc, 0, sn * sc, -sn * rollW, rollW * .55, cs * rollW, ARROW, col(s.color, .98));
        this._bill(fa, s.x, gy + (s.y || 1.38), s.z, sc * .7, BLOB, col(s.color2, .52));
        const tx = lerp(s.startX, s.x, .25), tz = lerp(s.startY, s.z, .25);
        this._ribbon3d(fa, tx, gy + 1.38, tz, s.x, gy + 1.38, s.z, (s.ribbonWidth || 1.25) * .42, col(s.color, .82));
        this._ribbon3d(fa, tx, gy + 1.38, tz, s.x, gy + 1.38, s.z, (s.ribbonWidth || 1.25) * .22, col(s.color2, .65));
      } else if (s.kind === 'stuckArrow') {
        const sc = (s.scale || 2.0) * .68, fa0 = 1 - smooth(.68, 1, t);
        const cs = Math.cos(s.yaw || 0), sn = Math.sin(s.yaw || 0);
        this._quad3d(fg, s.x, gy + .52, s.z, cs * sc * .75, -.62 * sc, sn * sc * .75, -sn * sc * .26, sc * .28, cs * sc * .26, ARROW, col(s.color, fa0 * .92));
        this._quad3d(fa, s.x, gy + .52, s.z, cs * sc * .75, -.62 * sc, sn * sc * .75, -sn * sc * .2, sc * .22, cs * sc * .2, ARROW, col(s.color2, fa0 * .55));
      } else if (s.kind === 'bowArc') {
        const sc = lerp(s.scale0 || 1.15, s.scale1 || 1.65, t);
        const cs = Math.cos(s.yaw || 0), sn = Math.sin(s.yaw || 0);
        if (s.upward) {
          this._quad3d(fa, s.x, gy + (s.y || 1.85), s.z, cs * sc * .65, sc * .75, sn * sc * .65, -sn * sc, 0, cs * sc, BOW_ARC, col(s.color, a * .95));
        } else {
          this._quad3d(fa, s.x, gy + (s.y || 1.4), s.z, cs * sc * .75, 0, sn * sc * .75, 0, sc, 0, BOW_ARC, col(s.color, a * .95));
        }
      } else if (s.kind === 'skyArrow' || s.kind === 'rainArrow') {
        const sc = (s.scale || 1.2) * .75;
        const sp = Math.hypot(s.vx || 0, s.vy || 0, s.vz || 0) || 1;
        const dx = (s.vx || 0) / sp, dy = (s.vy || 0) / sp, dz = (s.vz || 0) / sp;
        const py = gy + (s.y || 1);
        this._ribbon3d(fa, s.x - dx * sc * 1.9, py - dy * sc * 1.9, s.z - dz * sc * 1.9, s.x + dx * sc * .45, py + dy * sc * .45, s.z + dz * sc * .45, .14, col(s.color, .95));
        this._ribbon3d(fa, s.x - dx * sc * 1.3, py - dy * sc * 1.3, s.z - dz * sc * 1.3, s.x + dx * sc * .5, py + dy * sc * .5, s.z + dz * sc * .5, .08, col(s.color2, .85));
        this._bill(fa, s.x + dx * sc * .35, py + dy * sc * .35, s.z + dz * sc * .35, .28, SPARK, col(s.hot || '#ffffff', .9));
      } else if (s.kind === 'axeArc') {
        const half = (s.angle || 1.92) * .5, yaw = s.yaw || 0;
        const grow = s.spin ? lerp(.45, 1, smooth(0, .35, t)) : 1;
        const r0 = (s.radius0 || 1.2) * grow, r1 = (s.radius1 || 4.8) * grow;
        const a0 = yaw - half, a1 = yaw + half;
        const py = gy + (s.y || 1.1);
        this._arc3d(fa, s.x, py, s.z, r0, r1, a0, a1, s.tilt || 0, yaw, col(s.color, a * .95), 14);
        if (s.color2) this._arc3d(fa, s.x, py + .03, s.z, lerp(r0, r1, .52), r1 * 1.03, a0 + .08, a1 - .08, s.tilt || 0, yaw, col(s.color2, a * .85), 12);
      }
    }

    // 4. Render ribbons (ink ribbons alpha-blended in fg; glowing ribbons additive in fa)
    for (const rb of vfx.ribbons) {
      const t = clamp(rb.age / Math.max(.001, rb.life), 0, 1);
      const a = (1 - t) * (rb.kind === 'ink' ? .88 : .82);
      const y0 = groundY(rb.x0, rb.z0) + (rb.y0 ?? .8), y1 = groundY(rb.x1, rb.z1) + (rb.y1 ?? .8);
      this._ribbon3d(rb.kind === 'ink' ? fg : fa, rb.x0, y0, rb.z0, rb.x1, y1, rb.z1, (rb.width || .4) * (1 - t * .4), col(rb.color, a));
    }

    // 5. Render particles
    for (const ptc of vfx.particles) {
      if (ptc.delay > 0) continue;
      const t = clamp(ptc.age / Math.max(.001, ptc.life), 0, 1);
      const sz = lerp(ptc.size0 ?? .3, ptc.size1 ?? .1, t);
      const a = smooth(0, .08, t) * (1 - smooth(.55, 1, t));
      const py = groundY(ptc.x, ptc.z) + ptc.y;
      if (ptc.kind === 'ember') {
        // Proven secondary Fighter S2 sparks, not generic ember kinds (which
        // can have other uses). Arrival flash, slashes, hits and ribbons stay.
        const slash = ptc.tag === 'fighter_s2_slash_spark';
        if (slash && decorationTier === 'low') (this._vfxMutedSparks ??= new WeakSet()).add(ptc);
        if ((slash && this._vfxMutedSparks?.has(ptc))
            || (decorationTier !== 'high' && (slash || ptc.tag === 'fighter_s2_end_spark')
                && this._optionalSparkOffscreen(ptc.x, py, ptc.z, sz))) continue;
      }
      if (ptc.kind === 'dust' || ptc.kind === 'sand') {
        this._bill(fg, ptc.x, py, ptc.z, sz, DUST, col(ptc.color, a * .72));
      } else if (ptc.kind === 'inkSmoke') {
        this._bill(fg, ptc.x, py, ptc.z, sz, DUST, col(ptc.color || '#0e0a16', a * .85));
      } else if (ptc.kind === 'inkDot') {
        this._bill(fg, ptc.x, py, ptc.z, sz, BLOB, col(ptc.color || '#0e0a16', a * .96));
        if (ptc.cinnabar) this._bill(fa, ptc.x, py, ptc.z, sz * .85, SPARK, col(ptc.color2 || '#ff4a3a', a * .55));
      } else if (ptc.kind === 'debris' || ptc.kind === 'rock' || ptc.kind === 'stone') {
        this._bill(fg, ptc.x, py, ptc.z, sz, DEBRIS, col(ptc.color, a * .95));
      } else if (ptc.kind === 'bronze' || ptc.kind === 'ember') {
        this._bill(fa, ptc.x, py, ptc.z, sz, SPARK, col(ptc.color, a));
      } else if (ptc.kind === 'glint') {
        this._bill(fa, ptc.x, py, ptc.z, sz, GLINT, col(ptc.color, a));
        if (ptc.color2) this._bill(fa, ptc.x, py, ptc.z, sz * 1.2, BLOB, col(ptc.color2, a * .45));
      } else if (ptc.kind === 'flash') {
        this._bill(fa, ptc.x, py, ptc.z, sz, BLOB, col(ptc.color2 || ptc.color, a * .85));
        this._bill(fa, ptc.x, py, ptc.z, sz * .55, SPARK, col('#ffffff', a));
      } else if (ptc.kind === 'crescent') {
        this._flat(fa, ptc.x, ptc.z, sz, CRESCENT, col(ptc.color, a), ptc.rot || 0, py);
      } else if (ptc.kind === 'streak' || ptc.kind === 'string') {
        const sp = Math.hypot(ptc.vx, ptc.vy, ptc.vz) || 1;
        const len = Math.max(sz * 2.2, Math.min(2.6, sp * .09));
        const dx = ptc.vx / sp * len, dy = ptc.vy / sp * len, dz = ptc.vz / sp * len;
        this._ribbon3d(fa, ptc.x - dx, py - dy, ptc.z - dz, ptc.x + dx * .4, py + dy * .4, ptc.z + dz * .4, sz * .5, col(ptc.color, a));
      } else if (ptc.kind === 'mote') {
        this._bill(fa, ptc.x, py, ptc.z, sz, SPARK, col(ptc.color, a));
      } else if (ptc.kind === 'plume') {
        this._bill(fa, ptc.x, py, ptc.z, sz, PLUME, col(ptc.color, a * .92));
      } else if (ptc.kind === 'grass') {
        this._bill(fg, ptc.x, py, ptc.z, sz, GRASS, col(ptc.color, a * .92));
      } else if (ptc.kind === 'droplet') {
        this._bill(fg, ptc.x, py, ptc.z, sz, BLOB, col(ptc.color, a * .9));
      } else if (ptc.kind === 'silk') {
        this._bill(fg, ptc.x, py, ptc.z, sz, SILK, col(ptc.color, a * .92));
        this._bill(fa, ptc.x, py, ptc.z, sz * .85, SILK, col('#ffffff', a * .32));
      }
    }

    // 6. Render remaining non-upgraded raw simulation effects (heal, projectiles, death, generic slash/zones)
    //    NO western magic circle is ever drawn for any hero cast!
    const allEntities = world.entities || [];
    let entitiesById = null;
    const modelHeight = e => this.models?.get(`${e.type}:${e.variant}:${relativeTeam(e.team, playerTeam)}`)?.height || 2.3;
    for (const fx of world.effects || []) {
      const k = clamp(fx.life / (fx.maxLife || .45), 0, 1), y = groundY(fx.x, fx.y);
      if (fx.kind === 'cast') {
        if (fx.vfx === 'mage_ult_wave' || fx.vfx === 'marksman_ult_wave') continue;
        if (fx.cone) this._arc(fg, fx.x, fx.y, y + .05, .5, fx.radius, (fx.facing || 0) - Math.PI / 6, (fx.facing || 0) + Math.PI / 6, col(fx.color, .7 * (1 - k * .5)));
        else if (fx.zone && fx.zone !== 'tank' && fx.zone !== 'mage' && fx.zone !== 'arrows') this._flat(fg, fx.x, fx.y, (fx.radius || 2) * (1.15 - k * .25), RING, col(fx.color, k * .8));
      } else if (fx.kind === 'ring') {
        if (fx.vfx === 'tank_s1_impact' || fx.vfx === 'tank_s2_burst' || fx.vfx === 'tank_shield_break' || fx.vfx === 'mage_s2_well' || fx.vfx === 'mage_s2_burst' || fx.vfx === 'mage_passive_burst' || fx.vfx === 'marksman_s2_land') continue;
        const elapsed = (fx.maxLife || 1) - (fx.life ?? 0);
        if (fx.zone === 'tank') {
          if (elapsed < (fx.leapTime || 0)) continue;
          const hostile = fx.team !== playerTeam;
          this._flat(fg, fx.x, fx.y, (fx.radius || 4.5) * 1.11, RING, col(hostile ? VFX_PALETTES.common.teleEnemy : VFX_PALETTES.tank.glow, Math.min(1, fx.life * 2) * .72));
          continue;
        }
        if (fx.zone === 'mage') {
          if (elapsed < (fx.delay || 0)) continue;
          const hostile = fx.team !== playerTeam, a = Math.min(1, fx.life * 2) * .8;
          this._flat(fg, fx.x, fx.y, (fx.radius || 5.2) * 1.11, RING, col(hostile ? VFX_PALETTES.common.teleEnemy : VFX_PALETTES.mage.glow, a));
          this._flat(fa, fx.x, fx.y, (fx.radius || 5.2) * .52, MOON, col(VFX_PALETTES.mage.hot, a * .38), 0, y + .06);
          continue;
        }
        if (fx.zone === 'arrows') {
          if (elapsed < (fx.delay || 0)) continue;
          const hostile = fx.team !== playerTeam, a = Math.min(1, fx.life * 2) * .82;
          this._flat(fg, fx.x, fx.y, (fx.radius || 5.0) * 1.02, BLOB, col(VFX_PALETTES.marksman.dark, a * .42), 0, y + .04);
          this._flat(fg, fx.x, fx.y, (fx.radius || 5.0) * 1.11, RING, col(hostile ? VFX_PALETTES.common.teleEnemy : VFX_PALETTES.marksman.glow, a), 0, y + .055);
          continue;
        }
        if (fx.zone === 'spin') continue;
        const grow = fx.followId || fx.zone ? 1 : 1 - k * .25, a = fx.maxLife > 1.2 ? Math.min(1, fx.life * 2) * .85 : k * .9;
        this._flat(fg, fx.x, fx.y, (fx.radius || 1) * 1.11 * grow, RING, col(fx.color, a));
        if (fx.zone) this._flat(fg, fx.x, fx.y, (fx.radius || 1), BLOB, col(fx.color, a * .2));
      } else if (fx.kind === 'heal') {
        this._flat(fg, fx.x, fx.y, (fx.radius || 1.8) * (1.2 - k * .4), RING, col(fx.color || '#72f2a3', k * .9));
        for (let i = 0; i < 4; i++) { const a = fx.id + i * 1.6; this._bill(fa, fx.x + Math.cos(a) * .7, y + .4 + (1 - k) * 2.2 + i * .25, fx.y + Math.sin(a) * .7, .26, SPARK, col(fx.color || '#72f2a3', k)); }
      } else if (fx.kind === 'projectile') {
        if (!entitiesById) {
          entitiesById = new Map();
          for (const e of allEntities) entitiesById.set(e.id, e);
        }
        const { source, target } = this._resolveProjectileEndpoints(fx, allEntities, entitiesById);
        const pose = computeProjectilePose(fx, {
          alpha: interp,
          prevPos: fx.id != null ? this._projPrev?.get(fx.id) || null : null,
          source,
          target,
          attachPoints: this.attachPoints,
          modelHeight,
        });
        // GAP-559: visibility gate (ally team || owner visible || pointVisible)
        if (!isProjectileVisible(fx, world, playerTeam, pose, source)) continue;
        const projectileColor = viewerEffectColor(fx, playerTeam), c = col(projectileColor, 1);
        // GAP-560: queue 3D projectile mesh body (drawn in opaque mesh pass)
        this._projDraws.push({
          meshType: pose.def.mesh,
          x: pose.x, y: pose.y, z: pose.z,
          yaw: pose.yaw, pitch: pose.pitch, yawSpin: pose.yawSpin, roll: pose.roll,
          scale: pose.scale,
          tint: [c[0], c[1], c[2], 1],
          add: [c[0] * 0.25, c[1] * 0.25, c[2] * 0.25],
        });
        for (const echo of computeProjectileEchoes(pose)) {
          if (!isProjectileVisible(fx, world, playerTeam, echo, source)) continue;
          this._projEchoDraws.push({
            ...echo, meshType: pose.def.mesh,
            tint: [c[0], c[1], c[2], echo.alpha],
            add: [c[0] * .25, c[1] * .25, c[2] * .25],
          });
        }
        // Supporting additive glows and one arc-aligned ribbon with two layers.
        const r = (fx.radius || .22) * 2.2 * pose.def.glowScale * pose.scaleIn;
        this._bill(fa, pose.x, pose.y, pose.z, r * 1.25, BLOB, [c[0], c[1], c[2], .42]);
        this._bill(fa, pose.x, pose.y, pose.z, r * .6, SPARK, [1, 1, 1, .85]);
        const ribbon = resolveProjectileRibbon(pose.def, projectileColor);
        if (ribbon) {
          const back = projectilePoint(pose, Math.max(0, projectileTrailHeadT(pose) - .18));
          const inner = ribbon.inner && { width: ribbon.inner.width * pose.scaleIn, color: col(ribbon.inner.color, .65) };
          this._ribbon3d(fa, back.x, back.y, back.z, pose.x, pose.y, pose.z,
            ribbon.width * pose.scaleIn, col(ribbon.tail, .48), inner);
        }
      } else if (fx.kind === 'beam') {
        if (fx.vfx === 'tank_s1_dash' || fx.vfx === 'tank_ult_leap' || fx.vfx === 'fighter_s2_dash' || fx.vfx === 'mage_s1_wave' || fx.vfx === 'assassin_s1_dash' || fx.vfx === 'assassin_s2_dagger' || fx.vfx === 'assassin_ult_blink' || fx.vfx === 'marksman_s1_arrow') continue;
        const c = col(fx.color, k * .85), w = Math.max(.25, (fx.radius || .6) * .55);
        this._ribbon(fa, fx.x, fx.y, fx.toX ?? fx.x, fx.toY ?? fx.y, y + 1.0, w, c); this._ribbon(fa, fx.x, fx.y, fx.toX ?? fx.x, fx.toY ?? fx.y, y + 1.0, w * .35, [1, 1, 1, k * .8]);
      } else if (fx.kind === 'slash') {
        if (fx.vfx === 'assassin_ult_strike' || fx.vfx === 'fighter_s1_slash' || fx.vfx === 'fighter_ult_tick') continue;
        const f = fx.facing ?? 0, sweep = (1 - k) * 1.4 - .7, r = fx.radius || 2;
        this._arc(fa, fx.x, fx.y, y + 1.05, r * .45, r * 1.05, f + sweep - .9, f + sweep + .5, col(fx.color || '#ffe9c0', k * .9));
      } else if (fx.kind === 'death') this._flat(fg, fx.x, fx.y, (fx.radius || 1.5) * (1.3 - k * .8), RING, col(viewerEffectColor(fx, playerTeam), k * .8));
    }
  }
  // ---- 2D overlay: health bars, names, floating numbers ------------------------
  // GAP-566: orig-ref/index.html fz @910032 (padding, outline, weight, cache).
  _nameSprite(text, size, fill, weight = 700) {
    const dpr = this.overlayDpr || this.dpr || 1;
    const key = `${text}|${size}|${fill}|${dpr}|${weight}`;
    let hit = this.nameCache.get(key);
    if (hit) return hit;
    if (this.nameCache.size >= 400) this.nameCache.clear();
    const font = `${weight} ${size}px "Microsoft YaHei","PingFang SC",system-ui,sans-serif`;
    const mc = this._measureCtx || (this._measureCtx = document.createElement('canvas').getContext('2d'));
    mc.font = font;
    const tw = Math.ceil(mc.measureText(text).width);
    const pad = Math.ceil(size * .22) + 2;
    const w = tw + pad * 2, h = Math.ceil(size * 1.35) + pad;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    const g = canvas.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    g.lineWidth = Math.max(2, size * .24); g.strokeStyle = 'rgba(6,10,20,.92)'; g.strokeText(text, w / 2, h / 2 + .5);
    g.fillStyle = fill; g.fillText(text, w / 2, h / 2 + .5);
    hit = { canvas, w, h };
    this.nameCache.set(key, hit);
    return hit;
  }
  _overlay(world, units, p, team) {
    const c = this.octx; if (!c) return;
    const dpr = this.overlayDpr || this.dpr || 1;
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, this.width, this.height); c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
    const k = clamp(this.scale / 44, .7, 1.5), now = world.time || 0;
    // GAP-452: orig-ref/index.html yz.advance @916487. Keep presentation state
    // on the existing per-unit render state (cleared on world change / entity GC).
    const sampleHealth = (e, st) => {
      const max = Math.max(1, e.maxHp || 1), hp = clamp(e.hp || 0, 0, max);
      let b = st.worldBar;
      if (!b || b.max !== max || now < b.at || (e.alive && !b.alive)) {
        return st.worldBar = { hp, max, trail: hp, at: now, alive: !!e.alive, holdUntil: now, flashUntil: now, controls: new Map() };
      }
      if (b.hp - hp > .5) {
        b.trail = Math.max(b.trail, b.hp);
        b.holdUntil = now + .32; b.flashUntil = now + .14;
      } else {
        const dt = Math.max(0, now - Math.max(b.at, b.holdUntil));
        b.trail = Math.max(hp, b.trail - (max * .9 + Math.max(0, b.trail - hp) * 4) * dt);
      }
      b.hp = hp; b.at = now; b.alive = !!e.alive;
      return b;
    };
    // GAP-455: yz.hero @916487. The shield occupies the next full-height
    // segment, not an overlay on top of current HP. Mana uses the plain bar.
    const bar = (x, y, w, h, frac, color, { shield = 0, trail = frac, flash = 0 } = {}) => {
      const bw = Math.max(2, Math.round(w)), bh = Math.max(2, Math.round(h));
      const bx = Math.round(x - bw / 2), by = Math.round(y);
      const fillW = Math.round(bw * clamp(frac, 0, 1));
      const trailW = Math.round(bw * clamp(trail, 0, 1));
      const sw = Math.min(bw - fillW, Math.round(bw * clamp(shield, 0, 1)));
      c.fillStyle = 'rgba(8,12,22,.82)'; c.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
      if (trailW > fillW) { c.fillStyle = 'rgba(238,188,100,.75)'; c.fillRect(bx + fillW, by, trailW - fillW, bh); }
      c.fillStyle = color; c.fillRect(bx, by, fillW, bh);
      if (sw > 0) { c.fillStyle = '#f4f1dc'; c.fillRect(bx + fillW, by, sw, bh); }
      if (flash > 0 && fillW > 0) { c.fillStyle = `rgba(255,255,255,${.75 * flash})`; c.fillRect(bx, by, fillW, bh); }
    };
    const ticks = (x, y, w, h, maxHp, denom, step, hero = false) => {
      const left = Math.round(x - w / 2);
      c.strokeStyle = 'rgba(8,12,22,.5)';
      for (let v = step; v < maxHp; v += step) {
        // GAP-456: orig-ref/index.html yz.hero @916487. Major hero ticks at
        // 5000 HP multiples; do not alter structure tick spacing or styling.
        const major = hero && v % 5000 === 0;
        c.lineWidth = major ? 2 : 1;
        const tx = Math.round(left + w * v / denom) + (major ? 0 : .5);
        c.beginPath(); c.moveTo(tx, y); c.lineTo(tx, y + Math.round(h * (major ? 1 : .6))); c.stroke();
      }
    };
    // GAP-451: yz.statusRow @916487. Read only existing sim/render state;
    // independent root/silence/ghost/gale states are not produced by this sim.
    const statusRow = (e, b, sx, nameTop) => {
      const slow = e._spinUntil > now ? 0 : Math.max(e.slowTimer || 0, (e._shieldSlowUntil || 0) - now);
      const controls = [['stun', '晕', e.stunTimer], ['airborne', '浮', e.airborneTimer], ['slow', '缓', slow]];
      const active = controls.filter(([, , left]) => left > 0);
      const icons = active.map(([, label]) => label);
      if (e._burn?.until > now) icons.push('灼');
      let marks = 0, focus = 0;
      for (const mark of e._marks?.values() || []) if (mark.until > now) marks = Math.max(marks, mark.count);
      for (const mark of e._towerFocus?.values() || []) if (mark.until > now) focus = Math.max(focus, mark.stacks);
      for (let i = 0; i < Math.min(3, marks); i++) icons.push('星');
      if (focus > 0) icons.push(`塔${focus}`);
      // Timers have no original-duration field. Track observed peak duration,
      // restart on refresh, and drop expired entries; hard CC precedes slow.
      const next = new Map();
      for (const [kind, , left] of active) {
        const old = b.controls.get(kind);
        next.set(kind, { left, peak: !old || left > old.left + 1e-8 ? left : old.peak });
      }
      b.controls = next;
      if (!icons.length) return;
      const size = 15 * k, gap = 2 * k, rowY = nameTop - size - 3 * k;
      const start = sx - (icons.length * size + (icons.length - 1) * gap) / 2;
      c.font = `700 ${Math.max(8, Math.round(10 * k))}px system-ui,sans-serif`;
      for (let i = 0; i < icons.length; i++) {
        const x = start + i * (size + gap);
        c.fillStyle = 'rgba(8,12,22,.72)'; c.fillRect(x, rowY, size, size);
        c.fillStyle = '#ffe9a6'; c.fillText(icons[i], x + size / 2, rowY + size / 2);
      }
      const strongest = active.length ? next.get(active[0][0]) : null;
      if (strongest) bar(sx, rowY - 4 * k, 44 * k, 2 * k, strongest.left / strongest.peak, '#ffdd75');
    };
    // GAP-458/459: yz @916487. Classify epic monsters by sim variant (not radius).
    const isEpic = e => e.type === 'monster' && (e.variant === 'abyss_drake' || e.variant === 'star_colossus');
    const order = e => e.type === 'minion' ? 0 : e.type === 'tower' || e.type === 'core' ? 2 : e.type === 'hero' ? (e === p ? 4 : 3) : 1;
    const rows = [];
    for (const e of units) {
      const st = this.state.get(e.id), structure = e.type === 'tower' || e.type === 'core';
      if (!st || st.hidden) continue;
      // GAP-453: yz @916487. st.fade is the local model opacity channel.
      // Only fade out already-observed mobile units; never add bars to ruins.
      if (!e.alive && (structure || !st.worldBar)) continue;
      const opacity = Number.isFinite(st.fade) ? st.fade : 1;
      if (opacity <= .02) continue;
      const heroTop = e.type === 'hero' ? (HERO_SPECS[e.heroId] ? computeHeroWorldScale(HERO_SPECS[e.heroId], e.heroId).worldHeight : HERO_HEIGHT) + .35 : 0;
      const top = e.type === 'hero' ? heroTop : e.type === 'tower' ? 6.9 : e.type === 'core' ? 7.6 : (this.models.get(`${e.type}:${e.variant}:${relativeTeam(e.team, team)}`)?.height || 2.3) * fieldUnitScale(e.type,e.variant) + .3;
      const s = this.project(st.x, st.gy + top, st.y); if (s.w <= 0 || s.x < -80 || s.x > this.width + 80 || s.y < -40 || s.y > this.height + 60) continue;
      const b = sampleHealth(e, st);
      rows.push({ e, b, structure, epic: isEpic(e), sx: Math.round(s.x), sy: Math.round(s.y), baseY: Math.round(s.y), alpha: Math.min(1, opacity / .4) });
    }
    // GAP-450: yz.declutter @916487. Move the lower overlapping hero row
    // upward; the local player's anchor wins ties and is never displaced.
    const heroes = rows.filter(row => row.e.type === 'hero');
    const pitch = 31 * k, maxLift = 2.1 * pitch;
    for (let pass = 0; pass < 4; pass++) {
      let changed = false;
      for (let i = 0; i < heroes.length; i++) for (let j = i + 1; j < heroes.length; j++) {
        const a = heroes[i], b = heroes[j];
        if (Math.abs(a.sx - b.sx) >= 104 * k || Math.abs(a.sy - b.sy) >= pitch) continue;
        const move = a.e === p ? b : b.e === p ? a : a.sy > b.sy ? a : b;
        const fixed = move === a ? b : a;
        const y = Math.min(move.sy, Math.max(move.baseY - maxLift, fixed.sy - pitch));
        if (y < move.sy) { move.sy = y; changed = true; }
      }
      if (!changed) break;
    }
    // GAP-460: yz @916487. Use the real top HUD boxes in overlay CSS pixels
    // rather than inventing the two original default rectangles (not in brief).
    // Read at most once per frame, and only for a tower/core/epic near the top.
    let blockers;
    const avoidHud = (sx, sy, w, h, above = 1) => {
      if (sy >= 150 * k) return sy;
      if (!blockers) {
        blockers = [];
        const frame = this.overlay?.getBoundingClientRect?.(), doc = this.overlay?.ownerDocument;
        if (frame?.width > 0 && frame?.height > 0) {
          const fx = this.width / frame.width, fy = this.height / frame.height;
          for (const sel of ['#scorebar', '#kill-banner', '#announce-banner']) {
            const el = doc?.querySelector(sel), r = el?.getBoundingClientRect();
            if (!el || el.hidden || !(r?.width > 0 && r?.height > 0)) continue;
            blockers.push({ left: (r.left - frame.left) * fx, right: (r.right - frame.left) * fx,
              top: (r.top - frame.top) * fy, bottom: (r.bottom - frame.top) * fy });
          }
        }
      }
      const pad = 2 * k;
      for (let pass = 0; pass < 3; pass++) {
        let y = sy;
        for (const r of blockers) {
          if (sx + w / 2 + pad > r.left && sx - w / 2 - pad < r.right && sy + h + pad > r.top && sy - above - pad < r.bottom)
            y = Math.max(y, r.bottom + above + pad);
        }
        if (y === sy) break;
        sy = y;
      }
      return Math.ceil(sy);
    };
    // GAP-449: yz @916487. Stable type buckets, player drawn last among bars.
    rows.sort((a, b) => order(a.e) - order(b.e));
    for (const row of rows) {
      const { e, b, structure, epic, sx, alpha } = row;
      let { sy } = row;
      const shield = e.type === 'hero' && e.alive ? Math.max(0, e.shield || 0) : 0;
      const denom = Math.max(b.max, b.hp + shield), frac = b.hp / denom;
      const ally = e.team === team, color = e === p ? '#4fdc5c' : e.team === 'neutral' ? '#e2b53e' : ally ? '#3f9bff' : '#f04a40';
      // Keep the local HP fill steady under repeated hits; its trail still animates.
      const flash = e !== p && b.flashUntil - now > 1e-8 ? clamp((b.flashUntil - now) / .14, 0, 1) : 0;
      const health = { shield: shield / denom, trail: b.trail / denom, flash };
      c.save(); c.globalAlpha = alpha;
      if (e.type === 'hero') {
        sy = Math.round(sy);
        const w = Math.round(66 * k), h = Math.max(4, Math.round(7 * k)), left = Math.round(sx - w / 2);
        bar(sx, sy, w, h, frac, color, health);
        ticks(sx, sy, w, h, b.max, denom, 1000, true);
        if (e.maxMp > 0) bar(sx, sy + h + 2, w, Math.max(2, Math.round(2.5 * k)), e.mp / e.maxMp, '#4aa3ff');
        const badgeX = Math.round(left - 9 * k), badgeY = Math.round(sy + h * .6);
        // GAP-454 (partial): yz.hero @916487, self/other badge outline, not team color.
        c.fillStyle = 'rgba(8,12,22,.9)'; c.beginPath(); c.arc(badgeX, badgeY, 8.5 * k, 0, TAU); c.fill(); c.strokeStyle = e === p ? '#d8ff7a' : '#f0c860'; c.lineWidth = 1.5; c.stroke();
        c.font = `700 ${Math.round(10.5 * k)}px system-ui,sans-serif`; c.fillStyle = '#fff'; c.fillText(String(e.level || 1), badgeX, badgeY + .5);
        const fontSize = Math.round(12.5 * k), fill = e === p ? '#ffe9a6' : ally ? '#cfe6ff' : '#ffd0cb';
        const sprite = this._nameSprite(e.name, fontSize, fill), nameTop = Math.round(sy - 10 * k - sprite.h / 2);
        c.imageSmoothingEnabled = false;
        c.drawImage(sprite.canvas, Math.round(sx - sprite.w / 2), nameTop, sprite.w, sprite.h);
        c.imageSmoothingEnabled = true;
        if (e.alive) statusRow(e, b, sx, nameTop);
      } else if (structure) {
        const w = Math.round((e.type === 'core' ? 128 : 100) * k), h = Math.round((e.type === 'core' ? 9 : 8) * k);
        const locked = e.protected || e.invulnerableTimer > 0;
        sy = avoidHud(sx, sy, w, h, locked ? 15 * k : 1);
        bar(sx, sy, w, h, frac, locked ? '#8998ab' : color, health);
        ticks(sx, sy, w, h, b.max, denom, b.max > 9000 ? 2000 : 1000);
        if (locked) {
          const size = 13 * k, y = sy - size - 2 * k;
          c.strokeStyle = '#e5eaf0'; c.lineWidth = Math.max(1, 1.5 * k);
          c.beginPath(); c.arc(sx, y + size * .38, size * .28, Math.PI, TAU); c.stroke();
          c.fillStyle = 'rgba(8,12,22,.82)'; c.fillRect(sx - size / 2, y + size * .4, size, size * .6);
          c.strokeStyle = '#e5eaf0'; c.strokeRect(sx - size / 2, y + size * .4, size, size * .6);
        }
      } else if (e.type === 'minion') bar(sx, sy, 30 * k, 4 * k, frac, color, health);
      else if (epic) {
        const w = 96 * k, h = 8 * k;
        const name = e.name || (e.variant === 'abyss_drake' ? '河道巨龙' : '星陨巨灵');
        const sprite = this._nameSprite(name, Math.round(12.5 * k), '#ffe9a6');
        sy = avoidHud(sx, sy, Math.max(w, sprite.w), h, sprite.h + 4 * k);
        bar(sx, sy, w, h, frac, color, health);
        c.drawImage(sprite.canvas, Math.round(sx - sprite.w / 2), Math.round(sy - 4 * k - sprite.h), sprite.w, sprite.h);
      } else if (e.type === 'monster') {
        if (frac < 1) bar(sx, sy, (40 + (e.radius || 0) * 24) * k, 5 * k, frac, color, health);
      } else if (frac < 1 || e.radius > 1.5) bar(sx, sy, (e.radius > 1.5 ? 90 : 44) * k, 5 * k, frac, color, health);
      c.restore();
    }
    const texts = prepareFloatingTexts(world.effects || [], { excludeGold: true });
    c.save();
    for (const f of this._rewardFloats) {
      const unit = units.find(e => e.id === f.unitId);
      const st = unit?.alive ? this.state.get(f.unitId) : null;
      const x = Number.isFinite(st?.x) ? st.x : f.x;
      const y = Number.isFinite(st?.y) ? st.y : f.y;
      const t = clamp(f.age / f.life, 0, 1);
      const s = this.project(x, groundY(x, y) + 2.6 + t * 1.5, y);
      if (!s || !Number.isFinite(s.x) || !Number.isFinite(s.y)) continue;
      const tx = s.x, ty = s.y;
      const size = Math.round((f.kind === 'level' ? 21 : 17) * k * f.scale * (1 + .3 * (1 - smooth(0, .18, t))));
      c.globalAlpha = 1 - smooth(.6, 1, t);
      c.font = `800 ${size}px sans-serif`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      if (f.icon === 'coin') {
        const r = size * .42;
        const cx = tx - c.measureText(f.label).width / 2 - r - 3;
        c.beginPath();
        c.arc(cx, ty, r, 0, Math.PI * 2);
        c.fillStyle = '#f6c945';
        c.fill();
        c.strokeStyle = '#a8741a';
        c.lineWidth = Math.max(1, r * .18);
        c.stroke();
        c.beginPath();
        c.arc(cx, ty, r * .62, 0, Math.PI * 2);
        c.strokeStyle = '#ffe9a6';
        c.lineWidth = Math.max(1, r * .14);
        c.stroke();
        c.beginPath();
        c.arc(cx - r * .3, ty - r * .3, r * .2, 0, Math.PI * 2);
        c.fillStyle = 'rgba(255,255,255,.75)';
        c.fill();
      }
      c.strokeStyle = 'rgba(20,10,6,.9)';
      c.lineWidth = 3.5;
      c.fillStyle = f.color;
      c.strokeText(f.label, tx, ty);
      c.fillText(f.label, tx, ty);
    }
    c.restore();
    c.globalAlpha = 1;
    for (const ft of texts) { // merged & staggered floating damage numbers (crit: 31px italic + '!')
      const t = clamp(ft.age / Math.max(.001, ft.maxLife), 0, 1);
      const s = this.project(ft.x + ft.staggerX, groundY(ft.x, ft.y) + 2.3 + ft.liftY + t * 1.7, ft.y);
      if (s.w <= 0) continue;
      const tx = Math.round(s.x), ty = Math.round(s.y);
      const elastic = ft.critical ? (1 + .5 * (1 - smooth(0, .2, t))) : (1 + .3 * (1 - smooth(0, .18, t)));
      const size = Math.round(ft.fontSizeBase * k * elastic);
      c.globalAlpha = 1 - smooth(.6, 1, t);
      c.font = `${ft.italic ? 'italic ' : ''}${ft.critical ? 900 : 800} ${size}px system-ui,sans-serif`;
      c.lineWidth = ft.critical ? 4.5 : 3.5;
      c.strokeStyle = ft.critical ? 'rgba(42,14,4,.95)' : 'rgba(20,10,6,.9)';
      c.strokeText(ft.label, tx, ty);
      c.fillStyle = ft.color;
      c.fillText(ft.label, tx, ty);
      c.globalAlpha = 1;
    }
  }
}
const IDENT = M.ident(), HIT_ADD = new Float32Array([.28, .26, .22]), STEALTH = new Float32Array([.5, .58, .9, 1]), VANISH_TINT = new Float32Array([.18, .16, .34, 1]);

// ---- HeroStage adaptive framing & action playback (GAP-503 / GAP-504, orig gB @1352105, cB @1347657) ----
export const STAGE_CAMERA_FOV = 28; // degrees (orig gB k() @1352105)
export const STAGE_CAMERA_MARGINS = Object.freeze({ side: 0.07, top: 0.06, bottom: 0.12 }); // orig Ac
export const STAGE_PEDESTAL_CONSTRAINTS = Object.freeze({ top: 3.2, halfW: 1.2, baseY: 0.43 }); // orig a4

// Per-hero yaw ranges (GAP-504, orig v3 @1347657: panyue [-.44,.44], chijin [-.38,.44], others [.25,.8])
export const HERO_STAGE_YAW_RANGES = Object.freeze({
  tank:     Object.freeze([-0.44, 0.44]),
  fighter:  Object.freeze([-0.38, 0.44]),
  mage:     Object.freeze([0.25, 0.80]),
  marksman: Object.freeze([0.25, 0.80]),
  assassin: Object.freeze([0.25, 0.80]),
});

// Per-hero external play(action) mapping (GAP-504, orig cB @1347657)
export const HERO_STAGE_ACTIONS = Object.freeze({
  tank: Object.freeze({
    attack:   Object.freeze({ kind: 'attack', anim: 'attack', dur: 0.65 }),
    cast_s1:  Object.freeze({ kind: 'skill',  skill: 's1',  anim: 'dash',  dur: 0.65 }),
    cast_s2:  Object.freeze({ kind: 'skill',  skill: 's2',  anim: 'guard', dur: 0.80 }),
    cast_ult: Object.freeze({ kind: 'skill',  skill: 'ult', anim: 'leap',  dur: 1.00, leapHeight: 2.2 }),
  }),
  fighter: Object.freeze({
    attack:   Object.freeze({ kind: 'attack', anim: 'attack', dur: 0.90 }),
    cast_s1:  Object.freeze({ kind: 'skill',  skill: 's1',  anim: 's1',   dur: 0.90 }),
    cast_s2:  Object.freeze({ kind: 'skill',  skill: 's2',  anim: 'dash', dur: 0.55 }),
    cast_ult: Object.freeze({ kind: 'skill',  skill: 'ult', anim: 'spin', dur: 1.70 }),
  }),
  mage: Object.freeze({
    attack:   Object.freeze({ kind: 'attack', anim: 'attack', dur: 0.60 }),
    cast_s1:  Object.freeze({ kind: 'skill',  skill: 's1',  anim: 's1',   dur: 0.75 }),
    cast_s2:  Object.freeze({ kind: 'skill',  skill: 's2',  anim: 's2',   dur: 0.85 }),
    cast_ult: Object.freeze({ kind: 'skill',  skill: 'ult', anim: 'ult',  dur: 1.40 }),
  }),
  marksman: Object.freeze({
    attack:   Object.freeze({ kind: 'attack', anim: 'attack', dur: 0.60 }),
    cast_s1:  Object.freeze({ kind: 'skill',  skill: 's1',  anim: 's1',   dur: 0.72 }),
    cast_s2:  Object.freeze({ kind: 'skill',  skill: 's2',  anim: 's2',   dur: 0.65 }),
    cast_ult: Object.freeze({ kind: 'skill',  skill: 'ult', anim: 'ult',  dur: 0.90 }),
  }),
  assassin: Object.freeze({
    attack:   Object.freeze({ kind: 'attack', anim: 'attack', dur: 0.55 }),
    cast_s1:  Object.freeze({ kind: 'skill',  skill: 's1',  anim: 's1',   dur: 0.58 }),
    cast_s2:  Object.freeze({ kind: 'skill',  skill: 's2',  anim: 's2',   dur: 0.65 }),
    cast_ult: Object.freeze({ kind: 'skill',  skill: 'ult', anim: 'ult',  dur: 1.25 }),
  }),
});

// Per-hero 3D showcase stage presets: v3-calibrated yaw ranges + fallback rotating action showcase (aligned with orig gB @1352105, v3 @1347657).
export const HERO_STAGE_PRESETS = {
  tank: {
    baseYaw: 0.0, swayAmp: 0.44, yawRange: HERO_STAGE_YAW_RANGES.tank, idleSpan: 3.2, cycleDur: 5.0, stanceGuard: true,
    actions: [
      { kind: 'attack', variant: 0 },
      { kind: 'skill', skill: 's2' },
      { kind: 'attack', variant: 2 },
    ],
  },
  fighter: {
    baseYaw: 0.03, swayAmp: 0.41, yawRange: HERO_STAGE_YAW_RANGES.fighter, idleSpan: 3.2, cycleDur: 5.0,
    actions: [
      { kind: 'attack', variant: 0 },
      { kind: 'attack', variant: 1 },
      { kind: 'skill', skill: 's1' },
    ],
  },
  mage: {
    baseYaw: 0.525, swayAmp: 0.275, yawRange: HERO_STAGE_YAW_RANGES.mage, idleSpan: 3.2, cycleDur: 5.2,
    actions: [
      { kind: 'attack', variant: 0 },
      { kind: 'skill', skill: 's1' },
      { kind: 'skill', skill: 'ult' },
    ],
  },
  marksman: {
    baseYaw: 0.525, swayAmp: 0.275, yawRange: HERO_STAGE_YAW_RANGES.marksman, idleSpan: 3.2, cycleDur: 5.0,
    actions: [
      { kind: 'attack', variant: 0 },
      { kind: 'skill', skill: 's1' },
      { kind: 'skill', skill: 'ult' },
    ],
  },
  assassin: {
    baseYaw: 0.525, swayAmp: 0.275, yawRange: HERO_STAGE_YAW_RANGES.assassin, idleSpan: 3.2, cycleDur: 5.2,
    actions: [
      { kind: 'attack', variant: 0 },
      { kind: 'attack', variant: 1 },
      { kind: 'skill', skill: 'ult' },
    ],
  },
};

// Per-hero offscreen 3D bust portrait cameras (GAP-506, aligned with orig fB @1348101: fov 24, channel/attack poses, head attach).
export const HERO_PORTRAIT_CAMERA = {
  tank:     { drop: 0.30, dist: 3.80, yaw: -14 * DEG, x:  0.06, fov: 24, bgTop: '#243140', bgBot: '#0d131f', rim: '#d9a441', pose: { action: 'channel', guard: true, t: 1.3 } },
  fighter:  { drop: 0.26, dist: 3.00, yaw: -12 * DEG, x: -0.08, fov: 24, bgTop: '#4a2020', bgBot: '#140b10', rim: '#e2a13a', pose: { t: 1.3 } },
  mage:     { drop: 0.26, dist: 2.75, yaw: -18 * DEG, x:  0.04, fov: 24, bgTop: '#4e1830', bgBot: '#120a1a', rim: '#f0c060', pose: { t: 1.3 } },
  marksman: { drop: 0.24, dist: 2.75, yaw:  26 * DEG, x:  0.06, fov: 24, bgTop: '#1b3a40', bgBot: '#0a161c', rim: '#c99a45', pose: { action: 'channel', t: 1.3 } },
  assassin: { drop: 0.24, dist: 2.70, yaw: -22 * DEG, x:  0.00, fov: 24, bgTop: '#2a223e', bgBot: '#0c0a16', rim: '#9fc2c8', pose: { action: 'attack', atk: 0.17, atkVariant: 0, t: 1.3 } },
};

// GAP-507 (orig N8 @1355722): 1.5x offscreen supersampling (192 -> 288) & composite layer parameters.
export const PORTRAIT_SUPERSAMPLE = 1.5;
export const PORTRAIT_COMPOSITE_SPEC = Object.freeze({
  supersample: PORTRAIT_SUPERSAMPLE,
  glowAlpha: 0.55,
  slashCount: 5,
  slashAlpha: 0.08,
  bottomFadeAlpha: 0.50,
});

// CPU 16-joint kinematic evaluation (shared by GAP-503 skinned bbox sampling & GAP-506 posed head attach lookup).
export function computeHeroJointMatrices(model, root, st = {}) {
  const pose = applyPoseOverlay(evaluateHeroPose(model, st), { spawnT: st.spawnT, hitAmp: st.hitAmp });
  const P = model.pivots, parents = model.parents;
  const W = {};
  const rot = new Float32Array(16), loc = new Float32Array(16), off = new Float32Array(16);
  let effRoot = new Float32Array(root);
  const spinY = pose.rootSpinY || 0, flipX = pose.rootFlipX || 0, flipZ = pose.flipOffZ || 0;
  const liftY = (model.id === 'marksman' && pose.action === 's2') ? (pose.liftY || 0) : 0;
  if (spinY || flipX || flipZ || liftY) {
    if (liftY || flipZ) M.mul(effRoot, M.translate(0, liftY, flipZ, off), effRoot);
    if (spinY) M.mul(effRoot, M.rotY(spinY, off), effRoot);
    if (flipX) M.mul(effRoot, M.pivot([0, model.spec?.hipY ?? 0.79, 0], M.rotX(flipX, rot), off), effRoot);
  }
  const ho = pose.hipsOffset || [0, 0, 0];
  for (const j of model.joints) {
    const p = parents[j], piv = P[j], r = pose.joints[j] || [0, 0, 0];
    Q.toMat4(Q.fromEuler(r[0], r[1], r[2]), rot);
    M.pivot(piv, rot, loc);
    if (j === 'hips' && (ho[0] || ho[1] || ho[2])) M.mul(M.translate(ho[0], ho[1], ho[2], off), loc, loc);
    W[j] = new Float32Array(16);
    if (p) M.mul(W[p], loc, W[j]);
    else M.mul(effRoot, loc, W[j]);
  }
  if (model.id === 'marksman' && (pose.bowScale ?? 1) !== 1) {
    const k = pose.bowScale;
    M.mul(W.weaponL, M.pivot(P.weaponL, M.scale(k, k, k), loc), W.weaponL);
  }
  return { pose, matrices: W };
}

function expandBoundsFromGeo(box, geo, mat) {
  if (!geo?.buf || !(geo.n > 0)) return;
  const b = geo.buf, n = geo.n;
  for (let i = 0; i < n; i += VERTEX_STRIDE) {
    const x = b[i], y = b[i + 1], z = b[i + 2];
    const wx = mat[0] * x + mat[4] * y + mat[8] * z + mat[12];
    const wy = mat[1] * x + mat[5] * y + mat[9] * z + mat[13];
    const wz = mat[2] * x + mat[6] * y + mat[10] * z + mat[14];
    if (wx < box.minX) box.minX = wx; if (wx > box.maxX) box.maxX = wx;
    if (wy < box.minY) box.minY = wy; if (wy > box.maxY) box.maxY = wy;
    if (wz < box.minZ) box.minZ = wz; if (wz > box.maxZ) box.maxZ = wz;
  }
}

function newBoundsBox() {
  return { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity };
}

// GAP-503 (orig uB @1352105): sample skinned bounds across idle 9 yaws + attack 2 variants x 3 progresses x 3 yaws; clamp attack width to idle + 25%; apply pedestal constraints a4.
export function sampleHeroStageBounds(model, heroId = model?.id || 'fighter', stageScale = null) {
  const m = model || (HERO_BUILDERS[heroId] || HERO_BUILDERS.fighter)('blue');
  const scale = stageScale ?? ((m.worldScale || 1.6) * 0.72);
  const preset = HERO_STAGE_PRESETS[heroId] || HERO_STAGE_PRESETS.fighter;
  const [yawMin, yawMax] = preset.yawRange || HERO_STAGE_YAW_RANGES[heroId] || [0.25, 0.80];
  const baseYaw = (yawMin + yawMax) * 0.5;
  const pedestalY = STAGE_PEDESTAL_CONSTRAINTS.baseY;

  const samplePose = (box, poseSt, yaw) => {
    const root = M.chain(M.translate(0, pedestalY, 0), M.rotY(yaw), M.scale(scale));
    const { pose, matrices: W } = computeHeroJointMatrices(m, root, poseSt);
    if (m.groups) {
      for (const j of m.joints) expandBoundsFromGeo(box, m.groups[j], W[j]);
    }
    if (m.extras) {
      if (m.id === 'marksman') {
        const s = m.spec || HERO_SPECS.marksman, B = MARKSMAN_BOW_SPEC;
        const bx = -s.shoulderX, by = s.handY, bz = 0.04, bendRad = (pose.bowBendDeg || 0) * DEG;
        if (m.extras.bowUp) expandBoundsFromGeo(box, m.extras.bowUp, M.mul(W.weaponL, M.pivot([bx, by, bz + B.limbPivotZ], M.rotX(-bendRad))));
        if (m.extras.bowDn) expandBoundsFromGeo(box, m.extras.bowDn, M.mul(W.weaponL, M.pivot([bx, by, bz - B.limbPivotZ], M.rotX(bendRad))));
      } else if (m.id === 'fighter') {
        const s = m.spec || HERO_SPECS.fighter, A = FIGHTER_AXE_SPEC;
        const pBase = M.mul(W.head, M.translate(...A.plumePivot));
        for (let i = 0; i < plumeRig.points.length - 1; i++) {
          if (m.extras['plume' + i]) expandBoundsFromGeo(box, m.extras['plume' + i], M.mul(pBase, M.translate(...plumeRig.points[i])));
        }
        const tBase = M.mul(W.weaponR, M.translate(s.shoulderX, s.handY + A.tasselY, 0.04));
        for (let i = 0; i < tasselRig.points.length - 1; i++) {
          if (m.extras['tassel' + i]) expandBoundsFromGeo(box, m.extras['tassel' + i], M.mul(tBase, M.translate(...tasselRig.points[i])));
        }
      }
    }
  };

  // 1. Idle: 9 yaw samples across [yawMin, yawMax]
  const idleBox = newBoundsBox();
  for (let i = 0; i < 9; i++) {
    const yaw = lerp(yawMin, yawMax, i / 8);
    samplePose(idleBox, { walk: 0, stride: 0, move: 0, atk: -1, t: 1.0, guard: !!preset.stanceGuard }, yaw);
  }
  const idleHalfW = Number.isFinite(idleBox.minX) ? Math.max(Math.abs(idleBox.minX), Math.abs(idleBox.maxX)) : STAGE_PEDESTAL_CONSTRAINTS.halfW;

  // 2. Attack: 2 variants x 3 progresses x 3 yaws = 18 samples
  const atkBox = newBoundsBox();
  const atkYaws = [yawMin, baseYaw, yawMax];
  const atkProgs = [0.25, 0.5, 0.75];
  for (let variant = 0; variant < 2; variant++) {
    for (const prog of atkProgs) {
      for (const yaw of atkYaws) {
        samplePose(atkBox, { walk: 0, stride: 0, move: 0, atk: prog, atkVariant: variant, t: 1.0 }, yaw);
      }
    }
  }
  const rawAtkHalfW = Number.isFinite(atkBox.minX) ? Math.max(Math.abs(atkBox.minX), Math.abs(atkBox.maxX)) : idleHalfW;
  // orig uB: clamp attack width to idle + 25%
  const clampedAtkHalfW = Math.min(rawAtkHalfW, idleHalfW * 1.25);

  const halfW = Math.max(idleHalfW, clampedAtkHalfW, STAGE_PEDESTAL_CONSTRAINTS.halfW);
  const minY = Math.min(0, Number.isFinite(idleBox.minY) ? idleBox.minY : 0, Number.isFinite(atkBox.minY) ? atkBox.minY : 0);
  const maxY = Math.max(STAGE_PEDESTAL_CONSTRAINTS.top, Number.isFinite(idleBox.maxY) ? idleBox.maxY : 0, Number.isFinite(atkBox.maxY) ? atkBox.maxY : 0);
  const halfZ = Math.max(
    Number.isFinite(idleBox.minZ) ? Math.max(Math.abs(idleBox.minZ), Math.abs(idleBox.maxZ)) : 0,
    Number.isFinite(atkBox.minZ) ? Math.max(Math.abs(atkBox.minZ), Math.abs(atkBox.maxZ)) : 0,
    STAGE_PEDESTAL_CONSTRAINTS.halfW,
  );
  return { minY, maxY, halfW, halfZ, idleHalfW, rawAtkHalfW, clampedAtkHalfW, idleSamples: 9, attackSamples: 18 };
}

// GAP-503 (orig gB k() @1352105): compute adaptive fov=28 camera eye/target from bounds + margins Ac + aspect.
export function computeStageCamera(bounds, aspect, { fov = STAGE_CAMERA_FOV, margins = STAGE_CAMERA_MARGINS } = {}) {
  const safeAspect = Math.max(0.2, Number.isFinite(aspect) && aspect > 0 ? aspect : 1);
  const tanV = Math.tan((fov * DEG) / 2);
  const tanH = tanV * safeAspect;
  const vFrac = Math.max(0.1, 1 - margins.top - margins.bottom);
  const hFrac = Math.max(0.1, 1 - 2 * margins.side);
  const boxH = Math.max(0.5, bounds.maxY - bounds.minY);
  const distV = (boxH / (2 * vFrac)) / tanV;
  const distH = (bounds.halfW / hFrac) / tanH;
  const depthPad = Math.min(bounds.halfZ || STAGE_PEDESTAL_CONSTRAINTS.halfW, 1.5) * 0.5;
  const baseDist = Math.max(distV, distH);
  const dist = baseDist + depthPad;
  const visHalfH = baseDist * tanV;
  const midY = (bounds.minY + bounds.maxY) * 0.5;
  const targetY = midY + (margins.top - margins.bottom) * visHalfH;
  const eyeY = targetY + dist * 0.14;
  return { fov, aspect: safeAspect, dist, distV, distH, eye: [0, eyeY, dist], target: [0, targetY, 0], bounds };
}

// GAP-506 (orig fB @1348101): posed head attach point (with headZ) & portrait camera derivation.
export function computeHeroHeadAttach(model, heroId = model?.id || 'fighter', root = IDENT, poseSt = {}) {
  const m = model || (HERO_BUILDERS[heroId] || HERO_BUILDERS.fighter)('blue');
  const { matrices: W } = computeHeroJointMatrices(m, root, poseSt);
  const anchor = MODEL_ATTACH_POINTS[heroId]?.head || ATTACH_POINTS.head;
  const piv = m.pivots?.[anchor.joint] || m.pivots?.head || [0, 1.5, 0];
  const off = anchor.offset || [0, 0.25, 0];
  const mat = W[anchor.joint] || W.head || root;
  const w = M.project(mat, piv[0] + off[0], piv[1] + off[1], piv[2] + off[2]);
  return { x: w[0], y: w[1], z: w[2] };
}

export function computePortraitCamera(model, heroId = 'fighter', poseOverride = null) {
  const id = HERO_PORTRAIT_CAMERA[heroId] ? heroId : 'fighter';
  const cam = HERO_PORTRAIT_CAMERA[id];
  const m = model || (HERO_BUILDERS[id] || HERO_BUILDERS.fighter)('blue');
  const ws = m.worldScale || 1.6;
  const capeAngles = { cape0: [0.10, 0, 0.04], cape1: [0.12, 0, 0.06], cape2: [0.10, 0, 0.05] };
  const poseSt = { walk: 0, stride: 0, move: 0, atk: -1, t: 1.3, capeAngles, ...cam.pose, ...(poseOverride || {}) };
  const root = M.chain(M.rotY(cam.yaw), M.scale(ws));
  const head = computeHeroHeadAttach(m, id, root, poseSt);
  const targetY = head.y - cam.drop;
  const fov = cam.fov || 24;
  const target = [cam.x, targetY, head.z];
  const eye = [cam.x, targetY + 0.14, head.z + cam.dist];
  return { id, cam, fov, ws, root, poseSt, head, target, eye };
}

// GAP-507 (orig N8 @1355722): composite supersampled 288x288 WebGL2 bust into 192x192 with linear gradient, glow 0.55, 5 white slashes 0.08, bottom fade 0.5.
export function compositePortrait2D(ctx, srcCanvas, cam, size = 192, srcSize = Math.round(size * PORTRAIT_SUPERSAMPLE)) {
  const bg = ctx.createLinearGradient(0, 0, 0, size);
  bg.addColorStop(0, cam.bgTop);
  bg.addColorStop(1, cam.bgBot);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  const rimRgb = hex(cam.rim || '#e2a13a');
  const r = Math.round(rimRgb[0] * 255), g = Math.round(rimRgb[1] * 255), b = Math.round(rimRgb[2] * 255);
  const halo = ctx.createRadialGradient(size * 0.5, size * 0.42, size * 0.04, size * 0.5, size * 0.42, size * 0.56);
  halo.addColorStop(0, `rgba(${r},${g},${b},${PORTRAIT_COMPOSITE_SPEC.glowAlpha})`);
  halo.addColorStop(1, `rgba(${r},${g},${b},0)`);
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, size, size);

  ctx.save();
  ctx.strokeStyle = `rgba(255,255,255,${PORTRAIT_COMPOSITE_SPEC.slashAlpha})`;
  ctx.lineWidth = Math.max(1, size * 0.012);
  for (let i = 0; i < PORTRAIT_COMPOSITE_SPEC.slashCount; i++) {
    const x0 = size * (-0.15 + i * 0.26);
    ctx.beginPath();
    ctx.moveTo(x0, size);
    ctx.lineTo(x0 + size * 0.55, 0);
    ctx.stroke();
  }
  ctx.restore();

  ctx.imageSmoothingEnabled = true;
  if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(srcCanvas, 0, 0, srcSize, srcSize, 0, 0, size, size);

  const fade = ctx.createLinearGradient(0, size * 0.65, 0, size);
  fade.addColorStop(0, 'rgba(8,14,27,0)');
  fade.addColorStop(1, `rgba(8,14,27,${PORTRAIT_COMPOSITE_SPEC.bottomFadeAlpha})`);
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, size, size);
}

// Hero-select stage: one hero standing on a slate-and-gold round pedestal with adaptive bbox framing (GAP-503) & play() skill showcase (GAP-504).
export class HeroStage extends GLBase {
  constructor(canvas) {
    super(canvas, { alpha: true, premultipliedAlpha: false });
    this.disposed = false;
    const g = new Geo(), gold = '#d9ae54';
    g.color('#1b2442').cyl(1.95, 1.75, .3, 40).color(gold).cyl(1.8, 1.78, .12, 40, 0, .3, 0).color('#28355e').ring(0, 1.72, 40, 0, .425, 0).color('#1b2442').ring(1.1, 1.45, 40, 0, .43, 0)
      .color(hex(gold, .7)).ring(1.5, 1.6, 40, 0, .435, 0).star(.9, 5, .07, 0, .44, 0).color(hex('#fff0b8', .9)).star(.42, 5, .05, 0, .445, 0);
    for (let i = 0; i < 12; i++) { const a = i * TAU / 12; g.color(hex(gold, .6)).ring(0, .06, 6, Math.cos(a) * 1.3, .44, Math.sin(a) * 1.3); }
    this.innerRing=mesh(this.gl,new Geo().color('#ffffff',.32).ring(.92,.99,40,0,.44,0));
    const shadow=new Geo(), up=[0,1,0], center=[.10,.452,-.10], dark=[0,0,0,.45], clear=[0,0,0,0];
    const edge=a=>[center[0]+.64*Math.cos(a)+.42*Math.sin(a),center[1],center[2]-.64*Math.cos(a)+.42*Math.sin(a)];
    for (let i=0;i<32;i++) shadow.tri(center,edge(i*TAU/32),edge((i+1)*TAU/32),up,up,up,dark,clear,clear);
    this.footShadow=mesh(this.gl,shadow);
    this.pedestal = mesh(this.gl, g); this.heroId = 'fighter'; this.accent=hex(HERO_COLOR.fighter,1); this.clock = 0;
    this.actionIndex = 0;
    this.activePlay = null;
    this._playAttackVariant = 0;
    this._lastPlayEndClock = null;
    this._boundsCache = new Map();
    this._lastAspect = 0;
    this._lastFitHero = null;
    this.stageCamera = null;
    this.stageCape = newCapeState();
    this.stageBlend = { action: null, curPose: null, fromPose: null, blendT: 1, blendDur: 0.14 };
  }
  setHero(id) {
    if (this.disposed) return;
    if (id !== this.heroId) {
      this.heroId = id;
      this.accent = hex(HERO_COLOR[id] || HERO_COLOR.fighter, 1);
      this.clock = 0;
      this.actionIndex = 0;
      this.activePlay = null;
      this._playAttackVariant = 0;
      this._lastPlayEndClock = null;
      this._lastFitHero = null;
      this.stageCape = newCapeState();
      this.stageBlend = { action: null, curPose: null, fromPose: null, blendT: 1, blendDur: 0.14 };
    }
  }
  // GAP-504 (orig cB @1347657): trigger hero-specific skill/attack animation with duration, attack variant increment, and auto-return to idle.
  play(action) {
    if (this.disposed) return null;
    if (action == null || action === 'idle') {
      this.activePlay = null;
      this._lastPlayEndClock = this.clock || 0;
      return null;
    }
    const norm = action === 0 || action === 's1' ? 'cast_s1'
      : action === 1 || action === 's2' ? 'cast_s2'
      : action === 2 || action === 'ult' ? 'cast_ult'
      : String(action);
    const heroMap = HERO_STAGE_ACTIONS[this.heroId] || HERO_STAGE_ACTIONS.fighter;
    const spec = heroMap[norm] || (norm === 'leap' ? heroMap.cast_ult : norm === 'spin' ? heroMap.cast_ult : null);
    if (!spec) return null;
    const variant = spec.kind === 'attack' ? (this._playAttackVariant = (this._playAttackVariant || 0) + 1) - 1 : 0;
    this.activePlay = { key: norm, ...spec, variant, elapsed: 0 };
    if (this.stageBlend) this.stageBlend.blendT = 0;
    return this.activePlay;
  }
  // GAP-503 (orig gB k() @1352105): compute/cache skinned bounds and adaptive camera for current hero + aspect.
  fitCamera(aspect) {
    if (this.disposed) return null;
    const safeAspect = Math.max(0.2, Number.isFinite(aspect) && aspect > 0 ? aspect : 1);
    const id = this.heroId || 'fighter';
    if (!this._boundsCache) this._boundsCache = new Map();
    let bounds = this._boundsCache.get(id);
    if (!bounds) {
      const model = this.gl ? this._hero(id, 'blue') : (HERO_BUILDERS[id] || HERO_BUILDERS.fighter)('blue');
      bounds = sampleHeroStageBounds(model, id);
      this._boundsCache.set(id, bounds);
    }
    this.stageCamera = computeStageCamera(bounds, safeAspect);
    this._lastAspect = safeAspect;
    this._lastFitHero = id;
    return this.stageCamera;
  }
  resize(width, height) {
    if (this.disposed) return null;
    const w = Math.max(1, Math.round(width || 1)), h = Math.max(1, Math.round(height || 1));
    if (this.canvas && (this.canvas.width !== w || this.canvas.height !== h)) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    return this.fitCamera(w / h);
  }
  getShowcaseState(T = this.clock) {
    const preset = HERO_STAGE_PRESETS[this.heroId] || HERO_STAGE_PRESETS.fighter;
    const yaw = preset.baseYaw + Math.sin(T * 0.5) * preset.swayAmp;
    const yawVel = Math.cos(T * 0.5) * preset.swayAmp * 0.5;

    if (this.activePlay) {
      const ap = this.activePlay;
      const actProg = clamp(ap.elapsed / Math.max(0.05, ap.dur), 0, 1);
      const leapY = ap.leapHeight ? 4 * actProg * (1 - actProg) * ap.leapHeight : 0;
      const poseSt = {
        walk: 0, stride: 0, move: 0, t: T, showcase: true,
        atk: ap.kind === 'attack' ? actProg : -1,
        atkVariant: ap.variant ?? 0,
        skill: ap.kind === 'skill' ? ap.skill : null,
        skillProg: ap.kind === 'skill' ? actProg : 0,
        spinAge: ap.anim === 'spin' ? ap.elapsed : undefined,
        guard: ap.anim === 'guard',
      };
      return { preset, actSpec: ap, inAction: true, fromPlay: true, actProg, leapY, poseSt, yaw, yawVel };
    }

    // Hold idle after an explicit play() finishes before fallback auto-rotation resumes.
    if (this._lastPlayEndClock != null && (T - this._lastPlayEndClock) < preset.idleSpan) {
      const actSpec = preset.actions[0];
      const poseSt = { walk: 0, stride: 0, move: 0, t: T, atk: -1, atkVariant: 0, skill: null, skillProg: 0, guard: !!preset.stanceGuard };
      return { preset, actSpec, inAction: false, fromPlay: false, actProg: -1, leapY: 0, poseSt, yaw, yawVel };
    }

    const cycleIdx = Math.floor(Math.max(0, T) / preset.cycleDur);
    const localT = ((T % preset.cycleDur) + preset.cycleDur) % preset.cycleDur;
    const actSpec = preset.actions[(cycleIdx + this.actionIndex) % preset.actions.length];
    const inAction = localT > preset.idleSpan;
    const actProg = inAction ? clamp((localT - preset.idleSpan) / Math.max(0.2, preset.cycleDur - preset.idleSpan), 0, 1) : -1;
    const poseSt = {
      walk: 0, stride: 0, move: 0, t: T, showcase: true,
      atk: inAction && actSpec.kind === 'attack' ? actProg : -1,
      atkVariant: actSpec.variant ?? 0,
      skill: inAction && actSpec.kind === 'skill' ? actSpec.skill : null,
      skillProg: inAction && actSpec.kind === 'skill' ? actProg : 0,
      guard: !inAction && !!preset.stanceGuard,
    };
    return { preset, actSpec, inAction, fromPlay: false, actProg, leapY: 0, poseSt, yaw, yawVel };
  }
  draw(dt = 1 / 60) {
    if (this.disposed) return;
    const gl = this.gl, c = this.canvas, w = Math.max(1, Math.round(c.clientWidth * Math.min(devicePixelRatio || 1, 2))), h = Math.max(1, Math.round(c.clientHeight * Math.min(devicePixelRatio || 1, 2)));
    const aspect = w / h;
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    this.clock += dt; const T = this.clock;
    if (this.activePlay) {
      this.activePlay.elapsed += dt;
      if (this.activePlay.elapsed >= this.activePlay.dur) {
        this.activePlay = null;
        this._lastPlayEndClock = T;
      }
    }
    if (!this.stageCamera || this._lastFitHero !== this.heroId || Math.abs(aspect - this._lastAspect) > 1e-4) {
      this.fitCamera(aspect);
    }
    const cam = this.stageCamera;
    const proj = M.perspective(cam.fov * DEG, aspect, .5, 40);
    this.projY = proj[5];
    this.eye = cam.eye; this.vp = M.mul(proj, M.lookAt(this.eye, cam.target), new Float32Array(16));
    gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
    this._useMesh(0); this._draw(this.pedestal, M.rotY(T * .15));
    this._draw(this.innerRing,IDENT,this.accent);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
    this._useMesh(1); this._draw(this.footShadow,IDENT);
    gl.depthMask(true); gl.disable(gl.BLEND); this._useMesh(0);
    const model = this._hero(this.heroId, 'blue');
    const stageScale = (model.worldScale || 1.6) * 0.72;
    const sh = this.getShowcaseState(T);
    if (this.stageBlend.blendT < 1) this.stageBlend.blendT = Math.min(1, this.stageBlend.blendT + dt / Math.max(0.05, this.stageBlend.blendDur));
    this._drawModel(model, M.chain(M.translate(0, .43 + (sh.leapY || 0), 0), M.rotY(sh.yaw), M.scale(stageScale)), { ...sh.poseSt, cloth: this.stageCape, clothDt: dt, phase: .3, blendState: this.stageBlend });
    gl.bindVertexArray(null);
  }
  // GAP-509: orig-ref/index.html gB.dispose @1352105. This stage is driven
  // by app.js's shared frame loop, not an owned animation-frame callback.
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    const gl = this.gl;
    try {
      if (gl) {
        const meshes = new Set([this.pedestal, this.innerRing, this.footShadow]);
        for (const model of this.models?.values() || []) {
          if (!model) continue;
          meshes.add(model.mesh);
          for (const m of Object.values(model.meshes || {})) meshes.add(m);
          for (const m of Object.values(model.extraMeshes || {})) meshes.add(m);
        }
        const vaos = new Set(), buffers = new Set();
        for (const m of meshes) {
          if (!m) continue;
          for (const buf of [m.buf, m.outBuf, m.patBuf, m.indexBuf]) if (buf) buffers.add(buf);
          if (m.vao && !vaos.has(m.vao)) {
            vaos.add(m.vao);
            // glkit.mesh() binds cloth weights to attribute 5 but does not
            // expose that buffer in the mesh record. Retrieve it before deletion.
            gl.bindVertexArray(m.vao);
            const cloth = gl.getVertexAttrib?.(5, gl.VERTEX_ATTRIB_ARRAY_BUFFER_BINDING);
            if (cloth) buffers.add(cloth);
          }
        }
        gl.bindVertexArray(null);
        gl.bindBuffer(gl.ARRAY_BUFFER, null);
        gl.useProgram(null);
        for (const vao of vaos) gl.deleteVertexArray(vao);
        for (const buf of buffers) gl.deleteBuffer(buf);
        for (const prog of new Set([this.meshP?.p, this.outlineP?.p])) if (prog) gl.deleteProgram(prog);
        if (this.dummyShadowTex) gl.deleteTexture(this.dummyShadowTex);
      }
    } finally {
      try {
        gl?.getExtension?.('WEBGL_lose_context')?.loseContext();
      } finally {
        this.models?.clear();
        this._boundsCache?.clear();
        this.activePlay = this.stageBlend = this.stageCape = this.stageCamera = null;
        this.pedestal = this.innerRing = this.footShadow = null;
        this.meshP = this.outlineP = this.dummyShadowTex = this._shadowState = null;
        this.gl = this.canvas = null;
      }
    }
  }
}

// Offscreen WebGL2 3D bust portrait generator (GAP-506 / GAP-507 / GAP-508; aligned with orig fB @1348101, N8/xB @1355722, 1357185).
const _portrait3DCache = new Map();
let _portraitStageSingleton = null;
const _portraitInFlight = new Set();

class PortraitStage extends GLBase {
  constructor(canvas) {
    super(canvas, { alpha: true, premultipliedAlpha: false, preserveDrawingBuffer: true });
    this.clock = 1.3;
    this.outlinePx = 1.65;
  }
  isLost() {
    return !this.gl || (typeof this.gl.isContextLost === 'function' && this.gl.isContextLost());
  }
  renderBust(heroId, size = 192) {
    const id = HERO_PORTRAIT_CAMERA[heroId] ? heroId : 'fighter';
    const gl = this.gl;
    // GAP-507: internal 1.5x supersampling (192 -> 288) before downsampling
    const renderSize = Math.max(1, Math.round(size * PORTRAIT_SUPERSAMPLE));
    if (this.canvas.width !== renderSize || this.canvas.height !== renderSize) {
      this.canvas.width = renderSize;
      this.canvas.height = renderSize;
    }
    const model = this._hero(id, 'blue');
    const pc = computePortraitCamera(model, id);
    const proj = M.perspective(pc.fov * DEG, 1, 0.2, 24);
    this.projY = proj[5];
    this.eye = pc.eye;
    this.vp = M.mul(proj, M.lookAt(this.eye, pc.target), new Float32Array(16));
    gl.viewport(0, 0, renderSize, renderSize);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    this._useMesh(0);
    this._drawModel(model, pc.root, pc.poseSt);
    gl.bindVertexArray(null);
    gl.finish();

    const comp = document.createElement('canvas');
    comp.width = size;
    comp.height = size;
    const ctx = comp.getContext('2d');
    compositePortrait2D(ctx, this.canvas, pc.cam, size, renderSize);
    return comp.toDataURL('image/png');
  }
  dispose() {
    this.gl?.getExtension?.('WEBGL_lose_context')?.loseContext();
  }
}

function getPortraitStage(size = 192, stageFactory = null) {
  if (_portraitStageSingleton && !_portraitStageSingleton.isLost?.()) return _portraitStageSingleton;
  if (typeof stageFactory === 'function') {
    _portraitStageSingleton = stageFactory(size);
    return _portraitStageSingleton;
  }
  if (typeof document === 'undefined') return null;
  const renderSize = Math.max(1, Math.round(size * PORTRAIT_SUPERSAMPLE));
  const c = document.createElement('canvas');
  c.width = renderSize; c.height = renderSize;
  // Probe with the real context, not a disposable context that must be
  // created and lost while the visible HeroStage is already submitting.
  try { _portraitStageSingleton = new PortraitStage(c); }
  catch { return null; }
  return _portraitStageSingleton;
}

export function disposePortraitStage() {
  try { _portraitStageSingleton?.dispose?.(); } catch {}
  _portraitStageSingleton = null;
}

export function clearPortraitCache() {
  _portrait3DCache.clear();
  _portraitInFlight.clear();
}

// GAP-508 (orig N8 @1355722 dh singleton + priority sync + requestIdleCallback(timeout 400)/setTimeout 60 batching).
export function scheduleHeroPortraits(
  heroIds = Object.keys(HERO_PORTRAIT_CAMERA),
  { size = 192, priority = null, onPortrait = null, requestIdle = null, setTimer = null, stageFactory = null } = {},
) {
  const out = {};
  const list = [...heroIds];
  const ordered = priority && list.includes(priority) ? [priority, ...list.filter(id => id !== priority)] : list;
  const missing = [];
  for (const id of ordered) {
    const key = `${id}:${size}`;
    if (_portrait3DCache.has(key)) out[id] = _portrait3DCache.get(key);
    else missing.push(id);
  }
  const renderOne = id => {
    const key = `${id}:${size}`;
    if (_portrait3DCache.has(key)) return _portrait3DCache.get(key);
    const stage = getPortraitStage(size, stageFactory);
    if (!stage) return null;
    try {
      const url = stage.renderBust(id, size);
      if (url && url.startsWith('data:image/png')) {
        _portrait3DCache.set(key, url);
        out[id] = url;
        onPortrait?.(id, url);
        return url;
      }
    } catch {
      disposePortraitStage();
    }
    return null;
  };

  // Current priority hero renders synchronously first.
  const firstId = priority && missing.includes(priority) ? priority : null;
  if (firstId) {
    renderOne(firstId);
  }
  const queue = missing.filter(id => id !== firstId && !_portraitInFlight.has(`${id}:${size}`));
  let cancelled = false;
  let idx = 0;

  const rIC = requestIdle ?? (typeof globalThis.requestIdleCallback === 'function' ? globalThis.requestIdleCallback.bind(globalThis) : null);
  const sTO = setTimer ?? (typeof globalThis.setTimeout === 'function' ? globalThis.setTimeout.bind(globalThis) : null);

  const scheduleNext = () => {
    if (cancelled || idx >= queue.length) return;
    const step = () => {
      if (cancelled || idx >= queue.length) return;
      const id = queue[idx++];
      const key = `${id}:${size}`;
      _portraitInFlight.delete(key);
      renderOne(id);
      scheduleNext();
    };
    if (rIC) rIC(step, { timeout: 400 });
    else if (sTO) sTO(step, 60);
    else step();
  };

  for (const id of queue) _portraitInFlight.add(`${id}:${size}`);
  if (queue.length) scheduleNext();

  return {
    portraits: out,
    pending: queue.slice(),
    cancel() {
      cancelled = true;
      for (let i = idx; i < queue.length; i++) _portraitInFlight.delete(`${queue[i]}:${size}`);
    },
  };
}

/** Render & cache WebGL2 3D same-source portraits reusing a singleton PortraitStage (GAP-508). */
export function renderHeroPortraits(heroIds = Object.keys(HERO_PORTRAIT_CAMERA), size = 192, options = null) {
  if (options && (options.priority || options.onPortrait || options.idle)) {
    const res = scheduleHeroPortraits(heroIds, { size, ...options });
    return Object.keys(res.portraits).length ? res.portraits : null;
  }
  if (!options?.stageFactory && (typeof document === 'undefined' || !webgl2Available())) return null;
  const out = {};
  const missing = [];
  for (const id of heroIds) {
    const key = `${id}:${size}`;
    if (_portrait3DCache.has(key)) out[id] = _portrait3DCache.get(key);
    else missing.push(id);
  }
  if (!missing.length) return out;
  try {
    const stage = getPortraitStage(size, options?.stageFactory || null);
    if (!stage) return Object.keys(out).length ? out : null;
    for (const id of missing) {
      const url = stage.renderBust(id, size);
      if (url && url.startsWith('data:image/png')) {
        _portrait3DCache.set(`${id}:${size}`, url);
        out[id] = url;
      }
    }
    return Object.keys(out).length ? out : null;
  } catch {
    disposePortraitStage();
    return Object.keys(out).length ? out : null;
  }
}

export function renderHeroPortrait(heroId, size = 192, options = null) {
  const res = renderHeroPortraits([heroId], size, options);
  return res?.[heroId] || null;
}
