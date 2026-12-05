# 星陨战纪第 7 轮逻辑报告

基线为总管指定的 main a9ea320。本轮只修团灭播报。

## 1. 差异表

| 核对项 | 原版与定位片段 | 本轮修复前 | 结论 |
| --- | --- | --- | --- |
| 英雄死亡后触发团灭 | `orig-ref/index.html` 的 `case"hero":wW(n,t,a,e)` 进入死亡结算。`wW` 在个人播报分支之后检查同队英雄，定位 `y.team===t.team&&y.alive` 和 `g\|\|n.emit({type:"announce",key:"ace",team:p`。 | `dist/sim.js` 的 `_kill` 标记英雄死亡后，仅按既有优先级选择个人播报，随后清理连杀与伤害记录。 | 确认缺少团灭事件。最后一名英雄死亡即发，同次个人播报保留。没有延时、击杀者存活或英雄归属条件。 |
| 事件队伍与文案 | 同一函数 `const p=t.team===0?1:0` 取受害方的对方。`orig-ref/index.html` 横幅函数 `m(p,g)` 中 `y=p.team===g.team` 比较事件队伍与玩家视角队伍。`case"ace"` 标题为“团灭”，同队显示“敌方全员阵亡，趁现在推塔！”，异队显示“我方全员阵亡，守住水晶！”。 | 模拟层已有红蓝队伍及 announce 事件，但团灭时没有相应的 key、text、team。 | team 表示哪一方造成团灭，红蓝对称。本作玩家在蓝方。 |
| 播报定义与优先级 | `orig-ref/game-only.js` 中 `ann_ace:yi("ace","团灭",3.2,-12,!0)`、`ace:{bpm:120`、`victory:100,defeat:100,ace:90,penta_kill:85`，以及 `eM=new Set` 末项 `"ace"`。 | 模拟层没有发出可供 UI 排队的 ace。 | 模拟层负责产生独立事件，显示优先级和音效由 UI 路处理。 |

核对方法：用 Node 对两个原版文件搜索 ace 字面量并提取命中处上下文。`game-only.js` 可定位播报定义，实际发出点在 `index.html` 的 `wW` 末尾，位于 `if(e)` 外。触发条件已直接核实。

## 2. 团灭播报

事件契约为 `{type:'announce', key:'ace', text:'团灭', team: OTHER[target.team]}`。team 取 `'blue'` 或 `'red'`；通用事件记录器照常附加 id 和 time。原版发出事件时不携带 text，重建版按原版横幅标题填写“团灭”。

回归定位：`tests/ace-announce.test.mjs:14` 覆盖红蓝双方、四人阵亡静默、五杀与 ace 同发、对尸体再次造成伤害不重复播报；第 35 行覆盖防御塔无英雄归属的最后一击，以及自然复活后的第二次团灭；第 51 行覆盖 ace 分别与连杀、终结共存。测试通过 World._damage 造成致死伤害，通过 World.step 推进复活。

按总管追加授权，仅更新 `tests/streak-announce.test.mjs:12` 的旧事件序列断言。五杀全灭时校验 kill、penta_kill、ace，其余场景保持原有预期。

实现位于 `dist/sim.js:3283`。英雄死亡已置 alive=false，个人播报已结算，此时检查受害队是否仍有存活英雄。全灭时通过既有事件记录器追加 ace，使用受害队的对方作为 team。复活直接恢复英雄的存活状态，下次全灭即可再次触发。

| 验证 | 结果 |
| --- | --- |
| 修改前运行 npm test | 93/93 通过，零跳过。 |
| 修改前单跑四条新增回归 | 四条均因缺少 ace 失败，红蓝五杀场景仅收到 penta_kill。 |
| 修改后运行 npm run check | 通过。 |
| 修改后运行 npm test | 97/97 通过，零失败、零跳过，包含触屏和视觉回归。 |

工作目录缺少 node_modules。按简报尝试 npm ci 时，npm 因仓库无锁文件返回 EUSAGE。package.json 未声明依赖，测试直接使用 Node 和宿主浏览器环境。

## 3. 未修的差异

本轮没有其他已确认差异。多杀显示封顶沿用总管核对结论。

## 4. 未解决或待总管定事项

无。
