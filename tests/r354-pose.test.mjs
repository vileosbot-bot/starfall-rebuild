import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import { World } from '../dist/sim.js';
import { M } from '../dist/glkit.js';

// Count actual solver calls in both versions; no time/mesh substitution.
const probe = Symbol.for('r354 cloth solve count');
globalThis[probe] = 0;
const hook = registerHooks({ load(url, context, next) {
  const result = next(url, context);
  if (!url.endsWith('/dist/cloth3d.js')) return result;
  const original = Buffer.from(result.source).toString();
  const needle = '  const rest = state.rest ??=';
  assert.ok(original.includes(needle), 'instrument the actual solveCloth body');
  return { ...result, source: original.replace(needle, "  globalThis[Symbol.for('r354 cloth solve count')]++;\n" + needle) };
} });
const { Renderer3D } = await import('../dist/render3d.js');
const { HERO_BUILDERS } = await import('../dist/models3d.js');
hook.deregister();

const DT = 1 / 60;
const CUES = { tank: .55, fighter: .55, assassin: .55,
  mage: .4 + (.38 - .30) * .6 / .7, marksman: .4 + (.35 - .30) * .6 / .7 };

function match(heroId) {
  const w = new World({ heroId, noSpawns: true, noBots: true, seed: 1122 }), p = w.player;
  const e = w.entities.find(x => x.type === 'hero' && x.team !== p.team);
  p.x = p.y = e.y = 0; e.x = 1.6; e.visibleTo[p.team] = true; w._buildGrid();
  return { w, p, e };
}
const renderer = () => Object.assign(Object.create(Renderer3D.prototype), {
  state: new Map(), time: 0, _renderPos: e => e,
});
function frame(r, w, units, T, quality = 'high') {
  r.time = w.time;
  const admitted = new Set(units.map(e => e.id));
  // Same culled-state flag emitted by the renderer's visibility/frustum stage.
  for (const [id, st] of r.state) if (!admitted.has(id)) st.poseCulled = true;
  if (r._updateUnitAnimation) r._updateUnitAnimation(w, units, admitted, DT, 1, T, quality);
  else {
    // The unmodified render loop, tested before adding the new frame entry.
    r._ingestHeroSkills(w);
    for (const e of units) r._state(e, DT, e.x, e.y);
  }
}

test('r354 N1: rendered attack crosses its contact cue only on the actual release tick', t => {
  const rows = [];
  for (const [id, cue] of Object.entries(CUES)) for (const speed of [1, 2.5]) {
    const { w, p, e } = match(id), r = renderer();
    p.attackSpeed = speed;
    let release, authored, visible;
    const realRelease = w._releaseBasic.bind(w);
    w._releaseBasic = (...args) => { release = w.time; authored = args[2]; return realRelease(...args); };
    assert.ok(w._basicAttack(p, e));
    const due = p._basicWindup.at;
    for (let i = 0; i <= 26; i++) {
      r.time = w.time = i * DT;
      w._advanceBasicWindup(p);
      const st = r._state(p, i ? DT : 0);
      if (visible == null && st.atk >= cue) visible = w.time;
    }
    assert.equal(authored, due);
    assert.ok(Number.isFinite(release) && Number.isFinite(visible));
    rows.push({ id, speed, simulationMs: Math.round(release * 1000), visualMs: Math.round(visible * 1000), deltaMs: Math.round((visible - release) * 1000) });
  }
  t.diagnostic(JSON.stringify(rows));
  assert.deepEqual(rows.map(o => o.deltaMs), Array(rows.length).fill(0));
});

test('r354 N1: cancelled melee windup never reaches contact', () => {
  const { w, p, e } = match('tank'), r = renderer();
  assert.ok(w._basicAttack(p, e));
  r.time = w.time = .04;
  assert.ok(r._state(p, DT).atk >= 0);
  p.stunTimer = .5;
  r.time = w.time = .06;
  assert.equal(w._advanceBasicWindup(p), false);
  assert.equal(p.attackTimer, 0);
  assert.equal(r._state(p, DT).atk, -1);
});

test('r354 N1: a 30 Hz catch-up burst preserves confirmed release and skips cancellation', () => {
  for (const cancel of [false, true]) {
    const { w, p, e } = match('marksman'), r = renderer();
    Object.assign(r, { prevPos: new Map(), fxWorld: w });
    r._state(p, DT);
    p.attackSpeed = 2.5;
    r.snapshot(w);
    assert.ok(w._basicAttack(p, e));
    // Replay the real frame-loop order: snapshot -> simulation update, 5x.
    for (let i = 1; i <= 5; i++) {
      r.snapshot(w);
      if (cancel && i === 2) p.stunTimer = .7;
      w.time = i / 30;
      if (p.attackFlash > 0) p.attackFlash = Math.max(0, p.attackFlash - 1/30);
      w._advanceBasicWindup(p);
    }
    assert.equal(!!p._basicWindup, false);
    assert.equal(w.effects.some(fx => fx.kind === 'projectile'), !cancel);
    r.time = w.time;
    const st = r._state(p, DT);
    if (cancel) assert.equal(st.atk, -1);
    else assert.ok(st.atk >= CUES.marksman, 'released between draws');
    const n = st.atkCount;
    r._state(p, DT);
    assert.equal(st.atkCount, n, 'same snapshot cannot restart the pose');
  }
});

test('r354 N2: first visible caster poses; fogged and culled effects are consumed, never replayed', () => {
  const { w, p, e } = match('fighter'), r = renderer();
  const cast = (actor, slot) => w._effect('cast', actor, { slot, heroId: actor.heroId, unitId: actor.id });
  // A never-before-rendered friendly with a valid effect poses immediately.
  cast(p, 0);
  frame(r, w, [p, e], 1);
  assert.equal(r.state.get(p.id).skill, 's1');
  assert.equal(r.state.get(e.id).skill, null);
  const red = r.state.get(e.id);
  // A previously-known enemy cannot receive a hidden cast pose. E is also
  // omitted in the actual frame list when culled by the camera.
  e.visibleTo[p.team] = false;
  e.invisibleTimer = .5;
  cast(e, 0);
  frame(r, w, [p], 2);
  assert.equal(red.skill, null);
  e.visibleTo[p.team] = true;
  e.invisibleTimer = 0;
  frame(r, w, [p, e], 3);
  assert.equal(red.skill, null);
  cast(e, 1);
  frame(r, w, [p, e], 4);
  assert.equal(red.skill, 's2');
  // Keep the still-live casting effect in the collection as the actor
  // crosses the frustum twice. Its pre-cull pose must not be reapplied.
  frame(r, w, [p], 5);
  frame(r, w, [p, e], 6);
  assert.equal(red.skill, null);
});

for (const heroId of ['tank', 'fighter']) test('r354 N3: ' + heroId + ' shares one solve per rig across all passes', t => {
  const { w, p } = match(heroId), r = renderer();
  const model = HERO_BUILDERS[p.heroId]('blue');
  model.meshes = model.groups;
  model.extraMeshes = model.extras;
  const paletteUploads = [], plume = [];
  Object.assign(r, {
    vfx: { visualPos: () => null, spinAuras: new Map() },
    _jointMats: Object.fromEntries(model.joints.map(j => [j, M.ident()])),
    _draw(mesh, mat) { if (heroId === 'fighter' && mesh === model.extraMeshes.plume0) plume.push(Array.from(mat)); },
    _meshMaterial() {}, _hero: () => model,
    gl: { uniform1i() {}, uniformMatrix4fv(key, _, data) {
      if (key === 'cloth') paletteUploads.push(Array.from(data));
    } },
    shadowP: { u: { 'uCloth[0]': 'cloth' } }, meshP: { u: { 'uCloth[0]': 'cloth' } },
  });
  for (const key of ['rootMatrix', 'partMatrix', '_rotBuf', '_localBuf', '_offBuf', '_heroRootBuf']) r[key] = M.ident();
  const rigCount = 1 + model.cloth.rigs.length + (heroId === 'fighter' ? 2 : 0);
  const rows = [];
  for (const T of [1, 1 + DT]) {
    frame(r, w, [p], T);
    const state = r.state.get(p.id), oldCape = state.cape;
    const prior = globalThis[probe]; paletteUploads.length = 0; plume.length = 0;
    r._shadowPass = true;
    r._unit(p, state, p, T, null, 0, 'high', null, true);
    const shadow = globalThis[probe] - prior;
    r._shadowPass = false;
    r._unit(p, state, p, T, null, 0, 'high', { alpha: .2, rgb: [1, 1, 1], dt: DT });
    const xray = globalThis[probe] - prior - shadow;
    assert.equal(state.cape, oldCape, 'prepasses do not commit the cloth state');
    assert.equal(r.attachPoints?.has(p.id) ?? false, T !== 1, 'prepasses do not publish attach points');
    r._unit(p, state, p, T, null, DT);
    const opaque = globalThis[probe] - prior - shadow - xray;
    rows.push({ shadow, xray, opaque, samples: paletteUploads.length,
      samePalettes: paletteUploads.every(p => p.every((v, j) => v === paletteUploads[0][j])) });
    assert.equal(r.attachPoints.has(p.id), true);
    if (heroId === 'fighter') {
      assert.equal(plume.length, 3, 'plume remains submitted to all three passes');
      rows.at(-1).samePlume = plume.every(m => m.every((v, i) => v === plume[0][i]));
    }
  }
  t.diagnostic(JSON.stringify({ rigCount, rows }));
  assert.deepEqual(rows, [1, 2].map(() => ({ shadow: rigCount, xray: 0, opaque: 0, samples: 3, samePalettes: true, ...(heroId === 'fighter' ? { samePlume: true } : {}) })));
  // Spawn pose is still visible but ineligible for the X-ray pass. This
  // ordinary path keeps its previous shadow palette and no scratch clone.
  const state = r.state.get(p.id), liveCape = state.cape;
  state.spawnT = .5;
  const ordinaryT = 1 + DT * 2;
  frame(r, w, [p], ordinaryT);
  assert.equal(state.heroFrame, null);
  const before = globalThis[probe];
  r._shadowPass = true;
  r._unit(p, state, p, ordinaryT, null, 0, 'high', null, true);
  assert.equal(globalThis[probe], before);
  r._shadowPass = false;
  r._unit(p, state, p, ordinaryT, null, DT);
  assert.equal(globalThis[probe] - before, rigCount);
  assert.strictEqual(state.cape, liveCape);

});
