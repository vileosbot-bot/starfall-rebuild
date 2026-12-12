# r120 sim 差距批 · 2026-12-13
已接手 starfall-polish-r120-sim-gaps-20261213-b，基线 polish-r108-ult-process。已通读简报，开始核对七项。
核对完成。未找到 orig-ref 或独立台账。基线已有被动免控和翻滚闪现排队。击杀回溯与助攻同为 10 秒，需隔离测试经验分配。
已改网格查询边距、建筑净空和经验分配。
已统一眩晕与队列入口，红 buff 旋转期间只保留灼烧。开始定点验证。
定点测试已写入 cast-system 和 tower-collision。
首轮 tower-collision 8/8，cast-system 20/21。经验夹具误用不存在的 w.heroes，改从完整 entities 取两名队友。
夹具修复后 105 项通过。末次核查补齐吐息 7.5 + 半径查询及测试。
DONE。npm run check 通过，cast-system 22、tower-collision 8、unit-collision 11、skill-timing 12、sim 53，合计 106/106。REPORT 已追加，未操作 Git 或跑全量、visual、character。
