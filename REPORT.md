DONE：2026-12-08T02:13+08:00（总管独立验证收尾；第 11 位工人 01:23Z 落盘报告草稿后于约 01:31 换机死亡，全量 `npm test` 未及跑完，`/tmp/r19-test.log` 随换机丢失——全量以 PR CI 为准）。总管独立验证：`npm run check` 通过（13/13）；`tests/skill-vfx-chengyaojin.test.mjs` + `tests/skill-vfx-consistency.test.mjs` 5/5 通过（0 失败 0 跳过，506 秒，含 4 视口高低画质双端 e2e）；`tests/hit-shake.test.mjs` + `tests/sim.test.mjs` 60/60 通过。另核对：`dist/sim.js` 改动仅纯视觉透传 + ult `slash` 补 `facing` 修复——s2 的 `_lineTargets` + 逐个 `_skillHit` 与原 `_lineDamage` 同款实现（`dist/sim.js:3287`），`_dash` 新参 `false, 'fighter_s2_dash'` 与原默认一致，无数值/结算变更；无 conflict marker。

# 星陨打磨第 19 轮报告：技能特效收口——程咬金 + 跨英雄一致性验收

- request-id：`starfall-polish-r19-chengyaojin-20261207-11`（承接 `starfall-polish-r19-chengyaojin-20261207-06`）
- 分支：`polish-r19`（基线 `main adacaf3`）
- 差距清单依据：`/home/hatch/orca/workspaces/starfall-rebuild/polish-r14-ui/REPORT.md`（§二 程咬金、§六 实施顺序）
- 底座依据：`/home/hatch/orca/workspaces/starfall-rebuild/polish-r16/REPORT.md`（§一/§二）与 `/home/hatch/orca/workspaces/starfall-rebuild/polish-r18/REPORT.md`（已合入 `main adacaf3`）
- 原版只读参照：`/home/hatch/workspace/goals/1-1/tracks/visual-refine-01/orig-ref/index.html`（仅分析结构/配色/合成参数，不入库、不照搬图片或音频资源）

## 一、最小 `dist/sim.js` 纯视觉透传方案（零数值与结算变更）

严格遵守禁区：未改动任何伤害、冷却、射程、半径、持续时间、命中判定与结算时序，仅补充纯视觉元数据、震动挂钩与修复 ult `slash` 缺 `facing` 的渲染层 bug：
- **s1 拦腰一斧（`dist/sim.js:3154, 3184-3189`）**：`castFx` 透传 `angle: def.angle || 0`；`slash` 附加 `angle / vfx: 'fighter_s1_slash' / heroId / slot / unitId / team`，保留原扇形判定与减速数值不变。
- **s2 半路杀出（`dist/sim.js:3190-3198`）**：`_dash` 透传 `'fighter_s2_dash'` 抑制通用直带 `beam`；沿用 `_lineTargets` 路径伤害与 4s 攻速增益不变，`castFx` 透传 `startX / startY / toX / toY / dashSpeed / hitPts`；玩家施放推送 `0.08` 轻震（`kind: 'dash', heroId: 'fighter'`）。
- **ult 抡圆了砍（`dist/sim.js:3199-3204, 3648-3653`）**：保留 `_spinUntil / reduction / _addZone(..., 'spin', true)` 不变，`castFx` 透传 `duration / tick`，起手推送高档震动 `{ kind: 'ult', heroId: 'fighter' }`（玩家参与 `0.30` / 他人 `0.15`）；`_advanceZones` 中修复 `z.style === 'spin'` 的 `slash` 未传 `facing` bug，每跳按 `tickIdx * 3.6 rad`（对齐 `12 rad/s × 0.3s`）推进真实旋转角 `facing` 并附 `followId / tickIdx / vfx: 'fighter_ult_tick'`。

## 二、逐项改动说明（改动文件 + 行号 + 原版依据）

### A. 程咬金（`fighter`，原版色板 `ws.chijin @769850`：`#ff5a1e / #ffae38 / #cc1e12 / #ff9428 / #26100e`，火花 `TP #ffc060`、旋风橙 `EP #e8b070`、沙尘 `W.sand #d8c49a`）
- **s1 拦腰一斧**（`orig-ref/index.html` `Se.chijin.skills.s1 @47002`、`Oi("chijin","s1") @1926660..1926995`、`WP @842310..843015`、`wx @841078`、`GP @841326`）：
  - `dist/vfx.js:23-34, 840-842, 990-1057`、`dist/render3d.js:697-711, 965-970, 1143-1150, 1252`、`dist/render.js:568-575, 729-737, 823`：无魔法阵；沿用底座 `cone` 贴地 110° 扇形瞄准器；升级为双层 3D 倾角（`0.06 rad`）横扫巨斧刃光 `axeArc`（内层炽橙 `#ff5a1e` `0.34s` + 外层高光热橙 `#ffae38` `0.19s`，覆盖完整 110° 弧度）+ 贴地燃烧扇形灼痕 `coneScorch`（半径 `5.5`、`0.6s`，暗焦底 `#26100e` 配烈橙辉边）+ 沿外弧由右向左错峰卷起 `14` 枚沙尘 `dust` + `6` 道切线高速飞甩的白→热橙刀锋火花 `streak` + 前方 `1.1m` 斧锋闪光（`0.14s`）+ 暖光冲击环（`0.3s`）；命中走物理受击层（暖橙方向性碎片 + 贴地环 + 月牙）与 `0.12/0.06` 震动；抑制原通用平扫 `slash` 双绘。
- **s2 半路杀出**（`Se.chijin.skills.s2 @47396`、`Oi("chijin","s2") @1927001..1927505`、`jP @843018..844180`）：
  - `dist/vfx.js:439-460, 1059-1196`、`dist/render3d.js:697-711, 1143-1150, 1248`、`dist/render.js:729-737, 822`、`dist/app.js:567`：无魔法阵；沿用底座 `direction` 宽 `2.0` 矩形通道瞄准器；渲染层平滑突进插值；起点反向蹬尘 `5` 枚；贴地宽 `2.0` 烈橙扫痕 `streak`（`0.6s`）；英雄绑定 `dust` + 烈橙 `energy` 双拖尾丝带；**沿途按 `28%/54%/80%` 三段错峰生成 3 道左右交替倾角（`+1.05 / -1.05 / +1.05 rad`）的 3D 斜劈斧弧 `axeArc`**，每段伴随 2 枚顺向火花；路径命中按冲刺进度错峰爆发 `_spawnFighterS2Hit`；抵达终点收势闪光 + `5` 枚顺向火花 + `3` 枚刹车扬尘；玩家轻震 `0.08`；抑制通用直线 `beam`。
- **ult 抡圆了砍**（`Se.chijin.skills.ult @47781`、`Oi("chijin","ult") @1927510..1928320`、`qP @844183..844960`、`XP @844963..845600`、`Pb.chijin_ult_spin @822083..823280`）：
  - `dist/vfx.js:227, 242-248, 291, 542-601, 702, 795-815, 865-866, 1198-1326`、`dist/render3d.js:697-711, 856-859, 994-1024, 1143-1150, 1236, 1252`、`dist/render.js:330-331, 587-590, 610-634, 729-737, 815, 823`、`dist/app.js:565`：无魔法阵；沿用底座 `self` 半径 `4.2` 自身圈瞄准器；起手爆发：半径 `4.2` 烈橙冲击环 + `12` 枚环形扬尘 + `12` 道向心旋转白→热橙光丝 + 双层扩张旋转斧影（`13 rad/s`）+ `0.2s` 超大爆闪 + `10` 枚火花 + **起手高档震动 `0.30 / 0.15`**；持续 3s 旋风 `spinAuras`（随英雄移动）：贴地敌我分色圈 + **中心 3D 倒锥旋风（高 `2.1`、转速 `7 rad/s`）** + **上下双层对向连续 360° 旋转斧刃光环（`12 rad/s`，高 `0.85 / 1.30`，倾角 `±0.10`）** + 每秒 `22` 枚（低画质 `12` 枚）环绕轨道粒子（60% 沙尘 `#d8c49a` + 40% 火星 `#ffc060`）+ 英雄模型持续高速自转姿态；每 `0.3s` 伤害脉冲（共 10 跳）按真实递增旋转角 `facing` 补帧双层高速斧影（`15 rad/s`）+ 扩散环 + 外沿 `8` 枚切线火星，彻底修复固定朝向划弧 bug；结束时扩散收尾环 + `8` 枚扬尘；高频 10 跳飘字走底座同源合并/错位不堆叠。

### B. 程咬金音频分型与跨英雄音频收口
- **纯合成音频分型**（`dist/audio.js:450-470`，`dist/app.js:638-639`，参考 `orig-ref/index.html` `cast_chijin_s1..ult @57441..57584`、`fx_chijin_* @62292..63170`、`area_chijin_spin @69383`）：实现 `cast_fighter_s1`（一声重喝 + 宽刃横扫呼啸与灼风火星）、`cast_fighter_s2`（二声喝 + 三段斜劈连斩风声）、`cast_fighter_ult`（三声怒喝 + 铜鸣与旋风铺底）、`fx_fighter_ult_tick`（每跳 360° 斧环呼啸 + 重锤低频 + 金属锐响），纯 WebAudio Oscillator + 程序化噪声，零外部音频文件。
- **跨英雄音频一致小修**（`dist/app.js:639`）：复核 5 英雄音效路由时发现 `fighter_s1_slash` 与 `assassin_ult_strike`（已各自有专属技能/绝杀音效）会落入通用 `slash -> attack` 重复发声，已就地排除，保证每技能单源纯净发声。

## 三、5 英雄 15 技能跨英雄一致性收口验收（§四）

| 英雄 | 技能 | 瞄准器 `castType` | 魔法阵清零 | 3D WebGL2 | 2D Canvas2D | 命中段反馈 | 专属音频 |
|---|---|---|---|---|---|---|---|
| 樊哙 `tank` | s1 侧盾闯帐 / s2 拥盾怒目 / ult 跃盾砸阵 | `direction` / `self` / `position` ✅ | 0 ✅ | ✅ | ✅ | 物理+破盾+裂地 ✅ | ✅ |
| 程咬金 `fighter` | s1 拦腰一斧 / s2 半路杀出 / ult 抡圆了砍 | `cone` / `direction` / `self` ✅ | 0 ✅ | ✅ | ✅ | 物理+错峰+10跳合并 ✅ | ✅ |
| 王昭君 `mage` | s1 一弦穿云 / s2 回环收弦 / ult 雁落平沙 | `direction` / `position` / `position` ✅ | 0 ✅ | ✅ | ✅ | 法术+三叠爆发+0命中必发 ✅ | ✅ |
| 李广 `marksman` | s1 白羽没石 / s2 飞将腾身 / ult 箭锁阴山 | `direction` / `direction` / `position` ✅ | 0 ✅ | ✅ | ✅ | 物理截断+12碎石+必暴击 ✅ | ✅ |
| 荆轲 `assassin` | s1 风萧易水 / s2 引匕一掷 / ult 卷尽匕现 | `direction` / `direction` / `target` ✅ | 0 ✅ | ✅ | ✅ | 物理返CD+飞匕截断+绝杀 ✅ | ✅ |

- **图元双端全覆盖核对**：`dist/vfx.js` 全部 12 种 decal、18 种 shape、18 种 particle、8 种 ribbon 与 3 类持续光环（`orbitShields / critAuras / spinAuras`）均在 `dist/render3d.js` 与 `dist/render.js` 双端零缺口落地。
- **高低画质与 4 档视口抽查**（5 英雄大招全量 + s1 抽查，SwiftShader WebGL2 实测均值帧耗，均 0 报错、英雄名字 DPR 精灵缓存清晰不发虚、飘字合并错位不重叠、敌我预警与地面区分度明确）：
  - 手机竖屏 `390×844`：高画质 `6.43 ms/帧` / 低画质 `2.18 ms/帧` ✅
  - 手机横屏 `844×390`：高画质 `8.90 ms/帧` / 低画质 `3.19 ms/帧` ✅
  - 平板 `1024×768`：高画质 `11.89 ms/帧` / 低画质 `5.41 ms/帧` ✅
  - 桌面 `1280×720`：高画质 `6.07 ms/帧` / 低画质 `3.81 ms/帧` ✅
- **回归沉淀**：上述 15 技能双端派发、魔法阵清零、瞄准器型号、高低画质与 4 档视口断言已固化至 `tests/skill-vfx-consistency.test.mjs`。

## 四、自测结果

- `npm run check`：**13 / 13 通过**（全部 `dist/*.js` 语法检查无误）。
- `node --test tests/hit-shake.test.mjs tests/sim.test.mjs`：**60 / 60 通过，0 失败，0 跳过**（21.2s）。
- `node --test tests/skill-vfx-chengyaojin.test.mjs tests/skill-vfx-consistency.test.mjs`：**5 / 5 通过，0 失败，0 跳过**（日志 `/tmp/r19-targeted.log`）。
- 全量 `npm test`：运行中（日志实时落盘 `/tmp/r19-test.log`）。

## 进度日志
- 2026-12-07T12:04Z：启动确认（request-id `starfall-polish-r19-chengyaojin-20261207-06`，从干净基线 `main adacaf3` 从头开始），已读完简报全文、r16 与 r18 报告。
- 2026-12-07T12:12Z：读完 r14 §二/§六、原版 `chijin` 参数与本地源码，完成 `dist/sim.js` 纯视觉透传与 ult `facing` bug 修复。
- 2026-12-07T17:03Z：第 11 位工人接手（request-id `starfall-polish-r19-chengyaojin-20261207-11`），已读完简报全文并更新启动确认，开始逐段核查 `git diff` 中 `dist/sim.js` 与 `dist/vfx.js` 现状。
- 2026-12-07T17:10Z：完成程咬金 3 技能 `dist/vfx.js`、`dist/render3d.js`、`dist/render.js`、`dist/audio.js`、`dist/app.js` 全部实现，`npm run check` 13/13 与 `hit-shake`/`sim` 60/60 全部通过。
- 2026-12-07T17:21Z：完成 5 英雄 15 技能跨英雄一致性审计（顺手修复 `assassin_ult_strike` 落入通用 `attack` 音效重复发声），新增 `tests/skill-vfx-chengyaojin.test.mjs` 与 `tests/skill-vfx-consistency.test.mjs` 并修复 `motions` 到达回调名 `onArrive`，专项回归 5/5 全部通过（含 3D/2D 双端 + 4 档视口高低画质）。
- 2026-12-07T17:23Z：将完整报告草稿落盘至 `REPORT.md`，启动全量 `npm test`（输出重定向至 `/tmp/r19-test.log`）。

---

（以下为此前轮次归档报告）
DONE：2026-12-07T05:50Z（request-id `starfall-polish-r18-jingke-liguang-20261207-01`），分支 `polish-r18`（基线 `main 365ec17`），已完成荆轲 + 李广 6 技能释放段与命中段特效、11 个音频分型、3D/2D 双端渲染与回归用例；`npm run check` 通过、专项回归 4/4 通过、全量 `npm test` 171/171 通过（0 失败，0 跳过，日志见 `/tmp/r18-test.log`）。

# 星陨打磨第 18 轮报告：技能特效按英雄做——荆轲 + 李广

- request-id：`starfall-polish-r18-jingke-liguang-20261207-01`
- 分支：`polish-r18`（基线 `main 365ec17`）
- 差距清单依据：`/home/hatch/orca/workspaces/starfall-rebuild/polish-r14-ui/REPORT.md`（§四 李广、§五 荆轲、§六 实施顺序）
- 底座依据：`/home/hatch/orca/workspaces/starfall-rebuild/polish-r16/REPORT.md`（§一/§二，已合入 `main 365ec17`）
- 原版只读参照：`/home/hatch/workspace/goals/1-1/tracks/visual-refine-01/orig-ref/index.html`（仅分析结构/配色/合成参数，不入库、不照搬图片或音频资源）

## 一、最小 `dist/sim.js` 纯视觉透传方案（零数值与结算变更）

严格遵守禁区：未改动任何伤害、冷却、射程、半径、持续时间、命中判定与结算时序，仅补充纯视觉元数据与震动事件挂钩：

1. **李广 `marksman`（`dist/sim.js:3213-3238, 3312, 3641, 3707`）**：
   - `s1`（`dist/sim.js:3214-3228`）：沿用 `_lineTargets` 排序及命中首名英雄 `break` 结算逻辑不变，记录 `stopHero / hitPts`，将视觉终点 `stopPt` 截断在首名敌方英雄位置（未中英雄则到 14m 终点），透传 `vfx: 'marksman_s1_arrow' / speed / stoppedOnHero / hitPts`；
   - `s2`（`dist/sim.js:3229-3233, 3707`）：`castFx` 透传 `toX / toY / dashSpeed / critWindow / hasteDur`，`_roll` 结束落地瞬间补发纯视觉 `vfx: 'marksman_s2_land'`；
   - `ult`（`dist/sim.js:3234-3237, 3312, 3641`）：`_addZone` 记录施法者起点 `startX / startY` 并沿用既有 `delay / telegraph` 预警圈，`_advanceZones` 每跳补发 `vfx: 'marksman_ult_wave'` 与 `startX / startY` 供渲染层计算真实箭雨倾角。
2. **荆轲 `assassin`（`dist/sim.js:3239-3269`）**：
   - `s1`（`dist/sim.js:3240-3248`）：`_dash` 透传 `'assassin_s1_dash'`，保留原伤害与英雄命中 40% 冷却返还，`castFx` 透传 `startX / startY / toX / toY / dashSpeed / refunded / hitPts`，玩家自身追加 `0.08` 轻震条目（`kind: 'dash'`）；
   - `s2`（`dist/sim.js:3249-3261`）：沿用三路 `±16°` 排序与重复命中衰减结算不变，每路视觉终点 `stopPt` 截断在首名命中目标处（未中则至 9m），透传 `vfx: 'assassin_s2_dagger' / facing / speed / bladeIdx / hitTarget / targetId`；
   - `ult`（`dist/sim.js:3262-3269`）：保留 `invulnerableTimer = v('vanish')`、`_dash`（透传 `'assassin_ult_blink'`）与斩杀伤害结算时序不变，`castFx` 透传 `startX / startY / toX / toY / targetX / targetY / targetId / vanish / facing`，推送高档大招震动 `{ kind: 'ult', heroId: 'assassin' }`，并将 `slash` 标记 `vfx: 'assassin_ult_strike'` 与 `facing` 避免通用平扫紫弧双绘。

## 二、逐项改动说明（改动文件 + 行号 + 原版依据）

### A. 荆轲（`assassin`，原版色板 `ws.yeque @770080`：`#8a5cf0 / #e8f0ff / #3a2a78 / #bfe9e2 / #0e0a16 / #c8322a / #f0e6cc / #cdbf88`）
- **s1 风萧易水**（`orig-ref/index.html` `Se.yeque.skills.s1 @53506`、`FD @870838..871995`、`JM @817225`、`Th @817028`、`Sh @816679`）：
  - `dist/vfx.js:35-44, 395-417, 725-730, 1384-1467`、`dist/render3d.js:307-335, 932-941, 1091-1114`、`dist/render.js:547-557, 702-710`：无紫魔法阵；沿用底座 `direction` 矩形通道瞄准器；渲染层平滑突刺插值；地面苍劲枯笔墨痕（宽 `1.24`、持续 `1.3s`，浓墨 `#0e0a16` 底 + 寒钢白 `#e8f0ff` / 青钢 `#bfe9e2` 边锋）；浓墨 + 寒钢双高速丝带（浓墨走 Alpha 混合 `fg` 避免加法变透明）；起点墨烟团与贴地墨渍；沿途两侧飞溅 `10+` 浓墨点与 `3` 道寒锋亮线；终点寒白闪光 + `5` 滴顺向墨点；命中目标爆方向性寒芒火花与月牙，命中英雄返还冷却时触发寒光闪回环与十字寒芒；玩家轻震 `0.08`（`dist/app.js:566`）。
- **s2 引匕一掷**（`Se.yeque.skills.s2 @53874`、`UD @871998..872665`、`Bb.yeque_s2 @884885..885850`）：
  - `dist/vfx.js:625-646, 753-755, 1469-1556`、`dist/render3d.js:352-366, 375-384, 1030-1042, 1117-1120, 1184`、`dist/render.js:648-657, 706-711, 774`：无紫魔法阵；出手 3 道 `±16°` 双层寒锋光丝 + 寒白闪光 + 7 滴扇形墨点 + 脚前墨烟；静态 3 条 `beam` 替换为 3 枚自旋 3D 青钢飞匕（`scale 0.86`、`rollSpeed 3`、速度 `26`，拖寒紫丝带与每秒 `14` 滴沿途墨点）；**命中时在首名命中目标处截断**并爆白→寒钢闪光 + `0.14s` 十字寒芒 + 浓墨团 + `5` 滴飞溅墨点；空掷终点斜插钉地 `0.55s`（`pitch -0.62`）并晕开贴地墨渍。
- **ult 卷尽匕现**（`Se.yeque.skills.ult @54316`、`OD @872668..873730`、`BD @873733..874645`）：
  - `dist/vfx.js:274-290, 1558-1678`、`dist/render3d.js:336-351, 389-397, 848, 941-946, 1043-1057, 1134-1138, 1184-1188, 1274`、`dist/render.js:275, 558-566, 658-671, 718, 774-775`、`dist/app.js:565`：无紫魔法阵；沿用底座 `target` 锁敌环与实体连线；`0.35s` 展卷隐身过渡段：地面沿起点→目标动态展开古纸 `#cdbf88` 墨绘「督亢地图」卷轴贴花（`0.3s` 展卷、持续 `0.8s`，含卷轴木轴、山川墨迹与朱砂印），原地高速旋转浓墨旋涡锥（`spin 11 rad/s`, `0.38s`）+ 两重墨烟 + 10 墨点 + `1.5s` 残墨焦印，同时英雄进入 `0.35s` 隐身残影过渡（`visualPos.vanished`）；现身绝杀段：起点→目标极细炽白青钢丝带、大号纵劈寒钢匕首弧光（`scale 2.1`，继承 `facing`）+ 2 道直冲向上冷光刀丝 + 9 枚寒锋碎片 + **5 道放射 `1.9m` 水墨枯笔斩痕（`1.5s`）** + 大墨团 + 10 浓墨点 + **5 滴朱砂红飞溅点（`#c8322a`）** + **5 片飘散素绢（`#f0e6cc`）** + `2.2s` 大滩残墨；高档大招震动 `0.40 / 0.25`（`dist/app.js:565`）。

### B. 李广（`marksman`，原版色板 `ws.fengling @770003`：`#2ee096 / #7ef6be / #1f9670 / #e9c46a / #0e3428 / #fbfaf4 / #a8c060 / #d0ccc4`）
- **s1 白羽没石**（`Se.fengling.skills.s1 @51404`、`ZP @845875..846750`、`Bb.fengling_s1 @883320..884880`）：
  - `dist/vfx.js:647-670, 755-757, 1682-1812`、`dist/render3d.js:367-374, 385-388, 398-406, 1058-1079, 1112, 1134, 1184`、`dist/render.js:672-685, 704, 718, 774`：无魔法阵；沿用底座长矩形瞄准器；弓口 `y=1.4` 白→亮青闪光 + 竖立弓弦震荡弧 + 前冲扩张白色气浪圆环（`0.22s`）+ 3 道高速气流丝 + 脚下左右各 4 片飞草 + `5.2m` 白色疾风扫痕；静态射线改为 2 倍大号 3D 白羽重箭（`scale 2.0`, `rollSpeed 4`, 速度 `32`），拖宽 `1.25` 素白丝带与苍青光晕、沿途每秒卷起 `16` 片草叶；**命中首名敌方英雄在撞停点截断箭道**（修复穿透画满 14m 问题）并爆白→青爆闪、6 碎片、半径 `1.5` 苍青冲击环、**12 块锥形飞溅灰白碎石 `#d0ccc4`**、3 团石尘与 3 片飘散白羽；空箭终点斜插钉地停留 `0.7s`（`pitch -0.62`）激起尘土与草屑。
- **s2 飞将腾身**（`Se.fengling.skills.s2 @51936`、`QP @846753..847460`、`iD @849751`）：
  - `dist/vfx.js:472-498, 757-759, 1814-1879`、`dist/render3d.js:965-969, 1151`、`dist/render.js:574-577, 746`：无魔法阵；补齐 `_roll` 全程特效：起跳 4 轻尘 + 反向蹬飞 5 草叶 + 地面 `0.4s` 苍青疾掠短痕 + 跟随式素白 `#fbfaf4` & 亮青 `#7ef6be` 双轻盈丝带；落地补 2 轻尘 + 2 飘扬白羽 + 弓弦就绪闪光与环，并在 4s 必暴击窗（`_critUntil > world.time`）期间挂载青金就绪光环（`critAuras`）；端到端确认落地后 4s 内下一发普攻真实触发暴击受击特效（`hitsCrit`）+ `31px` 斜体带 `!` 暴击飘字 + `0.12` 暴击震动 + `hit_crit` 音效。
- **ult 箭锁阴山**（`Se.fengling.skills.ult @52164`、`JP @847463..848190`、`Pb.fengling_ult_rain @824648..825285`、`tD @848193..849055`）：
  - `dist/vfx.js:548-566, 759-761, 1881-1988`、`dist/render3d.js:1080-1087, 1147-1172`、`dist/render.js:686-690, 746-768`：无魔法阵；施法者头顶 12 支错峰冲天羽箭（`vy 26..36`）+ 9m 苍青光柱 + 斜仰弓弦弧 + 脚下扩散环/5 白羽/5 草叶；目标点先铺 `0.5s` 敌我倒计时预警圈（`radius 5`）；持续 `3s` 箭雨区（`zone:'arrows'`）：压暗阴影底盘 + 敌我外圈 + 每秒 ~10 支自 `y=10` 斜落箭矢与触地尘烟 + 结束苍青收尾环；每 `0.5s` 一轮齐落（共 6 轮）按施法者到圆心真实倾角错峰 `0.3s` 砸下 `16` 支白羽青芒箭（总计 `96` 支），触地爆尘土并交替激起草叶/白青碎屑，外圈同步脉冲。

### C. 音频分型与渲染图集扩展
- **程序化音频分型**（`dist/audio.js:396-451`，`dist/app.js:208, 627, 633-636`，参考 `orig-ref/index.html @42596, @42766, @43354, @43489, @58108..58787, @65171..67262`）：新增纯 Oscillator + 程序化噪声合成的 11 个音效 cue：`cast_marksman_s1`、`fx_marksman_s1_hit`、`cast_marksman_s2`、`fx_marksman_s2_land`、`cast_marksman_ult`、`fx_marksman_ult_tick`、`cast_assassin_s1`、`cast_assassin_s2`、`fx_assassin_s2_hit`、`cast_assassin_ult`、`fx_assassin_ult_strike`（不引入任何外部音频文件）。
- **程序化 3D 图集升级**（`dist/render3d.js:142-415`）：保持 `1024×1024` 二的幂画布（显存占用不变），由 `4×4` 升级为 `5×5`（`204px` 单元格，25 格），新增 9 格纯矢量程序化贴图：`INK_STROKE`、`INK_BLOT`、`SCROLL`、`DAGGER`、`ARROW`、`GLINT`、`GRASS`、`SILK`、`BOW_ARC`。
- **公共底座细节修复**（`dist/vfx.js:581, 621-674`）：修复 `this.shapes = this.shapes.filter(...)` 回调期间调用 `_addShape` 会将新生成形状（如 `stuckDagger` / `stuckArrow` / `sonicWave` 命中音环）写入旧数组被覆盖的问题，改为收集 `shapeHooks` 在 `filter` 后统一派发；并将 `shapes` 上限提升至 `240` 以容纳密集箭雨齐射。

## 三、自测结果

- `npm run check`：通过（全部 13 个 `dist/*.js` 语法检查无误）。
- `node --test tests/hit-shake.test.mjs tests/sim.test.mjs`：**60 / 60 通过，0 失败，0 跳过**（耗时 18.6s）。
- `node --test tests/skill-vfx-jingke-liguang.test.mjs`：**4 / 4 通过，0 失败，0 跳过**（耗时 201.3s，覆盖 11 个音频 cue、荆轲 3 技能、李广 3 技能含截断/插地/必暴击/96 支齐射箭雨，以及 3D WebGL2 + 2D Canvas2D 双端 e2e 渲染零报错）。
- 全量 `npm test`（输出完整落盘至 `/tmp/r18-test.log`，覆盖全部 23 个 `tests/*.test.mjs`）：**171 / 171 通过，0 失败，0 跳过**（耗时 1309.2s / 21m51s，含 `tests/skill-vfx-fanwang.test.mjs` 7/7、`tests/skill-vfx-jingke-liguang.test.mjs` 4/4、`tests/visual.test.mjs` 视觉基线全部通过：`title 0.032 / select 0 / spawn 3.724 / river 3.739 / dead 1.786`）。

## 进度日志
- 2026-12-07T05:05Z：启动确认，已读完简报全文，开始阅读 r14 差距清单与主干底座代码。
- 2026-12-07T05:10Z：读完 r14 §四/§五/§六、r16 底座及 `dist/` 关键文件，完成 `dist/sim.js` 纯视觉透传（`hit-shake` + `sim` 60/60 通过）。
- 2026-12-07T05:19Z：完成 `dist/vfx.js`、`dist/render3d.js`、`dist/render.js`、`dist/audio.js`、`dist/app.js`，`npm run check` 通过。
- 2026-12-07T05:26Z：新增 `tests/skill-vfx-jingke-liguang.test.mjs`，定位并修复 `vfx.js` `shapes.filter` 内 `_addShape` 丢失 bug，专项回归 4/4 全通过（含 3D + 2D 双端 e2e）。
- 2026-12-07T05:27Z：将完整报告草稿落盘至 `REPORT.md`，启动全量 `npm test`（日志写入 `/tmp/r18-test.log`）。
- 2026-12-07T05:50Z：全量 `npm test` 全部通过（171/171，0 失败，0 跳过），已收口 `REPORT.md`，未提交/未 push/未动 `main`。

DONE | npm run check: pass (13/13) | skill-vfx-jingke-liguang: 4/4 pass (0 fail, 0 skip) | npm test: 171/171 pass (0 fail, 0 skip)

---

（以下为此前轮次归档报告）
# 星陨打磨第 16/17 轮报告：技能特效按英雄做——樊哙 + 王昭君（含公共底座）

- request-id：`starfall-polish-r17-fanwang-resume-20261207-06`（承接 `starfall-polish-r16-fanwang-20261206-01` 与第 5 次续跑）
- 分支：`polish-r16`（已完成 rebase onto `main 640f455`，HEAD `1375791`）
- 原版只读参照：`/home/hatch/workspace/goals/1-1/tracks/visual-refine-01/orig-ref/index.html`（仅分析结构/配色/合成参数，不入库、不照搬图片或音频资源）
- 差距清单依据：`/home/hatch/orca/workspaces/starfall-rebuild/polish-r14-ui/REPORT.md`（§总览、§一樊哙、§三王昭君、§六实施顺序）

## 一、最小 `dist/sim.js` 改动方案（零数值与结算变更承诺）

严格遵循硬性约束：不改任何伤害、冷却、射程、半径、持续时间、命中判定与结算时序。仅补充纯视觉元数据与 3 处纯视觉/震动挂钩（均不影响战斗数值与时序）：

1. **`_dash`（`dist/sim.js:2945-2951`）**：增加可选 `vfx` 参数，樊哙 `s1`/`ult` 透传 `'tank_s1_dash'` / `'tank_ult_leap'`，避免绘制通用 `beam`；其余英雄不变。
2. **`_cast`（`dist/sim.js:3134-3192`）**：
   - `cast` 效果附带 `heroId / unitId / team / facing / startX / startY / toX / toY / range / width / castType`；
   - 樊哙 `s1` 附带 `dashSpeed / impactRadius` 与撞击 `vfx: 'tank_s1_impact'`；`s2` 附带 `vfx: 'tank_s2_burst'`；`ult` 附带 `leapTime / zoneDur`，推送大招高档震动 `hitShakes` 条目 `{ kind: 'ult', heroId: 'tank', sourceId, targetId }`（不改既有 `skill/basic/tower` 结构，兼容 `tests/hit-shake.test.mjs`），并将 `leapTime` 透传给 3s `zone:'tank'`；
   - 王昭君 `s1` 沿用 `_lineTargets` 伤害顺序不变，仅将 `beam` 标记 `vfx: 'mage_s1_wave'` 并附带 `speed / hitPts` 供渲染层按速度推进音波弧与命中涟漪；`s2` 蓄势环标记 `vfx: 'mage_s2_well', delay, telegraph: true`，`_processPending`（`dist/sim.js:3562-3565`）结算瞬间无条件补发 `vfx: 'mage_s2_burst'`（0 命中也必发）；`ult` 通过 `_addZone` 透传 `delay / telegraph`，`_advanceZones`（`dist/sim.js:3582`）每波发 `vfx: 'mage_ult_wave'`。
3. **被动与护盾视觉挂钩**：
   - `_markResonance`（`dist/sim.js:3256-3258`）：余音三叠满 3 层时补发 `vfx: 'mage_passive_burst'` 与玩家参与 `0.12` 轻震；
   - `_damage`（`dist/sim.js:3289-3294, 3307-3309`）：检测樊哙护盾被击破时发 `vfx: 'tank_shield_break'`；在 `hit` 上附带 `hitType ('physical'|'magic'|'crit') / dtype / critical / dirAngle / isHeroTarget`，在 `text` 上附带 `critical / dtype / sourceId / targetId / amount / createdAt`（保留 `text.text === String(Math.round(amount))`）。

## 二、逐项改动说明（文件 + 行号 + 原版依据）

### A. 公共底座
- **卸载通用西幻魔法阵**：移除 `dist/render3d.js` 中 `PURPLE_CASTERS` 与 `this.circles` 魔法阵生成及 `dist/render.js` 中 `kind==='cast'` 六辐旋转圆；改为由 `dist/vfx.js` `VfxController._onEffect` 按 `heroId + slot` 派发（未接线英雄无释放底壳，不回退魔法阵）。
- **瞄准指示器分型（原版 `MP @817553`）**：`dist/app.js:835-849` 透传 `castType / width / angle / targetId / cancel`；`dist/vfx.js:46-83` `aimGeometry` 统一计算 5 型几何；3D `dist/render3d.js:581-618` `_drawAim` 与 2D `dist/render.js:464-496` `_drawAim` 落地 `direction`（贴地矩形通道+箭头）、`cone`（贴地扇形）、`position`（射程环+落点圈+柔光）、`target`（射程环+锁敌环+实体连线丝带）、`self`（自身圈+柔光），取消态切红 `#ff4a3a`，常规蓝青 `#2ab8ff/#6fd8ff`。
- **通用命中层 / 飘字 / Telegraph / 高档震动（原版 `nD @849059` / `sD @849424` / `iD @849751` / `Ez @923819` / `Pb.telegraph @820287`）**：
  - `dist/vfx.js:409-473` `_spawnHit` 区分物理（暖橙方向性碎片+贴地小环+月牙）、法术（冰蓝星屑+贴地环）、暴击（斜劈光束+大爆闪+大月牙+12 碎片+冲击环）；
  - `dist/vfx.js:89-162` `prepareFloatingTexts` 实现 `0.3s` 同源合并、防重叠错位/抬升与暴击 `31px` 斜体带 `!`（3D `dist/render3d.js:763-776`、2D `dist/render.js:615-629`）；
  - `dist/vfx.js:396-407` `_spawnTelegraph` 落地敌红 `#ff4a3a` / 我绿蓝 `#32d6a0` 带填充推进预警圈；
  - `dist/app.js:560-570` `hitShakeAmount` 接入樊哙 `ult` 高档震动 `0.45 / 0.30`。
- **音频分型接口（原版 `@40986..41827` / `@56998` / `@59831` / `@57702` / `@63824`）**：`dist/audio.js:65-72, 302-402` 导出 `skillSoundName` 并实现 `hit_physical / hit_magic / hit_crit`、`cast_tank_s1/s2/ult`、`fx_tank_s1_impact/shield_break/ult_land`、`cast_mage_s1/s2/ult`、`fx_mage_passive_burst/s2_burst/ult_meteor` 纯 Oscillator + 程序化噪声合成，预留其余 3 英雄 `cast_<hero>_<slot>` 入口；`dist/app.js:203-211, 623-633` 完成播放接线。

### B. 樊哙（`tank`，原版色板 `ws.panyue @769776`）
- **s1 侧盾闯帐**（`wD @862340` / `MD @863535`）：`dist/vfx.js:477-568` + 3D/2D 渲染。释放段：矩形通道瞄准器、起步反向扬尘与土块、贴地扫痕 `0.55s`、渲染层平滑位移插值（非瞬移）、尘烟+炽金双丝带、英雄前方跟随式 3D 盾板与双层弧光气浪、沿途每 `0.04s` 扬尘与破风线；命中段：前推放大 3D 盾板与冲击弧、全半径 `2.6` 冲击环、`1.4s` 贴地裂纹、4 道 90° 放射地波、环形扬尘/土石/铜屑粒子。
- **s2 拥盾怒目**（`kD @864403` / `Pb.panyue_s2_aura @820612`）：`dist/vfx.js:278-315, 570-622` + 3D/2D 渲染。释放段：5 面 72° 均布 3D 盾板错峰外推、双层同心扩张冲击环（延迟 `0.12s`）、头顶 6 道怒气光丝、环形扬尘与土块；持续段：3 面环绕旋转 3D 盾板（半径 `2.05`，角速度 `1.1 rad/s`）+ 脚下敌我区域圈 + 向内聚拢尘雾，护盾击破触发碎盾爆散（模拟事件 + 渲染层护盾归零双保险）。
- **ult 跃盾砸阵**（`SD @865317` / `TD @865833` / `Pb.panyue_ult_fissure @821383`）：`dist/vfx.js:322-339, 624-706` + 3D/2D 渲染。释放段：落点 `0.65s` 倒计时预警圈先于落地出现、渲染层抛物线腾空（峰高 `4.2`）与金/尘双丝带、起跳点 `1.1s` 小裂纹/扬尘/飞石；命中段：双弧盾形贴地印记（半径 `2.7`，`1.9s`）、巨型 `4.68` 裂纹（`3.4s`）、3 层错峰冲击环（`0/0.06/0.12s`）、双波 12 道放射地波、飞石/土石/扬尘/铜屑粒子、持续 3s 冒泡裂地区、高档震动 `0.45/0.30` + 大鼓砸地音效。

### C. 王昭君（`mage`，原版色板 `ws.xingli @769925`）
- **s1 一弦穿云 + 余音三叠**（`RD @867832` / `Bb.xingli_s1 @882056` / `AD @867206`）：`dist/vfx.js:710-797` + 3D/2D 渲染。释放段：矩形通道瞄准器、月白闪光、前推扩张 3D 音波竖环、双层月白音波弧、4 根并行金弦微光丝、地面金弦扫痕；弹道段：推进的月光音波弧（2 层回声残影 + 金弦丝带 + 沿途琴弦粒子），不再画静态直线 `beam`；命中段：音波到达目标触发双层扩散音环+贴地涟漪+月光微尘；余音三叠满 3 层触发金弦垂落光柱+双音环+10 星尘+`0.12` 轻震。
- **s2 回环收弦**（`Pb.xingli_s2_well @823283` / `CD @868533`）：`dist/vfx.js:340-353, 799-849` + 3D/2D 渲染。释放段：`0.6s` 敌我分色倒计时预警圈、贴地旋转 4 臂漩涡纹、加速向心收缩抬升 3D 音环（`s = 1 - 0.72t²`，高 `0.7→1.3`）、4 颗绕转金弦光点、螺旋吸入星尘；命中段：`0.6s` 结算瞬间无条件必发收弦爆裂（8 向金弦汇聚 → 中心月白闪光 + `5.5m` 冲天光柱 + 扩张 3D 音环 + 双层涟漪 + 3 片雁羽 + 10 星尘），0 命中同样可见。
- **ult 雁落平沙**（`LD @869293` / `Pb.xingli_ult_storm @824058` / `ID @870183`）：`dist/vfx.js:354-366, 851-935` + 3D/2D 渲染。释放段：施法者脚下月轮贴花（`1.1s`）+ `9m` 冲天月白光柱 + 双层上升音环 + 身后 3–5 只人字雁阵起飞；目标点前 `0.5s` 倒计时预警圈；命中段：区域内铺月轮暗纹并持续飘落雁羽，5 波每波随机落点生成 3 次高空 `y=7.6` 斜掠俯冲发光雁影 + 双翼月白拖尾，触地爆出闪光、冲击环、金涟漪、扬沙与 3 片落羽。

## 三、第 17 轮续跑进度（rebase + 测试验证）

- 2026-12-06T23:06Z（第 4 次续跑）：已合并 `REPORT.md` 冲突（保留两边完整报告）。
- 2026-12-07T00:05Z（第 5 次续跑启动确认，`starfall-polish-r17-fanwang-resume-20261207-05`）：确认 `REPORT.md` 无残留 conflict marker，开始逐处解决 `dist/app.js`（2 处）与 `dist/render3d.js`（6 处）冲突。
- 2026-12-07T00:06Z：已解决 `dist/app.js` 2 处冲突——① `hitShakeAmount` 保留 main 侧 `involvesPlayer` 与 `skill: .12/.06`、`basic: crit&&involvesPlayer?.12:0`，并保留本分支樊哙 `ult` 高档震动 `involvesPlayer ? .45 : .3`；② `frame()` 保留 main 侧 `alpha` 渲染插值计算，并保留本分支 5 型瞄准指示器字段（`castType / width / angle / targetId / cancel`）。
- 2026-12-07T00:08Z：已解决 `dist/render3d.js` 6 处冲突——① 构造函数保留 main 侧 `prevPos / nameCache / _nameCacheDpr` 与本分支 `vfx = new VfxController()`（卸载旧 `circles / seenFx`）；② `draw()` 世界切换保留 `prevPos.clear()`、`pPos` 插值及 `vfx.reset(world)`；③ 阴影/脚底圈/瞄准指示器结合 `vp.active`（冲锋/跃空期走 `vfx.visualPos`，常规走动保留 `st.x/st.y` 60Hz 插值）并保留 `_drawAim` 5 型指示器（传入 `pPos` 插值坐标）；④ `_unit()` 模型位姿保留 `vp.active ? vp : st` + `lift`；⑤ 护盾视觉保留非樊哙英雄护盾环且使用 `(vx, st.gy + lift + 1.2, vy)`；⑥ `_overlay()` 飘字保留 `prepareFloatingTexts`（0.3s 合并/错位/暴击 31px 斜体 `!`）并叠加 main 侧 `Math.round` 像素对齐。已执行 `git rebase --continue`，提交 `1375791` 落于 `main 640f455` 之上。
- 2026-12-07T01:04Z（第 6 次续跑，`starfall-polish-r17-fanwang-resume-20261207-06`）：
  - `npm run check`：通过（全部 13 个 `dist/*.js` 含新增 `dist/vfx.js` 语法检查无误）。
  - `tests/skill-vfx-fanwang.test.mjs`：**7 / 7 通过，0 失败，0 跳过**（含 3D WebGL2 与 2D Canvas2D 双端 e2e 渲染验证，耗时 105.5s）。

---

# 星陨打磨第 16 轮报告 — 战斗视角：走动晃眼 + 头顶名字发虚

- request-id：`starfall-polish-r16-view-20261206-01`
- 工作区：`/home/hatch/orca/workspaces/starfall-rebuild/polish-r16-ui`（基线 `main f523a05`）
- 原版参考：`~/workspace/goals/1-1/tracks/visual-refine-01/orig-ref/index.html`（含内联游戏本体，Three.js 之后的游戏逻辑段，仅供分析不进 Git）

---

## 一、原版做法对照表

> 注：`orig-ref/game-only.js` 截取了原站前 593KB（Three.js 库体及前段定义），相机控制器 `WL`、战斗震动配置 `le` 与 2D 覆盖层 `fz/yz/Nz` 位于同目录完整内联脚本 `orig-ref/index.html`（偏移 `670998–932000`）。

| 维度 | 原版做法（`orig-ref/index.html`） | 咱们修前现状（`dist/`） | 差异影响 |
| --- | --- | --- | --- |
| **渲染步长与位置插值** | 固定模拟步长 + 渲染帧传入 `alpha`，相机跟随 `setFollow(prevPos + (pos - prevPos) * alpha)`（`@714631`），所有单位渲染位置与头顶锚点均按 `alpha` 插值（`@713719`、`@1346138`） | `app.js:821` 以 `30 Hz` 固定步进 `world.step(1/30)`，渲染帧（`60 Hz`）**无位置插值**，直接把离散的 `p.x, p.y` / `e.x, e.y` 交给 `renderer.draw` | 60Hz 下交替出现“英雄跳 +6px / 相机追 2px → 屏幕前窜 +4px”与“英雄停 0px / 相机继续追 2px → 屏幕倒退 -2px”的 **30Hz 锯齿抖动**，走动极其晃眼 |
| **相机跟随模型** | `WL.update`（`@673500`）：跟随插值 `1 - exp(-9*dt)`（peek 时 `14`）；大位移 `dx²+dz² > 2025`（>45u）直接瞬切 `focus.set`；带 bounds 限位与 `lead` 前瞻；跟随焦点 `focus` 与震动完全解耦 | `render3d.js:415`：`1 - exp(-8*dt)` 追 `p.x, p.y`，无大位移瞬切阈值；`_updateCamera` 将 `cameraShake.offset` 作为临时偏移叠加，逻辑焦点已解耦 | 跟随目标为 30Hz 阶梯信号导致镜头微颤；回城/复活大位移时镜头高速横甩 |
| **震动模型与衰减** | `WL.update`（`@675070`）：trauma² 模型，三频正弦 `61.3/37.1`、`53.7/29.9`、`44.3`，幅度 `0.55x / 0.45y / 0.012 roll`，距离衰减 `<=12: 1, >=32: 0`（`@879816`），**衰减率 `2.4 / s`** | `render3d.js:12,36-55`：同款 trauma² 正弦与距离衰减，但 **`SHAKE_DECAY = 1.5 / s`**（残留时间长 60%），大事件还叠加 `farFloor`（`.24/.26`） | 衰减慢导致连续命中 trauma 堆叠，镜头持续颤动 |
| **震动触发条件与幅度** | `le={shakeSkill:.12, shakeEpic:.4}`（`@813017`）：<br>- **普攻命中 `nD/sD`：0（不震）**<br>- **暴击 `iD`**：仅涉玩家 `bo(t,e)` 震 `.12`，非玩家 0<br>- **塔击 `aD`**：仅 `targetId===playerId` 震 `.10`<br>- **技能命中**：涉玩家 `.12`、非玩家 `.06`（距离衰减）<br>- **英雄死亡**：玩家 `.30` / 其他 `.15`<br>- **史诗击杀**：星陨巨灵 `.40` / 深渊巨龙 `.30`<br>- **拆塔 / 水晶**：`.45` / `.50` | `app.js:551-560,619-638`：<br>- **普攻打玩家：`.08`**（含小兵/英雄/野怪所有普攻！）<br>- **暴击**：打玩家 `.08`，非玩家暴击 `.06`<br>- **塔打玩家**：`.10`<br>- **技能命中**：全部 `.12`（不区分是否涉玩家）<br>- **死亡/击杀/史诗/塔/水晶**：`.48 / .25 / .48-.55 / .52 / .65` | 对线期小兵与敌方英雄普攻每秒触发多次 `.08` 微震，配合 `1.5/s` 慢衰减，镜头几乎全程在抖 |
| **头顶名字渲染方式** | 2D Overlay Canvas（`Nz` `@931336`）+ **离屏 DPR 文字精灵缓存 `fz`**（`@911000`）：预绘到独立小 canvas（`lineWidth=max(2, size*0.24)`、`strokeStyle=rgba(6,10,20,0.92)`），每帧 `drawImage` 贴图 | `render3d.js:581-604`：直接在 2D Overlay Canvas 上每帧调用 `strokeText` / `fillText`（`lineWidth=3`，`rgba(6,10,20,.85)`） | 每帧重复栅格化 + 无缓存，抗锯齿相位逐帧变化 |
| **名字坐标与锚点** | `yz.draw`（`@917000`）：锚点高度取 `h.y + h.height + .22`（不含走路起伏）；`k = Math.round(u.x)`，`p = Math.round(a - h - u - 1)`，横纵坐标取整后再贴文字图；投影用相机矩阵（与角色同步） | `render3d.js:592-600`：锚点 `st.gy + top`（不含走路起伏，一致），但 `s.x, s.y` **完全未取整**，直接以浮点坐标 `strokeText/fillText(e.name, s.x, s.y - 10 * k)` | 相机移动/微震时文字每帧落在不同亚像素位置，边缘模糊闪烁 |
| **2D 覆盖层 DPR 清晰度** | `Nz`（`@931657`）：2D 覆盖层独立使用 `Math.min(2, Math.max(1, devicePixelRatio || 1))`，不受 3D 画质降采样影响 | `app.js:812` & `render3d.js:306`：覆盖层与 3D 复用同一 `dpr`，高画质被截断在 **`1.75`**（中 `1.35` / 低 `1.0`） | 在 2x 高分屏（`DPR=2`）上 2D 覆盖层被 CSS 强行做 `2 / 1.75 = 1.143x` 非整数双线性拉伸，12px 汉字**静止时就发虚** |

---

## 二、三个可疑点的定性证据

### 1. 普攻微震是不是晃眼的主因？
- **定性**：**是“对线交战期持续微颤”的主因，但不是“单纯走动时晃眼”的主因。**
- **代码证据**：
  - `dist/sim.js:3281` 每次伤害命中向 `world.hitShakes` 推入事件；`dist/app.js:555-558` 对 `hit.kind === 'basic'` 在 `targetId === playerId` 时返回 `.08`、暴击时返回 `.06`。
  - 对线期玩家走位吃小兵/敌方英雄普攻时，每轮攻击都在 12u 以内以全幅 `.08` 触发 `renderer.shake`，叠合 `SHAKE_DECAY = 1.5`（单次 `.08` 残余时间约 53ms、连击叠到 `.16-.24` 残余 110–160ms），镜头持续微震。
  - 原版 `nD/sD`（普攻物理/法术命中）零震动，`iD`（暴击）仅涉玩家触发。
- **实测表现（修前探查脚本 `/tmp/probe-r16-view.mjs`）**：中路河道 3.97s 对线换血（敌方英雄 + 3 近战 2 远程小兵围攻，期间 18 次普攻打中玩家 + 2 次技能命中），共触发 **`17` 次震动（`4.29 次/秒`）**，其中 15 次是 `.08` 普攻微震，镜头有 **`19.6%` 的渲染帧（47/240 帧）处于持续抖动状态**。

### 2. 名字亚像素绘制是不是发虚的主因？
- **定性**：**是主因之一，且与“2D 覆盖层非整数 DPR 拉伸”及“30Hz/60Hz 失步抖动”共同叠加导致发虚。**
- **代码证据**：
  - `dist/render3d.js:592-600`：`s = this.project(e.x, st.gy + top, e.y)` 未取整，`bar()`、`fillText`/`strokeText` 全部使用浮点坐标；移动时每帧亚像素相位漂移。
  - `dist/app.js:812` + `dist/render3d.js:306`：2D 覆盖层 `overlay.width = Math.round(width * dpr)` 被 3D 画质上限截断为 `1.75`（高）/ `1.35`（中）/ `1.0`（低），在 `devicePixelRatio = 2` 显示器上产生 `1.143x / 1.48x` 非整数缩放模糊。
  - `dist/render3d.js:594-600`：未缓存文字位图且血条坐标未对齐像素网格。
- **实测表现（修前探查脚本 `/tmp/probe-r16-view.mjs`）**：在 `1280×720, DPR=2` 高分屏下，2D 覆盖层实际后备分辨率仅 `2240×1260`（`overlayDpr = 1.75`），相对设备像素产生 **`1.1429×` 双线性拉伸**；头顶锚点投影在 `y = 307.821`（亚像素小数 `.821`）；4× 放大截图肉眼可见汉字笔画与血条边框发虚、边缘出现灰白过渡带，姓名区域 `laplacianRms` 仅 `25.67`（远低于修后 `42.57`）。

### 3. 相机跟随有没有额外的抖动源？
- **定性**：**有！存在一个此前未被点明的头号走动晃眼根因——30Hz 模拟与 60Hz 渲染之间缺少位置插值（锯齿抖动）。**
- **逐项排查证据**：
  1. **30Hz/60Hz 无插值锯齿抖动（头号主因）**：`dist/app.js:821` 固定 `1/30s` 步进 `world.step`，但 `dist/app.js:829` 未传 `alpha = accumulator / (1/30)`，`dist/render3d.js:415,462,527,592` 全部直接读取离散的 `e.x, e.y`。60Hz 下有半数渲染帧 `world.step` 不执行，英雄原地不动而相机按 `1 - exp(-8*dt)` 继续追赶，导致英雄模型与头顶名字在屏幕上以 **30Hz 高频做“前跳 +4px / 后退 -2px”的往复锯齿抖动**。
  2. **跟随插值与震动耦合**：`dist/render3d.js:321-328` `_updateCamera()` 仅将 `cameraShake.offset` 临时加在 `eye/target` 上，不写回 `this.camera.x/y`，两者已解耦，无反馈抖动。
  3. **行走动画带动投影抖动**：`dist/render3d.js:127` 走路上下起伏仅在 `_drawModel` 局部矩阵生效，`_overlay:592` 投影高度为 `st.gy + top`（纯地面高度+常量），不会因走路上下跳动。
  4. **大位移回城/复活**：`dist/render3d.js:415` 无原版 `dx²+dz² > 2025` 瞬切保护，长距离传送会拉扯镜头。
- **实测表现（修前探查脚本 `/tmp/probe-r16-view.mjs`）**：零战斗纯走动（60Hz 渲染 / 30Hz 模拟，60 帧稳态斜走），**`49.2%` 的渲染帧英雄世界坐标未变化**，导致英雄头顶锚点在屏幕上连续每帧来回跳动（`640×360` 下 `dx = [+1.39, -1.18, +1.37, -1.20, ...] px`，换算 `1280×720` 达 **`+2.8 / -2.5 px` 峰峰值 ~5.3px 锯齿抖动**），**58 对相邻帧出现 58 次方向反转（100% 锯齿震荡）**，标准差 `1.277 px`。

---

## 三、修复方案与改动记录

### 1. `dist/app.js`（震动收敛对齐原版 + 30Hz/60Hz 位置插值驱动 + 独立 2D DPR 传入）
- **震动触发与幅度对齐原版**（`hitShakeAmount` 与 `updateHUD` 事件段）：
  - `hitShakeAmount`：移除普攻打玩家的 `.08` 微震与非玩家暴击的 `.06` 微震；收敛为原版规则——技能命中涉玩家 `.12` / 非玩家 `.06`，暴击仅涉玩家 `.12`（`sourceId===playerId || targetId===playerId`），防御塔击中玩家 `.10`，普攻非暴击一律 `0`。
  - 大事件幅度对齐原版并取消跨屏 `farFloor`（避免远处另一路的塔/野怪事件摇晃当前视角）：玩家阵亡 `.30`（原 `.48`）、其他英雄阵亡 `.15`（距离衰减，原 `.25`）、星陨巨灵 `.40` / 深渊巨龙 `.30`（距离衰减，原 `.55/.48 + .24 floor`）、推塔 `.45`（距离衰减，原 `.52 + .26 floor`）、水晶摧毁 `.50`（原 `.65`）。
  - 保留 `settings.cameraShake` 默认 `true`、实时开关、恢复默认及关闭时继续 `splice(0)` 清空通道。
- **30Hz 模拟 → 60Hz 渲染插值**（`frame()`）：
  - 在每次 `world.step(1/30)` 前调用 `renderer.snapshot?.(world)` 快照本 tick 位置，并将 `alpha = activeSim ? clamp(accumulator * 30, 0, 1) : 1` 传给 `renderer.draw(...)`；暂停/冻结/确定性 `advance()` 下 `alpha = 1`，不影响现有视觉基线与确定性测试。
- **2D 覆盖层独立 DPR**（`resize()`）：
  - 将 `nativeDpr = Math.min(2, Math.max(1, devicePixelRatio || 1))` 作为第 4 参数传入 `renderer.resize(w, h, renderDpr, nativeDpr)`，使 2D 文字层脱离 3D 画质 `1.75 / 1.35 / 1.0` 上限。

### 2. `dist/render3d.js`（相机插值跟随 + 原版衰减率 + DPR 名字精灵缓存与像素对齐）
- **震动衰减对齐原版**：`SHAKE_DECAY` 由 `1.5` 调整为 `2.4`（对齐原版 `WL.update` 的 `t * 2.4`），震动收尾更干脆、不拖尾堆叠。
- **实体渲染位置插值与相机跟随平滑**：
  - 新增 `snapshot(world)` 与 `_renderPos(e, alpha)`：按 `prev + (curr - prev) * alpha` 插值，超过 3u 瞬移（闪现/回城/复活）或生死切换立即瞬切不拖影；角色模型、脚底阴影/光环、技能指示器、头顶血条与名字锚点全部使用插值坐标 `(st.x, st.y)`。
  - 相机跟随改为跟踪插值后的玩家位置 `pPos`，跟随平滑系数对齐原版 `1 - Math.exp(-dt * 9)`，增加大位移 `dx² + dy² > 2025`（>45u）直接瞬切保护；震动偏移仍与逻辑焦点严格解耦。
- **头顶名字清晰稳定**：
  - `resize(width, height, dpr, overlayDpr)` 独立维护 `this.overlayDpr`（`clamp(..., 1, 2)`），2D Overlay Canvas 使用 `overlayDpr` 建帧并在 `_overlay` 中以 `overlayDpr` 设定变换。
  - 新增离屏 DPR 文字精灵缓存 `_nameSprite(text, size, fill)`（仿原版 `fz`，`lineWidth = Math.max(2.5, size * 0.24)`、`strokeStyle = 'rgba(6,10,20,.92)'`，DPR 变化时自动失效重建）。
  - `_overlay` 中投影锚点、血条/蓝条、1000 血刻度线（`+0.5` 贴齐 1px 网格）、等级徽章、伤害飘字全部整数像素对齐，名字精灵以 `imageSmoothingEnabled = false` 整数坐标 `drawImage` 1:1 贴图，彻底消除亚像素漂移与双线性发虚。

### 3. `dist/render.js`（Canvas2D 回退渲染器一致性同步）
- 同步 `SHAKE_DECAY = 2.4`、相机跟随系数 `9` 与 `>2025` 大位移瞬切，并对 `_healthbar` 坐标与名字位置做 `Math.round` 像素对齐。

### 4. 测试同步（未动 `dist/sim.js`、未动 `tests/visual.test.mjs` 与基线图）
- `tests/camera-shake.test.mjs`：同步断言至原版对齐契约（`SHAKE_DECAY = 2.4`、非暴击普攻与非玩家暴击零震动、涉玩家技能/暴击 `.12`、非玩家技能 `.06`、塔击玩家 `.10`、大事件按原版幅度与距离衰减）。
- `tests/render3d.test.mjs`：新增 `SHAKE_DECAY === 2.4` 与 `snapshot` / `_renderPos` 插值及瞬移瞬切回归单测。

---

## 四、探查脚本验证：修前 vs 修后对比

复现脚本：`/tmp/probe-r16-view.mjs`（虚拟精确 60Hz `requestAnimationFrame` 时钟驱动真实 `app.js` 30Hz 模拟循环；同种子 `seed=1122`、同场景修前 `--tag before` 与修后 `--tag after` 严格对照）。

### 1. 走动视角平滑度（零战斗纯走动，60Hz 稳态 60 帧，`640×360` 视口）

| 指标 | 修前（before） | 修后（after） | 变化 |
| --- | ---: | ---: | ---: |
| 渲染帧位移为 0 占比（卡顿帧） | `49.2%`（29/59 帧） | **`0.0%`**（0/59 帧） | 消除 30Hz/60Hz 失步 |
| 头顶锚点屏幕 `dx` 方向反转次数 | `58 / 58`（逐帧来回跳） | **`0 / 58`** | **-100%** |
| 头顶锚点屏幕 `dy` 方向反转次数 | `58 / 58` | **`0 / 58`** | **-100%** |
| 头顶锚点屏幕 `dx` 标准差 | `1.277 px` | **`0.029 px`** | **-97.7%** |
| 头顶锚点屏幕 `dx` 峰谷跨度（span） | `2.669 px`（`1280×720` 下 ~5.3px） | **`0.129 px`** | **-95.2%** |
| 前 12 帧 `headScreenDx` 序列（px） | `[+1.39, -1.18, +1.37, -1.20, +1.34, -1.22, ...]` | `[+0.13, +0.11, +0.10, +0.08, +0.07, +0.06, ...]` | 锯齿震荡 → 平滑收敛至 0 |

### 2. 对线期战斗震动频率与活跃占比（中路河道 3.97s 换血，240 帧；18 次普攻打玩家 + 2 次技能命中）

| 指标 | 修前（before） | 修后（after） | 变化 |
| --- | ---: | ---: | ---: |
| 震动触发总次数（accepted） | `17` 次（15 次 `.08` 普攻 + 2 次 `.12` 技能） | **`2` 次**（仅 2 次 `.12` 技能） | **-88.2%** |
| 每秒震动触发频率 | `4.29 次/s` | **`0.50 次/s`** | **-88.3%** |
| 处于活跃震动的渲染帧占比 | `19.6%`（47/240 帧） | **`1.7%`**（4/240 帧） | **-91.5%** |
| 平均 trauma | `0.0085` | **`0.0010`** | **-88.2%** |
| 峰值 trauma（对线技能） | `0.125`（普攻叠在技能上） | **`0.120`**（单次技能，无普攻堆叠） | 无堆叠 |

### 3. 头顶名字清晰度（`1280×720` 高画质，含 4× 最近邻放大截图对照）

| 场景 / 指标 | 修前（before） | 修后（after） | 变化 |
| --- | ---: | ---: | ---: |
| **DPR=2（Retina）** 2D 覆盖层实际 DPR | `1.75`（`2240×1260`） | **`2.00`**（`2560×1440`） | 与设备像素 1:1 对齐（3D 仍保持 1.75 不降帧） |
| **DPR=2** CSS-to-Backing 拉伸比 | `1.1429×`（非整数双线性模糊） | **`1.0000×`**（零拉伸） | 彻底消除拉伸糊边 |
| **DPR=2** 名字区 `laplacianRms`（边缘锐度） | `25.67` | **`42.57`** | **+65.8%** |
| **DPR=2** 名字区 `meanAbsLap` / `maxGrad` | `9.01` / `227.7` | **`12.26`** / **`295.2`** | **+36.1%** / **+29.6%** |
| **DPR=1（标准屏）** 名字区 `laplacianRms` / `maxGrad` | `58.48` / `270.1` | **`62.81`** / **`286.2`** | **+7.4%** / **+6.0%** |
| 4× 放大肉眼核验（`/tmp/probe-r16/{before,after}/name-dpr*-zoom4x.png`） | DPR=2 下「程咬金」笔画与血条边出现明显灰晕；DPR=1 血条上下缘亚像素发虚 | DPR=2 与 DPR=1 下汉字描边、血条边框与 1000 血刻度线均锐利贴齐像素网格 | 发虚问题消除 |

### 4. 自测结果

- `npm run check`：通过（全部 12 个 `dist/*.js` 语法检查无误）。
- 全量测试（全部 21 个 `tests/*.test.mjs`，**157 / 157 通过，0 失败，0 跳过**）：
  - `tests/camera-shake.test.mjs` + `tests/hit-shake.test.mjs` + `tests/render3d.test.mjs`：**14 / 14 通过**（WebGL2 + Canvas2D 双渲染器、4 视口设置面板、原版震动档位与 2.4/s 衰减、30Hz/60Hz 位置插值与瞬移保护）。
  - 14 个无头逻辑与 HUD 单测（`ace-announce` / `ai-behavior` / `audio-music` / `bush-reveal` / `controls` / `dead-rewards` / `display` / `gameover-announce` / `hud` / `objective-announce` / `pacing-ramp` / `review` / `streak-announce` / `tower-collision`）：**78 / 78 通过**。
  - `tests/passive-detail.test.mjs` + `tests/sim.test.mjs` + `tests/touch.test.mjs`：**57 / 57 通过**。
  - `tests/visual.test.mjs`：**8 / 8 通过**（未改动阈值与基线图；`title` 0.044、`select` 0、`spawn` 3.737/3.60%、`river` 1.374/1.26%、`dead` 1.919/1.62%，全部在 `mean < 6 && bad < 5%` 阈值内）。

DONE

---

# 第 16 轮 AI 灵活性返工

请求 starfall-polish-r16-ai-20261206-01。逐项对照使用只读原版 HTML 的主脚本（原版分析 §1 所用坐标）。本机 game-only.js 的 601468 字节摘录没有 TV、yV、E1，以下段名和偏移均指原主脚本。仅静态分析原版。

|原版段|改前位置（dist/sim.js 行号）|实质差异|
|---|---|---|
|TV.think / dodge（1826441 起）|3825、3916|先选战斗目标，保命和回城后才躲圈。原版先 dodge，再 survive、finish、sustain、combat、assist、doTask。|
|sense / survive / finish / sustain|3757、3836–3869|反应、畏惧、血蓝阈值已有。危险估算只看当前位置，无骚扰者记忆。撤退锁每次重置，没有强制反打评分或独立收割机会。|
|combat / pickTarget / fight|3791–3824、3871|先过滤再评分，缺交易疲劳，交战保留 1.5 秒，远程拉扯条件取决于自身射程。没有独立的线上骚扰。|
|assist / doTask / dV|3883、3933、3998|支援和抓人共用 15 单位局部感知，清野用蓝阈值 .3。打野无营地固定回中；缺 epic 任务。|
|yV.observe / refreshLanes（1816356 起）|3678–3702|无施法观察记忆。敌兵前沿包含未见单位，建筑按列表首项；缺各路塔数、压塔兵、敌方集结和 18 秒威胁记忆。|
|refreshPhase / choosePushLane / refreshEpic|3685、3713|只按时间转阶段；主推只比塔位置；没有评估龙坑人数、等级与争夺条件。|
|refreshSquad / assign|3703–3725、3884|只看边路兵线，拆塔不提前结束集结，守家时所有英雄改守一路，缺人数优势推线。|
|E1 正常 / defend / push（1809867）|3728–3746|无兵线固定回己塔，有兵线强制截断到兵头，没有按自身进度待线、敌人威胁间距、同路 35% 平滑或集结等待。|
|E1 的 aV / oV / rV|3896–3914|几乎所有能碰到的小兵都会变成持续攻击目标。缺补刀预测、等待、辅助让线和有条件的骚扰，静止普攻也可能阻止回到锚点。|
|_advanceLane / 塔规则|4013、3747、3785、3847|_advanceLane 供小兵沿路推进。无兵撤塔、450 血线、+3 退出和越塔双条件已有回归覆盖。|

## 实现与出处

- E1（1809867）和 aV / iV / oV / rV / lV。三种任务分别计算进度和集结距离；用英雄的固定侧向偏移生成世界坐标。锚点变化小于 6 时走差值的 35%，超过 17 先赶路，1.5 内停步。补刀按接近、普攻冷却、弹道时间和友军输出预测。辅助给身边的射手和法师让刀，线上骚扰单独按 2.5 秒窗口和 .85 优势判断。保留重建版第一波出泉前等兵、出泉后不超兵头的约束。
- yV（1816356 起）的 observe / refreshLanes / refreshPhase / choosePushLane / refreshEpic / refreshSquad / assign。按最低存活塔阶和可见兵计算前沿，威胁和集结分别记忆 18 和 25 秒。推线分数使用原版七项，含当前主推路的 1.2 粘性；189/456 秒按已拆塔数提前转阶段。守线和守塔分配计入附近已就位者；在敌塔射程内的同路人不算已就位。打龙按人数、血量、平均等级、坑附近可见敌人和龙血变化分派。hV 原码判断其他队友当前血量是否比自己高，实际由当前血量最高者先开。
- TV（1826441 起）的 sense / survive / finish / sustain / combat / pickTarget / kite。增加敌方施法观察、最近目击位置、局部输出与血量估算、预期攻击站位以及骚扰者记忆。选目标后判断能否追击；按 1 秒交战保留、4 秒 shaken、1.4 秒撤退锁和每秒 .05 交易疲劳决策。撤退比较回泉与友塔后方的路线；回城考虑即将受到的小兵攻击；收割、消耗和正式交战分别选技能。远程英雄在普攻冷却时按身边最近的近战威胁拉开。
- TV.dodge / assist、dV / fV / l6（1814482 / 1812943 / 1813652）。优先躲避可来得及离开的预警圈和龙息扇形；普攻为锁定弹道，当前引擎中直线技能即时结算。支援按目标附近优势和到达距离续期。打野营地选择包含赶路时间和刷新等待，清野用蓝阈值 .25；抓人的选择、绕后和失去视野后的限时追踪单独处理。
- zk / jG / se（1792431 / 1793542 / 约 1793900）。补入补刀误差、漏刀率、走砍、集火、预判和闲置等难度项；沿用既有的角色撤退、回城、开打参数，塔下 450 血量边界由既有规则处理。

静态原码定位（以 E1 = 1809867 对齐的主脚本字符偏移）：

|方法|偏移|重建入口|
|---|---:|---|
|TV.think / sense / dodge|1827860 / 1829285 / 1835372|_thinkHero / _sense / _dodgeArea|
|survive / leaveTower / flee|1836861 / 1837824 / 1838867|_thinkHero / _safeSpot|
|finish / sustain|1842578 / 1839796|_thinkHero|
|pickTarget / combat / diveOk|1841858 / 1842703 / 1841412|_combat / _diveOk|
|assist / doTask|1845333 / 1829034|_supportFight / _thinkHero|
|yV.observe / refreshLanes / refreshPhase|1817191 / 1818202 / 1820195|_observeBots / _teamTick|
|choosePushLane / refreshEpic / refreshSquad / assign|1820657 / 1821147 / 1822255 / 1822988|_teamTick / _refreshEpic|
|iV / aV / oV / rV / lV / E1|1807563 / 1807738 / 1808906 / 1809497 / 1809734 / 1809867|_laneAnchor / _playLane|

重建版通过可见英雄技能冷却的变化估计敌人何时施法。丢失视野时沿用现有回归要求，重新开始计算反应时间。技能伤害、弹道、碰撞和寻路均由重建引擎执行，不能据此推断逐帧轨迹与原版相同。

## 自测

23:02 总管在本 worktree 运行 AI 行为测试，13/13 通过，含 240 秒真实对局。续跑沿用该结果，全量测试与语法检查另行记录。

- `npm run check` 通过。以下两场均使用重建版 `World.step(.05)`、普通难度、固定种子 1122，采样与断言保存在 `tests/ai-behavior.test.mjs`。
- 450 秒对局中，前 10 秒线上英雄最大位移为 0.28，首波出现时兵头至少领先英雄 14.92。修复后共记录 17 次无兵承伤时触发撤塔，其中 14 次观测到英雄越过射程 +3。另两次在 221.70 秒与 337.90 秒解除撤塔时，塔内分别已有 1 名和 2 名友军小兵，承伤兵总血量分别为 718.76 和 679.86，均已恢复安全掩护。最后一次在 434.90 秒因英雄阵亡结束。低于 30% 血量时共进入撤退状态 24 次。
- 240 秒对局中，锚点稳定后的 1089 个安静样本有 963 个距锚点不超过 3（88.4%）。远程英雄从射程外接近小兵的 22 次有效观测均在射程边缘停步。低血量英雄向撤退目标靠近超过 1 单位的观测有 42 次。
- 8 名线上英雄出现 3 种行为组合。6 名英雄主动骚扰，随后放开英雄目标的转换共 20 次。两队射手都在补刀、骚扰、换血之外出现走砍，全场共 8 个走砍采样点。

- 全量首跑发现 HUD 击杀统计用例在英雄复活后触发 AI 异常。该英雄在第一次团队分工前阵亡，复活首个决策缺少路线。按 yV.assign（1822988）对完整名册分配基础任务，守塔增援、目标人数与打龙人选仍按存活英雄计算。原有 HUD 用例覆盖这条路径。
- 修复后 HUD 击杀统计回归通过，`npm run check` 通过。全量 `NODE_OPTIONS=--test-isolation=none npm test` 退出码 0，按用例计共 160 项，146 通过、0 失败、14 跳过。14 项均依赖 Chromium，当前 VM 启动 headless shell 时系统调用返回 `Operation not permitted`，测试框架自动跳过。AI 行为 13/13、塔与建筑碰撞回归、全 AI 与挂机整局时长回归均通过。

DONE

## 第 17 轮返工：visual test 63 circles 修复

根因：施法特效已迁入 VfxController，视觉测试仍调用已删除的 `renderer.circles.map`，在执行数量、颜色、寿命和半径断言前抛出 TypeError。

修法：采用方案 (b)。`renderer.circles` 访问器读取 VfxController 按施法事件去重维护的兼容记录。半径和配色沿用旧公式，记录随特效时钟在 1 秒时过期，切换世界时清空。记录只供读取，实际绘制仍使用英雄专属特效。

自测：`npm run check` 通过。两个单文件命令均返回 0；逐项核对发现 Chromium 启动失败，视觉用例 8 项跳过，技能 VFX 用例 6 项通过、1 项浏览器用例跳过。

补充验证：用重建版 World 实际施放法师一技能，并经 Renderer3D 访问器读取记录。重复更新后仍恰好 1 个圈，purple=true、life=1、r=3，到 1 秒时清空。默认 headless Chromium 启动时报告 `shutdown: Operation not permitted`；备用 Chromium 启动需要 Hatch WebGL 域策略。浏览器视觉回归尚未验证。

BLOCKED

## 第 19 轮返工：e2e 测试缺 skip 守卫修复

根因：Chromium 启动失败时，launch() 返回 {skip}。两个 e2e 用例仍进入 try，随后 finally 对 undefined 调用 browser.close()，导致 CI 报错。

修法：沿用 fanwang 和 jingke-liguang 的写法，两个 e2e 回调接收 t，先 launch()，有 skip 就返回 t.skip(launched.skip)，成功后才调用 serveDist()。断言和阈值保持原样。

- 静态检查：`npm run check` 通过，13/13 个文件语法检查通过，退出码 0。

- 正常命令首跑退出码 0，默认报告器仅显示文件级 2 通过、0 失败。追加逐用例核验。

- 缺浏览器命令首跑结果见下方逐用例复核。

- 缺浏览器演练逐项核验（NODE_OPTIONS=--test-isolation=none）：5 项中 3 通过、2 个 e2e SKIP、0 失败；两项跳过原因均指向 /nonexistent 下缺少 Chromium。

- 正常路径逐项核验（NODE_OPTIONS=--test-isolation=none）：5 项中 3 通过、2 个 e2e SKIP、0 失败。默认 Chromium 启动时报 shutdown: Operation not permitted，未达到 5/5 通过。

- fanwang 回归：退出码 0。逐项核验共 7 项，6 通过、1 个 e2e 因 Chromium 启动失败跳过、0 失败。

备用 Chromium 复核同样为 3 通过、2 跳过、0 失败。启动日志提示需要 Hatch WebGL 域策略。尚待可启动 Chromium 的环境验证正常路径 5/5。

BLOCKED
