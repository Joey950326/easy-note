# 01: 六包目录骨架与构建别名

Status: resolved

## What to build

维护者能在仓库中看到六个空的（或仅含 README/占位导出的）`packages/en-*` 目录，且现有 `npm run dev`、`npm test`、`npm run build` 在不搬文件的前提下仍能成功。构建工具（TypeScript、Vite、Vitest、Electron 入口、note-run bundle）已配置好指向未来包路径的 alias 或等价机制，为后续搬迁做准备。

## Blocked by

None（可立即开始）

## Acceptance criteria

- [x] 存在 `packages/en-app`、`en-ui`、`en-platform`、`en-core`、`en-windows`、`en-envs` 六个目录
- [x] 根 `package.json` 的 dev/test/build 脚本仍可运行且行为与搬迁前一致
- [x] 未移动业务源码（允许占位 re-export，但用户可见行为不变）
- [x] `git diff --check` 通过