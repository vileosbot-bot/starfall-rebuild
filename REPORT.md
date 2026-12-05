# 星陨打磨第 10 轮（UI 路）报告

> 未触碰 Git，未修改 `dist/sim.js`、`dist/audio.js`、`dist/render*.js`、`dist/models3d.js`、`dist/glkit.js`。本轮修改文件白名单：`dist/app.js`、`dist/hud.css`、`tests/hud.test.mjs`、`tests/visual.test.mjs`、`REPORT.md`。

## 一、差异表（原版 vs 现值）

原版只读依据：`~/workspace/goals/1-1/tracks/visual-refine-01/orig-ref/index.html`（默认值 `dk`、读取函数 `yH`、设置项 `m`/`x`、结算回调 `rt.finished`）。

| 项目 | 原版值 | 现值（修前） | 结论 |
| --- | --- | --- | --- |
| 默认设置 `objectiveHints` | `dk.objectiveHints = true`；读取存档 `yH` 中仅当 `typeof e.objectiveHints === "boolean"` 才覆盖，旧存档缺省为 `true` | `dist/app.js:31` `settings` 无 `objectiveHints` 字段 | 已修：补 `objectiveHints: saved.objectiveHints !== false`，旧存档缺省为 `true` |
| 设置弹窗「当前目标提示」开关 | `r("当前目标提示", ..., "objectiveHints", "在屏幕上方提示现在该做什么。")` | `dist/app.js:592` `openSettings()` 无该行，`#objective` 永远显示、无法关闭 | 已修：设置弹窗新增「当前目标提示」开关与对应说明文案 |
| `#objective` 隐藏与排版同步 | `objectiveHints` 关闭时隐藏目标提示条，且不留布局空洞或叠层 | `saveSettings()` / `setupPlayerUI()` / `updateHUD()` 均未控制 `#objective.hidden`；横屏下 `#tutorial` / `#kill-banner` / `#announce-banner-wrap` 预留了 `#objective` 垂直高度，且 `.tutorial-pill` 宽于中栏通道时易与右侧 `#killfeed` 水平相交 | 已修：新增 `syncObjectiveHints()` 同步 `#objective.hidden` 与 `#hud.no-objective`；CSS 引入 `--obj-scale`（0/1）无缝收拢顶部空洞并约束 `.tutorial-pill` 最大宽度避让 `#killfeed`，五档视口实测零空洞零叠层 |
| 打完一局自动关闭新手引导 | 局终结算（非 `quit`）时 `_.tutorial && !rt.config.autoPlay && b({tutorial: false})`，落盘并取消标题页勾选；中途退出不关，后续手动重勾可再看 | `dist/app.js:662-667` `showResult()` 仅写对战记录，不修改 `settings.tutorial`，导致每局重复弹引导 | 已修：`showResult()` 在 `resultShown` 防重入保护内隐藏 `#tutorial`，且若 `settings.tutorial` 为 `true` 则置 `false` 并 `saveSettings()` 同步取消 `#tutorial-toggle` 勾选 |
| 音量三路拆分与镜头震动 | 原版设置含 `masterVolume` / `sfxVolume` / `musicVolume`、`cameraShake` | 本地仅有单路 `volume` + `music` + `muted`，无 `cameraShake` | 未修差异（本轮范围外，简报已明确不做） |
| 设置弹窗内「新手引导」开关与「重看」按钮 | 原版设置弹窗同时提供 `tutorial` 开关、局内「重看」按钮及「恢复默认」链接 | 本地新手引导开关位于标题页 `#tutorial-toggle`，设置弹窗无此行及「恢复默认」 | 未修差异（本轮范围外） |

## 二、本轮修项

### 1. 当前目标提示开关（`objectiveHints`）与无空洞排版
- **依据**：原版 `dk.objectiveHints = true`、`yH` 布尔校验（旧存档缺省 `true`）及设置项 `r("当前目标提示", ..., "objectiveHints", "在屏幕上方提示现在该做什么。")`。
- **根因**：`dist/app.js` 的 `settings` 缺少 `objectiveHints` 字段，设置弹窗缺少对应开关，且 `updateHUD()` / `saveSettings()` / `setupPlayerUI()` 未同步 `#objective.hidden`；同时 `dist/hud.css` 中横屏与折叠屏对 `#tutorial`、`#kill-banner`、`#announce-banner-wrap` 使用了固定 `top` 偏移，直接隐藏 `#objective` 会在波次倒计时下方留下 ~26–32px 空洞，且 960×540 / 800×600 下 `.tutorial-pill` 默认 `max-width: min(84vw, 640px)` 会与右侧 `#killfeed` 水平重叠。
- **改动位置**：
  - `dist/app.js:31`：`settings` 增加 `objectiveHints: saved.objectiveHints !== false`。
  - `dist/app.js:46-47`：新增 `syncObjectiveHints()` 同步 `$('#objective').hidden` 与 `$('#hud').classList.toggle('no-objective', hide)`，并在 `saveSettings()` 中调用。
  - `dist/app.js:129, 176, 528`：页面初始化、`setupPlayerUI()` 与每帧 `updateHUD()` 均调用 `syncObjectiveHints()`，确保关闭后不会被 `updateHUD()` 刷回，重新打开立即恢复显示。
  - `dist/app.js:593, 596`：`openSettings()` 新增 `#setting-objective-hints` 行（「当前目标提示」/「在屏幕上方提示现在该做什么」），接入 `change` 监听与 `saveSettings()`。
  - `dist/hud.css:82-83, 107, 113, 122-124, 273-277, 325, 441-446`：通过 `--obj-scale`（默认 `1`，`#hud.no-objective` / `#hud:has(#objective[hidden])` 时为 `0`）驱动横屏/矮横屏/折叠屏下 `#tutorial`、`#kill-banner`、`#announce-banner-wrap` 的垂直偏移——开启时与原像素坐标完全一致（零视觉漂移），关闭时平滑上移消除空洞；竖屏 flex 列布局中 `#objective[hidden]` 由 `[hidden]{display:none!important}` 自动折叠，无 specificity 冲突；同时按 `#killfeed` 右栏占用宽度收紧横屏 `.tutorial-pill` 的 `max-width`，消除 `#tutorial` 与 `#killfeed` 的水平重叠。

### 2. 新手引导打完一局自动关闭（`tutorial`）
- **依据**：原版对局结束流程 `rt.finished` 在非 `quit` 正常结算时执行 `_.tutorial && !rt.config.autoPlay && b({tutorial: false})`，保存存档并取消标题页勾选，后续手动重勾仍可再看。
- **根因**：`dist/app.js` 的 `showResult()` 仅写入 `sf-rebuild-history`，从未更新 `settings.tutorial`，导致玩家每局开始都会重新看到新手引导，除非手动回标题页取消勾选。
- **改动位置**：
  - `dist/app.js:663-666`：`showResult()` 入口保持 `if(resultShown||!world?.winner)return;` 防重入，确认正常结算后隐藏 `#tutorial`，并在 `settings.tutorial` 为 `true` 时将其设为 `false` 并调用 `saveSettings()`（持久化 `sf-rebuild-settings` 并同步设置 `$('#tutorial-toggle').checked = false`）。
  - **边界保障**：
    - 不影响本局进行中的引导显示与步进时序（仅在 `showResult()` 结算时触发）。
    - 中途通过暂停菜单「返回标题」（`showQuit` → `#confirm-quit`）退出不走 `showResult()`，不误关引导。
    - 重复触发结算由 `resultShown` 守卫拦截，不会重复写对战记录或损坏设置存档。
    - 返回标题页后手动重新勾选 `#tutorial-toggle`，`change` 事件写回 `tutorial: true`，下一局正常从 `1/5` 再次显示引导。

### 3. 四档视口 + 竖屏实测数据（无空洞、无叠层）
在带击杀播报行（`#killfeed`）、击杀横幅（`#kill-banner`）与团灭大横幅（`#announce-banner`）并发的场景，以及关闭横幅后显示 `#tutorial` 的场景下实测纵坐标（单位 px）：

| 视口 | 开 `objectiveHints`（`#objective` / `#kill-banner` / `#announce-banner`） | 关 `objectiveHints`（`#objective` 高 / `#wave-time` 底 / `#kill-banner` / `#announce-banner` / `#tutorial`） | 结论 |
| --- | --- | --- | --- |
| `960×540` | `72..105` / `108..152` / `172..227` | `h=0` / `waveB=69` / `76..120` / `140..195` / `76..131` | 横幅上移 32px 紧贴波次条下方 7px，无空洞、全元素零叠层 |
| `1280×720` | `72..105` / `108..161` / `172..235` | `h=0` / `waveB=69` / `76..129` / `140..203` / `76..121` | 横幅上移 32px 紧贴波次条下方 7px，无空洞、全元素零叠层 |
| `844×390`（矮横屏） | `58..83` / `90..130` / `140..185` | `h=0` / `waveB=59` / `64..104` / `114..159` / `64..119` | 横幅上移 26px 紧贴波次条下方 5px，无空洞、全元素零叠层 |
| `800×600` | `72..105` / `108..152` / `172..226` | `h=0` / `waveB=69` / `76..120` / `140..194` / `76..151` | 横幅上移 32px 紧贴波次条下方 7px，无空洞、全元素零叠层 |
| `390×844`（竖屏抽查） | `92..117` / `123..175` / `181..236` | `h=0` / `waveB=51` / `92..144` / `150..205` / `92..144` | flex 流自动上移 31px，无空洞、全元素零叠层 |

### 4. 回归测试
- `tests/hud.test.mjs:177-183`：新增 `settings contract includes objectiveHints toggle copy and tutorial auto-disable on settlement` 静态契约单测，校验默认值、开关文案、`#setting-objective-hints` 与 `showResult()` 自动关闭逻辑。
- `tests/visual.test.mjs:863-1135`：新增 `settings: objectiveHints toggle hides/restores #objective cleanly across 5 viewports and tutorial auto-disables after match settlement` 浏览器回归测试：
  - 覆盖旧存档无 `objectiveHints` 默认显示 → 设置弹窗文案校验 → 关开关落盘与 `updateHUD()` 多帧保持隐藏 → 5 档视口（`960×540`/`1280×720`/`844×390`/`800×600`/`390×844`）无空洞上移与全 HUD 零叠层（含 `#tutorial` 与 `#killfeed`）→ 开开关恢复显示与持久化；
  - 覆盖全新玩家开局显示引导（`1/5`）→ 中途退局不关引导 → 正常 `showResult` 结算后隐藏引导、`tutorial: false` 落盘且标题页勾选自动取消、重复帧不写坏/重复存档 → 第二局不弹引导 → 手动重勾后第三局恢复显示引导 → `objectiveHints: false` 刷新页面后仍生效。

### 5. 验证记录
- 基线 `npm test`：106 / 106 通过（0 失败，0 跳过，1128.0s）。
- 局部验证：`hud.test.mjs` 新增契约单测 1/1 通过（12.3ms）；`visual.test.mjs` 新增回归用例 1/1 通过（153.9s，含五档视口实测）；`npm run check` 退出码 0。
- 全量验证：`npm run check` 退出码 0；`npm test` **108 / 108 通过**（0 失败，0 跳过，771.6s）。

## 三、未修差异

- 音量三路拆分（`masterVolume` / `sfxVolume` / `musicVolume`）与镜头震动开关（`cameraShake`）：原版具备、本地无，按简报本轮不做。
- 设置弹窗内「新手引导」开关 / 局内「重看」按钮及「恢复默认」链接：原版在设置弹窗亦暴露 `tutorial` 开关，本地保留在标题页 `#tutorial-toggle`（结算后已同步取消勾选）。
- 局内点击「跳过引导」（`#close-tutorial`）或走完最后一步引导：原版会同步将 `tutorial` 置 `false`，本地按简报仅在正常打完一局（`showResult`）时自动关闭，不影响局内引导时序。

## 四、待总管定清单

1. 当前无阻塞决策项。如需后续在设置弹窗内同步补齐「新手引导」开关与局内「重看」按钮（或点击「跳过引导」同步落盘关闭），可排入下一轮 UI 微调。
