# Bilibili 纯视频与字幕权限修复执行规格

Status: ready-for-agent

## 目标与范围

本轮只处理两件事：

1. Bilibili 字幕适配：兼容线上字幕目录字段，保留已绑定的 Electron `persist` 会话，并把“需要登录/无权限、真正无字幕、正文为空、网络失败”分开提示。
2. Bilibili 绑定态播放：渲染区只挂载应用自己的原生 `<video>`，通过主进程媒体桥在同一会话分区内解析和转发媒体；不得再把视频详情页交给 `<webview>` 作为播放画面。

目标视频仅用于人工核实：`https://www.bilibili.com/video/BV1cr476pETN`。自动化测试不得依赖真实平台、真实 Cookie 或网络。

明确不做：ASR、音轨或视频下载到本地、模型安装/下载、收费服务、上传音频/视频、绕过 DRM、会员、地区或平台权限限制、输出 Cookie/Token/API Key、远程推送。

调查证据结论：该视频匿名字幕目录曾返回 `need_login_subtitle=true` 且 `subtitle.subtitles` 为空，不能据此断言没有字幕；现有绑定播放是详情页 WebView，不是纯媒体播放。登录态目标视频的字幕与媒体播放必须另行人工验收，未验证时不得写成已成功。

## 验收标准

- 字幕目录同时兼容已观察到的 `subtitle.subtitles` 与旧 fixture 的 `subtitle.list`；选择顺序仍为用户偏好、中文、英文、首个可用字幕。
- `need_login_subtitle` 或等价权限信号显示“字幕需要登录或当前会话无权访问”，不显示“视频没有可用字幕”；权限拒绝、网络失败、目录为空、正文为空均有可区分分类。
- 元数据、字幕目录、字幕正文和媒体解析均使用相同的 `PlatformSessionContext.partition`；渲染层只持有不含凭证的会话上下文或媒体句柄。
- 绑定 Bilibili 播放不加载视频详情页、不创建/显示平台网页 WebView；应用自己的 `<video>` 可播放、暂停、声音、跳转并持续同步时间。
- 优先使用能同时提供音视频的媒体表示；若响应只有分离 DASH 且实现不能安全复用，则明确显示“不支持当前分离媒体”，不得静默播放无声视频。短时 URL 失效、网络失败、权限拒绝、会话过期和 DRM 不可用要分别归类；不承诺 DRM 内容。
- 无字幕时视频仍可播放；字幕权限提示不删除当前视频、已有字幕或笔记数据。
- 自动化 fixture 覆盖上述公开 seam；真实目标视频验收只在用户已登录的应用平台会话内进行，报告脱敏结果。
- 凭证保护检查通过：不读取/打印 Cookie 或认证存储，不把 Cookie/Token 放入 renderer、DOM、错误信息、测试 fixture 或导出内容。

## 最小接口契约

### 字幕 lane

`BilibiliPublicPlatform.getTranscript(video, languagePreference?, sessionContext?)` 保持现有调用形状，仍返回 `TranscriptText`。`src/platform/bilibili.ts` 对字幕失败抛出带公开 `kind` 的 `BilibiliSubtitleError`（或等价可判别错误），最小分类为：

- `login-required`：`need_login_subtitle` 或明确的登录要求；
- `permission-denied`：平台明确拒绝当前账号/内容；
- `unavailable`：目录或正文确实没有可用字幕；
- `empty`：选中的字幕正文没有有效 cue；
- `network`：请求失败或响应不可解析。

错误必须保留用户可理解的中文 message，但 integration lane 负责最终 renderer 文案。字幕 lane 不修改 `ports.ts`、`App.tsx` 或主进程接线。

### 媒体 lane

媒体 lane 新增纯视频播放器模块及主进程媒体桥，使用以下最小契约（具体 TypeScript/CJS 载体由 lane 自己实现，integration lane 只做接线）：

- `open(video, sessionContext) -> { handle, sourceKind: 'muxed' }`：只接收 Bilibili 视频身份和 opaque 会话上下文；成功返回不含凭证的短时媒体句柄/应用内媒体地址。
- 媒体请求 `handle + Range`：主进程在对应 `persist` 分区内向平台请求，转发必要的 `Range`、`Content-Type`、`Content-Length`、`Accept-Ranges`，并在桥内处理 Cookie/Referer；不能把 Cookie/Token 回传 renderer。
- `close(handle)`：释放句柄和失效监听。
- 失败必须可判别为 `login-required`、`permission-denied`、`network`、`unavailable`、`expired-url`、`unsupported-media` 或 `drm-unavailable`。

最小第一切片只承诺平台返回可直接播放的 muxed 媒体。只返回分离 DASH 音视频时，要么在模块内部完成有声音的复用，要么返回 `unsupported-media`；不得假设原生 `<video>` 会自动把两条流合并。播放器实现通过 `PlayerBoundary` 的 `load/play/pause/seek/currentTime/duration/onTimeUpdate/mount` 行为对外工作，集成 owner 才修改共享 `ports.ts` 或选择器。

## 依赖图与接线顺序

```text
用户登录/浏览窗口
  -> persist:easy-note-platform-bilibili
  -> preload platformFetch / media bridge
  -> 主进程 session.fromPartition(partition)
       |-> bilibili.ts: 元数据、字幕目录、字幕正文
       `-> media bridge: playurl/媒体 Range 转发

bilibili.ts --(TranscriptText + BilibiliSubtitleError)--> PlatformBoundary
媒体播放器 --(PlayerBoundary 行为)--> video-player selector
PlatformBoundary + PlayerBoundary --(integration wiring)--> App.tsx
```

先决顺序：基线提交和干净工作区 -> 两个实现 lane 各自通过聚焦测试 -> integration lane 接入 renderer/ports/main/preload -> 自动化应用旅程与打包 smoke -> 真实目标视频人工验收。媒体 lane 若依赖 `bilibili.ts` 的元数据字段，只读取既有 `VideoReference.platformVideoId/platformContentId`；不得与字幕 lane 同时修改 `bilibili.ts`，由 integration owner 统一接线。

## 公开测试 seam

- **字幕 seam：** `BilibiliPublicPlatform.openVideo/getTranscript`，注入 fetch fixture；断言字段兼容、语言选择、session context 传播和公开错误分类，不断言私有解析函数或第三方调用次数。
- **媒体 seam：** 新播放器通过 `PlayerBoundary` 行为和注入的媒体桥/媒体元素 fixture 测试；断言原生 video source、播放控制、声音表示、seek、duration、timeupdate、无字幕仍可播放和失败分类。
- **主进程媒体桥 seam：** 注入 partition session、平台 playurl 响应和 Range 请求 fixture；断言凭证不外泄、Range/响应头转发、短时句柄失效与权限/网络/DASH/DRM 分类。不得使用真实 Cookie。
- **应用集成 seam：** 仅由 integration lane 修改或新增应用旅程测试，观察用户可见的字幕权限文案、纯 video DOM、控制和时间同步；不测试 React 私有状态或 IPC 调用次数。

## Lane board

| lane | 唯一文件/接口归属 | 隔离策略 | 验证门 |
|---|---|---|---|
| 字幕 | `src/platform/bilibili.ts` 的字幕字段/错误分类；`tests/application/bilibili-platform.test.ts` 或同 lane 新测试 | 不改 `ports.ts`、`App.tsx`、`main.cjs`、`preload.cjs`、`video-player.ts`、package 或通用测试 | Bilibili 平台聚焦 fixture 全绿；字段、权限、无字幕、空正文、网络和会话上下文证据齐全 |
| 媒体播放 | 新增 `src/platform/bilibili-session-player.ts`；新增 `electron/media-bridge.cjs`（或等价独立媒体桥模块）；对应 `tests/application/bilibili-session-player.test.ts` 与 `tests/electron/media-bridge.test.*` | 不改 `bilibili.ts`、`ports.ts`、`App.tsx`、`main.cjs`、`preload.cjs`、`video-player.ts`、package；通过最小媒体桥契约与已有 `VideoReference` 交互 | 播放器/媒体桥聚焦 fixture 全绿；证明原生 `<video>`、Range、Referer/Cookie 仅在主进程、muxed 音视频和失败分类 |
| integration-only | 独占 `src/application/ports.ts`、`src/platform/video-player.ts`、`src/renderer/main.tsx`、`src/renderer/App.tsx`、`electron/main.cjs`、`electron/preload.cjs`、`package.json`、应用旅程/发布测试及必要 wiring | 等两 lane 提交或 cherry-pick 后再接线；不在共享文件中与实现 lane 并行编辑；只把 typed errors 映射成 UI 文案 | 类型检查、聚焦应用测试、全量测试、build、WebView/EXE/打包 smoke；确认无详情页 WebView |

每个 lane 提交前只包含表内文件；新增文件先写入本 lane 的 issue 并说明。若发现超出表格的需求，停止并回报，不自行扩大范围。

## 人工验收（真实平台与安装版本）

### 目标视频与登录态字幕

1. 使用应用的 Bilibili 浏览窗口完成网页登录；只由应用判断已绑定，不复制、查看或输出 Cookie/Token。
2. 在工作区粘贴干净 URL `https://www.bilibili.com/video/BV1cr476pETN`，加载标题、作者、时长和视频身份。
3. 观察字幕状态：若账号有权限且平台返回字幕，显示实际语言和带时间 cue；若返回 `need_login_subtitle`/权限拒绝，显示需要登录或无权访问；若确实无目录或正文为空，显示对应分类；网络断开显示网络错误。不得把“未取得字幕”写成“确定没有字幕”。
4. 在字幕不可用时仍点击播放，确认视频不因字幕失败而被阻断；已有工作区/笔记不被清除。
5. 若登录窗口、目标视频或字幕权限不可用，记录 `blocked` 原因和脱敏平台响应类别，停止真实验收，不转而安装模型、下载音轨或调用云端 ASR。

### 纯视频和控制

1. 加载目标视频后检查视频区域 DOM/可访问 UI：应有应用自己的 `<video>`，不应有视频详情页、评论、推荐或作为画面的 `<webview>`。
2. 点击播放、暂停，确认有声音；拖动或输入时间跳转，确认当前时间、总时长和字幕/看点跳转同步。
3. 让视频播放至少 10 秒，确认时间持续更新；切换页面再返回，确认不会出现旧播放器或旧分区画面。
4. 在字幕可用、字幕不可用、会话过期/权限拒绝、网络失败四种状态分别确认提示；不能绕过会员、地区限制或 DRM。DASH 分离且不支持复用时应显示明确不支持而非无声播放。

### 凭证、已安装版本与更新

1. 检查 UI、日志、错误提示、测试输出和导出内容均无 Cookie、Token、API Key；不读取认证存储文件。
2. 在已安装版本启动应用，确认外部配置读取、SQLite 初始化和主窗口打开；运行现有 Prisma、EXE、WebView smoke 脚本。
3. 在现有安装版本上安装更新包（保留用户数据），确认应用能启动、平台绑定状态和已有笔记仍在；确认更新不会把平台会话明文写入 renderer 或项目目录。
4. 版本更新验收只验证安装/启动/数据保留，不下载媒体到项目目录、不推送远程。

### 自动化与真实验收边界

自动化只使用脱敏 fixture、伪造 partition session、确定性的本地媒体响应和无凭证的 opaque handle；真实登录态、目标视频权限、Bilibili CDN、短时 URL、DASH/DRM 和已安装更新属于人工验收。任何真实平台步骤在无法获得用户自己的有效登录态时标记 blocked。

## 风险与停止条件

- `subtitle.subtitles` 可能仍为空，或账号只得到权限提示；这不是无字幕证据。
- Bilibili 播放地址可能需要 Cookie/Referer、Range、短时签名，或只提供 DASH 分离流；媒体桥必须验证这些事实，不得承诺所有画质/会员/地区内容。
- DRM 或平台策略拒绝时只能分类提示；不得尝试绕过。
- 现有 `ElectronSessionPlayer` 是详情页 WebView 生命周期基线，不能作为纯视频实现复用或通过 CSS 裁剪冒充纯视频。
- 若 base、dirty 状态、会话分区或第三方响应形状与本规格不符，暂停 lane 开发并记录证据。
