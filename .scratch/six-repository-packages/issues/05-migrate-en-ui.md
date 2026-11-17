# 05: 迁入 en-ui（工作区与完整笔记界面）

Status: resolved

## What to build

React 双入口、工作区界面、组件库与 **preload bridge 薄适配**（如 Electron 持久化封装）位于 `packages/en-ui`。渲染进程不 import en-core 或 en-windows 源码，仅通过既有 `window.easyNote` 与 en-app/en-platform 组装服务。本地用户登录、浏览、播放、笔记区与设置对话框体验与搬迁前一致。

## Blocked by

03（迁入 en-app）  
04（迁入 en-platform）

## Acceptance criteria

- [x] Vite 双入口仍正常构建与 dev
- [x] 服务组装与适配器落在 en-ui，ports 类型来自 en-app
- [x] en-ui 不直接依赖 en-core/en-windows 源码
- [x] 相关工作区与设置类 application 测试通过
- [x] 既有完整 `npm test` 全绿