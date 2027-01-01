# Contributing to Luna

Thanks for taking the time to help. Luna is a personal project, so reviews can take a few days.

## Before you start

- **Bugs and small fixes:** open an issue or go straight to a pull request.
- **New features:** open an issue first and describe what you want to build. This saves you from writing something that does not fit the app.
- **Security problems:** do not open a public issue. Follow [SECURITY.md](SECURITY.md).

By taking part you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Set up

You need Node.js 20 or newer. The desktop app also needs Rust and the [Tauri prerequisites](https://tauri.app/start/prerequisites/).

```bash
npm install
```

```bash
npm run dev
```

```bash
npm run dev:desktop
```

`npm run dev` starts the web app. `npm run dev:desktop` starts the Tauri desktop app. The README's [Quick start](README.md#-quick-start) explains the keys in `.env.local`, [project-structure.md](project-structure.md) says what each folder holds, and [APP-MAP.md](APP-MAP.md) maps what you see on screen to its file.

## Make a change

1. Fork the repository and create a branch from `main`, for example `feat/palette-actions` or `fix/task-snooze`.
2. Keep the change small and about one thing. Several small pull requests are easier to review than one large one.
3. Add or update a Vitest test for any new logic.
4. Run the checks below. All three must pass.

```bash
npm run lint
```

```bash
npm run typecheck
```

```bash
npm test
```

## Commits

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/):

```
feat(palette): run task actions from the command palette
fix(tasks): keep the snooze date when a task is edited
docs: add contributing guide
```

Keep commits small. Never commit secrets: `.env.local`, API keys, tokens, or your own data files such as `trades.json` and `mail-cache.json`.

## Pull requests

- Say what the change does and why, and link the issue it closes (`Closes #123`).
- Add a screenshot or a short recording for a visible change.
- Say what you tested and what you did not.
- Add a line to `CHANGELOG.md` under the unreleased section if the change is visible to users.

## Code style

- TypeScript and React function components. Follow the patterns in the files around your change.
- Reuse what exists in `src/components/ui`, `src/hooks` and `src/lib` before you add a new helper or dependency.
- ESLint is the formatter of record. Do not reformat code you did not change.

# Working on the code

## Commands

```bash
npm run dev          # Start dev server (port 8080)
npm run build        # Production build
npm run build:dev    # Development build
npm run preview      # Preview production build (vault + calendar APIs included)
npm run lint         # ESLint check
npm run typecheck    # tsc over src/ and vite.config.ts
npm run test         # Run tests (Vitest) — covers src/ and server/
npm run test:watch   # Watch mode
npm run test:e2e     # Playwright smoke test in Edge (needs E2E_EMAIL / E2E_PASSWORD)
npm run badges       # Refresh the README version and tests badges

# README pictures and tour, with made-up data (needs ffmpeg, and the dev server running)
SCREENSHOTS=1 npx playwright test screenshots -g "screenshots"                              # Pages of the app
LUNA_LOOKS=<folder> cargo test --lib files::film -- --ignored --test-threads=1              # Taskbar and Luna Files; run in src-taskbar
SCREENSHOTS=1 TOUR_DIR=<folder> npx playwright test screenshots -g "part" --workers=4       # The app's part of the tour (TOUR_TRIAL=30 for a quick try)
SCREENSHOTS=1 TOUR_DIR=<folder> TOUR_JOIN=1 npx playwright test screenshots -g "joined"     # Writes docs/images/luna-tour.avif

npm run dev:desktop   # Native window on the Vite dev server (needs Rust)
npm run build:sidecar # Bundle server/ into src-tauri/binaries/luna-api-<triple>.exe
npm run build:taskbar # Compile src-taskbar/ into src-tauri/binaries/luna-bar-, luna-files- and luna-terminal-<triple>.exe
npm run build:desktop # Sidecar + taskbar + web build + Windows installer
npm run build:release # Same, plus the updater signature and latest.json for a GitHub release
```

**CI.** `.github/workflows/ci.yml` runs on every pull request and push to `main`, as jobs side by side. On Linux: `check` runs `npm run lint`, `npm run typecheck` and `npm run build` on one runner each, `test` runs `npm test` in four parts, and `e2e` runs `npm run test:e2e` in three parts in the runner's Edge, against a throwaway data folder (`test-results/e2e-data`). On Windows: `desktop` runs `cargo test --locked` in `src-tauri`, and `taskbar` runs the tests of `src-taskbar` in two parts (`drawing` and `rest`) and checks its three programs. A pull request that changes nothing in those folders or in `.github` skips the Windows jobs. A push to `main` skips every job when its files are exactly what its pull request passed with and no dependency changed; every Monday a full run on `main` renews the caches. `.github/actions/node` caches `node_modules` by the lock file without Luna's own version. In CI a failed e2e test is retried once, failures show up as annotations on the run, and the HTML report and traces are uploaded as `playwright-report-<part>` artifacts (kept 7 days). Releases are built by `release.yml` (see [Packaged build](#packaged-build)).

**Before a release**, run `npm run badges` and `npm run test:e2e`. The smoke test adds and deletes a task, logs and deletes a transaction, and opens every page, failing on any uncaught error or a page that renders nothing. It starts its own Vite server on port 8090 (`E2E_PORT` to change) and uses the Edge that ships with Windows (`E2E_CHANNEL=chrome` or an empty value for Playwright's Chromium). It keeps its rows in `test-results/e2e-data`, apart from your own data. If a run dies between adding and deleting, the next run deletes the leftover `E2E smoke …` rows first.

## Desktop app

The same app runs as a native window. The web commands above are unchanged, and none of them need Rust. See [ADR 0001](docs/adr/0001-desktop-shell.md) for the reasoning.

### Prerequisites
- [Rust](https://rustup.rs) (`winget install Rustlang.Rustup`, then `rustup default stable-msvc`)
- Visual Studio 2022 Build Tools with the **Desktop development with C++** workload
- WebView2 (preinstalled on Windows 11)

### Development

```bash
npm run dev:desktop
```

This starts Vite on port 8080 and opens a native window on it. HMR works, and the vault and calendar APIs come from the Vite middleware, the same as in the browser. It reads the repo's `.env.local`.

The taskbar and Luna Files are separate programs in one crate. Run `cargo build --profile fast` in `src-taskbar` once, and a development build of Luna finds them there. `cargo test --profile fast save_every_look -- --ignored` with `LUNA_LOOKS` set to a folder draws every panel into pictures.

### Packaged build

```bash
npm run build:desktop
```

This produces an NSIS installer (`Luna_<version>_x64-setup.exe`) in `src-tauri/target/release/bundle/nsis/`. NSIS is the only bundle target; MSI is no longer built. The packaged app has no Vite server. Instead, Tauri runs `luna-api`, a Node sidecar that serves the same `/api/obsidian` and `/api/calendar` routes on `127.0.0.1:8787` and exits with the app. It is not started at launch: the first `/api/*` request asks Rust to start it (`sidecar_ensure` in `src-tauri/src/sidecar.rs`) and waits until it listens, and a request that cannot connect makes the next one start it again. The vault is read natively on desktop, so only the calendar needs it; the Home calendar card asks for the calendar's status only once the calendar has been connected, so a session that never uses the calendar never starts the sidecar.

**Code signing.** Every binary Tauri bundles (the app, the sidecar, the taskbar and the installer) goes through `scripts/sign-windows.mjs` (`bundle.windows.signCommand` in `src-tauri/tauri.bundle.conf.json`). With no certificate configured it leaves them unsigned and the build still succeeds; Windows SmartScreen then shows "unknown publisher". To sign, set `CRYSTAL_SIGN_THUMBPRINT` to the SHA-1 thumbprint of a code-signing certificate in the Windows certificate store, or `CRYSTAL_SIGN_PFX` and `CRYSTAL_SIGN_PFX_PASSWORD` for a `.pfx` file, or `CRYSTAL_SIGN_ENDPOINT`, `CRYSTAL_SIGN_ACCOUNT` and `CRYSTAL_SIGN_PROFILE` for Azure Artifact Signing (after `az login`, with the `ArtifactSigning` PowerShell module). `signtool.exe` comes from the Windows SDK (or `SIGNTOOL`), timestamps from DigiCert (or `CRYSTAL_SIGN_TIMESTAMP_URL`). `CRYSTAL_SIGN_REQUIRED=1` makes an unconfigured build fail instead.

**Publishing a release.** The in-app updater reads `latest.json` from the newest GitHub release and installs only an installer signed with the updater key, whose public half is `plugins.updater.pubkey` in `tauri.conf.json`. The private key is not in the repo.

1. Set `TAURI_SIGNING_PRIVATE_KEY` to the private key file's path or contents (and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` if it has one).
2. Run `npm run build:release`. Next to the installer it writes `<installer>.sig` and `latest.json`, with the notes taken from this version's `CHANGELOG.md` section.
3. Create a GitHub release tagged `v<version>` (not a pre-release, so `releases/latest` points at it) and attach the installer and `latest.json`.

Or let CI do steps 1 to 3: bump the version in `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json`, add its CHANGELOG section, merge that to `main`, and run `gh workflow run release.yml --ref main`. `.github/workflows/release.yml` checks that the version has no tag yet, builds the same steps as `npm run build:release` with the taskbar on its own runner, waits for CI to pass on the same commit, and creates a **draft** release with the installer and `latest.json` attached. Review it and click **Publish**, which also creates the `v<version>` tag; the updater ignores drafts. Do not push the tag yourself: it no longer starts a build. It needs the repository secret `TAURI_SIGNING_PRIVATE_KEY` (the key file's contents) and, if the key has one, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Its build job runs in the `release` environment, so approve it on the run's page. It signs everything with Azure Artifact Signing through the secrets `AZURE_CLIENT_ID`, `AZURE_TENANT_ID` and `AZURE_SUBSCRIPTION_ID`, then installs the result on the runner and fails if one file is not signed and timestamped.

**Back up the updater key.** It is `%USERPROFILE%\.tauri\luma.key` (plus its password, if any). Keep a copy somewhere other than this machine, such as a password manager. Losing it means installed copies can no longer update in place; they would need a manual install of a build signed with a new key.

The sidecar reads its server-side settings from the app config directory:

1. Copy `.env.local` to `%APPDATA%\com.luna.desktop\.env.local`.
2. Add `http://127.0.0.1:8787/api/calendar/auth/callback` as a second authorized redirect URI on your Google OAuth client, and set `GOOGLE_REDIRECT_URI` to it in that copy.
3. Launch Luna. **Connect** in The Horizon opens Google in your default browser. Once it reports success, switch back to the app.

## Theming and new pages

### Theming
Edit `tailwind.config.ts` and `src/theme.css` for:
- Color palette (CSS variables in `:root` and `.dark`)
- Glassmorphism intensity (`backdrop-blur`, opacity)
- Animation durations (including the `shimmer` keyframe behind `.skeleton-shimmer`)

Native `<select>`, date, and time inputs are replaced app-wide by `src/components/ui/field-controls.tsx`, because the browser's own popups render as OS chrome — a white sheet on Windows/Chrome — through the dark glass theme. Their popups are portalled, so a dialog's overflow or stacking context cannot clip them, and they flip above the trigger when the viewport has no room below. Hovering a row highlights it without scrolling the list; only the keyboard scrolls the highlighted row into view. `overscroll-behavior: none` in `src/theme.css` is limited to real scrollers, because a row's truncated label (`overflow: hidden`) is a scroll container too and would otherwise swallow the wheel, so the list scrolls wherever the cursor rests. `ThemedCombobox` adds a search box for long lists such as the city picker. `:root` also sets `color-scheme: dark` so any remaining native chrome (number spinners, scrollbars) stays dark.

### Adding a page
1. Create `src/modules/<id>/` with a `manifest.ts` (label, icon, description, page loader) and the page component.
2. Add the manifest to `src/modules/registry.ts`. Its order is the default sidebar order, and it is the source of `TabId`.
3. Work that must keep running while the page is closed belongs in a module-level store that `src/pages/Index.tsx` imports, not in the page. Every page is a lazy chunk.
4. Add the page to [APP-MAP.md](APP-MAP.md).

Write Tailwind-scanned class names out in full. A class built at runtime, such as `` `tone-${tone}` ``, is purged from the CSS; map values to literal class strings instead (see `TONE_CLASS` in `src/components/ui/glass-tooltip.tsx`).

## Licence

Luna is released under the [MIT License](LICENSE). Your contributions are released under the same licence.
