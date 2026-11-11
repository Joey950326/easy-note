# Bilibili 字幕与纯媒体集成记录

日期：2026-11-11

## 最新独立真实目标门（4cdff126，2026-11-11）

**FAIL；安装/发布门BLOCKED，不resolved。** 已从干净root `55ac04f` ff-only纳入 `4cdff1265dac937fa904aa59ec5485bbfe136091`。独立源码安全与独立回归构建两门PASS；后者173测试/10门通过不替代本次真实目标。候选来自 `C:/Users/Joey/wt/easy-note/source-compatibility-validation-20261111-183244/dist/`，HEAD/exe/asar/NSIS三项SHA与指定报告相符；未使用旧76c34fd包或空profile。

- [x] 原用户Bilibili分区会话 `bound=true/expired=false`；干净目标BV1cr476pETN，标题/作者正确、元数据626秒。
- [x] 中文字幕正文真实返回252 cue、0.1–625.58秒；原生video 1280×720、webview/iframe均0，媒体duration625.592018秒。
- [ ] **真实连续播放FAIL**：点击播放等待12秒仅至2.348405秒，原生error.code=3 / PIPELINE_ERROR_DECODE，具体为timestamp=2600635的audio packet解码失败。audio decoded bytes 2387→34980、video frames 4→79，仅局部音视频解码，不宣称人耳听见或连续有声。UI没有alert/kind。
- [ ] 恢复播放2.3秒不推进；120秒seek和UI02:00/timeupdate可赋值同步，但error=3且未证明seek后解码，控制整体验收未通过。
- [ ] NSIS覆盖安装/安装后目标复验/数据及绑定保留：**未执行，BLOCKED**。加载前公开摘要无工作区/analysis、对话0；加载后目标工作区252cue、无analysis/对话0。不能冒充既有笔记保留测试。
- [ ] 其它CDN、DASH、DRM、会员/地区与真实权限/网络异常仍pending。精确来源支持不等于全平台支持，不自动开放域族。

候选正常关窗后未退出，唯一宽限修正仍残留；checkpoint后获精确实例清理授权，Browser.close辅助超时后核对PID/path/父子关系并终止本次候选。已确认候选进程0、临时127.0.0.1:9241监听关闭，原已安装app正常打开。未覆盖安装、未同步root旧dist；候选与旧root产物身份、原安装路径和脱敏最小复现见 [acceptance.md 最新结论](acceptance.md)。本worker只更新验收文档，未修产品。下文原候选BLOCKED与自动化均为历史证据。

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

## 独立目标与安装验收结果

- [ ] 真实目标视频 `https://www.bilibili.com/video/BV1cr476pETN`：**BLOCKED**。候选 exact SHA `76c34fdccda60c2423ee4aba8618d00cb9de69be` 的 unpacked EXE 使用已有 Bilibili 分区确认绑定态 `true`、`expired=false`；元数据可读（626 秒），字幕目录实际返回中文 AI 字幕且 `need_login_subtitle=false`，但正文 URL 为 `/bfs/ai_subtitle`，候选字幕 URL/请求策略不接受该路径，正文未验证。playurl 返回 muxed durl，但 CDN host 不在媒体桥允许集合，`media:open` 失败；没有原生 video、声音、暂停、seek 或 timeupdate 的真实证据。未把该结果写成无字幕或匿名失败。
- [ ] 已安装版本更新、既有笔记/绑定保留：**未执行（停止条件）**。核心目标播放未通过，未覆盖安装；候选调试实例已关闭并正常重开原已安装 Easy Note，未改用户数据。NSIS/解包产物保留在回归 worktree dist。
- [ ] 真实 CDN 短时 URL、分离 DASH、DRM 和会员/地区权限行为：目标本次已观察到 muxed durl；实际 CDN host 白名单限制阻塞播放，未扩大范围绕过；DASH/DRM/会员/地区仅保留 fixture 分类证据。

## 媒体 session 隔离不变量（必须保持）

1. `persist:easy-note-app` 仅由唯一主应用 BrowserWindow 使用；平台窗口/guest、完整笔记窗口和未来窗口不得复用该分区。
2. `easy-note-media` 继续只在 app 分区注册，并同时校验主应用 renderer sender/owner 与 initiator origin，不退化为仅 origin 判定。
3. 主窗口关闭或重开时清理旧媒体句柄；`media:open`、`media:close` 继续要求主应用 sender。

## 安全边界

未引入 ASR/OCR、模型下载、额外音轨下载、媒体落盘、收费调用或权限绕过；工作区未读取真实 `.env` 或认证存储。

## 合法来源兼容补充（待独立验收）

基于55ac04f的补充实现详见 [04合法来源兼容任务](issues/04-legitimate-source-compatibility.md)。已通过有效会话公开preload脱敏确认：字幕为 `aisubtitle.hdslb.com` 的 `/bfs/ai_subtitle/`；muxed媒体为精确host `upos-lcdn-cqgl01.solseed.cn`，均HTTPS默认端口、无userinfo。仅批准该精确host，不开放新域族；DNS中国移动CNAME仅辅助证据，不是官方背书。

resolver/policy的AI路径边界与媒体桥精确host已分别先红后绿；媒体初始/逐跳URL补默认端口/无fragment，来源必须是可信Bilibili playurl端点的成功API响应。未修改main/preload、播放器或三条session隔离不变量。

聚焦7文件116测试、全量13文件173测试、tsc/build、真实file:// native-media smoke、session-webview、unpacked/NSIS构建、Prisma与EXE启动检查通过。产物位于本次独立worktree `C:/Users/Joey/wt/easy-note/pi-worktree-1c1e46d1-bdcb-4529-8471-a71f2477a2cc-s0-0/dist/`。真实目标字幕正文、在线音视频及安装更新/数据保留仍交独立验收，不标最终resolved，不安装用户版。
