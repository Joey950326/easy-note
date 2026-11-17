# packages 布局

六包搬迁进行中。`en-app` 的 ports、用例与 `note-run` 已位于 `packages/en-app/`（`src/application/` 保留短期 re-export）。主进程服务（AI 配置、媒体桥、Prisma 工作区、note-run 桥、平台请求策略、YouTube 代理与 en-core IPC handlers）已位于 `packages/en-core/`（`electron/` 保留薄 re-export 与窗口装配）。`en-platform` 平台适配已位于 `packages/en-platform/`（`src/platform/` 保留短期 re-export）。`en-ui` 的工作区与完整笔记双入口、组件库与 preload 薄适配（持久化封装等）已位于 `packages/en-ui/`（`src/renderer/`、`src/components/` 保留短期 re-export）。窗口与 preload 仍按 ticket 迁入。

| 目录 | 职责 |
|------|------|
| `en-app` | ports、用例、IPC 契约 |
| `en-ui` | React |
| `en-platform` | 平台适配 |
| `en-core` | 主进程服务 |
| `en-windows` | 窗口与 preload 装配 |
| `en-envs` | 默认配置与图标 |

TypeScript / Vite 别名：`@en-app/*` … `@en-envs/*`。