<div align="center" style="text-align:center">
  <img src="build/logo/png/icon-128.png" width="96" alt="Easy Note" />
  <h1 align="center" style="text-align:center">Easy Note</h1>
  <p align="center" style="text-align:center">提取字幕，整理成看点和笔记，再接着聊。</p>
  <p align="center" style="text-align:center">
    <a href="https://github.com/Joey950326/easy-note/releases/tag/v1.1.0"><img alt="release" src="https://img.shields.io/badge/release-v1.1.0-2ea44f?logo=github" /></a>
    <a href="https://www.electronjs.org/"><img alt="Electron" src="https://img.shields.io/badge/Electron-47848F?logo=electron&logoColor=white" /></a>
    <a href="https://react.dev/"><img alt="React" src="https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white" /></a>
    <a href="https://www.typescriptlang.org/"><img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white" /></a>
    <a href="https://vite.dev/"><img alt="Vite" src="https://img.shields.io/badge/Vite-646CFF?logo=vite&logoColor=white" /></a>
    <a href="https://tailwindcss.com/"><img alt="Tailwind CSS" src="https://img.shields.io/badge/Tailwind_CSS-06B6D4?logo=tailwindcss&logoColor=white" /></a>
    <a href="https://www.prisma.io/"><img alt="Prisma" src="https://img.shields.io/badge/Prisma-2D3748?logo=prisma&logoColor=white" /></a>
    <a href="https://www.sqlite.org/"><img alt="SQLite" src="https://img.shields.io/badge/SQLite-003B57?logo=sqlite&logoColor=white" /></a>
    <a href="https://www.i18next.com/"><img alt="i18next" src="https://img.shields.io/badge/i18next-26A69A?logo=i18next&logoColor=white" /></a>
  </p>
  <p align="center" style="text-align:center"><a href="./README.md">English</a> | 简体中文</p>
</div>

<p align="center">
  <img src="docs/screenshots/youtube-highlights.jpg" alt="YouTube 视频看点" width="720" />
</p>

## 概览

在 Easy Note 里打开一支 Bilibili 或 YouTube 视频。它会把字幕提出来，再写成看点和笔记。还有想问的，就在笔记下面接着聊。

## 功能

- **Bilibili 和 YouTube。** 在应用里打开这两个网站，再加载视频。
- **登录。** 应用账号在本机（第一次是 `user` / `123456`）。在网页里登录 Bilibili 或 YouTube，然后到设置里确认。
- **字幕。** 侧栏列出平台字幕，每条都有时间，点一下就跳过去。
- **翻译。** 可以用 AI 翻译这些字幕，界面语言不会跟着变。
- **看点。** 根据字幕写出来的。点时间就能跳到那里。
- **笔记。** 内容概览、核心观点、要做的事，和一句总结。可以导出 Markdown。
- **对话。** 对着笔记追问，或者输入 `/整理笔记` 让它重写。
- **小窗。** 你接着浏览时，视频还在播。
- **存在这台电脑上。** 笔记、对话和网站登录都留在本地。
- **语言。** English 或简体中文。
- **Windows。** 安装包挂在对应版本的 Release 上。

## v1.1.0

Windows x64 安装包发布在 GitHub Releases。

[下载 **v1.1.0**](https://github.com/Joey950326/easy-note/releases/tag/v1.1.0)（`Easy Note Setup 1.1.0.exe`）。

## 截图

来自 Electron 窗口，界面为英文。视频示例使用 YouTube，主页也可以打开 Bilibili。

### 工作区首页

从 Bilibili 或 YouTube 开始。已经加载的视频会在这个页面的小窗里继续播放。

<p align="center">
  <img src="docs/screenshots/workspace-home.png" alt="工作区首页，可选择 Bilibili 或 YouTube" width="720" />
</p>

### YouTube 浏览与播放小窗

在工作区里浏览 YouTube。播放不会中断，搜索和打开其他页面时视频留在小窗里。

<p align="center">
  <img src="docs/screenshots/youtube-home.jpg" alt="在 Easy Note 中浏览 YouTube，右下角为播放小窗" width="720" />
</p>

### 播放与字幕提取

在工作区打开 YouTube 视频后，平台字幕会进入侧栏。每条字幕带有时间戳，点选可跳转播放。

<p align="center">
  <img src="docs/screenshots/youtube-playback.jpg" alt="YouTube 播放页与提取出的英文字幕" width="720" />
</p>

### 视频看点

看点由字幕生成。每条包含时间戳、标题和简短说明，点选可跳到对应时间。

### 视频笔记

笔记页展示生成的摘要。可以查看全文、重新生成，或在下方输入框里追问。全文包含内容概览、核心观点、行动清单和一句话总结。

<p align="center">
  <img src="docs/screenshots/youtube-notes.jpg" alt="YouTube 视频的生成笔记与追问输入框" width="720" />
</p>

### 设置

在工作区网页登录 Bilibili 或 YouTube 后，在这里确认绑定。会话、笔记和工作区的其他内容都留在本机。

<p align="center">
  <img src="docs/screenshots/settings-platform.png" alt="Bilibili 与 YouTube 的平台登录设置" width="720" />
</p>

## 安装

### Windows

1. 打开 [GitHub Releases](https://github.com/Joey950326/easy-note/releases)。
2. 下载对应 tag 的 `Easy Note Setup x.y.z.exe`（当前为 **v1.1.0**）。
3. 运行安装程序，从开始菜单或桌面快捷方式启动 Easy Note。

**默认本地账号**（开发与首次使用）：用户名 `user`，密码 `123456`。在共用电脑上请自行调整使用习惯——这是本地门禁，不是云端账号体系。

### 从源码运行

需要 **Node.js 22+** 与 **npm**。

```bash
git clone https://github.com/Joey950326/easy-note.git
cd easy-note
npm install
npm run dev
```

交互式 Windows 安装包构建：

```bash
npm run package:win
```

产物：`release/Easy Note Setup <version>.exe`。

## 开发

```bash
npm install          # prepare 会安装 Husky 钩子
npm run dev          # Vite + Electron
npm test             # Vitest
npm run lint         # ESLint（packages）
npm run typecheck    # tsc 预提交工程
npm run build        # 生产环境 renderer 构建
npm run package:win  # NSIS（见 electron-builder 配置）
```

提交说明须符合 `type: 描述`（例如 `feat: 新增托盘行为`），详见 [AGENTS.md](./AGENTS.md)。

## 技术栈

| 领域 | 技术 |
|------|------|
| 桌面壳 | Electron |
| 界面 | React 19、Tailwind CSS 4、Radix UI |
| 语言 | TypeScript（严格模式） |
| 构建 | Vite |
| 数据 | SQLite + Prisma |
| 国际化 | i18next + react-i18next |
| 打包 | electron-builder（Windows NSIS） |
| 质量 | ESLint、Vitest、Husky |

产品与术语说明见 [GLOSSARY.md](./GLOSSARY.md) 与 [docs/adr/](./docs/adr/)。

## 参与贡献

欢迎在 GitHub 提交 Issue 与 Pull Request。提 PR 前请运行 `npm run lint` 与 `npm run typecheck`。