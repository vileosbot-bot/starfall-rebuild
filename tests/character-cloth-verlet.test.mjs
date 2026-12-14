import test from 'node:test';
import assert from 'node:assert/strict';
import { M } from '../dist/glkit.js';
import { CAPES, clothRig, clothSpheres, solveCloth, plumeRig, tasselRig } from '../dist/cloth3d.js';
import { HERO_BUILDERS } from '../dist/models3d.js';
import { MAP } from '../dist/sim.js';
import { Renderer3D, computeHitPoseAmp, groundY } from '../dist/render3d.js';

const delta = (a,b) => a.slice(0,3).map((v,k) => v-b[k]);
const length = v => Math.hypot(...v);
const distance = (a,b) => length(delta(a,b));
const dot = (a,b) => a.reduce((sum,v,k) => sum+v*b[k],0);
const dt = 1/60;

function verify(state, rig, spheres, label, floor = -Infinity) {
  const {p, rest, matrices} = state;
  for (let i=1;i<p.length;i++) {
    const segment = delta(p[i],p[i-1]), bind = delta(rest[i],rest[i-1]);
    assert.ok(Math.abs(length(segment)-length(bind)) < 1e-6, label+' segment length');
    assert.ok(p[i][1] >= Math.min(floor,p[i-1][1]+length(bind))-1e-6, label+' floor');
    const groundContact = p[i][1] <= floor+1e-6;
    const cosine = segment.reduce((sum,v,k) => sum+v*bind[k],0)/(length(segment)*length(bind));
    assert.ok(groundContact || cosine >= rig.cone-1e-6, label+' cone');
    if (i>1) {
      const parent = matrices[i-2];
      const prevAxis = delta(M.project(parent,...rig.points[i]), M.project(parent,...rig.points[i-1]));
      const localCos = segment.reduce((sum,v,k) => sum+v*prevAxis[k],0)/(length(segment)*length(prevAxis));
      assert.ok(groundContact || localCos >= rig.cone-1e-5, label+' joint cone '+localCos+' < '+rig.cone);
    }
    for (const s of spheres) {
      const clearance = distance(p[i],s)-s[3];
      assert.ok(clearance >= -1e-5, label+' collision '+clearance);
      const fromRoot = delta(s,p[i-1]);
      if (length(fromRoot) >= s[3]-1e-5) {
        const u = Math.max(0,Math.min(1,dot(fromRoot,segment)/dot(segment,segment)));
        const gap = length(fromRoot.map((v,k) => v-u*segment[k]))-s[3];
        assert.ok(gap >= -1e-5, label+' link '+i+' collision '+gap+' root '+(length(fromRoot)-s[3])+' sphere '+s);
      }
    }
    const m = matrices[i-1];
    assert.ok(distance(M.project(m,...rig.points[i]),p[i]) < 1e-5, label+' rendered tip');
    assert.ok(distance(M.project(m,...rig.points[i-1]),p[i-1]) < 1e-5, label+' rendered root');
  }
}

test('contact pushes the free node clear while preserving length and cone', () => {
  const rig = clothRig([[0,0,0],[0,-1,0]],5,.9,8,70,0);
  const sphere = [0,-1,.05,.25], state = {};
  solveCloth(state,rig,M.ident(),dt,0,0,0,0,[sphere]);
  verify(state,rig,[sphere],'forced contact');
  assert.ok(state.p[1][2] <= -.19);
});

test('contact deflects a link even if both endpoints would clear the body', () => {
  const rig = clothRig([[0,0,0],[0,-1,0]],5,.9,8,70,0);
  const sphere = [0,-.5,.05,.2], state = {};
  solveCloth(state,rig,M.ident(),dt,0,0,0,0,[sphere]);
  verify(state,rig,[sphere],'mid-link contact');
  assert.ok(state.p[1][2] < -.25);
});

// Capture the actual draw's FK matrices, primary cape joints and accessory
// skinning palette, including skill spins/flip and both passes' shared inputs.
for (const [id,build] of Object.entries(HERO_BUILDERS)) test(id+' posed cloth through idle/run/turn/all skills', () => {
  const model = build(), r = Object.create(Renderer3D.prototype);
  model.meshes = model.groups;
  model.extraMeshes = model.extras;
  r._jointMats = Object.fromEntries(model.joints.map(j=>[j,M.ident()]));
  for (const k of ['_rotBuf','_localBuf','_offBuf','_heroRootBuf']) r[k] = M.ident();
  r._draw = () => {};
  const rigs = [CAPES[id], ...model.cloth.rigs];
  if (id === 'fighter') rigs.push(plumeRig,tasselRig);
  const particles = rigs.reduce((n,rig)=>n+rig.points.length,0);
  assert.equal(particles,{tank:17,fighter:23,mage:16,assassin:17,marksman:14}[id]);
  assert.equal(rigs.length, {tank:5,fighter:6,mage:4,assassin:5,marksman:4}[id]);
  const cloth = {}, scale = model.worldScale;
  const blendState = {blendT:1,blendDur:.12};
  const lastTip = [];
  let x=0, yaw=0, clearance=Infinity;
  for (const [stage,action] of ['idle','run','turn','s1','s2','ult'].entries()) {
    const frames = action === 'ult' ? 180 : 60;
    for (let i=0;i<frames;i++) {
      const move = action==='run' || action==='turn' ? 1 : 0;
      x += move*dt*6;
      if (action==='turn') yaw += Math.PI*dt;
      const t = stage + i*dt;
      const progress = i/(frames-1);
      const lift = id === 'tank' && action === 'ult' ? 4*4.2*progress*(1-progress) : 0;
      const root = M.chain(M.translate(x,lift,0),M.rotY(yaw),M.scale(scale));
      blendState.blendT = Math.min(1,blendState.blendT + dt/blendState.blendDur);
      r._drawHero16(model,root,{cloth,blendState,clothDt:dt,t,move,atk:-1,walk:t*8,stride:t*8,
        skill:stage>=3?action:null,skillProg:progress,spinAge:i*dt});
      for (const [j,rig] of rigs.entries()) {
        const tag = [id,action,i,j].join('/');
        const tip = delta(cloth[j].p.at(-1),cloth[j].p[0]);
        if (action === 'idle' && lastTip[j]) assert.ok(distance(tip,lastTip[j]) < .035*scale,tag+' idle tip jumped');
        lastTip[j] = tip;
        verify(cloth[j],rig,clothSpheres(rig,r._jointMats,scale),tag,0);
        // Measure against the original body, independent of the solver padding.
        for (const [n,s] of cloth[j].spheres.entries()) {
          for (let k=1;k<cloth[j].p.length;k++) {
            clearance = Math.min(clearance,distance(cloth[j].p[k],s)/scale-rig.spheres[n][4]);
          }
        }
        if (j===0) for(let k=0;k<3;k++) assert.deepEqual(r._jointMats['cape'+k],cloth[j].matrices[k]);
      }
    }
  }
  // Compare identical idle animation and wind with and without the hit overlay.
  const control = {}, struck = {};
  let peak = 0, tail = 0;
  for (let i=-60;i<120;i++) {
    for (const sample of [control,struck]) {
      r._drawHero16(model,M.scale(scale),{cloth:sample,clothDt:dt,t:10+i*dt,
        move:0,atk:-1,walk:0,stride:0,hitAmp:sample===struck ? computeHitPoseAmp(i*dt) : 0});
    }
    for (const [j,rig] of rigs.entries()) {
      const state = struck[j];
      verify(state,rig,clothSpheres(rig,r._jointMats,scale),id+' hit '+i+'/'+j);
      const offset = distance(delta(state.p.at(-1),state.p[0]),
        delta(control[j].p.at(-1),control[j].p[0]))/scale;
      if (j===0) peak = Math.max(peak,offset);
      if (i>=90) tail = Math.max(tail,offset);
    }
  }
  assert.ok(peak>.05 && peak<.18,id+' hit response '+peak);
  assert.ok(tail<.01,id+' hit recovery '+tail);
  assert.ok(clearance>=.005-1e-5,id+' body clearance '+clearance);
  // Fix the last pose and turn off the wind to isolate numerical settling.
  for (const [i,rig] of rigs.entries()) {
    const state = {}, frame = M.ident();
    for (let k=0;k<360;k++) solveCloth(state,rig,frame,dt,k*dt,.3,k<18?1:0,0,[]);
    assert.ok(distance(state.prev.at(-1),state.p.at(-1)) < 1e-6, id+' settled chain '+i);
  }
});

test('dual-frequency wind drives lateral motion and long gaps reseed the chain', () => {
  const rig = CAPES.assassin, windy = {}, still = {}, frame = M.ident();
  for (let i=0;i<180;i++) for (const [state,amplitude] of [[windy,1],[still,0]]) {
    solveCloth(state,rig,frame,dt,dt*i,.3,0,amplitude,[]);
  }
  assert.ok(windy.p.at(-1)[0]-still.p.at(-1)[0] > .01);
  frame[12] = 30;
  solveCloth(windy,rig,frame,.25,4,0,0,1,[]);
  verify(windy,rig,[],'teleport');
  assert.ok(Math.abs(windy.p.at(-1)[0]-30)<.2);
});

// Sample at common 30 Hz instants. A fixed mount separates the movement
// force and its release from changes in animation sampling.
function response(rig, fps) {
  const frame = M.ident(), state = {}, samples = [];
  const spheres = clothSpheres(rig,{hips:frame,torso:frame},1);
  for (let i=1;i<=fps*5;i++) {
    const t = i/fps;
    solveCloth(state,rig,frame,1/fps,t,0,t>1 && t<=2 ? 1 : 0,0,spheres);
    if (i%(fps/30)===0) samples.push([...state.p.at(-1)]);
  }
  return samples;
}

test('cape movement and recovery across frame rates', () => {
  for (const [id,rig] of Object.entries(CAPES)) {
    const ref = response(rig,60);
    const errors = [30,120].map(fps => {
      const samples = response(rig,fps);
      return Math.max(...samples.map((p,i)=>distance(p,ref[i])));
    });
    const travel = distance(ref[59],ref.at(-1));
    const residual = distance(ref[89],ref.at(-1));
    assert.ok(errors[0]<.05 && errors[1]<.025,id+' frame-rate errors '+errors);
    assert.ok(travel>.06 && travel<.18,id+' movement '+travel);
    assert.ok(residual<.016,id+' recovery '+residual);
  }
});

test('the hem eases into running and releases gradually when the hero stops', () => {
  const frame = M.ident(), rig = CAPES.assassin;
  const immediate = { ...rig, tipCarry: undefined };
  const easedState = {}, immediateState = {};
  const step = (move, frames) => {
    for (let i=0;i<frames;i++) {
      solveCloth(easedState,rig,frame,dt,0,0,move,0,[]);
      solveCloth(immediateState,immediate,frame,dt,0,0,move,0,[]);
    }
  };
  const hem = state => state.p.at(-1);
  step(0,180);
  const rest = [...hem(easedState)];
  step(1,1);
  assert.ok(distance(hem(easedState),rest) < distance(hem(immediateState),rest)*.6);
  step(1,179);
  const running = [...hem(easedState)];
  assert.ok(distance(running,hem(immediateState)) < .001);
  step(0,1);
  assert.ok(distance(hem(easedState),running) < distance(hem(immediateState),running)*.6);
  step(0,179);
  assert.ok(distance(hem(easedState),rest) < .001);
});

test('hero cloth profiles produce distinct wind excursions and velocity retention', t => {
  const order = ['tank', 'marksman', 'mage', 'fighter', 'assassin'];
  const frame = M.ident();
  const excursion = {};
  for (const id of order) {
    const rig = CAPES[id];
    const spheres = clothSpheres(rig, { hips:frame, torso:frame }, 1);
    const still = {}, windy = {};
    excursion[id] = 0;
    for (let i=0; i<240; i++) {
      solveCloth(still, rig, frame, dt, dt*i, .3, 0, 0, spheres);
      solveCloth(windy, rig, frame, dt, dt*i, .3, 0, 1, spheres);
      if (i>=60) excursion[id] = Math.max(excursion[id], distance(still.p.at(-1),windy.p.at(-1)));
    }
  }
  t.diagnostic(JSON.stringify(excursion));
  const retention = id => CAPES[id].drag * Math.exp(-CAPES[id].stiffness/60);
  for (let i=1; i<order.length; i++) {
    const previous = order[i-1], current = order[i];
    assert.ok(retention(previous) < retention(current), current+' velocity retention');
    assert.ok(excursion[current] - excursion[previous] > .005, current+' wind excursion');
  }
  assert.equal(excursion.tank, 0);
});

test('settled capes stay still through frame pacing changes with body contact enabled', () => {
  const frame = M.ident();
  for (const [id,rig] of Object.entries(CAPES)) {
    const spheres = clothSpheres(rig,{hips:frame,torso:frame},1);
    const state = {};
    for (let i=0;i<480;i++) solveCloth(state,rig,frame,dt,i*dt,0,0,0,spheres);
    const settled = state.p.map(p=>[...p]);
    let drift = 0;
    for (let i=0;i<120;i++) {
      const h = [1/30,1/120,dt,0][i%4];
      solveCloth(state,rig,frame,h,8,0,0,0,spheres);
      verify(state,rig,spheres,id+' frame pacing');
      for (const [j,p] of state.p.entries()) drift = Math.max(drift,distance(p,settled[j]));
    }
    assert.ok(drift<1e-6,id+' idle drift '+drift);
  }
});

test('equal gait blends produce stronger cape and skirt motion at higher travel speeds', () => {
  for (const [id,rig] of Object.entries(CAPES)) {
    const samples = [0,3,7].map(speed => {
      const frame = M.ident(), state = {};
      let lateralMin = Infinity, lateralMax = -Infinity, trailing = 0;
      for (let i=0;i<240;i++) {
        frame[14] = speed*i*dt;
        const spheres = clothSpheres(rig,{hips:frame,torso:frame},1);
        solveCloth(state,rig,frame,dt,i*dt,0,1,0,spheres);
        if (i>=120) {
          verify(state,rig,spheres,id+' moving at '+speed);
          const tip = delta(state.p.at(-1),state.p[0]);
          lateralMin = Math.min(lateralMin,tip[0]);
          lateralMax = Math.max(lateralMax,tip[0]);
          trailing += tip[2]/120;
        }
      }
      // A long-gap relocation does not launch the hem at the speed of a teleport.
      frame[14] += 40;
      const spheres = clothSpheres(rig,{hips:frame,torso:frame},1);
      solveCloth(state,rig,frame,.25,4.25,0,1,0,spheres);
      const fresh = {};
      solveCloth(fresh,rig,frame,.25,4.25,0,1,0,spheres);
      assert.deepEqual(state.p,fresh.p,id+' reset');
      return { trailing, sway: lateralMax-lateralMin };
    });
    assert.ok(samples[0].trailing-samples[1].trailing>.01,id+' normal travel '+JSON.stringify(samples));
    assert.ok(samples[1].trailing-samples[2].trailing>.015,id+' faster travel '+JSON.stringify(samples));
    assert.ok(samples[2].sway-samples[1].sway>.005,id+' faster sway '+JSON.stringify(samples));
  }
});

test('the extra travel response settles after stopping and resets on a same-frame teleport', () => {
  const rig = CAPES.mage, frame = M.ident(), moving = {}, stationary = {};
  for (let i=0;i<=120;i++) {
    frame[14] = 6*i*dt;
    solveCloth(moving,rig,frame,dt,i*dt,0,1,0,[]);
  }
  const tip = state => delta(state.p.at(-1),state.p[0]);
  solveCloth(stationary,rig,frame,dt,2,0,0,0,[]);
  assert.ok(tip(stationary)[2]-tip(moving)[2]>.05);
  for (let i=1;i<=120;i++) {
    for (const state of [moving,stationary]) solveCloth(state,rig,frame,dt,2+i*dt,0,0,0,[]);
  }
  const residual = distance(tip(moving),tip(stationary));
  assert.ok(residual<.003, `stop residual ${residual}`);

  for (let i=1;i<=90;i++) {
    frame[14] = 12+6*i*dt;
    solveCloth(moving,rig,frame,dt,4+i*dt,0,1,0,[]);
  }
  M.rotX(.8,frame);
  frame[12] = 25;
  const fresh = {};
  for (let i=1; i<=2; i++) {
    for (const state of [moving,fresh]) solveCloth(state,rig,frame,dt,5.5+i*dt,0,1,0,[]);
    assert.deepEqual(moving.p,fresh.p);
  }
});

test('rapid skeletal recoil and collapse increase main-cloth lag and settle afterward', t => {
  for (const [id, build] of Object.entries(HERO_BUILDERS)) {
    const model = build(), rig = CAPES[id], scale = model.worldScale;
    const fixedCarryRig = { ...rig, travelSway: false };
    const r = Object.create(Renderer3D.prototype);
    model.meshes = model.groups;
    model.extraMeshes = model.extras;
    r._jointMats = Object.fromEntries(model.joints.map(j => [j,M.ident()]));
    for (const key of ['_rotBuf','_localBuf','_offBuf','_heroRootBuf']) r[key] = M.ident();
    r._draw = () => {};
    // Hold the fall above the floor to measure the tilt response in isolation.
    const root = M.chain(M.translate(0,3,0),M.scale(scale));
    const peaks = {};
    for (const action of ['hit','dead']) {
      const cloth = {}, fixedCarry = {};
      const blendState = { blendT:1, blendDur:.12 };
      let peak = 0, tail = 0;
      for (let i=-60; i<=165; i++) {
        const age = i*dt, time = 2+age;
        const hitAmp = action === 'hit' ? computeHitPoseAmp(age) : 0;
        const dead = action === 'dead' && i>=0 ? age+dt : 0;
        blendState.blendT = Math.min(1,blendState.blendT + dt/blendState.blendDur);
        r._drawHero16(model,root,{ cloth, blendState, clothDt:dt, t:time, move:0, atk:-1, hitAmp, dead });
        const { hips, torso } = r._jointMats;
        const anchor = id === 'tank' ? hips : torso;
        const spheres = clothSpheres(rig,r._jointMats,scale);
        solveCloth(fixedCarry,fixedCarryRig,anchor,dt,time,0,0,1,spheres);
        verify(cloth[0],rig,spheres,`${id}/${action}/${i}`);
        const extra = distance(cloth[0].p.at(-1),fixedCarry.p.at(-1))/scale;
        if (i<0) assert.ok(extra<1e-6, id+' idle');
        else peak = Math.max(peak,extra);
        if (i>=150) tail = Math.max(tail,extra);
      }
      peaks[action] = { peak, tail };
      assert.ok(peak>.008, `${id} ${action} lag ${peak}`);
      assert.ok(tail<.015 && tail<peak*.15, `${id} ${action} recovery ${tail}`);
    }
    t.diagnostic(id+' '+JSON.stringify(peaks));
  }
});


test('ground and body contact share the length constraint on flat ground and on a spawn dais', () => {
  const rig = { ...clothRig([[0,.35,0],[0,-.65,0]],5,.9,8,85,0), ground:true };
  const {x:blueX,y:blueY} = MAP.fountains.blue;
  for (const { x, y } of [{x:0,y:0}, MAP.fountains.blue, {x:blueX+5.85,y:blueY}]) {
    const floor = groundY(Math.fround(x),Math.fround(y));
    const frame = M.translate(x,floor,y);
    const sphere = [x,floor+.12,y-.89,.25], state = {};
    for (let i=0;i<90;i++) {
      solveCloth(state,rig,frame,dt,i*dt,0,0,0,[sphere]);
      verify(state,rig,[sphere],`floor ${floor}/${i}`,floor);
      if (i === 0 || i === 89) {
        assert.ok(Math.abs(state.p[1][1]-floor) < 1e-6, `floor ${floor}/${i}: ${state.p[1][1]}`);
        assert.equal(state.prev[1][1],state.p[1][1]);
      }
      if (i === 0) {
        const segment = delta(state.p[1],state.p[0]);
        const fromRoot = delta(sphere,state.p[0]);
        const u = Math.max(0,Math.min(1,dot(fromRoot,segment)/dot(segment,segment)));
        const gap = length(fromRoot.map((v,k) => v-u*segment[k]))-sphere[3];
        assert.ok(u > 0 && u < 1, `floor ${floor}/${i}: contact should lie inside the link`);
        assert.ok(Math.abs(gap) < 1e-6, `floor ${floor}/${i}: link should be tangent, got ${gap}`);
        assert.ok(distance(state.p[1],sphere) > sphere[3]+1e-3,
          `floor ${floor}/${i}: endpoint should continue beyond tangent contact`);
      }
    }
    const lowSphere = [x,floor,y-.89,.25], lifted = {};
    solveCloth(lifted,rig,frame,dt,0,0,0,0,[lowSphere]);
    verify(lifted,rig,[lowSphere],`lifted over the sphere at ${floor}`,floor);
    assert.ok(lifted.p[1][1] > floor+.1);
    // A same-frame teleport above the floor resets and releases the contact.
    solveCloth(state,rig,M.translate(x,floor+3,y),0,2,0,0,0,[]);
    assert.ok(state.p[1][1] > floor+2);
  }
});

test('a pinned downward link can turn back up to the floor without corrupting its matrix', () => {
  const rig = { ...clothRig([[0,0,0],[0,-1,0]],5,.9,8,45,0), ground:true };
  const state = {};
  solveCloth(state,rig,M.translate(0,-1,0),0,0,0,0,0,[]);
  assert.deepEqual(state.p, [[0,-1,0],[0,0,0]]);
  assert.deepEqual(M.project(state.matrices[0],...rig.points[1]).slice(0,3),state.p[1]);
});

test('rendered capes and accessories meet the floor during the five hero death poses', () => {
  let capeContacts = 0, accessoryContacts = 0;
  for (const [id,build] of Object.entries(HERO_BUILDERS)) {
    const model = build(), renderer = Object.create(Renderer3D.prototype);
    model.meshes = model.groups;
    model.extraMeshes = model.extras;
    renderer._jointMats = Object.fromEntries(model.joints.map(joint => [joint,M.ident()]));
    for (const key of ['_rotBuf','_localBuf','_offBuf','_heroRootBuf']) renderer[key] = M.ident();
    renderer._draw = () => {};
    const rigs = [CAPES[id], ...model.cloth.rigs];
    if (id === 'fighter') rigs.push(plumeRig,tasselRig);
    const cloth = {}, blendState = { blendT:1, blendDur:.12 };
    for (let i=-12; i<=156; i++) {
      const dead = Math.max(0,i*dt);
      const fadeProgress = Math.min(1,Math.max(0,(dead-1.8)/.8));
      const sink = .45*fadeProgress**2*(3-2*fadeProgress);
      const root = M.chain(M.translate(0,-sink,0),M.scale(model.worldScale));
      blendState.blendT = Math.min(1,blendState.blendT + dt/blendState.blendDur);
      renderer._drawHero16(model,root,{cloth,blendState,clothDt:dt,t:3+i*dt,move:0,atk:-1,dead});
      for (const [chain,rig] of rigs.entries()) {
        const state = cloth[chain];
        // A buried pinned joint has one link length to reach the floor.
        // The folded pose can require relaxing a cone to make room.
        for (let j=1; j<state.p.length; j++) {
          const p = state.p[j], parent = state.p[j-1];
          const link = distance(state.rest[j],state.rest[j-1]);
          const tag = `${id}/death/${i}/${chain}/${j}`;
          assert.ok(p[1] >= Math.min(0,parent[1]+link)-1e-6,tag+' floor');
          assert.ok(Math.abs(distance(parent,p)-link) < 1e-6,tag+' length '+(distance(parent,p)-link)+' p '+p+' parent '+parent);
          assert.ok(distance(M.project(state.matrices[j-1],...rig.points[j]),p)<1e-5,tag+' rendered tip');
        }
        if (state.p.slice(1).some(([,y]) => Math.abs(y) < 1e-6)) {
          if (chain === 0) capeContacts++;
          else accessoryContacts++;
        }
      }
    }
  }
  assert.ok(capeContacts > 0);
  assert.ok(accessoryContacts > 0);
});
