# r122 触屏操控精细化

- 已完整读取简报及原交接，沿现有 dist/touch.js 半成品完成实现和定点测试。请求 starfall-polish-r122-touch-20261213，简报基线 polish-batch-20261213-0002。
- 原版依据在 orig-ref/index.html 的 A$ 输入段。T/E @1652640/@1652905、C @1653416、rt @1654106、st 的 pointerdown @1655149、O4 @1650760，均为零基字节偏移。
- 摇杆保留固定 HUD，战场热区内从触点起摇。14% 径向死区后渐进加速。技能超出 12 CSS px 后进入拖拽，回到门槛内保留最近有效方向。技能拖入扩大的取消圈，或由第三指点圈，可取消并保持摇杆输入。
- npm run check 通过。定点实跑 15 项通过、0 项失败。controls-align 9 项、hud-stats-lock 5 项、touch 1 项。
- 浏览器验收待可启动 Chromium 的环境复跑。touch 中 3 项、sim 中按名称选跑的键盘与双指技能项均跳过。沙箱拒绝 Chromium 的 shutdown 调用，沙箱外复跑的审批请求失败。
- REPORT.md 末尾已有本轮 DONE 汇总。实现与测试已落盘。
