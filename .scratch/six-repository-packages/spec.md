# 六包仓库划分与 IPC 单一注册表

Status: ready-for-agent

## Problem Statement

Easy Note 的工作区、平台适配、主进程与渲染进程之间的能力，目前分布在 `electron/main.cjs`、单文件 `preload`、以及 `src/application`、`src/platform`、`src/renderer` 等多处目录中。随着 IPC 通道增多，通道名字和负载类型容易在 main、preload、渲染层各自维护，出现漏注册、命名不一致或 `ai-config` 一类逻辑在主进程与应用层双份漂移。

维护者与 Agent 需要在不改变产品行为（工作区、视频加载、生成看点与笔记、笔记对话等，见 `GLOSSARY.md`）的前提下，把代码按职责收拢为六个可演进包，并从重构第一步起用 **单一 IPC 契约** 管理所有 `easy-note:*` 通道。

## Solution

在仓库根目录保留单一 `package.json`，在 `packages/` 下引入六个目录（`en-app`、`en-ui`、`en-platform`、`en-core`、`en-windows`、`en-envs`），对齐 ADR 0011 中的职责与依赖方向。后续可演进为 npm workspace，但本 spec 不要求第一步就拆多个 package manifest。

**IPC**：通道常量、领域分组与请求/响应类型仅在 **en-app** 的 IPC 注册表定义一次；**en-windows** 负责按领域拆分 preload、`ipcMain` 注册编排；**en-core** 提供主进程 handler 实现且不创建 `BrowserWindow`。自骨架落地起即禁止在其它位置手写 channel 字符串。

按 ADR 0011 规定的顺序分阶段搬迁代码，每个阶段结束后应用仍可开发、测试、打包，且工作区对用户可见行为与既有 ADR（0001–0010）一致。

## User Stories

### 维护者与 Agent

1. 作为维护者，我希望一眼看出一段代码属于窗口、主进程服务、平台适配、应用规则还是 UI，以便修改时不会误触错误进程边界。
2. 作为维护者，我希望新增或修改 IPC 时只改 IPC 注册表一处，以便 preload 与 main 不会各写各的通道名。
3. 作为维护者，我希望 preload 按领域分文件且与注册表领域一一对应，以便阅读 bridge 时与业务分区一致。
4. 作为维护者，我希望 en-core 不依赖 en-windows 的源码，以便 handler 逻辑不反向拖入窗口创建代码。
5. 作为维护者，我希望 en-ui 不直接 import en-core 或 en-windows 源码，以便渲染进程边界保持清晰。
6. 作为维护者，我希望 en-platform 只依赖 en-app 的端口与类型，以便平台适配不包含 React 或 Electron 窗口 API。
7. 作为维护者，我希望搬迁顺序固定且可分段合并，以便每个 PR 不会长时间处于不可运行状态。
8. 作为维护者，我希望违反包依赖方向的 import 能在后续通过检查被发现，以便架构不会再次糜烂。
9. 作为 Agent，我希望 spec 与 ADR 0011 明确 handler 归属（窗口相关 vs 核心服务），以便实现 ticket 时不必重新争论边界。
10. 作为 Agent，我希望有自动化检查证明注册表、preload 暴露与 `ipcMain` 注册一致，以便漏 channel 在 CI 中失败而非线上才发现。

### 本地用户（行为不变）

11. 作为本地用户，我希望重构后仍能登录并进入工作区，以便日常视频笔记流程不中断。
12. 作为本地用户，我希望在工作区主区域浏览网页、加载内置平台视频、播放与使用播放传输栏的体验不变，以便 ADR 0003、0007 所描述的行为仍成立。
13. 作为本地用户，我希望生成看点、生成笔记、重新生成、刷新字幕、笔记对话与 `/整理笔记` 的语义不变，以便 ADR 0006、0009 仍成立。
14. 作为本地用户，我希望完整笔记仍在独立窗口阅读且同时只有一个完整笔记窗口，以便 ADR 0008、0010 仍成立。
15. 作为本地用户，我希望在设置里配置 AI 连接后保存的 AI 配置优先于环境变量，且出厂配置不包含 API Key，以便 ADR 0004 仍成立。
16. 作为本地用户，我希望 Bilibili 与 YouTube 平台绑定、YouTube 代理仅影响 YouTube 的行为不变，以便词汇表中的平台与会话语义仍成立。
17. 作为本地用户，我希望应用重启后仍能恢复当前视频、字幕、看点、笔记与未完成的生成任务（在 ADR 0006 允许范围内），以便工作区持久化语义不变。
18. 作为本地用户，我希望笔记导出与完整笔记窗口中的复制、导出、外链打开仍可用，以便不失去已有能力。

### 开发与发布

19. 作为开发者，我希望 `npm run dev`、`npm test`、`npm run build` 在搬迁各阶段仍可用，以便不必为目录搬家冻结开发。
20. 作为开发者，我希望 note-run 仍由主进程侧桥接加载且可 bundle，以便生成看点与生成笔记的长任务边界不变。
21. 作为开发者，我希望 Prisma 与工作区 SQLite 仍写在 userData，以便用户数据路径不因目录调整而改变。
22. 作为开发者，我希望 Vite 仍服务主工作区与完整笔记双入口，以便 UI 构建方式与用户可见路由不变。
23. 作为开发者，我希望默认 baseUrl、模型名、代理端口模板与图标集中在 en-envs，以便出厂默认与用户数据（userData 中的 AI 配置等）分离。
24. 作为开发者，我希望 en-app 承载 note-run 全量编排逻辑且仅有一份 AI 配置 precedence 实现，以便消除主进程 CJS 与应用层 TS 的双份规则。

### IPC 领域（与当前 bridge 能力对齐）

25. 作为维护者，我希望工作区持久化相关通道在工作区领域中注册，以便与分析结果、笔记对话保存一致管理。
26. 作为维护者，我希望视频分析与笔记追问、整理笔记相关通道在 AI 领域中注册，以便与 note-run 边界一致。
27. 作为维护者，我希望平台会话、平台请求代理相关通道在平台领域中注册，以便与平台会话词汇表一致。
28. 作为维护者，我希望平台浏览与登录独立窗口相关通道在平台浏览领域中注册，且实现靠近窗口宿主，以便与设置里的平台管理（非浏览）区分。
29. 作为维护者，我希望受控媒体打开与关闭相关通道在媒体领域中注册，以便与媒体桥语义一致。
30. 作为维护者，我希望 AI 配置与 YouTube 代理相关通道在设置领域中注册，以便与设置对话框分区一致。
31. 作为维护者，我希望完整笔记窗口相关通道在完整笔记领域中注册，以便与「完整笔记」独立窗口词汇一致。
32. 作为维护者，我希望 Markdown 导出相关通道在导出领域中注册，以便与笔记导出词汇一致。

## Implementation Decisions

- **架构来源**：以 `docs/adr/0011-six-repository-packages.md` 为权威；产品词汇不改 `GLOSSARY.md`（六包为实现边界，非领域术语）。
- **六个包职责**：en-app（ports、用例、note-run 逻辑、IPC 契约）；en-platform（`bilibili/`、`youtube/`、`common/` 路由与适配）；en-ui（React 双入口、组件、preload 薄适配器）；en-core（Prisma、note-run 桥、userData 服务、主进程 IPC handlers，无 BrowserWindow）；en-windows（窗口、按领域 preload、IPC 注册编排）；en-envs（非敏感出厂默认与图标，无 API Key）。
- **依赖方向**：en-platform → en-app；en-ui → en-app、en-platform；en-core → en-app；en-windows → en-core、en-envs；en-app 不依赖其它 en-*；en-core 不得依赖 en-windows；en-ui 不得依赖 en-core/en-windows 源码。
- **IPC 契约层（en-app）**：注册表包含全部现有 `easy-note:*` invoke 通道；按领域分组建议为 workspace、ai、platform、platform-browser、media、settings、complete-note、export（export 可并入 workspace，但注册表须覆盖现有 preload 暴露项）。
- **IPC 装配层（en-windows）**：单一注册入口将注册表中的 channel 绑定到 handler；preload 按领域多文件组装 `contextBridge`，仅引用注册表常量；禁止第二份 channel 列表。
- **Handler 归属**：complete-note 与 platform-browser 与窗口生命周期强相关的实现可在 en-windows；工作区持久化、AI/note-run、platform-fetch、media、ai-config、youtube-proxy 等在 en-core。
- **en-app 与 Electron 适配**：Electron 专用的 persistence/session 薄封装放在 en-ui 适配层，不进入 en-app 核心用例；Prisma 实现放在 en-core。
- **browse-address 类策略**：归属 en-app；平台 URL 识别不得长期反向依赖 platform 实现包（搬迁 en-platform 时应将 URL 规则收口到 app 或 platform 子包对 app 的显式注册）。
- **AI 配置**：precedence 逻辑只在 en-app 实现一份；主进程持久化通过 en-core 调用；en-envs 仅提供默认 baseUrl/model 等非密钥项（ADR 0004）。
- **物理布局**：根目录保留 `tests/`、`scripts/`、`package.json`；业务代码迁入 `packages/en-*`；构建入口（Electron main、Vite、bundle-note-run）随阶段改指向，但禁止第一步就更改运行时行为。
- **搬迁顺序**：（1）空包 + 路径 alias + IPC 注册表骨架；（2）en-app、en-platform；（3）en-ui；（4）en-core 抽 IPC；（5）en-windows 窗口与 preload；（6）en-envs 默认资源。禁止第一步就拆分 `main.cjs` 行为。
- **IPC 运行时产物（Q23 共识）**：channel 常量宜通过 bundle 产出一份可供 CJS preload/register 共用的产物，避免 preload 无法直接 import TypeScript 而产生重复列表；类型留在 TypeScript 侧供 en-ui/en-core。
- **单包演进**：当前不强制六个独立 `package.json`；目录与 import 边界先就位，workspace 为后续 effort。

## Testing Decisions

### 什么算好测试

- 断言**对外可观察行为**与**架构不变量**，不断言内部文件位置（搬迁过程中路径会变）。
- 重构阶段优先 **全量回归**：既有 `npm test` 套件通过即默认产品语义未漂移。
- IPC 测试断言**契约一致性**（注册表 ↔ preload ↔ 主进程注册），而非单个 handler 的实现细节。

### 测试接缝（优先最高、最少接缝）

1. **主接缝：IPC 契约一致性（新建）**  
   - 遍历 en-app IPC 注册表中的 invoke 通道，断言每个通道在 preload 组装后的 API 与主进程注册表中均存在，且领域分组与 ADR 一致。  
   - 放在现有 **electron 测试层**（与 `tests/electron/ai-config.test.ts` 等同级），因涉及 bridge 与 main 注册，而非纯应用层单测。

2. **回归接缝：应用与工作区行为（既有）**  
   - 继续依赖 `tests/application/*` 与 `tests/electron/*` 全绿，覆盖工作区、播放器、字幕、平台、note-run、设置等；不在本 spec 中新增重复的用户旅程用例，除非搬迁破坏现有测试路径需最小修正。

3. **可选后续接缝（本 spec 不强制第一步实现）**  
   - 静态依赖检查（en-ui 不 import en-core 等）可作为 script，非用户可见行为，放在架构 ticket 末期。

### 模块与先验

- **en-app/ipc**：纯数据与类型，可由单元测试校验注册表完整性与领域划分，无需 Electron。  
- **Prior art**：`tests/electron/*.test.ts` 测 main 侧配置与桥接；`tests/application/*` 测工作区与 ports 注入；`tests/fixtures/electron-main.fixture.ts` 可作 IPC 测试夹具参考。

**请维护者确认**：若同意「IPC 一致性测试 + 全量 vitest 回归」作为本 effort 的主验收接缝，即可在 `/to-tickets` 中把该断言写入首个或紧随注册表之后的 ticket。

## Out of Scope

- 本 effort **不**改变 `GLOSSARY.md` 产品词汇或 ADR 0001–0010 的用户可见语义。
- **不**引入第七个顶层包（如独立 en-ipc）；契约留在 en-app。
- **不**在第一步启用 npm workspaces 或多 `package.json`（除非某 ticket 明确仅为将来铺路且不改变安装方式）。
- **不**重写工作区 UI 布局、不合并 en-ui 入 en-app、不把应用层改名为 en-types。
- **不**新增内置平台或改变平台绑定模型。
- **不**要求在本 effort 内完成所有静态 import  lint 规则（可列为后续 ticket）。
- **不**改变 SQLite schema 或 Prisma 模型形状（仅路径与模块归属可变）。
- **不**在 en-envs 或出厂资源中放置真实 API Key。

## Further Notes

- ADR 0011 当前 `status: proposed`；开始实现首个 ticket 前宜标记为 `accepted`。  
- 下一步 skill：`/to-tickets`，按搬迁顺序拆 ticket 并声明 blocking edges（IPC 注册表应阻塞 preload/register 拆分）。  
- 实现 ticket 时使用 `/implement` 并配合 `/tdd`；首个 slice 建议仅为目录 alias + 注册表列出**现有**全部通道 + 一致性测试红灯变绿前的登记占位。  
- 双轨期可能短暂存在旧路径与新 `packages/` 并存；每个 PR 应注明如何运行测试与 dev。