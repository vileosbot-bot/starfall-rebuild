# 星陨打磨第 9 轮（UI 路）报告

> 未触碰 Git，未修改 `dist/sim.js`。本轮修改文件白名单：`dist/app.js`、`dist/audio.js`、`tests/hud.test.mjs`、`tests/visual.test.mjs`、`REPORT.md`（`dist/hud.css` 经三档视口实测无需改动）。

## 一、差异表（原版 vs 现值）

原版只读依据：`~/workspace/goals/1-1/tracks/visual-refine-01/orig-ref/index.html` 与 `game-only.js`。

| 项目 | 原版值 | 现值（修前） | 结论 |
| --- | --- | --- | --- |
| 终局横幅优先级（`Zy`） | `victory: 100, defeat: 100`（最高） | `dist/app.js:287` 已有 `victory:100, defeat:100` | 已一致，保留 |
| 终局横幅配置（`ANNOUNCE_BANNERS`） | `p4`: `victory: 4, defeat: 4`；音效 `ann_victory: At("播报","胜利(冲击音)",...,{...a1,len:2.6,loud:-12})`、`ann_defeat: At("播报","失败(冲击音)",...,{...a1,len:2.8,loud:-13})`（另 tier 4 hold `C$[4]=3s`） | 缺失 `victory` / `defeat` 两键 | 已修：补 `victory`（tier 4, 2600ms, `ann_victory`）与 `defeat`（tier 4, 2800ms, `ann_defeat`） |
| 终局横幅文案与色调（`buildAnnounceBannerSpec`） | `case "victory": case "defeat"`: 胜 `title:"敌方水晶已摧毁", sub:["我方获胜"]`；败 `title:"我方水晶被摧毁", sub:["敌方获胜"]`；`tone` 胜 `ally` / 败 `foe` | 无分支，返回 `null`，终局横幅不显示 | 已修：补 `victory` / `defeat` 两分支，按 `e.key` 防御性填文案、`announceTone(e.team)` 定色调 |
| 终局播报音效（`ann_victory` / `ann_defeat`） | `ann_victory`（胜利冲击音 len 2.6）、`ann_defeat`（失败冲击音 len 2.8），与结算音乐分离 | `dist/audio.js` 仅有 `victory`/`defeat` 结算音，无 `ann_victory`/`ann_defeat` | 已修：自写短冲击音 `ann_victory`（~0.6s）与 `ann_defeat`（~0.7s），保留原 `victory`/`defeat` 结算音 |
| 终局横幅与结算模态时序 | 水晶摧毁设 `state.over=true` 后关闭商店/战况面板、播终局横幅与冲击音，延迟 `Cq=2600ms` 切结算页并切结算音乐 | `dist/app.js:714-715` 在 `world.winner` 当帧直接调 `showResult()`，立即弹出 `z-index:20` 的 `#overlay` 盖住 `z-index:6` 的 `#announce-banner-wrap`，且与 `ann_*` 音效重叠双响 | 已修：`world.winner` 立即刷一次 `updateHUD()`，经 `scheduleResult()` 关闭非结算模态并延后至终局横幅退场后再弹 `showResult()` |

## 二、本轮修项

### 1. 终局横幅配置与渲染（`dist/app.js`）
- **依据**：原版 `p4`（`victory:4, defeat:4`）、`Zy`（`victory:100, defeat:100`）、`ann_victory`（`len:2.6`）/ `ann_defeat`（`len:2.8`）与 `case "victory": case "defeat"` 文案。两键均在原版定位到确切时长，无需 fallback。
- **根因**：`ANNOUNCE_BANNERS` 缺少 `victory` / `defeat` 映射，且 `buildAnnounceBannerSpec` 缺少对应分支，导致 `sim.js` 发出终局 `announce` 事件后回退到 `null`。
- **改动位置**：
  - `dist/app.js:309-310`：`ANNOUNCE_BANNERS` 新增 `victory`（`tier:4, duration:2600, sound:'ann_victory'`）与 `defeat`（`tier:4, duration:2800, sound:'ann_defeat'`）。
  - `dist/app.js:403-410`：`buildAnnounceBannerSpec` 新增 `case 'victory'`（标题「敌方水晶已摧毁」、副文「我方获胜」）与 `case 'defeat'`（标题「我方水晶被摧毁」、副文「敌方获胜」），沿用 `announceTone(e.team)`（`blue`→`ally`、`red`→`foe`）。

### 2. 终局提示音自写实现（`dist/audio.js`）
- **依据**：原版 `ann_victory` / `ann_defeat` 为独立冲击音，区别于结算音/音乐；不照搬原版音高数组。
- **根因**：`dist/audio.js` 缺少 `ann_victory` / `ann_defeat` 分支，调用会落入 `default` 单音，且若与 `showResult()` 同步触发会产生重叠双响。
- **改动位置**：`dist/audio.js:152-160` 新增自写短冲击音：
  - `ann_victory`：低频下潜（110→82.41Hz）+ 快速四音五度/八度铜管冲击（E4/B4/E5/B5，35ms 阶梯）+ E6 高频余韵 + 短高频噪声（~0.6s）。
  - `ann_defeat`：沉重低频下沉（98→49Hz，敌方红方自动 ×0.84 降调）+ 小调下行滑音（220→185Hz、164.81→130.81Hz）+ 760Hz 低通轰鸣噪声（~0.7s）。
- **防双响说明**：除音色与时长设计为短冲击音外，配合第 3 项结算模态延后机制，水晶摧毁瞬间仅播 `ann_victory`/`ann_defeat`，待 2600/2800ms+220ms 横幅退场弹出结算模态时再播 `victory`/`defeat` 结算音，两段音频完全错峰零重叠。

### 3. 终局横幅与结算模态时序处理（`dist/app.js`）
- **实测问题与方案取舍**：
  - 修前 `dist/app.js:714-715` 在 `world.winner` 成立当帧立即调用 `showResult()`，弹出 `z-index:20` 的 `#overlay`（`background:#020611d6`）与 `.result-modal`，直接盖住 `#battle > #hud > #announce-banner-wrap`（`z-index:6`）；且当 `hudTime <= 0.1` 时 `showResult()` 甚至早于 `updateHUD()` 执行。
  - **方案对比**：若仅提高 `#announce-banner-wrap` 的 `z-index` 高于 `#overlay`，实测三档视口下居中 `.result-modal` 顶部的「✦ 胜利 / VICTORY」标题区与横幅 `top:90–112px` 正面重叠，且 `ann_*` 与结算音同毫秒双响；采用**延迟弹出结算模态**则与原版 `Cq=2600ms` 及 `state.over` 关商店/战况面板行为一致，零重叠、零双响、无需改动 CSS 层级。
- **改动位置**：
  - `dist/app.js:38,50-51,145`：新增 `resultTimer` 状态与 `clearResultTimer()`，在切离战场或新开对局时清理定时器，避免串局误弹。
  - `dist/app.js:507`：`activeAnnounce` 记录 `endAt = performance.now() + b.duration + ANNOUNCE_OUT_MS`。
  - `dist/app.js:662-677`：新增 `scheduleResult()`：先关闭非结算模态（如商店/战况/设置，避免遮挡终局横幅）；若当前激活横幅为 `victory`/`defeat`，延后至 `endAt` 清理横幅后调用 `showResult()`；若未收到终局播报（如逻辑路合并前的 `sim.js`），保持立即弹出 `showResult()`，兼容现有结算流程。
  - `dist/app.js:735-736`：`frame()` 在 `world.winner && !resultShown && !resultTimer` 时立即刷新一次 `updateHUD()`（确保先消费终局 `announce` 事件）再调用 `scheduleResult()`。

### 4. 三档视口实测（无溢出、无叠层）
在带 2 条 killfeed 行及 `#kill-banner` 同时可见的压力场景下，对 `victory` / `defeat`（tier 4，7 字标题）实测坐标（单位 px）：

| 视口 | `victory`/`defeat` 横幅框 `(l,t)-(r,b)`（宽×高） | 标题溢出 | `#killfeed` 框 | `#kill-banner` 框 | 结论 |
| --- | --- | --- | --- | --- | --- |
| `960×540` | `(354,172)-(606,227)`（`253×55`） | `false` | `(675,68)-(896,128)` | `(300,108)-(660,152)` | 水平距 killfeed 69px、垂直距 killBanner 20px，居中无溢出 |
| `1280×720` | `(492,172)-(788,235)`（`297×63`） | `false` | `(957,68)-(1216,141)` | `(458,108)-(822,161)` | 水平距 killfeed 169px、垂直距 killBanner 11px，居中无溢出 |
| `844×390` | `(322,140)-(522,185)`（`200×45`） | `false` | `(636,46)-(836,89)` | `(290,90)-(554,130)` | 水平距 killfeed 114px、垂直距 killBanner 10px，居中无溢出 |

另回归用例额外覆盖 `800×600` 视口，四档均通过全 HUD 零叠层断言（minimap/scorebar/objective/topRight/killfeed/killBanner/heroCard/skills）。

### 5. 回归测试
- `tests/hud.test.mjs:152-167`：`GameAudio` 播报音单测扩展至 18 键（新增 `ann_victory`、`ann_defeat`），并断言二者指纹分别区别于结算音 `victory`、`defeat`。
- `tests/visual.test.mjs:454-790`：`announce banner` 回归用例扩展至 18 键，新增：
  - `victory` / `defeat` 标题、副文、色调（`ally`/`foe`）、`tier=4`（含 `.ab-rays` 与 4 个 `.ab-spark`）、`priority=100`、`duration=2600/2800` 及音频调用断言；
  - 优先级 100 的 `victory` 跨批打断活跃 `ace`（90）断言；
  - 终局时序回归（胜局打开商店后触发终局自动关商店、负局触发终局、以及无终局播报时立即弹结算的兼容分支）：断言横幅期间 `#overlay` 保持隐藏、`document.elementFromPoint` 命中横幅本身、仅触发 `ann_victory`/`ann_defeat`；退场后结算模态弹出并顺序触发 `victory`/`defeat`；
  - 四档视口布局循环新增 `victory` / `defeat` 测量与零叠层断言。

### 6. 验证记录
- 基线 `npm test`：104 / 104 通过（0 失败，0 跳过，1090.0s）。
- 局部验证：`GameAudio` 单测 1/1 通过（5.9ms）；`announce banner` 回归 1/1 通过（303.7s）；`npm run check` 退出码 0。
- 最终全量验证（总管独立重跑）：`npm run check` 通过；`npm test` 104 / 104 通过（0 失败，0 跳过）。

## 三、未修差异

- `dist/sim.js` 终局 `announce`（`{type:'announce', key:'victory'|'defeat', team:winner, text}`）已由逻辑路 PR #23（`main` `b7ca095`）补齐；本轮 UI 路严守边界未触碰 `sim.js`，已按契约完成防御性渲染并在无终局播报时兼容立即弹出结算模态，本轮两路合并后联调由总管做。
- 原版终局横幅 tier 4 视觉停留表为 `C$[4]=3.0s`、结算切换延迟 `Cq=2600ms`；本轮横幅 `duration` 按本仓既有口径对齐原版音频时长（`victory: 2600ms`、`defeat: 2800ms`），退场动画 `220ms` 后弹结算模态，与原版 `2600ms` 体验基本一致。

## 四、待总管定清单

1. `defeat` 横幅时长当前依原版 `ann_defeat.len = 2.8` 设为 `2800ms`（`victory` 为 `2600ms`）；若总管希望胜负严格统一为 `2600ms`（对齐原版 `Cq=2600`），可告知微调单行常量。

> 注：原联调一项（真实推爆水晶的端到端终局流程：横幅 → 退场 → 结算模态 + 错峰音效）改为本轮两路合并后由总管做。
