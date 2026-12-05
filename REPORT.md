# 第 9 轮打磨报告 · 水晶终局播报

## 差异表

| 项目 | 原版值 | 本轮改前值 | 结论 |
| --- | --- | --- | --- |
| 水晶摧毁播报 | gameOver 后立即发 announce，team 0 胜为 victory，否则为 defeat；team 为胜方 | dist/sim.js 原第 3305 行只发 victory | 改后双方均按胜方发一次终局播报 |

## 本轮修项

只读核对 orig-ref/index.html:9451 的 XW 函数：胜方取被摧毁水晶的对方，设置终局状态后顺序发出两个事件。无需采用 fallback。

工作树缺少 node_modules 和锁文件，npm ci 因缺锁文件返回 EUSAGE。package.json 无依赖，测试使用 Node 内置运行器；已直接启动基线 npm test。

### 终局事件契约

`dist/sim.js:3306` 以被摧毁水晶的敌方为胜方，按以下顺序调用事件队列。两个事件均由 `_event`（第 2782 行）附加各自的 id 和当前模拟时间 time。

| 胜方 | 第一个事件 | 第二个事件 |
| --- | --- | --- |
| 蓝方 | `{type:'victory',text:'胜利 · 敌方水晶已摧毁',team:'blue'}` | `{type:'announce',key:'victory',text:'胜利 · 敌方水晶已摧毁',team:'blue'}` |
| 红方 | `{type:'victory',text:'失败 · 我方水晶已摧毁',team:'red'}` | `{type:'announce',key:'defeat',text:'失败 · 我方水晶已摧毁',team:'red'}` |

`dist/sim.js:3183` 在已有胜方时拒绝对水晶的后续伤害，确保即使双方水晶都已解锁，胜方和终局事件也只结算一次。

`tests/gameover-announce.test.mjs:5` 的两个用例逐级摧毁双方中路塔，然后击破水晶，断言完整事件载荷与先后顺序。重复攻击已毁水晶、攻击另一颗水晶并推进模拟后，再次核对胜方和事件队列。

### 验证与续跑记录

- 已核对原简报、现有回归和水晶死亡分支。沿用上次的原版核对结果和双向回归，重新运行改前全量测试。
- 已只读复核原版 index.html:9451，确认 gameOver 在前、announce 在后，team 为胜方。修前 _damage 会拒绝已死亡目标，但可继续伤害另一颗已解锁的水晶。
- 修前定向回归 0/2 通过。蓝胜与红胜均收到原 victory 事件，均缺少紧随其后的 announce。
- 修前全量 npm test 已完成，退出码 1。输出过滤未保留汇总计数，以上两处缺失已由定向回归独立确认。
- 已保存 dist/sim.js。水晶首次死亡先发原 victory 再发 announce，共用胜方和文案；已有胜方时，_damage 对水晶直接返回 0。
- 修后定向回归 2/2 通过；npm run check 通过（退出码 0）。
- 修后全量 npm test 通过：106/106，失败 0，跳过 0，取消 0，退出码 0。

## 未修差异

本轮逻辑差异已修复。终局横幅的 UI 映射由并行 UI 任务负责。

## 待总管定清单

无。
