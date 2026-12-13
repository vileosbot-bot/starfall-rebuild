# r145 模拟细节第二批 · 2026-12-13
starfall-polish-r145-sim-detail2-20261213，基线 polish-r128-structure-events。
- 已核对 ../starfall-rebuild-polish-r98-monster/REPORT.md「r98 野怪仇恨体系」、本报告 r120/r128、dist/sim.js 和定点测试。未找到 r136 独立材料、REGISTER.md 或 orig-ref/index.html，按 r145 简报「任务」和基线执行。原版偏移沿用 r98 记录 DW @1886925、zW @1887000、PW @1886399、iS @1902619，新增细节为本地推断。
- dist/sim.js _tickMonster 脱战立即清追击路线和仇恨时间，归巢每秒恢复 20%，到家停步，满血按浮点容差解除保护。保留闲置 2.5%。monster-aggro 9/9，含普通怪和星陨巨灵。
- 巨龙 _tickMonster 以同一 0.9 秒扇形预警安排四段吐息，_dodgeArea 按同次施法共享反应起点和躲避判定，_kill 与 _processPending 清除死亡预警和后续伤害。monster-aggro 11/11，首次死亡用例受升级加血影响，已在奖励后取血量。未给巨灵新增无依据的技能。
- dist/sim.js _tickMinion 失去目标后立即重选或沿线推进，换目标清旧路径。minion-behavior 12/12，含追击中死亡和援护改道。_tickStructure 已加入失锁重选和受害阵营检查，待验证。
- npm run check 通过，sim 55 通过、1 项缺 Playwright 跳过。塔在目标越界、消失、死亡时立即重选，保留在途弹道，有效锁定仍按 0.1 秒扫描。
- 最终复核复用塔当前目标，吐息测试经 _dodgeArea 验证反应边界。npm run check 通过，逐个 node --test tests/<文件名>.test.mjs，monster-aggro 11、monster-behavior 10、minion-behavior 12、ai-dodge 5、cast-system 22、objective-announce 5、gameover-announce 2、sim 55 通过。
DONE — 野怪归巢回血、巨龙吐息预警与中断、兵线推进和塔换靶均已覆盖。改动 dist/sim.js、tests/{monster-aggro,minion-behavior,sim}.test.mjs、HANDOVER.md、REPORT.md。新增 7 项测试，合计 122 通过、0 失败、1 项缺 Playwright 跳过。未操作 Git，未跑全量、visual 或 character。
