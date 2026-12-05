# 第 8 轮逻辑报告 · 对局与地图目标播报

## 差异表

| 事件 | 原版依据 | 本轮前 | 本轮结果 |
| --- | --- | --- | --- |
| match_start | 音效「战斗开始」2.8 秒，横幅「对战开始」，副文案「摧毁敌方水晶就赢」 | 构造结束只发 start | 每局发一次中立播报 |
| minions_spawn | 音效「小兵出击」1.5 秒，横幅「小兵出发」，副文案「跟着小兵去打架更安全」 | 每波发 wave | 首波另发一次中立播报 |
| tower_destroyed | 音效「摧毁防御塔」2.2 秒；倒塔时记录摧毁方以及补刀英雄（如有） | tower 有路和层级，缺少播报与补刀者信息 | 倒塔时发摧毁方播报 |
| super_minions | 音效「超级兵出击」1.7 秒，横幅按阵营显示「我方超级兵出击」或「敌方超级兵出击」 | 敌方高地塔倒后编入超级兵，缺少播报 | 每队每路首次编入时发一次 |
| epic_spawn | 音效「史诗野怪出现」，横幅「{怪名}已刷新」 | 史诗营地只发 spawn | 每次刷新另发中立播报 |
| epic_slain | 音效「史诗野怪被击杀」2.2 秒，横幅「我方击败{怪名}」或「敌方夺得{怪名}」 | 英雄击杀史诗怪只发 monster | 另发击杀方播报，附英雄和野怪信息 |

## 本轮修项

原版取证使用只读的 game-only.js（zS 音效定义）及 index.html（横幅标题与模拟触发点）。在 index.html 中定位到六个键的实际发射点。Fj 在波次递增后判断 wave === 1；Nj 在敌方该路高地塔消失、该波加入 super 时检查 superAnnounced[队][路]。两项去重规则均有直接依据。

根因是模拟层在创建对局、生成兵线和结算地图目标时只写入旧事件，横幅消费者收不到对应的 announce。以下为新增事件载荷，省略由 World._event 分配的 id 和 time。team 使用模拟层的 blue、red 或 neutral。

| 位置（dist/sim.js） | 事件契约 | 回归位置（tests/objective-announce.test.mjs） |
| --- | --- | --- |
| 2767，构造末尾 | `{type:'announce', key:'match_start', text:'对战开始', team:'neutral'}` | 19，建局后连续出两波，开局播报总数为一 |
| 3416，首波 | `{type:'announce', key:'minions_spawn', text:'小兵出发', team:'neutral'}` | 19，生成前零条，第一、二波后均为一条，wave 累计两条 |
| 3299，塔死亡 | `{type:'announce', key:'tower_destroyed', text:'摧毁防御塔', team, killerId, lane, tier, towerName}`。team 为摧毁方，英雄补刀取其 id，否则为 null。其余字段取自被摧毁的塔，towerName 取 target.name。 | 32，红蓝英雄和小兵补刀，核对完整载荷与 tower 数量 |
| 2732、3421，超级兵编队 | `{type:'announce', key:'super_minions', text:'超级兵出击', team, lane}`。team 和 lane 均取自本次出兵，已发组合存于对局实例。 | 49，逐层拆塔，覆盖倒塔与出兵的时序、同路后续波、同队另一路、对手同一路 |
| 3457，史诗营地刷新 | `{type:'announce', key:'epic_spawn', text:monsterName+'已刷新', team:'neutral', monsterName, variant}` | 66、92，两种史诗怪分别首刷及重刷，普通营地为零条 |
| 3323，英雄击杀史诗怪 | `{type:'announce', key:'epic_slain', text:(team==='blue'?'我方击败':'敌方夺得')+monsterName, team, killerId, monsterName, variant}`。team 和 killerId 取自补刀英雄，两类史诗事件的 monsterName 取自野怪定义，variant 为 abyss_drake 或 star_colossus。 | 66、92，两方英雄分别击杀，校验普通怪与非英雄补刀的排除条件 |

### 验证记录

基线 npm test 共 99 项，通过 99 项，失败 0 项，跳过 0 项。工作树内 node --test tests/objective-announce.test.mjs 通过 5/5，npm run check 通过。修复后首次全量 npm test 共 104 项，通过 103 项，失败 1 项，跳过 0 项。唯一失败为 tests/visual.test.mjs:152 的死亡画面截图超过 Playwright 的 30 秒时限；此前四张快照均在阈值内。按原配置重跑完整 npm test，通过 104/104 项，失败 0 项，跳过 0 项。

交付复核时已逐项对照简报，核对全量测试日志（104/104），并在当前工作树重跑新增回归（5/5）及 npm run check（通过）。

## 未修差异

横幅呈现和音效由并行 UI 工作树负责，本报告的契约和回归覆盖模拟事件。

## 待总管定清单

合并时与 UI 工作树联验六种播报的展示与音效。模拟层没有待裁定的触发规则。
