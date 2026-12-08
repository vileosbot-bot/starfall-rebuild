# 星陨打磨第 23 轮报告：反馈 5 人物精细程度——国风特色双星重塑（荆轲 + 李广）

- **轮次**：第 23 轮（新周期第 3 轮；`request-id: starfall-polish-r23-jingke-liguang-20261208-01`）
- **分支 / 基线**：`polish-r23`（基线 `main fe14e41`）
- **状态**：已完成（总管本地直跑收尾：反重力 Bot1 账号 04:02 起资格被锁，第 10 位工人启动 6 秒即死，见 `HANDOVER.md` 总管注；收尾的基线重生成、更新后复验、10 英雄帧耗、REPORT 补齐均由总管直接跑测试完成，未改源码）
- **范围**：仅改 `dist/models3d.js`、`dist/render3d.js`、`dist/render.js`、`tests/character-heroes23.test.mjs` 与视觉基线 `tests/visual-baseline/*.png`；不改 `dist/sim.js`、`dist/vfx.js`、`dist/portraits.js`、`tests/visual.test.mjs` 阈值。

---

## 一、改动清单与原版出处

### 1. 荆轲（`assassin`，原版 `yeque`）
- **原版出处**：元数据 `Se.yeque`（`game-only.js@47713, 49766` / `index.html@52704, 54757`）；色表 `me`（`index.html@1209216`）；骨架 `GU`（`index.html@1209588`）；建模 `VU`（`index.html@1209654`）；步态 `ww`（`index.html@1218100`）；姿态 `WU`（`index.html@1218192`）；动画 `jU`（`index.html@1220602`）。
- **体块与骨架（`dist/models3d.js` `HERO_SPECS.assassin`）**：对齐 `GU`——半肩宽 `0.275`、髋半宽 `0.11`、`jawTaper=0.98`、`height=1.94`、`headH=0.48`（头身比 **`1:4.042`**，腿占比 **`39.7%`**），`defScale=1.242` → 世界高 **`3.181`**（与原版 `3.18` 吻合），接地 `minY=0.0000`，主骨架顶点 `14,418` + 动态展卷子网格 `600`（`furlTop` + 5 排 `furlRow0..4` + `furlBot`），阵营局部着色顶点 `480`，全部 6 材质齐全（`cloth/skin/leather/metal/crystal/fur`）。
- **配色与去错配（`ASSASSIN_PALETTE`、`assassin(team)`）**：
  - 彻底移除西幻尖顶紫兜帽、黑色蒙面巾、刚性 6 面短双尾与对称发光荧光紫双匕（`#b48cff`）。
  - 完整对齐色表 `me`：近黑墨紫劲装 `#242030/#4a3f66/#18141f`、暗紫腰带 `#4a3a78/#2c2248`（带 `team:1`）、素白蘸墨长巾 `#ece8de→#1a1626`、深褐皮束腕/绑腿 `#3e2e26/#6a5040`（束腕带 `team:1`）、朱褐漆督亢图卷筒 `#5a2a1e/#34160f` + 青铜双盖 `#a8843c` + `team:1` 装饰环、古绢图卷 `#e8dfc6` 绘墨线 `#1a1626`、淬药青钢主匕 `#9fc2c8` + 寒白亮刃 `#d8f4f2`（`glow:0.25, MAT.crystal, line:0`）、素钢副匕 `#b8bcc4`。
  - 配饰：① 束发露面（冷峻狭目 `eyeH:0.034, slant:8°, browTilt:16°`、白布束顶发髻与双尾、4 缕额前碎发）；② 颈后不对称超长素白蘸墨长巾（主尾经 `cape0/1/2` 拖至 `z=-0.90` 带燕尾缺口 + 副尾 `z=-0.56`，强风阻尼链 `windBoost=1.55 / maxAngle≈80°`）；③ 背后 `-52°` 斜挎朱褐漆青铜盖督亢图卷筒 + 腰后 3 枚暗器飞刀；④ 不对称双匕（右手 `weaponR` 反握青钢淬药长主匕 `bladeLen=0.42` + 青铜环首，左手 `weaponL` 素钢短副匕 `bladeLen=0.28`）。
- **姿态动画与技能感知（`dist/render3d.js` `applyAssassinPose`、`_ingestHeroSkills`、`_drawHero16`）**：
  - 步态 `HERO_GAIT.assassin`：`stride:3.0, lean:24°`（全场最伏低）、`drop:0.12, lift:0.30`，左臂前摆 `±16°`、右持匕臂稳控 `∓5°`。
  - 待机：低重心半蹲（`hipsOffset.y = -0.10`、胯扭 `-20°`）+ `0.6×` 微呼吸。
  - 双段普攻连招：`atkA` 右手反手横削（`armR +10°→-74°, torsoY -14°→+30°`）与 `atkB` 左副匕反切（`armL +30°→-84°, weaponL -176°`），彻底取代旧单段 `stab`。
  - 技能姿态：`s1`（`assassin_s1_dash`）贴地疾刺、`s2`（`assassin_s2_dagger`）展臂甩掷三匕、`ult`（`assassin_ult_blink/strike`）弹出古绢墨绘督亢图卷轴（`furlScale` 显现、`furlUnroll` 于 `0.07..0.30` 渐进展开、`0.55..0.77` 收卷）+ 自身旋身 `-120°`。
- **2D 降级同步（`dist/render.js`）**：去掉旧浅灰紫 `#695177`、兜帽与面罩，改为束发白布髻 + 素白蘸墨长巾 + 背后朱褐督亢图卷筒 + 不对称青钢/素钢双匕。

### 2. 李广（`marksman`，原版 `fengling`）
- **原版出处**：元数据 `Se.fengling`（`game-only.js@45556, 47618` / `index.html@50547, 52609`）；色表 `jt`（`index.html@1161183`）；骨架 `RU`（`index.html@1161697`）；建模 `CU`（`index.html@1161820`）；步态 `mw`（`index.html@1173179`）；姿态 `LU`（`index.html@1173276`）；动画 `PU`（`index.html@1174718`）。
- **体块与骨架（`dist/models3d.js` `HERO_SPECS.marksman`）**：对齐“猿臂”高瘦骨架 `RU`——半肩宽 `0.31`、髋半宽 `0.125`、特长双臂 `elbowY=1.05 / wristY=0.76 / handY=0.67`（臂长 `0.70`，较标准 `+0.08`）、`height=1.985`、`headH=0.495`（头身比 **`1:4.010`**，腿占比 **`39.8%`**），`defScale=1.245` → 世界高 **`3.262`**（与原版 `3.26` 吻合），含双鹖尾 `bboxWH=3.584 < 樊哙 4.372`，接地 `minY=0.0000`，主骨架顶点 `18,552` + 动态角弓/弓弦/羽箭子网格 `1,314`（`bowUp/bowDn/bowStrUp/bowStrDn/arrow`），阵营局部着色顶点 `498`，全部 6 材质齐全。
- **配色与去错配（`MARKSMAN_PALETTE`、`marksman(team)`）**：
  - 彻底移除丸子头、单根纯白锥形短羽、亮金头箍、对称双圆肩甲、后背箭箙与 9 段木方块单弧静态弓。
  - 完整对齐色表 `jt`：苍青汉戎服 `#2f6f78/#1d4a52`、玄灰裤 `#2b3940`、米白绑腿/披风里衬 `#b9ae92/#e9e2cf`、熟皮轻甲 `#8a6238/#5a3e22` + 暗铁鳞片 `#59616b/#8f98a3`、黄铜饰件 `#c99a45`、霜鬓灰发 `#2a2a2e/#6a6a70`、漆黑武冠 `#1c1b20`、虎斑双鹖尾 `#a07242/#2a1c12`、黑漆角弓 `#3a2a22` + 象牙骨梢 `#e8dcc0` + 朱红丝缠把 `#b0342a`、白玉扳指 `#e6efe0`、白羽箭 `#f4f1e8`（袖箍/披风下摆/箭杆带 `team:1`）。
  - 配饰：① 鬓角微霜 + 短颌须与小八字胡；② 漆黑汉武冠 + 双铜铆钉 + 双根 `0.60` 长虎斑条纹鹖尾羽（含象牙骨羽轴与铜插筒）；③ 熟皮札甲胸甲 + 暗铁鳞片护心甲 + **不对称左肩熟皮铁鳞双层轻甲**（复用 `scallopArmor`）+ 轻皮毛领边（复用 `furRing`）+ 双分短披风（复用 `ribbonStrip`）；④ 左长护臂（`0.24`）配右短护腕（`0.10`）+ **右手拇指白玉扳指**（`MAT.crystal`）；⑤ **右腰后皮箭箙**（插 7 支白羽箭）+ 左腰环首刀；⑥ **黑漆反曲角弓**（朱红丝把挂 `weaponL`，可弯双曲弓臂 + 象牙骨梢 + 双段真弓弦 + 搭弦白羽箭挂 `extras`）。
- **姿态动画与技能感知（`dist/render3d.js` `applyMarksmanPose`、`solveRightArmIK`、`segmentMat`、`_ingestHeroSkills`、`_drawHero16`）**：
  - 步态 `HERO_GAIT.marksman`：`stride:2.8, lean:14°`，左持弓臂稳摆 `±6°`，右拉弦臂大摆 `∓34°`/屈肘 `∓14°`。
  - **真拉满弓系统**：侧身开弓（胯 `-48°`、头回望 `+44°`、左臂 `88°`）、拉弦 `bowDraw` 后撤 `0.54..0.62`、双弓臂真实弯曲 `±17.3°..±19.8°`、3D 2-bone 解析 IK（`solveRightArmIK`）驱动右手玉扳指精准扣弦（实测误差 `<0.08m`）、搭弦羽箭显现、撒放后弓弦阻尼回弹震颤 `sin(2.5πt)`（零动态 VBO 上传，由 `segmentMat` 仿射拉伸两段弦）。
  - 技能姿态：`s1`（`marksman_s1_arrow`）伏低（`-0.18`）重箭拉满 `0.62`（弓弯 `±19.8°`）+ 撒放后坐力（`weaponL -10°`）；`ult`（`marksman_ult_wave`）仰天 `armL 104° / head -24°` 齐射（拉满 `0.58`）；`s2`（`cast slot:1` / `marksman_s2_land`）整套 `360°` 空中团身后空翻（`rootFlipX 360*p` + `r=0.7` 翻跃弧，峰值 `1.55m`）。
- **2D 降级同步（`dist/render.js`）**：去掉旧草绿 `#587f53` 与单羽木弓，同步苍青戎服 `#2f6f78`、霜鬓胡须、双鹖尾黑漆汉武冠、不对称左肩甲、右腰白羽箭箙与黑漆反曲角弓。

---

## 二、回归结果（全部在本会话亲自实跑确认）

### 1. 静态语法检查与角色回归测试
- `npm run check`：**13/13 `dist/*.js` 语法检查通过**（exit 0）。
- `node --test --test-concurrency=1 tests/character-base.test.mjs`：**6/6 通过**（含 WebGL2 描边着色器编译与 5 英雄实渲染零报错）。
- `node --test --test-concurrency=1 tests/character-heroes22.test.mjs`：**5/5 通过**（樊哙与王昭君零退化）。
- `node --test --test-concurrency=1 tests/character-heroes23.test.mjs`：**5/5 通过**（荆轲/李广几何去错配、原版骨架区间、专属姿态/展卷/真拉满弓 IK 扣弦/360° 翻跃、3D/2D 同源性全绿）。

### 2. 视觉回归 4 档视口验证（`tests/visual.test.mjs`，零阈值改动，更新前后对比）
- 更新前漂移（第 9 位工人实测，记于 `HANDOVER.md` 19:03:45Z）：`title 0.011/0.00%`、`select 0/0.00%`、`spawn 0.4/0.35%`、`river 0/0.00%`、`dead 0.372/0.34%`；`selection layout` 4 档视口 PASS。
- 更新：`UPDATE_VISUAL=1 node --test --test-concurrency=1 tests/visual.test.mjs`，**8/8 通过**（703 秒），5 张基线全部重写；重生成后仅 `spawn.png` 与 `title.png` 与 `fe14e41` 基线字节不同，`select`/`river`/`dead` 重生成后与旧基线字节一致。
- 更新后复验（无 `UPDATE_VISUAL`，**8/8 通过**，708 秒）：`title 0.002/0.00%`、`select 0/0.00%`、`spawn 0.126/0.06%`、`river 0/0.00%`、`dead 0/0.00%`；`selection layout` 4 档视口 PASS。零阈值改动。
- 注：`spawn` 更新后复验仍有 `0.126/0.06%` 残余、`dead` 更新前单次测得 `0.372` 而重生成后复验为 `0`——同一代码、同一基线两次运行亦有此量级抖动，系场景内时变河道波光相位所致，非回归、不作为改动依据；阈值（`mean<6` 且 `changed<5%`）余量充足。

### 3. 10 英雄同屏 4 档视口帧耗与 drawCalls 实测（SwiftShader WebGL2，r21/r22 同口径，总管本地直跑）
- 方法：`startFrozen` 推进到 12 秒（小兵已出兵）后把蓝 5 + 红 5 全部 10 名英雄聚集至玩家视野内，等相机稳定后描边开/关各跑 14 帧，取后 12 帧 `Renderer3D.stats.frameMs` 中位数 + `drawCalls`；**on/off 采样之间不调用 `advance()`**（实测 `advance()` 会改场景并把 `outlineEnabled` 重置回 true，导致 v1 探针 on/off 读数相同、单位数漂移，该版数据作废）；每视口独立跑两轮。
- 第 1 轮 / 第 2 轮（中位 `frameMs` / `drawCalls` / 视野单位数，零页面/WebGL 报错）：

| 视口 | 分辨率 | 描边开启中位 `frameMs`（轮 1 / 轮 2） | 描边开启 `drawCalls` | 描边关闭中位 `frameMs`（轮 1 / 轮 2） | 描边关闭 `drawCalls` | 视野单位数 | 报错 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 桌面标准 | `1280×720` | `2.0 / 1.6 ms` | `227` | `1.8 / 2.0 ms` | `146` | `19` | `0` |
| 半高清 | `960×540` | `1.6 / 3.1 ms` | `227` | `1.8 / 1.7 ms` | `146` | `19` | `0` |
| 移动竖屏 | `390×844` | `3.5 / 1.4 ms` | `189` | `1.4 / 1.1 ms` | `108` | `10` | `0` |
| 移动矮横屏 | `844×390` | `1.5 / 1.6 ms` | `228` | `1.5 / 1.4 ms` | `147` | `19` | `0` |

- 结论：描边双 pass 正常工作（开启比关闭多约 80 次 drawCalls），`drawCalls` 两轮完全稳定；中位耗时典型值 `1.4–2.0 ms`，与 r21/r22 的 `1.1–2.0 ms` 量级一致；但同一视口两轮中位会在 `1.4–3.5 ms` 间跳动（峰值第 1 轮在竖屏、第 2 轮在半高清，随视口移动），系共享虚拟机上 SwiftShader 计时抖动，非视口回归、无新增报错。
- `?renderer=2d` 降级与 HeroStage 3D 近景：2D 降级已含在 `visual.test.mjs` 更新与复验两轮内（8/8 通过）；HeroStage 近景由 `character-heroes23.test.mjs` 5/5 实渲染覆盖（荆轲/李广零报错、零穿模）。

---

## 三、未做 / 风险
1. **全量 `npm test` 交由 GitHub Actions CI**：按简报要求本地只做与本轮改动强相关的语法、角色单元、视觉基线、4 档视口与帧率探针，未在低内存虚拟机上死等 `sim.test.mjs`/`ai-behavior.test.mjs`/`audio-music.test.mjs` 等未触碰模块的全量套件。
2. **程咬金与头像留待第 24 轮**：本轮严守范围，未改动程咬金（`fighter`）与 `dist/portraits.js`（头像仍为旧图，第 24 轮三端收口统一更新）。
3. **反重力账号资格被锁（本轮新卡点）**：04:02 起 Bot1 谷歌账号 `agy usage` 与 `agy --conversation` 均报 403 `PERMISSION_DENIED: Verify your account to continue.`（`retryable:false`），第 10 位工人启动 6 秒即死；本轮收尾改走总管本地直跑，未等反重力。后续反重力 UI 活须等卫勒在浏览器里验证一次 Bot1 谷歌账号后才能派；总管已于 04:06 向星陨旁聊报此卡点。详见 `HANDOVER.md` 总管注与 `hidden_files/r23-agy10.log`。
4. **帧耗中位值存在 SwiftShader 抖动**：同一视口两轮中位在 `1.4–3.5 ms` 间跳动，峰值随视口移动（见 §二.3）；低端真机帧率仍须卫勒实玩验收，不以 SwiftShader 单次读数为准。
5. **`Renderer3D.stats.frameMs` 口径**：与 r21/r22 一致，仅统计主线程 `draw()` 内 JS + WebGL2 命令提交耗时，不含 SwiftShader 异步光栅化时间；如低端设备需降负载，已有 `renderer.outlineEnabled = false` 开关兜底。
6. **视觉基线抖动**：同一代码、同一基线两次运行亦有 `0.1–0.4` mean 量级抖动（时变河道波光相位），更新后复验 `spawn 0.126/0.06%` 属此类抖动，非回归；阈值余量充足。

---

## 四、对第 24 轮的接口说明
1. **新增可复用程序化雕刻原语（`dist/models3d.js`）**：荆轲督亢图卷展卷系统（`furlTop` + 5 排 `furlRow0..4` + `furlBot`，`furlScale`/`furlUnroll`）、李广真拉满弓系统（3D 2-bone 解析 IK `solveRightArmIK`、`segmentMat` 双段弓弦仿射拉伸、零动态 VBO 上传）、不对称配饰原语（`scallopArmor` 双层轻甲、`furRing` 毛领边、`ribbonStrip` 双分短披风）；步态 `HERO_GAIT.assassin`（`stride:3.0, lean:24°`）与 `HERO_GAIT.marksman`（`stride:2.8, lean:14°`）。
2. **第 24 轮任务**：程咬金（`fighter`）重塑 + `dist/portraits.js` 三端收口（头像统一更新）；可复用本轮的 2D/3D 同源同步做法（`dist/render.js` 配色与武器同步）与 §二.3 的帧耗探针方法（`advance()` 不可在 on/off 采样之间调用，见 §二.3 方法注）。
3. **合并注意**：本地 main 已前进到 `dc58f3b`（PR #47 自动部署工作流已合并），本轮基线仍为 `fe14e41`——合并时由总管处理 rebase/合并，工人不要动。
4. **反重力前置条件**：第 24 轮 UI 活开工前须先确认 Bot1 账号验证已恢复（`agy usage` 能返回额度）；未恢复则改走 Codex 或总管本地直跑。

---

## 五、自测核对表
| # | 检查项 | 简报依据 | 结果 |
| --- | --- | --- | --- |
| 1. 荆轲/李广几何与原版骨架 | 简报 §二.1–2 | 荆轲世界高 `3.181`（原版 `3.18`）、李广 `3.262`（原版 `3.26`），头身比 `1:4.042`/`1:4.010`，接地 `minY=0.0000`，6 材质齐全 | **PASS** |
| 2. 配色去错配 | 简报 §二.1–2 | 荆轲去西幻紫兜帽/荧光紫双匕、李广去丸子头/亮金头箍/对称双圆肩甲，色表与原版 `me`/`jt` 对齐 | **PASS** |
| 3. 专属姿态与技能感知 | 简报 §二.1–2 / §三.2 | `character-heroes23.test.mjs` 5/5 通过：展卷、真拉满弓 IK 扣弦（误差 `<0.08m`）、360° 翻跃、双段普攻连招全绿 | **PASS** |
| 4. 静态检查与角色回归 | 简报 §三.1 | `npm run check` 13/13、`character-base` 6/6、`heroes22` 5/5、`heroes23` 5/5（总管独立重跑确认，非直接采信工人自报） | **PASS** |
| 5. 视觉基线与 4 档视口 | 简报 §三.3 | 更新前记录 `spawn 0.4/0.35%` 等全套数值；`UPDATE_VISUAL=1` 重生成 5 张基线（零阈值改动）；更新后 `visual regression` 全场景 `≤0.126/0.06%` + 4 档视口 `selection layout` 全通过 | **PASS** |
| 6. 10 英雄同屏帧率 | 简报 §三.4 | 4 视口描边开启中位提交耗时典型 `1.4–2.0 ms`（两轮复测，抖动峰值 `3.5 ms` 已披露）、`0` 报错，描边双 pass 正常（+约 80 drawCalls） | **PASS** |
| 7. 3D/2D 一致性抽查 | 简报 §三.5 | `dist/render.js` 同步配色与武器，`?renderer=2d` 随 `visual.test.mjs` 两轮 8/8 通过，HeroStage 近景由角色测试实渲染覆盖 | **PASS** |
| 8. 禁区核查 | 简报 §四 | `git status` 仅改 `dist/models3d.js`、`dist/render.js`、`dist/render3d.js`、`tests/character-heroes23.test.mjs`、`tests/visual-baseline/*.png`、`REPORT.md`、`HANDOVER.md`；未改 `sim.js`/`vfx.js`/`portraits.js`/`visual.test.mjs`；未提交/未 push/未动 main/未公开部署 | **PASS** |
