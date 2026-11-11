# 修复 Bilibili 字幕字段与权限分类

Type: task
Status: ready-for-agent

## Scope

只修改 `src/platform/bilibili.ts` 的 Bilibili 字幕目录解析与错误分类，以及本 lane 独占的字幕聚焦测试（现有 `tests/application/bilibili-platform.test.ts` 或新增同目录字幕测试）。不修改共享 ports、renderer、主进程接线或 package。

## Contract

保持 `getTranscript(video, languagePreference?, sessionContext?) -> Promise<TranscriptText>` 调用形状。兼容 `subtitle.subtitles` 和旧 `subtitle.list`；保留用户偏好、中文、英文、首个可用字幕选择顺序；所有元数据/字幕请求继续透传同一 `sessionContext`。

对调用方暴露可判别的 `BilibiliSubtitleError.kind`：`login-required`、`permission-denied`、`unavailable`、`empty`、`network`。不得把 `need_login_subtitle=true`、正文空和真实无字幕统一成“视频没有可用字幕”。不要读取或输出 Cookie/Token。

## Fixture cases

- 线上字段 `subtitle.subtitles` 成功取得正文并返回实际语言；旧 `subtitle.list` 继续通过。
- `need_login_subtitle` 返回 `login-required`。
- API 权限拒绝返回 `permission-denied`；目录为空返回 `unavailable`；正文无有效 cue 返回 `empty`；网络/非 JSON 响应返回 `network`。
- 已绑定 context 在 view、subtitle directory、subtitle body 三次请求中保持一致。
- 只验证公开 `openVideo/getTranscript` seam，不验证私有 helper。

## Done gate

聚焦字幕测试通过，`git diff --check` 通过，变更仅落在本 lane 文件；提交信息使用中文。真实目标视频只由人工验收检查，不将 fixture 结果写成目标视频已成功。

## Blockers

若 API 字段或权限语义无法从 fixture/脱敏证据判定，停止并报告；不得用 ASR、音轨下载、模型或付费服务填补缺口。
