# 星陨打磨第 12 轮（UI 路）报告

> 基线 `main ebdebcf`（第 11 轮 PR #27/#28 已合并，全量测试 116 项）。未触碰 Git，未提交、未推送，未修改 `dist/sim.js`。

## 一、原版依据与定位结果

原版只读文件：`/home/hatch/workspace/goals/1-1/tracks/visual-refine-01/orig-ref/index.html`（通过 Python 正则检索 `cameraShake`、`setCameraShake`、`镜头震动`、`shake` 定位内联脚本全文）。

| 项目 | 定位位置（字符偏移） | 原版机制总结 |
| --- | --- | --- |
| 默认设置与持久化 | `@1487265`、`@1487775` | 默认表 `dk` 含 `cameraShake: true`，存于 `starfall.settings.v1`；读回按 `typeof e.cameraShake === "boolean"` 校验 |
| 设置面板位置与文案 | `@1490657`、`@1492436` | 画面分组内「镜头震动」行紧接在「显示帧率」行之后（`画质` → `显示帧率` → `镜头震动`），控件状态随设置同步刷新 |
| 渲染器开关接线 | `@718369`、`@1952137`、`@1955221`、`@1955434` | 渲染器暴露 `setCameraShake(enabled)` 写入 `rig.shakeEnabled`；创建渲染器、设置变更（`cameraShake !== undefined`）、重建渲染器时均调用 |
| 镜头震动算法（trauma 模型） | `@670998`、`@673160`、`@675070` | `class WL` 维护 `shakeEnabled`、`trauma (0..1)`、`shakeTime`：`shake(amount)` 在开启时累加并 clamp 至 `1`；`update(dt)` 以二次强度 `d = trauma²` 叠加多频正弦波（X 轴 `61.3/37.1`、Y 轴 `53.7/29.9`、Z 轴滚转 `44.3`），幅度按 `distance * tan(fov/2) * min(1, aspect) / 10.4` 缩放（X×`0.55`、Y×`0.45`、roll×`0.012`），随后线性衰减 |
| 距离衰减 | `@879816` | VFX 层 `shake(amount, x, y)` 计算事件点与相机焦点的平面距离：`dist <= 12` 为满幅 `1`，`dist >= 32` 衰减为 `0`，中间线性过渡 |
| 原版关键事件触发分档 | `@856084`、`@857148`/`@857696`、`@860637`、`@832850`/`@833559`/`@835823`/`@836675` | 防御塔摧毁 `0.45`、水晶摧毁 `0.25 -> 0.5` + 余震 `0.15`、玩家阵亡 `0.3`（他方英雄阵亡 `0.15`）、史诗野怪（河道巨龙 `0.2–0.3` / 星陨巨灵 `0.3–0.4`） |

## 二、本轮实现与改动文件/行号

本轮修改文件：白名单内 `dist/app.js`、`dist/render3d.js`、`dist/render.js`、`tests/camera-shake.test.mjs`（新建）、`REPORT.md`，以及已提前说明理由的最小同步文件 `tests/visual.test.mjs`。

1. **`dist/app.js`**
   - `L30-L46`：`DEFAULT_SETTINGS` 新增 `cameraShake: true`；读取 `sf-rebuild-settings` 时按 `typeof saved.cameraShake === 'boolean'` 校验回默认。
   - `L62`：`saveSettings()` 新增 `renderer?.setCameraShake?.(settings.cameraShake)`，保证开关切换与「恢复默认」实时同步至当前渲染器。
   - `L147-L161`：`makeRenderer()` 在 WebGL2 (`Renderer3D`) 与 Canvas2D 回退 (`Renderer`) 创建时均调用 `r.setCameraShake?.(settings.cameraShake)`；`startMatch()` 复用渲染器时再次同步 `settings.cameraShake`。
   - `L540-L545`、`L581-L604`：新增 `shakeStrengthForPos(pos, nearAmount, farFloor)`，在 `updateHUD()` 事件处理中按原版事件口径分档触发克制震动（衰减速率 `1.5/s`，0.33–0.43s 归零）：
     - 水晶摧毁（`victory`）：`0.65`（全图可感，实测约 `0.43s` 归零、首帧位移 3D `5.26px` / 2D `4.51px`）
     - 防御塔摧毁（`tower`）：近处 `0.52`、远处轻震 `0.26`（`12..32` 距离衰减，实测约 `0.35s` 归零、首帧位移 3D `3.30px` / 2D `2.83px`）
     - 史诗野怪击杀（`announce/epic_slain`）：星陨巨灵近处 `0.55` / 河道巨龙近处 `0.48`、远处轻震 `0.24`（约 `0.32–0.37s` 归零）
     - 玩家阵亡（`kill` 且 `victimId === player.id`）：`0.48`（实测约 `0.33s` 归零、首帧位移 3D `2.79px` / 2D `2.39px`）
     - 附近他方英雄阵亡（`kill`）：近处 `0.25`（按 `12..32` 距离衰减至 `0`）
   - `L625-L648`：`openSettings()` 在「显示帧率」行之后紧接新增「镜头震动」开关（`#setting-camera-shake`，默认开）；`syncControls()` 与复选框变更监听接入 `cameraShake`；「恢复默认」通过解构 `DEFAULT_SETTINGS` 自动将 `cameraShake` 复位为 `true` 并刷新控件、渲染器与本地存储。
   - `L804`：`window.__starfall.advance()` 在确定性截图路径末尾调用 `renderer.clearShake?.()`，确保冻结基线快照不受历史事件残留震动干扰。
2. **`dist/render3d.js`**
   - `L12`、`L36-L54`：导出 `SHAKE_DECAY = 1.5` 与纯函数 `stepCameraShake(state, dt, unit)`（二次强度 `trauma²` + 多频正弦波 + 线性衰减至零）。
   - `L215`：构造函数初始化 `this.cameraShake = { enabled: true, trauma: 0, time: 0, offset: { x: 0, y: 0, roll: 0 } }`。
   - `L309-L360`：`resize()` 二分求焦距时屏蔽临时震动偏移；`_updateCamera()` 仅将 `shakeOffset` 叠加到视图相机 `eye`/目标点与轻微 `roll`（不改动 `this.camera` 逻辑坐标，零震动时与原矩阵完全一致）；实现 `cameraShakeEnabled`、`setCameraShake(enabled)`、`getCameraShake()`、`clearShake()`、`getCameraShakeOffset()`、`shake(amount, x, y)`（支持 `12..32` 距离衰减）及 `_stepShake(dt)`；关闭开关立即清空残留震动。
   - `L369`、`L416`：`resetCamera()` 重置震动状态；`draw()` 每帧在 `_updateCamera()` 前推进 `_stepShake(dt)`。
3. **`dist/render.js`（2D 回退路径同步覆盖）**
   - `L7`、`L79`、`L95-L133`、`L240`：同步实现与 3D 渲染器同名同语义的 `setCameraShake(enabled)`、`getCameraShake()`、`cameraShakeEnabled`、`shake(amount, x, y)`、`clearShake()`、`getCameraShakeOffset()` 与 `_stepShake(dt)`；仅在 `worldToScreen` / `screenToWorld` 中叠加/反算屏幕偏移，不改动 `this.camera` 逻辑坐标。
4. **`tests/camera-shake.test.mjs`（新建）**
   - 共 4 项回归测试：纯数学衰减与关闭归零单测、`Renderer3D`/`Renderer` 双渲染器接口与距离衰减单测、`dist/app.js` 契约单测，以及 WebGL2 + Canvas2D 端到端浏览器实测（默认开、实时开关、恢复默认、关闭零偏移、开启非零偏移并衰减归零、四档视口布局与真点击校验）。
5. **`tests/visual.test.mjs`（最小同步 3 处）**
   - **改动理由**：第 11 轮新增的 `settings r11` 用例在 `L1217`（新用户默认设置 `deepEqual`）、`L1322`（恢复默认落盘 `deepEqual`）与 `L1381`（断言设置行总数等于 `10`）固定断言第 11 轮尚未加入 `cameraShake` 时的 10 项设置。本轮按任务补齐 `cameraShake: true` 后，仅对上述 3 处做最小同步（加入 `cameraShake: true`，设置行数从 `10` 更新为 `11`）。

## 三、四档视口实测（设置面板「镜头震动」行）

在 `960×540`、`1280×720`、`844×390`、`800×600` 四档视口下，分别对**主菜单「设置」**与**局内「暂停与设置」**实测弹窗边界、横向溢出、行顺序（紧随「显示帧率」之后）、中心点命中（`elementFromPoint` 无遮挡）以及真实点击翻转开关：

| 视口 | 形态 | 弹窗外框（`w×h`） | `.modal-body` 可视高 / 内容高 | 「镜头震动」行（`w×h @ x,y`） | 命中与实点结果 |
| --- | --- | --- | --- | --- | --- |
| `960×540` | 主菜单设置 | `720×497` | `326 / 839` | `666×68 @ 147,291` | `hit=true`，无遮挡无错位，点击翻转正常 |
| `960×540` | 局内暂停设置 | `720×497` | `326 / 871` | `666×68 @ 147,291` | `hit=true`，点击实时同步渲染器状态 |
| `1280×720` | 主菜单设置 | `720×662` | `491 / 839` | `666×68 @ 307,464` | `hit=true`，无遮挡无错位，点击翻转正常 |
| `1280×720` | 局内暂停设置 | `720×662` | `491 / 871` | `666×68 @ 307,464` | `hit=true`，点击实时同步渲染器状态 |
| `844×390` | 主菜单设置 | `720×370` | `255 / 727` | `686×61 @ 79,211` | `hit=true`，矮横屏滚动可达、零横向溢出 |
| `844×390` | 局内暂停设置 | `720×370` | `255 / 759` | `686×61 @ 79,211` | `hit=true`，点击实时同步渲染器状态 |
| `800×600` | 主菜单设置 | `720×552` | `381 / 839` | `666×68 @ 67,349` | `hit=true`，无遮挡无错位，点击翻转正常 |
| `800×600` | 局内暂停设置 | `720×552` | `381 / 871` | `666×68 @ 67,349` | `hit=true`，点击实时同步渲染器状态 |

## 四、验证记录

- `npm run check`：通过（退出码 0，全部 12 个 `dist/*.js` 模块语法校验通过；续跑复验通过）。
- `node --test tests/camera-shake.test.mjs`：**4 / 4 通过**（WebGL2 首帧位移：防御塔 `3.30px/0.35s`、玩家阵亡 `2.79px/0.33s`、水晶 `5.26px/0.43s`；Canvas2D 首帧位移：防御塔 `2.83px/0.35s`、玩家阵亡 `2.39px/0.33s`、水晶 `4.51px/0.43s`）。
- 全量 `npm test`：**120 / 120 通过**（总计 `120` 项，通过 `120`，失败 `0`，跳过 `0`，取消 `0`，退出码 0，耗时 `1691434ms` / 约 `28m12s`；原基线 116 项 + 本轮新增 `tests/camera-shake.test.mjs` 4 项，含 `tests/visual.test.mjs` 全部用例与 `settings r11` 3 档视口校验均通过）。
  - 视觉回归基线数值：
    - `title`：`mean diff 0.08`，`changed pixels 0.00%`
    - `select`：`mean diff 0`，`changed pixels 0.00%`
    - `spawn`：`mean diff 0.452`，`changed pixels 0.46%`
    - `river`：`mean diff 1.255`，`changed pixels 1.13%`
    - `dead`：`mean diff 0.588`，`changed pixels 0.32%`

## 五、未修差异

- 原版部分英雄单技能/暴击微震（`0.06–0.12`）未在本轮一并接入，本轮聚焦核心宏观战斗事件（防御塔/水晶摧毁、玩家阵亡、史诗野怪击杀与附近英雄击杀），避免高频普攻/小技能造成画面晃动疲劳。
- 原版设置弹窗采用分组标题（对战辅助 / 画面 / 声音），本地沿用既有单列设置面板样式；「镜头震动」已严格置于「显示帧率」行之后。
