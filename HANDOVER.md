# r138 HUD 反馈（已完成）

- 基线：`polish-r113-hud-guide`，未改 `dist/app.js`，未回退 r113 引导与加载，保留半透明 HUD 口径，未操作 Git。
- 改动文件：
  - `dist/hud.js`：
    1. 击杀/助攻播报串行队列（`createKillBannerQueue`、`killBannerEntry`、`PERSONAL_BANNER_MS=1600`，`orig-ref/index.html` ~1638100 `D$`）：同帧/连续击杀、助攻（`助攻 · ...` + `.is-assist`）与首杀按序 FIFO 播放不重叠，通过 `killBanner`/`hudState` 同步驱动并配定时器推进；玩家阵亡粘性横幅继续由 `app.js` 拥有并暂停个人队列，胜负终局即时清空；与 `#announce-banner-wrap` 维持现有纵向错开，不破坏 `visual.test.mjs` 同步断言。
    2. 伤害数字聚合与衰减（`createDamageFloats`、`installDamageFloats`，`orig-ref/index.html` ~923819 `Ez`）：同源同靶同类型同暴击 0.301s 连击及 0.75s 同值跳伤聚合、坐标跟随、独立存活（普通 0.95s / 暴击 1.15s）不随首跳过期回落，自然进入末段淡出；幂等挂接 Canvas2D `_drawFloatingTexts` 与 WebGL3D `_overlay`，不修改原始 `world.effects`。
    3. 技能冷却完成闪光（`SKILL_READY_FLASH_MS=460`，`orig-ref/index.html` ~1603300/1612900）：Q/E/R/闪现/疗伤由冷却边沿触发 `.is-cooldown-ready` 并在 460ms 后清理；排除回城，阵亡/锁定/重冷却/终局立即清理。
    4. 血条受击白闪与延迟条（`HEALTH_TRAIL_DELAY=.32`、`HEALTH_TRAIL_RATE=.9`、`HIT_FLASH_MS=140`，`orig-ref/index.html` ~916700 `stateOf/advance`）：受击白闪 `#health-bar.is-hit-flash` 脉冲 140ms 自动清理；延迟条 .32s 停留、连击重置停留、常数+比例指数追齐、回血即时对齐。
  - `dist/hud.css`：在尾部竖屏 `@media` 之前补齐 `.kill-banner.is-personal`/`.is-assist`、`.hc-bar.hp.is-hit-flash::before`、`#health-trail`、`.sk.is-cooldown-ready` 动效与 `prefers-reduced-motion` 降级，半透明口径不变。
  - `tests/hud-health.test.mjs`：同步原版延迟条常量、指数追齐与连击重置断言（15/15 通过）。
  - `tests/hud-feedback-r138.test.mjs`：新增 r138 四项反馈、双端飘字挂接、DOM 同步联动、CSS 位置与半透明及 r113 不回退测试（6/6 通过）。
- 本地验证：`npm run check`（15 脚本退出 0）及 13 个 HUD/飘字相关单文件测试全部通过（仅 `tips-ripple-settings.test.mjs` 1 项浏览器用例因本地无 Playwright 跳过）。全量与 visual/browser 套件留 CI。

DONE
