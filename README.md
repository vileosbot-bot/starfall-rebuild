# 星陨战纪 · Web 复刻版

可独立运行的浏览器单机 MOBA，WebGL2 3D 画面（建不出 WebGL2 时自动回退 Canvas2D）。一名玩家与九名 AI，五位英雄，三路推进，摧毁敌方水晶获胜。支持电脑键鼠和手机触屏。

[开发与交付](Plan.md) · [模块接口](CONTRACT.md) · [近期记录](REPORT.md) · [历史归档](docs/archive/README.md)

## 立即运行

下载源码，进入仓库根目录，用 Python 3 启动本地服务。

```sh
python3 serve.py
```

Windows 可双击 `start-game.cmd`，需要已安装 Python 3。浏览器打开 `http://127.0.0.1:8080/`。也可以用任意静态服务器提供 `dist/` 目录。ES 模块需要 HTTP 服务，直接双击 `dist/index.html` 不属于支持的运行方式。

运行游戏不需要 npm、外部 CDN、后端、账号、外部图片或音频下载。WebAudio 需要首次点击后才会发声。设置、对战记录与手动存档保存在当前浏览器的 localStorage。对局中打开设置，选择“存档 / 读档”保存到 5 个档位之一。下次用同一浏览器访问同一地址，在标题页点“读档”继续。档位和读写逻辑见 [hud.js](dist/hud.js)。

## 游戏内容

下列规模取自 [sim.js](dist/sim.js) 的 HEROES、ITEMS、MAP.camps、START_GOLD 和默认 World 的实体与装备栏。

- 五位可选英雄：樊哙、程咬金、王昭君、李广、荆轲。
- 十名英雄同时参与对局；三条兵线，十八座防御塔，两个水晶，十四组野区营地。
- 十五个主动技能、英雄被动、法力与冷却、十五级成长、自动技能升级。
- 首波小兵在十秒生成，后续每三十秒一波；近战兵、远程兵、炮车及超级兵。
- 十七件装备，六格装备栏，推荐出装、手动购买、鞋类升级与六折出售。
- 普攻、技能、金币、经验、击杀助攻、阵亡复活、回城、治疗、闪现。
- 每路防御塔独立逐级解锁；任一路高地塔被摧毁后，水晶可被攻击。
- 三档 AI 难度，完整胜负流程，战况表和本机对战记录。
- 键鼠、触屏摇杆、技能拖动瞄准、小地图观察、暂停和音画设置。
- 触屏多点触控：摇杆与每个技能键各占一根手指，按住摇杆时另一指点闪现/治疗/回城/技能立即生效。
- 初始金币 300。实际时长随难度和对局变化。

## 操作

依据 [app.js](dist/app.js) 的键盘与指针事件和 [小地图逻辑](dist/minimap.js)。标题页按 Enter 进入选人，方向键切换英雄，Enter 开始。

| 操作 | 电脑 | 手机 |
|---|---|---|
| 移动 | WASD / 方向键；右键点击地面 | 左侧摇杆；点击地面 |
| 锁定敌人 | 右键或左键点击可见敌人 | 点击可见敌人 |
| 普通攻击 | 空格 | 攻击键 |
| 技能 | Q / E / R，瞄准后左击或再按同键释放，右键取消。自身技能立即施放 | 点击智能施放；拖动瞄准后松手 |
| 闪现 / 治疗 / 回城 | F / G / B | 对应通用技能键；闪现朝当前移动方向 |
| 商店 | P | 小地图下方的钱袋，或金币按钮 |
| 战况 | 按住 Tab，或战况按钮 | 战况按钮 |
| 小地图 | 左键按住或拖动观察，松开归位。右键下达移动指令 | 按住或拖动观察，松开归位 |
| 镜头归位 | C | 小地图下方的归位按钮 |
| 设置与暂停 | Esc 优先退出全屏、取消瞄准或关闭弹窗，常规对局中打开设置 | 右上角设置按钮 |

手机建议横屏。低性能设备可在设置中降低画质。默认开启新手引导与推荐出装；关闭推荐出装仅影响玩家，AI 仍正常购买装备。

## 项目结构

```text
dist/index.html     页面与可访问控件
dist/style.css      标题、选人、商店与弹窗的基础样式
dist/hud.css        3D 版标题装饰、选人台座与对局 HUD
dist/app.js         页面流程、输入、声音与模拟接线
dist/sim.js         无 DOM 的确定性战斗模拟、规则和数据
dist/render3d.js    WebGL2 3D 战场渲染器与选人台座（46° 镜头）
dist/display.js     画质分档、性能采样与全屏能力
dist/cloth3d.js     披风与挂饰求解
dist/vfx.js         战场特效与技能指示器
dist/blender-assets.js  预生成的地图资源与加载器
dist/glkit.js       矩阵、程序化几何、着色器
dist/models3d.js    程序化英雄 / 小兵 / 野怪 / 塔 / 水晶 / 场景模型
dist/minimap.js     方形小地图（两种渲染器共用）
dist/hud.js         目标横幅、波次倒计时、阵亡与击杀横幅文案
dist/touch.js       Pointer Events 多点触控摇杆与按钮
dist/render.js      Canvas2D 2.5D 回退渲染器
dist/controls.js    可见目标拾取与触屏自动瞄准
dist/portraits.js   原创 SVG 角色立绘和图标
dist/audio.js       原创 WebAudio 音效与氛围音乐
tests/              行为测试、视觉回归、多点触控用例与截图/整局模拟工具
docs/archive/       基线验证与历史报告
docs/shots/         各轮截图
serve.py            本机静态服务启动器
```

## 验证

与 [CI](.github/workflows/ci.yml) 一致使用 Node.js 24。从仓库根目录执行以下检查。完整浏览器测试需要 Playwright Core、Chromium、WebGL2 与中文字体。Linux CI 使用 Noto CJK。

```sh
npm run check
node tests/visual-shards.mjs
npm install --no-save --package-lock=false playwright-core
npx --no-install playwright-core install chromium --with-deps
npm test
```

在 `c404497` 上有 108 个 `tests/*.test.mjs` 文件。[对应合批全量 CI](https://github.com/vileosbot-bot/starfall-rebuild/actions/runs/49107832479) 的 TAP 合计 972 项，扣除两片重复执行的 2 项后为 **970 项**，含 1 项需设置 `BLENDER_BIN` 的 Blender 重建检查。视觉套件 8 项，按场景 2 项、界面 6 项分组。增加视觉用例时同步更新 [分组前缀](tests/visual-shards.mjs)，CI 检查漏选和重复。

可用 `PLAYWRIGHT_MODULE` 指向 node_modules，用 `CHROMIUM_PATH` 指定浏览器。缺少浏览器时部分用例会跳过，请核对 TAP 中的 skipped。视觉基线位于 `tests/visual-baseline/`，仅在确认画面变更后使用 `UPDATE_VISUAL=1 npm test` 并复核图片差异。

`npm run sim` 跑全 AI 与挂机模拟，`npm run shots` 将截图写入 `docs/shots/`。访问 `http://127.0.0.1:8080/?renderer=2d` 可强制使用 Canvas2D。

## 参考与还原边界

参考页面：https://sanwan.online/games/xingyun-moba/

2026-11-22 读取了该页面公开提供的前端内容、规则数据、UI 结构和可获取的标题画面。本项目独立编写应用逻辑、人物美术、音效和渲染，没有把原站应用脚本打包进交付物。

地图坐标、英雄基础属性、技能参数、装备参数及主要胜负规则按当日可见数据重建。AI 策略、寻路、部分目标选择及冲刺/跳跃的时序为独立实现，不能保证与原版逐帧相同。

画面为自写的 WebGL2 3D 渲染：战场相机俯仰角为 46°，使用程序化几何、预生成资产和着色器，不含任何原站文件。没有 WebGL2 的浏览器回退到 Canvas2D 2.5D 渲染。人物造型、光照、材质及技能特效按文字描述与抽帧取色自行实现，并非逐像素一致。原站公共留言板与访问统计未接入，本版提供真实的本机对战记录。

本版本是可玩的独立重建交付，不声称完成了像素级或帧级 1:1 验收。真实安卓/iOS 设备上的长期帧率、耗电与兼容性尚未做设备实测。
