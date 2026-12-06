进行中：已完成公共底座、樊哙 3 技能、王昭君 3 技能（3D/2D/音频）实现与回归用例编写，正在执行测试验证

# 星陨打磨第 16 轮报告：技能特效按英雄做——樊哙 + 王昭君（含公共底座）

- request-id：`starfall-polish-r16-fanwang-20261206-01`
- 分支：`polish-r16`（基线 `main f523a05`，全量测试基线 156 项；不触碰 Git）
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

## 三、测试进度

- `npm run check`：13 个 `dist/*.js`（含新增 `dist/vfx.js`）语法校验通过。
- 既有快速单测（84 项）：全部通过（含 `sim.test.mjs`、`hit-shake.test.mjs`、`audio-music.test.mjs`、`hud.test.mjs`、`render3d.test.mjs`）。
- 新增回归测试 `tests/skill-vfx-fanwang.test.mjs` 与 `tests/camera-shake.test.mjs`：正在运行中。
- 全量 `npm test`：待新增测试通过后立即执行。
