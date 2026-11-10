# 06: YouTube 公共视频垂直切片

**What to build:** 用户粘贴 YouTube 公共视频链接后，可以在工作区查看视频、播放视频并获取用于视频分析的字幕文本。

**Blocked by:** 04: 视频 URL 加载与受控播放器测试切片

**Status:** resolved

- [x] 可以识别有效的 YouTube 视频 URL
- [x] 可以加载视频元数据和播放器
- [x] 播放、暂停、进度调整和时间跳转可用
- [x] 可以获取带时间信息的字幕文本
- [x] 没有字幕时显示明确提示
- [x] 失效或不支持的链接显示明确错误
- [x] YouTube 视频使用与 Bilibili 一致的工作区播放边界

## Answer

已实现 YouTube 公共视频垂直切片：支持 watch、短链接、Shorts、embed 和 live URL 识别，通过可替换的 oEmbed/页面/字幕适配器加载标题、时长和带时间字幕，并使用 iframe 播放器复用统一的播放、暂停、进度和跳转边界。无字幕、失效、私密和不支持链接均显示明确错误；测试使用稳定 fixture，不依赖实时网络。
