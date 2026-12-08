# 第 21 轮交接（终版）：角色渲染与骨骼底座升级

- request-id: `starfall-polish-r21-character-base-20261208-01`
- 分支: `polish-r21` (基线 `ba81941e`，未提交、未 push、未动 main)
- 完成时间: `2026-12-08T03:10:30Z`
- 状态: 全部完成，等待总管验收
- 改动文件:
  - `dist/glkit.js`（14-float 顶点 `aMat`、焊接平滑描边法线、屏幕恒定线宽描边 shader、7 材质分型、局部 team 通道、`uFlash`、四元数 `Q`）
  - `dist/models3d.js`（`lathe/tube/extrude/bevel`、9 环立体头脸 `buildHead`、16 段层次骨架、1:3.89–4.01 比例、独立肩宽与世界身高归一化、樊哙 3.80 全场最高、`HERO_BUILDERS(team)`）
  - `dist/render3d.js`（16 段 FK + 描边双 pass、距离驱动 2-bone IK 屈膝步态、呼吸待机、`0.16s` 二次衰减受击闪白 + `0.25s` 冷却、`stunned`/`airborne`/`1.2s` 跪倒平躺死亡、smoothstep SLERP 混合、2 节阻尼披风链）
  - `tests/character-base.test.mjs`（新增 6 项回归测试）
  - `REPORT.md`（完整终版：§一改动与原版出处、§二回归结果、§三遗留与风险、§四第 22 轮接口说明、§五自测核对表）
- 验证数字（本会话全部亲自重跑通过）:
  - `npm run check`: 13/13 通过
  - `tests/render3d.test.mjs` + `tests/character-base.test.mjs`: 9/9 通过（含 WebGL2 描边编译链接）
  - `tests/visual.test.mjs`（`visual regression` + `selection layout`，零阈值/零基线改动）: 2/2 通过（title 0.00%, select 2.28%, spawn 4.52%, river 4.10%, dead 1.37%）
  - 10 英雄同屏 4 档视口 SwiftShader 实测: 中位 `frameMs` `1.10–2.00 ms`，0 报错
- REPORT 完成情况: `REPORT.md` 全部五节已完整落盘，禁区零触碰。

DONE
