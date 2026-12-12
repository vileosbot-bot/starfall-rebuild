# r117 选人/结算/设置样式精细化 · 交接（DONE）
request-id: starfall-polish-r117-select-style-20261213
基线：polish-batch-20261213-0002 ｜ 状态：**DONE**（未操作 Git，待总管验收合批）

## 白名单改动
- `dist/style.css`：保留 L1–45 不动，末尾追加 `/* r117: ... */` 区块（高特异度覆盖其后加载的 `hud.css`，零 `!important`），统一选人/结算/设置三屏为半透明毛玻璃+金边（对齐 HUD），修复 `hud.css` L988 未闭合 `@media(orientation:portrait)` 导致横屏结算全失效的问题，全交互按钮/控件热区≥44px，优化横竖屏对齐、零遮挡、字号层级与长文案防溢出。
- `tests/select-result-settings-style.test.mjs`（新增）：CSS 花括号闭合与旧契约守卫、≥44px 热区、毛玻璃统一、横竖屏结算与长文案防溢出单测 + Playwright 浏览器几何用例。
- `tests/visual.test.mjs`：L237 难度按钮高度断言从 `b.h <= 42` 同步为 `b.h >= 44 && b.h <= 48`。
- `docs/shots/r117-{before,after}-{select,result,settings}-{844x390,390x844}.png`：12 张 1:1 实寸改前/改后对比截图（Firefox 162 Headless BiDi），已逐张肉眼核验。
- `REPORT.md`：末尾追加完整 r117 报告节（含原版参考缺席说明、根因、截图清单、验证数据与 `DONE`）。
- 未触碰 `dist/hud.css`、`dist/index.html` 与任何 JS 文件。

## 验证摘要
- `npm run check` & `node --check tests/visual.test.mjs`：通过。
- 定点单文件测试（6 份）：21 pass / 0 fail / 3 skip（Playwright 留 CI）；未跑全量/visual/character。
- Firefox 162 BiDi 实测（844×390 / 390×844 / 960×540）：全部按钮/控件≥44px、零行溢出、超长文案压力测试溢出 0px。
- CI 注意：选人页毛玻璃与 44px 热区调整会引起 `tests/visual-baseline/select.png` 有意视觉漂移，需按策略确认/更新基线。

DONE
