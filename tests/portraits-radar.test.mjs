import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { HEROES } from '../dist/sim.js';
import { PORTRAIT_CAST, RADAR_AXES, heroRadarValues, portraitSVG, portraitURL, observePortraitStatus, observeRadarMotion, observeRadarComparison } from '../dist/portraits.js';
import { radarVertices, heroRadarSVG, observeHeroRadar } from '../dist/render.js';

const scores = {
  tank: [9.6,4.6,9.4,5.4,9], fighter: [7.2,7.6,4.4,7.4,7], mage: [4.2,9,8,2.6,6.2],
  marksman: [3.8,9.6,5,6.8,6.6], assassin: [5.4,9.2,3.4,9.6,3.6],
};

test('all five heroes use the original ratings and axis order', () => {
  assert.deepEqual(RADAR_AXES.map(a => a.label), ['生存','输出','控制','机动','上手']);
  assert.deepEqual(RADAR_AXES.map(a => a.max), [10,10,10,10,10]);
  assert.deepEqual(new Set(HEROES.map(h => h.id)), new Set(Object.keys(scores)));
  for (const hero of HEROES) {
    const values = heroRadarValues(hero);
    assert.deepEqual(values, scores[hero.id]);
    assert.deepEqual(heroRadarValues({ id: hero.id }), values);
    values.forEach((v,i) => assert.ok(Number.isFinite(v) && v > 0 && v <= RADAR_AXES[i].max));
    assert.ok(portraitSVG(hero.id).includes(`aria-label="${hero.name}"`));
  }
});

test('vertices start north, turn clockwise by 72 degrees and use the ten-point scale', () => {
  const outer = radarVertices([10,10,10,10,10]);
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
  radarVertices([0,2,4,10,6],30).forEach(({x,y},i) =>
    near(Math.hypot(x-60,y-60), [0,6,12,30,18][i]));
});

test('each chart has three pentagonal rings, a score polygon and five labeled spokes', () => {
  for (const hero of HEROES) {
    const svg = heroRadarSVG(hero);
    const polygons = [...svg.matchAll(/<polygon points="([^"]+)"/g)];
    assert.equal(polygons.length,4);
    for (const [,points] of polygons) assert.equal(points.split(' ').length,5);
    assert.equal(svg.match(/<line /g).length,5);
    assert.deepEqual([...svg.matchAll(/<text [^>]*>([^<]+)</g)].map(m => m[1]), RADAR_AXES.map(a => a.label));
    assert.ok(svg.includes(`上手 ${scores[hero.id][4]}/10`));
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

test('both SVG portrait variants layer a dark edge, a hero rim and an inner highlight', () => {
  const rimIds = new Set();
  for (const { id } of HEROES) {
    const dataURL = portraitURL(id);
    assert.equal(portraitURL(id), dataURL);
    const full = decodeURIComponent(dataURL.slice(dataURL.indexOf(',') + 1));
    for (const svg of [full, portraitSVG(id, { idPrefix: 'stage' })]) {
      const rim = svg.match(/<linearGradient id="([^"]+-rim)"[^>]*>(.*?)<\/linearGradient>/);
      assert.ok(rim);
      assert.ok(!rimIds.has(rim[1]));
      rimIds.add(rim[1]);
      assert.ok(rim[2].includes(PORTRAIT_CAST[id].accent));
      const frame = svg.match(/<g data-part="portrait-frame"[^>]*>(.*?)<\/g>/s);
      assert.ok(frame);
      assert.ok(frame.index > svg.lastIndexOf('-fade)'));
      const layers = [...frame[1].matchAll(/<rect x="(\d+)"[^>]+ stroke="([^"]+)"/g)];
      assert.deepEqual(layers.map(match => match.slice(1)), [
        ['3', '#080e1b'], ['6', `url(#${rim[1]})`], ['11', PORTRAIT_CAST[id].light],
      ]);
    }
  }
});

function captureObserver(t) {
  const previous = globalThis.MutationObserver;
  const calls = [];
  globalThis.MutationObserver = class {
    constructor(callback) { this.refresh = callback; }
    observe(node, options) { calls.push([node,options]); }
  };
  t.after(() => {
    if (previous === undefined) delete globalThis.MutationObserver;
    else globalThis.MutationObserver = previous;
  });
  return calls;
}

test('the player frame mirrors the live HUD seconds and clears after revival or leaving battle', t => {
  const calls = captureObserver(t);
  const label = {
    textContent: '',
    setAttribute(name,value) { assert.deepEqual([name,value],['aria-hidden','true']); },
  };
  const frame = { append: node => assert.equal(node,label) };
  let dead = false;
  const battle = { hidden: false, classList: { contains: name => name === 'player-dead' && dead } };
  const timer = { textContent: '0' };
  const ids = { battle, 'player-portrait': {parentElement:frame}, 'respawn-time':timer };
  const observer = observePortraitStatus({ getElementById: id => ids[id], createElement: () => label });
  assert.equal(label.className,'portrait-respawn');
  assert.equal(label.textContent,'');
  assert.deepEqual(calls,[
    [battle,{ attributes:true, attributeFilter:['class','hidden'] }],
    [timer,{ childList:true, characterData:true, subtree:true }],
  ]);
  for (const countdown of [['12','11','1'],['28','27']]) {
    dead = true;
    for (const seconds of countdown) {
      timer.textContent = seconds;
      observer.refresh();
      assert.equal(label.textContent,seconds);
    }
    dead = false;
    observer.refresh();
    assert.equal(label.textContent,'');
  }
  dead = true;
  observer.refresh();
  assert.equal(label.textContent,'27');
  battle.hidden = true;
  observer.refresh();
  assert.equal(label.textContent,'');
});

test('radar motion waits for five axes, plays on hero change and skips skill-only refreshes', t => {
  const calls = captureObserver(t);
  const marked = [];
  const scorePolygon = () => ({ setAttribute: (name,value) => {
    assert.deepEqual([name,value],['data-radar-enter','']);
    marked.push(selected.dataset.hero);
  } });
  const selection = { hidden:true };
  const detail = { querySelector: selector => {
    assert.equal(selector,'.ability > svg.radar[role="img"] > polygon:last-of-type');
    return polygon;
  } };
  const selected = { dataset:{hero:'tank'} };
  const ids = { selection, 'hero-detail':detail };
  let polygon;
  const observer = observeRadarMotion({ getElementById: id => ids[id], querySelector: () => selected });
  assert.deepEqual(calls,[
    [selection,{ attributes:true, attributeFilter:['hidden'] }],
    [detail,{ childList:true, subtree:true }],
  ]);
  selection.hidden = false;
  observer.refresh(); // Temporary four-axis chart.
  assert.deepEqual(marked,[]);
  polygon = scorePolygon();
  observer.refresh();
  polygon = scorePolygon(); // Skill-only refresh replaces the SVG.
  observer.refresh();
  assert.deepEqual(marked,['tank']);
  selected.dataset.hero = 'mage';
  polygon = scorePolygon();
  observer.refresh();
  selection.hidden = true;
  observer.refresh();
  selection.hidden = false;
  polygon = scorePolygon();
  observer.refresh();
  assert.deepEqual(marked,['tank','mage','mage']);
});

test('the presentation stylesheet is installed for the HUD and honors reduced motion', async t => {
  const previous = globalThis.document;
  t.after(() => {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  });
  captureObserver(t);
  const style = {};
  let installed;
  globalThis.document = {
    createElement(tag) { assert.equal(tag,'style'); return style; },
    head: { append: element => { installed = element; } },
    getElementById: () => null,
  };
  await import('../dist/portraits.js?presentation');
  assert.equal(installed,style);
  assert.match(style.textContent, /#battle\.player-dead #player-portrait > img,[\s\S]*?#team-strip \.ts-mate\.down > img,[\s\S]*?\.is-dead \.score-avatar > img \{ filter: grayscale\(1\)/);
  assert.match(style.textContent, /\.portrait-respawn:not\(:empty\),\s*#team-strip \.ts-mate\.down > em \{\s*display: grid;\s*place-items: center/);
  assert.match(style.textContent, /\[data-radar-enter\] \{[^}]*animation: sf-radar-enter \.36s/);
  assert.match(style.textContent, /#killfeed \.feed-face\.killer > img,\s*#kill-banner:not\(\[hidden\]\) #kb-killer > img \{\s*animation: sf-portrait-kill \.48s ease-out;\s*\}/);
  assert.match(style.textContent, /#killfeed \.feed-assists::after \{[^}]*content: "\+" \/ "助攻"/);
  assert.match(style.textContent, /polygon:last-of-type \{[^}]*stroke: #8ed6ff/);
  assert.match(style.textContent, /\[data-radar-foe\] \{[^}]*stroke: #ff9e94;[^}]*stroke-dasharray:/);
  assert.match(style.textContent, /#modal\.result-modal \.result-mvp \.score-avatar \{[^}]*border-color: #ffdd86/);
  assert.match(style.textContent, /\[data-radar-foe-score\] \{ fill: #ff9e94;/);
  const reducedMotion = style.textContent.split('@media (prefers-reduced-motion: reduce)')[1];
  assert.match(reducedMotion, /\{ transition: none; \}/);
  assert.match(reducedMotion, /#kb-killer > img \{ animation: none; \}/);
  assert.match(reducedMotion, /\[data-radar-enter\] \{ animation: none; \}/);
});

test('comparison uses the same five axes and persists through hero and skill refreshes', t => {
  const calls = captureObserver(t);
  const select = { value:'' };
  let onChange;
  select.addEventListener = (event, callback) => {
    assert.equal(event,'change');
    onChange = callback;
  };
  const controls = { querySelector: () => select };
  const attributes = new Map();
  const foe = {
    setAttribute: (key, value) => attributes.set(key,value),
    remove() { this.chart = null; },
  };
  let selectedHero;
  function makeChart(id) {
    selectedHero = id;
    const svg = heroRadarSVG(HEROES.find(hero => hero.id === id));
    const [x,y,width,height] = svg.match(/viewBox="([^"]+)"/)[1].split(' ').map(Number);
    const axisLabels = Array.from(svg.matchAll(/<text x="([^"]+)" y="([^"]+)"/g), ([,x,y]) => ({
      children: [],
      attributes: { x,y },
      getAttribute(name) { return this.attributes[name]; },
      setAttribute(name,value) { this.attributes[name] = String(value); },
      append(label) { this.children.push(label); },
    }));
    const label = svg.match(/aria-label="([^"]+)"/)[1];
    const chart = {
      label, axisLabels, viewBox: { baseVal: { x,y,width,height } },
      getAttribute: () => chart.label,
      setAttribute: (key, value) => { assert.equal(key,'aria-label'); chart.label = value; },
      parentElement: {
        classList: { add: value => assert.equal(value,'radar-comparison') },
        append: node => assert.equal(node,controls),
      },
      querySelectorAll: selector => {
        if (selector === 'text') return axisLabels;
        assert.equal(selector,'line');
        return radarVertices([10,10,10,10,10]).map(({x,y}) => ({
          getAttribute: key => (key === 'x2' ? x : y).toFixed(1),
        }));
      },
      querySelector: selector => {
        assert.equal(selector,'polygon:last-of-type');
        return { before: node => { assert.equal(node,foe); foe.chart = chart; } };
      },
    };
    return chart;
  }
  let chart = null;
  const detail = { querySelector: selector => {
    assert.equal(selector,'.ability > svg.radar[role="img"]');
    return chart;
  } };
  const observer = observeRadarComparison({
    getElementById: () => detail,
    querySelector: () => ({ dataset: { hero:selectedHero } }),
    createElement: () => controls,
    createElementNS: (ns, tag) => {
      assert.equal(ns,'http://www.w3.org/2000/svg');
      if (tag === 'polygon') return foe;
      assert.equal(tag,'tspan');
      return {
        attributes: {},
        setAttribute(key,value) { this.attributes[key] = value; },
        querySelector() { return this.enemy; },
        append(enemy) { this.enemy = enemy; enemy.remove = () => { this.enemy = undefined; }; },
      };
    },
  });
  assert.deepEqual(calls,[[detail,{childList:true,subtree:true}]]);
  assert.ok(controls.innerHTML.includes('我方') && controls.innerHTML.includes('敌方'));
  for (const { id, name } of HEROES) assert.ok(controls.innerHTML.includes(`value="${id}">${name}</option>`));

  chart = makeChart('tank');
  observer.refresh();
  const ownLabel = chart.label;
  const ownNumbers = () => chart.axisLabels.map(axis => Number(axis.children[0].textContent));
  const enemyNumbers = () => chart.axisLabels.map(axis => axis.children[0].enemy?.textContent);
  assert.deepEqual(ownNumbers(),scores.tank);
  const box = chart.viewBox.baseVal;
  for (const axis of chart.axisLabels) {
    assert.equal(axis.children.length,1);
    const [score] = axis.children;
    const y = Number(axis.getAttribute('y'));
    assert.equal(score.attributes.x,axis.getAttribute('x'));
    assert.ok(y-6 > box.y);
    assert.ok(y+Number(score.attributes.dy)+6 < box.y+box.height);
  }
  observer.refresh();
  assert.equal(chart.viewBox.baseVal.height,138);
  assert.ok(chart.axisLabels.every(axis => axis.children.length === 1));
  assert.ok(enemyNumbers().every(value => value === undefined));
  assert.equal(foe.chart,null);
  select.value = 'mage';
  onChange();
  assert.equal(foe.chart,chart);
  assert.equal(attributes.get('data-radar-foe'),'');
  const vertices = attributes.get('points').split(' ');
  const expected = radarVertices(scores.mage);
  assert.equal(vertices.length,expected.length);
  for (const [i, point] of vertices.entries()) {
    const [x,y] = point.split(',').map(Number);
    assert.ok(Math.hypot(x-expected[i].x,y-expected[i].y)<.13);
  }
  assert.ok(chart.label.startsWith(`我方 ${ownLabel}。敌方 王昭君`));
  assert.deepEqual(enemyNumbers(),scores.mage.map(score => ` / ${score}`));
  select.value = 'assassin';
  onChange();
  assert.deepEqual(enemyNumbers(),scores.assassin.map(score => ` / ${score}`));
  select.value = 'mage';
  onChange();
  observer.refresh();
  assert.equal(chart.label.match(/敌方/g).length,1);

  for (const id of ['tank','mage']) {
    chart = makeChart(id); // Skill refresh, then a hero switch to the same hero as the opponent.
    observer.refresh();
    assert.equal(foe.chart,chart);
    assert.ok(chart.label.includes('敌方 王昭君'));
    assert.deepEqual(ownNumbers(),scores[id]);
    assert.deepEqual(enemyNumbers(),scores.mage.map(score => ` / ${score}`));
    assert.deepEqual(attributes.get('points').split(' '),vertices);
  }
  select.value = '';
  onChange();
  assert.equal(foe.chart,null);
  assert.equal(chart.label,makeChart('mage').label);
  assert.ok(enemyNumbers().every(value => value === undefined));
  assert.deepEqual(ownNumbers(),scores.mage);
});

test('only hero-kill rows supply a killer portrait and assisted kills supply an assist group', () => {
  const source = readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
  const start = source.indexOf('function feedFace(');
  const end = source.indexOf('function showKillBanner(',start);
  const heroes = [
    { id:1, heroId:'tank', team:'blue', name:'樊哙', isPlayer:true, type:'hero' },
    { id:2, heroId:'mage', team:'red', name:'王昭君', type:'hero' },
    { id:3, heroId:'fighter', team:'blue', name:'程咬金', type:'hero' },
  ];
  const build = runInNewContext(source.slice(start,end)+'\nbuildFeedRow', {
    world: { player:heroes[0], getEntity:id => heroes.find(hero => hero.id === id) },
    document: { createElement: () => ({}) },
    portrait: id => `<img alt="${id}">`,
    iconSVG: () => '',
    escape: value => value,
    feedObjectiveModel: () => null,
  });
  const kill = { type:'kill', team:'blue', text:'击败', killerId:1, victimId:2 };
  const solo = build(kill).innerHTML;
  assert.match(solo, /feed-face me killer"[^>]*><img alt="tank">/);
  assert.match(solo, /feed-face enemy victim dead"[^>]*><img alt="mage">/);
  assert.doesNotMatch(solo, /feed-assists/);
  const assisted = build({ ...kill, assists:[1,2,3] }).innerHTML;
  assert.match(assisted, /feed-assists"><span class="feed-face ally assist"[^>]*><img alt="fighter">/);
  assert.equal(assisted.match(/ assist"/g).length,1);
  const objective = build({ ...kill, type:'tower' });
  assert.equal(objective.innerHTML,undefined);
});
