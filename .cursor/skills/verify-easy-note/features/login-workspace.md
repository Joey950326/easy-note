# Login and workspace

The user signs in with a local username/password and reaches the video workspace with sidebar navigation and the video URL form.

## Sub-features

- `login-success` — valid credentials show the workspace.
- `login-fail` — invalid credentials show an alert and stay on login.
- `workspace-chrome` — sidebar shows 笔记工作区 and 设置.

## How to get to it (user POV)

- Open the app (Electron window or dev renderer URL).
- Land on **登录 Easy Note** when no remembered session.

## Driving it with cursor-ide-browser

Preconditions:

- Doctor passes for `http://127.0.0.1:5173/`.
- `browser_navigate` to that URL.

- **Fill credentials.** `browser_fill` textbox `用户名` → `user`, then `browser_fill` textbox `密码` → `123456`. If the password field refuses fill, use `browser_type` after clicking the password ref.
- **Submit.** Click button `登录` only after both fields are set; a lone click can show `用户名或密码错误`.
- **Proof workspace.** Snapshot shows region `视频工作区` and textbox `视频 URL`; screenshot includes the sidebar `笔记工作区`.
- **Negative (optional).** Wrong password → role `alert` with 用户名或密码错误, heading `登录 Easy Note` still present.

## Gotchas

- Remembered session in `localStorage` may skip login; use a fresh browser profile/tab or clear site data if you need the login form.
- Electron `safeStorage` warnings in terminal are benign in dev.
