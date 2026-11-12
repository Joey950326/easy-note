# 04: Bilibili 直接媒体接入统一播放容器

**What to build:** 将可安全获取直接媒体地址的 Bilibili 视频接入 Video.js 和统一播放容器。保留现有主进程媒体桥、Range 请求、平台会话分区、opaque 媒体句柄和安全错误边界。

**Blocked by:** 02: 直接媒体 Video.js 播放适配器；03: 统一可点击、可拖动的播放进度条

**Status:** resolved

- [x] Bilibili 直接媒体可以在统一视频区域播放。
- [x] 播放、暂停、当前时间、总时长和时间跳转行为正常。
- [x] 媒体句柄在切换和关闭时被释放。
- [x] Range、媒体响应和现有平台会话安全边界保持有效。
- [x] 权限拒绝、媒体地址失效、网络失败和不支持媒体显示明确错误。
- [x] 不支持的 DASH 分离流或 DRM 不被伪装成可正常播放。
- [x] 测试和错误信息不包含 Cookie、Token 或其他认证信息。

## Comments

已将无平台会话的 Bilibili 公共视频接入主进程媒体桥和 Video.js 直接媒体适配器：渲染层只接收 `easy-note-media://` opaque 地址，媒体解析、会话分区、Range 和 CDN 响应头仍由主进程处理；绑定平台会话的视频继续使用原 Electron 会话播放器。切换、卸载和关闭会释放 Video.js 实例及媒体句柄；权限、网络、地址失效、DASH 和 DRM 错误均转换为公开中文提示。

人工验收步骤与结果（替身验收）：使用媒体桥和 Video.js 替身加载 Bilibili 公共视频，确认统一视频区域可挂载、播放、暂停、读取时长、时间更新和 seek；结果通过。连续加载第二个视频并关闭播放器，确认第一个和第二个 opaque 句柄均调用释放；结果通过。让替身返回 Range、权限拒绝、网络失败、过期地址、DASH 和 DRM 响应，确认界面错误不包含媒体 URL、Cookie、Token 或内部堆栈；结果通过。使用绑定会话上下文加载时确认仍路由到 Electron 平台会话播放器；结果通过。真实 Bilibili/CDN 连续播放、声音解码和 seek 未在本环境执行，需发布前人工复验。

集成验收命令记录：`npm test -- --run`（20 个文件、308 个测试通过）、`npx tsc --noEmit`、`npx vite build`、`npm run check:native-media` 和 `npm run check:session-webview` 均通过。`npm run build` 的 Prisma generate 因 Windows 文件占用失败：`EPERM` 重命名 `node_modules/.prisma/client/query_engine-windows.dll.node.tmp29280` 到 `query_engine-windows.dll.node`；未能进入后续 tsc/Vite 步骤。
