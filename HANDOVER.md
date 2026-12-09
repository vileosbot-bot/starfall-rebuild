# HANDOVER — 第 24 轮（程咬金精修 + 头像/选人台三端同源收口）

- **request-id**：`starfall-polish-r24-chengyaojin-portraits-20261209-01`
- **分支 / 基线**：`polish-r24`（基线 `main e088f45`）
- **更新时间**：2026-12-08 23:54Z
- **当前状态**：DONE（第 24 轮全部目标完成，终版 `REPORT.md` 已落盘）

## 已完成
- 程咬金 3D 精修（`dist/models3d.js` + `dist/render3d.js`）：玄铁重甲 + 双面立体黄铜圆护 + 护颊/护颈圆铁盔与 3 节柔性红缨 `plume0/1/2`（去刚性红球）+ 咧嘴露齿豪笑与 9 簇赤褐短须/翘八字须 + 多片战裙 + 1.86m 八卦宣花斧炙橙刃边与 2 节柔性红斧缨 `tassel0/1`；扛斧于右肩奔跑、待机拄斧、双手握柄劈砍连招（`solveLeftArmIK` 误差 `0.04m`）、`s1/s2` 与 `ult` 平抡斧 `2.4 rev/s` 高速自旋
- 2D 降级同步（`dist/render.js`）：同步红缨铁盔、双铜圆护、玄铁甲、豪笑赤褐髯与宣花斧炙橙刃边/红斧缨
- 三端同源头像与选人台收口：`HeroStage` 5 英雄专属预览站姿与轮播动作 + WebGL2 离屏 3D 头像 `renderHeroPortraits`（`dist/render3d.js`）+ `dist/app.js` 仅头像接入处 11 行接入 + `dist/portraits.js` 5 英雄降级 SVG 全量同源重绘（去除角盔/冰晶冠/紫兜帽/光头穿帮）
- 全部回归实跑通过：
  - `npm run check` **13/13 PASS**
  - `tests/character-base.test.mjs` **6/6 PASS**（36.1s）
  - `tests/character-heroes22.test.mjs` **5/5 PASS**（0.38s）
  - `tests/character-heroes23.test.mjs` **5/5 PASS**（0.31s）
  - `tests/character-heroes24.test.mjs` **5/5 PASS**（48.8s）
  - `tests/visual.test.mjs`（零阈值改动）：更新前 **8/8 PASS**（`title 0.015/0.00%`、`select 4.075/3.73%`、`spawn 1.247/1.23%`、`river 0.905/0.89%`、`dead 0.630/0.55%`）→ `UPDATE_VISUAL=1` **8/8 PASS** → 更新后复验 **8/8 PASS**（`select/spawn/river/dead` 全 `0/0.00%`，`title 0.045/0.00%`）
- 4 场景可读性抽帧（`/tmp/r24-evidence/*.png` 逐张核验通过）+ 10 英雄同屏 4 视口帧耗探针（2 轮/视口，on/off 间未调 `advance()`）：描边开启中位 **`1.20–1.95 ms`**、`drawCalls 371–410`（关闭 `199–238`）、**`0` 报错**
- 禁区核查通过：仅修改允许文件，未改 `sim.js`/`vfx.js`/`visual.test.mjs`，未提交/未 push/未动 main

## 进行中
- 无

## 下一步
- 等待总管审阅 `REPORT.md` 并走合并与 CI 全量验证

## 关键数字
- 程咬金 3D：世界高 `3.4435`（第二高）、头身比 `1:3.941`、腿占比 `38.8%`、接地 `0.0000`、顶点 `19,572 + 1,908 extras`、阵营色 `588`、6 材质齐全
- 回归：`13/13` + `6/6` + `5/5` + `5/5` + `5/5` + 视觉三轮 `8/8`；10 英雄 4 视口描边开启中位 `1.20–1.95 ms`、`0` 报错

DONE — 第 24 轮全部交付完成，终版 REPORT.md 已完整写入工作区根目录。
