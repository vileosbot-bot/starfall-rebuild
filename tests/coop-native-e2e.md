# 双人正式联机：原生 DataChannel 的端到端试跑

这是手动运行的诊断，不是默认 CI。需要 Node、Playwright Chromium 和（本地模式）固定版本的官方 `@trystero-p2p/ws-relay`。“功能 SSE 对照”不替代 WebRTC 测试，名称和原始证据分别标注。

```sh
npm install --prefix /tmp/starfall-rtc-test --no-audit --no-fund playwright @trystero-p2p/ws-relay@0.27.0 ws@8.22.2
export PLAYWRIGHT_MODULE=/tmp/starfall-rtc-test/node_modules
export STARFALL_RTC_DEPS=/tmp/starfall-rtc-test
/tmp/starfall-rtc-test/node_modules/.bin/playwright install chromium
node tests/coop-native-e2e.mjs /tmp/starfall-rtc-evidence auto
```

- `auto` 先尝试正式公网 Trystero 信令，再以官方 WebSocket relay 在回环端口跑本地原生 DataChannel。可单独选 `public` 或 `local`。
- `COOP_E2E_PROFILES=same-city,provincial,mobile,weak` 是默认四组。可另加 `unshaped`、`relay-extra`，或单跑 `mobile`。同城/省际/手机/弱网不是物理网络；是两侧应用排队目标区间。移动为一程 25–50 ms；弱网一程 60–90 ms，另对 ≥1024 B 原生发送调用设置 3.5% 丢弃概率，实际丢弃分母以日志为准。小控制帧不丢；因此默认脚本不复现真实 IP 丢包的 SCTP 重传行为。
- 如果云机不能形成 host ICE 候选，可先启动一个**仅绑定 127.0.0.1** 的 coturn 实例，且必须限制转发目标仅为 127.0.0.1。随后设 `COOP_E2E_TURN_PORT`、`COOP_E2E_TURN_USER` 和 `COOP_E2E_TURN_PASS`（一次性测试凭据）。例如以下命令仅用于隔离测试 namespace，绝不能部署到可达公网环境：
```sh
turnserver -n --listening-ip=127.0.0.1 --relay-ip=127.0.0.1 \
  --listening-port=43478 --min-port=49190 --max-port=49250 \
  --allow-loopback-peers --denied-peer-ip=0.0.0.0-255.255.255.255 --allowed-peer-ip=127.0.0.1 \
  --no-multicast-peers --no-tls --no-dtls --no-cli --no-tcp-relay --relay-threads=1 \
  --realm=starfall-loopback.local --lt-cred-mech --user=starfall-fixture:dot-local-test-only \
  --userdb=/tmp/starfall-loopback.sqlite --pidfile=/tmp/starfall-loopback.pid --log-file=stdout
COOP_E2E_TURN_PORT=43478 node tests/coop-native-e2e.mjs /tmp/starfall-rtc-evidence local
```
- 真实 TURN/TCP 包层的可选整形：设 `COOP_E2E_TURN_SHAPE=1`；客机到本地 coturn 的回环 TCP 增加透明转发，仅在两端已开局后按种子延迟/删除完整 TURN ChannelData 帧；不篡改 STUN、DTLS、SCTP payload，允许浏览器走自身重传。不等于移动运营商、跨省 IP 路由、真实 TURN 公网回程。
- 允许用 `CHROMIUM_PATH` 指定已安装 Chromium，用 `COOP_E2E_DIST` 指向基线/候选 dist，用 `COOP_E2E_VARIANT` 区分文件名；`STARFALL_RTC_BUNDLES` 可指向按原始 URL 缓存的两个公开 SDK 上游 bundle 文件，见 fixture 中固定 URL；未设置则从原始 URL 加载。缓存只替换精确相同的 SDK 字节，不替换协议路径。
- 日志是两独立浏览器进程真实输入、渲染、授权主机大战状态和客户端视图。软件 WebGL 压力场景使用真实引擎移动/波次 API 布置，显式的摆位调用带传送标记以不污染普通位置跳变。结算由真实胜负代码生成，但测试先准备临界塔/水晶状态，不宣称自然打完一整局。同一浏览器连接断开后才能用原身份复连；刷新不能冒充原位置。
- 实时对局 发布名义 10 Hz，另报 wall time 内真实发送/接受频率和间隔。每一输入刚好错开快照时，额外等待范围 0–100 ms（均匀相位时平均约 50 ms），之外还要算传输、编解码与播放缓存。首个本地预测位移从页面键盘事件时钟量，不等于权威响应或选中候选 RTT。软件 GPU 结果不外推真机。

### 主机画质与同机双浏览器

同机分屏自对战时，两侧共享 CPU、GPU、内存带宽和散热预算。分别记录哪侧开房、浏览器、设备、分屏尺寸、DPR、画质和 FPS，保持两侧可见。交换开房方再试，另用两台真机作对照。单机左 10 FPS、右 24 FPS 不能推断异地对战的帧率或网络情况。房主只发送世界参数快照，调低画质是为了留出主线程发包时间，不会按画布像素数节省流量。

可设 `COOP_E2E_SKIP_COOP=1 COOP_E2E_FIGHT_SNAPSHOTS=80` 跑四档 PK，保持基线和候选使用相同软件渲染环境。默认房主 Canvas2D、客机 WebGL2。每轮 raw.json 中：

- `timeline[].host.frame` 记录实际 dpr 和 hostPacing。后者的 level、renderScale 是当前档位与相对手动画质的比例。entries 按 0 至 5 档统计进入次数，不计初始档。downshifts 只计降档，transitions 含恢复。intervals、lateSends 统计有效发送间隔及其中超过 135ms 的次数。
- `totals` 在团战采样结束时记录 hostPacing、sendHz、underrunPct 和 freezeGate.maxRemoteStep。四档欠载取中位数，位移看每档普通远端移动峰值。画龄 stateAgeP95Ms 沿用 clock-pressure 的客机时钟口径，按每次绘制时已提交的两个快照插值估计呈现状态距提交的时间。只计能被包围的样本，数量见 stateAgeSamples，排除外推和启动无样本段。它不含发送到接收的网络耗时。
- 对照同一阶段的 *-host.png。若要比较细节，固定种子、镜头、世界时刻及 CSS 视口，另记录底图像素尺寸。双进程软件 GPU 负载与手机分屏仍有差异。
