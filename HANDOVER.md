# HANDOVER — polish-r22（高落差双星重塑：樊哙 + 王昭君）

- request-id: `starfall-polish-r22-fanhui-wangzhaojun-20261208-01`
- 分支: `polish-r22`（基线 main `9c1c074`）
- UTC 时间: `2026-12-08T10:05:00Z`
- 状态: `DONE`

## 已完成
- **樊哙（`tank`）3D/2D 彻底重塑**：移除维京角盔/护鼻条/短锤/平板钢盾与 2D 长戟/椭圆盾；按原版 `DU/de/zU/FU/UU` 重塑魁梧骨架（半肩宽 `0.47`、世界高 `3.799` 全场最高、头身比 `1:3.97`、腿占比 `36.5%`）、玄铁 4 层札甲与方片披膊、赤红抹额 + 6 束戟张怒发 + 7 簇络腮虬髯与八字胡、黑漆金纹双弧大盾（`1.45×0.90` 曲率 `-0.11` + `team:1` 中带，已目视修正 Z 锚点零穿模）、全长 `1.185` 汉剑；接入沉重步态、慢呼吸、三段普攻/重砸、`s1` 顶盾冲锋 `30°`、`s2`/护盾守势与 `ult` `3.4m` 跃砸。
- **王昭君（`mage`）3D/2D 彻底重塑**：移除冰蓝水晶冠/冰蓝裙/冰蓝飘带与 2D 水晶法杖；按原版 `OU/ie/BU/HU/$U` 重塑纤细骨架（半肩宽 `0.265`、髋半宽 `0.105`、世界高 `3.268`、头身比 `1:4.05`）、绛红 3 段阻尼长斗篷、雪白 9 簇毛领与毛帽箍、月白曲裾深衣（藕粉裙边+青黛镶边+双条 `team:1` 长绶带）、双层黑发髻/金步摇双垂珠/眉心花钿、胸前斜抱四弦琵琶；接入端庄小步态、待机 `2.78s` 轻拨、普攻 `-8°→+14°` 防穿模抱琴、`s1 +42°`、`s2 -16°` 与 `ult` `7Hz` 轮指（`sin(t*44)*0.035`）+ 胸腔共振 `±1.2°` + `3.6×` 琴弦高光。
- **全部回归与性能实测通过**：
  - `npm run check`：13/13 通过。
  - `tests/character-base.test.mjs`：6/6 通过（含 WebGL2 浏览器冒烟）。
  - `tests/character-heroes22.test.mjs`：5/5 通过（双英雄体型/配饰/专属姿态/防穿模/3D-2D 一致性）。
  - `tests/visual.test.mjs`：更新前记录 `title 0.069/0.00%`、`select 2.625/2.28%`、`spawn 5.342/4.86%`、`river 4.551/4.09%`、`dead 2.120/1.56%`；确认改动有意后 `UPDATE_VISUAL=1` 重生成 5 张 `tests/visual-baseline/*.png`（零阈值改动）；更新后复跑 `title 0.012/0.00%`、`select 0/0.00%`、`spawn 0.031/0.00%`、`river 0/0.00%`、`dead 0/0.00%` 及 4 档视口 `selection layout` 全部通过。
  - 10 英雄同屏 4 档视口帧耗（描边开）：`0.90 / 1.10 / 1.00 / 0.90 ms`（`321–330` drawCalls，`0` 报错）。
  - 禁区核查：仅改 `dist/models3d.js`、`dist/render3d.js`、`dist/render.js`、`tests/character-heroes22.test.mjs`、`tests/visual-baseline/*.png`、`REPORT.md`、`HANDOVER.md`；未改 `sim.js`/`vfx.js`/`portraits.js`/`visual.test.mjs`；未 commit/push/deploy。

## 进行中
- 无（全部任务已完成并落盘）。

## 下一步
- 交由评审/CI 跑全量套件并合入；第 23 轮按 `REPORT.md` §四复用原语与逆 FK 挂载范式推进荆轲 + 李广重塑。

## 关键数字
- 樊哙 `tank`: `worldH=3.799`, `bboxWorldH=4.372`, `headRatio=3.97`, `legPct=36.5%`, `shoulderX=0.47`, `tris=5784`
- 王昭君 `mage`: `worldH=3.268`, `bboxWorldH=3.583`, `headRatio=4.05`, `legPct=38.7%`, `shoulderX=0.265`, `tris=5922`
- 视觉回归（更新后）: `title 0.012/0.00%`, `select 0/0.00%`, `spawn 0.031/0.00%`, `river 0/0.00%`, `dead 0/0.00%`
- 10 英雄 4 视口中位帧耗（描边开）: `0.90–1.10 ms`（`0` 报错）

## REPORT 完成情况
- `REPORT.md` 全部五节（§一改动清单与原版出处、§二回归结果含更新前后视觉数值与帧率表、§三未做/风险、§四对第 23 轮的接口说明、§五自测核对表）已完整重写并落盘。

DONE
