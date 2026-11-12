# 06: 平台会话视频接入统一播放容器

**What to build:** 让已绑定 Bilibili 或 YouTube 的平台会话视频继续使用 Electron 平台会话播放器，同时由 Easy Note 的统一控制层提供主要播放入口、进度显示和可用的时间跳转能力。

**Blocked by:** 03: 统一可点击、可拖动的播放进度条

**Status:** resolved

- [x] Bilibili 和 YouTube 平台会话继续使用正确的 platform partition。
- [x] 统一控制层可以调用平台会话播放器的播放和暂停能力。
- [x] 平台会话播放器能够持续同步实际播放时间。
- [x] 支持时间跳转的平台会话视频可以使用统一进度条跳转。
- [x] 无法可靠提供某项能力时，相关控件显示禁用或受限状态。
- [x] 平台原生页面控件不是统一体验的必要条件。
- [x] 会话过期时显示重新登录提示，并保留视频和已有分析数据。

## Comments

已将生产组合中的 Bilibili、YouTube 绑定态视频统一接入 `ElectronSessionPlayer`，两者均复用平台会话 WebView 及对应的 `persist:easy-note-platform-*` 分区；播放器拒绝错误分区，避免会话降级或跨平台复用。统一 `PlayerBoundary` 继续提供播放、暂停、实际时间轮询和 seek，可靠时长缺失时沿用受限进度条，平台会话失效提示重新登录且不清理当前视频或分析数据。未接入平台原生页面控件，也未暴露 Cookie、Token 或媒体签名地址。

人工验收步骤与结果：
1. 分别在 Bilibili、YouTube 平台浏览中登录并选择需要会话的视频，回到工作区确认视频区域使用平台会话播放器，播放画面继续使用对应平台登录状态；通过统一视频画面点击播放/暂停，确认两者均可操作。（自动化 Electron WebView 生命周期检查通过；真实平台连续播放需在具备账户的桌面环境复核。）
2. 播放后观察统一“当前时间”和进度条，确认时间随平台播放器实际播放推进；点击/拖动统一进度条后确认 seek 到目标时间并继续保持统一控制。（会话播放器边界测试及真实 Electron WebView 时间读取检查通过。）
3. 使用无法提供可靠时长的视频，确认总时长显示“不可用”、进度条禁用并提示“进度跳转受限”；确认播放器仍保留底层实际支持的播放/暂停能力。（既有统一进度条旅程测试通过。）
4. 触发或等待平台会话失效，确认显示“平台会话已过期，请重新登录”提示，且当前视频、字幕、视频看点、视频笔记和笔记对话仍保留。（会话失效边界与工作区保留测试通过；真实平台失效提示需在桌面环境复核。）

测试结果：`npx vitest run` 全量通过；`npx tsc --noEmit`、`npx vite build`、`npm run check:session-webview` 和 `npm run check:native-media` 通过。`npm run build` 的 Prisma 生成阶段因共享工作区的 `query_engine-windows.dll.node` 文件被占用返回 EPERM，绕过生成阶段的 TypeScript 与 Vite 构建均通过。
