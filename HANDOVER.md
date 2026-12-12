# r106 镜头断言返工 · 2026-12-13
request-id: starfall-polish-r106-camera-assert-20261213
已读简报，定位到 visual 出生点旧断言。已核对冻结场景与相机投影。
定点探针已完成。960×540 出生点 (-54,54)，台高 0.28，中心地面 (-54.00004,51.13005)，无钳制。
偏移 (-0.0000085,+65.27972) px 符合 lead -2.87，旧上限 64.8 px 过时。零/反向 lead 分别为 -6.32/-68.70 px。
已改 tests/visual.test.mjs，保留横向 <3 px，纵向改为向下 65.28 ± 2 px@540p。
npm run check 通过，camera-align 7/7。新断言定点验证通过，能拦截零/反向 lead 和两轴各 ±0.1 单位偏移。
DONE · 仅改测试与两份交接文档，未动运行时代码或 Git。未跑 visual/全量，待 CI 验证 visual-ui 与 visual-scenes。
