# Changelog

All notable changes to Luna (formerly Luma and Crystal OS) are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [v0.24.8] - 2027-01-01 - Agents side by side, and what they thought.

### Added

- **The Signal's agents run at the same time.** X, LinkedIn and Instagram each have a chat of their own, with its own history, and one no longer waits for the other. A dot on the platform switch shows where Claude is at work or waits for your answer.
- **See what Claude thought and did.** The chats of The Signal and The Voyage list its thoughts, tool calls and file changes above each answer. They show while it works, then fold to one line such as "2 thoughts, 5 tool calls". Click a line to read all of it. They are saved with the chat.
- **Notifications in Windows or in Luna.** **Settings → Notifications → Show notifications in** sends every message to Windows, which is now the default, or keeps them all inside the Luna window. Messages with a button, such as Undo, and running progress always show inside Luna. So do messages during Do Not Disturb.

### Changed

- **Run today is for the platform you are on.** Press it on X and on LinkedIn to run both. Each run keeps to its own site and adds its part to the shared log.
- Older chats that name no platform are listed under both X and LinkedIn, until you write in one.

## [v0.24.7] - 2027-01-01 - Vela as the browser for Claude.

### Added

- **Vela as the browser for Claude.** Under **Settings → AI → Browser for Claude**, pick [Vela](https://github.com/joezhuo2/vela) instead of Chrome. Every chat and run that opens pages then uses it: The Voyage, The Signal with Run today and reels, The Nebula on High, asking in The Observatory, and the log or ask box. Vela has its own sign-ins, so sign in there once to the sites Claude should read. Chrome stays the default.
- **Apply fills in several forms at the same time**, with one agent for each form. With Vela, each filled form stays open for you to check and submit.

### Changed

- **The Voyage searches and fills in forms with Haiku, and writes resumes, letters and answers with Opus**, unless you pick other models in **Settings → The Voyage**. The chat keeps the model you had.

### Fixed

- **Agents in The Voyage no longer lose the browser halfway.** When Claude handed out work, every later browser step could fail with "Stream closed".

## [v0.24.6] - 2027-01-01 - A vault folder for each site, and an AI for each task.

### Added

- **Study watches the reels.** On Instagram, Claude now sees frames of each reel it studies, most closely the first seconds, and reads what is said in it. Before, it only had the text of the page. The words are written down on your computer, and the first time downloads the speech model, about 80 MB.
- **Choose how many posts or reels Study looks for** under **Settings → The Signal → Posts per study**, from 1 to 20.
- **A vault folder for each site.** LinkedIn, X and reels can each have one folder in your vault with everything about them, plus a shared one for the routine, priorities, log and chats. Luna uses `career/linkedin`, `career/x`, `career/reels` and `career/signal` once they exist, or the folders you pick in **Settings → The Signal**. The older single folder keeps working.
- **Your job data can live in the vault.** The Voyage reads and writes your tracker, profile, preferences and resumes in the folder you pick in **Settings → The Voyage**, or in `career/jobs/me`.
- **Choose the AI for each task.** The Signal and The Voyage each have a list in their settings with the provider, the model and the effort for the chat, drafts, Study, Run today, job searches, applying and more.

### Changed

- **The Signal writes the way your notes say.** Claude reads the guide of the site first, then the rules and findings it names, and your notes win over Luna's own ideas. It writes with Opus and high effort unless you pick something else.
- **The Signal's chat remembers.** On your Claude plan it is now one conversation instead of a fresh start with every message. It can show you hooks and ask, and it saves drafts, corrections and lessons straight into your notes.
- **Claude may read the code in your project folders,** not only the Markdown files. Files named like a secret or a password stay closed, and so do `.env`, JSON and YAML files.
- **Posts you sent but did not confirm** are remembered in the note itself, so other tools can see it too.

### Fixed

- **The Voyage gets its job feeds and its duplicate check again.** Claude put a command that is not allowed on the same line, and then the whole line was refused. It now knows what works, and tries the allowed parts on their own before it leaves something out.
- **Claude no longer gives up on a page of another site,** such as Ashby after Greenhouse. Chrome refuses a change of site inside one batch of steps, so Claude now opens each site on its own.

## [v0.24.5] - 2027-01-01 - Study saves what it learned.

### Fixed

- **Study saves what it learned again.** Claude was refused when it wrote to the Studied list, and sometimes in Run today and The Voyage too, as soon as it had changed folder while looking around.
- **Study finds better LinkedIn posts.** It searches with Google first, which shows the reactions and the link of a post, and skips posts under 300 reactions.
- **Luna says so when a study saved nothing,** instead of showing it as done.

## [v0.24.4] - 2027-01-01 - Claude studies what does very well, and remembers it.

### Added

- **Study what does very well.** A new button in The Signal has Claude look for viral posts on X or LinkedIn, or reels on Instagram, from the last 30 days. Each one is saved with why it worked, what it means for what you post, and what to try next.
- **A Studied tab** on all three platforms keeps them in one list. Nothing is studied twice, lessons from a passing trend fade after 60 days, and drafts, the chat and Run today use the rest. Run today adds to it too. You can paste links of your own.
- **Update the skills Claude follows** in **Settings → The Signal**: the LinkedIn writing and video skills, from GitHub.

### Changed

- **Inspiration on Instagram is now part of Studied.** Your links and what Claude wrote about them move over by themselves.

## [v0.24.3] - 2027-01-01 - Rows have room around them, and switches move at once.

### Fixed

- **Highlighted rows have room at the sides.** Habits in the taskbar's Orbit card, startup apps, and the switches in Luna Files no longer touch the edge of their highlight; neither do app sizes in the uninstaller or checklist items in The Engine.
- **Switches move as soon as you click them.** Habits, the focus timer, Wi-Fi, Bluetooth and the power mode in the taskbar, and the AI plan switches in Settings, no longer wait for the change to be saved. If it cannot be saved, the switch goes back and Luna says why.
- **Two quick clicks on a habit** in the taskbar are saved in order.

## [v0.24.2] - 2027-01-01 - The code is reorganised, and five small bugs are fixed.

### Changed

- **The code is reorganised** into smaller files grouped by subject, with duplicates merged and unused code removed. Apart from the fixes below, nothing looks or works differently.

### Fixed

- **Renaming a chat in The Signal while its drafts finish** keeps the new name.
- **Fog, hail and drifting snow have the right icon** on The Pulse and in The Atmosphere.
- **Today in order opens at the next item**, also when some of the day loads later.
- **Every section in Settings and in search has its own icon.** Some showed a gear.
- **Privacy mode blurs the quote above the chat box in The Signal**, as it did in The Voyage.

## [v0.24.1] - 2027-01-01 - Screenshots and recordings from the taskbar, and one theme for every colour.

### Added

- **Screenshots and screen recording in the taskbar** ([#306](https://github.com/joezhuo2/luna/issues/306)). `Win+Shift+S` or Print Screen takes a picture, `Win+Shift+R` records a video with the PC's sound and, if you want, the microphone. Drag an area, click a window or press Enter for the whole screen. Both keys can be changed, or given back to Windows, in **Settings → Taskbar**.
- **More tools on a screenshot:** arrow, box, text, blur and crop, next to the pen. A finished recording can become a GIF.
- **Colour themes and fonts** ([#304](https://github.com/joezhuo2/luna/issues/304)). One choice in **Settings → Appearance** colours every chart, suggested colour and status, with five themes or your own colours, a font and a code font. One theme is safe for colour-blind eyes.
- **The taskbar, Luna Files and Luna Terminal have their own colours and font**, in the same settings.
- **A close button on every window in Alt+Tab** ([#305](https://github.com/joezhuo2/luna/issues/305)).

### Changed

- **Cards move only in Edit layout**, so a drag on a page no longer shifts them by accident.
- **Resizing a card shows the size it will get**, in whole steps of the grid.
- **Dragging a card to the edge scrolls slowly**, and leaves at most one empty row under the last card.

## [v0.24.0] - 2026-12-31 - Arrange every page yourself, and sections that work together.

### Added

- **Cards you arrange on nine pages:** The Pulse, The Orbit, The Vault, The Ledger, The Courier, The Voyage, The Signal, The Atmosphere and The Observatory. Drag a card anywhere, also with gaps, resize it from any side, hide it, or right-click it to change its title, colour, number of rows and charts. Larger cards show more.
- **Pin a card from another page to The Pulse**, and home cards for The Voyage and The Signal.
- **Layout presets.** Save the layout of every page under a name, such as School or Weekend, and switch with a click, a key (`Shift+L` for the next one) or by day and time.
- **Related.** Link any two items, such as a task and an email or a trade and a note. The link shows from both sides and opens the exact item.
- **Send to.** Make a task, event, note, transaction, wishlist item or post idea out of what is open, filled in and linked to where it came from, or ask Claude about it.
- **Today in order.** One card with the day of every section: events, tasks, bills, trades, posts, interviews, habits and focus.
- **Hints.** A quiet line when another section knows something useful, such as a task due during an event. They use plain rules, no AI, and can be switched off by kind.
- **Wishlist in The Vault.** Paste a product link to get the name, picture and price. Items are grouped by store, prices are checked about once a day, and an alert comes when one falls to your target or a new low. The desktop app can also read a store cart; it never changes one and never buys.
- **All mail and Subscriptions in The Courier.** Search every cached email in one card, and see what renews next, what it costs and which trial is about to end.
- **Outlook in The Courier**, for school, work and personal accounts. It needs a free Microsoft app ID; the steps are in the keys dialog.
- **A notification when a mail or calendar login has expired**, with a button to reconnect.
- **Chart styles.** Switch most charts between lines, areas, bars, dots, heat maps and more. Each chart remembers its own.
- **Claude may use the browser** (Settings → AI: Never, Ask or Always). It is Never by default and covers every chat that runs on Claude Code. Ask shows Allow and Deny in the chat.
- **Posts and Reels are separate tabs** for Instagram in The Signal.
- **Appearance settings** for the accent colour, corners, glass, spacing, text size and animation speed, for the whole app or one section.
- **Choose the header buttons** of The Engine, The Horizon and The Archive, and change shortcuts that were fixed before.
- **Export and import all settings and layouts** as one file, with Undo. It never holds keys, sign-ins or mail.

### Changed

- **Luna opens from the tray or the hotkey at once.** The window and sidebar show first, then bars in the places of the cards, then the page, with your typed text and scroll position kept.
- **Buttons that are not the main action are now icons** with a tooltip, in the same style across the app. They move when pressed, spin while they work and turn into a checkmark when done. Dialog buttons keep their text.
- **Home cards share one gray glass.** Settings → The Pulse → Section backdrops brings the pictures and colours back.
- **The Engine shows its search bar**, and Categories and Sort & Filter are icons.
- **The Ledger's journal insights are one card with tabs.**
- **Subscriptions replace the job cards in The Courier.** Job emails are still in All mail and The Voyage.
- **Terminal is no longer in the sidebar.** The taskbar, Start and the hotkey still open it.
- **LinkedIn drafts** get a short hook, one still image that works without the text, and links only in the first comment.

### Fixed

- Labels on The Vault's charts over time no longer run into each other.
- The "AI journal analysis is off" note in The Ledger has proper spacing.
- Adding an application by hand in The Voyage for a posting it had only found now opens it under its new status.

### Security

- **Luna is now code signed.** The installer, the app, the taskbar, Luna Files, Luna Terminal and the uninstaller carry a signature with a timestamp.
- Updated `zbus` and `js-yaml`, and removed the unused `zip` library from the updater, all with known holes.

## [v0.23.16] - 2026-12-30 - The Signal makes and tracks Instagram reels.

### Added

- **Instagram in The Signal.** A third side next to X and LinkedIn for short videos of your projects. Point it at a folder and every video becomes a card with its cover, caption, pinned comment, alt text and whatever else that reel needs. Buttons show the video and the cover in Luna Files.
- **Run today for reels.** Claude looks at your numbers, picks one idea or says to skip, then films and finishes the reel with three openings to choose from. It asks once before it may run programs on your computer, and it never posts.
- **Draft reel ideas**, some original and some copying a format that already works. Pick the ones you like and only those get made.
- **Sync reads Instagram too:** views, likes, comments and who commented, plus the new GitHub stars around each reel.
- **Lessons, results, comments and inspiration for reels.** What works, what fails and what to try next, answers for people who commented, and links to reels worth learning from.
- **Remix a reel, reuse it on X and LinkedIn, or start one from a new release.**
- **Luna Files opens at a file** with `--show`, and marks it.

### Changed

- **Draft a bunch is now a button** at the top of The Signal. It takes the idea from the chat box, and the request and the links to the drafts go into the chat.

## [v0.23.15] - 2026-12-30 - Run today in The Signal uses your writing skills.

### Fixed

- **Run today and Draft responses in The Signal use your writing skills.** They load them before they write any post, comment or response, as the chat and Draft a bunch already did, and follow them for the hook, the second line and the flow (#301).

## [v0.23.14] - 2026-12-30 - The Signal writes from your notes, looks for replies itself and takes images.

### Added

- **Images in the chats of The Signal and The Voyage.** Paste a screenshot, drop pictures on the card or pick them, up to 10 in one message. They show above the message box and in the chat, also after a restart. Click one to enlarge it, step through the others with the arrow keys, or show it in its folder.
- **Drag a tab into another Luna Files window** to move it there, and **drag a folder out of the path** at the top as if it were the folder itself.

### Changed

- **The Signal drafts from what it knows about you.** With the Claude subscription on, Draft posts, Draft responses and the chat run in your own Claude Code: they use your writing skills, search your vault and project folders for facts, and follow your rules, lessons and preferences. A draft with blanks to fill in is never saved; it says which facts are missing instead.
- **The Signal checks numbers itself**, in your notes, your project folders or your repositories on GitHub, and corrects or leaves out what it cannot find.
- **The Signal's chat and Run today look for unanswered replies in Chrome**, on your X and LinkedIn notifications, answers to your own comments included.

### Fixed

- The taskbar's pill names the place a dragged file goes to, such as the converter, instead of always Stash.

## [v0.23.13] - 2026-12-30 - The Signal can read your project folders.

### Added

- **Project folders in Settings > The Signal.** Run today and its chat can read the Markdown files in the folders you list, such as a changelog or results, WSL folders included. They cannot change them or read any other file there.

## [v0.23.12] - 2026-12-29 - The Voyage and The Signal get the same tabs as the other pages, and every tooltip is Luna's own.

### Fixed

- **The tabs in The Voyage and The Signal** slide like the ones in The Engine, The Horizon and The Vault, and no longer turn into a scroll box. When they do not fit on one line, they wrap.
- **Every hover tooltip uses Luna's style**, such as the one on a card's description. In private mode, hovering over hidden text no longer shows it.

## [v0.23.11] - 2026-12-29 - Moods run from 1 to 10, with a year of them around a moon.

### Added

- **A year of moods in The Orbit.** Pick Yearly, or **See the year** on the Mood card. Every logged day is a dot in the colour of its mood, from dark plum to moonlight, in twelve months around a moon. Point at a day to read its mood, tags and note.
- The Log box understands a mood as a number, such as "mood 7" or "7/10".

### Changed

- **Mood is a bar from 1 to 10** that you drag or click, in Today, the day's draft and the taskbar's Orbit card. Notes with the old words still count: Rough is 2, Low 4, Okay 6, Good 8 and Great 10. The notes themselves are not rewritten.
- The averages on the Mood and Sleep cards are now out of 10.

## [v0.23.10] - 2026-12-29 - The Voyage finds jobs, tailors your resume and fills in applications from a chat.

### Added

- **The Voyage runs your [ai-job-application](https://github.com/joezhuo2/ai-job-application) folder.** Search, Apply, Sync profile and Clear cache are buttons at the top of the page. They run on your Claude plan through your own Claude Code, and Chrome opens when a run needs it.
- **A chat at the top of The Voyage**, with past chats and new chats like The Signal's. Type a command with a keyword, paste a posting, or tell it something about you. Score, Tailor resume and Apply type their command for you. Answers are short and link to the cards they made.
- **Luna never submits an application.** It fills in the form and leaves it open for you to check and send.
- **Tabs for Found, Prepared, Applied, Interviews, Offers, Rejected, Skipped and Profile.** Each application can open its posting, find its emails, change its state and be asked about in the chat.
- **Import resume** takes a .tex or .pdf as your new master resume and keeps the old one.
- **Job search settings** for the lowest score, batch size, LinkedIn search, cover letters, target roles, scoring points, form answers and company job boards.
- **Settings > The Voyage** picks the job folder and the Claude model.

### Changed

- The tracker in the job folder and your application notes stay in step. What you sent gets a note, and a state you change in one place changes in the other.
- **Job emails now move postings in the tracker too**, by rules and without an AI. A posting that was found or prepared becomes applied when its confirmation arrives.

## [v0.23.9] - 2026-12-29 - A lighter Luna in the tray, Wi-Fi details in the taskbar, and complete draft cards in The Signal.

### Added

- **Each draft in The Signal shows everything you need to post it:** the text, the image to use or that there is none, the first comment with its own copy and edit buttons, the best time, and an answer to hold back.
- **Each comment and answer card shows** who it is for, a link to their post, what they wrote, why it is worth answering, and every wording.
- **Details for each Wi-Fi network in the taskbar.** Click a network to see its security, signal and band, and its speed and IP address while connected. A saved network also has a password field and **Forget**.

### Changed

- **The Signal's chat no longer repeats your drafts.** It lists links to the cards it made and says only what is on no card, such as "skip LinkedIn comments today".
- **Luna uses much less memory in the tray.** Started at sign-in, it draws nothing until you first open it, so that first opening takes up to a second. Later it gives its graphics memory back, and its local service leaves when nothing needs it. Mail, reminders and timers keep running.
- **Less graphics memory and processor use while the window is open.**
- The Courier no longer asks your AI provider about the same mail again after a restart.
- **The taskbar reads only what changed on the disk.** Its file list for search is now renewed from the Windows change journal instead of walking the whole disk. A full walk still runs once a week, or when the journal cannot be used.

### Fixed

- A wrong Wi-Fi password now says so and leaves the field open. Before, the taskbar only said "Saved".
- A failed password no longer replaces the one that was saved.

## [v0.23.8] - 2026-12-28 - Drag folders into the Luna Files sidebar to pin them, and open your Linux folders there.

### Added

- **Drag a folder into the Luna Files sidebar to pin it.** Drop it between two pinned folders, or on a heading or empty space. A preview row opens where it will land, and dragging a pinned folder in again moves it there.
- **Linux folders in the Luna Files sidebar.** Each WSL system has its own row with a folder tree. Opening one starts WSL if it is not running.

## [v0.23.7] - 2026-12-28 - Run today learns from your posts first, and mail notifications say what is in the mail.

### Changed

- **Run today learns before it writes.** It first syncs your posts and comments, then analyses the new ones against your rules, updates your lessons, and drafts from them. A post or comment is analysed again only when its views or likes jump or new comments arrive. The findings are kept in `_analysis.md` in your posts folder.
- **New mail notifications say what is in the mail.** They show the sender, the subject and the first lines, not only that something arrived.

### Fixed

- The taskbar and Luna Files stayed switched off after an antivirus removed one and you turned it on again. The switch now stays on, so Reinstall brings them back.
- Luna says when the taskbar could not start, and why.

## [v0.23.6] - 2026-12-28 - A Reinstall button, and Edit, Queue and Mark as posted under each draft.

### Added

- **Mark as posted** under a draft in The Signal, once you press Send.
- **Reinstall** in Settings → Install & update downloads and installs the version you have again. Use it when a program file is missing, such as Luna Files after Windows Security removed it.

### Changed

- **Edit or queue** is now two icons: **Edit** opens only the text, **Queue** opens only the day and time.
- The "Did you post it?" box at the top of The Signal is gone. Sync still fills in a post's link when it finds the post.

### Fixed

- Editing a queued post whose time has passed no longer asks for a new time.

## [v0.23.5] - 2026-12-28 - Luna Files is no longer left without an icon or a reason, and storage scans go on in the background.

### Changed

- **A storage scan goes on when you click away.** The taskbar says when it is finished, and a click on that opens the result. Closing the Disks card itself still stops the scan.
- A click on a folder or cache in the Disks list, and **Look inside** after an uninstall, opens it in Luna Files, also when Luna Files is not the default for folders.

### Fixed

- Luna Files keeps its icon on the taskbar when Windows Security blocks the program by mistake, and Luna says that this is why it cannot open. Checking Windows Security for protection updates brings it back.
- The taskbar, Luna Files and Luna Terminal programs now carry their name, maker and version, which Windows shows in their properties and in Task Manager.

## [v0.23.4] - 2026-12-27 - Run today works inside The Signal.

### Added

- A copy icon on every drafted response and comment in The Signal.

### Changed

- **Run today runs in The Signal's chat.** There is no terminal and no question about trusting the folder. Luna opens Chrome with the profile that has the Claude extension and waits for it, the chat shows each step, and the result arrives there with links to the drafts it saved. Responses and comments it writes land in their own tabs. Ask a follow-up in the same chat to go on.
- In Chrome, Run today can only open and read pages. It cannot click or type.
- **Last run**, **Priorities**, **Results** and **Lessons** are tabs beside Drafts, Queue and Posted. Every tab has the same width, and every list the same height with its own scrolling.
- After you send or copy a response, **Mark as posted** and **Not posted yet** are icons under that response, not a question at the top of the page.

### Fixed

- The chat's status text has a moving shine instead of a slow blink, and its first letter is no longer cut off.

## [v0.23.3] - 2026-12-27 - Luna Terminal opens at once, and a large round of fixes.

### Changed

- **Luna Terminal opens at once.** Luna keeps it ready in the background while it runs, and a cold start no longer waits for graphics it does not use.
- The first launch asks for your city instead of showing the weather of one in Ontario.
- Calendar and Mail have a button to enter your Google keys, and The Observatory no longer offers someone else's courses as starter topics.
- Deleting a category asks first and says how many items use it.
- Forms stay open when saving fails, and a click outside no longer throws away what you typed.

### Fixed

- **Damaged files no longer cost you data.** Trades, mail accounts, app settings, taskbar and Luna Files settings and all local tables are written safely, and a damaged file is kept beside the new one instead of being overwritten. Tables recover from their last good copy.
- **Luna Files**: a file whose name ends in a dot or space can no longer be mistaken for its neighbour, pasting never goes to a folder you only right-clicked earlier, an undo that stops halfway can be tried again, replacing with two files of the same name keeps both, a dead network address no longer freezes the window, and moving files leaves a newer clipboard alone.
- **Folders open in File Explorer again** when Luna Files is missing, for example after an antivirus removed it, and Luna says so.
- **Taskbar**: `Win+`` opens Luna Terminal, `Win+0` opens the tenth app, Alt+Tab shows over full-screen windows, Sleep no longer hibernates, a clipboard paste never lands in the wrong window, open Wi-Fi networks can be joined, a wrong Wi-Fi password says so, emoji can be typed, and the Windows taskbar comes back after signing out or a crash.
- **Removing apps**: apps registered under a short path keep their folder, and folders inside Documents, Desktop or Saved Games are never ticked for you.
- **Luna Terminal**: Restart the shell no longer ends the new shell straight away.
- **Starting up**: Luna says when another program uses port 8787, and no longer gets stuck after a crash. A malformed request can no longer stop its local API.
- **The Vault**: a double click adds one transaction, a recurring payment that fails to save is tried again, and CSV imports read decimal commas, minus signs and day-first dates correctly.
- **Notes**: one unreadable note no longer hides the vault, unsaved edits survive a restart, and notes that are not UTF-8 are left unchanged instead of being damaged.
- **Orbit**: yesterday's unsaved entry and half-written reflections are kept.
- **The Atmosphere**: times follow your own time zone, a missing reading shows "--" instead of 0, and Home says when the weather is unavailable.
- **Calendar**: a failed connection says so and offers another try, clearing a description or location is saved, "repeat until" includes the last evening, and a second Google account keeps working when the first one expires.
- **Tasks**: deleting, undoing and deleting again no longer brings a task back, and the Pomodoro timer survives a restart.
- Saving works without internet, stalled Google, Microsoft and Supabase requests end after 30 seconds, failed settings saves are reported, a stuck document conversion can be cancelled, and launch at login stays off when you turn it off in Task Manager.

## [v0.23.2] - 2026-12-27 - Luna Terminal, and a utilities section on the taskbar.

### Added

- **Luna Terminal**, a native terminal in its own window: tabs, split panes, suggestions while you type, highlighting, find, and marks that jump between commands. It runs PowerShell, Command Prompt, Git Bash and WSL, also as administrator. Open it from the taskbar, the sidebar, Start, Luna Files or with `Win+``. (#286)
- **Utilities on the taskbar**: the Recycle Bin, screen time and GitHub now share a section with three new icons, each with its own switch: the converter, the task manager (opens the System tab) and Luna Terminal. (#285)
- **Drop on the taskbar's utilities**: files on the converter open it with them, and a folder on the terminal opens there. (#285)

### Changed

- **The Terminal page is gone.** Its sidebar icon, Home tile and palette entry open Luna Terminal instead, and so do **Run today** and Claude's sign-in. The Nebula keeps its built-in shell.
- **Open a terminal here** in Luna Files opens Luna Terminal, so the separate **Open a Luna terminal here** is gone.
- The calendar icon on the taskbar is the same size as the others. (#285)
- Open terminals keep running while Luna updates.

## [v0.23.1] - 2026-12-27 - A Recycle Bin on the taskbar, and deleting several things at once.

### Added

- **Recycle Bin on the taskbar.** Click it to open the bin in Luna Files, hover for how much it holds, drop files on it to delete them, and right-click to empty it (it asks first). The Recycle Bin on the Windows desktop hides meanwhile, and comes back when you turn this off or Luna quits. Its switch is in Settings → Taskbar. (#283)
- **Delete several folders and caches at once** in the taskbar's Disks card: tick them, answer one question, and Luna deletes them one after another, even if you close the card. (#281)
- **Select all** in Installed apps and in the leftovers of removed apps. With a search, it takes only the apps shown. Saved data is still asked about separately. (#282)

### Changed

- **Luna Files opens faster from the taskbar and Start.** The taskbar now asks Luna Files for a window directly instead of starting two programs first, and the window appears without Windows' opening fade.
- **Tooltips in Luna Files stay warm**: once one shows, the next appears at once and slides over, as on the taskbar. (#280)
- More icons have tooltips: minimize, close and the folder arrows in Luna Files, and the wallpapers and round tick marks on the taskbar.

## [v0.23.0] - 2026-12-26 - Luna Files, a file explorer of its own, and clean uninstalls.

### Added

- **Clean uninstall** in the taskbar. **Installed apps**, a new tab in the main panel, lists desktop and Store apps by size, install date or last use. Search it, pick one or several, and Luna closes and uninstalls them one after another.
- After an uninstall, Luna shows what the app left behind: folders, settings, shortcuts, startup entries, services, tasks and firewall rules, with sizes and the reason each one matched. What is certain is ticked, guesses are not, and saved data is always asked about on its own.
- **Leftovers of removed apps** finds what older uninstalls left on your PC. Nothing in it is ticked for you.
- **Undo** brings a cleanup back: files from the Recycle Bin and registry entries from a backup.
- **Luna Files**, a file explorer of Luna's own, off by default. Turn it on in Settings → Files and `Win+E` and folders from other apps open in it; turn it off, quit or uninstall Luna, and File Explorer is back. It has tabs that come back after a restart, two folders side by side, a folder tree, a grid with previews, a look per folder, and Undo for copy, move, rename and delete. A folder of 100,000 files opens at once.
- **Jump to a folder** in Luna Files: press `/`, type part of its name, and go there. The address bar also runs commands such as `code .` in the open folder.
- **Preview files** in Luna Files: press `Space` for a large preview, or `Alt+P` for a pane beside the list. It shows pictures, video, music, PDF pages, text and code, never locks the file, and downloads a file that is only online when you ask.
- **Search in Luna Files**: `Ctrl+F` finds files by name in this folder and below, or everywhere, as you type. **Show in its folder** takes you to the file.
- **Filter a folder** in Luna Files with `Ctrl+Shift+F`: by name, type, date and size. Actions only touch what is shown.
- **Rename many files at once** in Luna Files: select them and press `F2`. Replace text, add text, number them or change the letters, see every new name first, and undo it all in one step.
- **The Recycle Bin opens in Luna Files**: see where files came from, restore them, delete them for good or empty it.
- **Folder sizes** in Luna Files: `Ctrl+Shift+S` works them out, and sorting by size uses them.
- **Archives in Luna Files**: open ZIP, 7z and RAR like folders, copy or drag files out, and extract everything with progress, Stop and Undo. Press `Z` in the menu to compress or extract.
- **Colour tags** in Luna Files: press `Ctrl+G` to tag files and folders, rename the tags, and list what has one from the sidebar. Tags follow items you move or rename in Luna Files.
- **Git in Luna Files**: the current branch, and a letter beside files that are modified, new, added, ignored or in conflict.
- **Column view** in Luna Files (`Ctrl+Shift+3`): walk through folders side by side with the arrow keys.
- Luna Files never overwrites a file without asking, and Replace keeps the old one in the Recycle Bin.
- **Your own right-click menu** in Luna Files: Settings → Files picks which actions show, their order and their one-letter keys.
- **More from Windows** (`M`) in Luna Files shows the full Windows menu with other apps' entries. A slow app cannot freeze the window.
- **New** (`N`) in Luna Files makes a folder, a text file or any document type your apps offer. Pasting copied text or a picture makes a file.
- When a file is in use, Luna Files names the app, can ask it to close, and tries again.
- Luna Files sends files to Convert, Stash, Claude, your vault or an Observatory topic, opens a Luna terminal in a folder, and shows what takes space in any folder or drive.

### Changed

- Luna uses less memory: the taskbar lets go of the wallpaper upload buffers, and 30 seconds after the window goes to the tray its page stops holding graphics memory. A minimised window now pauses its backdrop, as a hidden one already did.
- **Uninstall** in Start's right-click menu opens Luna's own uninstaller for that app instead of Windows Settings.
- The taskbar's **Tasks card** shows upcoming tasks, with their day and time, once nothing is left for today.
- **Graphs move to new values** instead of jumping: the taskbar's processor, memory, stock, cash flow and spending graphs, and the charts in The Vault, The Ledger, The Orbit and The Atmosphere.
- **Loading placeholders shimmer** everywhere, such as while the taskbar scans a disk. Less motion keeps them still.

## [v0.22.6] - 2026-12-26 - Luma becomes Luna, with dictation, screen text and more AI plans.

### Added

- **Chat** in The Signal, above Draft a bunch: ask how your posts did, or for new posts, comments and responses. What it writes lands in your lists and is linked under its answer. It can rewrite, queue or drop drafts, and every change has an Undo. Chats are saved, and past ones can be searched, pinned, renamed and deleted.
- **Ask about this** on every post, comment and reply attaches it to your next question in the chat.
- The chat offers a rule when you correct its writing. Save it and every later draft follows it.
- **Replies** tab in The Signal: who commented on your X and LinkedIn posts and has no answer yet. **Draft responses** writes one for each. Sync brings them in.
- Settings → The Signal: how many posts **Draft a bunch** writes, from 1 to 10. The default stays 5.
- **Codex and Gemini plans** in Settings → AI. Any AI feature can run on your ChatGPT plan through Codex, or on your Google plan through Antigravity, with no API key.
- **Several accounts per plan.** Add more Claude or Codex accounts. When one reaches its limit, the next one answers. A switch turns that off.
- **An AI per feature** in Settings → The assistant: pick another AI and model for logging, the evening draft, The Voyage, The Signal and Downloads.
- **Cash flow and spending charts** on the taskbar's Vault card, side by side. Hover a day or a category for its numbers. They cover the past 7 days, or the period you pick in Settings → The Vault.
- **Switch windows of one app** in the taskbar: Alt and the key left of 1 moves between the windows of the app in front, with the same switcher as Alt+Tab. Its switch is in Settings → Taskbar.
- **Quick links in Start**: `gh luma` opens your repository, `yt lofi` searches YouTube, and `maps`, `wiki`, `npm`, `mdn` and others work the same way.
- **Copy text from the screen** with Win+Shift+T, or `copy text` in Start: drag over any text, even in a picture or a video, and it is on your clipboard. It is read on your PC. Its switch is in Settings → Taskbar.
- **Dictation in any app**: hold right Ctrl, speak, and let go. The words are typed where you are, and the taskbar shows when it listens. Speech is written out on your PC. Pick right Alt or turn it off in Settings → Taskbar.
- **Disk space** in the taskbar's System tab: open the Disks card to see the largest folders and old build caches. Clean one up after a question that shows its path and size: caches are deleted for good, other folders go to the Recycle Bin.
- **Downloads tidy-up**: the taskbar's pill suggests a folder for each new download, with Undo after a move. It learns the folders you pick, and an AI can choose if you turn that on. Switch it off in Settings → Taskbar.

### Changed

- **Luma is now Luna.** The app, installer, tray, taskbar, windows and repository (`joezhuo2/luna`) use the new name. The update installs Luna, moves your settings, chats, saved data and sign-ins over on first launch, and removes Luma. Pin Luna to the Windows taskbar again if you had Luma there.
- X and LinkedIn are separate in The Signal. A switch at the top changes the whole page.
- The taskbar's Ledger card and Luma tab list only today's fills.

## [v0.22.5] - 2026-12-26 - Startup apps, your comments, and LinkedIn sync.

### Added

- **Apps open into their processes** in the taskbar's System tab, grouped like Task Manager: everything an app started counts as that app. Each process has its own End button.
- **Startup apps** tab in the taskbar, between System and Stocks. A switch per app decides if it opens when you sign in to Windows.
- **Comments** tab in The Signal, next to Posted: the comments you wrote on X and LinkedIn, with their numbers and a link. Sync brings them in.

### Changed

- The Signal's Sync button widens while it runs and shows how many posts and comments it found.
- Ending an app in the System tab also ends the processes it started.
- The Log or Ask box has a new border, and its icon and example glide over when you switch between Log and Ask.
- Claude features use Opus 5.6 and Sonnet 5.6 in place of the 5.5 models, and Sonnet 5.6 is the default. A 5.5 model you picked yourself stays until you change it.

### Fixed

- The Signal found no LinkedIn posts, because LinkedIn rebuilt its activity page. It reads the new page now.
- A pinned stock or clip on the taskbar keeps the needle of its pin icon.
- The Nebula prices Opus 5.6 and Sonnet 5.6 correctly in its cost totals.

## [v0.22.4] - 2026-12-26 - Use your Claude subscription for every AI feature.

### Added

- **Claude subscription** in Settings → AI. Everything set to Claude can run on your own Claude plan through Claude Code, with no API key. **Sign in** opens Claude Code's own sign-in in a Terminal tab, and Luma never sees it. Claude gets no tools, and cannot open files named in a mail or note.

### Fixed

- **Import rules** in The Signal stays inside its window. Long note names no longer push it wide, and it scrolls instead of covering its buttons.
- The page scrolls on when the mouse is over a card with its own list, such as Priorities and Last run in The Signal.
- Refresh and sync buttons turn at a normal speed, once a second.
- With blur turned off, the page no longer shows through open windows.
- Course notes in the Observatory folder are no longer picked for Import rules by themselves.

### Changed

- The note list in Import rules shows the name first, then its folder.

### Security

- Updated the packages behind secure connections, web addresses and JSON reading (`rustls`, `webpki-roots`, `cookie`, `url`, `serde_json`, `semver`, `postcss-selector-parser`) to versions without known weaknesses.

## [v0.22.3] - 2026-12-26 - One button for today's posts and comments.

### Added

- **Run today** in The Signal. It opens Chrome and starts Claude Code in a Terminal tab, on your Claude plan and not an API key. Claude looks back at the last days, decides whether today suits a post or comments, and comes back with drafts, answers and comments, or tells you to skip. Each draft comes with an image or demo video to make for it. Keep asking it questions in the same tab. You post everything yourself.
- **Last run and Priorities** cards in The Signal, from `_log.md` and `_priorities.md` in your posts folder. The steps Claude follows are in `_routine.md` beside them. Change any of the three.

## [v0.22.2] - 2026-12-26 - Sync your posts, clear your mail, and a job hunt that keeps itself up to date.

### Added

- **Sync posts** in The Signal. One button reads your own posts from X and LinkedIn, with views, likes and comments, and brings your post notes up to date. Sign in to both in The Portal first.
- **Import rules** in The Signal. Bring in what you learned about posting from vault notes, Claude sessions on this PC, files or pasted text. You pick which rules to keep, and every new draft follows them.
- **Mark all as read** in The Courier. New mail has a small dot until you press it. It clears the dots and counts in Luma; Gmail and Outlook stay as they are.

### Changed

- **The Voyage updates itself.** Job mails now add applications and move their status without asking, with one Undo. It only asks when a mail could be about several roles at the same company.
- **The box to log or ask looks like the rest of Luma**, in both themes, inside the app and over other apps.
- **The Signal's buttons are icons** with tooltips.
- The taskbar's mail icon counts mail you have not marked as read.

## [v0.22.1] - 2026-12-26 - One box to log or ask anything, a job hunt page, a post studio and days that write themselves.

### Added

- **One box to log anything.** Press `Alt+Shift+C`, or use the search bar, and type or say "gym, bench 115 3x6, tired, follow up with Wafer Monday". Luma files it as a habit, a mood, a note and a task, with one Undo. Speech is written out on your computer. (#251)
- **Ask your life.** The same box answers one question across notes, daily notes, trades, mail, calendar, tasks and GitHub, with sources you can click. Pick an AI in **Settings → The assistant**. (#257)
- **The Voyage, a job hunt page.** Who you spoke to, who owes a reply, prep before calls, and notes after them from a minute of talking. Imports a CSV tracker and suggests updates from job mails. (#258)
- **The Signal, a post studio.** Drafts X and LinkedIn posts from what you did, queues them, opens the composer when you press Send, and learns from results and dropped drafts. (#259)
- **The Orbit drafts your daily note** each evening, or the next morning, from commits, releases, trades, calendar, tasks and screen time. You fix it and tap a mood. (#252)
- **Habits can tick themselves** when an application is sent, on the first PC use by a set time, on a commit, or after some focus. (#253)
- **Finished**, a list on each review of what shipped, merged, closed and was handed in. (#254)
- **Sleep and energy** on weekly and monthly reviews: nights estimated from PC use, next to mood, trading and focus. (#261)
- **Trading rules check for options.** The Ledger and the taskbar warn about one trade too many, a trade after your losing limit, too much money at risk, or a late entry. Limits are in **Settings → The Ledger**. (#255)
- **Mark all as read** in The Ledger. New fills have a small dot until you press it. (#249)
- **Cards for every icon in the taskbar's Luma pill.** Mail, tasks, trades, money, study and Orbit open a small card, without opening the app. The trades icon counts fills you have not read. (#262)

### Changed

- **Luma starts with about a third less code.** Background work, the search bar and rarely used dialogs load after the first paint.
- **Checks and releases run faster.** The app and the taskbar build side by side, and a change without desktop code skips both.
- **The taskbar uses much less CPU while music plays**, and a little less memory.

### Fixed

- **Agent sounds are Luma's own again.** v0.22.0 played the Windows notification sound when Claude or Nova finished or needed you. The old tones are back, and a finished timer or conversion no longer plays two sounds at once.
- **Links to GitHub, mail and calendar open again** in the desktop app.
- **The Today card picks up changes made to the note elsewhere**, and keeps what you have not saved.
- **Screen time no longer counts hours the PC was asleep.**
- **Long budget names in the taskbar** no longer run over the percentage.

## [v0.22.0] - 2026-12-25 - A taskbar of Luma's own replaces the dynamic island.

### Added

- **A taskbar that replaces the Windows one.** Floating pieces of liquid glass with your apps, tray icons, usage rings with temperatures, AI plan limits, weather and a pill for Luma with counts for mail, tasks, fills, payments, cards and habits, which also shows whatever needs you: approvals, music, the timer, the next event. Panels over an app window are solid. Turn it on in **Settings → Taskbar**, where every ring, key and message has its own switch. The Windows taskbar comes back whenever this one is off, quits or crashes. Windows 11 only.
- **Start, Alt+Tab, clipboard history and quick settings of its own**, on the usual Windows keys. Each key can be given back to Windows. Start finds every file on your drives, every Windows setting and words inside your documents.
- **Hide while apps are open.** The taskbar hides while a window is open and returns when you point at the edge.
- **Nova chats in the taskbar.** See, allow, deny and answer them there once Nova's status channel is on.
- **Typed quick add.** `Lunch tomorrow at 1pm` in the taskbar's calendar adds the task at that time.

### Changed

- **Claude Code only waits for the taskbar while it runs.** A question no longer waits 30 seconds with nothing there to answer it.
- **The Convert tab moved to the taskbar** and takes one format, edit or preset at a time. Combine several edits in a preset.

### Removed

- **The dynamic island**, its window, hotkey (`Alt+Shift+I`) and tray item. Its ring, sound and stock choices carry over to the taskbar. The taskbar stays off until you turn it on.

## [v0.21.24] - 2026-12-25 - Far less CPU for the island and moving backdrops.

### Changed

- **The dynamic island uses far less of the computer while Claude works.** The Claude orb redrew on every screen refresh, 120 times a second on a 120 Hz display. It now draws 30 times a second, which takes much less CPU, and stops while the island is hidden or the orb is scrolled out of view.
- **Pages with moving backdrops use about half the CPU.** Slow decorative motion (the light around buttons, the Portal icon, clouds, stars and glows) draws 10 to 30 times a second instead of on every screen refresh, and stops when none of it is on the page.

### Fixed

- **The Orbit reloaded once a second without a vault.** The review kept flashing its loading bars and never appeared when no Obsidian vault was connected or it could not be read.

## [v0.21.23] - 2026-12-21 - A new Luma star icon and banner.

### Changed

- **New Luma icon.** The app, installer, tray, browser tab, splash screen and sign-in screen show the new glowing star; the macOS menu bar shows its silhouette. The README has the new banner.

### Fixed

- **The sidebar still said "Crystal OS".** The header at the top of the sidebar now reads Luma, and shows an L when collapsed.

## [v0.21.22] - 2026-12-20 - Crystal OS is now Luma, with Do Not Disturb in the tray and PDF rotation.

### Changed

- **Crystal OS is now Luma.** The app, installer, tray, windows and repository (`joezhuo2/luma`) use the new name. On first launch Luma moves your settings, chats, saved data, launch-at-login and Explorer menu entries from Crystal OS, so nothing needs setting up again. Uninstall Crystal OS from Windows Settings afterwards.

### Added

- **Do Not Disturb in the tray menu.** Right-click the tray icon and pick **Toggle Do Not Disturb**, the same as `Alt+Shift+D`.
- **Rotate PDFs in The Observatory.** **Rotate left** in the reader toolbar turns the pages 90° counterclockwise per click. AI marks and region captures turn with them.

### Fixed

- **CPU speed always showed the base clock.** The island's System tab now shows the live clock speed, boost included, as Task Manager does.

## [v0.21.21] - 2026-12-20 - The island shows again in the installed app.

### Fixed

- **The island showed "404 Page not found" in v0.21.20.** In the installed app the island window loaded the main app instead of the pill. It draws the pill again.

## [v0.21.20] - 2026-12-20 - Crystal Converter moves into the island: a Convert tab, with progress in the pill.

### Added

- **Convert tab in the island.** Drag a file onto the pill, or drop it in the tab, to convert or edit it with ffmpeg: images, video, audio, documents, PDFs and archives. Pick a tile, check the estimate and press Start. To drop on Notes or a Claude card instead, hold the file over that tab's button for a moment. Windows only; ffmpeg is found or installed on demand.
- **Conversion progress in the pill.** The pill widens with a progress ring, shows a check and the result, then shrinks. The pill has a switch for it in **Settings → Dynamic island**.
- **Converter in Settings.** Output folder, replace original, hardware encoding, parallel files, sounds, your own presets with quick keys and JSON import and export, and install buttons for ffmpeg, LibreOffice, Ghostscript, whisper.cpp and rembg.
- **More ways to start a conversion.** An Explorer right-click menu (off by default), and two hotkeys for the Explorer selection and the clipboard, unset until you set them.

## [v0.21.19] - 2026-12-17 - An AI tab in The Observatory that searches inside your files and keeps its chats, and courses become topics.

### Added

- **AI tab on every topic.** Past chats on the left, the chat in the middle, and tokens used, context window and files on the right. Drag the dividers to resize each part. The home's Ask button opens the same view for every topic. Both still need **Ask about a topic** or **Ask about every topic** on in Settings. ([#234](https://github.com/joezhuo2/crystal-os/issues/234))
- **Ask chats are saved.** Search, pin, rename or delete them (with Undo). They are kept in your Obsidian vault when one is connected, else in app storage; **Settings → The Observatory → Save AI chats in** changes it. ([#234](https://github.com/joezhuo2/crystal-os/issues/234))
- **The AI searches inside your files.** It looks through the text of every page before it picks the ones to read, instead of going by titles and headings. Scanned pages without text are not searched. ([#234](https://github.com/joezhuo2/crystal-os/issues/234))
- **Topic map.** The AI keeps `_map.md` in the topic's folder with a short overview of each file it has read, so later chats start from it. On by default; **Keep a topic map** in Settings turns it off. ([#234](https://github.com/joezhuo2/crystal-os/issues/234))
- **Side chat.** Highlight something in a chat to ask about just that, without adding to the main chat. ([#234](https://github.com/joezhuo2/crystal-os/issues/234))
- **Provider, model and effort per chat**, and tick files to limit a chat to them. ([#234](https://github.com/joezhuo2/crystal-os/issues/234))
- **Diagrams and PDF pages in answers.** The AI can draw mermaid diagrams and show a page of your PDFs. ([#234](https://github.com/joezhuo2/crystal-os/issues/234))

### Changed

- **Courses are now topics**, for any set of related files and notes. A topic marked as a course also has a term, exams and the **Grades** tab; a name like MATH117 is marked for you. What was called a topic is now a subtopic. Your vault folders and notes stay the same. ([#234](https://github.com/joezhuo2/crystal-os/issues/234))
- **Archived topics** have a dotted border while **Show archived** is on. ([#234](https://github.com/joezhuo2/crystal-os/issues/234))

## [v0.21.18] - 2026-12-16 - Ask about highlighted AI text and drag AI marks in The Observatory, and loading placeholders in The Ledger.

### Added

- **Ask about part of an AI answer.** In any Observatory chat, highlight some of the answer and start typing. The highlighted text is quoted above the question box and sent with your question. ([#232](https://github.com/joezhuo2/crystal-os/issues/232))
- **Move and resize AI marks.** Drag a mark on the PDF to move it, or drag its edge or corner to resize it. With a mark focused, the arrow keys move it and Shift with an arrow key resizes it. ([#232](https://github.com/joezhuo2/crystal-os/issues/232))
- **Show in File Explorer** in the PDF reader's toolbar opens the folder with the open PDF selected. ([#232](https://github.com/joezhuo2/crystal-os/issues/232))

### Fixed

- **Dark empty cards while scrolling The Ledger.** The loading screen now has placeholder cards for the whole page, and cards further down show loading lines until you scroll near them. ([#231](https://github.com/joezhuo2/crystal-os/issues/231))

## [v0.21.17] - 2026-12-16 - The Observatory keeps your place, shows your last chat, and draws AI marks you can see.

### Added

- **Forward in The Observatory.** The right arrow key reopens the PDF, course or view you just went back from, where you left it. You can rebind it in Settings. ([#229](https://github.com/joezhuo2/crystal-os/issues/229))
- **Space after the last page.** The PDF reader scrolls half a screen past the end. ([#229](https://github.com/joezhuo2/crystal-os/issues/229))

### Changed

- **The Observatory keeps your place.** Switching to another page and back reopens the same course, tab or PDF at the same scroll position, page and zoom. ([#229](https://github.com/joezhuo2/crystal-os/issues/229))
- **AI marks** are red with a white edge, and highlights are stronger, so they show on white and black slides. ([#229](https://github.com/joezhuo2/crystal-os/issues/229))

### Fixed

- **Saved chats missing from the reader.** Reopening a PDF shows the chat you used last instead of an empty one, and a question or answer you left midway is kept. ([#229](https://github.com/joezhuo2/crystal-os/issues/229))
- **The reader opened scrolled down**, with the AI panel's header out of view. It now opens at the top. ([#229](https://github.com/joezhuo2/crystal-os/issues/229))

## [v0.21.16] - 2026-12-15 - Bank connections in The Vault, saved AI chats and page marks in The Observatory, and a Google Calendar sign-in fix.

### Added

- **Bank connections in The Vault.** Connect your banks through Plaid from the bottom of the Accounts card. Accounts, balances and transactions are fetched read-only, every 6 hours and on **Sync**. A purchase already logged by hand, from mail or from a CSV is matched instead of added twice, and card payments and moves between your own accounts become one transfer. Needs your own Plaid keys in **Settings → Startup → Local API keys**, and Windows, which encrypts the access tokens. ([#203](https://github.com/joezhuo2/crystal-os/issues/203))
- **USD and CAD in The Vault.** Each transaction has a currency, flipped from its badge. USD amounts are converted to CAD at the current rate, and an **All / USD / CAD** bar filters the page. ([#203](https://github.com/joezhuo2/crystal-os/issues/203))
- **AI categories.** With a provider picked in **Settings → The Vault** (off by default), imports that no rule or past transaction matches get a category. Only the transaction names and your category names are sent. ([#203](https://github.com/joezhuo2/crystal-os/issues/203))
- **Saved AI chats.** Your last reader chats in The Observatory reopen with their PDF. **Settings → The Observatory → Saved AI chats** sets how many are kept across every course, 5 by default. ([#226](https://github.com/joezhuo2/crystal-os/issues/226))
- **AI marks on the page.** In a reader chat the AI can point at things on the PDF with highlights, boxes, circles, underlines and pins. Hover one for its note, delete it, or hide them all. ([#226](https://github.com/joezhuo2/crystal-os/issues/226))
- **Question pool buttons.** **Accept selected** and **Reject all** (with Undo) join **Accept all** and **Reject selected**. ([#226](https://github.com/joezhuo2/crystal-os/issues/226))

### Changed

- **Deleting a transaction asks first.** ([#203](https://github.com/joezhuo2/crystal-os/issues/203))
- **Color picker.** Categories and the Nebula accent use a themed color picker instead of the system one. ([#203](https://github.com/joezhuo2/crystal-os/issues/203))
- **Bank withdrawals** show the alert's description instead of "Withdrawal from" your bank when there is one. ([#203](https://github.com/joezhuo2/crystal-os/issues/203))
- **Icon buttons in the question pool.** Every action is an icon with a tooltip. ([#226](https://github.com/joezhuo2/crystal-os/issues/226))
- **Observatory file search** shows each PDF's file name in gray beside its title, and the reader opens and closes full screen with a short animation. ([#226](https://github.com/joezhuo2/crystal-os/issues/226))
- **README.** The README is much shorter. The details moved to [features.md](features.md), [screenshots.md](screenshots.md), [project-structure.md](project-structure.md) and [CONTRIBUTING.md](CONTRIBUTING.md), and the tour is new, at 60 fps.

### Fixed

- **Google Calendar sign-in.** After you finished signing in from the desktop app, The Horizon kept asking you to sign in. It now notices within a few seconds, and an expired sign-in no longer hides a working one. ([#103](https://github.com/joezhuo2/crystal-os/issues/103))
- **Scrolling in The Ledger.** The mouse wheel scrolls the page again while the cursor is over a card. ([#227](https://github.com/joezhuo2/crystal-os/issues/227))
- **Accept all** skipped every question marked "AI, unverified". It now accepts the ones with a topic and keeps their mark. ([#226](https://github.com/joezhuo2/crystal-os/issues/226))
- **Back from the PDF reader** returns to where you were in the list. ([#226](https://github.com/joezhuo2/crystal-os/issues/226))
- **Observatory file search** no longer has its focus outline cut off. ([#226](https://github.com/joezhuo2/crystal-os/issues/226))
- **Vault note link** uses the app's tooltip.
- **Quotes in the main window.** The exchange rate and The Ledger's benchmark line can load in the desktop app again. ([#203](https://github.com/joezhuo2/crystal-os/issues/203))

## [v0.21.15] - 2026-12-13 - Bank withdrawals, PayPal payouts and BMO card alerts in The Vault.

### Added

- **Bank withdrawals in The Vault.** Withdrawal alert emails from your bank ("There was a withdrawal from your account for: Amount: $22.36") are logged as expenses named after the account, such as *Withdrawal from BMO account ending 785*. A withdrawal alert that matches an e-Transfer you sent within a day is skipped so the money is not counted twice. ([#203](https://github.com/joezhuo2/crystal-os/issues/203))
- **PayPal payouts in The Vault.** PayPal emails saying someone sent you money, including payouts such as "WFH Tasks has sent you US$65.00", are logged as income. **Sync** now also scans PayPal mail and withdrawal alerts. ([#203](https://github.com/joezhuo2/crystal-os/issues/203))

### Fixed

- **BMO credit card alerts.** "New activity on your credit card" alerts were filed as security mail because their "Sign in to review your updated balance" line looked like a sign-in warning, so the purchase was never logged. They are now logged with their amount and merchant. ([#203](https://github.com/joezhuo2/crystal-os/issues/203))

## [v0.21.14] - 2026-12-13 - Mail Sync in The Vault, Ledger stats on the main page, and an All mail list in The Courier.

### Added

- **Sync in The Vault.** A new **Sync** button scans the past year of your Gmail for card purchase alerts and Interac e-Transfers and adds the ones not logged yet. Outlook accounts keep the normal import from cached mail. ([#203](https://github.com/joezhuo2/crystal-os/issues/203))
- **e-Transfers in The Vault.** Interac e-Transfers you receive are logged as income, and ones you send (including paid money requests) as expenses. Transfers to or from investment platforms such as Coinbase are skipped. ([#203](https://github.com/joezhuo2/crystal-os/issues/203))
- **All mail in The Courier.** A search bar and an **All mail** card under the four mail cards list every cached email, newest first; typing filters by sender, subject and preview. Every Courier list loads more rows as you scroll. ([#222](https://github.com/joezhuo2/crystal-os/issues/222))

### Changed

- **Ledger stats on the main page.** The Stats tab is gone. The **Show results in** switch and the eight stat tiles sit above the P/L charts, and the other stats cards, including **Analyze my journal**, sit below them at one shared height, scrolling inside when needed. ([#221](https://github.com/joezhuo2/crystal-os/issues/221))
- **Icon buttons.** The Vault's Categories, Rules, Recurring and Import CSV buttons, The Ledger's Sync and Import CSV buttons and The Courier's Refresh button are icon-only, with themed tooltips and a press animation. ([#203](https://github.com/joezhuo2/crystal-os/issues/203), [#221](https://github.com/joezhuo2/crystal-os/issues/221), [#222](https://github.com/joezhuo2/crystal-os/issues/222))

### Fixed

- **Warm tooltips.** Moving the cursor up from one button to the next no longer lands on the open tooltip; the tooltip lets the cursor pass through to the button underneath. ([#223](https://github.com/joezhuo2/crystal-os/issues/223))

## [v0.21.13] - 2026-12-11 - AI coaching in The Ledger, and theme-ready page colors.

### Added

- **AI trade feedback.** Pick an AI provider and model in **Settings → The Ledger** (off by default). The journal editor and the Not taken dialog then have **AI feedback**: it reads the trade's facts and notes and streams short coaching on what went well, what to improve, rule adherence and risk. **Save to journal** keeps it with the trade. The **Stats** tab has **Analyze my journal**, which looks at your stats, your 50 most recent trades and your trades not taken and suggests patterns, mistakes, strengths and three rules to try; the last analysis is kept on this device. Nothing is sent until you pick a provider and click. ([#215](https://github.com/joezhuo2/crystal-os/issues/215))

### Changed

- **Theme colors.** Each page's palette in the stylesheet is now a set of theme variables instead of fixed colors, so themes can restyle them. Nothing looks different. Weather sky and sun art stays fixed. ([#209](https://github.com/joezhuo2/crystal-os/issues/209))

## [v0.21.12] - 2026-12-11 - Trades not taken and a Stats tab in The Ledger.

### Added

- **Trades not taken.** The Ledger has a **Not taken** tab for setups you skipped: a valid signal you passed on or a gut call you did not take. Each one has a full journal plus your own entry, exit, side, quantity and dates, shows its would-be P/L and R with a **Not taken** badge, and never counts toward real P/L, positions, ACB or exposure. Search with `taken:no`, `missed:skipped` or `missed:gut`. ([#214](https://github.com/joezhuo2/crystal-os/issues/214))
- **Ledger stats.** A new **Stats** tab shows P/L split by rules followed, missed trades in dollars and R, rule adherence per day or week next to P/L, expectancy and a histogram of R results, risk per trade as a share of your account, max and current drawdown and losing streaks, trades opened after a loss, entry slippage and MAE/MFE, breakdowns by setup, holding style, event day, hour and weekday, fees and FX conversions, open exposure by ticker and sector, and a buy-and-hold benchmark line (SPY by default, changeable on the page). The journal editor gains planned entry, MAE, MFE, event day, setup and holding style under **More**. **Settings → The Ledger** picks dollars (default) or R and holds your account size. ([#217](https://github.com/joezhuo2/crystal-os/issues/217))

## [v0.21.11] - 2026-12-11 - Keyboard-friendly dialogs and Home cards, more readable text, and card alerts in The Vault.

### Changed

- **Dialogs.** The category manager, the Horizon day panel and event form, the Engine task form and The Vault's transaction drawer are real dialogs: screen readers announce them, Tab stays inside, and focus goes back where you were when they close. ([#206](https://github.com/joezhuo2/crystal-os/issues/206))
- **Home cards.** Every card on Pulse is a real button, so you can reach it with Tab and see the focus ring; the controls inside a card still work on their own. ([#205](https://github.com/joezhuo2/crystal-os/issues/205))
- **Readable text.** Dim labels, hints and metadata across the app are brighter, and 8 to 10 px labels are now 11 px. In the default theme, secondary and accent text are lighter so they pass the 4.5:1 contrast standard, and primary buttons use dark text. ([#207](https://github.com/joezhuo2/crystal-os/issues/207), [#210](https://github.com/joezhuo2/crystal-os/issues/210), [#211](https://github.com/joezhuo2/crystal-os/issues/211))
- **Gradient text.** Page titles use plain theme colors; only the sidebar Crystal OS name keeps its gradient, which now follows each theme. ([#208](https://github.com/joezhuo2/crystal-os/issues/208))
- **Smoother motion.** The atmosphere sun moves with transforms instead of layout properties, and the hidden sidebar pill no longer keeps a compositor layer. ([#212](https://github.com/joezhuo2/crystal-os/issues/212), [#213](https://github.com/joezhuo2/crystal-os/issues/213))

### Fixed

- **Card alerts in The Vault.** Credit card activity emails ("New activity on your credit card") were filed under Security alerts and never logged. They now count as purchases and are logged as Vault transactions under the merchant name. ([#216](https://github.com/joezhuo2/crystal-os/issues/216))

## [v0.21.10] - 2026-12-09 - Search The Ledger, fetch mail in the background, and credit card reminders in The Vault.

### Added

- **Ledger search.** The Ledger has a search box beside its filters. Words match a trade's name, ticker, account, notes, tags, grade and dates, and typed filters narrow further: `grade>B` (A is best; also `>=`, `<`, `<=`, `grade:A`, `grade:none`), `rules:yes` or `rules:no`, `date:11/05/2026-12/09/2026` (a range, or one day), `pl:>20%` (percent) or `pl:>100` (amount), `held:>30` (days), `tag:`, `account:`, `ticker:`, `type:stock|option|call|put`, `side:long|short` and `status:win|loss|open|closed|expired|incomplete`. Words and filters mix freely, every one must match, and the stats and charts follow the search like the other filters. The **?** button beside the box lists the syntax. ([#201](https://github.com/joezhuo2/crystal-os/issues/201))
- **Grade and Rules columns.** The **Closed** and **Open** lists in The Ledger show each trade's journal grade and a checkmark when you followed your rules. ([#201](https://github.com/joezhuo2/crystal-os/issues/201))
- **Background mail.** **Settings → The Courier** has **Auto fetch in the background**: every that many minutes (0, the default, is off; up to 1440) Crystal OS fetches your mail, even from the tray, and sends one notification when new mail arrives, with the sender and subject or a count. Do Not Disturb silences it. ([#202](https://github.com/joezhuo2/crystal-os/issues/202))
- **Credit card reminders.** An account in The Vault can be marked as a **Credit card** with a **Payment due day** (1 to 31; a day past the end of a short month falls on its last day). The next payment shows in **Upcoming** with the amount owed, and a notification reminds you when it is three days away or less and again on the due date. It follows the **Bill reminders** switch. ([#203](https://github.com/joezhuo2/crystal-os/issues/203))

### Fixed

- **Open in File Explorer.** The Observatory's Open in File Explorer and Show in File Explorer buttons always answered "Not found". They now open the folder, or the file's folder with the file selected. ([#200](https://github.com/joezhuo2/crystal-os/issues/200))

## [v0.21.9] - 2026-12-07 - Warm tooltips everywhere, and show an Observatory file in File Explorer.

### Added

- **Show a file in File Explorer.** Each file on an Observatory course's **Resources** tab has an icon button, beside Process, Find questions and Open, that opens its folder in File Explorer with the file selected. ([#198](https://github.com/joezhuo2/crystal-os/issues/198))

### Changed

- **Warm tooltips.** After one tooltip has shown, moving to another control within half a second shows its tooltip at once, with no delay and no fade-in. This now holds everywhere, including the Observatory's icon buttons and The Ledger, which used to wait for the full delay on every button. ([#197](https://github.com/joezhuo2/crystal-os/issues/197))

## [v0.21.8] - 2026-12-06 - Search your Observatory files, open their folders, and keep the AI question box in view.

### Added

- **File search.** The Observatory home has a search box over the files of every course, and each course's **Resources** tab has one over its own files. It matches file names and titles as you type; pick a result to open it in the reader. ([#194](https://github.com/joezhuo2/crystal-os/issues/194), [#195](https://github.com/joezhuo2/crystal-os/issues/195))
- **Search PDF text.** An icon button beside the search box also matches the text inside each PDF, and opens the result at the first page that holds every word. It is off by default, and each PDF is read once per session.
- **Open in File Explorer.** An icon button in the Observatory header opens The Observatory's folder, or the open course's folder. ([#192](https://github.com/joezhuo2/crystal-os/issues/192))

### Changed

- **The AI question box stays in view.** In the Observatory **Ask** chats and the reader's AI panel, the question box stays pinned to the bottom while you scroll back through the answers. ([#193](https://github.com/joezhuo2/crystal-os/issues/193))

## [v0.21.7] - 2026-12-04 - End processes, attach files and see two Claude sessions in the island, jump to subchapters, and a lighter open window.

### Added

- **End process.** Each row under the island's **Top processes** has an End button. It asks once more, then ends every process with that name. Windows system processes and Crystal OS itself are refused. ([#186](https://github.com/joezhuo2/crystal-os/issues/186))
- **Drop files on the island.** Drop files on a Claude session card to add their full paths to the message. Drop a PDF, PNG or JPG on the Notes tab to attach it: on Save it is copied into an `attachments` folder beside the note and embedded with `![[...]]`. ([#188](https://github.com/joezhuo2/crystal-os/issues/188))
- **Subchapter dropdown.** The Observatory reader shows a second dropdown with the subchapters (1.1, 2.3) of the chosen chapter, read from the PDF's bookmarks or, without bookmarks, from its numbered headings. Books you already added need no reprocessing. ([#190](https://github.com/joezhuo2/crystal-os/issues/190))

### Changed

- **Two Claude sessions at a time.** The island's Claude tab shows two session cards per page when both fit without scrolling, and one otherwise. The arrows and the counter move by page. ([#187](https://github.com/joezhuo2/crystal-os/issues/187))
- **Lower CPU use while the window is open.** ([#184](https://github.com/joezhuo2/crystal-os/issues/184)) Profiling the open window showed the page working about 30% of the time while idle on Home, almost all of it restyling running animations on every frame.
  - The Flux Lines backdrop is drawn from a worker, so it no longer makes the page produce 30 frames a second, each of which restyled every running animation.
  - The Portal and Arcade gradient titles step 12 times a second and the Terminal glitch 20 times a second, instead of on every screen refresh.
- **Lower memory use in the reader.** The Observatory reader frees the image of a page once it is well off screen and draws it again when you scroll back. Before, every page you had scrolled past stayed in memory.

## [v0.21.6] - 2026-12-03 - Calmer, quicker motion that respects reduced motion, and dialogs that close smoothly.

### Added

- **Smooth scrolling switch.** **Settings → Performance** has a Smooth scrolling switch for the eased mouse-wheel scrolling. It is off by default, and it stays off while your system asks for reduced motion. It now eases at the same speed on 60 Hz and high refresh rate screens.

### Changed

- **Native scrolling by default.** The mouse wheel scrolls natively everywhere, the island included, unless you turn Smooth scrolling on.
- **One modal animation.** The task, event, transaction and category forms and the app's dialogs now open with the same short fade and scale, and close with a smaller, quicker one. Nothing bounces any more.
- **No bounce on tabs.** The navigation and Trades pill indicators slide without overshoot, and the Engine and Horizon view switches no longer stretch past their target.
- **Menus grow from their button.** Popovers, dropdown and right-click menus, selects and tooltips scale out from the control that opened them instead of from their centre.
- **Instant command box.** The command box panel appears and closes at once with its hotkey; only the dimmed backdrop fades in.
- **Home and Weather lists appear at once.** Notes, today's events, top tasks and forecast rows no longer fade in one after another.
- **Still review dot.** The dot on Home's Orbit button that marks a ready review no longer pulses.
- **Sliders follow your hand.** A slider's thumb glides only when you click on the track; dragging it or using the arrow keys moves it directly.

### Fixed

- **Reduced motion in every animation.** Animations driven from code (modals, panels, list changes) now drop their movement when your system asks for reduced motion or **Reduce transitions** is on, as CSS animations already did.
- **Dialogs vanished when closed.** Course, outline, sort, Ask, work review, Find questions, trade, position and delete event dialogs now play their closing animation instead of disappearing.
- **Smoother progress bars.** Capacity, budget, contribution room and context bars, the Pomodoro ring and the glass card hover animate only the properties that change, so they no longer recompute layout while they move.

## [v0.21.5] - 2026-11-30 - Arcade games free their memory, the calendar shows at once, and the Add Task button stays readable.

### Added

- **Cache calendar events.** A new Performance switch, on by default, keeps the last Google Calendar events on this device, so The Horizon, Home and reminders show them at once on launch while fresh ones load. Turning it off or disconnecting deletes the saved copy.
- **Reconnect button.** The Horizon has an icon button next to Disconnect that checks the connection and reloads every event from Google.

### Fixed

- **Arcade memory and CPU.** Every game you opened kept its own browser process running in the background. A game you leave is now closed after the **Portal unload delay** and reloads when you go back, still signed in.
- **Invisible Add Task text.** Hovering the Add Task button in The Engine (and the matching buttons in The Vault) no longer hides its text, including with Blur set to Off.

## [v0.21.4] - 2026-11-29 - The dynamic island and the hidden main window use less CPU and memory while idle.

### Changed

- **Lighter island while collapsed.** While the island is only a pill it refreshes system stats every 5 seconds and warnings every 15 seconds, instead of every 2 and 5. It refreshes at once when you open it, and stops while it is hidden.
- **Claude activity is pushed, not polled.** The island no longer asks for Claude Code activity every 1.5 seconds or re-reads `settings.json` each time; the hook listener sends an update when something changes.
- **Disk space is read less often.** The list of disks and their free space is read at most every 90 seconds instead of on every stats refresh, so a newly connected drive can take up to 90 seconds to appear.
- **Fewer cursor checks.** The island checks the cursor 8 times a second while collapsed and once a second while hidden, instead of 20; it still checks 20 times a second while open.
- **Smaller island and command box.** Both load a small page of their own instead of the whole app and its stylesheet.

### Fixed

- **Memory when started hidden.** When Crystal OS starts in the tray, the main window's memory is trimmed straight away, as it already was when you hid the window yourself.

## [v0.21.3] - 2026-11-29 - See your queued Claude messages, smooth scrolling in the island, and more Performance options.

### Added

- **Queued and sent Claude messages.** The island's Claude card lists each message waiting for Claude's next step, then shows the last one as sent once Claude has it.
- **Blur choice.** **Settings → Performance → Blur** offers Full, Reduced or Off. Reduced keeps the frosted glass with a much smaller blur; Off is the old **Reduce blur** switch, and a saved Reduce blur carries over as Off.
- **No card glow.** A new Performance switch stops default-theme cards lighting up around the cursor.

### Changed

- **Send button.** The island's Send button is an icon, and briefly turns into a check in the theme colour once the message is sent.
- **Smooth scrolling in the island.** Scrolling sections in the island glide like the rest of the app.

### Fixed

- **Long names in The Courier.** A long sender name no longer widens the Home widget into its neighbours; it is cut off with an ellipsis.
- **Cut-off tooltips.** Long tooltips, such as a long Claude step, wrap inside the window instead of running off its edge.

## [v0.21.2] - 2026-11-29 - Steer Claude Code from the island, move the island, and fixes for hiding it, saved stocks and Portal audio.

### Added

- **Open a Claude chat.** Click a session card on the Claude tab, or the orb in the pill, to open that conversation in Claude Desktop.
- **Answer Claude from the island.** When Claude asks for permission, the Claude tab card and the Home tab show **Allow** and **Deny**. When Claude asks a question, its options show as buttons. The island holds the request for 30 seconds, then Claude's own prompt takes over.
- **Message Claude from the island.** Type in the card's message field at any time. The message waits and reaches Claude at its next step, or when it finishes, and **Clear** drops queued messages. Existing hook installs are updated when Crystal OS starts.
- **Move the island.** Hover the island and drag the pill to move it. Its position is remembered.

### Fixed

- **Hiding the island while it was open.** Hiding it with `Alt+Shift+I` or the tray while the panel was open left it unable to come back, apart from a brief flash.
- **Stocks reset after updates.** The watchlist, pinned ticker and range are now also saved in the app settings and restored if they go missing.
- **Portal audio pausing.** Spotify and other apps playing audio in the background with **Keep loaded in background** on paused for a few seconds every few minutes. Apps playing audio are no longer trimmed for memory while hidden.

## [v0.21.1] - 2026-11-28 - Math renders correctly in AI answers, the chat scrolls while a reply streams, and Settings animates between sections.

### Added

- **Settings animations.** Sub sections in the Settings navbar slide open and closed, and a section fades in when you switch to it. Both are skipped when reduced motion or **Reduce transitions** is on.

### Fixed

- **Math symbols.** Vector arrows sat inside their letter, subscripts were not lowered and `≠` showed as `/=`. They now render as written.
- **Multi-line formulas.** A formula block whose `$$` shared a line with the formula turned the rest of the answer into red raw text. It now renders as a formula.
- **Scrolling while the AI answers.** In the Observatory's AI chat and The Nebula, scrolling during a reply was pulled back to the bottom. The view now follows new text only while you stay at the bottom, and long answers full of math no longer stall scrolling.

## [v0.21.0] - 2026-11-28 - A dynamic island for system stats, Claude Code, stocks and the focus timer, and a side navbar in Settings.

### Added

- **Dynamic island.** On desktop, **Settings → Dynamic island** adds a small pill at the top of the screen that stays above other apps. It shows CPU, RAM and GPU rings, the focus timer, Claude Code status and a pinned stock. Hover it to open the panel. Off by default.
- **Home tab.** The next event or task, Claude sessions, the running timer, the pinned stock and recent messages. A row of icons at the top opens any installed page in Crystal OS.
- **Claude tab.** A card per Claude Code session with its status, current tool, subagents, time working and waiting, tools used, files edited and context use. It needs Claude Code hooks, installed from the tab's **Install hooks** button.
- **Claude sounds.** A chime plays when a session finishes, needs approval or hits an error. The speaker button on the Claude tab mutes them, and each sound has its own switch in Settings. They may stay silent until you have clicked the island once after Crystal OS starts.
- **System tab.** Usage rings, temperatures, clock speed, disks, network and battery, and the top processes by CPU, memory, GPU, disk or network, with search.
- **Stocks tab.** A watchlist with price, change and a graph from 1 day to all time. Pin one ticker to the pill.
- **Focus tab.** Click the time while paused to type minutes, search for the task the focus counts toward, and start, reset or skip with icon buttons.
- **Notes tab.** Append a tagged note to a vault file, with tag suggestions.
- **Warnings.** The island flags the microphone or camera in use, low battery, high temperature, a nearly full disk and low memory. Each has its own switch.
- **Hide the island.** `Alt+Shift+I` hides the island or brings it back without taking focus from the app you are in. **Show / Hide dynamic island** in the tray menu does the same. The island does not hide for fullscreen apps on its own, so use this there. The combo can be changed in **Settings → Keyboard shortcuts**.
- **Settings in the tray menu.** The tray menu opens Crystal OS on the Settings page.
- **Skip the Pomodoro phase.** The timer can skip straight to the next focus or break.
- **A side navbar in Settings.** Settings shows one section at a time, picked from a navbar with expandable sub sections.

### Changed

- **The tray menu is shorter.** The focus timer items and **Quick Add…** are gone from the tray menu. The tray tooltip still shows the countdown, and the timer is on the island's Focus tab.
- **The search bar lists Settings above recent items.**

## [v0.20.2] - 2026-11-28 - Less work while the window is hidden, lighter terminal output, and two new Performance switches.

### Added

- **Still button borders.** **Settings → Performance → Still button borders** stops the light circling the border of buttons in the default theme. It is not part of **Performance mode**.
- **Unload the command box when closed.** On desktop, a new Performance switch closes the command box window each time you dismiss it, which frees its memory. It then takes a moment longer to open. Off by default.

### Changed

- **Less work while the window is hidden.** The Home clock, the Now card and the **Fits today?** bar stop updating every minute while the window is hidden, and catch up when you return.
- **Fewer background wake-ups.** The reminder scheduler checks the hour once an hour instead of every 30 seconds. Reminders still arrive on time.
- **Terminal output costs less.** A burst of output reaches the page as one update instead of many. Typing is as fast as before.
- **Lower memory use.** A blurred backdrop image is freed when you change its blur, and backdrops kept in the background release their GPU layers.
- **The Nebula backdrop does less work per frame.**

## [v0.20.1] - 2026-11-27 - Ask the AI about your courses in The Observatory, Word documents as resources, and search that finds shortcut groups.

### Added

- **Ask about every course.** With **Settings → The Observatory → Ask about every course** on, a new button on the Observatory home opens a chat that answers from all your course PDFs and topic notes.
- **Ask about a course.** A second switch adds the same chat to each course page, on the tab row, limited to that course.
- **Ask about the open PDF.** A third switch lets the reader's AI panel take a typed question without boxing a region first. It finds the relevant pages itself, so long PDFs stay fast.
- **Only the relevant pages are sent.** The AI first sees a short map of chapters and page headings, picks at most 12 pages, and answers from those. Each answer lists its sources; click one to open the PDF at that page. All three switches need an AI provider and are off by default.
- **Word documents.** Drop a `.docx` file and it is saved as a PDF first, like slides. This needs Word or LibreOffice.
- **Search finds shortcut groups.** Typing "observatory hotkey", "calendar shortcuts" or similar in the search bar offers **Settings → In-app shortcuts** for that module and scrolls to its group.

### Changed

- **Deleting a resource asks first.** The trash button now opens a confirmation. Undo still restores the file.
- **Save grades is an icon on the tab row,** next to Overview, Topics, Resources and Grades, like the Resources buttons.

### Fixed

- **Back from a PDF returns to Resources.** While a resource is open, the course's Back button, which went to the Observatory home, is hidden. The reader's Resources button takes you back to the list.

## [v0.20.0] - 2026-11-26 - Lower CPU and memory use in every tab, three new Performance options, and no more notification bursts.

### Added

- **Backdrop frame rate.** **Settings → Performance → Backdrop frame rate** draws the animated backdrops at full or half rate. Motion keeps the same speed at either rate.
- **Reduce blur.** A new Performance switch replaces the frosted-glass blur behind cards, panels and toasts with solid panels. It is part of **Performance mode**.
- **Background refresh.** Turn it off and weather, calendar events and travel times stop refreshing while the window is hidden. Reminders still fire. On by default.

### Changed

- **Performance mode now covers five switches.** If you had it on, your four earlier switches stay on, but the master switch shows off until you turn it on again, because Reduce blur starts off.
- **Animations cost less.** The spinning button border, the card hover glow, the page fade-in and the progress bars now run without redrawing the page on every frame. They look the same.
- **The sidebar highlight slides faster,** in 220 ms instead of 300 ms.
- **Backdrops do less work per frame,** and the Nebula backdrop stops redrawing when its swirl speed is 0.
- **Less work while you are not looking.** The calendar's "now" line and the Home sky stop updating the whole page every minute, and the "now" line pauses while the window is hidden.
- **Lower memory use.** The text-recognition engine in The Observatory is released two minutes after its last use, and large blurred backdrop layers are freed while they hold still.
- **Smoother typing and dragging** in The Archive search, The Nebula while a reply streams, the Observatory reader, the task board, the month calendar, the charts and the Courier dashboard.

### Fixed

- **One notification instead of dozens.** When more than three alerts arrive together, such as many job follow-ups, you get one notification ending in "+N more".
- **One message for failed offline changes.** Changes that could not sync after being offline are reported in a single message with a count.

## [v0.19.13] - 2026-11-25 - The Claude API key you save in Settings keeps working after a restart.

### Fixed

- **Your saved Claude API key survives a restart.** If Windows also had an `ANTHROPIC_API_KEY` environment variable, the desktop app used that one after a restart, and an old key there caused "invalid x-api-key" errors. Keys saved in Settings now take priority over environment variables.

## [v0.19.12] - 2026-11-23 - Ledger journal notes and trade edits save again in the desktop app.

### Fixed

- **Ledger journal notes save again.** In the desktop app, saving a position's journal failed with "Failed to fetch". Editing a trade failed the same way. Both work now.

## [v0.19.11] - 2026-11-22 - The Today card becomes a journal, and Google Calendar and the Courier stop signing you out.

### Added

- **Habit notes.** The Orbit's Today card has a small note box for each of today's habits, saved to the daily note as `**Habit note — <habit>:**` lines.
- **Trading notes.** With The Ledger installed, the Today card has a free-form **Trading notes** box, saved at the end of the Today block in the daily note.
- **Your own moods and tags.** The gear on the Today card opens **Moods and tags**: rename the five moods (lowest to highest) and add or remove the tags offered. Eight more default tags: rested, overwhelmed, focused, motivated, grateful, hopeful, irritable and lonely.
- **Nothing you type is lost.** Unsaved Today entries are kept on this device and come back after closing the app or restarting.
- **Auto-save daily note.** **Settings → The Orbit → Auto-save daily note** writes a day's unsaved Today entry to its note at midnight, or the next time the app opens.
- **Reconnect an email account.** The Courier has a **Reconnect** button for each account, and beside any account it could not read.

### Fixed

- **Disconnecting one Google feature no longer signs out the other.** The Horizon and the Courier share one Google sign-in, and disconnecting either revoked Google's access for both. Disconnect now only forgets the account on this device; remove the app's access at myaccount.google.com if you want it gone entirely.
- **The Horizon no longer looks signed out after a network hiccup.** Being offline after sleep or a Google outage showed the connect screen. Only a revoked or expired sign-in does now.

## [v0.19.10] - 2026-11-21 - The reader's AI writes its answer as it goes, shows its thinking, and keeps a chat per capture.

### Added

- **Answers appear as they are written.** The reader's **AI** panel streams the reply word by word instead of waiting for the whole answer.
- **See the AI's thinking.** While the AI reasons, a **Thinking…** section shows its steps live. It folds away once the answer starts; click it to open it again. Claude shows a summary of its reasoning; NVIDIA NIM and OmniRoute models show theirs when they send it.
- **A chat for each capture.** Every box you drag opens a new chat. Earlier chats stay as thumbnails above the panel; click one to switch back. A reply keeps writing while you look at another chat. The **✕** on a capture closes that chat.

### Fixed

- **Answers no longer stop mid-sentence.** Claude's thinking used up the AI panel's small length limit, so replies were cut off. The limit is much higher now, and if a reply still hits it the panel says so.

## [v0.19.9] - 2026-11-21 - Remove a captured region, trackpad pinch zoom that works, and a capture box you can see on white pages.

### Added

- **Remove a captured region.** The capture in the reader's **AI** panel has an **✕** button. Click it to drop an accidental capture and its conversation.

### Fixed

- **Pinch to zoom on a trackpad.** A pinch zoomed about a tenth as much as it should, so it seemed to do nothing. It now follows your fingers; a Ctrl + scroll notch still zooms about 10%.
- **The box you drag is visible on white pages.** It was drawn in the theme's accent colour, which is white in dark themes. It is now a blue outline.
- **The AI panel's question box is no longer cut off.** Its focus outline was clipped on the left and bottom.

## [v0.19.8] - 2026-11-21 - Box a region of a PDF to ask the AI about it, and a smooth zoom that stays where you are.

### Added

- **Ask the AI about a region of the page.** In the Observatory reader, left-click and drag a box over a page. The box is captured and shown in a new **AI** panel beside the pages, where you ask about that question or topic and follow up. It uses the Observatory's AI provider and model.
- **Ask as soon as you box a region.** **Settings → The Observatory → Ask the AI as soon as I box a region** sends the capture at once. While off (the default), the panel waits for your question.
- **Zoom buttons and keys.** **Zoom out** and **Zoom in** buttons sit beside **Full screen**, and **−** and **=** do the same. Both keys can be rebound in **Settings → Keyboard shortcuts**. Ctrl + scroll and pinch still zoom.

### Changed

- **AI and Questions panels share the side of the reader.** The AI panel sits on top and **Questions** below it, smaller. Click either heading to collapse or expand it; the panels slide open and closed.
- **Zoom is smooth.** The pages ease to the new size instead of jumping in 10% steps, and a pinch zooms continuously.

### Fixed

- **Zoom no longer moves you to another part of a long PDF.** The point under the cursor (or the middle of the view, for the buttons and keys) stays in place.
- **Zoom lag.** Crossing 150% redrew every page you had scrolled past. Only the pages near the view are redrawn now, once the zoom settles.

## [v0.19.7] - 2026-11-19 - PDF zoom and more shortcuts in The Observatory, and saves that no longer fail with "changed on disk".

### Added

- **Zoom in the PDF reader.** Hold Ctrl and scroll over the pages of a course resource to zoom from 50% to 300%. The zoom level shows beside the title; click it to go back to 100%.
- **More Observatory shortcuts.** **Backspace** goes back (from a course, the reader, Review or the inbox), **V** cycles Overview, Topics, Resources and Grades, **E** edits the course, **A** archives or unarchives it, **Delete** opens the delete confirmation, **P** processes or reprocesses all PDFs, and **F** enters or leaves full screen in the reader. All can be rebound in **Settings → Keyboard shortcuts**.

### Changed

- **Full screen is an icon button.** The reader's **Full screen** button shows only its icon, with the themed hover tip the other Observatory buttons use.
- **"Start focus on …?" stays for 30 seconds** instead of 4, so it is not gone before you see it.

### Fixed

- **"… changed on disk. Try again."** (desktop) Accepting questions, **Confirm and accept**, and processing or reprocessing PDFs failed every time for some notes, because the note's modified time lost a fraction of a microsecond on its way back to the app. Saves now allow for that; a real edit made elsewhere is still detected.
- **Auto start focus after a finished Pomodoro.** With a break waiting, the Observatory started the break instead of focus. It now skips the break and starts focus.
- **Auto stop while reading.** Scrolling and moving the mouse count as study activity, so focus is no longer paused as idle while you read a PDF.

## [v0.19.6] - 2026-11-19 - A Codex CLI tab in The Nebula, and a default scheme that reaches The Nebula and Orbit's remove-habit dialog.

### Added

- **Codex CLI in The Nebula** (desktop). A **Codex CLI** tab sits beside **Chat** and **Claude CLI**. Pick a folder and Codex starts there in a real terminal. It keeps its own folder and session, separate from Claude CLI. The `codex` command must be installed.

### Fixed

- **The Nebula in the default scheme.** Borders, icons, the active chat, the model badge and the send button are black and white instead of the Nebula's purple.
- **Removing a habit in the default scheme.** The Orbit's **Remove** confirmation and its button are black and white instead of navy and orange.

## [v0.19.5] - 2026-11-19 - Full-screen reading for imported PDFs in The Observatory.

### Added

- **Full screen for imported PDFs.** The reader for a course resource in The Observatory has a **Full screen** button that fills the window with the PDF and its questions. **Exit full screen** or Esc goes back, and you stay on the page you were reading. ([#152](https://github.com/joezhuo2/crystal-os/issues/152))

## [v0.19.4] - 2026-11-19 - A switch for job follow-up reminders, and a tray update check that stays in the tray.

### Added

- **Job follow-up reminders switch.** **Settings → Notifications → Job follow-up reminders** turns off the "No reply in 7 days since…" notifications The Courier shows for job applications and interviews. The **Follow up** tag in The Courier stays.

### Fixed

- **Check for updates in the tray** (desktop) no longer opens the Crystal OS window. It only refreshes the **Up to date** / **Install update** row above it.

## [v0.19.3] - 2026-11-18 - A search bar that reaches every part of the app, Portal links that open in your browser, and updates from the tray.

### Added

- **More in the search bar.** It now finds every tab by name, each Portal app and Arcade game, Nebula projects, Ledger positions, running Terminal shells (desktop) and in-app keyboard shortcuts. Picking an app, game or shell opens that one; picking a shortcut opens its Settings section.
- **The Arcade on Home.** A Home card shows how many games you have played today and your best streak, with a button for each game.
- **Install from the tray.** When an update is found, the tray row reads **Install update** and clicking it installs it. ([#150](https://github.com/joezhuo2/crystal-os/issues/150))

### Changed

- **Search results open the item.** Picking a task or a transaction opens its form instead of only switching tabs.
- **Calendar search looks further.** Events are searched a year back and a year ahead, up from 30 and 90 days.
- The **Search tasks & transactions** row, which did nothing, is gone from the empty search bar.

### Fixed

- **Links in Portal apps.** A clicked link now opens in your default browser. Links that go through the site's own redirect, as in Gmail, YouTube, LinkedIn and Instagram, used to open in a window inside the app. A site's own sized pop-up, such as a sign-in window, still stays in the app.
- **Dropping files on Portal apps.** Files dragged onto a Portal page, such as a Discord chat, now reach the page. ([#149](https://github.com/joezhuo2/crystal-os/issues/149))

## [v0.19.2] - 2026-11-18 - GitHub review requests and assigned issues in the search bar, updates that install on the first try, and smoother tab changes.

### Added

- **GitHub in the search bar (desktop).** **My review requests** and **My assigned issues** list your open pull requests and issues. Pick one to create a task that carries its link, start a Pomodoro on that task, open the Nebula project whose folder is named after the repository, or open it on GitHub. It reads through the GitHub CLI (`gh`) you are already signed in to, so the app stores no token; `gh` must be installed.
- **Numbers that count.** Totals and counts that change while you look at them now count up or down to the new value: Home, The Vault, The Ledger, The Courier, The Orbit, The Observatory, the capacity bar, The Arcade streak and the Nebula token counter. Off with **Reduce transitions** or the system reduced-motion setting.

### Changed

- **Deep Sky actions are icons.** Suggest from my projects, Random ideas, Review and Add topic are icon buttons with a themed tooltip. A suggestion button pulses while it works and shows a tick when it is done.
- **Arcade actions are icons.** Log clipboard and Remove are icon buttons with themed tooltips. Log clipboard ticks when the result is saved; Remove turns red and asks for a second click.

### Fixed

- **Restart to update.** The installer could stop at "Failed to kill Crystal OS" and stay open, because it started while the app was still closing and never ended the local API process. It now ends both first and waits for them to go. This takes effect from the update after this one, since the fix ships inside the new installer.
- **Sidebar highlight.** The highlight stuttered when changing tabs because it was animated by script while the next page was being built. It now slides on the graphics thread and stays smooth.
- **Slow page opens.** Home, The Engine, The Vault, The Ledger and The Courier ran a second, scripted fade over the whole page as they opened. That fade is gone (the shared page fade stays), and The Courier skips drawing rows that are scrolled out of view.

## [v0.19.1] - 2026-11-18 - The Arcade for daily games, every Google calendar in The Horizon, and PowerPoint and HTML files in The Observatory.

### Added

- **The Arcade.** A new tab for daily games such as Wordle, Connections, Contexto and Krillion, each as its own page inside Crystal OS (desktop; the web build opens them in new tabs). **Add a game** takes any https address. Clicking a game's **Share** button saves that day's result by itself, and **Log clipboard** saves a result you copied. Each game shows its streak, today's and yesterday's score, the 7-day average next to the week before, and the last 7 days. Removing a game also removes its sign-in and its scores. Install or uninstall it under **Settings → Packages**.
- **All calendars in The Horizon.** The calendar picker has an **All calendars** entry, now the default, that shows every calendar together, each event in its calendar's colour. Home, the Now card, reminders, the capacity bar and search follow the same choice. Edits and deletes go to the calendar the event belongs to; new events made in this view go to your primary calendar.
- **More than one Google account.** The person-plus button next to the account name signs in another Google account, and its calendars join the list. Each account can be disconnected by itself. The extra sign-ins are kept in `.env.local` as `GOOGLE_REFRESH_TOKENS_EXTRA`.
- **PowerPoint and HTML files in The Observatory.** Drop a `.pptx`, `.ppt`, `.html` or `.htm` file and it is saved as a PDF, then sorted, read and processed like any other PDF. Slides need PowerPoint or LibreOffice installed; web pages use Microsoft Edge or Google Chrome. The original file is not kept.

### Fixed

- A list that had reached its end kept the mouse wheel to itself, so the rest of the page below could not be scrolled to. The wheel now carries on to the page.

## [v0.19.0] - 2026-11-18 - The Vault gains budgets, recurring items, accounts, bank CSV import and purchases from your mail.

### Added

- **Purchases from your mail.** Order emails in The Courier that state a total are logged in The Vault as expenses by themselves, once per order, with a mail icon on the row. Investment emails (Wealthsimple and other brokers, order fills, dividends) are left to The Ledger. Delete one and it is not added again. Adding transactions by hand works as before.
- **Bills from your mail.** Bill emails with a due date are listed under **Upcoming** in The Vault. **Log** records the bill as paid today, **Dismiss** hides it. A reminder shows the day before and on the day it is due (Settings → Notifications → Bill reminders).
- **Recurring transactions.** Rent, salary and subscriptions: set an amount, a date and how often (weekly, every 2 weeks, monthly, yearly) under **Recurring**, and each one is logged on its date, including any missed while the app was closed. **Upcoming** lists the next dates and what they add up to per month.
- **Budgets.** Give a category a monthly budget in **Categories**. The Vault shows a bar per budget, a notification is sent at 80% and again when it is used up (Settings → Notifications → Budget alerts), and the monthly review in The Orbit lists each budget.
- **Category rules.** Under **Rules**, a keyword such as `uber` files matching transactions under a category. With no matching rule, a transaction takes the category last used for the same description. This applies to the `log` command, CSV imports, purchases from mail and the transaction form.
- **Bank CSV import.** **Import CSV** reads a bank or card export with a date, a description and an amount (or debit and credit) column, shows what is new, and leaves out rows already logged. **Flip signs** is for card statements that list purchases as positive.
- **Accounts, transfers and net worth.** Add accounts with an opening balance and pick an account on a transaction. A **Transfer** moves money between two accounts and counts as neither income nor spending. The Vault shows each balance, your net worth and its last 12 months.
- **Savings goals.** A goal has a target and an optional deadline, and follows an account's balance or an amount you type in. It shows how much to put aside per month to stay on track.
- **Receipts.** Attach an image or PDF to a transaction from its form; it is saved under `Receipts/attachments` in your vault and opens from the paperclip on the row (desktop app).
- **Period, search and filter in The Vault.** One control switches the charts, totals and list between this month, the last 3 months, year to date and all time. The list can be searched and filtered by category, and the page now shows income, spending, net and savings rate for the period.

### Changed

- Financial categories can be renamed and recoloured in place.
- Deleting a transaction shows **Undo** for 5 seconds, as deleting a task does.
- The transaction form no longer accepts a zero or negative amount.

### Fixed

- **Spending with no category showed as "null".** After a category was deleted, its transactions appeared in the Spending Breakdown under the name `null`. They are now grouped as **Uncategorised**.
- **The `log` command filed every expense under the first category in the alphabet.** It now uses your rules and past transactions, and leaves the transaction uncategorised when neither matches.
- **The Vault slowed down with a long history.** The list drew and animated every transaction ever logged. It now draws 100 at a time with **Show more**.

## [v0.18.1] - 2026-11-16 - Flattened equations in extracted questions are caught and rewritten.

### Fixed

- **Garbled math in extracted questions.** A question whose equation lost its integral sign, fraction or "not equal" sign when read from a PDF is now marked unclear, so the AI re-read rewrites it with proper LaTeX math. Reprocess the resource, or re-read the question in its pool, to fix questions extracted earlier.

## [v0.18.0] - 2026-11-16 - The last 13 starred ideas: job pipeline, package tracking, search by meaning and more.

### Added

- **Job application pipeline.** The Courier's Job applications card has four tabs, Applied, Interview, Offer and Rejected, each with a count. A company sits under its newest known stage. An application or interview with no email for a week shows **Follow up** and sends one reminder.
- **Package tracking.** Order emails are read for their status (ordered, shipped, out for delivery, delivered) and arrival day, shown on the Orders card. Each expected delivery is an all-day entry in The Horizon; click it to open the email.
- **Severe weather alerts.** A notification when Environment Canada has a warning, watch or advisory in effect for your Atmosphere location, once a day per alert. Turn it off under Settings → Notifications.
- **Precipitation chart.** The Atmosphere shows the chance of precipitation for each of the next 12 hours as bars.
- **Pinned and recent notes.** **Pin** a note from its header; pinned notes and the last five you opened sit above the tags in The Archive.
- **PDF embeds and attachments in notes.** `![[file.pdf]]` shows the PDF's first ten pages in the note. While editing, paste an image or drop a PDF or image on the editor: it is saved in an `attachments` folder beside the note and embedded where the cursor is (desktop app).
- **Search by meaning.** The sparkle button in The Archive's search box ranks notes by what they are about, not only by matching words. It uses a small model that runs on your device; the model (about 23 MB) is downloaded from Hugging Face the first time, and no note text leaves your machine.
- **Per-project defaults in The Nebula.** A new chat starts with the model tier, effort and mode last used in that project.
- **Usage by day and by project in The Nebula.** The token panel lists the last seven days and every project with tokens and an estimated cost at Anthropic's API list prices (other models show n/a).
- **Keyboard shortcuts in the Changes pane.** With the pane focused: **J**/**K** or the arrow keys move between files, **A** accepts the file, **R** twice reverts it.
- **Focus sounds.** Pick brown, pink or white noise or rain under the Pomodoro timer and it plays while a focus phase runs. Add your own loops under Settings → The Engine.
- **Background updates.** A new version is downloaded quietly after launch; the toast then offers **Restart to update**. If the download fails it offers **Update now** as before.
- **Choice of shell.** A menu beside the Terminal's **+** picks the shell for new terminals: PowerShell, Command Prompt, Git Bash or WSL. Restarting a terminal keeps its shell.

### Fixed

- An Observatory action button no longer starts its "done" timer after the button has gone.

## [v0.17.0] - 2026-11-16 - Your data moves to your device, plus 25 new features.

### Changed

- **Your data now lives on your device.** Tasks, transactions, categories, habits and review history are stored as JSON files in the app's data folder instead of Supabase. There is no account and no sign-in screen.
- On the first launch after updating, Crystal OS copies your data from Supabase once: silently if you were still signed in, otherwise after you enter your Supabase email and password. Nothing is deleted from Supabase. You can also start fresh.
- The local API checks a token made fresh on each launch instead of a Supabase session.

### Removed

- The Supabase client, the sign-in screen, the Supabase keys in **Local API keys**, and `npm run verify:rls`.

### Added

- **ACB report.** The Ledger's **ACB** section works out the adjusted cost base of each security in your non-registered accounts, in Canadian dollars, for a tax year: every sale with its proceeds, ACB and gain or loss, what you still held at year end, and **Export CSV**. US dollar trades use the average rate of your conversions; superficial losses, short sales and written options are not handled, so check it before you file.
- **Contribution room tracker.** The Ledger's **Room** section keeps your TFSA, RRSP and FHSA room for the year: enter each account's room from CRA, log contributions and withdrawals, and see what is left or how far over you are. It is kept on your device with the rest of your data.
- **Dividend tracking in The Ledger.** Sync now also reads Wealthsimple dividend emails, and an activity CSV's dividend rows are imported with its trades. A **Dividends** section lists each payment, with totals for the year, all time and per ticker.
- **Review insights.** Reviews gain an **Insights** card with findings in plain words when the period has enough to go on: the habit whose days carry the most or least focus, your deepest focus weekday, the weekday you finish the most tasks, and the category furthest off its estimates. They are in the exported review too.
- **Mood tags, a mood note and a mood heatmap.** The Today card takes tags (tired, calm, social and so on) and a one-line note with the mood, saved in the daily note. The Mood card in weekly and monthly reviews shows a calendar lit by each day's mood, with the tags and note on hover, and the most used tags.
- **Quantified habits.** Give a habit a daily amount and a unit (8 glasses, 30 min) in **Manage habits**. Its chip on the Today card shows the amount so far with **-** and **+** next to it and fills as you go; the day counts as done once the amount is reached, and a partial day does not.
- **Habit schedules.** In **Manage habits**, a habit can be for every day, for chosen weekdays, or for a number of times a week. Days off do not break the streak, are left out of the day counts and review rates, and get no reminder.
- **Multi-day and all-day drag.** In the week and day views, drag an all-day event along the all-day strip to another day, and drag a timed event that runs past midnight from its first day to another day or time. Both keep their length and offer **Undo**.
- **Resize events by dragging.** In the week and day views, drag the top or bottom edge of a timed single-day event to change when it starts or ends, snapped to 10 minutes, with the same dashed outline and **Undo** toast as a move.
- **Duplicate an event.** **Duplicate** in the event form turns it into a copy: change the day or time, then **Add Copy**. The original is left as it was; a copy of one occurrence of a series is a single event.
- **Keyboard navigation in The Horizon.** **T** goes to today in the month, week and day views, the left and right arrows page, and **1** to **4** pick the month, week, day and agenda views. All can be rebound in Settings.
- **Free/busy finder.** The palette's free-slot search also takes `free:1h<7d` (a free hour in the next 7 days), `free:30m` and `find 2h free this week`, next to `next 2h`.
- **Schedule today (off by default).** Turn it on in Settings → The Engine to get a **Schedule today** button on the Fits today? bar. It blocks time in your Google calendar for today's estimated tasks, most pressing first, in the free slots of your work day. Tasks already blocked today are skipped.
- **Recurring-task history.** A repeating task's details show its streak, how many times it has been done and its last five completion dates.
- **Today, Upcoming and Someday views in The Engine**, next to List and Board. Today has a seven-day strip with a task count per day; pick a day to see its tasks. Upcoming groups the next two weeks by day. Someday lists the tasks parked there. **V** now steps through all five views.
- **Inline quick edit in The Engine.** Click the date, priority or estimate on a task card to change it there, without opening the form. Picking a new day keeps the task's length and offers Undo.
- **Bulk edit in The Engine.** Ctrl-click task cards to select them, or Shift-click to select a range, then complete, snooze, re-categorise, re-prioritise or delete them together from the bar that appears. Each action has one Undo. Escape clears the selection.
- **Email to task.** **Make task** on an email in The Courier adds a task named after its subject, due on the bill's due date (or today), with the sender and a link to the email in its notes.
- **Smart "Now" card.** One line at the top of Home picks what matters most right now: an event starting within the hour (with "Leave now" when it has a place and starts within 30 minutes), an overdue task, Observatory cards to review, habits left after 6 PM, or a task due today. Click it to go there.
- **More on the Home widgets.** The clock shows today's habits (done out of active), a daily journal prompt and, if you pick one under Settings → The Orbit, the time in a second time zone. The Ledger widget draws the month's profit and loss as a sparkline. The Courier widget counts the emails that arrived since you last opened The Courier.
- **Search filters.** In the search bar, `type:task`, `type:event`, `type:note`, `type:mail`, `type:transaction` or `type:chat` limits the results to one kind; `due:today`, `due:tomorrow`, `due:overdue`, `due:<7d` or `due:<2w` keeps tasks and events due by then; `#school` keeps a task or transaction category, or a note tag. Task search now reads notes and checklists too.
- **Universal linking.** Link a transaction, a trade order, an email or a calendar event to a vault note with the link button on its row (or in the event form). The note's **Connections** section lists its linked tasks and items; click one to open it.
- **Privacy mode quick toggle.** **Ctrl+Shift+H** (change it under Settings → Keyboard) turns privacy mode on or off; hold it to peek and it blurs again when you let go. The tray menu has **Toggle privacy mode** too.
- **Command palette actions.** Type `complete <task>`, `snooze <task> to friday`, `focus on <task>`, `add <task>` or `log 25 for Lunch` and press Enter to run it. **Toggle privacy mode**, **Toggle Do Not Disturb** and **Switch theme** are in the palette too.
- **Palette fuzzy matching.** Tasks, transactions, settings and commands still match with a typo or with the words in another order. The last five `add` and `log` commands are listed under **Recent commands** to run again.
- A **Stop WSL** button in the Terminal header runs `wsl --shutdown` in the active terminal.
- `CONTRIBUTING.md`, `SECURITY.md` and `CODE_OF_CONDUCT.md`.

## [v0.16.1] - 2026-11-15 - Release build fix.

### Fixed

- The release build no longer fails on a test that removed its temporary folder while a settings save was still writing. No app changes from v0.16.0.

## [v0.16.0] - 2026-11-15 - The Observatory.

### Added

- **The Observatory**, a study section whose courses are Obsidian vault markdown: one folder per course with a `_course.md`, topic notes and a `progress.md`.
- New, Edit, Archive and rename for courses, and starter courses to begin with.
- Import a University of Waterloo course outline: learning outcomes, the weekly plan as topics, and assessments with exam weights.
- Its own indigo backdrop, a Settings section for the vault folder, and the **N** shortcut for a new course.
- Desktop vault commands for PDFs: sandboxed read and write limited to `.pdf` files inside the vault, and moving notes, PDFs and folders.
- Observatory review (Phase 2): question callouts in topic notes (multiple choice, worked problem, predict the output, spot the bug, flashcard), FSRS spaced repetition, a priority-ordered queue of short observations, streak and daily goal. **R** starts a review, **Space** reveals and **1** to **4** grade.
- A Grades tab per course: current grade, projected final, what you need on the remaining work, and the 4.0 scale.
- Math in markdown renders with KaTeX, in the Observatory and the Archive.
- Observatory resources (Phase 3): drop PDFs anywhere in the Observatory, or on the drop box at the top of the home page, to file them under the right course and type automatically, with a popup when unsure, an `_inbox` for unsorted files, and Undo or Change toasts.
- A "Processing" popup while each dropped PDF is filed. PDFs whose name is already filed, or repeated in the same drop, are skipped.
- Processing pulls questions out of textbooks, question sheets and slide decks into a pool per PDF, reads scanned pages with on-device OCR, and marks low-confidence items Unclear. A Resources tab and a textbook reader per course.
- **Process all** on the Observatory home and in each Resources tab processes every unprocessed PDF and adds the clear questions that match a topic straight to Review.
- PDF course outlines import locally, with Unclear fields flagged.
- Observatory integrations (Phase 4): link tasks and calendar events to a topic, link a calendar event to an exam (it sets the date), and create a "Review: topic" task sized to the cards due. Cards come due sooner as an exam nears, and review intervals stop at the exam date.
- Focus auto start and stop: opening a topic or PDF, or answering the first card, can start the Pomodoro on that topic (asks first by default). It pauses when you leave or go idle, never touching a Pomodoro you started yourself, and study minutes are logged per topic.
- An Observatory Home widget with cards due, the next topic, the daily goal, streak and next exam, plus a daily review reminder notification (off by default, 7:00 PM).
- Search bar commands: `115 final`, `115`, `115 need 80`, `grades`, `exams`, `review`, topic names, `process all` and `inbox`.
- Delete a resource (Undo restores it). Observatory buttons are icon-only with themed tooltips and animate while their task runs. Notifications show a close button on hover.
- Link a topic from a task or calendar event; a star chip on the task or event opens the topic. Topics appear in the Pomodoro "Focusing on" picker.
- Drop PDFs on the Observatory Home widget, and review cards inside the widget.
- **Settings → AI**: one place for the master Claude key and model, NVIDIA NIM key, base URL and model, and OmniRoute key, endpoint and model. Each area that uses AI picks a provider (None, Claude, NVIDIA NIM or OmniRoute) and a model; blank uses the master. The Nebula falls back to these keys when its own are blank.
- Observatory AI features (Phase 5, provider None by default, nothing is sent until you pick one): AI PDF sorting, re-reading unclear and handwritten pages, slide summaries with suggested course changes, drafting topics, summaries and questions, reading non-UW outlines, **Find questions with AI** per file, per course or for all courses, **Check my work** and **Generate solution** in Review, and **Review my work** on a topic. AI-written content is marked unverified.
- Every AI result is also saved to the vault under `<course>/_ai/` with its provider, model and status.
- Questions whose math came out garbled from a PDF are marked Unclear, and accepting one saves the cropped question image into the card.
- **Deep Sky**, a second Observatory tab for casual learning: add topics, or accept AI suggestions from chosen vault folders and random ideas, reviewed with the same FSRS cards; move a topic into a course.
- Orbit study stats: reviews per day, streak, daily goal rate, cards mastered and study minutes per course, plus a Study section in Orbit reviews.

### Changed

- The shared ColorPicker moved to `src/components/ui/color-picker.tsx`.
- The Courier's AI settings are now a provider, a model and an optional key override; its Claude key became the master Claude key. With no model set it uses the master model (Sonnet by default) instead of Haiku.
- Number fields across the app use the themed number input.
- README screenshots and the tour show every feature with the Default theme and Flux Lines.

### Fixed

- A visible pause after filing, moving or deleting a file in the Observatory: progress and topic notes are no longer re-parsed on every render.

## [v0.15.1] - 2026-11-15 - Lighter backdrops.

### Changed

- The Flux Lines background now draws at 30 fps instead of your monitor's refresh rate (up to 144 fps), like the other backdrops.
- The star, rain and snow, and Terminal static backdrops render at no more than 1.5x resolution on high-DPI screens, using far fewer pixels per frame.
- Only the backdrop of the open tab stays loaded, which frees canvas and WebGL memory. Returning to a tab redraws its backdrop.

## [v0.15.0] - 2026-11-15 - The Ledger.

### Added

- **The Ledger**, a trade journal built from your Wealthsimple order emails. Opening The Ledger or The Courier reads new fill, partial-fill, cancel, expiry and rejection emails (and CAD/USD conversions) from your connected Gmail and rebuilds your stock and option trades with average-cost profit and loss in $ and %.
- Stats for realized P/L, win rate, profit factor, average win and loss, best and worst trade and average hold, plus a cumulative P/L chart, P/L by ticker and a daily P/L calendar, with **Closed**, **Open**, **Orders**, **Tags** and **FX** lists below.
- An **All / USD / CAD** switch: All shows everything in US$, converting CAD at the average rate of your conversion emails. Filters for account, stocks or options, period and tag.
- A journal on every trade: a plan (thesis, target, stop), a review (reflection, followed my rules, grade A–F) and tags, also available when you add a trade by hand. The Tags list shows which habits make or lose money.
- Add, edit, hide or import trades from a Wealthsimple CSV. A sale with no matching buy in your email history is flagged with **Add the missing buy**; options left open past expiry close as expired at 0; possible superficial losses and the estimated 1.5% FX fee are marked as estimates.
- **The Ledger home card** with this month's realized P/L, win rate, open positions and your last trade.

### Changed

- The Vault's cumulative chart hover now glides between points, with a pulsing dot and a sliding tooltip.
- README screenshots and the tour GIF are recaptured from sample data, and can be regenerated with `SCREENSHOTS=1 npx playwright test e2e/screenshots.spec.ts`.

### Fixed

- Emails whose plain-text part is empty now fall back to their HTML body in The Courier.

## [v0.14.10] - 2026-11-14 - Gliding tabs.

### Changed

- The glass tabs from v0.14.9 are gone. The Orbit review length, Nebula **Chat / Claude CLI**, Engine **List / Board** and Horizon **Month / Week / Day / Agenda** switches look as they did before, and the active pill now glides to the tab you pick.
- The Nebula **Chat / Claude CLI** and **Low / Medium / High** model switches use a neutral white pill and no longer follow the Nebula colour theme.

## [v0.14.9] - 2026-11-14 - Glass tabs, smooth scroll, tray update status.

### Added

- **Smooth scroll**: the mouse wheel now glides with inertia in every scrollable area. The Terminal and Portal apps keep their own scrolling, and it is off when your system asks for reduced motion.
- **Update status in the tray** (desktop): right-click the tray icon to see **Up to date (vX.Y.Z)** or **Update found (vX.Y.Z)**, with **Check for updates** underneath. Checking shows Crystal OS and offers the update there.

### Changed

- **Glass tabs**: the Orbit review length, Nebula **Chat / Claude CLI**, Engine **List / Board** and Horizon **Month / Week / Day / Agenda** switches are now liquid glass tabs with a sliding thumb and arrow-key navigation. The Nebula switch no longer follows the Nebula colour theme.

## [v0.14.8] - 2026-11-14 - Command box, Claude CLI view, one search shortcut.

### Added

- **Command box** (desktop): `Alt+Shift+C` opens a one-line box over any app without showing Crystal OS. `task buy milk` adds a task for today, `focus 25` starts the focus timer, and anything else is saved to `Inbox.md` in your vault. Change the combo under **Settings → Keyboard shortcuts → Command box**.
- **Claude CLI** view in The Nebula (desktop): a **Chat / Claude CLI** switch beside the title. Claude CLI has **Pick folder** and a button for each Nebula project, and starts `claude` in that folder in a real terminal. The session keeps running while you visit other pages, also shows as a tab on the Terminal page, and counts toward its limit of five. **Refresh** starts a new one in the same folder.

### Changed

- Desktop has one search bar shortcut instead of two: **Settings → Keyboard shortcuts → Open search bar** (Alt+Shift+Space by default). From another app it shows Crystal OS and opens the bar; while Crystal OS is focused it opens or closes the bar. The separate in-app Ctrl+K shortcut is gone on desktop and stays on the web.

## [v0.14.7] - 2026-11-13 - Ask my data.

### Added

- **Ask my data** in The Nebula: the database button beside the composer attaches a read-only snapshot to each question, so a chat can answer things like "when am I free Thursday?" or "what did I spend on food this month?". The snapshot holds your open tasks, the next 14 days of your Horizon calendar, the last 60 days of transactions and up to five vault notes matching the question. It is off by default, is sent to the model of the chat's tier only while the button is on, and cannot add or change anything.

## [v0.14.6] - 2026-11-13 - Onboarding checklist.

### Added

- **Finish setting up** card on Home (desktop): lists what is not set up yet (local API keys, Obsidian vault folder, Google Calendar, NIM key, launch at login) with a button for each. It goes away once everything is done, or with the X.
- **Local API keys** screen (from the card, or **Settings → Startup → Local API keys**): enter the Supabase URL and anon key and the Google client ID and secret in the app instead of editing `.env.local` by hand. It adds the Google redirect URI when there is none, keeps every other line of the file, never shows a saved value, and says which keys are still missing.

## [v0.14.5] - 2026-11-13 - Rebindable search shortcut.

### Added

- The shortcut that opens the search bar can be changed: **Settings → In-app shortcuts → General → Open search bar** (Ctrl+K by default, Cmd+K on macOS). A combo with Ctrl or Alt works everywhere, including while you type; a single key is ignored while you type or a dialog is open.

## [v0.14.4] - 2026-11-13 - Mail and events in search.

### Added

- The search bar (Ctrl+K) now finds mail from The Courier (by subject, sender, company or preview; picking one opens the email) and events from The Horizon (by title, location or description, from 30 days back to 90 days ahead; picking one opens it in The Horizon).

### Changed

- With nothing typed, the search bar opens on a line saying what you can search for, then **Recent**, then **Vault** (Quick Add), instead of leading with Vault.

## [v0.14.3] - 2026-11-13 - Missing mail in The Courier.

### Fixed

- The Courier no longer stops at the 150 newest Gmail messages. It now reads every message in the fetch window, so busy inboxes show older bills, applications, orders and alerts too. The next refresh downloads the mail that was missed, which can take a little longer once.
- Job applications sent through job boards such as LinkedIn or Indeed each get their own row. Before, they were merged into a single row per job board, hiding all but the newest.

## [v0.14.2] - 2026-11-13 - Desktop mail sign-in.

### Fixed

- Connecting Gmail in The Courier from the desktop app no longer ends on a "localhost refused to connect" page. The app now sends Google back to its own address, `http://127.0.0.1:8787/api/mail/auth/callback`, unless `MAIL_REDIRECT_URI` says otherwise; add that address as an authorized redirect URI on your Google OAuth client. The Horizon's Google Calendar sign-in gets the same default.

## [v0.14.1] - 2026-11-13 - Default theme and mail cache.

### Added

- **Default theme**: every page shares one black and white look with an animated Flux Lines background, glass cards that glow under the cursor, and an animated border on filled and outline buttons. The previous look is kept as the **Orbit** theme. Switch between them, or turn the Flux Lines off, in **Settings → Theme**. Existing installs start on Default.
- Rows in The Courier expand when clicked, with an animation, to show the sender address, when the email arrived, a preview and a link to open it. Orders also show what could be read from the email: status, order number, total, arrival date, carrier, tracking number and items.
- The Courier keeps downloaded mail on this computer. A refresh only downloads mail that arrived since the last one, and mail stays on the dashboard for 90 days. Both the fetch window (30 days by default) and how long mail is kept are set in **Settings → The Courier**.

### Changed

- The Courier reads the body of each Gmail message, not only the preview, to find order details. Message text is stored only on this computer and is not sent to Anthropic.

### Fixed

- Refreshing The Courier no longer fails with a Gmail quota error on a large mailbox: messages are fetched more slowly, and a partly failed fetch keeps what arrived.

## [v0.14.0] - 2026-11-13 - The Courier.

### Added

- **The Courier**, a new section that reads your Gmail accounts and picks out what matters: bills and payments (with amount and due date when stated), job applications grouped by company with their latest status, orders and deliveries, and security alerts. It only reads mail, and each row opens the email in Gmail. Connect one or more accounts on the page itself.
- The Courier sorts mail with keyword rules on your computer. With a Claude API key set in **Settings → The Courier**, the sender, subject and preview of emails the rules are unsure about are sent to Anthropic to sort them; the model is configurable and defaults to Haiku.
- A Courier widget on Home with the next bills due and the latest job application updates.

## [v0.13.2] - 2026-11-10 - Button feedback and tab snappiness.

### Added

- Buttons squish slightly when pressed, and their icon plays a short animation matching its meaning (bell rings, trash shakes, save bounces, refresh spins). Off under reduced motion and performance mode.

### Fixed

- Switching tabs no longer re-renders the open page before the sidebar highlight moves, so tab changes feel snappier. (#119)

## [v0.13.1] - 2026-11-09 - Portal icons and fixes.

### Changed

- The Portal shows each app's own icon, the one the site declares (largest `<link rel="icon">` or apple-touch-icon), read after each page load and saved with the app so it shows on the next launch. It falls back to the site's favicon.ico, then to the coloured letter. Only https icon URLs are kept. (#104)

### Fixed

- Hovering the sidebar on the Portal tab no longer slides it under the web page and then flickers; it now expands once the page has been hidden. (#105)
- Right-clicking a Portal tab while another tab's menu is open no longer makes the web page flicker. (#106)
- The Engine task list no longer stays empty when the app starts at login before the network is up. A failed load now shows "Couldn't load tasks" with a **Retry** button, and the app tries again when the network comes back or the window is opened. (#117)

## [v0.13.0] - 2026-11-09 - Installable sections.

### Added

- **Settings → Packages** installs and uninstalls each section: The Orbit, The Engine, The Horizon, The Vault, The Atmosphere, The Archive, The Nebula, The Portal and Terminal. An uninstalled section leaves the sidebar, the phone bar, Settings → Navigation, its Home card, the search bar (its results, actions and Settings entry) and its Settings section, and its background work stops: its notifications, the Orbit auto-export and review notice, Archive live vault updates and the tray Quick Add, and page preloading. If its page is open, the app goes back to Home. Its data is kept, so installing it again brings everything back. The Pulse and Settings are built in. The choice is saved per device in localStorage (`crystal-os-modules`).
- The README opens with a tour GIF and has a screenshot gallery, captured with made-up data.

### Changed

- Each section now lives in its own folder under `src/modules/<id>/`, with a `manifest.ts` holding its label, icon, description, page loader, desktop-only and phone flags and default sidebar group. `src/modules/registry.ts` lists them and is now where `TabId` comes from; the sidebar, the page loader and Settings → Navigation read from it.

## [v0.12.13] - 2026-11-01 - Folded Board cards.

### Changed

- Engine Board cards start folded to their checkbox and name (#112). The chevron on the right, or clicking the name, expands a card to the full card as before (notes, dates, priority and category, note link, estimate and repeat, snooze chip, **Details** and the actions footer); collapsing it closes its details too. The checkbox, dragging and nesting work on a folded card. A card folds again when it moves to another cell or the Board remounts.

## [v0.12.12] - 2026-11-01 - Folded Overdue and Done.

### Changed

- The Engine Board's Overdue and Done columns start folded (#113): their cards are hidden and each cell shows an **N hidden** line. Clicking the column header, or that line, opens the column as before; clicking the header again folds it. A folded column still takes drops, so dragging a card onto Done still completes it. The open state resets when the Board remounts (switching views or changing Sort & Filter).

## [v0.12.11] - 2026-11-01 - Orbit skeleton loaders.

### Changed

- The Orbit shows its review skeleton while a review loads (#107): on opening the page, and after the old review fades out when switching Weekly, Monthly or Yearly or browsing periods, in place of a blank page. The cards appear once all of the review's data is in, so they no longer show partial data first. The Mood card shows skeleton bars while it reads daily notes. The Portal already had its loading skeleton and is unchanged.

## [v0.12.10] - 2026-11-01 - Engine Board rows.

### Added

- Priority rows on the Engine Board (#108). Each column is split into Urgent, High, Medium and Low rows; dragging a card to another cell sets its category and priority (Done completes at the row's priority, Overdue takes only its own cards to change their priority). Each cell shows its first three cards with a **… N more** toggle for the rest.

### Changed

- While dragging on the Board, the target cell gets a dashed outline and its column header and row label light up, in place of the whole-column highlight.

## [v0.12.9] - 2026-10-28 - Nebula checkpoints.

### Added

- Capture tracked and non-ignored project files and staging before every Nebula run; Undo last run restores that checkpoint (#80). Restore retains a recovery snapshot under refs/crystal-checkpoints. Checkpoints require a Git repository root with an initial commit, exclude ignored files and submodules, and refuse restoration when HEAD changed. A failed checkpoint prevents the run from starting. Undo also removes subsequent manual file edits; transcripts remain for reference.

## [v0.12.8] - 2026-10-28 - Notification sounds.

### Added

- Notification chimes with persisted master and per-category switches (#57). Sounds respect notification permission and Do Not Disturb; playback depends on browser audio permission.

## [v0.12.7] - 2026-10-28 - Horizon navigation hotkeys.

### Added

- Configurable A/D shortcuts for the previous and next month, week or day (#99), respecting typing and modal focus.

## [v0.12.6] - 2026-10-25 - Nebula project instructions.

### Added

- **Per-project instructions for the Nebula agent** (issue #81). "Project instructions..." in a project's menu opens an editor for free-text instructions (up to 8000 characters). They are kept per project in localStorage, shown as a small file icon beside the project name, dropped when the project is removed, and sent ahead of the first prompt of a chat and again whenever the engine changes or a lost Claude session restarts. They stay separate from the folder's own CLAUDE.md or AGENTS.md. Touches `src/lib/harness/projectInstructions.ts`, `src/lib/harness/session.ts`, `src/components/nebula/ProjectInstructionsDialog.tsx` and `src/components/nebula/ProjectSidebar.tsx`.

## [v0.12.5] - 2026-10-25 - Nebula saved prompts.

### Added

- **Saved prompts for each Nebula project** (issue #88). A book button beside the composer lists the project's prompts to insert into the input, saves the current input as a new prompt, and edits or deletes them (a title and a body each). The prompts are kept per project in localStorage and are dropped when the project is removed. The command palette gets a Nebula Prompts group for the active project; choosing one opens The Nebula with the prompt in the composer (`SavedPromptsMenu.tsx`, `ChatView.tsx`, `ProjectSidebar.tsx`, `CommandPalette.tsx`, `savedPrompts.ts`).

## [v0.12.4] - 2026-10-25 - Orbit mood correlations.

### Added

- **A Mood card on weekly and monthly reviews** (issue #89). It reads the mood you logged in Today from each day's vault note in the period and pairs it with the habits done and the focus minutes that day. For each it shows a correlation label (none, weak, moderate or strong, positive or negative; "not enough days" under five days with a mood) and the average mood on days at or below the median against days above it. The card is left off the yearly review (`MoodCard.tsx`, `moodCorrelation.ts`, `OrbitPage.tsx`).
- **Habits done per day on the review** (issue #89). Each review now carries a per-day count of habits done, up to the review's day (`orbitReview.ts`).
- **Reading several notes at once** (issue #89). `useRawNotes` fetches a list of vault notes, sharing the editor's cache keys (`useVault.ts`).

## [v0.12.3] - 2026-10-25 - Task time-blocking.

### Added

- **Drag a task onto the Horizon grid** (issue #76). The week and day views show a tray of your open tasks above the grid. Drag one onto a day and a dashed outline with the start and end times shows where it will land, snapped to 10 minutes like a dragged event; drop it and an event named after the task is created there, as long as the task's estimate (30 minutes when it has none) (`CalendarPage.tsx`, `TimeGrid.tsx`, `timeGrid.ts`).

## [v0.12.2] - 2026-10-25 - Portal message toasts.

### Fixed

- **Portal message toasts** (issue #12). Toasts for a Portal app are skipped only while you are typing in that app: the Crystal OS window is focused and the app's page has the keyboard, which is when a rise in its unread count is your own sent message or read. Received messages pop up again while Crystal OS sits on The Portal behind other windows or in the tray, and while you are in a different Portal app, so Discord toasts are back. The last fix muted the open app whenever The Portal was the current tab and the window counted as visible (`notifications.ts`).

## [v0.12.1] - 2026-10-25 - Obsidian task link.

### Added

- **Link a task to a vault note.** The task form has a **Linked note** search over your Obsidian vault; pick a note to link it, or unlink it again. A linked task shows a note icon on its card (List and Board) that opens the note in The Archive. The link is stored in a new nullable `note_path` column, added by `supabase/migrations/0009_task_note_link.sql` and only sent for tasks that have a link, so tasks keep saving before the migration is applied. Events are not linked: Google Calendar events have nowhere to keep it (issue #90) (`TasksPage.tsx`, `TaskNoteLink.tsx`, `AppContext.tsx`, `subtasks.ts`).

### Fixed

- **Sidebar highlight on Home and Settings.** The active tab's pill had no style on those two pages; it now glows white-gold on Home and rose on Settings (`Navigation.tsx`).

## [v0.12.0] - 2026-10-25 - Home and Settings backdrops.

### Added

- **Home backdrop.** The Pulse sits on a white-gold black hole in deep navy (`home-backdrop.webp`), with a navy-and-gold sidebar, a white-gold Crystal logo and a matching Ctrl+K search bar. The Home cards keep their own looks (`index.css`, `Navigation.tsx`, `Index.tsx`).
- **Settings backdrop.** Settings sits on a rose-and-indigo black hole tearing a star apart (`settings-backdrop.jpg`), with dark rose glass panels so text reads, pink highlights in place of the green accent (menus, switches and the search bar too), and a rose sidebar and Crystal logo.
- **Settings → Backgrounds** now lists Home and Settings, so both images, blurs and opacity can be changed (`backdropSettings.ts`, `imageBackdrop.ts`).

## [v0.11.35] - 2026-10-24 - Event drag target overlay.

### Changed

- **Dragging events in The Horizon** (issue #84). While you drag a timed event in the week or day view, a dashed outline shows where it will land in the target day, with its new start and end times. Drags now snap to the nearest 10 minutes (was 15). The event moves there as soon as you let go instead of after the save comes back; if the save fails, it goes back where it was. Undo, and edits to a single occurrence from the form, land at once too (`timeGrid.ts`, `TimeGrid.tsx`, `useGoogleCalendar.ts`).

## [v0.11.34] - 2026-10-24 - Scheduled Do Not Disturb.

### Added

- **Scheduled Do Not Disturb** (issue #77). A new **Settings → Notifications → Scheduled Do Not Disturb** switch silences every notification each day between **Quiet from** and **Quiet until** (10 PM to 7 AM by default), on top of the manual switch. A start later than the end runs past midnight. Task and habit reminders and Orbit review announcements held during quiet hours show once they end. "quiet hours" in the search finds the setting (`notifySettings.ts`, `notifications.ts`, `NotificationScheduler.tsx`, `OrbitReadyNotifier.tsx`, `SettingsPage.tsx`, `settingsSections.ts`).

## [v0.11.33] - 2026-10-24 - Nebula global search.

### Added

- **Nebula chats in the global search** (issue #82). Typing two or more characters in the search bar now also lists up to five Nebula chats whose title or message text matches, under **Nebula Chats**, with the matching line (or the project name when only the title matches). Picking one opens the chat in The Nebula. The saved chat files are read directly, so searching starts no agents; chats open in this session are searched live. Desktop only; results are blurred in Privacy Mode (`chatSearch.ts`, `useHarness.ts`, `CommandPalette.tsx`).

## [v0.11.32] - 2026-10-24 - Quieter timer reset.

### Changed

- **Timer reset button** (issue #74). Hovering the Pomodoro's reset button no longer shows a "Reset" or "Skip break" tooltip; screen readers still announce it (`PomodoroTimer.tsx`).

## [v0.11.31] - 2026-10-24 - Timer hotkeys.

### Added

- **Timer hotkeys** (issue #75). On The Engine, **P** pauses or continues the Pomodoro timer and **R** resets it (during a break, skips it). Both are listed under The Engine in **Settings → In-app shortcuts** to rebind or reset, and are ignored while you type or a dialog is open. A test now checks that no two default shortcuts clash (`engine.ts`, `PomodoroTimer.tsx`, `keymapConflicts.test.ts`).

## [v0.11.30] - 2026-10-22 - Nebula diff review.

### Added

- **Nebula diff review** (issue #46). After each run in a project folder that is a git repository, a **Changes** pane opens above the chat with the changed files (added, modified, deleted or renamed, with line counts) and each file's diff. **Accept** marks a file for the commit; **Revert** (click twice) restores it from the last commit, or deletes it if it is new. A commit message is generated from the chat's title and the files, editable before you **Commit** the accepted files (or all of them when none are accepted); other changes in the folder are left alone. The pane can be refreshed, collapsed, or hidden until the next run, and is not shown outside git repositories (`git.rs`, `diffReview.ts`, `native.ts`, `DiffReview.tsx`, `NebulaPage.tsx`).

## [v0.11.29] - 2026-10-22 - Customizable navbar.

### Added

- **Customizable sidebar** (issue #42). A new **Settings → Navigation** section lists every page under **Top of the sidebar** and **Pinned to the bottom**: move a page up or down, switch it between the two groups, or hide it. Settings is always shown so the switch stays reachable, and **Reset** brings back the default layout. The layout is saved on this device (`crystal-os-nav`), and the phone bar and the **J**/**K** page shortcuts follow the same order. "navbar", "sidebar" and "reorder" in the command palette find the section (`navSettings.ts`, `Navigation.tsx`, `SettingsPage.tsx`, `settingsSections.ts`, `CommandPalette.tsx`).

## [v0.11.28] - 2026-10-22 - Private Home.

### Fixed

- **Privacy mode now covers the Home cards** (issue #69). With privacy mode on, the Archive card's note names, the Horizon card's event names, the Engine card's task names and next-task nudge, and the Nebula card's last chat title are blurred like money amounts. Counts, times and app names stay readable (`HomePage.tsx`, `CapacityBar.tsx`, `HomeSpaces.tsx`).

## [v0.11.27] - 2026-10-22 - Nebula save to vault.

### Added

- **Save a Nebula chat to the vault** (issue #53). A download button in the Nebula toolbar, between the token chip and the look button, writes the open chat to your Obsidian vault as `Nebula/<project>/<chat title> (<id>).md`: frontmatter, then each turn under its speaker, with thinking folded away and tool calls on one line. Saving again replaces the note with the longer chat. Its hover text uses your Nebula colours and shows where the note goes; the button is greyed out until the chat has a message (`chatExport.ts`, `NebulaToolbar.tsx`, `NebulaPage.tsx`).

## [v0.11.26] - 2026-10-21 - DND hotkey.

### Added

- **Do Not Disturb hotkey** (issue #11). A fourth global hotkey, `Alt+Shift+D` by default, turns Do Not Disturb on or off from any app without showing the window. A toast confirms it while Crystal OS is focused; from another app a desktop notification does, even as DND turns on. Change it under **Settings → Keyboard shortcuts** like the others; it is saved as `dndShortcut` and cannot share a combo with them. "do not disturb" and "dnd" in the command palette find the shortcut too (`hotkey.rs`, `hotkey.ts`, `useGlobalHotkey.ts`, `Index.tsx`, `SettingsPage.tsx`, `settingsSections.ts`).

## [v0.11.25] - 2026-10-21 - Estimates vs actual.

### Added

- **Estimates vs actual in The Orbit** (issue #49). A new card in the weekly, monthly and yearly reviews compares each completed task's time estimate with the Pomodoro focus logged to it, and shows per category the tasks counted, the time estimated and focused, and the average over- or under-run per task in minutes and percent. A repeating task counts the focus since its previous completion. Tasks with no estimate or no focus logged are left out, and the card is hidden when none qualify. The exported review note gets the same table under **Estimates vs actual** (`orbitReview.ts`, `useOrbitReview.ts`, `OrbitPage.tsx`).

## [v0.11.24] - 2026-10-21 - Free time finder.

### Added

- **Find the next free block from the command palette** (issue #43). Type `next 5h` (or `next 1.5h`, `next 2 hours`) and the first row shows the next free stretch of that length, today or in the next 14 days, inside the work day from **Settings → The Engine** and around the timed events in the calendar picked in The Horizon. Selecting it opens The Horizon's create-event form already set to that slot. Without a connected calendar it looks at the work day alone (`freeSlot.ts`, `CommandPalette.tsx`, `CalendarPage.tsx`, `appUi.ts`).

## [v0.11.23] - 2026-10-21 - Timer QoL.

### Changed

- **Reset skips a break** (issue #56). Pressing reset (on the Tasks page or in the tray) during a break goes straight back to a fresh focus phase, the time it had before the break, instead of restarting the break. The button reads **Skip break** on hover while a break is showing (`pomodoro.ts`, `PomodoroTimer.tsx`).
- **Timer edits are in minutes** (issue #56). Clicking the time while paused now takes a number of minutes: type `40` and press Enter for a 40-minute timer, in place of the old `HH:MM` entry (`PomodoroTimer.tsx`).

## [v0.11.22] - 2026-10-21 - Quieter updates.

### Changed

- **What's new popup is now optional and off by default** (issue #59). After an update the changelog popup no longer opens on its own; switch on **Settings → Notifications → What's new after updates** to see it. The last version you ran is still recorded while it is off, so switching it on later does not replay older releases. "what's new", "changelog" and "release notes" in the command palette find the switch (`changelogSettings.ts`, `ChangelogNotice.tsx`, `SettingsPage.tsx`, `settingsSections.ts`).

## [v0.11.21] - 2026-10-21 - Configurable backgrounds.

### Added

- **Your own background per page** (issue #26). The Horizon, Engine, Orbit and Portal pages, and the Archive's Home box, can each use a PNG or JPEG of your own in place of the bundled black hole, stored on this device only, with separate blur behind the page and behind its Home box, and an image opacity for both (`backdropSettings.ts`, `imageBackdrop.ts`, `ImageBackdrop.tsx`, `HomePage.tsx`, `HomeSpaces.tsx`).
- **Backgrounds section in Settings** (issue #26). Pick a page, then its image, **Page blur**, **Home box blur** and **Image opacity**, or **Reset** the amounts. "background", "wallpaper", "opacity" and "home widgets" in the command palette find the section (`SettingsPage.tsx`, `settingsSections.ts`).

## [v0.11.20] - 2026-10-21 - Pulse reminders.

### Added

- **Pulse reminders** (issue #45). A calendar reminder for an event with a location now shows 10 minutes before it is time to leave, with the leave-by time and drive ("Leave by 2:15 PM (45 min drive)"), timed from your current location with OpenStreetMap Nominatim and OSRM. Meeting links, places that cannot be found and a refused location fall back to the default lead (`pulse.ts`, `notifications.ts`, `NotificationScheduler.tsx`).
- **Pulse reminders switch in Settings → Notifications** (issue #45). On by default; **Remind before events** (30 minutes by default) is the fallback lead. "pulse", "leave by" and "travel time" in the command palette find the section (`SettingsPage.tsx`, `notifySettings.ts`, `settingsSections.ts`).

## [v0.11.19] - 2026-10-21 - Privacy mode.

### Added

- **Privacy mode** (issue #47). On by default: money amounts in The Vault, The Orbit, the Home page's Vault card and command palette transaction results are blurred, and so are the names and previews of Archive notes until you open one (`privacySettings.ts`, `appActivity.ts`, `index.css`).
- **Privacy mode switch in Settings → Privacy** (issue #47). "privacy", "blur" and "hide money" in the command palette find the section (`SettingsPage.tsx`, `settingsSections.ts`).

## [v0.11.18] - 2026-10-21 - Habit reminders.

### Added

- **Habit reminders** (issue #44). Set a reminder time per habit with the bell in The Orbit's habit manager. A native notification shows if the habit is not ticked by then, repeating hourly up to a per-habit number of times a day (0 = no limit).
- **Habit reminder options in Settings → Notifications** (issue #44). A **Habit reminders** switch and a **Remind habits on every startup** option that reminds once per launch for habits past their time and not ticked.

## [v0.11.17] - 2026-10-21 - Changelog after updates.

### Added

- **What's new popup after an update** (issue #55). The first launch after Crystal OS updates opens a fixed-size popup over the Home screen with the changelog for every version since the one you had, scrolling when it is long. Close it with the button in the top right corner or Esc. A fresh install shows nothing (`changelog.ts`, `ChangelogDialog.tsx`, `ChangelogNotice.tsx`, `App.tsx`).

## [v0.11.16] - 2026-10-20 - Task deadline reminders.

### Added

- **Task reminders before a deadline** (issue #48). A notification before an open task is due, ahead of its "Due now" toast: "Due today" from the start of the day it is due (untimed tasks too), or "Due soon" a set number of minutes before its end time (30 by default, 1 to 1440, across midnight). Completed and snoozed tasks stay quiet (`notifications.ts`, `NotificationScheduler.tsx`).
- **Task reminder options in Settings → Notifications** (issue #48). A **Task reminders** switch, **Remind tasks** (At the start of the day or Minutes before), **Remind before tasks** and **Show task reminders** (On one launch, or On every launch while the reminder still applies). "task reminders" and "deadline" in the command palette find the section (`notifySettings.ts`, `SettingsPage.tsx`, `settingsSections.ts`).
- **Task reminders follow Do Not Disturb** (issue #48). While it is on nothing is shown or recorded, so a reminder still due appears once it is turned off (`NotificationScheduler.test.tsx`).

## [v0.11.15] - 2026-10-20 - Keyboard navigation.

### Added

- **Rebindable in-app shortcuts** (issue #13). Single-key shortcuts now act on the page in front. They never fire while you type in a field, while the Terminal has focus or while a dialog or menu is open, and rebinds are saved on this device (`keymap.ts`, `useShortcut.ts`).
- **Switch pages from the keyboard** (issue #13). **J** goes to the next page down the sidebar and **K** to the one above, wrapping at the ends (`Index.tsx`, `Navigation.tsx`, `stepTab.ts`).
- **Engine shortcuts** (issue #13). **V** switches List and Board, **N** adds a task, **C** edits categories and **S** opens Sort & Filter (`TasksPage.tsx`, `CategoryManager.tsx`, `TaskViewMenu.tsx`).
- **Horizon shortcuts** (issue #13). **V** cycles Month, Week, Day and Agenda, **N** opens New Event, **T** opens today in Month view and **Shift+Q** disconnects Google Calendar (`CalendarPage.tsx`).
- **Archive shortcuts** (issue #13). **N** opens Quick Add to write a note and **/** jumps to Search the vault (`ArchivePage.tsx`).
- **Nebula shortcuts** (issue #13). **N** starts a new chat, **P** a new project, **E** cycles the effort and **M** cycles Auto, Manual and Plan mode (`NebulaPage.tsx`, `NebulaToolbar.tsx`).
- **New terminal tab with T** (issue #13), when the focus is outside the shell; Ctrl+Shift+T still works inside it (`TerminalPage.tsx`).
- **Orbit shortcut** (issue #13). **V** cycles the Weekly, Monthly and Yearly review (`OrbitPage.tsx`).
- **Rebind shortcuts in Settings** (issue #13). The new **In-app shortcuts** section lists every shortcut by page. Click a key to record a new one, reset one or all, and see a warning when two clash (`SettingsPage.tsx`, `keymapConflicts.ts`).

## [v0.11.14] - 2026-10-20 - Snappier page changes.

### Changed

- **Every fade now runs at the same speed** (issue #23). Opening a page, its backdrop and the Portal app switch fade in over 400 ms. The Engine List/Board switch, the Orbit period switch and the Horizon month/week/day switch fade out and then in, 200 ms each, so they also take 400 ms in all. The sidebar highlight glides in 300 ms instead of 500 ms (`index.css`, `TasksPage.tsx`, `OrbitPage.tsx`, `CalendarPage.tsx`, `Navigation.tsx`).

### Fixed

- **Sidebar highlight starts at once** (issue #23). Clicking a section now moves the highlight before the new page renders, so heavy pages (Nebula, Archive, Orbit) no longer hold it back (`Index.tsx`).

- **No blink before a page fades in** (issue #23). The page, its backdrop and theme now swap in one step, and the loading spinner between pages is gone, so the old page stays up until the new one is ready. Every page's code is now fetched in the background after startup, not just the three most used, so Nebula, Archive and Orbit open without a download wait (`Index.tsx`, `viewLoader.ts`).

## [v0.11.13] - 2026-10-20 - Precise times and hourly repeats.

### Added

- **Exact times** (issue #25). Every time field (task start and end, event start and end) is now a box you can type in: `9:07 pm`, `0930`, `21:05` or `9` all work. Typing an hour narrows the dropdown to that hour's quarter-hour slots (AM and PM), and an empty box lists the whole day as before. A bare hour keeps the AM/PM of the time already set; Enter takes the typed time, or the highlighted suggestion once you arrow into the list (`field-controls.tsx`, `timeInput.ts`).
- **Hourly repeats** (issue #24). An event can repeat **Hourly**, every 1 to 23 hours, until an optional end date. The option is hidden for all-day events, and the hover card reads "Every 3 hours" (`CalendarPage.tsx`, `useGoogleCalendar.ts`, `TimeGrid.tsx`). Tasks keep their day-based repeats.

### Changed

- **Orbit opens on the newest review** (issue #18). The Weekly, Monthly and Yearly tabs now start on the period still running instead of the last finished one (`OrbitPage.tsx`).

### Fixed

- **Portal toasts for messages you send** (issue #12). The Portal no longer raises a desktop notification for the app you are looking at, so sending an Instagram message does not show up as a new notification from it (`notifications.ts`).
- **Portal right-click flicker** (issue #7). The app's page is now hidden and swapped for its snapshot the moment the right button goes down, so the tab menu opens straight away instead of flashing first (`PortalNavbar.tsx`).
- **Escape closes the Portal tab menu**, and the page stays hidden across the short gap between pressing the right button and the menu opening, so the menu no longer flashes now and then (`PortalNavbar.tsx`, `PortalPage.tsx`).
- **The sidebar opens over the Portal** instead of pushing the app aside, like every other page. While the pointer is on the sidebar the app shows as a snapshot behind it (`Navigation.tsx`).
- **No flash when a menu or the sidebar covers a Portal app.** The app is now moved off screen and back instead of hidden and shown, so it no longer repaints from a blank frame (`portal.rs`, `portalNative.ts`).

## [v0.11.12] - 2026-10-15 - Horizon motion and dragging.

### Added

- **Horizon cards can be dragged** (issue #19). In the week and day views, drag a timed, single-day event to another time or to another day's column. It snaps to 15 minutes, shows the new time (and day) while you drag, and keeps its length. A short press still opens the editor. A moved event shows an **Undo** toast for 5 s, and a repeating event moves only that occurrence. All-day, multi-day and touch input are not draggable (`TimeGrid.tsx`, `CalendarPage.tsx`, `timeGrid.ts`).
- **Week and day views animate when paging** (issue #21). Going to another week or day slides the grid in from the side it came from, with a short fade. **Reduce transitions** in Settings → Performance (or performance mode) turns it off (`TimeGrid.tsx`).

## [v0.11.11] - 2026-10-15 - Tasks across the Horizon.

### Added

- **Tasks show in every Horizon view** (issue #16). Open tasks now appear in the week and day grids (untimed ones in the all-day strip, timed ones at their start time), in the agenda grouped under their day, and under the card that opens when you click a date in the month view. Each is coloured by priority like its dot and labelled "Task" (`CalendarPage.tsx`, `TimeGrid.tsx`, `horizonDots.ts`).

## [v0.11.10] - 2026-10-15 - Horizon hover info.

### Added

- **Event hover cards show more** (issue #20). Hovering an event in the Horizon's day and week grids (timed blocks and the all-day strip) now lists its date, location, repeat and description under the name and time, leaving out any the event does not have. Repeats read as Daily, Weekly, Monthly or Yearly, with the end date when set; an occurrence of a series whose rule is not loaded reads "Repeats". Long descriptions stop at four lines (`TimeGrid.tsx`).

### Fixed

- **Settings search tests broke on "aurora".** The Still backdrops description added in v0.11.9 also mentions aurora, so the Performance section matched. The tests now search "weather effects", which only the Atmosphere section has (`SettingsSearch.test.tsx`).

## [v0.11.9] - 2026-10-15 - Performance settings.

### Added

- **Performance settings you can set one by one** (issue #14). **Settings → Performance** keeps the **Performance mode** master switch, which now turns four switches on or off together, and adds each of them on its own: **Load views on demand** (no views fetched ahead), **Free cached data sooner** with **Free cached data after** (1 to 60 minutes, 1 by default; five minutes when off), **Reduce transitions** (page transitions and CSS animations) and **Still backdrops** (every page backdrop holds one frame). The master reads as on only while all four are. A saved old performance-mode flag starts all four on. The Nebula, Terminal and Portal keep running in the background in every combination (`perfSettings.ts`, `appActivity.ts`, `backdropSlot.ts`, `viewLoader.ts`, `App.tsx`, `SettingsPage.tsx`, `index.css`).

### Changed

- **Reduce transitions no longer stops the backdrops.** Previously one flag stilled UI motion and backdrops together; backdrop CSS animation now follows **Still backdrops** only (`index.css`).

## [v0.11.8] - 2026-10-15 - Tasks on the Horizon.

### Added

- **Engine tasks show as dots in the Horizon's month grid** (issue #16). Each open, awake top-level task that falls on a day (repeats included) gets its own dot, coloured by priority: red urgent, orange high, yellow medium, grey low. Task and event dots are ordered together by start time, with all-day and carried-over entries first, instead of tasks sitting at the end. Tasks are not listed in the Home "Today on the Horizon" card, which stays events only (`horizonDots.ts`, `CalendarPage.tsx`).

## [v0.11.7] - 2026-10-15 - Auto-update location.

### Added

- **Update location on launch** (issue #15). A new switch in Settings → The Atmosphere, off by default. When on, the app reads your rough position once at the start of every launch and picks the nearest Environment Canada location within 100 km. It is silent: if access is off, the lookup fails or you are outside Canada, your chosen location stays. Turning it on also runs it once straight away (`useAutoLocate.ts`, `atmosphereStore.ts`, `SettingsPage.tsx`, `App.tsx`).

### Fixed

- **The v0.11.6 release build failed** (`inotify = "^0.11.0"` locked to 0.11.6, which does not exist). The version bump had also rewritten the `inotify` entry in `Cargo.lock`; it is back at 0.11.5 (`src-tauri/Cargo.lock`).

## [v0.11.6] - 2026-10-15 - Themed location prompt.

### Changed

- **"Use my location" asked in the system's default pop-up, in the top-left corner** (issue #17). The picker's row now opens a dialog in The Atmosphere's sky colours, centred on the window, that pops in and out and explains what is read. **Use my location** in the dialog starts the lookup, and **Cancel** or Escape closes it. A failure (access off, timeout, outside Canada) shows in the dialog with **Try again**. In the desktop app, WebView2's own corner prompt is no longer shown: the page's request is answered once you confirm in the dialog (`LocationDialog.tsx`, `WeatherPage.tsx`, `index.css`, `portal/webview2.rs`). Windows location services must still be on.

## [v0.11.5] - 2026-10-15 - Archive quick-add theme fix.

### Fixed

- **The Quick Add to Vault popup ignored the Archive's theme** (issue #10). The dialog portals to `<body>`, outside the page root that carries the Archive's amethyst palette, so it rendered in the default colours. The palette now also applies to `body.obsidian-theme`, toggled while the Archive tab is active (`index.css`, `Index.tsx`).

## [v0.11.4] - 2026-10-15 - Hourly forecast scroll fix.

### Fixed

- **The mouse wheel did nothing over the hourly forecast cards in The Atmosphere** (issue #9). The two hourly rows were horizontal scrollers, so in the desktop app a wheel over a card was captured by the row instead of scrolling the page. The cards already shrink to fit, so the rows no longer scroll and the wheel reaches the page everywhere (`WeatherPage.tsx`).

## [v0.11.3] - 2026-10-15 - Update notice on launch.

### Added

- **Crystal OS now tells you when a newer release is out** (issue #8). On every launch the desktop app runs the in-app update check in the background. If a newer version is published, a toast offers **Update now**, which downloads, verifies and installs it the same way **Settings → Install & update** does. Nothing shows when you are up to date or the check fails (`useUpdateNotice.ts`, `App.tsx`).

## [v0.11.2] - 2026-10-15 - Portal right-click menu fix.

### Fixed

- **Right-clicking an app pill in The Portal flashed its menu and closed it** (issue #7). Opening the menu hides the app's native webview, which blurs the window, and Radix closes a menu on window blur. The pill menu is now controlled and ignores a close in the first second after it opens; Escape, a click elsewhere and choosing an item close it as before (`PortalNavbar.tsx`). The page picture is also put on screen and painted before the webview is hidden, so the screen no longer flashes while the menu opens (`PortalPage.tsx`, `portalNative.ts`).

## [v0.11.1] - 2026-10-15 - Calendar dropdown highlight fix.

### Fixed

- **Date pickers showed two highlights on a selected day.** The shared `Calendar` (`src/components/ui/calendar.tsx`) tinted the whole grid cell as a square and the day button inside it as a rounded square, so the selected day, and the day marked as today, drew both (issue #6, seen in The Engine's date selection). The cell no longer draws its own highlight, so only the rounded day button does.

## [v0.11.0] - 2026-10-10 - The Portal Reborn (Release Summary)

*This release replaces The Portal's three themes with one look: a warm black hole, with a cream photon ring and a peach and dusty-rose disk, behind glass. The page, its sidebar, its popups and its box on Home all share it, and the theme setting is gone.*

It also caps the updates since `v0.10.0`, `v0.10.1` through `v0.10.6`. Over that period The Orbit gained a yearly review and a toast when a review is ready, The Archive linked notes together, deletes and edits got a 5 s Undo, the command palette learned Settings sections and recents, and the Playwright smoke test started running in CI.

### Highlights

- **The Orbit's yearly review (`v0.10.1`)** — a Weekly/Monthly/Yearly switch, the same cards scaled to a calendar year, a by-month agenda, and **Export to vault** to `Reviews/Yearly/2026.md`
- **Connections in The Archive (`v0.10.2`)** — **Links to**, **Linked from** and **Shares a category** under each note, and `[[Note#Heading]]` links that open their note
- **Undo (`v0.10.3`)** — a 5 s **Undo** toast after deleting, completing or rescheduling a task, and after deleting or editing a Google Calendar event, on new glass toasts
- **Command palette (`v0.10.4`)** — jump to any Settings section by name or by a setting inside it, and a **Recent** group of the last tasks, notes and events you opened
- **E2E in CI (`v0.10.5`)** — the Playwright smoke test runs on every pull request and push to `main`
- **Review-ready toast (`v0.10.6`)** — The Orbit announces each weekly, monthly or yearly review once when it becomes ready, with **Open** to go straight to it
- **The Portal's black hole glass (`v0.11.0`)** — detailed below

### Added

- **A black hole behind The Portal.** The page's background is a warm, tilted black hole (`src/assets/portal-backdrop.webp`), pre-blurred once at 15% Image blur through the same bake as The Horizon, The Engine and The Orbit (`imageBackdrop.ts`), so no live CSS blur runs behind the app.
- **A glass bezel around the app** in place of the spinning conic ring: a translucent warm-dark frame with a cream hairline, a highlight along its top edge and a still peach-and-rose halo. The hairline and highlight are inset shadows, so the native webview keeps exactly the size and position it had.
- **One palette for everything on the Portal tab:** cream `#fff1e6`, peach `#f4b89a` and dusty rose `#d8a0a8`. The app pills, icon buttons, tooltips, loading skeleton, gradient title and orbit icon use it, and the sidebar turns to warm dark glass edged with a faint cream line. Hovered pills and tooltips keep an opaque dark fill (`#140c0d`), so the peach-to-rose gradient shows only as their border.
- **Popups follow it too.** While The Portal is open, `body` carries a `portal-theme` class that retints the shared colour tokens, so dialogs (Add app, for example), menus and toasts opened from it match the page, and go back to normal on leaving it. The search overlay's panel uses the warm popover colour and stays opaque over a bright app page.
- **The Portal box on Home sits on the same black hole,** pre-blurred at 25%, under light warm glass like The Orbit's greeting card, with a peach glow on hover. Its app tooltips use a new `portal` tone of `GlassTip`.
- Tests: a theme saved by an older version is ignored, and left in storage (`portalStore.test.ts`); Settings no longer has a Portal section, and searching "portal" still finds The Portal's unload delay under Performance (`SettingsSearch.test.tsx`).

### Removed

- **The Void swirl, Event horizon and Stargate blue themes,** their animated backdrops (`PortalBackdrop.tsx`) and spinning rings, and **Settings → The Portal**, whose only setting was the theme. A theme saved earlier (`crystal-os-portal-theme` in `localStorage`) is ignored.
- `PortalTheme`, `PORTAL_THEMES`, `PORTAL_THEME_CLASS`, `DEFAULT_PORTAL_THEME`, `THEME_KEY` and `setTheme` from `portalStore.ts`, and the `@property --portal-angle` and keyframes only the old themes used.
- **Unused code:** `src/App.css`, `src/components/NavLink.tsx`, `src/hooks/use-mobile.tsx`, `public/placeholder.svg`, `getWeatherIconDescription` in `useWeather.ts`, the `.text-gradient-emerald` class, the `pulse-glow` and `fade-in` Tailwind animations, and unused imports and variables in `CommandPalette.tsx` and `FinancialsPage.tsx`. None was referenced anywhere.

## [v0.10.6] - 2026-10-10 - Orbit: review-ready notification.

### Added

- **A toast when an Orbit review is ready.** At 6 PM on the last day of a week, month or year (Sunday, the month's last day, December 31), or on the next launch if the app was closed then and the review has not been opened, a toast says "Weekly review ready" with the period ("Oct 5 – 11, 2026"). Its **Open** button goes to The Orbit on that review. Reviews that are ready together share one toast ("Weekly and monthly reviews ready"), and Open goes to the first. It sits alongside the existing nav dot and Home chip, which still mark the review until it is opened.
- While Crystal OS is not focused (hidden in the tray, for example) the same message is also sent as a native notification. With the window focused, the in-app toast and the nav dot already say it.
- Each review is announced once: the announced period of each kind is kept per device in `localStorage` (`crystal-os-orbit-notified`), and a review already opened is never announced. The planner is `reviewsToAnnounce` in `src/lib/orbitReview.ts`; `src/components/views/orbit/OrbitReadyNotifier.tsx` shows it while signed in.
- **Settings → Notifications → Orbit reviews**, on by default. Do Not Disturb silences it like the others. While either keeps it quiet nothing is recorded, so a review still unopened is announced once they allow it again. "orbit reviews" in the command palette finds the section.
- Tests for the planner and its wording (`orbitReview.test.ts`) and for the notifier (`OrbitReadyNotifier.test.tsx`): once per period, nothing for an opened review, one toast for several, native only when unfocused, and waiting out the switch and Do Not Disturb.

### Changed

- The "… review ready" wording used by the nav dot moved from `Navigation.tsx` to `readyTitle` in `src/lib/orbitReview.ts`, shared with the toast.

## [v0.10.5] - 2026-10-10 - E2E smoke test in CI.

### Added

- **The Playwright smoke test runs in CI.** A new `e2e` job in `.github/workflows/ci.yml` runs `npm run test:e2e` on every pull request and push to `main`, alongside the existing `check` job, on a Windows runner with its preinstalled Edge (no browser download). It signs in as the test user from the new `E2E_EMAIL` and `E2E_PASSWORD` repository secrets, against the Supabase project in `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. Without the E2E secrets (a fork's pull request, for example) the tests are skipped, not failed. When the job fails, the HTML report and traces are uploaded as the `playwright-report` artifact for 7 days.

### Changed

- In CI, `playwright.config.ts` retries a failed test once (a slow Supabase round trip should not fail the run) and reports through Playwright's `github` reporter, so failures show up as annotations on the run. Local runs are unchanged: no retries and the `list` reporter.
- The task and transaction smoke tests first delete any `E2E smoke task …` or `E2E smoke transaction …` rows a failed earlier run left behind, so the test account does not fill up with them.

## [v0.10.4] - 2026-10-09 - Command palette: Settings sections and recents.

### Added

- **Jump to any Settings section from the command palette.** Once something is typed, the Settings group lists the sections that match, by title or by the settings inside them: "do not disturb" finds **Settings → Notifications**, "aurora" finds **Settings → The Atmosphere**, "work day" finds **Settings → The Engine**. Picking one opens Settings, clears its search box, unfolds the section (and remembers it open, as a click would), scrolls to it and outlines it in the page's primary colour for a moment. Desktop-only sections (Startup, Vault, The Nebula, Install & update) are only offered in the desktop app. The list lives in `src/lib/settingsSections.ts`; the request travels through a new `settingsSection` field in `appUi`.
- **A Recent group in the empty command palette.** It lists the last 8 tasks, vault notes and calendar events you opened, newest first, above Quick Actions. A task counts as opened when its edit form opens from anywhere, a note when The Archive's reader loads it, and an event when its edit form opens in The Horizon. Picking one reopens it: the task's edit form over the current page, the note in The Archive, or the event's edit form on its day in The Horizon (switching to its calendar and the day view for that visit, without changing your saved view). Tasks come from the live list, so a deleted one drops out and a renamed one shows its new name; an event that is gone by the time The Horizon loads its day is dropped with a toast.
- Recents are kept in localStorage per device and per signed-in user (`crystal-os-recents:<userId>`, `src/lib/recents.ts`), so another account on the same machine never sees them. The Horizon request travels through a new `openEvent` field in `appUi`.
- Tests for the recents store (`recents.test.ts`), the palette's Recent group and Settings sections (`CommandPalette.test.tsx`, the first palette tests), and the Settings jump (`SettingsSearch.test.tsx`), including a check that every web section in the list exists on the page.

## [v0.10.3] - 2026-10-08 - Undo toast.

### Added

- **A 5 s Undo after deleting, completing or rescheduling a task.** Each of these now shows a toast with an **Undo** button (`undoToast` in `src/lib/undo.ts`):
  - **Delete** puts the task back with its own id and nests its subtasks under it again (the database had moved them to the top level).
  - **Complete** reopens the task and its subtasks that were completed with it, restores a repeat that rolled on to its old dates and checklist, and drops the completion from The Orbit. The existing "done · Next due" toast for repeats carries the Undo instead of a second toast.
  - **Reschedule** covers the **Today** button on an overdue task, **Move all to today** (one Undo for the whole batch), snoozing and unsnoozing from the card or the command palette, a Board drag to another category column, and saving the edit form with a changed date or time (Undo puts back the whole edit). These go through a new `rescheduleTasks` action in `AppContext`, which remembers each changed field before applying the change.
- **Undo for Google Calendar event deletes and edits.** A delete now takes the event off the calendar at once but only sends it to Google once the 5 s Undo has run out (`src/lib/pendingEventDeletes.ts`, `useDeferredDeleteEvent`), so Undo keeps the event exactly as it was: same id, attendees, links and series. Held deletes go out straight away if the window closes or you sign out. If Google rejects one, an error toast appears and the event comes back. An edit's Undo writes the event's previous values back. An edit to one occurrence that changed the series' repeat rule has no Undo, since an occurrence does not carry its series' rule.
- Tests for the restore patch, the Undo toast and the held deletes (`undo.test.ts`, `pendingEventDeletes.test.ts`), and for when the edit form offers Undo.

### Changed

- **Toasts are glass now,** like the app's panels and dialogs: a blurred, translucent card with the glass border and shadow, and an indigo glass **Undo** button that glows on hover (`.glass-toast` in `index.css`). This applies to every toast, not only the Undo ones.
- The event delete dialog no longer says the delete cannot be undone.

### Fixed

- **Saving the edit form of an open task removed its latest completion from The Orbit.** The form always sends `completed: false`, which `updateTask` took as an untick. A completion is now dropped only when a completed task is actually reopened.

## [v0.10.2] - 2026-10-08 - Connections in The Archive.

### Added

- **A Connections section under each note in The Archive.** The reader now lists **Links to** (the notes this note links to with wikilinks) and **Linked from** (the notes that link to it, its backlinks). Each entry is clickable and opens that note. Self-links and links that match no note are left out, and a note that is both linked and linking appears in both lists. A third list, **Shares a category**, shows the other notes that share any of the note's categories: its tags plus the values of a `categories` or `category` frontmatter key, where wikilink values such as `[[Books]]` count by name. Notes sharing the most come first, each entry names what it shares, and the list shows 12 with a **Show all** button for busy tags.
- `noteCategories` and `relatedByCategory` in `wikilinks.ts` work out those category matches, with tests.
- Vault note listings now carry a `links` field (the lowercased wikilink targets), extracted in `vaultCore.ts` by `extractWikilinks`. The new `noteConnections` helper in `wikilinks.ts` resolves them, with tests in `wikilinks.test.ts`.

### Changed

- **`[[Note#Heading]]` wikilinks now open the note** instead of rendering as plain text. The reader has no heading anchors, so the link lands at the top of the note.

### Fixed

- **The Archive's note list would not scroll with the mouse wheel while the cursor rested on a note.** The wheel only moved it from the gaps between rows. The list now handles the wheel itself (`useWheelScroll` in `ArchivePage.tsx`), so it scrolls wherever the cursor is inside it; at either end the wheel is left to the browser as before.
- **The v0.10.1 release build failed.** `tauri build` stopped with "Found version mismatched Tauri packages" because the regenerated npm lockfile pulled `@tauri-apps/plugin-opener` 2.7.0 while the Rust crate `tauri-plugin-opener` stayed at 2.5.5. The crate is now 2.7 (`Cargo.toml` and `Cargo.lock`) and the npm range is `^2.7.0`, so both sides stay on the same minor version.

## [v0.10.1] - 2026-10-08 - The Orbit's yearly review.

### Added

- **A Yearly review on The Orbit.** The Weekly/Monthly switch is now Weekly/Monthly/Yearly. A yearly period is a calendar year (January 1 to December 31), keyed and labelled `2026`. It is ready at 6 PM on December 31; until then the running year can be browsed as "so far", one step past the latest ready year, like weeks and months.
- **The same cards as the other reviews,** scaled to a year: tasks completed and added, focus (total and per day, week and month, with a bar per month instead of per day), the focus-by-task donut, money against last year, new vault notes, habits, and trends against last year and the 2-year average. A **Next year** agenda lists the upcoming calendar events and tasks grouped by month, and the reflection prompts ask about your focus for next year.
- **Export to vault writes `Reviews/Yearly/2026.md`,** with `type: yearly-review` and `period: 2026` in the frontmatter and a **By month** focus breakdown.
- **The review-ready dot on the nav icon, the chip on Home and Settings → The Orbit → Auto-export reviews cover yearly reviews too.** Auto-export writes them to `Reviews/Yearly`. The badge reads "Weekly, monthly and yearly reviews ready" when all three are waiting.
- `REVIEW_KINDS`, `kindLabel`, `monthLabel` and `agendaDateLabel` helpers in `orbitReview.ts`, a `FocusMonthBars` chart in `OrbitCharts.tsx`, and a "yearly review" block of tests in `orbitReview.test.ts`.

### Changed

- **The yearly review loads its data only the first time Yearly is picked** (three years of history plus next year's calendar), so opening The Orbit is no slower than before. `useOrbitReview(period, enabled)` takes a new `enabled` flag for this.
- **Internals:** `exportPath` derives the vault folder from the review kind, `useOrbitReady` now returns only `{ unseen }`, and the bar chart in `OrbitCharts.tsx` is a shared `Bars` that `FocusBars` (per day) and `FocusMonthBars` (per month) build on.

## [v0.10.0] - 2026-10-08 - The Engine Reborn (Release Summary)

*This release makes ticking a task feel like something happened: the checkbox pops, the check mark draws in, the name is struck through, and only then does the card move. The Board's cards are also rebuilt so their details stay readable in narrow columns.*

It also caps the Engine update, `v0.9.1` through `v0.9.11`. Over that period The Engine gained time estimates and a check on whether today's work fits the day, notes, checklists and subtasks, snoozing, sorting and filtering, a Pomodoro timer linked to a task, and a fully laid-out Board, while Home's search became an overlay on every page.

### Highlights

- **Time and capacity (`v0.9.1`, `v0.9.2`)** — an estimate on every task, a **Fits today?** bar that weighs today's planned work against the free time left in your work day, a free-time bar and a nudge toward the next task on Home, and once today is clear a nudge toward an upcoming one
- **Notes and subtasks (`v0.9.3`)** — free-text notes, checklists, and child tasks nested one level deep, with a subtask count on the card and expandable cards in List and Board
- **Snooze (`v0.9.4`)** — hide a task until a later date or to Someday, with a collapsed Snoozed section, tasks that wake on their own at midnight, and snoozing from the command bar
- **Focus on a task (`v0.9.5`)** — a **Focusing on** picker under the Pomodoro timer (or drag a card onto it), focus time logged per task, and a focus-by-task chart on The Orbit
- **Sort and filter (`v0.9.6`, `v0.9.7`)** — a **Sort & Filter** button for List and Board, and completed tasks tucked behind a **Show N completed** button
- **A fully laid-out Board (`v0.9.8`, `v0.9.9`)** — drag cards between columns to change their category or complete them, every category its own column, and an end time that follows the start time
- **Search and glass (`v0.9.10`, `v0.9.11`)** — the search bar is an overlay on every page in the open page's theme, and the loading and login screens sit on glass over The Orbit's black hole
- **Completion animations and the Board card redesign (`v0.10.0`)** — detailed below

### Added

- **Ticking a task plays an animation first.** On The Engine's List and Board:
  - The checkbox fills with a springy pop and the check mark draws itself in. Unticking undraws it, a little faster.
  - The name is struck through from left to right, and the line pulls back the other way when you reopen the task.
  - The card dims to half strength as it completes.
- **A short pause so you can see it.** The change is saved about a half second after you tick (a quarter second when reopening), so the animation shows before the card moves. Click again during the pause and the tick is cancelled; nothing is saved. If you switch views mid-pause, the change is saved then rather than lost.
- **The card then leaves.** In the List, a completed card collapses away and the cards below slide up. On the Board, a ticked card flies across to the Done column.
- **Repeating tasks play it in place.** The check animates, holds, and then the card resets to its next date. The "Next due" toast is unchanged.
- **Still when motion is off.** In performance mode, or with the OS reduced-motion setting, there is no animation and no pause: the task saves at once, as before.
- `src/hooks/useCompletionHold.ts` and `src/components/views/TaskCompletion.tsx`, with tests in `useCompletionHold.test.ts` and `TaskCompletion.test.tsx`.

### Changed

- **Board cards show their details one per line,** so narrow columns stay readable. From the top: the name; the notes (one line, cut short, or in full once expanded); the start and end dates; priority and category; estimate and repeat; a snooze chip if the task is snoozed; and a **Details** line (or the subtask progress) that expands the checklist and subtasks.
- **The Board's actions moved to a footer row** along the bottom of the card, under a thin line: **Today** to reschedule an overdue task, snooze, edit and delete. Edit and delete now also appear when the card has keyboard focus.
- **Subtask rows, Home's Engine card and checklists are unchanged:** they keep their old behaviour with no animation.
- **`src/components/views/TasksPage.tsx`** carries both changes in `TaskItem`.
- **`TODO.md`:** *animations when completing and uncompleting a task* is done and removed, which clears the v0.10.0 item.

### Notes

- No database change and no migration for this release. If you are catching up from before `v0.9.1`, apply `0005_task_estimates.sql`, `0006_task_notes_subtasks.sql`, `0007_task_snooze.sql` and `0008_focus_task_title.sql` from `supabase/migrations/` in order; each is safe to run twice.

## [v0.9.11] - 2026-10-08 - Search over every page.

### Changed

- **The search bar is now an overlay on every page.** `Cmd/Ctrl + K` opens it over the current tab instead of switching to Home, and pressing it again closes it; `Alt+Shift+Space` opens it from any app. The page behind is lightly blurred and dimmed, and `Escape` or a click outside closes it. The inline bar at the top of Home is gone.
- **The overlay takes the open page's theme:** panel, border glow, selected row, keys and result icons use the page's palette (the Horizon's blues, the Engine's embers, the Orbit's ice, the Archive's amethyst, the Atmosphere's cyan, your Portal and Nebula palettes). Over the Terminal it goes monochrome: mono type, square corners, scanlines, and the glitch frame's red/cyan split on the picked row. Over The Portal the native webview is swapped for a snapshot while it is open.

## [v0.9.10] - 2026-10-08 - Loading and login on glass.

### Changed

- **The Archive's Home card now sits on a violet black hole,** a new image blurred the same way as the Horizon, Engine and Orbit cards, under the same light glass. Its amethyst-cave gradient and twinkling sparkles are gone from the card. The Archive page itself is unchanged.
- **The loading screen shows The Orbit's black hole behind a glass panel.** The backdrop is a pre-blurred copy (`public/orbit-splash.webp`) with a light blur on the page. The title, gem and loading bar take The Orbit's colours (ice, cyan and mauve).
- **The login screen matches the loading screen:** the same Orbit backdrop and glass panel, The Orbit's palette, and the crystal gem as its logo. Inputs are glass with a cyan focus ring, the **Sign in** button has a gradient, and browser autofill stays dark.
- **`CrystalGem`** is now a shared component exported from `AppSplash.tsx`, and the splash and login share the `.boot-scene` and `.boot-glass` styles defined in `index.html`.

## [v0.9.9] - 2026-10-07 - The Engine's Board, fully laid out.

### Changed

- **Drag tasks between columns on the Board to change their category.** The change is saved through the same `updateTask` the rest of the page uses. A subtask dropped on a column also leaves its parent, as before.
- **Every category is a column, empty ones included,** followed by **Overdue** and **Done**. An overdue task shows in Overdue only (as in the List), a completed one in Done only.
- **Dropping on Done completes the task** (through `completeTask`, so repeats roll on and checklists tick). **Dragging a done task onto a category reopens it** and sets that category. Done cards can now be dragged.
- **Overdue takes no drops.** A task is overdue by its dates, so there is nothing sensible to set; use **Today** on its card to reschedule it. The column shows no drop highlight while you drag over it.
- **The Pomodoro panel always sits on the right of the Board,** also on narrow screens (the List still hides it there).
- **The columns scroll left and right** inside their own area when they do not fit; the Pomodoro panel stays pinned.
- **`src/lib/boardColumns.ts`** builds the columns and plans each drop, with tests in `src/lib/boardColumns.test.ts`. `TasksPage.tsx` renders them.

## [v0.9.8] - 2026-10-07 - End time follows start time.

### Changed

- **Changing a start time moves the end time to one hour later.** Pick 9:00 AM as the start and the end becomes 10:00 AM. It applies in the task form and in the Horizon's event form (not for all-day events, which have no times).
- **Past midnight the end rolls to the next day.** A 11:30 PM start gives 12:30 AM on the following date.
- **Clearing the start time leaves the end alone,** and the end time can still be changed on its own after the start.
- **`src/lib/autoEndTime.ts`** holds the rule, with tests in `src/lib/autoEndTime.test.ts` and `src/components/views/TaskForm.test.tsx`. `TasksPage.tsx` and `CalendarPage.tsx` use it.
- **`TODO.md`:** the matching item is done and removed.

### Notes

- No database change and no migration.

## [v0.9.7] - 2026-10-07 - Completed tasks tucked away.

### Changed

- **Completed tasks are hidden in The Engine's List view.** A **Show N completed** button (check icon, chevron) at the foot of the list expands them in place, and reads **Hide N completed** while open. It is absent when there are none.
- **The Snoozed section's header is now a matching button.** It reads **Show N snoozed** / **Hide N snoozed** instead of "Snoozed (n)", sits under the completed button, and is absent when nothing is snoozed. It still appears under the Board.
- **Both buttons open and close on the same 200 ms ease as card expansion.**
- **Completed tasks always group at the bottom of the List, whatever the Sort & Filter sort order.** Under a non-default sort they used to be mixed into the list.
- **The completed group stays open across Sort & Filter changes.** It is not saved across reloads.
- **The Board is unchanged:** its Done column still shows completed tasks. The **Hide done** filter still exists; with it on, the completed button does not appear.
- **`src/components/views/TasksPage.tsx`** carries the change; `src/components/views/TasksSnooze.test.tsx` is updated to match.
- **`TODO.md`:** the matching item is done and removed.

### Notes

- No database change and no migration.

## [v0.9.6] - 2026-10-07 - Sort and filter The Engine.

### Added

- **A "Sort & Filter" button right of Categories on The Engine's toolbar** (`src/components/views/TaskViewMenu.tsx`, mounted in `TasksPage.tsx`). It opens a glass popover on the same animated `Popup` as the themed selects (fade and scale on open and close). It closes on an outside click or Escape; with a themed select open inside it, Escape closes the select first. The button shows the active sort ("· Name ↓") when it is not the default, and a badge with the number of active filters.
- **Sort keys:** Default (open before done, then priority: the old order), Due date, Start date, Priority, Estimate, Name and Created, with an ascending/descending toggle. Tasks with no estimate or no created date always sort last, in either direction.
- **Filters, combined with AND:**
  - **Name** contains (case-insensitive).
  - **Category** and **Priority**, each a multi-select of chips.
  - **Estimate** in minutes with ≤, ≥ or =. While it is active, tasks with no estimate are left out.
  - **Due:** Any, Today, This week (Mon–Sun), Overdue, or a Custom from–to range. A repeating task counts when one of its occurrences falls in the range.
  - **Status:** Hide done, Has checklist, Has notes, Has subtasks.
  - A **Reset** link clears the filters and keeps the sort.
- **Both views.** The sort and filters apply to List and Board. The Overdue group stays pinned on top: oldest first under the Default sort, otherwise in the chosen sort. The Snoozed section is not affected. Filters look at top-level tasks only, and a parent that matches keeps all its subtasks.
- **An empty state** when the filters hide every task: "No tasks match the filters. Reset filters".
- **Remembered per device** in `localStorage` under `crystal-os-task-view`.
- `src/lib/taskView.ts` (the pure sort and filter logic, the persisted store and the `useTaskView` hook), `src/components/views/TaskViewMenu.tsx`, and their tests.

### Changed

- **`Popup` in `src/components/ui/field-controls.tsx` carries a `data-popup` attribute**, so a popover that hosts other themed controls can ignore clicks inside their portalled panels instead of closing.
- **`src/components/views/TasksPage.tsx`** orders and filters tasks through `taskView.ts` for both List and Board.
- **Changing the sort or a filter fades the list out and back in (150 ms each way), swapping it in between**, with no per-card animations. In performance mode, or with the OS reduced-motion setting, it swaps at once. Leaving cards used to hold their space during their exit, then the rest slid up while new ones slid in, which read as a bounce. Task cards also fade in and out on a short tween now, instead of framer's default spring, which overshot.
- **`TODO.md`:** *task list sort/filter button* is done and removed.

### Notes

- No database change and no migration: the sort and filters live on the device only.
- Tests: `src/lib/taskView.test.ts` (sorting, each filter, combining, the persisted store) and `src/components/views/TaskViewMenu.test.tsx` (the button, popover and Escape handling). All 778 tests pass.

## [v0.9.5] - 2026-10-07 - Pomodoro linked to a task.

### Added

- **A "Focusing on" task picker under Start and Reset** (`src/components/views/PomodoroTask.tsx`, mounted in `PomodoroTimer.tsx`). It is a themed, searchable combobox (`ThemedCombobox` from `field-controls`) listing open, non-snoozed tasks, overdue and today first, then by date, priority and name, each with an Overdue, Today or date hint, plus **No task**. It follows the page theme (the Engine palette).
- **Drag a task onto the timer.** The picker is also a drop target: drag a task card from The Engine's List or Board onto it to link it. It lights with a primary ring and reads "Drop to focus on this task".
- **The link follows the task list** (`reconcileFocusTask` and `focusTaskOptions` in `src/lib/focusTask.ts`, wired in `src/contexts/AppContext.tsx`). Completing the linked task (including a repeating task rolling to its next date) or deleting it logs its share and unlinks it, and the timer keeps running unlinked. Renaming it updates the name shown and logged. Changes made from the tray or another device count too. Signing out clears the link.
- **Focus mode mutes The Portal.** While a focus phase is running (not paused, not on a break), Portal unread badges are hidden in the sidebar and in the Portal navbar, and Portal desktop notifications are suppressed. Badges keep updating underneath and reappear on pause, Reset or a break. `useFocusMuted` in `src/hooks/usePomodoro.ts`.
- **Focus by task on The Orbit** (`src/components/views/orbit/FocusPie.tsx`). A donut chart under the daily Focus bars in the Focus card, with a legend. There is a slice per task, largest first; past 7 tasks the rest fold into **Other** (an 8th task alone is shown on its own rather than as an Other of one), and unlinked focus is a muted **No task** slice. Hovering a slice or legend row lifts it, dims the others and shows its percent and name in the ring's center; the slice opens a themed Orbit glass tooltip with its time, share of focus and session count, and for Other the list of folded tasks. Styles are `.orbit-pie*` in `src/index.css`.
- **The Orbit's markdown export** gains a "### By task" list in its Focus section, such as "- Write report: 30 min (75%)".
- `supabase/migrations/0008_focus_task_title.sql`, `src/lib/focusTask.ts` (unit-tested) and `src/components/views/PomodoroTask.tsx`.

### Changed

- **The Pomodoro state carries a task.** `task: {id, title} | null` is kept across focus and break phases. `src/lib/pomodoro.ts` gains `setTask`, `unlinkTask`, `renameTask` and `selectFocusMuted`.
- **Changing the task mid-focus splits the run.** The time so far is logged to the old task (when it is at least 1 minute, the same rule as Reset) and the clock keeps running for the new one.
- **`FocusSession` carries `taskId` and `taskTitle`.** Focus runs are saved with `task_id` and `task_title` in `focus_sessions`. Before migration 0008 the insert retries without `task_title` (the run is linked by id only), and The Orbit's history fetch (`src/hooks/useOrbitReview.ts`) falls back to selecting without it.
- **Focus time is grouped by task** in `focusByTask` in `src/lib/orbitReview.ts`: by task id, or by the saved title once the task is deleted, labelled with the latest title.
- **Portal notifications respect focus mode.** `src/lib/notifications.ts` skips Portal toasts while focus mode is muting the Portal.
- **`TODO.md`:** *Pomodoro linked to a task* is done and removed.

### Fixed

- **Drag and drop in the desktop app (Windows).** The main window in `src-tauri/tauri.conf.json` now sets `"dragDropEnabled": false`. Tauri's native file-drop handler had been intercepting HTML5 drag and drop, so drop targets showed a blocked cursor.

### Notes

- **Apply `supabase/migrations/0008_focus_task_title.sql`** in the Supabase SQL Editor. It adds `focus_sessions.task_title` (text) and an index on `focus_sessions(task_id)`, and is safe to run twice. `focus_sessions.task_id` has existed since 0003 but was never filled. Until the migration is applied, focus still saves: a linked run is stored by task id only, and the per-task breakdown names it from the task list while the task exists.
- Tests: `src/lib/pomodoro.test.ts` (linked task, splits, unlink, rename, focus muted), `src/lib/focusTask.test.ts`, `src/lib/orbitReview.test.ts` (focus by task and the export), `src/components/views/PomodoroTask.test.tsx`, and an updated `notifications.test.ts`. All 762 tests pass.

## [v0.9.4] - 2026-10-07 - Snooze tasks, and a Someday bucket.

### Added

- **Snooze button on Engine cards.** An alarm clock icon on each open, top-level task, to the right of the expand/collapse chevron and left of edit and delete. It opens a themed popover with **Tomorrow**, **This weekend** (the coming Saturday, or next week's when today is a Saturday or Sunday), **Next week** (the coming Monday), **Next month** (the same day, clamped to the end of a shorter month), **Pick a date…** (a calendar from tomorrow onward) and **Someday** (no date). Each preset shows the date it picks.
- **Snoozed tasks are hidden, not rescheduled.** A snoozed task keeps its own start and end dates and stays out of sight until the start of the snooze day on the device clock, or indefinitely for Someday. While hidden it is left out of The Engine's List and Board, Home's Engine card and its nudges, the **Fits today?** bar, and due-time notifications. It has no overdue state while snoozed; when it wakes it returns as normal, overdue if its due date has already passed.
- **A collapsed Snoozed section** at the bottom of both List and Board, headed "Snoozed (n)". It opens and closes on the same 200 ms ease as card expansion. Dated snoozes come first, soonest first, followed by a **Someday** group. Snoozed cards show an "Until Mon, Oct 12" or "Someday" chip (click it to change the snooze) and an **Unsnooze** button where the snooze button was.
- **Tasks wake on their own.** Today's date updates at local midnight and when the window regains focus (`useToday` in `src/hooks/useToday.ts`), so a task that wakes overnight is back on the list without a reload.
- **Snooze from the command bar.** Searching for a task offers **Snooze "…"…**, then the presets and Someday (no date picker here), or **Unsnooze "…"** when it is already snoozed.
- `supabase/migrations/0007_task_snooze.sql`, `src/lib/snooze.ts` (unit-tested) and `src/components/views/TaskSnooze.tsx`.

### Changed

- **Child tasks follow their parent.** A child cannot be snoozed on its own; it is hidden and shown exactly when its parent is.
- **Completed tasks cannot be snoozed**, and completing a snoozed task clears its snooze. So does an "after completion" repeat moving on to its next date.
- **The command bar's task group is now "Task actions"**, renamed from "Subtasks" since it holds snoozing as well.
- **`Task` carries optional `snoozedUntil` and `someday`.** `updateTask` clears them when the keys are present and undefined, and, like `estimateMinutes`, only sends the columns for tasks that are or were snoozed, so a database without migration 0007 still saves everything else. `todaysOpenTasks` in `src/lib/capacity.ts` and `taskDueAlerts` in `src/lib/notifications.ts` skip snoozed tasks.
- **`Popup`, `usePopupPosition` and `useDismiss` are exported from `src/components/ui/field-controls.tsx`**, so the snooze popover shares the form pickers' look. `usePopupPosition` takes an optional `remeasureKey`.
- **`TODO.md`:** *Snooze / defer tasks* is done and removed.

### Notes

- **Apply `supabase/migrations/0007_task_snooze.sql`** in the Supabase SQL Editor. It adds `tasks.snoozed_until` (a date) and `tasks.someday` (boolean, not null, default false), and is safe to run twice. Until it is applied, snoozing a task fails; the app only sends these columns for tasks that are or were snoozed, so everything else saves as before.
- Tests: `src/lib/snooze.test.ts`, `src/components/views/TasksSnooze.test.tsx`, and snooze cases in `capacity.test.ts` and `notifications.test.ts`.

## [v0.9.3] - 2026-10-05 - Notes and subtasks on tasks.

### Added

- **Notes on tasks.** The task form has a **Notes** box for free text (up to 10,000 characters). Cards with notes show a note icon, and an expanded card shows the notes in full.
- **Checklists.** Each task can carry a checklist. In the task form and on an expanded card: type in **Add checklist item** and press Enter, tick an item, click its text to rename it, drag its grip to reorder, or delete it with the X. Stored on the task as JSON.
- **Child tasks.** Any task can be nested under another, one level deep (a child cannot have children, and a task with children cannot be nested). Three ways in: the **Subtask of** picker in the task form, dragging a card onto another card in List or Board (the card that would take it lights up), or searching for the task in the command bar and choosing **Make "…" a subtask of…**, then the parent. Three ways out: **Subtask of → None**, the move-to-top-level button on the child's row, or dragging it out of its parent onto the list or a Board column (also **Move "…" to top level** in the command bar).
- **Subtask count on cards.** "+3 subtasks" counts open checklist items and open child tasks together, and turns green as "All 4 done" once none are open. Shown in The Engine's List and Board and on Home's Engine card.
- **Expandable cards.** Click a task's name or its chevron in The Engine to show its notes, checklist and child tasks inline. Child tasks can be ticked, edited and moved to the top level from there. The details slide open and closed on a 200 ms ease with no spring, and the cards below glide along on the same ease (the card animates its position only, so its content never stretches).
- `supabase/migrations/0006_task_notes_subtasks.sql`, `src/lib/subtasks.ts` (unit-tested) and `src/components/views/TaskSubtasks.tsx`.

### Changed

- **Child tasks show inside their parent only.** The Engine's List and Board and Home's Engine card (today's tasks, upcoming tasks and the nudges) list top-level tasks; the **Fits today?** bar still counts every task's own estimate on its own date, children included, with no rollup.
- **Completing a parent completes its subtasks.** It ticks the checklist and completes each open child task (which records them in The Orbit). The parent never completes itself when its last subtask is done. A repeat that moves on when done starts its checklist over, unticked.
- **Deleting a parent keeps its children**, moved back to the top level (`on delete set null`).
- **`Task` carries optional `notes`, `checklist` and `parentId`.** `updateTask` clears each when its key is present and undefined, and, like `estimateMinutes`, never sends a column a task has never used, so a database without migration 0006 still saves everything else.
- **The task form scrolls** when it is taller than the window.
- **`TODO.md`:** *Task notes and subtasks* is done and removed.

## [v0.9.2] - 2026-10-05 - A next step once today is done.

### Added

- **Home's Engine card nudges toward upcoming tasks once today is clear.** When every task for today is done (or none was due), the card keeps its free-time bar and the line under it offers the first upcoming task that fits the free time, in the card's own upcoming order: highest priority first, then earliest date. Like the nudge for today's tasks, it takes the first task whose estimate fits, or else the first without an estimate, and shows nothing once the day's free time is gone. Four wordings, picked by the task, the day and the hour ("Today's clear. Get a head start on Taxes?", "All done for today. Taxes is up on Thu.", "3h free and nothing due. Start on Taxes early?", and for estimated tasks "Today's done. Taxes (1h) would fit now."). `suggestUpcomingTask` in `src/lib/capacity.ts`, unit-tested.

## [v0.9.1] - 2026-10-05 - Time estimates, and whether today's work fits the day.

### Added

- **Time estimates on tasks.** The task form has an **Estimate** row: chips for 15m, 30m, 1h, 2h and 4h (tap the lit one again to clear it) and a minutes box for anything else, from 1 to 1440. An estimate is effort, not scheduling: start and end still say when a task is due. Stored in the new `tasks.estimate_minutes` column.
- **Fits today? on The Engine.** A card at the top of the task list weighs today's planned work against today's free time (`todayCapacity` in `src/lib/capacity.ts`, fed by `useTodayCapacity`).
  - Planned: the estimates of today's open tasks, repeats included; overdue tasks are left out. Tasks without an estimate add nothing and are counted instead ("2 tasks without an estimate").
  - Free: the work window from now until it ends, minus the timed events in the Google calendar picked in The Horizon. Overlapping events count once, events crossing midnight are clipped to today, and all-day events are ignored. Without a connected calendar, free time is the window alone and the card says so.
  - The verdict reads "Fits · 1h 20m spare", "Just fits" or "Over by 45m". The bar is green while the work fits, amber past 85% of free time, and red once it is over, with the part that does not fit striped. It updates every minute on the device clock.
- **Estimates on task cards.** Each task in The Engine's list and board shows its estimate after the priority, repeat and category ("Med Learning 3h", with a clock icon). Tasks without one show nothing extra.
- **Free time on Home's Engine card**, under the open-task count while today has open tasks. The bar is what is left of the work day: the pale part is free time (events take the rest) and today's planned work sits over it in green, amber or red. Under it, "3h 50m free · 2h 30m planned · Fits · 1h 20m spare · 1 unestimated", then a nudge toward the next task: the most pressing open task whose estimate fits the free time, or else the first without an estimate. The nudge has six wordings ("Want to start Write report?", "3h 50m free. How about Write report?", "Next up: Write report. Ready when you are.", "Good moment to knock out Write report.", and for estimated tasks "Write report takes about 1h. It fits, want to start?" and "You have time for Write report (1h). Go?"), picked by the task, the day and the hour, so it holds for an hour and changes through the day. No nudge once the day's free time is gone (`suggestNextTask` in `src/lib/capacity.ts`).
- **Settings → The Engine.** **Work day starts** and **Work day ends** (9 AM and 5 PM by default, quarter-hour steps), saved per device in `localStorage` (`crystal-os-capacity`). A window that does not end after it starts is refused with a toast.
- `supabase/migrations/0005_task_estimates.sql`, `src/lib/capacity.ts` and `src/lib/capacitySettings.ts` (both unit-tested), `src/hooks/useTodayCapacity.ts` and `src/components/views/CapacityBar.tsx`.

### Changed

- **`Task` carries an optional `estimateMinutes`.** `updateTask` clears it when the key is present and undefined, as it does for `repeat`.
- **`TODO.md`:** *Engine: time estimates and capacity* is done and removed.

### Fixed

- **The Categories dialog flickered again on desktop** (The Engine and The Vault). The card scaled in on Motion's default spring, which overshoots, and when it settled Motion reset the transform, so WebView2 dropped the card's compositor layer and re-rasterised its blur in a visible flash. It now runs the same short 180 ms tween as the Horizon day panel and keeps its layer (`will-change`), in `CategoryManager.tsx`.

### Notes

- **Apply `supabase/migrations/0005_task_estimates.sql`** in the Supabase SQL Editor. It is safe to run twice. Until it is applied, saving a task with an estimate fails; the app only sends `estimate_minutes` for tasks that have one, so everything else saves as before.
- The capacity bar reuses the Home Horizon card's cached query for today's events, so it adds no calendar requests. On desktop it only asks for calendar status once the calendar has been connected, as the Horizon card does, so it never starts the sidecar on its own.

## [v0.9.0] - 2026-10-04 - Daily Rhythm (Release Summary)

*This release rounds out The Atmosphere: the Air Quality Health Index from the nearest Environment Canada station, the UV index with advice, and a daylight bar that says how much of the day is left and how fast the days are changing.*

It also caps the development arc from `v0.8.0` through `v0.8.14`. Over that period Crystal OS gained a place to look back (The Orbit's weekly and monthly reviews, a Today card and a habit tracker), ways to reach you outside the window (native notifications and weather nudges), saves that survive a lost connection, a release pipeline with in-place updates, and several passes that took work out of startup, re-renders and background loops.

### Highlights

- **The Orbit (`v0.8.0`, `v0.8.1`, `v0.8.10`)** — weekly and monthly reviews of tasks, focus, money, notes and trends with a vault export, a Today card that writes focus, mood and a reflection into the daily note, and habits with streaks, a day grid and their own review card
- **Reminders and nudges (`v0.8.13`, `v0.8.14`)** — desktop toasts for task due times, calendar events, Pomodoro phases and new Portal messages, with Settings → Notifications and Do Not Disturb; a one-line weather nudge on Home for rain, snow, ice, cold and heat
- **Weather that knows where you are (`v0.8.11`, `v0.9.0`)** — **Use my location** in the city picker, then air quality, UV and daylight on The Atmosphere
- **Offline queue (`v0.8.12`)** — task and transaction changes made without a connection are kept on the device and replayed in order, with ids made on the device so offline rows can be edited before they reach the server
- **Shipping it (`v0.8.2`, `v0.8.3`, `v0.8.5`)** — **Check for updates** in Settings with signed in-place installs, `npm run build:release`, CI and a tag-driven release workflow, `docs/PRIVACY.md`, and a cleared-down dependency tree
- **Performance (`v0.8.4`–`v0.8.9`)** — the sidebar expands over the page, backdrops stay mounted between tabs, capped animation loops sleep between frames, a faster Archive, UI state out of `AppContext`, a startup bundle down from 1,197 KB to 807 KB, plain-SVG Financials charts, and a sidecar that starts on first use
- **Air, UV and daylight (`v0.9.0`)** — detailed below

### Added

- **Air Quality card on The Atmosphere.** The Air Quality Health Index from the Environment Canada AQHI station nearest the chosen city (`useAirQuality` in `src/hooks/useAirQuality.ts`), refreshed every 20 minutes.
  - Reading: the latest hourly value as a whole number (10+ above 10), its risk band in colour (1–3 low, 4–6 moderate, 7–10 high, above 10 very high) and the advice for the general public, over a ten-step scale.
  - Forecast: the highest hour of the station's newest forecast run in the next 24 hours ("Next 24 h: up to 3 (low risk) around 10 PM"). Older runs are ignored, and a station with no forecast still shows its reading.
  - Source: the station's name, its distance and the time it was measured. Stations are found with one `aqhi-observations-realtime` request (`latest=true`, a box around the city's point); only one within 75 km counts, so small and northern locations say there is no station nearby instead of borrowing a far city's air.
- **UV Index card.** The forecast's UV index for the next daytime period ("Today's max", or tomorrow's after dark, since night periods have none) with its band (0–2 low, 3–5 moderate, 6–7 high, 8–10 very high, 11+ extreme) and advice, the current hour's value when the hourly forecast has one, and the hour it peaks (`uvOutlook` in `src/lib/airQuality.ts`).
- **Daylight bar in Sun & Moon.** By day, how much daylight is left and how far through the day it is; by night, the time to sunrise and how far through the night (`daylightState` in `src/lib/daylight.ts`). Beside it, how much longer or shorter today is than yesterday ("2m 59s shorter than yesterday"), from the city's point and the sunrise equation (`dayLengthChangeSeconds`), so it needs no extra request. It updates every minute on the device clock.
- `src/lib/airQuality.ts` (AQHI and UV bands, nearest station, forecast run and peak, UV outlook) and `src/lib/daylight.ts`, both unit-tested, and `src/components/views/weather/AirSunCards.tsx` for the three new pieces.

### Changed

- **The Atmosphere's detail cards are a 2 × 2 grid:** Air Quality, UV Index, Sun & Moon, Wind Details.
- **`WeatherData` carries the city's `lat` and `lon`** (null if the feed has no point), and each `ForecastPeriod` a numeric `uvIndex` beside the existing `uv` text. `parseWeatherData` is exported for tests.
- **Dependencies:** `tauri` 2.11.3 → 2.12.1, `@tauri-apps/api` 2.11.1 → 2.12.1, `tauri-build` 2.6.3 → 2.7.1, `tauri-plugin-notification` pinned to 2.5.1, and the WebView2 bindings `webview2-com` 0.38 → 0.39 and `windows` 0.61 → 0.62 to match wry.
- **`TODO.md`:** *Atmosphere: AQHI, UV, sunrise / sunset* is done and removed. v0.10.0 is now the Engine update (time estimates, notes and subtasks, snooze, Pomodoro per task), and the Vault and Plaid overhaul moves to v0.11.0.

### Notes

- The CSP needs no change: air quality comes from `api.weather.gc.ca`, which `connect-src` already allows. `docs/PRIVACY.md` lists what the AQHI requests send.
- Budget alerts, mentioned under v0.8.14 as coming in v0.9.0, now come with **Vault: budgets** in v0.11.0.

## [v0.8.14] - 2026-10-04

Reminders that reach you outside the window.

### Added

- **Native notifications.** Desktop toasts (through `tauri-plugin-notification`; the browser's Notification API on the web) when an open task reaches its end time, including each repeat; before each timed event in the Google calendar picked in The Horizon (30 minutes by default); when a Pomodoro focus session or break runs out; and when a Portal app's unread count goes up while Crystal OS is not focused. Task due times are still announced up to 10 minutes late, and an event reminder still shows if the app opens inside its window, with the time actually left. Each reminder is shown once, even across a restart. The planning lives in `src/lib/notifications.ts`; `NotificationScheduler` checks tasks and events every 30 seconds while signed in, and fetches the next 50 hours of events every 10 minutes, window hidden or not.
- **Settings → Notifications.** A switch for task due times, calendar reminders, Pomodoro and Portal messages, the minutes before an event to remind (0 to 1440), a **Do Not Disturb** switch that silences everything without changing the others, and **Send test**.
- **Portal: Notify on new messages.** A per-app switch in each pill's right-click menu, on by default. The unread count an app opens with sets its baseline and is not announced.

### Fixed

- **Hourly forecast boxes respond to the pointer.** Each hour on The Atmosphere now highlights on hover and keyboard focus, and shows a tooltip with the condition, temperature, feels-like, chance of precipitation, wind direction and speed, and UV when known.

### Notes

- Budget alerts are not included: there are no budgets yet. They will come with **Vault: budgets** in v0.9.0.

## [v0.8.13] - 2026-10-04

Weather that tells you what to do about it.

### Added

- **Weather nudges on The Pulse.** The Home weather box gains a third line, under the condition and city, when the hourly forecast is worth acting on: rain, snow, freezing rain or thunderstorms starting within 12 hours ("Rain from 4 PM, take an umbrella", "Freezing rain from 9 PM, roads may be icy"), or when rain already falling will stop ("Rain until 6 PM"); a windchill or temperature of −20 °C or below within 24 hours ("−23 °C windchill tomorrow morning"); or 30 °C or above ("Up to 33 °C this afternoon, drink water"). "Chance of …" hours count from 40%. Freezing rain and thunderstorms win over cold, cold over rain or snow, and those over heat; when nothing applies the line is not shown. The rules live in `src/lib/weatherNudge.ts`.

### Changed

- **Bigger weather icon on Home.** The condition icon in the Home weather box goes from 24 px to 32 px, and its loading skeleton grows to match.

## [v0.8.12] - 2026-10-04

Saves that wait out a lost connection.

### Added

- **Offline queue for tasks and transactions.** Adding, editing, completing or deleting a task or transaction while Supabase can't be reached no longer fails the save. The change shows up at once and is kept on this device (in `localStorage`, per account) with a "Saved on this device" notice, then replayed in order when the browser comes back online, every 30 s while anything is waiting, and on the next sign-in or app start. "Synced N offline changes" confirms the replay. A write the server rejects during replay is reported and dropped; the rest still go through. Ticking a task off offline also queues its Orbit history row, and unticking it before it is sent simply drops that row. A write is queued when there is no network, when the request gets no answer, or on a 401, 408, 429, 502, 503 or 504; other errors are reported as before.

### Changed

- **Task, transaction and completion ids are made on the device.** Inserts send a `crypto.randomUUID()` id (and tasks their `created_at`, completions their `completed_at`) instead of reading the row back, so a row added offline keeps the same id once it reaches the server and can be edited or deleted before then. Replaying an insert that had already landed (duplicate key) counts as sent. While anything is queued, new writes queue behind it, so an edit never reaches the server before the row it edits. Queued edits are laid over a fresh load, so they stay on screen until they are sent. The queue logic is in `src/lib/offlineQueue.ts`.

## [v0.8.11] - 2026-10-04

Pick the weather city from where you are.

### Added

- **Use my location in the city picker.** The weather city picker has a **Use my location** row above the list. It asks the system for a rough position (Windows Location on desktop, the browser's permission prompt on the web) and switches to the nearest Environment Canada city page location, which the Home box and the Living Sky follow as with any other pick. While it looks, the row says "Finding your location…". If location access is off, the request takes over 15 s, or no location is within 100 km (outside Canada, say), the row explains why and the city stays as it was. The position is used once and is never stored or sent; only the chosen location's id is saved, as before.

### Changed

- **The city list now carries each location's coordinates.** It is fetched with its points (about 150 KB instead of 118 KB, still once per session) so the nearest location can be found without another request. `ThemedCombobox` takes an optional `header` rendered between the search box and the list.

## [v0.8.10] - 2026-10-04

A habit tracker in The Orbit.

### Added

- **Habits in the Today card.** Below the focus, mood and reflection form, each habit is a chip with its colour; tapping it ticks it off for today (only today can be changed) and saves at once, putting the tick back if the save fails. Hovering a chip shows its streak. Streaks count consecutive days, and today stays open until it ends: an unticked today keeps yesterday's streak instead of dropping to 0.
- **A day grid that follows the Weekly/Monthly switch.** Weekly shows this week as seven cells, Monday first; Monthly shows this month as a calendar. Each day is lit in the Orbit's ice and mauve by the share of that day's habits done, with the count inside. Hovering a day shows the date, `done/total`, and the first three habits done with their colours, then **+N more**. Today is outlined and days still to come are dashed. A day's total only counts habits that existed then.
- **The habit manager.** The gear in the Habits header opens an Orbit-glass dialog to add a habit (up to 40 characters), rename one in place, change its colour (nine presets from the Orbit palette, or any hex), drag it by the grip to reorder (or use the arrow keys on the grip), and remove it. Removing archives the habit after a confirmation: it leaves the Today card, and its check-offs still count in reviews of the periods it was tracked in.
- **A Habits card in weekly and monthly reviews.** Each habit active in the period, in manager order: days done out of the days it was active (up to today for a period still running), the rate as a bar in its colour, the longest streak inside the period, and the streak on the period's last day (or today). The card shows the overall share of habit days done, and has an optional **Habit note** for finished periods. It is left out when no habit was active.
- **Habit completion in Trends**, against the last period and the 4-week or 3-month average, when there are habits.
- **Habits in the exported review.** A `habits_completion` frontmatter field and a `## Habits` section with a table per habit and the note under `### Note`. Auto-export writes the section without a note.

### Database

- **Run [`supabase/migrations/0004_habits.sql`](supabase/migrations/0004_habits.sql)** in the Supabase SQL Editor. It adds `habits` (name, colour, position, `archived_at`) and `habit_checks` (one row per habit per local day, unique on `habit_id, day`), with indexes and the usual own-rows RLS; a check can only point at one of your own habits. It is safe to run twice. Until it is applied the Today card says so and reviews leave habits out; everything else works.

## [v0.8.9] - 2026-10-04

A smaller startup bundle, less work at launch, and no sidecar until something needs it.

### Changed

- **The startup JavaScript is down from 1,197 KB to 807 KB (371 KB to 255 KB gzipped).** The Nebula, Portal and Terminal pages are lazy chunks like every other view (`src/lib/viewLoader.ts`), which takes `react-markdown`, `remark-gfm` and the chat UI out of the entry chunk. Their background work stays eager: the harness, Portal and terminal stores are still imported by `Index.tsx`, and the shells and agents run in Rust. React (with the router) and Supabase are split into `react` and `supabase` vendor chunks (`build.rollupOptions.output.manualChunks`), preloaded beside the entry chunk, so their file names only change when the dependency does.
- **framer-motion loads its animation code after the first render.** Components use the slim `m` component, and `App.tsx` wraps the app in `<LazyMotion>` with the `domMax` features in their own chunk (`src/lib/motionFeatures.ts`, about 82 KB). `domMax` rather than `domAnimation`, because the nav indicator, the transaction list and the Home grid use layout animations. framer-motion has no vendor chunk of its own: one would have pulled those features back into startup.
- **Only the views you use are fetched ahead.** `preloadViews()` fetched every view chunk about 2 s after start, Financials and its charts included. Each opened tab is now counted (`crystal-os:tab-visits` in `localStorage`), and after startup the three most visited views are fetched one at a time, at the first idle moment 1.5 s after Home has mounted. A fresh install fetches the Engine and the Horizon. Performance mode still fetches nothing ahead.
- **The Financials charts are plain SVG.** Recharts was 400 KB of the 419 KB Financials chunk, for three charts. The cash flow areas, spending donut and savings line are now drawn by `src/components/views/financials/FinanceCharts.tsx`, from scales, round axis ticks, monotone curves and donut arcs in `src/lib/chartGeometry.ts`; the chunk is 15 KB. They keep the same colours, hover tooltips and 900 ms entrance (a CSS wipe and sweep, skipped in performance mode and with reduced motion), and each chart now has a text alternative for screen readers. The donut starts at twelve o'clock and runs clockwise. `recharts` is removed from the dependencies.
- **The desktop sidecar starts on the first `/api/*` request instead of at launch.** The 93 MB `crystal-api` executable started with the app even though the desktop vault is read natively and only the calendar uses it. `apiRequest` now calls the new `sidecar_ensure` command (`src-tauri/src/sidecar.rs`) first, which starts the sidecar if it is not running and returns once its port accepts connections (or fails after 15 s with a 503 the view shows). A request that cannot connect makes the next one check again, so a sidecar that exited is restarted. The Home calendar card only asks for the calendar's status once the calendar has been connected (remembered as `crystal-os:calendar-connected`), so a session that never opens the Horizon never starts the sidecar. `dev:desktop` and the web app are unchanged.

## [v0.8.8] - 2026-10-04

Fewer re-renders from global state.

### Changed

- **`AppContext` no longer holds UI state.** Tasks, transactions, categories and the transient UI flags (`quickAddDraft`, `showQuickAdd`, `showTaskForm`, `selectedNotePath`, …) shared one context value, so typing in the palette or opening a form re-rendered all 20 `useApp()` consumers, including the whole current view. The UI flags now live in a `useSyncExternalStore` store (`src/lib/appUi.ts`, like `perfSettings`); components read one field with `useAppUi(selector)` and call the setters on `appUi` directly, so a change re-renders only the components reading that field. The task and transaction forms each subscribe to their own flags (`TaskFormOverlay` and `TransactionFormOverlay` in `Index.tsx`), and Quick Add reads the palette draft once when it opens instead of subscribing to it.
- **Tasks and transactions live in the React Query cache.** `AppProvider` still loads them in pages and writes every change, but into `["app", …]` keys with `setQueryData` instead of `useState`. Views read them through `useTasks(select)`, `useTransactions(select)`, `useTaskCategories()`, `useFinancialCategories()` and `useAppLoading()`; structural sharing keeps a selected slice's reference when an edit does not change it, so the component skips the render. The Home Engine card selects today's and upcoming tasks, the Vault sticker this month's totals, and the Financials charts their series, so renaming an old transaction or editing a task the card does not show re-renders none of them. The writes are on `useAppActions()`, whose value never changes after mount. `useApp()` is gone.
- **Task rows are memoised.** An edit replaces only that task's object, so the other `TaskItem`s in the list and Kanban skip the render.
- Signing out clears the `["app"]` keys and closes any open form, so the next session never starts with the last one's data or dialogs.

## [v0.8.7] - 2026-10-04

A faster Archive: searching, filtering and reading the vault.

### Changed

- **Search and tag filters no longer walk the vault.** On desktop, `useVaultNotes` keyed its query on the search text and tag, so each debounced keystroke and tag click ran `list_vault` (a directory walk plus a `stat` per file) before filtering. Every caller now shares one listing under `["vault", "notes"]` and filters it with `select` (`useVault.ts`). The web app still asks `/api/obsidian/notes` per query.
- **Search runs over a prepared index.** `buildVaultIndex` (`vaultCore.ts`) strips and lowercases each note's body, title, tags and path once per listing, and counts the tag list once, so a keystroke is a scan of plain strings instead of re-running the markdown-stripping regexes over every note. Entries are kept per note object, and the desktop listing reuses the object of every unchanged file, so a rebuild after one edit re-indexes only that note. `searchNotes` and `queryNotes` keep their signatures for the Node middleware.
- **The open note no longer re-parses while you type in the search box.** Wikilinks resolve through a map built once per listing (`src/lib/wikilinks.ts`) instead of a scan of every note per link, the resolved body is memoised on the note's content, and the markdown renders in a memoised component. Wikilinks now resolve against the whole vault, not only the notes the current search or tag shows.
- **Note rows and the tag cloud are memoised.** `NoteRow` takes the path handler directly instead of a new closure per render, and relative dates are computed once per list. The tag cloud is its own memoised component with a stable toggle.
- **Short lists stagger in only when the list first appears.** Rows that a search or tag filter brings in afterwards show at once instead of replaying the framer-motion entrance.
- **A vault file change refetches only what changed.** `useVaultLiveUpdates` invalidated every `["vault"]` query, so one Obsidian autosave refetched each cached search, every open note and the vault status. It now invalidates the listing and the changed notes' paths, and everything only when the vault folder disappears.

## [v0.8.6] - 2026-10-04

Fewer background wake-ups.

### Changed

- **Capped backdrop loops sleep between frames.** The Nebula (30 fps), its stars (30 fps), the Atmosphere's rain and snow (30 fps), the star specks (12 fps) and the Terminal static (20 fps) ran a `requestAnimationFrame` callback on every display refresh just to skip most of them, so a 30 fps loop woke 144 times a second on a 144 Hz monitor. They now share `startFrameLoop` (`src/lib/frameLoop.ts`), which waits on a timer until a frame is nearly due and only then asks for an animation frame. Drawing still lines up with the display; each drawn frame costs two or three wake-ups instead of five on a 144 Hz monitor, and the 12 fps stars drop from five to two at 60 Hz.
- **The Pomodoro timer wakes once a second instead of four times.** It polled every 250 ms while the window was visible so the display would not skip a second. Each wake-up is now timed for the moment the shown second changes (a whole number of seconds before the deadline), so it never lags and needs no faster polling, visible or not. A late timer realigns on the next one.

## [v0.8.5] - 2026-10-04

Performance outside performance mode: expanding the sidebar and switching between pages.

### Fixed

- **v0.8.4 installers never got past the splash screen.** The release workflow built without `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (`.env.local` is not in the repo), so the bundle threw on its first line. `release.yml` now passes both from repository secrets and stops before building if either is missing. Add them under **Settings → Secrets and variables → Actions** before tagging; the README's "Publishing a release" lists them.

### Changed

- **The sidebar expands over the page instead of pushing it.** A fixed 64 px slot holds its place in the row and the panel is positioned on top, so expanding no longer re-lays out `<main>` and the current view on every frame (or refits the Terminal). The width, labels and headers follow a `data-expanded` attribute in CSS (`.sidebar-shell` in `index.css`) instead of React state and Motion springs, so hovering re-renders nothing; `SidebarButton` is memoized with a stable handler. On The Portal the slot still widens with the panel, because the app's native webview would cover an overlay (`Navigation.tsx`).
- **Page backdrops stay mounted after you leave their tab.** The current backdrop and the last one are kept, the hidden one with `visibility: hidden` on it and everything inside it (so a crystal lit by the cursor cannot show through on another page), its CSS animations paused and its loops stopped (`BackdropSlot.tsx`, `useBackdropStill` in `src/lib/backdropSlot.ts`). Flipping between two themed tabs no longer rebuilds the Nebula's WebGL context, restarts the Atmosphere's canvas or re-decodes a black-hole image. The Nebula also keeps its WebGL context when it pauses, instead of building a new one.
- **Black-hole backdrops show at once on a later visit.** Baked images are decoded before first use and remembered, so a revisit (even after the backdrop was dropped) paints the image on the first frame without the fade-in (`imageBackdrop.ts`).
- **Switching pages is a short fade with no flicker.** The old view leaves at once (no more `AnimatePresence mode="wait"`, which held the next view back about 200 ms) and the new one fades in over 400 ms. The fade used to be opacity on the view's wrapper, which cuts off the blur of every glass card inside until it ends, so cards flashed see-through and then snapped back. Now each glass card, and the content beside them, fades on its own (`ViewEnter` in `Index.tsx`, `.view-enter` in `index.css`), and only for the first moments after a switch, so content that appears later does not fade.
- **Themed glass cards are one rule with per-theme values.** The Archive, Atmosphere, Horizon and Engine set `--glass-card-*` (and `--glass-hover-*`) on their `<main>` instead of each carrying a `.x-root main .glass-card` rule set. They look the same.
- **Softer blur over moving backdrops.** Glass cards on The Archive and The Atmosphere blur 6 px instead of 12 and 14 px outside performance mode, since every card re-blurs each frame the crystals or the sky move. The panels are tinted enough that the difference is small. In performance mode the backdrop is still and the full radius comes back.

## [v0.8.4] - 2026-10-04

### Fixed

- **Sidebar icons no longer shift when it expands.** The header swapped a one-line "C" for the two-line "Crystal OS / Productivity Ecosystem", so its height changed and every icon below moved a few pixels down and back. Both headers now stay mounted in one grid cell and cross-fade, keeping the taller height in both states (`Navigation.tsx`).
- **The Engine's Categories dialog no longer flickers when it opens or closes.** The overlay faded its own opacity with the glass card inside it, and opacity on an ancestor of a `backdrop-filter` drops the blur until the fade ends, so the card flashed see-through and then snapped back. The scrim and the card now fade side by side (`CategoryManager.tsx`). The Financials page uses the same dialog.
- **Themed hover cards in The Orbit.** The focus and money chart bars, the change badges, agenda rows, names lists and vault paths (review and Today card) show a `GlassTip` in the Orbit's ice and mauve instead of the browser's `title` box. The redundant `title` on **Latest** is gone.
- **Themed hover cards on Horizon events.** In the week and day views, timed and all-day events show a `GlassTip` in the Horizon's blues with the event's time range, instead of the browser's `title` box (`TimeGrid.tsx`, new `tipColors` prop).
- **Themed hover cards in The Nebula.** The project folder, model tier, auto-mode dot, context meter, token chip, sidebar project and **New chat** buttons, token table and **Stop** button use a new `NebulaTip`, a `GlassTip` in the user's Nebula palette. The colours are read from the theme because the card renders into `<body>`, outside the page root that holds the `--nebula-*` variables. The tier and context tooltips were the default shadcn popover before.

## [v0.8.3] - 2026-10-04

No app changes: this release is about building, checking and documenting it.

### Upgrade note

The updater signing key was replaced (new public key in `plugins.updater.pubkey`, key ID `2C3267CEA2CFF4A9`). A v0.8.2 install trusts only the old key, so install v0.8.3 by hand once; updates from v0.8.3 on install in place.

### Added

- **CI** (`.github/workflows/ci.yml`). Every pull request and push to `main` runs, on a Windows runner, `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` and `cargo check --locked`. The web build comes before `cargo check` because `tauri::generate_context!` embeds `dist/`.
- **Release workflow** (`.github/workflows/release.yml`). Pushing a `v*` tag checks the tag matches `package.json`, runs the tests, builds with `npm run build:release` and creates a draft GitHub release with the installer and `latest.json`, its notes taken from this file. Publishing the draft is left to you. It needs the `TAURI_SIGNING_PRIVATE_KEY` secret (and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` if set); with `CRYSTAL_SIGN_PFX_BASE64` and `CRYSTAL_SIGN_PFX_PASSWORD` it also code-signs, and then fails rather than ship unsigned.
- **`npm run typecheck`.** `tsc --noEmit` over `tsconfig.app.json` and `tsconfig.node.json`.
- **Install section in the README** for people using the app rather than building it: where to download, the SmartScreen prompt while the installer is unsigned, first-run Supabase and `.env.local` setup, and where the program, settings and logs live.
- **`docs/PRIVACY.md`.** What is stored in Supabase, what is on disk (vault, `.env.local`, `settings.json`, Portal sessions, Nebula chats and keys, `diagnostics.log`, `localStorage`), what leaves the machine and when, and what The Nebula sends to each model provider. There is no telemetry.
- **Updater key backup note** in the README's "Publishing a release".

### Removed

- **27 unused shadcn/ui components** from the template (accordion, alert, aspect-ratio, avatar, badge, breadcrumb, card, carousel, chart, checkbox, collapsible, drawer, form, hover-card, input-otp, menubar, navigation-menu, pagination, radio-group, resizable, separator, sheet, sidebar, table, tabs, toggle, toggle-group). Nothing imported them.
- **20 dependencies only they used:** `@hookform/resolvers`, `react-hook-form`, `zod`, `embla-carousel-react`, `input-otp`, `react-resizable-panels`, `vaul`, and the Radix accordion, aspect-ratio, avatar, checkbox, collapsible, hover-card, menubar, navigation-menu, radio-group, separator, tabs, toggle and toggle-group packages.

### Security

- **`npm audit fix`** cleared 24 of 36 advisories (including the critical one and the high ones in `rollup`, `ws` and `postcss`) without major upgrades. The 12 left need breaking upgrades: `react-router-dom` 7, `vite` 8 (`esbuild`), `vitest` 5 and `tailwindcss` 4 (`braces`). All but `react-router` are build and test tooling that does not ship in the app; the `react-router` advisories cover an open redirect through `<Link>` targets with backslashes and SSR hydration, and Crystal OS renders on the client and never passes a computed path to `<Link>` or `useNavigate`.
- **`cargo audit`** finds no vulnerabilities. It warns about 7 unmaintained or unsound crates, all pulled in by Tauri: `proc-macro-error` and the `unic-*` crates at build time, and `glib`, which is only compiled on Linux.

## [v0.8.2] - 2026-10-04

### Upgrade note

This is the last version that has to be installed by hand. From here, **Settings → Install & update → Check for updates** installs newer releases in place, once a release has been published with `npm run build:release` (see the README's "Publishing a release"). The updater's private key is kept outside the repo; back it up, because without it installed copies cannot update in place.

### Added

- **Check for updates.** A new first block in Settings → Install & update. It reads `latest.json` from the newest GitHub release through `tauri-plugin-updater`; when that is newer than the running build, **Update to vX** downloads the installer with a progress bar, verifies its minisign signature against the public key in `tauri.conf.json`, and runs it in passive mode, which reopens the app when done. Before the installer starts, the sidecar, shells and agents are stopped so none of them holds a file it replaces (`stop_children` in `lib.rs`, shared with a normal quit). The webview has no updater permission of its own: it calls two app commands, `update_check` and `update_install`, and install only runs the update the last check found (`src-tauri/src/updater.rs`).
- **`npm run build:release`.** `build:desktop` plus `createUpdaterArtifacts` (`src-tauri/tauri.release.conf.json`), which signs the installer with `TAURI_SIGNING_PRIVATE_KEY`, then `scripts/updater-manifest.mjs` writes `latest.json` next to it. The notes come from the version's CHANGELOG section, and the URL uses the dotted asset name GitHub serves (`Crystal.OS_0.8.2_x64-setup.exe`).
- **Optional Windows code signing.** Every bundled binary goes through `scripts/sign-windows.mjs` (`bundle.windows.signCommand`). It signs with `signtool` when `CRYSTAL_SIGN_THUMBPRINT` (a certificate in the Windows store) or `CRYSTAL_SIGN_PFX` is set, timestamped, and otherwise leaves the build unsigned and says so. `CRYSTAL_SIGN_REQUIRED=1` turns the skip into a failure.

### Changed

- **NSIS is the only bundle target.** `targets: "all"` also built an MSI that nothing used; the Installer section already preferred the `.exe`. Builds are faster and leave one installer.
- **The npm package is named `crystal-os`** instead of the template's `vite_react_shadcn_ts`.

## [v0.8.1] - 2026-10-03

### Added

- **Today card on The Orbit.** A focus line, a mood (Rough, Low, Okay, Good, Great) and an optional one-line reflection, saved into the vault's daily note `YYYY-MM-DD.md`. The folder is whichever one your newest daily note is in, or `Daily/` when there are none (`pickDailyFolder` in `src/lib/dailyNote.ts`). The card writes only its own block, between `<!-- crystal-os:today -->` comments, and adds the `daily` tag to the frontmatter. Everything else in the note stays as it is. On open it reads the block back, so the note is the only store. Saves carry the note's mtime, so an edit made in Obsidian meanwhile is reloaded rather than overwritten (`TodayCard.tsx`).
- **"Daily review" button on the Home Orbit card.** It replaces the "The Orbit" link text, with an ice-to-mauve glass tooltip ("Log today's orbit", new `orbit` tone on `GlassTip`). It opens The Orbit with the cursor in the Today card.
- **This week (or month) so far.** The Orbit's next arrow now steps one past the latest finished review into the period still running, labelled "so far". The Reflect & export card is hidden until that period's review is ready. Clicking the Home card when no review is waiting opens this week, which is what its teaser counts (`inProgressPeriod` in `src/lib/orbitReview.ts`, `orbitStore.land`).

### Fixed

- **The Orbit showed no completed tasks.** It only showed finished periods, so on any day before Sunday 6 PM the newest review was last week. Ticks recorded since the v0.8.0 migration all fall in the current week, so they never appeared. The current week and month can now be opened (see above). Tasks completed before the migration still have no history, because `tasks` stores no completion time.
- **`0003_orbit_review.sql` had a stray backtick** in `gen_random_uuid()`, a syntax error on a fresh run. Re-running the corrected file is safe.

### Removed

- **Dead Daily Focus state.** `dailyFocus`/`setDailyFocus` and the `settings` `daily_focus` read and upsert are gone from `AppContext.tsx`. The Today card replaces them, with the vault as the store. The `settings` table is left in place.

## [v0.8.0] - 2026-10-03

### Upgrade note

Apply `supabase/migrations/0003_orbit_review.sql` in the Supabase SQL Editor, then run `npm run verify:rls` (it now checks the two new tables too). It creates `task_completions` and `focus_sessions` with the same per-user RLS as the other tables, and is safe to run more than once. Until it is applied, The Orbit shows a setup banner and counts no completions or focus time, and ticking a task off shows a "Could not record the completion" toast; everything else works. History starts when it is applied: completions and focus runs from before then were never recorded.

### Added

- **The Orbit: weekly and monthly reviews.** A new section between Home and the Engine (`src/components/views/OrbitPage.tsx`). A Weekly/Monthly switch shows the newest finished period. Weeks run Monday to Sunday and are ready at 6 PM on Sunday; months are ready at 6 PM on their last day. Until then the previous period is shown. Arrows page back through earlier periods and **Latest** returns. Each review has these cards:
  - **Tasks:** completed against added, as two rings plus counts. Lists the names, the first five then **+N more**.
  - **Focus:** total Pomodoro time, the per-day average (and per-week for a month), and a bar per day.
  - **Money:** net, income and spending, with bars against the previous period.
  - **Trends:** each number against the last period and the 4-week or 3-month average. ▲/▼ are coloured by whether the change is good (spending going up is not).
  - **Vault notes:** notes added, with their names.
  - **Next week / Next month:** a mini agenda of calendar events and open tasks, by day (or by week for a month), each group capped with **+N more**. A repeating task is listed once, marked "repeats".
  - **Reflect & export:** optionally pick one prompt (What went well / What didn't go well / Focus for next week), optionally add a note, and **Export to vault**.
- **Review export.** Writes `Reviews/Weekly/2026-W40.md` (ISO week) or `Reviews/Monthly/2026-10.md`. The numbers go in frontmatter for Dataview, followed by sections for each card. New notes are wikilinked and the reflection goes last. When the note already exists, a confirmation asks before overwriting it. The note is built by `toMarkdown` in `src/lib/orbitReview.ts`, which also holds the period maths, stats, trends and agenda, all unit-tested.
- **Auto-export reviews** (Settings → The Orbit, off by default, stored per device). Writes each review once, when it is ready or on the next launch if the app was closed then (`OrbitAutoExport.tsx`). It never overwrites an existing note and leaves the reflection out; export again from the page to add one.
- **Ready badge.** A dot on The Orbit's nav icon (sidebar and phone bar) and a "Weekly review ready" chip on the Home card mark a review you have not opened. Opening it clears the mark (`src/lib/orbitStore.ts`, local to the device).
- **Completion and focus history.** Every tick from Home or the Engine adds a `task_completions` row, one per completion for repeating tasks, with the title and category copied so renaming or deleting the task keeps its history. Unticking removes the latest row, so a misclick does not count. The Pomodoro store reports each finished focus phase, and each focus run reset or resized after at least a minute, to a recorder (`pomodoro.setRecorder`). AppContext saves these as `focus_sessions` rows. Paused time is not counted.
- **Note dates.** Vault notes now carry `created`, the local day the note was written: frontmatter `created`, else `date`, else a `YYYY-MM-DD` in the file name, else the file's creation time, else its modified time (`noteCreatedDay` in `src/lib/vaultCore.ts`). A bare YAML date such as `2026-10-03`, which YAML reads as midnight UTC, stays on that day instead of shifting to the 2nd west of Greenwich. Creation time comes from `birthtimeMs` on the server and a new `ctime` field from Rust (`src-tauri/src/vault.rs`).
- **Creating notes.** `POST /api/obsidian/create` (`createNote` in `server/obsidian/vault.ts`) and `createNoteNative` write a new `.md` note and any parent folders. Both refuse with `409`/`conflict` when the note exists, unless `overwrite` is set. `useCreateNote` and `createVaultNote` wrap them.

### Changed

- **The Home greeting card is The Orbit's card.** The greeting and clock now sit on The Orbit's black hole (blurred at 25%, like the Horizon and Engine boxes) under light glass. A teaser line shows this week's tasks done and focus time, a chip shows when a review is ready, and clicking the card opens The Orbit. Its id stays `clock`, so saved Home layouts keep its place.
- **The Orbit's look.** A pale, tilted black hole (`src/assets/orbit-backdrop.webp`) sits behind the page through `ImageBackdrop`, blurred at 15%. The palette is taken from it: an ice-white and cyan photon ring, slate blue, lavender-mauve, and rust for warnings over near-black navy (`--orbit-*` in `index.css`). Every part of the page uses it: liquid glass cards, the Weekly/Monthly switch and period arrows, prompt chips, the note box, buttons, the overwrite dialog and its backdrop, toasts, focus outlines, loading shimmer, and the sidebar with its gradient logo and glowing pill. Dialogs and toasts render into `<body>`, so they follow it through `orbit-theme` on `<body>`.
- **Switching Weekly/Monthly or periods fades** the cards out and in (150 ms each). Like the Engine's v0.7.7 fade, each card fades on its own, not a wrapper, so the glass blur never cuts out. The old review stays on screen until the new one's data has loaded, so the page never fades in empty and then fills. Performance mode or the OS reduced-motion setting swaps at once.
- **The Portal's icon is now `AppWindow`.** The Orbit took the orbit icon.
- **Plaid banking moves to v0.10.0.**


### Added

- **The Atmosphere has a default background.** A misty forest lake (`src/assets/atmosphere-backdrop.webp`) now sits behind the page and the Home weather box when you have not chosen an image of your own, blurred by the **Image blur** setting like a custom image, with the sky's tint and effects drawn over it. It is fetched only after the saved-image read finds nothing, so a saved image never flashes the default first. Choosing a PNG or JPEG still replaces it; the remove button now goes back to the default rather than the plain sky, and **Image blur** is always shown. The store has a new `customImage` flag, and `imageUrl` is the image shown (yours or the default). The plain sky appears only if the default cannot load.
- **The Engine fades between List and Board.** Switching views fades the old one out and the new one in (150 ms each). The fade runs on each glass card and header (`.engine-view[data-fade]` in `index.css`), not on a wrapper, because opacity on an ancestor of a `backdrop-filter` cuts the blur off and it snapped back with a flicker when the fade ended. Performance mode or the OS reduced-motion setting swaps at once, as before. Rows still skip their own fade-in when a view mounts, so the v0.7.6 flicker fix stands.

## [v0.7.6] - 2026-10-02

### Added

- **The Engine gets the Horizon's look.** A red black hole sits behind the Engine page, blurred at 15% like the Horizon's, and the Engine box on Home wears it at 25% (`src/assets/engine-backdrop.webp`). The page takes an ember palette from the image: orange buttons, rings and focus outlines, gold check marks, dark ember glass panels at the same opacity as the Horizon's, a tinted sidebar with a glowing active pill and a fire gradient logo. Dropdowns and pickers opened from the Engine follow it through an `engine-theme` class on `<body>`.

### Fixed

- **Switching the Engine between List and Board flickered.** Every row of the new view mounted transparent and faded in, blanking the page for a moment, and the scrollbar appearing or vanishing shifted it sideways. Rows already present when a view mounts now skip the fade (`AnimatePresence initial={false}`), and the Engine keeps a stable scrollbar gutter. New tasks still fade in.

### Changed

- The Horizon-only backdrop code is now shared: `src/lib/imageBackdrop.ts` (`useImageBackdrop(image, amount)`, `PAGE_BACKDROP_BLUR`, `CARD_BACKDROP_BLUR`) and `src/components/layout/ImageBackdrop.tsx` replace `horizonBackdrop.ts` and `HorizonBackdrop.tsx`. The CSS classes `horizon-image` and `home-horizon-scene`/`-image` are now `image-backdrop-image` and `home-backdrop-scene`/`-image`.
- **The search bar is on Home only.** Every other tab drops it and gets the space back. `Alt+Shift+Space` (desktop) and Ctrl/Cmd+K now switch to Home from any tab and focus the bar; Ctrl+K is still left to the shell inside the Terminal. The shortcuts moved from `CommandPalette` to `Index.tsx`, which keeps the desktop hotkey's failed-to-register toast mounted on every tab. The Horizon's week and day hour grids grow by the bar's height.
- The Pomodoro ring and the category manager's overlay read the page's palette instead of fixed indigo and navy, so they follow the Engine's colours. Other pages look the same.

## [v0.7.5] - 2026-10-01

### Upgrade note

Apply `supabase/migrations/0002_task_repeat_kinds.sql` in the Supabase SQL Editor before using this version. It adds `repeat_kind` and `repeat_weekdays` to `tasks`; until it is applied, saving a task fails with a "column does not exist" error. Existing repeats (rows with only `repeat_days`) are read as "every N days" and need no backfill.

### Added

- **Smarter repeats.** A task's **Repeat** is now a choice: every N days (as before), weekly on chosen weekdays (Mon/Wed/Fri), monthly on the start date's day of the month (a task started on the 31st lands on the last day of shorter months), or N days after completion. An "after completion" task shows only its pending occurrence; ticking it off moves it to N days from today, keeping its length, with a "Next due" toast, so chores slide instead of piling up. It goes overdue like a one-off task if it is not done in time; scheduled repeats never do. Task rows show the repeat ("Mon, Wed, Fri", "Monthly on the 22nd", "3 days after done"). The rule is a `RepeatRule` (`src/lib/utils.ts`) with `normalizeRepeat`, `taskFallsOnDate`, `completionUpdates` and `describeRepeat`, stored as `repeat_kind`, `repeat_days` and `repeat_weekdays`. Completing a task from Home or Tasks goes through a new `completeTask` in `AppContext`.
- **Edit notes in the Archive.** **Edit** in the note reader opens the whole file, frontmatter included, in a CodeMirror markdown editor themed from the page's colours (`src/components/views/NoteEditor.tsx`, lazy-loaded so CodeMirror stays out of the main bundle). **Save** or Ctrl+S writes it back with the `mtime` it was opened at. On desktop that is the same temp-file-and-swap `write_vault_file` Quick Add uses; on the web there are two new routes, `GET /api/obsidian/raw` and `PUT /api/obsidian/note`, with the same check (`409` on a stale `mtime`, 2 MB cap, `saveNote` in `server/obsidian/vault.ts`). If the note changed on disk while you edited, you choose **Discard mine, load theirs** or **Overwrite with mine**. Unsaved edits are kept as a draft when you switch notes or tabs, until the window closes, and **Cancel** asks before discarding them.
- **Week and day views on the Horizon.** Alongside Month and Agenda, **Week** (Sunday to Saturday, like the month grid) and **Day** show hour-by-hour columns (`src/components/views/TimeGrid.tsx`). All-day events sit in a strip above the grid; overlapping events share the column side by side, each run of overlaps laid out on its own (`layoutDay` in `src/lib/timeGrid.ts`); events crossing midnight are clipped to each day. A line marks the current time, and the grid opens scrolled to an hour before now (or 7 AM on other weeks). Clicking an empty slot opens **New Event** at that half hour, an hour long; clicking a day's heading in the week view opens that day. **Today** and the arrows page by week or day, the periods either side are prefetched, and the chosen view is remembered on this device.
- **Overdue section in Tasks.** Open tasks past their end date get their own **Overdue** group at the top of the list, oldest first, each with a **Today** button that moves it to start today, keeping its length. **Move all to today** does the whole group. Uses the same overdue rule as Home's Engine (`isTaskOverdue` and `rescheduleToToday` in `src/lib/utils.ts`).
- **Customisable Home grid.** Drag a widget by its box to move it; presses on links, buttons and fields inside a widget still work, and a press that doesn't move 6 px is still a click that opens the page. **Edit layout** (under the grid) adds controls to each widget to resize it to 1, 2 or 3 columns, nudge it earlier or later, or hide it; hidden widgets come back from **Show …** buttons, and **Reset layout** restores the default. The layout is saved in localStorage, so each device keeps its own (`src/lib/homeLayout.ts`, `src/components/views/HomeGrid.tsx`). Widgets added in a later version are appended to a saved layout rather than lost.
- **Settings search.** A filter box at the top of Settings (Ctrl+F jumps to it) hides sections that don't match and unfolds the ones that do, matching section titles and everything inside them. Within a matching section, rows that don't match fade back. Enter scrolls to the first match, Escape clears the search, and unfolding a section for a search does not change whether it stays folded afterwards.
- **Error reporting.** Unhandled promise rejections, uncaught errors and failed Supabase writes are now recorded (`src/lib/diagnostics.ts`). The Supabase client uses a logging `fetch` that notes any non-GET request outside `/auth/v1/` that fails or returns an error status, with the method, the path (which names the table), the status and Supabase's error code and message. It never logs request bodies or query strings, so task names, amounts and filter values stay out of the log. On desktop the entries are appended to `diagnostics.log` in the app log folder (`%LOCALAPPDATA%\com.crystalos.desktop\logs`), rotated to `diagnostics.old.log` past 512 KB (`src-tauri/src/diagnostics.rs`); on the web they are kept for the session. **Settings → Diagnostics → Copy diagnostics** copies the latest 200 entries with the app version, user agent, online state and window size.
- **E2E smoke test.** `npm run test:e2e` runs a Playwright test (`e2e/smoke.spec.ts`) in Edge that signs in with a test account (`E2E_EMAIL` / `E2E_PASSWORD` in `.env.local`), adds a task and a transaction, checks both survive a reload, deletes them, and opens every page, failing on any uncaught error or empty page. It is skipped when the credentials are not set.
- **`npm run badges`** rewrites the README version badge from `package.json` and the tests badge from a fresh Vitest run (`scripts/update-badges.mjs`), and leaves the tests badge alone if anything fails.
- **Terminal split view.** Drag a terminal tab over the frame to show up to 4 shells at once. An outline previews the drop: the half of the pane nearest the pointer to split it, or the whole pane to replace it (or swap, if the shell is already on screen). With 4 panes showing, other tabs can only replace one. Panes have a draggable title bar and a close-pane button that keeps the shell running; dividers drag to resize and double-click to reset. The split survives leaving the Terminal page. The layout is a small binary tree in `src/lib/terminalLayout.ts`, with tests.

### Changed

- **The Archive is lighter.** While anything on the page scrolls, the floating crystals, twinkling sparkles, haze and aura pause where they are and resume 180 ms after the scroll stops, so the scroll gets the frames (`data-scrolling` on `ObsidianBackdrop`). High-DPI screens draw fewer background sparkles, which they paint at several times the pixels: 60 at 1.25×, 44 at 1.75× and 32 at 2.5× instead of 80 (`backSparkleCount` in `src/lib/obsidianScene.ts`). Past 80 notes the note list is virtualised with `@tanstack/react-virtual`, so only the rows in view are mounted.

### Dependencies

- Added `@uiw/react-codemirror`, `@codemirror/lang-markdown`, `@codemirror/view`, `@codemirror/language`, `@lezer/highlight` (note editor) and `@tanstack/react-virtual` (Archive note list).

### Fixed

- **README badges were stale.** They said v0.7.0 and 301 tests; they now match the current version and test count.

## [v0.7.4] - 2026-09-30

### Added

- **Any Canadian city for the weather.** The city dropdown on The Atmosphere is now a search box over all ~840 Environment Canada city page locations, not just the nine Ontario ones. Before you type it suggests those nine; typing matches city names (accents ignored, so "montreal" finds Montréal) and then forecast regions ("city of toronto"), and each row shows its province and region so places like Richmond, BC and Richmond Hill, ON are easy to tell apart. Arrow keys and Enter pick a city; Escape closes the list. The location list (names and regions only, about 118 KB) is fetched once per session the first time the picker loads (`useCityList` in `src/hooks/useWeather.ts`). The picker is a new `ThemedCombobox` in `src/components/ui/field-controls.tsx`, styled like `ThemedSelect`.

### Changed

- **A saved city is accepted if its id looks like any city page location** (a province or territory code and a number, e.g. `qc-147`; `isCityId` in `src/hooks/useWeather.ts`), so a city picked from search survives a reload. Unknown ids still fall back to Markham.

### Fixed

- **"Mississauga" showed another city's weather.** Its hard-coded location id, `on-82`, belongs to a different place, so picking it loaded that place's forecast while the Home weather box still said Mississauga from the hard-coded name (the picker, which shows the forecast's name, disagreed). Once the full location list has loaded, the nine suggestions now take their ids from it by name (`resolveSuggestions` in `src/hooks/useWeather.ts`), and a suggestion the list has no match for is labelled with the list's name for its id. The Home box now shows the forecast's own city name, the same one the picker shows. A city already saved as `on-82` keeps that place until Mississauga is picked again.
- **Dropdowns would not scroll with the cursor resting on a row.** v0.7.3 gave every element `overscroll-behavior: none`, but any element with `overflow: hidden` is a scroll container too, and each dropdown row's label is one (it truncates long text). With `none`, the label swallowed the wheel instead of passing it on to the list, so the list only scrolled from the gaps between labels. `overscroll-behavior: none` now applies only to real scrollers (`html`, `body`, `textarea`, Tailwind's `overflow-auto`/`overflow-scroll` classes and Radix scroll area viewports, in `src/index.css`), so panels still stop dead at their ends without rubber-banding while clipped elements let the wheel through. This also fixes the wheel over any other truncated text or clipped card inside a scroll panel. Separately, hovering a row no longer scrolls it into full view: as the wheel moved the list, a row cut off at the edge could slide under the still cursor and jump the list back. Only the keyboard (arrows, Home/End, opening the list) scrolls the highlighted row into view now. Both apply to every `ThemedSelect` in the app and to the new city picker.

## [v0.7.3] - 2026-09-26

### Added

- **A global hotkey for Home.** `Alt+Shift+H` works from any app: it shows Crystal OS if it is hidden and switches to the Home page, or, if the window is already open, just switches to Home from whichever tab is on screen. It is registered in Rust like the other two hotkeys, emits `home://open` to the webview (`useHomeHotkey` in `src/hooks/useGlobalHotkey.ts`, mounted in `Index.tsx` so it works on every tab), and is saved as `homeShortcut` in `settings.json`. Change it in Settings under **Keyboard shortcuts** → **Go to Home**; it cannot share a combo with the other two, and a failed registration shows the same toast at startup.

## [v0.7.2] - 2026-09-26

### Changed

- **The Horizon has a look of its own.** A black hole with a blue accretion disk sits behind the page, blurred at 15% on the Atmosphere's Image blur scale (a 6 px blur on a 1600 px copy). The purple is gone: the logo, buttons, active sidebar item, event dots, dropdowns and date pickers are electric blue over deep navy, the panels are dark blue glass so text reads over the bright disk, and the sidebar gets a blue edge glow. Dropdowns and pickers render into `<body>`, outside the page, so the palette is also set on `<body>` while the Horizon is open.
- **Home's "Today on the Horizon" box wears the same black hole,** blurred at 25% (10 px) under a very light glass with a blue hover glow, like the other themed boxes.
- **The Disconnect Google Calendar tooltip is themed.** It uses the app's glass tooltip with a blue border instead of the browser's plain `title` box.

Both blurred copies are baked once per session on a canvas with the same `blurImage` the Atmosphere uses (`src/lib/horizonBackdrop.ts`), so neither place runs a live CSS blur. The image fades in over 600 ms once baked; reduced motion skips the fade.

### Fixed

- **Categories duplicated themselves.** On every load the app fetched the categories and, if none came back, created the starter set. A failed fetch (an expired sign-in, a network drop, waking from sleep) also returns no rows, so each failed load added another copy of every category. Seeding now only runs when the fetch succeeded and the table is really empty (`shouldSeedCategories` in `src/lib/seedCategories.ts`, with tests). A failed fetch shows an error instead. Copies created before this fix stay in Supabase until removed.

## [v0.7.1] - 2026-09-24

### Changed

- **The Archive's sparkles can be seen.** The stars on the crystal tips are 24–40 px instead of 10–20 px, and the background stars 10–22 px instead of 6–16 px. Each star's rays are now two thin gradient lines instead of a clipped star shape, which shrank to a dot at small sizes.
- **The Archive's crystals cost far less to draw.** The resting glass is painted with gradients and no longer carries a `backdrop-filter`. That blur ran on all 53 crystals and was recomputed every frame, because the drifting haze and floating crystals behind it never stop moving. Only a crystal lit by the pointer now gets a live blur, and its halo and bright rim are hidden while it is dark. Every third crystal holds still instead of floating, and the per-layer `will-change` hints on the sparkles, halos and glints are gone.
- **The Horizon's dots cascade in when the page opens.** They pop in cell by cell from the top left, about 600 ms in all. Performance mode and reduced motion skip it.
- **Paging months on the Horizon fades and slides.** The old month, dots included, fades out toward the side you left and the new one fades in from the other, in about 350 ms. It plays in performance mode too. The months either side of the one on screen are prefetched, so their dots usually arrive with the grid. When they do not, they fade in once loaded instead of popping in.

### Fixed

- **Scroll panels stretched past their ends.** A touchpad scroll that was already moving when it reached the end of a panel kept going and rubber-banded past the edge (WebView2's elastic overscroll), while a fresh scroll started at the edge did not. Every element now has `overscroll-behavior: none`, so scrolling stops dead at the bounds everywhere. A scroll that reaches the end of an inner panel also no longer hands on to the panel around it.
- **Opening or closing a day on the Horizon flickered.** The day panel faded in as one layer with its glass card inside it. A layer below full opacity becomes the card's backdrop root, so the card's blur saw nothing until the fade ended and then snapped in. The dim scrim and the card now fade as separate siblings, and the event form works the same way.
- **The Archive's sparkles vanished in performance mode.** Performance mode ends each animation on its last frame, and a twinkle ends invisible. The stars now hold at 80% there instead.
- **A task's repeat could not be turned off.** Setting **Repeat every** back to 0 sent no value for the repeat, and saving a task skips fields with no value, so `repeat_days` stayed set in Supabase. The task looked fixed until the next reload, then repeated again. The form now always sends the interval, and a 0 clears the column to `null`.
- **Negative repeat intervals were accepted.** `min={0}` only limits the spinner, so typing `-3` stored `-3`. The calendar treated that task as one-off, but Home's overdue check treated it as repeating, so it never showed as overdue. The field now clamps to 0 or more, and a new `normalizeRepeatDays` (`src/lib/utils.ts`, with tests) turns anything that is not a positive whole number into "no repeat" everywhere a task is read, saved or checked. Tasks already stored with a negative interval are read as one-off.

## [v0.7.0] - 2026-09-24 - The Living Sky (Release Summary)

*This release gives The Atmosphere a world of its own, the Living Sky: a sky that follows the sun, weather you can see, an aurora that leans toward your cursor, and your own photo under frosted glass if you want one. Around it, the rest of the shell gets tidier: The Archive moves to the sidebar's bottom group and drops the search bar, its crystal cave fills the whole border, Settings sections fold away, every switch and slider glides, and the Terminal's title stays black and white.*

It also caps the development arc from `v0.6.0` through `v0.6.9`. Over that period Crystal OS gained a coding agent in its own tab, themed caves and skies for pages that used to share one indigo glass, a Home screen that shows every space at once, an installer that updates the app from inside it, and a run of passes that cut the idle memory and CPU of the Portal and the app around it.

### Highlights

- **The Nebula (`v0.6.0`, `v0.6.6`)**: a coding agent that reads, changes and runs things in a project folder, on three model tiers (OmniRoute, NVIDIA NIM, or Claude Code on your own account), with Claude Code's effort levels and Auto / Manual / Plan modes. Your Claude skills and local MCP servers come along, chats are saved and resume after a restart, and a WebGL nebula in your colours swirls behind it. `v0.6.6` added a context meter that shows how full the model's window is
- **Themed spaces (`v0.6.1`, `v0.6.9`, `v0.7.0`)**: The Archive became a dark amethyst cave with glass crystals growing in from the edges, sparkles, and a cursor light the crystals reflect, and its Home box took the same look. The Atmosphere now has the Living Sky, detailed below. Every themed page restyles the sidebar, panels and title to match
- **Home on one screen (`v0.6.8`, `v0.6.9`)**: a 3×3 grid with a Vault money card, upcoming tasks ordered by priority once today is clear, and Nebula, Portal, Terminal and Archive boxes that each wear their page's look. Styled tooltips render above the page, so neighbouring cards no longer cut them off, and the Vault's three charts draw in together
- **A Portal that costs less in the background (`v0.6.2`, `v0.6.5`, `v0.6.7`)**: hidden apps drop their render caches after 30 seconds and are throttled unless set to **Keep live**, hiding to the tray trims everything at once, and **Keep loaded in background** can close an app's whole WebView2 process after a delay you choose. Shortcuts and focus now work while typing inside an app
- **Performance mode and lighter loads (`v0.6.3`, `v0.6.7`)**: views are code-split and, in performance mode, load only when first opened, with cached data dropped after a minute and animations turned off. Tasks and transactions past Supabase's 1000-row cap now load, the desktop sidecar shrank from 13.5 MB to about 650 KB, and a hidden window stops every backdrop loop and pauses polling
- **Install & update from inside the app (`v0.6.6`)**: Settings lists every GitHub release and downloads its installer to your Downloads folder, or builds one from a source checkout with a live log
- **Builds that look like dev (`v0.6.4`, `v0.6.6`)**: Inter and Cascadia Mono are bundled, since the desktop CSP blocked the Google Fonts CDN, and a CSP fix lets xterm's injected styles through, so the Terminal no longer renders in the sans-serif font in packaged builds. `npm run build:desktop` also prunes old installers first
- **The Living Sky (`v0.7.0`)**: sky phases from the city's sunrise and sunset, weather effects, the aurora, a custom background image with adjustable blur, and a matching weather box on Home, detailed below
- **A calmer shell (`v0.7.0`)**: The Archive in the bottom group without the search bar, a fuller crystal border with brighter sparkles, collapsible Settings sections, gliding switches and sliders, and a monochrome Terminal title, detailed below

### Added

- **The Atmosphere has its own look: the Living Sky.** A sky gradient for the time of day, from the chosen city's sunrise and sunset (dawn and dusk run 45 minutes either side). It has a glowing sun, the moon in its current phase, and twinkling stars at night. The panels and sidebar switch to deep night glass, and the page title and sidebar pill take teal and sky blue.
- **Weather effects** (Settings → The Atmosphere, on by default). Cloud bands, overcast, fog, rain, snow, sleet and lightning follow the current conditions. Lightning flashes the sky, draws a bolt, and lights up the clouds and aurora for a moment.
- **Aurora** (on by default). Soft ribbons of northern lights over a pine treeline. They sway on their own, bend toward the cursor, sit behind the clouds and rain, and are brightest at night and faint by day. It combines freely with weather effects; with both off you get the plain sky.
- **Custom background image.** Pick a PNG or JPEG (up to 25 MB) in Settings. It is scaled to at most 2560 px, stored in IndexedDB on this device, and shown under frosted glass behind the page and the Home box. The sky becomes a light tint over it, and all effects, the aurora included, draw on top. Remove it with the bin button.
- **Image blur** (Settings → The Atmosphere, shown once an image is set). Sets how much the glass frosts the image, from sharp (0%) to heavy (100%, a 40 px blur); the default is 50%. The blurred copy is baked once on a canvas when you let go of the slider, not blurred live. A live full-screen CSS blur under the aurora's moving layers could make the desktop app drop the photo and show the plain sky.
- **The weather box on Home wears the Living Sky**: the phase's sky (or your image), the aurora band and pines, clouds, rain or snow streaks, fog and lightning flicker, all in CSS.
- **Settings sections fold away.** Click a section's header (Keyboard shortcuts, Startup, Vault, The Nebula, The Portal, The Atmosphere, Performance, Install & update) to collapse or expand it. The body eases between heights over 360 ms (a CSS grid row moving between `0fr` and `1fr`, so nothing is measured in script) while it fades, and the chevron turns. A folded section leaves the tab order, and which sections are folded is remembered on this device (`crystal-os-settings-collapsed` in `localStorage`).

### Changed

- The chosen weather city lives in a shared store (`src/lib/atmosphereStore.ts`) so the page, backdrop and Home box stay in step. It uses the same `crystal-os-weather-city` key, so your saved city carries over.
- The Portal's Stargate stars now come from a shared `StarCanvas` component, which the Atmosphere's night sky also uses. They look and behave the same.
- **The Archive moved to the sidebar's bottom group,** at its top, above The Nebula. On desktop the group now reads Archive, Nebula, Portal, Terminal, Settings. The phone bar keeps The Archive in its row, since it has no bottom group.
- **The global search bar is hidden on The Archive,** as on the Terminal, Portal and Nebula tabs, along with its shortcuts. The Archive has its own vault search, and its note rail now runs down to the bottom of the window in the space the bar used.
- **The Archive's border is lined with crystals.** There are 53 crystals instead of 32: each corner grows three, and clusters now sit every 12–16% along each edge instead of every 22–26%, so the edges read as one continuous band. They grow in slightly faster one after another, so the extra crystals do not stretch the opening.
- **The Archive's sparkles are easier to see.** There are 80 background stars instead of 44, at 6–16 px instead of 3–11 px, and the stars on the crystal tips are 10–20 px instead of 8–16 px. Each star has a larger white core, thinner and longer rays, and a soft violet glow behind it that twinkles in step.
- **Switches and sliders glide.** Switches slide over 300 ms with a slight overshoot and a soft glow when on, instead of a 150 ms snap. Sliders (swirl speed, star density, image blur) ease the thumb and the filled bar to each new step over 180 ms instead of jumping, and the thumb grows a little on hover and shrinks while held. These controls and the Settings fold keep their short transitions in performance mode (they carry `data-smooth`, which the `perf-still` rule skips), since they cost next to nothing.
- **The Terminal title glitches in black and white.** The ghost copies behind the Terminal page title, the Home Terminal box title and the sidebar's Crystal OS mark on the Terminal tab are now bright white and dim grey instead of red and cyan, matching the tab's monochrome look.

### Fixed

- **The Terminal title and sidebar mark turned aqua in performance mode.** The red and cyan ghost copies were only hidden by their animation's keyframes. Performance mode jumps animations to their end state, and these keyframes had no 100% frame, so the end state was the unclipped copy and the cyan one covered the white text. The copies are now clipped away in their base style and in a closing keyframe, so they stay hidden whenever the animation is not running: performance mode, reduced motion, or a paused window.

## [v0.6.9] - 2026-09-23 - The Archive Joins the Grid

### Changed

- **The Archive box on Home wears the Archive's look**: the amethyst cave behind and around the card with twinkling sparkles, violet glass, a gem icon, the gradient title, the Archive's tag chips, and an amethyst tooltip on quick add. It matches the Nebula, Portal and Terminal boxes.
- **Upcoming tasks are ordered by priority first** (urgent, high, medium, low), then by earliest date, then by earliest start time. They were ordered by date first, so a low-priority task tomorrow sat above an urgent one next week. The ordering lives in `src/lib/homeTasks.ts`, with tests.

### Fixed

- **Home tooltips were cut off by neighbouring cards.** The tooltip was drawn inside its card, and every card is its own stacking context (backdrop blur, isolation), so any card later in the grid painted over the part that stuck out, such as the right corner of **Add task** under Today on the Horizon. Every `GlassTip` (quick add, add task, complete task, the Portal box's app icons) now renders above the page.
- **The Vault's charts now all draw in together.** Entering the Vault, only Spending Breakdown played its entrance while Cash Flow and Net Savings Trend appeared already drawn. Recharts plays its entrance only on a chart's first render, and a resize right after mount replays it as a near-invisible morph. Each chart now waits behind a skeleton until its box has held one width for 120 ms, then all three draw in over the same 900 ms. Performance mode and reduced motion skip the entrance.

## [v0.6.8] - 2026-09-23 - Every Space on One Screen

### Changed

- **Home is a 3×3 grid.** Row one: clock, weather, and a **Vault** card (this month's net, money in and out, top spending category) that replaces the AI smart summary and opens The Vault. Row two: the Engine, today's events, and the Archive. Row three: **Nebula**, **Portal** and **Terminal** boxes, which replace Daily Focus. Each of those boxes, and the space around it, wears its page's look: the Nebula box uses your palette (and stars, if on), the Portal box your Portal theme with its spinning ring, the Terminal box black scanlines and the glitch frame.
  - **Nebula** shows chats, projects, the latest chat and running agents. Before the first Nebula visit it reads the saved chat index without starting any agents.
  - **Portal** shows connected apps with unread badges; click an app to open it in the Portal.
  - **Terminal** lists the running shells (desktop).
- **The Engine shows upcoming tasks when today is clear**: the next 14 days' open tasks, soonest first, labelled "Tomorrow", a weekday, or a date.
- **The whole Archive card opens The Archive**, not only its notes and "Browse all".
- **Styled tooltips** on Home's quick-add, add-task and complete-task buttons and the Portal app icons, in place of the browser's plain `title` box (`src/components/ui/glass-tooltip.tsx`).

## [v0.6.7] - 2026-09-18 - Unload What You're Not Using

### Added

- **"Keep loaded in background" per Portal app** (on by default). Right-click an app's pill to turn it off, and once that app has been off screen for the unload delay its webview is closed, freeing its whole WebView2 process. Reopening it loads it again from its data folder, so it stays signed in. The menu item explains what is lost when an app closes (unsent drafts, scroll position, in-page state, the unread badge). "Keep live in background" is greyed out while an app is set to unload. Stored as `keepLoaded: false` in `crystal-os-portal-apps`, written only when off, so existing app lists load unchanged.
- **Settings → Performance.**
  - **Performance mode** (off by default, applies at once): Pulse, Engine, Horizon, Vault, Atmosphere, Archive and Settings load only when first opened; React Query drops unused data after 1 minute instead of 5 (per-query `staleTime` is unchanged, so a quick return does not refetch); page transitions, CSS animations and canvas backdrops are turned off, with loading spinners still turning. The Nebula, Terminal and Portal keep loading with the app and keep running in the background.
  - **Portal unload delay**, in seconds (default 60, 0 = as soon as you switch away, max 3600).
- **`portal_unload` command** (`src-tauri/src/portal.rs`). It holds the same lock as `portal_show` and refuses to close the app on screen, so an app reopened just as its timer fires is either kept or cleanly rebuilt, never left blank. The countdowns live in `src/lib/portalLifecycle.ts`.

### Performance

- **Views are code-split** (`src/lib/viewLoader.ts`). Outside performance mode every chunk is fetched while the app is idle after launch, so switching tabs still does not wait.
- **Hidden window, idle app.** Minimising the window or hiding it to the tray stops every backdrop's `requestAnimationFrame` loop (Nebula, Portal stars, Terminal static), freezes CSS animations (`html.app-hidden`), and marks React Query unfocused, which pauses `refetchInterval` polling such as the 10-minute weather refresh. Rust now emits `app://visibility` on show and hide (`src-tauri/src/window.rs`), because a window hidden with `hide()` does not reliably mark its document hidden. `src/lib/appActivity.ts` also checks the window's visibility at startup, for launches straight into the tray.
- **OS "reduce motion" now also skips the page slide** between tabs, not just the backdrops.
- **The Pomodoro timer polls once a second while the window is hidden** instead of four times; only the tray title shows the time then. It returns to four times a second when the window is shown.
- **The Home clock re-renders once a minute**, at the start of each minute, instead of every second.

### Fixed

- **Closing the window with × skipped the tray's memory trim.** `CloseRequested` called `window.hide()` directly instead of `window::hide`, so Portal apps kept their caches until the 30-second idle timer. It now takes the same path as the tray and hotkey.
- **`portal_rebuild` could race a show.** It ran outside the show/hide queue in `portalNative.ts`, so toggling **Keep live** during an app switch could close a webview between `portal_show` finding it and putting it on screen. It is now queued in order with show and hide, like the new unload.
- **Performance mode's 1-minute cache now covers data already loaded.** `setDefaultOptions` only reaches new queries and React Query never lowers a cached query's `gcTime`, so data loaded before the switch kept the 5-minute window. `src/lib/queryCacheTime.ts` retimes cached queries on every switch.
- **ESLint no longer scans build output** (`src-tauri/target`, `server-dist`), and the 8 remaining lint errors are fixed: typed Supabase rows in `AppContext.tsx`, no `any` in the Tasks drag handler, and type aliases for the empty `CommandDialogProps` and `TextareaProps` interfaces. The Home calendar range now derives from `today`, so its `useMemo` dependency is real.
- **CHANGELOG dates:** v0.6.4 and v0.6.5 are dated 2026-09-17, when they were released.

## [v0.6.6] - 2026-09-17 - Installers, New Portal Apps, Context Meter & A Readable Terminal

### Added

- **Settings → Install & update.** A new panel at the bottom of Settings lists every published release from `joezhuo2/crystal-os`, defaults to the newest stable one that has an installer attached, and saves that installer to your Downloads folder with a progress bar and a **Show in folder** button. A version picker lets you take any other release instead, including pre-releases and older versions; a release with no Windows asset is listed but cannot be downloaded. Releases are fetched and written in Rust (`src-tauri/src/installer.rs`) because `api.github.com` is deliberately absent from the webview's `connect-src`, and the webview cannot write to Downloads.
- **Build an installer from source, from inside the app.** The same panel runs `npm run build:desktop` in a Crystal OS checkout and streams the build log into a scrollable pane, with **Stop** to kill the whole process tree. Use it when a release has no attached installer, or to build ahead of the next release. The packaged app has no source of its own, so **Choose folder** points it at a checkout; the path is saved as `installerSourceDir` in `settings.json`, and a folder without a `build:desktop` script is rejected. Needs Node.js and the Rust toolchain on the machine.

- **Context meter in The Nebula.** The chat toolbar now shows how full the model's context window is: tokens in context after the latest step, the window size, and a fill bar that turns amber at 70% and red at 90%. Hover it for the exact count and model. High reads each main-thread step's `usage` from Claude Code's stream (input + cache read + cache write + output) and takes the window size from `result.modelUsage[model].contextWindow`, falling back to 1M for `[1m]` model ids and 200k for other Claude models; subagent steps are ignored because they run in their own context. Low and Medium take ACP `usage_update` (`used`, and `size` when dsh reports it); a model with no reported size shows the count without a fraction. The last reading is saved with the chat (`context` in `harness/chats/<id>.json`, optional, so older chat files still load).

### Changed

- **The Portal's preset apps are now LinkedIn, Spotify, Gmail, and Outlook** in place of WhatsApp, Messenger, Slack, and Telegram. Discord, Instagram, X, and Reddit are unchanged, and apps you had already connected are untouched — presets only seed the connect screen. Two of the new presets carry WebView2 limits worth knowing: Google blocks sign-in from embedded webviews, so Gmail may send you to a real browser for the password step, and Spotify's web player needs Widevine DRM that WebView2 does not ship, so it browses but does not play.

### Fixed

- **The Terminal rendered in the app's sans-serif font in packaged builds.** The root cause was the CSP, not the font. `index.html` carries an inline `<style>` for the boot splash, so at build time Tauri adds that block's hash to `style-src`. A CSP source list that contains a hash makes browsers ignore `'unsafe-inline'`, so the `<style>` element xterm injects at runtime (which holds the terminal's `font-family` and cell sizes) was blocked, and the grid inherited the body font. `dev:desktop` loads the page from Vite with no CSP at all, which is why only builds showed it. `app.security.dangerousDisableAssetCspModification` is now `["style-src"]`, so Tauri leaves `style-src` as written (`'self' 'unsafe-inline'`); `script-src` is still hashed as before.
- **Terminal font loading.** Cascadia Mono is now bundled with the app (`@fontsource/cascadia-mono`, latin + latin-ext + the box-drawing subset, regular and bold) rather than taken from the machine, and `TerminalPage` waits for the face to load before opening xterm. xterm measures the character cell once, inside `open()`, and keeps those metrics for the life of the terminal — opening before the font was ready measured the fallback and the whole grid stayed in it. Under `dev:desktop` the font was already warm by the time anyone reached the tab, which is why only builds showed it.
- **`portal_rebuild` was unreachable from the webview.** It was added in v0.6.5 and registered in `generate_handler!`, but never declared in `src-tauri/build.rs` or allowlisted in `capabilities/default.json`, so every call was rejected — which meant toggling **Keep live in background** never actually applied. Both lists now include it.

## [v0.6.5] - 2026-09-17 - Quieter in the Background

Crystal OS sitting in the tray with Discord and Instagram connected used about 2.0-2.5 GB across three separate WebView2 process trees, and 8–12% CPU. This release goes after both.

### Performance

- **Off-screen Portal apps now drop their render caches.** A Portal app that has been hidden for 30 seconds is put into WebView2's low memory mode, which frees renderer caches, decoded images, and GPU tiles while leaving its sockets, timers, and scripts running — so messages still arrive and unread badges stay current. It is restored before the app is shown again. The 30-second wait means opening a menu, or switching apps and coming straight back, never makes an app drop caches it is about to need (`src-tauri/src/portal/webview2.rs`, `src-tauri/src/portal.rs`).
- **Hiding the window to the tray trims everything at once,** including Crystal OS's own interface, which is the single largest page the app runs. With the window hidden there is nothing on screen to paint, so the 30-second wait is skipped (`src-tauri/src/window.rs`).
- **Portal apps are no longer exempt from background throttling by default.** Every app previously ran at full speed while hidden, which is where most of the idle CPU went. Apps are now throttled when off screen — slowed, but not suspended, so sockets stay open — unless you turn on the new keep-live setting.
- **Back/forward cache is off for Portal apps and the main window.** It keeps whole rendered pages in memory so the back button can restore them instantly, which is worth little for single-page sites and costs tens of megabytes each. Going back re-renders instead. The Portal's disk cache is also capped at 50 MB (`BROWSER_ARGS` in `src-tauri/src/portal.rs`, `additionalBrowserArgs` in `src-tauri/tauri.conf.json`).

### Added

- **"Keep live in background" per Portal app.** Right-click an app in the Portal navbar to toggle it. On, the app runs at full speed while hidden, which is what a voice call or a live notification stream needs; off (the default) it is throttled. WebView2 fixes this policy when a webview is built, so changing it rebuilds that app's webview — the app's data folder is untouched, so it stays signed in.
- **`portal_rebuild` command.** Closes a Portal app's webview without touching its data folder, so the next show builds a fresh one. Reloading the page is not enough for settings WebView2 only reads at build time.

### Fixed

- `src-tauri/Cargo.toml` had drifted to `0.6.3` while `package.json` and `tauri.conf.json` were at `0.6.4`. All three now agree.

### Known limitation

Each Portal app still uses its own WebView2 data folder, so each one runs a full browser process tree of its own — a separate GPU process, manager, and network, storage, and audio utilities. Measured across Crystal OS, Discord, and Instagram, those duplicated GPU processes alone accounted for roughly 1.2 GB of the 2.0 GB total. Collapsing them into one shared process tree needs per-app WebView2 profiles, which neither wry 0.55 nor Tauri 2.11 currently exposes; the alternative of simply sharing one data folder would break signing out of, or removing, a single app without affecting the others. This is not addressed in this release.

## [v0.6.4] - 2026-09-17 - Self-Hosted Fonts & Clean Builds

### Changed

- **Inter font is now self-hosted via `@fontsource-variable/inter`.** The Google Fonts CDN link in `index.html` was removed because the desktop app's Content Security Policy blocks it, causing the app to silently fall back to the system font. The variable font is now bundled and loaded locally, so the exact same typography renders in both the web and desktop builds. Font references in `tailwind.config.ts`, `src/index.css`, and `index.html` (boot splash) were updated to `Inter Variable` first, with `Inter` as fallback.

### Added

- **`prune:bundles` script.** `npm run build:desktop` now runs `prune:bundles` first, which removes stale MSI and NSIS installers from previous versions in `src-tauri/target/release/bundle/`. Without this, each build left ~70 MB of old installers. The script keeps only installers matching the current `package.json` version.
- **`@fontsource-variable/inter` dependency** (v5.3.0) for self-hosted variable Inter font.

### Removed

- Google Fonts preconnect and stylesheet links from `index.html`.

## [v0.6.3] - 2026-09-17 - Lighter Load

### Fixed

- **Tasks and transactions past the first 1000 now load.** The dashboard fetched each table in one query, and Supabase caps a response at 1000 rows, so anything past that never appeared. Both tables now load in pages of 500 until every row is in (`src/lib/pagedLoad.ts`).

### Performance

- **The dashboard renders after the first page.** `AppContext` shows the app once categories, settings, and the first page of tasks and transactions have arrived, and the remaining pages fill in behind it. Pages are fetched by id after the last row seen, not by offset, so a task added or deleted during loading cannot make a row get skipped or show up twice. Each page is merged in the same order the old query used: tasks earliest first, transactions newest first. If a page fails, the rows already loaded stay on screen and a toast says the list is incomplete. The full history still ends up in memory, because the Financials charts and the Home totals are calculated from every transaction.
- **Desktop sidecar bundle: 13.5 MB to about 650 KB.** `googleapis` bundled a generated client for every Google API, and the calendar only uses Calendar v3 and OAuth2. It has been replaced with `google-auth-library` and direct REST calls through `OAuth2Client.request`, which still refreshes the access token and retries failed read and delete requests (`server/calendar/events.ts`, `server/calendar/oauth.ts`).
- **The server vault cache drops deleted notes.** `listNotes` in `server/obsidian/vault.ts` cached every note it parsed but never removed any, so deleted and renamed notes stayed in memory until the process exited. Each listing now removes cache entries for files that are gone, and `readNote` removes a note it can no longer find. The desktop vault already did this.
- **Dismissed toasts are removed after 1 second.** They used to stay in state for about 16 minutes (`TOAST_REMOVE_DELAY` in `src/hooks/use-toast.ts`). One second is enough for the close animation.

## [v0.6.2] - 2026-09-17 - Portal Focus

### Fixed

- **The Portal's right-click menu keeps the page visible.** Opening a pill's context menu (or any dialog over The Portal) used to swap the app's page for a large app icon, because the native webview has to be hidden before HTML can draw over it. The page is now captured first with WebView2's `CapturePreview` and shown as a still picture behind the menu. When the menu closes, the live page comes back without a fade. If the capture fails or takes over 800 ms, or the page is still loading, the old icon placeholder is used (`portal_snapshot` in `src-tauri/src/portal.rs`, `snapshotAndHidePortal` in `src/lib/portalNative.ts`).
- **Portal shortcuts work while typing in an app.** Keys pressed inside Discord, Instagram, or another app page went to that page, so **Ctrl+Tab**, **Ctrl+Shift+Tab**, **Ctrl+W**, and **Ctrl+R** only worked after clicking Crystal OS's own UI. Each app webview now catches those combos with WebView2's `AcceleratorKeyPressed` event before the page sees them and sends them to The Portal as `portal://shortcut` events (`src-tauri/src/portal/webview2.rs`).
- **The toggle hotkey hides the window after you click into a Portal app.** `Alt+Space` checked whether the window had focus, and a Portal app page taking keyboard focus made that check fail, so the hotkey kept trying to show a window that was already in front. You had to Alt+Tab away and back before it would hide. It now checks whether Crystal OS is the foreground window (`window::is_foreground` in `src-tauri/src/window.rs`).
- **Keyboard focus lands somewhere useful.** Showing the window with a hotkey or the tray now focuses the Portal app on screen, or the main page when no app is shown, so typing and shortcuts work without a click. When a menu or dialog hides a Portal app, focus moves to the main page so the menu and dialog respond to the keyboard.

## [v0.6.1] - 2026-09-17 - Crystal Archive

### Added

- **The Archive has its own crystal theme.** The tab now looks like a dark amethyst cave instead of the default indigo glass (`src/components/layout/ObsidianBackdrop.tsx`, `src/index.css`).
  - **Crystals from the edges.** 32 glass crystals in five faceted shapes grow in from the four corners and edges when the tab opens, then drift slowly along their own axis. Each has a resting opacity between 0.3 and 0.9. Every crystal points into the screen, and its flat base always sits past the edge, at any window size. The layout is seeded, so it is the same on every visit (`src/lib/obsidianScene.ts`).
  - **Sparkles.** Four-point stars twinkle at random positions in the background, and one sits near the tip of each crystal, on top of the glass.
  - **Cursor light.** A violet aura follows the pointer, breathing between 0.5 and 0.8 opacity, and fades out when the pointer leaves the window.
  - **Crystals reflect the light.** A crystal near the pointer gets a brighter rim, a halo, and a stronger glass `backdrop-filter` (brightness, saturation, contrast) with a glint that sits where the pointer is. The effect grows as the pointer gets closer, and is measured along each crystal's own tilt.
  - **Themed page and sidebar.** Panels, tag chips, the note list, the note reader's tags, the Quick Add and vault buttons, the page title, and the sidebar all switch to violet on this tab.

### Performance

- **Pointer tracking without React renders.** One `pointermove` listener schedules at most one animation frame. The frame reads every crystal's position first and then writes CSS custom properties (`--obsidian-mx`/`--obsidian-my` on the backdrop, `--lit`/`--lx`/`--ly` on each crystal), skipping crystals that stay dark. The CSS maps those properties to `transform` and `opacity`, and every animation (float, twinkle, grow, breathe, haze drift) uses only those two, so the compositor does the work. The stronger reflection layer is hidden while its crystal is dark, so its filter only runs near the pointer. No canvas, WebGL, or 3D library is used.
- **Reduced motion.** With reduced motion on, the crystals, sparkles, haze, and aura stop animating. The cursor light and reflections still follow the pointer.

## [v0.6.0] - 2026-09-17 - The Nebula

### Added

- **The Nebula: a coding agent in its own tab (desktop).** Pick or create a project folder, open chats under it, and ask an agent to read, change, and run things in that folder. The tab sits above The Portal in the sidebar and in the command palette. Design and spike results are in `docs/adr/0003-nebula-deepseek-harness.md`.
  - **Three model tiers per chat.**
    - **Low** uses OmniRoute `auto/coding`.
    - **Medium** uses the first NVIDIA NIM model that answers, in this order: Kimi K3, DeepSeek V4 Flash, Nemotron 3 Ultra, then OmniRoute. A model is skipped for a minute if it has no key, is missing from the endpoint's model list, or fails before producing output; the turn then moves to the next model, with a note in the chat.
    - **High** runs Claude Code on your own Anthropic account, even when `~/.claude/settings.json` routes Claude Code through a gateway.
    - Low and Medium share one DeepSeek Harness session. Switching to or from High hands over a summary of the conversation, marked by a divider.
  - **Effort and modes like Claude Code.**
    - Effort is low, medium, high, extra high, or max, and applies to Claude Code on High.
    - Modes are **Auto** (runs tools without asking; a small amber dot marks it), **Manual** (an Allow once / Deny card for each tool request, on every tier), and **Plan** (reads and plans only; changes are refused).
    - Tier and effort are locked while a turn runs; mode changes take effect immediately.
  - **Your Claude skills and MCP servers come along.**
    - DeepSeek chats get the skills from `~/.claude/skills` and enabled plugins, and the local MCP servers from Claude Desktop, Claude Code, and enabled plugins. Each server can be turned off in Settings.
    - A server that fails to start no longer blocks the chat: the chat opens without MCP servers and a banner says so.
    - claude.ai connectors cannot be shared, because they sign in on claude.ai.
  - **Stop a running turn.** While the agent works, the send button turns into a red Stop button, and Esc stops from anywhere on the tab. The agent is asked to cancel; if it has not stopped within 3 seconds, or you press Stop again, its process is ended. Pending approval cards are cancelled, unfinished tool calls are marked failed, and the chat says "Stopped." instead of showing an error or trying the next model.
  - **Chat history.**
    - Click a project folder to open a new chat in it (an unused one is reused). The arrow next to it collapses and expands the folder.
    - Chats are grouped by project, pinned first, then newest. They can be renamed, pinned, and deleted. Removing a project leaves its folder alone.
    - Transcripts, including tool calls and approvals, are saved after every message and reopen after a restart. Sessions resume where they left off.
  - **Token counts per model.** The toolbar shows this chat's total, or the project's total while the chat is still empty. Its popover breaks usage down per model, for the chat, its project, and all time, with a reset. Project totals are kept when chats are deleted and are rebuilt from saved chats the first time this version starts. Claude counts are exact. DeepSeek Harness only reports context size, so those counts are estimates, marked with ≈.
  - **Model names come from your settings.** Badges, skip notices, token rows, and the Medium tooltip show the model ids you configured, so a slot you changed (for example to `z-ai/glm-5.3`) is never reported under its default name. Saving settings warns when NVIDIA NIM does not list a Medium model id, since Medium would otherwise skip it silently. Turns no longer end after 60 seconds: a prompt waits as long as the agent works.
  - **No search bar on this tab.** Like Terminal and The Portal, The Nebula hides the global search bar and ignores its shortcuts, including the global palette hotkey.
  - **A swirling nebula.**
    - The background is a WebGL nebula that blends three colours you choose and turns at a speed you set, with optional twinkling four-point stars at a density you set. Change it from the gear in the tab or in Settings.
    - It pauses when hidden and draws a still frame when reduced motion is on.
    - It releases its GPU context when you leave the tab, and falls back to CSS gradients when WebGL is unavailable.
  - **Settings → The Nebula.**
    - NVIDIA NIM and OmniRoute API keys: write-only, stored in Crystal OS's own DeepSeek Harness folder, never shown again.
    - Endpoints and model ids for every tier, and the High tier's Claude model.
    - The projects folder.
    - The MCP server list.
    - The nebula look.
- **DeepSeek Harness runtime.** The first visit offers to install `@deepseek-ai/dsh@0.1.5-rc.1` with npm into `%APPDATA%\com.crystalos.desktop\dsh` (needs Node.js 22+). It never touches `~/.dsh`. The version is pinned in `src-tauri/src/harness/mod.rs` because the harness is a developer preview.
- **Native harness module** (`src-tauri/src/harness/`). Twenty new commands:
  - spawn one DeepSeek Harness process per project folder and one Claude Code process per High chat;
  - pass the processes' output to the page line by line;
  - store chats with atomic writes.

  Every child process joins a Windows Job Object, so agents, their MCP servers, and anything they started end when Crystal OS exits or the page reloads. Claude Code's argument list is built only from validated enums, ids, and paths, never prompt text, and every `ANTHROPIC_*` / `CLAUDE*` variable is removed from its environment. API keys and MCP server environment values stay in Rust.

## [v0.5.6] - 2026-09-16 - Portal keyboard shortcuts

### Added

- **Browser-style tab shortcuts for The Portal (desktop).** Three keyboard shortcuts work while a Portal app is on screen, matching common browser conventions: **Ctrl+Tab** cycles to the next connected app, **Ctrl+Shift+Tab** cycles to the previous one (wrapping at both ends), **Ctrl+W** opens the **Remove…** confirmation for the active app, and **Ctrl+R** reloads it. These only fire when the Portal is the active tab, no overlay is open, and the focus is not inside a text field. `Ctrl+R` in particular prevents Tauri's default behaviour of reloading the whole app, which used to drop you back on the Home tab while the child webview stayed visible over the page (`src/components/views/PortalPage.tsx`).

### Changed

- **Confirm dialog state lifted from navbar to page.** The `sign out` / `remove` confirmation dialog state was moved out of `PortalNavbar` and into `PortalPage`, so both the right-click context menu and the new keyboard shortcuts can open it. The navbar now receives `confirm` and `onConfirmChange` as props (`src/components/portal/PortalNavbar.tsx`).

## [v0.5.5] - 2026-09-15 - Locked page scrolling

### Fixed

- **The window no longer scrolls into empty space.** Nothing pinned the app's height before: `html` and `body` rolled freely and the tab's `<main>` panel could not shrink (it is a flex item whose `min-height: auto` keeps it as tall as its content), so whenever a page's content was taller or wider than the viewport the *whole window* scrolled — up, down, and sideways into blank space — instead of the panel scrolling. `html` and `body` are now `overflow: hidden` (`src/index.css`), the app shell is a fixed `h-screen` frame (`src/pages/Index.tsx`), and `<main>` is `min-h-0` so it carries the scrolling. Every tab now scrolls inside its own content area: long pages scroll in the content panel, the Tasks board keeps its own horizontal scroll, and the sidebar and search bar stay put.
- **Terminal and Portal frames fit the shell.** Their heights were sized for the old, unbounded layout and are now set to the shell's real content box (`calc(100vh - 4rem)` on desktop, `calc(100vh - 7rem)` on mobile), so no residual scrollbar sits between them and the window edge.

## [v0.5.4] - 2026-09-15 - Themed app pill hover

### Changed

- **Portal app pills light up in the theme colours on hover.** Hovering an app pill in the Portal navbar now gives it a gradient border running between the theme's two accent colours, a glow around the pill, and theme-tinted text with a soft glow: lavender for **Void swirl**, gold for **Event horizon**, and ice blue for **Stargate blue**. The app's icon glows too. Before, hover only brightened the text and faintly tinted the border. The active pill keeps its own style, and the Back / Forward / Reload / Open in browser buttons are unchanged. Each theme defines a new `--portal-hover-text` colour (`src/index.css`).
- **Themed navbar tooltips.** Every tooltip in the Portal navbar was the system tooltip. They are now small cards in the Portal theme: gradient border, glow, and the label in the theme's text colour. App pills show the app name with "Right-click for options, drag to reorder" below it (in the web build, "Opens in a new tab"); **Connect an app**, **Back**, **Forward**, **Reload**, and **Open in browser** show their names. Tooltips always open above the control, over the page header, because the app's webview draws above anything placed below the navbar. The browser-control tooltips line up with their button's right edge so they stay inside the window. All use a new `PortalTip` helper (`src/components/portal/PortalNavbar.tsx`).

## [v0.5.3] - 2026-09-15 - Home shortcut

### Added

- **Clickable sidebar logo.** The Crystal OS mark at the top left of the sidebar (the "C" when collapsed, the full name when expanded) is now a button that opens **The Pulse** (home) from any page, including Terminal and Portal. It has a hover fade, a keyboard focus ring, and a "Go to home" label for screen readers (`src/components/layout/Navigation.tsx`).

## [v0.5.2] - 2026-09-15 - Loading screens

### Added

- **Start-up splash.** The window no longer opens on an empty screen. `index.html` now contains a "Crystal OS / Loading…" splash (a crystal mark, the name, and a sweeping progress bar) that paints before the app bundle loads. React replaces it on its first render, and `AppSplash` (`src/components/layout/AppSplash.tsx`) shows the same splash while the saved session is restored, replacing the old spinner. The native window also gets a dark `backgroundColor` in `tauri.conf.json`, so there is no white frame before the page draws. Animations stop under *reduce motion*.
- **Portal loading skeleton.** While an app's page loads, the Portal frame shows a skeleton of a web app (icon rail, list column, message area) tinted by the current Portal theme, with a "Loading <app>…" badge (`src/components/portal/PortalSkeleton.tsx`). It replaces the "Opening <app>…" spinner.

### Changed

- **Portal webviews stay hidden until their page has loaded** (`src-tauri/src/portal.rs`). Before, a new app showed WebView2's dark background until the site painted. A webview is now hidden on creation and on **Reload**, **Back to home page**, and **Sign out**, and shown (with the usual fade-in) when the page-load hook reports the page finished, provided that app is still the one on screen. A 20-second timeout (`LOAD_TIMEOUT`) shows it anyway if the page never finishes. **Back** and **Forward** do not hide the app.

## [v0.5.1] - 2026-09-15 - Terminal tabs

### Added

- **Up to 5 terminals in parallel.** The Terminal page has a tab strip above the frame (`src/components/views/TerminalPage.tsx`): one tab per shell, **+** to open another, **×** or middle-click to close one, and an `n/5` counter. Each shell runs on its own pseudoconsole and keeps running while another tab (or another page) is shown, so a long build in one tab does not block the others. The last remaining terminal cannot be closed. Returning to the Terminal page selects the tab used last.
- **Tab shortcuts** while a terminal has focus: **Ctrl+Shift+T** opens a tab, **Ctrl+Shift+W** closes the current one, **Ctrl+Tab** / **Ctrl+Shift+Tab** cycle through tabs.
- New commands `terminal_list`, `terminal_open`, and `terminal_close`, each allowlisted in `capabilities/default.json`. `terminal_open` refuses a sixth shell (`MAX_SESSIONS` in `src-tauri/src/terminal.rs`, mirrored as `MAX_TERMINALS` in `src/lib/terminalNative.ts`).

### Changed

- `terminal_attach`, `terminal_restart`, `terminal_write`, and `terminal_resize` now take the shell's `id`. `terminal_attach` no longer starts a shell; the page lists running shells and opens one only when there are none. **Refresh** restarts only the selected shell and keeps its tab position.
- Output events are routed per shell by a new `TerminalHub` in `terminalNative.ts`, which holds a new shell's early output until its view attaches and drops events from closed or refreshed shells. `TerminalStream` now handles a single session only.
- All running shells are killed when the app quits.
- Tests: `terminalNative.test.ts` covers routing between shells, early output, Refresh, and remounting (8 tests); `terminal.rs` adds a test for the session limit.

## [v0.5.0] - 2026-09-14 - The Portal

### Added

- **The Portal.** A new sidebar tab (orbit icon, above Terminal) that runs external web apps such as Discord and Instagram as real, signed-in pages inside Crystal OS (`src/components/views/PortalPage.tsx`). Its own navbar across the top holds one pill per connected app, a **+** to connect more, and **Back / Forward / Reload / Open in browser** for the app on screen. The palette has an **Open The Portal** row.
  - **Connecting apps.** **+** opens a dialog with eight presets (Discord, Instagram, WhatsApp, Messenger, X, Reddit, Slack, Telegram) and a **Custom app** form that takes a name and any `https://` address. With no apps yet, the page shows the presets directly. Google sites and Spotify are not offered: Google blocks sign-in inside embedded webviews, and WebView2 has no Widevine DRM for Spotify playback.
  - **Managing apps.** Drag pills to reorder them. Right-click a pill for **Reload**, **Back to home page**, **Open in browser**, **Sign out…** (clears that app's cookies and storage only), and **Remove…** (also deletes its saved data). Both destructive actions ask first. The list, order, and last app used are saved in localStorage (`crystal-os-portal-apps`, `crystal-os-portal-active`).
  - **Stays signed in and running.** Each app is a native child webview of the main window (`src-tauri/src/portal.rs`) with its own data folder in `%APPDATA%\com.crystalos.desktop\portal\<app id>\`, so sessions survive restarts and never mix. Apps load on the first Portal visit of a session and then keep running while you use other tabs, so calls and message sockets stay connected. Switching apps fades the current page out and the next one in.
  - **Unread badges.** Counts are read from page titles (`(3) Discord`, or a dot for `• Discord` / `* Slack`) and shown on each pill, with the total on the sidebar Portal button on every tab.
  - **Themes.** The Portal restyles the whole window while it is open: backdrop, sidebar, navbar, and an animated gradient ring around the app. Pick one of three in **Settings → The Portal**: **Void swirl** (default; violet and cyan nebula), **Event horizon** (black with a pulsing amber accretion ring), or **Stargate blue** (navy ripples, electric-blue shimmer, twinkling stars). Saved as `crystal-os-portal-theme`. Animations stop under *reduce motion*.
  - **Web build.** The tab still manages the app list, but clicking an app opens it in a new browser tab, with a note that embedding needs the desktop app (these sites refuse to load inside another page).
  - New commands: `portal_show`, `portal_hide`, `portal_fade_out`, `portal_nav`, `portal_open_external`, `portal_sign_out`, `portal_remove`, `portal_prune`, each allowlisted in `capabilities/default.json`. The capability has no remote entry, so the loaded sites cannot call any of them. App ids are checked (`[a-z0-9-]`, since they name folders) and only `https` addresses are accepted. Links a site opens to other domains go to the default browser; the site's own popups (sign-in flows) stay in the app.
  - Tests: `src/lib/portalApps.test.ts` and `src/lib/portalStore.test.ts` (25), plus 4 Rust tests in `portal.rs`.
- **Terminal look.** While the Terminal tab is open, the window turns black with a flickering static backdrop (`src/components/layout/TerminalStatic.tsx`), the shell sits in a glitching monochrome frame, and the sidebar and header switch to a matching monochrome style.

### Changed

- **The search bar is hidden on the Terminal and Portal tabs.** On the Portal it would open underneath the app, which draws above the page.
- Tauri's `unstable` feature is enabled, which child webviews need. With child webviews attached, Tauri no longer treats the main window as a webview window, so `window.rs` (hotkey and tray show/hide) and `pick_vault` now use the plain `Window` type.
- Tray **Quick Add** hides the Portal's app while its dialog is open, so the dialog is visible.

### Fixed

- The active-tab highlight in the collapsed sidebar is centred on its icon. The icon used to sit 12px from the highlight's left edge and 4px from its right.

## [v0.4.6] - 2026-09-14 - Terminal

### Added

- **Terminal tab (desktop).** A terminal icon above Settings in the sidebar opens a PowerShell terminal inside Crystal OS (`src/components/views/TerminalPage.tsx`). It uses xterm.js on a real Windows pseudoconsole (`portable-pty`), so colours, tab completion, history, and prompts that ask for input all work. PowerShell 7 (`pwsh`) is used when installed, otherwise Windows PowerShell. The palette has an **Open Terminal** row. The web build does not show the tab.
- **Refresh.** Programs installed after Crystal OS started are not on the shell's PATH, because a child process copies the app's environment from launch time. **Refresh** starts a new shell with PATH and the other variables read again from the registry (machine, then user).
- The shell keeps running while you use other tabs; coming back redraws the last 256 KB of output. Ctrl+C copies when text is selected and interrupts otherwise; Ctrl+V pastes. Ctrl+K and Escape go to the shell while the terminal has focus.
- New commands: `terminal_attach`, `terminal_restart`, `terminal_write`, `terminal_resize` (`src-tauri/src/terminal.rs`), each allowlisted in `capabilities/default.json`. The shell is killed when the app quits.

## [v0.4.5] - 2026-09-14 - Settings Page

### Added

- **Settings page.** A gear pinned to the bottom of the sidebar opens **Settings** (`src/components/views/SettingsPage.tsx`) with every desktop preference in one place: both global hotkeys, **Launch at login**, and the vault folder. On the web it lists the in-app shortcut and notes that the rest lives in the desktop app.
- **Search bar hotkey.** `Alt+Shift+Space` (desktop, global) shows Crystal OS and focuses the search bar. Saved as `paletteShortcut` in `settings.json`; the two global hotkeys cannot share a combo.
- **`Cmd/Ctrl + K`** focuses the search bar while Crystal OS is focused, on web and desktop. The bar shows the shortcut until focused.

### Changed

- **`Alt+Space` only shows or hides the window.** It no longer opens the search bar. A combo saved before this release (`globalShortcut`) keeps working for show/hide.
- `set_global_shortcut` takes an `action` (`"toggle"` or `"palette"`), `get_global_shortcut` and `set_global_shortcut` return both statuses, and `pause_global_shortcut` releases both combos while one is being recorded.
- The palette's **Change global hotkey** and **Change vault folder** rows are replaced by a single **Open Settings** row. **Launch at login** moved from the hotkey dialog to Settings.

## [v0.4.4] - 2026-09-13 - Always-On Hotkey

### Added

- **Launch at login (desktop).** The global hotkey used to work only after you opened Crystal OS yourself. Now the packaged app registers itself to start at sign-in (`tauri-plugin-autostart`; the `HKCU\...\Run` key on Windows, a LaunchAgent on macOS) with `--hidden`, so it waits in the tray and `Alt+Space` works right after login. On by default, and re-applied on every launch so the entry survives a reinstall. **Launch at login** in the **Change global hotkey** dialog turns it off; the choice is saved as `launchAtLogin` in `settings.json`. New commands: `get_launch_at_login`, `set_launch_at_login` (`src-tauri/src/autostart.rs`). Debug builds never register.
- **Single instance.** Opening Crystal OS while it is already running (for example from the Start menu while it sits in the tray) shows the existing window instead of starting a second process that could not claim the hotkey (`tauri-plugin-single-instance`).

### Changed

- **Closing the window hides it to the tray instead of quitting**, so the hotkey stays live. **Quit Crystal OS** in the tray still exits and stops the sidecar.
- The main window is created hidden (`"visible": false`) and shown in `setup` unless the app was started with `--hidden`, so a login launch never flashes the window.

## [v0.4.3] - 2026-09-13 - Native Vault

### Added

- **Native vault access (desktop).** The Archive, the home vault widget, the palette's note results, and Quick Add now read and write your Obsidian vault through Rust (`src-tauri/src/vault.rs`) instead of the sidecar's `/api/obsidian` routes. The desktop app no longer needs `OBSIDIAN_VAULT_PATH`.
  - **Commands.** `list_vault` returns every note's path, `mtime`, and size. `read_vault_file` and `write_vault_file` read and write one note. `watch_vault` restarts the file watcher. `get_vault_status` and `pick_vault` report and change the vault folder. Errors come back as `{ code, message }` with a stable code: `not_configured`, `missing`, `permission_denied`, `not_found`, `invalid_path`, `conflict`, or `io`.
  - **Folder picker.** On first launch, The Archive shows **Choose vault folder**, which opens the system folder dialog from Rust (`tauri-plugin-dialog`). The folder is saved as `vaultPath` in `%APPDATA%\com.crystalos.desktop\settings.json` and loaded at startup. **Choose / Change vault folder** in the command palette switches vaults later and shows the current folder.
  - **Live updates.** A recursive watcher (`notify-debouncer-mini`, 250 ms) emits `vault://changed` with the changed note paths. `useVaultLiveUpdates`, mounted once in `Index.tsx`, refetches every vault query, so edits, renames, and deletions made in Obsidian appear without a refresh.
  - **Incremental reads.** `src/lib/vaultNative.ts` caches parsed notes by `mtime` and only re-reads files whose `mtime` changed, 16 at a time. Frontmatter is parsed with `js-yaml`, since `gray-matter` needs Node; invalid YAML is ignored instead of hiding the note.
  - **Safe quick add.** Writes go to a temp file (`.<name>.crystal-tmp`) that is then swapped in, falling back to an in-place write if Windows refuses the swap. Each write sends the `mtime` it read. If Obsidian saved the note in between, Rust returns `conflict` and the append is redone on top of the new content, up to three attempts.
- **Error states in The Archive (desktop).** A saved folder that is gone at startup, for example renamed or on an unplugged drive, shows **Vault folder not found** with **Choose vault folder** and **Retry**. An unreadable folder shows **Vault folder is not readable**. The watcher restarts when the folder is reachable again. A note deleted while open shows **This note is gone** with **Close note**, instead of a generic error. These errors are not retried automatically.
- **`src/lib/vaultCore.ts`.** Note parsing, search ranking, tag filtering, frontmatter tag upsert, and quick-add formatting (`planQuickAdd`, `queryNotes`, `normalizeNotePath`), with no Node imports. Both the Node middleware and the desktop client use it.
- **`src-tauri/src/settings.rs`.** Shared read-modify-write access to `settings.json`, used by the hotkey (`globalShortcut`) and the vault (`vaultPath`). Writes hold a lock so the two cannot overwrite each other's key.

### Changed

- **The webview can only call app commands it is granted.** `build.rs` now declares every app command, and `src-tauri/capabilities/default.json` allowlists each one (`allow-list-vault`, `allow-get-global-shortcut`, and so on). The webview still has no fs, shell, or dialog plugin permissions. The vault commands accept only `.md` paths inside the picked folder: `..`, absolute paths, drive letters, NTFS stream names, `.obsidian`/`.trash`/`.git`/`node_modules`, and symlinks or junctions that lead outside are all refused. Tauri 2 has no fs allowlist in `tauri.conf.json`, so the scope is enforced in `vault.rs` and in the capability file.
- **`server/obsidian/vault.ts` and `plugin.ts` delegate to `vaultCore.ts`.** The API and responses are unchanged. `appendToNote` now writes the note in one call rather than a frontmatter write followed by an append.
- `hotkey.rs` reads and writes `settings.json` through `settings.rs`.

### Notes

- The web app and `npm run dev` still use the `/api/obsidian` middleware and `OBSIDIAN_VAULT_PATH`. The sidecar still serves those routes, but the desktop Archive no longer calls them.
- New dependencies: `tauri-plugin-dialog` and `notify-debouncer-mini` (Rust), `js-yaml` (npm), and `tempfile` for Rust tests.
- Tests: 9 Rust unit tests in `vault.rs` (path normalisation, escape attempts, ignored folders, stale-write conflicts, deleted notes, missing root, symlink escape, watcher filtering), plus `src/lib/vaultCore.test.ts` and `src/lib/vaultNative.test.ts`. Vitest: 152 passing.
- Not yet verified in a running desktop window.

## [v0.4.2] - 2026-09-13 - Tray Menu

### Added

- **System tray (desktop).** Crystal OS now has a tray icon with a menu: **Show / Hide Crystal OS**, a Pomodoro section, **Quick Add…**, and **Quit Crystal OS**.
  - **Icons.** Windows and Linux show a colour gem (`src-tauri/icons/tray/tray-color.png`, 32px). macOS uses a monochrome template image (`tray-template.png`, 44px for Retina) so the menu bar tints it for light and dark mode. Both are rasterised from the SVGs beside them with `tauri icon`.
  - **Clicks.** On Windows, left-clicking the icon shows or hides the window and right-clicking opens the menu. On macOS any click opens the menu. Show/Hide checks whether the window is on screen, not whether it has focus, because clicking the tray takes focus away from the window.
  - **Pomodoro.** A disabled status row shows the phase and time left (`Focus 24:12`, or `Focus 25:00 (paused)`). **Start** relabels itself **Pause** while the timer runs. **Reset** restores the current phase's full length. The tray tooltip shows the same countdown and updates every second.
  - **Quick Add…** shows and focuses the window, then opens the existing Quick Add dialog with an empty draft. Signed out, it just shows the window.
  - **Quit** exits the app; the sidecar is still killed on exit.
  - **IPC.** Tray → Rust → webview event → store. Rust emits `tray://pomodoro` (`"toggle"` or `"reset"`) and `tray://quick-add`. `src/lib/tray.ts` applies them and pushes `{ label, tooltip, running }` back through the `update_tray_pomodoro` command whenever that view changes. Rust keeps no copy of the countdown. The bridge starts in `main.tsx`, outside React, so it works on the login screen and on every page.
  - **Failure is not fatal.** If the tray cannot be created, the error is logged and the window and hotkey work as before.
- **`src-tauri/src/window.rs`.** Show, hide, and on-screen checks shared by the hotkey and the tray. The hotkey's toggle behaviour is unchanged.

### Changed

- **The Pomodoro timer keeps running when you leave the Tasks page.** Its state moved out of `PomodoroTimer.tsx` into a module-level store (`src/lib/pomodoro.ts`, read with `usePomodoro`). Previously navigating away unmounted the component and threw the countdown away.
- **The Pomodoro countdown no longer drifts.** Time left is computed from a wall-clock deadline instead of subtracting one second per `setInterval` tick, which a throttled background webview could delay. Covered by `src/lib/pomodoro.test.ts` and `src/lib/tray.test.ts`.

### Notes

- Closing the window still quits the app rather than hiding it to the tray.
- The web app is unchanged. `initTrayBridge()` and `useTrayQuickAdd` are no-ops outside Tauri and load `@tauri-apps/api` only through dynamic imports.

## [v0.4.1] - 2026-09-13 - Global Hotkey

### Added

- **Global hotkey (desktop).** `Alt+Space` summons Crystal OS from any app and opens the existing command palette with its input focused and any previous query selected. Pressing it again while Crystal OS has focus hides the window. There is no second palette: the hotkey drives `CommandPalette.tsx`.
  - **Toggle.** A hidden or minimised window is restored, centred, shown, and focused. A window that is visible but behind another app is focused where it is, not moved. The window only hides when it already has focus.
  - **Registered in Rust at startup** (`src-tauri/src/hotkey.rs`, via `tauri-plugin-global-shortcut`), so the combo works before the webview has loaded or anyone has signed in. Rust emits `palette://open` after showing the window; `useGlobalHotkey` (`src/hooks/useGlobalHotkey.ts`) listens for it.
  - **Configurable.** "Change global hotkey" in the palette (desktop only, also found by typing "hotkey") opens a dialog that records a new combo. At least one of Ctrl, Alt, Shift, or Win is required, except for F-keys. The current combo is released while the dialog is open, so pressing it there is captured rather than hiding the window. **Reset to Alt + Space** restores the default.
  - **Persisted** as `globalShortcut` in `%APPDATA%\com.crystalos.desktop\settings.json`, next to the sidecar's `.env.local`. Other keys in that file are preserved. A combo is only saved once it registers, so the file never holds one that failed.
  - **Registration failure does not crash the app.** If another app already owns the combo at startup, Crystal OS starts normally, logs a warning, and shows a toast once the palette mounts; the palette row reads "not registered". If a new combo fails in the dialog, the error is shown inline and as a toast, and the previous combo is re-registered.
- **`src/lib/hotkey.ts`.** `acceleratorFromEvent()` turns a `keydown` into the plugin's accelerator format using `KeyboardEvent.code`, so the combo does not depend on keyboard layout. `formatAccelerator()` renders it for display (`Ctrl+Super+KeyK` becomes `Ctrl + Win + K`). Covered by `src/lib/hotkey.test.ts`.

### Notes

- There is no tray icon yet (planned for 1.3), so a window hidden with the hotkey can only be brought back with the hotkey. Closing the window still quits the app.
- The web app is unchanged. `useGlobalHotkey` is a no-op outside Tauri and loads `@tauri-apps/api` only through dynamic imports.

## [v0.4.0] - 2026-09-12 - Desktop App

### Added

- **Desktop app (Tauri 2).** `npm run dev:desktop` opens Crystal OS in a native window on the Vite dev server. `npm run build:desktop` produces a Windows installer. The web commands are unchanged and need no Rust. The reasoning is recorded in `docs/adr/0001-desktop-shell.md`.
  - **`crystal-api` sidecar.** The packaged app has no Vite server, so the vault and Google Calendar middleware ship as a Node single-executable (`scripts/build-sidecar.mjs`). Tauri launches it on `127.0.0.1:8787` and kills it on exit. It keeps the Supabase-JWT gate on every route and accepts cross-origin requests only from the Tauri webview. It reads `.env.local` from `%APPDATA%\com.crystalos.desktop\`.
  - **`src/lib/platform.ts`.** `isDesktop()`, `apiUrl()`, and `openExternal()`. `apiRequest` routes through `apiUrl`, so only the packaged app talks to the sidecar. The module has no top-level Tauri import, so the web bundle does not carry it.

### Changed

- **Google Calendar Connect opens the system browser on desktop.** Google refuses OAuth inside embedded webviews. The web app still navigates in place.
- **`server/obsidian/plugin.ts` and `server/calendar/plugin.ts` export `createObsidianMiddleware` and `createCalendarMiddleware`.** The Vite plugins and the sidecar share one implementation. Web behaviour is unchanged.

## [v0.3.2] - 2026-09-12

### Added

- **Escape closes overlays.** Pressing `Escape` now dismisses the event form and day panel in The Horizon, the transaction drawer in Financials, the task form in Tasks, and the category manager in both. Previously only the command palette, the Pomodoro timer, and the field-control popups responded to it; every other overlay had to be closed with its button or backdrop.
  - **`useEscapeKey`** (`src/hooks/useEscapeKey.ts`) — a shared hook backed by a module-level stack of handlers and a single `keydown` listener that is attached while at least one overlay is mounted. Only the most recently mounted overlay closes on each press, so stacked overlays peel off one at a time: with an event form open over a day panel, the first press closes the form and the second closes the panel.
  - Events that are already `defaultPrevented` are ignored, so an open `ThemedSelect`, `DateField`, or Radix popup inside an overlay closes first without taking the overlay with it. IME composition keystrokes are ignored too.
  - The event form will not close while a create or update is still saving, matching its backdrop.

### Changed

- **The Horizon — month grid shows up to 21 event dots per day.** Dots are smaller (`w-1.5 h-1.5`) and wrap into rows of seven inside a 54px column, instead of a single row capped at three. A day with a dozen events no longer looks the same as a day with three.

## [v0.3.1] - 2026-09-10

### Changed

- **The Archive — the left rail is now two independent scroll regions.** The tag cloud and the note list each take half the rail and scroll on their own, so a vault with several dozen tags no longer pushes the note list off the bottom of the panel. Previously the tags were an unbounded `flex-wrap` block above a single scroller: the more tags a vault had, the less of the list was reachable, and past roughly thirty tags none of it was.
  - The rail's height is fixed (`70vh`, or `calc(100vh - 13rem)` from `lg` up) rather than capped with `max-height`, because an equal split needs a definite height to divide. Both halves are `flex-1 basis-0 min-h-0`, so they share the space evenly when both overflow and the tag half still shrinks to its content when a vault has only a few tags.
  - The note count sits between them as a fixed divider, so it stays visible while either half scrolls.
  - The search field remains pinned above both.

## [v0.3.0] - 2026-09-07

Authentication and per-user data isolation. Nothing in the application is reachable without a session, and both the Obsidian and Google Calendar routes now require one.

**Breaking:** this release needs a Supabase project with `supabase/migrations/0001_auth_and_rls.sql` applied, plus `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in `.env.local` — the client throws at import if either is missing. Existing data is not migrated; the migration creates all five tables rather than altering them.

### Added

- **`AuthContext`** (`src/contexts/AuthContext.tsx`) — owns the Supabase session and nothing else, exposing `session`, `user`, `loading`, `signIn`, and `signOut`. It calls `getSession()` once on mount and subscribes to `onAuthStateChange` for the lifetime of the provider, so background token refreshes and sign-outs elsewhere are picked up.
  - `signIn` distinguishes a network failure from a rejected password: offline, or an error mentioning `fetch`, reports "Can't reach Supabase" rather than "invalid login credentials".
- **`LoginPage`** (`src/components/auth/LoginPage.tsx`) — an email and password form that calls `signIn` and renders whatever error comes back. It has no knowledge of Supabase. There is no registration flow by design; the single account is created in the Supabase dashboard.
- **`supabase/migrations/0001_auth_and_rls.sql`** — the first checked-in migration. Creates `tasks`, `transactions`, `task_categories`, `financial_categories`, and `settings`, each with `user_id uuid not null default auth.uid()` referencing `auth.users(id) on delete cascade`, a `user_id` index, RLS enabled, and four policies scoped to `auth.uid() = user_id`. The `update` policies carry both `using` and `with check`, so a row's `user_id` cannot be rewritten to hand it to another account.
  - `settings` has no surrogate id — its primary key is `(user_id, key)`, since `key` alone would collide across users.
  - Category foreign keys are `on delete set null`, so deleting a category leaves its tasks and transactions intact and uncategorised.
- **`requireUser`** (`server/auth/requireUser.ts`) — the per-request authorization check in front of both API plugins. It reads the bearer token and validates it through Supabase rather than by local signature verification, which stays correct whether the project signs with a symmetric secret or an asymmetric key. Successful validations are cached for 60 seconds, since browsing the vault issues many requests in quick succession; rejections are never cached, and expired entries are swept on write so a long-lived server cannot accumulate rotated tokens.
- **`apiRequest`** (`src/lib/apiRequest.ts`) — one helper for every call to the vault and calendar middleware. It attaches the access token at call time rather than at mount, so an hourly token rotation cannot leave a stale header, and it does so outside the react-query `queryKey`, so a refresh does not invalidate every cached query. Failures throw an `ApiError` carrying the HTTP status.
- **`shouldRetry`** — the shared react-query retry policy. 401 and 403 are not transient failures, so they are never retried; anything else gets one retry. Applied as the client-wide default in `App.tsx`, replacing react-query's default of three.
- **`seedDefaultCategories`** (`src/lib/seedCategories.ts`) — creates the starter categories as real rows on first sign-in and adopts the ids the database assigns. Only `name` and `color` are sent; `id` and `user_id` come from column defaults.
- **`npm run verify:rls`** (`scripts/verify-rls.ts`) — connects with the anon key and no session, and fails if any of the five tables returns a row or accepts an insert. Reading nothing is not proof on its own, so the script probes a write as well.
- Unit tests for `requireUser`, `apiRequest`, and `seedDefaultCategories`. `vitest.config.ts` stubs the two Supabase env vars, so the suite runs on a fresh clone with no `.env.local` and never touches real credentials.
- **`LICENSE`** — MIT.

### Changed

- `AppProvider` reads `user` from `AuthContext`, refuses to fetch while it is null, and clears tasks, transactions, categories, and daily focus on sign-out, so the previous session's data never lingers behind the login form. The fetch effect is keyed on `user?.id`, not `user`, because Supabase hands back a new user object on every hourly token refresh.
  - No `.eq("user_id", …)` filter appears anywhere in the data layer. RLS does that server-side; duplicating it in the client would be a second place to get it wrong.
- Every mutation in `AppProvider` reports a rejected write through a toast and the console instead of silently doing nothing. Each one previously checked `if (!error)`, which is how a rejected insert could close a form and leave no trace.
- The starter categories are seeded as rows rather than kept in memory with hand-written ids like `"work"` and `"salary"`. A task filed under one of those sent a non-uuid `category_id` to a uuid column and the insert was rejected. If seeding fails the in-memory defaults still render, so the UI is not empty, and the failure is surfaced.
- `setDailyFocus` sends `user_id` explicitly and conflicts on `(user_id, key)`. An upsert is `insert … on conflict do update` and must satisfy the insert policy's `with check` and, on collision, the update policy's `using` and `with check`; supplying `user_id` from the session removes any dependence on how the column default interacts with conflict resolution. It is the only upsert in the codebase.
- `Index.tsx` renders a spinner while the session lookup settles, then `LoginPage` when there is no session. `AppProvider` mounts inside that check, so it can never issue an unauthenticated query.
- **Connecting Google Calendar** is a button that fetches `/api/calendar/auth/start` and navigates to the URL it returns, rather than an `<a href>` pointed at that route — a top-level navigation cannot carry an `Authorization` header, so the route would have been unreachable once gated. The route replies `200 { url }` instead of `302`, and a failure renders inline.
- `useVault` and `useGoogleCalendar` drop their near-identical local `request` helpers in favour of `apiRequest`, and use `shouldRetry` in place of `retry: 1`.
- `README.md` documents the real schema. It previously listed `profiles` and `categories`, which do not exist, and claimed RLS policies scoped to each user while no user existed to scope to.
- `.gitignore` covers token and password stores, `.mcp.json`, Supabase local state and seeds, calendar and mailbox exports, HAR captures, and database dumps.

### Security

- **The Supabase anon key is no longer hardcoded.** It sat in `src/lib/supabase.ts` across ten commits and remains in git history, so the project it belonged to has been retired in favour of a new one; both values now come from `VITE_` env vars. They are still public at runtime by design — RLS is what protects the data.
- **The dev server no longer binds every network interface.** `server.host` was `"::"`, which served `/api/obsidian/*` and `/api/calendar/*` — the entire Obsidian vault and the connected Google Calendar — to any device on the same network, with no authorization check on either. It is now `127.0.0.1`. Running under Docker or WSL2 would have to return to `0.0.0.0`, at which point the route gating carries the burden alone.
- **Both API plugins require a valid session.** The Obsidian plugin checks authorization before it checks whether a vault is configured, so an unauthenticated caller cannot even probe the machine for one. Missing server-side auth configuration returns 503 rather than failing open.
  - `/api/calendar/auth/callback` is the one exemption, and has to be: it is a redirect issued by Google's servers, which will never carry our `Authorization` header. It keeps its own protection — a random `state` nonce, verified on return, expiring after 10 minutes.
- Row Level Security is enabled on all five tables, replacing unconditional `anon` access.

## [v0.2.5] - 2026-09-06

### Added

- **Command palette: "Add a new event"** — a quick action, always offered alongside Quick Add, that opens The Horizon's create-event form for today from any tab.
- `showEventForm` / `setShowEventForm` on `AppContext` — UI-only, never persisted — so the palette can request the form and The Horizon can honour it once mounted.

### Changed

- `CalendarPage` consumes the request in an effect that waits for the calendar status query to settle, so a still-loading `connected === false` cannot swallow it, and clears the flag either way so it never re-fires on a later visit.

## [v0.2.4] - 2026-09-06

### Fixed

- **The Vault — number rounding.** The savings running total is rounded to cents before it reaches the chart, and both Y axes format ticks to two decimals, so floating-point accumulation no longer surfaces as `1234.5600000000002` on an axis or in a tooltip.
- **The Vault — chart hovering.** Recharts tooltips inherited the page's own colours and rendered near-invisible text on the dark surface. Cash Flow, Category and Savings tooltips now set explicit content, label, and item colours, and the Savings tooltip formats its value as currency instead of a bare number.

## [v0.2.3] - 2026-09-06

### Added

- **Themed field controls** (`src/components/ui/field-controls.tsx`) — `ThemedSelect`, `DateField`, and `TimeField`, drop-in replacements for the native `<select>`, `<input type="date">`, and `<input type="time">`.
  - Popups render in a portal, so a dialog's overflow or stacking context can never clip them, and are pinned to their trigger with fixed coordinates that flip above when the viewport has no room below.
  - Panels re-measure after render, reposition on scroll and resize, and dismiss on outside pointer-down or Escape.
  - `ThemedSelect` options accept an optional colour swatch, used for task and transaction categories.
  - `DateField` wraps the shadcn calendar, parses `YYYY-MM-DD` at local noon so DST never shifts the day, honours `min`, and supports an optional `clearable` placeholder for The Horizon's "Repeat until".

### Changed

- Every native `<select>`, date, and time input across The Engine, The Vault, The Atmosphere, and The Horizon now uses the themed controls. The browser's own popup rendered as OS chrome — a white sheet on Windows/Chrome — punched through the dark glass theme.
- `color-scheme: dark` on `:root`, so remaining native chrome (number spinners, scrollbars, browser pickers) stays dark.
- `tailwind.config.ts` imports `tailwindcss-animate` and `@tailwindcss/typography` as ES modules instead of calling `require()`.

## [v0.2.2] - 2026-09-06

### Added

- **Today on the Horizon** — a full-width widget on The Pulse showing the day's Google Calendar events: a count, all-day events first, then events sorted by start and end time, each with a friendly 12-hour time range. Clicking it opens The Horizon.
  - Reads the same `localStorage` key as The Horizon, so the widget follows whichever calendar you picked there.
  - Queries local midnight to local midnight and then filters by date, so a multi-day event that merely overlaps today is shown with its end date rather than as a stray row.
  - Distinct copy for the not-connected, error, and empty states — it never renders a bare zero when Google Calendar simply is not wired up.

## [v0.2.1] - 2026-09-06

### Added

- **Skeleton loaders** (`src/components/ui/dashboard-skeletons.tsx`) — per-widget placeholders that match the shape of the content they stand in for: weather, AI smart summary, daily focus, Today on the Horizon, and the vault widget.
- A `shimmer` keyframe and animation in `tailwind.config.ts`, plus a `.skeleton-shimmer` utility in `src/index.css` — a tinted glass block with a highlight sweeping across it, which degrades to a static tint under `prefers-reduced-motion: reduce`.

### Changed

- `Skeleton` takes a `variant` of `"shimmer"` (default) or `"pulse"`, and is `aria-hidden`; the wrappers announce the busy region instead, so screen readers hear one status rather than a pile of empty blocks.
- The Pulse's widgets render these skeletons while loading, replacing the ad-hoc `animate-pulse` divs that were inlined in `HomePage.tsx`.

## [v0.2.0] - 2026-09-06

The Horizon — the calendar tab now reads and writes a real Google Calendar
instead of rendering local tasks.

### Added

**The Horizon — Google Calendar integration**

- Vite middleware plugin (`server/calendar/plugin.ts`) serving Google Calendar over `/api/calendar/*` on both the dev server and `vite preview`. `googleapis` is Node-only, so every Google call happens server side and the browser bundle only ever sees JSON.
  - `GET /api/calendar/status` — `{ configured, connected, account? }`, which drives the whole tab.
  - `GET /api/calendar/auth/start` — redirect to Google's consent screen.
  - `GET /api/calendar/auth/callback` — exchange the code and store the refresh token.
  - `POST /api/calendar/auth/disconnect` — revoke the grant and forget the token.
  - `GET /api/calendar/calendars` — the calendars available to pick between.
  - `GET /api/calendar/events` — list events for a `calendarId` and `timeMin`/`timeMax` window.
  - `POST /api/calendar/events`, `PATCH|DELETE /api/calendar/events/:id` — event CRUD, with `?scope=single|all` for recurring events.
- OAuth layer (`server/calendar/oauth.ts`): consent URL generation, code exchange, token revocation, and a status probe that reports a revoked grant as disconnected rather than as a live token.
- Event layer (`server/calendar/events.ts`): calendar and event listing, create/patch/delete, and the mapping between Google's schema and the app's own event shape.
- `.env.local` writer (`server/calendar/envFile.ts`) that rewrites a single key's line as raw text, so comments, key order, and `OBSIDIAN_VAULT_PATH` all survive untouched.
- Date flattening — Google's `date`/`dateTime` union becomes the `YYYY-MM-DD` + `HH:MM` strings the rest of Crystal OS already uses, and an all-day event's exclusive end date is shifted back so it reads inclusively. Wall-clock parts are read straight off Google's strings, so an event shows the time its own calendar reports, not the server's.
- Recurrence — the event form composes and parses a single `RRULE` (daily/weekly/monthly/yearly with an optional end date). Listing uses `singleEvents`, so a series arrives as instances and an edit or delete asks whether it means *this event* or *all events*; leaving the repeat field alone never rewrites the series.
- Rewritten calendar page (`src/components/views/CalendarPage.tsx`) — month grid and 30-day agenda view, a day panel, an event form with all-day/timed, location, description and recurrence fields, a delete confirmation dialog, a calendar picker coloured by each calendar's own colour, and a connect/disconnect panel that names the missing environment variable when the integration is not configured.
- `useGoogleCalendar` hook — React Query bindings (`useCalendarStatus`, `useCalendarList`, `useCalendarEvents`, `useCreateEvent`, `useUpdateEvent`, `useDeleteEvent`, `useDisconnectCalendar`) that surface the API's own error messages instead of a bare status code.
- The selected calendar is remembered in `localStorage`.
- 33 unit tests: 21 over the event mappers (all-day boundaries, timezone handling, RRULE round trips, validation) and 12 over the `.env.local` writer (upsert, removal, comment and EOL preservation).

### Changed

- The calendar tab is now **The Horizon** and shows Google Calendar events. The previous local view — habit-streak heatmap, drag-and-drop weekly task board, and task day modal — has been replaced; tasks remain on their own tab.
- `.env.example` documents `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, and `GOOGLE_REFRESH_TOKEN`.
- README: Google Cloud setup steps, the endpoint table, the token/date/recurrence behaviour notes, and the updated project structure.

### Security

- The client secret and refresh token never reach the browser; only the refresh token is persisted, and the access token lives in process memory where `googleapis` refreshes it automatically.
- The `GOOGLE_*` keys are deliberately not `VITE_`-prefixed, so nothing is inlined into the client bundle.
- The consent flow carries a random `state` nonce that is verified on callback and expires after 10 minutes.
- Request bodies capped at 64 KB, matching the vault API.
- Deleting an event is the only destructive action in the app and is behind a confirmation dialog.

### Dependencies

- Added `googleapis`, `dotenv`.

## [v0.1.0] - 2026-09-05

First tagged release. Crystal OS is a personal productivity dashboard — tasks,
calendar, finances, weather, Pomodoro — with an Obsidian vault wired in as a
first-class surface.

### Added

**The Archive — Obsidian vault integration**

- Vite middleware plugin (`server/obsidian/plugin.ts`) serving the vault over `/api/obsidian/*` on both the dev server and `vite preview`. `fast-glob` and `gray-matter` are Node-only, so all vault work stays server side and the browser bundle only ever sees JSON.
  - `GET /api/obsidian/notes` — list notes, with `?q=` search, `?tag=` filter, and `?limit=`.
  - `GET /api/obsidian/notes?path=<rel>` — read a single note including its body.
  - `POST /api/obsidian/quick-add` — append `{ text, notePath?, tags? }` to a note.
- Vault engine (`server/obsidian/vault.ts`): frontmatter parsing, title derivation, tag normalisation, markdown stripping for excerpts, and an mtime-keyed note cache.
- Ranked search — title (exact > prefix > substring) beats tags beats path beats body, with a snippet returned for body matches so the UI can show why a note matched.
- Quick Add appends a `- **HH:MM** text` bullet under a `## YYYY-MM-DD` heading, creating the note and any parent directories when missing. New notes fall back to an `inbox` tag so untagged captures stay findable.
- Frontmatter tag upsert that patches the YAML textually: the existing list style (inline `[a, b]` or block `- a`) is preserved and no other key is reformatted.
- The Archive page (`src/components/views/ArchivePage.tsx`) — searchable note list with tag chips and a GFM markdown reader that renders frontmatter, tags, and status. Obsidian wikilinks (`[[Note]]`, `[[Note|alias]]`) resolve to in-app navigation; unresolved links stay plain text instead of becoming dead anchors.
- Quick Add dialog (`src/components/QuickAddDialog.tsx`) — capture text, optional target note path, and tag entry with suggestions drawn from the vault's existing tags. Failures keep the dialog open so text is never lost.
- Vault widget on the home dashboard: recent notes, top tags as filters, and a quick-add shortcut.
- `useVault` hook — React Query bindings (`useVaultNotes`, `useVaultNote`, `useQuickAdd`) that surface the API's own error messages, so "OBSIDIAN_VAULT_PATH is not set" reaches the user instead of a bare status code.
- 42 unit tests over the vault engine covering path safety, tag normalisation, search ranking, frontmatter upsert across YAML styles, and quick-add appends.

**Command palette**

- Vault notes now appear in palette results, searched server-side across note bodies (2+ characters, debounced 250 ms).
- Quick Add is always offered as the first row, seeded with whatever has been typed.
- Selecting a note result opens it in The Archive.

**Elsewhere**

- `archive` tab in the sidebar and bottom navigation.
- `useDebouncedValue` helper in `src/lib/utils.ts`.
- `.env.example` documenting `OBSIDIAN_VAULT_PATH`.
- Weather section: current conditions and a 7-day forecast for saved Ontario locations, plus a home-dashboard widget.
- Category management UI for task and financial categories.

### Changed

- `AppContext` carries vault UI state (`selectedNotePath`, `showQuickAdd`, `quickAddDraft`) so the palette, the home widget, and The Archive can drive one another.
- Vitest now collects from `server/**` in addition to `src/**`.
- `@tailwindcss/typography` added to the Tailwind plugin list for the note reader.
- README rewritten: the Obsidian layer, the real dev port (8080), the actual environment variables, and the current project structure.

### Security

- Every vault filesystem access goes through `resolveVaultPath`, which rejects absolute paths, drive letters, and any traversal escaping the vault root.
- `OBSIDIAN_VAULT_PATH` is deliberately not `VITE_`-prefixed, so the vault location is never inlined into the client bundle.
- Request bodies capped at 64 KB, capture text at 10,000 characters, tags at 12 per request and 60 characters each, validated against the Obsidian tag charset.

### Dependencies

- Added `fast-glob`, `gray-matter`, `react-markdown`, `remark-gfm`.
