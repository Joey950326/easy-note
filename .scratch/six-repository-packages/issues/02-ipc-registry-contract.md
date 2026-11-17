# 02: en-app IPC 契约注册表

Status: resolved

## What to build

所有现有 `easy-note:*` invoke 通道在 **en-app** 的 IPC 注册表中有唯一常量、所属领域分组，以及与各边界负载对齐的请求/响应类型声明。维护者新增通道时只改注册表一处；单元测试可校验注册表完整覆盖当前 preload 暴露的全部 invoke 能力（不需 Electron 启动）。

## Blocked by

01（六包目录骨架与构建别名）

## Acceptance criteria

- [x] 注册表覆盖当前工作区、AI、平台、媒体、设置、完整笔记、导出等领域下全部 invoke 通道（与既有 bridge 能力一致）
- [x] 禁止在注册表之外新增「第二份」通道列表
- [x] 针对注册表结构的单元测试通过（领域划分、无重复 channel、与既有 bridge 清单一致）
- [x] 尚不要求 preload/main 已改接注册表（留给 07）
- [x] 既有 `npm test` 全绿