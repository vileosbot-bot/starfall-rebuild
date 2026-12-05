# BRIEF-POLISH-R5-UI 报告：打磨循环第 5 轮——UI diff 与修复

- 分支：`polish-r5-ui`（基线 `main` HEAD `d95b5eadeda9f7271a8ddc03026ddc3b7c367954`，PR #13 合并后）
- 原版参考（只读，绝不进 Git）：`~/workspace/goals/1-1/tracks/visual-refine-01/orig-ref/index.html`、`orig-ref/game-only.js`
- 允许改动范围：`dist/hud.css`、`tests/hud.test.mjs`、`tests/visual.test.mjs`、`REPORT.md`
- 实际改动文件：`dist/hud.css`、`tests/visual.test.mjs`、`REPORT.md`
- 禁区守约：未触碰 `dist/sim.js`、`dist/app.js`、`dist/index.html`、`dist/hud.js`、`dist/controls.js`、`dist/touch.js`、`dist/render3d.js`、`dist/glkit.js`、`dist/models3d.js`、`tests/sim.test.mjs`、`tests/passive-detail.test.mjs`；未操作 Git；未修改 `tests/visual-baseline/` 与 `docs/shots/`（5 张 960×540 视觉基线零回归）。

---

## 基线与最终回归总览

| 阶段 | `npm run check` | `npm test` | 详情 |
|---|---|---|---|
| **改动前（基线）** | 通过（exit 0） | **85 项：85 通过 / 0 失败 / 0 跳过**（648.2s） | 5 张视觉基线全过：`title` `mean 0.044 / bad 0.00%`、`select` `0 / 0.00%`、`spawn` `0.452 / 0.46%`、`river` `0.011 / 0.00%`、`dead` `0.485 / 0.22%` |
| **改动后（最终）** | 通过（exit 0） | **86 项：86 通过 / 0 失败 / 0 跳过**（306.6s；基线 85 项 + 新增 1 项浏览器布局回归） | 5 张视觉基线全过：`title` `mean 0.047 / bad 0.00%`、`select` `0 / 0.00%`、`spawn` `0 / 0.00%`、`river` `0.011 / 0.00%`、`dead` `0 / 0.00%` |

---

## 一、UI 差异表（原版对照 + 改动前多视口浏览器实测复现）

复现方法：使用 `tests/browser-harness.mjs` 启动无头 Chromium，冻结对局并在同帧通过真实仿真 `w._kill(...)` + `s.hud()` 触发 4 次英雄击杀（含首杀、双杀与玩家击杀，构造 4 行 `#killfeed .feed-row` 含最长行 `首杀 · 王昭君 击败 程咬金`，同时测量常规横幅 `你 击杀了 敌方王昭君` 与最长首杀横幅 `首杀 + 我方王昭君 击杀了 敌方程咬金`），推完 CSS 动画至稳态后读取 `getBoundingClientRect()`。

| 项 | 原版文案 / 布局（`orig-ref/index.html`） | 现值（改动前实测） | 结论 |
|---|---|---|---|
| **1. 矮横屏 `.kill-banner` 与 `.killfeed` 布局及播报列碰撞（844×390 及相近矮横屏）** | `.sf-hud__feed` 贴右缘 `right: var(--hud-r)`（不给不存在的队友条留空）；`.sf-hud__banner` `min-width: min(300u, 80vw)`（按视口高度 `u` 缩放，390px 高时约 162px） | **`844×390`（主测，safe-area=0）**：`.kill-banner` `x[242..602] y[90..130]`（360×40），`.killfeed` `x[649..780] y[68..183]`（131×115，`team-strip:none`），`#flash` `x[775.9..812.8] y[173.3..222.7]`。`banner ∩ feed` 在 0 安全区下无交叠（间距 47px，若带 iPhone 刘海 `safe-area-inset-right ≥ 59px` 或播报达 `max-width:220px` 时会逼近/叠层），且 **`.killfeed` 第 4 行（`row[3]` `y[158..183]`）直接与 `#flash` 叠层 `4.1×9.7px`**。<br>**`740×360`**：`.kill-banner` `x[190..550] y[90..130]` vs `.killfeed` `x[545..676] y[68..183]` -> **`banner ∩ feed` 叠层 `5.0×40px`**（`row[0]` 5×3、`row[1]` 5×25、`row[2]` 5×2），且 **`feed ∩ #flash` 叠层 `4.1×39.7px`**。<br>**`667×375`**：`.kill-banner` `x[153.5..513.5] y[90..130]` vs `.killfeed` `x[472..603] y[68..183]` -> **`banner ∩ feed` 叠层 `41.5×40px`**（`row[0]` 41.5×3、`row[1]` 41.5×25、`row[2]` 41.5×2），且 **`feed ∩ #flash` 叠层 `4.1×24.7px`**。<br>**`812×375`**：`banner ∩ feed` 无交叠（间距 31px），但 **`feed ∩ #flash` 叠层 `4.1×24.7px`**。 | **属实，本轮必修** |
| **2. 800×600（4:3 桌面横屏）`.kill-banner` 与 `.killfeed` 瞬态叠层** | 原版横幅与播报流按缩放单位 `u` 紧凑排布且贴右缘，不互遮 | **`800×600`（抽查发现）**：`.kill-banner` 常规 `x[220..580] y[108..154.4]`（360×46.4）、最长首杀 `x[210.9..589.1]`（378.1×46.4）；`.killfeed` `x[571.2..736] y[68..207]`（164.8×139，`team-strip:flex`）。**`banner ∩ feed` 叠层 `8.8×46.4px`（最长 `17.9×46.4px`）**——`row[1]`（`y[104..135]`）叠 `8.8×27px` / `17.9×27px`，`row[2]`（`y[140..171]`）叠 `8.8×14.4px` / `17.9×14.4px`。 | **属实，本轮一并修**（不影响 960×540 视觉基线） |
| **3. 960×540 / 1280×720 / 390×844 击杀横幅与播报** | — | **`960×540`**：`banner x[300..660]`（最长 `296.5..663.5`）vs `feed x[731.2..896]`，间距 71.2px / 67.7px，无交叠。<br>**`1280×720`**：`banner x[460..820]`（最长 `421.4..858.6`）vs `feed x[1051.2..1216]`，间距 231.2px / 192.6px，无交叠。<br>**`390×844`**：flex 文档流 `order:3` / `order:4` 纵向排列，无交叠。 | 无缺陷，保持零回归 |

---

## 二、本轮修复项

### 修复项 1：矮横屏（`max-height: 530px`）与中窄横屏（`800×600`）`.kill-banner` 与 `.killfeed` 防叠层及播报列归位

1. **原版依据**：
   - `orig-ref/index.html` 中 `.sf-hud__feed` 直接对齐右缘（`right: var(--hud-r)`）紧接右上状态栏下方，`.sf-hud__banner` 使用按视口缩放的紧凑下限 `min-width: min(300u, 80vw)`，不会在矮横屏或 800px 宽屏上横向撑宽到与右侧播报列撞车。
2. **根因**：
   - **矮横屏（`max-height: 530px`）**：
     - `dist/hud.css:133` 为 `.killfeed` 写了桌面基准 `top: calc(max(10px, env(safe-area-inset-top)) + 58px); right: calc(max(10px, env(safe-area-inset-right)) + 54px)`（为左侧 `.hud-top-right` 42px 高和右侧 40px 宽的 `.team-strip` 留空），且覆盖了 `dist/style.css:13` 的 `.killfeed{top:50px}`。
     - `dist/hud.css:222` 在 `@media(max-height:530px)` 下隐藏了 `.team-strip{display:none}`，`dist/hud.css:246-253` 又把 `.hud-top-right` 压缩到 `right: 8px`、高 `30px`（底缘 `y=40`），但遗漏了同步回收 `.killfeed` 的 `+54px` 右偏与 `+58px` 顶偏，导致播报列无故左偏 56px、下偏 22px（第 4 行向下撞进 `#flash` 技能按钮）。
     - 同时 `.kill-banner` 沿用桌面 `min-width: min(70vw, 360px)`，在 `740×360`、`667×375` 等矮横屏上横向右缘直接压进左偏的 `.killfeed`。
     - 注意：实测证明矮横屏下**不能**采取“把播报列下移到横幅下方”的方案——横幅底缘已到 `y=130`，而 `#flash` 技能键顶缘在 `y=143.3`（740×360）至 `173.3`（844×390），下移播报列会直接压住技能键；回收右上角空隙并将横幅适度收窄才是对核心布局零侵入的最小方案。
   - **中窄桌面横屏（`800×600`）**：
     - `800×600`（`min-height: 531px`, `max-width: 900px`）下 `.team-strip` 显示、`feed` 右缘固定在 `736px`，宽 `164.8px`（`x[571.2..736]`），而 `.kill-banner` `min-width: 360px`（最长首杀达 `378.1px`，右缘 `580..589.1px`），导致第 2、3 行播报与横幅横向重叠 `8.8..17.9px`。
3. **改动文件与行号**：
   - `dist/hud.css:221`（`@media(max-height:530px)`）：将 `.kill-banner` 调整为 `min-width:min(46vw,240px);gap:7px;padding:4px 12px;font-size:clamp(12px,2.2vmin,16px)`。
   - `dist/hud.css:254-255`（`@media(max-height:530px) and (orientation:landscape)`）：新增 `.killfeed{top:calc(max(10px,env(safe-area-inset-top)) + 36px);right:max(8px,env(safe-area-inset-right));gap:3px;max-width:min(220px,30vw)}` 与 `.killfeed .feed-row{padding:3px 8px}`，与 `.hud-top-right` 右缘对齐（`right: 8px`）并紧贴其下方（`top: 46px`），4 行播报总高由 115px 收紧至 93px（底缘 `y=139`，净离所有矮横屏 `#flash` 顶缘）。
   - `dist/hud.css:258-261`：新增 `@media(orientation:landscape) and (min-height:531px) and (max-width:900px)`，收紧中窄桌面横屏下的 `.kill-banner`（`min-width:min(44vw,280px);gap:7px;padding:5px 12px;font-size:clamp(12px,2vmin,14px)`）与 `.killfeed .feed-row`（`font-size:11px;padding:5px 8px`）；因条件为 `max-width:900px`，完全不触及 `960×540` 视觉基线与 `1280×720`。
4. **回归用例**：
   - `tests/visual.test.mjs:276-346`：新增浏览器布局回归用例 `kill banner and killfeed layout: no overlap with each other, top-right bar or flash button across viewports`，在 `844×390`、`667×375`、`740×360`、`800×600`、`960×540`、`1280×720` 共 6 个视口下真实模拟 4 次击杀（同时渲染 `#kill-banner` 与 4 行 `#killfeed .feed-row`，并覆盖最长首杀文案 `首杀 + 我方王昭君 击杀了 敌方程咬金`），断言真实 bounding box 满足：
     - `#kill-banner`（常规及最长）与 `#killfeed` 及全部 4 行 `.feed-row` 互不交叠；
     - `#killfeed` 不压住 `.hud-top-right` 也不压住 `#flash` 技能键；
     - `#kill-banner` 不压住 `#objective` 与 `#mini-wrap`；
     - 全部元素落在视口内且无页面报错。
5. **修复前后实测像素对比**：

| 视口 | 改动前 `.kill-banner` / `.killfeed` 与重叠 | 改动后 `.kill-banner`（常规 / 最长） | 改动后 `.killfeed`（4 行） | 改动后结果与安全余量 |
|---|---|---|---|---|
| **844×390** | `banner x[242..602]`，`feed x[649..780] y[68..183]`；`feed ∩ #flash` **重叠 4.1×9.7px** | `x[302..542]` / `x[265.1..578.9]` `y[90..130]` | `x[699..836] y[46..139]` | **零重叠**：`banner↔feed` 间距 **157px / 120.1px**（即使 59px 刘海或 220px 满宽播报仍留 37–61px 余量）；`feed↔#flash` 纵向间距 **34.3px**；`topRight↔feed` 间距 **6px** |
| **740×360** | `banner ∩ feed` **重叠 5.0×40px**（row 0/1/2）；`feed ∩ #flash` **重叠 4.1×39.7px** | `x[250..490]` / `x[213.1..526.9]` `y[90..130]` | `x[595..732] y[46..139]` | **零重叠**：`banner↔feed` 间距 **105px / 68.1px**；`feed↔#flash` 间距 **4.3px** |
| **667×375** | `banner ∩ feed` **重叠 41.5×40px**（row 0/1/2）；`feed ∩ #flash` **重叠 4.1×24.7px** | `x[213.5..453.5]` / `x[176.6..490.4]` `y[90..130]` | `x[522..659] y[46..139]` | **零重叠**：`banner↔feed` 间距 **68.5px / 31.6px**；`feed↔#flash` 间距 **19.3px** |
| **640×360** | — | `x[200..440]` / `x[163.1..476.9]` `y[90..130]` | `x[495..632] y[46..139]` | **零重叠**：`banner↔feed` 间距 **55px / 18.1px**；`feed↔#flash` 间距 **15.5px** |
| **812×375** | `feed ∩ #flash` **重叠 4.1×24.7px** | `x[286..526]` / `x[249.1..562.9]` `y[90..130]` | `x[667..804] y[46..139]` | **零重叠**：`banner↔feed` 间距 **141px / 104.1px**；`feed↔#flash` 间距 **19.3px** |
| **896×414 / 932×430** | 无重叠 | `x[328..568]` / `x[346..586]` | `y[46..139]` 贴右缘 | **零重叠**，播报列与右上栏右缘对齐 |
| **800×600** | `banner ∩ feed` **重叠 8.8×46.4px**（最长 **17.9×46.4px**，row 1/2） | `x[260..540]` / `x[240.7..559.3]` `y[108..152.4]` | `x[587.1..736] y[68..187]` | **零重叠**：`banner↔feed` 间距 **47.1px / 27.8px**（`760×580` 下仍余 27.1px / 8.8px） |
| **960×540** | 无重叠（基线视口） | `x[300..660]` / `x[296.5..663.5]` `y[108..152]` | `x[731.2..896] y[68..207]` | **零变化、零回归**（5 张视觉基线全过，`dead.png` `mean 0 / bad 0.00%`） |
| **1280×720** | 无重叠 | `x[460..820]` / `x[421.4..858.6]` `y[108..160.9]` | `x[1051.2..1216] y[68..207]` | **零变化、零回归** |
| **390×844** | 无重叠 | flex `order:3` | flex `order:4` | **零变化、零回归** |

---

## 三、未修的差异

本轮任务范围仅限 `dist/hud.css` 与 `tests/hud.test.mjs` / `tests/visual.test.mjs`，实测核对后：
- 经前 4 轮打磨与本轮修复，标题页、选人页及对局 HUD 在矮横屏、4:3 桌面、960×540、1280×720、竖屏下均已无可见遮挡、溢出或错位，未发现需继续硬改的 CSS 布局缺陷。
- 原版 `.sf-hud__kf`（右侧播报流）带有击杀者/助攻者/被击杀者小头像与图标，而当前复刻版 `.killfeed .feed-row` 为纯文字行：属于交互结构与 DOM 差异（需改 `dist/app.js` 与 `dist/hud.js`，超出本轮纯 CSS 范围且非可读性缺陷），本轮不改动。

---

## 四、未解决 / 待总管定清单

- 无阻塞项。5 张视觉基线（`title` / `select` / `spawn` / `river` / `dead`）像素未漂移，无需重拍 `tests/visual-baseline/` 或 `docs/shots/`。
- 全量 `npm run check` 与 `npm test`（86/86 通过）均已验收完毕，可直接交总管合并。
