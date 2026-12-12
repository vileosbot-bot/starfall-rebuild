# r121 特效事件批续派 · 交接（2026-12-13）
request-id: starfall-polish-r121-vfx-events-20261213-b
基线：polish-batch-20261213-0002
状态：DONE（本地实现、定点测试、语法检查、REPORT 与 HANDOVER 均已落盘；未动 sim 与 Git）

## 白名单改动
- `dist/vfx.js`：新增 `VFX_EVENT_TYPES`、`VFX_EVENT_PALETTES`、`normalizeVfxEvent`；`VfxController` 接入 `_consumeEvents` / `triggerEvent`（支持 `id` 水位、无 `id` 测试桩对象去重与跨别名时间窗去重）并实现五类专用特效：
  1. `monster_slain`（GAP-394/395）：变体配色灵环/旋纹/光柱/灵尘/尘雾/击杀者牵引丝带。
  2. `buff_gain`（GAP-396/397）：蓝/红/史诗/通用配色，跟随目标扩散环/旋纹/光柱/双光环/盘旋升腾轨道灵尘，兼容 `sim` 既有 `type:'buff'`。
  3. `epicSlain`（GAP-398/399）：巨龙/巨灵分色两阶段爆发（t=0 裂地/14m 天柱/射线/星尘/队友祝福环/牵引；t=0.22s 二次涟漪/余烬），兼容 `announce(epic_slain)` 与营地坐标回退。
  4. `tower_destroyed`（GAP-400/401）：失守阵营配色两阶段倒塌（t=0 裂地/8.5m 柱/重力石块/烟尘；t=0.28s 余震与落石），兼容 `tower` + `announce(tower_destroyed)` 自动去重。
  5. `core_destroyed`（GAP-402/403）：失守阵营配色三阶段终局晶爆（t=0 裂地/18m 水晶天柱/横纵双环/射线/晶块；t=0.30s 冲击烟浪；t=0.65s 终幕星环与星屑），兼容 `victory` 事件去重。
- `tests/vfx-events.test.mjs`（新增）：8 项定点测试覆盖五类结构化桩、真实 `World` 兼容、去重、非法输入、跟随、延时阶段、低画质与双渲染器图元契约。
- `REPORT.md`：末尾追加 r121 完整报告（含 `sim.js` 五类事件缺口、无原版沙盒说明与 DONE 汇总）。

## 验证结果
- `npm run check`：通过（15/15 `dist/*.js` 语法检查通过）。
- 相关单文件测试（7 份）：79 pass / 0 fail / 0 skip（`vfx-events` 8、`dash-vfx` 9、`status-vfx` 5、`env-fx` 26、`render-ring-float` 12、`render-xray-decal` 10、`render-attach-prewarm` 9）。
- 未运行全量/visual/character 测试，未触碰 `sim` 与 Git。

DONE
