# 星陨打磨记录

| 轮次范围 | 记录 |
|---|---|
| r27–r107 | [历史正文](docs/archive/REPORT-r27-r107.md)，保留原顺序与缺号 |
| r116、r124 | 下方分别记录显示接线与合批返工 |
| r144 | [交接正文](HANDOVER.md) · [该轮固定版本](https://github.com/vileosbot-bot/starfall-rebuild/blob/d750cb27dccdc97932f397d825ceb729664b474a/HANDOVER.md#L1-L27)，河道回归与验收 |

## r116 app 接线（starfall-polish-r116-app-wiring-20261213）

已接手 polish-r115-display-tier，按简报限定在 app 层和定点测试。

### 依据与接口核对

沙盒未找到原版 `orig-ref/index.html`。按本报告 r115「原版核对」的 UTF-8 字节偏移引用该文件：`xb` 712154/712449/712750，`resize` 717659，`bI` 710585/711243，地面 DETAIL 1072567/1074297。输入以 r116 简报任务②（r114 余项）及 `dist/controls.js` 的 minimapMoveCommand 为准。FPS 以 r116 任务③、r109 同级工作区 REPORT「只读接线机制」及本地 app.js 的 fpsClass 为准，未推断原版偏移。

### 显示与 FPS

构造时传 groundDetail、msaaSamples 和兼容用的 antialias，?aa=0 显式请求 0。战场 resize 重新解析主画布 DPR，覆盖层继续用原参数，缓存本档绘制选项。进场、切档、缩放及每秒 FPS 更新时调用可选 setPostOptions({quality,fps})。实时与定步绘制均透传档位和 FPS，不回写设置，不改帧率计算。

### 小地图

鼠标右键在窥视所有权判断前发移动指令，保留弹窗、输入阻塞和成功反馈判断。中键忽略，触控笔含侧键进入窥视，按下及拖动分别用 CSS 宽、高归一化，空尺寸不产生目标。更新旧测试对持有期间右键的预期，验证所有权保持。minimap-peek 单文件 9/9 通过。

### 验证

`npm run check` 通过。`node --test tests/app-display.test.mjs` 3/3 通过，覆盖构造、切档、原生 DPR、覆盖层、禁用采样和可选 FPS 接口。

另逐文件执行 node --test，tests/display.test.mjs 5/5、tests/hud-fps-shopbar.test.mjs 4/4、tests/controls-align.test.mjs 7/7。合计五个文件 28/28 通过。未运行全量、visual、character 套件，未操作 Git。

### 渲染器缺口

本基线 Renderer3D 构造只消费 antialias，WebGL 上下文创建后切档无法靠该布尔值切换实际采样。仍需渲染器实现多重采样目标及解析，绘制和预热消费 groundDetail，GROUND_FS 补第 2 级。当前基线没有 setPostOptions。另核对同级 r109 的 dist/render3d.js，setPostOptions 仅接收 shadows、bloom、autoFpsTier，其绘制路径可直接读取 quality 和 fps，因此同时传入 draw。该路径使用即时 FPS，合入 r109 后会绕过其 DOM 采样滞回。本轮未改 render3d.js、glkit.js，未验证 GPU 效果。

### DONE

r116 三项 app 接线及定点验证完成。落盘 dist/app.js、tests/app-display.test.mjs、tests/minimap-peek.test.mjs、HANDOVER.md 和 REPORT.md。

## r124 合批 0002 返工（starfall-polish-r124-batchfix-20261213）

基线按简报为 9382a1d，针对 CI 49020109983。
- r124 续接 00:04:14 已通读简报和交接，沿用 AI 修复及离线路由方案，检查 spawn 进度。
- AI 单文件复查通过，已留存各基线 SHA-256。沿用 tests/.r124/probe.mjs，排查 Chromium 建页停滞。
- 复核 ai-dodge 5/5、dash-timing 12/12 和 npm run check 通过。默认 Chromium 本地 shutdown 被拒，沙箱外审批请求失败，继续在沙箱内离线验证。
- 已核对旧图和 r89、r97 简报。旧图英雄脚点约 y=290，r89 预期 y=335。单进程离线浏览器已能建页，正排查帧回调。
- 沙箱内单进程、软件合成已建立 WebGL2，首次截图超时，延长探针等待。控制台有 uniform3fv invalid size 警告，待核图。
- 临时副本复核旧断言 4/5，仅 dodge 0.9 失败。r103 后施放时 t=1.25 距离 0.7071，推进两个 0.05 秒完整帧到 t=1.35 距离 3.7071，超过原安全线 3.43，早于首跳 t=1.40。保留组合技计时与原阈值。
- 普通截图接口在简单页面也超时，切换本机 Chromium HeadlessExperimental.beginFrame 驱动帧并获取 PNG，保持 960×540 和原冻结场景。
- 已看新旧实拍。旧图对当前 mean 40.817、bad 0.3843。出生台、金环、蓝水晶、英雄清晰，中央无遮挡无黑屏。构图变化符合 r89，半透明 HUD、小药丸和右下双弧符合 r101/r105。仅授权 spawn 写入。
- UPDATE_VISUAL=1 仅写 spawn.png，与核图像素差为零。后续同场景断言暴露 r101 小地图金边 alpha 0.72，核 CSS 和实拍同步修正闪现边框及 r105 外弧位置。
- 关闭 UPDATE_VISUAL 独立重跑 spawn 段（含 HUD 和小地图像素）通过，mean 0、bad 0。另四图 SHA-256 不变。npm run check、visual 语法及 ai-dodge、dash-timing、hud-skill-arc、hud-autobuy-ui 单文件均通过。

### r124 结论与验收范围

- 逻辑故障为旧测试假定施放即位移。沿用接手时的 tests/ai-dodge.test.mjs 修复，保持 0.899 和 0.9 的决策分界。未改 dist。
- 两个视觉任务共用 tests/visual-baseline/spawn.png。r89 把横屏 FOV 从 40° 调到 32°，距离固定为 27.5，lead 为 -2.87。实测俯角 46°，主角占高 12.419%，脚点 (480,335.28)。地砖、金环与水晶随镜头整体放大移位。r97 接入的场景面数为 81732，与预期一致，冻结出生点无手动平移。主要差异来自构图，另有模型与 HUD 局部变化。石色 44.91%、金色 3.84%、蓝色 5.84%、暗像素 1.68%。
- tests/visual.test.mjs 仅调整出生点 HUD 断言。保留金色 RGB，精确校验小地图和闪现边框 alpha 0.72、0.82。闪现、疗伤、回城实测圆心依次为 (800.2,449.8)、(821.8,413.8)、(854.9,387.9)，按外弧向右上排列检查。未放宽图差阈值。
- 本机使用临时离线路由读取 dist，以原 startFrozen 参数运行出生点段，等待稳定后暂停重复绘制并用 Chromium 逐帧截图。截图时开场短公告已淡出。页面错误列表为空，调试时有 WebGL uniform3fv 警告，未确定与本次漂移有关。已清理本轮 tests/.r124 临时探针与缓存。未跑全量、character 或其他视觉场景，未操作 Git。标准浏览器环境留 CI 复核。

DONE

## r165 操控细节第二批（2026-12-13）

请求 `starfall-polish-r165-controls-detail2-20261213`，基线 `polish-r132-controls`。已读取交接末尾并核对当前 worktree 的键鼠与触屏实现。
- 基线复核：本轮输入源码与本地 r132 工作区一致。对照本地 r122 实现和报告确认，r132 基线尚未包含触点起摇、渐进死区、12 CSS px 触屏技能阈值、1.2 倍取消圈及技能指针仲裁。
- 原版已从本地只读 `orig-ref/index.html` 复核。字节偏移从 0 开始，A$ 中 T/E @1652640/@1652905、C @1653416、rt @1654106、st @1655149、O4 @1650760，以及键盘与全局清理 @1657810–1661400。原版使用独占瞄准所有权，Esc、右键和失焦清理，触屏摇杆默认径向死区为 14%。

### 实现

- `dist/controls.js` 让键盘与技能按钮共享瞄准占用规则。已有手势拦下另一来源的技能输入，键盘仍可按 r132 用新的 Q/E/R 替换旧键，左键仍可提前确认一次。鼠标移动及普通战场点击不会改写触屏拖拽预览。技能起手结束已有 HUD 普攻长按，键盘 Space/J 仍可走 r132 的普攻路径。冲突通过 HUD 状态提示显示，单条最多保留 2.2 秒，重复键事件不会堆叠提示。
- Esc、右键、失焦、隐藏及开启战况或商店可取消当前技能手势。触屏还可拖入取消圈或由第三指点圈取消。取消后旧键或旧触点松开不会施放，摇杆可继续由原触点持有。按压状态绑定当前对局，避免跨局抬手施放。
- `dist/touch.js` 恢复 r122 对原版输入段的适配。横屏左半且低于顶部 30%、竖屏左侧 56% 且低于顶部 45% 的裸战场可从触点起摇，固定 HUD 保持原布局。14% 径向死区内方向和摇杆头同步回中，死区外输入按 r122 曲线渐增，满程输出单位向量。抬手、取消和失去捕获立即回中。触屏技能跨过 12 CSS px 进入拖拽，回到门槛内保留上一个有效方向，抬手重采最终位置，触屏取消圈半径为画面圆圈的 1.2 倍。
- 原版依据补充。A$ 的 F/P、ut/N 与 Q/D 段定义瞄准所有权、键盘释放和取消流程，位于 `orig-ref/index.html` @1653416–1657890。冲突提示是本轮补充交互，原版输入段采用直接忽略抢占的处理。按 r122 保留固定 HUD 及渐进摇杆向量。

### 验证

- `npm run check` 通过。Node v24.22.1 逐个执行 `node --test --test-isolation=none`，实过 59 项、0 失败。keyboard-mouse 23、controls-align 9、controls 4、touch 1、minimap-peek 8、hud-stats-lock 5、movement-align 9。
- `tests/keyboard-mouse.test.mjs` 复用实际 app 输入处理器与真实 World，验证跨设备竞争、键盘换键提示、去重与到期、Esc/右键/失焦/弹窗/捕获丢失后的抬手、对局切换、HUD 普攻长按以及摇杆和第三指取消并行。`tests/controls-align.test.mjs` 复用 r122 定点用例并增加回死区时向量、旋钮位置和触点归属的断言。
- touch 单文件中两项浏览器用例因本机 Chromium 启动失败跳过。触屏技能与摇杆手势已通过 Node 事件级用例验证，真实浏览器多点触控和布局仍待验收。仅运行语法检查和上述定点单文件，未运行全量、visual 或 character 套件。全程只用本地 shell，未操作 Git。

DONE

## r154 技能特效第二批（2026-12-13）

请求 `starfall-polish-r154-vfx-detail2-20261213`，基线 `polish-r140-vfx-detail`。已读取工作树交接与报告，沿用 r140 粒子池和三档上限 440/320/200，开始核对大招、回城、传送与升级的现有接线。

- 核对本工作树 `dist/vfx.js` 与 r140 本地副本一致。已找到并只读分析 `/home/hatch/workspace/goals/1-1/tracks/visual-refine-01/orig-ref/index.html`。以下出处使用 UTF-8 解码后的零起点字符偏移。
- 已确认现有模拟接口可提供樊哙落地圈、荆轲实际刺击、王昭君和李广的分波落点调度、回城读条与落地标记、闪现起讫坐标及等级事件。按这些入口实现，避免用渲染时钟提前触发樊哙和荆轲爆点。

- 已落盘运行时实现。预警环按模拟时间读条，荆轲标记跟随可见目标。樊哙以落地区域事件、荆轲以刺击事件触发爆点。李广每轮箭雨的部分落箭增加独立亮芯和短冲击圈。
- 回城光柱随状态收束，完成、闪现和荆轲瞬移复用两端渲染支持的光柱几何。升级事件同单位同帧合并为一组金色光环。延迟粒子写入和环境粒子入口使用当前粒子容量。

- 新增定点用例并开始回归。首跑发现三个夹具问题：测试手动将英雄设为 4 级时须同步经验门槛，闪现到达光圈排在 beam 之后，以及程咬金的首跳由模拟延迟 0.1 秒。已修正夹具，并将程咬金的短预警接入同一计时。既有贴花接线契约已更新为允许模拟驱动计时，保留原有定点断言。

### 原版依据与本地映射

- 大招预警使用原版 `orig-ref/index.html` 的 `Pb.telegraph`（@820283）口径，固定或跟随的范围预警按模拟进度消失。樊哙参考落地结算 @1925357、落地预警 @1925927、落地爆点 `TD` @865832。本地从 `zone: 'tank'` 的落地区域事件读取实际坐标。程咬金参考大招分派 @1927473 和分跳 @1928098，使用本地已有 0.1 秒首跳延迟显示跟身预警。
- 王昭君参考 `G6` @1929764 和大招预警 @1930283，李广参考预警 @1932268 和分波结算 @1932427。本地沿用分波事件、飞行轨迹与散点数量，李广每轮 16 支箭中的 4 支在真实视觉落点追加短光芯与冲击圈。荆轲参考 `yeque` 大招 @1934233、实际刺击事件 @1934690 和爆点 `BD` @873331。跟随目标的小预警圈是本轮表现设计，实际刺击点及瞬移终点分别取各自模拟事件。
- 回城参考读条段 `recall.create/update` @897988、到达逻辑 `Bj` @1919212、VFX 分派 `fD` @853318、`dD` @853609。闪现参考 `hD` @853879 的起讫分层。回城蓝色、闪现金色和荆轲紫色柱均复用本地几何。白名单内接入使用现有读条状态、回城完成的特定 `heal` 标记和闪现的无标签 `beam`，保留 r140 治疗表现。
- 升级参考 `lD` @852114 和等级事件 @1881279。现有等级事件触发跟随单位的金色地面环、两道上升光环及短柱，同单位同帧连升合并，过期事件不回放。
- 画质参考 `Qu` @878123。沿用 r140 本地高 440、中 320、低 200 的上限。切换画质即收缩容量，已排队的特效和环境粒子在写入时受当前档约束。以上特效均使用本地程序化图形，原版美术未入仓。

### DONE

- Node v24.22.1 下 `npm run check` 通过。使用 `node --test --test-isolation=none` 按单文件执行，vfx-detail2 13/13、vfx-detail 8/8、status-vfx 5/5、render-xray-decal 10/10、dash-vfx 9/9、env-fx 26/26、shield-slow 7/7，另按名称筛选英雄技能和一致性逻辑用例 6/6。最终共 84 项通过，0 失败。
- 首轮程咬金筛选误匹配一条浏览器用例，Chromium 在进入场景前启动失败。已收紧筛选并仅复跑逻辑用例。本轮无浏览器画面验收，未运行全量、visual 或 character 全套。
- 交付 `dist/vfx.js`、`tests/vfx-detail2.test.mjs`、`tests/render-xray-decal.test.mjs`、`tests/skill-vfx-fanwang.test.mjs`、`tests/skill-vfx-jingke-liguang.test.mjs`、`HANDOVER.md`、`REPORT.md`。仅本地 shell，未操作 Git、未提交、未推送。

DONE

## r143 战场显示分档接线 · starfall-polish-r143-display-wiring-20261213

### 原版核对

已复核本地只读 `tracks/visual-refine-01/orig-ref/index.html`。零基 UTF-8 字节偏移 `xb` 712154／712449／712750 分别给出低／中／高的 DPR 上限 1／1.5／2、MSAA 0／2／4 与地面细节 0／1／2。`bI` 710585／711243 初始化渲染目标并在切档时使旧采样分配失效。`RI.setQuality` 717414、`RI.resize` 717659 和 `RI.render/trackPerformance` 722799／722988 给出手动切档复位、DPR 计算与采样顺序。地面材质在 1072567、1074297 按 `DETAIL` 逐级叠加细节，1094850 切换档位。本轮采用仓库现有程序化材质与 WebGL2 路径。

### 断点接续

已读交接与简报，确认 `dist/app.js` 与 `dist/render3d.js` 的战场接线已落盘，沿用现有实现。接续工作为审查实际渲染、预热及设置入口并补定点测试。

本次续跑先核对设置、绘制与预热调用路径。定点测试将检查实际战场消费者，覆盖同一局内依次切换档位。

已落盘 tests/display-wiring.test.mjs。一个用例模拟同时支持 2×、4× 的 WebGL，核对分配、复用、尺寸变化、降档释放和能力不足回退。另一个用例在本机 Chromium 打开对局设置，核对同局高→中→低→高的实际绘制及 WebGL 错误状态。

设置回调已提取为 setDisplayQuality，行为仍由画质选择器的 change 事件触发。追加无浏览器依赖的定点用例，执行实际设置监听及 Renderer3D.resize、_drawGround，核对同局切档、动态比例复位、下一帧刷新标记和 ?aa=0 对应的 0× 覆写。首轮独立检查 npm run check、display、render3d 和 HUD FPS 单文件均通过。Chromium 用例首跑因本机沙盒拒绝浏览器启动而跳过，MSAA 资源用例通过。

### DONE 汇总

战场现由 r135 的 resolveDisplayTier 统一解析画质。设置切换立即调整同一个战场画布，暂停菜单打开时也在下一帧更新，保留当前对局和渲染器。新局及手动切档重置自适应 DPR 采样，HUD 覆盖层保留独立 DPR。交付文件为 dist/app.js、dist/render3d.js、tests/display-wiring.test.mjs、HANDOVER.md、REPORT.md。

| 画质 | 战场 DPR 上限 | WebGL MSAA 请求 | 地面细节 |
| --- | ---: | ---: | ---: |
| 低 | 1 | 0× | 0，基础纹理 |
| 中 | 1.5 | 2× | 1，石板与粗草纹 |
| 高 | 2 | 4× | 2，叠加细草纹 |

WebGL2 选用颜色和深度格式共同支持、且不超过档位请求的最高采样数。无兼容采样数时使用单采样，?aa=0 可显式关闭 MSAA。渲染器在尺寸或采样请求变化时更新目标，在 context 恢复时重建目标，绘制后解析到主画布。预热和战场实际绘制共用地面细节 uniform。Canvas2D 回退沿用自身的 DPR 下限 1，无 WebGL MSAA 和地面 shader。原版依据位于本节开头，已复核该文件的对应字节偏移。

- npm run check 通过。
- 单文件测试共 22 项通过、0 失败、1 跳过。display-wiring 2 通过、1 跳过，display 13/13，render3d 3/3，hud-fps-shopbar 4/4。
- Chromium 在本地沙盒启动阶段触发 `sandbox_host_linux.cc` 的 `shutdown: Operation not permitted`，浏览器用例跳过。三档接线、MSAA 资源管理及地面 uniform 已由 Node 用例验证，真实 GPU 绘制和解析尚无本机结果。
- 验证仅运行指定检查及相关单文件测试。未操作 Git。

DONE

## r157 显示分档接线第二批 · starfall-polish-r157-display-wiring2-20261213

### 接手

已读交接和报告。以 polish-r143-display-wiring 的既有接线为基线，沿用 r135 的 `DisplayPerformance` 双向滞回控制器。核对运行时帧采样、设置说明和同局状态保留，补充定点测试。

### 原版与实现

已只读复核本地 `tracks/visual-refine-01/orig-ref/index.html`，以下为零基 UTF-8 字节偏移。`RI.render/trackPerformance` 722799／722988 按绘制帧计时，连续三个至少 1.5 秒的窗口低于 26 FPS 时降一级，单步乘 0.85，比例下限 0.6。`RI.resize` 717659 将比例乘入战场 DPR，`RI.setQuality` 717414 同实例应用画质并复位比例。`E4` 1514146 和画质 change 回调 1516476 附近按选中档即时更新说明。本轮按当前战场实现改写说明，以 `xb` 712154／712449／712750 的 DPR、MSAA 与地面细节为依据。升档沿用 r135 的四个连续窗口至少 50 FPS 的规则，这是本项目新增行为。

已落盘运行时与设置。自适应只采集连续、实际绘制的活跃对局帧，滤除弹窗、暂停、冻结、后台、胜负已定和丢失 WebGL 上下文的采样。比例变化在下一次绘制前更新渲染缓冲，保留选定画质、覆盖层 DPR 与同局实例。相同 CSS 尺寸的 WebGL 调整继续更新画布和 MSAA，复用相机投影。下一步补定点回归。

已扩展 `tests/display-wiring.test.mjs`。设置回归购买装备并推进一帧，用实际设置、暂停和继续回调覆盖高／中／低说明、原生画布、MSAA 请求、地面 uniform、对局对象、装备、金币、冷却、得分和事件。帧循环回归用可控 RAF 时间验证三个慢窗口、四个快窗口、40 FPS 中断快窗口累计、五类采样间断及下一帧重配。手动切换仅写入画质设置并调渲染，避免重复应用音频与镜头震动设置。开始定点验证。

### 本地验证与交付

- `npm run check` 通过。
- Node v24.22.1 使用 `node --test --test-isolation=none tests/<文件>.test.mjs` 逐文件验证。display-wiring 3 通过、1 跳过，display 13/13，render3d 3/3，hud-fps-shopbar 4/4，tips-ripple-settings 4 通过、1 跳过，camera-align 7/7。共 34 通过、0 失败、2 跳过。display-wiring 补充断言后复测通过，手动切档在暂停设置内也会强制刷新下一帧。
- 跳过的两项依赖 Chromium。单用例诊断在 `sandbox_host_linux.cc` 复现 `shutdown: Operation not permitted`，本地 GPU 绘制与真实浏览器交互未获得结果。
- 交付 `dist/app.js`、`dist/render3d.js`、`tests/display-wiring.test.mjs`、`HANDOVER.md`、`REPORT.md`。只用本地 shell 与指定验证范围，未操作 Git。

DONE

## r163 显示接线第三批 · starfall-polish-r163-display-wiring3-20261213

### 接手

已读工作树交接和报告中的显示分档沿革。基线为已完成的 polish-r157-display-wiring2，本轮在其帧率与画质接线上复核降档并补后台暂停恢复及尺寸重排。

### 原版复核

已静态读取本地 `tracks/visual-refine-01/orig-ref/index.html`，以下为零基 UTF-8 字节偏移。 `RI.trackPerformance` 722988 对至少 1.5 秒的窗口比较平均帧间隔，严格大于 1/26 秒且连续三窗才降档，单次乘 0.85、下限 0.6。现有控制器符合该降档门槛，沿用四个连续至少 50 FPS 窗口升档的本项目规则。 `RI.resize` 717659 更新画布、后处理尺寸、相机宽高比和画布矩形；对局帧回调 1995060 消费尺寸更新标记，1995674 附近由 ResizeObserver、窗口 resize 与 orientationchange 置位。1826743 附近在后台打开暂停设置，1661262 附近清输入，1995880 重置循环时钟。本轮依简报采用返回前台时自动解除由切后台触发的暂停，并保留手动暂停。

### 运行时进度

已落盘暂停与重排。前后台切换清空模拟累积、渲染间隔和帧率采样窗口，隐藏期间挂起绘制与模拟，返回首帧重新计时。后台暂停与手动暂停共享对局状态，恢复时只解除应用已持有且无其他暂停理由的状态。窗口、方向、可视视口、全屏及战场容器尺寸事件在绘制前合并，空尺寸等待有效布局，同帧刷新战场与小地图。WebGL 画布仅写入实际变化的像素轴。

定点测试已落盘，沿用原帧循环回归并新增 26 FPS 边界、真实绑定的可见性回调及尺寸事件测试。尺寸用例调用实际 Renderer3D 投影并检查场景、独立覆盖层和同帧小地图刷新。

### 15:02 续跑

已读交接与报告末尾，沿用已有运行时实现及定点用例。前一进程在验证阶段中断，本次重新执行允许的检查。

当前工作树没有 `orig-ref`，本续跑沿用本节已记的原版文件与偏移。首轮显示、相机、渲染和 FPS HUD 单文件检查通过，Chromium 用例启动失败后跳过。随后补齐画质切换先于 RAF 消费尺寸队列的边缘路径，下一次绘制仍在同帧更新小地图。同步更新两处旧 HUD 用例的战场桩和暂停断言，保留实际控件锁定覆盖。

旧的小地图交互 VM 用例仍提取早期帧门控分支，并缺少画布上下文丢失监听依赖。已改为执行现有绘制分支并补测试桩，继续验证原有小地图手势、相机跟随和鼠标俯仰断言。

### 本地验证与交付

- `npm run check` 通过。Node v24.22.1 下逐文件执行 `node --test --test-isolation=none tests/<文件>.test.mjs`，共 55 项通过、0 失败、4 项跳过。
- 各文件通过／跳过数为 `display-wiring` 6／1、`display` 13／0、`render3d` 3／0、`hud-fps-shopbar` 4／0、`camera-align` 7／0、`hud-stats-lock` 5／0、`hud-system-r99` 4／0、`tips-ripple-settings` 4／1、`touch` 1／2、`minimap-peek` 8／0。
- 显示浏览器用例单独诊断，在 Chromium 启动阶段复现 `sandbox_host_linux.cc:41` 的 `shutdown: Operation not permitted`。四项 Chromium 用例均因启动失败跳过，真实浏览器画面与事件结果留待具备 Chromium 运行条件的环境验证。定点 Node 用例已覆盖降档阈值、可见性监听、暂停所有权、恢复首帧、尺寸事件合并、画布像素尺寸、相机投影及小地图刷新。
- 交付 `dist/app.js`、`dist/render3d.js`、`tests/display-wiring.test.mjs`、`tests/hud-stats-lock.test.mjs`、`tests/hud-system-r99.test.mjs`、`tests/minimap-peek.test.mjs`、`HANDOVER.md` 与 `REPORT.md`。仅用本地 shell 执行指定检查和相关单文件测试，未操作 Git，未运行全量、visual 或 character 套件。

DONE
