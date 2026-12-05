# 星陨打磨第 11 轮（UI 路）报告

> 基线 `main f4635ee`（111 项测试）。未触碰 Git，未提交、未推送，未修改 `dist/sim.js`。本轮修改白名单：`dist/app.js`、`dist/audio.js`、`dist/hud.css`、`tests/hud.test.mjs`、`tests/visual.test.mjs`、`REPORT.md`。

## 一、差异表（原版 vs 现值）

原版只读依据：`~/workspace/goals/1-1/tracks/visual-refine-01/orig-ref/index.html`（约 7669 行默认表 `dk` 与存档校验 `yH`，约 7695 行设置弹窗 `wH`）。

| 项目 | 原版值 | 现值（修前） | 结论 |
| --- | --- | --- | --- |
| 三路音量默认值与校验 | `masterVolume: 0.8`、`sfxVolume: 0.9`、`musicVolume: 0.5`；读取时校验有限数字并 clamp `0..1`，非法回默认 | `dist/app.js:31` 仅有单路 `volume`（默认 `0.35`）+ `music`（默认 `false`）+ `muted`（默认 `false`） | 已修：新增三路音量及 `DEFAULT_SETTINGS`，旧存档仅有 `volume` 时迁移至 `masterVolume`（含 `0`），非法值 clamp/回默认；保留 `music` 启停与 `muted` 静音 |
| Web Audio 三路独立接线 | 主音量、音效、音乐独立控制 | `dist/audio.js` 仅单路 `this.volume` 驱动 `this.master` | 已修：独立 `sfxGain` 与 `musicGain` 接入 `master`（`muted ? 0 : masterVolume * 0.38`），`play()` 走 `sfxGain`、`update()` 走 `musicGain`，任一路为 `0` 仅静音该路、不误杀其他路；新增 `setVolumes({master, sfx, music})` 并兼容 `setVolume` |
| 设置弹窗三路滑杆 | 滑杆「主音量」「音效」「音乐」（0–100 + 数值读数） | `openSettings` 仅有单路「主音量」滑杆且无数值读数 | 已修：主音量改绑 `masterVolume`，新增「音效」「音乐」两滑杆（0–100 + 实时数值显示） |
| 设置弹窗内「新手引导」开关 | 设置弹窗提供 `tutorial` 开关，文案「开局一步步教操作；打完一局后自动关闭。」 | 仅标题页 `#tutorial-toggle`，设置弹窗无此项 | 已修：设置弹窗新增 `#setting-tutorial` 开关行，与标题页 `#tutorial-toggle` 双向同步并实时落盘（局内关闭/开启同步显隐 `#tutorial`） |
| 「恢复默认」按钮 | 重置除 `quality`、`tutorial` 外的默认项并即时刷新控件 | 无「恢复默认」按钮 | 已修：底部新增 `#settings-reset` 按钮，重置 8 项本地默认值，保留 `quality` 与 `tutorial`，点击后弹窗控件即时刷新并落盘 |
| 镜头震动 `cameraShake` | 原版含 `cameraShake: true` 开关 | 本地渲染层无镜头震动实现 | 未修差异（按简报本轮不做，避免假开关） |

## 二、本地默认表与恢复默认范围

| 设置键 | 本地默认值 | 「恢复默认」是否重置 | 说明 |
| --- | --- | --- | --- |
| `masterVolume` | `0.8` | 是 | 全局主音量（旧存档有 `volume` 且无 `masterVolume` 时沿用旧 `volume`） |
| `sfxVolume` | `0.9` | 是 | 音效音量（作用于 `play()` 的 tone/noise） |
| `musicVolume` | `0.5` | 是 | 音乐音量（作用于 `update()` 背景音乐 tone） |
| `music` | `false` | 是 | 本地既有背景音乐启停开关 |
| `muted` | `false` | 是 | 本地既有全局静音开关 |
| `showFps` | `false` | 是 | 显示帧率 |
| `autoBuy` | `true` | 是 | 推荐出装自动购买（局内同步发送 `autoBuy` 命令） |
| `objectiveHints` | `true` | 是 | 当前目标提示（同步 `#objective` 显隐与布局） |
| `quality` | `'high'` | **否**（按原版保留） | 画面质量 |
| `tutorial` | `true` | **否**（按原版保留） | 新手引导开关 |

## 三、改动文件与行号

1. **`dist/audio.js`**
   - `L2`：新增 `clampVolume(value, fallback)` 校验有限数字并限制在 `[0, 1]`。
   - `L4-L48`：`GameAudio` 构造函数新增 `masterVolume(.8)` / `sfxVolume(.9)` / `musicVolume(.5)`（保持 `volume` 与 `masterVolume` 同步）；`unlock()` 创建 `sfxGain` 与 `musicGain` 两路独立总线节点接入 `master`（`master.gain = muted ? 0 : masterVolume * 0.38`），并支持 `globalThis.AudioContext` 以便 Node 假上下文单测。
   - `L50-L76`：保留 `setVolume(value)` 兼容主音量；新增 `setVolumes({ master, sfx, music })` 与统一 `_gain()` 平滑更新三路增益；当 `musicVolume` 由 `0` 恢复为正值且 `musicEnabled` 为真时重置 `nextMusic = 0` 立即恢复播音。
   - `L78-L115`：`_tone(..., bus = 'sfx')` 与 `_noise(...)` 分别接入 `sfxGain`/`musicGain`（无总线节点时按通道缩放 `level` 防重复缩放）；`play()` 在 `muted || masterVolume <= 0 || sfxVolume <= 0` 时直接返回，不误杀音乐。
   - `L206-L216`：`update()` 在 `!musicEnabled || muted || masterVolume <= 0 || musicVolume <= 0` 时直接返回，且所有背景音乐音符以 `bus='music'` 路由到 `musicGain`，不误杀音效。
2. **`dist/app.js`**
   - `L30-L47`：定义 `DEFAULT_SETTINGS` 与 `validVolume()`；读取 `sf-rebuild-settings` 时实现旧存档 `volume -> masterVolume` 迁移、非法值 clamp/回默认；启动时通过 `audio.setVolumes(...)` 同步三路音量。
   - `L61`：`saveSettings()` 改为调用 `audio.setVolumes(...)`，并同步标题页 `#tutorial-toggle` 与打开状态下的 `#setting-tutorial`。
   - `L605-L635`：`openSettings()` 接入 `wide: 'settings-modal'`，主音量改绑 `masterVolume`，新增 `#setting-sfx-volume` / `#setting-music-volume` 两滑杆与实时数值读数、新增 `#setting-tutorial` 开关行（说明「开局一步步教操作；打完一局后自动关闭。」），底部新增 `#settings-reset`（「恢复默认」）按钮，重置 8 项默认值并保留 `quality` / `tutorial`，点击后即时刷新弹窗所有控件并 `saveSettings()` 落盘。
   - `L782-L783`：`window.__starfall` 新增只读 `settings` 快照 getter 供回归测试校验。
3. **`dist/hud.css`**
   - `L475-L510`：新增 `.settings-modal` 样式：采用弹性纵向布局固定头部与底部按钮栏、仅 `.modal-body` 内部纵向滚动且禁止横向溢出；提供 `.setting-slider` / `.setting-val` / `.setting-reset` 样式；针对矮横屏（`max-height: 530px`）与窄竖屏（`max-width: 520px`）收紧弹窗 `max-height`、行距、滑杆宽度与底部按钮排版，确保 `960×540` / `844×390` / `390×844` 下不溢出、不遮挡、按钮不重叠。
4. **`tests/hud.test.mjs`**
   - `L185-L313`：新增 `GameAudio wires master, sfx and music channels independently with zero-channel isolation`，以假 `AudioContext` 断言主/音效/音乐三路增益值、路由拓扑、单路归零隔离、`setVolume` 兼容与非法值 clamp。
   - `L315-L324`：新增 `settings contract includes 3-channel volumes, legacy migration, tutorial toggle and reset defaults` 契约单测。
5. **`tests/visual.test.mjs`**
   - `L1135-L1415`：新增 `settings r11: legacy volume migration, 3-channel persistence, tutorial sync, reset defaults and 3-viewport modal layout` 浏览器回归测试，覆盖旧存档迁移（含 `volume: 0`）、非法值校验、三路滑杆落盘与 `GameAudio` 联动、`#setting-tutorial` 与 `#tutorial-toggle` 双向同步、「恢复默认」保留 `quality`/`tutorial` 且即时刷新控件，以及 `960×540` / `844×390` / `390×844` 三档视口（主菜单与局内暂停两种形态）的弹窗边界、零横向溢出、底部按钮防重叠与内部滚动可达性实测。

## 四、三档视口实测（设置弹窗）

在 `960×540`、`844×390`、`390×844` 三档视口下，分别对**主菜单「设置」**（2 个底部按钮）与**局内「暂停与设置」**（含暂停提示条 + 3 个底部按钮）进行真实浏览器像素与滚动实测：

| 视口 | 形态 | 弹窗外框（`w×h @ x,y`） | `.modal-body` 可视高 / 内容高 / 最大滚动 | 底部栏高与按钮尺寸（px） | 结论 |
| --- | --- | --- | --- | --- | --- |
| `960×540` | 主菜单设置 | `720×497 @ 120,22` | `326 / 771`（`maxScroll=445`） | `footH=93`；`恢复默认 85×39`、`完成 130×54` | 视口内无溢出、零横向滚动、头底固定不遮挡、10 行设置与底部提示滚动可达 |
| `960×540` | 局内暂停设置 | `720×497 @ 120,22` | `326 / 803`（`maxScroll=477`） | `footH=93`；`恢复默认 85×39`、`返回标题 130×43`、`继续对战 135×54` | 三按钮不重叠无裁切、弹窗严格在视口内 |
| `844×390` | 主菜单设置 | `720×370 @ 62,10` | `255 / 667`（`maxScroll=412`） | `footH=57`；`恢复默认 85×36`、`完成 88×36` | 矮横屏上下留白 10px 不裁顶底、零横向溢出、滚动顺畅 |
| `844×390` | 局内暂停设置 | `720×370 @ 62,10` | `255 / 699`（`maxScroll=444`） | `footH=57`；`恢复默认 85×36`、`返回标题 80×36`、`继续对战 92×36` | 三按钮单行齐高不重叠、末行与说明完整滚入视区 |
| `390×844` | 主菜单设置 | `367×776 @ 12,34` | `651 / 724`（`maxScroll=73`） | `footH=61`；`恢复默认 81×38`、`完成 88×38` | 竖屏零横向溢出、滑杆与数值读数不换行不截断 |
| `390×844` | 局内暂停设置 | `367×776 @ 12,34` | `651 / 756`（`maxScroll=105`） | `footH=61`；`恢复默认 81×38`、`返回标题 76×38`、`继续对战 88×38` | 三按钮单行齐高不重叠、无遮挡无裁切 |

## 五、验证记录

- `npm run check`：通过（退出码 0，全部 12 个 `dist/*.js` 模块语法校验通过）。
- `npm test`：**114 / 114 通过**（0 失败，0 跳过，耗时 1156.5s；基线 111 + 本轮新增 3 项：`tests/hud.test.mjs` 新增 2 项、`tests/visual.test.mjs` 新增 1 项）。
- 既有视觉基线无漂移：`title` `0.00%`、`select` `0.00%`、`spawn` `0.46%`、`river` `1.13%`、`dead` `0.57%`。

## 六、未修差异

- `cameraShake`（镜头震动开关）：原版默认开启（`cameraShake: true`）并在设置中提供开关；本地渲染层目前无镜头震动实现，按简报本轮不做，避免提供无效假开关。
