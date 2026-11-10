# 09: YouTube 接入通用视频分析

**What to build:** 将 YouTube 字幕接入已经完成的视频分析流程，使 YouTube 视频也可以生成与 Bilibili 一致的视频看点和视频笔记。

**Blocked by:** 06: YouTube 公共视频垂直切片；08: Bilibili 视频分析：字幕到看点和视频笔记

**Status:** resolved

- [x] YouTube 字幕可以进入统一的视频分析流程
- [x] YouTube 视频可以生成视频看点和视频笔记
- [x] YouTube 看点时间戳可以驱动播放器跳转
- [x] YouTube 生成结果包含与 Bilibili 一致的笔记结构
- [x] 工作区界面不暴露平台差异
- [x] YouTube 字幕异常时显示明确错误

## Answer

已将 YouTube 字幕接入与 Bilibili 共用的应用级视频分析用户旅程：YouTube 字幕会进入统一 AI 分析边界，一次生成视频看点和结构化视频笔记，看点时间戳可驱动受控播放器跳转。新增应用级测试覆盖 YouTube 成功分析、统一笔记结构、字幕传递、时间戳跳转，以及无字幕时的明确错误；Bilibili 原有分析旅程保持通过。
