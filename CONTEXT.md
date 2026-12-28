# scTerra: context for a new session

scTerra (formerly scDelta, and before that scBrowser) is an Electron browser for Linux, Windows and macOS with AI built in, inspired by Firefox and Dia. Its catchphrase is "Browse the World". The source is `sc-simpledev/scBrowser` (branch `main`, public); installers and update files go to the public `sc-simpledev/scTerra`, which never gets the source.

**Read this file first, then the note for what you're about to touch:**

| Working on | Read |
|---|---|
| The look, menus, sidebar and topbar, `sc://` pages, dragging, flags | [notes/interface.md](notes/interface.md), and `scstudios-ui/SCSTUDIOS-UI.md` before drawing anything |
| Web pages, tabs, ad blocking, printing, Google sign-in, DRM, what Electron can't do | [notes/pages.md](notes/pages.md) |
| The assistant, apps, Act on page, briefs, Terra Code, scTerra AI's server | [notes/assistant.md](notes/assistant.md) |
| VPN, admin rights, scTerminal, installers | [notes/system.md](notes/system.md) |
| The website or the film | [notes/website.md](notes/website.md), `promo/README.md` |
| End-to-end tests | [e2e/README.md](e2e/README.md) |
| A bug hunt, or what's untested | [notes/gaps.md](notes/gaps.md), [TESTING.md](TESTING.md) (the hand checklist) |
| A release | "Releasing and updates" below, [notes/releases.md](notes/releases.md) |

Also [SUGGESTIONS.md](SUGGESTIONS.md) (open ideas only: built ones are deleted), [Plan.md](Plan.md) (the first roadmap and design rules), [docs/auto-update.md](docs/auto-update.md), and `WHATS_NEW` in `packages/shared/src/updates.ts` (what each version added, as people read it).

**Keep it short:** after a round, change "Where things stand", put what a later session must know into the right note as how it works now rather than as a story of the round, add what nobody could check to `notes/gaps.md`, and add one line to `notes/releases.md`. Lists of what was fixed belong in commit messages. (This file was 172 KB until 1.2.3; the old one is `git show 30a7efa:CONTEXT.md`.)

## Where things stand (2026-12-28)

- **Latest published:** 1.2.4 (tag `v1.2.4` at `d56f1e1`, 2026-12-27): Site colours over the whole window; Now playing and the logo on a new tab; the magnifying glass picks another search engine; the new logo everywhere.
- **1.3.0, the Design Update, is on `main`, ready for the owner's tag** (2026-12-28): every part of the look can be changed at sc://design, with eight ready-made looks; Appearance and Layout moved there from Settings; a picked search engine shows as its icon; menus work by keyboard and the crowded ones are shorter. See "Design" in notes/interface.md.
- **The hosted Worker** was last changed in 1.2.2. The owner deploys it, and whether they have since isn't known here.
- **1.2.3 moved files:** `main/` is in folders by subject (see "Layout"), the side panel is `components/assistant/`, and `releaseNNN.test.ts` files are in `releases/`. Older commits and notes give the old paths.
- **Built:** a full browser (tabs down the side or across the top, groups, split view, workspaces, containers, private windows, installed sites, extensions with side panels, DRM), an AI assistant (side panel and sc://assistant with reports, projects, artifacts, briefs, agent mode), Terra Code (a coding agent like Claude Code, with git, GitHub, cloud and SSH runs), a VPN with a bundled Xray core, a password vault, folder sync, a focus timer and site blocker, and custom installers.
- **On hold until the owner says otherwise:** code signing (Authenticode, Apple), store distribution and extra update channels. Widevine VMP signing is separate and is done.
- **Settled by the owner, not to be brought back:** nested tabs (the tab tree, removed in 1.1.2), a separate Cowork mode (it's in the main chat), the website's "New in" list.
- **Hardly checked by a person:** macOS, most of Windows, and almost everything AI against a real model (tests use a mock).

## How to work with the owner

- **Commits, pushes and tags only when asked.** An instruction to commit covers only that round. When a message says "release as X", commit, push to `main`, wait for CI, and give them the tag command, without waiting for their test.
- Work directly on `main`, and pull first: a coworker commits there too. Commit with `git -c user.name=... -c user.email=...` using the last commit's author, as no git identity is set.
- Avoid needless pushes: every push runs CI, and Actions was once disabled for the account (1.0.3). `macos.yml` stays manual.
- Don't spend their AI credit without asking. Live requests to the hosted server use real keys.
- **Look:** what follows is for **the look scTerra comes with** (scSpace), which stays exactly as it is unless the owner asks. The other looks at sc://design may have pills, gradients, glass and big shadows (their choice, 1.3.0), but words must read at 4.5:1 in all of them, and new UI has to work in every one. Modern but not "vibe coded". `scstudios-ui/` is the reference (it replaced `theme.html`): read `SCSTUDIOS-UI.md` before drawing anything. Familjen Grotesk, one square corner (top left) on every shape, teal only for "on" and "do this", panels rather than bordered cards, nothing under 14px. No gradients, glass, pills or big shadows. Use tokens, not raw colours or sizes. Check new UI as screenshots, light and dark, before saying it's done, and in the other looks with `e2e/looks-capture.spec.ts`.
- Report honestly what was and wasn't tested, and say when something only ran against mocks.
- Rebuild the Linux beta after a round of changes and say where it is.
- Their desktop is Kubuntu (KDE Plasma) with a Windows-style theme, so screenshots can look like Windows. They use the packaged Linux build (the .deb is installed in `/opt/scTerra`), and have run Windows builds on a fresh profile. Nobody has run a Mac build.
- "A control was moved" means its place in the toolbar: Assistant, Profiles and More sit to the right of the address bar.
- They usually send a list of changes with screenshots. Work through all of it, then say plainly what couldn't be checked.

## Commands

pnpm isn't installed globally, so use `npx pnpm@10.34.9`.

```bash
npx pnpm@10.34.9 dev
npx pnpm@10.34.9 typecheck
npx pnpm@10.34.9 test
npx pnpm@10.34.9 build
npx playwright test --timeout 20000
```

End-to-end tests run the built app, so build first (`pnpm e2e:hidden` does not build). There are about 1,850 unit tests and about 700 end-to-end ones, some of them hand-run tools that skip themselves. Locally the suite runs on 3 workers; 5 overload the screen. [e2e/README.md](e2e/README.md) says where it runs, the hand-run tools and the pitfalls: **read it before writing or chasing an end-to-end test.**

To build and test the packaged app, fetch the Xray core once (packaging stops without it), build, then package. `electron-builder` packages whatever is already in `out/`. The beta lands in `apps/desktop/release/<version>/` (git ignores it).

```bash
node apps/desktop/scripts/fetch-xray.mjs
```

```bash
cd apps/desktop && npx electron-builder --linux AppImage deb
```

```bash
SCB_E2E_EXECUTABLE="$PWD/apps/desktop/release/<version>/linux-unpacked/scterra" npx playwright test --timeout 20000
```

The packaged app takes `--smoke-test` (a throwaway profile; passes once the interface and first tab load, exit 0 or 1 within a minute). For the AppImage outside a desktop: `--appimage-extract-and-run --no-sandbox`.

Server tests: `npm test` in `server/` (Node's test runner against the Worker with fake providers).

CI (`.github/workflows/ci.yml`) runs on pushes to `main` and pull requests: Linux typecheck, unit tests and the suite in two shards, Windows typecheck, unit tests and a smoke set, and a Worker job. Runs are cancelled by a newer push, and flaky tests retry. Installers (and so the NSIS compile) are only built when CI is started by hand with `installers` on (`gh api -X POST repos/sc-simpledev/scBrowser/actions/workflows/ci.yml/dispatches -f ref=main -f 'inputs[installers]=true'`). `macos.yml` is manual. `release.yml` runs on a `v*` tag.

## Layout

| Path | Contents |
|---|---|
| `apps/desktop/src/main` | Main process. `browserCore.ts` (once per process: VPN, vault, sync, updates, downloads, privacy, extensions, permissions, timers), `window.ts` (each window), `ipc.ts`/`internalIpc.ts`/`ipcRouter.ts`, `overlay.ts`, `menus.ts`. By subject: `tabs/` (`TabManager.ts`), `ai/` (assistant, `coder*.ts` for Terra Code, `chatTools.ts`, `webSearch.ts`), `desktopApps/`, `privacy/` (blocking), `vpn/` (with `tun.ts`, `systemProxy.ts`, `privateRoute.ts`), `system/` (admin rights, updates, the install window, DRM, starting again, window sizes), `terminal/`, `passwords/`, `extensions/`, `focus/` (timer and site blocker), `pageTools/` (link hints, previews, force dark, cookie banners, highlights, read aloud), `reports/`, `storage/`, `import/`, `internal/` (sc:// pages) |
| `apps/desktop/src/main/cloud` | The Terra Code runner for GitHub Actions and SSH servers, bundled to `out/cloud/runner.mjs` by `scripts/build-cloud-runner.mjs` and attached to each release as `terra-code-runner.mjs` |
| `apps/desktop/src/preload` | Bridges: `index.ts` (browser UI), `overlay.ts`, `internal.ts` (sc:// pages only), `installer.ts`, `extensions.ts`, `theme.ts` (`followTheme`), `pageExtras.ts` (tab preload extras) |
| `apps/desktop/src/renderer/src` | Browser UI in `components/` (the side panel in `components/assistant/`, the lists shared by New sidebar and New topbar in `components/lists/`), popups in `overlay/`, sc:// pages in `internal/` (Terra Code in `internal/code/`, the intro in `internal/welcome/`), the install window in `installer/`, shared pieces in `shared/` |
| `apps/desktop/build` | Packaging: `installer.nsh` (the Windows setup), `setup/` (its fonts and pictures), `art/installer-art.html`, `icons/` (16 to 512 px for hicolor), `apparmor-profile.tpl`, `background.png` (the Mac disk image) |
| `apps/desktop/scripts` | `fetch-xray.mjs`, `after-pack.cjs` (Linux launcher), `vmp-sign.cjs`, `installer-art.cjs`, `build-cloud-runner.mjs` |
| `packages/shared` | IPC contracts, settings, omnibox logic, reports, shortcuts, `updates.ts` (`WHATS_NEW`), `releases/` (the `releaseNNN.test.ts` files) |
| `packages/ai` | Providers, prompts and parsers for AI tasks, including Terra Code's protocol. No Electron |
| `packages/ui` | Tokens (`tokens.css`), the looks from sc://design (`design.css`, `fonts.css`), Tailwind theme, components (`Button`, `Menu`, `Checkbox`, `Notice`, `Segmented` …), `content.css` (replies and report designs) |
| `server` | The hosted AI service, a Cloudflare Worker (`worker.ts`, shared code in `src/`). `main.ts` was the deleted Deno app's entrypoint |
| `e2e` | Playwright tests. `app.ts` is the harness, `aiMock.ts` fakes OpenAI and Anthropic servers, `releaseNNN.spec.ts` per round |
| `index.html`, `docs/index.html`, `assets/` | The website (terra.scspace.app): landing page and downloads page |
| `promo/` | A short film of scTerra and what makes it |
| `notes/` | The notes by area listed at the top; `notes/old/` holds files nothing uses any more |

## Architecture rules

- The main process owns all state. Every IPC channel is declared in `packages/shared/src/ipc.ts` and validated in the main process.
- Tabs are sandboxed `WebContentsView`s. Native views draw above the browser UI, so popups that cover a page must go in the overlay view (`overlay.ts` and `renderer/src/overlay`). The overlay takes every click inside its bounds and can't let them through, so keep popup regions tight: `overlayBounds` only keeps what touches the most important popup, and tooltips clear as soon as the pointer moves.
- A native page view swallows mouse events over itself, so `layout:resizing` hides it while a sidebar or tab is dragged.
- `browserCore.ts` holds what exists once per process, and `window.ts` builds each window on top of it. Every chrome and overlay channel goes through `ipcRouter.ts`, which picks the handler by sender and refuses anyone else, as Electron allows one handler per channel. Tab ids are unique across windows. All windows open when quitting come back (`session:extra-windows`); one closed by itself doesn't.
- `sc://` pages get `window.scbInternal`, and the main process checks the calling frame. Websites must never reach them: navigation, redirects, iframes and `window.open` are all blocked. `sc://reader` shows the website's own HTML, so it counts as a website there (`mayOpenInternal` in TabManager.ts, and the image menu in menus.ts). Only sc://assistant may call `coder:*` (sc://code just redirects to `sc://assistant/?mode=code`).
- Page content is untrusted. It's read in isolated worlds and wrapped in `<page>` tags. Replies never render images or raw HTML.
- API keys, VPN links (they hold passwords) and the GitHub token stay in the main process, encrypted with `safeStorage`. Use only its async calls (`encryptStringAsync`, `decryptStringAsync`, `isAsyncEncryptionAvailable`): with KDE Wallet the old synchronous ones report no encryption at all. Dev builds use `basic_text`, so only packaged builds show this. The toolbar and `sc://vpn` only see names, hosts and ports.
- Nothing goes to an AI provider unless the person acts. Respect the per-site AI off list. The address bar's answer card only runs once someone picks Ask scTerra, and never includes page text.
- Agent mode needs approval for every click, entry and navigation, except when the chat's `act_on_page` runs it in Auto (the owner's choice, after 1.1.1): then only what `alwaysAsks` matches (in the step, the page's title or its address) asks. Private fields are refused in `ai/agent.ts` in every mode, not left to the model.
- Terra Code only reaches files inside the chosen folder (paths through `realpath`, `inside()`), and asks before changes (unless the person lets edits through; plan mode makes none) and before every command not covered by a rule. Deny rules refuse without asking; `isSafeCommand` runs without asking; `isRiskyCommand` asks even in Auto mode. Project hooks and MCP servers need the person's yes again whenever their hash changes.
- Parsing PDFs happens in a separate utility process. OCR runs in the sandboxed `sc://pdf` page from files in the app. No scan leaves the computer.
- The new tab picture reaches `sc://newtab` only through the internal bridge, stays in the profile folder and isn't synced.
- The sync folder only ever holds ciphertext. The passphrase isn't stored; the derived key is kept with `safeStorage`.
- Crash reports and usage stats are opt-in, and hold no addresses, titles or error messages (`scrubStack`).
- Page loads are screened in `PrivacyService.attach`, before anything is sent. Category checks hold the load for up to 6 seconds, then let it through.
- Site icons are saved as data addresses in `site_icons`, only for bookmarked hosts, so drawing the bar contacts nobody.
- Private windows skip history and icon saving, and take no AI keys. They're separate processes with their own throwaway folder, and follow the main window's VPN (see notes/system.md).
- Developer tools sit in their own `WebContentsView` beside the page. They must be opened with `mode: 'detach'`, or DevTools opens its device toolbar as a separate window. `isDevToolsOpened` stays false in this mode and `devtools-closed` comes late, so `TabManager` keeps its own record.
- Installed sites (`webApps.ts`) are windows of kind `app`: one tab, a slim bar. Their shortcuts run the browser with `--sc-app=<url>`, http and https only.
- HTTP sign-in passwords go straight to Chromium and are never stored. The box closes if the page navigates away.
- Workspaces: `TabManager.snapshot()` only returns the open workspace's tabs. Use `allContents()` for anything that must reach every tab.
- **Passwords:** the vault is sealed with a key derived from the master password (or, with no master password, a random key sealed by the keychain). Passwords reach a renderer only through `passwords:reveal` on the `sc://passwords` bridge; the list under fields shows usernames only. Filling is by request, or on load when `passwordAutoFill` is on and exactly one login matches, top frame only, origin rechecked at that moment. Logins saved for a frame's own origin fill only by request from the key menu, in the frame's main world. Save offers count only real clicks and keys, hold the login in the main process for a minute at most, and also watch pages while the vault is locked (the owner's choice; `passwordOfferLocked`). Addresses fill only on request; there's deliberately no card autofill. Never synced, not in private windows.
- Google sign-in pages see Electron's own user agent; every other site sees the clean Chrome one. Never call `setUserAgent` on a tab during a navigation (Chromium reloads and drops it): `googleSignIn.ts` sets the header per request and `preload/internal.ts` what scripts read. Electron keeps one listener per `webRequest` event per session, so anything else needing `onBeforeSendHeaders` (GPC, the Web Store's client hints) shares that one.
- Links and `window.open` from websites become tabs. Unless they ask for `noopener` or open in the background, the tab holds the real popup and `window.opener` works. `window.close()` shows up as `close` on its `WebContents`. The pop-up blocker refuses `window.open` more than 5 s after the page's last real click or key.
- Pages close through `unloadPage` (`waitForBeforeUnload`, "Leave site?" answered yes, 1.5 s at most), on sleep, tab close, window close and quit, so sites that save state in `beforeunload` (Discord's token) keep it. Never `contents.close()` a page directly.
- Tooltips on `sc://` pages are Radix and must keep `pointer-events: none`, or they take the clicks of whatever's under them.
- Word, slides and saved report files are rebuilt in the main process from the report's blocks, so only plain text reaches them (no docx dependency: `reportDocx.ts` writes the zip). Saved reports carry a CSP blocking scripts and requests; PDFs print that file in a hidden window with scripts off. AI-written files preview on `sc-preview:` with a CSP that blocks every request.
- The VPN defaults to just the browser. Whole-computer modes must always undo themselves: the system proxy's old values are saved first and a watcher restores them after a crash; the TUN script runs as root and removes its routes when its control goes. Never start either without the person choosing it. These settings stay out of sync (`LOCAL_SETTINGS`). Connect-at-start holds pages on a dead proxy port before any tab loads, and failing stays closed on purpose.
- `javascript:` addresses only run through `openAddress` from the browser UI, never on `sc://` pages; `TabManager.navigate` and `create` refuse them.
- App links (`mailto:`, `claude://`) go through `appLinks.ts` after asking; "Always allow" is per site and scheme (`app:<scheme>` in the permissions table).
- Page translation goes to Google's unofficial dictionary-extension address (`ai/googleTranslate.ts`), only for pages asked for. It can start refusing at any time; it never falls back to spending AI credit.
- Extensions open in `extensionPopover.ts` by default; `extensionDisplay: 'window'` brings back the library's windows. `chrome.sidePanel` is our own (`preload/extensions.ts`, `extensionPanel.ts`); that preload must be registered before the library's, which freezes `chrome`.
- scTerra's own pages follow the theme and the look from sc://design through marks on the root (`followTheme` in each preload, from `ui:look`, which only scTerra's own pages are sent), not the media query: in Electron 45.2.1 on Linux no page sees `prefers-color-scheme: dark`. Websites still get the system's query; `forceDark` is for them.
- Claude calls use the official SDK; other providers use the OpenAI-compatible adapter.

## Releasing and updates

1. Set `version` in `apps/desktop/package.json`, add a `WHATS_NEW` entry (every version needs one; GitHub release bodies are empty) and a `packages/shared/src/releases/releaseNNN.test.ts` that checks it leads. The app shows only the newest entry after an update, so a version that was never published gives its notes to the next one; the previous release test should find its version by number, not by position. Update README if shortcuts changed.
2. Commit, push to `main`, and wait for CI to pass: a release doesn't wait for it. A push doesn't compile NSIS; if the Windows setup changed, run CI by hand with installers first.
3. Tag to match and push the tag: `git tag -a v1.0.7 -m "scTerra 1.0.7"`, then `git push origin v1.0.7`. Only a tag publishes. A Claude cloud session may only push branches, so the owner pushes the tag: `git fetch origin && git push origin <commit>:refs/tags/v1.0.7` tags the exact commit that passed CI and needs no git name or email.
4. `release.yml` checks the tag against the version, creates a draft on sc-simpledev/scTerra (or reuses one left by a failed run of the same tag), builds Linux, Windows, Apple silicon and Intel Mac with `RELEASE_TOKEN`, VMP-signs Windows and both Macs through EVS, smoke-tests each packaged app, and publishes the draft as Latest only when every build passes (16 files, `latest-mac.yml` listing both Macs, plus `terra-code-runner.mjs`).
5. Follow it with `gh api repos/sc-simpledev/scBrowser/actions/runs?per_page=5` and `…/runs/<id>/jobs`, then add a row to [notes/releases.md](notes/releases.md).

If a run fails before publishing: a flake gets its failed jobs rerun on the same tag (`gh api -X POST repos/sc-simpledev/scBrowser/actions/runs/<id>/rerun-failed-jobs`); a code fix gets committed, CI passes, and the tag moves to it (`git tag -fa`, `git push -f origin vX`), reusing the draft. Never move a tag once its release is published. The owner chose not to delete releases, so the `v0.5.2` and `v0.6.4` tags and empty drafts are still on sc-simpledev/scTerra for them to delete by hand.

Release pitfalls already met: the smoke test ends with `app.exit`, which skips `will-quit`, so any timer must stop on `quit` (`onQuitting` in browserCore.ts) or it reads the closed database (exit 7 on Macs); Windows checks out `\r\n` and its temp folder has short names (`RUNNER~1`, so resolve paths with `realpath`); tests with Linux paths or modes must skip on Windows, and updater tests are pinned to Linux; a Mac's temp folder is really `/private/var/folders/…` (1.1.3's first tag failed there, as CI never runs on a Mac, so a Mac-only test failure first shows in the release: running `macos.yml` by hand first finds one); a test mustn't wait for a program with `execFileSync` while something with a short timeout runs in its own process (1.3.0's first tag failed twice on the Intel Mac, where `pgrep` took over 300 ms); Windows PowerShell's `Expand-Archive` failed, so `fetch-xray.mjs` uses `%SystemRoot%\System32\tar.exe`; the Apple silicon runner has sat queued before (0.3.1 and 0.3.3 were published without it).

**In the app:** `updater.ts` checks 30 seconds after start and every 4 hours, downloads itself (retries after 10 s, 1 min, 5 min; a download stalled 90 s is cancelled and retried), and its session follows the VPN. AppImage replaces itself; Windows installs on restart (silently, `/S --updated`); .deb asks for a password at Restart to update; unsigned Macs replace their own bundle through `macUpdate.ts` (Squirrel.Mac refuses unsigned updates). After an update a What's New chip shows once. Settings can go back a version (`updates:previous` reads the public releases API, 60 calls an hour per address, on demand only). electron-updater reads `releases.atom` and release downloads from github.com, not the API, so updates use no API rate limit. Copies older than 0.2.0 can't update themselves.

**apt for Linux (asked in 1.0.7, not built):** would need a GPG signing key as an Actions secret, a signed index written in `release.yml`, somewhere to serve it (GitHub Pages: 1 GB site, 100 GB a month soft limit; or a Cloudflare Worker redirecting to release assets), the .deb adding its source and key, and the in-app .deb updater stepping aside. About a day plus testing on Kubuntu; no GitHub rate limit for users.

## Names left alone after the renames

`sc-simpledev/scBrowser` (the coworker's clone points at it), `@scbrowser/*` packages, the `scdelta-sync.bin` file so sync keeps working, and reading old `scdelta-report` blocks in saved chats.
