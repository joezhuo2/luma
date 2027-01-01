# Project structure

Back to the [README](README.md). To find the file behind something on screen, use [APP-MAP.md](APP-MAP.md).

```
server/
├── http.ts                     # Shared by every plugin: JSON replies, errors, body reading, sign-in check, Vite plugin shell
├── obsidian/
│   ├── plugin.ts               # Vite middleware: /api/obsidian/* routes
│   ├── vault.ts                # Node vault I/O (fast-glob, gray-matter) over src/lib/obsidian/vaultCore.ts
│   └── vault.test.ts           # Unit tests over vault.ts
├── calendar/
│   ├── plugin.ts               # Vite middleware: /api/calendar/* routes
│   ├── oauth.ts                # OAuth2 client, refresh-token store, consent + revoke
│   ├── events.ts               # Google Calendar calls + event shape mapping
│   ├── envFile.ts              # Read/upsert a single key in .env.local
│   ├── errors.ts               # CalendarError (message + HTTP status)
│   ├── envFile.test.ts         # Unit tests over envFile.ts
│   └── events.test.ts          # Unit tests over the event mappers
├── mail/                       # Gmail and Outlook: sign-in, fetch, cache, sorting, e-Transfer and withdrawal parsing (/api/mail/*)
├── trades/                     # Wealthsimple order emails into trades.json (/api/trades/*)
├── plaid/                      # Bank connections: Plaid calls, encrypted token store (/api/plaid/*)
├── wishlist/                   # Product page reader for wishlist links: guarded fetch, readers (/api/wishlist/read)
├── ai/                         # Streaming chat through Claude, NVIDIA NIM or OmniRoute (/api/ai/*)
├── data/                       # The local JSON tables, and the one-time Supabase import (/api/data/*)
├── auth/
│   └── requireUser.ts          # Local token check for every /api route
├── sidecar.ts                  # Node sidecar (luna-api): serves the APIs on 127.0.0.1:8787
├── idle.ts                     # Collects garbage when idle, and lets luna-api leave while the window rests
└── standalone.ts               # Every middleware, shared by dev server, preview, and sidecar

src/
├── assets/
│   ├── atmosphere-backdrop.webp # The Atmosphere's default background (a misty forest lake)
│   ├── engine-backdrop.webp    # The Engine's red black hole background
│   ├── home-backdrop.webp      # The Pulse (Home) background: a white-gold black hole
│   ├── settings-backdrop.jpg   # Settings background: a rose and indigo black hole tearing a star apart
│   ├── horizon-backdrop.webp   # The Horizon's black hole background
│   └── orbit-backdrop.webp     # The Orbit's pale black hole background
├── components/
│   ├── layout/
│   │   ├── HeaderActions.tsx   # A page header's buttons and its more menu, chosen per section
│   │   ├── AppSplash.tsx       # "Luna / Loading…" splash while the session restores (Orbit black hole under glass), plus the shared CrystalGem
│   │   ├── Navigation.tsx      # Sidebar + BottomNav (Portal/Nebula/Atmosphere/Archive/Horizon/Engine restyle the sidebar); the sidebar expands over the page
│   │   ├── BackdropSlot.tsx    # Keeps a left tab's backdrop mounted, hidden and paused, so switching back is instant
│   │   ├── AtmosphereBackdrop.tsx # Living Sky for The Atmosphere: sky, sun/moon, aurora, clouds, rain/snow/lightning
│   │   ├── ImageBackdrop.tsx   # Blurred black hole behind Home, Settings, The Horizon, The Engine, The Orbit or The Portal
│   │   ├── StarCanvas.tsx      # Twinkling star canvas (Atmosphere night sky)
│   │   └── ObsidianBackdrop.tsx # Crystal backdrop and cursor light for The Archive
│   ├── charts/                 # Chart kit: data.ts (shape, styles that fit), axis.ts (labels), plots.tsx, PlotBox.tsx (keyboard), Chart.tsx, StylePicker.tsx, chartStyles.ts (saved styles)
│   ├── portal/
│   │   ├── PortalNavbar.tsx    # App pills (drag, right-click menu), browser controls
│   │   ├── PortalSkeleton.tsx  # Themed placeholder shown while an app's page loads
│   │   └── AddPortalAppDialog.tsx # Presets + custom https app
│   ├── ui/                     # shadcn/ui components in use, plus app controls (25 files)
│   │   ├── field-controls.tsx  # Exports ThemedSelect, ThemedCombobox, DateField, TimeField from themed-select, themed-combobox, date-field, time-field; popup.tsx is their shared panel
│   │   ├── glass-tooltip.tsx   # GlassTip: gradient-bordered tooltip used in place of `title`, drawn above the page
│   │   └── dashboard-skeletons.tsx # Loading lines for cards, and The Ledger's skeleton
│   ├── cards/                  # The shared card grid: CardGrid, CardControls, CardFrame, layout presets menu, card settings and right-click menu
│   ├── views/                  # Core pages and shared view components
│   │   ├── settings/           # One file per settings section (<Name>Settings.tsx), shared Section and Row (rows.tsx) and inputs (inputs.tsx)
│   │   ├── home/               # The Orbit, weather, Archive, Horizon, Engine and Vault cards of Home
│   │   ├── HomePage.tsx        # Home's list of cards and pinned cards
│   │   ├── HomeCard.tsx        # Shared props and settings of the home cards, and the optional section backdrops
│   │   ├── HomeSpaces.tsx      # The Nebula, Portal and Arcade cards
│   │   ├── SettingsPage.tsx    # Settings frame: search, section list, and which sections show in which order
│   │   ├── InstallerSection.tsx# Check for updates, release picker, installer download, build-from-source log
│   │   └── CategoryManager.tsx # Category CRUD for tasks/finances
│   ├── ChangelogDialog.tsx     # Fixed-size, scrollable "What's new" popup
│   ├── ChangelogNotice.tsx     # Opens ChangelogDialog on the first launch after an update
│   ├── CommandPalette.tsx      # Search overlay: query, sub-modes and the order of the groups
│   ├── palette/                # One file per group of palette results, shared rows in parts.tsx
│   ├── OneBox.tsx              # Log or ask: the field, voice, results and sources (CommandBox.tsx = its window, OneBoxDialog.tsx = in the app)
│   ├── BackgroundJobs.tsx      # Work without a page, loaded after the first paint
│   ├── NotificationScheduler.tsx # Checks task due times and calendar reminders every 30 s while signed in
│   ├── ItemOpener.tsx          # Opens the item that openItem() asked for: form, page or email
│   ├── HintRunner.tsx          # Works out the hints from data already loaded
│   ├── links/                  # Related list, link picker, Send to menu, hint lines
│   ├── day/                    # The Today in order card and its data
│   └── QuickAddDialog.tsx      # Append a capture to a vault note
├── index.css                   # Only the imports of theme.css and styles/, in cascade order: do not reorder
├── styles/                     # Global CSS, one file per subject (portal, nebula, orbit, home-spaces, performance, default-theme, …)
├── modules/                    # One folder per installable section (Settings → Packages)
│   ├── registry.ts             # Every module in default sidebar order; the source of TabId
│   ├── types.ts                # ModuleManifest: label, icon, description, page loader, flags
│   ├── home/, settings/        # Manifests for the two built-in pages (their views stay in components/views)
│   ├── chat/                   # Shared by The Signal and The Voyage: ChatPanel.tsx (the chat card), chatBox.ts (its state)
│   ├── orbit/                  # manifest.ts + the page and its components
│   │   ├── OrbitPage.tsx       # The Orbit: weekly/monthly/yearly review cards, reflection and vault export
│   │   ├── specs.tsx           # Every Orbit card: name, size, settings
│   │   ├── view.tsx            # Which review a card shows, on the page or pinned
│   │   ├── OrbitAutoExport.tsx # Writes each ready review to the vault when auto-export is on
│   │   ├── OrbitReadyNotifier.tsx # Toast (and native notification) when a review becomes ready
│   │   ├── MoodYear.tsx        # The year of moods, a dot per day around a moon (places in yearRing.ts)
│   │   ├── MoodCard.tsx        # The Orbit's mood against habits-done and focus-time correlation card
│   │   ├── HabitsToday.tsx     # The Today card's habit chips and week/month grid
│   │   ├── HabitPickers.tsx    # Schedule, amount and reminder pickers of a habit
│   │   └── HabitManager.tsx    # Add, rename, recolour, reorder and remove habits
│   ├── tasks/                  # manifest.ts + the page and its components
│   │   ├── TasksPage.tsx       # The Engine's layout, view switch, filtering and lists
│   │   ├── TaskItem.tsx        # One task card: expand, edit, nest by drag
│   │   ├── KanbanBoard.tsx     # The Board view
│   │   ├── TaskForm.tsx        # Add and edit form (with estimates and repeats)
│   │   ├── TaskGroups.tsx      # Folded Completed and Snoozed groups
│   │   ├── useTaskLists.ts     # Nesting by drag, top-level tasks and their children
│   │   ├── TaskViewMenu.tsx    # The Engine's Sort & Filter button and popover
│   │   ├── TaskCompletion.tsx  # Check and strikethrough animations for ticking a task card
│   │   ├── CapacityBar.tsx     # Fits today? card for The Engine and the slim strip on Home's Engine card
│   │   ├── PomodoroTimer.tsx   # Focus timer component
│   │   └── PomodoroTask.tsx    # "Focusing on" task picker and drop target under Start/Reset
│   ├── calendar/               # manifest.ts + the page and its components
│   │   ├── CalendarPage.tsx    # Google Calendar: view switch, paging, moving events, opening the form
│   │   ├── MonthGrid.tsx, AgendaList.tsx, EventRow.tsx # The month and agenda views and their rows
│   │   ├── DayPanel.tsx, EventForm.tsx, DeleteEventDialog.tsx, CalendarConnect.tsx # Dialogs and the connect prompt
│   │   ├── eventText.ts        # Event times and dates as text, and an event as form input
│   │   └── TimeGrid.tsx        # Hour-by-hour columns for the week and day views
│   ├── financials/             # manifest.ts + the page and its components
│   │   ├── FinancialsPage.tsx  # Money and Wishlist tabs, period and currency, header buttons, card grid
│   │   ├── TransactionsCard.tsx # Transaction list; the add and edit form is TransactionDrawer.tsx
│   │   ├── VaultPanels.tsx     # Budgets, Upcoming (recurring, bills and card payments), Accounts and net worth, Goals
│   │   ├── VaultDialogs.tsx    # Recurring, category rules, CSV import and receipt dialogs
│   │   ├── VaultAutomation.tsx # Logs recurring items and purchases from mail, syncs banks; budget, bill and card payment alerts
│   │   ├── mailImport.ts       # Mail purchases, e-Transfers and payouts into transactions, with AI categories
│   │   ├── wishlist/           # Wishlist tab: price history maths (model.ts), saved list (store.ts), cart import, dialogs, daily checks, summary card
│   │   ├── bankImport.ts       # Bank transactions and balances into The Vault, matched to what is already there
│   │   ├── BankLinks.tsx       # Connect, sign in again and disconnect banks, on the Accounts card
│   │   ├── specs.tsx           # The cards of Money and Wishlist: sizes, settings; cards.tsx loads them for the home page
│   │   └── VaultCharts.tsx     # Cash flow, spending, savings and net worth charts with their saved styles
│   ├── jobs/                   # The Voyage: chat, job folder tracker and settings, application notes, follow-up rules, CSV import, mail suggestions, prep and call notes
│   ├── posts/                  # The Signal: post notes, drafts, chat, replies, queue and reminder, results and lessons
│   │   └── reels/              # The Instagram side: reel notes, files, sync, stars, comments, prompts, runs and cards
│   ├── weather/                # manifest.ts + the page and its components
│   │   ├── WeatherPage.tsx     # Detailed weather view
│   │   ├── WeatherCards.tsx    # The Atmosphere's cards
│   │   ├── WeatherIcon.tsx     # Icon for a weather code, shared with Home
│   │   └── AirSunCards.tsx     # Atmosphere cards: air quality (AQHI), UV index, daylight bar
│   ├── archive/                # manifest.ts + the page and its components
│   │   ├── ArchivePage.tsx     # Vault browser: search and panes
│   │   ├── TagCloud.tsx, NoteList.tsx, VaultUnavailable.tsx # Tag filter, virtualised note list, no-vault state
│   │   ├── NoteReader.tsx      # Markdown reader; NoteConnections.tsx shows links and related notes
│   │   └── NoteEditor.tsx      # CodeMirror note editor with mtime-checked saves (lazy-loaded)
│   ├── nebula/                 # manifest.ts + the page and its components
│   │   └── NebulaPage.tsx      # The Nebula: projects, chats, agent runs and diff review (desktop only)
│   ├── portal/                 # manifest.ts + the page and its components
│   │   └── PortalPage.tsx      # The Portal: places the active app's webview over its frame
│   ├── mail/                   # The Courier: mail cards, All mail, accounts, background fetch
│   ├── trades/                 # The Ledger: trades, journal, stats, trades not taken, AI feedback
│   ├── observatory/            # The Observatory: topics and courses, review, PDF reader, question pool, AI chats and marks, Deep Sky
│   ├── fun/                    # The Arcade: daily games, scores and streaks
│   ├── files/                  # The settings of Luna Files, and what it asks of the page (FilesBridge.tsx, actions.ts)
│   ├── taskbar/                # What Luna sends the taskbar, the actions it runs for it, and its settings block
│   ├── converter/              # Converter settings block and preset editor
│   └── terminal/               # manifest.ts only: no page or sidebar entry
├── contexts/
│   ├── AppContext.tsx          # Loads tasks, transactions and categories; every write, with optimistic updates and Undo (useAppActions)
│   ├── appData.ts              # Their types, starter categories, React Query keys and read hooks: useTasks/useTransactions(select)
│   ├── appRows.ts              # Stored rows to app objects and back, paging, seeding categories
│   ├── offlineWrites.ts        # Sends a write or queues it while the local API is away
│   └── useFocusSync.ts         # Saves focus runs, keeps the timer's linked task in step with the list
├── hooks/
│   ├── useVault.ts             # React Query bindings: /api/obsidian/* on web, Rust on desktop
│   ├── useGoogleCalendar.ts    # React Query bindings for /api/calendar/*
│   ├── useGlobalHotkey.ts      # useGlobalHotkeys (settings) + usePaletteHotkey (search) + useHomeHotkey (Home)
│   ├── usePomodoro.ts          # Pomodoro store bindings (page + tray share src/lib/tasks/pomodoro.ts)
│   ├── useCompletionHold.ts    # Short hold before a ticked task saves, so its animation plays (cancellable)
│   ├── usePortal.ts            # Portal store bindings, overlay occlusion, session start
│   ├── useTrayQuickAdd.ts      # Tray Quick Add events
│   ├── useEscapeKey.ts         # Stacked Escape-to-close for overlays (topmost closes first)
│   ├── useWeather.ts           # Weather API integration + searchable city list
│   ├── useAirQuality.ts        # AQHI at the station nearest the city, with its 24 h forecast
│   ├── useItemLinks.ts         # Links between any two items, stored once and shown from both sides
│   ├── useItems.ts             # Finds items of every section in data already loaded
│   ├── useDraft.ts             # Fields a form was sent, and the link once it is saved
│   ├── useTodayCapacity.ts     # Today's estimates against the work window and calendar, on a minute clock
│   └── useSkyScene.ts          # Living Sky state: phase of day, weather look, moon, for the chosen city
├── lib/
│   ├── ai/                    # AI calls, Claude's browser, voice and capture
│   ├── app/                   # App-wide state, notifications and undo
│   │   ├── undo.ts                 # 5 s Undo toast and the patch that restores changed task fields
│   │   ├── notifications.ts        # Desktop toasts: what to say and when (tasks, events, Pomodoro, Portal), delivery, Do Not Disturb
│   │   ├── pulse.ts                # Pulse reminders: drive time to an event's location (Nominatim + OSRM), cached
│   │   ├── appUi.ts                # Transient UI store: open forms, Quick Add draft, selected note, palette jump requests (useAppUi(selector))
│   │   └── changelog.ts            # Last-launched version (localStorage) and CHANGELOG.md sections since it
│   ├── calendar/              # Time grid, day timeline and times
│   │   ├── dayTimeline.ts          # One day in order across sections
│   │   ├── pendingEventDeletes.ts  # Calendar deletes held for the Undo window, hidden from every loaded range until sent
│   │   └── timeGrid.ts             # Week/day view dates and overlapping-event layout
│   ├── cards/                 # Card layouts, pins and layout presets
│   │   ├── cardLayout.ts           # Card grid positions: collisions, narrow windows, migration, saved per page in localStorage
│   │   ├── presets.ts              # Layout presets: capture, switch with Undo, manage; saved in localStorage (`luna-presets`)
│   │   ├── presetCompare.ts        # Whether two arrangements look the same, defaults included
│   │   ├── presetSchedule.ts       # Which preset is due, one timer for the next start, waiting while the user is busy
│   │   └── cardPins.ts             # Cards pinned to Home, and the lazy loading of a page's cards
│   ├── charts/                # Chart maths
│   │   └── chartGeometry.ts        # Ticks, scales, monotone curves, bars and donut arcs for the SVG charts
│   ├── data/                  # API calls, local data and the offline queue
│   │   ├── store.ts            # createStore(): the one way to keep state outside React; useStore() reads it
│   │   ├── stored.ts           # Reading and writing localStorage safely, useStored()
│   │   ├── localDb.ts              # Query client for the local JSON store (server/data)
│   │   ├── offlineQueue.ts         # Task/transaction writes kept in localStorage while the local API is unreachable, replayed in order
│   │   └── apiRequest.ts           # Authenticated fetch wrapper for server routes; starts the desktop sidecar on first use
│   ├── finance/               # Money, banks and currencies
│   ├── items/                 # Items of every section: open, link, send, hint
│   │   ├── items.ts                # Kinds of items, their icons and pages
│   │   ├── itemSources.ts          # Tasks, events, mail and the rest as items
│   │   ├── openItem.ts             # openItem(), and the hooks a page answers with
│   │   ├── spotItem.ts             # Scrolls to the row of an item and marks it for a moment
│   │   ├── sendTo.ts               # Send to: targets that fit an item and the fields they start with
│   │   ├── hints.ts                # The six hint rules (hintStore.ts = switches and dismissals)
│   │   └── recents.ts              # Recently opened tasks, notes and events for the command palette (localStorage, per user)
│   ├── mail/                  # The Courier: mail, purchases and subscriptions
│   ├── motion/                # Animation, scrolling and view loading
│   │   ├── frameLoop.ts            # fps-capped draw loop for backdrop canvases; sleeps on a timer between frames, and loops of one rate share the same frames
│   │   ├── slowAnimations.ts       # steps the slow endless CSS animations at 10 to 30 fps; add a new one to its FPS list
│   │   ├── viewLoader.ts           # Every view as a lazy chunk; preloads the most visited after startup
│   │   └── motionFeatures.ts       # framer-motion's domMax features, loaded by App's LazyMotion
│   ├── native/                # Bridges to the desktop app (Tauri commands) and what only it has
│   │   ├── vaultNative.ts          # Desktop vault client for src-tauri/src/vault.rs
│   │   ├── tauri.ts                # invoke() and listenTo(), shared by the *Native.ts bridges
│   │   ├── terminalNative.ts       # Opens Luna Terminal; bridge for the Nebula's shell (terminal_* commands)
│   │   ├── portalNative.ts         # Desktop Portal bridge (portal_* commands)
│   │   ├── installerNative.ts      # Desktop installer bridge (installer_* and update_* commands, version helpers)
│   │   ├── tray.ts                 # Tauri tray events → app, app state → tray menu
│   │   ├── hotkey.ts               # Hotkey parsing + combo validation
│   │   ├── platform.ts             # isDesktop(), apiUrl(), usesSidecar(), openExternal()
│   │   └── sidecarNative.ts        # ensureSidecar(): asks src-tauri/src/sidecar.rs to start luna-api
│   ├── obsidian/              # The Obsidian vault: notes, links and search by meaning
│   │   ├── vaultCore.ts            # Shared vault logic in one import: vaultNote.ts (parsing, dates, tags), vaultSearch.ts (search index), vaultEdit.ts (tag edits, quick-add)
│   │   └── wikilinks.ts            # Archive reader: wikilink targets mapped once per listing, note connections (links to / linked from)
│   ├── orbit/                 # Habits, mood, sleep, day draft and review
│   │   ├── orbitReview.ts          # Reviews in one import: reviewPeriods.ts (Mon–Sun, months, ready at 6 PM), reviewStats.ts (stats, trends, estimates vs actual, agenda), reviewFormat.ts, reviewNote.ts (reflection, markdown export)
│   │   ├── habits.ts               # Habit active days, streaks, the Today grid and per-period summaries
│   │   ├── habitReminders.ts       # Per-habit reminder time and daily count (localStorage)
│   │   └── orbitStore.ts           # The Orbit's per-device state: auto-export, seen reviews, Weekly/Monthly/Yearly choice
│   ├── portal/                # The Portal's apps and the Arcade's games
│   │   ├── portalApps.ts           # Portal presets, URL/id validation, badge parsing
│   │   └── portalStore.ts          # Module-level Portal store: apps, active app, badges
│   ├── search/                # Command palette search and commands, GitHub
│   ├── settings/              # Settings kept on this device, the look, and keyboard shortcuts
│   │   ├── palette.ts              # Colour themes, chart and status colours, font lists
│   │   ├── look.ts                 # Accent, corners, glass, spacing, text and animation speed as CSS variables, per app or section
│   │   ├── lookMotion.ts           # Applies the animation speed to framer-motion
│   │   ├── headerActions.ts        # Which header buttons are hidden, per section
│   │   ├── settingsFile.ts         # Settings export and import: what counts as a setting, validation, undo
│   │   ├── notifySettings.ts       # Notification switches and the event reminder lead time (localStorage)
│   │   ├── navSettings.ts          # Sidebar layout: page order, hidden pages, top or bottom group (localStorage)
│   │   ├── privacySettings.ts      # Privacy mode switch (localStorage, on by default); blurs [data-private] content
│   │   ├── settingsSections.ts     # Settings sections and their keywords, for the command palette to search and jump to
│   │   ├── capacitySettings.ts     # The Engine's work window (localStorage)
│   │   └── backdropSettings.ts     # Per-page background settings: your own image (IndexedDB), page blur (15%), Home box blur (25%) and opacity
│   ├── tasks/                 # Tasks, focus timer and free time
│   │   ├── homeTasks.ts            # Home Engine ordering: priority ranks, upcoming tasks
│   │   ├── capacity.ts             # Task estimates, busy intervals from events, today's planned vs free time
│   │   ├── freeSlot.ts             # "next 5h" in the palette: the next free block in the work day
│   │   ├── boardColumns.ts         # The Board's columns (every category, Overdue, Done), priority rows, and what a drop does
│   │   ├── taskView.ts             # The Engine's sort and filters, applied to List and Board, saved per device in localStorage
│   │   ├── pomodoro.ts             # Module-level Pomodoro store (page + tray agree), linked task and run splitting
│   │   ├── focusTask.ts            # Keeps the Pomodoro's linked task in step with the task list; the picker's options
│   │   └── seedCategories.ts       # Default task/finance category seeds, only after a successful empty fetch
│   ├── trades/                # The Ledger: trades, stats, rules and AI feedback
│   ├── weather/               # Weather, air quality and the scenes behind pages
│   │   ├── weatherNudge.ts         # One-line weather nudge for the Home weather box, from the hourly forecast
│   │   ├── airQuality.ts           # AQHI and UV risk bands and advice, nearest AQHI station, forecast peak, UV outlook
│   │   ├── daylight.ts             # Daylight left / time to sunrise, and day length change (sunrise equation)
│   │   ├── seededRandom.ts         # The same random layout on every visit, for both scenes
│   │   ├── obsidianScene.ts        # Archive backdrop: crystal shapes, edge layout, cursor light maths
│   │   ├── atmosphereScene.ts      # Living Sky maths: sky phase, weather codes → effects, aurora/star strength, moon, pine ridge
│   │   ├── atmosphereStore.ts      # Atmosphere settings: city, weather effects, aurora, background image and its blur
│   │   ├── atmosphereImage.ts      # Background image: checks, scaling, baked blur, IndexedDB storage
│   │   ├── imageBackdrop.ts        # Home, Settings, Horizon, Engine, Orbit, Portal and Archive backgrounds: bakes and decodes the page and Home box blurs once per image and blur
│   │   └── backdropSlot.ts         # Whether the surrounding backdrop is on screen; useBackdropStill pauses its loops when not
│   ├── values.ts               # errorText(), isObject(), toRecord(), parseJson(), round2(), pad2(), clamp(), clampPercent()
│   └── utils.ts                # cn(), useDebouncedValue(), date helpers, formatters
├── pages/
│   ├── Index.tsx               # Main layout, view registry, global overlays
│   └── NotFound.tsx
├── App.tsx                     # Providers + Router setup
└── main.tsx                    # Entry point

src-taskbar/                    # Three native programs from one crate, Windows only: the taskbar (luna-bar.exe), Luna Files (luna-files.exe) and Luna Terminal (luna-terminal.exe)
├── src/
│   ├── lib.rs                  # What both start with; for the bar also --quit, --restore and the guard that brings the Windows taskbar back
│   ├── bin/                    # luna-bar.rs, luna-files.rs and luna-terminal.rs, one line each
│   ├── run.rs                  # Taskbar: its windows, events and timers
│   ├── run/                    # pointer (mouse, sliding), typing (keys, focus), dropping (dropped files), screens (monitors, the Windows taskbar, folders in front)
│   ├── app.rs                  # Taskbar: all state, `act` and the messages it gets
│   ├── app/                    # What each action does: slots (app icons, Alt+Tab), panels, system (network, processes, startup), clips (clipboard, stash), shots (screenshots, recording, dictation), moments (pill messages, notifications), stocks, agents (Claude Code, Nova, AI limits), luna (the link to Luna), terminal
│   ├── window.rs               # Window code all three share: mouse and key messages, placing, `Post`, reading the Windows look
│   ├── uninstall.rs            # Taskbar: the uninstall flow: list, question, run, leftovers, Undo (Windows side in sys/)
│   ├── views/                  # Taskbar: what each panel draws
│   ├── sys/                    # Windows itself: apps, tray, sound, network, clipboard, stats, notifications, screenshots and screen recording (film.rs, in its own process)
│   ├── marks.rs                # What can be drawn on a screenshot
│   ├── lens.rs                 # The liquid glass
│   ├── looks.rs, looks/states.rs  # Test pictures of every look; the made-up data they show
│   ├── ui.rs, canvas.rs (canvas/gpu.rs: device, fonts, surfaces), theme.rs, anim.rs, edit.rs, uia.rs  # Drawing, controls, text fields and screen reader names, shared by all three
│   ├── files/                  # Luna Files, see below
│   └── term/                   # Luna Terminal, see below
└── res/                        # Manifest and icon

src-tauri/
├── src/
│   ├── main.rs                 # Entry point; single-instance enforcement
│   ├── lib.rs                  # App setup: plugins, tray, hotkeys, command registration
│   ├── window.rs               # Show/hide-to-tray close behaviour
│   ├── tray.rs                 # System tray menu + Pomodoro status updates
│   ├── hotkey.rs               # RegisterHotKey bindings (Alt+Space, Alt+Shift+Space, Alt+Shift+H, Alt+Shift+D, Alt+Shift+C)
│   ├── autostart.rs            # Launch-at-login (--hidden) registration
│   ├── settings.rs             # settings.json read/write (hotkeys, vaultPath, launchAtLogin, installerSourceDir)
│   ├── vault.rs                # Native vault: commands, picked folder, watcher
│   ├── vault/                  # paths.rs (path checks, VaultError), files.rs (list, read, write, move, trash)
│   ├── terminal.rs             # Starts Luna Terminal; ConPTY shells for the Nebula (up to 5)
│   ├── terminal/env.rs         # Fresh environment from the registry, and which shell to start
│   ├── chrome.rs               # Opens Chrome with the Claude extension for Claude's chats and The Signal's Run today
│   ├── claude_talk.rs          # Reads the messages about posts in Claude sessions for The Signal's rules import
│   ├── portal.rs               # Portal child webviews: show/hide/fade, snapshots, per-app data, sign-out, background memory
│   ├── portal/links.rs         # App ids, https addresses and which links stay in the app
│   ├── portal/scripts.rs       # JavaScript run in app pages: fades, icon, share
│   ├── portal/shortcuts.rs     # Tab shortcuts inside an app page
│   ├── portal/reader.rs        # Reads the user's own X, LinkedIn and Instagram pages for The Signal (read_x.js, read_linkedin.js, read_instagram.js)
│   ├── reels.rs                # Lists and reads the videos and covers in The Signal's reels folder
│   ├── portal/webview2.rs      # WebView2 page capture, tab-shortcut forwarding, memory level for Portal apps
│   ├── files.rs                # Keeps Luna Files ready while its switch is on, and gives folders back if it fails
│   ├── taskbar/                # Starts and stops the taskbar, the local link to it, Claude Code hook listener (claude.rs; claude/hooks.rs writes the hooks, claude/sessions.rs tracks sessions), stock quotes
│   ├── converter/              # File converter: job queue, commands, Explorer menu entry, drag catch, and the ffmpeg-based engine (Windows only)
│   ├── converter/convert/      # One file per kind: args, ffmpeg, join, image, pdf, document, programs (other tools), paths
│   ├── installer.rs            # GitHub releases, installer download, build:desktop from a checkout
│   ├── updater.rs              # Check for updates and install in place (tauri-plugin-updater)
│   └── sidecar.rs              # Starts luna-api on the first /api/* request, kills it on exit
├── capabilities/
│   └── default.json            # App command allowlist by name
└── tauri.conf.json             # Window, tray, bundle config
```

### Luna Terminal (`src-taskbar/src/term/`)

| Module | What it holds |
|---|---|
| `mod.rs`, `host.rs`, `host/` | Start and command line; the one process and its events; `sheets` (windows), `pointer` (mouse), `typing` (keys) |
| `app.rs`, `tree.rs` | State, menus, settings (`terminal.json`) and what each action does; how a tab is split |
| `view.rs`, `paint.rs` | Title bar, tabs, find, suggestions; the shell's text |
| `pty.rs`, `screen.rs`, `keys.rs` | The pseudoconsole; the grid, selection and scrolling; keys as programs expect them |
| `shells.rs`, `shell/`, `marks.rs` | Which shells exist and how they start; their start scripts; prompt and command marks |
| `suggest.rs` | Suggestions from commands, paths and history |
| `work.rs` | Messages from slow jobs |

### Luna Files (`src-taskbar/src/files/`)

| Module | What it holds |
|---|---|
| `host.rs`, `host/`, `sheet.rs` | The process and its events; `sheets` (windows), `pointer` (mouse), `typing` (keys); one window's drawing, shared with Luna Terminal |
| `app.rs`, `app/`, `model.rs` | All state; `commands` (what each action does), `places` (folders, tabs, pins), `jobs` (copy, paste, progress), `typing` (rename, address, text fields); windows, tabs, panes, selection |
| `views/` | What is drawn: `chrome` (tabs, address), `side`, `list`, `bottom` (status, messages, progress), `over` (menu, questions, Jump) |
| `work.rs` | Every slow job on its own thread, answered with a `Msg` |
| `list.rs`, `flow.rs`, `look.rs`, `icons.rs` | Reading and sorting a folder; where each row is; view per folder; icons and previews |
| `ops.rs`, `ops/history.rs`, `engine.rs` | Copy, move, delete, rename, undo and the questions they ask, over `IFileOperation` |
| `drag.rs`, `hand.rs`, `admin.rs`, `watch.rs`, `drives.rs`, `paths.rs` | Drag and drop, hand-over to Windows, administrator listing, folder changes, drives, path rules |
| `search.rs`, `sieve.rs` | Search by name (Start's list, or a walk when there is none); the filter of a folder |
| `names.rs`, `views/names.rs` | Rename many: rules, preview, safe order, undo; its window |
| `bin.rs` | Reads the Recycle Bin; restore, delete for good, empty |
| `sizes.rs` | Folder sizes: measuring and `files-sizes.json` |
| `archive.rs`, `pack.rs`, `safe.rs`, `inside.rs` | Archives: reading and jobs; the helper process that opens them; making paths inside them safe; what the window does with them |
| `child.rs` | Runs a helper process with memory and time limits |
| `git.rs`, `tags.rs` | Branch and changes of a repository; colour tags |
| `cols.rs` | The columns beside the open folder |
| `views/strips.rs` | The strips above the list |
| `peek.rs`, `peek/` | The preview: what is shown and when it lets go; `hold` (opens without locking), `kind` (type by extension), `load` (worker, pictures, GIF), `pages` (PDF), `play` (Media Foundation), `text` (encodings, colours, wrapping) |
| `menu.rs`, `fresh.rs` | The right-click menu and its settings; new and pasted files |
| `shellmenu.rs` | The Windows menu, read in a helper process (`luna-files.exe --menu`) |
| `holders.rs` | Which apps use a file, and closing them (Restart Manager) |
| `luna.rs` | Actions sent to Luna over `taskbar-link.json` |
| `takeover.rs`, `ipc.rs` | Win+E and folders from other apps, and giving them back; one process for all windows |
| `store.rs` | `files.json` (settings) and `files-state.json` (tabs, pins, looks) |

Where new parts go:

| Part | Place |
|---|---|
| Any action (menu, key, one letter) | A `Cmd` and one line in `ACTIONS` in `act.rs`, its group in `MENU` and the same line in `src/modules/files/menu.json`, its work in `App::run`. A user's own menu order can use the `id` of each line |
| Anything else that is listed as a folder, such as the Recycle Bin and search results | A variant of `Place` in `place.rs` (`name`, `up`, `read`, `item`); tabs, sorting, views and errors work from there |
| Dialogs (bulk rename, properties, what uses this file) | A variant of `Over` in `app.rs`, drawn in `views/over.rs` |

`LUNA_BAR_DIR` set to a folder keeps a test copy away from your settings and from the registry. `cargo test save_every_files_look -- --ignored` with `LUNA_LOOKS` set to a folder draws every state into pictures.

## Data storage

Tasks, transactions, categories, habits and review history are stored on your device, one JSON file per table, in `data/` under the app config directory (`%APPDATA%\com.luna.desktop\` on desktop, the project root in development):

```sql
tasks                (id, name, start_date, start_time, end_date,
                      end_time, priority, category_id, completed, repeat_days,
                      repeat_kind, repeat_weekdays, estimate_minutes,
                      notes, checklist, note_path, parent_id,
                      snoozed_until, someday, created_at)
transactions         (id, name, amount, type, category_id, date,
                      account_id, to_account_id, source_id, linked_id,
                      currency, receipt_path)
task_categories      (id, name, color)
financial_categories (id, name, color, budget)
task_completions     (id, task_id, title, category_id, completed_at)
focus_sessions       (id, started_at, ended_at, seconds, task_id, task_title)
habits               (id, name, color, position, created_at, archived_at)
habit_checks         (id, habit_id, day)   -- unique (habit_id, day)
accounts             (id, name, opening_balance,
                      plaid_id, plaid_item, plaid_name)
recurring_transactions (id, name, amount, type, category_id, account_id,
                      interval, start_date, next_date)
category_rules       (id, keyword, category_id)
savings_goals        (id, name, target, deadline, account_id, saved)
import_skips         (id, source_id)       -- unique (source_id)
```

The local API (`server/data`) reads and writes them. Deleting a category leaves its tasks intact and uncategorised; deleting a task keeps its child tasks, its completion history and its focus runs. Each write replaces the file through a temporary file, so a crash cannot leave half a file. To back up or move your data, copy the `data` folder.

The SQL files in [`supabase/migrations/`](supabase/migrations) describe the Supabase schema used up to v0.16. They are kept for the one-time import (see [First-run setup](README.md#first-run-setup)) and are not needed for a new install.
