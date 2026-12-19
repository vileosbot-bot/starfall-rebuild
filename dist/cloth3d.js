// Position constraints for the procedural hero rigs. Reference parameters are
// documented with character offsets from orig-ref/index.html in REPORT.md.
import { M, clamp } from './glkit.js';
import { MAP } from './sim.js';

const fountains = Object.values(MAP.fountains);

// Match render3d.groundY at the mount. A single local plane keeps the link
// constraint independent of root lift, death sink and the current pose.
function clothFloor(x, z) {
  let height = 0;
  for (const fountain of fountains) {
    const t = clamp((Math.hypot(x-fountain.x,z-fountain.y)-5.6)/.5,0,1);
    height = Math.max(height,.28*(1-t*t*(3-2*t)));
  }
  return height;
}

const sub = (a, b) => [a[0]-b[0], a[1]-b[1], a[2]-b[2]];
const dot = (a, b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const norm = a => Math.sqrt(dot(a,a));
const at = (p, d, l) => [p[0]+d[0]*l,p[1]+d[1]*l,p[2]+d[2]*l];

// Project onto a spherical cap. Body-sphere exclusion is another cap on
// the same length sphere (law of cosines), so contacts never stretch a link.
function withinCap(dir, x, y, z, limit) {
  const cosine = dir[0]*x + dir[1]*y + dir[2]*z;
  if (cosine >= limit - 1e-10) return false;
  // Double cross product keeps the tangent perpendicular when the two
  // directions are nearly parallel and subtraction would lose precision.
  const cx = y*dir[2]-z*dir[1], cy = z*dir[0]-x*dir[2], cz = x*dir[1]-y*dir[0];
  let tx = cy*z-cz*y, ty = cz*x-cx*z, tz = cx*y-cy*x;
  let length = Math.sqrt(tx*tx+ty*ty+tz*tz);
  if (length < 1e-8) {
    if (Math.abs(x) < .8) { tx = 0; ty = z; tz = -y; }
    else { tx = -z; ty = 0; tz = x; }
    length = Math.sqrt(tx*tx+ty*ty+tz*tz);
  }
  const k = Math.sqrt(Math.max(0,1-limit*limit))/length;
  dir[0] = x*limit + tx*k;
  dir[1] = y*limit + ty*k;
  dir[2] = z*limit + tz*k;
  return true;
}

// If alternating projections stop at a cone/contact corner, intersect the
// two boundary planes with the unit sphere. Only needed for sustained contact.
function finishContact(dir, caps) {
  const valid = v => caps.every(c => dot(v,c) >= c[3]-1e-7);
  if (valid(dir)) return true;
  let best = null, score = -Infinity;
  const consider = v => {
    const alignment = dot(v,dir);
    if (alignment > score && valid(v)) { best = v; score = alignment; }
  };
  for (let i=0; i<caps.length; i++) {
    const a = caps[i], v = [...dir];
    withinCap(v,...a);
    consider(v);
    for (let j=0; j<i; j++) {
      const b = caps[j], c = dot(a,b), determinant = 1-c*c;
      if (determinant < 1e-8) continue;
      const u = (a[3]-b[3]*c)/determinant, w = (b[3]-a[3]*c)/determinant;
      const center = [u*a[0]+w*b[0],u*a[1]+w*b[1],u*a[2]+w*b[2]];
      const available = 1-dot(center,center);
      if (available < -1e-8) continue;
      const normal = [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
      const k = Math.sqrt(Math.max(0,available)/determinant);
      consider(at(center,normal,k));
      consider(at(center,normal,-k));
    }
  }
  if (!best) return false;
  for (let k=0;k<3;k++) dir[k] = best[k];
  return true;
}

// Every chain uses whole-link tangent contact when the segment can reach it.
// Shorter links use endpoint clearance as the limiting contact.
function bodyCap(root, length, sphere) {
  const x = root[0]-sphere[0], y = root[1]-sphere[1], z = root[2]-sphere[2];
  const d2 = x*x+y*y+z*z;
  if (d2 < 1e-16 || d2 >= (length+sphere[3])**2) return null;
  const d = Math.sqrt(d2);
  const tangent2 = d2-sphere[3]*sphere[3];
  // A root projected to the preceding tangent may round just inside the sphere.
  const bound = tangent2 >= -1e-7*d2 && length*length >= tangent2
    ? -Math.sqrt(Math.max(0,tangent2))/d
    : (-tangent2-length*length)/(2*d*length);
  return bound > -1 ? [x/d,y/d,z/d,Math.min(1,bound)] : null;
}

export function clothRig(points, stiffness, drag, gravity, angle, wind, spheres = []) {
  return { points, stiffness, drag, gravity, angle, wind, spheres, cone: Math.cos(angle*Math.PI/180) };
}

// Copy only Verlet history into a second, actor-local solve buffer.
// Contacts, posed spheres, dir, output matrices and the skinning palette
// are fully rebuilt before use. None of these may alias the live pose.
function copyPoint(from, to = [0,0,0]) {
  to[0]=from[0]; to[1]=from[1]; to[2]=from[2];
  return to;
}

function copyChain(from, to = []) {
  to.length = from.length;
  for (let i=0; i<from.length; i++) to[i] = copyPoint(from[i], to[i]);
  return to;
}

export function copyClothHistory(live, scratch = {}) {
  for (let i=0; live[i]; i++) {
    const src = live[i], dst = scratch[i] ??= {};
    dst.rest = copyChain(src.rest, dst.rest);
    dst.p = copyChain(src.p, dst.p);
    dst.prev = copyChain(src.prev, dst.prev);
    dst.up = src.up && copyPoint(src.up, dst.up);
    dst.h = src.h;
    dst.move = src.move;
    dst.travelX = src.travelX;
    dst.travelZ = src.travelZ;
    dst.swayPhase = src.swayPhase;
  }
  return scratch;
}

// Inputs and retained positions are in world space, including posed collider
// centers. Output matrices map bind-space vertices directly to that space.
export function solveCloth(state, rig, frame, dt, time, phase, move, windScale, spheres, chainIndex = 0) {
  const rest = state.rest ??= rig.points.map(() => [0,0,0]);
  const h = clamp(dt,0,1/24);
  const scale = Math.hypot(frame[0],frame[1],frame[2]);
  const mountCarry = rig.carry ?? .65;
  const carryStep = ((rig.tipCarry ?? mountCarry)-mountCarry)/Math.max(1,rest.length-1);
  let turnCarry = 1;
  if (rig.travelSway && scale > 0 && dt > 0) {
    // Let the free points lag behind quick changes in the mount's tilt,
    // such as a hit recoil or a fall. Measure the posed up axis so yaw on
    // level ground does not add sway.
    const x = frame[4]/scale, y = frame[5]/scale, z = frame[6]/scale;
    const up = state.up ??= [x,y,z];
    const tiltSpeed = Math.hypot(x-up[0],y-up[1],z-up[2])/dt;
    turnCarry *= 1-.4*clamp((tiltSpeed-.8)/3,0,1);
    up[0] = x; up[1] = y; up[2] = z;
  }
  const [rootX,rootY,rootZ] = rig.points[0];
  const mountTravel = rest[0].map((previous,k) =>
    frame[k]*rootX + frame[4+k]*rootY + frame[8+k]*rootZ + frame[12+k] - previous);
  for (let i=0; i<rest.length; i++) {
    const [x,y,z] = rig.points[i];
    const carryWeight = mountCarry + carryStep*i;
    for (let k=0; k<3; k++) {
      const posed = frame[k]*x + frame[4+k]*y + frame[8+k]*z + frame[12+k];
      // Carry both samples equally, preserving velocity. The cape's
      // shoulders follow fast poses more closely than the free hem.
      if (i && state.p) {
        const travel = mountTravel[k];
        const shift = travel*carryWeight + (posed-rest[i][k]-travel)*carryWeight*turnCarry;
        state.p[i][k] += shift;
        state.prev[i][k] += shift;
      }
      rest[i][k] = posed;
    }
  }
  if (!state.p || norm(sub(rest[0],state.p[0])) > 2*scale || dt > .15) {
    state.p = rest.map(p => [...p]);
    state.prev = rest.map(p => [...p]);
    state.h = 0;
    state.move = move;
    state.travelX = state.travelZ = state.swayPhase = 0;
  }
  // Match the authored 60 Hz Verlet step. The old rest blend attenuated
  // velocity too. Integrate that combined retention over fractional frames,
  // scaling spring and gravity together so equilibrium is independent of h.
  const frames = 60*h;
  const free = Math.exp(-rig.stiffness/60);
  const retention = rig.drag*free;
  const decay = Math.pow(retention,frames);
  const impulse = retention === 1 ? frames : (1-decay)/(1-retention);
  const damping = state.h ? decay*h/state.h : 0;
  const attraction = (1-free)*frames*impulse;
  const forceStep = free*h*impulse/60;
  const wind = rig.wind*windScale*(.55+.45*Math.sin(2.3*time+phase+1.7*chainIndex)+.25*Math.sin(7.1*time+2*phase+chainIndex));
  if (rig.tipCarry !== undefined) {
    const lag = move > state.move ? .045 : .075;
    state.move += (move-state.move) * -Math.expm1(-h/lag);
    move = state.move;
  }
  const drift = move * 7;
  const acc = [.82*wind*scale-frame[8]*drift,-rig.gravity*scale-frame[9]*drift,-.57*wind*scale-frame[10]*drift];
  if (rig.travelSway && dt > 0) {
    // Use the posed mount's horizontal displacement, since move is a gait
    // blend. Gate on locomotion so an idle pose or a hit does not create drag.
    const dx = mountTravel[0], dz = mountTravel[2];
    const speed = state.h ? Math.hypot(dx,dz)/dt : 0;
    const weight = speed > 0 ? Math.min(1,12/speed)*clamp(move,0,1)/dt : 0;
    const blend = 1-Math.exp(-dt*10);
    state.travelX += (dx*weight-state.travelX)*blend;
    state.travelZ += (dz*weight-state.travelZ)*blend;
    const travelSpeed = Math.hypot(state.travelX,state.travelZ);
    state.swayPhase = (state.swayPhase + 2.2*travelSpeed*h) % (2*Math.PI);
    const sway = .65*travelSpeed*Math.sin(state.swayPhase+phase);
    acc[0] += -1.1*state.travelX + frame[0]*sway;
    acc[2] += -1.1*state.travelZ + frame[2]*sway;
  }
  for (let k=0;k<3;k++) state.p[0][k] = rest[0][k];
  state.matrices ??= [];
  const dir = state.dir ??= [0,0,0];
  const floor = rig.ground ? clothFloor(frame[12],frame[14]) : -Infinity;
  for (let i=1; i<rest.length; i++) {
    const root = state.p[i-1], p = state.p[i], prev = state.prev[i];
    const bx = rest[i][0]-rest[i-1][0], by = rest[i][1]-rest[i-1][1], bz = rest[i][2]-rest[i-1][2];
    const length = Math.sqrt(bx*bx+by*by+bz*bz);
    const ax = bx/length, ay = by/length, az = bz/length;
    // Transport the rest tangent through the preceding link. The local joint
    // cone and the overall silhouette cone must both hold after contact.
    const parent = i > 1 ? state.matrices[i-2] : frame;
    const b0 = rig.points[i-1], b1 = rig.points[i];
    const dx = (b1[0]-b0[0])/length, dy = (b1[1]-b0[1])/length, dz = (b1[2]-b0[2])/length;
    const parentX = parent[0]*dx + parent[4]*dy + parent[8]*dz;
    const parentY = parent[1]*dx + parent[5]*dy + parent[9]*dz;
    const parentZ = parent[2]*dx + parent[6]*dy + parent[10]*dz;
    const parentLength = Math.sqrt(parentX*parentX+parentY*parentY+parentZ*parentZ);
    const px = parentX/parentLength, py = parentY/parentLength, pz = parentZ/parentLength;
    for (let k=0;k<3;k++) {
      const offset = p[k]-root[k];
      const target = parent[k]*dx+parent[k+4]*dy+parent[k+8]*dz;
      dir[k] = offset + (p[k]-prev[k])*damping + acc[k]*forceStep
        + (target*length-offset)*attraction;
      if (h) prev[k] = p[k];
    }
    const size = Math.sqrt(dot(dir,dir));
    if (size > 1e-8) { for (let k=0;k<3;k++) dir[k] /= size; }
    else { dir[0] = ax; dir[1] = ay; dir[2] = az; }
    withinCap(dir,ax,ay,az,rig.cone);
    // One sweep, followed by intersection only if constraints conflict.
    const floorLimit = Math.min(1,(floor-root[1])/length);
    let projected = withinCap(dir,px,py,pz,rig.cone);
    const contacts = state.contacts ??= [];
    contacts.length = 0;
    for (const sphere of spheres) {
      const cap = bodyCap(root,length,sphere);
      if (!cap) continue;
      contacts.push(cap);
      if (withinCap(dir,...cap)) projected = true;
    }
    if (floorLimit > -1 && withinCap(dir,0,1,0,floorLimit)) projected = true;
    const violatesCone = () => dir[0]*ax+dir[1]*ay+dir[2]*az < rig.cone-1e-7
      || dir[0]*px+dir[1]*py+dir[2]*pz < rig.cone-1e-7;
    if (projected && (violatesCone()
      || contacts.some(cap => dot(dir,cap) < cap[3]-1e-7)
      || spheres.some(s => {
        const x = root[0]+dir[0]*length-s[0], y = root[1]+dir[1]*length-s[1], z = root[2]+dir[2]*length-s[2];
        return x*x+y*y+z*z < s[3]*s[3]-1e-9;
      }))) {
      const caps = [[ax,ay,az,rig.cone],[px,py,pz,rig.cone],...contacts];
      for (const sphere of spheres) {
        const away = sub(root,sphere), d = norm(away);
        if (d < 1e-8) continue;
        const bound = (sphere[3]**2-d*d-length*length)/(2*d*length);
        if (bound > -1) caps.push([...away.map(v=>v/d),Math.min(1,bound)]);
      }
      if (floorLimit > -1) caps.push([0,1,0,floorLimit]);
      if (!finishContact(dir,caps) && floorLimit > -1) {
        // A collapsed pose can pin the chain too low for its authored cones.
        // Keep floor contact and try to clear the body before relaxing both.
        finishContact(dir,caps.slice(2));
      }
    }
    for (let k=0;k<3;k++) p[k] = root[k]+dir[k]*length;
    // Inelastic floor contact removes vertical velocity, including any
    // upward displacement introduced by the contact correction itself.
    if (floorLimit > -1 && dir[1] <= floorLimit+1e-7) prev[1] = p[1];
    // Floor contact can reverse an authored tangent. Normalize the rotation
    // axis near a half-turn to avoid dividing by 1 + cos(angle).
    const alignment = ax*dir[0]+ay*dir[1]+az*dir[2];
    const halfTurn = alignment < -1+1e-8;
    let x = ay*dir[2]-az*dir[1], y = az*dir[0]-ax*dir[2], z = ax*dir[1]-ay*dir[0];
    const sine = halfTurn ? Math.hypot(x,y,z) : 0;
    if (halfTurn) {
      const axis = sine > 1e-12 ? [x,y,z]
        : Math.abs(ax) < .8 ? [0,az,-ay] : [-az,0,ax];
      const axisLength = norm(axis);
      [x,y,z] = axis.map(v => v/axisLength);
    }
    const inv = halfTurn ? 0 : 1/(1+alignment);
    const m = state.matrices[i-1] ??= M.ident();
    for (let j=0;j<12;j+=4) {
      const vx=frame[j], vy=frame[j+1], vz=frame[j+2];
      const cx=y*vz-z*vy, cy=z*vx-x*vz, cz=x*vy-y*vx;
      if (halfTurn) {
        const along = (1-alignment)*(x*vx+y*vy+z*vz);
        m[j]=alignment*vx+sine*cx+along*x;
        m[j+1]=alignment*vy+sine*cy+along*y;
        m[j+2]=alignment*vz+sine*cz+along*z;
      } else {
        m[j]=vx+cx+(y*cz-z*cy)*inv;
        m[j+1]=vy+cy+(z*cx-x*cz)*inv;
        m[j+2]=vz+cz+(x*cy-y*cx)*inv;
      }
    }
    const pivot = rig.points[i-1];
    for (let k=0;k<3;k++) m[12+k] = root[k]-m[k]*pivot[0]-m[4+k]*pivot[1]-m[8+k]*pivot[2];
  }
  if (h) state.h = h;
  return state.matrices;
}

const chest = (y,z,r) => ['torso',0,y,z,r];
const hips = (y,z,r) => ['hips',0,y,z,r];
// Bind points lie on the authored mesh seams. Paired panels share the centerline.
// Use the original profiles as a reference, tuned for these shorter chains.
// Drag is the fraction of velocity retained per 60 Hz step before the rest blend.
const groundedRig = (...args) => ({ ...clothRig(...args), ground: true });
const capeRig = (...args) => ({ ...groundedRig(...args), travelSway: true, carry: .8, tipCarry: .62 });
export const CAPES = {
  tank: capeRig([[0,.88,-.27],[0,.66,-.31],[0,.44,-.325],[0,.24,-.33]],8,.86,10,50,0,[hips(.76,0,.27)]),
  fighter: capeRig([[0,1.39,-.18],[0,1.04,-.33],[0,.72,-.39],[0,.42,-.40]],3.2,.90,8,72,2.6,[chest(1.17,.02,.30),hips(.78,0,.30)]),
  mage: capeRig([[0,1.31,-.14],[0,.96,-.22],[0,.61,-.28],[0,.27,-.32]],3.4,.902,8,68,2.4,[chest(1.18,.08,.30),hips(.64,.10,.36)]),
  assassin: capeRig([[-.05,1.42,-.16],[-.12,1.10,-.64],[-.10,.56,-.86],[-.08,.28,-.90]],2.6,.905,5,80,3.4,[chest(1.15,0,.24)]),
  marksman: capeRig([[-.13,1.36,-.19],[-.185,1.14,-.27],[-.215,.92,-.32],[-.235,.70,-.35]],4,.895,8,70,2.0,[chest(1.17,0,.22),hips(.77,0,.26)]),
};

export const plumeRig = groundedRig([[0,0,0],[0,.15,-.06],[0,.13,-.21],[0,.02,-.34]],9,.86,6,50,1.6);
export const tasselRig = groundedRig([[0,0,0],[0,-.15,0],[0,-.31,0]],2.5,.9,14,150,1.2);

// Leave a small gap between free particles and the posed body in bind units.
const clothClearance = .005;

export function clothSpheres(rig, joints, scale, out = []) {
  out.length = rig.spheres.length;
  for (let i=0; i<out.length; i++) {
    const [joint,x,y,z,r] = rig.spheres[i], frame = joints[joint];
    const center = out[i] ??= [0,0,0,0];
    for (let k=0; k<3; k++) center[k] = frame[k]*x + frame[4+k]*y + frame[8+k]*z + frame[12+k];
    center[3] = (r+clothClearance)*scale;
  }
  return out;
}

// Register vertices as the model is built. Skin weights are measured once in
// bind space, so trims and adjacent triangles share identical seam transforms.
export function markCloth(geo, start, rig) {
  (geo.clothRanges ??= []).push({ start, end: geo.count, rig });
}

export function clothWeights(groups, stride, primary) {
  const rigs = [], offsets = new Map([[primary, 1]]);
  let slots = primary.points.length;
  // The first palette entry pins the collar. Attribute weights bridge the
  // existing cape mesh seams, including vertices shared by multiple panels.
  for (let i=0; i<3; i++) {
    const geo = groups['cape'+i];
    (geo.clothRanges ??= []).unshift({ start: 0, end: geo.count, rig: primary });
  }
  for (const geo of Object.values(groups)) {
    if (!geo.clothRanges) continue;
    geo.clothWeights = new Float32Array(geo.count);
    for (const { start, end, rig } of geo.clothRanges) {
      if (!offsets.has(rig)) {
        offsets.set(rig, slots + 1);
        slots += rig.points.length;
        rigs.push(rig);
      }
      for (let v = start; v < end; v++) {
        const k = v * stride, p = geo.buf.subarray(k, k + 3);
        let best = Infinity, along = 0;
        for (let i = 0; i < rig.points.length - 1; i++) {
          const a = rig.points[i], d = sub(rig.points[i+1], a);
          const u = clamp(dot(sub(p,a),d)/dot(d,d),0,1);
          const distance = norm(sub(p,at(a,d,u)));
          if (distance < best) { best = distance; along = i + u; }
        }
        geo.clothWeights[v] = offsets.get(rig) + along;
      }
    }
  }
  if (slots >= 24) throw new Error('Hero cloth palette exceeds 24 matrices');
  return { rigs, slots };
}

export function attachment(parent, points, stiffness, drag, gravity, angle, wind, spheres) {
  // Local guard volumes for accessories whose reference chain has no collider.
  spheres ??= parent === 'hips' ? [hips(.76,0,.19)] : [['head',0,1.74,-.025,.175]];
  const rig = parent === 'head' ? groundedRig : capeRig;
  return { ...rig(points, stiffness, drag, gravity, angle, wind, spheres), parent };
}
