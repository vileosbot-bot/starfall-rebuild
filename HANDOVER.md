# 第 30 轮第 8 位工人 · dead 基线 · 13:55 UTC
状态：定性和测试修法已落盘，正在定点验证。
已完成：REPORT §四已写 CI 数字、环境、冻结边界、两帧像素分区、r29/r30 站位及金币对照。仅改 visual.test.mjs 的 dead 取帧。
关键数字：同局早晚 5051 个超差像素全部在两个限时 HUD 区域；晚帧对旧图 1.318 / 0.82%。
进行中：单文件 visual regression: title 定点，输出 /tmp/r30-w8-visual.log。
下一步：核对 TAP、npm run check、复核 diff，补 REPORT 与终版交接。五张基线未动，CI 待总管开 PR。
