# r130 地图氛围 · 2026-12-13
request-id: starfall-polish-r130-map-atmosphere-20261213
基线: polish-r109-shadow-bloom
状态: DONE（步骤 5/5：实现、定点测试、Mesa ES 3.2 着色器校验、6 张开关对比图及 REPORT.md 已全部落盘验收）。
范围约束: 仅修改 dist/glkit.js、dist/render3d.js、tests/render-map-atmosphere.test.mjs、docs/shots/r130-*.png、HANDOVER.md、REPORT.md；未改 dist/app.js，未操作 Git，面数预算 <= 90000（实测 81732 / 回退 89049）零新增。
交付摘要:
- 河流水面流动与反光：GROUND_FS evalRiverAtmo（双层流动扰动法线、菲涅尔天空反射、主光双层高光、流纹与浅滩微光，uAtmo.x=0 早退）。
- 野区雾效与光照层次：GROUND_FS evalJungleAtmo + MESH_FS applyMeshAtmosphere（林冠阴影、林间漂移光斑、高度/半区雾效）+ render3d.js evaluateJungleMistPlan 零静态面数营地雾片。
- 草墙低成本顶点风摆：glkit.js grassWallWindOffset/grassWallWind（MESH_VS/SHADOW_VS 二次弯曲、行进风阵、弧长下垂与叶尖微闪，仅作用于 tuftChunks）。
- 基地光晕：GROUND_FS evalBaseGlow + MESH_FS 基地反光 + render3d.js evaluateBaseAuraPlan（蓝/红泉水与水晶脉动光环与环绕星尘，水晶摧毁后自动停发）。
- 分档与 FPS 只读接线：ATMOSPHERE_TIERS 接入 RENDER_TIERS / resolveRenderProfile / setAtmosphereOptions，沿用 #fps DOM 滞回状态机低档全关；app.js 透传与设置 UI 缺口已记入 REPORT.md。
验证结果:
- npm run check：15/15 dist/*.js 通过（退出码 0）。
- Mesa OpenGL ES 3.2（llvmpipe）：全部 9 套着色器程序编译链接通过，glErr=0。
- 单文件定点测试：13 个相关测试文件合计 120/120 通过（含 tests/render-map-atmosphere.test.mjs 6/6）。
- 截图对比：docs/shots/r130-{river,jungle,base}-{on,off}.png（1280×720）实机落盘并完成 ON/OFF 肉眼与像素差核验。
待总管/CI 接续:
- 提交/开 PR 后由 CI 运行全量逻辑、visual（核对氛围基线）、character-* 与帧耗探针；如需独立开关 UI 或直接透传 fps，后续在 app.js 侧对接即可。
