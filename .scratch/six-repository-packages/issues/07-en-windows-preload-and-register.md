# 07: en-windows 装配（按领域 preload 与 IPC 注册）

Status: resolved

## What to build

Electron 主入口与窗口生命周期代码位于 `packages/en-windows`。**preload 按领域拆文件**，与 en-app IPC 注册表领域一一对应；**单一注册路径**将注册表中的 channel 绑定到 en-core 或 en-windows 的 handlers。channel 常量经 bundle 产物供 CJS preload/register 共用（避免 preload 维护第二份列表）。本地用户仍可使用平台登录窗、完整笔记独立窗口及工作区 webview，bridge 能力与搬迁前一致。

## Blocked by

02（en-app IPC 契约注册表）  
06（抽出 en-core）

## Acceptance criteria

- [x] preload 领域文件与注册表领域对齐；`contextBridge` 由入口组装
- [x] `ipcMain` 注册只通过 en-windows 编排模块，引用注册表常量
- [x] 平台浏览/完整笔记等窗口相关 handler 归属符合 ADR 0011
- [ ] `npm run dev` 下工作区与完整笔记窗口可手动验证（或现有自动化覆盖）
- [x] 既有完整 `npm test` 全绿