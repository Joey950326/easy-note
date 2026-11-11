# 兼容目标实际字幕与媒体合法来源

Type: task
Status: blocked（独立源码/回归门PASS、真实来源与字幕通过；目标播放解码FAIL，安装门未执行）

## 范围与证据

基线 `55ac04fa81f629334708c58a52231ab79217e80e`。唯一产品 seam 为合法来源兼容规则：`src/platform/bilibili-subtitle-url.ts`、`electron/platform-request-policy.cjs`、`electron/media-bridge.cjs`，以及既有公开 platform/policy/media 测试。不修改播放器、main/preload、session隔离或package/锁文件。

使用保留的 `76c34fdc` 候选公开 preload，复用已有 Easy Note Bilibili 会话，目标仍为 `BV1cr476pETN`。仅在内存提取脱敏来源：

- 绑定有效、未过期；元数据 HTTP 200/code=0、626秒。
- 字幕目录 HTTP 200/code=0、need_login_subtitle=false，含中文AI项；`aisubtitle.hdslb.com`、HTTPS、默认端口、无userinfo，路径类型 `/bfs/ai_subtitle/`。
- playurl HTTP 200/code=0，muxed durl；`upos-lcdn-cqgl01.solseed.cn`、HTTPS、默认端口、无userinfo。
- DNS CNAME 指向 `upos-lcdn-cqgl01.solseed.cn.cdn.chinamobile.com`，只作辅助，不代表官方背书。公开代码检索未找到独立Bilibili关联资料。经 supervisor 明确裁决，仅经验性批准此精确host；不批准整个 `solseed.cn`、其它子域或中国移动域族，也不动态信任任意API返回域。
- 临时CDP只监听127.0.0.1:9237；取证后候选与监听关闭，原已安装app恢复。未读取/输出认证文件、Cookie、Token、签名URL、document.cookie或.env；未请求字幕正文或媒体字节作线上验收。

## 实现

- resolver与主进程policy仅对 `aisubtitle.hdslb.com` 新增 `/bfs/ai_subtitle/` 前缀；必须有尾部斜杠边界，拒绝裸路径、伪前缀、其它host与全站路径。
- 媒体仅新增上述精确host。初始URL和逐跳重定向继续校验HTTPS、无userinfo，补齐默认端口与无fragment约束。
- 解析端点必须为 `https://api.bilibili.com/x/player/playurl`，API必须HTTP 2xx且code=0；renderer不能提供或动态批准媒体域。
- 同一persist分区、流式Range、opaque handle、权限/过期/DASH/DRM分类与三条媒体隔离不变量保持不变。

## 红→绿与回归

按公开seam逐项先红后绿：

1. `npx vitest run tests/application/bilibili-platform.test.ts -t '读取已登录目录的中文 AI 字幕正文'`：产品红为network而非cue，最小resolver修改后1通过。
2. `npx vitest run tests/electron/platform-request-policy.test.ts -t '在同一 Bilibili 会话读取实际 AI 字幕路径'`：产品红为blocked-request，精确path规则修改后1通过。
3. `npx vitest run tests/electron/media-bridge.test.ts -t '接收 Bilibili 成功 playurl 的精确 CDN 来源'`：产品红为permission-denied，精确host修改后1通过。
4. `npx vitest run tests/electron/media-bridge.test.ts -t '拒绝越界媒体'`：6项端口/fragment负例先红，约束后26通过。
5. `npx vitest run tests/electron/media-bridge.test.ts -t '可信 Bilibili 解析端点|非成功 Bilibili API'`：5项先红，可信API来源约束后5通过。

补充安全负例涵盖新域根域/其它子域/伪后缀/CNAME域、HTTP、端口、userinfo、内网IP、AI路径边界、平台/请求类型错配，以及以上越界重定向；不删除或弱化旧测试。

- 聚焦7文件116测试通过；`npm test -- --run`：13文件173测试通过（较基线新增70例）。
- `npx tsc --noEmit`、`npm run build`、`git diff --check`通过。
- `npm run check:native-media`：真实Electron、file://、本地合成muxed样本，metadata/progress/pause/seek/audioOutput/released=true，untrustedStatus=0。不是目标在线视频成功证据。
- `npm run check:session-webview`、`npm run build:electron`、`npm run package:win`及打包Prisma检查通过。
- `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/check-exe-startup.ps1 -ExePath 'dist/win-unpacked/Easy Note.exe'`通过。

## 环境修复记录

首次测试未进入产品断言：预置node_modules Junction指向root依赖且缺vitest/plugin-react。已立即checkpoint并暂停，经明确授权，仅unlink本worktree Junction入口，执行 `npm ci --ignore-scripts`，未递归操作目标、未改锁。随后两包均解析到本worktree。按授权本地 `npx prisma generate`（先确认无本地dotenv文件），恢复完整主进程测试。另经授权运行锁定包 `node node_modules/electron/install.js`；Electron 45.2.3二进制位于本worktree `node_modules/electron/dist/electron.exe`。未升级或全局安装。npm审计报告存量10项漏洞（6 moderate、4 high），未扩大范围升级。

## 后续独立验收

本worktree产物根目录：`C:/Users/Joey/wt/easy-note/pi-worktree-1c1e46d1-bdcb-4529-8471-a71f2477a2cc-s0-0/dist/`；unpacked `win-unpacked/Easy Note.exe`与 `Easy Note Setup 0.1.0.exe`均保留，未安装、未更新用户版。

仍须独立源码审核及在有效用户会话内验收：真实字幕正文cue、原生video DOM、可听音频、至少10秒时间推进、暂停/恢复、seek/timeupdate、权限与网络提示，以及安装/更新后工作区/笔记/绑定保留。保持原acceptance的BLOCKED历史，不将本fixture或本地smoke写成最终resolved。

精确CDN支持可能随平台调度变化而再次阻塞；必须重新取证审核，不能开放整域兜底。无ASR/OCR、收费API、模型、整段媒体/音轨下载或会员/地区/DRM绕过；不推送。


## 2026-11-11 独立真实目标与条件安装验收

功能候选 `4cdff1265dac937fa904aa59ec5485bbfe136091` 已ff-only进入开发分支；独立安全报告PASS、独立回归173测试/10门PASS，独立worktree HEAD及exe/asar/NSIS身份复核相符。这些门不等价于真实目标成功。

- [x] 原profile与Bilibili persist分区、bound=true/expired=false；目标元数据626秒、标题/作者相符。
- [x] 真实中文正文252 cue、0.1–625.58秒；应用原生video=1，webview/iframe=0，1280×720。
- [ ] 连续播放≥10秒、连续有声及恢复/seek后解码：**FAIL**。播放等待12秒仅推进2.348405秒，media code=3 / PIPELINE_ERROR_DECODE（audio packet timestamp2600635）。音频解码2387→34980字节、帧4→79只是局部证据；UI无alert/kind。恢复不推进，120秒seek/UI02:00仅赋值同步。
- [ ] NSIS覆盖安装、安装后目标、数据/绑定保留：**BLOCKED，未执行**。不能resolved或发布，不使用空profile假验收。加载前无工作区/analysis、对话0，故既有笔记保留没有实证；本次加载后正常保存目标252cue工作区，无analysis/对话。
- [ ] 其它视频、CDN变化、短时URL、真实网络/权限、DASH/DRM/会员/地区仍pending。

未修代码或新增域、未调用收费AI/ASR/OCR、未下载模型/整段媒体/音轨或绕过权限。正常关闭残留后获supervisor批准精确清理本次候选，已关闭其临时CDP与进程并正常重开原安装；未安装、未同步root旧包、未删除数据。三条app分区/owner+origin/句柄生命周期隔离不变量保持。完整脱敏证据、hash、最小复现、工具失败checkpoint和恢复结果见 [acceptance.md](../acceptance.md) 最新结论；历史来源拒绝已消除，但本次音频解码失败需另行产品裁决/修复后重新独立验收。
