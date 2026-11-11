# Bilibili 字幕与纯媒体集成记录

日期：2026-11-11

## 已纳入组件

- 字幕 lane：`50a5dade84f59da7c92c578fe91a88e021d6c308`（本 worktree 实际纳入提交：`3d7760c`）。
- 媒体边界修复：`7319aaa0a21797485d830fbde6c0c6158b7c04fe` 的等价 cherry-pick `d11568d`（本 worktree 实际纳入提交：`3276c3c`）；未重复应用 `7319aaa`。
- 原生媒体验收增强：`cf241bde4014e44d4278e18a173e0c8955789ead`（本 worktree 实际纳入提交：`7a4c182`）。
- 本次 integration 修复：`electron/main.cjs` 接入 `createPlatformRequestPolicy().fetch(...)`，并收窄媒体窗口边界；完整提交号以最终报告为准。
- 基线：`a353aa37fd880038c7df62e0520be5f3855e6fda`

## 本次接线

- Bilibili 绑定态选择 `BilibiliSessionPlayer`，渲染区只挂载原生 `<video>`；YouTube 会话仍保留原 `ElectronSessionPlayer`。
- 新增 `easy-note-media` opaque 协议和 `media:open/close` IPC。媒体解析、Cookie、Referer 和 Range 请求留在主进程，同一 Bilibili persist 分区复用；renderer 只收到 opaque handle/地址及安全错误分类。
- `PlayerBoundary` 增加可选 `close()` 生命周期；切换、卸载和窗口关闭释放媒体句柄。
- 字幕错误按登录/权限、目录不可用、正文为空、网络失败显示；字幕失败不阻断已加载视频。
- `main.cjs` 现在先按认可 host/path 判定 `api`/`page`/`subtitle`，再调用策略的逐跳手动重定向 fetch；阻断错误只返回公开 kind，且过滤 renderer 传入的 Cookie/Authorization 类请求头。
- 主应用禁止 `window.open` 派生非授权窗口；媒体 smoke 的同源非 owner 使用隔离 session，实际 Electron Request 仅观察到 `initiatorOrigin`/`referrer`，未人为添加 `webContentsId`。

## 自动化/构建证据

- [x] A 红→绿：接线前不受支持 CDN URL 会进入 session fetch；接线后 `tests/application/platform-browser-main.test.ts` 断言公开 `blocked-request` 且 fetch 次数为 0；认可页面 401 不误标记过期。
- [x] B 红→绿：原始 smoke 曾 `metadata/progress/pause/seek/audio` 全成功但 `untrustedStatus=1`；修复后 `npm run check:native-media` 使用临时 profile、ffmpeg 本地 muxed 样本和实际 `file://` 页面，通过 `metadata=true progressed=true paused=true seeked=true audioOutput=true released=true untrustedStatus=0`。
- [x] `npm test -- --run`：13 个文件、103 个测试通过。
- [x] `npm run build`、`npx tsc --noEmit`：Prisma、TypeScript、Vite 通过。
- [x] `npm run check:session-webview`：通过（保留既有会话生命周期基线）。
- [x] `npm run build:electron`：Windows x64 unpacked 构建通过；`npm run check:packaged-prisma` 通过。
- [x] `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/check-exe-startup.ps1 -ExecutablePath "dist/win-unpacked/Easy Note.exe"`：EXE 启动 smoke 通过。
- [x] `npm run package:win`：NSIS 生成成功，包路径 `dist/Easy Note Setup 0.1.0.exe`。
- [x] 集成 fixture：绑定态 `<video>`、opaque 句柄切换释放、字幕登录提示、平台安全策略接线通过。

## 待后续独立 worker

- [ ] 真实目标视频 `https://www.bilibili.com/video/BV1cr476pETN` 的登录态字幕、声音、暂停、seek、timeupdate 和媒体权限人工验收：`pending/blocked`；本次未读取认证存储、不读取或输出 Cookie/Token。
- [ ] 已安装版本更新、既有笔记/绑定保留：`pending/blocked`；本次仅完成 unpacked EXE 启动 smoke 与 NSIS 生成，未安装更新。
- [ ] 真实 CDN 短时 URL、分离 DASH、DRM 和会员/地区权限行为：fixture 已分类，真实平台验证留后续；不支持项不得静默降级为详情页。

## 安全边界

未引入 ASR/OCR、模型下载、额外音轨下载、媒体落盘、收费调用或权限绕过；工作区未读取真实 `.env` 或认证存储。
