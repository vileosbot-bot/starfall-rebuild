# BRIEF-POLISH-R6-UI 报告：打磨循环第 6 轮——UI diff 与修复

- 分支：`polish-r6-ui`（基线 `main` HEAD `d696689dc35591415f2e184890d16ba463367498`，PR #15 合并后）
- 原版参考（只读分析，绝不进 Git）：`~/workspace/goals/1-1/tracks/visual-refine-01/orig-ref/index.html`
- 允许改动范围：`dist/app.js`、`dist/hud.css`、`tests/visual.test.mjs`、`tests/hud.test.mjs`、`REPORT.md`
- 实际改动文件：`dist/app.js`、`dist/hud.css`、`tests/visual.test.mjs`、`REPORT.md`
- 禁区守约：未触碰 `dist/sim.js`、`dist/index.html`、`dist/hud.js`、`dist/controls.js`、`dist/touch.js`、`dist/render3d.js`、`dist/glkit.js`、`dist/models3d.js`、`tests/sim.test.mjs`、`tests/streak-announce.test.mjs`；未操作 Git；未修改 `tests/visual-baseline/` 与 `docs/shots/`（5 张 960×540 视觉基线全部在阈值内，其中受播报行影响的 `dead.png` 全量回归实测 `mean 0.882 / bad 0.57%`，目视清晰无缺陷，无需重拍）。

---

## 基线与最终回归总览

| 阶段 | `npm run check` | `npm test` | 详情 |
|---|---|---|---|
| **改动前（基线）** | 通过（exit 0） | **88 项：88 通过 / 0 失败 / 0 跳过**（764.5s） | 5 张视觉基线全过：`title` `mean 0.077 / bad 0.00%`、`select` `0 / 0.00%`、`spawn` `0.286 / 0.19%`、`river` `0.011 / 0.00%`、`dead` `0.485 / 0.22%` |
| **改动后（最终）** | 通过（exit 0） | **89 项：89 通过 / 0 失败 / 0 跳过**（395.1s；基线 88 项 + 新增 1 项浏览器回归） | 5 张视觉基线全过：`title` `mean 0.045 / bad 0.00%`、`select` `0 / 0.00%`、`spawn` `0 / 0.00%`、`river` `0.011 / 0.00%`、`dead` `0.882 / 0.57%` |

---

## 一、UI 差异表（对照 `orig-ref/index.html` 核实）

| 项 | 原版文案 / 布局（`orig-ref/index.html`） | 现值（改动前 `dist/app.js` / `dist/hud.css`） | 结论 |
|---|---|---|---|
| **1. 播报流缺少击杀者/助攻/受害者头像、剑形图标与队伍渐变底** | `orig-ref/index.html:8861-8888`：`.sf-hud__feed` 右置纵向对齐（`align-items: flex-end; gap: 5u`）；播报行 `.sf-hud__kf` 使用 `--tone` 按队伍着色（友方 `77, 163, 255`、敌方 `255, 93, 93`，涉及玩家 `.is-me` 右端及上下亮边），双层右端渐变底 + 右侧 3px 色条；英雄击杀行渲染 26u 圆形头像（`.sf-hud__face`，阵亡受害者 `.is-dead` 灰度压暗）、最多 4 个 17u 重叠助攻小头像（`.sf-hud__kf-assists`，`margin-left: -4u`）、15u 剑形击杀图标（`.sf-hud__kf-ico`）；塔/史诗野怪行使用文字 + 图标。 | `dist/app.js:300` 仅创建 `div.feed-row` 并直接写 `row.textContent = e.text`，无击杀者头像、无受害者头像、无助攻头像组、无剑形图标；`dist/hud.css:133-134` 的 `.killfeed` 未右对齐，`.feed-row` 仅有单层暗蓝渐变底与 2px 右边框，无队伍色调渐变底及头像/图标样式。 | **属实，本轮优先修**（保留现有 `e.text` 文案；`e.assists \|\| []` 防御性渲染；塔/野怪/无击杀者行保持纯文字；保证 844×390 / 667×375 / 740×360 / 800×600 / 960×540 / 1280×720 零重叠） |
| **2. 连杀 / 终结播报事件 `announce` 无界面显示接线** | `orig-ref/index.html:8573-8630` 及 `E2` 表：`first_blood` / `double_kill` / `triple_kill` / `quadra_kill` / `penta_kill` / `killing_spree` / `unstoppable` / `legendary` / `shutdown` 均经播报中心展示。逻辑路本轮在 `sim.js` 中新增 `{type:'announce', key, text, team}` 事件契约。 | `dist/app.js:299-307` 事件循环仅处理 `kill`、`tower`、`level`、`purchase`、`start`，缺少 `e.type === 'announce'` 分支，`announce(e.text)` 不会被触发。 | **属实，本轮顺带修**（在 `dist/app.js` 补 `if(e.type==='announce'&&e.text)announce(e.text);` 并补合成事件断言） |
| **3. 选人页难度说明措辞差异** | `orig-ref/index.html`：`hh.easy/normal/hard` 描述偏向具体 AI 行为（如“敌人反应慢、技能不准…”）。 | `dist/app.js:126`：“对手更宽容，适合第一次来到星陨高原”等三段简介。 | 语义准确、无错字/误导，属风格偏好，**本轮不修** |
| **4. 标题页 / 选人页 / 底部英雄卡 / 操作说明 / 记分板与结算其余界面** | 已核对标题页、选人五英雄卡与 8 项属性、被动详情、自身范围技能「半径 X 米」、G 技能「疗伤」、王昭君「法强」、844×390 击杀横幅与播报防叠层等。 | 前 5 轮均已修齐且有自动化回归守护，未见新增错字、遮挡或溢出。 | 正常，**本轮不修** |

---

## 二、本轮修复项

### 修复项 1：播报流补齐击杀者/助攻/受害者头像、剑形图标与队伍渐变底

1. **原版依据**：
   - `orig-ref/index.html:8861-8888`：`.sf-hud__feed` 右置纵向排列（`align-items: flex-end`）；`.sf-hud__kf` 以 `--tone` 区分敌我队伍、双层右端渐变底 + 右侧 3px 色条、涉及玩家 `.is-me` 高亮；英雄击杀行含 26u 圆形击杀者/受害者头像（受害者 `.is-dead` 灰度压暗）、17u 负边距重叠助攻头像组（`.sf-hud__kf-assists`）、15u 剑形图标（`.sf-hud__kf-ico`）。
2. **根因**：
   - `dist/app.js:300` 原播报循环直接以纯文本构建 `div.feed-row`（`row.textContent = e.text`），未解析 `e.killerId` / `e.victimId` / `e.assists` 也未插入图标；
   - `dist/hud.css:133-134` 仅有基础渐变底，缺少头像、重叠助攻组、剑图标、队伍色调渐变及多视口紧凑宽度限制。
3. **改动文件与行号**：
   - `dist/app.js:259-278`：新增 `feedFace(hero, cls)` 与 `buildFeedRow(e)`：
     - 通过 `world.getEntity(id)` 解析 `e.killerId`、`e.victimId` 与 `e.assists`（防御性判断 `Array.isArray(e.assists)`，缺失时按空数组处理，不触碰 `sim.js`）；
     - 复用现成 `portrait(hero.heroId)`（`portraits.js` 的 `portraitURL`）渲染击杀者头像、最多 4 个助攻小头像与灰度阵亡受害者头像；
     - 复用 `portraits.js` 现成的 `iconSVG('sword', { size: 15, color: 'currentColor' })` 作为中间剑形图标（未拷原版美术、未新增图片资源）；
     - 保留原有 `e.text` 文案原样输出在 `.feed-text` 中；
     - 塔/野怪播报行及无击杀者的英雄阵亡行保持纯文字 `row.textContent = e.text`，不画头像；
     - 击杀者、受害者或助攻者为玩家本人时自动追加 `.is-me` 高亮类。
   - `dist/app.js:320`：事件循环改用 `const row = buildFeedRow(e)`。
   - `dist/hud.css:133-149`：`.killfeed` 增加 `align-items: flex-end; max-width: min(300px, 24vw)`；为 `.feed-row` 增加 `--tone` 队伍色渐变底（蓝 `77,163,255` / 红 `255,93,93`）、3px 右色条、`.is-me` 亮绿描边，并实现 `.feed-face`（`clamp(19px, calc(26 * var(--u)), 26px)`）、`.feed-assists .feed-face`（`clamp(13px, calc(17 * var(--u)), 17px)`、`margin-left: -4px` 重叠）、`.feed-ico`（`clamp(12px, calc(15 * var(--u)), 15px)`）、`.feed-text` 单行省略保护。
   - `dist/hud.css:269-283`：矮横屏（`max-height: 530px`）收紧 `.killfeed` `max-width: min(220px, 24.5vw)`、行高 20px（头像 16px、助攻 12px、剑图标 11px）；中窄桌面横屏（`min-height: 531px` 且 `max-width: 900px`）收紧 `max-width: min(200px, 21.5vw)`（头像 17px、助攻 13px、剑图标 12px）。
   - `dist/hud.css:342-346`：竖屏（`orientation: portrait`）下适配紧凑头像/图标尺寸与 `max-width: min(220px, 100%)`。
4. **回归用例**：
   - `tests/visual.test.mjs:348-438`：新增 `killfeed portraits, assists, sword icon, tower plain row and announce wiring across viewports`，在 `844×390` / `960×540` / `1280×720` 下通过 `w._event(...)` + `s.hud()` 注入合成 `kill` 事件（含 `killerId` / `victimId` / 2 名 `assists` / `firstBlood`）与 `tower` 事件，断言：
     - 击杀行保留原文 `首杀 · 荆轲 击败 李广`，渲染击杀者头像、受害者头像、2 个负边距重叠助攻头像与剑形 SVG 图标，且尺寸均可见；
     - 塔播报行保持纯文字 `蓝方摧毁红方中路一塔`，无头像/图标元素；
     - 播报列与击杀横幅、右上状态栏、`#flash` 按钮真实 bounding box 零交叠；
   - 原有 6 视口（`844×390` / `667×375` / `740×360` / `800×600` / `960×540` / `1280×720`）`kill banner and killfeed layout` 用例全部继续通过。
5. **多视口实测像素与目视核验（4 行播报含 2 助攻首杀 + 1 助攻我方 + 1 助攻敌方 + 推塔）**：

| 视口 | `.kill-banner` | `.killfeed`（4 行含头像与助攻） | `.hud-top-right` / `#flash` | 结果与安全余量 |
|---|---|---|---|---|
| **844×390** | `x[290.5..553.5] y[90..130]` | `x[636.9..836] y[46..131]`（单行 20px） | `topRight y[10..40]` / `flash y[173.3..222.7]` | **零重叠**，`banner↔feed` 间距 **83.4px**，`feed↔#flash` 间距 **42.3px**，2 助攻首杀全文完整无截断 |
| **667×375** | `x[202..465] y[90..130]` | `x[495.6..659] y[46..131]` | `flash y[158.3..207.7]` | **零重叠**，`banner↔feed` 间距 **30.6px**，`feed↔#flash` 间距 **27.3px** |
| **740×360** | `x[238.5..501.5] y[90..130]` | `x[550.7..732] y[46..131]` | `flash y[143.3..192.7]` | **零重叠**，`banner↔feed` 间距 **49.2px**，`feed↔#flash` 间距 **12.3px** |
| **800×600** | `x[260..540] y[108..152.4]` | `x[564..736] y[68..171.2]` | `topRight y[10..57]` / `flash y[381.1..431.1]` | **零重叠**，`banner↔feed` 间距 **24.0px** |
| **960×540** | `x[300..660] y[108..152]` | `x[676.5..896] y[68..186.1]`（单行 27.5px） | `topRight y[10..57]` / `flash y[323.3..372.7]` | **零重叠**，`banner↔feed` 间距 **16.5px**（相对最长横幅 `663.5` 留 13px），目视确认 4 行全文均无截断；`dead.png` 基线差 `mean 0.882 / bad 0.57%` |
| **1280×720** | `x[458..822] y[108..160.9]` | `x[948.1..1216] y[68..207.4]`（单行 34px） | `topRight y[10..57]` / `flash y[462..521.8]` | **零重叠**，`banner↔feed` 间距 **126.1px**，头像 26px / 助攻 17px / 剑图标 15px 清晰对齐 |

---

### 修复项 2：连杀 / 终结播报事件 `announce` 接线至 `#announcement`

1. **原版依据与逻辑路契约**：
   - 逻辑路本轮在 `dist/sim.js` 新增 `{ type: 'announce', key, text, team }` 事件（`key` 覆盖 `first_blood` / `double_kill` / `triple_kill` / `quadra_kill` / `penta_kill` / `killing_spree` / `unstoppable` / `legendary` / `shutdown`）。
2. **根因**：
   - `dist/app.js` 原事件循环未监听 `e.type === 'announce'`，导致逻辑路发出的连杀/终结播报不会在 `#announcement` 显示。
3. **改动文件与行号**：
   - `dist/app.js:323`：新增 `if(e.type==='announce'&&e.text)announce(e.text);`（沿用现有 `announce()`，本轮不加音效、未改 `dist/sim.js`）。
4. **回归用例**：
   - `tests/visual.test.mjs:348-438`：在 `844×390` / `960×540` / `1280×720` 下注入合成事件 `{ type: 'announce', key: 'triple_kill', text: '荆轲 三杀', team: 'blue' }`，断言 `#announcement` 显示文本 `荆轲 三杀` 且带有 `.show` 类；目视截图确认文本居中显示且与击杀横幅无重叠。

---

## 三、未修的差异

- **选人页难度说明措辞**：原版与复刻版用词风格略有不同，但现文案语义清晰准确、无错字或误导，属风格偏好，本轮不改。
- **连杀/终结播报视觉升级与音效**：原版采用带左右双头像与强度分级的 `.sf-hud__banner` 大横幅并配独立连杀音效；本轮按简报范围仅完成 `#announcement` 文本接线（不加音效、不改大横幅结构）。

---

## 四、未解决 / 待总管定清单

- **与逻辑路集成验证**：本 worktree 的 `dist/sim.js` 仍为旧基线（尚未产生 `kill.assists` 字段与 `announce` 事件）；UI 路已按 `Array.isArray(e.assists)` 防御性实现并通过合成事件回归验证，请总管在逻辑路与 UI 路合并后验证端到端联调（助攻头像实际出现、连杀/终结事件实际触发 `#announcement`）。
- **视觉基线**：5 张基线（`title` / `select` / `spawn` / `river` / `dead`）全部通过阈值（`dead.png` 全量回归 `mean 0.882 / bad 0.57%`），无需重拍 `tests/visual-baseline/` 或 `docs/shots/`。
