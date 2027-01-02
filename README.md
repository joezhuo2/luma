<p align="center"><img src="docs/images/banner.png" alt="Luna" width="100%"></p>

![React](https://img.shields.io/badge/React-18.3-61DAFB?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-5.4-646CFF?logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind-3.4-06B6D4?logo=tailwindcss&logoColor=white)
![Tests](https://img.shields.io/badge/tests-3676%20passing-brightgreen)
![Version](https://img.shields.io/badge/version-0.24.8-6366F1)
![License](https://img.shields.io/badge/License-MIT-green)

> A personal dashboard for Windows: tasks, calendar, mail, money, trades, study, weather and your Obsidian notes, behind one glass interface and one command palette, with a taskbar and a file explorer of its own. Your data stays on your device.

<p align="center"><img src="docs/images/luna-tour.avif" alt="A tour of Luna on the desktop: The Pulse, The Engine, The Horizon, The Orbit, The Vault, The Ledger, The Courier, The Voyage, The Signal, The Atmosphere, The Observatory, The Archive, The Nebula, Terminal, The Portal, The Arcade and Settings, then the taskbar and Luna Files" width="100%"></p>

Current release: **v0.24.8** — see [CHANGELOG.md](CHANGELOG.md) for release history.

[Features](#-features) • [Install](#-install-windows) • [Quick start](#-quick-start) • [Screenshots](screenshots.md) • [Project structure](project-structure.md) • [Contributing](CONTRIBUTING.md) • [License](#-license)

---

## ✨ Features

Every page and setting is described in **[features.md](features.md)**, and pictured in **[screenshots.md](screenshots.md)**.

| Page | What it does |
|------|--------------|
| **🏠 [The Pulse](features.md#the-pulse-home)** | Your day at a glance, on cards you can move, resize and pin from other pages, with layout presets |
| **🪐 [The Orbit](features.md#the-orbit-reviews-and-habits)** | Habits, mood, and weekly, monthly and yearly reviews |
| **📋 [The Engine](features.md#the-engine-tasks)** | Tasks with subtasks, repeats, snoozing, a board, and a Pomodoro timer |
| **📅 [The Horizon](features.md#the-horizon-google-calendar)** | Google Calendar with several accounts and drag-to-time-block |
| **📬 [The Courier](features.md#the-courier-mail)** | Gmail and Outlook in one search, sorted into bills, subscriptions, orders and security |
| **💰 [The Vault](features.md#the-vault-money)** | Spending, budgets, accounts and goals, filled in from your banks and mail, and a wishlist that tracks prices |
| **📈 [The Ledger](features.md#the-ledger-trades)** | A trade journal built from Wealthsimple order emails |
| **🧭 [The Voyage](features.md#the-voyage-job-hunt)** | Job search, tailored resumes and filled-in forms by chat, applications, follow-ups and call prep |
| **📡 [The Signal](features.md#the-signal-post-studio)** | Chat about your X and LinkedIn posts, draft and queue new ones, answer replies, and make and track Instagram reels |
| **🌤️ [The Atmosphere](features.md#the-atmosphere-weather)** | Canadian weather, air quality and UV under a living sky |
| **📖 [The Archive](features.md#the-archive-obsidian-vault)** | Read, search and edit your Obsidian vault |
| **🔭 [The Observatory](features.md#the-observatory-study)** | Study topics and courses, spaced repetition, and an AI that answers from your PDFs |
| **🌌 [The Nebula](features.md#the-nebula-coding-agent)** | A coding agent for your project folders |
| **🌀 [The Portal](features.md#the-portal-web-apps)** | Discord, Instagram and other web apps, signed in and in one place |
| **🎮 [The Arcade](features.md#the-arcade-daily-games)** | Daily games with streaks and scores |
| **⌨️ [Terminal](features.md#terminal)** | Luna Terminal, a native terminal with tabs, split panes, suggestions, and PowerShell, Command Prompt, Git Bash and WSL |

Two native programs carry Luna into Windows itself. Both are optional, and switching one off brings the Windows version back:

| Program | What it does |
|---------|--------------|
| **🧷 [Taskbar](features.md#taskbar)** | Replaces the Windows taskbar: Start and search, cards for your day, live system graphs, disk space cleanup, the Recycle Bin, clipboard history, dictation, copying text from the screen, and an uninstaller that removes what apps leave behind |
| **📁 [Luna Files](features.md#files)** | Replaces File Explorer: tabs, split view and columns, previews with `Space`, instant search and filters, renaming many files at once, archives that open like folders, colour tags, Git marks, and undo |

Across the app: [links between items of any section, and Send to](features.md#related-send-to-and-hints), [one box to log or ask anything](features.md#log-or-ask), a [command palette](features.md#command-palette), [global hotkeys and a tray icon](features.md#desktop-app), [notifications](features.md#notifications), [privacy mode](features.md#privacy-mode), and a switch to [uninstall any page](features.md#packages) you do not use.

> [!TIP]
> Press `Alt+Shift+Space` anywhere in Windows to search everything, or type `add Buy milk` or `log 25 for Lunch`.

---

## 💾 Install (Windows)

1. Download `Luna_<version>_x64-setup.exe` from the [latest release](https://github.com/joezhuo2/luna/releases/latest) and run it. It installs for your user only and adds a star icon to the tray.
2. On Home, use the **Finish setting up** card to add the keys for the services you want. All of them are optional.
3. In **The Archive**, choose your Obsidian vault folder if you have one.

> [!WARNING]
> The installer is code signed since v0.24.0, but Windows can still say "Windows protected your PC" until it has seen the new certificate often enough. Click **More info**, then **Run anyway**.

Updates install in place from **Settings → Install & update**.

### First-run setup

There is no account and no sign-in. These keys unlock the connected pages:

| For | Keys | How |
|-----|------|-----|
| Calendar and Gmail | Google client ID and secret | [The Horizon → Setup](features.md#the-horizon-google-calendar) |
| Bank sync | Plaid client ID and secret | [Bank connections](features.md#bank-connections-plaid) |
| AI features | Your Claude, Codex or Gemini plan, or a key for Claude, NVIDIA NIM or OmniRoute | **Settings → AI** |

Enter the first two in **Settings → Startup → Local API keys**, then restart from the tray with **Quit Luna**.

> [!NOTE]
> Coming from v0.16 or older? Your data was in Supabase. The first launch copies it to this device, asking for your old email and password if you were signed out. Nothing is deleted there. **Start fresh without importing** skips it; to be asked again, delete `data\meta.json` in the folder below.

### Your data

| What | Where |
|------|-------|
| Tasks, money, habits, reviews | `%APPDATA%\com.luna.desktop\data\` |
| Settings, keys, connected accounts, chats | `%APPDATA%\com.luna.desktop\` |
| Logs | `%LOCALAPPDATA%\com.luna.desktop\logs\` |

> [!IMPORTANT]
> Nothing is backed up for you. Copy the `data` folder to back up or move your data. [docs/PRIVACY.md](docs/PRIVACY.md) lists everything stored and everything sent, and to whom.

---

## 🚀 Quick start

To run from source you need Node.js 20 or newer. An Obsidian vault is optional.

```bash
git clone https://github.com/joezhuo2/luna.git
cd luna
npm install
cp .env.example .env.local
npm run dev
```

Open http://localhost:8080. [`.env.example`](.env.example) explains every key, such as `OBSIDIAN_VAULT_PATH` for your notes. Restart the dev server after changing one.

> [!CAUTION]
> `.env.local` holds secrets. It is git-ignored and read only by the local server: never commit it, and never give a secret a `VITE_` prefix, which would put it in the browser bundle.

| Command | Does |
|---------|------|
| `npm run dev` | Web app on port 8080 |
| `npm run dev:desktop` | Desktop window (needs Rust) |
| `npm run build:desktop` | Windows installer |
| `npm run lint`, `npm run typecheck`, `npm test` | The checks CI runs |

Building the installer, releasing, theming and adding a page are in [CONTRIBUTING.md](CONTRIBUTING.md#working-on-the-code).

---

## 🏗️ Tech stack

React 18, TypeScript, Vite, Tailwind and shadcn/ui, with TanStack Query and Framer Motion. A local Node API stores everything as JSON files. The desktop app is Tauri 2 (Rust) with WebView2; the taskbar and Luna Files are native Rust on Direct2D. Tests run on Vitest and Playwright. [project-structure.md](project-structure.md) shows where everything lives.

---

## 📄 License

[MIT](LICENSE)
