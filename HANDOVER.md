状态：DONE，r93 操控侧完成（简报基线 1d98e1f）。
已完成：GAP-120 pointerPan、GAP-118 minimapMoveCommand、触屏方向锁定与取消圆区、定点测试。
进行中：无。仅改简报五文件，未操作 Git。
下一步：集成方按 REPORT.md r93 第 2、3 条接 app.js / render3d.js，全量交 CI。
待核：本机缺原版源码，曲线与触屏参数待核；取消圆区释放有效，热态仍按旧快捷条件。
关键数字：偏移 ±1，reach 时 0；右键 2；死区 .14、半径短边 × .34、拖动 >14 px。
验证：npm run check 通过；controls-align 7、controls 4、minimap-peek 5、touch 3，共 19 通过，0 跳过。
