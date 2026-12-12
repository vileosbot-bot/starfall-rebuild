# r119 2D 渲染与镜头计时 · 交接（DONE）
- request-id：`starfall-polish-r119-render2d-camera-20261213` ｜ 基线：`polish-batch-20261213-0002`
- 状态：**DONE**（白名单内改动、定点单测、`npm run check` 与 `REPORT.md` 均已完成落盘，未动 Git）

## 白名单改动核对
- `dist/render.js`：
  - GAP-404：`delayedShakes`、`scheduleShake(delay, amount, x, y)`、`shake(..., delay)`、`_stepDelayedShakes(dt)`，纯渲染 `dt` 推进、无 `setTimeout`，`clearShake/setCameraShake(false)/resetCamera` 同步清空。
  - GAP-405：`MAX_FRAME_DT = 0.1`、`clampFrameDt(dt)`，`draw()` 入口与 `_stepShake()` 统一 clamp 至 `[0, 0.1]`。
  - GAP-406：`this.rig = { focus: this.camera }`、`_syncRigFocus()`、`_shakeFocus()`、`shakeAttenuation(x, y)`，优先以 `rig.focus`（兼容 2D/3D）为衰减基准，旧桩回退 `camera`。
  - GAP-407：`setMinimap(target, drawFn)`、`refreshMinimap(world, markers, override)` 与 `draw()` 末逐帧刷新（无节流，支持 `options.minimap`/`minimapMarkers` 覆盖与禁用，`drawMinimap` 补空保护）。
  - GAP-408：`CAMERA_FOLLOW_OFFSET_Y = -1.65`，统一 `resetCamera`、远距跳切与平滑跟随。
- `tests/render2d-camera.test.mjs`（新增）：6 项定点单测全覆盖 GAP-404~408。
- `REPORT.md`：末尾已追加 r119 完整报告与 `DONE` 汇总（已注明沙盒无原版参考文件，依据简报与台账）。

## 验证结果（Node v18.19.1）
- `npm run check`：通过（15/15）。
- `node --test tests/render2d-camera.test.mjs tests/camera-align.test.mjs tests/minimap-system.test.mjs tests/minimap-markers.test.mjs tests/minimap-peek.test.mjs tests/portraits-radar.test.mjs tests/hit-shake.test.mjs`：51 pass / 0 fail。
- `node --test --test-name-pattern="camera shake math|both renderers|3D shake|Renderer3D and Canvas2D" tests/camera-shake.test.mjs`：4 pass / 0 fail。
- 未跑全量、`visual`、`character-*`；未操作 Git。`dist/app.js` 接线留后续合批路处理。

DONE
