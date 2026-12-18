import test from 'node:test';
import assert from 'node:assert/strict';
import { M } from '../dist/glkit.js';
import { Renderer3D } from '../dist/render3d.js';

const hero = { x: 12, y: -8, alive: true };
function camera() {
  const r = Object.create(Renderer3D.prototype);
  Object.assign(r, {
    canvas: {}, camera: { x: hero.x, y: hero.y }, bound: 57.5, manualTime: 0,
    view: M.ident(), vp: M.ident(), ivp: M.ident(),
    cameraShake: { enabled: true, trauma: 0, time: 0, offset: {} },
  });
  r.cameraDistance = 'near'; // Original 27.5 framing is now the near preset.
  r.resize(1280, 720);
  return r;
}

function close(actual, expected, tolerance = 1e-5) {
  assert.ok(Math.abs(actual - expected) < tolerance, `${actual} expected ${expected}`);
}

function center(r, x, z) {
  const ground = r.screenToWorld(r.width / 2, r.height / 2);
  close(ground.x, x, .001);
  close(ground.y, z, .001);
}

test('wide camera uses 32 degrees, fixed distance and ground lead across resolutions', () => {
  const r = camera();
  for (const width of [1280, 1920, 2560]) {
    r.resize(width, 720, 2);
    close(2 * Math.atan(1 / r.proj[5]) * 180 / Math.PI, 32);
    close(r.distance, 27.5);
    close(r.pitchDegrees, 46);
    center(r, hero.x, hero.y - 2.87);
  }
});

test('narrowing the viewport interpolates pitch and lead and links FOV and distance to >=7.5 half-span', () => {
  const r = camera();
  r.resize(337, 288); // midpoint of 16:9 and 9:16; 27.5*tan(16°) > 7.5/aspect so FOV stays 32°
  close(r.pitchDegrees, 50);
  close(2 * Math.atan(1 / r.projY) * 180 / Math.PI, 32);
  close(r.distance, 27.5);
  center(r, hero.x, hero.y - 4.615);
  r.resize(800, 1000); // aspect 0.8: widens FOV below 44° while keeping base distance 27.5
  close(2 * Math.atan(1 / r.projY) * 180 / Math.PI, 2 * Math.atan((7.5 / .8) / 27.5) * 180 / Math.PI);
  close(r.distance, 27.5);
  for (const width of [720, 540]) {
    r.resize(width, 1280);
    close(r.pitchDegrees, 54);
    close(2 * Math.atan(1 / r.proj[5]) * 180 / Math.PI, 44);
    close(r.distance, 7.5 / (width / 1280) / Math.tan(22 * Math.PI / 180), .01);
    center(r, hero.x, hero.y - 6.36);
  }
  r.resize(1280, 720);
  close(r.distance, 27.5);
  center(r, hero.x, hero.y - 2.87);
});

test('reach follows the range-limited aim vector at 7/s and eases back at 5/s on cancel', () => {
  const r = camera();
  const aim = { x: 18, y: 0, range: 4 };
  r._stepReach(aim, hero, hero, [], Math.log(2) / 7);
  r._updateCamera();
  center(r, hero.x + .6, hero.y - 2.87 + .8);
  r._stepReach(aim, hero, hero, [], 2);
  r._updateCamera();
  center(r, hero.x + 1.2, hero.y - 2.87 + 1.6);
  r._stepReach({ ...aim, cancel: true }, hero, hero, [], Math.log(2) / 5);
  r._updateCamera();
  center(r, hero.x + .6, hero.y - 2.87 + .8);
  r._stepReach({ ...aim, cancel: true }, hero, hero, [], 2);
  r._updateCamera();
  center(r, hero.x, hero.y - 2.87);
});

test('locked target, reach cap, manual pan and reset use independent camera offsets', () => {
  const r = camera();
  const aim = { castType: 'target', targetId: 2, x: 13, y: -8, range: 10 };
  const entities = [{ id: 2, alive: true, x: 12, y: -16 }];
  r._stepReach(aim, hero, hero, entities, 2);
  r._updateCamera();
  center(r, 12, -8 - 2 * 2.87);
  r.panTo(4, 5);
  r._stepReach(aim, hero, hero, entities, 2);
  r._updateCamera();
  center(r, 4, 5);
  r.resetCamera(hero);
  center(r, hero.x, hero.y - 2.87);
});

test('resize preserves shake and signed projection behind the camera', () => {
  const r = camera();
  r.shake(.4);
  const offset = r._stepShake(1 / 60);
  r.resize(720, 1280);
  assert.deepEqual(r.getCameraShakeOffset(), offset);
  const eye = r.eye;
  r.clearShake();
  close(Math.hypot(...r.eye.map((v, i) => v - eye[i])), Math.hypot(offset.x, offset.y));
  assert.ok(r.project(hero.x, 0, hero.y).w > 0);
  assert.ok(r.project(r.eye[0], r.eye[1], r.eye[2] + 1).w < 0);
});

test('long forward aim keeps the hero inside the near edge on a tablet', () => {
  const r = camera();
  r.resize(768, 1024);
  const player = { ...hero, radius: .7 };
  r._stepReach({ x: hero.x, y: hero.y - 14, range: 14 }, player, hero, [], 2);
  r._updateCamera();
  assert.ok(r.reachZ < 0);
  assert.ok(r.project(hero.x, 0, hero.y + player.radius).y <= r.height + .001);
});

test('draw follows and snaps to the same pan target while manual peek takes priority', () => {
  assert.match(Renderer3D.prototype.draw.toString(), /pPos\.y \+ \(options\.panY/);
  const r = camera(), world = {player:hero};
  const stop = new Error('stop after camera update');
  Object.assign(r, {fxWorld:world, hasCamera:true, _rimFlash:{blue:0,red:0}, _rewardFloats:[],
    _renderPos:p=>p, _updateCamera(){throw stop;}});
  const frame = () => assert.throws(() => r.draw(world, {dt:.1, panY:-.75}), e=>e===stop);
  frame();
  close(r.camera.y, hero.y - .75*(1-Math.exp(-.9)));
  r.camera.y = 42;
  r.manualTime = Infinity;
  frame();
  close(r.camera.y, 42);
  r.follow();
  frame();
  close(r.camera.y, hero.y - .75);
});

test('red-side yaw mirrors world axes, reach and shake without changing pitch or screen geometry', () => {
  const blue = camera(), red = camera();
  red.viewSign = -1;
  const redHero = { x: -hero.x, y: -hero.y, alive: true };
  red.resetCamera(redHero);
  for (const [width,height] of [[1280,720],[390,844]]) {
    blue.resize(width,height);
    red.resize(width,height);
    const aim = { x: hero.x+4, y: hero.y-7, range: 9 };
    blue._stepReach(aim,hero,hero,[],1);
    red._stepReach({...aim,x:-aim.x,y:-aim.y},redHero,redHero,[],1);
    blue.cameraShake.offset = red.cameraShake.offset = { x:.16,y:.24,roll:.02 };
    blue._updateCamera();
    red._updateCamera();
    close(red.pitchDegrees,blue.pitchDegrees,.001);
    close(red.eye[0],-blue.eye[0]);
    close(red.eye[2],-blue.eye[2]);
    close(red.eye[1],blue.eye[1]);
    for (const point of [[width*.25,height*.75],[width*.75,height*.25]]) {
      const a=blue.screenToWorld(...point), b=red.screenToWorld(...point);
      close(b.x,-a.x,.0003);
      close(b.y,-a.y,.0003);
      const p=red.project(b.x,0,b.y);
      close(p.x,point[0],.005);
      close(p.y,point[1],.005);
    }
    const p=red.project(redHero.x,0,redHero.y), q=red.project(redHero.x,2.5,redHero.y);
    assert.ok(q.y<p.y,'heroes remain upright');
  }
});
