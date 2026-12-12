# r100 音频交接

- GAP-365 两层共用 musicGain 的一次播报 duck。队列入口 dist/app.js:649。原版已有引用 Ny.duck @92606。
- GAP-129 对局旋律、鼓组独立增益，共用 108 BPM 调度。audio.setBattleMusicMix({exploration,battle}) 接口默认保留原混音。
- 接线位于 dist/app.js:1298、1339 每次 world.step 后。按台账和原版计算增益再传入。未改受保护文件。
- 工作区缺 GAP-129 台账和 orig-ref。情绪升降条件、官方分层目标、出处偏移及情绪边界测试待补。
- npm run check、audio-layers 3/3、audio-spatial 17/17、audio-variant 10/10。旧 audio-music 8/9，本机 Node 18 不支持 import.meta.dirname，CI 用 Node 24。
