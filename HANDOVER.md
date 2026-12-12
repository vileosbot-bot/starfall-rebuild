# r109 实时阴影+bloom · 2026-12-13
request-id: starfall-polish-r109-shadow-bloom-20261213
基线: polish-batch-20261213-0002
状态: 本地完成（DONE），待总管验收与 CI 验证。进行中：无。
范围确认: 仅修改 dist/glkit.js、dist/render3d.js、tests/render-shadow-bloom.test.mjs、docs/shots/r109-*.png、HANDOVER.md、REPORT.md；未改 dist/app.js，未操作 Git；面数预算 81732/90000 不变。
已完成:
- GAP-186 实时方向光阴影：glkit.js 新增 M.ortho、SUN_DIR、computeShadowVP（纹素对齐防抖）、SHADOW_VS/FS、sampleShadowOcc（高档 1024+5-tap PCF、中档 512、低档回退 blob）。
- GAP-189 轻量 Bloom 后处理：glkit.js 新增 POST_VS 与 1/4 分辨率提取/分离高斯模糊/ACES 护肩合成着色器；render3d.js 接入 MSAA+离屏 FBO，高档开、中/低档关（零离屏开销）。
- FPS 分级只读接线：复用 quality 与 #fps DOM 只读滞回（2s 预热、2s 降档、4s 升档），并支持 options.fps/fpsTier/shadows/bloom 与 setPostOptions()；app.js 接线缺口已记入 REPORT.md。
- 验证：npm run check 通过；渲染/地形/预算/FPS/相机相关单测 111/111 通过；Mesa OpenGL ES 3.2 实机编译链接 9/9 着色器（glGetError=0）并落盘 6 张开/关对比图至 docs/shots/r109-{spawn,tower,fight}-{on,off}.png。
下一步:
- 总管验收后由 CI 跑 visual-scenes、visual-ui、character-* 及帧耗探针。
