# 星陨打磨与交付

从 [README](README.md) 启动游戏，按 [接口约定](CONTRACT.md) 定位改动范围。当前进度见 [轮次索引](REPORT.md) 和 [交接](HANDOVER.md)。

1. 每轮用唯一的 `request-id` 关联任务、分支、验证记录与 PR。先 fetch，从最新 `origin/main` 建工作分支，明确本轮差距、改动范围和验收场景。禁止直推 `main`。
2. 每次修改后跑 `npm run check`、`node tests/visual-shards.mjs` 和相关定点测试。记录基线提交、结果、跳过项及未验证环境。提交前检查文件范围，推送前同步主线，冲突无法确认时交总管处理。
3. PR 写明 request-id、改动、复现方法及验证证据。按 [CI 工作流](.github/workflows/ci.yml) 检查语法、视觉分组和两片逻辑测试。[路径规划器](scripts/ci-plan.py) 决定浏览器分片，纯文档变更可跳过浏览器。失败先读 TAP 和日志，定位后修复。
4. 打磨循环由总管从最新主线建 `polish-batch-YYYYMMDD-HHMM` 合批。PR 快车道通过后仍要等合批提交的 push 全量通过，由总管验收合并。主线前进则重新集成验证，失败则拆批定位。main push 再跑全量，部署以主线全绿为门禁。

[查看 11 月基线目标](docs/archive/Plan-baseline.md)
