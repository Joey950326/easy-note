# 04: 迁入 en-platform（Bilibili / YouTube / common）

Status: resolved

## What to build

平台与播放器适配代码位于 `packages/en-platform`，按 `bilibili/`、`youtube/`、`common/`（路由与多实现选型）组织。适配器只实现 en-app 中的 ports，不依赖 en-ui、en-core、en-windows。本地用户仍能加载并播放内置平台视频、取得字幕文本，平台绑定语义不变。

## Blocked by

03（迁入 en-app）

## Acceptance criteria

- [x] Bilibili 与 YouTube 适配分目录存放；公共路由（如多平台选型）在 common
- [x] en-platform 仅依赖 en-app（ports/类型），无 React/Electron 窗口 API
- [x] 相关 `tests/application` 与 `tests/electron` 平台用例通过
- [x] 既有完整 `npm test` 全绿