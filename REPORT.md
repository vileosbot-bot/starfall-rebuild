# BRIEF-POLISH-R2-UI 报告：打磨循环第 2 轮——UI diff 与修复

- 分支：`polish-r2-ui`（基线 `main` HEAD `44827a5474046c0152402e26d7c53384992c2064`，PR #7 合并后）
- 原版参考（只读）：`~/workspace/goals/1-1/tracks/visual-refine-01/orig-ref/index.html`、`orig-ref/game-only.js`
- 允许改动范围：`dist/index.html`、`dist/hud.css`、`dist/style.css`、`dist/hud.js`、`dist/app.js`（本轮仅改文案字符串，不改逻辑）、`tests/hud.test.mjs`、`tests/visual.test.mjs`、`REPORT.md`
- 实际改动文件：`dist/index.html`、`dist/app.js`（仅文案字符串）、`dist/hud.css`、`tests/hud.test.mjs`、`tests/visual.test.mjs`、`REPORT.md`
- 禁区守约：未触碰 `dist/sim.js`、`dist/controls.js`、`dist/touch.js`、`dist/render3d.js`、`dist/glkit.js`、`dist/models3d.js`；未动 Git；未动 `tests/visual-baseline/` 与 `docs/shots/`。

---

## 一、UI 差异表（3 项逐项核实）

| 序号 | 核对项 | 原版文案 / 布局（`orig-ref/`） | 现值（改动前 `dist/`） | 结论 |
|---|---|---|---|---|
| 1 | **G 技能统一叫「疗伤」** | `orig-ref/game-only.js:1`（`ea.heal`）：`name:"疗伤"`、`brief:"5 秒内回三成血和蓝"`、`desc:"5 秒内持续回复共 30% 最大生命与 30% 最大法力。受到英雄或防御塔伤害会打断。"`，`duration:5, hpRatio:.3, manaRatio:.3, cooldown:60`；`orig-ref/index.html`（行 56/7650/7969/8418/8490）共 8 处「疗伤」（技能名、增益名「疗伤中」、键鼠/触屏操作说明与按键提示），「治疗」仅 1 处（行 56 `XS.fx_heal` 音效分类 `"状态与系统","治疗"`），并非技能名。 | 5 处 UI 写成「治疗」：`dist/index.html:60`（`aria-label="治疗（G）"`、`<small>治疗</small>`）、`dist/app.js:102`（`title="治疗"`）、`dist/app.js:310`（`G 治疗`）、`dist/app.js:330`（键鼠表与触屏表各 1 处 `闪现 / 治疗 / 回城`）；而 `dist/sim.js:2931` 冷却提示已是 `疗伤还有 X 秒`，造成界面按钮与对局提示内外分裂。`tests/visual.test.mjs:92` 断言亦写 `'治疗'`。 | **确认属实，本轮修复（修复项 1）** |
| 2 | **960×540 选人卡 `.card-role` 折行** | `orig-ref/index.html:7650,7733-7734`：`.sf-hcard__name` 与 `.sf-heroname` 均设置 `white-space: nowrap`，绝不允许职业字样在姓名行内拆字折行；窄屏按尺寸收紧字号或在更小视口隐藏职业后缀。 | `dist/hud.css:27` `.card-role` 为默认 `display:inline` 且无 `white-space:nowrap`；`hud.css:60-61` 仅在 `max-height:530px` / `max-width:760px` / `orientation:portrait` 隐藏。Chromium 实测 **960×540**（命中 `style.css:9` `@media(max-width:1050px)`，单卡 `185×84px`，`ch=82`）：3 字英雄 **程咬金、王昭君** `.card-role` 被拆成 2 行（`roleRects=2`，`88×45px`，「战/士」「法/师」折断），`strongH=54px`，`sh=108 > ch=82`，姓名上半字形与底部星级严重裁切；2 字英雄虽未折行但亦有垂直溢出（`sh=95 > ch=82`，底部星级被裁半）。**1050×600** 同现折行（`roleRects=2`，`sh=114 > ch=94`）。**1280×720** 正常（`sh=114 === ch=114`，`roleRects=1`）。 | **确认属实，本轮修复（修复项 2）** |
| 3 | **王昭君底部能力卡法强显示** | ① **选人详情「能力」数值格**（`orig-ref/index.html:7804,7808-7811,7915`，`.sf-select__abil` / `dl.sf-statlist`）：全英雄统一列出 8 项基础属性（生命 / 法力 / 物攻 / 攻速 / 护甲 / 魔抗 / 移速 / 射程），**原版无「法强」这一项**（1 级基础法强均为 0）。<br>② **另行查明第 1 轮报告原意**：原版**对局 HUD 底部中央英雄状态卡**（`orig-ref/index.html:9357`，`sf-hud__st-stats`）对 `s.role==="mage"` 将首项从「物攻」替换为「**法强**」（`Math.round(N.stats.ap)`），其余 3 项为护甲 / 魔抗 / 移速。 | ① 选人详情 `.stat-grid`（`dist/app.js:102`）：显示生命 / 法力 / 物攻 / 攻速 / 护甲 / 魔抗 6 项，无「法强」，与原版一致。<br>② 对局 HUD 底部中央英雄卡（`dist/index.html:55`、`dist/app.js:268`）：固定写死 `物攻 <b id="stat-ad">`，王昭君不切为 `法强`（尽管 `dist/sim.js:2804` 已维护 `p.ap`）。 | **选人详情：原版无此项，不做**；对局底部英雄卡涉及 `dist/app.js` 逻辑与 `river.png` 基线，超出本轮“仅改文案”范围，记入未修差异与待总管定清单 |

---

## 二、本轮修复的 2 项

### 修复 1：G 技能所有 UI 文案统一为「疗伤」

- **原版依据**：`orig-ref/game-only.js:1`（`ea.heal.name = "疗伤"`）及 `orig-ref/index.html`（行 56、7650、7969、8418、8490，共 8 处「疗伤」；「治疗」仅在行 56 作为音效分类名出现 1 次）。
- **根因**：对局逻辑（`dist/sim.js:2931`）已使用「疗伤还有 X 秒」，但 HTML 按钮与 `dist/app.js` 的选人提示、新手引导、操作说明仍沿用旧称「治疗」，导致按钮标签与冷却提示不一致，且与原版术语不符。
- **改动文件与行号**：
  - `dist/index.html:60`：`aria-label="治疗（G）"` → `aria-label="疗伤（G）"`；`<small>治疗</small>` → `<small>疗伤</small>`。
  - `dist/app.js:102`：选人详情通用技能小图标 `title="治疗"` → `title="疗伤"`（纯字符串）。
  - `dist/app.js:310`：新手引导第 5 步 `B 回城、F 闪现、G 治疗。` → `B 回城、F 闪现、G 疗伤。`（纯字符串）。
  - `dist/app.js:330`：操作说明键鼠表 `['F / G / B','闪现 / 治疗 / 回城']` → `['F / G / B','闪现 / 疗伤 / 回城']`，触屏表 `['闪现 / 治疗 / 回城',...]` → `['闪现 / 疗伤 / 回城',...]`（纯字符串）。
- **回归用例**：
  - 新增 `tests/hud.test.mjs:113-125`（`UI copy unifies the G summoner skill name as 疗伤 without 治疗`），静态校验 `dist/index.html`、`dist/app.js`、`dist/hud.js` 的 5 处「疗伤」文案且不含「治疗」。
  - 同步更新 `tests/visual.test.mjs:92` 对局 HUD 按钮文案断言（`'治疗'` → `'疗伤'`），并在 `tests/visual.test.mjs:176` 新增选人详情小图标 `title === '疗伤'` 断言。
- **验证结果**：
  - `grep -rn "治疗\|疗伤" dist/`：`dist/` 下 **0 处「治疗」**，所有 5 处（含 `sim.js:2931`）均统一为「疗伤」。
  - Chromium 实测对局 HUD：`#heal small` 为 `"疗伤"`、`aria-label` 为 `"疗伤（G）"`；帮助弹窗「键盘鼠标」「触屏操作」两页均含 `"闪现 / 疗伤 / 回城"` 且不含 `"治疗"`。
  - `tests/hud.test.mjs` 10/10 全部通过。

### 修复 2：960×540（及 761–1050px 窄桌面）选人卡 `.card-role` 折行与垂直裁切

- **原版依据**：`orig-ref/index.html:7650,7733-7734`（`.sf-hcard__name { white-space: nowrap; }`、`.sf-heroname { white-space: nowrap; }`），英雄名与职业字样严禁拆字折行。
- **根因**：`dist/style.css:9` 在 `@media(max-width:1050px)` 将左侧英雄列表收窄到 `185px`（`.card-info` 可用宽仅 `104px`），但 `dist/hud.css:27` 的 `.card-role` 为默认 `display:inline` 且未设 `white-space:nowrap`，3 字英雄名（`19px`）加职业徽章（`11px` + `8px` 左距 + `6px` 水平内边距）总宽 `~106px > 104px`，导致「战士」「法师」被迫断成两行并把整卡顶出 `82px` 高的视口；同时该区间 `padding:6px 9px` 与 `.card-info small` 的 `margin:4px 0 7px` 也导致 2 字英雄卡片在 960×540 高度下将底部难易度星级裁掉一半。
- **改动文件与行号**：
  - `dist/hud.css:27-28`：新增 `.card-info strong{white-space:nowrap}`，为 `.card-role` 增加 `display:inline-block;white-space:nowrap`。
  - `dist/hud.css:61`：新增精准限定区间 `@media(min-width:761px) and (max-width:1050px) and (min-height:531px) and (orientation:landscape)`（仅作用于 761–1050px 横屏桌面，零影响 390×844 竖屏、844×390 矮横屏及 ≥1051px 宽桌面）：将 `.hero-card` 内边距收紧至 `4px 8px`、`.card-info strong` 字号调至 `17px`（`letter-spacing:.03em; line-height:1.2`）、`.card-role` 调至 `10px`（`margin-left:5px; padding:0 4px; letter-spacing:.02em`）、`.card-info small` 边距收紧至 `2px 0 3px`、各行 `line-height:1.2`。
- **前后实测对比（Chromium 无头浏览器 DOM 测量 + 960×540 截屏肉眼核对）**：
  - **960×540**（单卡 `185×84px`，`ch=82`，`cw=183`）：
    - **程咬金 / 王昭君（3 字）**：修前 `strongH=54px`、`.card-role` `88×45px`（`roleRects=2`，拆成两行）、`sh=108 > ch=82`（姓名上半字形与底部星级严重裁切）→ 修后 **`strongH=20px`、`.card-role` `30×14px`（`roleRects=1`，单行完整）、`sh=83 / ch=82`、`sw=183 === cw=183`**，姓名、职业徽章、称号、路线与星级全部清晰可见。
    - **樊哙 / 李广 / 荆轲（2 字）**：修前 `strongH=28px`、`sh=95 > ch=82`（底部星级被裁半）→ 修后 **`strongH=20px`、`.card-role` `30×14px`（`roleRects=1`）、`sh=83 / ch=82`**，底部星级完整无裁切。
  - **1050×600**（单卡 `185×96px`，`ch=94`）：修前程咬金/王昭君 `roleRects=2`、`sh=114 > ch=94` → 修后 5 张卡全部 **`roleRects=1`、`strongH=20px`、`sh=94 === ch=94`**。
  - **1280×720**（宽桌面，单卡 `269×116px`）：零回归，5 张卡保持 `sh=114 === ch=114`、`strongH=30px`、`.card-role` `37×20px`（`roleRects=1`）。
  - **844×390（矮横屏）与 390×844（竖屏）**：零回归，`.card-role` 保持 `display:none`，`sh <= ch + 1`、`strongH` 分别为 `24px` / `16px`。
  - **960×540 视觉基线 diff 前后数值（未动基线文件 `tests/visual-baseline/select.png`）**：
    - 改动前（已知 P0 选人漂移基线）：`select: mean diff 8.188, changed pixels 6.79%`
    - 改动后（因左侧 5 张英雄卡从折行裁切修正为单行完整）：`select: mean diff 10.617, changed pixels 8.73%`
    - `title` 基线：`mean diff 4.337, changed pixels 1.89%`（通过，阈值 `mean < 6 && bad < 5%`）。
- **回归用例**：
  - 扩展 `tests/visual.test.mjs:144-199`（`selection layout: 960x540, portrait and short-landscape cards and difficulty buttons stay single-line without clipping`），新增 `960×540` 视口实测断言：5 张卡均显示 `.card-role`、`role.getClientRects().length === 1`、`scrollHeight <= clientHeight + 1`、`scrollWidth <= clientWidth + 1` 且 `nameH <= 26px`。

---

## 三、验证结果

- **基线（改动前）**：
  - `npm run check`：通过（退出码 0）。
  - `npm test`：72 项中 **71 通过、1 失败、0 跳过**（耗时 368.9 秒）；唯一失败为已知 P0 选人视觉漂移 `select: mean diff 8.188, changed pixels 6.79%`。
- **改动后**：
  - `npm run check`：通过（退出码 0）。
  - `npm test`：**73 项（原 72 项 + 新增 1 项「疗伤」统一回归）中 72 通过、1 失败、0 跳过**（耗时 159.3 秒）：
    - `UI copy unifies the G summoner skill name as 疗伤 without 治疗`（`tests/hud.test.mjs:113`）：通过。
    - `selection layout: 960x540, portrait and short-landscape cards and difficulty buttons stay single-line without clipping`（`tests/visual.test.mjs:144`）：通过（10.4 秒）。
    - 唯一失败为已知 P0 选人视觉基线漂移：`select: mean diff 10.617, changed pixels 8.73%`（`title: mean diff 4.333, changed pixels 1.89%` 通过；改动前 `select` 为 `mean 8.188 / bad 6.79%`，差值来自左侧 5 张英雄卡从折行裁切变为单行完整；未动 `tests/visual-baseline/` 与 `docs/shots/`）。

---

## 四、未修的差异（查到但本轮未取）

1. **对局 HUD 底部中央英雄状态卡：王昭君首项显示「法强」**：经核对原版，`orig-ref/index.html:9357`（`sf-hud__st-stats`）对法师将底部状态卡首项从「物攻」切为「法强」（`Math.round(N.stats.ap)`）；而原版选人详情 `.sf-statlist`（`index.html:7915`）并无「法强」项。本仓库 `dist/index.html:55` 与 `dist/app.js:268` 在对局底部状态卡仍固定显示 `物攻`。因本轮明确限制 `dist/app.js` 仅改文案不改逻辑，且修改会改变王昭君对局视觉基线，本轮未动。
2. **选人详情 `.stat-grid` 较原版少「移速 / 射程」两项**：原版 `sf-statlist` 为 8 项，本仓库 `dist/app.js:102` 为 6 项；涉及 `app.js` 模板结构与选人面板高度，不在本轮优先级内，未动。

---

## 五、未解决 / 待总管定清单

1. **对局底部英雄状态卡王昭君切「法强」**：建议下一轮开放 `dist/app.js` 小幅逻辑改动时，在 `updateHUD()` 中对 `mage` 切换首项标签与数值为 `法强`（`Math.round(p.ap)`），并同步核对视觉基线。
2. **视觉基线 `tests/visual-baseline/*.png`（含 `select.png`、`spawn.png` 等）统一重拍**：P0 视觉精细化合入后既有基线已漂移（`select` 改动前 `mean 8.188 / bad 6.79%`，本轮修复 960×540 选人卡后为 `mean 10.617 / bad 8.73%`；实测 `spawn` 亦已有 `mean 27.952 / bad 16.87%` 既成 P0 漂移），建议总管在合并本轮后择机统一 `UPDATE_VISUAL=1` 刷新基线并重拍 `docs/shots/`。
3. **单文件打包（`starfall-3d-single.html`）**：本轮只改 `dist/` 源码，合并后统一重打包。
