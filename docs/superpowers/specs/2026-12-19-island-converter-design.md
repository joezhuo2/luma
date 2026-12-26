# Island converter: Crystal Converter inside Luma

Date: 2026-12-19. Status: approved on 2026-12-19, with option B.

## Intent

The standalone tray app, Crystal Converter (`joezhuo2/crystal-converter`, v0.1.9, Rust + egui), converts and edits files from a radial wheel. Luma already has an always-on-top dynamic island. Joe wants the converter's whole feature set inside Luma, started by dragging a file onto the island pill, so one app does both jobs. The look must be Luma's, not the converter's.

## What was decided

- Dragging a file onto the collapsed pill expands the island and switches to a new **Convert** tab.
- The file is dropped into a drop box inside that tab; the user then picks what to do (convert or edit, target format, options) and starts the job.
- The Convert tab lives in the island only. No main-window page.
- While a job runs, the panel closes and the pill stays wide, showing progress. Hovering opens the full tab.
- When the job ends, the progress indicator morphs into a checkmark with completion text, then the pill collapses to its normal state.
- Every choice the user can make is an icon where an icon fits, each with a hover tooltip. Icons animate.
- No radial wheels, no status circle, nothing from the converter's own UI.
- Other ways to start a job that carry over: preset quick keys while dragging, the Explorer right-click menu, and the Explorer-selection and clipboard hotkeys.
- ffmpeg is found on the PC or installed on demand (winget). It is not bundled in the installer.
- All of Crystal Converter's features stay (list below).

## Goals

1. Every conversion and edit Crystal Converter v0.1.9 can do works from the island.
2. The flow is drag onto pill, drop in box, pick, run, see progress in the pill, see Done, pill collapses.
3. The new UI is built only from Luma parts: `GlassTip`, `IconButton`, `GlideEffect`, `AnimatedNumber`, `Skeleton`, `Progress`, the island's existing tab and pill styles, theme tokens from `src/theme.css`.

## Non-goals

- A main-window Converter page, a saved conversion history beyond the converter's own last-8 Recent list, or a queue editor.
- Bundling ffmpeg, LibreOffice, Ghostscript, whisper.cpp or rembg.
- Retiring or changing the standalone `crystal-converter` repo.
- macOS or Linux support: the engine is Windows-only, like the island's Rust side.

## Anti-goals

- The island covering 400 px of screen for a whole long encode.
- A file drag onto an already open Notes or Claude tab being hijacked by the Convert tab (those tabs take file drops today).
- Overwriting or deleting a user's file. Outputs get a unique name; Replace original uses the Recycle Bin and only after success, as in the converter.
- A second settings file. Converter options live with the rest of Luma's settings.

## Features carried over

From the converter's README, v0.1.9:

| Area | Kept |
|---|---|
| Convert targets | Every row of the Formats table: image, animated GIF, video, audio, document, spreadsheet/slides, PDF, Markdown, archive; Slideshow for several images; MERGE; ZIP; EXTRACT; TXT (OCR); Favicon; M4R; SRT |
| Edits ("Modify") | Every built-in slice: image (Quality 75, 50%, 1920 px, 1080 px, No metadata, Rotate, Crop 1:1/4:3/16:9/9:16, Grayscale, No GPS, Lossless), video (8/25/50 MB, 1080p, 720p, 30 fps, Mute, Rotate, First 30 s, 2x speed, HDR to SDR, Thumbnail, Contact sheet), audio (+6 dB, -6 dB, Normalize, Trim silence, Mono, 128 kbps), PDF compress (Ghostscript), No background (rembg) |
| Detection | Type read from the file's first bytes; a mixed batch uses the most common type and leaves the rest |
| Batches | Several files or a folder; images to one multi-page PDF; parallel files for images and audio |
| Queue | A new job waits its turn; the pill shows how many are waiting |
| Progress | Stage, percent when the length is known, time left, encode speed |
| Errors | Short reason, Copy error, Open log; `4 of 5 done, 1 failed` |
| Estimates | Expected size (`~7.2 MB`) or dimensions (`~960x540`) shown before starting |
| Done | Show in folder, Copy to clipboard; optional auto-copy; sounds; Windows notification for jobs of 10 s or more |
| Politeness | ffmpeg at below-normal priority; PC kept awake during a job |
| Output | Next to the original or a chosen folder; unique names; Replace original (off by default) |
| Presets | Add, edit, reorder, delete, restore defaults; quick key per preset; import and export as JSON with validation; custom ffmpeg arguments |
| Options | Hardware encoding, parallel files, whisper model |
| Tools | Detect ffmpeg, LibreOffice, Ghostscript, whisper.cpp, rembg; install buttons and verified downloads as in `tools.rs` |
| Entry points | Explorer right-click menu (off by default); Explorer-selection hotkey; clipboard hotkey (files, copied images, a copied image URL) |
| Recent and Undo | The last 8 outputs (in memory, as in the converter's tray) listed in the Convert tab's empty state; **Undo last conversion** in the Done state and beside the Recent list, behaving as `Action::Undo` in `app.rs` |

Dropped, because Luma already has its own: the two wheels and their two keys, the status circle, the converter's tray icon, its self-updater, Launch at login, Always on top, the first-launch Settings window, the egui Settings window.

One feature that does not carry over as-is (Claude's call): **dragging an image straight out of a browser**. The converter reads the OLE data object; the island gets drops through Tauri, which only reports file paths. The clipboard hotkey still covers copied images and image URLs. Listed as a known gap unless the builder finds the drop-catch window below can serve it cheaply.

## Approaches

1. **Port the engine into Luma (chosen).** Copy the converter's UI-free Rust modules into `src-tauri/src/converter/` almost unchanged: `convert.rs`, `formats.rs`, `config.rs`, `tools.rs`, `archive.rs`, `pdfmerge.rs`, `markdown.rs`, `ocr.rs`, `import.rs`, `hook.rs`, and the parts of `sys.rs` they call (about 5,500 lines). They use only `std`, `serde` and the `windows` crate, which Luma already has at the same version (0.62), so nothing new is downloaded: extra `windows` features, plus `windows-core` 0.62 as a direct dependency for the drop-catch window's `#[implement(IDropTarget)]` (already in `Cargo.lock`; `cargo update --workspace --offline` refreshes the lock without compiling). Tauri commands and events wrap `convert::run`. All UI is new React in `src/modules/island/`.
   Trade-off: two copies of the engine to keep in step. Accepted: the standalone app is not being developed alongside.
2. **Depend on the `crystal-converter` crate from git.** It has a `lib.rs`, but the crate pulls `eframe`, `tiny-skia` and `tray-icon`; it would need feature-gating in the other repo first, and a `Cargo.lock` change that cannot be produced on this PC (Rust does not build here and CI runs `cargo check --locked`). Rejected.
3. **Ship `crystal-converter.exe` as a sidecar.** It has no headless mode, so its wheel and circle would still show. Rejected: works against "do not use its UI".

Approach 1 was picked.

## Design

### Flow

```
collapsed pill              ( o cpu ram  orb  ticker )
drag a file over it   ->    island opens on Convert tab, drop box highlighted
drop in the box       ->    file chips + two icon rows: [Convert | Edit] then targets
pick tiles            ->    options (if any), estimate, Start button
Start                 ->    panel closes, pill stays wide:
                            ( (62%)  clip.mp4 -> webm   0:41   +2 )
finished              ->    ring morphs to a check:
                            ( (v)  clip.webm saved   [folder] [copy] )
~1.5 s later          ->    pill collapses to normal (hover holds it open)
```

### Opening on a drag

- The collapsed island is click-through; the Rust pointer watcher already expands it when the cursor enters the pill, drag or not. Once expanded, the island webview receives Tauri's drag `enter` event with file paths.
- Rule: if a drag with files enters while the island was collapsed at the moment the pointer came in, switch to the Convert tab. If the island was already open, leave the tab alone, so drops onto Notes and Claude keep working.
- The switch is for this opening only; it does not overwrite the remembered tab (`ISLAND_TAB_KEY`).
- If the Convert tab is turned off in Settings, nothing switches.

### Convert tab (`src/modules/island/tabs/ConvertTab.tsx`)

Three states in the same 440x400 panel:

1. **Empty.** A dashed drop box filling the panel ("Drop files here"), a Browse icon button, and small icon buttons for "From Explorer selection" and "From clipboard". If ffmpeg is missing, a notice with an Install button (winget) sits above the box. Uses the existing `useFileDrop` hook; the box lights up while a drag is over it.
2. **Picking.** File chips (name, type icon, count, remove). A `GlideEffect` two-way toggle: Convert | Edit. Below it a grid of icon tiles, one per target or edit that fits the detected type, plus the user's presets. Each tile has a `GlassTip` with the name and the estimate (`~7.2 MB`, `~960x540`). Tiles that need a missing tool are dimmed, and their tip says what to install. Picking follows option B below; tiles whose choice needs a value (Rotate: 90/180/270) open a small inline row first.
3. **Running / done.** File name, target, a `Progress` bar, percent (`AnimatedNumber`), time left, speed, queue count, Cancel. The drop box stays available as a slim strip so another job can be queued. On failure: the short reason, Copy error, Open log.

Format lists scroll inside the panel with the island's themed scrollbar. Loading states use `Skeleton`.

### Picking: B was chosen

- **A. One pick, then it runs.** Clicking a tile starts that one conversion or edit at once, like a wheel slice. Combinations (720p + Mute) need a preset.
- **B. Build the job, then Start (chosen).** Choose a target format and any number of edits, with tiles in the same group exclusive (8 MB or 25 MB, not both); the estimate updates; a Start button runs it as one job. The engine's `Preset` already holds every field at once, so the tab merges the chosen tiles into one preset. A preset tile fills in its own choices.

### Icons and motion

- Icons come from `lucide-react`, already used across the island. Formats without an obvious icon use a type icon plus the short label (e.g. film + "WEBM"); the tooltip always carries the full name.
- Motion uses `framer-motion` (installed): tiles lift and their icon plays a short move on hover; stage icons (preparing, converting, done, failed) animate while that stage is active.
- **Progress to check morph:** the pill's progress ring is an SVG circle; on done, its stroke completes, and a check path draws inside it while the percent fades to the completion text. Same morph on the tab's bar: the bar shrinks into a circle, then the check draws.
- `prefers-reduced-motion`: no hover motion and no morph; the states swap directly.
- All animation is transform, opacity or SVG stroke only.

### Pill during a job (`Pill.tsx`)

- While a job is running or its Done state is showing, the pill renders a converter segment in place of the live-moment text: ring with percent, `name -> target`, time left, `+N` waiting.
- The island's clip-path gets a third state, wider than `PILL_CLIP`, held from job start to the end of the Done state. The Rust hit test (`island/window.rs` `hit`) learns the same wider rectangle so hovering it opens the panel.
- Done: check morph, completion text (`clip.webm saved`, or `4 of 5 done, 1 failed`), Show in folder and Copy icon buttons with tooltips. After the Done delay (default 1.5 s, the converter's `close_delay_ms`), the pill returns to normal. Hovering holds it. A failure stays until hovered or dismissed.
- Because the collapsed island is click-through, the Done buttons are reachable by hovering (which opens the panel showing the same buttons). Whether the wide pill itself takes clicks is left to the builder.

### Rust (`src-tauri/src/converter/`)

- Engine modules ported as in Approach 1. `Config` loses the fields for dropped features (`convert_key`, `modify_key`, `launch_at_login`, `always_on_top`, `check_updates`).
- A job thread owns a queue. Commands: detect files and list targets/edits with estimates, start job, cancel, queue state, tool status, install tool, config get/set, presets import/export, show in folder, copy to clipboard, open log, import from Explorer selection, import from clipboard.
- Events to the island window: `converter://progress`, `converter://done`, `converter://failed`, `converter://queue`, plus `converter://files` (files arriving from the Explorer menu, hotkeys or a preset key).
- Config is stored in Luma's `settings.json` under one key, `converter`, through `crate::settings`. The last error text goes to a log file in the app data folder.
- **Explorer menu:** `HKCU\Software\Classes\*\shell\Luma.Convert` runs `luma.exe --convert "%1"`. The app is single-instance already (`tauri-plugin-single-instance`); its callback forwards the paths as `converter://files`, shows the island if hidden and opens it on Convert. Written only while the switch is on.
- **Selection and clipboard hotkeys:** two new `HotkeyAction`s in `hotkey.rs`, editable in the existing hotkey settings, unset by default.
- **Preset quick keys:** `hook.rs`'s low-level keyboard hook, active only while a mouse button is down. On a preset key during a drag, a transparent native drop-catch window (the `IDropTarget` code from `wheel.rs`, no webview) covers the screen until the button is released, takes the drop and starts that preset. Installed only when some preset has a key.
- Windows-only: every command returns a clear error elsewhere, as the island's Rust already does.

### When the island is off, or opened without the pointer (Claude's calls)

- The Explorer menu, the two hotkeys and preset keys work only while the island is enabled and its Convert tab is on. The main-window bridge mirrors that one flag to Rust (`settings.json`, like `islandStocks`); when it is off the hook is not installed, the registry entry is removed and the Settings switches are disabled with a note.
- A cold start through `--convert` starts the app as usual (main window shown) and then delivers the files.
- When files arrive without the pointer on the island (menu, hotkey), the island is pinned open on Convert. The pin ends when the pointer enters and then leaves, on Esc, or when a job starts.

### Carrying over the standalone app's data (Claude's call)

- First run only (no `converter` key yet): if `%APPDATA%\crystal-converter\config.json` exists, its presets and options are imported through the same validation as a preset import. The file is left untouched.
- Tool lookup also searches the standalone app's `tools` folder, so whisper.cpp and its model are not downloaded twice.

### Settings

A **Converter** block in the main window's Settings (new section id `converter`), drawn with the same controls as the island block:

- Output (next to original / folder), Replace original, hardware encoding, parallel files, sounds, copy when done, Done delay, Explorer menu switch.
- Presets: list with add, edit, reorder, delete, restore defaults, quick key, import, export.
- Tools: found or not for ffmpeg, LibreOffice, Ghostscript, whisper.cpp, rembg, with install buttons; whisper model.
- "Convert" joins the island's tab switches, and a "Converter" item joins the pill items.

The island window cannot read the main window's stores, so converter config is read and written through the Rust commands by both windows.

### Docs in the same change

`APP-MAP.md` (new tab, pill segment, Settings block), `features.md`, `project-structure.md`, `CHANGELOG.md`, `docs/PRIVACY.md` (winget and tool downloads, nothing leaves the PC otherwise). Version: patch (v0.21.20); released only when Joe says.

## Constraints

- Rust cannot be compiled on this PC and CI runs `cargo check --locked`: the port must add no crates that change `Cargo.lock` if avoidable, and the first real build is CI. Rust unit tests are never run.
- `npx vite build` fails locally; checks are lint, typecheck and Vitest with `.vitest-noswc/all.config.ts`.
- No visual checks or Playwright by agents. The maintainer checks the look.
- Island styles must live in `src/theme.css` or `src/modules/island/island.css` (the island loads `lite.html`).
- No explanatory code comments.
- Every extra webview window must pass `window::MAIN_BROWSER_ARGS`; the drop-catch window is native for that reason.

## Testing

- Vitest: tab switch rule on drag-enter, target/edit list rendering per file type, pill segment states (running, done, failed, queue count), reduced-motion path, Settings block, preset import validation errors.
- The ported Rust keeps its unit tests, uncompiled (known quirk).
- Check in the real app: drag onto pill, each stage's look and animation, the check morph, Explorer menu, hotkeys, preset keys, a long video encode, a failed job.

## Left to the builder

- Exact icon per format and the hover animation per icon.
- Layout of the tile grid and the inline option rows.
- Whether the wide pill takes clicks during Done.
- Command names and the exact shape of the payloads.
- How to split the work into commits (small ones).

## Known gaps to record after the build

- Never run against real files on this PC before CI builds it.
- Browser image drags are not accepted (clipboard hotkey instead).
- Rust tests for the engine are not run anywhere.
- Unverified assumption: WebView2 delivers the drag `enter` event to the island when it stops being click-through in the middle of a drag. If it does not, the fallback is to switch to Convert when the pointer watcher expands the island while the left mouse button is held.
