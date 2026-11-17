# packages 布局

六包搬迁进行中。`en-app` 的 ports、用例与 `note-run` 已位于 `packages/en-app/`（`src/application/` 保留短期 re-export）。其余业务代码仍在 `src/` 与 `electron/`，后续 ticket 按 `.scratch/six-repository-packages/issues/` 迁入各目录。

| 目录 | 职责 |
|------|------|
| `en-app` | ports、用例、IPC 契约 |
| `en-ui` | React |
| `en-platform` | 平台适配 |
| `en-core` | 主进程服务 |
| `en-windows` | 窗口与 preload 装配 |
| `en-envs` | 默认配置与图标 |

TypeScript / Vite 别名：`@en-app/*` … `@en-envs/*`。