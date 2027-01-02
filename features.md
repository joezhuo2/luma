# Features

Everything Luna does, page by page. For a short overview and how to install it, see the [README](README.md). For pictures, see [screenshots.md](screenshots.md).

**Pages:** [The Pulse](#the-pulse-home) · [The Orbit](#the-orbit-reviews-and-habits) · [The Engine](#the-engine-tasks) · [The Horizon](#the-horizon-google-calendar) · [The Courier](#the-courier-mail) · [The Vault](#the-vault-money) · [The Ledger](#the-ledger-trades) · [The Voyage](#the-voyage-job-hunt) · [The Signal](#the-signal-post-studio) · [The Atmosphere](#the-atmosphere-weather) · [The Archive](#the-archive-obsidian-vault) · [The Observatory](#the-observatory-study) · [The Nebula](#the-nebula-coding-agent) · [The Portal](#the-portal-web-apps) · [The Arcade](#the-arcade-daily-games) · [Terminal](#terminal) · [Settings](#settings)

**Across the app:** [Log or ask](#log-or-ask) · [Desktop app](#desktop-app) · [Taskbar](#taskbar) · [Files](#files) · [Command palette](#command-palette) · [Quick Add](#quick-add) · [Notifications](#notifications) · [Performance](#performance) · [Privacy mode](#privacy-mode) · [Offline queue](#offline-queue) · [Theming and layout](#theming-and-layout)

---

## The Pulse (home)

One card per section, in a grid you arrange yourself: The Orbit (clock and habits), The Atmosphere, The Vault, The Engine, The Horizon, The Courier, The Ledger, The Voyage, The Signal, The Observatory, The Archive, The Nebula, The Portal and The Arcade.

- **Free placement.** Each card sits on whole cells, 3 columns wide; empty cells stay empty. In **Edit layout**, drag a card by its box to move it: a dashed preview shows where it lands, and cards in the way move down. In a window under 1024 px the cards pack into 2 columns or 1, and the wide layout is kept as it was. There The Orbit's Habits card and The Atmosphere's cards keep all they show and scroll.
- **Other pages on the grid.** The Orbit, The Vault (Money and Wishlist), The Ledger, The Courier, The Voyage, The Signal, The Atmosphere and The Observatory use the same grid, edit mode and card settings.
- **Edit layout** (the icon at the top right) lets you drag any border or corner to resize (the card and the ones it pushes glide into place), hide cards, show them again and reset the layout (with Undo). With the keyboard, arrow keys move the focused card and Shift with an arrow key resizes it. Escape or switching windows gives up a drag. A card that cannot be shown says so and offers **Try again**; the others stay.
- **Size decides detail.** One cell shows the key number, then as many whole rows as fit and "+N more". More height or width adds rows, and three or more cells add a chart or extra actions. The pinned Habits card lists today's habits to tick at one cell, and adds the week or month grid from two cells tall. At one cell, The Engine uses the "+N more" line for a third task.
- **Card settings** (in edit mode, or right-click a card) change its title, accent colour, how many items it lists and whether it shows charts.
- **Pin to home.** Right-click a card on a page that offers it, such as any card of The Orbit, The Atmosphere, The Observatory's topics, The Vault, The Ledger or The Courier, to put it on the home screen. A pinned review card has its own **Period** setting. **Unpin from home** takes it off. Home loads a page's cards only when one of them is pinned.
- Layouts and card settings are saved per page and device (`luna-cards-<page>` and `luna-home-pins` in `localStorage`). The layout from before v0.24.0 is taken over.
- **Layout presets** keep the arrangement of every page (card places, card settings, hidden cards and the cards pinned to home) under a name, such as School, Trading or Weekend. Up to 20.
  - Switch from the presets menu beside **Edit layout**, from the search bar, with a key per preset, or with **Next layout preset** (`Shift+L`); keys are set in Settings → In-app shortcuts → General.
  - Settings → The Pulse renames, reorders, duplicates and deletes presets, adds the look (colours, corners, glass, spacing, text size, animation speed) to one, and gives one days and hours. A look you switch off comes back when you switch it on again, unless you pressed **Update** in between: then the preset takes the current look.
  - A timed preset switches once when its time begins, never while you edit a layout, drag, type or have a dialog open, and waits until you are done. A preset you pick yourself stays until the next time begins. When two times overlap, the one that began last wins; the end of a time changes nothing. Missed times are caught up when Luna is in front again, unless they are over.
  - A preset is never overwritten by itself. When the layout differs from the active preset, the menu says so and offers **Update** and **Go back**; switching away from an unsaved layout shows **Undo**, and an Undo message still open when Luna closes comes back at the next start.
- Every card has the same dark gray glass. **Settings → The Pulse → Section backdrops** gives the cards their section's picture and colours back (a small Living Sky, the black holes, your Nebula palette); it is off by default.
- Every card opens its page.
- The whole page sits on a white-gold black hole in deep navy, with a navy-and-gold sidebar, a white-gold Crystal logo and a matching search bar (Alt+Shift+Space on desktop, Ctrl+K on the web); the cards keep their own looks.
- **Settings → Backgrounds** swaps the Home, Settings, Horizon, Engine, Orbit, Portal and Archive images for your own and sets their blur and opacity.

**Today in order** puts one day of every section in one list: events, tasks due, bills and renewals, trades, posts due, interviews and follow-ups, habits done and focus sessions. In one cell it shows the next thing; larger, the whole day with past items dimmed. Its settings choose the sections and whether past items show. The Horizon has it too: **Edit layout**, then **Show a hidden card**.

---

## The Orbit (reviews and habits)

Weekly, monthly and yearly reviews, between Home and the Engine.

- Every card can be moved, resized, hidden, reset and set up with **Edit layout**. Larger cards list more; Tasks, Focus, Money, Sleep and Study have a chart style. **Written for you**, the day's draft, comes first when a day waits, whatever the layout.

- A Weekly/Monthly/Yearly switch shows the latest finished period (ready Sunday at 6 PM, or 6 PM on the month's or year's last day) with arrows to browse back: tasks completed and added (counts and names, the first five then **+N more**), Pomodoro focus total and per-day (and per-week) averages with a bar per day (per month for a year) and a donut of focus by task (a slice per linked task, the rest as **Other**, unlinked time as **No task**; hover for time, share and sessions), an **Estimates vs actual** card comparing each completed task's time estimate with the Pomodoro focus logged to it (since its last completion, for repeats) and showing the average over- or under-run per category, in minutes and percent (tasks with no estimate or no focus are left out; the exported note gets the same table), income and spending against the last period, the next period's calendar events and tasks as a mini agenda (by day, by week for a month, or by month for a year), new vault notes, and a trend list against the last period and the 4-week, 3-month or 2-year average.
- **Habits**: a card with a chip per habit to tick off today, a streak on hover, and a grid of this week (or this month, with the Monthly switch) lit by how many were done each day; the gear opens a manager to add, rename, recolour, reorder, set a reminder time for and remove them.
- Each review gets a **Habit review** card (days done, rate, longest streak and streak at the end per habit, plus an optional note) and a habit completion trend.
- Pick an optional reflection prompt, add a note, and **Export to vault** writes `Reviews/Weekly/2026-W40.md`, `Reviews/Monthly/2026-10.md` or `Reviews/Yearly/2026.md`, asking before overwriting.
- A dot on the nav icon and one on the Home card mark a review you have not opened yet, and a toast announces it once when it becomes ready (or on the next launch), with **Open** to go straight to it; **Settings → The Orbit → Auto-export reviews** writes each one, yearly included, when it is ready.
- The year loads its history (three years) only the first time Yearly is picked, and until 6 PM on December 31 the running year can be browsed as "so far".
- The Today card is also a journal: a note box per habit, a **Trading notes** box when The Ledger is installed, and a gear to rename the moods and choose the tags. Mood is a bar from 1 to 10 to drag or click; each of the five names covers two steps, and notes that hold only a name count as 2, 4, 6, 8 or 10. An entry left unsaved on an earlier day (up to two weeks back) shows at the top of the card with **Save** and **Discard**.
- Unsaved entries are kept on the device, and **Settings → The Orbit → Auto-save daily note** writes them to that day's note at midnight or on the next launch.
- A **Mood** card on weekly and monthly reviews pairs the moods you log in Today with habits done and focus minutes per day, and shows a correlation label (for example "moderate positive", or "not enough days" under five days with a mood) and the average mood on lighter against heavier days. **See the year** opens the year of moods.
- **A year of moods**: the yearly review opens with every logged day as a dot in the colour of its mood, from dark plum to moonlight, in twelve months around a moon. Point at a day, or use the arrow keys, to read its mood, tags and note in the middle; otherwise the middle shows the average. Browse to earlier years with the page arrows. Only today can be changed, in Today.
- While a review loads (on opening the page, switching Weekly, Monthly or Yearly, or browsing periods), a shimmer skeleton of its cards stands in until all its data is in, and the Mood card shows skeleton bars while it reads daily notes.
- **Keyboard shortcuts**: `V` cycles Weekly, Monthly and Yearly.
- Its own pale black hole backdrop and ice-and-lavender liquid glass, also on its Home card while Section backdrops is on.
- **A day that writes itself**: from 8 PM, and from 5 AM the next morning, a card offers a draft of the day's note from commits, releases, merged pull requests, closed issues, trades, calendar, completed tasks, focus and screen time, and says which source was missing. Fix the text, set a mood and tags, correct the sleep times, add notes, then **Accept**, **Redo** or **Dismiss**. Nothing is written before Accept, and then only in its own section of the note. Up to three missed days are offered, one at a time. With an assistant picked in Settings it writes a few sentences; otherwise it is a plain list. **Settings → The Orbit → Draft my day** turns it off.
- **Habits that tick themselves**: the lightning button in the habit manager ticks a habit when an application is sent, on the first PC use by a set time, on a commit, or after some minutes of focus. A small mark says why. A habit you untick stays unticked that day.
- **Finished**: each review lists releases, merged pull requests, closed issues, tasks, exams written and applications sent, with links; the exported note lists them too. GitHub is read on desktop, for recent periods only.
- **Sleep and energy**: weekly and monthly reviews show average sleep, bedtime and its drift, a bar per night, and how sleep moves with mood, trading result and focus. Nights are estimated from PC use while Luna's taskbar is on, and can be corrected in Today.

---

## The Engine (tasks)

Full CRUD task management with categories, due dates, priorities, and completion tracking.

- Repeats every N days, weekly on chosen weekdays, monthly on the start date's day, or N days after you complete it (for chores that slide).
- Overdue tasks get their own group at the top of the list with a one-click icon that moves them to today.
- Each task can carry a time estimate (15m, 30m, 1h, 2h, 4h or any number of minutes), shown on its card, and a **Fits today?** bar at the top of the page weighs today's open estimates against the free time left in your work day, minus timed events in your Horizon calendar.
- Tasks also carry notes and subtasks: a checklist on the task, and other tasks nested under it, with a **+N subtasks** count on the card.
- Any open task can be snoozed until a later date or to Someday, and stays out of the way until it wakes.
- A **Sort & Filter** button next to Categories sorts List and Board (due date, start date, priority, estimate, name, created) and filters them by name, category, priority, estimate, due date and status.
- Changing the sort or a filter fades the list out and back in (instantly in performance mode).
- The Engine page has its own red black hole backdrop and ember palette, matching the Horizon's look.
- Switching between List and Board fades one view out and the other in (instantly in performance mode).
- The Board has a column for every category (empty ones too), plus Overdue and Done, and a row for each priority (Urgent, High, Medium, Low).
- Each cell shows its first three cards, with a **… N more** button that expands the rest (**Show less** folds them again).
- Overdue and Done start folded: their cards are hidden, each cell shows an **N hidden** line, and clicking the column header (or that line) opens the column, and clicking the header again folds it.
- A folded column still takes drops.
- Drag a card to another cell to change its category and priority, onto Done to complete it at that row's priority, or from Done to a category to reopen it.
- Overdue takes only its own cards, to change their priority.
- While dragging, the target cell gets a dashed outline and its column header and row label light up.
- The columns scroll sideways while the Pomodoro panel stays pinned on the right.
- Each Board card starts folded to its checkbox and name; the chevron (or the name) expands it, and folding it again also closes its details.
- An expanded card stacks its details one per line so narrow columns stay readable (notes, dates, priority and category, estimate and repeat, then a **Details** line that expands the checklist and subtasks), with the actions in a footer row along the bottom.
- Ticking a task plays a short animation first: the checkbox pops, the check mark draws in and the name is struck through, then the card dims and moves (a List card collapses away and the cards below slide up; a Board card flies to Done when Done is open).
- A second click during the pause cancels it.
- Unticking plays it in reverse.
- Instant in performance mode or with the OS reduced-motion setting.
- Deleting, completing or rescheduling a task (the calendar icon that moves it to today, moving every overdue task to today, snoozing or unsnoozing, a Board drag to another column, or changing its dates in the edit form) shows a toast with an **Undo** button for 5 s that puts it back as it was.

### Time estimates and capacity

**End time follows start time.** In the task form and the Horizon's event form, picking a new start time moves the end to one hour later (9:00 AM start, 10:00 AM end). Past midnight the end rolls to the next day (11:30 PM start, 12:30 AM the next day). Clearing the start leaves the end alone, and the end can still be changed on its own afterwards. The rule lives in `src/lib/tasks/autoEndTime.ts` (unit-tested).

**Estimates.** The task form has an **Estimate** row: chips for 15m, 30m, 1h, 2h and 4h (tap the lit one again to clear it) and a minutes box for anything else, up to 1440. It is effort, not scheduling: start and end still say when a task is due. Estimates are stored in `tasks.estimate_minutes` ([migration 0005](supabase/migrations/0005_task_estimates.sql)).

**Fits today?** A card at the top of The Engine, and a slim bar on Home's Engine card from three cells up, compare two numbers (`todayCapacity` in `src/lib/tasks/capacity.ts`):

- **Planned:** the estimates of today's open tasks, repeats included. Overdue tasks are left out. Tasks without an estimate add nothing and are counted instead ("2 tasks without an estimate").
- **Free:** the work window (**Settings → The Engine**, 9 AM to 5 PM by default, per device) from now until it ends, minus timed events in the Google calendar picked in The Horizon. Overlapping events count once, events that cross midnight are clipped to today, and all-day events are ignored. Without a connected calendar, free time is the window alone and the card says so.

Home's Engine card shows the same numbers as a free-time bar (the rest of the work day, its free part, and the planned work over it) with a one-line nudge toward the next task that fits, in one of six wordings that change hourly (`suggestNextTask`). Once today's tasks are all done, the nudge offers an upcoming task instead, highest priority first, then earliest date (`suggestUpcomingTask`).

The bar is green while the work fits, amber past 85% of free time, and red with the part that does not fit striped once it is over ("Over by 45m"). It updates every minute on the device clock and reuses the Home Horizon card's cached events, so it makes no extra calendar request.

### Notes and subtasks

**Notes.** The task form has a **Notes** box for free text (up to 10,000 characters). A task with notes shows a note icon on its card.

**Linked note.** The task form has a **Linked note** search over your Obsidian vault. Pick a note to link it (the unlink button clears it); the task card then shows a note icon that opens the note in The Archive. Needs the optional `note_path` column from `supabase/migrations/0009_task_note_link.sql`.

**Subtasks.** A task has two kinds of subtask, counted together:

- **Checklist items**, light rows that live on the task. Add, tick, rename (click the text), drag to reorder and delete them in the task form or straight on the card.
- **Child tasks**, full tasks nested under another task, each with its own dates, priority and estimate. Nesting is one level deep: a child cannot have children, and a task with children cannot be nested.

Each card shows **+3 subtasks** while any are open, then **All 4 done** in green. The parent does not complete itself; you tick it. Click a card (or its chevron) to expand it: its notes, its checklist, and its child tasks, each with a tick, an edit button and a **move to top level** button.

**Nesting.** Three ways to make a task a subtask: the **Subtask of** picker in the task form, dragging its card onto another card (in List or Board; a card that would take it lights up), or searching for it in the command bar and choosing **Make "…" a subtask of…**. To take it back out: **Subtask of → None**, the move-to-top-level button, dragging it out of its parent onto the list or a Board column, or **Move "…" to top level** in the command bar.

**Rules.**

- Child tasks show only inside their parent, in The Engine's List and Board and on Home's Engine card. The **Fits today?** bar still counts their estimates on their own dates; a parent's estimate is its own work, never a sum.
- Completing a parent ticks its checklist and completes its open child tasks. Unticking it leaves them as they are.
- A repeat that moves on when done ("N days after done") starts its checklist over, unticked, for the next date.
- Deleting a parent keeps its child tasks and moves them back to the top level; its checklist goes with it.

Stored in `tasks.notes`, `tasks.checklist` (JSON) and `tasks.parent_id` ([migration 0006](supabase/migrations/0006_task_notes_subtasks.sql)). The rules live in `src/lib/tasks/subtasks.ts` (unit-tested).

### Snoozing tasks

**Snooze.** Each open, top-level task in The Engine has an alarm clock button, right of the chevron and left of edit and delete. It opens a popover with **Tomorrow**, **This weekend** (the coming Saturday, or next week's when today is a Saturday or Sunday), **Next week** (the coming Monday), **Next month** (the same day, clamped to the end of a shorter month), **Pick a date…** (a calendar from tomorrow onward) and **Someday** (no date). Each preset shows its date.

**What it does.** A snoozed task keeps its own start and end dates. It is hidden until the start of the snooze day on the device clock, or indefinitely for Someday, and is left out of:

- The Engine's List and Board.
- Home's Engine card and its nudges.
- The **Fits today?** bar.
- Due-time notifications.

A snoozed task is never overdue. When it wakes it returns as normal, overdue if its due date has passed. Today's date updates at local midnight and when the window regains focus, so tasks wake without a reload.

**The Snoozed section.** At the bottom of both List and Board, a **Show N snoozed** button (it reads **Hide N snoozed** while open) opens the section on the same 200 ms ease as card expansion. It lists them: dated snoozes soonest first, then a **Someday** group. The button is absent when nothing is snoozed. A snoozed card shows an "Until Mon, Oct 12" or "Someday" chip (click it to change the snooze) and an **Unsnooze** button in place of the snooze button.

**Command bar.** Search for a task and choose **Snooze "…"…**, then a preset or Someday (no date picker there), or **Unsnooze "…"** when it is snoozed.

**Rules.**

- Child tasks follow their parent and cannot be snoozed on their own.
- Completed tasks cannot be snoozed. Completing a snoozed task clears its snooze, and so does an "N days after done" repeat moving to its next date.

Stored in `tasks.snoozed_until` and `tasks.someday` ([migration 0007](supabase/migrations/0007_task_snooze.sql)). The rules live in `src/lib/tasks/snooze.ts` (unit-tested).

### Sorting and filtering

**Keyboard shortcuts (The Engine).** **V** switches between List and Board, **N** opens the new task form, **C** opens the task categories, **S** opens Sort & Filter and **/** jumps to the search bar. They are single keys, ignored while typing or with a dialog open.

**Search.** A search bar sits on The Engine's toolbar between the view tabs and the buttons. It matches task names, ignoring case, applies together with the filters, and is remembered. At narrow widths it shrinks, then wraps to its own line.

**Sort & Filter.** An icon button directly right of the **Categories** icon opens a glass popover (it fades and scales open and closed, like the themed selects). Click outside or press Escape to close it; Escape closes a select inside it first. The icon carries a small arrow when the sort is not the default (the tooltip names it) and a badge with the number of active filters.

**Sort.** Default (open before done, then priority: the old order), Due date, Start date, Priority, Estimate, Name or Created, ascending or descending. Tasks with no estimate or no created date always sort last.

**Filters.** All of them apply together (AND):

- **Category** and **Priority**, as multi-select chips.
- **Estimate** in minutes with ≤, ≥ or =. Tasks with no estimate are left out while it is active.
- **Due:** Any, Today, This week (Mon–Sun), Overdue, or a Custom from–to range. A repeating task counts if one of its occurrences falls in the range.
- **Status:** Hide done, Has checklist, Has notes, Has subtasks.

**Reset** clears the filters and keeps the sort and the search text. If the filters hide everything, the page says "No tasks match the filters" with a **Reset filters** link.

**Rules.**

- The sort and filters apply to both List and Board.
- The Overdue group stays on top: oldest first under the Default sort, otherwise in the chosen sort.
- The Snoozed section is not affected.
- In the List, completed tasks are hidden behind a **Show N completed** button (**Hide N completed** while open) at the foot of the list, above the snoozed button. They always group at the bottom, whatever the sort order. The group opens and closes on the same 200 ms ease, stays open when you change the sort or filters, and is not saved across reloads. The button is absent when there are none, or when **Hide done** is on. The Board's Done column is unchanged.
- Filters look only at top-level tasks, and a parent that matches keeps all its subtasks.

Saved per device in `localStorage` (`luna-task-view`). The rules live in `src/lib/tasks/taskView.ts` (unit-tested).

### Pomodoro and tasks

Customizable focus/break intervals, session tracking, audio notifications, and a countdown in the tray tooltip (Tasks view).

- Click the time while paused and type minutes (`40`, then Enter, for 40 minutes).
- Reset (no hover text) during a break skips it and goes back to a fresh focus.
- On The Engine, **P** pauses or continues the timer and **R** resets it (rebindable in **Settings → In-app shortcuts**).
- A **Focusing on** picker under Start/Reset links the timer to an open task, by search or by dragging a card from The Engine onto it, and focus time is logged to that task.
- Focus mode also mutes The Portal while a focus phase runs.
- The lengths, the linked task and the session survive a restart. A session that ran out while Luna was closed is logged, and the break waits for you.

**Focusing on.** Under Start and Reset, a themed, searchable **Focusing on** picker links the timer to a task. It lists open, non-snoozed tasks (overdue and today first, then by date, priority and name), each with an Overdue, Today or date hint, plus **No task**. It is also a drop target: drag a task card from The Engine's List or Board onto it and it lights with a primary ring ("Drop to focus on this task"). It follows the page theme (the Engine's palette).

**One link, across phases.** The linked task stays through focus and break phases. Changing it mid-focus splits the run: the time so far is logged to the old task (when it is at least a minute, the same rule as Reset) and the clock keeps running for the new one.

**It follows the task list.** Completing the linked task (including a repeating task moving to its next date) or deleting it logs its share and unlinks it, and the timer keeps running. Renaming it updates the name shown and logged, whether the change came from the Engine, the tray or another device. Signing out clears the link.

**Focus mode mutes The Portal.** While a focus phase is running (not paused, not on a break), Portal unread badges are hidden in the sidebar and the Portal navbar, and Portal desktop notifications are not shown. Badges keep updating underneath and come back on pause, Reset or a break.

**The Orbit.** The Focus card gets a donut of focus by task under the daily bars: a slice per task, largest first, with the rest after seven tasks folded into **Other** (an eighth task alone is shown on its own), and unlinked focus as a muted **No task** slice. Hover a slice or its legend row to lift it and see its time, share of focus and session count (for Other, the tasks it holds). Tasks are grouped by id, or by the saved title once the task is deleted. The markdown export gains a **### By task** list ("- Write report: 30 min (75%)").

Runs are saved in `focus_sessions` with `task_id` and `task_title` ([migration 0008](supabase/migrations/0008_focus_task_title.sql)). Before it is applied, the insert retries without `task_title` and The Orbit's history falls back to the old columns. The rules live in `src/lib/tasks/pomodoro.ts` and `src/lib/tasks/focusTask.ts` (unit-tested).

---

## The Horizon (Google Calendar)

Your real Google Calendar, live, in month, week, day and agenda views.

- **Week and day** are hour grids. Overlapping events sit side by side, a line marks now, and clicking an empty slot creates an event at that half hour.
- **Drag an event** to another time or day. It snaps to 10 minutes, shows a dashed outline with the new times, and can be undone.
- **Time-block a task.** A tray above the grid lists your open tasks; drag one onto the grid to add it as an event as long as its estimate (30 minutes without one).
- **Create, edit and delete events**, including all-day and recurring ones (also every N hours). Edits and deletes can be undone from the toast for 5 s.
- **Several Google accounts.** The person-plus button adds one. **All calendars**, the default, shows every calendar of every account together.
- **Month grid.** Up to 15 dots per day: events in their calendar's colour and open tasks in their priority's, ordered by time.
- The dots cascade in when the page opens, and paging months fades and slides the whole grid, with the neighbouring months prefetched so their dots come along.
- The page has its own black hole backdrop and blue palette.

The calendar tab reads and writes your real Google Calendar. The client secret and refresh token must never reach the browser, so every Google call happens in a Vite middleware plugin and the bundle only ever sees JSON.

**Look.** A black hole with a blue accretion disk sits behind the page (`src/components/layout/ImageBackdrop.tsx`), and the Horizon card on Home wears it too while Section backdrops is on. The image ships in `src/assets/horizon-backdrop.webp` and is blurred with the Atmosphere's baked blur (`blurImage`), at 15% for the page and 25% for the Home box, once per session (`src/lib/weather/imageBackdrop.ts`), so neither runs a live CSS blur. **Settings → Backgrounds** changes this per page: pick the page, then choose a PNG or JPEG of your own (checked, scaled and stored in IndexedDB on this device like the Atmosphere's), the page blur, the Home box blur and the image opacity, or **Reset** the amounts to their defaults (`src/lib/settings/backdropSettings.ts`). The page's palette is electric blue over deep navy: logo, buttons, sidebar, event dots, dark blue glass panels, and the dropdowns and date pickers, which render into `<body>` and so read the palette from a `horizon-theme` class set there while the tab is open. The Engine gets the same treatment with a red black hole (`src/assets/engine-backdrop.webp`) and an ember palette (orange buttons and rings, dark ember glass, `engine-theme` on `<body>`), with the same blur and glass opacity.

### Setup

1. In the [Google Cloud Console](https://console.cloud.google.com/), create a project and enable the **Google Calendar API**.
2. On the OAuth consent screen, choose **External**, add your own account under **Test users**, and add the scopes `.../auth/calendar.events` and `.../auth/calendar.readonly`.
3. Create an OAuth client of type **Web application** with the authorized redirect URI `http://localhost:8080/api/calendar/auth/callback` — it must match `GOOGLE_REDIRECT_URI` exactly.
4. Put the client id and secret in `.env.local`, restart the dev server, open **The Horizon**, and click **Connect Google Calendar**. Finish in the browser; the app notices by itself within a few seconds.

> [!IMPORTANT]
> While the OAuth consent screen's publishing status is **Testing**, Google expires every sign-in after 7 days. Press **Publish app** on that page to stay signed in. Google then shows an "unverified app" warning once, which is expected for your own client.

### Endpoints

| Method | Route | Purpose |
|--------|-------|---------|
| `GET` | `/api/calendar/status` | `{ configured, connected, account? }` — drives the connect UI |
| `GET` | `/api/calendar/auth/start` | Redirect to Google's consent screen |
| `GET` | `/api/calendar/auth/callback` | Exchange the code and store the refresh token |
| `POST` | `/api/calendar/auth/disconnect` | Revoke the grant and forget the token |
| `GET` | `/api/calendar/calendars` | List the calendars you can pick between |
| `GET` | `/api/calendar/events` | List events (`?calendarId=&timeMin=&timeMax=`) |
| `POST` | `/api/calendar/events` | Create an event |
| `PATCH` | `/api/calendar/events/:id` | Update an event (`?scope=single\|all`) |
| `DELETE` | `/api/calendar/events/:id` | Delete an event (`?scope=single\|all`) |

As with the vault, the middleware is mounted on the dev server and `vite preview` only — a bare `dist/` deployment has no calendar access.

### Behaviour

- **Tokens** — only the refresh token is persisted, mirrored into `.env.local` on a single line without disturbing anything else in the file. The access token lives in process memory and is refreshed automatically. Neither is ever sent to the browser.
- **Dates** — Google's `date`/`dateTime` union is flattened server-side into the `YYYY-MM-DD` + `HH:MM` strings the rest of the app uses, and an all-day event's exclusive end date is shifted back so it reads inclusively. Wall-clock parts are read off Google's own strings, so an event shows the time its calendar says it is, not the server's.
- **Recurrence** — the form writes a single `RRULE` (daily/weekly/monthly/yearly, with an optional end date). Listing expands a series into instances, so editing or deleting one asks whether you mean *this event* or *all events*; leaving the repeat field alone never rewrites the series.
- **Deleting** — asks first. Nothing is removed until you confirm.
- **Keyboard shortcuts** — `V` cycles month, week, day and agenda; `N` opens the New Event form; `T` opens today in the month view; `Shift+Q` disconnects Google Calendar (no confirmation, as with the button).

### Safety

The consent flow carries a random `state` nonce that is verified on callback and expires after 10 minutes. Request bodies are capped at 64 KB. `google-auth-library` is Node-only and is never imported from `src/` — the client re-declares the event types it needs. The server calls the Calendar REST endpoints directly through `OAuth2Client.request` rather than the full `googleapis` client, which kept the desktop sidecar bundle at 13.5 MB (now about 650 KB).

---

## The Courier (mail)

Your Gmail and Outlook inboxes, read-only, sorted into what needs you.

- **Cards you arrange.** At a glance (four numbers and what comes next), All mail with its search bar, Bills & payments, Subscriptions, Orders & deliveries, Security alerts and Accounts. **Edit layout** moves, resizes, hides and resets them, a right-click pins one to The Pulse, and each has its own settings, such as unread mail only or subscriptions that renew within 7 days. A card one row high shows a number and the lines that fit. Built-in rules sort the mail, and an AI provider picked in **Settings → The Courier** can sort what the rules are unsure about.
- **New mail** has a small dot. **Mark all as read** clears the dots and the counts on The Pulse and the taskbar, in Luna only.
- **All mail.** A search bar and a card with every cached email, newest first. Typing filters by sender, subject and preview. A search from another page brings the card back if you had hidden it.
- **Job applications** move through Applied, Interview, Offer and Rejected. One with no email for a week shows **Follow up** and reminds you once.
- **Bills** can be logged in The Vault, and remind you the day before they are due and on the day.
- **Subscriptions.** Services that renew by themselves, found in your mail, with the price, the period and what comes next first: the next renewal (worked out from the period when no mail names it), a trial about to end or a price change. One-off receipts are left out, and a cancelled subscription drops off. Open a row to log the renewal in The Vault, to remove it until a new email arrives, or to hide a wrong one for good. Luna remembers a subscription after its emails are gone, so a yearly one still shows, and drops it once its renewal is long past with no new email.
- **Accounts.** Connect several Gmail and Outlook accounts, and reconnect or disconnect each one. Outlook takes work, school and personal accounts, and needs a free Microsoft app ID, with the steps in the keys dialog. Luna says so when a school or company has to approve it first.
- **Background mail.** **Settings → The Courier → Auto fetch in the background** refreshes on an interval, even from the tray, and notifies you of new mail with the sender, the subject and the first lines. Off by default.

> [!NOTE]
> Luna only reads mail. It never sends, moves, marks or deletes any.

---

## The Vault (money)

Transactions, budgets, accounts and goals, filled in from your banks and your mail.

- **Overview.** Income, spending, net and savings rate for the period next to the period before, with cash flow, spending by category and savings charts.
- **Cards you arrange.** Every part of Money and the wishlist is a card: move it, resize it, hide it, set its own period, currency and parts, or pin it to The Pulse. A pinned card loads by itself and opens its tab of The Vault on click. The pinned Wishlist card shows the total, the targets reached and the biggest discounts.
- **Chart styles.** The icon at the top right of each chart switches its style: line, area, bars, stacked bars, dots, radial, lollipop, ridgeline or sparkline. Only styles that suit the data are offered, and each chart remembers its own. With a chart focused, the arrow keys, Home and End move through its points.
- **CSV amounts and dates.** Decimal commas, minus signs on either side and brackets for negatives are read as amounts. Dates like 03/04 are read in one order for the whole file, and the preview says which.
- **Transactions.** Add by hand, by CSV import, from mail or from a connected bank, with receipts and a link to a vault note. Deleting one asks first, and an imported one you delete does not come back on the next sync.
- **USD and CAD.** Each transaction has a currency, flipped from its badge. USD amounts are converted to CAD at the current rate, and an **All / USD / CAD** bar filters the page once you have a USD transaction.
- **Categories.** Monthly budgets with alerts at 80% and 100%, your own colours, and rules that sort by keyword. With a provider picked in **Settings → The Vault** (off by default), AI picks a category for imports your rules and history do not match; only transaction names and your category names are sent.
- **Recurring items, accounts and goals.** Recurring income and bills log themselves. Accounts hold balances, transfers and net worth. Savings goals can follow an account.
- **Credit cards.** Mark an account as a credit card with a payment due day to be reminded before it is due.
- **From your mail.** Card purchase alerts, order emails, Interac e-Transfers (sent as expenses, received as income), bank withdrawal alerts, PayPal payouts and bills. **Sync** scans the past year of Gmail and then fetches your connected banks.

### Bank connections (Plaid)

Connect your banks and their accounts, balances and transactions appear in The Vault, checked every 6 hours and whenever you press **Sync**.

1. Create an account at [dashboard.plaid.com](https://dashboard.plaid.com), ask for production access, and copy the client ID and the production secret from **Developers → Keys**.
2. Enter both in **Settings → Startup → Local API keys**, then restart Luna.
3. In The Vault, press **Connect a bank** at the bottom of the Accounts card and sign in to your bank in the browser window that opens. Up to a year of history follows within a few minutes.

> [!IMPORTANT]
> Plaid's free Trial plan allows 10 bank connections in total. Disconnecting one does not give it back.

- **Read-only.** Only Plaid's transactions product is requested, so nothing can move money. You sign in on Plaid's page; Luna never sees your bank password.
- **Access tokens** stay on this computer, encrypted for your Windows account, and never reach the app's pages. Bank connections need Windows for this.
- **No duplicates.** A purchase already logged by hand, from mail or from a CSV is linked to the bank's copy when the amount, currency and direction match and the dates are within 3 days.
- **Card payments and moves between your own accounts** become one transfer instead of an expense and an income.
- **Pending transactions** are left out until the bank posts them.
- **Expired sign-ins** show on the Accounts card with a button to sign in again.
- **Disconnecting** ends Plaid's access and keeps the accounts and transactions you have.

---

### Wishlist

The **Wishlist** tab in The Vault keeps things you want to buy, grouped by store with a total for each.

- **Add by link.** Paste a product link and Luna fills in the name, picture, store, currency, price, list price, discount and availability. It reads the product data that stores put in their pages (schema.org, Open Graph and product tags) and has its own reader for Amazon.
- **When a page cannot be read,** the link is kept and a form opens to type the details. Many large stores refuse automated reading, so expect this. What you type is never overwritten by a later check, except the price.
- **Price history.** Prices are tracked from the day you add an item, so lowest, highest and biggest discount are shown with "Since" and that date; they are not all-time values. Luna checks each price about once a day while it runs, one item at a time, and **Check all prices** does it at once. A check that fails never records a price, and neither does a price without a currency.
- **When a link opens another page,** an item with a typed or imported price or name stays as it is. The row shows the other address, and you can accept it if it is the same product.
- **Price alerts.** One notification when a price falls to your target or below every price seen so far (**Settings → Notifications → Wishlist prices**).
- **Budgets.** Give an item a budget category to see whether it fits what is left of that budget this month. CAD and USD prices only.
- **Bought.** Marking an item as bought can log it as a Vault expense. Delete has Undo.
- **Import a cart** (desktop app). Luna opens your cart page with the sign-in you made in [The Portal](#the-portal-web-apps), reads the items and shows them by store with totals. It never changes a cart and never buys anything. Amazon, Shopify and WooCommerce carts have their own readers; other stores get a general one that may find nothing.

> [!WARNING]
> Some stores, Amazon among them, forbid automated reading in their terms. Importing a cart is your choice.

The list is kept in the app's own storage on this computer (`luna-wishlist` in `localStorage`), not in The Vault's database. If that list is ever damaged, Luna starts a new one, says so and keeps a copy of the old data.

## The Ledger (trades)

A trade journal built from your Wealthsimple order emails.

- Every time you open The Ledger or The Courier it reads new fill, partial-fill, cancel, expiry and rejection emails (and CAD/USD conversions) from your connected Gmail, and rebuilds your stock and option trades with **average-cost** P/L in $ and %.
- An **All / USD / CAD** switch shows everything in US$ (CAD converted at the average rate of your conversion emails) or one currency; filters narrow by account (TFSA, non-registered, …), stocks or options, period and tag, and a search box matches words (name, ticker, account, notes, tags, grade, dates) and typed filters such as `grade>B`, `rules:yes`, `date:11/05/2026-12/09/2026`, `pl:>20%`, `held:>30`, `tag:`, `account:`, `ticker:`, `type:option` and `status:win` (the **?** beside it lists them).
- Stats (realized P/L, win rate, profit factor, average win and loss, best and worst, average hold), a cumulative P/L chart, P/L by ticker and a daily P/L calendar sit above **Closed**, **Open**, **Orders**, **Tags** and **FX** lists.
- Options left open past expiry close as expired at 0, partial fills are de-duplicated, a sale with no buy in your email history is flagged with **Add the missing buy**, and possible superficial losses and the estimated 1.5% FX fee are marked as estimates.
- Each trade has a journal: a plan (thesis, target, stop), a review (reflection, followed my rules, grade A–F) and tags, also addable when you add a trade by hand; the Tags list shows which habits make or lose money.
- A **Not taken** tab logs skipped signals and gut calls you did not trade, with their would-be P/L, kept out of your real numbers.
- **Cards you arrange.** Every part of the page is a card: move it, resize it, hide it, set its own period and currency, or pin it to The Pulse. A pinned card loads its trades by itself and opens The Ledger on click.
- The page shows results in R or dollars (**Settings → The Ledger**), drawdowns, rule adherence, trades after a loss, slippage and MAE/MFE, breakdowns by setup, hour, weekday and event day, fees and FX, open exposure by ticker and sector, and a buy-and-hold benchmark. The Journal insights card holds the analysis in nine tabs (Analysis, Results, Rules, Missed, After a loss, Adherence, Breakdown, Fees, Exposure). The chosen tab is remembered, and each tab can also be shown as a card of its own from **Edit layout**.
- The charts (cumulative, by ticker, by day, by month and the benchmark) each have a button to pick another style, such as bars, dots or a heat map.
- With an AI provider picked in **Settings → The Ledger** (off by default), each trade can get AI feedback saved to its journal, and **Analyze my journal** in the Analysis tab looks for patterns across your trades.
- Trades can be added, edited, hidden or imported from a Wealthsimple CSV.
- Unrealized P/L is not tracked (it needs live prices).
- Data stays on your machine in `trades.json`.
- New fills have a small dot in Closed, Open and Orders until you press **Mark all as read** (left of Sync). The read time is kept on this device.
- **Rules today** checks your option trades (never shares) against your limits in **Settings → The Ledger**: 2 trades a day, stop after 1 loss, 1% of your account at risk with a 20% stop, and no entries after 11:00 AM New York time by default. It reads fill emails, so it warns after a trade is filled, here and in the taskbar. The risk limit needs your account size.

---

## The Voyage (job hunt)

- One note per application in your vault (`career/jobs`, or `Jobs`, or the **Job notes folder** you pick), with status, contact, dates, who owes a reply, a log and prep.
- **Needs you** comes first: no answer for 7 days, a next step due, a reply you owe, a call coming up or one to write down.
- **Cards you arrange.** The chat, Needs you and Applications sit on the same grid as the home screen: move, resize, hide and set up each one. **Edit layout**, then **+**, adds Next interview, Applications per week, Call prep and Call notes. Every card but the chat can be pinned to the home screen. Asking about a posting, or starting a command, brings a hidden chat back.
- **The chat** at the top runs an [ai-job-application](https://github.com/joezhuo2/ai-job-application) folder through your own Claude Code, on your Claude plan (`server/ai/jobSkill.ts`). Ask, paste a posting, type a command with a keyword (`/search embedded`), or tell it something about you to save in your profile. **Score**, **Tailor resume** and **Apply** under the box type their command. Past chats and new chats work as in The Signal. Answers are short, and link to the cards of the postings they added or changed.
- **Search**, **Apply**, **Sync profile** and **Clear cache** are buttons in the header, each in a chat of its own. They use the browser only when **Claude may use the browser** (Settings → AI) is Ask or Always; on Never, **Apply** first asks in the chat: **Allow this time** opens the browser for that run only, **Not now** goes on without it. **Apply** tailors resumes and fills in the forms, then leaves them open: Luna is told never to submit one. One agent works on each form, all at the same time. Searching and filling in forms run on Haiku, and resumes, letters and answers on Opus; change either in **Settings → The Voyage**. Claude can change only your job data, and reads your vault to sync the profile.
- **Import resume** takes a .tex or .pdf. A .tex with the skill's `%%BEGIN` marks replaces the master at once; Claude rewrites anything else into that layout. The old master is kept in `me/backups`.
- **Job search settings** change your `preferences.md` and `companies.json`: lowest score, batch size, how long seen postings are remembered, LinkedIn search, cover letters, targets, deal-breakers, scoring points, form answers and company job boards.
- Tabs by state: Found, Prepared, Applied, Interviews, Offers, Rejected (with no reply), Skipped, and your Profile, with counts and search. They show your `tracker.csv` together with your notes. Each card opens the posting, finds its emails in The Courier, updates its state, and asks about it in the chat.
- The tracker and the notes stay in step: a posting you applied to gets a note, and the side that changed last wins. Without a job folder the page works from the notes alone.
- **Settings → The Voyage** picks the job folder (by default `Documents/ai-job-application`), the vault folders for your notes and your job data, and the model and effort for the chat, searching and applying.
- **Your job data can live in the vault.** Tracker, profile, preferences, companies and resumes are read from and written to the **Job data folder** in Settings; else the folder written in the job folder's `me.path`; else `career/jobs/me` in the vault; else `me/` in the job folder. Claude may change only that folder.
- Add, edit, open in The Archive, or delete with Undo (desktop app). Deleting one marks it as skipped in the tracker.
- **Import CSV** previews what it will add, never adds the same company and role twice, and keeps your own newer edits. Skipped rows stay out unless you ask for them.
- Job mails in The Courier update this page when you open it: a new company is added, a found or prepared posting becomes applied, and a status moves on, with one Undo for the lot. This uses rules, not an AI. Unsure mails are left out, a company you deleted is not added again, and Luna asks only when a mail could be about several roles.
- **Prep** writes call notes from the application, its mails and vault notes about the company, and saves them in the note.
- After a call, type or say what happened. The AI turns it into bullets, a next step and a date to check before saving; without an AI it is logged as written.
- Keys: `N` adds an application, `/` searches.

---

## The Signal (post studio)

- One note per post in your vault, in a **folder for each site** (Settings → The Signal): LinkedIn, X, reels, and a shared one for the routine, priorities, log and chats. With `career/linkedin`, `career/x`, `career/reels` and `career/signal` in the vault, Luna uses those; before that it uses the single older folder, `career/posts` or `Posts`. `src/modules/posts/folders.ts` picks them.
- **Your notes say how to write.** Before it writes, Claude reads `_guide.md` of the site and the notes it names, such as `_rules.md`, `_findings.md` and `_queue.md`, then your writing skills; where they disagree, your notes win. What it learns or you correct goes back into those notes in the same turn. Luna itself adds only the format of a card, the safety limits and the number check (`src/modules/posts/guide.ts`).
- **An AI for each task** (Settings → The Signal): the chat, drafts, lessons, Run today, Study, reel ideas and making a reel each have their own provider, model and effort. Run today, Study and reels need Claude Code. With Claude, all of them start on Opus with high effort.
- **X**, **LinkedIn** and **Instagram** at the top switches the whole page: drafts, queue, posted, comments, replies, results and what the AI writes for. A number shows posts due now. Instagram has its own cards and tabs, see [Instagram reels](#instagram-reels).
- **Cards you arrange.** The chat and the posts (or reels) sit on the same grid as the home screen, with one layout for all three platforms. **Edit layout**, then **+**, adds Replies waiting, Results, Results over time, Priorities, Lessons and Last run. Each can follow the platform picked on the page or keep its own, and can be pinned to the home screen. Views, likes or comments per week are drawn as bars, a line, dots and more. A running chat, Run today, sync or reel goes on while cards move or hide.
- The **Chat** card answers questions about your posts and writes with you. It reads your posts and numbers, drafts, comments, replies, rules, lessons, priorities and your last 7 days on GitHub. Ask it for posts, comments or responses and they land in the lists, linked under its answer; one press opens the card, also when it was dropped or posted. The chat itself holds only what is on no card, such as what to skip today and why, the look back and what failed to load. While it writes, card text is held back behind **Writing the cards…**, and anything that got no card shows at the end. It can also rewrite, queue or drop a draft. Every change has an Undo, and it never posts. With the Claude subscription on, it runs in your own Claude Code (`src/modules/posts/viaClaude.ts`, mode `chat` in `server/ai/claudeRun.ts`): it can read your vault, project folders and GitHub, and uses your writing skills. When **Claude may use the browser** allows it, ask about new comments or replies and it reads your X and LinkedIn notifications in Chrome. It goes on in one Claude session, so it remembers the chat, and it may change only the notes in the folders of The Signal.
- **Images in the chat.** Paste, drop or pick up to 10 per message. Thumbnails show above the box and in the chat; a click enlarges one, the arrow keys step through the rest. They are kept in `_chats/images` in the posts folder (`src/components/ChatImages.tsx`, `src/lib/ai/chatImages.ts`). The Voyage's chat has the same.
- **Ask about this** on any post, comment or reply attaches it to your next question. When you correct its writing, it offers a rule you can save for all later drafts.
- **A chat for each platform.** X, LinkedIn and Instagram have their own chat, history, draft text and Claude run, and all three can work at the same time. A dot on the platform switch shows where Claude works or waits for an answer.
- **What Claude did.** Above each answer one line sums up its thoughts, notes, tool calls and file changes; click it to see them, and click one to read all of it. The newest 300 are kept with the chat. The Voyage's chat has the same.
- Chats are saved in `_chats` in your posts folder (or in the app, if Observatory chats are set to that). Past chats can be searched, pinned, renamed and deleted. An answer goes on when you leave the page.
- **Project folders** (Settings → The Signal) lists folders outside the vault, WSL included, whose notes, results and source code Claude may read for facts and news. It gets the names of up to 400 files in each folder and opens them one by one. Files named like a secret, a password or `.env`, JSON and YAML files, and anything in `.git` stay closed, and nothing there can be changed.
- **Skills Claude follows** (Settings → The Signal) shows the version of the `linkedin-post-writer` and `video-machine` skills, and **Update skills** gets the newest from [joezhuo2/skills](https://github.com/joezhuo2/skills) through Claude Code, installing what is missing. A copy of your own in `~/.claude/skills` is left alone until you choose the one from GitHub; yours then moves to `~/.claude/skills-replaced` (`server/ai/skills.ts`).
- **Draft** (the sparkles button at the top) writes 5 drafts, or the number set in Settings → The Signal (1 to 10), from your last 7 days on GitHub, the idea you typed in the chat box, your lessons and your best and worst posts. The request and the links to the new cards go into the chat. With the Claude subscription on, Claude Code writes them: it follows your writing skills, reads your notes on posts, and looks up facts and numbers in the vault, the project folders and on GitHub. Its model and effort are under Settings → The Signal. A LinkedIn draft gets a short hook, one still image that works without the text, links only in the first comment, and a shape that differs from your last posts. Drafts with blanks are dropped, and numbers with no source are flagged.
- **Edit** changes the text, with a character count (280 on X, 3,000 on LinkedIn). **Queue** gives it a day and time. **Drop** keeps it under Dropped.
- A **draft card** holds everything needed to post: the text, the image or recording to make (or that there is none), the first comment with its own copy and edit buttons, the best time, and an answer to hold back for later. A **comment or answer card** shows who it is for, a link to their post or profile, what they wrote, why it is worth answering, every wording with the recommended one first, and any warning. Notes from before this show only what they have.
- **Send** copies the text and opens the X or LinkedIn composer, and **Mark as posted** then appears under the draft. Sync fills in the link later. Luna never posts for you.
- **Run today** (desktop app) runs in the Chat card, for the platform you are on; X and LinkedIn can run side by side. It first does the same as **Sync**, then Claude analyses your new posts and comments of that platform against your rules, updates **What I learned** in `_lessons.md`, and drafts from that. Each finding is one line in `_analysis.md` with the numbers it had, and is written again only when views or likes grow by half (at least 50 views or 5 likes) or new comments arrive. For this, Luna opens Chrome with the profile that has the Claude extension, waits until it answers, and starts your own Claude Code in the background, in your vault, with no terminal and no questions first. The chat shows each step, then the result with links to every draft it saved; responses and comments land under **Replies** and **Comments**. Ask a follow-up in the same chat and the same session goes on. It uses your Claude plan: API keys and gateways set in Windows are left out. It follows `_routine.md` in your posts folder, made on the first press: read your notes, look back at the last days, decide on posts and comments or skip, save drafts written with your writing skills, each with an image or demo video to make (`media`, shown on the draft), and write the day into `_log.md`. In Chrome it can only open and read pages, never click or type, and it can only change your posts folder and the notes `_routine.md` names.
- It needs Claude Code signed in with a Claude plan, the Claude in Chrome extension or Vela, and both sites signed in there. Both sites forbid automated reading in their terms.
- The **Last run**, **Priorities**, **Results** and **Lessons** tabs sit beside your posts. **Last run** shows the newest day of the log, and **Priorities** shows `_priorities.md`: your goal, pace, people and what is next.
- **Sync** (desktop app) opens your own X and LinkedIn pages out of sight, signed in through The Portal, and reads your posts with their numbers. Known posts are updated, a draft you posted becomes posted, and the rest are added, with one Undo. Reposts are left out. While it runs, the button widens and counts what it found. Both sites forbid automated reading in their terms, and a change to their pages can break it.
- The **Comments** tab lists what you wrote under other people's posts on X, and your comments on LinkedIn, with their numbers and a link. Sync adds to them; they are kept in `_comments.md` in your posts folder. Comments drafted in the chat wait at the top.
- The **Replies** tab lists who commented on your posts in the last 30 days and has no answer yet. Sync finds them: on X through a search for replies to you, on LinkedIn by opening the comments under your 10 newest posts. **Draft responses** writes one for each, or write your own. **Send** copies it and opens the comment. The copy icon only copies it. After either, **Mark as posted** and **Not posted yet** appear under the response. **No answer needed** takes one off the list. They are kept in `_replies.md`, and each response is its own note.
- **Study** (the graduation cap button at the top, desktop app) has Claude search the open platform in Chrome for posts or reels from the last 30 days that did far better than usual for their author, some close to your topics and some not. It saves up to 6 under the **Studied** tab (**Posts per study** in Settings → The Signal, 1 to 20), each with why it worked, what it means for what you post and one thing to try. It never likes, follows or posts.
- **Studied** is one note, `_studied.md`, for all three platforms. A post is recognised by its id, so it is never studied twice, also after you remove it. Claude marks each lesson as **Lasting** or **Trend**: a trend fades to **Older** 60 days after its post went up, or sooner when Claude sees it is over, and drafts stop using it. Drafts, the chat and Run today all read the list, and Run today adds a post it happened to learn from. Paste links in the tab to have your own picks studied.
- **Import rules** takes what you already learned about posting from vault notes, Claude sessions on this PC (desktop app), text files or pasted text. The AI you picked sums it up as short rules, and you tick the ones to keep. From sessions it only reads messages about posts. Without an AI it takes bullet lines as they are, and skips sessions. Chats that live online, such as Cowork's, are not on the PC: copy the ready question, ask it there and paste the answer.
- Rules live under **Rules** in `_lessons.md`. Change or remove them there; Luna never rewrites them.
- A reminder appears when a queued post is due.
- Add views, likes and comments after 2 days to see medians and your best and worst posts. Lessons in `_lessons.md` update themselves, at most once an hour.
- Key: `N` writes a post.

---

### Instagram reels

Desktop app only for films, files and numbers. Each reel is one note in `reels` inside the posts folder, and Luna never posts one for you.

- **Setup** asks for a **reels folder** and your **Instagram name** (also in Settings → The Signal). Every video in the folder becomes a card. A folder with a `reel.mp4` is one card, with `cover.jpg` as its cover and `opening-2.mp4`, `opening-3.mp4` and so on as its other openings.
- A **reel card** plays the video, shows its cover, and has a button that shows each file in Luna Files. It holds the hook, caption, pinned comment, message with the link, location, collaborators, AI label, alt text and best time, with copy buttons. What a reel does not need stays blank and hidden.
- **Openings.** Claude makes three first seconds for each reel. Pick the one to post on the card.
- **Run today** syncs, looks at what the numbers say, picks one idea or says to skip, and then films, cuts and finishes it with the [video-machine](https://github.com/joezhuo2/skills) skill. It never posts.
- **Draft reel ideas** writes ideas first: about half original, half copying a format that already works, one of yours or someone else's. Press **Make this reel** on one, or tell the chat which ones to make. Only those get rendered.
- **Let Claude film and render** (Settings → The Signal, off by default) is asked for the first time. Filming needs programs, so Claude may then run them and change files on your computer without asking. Pages are read in one Claude session and programs run in another, and the second works from your notes. It has no browser and may not push or publish.
- **Sync** also reads your public Instagram page without a sign-in: views, likes, comments, captions, location and who commented. If Instagram asks for a sign-in, it uses the one from The Portal. It matches a posted reel to its card by project, length and words, and makes a new card when it is not sure. It saves a small cover of each, so a reel with no video file still shows a picture; without one the card links to Instagram.
- **Posts and Reels** are separate tabs. Ordinary posts (pictures and carousels), told apart by their type, go under **Posts** and stay out of reel results and lessons.
- **Watch time, shares and saves** are not on the public page. Run today reads them from your insights in Chrome, or type them on the card.
- **Stars.** Each posted reel shows the new stars of its project on GitHub in the first day and week, next to the usual number a day before it. It is a hint, not proof.
- **Comments** marks who wrote the word for the link, with the message ready to copy, and drafts answers to the others.
- **Remix** writes 3 ideas that keep what worked and change one thing. **Reuse on X and LinkedIn** drafts one post for each. **Write what is missing** fills in blank parts of a card.
- **Study** and **Studied** work as on X and LinkedIn. After Claude has read the pages, Luna opens the video of each new reel in a hidden page, and Claude gets 14 frames of it, half of them from the first seconds, with the words that are said. Claude then fills in the card again in the same chat. Luna writes the words down on this computer, English only and up to 3 minutes, and Claude knows nothing about music. A reel that does not open keeps the lesson from its text. Drafts that copy a format take it from that list, and links from the earlier Inspiration tab moved there.
- **Released, no reel yet** lists your GitHub releases of the last 7 days without a reel, one press away from ideas.
- **Results** lists every reel with its numbers. **Lessons** (`_reel-lessons.md`) has what works, what fails and what to try next, updates itself at most once an hour, and also reads your vault notes on reels.
- The steps are in `_reel-routine.md`, with the folder for recordings. Change them there. `_reel-log.md` has one entry per run.

## The Atmosphere (weather)

Current conditions + 7-day forecast for any of ~840 Canadian locations (searchable city picker, or **Use my location** for the nearest one), the Air Quality Health Index from the nearest station with its 24 h peak, the UV index with advice, and how much daylight is left, over a Living Sky backdrop that follows the time of day and the weather (see [The Atmosphere](#the-atmosphere-weather)).

Its eight cards (Right now, Hourly forecast, Chance of precipitation, Extended forecast, Air quality, UV index, Sun & Moon, Wind details) can be moved, resized, hidden and set up with **Edit layout**. Taller Air quality, UV and Wind cards add a chart of the next hours.

The weather tab draws a Living Sky behind its panels (`src/components/layout/AtmosphereBackdrop.tsx`), and the weather card on Home wears a small CSS-only version of it while Section backdrops is on. The panels and sidebar switch to deep night glass so text stays readable over a bright sky.

- **The sky, always on.** The gradient follows the time of day for the chosen city: dawn and dusk run 45 minutes either side of that day's sunrise and sunset, with day between them and night outside. Phases cross-fade over four seconds. The sun glows high by day and low on the horizon at dawn and dusk; the moon is drawn in its current phase and illumination; stars twinkle at night and faintly at twilight. Without usable sunrise and sunset times, 6:30 and 19:30 are used.
- **Weather effects** (Settings → The Atmosphere, on by default). The current Environment Canada icon code sets cloud cover, rain, snow, sleet, fog and lightning (`skyWeather` in `src/lib/weather/atmosphereScene.ts`). Two tiled cloud bands drift across the sky, an overcast layer darkens it, and one canvas draws rain, snow and lightning at 30 fps. A strike flashes the sky, draws a bolt, and briefly lights up the clouds and the aurora.
- **Aurora** (on by default). Three ribbons of northern lights sway on their own and bend toward the cursor over a pine treeline. They sit behind the clouds and rain, at full strength at night and faint by day. As with the Archive light, the cursor never touches React state: one frame per move writes `--bend-x` on the field and CSS does the rest.
- **Background image.** By default a misty forest lake (`src/assets/atmosphere-backdrop.webp`), loaded once there is no image of your own, so a saved image never flashes the default first. Choose a PNG or JPEG (up to 25 MB) in Settings to replace it, or remove yours to go back to the default. Your image is checked, scaled down to 2560 px on its longest side, and stored in IndexedDB on this device (`src/lib/weather/atmosphereImage.ts`). The image is shown under frosted glass behind the page and the Home box; the sky becomes a light tint of the current phase over it, and the sun, moon, stars, aurora and weather draw on top.
- **Image blur** (0–100%, default 50%). How much the glass frosts the image, up to a 40 px blur. The store bakes a blurred 1600 px copy on a canvas whenever the image or the setting changes (the slider commits on release), and the page shows that copy as a plain image. There is no live CSS blur and no blend mode on the aurora: together with the aurora's large moving layers, they could make the desktop WebView drop the photo on high-DPI screens.

Both switches work together or apart; with both off you get the background image under the sky's tint for the time of day (the plain sky only if the image cannot load). The city picked on the page is shared with the Home box and the backdrop (`src/lib/weather/atmosphereStore.ts`, same `luna-weather-city` key as before). The picker searches every Environment Canada city page location by name or forecast region, and suggests the nine GTA-area cities before you type. No city is picked for you: until you choose one, the page and the Home box ask for it. **Update location on launch** (Settings → The Atmosphere, off by default) does the same once at the start of every launch, silently, and leaves the city alone if the position cannot be found. **Use my location**, at the top of the picker, opens a themed confirmation (centred, in the sky's colours) and then asks the system for a rough position (Windows Location on desktop, so location services must be on) and picks the nearest location within 100 km (`nearestCity` in `src/hooks/useWeather.ts`); the position is used once and never stored or sent. If access is off, the request times out, or you are outside Canada, the row says so and the city is left as it was. Every canvas pauses while the window is hidden, and performance mode or reduced motion shows a still frame with no lightning.

**Air, UV and daylight.** Under the hourly and 7-day forecasts, The Atmosphere has four cards: Air Quality, UV Index, Sun & Moon and Wind Details.

- **Air Quality** shows the Air Quality Health Index from the Environment Canada AQHI station nearest the city (`useAirQuality` in `src/hooks/useAirQuality.ts`): the latest hourly reading as a whole number (10+ above 10), its risk band in colour (1–3 low, 4–6 moderate, 7–10 high, above 10 very high) with the advice for the general public, a ten-step scale, the highest hour of the station's newest forecast in the next 24 hours, and which station it is, how far away and when it was measured. Stations are looked up in a box around the city's point with `latest=true`, and only one within 75 km counts, so a small or northern location says there is no station nearby rather than borrowing a far city's air. It refreshes every 20 minutes; the forecast is optional, so a station without one still shows its reading.
- **UV Index** shows the UV index from the forecast for the next daytime period (today, or tomorrow after dark, since night periods have none) with its band (0–2 low, 3–5 moderate, 6–7 high, 8–10 very high, 11+ extreme) and advice, the current hour's value when the hourly forecast has one, and the hour it peaks (`uvOutlook` in `src/lib/weather/airQuality.ts`).
- **Sun & Moon** gains a daylight bar under sunrise, sunset, day length and the moon: by day how much daylight is left and how far through the day it is, by night the time to sunrise and how far through the night (`daylightState` in `src/lib/weather/daylight.ts`), and how much longer or shorter today is than yesterday, worked out from the city's point with the sunrise equation (`dayLengthChangeSeconds`). Times on these cards use the device clock and update every minute.

**Weather nudges on Home.** Under the condition and city, the Home weather box adds one line when the hourly forecast calls for it (`weatherNudge` in `src/lib/weather/weatherNudge.ts`): rain, snow, freezing rain or thunderstorms starting in the next 12 hours ("Rain from 4 PM, take an umbrella", "Snow from 1 AM tomorrow, wear boots") or, when it is already falling, when it stops ("Rain until 6 PM"); a windchill (or temperature) of −20 °C or below in the next 24 hours ("−23 °C windchill tomorrow morning"); or 30 °C or above ("Up to 33 °C this afternoon, drink water"). A "Chance of …" hour counts only at 40% or more. Freezing rain and thunderstorms come first, then cold, then rain or snow, then heat; with nothing to say the line is left out. Times use the device clock and are worked out again whenever the box renders, so a start time turns into an end time once it begins.

---

## The Archive (Obsidian vault)

Browse, search, read and edit your Obsidian vault in-app — frontmatter, tags, wikilinks, GFM markdown, a **Connections** section under each note (the notes it links to, the notes that link back, and the notes sharing one of its tags or categories, each one click away), and a CodeMirror markdown editor that refuses to overwrite a note changed on disk since you opened it.

- The browser rail splits into an independently scrolling tag cloud and note list.
- It sits at the top of the sidebar's bottom group and has its own vault search.
- Its own amethyst theme: glass crystals lining the screen edges, glowing sparkles, and a cursor light the crystals reflect.

Luna reads your vault directly off disk, through one of two backends behind the same hooks (`src/hooks/useVault.ts`):

- **Web** — a Vite middleware plugin. `fast-glob` and `gray-matter` are Node-only and the vault is a local directory, so that work happens server-side and the browser bundle only ever sees JSON. The vault is set with `OBSIDIAN_VAULT_PATH`.
- **Desktop** — Rust commands in `src-tauri/src/vault.rs`, on a folder picked in the app. See [Desktop App → Vault](#the-vault-on-desktop).

Parsing, search ranking, tag handling, and quick-add formatting live in `src/lib/obsidian/vaultCore.ts` and are shared by both, so the two behave the same.

### Endpoints

| Method | Route | Purpose |
|--------|-------|---------|
| `GET` | `/api/obsidian/notes` | List notes (`?q=` search, `?tag=` filter, `?limit=`) |
| `GET` | `/api/obsidian/notes?path=<rel>` | Read one note, including its body |
| `POST` | `/api/obsidian/quick-add` | Append `{ text, notePath?, tags? }` to a note |
| `GET` | `/api/obsidian/raw?path=<rel>` | A note's whole file, frontmatter included, with its `mtime` (for the editor) |
| `PUT` | `/api/obsidian/note` | Replace a note with `{ path, content, expectedMtime }`; `409` if it changed on disk since `expectedMtime` (2 MB cap) |

The middleware is mounted on both the dev server and `vite preview`. It is **not** part of a static production build — a bare `dist/` deployment has no vault access.

### Behaviour

- **Search ranking** — title (exact > prefix > substring) beats tags beats path beats body; body hits return a snippet so the UI can show *why* a note matched.
- **Frontmatter** — `title`, `tags`, `date`, and `status` are modelled explicitly; every other key is surfaced as-is in the reader.
- **Wikilinks** — `[[Note]]`, `[[Note|alias]]` and `[[Note#Heading]]` resolve to in-app navigation (a heading link opens the note); unresolved links stay plain text rather than becoming dead anchors. Under each note, **Connections** lists **Links to** (its outgoing wikilinks) and **Linked from** (backlinks), both clickable, plus **Shares a category**: other notes with any of the note's tags or `categories`/`category` frontmatter values (wikilink values like `[[Books]]` included), most overlap first; the listing carries each note's lowercased link targets (`links`), extracted in `vaultCore.ts`.
- **Quick Add** — appends a `- **HH:MM** text` bullet under a `## YYYY-MM-DD` heading, creating the note (and any parent directories) when missing. Supplied tags are merged into the note's frontmatter; the existing YAML list style (inline or block) is preserved and no other key is reformatted.
- **Editing** — **Edit** in the reader opens the whole file, frontmatter included, in CodeMirror (`src/modules/archive/NoteEditor.tsx`, loaded only when first used). **Save** or Ctrl+S writes it back with the `mtime` it was opened at; if Obsidian saved the note in between, the save is refused and you choose **Discard mine, load theirs** or **Overwrite with mine**. Unsaved edits are kept as a draft through switching notes or tabs, closing Luna and restarting, until you save or discard them.
- **Caching** — parsed notes are cached per path and invalidated on `mtime` change.
- **Keyboard shortcuts** — **N** opens Quick Add to write a new note and **/** jumps to **Search the vault**. Both are ignored while you type in a field or a dialog is open, and can be rebound in Settings.

### Layout

The global search bar is an overlay, so the rail runs down to the bottom of the window. It is a fixed-height column split into two halves that scroll independently: the tag cloud on top, the filtered note list below, with the note count between them as a divider and the search field pinned above both. Each half is `flex-1 basis-0 min-h-0`, so a vault with many tags cannot crowd the list out of view, and a vault with few tags leaves the extra space to the list. Past 80 notes the list is virtualised (`@tanstack/react-virtual`): only the rows in view are mounted, so large vaults scroll smoothly; smaller lists keep their staggered entrance.

### Theme

The Archive has its own dark amethyst look. The panels, tags, note list, buttons, and sidebar turn violet, and `ObsidianBackdrop` (`src/components/layout/ObsidianBackdrop.tsx`) draws the scene behind them with CSS, SVG, and DOM only (no canvas, WebGL, or 3D library):

- **Crystals.** 53 glass crystals grow in from the four corners and edges, in five faceted shapes. Clusters sit every 12–16% along each edge, so the border reads as one continuous band of crystal, at resting opacities between 0.3 and 0.9. Each one is tilted to point into the screen and pushed out along its own axis until its flat base sits past the edge, so no root is ever on screen. The layout is seeded, so it is the same on every visit (`src/lib/weather/obsidianScene.ts`). The resting glass is painted with gradients only, with no `backdrop-filter`, and every third crystal holds still while the rest float.
- **Sparkles.** 80 four-point stars (10–22 px; 60, 44 and 32 on 1.25×, 1.75× and 2.5× displays, which paint each one at several times the pixels) twinkle at random across the background, and one (24–40 px) sits near the tip of each crystal, on top of the glass. Each star is a bright white core with two thin rays drawn as gradients (so they stay crisp at any size), and a soft violet glow that twinkles with it. In performance mode and with reduced motion the stars hold still at 80% instead of twinkling.
- **Still while scrolling.** While anything on the page scrolls, the floating crystals, twinkles, haze and aura pause where they are and pick up again 180 ms after the scroll stops, so the scroll gets the frames.
- **Cursor light.** A soft violet aura follows the pointer and breathes between 0.5 and 0.8 opacity. It fades out when the pointer leaves the window.
- **Reflections.** A crystal near the pointer lights up: a brighter rim, a halo, and a second glass layer with a stronger `backdrop-filter` (brightness, saturation, contrast) that carries a glint positioned where the pointer is. The light is worked out in the crystal's own rotated frame, so tilted crystals light along their length.

The pointer never touches React state. One `pointermove` listener schedules at most one animation frame. That frame reads every crystal's position first, then writes `--obsidian-mx`/`--obsidian-my` on the backdrop and `--lit`/`--lx`/`--ly` on each crystal it lights, skipping crystals that stay dark. The CSS turns those properties into `transform` and `opacity`, which the compositor handles. The floating, twinkling, growing, and breathing animations use only transforms and opacity. Only a lit crystal has a live blur: its reflection layer, halo and bright rim are `visibility: hidden` while it is dark, so those filters only run near the pointer. A blur on every crystal would be recomputed every frame, because the drifting haze and floating crystals behind it never stop moving. With reduced motion on, the animations stop and the cursor light still works.

### Safety

On the web, every filesystem access goes through `resolveVaultPath`, which rejects absolute paths, drive letters, and any traversal escaping the vault root. On desktop, `vault.rs` does the same and also refuses `..`, NTFS stream names, and symlinks or junctions that lead out of the vault. Request bodies are capped at 64 KB, capture text at 10,000 characters, and tags at 12 per request / 60 characters each, validated against the Obsidian tag charset.

### The vault on desktop

The desktop app reads your Obsidian vault natively; it does not use `OBSIDIAN_VAULT_PATH` or the sidecar's `/api/obsidian` routes. On first launch, The Archive shows **Choose vault folder**, which opens the system folder picker. The choice is saved as `vaultPath` in `settings.json`; change it later with **Change folder** in Settings.

- **Live updates.** A file watcher (`notify`, debounced 250 ms) emits `vault://changed` whenever a note is added, edited, renamed, or deleted. The one vault listing refetches, plus the open note if it was among the changed files. Edits made in Obsidian show up without a refresh. Only changed notes are re-read.
- **One listing, searched in memory.** Every vault view (The Archive, Home, the command palette, Quick Add, The Orbit) reads the same cached listing. Search and tag filters run over an index built once per listing (plain-text bodies, lowercased fields, counted tags), so typing never walks the vault.
- **Scoped access.** The webview has no fs, shell, or dialog plugin permissions (the Nebula's shell runs through its own commands, not the shell plugin; Luna Terminal is a separate program). It reaches the vault only through six commands (`get_vault_status`, `pick_vault`, `list_vault`, `read_vault_file`, `write_vault_file`, `watch_vault`), and `src-tauri/capabilities/default.json` allowlists every app command by name. Each path must be a `.md` file inside the picked folder, outside `.obsidian`, `.trash`, `.git`, and `node_modules`.
- **Safe writes.** Quick Add and the note editor write to a temp file and swap it in. Both send the `mtime` they read: if Obsidian saves the note in between, Quick Add redoes the append on top of that edit, and the editor asks whether to keep your version or theirs, instead of overwriting it.
- **When things go wrong.** A saved folder that is gone at startup (renamed, or on an unplugged drive) or unreadable shows a card with **Choose vault folder** and **Retry**; the watcher restarts once the folder is back. A note deleted while open shows **This note is gone** with **Close note**.

Code that behaves differently on desktop goes through `src/lib/native/platform.ts` (`isDesktop()`, `apiUrl()`, `openExternal()`), so the web bundle never imports Tauri.

---

## The Observatory (study)

Study topics stored as Obsidian vault markdown: one folder per topic with a `_course.md`, subtopic notes and a `progress.md`. A topic is any set of related files and notes; mark it as a course to add a term, exams, assessments and the **Grades** tab.

- Each topic is a card to move, resize, hide or pin to the home screen. It shows its subtopics, how many questions wait for review and the next exam; larger cards list all exams and more subtopics.
- Create, edit, archive and rename topics, or import a University of Waterloo course outline to fill in the learning outcomes, the weekly plan as subtopics, and the assessments with exam weights.
- Review questions with FSRS spaced repetition in short, priority-ordered observations, and track grades with a calculator per course.
- Drop PDFs to file them automatically (PowerPoint, Word and HTML files are saved as PDFs first: slides and documents need PowerPoint, Word or LibreOffice, web pages use Edge or Chrome), then **Process all** to pull questions from textbooks, question sheets and slides (with on-device OCR) into Review.
- With an AI provider set, optional **Ask** chats answer questions from every topic (a button on the home), one topic (its **AI** tab) or the open PDF. The AI first searches the text of every page, then gets only the few pages it picks, and each answer links to its pages.
- **AI tab.** Past chats are on the left (search, pin, rename, delete with Undo), the chat is in the middle, and tokens used, how full the context window is and the files are on the right. Tick files to limit a chat to them. Highlight something in the chat to ask about it in the side chat below the files. Each chat has its own provider, model and effort, and the dividers resize every part.
- Answers can show LaTeX, tables, code, mermaid diagrams and pages from your PDFs.
- **Topic map.** While it answers, the AI keeps `_map.md` in the topic's folder, a short overview of each file it has read, so later chats know where to look. On by default, with a switch in Settings. Your own sections in that note are kept.
- Chats are saved in your vault (`chats/` in the topic's folder, `_chats/` for every topic) when one is connected, else in app storage (about 2.5 MB; the oldest go first). **Settings → The Observatory → Save AI chats in** changes it for new chats.
- Search file names, titles and optionally PDF text across every topic or within one, open a topic folder in File Explorer, and show any file in its folder, from the list or from the open PDF.
- **Reader chats are kept.** Your last AI chats reopen with their PDF, 5 across every topic by default (**Settings → The Observatory → Saved AI chats**). The chat you used last is shown first, and an answer you left midway is kept as far as it got. Closing a chat deletes it.
- **AI marks.** In a reader chat the AI can point at things on the page with highlights, boxes, circles, underlines and pins. Hover one for its note, drag it to move it, drag an edge or corner to resize it, delete it, or hide them all from the toolbar.
- **Ask about part of an answer.** Highlight some of an AI answer and start typing to ask about just that text.
- **Question pool.** Edit, accept or reject each question, or use **Accept all**, **Accept selected**, **Reject selected** and **Reject all** (with Undo). Questions an AI wrote keep their "AI, unverified" mark after you accept them.
- **Back** (Backspace) returns to the place you left in the list, and **Forward** (right arrow) reopens what you went back from. Leaving The Observatory for another page and coming back reopens the same course, tab or PDF at the same scroll position, until the app closes.
- The reader opens and closes full screen with a short animation.
- **Rotate left** in the reader toolbar turns every page 90° counterclockwise per click; AI marks and region captures turn with the pages. The rotation resets when the PDF is closed.
- Its own indigo backdrop, a **Settings** section, **N** for a new topic and **R** to review.
- Phases 1 to 3 of 5: integrations and Claude features are still to come.

---

## The Nebula (coding agent)

A coding agent for your project folders (desktop).

- Three model tiers: Low (OmniRoute), Medium (NVIDIA NIM Kimi K3 → DeepSeek V4 Flash → Nemotron 3 → OmniRoute), and High (Claude Code).
- Also: Claude-style effort levels and Auto/Manual/Plan modes, your Claude skills and MCP servers, chat history per project, a context-window meter, per-model token counts, a **Save to vault** button that writes the chat to your Obsidian vault, **project instructions** (free text per project from the project menu, sent to the agent at the start of each chat, kept in localStorage as `luna-nebula-project-instructions`, separate from the folder's own CLAUDE.md/AGENTS.md), **saved prompts** per project (the book button beside the composer inserts one, saves the current input, and edits or deletes them; kept in localStorage as `luna-nebula-saved-prompts`), **Ask my data** (the database button beside the composer attaches a read-only snapshot of your open tasks, the next 14 days of calendar, the last 60 days of transactions and up to five matching vault notes to each question, while it is on), a **Changes** pane after each run to review, revert and commit what the agent changed, and a swirling three-colour nebula.
- Keyboard shortcuts: **N** new chat, **P** new project, **E** cycle effort, **M** cycle mode (rebindable in Settings).

The Nebula is a coding agent tab in the desktop app. It works inside project folders you choose, keeps a history of chats for each project, and runs on three model tiers.

### Setup

1. Install **Node.js 22 or newer**. For the High tier, also install **Claude Code** and sign in: run `claude`, then `/login`.
2. Open **The Nebula** and click **Install DeepSeek Harness**. This installs the pinned `@deepseek-ai/dsh` into `%APPDATA%\com.luna.desktop\dsh` once.
3. In **Settings → The Nebula**, paste your **NVIDIA NIM** API key (used by Medium). For Low, make sure OmniRoute is running on `localhost:20128`, and add an **OmniRoute** key only if your OmniRoute needs one.
4. Click **New project**, open or create a folder, and start chatting.

### Tiers

| Tier | Engine | Models |
|------|--------|--------|
| Low | DeepSeek Harness | OmniRoute `auto/coding` |
| Medium | DeepSeek Harness | First available of NIM Kimi K3 → DeepSeek V4 Flash → Nemotron 3 Ultra → OmniRoute `auto/coding` |
| High | Claude Code | The model set in Settings (default `opus`), always on your Anthropic account |

Model ids and endpoints can be edited in Settings. Effort (low to max) and mode (**Auto**, **Manual**, **Plan**) are set per chat in the toolbar. Tier and effort cannot be changed while the agent is working.

The toolbar's **Context** chip shows how full the current model's context window is after its latest step (amber from 70%, red from 90%); hover it for the exact count. Claude Code reports the window size; for DeepSeek Harness models that do not, it shows the token count alone.

The download button between the token chip and the look button saves the open chat to your Obsidian vault as `Nebula/<project>/<chat title> (<id>).md` (`src/lib/harness/chatExport.ts`): frontmatter (`type: nebula-chat`, chat id, project, created and saved dates), then each turn under its speaker with the time, thinking folded into a collapsed callout, tool calls and approvals on one line each, and notices as callouts. Saving again replaces that note with the longer chat. Hover it for the note's path, in the Nebula colours like the rest of the toolbar's hints; it is greyed out until the chat has a message.

**Changes.** After each run in a project folder that is a git repository, a **Changes** pane opens above the chat with every changed file (A added, M modified, D deleted, R renamed, with +/− line counts) and the selected file's diff. **Accept** (✓) marks a file to keep and include in the commit; **Revert** (↶, click twice) puts it back as it is in the last commit, or deletes it if it is new. The commit message is written for you (the chat's title, then a line per file) and can be edited; **Commit** commits only the accepted files, or **Commit all** when none are accepted, leaving any other change in the folder alone. Refresh, collapse, or hide the pane until the next run from its header. Git runs on your computer in the project folder (`src-tauri/src/harness/git.rs`, `src/lib/harness/diffReview.ts`).

### How it works

- **Low and Medium** talk to one `dsh --profile acp` process per project folder over the Agent Client Protocol (`src/lib/harness/acpClient.ts`). Model and effort are set on every turn, and if a model fails before answering, the turn moves on to the next one.
- **High** drives `claude -p` in stream-json mode (`src/lib/harness/claudeStream.ts`). In Manual mode, approval requests arrive as `can_use_tool` control requests and appear as Allow / Deny cards. Chrome requests show a card in every mode while the browser setting is Ask.
- **Skills and MCP servers** are read from `~/.claude/skills`, enabled Claude Code plugins, Claude Desktop, and `~/.claude.json` (`src-tauri/src/harness/discovery.rs`). You can turn individual servers off in Settings.
- **Storage.** Everything is under the app config folder:
  - `harness/state.json`: projects, the chat index, and all-time token totals.
  - `harness/chats/<id>.json`: one transcript per chat, with its token counts and last context reading.
  - `harness/logs/`: engine stderr.

### Safety

- API keys and MCP server environment values never reach the webview. Keys are write-only in Settings.
- Claude Code is launched:
  - without any `ANTHROPIC_*` or `CLAUDE*` variables inherited from Luna;
  - with an override that points it back at api.anthropic.com;
  - with arguments built only from validated enums, ids, and paths;
  - with a rule that refuses edits of Luna's own `.env.local`. A script it runs could still write that file.

  `bypassPermissions` is never used.
- Every agent process joins a kill-on-close Windows Job Object. Closing Luna or reloading the page ends the agents and everything they started.
- In Auto mode the agent runs tools inside the project folder without asking. Use Manual to approve each action, or Plan to explore without making changes.

---

## The Portal (web apps)

Discord, Instagram, and any other https web app as signed-in pages inside Luna: its own app navbar, per-app sessions, unread badges (hidden while a Pomodoro focus phase is running), and a warm black hole behind glass (desktop; the web build opens apps in new tabs).

The orbit icon above Terminal opens **The Portal**, where web apps such as Discord and Instagram run as real pages that you sign in to once. See [ADR 0002](docs/adr/0002-portal-child-webviews.md) for how it works.

- **Connect an app** with **+** in the Portal's navbar: pick a preset (Discord, Instagram, LinkedIn, Spotify, X, Reddit, Gmail, Outlook) or add any `https://` site by name and address. Two presets carry WebView2 limits: Google blocks sign-in from embedded webviews, so Gmail may send you to a real browser for the password step, and Spotify's web player needs Widevine DRM that WebView2 does not ship, so it browses but does not play.
- **Use it like a browser tab.** Click a pill to switch apps (the pages cross-fade). **Back**, **Forward**, **Reload**, and **Open in browser** act on the app on screen. Links to other sites open in your default browser.
- **Organise.** Drag pills to reorder them. Right-click a pill to reload it, return to its home page, open it in the browser, toggle **Keep loaded in background**, **Keep live in background** or **Notify on new messages**, **Sign out…**, or **Remove…**.
- **Sessions.** Each app keeps its cookies and storage in its own folder, `%APPDATA%\com.luna.desktop\portal\<app id>\`, so you stay signed in across restarts and apps never share a login. **Sign out** clears that app's cookies and storage; **Remove** deletes its folder too.
- **Loading.** While an app's page loads (first open, **Reload**, **Back to home page**, **Sign out**), the frame shows a skeleton of a web app in the theme's colours with "Loading <app>…". The page appears, fading in, once it has finished loading, or after 20 seconds if it never reports that.
- **Always on.** Apps load the first time you open The Portal after launching Luna, then keep running while you use other tabs. Unread counts from their page titles show on each pill and on the sidebar's Portal icon.
- **Background cost.** An app you are not looking at is throttled — its timers and animations are slowed, but it is not suspended, so its connection stays open and messages still arrive. After 30 seconds off screen it also drops its render caches, and picks them back up when you return to it. Hiding Luna to the tray does both at once, for every app and for Luna's own interface. If an app needs full speed while hidden, for a voice call or a live notification stream, right-click its pill and turn on **Keep live in background**; that costs CPU for as long as it is on, so it is off by default. Toggling it rebuilds that app's page, which does not sign you out.
- **Keep loaded in background** (on by default). Turn it off for an app you only check now and then, and its page is closed once it has been off screen for the **Portal unload delay** (**Settings → Performance**, 60 seconds by default, 0 closes it as soon as you switch away). That frees the app's whole WebView2 process. Reopening it loads it again, still signed in, but anything that lived only in the page is gone: unsent drafts, scroll position, open threads. Its unread badge disappears while it is closed, because a closed page reports no title. Menus and dialogs opened over the Portal never start the countdown, and turning the setting off for an app that is already in the background starts it at once. **Keep live** is greyed out while **Keep loaded** is off.
- **Look.** A warm black hole (cream photon ring, peach and dusty-rose disk) sits blurred behind the page, and the app sits in a glass bezel with a soft peach glow. The navbar, sidebar, dialogs and the Home box take the same cream, peach and rose palette. There is no theme setting.
- **Keyboard shortcuts (desktop, can be changed under Settings → In-app shortcuts).** While a Portal app is on screen: **Ctrl+Tab** cycles to the next app, **Ctrl+Shift+Tab** cycles to the previous one, **Ctrl+W** opens the Remove confirmation, and **Ctrl+R** reloads the active app. They also work while you are typing inside an app page (Windows): the app's webview catches them before the page does. In Luna's own UI they are disabled while a dialog is open or the focus is inside a text field. `Ctrl+R` prevents Tauri's default full-page reload, which would otherwise drop you to the Home tab.
- **Web build.** Browsers refuse to embed these sites in another page, so there the Portal keeps your app list and opens each app in a new tab.
- The app pages draw above Luna's own UI, so menus and dialogs (such as the pill right-click menu or the Quick Add dialog) hide the app while they are open. A still picture of the page stays in its place behind them. The pages get no access to Luna commands. The view talks to Rust through the `portal_*` commands in `src/lib/native/portalNative.ts`.

---

## The Arcade (daily games)

Daily games (Wordle, Connections, Contexto, Krillion, or any https address) as pages inside Luna.

- Clicking a game's **Share** button saves the day's result; each game shows its streak, today's and yesterday's score, the 7-day average against the week before, and the last 7 days; a game you leave is closed after the **Portal unload delay** to free memory, and reloads when you go back (desktop; the web build opens games in new tabs, and **Log clipboard** saves a copied result).

---

## Terminal

**Luna Terminal** is a small native program (Windows only) with tabs, split panes and suggestions. The taskbar's terminal icon, Start, `Win+`` and **Open a terminal here** in Luna Files all open it. It does not replace the Windows default terminal.

- **Shells.** PowerShell (7 if installed), Command Prompt, Git Bash and WSL. The arrow beside the tabs lists the ones on this PC, opens a new window, or a window as administrator. Settings picks the shell it starts with.
- **Suggestions while typing.** Commands, subcommands, flags, folders and files, and lines from your own history. `Ctrl+Space` asks for them. History is read from the shell's own file on this PC and goes nowhere.
- **Highlighting.** The line you type is coloured as you write it, and links in the output open with `Ctrl`+click.
- **Commands are marked.** Jump between them with `Ctrl+Up` and `Ctrl+Down`, see which one failed, and copy the last output from the right-click menu.
- **Tabs and splits.** Drag tabs to reorder them. Split right or down, drag the divider, and move between panes with `Alt`+arrows.
- **Find**, larger and smaller text, copy when selecting, and dark, light or the Windows colours.
- **Safe paste.** Command Prompt runs each line as soon as it is pasted, so Luna asks before pasting several. Closing a tab or window that is still running something asks too.
- **Updates keep it open.** Installing a new Luna leaves open terminals running; new windows use the new version.

| Key | Does |
|---|---|
| `Ctrl+Shift+T`, `Ctrl+Shift+N` | New tab, new window |
| `Ctrl+Shift+W` | Close the pane, or the tab when it is the only one |
| `Ctrl+Tab`, `Ctrl+1` to `Ctrl+9` | Switch tabs |
| `Alt+Shift++`, `Alt+Shift+-` | Split right, split down |
| `Ctrl+Shift+F` | Find |
| `Ctrl+C`, `Ctrl+V` | Copy when text is selected (otherwise stop the command), paste |
| `Ctrl++`, `Ctrl+-`, `Ctrl+0` | Text size |
| `Shift+PageUp`, `Shift+Home` | Scroll the output |

**Limits**

- Tabs do not come back after you close the window.
- Windows blocks dropping files on an administrator window.
- WSL with zsh shows no command marks.
- Screen readers cannot read the output yet.

---

## Settings

Dedicated sidebar page for every preference: hotkeys, launch at login, notifications, vault folder, Nebula keys, models and look, and downloading or building an installer.

- A search box (Ctrl+F) hides sections that don't match and unfolds the ones that do.
- **Appearance** holds the theme and the look: colour theme, accent colour, chart and status colours, a font and a code font, card corners, glass strength (blur and transparency together, more solid as the blur goes away), spacing, text size and animation speed (Off is the same switch as in Performance). **Look of** picks the whole app or one section, which follows the app until you change something there; the icon next to a value goes back. A preview shows the choice first. A dark accent is lightened until it reads well, and small text never shrinks. Every chart, suggested colour and status uses the theme; colours you already saved on a category, habit or topic stay. Page art and the mood scale keep their own colours. **Taskbar, Luna Files and Luna Terminal** have their own accent, status colours and font at the end of the section.
- **Buttons.** The main action of a page or card shows its name. Every other button outside dialogs is an icon with a tooltip that names it; the icon moves when you press it, spins while it works and turns into a checkmark when there is a result. Dialog buttons, choices, permission questions and anything that cannot be undone, such as resetting all shortcuts, keep their words.
- **Header buttons.** The more menu (three dots) in the headers of The Engine, The Horizon and The Archive picks which buttons show. A hidden button moves into that menu, so nothing is lost. The Engine's Categories and Sort & Filter always stay in place.
- **Data** exports all settings and layouts to one JSON file and imports it again. Import lists what will change, replaces the current settings, reloads Luna and keeps a copy for **Undo last import**; a broken file changes nothing. The file holds only settings on a fixed list, never API keys, tokens, sign-ins, mail, chats, journal drafts or the wishlist; a setting with a password or key in it (also in a web address) is left out and named, and import never touches it. It also leaves out the taskbar, Luna Files, the converter, global hotkeys, and your own background images. The focus timer brings only its lengths, and a session in progress keeps its own until it ends.
- **In-app shortcuts** lists every shortcut of the main window by page, plus, on the web, **Open search bar** under General (Ctrl+K by default; on desktop the one search shortcut is under **Keyboard shortcuts**); click one to record a new key (Esc cancels), with a warning if another action on that page or a general one already uses it. Keys of the global hotkeys, editing keys such as Ctrl+C, and Enter, Space or Tab alone are refused, and a global hotkey cannot take a key an in-app shortcut uses. There is a Reset per row and a **Reset all**.
- Shortcuts are single keys and are ignored while you type or a dialog is open; rebinds are saved in localStorage (`luna-keymap`).
- Click a section's header to fold it away (remembered on this device); switches and sliders glide instead of snapping.
- **Claude subscription** (Settings → AI, off by default) runs every AI feature set to Claude through your own Claude Code, on your plan and instead of the API key (`server/ai/claudeCode.ts`). **Sign in** runs `claude auth login` in Luna Terminal. At most two requests run at once (chats that may use the browser do not count), with no tools except the browser when you allow it, and no settings, history or file mentions. An area's own API key still wins.
- **Claude may use the browser** (Settings → AI: Never, Ask or Always; Never by default) covers every chat that runs on Claude Code: The Nebula on High, The Signal's chat, The Voyage, asking in The Observatory, and the log or ask box (`server/ai/browser.ts`, `src/lib/ai/claudeBrowser.ts`).
  - **Browser for Claude** picks Chrome (the default) or [Vela](https://github.com/joezhuo2/vela), for every chat above and for The Signal's Run today and reels (`server/ai/vela.ts`). **Vela program** is the path of `vela.exe`; empty, Luna uses the Vela that Claude Code knows. Luna starts Vela when a run needs it. Vela has its own sign-ins and asks in its own window before it sends, deletes or uploads, also when Luna's setting is Always. A tab closes 2 minutes after the run unless Claude handed it over to you, as it does with a filled form. When Vela is missing, the run goes on without a browser and says so.
  - **Never** loads no browser tools. **Ask** shows Allow and Deny in the chat the first time Claude wants to read a page, and again before each click, entry or upload. **Always** does not ask. Allowing a click does not allow reading. The question names the site the tab is on, or says it is not known, and a browser tool Luna does not know is refused in every mode.
  - On **Never**, applying in The Voyage, or asking The Signal's chat about notifications or new comments, shows **Allow this time** and **Not now**. A yes counts for reading in that run only; clicks and entries still ask, and the setting stays as it is.
  - A request nobody answers is refused: after 5 minutes, or when you stop the answer (in The Nebula it waits until you answer or stop).
  - With Chrome, once it is allowed, Luna opens it when it is not running, and says in the chat what to do when Chrome or the Claude extension is missing or signed out. It needs the Claude in Chrome extension, signed in to the same account as Claude Code.
  - The Signal's Run today and reel runs use the browser whatever rule you pick here, for reading only. Other providers never get the browser.
- **Codex and Gemini plans** (Settings → AI) work the same way. Codex runs through your own Codex on your ChatGPT plan, and Gemini through Google's Antigravity CLI on your Google plan, since the older Gemini CLI no longer takes personal plans (`server/ai/planCli.ts`). Both run without tools. Gemini reads text only.
- **Several accounts.** Claude and Codex can each hold up to 8 accounts, each with its own sign-in folder in `~/.luna/accounts`. The first in the list is used. **Try the next account at a limit** (on by default) moves to the next one of the same plan when it reaches its limit, and says which one answered. Luna never moves to another provider by itself. Antigravity keeps one account per computer (`server/ai/accounts.ts`).
- **An AI per feature.** Settings → The assistant sets one AI for everything, and Log anything, the evening draft, The Voyage, The Signal and Downloads can each use another. The Courier, The Vault, The Ledger and The Observatory pick theirs in their own sections.
- **Diagnostics** copies recent errors (unhandled rejections, uncaught errors, failed Supabase saves) with the app version for a bug report; on desktop they are also logged to `diagnostics.log`.
- The page sits on a rose-and-indigo black hole tearing a star apart, with dark rose glass panels, pink highlights in place of the green accent (menus and switches too), a rose sidebar and Crystal logo, and a matching search bar.

The gear at the bottom of the sidebar opens **Settings**, which holds every desktop preference: all three global hotkeys, **Launch at login**, the vault folder, and **Install & update**. Each section's header folds it open and closed with a short height animation; which sections are folded is saved in `localStorage` (`luna-settings-collapsed`). Switches, sliders and the fold animation are marked `data-smooth` and keep their short transitions in performance mode, which otherwise makes transitions instant. The palette's **Open Settings** row goes there too. Click the Luna mark at the top of the sidebar to return to **The Pulse** (home) from any page.

### Packages

**Settings → Packages** installs or uninstalls each section (The Orbit, The Engine, The Horizon, The Vault, The Ledger, The Atmosphere, The Archive, The Nebula, The Portal, The Arcade, Terminal).

- An uninstalled section leaves the sidebar, the phone bar, Home, the search bar and Settings, and its background work (notifications, auto-export, vault live updates, Quick Add) stops; its data is kept, so installing it again brings everything back.
- The Pulse and Settings are built in; the choice is saved per device.
- Each section lives in `src/modules/<id>/` with a `manifest.ts`.

### Install & update

The last panel in Settings keeps Luna current without leaving the app.

- **Update notice.** On every launch the desktop app runs the same check in the background. When a newer release exists, a toast offers **Update now**, which installs it as below; nothing shows when you are up to date or offline.

- **Check for updates.** Asks the newest GitHub release for its `latest.json`. When it is newer than the running build, **Update to vX** downloads the installer, checks its signature against the updater public key, closes Luna (stopping the sidecar, shells and agents first) and runs the installer in passive mode, which opens the app again when it finishes. An installer that fails the signature check is never run. Pre-releases are not offered here; download one below instead.

- **Reinstall vX.** Downloads the version you already have again, checks its signature the same way, and installs it over itself. It puts back program files that are missing or damaged; your settings and data stay.

- **Download an installer.** The panel lists every published release of `joezhuo2/luna` and pre-selects the newest stable one that has a Windows installer attached. **Download** saves it to your Downloads folder with a progress bar, then offers **Show in folder**. Run the installer yourself when you are ready; Luna never installs over itself.
- **Choose a different version.** The dropdown holds every release, each labelled where it matters — `installed`, `newer`, `pre-release`, or `no installer`. Pick an older version to roll back, or a pre-release to try one early. A release with no Windows asset can be selected but not downloaded; build it from source instead.
- **Build the latest from source.** Runs `npm run build:desktop` in a Luna checkout and streams the build log into the panel, with **Stop** to end the whole process tree. It needs Node.js and the Rust toolchain, and takes several minutes. The packaged app ships no source, so **Choose folder** points it at a checkout; the path is saved as `installerSourceDir` in `settings.json` and is rejected if the folder has no `build:desktop` script. Under `dev:desktop` the checkout the binary was compiled in is used automatically.
- **Why it runs in Rust.** `api.github.com` is deliberately absent from the webview's `connect-src`, the webview cannot write to Downloads, and a build has to spawn a process. `installer_reveal` only opens files under the Downloads folder or the checkout's `target` directory, so it cannot be used to browse the disk.

---

## Log or ask

One box for both. On desktop `Alt+Shift+C` opens it over any app; the search bar (**Log anything**, **Ask your life**) opens it inside Luna, on the web too.

- **Log**: type or say "gym, bench 115 3x6, tired, follow up with Wafer Monday" and press Enter. Luna files it as habits, a mood, tasks with their day and time, a line in a job application's log, or a note in today's daily note, shows what it saved, and **Undo** takes all of it back. If a part is unclear it asks one question and saves the rest. `focus 25` starts a focus session.
- **Ask**: one question across notes, daily notes, trades, mail, calendar, tasks and GitHub. The answer lists its sources; click one to open it. It says so when a source could not be read. Follow-up questions work for 10 minutes. Start with `?` to ask without switching.
- **Talking** is written out on this computer. The speech model (about 80 MB) downloads the first time and leaves memory after 90 seconds.
- **Settings → The assistant** picks the AI. Without one, Log uses simple rules and Ask is off.
- Text you have not sent is kept when the box closes, and stays when saving fails.

---

## Desktop app

Native Tauri window with its own terminal, tray, always-on global hotkeys, and launch-at-login — the web build is unaffected.

### Global hotkeys

Six combos work from any app:

- `Alt+Space` shows Luna; press it again while the app is in front to hide it, including while you are typing in a Portal app. It does not touch the search bar. Saved as `globalShortcut`.
- `Alt+Shift+Space` shows Luna and opens the search bar over the current page. Saved as `paletteShortcut`.
- `Alt+Shift+H` shows Luna if it is hidden and opens the Home page; if the window is already open it just switches to Home, from any tab. Saved as `homeShortcut`.
- `Alt+Shift+D` turns Do Not Disturb on or off without showing Luna. A toast confirms it while the window is focused; from another app a desktop notification does, even as DND turns on. Saved as `dndShortcut`.
- `Alt+Shift+C` opens the box to **[log or ask](#log-or-ask)** over whichever app is in front, without showing Luna.

Change any of them with **Change** in Settings. All are saved in `%APPDATA%\com.luna.desktop\settings.json`, and no two can share a combo. If another app already owns one, Luna still starts and shows a toast.

### Keyboard shortcuts

Inside the app, **J** goes to the next page down the sidebar and **K** to the previous one (in the order set in **Settings → Navigation**, skipping hidden pages), wrapping at the ends. They are ignored while typing in a field or terminal, or while a dialog or menu is open.

### Always ready

The hotkeys only work while Luna is running, so the app stays running in the tray:

- **Launch at login** is on by default. The first time you open the packaged app it registers itself to start at sign-in with `--hidden`, which keeps the window in the tray until you press a hotkey. Turn it off in Settings; the choice is saved as `launchAtLogin` in `settings.json`. Debug builds (`npm run dev:desktop`) never register.
- **Closing the window hides it to the tray.** Use **Quit Luna** in the tray to exit.
- **In the tray Luna gives its memory back.** Started at sign-in, it draws only the sidebar until you first open it. After 30 seconds in the tray the page and its backdrop are put away and only the sidebar stays drawn, a minute later the graphics process is restarted (unless a PDF or another canvas is open; while you are typing or moving the mouse it waits, and tries again each minute until you have paused for 10 seconds), and `luna-api` leaves a minute after its last background request. It starts again by itself for the next one. Mail fetch, reminders and timers keep running.
- **Opening from the tray is immediate.** The tray icon or the hotkey shows the window at once with the sidebar. Bars in the places of the page's cards and text come first, then the page itself, with what you typed and the scroll position kept. If you open it in the seconds in which the graphics process restarts, the window is empty until that is done.
- **One instance.** Opening Luna while it is already running shows the existing window.

### Tray

Luna adds a star icon to the system tray (a monochrome template icon in the macOS menu bar). Left-click it on Windows to show or hide the window; right-click for the menu:

- **Show / Hide Luna**
- **Settings** — shows the window on the Settings page.
- **Toggle privacy mode**
- **Toggle Do Not Disturb** — the same as `Alt+Shift+D`.
- The update status and **Check for updates**
- **Quit Luna**

The tray tooltip shows the Pomodoro countdown. The timer lives in `src/lib/tasks/pomodoro.ts`, so it keeps running when you leave the Tasks page and the tooltip and the on-page timer always agree. It counts down from a wall-clock deadline and wakes once a second, timed for the moment the shown second changes. `src/lib/native/tray.ts` reports every visible change to Rust (`update_tray_pomodoro` in `src-tauri/src/tray.rs`).

---

## Taskbar

A taskbar of Luna's own that replaces the Windows one (Windows 11, off by default). Turn it on in **Settings → Taskbar**. Every ring, item, key and pill message there has its own switch. The bar is made of floating pieces of liquid glass that bend the wallpaper behind them, with as little frost as the text needs. A piece or panel that lies over an app window is a solid card instead.

**The Windows taskbar always comes back.** It returns when you turn the Luna taskbar off, when Luna quits, and when the bar crashes or is ended: a second small process watches the bar and restores it. `luna-bar.exe --restore` does the same by hand.

- **Pill.** Luna's own icons, each with a count: mail that needs you, tasks left today (green with everything left once today is done), fills you have not read, card payments due this week, cards to review and habits left. An icon shows only while its page is installed, and a click opens its own card: the core of that page, with a button to the full page. A broken trading rule shows once in the pill. Private mode hides mail, money and rule texts. The weather is to their right. On the left the pill shows the most urgent thing, if any: an approval or question from Claude Code or Nova, a login code, music with a live wave, the timer, an event in the next 15 minutes, an exam in the next two weeks, a running conversion, a pinned stock, volume changes, and the microphone or camera while in use. Click it for the main panel.
- **Apps.** Pinned and open apps. Drag to reorder, drag an app from Start or an open one between the pins to pin it there, hover for live previews, middle click for a new window (or to close, by choice), `Win+1` to `Win+9`.
- **Rings.** CPU, integrated GPU and GPU with their temperature as the inner ring, then RAM, disk and network. Hover one for the numbers. A sleeping GPU is left asleep, and its ring hides until it has been awake for 10 seconds.
- **AI plan.** Your limits from Nova: 5 hours inside, 7 days outside. Click for the next login, right-click for all. A JSON file can add limits of your own.
- **Tray.** The icons of the notification area, with a panel for hidden ones. Windows' own volume, network and battery icons are left out, since **Status** has them.
- **Status.** Wi-Fi, volume, battery, the clock, and a calendar icon that counts the events left today. Click the first three for quick settings: Wi-Fi (its arrow opens the list of networks; a click on one shows its security, band, signal, speed and IP address, and lets you change its saved password or forget it), Bluetooth, sound output, volume per app, brightness, power mode, night light and a colour picker.
- **Utilities.** Small icons of one size in their own section, each with a switch in **Settings → Taskbar**: Recycle Bin, screen time, GitHub, **Converter** (drop files on it to convert them), **Task manager** (opens the System tab) and **Luna Terminal** (drop a folder to open it there; right-click for administrator, Command Prompt, Git Bash and WSL, and to close windows). `Win+`` opens the terminal while its icon is on.
- **Recycle Bin.** Opens the bin in Luna Files. Hover for how many items it holds and their size, drop files on it to delete them, right-click to empty it (it asks first). While it is on the bar, the Recycle Bin on the Windows desktop is hidden; it comes back when you switch this off or Luna quits.

**Hiding.** The bar moves away for fullscreen apps. With **Hide while apps are open** it also hides while any window is open on that screen; point at the edge to show it. An empty desktop always shows it.

**The Vault card** opens from the Vault icon and shows cash flow and spending side by side, above the card payments and budgets. Hover a day or a category for its numbers. It covers the past 7 days; **Settings → The Vault → Taskbar charts** changes that to 30 days, this month or 3 months. US dollars are converted to Canadian. Private mode hides the charts. **The Ledger card** lists only the fills of today. **The Tasks card** lists what is due today and overdue; once that is done it shows the upcoming tasks of the next 14 days with their day and time.

**Main panel tabs**

- **Now.** Music with seek and controls, the next events and the timer.
- **Luna.** Today's result and today's fills, mail that needs you, card payments and budgets, habits and mood, the next exam and a review card, and a task that fits the free time before the next event.
- **Agents.** Claude Code sessions and Nova chats, with **Allow** and **Deny**, answers to questions, messages that wait for the next step, and file drop. A chat that Nova and the Claude Code hooks both report shows once. Hooks hold a question for 30 seconds, and only while the taskbar runs; then Claude's own prompt takes over. Nova chats need the status channel, off by default in Nova's settings.
- **Convert.** See [Converter](#converter).
- **System.** Usage, temperatures, disks, network and battery, and the top apps. An app with several processes counts everything it started and opens into the list. End asks first, for the whole app or one process. Windows' and Luna's own processes are refused.
- **Disks.** One card in System that opens into the largest folders and the build caches: Rust `target`, `node_modules`, `.next`, `__pycache__`, the npm, pip, Gradle, Cargo and NuGet download caches, and temporary files older than 2 days. Caches untouched for 2 weeks come first. It scans the built-in drives in the background, also after you click away, and says when it is done; closing the card stops it. It scans without following links or counting files that are only online, and keeps the last result until Luna's bar restarts. Click a folder to open it in Luna Files. The bin icon asks first, with the full path and the size: a cache is deleted for good, any other folder goes to the Recycle Bin, and if the bin cannot take it nothing is removed. Files in use stay and are counted in the result. System folders, your own top folders, AppData and anything Luna uses can only be opened. Tick several to delete them with one question; Luna goes on one after another when the card is closed, and says how it went.
- **Startup apps.** Every app that opens when you sign in to Windows, with a switch. It changes the same setting as Task Manager. An app installed for every user asks for administrator permission.
- **Installed apps.** Desktop and Store apps in one list, sorted by size, install date or last use (apps with no recorded use come first), with a search. Tick several, or use the bin icon on one; **Uninstall** in Start's right-click menu opens the same question for that app. Luna asks first, closes the app (it asks again before ending one that stays open), runs the app's own uninstaller and waits for it, and says an app is uninstalled only when Windows no longer lists it. An app whose uninstaller is missing can still be removed. Windows parts, drivers, runtimes that other apps need (Visual C++, .NET, WebView2) and Luna itself are not in the list. **Select all** beside the count takes every app shown.
- **Leftovers.** After an uninstall Luna shows what stayed, with sizes and why each item matched. **Certain** items are ticked: the app's install folder, its product code, and shortcuts, startup entries, file types, services, tasks and firewall rules that start a program in that folder. Items that only share the app's name are guesses and start unticked. Folders and settings that may hold saves, projects or sign-ins are a third group, unticked, with a second question. **Leftovers of removed apps** at the top of the list does the same for apps that went earlier, with nothing ticked. Files go to the Recycle Bin, registry entries are backed up first, and **Undo** brings both back; the last cleanup can be undone for 30 days, as long as its files are still in the Recycle Bin. A shield marks what needs administrator rights, and Windows asks once for all of them. The scan runs only while the tab is open. **Select all** at the top ticks everything; saved data is still asked about separately.
- **Stocks, Focus, Notes.** The watchlist with graphs, the timer with its task and focus mode, and tagged notes into the vault with attachments. With no file name a note goes into today's daily note.
- **Stash.** Files and text to keep at hand: drop them in, drag them out, or send them to the vault, a task, Convert or Claude.

**Downloads tidy-up.** When a download finishes, the pill shows its name and a folder: `Move to Pictures?`. Nothing moves until you press **Move**. The folder button picks another one, **Leave it in Downloads** included, and the cross says not now. After a move the pill offers **Undo** for 12 seconds, which puts the file back under its own name.

- By type, files go to Pictures, Videos, Music and Documents, or to Installers, Archives, Code and Other inside Downloads. Those four are made when they are first used.
- When you pick another folder, it is remembered for files alike: the same type with similar words in the name or from the same site. The closest match wins. Two times **Not now** in a row for one kind stops its suggestions for 30 days.
- A file with the same name is never overwritten: the new one becomes `report (2).pdf`. A move to another drive copies the file, compares the copy and only then removes the original.
- Unfinished downloads and hidden files are ignored. Several files for one folder are offered together.
- **Settings → Taskbar → Downloads tidy-up** turns it off, and **Forget** clears what it learned. With an AI picked for Downloads in **Settings → The assistant** (off by default), the AI chooses among your folders when nothing learned matches; after 8 seconds the folder for its type is used.

**Keys.** Each can be given back to Windows.

- `Win` opens Start: apps, Steam games, sums, the web, short commands (`task`, `note`, `timer 25`, `copy text`, `screenshot`), quick links and Luna's pages, tasks and notes. It also finds every setting in Windows Settings, Control Panel and Windows Security (`desktop icon`, `environment var`), every file and folder on the built-in drives by name or by folder and name (`luna bar.rs`), and words inside the documents that Windows indexes. The list of files is made 30 seconds after the bar first starts and again when Start opens or closes and the list is over an hour old; your own files come before those of Windows and programs. Right-click an app for its menu, which leaves Start open.
- Quick links in Start: a short word and what to look for opens the right page (`yt lofi`, `wiki tides`), and the word alone opens the site. The words are `gh`, `yt`, `g`, `maps`, `wiki`, `r` (Reddit), `x`, `li` (LinkedIn), `npm`, `crates`, `mdn`, `amazon` and `translate`. `gh luna` opens your own repository of that name, `gh owner/repo` that one, and anything else searches GitHub. Your repositories are read through the GitHub CLI, at most once an hour.
- `Alt+Tab` shows live windows. Type to filter, press a number to jump, `Delete` or the cross in the corner closes one.
- `Alt` with the key left of `1`, on any keyboard, is the same with only the windows of the app in front. `Shift` goes back, and an app with one window ignores it.
- `Win+V` is the clipboard history: search, pictures, filters, pinned entries, and paste in place. Copies marked private by password managers are never kept.
- `Win+A` opens quick settings.
- `Win+Shift+S` or Print Screen takes a screenshot, `Win+Shift+R` records the screen. Drag an area, click a window, or press Enter for the whole screen you point at; Esc cancels. Both keys can be changed in Settings → Taskbar, and `screenshot` and `record screen` in Start do the same.
- Hold right `Ctrl` (or right `Alt`, or off, in Settings → Taskbar) for a quarter of a second to dictate into any app. Speak once the pill says Listening and let go: Luna writes it out on this PC and types it. Another key during the hold cancels it, so shortcuts keep working. If you changed windows meanwhile nothing is typed, and the pill has a Copy button. Luna must be running, and one recording is 5 minutes at most.
- `Win+Shift+T` copies text from the screen. The picture freezes and dims on every screen; drag over the text and it is on the clipboard, line by line, with its first words in the pill. `Esc`, a right click or a tiny drag cancels. Windows' own text recognition reads it on this PC, in the languages of your Windows profile, and the picture is never saved. Private mode keeps the words out of the pill.

**Calendar quick add** reads a day and time at the end of the text: `Lunch tomorrow at 1pm`, `Call mom friday 9:30`. Without a time the task gets 9:00.

**Screenshots** are saved in Pictures → Screenshots, copied, and land in the pill, ready to drag, zoom or mark up with a pen, arrows, boxes, text, blur and crop. Save writes a new file and keeps the first one. Blur replaces the area with a few averaged colours, so what was there cannot be read back.

**Screen recordings** are MP4 files in Videos → Screen Recordings, up to 60 frames a second. A red frame that is not in the video marks the area, and the pill shows the time and **Stop**; the same key stops as well. It starts a few seconds after you pick the area, once the frame shows. The PC's sound is recorded, the microphone only when it is on in Settings → Taskbar. **Make GIF** uses the converter, so Luna must be open. An area over two screens records the one that holds most of it. Recording stops and saves by itself when the PC sleeps, the screen changes its size or the disk is nearly full.

The bar is a native program (`src-taskbar/`, `luna-bar.exe`), not a web page. It redraws only when something changes. Luna sends it data over a connection that never leaves the PC, protected by a token only your Windows account can read (`src-tauri/src/taskbar/link.rs`). If Luna crashes the bar keeps working, minus the parts that need Luna's data. Its settings are in `taskbar.json` in the config folder. While screen time is on it also keeps when the PC was in use (`active-times.json`, 60 days, breaks under 20 minutes merged), which the sleep estimate and habit rules read.

**Limits**

- Windows 11 only. It starts with Luna, so the Windows taskbar shows for a moment after signing in.
- GitHub shows reviews and issues, not a contribution count.
- Copying text needs a Windows language with text recognition, and can misread single characters such as `O` and `0`.

---

## Files

Luna's own file explorer: a small native program with tabs and split view (Windows 11, off by default). **Settings → Files** has the switch, and **Open Files** opens a window without it.

**With the switch on**, `Win+E` and folders you open from other apps come up in Luna Files while Luna runs. One hidden window-less copy waits, uses no CPU, and makes a window show at once. **File Explorer always comes back:** when you turn the switch off, quit or uninstall Luna, when Luna or Luna Files crashes, and at the latest when you sign out. Only your own Windows account changes, and what was set before is put back as it was. The Control Panel, This PC, search results, FTP and other special places always open in File Explorer, and the right-click menu of a folder has **Open in File Explorer**. `luna-files.exe --restore` gives folders back by hand.

- **Tabs.** Open, close, reorder and reopen them; middle click opens a folder in a new tab or closes a tab. Tabs, splits, window size and place come back next time. The arrow beside the tabs saves the open tabs under a name and opens them again. Drag a tab onto the tabs of another Luna Files window to move it there with its history and selection; a gap shows where it will land, `Esc` cancels, and a window whose last tab leaves closes.
- **Two folders side by side** with `Ctrl+\`, with a divider you can drag.
- **Sidebar.** Pinned folders, OneDrive, drives with free space and an eject button for USB drives, network drives, your Linux (WSL) systems and recent folders. The small arrows open the folder tree. Drop files on any of them. To pin a folder, drag it between two pinned folders, or onto a heading or empty space: a preview row shows where it will land. The middle of a row still moves it into that folder.
- **Address bar.** Click a part to go there. Drag a part to use that folder as if you dragged it from the list: pin it in the sidebar, or drop it on a folder, a tab, another window or another app. Drives can't be dragged. Click the empty space or press `Ctrl+L` to type, with suggestions. Anything that is not a path runs as a command in the open folder, such as `code .` or `wt`.
- **Jump.** Press `/`, type part of a folder's name, and go there. It uses the list of files that Start keeps.
- **Details and grid**, with pictures and previews in the grid. Sort, group, resize and reorder columns. Each folder keeps its own look. Downloads start with the newest first, and folders of pictures start as a grid.
- **Files.** Copy, cut, paste, move, rename, new folder, delete to the Recycle Bin, undo and redo, also between Luna Files and File Explorer. Dragging works the same way: `Ctrl` copies, `Shift` moves, `Alt` makes a shortcut. A folder updates by itself when its files change.
- **Search.** `Ctrl+F` searches names in this folder and below, or everywhere, with the list of files that Start keeps. Results open, copy, rename and delete like any other files. `F5` refreshes the list.
- **Filter.** `Ctrl+Shift+F` narrows the open folder by name (`*.pdf` works), type, date and size. The count shows a filter is on, and actions only touch what is visible.
- **Rename many.** With several items selected, `F2` opens find and replace, text before and after, letters and numbers, with a live preview. Names that clash or are not allowed block the button. One Undo covers all of it.
- **Archives.** ZIP, 7z and RAR open like folders. Files inside open as read-only copies. Extract all goes to a new folder beside the archive and never overwrites. `Z` in the right-click menu compresses or extracts the selection. Archives with a password can be browsed but not opened.
- **Colour tags.** `Ctrl+G`, then `1` to `6`. Click a tag in the sidebar to list its items, or drop files on it. Tags do not follow items moved by other apps.
- **Git.** In a repository on this PC, `M` is modified, `U` new, `A` added, `I` ignored and `!` a conflict. A folder shows the most important state inside it. If a repository's settings could start programs, changes are not shown.
- **Columns.** Right goes into a folder and Left goes back. A selected file shows its type, size and date.
- **Recycle Bin.** In the sidebar, with original place, deletion date and size. Restore never overwrites; delete for good and empty always ask first.
- **Folder sizes.** `Ctrl+Shift+S` measures the selected folders, or all in view. Sizes are remembered with their age. Links are not followed.
- **Preview.** `Space` opens the selected file large; the arrows go to the next file, and `Space` or `Esc` closes it. `Alt+P` or the toolbar button shows a pane on the right that you can resize; it comes back next time and steps aside in a small window. Pictures (also moving GIF, WebP, and HEIC where Windows has the codec), video and music with play, seek and volume, PDF page by page, and the first 256 KB of text and code with colours, to select and copy. Other files show their icon and details. Nothing plays by itself, a previewed file can still be renamed, moved or deleted, and a file that is only online has a button to download it.
- **Nothing is lost by accident.** A name that is taken asks first: replace, skip or keep both. Replace sends the old file to the Recycle Bin, and Undo brings it back. Deleting for good (`Shift+Delete`) always asks.
- **No permission?** The message has a button that asks Windows for administrator rights for that one action.
- **Right-click menu.** Settings → Files chooses the actions, their order and their letters (one letter each, no doubles), with a reset. Only actions that fit what you clicked show.
- **More from Windows.** `M` opens the Windows menu with other apps' entries. If it does not answer in 10 seconds, Luna Files says so and offers **Try again**.
- **New and paste.** `N` offers a folder, a text file and your apps' document types, ready to rename. Pasted text becomes `.txt` or `.md`, a picture `.png`. Nothing is overwritten, and undo works.
- **What uses this file.** If a delete, rename or move fails because a file is in use, Luna Files names the apps. It asks them to close, and forces them only after a second yes. Parts of Windows are never closed.
- **Luna actions**, while Luna runs: Convert, Add to Stash, Send to Claude, Send to the vault (text becomes a note in `Inbox/`; PDFs and pictures attach to today's note), Send to the Observatory (a PDF, under a topic), and Show what takes space. Convert, Stash, Claude and disk space need the taskbar.

| Keys | Action |
|---|---|
| `Ctrl+T`, `Ctrl+W`, `Ctrl+Shift+T` | New tab, close tab, open the closed tab again |
| `Ctrl+Tab`, `Ctrl+1` to `Ctrl+9` | Next tab, that tab |
| `Ctrl+N`, `Ctrl+Shift+W` | New window, close window |
| `Ctrl+\`, `F6` | Two folders side by side, go to the other side |
| `Alt+Left`, `Alt+Right`, `Alt+Up` | Back, forward, up |
| `Ctrl+F`, `F3`, `Ctrl+E` | Search by name |
| `Ctrl+Shift+F` | Filter this list |
| `Ctrl+Shift+E` | Show in its folder |
| `Ctrl+Shift+S` | Work out folder sizes |
| `F2` with several selected | Rename many |
| `Space`, `Alt+P` | Large preview, preview pane |
| `Page Up`, `Page Down`, `Home`, `End` in the large preview | Turn PDF pages or scroll text |
| `/` or `Ctrl+P`, `Ctrl+L` | Jump to a folder, edit the address |
| `F2`, `Delete`, `Shift+Delete`, `Ctrl+Shift+N` | Rename, delete, delete for good, new folder |
| `Ctrl+Z`, `Ctrl+Y` | Undo, redo |
| `Ctrl+Shift+C`, `Alt+Enter` | Copy path, properties |
| `Ctrl+Shift+6`, `Ctrl+Shift+2`, `Ctrl+Shift+3`, `Ctrl+H`, `Ctrl+B` | Details, grid, columns, hidden files, sidebar |
| `Ctrl+G` | Tags |

In the right-click menu one letter picks an action: `C` copy, `X` cut, `V` paste, `R` rename, `D` delete, `P` copy path, `Z` compress or extract, `G` tags, `O` open with, `N` new, `T` Luna Terminal here, `I` properties, `F` show in its folder (search results), `S` folder sizes, `M` more from Windows. Change them in Settings → Files.

**Limits**

- "Show in folder" in other apps opens the folder, but may not select the file.
- Undo works until the window's program closes, and a file deleted for good can't come back.
- Windows does not say when a terminal keeps a folder open, so Luna Files can't name it.
- `Win+E` is taken only while the switch is on, and not while a program with administrator rights is in front.

---

## Converter

The taskbar's **Convert** tab converts and edits files with ffmpeg and a few other tools. Windows only. Its options are in **Settings → Converter**. Files never leave your PC.

**Starting a job**

- Drag a file onto the taskbar's pill and drop it in the Convert tab, or use **Browse**.
- Right-click a file in Explorer and pick Convert with Luna. Off by default; **Settings → Converter** turns it on. It runs the app with `--convert "<path>"`.
- Two hotkeys, both unset until you set them in **Settings → Keyboard shortcuts**: **Convert the Explorer selection** and **Convert the clipboard** (copied files, a copied image, or a copied image URL).
- While you drag files, a preset's quick key starts that preset at once.

The tab reads the type from the file's first bytes. For a mixed batch it uses the most common type and leaves the rest. Pick **Convert** or **Edit**, pick a format, an edit or one of your presets, and press **Start**. To combine several edits, make a preset for them.

| Kind | Convert to or edit |
|------|--------------------|
| Image | Other image formats, animated GIF, PDF, text through OCR, favicon; quality, resize, rotate, crop, grayscale, strip metadata or GPS, lossless, remove background |
| Several images | One multi-page PDF, or a slideshow |
| Video | MP4, WebM, GIF and others; shrink to 8, 25 or 50 MB, 1080p or 720p, 30 fps, mute, rotate, first 30 s, 2x speed, HDR to SDR, thumbnail, contact sheet |
| Audio | MP3, WAV, FLAC and others, M4R ringtone, SRT subtitles; louder or quieter, normalize, trim silence, mono, 128 kbps |
| Document, spreadsheet, slides | PDF and other office formats |
| PDF | Merge several, text, PNG or JPG pages, compress |
| Markdown | Document formats |
| Archive | ZIP, extract |

**Presets.** The tiles include your own presets for files of their type. Add, edit, reorder, delete (with Undo) and restore them, give each a quick key, run custom ffmpeg arguments, and import or export them as JSON, in **Settings → Converter**.

**Queue.** A job started while another runs waits its turn. The pill shows how many are waiting. Cancel a job any time.

**Progress.** The pill shows the progress, then the result (`report.pdf saved`, `4 of 5 done, 1 failed`) with a button to show the file. The Convert tab keeps the result, with the reason when a job failed, until you press **Clear**. Jobs of 10 seconds or more also send a Windows notification when the taskbar is not running. The PC stays awake during a job and ffmpeg runs at below-normal priority.

**Where output goes.** Next to the original, or in a folder you pick (**Save to**); images copied from the clipboard go to Pictures. A name that exists gets a number, never overwritten. **Replace original** (off by default) moves the original to the Recycle Bin after a success. The result offers **Show the file**, **Copy** (or **Copy when done**) and **Undo**.

**Other options.** Hardware encoding, parallel files for images and audio, sounds, and the whisper model.

**Tools.** ffmpeg is not bundled. It is found on PATH or installed on demand with winget, as are LibreOffice (documents) and Ghostscript (PDF compression). whisper.cpp and its model (SRT) are downloaded with a checksum check. rembg (remove background) is installed with pip in a terminal window. A tile that needs a missing tool says so, for example "Needs ffmpeg". **Settings → Converter** lists each tool with an Install button.

**Limits**

- Windows only.
- It needs the taskbar: turn it on in **Settings → Taskbar**.

---

## Command palette

Global search over tasks, transactions, Courier mail (by subject, sender, company or preview; picking one opens the email), Horizon events (by title, location or description, 30 days back to 90 days ahead; picking one opens it), vault note bodies, Nebula chats (by title or message text, with the matching line; picking one opens it in The Nebula, desktop), the active Nebula project's saved prompts (picking one opens The Nebula with it in the composer) and Settings sections (picking one scrolls to it and unfolds it), plus natural-language `add` / `log` commands and quick actions for a new capture or a new calendar event.

- With nothing typed it shows a line saying what you can search for, then your 8 most recently opened tasks, notes and events to reopen in one step, then Vault (Quick Add).

The palette is an overlay over whichever page is open. On desktop one shortcut does both jobs (`Alt+Shift+Space` by default, changed under **Settings → Keyboard shortcuts**): from any app it shows Luna and opens the palette, and while Luna is focused it opens or closes it. On the web, `Cmd/Ctrl + K` opens and closes it (not while typing in the Nebula's shell). The page behind it is lightly blurred and dimmed; `Escape` or a click outside the panel closes it, and focus goes back where it was. It renders inside the page root, so its panel, borders, selection, keys and result icons take the open page's palette (the Portal's and the Nebula's hex palettes are mapped in `.search-overlay` in `src/styles/search-overlay.css`); over The Portal the native webview is swapped for a snapshot while it is open. It filters tasks and transactions locally and searches vault notes server-side (2+ characters, debounced 250 ms), and understands three natural-language prefixes:

| Input | Result |
|-------|--------|
| `add Buy milk` | Creates a task |
| `log 25 for Lunch` | Records an expense |
| `next 5h`, `free:1h<7d` | Finds the next free 5-hour block (`1.5h` and `2 hours` work too; `free:1h<7d` and `find 1h free this week` limit the search to 7 days), today or in the next 14 days, inside the work day set in **Settings → The Engine** and around timed events in the calendar picked in The Horizon. Selecting it opens The Horizon's create-event form on that slot. Without a connected calendar it only looks at the work day |
| *"Add a new event"* | Opens The Horizon's create-event form for today |
| *anything else* | Filters tasks, transactions, vault notes and Settings sections; **Quick Add** is always offered as the first row (after the free block for `next …`) |

Selecting a note result opens it in The Archive.

### Settings sections

Once something is typed, the Settings group lists every section that matches by title or by the settings inside it (`src/lib/settings/settingsSections.ts`): "do not disturb" finds **Settings → Notifications**, "aurora" **Settings → The Atmosphere**. Picking one opens Settings, clears its search box, unfolds the section and keeps it unfolded, scrolls to it and outlines it briefly. Desktop-only sections are offered only in the desktop app.

### Recent

With nothing typed, a **Recent** group above Quick Actions lists the last 8 tasks, vault notes and calendar events you opened, newest first. Opening a task's edit form (from any page), reading a note in The Archive, or opening an event's edit form in The Horizon records it. Picking a recent item reopens it: the task's edit form over the current page, the note in The Archive, or the event's edit form on its day in The Horizon. Deleted tasks drop out and renamed ones show their new name; an event that is no longer on the calendar is dropped with a toast. The list is stored in localStorage per device and per signed-in user (`src/lib/items/recents.ts`).

### Closing overlays

`Escape` closes whichever overlay is on top — the palette, event form, day panel, task form, transaction drawer, or category manager. A form you have changed ignores `Escape` and outside clicks, so nothing typed is lost; close it with **×**. Stacked overlays close one per press, and an open select or date popup inside a form closes before the form does. The event form ignores `Escape` while a save is in flight.

---

## Related, Send to and hints

**Related.** Tasks, events, notes, applications, transactions, trades and Observatory subtopics have a Related list, and posts, wishlist items, subscriptions, emails and the rows of The Vault and The Ledger have it behind their link button. Link any two items: tasks, events, transactions, trades, emails, notes, applications, posts, wishlist items, subscriptions and Observatory topics. The picker searches every section, with what you opened last first. A link shows from both sides, opens the exact item, and can be removed with Undo. An item that was deleted stays in the list as **Gone** until you remove it.

**Send to.** The share button next to Related, and **Send to** in the command palette for the item that is open, make a task, an event, a note, a transaction, a wishlist item or a post idea out of an item, whichever fit it, or start a question to Claude about it. The form opens filled in. Nothing is saved until you confirm, and the new item is linked to where it came from.

**Hints.** A quiet line on an item or page when another section knows something useful: a new email about an application, a wishlist item you seem to have bought, a purchase that matches a subscription, a task due during an event, reviews due before an exam, a call missing from the calendar. They come from plain rules on data Luna already has, never from AI. Each can be dismissed for good, and Settings → Hints has a switch for all and one per kind.

**Older versions.** The first note of an event, transaction, trade or email is saved the way it always was. Other links are kept but not shown by versions before this one.

---

## Quick Add

Append a timestamped, tagged capture to any vault note without leaving the dashboard.

---

## Notifications

Desktop toasts before a task is due (from the start of its day or a set number of minutes ahead, once or on every launch), when a task reaches its end time, before each timed calendar event (30 minutes by default, set in Settings; with **Pulse**, 10 minutes before it is time to leave for an event with a location), when a Pomodoro focus or break runs out, when a Portal app's unread count goes up while Luna is not focused or you are in another Portal app (per app, from its right-click menu), when an Orbit review is ready, and when a habit is not ticked by its reminder time.

- **Show notifications in** Windows (the default) or Luna, for every message of the app (`src/lib/app/toast.ts`). Messages with a button, running progress and messages during Do Not Disturb always show inside Luna, and so does everything when Windows blocks notifications.
- A switch per kind, a Do Not Disturb switch and a daily Do Not Disturb schedule in **Settings → Notifications**.

Luna shows native toasts (Windows notifications on desktop through `tauri-plugin-notification`, the browser's Notification API on the web). The first one asks for permission. **Settings → Notifications** has a switch for each kind, the reminder lead time, a **Do Not Disturb** switch that silences them all without touching the others (also on a global hotkey, `Alt+Shift+D` by default, changed in **Settings → Keyboard shortcuts**), **Scheduled Do Not Disturb** that does the same every day between **Quiet from** and **Quiet until** (10 PM to 7 AM by default; a start later than the end runs past midnight, equal times mean no quiet hours), and **Send test**. Reminders held during scheduled quiet hours show once they end, as after the manual switch. **What's new after updates** (off by default) opens the changelog popup on the first launch after an update.

- **Task due times.** When an open task reaches its end time ("Due now: File taxes", with the priority if it is high or urgent), including each occurrence of a repeating task. A due time is still announced up to 10 minutes late, so a sleeping timer or opening the app just after it does not lose it.
- **Task reminders.** A heads-up before an open task is due, ahead of its "Due now" toast. **Remind tasks** picks **At the start of the day** (every open task ending today, untimed ones too, until its end time: "Due today: File taxes") or **Minutes before** (timed tasks within **Remind before tasks** of their end time, 30 by default, 1 to 1440, across midnight too: "Due soon: File taxes", "Due at 5:00 PM, in 20 min"). **Show task reminders** picks **On one launch** (once per task and day) or **On every launch** (again each time Luna starts while the reminder still applies). While Do Not Disturb is on nothing is shown or recorded, so a reminder still due appears once it is turned off. Completed and snoozed tasks stay quiet.
- **Calendar reminders.** Before each timed event in the Google calendar picked in The Horizon: 30 minutes by default, 0 (as it starts) to 1440. Opening the app inside that window still reminds, with the time actually left ("In 8 min, at 3:00 PM · Main St"). All-day events get none. **Pulse reminders** (on by default) time the drive from where you are now to the location of each event in the next 6 hours, and remind 10 minutes before it is time to leave instead ("In 55 min, at 3:00 PM · Leave by 2:15 PM (45 min drive) · Main St"). The address is found with OpenStreetMap Nominatim and the drive timed with the public OSRM server, every 30 minutes; meeting links, places that cannot be found and a refused location fall back to the default lead. The next 50 hours of events are fetched every 10 minutes, also while the window is hidden in the tray; on desktop nothing is fetched until the calendar has been connected once, so the sidecar is not started for nothing.
- **Pomodoro.** When a focus session or a break runs out, wherever it was started. Pausing and resetting stay quiet.
- **Portal messages.** When a Portal app's unread count goes up while Luna is not focused, even if it was left on The Portal, or while you are in a different Portal app (not in the app itself, where a rise is your own send or read; and not while a Pomodoro focus phase is running: see [Pomodoro and tasks](#pomodoro-and-tasks)) ("Discord: 2 new · 5 unread", or "New activity" for a site that only shows a dot). The count an app opens with is not announced. Only loaded apps report, so an app with **Keep loaded in background** off stays quiet once it closes. Turn it off for one app with **Notify on new messages** in its right-click menu.
- **Orbit reviews.** When a weekly, monthly or yearly review becomes ready (6 PM on Sunday, the month's last day or December 31), or the next time the app opens if it was closed then and the review has not been opened. Each review is announced once, as an in-app toast ("Weekly review ready", with the period) whose **Open** goes to The Orbit on that review, plus a native notification while Luna is not focused. Reviews ready together, such as a week and a month ending the same Sunday, share one toast ("Weekly and monthly reviews ready"). While the switch or Do Not Disturb is off, nothing is announced or recorded, so a review still unopened is announced once they allow it again. Announced periods are kept in `localStorage` (`luna-orbit-notified`).
- **Budget alerts.** When a category reaches 80% of its monthly budget in The Vault, and again when it is used up, once each per month.
- **Bill reminders.** The day before and on the day a bill found in your mail is due, until it is logged or dismissed in The Vault, or its receipt arrives. A bill or renewal you logged by hand is not counted again when its receipt (same service and amount, within 3 days) comes in.
- **Card payments.** When a credit card account's payment in The Vault is three days away or less, and again on its due day ("Visa payment due in 3 days"). They follow the **Bill reminders** switch.
- **Wishlist prices.** When a price on your wishlist in The Vault falls to your target, or below every price seen since you added the item.
- **New mail.** With **Settings → The Courier → Auto fetch in the background** set to a number of minutes (0, the default, is off), mail is fetched on that interval, even from the tray, and one toast announces what is new: the sender and subject, or a count.
- **Job follow-up reminders.** When a job application or interview found in your mail has had no reply for a week ("Follow up with Acme"), shown when you open The Courier. **Open** goes to The Voyage.
- **Expired logins.** When the sign-in of a mail or calendar account has expired or was revoked, at most once a day per account until it is connected again. **Open** goes to The Courier or The Horizon, where **Reconnect** is. Being offline never counts.
- **Habit reminders.** Set a time on a habit with the bell in The Orbit's habit manager ("Habit: Read", "Not ticked yet today · reminder set for 8:00 PM"). From that time it reminds once an hour while the habit is not ticked today, up to its **times a day** (1 by default, 0 for no limit until midnight). **Remind habits on every startup** also reminds once on each launch for every habit past its time and not ticked, even after its count for the day. Reminder times are kept on this device in `localStorage` (`luna-habit-reminders`); archived habits stay quiet.

What to say and when lives in `src/lib/app/notifications.ts` (pure, tested); `src/components/NotificationScheduler.tsx` checks tasks and events every 30 s while signed in, and the Pomodoro and Portal stores are watched from `main.tsx`. Each task and event reminder is shown once: its key is kept in `localStorage` (`luna-notified`, two days), so a restart does not repeat it. Settings are saved in `luna-notifications`.

---

## Performance

**Settings → Performance** has a master switch, four switches and a Blur choice that can each be set alone, six more options, and a Portal setting. All apply at once and are saved in `localStorage`.

- **Performance mode** (off by default) turns the four switches below, from Load views on demand to Still backdrops, on or off together and sets Blur to Off (or back to Full). It reads as on only while all four are on and Blur is Off, so changing one on its own turns it off. A browser that saved the old single flag keeps its four switches on; Blur starts at Full, so the master reads off until you turn it on.
- **Load views on demand**. No view is fetched ahead: each loads the first time you open it. Off, the three views you open most (counted in `localStorage`, `luna:tab-visits`; Engine and Horizon on a fresh install) are fetched one at a time at the first idle moment after Home has settled. The Nebula and Portal pages are lazy chunks like the rest; the work they keep running in the background lives in their stores and in Rust, which load with the app.
- **Free cached data sooner**. Data no view is using is dropped after the time chosen in **Free cached data after** (1 to 60 minutes, 1 by default) instead of five. Each query keeps its own `staleTime`, so a view reopened in time shows its data without refetching.
- **Reduce transitions**. Page transitions and CSS animations jump to their end state, and Motion animations drop their movement (loading spinners and the small `data-smooth` controls keep moving). The page backdrops are not touched by this switch.
- **Still backdrops**. The backdrops behind every page (stars, aurora, rain, nebula, sparkles, and the image backdrops' animation) hold one frame. Work the Nebula and Portal do in the background is never paused by it.
- **Blur** (Full, Reduced or Off). Reduced scales every blur radius down to about a third through the `--blur-scale` CSS variable; Off replaces the frosted glass behind cards, panels and toasts with solid panels. The old Reduce blur switch carries over as Off.
- **Backdrop frame rate** (Full or Half, not part of Performance mode; shown while Still backdrops is off). Half draws the animated backdrops at half their frame rate, at the same motion speed.
- **Background refresh** (on by default, not part of Performance mode). Off, weather, calendar events and travel times stop refreshing while the window is hidden; reminders still fire.
- **Cache calendar events** (on by default, not part of Performance mode). The last Google Calendar events fetched are kept in `localStorage` (`luna:calendar-events-cache`, the 12 most recent ranges), so The Horizon, Home and reminders show them at once on launch while fresh ones load. Off, or disconnecting, deletes the saved copy. The Horizon's **Reconnect** button (next to Disconnect) checks the connection and reloads every event from Google.
- **Still button borders** (not part of Performance mode). The light circling the border of default-theme buttons holds still. Still backdrops stops it too.
- **No card glow** (not part of Performance mode). Default-theme cards stop lighting up around the cursor, and the pointer listener stops writing the glow position.
- **Smooth scrolling** (off by default, not part of Performance mode). The mouse wheel eases each scroll to its stop, in the main window, at the same speed on any refresh rate (`src/lib/motion/smoothScrollAll.ts`). It stays off while the system asks for reduced motion; the Nebula's shell and Portal apps always scroll natively.
- **Unload the log box when closed** (desktop, not part of Performance mode). The box window is closed each time it is dismissed instead of staying loaded, which frees its memory; it then opens a moment slower.
- **Portal unload delay** (desktop), in seconds: see **Keep loaded in background** above. Arcade games always use it.

Whatever the switches say, hiding the window to the tray or minimising it now stops the backdrop animation loops, freezes CSS animations, and pauses polling (weather refresh, calendar and vault refetches); stale data refetches when the window comes back. Closing the window with its **×** now goes through the same path as the tray and hotkey, so it also trims memory.

---

## Privacy mode

**Settings → Privacy → Privacy mode** (on by default) blurs anything marked private, so a shared screen or a glance over your shoulder gives nothing away:

- **Money.** Amounts in The Vault (transactions, category totals, chart axes and tooltips), The Orbit's Money card, the Home page's Vault card and transaction results in the command palette.
- **The Archive.** Note names and search previews in the list, and the names of linked and related notes, until you open the note.
- **Home.** The note names on the Archive card, event names on the Horizon card, task names and the next-task nudge on the Engine card, and the last chat's title on the Nebula card. Counts, times and app names stay readable.

`src/lib/settings/privacySettings.ts` keeps the switch in `localStorage` (`luna-privacy-mode`); `src/lib/app/appActivity.ts` puts `privacy-mode` on `<html>`, and `src/styles/performance.css` blurs every element with `data-private` while it is there.

---

## Offline queue

Task and transaction changes made while the local API is unreachable are kept in the browser's storage and replayed in order once it answers again (on reconnect, every 30 s, and at the next start), instead of failing the save.

Every task, transaction and completion write goes through `saveWrite` in `src/contexts/offlineWrites.ts`. When the browser is offline, or a request gets no answer (or a 401, 408, 429, 502, 503 or 504), the write is not reported as failed: it is added to a queue in `localStorage` (`luna-offline-queue:<user id>`), the list updates as if it had saved, and a "Saved on this device" notice appears. The queue (`src/lib/data/offlineQueue.ts`) is replayed in order on the browser's `online` event, every 30 s while it is not empty, and before the data loads at sign-in or app start. A write the server rejects during replay is reported and dropped; anything after it still goes through.

- **Ids come from the device.** Inserts send a `crypto.randomUUID()` id, so a task added offline can be edited, completed or deleted before it is sent. Edits to a queued row fold into its queued insert; deleting a queued row drops it from the queue. A replayed insert that had already landed (duplicate key) counts as sent.
- **Order is kept.** While anything is queued, new writes queue behind it rather than going straight out, and a replay stops at the first write that still can't get through.
- **Reloads keep queued changes.** A load overlays queued edits and deletes on the rows it fetches and adds queued inserts, so nothing waiting disappears from the lists.
- **Per account.** Each user's queue is separate; one left when signing out is sent at that user's next sign-in.

Categories, habits, focus sessions and settings are not queued and still report a failed save.

---

## Theming and layout

Glassmorphism UI with light/dark mode, smooth Framer Motion animations, and themed select/date/time controls in place of native OS chrome.

Mobile-first design with bottom navigation and collapsible sidebar.

- **Settings → Navigation** reorders the sidebar's installed pages, hides the ones you do not use, and picks which sit at the top or pinned to the bottom (Settings is always shown); the phone bar and **J**/**K** follow the same order.
