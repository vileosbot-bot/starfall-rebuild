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
