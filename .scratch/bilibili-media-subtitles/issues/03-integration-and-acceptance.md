# 接入字幕提示、纯视频播放器与发布验收

Type: task
Status: blocked（4cdff126真实字幕通过，但目标音频解码code=3导致连续播放FAIL；安装/发布未放行）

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

**已执行但结论为 BLOCKED（候选 exact SHA `76c34fdccda60c2423ee4aba8618d00cb9de69be`）。** 使用候选 unpacked EXE 与应用已有 Bilibili 分区；通过公开 `getSession` 确认绑定态 `true`、`expired=false`，未读取或输出凭证。目标元数据可读（标题、作者、626 秒、`cid` 已在脱敏记录中使用），字幕目录返回中文 AI 字幕且 `need_login_subtitle=false`；但真实字幕 URL 的 `/bfs/ai_subtitle` 路径不在候选允许的字幕路径集合，正文未能通过应用公开请求验证，不能宣称字幕成功或无字幕。媒体解析返回可用 muxed `durl`，但真实 CDN host 不在候选媒体桥允许的 `bilibili.com`/`bilivideo.com`/`hdslb.com` 集合内，`media:open` 失败，UI 无原生 video，因此未能验证声音、暂停、seek、timeupdate。未执行 ASR、音轨下载、模型、收费服务或权限绕过；不覆盖安装。

最后的已安装版本更新/数据保留门未执行：核心真实播放未通过，按停止条件不覆盖安装。候选调试实例已关闭，并正常重新启动原已安装 Easy Note；未改用户数据。NSIS 产物仅保留在 `C:/Users/Joey/wt/easy-note/final-regression-76c34fdc-20260330/dist/`，未安装。

## Done gate

所有 lane 测试、全量测试、build/smoke 和人工步骤均有证据；真实目标视频结果脱敏且区分“成功、权限受限、无字幕、网络失败、blocked”。若发现需要扩大接口、支持 DRM/会员绕过或引入 ASR，停止并回到产品决策，不自行实现。


## 2026-11-11 独立真实目标与条件安装验收

功能候选 `4cdff1265dac937fa904aa59ec5485bbfe136091` 已ff-only进入开发分支；独立安全报告PASS、独立回归173测试/10门PASS，独立worktree HEAD及exe/asar/NSIS身份复核相符。这些门不等价于真实目标成功。

- [x] 原profile与Bilibili persist分区、bound=true/expired=false；目标元数据626秒、标题/作者相符。
- [x] 真实中文正文252 cue、0.1–625.58秒；应用原生video=1，webview/iframe=0，1280×720。
- [ ] 连续播放≥10秒、连续有声及恢复/seek后解码：**FAIL**。播放等待12秒仅推进2.348405秒，media code=3 / PIPELINE_ERROR_DECODE（audio packet timestamp2600635）。音频解码2387→34980字节、帧4→79只是局部证据；UI无alert/kind。恢复不推进，120秒seek/UI02:00仅赋值同步。
- [ ] NSIS覆盖安装、安装后目标、数据/绑定保留：**BLOCKED，未执行**。不能resolved或发布，不使用空profile假验收。加载前无工作区/analysis、对话0，故既有笔记保留没有实证；本次加载后正常保存目标252cue工作区，无analysis/对话。
- [ ] 其它视频、CDN变化、短时URL、真实网络/权限、DASH/DRM/会员/地区仍pending。

未修代码或新增域、未调用收费AI/ASR/OCR、未下载模型/整段媒体/音轨或绕过权限。正常关闭残留后获supervisor批准精确清理本次候选，已关闭其临时CDP与进程并正常重开原安装；未安装、未同步root旧包、未删除数据。三条app分区/owner+origin/句柄生命周期隔离不变量保持。完整脱敏证据、hash、最小复现、工具失败checkpoint和恢复结果见 [acceptance.md](../acceptance.md) 最新结论；历史来源拒绝已消除，但本次音频解码失败需另行产品裁决/修复后重新独立验收。
