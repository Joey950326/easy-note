# packages 布局

应用与平台、UI 源码均以 `packages/*` 为规范路径；TypeScript / Vite 通过 `@en-app/*` … `@en-envs/*` 与 `@/components`、`@/lib` 解析。根目录 `electron/` 保留指向 `en-windows` / `en-core` 的薄 re-export 与 `package.json` 主进程入口；`src/` 仅保留 Vite 类型桩。

| 目录 | 职责 |
|------|------|
| `en-app` | ports、用例、IPC 契约 |
| `en-ui` | React |
| `en-platform` | 平台适配 |
| `en-core` | 主进程服务 |
| `en-windows` | 窗口与 preload 装配 |
| `en-envs` | 默认配置与图标 |

TypeScript / Vite 别名：`@en-app/*` … `@en-envs/*`。