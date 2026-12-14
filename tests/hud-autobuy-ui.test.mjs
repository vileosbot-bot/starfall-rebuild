import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { World } from '../dist/sim.js';
import {
  AUTOBUY_PILL_SEC,
  autoBuyModel,
  autoBuyNote,
  buildSteps,
  hudState,
  recentAutoPurchase,
  shopOffer
} from '../dist/hud.js';

const read = name => readFileSync(new URL('../dist/' + name, import.meta.url), 'utf8');
const app = read('app.js');
const css = read('hud.css');
const shopbarState = runInNewContext(
  app.slice(app.indexOf('function shopbarState('), app.indexOf('function updateShopbar(')) + '\nshopbarState',
  { buildSteps, shopOffer }
);

test('manual HUD recommendation expires at 10 seconds and only a new offer restarts it', () => {
  const label={textContent:''},button={hidden:true,dataset:{},classList:{toggle(){}},
    addEventListener(){},querySelector:()=>label};
  const quickButton={hidden:true};
  const ctx={world:{},quickButton,$:()=>button,iconSVG:()=>'',escape:String};
  runInNewContext(app.slice(app.indexOf("const autoBuyButton="),app.indexOf('function shopbarState(')),ctx);
  const update=(model,now)=>{ctx.updateAutoBuy(model,now);return !button.hidden;};
  const offer=(id,price=250)=>({item:{id,name:id},price,warn:true,tag:'推荐 · 可购买'});
  assert.equal(update(offer('boots'),0),true);
  assert.equal(update(offer('boots'),9999),true);
  assert.equal(update(offer('boots'),10000),false);
  assert.equal(update(offer('boots'),20000),false,'refresh must not restart the timer');
  assert.equal(update(offer('boots_guard',560),20000),true);
  assert.equal(update(offer('boots_guard',560),29999),true);
  assert.equal(update(offer('boots_guard',560),30000),false);
  assert.equal(update(null,31000),false);
  quickButton.hidden=false;
  assert.equal(update(offer('boots'),32000),false,'quick-buy takes precedence');
  assert.equal(update(offer('boots'),45000),false);
  quickButton.hidden=true;
  assert.equal(update(offer('boots'),45001),true,'timer starts on actual display');
  assert.equal(update(offer('boots'),55001),false);
  ctx.world={};
  assert.equal(update(offer('boots'),60000),true,'new match resets the display window');
  assert.equal(update({...offer('boots'),warn:false,tag:'已自动购买'},70000),true);
  assert.equal(update(null,70001),false);
});

function stepWorld(world, seconds, dt = 0.05) {
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps; i++) world.step(dt);
}

test('r101: autoBuyNote enabled copy aligns with original settings copy', () => {
  assert.deepEqual(autoBuyNote(true, null), {
    text: '金币够了自动购买推荐出装的下一件，阵亡时也会买',
    warn: false
  });
});

test('r101: transient auto-buy pill appears on real World auto-purchase and disappears after window', () => {
  const w = new World({ heroId: 'fighter', seed: 1122, noBots: true, noSpawns: true, autoBuy: true });
  const liveModel = () => {
    hudState(w, true);
    return autoBuyModel(shopbarState(w.player));
  };

  assert.equal(liveModel(), null, 'hidden before first auto-purchase');

  // Auto-buy triggers at ~0.5s for boots (250g from 300g start gold)
  stepWorld(w, 0.6);
  const boughtBoots = liveModel();
  assert.ok(boughtBoots, 'pill appears immediately after boots auto-buy');
  assert.equal(boughtBoots.item.id, 'boots');
  assert.equal(boughtBoots.tag, '已自动购买');
  assert.equal(boughtBoots.warn, false);
  assert.equal(boughtBoots.price, 250);

  // Advance past AUTOBUY_PILL_SEC while saving for blood_scythe (1800g)
  stepWorld(w, AUTOBUY_PILL_SEC + 0.2);
  assert.equal(liveModel(), null, 'permanent saving card is hidden while saving gold');

  // Earn enough gold for blood_scythe and let auto-purchase fire
  w.player.gold = 1800;
  stepWorld(w, 0.6);
  const boughtScythe = liveModel();
  assert.ok(boughtScythe, 'pill pops up on blood_scythe auto-buy');
  assert.equal(boughtScythe.item.id, 'blood_scythe');
  assert.equal(boughtScythe.tag, '已自动购买');
  assert.equal(boughtScythe.price, 1800);
  assert.equal(boughtScythe.warn, false);

  stepWorld(w, AUTOBUY_PILL_SEC + 0.2);
  assert.equal(liveModel(), null, 'pill auto-dismisses after window');
});

test('r101: auto-upgrade boots on full inventory shows 已自动升级 pill and manual buy does not trigger pill', () => {
  const w = new World({ heroId: 'tank', seed: 1122, noBots: true, noSpawns: true, autoBuy: false });
  w.player.gold = 300;
  assert.equal(w.command({ type: 'purchase', itemId: 'boots' }).ok, true);
  assert.equal(recentAutoPurchase(w), null, 'manual purchase must not trigger auto-buy pill');

  w.player.items = ['boots', 'thorn_mail', 'undying_heart', 'astral_staff', 'winter_scepter', 'void_crown'];
  w.player.gold = 600;
  w.command({ type: 'autoBuy', enabled: true });
  stepWorld(w, 0.6);
  hudState(w, true);
  const model = autoBuyModel(shopbarState(w.player));
  assert.ok(model, 'upgrade pill still appears when inventory is full');
  assert.equal(model.item.id, 'boots_guard');
  assert.equal(model.tag, '已自动升级');
  assert.equal(model.price, 560);
  assert.equal(model.warn, false);

  stepWorld(w, AUTOBUY_PILL_SEC + 0.2);
  hudState(w, true);
  assert.equal(autoBuyModel(shopbarState(w.player)), null, 'upgrade pill hides after window');
});

test('r101: CSS defines compact original-sized non-blocking pill and translucent HUD overlays', () => {
  const block = css.slice(css.indexOf('/* r101:'));
  assert.ok(block.length > 0, 'r101 CSS section present');
  // Original-aligned pill sizing, position, pointer-events and entrance animation
  assert.match(block, /#hud-autobuy\.sf-hud__autobuy:not\(\[hidden\]\)[\s\S]*?position:relative/);
  assert.match(block, /height:max\(40px,calc\(44 \* var\(--u\)\)\)/);
  assert.match(block, /padding:0 calc\(13 \* var\(--u\)\) 0 calc\(4 \* var\(--u\)\)/);
  assert.match(block, /#hud-autobuy\.sf-hud__autobuy:not\(\.is-warn\)\{[^}]*pointer-events:none/);
  assert.match(block, /#hud-autobuy\.sf-hud__autobuy:not\(\.is-warn\)\{[^}]*rgba\(64,48,14,\.62\)/);
  assert.match(block, /@keyframes autobuy-pill-in/);
  assert.match(block, /#quick-buy:not\(\[hidden\]\) \+ #hud-autobuy\.sf-hud__autobuy\{display:none\}/);
  // Mobile compact pill sizing
  assert.match(block, /@media\(max-width:760px\),\(max-height:530px\)\{[\s\S]*?height:36px/);

  // Unified HUD translucency: every major overlay background uses rgba alpha <= 0.72
  for (const selector of [
    '.minimap', '.shopbar', '.scorebar', '.objective', '.tutorial-pill',
    '.hud-top-right .kda', '.hud-top-right .gold-chip', '.hud-top-right .icon-button',
    '.sf-hud__tips', '.toast-item', '.hero-card-hud', '.vstick', '.sk-face',
    '.killfeed .feed-row'
  ]) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const rule = block.match(new RegExp(`${escaped}\\{([^}]+)\\}`));
    assert.ok(rule, `r101 translucency rule for ${selector}`);
    const bgDecl = rule[1].match(/background\s*:([^;]+)/);
    assert.ok(bgDecl, `${selector} declares translucent background`);
    const alphas = [...bgDecl[1].matchAll(/rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*(\d*\.?\d+)\s*\)/g)].map(m => Number(m[1]));
    assert.ok(alphas.length > 0, `${selector} background uses rgba`);
    assert.ok(alphas.every(a => a <= 0.72), `${selector} background alphas stay translucent: ${alphas}`);
  }
});
