# Bilibili 目标视频与已安装版本独立验收记录

日期：2026-11-11

## 最新结论：FAIL；覆盖安装 BLOCKED

功能候选：`4cdff1265dac937fa904aa59ec5485bbfe136091`。本次只合并已审核候选并验收/记录，未修改产品。root 原为干净的 `feature/bilibili-media-subtitles`、`55ac04fa81f629334708c58a52231ab79217e80e`，已 `git merge --ff-only` 纳入候选。独立源码安全报告 PASS、独立回归构建报告 PASS（13文件173测试、10/10门）；这些及历史103测试不代表真实目标成功。

### 产物身份门 PASS

独立 worktree `C:/Users/Joey/wt/easy-note/source-compatibility-validation-20261111-183244` 的 HEAD 为候选且 status 为空。仅使用该目录 `dist/`：

| 产物 | SHA256（实际复核相符） |
| --- | --- |
| `win-unpacked/Easy Note.exe` | `7df59171e5f760f92ce435ae009f042082ab05f5c8cad447ab0a7c202918c2e2` |
| `win-unpacked/resources/app.asar` | `41db2306bd601c5f4a37295de341558d5754e7a7641e1bf0eb58fa2903aea95a` |
| `Easy Note Setup 0.1.0.exe` | `30d894d83e11e38beafda4f016ffe1c88e772f62cd0e86b8662eb2a43dcd2c8b` |

### 真实目标与数据摘要

- 正常关闭准确路径原安装实例，启动上述候选，不传 user-data-dir、不覆盖 APPDATA，复用用户原 Easy Note profile 与 `persist:easy-note-platform-bilibili`。公开 preload `getSession` 仅取 `bound=true/expired=false`。本地应用登录使用其公开默认本地账号，不代填平台密码。
- 加载前公开 `loadWorkspace`：工作区不存在、analysis不存在、对话0；故不能声称验证了“既有笔记保留”。加载后工作区存在、252 cue、analysis不存在、对话0；加载正常持久化了本次工作区，没有清空数据。
- UI 输入干净目标 `https://www.bilibili.com/video/BV1cr476pETN` 并点击“加载视频”。标题：全球最肥胖 VS 全球最健康！热量相差100倍！一日三餐吃什么？作者：HOLA小测佬；元数据时长626秒（UI 10:26）。
- **字幕正文 PASS**：实际语言“中文”，252条 cue，时间覆盖 **0.1–625.58秒**，正文含中文且UI有252个字幕按钮；未输出全文或签名URL。字幕无权限/网络/空目录/empty均未出现，不用匿名目录替代登录态结果。
- **纯DOM PASS**：应用自身 video=1、webview=0、iframe=0，opaque `easy-note-media` 协议；readyState=4、1280×720，媒体duration=625.592018秒、初始error=null。此轮未另抓HTTP状态/Range原始流量，不虚构HTTP码；原生解码及协议加载是公开成功信号。

### 真实播放 FAIL：音频解码阶段

点击应用“播放”后等待12秒，仅推进至 **2.348405秒** 即停住，未满足至少10秒持续推进。

| 观测 | 播放前 | 等待12秒后 |
| --- | --- | --- |
| currentTime | 0 | 2.348405 |
| decodedAudioBytes | 2387 | 34980 |
| decodedVideoBytes | 106856 | 538930 |
| totalVideoFrames | 4 | 79 |
| muted / volume | false / 1 | false / 1 |
| media error | null | **3 / MEDIA_ERR_DECODE** |
| UI时间 | 00:00 | 00:02 |

原生错误（不含URL/凭证）：`PipelineStatus::PIPELINE_ERROR_DECODE: Failed to send audio packet for decoding: {timestamp=2600635 duration=23220 size=337 is_key_frame=1 encrypted=0}`。

音轨实际有正向解码字节，不以muted=false冒充声音；但仅局部解码，**不声称连续有声或人耳听见**。暂停后1.2秒currentTime保持2.348405；点击恢复并等2.3秒仍不推进、error=3；暂停按钮可置paused=true，但暂停/恢复门整体未通过。UI输入120秒并点跳转后currentTime=120、UI=02:00，error仍为3；只证明seek赋值和界面同步，不能宣称目标位置成功解码。记录到12次timeupdate。UI `[role=alert]` 为空，没有可见错误kind；失败发生在媒体已打开/字幕已成功之后，不是login-required、无字幕或CDN allowlist拒绝。没有进一步改代码/加CDN/重试播放。

**最小复现**：该候选、原有效Bilibili分区 → 本地登录 → 工作区输入上述干净URL → 加载视频 → 等字幕中文252条及画面metadata → 点击播放、等待12秒 → 时间约00:02停滞、原生error.code=3。不要点“生成视频笔记”。

### 安装门与恢复

- [x] 核对HEAD及exe、asar、NSIS身份；真实目标元数据、中文字幕正文、原生video与局部解码已验证。
- [ ] 持续播放≥10秒、持续有声音轨、可恢复播放及seek后解码：**FAIL / 待修复复验**。
- [ ] NSIS覆盖安装、安装后正常启动/目标复验、既有工作区/笔记/绑定保留：**BLOCKED，未执行**。核心门失败，不安装、不卸载，不使用空profile冒充迁移。
- [ ] 其它视频/CDN调度、短时URL失效、真实网络/权限异常、分离DASH、DRM、会员/地区边界：pending；只沿用独立fixture分类，不扩大成功范围。

关闭候选主窗口返回true但进程在3秒及额外10秒宽限后仍残留，按停止规则保存checkpoint并获 supervisor 明确清理批准。CDP `Browser.close` 辅助命令25秒超时，未继续无界重试；重新核实候选主PID17356/父33932及同路径子进程关系后，仅精确终止该实例。已确认候选进程数0、127.0.0.1:9241无监听，并正常启动原安装 `C:/Users/Joey/AppData/Local/Programs/easy-note/Easy Note.exe`（可见主窗口Easy Note，PID21524）。未删除profile/SQLite/认证数据。恢复只证明原安装可打开，不冒充安装更新后的JS错误/迁移验收。辅助PowerShell `Get-FileHash`不可用，已使用同SHA256协议的`sha256sum`记录原安装asar。

原安装 `resources/app.asar` SHA256：`7a7d64224bd51eed58a2d8242241dbcf31f726d9767d335071b27565ca5016ad`；未覆盖。root `dist/win-unpacked/Easy Note.exe` 和 `dist/Easy Note Setup 0.1.0.exe` **仍是旧产物，未同步、不得当作本候选**；root asar SHA256 `3e95cef94655214d525ad5f0cab22cc003885ce9a8746bc0108b2ce6ac105212`，root NSIS `68991cabeb8a7af6e2fd00ba75e5a878ed7ef030ac358aa4c6cf0d4b196c916f`。候选产物继续保留在上方独立worktree，不删除其它worker worktree。

### 三条隔离不变量与边界

1. `persist:easy-note-app` 仅用于唯一主应用BrowserWindow；平台窗口/guest、完整笔记及未来窗口不得复用。
2. `easy-note-media` 仅注册于app分区，同时校验主renderer sender/owner和initiator origin，不降级为仅origin。
3. 主窗口关闭/重开清理旧句柄；`media:open/close` 仍要求主应用sender。

本轮未改上述实现；源码独立安全门已通过，不将本次进程清理当作新的句柄隔离测试。未读取Cookie/Token/认证存储/document.cookie/真实.env，未输出签名query；未调用DeepSeek/收费AI/ASR/OCR、未下载模型或整段媒体/音轨、未落盘媒体、未绕过权限，未推送。

下一步：把上述音频packet解码失败交产品owner评估与最小修复，再独立复验同目标；核心门通过前不发布或覆盖安装。用户当前可正常打开原安装版；不要将root旧包误认为本候选，也不要为复现点击生成笔记。

---

# 历史验收：76c34fd（保留，不是本轮结果）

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
