# r146 结算与战报界面（已完成）

- request-id：`starfall-polish-r146-settle-ui-20261213`；基线：`polish-r138-hud-feedback`；未改 `dist/app.js` / `dist/index.html`，未操作 Git。
- 改动文件：
  - `dist/hud.js`：
    1. 新增纯模型 `computeMatchMvp(world)`、`scoreboardCompareModel(world)` 及常亮 `RESULT_BAR_ANIM_MS=620`、`RESULT_ROW_STAGGER_MS=28`，计算胜方 MVP、败方 SVP、单列峰值标签、双队击杀/经济/推塔对比比例与单人经济占比。
    2. 新增 `decorateResultModal` / `decorateScoreboardModal` 与 `installSettleAndBoard` 接入 `installMatchHud`，在 `#overlay`/`#modal` 边界无侵入增强：胜负横幅翼饰与 MVP 焦点条、摘要双侧对比条、表格行错峰入场与 MVP/SVP 徽章、数据条延迟增长与列峰值高亮；实时战报顶部三项对比条、单行经济对比条，兼容 0.25s `innerHTML` 刷新不闪烁。
  - `dist/hud.css`：
    1. 修复基线 L1014 未闭合 `@media(orientation:portrait){`（括号深度归零），恢复横屏桌面下 `/* GAP-294 · 结算 */` 生效。
    2. 新增 r146 胜负横幅层次（星芒徽章/双翼/流光/胜负色调分化）、MVP/SVP 徽章、数据条缩放动画、战报与结算蓝/红/玩家行悬停反馈、双队对比条与单行经济条，并将 `.result-modal`/`.scoreboard-modal` 及对应 `.overlay` 统一为半透明口径（背景 alpha 0.58–0.72，与 r101/r129/r138 一致不回退）；reduced-motion 规则归入尾部竖屏 `@media` 之前。
  - `tests/settle-ui-r146.test.mjs`：新增 6 组定点单测（MVP/SVP 与零活动边界、对比条模型、结算与战报装饰幂等与刷新不闪烁、`installMatchHud` 联动、CSS 括号平衡与半透明契约）。
  - `docs/shots/r146-*-{before,after}.png`：5 组（10 张）headless Firefox 改前/改后对比截图（1280×720 胜/负结算、1280×720 实时战报悬停、844×390 横屏结算、390×844 竖屏战报）。
- 验证：`npm run check` 退出 0；`tests/settle-ui-r146.test.mjs`（6/6）及 12 个相关单文件测试合计 113 项全部通过（0 失败 0 跳过）。

DONE
