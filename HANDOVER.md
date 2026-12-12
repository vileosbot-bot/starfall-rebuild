# r103 冲刺逐帧化 · starfall-polish-r103-dash-20261213
基线 polish-batch-20261213-0002，GAP-097 / GAP-098 本地实现与定点验证完成。
- 已完整阅读简报。本机未找到 orig-ref/index.html，依据简报和本地技能语义实现。
- dist/sim.js 已分离瞬移与普通冲刺，按速度和剩余距离逐帧检查地形、建筑和目标。
- 坦克一技能撞英雄提前结算，战士二技能和刺客一技能穿透去重，刺客首次命中英雄返还冷却。
- 新增 tests/dash-timing.test.mjs 12 项，已排除高地塔与草丛视野对测试场景的干扰。
- 已同步 tests/sim.test.mjs、skill-timing 及 skill-vfx 的 fanwang、chengyaojin、jingke-liguang 时序断言。
- npm run check 通过，相关单文件定点测试共 91 项通过，0 失败。未运行全量、visual 或浏览器测试，未操作 Git。
- REPORT.md 已追加 r103 段。白名单外 vfx.js 会缓存预估落点和命中点，提前停止及沿途命中的视觉表现待复核。

DONE
