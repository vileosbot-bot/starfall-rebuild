# BRIEF-POLISH-R1-UI 报告：打磨循环第 1 轮——UI diff 与修复

- 分支：`polish-r1-ui`（基线 `main` HEAD `64b78f965c70c2f8c5a74d4afb5a033b6be875cc`，PR #5 合并后）
- 原版参考（只读）：`~/workspace/goals/1-1/tracks/visual-refine-01/orig-ref/index.html`、`orig-ref/game-only.js`
- 允许改动范围：`dist/index.html`、`dist/hud.css`、`dist/style.css`、`dist/hud.js`、`tests/hud.test.mjs`、`tests/visual.test.mjs`、`REPORT.md`
- 实际改动文件：`dist/hud.js`、`dist/hud.css`、`tests/hud.test.mjs`、`tests/visual.test.mjs`、`REPORT.md`（未触碰 `sim.js`/`controls.js`/`touch.js`/`render3d.js`/`glkit.js`/`models3d.js`/`app.js`，未动视觉基线与 `docs/shots/`，未动 Git）
- 重派线索核实结论：**完全证实**。竖屏选人页（390×844）确实存在两处明显排版故障（英雄卡职业徽章 `.card-role` 折行截断 + 难度选择器 `.selection-go` 双列挤压竖排）；且进一步核查发现横屏手机（844×390）选人页存在同源的英雄卡 `.card-role` 拆字裁切，以及对局 HUD「当前目标」横幅存在 4 处繁体错字「跟著」。本轮已按优先级修正这 3 项。

---

## 一、UI 差异表（5 类逐项核对）

### 1. 选人界面

| 核对项 | 原版文案 / 布局（`orig-ref/index.html`） | 现值（`dist/index.html` + `hud.css` + `style.css` + `app.js`） | 结论 |
|---|---|---|---|
| 标题与副标题 | `选择英雄` / `星陨高原的坠星之力，召来了不同时代的英杰。`（`index.html:7961`） | 完全一致（`dist/index.html:39`） | 一致，无需改 |
| 键盘提示 | `← → 切换英雄 Enter 开始`（`index.html:7961`） | 完全一致（`dist/index.html:39`） | 一致，无需改 |
| 五位英雄名 / 称号 / 定位 / 路线 / 星级 | 樊哙·鸿门闯帐·坦克·下路·1★；程咬金·混世魔王·战士·上路·2★；王昭君·落雁出塞·法师·中路·2★；李广·汉之飞将·射手·下路·2★；荆轲·易水壮士·刺客·打野·3★（`index.html:56`） | 完全一致（`dist/sim.js` + `dist/app.js:28,64,97`） | 一致，无需改 |
| 难度选择标题与档位 | `对手难度` + `简单 / 普通 / 困难`（`index.html:7680,7961`） | 完全一致（`dist/index.html:40`） | 一致，无需改 |
| 难度说明文案 | 简单：敌人反应慢、技能不准、很少越线；队友也不强，输赢看你。适合第一次玩。/ 普通：AI 会补兵换血、游走抱团，接近普通玩家。/ 困难：AI 反应快，会集火、反蹲与连招收割。（`index.html:7680`） | 简单：对手更宽容，适合第一次来到星陨高原 / 普通：均衡的对抗，适合熟悉 MOBA 的玩家 / 困难：更果断的对手，需要更好的走位与配合（`dist/app.js:122`） | 意思一致、通顺，且位于 `app.js`（范围外），不修 |
| 开始按钮文案 | `开始对战`（`index.html:7961`） | `开始对战`（`dist/index.html:40`） | 一致，无需改 |
| 右侧详情：技能名 / 被动名 / 基础属性 | 技能名与被动名一致；原版被动圆钮可点击查看完整描述，基础属性展示 8 项含移速与射程 | 技能名与被动名一致；被动仅展示名称与 tooltip，基础属性展示 6 项（`dist/app.js:102`） | 涉及 `app.js` 交互与结构，非文案错漏，不修 |
| **竖屏 & 矮横屏英雄卡职业徽章（`.card-role`）** | 竖屏与矮横屏明确隐藏卡片姓名旁职业字样：`.sf-hcard__name .sf-heroname__role { display: none; }`（`index.html:7878,7905-7906`） | 未隐藏 `.card-role` 且无 `nowrap`：390×844 竖屏 5 张卡全部垂直溢出截断（`scrollHeight` 95–97 > 80px，出现「坦」「射」「刺」半字与裸露边框）；844×390 横屏下「程咬金」「王昭君」职业标签断成两行（「战/士」「法/师」），顶/底部文字被裁（`scrollHeight` 73 > 61px） | **本轮修复（修复项 2）** |
| **竖屏「对手难度」与「开始对战」区（`.selection-go`）** | 竖屏纵向单列堆叠 `.sf-select__go { flex-direction: column; gap: 9u; }`，分段条占满整行（`index.html:7910`） | 沿用旧版下拉框时代的双列网格 `grid-template-columns: 1fr 1fr`（`style.css:12`），`.difficulty-row` 仅剩 179px，三个难度按钮各宽仅 26px，「简单/普通/困难」全部挤成两行竖排（26×54px） | **本轮修复（修复项 3）** |

### 2. 对局 HUD

| 核对项 | 原版文案 / 布局（`orig-ref/index.html`） | 现值（`dist/index.html` + `dist/hud.js` + `dist/app.js`） | 结论 |
|---|---|---|---|
| **当前目标横幅文案** | 全文 10 处均用简体「**跟着**」，0 处「跟著」（如 `回到${v1[x]}，跟着小兵打`、`跟着小兵，推掉敌方...`、`跟着小兵去打水晶！`，`index.html:8756`） | `dist/hud.js:28,37,39,40` 连续 4 处写成繁体错字「**跟著**」（而同文件第 31 行写简体「等着」） | **本轮修复（修复项 1）** |
| 顶部比分条与波次倒计时 | `蓝 / 0 / 00:00 / 0 / 红`（含推塔数图标），波次倒计时 `${mt}秒`（0 秒显示 `出兵`，`index.html:9443`） | `⚔ 蓝 0 \| 00:02 \| 0 红 ⚔`，波次倒计时 `${n}秒`（`dist/index.html:47`、`dist/hud.js:15`） | 意思一致；0 秒「出兵」差异轻微，不强改 |
| 通用技能 G 键名称 | 全篇称「**疗伤**」（`index.html:56,8001,8572`） | 全篇称「**治疗**」（`dist/index.html:60`、`dist/app.js:102,310,330`、`tests/visual.test.mjs:92`） | 需与 `dist/app.js` 联动避免内外分裂，且语义一致，记入待总管定清单 |
| 技能键 / 普攻 / 闪现 / 回城 | 普攻 / 闪现 / 疗伤 / 回城 + 技能槽 | 普攻 / 闪现 / 治疗 / 回城 + 技能功能短名（爆发/位移/大招等） | 清晰一致，无需改 |
| 底部英雄信息卡属性 | 法师（王昭君）首项显示「法强」，其余显示「物攻」（`index.html:9379`） | `dist/index.html:55` 固定标签「物攻」，`dist/app.js:268` 写死 `#stat-ad` | 需改 `dist/app.js` 联动，记入未修与待总管定清单 |
| 右上角 KDA / 补刀 / 金币 / 按钮 | `击杀/阵亡/助攻 · 补兵`、金币、`战况(Tab)`、`暂停 / 设置(Esc)` | `kda` 数值、`cs` 补刀图标、金币、`战况(Tab)`、`全屏`（复刻新增）、`暂停与设置(Esc)`；仅不可见无障碍属性 `aria-label` 为 `击杀/死亡/助攻`（`dist/index.html:50`） | 界面文字准确；`死亡` vs `阵亡` 仅在无障碍属性，优先级低，不修 |
| 击杀播报 / 首杀横幅 / 阵亡面板 | `首杀`、`你已阵亡`、`秒后复活`、`击杀者 敌方 {名}·{职业} Lv.{级}`、`阵亡期间金币照涨，可以打开商店买装备。`（`index.html:8545`） | `首杀`、`你已阵亡`、`秒后复活`、`击杀者 敌方 {名} {职业} Lv.{级}`、`阵亡期间仍会获得金币，可先打开商店选购装备`（`dist/index.html:49,71`、`dist/hud.js:55-66`） | 意思一致、通顺无错字，不修 |
| 出兵公告 | `小兵出发`（`index.html:8685`） | `全军出击`（`dist/app.js:301`） | 语义清晰且位于 `app.js`，不修 |

### 3. 商店 / 结算 / 设置 / 暂停 / 帮助 / 标题页

| 核对项 | 原版文案 / 布局（`orig-ref/index.html`） | 现值（`dist/index.html` + `dist/app.js`） | 结论 |
|---|---|---|---|
| 标题页主视觉与标语 | `星陨战纪` / `STARFALL` / `坠星召来历代英杰 · 5v5 对决` / `新手引导 (第一次玩建议打开)` / `操作说明` / `设置`（`index.html:8061`） | 逐字一致；开始按钮拆为 `横屏全屏开始（推荐）` + `竖屏游玩`（移动端适配定案），第二辅助键为 `对战记录`（替代原站在线留言板，AUDIT.md 已记录） | 无错字，符合既有设计，不修 |
| 装备商店 | 标题 `商店`；分类 `推荐 / 攻击 / 法术 / 防御 / 鞋`；底部 `我的装备`、`点选装备可出售，返还 60%` | 标题 `装备商店`；分类 `全部 / 推荐 / 攻击 / 法术 / 防御 / 移动`；底部 `当前装备`、`装备上限 6 件 · 鞋类可升级 · 出售返还 60% 金币`（`dist/app.js:356-377`） | 语义清晰无错字且位于 `app.js`，不修 |
| 双方战况（计分板） | 标题 `战况`；列：英雄 / 击杀 / 阵亡 / 助攻 / 补兵 / 经济 / 伤害 / 承伤 / 推塔 / 装备 | 标题 `双方战况`；列：英雄 / 等级 / 击杀 / 阵亡 / 助攻 / 补刀 / 装备 / 经济（`dist/app.js:380-387`） | 清晰无错字且位于 `app.js`，不修 |
| 结算界面 | `胜利 / 失败`、`敌方水晶已被摧毁 / 我方水晶被摧毁`、`返回主菜单` / `再来一局`（`index.html:8297`） | `胜利 / 失败` + `VICTORY / DEFEAT`、`返回标题` / `再来一局`（`dist/app.js:389-394`） | 清晰无错字且位于 `app.js`，不修 |
| 设置 / 暂停弹窗 | 标题 `游戏暂停` / `设置`；选项含 `自动出装 / 当前目标提示 / 新手引导 / 画质 / 显示帧率 / 镜头震动 / 主音量 / 音效 / 音乐 / 恢复默认 / 返回主菜单` | 标题 `暂停与设置` / `设置`；选项含 `主音量 / 背景音乐 / 静音 / 画面质量 / 推荐出装 / 显示帧率 / 返回标题 / 继续对战 / 完成`（`dist/app.js:317-326`） | 清晰无错字且位于 `app.js`，不修 |
| 操作说明弹窗 | Tab：`键盘鼠标 / 触控 / 怎么赢`（`index.html:8038`） | Tab：`键盘鼠标 / 触屏操作 / 怎么赢`（`dist/app.js:328-333`） | 清晰无错字且位于 `app.js`，不修 |

### 4. 多比例适配实测（Chromium 无头浏览器 DOM 几何测量 + 截图核对）

| 比例 | 标题页 | 选人页 | 对局 HUD | 弹窗（帮助 / 设置 / 商店 / 战况 / 暂停） |
|---|---|---|---|---|
| **竖屏手机 390×844**（触控） | 无溢出、无重叠（`.home-logo` y=191..395，`.home-menu` y=423..578，`.home-caption` y=678..709，`.home-footer` y=793..829） | **修前 2 处严重故障**：① `.hero-card` 内 `.card-role` 溢出裁断（sh=95~97 > ch=80）；② `.selection-go` 双列挤压，三个难度按钮 26×54px 竖排折行。**修后全部清零** | 无重叠、无裁切（`.hc-stats` sw/cw=257/257，`#objective` sw/cw=274/274） | 全部无横向溢出、无越界（`probs: []`） |
| **横屏手机 844×390**（触控） | 无溢出、无重叠（`.home-caption` 隐藏，`.home-footer` y=368..383） | **修前 1 处严重故障**：`.hero-card` 宽 155px 高 63px，3 字英雄名（程咬金、王昭君）与 `.card-role` 折行拆字成「战/士」「法/师」（78×41px），卡内 sh=73 > ch=61 裁切顶/底文字。**修后全部清零** | 无重叠、无裁切（`.hc-stats` sw/cw=230/230，`#objective` sw/cw=270/270） | 全部无横向溢出、无越界（`probs: []`） |
| **桌面 16:9 1280×720** | 无溢出（仅 `.home-menu` 下沿 y=564 与 `.home-caption` 上沿 y=564 贴合，轻微紧凑、不改动以免扰动 `title.png` 基线） | 5 张英雄卡均为 269×116px，sh/ch=114/114，`.card-role` 37×19px 单行正常；难度按钮 141×34px 正常 | 无重叠、无裁切（`.hc-stats` sw/cw=289/289，`#objective` sw/cw=309/309） | 全部无横向溢出、无越界（`probs: []`） |

### 5. 已知已修项复核（未重复报修）

- 路线名「上路 / 中路 / 下路 / 打野」：已修并在 `dist/hud.js:4`、`dist/app.js:28` 一致。
- 难度名「简单 / 普通 / 困难」：已修并在 `dist/index.html:40`、`dist/app.js:121` 一致。
- 4 件装备名价（破军 2950 / 无尽战刃 2140 / 贤者之书 2090 / 影刃 2070）与开局 50 金币：AUDIT.md 已修并通过测试。
- P0 视觉精细化（WebGL2 3D、小地图、英雄台、按钮配色）：已合并，未改动其视觉风格与基线。

---

## 二、本轮修复的 3 项

### 修复 1：对局「当前目标」横幅 4 处繁体错字「跟著」改为简体「跟着」

- **原版依据**：`orig-ref/index.html:8756` 目标提示文案共 10 处全部写作简体「跟着」（如 `回到${v1[x]}，跟着小兵打`、`跟着小兵，推掉敌方...`、`跟着小兵去打水晶！`），全文 0 处出现繁体「跟著」；且本仓库 `dist/hud.js:31` 自身亦写简体「等着」。
- **根因**：`dist/hud.js` 编写目标提示字符串时混入繁体字「著」，玩家整个对局中后期顶部常驻提示反复显示错字（仓库既有截图 `docs/shots/09-phone-landscape.png` 中亦可见「跟著小兵推掉敌方上路一塔」）。
- **改动文件与行号**：
  - `dist/hud.js:28`：`'敌方高地已破，跟著小兵拆水晶'` → `'敌方高地已破，跟着小兵拆水晶'`
  - `dist/hud.js:37`：`` `回到${name}，跟著小兵打` `` → `` `回到${name}，跟着小兵打` ``
  - `dist/hud.js:39`：`` `${name}已打通，跟著小兵拆水晶` `` → `` `${name}已打通，跟着小兵拆水晶` ``
  - `dist/hud.js:40`：`` `跟著小兵推掉敌方${name}...` `` → `` `跟着小兵推掉敌方${name}...` ``
- **回归用例**：更新 `tests/hud.test.mjs:40-58`（`objective banner follows the match state`），同步修正 L45/L47 断言，并新增高地已破、分路已打通两支断言及 `assert.doesNotMatch(objectiveText(w), /著/)`。
- **验证结果**：`tests/hud.test.mjs` 全部通过。

### 修复 2：竖屏（390×844）与窄横屏（844×390）选人页英雄卡 `.card-role` 折行与裁切

- **原版依据**：`orig-ref/index.html:7878,7905-7906` 在矮横屏与竖屏媒体查询下均明确隐藏英雄卡姓名旁职业标签（`.sf-hcard__name .sf-heroname__role { display: none; }`），仅保留英雄名（职业定位已在舞台名牌 `#stage-role` 与详情区完整展示）。
- **根因**：`dist/style.css:12` 在竖屏只隐藏了 `.card-info small, .card-info em`，遗漏了 `dist/hud.css:27` 后续新增的 `.card-role`（`<i class="card-role">`）。竖屏单卡仅 68×82px（`overflow:hidden`），导致职业标签在姓名旁/下方被拦腰裁切；844×390 矮横屏单卡 155×63px，3 字英雄名（程咬金、王昭君）将内联 `.card-role` 挤裂成两行（「战/士」「法/师」），顶出卡片上下边缘。
- **改动文件与行号**：
  - `dist/hud.css:60`：在 `@media(max-height:530px),(max-width:760px)` 隐藏列表中补充 `.card-role`（`display:none`）。
  - `dist/hud.css:61`：在 `@media(orientation:portrait)` 中设置 `.card-role{display:none}`。
- **前后像素实测对比**：
  - **竖屏 390×844**：5 张 `.hero-card`（68×82px，`clientHeight=80`）修前 `scrollHeight=95~97px`（溢出裁切，姓名区高 33–35px，`.card-role` 34×36 / 37×19px 被截成半字或裸边框）→ 修后全部 **`scrollHeight=80px`（`ovY=false`）**，姓名单行高 **16px**，5 位英雄头像与姓名居中完整。
  - **横屏 844×390**：程咬金 / 王昭君卡片（155×63px，`clientHeight=61`）修前 `scrollHeight=73px`（溢出裁切，`.card-role` 78×41px 拆成两行，裁掉姓名上沿与「上路/中路」）→ 修后 5 张卡全部 **`scrollHeight=62px`（`ovY=false`）**，姓名单行高 **24px**，称号与路线完整可见。
  - **桌面 1280×720**：不受影响，5 张卡保持 269×116px、`.card-role` 37×19px 单行显示。
- **回归用例**：新增 `tests/visual.test.mjs:144-182`（`selection layout: portrait and short-landscape cards and difficulty buttons stay single-line without clipping`），在 390×844 与 844×390 实测断言 5 张卡均隐藏 `.card-role`、`scrollHeight <= clientHeight + 1` 且姓名单行。
- **验证结果**：新增布局回归用例通过；且 960×540 选人视觉基线完全未受扰动（详见下节验证结果）。

### 修复 3：竖屏（390×844）选人页「对手难度」分段按钮被双列网格挤压竖排

- **原版依据**：`orig-ref/index.html:7910` 在 `@media (orientation: portrait)` 下将 `.sf-select__go` 设为纵向单列排列（`flex-direction: column; gap: 9u;`），难度分段控件占满整行宽度，下方全宽放「开始对战」。
- **根因**：`dist/style.css:12` 保留了早期 `<select>` 下拉框时代的 `.selection-go { display: grid; grid-template-columns: 1fr 1fr; gap: 9px }`。`dist/hud.css:55-59` 将难度选择器升级为三段按钮后未在竖屏覆盖 `.selection-go`，导致 `.difficulty-row` 被压缩至半屏 179px，扣除标题「对手难度」后三个分段按钮各只剩 26px 宽，文字被迫竖排成两行（「简/单」「普/通」「困/难」）。
- **改动文件与行号**：
  - `dist/hud.css:61`：在 `@media(orientation:portrait)` 中覆盖 `.selection-go{display:flex;flex-direction:column;gap:8px}`、`.difficulty-row{padding:7px 10px;gap:8px}`、`.difficulty-seg button{white-space:nowrap;letter-spacing:.12em}`、`.selection-go .primary{min-height:46px;padding:10px 18px}`。
- **前后像素实测对比（竖屏 390×844）**：
  - `.difficulty-row`：修前 `179×74px`（与「开始对战」并排抢宽）→ 修后 **`366×52px`**（全宽单行）。
  - `.difficulty-seg button`（简单 / 普通 / 困难）：修前各 **`26×54px`**（2 行竖排挤压）→ 修后各 **`93×34px`**（单行横排，`scrollWidth === clientWidth === 93`）。
  - `#enter-match`（开始对战）：修前 `179×74px` → 修后 **`366×48px`**（全宽置底，位于难度栏正下方）。
- **回归用例**：同上 `tests/visual.test.mjs:144-182`，断言竖屏 `.difficulty-row` 与 `#enter-match` 宽 > 300px、纵向堆叠，且 3 个难度按钮均满足 `width > height`、`height <= 42`、无水平溢出。
- **验证结果**：通过。

---

## 三、验证结果

- `npm run check`：通过（退出码 0）。
- `npm test`：实跑 **69 项**（原 68 项 + 新增 1 项选人多比例布局回归），**68 通过、1 失败、0 跳过**（耗时 183.8 秒）。
  - `objective banner follows the match state`（`tests/hud.test.mjs:40`）：通过。
  - `selection layout: portrait and short-landscape cards and difficulty buttons stay single-line without clipping`（`tests/visual.test.mjs:144`）：通过（7.3 秒）。
  - 唯一失败为简报注明的已知 P0 选人视觉基线漂移：`select: mean diff 8.188, changed pixels 6.79%`（改前改后数值完全一致，零额外视觉漂移；未动 `tests/visual-baseline/` 与 `docs/shots/`）。

---

## 四、未修的差异（查到但本轮未取）

1. **960×540 中等窄桌面选人卡 `.card-role` 折行**：在 960×540（`max-width:1050px`、单卡宽 185px）下，程咬金与王昭君的 `.card-role` 仍会折成两行（`88×45px`，`sh=108 > ch=82`）。本轮未改此区间是因为 960×540 正好是 `tests/visual.test.mjs` 的固定截图视口，简报要求不要改动视觉基线与 `docs/shots/`；待后续统一刷新选人视觉基线时，可一并给 `.card-role` 加 `display:inline-block; white-space:nowrap` 或在 `≤1050px` 适当缩小字号/隐藏。
2. **通用技能 G 键称呼（原版「疗伤」vs 现版「治疗」）**：分布在 `dist/index.html:60`、`dist/app.js:102,310,330`、`tests/visual.test.mjs:92`。因 `dist/app.js` 不在本轮允许改动范围内，单改 `index.html` 会造成 HUD 与选人/引导/帮助文案分裂；且「治疗」无理解障碍，故未改。
3. **底部英雄卡法师首项属性（原版「法强」vs 现版固定「物攻」）**：原版王昭君底部状态卡显示「法强」，现版 `dist/index.html:55` 固定写死「物攻」并由 `dist/app.js:268` 更新 `#stat-ad`，需联动 `dist/app.js`，本轮未改。
4. **桌面 1280×720 标题页 `.home-caption` 与 `.home-menu` 零间距贴合**：`.home-menu` 下沿 y=564 与 `.home-caption` 上沿 y=564 紧贴但无重叠；改动会偏移 `title.png` 视觉基线且属轻微间距偏好，本轮未改。
5. **其余非错字文案微差**：如出兵公告（`小兵出发` vs `全军出击`）、0 秒倒计时（`出兵` vs `0秒`）、弹窗标题（`商店` vs `装备商店`、`战况` vs `双方战况`、`游戏暂停` vs `暂停与设置`、`返回主菜单` vs `返回标题`）、`aria-label="击杀/死亡/助攻"`（vs `阵亡`），均语义准确且多位于 `dist/app.js`，本轮未改。

---

## 五、未解决 / 待总管定清单

1. **通用技能 G 键是否统一为原版「疗伤」**：若总管定案改回「疗伤」，需同步改 `dist/index.html`、`dist/app.js` 及 `tests/visual.test.mjs:92`。
2. **法师（王昭君）底部英雄卡首项是否切换为「法强」**：需联动 `dist/index.html` 与 `dist/app.js`，对局中查看王昭君法强成长更有帮助，建议后续轮次纳入。
3. **选人页 `960×540` 视觉基线与中等宽度 `.card-role` 折行**：当前 `tests/visual-baseline/select.png` 存在已知 P0 漂移（`mean 8.188 / bad 6.79%`）；建议总管在拍板重拍 `select.png` 基线时，顺手把 `≤1050px` 宽度的 `.card-role` 一并收口。
4. **单文件打包（`starfall-3d-single.html`）**：本轮只改 `dist/` 源码，未重打包根目录单文件，按流程交由合并后统一重打包。
