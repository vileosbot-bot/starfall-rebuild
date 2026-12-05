# 星陨战纪打磨循环第 8 轮（UI 路）报告

> 工作分支：`polish-r8-ui`（基线 `main` `b17a6192f16328290cd75e6f9e1c6b84442a7d71`，PR #19 合并后）
> 基线测试结果：`npm run check` 通过；`npm test` **99/99 通过**（0 失败，0 跳过）；5 张既有视觉基线：`title` 0.05% / `select` 0.00% / `spawn` 0.46% / `river` 0.00% / `dead` 0.57%。
> 修后测试结果：`npm run check` 通过；`npm test` **99/99 通过**（0 失败，0 跳过；在既有 `hud.test.mjs` 与 `visual.test.mjs` 用例内扩展了 5 类新横幅/5 档新音效/`start`+`tower` 去双报/4 档视口防遮挡断言）；5 张既有视觉基线零漂移超标（`title` 0.00% / `select` 0.00% / `spawn` 0.46% / `river` 0.39% / `dead` 0.22%，均值差均 < 0.6），未重拍基线。

---

## 1. 差异表（原版 vs 修前现值）

> 原版只读分析来源：`~/workspace/goals/1-1/tracks/visual-refine-01/orig-ref/index.html` 与 `orig-ref/game-only.js`（未引入仓库）。

| 编号 | 检查项 | 原版依据（文件 + 位置） | 咱们修前现值 | 结论 |
|---|---|---|---|---|
| 1 | `match_start` 横幅映射与时长 | `orig-ref/index.html` L7650 `p4.match_start=1`、L8675 `case "match_start": title:"对战开始", sub:["摧毁敌方水晶就赢"]`、L9451 发出 `team:2`（neutral）；`orig-ref/game-only.js` `zS.ann_match_start` 时长 `2.8s`（`2800ms`）、`Zy.match_start=35` | `dist/app.js:288` `ANNOUNCE_PRIORITY` 已含 `match_start:35`，但 `ANNOUNCE_BANNERS`（L291–303）缺失；到达时 `buildAnnounceBannerSpec` 返回 `null`，仅落回 `#announcement` 小字 | **真缺口，本轮已修** |
| 2 | `minions_spawn` 横幅映射与时长 | `orig-ref/index.html` L7650 `p4.minions_spawn=1`、L8675 `case "minions_spawn": title:"小兵出发", sub:["跟着小兵去打架更安全"]`、L9451 `team:2`；`orig-ref/game-only.js` `zS.ann_minions_spawn` 时长 `1.5s`（`1500ms`）、`Zy.minions_spawn=20` | `ANNOUNCE_PRIORITY` 已含 `minions_spawn:20`，`ANNOUNCE_BANNERS` 缺失 | **真缺口，本轮已修** |
| 3 | `super_minions` 横幅映射与时长 | `orig-ref/index.html` L7650 `p4.super_minions=2`、L8675 `case "super_minions": title: y ? "我方超级兵出击" : "敌方超级兵出击", sub: [y ? "敌方高地塔已破，这一路的兵更强了" : "我方高地塔被破，注意回防"]`；`orig-ref/game-only.js` `zS.ann_super_minions` 时长 `1.7s`（`1700ms`）、`Zy.super_minions=30` | `ANNOUNCE_PRIORITY` 已含 `super_minions:30`，`ANNOUNCE_BANNERS` 缺失 | **真缺口，本轮已修** |
| 4 | `epic_spawn` 横幅映射与时长 | `orig-ref/index.html` L7650 `p4.epic_spawn=2`、L8675 `case "epic_spawn": title:"${E}已刷新"`（默认 `史诗野怪`）+ `rn[b].reward`（默认 `打掉它，全队都有奖励`）+ `别一个人去` 提示；`orig-ref/game-only.js` `zS.ann_epic_spawn` `len:2.4s`（本轮按 brief 统一为 `2200ms`）、`Zy.epic_spawn=40` | `ANNOUNCE_PRIORITY` 已含 `epic_spawn:40`，`ANNOUNCE_BANNERS` 缺失 | **真缺口，本轮已修** |
| 5 | `epic_slain` 横幅映射与时长 | `orig-ref/index.html` L7650 `p4.epic_slain=3`、L8675 `case "epic_slain": title: y ? "我方击败${E}" : "敌方夺得${E}"` + `zB(b,y)` 团队奖励说明（己方击杀带击杀者高亮）；`orig-ref/game-only.js` `zS.ann_epic_slain` 时长 `2.2s`（`2200ms`）、`Zy.epic_slain=50` | `ANNOUNCE_PRIORITY` 已含 `epic_slain:50`，`ANNOUNCE_BANNERS` 缺失 | **真缺口，本轮已修** |
| 6 | 5 类新增播报专属音效 | `orig-ref/game-only.js` `zS` 含 `ann_match_start` / `ann_minions_spawn` / `ann_super_minions` / `ann_epic_spawn` / `ann_epic_slain` | `dist/audio.js:101–137` 仅实现到 `ann_tower_destroyed`，缺少这 5 档音色 | **真缺口，本轮已修（原创 Web Audio 自写）** |
| 7 | `start` / `tower` 事件小字双报 | 原版开局与推塔播报统一走 `announce` 大横幅通道（`match_start` / `tower_destroyed`），不在屏幕中上额外叠出小字 | `dist/app.js:507` `type==='start'` 调用 `announce('全军出击')`，`dist/app.js:504` `type==='tower'` 调用 `announce(e.text)`，逻辑路同步发 `announce` 后会叠出双报 | **真缺口，本轮已去双报** |

---

## 2. 修项详情

### 2.1 新增 5 类节奏/资源播报横幅映射（`match_start` / `minions_spawn` / `super_minions` / `epic_spawn` / `epic_slain`）

- **依据**：
  - 文案映射：`orig-ref/index.html` L8675 `m(p, g)` 与 `rn` / `zB` 奖励文案（核对 `dist/sim.js:3190, 3314–3315, 3421, 3512`，我方 `abyss_drake` 确为全队 +90 金币 +160 经验、`star_colossus` 确为 80 秒内伤害 +15%/持续回血/小兵 1.4× 强化，与文案完全一致）。
  - 时长与优先级：`orig-ref/game-only.js` `zS` / `Zy` 与本轮 brief（`match_start` 2800ms / `minions_spawn` 1500ms / `super_minions` 1700ms / `epic_spawn` 2200ms / `epic_slain` 2200ms；`tier` 按重要度定为 2–3：`match_start:2`、`minions_spawn:2`、`super_minions:2`、`epic_spawn:2`、`epic_slain:3`）。
  - 阵营色：`tone` 沿用现有 `announceTone(e.team)`（`neutral` / 未传 → 青白星辉 `is-neutral`；己方 → 蓝金 `is-ally`；敌方 → 赤红 `is-foe`）。
- **改动文件与行号**：
  - `dist/app.js`：
    - L303–307：`ANNOUNCE_BANNERS` 新增 `match_start`、`minions_spawn`、`super_minions`、`epic_spawn`、`epic_slain` 五条配置。
    - L313、L335–346：新增 `EPIC_MONSTER_NAMES` 与 `epicVariantKey(e)` / `epicBannerName(e)`（支持通过 `e.monsterName` 或 `e.variant` 解析史诗野怪名称与奖励类型，缺名兜底 `史诗野怪`）。
    - L358–395：`buildAnnounceBannerSpec()` 新增 5 类 `switch` 分支：
      - `match_start`：title `对战开始`，sub `摧毁敌方水晶就赢`。
      - `minions_spawn`：title `小兵出发`，sub `跟着小兵去打架更安全`。
      - `super_minions`：ally title `我方超级兵出击` / sub `敌方高地塔已破，这一路的兵更强了`；foe title `敌方超级兵出击` / sub `我方高地塔被破，注意回防`；neutral 兜底 `超级兵出击`。
      - `epic_spawn`：title `${monsterName}已刷新`（缺名 `史诗野怪已刷新`）；sub 按 `abyss_drake` / `star_colossus` / 通用兜底输出奖励说明并附 `<span class="is-dim">· 别一个人去</span>`（长奖励拆分为可折行短 span，防窄屏撑宽）。
      - `epic_slain`：title ally `我方击败${monsterName}` / foe `敌方夺得${monsterName}`（缺名 `史诗野怪`）；sub 按 `abyss_drake` / `star_colossus` / 通用兜底输出奖励文案，己方击杀且带有效 `killerId` 时前置击杀者高亮 + `拿下 ·`。
- **样式说明**：
  - `dist/hud.css` 无需改动：现有 `.announce-banner-wrap` / `.announce-banner`（`is-t2`/`is-t3`/`is-ally`/`is-foe`/`is-neutral`）与四档视口响应式断点已能将 5 类新横幅（含最长 `star_colossus` 副标题）稳定收纳且不遮挡任何核心 HUD。

### 2.2 新增 5 档原创 Web Audio 播报提示音

- **依据**：`orig-ref/game-only.js` `zS` 存在对应 5 档播报音色名称；按要求完全自写实现（未照搬原版 `mel` 数组），沿用 `dist/audio.js` 既有 `tone` / `_noise` 合成风格与静音/音量/阵营音高通道。
- **改动文件与行号**：
  - `dist/audio.js` L137–151：在 `play()` 中新增 `ann_match_start`、`ann_minions_spawn`、`ann_super_minions`、`ann_epic_spawn`、`ann_epic_slain` 5 档独立多音程合成音色。

### 2.3 去除 `start` / `tower` 事件小字双报

- **依据**：逻辑路本轮发出 `announce`（`match_start` 与 `tower_destroyed`），若 `updateHUD()` 继续对 `type==='start'` 和 `type==='tower'` 写 `#announcement` 小字，会在同一时刻同时呈现大横幅与 `#announcement` 小字双报。
- **改动文件与行号**：
  - `dist/app.js` L560–563：
    - `type==='tower'` 保留 `audio.play('tower')`（防御塔倒塌物理音效）、`advanceTutorial('push')`（推塔引导推进）以及 L549 的 `#killfeed` 纯文字播报行，去掉 `announce(e.text)`。同帧 `tower` 与 `announce(tower_destroyed)` 同时到达时，由 `pendingBanner` 优先级逻辑统一渲染大横幅为唯一居中播报。
    - 移除原 `if(e.type==='start')announce('全军出击');`（`startMatch()` 仍保留 `audio.play('start')`，开局播报由 `match_start` 横幅接管）。
- **取舍与兼容性说明**：
  - 若单独运行未合并逻辑路本轮改动的老版 `dist/sim.js`，开局与推塔期间屏幕中上不再出现旧小字 `#announcement`（推塔仍在右上 `#killfeed` 有纯文字记录与倒塌音效）；与逻辑路本轮 PR 合并后即无缝由 `match_start` / `tower_destroyed` 大横幅接管。
  - 既有视觉基线 `tests/visual-baseline/spawn.png` 与 `river.png` 原先包含「全军出击」小字；去掉后像素变化率仅 `0.46%`（`spawn`）与 `0.39%`（`river`），均值差均 `< 0.5`，远低于 `5%` / `mean < 6` 容差，未重拍基线。
  - `tests/visual.test.mjs` 原第 7 轮断言（L441–442 曾断言 `tower` 仍写 `#announcement`）已同步更新为断言 `tower` 不再写小字 `#announcement`。

### 2.4 回归测试与 4 档视口验证

- **改动文件与行号**：
  - `tests/hud.test.mjs` L152–156：`GameAudio` 单元测试扩展至全部 **16 档** `ann_*` 播报音效（含新增 5 档），验证多音合成、16 档音色签名两两唯一、静音 `setMuted(true)` 完全屏蔽。
  - `tests/visual.test.mjs`：
    - L441–442：更新 `killfeed portraits...` 用例，断言 `tower` 事件保留右上纯文字行且不再弹出 `#announcement` 小字。
    - L454–650：扩展 `announce banner` 综合回归用例至全部 **16 档**映射 key，逐一合成事件验证 5 类新 key 的 `data-key` / `title` / `sub` / `tone` / `duration` / `audio.play` 音效名（含 `super_minions` 蓝红两套文案、`epic_spawn` 巨龙/巨灵/缺名兜底、`epic_slain` 蓝红+击杀者/缺名兜底），以及 `start`+`match_start`、`tower`+`tower_destroyed` 同帧去双报与 `tower` 音效保留。
    - L675–742：4 档视口（`960×540`、`1280×720`、`844×390`、`800×600`）在同时显示 `#kill-banner` 与 4 行 `#killfeed` 的最严苛场景下，按优先级升序实测全部 5 类新横幅（`minions_spawn`、`super_minions`、`match_start`、`epic_spawn`、`epic_slain`）及 `penta_kill`/`ace` 的真实包围盒，全部在视口内水平居中，且与 `#kill-banner`、`#hero-card`、`#mini-wrap`、`#skill-controls`、`#killfeed`、`#objective`、`#scorebar`、`.hud-top-right` **零重叠**。
- **验证命令与结果**：
  - `npm run check`：通过（全部 12 个 `dist/*.js` 语法检查通过）。
  - `npm test`：**99/99 通过**（0 失败，0 跳过；耗时 897s）。
  - 5 张既有视觉基线：`title` mean 0.02 / 0.00%，`select` mean 0 / 0.00%，`spawn` mean 0.452 / 0.46%，`river` mean 0.43 / 0.39%，`dead` mean 0.485 / 0.22%。

---

## 3. 未修项（不在本轮范围）

1. **`victory` / `defeat` 横幅与 `ann_victory` / `ann_defeat` 音色**：`ANNOUNCE_PRIORITY` 已预留 `victory:100` / `defeat:100`，但终局已有结算弹窗与 `victory` / `defeat` 音效，本轮 brief 未要求纳入 `ANNOUNCE_BANNERS`。
2. **`epic_spawn` 首次刷新加长停留与小地图方位字样**：原版 `orig-ref/index.html` L8675 首次刷新时按坐标拼 `小地图上方/下方 · 别一个人去` 并切到 `hold: 4.2s`，本轮契约未传坐标且 brief 指定时长 `2200ms`，故统一采用简洁 `别一个人去` 提示与 `2200ms`。
3. **跨轨文件未触碰**：`dist/sim.js` 完全未动（由逻辑路并行修改）。

---

## 4. 待总管定

1. **`epic_spawn` 展示时长取舍**：原版 `orig-ref/game-only.js` 中 `ann_epic_spawn` 为 `len: 2.4`（`2400ms`），本轮严格按 brief 写定为 `2200ms`；若总管希望后续对齐原版 `2400ms`，只需改 `dist/app.js:306` 与 `tests/visual.test.mjs` 一处常量即可。
2. **`startMatch()` 的 `audio.play('start')` 与 `ann_match_start` 并行节奏**：合并逻辑路 `match_start` 事件后，开局瞬间 `startMatch()`（`dist/app.js:148`）仍会触发原有 `audio.play('start')`，同帧 `updateHUD()` 若立刻收到 `match_start` 还会播放 `ann_match_start`。建议合流后实听一次：若觉得双音效叠音偏满，可在下一轮决定保留 `ann_match_start` 并去掉 `startMatch()` 里的 `audio.play('start')`。
3. **旧视觉基线 `spawn.png` / `river.png`**：目前去掉「全军出击」小字后差异仅 `0.46%` / `0.39%`，全量测试零漂移通过；合流逻辑路后若开局画面改为显示「对战开始」大横幅，届时由总管统一决定是否刷新 `spawn.png` / `river.png` 基线。
