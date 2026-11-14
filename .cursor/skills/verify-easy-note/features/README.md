# Easy Note verification map

Maintained recipes for user-visible behavior. Read this index, then open the feature file for the journey under test.

## Baseline preconditions

- Renderer reachable at `http://127.0.0.1:5173/` (`npm run dev` running for full stack).
- `node scripts/verify-easy-note/doctor.mjs` exits 0.
- Browser harness: cursor-ide-browser MCP, one tab on the renderer URL.
- Default login: `user` / `123456` (local account; first login may create the user).
- Do not start a second dev server while another agent or the user owns 5173.

## Driving conventions

- Prefer **ARIA** roles and accessible names from the table in `../SKILL.md`.
- Start from logged-out home unless a feature file says otherwise.
- Network loads (Bilibili/YouTube URLs) depend on platform access; failures belong in that feature's Gotchas, not weakened steps.
- Restore: logout only if the feature requires it; do not clear Electron `userData` from the harness.

## Proof and skip reporting

- Capture snapshot + screenshot into `.scratch/verify-easy-note/evidence/<RUN_ID>/`.
- Record which feature ID and entry point you used in `proof.json`.
- If a precondition is unmet (doctor fail, no network), stop and document; do not substitute a different path as "verified".

## Feature entry contract

Each feature file: H1, intro paragraph, then H2s **Sub-features**, **How to get to it (user POV)**, **Driving it with cursor-ide-browser**, **Gotchas**.

## Features

- [Login and workspace](./login-workspace.md) — auth gate and main shell.
- [Load video](./load-video.md) — URL form and metadata panel.
- [Subtitle navigation](./subtitle-navigation.md) — cue jumps while paused.
- [Playback controls](./playback-controls.md) — play/pause and progress display.
- [Note conversation](./note-conversation.md) — collapsed note entry and Enter to send.
