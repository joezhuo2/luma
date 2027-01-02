# Luna app map

Which source file draws each visible part of the screen. Tauri + React (Vite, Tailwind, shadcn).

**How to use:** find the page/window section below, find the region row, open the file and search for the named component.

Tab names in the UI differ from ids: Pulse=home, Orbit=orbit, Engine=tasks, Horizon=calendar, Courier=mail, Vault=financials, Ledger=trades, Voyage=jobs, Signal=posts, Atmosphere=weather, Archive=archive, Observatory=observatory, Nebula=nebula, Portal=portal, Arcade=fun, Terminal=terminal.

## Windows and entry points

| Surface | Entry | Root component |
|---|---|---|
| Main window | `index.html` -> `src/main.tsx` | `src/App.tsx` -> `src/pages/Index.tsx` |
| Taskbar (its own program) | `src-taskbar/src/lib.rs` | `src-taskbar/src/run.rs` (`Host`), section 17 |
| Luna Files (its own program) | `src-taskbar/src/files/mod.rs` | `src-taskbar/src/files/host.rs` (`Host`), section 17a |
| Converter engine, queue, commands, Explorer menu, drag catch | `src-tauri/src/converter/` (`mod.rs`, `queue.rs`, `commands.rs`, `entry.rs`, `hook.rs`, `dropcatch.rs`, and the engine: `convert.rs` with one file per kind in `convert/`, `formats.rs`, `config.rs`, `tools.rs`, `archive.rs`, `pdfmerge.rs`, `markdown.rs`, `ocr.rs`, `import.rs`, `sys.rs`) |
| Converter hotkeys (Explorer selection, clipboard) | `src-tauri/src/hotkey.rs` |
| Log or ask box window | `lite.html` -> `src/lite.tsx` (flag `__CRYSTAL_COMMAND_BOX__`) | `src/components/CommandBox.tsx` (`CommandBox`), which shows `src/components/OneBox.tsx` |

## 1. Main shell (every page)

```
+--------+-----------------------------------------+
|Sidebar |  <main> active page (one of sections 2+) |
|  nav   |                                         |
|        |   (backdrop canvas/image behind all)    |
+--------+-----------------------------------------+
| BottomNav (phone/narrow only)                    |
+--------------------------------------------------+
 overlays: CommandPalette, QuickAddDialog, task/transaction drawers, toasts
```

| Region | What you see | File | Component/function |
|---|---|---|---|
| Whole frame, page switching, per-tab backdrop choice, root class | Layout and which backdrop shows per tab | `src/pages/Index.tsx` | `Index`, `BACKDROP_TABS`, `GlobalOverlays` |
| Left sidebar | Tab icons and labels, reorder, collapse | `src/components/layout/Navigation.tsx` | `SidebarNav`, `SidebarButton` |
| Bottom bar | Phone-width tab bar | `src/components/layout/Navigation.tsx` | `BottomNav` |
| Tab list/labels/icons | Which tabs exist and their names | `src/modules/registry.ts`, `src/modules/*/manifest.ts` | `MODULES`, `moduleById` |
| Splash | Loading screen at startup | `src/components/layout/AppSplash.tsx` | `AppSplash` |
| Sign-in/import gate | Import page when unauthenticated | `src/components/auth/ImportPage.tsx` | `ImportPage` |
| Backdrop: Nebula | Nebula page background | `src/components/layout/NebulaBackdrop.tsx` | `NebulaBackdrop` |
| Backdrop: Archive | Obsidian background | `src/components/layout/ObsidianBackdrop.tsx` | `ObsidianBackdrop` |
| Backdrop: Atmosphere | Sky/weather background | `src/components/layout/AtmosphereBackdrop.tsx` | `AtmosphereBackdrop` |
| Backdrop: custom image | User image background | `src/components/layout/ImageBackdrop.tsx` | `ImageBackdrop` |
| Backdrop wrapper | Keeps backdrops mounted/hidden | `src/components/layout/BackdropSlot.tsx` | `BackdropSlot` |
| Backdrop: flux lines | Monochrome animated lines | `src/components/layout/FluxLines.tsx` | `FluxLines` |
| Backdrop: stars | Star field | `src/components/layout/StarCanvas.tsx` | `StarCanvas` |
| Update toast/changelog | "What's new" notice and dialog | `src/components/ChangelogNotice.tsx`, `src/components/ChangelogDialog.tsx` | `ChangelogNotice`, `ChangelogDialog` |
| Onboarding | First-run card | `src/components/OnboardingCard.tsx` | `OnboardingCard` |

## 2. The Pulse (home)

```
+----------------------------------------------+
| The Pulse          [Edit layout] [Presets]   |
| OnboardingCard, NowCard strip                |
+-----------------+-----------+----------------+
| Orbit (clock)   | Weather   | Vault          |
| Engine          | Horizon   | Courier        |
| Ledger          | Voyage    | Signal         |
| Observatory     | Archive   | Nebula         |
| Portal          | Arcade    | pinned cards   |
+-----------------+-----------+----------------+
 (default order; cards sit where the user puts them)
```

| Region | What you see | File | Component/function |
|---|---|---|---|
| Page + card list | Registers every card (clock, weather, vault, engine, horizon, mail, ledger, voyage, signal, observatory, archive, nebula, portal, arcade) and adds the pinned ones | `src/components/views/HomePage.tsx` | `HomePage`, `HOME_CARDS`, `useHomeCards` |
| Edit layout, reset, show hidden | Icon buttons at the top right | `src/components/cards/CardControls.tsx` | `CardControls` |
| Layout presets | Icon menu at the far right: switch, Update or Go back after a change, save, manage | `src/components/cards/PresetMenu.tsx`, `SavePresetDialog.tsx` | `PresetMenu`, `SavePresetDialog` |
| Card grid | Free placement, drag, resize, outline of the size or place a card gets, edit toolbar on each card | `src/components/cards/CardGrid.tsx` (layout in `src/lib/cards/cardLayout.ts`) | `CardGrid` |
| Card that failed | "This card could not be shown." with Try again, in place of that card only | `src/components/cards/CardBoundary.tsx` (late loading in `lazyCard.tsx`) | `CardBoundary`, `CardFailed` |
| Card settings | Popover: title, accent, the card's own fields that do something at its size | `src/components/cards/CardSettings.tsx` | `CardSettings` |
| Card right-click menu | Settings, pin, hide, edit layout | `src/components/cards/CardMenu.tsx` (pins in `src/lib/cards/cardPins.ts`) | `CardMenu`, `PinMenu` |
| Card look | Header, body, list rows with "+N more", small bar chart | `src/components/cards/CardFrame.tsx`, `CardBars.tsx` (row maths in `cardRows.ts`) | `CardFrame`, `CardSections`, `CardLine`, `CardBars` |
| Section backdrops | The section's picture behind a home card, when switched on in Settings | `src/components/views/HomeCard.tsx` | `HomeCard` |
| Clock | Time, date, habits, week | `src/components/views/home/Clock.tsx` | `Clock` |
| Weather widget | Current conditions card, or a line asking for a city or saying the weather is unavailable | `src/components/views/home/WeatherWidget.tsx` | `WeatherWidget`, `WeatherIcon` |
| Vault sticker | Money summary | `src/components/views/home/VaultSticker.tsx` | `VaultSticker` |
| Today in order | One day across sections: the next thing in one cell, the whole day when larger; also on The Horizon, hidden at first | `src/components/day/card.tsx`, `DayCard.tsx`, `useDay.ts` (rows in `src/lib/calendar/dayTimeline.ts`) | `DAY_CARD`, `DayCard` |
| Engine widget | Upcoming tasks | `src/components/views/home/EngineWidget.tsx` | `EngineWidget` |
| Horizon widget | Today's events | `src/components/views/home/TodayHorizon.tsx` | `TodayHorizon` |
| Archive widget | Recent notes | `src/components/views/home/ArchiveWidget.tsx` | `ArchiveWidget` |
| Courier widget | Mail summary | `src/modules/mail/MailWidget.tsx` | `MailWidget` |
| Ledger widget | Trades summary | `src/modules/trades/TradesWidget.tsx` | `TradesWidget` |
| Observatory widget | Study summary | `src/modules/observatory/ObservatoryWidget.tsx` | `ObservatoryWidget` |
| Voyage card | Jobs that need you, stages | `src/modules/jobs/VoyageWidget.tsx` | `VoyageWidget` |
| Signal card | Queued posts, drafts, views | `src/modules/posts/SignalWidget.tsx` | `SignalWidget` |
| Nebula, Portal, Arcade cards | Chats, apps, games | `src/components/views/HomeSpaces.tsx` | `NebulaSpace`, `PortalSpace`, `ArcadeSpace` |
| Now card | Current-focus strip | `src/components/views/NowCard.tsx` | `NowCard` |
| Capacity strip | Day load bar | `src/modules/tasks/CapacityBar.tsx` | `CapacityStrip` |
| Skeletons | Loading placeholders | `src/components/ui/dashboard-skeletons.tsx` | `SkeletonLines` |

## 3. The Orbit (reviews/analytics)

```
+------------------------------------------------+
| header: Edit layout, period arrows, W / M / Y   |
| history banner                                  |
+------------------------------------------------+
| Written for you (when a day waits)              |
| Today                                           |
| Habits                                          |
| Year of moods (yearly only)                     |
| Tasks               | Focus                     |
| Finished            | Money                     |
| Trends, Insights, Mood, Sleep, Study, Vault     |
| notes, Estimates, Habit review, Looking ahead,  |
| Reflect & export                                |
+------------------------------------------------+
```

| Region | What you see | File | Component/function |
|---|---|---|---|
| Page, header, period | Layout, and which cards a review shows | `src/modules/orbit/OrbitPage.tsx` | `OrbitPage`, `cardsFor`, `HistoryBanner` |
| Card list | Ids, names, sizes and settings of every card; the home screen loads them from `cards.tsx` | `src/modules/orbit/specs.tsx`, `cards.tsx` | `orbitCards` |
| Card frame | Frame, and the review a card shows (the page's, or its own when pinned) | `src/modules/orbit/view.tsx`, shared parts in `bits.tsx` | `OrbitFrame`, `reviewCard` |
| Tasks, Focus, Money, Study | Review cards with a chart style | `src/modules/orbit/TasksCard.tsx`, `FocusCard.tsx`, `MoneyCard.tsx`, `StudyCard.tsx` | same names |
| Trends, Insights, Vault notes, Estimates, Habit review, Looking ahead | Review lists | `src/modules/orbit/ReviewLists.tsx` | `TrendsCard`, `InsightsCard`, `NotesCard`, `EstimatesCard`, `HabitReviewCard`, `AgendaCard` |
| Reflect & export | Reflection text and the vault export | `src/modules/orbit/ReflectionCard.tsx` | `ReflectionCard` |
| Task rings | The Tasks card's own chart style | `src/modules/orbit/TaskOrbit.tsx` | `TaskOrbit` |
| Today, habits, mood | Daily cards | `src/modules/orbit/TodayCard.tsx`, `HabitsCard.tsx` (grid in `HabitsToday.tsx`), `MoodCard.tsx` | same names |
| Unsaved past entries | A row per earlier day with an unsaved Today entry, with Save and Discard, at the top of the Today card | `src/modules/orbit/PastDrafts.tsx` | `PastDrafts` |
| Habit editor / mood settings | Dialogs | `src/modules/orbit/HabitManager.tsx`, `HabitPickers.tsx`, `MoodSettings.tsx` | `HabitManager`, `MoodSettings` |
| Day draft | The day's note to accept, redo or dismiss | `src/modules/orbit/DayDraftCard.tsx`, days in `draftDays.ts` | `DayDraftCard` |
| Mood bar and tags, sleep times | In Today and the day draft | `src/modules/orbit/MoodPicker.tsx`, `MoodBar.tsx`, `SleptFields.tsx` | same names |
| Year of moods | The first card of the yearly review: a dot per day around a moon, colours in `moodScale.ts` | `src/modules/orbit/MoodYear.tsx`, places in `yearRing.ts` | `MoodYear` |
| Finished, Sleep | Review cards | `src/modules/orbit/FinishedCard.tsx`, `SleepCard.tsx` | same names |
| Self-ticking choice | Lightning button in the habit editor | `src/modules/orbit/AutoPicker.tsx` | `AutoPicker` |

## 4. The Engine (tasks)

```
+--------------------------------------------------+
| title | view tabs | search | categories, sort/filter icons | Add |
| Pomodoro | capacity bar | bulk bar                 |
+--------------------------------------------------+
| task groups (list) or kanban columns             |
| snoozed section                                  |
+--------------------------------------------------+
 TaskForm drawer (add/edit)
```

| Region | What you see | File | Component/function |
|---|---|---|---|
| Page, view tabs, filters, groups | Main layout | `src/modules/tasks/TasksPage.tsx`, `TaskGroups.tsx` | `TasksPage`, `VIEWS`, `CollapsedGroup` |
| Task row | One task line | `src/modules/tasks/TaskItem.tsx` | `TaskItem` |
| Board | Kanban columns | `src/modules/tasks/KanbanBoard.tsx` | `KanbanBoard` |
| Add/edit form | Task drawer | `src/modules/tasks/TaskForm.tsx` | `TaskForm` (mounted globally via `LazyTaskForm` in `src/lib/motion/viewLoader.ts`, `TaskFormOverlay` in `src/components/FormOverlays.tsx`) |
| Snoozed list | Hidden-until tasks | `src/modules/tasks/TaskGroups.tsx`, `src/modules/tasks/TaskSnooze.tsx` | `SnoozedSection` |
| Today/Upcoming/Someday | Day views | `src/modules/tasks/TaskDayViews.tsx` | `TodayView`, `UpcomingView`, `SomedayView` |
| Search bar, sort/filter icon and popover | Toolbar, between the view tabs and Add Task | `src/modules/tasks/TaskViewMenu.tsx` | `TaskSearch`, `TaskViewMenu` |
| Header actions | Add Task and the more menu | `src/modules/tasks/TasksPage.tsx`, `src/components/layout/HeaderActions.tsx` | `HeaderActions` |
| Bulk actions | Selection bar | `src/modules/tasks/TaskBulkBar.tsx` | `TaskBulkBar` |
| Pomodoro | Timer | `src/modules/tasks/PomodoroTimer.tsx`, `PomodoroTask.tsx` | `PomodoroTimer` |
| Capacity bar | Load vs. work day | `src/modules/tasks/CapacityBar.tsx` | `CapacityCard` |
| Subtasks, completion, quick edit, repeat history, ambient sound, note link | Row extras | `src/modules/tasks/TaskSubtasks.tsx`, `TaskCompletion.tsx`, `TaskQuickEdit.tsx`, `TaskRepeatHistory.tsx`, `AmbientSound.tsx`, `TaskNoteLink.tsx` | file names |
| Hints | Up to two lines under the header; also on The Horizon and The Voyage | `src/components/links/Hints.tsx` | `PageHints` |
| Related | List of linked items with Send to and Link an item, near the end of the task form | `src/components/links/Related.tsx` | `RelatedList` |

## 5. The Horizon (calendar)

```
+--------------------------------------------------+
| header: Month/Week/Day/Agenda, calendar, accounts, header actions, more |
+---------------------------------+----------------+
| MonthGrid | TimeGrid | AgendaList | DayPanel      |
+---------------------------------+----------------+
 EventForm dialog, DeleteEventDialog
```

| Region | What you see | File | Component/function |
|---|---|---|---|
| Page, header, view switch | Layout | `src/modules/calendar/CalendarPage.tsx` | `CalendarPage` |
| Header actions | Add account, Reconnect, Disconnect, New Event and the more menu | `src/modules/calendar/CalendarPage.tsx`, `src/components/layout/HeaderActions.tsx` | `HeaderActions` |
| Month view | Day grid with dots | `src/modules/calendar/MonthGrid.tsx` | `MonthGrid`, `MonthDays` |
| Week/Day view | Hour grid | `src/modules/calendar/TimeGrid.tsx` | `TimeGrid` |
| Agenda view | List | `src/modules/calendar/AgendaList.tsx`, `EventRow.tsx` | `AgendaList`, `EventRow`, `TaskRow` |
| Side panel | Selected day | `src/modules/calendar/DayPanel.tsx` | `DayPanel` |
| Event editor / delete confirm | Dialogs | `src/modules/calendar/EventForm.tsx`, `DeleteEventDialog.tsx` | `EventForm`, `DeleteEventDialog` |
| Today in order | The day card above the calendar, hidden until it is shown from Edit layout | `src/modules/calendar/CalendarPage.tsx`, `src/components/day/` | `CardGrid`, `DAY_CARD` |
| Related | Linked items in the event editor | `src/components/links/Related.tsx` | `RelatedList` |
| Signed out account | A row with **Reconnect** above the toolbar for each expired Google account | `src/modules/calendar/CalendarPage.tsx` | `CalendarPage` |
| Google connect | Connect prompt (**Reconnect** after an expired sign-in); on desktop without keys, **Enter Google keys** opens the keys dialog | `src/modules/calendar/CalendarConnect.tsx`, `src/components/SetupKeysButton.tsx` | `ConnectPanel`, `SetupKeysButton` |

## 6. The Courier (mail)

```
+----------------------------------------------+
| header: Mark all as read, Refresh, more, Edit layout |
+----------------------------------------------+
| At a glance: bills due | subscriptions | orders | security |
+----------------------------------------------+
| All mail: search bar, every cached email     |
+---------------+---------------+--------------+
| Bills         | Subscriptions | Orders       |
+---------------+---------------+--------------+
| Security      | Accounts                     |
+---------------+------------------------------+
```

The cards sit on the shared card grid (page id `mail`). Each one is a file that also works alone when pinned to the home screen. One row high they show a number and lines that fit, higher ones scroll and lazy-load rows 30 at a time (`LazyList`). New mail has an `UnreadDot`.

| Region | What you see | File | Component/function |
|---|---|---|---|
| Page | Header buttons, errors, the grid; shows All mail again when a search comes from elsewhere | `src/modules/mail/MailPage.tsx` | `MailPage`, `Dashboard` |
| Card list | Sizes and settings of every card; the pinned versions | `src/modules/mail/specs.tsx`, `cards.tsx` | `mailCards` |
| Card data | One hook for the mail a card shows, its frame and list | `src/modules/mail/courier.tsx` | `useCourier`, `CourierFrame`, `MailList` |
| At a glance | The four headline numbers and what comes next | `src/modules/mail/HeadlinesCard.tsx` | `HeadlinesCard` |
| All mail | Search bar over every cached email | `src/modules/mail/AllMailCard.tsx` | `AllMailCard`, `MailRow` |
| Bills, orders, security | Rows that open for details | `src/modules/mail/DetailCards.tsx`, `mailRows.tsx` | `BillsCard`, `OrdersCard`, `SecurityCard`, `ItemRow` |
| Subscriptions | Service, price, next renewal, trial end or price change; a related button; an open row can log the renewal in The Vault, remove it or hide it | `src/modules/mail/SubscriptionsCard.tsx`, `src/lib/mail/subscriptions.ts` | `SubscriptionsCard`, `SubscriptionRow`, `useSubscriptionActions` |
| Hints | Up to two lines under the header | `src/components/links/Hints.tsx` | `PageHints` |
| Accounts/connect | Gmail and Outlook buttons, with **Enter keys** on desktop while a key is missing | `src/modules/mail/AccountsCard.tsx`, `connect.tsx`, `src/components/SetupKeysButton.tsx` | `AccountsCard`, `ConnectButtons`, `SetupKeysButton` |
| Expired login toast | "... is signed out" with **Open**, for The Courier and The Horizon | `src/components/LoginAlerts.tsx`, `src/lib/app/announce.ts` | `LoginAlerts`, `announce` |
| Background fetch | Invisible | `src/modules/mail/MailAutoFetch.tsx` | `MailAutoFetch` |

## 7. The Vault (financials)

```
+---------------------------------------------------+
| Money | Wishlist tabs                             |
| Money: Period, currency, Quick Add, Categories, Rules, Recurring, Import CSV, Sync (HeaderActions), Edit layout |
| Card grid (3 columns):                            |
| Summary (3)                                       |
| Cash Flow (2)           | Spending Breakdown (1x2)|
| Net Savings Trend (2)   |                         |
| Budgets (1x2) | Upcoming (2x2)                    |
| Accounts (2x2)          | Savings Goals (1x2)     |
| Transactions (3x3)                                |
| Wishlist: link field, Import a cart, Check all prices, Edit layout, then the Wishlist card (3x3) |
+---------------------------------------------------+
 TransactionDrawer, Categories/Recurring/Rules/CSV/Receipt dialogs
```

| Region | What you see | File | Component/function |
|---|---|---|---|
| Money and Wishlist tabs | Top of the page; the last one opened is remembered (`luna-vault-tab`) | `src/modules/financials/FinancialsPage.tsx` | `FinancialsPage` |
| Money tab | Header, dialogs and the card grid | `src/modules/financials/FinancialsPage.tsx` | `MoneyView` |
| Card list | Sizes, settings and names of the cards, also for the home page | `src/modules/financials/specs.tsx`, `cards.tsx` | `vaultCards`, `wishlistCards`, `wishlistPin` |
| Card data | Period and currency of the page, or the card's own on the home page; typed text kept while a card is hidden | `src/modules/financials/vaultView.ts`, `VaultFrame.tsx`, `vaultTab.ts` | `useVault`, `useKept`, `VaultFrame`, `vaultTab` |
| Summary card | Income, Spent, Net, Savings rate with the period before; months when tall | `src/modules/financials/SummaryCard.tsx` | `SummaryCard` |
| Wishlist tab | Notice when the saved list was damaged; link field with Add, Import a cart and Check all prices; the Wishlist card with Wanted, Carts and Bought tabs, one group per store with its total | `src/modules/financials/wishlist/WishlistView.tsx` | `WishlistView`, `WishlistCard` |
| Wishlist item | Picture, price, discount, lowest and highest since the first day, target, budget fit; related, check, edit, bought and delete buttons | `src/modules/financials/wishlist/WishlistRows.tsx` | `ItemRow` |
| Imported cart | One card per store: total, read again, remove from Luna; each line can join the wishlist | `src/modules/financials/wishlist/WishlistRows.tsx` | `CartCard`, `CartRow` |
| Wishlist dialogs | Edit item (also adds one sent from another item), mark as bought, import a cart | `src/modules/financials/wishlist/WishlistDialogs.tsx` | `EditItemDialog`, `BoughtDialog`, `CartDialog` |
| Wishlist home card | Total, targets reached and the best discounts; opens the Wishlist tab | `src/modules/financials/wishlist/WishlistSummary.tsx` | `WishlistSummary` |
| Wishlist auto-run | Invisible; checks one due price every 3 minutes, each item about once a day, and sends price alerts | `src/modules/financials/wishlist/WishlistAutomation.tsx` | `WishlistAutomation` |
| Header buttons | Quick Add, then icon buttons the user can hide | `src/modules/financials/FinancialsPage.tsx`, `src/components/layout/HeaderActions.tsx` | `HeaderActions` section `vault` |
| Sync | Scans 365 days of Gmail for card alerts and e-Transfers, then fetches connected banks | `src/modules/financials/useMailSync.ts`, `src/modules/financials/mailImport.ts`, `src/hooks/useBanks.ts` | `useMailSync`, `importMailTransactions`, `useBankSync` |
| Connected banks | Bottom of the Accounts card: connect, sign in again, disconnect (Plaid); synced accounts have no delete button | `src/modules/financials/BankLinks.tsx`, `src/hooks/useBanks.ts`, `src/modules/financials/bankImport.ts`, `src/lib/finance/bank.ts` | `BankLinks`, `useConnectBank`, `importBank`, `planBankImport` |
| Charts | Cash flow, spending, savings, and net worth in the Accounts card; an icon at the top right of each opens its style picker | `src/modules/financials/VaultCharts.tsx` | `CashFlowChart`, `CategoryChart`, `SavingsTrend`, `NetWorthChart` |
| Chart kit | Plots, axes, legend, tooltip, empty and loading looks | `src/components/charts/Chart.tsx`, `plots.tsx`, `axis.ts`, `Tip.tsx` | `Chart`, `ChartPlot`, `ChartFrame`, `axisLabels`, `Tip` |
| Chart style picker | Icon row with only the styles that fit the data | `src/components/charts/StylePicker.tsx`, `data.ts`, `chartStyles.ts` | `StylePicker`, `StyleButton`, `fittingStyles`, `useChartStyle` |
| Currency bar | All / USD / CAD pills beside Period, shown once a USD transaction exists; scopes the summary tiles, charts and list (All converts USD to CAD) | `src/modules/financials/FinancialsPage.tsx`, `src/components/ui/pill-tabs.tsx`, `src/lib/finance/fx.ts` | `FinancialsPage`, `PillTabs`, `inView`, `useUsdCad` |
| Transactions card | Search, category filter and rows; each row's currency badge flips USD/CAD, USD rows show the CAD amount muted | `src/modules/financials/TransactionsCard.tsx` | `TransactionsCard` |
| Transaction drawer | Add and edit form (USD/CAD select) with a Related list when editing, also opened from other pages | `src/modules/financials/TransactionDrawer.tsx`, `src/components/links/Related.tsx` | `TransactionDrawer`, `RelatedList` |
| Hints | Up to two lines under the header of the Money tab | `src/components/links/Hints.tsx` | `PageHints` |
| Panels | Budgets, bills, accounts, goals (always CAD, USD converted) | `src/modules/financials/VaultPanels.tsx` | `BudgetsCard`, `UpcomingCard`, `AccountsCard`, `GoalsCard` |
| Dialogs | Recurring, rules, CSV, receipt | `src/modules/financials/VaultDialogs.tsx` | `RecurringDialog`, `RulesDialog`, `CsvImportDialog`, `ReceiptDialog` |
| Auto-run | Invisible; imports mail purchases and e-Transfers, and syncs banks every 6 hours | `src/modules/financials/VaultAutomation.tsx` | `VaultAutomation` |

## 8. The Ledger (trades)

```
+----------------------------------------------+
| Header: Add trade, Mark all as read, Sync, Import CSV (HeaderActions), Edit layout |
| Filters: search, account, kind, period, tag, currency |
| Card grid (3 columns):                       |
| Rules today | Results (2)                    |
| Risk and discipline (3)                      |
| Cumulative P/L (2) | P/L by ticker (1x2)     |
| Daily P/L (2)      |                         |
| Benchmark (3)                                |
| Journal insights: nine tabs + panel (3x2)    |
| Trades: section tabs + tables (3x3)          |
+----------------------------------------------+
 TradeDialog, PositionDialog, MissedTradeDialog, ContributionRoom
```

| Region | What you see | File | Component/function |
|---|---|---|---|
| Page, header, filters | Header buttons, filter row, dialogs, the grid; loading screen `LedgerSkeleton` in `src/components/ui/dashboard-skeletons.tsx` | `src/modules/trades/TradesPage.tsx` | `TradesPage`, `Ledger` |
| Card list | Sizes, settings and names of the cards, also for the home page; the nine `insight-*` cards start hidden | `src/modules/trades/specs.tsx`, `cards.tsx` | `ledgerCards` |
| Card data | The filters of the page, or the card's own period and currency on the home page; loading, empty and failed states | `src/modules/trades/ledgerView.ts`, `LedgerFrame.tsx` | `useLedger`, `ledgerView`, `LedgerFrame`, `LedgerChart` |
| Results, Risk and discipline | Realized P/L and the other results, P/L by month when tall; unit dropdown and 8 figures, results in R when tall | `src/modules/trades/StatsCards.tsx` | `StatsCard`, `FiguresCard` |
| Trades card | Section tabs and their panel | `src/modules/trades/TradesListCard.tsx` | `TradesListCard` |
| Tables | Closed, open, orders, tags, FX | `src/modules/trades/TradeTables.tsx` | `ClosedTable`, `OpenTable`, `OrdersTable`, `TagsTable`, `FxTable` |
| Not taken tab | Paper trades skipped or passed on, "Not taken" badge, add/edit/delete | `src/modules/trades/MissedTrades.tsx` | `MissedTrades`, `MissedTradeDialog`, `NotTakenBadge` |
| Benchmark card | Your equity against buy and hold | `src/modules/trades/BenchmarkCard.tsx` | `BenchmarkCard` |
| Journal insights | Tabs Analysis, Results, Rules, Missed, After a loss, Adherence, Breakdown, Fees, Exposure over one panel; the chosen tab is remembered. Each tab is also a hidden card | `src/modules/trades/LedgerInsights.tsx`, `ledgerTabs.ts` | `InsightsCard`, `InsightCard` |
| Dividends, ACB | Tax sections | `src/modules/trades/LedgerSections.tsx` | `DividendsTable`, `AcbSection` |
| Charts | Cumulative P/L, P/L by ticker and Daily P/L on `src/components/charts`, each with a style button | `src/modules/trades/TradesCharts.tsx` | `CumulativeCard`, `TickerCard`, `CalendarCard` |
| Search | Ledger search | `src/modules/trades/LedgerSearch.tsx` | file |
| Dialogs | Add trade / position; Related list when editing a trade | `src/modules/trades/TradeDialog.tsx`, `src/modules/trades/PositionDialog.tsx`, `src/components/links/Related.tsx` | `TradeDialog`, `PositionDialog`, `RelatedList` |
| Journal editor | Plan, review, collapsible More (setup, style, event day, planned entry, MAE/MFE, sector) | `src/modules/trades/PositionDialog.tsx` | `JournalFields` |
| AI feedback and analysis | AI feedback section (ask, stream, save or remove) in the journal editor and the not-taken dialog; AI journal analysis card first in the stat cards grid; quiet off hint when the provider is None | `src/modules/trades/LedgerAi.tsx`, prompts in `src/lib/trades/ledgerAi.ts` | `TradeFeedback`, `JournalAnalysis`, `AiOffHint` |
| Registered room | TFSA/RRSP room | `src/modules/trades/ContributionRoom.tsx` | file |
| Settings | Show results in Dollars/R, account size, Ledger AI provider and model | `src/components/views/settings/LedgerSettings.tsx`, `src/modules/trades/AccountSizeInput.tsx` | `AccountSizeInput` |
| Mark all as read, unread dots | Icon button left of Sync; dot beside new fills in Closed, Open and Orders | `src/modules/trades/TradesPage.tsx`, `shared.tsx`, state in `src/lib/trades/ledgerRead.ts` | `Ledger`, `UnreadDot` |
| Rules today | Card above the stats: option trades, losses, largest risk, alerts | `src/modules/trades/RulesCard.tsx`, logic in `src/lib/trades/tradeRules.ts` | `RulesCard` |

## 8a. The Voyage (jobs)

| Region | What you see | File | Component/function |
|---|---|---|---|
| Page | Header with icon buttons: Search, Apply, Sync profile, Clear cache, Import resume, Job search settings, Import CSV; Add application | `src/modules/jobs/JobsPage.tsx` | `JobsPage` |
| Card grid | Chat, Needs you and Applications by default; Next interview, Applications per week, Call prep and Call notes start hidden; every card but the chat can be pinned to home | `src/modules/jobs/cards.tsx` (cards that load their own data: `JobCards.tsx`, `CallCards.tsx`; page panels in the grid: `pageCards.tsx`; weekly chart data: `weekChart.ts`) | `VOYAGE_CARDS`, `PageCard`, `NextCard`, `WeeksCard`, `PrepCard`, `DebriefCard` |
| Chat card | Past chats, new chat, messages with links to cards, what Claude thought and did (`src/modules/chat/StepList.tsx`), the attached posting, attached images, Score, Tailor resume and Apply under the box | `src/modules/jobs/VoyageChat.tsx` (the card both chats share: `src/modules/chat/ChatPanel.tsx`, images: `src/components/ChatImages.tsx`, state: `chatStore.ts`, runs: `server/ai/jobSkill.ts`, past chats: `src/modules/observatory/PastChats.tsx`) | `VoyageChat` |
| Needs you | Due follow-ups, replies and calls; the number and what fits at one cell | `src/modules/jobs/JobCards.tsx`, rows in `NeedsYou.tsx` | `NeedsCard`, `NeedsYou` |
| Which role is this about? | At the top of the Applications card: job mails that fit several roles; the rest update by themselves | `src/modules/jobs/MailSuggestions.tsx`, `useMailUpdates.ts` | file |
| Tabs and cards | Found, Prepared, Applied, Interviews, Offers, Rejected, Skipped, Profile; search; per card: open posting, find in emails, update state, ask | `src/modules/jobs/Applications.tsx` (tab names: `voyageTabs.ts`, on home: `ApplicationsCard` in `JobCards.tsx`, tracker file: `tracker.ts`, kept in step with notes: `useTrackerSync.ts`) | `Applications` |
| Application detail | Facts, Related, call notes, prep, log | `src/modules/jobs/JobDetail.tsx`, `src/components/links/Related.tsx` | `JobDetail`, `RelatedList` |
| Update state popup | State, date, furthest round, note | `src/modules/jobs/StateDialog.tsx` | file |
| Job search settings | The job folder's preferences and companies | `src/modules/jobs/SkillSettings.tsx` (`preferences.ts`) | file |
| Application | Contact, log, prep, after-call box | `src/modules/jobs/JobDetail.tsx`, `Prep.tsx`, `Debrief.tsx` | file |
| Dialogs | Add or edit, CSV import | `src/modules/jobs/JobDialog.tsx`, `ImportDialog.tsx` | file |
| Settings | Job folder, job notes folder, job data folder, AI for each task | `src/components/views/settings/VoyageSettings.tsx`, `src/components/views/settings/VaultFolderInput.tsx`, `src/components/views/settings/TaskAis.tsx` | `skill.ts`, `src/lib/settings/taskAi.ts` |

## 8b. The Signal (posts)

| Region | What you see | File | Component/function |
|---|---|---|---|
| Page | Header with the X / LinkedIn / Instagram switch (filters everything but Last run, Priorities and Lessons; Instagram swaps the lists for the reels panel) and icon-only Run today, Draft (`draftPosts.ts`), Study (`studyPrompt.ts`), Sync, Import rules and Write a post; a card grid below; sign-in, new post, Instagram setup and the filming question sit above the grid | `src/modules/posts/PostsPage.tsx` | `PostsPage` |
| Card grid | Chat and Posts (Reels on Instagram) by default; Replies waiting, Results, Results over time, Priorities, Lessons and Last run start hidden; every card but the chat can be pinned to home | `src/modules/posts/cards.tsx` (cards that load their own data: `SignalCards.tsx`) | `SIGNAL_CARDS`, `RepliesCard`, `ResultsCard`, `WeeksCard`, `LessonsCard` |
| Posts card | Add results, then one row of even tabs (by status, then Comments, Replies, Dropped, Studied, Last run, Priorities, Results, Lessons) over a panel that scrolls; a plain list on home | `src/modules/posts/PostsPage.tsx` (Add results: `AddResults.tsx`, tab names: `tabs.ts`, on home: `PostsCard` in `SignalCards.tsx`) | `PostsPage` |
| Sync button | Widens while it runs and shows how many posts, comments and replies it found | `src/modules/posts/SyncButton.tsx` (counts: `syncProgress.ts`, the sync: `useSync.ts`) | `SyncButton` |
| Comments tab | Comments you posted, newest first, with a link | `src/modules/posts/CommentCard.tsx` (note: `comments.ts`) | `CommentCard` |
| Platform switch | X, LinkedIn, Instagram, posts that are due, and a dot where Claude works or waits | `src/modules/posts/SitePicker.tsx` | `SitePicker` |
| Chat card | One per platform: past chats, messages without the text their cards show, what Claude thought and did (`src/modules/chat/StepList.tsx`), today's run with its steps, links to the cards of each answer, rule offers, the attached post, attached images | `src/modules/posts/SignalChat.tsx` (the card both chats share: `src/modules/chat/ChatPanel.tsx`, images: `src/components/ChatImages.tsx`, Claude Code: `viaClaude.ts`, state: `chatStore.ts`, prompt and changes: `chatAi.ts`, card rules, link names and the text filter: `answerCards.ts`, Run today: `routine.ts`, `analysis.ts` and `server/ai/claudeRun.ts`, rows: `src/modules/observatory/ChatRow.tsx`) | `SignalChat`, `Turn`, `Saved`, `Past` |
| Replies tab | Who commented on your posts, with a drafted response under each (copy, and after Send or a copy, Mark as posted and Not posted yet); Draft responses button | `src/modules/posts/AnswerCard.tsx` (note: `replies.ts`, actions: `useAnswers.ts`) | `ReplyCard` |
| Drafted comments | At the top of the Comments tab, and under Dropped: who, their post, why, every wording, warnings, link; a posted one shows when opened from the chat | `src/modules/posts/AnswerCard.tsx`, `CardDetails.tsx`, `TextEditor.tsx` | `AnswerCard`, `Wordings` |
| Sign in to sync | Which site needs a sign-in, after a sync | `src/modules/posts/SignInToSync.tsx` | file |
| Import rules dialog | Notes, Claude sessions, files, paste, then the rules to keep | `src/modules/posts/ImportRulesDialog.tsx` | file |
| Post card and editor | Text, why, best time, image, first comment, held back answer, warnings, count, Edit, Queue, Send, Mark as posted (after Send), results | `src/modules/posts/PostCard.tsx`, `CardDetails.tsx`, `PostEditor.tsx`, `TextEditor.tsx` | file, `PostDetails` |
| Last run and Priorities tabs | Newest day of the log, priorities note | `src/modules/posts/RoutineCards.tsx` | `LastRun`, `Priorities` |
| Results and Lessons tabs | Medians, best and worst, your rules, lessons | `src/modules/posts/Insights.tsx` | `Results`, `Lessons` |
| Instagram: reels panel | Set up card, permission to film, tabs Ideas, Ready, Reels, Posts, Comments, Dropped, Studied, Last run, Results, Lessons; releases without a reel on top of Ideas | `src/modules/posts/reels/ReelsPanel.tsx`, `ReelSetup.tsx` (state and actions: `useReelStudio.ts`, notes: `useReels.ts`, `model.ts`) | `ReelsPanel`, `Allow`, `Released` |
| Instagram: reel card | Cover and video (or, with no file, the synced cover or a placeholder that opens Instagram), buttons to show both in Luna Files, openings, caption, pinned comment, link message, location, collaborators, AI label, alt text, stars, numbers, Remix, Reuse, Write what is missing, Make this reel, Send | `src/modules/posts/reels/ReelCard.tsx`, `ReelMedia.tsx`, `ReelEditor.tsx` | file |
| Studied tab | On all three platforms: a box to paste links, then a card for each post or reel by someone else, with Lasting, Trend, Older or Not studied yet, why it worked, what it means for you and what to try | `src/modules/posts/StudiedPanel.tsx` (note and rules: `studied.ts`, loading: `useStudied.ts`, what Claude is told: `studyPrompt.ts`, Study button: `PostsPage.tsx`, watching the reels: `reels/watch.ts`) | `StudiedPanel`, `StudiedCard` |
| Instagram: comments | Who commented, who wants the link, drafted answers | `src/modules/posts/reels/ReelComments.tsx` | `ReelCommentCard`, `DraftAnswers` |
| Instagram: results | Every reel with its numbers, medians by project, length and style | `src/modules/posts/reels/ReelResults.tsx` | file |
| Settings | Drafts at a time, posts per study, a vault folder for LinkedIn, X, reel notes and shared notes, AI for each task, project folders Claude may read, skills Claude follows, reels folder, Instagram name, Let Claude film and render | `src/components/views/settings/SignalSettings.tsx`, `src/components/views/settings/VaultFolderInput.tsx`, `src/components/views/settings/TaskAis.tsx`, `src/components/views/settings/SkillUpdates.tsx` (server: `server/ai/skills.ts`), `src/modules/posts/ProjectFolders.tsx`, `src/modules/posts/reels/ReelSetup.tsx` | `ProjectFolders`, `ReelsFolder`, `InstagramName` |

## 9. The Atmosphere (weather)

| Region | What you see | File | Component/function |
|---|---|---|---|
| Page, header | City picker and Edit layout above the cards; asks for a city until one is picked | `src/modules/weather/WeatherPage.tsx`, `CityPicker.tsx` | `WeatherPage`, `CityPicker` |
| Card list | Ids, names, sizes and settings of every card; the home screen loads them from `cards.tsx` | `src/modules/weather/specs.tsx`, `cards.tsx` | `weatherCards` |
| Card frame, hourly charts | Loads the picked city's weather | `src/modules/weather/weatherCard.tsx` | `weatherCard`, `HourChart` |
| Right now, Hourly forecast, Chance of precipitation, Extended forecast, Sun & Moon, Wind details | Cards | `src/modules/weather/WeatherCards.tsx` | `CurrentCard`, `HourlyCard`, `RainCard`, `ForecastCard`, `SunMoonCard`, `WindCard` |
| Air quality, UV index, daylight bar | Cards | `src/modules/weather/AirSunCards.tsx` | `AirQualityCard`, `UvCard`, `DaylightBar` |
| Location dialog | Pick location | `src/modules/weather/LocationDialog.tsx` | file |

## 10. The Archive (notes)

```
+--------------+-----------------------------+------------+
| tags/search  | NoteList / QuickNotes       | NoteReader |
|              |                             | connections|
+--------------+-----------------------------+------------+
 NoteEditor
```

| Region | What you see | File | Component/function |
|---|---|---|---|
| Page layout | Panes | `src/modules/archive/ArchivePage.tsx` | `ArchivePage` |
| Header actions | Quick Add and the more menu | `src/modules/archive/ArchivePage.tsx`, `src/components/layout/HeaderActions.tsx` | `HeaderActions` |
| Tags | Tag cloud/chips | `src/modules/archive/TagCloud.tsx` | `TagCloud`, `TagChip` |
| List | Note rows | `src/modules/archive/NoteList.tsx`, `ArchivePage.tsx` (`QuickNotes`) | `NoteList`, `NoteRow`, `QuickNotes` |
| Reader and links | Rendered note, backlinks | `src/modules/archive/NoteReader.tsx`, `NoteConnections.tsx` | `NoteReader`, `NoteConnectionsPanel` |
| Related | Linked items under Connections | `src/components/links/Related.tsx` | `RelatedList` |
| Editor | Edit note | `src/modules/archive/NoteEditor.tsx` | `NoteEditor` |
| No vault | Empty state | `src/modules/archive/VaultUnavailable.tsx` | `VaultUnavailable` |
| Markdown render | Note body, mermaid diagrams, embedded PDFs and single PDF pages | `src/components/Markdown.tsx`, `Diagram.tsx`, `VaultPdf.tsx` | `Markdown`, `Diagram`, `VaultPdf` |

## 11. The Observatory (study)

```
+----------------------------------------------+
| StudyHeader (goal ring) | tabs Topics | Deep Sky  |
| Topic card grid  /  DeepSkyView               |
+----------------------------------------------+
 CoursePage: Overview | Subtopics | Resources | Grades (courses only) | AI
 AI tab: past chats | chat + AI picker | usage and files / side chat
 plus Inbox / Pool / Review / Reader / Ask about every topic views
```

| Region | What you see | File | Component/function |
|---|---|---|---|
| Page, tabs | Landing | `src/modules/observatory/ObservatoryPage.tsx` | `ObservatoryPage`, `StudyHeader`, `GoalRing` |
| Topic cards (archived ones have a dotted border) | One movable card per topic | `src/modules/observatory/TopicCard.tsx`, `cards.tsx` | `TopicCard`, `topicDef`, `pinnedTopics` |
| Deep Sky tab | Project ideas | `src/modules/observatory/deepsky/DeepSkyView.tsx` | `DeepSkyView` |
| Topic page (a course is one kind of topic) | Tabs Overview/Subtopics/Resources/Grades/AI | `src/modules/observatory/CoursePage.tsx` | `CoursePage` |
| Resources / grades tabs | Files, marks; file search box with PDF file names beside titles; Back from the reader restores the list scroll | `src/modules/observatory/ResourcesTab.tsx`, `GradesTab.tsx`, `FileSearch.tsx` | `ResourcesTab`, `GradesTab`, `FileSearch` |
| Subtopic panel | Subtopic detail, links, drafts, Related | `src/modules/observatory/TopicPanel.tsx`, `TopicLinks.tsx`, `TopicDrafts.tsx` | file names |
| Inbox / pool | Unsorted PDFs, question pool; header icon buttons Accept all / Accept selected / Reject selected / Reject all, per-question icon buttons (Edit, Show source, Re-read, Accept, Reject, Restore) | `src/modules/observatory/InboxView.tsx`, `PoolView.tsx`, `IconAction.tsx` | `InboxView`, `PoolView`, `PoolAction` |
| Review (flashcards) | FSRS review | `src/modules/observatory/ReviewView.tsx`, `QuestionEditor.tsx` | `ReviewView`, `QuestionEditor` |
| PDF reader | Reader + AI; animated full screen; AI mark overlay on each page (hover or focus shows a note, drag to move, drag an edge to resize, delete button, toolbar Hide/Show AI marks); toolbar Show in File Explorer; toolbar Rotate left (90° counterclockwise per click); half a screen of blank space after the last page | `src/modules/observatory/ReaderView.tsx`, `PageView.tsx` (a page and its marks), `useSmoothZoom.ts`, `captureBox.ts`, `ReaderAi.tsx`, `marks.ts` | `ReaderView`, `PageView`, `MarkView`, `ReaderAi` |
| AI tab and Ask about every topic | Past chats (new, search, pin, rename, delete); the chat with diagrams and embedded PDF pages, and its provider, model and effort under it; tokens, context window and file list; side chat about highlighted text; drag the dividers to resize | `src/modules/observatory/AskWorkspace.tsx`, `AskDivider.tsx`, `askChats.ts`, `AskButton.tsx` (home button) | `AskWorkspace`, `AskDivider`, `AskButton` |
| AI chat | Ask panel; reader chats saved per PDF and restored on reopen; highlighted answer text quoted above the question box | `src/modules/observatory/AiChat.tsx`, `quote.ts`, `AiHistory.tsx`, `chatStore.ts` | file names |
| Priority map, work input | Study planning | `src/modules/observatory/PriorityMap.tsx`, `WorkInput.tsx`, `WorkReview.tsx` | file names |
| Dialogs | New/edit topic with its course switch, outline merge | `src/modules/observatory/CourseDialog.tsx`, `OutlineMergeDialog.tsx` | file names |
| Palette commands | Observatory entries in search | `src/modules/observatory/ObservatoryCommands.tsx` | file |
| Review reminder | Nag | `src/modules/observatory/ReviewReminder.tsx` | file |
| Settings block | Observatory settings, incl. Saved AI chats cap (`ObservatoryChatCapInput`), Keep a topic map and Save AI chats in (`ObservatoryChatStoreSelect`) | `src/modules/observatory/ObservatorySettingsSection.tsx` | file |

## 12. The Nebula (Claude chat client)

```
+-----------+-----------------------------------+
| Project   | NebulaToolbar (model, context)    |
| Sidebar   |-----------------------------------|
|           | ChatView (messages)               |
|           | composer; DiffReview / NebulaCli  |
+-----------+-----------------------------------+
```

| Region | What you see | File | Component/function |
|---|---|---|---|
| Page layout | Panes | `src/modules/nebula/NebulaPage.tsx` | `NebulaPage`, `DiffReviewPane`, `NebulaCliPane` |
| Project list | Left sidebar | `src/components/nebula/ProjectSidebar.tsx` | `ProjectSidebar` |
| Top toolbar | Model, context meter | `src/components/nebula/NebulaToolbar.tsx` | `NebulaToolbar`, `ContextMeter` |
| Messages | Chat transcript, tool blocks | `src/components/nebula/ChatView.tsx` | `ChatView`, `MessageView`, `BlockView` |
| Diff | Review changes | `src/components/nebula/DiffReview.tsx` | `DiffReview` |
| Embedded CLI | Terminal pane | `src/components/nebula/NebulaCli.tsx`, `src/components/nebula/TerminalPane.tsx` | `NebulaCli`, `TerminalPane` |
| Token panel, tips, setup | Extras | `src/components/nebula/TokenPanel.tsx`, `NebulaTip.tsx`, `NebulaSetupCard.tsx` | file names |
| Dialogs | New project, instructions, saved prompts | `src/components/nebula/NewProjectDialog.tsx`, `ProjectInstructionsDialog.tsx`, `SavedPromptsMenu.tsx` | file names |
| Theme colours | Nebula accent picker (themed popover swatches) | `src/components/nebula/NebulaThemeControls.tsx`, `src/components/ui/color-picker.tsx` | `ColorSwatchButton` |
| Settings block | Nebula settings | `src/components/nebula/NebulaSettingsSection.tsx` | file |

## 13. The Portal (embedded web apps)

| Region | What you see | File | Component/function |
|---|---|---|---|
| Page and empty state | Container for native webviews | `src/modules/portal/PortalPage.tsx`, `PortalScreen.tsx` (frame and failure, shared with The Arcade), `followHost.ts` (webview placement) | `PortalPage`, `EmptyState` |
| App bar | App icons, badges | `src/components/portal/PortalNavbar.tsx` | `PortalNavbar`, `AppIcon`, `Badge` |
| Add app dialog | New app form | `src/components/portal/AddPortalAppDialog.tsx` | `AddPortalAppDialog` |
| Loading | Skeleton | `src/components/portal/PortalSkeleton.tsx` | file |

## 14. Terminal

| Region | What you see | File | Component/function |
|---|---|---|---|
| Home tile, palette row | Open the Luna Terminal window; there is no page | `src/pages/Index.tsx` | `openTerminalWindow` (`src/lib/native/terminalNative.ts`, `src-tauri/src/terminal.rs`) |
| Title bar and tabs | Tabs, new tab, other shells, settings, window buttons | `src-taskbar/src/term/view.rs` (tab strip shared with Luna Files: `src-taskbar/src/files/views/chrome.rs`) | file |
| Panes | Shell output, colours, cursor, links, failed-command marks | `src-taskbar/src/term/paint.rs` | file |
| Find bar, suggestions, stopped shell, questions | Drawn over the panes | `src-taskbar/src/term/view.rs` | file |
| Menus | Shells, settings, tab and pane right-click | `src-taskbar/src/term/app.rs` | file |
| Windows, mouse and keys | One process for all windows | `src-taskbar/src/term/host.rs`, `term/host/` | `shortcut` |

## 15. The Arcade (fun)

| Region | What you see | File | Component/function |
|---|---|---|---|
| Page | Games list/scores | `src/modules/fun/FunPage.tsx` | `FunPage`, `Stat` |
| Game logic | Games | `src/lib/portal/funGames.ts`, `src/lib/portal/funStore.ts` | files |

## 16. Settings

```
+-----------------+--------------------------------+
| search box      | Section (one visible at a time)|
| left nav list   |  rows: Row / toggles / inputs  |
+-----------------+--------------------------------+
```

Section ids: shortcuts, keymap, modules, navbar, startup, taskbar, files, converter, ai, vault, nebula, engine, notifications, orbit, ledger, observatory, mail, atmosphere, theme, backgrounds, privacy, performance, install, diagnostics.

| Region | What you see | File | Component/function |
|---|---|---|---|
| Page, search, left nav | Frame | `src/components/views/SettingsPage.tsx`, `src/components/views/settings/rows.tsx` (`Section`, `Row`). Each section's rows are in `src/components/views/settings/<Name>Settings.tsx` | `SettingsPage`, `Section`, `Row`, `SECTION_ICONS` |
| Section titles/search index | Names used by nav and search | `src/lib/settings/settingsSections.ts` | file |
| The Pulse | Section backdrops switch | `src/components/views/SettingsPage.tsx` (section `home`) | `HomeBackdropsSwitch` |
| Layout presets | In The Pulse: name, order, duplicate, delete, look, days and hours, shortcut | `src/components/views/settings/PresetSettings.tsx` | `PresetSettings` |
| Navigation / Packages | Tab order, install/uninstall | `src/components/views/settings/NavigationSettings.tsx`, `ModuleSettings.tsx` | `NavigationSettings`, `ModuleSettings` |
| Appearance | Theme, Flux Lines, preview, colour theme, chart and status colours, fonts, look of the app or one section | `src/components/views/settings/AppearanceSettings.tsx`, `lookControls.tsx` | `AppearanceSettings`, `LookSettings`, `Preview` |
| Look of the native programs | Accent, status colours and font of the taskbar, Luna Files or Luna Terminal | `src/components/views/settings/ProgramLook.tsx` | `ProgramLook` |
| Backgrounds | Image, blur, opacity | `src/components/views/settings/BackgroundsSettings.tsx`, `inputs.tsx` | `BackgroundsSettings`, `ImagePicker`, `PercentSlider` |
| In-app shortcuts | Keymap editor, asks when a key is taken | `src/components/views/settings/KeymapSettings.tsx` | `KeymapSettings` |
| Data | Export, import with a list of changes, undo | `src/components/views/settings/DataSettings.tsx` | `DataSettings` |
| AI / API keys | Provider settings, Claude may use the browser, Browser for Claude (Chrome or Vela), Vela program | `src/components/views/settings/AiSettings.tsx`, `CourierSettings.tsx`, `StartupSettings.tsx` | `AiSettings`, `CourierSettings`, `SetupKeysRow` |
| AI plans and accounts | Claude, Codex and Gemini plans, the accounts of each | `src/components/AiPlans.tsx` | `AiPlans`, `PlanRow` |
| AI per feature | An AI and model for each assistant feature | `src/components/AssistantFeatures.tsx` | `AssistantFeatures` |
| Notifications | Windows or Luna, reminders, DND | `src/components/views/settings/NotificationSettings.tsx` | `NotificationSettings`, `TestNotificationButton` |
| Install & update | Updater, Reinstall, installers | `src/components/views/InstallerSection.tsx` | file |
| Category editor | Finance categories; row and new-category colour open the themed picker popover | `src/components/views/CategoryManager.tsx`, `src/components/ui/color-picker.tsx` | `FinancialRow`, `ColorSwatchButton` |
| Taskbar settings | Master switch, hiding, a switch per ring and item, look, keys, screenshot and recording keys, dictation key, pill, stocks, Claude hooks | `src/modules/taskbar/TaskbarSettingsSection.tsx` | `TaskbarSettingsSection` |
| Files settings | Master switch, Open Files, theme, motion, hidden files, extensions | `src/modules/files/FilesSettingsSection.tsx` | `FilesSettingsSection` |
| Right-click menu of Luna Files | Actions on or off, order, letters, reset | `src/modules/files/MenuSettings.tsx` | `MenuSettings` |
| Converter settings | Converter block: output, options, tools, presets | `src/modules/converter/ConverterSettingsSection.tsx`, `src/modules/converter/PresetEditor.tsx` | `ConverterSettingsSection`, `PresetEditor` |
| Observatory / Nebula blocks | Own settings | `src/modules/observatory/ObservatorySettingsSection.tsx`, `src/components/nebula/NebulaSettingsSection.tsx` | files |
| Shortcut dialog | Records a global hotkey, or a screenshot or recording key | `src/components/KeyDialog.tsx`, `src/components/HotkeySettingsDialog.tsx` | file |
| API keys dialog | Key entry | `src/components/SetupKeysDialog.tsx` | file |

## 17. Taskbar (separate program, Rust, `src-taskbar/`)

Bottom or top of every screen. It draws itself; no web page is involved.

```
 [pill (chats, music ...) | mail tasks ledger vault cards habits | weather]  [apps]  [rings | AI plan]  [tray]  [bin, time, GitHub, converter, task manager, terminal]  [Wi-Fi volume battery | clock | calendar]
                      | click
                      v
 +----------------------------------------------------------------------+
 | Now Luna Agents Convert Stash System Startup Apps Stocks Focus Notes |
 | active tab                                                           |
 +----------------------------------------------------------------------+
```

| Region | What you see | File | Component/function |
|---|---|---|---|
| Pieces of the bar | Weather, pill, app icons, tray icons, rings, AI plan, status, clock | `src-taskbar/src/views/bar.rs` | `plan`, `draw`, `plan_rings` |
| What the pill shows | One thing at a time, the most urgent first (dictation: `start_talking`, `written` in `src-taskbar/src/app/shots.rs`, `src/lib/ai/dictation.ts`) | `src-taskbar/src/pill.rs` | `pick`, `mode` |
| Downloads tidy-up in the pill | A new file's name and folder, with Move, another folder, not now, then Undo | `src-taskbar/src/tidy.rs` (drawn by `views/bar.rs`; watching and moving: `sys/downloads.rs`; AI: `src/modules/taskbar/tidy.ts`) | `offer`, `dress_tidy`, `folder_menu` |
| Luna's icons and the calendar icon | Counts on mail, tasks, Ledger, Vault, review cards, habits and today's events | `src-taskbar/src/views/bar.rs` | `about_luna`, `badge` |
| Utilities section | Recycle Bin, screen time, GitHub, converter, task manager and Luna Terminal icons, each with its own switch | `src-taskbar/src/views/bar.rs`, `src-taskbar/src/app/` (drops: `run/dropping.rs`) | `Place::Tools`, `group` |
| Recycle Bin icon | Opens Luna Files' bin, takes dropped files, right-click empties it | `src-taskbar/src/views/bar.rs`, `src-taskbar/src/app.rs` (count and emptying: `sys/trash.rs`; hiding the desktop icon: `guard.rs`) | `entries`, `bin_menu` |
| Main panel, Now tab | Music, next events, timer | `src-taskbar/src/views/home.rs` | `draw`, `media` |
| Luna cards | Mail, tasks, trades, financials, Observatory and Orbit, each opened from its icon | `src-taskbar/src/views/luna.rs` (opened from `entries` in `src-taskbar/src/views/bar.rs`) | `card` |
| Vault card charts | Cash flow and spending side by side, with a tooltip per day and per category | `src-taskbar/src/views/luna.rs` | `charts`, `cash_flow`, `spending` |
| Luna tab | Ledger, Courier, cards, Orbit, Observatory, free time | `src-taskbar/src/views/luna.rs` | `draw` |
| Agents tab | Claude Code and Nova chats, approvals, questions | `src-taskbar/src/views/tabs.rs` | `agents` |
| Convert, Stash, System, Startup apps, Stocks, Focus and Notes tabs | One function each; in System an app opens into its processes | `src-taskbar/src/views/tabs.rs` (startup entries: `sys/startup.rs`) | `convert`, `stash`, `system`, `startup`, `stocks`, `focus`, `notes` |
| Start | Apps, search, sums, short commands, quick links | `src-taskbar/src/views/start.rs`, `src-taskbar/src/search.rs` (files: `sys/files.rs`, `sys/find.rs`; settings: `sys/settings.rs`) | `draw` |
| Disks card in the System tab | Each disk, and when opened the scan, largest folders, build caches, the cleanup question, and the line for several picked items (`foot`). Also opens on one folder sent from Luna Files | `src-taskbar/src/views/space.rs`, `src-taskbar/src/space.rs` (scan: `sys/space.rs`; what counts as a cache and what is never removed: `sys/caches.rs`; deleting: `sys/clean.rs`) | `card`, `inside`, `confirm` |
| Installed apps tab | The app list with search, sorting and Select all, the uninstall question, progress, what was left behind, leftovers of removed apps, and Undo | `src-taskbar/src/views/uninstall.rs`, `src-taskbar/src/uninstall.rs` (list: `sys/installed.rs`; running an uninstaller: `sys/uninstaller.rs`; finding leftovers: `sys/leftovers.rs`; what is never touched: `sys/roots.rs`; removing and Undo: `sys/remove.rs`; administrator step: `sys/elevated.rs`; services, tasks and firewall rules: `sys/system.rs`) | `list`, `ask`, `run`, `left`, `done` |
| Clipboard history | Search, filters, pinned | `src-taskbar/src/views/clips.rs` | `draw` |
| Quick settings | Wi-Fi, Bluetooth, sound, brightness, power, night light, colour picker | `src-taskbar/src/views/quick.rs` | `draw` |
| Small panels | Weather, calendar with quick add, GitHub, screen time, AI limits, wallpaper | `src-taskbar/src/views/small.rs` | `weather`, `calendar`, `github`, `time`, `limits`, `wallpaper` |
| Alt+Tab, the same for one app, window previews, menus, hidden tray icons, screenshot card | Over the bar | `src-taskbar/src/views/over.rs` | `switcher`, `preview`, `menu`, `overflow`, `shot` |
| Copy text, screenshot and recording picker | All screens dim, the part you drag over or the window under the mouse stays bright in a white line; a hint at the top | `src-taskbar/src/sys/ocr.rs`, `capture.rs` | `choose`, `paint`, `Hint` |
| Frame around a recording | Red line, not in the video | `src-taskbar/src/sys/film.rs` | `Ring` |
| Screenshot tools | Pen, arrow, box, text, blur, crop in the screenshot card | `src-taskbar/src/marks.rs`, `src-taskbar/src/views/over.rs` | `draw`, `shot` |
| Buttons, fields, lists, tooltips | Shared parts | `src-taskbar/src/ui.rs`, `src-taskbar/src/theme.rs` | `Ui` |
| Liquid glass | The bent, frosted wallpaper | `src-taskbar/src/lens.rs` | file |
| Data from Luna | Snapshot, today, actions | `src/modules/taskbar/bridge.tsx`, `src/modules/taskbar/useToday.ts` | `Bridge`, `useToday` |

## 17a. Luna Files (separate program, Rust, `src-taskbar/src/files/`)

```
+--------------------------------------------------------------+
| tab | tab | + v                                      _  [] X |
| <- -> ^  [ C: > Users > Joe                    ]  (o) [|] ^v |
| Pinned    | Name            Date changed    Type       Size  |
| Cloud     | rows, or a grid with previews                    |
| Drives    | (a second folder beside it when split)           |
| Recent    |            [ message or progress ]               |
| 12 items, 2 selected                                         |
+--------------------------------------------------------------+
```

| Region | What it shows | File | Function |
|---|---|---|---|
| Tabs, saved tabs button, window buttons | Drag to reorder, or onto another window's tabs to move the tab there | `views/chrome.rs` | `title`, `tab`, `land` |
| Back, forward, up, address, search, filter, preview, Jump, split, view | Parts to click or drag, or text with suggestions | `views/chrome.rs` | `tools` |
| Sidebar | Pinned, Cloud, Drives, Linux, Tags, Recent, folder tree, and the preview row of a folder being pinned | `views/side.rs` | `draw`, `drive`, `kids`, `gap` |
| File list | Details, grid, groups, loading, empty, failed and no permission | `views/list.rs` | `draw`, `item`, `picture` |
| Status line, messages, copy progress | Undo and Try as administrator sit in the message | `views/bottom.rs` | `status`, `notes` |
| Menus, taken name, delete for good, Jump, name for saved tabs | Over the window | `views/over.rs` | `draw` |
| New, topics and right-click menus | Rows, loading rows | `menu.rs`, drawn in `views/over.rs` | `Plan::lines`, `show_sub` |
| More from Windows | Other apps' entries, submenus, Back | `shellmenu.rs`, drawn in `views/over.rs` | `lines` |
| Something is using this | Apps, Close, Force, Try again | `views/holders.rs` | `draw` |
| Search field and its scope, filter strip, Recycle Bin buttons | Under the address bar, above the list | `views/strips.rs`, `views/chrome.rs` | `file`, `tools` |
| Column view | Parent folders, open folder, contents or file card | `views/columns.rs` | `draw`, `side`, `card` |
| Archive bar, tag dots, git letters, branch, Tags in the sidebar | Above the list, beside names, in the bottom bar and in the sidebar | `views/marks.rs` | `inside`, `dots`, `beside`, `branch`, `tags` |
| Rename many | Rules on the left, old and new names on the right | `views/names.rs` | `draw`, `form`, `preview` |
| Empty or delete for good, list of what failed | Over the window | `views/over.rs` | `draw` |
| Recycle Bin row | Last in Pinned | `views/side.rs` | `draw` |
| Measuring folder sizes | Card with Stop | `views/bottom.rs` | `notes` |
| Preview pane (`Alt+P`) | Picture, player, page or text, with details below; loading, failed, only online, nothing or several selected | `views/peek.rs` | `pane`, `facts`, `show`, `controls` |
| Large preview (`Space`) | The same over the window, with open and close | `views/peek.rs` | `over` |
| Sizes of all of these | | `views/mod.rs` | `areas` |

## 18. Command palette, log or ask, quick add

| Surface | What you see | File | Component/function |
|---|---|---|---|
| Command palette | Ctrl+K search overlay inside main window | `src/components/CommandPalette.tsx` | `CommandPalette`, `SearchOverlay` |
| Palette entries | Items/commands | `src/components/palette/` (one file per group: `SettingsCommands`, `TaskCommands`, `SearchResults`, `NebulaCommands`, `AppCommands`, `TradeCommands`, `GitHubCommands`, `BoxCommands`, `RunCommand`, `RecentItems`, `QuickActions`, `FreeSlotCommand`; shared rows in `parts.tsx`), `src/lib/search/paletteCommand.ts`, `src/lib/search/paletteSearch.ts` | files |
| Log or ask | Text field, Log/Ask switch, microphone, what was saved, answer with sources, browser request | `src/components/OneBox.tsx` | `OneBox` |
| Browser request | Allow and Deny for Claude in Chrome or Vela, Allow this time and Not now when the setting is Never, or what to do when Chrome is missing; shown in The Signal, The Voyage, Observatory chats and the log or ask box (The Nebula uses its own permission card) | `src/components/BrowserAsk.tsx`; rules in `src/lib/ai/claudeBrowser.ts` and `server/ai/browser.ts`, tools and tab sites in `src/lib/ai/chromeTools.ts` | `BrowserAskCard`, `BrowserAsk` |
| Log or ask, where it shows | Hotkey window (lite) and in-app dialog | `src/components/CommandBox.tsx`, `src/components/OneBoxDialog.tsx`; the work is in `src/hooks/useOneBox.ts` | file |
| Send to group | What the open item can become | `src/components/palette/BoxCommands.tsx` (`SendToCommands`), targets in `src/lib/items/sendTo.ts` | `targetsFor`, `sendTo` |
| Quick add | Add note/task dialog | `src/components/QuickAddDialog.tsx` | `QuickAddDialog` |
| Quick commands | Typed shortcuts | `src/lib/search/quickCommand.ts` | files |
| Not found | 404 | `src/pages/NotFound.tsx` | `NotFound` |

## Shared pieces

| Piece | File |
|---|---|
| Routing (single route + 404; tabs are state, not routes) | `src/App.tsx`, `src/pages/Index.tsx` |
| Tab registry and lazy views | `src/modules/registry.ts`, `src/modules/types.ts`, `src/lib/motion/viewLoader.ts` |
| Page enter fade | `src/lib/motion/viewFade.ts` |
| Global CSS, Tailwind layers, per-page roots (`home-root`, `orbit-root`, ...) | `src/index.css` (import order only), `src/styles/` (one file per subject), `src/lite.css` |
| Theme tokens and themes | `src/theme.css`, `tailwind.config.ts`, `src/lib/settings/themeSettings.ts` |
| Colour themes, chart and status colours, font lists | `src/lib/settings/palette.ts` (defaults in `theme.css`, colour names in `tailwind.config.ts`) |
| Look (accent, colours, fonts, corners, glass, spacing, text, animation), whole app and per section | `src/lib/settings/look.ts`, `src/lib/settings/lookMotion.ts` (framer-motion), `postcss-look.js` (adds the scale variables to the CSS); `data-app-look` marks what keeps the app's look, such as the sidebar; fixed heights use `calc(<size> * var(--card-scale, 1))` |
| Header action choice per section | `src/lib/settings/headerActions.ts` |
| Settings file: the list of what is a setting (a new `luna-` key goes there, or on the not-a-setting list in its test), export, import, undo | `src/lib/settings/settingsFile.ts` |
| Shared UI primitives (shadcn + custom) | `src/components/ui/` (`button`, `icon-button` (`IconButton`: every secondary button outside dialogs, icon only with a themed tooltip, press animation, busy and result icon; `IconLink`: the same look for a link; `NebulaIconButton` in `src/components/nebula/NebulaTip.tsx` gives it the Nebula tooltip colours), `dialog`, `alert-dialog`, `dropdown-menu`, `popover`, `select`, `switch`, `slider`, `input`, `tooltip`, `glass-tooltip`, `native-tips` (shows any `title` as the themed tooltip), `toast`/`toaster`/`sonner`, `command`, `calendar`, `color-picker` (`ColorPicker`, `ColorSwatchButton`: themed HSV popover, conversions in `src/lib/settings/hsv.ts`), `field-controls`, `number-input`, `animated-number`, `dashboard-skeletons`, `modal-dialog`). Home cards open their page through `CardLink` (`src/components/views/CardLink.tsx`) |
| App data context (tasks, transactions, categories) | `src/contexts/AppContext.tsx` (types and read hooks in `appData.ts`, offline writes in `offlineWrites.ts`) |
| Auth context | `src/contexts/AuthContext.tsx` |
| UI state store (quick add open etc.) | `src/lib/app/appUi.ts` |
| Links between items: kinds, store, item lookup | `src/lib/items/items.ts`, `src/hooks/useItemLinks.ts`, `src/lib/items/itemSources.ts`, `src/hooks/useItems.ts` |
| Related list, picker, Send to menu, row button with all of them | `src/components/links/` (`RelatedList`, `LinkPicker`, `SendTo`, `ItemActions`) |
| Open this item, from anywhere | `src/lib/items/openItem.ts` (`openItem`, `useOpenRequest`, `useOpened`), `src/components/ItemOpener.tsx`; scroll to its row and mark it: `src/lib/items/spotItem.ts` |
| Forms filled from another item | `src/lib/items/sendTo.ts`, `src/hooks/useDraft.ts` |
| Hint rules, switches, dismissals | `src/lib/items/hints.ts`, `src/lib/items/hintStore.ts`, `src/components/HintRunner.tsx` |
| Settings stores | `src/lib/settings/navSettings.ts`, `installedModules.ts`, `perfSettings.ts`, `privacySettings.ts`, `notifySettings.ts`, `backdropSettings.ts` (all in `src/lib/`) |
| Page-specific stores | `src/lib/orbit/orbitStore.ts`, `src/lib/portal/portalStore.ts`, `src/lib/weather/atmosphereStore.ts`, `src/lib/harness/store.ts` |
| Keybinds: matching and parsing | `src/lib/settings/keymap.ts`, `src/lib/native/hotkey.ts`, `src/lib/settings/keymapConflicts.ts` |
| Keybinds: per-page default maps | `src/lib/keymaps/` (a file per page) |
| Layout presets: store, times, keys | `src/lib/cards/presets.ts`, `src/lib/cards/presetCompare.ts`, `src/lib/cards/presetSchedule.ts`, `src/hooks/useLayoutPresets.ts` |
| Keybinds: hooks | `src/hooks/useGlobalHotkey.ts`, `src/hooks/useShortcut.ts`, `src/hooks/usePrivacyHotkey.ts` |
| Global hotkey registration (OS level) | `src-tauri/src/hotkey.rs` |
| Toasts | `src/components/ui/sonner.tsx` |
| Notifications scheduler | `src/components/NotificationScheduler.tsx` |

## Not UI (visible behaviour that lives outside `src/`)

| Behaviour | File |
|---|---|
| Taskbar start and stop, link to it | `src-tauri/src/taskbar/mod.rs`, `link.rs` |
| Luna Files kept ready, folders given back | `src-tauri/src/files.rs`, `src-taskbar/src/files/takeover.rs`, `ipc.rs` |
| Windows taskbar hidden and restored, keys taken over | `src-taskbar/src/guard.rs`, `dock.rs`, `keys.rs` |
| Claude Code sessions, stock quotes | `src-tauri/src/taskbar/claude.rs`, `claude/` (`hooks.rs`, `sessions.rs`), `quotes.rs` |
| System stats, warnings, tray icons, sound, network, notifications | `src-taskbar/src/sys/` |
| Log or ask box window | `src-tauri/src/command_box.rs` |
| Tray icon and menu | `src-tauri/src/tray.rs` |
| Portal embedded webviews | `src-tauri/src/portal.rs`, `portal/` (`links.rs`, `scripts.rs`, `shortcuts.rs`, `reader.rs`, `webview2.rs`) |
| Nebula shell PTY, and starting Luna Terminal | `src-tauri/src/terminal.rs` |
| Luna Terminal PTY and shells | `src-taskbar/src/term/pty.rs`, `src-taskbar/src/term/shells.rs` |
| Main window chrome | `src-tauri/src/window.rs` |
| Mail, calendar, bank, trades, AI, Obsidian data endpoints | `server/mail/`, `server/calendar/`, `server/plaid/`, `server/trades/`, `server/ai/`, `server/obsidian/` |
| Background work without a page (reminders, auto-ticks, exports, the box's work) | `src/components/BackgroundJobs.tsx` |
