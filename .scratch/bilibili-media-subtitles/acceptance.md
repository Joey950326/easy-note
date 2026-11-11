# Bilibili 目标视频与已安装版本独立验收记录

日期：2026-11-11

## 结论

**BLOCKED（候选真实播放链路未通过，未覆盖安装）**。

- 候选 exact SHA：`76c34fdccda60c2423ee4aba8618d00cb9de69be`
- 开发分支：`feature/bilibili-media-subtitles`
- 候选验证 worktree：`C:/Users/Joey/wt/easy-note/final-regression-76c34fdc-20260330`
- 候选 unpacked：`C:/Users/Joey/wt/easy-note/final-regression-76c34fdc-20260330/dist/win-unpacked/Easy Note.exe`
- 候选来源 worktree `HEAD` 与 exact SHA 一致且干净；根分支已通过 `git merge --ff-only` 纳入候选。

## 实际操作与结果

1. 关闭了准确路径的旧已安装 Easy Note 进程，仅启动候选 unpacked EXE；使用用户已有 Easy Note 数据目录和平台分区，未创建临时空 profile。
2. 通过应用公开 bridge/UI 判断 Bilibili 绑定态：`bound=true`、`expired=false`。没有读取、复制或输出 Cookie、Token、认证存储或明文环境变量。
3. 通过应用公开平台请求加载干净目标 URL：
   `https://www.bilibili.com/video/BV1cr476pETN`
4. 目标元数据成功取得：
   - 标题：`全球最肥胖 VS 全球最健康！热量相差100倍！一日三餐吃什么？`
   - 作者：`HOLA小测佬`
   - 时长：`626` 秒
   - 视频身份：Bilibili 目标 BV 与对应内容分片信息已在应用请求中取得；未记录认证标识。
5. 字幕结果：
   - 目录 HTTP/API 成功，`need_login_subtitle=false`，未分类为 login-required。
   - 目录实际返回中文 AI 字幕项（同时观察到语言目录会随线上响应变化，至少有中文项，不能据此扩大为固定语言数量）。
   - 中文字幕正文 URL 的公开路径为 `/bfs/ai_subtitle`；候选字幕 URL 安全策略仅接受既定 `/bfs/subtitle/` 等路径，因此正文请求被候选策略拒绝，未取得 cue。最终分类是**字幕正文未验证/候选策略阻塞**，不是“视频没有字幕”，也不是匿名失败证据。
   - 未调用 ASR、OCR、模型、收费服务或额外音轨下载。
6. 纯视频结果：
   - playurl API 返回 `code=0`、`durl` 为 muxed 媒体，且无分离 DASH/DRM 证据。
   - 真实返回 CDN host 不在候选媒体桥允许的 `bilibili.com`、`bilivideo.com`、`hdslb.com` 集合内；候选 `media:open` 失败，UI 显示桥调用失败。
   - 应用 DOM 检查：`video=0`、`webview=0`、`iframe=0`；未形成应用原生 `<video>` 播放画面。
   - 因没有媒体加载成功，声音解码、播放时间推进、暂停/恢复、seek、timeupdate 均为**未验证**，不能假通过。
   - 未下载或落盘整段媒体；未绕过会员、地区或 DRM 限制。
7. 字幕/媒体失败后，工作区仍保持空状态；没有清除已有笔记的操作。候选调试实例已关闭，并正常重新启动原已安装 Easy Note；未覆盖安装、未改变用户数据。

## 安装门

按规格的停止条件，核心目标播放未通过，本次**不安装 NSIS 包、不覆盖已安装版本**。已安装版本仅在候选调试实例结束后正常启动检查；没有执行更新后笔记/工作区摘要与绑定保留对比，因此安装更新门为 BLOCKED。

保留产物：

- `C:/Users/Joey/wt/easy-note/final-regression-76c34fdc-20260330/dist/win-unpacked/Easy Note.exe`
- `C:/Users/Joey/wt/easy-note/final-regression-76c34fdc-20260330/dist/Easy Note Setup 0.1.0.exe`

## 必须保持的媒体 session 隔离不变量

1. `persist:easy-note-app` 只由唯一主应用 BrowserWindow 使用；平台窗口/guest、完整笔记窗口及未来窗口不得复用该分区。
2. `easy-note-media` 只在 app 分区注册，并继续同时校验主应用 renderer sender/owner 与 initiator origin，不退化为仅 origin 判定。
3. 主窗口关闭/重开时清理旧媒体句柄；`media:open` 与 `media:close` 继续要求主应用 sender。

## 用户下一步

需要候选 owner 先处理并重新审核真实平台差异：允许当前 Bilibili 字幕正文路径的安全策略、在不扩大到任意 host 的前提下处理实际 CDN host，然后重新构建并重复本目标验收。用户也可在应用 Bilibili 窗口确认会话仍有效；本次无需重新输入平台密码。修复和复验完成前，不应把该候选作为已通过真实目标播放的安装包。

## 证据边界与风险

自动化回归、构建、unpacked 启动 smoke 和媒体隔离裁决沿用独立报告证据；本记录只补充候选真实目标的公开操作结果。没有输出任何 Cookie、Token、签名 URL、认证存储内容或真实环境变量。真实字幕正文、音频、控制、安装更新和数据保留仍未通过。

## 后续候选实现补充（不替代独立验收结论）

本次已在独立worktree实现 [04合法来源兼容任务](issues/04-legitimate-source-compatibility.md)：仅新增 `aisubtitle.hdslb.com` 的 `/bfs/ai_subtitle/` 路径、媒体精确host `upos-lcdn-cqgl01.solseed.cn`，不扩大至新域族；保留可信Bilibili API来源、逐跳HTTPS/端口/userinfo校验、opaque句柄和媒体session三条不变量。

公开fixture逐项红→绿，全量173测试、tsc/build与真实file://本地合成媒体smoke通过；unpacked与NSIS产物保留在 `C:/Users/Joey/wt/easy-note/pi-worktree-1c1e46d1-bdcb-4529-8471-a71f2477a2cc-s0-0/dist/`，未安装。此补充仅证明候选实现/自动化，不宣称真实目标字幕正文、在线播放/音频/控制或安装门通过。原BLOCKED记录保持；待独立验收worker按规格复验后更新结论。
