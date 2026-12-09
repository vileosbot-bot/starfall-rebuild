# 星陨打磨第 24 轮报告：反馈 5 收口——程咬金精修 + 头像/2D/3D 三端同源与全量验收

- **轮次**：第 24 轮（新周期第 4 轮，反馈 5 人物精细程度收口轮；`request-id: starfall-polish-r24-chengyaojin-portraits-20261209-01`）
- **分支 / 基线**：`polish-r24`（基线 `main e088f45`，第 23 轮已合并）
- **状态**：已完成（全部改动、5 套回归、视觉基线更新前后复验、4 场景可读性抽帧与 10 英雄 4 视口帧耗探针均在本会话亲自实跑确认）
- **范围**：仅改 `dist/models3d.js`、`dist/render3d.js`、`dist/render.js`、`dist/portraits.js`、`dist/app.js`（仅头像接入处 11 行）、`tests/character-heroes24.test.mjs`、视觉基线 `tests/visual-baseline/*.png`、`REPORT.md`、`HANDOVER.md`；未改 `dist/sim.js`、`dist/vfx.js`、`tests/visual.test.mjs` 阈值，未改任何伤害/冷却/射程/半径/持续时间/命中判定与结算时序，未重做技能 VFX。

---

## 一、改动清单与原版出处

### 1. 程咬金（`fighter`，原版 `chijin`）精修
- **原版只读出处（本轮亲自核实，仅作只读分析，零原版资源入库）**：
  - 英雄元数据与外观口径：`Se.chijin`（`orig-ref/game-only.js @41348`，`look @43333`）
  - 色表 `ne`（`orig-ref/index.html @1143717`）：`red:#cc3a26`、`redDark:#8a2018`、`redLight:#e9613a`、`ironLight:#7c767a`、`ironDark:#2c2729`、`brass:#e2a13a`、`brassDark:#9a6722`、`steel:#c8ccd4`、`steelDark:#676b76`、`beard:#7a2e1c`、`beardHi:#a94a28`、`skin:#d99e72`、`robe:#9a6a3c`、`robeDark:#6c4628`、`leather:#3b2a25`、`leatherDark:#221816`、`shaft:#5a2c22`、`edge:#ffb057`
  - 骨架 `kU` 与武器尺度 `Co`（`orig-ref/index.html @1144017`）：`hipX:0.15, shoulderX:0.34, clavX:0.11`、`fw=1.24`、`Co={head:1.34, butt:-0.52}`（斧全长 `1.86`）
  - 建模 `SU`（`orig-ref/index.html @1144109`）、步态 `dw`（`@1155351`）、姿态 `TU`（`@1155517`）、动画 `AU`（`@1158767`）
- **体块与骨架（`dist/models3d.js` `HERO_SPECS.fighter`、`FIGHTER_AXE_SPEC`）**：
  - 对齐 `kU`：半肩宽 `0.34`、髋半宽 `0.15`、`jawTaper=1.10`、`height=2.01`、`headH=0.51`（头身比 **`1:3.941`**，腿占比 **`38.8%`**），`defScale=1.34`、`sizeMult=0.97` → 战场世界高 **`3.4435`**（严格保持全场第二高：樊哙 `3.7985` > 程咬金 `3.4435` > 王昭君 `3.27` ≈ 李广 `3.26` > 荆轲 `3.18`）；接地 `minY=0.0000`；主骨架顶点 `19,572` + 柔性链子网格 `1,908`（`plume0/1/2` 468+468+288 + `tassel0/1` 396+288）；阵营局部着色顶点 `588`；全部 6 材质齐全（`cloth/skin/leather/metal/crystal/fur`）。
- **配色与去错配（`FIGHTER_PALETTE`、`fighter(team)`）**：
  - **彻底去掉“黄金圣斗士”观感**：躯干主色由旧亮金 `#e0a63c` + 亮黄胸甲 `#f1c257` 改为**玄铁重甲 `#2c2729/#7c767a`**（`lathe` + 复用 `scallopArmor` 层叠铁甲）配**赭褐内袍 `#9a6a3c/#6c4628`**；亮黄铜 `#e2a13a/#9a6722` 严格限定在胸前两面立体圆护、兽面腰带扣、盔箍/顶饰、肩甲细边与斧头铜饰上（背部胸甲零亮金）。
  - 完整对齐色表 `ne`：朱红披风/红缨/战裙 `#cc3a26/#8a2018/#e9613a`、赤褐络腮短髯 `#7a2e1c/#a94a28`、深褐斧柄 `#5a2c22`、银钢宣花斧刃 `#c8ccd4/#676b76` + **炙橙亮刃边 `#ffb057`（`glow:0.14`, `MAT.crystal`, `line:0`）**；前后燕尾战裙衬边、上臂战带、披风下摆嵌 `team:1` 阵营色。
- **配饰（逐项对齐 `SU`）**：
  - ① **圆铁盔**：玄铁盔顶 + 黄铜额箍与正面圆泡 + **双侧立体铁护颊板** + **脑后铁护颈板** + 顶部 **3 节柔性红缨链（`extras.plume0/1/2`）**，彻底移除旧版两颗刚性红球。
  - ② **咧嘴露齿豪笑五官 + 9 簇赤褐络腮短髯与翘八字须**：`buildHead(..., { mouthW:1.75, smile:1.0, open:0.85, noseScale:1.28, browTilt:5° })` 露齿大笑，配合 9 簇沿下颌排布的赤褐短络腮胡与左右翘八字须（彻底移除旧 1 颗褐色椭球胡须）。
  - ③ **胸前两面立体黄铜圆护 + 多片战裙**：胸前左右两面凸起 `lathe` 护心镜与立体铜边环（非贴片）；腰部改由双侧双层玄铁札甲裙片（`scallopArmor` + 铜边）+ 前后燕尾朱红战裙（`ribbonStrip` + `team:1` 衬边）+ 右髋朱红腰结长带组成，取代旧 4 片硬纸板。
  - ④ **八卦宣花宽刃双斧（全长 `1.86`）**：双面宽刃倒角 `extrude` + 炙橙亮刃边 + 双面八卦黄铜圆泡与 6 卦铆钉 + 斧颈下方 **2 节柔性红斧缨（`extras.tassel0/1`）**。
- **姿态动画与技能感知（`dist/render3d.js` `applyFighterPose`、`solveLeftArmIK`、`_ingestHeroSkills`、`_drawHero16`）**：
  - 步态 `HERO_GAIT.fighter`（对齐 `dw`）：**扛斧于右肩奔跑**（右臂屈肘将宣花斧扛于右肩上方，斧刃随步微颠 `±2.5°`，左臂自然前摆；沉稳重步 `stride:2.75, bob:0.055, lean:14°, twist:12°`）。
  - 待机：**拄斧**（斧柄底端接近触地立于右前侧、双手经 `solveLeftArmIK` 搭握斧柄，严格保留 `2.1 rad/s` 胸/胯/头呼吸对称性并叠加周期微掂斧）。
  - 普攻连招：**双手握柄劈砍连招**（`atkA` 竖劈大抡劈、`atkB` 反手横劈、`atkX` 强化重劈），全程由 3D 双骨解析 IK `solveLeftArmIK` 将左手精准锁在斧柄副握点（实测误差 `0.04m`）。
  - 技能姿态：`s1`（`fighter_s1_slash` 蓄力宽斩）、`s2`（`fighter_s2_dash` 前倾猛扑劈砍）、`ult`（`fighter_ult_tick` / `spinAura` **双手平抡斧高速自旋**——双斧水平展开、双手紧握斧柄、全身以 `2.4 圈/秒`（前 `0.15s` 平滑加速）自旋 + 脊柱 `±4°` 摇摆，与既有 `VfxController` 旋风特效无缝衔接）。
  - 柔性链驱动：`_drawHero16` 随移动/转向/风场/自旋实时驱动 `plume0/1/2` 红缨链与 `tassel0/1` 斧缨链。
- **2D 降级同步（`dist/render.js`）**：同步玄铁重甲 `#2c2729/#7c767a`、胸前两面黄铜圆护、**红缨圆铁盔+护颊板**（彻底去掉光头扎髻）、咧嘴豪笑与赤褐络腮须、宣花斧炙橙刃边与红斧缨。

### 2. 头像与选人台三端同源收口
- **原版只读出处（本轮亲自核实）**：头像专属机位 `fB`（`orig-ref/index.html @1348101`）、选人 3D 展示台 `gB`（`@1352105`）、WebGL 离屏 3D 头像管线 `N8/xB`（`@1355722, 1357185`）。
- **首选路线完整落地（WebGL2 离屏 3D 头像 + `HeroStage` 5 英雄专属预览站姿与轮播动作）**：
  - `dist/render3d.js` 新增 `HERO_STAGE_PRESETS` 与 `HeroStage.getShowcaseState()`：5 英雄各自拥有能看清面部与标志配饰的专属预览朝向/站姿，以及 3 段轮播展示动作（樊哙举盾/劈砍/震盾、程咬金拄斧/竖劈/横劈/宽斩、王昭君抱琴/拨弦/送音/轮指、李广持弓/满弓/重射/仰射、荆轲低姿持匕/反手双斩/展督亢图卷）。
  - `dist/render3d.js` 新增 `HERO_PORTRAIT_CAMERA` 与 `renderHeroPortraits(heroIds, size)`：单次短生命周期 WebGL2 离屏 `PortraitStage` 渲染 5 英雄升级后的 3D 半身胸像（带屏幕恒定像素描边与专属背景径向光晕），缓存为 `192×192` 高清 PNG Data URL（实测每张 81–89KB）并立即调用 `WEBGL_lose_context` 释放上下文（零上下文泄漏）。
  - `dist/app.js`（仅头像接入处 11 行改动）：首次调用 `portrait()` 时在 WebGL2 可用且非 `?renderer=2d` 模式下按需生成并写入 5 英雄 3D 头像缓存，选人卡片、战斗底栏血条头像、队友条、击杀播报、计分板全部共享字节完全一致的 3D 同源头像；`?renderer=2d` 或无 WebGL2 自动降级 `dist/portraits.js`。
- **保底路线同步落地（`dist/portraits.js` 降级 SVG 全面同源重绘）**：
  - `PORTRAIT_CAST` 与 `bodyTank/Fighter/Mage/Marksman/Assassin` 全部对齐 5 英雄 3D `*_PALETTE` 与标志配饰，**彻底去除角盔/冰晶冠/紫兜帽/光头穿帮**：
    - 樊哙：无盔赤红抹额 + 戟张怒发 + 玄铁札甲 + 黑漆双弧大盾 + 汉剑；
    - 程咬金：红缨圆铁盔 + 护颊板 + 咧嘴露齿豪笑与赤褐短须 + 玄铁甲 + 双面黄铜圆护 + 八卦宣花斧炙橙刃边与红斧缨；
    - 王昭君：绛红斗篷 + 雪白毛领与雪白毛帽箍 + 眉心朱红花钿 + 赤金步摇垂珠 + 月白曲裾深衣 + 抱梨形四弦琵琶；
    - 李广：苍青汉戎服 + 漆黑汉武冠与双根虎斑鹖尾羽 + 鬓角微霜与短须 + 不对称左肩皮鳞轻甲 + 右腰白羽箭箙 + 黑漆反曲角弓骨梢红缠把与白玉扳指；
    - 荆轲：束发露面白布发带与碎发（无兜帽无面罩） + 近黑墨紫劲装 + 素白渐变蘸墨长巾 + 背后朱褐督亢图卷筒 + 右青钢寒刃主匕与左素钢副匕。

---

## 二、回归结果（全部在本会话亲自实跑确认）

### 1. 静态语法检查与角色回归测试
| 套件 | 命令 | 结果 | 耗时 | 要点 |
| --- | --- | --- | ---: | --- |
| 语法检查 | `npm run check` | **13/13 PASS** | <1s | 全 13 个 `dist/*.js` 语法通过 |
| 角色底座回归 | `node --test --test-concurrency=1 tests/character-base.test.mjs` | **6/6 PASS** | 36.1s | 描边、阵营通道、6 材质、体型梯度、姿态库、WebGL2 实渲染零退化 |
| r22 双星回归 | `node --test --test-concurrency=1 tests/character-heroes22.test.mjs` | **5/5 PASS** | 0.38s | 樊哙与王昭君零退化 |
| r23 双星回归 | `node --test --test-concurrency=1 tests/character-heroes23.test.mjs` | **5/5 PASS** | 0.31s | 荆轲与李广零退化 |
| r24 程咬金+三端同源 | `node --test --test-concurrency=1 tests/character-heroes24.test.mjs` | **5/5 PASS** | 48.8s | 程咬金几何去错配/原版骨架区间/双铜圆护/柔性红缨与斧缨/双手 IK 姿态/ult 自旋 + 3D/2D/SVG 与 WebGL2 离屏 3D 头像同源 + HeroStage 5 英雄轮播 + 战斗 10 英雄零报错 |

### 2. 视觉回归 4 档视口验证（`tests/visual.test.mjs`，零阈值改动，阈值 `mean<6` 且 `changed<5%`）
| 场景 | 更新前漂移（`mean / changed%`） | 基线字节变化（`e088f45 → 本轮`） | 更新后复验（`mean / changed%`） | 变化原因说明 |
| --- | ---: | ---: | ---: | --- |
| `title` | `0.015 / 0.00%` | `237,804 → 237,813 B` | `0.045 / 0.00%` | 标题页无英雄与头像，仅星空微相位编码差 |
| `select` | `4.075 / 3.73%` | `352,097 → 358,018 B` | `0 / 0.00%` | 5 英雄卡片升级为 WebGL2 离屏 3D 头像 + 程咬金重塑上台 |
| `spawn` | `1.247 / 1.23%` | `520,517 → 520,309 B` | `0 / 0.00%` | 程咬金 3D 重塑 + 底部血条/右上角队友 3D 头像 |
| `river` | `0.905 / 0.89%` | `641,271 → 640,940 B` | `0 / 0.00%` | 底部血条王昭君与右上角队友 3D 头像 |
| `dead` | `0.630 / 0.55%` | `502,875 → 502,112 B` | `0 / 0.00%` | 击杀横幅 3D 头像 + 程咬金倒地模型 |

- 完整三轮实跑结果（均零阈值改动）：
  - 更新前：`8/8 PASS`（720s）；
  - 基线重生成 `UPDATE_VISUAL=1`：`8/8 PASS`（697s）；
  - 更新后复验：`8/8 PASS`（727s）；4 档视口 `selection layout` / `title layout` / `kill banner` / `killfeed` / `announce` / `settings` 与 `?renderer=2d` Canvas2D 降级全通过。

### 3. 4 场景可读性与头像三端同源抽帧留证（`/tmp/r24-evidence/*.png`，本会话逐张人工读图核验）
| 场景 | 抽帧文件 | 实测指标与目视核验结论 |
| --- | --- | --- |
| 1. 战场默认俯视角 + 血条头像 | `/tmp/r24-evidence/scene1-default-hud.png`（520 KB） | 45.00° 俯视角、英雄占屏高 `0.100`；底部血条程咬金头像与右上角 4 队友头像全部为 `data:image/png` 3D 离屏头像，与选人界面字节完全一致；程咬金朱红披风+红缨铁盔与樊哙黑漆大盾、荆轲白蘸墨长巾一眼可分。 |
| 2. 团战 10 英雄同屏 | `/tmp/r24-evidence/scene2-teamfight-10heroes.png`（685 KB） | 5 蓝+5 红聚集于中路河道，`drawCalls=203`（零报错）；5 英雄体型梯度（樊哙最高最壮 > 程咬金 > 王昭君 ≈ 李广 > 荆轲）与各自标志剪影（红氅白毛领、黑漆双弧盾、双鹖尾角弓、白蘸墨长巾、红缨铁盔双斧）清晰不糊团。 |
| 3. 镜像对局队伍色识别 | `/tmp/r24-evidence/scene3-mirror-teamcolor.png`（710 KB） | 蓝红 5 组同英雄面对面同屏全部可见（10/10 英雄、`drawCalls=375`、零报错）；脚下蓝/红光环 + 血条 + 模型局部 `team:1` 阵营饰带（盾纹/战裙边/披风下摆/绶带/上臂战带）清晰区分敌我，同时保留各英雄本色辨识度。 |
| 4. 选人近景与选人头像 | `/tmp/r24-evidence/scene4-select.png`（358 KB） | 左侧 5 张英雄卡片均为 WebGL2 3D 同源 PNG 头像（81.8–88.8 KB/张，樊哙赤红抹额怒发、程咬金红缨铁盔豪笑赤褐髯、王昭君白毛帽箍花钿、李广漆黑武冠双鹖尾、荆轲束发露面）；中央 `HeroStage` 程咬金玄铁重甲+胸前两面立体黄铜圆护+红缨铁盔+宣花斧与左侧头像及局内血条 100% 为同一人。 |

### 4. 10 英雄同屏 4 档视口帧耗与 drawCalls 实测（SwiftShader WebGL2，复用 r23 §二.3 方法）
- 方法：`startFrozen` 推进到 12 秒（小兵已出兵）后将蓝 5 + 红 5 全部 10 名英雄聚集在玩家周围（`r ≤ 3.6m`，全员存活进入蓝方视野），先稳定 6 帧相机后固定场景，描边开/关各连续跑 14 帧取后 12 帧 `Renderer3D.stats.frameMs` 中位数 + `drawCalls`；**on/off 采样之间绝不调用 `advance()`**；每视口独立跑 2 轮。

| 视口 | 分辨率 | 描边开启中位 `frameMs`（轮 1 / 轮 2） | 描边开启 `drawCalls` | 描边关闭中位 `frameMs`（轮 1 / 轮 2） | 描边关闭 `drawCalls` | 视野单位数 | 报错 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 桌面标准 | `1280×720` | `1.20 / 1.60 ms` | `409` | `1.00 / 1.75 ms` | `237` | `24` | `0` |
| 半高清 | `960×540` | `1.90 / 1.60 ms` | `409` | `1.30 / 2.70 ms` | `237` | `24` | `0` |
| 移动竖屏 | `390×844` | `1.95 / 1.45 ms` | `371` | `3.05 / 0.85 ms` | `199` | `15` | `0` |
| 移动矮横屏 | `844×390` | `1.35 / 1.60 ms` | `410` | `1.85 / 1.15 ms` | `238` | `24` | `0` |

- **与 r21–r23 同口径对比说明**：
  - 描边开启中位提交耗时 **`1.20–1.95 ms`**，与 r23 典型值（`1.4–2.0 ms`）持平，程咬金新模型面数与柔性链未引起帧耗抬升，完全可接受；全部 8 轮 `0` 报错。
  - `drawCalls` 开启/关闭差值为 `+172`（`409` vs `237`），高于 r23 的 `+81`（`227` vs `146`），原因明确透明：① 本轮探针将全部 10 名英雄聚拢至玩家 `r ≤ 3.6m` 内确保 10 人全部通过视野判定并同屏渲染（视野单位 `24`，r23 为 `19` 约 5 英雄入镜），10 名英雄各约 17.2 个描边子网格即贡献约 `172` 次描边 drawCalls；② 程咬金新增 5 个柔性链子网格（`plume0/1/2` + `tassel0/1`），每名程咬金增加 `+5` 着色 + `+5` 描边 = `+10` drawCalls（镜像对局 `+20`）。

---

## 三、未做 / 风险

1. **全量 `npm test` 交由 GitHub Actions CI**：按简报要求本地跑齐与本轮相关的语法、4 套角色回归、视觉回归更新前/中/后三轮、4 场景可读性与 10 英雄帧耗探针，未在低内存虚拟机上跑 `sim.test.mjs`/`ai-behavior.test.mjs`/`audio-music.test.mjs` 等未触碰模块。
2. **SwiftShader 帧耗抖动与口径说明**：`Renderer3D.stats.frameMs` 仅统计主线程 `draw()` 内 JS 与 WebGL2 命令提交耗时，不含 GPU/SwiftShader 异步光栅化耗时；同视口两轮间存在 SwiftShader 虚拟机计时抖动（如移动竖屏描边关闭第 1 轮出现单次 `3.05 ms` 而第 2 轮 `0.85 ms`），真机帧率仍需实机验收；已有 `renderer.outlineEnabled = false` 开关可在低端设备一键降负载。
3. **头像离屏管线已落地，降级 SVG 亦已同步兜底**：在支持 WebGL2 且非 `?renderer=2d` 环境下使用 3D 离屏高清 PNG 头像；在 `?renderer=2d` 或 WebGL2 受限环境下无缝回退至已同源重绘的 `dist/portraits.js` SVG，两路均无旧版穿帮。
4. **选人界面与血条头像证据图位置**：4 张验证截帧位于 `/tmp/r24-evidence/`（未写入仓库免污染 `git status`），且更新后的 `tests/visual-baseline/select.png` 与 `tests/visual-baseline/spawn.png` 亦直接沉淀了选人界面与战斗血条 3D 头像终态画面。

---

## 四、对第 25 轮的接口说明

1. **本轮新增可复用原语与接口**：
   - `dist/models3d.js`：`FIGHTER_PALETTE`（对齐原版 `ne`）、`FIGHTER_AXE_SPEC`（宣花斧 `buttY/headY/tipY/gripLY/tasselY` 与头盔红缨枢轴 `plumePivot`）；5 英雄柔性链子网格约定（`model.extras` 在 `finalizeHero` 中统一支持 `applyTeamChannel` 并在 `GLBase._model` 自动编译为带描边的 `extraMeshes`）。
   - `dist/render3d.js`：`solveLeftArmIK(spec, targetInTorso, pole)`（与 r23 `solveRightArmIK` 对称的 3D 双骨解析左臂 IK）、`HERO_STAGE_PRESETS`（5 英雄展示台专属站姿与轮播动作配置）、`HeroStage.prototype.getShowcaseState(T)`、`HERO_PORTRAIT_CAMERA`（5 英雄 3D 离屏胸像机位配置）、`renderHeroPortraits(heroIds, size)` 与 `renderHeroPortrait(heroId, size)`（短生命周期离屏 WebGL2 渲染并释放上下文，带缓存）。
   - `dist/portraits.js`：`PORTRAIT_CAST`（与 5 英雄 3D `*_PALETTE` 对齐的降级色表）及全量重绘后的 `portraitSVG` / `portraitURL`（保留原有导出签名）。
2. **反馈 5 正式收口**：第 21–24 轮已完成共享 16 段骨架/描边/材质底座升级、5 名英雄（樊哙、王昭君、荆轲、李广、程咬金）全部 3D 精修与 2D 同步、以及选人台/选人卡片/血条头像三端同源收口；第 25 轮起可直接转向下一阶段打磨任务，无需再返工角色建模或三端头像一致性。

---

## 五、自测核对表

| # | 检查项 | 简报依据 | 实测结果 | 判定 |
| --- | --- | --- | --- | --- |
| 1 | 程咬金体块与骨架 | 简报 §二.1 | 世界高 `3.4435`（原版 `3.44`，严格第二高：樊哙 `3.7985` > 程咬金 `3.4435` > 王昭君 `3.27` ≈ 李广 `3.26` > 荆轲 `3.18`），半肩宽 `0.34`，髋半宽 `0.15`，头身比 `1:3.941`，腿占比 `38.8%`，接地 `minY=0.0000`，6 材质齐全 | **PASS** |
| 2 | 程咬金配色去错配与配饰 | 简报 §二.2–3 | 玄铁重甲 `#2c2729/#7c767a`（背部零亮金）+ 胸前两面立体黄铜圆护 `#e2a13a` + 护颊/护颈圆铁盔 + 3 节柔性红缨 `plume0/1/2`（零刚性红球）+ 咧嘴露齿豪笑（`mouthW:1.75, smile:1, open:0.85`）+ 9 簇赤褐短须与翘八字须 + 多片战裙 + 1.86m 宣花斧炙橙刃边 `#ffb057` 与 2 节柔性红斧缨 `tassel0/1` | **PASS** |
| 3 | 程咬金专属姿态与 2D 同步 | 简报 §二.4 | 扛斧于右肩奔跑、待机拄斧、双手握柄 `atkA/atkB/atkX` 连招（左手 IK 误差 `0.04m`）、`s1/s2` 前摇收势、`ult` 双手平抡斧 `2.4 rev/s` 高速自旋；`dist/render.js` 同步红缨铁盔、双铜圆护与红斧缨 | **PASS** |
| 4 | 头像与选人台三端同源收口 | 简报 §三 | 首选 WebGL2 离屏 3D 头像 `renderHeroPortraits` 接入选人卡片与血条/队友/击杀播报（字节一致）+ `HeroStage` 5 英雄专属预览站姿与轮播动作；保底 `dist/portraits.js` 5 英雄 SVG 全量重绘去角盔/冰晶冠/紫兜帽/光头穿帮 | **PASS** |
| 5 | 静态与角色回归 | 简报 §五.1–2 | `npm run check` 13/13、`character-base` 6/6、`heroes22` 5/5、`heroes23` 5/5、`heroes24` 5/5 全绿 | **PASS** |
| 6 | 视觉回归更新前后对比 | 简报 §五.3–4 | 零阈值改动；更新前 8/8（记录全套漂移）→ `UPDATE_VISUAL=1` 8/8 → 更新后复验 8/8（`select/spawn/river/dead` 全 `0/0.00%`，`title 0.045/0.00%`）；含 4 档视口与 `?renderer=2d` 降级 | **PASS** |
| 7 | 4 场景可读性与 10 英雄帧耗 | 简报 §四 | 4 场景抽帧人工读图与数值核验通过；4 档视口 2 轮复测（on/off 间无 `advance()`），描边开启中位 `1.20–1.95 ms`、`0` 报错，drawCalls 与抖动已如实披露 | **PASS** |
| 8 | 禁区核查 | 简报 §八 | `git status` 仅含 `dist/models3d.js`、`dist/render3d.js`、`dist/render.js`、`dist/portraits.js`、`dist/app.js`（仅头像接入处）、`tests/character-heroes24.test.mjs`、`tests/visual-baseline/*.png`、`REPORT.md`、`HANDOVER.md`；未改 `sim.js`/`vfx.js`/`visual.test.mjs`；未提交/未 push/未动 main/未公开部署/未引入原版美术资源 | **PASS** |

DONE — 第 24 轮全部开发、回归、基线更新复验、4 场景可读性抽帧与 10 英雄 4 视口性能探针已完成，REPORT.md 已写完终版。
