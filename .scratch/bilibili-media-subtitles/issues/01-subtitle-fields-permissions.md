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

## 实现状态

- [x] `subtitle.subtitles` 与旧 `subtitle.list` 字段兼容，保留用户偏好、中文、英文、首个可用字幕选择顺序。
- [x] 通过脱敏 fixture 覆盖 `need_login_subtitle`、权限拒绝、目录为空、正文为空、网络/非 JSON 响应，并暴露 `BilibiliSubtitleError.kind`：`login-required`、`permission-denied`、`unavailable`、`empty`、`network`。
- [x] 复用同一 `sessionContext` 到元数据、字幕目录和字幕正文请求（已有聚焦测试覆盖）。
- [ ] 目标视频登录态及真实平台字幕：已由独立验收 worker 执行但 BLOCKED；目录实际返回中文 AI 字幕且未提示需登录，正文请求因真实 `/bfs/ai_subtitle` 路径不在候选允许集合而未验证；不能据此断言正文成功或视频无字幕。
- [ ] renderer 文案与应用接线：未执行，属于 integration lane。

独占改动：`src/platform/bilibili.ts`、`tests/application/bilibili-platform.test.ts`。
公开接口：`BilibiliPublicPlatform.getTranscript(video, languagePreference?, sessionContext?) -> Promise<TranscriptText>`；字幕失败抛出带公开 `kind` 的 `BilibiliSubtitleError`，中文消息契约为登录“Bilibili 字幕需要登录或当前会话无权访问”、权限“Bilibili 字幕访问被拒绝”、无目录“视频没有可用字幕目录”、空正文“Bilibili 字幕正文为空”、网络“Bilibili 字幕网络请求失败”。

验证命令：`npx vitest run tests/application/bilibili-platform.test.ts`、`npx tsc --noEmit`、`git diff --check` 均通过。工作树：独立 worktree `C:/Users/Joey/wt/easy-note/pi-worktree-3b14fc93-dafc-4792-8711-2823053e7812-s0-0`；分支：`pi-subagents/subtitle-implementation-3b14fc9-4c42-s0-t0`。
