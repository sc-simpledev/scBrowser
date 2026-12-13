# Suggestions: refinements for scTerra

Only ideas that are still open. Built ones are taken out once they ship; CONTEXT.md and the git history say what each round built. Each one names where it lives so it can be picked up on its own, roughly in order of how much difference it would make day to day.

## Convenience: more from what's already there (brainstormed for 1.0.3)

Built from this list in 1.0.3: open a download when it's done, drag a finished download out of the panel, a note with Open when one finishes, clear finished downloads from the panel, archive chats, and drop files on a project. Still open:

174. **Run a project's scripts.** The terminal lists `package.json` scripts (and a Makefile's targets) to start with one click, each in its own terminal tab, with "Send what it printed" per tab (`TerminalDrawer.tsx`).
175. **Always open files like this.** In the downloads panel, a finished PDF or image can be set to open by itself next time, per kind of file, as Firefox offers (`DownloadsPanel.tsx`, a setting by extension).
177. **The command palette opens the downloads panel and sends a tab.** Hide the toolbar and scTerminal are in Ctrl K since 1.1.7; Open the downloads panel (not the page) and Send this tab to a device are still missing (`packages/shared/src/privacy.ts`, `paletteActions` in `window.ts`). *Cost: small; two more lines in a long list.*
178. **Drag tabs into and out of groups.** Dropping a side tab on a group's name adds it; dragging a group's name moves the whole group (`VerticalTabs.tsx`, `TabGroupHeader.tsx`).
179. **A project's own model and style.** A project can pick the model and reply style its chats use, so a study project can be patient and a work one terse (`ProjectsView.tsx`, `projectPrompt`).
180. **Move chats by dragging.** Drop a chat from the sidebar onto Projects or a project's page to move it there; Shift-click to pick several to archive or delete together (`ChatSidebar.tsx`).
181. **Open a day again.** In History, a day's heading offers Open all, and a folded site's row opens all its pages from that day (`HistoryPage.tsx`).
182. **The side panel remembers per site.** Pin a chat to a site, so opening the assistant there brings that chat back (`AssistantPanel.tsx`, chat flags).
183. **Real icons on new tab shortcuts.** Once a site has been visited, its shortcut uses the icon already saved for it, still without contacting anyone when the new tab opens (`NewTabPage.tsx`, `siteIcons.ts`).
184. **Bookmarks by keyboard.** Arrow keys move through the bookmarks page, Enter opens, F2 renames and Delete removes (`BookmarksPage.tsx`).
185. **The toolbar hides itself in more places.** Per workspace, or always while a video plays full width, as an option of Hide the toolbar (`App.tsx` `HidingToolbar`).

Everything from the earlier lists has been built: 62 (hide the toolbar) and 151 (a terminal) were the last, in 1.0.3.

## Refinements of what's already built (brainstormed 1 December 2026)

All sixteen (186 to 201) were built in 1.0.4; CONTEXT.md says how.

## New ideas (brainstormed 1 December 2026)

203 (tabs opened from a page sitting under it) was taken out, and the tab tree itself was removed in 1.1.2 at the owner's request: tabs nested under their opener sometimes stopped working until closed. Don't bring it back. 204, 205 and 208 were built after 1.1.1.

202. **A note on a tab.** One line of your own on any tab ("reply by Friday"), shown in its hover card and found by tab search, kept through sleep, archive and restart (`Tab.tsx`'s hover card, `TabManager` snapshot).
206. **Let a site keep its own shortcuts.** In the padlock: "Let this site use its own keys", so Ctrl K in Slack or GitHub reaches the page instead of scTerra's palette; Ctrl T, Ctrl W and Ctrl L always stay scTerra's (`shortcuts.ts`, `before-input-event`, a per-site setting).
207. **A volume for each tab.** Now playing gets a slider per tab, set on the page's players the way its own controls would and kept for the site (`media.ts`, `NowPlaying.tsx`).
209. **Terra Code on a schedule.** Like Briefs, but for a project: "every morning, run the tests and tell me what broke", starting a session that waits under Needs you with its findings and never changes files without asking (`briefs.ts`'s scheduler, `SessionsBoard.tsx`).
210. **The reading list keeps a copy.** Saving to the reading list also keeps a readable copy, so it opens on a train or after the page changes, with "Open the live page" at the top (`readingList.ts`, `savePage.ts`, `ReadingPage.tsx`).

## Refinements of what's already built (brainstormed 6 December 2026)

Each one improves a feature scTerra already has; none needs a new service. 216 (Pause all) and 219 (sort a folder) were built in 1.1.7.

211. **What each tab costs.** A tab's hover card shows how much memory it's using, and Memory Saver sleeps the heaviest idle tabs first instead of only the oldest (`memorySaver.ts`, `TabManager.sleepOldest`, `app.getAppMetrics()` by the tab's process, `Tab.tsx`'s hover card).
212. **The address bar learns your picks.** Typing "gh" and choosing the same suggestion a few times makes it the first one for "gh", kept on this computer (`packages/shared/src/omnibox.ts` ranking, a small typed-to-picked table).
213. **Permissions that forget themselves.** Camera, microphone, location and notification grants for a site you haven't opened in 90 days are taken back, with a line in the padlock saying so, as Chrome does (`permissions.ts`, the site's last visit from history).
214. **Time on each site.** History's day view says how long each site was the tab in front that day, counted and kept on this computer only (`HistoryPage.tsx`, `TabManager`'s active time).
215. **Downloads that learn a folder.** After two files from one site, or of one kind, are moved to the same folder, the panel offers "Always save these here", which makes a download rule (`DownloadsPanel.tsx`, `downloadRules.ts`).
217. **Changes marked on the watched page.** Opening a page whose watch fired scrolls to the new text and marks it, as Read aloud marks its sentence, using the added lines the watch already works out (`pageWatch.ts`'s `diffWatchText`, a CSS highlight like `READ_ALOUD_CSS`).
218. **Side groups that fold themselves.** An option to fold every side-tab group except the one holding the tab in front, so long lists stay short (`VerticalTabs.tsx`, `TabGroupHeader.tsx`, a setting).
220. **How the focus session went.** When a focus or study session ends, its note says how long it ran and how many blocked sites it turned away (`focusTimer.ts`, a count kept by `blocker.ts`).

## Refinements and new ideas (brainstormed 7 December 2026, with 1.1.0)

Each was checked against the code first, so none of them is already there. 221, 223, 228 and 230 were built after 1.1.1 (176 was the same as 221); 224 (sites you zoomed) and 229 (Ctrl / for the shortcuts) in 1.1.7.

222. **Whole words in the find bar.** Beside Match case, a Whole words toggle, to find "cat" without "category". Electron 45's `findInPage` has no word option, so it would mark matches with a script in an isolated world, as find in all tabs reads text (`FindBar.tsx`, `TabManager.find`).
225. **Dark in the evening.** A theme choice that's light by day and dark from a time you set, checked like workspace hours (`nativeTheme.themeSource`, a timer in `browserCore.ts`).
226. **A denser sidebar.** Compact rows for side tabs and the sc:// sidebar, 28 px instead of 32, for long tab lists on small screens (`VerticalTabs.tsx`, `InternalApp.tsx`, a setting).
227. **Save a tab group as a set.** A group's menu gets Save as a tab set, which Archived tabs already keeps and can reopen on a timetable (`tabs:saved-sets`, the group menu in `menus.ts`).

## Cowork in the chat (brainstormed 7 December 2026)

Cowork in the Claude desktop app takes a task rather than a conversation. The owner chose to bring it into the main chat instead of a separate mode: since 1.1.3 a chat can work in a folder you pick, with file tools, a list of what changed and Undo (`coworkFiles.ts`, `OutputsCard.tsx`). 245 (a limit on a long job) was built in 1.1.7 as "Keep going?" after every 25 rounds, up to 100. What's left of the first list follows; each says roughly what it would cost.

233. **Change the plan while it runs.** The chat now shows the plan the model keeps with `update_plan` as a checklist that ticks off (after 1.1.1). Still open: reorder steps, strike one out or add one while it runs, sent to the model as a steer (`PlanCard.tsx`, the steer queue Terra Code uses). *Cost: small to medium.*
234. **Preview and attach what it made.** The chat now lists the files a reply changed in a folder, with Open, Show in folder and Undo (1.1.3, `OutputsCard.tsx`). Still open: a preview in place for Markdown, HTML, text and CSV, like Artifacts, and Attach to a chat (`ArtifactsView.tsx`'s viewers). *Cost: small to medium; HTML must stay in the sandboxed viewer.*
236. **The browser as its hands.** A step that needs a website runs the tab agent in a background tab, signed in as you, with a small live picture in the plan panel. Reading is free; every click that submits, buys or sends asks first, as agent mode does now (`ai/agent.ts`, `AGENT_PLAN_PROMPT`). *Cost: medium to large. Pages can carry instructions, so the "page text is data" rule and approvals must stay, and it should be off for sites with saved cards.*
237. **Keeps working while you do something else.** Since 1.1.7 a notification says when a reply is done or waits for an answer. Still open: the reply carrying on with its tab closed, listed under "Working in the background" on the Tasks page (`tasks.ts`'s `backgroundTasks`, `ai:send` in `internalIpc.ts`, which today stops with its page). *Cost: medium; a reply no page shows needs somewhere to keep its approvals.*
240. **Skills for office work.** Short instruction files the model loads only when a task needs them: making a slide deck, building a spreadsheet from tables, renaming photos by date, filling a form from a PDF. They'd be kept like the palette's skills, and people could add their own (the skills store behind the palette). *Cost: medium, mostly in writing and testing each skill.*
242. **Repeat on a timetable.** "Every Monday at 8, gather my newsletters into one document." It uses the same timer as briefs and workspace hours, and runs only while scTerra is open (`briefs.ts` scheduling, `isWorkspaceSchedule`). *Cost: medium. Missed runs while closed need a clear note, not a silent skip.*
243. **Connected apps through MCP.** Mail, calendar and drive servers set up once in Settings, shared with Terra Code's MCP host, so a task can read a calendar or file a draft (`CoderMcpHost`, `mcp` in `coder.ts`). *Cost: small to reuse. The keys need the same care as Terra Code's.*

## After 1.1.2: apps, thinking and photos

246 (the thinking level in the side panel) was built after 1.1.3, in the reply style menu.

247. **Apps in native Wayland windows.** Apps now open on XWayland in a Wayland session (1.1.3), so an app that only runs on Wayland, or one already open as a Wayland window, can't be used. Still open: the XDG desktop portal's RemoteDesktop and ScreenCast, which ask the person once per session and capture through PipeWire (`desktopApps/drivers.ts`, a new driver). *Cost: large, and KDE and GNOME portals differ.*
248. **Vision from the provider, not the name.** Read whether a model takes pictures from what the provider lists (OpenRouter's input modalities, Ollama's capabilities) before falling back to `visionGuess` (`shared/ai.ts`, the model lists in `AssistantParts.tsx`). *Cost: small to medium, one request per provider, cached.*
249. **Apps tested on real Windows and Mac machines.** The PowerShell and macOS JavaScript for Automation drivers have only been reasoned through, not run (`desktopApps/drivers.ts`). *Cost: medium, and needs both machines.*
250. **A replay of what it did in an app.** Keep the pictures each step sent to the model, shown in the reply as a strip the person can step through, deleted with the chat (`chatTools.ts`, `SavedTurn`). *Cost: medium, plus disk space for the pictures.*

## After 1.1.3: files, documents and temporary chats

259 (the export lists the changes) was built after 1.1.3, and 258 (an artifact as PDF) in 1.1.7.

251. **Drop a folder on the box to work in it.** Dragging a folder from the file manager onto the chat box picks it, as the + menu does. The page can't be trusted with a path, so main confirms the folder with a small native prompt before granting it (`AssistantPage.tsx`'s drop handler, `cowork:pick`). *Cost: small to medium; one extra prompt per drop.*
252. **A project's own folder.** A project keeps a folder, and its new chats start working in it (`ProjectsView.tsx`, `cowork:remember`). *Cost: small. A folder that has moved needs a clear "pick it again".*
254. **Documents in the side panel.** Temporary chats came to the side panel after 1.1.3; its box still takes no documents (`AssistantPanel.tsx`, `withDocuments`). *Cost: small to medium, and the panel is narrow for a strip of documents.*
255. **Scanned PDFs.** A PDF with no text layer is sent as "no text", so its pages could go as pictures to a model that can see (`documentText.ts`, `parsePdf`, `newestPictures`). *Cost: medium; rendering pages needs a canvas in main or a hidden window, and pictures cost the model more.*
257. **The stop key on Wayland apps.** Ctrl+Alt+Shift+S only works while an app on XWayland has the keyboard. Electron's GlobalShortcutsPortal feature would make it work everywhere on KDE and newer GNOME (`desktopApps/index.ts`, a Chromium feature switch at start). *Cost: medium; the desktop asks the person to approve the shortcut once, and older GNOME has no portal.*

## The assistant and the side panel (brainstormed 9 December 2026)

Checked against the code first. Built in the same round: the side panel's thinking level and reasoning (246), temporary chats in the side panel (half of 254), the export's changes list (259), long sent messages folding with Show more, Esc to stop a reply, a draft kept per chat on the assistant page, Copy on a sent message in the side panel, and the side panel's button back to the newest message. Retry with another model (261) and a chat as PDF (270) were built in 1.1.7. Still open:

269. **Suggested follow-ups.** Two or three short next questions as chips under a reply, asked of the model with the reply and off by default (`ReplyContent.tsx`, a line in the system prompt). *Cost: medium; longer replies and more tokens on every reply.*

## scTerminal and apps (after 1.1.5's build, 10 December 2026)

Built in 1.1.5: scTerminal with sudo through the admin helper, `terra`, risky apps after a warning, several apps per reply, and Esc from anywhere. The address following the folder (272) and links in the output (274) came in 1.1.7. Still open:

271. **sudo and terra in zsh and fish.** scTerminal's `sudo` and `terra` come first on PATH through bash's `--rcfile`; zsh and fish read their own start files, so there `sudo` is the computer's own unless PATH already reaches scTerra's `bin` (`shellArgs` in `scTerminal.ts`: `ZDOTDIR` for zsh, `--init-command` for fish). *Cost: small to medium; a start file per shell that must still load the person's own, and tests only where those shells are installed.*
273. **Search what the terminal printed.** Ctrl+Shift+F over the scrollback. *Cost: small to medium; xterm's search add-on is a new package (a `pnpm install`), or a search over `printedLines` without one.*
275. **sudo remembered for a few minutes at the password level.** As sudo's own timestamp: one right password lets the same terminal run sudo again for 5 minutes (a root-held stamp per terminal in the helper). *Cost: medium; it weakens the password level for those minutes to the ask level, and the helper grows a state file.*
276. **Choose the shell.** Settings › About › scTerminal picks bash, zsh, fish or PowerShell (cmd on Windows), instead of `$SHELL` (`prepareTerminal`). *Cost: small; with 271 left undone, sudo would only follow the level in bash.*
277. **Always allow an app.** The warning for a risky app gets "Always for this app", kept per device, so a file manager the person trusts opens with no question (`control.ts`, a list in settings). Full auto (1.1.7) covers it for a watched task. *Cost: small; a yes given once stays for every later reply, including one that went wrong.*

## After 1.1.6's last round (11 December 2026)

Built in 1.1.6: scTerra AI's higher limits and the default-browser and Discord bonus, VPN failover, Remember admin rights on Windows, the window kept on its screen, and apps on Linux with nothing to install. Still open:

278. **Back to the chosen server when it returns.** After a failover, keep checking the server the person picked and move back once it has answered for a minute (`vpn.ts` `failOver`, a second health loop). *Cost: one more connection a second while away from it, and a second switch the person didn't ask for; a server that comes and goes would move them back and forth.*
279. **Windows updates through the admin helper.** As on Linux, Remember admin rights would install a downloaded update with no prompt, checked against the sha512 in the release feed's `latest.yml` (a third verb in `windowsAdmin.ts`'s helper). *Cost: medium; the SYSTEM task would then run an installer, so the hash check is all that stands between a planted file and SYSTEM until code signing (on hold) adds a signature check.*
280. **Apps on Wayland without XWayland.** Drive Wayland windows through the RemoteDesktop portal and libei, so apps that open as Wayland windows can be used too (`desktopApps/`, a new driver). *Cost: large; the desktop asks the person to allow it through a portal dialog each session, and window lists and pictures per window aren't offered by every compositor.*

## After 1.1.7: Full auto and the assistant (13 December 2026)

Built in 1.1.7: Full auto with its warning, Retry with another model, "Keep going?" for long jobs, a chat or an artifact as PDF, a notification when a reply is ready, Pause all, sorting a bookmarks folder, sites you zoomed, Ctrl / for the shortcuts, links and the folder in scTerminal, and chats in Ctrl K. Still open:

281. **Full auto in Terra Code.** Terra Code keeps its own modes (Plan, Ask, Auto-edit, Auto), and its Auto still asks before risky commands such as sudo, pushing and deleting outside the project (`CoderMode` in `packages/shared/src/coder.ts`, the command check in `coder/`). *Cost: medium; a shell that never asks can push, publish or wipe files outside the project, so it would need its own warning and a red bar like the chat's.*
282. **Full auto for one task only.** Full auto already ends when scTerra closes (1.1.7). A choice in its warning, "Only for this message", would also drop it back to Auto once the reply ends (`PermissionPicker` in `AssistantParts.tsx`, `send` in `AssistantPage.tsx`). *Cost: small; one more choice in a dialog that should stay plain.*
283. **Permissions in the side panel.** The side panel sends no permission, so it always works as Ask first, whatever the assistant page is set to (`AssistantPanel.tsx`, `state/assistant.ts`). A picker there, with Full auto's red bar, would let a short job run in the panel. *Cost: small to medium; the panel is narrow, and a second picker could disagree with the page's.*
284. **Notifications for Terra Code and the side panel in one setting.** Terra Code has its own "Notify me", the assistant page now has "Tell me when a reply is ready", and the side panel has none (`coderNotify`, `assistantNotify`, `replyNotice.ts`). *Cost: small; merging them changes a setting people already chose.*
285. **A PDF that keeps the pictures.** Save as PDF is made from the chat's text, so pictures sent in the chat aren't in it (`chatMarkdown` in `packages/shared/src/chatExport.ts`, `printPdf.tsx`). *Cost: small to medium; with pictures read in as data, a long chat's PDF gets large and slow to make.*
286. **Keyboard keys shown as keys on the shortcuts page.** The new "In the assistant" list shows its keys as plain text, while the rest of the page shows key caps (`KeyboardPage` in `SettingsExtras.tsx`, `Keys` in the UI kit). *Cost: small; the caps take more width in a narrow window.*
287. **Quick answers that never wait on a question.** The address bar's and New Tab's quick answers now run as Plan only, so nothing there asks, except reading a tab whose title or address looks private, which still asks and waits unseen until the answer is closed (`read_tab` in `chatTools.ts`, `Omnibox.tsx`, `NewTabPage.tsx`). A flag on the request that turns every question into a no would end it. *Cost: small; one more field on `AssistantRequest` and its check in `ipc.ts`, and a quick answer can then never read such a tab.*
288. **Retry's menu marks the reply's model by provider too.** It marks by model name alone, so the same name under two providers is marked twice (`RetryMenu` in `AssistantParts.tsx`). Saving the provider id with each reply would fix it. *Cost: small; one more field in saved chats, and older chats still mark by name.*
