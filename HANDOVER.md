## r144 合批 0002 返工 2 · starfall-polish-r144-batchfix2-20261213
- Sun Dec 13 01:12:30 UTC 2026 已完整读取简报与交接，保留 r124，开始离线核对 river。
- 已留存五图 SHA-256，核对原 river 段与浏览器辅助函数，准备临时离线单段探针。
- Chromium 启动报 shutdown EPERM，沙箱外审批请求失败，继续核查本地离线运行配置。
- visual 语法、npm run check 通过。核对 r89 镜头与 r97 场景预算 81732 面。
- 续接已读交接、报告及完整简报。沿用已存探针，保留 r124，核查本机浏览器及五图摘要。
- 已保存五图 SHA-256。本机无现成浏览器路径，使用本地 npm 缓存离线解包 Chromium 158 和 Playwright Core 1.66。
- 系统 Node 18 不满足 Playwright 要求，已切换本机新版 Node。移除草稿中过期的 LD_PRELOAD，离线路由已加载游戏，开始单段实拍。
- 离线候选图实测 mean 33.98、bad 0.3212，水色 19.99%、绿色 31.95%、暗色 0.81%。页面错误为空，尚未写基线。
- 新旧图并排核验通过。王昭君脚点从约 y=294 下移至 341.54，蓝河、睡莲、右下石桥、岸边草丛和技能轨迹清晰，中央无遮挡。实测 46°、中心地面 (-6,-11.87)、81732 面，符合 r89/r106 镜头及 r88/r97 场景接线。
- UPDATE_VISUAL=1 仅写入 river.png，与已核图逐字节一致。另四图摘要复核通过，开始关闭更新独立复跑。
- 独立进程关闭更新复跑 1/1 通过，mean 0、bad 0。river 段与原测试逐行一致，施法、冷却、法强及购装断言通过。npm run check 和 node --check tests/visual.test.mjs 退出 0。

### r144 验收结论
- 简报基线 9849e38，CI 49049109721 两片共用 river。复现同方向大幅漂移。960×540、mage、seed 1122，镜头 FOV 32°、距离 27.5、lead −2.87。河面与出生台高度不同，脚点不能直接套用 r106 出生台的 335.28。河岸草叶、树石外形符合 grassWall、jungleTree、jungleRock 接线。未发现实现缺陷。
- 本地 Node 24.22.3，Chromium 158 单进程 SwiftShader，离线路由和 beginFrame 截图。开场短公告已淡出，左侧购鞋提示仍可见。标准浏览器两片待 CI 验证。
- 更新前五图 SHA-256，除 river 外其余四图在更新后与复跑后均通过校验。
    0c6cc2226216eb4955448ce7e1bf05b94e3642b4845de2ab6c74e192107280b4  tests/visual-baseline/dead.png
    ec6559dfe9e019b3de1277cf01e1c47bb09a2d9290551ba79307192a57766551  tests/visual-baseline/river.png
    1b20c6d6fe7fdce0e4a22b74a1c8ae667a3f04ee2114e91db604ce77461a155e  tests/visual-baseline/select.png
    ccc8725213d7c5cee084c631a24e342d12e9663d89bfbdc13d7ed87c92b6ffba  tests/visual-baseline/spawn.png
    748e1b05c69a888afa81342d12de36fede2ec37fd8e833cbf785c51d7c4a2a81  tests/visual-baseline/title.png

更新后 river SHA-256 为 aff5edf362600273ec3590be183ccaec5e5c4e34ae070ac8b3c152492cac38ac。
- 已清理上轮探针及本轮解包目录与临时文件。交付仅 river.png、HANDOVER.md、REPORT.md。保留 r124，不改 dist、测试和阈值，未操作 Git，未跑全量。

DONE

# r132 键鼠操控精细化 · 交接

- 已接手并完整读取简报与既有交接。现有交接无 r132 半成品，沿用当前基线实现继续核对。
- 原版核对已完成。键鼠逻辑在 `orig-ref/index.html` 的 `A$` 段。确认 Space/J、Q/E/R 松手施放、右键拖地 90 ms 和统一清理。原版没有独立攻击移动或停止键。现有键鼠监听在白名单外的 `app.js`，将从 `controls.js` 接入，并复用已有按键与瞄准管线。
- 已实现浏览器输入接线，初次语法检查及 controls-align 定点测试通过。接下来用独立键鼠测试验证事件阶段、模拟指令与失焦恢复。
- 无头 Chromium 在沙箱内启动时因 `shutdown: Operation not permitted` 退出，沙箱外测试的审批请求失败。改用本地 Node 事件夹具加载现有 app 输入监听与真实 World，覆盖本轮行为。
- 新增键鼠定点测试已通过，使用现有 app 事件处理器与真实 World 验证施放、节流、锁敌、方向别名、指令优先和失焦。现有 controls、controls-align、minimap-peek 和 hud-stats-lock 单文件也已通过，正在做最终复核。
- DONE · 白名单内完成 `dist/controls.js` 与 `tests/keyboard-mouse.test.mjs`。原版出处、接线取舍及浏览器验证限制已写入 REPORT。本地 `npm run check` 和六份定点单文件共 45 项通过，0 失败。未提交、未推送。

# r165 操控细节第二批 · 交接（2026-12-13 UTC）

请求 `starfall-polish-r165-controls-detail2-20261213`，基线 `polish-r132-controls`。已按续跑简报读取交接与报告，保留原有 r165 报告条目并续写。

- 原版已通过本地只读 `orig-ref/index.html` 核对。A$ 内 T/E @1652640/@1652905、C @1653416、rt @1654106、st @1655149、键盘与清理 @1657810–1661400。r122 的完成实现来自本地 r122 工作区。
- `dist/controls.js` 完成键鼠与触屏技能瞄准占用、取消、冲突提示及 HUD 普攻长按仲裁。保留 r132 的物理键位、松键或左键确认、右键拖地节流及 Space/J 连发。
- `dist/touch.js` 恢复 r122 触点起摇、14% 渐进死区、12 CSS px 技能拖拽阈值、1.2 倍取消圈及独立摇杆捕获。进死区、松手、取消和失去捕获同步为零方向与回中；旧对局的按压不会补发技能。
- `npm run check` 通过。逐文件定点共 59 项通过、0 失败；touch 的两项现有 Chromium 用例因浏览器启动失败跳过。混合输入、第三指取消、摇杆回中和冲突提示通过 Node 事件级用例。
- 仅改 `dist/controls.js`、`dist/touch.js`、`tests/controls-align.test.mjs`、`tests/keyboard-mouse.test.mjs`、`HANDOVER.md`、`REPORT.md`。未操作 Git，未跑全量、visual 或 character 套件。

DONE
