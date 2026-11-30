# Scratchpad

A lightweight, single-file note collector for long Claude Code sessions.

Collect points from Claude’s answers, group them (questions, to-dos, concerns, plain notes), reorder them, and copy them back in the format you need. Optionally connect to your local `.claude` folder so notes stay tied to individual sessions.

Everything runs in the browser. There is no network call, account, or analytics.

Built with [UI SDK](https://ui-sdk.dev/) (`@ui-sdk/web` and `@ui-sdk/core`). Selection, roving focus, and reordering come from `createSelection`, `createRovingFocus`, and `createReorder`. Menus, dialogs, tabs, the command palette, toasts, and the answer lists use UI SDK components, which bring the keyboard and screen-reader behavior with them.

## Features

- **Notes view** — add, select, multi-select, drag-reorder with the pointer or Alt+arrow, inline-edit, mark as copied, undo deletes
- **Note types** — questions, to-dos, concerns, and plain notes, from the composer toggles or a `?`, `[]`, or `!` prefix
- **Claude’s answer view** — splits the latest (or previous) assistant reply into clickable blocks; click to turn them into notes
- **Session integration** — connect once to your `.claude` folder (File System Access API); follows the active Claude Code session or lets you pin one; stores notes in `.claude/scratchpad/`
- **Copy formats** — one line, bullets, numbered list, or Markdown (with optional intro line and grouping by type)
- **Command palette** — Ctrl+K, with typeahead over the pad’s actions
- **Polish** — light/dark theme, presentation mode, keyboard shortcuts, toasts

## Usage

Open `scratchpad.html` in a modern browser. Chrome or Edge is needed for the optional folder connection. No build step is required to use the file.

1. Type notes in the composer, or switch to the “Claude’s answer” tab after connecting a folder.
2. Select notes and copy them in your preferred format.
3. (Optional) Click “Connect” and pick your `.claude` folder to enable per-session persistence and the answer parser.

Notes fall back to `localStorage` when no folder is connected.

## Build

The page you open is generated from `src/` so the shipped file stays one self-contained HTML document.

```bash
npm install
npm test
npm run build
```

`npm run build` writes `scratchpad.html` at the repo root. `npm run dev` starts a Vite dev server.

## Requirements

- Modern browser
- Optional: local Claude Code installation with a `.claude` folder (for session features)

## License

MIT — see [LICENSE](LICENSE).

UI SDK is included under the Apache License 2.0, Copyright 2026 Vercel, Inc. See [THIRD-PARTY-ui-sdk-LICENSE.txt](THIRD-PARTY-ui-sdk-LICENSE.txt) and [NOTICE](NOTICE).
