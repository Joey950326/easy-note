## Agent skills

### Issue tracker

Issues live as local Markdown files under `.scratch/<feature-slug>/`. See `docs/agents/issue-tracker.md`.

### Triage labels

Uses the default five triage labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, and `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context domain documentation uses root `GLOSSARY.md` and `docs/adr/`. See `docs/agents/domain.md`.

### Git 提交

Commit message 使用中文，格式为 `type: 描述`（无前导方括号；Husky `commit-msg` 钩子校验，见 `scripts/verify-commit-message.mjs`）。

- **type**：`feat`、`fix`、`docs`、`style`、`styles`、`refactor`、`test`、`chore`、`perf`、`build`、`ci`、`revert`
- **描述**：冒号后正文，1–200 字符

示例：`feat: 新增系统托盘最小化行为`

Husky `pre-commit` 依次执行：

1. `lint-staged`：仅对暂存的 `packages/**/*.{ts,tsx}` 运行 ESLint（配置见 `eslint.config.js`）
2. `npm run typecheck`（`tsc --noEmit -p tsconfig.precommit.json`，不含 `tests/`）

全量 lint：`npm run lint`（`--quiet` 仅报 error；hooks 依赖为 warning）。暂存区与 `pre-commit` 使用 `eslint --quiet`。

`typescript` 固定在 `~5.9`（与 `typescript-eslint` 兼容；避免误升到 TS 7）。克隆仓库后执行 `npm install` 以安装 Git 钩子。

### GitHub 发版

推送语义化 tag（如 `v1.1.0`）会触发 `.github/workflows/release.yml`：在 `windows-latest` 上执行 `npm run package:win`（版本来自 `GITHUB_REF`），并将 `release/Easy Note Setup <version>.exe` 挂到对应 GitHub Release。本地仍用交互式 `npm run package:win`；CI 可设 `EASY_NOTE_PACKAGE_VERSION` 覆盖 tag。
