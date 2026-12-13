# r115 显示分档
状态：DONE，本地交付完成。
基线：polish-batch-20261213-0002（按简报）。
交付：dist/display.js 的 resolveDisplayTier() 与 tests/display.test.mjs 定点测试。
低／中／高：DPR 上限 1／1.5／2，MSAA 0／2／4，地面细节 0／1／2。
验证：npm run check 通过，node --test tests/display.test.mjs 通过 5/5。
原版偏移和战场 DPR、实际 MSAA、地面 shader 接线缺口见 REPORT.md 的 r115 节。

# r135 显示分档细节

状态：DONE。本地实现和定点验证完成。基线为 r115 的 DPR、MSAA 与地面细节解析及 5 条测试。

接续检查：已完整重读简报和交接，确认现有源码及测试为 r115 的交付，r135 已建进度节。已定位 r115 原版出处记录，下一步查本地原版文件和现有调用点。

原版核对完成：`orig-ref/index.html` 的 `xb`、`RI.resize/render/trackPerformance`、`Qu`、`bb` 和单位描边切档已定位，偏移与实现决定见 REPORT。保留 r115 返回结构，增加动态比例、帧率控制器及独立特效配置查询。

实现已落盘：`dist/display.js` 保留原解析字段，新增 DPR 比例、完整分档特效查询和帧采样控制器。下一步补升降时序与配置定点测试。

定点测试已落盘，覆盖 DPR 乘法顺序、低档清单、半秒 FPS、完整升降阶梯、滞回与采样中断。下一步运行简报指定的两项本地验证。

首轮 `npm run check` 通过。单文件测试定位到滞回用例自身衔接时多喂了一段快窗口，已修正为明确的连续窗口序列，控制器保持原实现，下一步复测。

复测完成：`npm run check` 通过，显示单文件测试 13/13 通过。战场 DPR、采样生命周期、特效与渲染管线的接线缺口已写入 REPORT 的 r135 节。

DONE
