# Known gaps

What bug scans found and left, and what no person has checked. Take a line out once it's fixed or confirmed. The scans' long lists of what they fixed are in git history (`git show 30a7efa:CONTEXT.md`).

## For the owner to decide

- A certificate error has no way past, so a NAS or router with its own certificate can't be opened.
- Clearing history keeps groups closed from their menu.
- Importing bookmarks drops `javascript:` ones on purpose (`release101.test.ts`), so an exported file brought back loses scripts, which matters more now they can be dragged in.
- Deleting a Terra Code session leaves its separate copy and any cloud run; removing the copy could lose uncommitted work.
- A downloads panel that opened by itself stays up when the page is pressed, where every other popup closes.
- The assistant's Bubbles and Cards keep room under each reply for the buttons that show on hover.
- The hosted server: deploying the Worker from 1.2.2, logging upstream failures, and the dashboard's `MAX_OUTPUT_TOKENS`.
- `read_url` in a chat can reach local-network addresses if a page's text steers the model, and MCP tools marked `readOnlyHint` run without asking.

## Bugs known or suspected

Mostly from reading the code, not from seeing them happen.

**Tabs and pages**
- Starting in a workspace that wants the VPN doesn't turn it on. A background tab that only records the microphone may sleep. A link clicked within about 1.5 s of closing the last window may be lost. Archiving idle tabs ignores "keep awake" sites.
- `blob:` links have no link rows in the page menu. Links from a sidebar site open in the active tab's container. A page watched from a container tab is checked in the default session. A permission asked for in a link preview is never shown. In an installed site's window, `open_tab` gives the wrong tab id.
- A website can load scTerra's own script and style files from `sc://`, which tells it the browser is scTerra but nothing about the person or their look.
- On Linux the system draws tiny window buttons over the page while the toolbar is hidden.
- While a reply runs, the side panel's This page button is cut short, and Geist Mono hides the share of the context used. A busy picture behind a new tab can take large words under 4.5:1 in places. At 200% zoom in a window near its smallest, with the smallest font at 20, most of scTerra's pages scroll sideways.
- Web pages see a blur when one of scTerra's menus opens (the overlay takes the keys), so a page's own dropdown may close. The "Use system menus" flag is the way round.
- Per-site lists other than the blocker compare exact hosts, so `site.com.` escapes them; `siteContent.ts` and `study.ts` look sites up as plain keys.
- Focus rings on tabs down the side are trimmed at the scroller's edge. The overlay and the pages have no error boundary, so a render error would blank them.

**VPN and admin rights**
- `releaseSystemProxy` forgets the saved proxy even when putting it back failed (keeping it needs care: the next start would save scTerra's own as the person's). Leaving a VPN workspace while it's connecting leaves the VPN on. Two profiles could fight over the system proxy.
- Nothing compares an installed helper's `HELPER_VERSION`, so one from an earlier build keeps its old script until the option is turned off and on. `dpkg -i … || apt-get install -f -y` could take scterra away if dpkg failed for another reason.
- Windows' TUN script writes `status`, `result` and `error` into the person's folder, which a junction could redirect.

**Documents and data**
- A PDF at a one-time address is fetched twice, so it may not open. Reading a scan covers 30 pages, in English. A page opened from the reading list counts as read at once.
- `xlsxText` names sheets by file number, not the workbook's relationships, and includes phonetic runs. `coworkPath` takes Windows device names (CON, NUL). A rename that changes only letter case is refused, or gets "(1)", on Windows and the Mac.
- Two logins on one site with the same name overwrite each other in a CSV import. Download rules past 50 and site lists past 500 show but aren't saved. Imported bookmarks lose their dates. `passwords:import` has no size limit.
- With three or more computers sharing a folder and one still on 1.2.4, an older value of a look setting can come back (about 1 in 4,000 made-up runs). A tint picked on one still on 1.2.4 doesn't show here while a colour of the person's own is set.
- If the sync folder write works and the base write fails, tabs sent to this device are taken from the folder but not opened.
- A countdown counts sleep up to its end, and the Focus page can trail the sidebar's timer by 30 seconds.

**AI and Terra Code**
- The checks that keep apps' control out of admin and password windows read English titles, with the program's own name beside them on Windows and Linux. The always-ask words are English only.
- A quick answer that reads a tab with a private-looking title asks where nobody can see it (SUGGESTIONS 287). A watched page's `alert()` may show a message box.
- Terra Code: a language server installed outside the project starts without asking; in edits mode the model can change files that trusted formatters run; a command given as a list is joined with spaces; undo for `/add-dir` files is lost after a restart, and undoing a command that moved a file out of an ignored folder may delete it; an undone deletion of a script loses its executable bit; removing a separate copy also removes it for sessions forked from it; the explore helper has no cap on calls at once; Files stops at 500 entries a folder.
- JSON in a reply that starts with "title" shows as a report, on purpose.

**Windows**
- On Windows xray, reg and PowerShell start without `windowsHide`, dev servers may outlive quitting, Ctrl C can't stop a running program in the terminals (pipes, not a console), the mouse's Back button may go back twice, and app control sends arrow keys without the extended flag.

**Small and long-running**
- An update that's ready stops later checks until a restart. `Limiter.active` (server), `siteNotifications`' `recent` and `downloads`' sessions grow a little over a long run. The Deno tests in `server/src/*_test.ts` aren't run in CI. `flags.ts` writes its file in place.

**Seen once on CI, passed on its retry:** `phase10.spec.ts:613` (installing a site as an app, 2026-12-26).

**Never read in any scan:** `x11Client.ts`, `xwayland.ts`, part of `ReportPane.tsx`, long paths and extensions on Windows.

## Not yet checked by a person

Ask about these when the work touches them.

- **macOS:** anything at all. Nobody has run a Mac build.
- **Windows:** the setup program on real Windows 10 and 11, TUN, Remember admin rights (UAC, the scheduled task, wintun from Program Files, the uninstaller), Make default, scTerminal, menus with a real mouse, two screens at different scales, 125% and up, dragging links in from other programs.
- **Real AI models:** nearly everything (reports, briefs, tools, Act on page, apps, Full auto, Terra Code, cloud runs, thinking replay, voice). It needs the owner's OK to spend credit.
- **Apps:** KDE or GNOME with a real window manager, Wayland, Flatpak and Snap apps, the stop bar and stop key on a real desktop, and "Always for this app" with a real file manager. Only LibreOffice Writer on a virtual screen has been driven.
- **Updates:** only the AppImage has been seen updating itself. Not Windows, the .deb, Macs or going back a version.
- **VPN:** real servers with failover, TUN and the system proxy on a real desktop, the starting VPN's real list, and (1.2.3) a private window through a real server.
- **DRM:** Netflix, Spotify or any real licence server.
- **Printing:** a real printer, "flip on short edge" on paper, Windows and the Mac.
- **Blocking and QR codes (1.2.3):** the real lists were fetched, built and tried on made-up pages here (ready 2.6 s after a first start; no measurable delay to a page of 3,000 rows). Real websites weren't, as this container can't reach them: whether video sites' adverts go, whether any site breaks, and QR codes in real pictures and on scaled screens.
- **The new logo (1.2.4):** the Windows setup was compiled and clicked through under Wine only; no real Windows, Mac Dock, disk image or KDE taskbar.
- **The looks at sc://design (1.3.0):** no real Windows or Mac screen has shown one, nor "Your system's" font on Kubuntu. Every ready-made look and every choice alone was pictured, light and dark, and the pictures looked through; mixtures of choices were not (there are thousands). Windows' contrast themes were only emulated, and a chat's PDF only looked at. Glass and big shadows weren't timed on a slow computer. An older scTerra sharing a sync folder was tried with the real apps, on Linux.
- **Site colours, Now playing and the engine picker (1.2.4):** tried with made-up pages, icons and a tone playing in a page. Not with real sites' colours, real players, or what the other engines answer.
- **Real sites:** Discord across sleep and restart, the pop-up blocker, cookie banners, autoplay, password fill and save on multi-step sign-ins, the Chrome Web Store, a real extension's side panel.
- **Claude and ChatGPT in the side panel (1.2.3):** tested with local pages standing in for both, never claude.ai or chatgpt.com, which this container can't reach: signing in, Google's sign-in window, uploads, the microphone, and whether either site objects to the browser.
- **GitHub and servers:** a real device sign-in, creating and pushing a repository, an Actions cloud run, a pull request, a run over SSH, MCP sign-in.
- **The Linux desktop:** the hiding sidebar's slide and drags with KWin and Wayland, a touchpad's swipe between workspaces, the screensaver with two screens, New topbar and its lists, menu and taskbar icons after installing the .deb, and admin rights through a real password prompt.
- **People:** a screen reader, and a Japanese, Chinese or Korean input method (`shared/composing.ts`).
