import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  RESULT_BAR_ANIM_MS,
  RESULT_ROW_STAGGER_MS,
  computeMatchMvp,
  scoreboardCompareModel,
  decorateResultModal,
  decorateScoreboardModal,
  installMatchHud
} from '../dist/hud.js';

const read = name => readFileSync(new URL('../dist/' + name, import.meta.url), 'utf8');

function makeHero(overrides) {
  return {
    type: 'hero',
    alive: true,
    isPlayer: false,
    x: 0,
    y: 0,
    hp: 3000,
    maxHp: 3000,
    _castAt: [0, 0, 0],
    kills: 0,
    deaths: 0,
    assists: 0,
    cs: 0,
    level: 1,
    gold: 0,
    goldEarned: 0,
    heroDamage: 0,
    damageTaken: 0,
    structureDamage: 0,
    items: [null, null, null, null, null, null],
    ...overrides
  };
}

function makeRichWorld(winner = 'blue') {
  const blue = [
    makeHero({ id: 1, heroId: 'fighter', name: '程咬金', team: 'blue', isPlayer: true, kills: 9, deaths: 2, assists: 8, goldEarned: 11850, heroDamage: 24680, damageTaken: 19420, structureDamage: 6840 }),
    makeHero({ id: 2, heroId: 'mage', name: '王昭君', team: 'blue', kills: 6, deaths: 3, assists: 11, goldEarned: 10920, heroDamage: 28140, damageTaken: 9850, structureDamage: 4120 }),
    makeHero({ id: 3, heroId: 'marksman', name: '李广', team: 'blue', kills: 4, deaths: 3, assists: 9, goldEarned: 9640, heroDamage: 18920, damageTaken: 12100, structureDamage: 5350 }),
    makeHero({ id: 4, heroId: 'tank', name: '樊哙', team: 'blue', kills: 2, deaths: 2, assists: 13, goldEarned: 8120, heroDamage: 9240, damageTaken: 31800, structureDamage: 2450 }),
    makeHero({ id: 5, heroId: 'assassin', name: '荆轲', team: 'blue', kills: 1, deaths: 3, assists: 7, goldEarned: 8450, heroDamage: 15100, damageTaken: 11600, structureDamage: 3200 })
  ];
  const red = [
    makeHero({ id: 6, heroId: 'fighter', name: '敌方程咬金', team: 'red', kills: 7, deaths: 4, assists: 5, goldEarned: 10680, heroDamage: 25400, damageTaken: 16900, structureDamage: 5120 }),
    makeHero({ id: 7, heroId: 'mage', name: '敌方王昭君', team: 'red', kills: 4, deaths: 5, assists: 6, goldEarned: 9410, heroDamage: 21300, damageTaken: 11200, structureDamage: 3600 }),
    makeHero({ id: 8, heroId: 'marksman', name: '敌方李广', team: 'red', kills: 2, deaths: 5, assists: 7, goldEarned: 8620, heroDamage: 14750, damageTaken: 13400, structureDamage: 2890 }),
    makeHero({ id: 9, heroId: 'tank', name: '敌方樊哙', team: 'red', kills: 0, deaths: 4, assists: 9, goldEarned: 7530, heroDamage: 8100, damageTaken: 28950, structureDamage: 1940 }),
    makeHero({ id: 10, heroId: 'assassin', name: '敌方荆轲', team: 'red', kills: 0, deaths: 4, assists: 4, goldEarned: 7240, heroDamage: 11850, damageTaken: 15200, structureDamage: 1450 })
  ];
  const towers = [
    ...Array.from({ length: 7 }, (_, i) => ({ id: 100 + i, type: 'tower', team: 'red', alive: false })),
    ...Array.from({ length: 2 }, (_, i) => ({ id: 200 + i, type: 'tower', team: 'red', alive: true })),
    ...Array.from({ length: 2 }, (_, i) => ({ id: 300 + i, type: 'tower', team: 'blue', alive: false })),
    ...Array.from({ length: 7 }, (_, i) => ({ id: 400 + i, type: 'tower', team: 'blue', alive: true }))
  ];
  return {
    time: 642,
    winner,
    score: { blue: 22, red: 13 },
    player: blue[0],
    entities: [...blue, ...red, ...towers],
    _teams: { blue: { phase: 'late' }, red: { phase: 'late' } },
    events: [],
    effects: []
  };
}

// Lightweight DOM tree mock supporting querySelector/querySelectorAll/after/prepend/style/dataset
function makeNode(tag = 'div', { id = '', classes = [], attrs = {} } = {}, ownerDocument = null) {
  const classSet = new Set(classes);
  const attrMap = new Map(Object.entries(attrs));
  const styleProps = new Map();
  const listeners = new Map();
  const children = [];
  let hidden = false;
  let textContent = '';
  const node = {
    tagName: tag.toUpperCase(),
    id,
    dataset: {},
    parentNode: null,
    ownerDocument,
    children,
    value: 0,
    checked: false,
    offsetWidth: 0,
    get hidden() { return hidden; },
    set hidden(v) { hidden = Boolean(v); },
    get textContent() { return textContent; },
    set textContent(v) { textContent = String(v ?? ''); },
    get firstChild() { return children[0] || null; },
    get nextSibling() {
      if (!node.parentNode) return null;
      const idx = node.parentNode.children.indexOf(node);
      return idx >= 0 ? node.parentNode.children[idx + 1] || null : null;
    },
    get className() { return [...classSet].join(' '); },
    set className(v) {
      classSet.clear();
      for (const c of String(v || '').split(/\s+/).filter(Boolean)) classSet.add(c);
    },
    classList: {
      add(...names) { for (const n of names) classSet.add(n); },
      remove(...names) { for (const n of names) classSet.delete(n); },
      toggle(name, force) {
        const next = force === undefined ? !classSet.has(name) : Boolean(force);
        if (next) classSet.add(name); else classSet.delete(name);
        return next;
      },
      contains(name) { return classSet.has(name); }
    },
    style: {
      setProperty(k, v) { styleProps.set(k, String(v)); },
      getPropertyValue(k) { return styleProps.get(k) || ''; }
    },
    setAttribute(k, v) { attrMap.set(k, String(v)); },
    getAttribute(k) { return attrMap.get(k) ?? null; },
    append(...nodes) {
      for (const child of nodes) {
        child.parentNode = node;
        children.push(child);
      }
    },
    prepend(...nodes) {
      for (let i = nodes.length - 1; i >= 0; i--) {
        nodes[i].parentNode = node;
        children.unshift(nodes[i]);
      }
    },
    insertBefore(child, ref) {
      child.parentNode = node;
      const idx = ref ? children.indexOf(ref) : -1;
      if (idx >= 0) children.splice(idx, 0, child);
      else children.push(child);
    },
    after(...nodes) {
      if (!node.parentNode) return;
      const idx = node.parentNode.children.indexOf(node);
      for (let i = 0; i < nodes.length; i++) {
        nodes[i].parentNode = node.parentNode;
        node.parentNode.children.splice(idx + 1 + i, 0, nodes[i]);
      }
    },
    replaceChildren(...nodes) {
      children.length = 0;
      node.append(...nodes);
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    decode() { return Promise.resolve(); },
    querySelector(sel) { return node.querySelectorAll(sel)[0] || null; },
    querySelectorAll(sel) {
      const out = [];
      const parts = sel.trim().split(/\s+/);
      const matchSimple = (el, token) => {
        let rest = token;
        const tagMatch = rest.match(/^[a-z0-9-]+/i);
        if (tagMatch) {
          if (el.tagName !== tagMatch[0].toUpperCase()) return false;
          rest = rest.slice(tagMatch[0].length);
        }
        const idMatch = rest.match(/#([a-z0-9_-]+)/i);
        if (idMatch && el.id !== idMatch[1]) return false;
        const clsMatches = [...rest.matchAll(/\.([a-z0-9_-]+)/gi)].map(m => m[1]);
        for (const c of clsMatches) if (!el.classList.contains(c)) return false;
        return true;
      };
      const directChild = parts.includes('>');
      if (directChild) {
        const [parentSel, childSel] = sel.split('>').map(s => s.trim());
        const parents = node.querySelectorAll(parentSel);
        for (const p of parents) for (const c of p.children) if (matchSimple(c, childSel)) out.push(c);
        return out;
      }
      const walk = (cur, ancestors) => {
        for (const child of cur.children) {
          if (matchSimple(child, parts[parts.length - 1])) {
            let pIdx = parts.length - 2;
            for (let a = ancestors.length - 1; a >= 0 && pIdx >= 0; a--) {
              if (matchSimple(ancestors[a], parts[pIdx])) pIdx--;
            }
            if (pIdx < 0) out.push(child);
          }
          walk(child, [...ancestors, child]);
        }
      };
      walk(node, [node]);
      return out;
    }
  };
  return node;
}

function buildResultModalDom(doc, won = true) {
  const modal = makeNode('div', { id: 'modal', classes: ['modal', 'result-modal'] }, doc);
  const body = makeNode('div', { classes: ['modal-body'] }, doc);
  const hero = makeNode('div', { classes: won ? ['result-hero'] : ['result-hero', 'defeat'] }, doc);
  const sym = makeNode('div', { classes: ['result-symbol'] }, doc); sym.textContent = '✦';
  const h2 = makeNode('h2', {}, doc); h2.textContent = won ? '胜利' : '失败';
  const p = makeNode('p', {}, doc); p.textContent = won ? 'VICTORY' : 'DEFEAT';
  hero.append(sym, h2, p);

  const stats = makeNode('div', { classes: ['result-stats'] }, doc);
  for (const label of ['击杀', '对战时长', '推塔']) {
    const cell = makeNode('div', {}, doc);
    const sm = makeNode('small', {}, doc); sm.textContent = label;
    cell.append(sm);
    stats.append(cell);
  }

  const table = makeNode('table', { classes: ['result-table'] }, doc);
  for (const team of ['blue', 'red']) {
    const tbody = makeNode('tbody', { classes: [team] }, doc);
    for (let i = 0; i < 5; i++) {
      const tr = makeNode('tr', { classes: team === 'blue' && i === 0 ? ['you'] : [] }, doc);
      const th = makeNode('th', {}, doc); th.textContent = `Hero ${team}-${i}`;
      const tdItems = makeNode('td', {}, doc);
      const tdKda = makeNode('td', {}, doc);
      tr.append(th, tdItems, tdKda);
      for (let m = 0; m < 3; m++) {
        const tdM = makeNode('td', { classes: ['result-meter'] }, doc);
        const span = makeNode('span', {}, doc);
        const bar = makeNode('i', {}, doc);
        span.append(bar);
        tdM.append(span);
        tr.append(tdM);
      }
      const tdBadge = makeNode('td', {}, doc);
      tr.append(tdBadge);
      tbody.append(tr);
    }
    table.append(tbody);
  }
  body.append(hero, stats, table);
  modal.append(body);
  return modal;
}

function buildScoreboardModalDom(doc) {
  const modal = makeNode('div', { id: 'modal', classes: ['modal', 'scoreboard-modal'] }, doc);
  const body = makeNode('div', { classes: ['modal-body'] }, doc);
  const content = makeNode('div', { id: 'board-content' }, doc);
  fillBoardContent(doc, content);
  body.append(content);
  modal.append(body);
  return { modal, content };
}

function fillBoardContent(doc, content) {
  content.replaceChildren();
  const head = makeNode('div', { classes: ['sb-head'] }, doc);
  content.append(head);
  for (const team of ['blue', 'red']) {
    const heading = makeNode('div', { classes: ['team-heading', team] }, doc);
    const table = makeNode('table', { classes: ['score-table'] }, doc);
    const tbody = makeNode('tbody', {}, doc);
    for (let i = 0; i < 5; i++) {
      const tr = makeNode('tr', {}, doc);
      const tdHero = makeNode('td', { classes: team === 'blue' && i === 0 ? ['you'] : [] }, doc);
      const tdLvl = makeNode('td', {}, doc);
      const tdKda = makeNode('td', {}, doc);
      const tdCs = makeNode('td', {}, doc);
      const tdItems = makeNode('td', { classes: ['score-items'] }, doc);
      const tdGold = makeNode('td', {}, doc); tdGold.textContent = String(10000 - i * 500);
      tr.append(tdHero, tdLvl, tdKda, tdCs, tdItems, tdGold);
      tbody.append(tr);
    }
    table.append(tbody);
    content.append(heading, table);
  }
}

test('r146: computeMatchMvp selects winning MVP, losing SVP, peaks and handles tie-breakers & zero-activity safely', () => {
  const world = makeRichWorld('blue');
  const res = computeMatchMvp(world);
  assert.equal(res.mvp.id, 1, 'winning team top contributor wins MVP');
  assert.equal(res.mvp.team, 'blue');
  assert.equal(res.mvp.isMvp, true);
  assert.equal(res.mvp.tag, '推塔先锋');
  assert.equal(res.svp.id, 6, 'losing team top contributor wins SVP');
  assert.equal(res.svp.team, 'red');
  assert.equal(res.svp.isSvp, true);
  assert.deepEqual(res.peaks, { heroDamage: 28140, damageTaken: 31800, structureDamage: 6840 });
  assert.equal(res.rows.filter(r => r.isMvp).length, 1);
  assert.equal(res.rows.filter(r => r.isSvp).length, 1);

  // Flip winner to red -> MVP and SVP sides swap cleanly
  const redWin = computeMatchMvp(makeRichWorld('red'));
  assert.equal(redWin.mvp.team, 'red');
  assert.equal(redWin.mvp.id, 6);
  assert.equal(redWin.svp.team, 'blue');
  assert.equal(redWin.svp.id, 1);

  // Zero-activity finish does not emit bogus MVP or NaN
  const emptyWorld = {
    winner: 'blue',
    score: { blue: 0, red: 0 },
    entities: [
      makeHero({ id: 1, heroId: 'mage', name: '王昭君', team: 'blue', isPlayer: true }),
      makeHero({ id: 2, heroId: 'mage', name: '敌方王昭君', team: 'red' })
    ]
  };
  const emptyRes = computeMatchMvp(emptyWorld);
  assert.equal(emptyRes.mvp, null);
  assert.equal(emptyRes.svp, null);
  assert.ok(Number.isFinite(emptyRes.rows[0].score));
});

test('r146: scoreboardCompareModel computes opposing 100% ratios, gold lead and per-hero economy bars', () => {
  const world = makeRichWorld(null);
  const cmp = scoreboardCompareModel(world);
  assert.equal(cmp.kills.blue, 22);
  assert.equal(cmp.kills.red, 13);
  assert.equal(cmp.kills.bluePct + cmp.kills.redPct, 100);
  assert.equal(cmp.kills.lead, 'blue');
  assert.equal(cmp.kills.diff, 9);

  assert.equal(cmp.gold.blue, 48980);
  assert.equal(cmp.gold.red, 43480);
  assert.equal(cmp.gold.bluePct + cmp.gold.redPct, 100);
  assert.equal(cmp.gold.lead, 'blue');
  assert.equal(cmp.gold.diff, 5500);

  assert.equal(cmp.towers.blue, 7);
  assert.equal(cmp.towers.red, 2);
  assert.equal(cmp.towers.bluePct + cmp.towers.redPct, 100);

  assert.equal(cmp.maxGold, 11850);
  assert.equal(cmp.heroes.blue.length, 5);
  assert.equal(cmp.heroes.red.length, 5);
  assert.equal(cmp.heroes.blue[0].percent, 100);
  assert.equal(cmp.heroes.blue[0].isGoldLeader, true);
  assert.equal(cmp.heroes.red[0].isTeamLeader, true);
  assert.equal(cmp.heroes.red[0].isGoldLeader, false);

  // All-zero match produces balanced 50/50 ratios and 0% hero bars
  const zeroCmp = scoreboardCompareModel({ score: { blue: 0, red: 0 }, entities: [makeHero({ id: 1, team: 'blue' }), makeHero({ id: 2, team: 'red' })] });
  assert.equal(zeroCmp.kills.bluePct, 50);
  assert.equal(zeroCmp.gold.lead, 'even');
  assert.equal(zeroCmp.heroes.blue[0].percent, 0);
});

test('r146: decorateResultModal adds layered banner, MVP/SVP badges, dual stat bars, staggered animated meters idempotently', () => {
  const doc = { createElement: tag => makeNode(tag, {}, doc) };
  const world = makeRichWorld('blue');
  const modal = buildResultModalDom(doc, true);

  assert.equal(decorateResultModal(modal, world, id => `portrait://${id}`), true);
  assert.equal(decorateResultModal(modal, world, id => `portrait://${id}`), false, 'idempotent on second call');

  assert.ok(modal.classList.contains('is-victory'));
  assert.ok(!modal.classList.contains('is-defeat'));
  assert.equal(modal.querySelector('.result-hero h2').textContent, '胜利', 'preserves visual.test.mjs heading copy');
  assert.equal(modal.querySelectorAll('.result-banner-ornament .result-wing').length, 2);
  const strip = modal.querySelector('.result-mvp-strip');
  assert.ok(strip, 'MVP highlight strip injected into banner');
  assert.equal(strip.querySelector('.result-mvp-crest').textContent, 'MVP');
  assert.equal(strip.querySelector('.result-mvp-name').textContent, '程咬金 · 你');
  assert.equal(strip.querySelector('.result-mvp-kda').textContent, '9 / 2 / 8');

  // Dual comparison bars in kills & towers summary cells
  assert.equal(modal.querySelectorAll('.result-stats .r146-dual-bar').length, 2);

  // 10 staggered rows, 1 MVP badge, 1 SVP badge, 3 peak meters across columns
  const rows = modal.querySelectorAll('.result-table tbody tr');
  assert.equal(rows.length, 10);
  assert.equal(rows[0].style.getPropertyValue('--row-i'), '0');
  assert.equal(rows[9].style.getPropertyValue('--row-i'), '9');
  assert.equal(modal.querySelectorAll('.result-mvp').length, 1);
  assert.equal(modal.querySelectorAll('.result-svp').length, 1);
  assert.ok(rows[0].classList.contains('is-mvp'));
  assert.ok(rows[5].classList.contains('is-svp'));

  // Bar animation stagger delays & peak flags
  const firstMeters = rows[0].querySelectorAll('.result-meter');
  assert.equal(firstMeters[0].querySelector('i').style.getPropertyValue('--bar-delay'), '120ms');
  assert.equal(firstMeters[1].querySelector('i').style.getPropertyValue('--bar-delay'), '175ms');
  assert.equal(firstMeters[2].querySelector('i').style.getPropertyValue('--bar-delay'), '230ms');
  assert.ok(firstMeters[2].classList.contains('is-peak'), 'structureDamage peak marked');
  assert.ok(rows[1].querySelectorAll('.result-meter')[0].classList.contains('is-peak'), 'heroDamage peak marked');
  assert.ok(rows[3].querySelectorAll('.result-meter')[1].classList.contains('is-peak'), 'damageTaken peak marked');
  assert.equal(RESULT_BAR_ANIM_MS, 620);
  assert.equal(RESULT_ROW_STAGGER_MS, 28);
});

test('r146: decorateScoreboardModal adds team comparison strip, row gold bars and survives 0.25s innerHTML refresh without animation flicker', () => {
  const doc = { createElement: tag => makeNode(tag, {}, doc) };
  const world = makeRichWorld(null);
  const { modal, content } = buildScoreboardModalDom(doc);

  assert.equal(decorateScoreboardModal(modal, world, { animate: true }), true);
  assert.equal(decorateScoreboardModal(modal, world, { animate: true }), false, 'idempotent while content intact');
  assert.ok(content.classList.contains('r146-animate'), 'initial open animates comparison bars');
  assert.equal(content.querySelectorAll('.sb-compare-item').length, 3);
  assert.equal(content.querySelectorAll('.sb-gold-bar').length, 10);
  const tables = content.querySelectorAll('.score-table');
  assert.equal(tables[0].dataset.team, 'blue');
  assert.equal(tables[1].dataset.team, 'red');
  assert.ok(tables[0].querySelectorAll('tbody tr')[0].classList.contains('is-you'));
  assert.ok(tables[0].querySelectorAll('.sb-gold-bar')[0].classList.contains('is-leader'));

  // Simulate app.js updateScoreboard() wiping #board-content.innerHTML every 0.25s
  fillBoardContent(doc, content);
  assert.equal(content.querySelector('.sb-compare'), null);
  assert.equal(decorateScoreboardModal(modal, world, { animate: false }), true);
  assert.ok(!content.classList.contains('r146-animate'), '0.25s refresh does not replay entrance animation');
  assert.equal(content.querySelectorAll('.sb-compare-item').length, 3);
  assert.equal(content.querySelectorAll('.sb-gold-bar').length, 10);
});

test('r146: installMatchHud synchronizes scoreboard refreshes and consecutive result screens cleanly', () => {
  const observers = [];
  class FakeMutationObserver {
    constructor(cb) { this.cb = cb; this.targets = []; observers.push(this); }
    observe(target) { this.targets.push(target); }
  }
  const prevMO = globalThis.MutationObserver;
  globalThis.MutationObserver = FakeMutationObserver;
  try {
    const doc = {
      defaultView: {
        performance: { now: () => 1000 },
        navigator: { maxTouchPoints: 0 },
        matchMedia: () => ({ matches: false }),
        setTimeout: () => 1,
        clearTimeout: () => {}
      },
      createElement: tag => makeNode(tag, {}, doc),
      addEventListener: () => {}
    };
    const byId = {};
    const reg = (tag, id, classes = []) => {
      const n = makeNode(tag, { id, classes }, doc);
      if (id) byId['#' + id] = n;
      return n;
    };
    const battle = reg('section', 'battle');
    const hud = reg('div', 'hud');
    const overlay = reg('div', 'overlay'); overlay.hidden = true;
    const modal = reg('div', 'modal', ['modal']);
    const matchTime = reg('b', 'match-time');
    const tutorial = reg('div', 'tutorial'); tutorial.hidden = true;
    reg('strong', 'tutorial-title'); reg('span', 'tutorial-text'); reg('b', 'tutorial-steps');
    reg('small', 'tutorial-count'); reg('button', 'tutorial-next');
    const loading = reg('div', 'loading'); loading.hidden = true;
    reg('section', 'match-loading').hidden = true;
    reg('progress', 'loading-progress'); reg('b', 'loading-percent');
    reg('ul', 'loading-blue'); reg('ul', 'loading-red'); reg('p', 'loading-tip');
    const banner = reg('div', 'kill-banner', ['kill-banner']); banner.hidden = true;
    banner.append(reg('em', 'kb-first'), reg('b', 'kb-text'), reg('span', 'kb-killer'), reg('span', 'kb-victim'));
    reg('div', 'health-bar', ['hc-bar', 'hp']);
    doc.querySelector = sel => byId[sel] || null;

    const trigger = target => { for (const o of observers) if (o.targets.includes(target)) o.cb(); };
    const world = makeRichWorld(null);
    const game = { screen: 'battle', world, renderer: null };
    installMatchHud(doc, () => game, id => `p:${id}`);

    // Open live scoreboard
    const content = makeNode('div', { id: 'board-content' }, doc);
    fillBoardContent(doc, content);
    modal.className = 'modal scoreboard-modal';
    modal.replaceChildren(content);
    overlay.hidden = false;
    trigger(overlay);
    assert.ok(content.classList.contains('r146-animate'));
    assert.equal(content.querySelectorAll('.sb-compare-item').length, 3);

    // 0.25s live refresh while still open -> re-decorates without re-animating
    fillBoardContent(doc, content);
    trigger(modal);
    assert.ok(!content.classList.contains('r146-animate'));
    assert.equal(content.querySelectorAll('.sb-compare-item').length, 3);

    // Close modal -> transitions to Victory result screen
    overlay.hidden = true;
    trigger(overlay);
    game.world = makeRichWorld('blue');
    const vicDom = buildResultModalDom(doc, true);
    modal.className = 'modal result-modal';
    modal.replaceChildren(...vicDom.children);
    overlay.hidden = false;
    trigger(overlay);
    assert.ok(modal.classList.contains('is-victory'));
    assert.equal(modal.querySelectorAll('.result-mvp').length, 1);

    // Close and open Match 2 Defeat result screen -> resets and decorates cleanly
    overlay.hidden = true;
    trigger(overlay);
    game.world = makeRichWorld('red');
    const defDom = buildResultModalDom(doc, false);
    modal.className = 'modal result-modal';
    modal.replaceChildren(...defDom.children);
    overlay.hidden = false;
    trigger(overlay);
    assert.ok(modal.classList.contains('is-defeat'));
    assert.ok(!modal.classList.contains('is-victory'));
    assert.equal(modal.querySelector('.result-mvp-name').textContent, '敌方程咬金');
  } finally {
    globalThis.MutationObserver = prevMO;
  }
});

test('r146: hud.css has balanced braces, closes trailing portrait media before GAP-294, preserves translucency (<=0.72) and r101/r138', () => {
  const css = read('hud.css');
  const hudJs = read('hud.js');

  // 1. Balanced braces across entire hud.css (fixes pre-existing unclosed portrait @media at L1014)
  let depth = 0;
  let gap294Depth = -1;
  for (const line of css.split('\n')) {
    if (line.includes('/* GAP-294')) gap294Depth = depth;
    for (const ch of line) {
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
    }
  }
  assert.equal(depth, 0, 'hud.css braces must balance to 0');
  assert.equal(gap294Depth, 0, 'GAP-294 settlement rules must sit at top-level CSS (not trapped in portrait @media)');

  // 2. r146 selectors & keyframes present
  const r146Block = css.slice(css.indexOf('/* r146:'));
  assert.ok(r146Block.length > 0, 'r146 CSS section present');
  for (const token of [
    '.result-modal .result-hero',
    '.result-banner-ornament',
    '.result-mvp-strip',
    '.result-mvp',
    '.result-svp',
    '.r146-dual-bar',
    '.sb-compare',
    '.sb-gold-bar',
    '.scoreboard-modal .score-table[data-team="blue"] tbody tr:hover',
    '.scoreboard-modal .score-table[data-team="red"] tbody tr:hover',
    '.result-table tbody.blue tr:hover',
    '.result-table tbody.red tr:hover',
    '@keyframes r146-bar-grow',
    '@keyframes r146-banner-in'
  ]) {
    assert.ok(r146Block.includes(token), `r146 CSS includes ${token}`);
  }

  // 3. Unified translucency: result & scoreboard modal surfaces stay <= 0.72 alpha
  for (const sel of ['.overlay:has(.result-modal),\n.overlay:has(.scoreboard-modal)', '.modal.result-modal', '.modal.scoreboard-modal']) {
    const idx = r146Block.indexOf(sel);
    assert.ok(idx >= 0, `found rule for ${sel}`);
    const body = r146Block.slice(idx, r146Block.indexOf('}', idx));
    const bgMatch = body.match(/background\s*:([^;]+)/);
    assert.ok(bgMatch, `${sel} declares translucent background`);
    const alphas = [...bgMatch[1].matchAll(/rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*(\d*\.?\d+)\s*\)/g)].map(m => Number(m[1]));
    assert.ok(alphas.length > 0, `${sel} uses rgba translucency`);
    assert.ok(alphas.every(a => a <= 0.72), `${sel} background alphas <= 0.72: ${alphas}`);
  }

  // 4. Reduced-motion block covers r146 animations and remains before trailing portrait block
  const trailingPortrait = css.indexOf('#hud:has(#guide-arrow:not([hidden]),#tutorial:not([hidden])) .fps');
  const rmIdx = css.lastIndexOf('@media(prefers-reduced-motion:reduce)');
  assert.ok(rmIdx > 0 && rmIdx < trailingPortrait);
  const rmBlock = css.slice(rmIdx, css.indexOf('}', rmIdx + 40) + 1);
  assert.ok(rmBlock.includes('.result-table .result-meter i') && rmBlock.includes('.sb-gold-bar i'));

  // 5. Terminology guard
  assert.doesNotMatch(hudJs, /治疗/);
  assert.doesNotMatch(hudJs, /评分/);
});
