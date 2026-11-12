# 05: YouTube 公共视频接入统一播放容器

**What to build:** 保留 YouTube IFrame API 作为公共视频的底层播放方式，但让 YouTube 视频使用 Easy Note 的统一视频区域、控制层和进度条完成播放、暂停和跳转。

**Blocked by:** 03: 统一可点击、可拖动的播放进度条

**Status:** ready-for-agent

- [ ] YouTube 公共视频可以在统一播放容器中显示。
- [ ] 点击视频画面可以播放或暂停。
- [ ] 统一进度条显示 YouTube 当前时间和总时长。
- [ ] 点击或拖动统一进度条可以请求 YouTube 跳转。
- [ ] IFrame 消息来源和视频窗口校验继续有效。
- [ ] YouTube 加载失败时显示明确错误，不破坏工作区已有数据。
- [ ] 自动化测试使用 IFrame 替身，不依赖真实 YouTube 网络。
