# BRIEF-POLISH-R3-UI 报告：打磨循环第 3 轮——UI diff 与修复

- 分支：`polish-r3-ui`（基线 `main` HEAD `581a33a592d325f3de3fca3d9d48c21add696b2c`，PR #9 合并后）
- 原版参考（只读，绝不进 Git）：`~/workspace/goals/1-1/tracks/visual-refine-01/orig-ref/index.html`、`orig-ref/game-only.js`
- 允许改动范围：`dist/index.html`、`dist/hud.css`、`dist/style.css`、`dist/hud.js`、`dist/app.js`（仅限第 1、2 项小幅逻辑改动）、`tests/hud.test.mjs`、`tests/visual.test.mjs`、`tests/visual-baseline/*.png`、`docs/shots/*.png`、`REPORT.md`
- 实际改动文件：`dist/index.html`、`dist/hud.js`、`dist/app.js`、`tests/hud.test.mjs`、`tests/visual.test.mjs`、`tests/visual-baseline/*.png`（5 张）、`docs/shots/*.png`（11 张）、`REPORT.md`
- 禁区守约：未触碰 `dist/sim.js`、`dist/controls.js`、`dist/touch.js`、`dist/render3d.js`、`dist/glkit.js`、`dist/models3d.js`；未动 Git（无提交、无建分支、无推送）。

---

## 基线与最终回归总览

| 阶段 | `npm run check` | `npm test` | 详情 |
|---|---|---|---|
| **改动前（基线）** | 通过（exit 0） | **77 项：76 通过 / 1 失败 / 0 跳过**（384.4s） | 唯一失败为既成 P0/R2 视觉基线漂移：`select` `mean 10.617 / bad 8.73%`（`title` `mean 4.35 / bad 1.89%`） |
| **改动并重拍后（最终）** | 通过（exit 0） | **78 项：78 通过 / 0 失败 / 0 跳过**（285.8s） | 新增 1 项单元测试 + 扩展选人/河道视觉断言；5 张视觉基线全部通过（`mean ≤ 0.018 / bad 0.00%`） |

---

## 一、UI 差异表（3 项逐项核实）

| 序号 | 核对项 | 原版文案 / 布局（`orig-ref/`） | 现值（改动前 `dist/`） | 结论 |
|---|---|---|---|---|
| 1 | **王昭君对局底部能力卡切「法强」** | `orig-ref/index.html:9357`（`sf-hud__st-stats`）：`s.role==="mage"?["法强",N=>Math.round(N.stats.ap),String]:["物攻",N=>Math.round(N.stats.ad),String]`，其余 3 项为护甲 / 魔抗 / 移速（移速 `toFixed(1)`）。 | `dist/index.html:55` 固定写死 `<span>物攻 <b id="stat-ad">0</b></span>`，`dist/app.js:268` 固定填入 `Math.round(p.ad)`，王昭君对局不切为「法强」（`dist/sim.js:2804` 已维护 `p.ap`，本轮只读对照、不改 `sim.js`）。 | **确认属实，本轮修复（修复项 1）** |
| 2 | **选人详情 `.stat-grid` 补「移速 / 射程」两项** | `orig-ref/index.html:7804,7808-7811,7915`（`.sf-select__abil` / `dl.sf-statlist`）：全英雄统一 8 项基础属性——生命 / 法力 / 物攻 / 攻速（`toFixed(2)`） / 护甲 / 魔抗 / 移速（`toFixed(1)`） / 射程（`toFixed(1)`）；原版无「法强」项。 | `dist/app.js:102` 的 `.stat-grid` 仅展示 6 项（生命 / 法力 / 物攻 / 攻速 / 护甲 / 魔抗），缺少移速与射程（`dist/sim.js` `HEROES[].stats` 字段名为 `speed` / `range`）。 | **确认属实，本轮修复（修复项 2）** |
| 3 | **视觉基线统一重拍** | P0 视觉精细化与第 1/2 轮 UI/逻辑修复（960×540 选人卡折行修复、G 技能统一叫「疗伤」、程咬金移速 5.8→6.3、被动金币 10s 起算、标题页双开始按钮）已合入 `main`，既有基线已全面过时；本轮第 1、2 项修复会进一步改变选人与王昭君对局画面。 | 旧基线图目视核验可见陈旧画面：`select.png` 仍为折行裁切旧卡；`spawn.png`/`river.png`/`dead.png` G 键仍写「治疗」、程咬金移速仍为 `5.8`、`river.png` 王昭君底部卡仍为 `物攻 150`、`dead.png` 仍为旧复活提示文案。修前 5 张基线中有 4 张大幅超出阈值（`select` `10.617/8.73%`、`spawn` `27.850/16.74%`、`river` `32.850/25.29%`、`dead` `13.236/5.61%`）。 | **确认需要，第 1、2 项修完并逐张目视确认无新增 UI 缺陷后统一重拍（修复项 3）** |

---

## 二、本轮修复的 3 项

### 修复 1：王昭君对局底部能力卡首项切换为「法强」

- **原版依据**：`orig-ref/index.html:9357`（`sf-hud__st-stats`）：对 `s.role==="mage"` 将首项标签与数值切换为 `["法强", N => Math.round(N.stats.ap), String]`，其余角色维持 `["物攻", N => Math.round(N.stats.ad), String]`；其余 3 项护甲 / 魔抗 / 移速不变。
- **根因**：`dist/index.html:55` 将首项文案写死为静态文本 `物攻`，`dist/app.js:268` 的 `updateHUD()` 仅写 `#stat-ad = Math.round(p.ad)`，未区分 `mage` 角色并读取 `p.ap`（`dist/sim.js:2804` 已维护 `p.ap`）。
- **改动文件与行号**：
  - `dist/hud.js:74-79`：新增纯函数 `primaryOffenseStat(player)`，`player?.heroId === 'mage'` 返回 `{ label: '法强', value: Math.round(player.ap || 0) }`，其他英雄返回 `{ label: '物攻', value: Math.round(player?.ad || 0) }`。
  - `dist/index.html:55`：将 `<span>物攻 <b id="stat-ad">0</b></span>` 改为 `<span><span id="stat-offense-label">物攻</span> <b id="stat-ad">0</b></span>`（保留 `#stat-ad` 与原有样式）。
  - `dist/app.js:10,268-269`：导入 `primaryOffenseStat`，在 `updateHUD()` 中同步更新 `#stat-offense-label` 与 `#stat-ad`。
- **回归用例**：
  - 新增 `tests/hud.test.mjs:127-142`（`bottom HUD offense stat switches to 法强 (p.ap) for mage and stays 物攻 (p.ad) for non-mages`）：覆盖王昭君 1 级（`法强 0`）、购入 `sage_codex` 后（`法强 === Math.round(p.ap) > 0`），以及程咬金 / 樊哙 / 李广 / 荆轲 4 位非 mage 英雄（维持 `物攻 === Math.round(p.ad)`）。
  - 扩展 `tests/visual.test.mjs:117-136`（河道王昭君场景）：断言 `#stat-offense-label === '法强'`、`#stat-ad === Math.round(p.ap)`、`.hc-stats` 匹配 `/王昭君.*法强 0.*护甲 80.*魔抗 50.*移速 5\.5/`，并在截完 `river` 基线后购入 `sage_codex` 调用 `hud()` 断言 `#stat-ad` 实时同步为 `Math.round(p.ap)`。
- **验证结果**：
  - `tests/hud.test.mjs` 11/11 全过；`tests/visual.test.mjs` 全过。
  - Chromium 实测与截图（`tests/visual-baseline/river.png`、`docs/shots/05-river.png`）目视确认：王昭君 1 级底部卡显示 `王昭君 法强 0 护甲 80 魔抗 50 移速 5.5`；购入贤者之书后实时刷新为 `法强 286`（与 `Math.round(p.ap) = 286` 一致）；程咬金维持 `程咬金 物攻 172 护甲 104 魔抗 55 移速 6.3`（`spawn.png`/`dead.png` 确认）。

### 修复 2：选人详情 `.stat-grid` 补全「移速 / 射程」两项

- **原版依据**：`orig-ref/index.html:7804,7808-7811,7915`（`.sf-select__abil` / `dl.sf-statlist`）：全英雄统一 8 项基础属性（生命 / 法力 / 物攻 / 攻速 `toFixed(2)` / 护甲 / 魔抗 / 移速 `toFixed(1)` / 射程 `toFixed(1)`），且原版不含「法强」。
- **根因**：`dist/app.js:102` 的 `.stat-grid` 模板仅渲染前 6 项，遗漏 `st.speed`（移速）与 `st.range`（射程）。
- **改动文件与行号**：
  - `dist/app.js:102`：在 `.stat-grid` 末尾追加 `<span>移速<b>${st.speed.toFixed(1)}</b></span><span>射程<b>${st.range.toFixed(1)}</b></span>`（与现有 6 项同源取自 `HEROES[].stats`，不补法强）。
  - `dist/hud.css`：4 档视口实测均无溢出、无遮挡、无折行，无需改动 CSS。
- **布局与像素实测对比（Chromium 无头浏览器 DOM 测量 + 截屏目视确认）**：
  - **`1280×720`（全 5 位英雄逐一切换，含 `docs/shots/02-select.png`）**：`.hero-detail` 全 5 位英雄均为 `sh=620 === ch=620`、`sw=408 === cw=408`（零滚动、零裁切）；`.ability` 高 `114px`（由雷达图决定），4×2 `.stat-grid` 高 `99px < 114px`（未撑高 `.ability`），`.selection-note` 距面板底缘余量 `78px`。5 位英雄移速 / 射程与 `HEROES` 表一致：樊哙 `5.6 / 2.3`、程咬金 `6.3 / 2.3`、王昭君 `5.5 / 7.5`、李广 `5.5 / 8.2`、荆轲 `6.0 / 2.2`。
  - **`960×540`**：`.stat-grid` 8 格全部单行（`71×21px`，`sw=71 === cw=71`），`.hero-detail` `sw=298 === cw=298`（纵向保持 `overflow:auto` 可滚动，无横向溢出）。
  - **`844×390`（矮横屏）**：`.stat-grid` 8 格全部单行（`60×21px`，`sw=60 === cw=60`），`.hero-detail` `sw=263 === cw=263`。
  - **`390×844`（竖屏）**：`.hero-detail` `sh=458 === ch=458`、`sw=364 === cw=364`，`.stat-grid` 8 格全部单行（`106×21px`，`sw=106 === cw=106`），`.selection-note` 距底缘余量 `17px`。
- **回归用例**：
  - 更新 `tests/visual.test.mjs:51-52`：程咬金选人详情正则与数组断言扩展为完整 8 项（`['生命3450','法力430','物攻172','攻速0.90','护甲104','魔抗55','移速6.3','射程2.3']`）。
  - 扩展 `tests/visual.test.mjs:180-198`：在 `960×540`、`390×844`、`844×390` 三档视口断言 `.stat-grid` 恒为 8 项、包含「移速」「射程」、不含「法强」、且逐格无横向裁切（`sw <= cw + 1`）。
- **验证结果**：`tests/visual.test.mjs` 两项测试全部通过。

### 修复 3：目视核验后统一重拍视觉基线与 `docs/shots/`

- **重拍前目视核验结论**：在覆盖任何基线前，先将 5 张候选新基线图导出至临时目录并逐张肉眼审阅：
  - `select.png`（960×540）：左侧 5 张英雄卡全部单行完整无裁切，中间 3D 程咬金底座正常，右侧详情面板排版清晰。
  - `spawn.png`（960×540）：程咬金底部卡显示 `物攻 172 / 护甲 104 / 魔抗 55 / 移速 6.3`，G 键为 `疗伤`，右上角 KDA/补刀/50 金币及 P0 3D 场景渲染正常。
  - `river.png`（960×540）：王昭君底部卡已正确显示 `法强 0 / 护甲 80 / 魔抗 50 / 移速 5.5`，G 键为 `疗伤`，Q 键冷却倒计时与河道紫法阵正常。
  - `dead.png`（960×540）：阵亡灰屏、击杀横幅、`阵亡期间仍会获得金币，可先打开商店选购装备` 新文案、底部卡 `移速 6.3` 与灰化 `疗伤` 键均正常。
  - `title.png`（960×540）：双开始按钮（`横屏全屏开始 推荐` / `竖屏游玩`）清晰无新增缺陷（注：960×540 下 `.home-caption` 与底部三按钮重叠为旧基线既有现象，见下文第三、四节，不隐瞒）。
- **重拍执行与改动文件**：
  - `UPDATE_VISUAL=1 node --test tests/visual.test.mjs`：刷新 `tests/visual-baseline/` 全部 5 张（`title.png`、`select.png`、`spawn.png`、`river.png`、`dead.png`）。
  - `npm run shots`：重拍 `docs/shots/` 全部 11 张（`01-title.png`、`02-select.png`、`03-spawn.png`、`05-river.png`、`06-jungle.png`、`07-fight.png`、`08-dead.png`、`09-phone-landscape.png`、`10-phone-squarish.png`、`11-canvas2d-fallback.png`、`12-tower.png`），全部 `errors: []`，并抽检目视确认 `01-title`/`02-select`/`03-spawn`/`05-river` 清晰无异常。
- **重拍前后 5 张视觉基线数值对比（阈值 `mean < 6 && bad < 5%`）**：

| 基线场景 | 修前 vs 旧基线 | 本轮修后 vs 旧基线（重拍前） | 本轮修后 vs 新基线（重拍后全量 `npm test`） | 主要差异来源说明 |
|---|---|---|---|---|
| `title` | `mean 4.377 / bad 1.89%`（基线 `npm test`: `4.35 / 1.89%`） | `mean 4.344 / bad 1.89%` | **`mean 0.018 / bad 0.00%`** | 既有单按钮「开始对战」→ 双按钮「横屏全屏开始 / 竖屏游玩」 |
| `select` | `mean 10.617 / bad 8.73%`（**FAIL**） | `mean 10.675 / bad 8.76%` | **`mean 0 / bad 0.00%`** | R2 960×540 选人卡折行裁切修复 + R3 详情面板 `.stat-grid` 补 2 项 |
| `spawn` | `mean 27.850 / bad 16.74%` | `mean 27.952 / bad 16.87%` | **`mean 0 / bad 0.00%`** | P0 3D 视觉精细化 + 右下角技能盘布局更新 + G 键「疗伤」+ 程咬金移速 6.3 + 50 初始金币 |
| `river` | `mean 32.850 / bad 25.29%` | `mean 32.851 / bad 25.28%` | **`mean 0.011 / bad 0.00%`** | P0 3D 视觉精细化 + 技能盘与「疗伤」+ R3 王昭君底部卡切「法强 0」 |
| `dead` | `mean 13.236 / bad 5.61%` | `mean 12.766 / bad 5.18%` | **`mean 0 / bad 0.00%`** | P0 视觉与技能盘更新 + 复活提示文案更新 + G 键「疗伤」+ 程咬金移速 6.3 |

- **验证结果**：重拍后在不带 `UPDATE_VISUAL=1` 的完整 `npm run check && npm test` 下，**78/78 全部通过（0 失败，0 跳过）**。

---

## 三、未修的差异（查到了但本轮未取）

1. **960×540 标题页 `.home-caption` 与底部三按钮重叠（既有问题）**：
   - **现象**：目视核验 `title.png`（960×540）时发现，底部胶囊条 `✦ 三路战场 · 五位英杰 · 推塔夺晶`（`.home-caption`）因 `dist/style.css:9` 在 `@media(max-width:1050px)` 中设置了 `bottom:15%`，在 540px 矮高度下向上顶入「操作说明 / 对战记录 / 设置」三按钮下缘（约重叠按钮底部 1/3）；`1280×720`（`docs/shots/01-title.png`）下未重叠。
   - **未修原因**：该问题在旧基线 `tests/visual-baseline/title.png` 中即已存在（非本轮新增）；本轮简报已排定 3 项核心任务，遵循“只取 1–3 处、不要贪多”原则，本轮不额外改动标题页 CSS，如实记录交总管决定是否纳入下一轮。

---

## 四、未解决 / 待总管定清单

1. **960×540 标题页 `.home-caption` 重叠修复**：建议下轮评估在 `@media(max-width:1050px)` 或矮屏下调低 `.home-caption` 的 `bottom` 值（或改为正常文档流排版），消除 960×540 下与底部操作按钮的遮挡；若调整需同步更新 `tests/visual-baseline/title.png`。
2. **单文件打包（`starfall-3d-single.html`）**：本轮仅改动 `dist/` 源码与测试/截图，合并后由总管统一重打包。
