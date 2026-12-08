# 星陨打磨第 21 轮报告：反馈 5 人物精细程度——角色渲染与骨骼底座升级

> **request-id**：`starfall-polish-r21-character-base-20261208-01`
> **分支与基线**：`polish-r21`（基线 `main ba81941e`）
> **改动范围**：仅修改 `dist/glkit.js`、`dist/models3d.js`、`dist/render3d.js`，新增回归测试 `tests/character-base.test.mjs`。未改动任何数值/结算（`dist/sim.js`）、技能 VFX（`dist/vfx.js`）、2D 降级渲染（`dist/render.js`）、头像（`dist/portraits.js`）、音效（`dist/audio.js`）或 `tests/visual.test.mjs` 阈值与基线截图。

---

## 一、改动清单与原版出处

### 1. 着色与描边升级（`dist/glkit.js` + `dist/render3d.js`）

- **反面挤出屏幕恒定线宽描边 pass**
  - **原版依据**：`orig-ref/index.html@663100..664300`（平滑描边法线 `aOutline`、屏幕恒定线宽、50% 压暗本体色 + 50% 统一深色防脏边、`line:0` 局部关闭描边）、`@1334811`（英雄默认 `outline=1.5`）。
  - **本地改动**：
    - `dist/glkit.js`：将 `Geo` 顶点步长从 10 float 扩至 `VERTEX_STRIDE=14`（新增 `layout(location=3) in vec4 aMat`：`[matId, teamWeight, lineWeight, ao]`）；新增 `computeOutlineNormals()` 对共点位置去重共面法线并平均焊接输出至 `layout(location=4) in vec3 aOutNrm`（仅 `mesh(gl, geo, { outline: true })` 启用，不增加场景静态块显存）；`Geo.at(m)` 检测 `M.det3(m) < 0` 自动翻转绕序保 CCW 外向。
    - 新增 `OUTLINE_VS` / `OUTLINE_FS`（`OUTLINE_VS` 使用 `mediump vec2 uViewport` 与 `OUTLINE_FS` 精度一致）：利用 `clip.w`（即 `-mvPosition.z`）与 `uProjY * uViewport.y` 换算屏幕恒定像素线宽（默认 `OUTLINE_DEFAULTS.px = 1.5`）；当 `aMat.z <= 0.001`（`line: 0`）或 `uOutlinePx <= 0.001` 时直接裁剪剔除描边（用于眼白/虹膜/瞳孔/高光点/眉唇/琴弦/弓弦）；片元取 `mix(uOutlineCol, base * 0.38, 0.5)` 混入 50% 压暗本体色防浅色衣物发脏。
    - `dist/render3d.js`：`GLBase` 初始化并在 `webglcontextrestored` 重建 `this.outlineP`，`_drawHero16` 在主着色 pass 后以 `gl.CULL_FACE` + `gl.FRONT` 执行反面挤出描边 pass（复用已算好的 16 关节世界矩阵 `W[j]`）；`Renderer3D` 与 `HeroStage` 同步更新 `this.projY`，保证战场俯视与选人近景线宽均恒定 `1.5px`。
- **顶点 `team` 通道局部阵营染色**
  - **原版依据**：`orig-ref/index.html@630365`（`Yt.blue/red.main = #3f8fff / #ff493e`）、`@651660`（`aFx.z` 局部阵营权重）。
  - **本地改动**：
    - `dist/glkit.js`：`Geo` 新增 `.team(w)` / `.mat(id)` / `.outline(w)` / `.ao(v)` / `.style()` 链式接口；`MESH_FS` 与 `OUTLINE_FS` 均按 `mix(vC.rgb, uTeamCol, clamp(vMat.y * uTeamMix, 0.0, 1.0))` 局部染色。
    - `dist/models3d.js`：导出 `TEAM_MAIN`（`#3f8fff / #ff493e`）与 `applyTeamChannel()`；`HERO_BUILDERS[id](team)` 接收 `team` 参数，仅对肩带/肩甲镶边/腰带滚边/战裙边/披风底边/飘带尾端/盾徽/箭羽写入 `team: 0.75..0.92`，英雄本体主色 `team: 0` 零污染；若传 `team` 则直接烘焙并标记 `teamBaked: true`，否则留给着色器 `uTeamCol` 动态混合。
    - `dist/render3d.js`：`_hero(id, team)` 按 `hero:${id}:${team}` 缓存并传递 `team`，镜像对局蓝红双方同英雄饰件颜色可清晰区分。
- **7 种材质分型 + 柔和双阶赛璐璐明暗**
  - **原版依据**：`orig-ref/index.html@1121495`（`K={cloth:0, skin:1, leather:2, metal:3, crystal:4, fur:5, rock:6}`）、`@652620`（`unitPattern` 表面纹理微调）。
  - **本地改动**：`dist/glkit.js` 导出 `MAT`、`MAT_SPEC` 与 `evaluateMaterialResponse()`；`MESH_FS` 按 `vMat.x` 区分 7 种材质的柔和双阶 cel 过渡、阴影色温（`skin` 偏暖粉不发青）、高光指数/强度/本色染色（`crystal 96 > metal 64 > leather 28 > skin 20 > cloth 14 > rock 12 > fur 8`）、以及 `fur` 的竖向绒毛微纹理与高强度绒面掠射边光，同时向下兼容旧版 `vC.a < 0` 高光与 `aCol.a >= 2.0` 草叶摆动。
- **受击 `0.16s` 二次衰减闪白 + `0.25s` 冷却**
  - **原版依据**：`orig-ref/index.html@1333982, 1340131`（`s4=0.16s`、`flashBoost=0.85`、`flash=0.10`、冷却 `YO=0.25s`）。
  - **本地改动**：`dist/render3d.js` 导出 `HIT_FLASH_DURATION=0.16`、`HIT_FLASH_COOLDOWN=0.25`、`HIT_FLASH_BOOST=0.85`、`HIT_FLASH_ADD=0.10` 及 `computeHitFlash(elapsed)`（`(1 - elapsed / 0.16)^2`）；`_state()` 对 `e.lastHitTime` 加 `0.25s` 冷却门控防止持续伤害高频频闪；`MESH_FS` 通过 `uFlash` 实现 `c * (1 + uFlash * 0.85) + vec3(uFlash * 0.10)` 体表提亮闪白。

### 2. 多段人形骨架与比例重构（`dist/models3d.js` + `dist/render3d.js`）

- **7 刚体 → 16 段层次关节**
  - **原版依据**：`orig-ref/index.html@1104456`（`Wa` 骨架）、`@1114562`（`Gh` 层次人形骨架）。
  - **本地改动**：`dist/models3d.js` 定义 `HERO_JOINTS`（16 段）与父子拓扑 `HERO_PARENTS`：`hips → torso → head`、`armL/R → foreL/R → weaponL/R`、`thighL/R → shinL/R`、`cape0 → cape1 → cape2`；保留旧 `PIVOTS` 兼容小兵与野怪；在肘/膝关节处补球形关节盖避免大角度屈曲露缝；`dist/render3d.js` `_drawHero16` 按拓扑顺序计算完整层次 FK 变换矩阵。
- **比例 `1:2.7` → `1:3.8–4.1` 与腿长占比 `36%–40%`**
  - **原版依据**：`orig-ref/index.html@1114391`（标准骨架 `Am` 踝/膝/髋/胸/肩/颈/头底高度）、`@1135322`（`MU` 头颅总高 `0.506`）。
  - **本地改动**：在 `HERO_SPECS` 中为 5 英雄配置独立解剖骨架，头身比统一收敛至 `1:3.89–4.01`，腿长占比提升至 `36.2%–39.8%`，脚底精准贴地 `minY = 0.000`。
- **按英雄独立肩宽 / 身高 / 世界缩放归一化（修掉“樊哙最矮”倒挂）**
  - **原版依据**：`orig-ref/index.html@1333905..1333970, 1337095`（`qO.hero=1.32`、`Np=[3.05, 3.55]`、`XO` 体型微调、`OU 0.265 → GU 0.275 → RU 0.31 → kU 0.34 → DU 0.47` 半肩宽梯度）。
  - **本地改动**：导出 `HERO_BASE_SCALE=1.32`、`HERO_WORLD_HEIGHT_RANGE=[3.05, 3.55]`、`HERO_SIZE_MULT` 与 `computeHeroWorldScale()`；`_unit()` 与 `_overlay()` 血条高度均按英雄独立 `worldScale` / `worldHeight` 渲染，保持 5 英雄现有外观轮廓口径不变（造型重塑留待第 22–24 轮）：

| 英雄 | `id` | 关节数 | 头身比 | 腿占比 | 全肩宽 | 解剖世界高 | 包围盒世界高 | 三角面数 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 樊哙 | `tank` | 16 | 1 : 3.89 | 36.2% | 0.900 | **3.80** | **3.90** | 3428 |
| 程咬金 | `fighter` | 16 | 1 : 3.94 | 38.8% | 0.680 | **3.44** | **3.81** | 3674 |
| 王昭君 | `mage` | 16 | 1 : 3.97 | 39.7% | 0.530 | **3.27** | **3.52** | 3306 |
| 李广 | `marksman` | 16 | 1 : 4.01 | 39.8% | 0.620 | **3.25** | **3.63** | 3288 |
| 荆轲 | `assassin` | 16 | 1 : 4.01 | 39.6% | 0.550 | **3.16** | **3.35** | 3181 |

### 3. 通用姿态库与几何原语补齐（`dist/models3d.js` + `dist/render3d.js`）

- **轻量建模原语与 9 环立体头脸构建器（`dist/models3d.js`）**
  - **原版依据**：`orig-ref/index.html@1122988..1133900`（`Ls` 程序雕刻器）、`@1135322`（`MU/qh` 9 环头颅轮廓）、`@1136823`（`Xh` 立体五官）。
  - **本地改动**：新增并导出 `lathe`（旋转体，支持椭圆截面与上下渐变）、`tube`（平行标架变径样条扫掠）、`extrude`（含耳切法三角剖分与前后倒角）、`bevel`（倒角长方体）；新增 `buildHead(geo, spec, opts)` 构建 9 环解剖头颅 + 颈部 + 立体耳 + 立体鼻梁 + 眼白/微自发光虹膜/瞳孔/高光点/上翘眼尾睫毛/立体眉/立体唇形与露齿笑/怒吼（五官内部细部 `line: 0`）。
- **通用姿态库与动作混合（`dist/render3d.js`）**
  - **距离驱动屈膝步态**：`advanceStride()` 按 `dist / (def.stride * worldScale)` 推进步相（`orig-ref/index.html@1342095`），默认参数 `GAIT_DEFAULTS` 对齐 `Rm`（`@1118162`：步幅 `2.6`、支撑相 `0.36`、抬脚 `0.26`、起伏 `0.045`、下沉 `0.07`、前倾 `12°`、摆胯 `0.03`、躯干反扭 `9°`、摆臂 `38°`、屈肘 `70°`）并配 5 英雄专属 `HERO_GAIT`；新增精确解析 2-bone Y-Z 腿部 IK `solveLegIK2D(hipY, kneeY, targetZ, targetY, hipOffsetY)`（固定股骨/胫骨长度），保证支撑相脚掌贴地 `y ≈ 0` 不滑步/不悬空、摆动相自然屈膝。
  - **呼吸待机**：对齐 `Yo`（`@1120702`：`2.1 rad/s` 胸腔俯仰 `±1.4°`、脊柱 `±0.6°`、胯部起伏 `±0.006`、头部反向微仰 `∓0.8°` + `0.7 rad/s` 轻望 `±3°`、双臂外展 `±1.2°`）。
  - **`stunned` 弯腰摇晃**：对齐 `Wh/jh`（`@1119247..1120600`：下蹲 `12%` 腿长 + 2-bone IK 屈膝贴地 + 驼背前倾 + `5.2 rad/s` 胯 `±4°/±5°` 与头 `±6°/±8°` 晕眩摇晃）。
  - **`airborne` 腾空后仰**：对齐 `@1341440`（躯干后仰 `-24°` + 四肢甩开 + 最高 `2.2m` 抛物线腾空）。
  - **1.2s 三段跪倒平躺死亡动画**：对齐 `@1119750` 口径缩至本轮 `DEATH_DURATION=1.2s`（0–0.48s 失衡屈膝下跪 → 0.48–0.94s 仰倒至 `hips -84°`、`lieY=0.17` → 0.94–1.20s 倒地侧头舒展，告别旧 0.5s 刚体木桩倒地）。
  - **动作切换 smoothstep 四元数球面混合**：对齐 `class of`（`@1323392`），每英雄自定义 `HERO_POSE_BLEND`（`0.06s..0.18s`），在 `blendHeroPose()` 中对全部 16 关节做 smoothstep `Q.slerp`。
  - **简版 2 节角速度阻尼延迟披风/飘带链**：`stepCapeChain()` 在 `cape0 → cape1 → cape2` 上以弹簧阻尼积分驱动 `cape1`（刚度 38/阻尼 9）与 `cape2`（刚度 24/阻尼 7，产生可见二级滞后），响应移速、转身角速度与双频微风且限制前向角度防穿模。

---

## 二、回归结果（全部在本会话亲自实跑确认）

### 1. 静态语法检查
- `npm run check`：**通过（退出码 0）**，全部 13 个 `dist/*.js` 模块通过 `node --check`。

### 2. 定点回归测试（`--test-concurrency=1`）
- `node --test --test-concurrency=1 tests/render3d.test.mjs tests/character-base.test.mjs`：**9/9 全部通过（0 失败，0 跳过，耗时 21.3s）**
  - `tests/character-base.test.mjs`（**6/6 通过**）：
    1. 描边 pass：屏幕恒定 `1.5px` 线宽、`outlinePx=0`/`line:0` 开关、浅色衣物防脏边 50% 混合、硬边箱体共点法线焊接平均、5 英雄五官 `line:0` 核验。
    2. 局部 team 染色：5 英雄 `('blue')` vs `('red')` 饰件色显著区分、本体 `aMat.y===0` 顶点 RGB 100% 比特一致、无参调用延迟至 `uTeamCol` 统一变量。
    3. 材质分型：7 材质枚举、高光与掠射边光层级（`metal > leather > cloth`、`metal > 2×skin`、`crystal > metal > skin` 高光锐度、`skin` 暖阴影、`fur` 高绒面边光）、5 英雄材质覆盖。
    4. 骨架与比例：`lathe/tube/extrude/bevel/buildHead` 原语有限值验证、16 段层次父子拓扑、头身比 `1:3.89–4.01`、腿占比 `36.2%–39.8%`、独立肩宽梯度、解剖与包围盒双口径世界高梯度（樊哙最高）。
    5. 姿态动画：距离驱动 2-bone IK 屈膝步态与支撑脚贴地误差 `< 0.015`、呼吸待机胸腔俯仰 `±1.4°`、`0.16s` 二次衰减受击闪白与 `0.25s` 冷却门控、`stunned` 下蹲 12% 屈膝与 `5.2 rad/s` 摇晃、`airborne` `-24°` 后仰与 `2.2m` 抛物线、`1.2s` 跪倒平躺三段死亡、smoothstep `Q.slerp` 混合、2 节阻尼披风链二级滞后与防前穿。
    6. WebGL2 实机冒烟：Chromium SwiftShader 下 `OUTLINE_VS/FS` 编译链接通过、5 英雄 16 关节 + 描边渲染零报错。
  - `tests/render3d.test.mjs`（**3/3 通过**）：`1/10` 相机占比、`2.4` 震屏衰减、30Hz→60Hz 位置插值与步态防闪烁保持通过。

### 3. 现有视觉回归与 4 档视口验证（`tests/visual.test.mjs`，零阈值/零基线改动）
- `node --test --test-concurrency=1 --test-name-pattern="visual regression:|selection layout:" tests/visual.test.mjs`：**2/2 全部通过（0 失败，耗时 151.8s）**
  - `title`：mean diff `0.057`，changed `0.00%`
  - `select`（近景 HeroStage 16 关节 + 立体五官 + 描边）：mean diff `2.625`，changed `2.28%`（阈值 `< 6` / `< 5%`）
  - `spawn`（3D 战场泉水）：mean diff `4.981`，changed `4.52%`（阈值 `< 6` / `< 5%`）
  - `river`（河道施法）：mean diff `4.534`，changed `4.10%`（阈值 `< 6` / `< 5%`）
  - `dead`（1.2s 跪倒平躺死亡阶段）：mean diff `1.882`，changed `1.37%`（阈值 `< 6` / `< 5%`）
  - 3D WebGL2 与 `?renderer=2d` Canvas2D 双渲染器均零页面错误。
  - `selection layout`（`960×540`、竖屏、矮横屏 4 档视口）：全部通过无裁切/重叠。

### 4. 10 英雄同屏 4 档视口帧耗与 drawCalls 实测（SwiftShader WebGL2）
将全部 10 名英雄（蓝 5 + 红 5）聚集至玩家视野内，对比描边开/关各跑 12 帧（零错误）：

| 视口 | 分辨率 | 描边开启中位 `frameMs` | 描边开启 `drawCalls` | 描边关闭中位 `frameMs` | 描边关闭 `drawCalls` | 视野单位数 | 报错 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 桌面标准 | `1280×720` | `1.30 ms` | `328` | `1.10 ms` | `174` | `15` | `0` |
| 半高清 | `960×540` | `1.30 ms` | `328` | `1.00 ms` | `174` | `15` | `0` |
| 移动竖屏 | `390×844` | `2.00 ms` | `320` | `1.20 ms` | `166` | `12` | `0` |
| 移动矮横屏 | `844×390` | `1.10 ms` | `329` | `1.40 ms` | `175` | `15` | `0` |

- 2 节阻尼披风链 60 帧纯 CPU 耗时 `< 1 ms`，无拖帧；10 英雄全屏描边增加约 `154` 次轻量同 VAO drawCall（复用矩阵），JS/GL 命令提交中位耗时增量仅 `0.2–0.8 ms`。

---

## 三、已知未验证 / 遗留项与风险

1. **全量 `npm test` 交由 GitHub Actions CI**：按简报要求本地只跑与本轮改动强相关的定点测试与视觉基线/4 档视口验证，未在本机低内存虚拟机上死等 `sim.test.mjs` / `ai-behavior.test.mjs` / `audio-music.test.mjs` 等全量套件（因本轮未触碰 `sim.js`/`audio.js`/`hud.js`/`vfx.js`）。
2. **`frameMs` 指标口径说明**：`Renderer3D.stats.frameMs` 统计的是主线程 `draw()` 内 JS + WebGL2 命令提交耗时，不包含 Chromium GPU 进程内 SwiftShader 异步软件光栅化时间；若低端真机/软件 GL 场景下 10 英雄同屏描边出现明显光栅化压力，可在后续通过低画质档关闭 `renderer.outlineEnabled = false` 兜底（开关接口已预留）。
3. **`spawn` 基线余量偏窄（`4.981 / 4.52%` vs 阈值 `6 / 5%`）**：本轮保持 5 英雄既有外观配色口径下刚好通过所有视觉基线且未动阈值；第 22 轮重塑樊哙（去角盔换黑漆大盾+汉剑）与王昭君（红氅白毛领）时将必然超出旧像素基线，届时须按评审流程同步更新 `tests/visual-baseline/*.png`。
4. **`airborne` 运行时触发源**：`render3d.js` 已完整支持 `e.airborneTimer > 0` 的后仰腾空姿态与 `2.2m` 抛物线抬升并在单元测试验证；当前 `dist/sim.js`（本轮禁区未改）对击飞技能仍写入 `stunTimer` 而非独立 `airborneTimer`，后续在允许改 `sim.js` 或 `vfx.js` 映射时接入即可自动生效。
5. **柔体物理留待第 24 轮评估**：按简报弹性策略，本轮落了 2 节角速度阻尼延迟跟随（`cape0 → cape1 → cape2`），Verlet 弹簧链 + 碰撞球留待第 24 轮视低端机性能裕度再定。

---

## 四、对第 22 轮的接口说明（新底座怎么用）

### 1. `HERO_BUILDERS(team)` 签名与返回值
```js
import { HERO_BUILDERS, HERO_SPECS, HERO_JOINTS, HERO_PARENTS, TEAM_MAIN, computeHeroWorldScale, lathe, tube, extrude, bevel, buildHead } from './models3d.js';
import { Geo, MAT } from './glkit.js';

const model = HERO_BUILDERS.tank('blue'); // team: 'blue' | 'red' | 'neutral' | undefined
// 返回结构:
// { rig: 'humanoid16', id, groups, pivots, parents, joints,
//   height, headHeight, legHeight, shoulderWidth, defScale, sizeMult,
//   worldScale, worldHeight, spec, team, teamColor, teamBaked, style }
```
- 传入 `team`（`'blue'` / `'red'`）时自动对 `aMat.y > 0` 顶点烘焙 `TEAM_MAIN[team]`（`#3f8fff` / `#ff493e`）并置 `teamBaked = true`；不传 `team` 时保留原色，由渲染期 `uTeamCol` + `uTeamMix = 1` 动态混合。

### 2. 16 段关节命名与父子层次（`HERO_JOINTS` / `HERO_PARENTS`）
- 躯干头颈：`hips`（根）→ `torso` → `head`
- 左上肢与左武器：`torso` → `armL` → `foreL` → `weaponL`
- 右上肢与右武器：`torso` → `armR` → `foreR` → `weaponR`
- 双腿：`hips` → `thighL` → `shinL`、`hips` → `thighR` → `shinR`
- 柔体披风/飘带链：`torso` → `cape0` → `cape1` → `cape2`（第 22–24 轮将武器写入 `weaponL/weaponR`、披风/长巾/绶带分 3 段写入 `cape0/1/2`，即可直接复用层次 FK、2-bone IK 与 2 节阻尼跟随）。

### 3. 材质分型与顶点通道（`Geo` + `MAT`）
- 材质枚举：`MAT = { cloth: 0, skin: 1, leather: 2, metal: 3, crystal: 4, fur: 5, rock: 6 }`。
- `Geo` 链式 API：`geo.style({ mat: MAT.metal, team: 0.9, line: 1, ao: 0.95 }).color('#d9a441')`（单项方法 `.mat()`、`.team()`、`.outline()`、`.ao()`；注意 `.line(x0,z0,x1,z1,w,y)` 仍保留给地面线段原语，描边开关请用 `.outline(0)` 或 `.style({ line: 0 })`）。
- 眼白/虹膜/瞳孔/高光/睫毛/眉/唇与弓弦/琴弦建议设 `line: 0` 关闭描边。

### 4. 姿态与动画接口（`dist/render3d.js`）
- `evaluateHeroPose(model, st)`：纯函数输出 16 关节欧拉角与 `hipsOffset` / `liftY` / `action`；支持 `HERO_GAIT[id]` 步态覆写与 `HERO_POSE_BLEND[id]` 混合时长覆写。
- 第 22 轮接入专属技能姿态（如樊哙举盾/冲锋、王昭君抱琴/轮指）时，在 `evaluateHeroPose` 按 `model.id` 与动作态叠加对应关节角即可，`GLBase._drawHero16` 自动完成四元数 smoothstep 混合、FK 与描边双 pass。

---

## 五、自测核对表

| 检查项 | 依据 | 实测结果 | 状态 |
| --- | --- | --- | --- |
| 1. `npm run check` | 简报 §四 | 13/13 `dist/*.js` 语法检查通过（exit 0） | **PASS** |
| 2. 描边 pass 回归 | 简报 §四.1 | `1.5px` 屏幕恒定、`line:0` 开关、50% 防脏边、焊接法线、WebGL2 编译链接通过 | **PASS** |
| 3. `team` 局部染色回归 | 简报 §四.2 | 5 英雄蓝红饰件色区分，本体 `aMat.y===0` 顶点 100% 不变 | **PASS** |
| 4. 材质分型回归 | 简报 §四.3 | 7 材质枚举、金属/皮/布/肤/毛/晶高光与边光层级断言全部通过 | **PASS** |
| 5. 骨架段数与比例回归 | 简报 §四.4 | 5 英雄均 16 段关节、头身比 `1:3.89–4.01`、樊哙世界高 `3.80`（包围盒 `3.90`）全场最高 | **PASS** |
| 6. 姿态与动画回归 | 简报 §四.5 | 2-bone IK 屈膝步态、呼吸待机、`0.16s` 二次衰减闪白、`stunned`/`airborne`/`1.2s` 跪倒平躺死亡、SLERP、2 节阻尼链全部通过 | **PASS** |
| 7. 视觉 4 档视口 / 3D+2D / 帧率 | 简报 §四.6 | `visual regression` 与 `selection layout` 2/2 通过（零阈值改动）；10 英雄 4 视口中位提交耗时 `1.1–2.0 ms`、0 报错 | **PASS** |
| 8. 禁区核查 | 简报 §七 | `git status` 仅改 `dist/glkit.js`、`dist/models3d.js`、`dist/render3d.js`、`tests/character-base.test.mjs`、`REPORT.md`、`HANDOVER.md`；未提交/未 push/未动 main/未动数值与视觉阈值 | **PASS** |
