# 界面语言用 i18next，存于 renderer localStorage

Easy Note 壳子 UI 支持 **界面语言**（`zh-CN` 与 `en`），与 **字幕偏好** 无关。文案用 **i18next** 与 **react-i18next** 管理，共享包 `packages/en-i18n` 初始化；两个 Vite 入口（主工作区与 **完整笔记** 窗口）共用同一套 locale 与单 namespace 的 JSON 目录。用户选择在 **设置对话框** 的 **通用设置** 分区修改；偏好写入 renderer 的 `localStorage`（`easy-note.ui-locale`），首次无记录时按系统语言推断，无法匹配时回退 `zh-CN`。切换后即时 `changeLanguage`，已打开的完整笔记窗口通过同一存储键的跨窗通知同步。第一期只翻译壳子 UI；AI prompt、平台网页与笔记正文不在此列。**笔记技能** 的触发令牌仍为 `/整理笔记`，仅菜单上的 **技能显示名** 随界面语言变。用户可见的已知错误串优先在 renderer 用翻译键展示，`en-app` 暂不改为 error code。

## 考虑过的方案

- **自建 React Context + JSON**：依赖少，但双入口、回退与测试 harness 要自己维护；与现有 Electron + 双 HTML 入口的长期成本偏高。
- **界面语言走主进程 IPC / 数据库**：与字幕偏好、YouTube 代理等设置混在同一持久化层；界面语言不改变工作区与平台会话，第一期不必上 IPC。
- **笔记技能命令随 locale 变化（如 `/tidy-note`）**：英文体验更好，但对话历史、note-run 与测试全表要改；第一期固定 `/整理笔记` 为稳定令牌。
- **第一期顺带按界面语言改 AI 生成语言**：与字幕、技能命令缠在一起；单独立项更清晰。
- **i18n 同期引入 Zustand 等工作区全局 store**：界面语言由 i18next 与 `localStorage` 承担即可；与工作区状态外提混在同一期会放大 diff 与测试面，若未来需要 store 须单独立项与 ADR。