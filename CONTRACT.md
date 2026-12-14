# 星陨运行接口

运行入口是 [dist/index.html](dist/index.html)。`style.css` 和 `hud.css` 管理页面与战场布局，页面加载资源脚本并启动 `app.js`。运行时无需 npm 依赖。新增接口要同步核对调用方、测试和本文。

## 模拟与数据

[sim.js](dist/sim.js) 导出 `HEROES`、`ITEMS`、`MAP` 和 `World`。模拟应能在 Node 独立运行，不读写 DOM 或依赖浏览器时钟。以下列出跨模块使用的字段，允许扩展。

- 英雄定义含 `id/name/role/title/color/description/stats/skills/passive/build`。ID 为 tank、fighter、mage、marksman、assassin。基础属性包括 hp、mp、ad、armor、range、speed。技能按 Q/E/R 排列，含 name、key、description、castType、range、cooldown、mana。按等级取 `cooldowns[rank-1]` 和 `manaCosts[rank-1]`，等级 0 表示未解锁。
- 装备定义含 `id/name/price/category/description/icon/stats`。英雄的 `items` 保存六格装备 ID，空格为 null。
- 世界坐标 x、y 均在 ±57.5 内。地图含 bound、lanes（top/mid/bot 的坐标点列）、fountains、cores、towers、walls、bushes 和 camps。蓝红水晶分别位于 (-47,47)、(47,-47)。阵营为 blue、red、neutral。

```js
import { World } from './dist/sim.js';
const world = new World({ heroId: 'mage', difficulty: 'normal', seed: 1122, demo: false });
world.command({ type: 'move', x: -40, y: 40 });
world.step(1 / 30);
```

`app.js` 以秒为单位累积时间，固定每步 1/30 秒，每帧最多推进五步。`step(delta)` 忽略非有限值、非正值和暂停状态，单步上限 0.05 秒。胜负确定后仍可推进特效。读取 `time/player/entities/input/paused/score/winner` 获取状态。input 是方向向量 {x,y}，score 按 blue/red 计数，winner 初始为 null。

实体按 id 查询，通用字段包括 type、team、x、y、hp、maxHp、radius、alive、name。死亡英雄和建筑仍可留在列表，失效小兵会清理。英雄另有 heroId、role、mp/maxMp、level、gold、kills/deaths/assists、skillLevels、cooldowns、flashCooldown、healCooldown、respawnTimer、recallTimer、facing 和战斗属性。小兵按 lane 和 variant（melee/ranged/siege/super）区分，野怪按 variant 区分。塔有 lane 和 tier。建筑保护用 `isStructureVulnerable(entity)` 判断，同路低阶塔须先拆掉，任一路三阶塔失守即可攻击水晶。

## 对局存档

`world.serialize()` 返回含 version、nodes、checksum 的快照。`World.deserialize(snapshot)` 校验版本、校验和及状态后恢复实例，数据损坏或不兼容时抛错。存储操作留在浏览器层。hud.js 提供 SAVE_SLOTS 和 readSaveSlot、writeSaveSlot、loadSaveSlot、deleteSaveSlot，app.js 管理确认操作及设置和引导状态的恢复。

## 指令与事件

`world.command({type, ...参数})` 返回 `{ok, message?, queued?}`。接受排队技能不代表已经命中。由模拟检查状态、经济、目标、等级、法力和冷却，界面只提交意图。

| type | 参数与行为 |
|---|---|
| move / stop | move 传有限的 x、y，stop 取消移动、锁敌和待施法 |
| attack | 可传 targetId，省略时自动选敌 |
| cast | slot 为 0、1、2，x、y 为世界瞄准点。必需目标的技能找不到合法敌方英雄时返回失败且不耗蓝。范围技能可向空地释放 |
| flash / heal / recall | flash 可传 x、y，方向由 movementAim 解析。其余无需参数 |
| purchase / sell / autoBuy | 分别传 itemId、slot、enabled。交易与开关在暂停检查前处理，胜负确定后拒绝指令 |

`events` 按递增 id 追加 {id,time,type,text,team,...}，只保留最近 200 条，消费者按 id 去重，不能用数组长度作游标。`effects` 最多 400 条，含 id、kind、x、y、team、life、maxLife、radius，按类型增加终点、颜色、文字等字段。生命周期由模拟推进。

## 显示与输入

| dist 文件 | 接口与边界 |
|---|---|
| app.js | 串联选人、对局、设置、输入、固定步长模拟、渲染、音频与本地记录 |
| render3d.js | 优先用 WebGL2。Renderer3D 接收战场画布、覆盖画布和选项，HeroStage 与 renderHeroPortraits 用于选人 |
| render.js | WebGL2 不可用或指定 `?renderer=2d` 时用 Renderer(canvas) 绘制 Canvas2D 战场 |
| glkit.js、models3d.js、cloth3d.js | 分别提供矩阵、网格、着色器与渲染目标，角色及场景几何与关节，披风、羽饰等布料求解 |
| blender-assets.js | 生成的普通脚本，注册 `globalThis.BlenderAssets`，通过 load、instantiate、checkBudget 读取与校验资产 |
| vfx.js | VfxController、瞄准几何、地面标记、状态和环境特效 |
| minimap.js | drawMinimap、mapToMini、miniToMap 共用坐标约定，createMinimapPeek 管理按住观察和松手跟随 |
| controls.js、touch.js | 前者提供 pickEntityAt、nearestAimTarget、movementAim 和小地图移动指令，后者以 createJoystick、bindPress 区分多指输入 |
| hud.js、portraits.js | hudState、installMatchHud 及商店、战报、提示模型，portraitSVG、portraitURL、iconSVG 提供头像与图标 |
| display.js | resolveDisplayTier、resolveDisplayEffects、DisplayPerformance 处理画质与性能，canFullscreen、enterLandscape 处理全屏与横屏 |
| audio.js | GameAudio 接收用户手势解锁，按事件播放音效与音乐，planAnnounceBatch 调度播报 |

两个战场渲染器均支持 `resize(width,height,dpr)`、`draw(world,options)`、`screenToWorld(px,py)`、`worldToScreen(x,y)`、`resetCamera(player)`、`panTo(x,y)`、`follow()` 和 `drawMinimap`。渲染器只读取模拟状态，尺寸就绪后再绘制。draw 的 pointer 和 aim 使用世界坐标，aim 还带 slot、range、radius 等。dt 为显示帧间隔，alpha 用于插值。保持阵营、血条、玩家标识、地形和各类单位可辨。
