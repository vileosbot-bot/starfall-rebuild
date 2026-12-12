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
