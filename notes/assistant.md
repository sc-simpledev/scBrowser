# The assistant, Terra Code and scTerra AI

Tests use a mock model (`e2e/aiMock.ts`), so what a real one does is mostly unknown: see [gaps.md](gaps.md).

## Replies

- Reports are parsed in `packages/shared/src/report.ts` (`scanJson`, `toBlocks`), which mends miscounted brackets, cut-off replies and many shapes. The quickest way to see what a model really wrote is the saved chat in the `chats` table of `~/.config/scTerra/browser.db`.
- Native tools for both provider formats, with text in the reply as the fallback. A first-round `bad-request` turns tools off for that reply only (`toolsOff`); a model goes into `noReportTool` only once a reply without tools has worked. Errors keep the server's own reason (`serverReason` in `packages/ai/src/types.ts`: short plain text, never HTML). Terra Code first sends again without pictures, then rethrows a too-long error (`TOO_LONG`).
- Claude's thinking blocks, with their signatures, are replayed unchanged (`replayBlocks`).
- A question whose reply fails is saved only once a reply comes. Chats may have up to 2000 messages and 20 million characters (`withinChat` in `ipc.ts`).
- **Tries again by itself** (`ai/retry.ts`, shared by the chat, side panel, quick answers, Act on page and Terra Code): a busy or broken provider (408, 425, 429, 5xx but 501, a dropped connection, an error part way) is asked again after 1, 3 and 8 seconds, or when it says to (`retry-after`), at most three times. A wrong key, no credit, a refused request or Stop isn't. `AiError` carries `temporary` and `retryAfter`; never tell from the message's words, as scTerra's own say "credit". Only the round that broke is asked again, so a tool never runs twice, and what it had written stays on screen until the next go says something. An empty reply gets one more go. Tests set `SCB_AI_RETRY` (seconds); the mock's `failures` says what to answer with.
- **Retry with another model** (`AssistantRequest.model`) is for that reply only; `via` on the reply keeps it for Continue and the report repair, and isn't saved.
- Web search posts to DuckDuckGo's HTML page (lite as fallback) without cookies; `SCB_SEARCH_URL` replaces it in tests.
- **Save as PDF:** `markdownBody` (`printPdf.tsx`) makes HTML, `savePdf` prints it in a hidden window under a CSP that allows only inline styles and data pictures.
- **Notifications** (`assistantNotify`, `replyNotice`): when a reply is done, fails or waits for a yes while its tab isn't in front.
- `appsNotice` and other one-time notices go on the first reply that asks for them (`notices: true`).

## What it may do by itself

- `CHAT_PERMISSIONS`: Plan only, Ask first, Auto-edit, Auto, Full auto (`assistantPermission`, per device; anything unknown reads as `ask`). Each tool in `main/ai/chatTools.ts` has a kind (`read`, `arrange`, `change`), and `needsApproval(kind, permission, detail)` in `shared/ai.ts` decides.
- **Plan only** offers `read` tools and answers any other call with `PLAN_ONLY_NOTE`. The address bar's and New Tab's quick answers use it, as they can't show a question.
- **Auto:** passwords, payments, buying and sending to other people always ask (`alwaysAsks`), even over a Terra Code "always allow" rule. `act_on_page` clicks and types without asking otherwise. All three are the owner's decisions.
- **Full auto** asks only for `privateData` (passwords, codes, keys, card and bank details), password managers and admin commands (`adminAppText`). Never-apps, admin prompts, private fields, scTerra's own windows and MCP deny rules stay refused. It's only turned on through `FullAutoWarning`, shows a red strip, and goes back to Auto at each start (`SettingsStore`). Terra Code has none, and the side panel sends no permission, so it stays Ask first.
- **Keep going?** after `MAX_CHAT_TOOL_ROUNDS` (25) rounds, up to 100; Full auto takes the yes, Plan only never asks.
- **Plan checklist:** `update_plan` sends `plan` events, drawn by `PlanCard.tsx` and saved with the turn. "Continue in Terra Code" leaves a task in its box (`codeHandoffTask`, `seedOnly`) without starting it.

## Files and documents in a chat

- The + menu's Folder asks main for one through its own dialog (`cowork:pick`): the page only ever holds the folder's id. `CoworkFiles` (`main/ai/coworkFiles.ts`) resolves every path with realpath and keeps inside it, refuses scTerra's own profile and system folders, writes files that run when opened but never opens them, and sends deletes to the system's bin.
- **Undo:** each change is journalled and the old file copied under `<userData>/cowork/<undoId>/` (files over 200 MB aren't; copies go after 7 days, journals after 90). Undo skips a file whose sha256 no longer matches what the reply left. One file can go alone (`cowork:undo-file`) unless a move touched it. The changes are saved with the turn, so Retry and Edit keep a reply that changed files.
- **Documents** are read in main (`documentText.ts`) and put into the message as `<attached-document name="…">` (`withDocuments` escapes a closing tag); `shownMessage` takes them out again. A paste over 4,000 characters becomes one.
- Temporary chats never save and turn memory off (`temporary: true`). Drafts are kept per chat: `sessionStorage` on the page, a module-level map in the side panel.
- **A project's own model and style (1.2.3):** `Project.model` and `style`. The order is Retry's model, the project's, then the usual one (`projectModel`, `projectStyle` in shared `projects.ts`); a provider that's gone falls back.

## Claude or ChatGPT in the side panel (1.2.3)

- The panel's name is a button (`PanelName`) for a menu main draws (`chatSiteMenu` in `window.ts`), as a site's own view would cover one drawn in the page. `assistantSite` keeps the choice; the sites are in `packages/shared/src/chatSites.ts`.
- It's the site itself in a `WebContentsView` (a second `SidebarSites` in `main/sidebarSites.ts`), with the browser's own session, so an account signed in in a tab is signed in here. **scTerra sends it nothing**, not even the page's address.
- A press that opens a window (signing in with Google) becomes a real tab with `window.opener` (`adoptPopup`, `TabManager.adoptFromPanel`), which closes itself and gives the sign-in back.
- `OwnAssistant` stays mounted behind a chat site, so its chat goes on. A question for scTerra's own assistant, as from a page's menu, brings it back until the panel closes (`ownForNow`).

## Apps on this computer

- `open_app` and `use_app` (chat) and `app` (Terra Code) drive `main/desktopApps/`: `catalog.ts` finds apps, `drivers.ts` has X11 (`x11Desktop.ts`, scTerra's own X client, so nothing to install), Windows (PowerShell) and Mac (JXA), and `control.ts` enforces the rules on every step **whatever the model sends**: input only to a window of the process it opened, only while that window is in front, an allowlist of keys, text limits, and risky typed text asks (checked over the whole line so far).
- `appControl` is on by default (the owner's choice) and only `allowApps()` can turn it on; `settings.set()` drops it from anywhere else. It isn't synced. Not offered in private windows; a model that can't see pictures gets `open_app` alone (`handOver`), and `appsAbsentPrompt` tells the model why when there are none.
- `shared/apps.ts` has two tiers. `appRisk` apps (terminals, file managers, settings, editors, password managers) open after a native warning; `NEVER_WORDS` (admin prompts, the system's protection, scTerra) never open. **Always for this app (1.2.3):** `appsAllowed`, matched by desktop file id and its command together, per device; only `SettingsStore.allowApp` adds to it, and password managers can't be in it. Settings › AI lists them with Ask again.
- One reply may use several apps (`ReplyApps`) and 500 actions; only the newest 3 screenshots stay in the conversation. The banner's Stop, Esc and Ctrl+Alt+Shift+S stop every reply in an app. `useEscapeStops` stops a reply on Esc from anywhere on its page.
- **Wayland:** apps run through XWayland (`xwayland.ts`), started from their own Exec line with `WAYLAND_DISPLAY` taken away, as `gio launch` would hand them to the session. One that opens as a Wayland window anyway can't be seen, and the model says so. scTerra's X client reads each window's process from X-Resource, not `_NET_WM_PID`, which an app can fake.
- On a Mac every argument goes to the scripts in `SCB_APP_ARGS`, never as osascript's own arguments (text starting with `-e` would be more script).

## Act on page

- `ai/agent.ts` uses real input: `AIM` scrolls to the element and hit-tests it, `sendInputEvent` presses, `HIT` asks whether it arrived, and `PRESS` falls back to the page's own events. Something in the way is reported, not clicked through. Typing uses `insertText`, checked by `HOLDS`, falling back to `SET`.
- `SNAPSHOT` reads open shadow roots and same-origin frames, never cross-origin ones. 30 steps at most; three unreadable replies in a row stop it. Private fields are refused here, not left to the model.

## Briefs

- Opening one shows `BriefReader.tsx`, named in the address (`sc://briefs/#<id>`). Its chat (`briefs:ask`) numbers web pages after the brief's own sources; `<revised-brief>` in a reply replaces the text and keeps one step of Undo.

## Terra Code

- Every run ends with an `outcome` event before `done` or `error` (`end()` in `coder.ts`): use `return await end(…)`, since a bare `return` lets `finally` run first.
- **A moved file is one change** wherever it's counted or listed: `session.renamed` holds every move, `changes()` gives the new place `from` and the old place `to`, and `changedFiles()` leaves out the old one.
- Undo holds text files as text (`originals`), other files as snapshot objects (`opaque`) and moves as pairs of paths (`moved`). Never put a file that isn't UTF-8 in `originals`: writing it back damages it.
- Sessions are in the `chats` table (ids `code-…`), checkpoints and git snapshots under `<userData>/terra-code/`. A session is saved 400 ms after it last changed; `newSession` saves first.
- The terminal uses Python's `pty` (else `script`; PowerShell over pipes on Windows), so there's no native module. Sandboxes: bwrap, `sandbox-exec`, or a dev container.
- **GitHub:** the token goes only on remote commands to github.com, pushes are scanned for secrets, and nothing force-pushes. The GitHub CLI's default sign-in lacks the `workflow` scope that cloud runs need. Cloud runs commit a trigger workflow on `scterra-cloud/<id>` and send the model key as a sealed secret; SSH runs send a git bundle and keep the key off disk and off the command line. Tests stand in with `SCB_GITHUB_API`, `SCB_GH_CLI_TOKEN` and `SCB_SSH`.
- **Windows:** cmd gets its line as written (`windowsCommand`, `windowsVerbatimArguments`), several lines are joined with `&`, a line break inside quotes is refused, and PATH is read whatever its case (`pathOf`).
- Coming back to a Terra Code tab makes its project the chosen folder again; files git can't commit stay among the session's changes.

## Hosted AI server

`HOSTED_AI_URL` (`packages/shared/src/ai.ts`) is `https://scterra-ai.scspace-dev.workers.dev/v1`, the Cloudflare Worker `scterra-ai`, deployed by the owner with `npx wrangler deploy` from `server/`. Keys and route settings are Wrangler secrets; limits are shared through one Durable Object, `Limits`. The Deno Deploy app was deleted on 2026-11-10, so 0.4.6 and older have no hosted AI.

- Routes come from `API_KEY_n`, `MODEL_n`, `REASONING_n`, `BASE_URL_n`, `WEIGHTING_n`, `FORMAT_n` and `VISION_n` (default: true for Anthropic format, false for OpenAI format). Two or more routes means weighted random routing with failover before any text is sent. `BASE_URL_n` includes `/v1` for OpenAI format and leaves it out for Anthropic format. Details in [server/README.md](../server/README.md).
- Limits: `REQUESTS_PER_MINUTE` 30, `REQUESTS_PER_DAY` 3600 and `TOKENS_PER_DAY` 7,200,000 per address; `GLOBAL_TOKENS_PER_DAY` is the owner's spending cap, by default 20 × `TOKENS_PER_DAY` (144,000,000), and one address may use at most half of it (`ADDRESS_SHARE`). The budget fits the advertised bonus: 10 × 7.2M is half of 144M. Dashboard values win over these (`keep_vars`), so the owner must change or delete the old ones there. `HOSTED_BRIEFS_PER_DAY` (5) is counted in the app only, times the bonus (`hostedPerDay`).
- **More scTerra AI (1.1.6):** the app sends `X-Scterra-Boost: default` while scTerra is the default browser and `default, discord` once the scSpace Discord invitation (`DISCORD_INVITE`, until 2027-01-01 local time) was also opened from it (`shared/aiBonus.ts`, `main/aiBonus.ts`); the Worker multiplies the daily request and token limits by 5 or 10 (`boostFrom` in `server/src/limits.ts`), never the per-minute, concurrency or global ones, and never past half the global budget. The header can't be checked, so anyone can claim it; the global cap bounds the cost, and two addresses claiming the whole bonus can still use up a day. Default is checked again every 10 minutes (`app.isDefaultProtocolClient` on Linux and Mac; on Windows the `UserChoice` ProgId for https). On Windows scTerra now registers itself under HKCU (`windowsRegistration`) so it's listed in Default apps, and Make default opens `ms-settings:defaultapps?registeredAppUser=scTerra`; the uninstaller removes those keys. The card is on sc://ai#bonus; the first start after an update opens it once if there's anything left to get (`announceAfterUpdate`), and a new profile reads it on the welcome page instead. A development build can't make itself the default (the button is disabled).
- `MAX_OUTPUT_TOKENS` defaults to 16,000 in code, but the dashboard's value wins (`keep_vars`). OpenAI-format routes with reasoning spend it on thinking, which is the likely cause of empty first briefs.
- Tools and pictures (1.1.6): the app no longer has a compiled-in switch. `ai/hostedFeatures.ts` reads `data[0].capabilities.{tools, vision}` from the Worker's `/v1/models`, at most hourly and only while scTerra AI is set up; the store tells pages when it changes. No answer, or a Worker without `capabilities` (1.1.5's), means no tools and no photos, so app and Worker can be released in either order. Cloud runs ask the same way (`cloud/runner.ts`). Pictures are taken inline only (`data:` PNG, JPEG, GIF or WebP, 5 MB each, `MAX_IMAGES` 20), go only to routes with `VISION_n`, and are refused with `no_vision` before counting when none has it; the app then sends again without them. `MAX_BODY_BYTES` defaults to 8 MB for photos, but a dashboard value wins (`keep_vars`).
- **The Worker changed in 1.2.2** (up to 128 tools and 2000 messages, `max_completion_tokens` for thinking models, cut-off calls passed on as written). The app asks `/v1/models` for `maxTools` and keeps to 32 until it's deployed. The Worker swallows upstream errors without logging the reason.
- There's no sign-in, only IP limits, so it can be used as a free API from outside the browser, with pictures once a route has `VISION_n`. Each step in an app sends a picture (about 1,600 tokens), so app tasks reach the token limits sooner.
