import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HUD_TRANSLUCENCY_TIERS, skillCooldownDisplay, SKILL_CLUSTER_LAYOUT } from '../dist/hud.js';

const read = name => readFileSync(new URL('../dist/' + name, import.meta.url), 'utf8');
const css = read('hud.css');

const r105Idx = css.indexOf('/* r105:');
const r129Idx = css.indexOf('/* r129:');
const lockIdx = css.indexOf('#battle.is-locked #battlefield');

function extractRgbaAlphas(text) {
  return [...text.matchAll(/rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*(\d*\.?\d+)\s*\)/g)].map(m => Number(m[1]));
}

test('r129: CSS block sits after r105 and before #battle.is-locked (outside trailing portrait media)', () => {
  assert.ok(r105Idx > 0, 'r105 section present');
  assert.ok(r129Idx > r105Idx, 'r129 section follows r105');
  assert.ok(r129Idx < lockIdx, 'r129 section precedes battle lock & unclosed portrait media');
});

test('r129: HUD translucency audit closes residual opaque overlays within unified tier ceilings', () => {
  assert.deepEqual(HUD_TRANSLUCENCY_TIERS, {
    ambientMaxAlpha: 0.60,
    alertMaxAlpha: 0.68,
    modalMaxAlpha: 0.78,
  });

  const block = css.slice(r129Idx, lockIdx);
  const ambientSelectors = [
    '.skill-cluster .sk small',
    '.sf-hud__sk-pips>i',
    '.fps',
    '.channel .channel-bar',
    '.killfeed .feed-row',
    '.killfeed .feed-face',
    '.kb-face',
    '.announcement',
  ];
  for (const sel of ambientSelectors) {
    const escaped = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = block.match(new RegExp(`${escaped}\\{([^}]+)\\}`));
    assert.ok(m, `r129 rule exists for ${sel}`);
    const bg = m[1].match(/background\s*:([^;]+)/);
    assert.ok(bg, `${sel} declares translucent background`);
    const alphas = extractRgbaAlphas(bg[1]);
    assert.ok(alphas.length > 0, `${sel} uses rgba() background`);
    assert.ok(
      alphas.every(a => a <= HUD_TRANSLUCENCY_TIERS.ambientMaxAlpha),
      `${sel} alphas stay <= ${HUD_TRANSLUCENCY_TIERS.ambientMaxAlpha}: ${alphas}`
    );
  }

  // Alert / transient surfaces (including previously 0.96 opaque .mana-tip & 0.92 .death-ring)
  for (const sel of ['.sk.is-mana.pressed .mana-tip.is-warn', '.kill-banner', '.kill-banner.ally', '.sk.is-mana .sk-face']) {
    const escaped = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = block.match(new RegExp(`${escaped}\\{([^}]+)\\}`));
    assert.ok(m, `r129 alert rule exists for ${sel}`);
    const bg = m[1].match(/background\s*:([^;]+)/);
    assert.ok(bg, `${sel} declares translucent background`);
    const alphas = extractRgbaAlphas(bg[1]);
    assert.ok(alphas.length > 0 && alphas.every(a => a <= HUD_TRANSLUCENCY_TIERS.alertMaxAlpha),
      `${sel} alphas stay <= ${HUD_TRANSLUCENCY_TIERS.alertMaxAlpha}: ${alphas}`);
  }

  // Death ring inner disk lowered from 0.92 -> <= 0.68
  const deathRing = block.match(/\.death-ring\{([^}]+)\}/);
  assert.ok(deathRing, 'r129 .death-ring rule present');
  const innerAlpha = Number(deathRing[1].match(/radial-gradient\(circle,rgba\(\s*8,\s*13,\s*31,\s*(\d*\.?\d+)\)/)?.[1]);
  assert.ok(innerAlpha > 0 && innerAlpha <= HUD_TRANSLUCENCY_TIERS.alertMaxAlpha, `death ring inner disk alpha <= 0.68 (${innerAlpha})`);

  // Live Tab scoreboard modal lowered from 0.88 -> <= 0.78
  const board = block.match(/\.scoreboard-modal\{([^}]+)\}/);
  assert.ok(board, 'r129 .scoreboard-modal rule present');
  const boardAlpha = extractRgbaAlphas(board[1])[0];
  assert.ok(boardAlpha > 0 && boardAlpha <= HUD_TRANSLUCENCY_TIERS.modalMaxAlpha, `scoreboard alpha <= 0.78 (${boardAlpha})`);
});

test('r129: skillCooldownDisplay formats 1-3 digit & sub-second cooldowns and keeps 3-digit summoners inside 0.84*sk circle', () => {
  assert.deepEqual(skillCooldownDisplay(0, 10), { active: false, text: '', digits: 0, ratio: 0, fontScale: 0.38 });
  assert.deepEqual(skillCooldownDisplay(0.04, 10), { active: false, text: '', digits: 0, ratio: 0, fontScale: 0.38 });

  const sub = skillCooldownDisplay(0.78, 30);
  assert.equal(sub.active, true);
  assert.equal(sub.text, '0.8');
  assert.equal(sub.digits, 3);
  assert.equal(sub.fontScale, 0.38);

  const flash = skillCooldownDisplay(107.4, 110, { summoner: true });
  assert.equal(flash.active, true);
  assert.equal(flash.text, '108');
  assert.equal(flash.digits, 3);
  assert.equal(flash.fontScale, 0.28);

  // Geometric fit check: approximate width of 3 tabular digits (~0.62em each) fits cleanly inside inner circle diameter
  const summonerDiameter = SKILL_CLUSTER_LAYOUT.buttons.flash.diameter;
  const approx3DigitWidth = 3 * 0.62 * flash.fontScale;
  assert.ok(approx3DigitWidth < summonerDiameter * 0.72, `3-digit summoner CD (${approx3DigitWidth.toFixed(3)}*sk) clears inner circle (${(summonerDiameter * 0.72).toFixed(3)}*sk)`);

  // CSS contract matches fontScale, high-contrast halo, z-index > pips, and non-overlapping mana-tip placement
  const block = css.slice(r129Idx, lockIdx);
  assert.match(block, /\.skill-cluster \.sk \.cooldown\{[^}]*z-index:4[^}]*font-size:calc\(var\(--sk\) \* var\(--sk-d,1\) \* \.38\)/);
  assert.match(block, /\.skill-cluster :is\(\.sk-flash,\.sk-heal,\.sk-recall\) \.cooldown\{[^}]*font-size:calc\(var\(--sk\) \* \.28\)/);
  assert.match(block, /\.skill-cluster \.sk-skill \.cooldown\{padding-bottom:14%\}/);
  assert.match(block, /\.sk\.is-mana \.sk-face\{[^}]*border-color:rgba\(110,204,255,\.94\)/);
  assert.match(block, /\.skill-cluster \.sk\.sk-skill\.is-mana::after\{[^}]*z-index:5/);
  assert.match(block, /\.skill-cluster \.sk-e\.is-mana\.pressed \.mana-tip\.is-warn\{[^}]*bottom:calc\(100% \+ var\(--sk\) \* 1\.32\)/);
});

test('r129: killfeed is click-through, banners & fallback announcement clear central viewport, and bottom stack de-overlaps', () => {
  const block = css.slice(r129Idx, lockIdx);
  assert.match(block, /\.killfeed\{pointer-events:none\}/);
  // Preserve the visual-scene red center hue and translucent alpha.
  assert.match(block, /\.kill-banner\{[^}]*rgba\(216,53,44,\.54\) 50%/);

  // Desktop landscape banner & bottom stack
  const desktop = block.match(/@media\(orientation:landscape\) and \(min-height:531px\)\{([\s\S]*?)\n\}/)?.[1] || '';
  assert.ok(desktop.length > 0, 'desktop landscape r129 media block present');
  assert.match(desktop, /\.objective\{top:calc\(max\(8px,env\(safe-area-inset-top\)\) \+ 58px \+ 4px \* var\(--obj-scale,1\)\)/);
  assert.match(desktop, /\.tutorial-pill\{top:calc\(max\(8px,env\(safe-area-inset-top\)\) \+ 64px \+ 34px \* var\(--obj-scale,1\)\)\}/);
  assert.match(desktop, /\.kill-banner\{[^}]*\+ 64px \+ 34px \* var\(--obj-scale,1\)/);
  assert.match(desktop, /\.announce-banner-wrap\{top:calc\(max\(8px,env\(safe-area-inset-top\)\) \+ 62px \+ 34px \* var\(--obj-scale,1\)\)\}/);
  assert.match(desktop, /#hud\.has-kill-banner \.announce-banner-wrap[^}]*\+ 110px \+ 34px \* var\(--obj-scale,1\)/);
  assert.match(desktop, /\.announcement\{top:calc\(max\(8px,env\(safe-area-inset-top\)\) \+ 102px \+ 34px \* var\(--obj-scale,1\)/);
  assert.match(desktop, /\.buffs\{bottom:calc\(max\(6px,env\(safe-area-inset-bottom\)\) \+ 82px\)\}/);
  assert.match(desktop, /\.sf-hud__tips\{bottom:calc\(max\(6px,env\(safe-area-inset-bottom\)\) \+ 112px\)\}/);
  assert.match(desktop, /\.toast\{bottom:calc\(max\(8px,env\(safe-area-inset-bottom\)\) \+ 154px\)\}/);

  // Short landscape phone banner & bottom stack
  const mobile = block.match(/@media\(orientation:landscape\) and \(max-height:530px\)\{([\s\S]*?)\n\}/)?.[1] || '';
  assert.ok(mobile.length > 0, 'short landscape r129 media block present');
  assert.match(mobile, /\.tutorial-pill,\.kill-banner\{top:calc\(max\(6px,env\(safe-area-inset-top\)\) \+ 54px \+ 28px \* var\(--obj-scale,1\)\)\}/);
  assert.match(mobile, /#hud\.has-kill-banner \.announce-banner-wrap[^}]*\+ 88px \+ 28px \* var\(--obj-scale,1\)/);
  assert.match(mobile, /\.announcement\{top:calc\(max\(6px,env\(safe-area-inset-top\)\) \+ 84px \+ 28px \* var\(--obj-scale,1\)/);
  assert.match(mobile, /\.buffs\{bottom:calc\(max\(4px,env\(safe-area-inset-bottom\)\) \+ 63px\)\}/);
  assert.match(mobile, /\.sf-hud__tips\{bottom:calc\(max\(4px,env\(safe-area-inset-bottom\)\) \+ 90px\)\}/);
  assert.match(mobile, /\.toast\{bottom:calc\(max\(6px,env\(safe-area-inset-bottom\)\) \+ 130px\)\}/);
});
