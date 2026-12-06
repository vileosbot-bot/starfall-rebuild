# 星陨打磨第 15 轮报告：背景音乐做厚并默认响（反馈 03 第 3 项）

- request-id：`starfall-polish-r15-audio-20261206-01`
- 分支：`polish-r15`（基线 `main ba025ae9`，全量测试基线 149 项）

## 一、复用与原版出处

所有音乐数据均照抄自原版只读参考 `/home/hatch/workspace/goals/1-1/tracks/visual-refine-01/orig-ref/game-only.js`（未进 Git，未引入任何音频文件），并已通过脚本与单元测试逐项核对一致：

- **MIDI→频率换算 `midiToFreq`**：对应原版 `It`（偏移 `8163`，`440 * 2^((n-69)/12)`）。
- **16 小节和弦进行 `CHORD_PROGRESSION`**：照抄原版 `aT`（偏移 `95806`，16 项 `{bass, pad}`）。**取舍**：标题轨与对局轨共用 `aT`，保持主标题与对局一致的主题母题，避免维护两套和声与旋律表，同时通过对局提速（66 BPM 八分音符 → 108 BPM 十六分音符）与对局专属鼓组（kick/snare/hat）形成明显情绪递进。
- **48 音旋律表 `MELODY_NOTES`**：照抄原版 `oT`（偏移 `96265`，48 项 `[step, midi, dur, vel]`），偶数循环 bell（triangle 原音高）、奇数循环 flute（sine 低八度），音量克制不盖过 pad 与低音。
- **琶音模式 `ARP_PATTERNS`**：照抄原版 `I1`（偏移 `96933`，3 组 8 步索引轮换），`pad` 音 +12、八分音符步进、强弱交替（0.55 / 0.38），自第 5 小节（及第 2 循环起全小节）加入。
- **步进调度 / 空间感 / 闪避 / 双轨切换**：
  - 步进器参考原版 `fm`（偏移 `93519`）、标题轨 `lT`（偏移 `96992`）、对局轨 `gT`（偏移 `99930`），沿用 `AudioContext.currentTime` + 渲染循环 `update()` 驱动（100ms lookahead，不另起 `setInterval`）。
  - 标题轨 `60/66/2` 秒（66 BPM 八分音符），含 pad、低音（起拍 7 步 + 奇数小节第 5 拍五度半力度）、琶音、bell/flute 轮换旋律及确定性 LCG 17% 星光点缀，**零鼓点**。
  - 对局轨 `60/108/4` 秒（108 BPM 十六分音符），在完整保留和声/低音/琶音/旋律的同时加入鼓点：kick（每拍 `150→50Hz` sine 0.18s）、snare（第 2/4 拍中频 bandpass 1600Hz noise 0.12s + 鼓腔）、hat（八分音符偏置 + 轻量十六分幽灵拍 highpass 7000Hz+ noise 0.03–0.045s）。
  - **空间感取舍**：参考 `fm` 反馈延迟链路，在 `musicGain` 后并联单路 `DelayNode`（延迟时长随曲速自动适配附点八分音符：标题 `0.68s` / 对局 `0.42s`）→ `2600Hz` 低通 → 反馈 `0.30` / 湿声 `0.22` → `master`；相比 2.4s `ConvolverNode` 卷积混响省去脉冲内存与卷积开销，且在无 `createDelay` 的精简桩上优雅降级。
  - **闪避（`duck`）**：参考 `Ny.duck`（偏移 `92606`），在 `ann_*`、`kill`、`tower`、`victory`/`defeat` 触发时通过 `musicGain.gain.setTargetAtTime` 将音乐压低 35–40%（`0.04s` 响应），短暂停留后在 `0.35s` 内平滑恢复。
  - **双轨切换**：`setTrack('menu' | 'battle')` 对当前活跃音乐声部做约 `0.3s` 淡出并对新轨做 `0.3s` 淡入交叉切换；开局切对局轨，返回标题即时切回标题轨，结算页在胜/负音效播完后（2.2s / 1.8s）自动切回标题轨（提前点返回标题/再来一局立即取消定时器并切轨）。
  - **默认响与用户选择保护**：`DEFAULT_SETTINGS.music` 与 `GameAudio.musicEnabled` 默认改为 `true`；已存设置仅在 `saved.music` 缺失时取默认值，显式关过（`false`）保持关闭；标题屏首次点击/按键即解锁音频；重新开启音乐或将音乐音量从 0 调回正值时自动对齐当前小节起拍立即发声。

## 二、改动量（实测）

| 文件 | 改动说明 | 变更量 |
| --- | --- | --- |
| `dist/audio.js` | 新增 `midiToFreq`、`CHORD_PROGRESSION (aT)`、`MELODY_NOTES (oT)`、`ARP_PATTERNS (I1)`、`TRACK_CONFIG`、步进音乐调度器、双轨 `setTrack()` 交叉淡入淡出、`DelayNode` 反馈延迟、`duck()` 闪避、`_noise` 支持 `music` 总线与滤波器类型、`musicEnabled` 默认 `true` | `+295 / -17`（总 500 行） |
| `dist/app.js` | `DEFAULT_SETTINGS.music` 由 `false` 改为 `true`（保留已有用户关闭选择）、首次 `pointerdown`/`keydown` 解锁音频、设置页背景音乐文案更新、开局切 `battle` 轨 / 返回标题与胜负结算播完切回 `menu` 轨 | `+13 / -8`（总 845 行） |
| `tests/audio-music.test.mjs` | 新增音频与 BGM 回归测试（7 项：原版 `aT/oT/I1` 逐项比对、双轨步长、标题/对局 16 小节调度与鼓点隔离、默认开启与开关/零音量抑制、大音效闪避与延迟/切轨接线、`app.js` 默认设置与切轨契约） | 新增 358 行 |
| `tests/hud.test.mjs` | 更新旧测试中硬编码“单次 `update()` 生成 8 个振荡器”断言以匹配新步进器，保留三路独立与零音量隔离检查 | `+5 / -5` |
| `tests/visual.test.mjs` | 仅更新 `settings r11` 测试中 5 处旧 `music: false` 默认设置断言为 `true`，**未改动任何视觉阈值** | `+5 / -5` |

## 三、测试结果（实测）

| 命令 | 项数 | 通过 / 失败 | 耗时 |
| --- | --- | --- | --- |
| `npm run check` | 12 个 `dist/*.js` 文件语法检查 | 全部通过（exit 0） | < 1s |
| `node --test tests/audio-music.test.mjs tests/hud.test.mjs` | 22（新增 7 + 既有 15） | 22 通过 / 0 失败 | 22.37s |
| `npm test`（全量） | 156（基线 149 + 新增 7） | 156 通过 / 0 失败 / 0 跳过 | 17m22s（1041.23s） |

## 四、跳过 / 未检查

- 未实现可选加分项“张力（tension）explore/combat 双层交叉淡入淡出”（简报明确标注可选，不硬塞）。
- 未在真实扬声器环境下人工试听人耳响度，混音电平与波形/频率/时值通过 Web Audio 节点参数与模拟测试验证。
- 未执行任何 Git 提交/推送/分支操作（按简报禁区仅改动工作区文件）。

## 五、风险

- **无真机人耳听感校验**：当前各声部增益（pad `0.052`、bass `0.16`、arp `0.042–0.061`、melody `0.04–0.08`、kick `0.22`、snare `0.11`、hat `0.022–0.052`、delay wet `0.22`）按压缩器 `-18dB` 与三路总线比例推算，部署后建议真机听一次主菜单与对局切换平衡，如需微调仅改 `dist/audio.js` 常量即可。
- **结算自动切轨定时**：结算页在播放 `victory`/`defeat` 后分别等待 `2.2s`/`1.8s` 切回标题轨，若浏览器主线程卡顿可能导致切轨略有延迟（提前点击返回标题或再来一局会立即取消定时并切轨，无泄漏）。

## 六、捷径账本

1. **和声共用 `aT`**：对局轨复用标题轨 `aT` + `oT` + `I1` 而未另接原版对局独立表 `dT`/`hT` 与 tension 双层——原因：简报允许二选一且统一主题更稳健，后续如需对局独立和声表可直接扩展 `TRACK_CONFIG` 与 `_stepMusic`。
2. **反馈延迟替代卷积混响**：用单路 `DelayNode` + `2600Hz` 低通反馈（0.30）+ 湿声（0.22）替代原版 2.4s `ConvolverNode`——原因：简报明确允许二选一，零卷积 CPU/内存开销，且兼容 `tests/hud.test.mjs` 的精简 `FakeAudioContext`。
3. **无立体声声像拆分**：复用现有 `_tone`/`_noise` 统一路由到 `musicGain`（保持 `osc -> env -> musicGain -> master` 与既有测试兼容），未新增 `StereoPannerNode` 乒乓声像——原因：在不破坏现有 `GameAudio` 公开结构与测试前提下最简达成空间感。
4. **更新既有旧断言**：修改了 `tests/hud.test.mjs`（5 行）与 `tests/visual.test.mjs`（5 行）中针对旧 8-osc 和弦 pad 与旧 `music: false` 默认值的过期断言——未改动任何视觉对比阈值或业务模拟代码。
5. **未做播报短句 `DS`**：遵循简报范围，保持现有 `ann_*` 播报合成不变，仅叠加 `duck()` 闪避。

DONE
