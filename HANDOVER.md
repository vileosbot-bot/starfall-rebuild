# r115 显示分档
状态：DONE，本地交付完成。
基线：polish-batch-20261213-0002（按简报）。
交付：dist/display.js 的 resolveDisplayTier() 与 tests/display.test.mjs 定点测试。
低／中／高：DPR 上限 1／1.5／2，MSAA 0／2／4，地面细节 0／1／2。
验证：npm run check 通过，node --test tests/display.test.mjs 通过 5/5。
原版偏移和战场 DPR、实际 MSAA、地面 shader 接线缺口见 REPORT.md 的 r115 节。
