# en-platform

Bilibili / YouTube / common 平台与播放器适配。见 ADR 0011。

- `bilibili/` — B 站平台边界、播放器与 WBI/字幕解析
- `youtube/` — YouTube 平台边界与播放器
- `common/` — 多平台路由（`PublicVideoPlatform` / `PublicVideoPlayer`）、会话播放器、平台浏览边界等

仅依赖 `@en-app`（ports 与类型）。`src/platform/*` 为短期 re-export 兼容层。