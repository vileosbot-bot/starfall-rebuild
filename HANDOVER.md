# 第 32 轮返工（续）交接 — 2026-12-10 21:22 UTC
状态：本地返工完成，request-id starfall-polish-r32-rework-20261211-03。
已完成 #19：保留开局主动移动采样严格等于 0；种子 302 通过。
已完成 #15：重跑主仓与分支，骚扰者 6 / 8，只有两名战士动作集合变化；现逐人验补兵与交战、风筝限远程。
已完成 #72：受阻闪现按原版语义选合法导航节点；第 26 帧落点 (−48.75,50)，水晶净距 .2531，12 帧横移 2.1781。开阔地实机同步验跳足 5。
本地终验：npm run check 通过；AI 单文件 20/20；分支 Chromium touch 连续三次各 3/3；主仓原 touch 2/2，均零跳过。
REPORT.md：“第 32 轮返工（续）”已完成，含原版出处、逐项根因、修法及本地对照数字。
进行中：无。下一步：总管接续提交至 PR #58，完整 CI 尚待验收。
DONE

## r65 HUD · starfall-polish-r65-hud-20261212-01
1. 已核对简报、基线 5d81b28 与本地购买路径。原版缺失，保留 U-16/U-17。下一步做纯函数。
2. 已完成 dist/hud.js 预览模型，下一步接入 HUD 和商店。
3. 已接通气泡与商店渲染，下一步处理窄屏样式。
4. 完成样式与窄屏静态核对，下一步补指定测试并运行检查。
5. r65 GAP-295/296/297 本地完成。npm run check 通过，node --test tests/shop-quick-progress.test.mjs 6/6 通过，无跳过。文件及窄屏核对详见 REPORT.md 末尾。待 CI 全量与视觉验收，待原版核实 U-16/U-17。未提交、未推送。
## r66-hud2 · starfall-polish-r66-hud2-20261212-01

已读完整简报，确认 GAP-298 至 301、七个白名单文件及本地验证范围。正在核对原版与本地入口。

GAP-298 已接入对局内设置。重看开启并同步引导开关，重置步骤和移动起点，重复点击重新计时 1.6 秒。局外仍用开关控制下一局。

GAP-299 已接入设置打开、切换与恢复默认。U-18 假设：本地未找到 orig-ref 或原版 autoBuyNote，关闭自动出装且局内有空位、金币足够购买未持有的推荐装备时显示 is-warn，已有鞋时排除鞋类。设置暂停期间金币不变。

GAP-300 已完成。U-19 按开局至首波出兵（约 10 秒）或胜负确定处理，独立于引导开关。提示条区分触屏和键鼠，手动关闭当局不再显示，下局重置退出计时。

GAP-301 已完成。U-20 仅右键或触屏点地且 move 返回成功时生成，按世界坐标逐帧投影，双环各 0.5 秒、错开 0.1 秒，600 毫秒清理。保留 sim.js 原有 ring。另为提示条退出使用独立动画名以确保重播。

已新增 tests/tips-ripple-settings.test.mjs，覆盖出装边界、提示条结构、波纹样式和冻结对局交互，待跑指定验证。

首次验证 npm run check 通过，指定单文件 3 通过、0 失败、1 跳过（Playwright 未找到）。复核浏览器用例与样式。

复核后补充无需浏览器的重看源码契约检查，覆盖重置起点、开关、重复点击计时与 1.6 秒文案恢复。

### r66-hud2 已完成

GAP-298 至 301 已落地。修改 dist/app.js、dist/hud.js、dist/hud.css、dist/index.html，新增 tests/tips-ripple-settings.test.mjs，更新 REPORT.md 和 HANDOVER.md。未操作 Git。
终验 npm run check 通过。指定单文件 4 通过、0 失败、1 跳过，缺 Playwright。U-18 至 U-20 取值说明见 REPORT.md。待总管合并 r65 同文件改动并由 CI 验收全量、交互和视觉效果。
DONE

# r64 逻辑路交接 · 基线锚点不符，已停手
请求 starfall-polish-r64-logic-20261212-01。HEAD 与本地 main 均为 5d81b28651302e7b7df4c81da971bdce5353221d。
当前已有五英雄 poke 分支、施法后余量判断和逃生间隔记录。简报所述三个起点均不匹配，按指示仅更新 REPORT.md 和 HANDOVER.md。未改实现、未新增测试、未运行检查或测试。
下一步请总管核对基线或修订差量范围。射程过滤、分级蓝耗、逃生间隔及边界测试待核，详见 REPORT.md 的 r64 节。

## r64 逻辑路 v2 · starfall-polish-r64-logic-20261212-02

1. 核对基线。_cast 按等级扣蓝，poke 仍按一级估算。逃生四处固定写入 .22 秒。旧测直接用三个参数调用 _escapeSkill，保留默认 normal 兼容，未发现断言冲突。
2. 按 x0 @1803470、Uk @1809537 对齐 poke 余量计算，使用 manaCosts[h.skillLevels[slot] - 1]。保留 .35 和王昭君二技能 .5 的含等号边界，距离和控制条件未改。
3. 按 wn @1803380 对齐逃生间隔。实际调用点 _thinkHero 传入 BOT[difficulty] 对应的 profile，四条成功路径均按 profile.comboGap 写入。李广防御翻滚 .5 秒逻辑未改。
4. 新增 tests/ai-poke-tactics.test.mjs。王昭君两个六级技能均验证差 1 蓝拒绝、恰好达标施放并核对扣蓝。通过 _thinkHero 验证四档难度逃生成功后的时间戳。旧测未改。
5. npm run check 通过。
6. node --test tests/ai-poke-tactics.test.mjs tests/ai-hero-tactics.test.mjs tests/ai-skill-tactics.test.mjs 共 34 项通过（新增 6 项），失败 0，跳过 0。全量留 CI。未操作 Git。

DONE

## r67 逻辑路 · starfall-polish-r67-logic-20261212-01（简报基线 bf34d36）

1. 仓库未见 tracks/gap-analysis/REGISTER.md，按简报 dodge @1840363 核对。_pending 的直线 skill_hit 均按目标排队，有 targetId、sourceId、at、line.x1/y1/x2/y2/width，结算半径为 width/2。缺无锁定弹体任务、实时位置、发射时间和速度，at 是单目标命中时刻。不能拿表现层 beam 或假定速度填补。四档 BOT.dodge 最高 .85，按要求保留参数，.9 门禁只用测试配置触达。
2. GAP-208 部分完成。抽出共用意愿缓存，_projectileDodge 用实际 line 结构及显式速度、已飞秒数参数计算前方投影、横向余量、反应和时间窗、垂直向量 1.6×1.5。当前队列没有可提供这两个参数的无锁定任务，未接入实战扫描，未改 _cast 或添加虚构任务字段。
3. GAP-209 完成。持续区域标为 circle，at 随 next 更新，无剩余波次时忽略。按实际移速检查步行窗口，超时且 dodge≥.9、剩余>.1 秒并愿意时复用逃生位移段，排除非位移技能。预演实际落点，避开敌方伤害区和塔，坦克冲锋可能被敌方英雄拦截时保守跳过。
4. GAP-210 完成。保留区域与吐息权重、.3 泉水偏置和前方安全检查，清空路径后按方向逐帧 _directMove。下一次思考、停止或改发路径时清除方向。
5. 新增 tests/ai-dodge.test.mjs，修正测试场景的敌方可见性后 5 例通过。npm run check 通过。首次三文件联跑中 ai-behavior 的实战采样出现红方坦克缺 trade、wrongTeamOrder=1。两处均非与原版躲避语义直接冲突的断言，未改旧测，继续检查躲避分支。
6. 回查实战采样。进入反应窗口后按危险源缓存意愿，先判断下一波是否要紧急位移，未位移时若仍能走出后续波次则继续走。新增 .899 用例据此核对步行且不消耗技能。方向移动的安全预判改为实际移速×思考间隔，去掉旧定点的固定 3 单位前瞻，单跑 lane positions settle 通过。
7. 最终 npm run check 通过。node --test tests/ai-dodge.test.mjs tests/ai-behavior.test.mjs tests/ai-aim-kite.test.mjs 三文件全绿，失败 0，跳过 0。旧测、技能、_cast、GAP-326 未改，未操作 Git，全量留 CI。GAP-208 仍需上游提供无锁定弹体飞行数据，当前仅验证计算和锁定过滤。
## r68 HUD · starfall-polish-r68-hud-20261212-01 · 基线 bf34d36（简报）
1. 已核对 index.html、hud.js、app.js 和 sim.js。按钮按 data-skill 取槽位。World.command 与 _cast 均拒绝眩晕施法，_disarmUntil 只限制普攻，旋转无独立施法门禁，施法中和翻滚中可排队。死亡沿用 dead，暂停和结算沿用全局处理。未发现旧测冲突。
2. GAP-162 已为三个技能在圆形图标内添加 6/6/3 个等级点，按 skillLevels 更新 is-lit。绝对定位，不占布局空间。
3. GAP-163 已按 mp < manaCosts[rank-1] 切换蓝灰底、蓝边和低饱和图标，同步 aria-disabled。未学技能跳过判定。
4. GAP-164 已学技能在 stunTimer > 0 时显示红色斜杠并同步 aria-disabled。冷却数字和等级点位于斜杠上层，解控自动清除。
5. 新增 tests/hud-skill-state.test.mjs，读取真实 HTML 并在最小 DOM 替身上运行 updateHUD 技能段，覆盖点亮与重置、蓝量边界、眩晕和状态叠加。旧测未改。
6. npm run check 通过。
7. node --test tests/hud-skill-state.test.mjs tests/hud.test.mjs 两个文件均通过，失败 0，跳过 0。全量留 CI，未做浏览器视觉验证。未改 GAP-161、sim.js 或旧测，未操作 Git。
## r69 音频 · starfall-polish-r69-audio-20261212-01
1. 已读 play、_tone、_noise 和 world.effects 调用点。现有音频没有分音效 range 表，沿用原门限 18 作为默认听距，允许显式指定 range。cast 的 fx.range 是技能施法距离，不作为音效听距。
2. dist/audio.js 导出 locate，静音判定早于冷却和 duck。每次定位播放的合成音、敌方变体和噪声共用增益、远距低通和可降级声像链。无位置播放沿用原总线。
3. dist/app.js 仅调整 world.effects 声音调用。即时音效用事件坐标，延迟命中优先使用落点并在播放时读取同一玩家位置，移除 <18 二值判断。
4. 新增 tests/audio-spatial.test.mjs，覆盖三项公式、静音与冷却、节点连线、声像降级及无位置直通。旧测未改。
5. npm run check 通过。
6. node --test tests/audio-spatial.test.mjs tests/audio-music.test.mjs tests/audio-variant.test.mjs 三个文件均通过，失败 0，跳过 0。全量留 CI。未操作 Git。
## r70 镜头与小地图 · starfall-polish-r70-camera-20261212-01

1. 核对两套震动实现和小地图比例。既有浏览器测试要求 3D 地面投影达到与 2D 相同的最低位移，固定焦点后需核验该断言。
2. GAP-357 两端先按当前 trauma² 写入 offset，再以每秒 2.4 衰减。新增同相位首帧 .12²、耗尽当帧保留和下一帧清零断言。
3. GAP-358 读回 _updateCamera，局部 X/Y 位移仅加入 eye，lookAt 固定为 [tx, 1.2, tz]，沿用原 roll 和矩阵更新。
4. GAP-363 坐标映射、点击反解、绘制及信号连线距离共用 bound + 3 半宽，保留丛林原世界尺寸。新增两种尺寸的中心、边界、内部点和边距往返测试。
5. npm run check 通过。
6. node --test tests/camera-shake.test.mjs tests/minimap-markers.test.mjs 两文件通过。继续核实浏览器用例执行情况。
7. 同两文件逐项复核为 16 通过、0 失败、2 跳过。Chromium 启动报 sandbox_host_linux.cc shutdown Operation not permitted。
8. GAP-358 唯一旧断言调整为 camera-shake.test.mjs 的事件投影下限。原 3D 要求死亡首帧地面位移 >0.05px、其余 >0.25px，依赖焦点随 eye 平移，与固定焦点直接冲突。改验 eye 位移等于全额平移量，保留 <20px 上限、回位和 2D 原断言。用现有 Renderer3D 原型和真实投影矩阵新增 eye 位移与焦点居中验证。
9. 最终 npm run check 和指定 node --test tests/camera-shake.test.mjs tests/minimap-markers.test.mjs 通过。同两文件加 --test-isolation=none 逐项确认 17 通过、0 失败、2 浏览器用例因上述沙盒限制跳过。新增三项均通过。浏览器与全量留 CI，未操作 Git。

DONE

## r70 镜头返工 1 · starfall-polish-r70-camera-20261212-01

1. 修前指定命令本机约 1.1 秒退出 0。逐项复核前五项均同步通过，第六项是 hitShakes 浏览器测试。Chromium 在本机因 sandbox_host_linux.cc shutdown EPERM 启动失败，两项浏览器测试按原 harness 跳过，未复现验收端挂起。
2. 仅改 tests/camera-shake.test.mjs。两项浏览器测试保留事件首帧 draw 和所有断言，衰减循环按相同 dt 调用真实 _stepShake，回位测量前刷新 3D 矩阵，减少软件 WebGL 重绘。统一启动与清理，服务启动失败也会关闭浏览器，浏览器关闭报错也会清理服务。GAP-357 两端首帧全额及耗尽下一帧清零覆盖未动。
3. npm run check 通过。timeout 60 node --test tests/camera-shake.test.mjs tests/minimap-markers.test.mjs 修后两次退出 0，耗时约 0.70 和 0.68 秒。相同两文件用 --test-isolation=none 核实 17 通过、0 失败、0 取消、2 项 Chromium 启动受限跳过。未新增跳过条件。验收端超时根因和浏览器实际耗时仍待可启动 Chromium 的 CI 核实。未动 dist 或 Git。

DONE

## r70 镜头返工 2 · starfall-polish-r70-camera-20261212-01

1. 核对 PR #96 的 GAP-363 失败用例。原角点预期 0 和 200，越界点击预期夹到 ±57.5。两处均与现有可点击半宽 bound + 3 冲突。
2. 仅更新 tests/hud.test.mjs:82 用例。检查四角距画布边缘 3 个地图单位及反解往返，越界点击预期同步为 ±60.5。蓝方基地和其他用例断言未动。
3. timeout 60 node --test tests/hud.test.mjs tests/minimap-markers.test.mjs 退出 0，两文件均通过，0 失败、0 跳过，耗时 19.81 秒。镜头浏览器用例留 CI。未操作 Git。

DONE

## r72 镜头路二 · starfall-polish-r72-camera2-20261212-01

1. GAP-359 已沿用 bound + 3 映射，取消四角钳制，由画布裁切。闭合后先填充白色 .07，再描边白色 .85，线宽 max(1, 1.1 × markerScale(size))。新增越界斜四边形和三档尺寸绘制断言，待统一运行。
2. GAP-360 已给 Renderer 增加 viewCorners，按左上、右上、右下、左下调用 screenToWorld，移除共享小地图的 .72 矩形估算。新增带震动及偏心原点的 2D 路径测试。
3. GAP-361 代码读回验证。draw 跟随 world.player，恢复回调重建并预热后取 fxWorld?.player，调用 resetCamera 同步位置、清 manualTime、插值缓存及震动并更新矩阵。暂无焦点时保留下一帧首次定位。现有预热测试只检查源码顺序，未找到可直接触发真实 WebGL 恢复的单测入口，未硬编断言。
4. npm run check、node --test tests/minimap-markers.test.mjs、node --test tests/render-attach-prewarm.test.mjs 均退出 0。未修改旧断言，未动 app.js 或 Git。小地图层不再钳制，3D screenToWorld 自身的 bound + 20 限制按范围保留。全量测试留 CI。

DONE

## r71 逻辑路 · starfall-polish-r71-logic-20261212-01

1. 按开工工作区核对实现和旧测，指定单文件 tests/movement-align.test.mjs。遵照简报不操作 Git，未独立核对 origin/main。
2. GAP-354 完成。_directMove 超过死区后按输入角转向，moving 仍依实际位移判断。唯一直接冲突的旧断言为 tests/movement-align.test.mjs 原第 38 行，完全受阻向右输入的朝向预期由 1.23 改为 0，同步更新用例标题。GAP-259 路径实现和断言保留。
3. GAP-355 完成。闪现成功后恢复原始瞄准角，保留 GAP-100 落点搜索和通用 _dash。新增向左瞄准、实际落点侧移的回归用例。
4. GAP-356 完成。英雄 _fountainUntil 初值为 0，己方泉水内每次更新设为当前时间加 0.3 秒，离开后按时间戳自然过期。未改回血回蓝公式。未发现提示或教程读取该标记的入口，HUD 快购独立按距离判定，本轮只落标记。测试覆盖刷新、敌方泉水不刷新及过期。
5. npm run check 通过。node --test tests/movement-align.test.mjs 共 9 项通过，0 失败、0 跳过。全量留 CI。仅修改 dist/sim.js、上述测试和两份记录，未操作 Git。

DONE

## r73 GAP-362 小地图窥视 · starfall-polish-r73-peek-20261212-01

1. grep 核对 dist/app.js，以下为修改前全部六处 follow() 及处理理由。
   - 304 右键或触屏移动，移除。移动指令不应改变镜头。
   - 341 跟随按钮，保留。用户明确请求回跟随。
   - 342 摇杆非零向量，移除。另一只手可同时移动英雄。
   - 346 endPan，保留回跟随，去掉 260 ms 门槛。短按与长按都应在所属指针结束时退出。
   - 1122 WASD 和方向键，移除。键盘移动与窥视独立。
   - 1130 C 键，保留。显式回跟随快捷键。
2. 只读核对两个渲染器，panTo 均设 manualTime 为 3.5，逐帧减 dt，follow 清零。选用 Infinity 保持静止长按，退出时由 follow 清零。未发现与本轮语义冲突的旧断言。指定单文件为 node --test tests/minimap-peek.test.mjs。
3. 已修改 dist/app.js。移动三路只处理移动，按钮、C 键和所属指针三种结束事件共用 followHero，清除指针归属及手动计时。主动跟随后旧指针继续滑动不会重新进入窥视。
4. 新增 tests/minimap-peek.test.mjs。在 Node VM 中加载 app.js 输入处理片段，模拟 DOM 事件，调用实际摇杆、地图坐标转换和 2D 镜头方法。覆盖移动、指针归属、三种结束、显式回跟随。静止长按以 manualTime 超过默认 3.5 秒验证，未做浏览器实时时长测量。
5. npm run check 退出 0。单文件初跑因测试截取 keydown 时匹配到音频解锁注册，重复加载 minimap 声明，5 项均在初始化失败。将定位限定到战斗按键处理函数。
6. 修正新测试的片段定位后，node --test tests/minimap-peek.test.mjs 退出 0，5 通过、0 失败、0 跳过。npm run check 已通过。未修改旧测试、小地图绘制或渲染器，未操作 Git。全量留 CI。

DONE

## r71 逻辑路 · starfall-polish-r71-logic-20261212-01

1. 按开工工作区核对实现和旧测，指定单文件 tests/movement-align.test.mjs。遵照简报不操作 Git，未独立核对 origin/main。
2. GAP-354 完成。_directMove 超过死区后按输入角转向，moving 仍依实际位移判断。唯一直接冲突的旧断言为 tests/movement-align.test.mjs 原第 38 行，完全受阻向右输入的朝向预期由 1.23 改为 0，同步更新用例标题。GAP-259 路径实现和断言保留。
3. GAP-355 完成。闪现成功后恢复原始瞄准角，保留 GAP-100 落点搜索和通用 _dash。新增向左瞄准、实际落点侧移的回归用例。
4. GAP-356 完成。英雄 _fountainUntil 初值为 0，己方泉水内每次更新设为当前时间加 0.3 秒，离开后按时间戳自然过期。未改回血回蓝公式。未发现提示或教程读取该标记的入口，HUD 快购独立按距离判定，本轮只落标记。测试覆盖刷新、敌方泉水不刷新及过期。
5. npm run check 通过。node --test tests/movement-align.test.mjs 共 9 项通过，0 失败、0 跳过。全量留 CI。仅修改 dist/sim.js、上述测试和两份记录，未操作 Git。

DONE

## r74 音频 · starfall-polish-r74-audio-20261212-01

1. 核对链路。app.js 实际先 play 再队列 duck，重复自动化仍存在。GAP-144 相关结算分两路，队列跳过胜负，但 play 对 ann_* 和结果页 victory/defeat 仍压低音乐。普攻指令仅给反馈，sim._basicAttack 同时写入带 sourceId 的 basic 待结算项与不带 owner 的 projectile，HUD 原先统一播放 attack。选定 tests/audio-music.test.mjs 为本轮唯一测试文件。
2. GAP-365 已移除 play 内所有 ann_* 和胜负结算 duck。保留 app 队列 .5 × occupySec，kill、tower、fx_tank_ult_land 仍为 .65 × .24 秒。更新 audio-music 的 major SFX 旧断言（ann_first_blood .65、victory/defeat .6 与本轮直接冲突），检查队列单次下降恢复及胜负两路零自动化。
3. GAP-364 接入。正常帧与调试 advance 每步后按 sim 的追加顺序倒配新 projectile 和 _pending.basic，并校验到达时间。只对 mage 按实体对象和模拟时间计数，首发 0，间隔 ≤3 秒递增，超时或倒退归零。复用 attack 的空间链与 pluck，跳过通用冷却和音高抖动，屏蔽重复指令音与 HUD 重放。依赖当前 sim 成对追加顺序。未找到原版 Ey 表，无专用 launch 入口，暂取本地王昭君已有音高循环，未复刻原表与音色，未新增模拟事件。
4. tests/audio-music.test.mjs 扩展完成，覆盖单层 duck、同 owner 连击与 3 秒边界、独立计数、超时和倒退重置、乐句回绕，以及真实 World 同步生成王昭君和射手弹道时的逐发拨弦与去重。
5. 本地 Node v24.22.3，npm run check 通过，node --test tests/audio-music.test.mjs 9/9 通过，0 失败、0 跳过。全量留 CI，未操作 Git。

DONE

## r75 HUD · starfall-polish-r75-hud-20261212-01

1. 已核对 dist/sim.js 属性赋值和恢复逻辑，回蓝为 manaRegen，暴击为 critChance，穿透为比例。暂停和结算弹窗在 #battle 外。指定单文件 node --test tests/hud-stats-lock.test.mjs。基线按简报 5440b3f，未操作 Git。
2. GAP-366 完成。statsTooltip 从实时英雄属性生成 15 行文本，注明冷却缩减上限 40% 和吸血只对普攻生效。HUD 仅在内容变化时更新 .hc-stats 原生 title。
3. GAP-367 完成。#battle 统一切换 is-locked / is-over，锁定时屏蔽战场与 HUD 指针，清空持续输入并取消技能拖动。阵亡保留 P 键商店与弹窗交易。终局技能、摇杆、商店入口、快购、状态卡与增益栏在 0.5 秒内淡出。未修改结算调度。
4. 新增 tests/hud-stats-lock.test.mjs，覆盖真实英雄字段、百分比与注释、锁定和恢复、双方胜利、CSS 与弹窗作用域。未修改旧断言。
5. npm run check 通过。node --test tests/hud-stats-lock.test.mjs 共 4 项通过，0 失败、0 跳过。全量与浏览器视觉验证留 CI。终局截图可能因预期淡出出现差异，未在本机重拍基线。仅修改 dist/hud.js、dist/app.js、dist/hud.css、上述测试和两份记录。

DONE

## r74 返工 · PR #100 CI logic

1. 更新 tests/feedback-align.test.mjs 的 GAP-277/279 旧断言，保留 ann_* 零抖动、敌方变体白名单和 .84 倍音高检查。新增断言验证仅带非 null 索引的 attack 使用 strumNote 乐句，pitch 固定为 1，其余仍调用 resolvePitch。未改 dist/audio.js，未操作 Git。
2. 默认 Node 18 下 GAP-277/279 已通过，audio-music 既有用例因 import.meta.dirname 不可用失败。切回本轮使用的 Node v24.22.3，npm run check 通过，node --test tests/feedback-align.test.mjs tests/audio-music.test.mjs 共 16 项通过，0 失败、0 跳过。

DONE

## r75 返工 · PR #101 CI logic

本地复现两项 peek 测试因缺少 battleState 报错。选择在 tests/minimap-peek.test.mjs 的 VM harness 中补充 battleState stub，按 hudState 的返回结构提供 { isOver: false, inputBlocked: false }，并将玩家设为存活。保留全部 peek 断言，未改 dist/app.js，未操作 Git。

npm run check 通过。node --test tests/minimap-peek.test.mjs tests/hud-stats-lock.test.mjs 共 9 项通过，0 失败、0 跳过。

DONE

## r75 返工 2 · PR #101 CI browser

已缩小 HUD 锁定范围，保留暂停和终局横幅命中，分离阵亡指令限制与全局锁定清理。本地未找到原版源码，阵亡按当前 hudState 限制战斗指令并保留摇杆触点。保留 minimap-peek 返工，未操作 Git。npm run check 通过，指定两份测试 10/10 通过。camera-shake、multi-touch、胜负横幅及浏览器全量由 CI 验证。

DONE

## r76 界面二路 · starfall-polish-r76-hud2-20261212-01

1. 已核对工作区。sim.js 提供五种英雄 role，portraits.js 的 iconSVG 已含对应图标，style.css 定义 --u。指定扩展 tests/scoreboard-death-feed.test.mjs。简报基线 origin/main 5440b3f，按要求未用 Git 核验。本地单页文件未找到 sb-rolei 和松开 Tab 文案，按简报描述适配。
2. GAP-368 完成。实时战况复用 fmt(world.time)，结算不显示 sb-head。竖屏显示职业图标、缩短表头、隐藏提示、装备独占第二行。矮横屏 ≤470px 行高设为 31u，压缩头像、装备与标题。
3. GAP-369 完成。副文根据 sim.js 中断逻辑选用「移动或受到伤害会中断」。沿用五秒计时，--p 驱动青色渐变条，is-on 入场 0.2 秒，减少动态效果模式关闭动画。宽度取 200px 和 250u 较大值。
4. GAP-372 完成。横屏 ≤920px 隐藏蓝红队名、补刀及操作键小字，≤700px 进一步隐藏剑图标和兵线倒计时，比分牌留下击杀与时钟，右上统计和操作分行。
5. 扩展 tests/scoreboard-death-feed.test.mjs，新增 3 项结构与样式检查，旧断言未改。npm run check 通过，node --test tests/scoreboard-death-feed.test.mjs 14/14 通过，0 失败、0 跳过。全量留 CI。战况表头、竖屏战况及结算表格、矮横屏行高、回城条和窄横屏比分区域可能导致预期视觉基线漂移，本地未做截图验证或重拍。未操作 Git。

DONE

## r79 环境 · starfall-polish-r79-env-20261212-01
1. grep 核对完成。草叶已有 aCol.a = 2 + 高度权重和单轴正弦摆动，树与岩石共用分块。画质 high/medium/low。指定单文件测试为 node --test tests/env-fx.test.mjs。

2. GAP-374 已接入场景顶点程序。保留本地主摆的速度 1.8、空间系数 .5/.4 和振幅 .08。简报未提供各层精确常数，flutter 与 cross 振幅按本地尺度取 .018 和 .035，CPU 参考函数与 GLSL 共享参数。树按种植面相对高度烘焙，低档关闭风摆。

3. GAP-375 已接入。900×900 平面每轴 48 段，放在 y=-6，地表绘制后复用噪声纹理。高、中档双层漂移和最大 .16 云影，低档单层无云影。五色按本地场景选取，含太阳暖边。

4. tests/env-fx.test.mjs 新增 4 项，旧断言未改。npm run check 通过，node --test tests/env-fx.test.mjs 19/19 通过，0 失败、0 跳过。全量留 CI。本地未做 WebGL 实机编译或截图验证，植被姿态、地面明暗与地图边缘云海可能引起视觉基线漂移，未重拍基线。未操作 Git。

DONE

## r79 环境返工 · PR #109 · starfall-polish-r79-env-20261212-02

已复现并修复地表 uniform 旧断言遗漏 GAP-375 云影参数 uCloudShadow 的问题。原有契约保留，渲染实现未改。npm run check 通过，map-terrain 6/6、env-fx 19/19 通过，均无跳过。详情见 REPORT.md 末尾。未操作 Git，待提交后由 CI 全量验证。

## r82 地图 · starfall-polish-r82-map-20261212-01
## r83 逻辑路 · starfall-polish-r83-logic-20261212-01

1. 已用 grep 核实荆轲 ID 为 assassin，打野与史诗攻击各有一处蓝量门槛。_lastCombat 同时控制治疗与不死之心，支援将独立计时。原版依据简报。
2. GAP-227/228 已接入普通营地和史诗攻击，蓝量比例 ≥25% 可施法。普攻仍选低血量目标，荆轲 s2 指向最近活怪，s1 沿用清线的最密直线选点，至少命中一个目标，距离含 0.8 和 6，检查地形及建筑。通用 _aiSkills 未改。
3. GAP-217 支援读取 _lastSupportCombat，严格小于 5 秒。英雄互伤记双方，塔或水晶命中英雄只记受害方。保留 _lastCombat 的广义伤害口径，避免刷野清兵时提前触发 healReady（>3 秒）或不死之心（≥5 秒）。支援锁定时长仍为 2.5 秒。
4. 新增 tests/ai-jungle-support.test.mjs。首轮 npm run check 通过，单文件 13/14，发现未学习 s2 时仍会调用 _cast，被拒绝后才尝试 s1。
5. 已在荆轲打野决策中先检查 s2 等级与冷却。复验 npm run check 通过，node --test tests/ai-jungle-support.test.mjs 14/14 通过，0 失败、0 跳过。旧断言未改，全量留 CI。未操作 Git。

DONE

## r83 逻辑返工 · PR #106 · starfall-polish-r83-logic-20261212-02

本地完成。未改 dist/sim.js。tests/ai-behavior.test.mjs 仅将风筝采样延至五分钟，并要求覆盖史诗候选回退。scripts/audit-ai-match.mjs 单独核对两次合法回退，错令仍须为零。tests/hud.test.mjs 仅将挂机下限调至九分钟。对照数据见 REPORT.md 末尾。

Node 24.22.3 下 npm run check 及三个单文件均通过（33 + 15 + 14），无跳过。系统默认 Node 18 不支持 HUD 测试使用的 import.meta.dirname。未操作 Git，待接续提交及全量 CI。
## r77 界面三路 · starfall-polish-r77-hud3-20261212-01

1. grep 核对发现小地图下已有 #shop-bag，与 #gold-chip 共用 openShop。沿用该入口和 SVG。hud.js 的 buildSteps、shopOffer 与 sim.js 的 _autoPurchase 对应，含鞋类折抵和满栏升级。原版不在本地，无法核实阈值，按简报采用 ≥50 绿、30–49 琥珀、<30 红。指定单文件 tests/hud-fps-shopbar.test.mjs。
2. GAP-370 已接入每秒帧率采样。宽横屏保留右下角，≤700px 横屏和竖屏随小地图工具栏排在商店下方。竖屏按指引箭头或新手引导可见判断，移至小地图右侧。
3. GAP-371 将 #shop-bag 改成金色圆钮，保留钱袋 SVG、P 键和原点击接线，余额继续显示在右上角。手动模式下一件可负担时外圈 1.4s 呼吸，自动模式用 shopOffer.ratio 驱动 --p，无下一件清空环。商店打开时高亮。
4. 新增 tests/hud-fps-shopbar.test.mjs，覆盖 FPS 阈值与布局规则、圆钮结构与点击、手动和自动切换、开关商店、满栏升级鞋、比例封顶及无推荐复位。旧断言未改。
5. npm run check 通过。node --test tests/hud-fps-shopbar.test.mjs 4/4 通过，0 失败、0 跳过。全量和浏览器布局留 CI。小地图下圆钮、进度环及开启帧率后的颜色和位置可能造成预期视觉基线漂移，本地未重拍。未操作 Git。

DONE

## r77 返工 · PR #107 · starfall-polish-r77-hud3-20261212-02

GAP-368 误取新增的 FPS 竖屏媒体块，已在 tests/scoreboard-death-feed.test.mjs 按 .scoreboard-modal 定位战况表。断言与实现未改。npm run check 通过，战况测试 14/14、FPS 与商店测试 4/4 通过，零跳过。详见 REPORT.md 末尾。待总管提交推送并复验 CI。
## r80 CI 提速 · starfall-polish-r80-ci-20261212-01

1. 已审查 ci.yml、deploy.yml 和测试目录。简报基线 a28d769，未操作 Git。共 72 个测试文件，12 个引用 browser-harness.mjs，原 browser 清单仅 7 个。另有 4 个 skill-vfx 文件及 tips-ripple-settings 在缺浏览器时会跳过相关用例。保留 Full test suite 名称、main 成功后按 head_sha 自动部署和原手动入口，deploy.yml 无需修改。
2. 工作流按事件隔离。同一 PR 的新提交按 PR ref 取消旧运行，避免不同 fork 同名分支互相取消。main push 和手动运行使用独立 run_id，避免共用组时待运行任务被替换，每个 main 提交都能全量验证。
3. 新增 tests/ci-shard.sh，由同一个循环将每个 tests/*.test.mjs 分到唯一一片。60 个逻辑文件按 C 排序轮流分两片，各 30 个，保留 Node 默认并发。browser 分三片，visual 独占（8 处 launch、多视口和像素基线），vfx 集中 4 个技能特效文件（含 2D/3D 循环），game 跑其余 7 个含浏览器调用的文件。每片独立安装 Chromium、检查 WebGL2 和字体，片内并发 1。保留原 harness、基线及断言。矩阵关闭 fail-fast，日志、摘要按片标识，空片失败，bash 管道保留失败状态。
4. PR 不裁剪。grep 找到 49 个测试文件提及 sim.js，sim.test.mjs 还动态加载浏览器工具，serveDist 提供完整应用，页面间接加载的资源无法靠文件名或直接 import 可靠映射。PR 与 main 均全量，先用取消旧 PR 和并行分片提速。后续可用 CI 的 TAP 时长重平衡，若要裁剪先在全量运行中旁路记录候选集，核对漏测。
5. npm run check 通过，覆盖 package.json 所列 14 个 dist 脚本。
6. PyYAML safe_load 解析 ci.yml 和 deploy.yml 通过。按简报未在本地执行分片或全量测试，GitHub Actions 表达式、浏览器结果及耗时待 CI 验证。

**预期收益与风险**

- 共 6 个 ubuntu-latest 作业（含 check）。有足够并发时，浏览器等待约为三片中最长的安装加测试时间。举例，若原 8 分钟含 2 分钟准备，最长片测试耗时 3–4 分钟，则预计约 5–6 分钟，未计排队。这是情景估算，尚无分片实测。视觉整文件可能主导耗时，继续加片无法缩短该文件，反而增加安装和排队开销。
- 浏览器环境从 1 套增至 3 套，累计 runner 分钟可能上升。新增进入浏览器环境的 5 个文件可能暴露之前跳过的失败。首轮 CI 核对各片文件清单、TAP 的 skipped、用时与排队时间。后续新增间接调用浏览器的测试需同步检查脚本分类。
- 若仓库保护规则要求原 logic 和 browser 检查名，需同步配置 logic-1、logic-2、browser (visual)、browser (game)、browser (vfx)，保留 check。本地无法核实远端规则。自动部署仍以整个 Full test suite 成功为条件。

**回退**

取消策略可单独移除 ci.yml 顶层 concurrency。分片可独立恢复为两个单作业，移除矩阵并恢复固定日志名，将当前 12 个浏览器文件合并串行执行，剩余文件用默认并发，移除分片脚本并同步恢复检查名。直接恢复简报基线的 7 文件清单会重新引入 5 个文件的跳过风险。部署工作流无需回退。

DONE

## r80 CI 返工 · starfall-polish-r80-ci-20261212-02

PR #103 的 browser (vfx) 第 12 项已本地复现并修复。tests/skill-vfx-fanwang.test.mjs 在冻结的王昭君三连发后补足 0.35 秒模拟时间，再绘制并检查三层被动。保留全部断言、双后端和原分片，未改游戏实现。证据见 REPORT.md 末尾。

npm run check 通过。Node 24 + 本地 Chromium 串行跑完 vfx，16/16 通过，0 跳过。浏览器依赖装在仓库外。未操作 Git，待提交后由 PR #103 CI 全量复验。
## r81 · GAP-294 · starfall-polish-r81-result-20261212-01

1. 已用 grep 核实 World._damage。每名英雄从零累计 heroDamage、damageTaken、structureDamage，直接使用返回口径 hpDamage（减免、扣盾后实际扣血，排除过量）。承伤含所有来源，建筑含塔和水晶。未改伤害计算。
2. showResult 直接展开击杀 VS、时长、双方推塔数和十人表，复用六格装备渲染。三列各按全场十人同项峰值归一，全零列为空条。推塔伤害含水晶，推塔数只计已毁敌塔。U-14 评分公式未摘录，无原版依据，省略评分列。
3. 仅调整结算样式。窄屏行内分层、保留三项标签，内容区纵向滚动，底部按钮常驻。预期结算摘要、表格、页脚及窄屏布局视觉基线漂移，本机未重拍。
4. 新增 tests/result.test.mjs，覆盖实际扣血、免疫与过量、承伤来源、建筑保护、十人行、装备槽位、摘要、胜负及三列归一。npm run check 通过，node --test tests/result.test.mjs 通过 5/5，0 失败、0 跳过。旧断言未改，全量留 CI，未操作 Git。
## r78 GAP-373 状态特效（starfall-polish-r78-fx-20261212-01）
1. grep 核实 dist/sim.js。无定身字段，root 仅预留。接入 stunTimer、slowTimer / _shieldSlowUntil（_spinUntil 免减速）、hasteTimer / 射手满层被动、recallTimer（5 秒）、_restore.ticksLeft、_towerFocus、_untargetableUntil、_unstoppableUntil 共八种。多塔标记取未过期最高层，不跨塔累加。

2. dist/vfx.js 已接入 STATUS_VFX 和控制器逐帧同步。按单位及状态复用实例，状态结束、死亡、离场和世界重置时移除，不创建延迟任务。

3. dist/render3d.js 在可见单位阴影绘制旁接入独立方法，复用插值坐标与现有图集，绘制绕头星、冰裂双贴花、加速拖线、收缩符文与光柱、恢复星光、塔层数、不可选中旋纹和霸体盾纹。

4. 新增 tests/status-vfx.test.mjs，覆盖注册项、字段、刷新复用、取消重入、死亡离场、换世界、到期边界、多塔层数和回城绘制。npm run check 通过，node --test tests/status-vfx.test.mjs 5/5 通过，0 失败、0 跳过。旧断言未改。状态生效时单位周围和头顶截图可能有预期漂移，未在本机重拍或做浏览器验证，全量留 CI。未操作 Git。

DONE

## r79 合并返工 · starfall-polish-r79-env-20261212-02

1. 已执行 git fetch origin 和 git merge origin/main（4c8e008），确认四处文件冲突。交接和报告保留双方记录。dist/render.js 由 Git 自动带入，与 main 一致，无手工改动。
2. grep 核对风动、云影和地形入口。合并 glkit.js 的云层着色器与营地生成函数，保留 r82 遮罩说明。render3d.js 同时导入 campTerrain、VERTEX_STRIDE 和 CLOUD_FS。
3. npm run check 通过，暂存区相对 main 的差异仅涉及简报允许的六个文件。
4. 分别运行 node --test tests/env-fx.test.mjs（19/19）和 node --test tests/map-terrain.test.mjs（10/10），均无失败或跳过。保留合并后的云影 uniform 断言与全部地图用例。
5. 已在 REPORT.md 记录冲突处理与视觉漂移，随合并提交推送至 origin/polish-r79-env。全量验证交 CI，未重拍基线。
## r84 返工 02
- 已同步 origin/main，唯一冲突 REPORT.md 保留双方。
- grep 核实 Geo.tri、M.trs、MAP.lanes、河宽和裁剪逻辑。WebGL 实测接线前 89,049 面，已拍两张 before。
- 已加入固定机位 Cycles 批渲染、清单导出和 bake 前九处实例，启动实机复核。
- 八张预览与两份清单已核对。两机位接线后均为 89,775，截图已保存。打包成功，grep 核对 17 处 $$。hud.css:802 既有括号警告留界面路处理。
- npm run check 通过，npm run check:blender 5/5。BLENDER_BIN 重建成功，JS 与两清单 SHA-256 一致。预览 PNG 含日期与耗时元数据，重建文件哈希不同，未做逐像素一致性断言。
- REPORT 已逐项勾选并写 DONE。简报无两件对应的原版字符偏移，按场景位置与本地字段注明出处。全量留 PR CI。

## r79 返工 2 · b88fce1
- 已解 render3d.js 导入冲突，保留 CLOUD_FS、风动和地形。在 bake 前放置 3 组石阶和 6 段河岸。npm run check 通过。
- 单文件验证通过，env-fx 19/19、map-terrain 10/10、blender-assets 5/5。
- 旧基线复现 spawn 6.285 / 2.01%。同场景替换为 b88fce1 的 glkit 和 render3d 对照，主线对旧图 2.455，合并版对旧图 6.274，两版直接比较 7.065，面数均为 89775，页面无报错。确认 r79 云影和风动造成预期漂移。
- 首轮更新在 spawn 写入后中断，已暂存 spawn（6.277 / 2.01%），恢复 title 和 select，重跑视觉回归用例。
- 重拍完成，spawn 两轮均差 0.001。river 和 dead 对旧图均差 8.022、6.190，含河岸、地表和植被变化。仅暂存三张战场图。
- UPDATE_VISUAL=1 定向视觉回归用例通过，包含 WebGL2、HUD、阵亡和 Canvas2D 回退。
- 关闭更新后视觉回归通过，均差 title 0.001、select 2.416、spawn 0.001、river 1.878、dead 0。合并待总管提交，未推送。
