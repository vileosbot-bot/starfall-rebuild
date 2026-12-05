# BRIEF-POLISH-R4-UI 报告：打磨循环第 4 轮——UI diff 与修复

- 分支：`polish-r4-ui`（基线 `main` HEAD `a8260f32d24e4669410320c4923925e2baf68a3c`，PR #11 合并后）
- 原版参考（只读，绝不进 Git）：`~/workspace/goals/1-1/tracks/visual-refine-01/orig-ref/index.html`、`orig-ref/game-only.js`
- 允许改动范围：`dist/index.html`、`dist/hud.css`、`dist/style.css`、`dist/hud.js`、`dist/app.js`、`tests/hud.test.mjs`、`tests/visual.test.mjs`、`tests/visual-baseline/title.png`、`docs/shots/01-title.png`、`REPORT.md`
- 实际改动文件：`dist/hud.css`、`dist/app.js`、`tests/visual.test.mjs`、`tests/visual-baseline/title.png`、`docs/shots/01-title.png`、`REPORT.md`
- 禁区守约：未触碰 `dist/sim.js`、`dist/controls.js`、`dist/touch.js`、`dist/render3d.js`、`dist/glkit.js`、`dist/models3d.js`；未动 Git（无提交、无建分支、无推送）；其余 4 张视觉基线（`select` / `spawn` / `river` / `dead`）与其余 10 张 `docs/shots/` 截图均未重拍。

---

## 基线与最终回归总览

| 阶段 | `npm run check` | `npm test` | 详情 |
|---|---|---|---|
| **改动前（基线）** | 通过（exit 0） | **82 项：82 通过 / 0 失败 / 0 跳过**（679.1s） | 5 张视觉基线全过：`title` `mean 0.025 / bad 0.00%`、`select` `0 / 0.00%`、`spawn` `0.309 / 0.21%`、`river` `0.011 / 0.00%`、`dead` `0 / 0.00%` |
| **改动并重拍 `title` 后（最终）** | 通过（exit 0） | **83 项：83 通过 / 0 失败 / 0 跳过**（318.1s） | 新增 1 项标题页多视口布局回归测试 + 扩展 960×540 标题页与选人页断言；5 张视觉基线全过：`title` `mean 0.065 / bad 0.00%`（仅重拍此张）、`select` `0 / 0.00%`、`spawn` `0 / 0.00%`、`river` `0.009 / 0.00%`、`dead` `0 / 0.00%` |

---

## 一、UI 差异表（逐项对照原版核实）

| 序号 | 核对项 | 原版文案 / 布局（`orig-ref/`） | 现值（改动前 `dist/`） | 结论 |
|---|---|---|---|---|
| 1 | **960×540 标题页 `.home-caption` 与底部按钮 `.home-actions` 重叠** | `orig-ref/index.html:7970,8029,8044,8065`（`.sf-home`）：标题页采用 4 行 CSS Grid（`1.5fr / auto / 1fr / auto`）纵向排布 Logo、菜单与底栏，无 `.home-caption` 胶囊条；所有元素处于文档流，互不重叠。 | `dist/index.html:33,35,36` 含 `.home-actions`（操作说明 / 对战记录 / 设置）、`.home-caption`（`✦ 三路战场 · 五位英杰 · 推塔夺晶`）与 `.home-footer`。`dist/hud.css` 无 `.home-caption` 规则，但 `dist/style.css:4,9,11,12,13` 将 `.home-caption` 设为 `position:absolute`（默认 `bottom:calc(122 * var(--u))`，`max-width:1050px` 为 `bottom:15%`，仅 `max-height:530px` 横屏隐藏）。**Chromium 实测复现**：`960×540` 下 `.home-actions` `y: 391.8→442.8`，`.home-caption` `y: 425.0→459.0`（`bottom:81px`），`.home-footer` `y: 507.0→525.0` —— **`.home-caption` 与 `.home-actions` 实测重叠 `17.8px`**（遮挡底部三按钮下缘约 1/3），而 `.home-caption` 下方距 `.home-footer` 却闲置 `48.0px`；且 `1051×540` 重叠 `28.3px`、`1024×600` 重叠 `1.9px`、`1280×720` 间距仅 `0.4px`（几乎贴边）。 | **确认属实，本轮优先修复（修复项 1）** |
| 2 | **选人详情自身范围技能（`castType === 'self'`）范围标签写「距离」而非「半径」** | `orig-ref/index.html:7650`（`Y1`）：`n.type==="self" ? (n.radius>0 ? "半径 "+n.radius+" 米" : "") : "距离 "+n.range+" 米"`；自身范围技能（樊哙 E「拥盾怒目」、程咬金 R「抡圆了砍」）显示「半径 X 米」。 | `dist/app.js:102` 统一写死 `<span>距离 ${s.range} 米</span>`，导致「身边一圈」的樊哙 E（4.5 米）与程咬金 R（4.2 米）显示为「距离 4.5 米」「距离 4.2 米」，与施放方式语义不符。 | **确认属实，改动极小、零副作用，本轮修复（修复项 2）** |
| 3 | **选人详情被动图标不可点击查看说明** | `orig-ref/index.html:7915`：被动与 Q/E/R 同为可点击技能按钮，点击后在 `.sf-skilldesc` 展示被动完整数值与效果说明。 | `dist/app.js:102` 将被动渲染为不可点击的 `<span>`，`.passive-line` 仅显示 `被动 · {name}`；且 `dist/sim.js` 中 `HEROES[].passive` 仅有 `{ name, tags, values }` 而无 `description` 字段。 | **确认差异，本轮不修**（需联动 `sim.js` 补文案/新增交互，非错字或遮挡，记入未修差异/待总管定） |
| 4 | **各界面简体中文与核心文案核查** | 对照 `orig-ref/index.html` 核查标题页、选人页、操作说明、设置、商店、战况、结算、阵亡、目标横幅与新手引导文案。 | `dist/index.html`、`dist/app.js`、`dist/hud.js` 均无残留繁体字、无「治疗」残留；5 位英雄名/称号/技能名与基础 8 项属性、装备名与价格均与原版/已定口径一致；其余差异（标题页双开始按钮+对战记录、商店分类「移动」vs「鞋」、开局播报「全军出击」vs「对战开始」、4 维雷达图 vs 5 维、技能详情数值拼接详略）属复刻版既有设计或风格偏好。 | **核实无错字/误导性文案，不硬改** |
| 5 | **844×390 矮横屏击杀横幅与右上角击杀播报短时叠层** | `orig-ref/index.html` 击杀横幅与右侧击杀播报分层排版。 | 目视抽查 `docs/shots/09-phone-landscape.png`（844×390）可见瞬态首杀横幅（`.kill-banner`，3.8s）与右上角 `.killfeed`（6.5s）在右侧存在短时叠层；静态 HUD 元素无重叠。 | **暂不修**（瞬态叠层，记入未修差异交总管定） |

---

## 二、本轮修的 2 项

### 修复 1：标题页 `.home-caption` 纳入文档流并约束横屏中小高度排布，消除 960×540 重叠

- **原版依据**：`orig-ref/index.html:7970,8029,8044,8065`（`.sf-home`）采用流式 Grid 排布，所有标题页区块互不重叠；复刻版新增 `.home-caption` 胶囊条（原版未定义该元素，保留现有文案，仅修正其定位遮挡）。
- **根因**：`dist/style.css:4,9,11,12` 将 `.home-caption` 设为 `position:absolute` 并写死 `bottom:calc(122 * var(--u))` / `bottom:15%`，脱离 `.home` 的纵向 flex 居中流；在 540px–600px 横屏高度下（未触发 `max-height:530px` 隐藏），胶囊条向上顶入 `.home-actions` 按钮区下缘，同时胶囊条与 `.home-footer` 之间反而闲置大段空白。
- **改动文件与行号**：
  - `dist/hud.css:15-27`：
    - 将 `.home-caption` 改为正常文档流：`position:static; bottom:auto; margin-top:clamp(14px,calc(22 * var(--u)),26px)`（不覆盖 `dist/style.css:13` 在 `max-height:530px` 横屏下的 `display:none`）。
    - 在 `@media(min-height:531px)` 下为 `.home` 增加底部留白以避让绝对定位的 `.home-footer`（`padding-bottom:calc(max(15px,env(safe-area-inset-bottom)) + 34px)`），并将 `.home-logo` 负上边距由 `-70u` 缓和为 `-36u`。
    - 在 `@media(orientation:landscape) and (min-height:531px) and (max-height:640px)` 下收紧标题页纵向间距（`.home` `padding-top:16px` / `padding-bottom:+28px`、`.home-logo{margin-top:0}`、`.home-menu{margin-top:calc(20 * var(--u))}`、`.tutorial-toggle{margin:11px 0 15px}`、`.home-caption{margin-top:14px;padding:5px 16px}`）。
  - `tests/visual-baseline/title.png`：目视核验新截图无新增 UI 缺陷后，仅重拍受影响的 `title.png`（其余 4 张基线未动）。
  - `docs/shots/01-title.png`：通过 `node tests/tools-shots.mjs 01-title` 仅重拍标题页评审截图。
- **修前 vs 修后全视口像素数值实测对比（Chromium `getBoundingClientRect`）**：

| 视口 | 修前 `actions→caption` | 修后 `actions→caption` | 修前 `caption→footer` | 修后 `caption→footer` | 修后 `logo.top` / `footer.bottom` | 结论 |
|---|---|---|---|---|---|---|
| **`960×540`** | **`-17.8px`（重叠）** | **`+14.0px`** | `48.0px` | `37.2px` | `43.2px` / `525.0px` | 重叠完全消除，三者间距均衡 |
| **`1280×720`** | `0.4px`（几乎贴边） | **`+22.0px`** | `89.0px` | `90.9px` | `62.9px` / `705.0px` | 无回归，间距更舒展 |
| **`800×600`** | `6.4px` | **`+14.0px`** | `57.0px` | `71.4px` | `77.4px` / `585.0px` | 无回归，无裁切 |
| **`1024×600`** | **`-1.9px`（重叠）** | **`+14.0px`** | `57.0px` | `60.5px` | `66.5px` / `585.0px` | 重叠消除 |
| **`1050×540`** | **`-17.8px`（重叠）** | **`+14.0px`** | `48.0px` | `37.2px` | `43.2px` / `525.0px` | 重叠消除 |
| **`1051×540`** | **`-28.3px`（重叠）** | **`+14.0px`** | `58.5px` | `37.2px` | `43.2px` / `525.0px` | 越过 1050 断点也不再重叠 |
| **`844×390`**（矮横屏） | 隐藏（`actions→footer 34.9px`） | 隐藏（`actions→footer 34.9px`） | — | — | `28.9px` / `383.0px` | 与修前逐像素一致 |
| **`390×844`**（竖屏） | `100.0px` | **`+15.8px`** | `84.0px` | `182.9px` | `176.3px` / `829.0px` | 无重叠、无裁切 |

- **目视确认与 `title` 基线重拍数值变化**：
  - 重拍前已导出并逐张目视审阅 `960×540`、`1280×720`、`800×600`、`390×844` 四张候选标题页截图：金色宋体主标题、双开始按钮、`新手引导` 复选、`操作说明 / 对战记录 / 设置` 三按钮、`✦ 三路战场 · 五位英杰 · 推塔夺晶` 胶囊条与底栏均清晰完整、无遮挡、无裁切、无新增 UI 缺陷。
  - 仅重拍 `tests/visual-baseline/title.png` 与 `docs/shots/01-title.png`：
    - 修前 vs 旧基线：`mean 0.025 / bad 0.00%`
    - 修后 vs 旧基线：`mean 6.352 / bad 4.64%`（超出 `mean < 6` 阈值，源于 `.home-caption` 与菜单区垂直位置修正）
    - 修后 vs 新基线（不带 `UPDATE_VISUAL=1` 全量 `npm test`）：**`mean 0.065 / bad 0.00%`**（其余 4 张基线未重拍且全部 `mean ≤ 0.009 / bad 0.00%`）
- **回归用例**：
  - 扩展 `tests/visual.test.mjs:41-44`：在 960×540 视觉回归主用例中断言 `.home-logo` 顶缘不裁切、`.home-caption` 在 `.home-actions` 下方至少 8px、`.home-footer` 在 `.home-caption` 下方至少 8px 且不出底边。
  - 新增 `tests/visual.test.mjs:233-271`（`title layout: caption, bottom actions and footer stay separated without overlap or clipping across viewports`）：覆盖 `960×540`、`1280×720`、`800×600`、`1024×600`、`390×844`、`844×390` 六档视口。

### 修复 2：选人详情自身范围技能（`castType === 'self'`）改用「半径 X 米」

- **原版依据**：`orig-ref/index.html:7650`（`Y1`）：`n.type==="self" ? (n.radius>0 ? "半径 "+n.radius+" 米" : "") : "距离 "+n.range+" 米"`。
- **根因**：`dist/app.js:102` 的 `.skill-meta` 写死 `距离 ${s.range} 米`，未区分 `castType === 'self'` 的自身范围技能（樊哙 E「拥盾怒目」4.5 米、程咬金 R「抡圆了砍」4.2 米）。
- **改动文件与行号**：
  - `dist/app.js:102`：将 `<span>距离 ${s.range} 米</span>` 改为 `<span>${s.castType==='self'?'半径':'距离'} ${s.range} 米</span>`（不影响 `select.png` 基线，因默认展示程咬金 Q `cone` 仍为 `距离 5.5 米`）。
- **回归用例**：
  - 扩展 `tests/visual.test.mjs:222-229`：在 960×540 选人页依次点击程咬金 R（`半径 4.2 米`）、樊哙 E（`半径 4.5 米`）与樊哙 Q（`距离 7.5 米`）验证语义区分正确。
- **验证结果**：`npm run check` 通过（exit 0），`npm test` 83/83 全部通过（含 `selection layout` 新增的 3 条距离/半径断言与 `title layout` 6 档视口断言）。

---

## 三、未修的差异（查到了但本轮未取）

1. **选人详情被动技能图标不可点击查看详细说明**：`dist/sim.js` 的 `HEROES[].passive` 未提供 `description` 字段，且本轮禁碰 `sim.js`，不凭空编造文案或扩展交互。
2. **844×390 矮横屏 `.kill-banner` 与 `.killfeed` 右侧短时叠层**：仅在瞬态击杀横幅（3.8s）与击杀播报（6.5s）同时出现时短时叠层，静态 HUD 布局正常，本轮不额外改动战斗 HUD。
3. **风格与信息详略差异（不修）**：标题页双开始按钮与「对战记录」入口、选人页 4 维雷达图、缺少原版人物传记/推荐出装预览、商店分类「移动」vs「鞋」、开局播报「全军出击」vs「对战开始」。

---

## 四、未解决 / 待总管定清单

1. 是否在后续轮次为 `dist/sim.js` 补全 `HEROES[].passive.description`，并在选人页开放点击被动图标查看说明。
2. 是否需要针对 `844×390` 等极矮横屏调整 `.killfeed` / `.kill-banner` 的相对避让。
3. 单文件打包（`starfall-3d-single.html`）：本轮仅改动 `dist/` 源码、测试与标题页截图，合并后由总管统一重打包。
