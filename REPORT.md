# 星陨打磨第 8 轮合并后修复报告

请求编号 `starfall-polish-r8-fix-20261205-01`。已读取简报，开始复现 announce banner 用例。

## 根因复核

- `dist/sim.js:2767` 在建局时发出 `match_start`。建局和 `advance()` 都会更新 HUD。HUD 消费本批事件后显示横幅，跨批保留当前横幅的优先级。
- `match_start` 的优先级为 35，展示 2800 ms 后再执行退场计时。原来的 `resetMatch()` 仅清空声音记录，优先级 20 的 `minions_spawn` 和 30 的 `super_minions` 会被仍在展示的开局横幅压住。
- 四档视口各自建局，直接从 `minions_spawn` 开始测量，同样需要等待开局横幅退场。

## 修前复现

`node --test --test-name-pattern='^announce banner:' tests/visual.test.mjs` 命中 1 项，1 项失败，0 跳过，退出码 1。原第 618 行触发 `ann_minions_spawn: data-key` 断言，期望 `minions_spawn`，实际 `match_start`。

## 修复

仅在 `tests/visual.test.mjs` 新增四行。第 458 行等待横幅容器隐藏，第 463 行将等待函数提供给页面内的测试，第 495 行在 HUD 消费开局事件后、清空 `played` 前等待，第 678 行在每个视口首次注入事件前执行相同等待。容器在退场回调清空内容后隐藏，此时活动横幅及两个计时器均已清除，HUD 的批内候选状态也已结束。

保留所有原断言及合成事件的顺序，包括 16 个键的文案、色调、时长和音效，以及去双报、跨批打断、同批选择、自动消失和四档视口布局。等待只发生在建局准备阶段。开始修后验证。

## 修后验证

- `npm run check` 已通过，退出码 0。
- 重跑原命令 `node --test --test-name-pattern='^announce banner:' tests/visual.test.mjs`，1 项通过，0 失败，0 跳过，退出码 0，用时 196.3 秒。开局去双报段读到 `match_start`，小字提示为空；四档视口断言全部通过。
- 按简报采用单用例验证，未运行全量 `npm test`。仅修改测试与本报告，未执行 Git 操作。
