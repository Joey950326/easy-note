# 实现 Bilibili 绑定态纯媒体播放器与主进程媒体桥

Type: task
Status: ready-for-agent

## Scope

新增独立的 Bilibili 绑定态播放器模块（建议 `src/platform/bilibili-session-player.ts`）和主进程媒体桥模块（建议 `electron/media-bridge.cjs`），并为它们新增独立聚焦测试。不得修改 `src/platform/bilibili.ts`、`src/application/ports.ts`、`src/platform/video-player.ts`、`src/renderer/*`、`electron/main.cjs`、`electron/preload.cjs`、package 或通用应用旅程测试；共享接线由 integration lane 独占。

## Contract

媒体模块接收 `VideoReference`（至少含 `platformVideoId/platformContentId`）和 `PlatformSessionContext`，不接收 Cookie/Token。`open` 返回不含凭证的短时 opaque `handle`/应用内媒体地址和 `sourceKind: 'muxed'`；`close` 释放句柄。播放器通过 `PlayerBoundary` 的 load/play/pause/seek/currentTime/duration/onTimeUpdate/mount 行为暴露能力。

主进程桥在指定 `persist` partition 内解析播放地址，并对应用媒体请求转发必要 Range 与媒体响应头；Cookie、Referer、短时签名只留在主进程/平台会话边界。错误可判别为 `login-required`、`permission-denied`、`network`、`unavailable`、`expired-url`、`unsupported-media`、`drm-unavailable`。

第一切片只承诺能直接播放的 muxed 媒体。只有分离 DASH 且没有内部复用方案时，必须拒绝为 `unsupported-media`，禁止静默无声播放；不得绕过 DRM、会员或地区限制。

## Fixture cases

- fake partition session 返回可播放 muxed 媒体；原生 `<video>` 可挂载并支持播放、暂停、声音、seek、duration、timeupdate。
- Range 请求和必要响应头被转发，句柄过期后不再服务媒体；断言输出中没有 Cookie/Token。
- 登录要求、权限拒绝、网络失败、短时 URL 失效、分离 DASH、DRM 拒绝分别产生对应分类。
- 测试只经过播放器/媒体桥公开 seam，不检查内部协议实现细节。

## Done gate

播放器和媒体桥聚焦测试通过，媒体模块不创建详情页 WebView，`git diff --check` 通过，变更只落在 lane 独占文件。真实 CDN、目标视频和用户会话由人工验收，不下载媒体到仓库或安装模型。

## Blockers

若平台只提供无法安全复用的 DASH、DRM 或权限受限地址，保留明确失败分类并停止扩展；不得用网页裁剪、隐藏详情页、ASR 或收费服务替代纯视频方案。
