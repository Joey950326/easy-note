# 06: 抽出 en-core（持久化、桥接与 IPC handlers）

Status: resolved

## What to build

Prisma 工作区持久化、note-run 桥接、userData 上的 AI 配置与 YouTube 代理、媒体桥、平台请求策略等主进程**服务实现**位于 `packages/en-core`。en-core 实现 en-app IPC 注册表中归属「核心服务」的 handlers，**不创建 BrowserWindow**。本地用户仍能通过工作区保存与恢复当前视频、字幕、看点、笔记与对话；未完成生成任务仍按 ADR 0006 可续跑。

## Blocked by

02（en-app IPC 契约注册表）  
03（迁入 en-app）

## Acceptance criteria

- [x] Handler 实现使用注册表 channel 常量，无散落字符串
- [x] note-run bridge 与 Prisma 路径行为不变
- [x] en-core 不 import en-windows；可依赖 en-app、en-envs
- [x] 相关 electron 与 application 持久化/note-run 测试通过
- [x] 既有完整 `npm test` 全绿
- [x] 本 ticket 不要求主入口已完全瘦身（可与 07 衔接）