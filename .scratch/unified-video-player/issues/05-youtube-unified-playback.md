# 05: YouTube 公共视频接入统一播放容器

**What to build:** 保留 YouTube IFrame API 作为公共视频的底层播放方式，但让 YouTube 视频使用 Easy Note 的统一视频区域、控制层和进度条完成播放、暂停和跳转。

**Blocked by:** 03: 统一可点击、可拖动的播放进度条

**Status:** resolved

- [x] YouTube 公共视频可以在统一播放容器中显示。
- [x] 点击视频画面可以播放或暂停。
- [x] 统一进度条显示 YouTube 当前时间和总时长。
- [x] 点击或拖动统一进度条可以请求 YouTube 跳转。
- [x] IFrame 消息来源和视频窗口校验继续有效。
- [x] YouTube 加载失败时显示明确错误，不破坏工作区已有数据。
- [x] 自动化测试使用 IFrame 替身，不依赖真实 YouTube 网络。

## Comments

保留 YouTube IFrame API 作为底层播放实现，并接入统一播放器的画面、控制和进度边界。播放器现在严格校验消息来源与 iframe `contentWindow`，仅接受可信 YouTube 来源；支持 YouTube IFrame 错误向工作区传播明确错误，关闭或切换视频时停止轮询并解绑消息监听，失败时保留当前视频和字幕工作区数据。

人工验收步骤：加载一个公共 YouTube 视频，确认视频出现在统一视频区域；点击视频画面确认播放/暂停，点击和拖动统一进度条确认时间显示与 seek 请求；发送非 YouTube 来源或非当前 iframe 的消息，确认当前时间不变化；模拟 IFrame `onError`，确认显示“YouTube 视频加载失败，请检查视频是否可播放”且视频标题和字幕仍保留；切换视频或关闭工作区后确认旧 iframe 不再产生时间更新。

验收结果：IFrame 替身自动化验收通过，覆盖统一区域加载、时间同步、播放控制、seek、来源/窗口校验、失败提示、数据保留和关闭轮询；未访问真实 YouTube 网络。
