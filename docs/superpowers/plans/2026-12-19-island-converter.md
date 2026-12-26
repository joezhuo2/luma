# Island Converter Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Put every Crystal Converter v0.1.9 feature inside Luma as a Convert tab of the dynamic island, with Luma's own UI.

**Architecture:** The converter's UI-free Rust modules are copied into `src-tauri/src/converter/` and wrapped by a job queue, Tauri commands and two events. The island gets a Convert tab, a converter segment in the pill and a wider pill state; the main window gets a Converter block in Settings. Both windows talk to the engine only through the commands below.

**Tech Stack:** Rust (Tauri 2, `windows` 0.62), React + TypeScript, `lucide-react`, `framer-motion`, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-19-island-converter-design.md`

**Reference source:** `%TEMP%\crystal-converter-ref` (the converter at v0.1.9; read only).

## Global Constraints

- Branch `feat/island-converter`. Small Conventional Commits. `git add` only the paths your task names; another agent may be committing at the same time, so on an `index.lock` error wait and retry.
- No explanatory comments or docstrings in new code. Comments already inside ported Rust may stay.
- Read root `APP-MAP.md` before finding or editing UI code, and `CONTRIBUTING.md` before the first code change.
- Reuse `src/components/ui`, `src/hooks`, `src/lib` before adding a helper. No new npm packages. No new crates beyond `windows` features and `windows-core = "0.62"`.
- Island styles live in `src/modules/island/island.css` or `src/theme.css` only (the island loads `lite.html`).
- UI parts: `GlassTip`, `IconButton`, `GlideEffect`, `AnimatedNumber`, `Skeleton`, `Progress`, the island's existing tab and pill classes, theme tokens. Nothing copied from the converter's look.
- Animation: transform, opacity or SVG stroke only; a `prefers-reduced-motion` path that swaps states with no motion.
- Frontend checks: `npm run lint`, `npm run typecheck`, `npx vitest run -c .vitest-noswc/all.config.ts <paths>`. Rerun a timed-out Vitest file alone. Never `npm test`, never Playwright, no visual checks.
- Rust cannot be compiled on this PC (the Windows SDK libraries are missing, so nothing links); do not run `cargo check` or `cargo build`. CI is the first compile, so write Rust with extra care: check every `use`, every `windows` feature a new API needs, and every signature against the code it calls. `cargo update --workspace --offline` and `cargo fmt` do work.
- Everything Windows-only is behind `#[cfg(windows)]`; other platforms get a command that returns `Err("The converter needs Windows.")`.
- Never touch `.env.local`, `data/`, mail or trades files.

## Contract between Rust and the webviews

Serde field names are the converter's own snake_case, so preset JSON exported by the standalone app imports unchanged. TypeScript mirrors them exactly in `src/modules/island/converter/types.ts`.

```ts
type Category = "image" | "video" | "audio" | "document" | "archive" | "any";
type Kind = "convert" | "modify";

interface Preset {            // config.rs Preset, every field
  name: string; wheel: Kind; category: Category; format: string;
  max_size_mb: number; max_dim: number; scale_pct: number; quality: number;
  bitrate_kbps: number; fps: number; rotate: number; volume_db: number;
  normalize: boolean; trim_silence: boolean; mono: boolean; mute: boolean;
  strip_metadata: boolean; trim_start: number; trim_end: number; op: string;
  crop: string; grayscale: boolean; favicon: boolean; lossless: boolean;
  strip_gps: boolean; fade_s: number; speed: number; cut_start: number;
  cut_len: number; key: number; args: string;
}

interface ConverterConfig {   // config.rs Config minus dropped fields
  selection_key: number; clipboard_key: number;   // kept for import only; hotkeys live in hotkey.rs
  close_delay_ms: number; sounds: boolean; copy_to_clipboard: boolean;
  output_mode: "next_to_original" | "folder"; output_folder: string;
  hardware_encoding: boolean; parallel_jobs: number; replace_original: boolean;
  context_menu: boolean; whisper_model: string; presets: Preset[];
}

interface FileInfo { path: string; name: string; size: number; category: Category | null }
interface Choice {
  id: string;                 // "convert:webm", "modify:8 MB", "preset:3"
  kind: Kind;
  preset: Preset;
  custom: boolean;            // one of the user's presets
  needs: string | null;       // text of the missing tool ("Needs Ghostscript"), else null
}
interface Inspection {
  files: FileInfo[];          // only the files of the chosen category, folders expanded
  category: Category | null;  // null: nothing convertible
  ext: string;
  skipped: number;            // files left out of a mixed batch
  choices: Choice[];
}

interface JobView {
  id: number; name: string; target: string;      // target: short label, e.g. "webm" or "8 MB + Mute"
  index: number; total: number;
  fraction: number | null; speed: number | null;
  started_at: number;         // ms since epoch
}
interface ResultView {
  outputs: string[]; failed: string[]; total: number;
  message: string;            // "clip.webm saved" | "4 of 5 done, 1 failed"
  error: string | null;       // short reason when the job failed
  seconds: number;
}
interface ConverterState {
  phase: "idle" | "running" | "done" | "failed";
  job: JobView | null;
  waiting: number;
  result: ResultView | null;
  recent: string[];           // at most 8 output paths, newest first
  can_undo: boolean;
}
interface ToolStatus {
  id: "ffmpeg" | "libreoffice" | "ghostscript" | "whisper" | "rembg";
  name: string; purpose: string; licence: string; page: string;
  found: boolean; path: string | null; installable: boolean;
}
```

Commands (all `async`, all return `Result<_, String>`; registered in `src-tauri/src/lib.rs`, listed in `src-tauri/build.rs`, allowed for windows `main` and `island` in `src-tauri/capabilities/`):

| Command | Arguments | Returns |
|---|---|---|
| `converter_inspect` | `paths: string[]` | `Inspection` |
| `converter_estimate` | `paths: string[], preset: Preset` | `string \| null` |
| `converter_start` | `paths: string[], preset: Preset` | `number` (job id) |
| `converter_cancel` | none | `void` (cancels the running job; a cancelled job goes straight to `idle`) |
| `converter_state` | none | `ConverterState` |
| `converter_dismiss` | none | `void` (`done`/`failed` to `idle`, or starts the next queued job's view) |
| `converter_undo` | none | `void` |
| `converter_reveal` | `path: string` | `void` |
| `converter_copy` | `paths: string[]` | `void` (files to the clipboard) |
| `converter_copy_error` | none | `void` |
| `converter_open_log` | none | `void` |
| `converter_config` | none | `ConverterConfig` |
| `converter_set_config` | `config: ConverterConfig` | `ConverterConfig` (as saved) |
| `converter_presets_export` | none | `string` |
| `converter_presets_import` | `text: string` | `Preset[]` (the full list after appending) |
| `converter_restore_presets` | none | `Preset[]` |
| `converter_tools` | none | `ToolStatus[]` |
| `converter_install_tool` | `id: string` | `void` |
| `converter_import_selection` | none | `string[]` |
| `converter_import_clipboard` | none | `string[]` |
| `converter_set_active` | `active: boolean` | `void` |

Events, emitted to every window with `app.emit`:

| Event | Payload | When |
|---|---|---|
| `converter://state` | `ConverterState` | Every change of phase, progress (at most 10 per second), queue length, recent list |
| `converter://files` | `{ paths: string[] }` | Files arrived from the Explorer menu or a hotkey; the island pins open on Convert and loads them |

The spec named five events; one state event carries the same information and cannot arrive out of order. Payload shapes were left to the builder.

Rules the two sides share:

- A queued job never changes `phase` while another is `running`; `waiting` counts jobs behind the running one.
- When a job ends and others wait, the state goes `done`/`failed` for that job and the next one starts at once; `phase` then returns to `running` with the new `job`, and `result` keeps the previous job's result until `converter_dismiss` or the next result.
- `converter_set_active(false)` uninstalls the keyboard hook and removes the Explorer registry entry; `true` applies the saved config again. The app starts inactive.
- `time left` is computed in the webview: `elapsed * (1 - fraction) / fraction`, shown only when `fraction >= 0.03`.

## Review Focus

1. A drop of 0 convertible files (a `.exe`, an empty folder): the tab says nothing here can be converted and stays on the drop box; no crash, no empty tile grid.
2. A second job started while one runs: it queues, the pill shows `+1`, and the first job's Done state does not hide the second job's progress.
3. A path with spaces, `%`, `&` or non-ASCII characters from the Explorer menu (`--convert "%1"`) reaches the tab intact.
4. ffmpeg missing: tiles that need it are dimmed with a tip, Start is disabled, and the Install button's failure is shown as text.
5. The island disabled or the Convert tab switched off: the Explorer menu entry, hotkeys and preset keys are all inert, and Settings says why.

---

### Task 1: Port the engine

**Files:**
- Create: `src-tauri/src/converter/mod.rs`, `config.rs`, `formats.rs`, `convert.rs`, `tools.rs`, `archive.rs`, `pdfmerge.rs`, `markdown.rs`, `ocr.rs`, `import.rs`, `sys.rs` (all under `src-tauri/src/converter/`)
- Modify: `src-tauri/Cargo.toml` (`windows` features), `src-tauri/src/lib.rs` (`mod converter;`)

**Interfaces:**
- Produces: `crate::converter::{config, formats, convert, tools, archive, pdfmerge, markdown, ocr, import, sys}` with the same public items as the reference (`convert::run(job: Job, cancel: &AtomicBool, emit: &mut dyn FnMut(Event))`, `convert::{Job, Event, Info, probe_meta, estimate, find_ffmpeg, soffice}`, `formats::{detect, ext_of, slices}`, `config::{Config, Preset, Category, WheelKind, OutputMode, default_presets, export_presets, import_presets}`, `tools::{Tool, find, needs, install_whisper, launch_installer}`, `import::{explorer_selection, clipboard}`, `sys::{reveal, recycle, copy_files, copy_text, keep_awake, toast, play, Sound, winget_install, open}`).

- [ ] **Step 1:** Copy the ten reference files byte for byte, then change only: `crate::` paths to `crate::converter::`; `config::dir()` to return `<Luma app data dir>\converter` (take it from a `OnceLock<PathBuf>` set by `converter::init`); in `Config` remove `convert_key`, `modify_key`, `launch_at_login`, `always_on_top`, `check_updates` and every use of them; `Config::load`/`save` removed (Task 2 stores config in `settings.json`); in `sys.rs` drop `apply`'s launch-at-login part, `trim`, `pick_folder`, `pick_json`; `import::clipboard` no longer calls `crate::wheel::read_files`: move `wheel.rs`'s `read_files` and `dropped_files` into `import.rs`. `tools::candidates` also searches `%APPDATA%\crystal-converter\tools`.
- [ ] **Step 2:** The whole module tree is `#[cfg(windows)]` in `mod.rs`. Keep each file's `#[cfg(test)]` tests.
- [ ] **Step 3:** Add to `windows` features in `src-tauri/Cargo.toml` every feature the reference `Cargo.toml` lists that is not already there. Run `cargo update --workspace --offline` in `src-tauri` if `Cargo.lock` needs it; report whether the lock changed.
- [ ] **Step 4:** Reread every changed line for compile errors (paths, removed fields still referenced, missing features). Add `#![allow(dead_code)]` at the top of `mod.rs`, since ported items the app does not call would otherwise warn.
- [ ] **Step 5:** Commit: `feat(converter): port the Crystal Converter engine`.

### Task 2: Queue, commands and island hooks

**Files:**
- Create: `src-tauri/src/converter/queue.rs`, `src-tauri/src/converter/commands.rs`
- Modify: `src-tauri/src/converter/mod.rs`, `src-tauri/src/lib.rs`, `src-tauri/build.rs`, `src-tauri/capabilities/*.json` (windows `main` and `island`), `src-tauri/src/island/window.rs`

**Interfaces:**
- Consumes: Task 1's modules.
- Produces: every command and event in the Contract; `converter::init(app: &AppHandle)`; `converter::deliver_files(app: &AppHandle, paths: Vec<PathBuf>)` (shows the island if hidden for the session, pins it open, emits `converter://files`); `converter::start_preset(app: &AppHandle, paths: Vec<PathBuf>, preset: Preset)`; `converter::is_active() -> bool`; `island::window::set_wide(wide: bool)`; `island::window::pin_open<R: Runtime>(app: &AppHandle<R>)`.

- [ ] **Step 1: `queue.rs`.** One worker thread and a `Mutex` state: `VecDeque` of pending jobs, the running job's `Arc<AtomicBool>` cancel flag, `recent: Vec<PathBuf>` (max 8), `last: Vec<PathBuf>`, the current `ConverterState`. The worker builds `convert::Job` from the config (`out_dir`, `hardware`, `parallel`, `replace_original`), holds `sys::keep_awake()` for the job, maps `convert::Event` to state changes and emits `converter://state` (progress throttled to 100 ms). On `Done`: update `recent`/`last` as `App::finished` does in the reference `app.rs`; write the full error text to `<config dir>\last-error.txt` on failure; play `Sound` start/done when `sounds`; copy outputs when `copy_to_clipboard`; show `sys::toast` when the job took 10 s or more and the island is hidden for the session. `set_wide(true)` while `phase != idle`.
- [ ] **Step 2: `commands.rs`.** Implement the command table. `converter_inspect`: expand folders one level deep as the reference `wheel.rs` `drop_files` does, `formats::detect` each file, pick the most common category, build `choices` from `formats::slices` for both `WheelKind`s (count = files kept) plus the user's presets that `matches` the category; `needs` from `tools::needs` for presets whose tool is missing (follow how `wheel.rs` decides a slice is unavailable). Config is read and written under `settings.json` key `converter` through `crate::settings`. First read with no `converter` key: if `%APPDATA%\crystal-converter\config.json` parses, import its presets and options; never modify that file. `converter_set_config` applies `context_menu` (Task 3 supplies the function; until then leave a call to `entry::apply(&config)` behind `is_active()`).
- [ ] **Step 3: island window.** In `src-tauri/src/island/window.rs`: a `WIDE` flag making `hit` use a 420 px wide collapsed rectangle instead of the pill's 300 px (same height); a `PINNED` flag set by `pin_open` (expands the window like the pointer-in path and emits `island://pointer-in`), during which the watcher sends no `island://pointer-out` until the cursor has been inside once; `island_set_expanded(false)` clears `PINNED`. Extend the existing `hit` unit tests for the wide rectangle.
- [ ] **Step 4:** Register commands in `lib.rs`, `build.rs` and the capability files the way the `island_*` commands are; call `converter::init` in setup.
- [ ] **Step 5:** Reread for compile errors as in Task 1. Commit: `feat(converter): job queue, commands and island pin`.

### Task 3: Explorer menu, hotkeys and preset keys

**Files:**
- Create: `src-tauri/src/converter/entry.rs`, `src-tauri/src/converter/hook.rs`, `src-tauri/src/converter/dropcatch.rs`
- Modify: `src-tauri/src/lib.rs` (single-instance callback, startup args), `src-tauri/src/hotkey.rs`, `src-tauri/Cargo.toml` (`windows-core = "0.62"`), `src/components/HotkeySettingsDialog.tsx` and its test if the list of actions is declared there

**Interfaces:**
- Consumes: `converter::deliver_files`, `converter::start_preset`, `converter::is_active`, `import::{explorer_selection, clipboard}`.
- Produces: `entry::apply(config: &Config)` (writes or removes `HKCU\Software\Classes\*\shell\Luma.Convert` with command `"<exe>" --convert "%1"`, and installs or removes the hook), `entry::remove()`, `entry::paths_from_args(args: &[String]) -> Vec<PathBuf>`; `HotkeyAction::ConvertSelection`, `HotkeyAction::ConvertClipboard` (no default accelerator).

- [ ] **Step 1:** `entry::paths_from_args`: every argument after `--convert` that is an existing path. Unit test: `["app.exe","--convert","C:\\a b\\ü&%.mp4"]` yields that one path when it exists (use a temp file), and no `--convert` yields none.
- [ ] **Step 2:** In `lib.rs`: the single-instance callback and the first launch's own `std::env::args` both call `paths_from_args`; non-empty and `is_active()` means `deliver_files`. For a cold start, deliver after the island window exists. When not active, do what the app does today.
- [ ] **Step 3:** The two hotkey actions call `explorer_selection()` / `clipboard()` and `deliver_files` when the result is non-empty and `is_active()`. Add them wherever `HotkeyAction::Island` is listed, in Rust and in the hotkey settings UI, labelled "Convert the Explorer selection" and "Convert the clipboard".
- [ ] **Step 4:** `hook.rs`: port the reference `hook.rs` without the two wheel keys; it reacts only to preset keys and only while a mouse button is down. `dropcatch.rs`: a native layered, transparent, topmost window covering the virtual screen, with the `IDropTarget` implementation taken from the reference `wheel.rs`; shown on preset key down during a drag, hidden on key up or drop; a drop calls `start_preset`. Installed only when `is_active()` and some preset has `key != 0`.
- [ ] **Step 5:** Reread for compile errors. Frontend checks if the hotkey UI changed. Commit: `feat(converter): Explorer menu, hotkeys and preset keys`.

### Task 4: Convert tab

**Files:**
- Create: `src/modules/island/converter/types.ts`, `api.ts`, `useConverter.ts`, `compose.ts`, `compose.test.ts`, `icons.tsx`, `ProgressCheck.tsx`, `ProgressCheck.test.tsx`, `format.ts` (+ test), `src/modules/island/tabs/ConvertTab.tsx`, `ConvertTab.test.tsx`
- Modify: `src/modules/island/types.ts` (`IslandTab` gains `"convert"`), `settings.ts` (`ISLAND_TABS`), `IslandApp.tsx` (`TABS`, drag rule, pin), `fileDrop.ts` (if the drag-enter signal belongs there), `island.css`, `tabs/islandTabs.test.tsx`, `IslandSettingsSection.tsx` (tab label)

**Interfaces:**
- Consumes: the Contract.
- Produces:
  - `converterApi` in `api.ts`: one function per command, camelCase (`inspect`, `estimate`, `start`, `cancel`, `state`, `dismiss`, `undo`, `reveal`, `copy`, `copyError`, `openLog`, `config`, `setConfig`, `presetsExport`, `presetsImport`, `restorePresets`, `tools`, `installTool`, `importSelection`, `importClipboard`, `setActive`).
  - `useConverter(): ConverterState` in `useConverter.ts` (initial `converterApi.state()`, then `converter://state`; `IDLE_STATE` exported for tests).
  - `compose.ts`: `slotsOf(preset: Preset): string[]`, `toggleChoice(selected: Choice[], choice: Choice): Choice[]`, `composePreset(selected: Choice[], category: Category): Preset | null`, `targetLabel(selected: Choice[]): string`.
  - `format.ts`: `timeLeft(startedAt: number, fraction: number | null, now: number): string | null`, `fileLabel(path: string): string`.
  - `ProgressCheck({ fraction, done, failed, size }: { fraction: number | null; done: boolean; failed?: boolean; size: number })`: SVG ring whose stroke shows `fraction` (indeterminate spin when null), and when `done` the stroke closes and a check path draws; `failed` draws a cross. Reduced motion: no transition.
  - `ChoiceIcon({ choice }: { choice: Choice })` in `icons.tsx`: lucide icon by format or edit, with a short label for formats, and a hover motion.

- [ ] **Step 1: `compose.test.ts` first.**
  - `slotsOf`: a preset's slots are the names of its non-default fields among everything except `name`, `wheel`, `category`, `key`; `max_dim` and `scale_pct` share slot `"dims"`; `volume_db` and `normalize` share `"loudness"`; `trim_start`, `trim_end`, `cut_start`, `cut_len` share `"trim"`.
  - `toggleChoice`: selecting a selected choice removes it; selecting a choice removes every selected choice that shares a slot with it (8 MB then 25 MB leaves only 25 MB; webm then mp4 leaves mp4); a `custom` choice, or one whose preset has `op !== ""`, replaces the whole selection, and selecting anything else while one of those is selected replaces it.
  - `composePreset`: `[]` gives `null`; one choice gives its preset unchanged; `[convert webm, modify "8 MB", modify "Mute"]` gives `format: "webm"`, `max_size_mb: 8`, `mute: true`, `wheel: "modify"`, `name: "8 MB Mute"`, `category` as passed; a lone convert choice keeps `wheel: "convert"`.
  - `targetLabel`: `"webm"`, `"8 MB + Mute"`, `"webm + 8 MB + Mute"`.
- [ ] **Step 2:** Implement `types.ts`, `api.ts`, `compose.ts`, `format.ts`, `useConverter.ts`; run the tests.
- [ ] **Step 3: `ConvertTab.test.tsx`** (mock `./converter/api` and the Tauri event module):
  - empty state shows the drop box, Browse, "From Explorer selection", "From clipboard", and the Recent list with Undo when `can_undo`;
  - after files load, a Convert | Edit toggle and one tile per choice of the active kind, each with an accessible name equal to the preset name;
  - an inspection with `category: null` shows "Nothing here can be converted" and keeps the drop box (Review Focus 1);
  - a choice with `needs` is `aria-disabled` and its tip shows the `needs` text; Start is disabled until something is selected; with ffmpeg missing a notice and an Install button show, and a rejected install shows its message (Review Focus 4);
  - Start calls `converterApi.start(paths, composed)` with the composed preset and clears the picking state;
  - `phase: "running"` shows name, target, percent, time left, speed, `+N waiting` and Cancel; a second drop while running still reaches `inspect` (Review Focus 2);
  - `phase: "failed"` shows the reason, Copy error and Open log; `phase: "done"` shows the message, Show in folder, Copy, Undo.
- [ ] **Step 4:** Build `ConvertTab.tsx`, `icons.tsx`, `ProgressCheck.tsx` per the spec's "Convert tab" and "Icons and motion" sections. Every selectable control is an icon (with a short label where a format needs one) wrapped in `GlassTip`; tiles show the estimate from `converterApi.estimate` in the tip and beside Start for the composed preset. Options that need a value (Rotate 90/180/270) are an inline icon row.
- [ ] **Step 5: IslandApp.** Add the tab (`{ id: "convert", label: "Convert", Icon: ArrowLeftRight }`). Drag rule: a Tauri drag `enter` or `over` with files that arrives within the same opening that began collapsed switches the shown tab to Convert for that opening only (do not write `ISLAND_TAB_KEY`); an opening that began for another reason is left alone. `converter://files`: expand, show Convert, hand the paths to the tab; the pin ends per the spec. Test both branches in `islandTabs.test.tsx` or a new `IslandApp` test.
- [ ] **Step 6:** Frontend checks. Commit in two or three small commits (`feat(island): converter data layer`, `feat(island): Convert tab`, `feat(island): open Convert on a file drag`).

### Task 5: Pill segment

**Files:**
- Create: `src/modules/island/converter/PillConverter.tsx`, `PillConverter.test.tsx`
- Modify: `src/modules/island/Pill.tsx`, `IslandApp.tsx` (third clip state), `settings.ts` (`PILL_ITEMS` gains `"converter"`), `IslandSettingsSection.tsx` (label), `island.css`

**Interfaces:**
- Consumes: `useConverter`, `ProgressCheck`, `timeLeft`, `fileLabel`, `converterApi`.
- Produces: `PillConverter()`; `WIDE_PILL_CLIP` in `IslandApp.tsx` matching Rust's 420 px rectangle.

- [ ] **Step 1: test first.** `idle` renders nothing; `running` shows the ring, `clip.mp4`, the target, time left and `+2` when `waiting: 2`; `done` shows the check, `result.message` with `role="status"`, and Show in folder / Copy buttons with tooltips; after `close_delay_ms` (fake timers, 1500) it calls `converterApi.dismiss`; hovering before the delay holds it until the pointer leaves; `failed` shows the reason and never auto-dismisses; reduced motion renders the done state with no transition class.
- [ ] **Step 2:** Implement. The segment replaces the live-moment text while `phase !== "idle"` and the `converter` pill item is on. The pill's frame uses `WIDE_PILL_CLIP` for the same period, then returns to `PILL_CLIP` (the existing clip-path transition animates the collapse). The done delay comes from `converterApi.config()`.
- [ ] **Step 3:** Frontend checks. Commit: `feat(island): conversion progress in the pill`.

### Task 6: Settings

**Files:**
- Create: `src/modules/island/converter/ConverterSettingsSection.tsx`, `ConverterSettingsSection.test.tsx`, `PresetEditor.tsx`
- Modify: `src/components/views/SettingsPage.tsx` (section id `converter` after `island`), `src/modules/island/bridge.tsx` (active mirror)

**Interfaces:**
- Consumes: `converterApi`, the `Row` prop pattern of `IslandSettingsSection`.
- Produces: `ConverterSettingsSection({ Row })`.

- [ ] **Step 1: test first.** Renders the options of the spec's Settings list from a mocked config and saves a change through `setConfig`; preset list supports add, edit, delete, move up/down, restore defaults; import shows the rejected-import message returned by `presetsImport`; export copies `presetsExport()`; tools list shows found / not found and an Install button for installable tools; with the island disabled or the Convert tab off, the Explorer menu switch and preset key fields are disabled and a note explains it (Review Focus 5).
- [ ] **Step 2:** Implement with the same controls the island block uses. Preset quick key: a key-capture field storing the virtual-key code in `key`.
- [ ] **Step 3: bridge.** `IslandBridge` calls `converterApi.setActive(islandEnabled && settings.tabs.convert)` on start and whenever either changes.
- [ ] **Step 4:** Frontend checks. Commit: `feat(settings): Converter section`.

### Task 7: Docs and fixtures

**Files:**
- Modify: `APP-MAP.md`, `features.md`, `project-structure.md`, `CHANGELOG.md` (under `[Unreleased]`), `docs/PRIVACY.md`, `e2e/fixtures/sampleData.ts` and `e2e/smoke.spec.ts` only if a new settings field or tab breaks them

- [ ] **Step 1:** `APP-MAP.md`: Convert tab, pill converter segment, Converter settings block, `src-tauri/src/converter/` row. `features.md`: what the converter does. `project-structure.md`: the two new folders. `CHANGELOG.md`: Added entries in the file's voice. `docs/PRIVACY.md`: winget, tool downloads (hosts as in `tools.rs`), image URL download from the clipboard; nothing else leaves the PC.
- [ ] **Step 2:** Commit: `docs: island converter`.

### Final

- [ ] Full frontend checks: `npm run lint`, `npm run typecheck`, `npx vitest run -c .vitest-noswc/all.config.ts`.
- [ ] A local build attempt (`npm run build`, then `npm run build:desktop`) and report exactly what each printed.
- [ ] Whole-branch review against the spec and Review Focus.
