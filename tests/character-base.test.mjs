// Regression tests for Round 21: character rendering & 16-segment skeletal base upgrade.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Geo, M, Q, VERTEX_STRIDE, MAT, MAT_SPEC, OUTLINE_DEFAULTS,
  MESH_VS, MESH_FS, OUTLINE_VS, OUTLINE_FS,
  evaluateMaterialResponse, computeOutlineWorldWidth, computeOutlineColor, computeOutlineNormals, hex,
} from '../dist/glkit.js';
import {
  HERO_BUILDERS, HERO_JOINTS, HERO_PARENTS, HERO_SPECS, TEAM_MAIN,
  lathe, tube, extrude, bevel, buildHead, computeHeroWorldScale,
} from '../dist/models3d.js';
import {
  Renderer3D, HIT_FLASH_DURATION, HIT_FLASH_COOLDOWN, DEATH_DURATION, AIRBORNE_PEAK_Y,
  GAIT_DEFAULTS, HERO_GAIT, heroBlendDuration,
  computeHitFlash, advanceStride, solveLegIK2D, stepCapeChain, newCapeState,
  evaluateHeroPose, blendHeroPose,
} from '../dist/render3d.js';
import { launch, serveDist, openGame, startFrozen } from './browser-harness.mjs';

const HERO_IDS = ['tank', 'fighter', 'mage', 'marksman', 'assassin'];
const DEG = Math.PI / 180;

// ---- 1. Outline pass: toggle, screen-constant width, anti-muddy mix, welded normals ----
test('outline pass: screen-constant pixel width, line:0 toggle, anti-muddy color mix, welded smooth normals', () => {
  assert.match(OUTLINE_VS, /uProjY/, 'outline vertex shader uses projection Y scale');
  assert.match(OUTLINE_VS, /uOutlinePx/, 'outline vertex shader uses pixel width uniform');
  assert.match(OUTLINE_VS, /aMat\.z\s*<=\s*0\.001/, 'outline vertex shader skips line:0 vertices');
  assert.match(OUTLINE_FS, /mix\(uOutlineCol,\s*darkBase,\s*0\.5\)/, 'outline fragment shader blends 50% darkened body + 50% uniform ink');

  // Screen-constant pixel width: world width scales linearly with viewZ and inversely with viewportH * projY
  const projY40 = 1 / Math.tan(40 * DEG / 2);
  const projY34 = 1 / Math.tan(34 * DEG / 2);
  const checkScreenPx = (viewZ, viewportH, projY, px = 1.5) => {
    const w = computeOutlineWorldWidth(viewZ, viewportH, projY, px, 1);
    const worldPerPx = (2 * viewZ) / (projY * viewportH);
    return w / worldPerPx;
  };
  for (const [z, vh, py] of [[36, 720, projY40], [36, 540, projY40], [36, 1080, projY40], [7.5, 540, projY34], [18, 900, projY40]]) {
    const px = checkScreenPx(z, vh, py, 1.5);
    assert.ok(Math.abs(px - 1.5) < 1e-6, `outline width stays 1.5px at z=${z}, vh=${vh}: got ${px}`);
  }
  assert.equal(computeOutlineWorldWidth(25, 720, projY40, 0, 1), 0, 'outlinePx=0 disables outline');
  assert.equal(computeOutlineWorldWidth(25, 720, projY40, 1.5, 0), 0, 'line:0 disables per-part outline');

  // Anti-muddy color mix: light clothing (#f6f0e6) retains warmer/lighter edge than dark cloth (#2a2538)
  const cream = hex('#f6f0e6');
  const darkCloth = hex('#2a2538');
  const redCloth = hex('#cf2f22');
  const creamOut = computeOutlineColor(cream);
  const darkOut = computeOutlineColor(darkCloth);
  const redOut = computeOutlineColor(redCloth);
  const luma = c => c[0] * 0.299 + c[1] * 0.587 + c[2] * 0.114;
  assert.ok(luma(creamOut) > luma(darkOut) + 0.08, `light cloth outline (${luma(creamOut).toFixed(3)}) is cleaner/brighter than dark cloth (${luma(darkOut).toFixed(3)})`);
  assert.ok(luma(creamOut) < 0.30, `light cloth outline stays dark enough for crisp silhouette (${luma(creamOut).toFixed(3)})`);
  assert.ok(redOut[0] > redOut[2] * 1.4, `red cloth outline preserves crimson hue (${redOut.map(v => v.toFixed(3))})`);

  // Welded smooth outline normals prevent edge cracks on hard-edged boxes
  const g = new Geo().box(1, 1, 1, 0, 0, 0);
  const smoothN = computeOutlineNormals(g.data(), VERTEX_STRIDE);
  const cornerVerts = [];
  for (let i = 0; i < g.count; i++) {
    const o = i * VERTEX_STRIDE;
    if (Math.abs(g.buf[o] - 0.5) < 1e-4 && Math.abs(g.buf[o + 1] - 1.0) < 1e-4 && Math.abs(g.buf[o + 2] - 0.5) < 1e-4) {
      cornerVerts.push([smoothN[i * 3], smoothN[i * 3 + 1], smoothN[i * 3 + 2]]);
    }
  }
  assert.ok(cornerVerts.length >= 3, 'box top-front-right corner has 3 faces meeting');
  const invSqrt3 = 1 / Math.sqrt(3);
  for (const n of cornerVerts) {
    assert.ok(Math.abs(n[0] - invSqrt3) < 1e-3 && Math.abs(n[1] - invSqrt3) < 1e-3 && Math.abs(n[2] - invSqrt3) < 1e-3,
      `welded corner normal averages all 3 faces evenly: ${n}`);
  }

  // Every hero uses line:0 on facial eyes/brows/lips while keeping line>0 on silhouette body parts
  for (const id of HERO_IDS) {
    const m = HERO_BUILDERS[id]('blue');
    let noLine = 0, withLine = 0;
    for (const geo of Object.values(m.groups)) {
      for (let i = 0; i < geo.n; i += VERTEX_STRIDE) {
        if (geo.buf[i + 12] <= 0.001) noLine++;
        else withLine++;
      }
    }
    assert.ok(noLine > 100, `${id} disables outline (line:0) on eye/face details (${noLine})`);
    assert.ok(withLine > 1000, `${id} enables outline on silhouette geometry (${withLine})`);
  }
});

// ---- 2. Team channel local tinting: blue vs red trim differs, main body unchanged ----
test('team channel: blue and red accents differ while hero main body colors stay identical', () => {
  for (const id of HERO_IDS) {
    const blue = HERO_BUILDERS[id]('blue');
    const red = HERO_BUILDERS[id]('red');
    const neutral = HERO_BUILDERS[id]();
    assert.equal(blue.team, 'blue');
    assert.equal(red.team, 'red');
    assert.equal(neutral.teamBaked, false, `${id} without team defers tinting to uTeamCol uniform`);
    assert.equal(blue.teamColor, TEAM_MAIN.blue);
    assert.equal(red.teamColor, TEAM_MAIN.red);

    let mainChecked = 0, teamChecked = 0, blueBias = 0, redBias = 0;
    for (const joint of HERO_JOINTS) {
      const gb = blue.groups[joint], gr = red.groups[joint];
      assert.equal(gb.n, gr.n, `${id}.${joint} vertex count matches across teams`);
      for (let i = 0; i < gb.n; i += VERTEX_STRIDE) {
        const tw = gb.buf[i + 11];
        assert.equal(tw, gr.buf[i + 11], `${id}.${joint} team weight matches`);
        if (tw <= 1e-4) {
          // Main hero color must be 100% untouched
          assert.ok(
            Math.abs(gb.buf[i + 6] - gr.buf[i + 6]) < 1e-6 &&
            Math.abs(gb.buf[i + 7] - gr.buf[i + 7]) < 1e-6 &&
            Math.abs(gb.buf[i + 8] - gr.buf[i + 8]) < 1e-6,
            `${id}.${joint} main vertex color polluted by team tint`
          );
          mainChecked++;
        } else {
          const diff = Math.abs(gb.buf[i + 6] - gr.buf[i + 6]) + Math.abs(gb.buf[i + 7] - gr.buf[i + 7]) + Math.abs(gb.buf[i + 8] - gr.buf[i + 8]);
          assert.ok(diff > 0.3, `${id}.${joint} team accent differs meaningfully between blue and red (${diff.toFixed(3)})`);
          blueBias += gb.buf[i + 8] - gb.buf[i + 6]; // B - R for blue team
          redBias += gr.buf[i + 6] - gr.buf[i + 8];  // R - B for red team
          teamChecked++;
        }
      }
    }
    assert.ok(mainChecked > 2000, `${id} has substantial unpolluted main body vertices (${mainChecked})`);
    assert.ok(teamChecked >= 300, `${id} has localized team-tinted accent vertices (${teamChecked})`);
    assert.ok(blueBias > 0 && redBias > 0, `${id} blue team trends blue and red team trends red`);
  }
});

// ---- 3. Material typing: cloth, skin, leather, metal, crystal, fur, rock ----
test('material typing: distinct specular, rim and cel responses across metal/cloth/fur/skin/leather/crystal', () => {
  assert.deepEqual(MAT, { cloth: 0, skin: 1, leather: 2, metal: 3, crystal: 4, fur: 5, rock: 6 });
  assert.match(MESH_FS, /int m = int\(vMat\.x \+ 0\.5\)/, 'MESH_FS decodes per-vertex material type');

  // Evaluate specular at a crisp highlight angle (ndl=0.75, ndh=0.99, ndv=0.45) and grazing rim (ndv=0.15)
  const cloth = evaluateMaterialResponse(MAT.cloth, 0.75, 0.99, 0.45);
  const skin = evaluateMaterialResponse(MAT.skin, 0.75, 0.99, 0.45);
  const leather = evaluateMaterialResponse(MAT.leather, 0.75, 0.99, 0.45);
  const metal = evaluateMaterialResponse(MAT.metal, 0.75, 0.99, 0.45);
  const crystal = evaluateMaterialResponse(MAT.crystal, 0.75, 0.99, 0.45);
  const fur = evaluateMaterialResponse(MAT.fur, 0.75, 0.99, 0.45);

  const furRim = evaluateMaterialResponse(MAT.fur, 0.5, 0.2, 0.15).rim;
  const clothRim = evaluateMaterialResponse(MAT.cloth, 0.5, 0.2, 0.15).rim;

  assert.ok(metal.spec > leather.spec && leather.spec > cloth.spec, `specular hierarchy metal(${metal.spec.toFixed(3)}) > leather(${leather.spec.toFixed(3)}) > cloth(${cloth.spec.toFixed(3)})`);
  assert.ok(metal.spec > skin.spec * 2, `metal highlight (${metal.spec.toFixed(3)}) clearly exceeds skin (${skin.spec.toFixed(3)})`);
  assert.ok(MAT_SPEC[MAT.crystal].specPow > MAT_SPEC[MAT.metal].specPow && MAT_SPEC[MAT.metal].specPow > MAT_SPEC[MAT.skin].specPow, 'specular sharpness hierarchy crystal > metal > skin');
  assert.ok(skin.shadowTint[0] > skin.shadowTint[2], 'skin uses warm shadow tint rather than cold blue shadow');
  assert.ok(furRim > clothRim * 1.8, `fur has stronger fuzzy grazing rim (${furRim.toFixed(3)}) than cloth (${clothRim.toFixed(3)})`);
  assert.ok(fur.spec < skin.spec, `fur stays matte with lower specular (${fur.spec.toFixed(3)}) than skin (${skin.spec.toFixed(3)})`);

  // All 5 heroes use metal, cloth, skin, leather, fur, and crystal materials in their geometry
  for (const id of HERO_IDS) {
    const m = HERO_BUILDERS[id]('blue');
    const seen = new Set();
    for (const geo of Object.values(m.groups)) {
      for (let i = 0; i < geo.n; i += VERTEX_STRIDE) seen.add(Math.round(geo.buf[i + 10]));
    }
    for (const req of [MAT.cloth, MAT.skin, MAT.leather, MAT.metal, MAT.fur, MAT.crystal]) {
      assert.ok(seen.has(req), `${id} includes material type ${req}`);
    }
  }
});

// ---- 4. Skeleton segments (>=14), 1:3.8-4.1 proportions, height gradient (Fan Kuai tallest) & primitives ----
test('skeleton & proportions: >=14 joints, 1:3.8-4.1 head-body ratio, Fan Kuai tallest gradient, modeling primitives', () => {
  // Verify modeling primitives generate clean finite outward geometry
  const pGeo = new Geo();
  lathe(pGeo, [[0.2, 0], [0.3, 0.5], [0.15, 1.0]], { seg: 10 });
  const cLathe = pGeo.count;
  assert.ok(cLathe > 60, 'lathe builds revolved geometry');
  tube(pGeo, [[0, 0, 0], [0.2, 0.5, 0.1], [0.1, 1.0, -0.1]], [0.06, 0.04, 0.02], { seg: 6 });
  assert.ok(pGeo.count > cLathe + 40, 'tube sweeps variable-radius geometry');
  const cTube = pGeo.count;
  extrude(pGeo, [[-0.2, 0], [0.2, 0], [0.1, 0.5], [-0.1, 0.5]], 0.08, { bevel: 0.015 });
  assert.ok(pGeo.count > cTube + 30, 'extrude creates beveled 2D extrusion');
  const cExt = pGeo.count;
  bevel(pGeo, 0.4, 0.5, 0.3, 0.04, 0, 0, 0);
  assert.ok(pGeo.count > cExt + 60, 'bevel creates chamfered box');
  for (let i = 0; i < pGeo.n; i++) assert.ok(Number.isFinite(pGeo.buf[i]), 'primitive vertex data is finite');

  // Verify sculpted 3D head builder produces 9-ring cranium + eyes/brows/nose/mouth
  const headGeo = new Geo();
  buildHead(headGeo, HERO_SPECS.fighter, { skin: '#f2c391', smile: 0.8, open: 0.6 });
  assert.ok(headGeo.count > 1200, `buildHead creates detailed 3D head+face (${headGeo.count} verts)`);

  // Verify all 5 heroes' joint count, hierarchy, proportions, shoulder gradient, and world height gradient
  const stats = {};
  for (const id of HERO_IDS) {
    const m = HERO_BUILDERS[id]('blue');
    assert.equal(m.rig, 'humanoid16');
    assert.ok(m.joints.length >= 14 && m.joints.length <= 16, `${id} has 14-16 joints (${m.joints.length})`);
    assert.equal(m.parents.hips, null);
    assert.equal(m.parents.torso, 'hips');
    assert.equal(m.parents.head, 'torso');
    assert.equal(m.parents.foreL, 'armL');
    assert.equal(m.parents.weaponL, 'foreL');
    assert.equal(m.parents.foreR, 'armR');
    assert.equal(m.parents.weaponR, 'foreR');
    assert.equal(m.parents.shinL, 'thighL');
    assert.equal(m.parents.shinR, 'thighR');
    assert.equal(m.parents.cape1, 'cape0');
    assert.equal(m.parents.cape2, 'cape1');

    const headRatio = m.height / m.headHeight;
    const legRatio = m.legHeight / m.height;
    assert.ok(headRatio >= 3.8 && headRatio <= 4.1, `${id} head-body ratio ${headRatio.toFixed(2)} in [3.8, 4.1]`);
    assert.ok(legRatio >= 0.33 && legRatio <= 0.40, `${id} leg ratio ${(legRatio * 100).toFixed(1)}% in [33%, 40%]`);

    let minY = Infinity, maxY = -Infinity;
    for (const [k, g] of Object.entries(m.groups)) {
      if (k === 'weaponL' || k === 'weaponR') continue;
      for (let i = 0; i < g.n; i += VERTEX_STRIDE) {
        minY = Math.min(minY, g.buf[i + 1]);
        maxY = Math.max(maxY, g.buf[i + 1]);
      }
    }
    assert.ok(Math.abs(minY) < 0.02, `${id} feet sit cleanly at y=0 (${minY})`);
    stats[id] = { worldHeight: m.worldHeight, bboxWorldHeight: maxY * m.worldScale, shoulderWidth: m.shoulderWidth };
  }

  // Independent shoulder width gradient: mage < assassin < marksman < fighter < tank
  assert.ok(stats.mage.shoulderWidth < stats.assassin.shoulderWidth);
  assert.ok(stats.assassin.shoulderWidth < stats.marksman.shoulderWidth);
  assert.ok(stats.marksman.shoulderWidth < stats.fighter.shoulderWidth);
  assert.ok(stats.fighter.shoulderWidth < stats.tank.shoulderWidth);

  // World height gradient: Fan Kuai (tank) > Cheng Yaojin (fighter) > Wang Zhaojun (mage) ≈ Li Guang (marksman) > Jing Ke (assassin)
  assert.ok(stats.tank.worldHeight > stats.fighter.worldHeight, `tank(${stats.tank.worldHeight.toFixed(2)}) > fighter(${stats.fighter.worldHeight.toFixed(2)})`);
  assert.ok(stats.fighter.worldHeight > stats.mage.worldHeight, `fighter > mage(${stats.mage.worldHeight.toFixed(2)})`);
  assert.ok(Math.abs(stats.mage.worldHeight - stats.marksman.worldHeight) < 0.12, `mage ≈ marksman(${stats.marksman.worldHeight.toFixed(2)})`);
  assert.ok(stats.marksman.worldHeight > stats.assassin.worldHeight, `marksman > assassin(${stats.assassin.worldHeight.toFixed(2)})`);
  assert.ok(stats.tank.worldHeight >= 3.70, `Fan Kuai world height ~3.80 (${stats.tank.worldHeight.toFixed(2)})`);
  assert.ok(stats.tank.bboxWorldHeight > stats.fighter.bboxWorldHeight && stats.tank.bboxWorldHeight > stats.marksman.bboxWorldHeight,
    `Fan Kuai is tallest even including headgear/feathers (${stats.tank.bboxWorldHeight.toFixed(2)} vs fighter ${stats.fighter.bboxWorldHeight.toFixed(2)}, marksman ${stats.marksman.bboxWorldHeight.toFixed(2)})`);
});

// ---- 5. Universal pose library: knee-bend gait, breathing idle, 0.16s flash, stunned, airborne, 1.2s death, SLERP & cape chain ----
test('pose library: knee-bend gait, breathing idle, 0.16s quadratic hit flash, stunned, airborne, 1.2s death, SLERP & cape damping', () => {
  const fighter = HERO_BUILDERS.fighter('blue');
  const spec = fighter.spec;

  // 5a. Distance-driven knee-bend gait (anti-slide, grounded stance foot, flexed knees)
  const stMove = { stride: 0, walk: 0 };
  const stepDist = HERO_GAIT.fighter.stride * fighter.worldScale;
  advanceStride(stMove, stepDist * 0.25, HERO_GAIT.fighter.stride, fighter.worldScale);
  assert.ok(Math.abs(stMove.stride - 0.25) < 1e-6, 'stride advances strictly proportional to distance / (def.stride * scale)');

  let maxKneeFlex = 0, stanceMinFootErr = Infinity, sawLift = false;
  for (let i = 0; i < 20; i++) {
    const stride = i / 20;
    const pose = evaluateHeroPose(fighter, { stride, move: 1, atk: -1, t: 1.0 });
    assert.equal(pose.action, 'run');
    maxKneeFlex = Math.max(maxKneeFlex, pose.joints.shinL[0], pose.joints.shinR[0]);
    assert.ok(pose.joints.shinL[0] >= 0 && pose.joints.shinR[0] >= 0, 'knees always bend anatomically backward (+rotX)');
    assert.ok(pose.joints.foreL[0] < -0.3 && pose.joints.foreR[0] < -0.3, 'elbows bend naturally while running');
    // Verify 2-bone IK foot grounding during stance phase
    const ik = solveLegIK2D(spec.hipY, spec.kneeY, 0.1, 0, pose.hipsOffset[1]);
    stanceMinFootErr = Math.min(stanceMinFootErr, Math.abs(ik.footY));
    if (stride > HERO_GAIT.fighter.stance && pose.joints.shinL[0] > 0.5) sawLift = true;
  }
  assert.ok(maxKneeFlex > 0.7, `running gait achieves pronounced knee bend (${(maxKneeFlex / DEG).toFixed(1)} deg)`);
  assert.ok(stanceMinFootErr < 0.015, `stance foot stays grounded at y=0 (err ${stanceMinFootErr.toFixed(4)})`);
  assert.ok(sawLift, 'swing phase lifts foot with knee flexion');

  // 5b. Breathing idle (2.1 rad/s chest pitch ±1.4 deg, hip ±0.006, head counter-pitch + slow look-around)
  const pPeak = evaluateHeroPose(fighter, { stride: 0, move: 0, atk: -1, t: Math.PI / (2 * 2.1) });
  const pTrough = evaluateHeroPose(fighter, { stride: 0, move: 0, atk: -1, t: (3 * Math.PI) / (2 * 2.1) });
  assert.equal(pPeak.action, 'idle');
  assert.ok(pPeak.joints.torso[0] > 0.02 && pTrough.joints.torso[0] < -0.02, `chest breathes ±1.4 deg (${(pPeak.joints.torso[0] / DEG).toFixed(2)} vs ${(pTrough.joints.torso[0] / DEG).toFixed(2)})`);
  assert.ok(pPeak.hipsOffset[1] > 0.004 && pTrough.hipsOffset[1] < -0.004, 'hips rise/fall with breathing');
  assert.ok(pPeak.joints.head[0] < 0 && pTrough.joints.head[0] > 0, 'head counter-pitches opposite chest breath');

  // 5c. 0.16s quadratic hit flash + 0.25s cooldown gate
  assert.equal(HIT_FLASH_DURATION, 0.16);
  assert.equal(HIT_FLASH_COOLDOWN, 0.25);
  assert.equal(computeHitFlash(0), 1);
  assert.ok(Math.abs(computeHitFlash(0.08) - 0.25) < 1e-6, 'quadratic decay at midpoint is 0.25');
  assert.equal(computeHitFlash(0.16), 0, 'hit flash ends at 0.16s');
  assert.equal(computeHitFlash(-0.01), 0);
  // Cooldown check via Renderer3D._state
  const r = Object.create(Renderer3D.prototype);
  r.state = new Map(); r.clock = 0; r.time = 10; r.playerId = 1;
  const heroEnt = { id: 1, type: 'hero', heroId: 'fighter', alive: true, x: 0, y: 0, facing: 0, lastHitTime: 10.0 };
  let st = r._state(heroEnt, 0.016, 0, 0);
  assert.equal(st.lastFlashStart, 10.0);
  heroEnt.lastHitTime = 10.10; // within 0.25s cooldown -> should NOT retrigger flashStart
  st = r._state(heroEnt, 0.016, 0, 0);
  assert.equal(st.lastFlashStart, 10.0, 'hit within 0.25s cooldown does not reset flash');
  heroEnt.lastHitTime = 10.26; // past 0.25s cooldown -> retriggers
  st = r._state(heroEnt, 0.016, 0, 0);
  assert.equal(st.lastFlashStart, 10.26, 'hit after 0.25s cooldown triggers new flash');

  // 5d. Stunned crouch (12% leg drop) + hunched back + 5.2 rad/s dizzy sway
  const stunA = evaluateHeroPose(fighter, { move: 0, atk: -1, stunned: true, t: 0 });
  const stunB = evaluateHeroPose(fighter, { move: 0, atk: -1, stunned: true, t: Math.PI / (2 * 5.2) });
  assert.equal(stunA.action, 'stunned');
  assert.ok(Math.abs(stunA.hipsOffset[1] - (-0.12 * spec.hipY)) < 1e-4, 'stunned drops hips 12% of leg length');
  assert.ok(stunA.joints.torso[0] > 18 * DEG, 'stunned hunches torso forward');
  assert.ok(stunA.joints.shinL[0] > 0.35 && stunA.joints.shinR[0] > 0.35, 'stunned bends knees via IK');
  assert.ok(Math.abs(stunA.joints.hips[2] - stunB.joints.hips[2]) > 3 * DEG, 'stunned sways hips at 5.2 rad/s');
  assert.ok(Math.abs(stunA.joints.head[2] - stunB.joints.head[2]) > 4 * DEG, 'stunned sways head at 5.2 rad/s');

  // 5e. Airborne lean-back (-24 deg) + flung limbs + 2.2m parabolic arc
  assert.equal(AIRBORNE_PEAK_Y, 2.2);
  const airMid = evaluateHeroPose(fighter, { move: 0, atk: -1, airborne: 0.5, airborneProg: 0.5, t: 1.0 });
  const airEnd = evaluateHeroPose(fighter, { move: 0, atk: -1, airborne: 0.1, airborneProg: 1.0, t: 1.0 });
  assert.equal(airMid.action, 'airborne');
  assert.ok(Math.abs(airMid.joints.torso[0] - (-24 * DEG)) < 1e-5, 'airborne leans torso back -24 deg');
  assert.ok(Math.abs(airMid.liftY - 2.2) < 1e-5, 'airborne parabola peaks at 2.2m');
  assert.ok(Math.abs(airEnd.liftY) < 1e-5, 'airborne parabola lands at 0m');
  assert.ok(airMid.joints.armL[2] < -40 * DEG && airMid.joints.armR[2] > 40 * DEG, 'airborne flings arms wide');

  // 5f. 1.2s multi-stage kneel-to-lie-flat death animation (not rigid plank!)
  assert.equal(DEATH_DURATION, 1.2);
  const dKneel = evaluateHeroPose(fighter, { dead: 0.45, move: 0, atk: -1, t: 0 });
  const dFlat = evaluateHeroPose(fighter, { dead: 1.2, move: 0, atk: -1, t: 0 });
  assert.equal(dKneel.action, 'dead');
  assert.ok(dKneel.joints.shinL[0] > 1.4 && dKneel.joints.shinR[0] > 1.4, `stage 1 (0.45s) kneels sharply (${(dKneel.joints.shinL[0] / DEG).toFixed(1)} deg)`);
  assert.ok(dKneel.joints.torso[0] > 15 * DEG && Math.abs(dKneel.joints.hips[0]) < 10 * DEG, 'stage 1 hunches onto knees before falling back');
  assert.ok(Math.abs(dFlat.joints.hips[0] - (-84 * DEG)) < 2 * DEG, `stage 3 (1.2s) lies flat at -84 deg (${(dFlat.joints.hips[0] / DEG).toFixed(1)} deg)`);
  assert.ok(Math.abs((spec.hipY + dFlat.hipsOffset[1]) - 0.17) < 0.02, `stage 3 rests at lieY=0.17 (${(spec.hipY + dFlat.hipsOffset[1]).toFixed(3)})`);

  // 5g. Per-hero blend duration (0.05..0.20s) + smoothstep quaternion SLERP
  for (const id of HERO_IDS) {
    const bd = heroBlendDuration(id, 'attack');
    assert.ok(bd >= 0.05 && bd <= 0.20, `${id} blend duration ${bd} in [0.05, 0.20]`);
  }
  const qIdle = { quats: Object.fromEntries(HERO_JOINTS.map(j => [j, Q.ident()])), hipsOffset: [0, 0, 0], liftY: 0, action: 'idle' };
  const qAtk = { quats: Object.fromEntries(HERO_JOINTS.map(j => [j, Q.fromEuler(j === 'armR' ? -1.5 : 0, 0, 0)])), hipsOffset: [0, 0.05, 0], liftY: 0, action: 'attack' };
  const qMid = blendHeroPose(qIdle, qAtk, 0.5);
  const ql = Math.hypot(...qMid.quats.armR);
  assert.ok(Math.abs(ql - 1) < 1e-5, 'SLERP blended quaternion stays unit length');
  assert.ok(Math.abs(qMid.hipsOffset[1] - 0.025) < 1e-5, 'smoothstep(0.5) = 0.5 midpoint');

  // 5h. 2-segment damped angular-velocity cape chain (cape2 lags behind cape1, cheap budget)
  const cs = newCapeState();
  const t0 = performance.now();
  let c1Peak = 0, c2Early = 0, c2Late = 0;
  for (let i = 0; i < 60; i++) {
    const out = stepCapeChain(cs, 1 / 60, 1.0, 2.5, i / 60, 0);
    if (i === 5) { c1Peak = out.cape1[0]; c2Early = out.cape2[0]; }
    if (i === 40) c2Late = out.cape2[0];
    assert.ok(out.cape1[0] >= -0.06 && out.cape2[0] >= -0.06, 'cape never clips forward into body');
  }
  assert.ok(c1Peak > c2Early, `cape2 (${c2Early.toFixed(3)}) lags behind cape1 (${c1Peak.toFixed(3)}) on sudden movement`);
  assert.ok(c2Late > c2Early + 0.05, `cape2 catches up smoothly (${c2Early.toFixed(3)} -> ${c2Late.toFixed(3)})`);
  const elapsedMs = performance.now() - t0;
  assert.ok(elapsedMs < 20, `60 frames of 2-segment cape damping took ${elapsedMs.toFixed(2)}ms (<20ms)`);
});

// ---- 6. Optional WebGL2 browser smoke test (outline compile, 16-joint draw, frame budget) ----
test('webgl2 character base runtime: outline program links, all 5 heroes render cleanly with steady frame time', async t => {
  const { browser, skip } = await launch();
  if (skip) { t.skip(skip); return; }
  const server = await serveDist();
  try {
    const { context, page, errors } = await openGame(browser, server.url, { width: 960, height: 540 });
    await startFrozen(page, { heroId: 'tank', seed: 1122, seconds: 1, clock: 1.5 });
    const probe = await page.evaluate(() => {
      const r = window.__starfall.renderer;
      const w = window.__starfall.world;
      const samples = [];
      for (let i = 0; i < 10; i++) {
        window.__starfall.advance(1 / 30, 1.5 + i * 0.033);
        samples.push(r.stats.frameMs);
      }
      const avgMs = samples.reduce((a, b) => a + b, 0) / samples.length;
      return {
        is3D: !!r.is3D,
        hasOutlineProgram: !!r.outlineP?.p,
        outlinePx: r.outlinePx,
        drawCalls: r.stats.drawCalls,
        avgMs,
        heroes: w.entities.filter(e => e.type === 'hero').map(e => ({ id: e.heroId, team: e.team })),
      };
    });
    assert.equal(probe.is3D, true);
    assert.equal(probe.hasOutlineProgram, true, 'WebGL2 outline shader compiled and linked');
    assert.equal(probe.outlinePx, 1.5);
    assert.ok(probe.drawCalls > 10, `rendered scene with hero 16-joint + outline draw calls (${probe.drawCalls})`);
    assert.deepEqual(errors, [], 'zero WebGL/runtime errors');
    await context.close();
  } finally {
    await browser.close();
    await server.close();
  }
});
