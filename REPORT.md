# 星陨战纪打磨循环第 7 轮（UI 路）报告

> 工作分支：`polish-r7-ui`（基线 `main` `a9ea32000d046cb74a3f3f1e3133846905541fb9`）
> 基线测试结果：`npm run check` 通过；`npm test` 93/93 通过（0 失败，0 跳过）。
> 修后测试结果：`npm run check` 通过；`npm test` **95/95 通过**（基线 93 项 + 新增 2 项回归，0 失败，0 跳过）；5 张既有视觉基线零漂移（`title` 0.00% / `select` 0.00% / `spawn` 0.00% / `river` 0.00% / `dead` 0.57%，均值差均 < 0.9），未重拍基线。

---

## 1. 原版 vs 现值差异表

### 1.1 总览差异表

| 编号 | 检查项 | 原版依据（文件 + 可定位原文片段） | 咱们现值（修前） | 是否一致 / 结论 |
|---|---|---|---|---|
| 1 | 连杀/终结/团灭/推塔播报横幅结构与样式 | `orig-ref/index.html` L8573–8674：`.sf-hud__banner-wrap`（绝对居中、无指针阻挡）、`.sf-hud__banner`（`.is-ally { --tone: 77, 163, 255 }` / `.is-foe { --tone: 255, 93, 93 }` / `.is-neutral { --tone: 92, 214, 247 }`、强度分级 `is-t2`/`is-t3`/`is-t4`、进场 `sf-hud-bn-in 0.4s` 与退场 `sf-hud-bn-out 0.22s`）、`.sf-hud__banner-text`（`.sf-hud__banner-title` 金属渐变大标题 + `.sf-hud__banner-sub` 副标题，内含 `.is-blue`/`.is-red`/`.is-me`/`.is-dim` 着色） | `dist/app.js:48` `announce(message)` 仅写纯文本到 `#announcement`；`dist/hud.css:118` + `dist/style.css:6` 仅单行小字、`top:27%`、固定 2.8s 淡出；无大横幅 DOM 与样式 | **不一致（真缺口，本轮已修）** |
| 2 | `announce` 事件按 `key` 分流与文案映射 | `orig-ref/index.html` L7650 `E2` / `p4` 与 L8675 `D$()` 内 `u()` / `m()`：按 `key` 映射 `{title, sub, tier, tone}`，其中 `ace` 按 `y = (p.team === g.team)`（`p.team` 为完成团灭的得分方）区分两句副标题 | `dist/app.js:323` `if(e.type==='announce'&&e.text)announce(e.text);` 完全丢弃 `e.key` 与 `e.team` | **不一致（真缺口，本轮已修）** |
| 3 | 播报横幅时长与多播报优先级调度 | `orig-ref/game-only.js` `zS`（`yi(..., len, ...)`）与 `Zy` 优先级表、`playAnnounces` 按 `Zy[r.key]-Zy[o.key]` 排序；`orig-ref/index.html` L8675 单横幅位不可重叠 | `#announcement` 固定 `2800ms`，后到无条件覆盖前一条，无优先级判断 | **不一致（真缺口，本轮已修）** |
| 4 | 连杀/终结/团灭/推塔播报专属音效 | `orig-ref/game-only.js` `zS` 定义 `ann_first_blood`、`ann_double_kill`、`ann_triple_kill`、`ann_quadra_kill`、`ann_penta_kill`、`ann_killing_spree`、`ann_unstoppable`、`ann_legendary`、`ann_shutdown`、`ann_ace`、`ann_tower_destroyed` 等独立音色与时长 | `dist/audio.js:72–103` `play()` 仅含 `ui/start/attack/cast/hit/kill/death/tower/victory/defeat/recall/purchase`，无任何 `ann_*` 播报音效 | **不一致（真缺口，本轮已修）** |

---

### 1.2 原版各 `key` 横幅映射表（提取自 `orig-ref/index.html` L7650 & L8675、`orig-ref/game-only.js` `zS`）

> `ace` 中 `y` 语义核实（`orig-ref/index.html` L9451）：`const p = t.team === 0 ? 1 : 0; ... g || n.emit({type:"announce", key:"ace", team:p, unitId:e?e.id:void 0})`。其中 `t` 为阵亡者，`p` 为**完成团灭的进攻方/得分方**。在 `m(p, g)` 中 `y = (p.team === g.team)`：当 `e.team === world.player.team`（我方团灭敌方）时 `y === true`，`tone = 'ally'`，副标题为「敌方全员阵亡，趁现在推塔！」；当 `e.team !== world.player.team`（敌方团灭我方）时 `y === false`，`tone = 'foe'`，副标题为「我方全员阵亡，守住水晶！」。

| `key` | 原版 `title`（`E2` / `m`） | 原版 `sub`（`u` / `m`） | 原版 `tier`（`p4`） | 原版 `ann_*` 时长（`yi` 第 3 参数） | 原版优先级（`Zy`） | 对应音效名 | 本轮状态 |
|---|---|---|---|---|---|---|---|
| `first_blood` | `首杀` | `[h(killer), "击杀了", h(victim)]`（独立无击杀/阵亡 ID 时展示着色后的事件文案） | 3 | `1.9s` (`1900ms`) | 68 | `ann_first_blood` | 已映射大横幅 + 音效 |
| `double_kill` | `双杀` | `[h(killer), "击杀了", h(victim)]` | 3 | `1.3s` (`1300ms`) | 70 | `ann_double_kill` | 已映射大横幅 + 音效 |
| `triple_kill` | `三杀` | `[h(killer), "击杀了", h(victim)]` | 3 | `1.5s` (`1500ms`) | 75 | `ann_triple_kill` | 已映射大横幅 + 音效 |
| `quadra_kill` | `四杀` | `[h(killer), "击杀了", h(victim)]` | 4 | `2.0s` (`2000ms`) | 80 | `ann_quadra_kill` | 已映射大横幅 + 音效 |
| `penta_kill` | `五杀·星陨降临` | `[h(killer), "击杀了", h(victim)]` | 4 | `3.0s` (`3000ms`) | 85 | `ann_penta_kill` | 已映射大横幅 + 音效 |
| `killing_spree` | `星芒乍现` | `[h(killer), "已连续击杀 3 人"]`（按 `streak` 取值，默认 3） | 2 | `1.3s` (`1300ms`) | 58 | `ann_killing_spree` | 已映射大横幅 + 音效 |
| `unstoppable` | `星火燎原` | `[h(killer), "已连续击杀 5 人"]`（按 `streak` 取值，默认 5） | 3 | `1.6s` (`1600ms`) | 72 | `ann_unstoppable` | 已映射大横幅 + 音效 |
| `legendary` | `星陨传说`（`streak > 7` 时为 `星陨传说·${streak}连杀`） | `[h(killer), "已连续击杀 7 人"]`（按 `streak` 取值，默认 7） | 4 | `2.6s` (`2600ms`) | 78 | `ann_legendary` | 已映射大横幅 + 音效 |
| `shutdown` | `终结` | `[h(killer), "终结了", h(victim), "的连杀"]`（无实体 ID 时着色显示 `e.text`） | 2 | `1.4s` (`1400ms`) | 60 | `ann_shutdown` | 已映射大横幅 + 音效 |
| `ace` | `团灭` | `y ? "敌方全员阵亡，趁现在推塔！" : "我方全员阵亡，守住水晶！"` | 4 | `3.2s` (`3200ms`) | 90 | `ann_ace` | 已映射大横幅 + 音效 |
| `tower_destroyed` | `y ? "敌方${塔名}告破" : "我方${塔名}失守"`（默认塔名 `防御塔`，含 `lane`/`tier` 时拼如 `中路一塔`） | `y ? (killer ? [h(killer), "拆掉了这座塔"] : ["我方小兵拆掉了这座塔"]) : ["被敌方拆掉了，注意防守"]` | 2 | `2.2s` (`2200ms`) | 45 | `ann_tower_destroyed` | 已映射大横幅 + 音效 |
| `match_start` | `对战开始` | `["摧毁敌方水晶就赢"]` | 1 | `2.8s` | 35 | `ann_match_start` | 未改（见第 3 节） |
| `minions_spawn` | `小兵出发` | `["跟着小兵去打架更安全"]` | 1 | `1.5s` | 20 | `ann_minions_spawn` | 未改（见第 3 节） |
| `super_minions` | `y ? "我方超级兵出击" : "敌方超级兵出击"` | `y ? "敌方高地塔已破，这一路的兵更强了" : "我方高地塔被破，注意回防"` | 2 | `1.7s` | 30 | `ann_super_minions` | 未改（见第 3 节） |
| `epic_spawn` | `${E}已刷新` | 奖励说明 + 位置提示 | 2 | `2.4s` | 40 | `ann_epic_spawn` | 未改（见第 3 节） |
| `epic_slain` | `y ? "我方击败${E}" : "敌方夺得${E}"` | 团队奖励说明 | 3 | `2.2s` | 50 | `ann_epic_slain` | 未改（见第 3 节） |
| `victory` / `defeat` | `y ? "敌方水晶已摧毁" : "我方水晶被摧毁"` | `y ? "我方获胜" : "敌方获胜"` | 4 | `2.6s` / `2.8s` | 100 | `ann_victory` / `ann_defeat` | 未改（见第 3 节） |

---

### 1.3 原版播报优先级表 `Zy`（`orig-ref/game-only.js` 偏移 110528）

```js
Zy = {
  victory: 100, defeat: 100,
  ace: 90,
  penta_kill: 85,
  quadra_kill: 80,
  legendary: 78,
  triple_kill: 75,
  unstoppable: 72,
  double_kill: 70,
  first_blood: 68,
  shutdown: 60,
  killing_spree: 58,
  epic_slain: 50,
  tower_destroyed: 45,
  epic_spawn: 40,
  match_start: 35,
  super_minions: 30,
  minions_spawn: 20
}
```

---

## 2. 本轮修复详情

### 2.1 修复项：连杀 / 终结 / 团灭 / 推塔播报大横幅 + 专属音效

- **原版依据**：
  - 横幅样式与分级：`orig-ref/index.html` L8573–8674（`.sf-hud__banner-wrap`、`.sf-hud__banner`、`.is-ally`/`.is-foe`/`.is-neutral`、`.is-t2`/`.is-t3`/`.is-t4`、`.is-out` 0.22s 退场动画、`.sf-hud__banner-title` 金属字与 `.sf-hud__banner-sub` 着色片段）。
  - 标题/副标题映射与分级：`orig-ref/index.html` L7650（`E2`、`p4`）与 L8675（`D$()` 内 `u()`、`m()`）。
  - 专属音效时长与优先级：`orig-ref/game-only.js` `zS` 内各 `ann_*` 的 `yi(..., len, ...)` 及优先级表 `Zy`。
- **根因**：
  1. `dist/app.js:323` 原逻辑 `if(e.type==='announce'&&e.text)announce(e.text);` 把所有播报事件丢给小字 `#announcement`，完全忽略 `e.key` 和 `e.team`，也没有时长区分与优先级控制。
  2. `dist/audio.js:72–103` 未实现任何 `ann_*` 播报提示音，`app.js` 亦未在播报事件上调用专属音效。
  3. `dist/hud.css` 缺少居中播报大横幅样式与四档视口防遮挡布局规则。
- **横幅分流规则与多播报优先级方案（逐字说明）**：
  1. **事件分流规则**：
     - 当 `e.type === 'announce'` 且 `e.key` 命中 `ANNOUNCE_BANNERS`（覆盖全部 11 个核心 key：`first_blood`、`double_kill`、`triple_kill`、`quadra_kill`、`penta_kill`、`killing_spree`、`unstoppable`、`legendary`、`shutdown`、`ace`、`tower_destroyed`）时，走大横幅渲染通道 `showAnnounceBanner(e, pairedKill)`，**不再写入 `#announcement`**。
     - 当 `e.type === 'announce'` 但缺少 `e.key` 或 `e.key` 不在 `ANNOUNCE_BANNERS` 中时，若 `e.text` 非空则继续走原有 `announce(e.text)`（`#announcement` 小字），不触发大横幅也不触发 `ann_*` 音效。
     - 原有非 `announce` 事件（`e.type === 'tower'`、`level`、`start`）保持原有 `#announcement` 小字行为不变。
     - 同帧内若有紧邻且同队同时间戳、且击杀者姓名不冲突的 `kill` 事件，`announce` 自动配对 `pairedKill` 以补齐原版 `[击杀者] 击杀了 [阵亡者]` / `[击杀者] 终结了 [阵亡者] 的连杀` / `[击杀者] 已连续击杀 N 人` 副标题；若为独立合成事件（如逻辑路团灭 `{type:'announce', key:'ace', text:'团灭', team}`），直接依据事件自身字段与原版文案表生成 `title` / `sub` / `tone`。
     - `tone` 判定：`!e.team || e.team === 'neutral'` 为 `neutral`（青白星辉），`e.team === world.player.team` 为 `ally`（蓝底金字），其余为 `foe`（红底赤字）。
  2. **多播报优先级与防重叠方案（单槽 + 高优先级打断低优先级）**：
     - DOM 仅由 `app.js` 动态创建单一容器 `#announce-banner-wrap`（不改动 `dist/index.html`），容器内任意时刻最多挂载一个 `#announce-banner` 节点，从结构上杜绝双横幅重叠。
     - **同批次（单次 `updateHUD()` 遍历 `world.events`）多条映射播报同时到达**：按 `ANNOUNCE_PRIORITY`（严格对齐原版 `Zy`）择优取最高优先级事件（同优先级取较后者），仅渲染并播放胜出条目的横幅与音效（例如五杀 85 与团灭 90 同帧到达时直接展示团灭并播放 `ann_ace`）。
     - **跨帧/跨批次到达**：若当前大横幅正在展示且尚未进入退场动画（`activeAnnounce !== null`）：
       - 来件优先级 `incomingPriority >= activeAnnounce.priority`：立即取消旧计时器（含展示计时与退场计时），替换为新横幅、重播进场动画与对应 `ann_*` 音效，并按新 key 的 `duration` 重新计时。
       - 来件优先级 `incomingPriority < activeAnnounce.priority`：忽略该低优先级播报，保持当前高优先级横幅与音效不被打断。
     - **自动消失**：到达该 key 对应的 `duration`（对齐原版 `yi` 第 3 参数，默认 `2000ms`）后，清空 `activeAnnounce`（退场期间允许任意新播报立即接管），为横幅添加 `.is-out` 执行 `0.22s` 退场动画，220ms 后清空内容、隐藏容器并移除 `#hud.has-announce-banner`。开局 `startMatch()` 时调用 `clearAnnounceBanner()` 复位。
     - **与 `#kill-banner` 并存防遮挡**：当 `#hud` 带有 `.has-kill-banner`（或 `#kill-banner` 非隐藏）时，`.announce-banner-wrap` 自动下移到 `#kill-banner` 正下方，宽度按各视口小地图与右侧击杀列留白收敛，保证不与击杀横幅、血条状态卡、小地图、技能栏、击杀列、目标条或比分栏发生重叠。
- **改动文件与行号**：
  - `dist/app.js`：
    - L40：新增横幅状态变量 `announceBannerTimer`、`announceBannerOutTimer`、`activeAnnounce`。
    - L146：`startMatch()` 增加 `clearAnnounceBanner()` 复位。
    - L285–457：新增 `ANNOUNCE_PRIORITY`、`ANNOUNCE_BANNERS`、tone/文案构建函数 `announceTone` / `announceHeroSpan` / `extractActorName` / `towerBannerLabel` / `buildAnnounceBannerSpec`，动态容器 `ensureAnnounceBannerWrap` / `clearAnnounceBanner` 与单槽调度渲染函数 `showAnnounceBanner`。
    - L491–509：`updateHUD()` 事件循环按 `e.key` 分流，实现同帧优先级择优与同帧 `kill` 配对。
    - L668：`window.__starfall` 新增只读 `audio` getter，供回归测试在不发声的前提下 spy `audio.play` 调用。
  - `dist/audio.js`：
    - L72：更新 `play()` 注释，补充 `ann_*` 播报音效名。
    - L101–136：新增 11 档自写原创 Web Audio 播报提示音（`ann_first_blood`、`ann_double_kill`、`ann_triple_kill`、`ann_quadra_kill`、`ann_penta_kill`、`ann_killing_spree`、`ann_unstoppable`、`ann_legendary`、`ann_shutdown`、`ann_ace`、`ann_tower_destroyed`），使用现有 `tone`/`_noise` 手段按档区分音高、节奏与和声层次（未照搬原版 `mel` 数组），并完整走 `audio.play` 静音/音量与阵营音高通道。
  - `dist/hud.css`：
    - L117：`.has-announce-banner` 同步淡隐新手引导胶囊，避免碰撞。
    - L120–155：新增 `.announce-banner-wrap`、`.announce-banner`（`is-ally`/`is-foe`/`is-neutral`、`is-t2`/`is-t3`/`is-t4`、`is-out`）、`.ab-title`、`.ab-sub`（`.is-dim`/`.is-blue`/`.is-red`/`.is-me`）、`.ab-rays`、`.ab-spark` 及进出动画与 `prefers-reduced-motion` 降级。
    - L274–282（矮横屏 `max-height:530px`，含 844×390）、L318–324（窄横屏 `max-width:900px`，含 800×600）、L401–405（竖屏）、L442–444（折叠屏/近方屏）：各档断点定位、字号与 `max-width` 适配。
  - `tests/visual.test.mjs`：
    - L387–451：更新第 6 轮用例以验证 `tower` 继续走 `#announcement` 而映射 key `triple_kill` 改走 `#announce-banner` 且不与 `#kill-banner` 重叠。
    - L454–666：新增综合回归测试，驱动真实 `updateHUD()` 验证全部 11 个映射 key 的 title/sub/tone/时长/音频 play 名、`ace` 蓝红两套副标题、`legendary` 7/8 连杀标题、`tower_destroyed` 有无击杀者与蓝红文案、中性 `neutral` tone、未映射/无 key 回落 `#announcement`、跨帧与同批次 `Zy` 优先级打断/忽略、自动退场隐藏，以及 `960×540` / `1280×720` / `844×390` / `800×600` 四档视口同时展示击杀横幅 + 4 行击杀列 + 五杀/团灭大横幅时与所有核心 HUD 区域零重叠。
  - `tests/hud.test.mjs`：
    - L8、L144–171：新增 `GameAudio` 单元测试，断言全部 11 档 `ann_*` 音色各不相同且 `setMuted(true)` 完全屏蔽发声。
- **验证结果**：
  - `npm run check`：通过（0 报错）。
  - 定向回归：`GameAudio` 单元测试 + `tests/visual.test.mjs` 两条播报横幅相关测试 3/3 全通过。
  - 目视检查：已向 scratch 临时目录截取 `960×540`（蓝方 `ace`）与 `844×390`（红方 `ace`）效果图并人工目视确认——横幅居中、金/红金属标题清晰、菱形星徽与星光层次清楚、与击杀横幅/小地图/击杀列/血条卡/技能栏均无遮挡（未改动 `tests/visual-baseline/` 与 `docs/shots/`）。
  - 全量 `npm test`：**95/95 通过**（0 失败，0 跳过；耗时约 458s），5 张既有视觉基线全部通过（`title` mean diff 0.058 / 0.00%、`select` 0 / 0.00%、`spawn` 0 / 0.00%、`river` 0.011 / 0.00%、`dead` 0.882 / 0.57%）。

---

## 3. 未修的差异

1. **原版其余 6 类非连杀/推塔播报 key（`match_start`、`minions_spawn`、`super_minions`、`epic_spawn`、`epic_slain`、`victory`/`defeat`）**：
   - 原因：本轮聚焦 11 个连杀/终结/团灭/推塔核心播报 key，且简报明确要求现有非播报类 `announce` 调用（`tower`/`level`/`start`）继续走 `#announcement` 小字不动，胜负已有专属结算弹窗与 `victory`/`defeat` 音效。

---

## 4. 未解决 / 待总管定清单

1. **团灭 `ace` 端到端联调**：本轮逻辑路并行在 `dist/sim.js` 发出 `{type:'announce', key:'ace', text:'团灭', team}`；本 worktree 已通过合成事件验证蓝/红双阵营横幅文案、3.2s 时长、优先级 90 及 `ann_ace` 音效调用，两路合并后需总管做端到端团灭触发联调。
2. **防御塔播报事件统一**：当前 `dist/sim.js` 推塔仅发 `type:'tower'`（未发 `type:'announce', key:'tower_destroyed'`）。按本轮要求，现有 `type:'tower'` 保持走 `#announcement` 小字不变，同时 `type:'announce', key:'tower_destroyed'` 已完整接入大横幅与 `ann_tower_destroyed` 音效；后续是否由逻辑路同步改发 `tower_destroyed` 播报事件，待总管定。
