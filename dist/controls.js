import { skillTap } from './touch.js';

/** Pick the visible rendered body, including its elevation above the ground. */
export function pickEntityAt(entities, renderer, sx, sy, team='blue') {
  let chosen=null,best=Infinity;
  for(const e of entities){
    if(!e.alive||e.team===team||e.visibleTo?.[team]===false||(e.invisibleTimer||0)>0)continue;
    const p=renderer.worldToScreen(e.x,e.y),scale=renderer.scale||30;
    const tall={hero:2.5,minion:1.3,tower:4.0,core:5.2,monster:2.6}[e.type]||1.5;
    const height=Math.max(20,tall*scale),halfWidth=Math.max(15,(e.radius||.5)*scale*1.35);
    const dx=(sx-p.x)/halfWidth,dy=(sy-(p.y-height*.43))/(height*.63);
    const score=Math.hypot(dx,dy);
    if(score<=1&&score<best){best=score;chosen=e;}
  }
  return chosen;
}

export function nearestAimTarget(entities, player, maxRange=14){
  let target=null,distance=maxRange;
  for(const e of entities){
    if(!e.alive||e.team===player.team||e.visibleTo?.[player.team]===false||(e.invisibleTimer||0)>0||!['hero','minion','monster'].includes(e.type))continue;
    const d=Math.hypot(e.x-player.x,e.y-player.y);
    if(d<distance){distance=d;target=e;}
  }
  return target;
}

// The app samples world.input once per frame. Its live input getter reads the same
// key set and stick immediately, including a key pressed or released this frame.
export function movementAim(world, slot, x, y, range) {
  const player = world.player;
  const app = globalThis.window?.__starfall;
  const live = app?.world === world;
  const press = skillTap?.slot === slot ? skillTap : null;
  // A skill drag supplies an explicit world target. Only taps inherit movement.
  if (press?.dragged && Number.isFinite(x) && Number.isFinite(y)) return { x, y };
  const held = press ?? (live ? app.input : world.input);
  const length = Math.hypot(held.x, held.y);
  if (length > 0) {
    if (player.heroId === 'assassin' && slot === 2) {
      // This finisher needs a hero. Never acquire one behind the escape direction.
      let target = null, bestDistance = Infinity;
      for (const e of world.entities) {
        if (e.type !== 'hero' || !world._validTarget(player, e)) continue;
        const dx = e.x - player.x, dy = e.y - player.y, distance = Math.hypot(dx, dy);
        const forward = (dx * held.x + dy * held.y) / length;
        const lateral = Math.abs(dx * held.y - dy * held.x) / length;
        if (forward > 0 && lateral <= e.radius && distance <= range + e.radius && distance < bestDistance) {
          target = e; bestDistance = distance;
        }
      }
      return target || null;
    }
    return { x: player.x + range * held.x / length, y: player.y + range * held.y / length };
  }
  // A quick flash has no targeting phase. Its UI coordinates may be a stale cursor.
  const event = live && globalThis.window.event;
  const quickCast = (press && !press.dragged) || (event && (slot === 'flash' || event.type === 'keydown' || event.type === 'click'));
  if (!quickCast && Number.isFinite(x) && Number.isFinite(y))
    return { x, y };
  const units = player.heroId === 'assassin' && slot === 2
    ? world.entities.filter(e => e.type === 'hero' && world._validTarget(player, e)) : world.entities;
  return nearestAimTarget(units, player) || {
    x: player.x + range * Math.cos(player.facing), y: player.y + range * Math.sin(player.facing)
  };
}

// Signed ground-Y offset for a viewport-local pointer (CSS pixels, down positive).
// Unit output by default. The camera supplies its world-space limit and reach state.
export function pointerPan(pointerY, height, { reach = false, maxOffset = 1 } = {}) {
  if (reach || !Number.isFinite(pointerY) || !Number.isFinite(height) || height <= 0 ||
      !Number.isFinite(maxOffset) || maxOffset <= 0) return 0;
  const y = 2 * (pointerY / height) - 1;
  const t = Math.min(1, Math.abs(y));
  return Math.sign(y) * maxOffset * t * t * (3 - 2 * t);
}

// Inject minimap.js's miniToMap to avoid controls -> minimap -> sim -> controls.
// Call on minimap pointerdown before claiming the pointer for camera peek.
export function minimapMoveCommand(event, rect, miniToMap) {
  if (event.button !== 2 || event.pointerType === 'touch') return null;
  const { left, top, width, height } = rect;
  if (![left, top, width, height, event.clientX, event.clientY].every(Number.isFinite) ||
      width <= 0 || height <= 0) return null;
  const u = (event.clientX - left) / width, v = (event.clientY - top) / height;
  if (u < 0 || u > 1 || v < 0 || v > 1) return null;
  const { x, y } = miniToMap(u, v, 1);
  return { type: 'move', x, y };
}
