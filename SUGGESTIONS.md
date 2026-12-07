# Suggestions: refinements for scTerra

Only ideas that are still open. Built ones are taken out once they ship; CONTEXT.md and the git history say what each round built. Each one names where it lives so it can be picked up on its own, roughly in order of how much difference it would make day to day.

## Convenience: more from what's already there (brainstormed for 1.0.3)

Built from this list in 1.0.3: open a download when it's done, drag a finished download out of the panel, a note with Open when one finishes, clear finished downloads from the panel, archive chats, and drop files on a project. Still open:

173. **Artifacts you can use in place.** Copy a report's text or a file's contents, or save it, from its card in Artifacts, without opening the chat (`ArtifactsView.tsx`, a new `artifacts:content`).
174. **Run a project's scripts.** The terminal lists `package.json` scripts (and a Makefile's targets) to start with one click, each in its own terminal tab, with "Send what it printed" per tab (`TerminalDrawer.tsx`).
175. **Always open files like this.** In the downloads panel, a finished PDF or image can be set to open by itself next time, per kind of file, as Firefox offers (`DownloadsPanel.tsx`, a setting by extension).
176. **Try a failed download again.** An interrupted download gets Try again in the panel and on the Downloads page, resuming where Chromium can (`downloads.ts` keeps the URL; `session.downloadURL`).
177. **The command palette knows the new switches.** Ctrl K finds Hide the toolbar, Open the downloads panel, Send this tab to a device and Open a terminal (`packages/shared` palette commands).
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

203 (tabs opened from a page sitting under it) was taken out: the tab tree (`tabTree`) already does it.

202. **A note on a tab.** One line of your own on any tab ("reply by Friday"), shown in its hover card and found by tab search, kept through sleep, archive and restart (`Tab.tsx`'s hover card, `TabManager` snapshot).
204. **Group tabs by site, without AI.** "Group by site" in the tab menu puts every site with three or more tabs into a group named after it, all on this computer, next to the AI's Organise tabs into groups (`menus.ts`, `tabs.setGroup`).
205. **Ask about a group.** "Ask about these tabs" in a group's menu opens the side assistant with the group's tabs already attached as chips (`tabs:group-menu`, `AssistantPanel.tsx`).
206. **Let a site keep its own shortcuts.** In the padlock: "Let this site use its own keys", so Ctrl K in Slack or GitHub reaches the page instead of scTerra's palette; Ctrl T, Ctrl W and Ctrl L always stay scTerra's (`shortcuts.ts`, `before-input-event`, a per-site setting).
207. **A volume for each tab.** Now playing gets a slider per tab, set on the page's players the way its own controls would and kept for the site (`media.ts`, `NowPlaying.tsx`).
208. **Copy a session's changes as a patch.** Review's ⋯ copies or saves the changes as a `git diff` patch, to paste into a chat or apply elsewhere (`coder:export` with a `patch` format, `CodeWorkspace.tsx`).
209. **Terra Code on a schedule.** Like Briefs, but for a project: "every morning, run the tests and tell me what broke", starting a session that waits under Needs you with its findings and never changes files without asking (`briefs.ts`'s scheduler, `SessionsBoard.tsx`).
210. **The reading list keeps a copy.** Saving to the reading list also keeps a readable copy, so it opens on a train or after the page changes, with "Open the live page" at the top (`readingList.ts`, `savePage.ts`, `ReadingPage.tsx`).

## Refinements of what's already built (brainstormed 6 December 2026)

Each one improves a feature scTerra already has; none needs a new service.

211. **What each tab costs.** A tab's hover card shows how much memory it's using, and Memory Saver sleeps the heaviest idle tabs first instead of only the oldest (`memorySaver.ts`, `TabManager.sleepOldest`, `app.getAppMetrics()` by the tab's process, `Tab.tsx`'s hover card).
212. **The address bar learns your picks.** Typing "gh" and choosing the same suggestion a few times makes it the first one for "gh", kept on this computer (`packages/shared/src/omnibox.ts` ranking, a small typed-to-picked table).
213. **Permissions that forget themselves.** Camera, microphone, location and notification grants for a site you haven't opened in 90 days are taken back, with a line in the padlock saying so, as Chrome does (`permissions.ts`, the site's last visit from history).
214. **Time on each site.** History's day view says how long each site was the tab in front that day, counted and kept on this computer only (`HistoryPage.tsx`, `TabManager`'s active time).
215. **Downloads that learn a folder.** After two files from one site, or of one kind, are moved to the same folder, the panel offers "Always save these here", which makes a download rule (`DownloadsPanel.tsx`, `downloadRules.ts`).
216. **Pause and resume everything.** The downloads panel's header gets Pause all and Resume all, and shows what's left to fetch in total (`DownloadsPanel.tsx`, `downloads.ts`).
217. **Changes marked on the watched page.** Opening a page whose watch fired scrolls to the new text and marks it, as Read aloud marks its sentence, using the added lines the watch already works out (`pageWatch.ts`'s `diffWatchText`, a CSS highlight like `READ_ALOUD_CSS`).
218. **Side groups that fold themselves.** An option to fold every side-tab group except the one holding the tab in front, so long lists stay short (`VerticalTabs.tsx`, `TabGroupHeader.tsx`, a setting).
219. **Sort a bookmarks folder.** A folder's menu offers Sort by name and Sort by date added, once, not as a mode that fights dragging (`BookmarksPage.tsx`, the bookmarks repo).
220. **How the focus session went.** When a focus or study session ends, its note says how long it ran and how many blocked sites it turned away (`focusTimer.ts`, a count kept by `blocker.ts`).

## Refinements and new ideas (brainstormed 7 December 2026, with 1.1.0)

Each was checked against the code first, so none of them is already there.

221. **Try a failed download again.** A download that was interrupted and can't resume gets Try again, which fetches its address once more into the same folder (a `retry` action in `downloads.ts`'s `act`, `DownloadsPage.tsx`, `DownloadsPanel.tsx`).
222. **Whole words in the find bar.** Beside Match case, a Whole words toggle, to find "cat" without "category". Electron 45's `findInPage` has no word option, so it would mark matches with a script in an isolated world, as find in all tabs reads text (`FindBar.tsx`, `TabManager.find`).
223. **Copy the page as a Markdown link.** The page menu and the palette put `[Title](address)` on the clipboard, as the tab menu already does for several tabs (`linksMarkdown` in `shared/tabs.ts`, `menus.ts`).
224. **Sites with their own zoom, listed.** Settings › Appearance lists every site you zoomed, with its level and a reset, as Chrome does (the saved zoom table, `SettingsPage.tsx`).
225. **Dark in the evening.** A theme choice that's light by day and dark from a time you set, checked like workspace hours (`nativeTheme.themeSource`, a timer in `browserCore.ts`).
226. **A denser sidebar.** Compact rows for side tabs and the sc:// sidebar, 28 px instead of 32, for long tab lists on small screens (`VerticalTabs.tsx`, `InternalApp.tsx`, a setting).
227. **Save a tab group as a set.** A group's menu gets Save as a tab set, which Archived tabs already keeps and can reopen on a timetable (`tabs:saved-sets`, the group menu in `menus.ts`).
228. **"/" to search on every page.** Settings already focuses its search on "/"; History, Bookmarks, Highlights, Archived tabs and Passwords would do the same (a small hook in `internal/`).
229. **Every shortcut at a glance.** Ctrl / opens a sheet of the browser's shortcuts as key caps, from the one shortcuts table, like Terra Code's ? sheet (`shared/shortcuts.ts`, the overlay, `Keys` in the UI kit).
230. **Forget a site from History.** A folded site's row in History gets Forget this site, the same as the page menu's, for a site you're not on (`HistoryPage.tsx`, the main process's forget-site action).
