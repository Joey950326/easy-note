# Bilibili 字幕与纯媒体集成记录

日期：2026-11-11

## 已纳入组件

- 字幕 lane：`80e6e7e5287415dbe1c9e96c5065c741f789ac83`（集成提交：`ab56099`）
- 媒体 lane：`b833891`（集成提交：`6b6eb55`）
- 基线：`eca0095b78b8802211c6b40a61e609f98e701706`

## 本次接线

- Bilibili 绑定态选择 `BilibiliSessionPlayer`，渲染区只挂载原生 `<video>`；YouTube 会话仍保留原 `ElectronSessionPlayer`。
- 新增 `easy-note-media` opaque 协议和 `media:open/close` IPC。媒体解析、Cookie、Referer 和 Range 请求留在主进程，同一 Bilibili persist 分区复用；renderer 只收到 opaque handle/地址及安全错误分类。
- `PlayerBoundary` 增加可选 `close()` 生命周期；切换、卸载和窗口关闭释放媒体句柄。
- 字幕错误按登录/权限、目录不可用、正文为空、网络失败显示；字幕失败不阻断已加载视频。

## 自动化/构建证据

- [x] `npm test -- --run`：11 个文件、86 个测试通过。
- [x] `npm run build`：Prisma、TypeScript、Vite 构建通过。
- [x] `npm run check:session-webview`：通过（保留既有会话生命周期基线）。
- [x] `npm run build:electron`：Windows x64 unpacked 构建通过。
- [x] `npm run check:packaged-prisma`：打包 Prisma 隔离检查通过。
- [x] `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/check-exe-startup.ps1`：EXE 启动 smoke 通过。
- [x] 集成 fixture：绑定态 `<video>`、opaque 句柄切换释放、字幕登录提示通过。

## 待后续独立 worker

- [ ] 真实目标视频 `https://www.bilibili.com/video/BV1cr476pETN` 的登录态字幕、声音、暂停、seek、timeupdate 和媒体权限人工验收：`pending/blocked`，本次未读取认证存储、不读取或输出 Cookie/Token。
- [ ] 已安装版本更新、既有笔记/绑定保留：`pending/blocked`，本次仅完成 unpacked EXE 启动 smoke。
- [ ] 真实 CDN 短时 URL、分离 DASH、DRM 和会员/地区权限行为：fixture 已分类，真实平台验证留后续；不支持项不得静默降级为详情页。

## 安全边界

未引入 ASR/OCR、模型下载、额外音轨下载、媒体落盘、收费调用或权限绕过；工作区未读取真实 `.env` 或认证存储。
