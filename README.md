<div align="center" style="text-align:center">
  <img src="build/logo/png/icon-128.png" width="96" alt="Easy Note" />
  <h1 align="center" style="text-align:center">Easy Note</h1>
  <p align="center" style="text-align:center">Pull the subtitles, then turn them into highlights, notes, and a chat.</p>
  <p align="center" style="text-align:center">
    <a href="https://github.com/Joey950326/easy-note/releases/tag/v1.1.0"><img alt="release" src="https://img.shields.io/badge/release-v1.1.0-2ea44f?logo=github" /></a>
    <a href="https://www.electronjs.org/"><img alt="Electron" src="https://img.shields.io/badge/Electron-47848F?logo=electron&logoColor=white" /></a>
    <a href="https://react.dev/"><img alt="React" src="https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white" /></a>
    <a href="https://www.typescriptlang.org/"><img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white" /></a>
    <a href="https://vite.dev/"><img alt="Vite" src="https://img.shields.io/badge/Vite-646CFF?logo=vite&logoColor=white" /></a>
    <a href="https://tailwindcss.com/"><img alt="Tailwind CSS" src="https://img.shields.io/badge/Tailwind_CSS-06B6D4?logo=tailwindcss&logoColor=white" /></a>
    <a href="https://www.prisma.io/"><img alt="Prisma" src="https://img.shields.io/badge/Prisma-2D3748?logo=prisma&logoColor=white" /></a>
    <a href="https://www.sqlite.org/"><img alt="SQLite" src="https://img.shields.io/badge/SQLite-003B57?logo=sqlite&logoColor=white" /></a>
    <a href="https://www.i18next.com/"><img alt="i18next" src="https://img.shields.io/badge/i18next-26A69A?logo=i18next&logoColor=white" /></a>
  </p>
  <p align="center" style="text-align:center">English | <a href="./README.zh-CN.md">简体中文</a></p>
</div>

<p align="center">
  <img src="docs/screenshots/youtube-highlights.jpg" alt="Highlights for a YouTube video" width="720" />
</p>

## Overview

Open a Bilibili or YouTube video in Easy Note. It pulls the subtitles, then writes the highlights and a note from them. Anything you still want to ask goes in the chat under the note.

## Features

- **Bilibili and YouTube.** Browse either site in the app and load the video.
- **Sign-in.** The app account is local (`user` / `123456` the first time). Sign in to Bilibili or YouTube on the page, then confirm it in Settings.
- **Subtitles.** The side panel lists the platform subtitles. Each line has a time; click it to jump.
- **Translation.** Translate those subtitles with AI. This does not change the app language.
- **Highlights.** Written from the subtitles. Click a time to seek.
- **Notes.** Overview, key points, things to do, and a one-line summary. You can export Markdown.
- **Chat.** Ask about the note, or type `/整理笔记` to rewrite it.
- **Mini player.** The video keeps playing while you browse.
- **On this computer.** Notes, chat, and site logins stay on your machine.
- **Language.** English or 简体中文.
- **Windows.** The installer is attached to the release for that version tag.

## v1.1.0

Windows x64 installers are published on GitHub Releases.

[Download **v1.1.0**](https://github.com/Joey950326/easy-note/releases/tag/v1.1.0) (`Easy Note Setup 1.1.0.exe`).

## Screenshots

Captured from the Electron app with the interface in English. The video examples use YouTube. The home screen also opens Bilibili.

### Workspace home

Start from Bilibili or YouTube. A video that is already loaded keeps playing in the mini player on this screen.

<p align="center">
  <img src="docs/screenshots/workspace-home.png" alt="Workspace home with Bilibili and YouTube" width="720" />
</p>

### YouTube browsing and mini player

Browse YouTube inside the workspace. Playback continues in a mini player, so you can keep watching while you search and open other pages.

<p align="center">
  <img src="docs/screenshots/youtube-home.jpg" alt="YouTube browsing with the mini player" width="720" />
</p>

### Playback and subtitle extraction

Open a YouTube video in the workspace and Easy Note pulls the platform subtitle track into the side panel. Each cue keeps its timestamp, and selecting one seeks the player.

<p align="center">
  <img src="docs/screenshots/youtube-playback.jpg" alt="YouTube playback with extracted English subtitles" width="720" />
</p>

### Highlights

Highlights are generated from the subtitle text. Each item has a timestamp, a title, and a short description. Selecting one seeks playback to that moment.

### Video notes

The Notes tab shows the generated summary. Open the full note, regenerate it, or ask a follow-up in the chat box. The full note is an overview, key points, action items, and a one-line summary.

<p align="center">
  <img src="docs/screenshots/youtube-notes.jpg" alt="Generated video note for a YouTube video" width="720" />
</p>

### Settings

Sign in to Bilibili or YouTube from the workspace and confirm the binding here. Sessions, notes, and the rest of your workspace stay on this machine.

<p align="center">
  <img src="docs/screenshots/settings-platform.png" alt="Platform settings for Bilibili and YouTube sign-in" width="720" />
</p>

## Installation

### Windows

1. Open [GitHub Releases](https://github.com/Joey950326/easy-note/releases).
2. Download the latest `Easy Note Setup x.y.z.exe` for your tag (currently **v1.1.0**).
3. Run the installer and start Easy Note from the Start menu or desktop shortcut.

**Default local sign-in** (development and first run): username `user`, password `123456`. Change habits for shared machines—this is a local account gate, not cloud auth.

### From source

Requires **Node.js 22+** and **npm**.

```bash
git clone https://github.com/Joey950326/easy-note.git
cd easy-note
npm install
npm run dev
```

Interactive Windows installer build:

```bash
npm run package:win
```

Output: `release/Easy Note Setup <version>.exe`.

## Development

```bash
npm install          # installs Git hooks (Husky) via prepare
npm run dev          # Vite + Electron
npm test             # Vitest
npm run lint         # ESLint (packages)
npm run typecheck    # tsc pre-commit project
npm run build        # production renderer build
npm run package:win  # signed/unsigned NSIS per electron-builder config
```

Commit messages must match `type: description` (e.g. `feat: add tray minimize`); see [AGENTS.md](./AGENTS.md).

## Tech stack

| Area | Stack |
|------|--------|
| Desktop | Electron |
| UI | React 19, Tailwind CSS 4, Radix UI |
| Language | TypeScript (strict) |
| Build | Vite |
| Data | SQLite via Prisma |
| i18n | i18next + react-i18next |
| Packaging | electron-builder (Windows NSIS) |
| Quality | ESLint, Vitest, Husky |

Domain terms and behavior are documented in [GLOSSARY.md](./GLOSSARY.md) and [docs/adr/](./docs/adr/).

## Contributing

Issues and pull requests are welcome on GitHub. Please run `npm run lint` and `npm run typecheck` before opening a PR.