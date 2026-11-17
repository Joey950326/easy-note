---
status: accepted
---

# 六包仓库划分与 IPC 单一注册表

Easy Note 以单包 `package.json` 起步，在 `packages/` 下用六个目录对齐职责（`en-app`、`en-ui`、`en-platform`、`en-core`、`en-windows`、`en-envs`），后续再演进为 npm workspace。产品词汇仍以根目录 `GLOSSARY.md` 为准；本 ADR 只约束代码布局、进程边界与 IPC 维护方式。

## 包职责与依赖

| 包 | 职责 |
|----|------|
| **en-app** | ports、用例（含 note-run 全量逻辑）、**IPC 通道名与请求/响应类型（单一注册表）** |
| **en-platform** | Bilibili / YouTube 适配（`bilibili/`、`youtube/`、`common/` 路由）；仅实现 ports |
| **en-ui** | React 双入口、组件、**preload bridge 薄适配**；不 import en-core / en-windows 源码 |
| **en-core** | Prisma、note-run 桥接与 userData、主进程侧 IPC **handler 实现**（不创建 BrowserWindow） |
| **en-windows** | 窗口生命周期、**按领域拆分的 preload**、完整笔记窗与平台登录窗、**IPC 注册编排** |
| **en-envs** | 出厂默认（baseUrl、model、代理端口等）、图标；**不含 API Key**（见 ADR 0004） |

依赖方向：`en-platform` → `en-app`；`en-ui` → `en-app`、`en-platform`；`en-core` → `en-app`；`en-windows` → `en-core`、`en-envs`。`en-app` 不依赖其余 en-*。

## IPC 契约与装配（自重构起即启用）

**契约**（channel 常量、领域分组、请求/响应类型）只在 **en-app/ipc** 定义一次：en-core、en-ui、en-windows 都依赖它，且 en-core 不得依赖 en-windows 读 channel。**装配**（`ipcMain` 注册、按领域拆分的 preload、`contextBridge` 组装）只在 **en-windows** 维护；preload 与 register 只引用 en-app 的注册表，禁止散落字符串字面量。

建议结构：

- `en-app/ipc/channels.ts` — 通道常量与领域枚举
- `en-app/ipc/contracts.ts` — 各 channel 的 input/output 类型
- `en-app/ipc/domains/*.ts` — 按领域分组（如 `workspace`、`ai`、`media`、`platform`、`settings`、`complete-note`、`export`）

**en-windows**：

- `preload/` 按领域分文件，与 `en-app/ipc/domains` 一一对应，由入口组装 `contextBridge`
- `ipc/register.*` 读取注册表，将 channel 绑定到 **en-core** 或 **en-windows** 内的 handler

**en-core** 提供 handler 工厂，不直接依赖 React；**不出现第二份 channel 列表**。

搬迁后应有测试（或脚本）断言：注册表中的每个 invoke 通道在 preload 与 `ipcMain` 中均存在且一致。

Handler 粗分：`complete-note:*`、`platform-browser:*` 与窗口强相关，实现可放在 en-windows；其余（工作区持久化、AI/note-run、platform-fetch、media、ai-config、youtube-proxy 等）在 en-core。

## 搬迁顺序

1. 建立 `packages/en-*` 与路径 alias，行为不变  
2. en-app、en-platform  
3. en-ui  
4. en-core（抽出 IPC 实现）  
5. en-windows（窗口、按领域 preload、注册编排）  
6. en-envs（默认资源与常量引用）

禁止第一步即拆分 `main.cjs` 行为。

## 考虑过的方案

- **继续单目录 `electron/main.cjs` + 单文件 preload**：改动少，但 IPC 与窗口逻辑继续纠缠，难以满足「一开始就统一管理 IPC」。  
- **独立第七包 en-ipc**：边界清晰，但与 en-app 的 ports 重复，包数量增加；改为 **en-app/ipc** 作为注册表。  
- **preload 单文件到稳定后再拆**：维护期易出现 channel 漏登记；采纳 **自始按领域拆分 preload**，与注册表领域对齐。

## 后果

重构完成前目录会短暂双轨；`package.json` 的 `main`、Vite 入口与 `bundle-note-run` 需指向新路径。违反依赖方向或手写 channel 字符串的 PR 应被拒绝。产品 ADR（0001–0010）不变；AI 配置优先级仍服从 ADR 0004。