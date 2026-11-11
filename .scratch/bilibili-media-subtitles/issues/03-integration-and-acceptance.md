# 接入字幕提示、纯视频播放器与发布验收

Type: task
Status: in-progress（自动化 integration 已完成；真实目标/安装态人工验收 pending）

## Scope

仅在两条实现 lane 完成并通过聚焦测试后执行。integration owner 独占共享接线和应用测试：`src/application/ports.ts`、`src/platform/video-player.ts`、`src/renderer/main.tsx`、`src/renderer/App.tsx`、`electron/main.cjs`、`electron/preload.cjs`、必要的 `package.json`、应用旅程/发布测试和必要的 integration fixture。不得在两条实现 lane 工作期间编辑这些文件。

## 接线职责

- 将 subtitle error kind 映射为用户可理解的“需要登录/无权限、无字幕、正文为空、网络失败”文案；字幕失败不能清掉视频或已有笔记。
- 将新的 Bilibili 绑定态播放器接到现有选择器和 `PlayerBoundary`，绑定播放只挂载应用自己的 `<video>`；不再使用详情页 WebView 作为画面。
- 在 preload/main 建立最小 media bridge IPC 与同一 `persist:easy-note-platform-bilibili` 分区；renderer 不接触 Cookie/Token/API Key。
- 保持 YouTube、公共 Bilibili、现有会话生命周期基线和打包配置行为不回归。

## 自动化验收

已实际验证：

- `npx vitest run tests/application/platform-browser-main.test.ts tests/application/bilibili-platform.test.ts tests/electron/platform-request-policy.test.ts tests/electron/media-bridge.test.ts tests/electron/media-protocol.test.ts tests/application/media-subtitles-integration.test.tsx`：43 tests passed。
- `npm test -- --run`：13 个文件、103 个测试通过。
- `npm run check:native-media`：真实 Electron、临时 profile、ffmpeg 本地 muxed MP4、`file://` 页面、原生 video metadata/play/pause/Range seek/audio decode/close release 全通过；同源非 owner 隔离 session `untrustedStatus=0`。
- A 接线验证：`main.cjs` 按认可 host/path 选择 `api`/`page`/`subtitle` 并调用逐跳手动重定向策略；不支持 URL 在 session fetch 前返回 `blocked-request`，公开错误不带 URL/签名/凭证。
- B 请求边界验证：实际 Request 记录有 `initiatorOrigin` 和 `referrer`，没有 `webContentsId`；未给 Request 人为补字段，使用 session 隔离和禁止 `window.open`，未关闭 webSecurity、未泛化 ACAO。
- `npm run build`、`npx tsc --noEmit`、`npm run check:session-webview`、`npm run build:electron`、`npm run check:packaged-prisma`、EXE startup、`npm run package:win` 均通过。

运行全量 `npm test -- --run`、`npm run build`、`npm run check:session-webview`；若生成安装目录，再运行 `npm run check:packaged-prisma` 和 `scripts/check-exe-startup.ps1`。所有命令结果记录在实现提交或验收报告中。

## 人工验收

**pending/blocked，未在本 worker 执行。** 独立测试/真实目标验收 worker 应在应用平台浏览窗口登录 Bilibili，只使用干净 URL `https://www.bilibili.com/video/BV1cr476pETN`。不读取、复制或输出 Cookie/Token。检查标题/作者/时长、字幕实际状态及其权限分类；检查字幕不可用时仍能播放；检查原生 video、声音、暂停、跳转和时间同步；检查会话过期、网络失败、短时 URL、分离 DASH、DRM/会员/地区限制提示。无有效登录态或目标平台不可用时标记 blocked，不执行 ASR、音轨下载、模型安装或收费调用。

最后在已安装版本上检查启动、外部配置、SQLite、既有笔记/绑定状态保留和更新后启动；确认项目目录、日志、导出和 UI 无凭证。NSIS 产物已生成但未安装。

## Done gate

所有 lane 测试、全量测试、build/smoke 和人工步骤均有证据；真实目标视频结果脱敏且区分“成功、权限受限、无字幕、网络失败、blocked”。若发现需要扩大接口、支持 DRM/会员绕过或引入 ASR，停止并回到产品决策，不自行实现。
