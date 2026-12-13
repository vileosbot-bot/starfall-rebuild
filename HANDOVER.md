# r140 技能特效精细化 · DONE
请求 starfall-polish-r140-vfx-detail-20261213，基线 polish-r121-vfx-events。
- 在已落盘实现和八条用例上续跑完成。方向火花、治疗和护盾脉动、眩晕与减速粒子、英雄和小兵消散均已落盘。
- 修正延迟粒子跨帧计时、护盾环绘制寿命及绑定治疗的可见性与生命周期。粒子高/中/低上限 440/320/200。
- npm run check 通过，专项 8/8，含回归共 66 项通过。未跑浏览器、visual、全量或 character 全套。
- 本机 r121 五类专用事件缺实现，现有事件分派已保留并回归。原版出处及限制见 REPORT 末尾 DONE。
- 交付仅 dist/vfx.js、tests/vfx-detail.test.mjs、HANDOVER.md、REPORT.md。未操作 Git。
