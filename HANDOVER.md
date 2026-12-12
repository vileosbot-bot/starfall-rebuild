状态：DONE · starfall-polish-r95-cloth-20261212-01
已完成：调整 Verlet 时间积分、主链阻尼和身体球余量，扩展定点测试并记录前后对照。
改动：dist/cloth3d.js、tests/character-cloth-verlet.test.mjs、REPORT.md、HANDOVER.md。
进行中：无。未操作 Git，未改挂点。
下一步：全量留给 CI，本地未跑 visual 或 character 全套。
关键数字：npm run check 通过，定点 9/9。五英雄共 87 粒子，63 自由，每帧每链 1 轮。
30 Hz 对 60 Hz 最大偏差 0.2485 → 0.0445，变步长静置最大漂移 0.02633 → 6e−15。
