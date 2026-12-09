# scTerra: context for a new session

scTerra (formerly scDelta, and before that scBrowser) is an Electron browser for Linux, Windows and macOS with AI built in, inspired by Firefox and Dia. Its catchphrase is "Browse the World". The source is `sc-simpledev/scBrowser` (branch `main`, public since about 2026-11-30); installers and update files go to the public `sc-simpledev/scTerra`, which never gets the source.

Other files: [Plan.md](Plan.md) (roadmap and design rules), [README.md](README.md) (layout and shortcuts), [SUGGESTIONS.md](SUGGESTIONS.md) (open ideas only: built ones are deleted; 231 to 245 are for a Cowork mode, 246 to 250 follow 1.1.2), [TESTING.md](TESTING.md) (the hand checklist for Windows, Mac and real models), [docs/auto-update.md](docs/auto-update.md), and `theme.html` (the owner's style reference, see below). `WHATS_NEW` in `packages/shared/src/updates.ts` is the user-facing list of what each version added.

This file was reorganised on 2026-12-06: it used to carry long notes for every version. Those are in git history (`git show eea984a:CONTEXT.md`); what still matters from them is in the sections below. Keep it that way: after a round, add one row to "Release history", put anything a later session must know into the right section, and add what nobody could check to "Not yet checked by a person".

## Where things stand (2026-12-09)

- **Latest:** 1.1.2: the assistant can open desktop apps and work in them (chat and Terra Code), behind fixed controls in the main process and a disclaimer; a thinking level picker and photo attachments in the assistant; `read_tab` and 25 tool rounds in the chat; the tab tree removed (every tab is a flat row); a plan checklist for Cowork replies, Continue in Terra Code, patches, and the 1.1.1 follow-ups (see `WHATS_NEW`). The website has an Apps scene and a New in 1.1.2 section.
- **Before that:** 1.1.1: Cowork in the chat (browser tools, and a permission picker under the box: Ask first, Auto-edit, Auto), the assistant's start and box closer to Claude's, briefs on a screen of their own with a chat that can search the web and edit the brief, a calmer Terra Code start, and `scterra --admin-rights on|off` from a terminal on Linux.
- **Earlier:** 1.1.0: the sc:// pages redone to theme.html's last ("quieter") pass (26px titles, plain-case labels, one list style, theme.html's cards with a title and a hairline, link teal, teal selection, key caps), the assistant and Terra Code laid out like the Claude desktop app, scTerra's own menus in place of the system's (Windows and Linux), a frosted side tab list, stuck pages that restart in place, Remember admin rights on Linux, and four bug scans. A Cowork mode is brainstormed in SUGGESTIONS 231 to 246, not built. See "Release history" for its run.
- **Built:** a full browser (tabs down the side or across the top, groups, split view, workspaces, containers, private windows, installed sites, extensions with side panels, DRM), an AI assistant (side panel and sc://assistant with reports, projects, artifacts, briefs, agent mode), Terra Code (a coding agent like Claude Code, with git, GitHub, cloud and SSH runs), a VPN with a bundled Xray core, a password vault, folder sync, a focus timer and site blocker, and custom installers. Plan.md has the checklist.
- **On hold until the owner says otherwise:** code signing (Authenticode, Apple), store distribution and extra update channels. Widevine VMP signing is separate and is done.
- **Hardly checked by a person:** macOS (never run by a person), most of Windows, and almost everything AI against a real model (tests use a mock). See "Not yet checked by a person".

## How to work with the owner

- **Commits, pushes and tags only when asked.** An instruction to commit covers only that round. Usually they test the AppImage first and then say to commit and release. When the same message says "release as X", commit, push to `main`, wait for CI, tag and follow the release, without their test (as for 1.0.2, 1.0.4, 1.0.5 and 1.0.7).
- Work directly on `main`, and pull first: a coworker commits there too. Commit with `git -c user.name=... -c user.email=...` using the last commit's author, as no git identity is set.
- Avoid needless pushes: every push runs CI, and Actions was once disabled for the account (1.0.3). `macos.yml` stays manual.
- Don't spend their AI credit without asking. Live requests to the hosted server use real keys.
- **Look:** modern but not "vibe coded". `theme.html` (their scFlow page, tracked since `a669f75`) is the reference: Geist, flat white or #121212 surfaces, thin borders, near-black primary buttons, teal only for focus, progress, checks and links (teal words use `text-link`, which passes AA; `text-accent` is for icons and fills), 6 to 8 px corners, labels in plain case (theme.html's last pass dropped small capitals; the 1.0.1 uppercase labels are gone since 1.1.0), shadows only on things that float. Use tokens, not raw colours or sizes. They've already pulled back glass, pills, big shadows and gradients. Check new UI as screenshots, light and dark, before saying it's done.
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

End-to-end tests run the built app, so build first (`pnpm e2e:hidden` does not build). There are about 956 unit tests (109 files) and about 420 end-to-end tests in 57 files, 15 of them hand-run tools that skip themselves. Locally the suite runs on 3 workers in about 4 minutes; 5 workers overload the screen.

To build and test the packaged app, fetch the Xray core once (packaging stops without it), build, then package. `electron-builder` packages whatever is already in `out/`. The beta lands in `apps/desktop/release/<version>/` (git ignores it).

```bash
node apps/desktop/scripts/fetch-xray.mjs
```

```bash
cd apps/desktop && npx electron-builder --linux AppImage deb
```

```bash
SCB_E2E_EXECUTABLE="$PWD/apps/desktop/release/1.1.2/linux-unpacked/scterra" npx playwright test --timeout 20000
```

The packaged app takes `--smoke-test` (a throwaway profile; passes once the interface and first tab load, exit 0 or 1 within a minute). For the AppImage outside a desktop: `--appimage-extract-and-run --no-sandbox`.

Server tests: `npm test` in `server/` (Node's test runner against the Worker with fake providers).

CI (`.github/workflows/ci.yml`) runs on pushes to `main` and pull requests: Linux typecheck, unit tests and the suite in two shards, Windows typecheck, unit tests and a smoke set, and a Worker job. Runs are cancelled by a newer push, and flaky tests retry. Installers (and so the NSIS compile) are only built when CI is started by hand with `installers` on (`gh api -X POST repos/sc-simpledev/scBrowser/actions/workflows/ci.yml/dispatches -f ref=main -f 'inputs[installers]=true'`). `macos.yml` is manual. `release.yml` runs on a `v*` tag.

### Where tests run

- **The owner's machine:** `e2e/hidden.sh` (extra arguments go to Playwright) runs the suite on an invisible kwin_wayland screen, so test windows don't cover the desktop or steal focus. Don't take desktop screenshots with spectacle: it can capture their own windows.
- **A cloud container** (no KDE): start `Xvfb :5 -screen 0 1400x900x24 &` and run Playwright with `DISPLAY=:5`. It runs as root, so tests launched with `SCB_E2E_SANDBOX` (phase5's extension tests and phase10's "extensions in a panel") fail there: Chromium refuses its sandbox as root. `phase6.spec.ts:232` (the private window's separate copy) fails there on unchanged code too. Only `gh api` works (`gh run`, `gh pr` and GraphQL are refused), and the proxy refuses tag pushes, so ask the owner to push the tag.
- **The Windows setup, without Windows:** install Wine 9 (`wine32:i386`, and create `/run/user/0`), then `electron-builder --win nsis --x64 --prepackaged <win-unpacked> --publish never` around a stand-in `win-unpacked` (a small Windows program named scTerra.exe). Under Wine, electron-builder's "scTerra is running" check always fires (Wine's `tasklist` ignores `/FI` and its `findstr` ignores `/B /I`), so for clicking through, append an empty `!macro customCheckAppRunning` / `!macroend` to `build/installer.nsh` for the test build only and put the file back after.
- **CHROME_DESKTOP:** castLabs' Electron crashes at launch when it's set (see "DRM"). `e2e/app.ts` and the packaged launcher drop it; `pnpm dev`, and any Electron script, started from inside an Electron app (such as the Claude desktop app) needs `env -u CHROME_DESKTOP`.

### Hand-run tools and test switches

- `SCB_E2E_STDERR=<file>` appends all app output there; `SCB_E2E_CONSOLE=1` makes the app print errors and warnings from its own pages (`[page error] …`). Use both for bug scans, and read the output as well as the totals: local runs print uncaught main-process errors without failing.
- `e2e/audit.spec.ts` (`SCB_AUDIT=1`, `SCB_AUDIT_OUT` for JSON): every sc:// page light and dark at 1400 and 760 px, the browser UI and Terra Code, for console errors, overflow, cut text, unnamed controls, tiny or overlapping targets, duplicate ids, font sizes and button heights.
- `e2e/menus-capture.spec.ts` (`SCB_MENUS_OUT=<folder>`): every popup scTerra draws, light and dark, and the native menus written out as text. Its top-tabs shot is stale (`verticalTabs` is no longer a setting) and its Briefs shot repeats Customise; neither is a product bug.
- `e2e/screens-capture.spec.ts` (`SCB_SCREENS_OUT`): the browser UI and pages, to be put together. `SCB_SHOTS_OUT` makes `release105.spec.ts` save the install window's screenshots.
- `e2e/appimageInstall.spec.ts` (`SCB_E2E_APPIMAGE=<built AppImage>`): the AppImage installing itself over FUSE in a temporary home.
- `e2e/realAi.spec.ts` (`SCB_REAL_AI=hosted|key`, never on CI): a brief, a report, /tweak and a picture question against a real model. **It spends credit: only with the owner's OK.**
- `--repeat-each=25 --retries=0` finds flakes quickly.

## Layout

| Path | Contents |
|---|---|
| `apps/desktop/src/main` | Main process. `browserCore.ts` (once per process: VPN, vault, sync, updates, downloads, privacy, extensions, permissions, timers), `window.ts` (each window), `tabs/TabManager.ts`, `ipc.ts`/`internalIpc.ts`/`ipcRouter.ts`, `overlay.ts`, `ai/` (assistant, `coder*.ts` for Terra Code, `chatTools.ts`, `webSearch.ts`), `privacy/`, `storage/`, `import/`, `extensions.ts`, `extensionPanel.ts`, `vpn.ts`, `tun.ts`, `systemProxy.ts`, `passwords.ts`, `passwordFill.ts`, `sync.ts`, `updater.ts`, `macUpdate.ts`, `drm.ts`, `installer.ts`/`installPlan.ts` (AppImage install window), `smokeTest.ts`, `flags.ts` |
| `apps/desktop/src/main/cloud` | The Terra Code runner for GitHub Actions and SSH servers, bundled to `out/cloud/runner.mjs` by `scripts/build-cloud-runner.mjs` and attached to each release as `terra-code-runner.mjs` |
| `apps/desktop/src/preload` | Bridges: `index.ts` (browser UI), `overlay.ts`, `internal.ts` (sc:// pages only), `installer.ts`, `extensions.ts`, `theme.ts` (`followTheme`), `pageExtras.ts` (tab preload extras) |
| `apps/desktop/src/renderer/src` | Browser UI in `components/`, popups in `overlay/`, sc:// pages in `internal/` (Terra Code in `internal/code/`, the intro in `internal/welcome/`), the install window in `installer/`, shared pieces in `shared/` |
| `apps/desktop/build` | Packaging: `installer.nsh` (the Windows setup), `setup/` (its fonts and pictures), `art/installer-art.html`, `icons/` (16 to 512 px for hicolor), `apparmor-profile.tpl`, `background.png` (the Mac disk image) |
| `apps/desktop/scripts` | `fetch-xray.mjs`, `after-pack.cjs` (Linux launcher), `vmp-sign.cjs`, `installer-art.cjs`, `build-cloud-runner.mjs` |
| `packages/shared` | IPC contracts, settings, omnibox logic, reports, shortcuts, `updates.ts` (`WHATS_NEW`), the `releaseNNN.test.ts` files |
| `packages/ai` | Providers, prompts and parsers for AI tasks, including Terra Code's protocol. No Electron |
| `packages/ui` | Tokens (`tokens.css`), Tailwind theme, components (`Button`, `Menu`, `Checkbox`, `Notice`, `Segmented` …), `content.css` (replies and report designs) |
| `server` | The hosted AI service, a Cloudflare Worker (`worker.ts`, shared code in `src/`). `main.ts` was the deleted Deno app's entrypoint |
| `e2e` | Playwright tests. `app.ts` is the harness, `aiMock.ts` fakes OpenAI and Anthropic servers, `releaseNNN.spec.ts` per round |
| `index.html`, `docs/index.html`, `assets/` | The website (terra.scspace.app): landing page and downloads page, see "Website" |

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
- Private windows skip history and icon saving, and take no AI keys. They're separate processes with their own throwaway folder.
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
- scTerra's own pages follow the theme through `data-theme` on the root (`followTheme` in each preload, from `ui:dark`), not the media query: in Electron 45.2.1 on Linux no page sees `prefers-color-scheme: dark`. Websites still get the system's query; `forceDark` is for them.
- Claude calls use the official SDK; other providers use the OpenAI-compatible adapter.

## Releasing and updates

1. Set `version` in `apps/desktop/package.json`, add a `WHATS_NEW` entry (every version needs one; GitHub release bodies are empty) and a `packages/shared/src/releaseNNN.test.ts` that checks it leads; the previous release test should find its version by number, not by position. Update README if shortcuts changed.
2. Commit, push to `main`, and wait for CI to pass: a release doesn't wait for it. A push doesn't compile NSIS; if the Windows setup changed, run CI by hand with installers first.
3. Tag to match and push the tag: `git tag -a v1.0.7 -m "scTerra 1.0.7"`, then `git push origin v1.0.7`. Only a tag publishes.
4. `release.yml` checks the tag against the version, creates a draft on sc-simpledev/scTerra (or reuses one left by a failed run of the same tag), builds Linux, Windows, Apple silicon and Intel Mac with `RELEASE_TOKEN`, VMP-signs Windows and both Macs through EVS, smoke-tests each packaged app, and publishes the draft as Latest only when every build passes (16 files, `latest-mac.yml` listing both Macs, plus `terra-code-runner.mjs`).
5. Follow it with `gh api repos/sc-simpledev/scBrowser/actions/runs?per_page=5` and `…/runs/<id>/jobs`, then add a row to "Release history".

If a run fails before publishing: a flake gets its failed jobs rerun on the same tag (`gh api -X POST repos/sc-simpledev/scBrowser/actions/runs/<id>/rerun-failed-jobs`); a code fix gets committed, CI passes, and the tag moves to it (`git tag -fa`, `git push -f origin vX`), reusing the draft. Never move a tag once its release is published. The owner chose not to delete releases, so the `v0.5.2` and `v0.6.4` tags and empty drafts are still on sc-simpledev/scTerra for them to delete by hand.

Release pitfalls already met: the smoke test ends with `app.exit`, which skips `will-quit`, so any timer must stop on `quit` (`onQuitting` in browserCore.ts) or it reads the closed database (exit 7 on Macs); Windows checks out `\r\n` and its temp folder has short names (`RUNNER~1`, so resolve paths with `realpath`); tests with Linux paths or modes must skip on Windows, and updater tests are pinned to Linux; Windows PowerShell's `Expand-Archive` failed, so `fetch-xray.mjs` uses `%SystemRoot%\System32\tar.exe`; the Apple silicon runner has sat queued before (0.3.1 and 0.3.3 were published without it).

**In the app:** `updater.ts` checks 30 seconds after start and every 4 hours, downloads itself (retries after 10 s, 1 min, 5 min; a download stalled 90 s is cancelled and retried), and its session follows the VPN. AppImage replaces itself; Windows installs on restart (silently, `/S --updated`); .deb asks for a password at Restart to update; unsigned Macs replace their own bundle through `macUpdate.ts` (Squirrel.Mac refuses unsigned updates). After an update a What's New chip shows once. Settings can go back a version (`updates:previous` reads the public releases API, 60 calls an hour per address, on demand only). electron-updater reads `releases.atom` and release downloads from github.com, not the API, so updates use no API rate limit. Copies older than 0.2.0 can't update themselves.

**apt for Linux (asked in 1.0.7, not built):** would need a GPG signing key as an Actions secret, a signed index written in `release.yml`, somewhere to serve it (GitHub Pages: 1 GB site, 100 GB a month soft limit; or a Cloudflare Worker redirecting to release assets), the .deb adding its source and key, and the in-app .deb updater stepping aside. About a day plus testing on Kubuntu; no GitHub rate limit for users.

## Hosted AI server

`HOSTED_AI_URL` (`packages/shared/src/ai.ts`) is `https://scterra-ai.scspace-dev.workers.dev/v1`, the Cloudflare Worker `scterra-ai`, deployed by the owner with `npx wrangler deploy` from `server/`. Keys and route settings are Wrangler secrets; limits are shared through one Durable Object, `Limits`. The Deno Deploy app was deleted on 2026-11-10, so 0.4.6 and older have no hosted AI.

- Routes come from `API_KEY_n`, `MODEL_n`, `REASONING_n`, `BASE_URL_n`, `WEIGHTING_n` and `FORMAT_n`. Two or more routes means weighted random routing with failover before any text is sent. `BASE_URL_n` includes `/v1` for OpenAI format and leaves it out for Anthropic format. Details in [server/README.md](server/README.md).
- Limits: `REQUESTS_PER_DAY` 1200 and `TOKENS_PER_DAY` 2,400,000 per address; `GLOBAL_TOKENS_PER_DAY` 5,000,000 is the owner's spending cap. `HOSTED_BRIEFS_PER_DAY` (5) is counted in the app only.
- `MAX_OUTPUT_TOKENS` defaults to 16,000 in code, but the dashboard's value wins (`keep_vars`). OpenAI-format routes with reasoning spend it on thinking, which is the likely cause of empty first briefs.
- Not deployed yet: native tool calls (`HOSTED_NATIVE_TOOLS` in `ai/service.ts` stays off until the Worker with tool support is deployed) and the `/v1/reports` route. The Worker swallows upstream errors without logging the reason.
- There's no sign-in, only IP limits, so it can be used as a free API from outside the browser.

## Google sign-in

With Electron's own identity (since 0.3.3) the owner confirmed signing in works. Two other Electron browsers measured this against the live site in October 2026 ([Mise PR 19](https://github.com/Rakosn1cek/Mise-browser/pull/19), [Orca PR 36519](https://github.com/stablyai/orca/pull/36519)): a clean Chrome identity, a Firefox one and a faked Chrome with full client hints were all rejected; Electron's own passed every time. It also fits [Google's guidance](https://developers.googleblog.com/guidance-to-developers-affected-by-our-effort-to-block-less-secure-browsers-and-applications/) that a browser must not use another browser's user agent.

To check: open `accounts.google.com`, enter an email, press Next. The password step or "Couldn't find this account" passes; `/v3/signin/rejected` fails.

If Google starts refusing again, in order: look for a second cause first (Mise's was another `webRequest` listener replacing theirs); use Electron's identity everywhere (passed for Orca but signed people out of x.com and LinkedIn, so a last resort); OAuth in the system browser only gives API access, not signed-in tabs; importing Chrome's cookies is fragile, avoid unless the owner decides; or say it isn't supported. It's Google's to change at any time.

## Notes by area

### scTerra's own pages (UI)

- Every sc:// page opens with `PageHeader` (`internal/PageHeader.tsx`): section in muted plain text (the NAV group, hidden when it equals the title), the title at `text-display` (26px, as theme.html's last pass), one summary line, and the page's buttons on the right. `PageFrame` in `InternalApp.tsx` draws it from the `pages` map (`title`, `summary`); a page puts its buttons there with `<PageActions>`, a portal that keeps them in the page's React tree. Pages with their own top (Briefs, Focus) use `PageHeader` directly. Header buttons are `h-9`, secondary unless they're the page's one main action.
- Boxes of related things are `Card` (`internal/Card.tsx`), as theme.html's cards: a title (15px semibold, an `h2` under the page's `h1`), a muted line on what it holds, small buttons on the right (`actions`), a hairline, then the body. `flush` is for rows that keep their own padding (`px-5`, as Settings' `Row`; `CARD_ROW` and `CARD_LIST` in `lists.ts`); otherwise the body is padded. A card whose children are all empty shows its header alone. Settings sections, the VPN, AI, Passwords, Blocker, Briefs, Flags and Task Manager pages use it; the Focus page's `Panel` and the new tab's glass `Card` (title on the left, "All … ›" on the right) follow the same header. Settings' search box sits in its `PageHeader`, with the page title as the `h1`.
- The pages' nav marks the open page in `text-link` on `bg-surface-active`, as theme.html does.
- Lists of rows (History, Bookmarks, Downloads, Archived tabs, Passwords) share `internal/lists.ts`: `LIST` (one bordered box with dividers), `ROW`, `ROW_LINK` (the whole row is the link), `ON_HOVER` (buttons shown on hover or focus, always on touch) and `LIST_LABEL` (a heading above a list, 13px semibold, as theme.html's `.grp`). Use them for a new list rather than another row style.
- The page column is `max-w-200` (`max-w-280` for wide pages) with theme.html's padding; the pages' nav is white (`bg-surface`), so it doesn't read as a second grey sidebar beside the browser's.
- A site's name from an address is `siteLabel` (`renderer/src/shared/urls.ts`): the host without `www.`, or the whole address when it has none.
- Keyboard shortcuts in lists use `Keys` from `@scbrowser/ui` (one bordered cap per key, the whole label for screen readers).
- Text selection is teal with white text (`--sc-selection`, `--sc-on-selection`, 4.5:1); links are `--sc-link` (`text-link`), 5.8:1 on white and 9.8:1 on dark. Disabled buttons are at 40% as in theme.html.
- Radii are tokens only (4/6/10 as `rounded-sm`/`md`/`lg`). `rounded-xl` and `rounded-2xl` have no token and draw square corners, so don't use them.
- The assistant (`AssistantPage.tsx`) follows the Claude desktop app: the parts it shares with Terra Code are in `internal/pages/AssistantParts.tsx` (`ViewSwitch` for Chat/Code at the top of each sidebar, `SidebarHead`, `NewRow`, `ModelPicker` in the box, `ChatTitle` as a menu, `ToolSteps`, `ApprovalCard`, `ScrollToEnd`, `AiCaveat`). The start screen is a greeting, the box, then `ChatStart` (topic chips that open starters, tabs to ask about, recent chats). Terra Code's `Composer` holds its mode, model and effort in the box's footer.
- Glass is for popups, new tab cards and, lightly, the side tab list: `sc-frost` (theme.css) is a translucent tile with a lit top edge and a hairline, no blur, from `--sc-frost*` in tokens.css; Performance Mode makes it solid. Used for the open side tab, pinned tiles, the sidebar's bookmark tiles and the active workspace.

### Menus (1.1.0)

- On Windows and Linux every `Menu.popup` is drawn in the window's overlay: `themedMenus.ts` patches `Menu.prototype.popup` once at start (`useThemedMenus` in `index.ts`), writes the menu out as `MenuRow`s and hands it to the window's `Overlay.openMenu`. The overlay covers the whole window while a menu is open (layer `menu`, first in `OVERLAY_LAYERS`), so a click elsewhere only closes it. `overlay/ContextMenu.tsx` draws it: arrow keys, Enter, letters, submenus on hover or Right. A picked row runs `item.click(event, window, focused)`, so roles such as Copy act on what had focus before the menu opened.
- Where it opens: the page menu at the click (`viewOrigin` plus the event's x, y), menus given x and y there, and anything else where the last mouse press in that window landed (`trackPresses` on the browser UI and the overlay), since a window on Wayland doesn't know where it is on screen. The pointer is only a fallback after 2 s.
- Mac keeps the system's menus. The `system-menus` flag ("Use system menus") brings them back elsewhere, read each time a menu opens. Tests that stub `Menu.buildFromTemplate` never reach any of this.

### Installers

- **Windows setup** (`build/installer.nsh`, through electron-builder.yml's `nsis.include`): the NSIS wizard is restyled into a borderless 640×440 window (WS_POPUP; Windows 11 rounds it and draws its border with DWM attributes 33 and 34) and each page is drawn by the script: words in Geist through GDI (`build/setup/Geist-*.ttf`, loaded privately; Segoe UI for letters Geist lacks), buttons, × and the check as PNGs loaded with GDI+ for the theme (`AppsUseLightTheme`) and the nearest scale at or under the screen's. Pages: welcome (Install, or Update; skipped with `--updated`), installing, done (Open scTerra, Close), and the uninstaller's three. Silent installs (`/S`, as updates run) show nothing. electron-builder's own message boxes stay Windows' standard ones.
- Its rules: the 40 ms hover and drag timer never runs on the installing page, as NSIS code must not run beside the install thread; the progress bar is unthemed with `SetWindowTheme` given `" "` (an empty string reaches it as NULL and keeps the theme); electron-builder's install-mode page resets `$INSTDIR` after the welcome page, so the folder picked with Change is kept in `$scFolder` and put back when installing starts.
- **Its pictures** come from `build/art/installer-art.html`, rendered by `scripts/installer-art.cjs` into `build/setup/<light|dark>-<100…300>/` and `build/setup/art.nsh` (the unpacker), plus the Mac disk image's `background.png` and `@2x`. Run it with Electron and CHROME_DESKTOP unset, on a screen or a virtual one: `env -u CHROME_DESKTOP node_modules/.bin/electron apps/desktop/scripts/installer-art.cjs` (on the owner's machine wrap it in `kwin_wayland --virtual --xwayland --no-lockscreen --socket x --exit-with-session "…"`, outside the command sandbox, as Electron's zygote fails inside it).
- **Linux AppImage install window** (`main/installer.ts`, `installPlan.ts`, `renderer/src/installer/InstallerApp.tsx`): shown at start when no `scterra.desktop` exists in `~/.local/share/applications` or `/usr/share/applications`, so the owner (with the .deb) only sees it with `--installer`. Install moves or copies the AppImage to `~/Applications/scTerra.AppImage`, copies icons into `$XDG_DATA_HOME/icons`, writes `scterra.desktop` and relaunches from there; Not now is remembered (kv `installer:declined`). Tests use `SCB_INSTALLER_APPIMAGE`/`SCB_INSTALLER_APPDIR` with their own HOME.
- **Linux packages:** `scripts/after-pack.cjs` renames the program to `scterra-bin` and puts a two-line `scterra` launcher in its place that unsets CHROME_DESKTOP; `build/apparmor-profile.tpl` covers both for Ubuntu 24's user-namespace rule; `build/icons/` installs 16 to 512 px icons (hicolor has no 1024 px folder). electron-builder warns that `desktopName` isn't set; left as is.
- **Mac disk image:** `dmg` in electron-builder.yml, a 540×380 window with icons at (140, 196) and (400, 196). Never looked at.

### DRM (castLabs)

- `electron` is castLabs' Electron for Content Security, `github:castlabs/electron-releases#v45.2.1+wvcus`. castLabs ship about one build a month per series: check their releases before moving Electron. electron-builder adds the `v` to `electronDownload.mirror` itself and can't read the version from a Git address (`electronVersion`, checked by a unit test).
- `drm.ts` starts Widevine at launch (waits at most 1.5 s, only when installed; never under `SCB_E2E` unless `SCB_DRM`). Turning protected content off, for everything or a site, is done in the page (`requestMediaKeySystemAccess` replaced), as castLabs registers Widevine by itself.
- **CHROME_DESKTOP crashes it** before any JS runs ("Failed to receive hello message from zygote", castlabs/electron-releases#165, still open). Every Electron app sets it for what it starts, so the Linux launcher, `selfLaunch.ts` and `e2e/app.ts` drop it.
- Windows and Macs need a production VMP signature or streaming services refuse licences: `scripts/vmp-sign.cjs` signs with castLabs' EVS (secrets `EVS_ACCOUNT_NAME`, `EVS_PASSWD`, set since 1.0.1; on a Mac after packing and before Apple's ad-hoc signature, on Windows at `afterPack`, as electron-builder skips `afterSign` with nothing code-signed). `SCTERRA_VMP=require` makes a missing signature fail. Linux needs none.

### Pages, media and Electron limits

- **Autoplay:** a page loaded with `webContents.loadURL` already has user activation, so Chromium's autoplay policy never stops it. Blocking is done in the page (`holdAutoplay` in pageExtras.ts pauses sound that starts before a trusted press, also on `volumechange`), plus Chromium's policy (`quietMedia`), which only covers frames and is fixed when a tab's view is made, so it follows the site the tab opens on. `fontSize` and `minimumFontSize` are also only taken as a tab opens or wakes.
- **CSS:** Electron 45's `removeInsertedCSS` does nothing for `cssOrigin: 'user'` CSS, so anything removable (hidden parts, site CSS, force dark) is inserted at page level with `!important`.
- **Captures:** a hidden tab draws nothing for `capturePage` and Electron 45 has no `incrementCapturerCount`, so hidden pages are reloaded in an offscreen window to capture. `clipboard.writeImage` isn't there: images are copied with `ClipboardItem`. Chromium's capture can reject with `UnknownVizError`: retry.
- **Frames:** `WebFrameMain` has no isolated worlds, so anything run in a subframe (consent frames, frame logins) runs in its main world.
- **Preloads:** a preload that throws stops silently ("Unable to load preload script" only shows to a console listener attached before load). `contextBridge.executeInMainWorld` functions must return nothing the bridge can't copy (returning `Navigator.prototype` threw and stopped the rest).
- **Navigation:** starting a load from inside `did-start-navigation` crashed the app, so defer it with `setTimeout`. A tab with more than 8 main-frame loads in 12 s without the person navigating is stopped (`countSelfLoad`).
- **Data clearing:** cookies, site storage and the cache can't be cleared by time in Electron; only history and downloads can.
- **Find:** Chromium carries on the old search when only match case changes, so `TabManager.find` stops it first.
- `setSpellCheckerLanguages` turns spell checking back on, so `setSpellCheckerEnabled` comes after it.
- In the main process, `URL` gives `chrome-extension://` addresses an origin of `null`: compare hosts.
- Electron reads a title bar height of 0 as the system's own, so a hidden title bar is 1 px.
- On Windows, "Animation effects" off turns on `prefers-reduced-motion`, which is common; the intro ignores it there (`prefersStill`, `data-motion="full"`).
- **CSS in the UI:** the theme has no `sm:`/`md:` breakpoints (they compile to nothing): use `max-[…]` or container queries `@max-[…]`. A tab is a size container, so the strip needs `contain-intrinsic-inline-size`. Window buttons are drawn over the top right of the window; bars keep clear with `sc-wco-inset` margins.

### AI, reports and Terra Code

- Reports are parsed in `packages/shared/src/report.ts` (`scanJson`, `toBlocks`), which mends miscounted brackets, cut-off replies and many shapes (sections, slides, wrappers). The quickest way to see what a model really wrote is the saved chat in the `chats` table of `~/.config/scTerra/browser.db`.
- Tool calling: native tools for both providers, falling back to text in the reply for a provider and model that answer `bad-request` (`flattenToolTurns`); hosted stays on text (see the server). Terra Code's text parser (`parseCoderReply`) accepts most other agents' tool shapes.
- Claude 5 thinking blocks (with signatures) are replayed unchanged (`replayBlocks`); whether Claude accepts them has never been seen against the real API.
- Terra Code keeps sessions in the `chats` table (ids `code-…`), checkpoints and per-session git snapshots under `<userData>/terra-code/`, worktrees under `<userData>/terra-code/worktrees/`. Its terminal uses Python's `pty` (else `script`; PowerShell over pipes on Windows), so no native module. Sandboxes: bwrap on Linux, `sandbox-exec` on Macs, or a dev container.
- GitHub: the token goes only on remote commands to github.com; pushes are scanned for secrets; nothing force-pushes. Device sign-in uses the owner's OAuth app (`GITHUB_CLIENT_ID` in shared/coder.ts). The GitHub CLI's default sign-in lacks the `workflow` scope, needed for cloud runs.
- Cloud runs commit a trigger workflow on a `scterra-cloud/<id>` branch and send the model key as a sealed repo secret; SSH server runs send a git bundle and keep the key off disk and off the command line. Tests stand in with `SCB_GITHUB_API`, `SCB_GH_CLI_TOKEN` and `SCB_SSH`.
- Web search posts to DuckDuckGo's HTML page (lite as fallback) without cookies; `SCB_SEARCH_URL` replaces it in tests.

- **Cowork in the chat (1.1.1):** the chat's tools in `main/ai/chatTools.ts` include browser actions (tabs, bookmarks, reading list, acting on a page). Each has a kind (`read`, `arrange`, `change`), and `needsApproval(kind, permission, detail)` in `shared/ai.ts` decides whether it asks, from the permission picked under the box (`assistantPermission` setting, sent as `permission` with each message; anything unknown reads as `ask`). Passwords, payments, buying and sending to other people always ask (`alwaysAsks`). Approvals show as `ApprovalCard` in the conversation.
- **Briefs reader (1.1.1):** opening a brief shows `BriefReader.tsx` in place of the list, named in the address's fragment (`sc://briefs/#<id>`) so Back closes it; a plain sc://briefs with an unread brief opens the newest one. Its chat (`briefs:ask` with `{ web }`) numbers web pages after the brief's own sources; a reply holding `<revised-brief>` replaces the brief's text and keeps the old one in `previousText` for `briefs:undo-edit` (one step).
- **Plan checklist (after 1.1.1):** with browser tools on, the chat also offers `update_plan` (kind `read`, so it never asks). Each call sends a `plan` event; `PlanCard.tsx` shows it ticking off, with the tokens the reply has used, in the assistant page and the side panel, and the last plan is saved with the turn (`SavedTurn.plan`, checked by `isPlan`). The prompt asks for a plan only for jobs of three or more steps. "Continue in Terra Code" on the newest reply builds a task with `codeHandoffTask` (first and last ask, the plan, the last reply) and leaves it in Terra Code's box (`seedOnly`) rather than starting it, so the folder can be checked first.
- **Apps (1.1.2):** `open_app` and `use_app` in the chat (`chatTools.ts`) and the `app` tool in Terra Code (`packages/ai/src/coder.ts`, `main/ai/coder.ts`) drive `desktopApps/` in main: `catalog.ts` finds installed apps (.desktop files, Start menu, /Applications), `drivers.ts` has X11 (xdotool), Windows (PowerShell with `-EncodedCommand`) and Mac (JXA through `osascript`), and `control.ts` enforces the rules on every step whatever the model sends: input only to a window of the process it opened (by pid) and only while that window is in front; blocked names, programs, window classes, processes and titles (terminals, settings, file managers, password managers, browsers, code editors); a key allowlist; text limits; risky typed text always asks; mail, chat, social, shopping and payment apps ask before every step; opening always asks; a step cap and pacing. `index.ts` adds the stop bar (an unfocusable window at the top of the screen) and the stop key `APPS_STOP_KEY`; the reply's own Stop aborts too. The policy lists, `APPS_CONTROLS`, `APPS_DISCLAIMER` and `appsUnsupported` are in `shared/apps.ts`. `appControl` can only be turned on through `allowApps()` after the native warning (`apps:enable`); `settings.set()` drops `appControl: true` from anywhere else. Not offered in private windows, nor for models `visionGuess` says can't see pictures. Typing goes a line at a time in pieces of 40 characters, Enter as a key of its own, checking before each piece that the app's window is still in front; the risky-text check runs over the whole line typed so far (`nextTypedLine`), and the approval shows all the text. Apps are also kept out by their desktop file's categories (`blockedCategory`: terminals, development, system, settings, security, browsers, file managers). A window with no pid is never used, and a new window that isn't plainly the app's counts only from a process that wasn't running before. The banner's Stop and the stop key stop every reply in an app. On a Mac every argument goes to the JXA scripts in `SCB_APP_ARGS`, never as osascript's own arguments (text starting with `-e` would have been more script); on Windows, Stop kills the PowerShell helper mid-step and it starts again. Terra Code offers `app` only to models `visionGuess` doesn't rule out. Linux needs X11 and xdotool (Wayland is refused with a message). Without a window manager (Xvfb) window capture lists no windows, so the X11 driver crops the window out of a whole-screen capture after focusing it.
- **Narrow chat box (1.1.2):** the assistant's box is a size container (`@container`); below 30rem, as beside an open report, the permission and thinking pickers show only their icons and the model name truncates sooner (`@max-[30rem]:` in `AssistantParts.tsx`).
- **Thinking and photos (1.1.2):** the assistant page's `ThinkingPicker` (`AssistantParts.tsx`) keeps `assistantEffort` per device and sends it with each message; the reasoning shows folded (`region 'Reasoning'`). Photos (up to `MAX_CHAT_IMAGES`, from +, paste or drop) are offered when `visionGuess` doesn't say no, go with the newest messages (`newestPictures`), and are not saved with the chat: a reopened chat says how many there were. The side panel ignores the level (SUGGESTIONS 246).
- **Tabs (1.1.2):** the tab tree is gone: a tab opened from a page is an ordinary row after it. Old sessions' parent links are dropped on load (`TabManager.ts`). Owner's decision: don't bring nested tabs back.
- **Patches (after 1.1.1):** `coder:patch` gives every change a session made as one `git diff` patch (`unifiedPatch` in `shared/diffHunks.ts`, `binaryPatch` for files that aren't text); Review's ⋯ copies it or saves it through `coder:export` with format `patch`. A unit test runs real `git apply` on what it writes.

### VPN

- The Xray core is pinned (26.10.31) and fetched by `fetch-xray.mjs`, with wintun 0.14.1 on Windows. Xray refuses VLESS and Trojan without TLS to public addresses, and most free public nodes are dead on any given day, so free lists mostly show Not working, accurately.
- Ping times a second request on a kept-alive connection through the server (`twoLoads`), so the tunnel's own handshakes aren't counted.
- TUN: Linux runs the core from `/var/lib` (`/run` is `noexec` on the owner's machine) through pkexec, which wants an administrator's password as the owner's user isn't in `sudo`. Macs ask through `osascript … with administrator privileges` and are controlled through a 0700 folder; Windows through an elevated PowerShell bootstrap that reads a hash-checked script. Switching connections under TUN asks for the password again. Two profiles could fight over the system proxy; that isn't handled.
- **Remember admin rights (Linux, 1.1.0, off by default):** see "Admin rights" below. With it on, TUN runs through the helper with no password; without it, as before through pkexec.
- **TUN switch:** `TOGGLE.md` in the public sc-simpledev/scTerra repo (`TUN_TOGGLE_URL`). First line `on` lets TUN work; `off` moves anyone on TUN to the system proxy. Read when the VPN turns on and every 2 minutes while it's on; a failed read changes nothing.
- The starting VPN subscribes to FastNodes AU (`DEFAULT_VPN_URL`) and tries the four fastest working servers. Remove VPN (`vpnInstalled` off) stops everything and hides it, but the core stays in the app's resources.

### Stuck pages (1.1.0)

- A tab that froze until closed was a hung renderer (a loop, or a JS dialog it couldn't show). `TabManager` listens to Chromium's `unresponsive`/`responsive` (state `unresponsive`, logged as a `page` crash with reason `unresponsive`), and `StuckPageBar` offers Wait or Restart page. Reload first asks the page a question in an isolated world (`isAlive`, 2 s); no answer means `restart()`: crash the renderer if it's stuck, rebuild the view from `toSaved(tab)`, same tab, place and history. The tab menu's Restart page does the same for a page that draws nothing but still answers.
- `e2e/release110.spec.ts` hangs a real page (`for (;;) {}`) for these.

### Admin rights (Linux, 1.1.0)

- Settings › About › Remember admin rights. Turning it on runs `SETUP_SCRIPT` (`adminRights.ts`) once through pkexec: it installs a root-owned helper at `/usr/local/libexec/scterra/scterra-helper` and `/etc/sudoers.d/scterra-<uid>` (`#<uid> ALL=(root) NOPASSWD: <helper>`, checked with `visudo -cf`), and copies the Xray core next to it (hash-checked). After that, `sudo -n <helper> <verb>` needs no password. Turning it off runs the helper's `remove` (pkexec if that fails).
- The helper does four things and nothing else (any other verb exits 2): `check`; `tun` (the core runs as the person, through `setpriv` with only `cap_net_admin`, under `env -i`; device, mark and table are fixed in the script); `update <path>` (reads the file with the person's rights, checks it's the `scterra` package and that its sha512 matches the .deb listed in the fixed HTTPS feed `latest-linux.yml`, then `dpkg -i`); `remove`. A local build can't be installed this way (exit 25) because its hash isn't in the feed. What each exit code means is in `SETUP_REASONS` (`adminRights.ts`) and `REASONS` (`tun.ts`), which Settings and the VPN show.
- What it trades: any program running as that person can also call the helper, so it can install the genuine latest scTerra or start the VPN without a password. The hint in Settings says so; the owner chose to offer it, off by default.
- The .deb's after-remove (`build/after-remove.tpl`) deletes the helper and sudoers files on remove or purge, not on upgrade. Containers have `/dev/net/tun` at 0600, so TUN falls back to pkexec there (helper exit 16).
- Not built for Mac (a privileged helper needs Apple signing, on hold) or Windows (it would need a service). Settings says so on those.
- **From a terminal (1.1.1):** `scterra --admin-rights on|off` (or `=on`) runs the same setup or removal through sudo instead of pkexec, prints what happened and exits, with no window (`adminRightsFromTerminal`, handled first in `index.ts`). The scripts read the account from `PKEXEC_UID`, else `SUDO_UID`, and refuse root (exit 30). For the AppImage: `./scTerra-1.1.1.AppImage --admin-rights on`.
- **From a root terminal (after 1.1.1):** Electron won't start as root without `--no-sandbox`, so the command is `scterra --no-sandbox --admin-rights on --user NAME` (`off` to take it away). The account comes from `--user`, else from how root was reached (`PKEXEC_UID`, then `SUDO_UID`), never root itself (`rootCaller`); a root shell with neither gets an error saying to add `--user`. As root the scripts run directly with `PKEXEC_UID` set to that account.

### Website

`index.html` in the root is the landing page for terra.scspace.app (a scroll reel over the intro's dotted planet, which needs WebGL 2); `docs/index.html` is the downloads page at `/downloads`. Deploy `assets/` with them (`geist-latin.woff2`, `shots/*.webp`, `land.js`). Edit `index.html` directly and copy download-section changes across by hand. Don't use CSS animations for the intro: they stalled at opacity 0. The Mac walkthrough is drawn from Apple's documentation, not a run on a Mac.

The landing page's scenes are `SCENES` in `index.html` (word, shot, text, alt): World, Sidebar, AI, Briefs, Code, Apps, VPN, Vault since 1.1.2, with `.film` at 1300vh to keep each scene's scroll length. Below the film sit "New in <version>" (`.news`, a `dl` with hairlines) and the app-control caution (`.caution`); update both each release. The header bar turns solid (`.bar.solid`) once the film has scrolled away, so text never runs under it. `canonical` and `og:url` point at https://terra.scspace.app/ and /downloads.

The shots (`assets/shots/*.webp`) were all retaken on 1.1.2: 1440x900, dark theme, from the real window on the X display (`import -window root -crop 1440x900+0+0`, window moved to 0,0), saved as WebP at quality 82 with PIL, about 30 to 65 KB each. The `.frame` is 1440/900 to match; it was 1320/860 before, which stretched them. They came from a throwaway spec (not kept) that: served three sample articles (The island nobody charts, Reading the tides, A short history of maps) over HTTPS on port 443 with a self-signed certificate, launched with `--host-resolver-rules=MAP fieldnotes.example 127.0.0.1` and `--ignore-certificate-errors` so the address bar shows a lock and no port; added the AI mock as a custom provider named Home server with `mock.model = 'llama-4-maverick'` (the mock's `toolText = ''` drops its filler before a tool call); seeded briefs through `g.scbCore.briefs.deps.kv`, logins through `passwords:create` and `passwords:save`, and VPN links through the page's Add links; and gave Terra Code a sample `field-notes` folder with no test script (with one, Terra Code nudges the model to run checks and the mock's default "Hello there" shows up). The Apps shot came from the same set-up with `allowApps()`, `update_plan` and `open_app` queued, stopped at the approval.

### Names left alone after the renames

`sc-simpledev/scBrowser` (the coworker's clone points at it), `@scbrowser/*` packages, the `scdelta-sync.bin` file so sync keeps working, and reading old `scdelta-report` blocks in saved chats. The scDelta rename (2026-11-02) copied the profile but changed the keychain entry, so AI keys, VPN links and the sync key had to be added again, and the old `scdelta` package has to be uninstalled by hand.

### Small bugs found and left (1.1.0 bug scans)

The first scan's leftovers were fixed in the second. Still left, reasoned only: quitting while sync writes its folder file loses tabs sent to this device, and this device's outbox goes again next time; shared `mergeEntries` drops a bookmark folder named `__proto__`; `siteContent.ts` `rules[site]` and `study.ts` `addDistraction` are plain-key lookups (only a host like `constructor`); per-site lists other than the blocker (AI off, tracking protection off, site content) compare exact hosts, so `site.com.` escapes them; tracking protection turned off for a site doesn't cover its third-party iframes (may be on purpose); the permission check handler reports undecided permissions as granted (may be on purpose); the chat's read_url can reach local-network addresses if page text steers the model, and MCP tools marked `readOnlyHint` run without asking (both design questions). A site moving its popup on to another sc:// page was suspected and tested: it can't (`release110.spec.ts`).

The third and fourth scans (main process; AI, Terra Code and the server) fixed 11 bugs with tests and left these, reasoned only:
- **Admin helper:** nothing compares an installed helper's `HELPER_VERSION`, so one set up with an earlier build keeps its old script until the option is turned off and on. Its copy of the VPN core is only refreshed when the helper itself installs an update. `dpkg -i … || apt-get install -f -y` could remove scterra if dpkg failed for another reason, and still exit 0.
- **Windows TUN:** the admin script still writes `status`, `result` and `error` into the person's folder, which a junction could redirect (short, fixed contents).
- **AppImage:** `profiles.ts` and `private.ts` start `process.execPath`, inside the AppImage's mount, not `selfLauncher()`; that copy may lose its files when the first one quits. Not checked.
- **Terra Code:** a language server installed outside the project starts without asking (asking would mean answering it in `release092.test.ts:86` too); `fetch` needs no approval (as `read_url`); in edits mode the model can change the files trusted formatters and rules run; `askModel` retries can leave 3 abort listeners per step; an OpenAI-style provider sending running usage totals on every chunk may be counted twice (not confirmed); agent mode's `see()` can throw mid-navigation; in a repository with no commits, files already staged aren't scanned for keys; a second `/compact` sums only the newest 300k characters.
- **Restart page** kills the renderer, which other tabs of the same site can share; they show "stopped working". Accepted.

The fifth scan (sc:// pages and shared code, after the first 1.1.0 tag failed) fixed six with tests and patched eight in pages; it left these:
- **History:** the page shows the newest 200 visits with no way to load more (older ones only by searching), and Clear all is greyed out while a search has no matches.
- **New tab:** a background picture that's turned off keeps its revoked address in state until the next one loads (nothing shows, as it has no alt text).
- **Projects:** New project has no busy guard and `projects:create` doesn't dedupe; the form closes within milliseconds, so a double click is unlikely to make two.
- **Settings and the new tab** read settings again when they come back into view, so a stale copy isn't saved over changes made elsewhere; a switch pressed in the same few milliseconds can show its old state until the next read (the saved value is right).

The sixth scan (the browser's own UI, overlay and menus) fixed five in the main process with tests (a menu left over a crashed overlay, a window closed with a menu open, menus under a link preview or an extension popup, a second menu acting on the overlay, the `ui:menu-open` event) and patched seven in the chrome and overlay (menu focus, submenus closing under the pointer, Tab leaving a menu, Copy in the address bar copying all of it, auto-hiding sidebar and toolbar hiding under their own menus, tab search keys after closing a tab). It left these, reasoned only:
- **Web pages see a blur when one of scTerra's menus opens** (the overlay takes the keys; the system's menus didn't). A page field that selects all on focus gets its selection back as all of it, and a page's own dropdown that closes on blur closes. Fixing it means sending keys to the menu without focus; the "Use system menus" flag is the way round.
- **Scaled screens and Wayland:** menus opened without a position use `input-event` coordinates, not checked at 150% or 200%; DevTools menus come with no position and fall back to the cursor, which Wayland doesn't give. Row icons are made at 16 px, so they may be soft at 2x.
- **"&" in names:** tab, bookmark and workspace names in menus aren't escaped, so "Q&A" shows as "QA" (the system's menus did the same).
- **Bookmark editor:** its overlay area is a fixed 248 px, so with Ctrl D (no address field) about 68 px under it takes clicks; an error message may overflow it.
- **Overlay:** no error boundary, so a render error would blank every popup (none found that throws). The extension panel keeps its drag width after a resize, the find bar doesn't stop on a tab switch, and the stuck-page bar forgets Wait after one.

The Cowork work (1.1.1) fixed nine tool-calling faults with tests (a model that never stops calling tools, Stop during an approval, unreadable or cut-off arguments, Anthropic arguments that aren't JSON, OpenAI gateways that number every call 0, several calls in one turn, unknown tool names in Terra Code, and replies stopped when their page closes). It left these:
- **Decided by the owner (after 1.1.1):** in Auto, `act_on_page` clicks and types without asking, except what always asks; always-ask beats a Terra Code "always allow" rule (an always-allowed `send_email` still asks); `assistantPermission` stays per device, not synced.
- Terra Code's explore helper runs every call in a reply at once, with no cap. In the Anthropic recovery path (arguments that aren't JSON), that request's tokens aren't counted. The always-ask words are English only. In an installed-site window, `open_tab` reports the wrong tab id. `list_tabs` sends tab titles and addresses with no Settings switch, unlike `search_history`.

## Flags

`BROWSER_FLAGS` in `packages/shared/src/containers.ts` lists them, kept in `flags.json`. The ones marked `fun` become `data-flag-<id>` on each page's root (`renderer/src/shared/funFlags.ts` and `.css`), so most are only CSS. They take effect after a restart and must never take clicks. New profiles start with `aurora` (`seedNewProfileFlags`); tests start plain unless `SCB_E2E_NEW_PROFILE_FLAGS`.

## Test pitfalls

- The e2e `go()` helper types into the address bar and returns at once: wait for the tab (`expect(activeTab(h)).toContainText(title)`) before reading the tab's URL, copying its link or counting history. Keys sent to an sc:// page before its lazy chunk has loaded are lost, so wait for an element first (`release112.spec.ts`).
- `e2e/apps.spec.ts` drives real LibreOffice Writer through xdotool, so it runs only where both are installed and there's an X display (skipped on CI). Other tests' windows share the display and take focus mid-run, which stops input as designed, so the real-app test skips itself unless the run has one worker: `npx playwright test e2e/apps.spec.ts --workers 1`. Only Xvfb `:5` exists in the cloud container, and it can die between runs ("The platform failed to initialize" from every launch): start it again with `rm -f /tmp/.X5-lock /tmp/.X11-unix/X5; nohup Xvfb :5 -screen 0 1920x1080x24 -nolisten tcp &`.
- Since 1.1.1 the chat box's Report, Tabs and Web search are items of its + menu (`button 'Add to the message'`, then `menuitem /^Report/`), and a brief opens on its own screen: its chat is `complementary 'Ask about this brief'`, and `button 'All briefs'` goes back to the list.
- On sc://assistant, a saved chat's title (a menu above the messages, since 1.1.0) repeats its first message, and when it appears depends on timing: look for a message inside `getByRole('log', { name: 'Conversation' })`, not on the whole page (`aifiles.spec.ts` failed on CI for this).
- The release runs `pnpm test` on macOS as well, where only CI's Linux and Windows jobs ran it before. A test that stands in for a system tool must work there: a Mac has `shasum` and no `sha256sum` (the first 1.1.0 tag failed on `tun.test.ts` for this). Unit tests can't run on a Mac from here; `macos.yml` runs them by hand, at ten times the minutes.
- The owner may have whole-computer VPN on while you work: then the system proxy is set and `HTTP_PROXY` is in the environment (`ProxyType` in `kioslaverc` shows it). Check before blaming the code, and never turn it off for them. `e2e/app.ts` passes `--no-proxy-server`.
- Never test whole-computer VPN against the real system settings: use `XDG_CONFIG_HOME` and `GSETTINGS_BACKEND=keyfile` for the system proxy, and `unshare -Urnm` for the TUN script. The owner's repo path contains an apostrophe, which breaks single-quoted shell scripts.
- Tests set `SCTERRA_AI_URL=off`, use `SCB_FILTERS`, `SCB_SEARCH_URL` (with `httpsOnly: false`) and `SCB_VPN_PROBE` to stay off the network. `SCB_E2E` exposes `scbTabs`, `scbActions` and `scbExtensions` on the main process; `SCB_UPDATE_URL` points updates at a local feed. First-run tests need `SCB_WELCOME=1`.
- `accounts.google.com` is preloaded as HTTPS-only, so use `SCB_SIGN_IN_HOST` with `--host-resolver-rules`, as `e2e/phase9.spec.ts` does.
- Playwright turns the sandbox off, and service worker extensions then lose the extra `chrome.*` APIs: launch with `SCB_E2E_SANDBOX: '1'` for those (which can't run as root).
- Playwright forces light mode unless launched with `colorScheme: null`; for dark screenshots use `emulateMedia` right before each shot.
- Screenshots of the browser UI don't include native page views, so the page area appears blank.
- `app.firstWindow()` may be the overlay: use the harness's `chrome` page.
- Playwright's simulated keys don't reach `before-input-event`: use `shortcut()` from `e2e/app.ts`. Its clicks don't move native focus between views, and `toBeFocused` only checks DOM focus, so check `getFocusedWebContents()` when real focus matters.
- Don't rely on hover: send `pointermove` straight to the element with `dispatchEvent`. CI windows have no focus; `BaseWindow.getAllWindows()[0].blur()` gets close locally.
- Native menus and save dialogs can't be driven: replace `Menu.buildFromTemplate` or `dialog.showSaveDialog` through `h.app.evaluate`, as `phase8.spec.ts` and `phase5.spec.ts` do.
- `h.page(text)` matches any part of a page's address, including the app's own path. `go(h, ...)` reuses the current tab, so an older page object now points at the new page.
- Tests run in parallel with their own app and profile, but share the system clipboard. Windows CI runs one at a time.
- A controlled radio that only updates after an IPC reply fails Playwright's `check()`, so update local state first.
- Playwright doesn't list `view-source:` tabs as pages: ask the tab with `executeJavaScript`.
- A waking tab's title lags behind the page's: check `document.title` once it has stopped loading. A closed tab's `WebContents` is destroyed a moment later, not at once.
- Code running during shutdown must guard against the destroyed window and closed database.
- `pkill -f`/`pgrep -f` patterns match your own shell: use `pgrep -f "dist/electro[n]" | xargs -r kill -9`.
- Tests that turn on Terra Code's "Notify me" must turn it off, or they send real notifications to the owner's desktop. Session auto-naming is off under `SCB_E2E` unless `SCB_E2E_AUTONAME=1`.
- Trace each step before believing a flake's cause: the screenshot flake looked like the clipboard and wasn't.
- Harmless noise in the output: "Rejected internal call from untrusted page" and "No handler registered for 'internal:call'" (a page's last call after it navigated or closed), and the packaged app's `MODULE_NOT_FOUND` for `electron-chrome-extensions/preload` (the library's first lookup before the copied preload).

**Right-clicks open scTerra's own menu (1.1.0):** on Linux a real right-click in a test now opens the menu in the overlay, which covers the window and takes focus until Escape or a click. Tests that only want the template still stub `Menu.buildFromTemplate`. `e2e/menus-capture.spec.ts` "menus scTerra draws in place of the system's" pictures them (browser UI, page and overlay saved separately, to be laid over one another).

**Known flakes** (cause unknown, each passed alone; CI retries cover them): `phase7.spec.ts:235` (narrow toolbar, waiting for a resize under load), `performance.spec.ts:82` (a tab not sleeping), `omnibox.spec.ts:51` (about 1 in 16 under load), `privacy.spec.ts:21` (about 1 in 75, 1 blocked instead of 2), `phase10.spec.ts:664` (docked developer tools), `release093.spec.ts:225` (close duplicates lost its window), `terraCode.spec.ts:327` (checklist), `assistant.spec.ts:142`, `release043.spec.ts:99` (printer list on a network with many printers), and one-off session-restore and history-shortcut failures.

## Not yet checked by a person

Ask about these when the work touches them, and move a line out once the owner confirms it.

- **Apps (1.1.2):** never run by a person or with a real model. Checked here only on Xvfb with LibreOffice Writer and a mock model. Untested: KDE Plasma (X11) with a window manager, the Windows and Mac drivers (including the Mac scripts reading `SCB_APP_ARGS` and Stop restarting the PowerShell helper), the stop bar's click and the stop key on a real desktop, a real vision model choosing clicks from the pictures, and the Wayland message on Kubuntu's default session.
- **Thinking and photos (1.1.2):** levels and pictures have only gone to the mock; which providers accept each level, and the vision guess for models outside the list, are unchecked.
- **Windows:** the custom setup on real Windows 10 and 11 (corners and border, progress bar, SmartScreen, 125% and 175% to 300%, per-machine install, screen readers); whether the 0.4.7 fixes for the intro and the reload loop held, and the 0.4.9 tab freeze; TUN (never run there); the piped terminal, and closing it ending what it started (1.1.0); window buttons beside tabs across the top.
- **macOS:** anything at all, including importing from other browsers (Mac folders since 1.1.0), self-updating (`macUpdate.ts`), the `sandbox-exec` profile, the disk image, TUN, and the traffic lights with the toolbar hidden.
- **Updates:** only AppImage self-updating has been seen working. Windows, .deb and Mac updates, and going back a version against a real release, haven't.
- **DRM:** Netflix, Spotify or any real licence server, on any system.
- **Real AI models:** nearly everything (reports, briefs and the empty first brief, agent mode, translation by model, /tweak, Terra Code, cloud runs, thinking replay, voice input). Needs the owner's OK to spend credit.
- **GitHub and servers:** a real device sign-in, creating and pushing a repository, a real Actions cloud run, a real pull request, a run on a real server over SSH, an MCP server they added being detected, MCP OAuth sign-in.
- **Real sites:** Discord after 0.9.3 (sleep, close, restart), the pop-up blocker, cookie banner rejection, autoplay on video sites, password fill and save on real sign-ins (iframe and multi-step sign-ins are known gaps), clean links, the Chrome Web Store banner, Sider or any real extension's side panel, a real Chrome or Firefox bookmarks file.
- **VPN:** ping numbers against a real nearby server, system proxy and TUN through pkexec and the real desktop settings, the starting VPN against the real FastNodes list.
- **Admin rights (1.1.0):** turning it on through a real polkit password prompt, TUN through the helper on the owner's desktop, and an update installed by the helper from a real release (only a genuine 1.0.7 .deb in a container has been). Removing the .deb taking the helper and sudoers file away.
- **Stuck pages (1.1.0):** the bar and Restart page on a real site that hangs (tests use a page stuck in a loop).
- **scTerra's own menus (1.1.0):** on real Windows and on KDE and GNOME, especially under Wayland (where they open is worked out from the last press, untested there), with a real mouse and a screen reader; extension menu items with icons.
- **A real mouse:** dragging sidebars and tabs over the page, the hiding sidebar's and toolbar's edges, gestures and middle-click scrolling, the split bar, dragging a download into another app.
- **KDE:** menu and pinned taskbar icons after installing the .deb.
- **Input methods (1.1.0):** Enter with a real Japanese, Chinese or Korean input method in the assistant, briefs, Terra Code and name fields (tests can't drive an IME; `shared/composing.ts` checks `isComposing` and key code 229).
- **Hosted server (owner's decisions):** deploying the Worker with tool support and the reports route, logging upstream failures, and the dashboard's `MAX_OUTPUT_TOKENS`.

## Release history

All published on sc-simpledev/scTerra for Linux, Windows and both Macs unless noted. Full notes for each round are in `git show eea984a:CONTEXT.md`.

| Version | Date | Tag commit | What it brought |
|---|---|---|---|
| 1.1.2 | 2026-12-09 | | Apps (open and work in desktop apps, with fixed controls and a disclaimer), thinking levels and photos in the assistant, `read_tab` and 25 tool rounds, the tab tree removed, Cowork plans and Continue in Terra Code, patches, SUGGESTIONS 204, 205, 208, 221, 223, 228, 230, the website's Apps scene and New in 1.1.2 with every shot retaken, the chat box fitting beside a report, menus that flip when there's no room, and a bug scan by a subagent (osascript reading typed text as options, Windows' ApplicationFrameHost and newer terminals unblocked, typing on after focus moved, a command split over steps, approvals that cut the text short, Stop covering only the newest reply, Windows Stop mid-step, pid 0 and pop-up windows bound as the app, apps for text-only models in Terra Code, `read_tab` after a redirect, Retry without the photos) |
| 1.1.1 | 2026-12-08 | | Cowork in the chat with a permission picker, the assistant closer to Claude's, briefs on their own screen, a calmer Terra Code start, `--admin-rights on\|off` |
| 1.1.0 | 2026-12-08 | | UI pass to theme.html (page header with section, summary and buttons on every sc:// page; link teal for AA; teal selection; key caps in the palette; lighter disabled buttons), a bug scan by a subagent (reader view reaching sc:// pages, Mac browser import, Firefox profiles by whole path, quit-time timers and the crash log against the closed database, Terra Code terminals that fail to start, a daylight-saving day in History search), SUGGESTIONS 221 to 230; then, before the tag went out: the sc:// pages to theme.html's last pass (26px titles, plain-case labels, `lists.ts`, white page nav), stuck pages restart in place (bar, Reload, tab menu), Remember admin rights on Linux, and a second bug scan (sync after stop or switched off mid-run, blocker and trailing-dot hosts, AI stream errors, clearing every download, the password lock timer, made-up gesture events, abort listeners piling up, Terra Code snapshot pruning); and last, the assistant and Terra Code like the Claude desktop app (`AssistantParts.tsx`), scTerra's own menus on Windows and Linux (`themedMenus.ts`, `ContextMenu.tsx`, flag `system-menus`), the frosted side tab list (`sc-frost`), two more bug scans by subagents (admin helper and TUN file swaps, going back a version with admin rights, a bad extension side panel path, MCP arguments, agent mode on lists, unscanned first pushes, project language servers, empty Claude turns in the app and on the server) with their off-limits patches applied, and a Cowork brainstorm (SUGGESTIONS 231 to 246); and after the first tag failed on the Mac unit tests (`tun.test.ts`'s stand-in `shasum`), theme.html's cards on every settings-like page (`Card.tsx`), Settings' search in its header, the open page in teal in the pages' nav, and two more bug scans (sc:// pages and shared code; the browser's own UI and overlay) |
| 1.0.7 | 2026-12-06 | `eea984a` | scTerra's own setup window on Windows (tested under Wine only), the Linux install window to match, a shorter page menu (This site submenu), SUGGESTIONS 211 to 220. Release run 47695806062 passed every job and published at 20:18 UTC; all four VMP-signed where needed, smoke tests Windows 1.2 s, Linux 1.3 s (Widevine 4.10.3112.0 ready), Apple silicon 3.5 s, Intel Mac 5.6 s |
| 1.0.6 | 2026-12-06 | `35a14a5` | The fixes left from 1.0.5's bug scan (prompts on navigation, update rollback feed, side panel hiding, sync sends, worktree deny rules) |
| 1.0.5 | 2026-12-06 | `b2aac8b` | Themed installers, the AppImage installing itself, Aurora on for new profiles, a four-part bug scan, menu polish. First run reused a failed run's draft |
| 1.0.4 | 2026-12-01 | `7b79437` | SUGGESTIONS 186 to 201: group colours and folded icons, reopen after closing many, palette usage, frame logins, download previews, dark per site |
| 1.0.3 | 2026-12-01 | `1a0eb82` | Terra Code shaped like Claude Desktop's Code tab, shared UI parts, Settings, Bookmarks and tabs reworked, Projects and Artifacts, a downloads panel, a terminal, a hiding toolbar |
| 1.0.2 | 2026-11-28 | `526277b` | A bug and polish sweep, autoplay per site, Ctrl Shift D, /rename |
| 1.0.1 | 2026-11-28 | `bae7729` | The Dark theme fixed (`followTheme`), a polish pass to theme.html, bookmark files, closing tabs below. First production VMP signatures |
| 1.0.0 | 2026-11-27 | `589a478` | DRM (castLabs), git and pull requests in Terra Code, Auto mode, plugins and hooks, site content blocks, notifications, markup, voice input |
| 0.9.3 | 2026-11-27 | `4ee9e6d` | The Discord sign-out fix (`unloadPage`), a pop-up blocker, clear browsing data, shortcut editor, and 17 more browser basics |
| 0.9.2 | 2026-11-27 | | Terra Code runs on your own server over SSH, `!` and `#`, /context, /doctor, link hints, QR codes, routines |
| 0.9.1 | 2026-11-26 | | A deep bug scan and fixes; bookmark imports keep folders |
| 0.9.0 | 2026-11-26 | | Linux menu icons, `--smoke-test` in releases, find in all tabs, clean links, Now playing, search keywords, images in chat |
| 0.8.0 | 2026-11-23 | | Remove VPN, GitHub sign-in and linking, 15 suggestions |
| 0.7.4 | 2026-11-20 | | Terra Code's 18 ideas (setup card, language servers, headless mode, sandboxes, secrets check), MCP detection fixes, chat tools |
| 0.7.3 | 2026-11-20 | | An interactive checklist, GitHub access, cloud runs on Actions, questions with choices |
| 0.7.2 | 2026-11-19 | | UI polish; plan approval, review comments, session list, MCP directory, settings in Terra Code's panel |
| 0.7.1 | 2026-11-19 | | Terra Code's session panel, thinking levels, helpers |
| 0.7.0 | 2026-11-19 | | Terra Code as a full coding harness |
| 0.6.5 | 2026-11-19 | | Address autofill, a calculator, SUGGESTIONS 1 to 13. 0.6.4 (`6e61b63`) failed on Windows and was never published |
| 0.6.3 | 2026-11-14 | | Focus timer page, sidebar timer, ten refinements, the CI layout |
| 0.6.2 | 2026-11-14 | | VPN ping fix, countdown timer, more brief sources, workspace hours |
| 0.6.1 | 2026-11-13 | | A bug round, tab snooze, /tweak, tab tree, Briefs restyle and the focus timer |
| 0.6.0 | 2026-11-11 | `88f2978` | AI Briefs, Google as default search, tabs across the top, split view cards, onboarding |
| 0.5.5 | 2026-11-11 | | Seventeen report and assistant items (live drafts, reports as a tool call, slides) |
| 0.5.4 | 2026-11-10 | | Reports with miscounted brackets |
| 0.5.3 | 2026-11-10 | | Reports in any shape, updates that retry, Windows TUN rework. 0.5.2 was never published |
| 0.5.1 | 2026-11-10 | | Native tool calls, checkpoints, command undo, review |
| 0.5.0 | 2026-11-09 | | The TUN switch, the Linux TUN fix, the landing page |
| 0.4.9 | 2026-11-09 | | Terra Code inside the assistant, tab freeze fix |
| 0.4.8 | 2026-11-09 | | Terra Code's tools actually run; 3× daily AI limits |
| 0.4.7 | 2026-11-09 | | Windows intro and reload-loop fixes, Terra Code renamed, the starting VPN |
| 0.4.6 | 2026-11-08 | `3caff77` | Settings pages and search, site controls, ten features. The last version on the deleted Deno server |
| 0.4.5 | 2026-11-08 | `95edcdc` | Docked developer tools, force dark, password autofill, web search, Code with AI (beta) |
| 0.4.4 | 2026-11-07 | | Cookie banners, two-step codes, link preview, sidebar sites, highlights, mini apps |
| 0.4.3 | 2026-11-06 | | Mac TUN, vaults without a master password, the print box; carries 0.4.2's report presets and AI files |
| 0.4.1 | 2026-11-05 | | Performance Mode |
| 0.4.0 | 2026-11-05 | `1b27e29` | Pinned tabs, several windows, installed sites, Task Manager, Mac self-updating |
| 0.3.4 | | | Extensions menu, side panels |
| 0.3.3 | | | Google sign-in with Electron's own identity (no Apple silicon build) |
| 0.3.2, 0.3.1, 0.2.0 | | | Early releases (0.3.1 has no Apple silicon build); 0.3.0 was never published |
