# r147 地图细节第二批 · 2026-12-13
request-id: starfall-polish-r147-map-detail2-20261213
基线: polish-r130-map-atmosphere
状态: DONE（步骤 5/5：实现、定点测试 126/126、Mesa ES 3.2 着色器校验、6 张对比图肉眼复核及 REPORT.md 均已落盘验收）。
范围约束: 仅修改 dist/glkit.js、dist/render3d.js、tests/render-map-detail2.test.mjs、docs/shots/r147-*.png、HANDOVER.md、REPORT.md；未改 dist/app.js，未操作 Git，面数预算 <= 90000（实测 87192 / 无资产回退 89791）。
交付摘要:
- 河道桥面与岸线细节：中路石桥低矮栏板/青铜压顶/四角晶石灯柱/中跨柱/分水墩/桥面石纹与中央星纹贴花、河端石护缘、两岸苔藓河石/系泊桩/风摆芦苇香蒲及 GROUND_FS evalBridgeAndShoreDetail（1448 面）。
- 草墙层次与野区小径贴花：22 处草丛深翠底层蕨类+外缘渐降草裙+淡色野花芽点（全带 >=2.0 风摆通道，1338 面）；沿 12 条营地小径与河口通道铺设避墙/避营地五芒星的踏脚石、碎砾与门槛弧及 evalGrassAndPathDetail（984 面）。
- 基地建筑装饰细节：蓝红基地对称泉水火盆柱廊/角落高碑/贴墙台基、水晶 4 座阵营旌旗方尖碑、三路守门灯柱、广场装饰环/门槛贴花及 evalBasePlazaDetail（1690 面）。
- 低档可关与预算守卫：MAP_TRIANGLE_BUDGET(90000)、MAP_DETAIL_TIERS 接入 RENDER_TIERS / resolveRenderProfile / setMapDetailOptions，low 档与只读 FPS<30 全关；_buildMapDetails 独立于 _buildScenery 并自动按剩余预算切紧凑档。
验证结果:
- npm run check：15/15 dist/*.js 通过（退出码 0）。
- Mesa OpenGL ES 3.2（llvmpipe）：全部 9 套着色器编译链接通过，glErr=0。
- 单文件定点测试：14 个相关测试文件合计 126/126 通过（含新增 tests/render-map-detail2.test.mjs 6/6）。
- 截图对比：docs/shots/r147-{river,jungle,base}-{on,off}.png（1280×720）实机落盘并完成 ON/OFF 肉眼与像素差核验。
待总管/CI 接续:
- 提交/开 PR 后由 CI 运行全量逻辑、visual（核对地图细节基线）与 character-* 全套；如需独立开关 UI，后续在 app.js 对接 setMapDetailOptions 即可。
