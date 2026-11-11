# 接入字幕提示、纯视频播放器与发布验收

Type: task
Status: ready-for-agent

## Scope

仅在两条实现 lane 完成并通过聚焦测试后执行。integration owner 独占共享接线和应用测试：`src/application/ports.ts`、`src/platform/video-player.ts`、`src/renderer/main.tsx`、`src/renderer/App.tsx`、`electron/main.cjs`、`electron/preload.cjs`、必要的 `package.json`、应用旅程/发布测试和必要的 integration fixture。不得在两条实现 lane 工作期间编辑这些文件。

## 接线职责

- 将 subtitle error kind 映射为用户可理解的“需要登录/无权限、无字幕、正文为空、网络失败”文案；字幕失败不能清掉视频或已有笔记。
- 将新的 Bilibili 绑定态播放器接到现有选择器和 `PlayerBoundary`，绑定播放只挂载应用自己的 `<video>`；不再使用详情页 WebView 作为画面。
- 在 preload/main 建立最小 media bridge IPC 与同一 `persist:easy-note-platform-bilibili` 分区；renderer 不接触 Cookie/Token/API Key。
- 保持 YouTube、公共 Bilibili、现有会话生命周期基线和打包配置行为不回归。

## 自动化验收

通过 fixture 覆盖：字幕线上字段与权限提示、无字幕仍可播放、纯 video DOM 无详情页/评论/推荐、播放/暂停/声音/跳转/时间同步、会话过期/网络/权限/DASH/DRM 失败分类、凭证不外泄。测试用户可观察行为，不测试私有 React 状态、IPC 调用次数或 Prisma 查询细节。

运行全量 `npm test -- --run`、`npm run build`、`npm run check:session-webview`；若生成安装目录，再运行 `npm run check:packaged-prisma` 和 `scripts/check-exe-startup.ps1`。所有命令结果记录在实现提交或验收报告中。

## 人工验收

在应用平台浏览窗口登录 Bilibili，只使用干净 URL `https://www.bilibili.com/video/BV1cr476pETN`。不读取、复制或输出 Cookie/Token。检查标题/作者/时长、字幕实际状态及其权限分类；检查字幕不可用时仍能播放；检查原生 video、声音、暂停、跳转和时间同步；检查会话过期、网络失败、短时 URL、分离 DASH、DRM/会员/地区限制提示。无有效登录态或目标平台不可用时标记 blocked，不执行 ASR、音轨下载、模型安装或收费调用。

最后在已安装版本上检查启动、外部配置、SQLite、既有笔记/绑定状态保留和更新后启动；确认项目目录、日志、导出和 UI 无凭证。

## Done gate

所有 lane 测试、全量测试、build/smoke 和人工步骤均有证据；真实目标视频结果脱敏且区分“成功、权限受限、无字幕、网络失败、blocked”。若发现需要扩大接口、支持 DRM/会员绕过或引入 ASR，停止并回到产品决策，不自行实现。
