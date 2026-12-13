import test from 'node:test';
import assert from 'node:assert/strict';
import { HEROES } from '../dist/sim.js';
import { RADAR_AXES, heroRadarValues, portraitSVG } from '../dist/portraits.js';
import { radarVertices, heroRadarSVG, observeHeroRadar } from '../dist/render.js';

const scores = {
  tank: [5,2,2,4], fighter: [4,4,3,3], mage: [2,5,2,4],
  marksman: [2,5,3,2], assassin: [2,5,5,3],
};

test('all five portraits retain their hero ratings and use difficulty stars on axis five', () => {
  assert.deepEqual(RADAR_AXES.map(a => a.label), ['生存','输出','机动','控制','难度']);
  assert.deepEqual(RADAR_AXES.map(a => a.max), [5,5,5,5,3]);
  assert.deepEqual(new Set(HEROES.map(h => h.id)), new Set(Object.keys(scores)));
  for (const hero of HEROES) {
    const values = heroRadarValues(hero);
    assert.deepEqual(values, [...scores[hero.id], hero.difficulty]);
    values.forEach((v,i) => assert.ok(Number.isFinite(v) && v > 0 && v <= RADAR_AXES[i].max));
    assert.ok(portraitSVG(hero.id).includes(`aria-label="${hero.name}"`));
  }
});

test('vertices start north, turn clockwise by 72 degrees and scale per axis', () => {
  const outer = radarVertices([5,5,5,5,3]);
  assert.equal(outer.length, 5);
  const near = (a,b) => assert.ok(Math.abs(a-b) < 1e-8, `${a} differs from ${b}`);
  near(outer[0].x,60);
  near(outer[0].y,18);
  for (const [i,p] of outer.entries()) {
    const q = outer[(i+1)%5];
    near(Math.hypot(p.x-60,p.y-60),42);
    near(Math.hypot(p.x-q.x,p.y-q.y),84*Math.sin(Math.PI/5));
    assert.ok((p.x-60)*(q.y-60) > (q.x-60)*(p.y-60));
  }
  radarVertices([0,1,2,5,2],30).forEach(({x,y},i) =>
    near(Math.hypot(x-60,y-60), [0,6,12,30,20][i]));
});

test('each chart has three pentagonal rings, a score polygon and five labeled spokes', () => {
  for (const hero of HEROES) {
    const svg = heroRadarSVG(hero);
    const polygons = [...svg.matchAll(/<polygon points="([^"]+)"/g)];
    assert.equal(polygons.length,4);
    for (const [,points] of polygons) assert.equal(points.split(' ').length,5);
    assert.equal(svg.match(/<line /g).length,5);
    assert.deepEqual([...svg.matchAll(/<text [^>]*>([^<]+)</g)].map(m => m[1]), RADAR_AXES.map(a => a.label));
    assert.ok(svg.includes(`难度 ${hero.difficulty}/3`));
    assert.ok(!/NaN|undefined/.test(svg));
  }
});

test('detail refresh follows hero selection and skill rerenders without observing nested changes', t => {
  const previous = globalThis.MutationObserver;
  t.after(() => {
    if (previous === undefined) delete globalThis.MutationObserver;
    else globalThis.MutationObserver = previous;
  });
  let refresh, chart = {};
  const selected = { dataset: { hero: 'tank' } };
  const detail = { querySelector: () => chart };
  globalThis.MutationObserver = class {
    constructor(callback) { refresh = callback; }
    observe(node, options) {
      assert.equal(node,detail);
      assert.deepEqual(options,{ childList: true });
    }
  };
  observeHeroRadar({ getElementById: () => detail, querySelector: () => selected });
  assert.equal(chart.outerHTML,heroRadarSVG(HEROES.find(h => h.id === 'tank')));
  selected.dataset.hero = 'assassin';
  for (let i=0; i<2; i++) {
    chart = {};
    refresh();
    assert.equal(chart.outerHTML,heroRadarSVG(HEROES.find(h => h.id === 'assassin')));
  }
});
