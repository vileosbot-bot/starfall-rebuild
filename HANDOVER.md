# r128 建筑摧毁事件与特效 · 2026-12-13
已接手 starfall-polish-r128-structure-events-20261213，基线 polish-r120-sim-gaps。已通读简报，正在核对建筑死亡、事件、公告和特效。
已核对 _kill、_event、_effect、公告测试及 VfxController.update、_onEffect 和现有爆发。未找到 orig-ref 或独立台账，按简报与基线约定执行。
sim 已为两类 death 增加 vfx 与 unitId，新增 towerDestroyed、gameOver 和 endTime，保留旧事件与奖励。
已接入 VfxController 的增量分发。塔使用裂纹和重力碎片，水晶使用光柱、涟漪和光粒，按画质缩放。
已扩展 objective-announce、gameover-announce，并新增 structure-vfx 高低画质触发、去重、回收测试。
npm run check、gameover-announce 2/2、objective-announce 5/5 通过。特效首轮将普通命中环计入摧毁效果，按建筑死亡色区分。
sim 53 通过、1 浏览器用例跳过。特效次轮发现 advanceDecal 在延迟帧只扣 delay，回收测试改按 60 FPS 推进。
DONE。structure-vfx 2/2 通过。共 62 通过、0 失败、1 因缺少 Playwright 跳过。REPORT 已追加本轮依据、字段与验证结果。未操作 Git，未跑全量、visual、character。
