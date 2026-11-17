# en-envs

出厂默认配置与静态图标路径（**不含 API Key**，见 ADR 0004、ADR 0011）。

## 默认常量

| 文件 | 用途 |
| --- | --- |
| `defaults.json` | **单一数据源**：AI `baseUrl` / `model`，YouTube 代理出厂模板 |
| `defaults.ts` | TypeScript 侧导出（Vite / Vitest） |
| `defaults.cjs` | Electron 主进程 CommonJS 读取同一 JSON |

修改 `defaults.json` 后请执行 `npm run generate:factory-defaults`，会再生 `packages/en-app/factory-defaults.ts`（`en-app` 不直接 import 本包，见 ADR 0011）。

AI 配置优先级与合并逻辑仍在 `packages/en-app/ai-config.ts`；此处仅提供缺省时的非敏感值。

YouTube 代理：`127.0.0.1:10808` HTTP，对应常见 v2rayN 本地端口；用户 `userData/youtube-proxy.json` 保存后仍覆盖出厂默认。

## 图标路径

| 文件 | 用途 |
| --- | --- |
| `icons.json` | 相对仓库根目录的图标路径（源 SVG、打包 PNG/ICO、渲染进程 `public`） |
| `icon-paths.ts` / `icon-paths.cjs` | `resolveIconPath` / `resolveApplicationIconPath` 供构建脚本与 `electron/main.cjs` 使用 |

生成图标：`node scripts/generate-app-icon.mjs`（读写路径来自 `icons.json`）。