# 03: 迁入 en-app（ports 与用例）

Status: resolved

## What to build

原应用层（ports、note-run 全量逻辑、AI 配置 precedence、浏览加载策略、导出与偏好等用例）物理上位于 `packages/en-app`，且不再依赖将迁往 en-platform 的深层 import 作为长期状态。本地用户通过工作区使用生成看点、生成笔记、笔记对话等行为与搬迁前一致。

## Blocked by

01（六包目录骨架与构建别名）  
02（en-app IPC 契约注册表）

## Acceptance criteria

- [x] 用例与 ports 源码位于 en-app；note-run 编排不在主进程重复实现
- [x] browse-address 等对平台 URL 的依赖已收口（不再长期从即将迁出的 platform 路径反向 import）
- [x] 通过 alias 或短期 re-export 保持旧 import 路径可用（expand 阶段），或一次性更新全部引用且测试绿
- [x] `tests/application` 中与 note-run、ai-config、browse 等相关用例通过
- [x] 既有完整 `npm test` 全绿