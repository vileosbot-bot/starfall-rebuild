# r123 Blender 资产加载接线 · 2026-12-13
- 已接手并完整阅读简报。request-id: starfall-polish-r123-blender-loader-20261213-b。
- DONE。基线为 polish-r110-map-blender（含 r110 库存）。加载器已补清单校验、可上传实例缓冲和面数守卫，七件几何保持 r110 版本。
- 实测静态场景 85,542 / 90,000，余 4,458。建筑替换净增 244，合计预估 85,786，余 4,214。
- 便携重建入口为 `sh scripts/build-blender.sh`，使用 PATH 或 `BLENDER_BIN`。临时目录真实重建逐字节一致，超预算保留已有产物。
- `npm run check`、资产 12/12、地图 10/10、渲染 3/3 通过。
- 合并轮接线见 REPORT 末节。`_buildScenery()` 已使用草墙、岩石、树木。`_unit()` 建筑替换及 `package.json` 的 npm 别名待接入。本轮未操作 Git。
