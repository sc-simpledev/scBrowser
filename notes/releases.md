# Release history

All published on sc-simpledev/scTerra for Linux, Windows and both Macs unless noted. What each brought, as people read it, is `WHATS_NEW` in `packages/shared/src/updates.ts`; longer notes are in git history (`git show 30a7efa:CONTEXT.md`, and `git show eea984a:CONTEXT.md` for the ones up to 1.0.7).

| Version | Date | Tag commit | In a line |
|---|---|---|---|
| 1.3.0 | 2026-12-29 | `bfed006` | The Design Update: every part of the look at sc:design, eight ready-made looks, search engines' icons, menus by keyboard, Settings regrouped, over 80 fixes. Release run 52414736100; the first tag's run (52395457916) failed twice on an Intel Mac unit test, so the tag was moved before publishing |
| 1.2.4 | 2026-12-27 | `d56f1e1` | Site colours over the whole window, Now playing and the logo on a new tab, another engine from the magnifying glass, the new logo. Release run 52189751758 |
| 1.2.3 | 2026-12-26 | `f78b223` | Claude or ChatGPT in the side panel, blocking on the page as well as on requests, the New topbar flag, private windows through the VPN, QR codes in pictures, notes and `main/` reorganised. Release run 51910014371, every job passed first time, published at 06:43 UTC |
| 1.2.2 | 2026-12-24 | `30a7efa` | PDFs print as they are, drops on bookmarks and tabs, the assistant's own retries, a screensaver flag, shorter menus, about 90 fixes. Release run 51511528372; the first tag's run (51508666466) failed on the Intel Mac's unit tests, so the tag was moved before publishing |
| 1.2.1 | 2026-12-23 | `dfb6bd7` | Shorter menus, the sliding sidebar, the New sidebar flag, Windows' window size, about 70 fixes |
| 1.2.0 | 2026-12-23 | `d368840` | The scStudios look everywhere, Focus timer and stats, Act on page on a real mouse, about 40 fixes. Carries 1.1.8, which was never published |
| 1.1.7 | 2026-12-13 | `513c67e` | Full auto, Retry with another model, Keep going?, PDFs of chats, reply notifications |
| 1.1.6 | 2026-12-11 | `aa2ac12` | scTerra AI with tools and pictures, Plan only, VPN failover, admin rights on Windows, apps on Linux with nothing to install |
| 1.1.5 | 2026-12-10 | `dfb41ab` | scTerminal, risky apps after a warning, several apps per reply, Esc to stop |
| 1.1.4 | 2026-12-09 | `910e678` | The side panel's thinking level, temporary chats there, drafts per chat |
| 1.1.3 | 2026-12-09 | `823d9df` | Files and documents in the chat, temporary chats, branches, apps on Wayland |
| 1.1.2 | 2026-12-09 | | Apps, thinking levels and photos, the tab tree removed |
| 1.1.1 | 2026-12-08 | | Cowork in the chat with permissions, briefs on their own screen, `--admin-rights` |
| 1.1.0 | 2026-12-08 | | scTerra's own menus, stuck pages that restart, admin rights on Linux, four bug scans |
| 1.0.7 | 2026-12-06 | `eea984a` | scTerra's own setup window on Windows, the Linux install window |
| 1.0.6 | 2026-12-06 | `35a14a5` | Fixes left from 1.0.5's bug scan |
| 1.0.5 | 2026-12-06 | `b2aac8b` | Themed installers, the AppImage installing itself, Aurora |
| 1.0.4 | 2026-12-01 | `7b79437` | Group colours, frame logins, download previews, dark per site |
| 1.0.3 | 2026-12-01 | `1a0eb82` | Terra Code after Claude Desktop, Projects and Artifacts, a downloads panel, a terminal |
| 1.0.2 | 2026-11-28 | `526277b` | A polish sweep, autoplay per site |
| 1.0.1 | 2026-11-28 | `bae7729` | The Dark theme fixed, bookmark files, first production VMP signatures |
| 1.0.0 | 2026-11-27 | `589a478` | DRM, git and pull requests in Terra Code, notifications, voice input |

**Before 1.0:** 0.2.0 to 0.9.3 came out up to 2026-11-27. Never published: 0.3.0, 0.4.2, 0.5.2, 0.6.4. No Apple silicon build: 0.3.1, 0.3.3. 0.4.6 is the last that used the deleted Deno server, so it and older have no hosted AI; copies older than 0.2.0 can't update themselves.
