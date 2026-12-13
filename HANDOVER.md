# r129 HUD 细节打磨 · 交接（DONE · 2026-12-13）
request-id: starfall-polish-r129-hud-polish-20261213 ｜ 基线: polish-batch-20261213-0002
状态：**DONE**（本地实现、6 视口实测、8 张改前/改后对比截图、定点测试与 REPORT.md 汇总均已落盘；未触碰 Git）。

## 白名单改动
- `dist/hud.js`：新增 `HUD_TRANSLUCENCY_TIERS` 与 `skillCooldownDisplay` 纯函数契约，原导出零改动。
- `dist/hud.css`：在 `/* r105:` 后、`#battle.is-locked` 前新增单一 `/* r129:` 区块（零回退 r101/r105）：
  1. 全面半透明统一：关闭 `.mana-tip`（`0.96→0.68`）、`.death-ring` 内盘（`0.92→0.66`）、`.scoreboard-modal`（`0.88→0.76`）、`.kb-face`（`0.78→0.54`）、`.kill-banner`（`.56–.62→.44–.54`）、`.announce-banner`（`.60→.52`）、`.sk small`/pips/`.fps`/`.channel` 等残留不透明/偏暗层。
  2. 冷却与缺蓝可读性：冷却字号按 `--sk-d` 缩放（主技能 `0.38`、召唤师 `0.28`，闪现 `108` 彻底无裁切），提至 `z-index: 4` 并避开 pips，增四向描边与暗心遮罩；缺蓝面冰蓝高亮 + 清晰水滴 + `.mana-tip` 悬浮技能弧上方不挡键。
  3. 视野防遮挡：`#killfeed` 全局 `pointer-events: none`；`#announcement` 上移出中央视野；桌面/矮横屏收紧横幅叠放（`844×390` `46.3%→38.2%`、`667×375` `51.8%→39.8%`、`1280×720` `31.8%→26.9%`，6 视口全 `disjoint=true`）；修复 `#buffs` 与 `#hero-card`/`#opening-tips`/`.toast` 重叠。
- `tests/hud-polish-r129.test.mjs`（新增 4 项单测）；`dist/index.html` 无需改动。
- `docs/shots/r129-{before,after}-{desktop,mobile}-{hud,banners}-*.png`（8 张已目视复核）。
- `REPORT.md` 末尾已追加本轮节与 DONE 汇总。

## 本地验证（Node v18.19.1）
- `npm run check`：通过（15/15）。
- 14 份相关 HUD 单文件测试：**112 通过 / 0 失败 / 3 跳过**（缺 Playwright 留 CI）；未跑全量/visual/character，未动 Git。
- 验收注意：因 HUD 半透明与横幅纵距优化，CI `visual.test.mjs` 基线像素可能产生预期正向漂移，6 视口布局 `disjoint` 已实测全绿。

DONE
