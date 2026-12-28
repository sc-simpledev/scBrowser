# Manual test checklist

Nothing here can run in CI. Take a release build, tick what works, and note what doesn't. About an hour per machine.

## Windows and Mac (neither has ever been run by hand)

**Install and start**
- [ ] Installs and opens. On a Mac, the "trust this app" steps on the website match what's on screen
- [ ] The intro plays, or shows its last frame with animations off
- [ ] Toolbar spacing is even on a fresh profile
- [ ] Windows, two screens at different scales (say a laptop at 150% and a monitor at 100%): close scTerra on each, maximised and not, and it opens there again at the same size with its buttons in sight; drag it from one to the other; unplug one
- [ ] Taskbar or Dock icon is right

**Self-update** (install the previous version first)
- [ ] It finds the update, downloads it and restarts into the new version
- [ ] Settings shows the new version afterwards

**VPN**
- [ ] Browser-only connection loads a page
- [ ] System proxy: another app uses it, and it's undone after turning off and after force-quitting scTerra
- [ ] TUN: the administrator prompt appears, another app's traffic goes through, and routes are gone after turning off
- [ ] Windows: wintun.dll loads (its checksum has never been confirmed by hand)

**Everyday**
- [ ] Sign in to Google. Reaching the password step counts
- [ ] Install an extension from the Chrome Web Store and open its popup
- [ ] Passwords save and autofill on one real site
- [ ] A site that reloaded forever on Windows no longer does

## New in 1.2.4

- [ ] The new icon in the taskbar, Dock and Start menu, in the Windows setup and the Mac's disk image. Windows may keep the old one until its icon cache renews
- [ ] sc:design › Colour › Site colours, on the toolbar and over the whole window, with sites you use, light and dark. On Windows the strip behind the window's buttons matches
- [ ] Play music in one tab and a video in another, then open a new tab: both are there, and pause, float, speed and Go to work with real players (YouTube, Spotify)
- [ ] The magnifying glass, in the address bar and on a new tab: one search with another engine, then the next is back on yours

## New in 1.2.3

- [ ] New topbar at sc://flags: tabs, pinned tiles, groups, dragging a tab onto a button, and each list opening under its button
- [ ] The screensaver's clock with seconds on is in the middle of the screen
- [ ] Assistant › the arrow by its name › Claude, then ChatGPT: sign in (also with Google), send a message, add a file, close scTerra and open it again
- [ ] With the VPN on for just scTerra, a private window's pages show the VPN's address. Closing the main window stops them until you choose to carry on without it
- [ ] Ask the assistant to open the file manager, choose Always, and it opens the next time with no question
- [ ] A few sites you know are full of adverts (news, video, a shop), on Standard and on Strict: adverts gone, nothing broken
- [ ] Double-click a picture with a QR code in it
- [ ] A project with its own model and style, with two providers set up

## Any machine, new in this round

**Printing, dragging, retries and the screensaver (1.2.2)**
- [ ] Print pages 2-3 of a long PDF from the viewer to a real printer: two pages come out, at their own size. Windows and the Mac have never been tried
- [ ] Print on both sides, Long edge and then Short edge: the back of the sheet reads the right way when turned as the box says
- [ ] A PDF with a landscape page among upright ones: each prints its own way
- [ ] Use the system's print box from the same place: its page range holds too
- [ ] Drag a link from a real page to the bookmarks bar, then a "drag this to your bookmarks" script button (a bookmarklet), and press it on another page
- [ ] Drop one bookmark on another: a folder of both, with its name to type. Drag a tab onto another and hold: a group; pass over quickly: only the order changes. On Windows, KDE (Wayland and X11) and the Mac
- [ ] sc://flags, Screensaver, Restart; on a new tab Ctrl K, Screensaver: the whole screen, no toolbar or taskbar, and Escape comes back. With two screens, the right one fills
- [ ] With a real provider (your OK first), turn Wi-Fi off for a few seconds in the middle of a reply: it says it's trying again and finishes
- [ ] Sign in to a site that forgets you when the browser closes, close scTerra, open it: still signed in (Settings › Privacy › Stay signed in after closing)
- [ ] Linux .deb: Restart from Settings or sc://flags brings scTerra back
- [ ] A PDF with Chinese or Japanese text, and a scan: both show, and Ctrl F finds words on the last page of a long one

**The new look and the fixes with it (1.2.0)**
- [ ] Update a copy of 1.1.7: it restarts into 1.2.0 and the What's New chip shows these notes once
- [ ] Windows and the Mac at 100%, 125%, 150% and 175%: the strip behind the window buttons matches the toolbar in light, dark and with another accent, nothing in the toolbar is cut, and the Snap Layouts menu still opens
- [ ] sc:design: put on each ready-made look, light and dark, on your own screen. Words stay readable, nothing is cut off, and the strip behind the window's buttons matches on Windows
- [ ] sc:design › Font › Your system's: scTerra takes the font your other apps use, and menus and popups still fit
- [ ] sc:design › Colour: drag your own colour about. Every window follows without lagging
- [ ] With a screen reader on (NVDA, VoiceOver or Orca): the pages' own menu, sc:design and the More menu say what each row is and which one is on, and nothing is read twice
- [ ] The Glass and Aurora looks scroll smoothly on an older or battery-powered computer; Performance Mode makes them plain
- [ ] A long working session: Settings, History, the assistant and Terra Code in a narrow window and in split view, with nothing cut off or squeezed
- [ ] Linux AppImage: Install on its first window, and Restart on sc://flags, both bring scTerra back by themselves
- [ ] VPN: deleting a subscription's group says it takes its connections; deleting one made by hand says only the group goes
- [ ] Change a password on a real site for a login with a note, press Update: the note is still there
- [ ] Terra Code with a real model: attach a picture while it's working, and it's used; `git mv` a file, then commit from the bar
- [ ] The assistant with a document attached and web search on: the sources are about the question, not the document's words

**Full auto and the assistant (1.1.7)** (a real model costs credit: ask the owner first)
- [ ] Pick Full auto under the box: the red warning comes up with Cancel focused; Esc, Cancel and a click outside all leave the mode as it was
- [ ] Agree: the button under the box turns red, the red bar shows above it, and Back to Auto puts it back
- [ ] With Full auto on and a real model, ask it to open Dolphin and make a folder: no question, the step says "without asking (Full auto)"; Esc stops it
- [ ] Full auto still refuses a sudo or polkit password window, and never types into a password field on a page
- [ ] Full auto still asks before opening KeePassXC and before each step in it, before typing `sudo` in Konsole, and before filling a password or card field through a browser MCP tool
- [ ] Quit and reopen scTerra: the picker says Auto, not Full auto
- [ ] A reply's Try again arrow lists the models of two providers; picking the other one writes the reply with it, and the next message uses the chat's own model again
- [ ] A long job past 25 rounds of tools asks "Keep going?"; No makes it answer with what it has
- [ ] Chat title menu › Save chat as PDF, and an artifact card's Save as PDF: the files open in a PDF reader with headings, lists, tables and code readable
- [ ] Send a message, switch to another app: a notification says the reply is ready; clicking it brings scTerra and the chat's tab to the front (KDE and Windows)
- [ ] Two downloads going: Pause all pauses both, Resume all resumes both
- [ ] Zoom a site, then sc:design › Websites › Sites you zoomed: it's listed; pressing it puts the open tab back to the default zoom
- [ ] In scTerminal, `echo https://example.com`: Ctrl+click opens it in a new tab; a long address that wraps onto the next line opens whole; cd elsewhere, restart scTerra, and the tab reopens in that folder
- [ ] On GitHub's file editor, Ctrl+/ comments out a line (it no longer opens scTerra's shortcuts there); on the toolbar or an sc:// page it still does

**Windows laptop (1.1.6)**
- [ ] On the laptop where scTerra looked too big: the window fits the screen, every button in the toolbar, Settings and the assistant is reachable, and a saved size bigger than the screen comes back inside it
- [ ] Settings › About › Remember admin rights: one Windows prompt, then Settings says it's on; `%ProgramFiles%\scTerra Helper` holds xray.exe, wintun.dll and helper.ps1, and Task Scheduler shows `\scTerra\Admin-…`
- [ ] With it on, the whole-computer VPN (TUN) starts with no prompt, another app's traffic goes through, and turning the VPN off removes the adapter
- [ ] Quit scTerra while TUN is on: the core and the adapter are gone within a few seconds
- [ ] Turning it off removes the folder and the task (no prompt if the helper answers); uninstalling scTerra with it on removes them too
- [ ] Settings › AI › More scTerra AI › Make default opens Windows' Default apps at scTerra; after picking scTerra under Web browser and coming back, the card says Default browser and 5×

**More scTerra AI, VPN failover and apps (1.1.6)** (deploy the Worker first)
- [ ] Linux: Make default makes links from other apps open in scTerra, and the card says 5×; Join on Discord opens the invitation and the card says 10×
- [ ] The first start after updating to 1.1.6 opens sc://ai at More scTerra AI once, and not at the next start
- [ ] VPN: connect to a server, then make it stop (turn off its network or block it): within about 5 seconds scTerra is on another server in the same group, and the VPN page says which
- [ ] Linux: remove xdotool (`sudo apt remove xdotool`), then ask the assistant to open LibreOffice Writer and type a line: it works with nothing installed

**scTerminal (1.1.5)** (Linux, with Remember admin rights on)
- [ ] Ctrl Shift ` opens it in your home folder; `cd` changes the folder in its header; Ctrl R, Ctrl W and Ctrl C reach the shell
- [ ] Settings › About › scTerminal: picking "Don’t ask" shows the polkit prompt once, then `sudo whoami` says root with no password, in the folder you're in
- [ ] "Ask me each time" asks y/N on the terminal; "Ask for an scTerminal password" asks for that password, not your Linux one, and doesn't show it as you type
- [ ] "Off" refuses `sudo`; "Your computer’s sudo" asks for your Linux password as usual
- [ ] Turning Remember admin rights off sets scTerminal back to your computer's sudo
- [ ] With zsh or fish as your shell: what `sudo` does there (bash is the only shell given scTerra's `sudo` for sure)
- [ ] `terra fix the failing test` opens Terra Code in that folder with the words in its box, not sent
- [ ] Windows: cmd opens in a tab and `dir` works; Settings says cmd has no sudo for scTerminal to look after

**Apps (1.1.5), with a real model that can see pictures**
- [ ] "Open Dolphin" (or your file manager) shows a warning that says what it can reach, then works in it after Open
- [ ] One message that needs two apps opens both and works in each
- [ ] A password manager (KeePassXC, KWalletManager) opens only after a warning that says its pictures go to the model's provider
- [ ] Esc stops it while it works in an app, and on the assistant page while a reply comes in

**Assistant round (1.1.6), with a real model**
- [ ] Plan only with a folder: ask it to tidy the folder. It lists and reads, then says what it would do, and nothing in the folder changes
- [ ] A reply that changes two files: the arrow beside one puts back only that one
- [ ] Select words in a reply with the mouse: Ask about this puts them in the box as a quote, and copying with Ctrl+C still works
- [ ] Read aloud under a reply speaks it and stops when pressed again
- [ ] Paste a long document into the assistant page's box: it goes as Pasted text.txt, and the reply reads it
- [ ] In the side panel, ↑ in the empty box brings your last message back; switching tabs shows "Now on …"

**Terra Code, with a real model** (only ever run against the mock)
- [ ] With your own Anthropic or OpenAI key, tools run. Nothing should appear as JSON in the chat
- [ ] With Ollama and a model without tool support, it still works, falling back to text
- [ ] Run a command that changes files: they appear under Review, and Put back restores them
- [ ] Close scTerra in the middle of a chat, reopen the chat: it remembers its work, and Undo all still works
- [ ] Review: Keep and Put back on separate changes in one file

**Hosted AI**
- [ ] After the Worker with tools is deployed: `curl https://scterra-ai.scspace-dev.workers.dev/v1/models` shows `capabilities`, and within an hour 1.1.6 on scTerra AI searches the web, writes a report, and Terra Code uses real tools
- [ ] With a route that sees pictures: a photo in the chat is described, and the assistant can work in an app. With none: the photos button says scTerra AI doesn’t take photos

**Everything else**
- [ ] KDE taskbar shows the right icon with `desktopName` set
- [ ] Read aloud speaks a page, and stops when picked again. On Linux this needs speech-dispatcher, otherwise it says no voices are installed
- [ ] Encrypted DNS: pick Cloudflare, and pages still load
- [ ] VPN failover: turn it on, connect, kill the server, and it moves within about 90 seconds
- [ ] Padlock: Font changes the page's text and leaves icons alone

## New in 0.9.0

- [ ] After installing the .deb: scTerra has its icon in the app menu, and on a taskbar button pinned while it's closed
- [ ] Now playing: play a YouTube video or Spotify song, switch tabs; pause, play, picture in picture and speed work from the control
- [ ] "Float videos when you switch tabs" (Settings > Tabs and toolbar): a YouTube video floats when you leave its tab and comes back when you return
- [ ] Clean links: open a link with utm_source or fbclid from a newsletter or Facebook; the address loses them and the page still works
- [ ] Copy link to highlight: paste the link into another browser and it scrolls to the words
- [ ] Tab search (Ctrl Shift E): a word from inside another tab finds it, and Enter opens the find bar there
- [ ] Right-click an image on a real site, Ask AI about this image, and ask what it shows (needs a model that takes pictures)
- [ ] Search keywords: yt, wiki, gh, maps, ddg and one of your own
- [ ] Sync between two devices keeps the order of bookmarks on the bar and inside folders
- [ ] With your OK to spend credit: `SCB_REAL_AI=hosted e2e/hidden.sh e2e/realAi.spec.ts` (see the top of that file for your own key)

## New in 0.9.1

- [ ] Import from your real Chrome, Edge, Brave or Firefox: the folders come along, and bookmarks you already had stay where they were
- [ ] Bookmarks > Tidy up with Wi-Fi off: nothing is offered for removal as dead
- [ ] A mistyped address shows "The site's address couldn't be found" with ERR_NAME_NOT_RESOLVED under it
- [ ] Reader view (F9) on a real article: the title once, with site and reading time

## New in 0.9.2

- [ ] Terra Code on your own server: Runs on > Your server, enter user@host (SSH key already set up), Check says Ready, send a task, close scTerra, reopen later: the card says Finished, and Fetch the branch brings it here
- [ ] The same server run with "Push its branch" on, to a project whose remote the server can push to
- [ ] A GitHub Actions run that fails shows "It stopped: …" with the model's own words on its card
- [ ] Terra Code with typescript-language-server installed in a TypeScript project: a type error made by an edit is mentioned to the model, and fixed
- [ ] Terra Code: !git status, # a note, /context, /doctor, /style learning, /security-review, /pr-comments #n on a real pull request
- [ ] A changed file opens in VS Code at its line from the session panel (or in the system's app without VS Code)
- [ ] Side assistant with your own Anthropic key: the status line shows tokens and a cost; /compact on a long chat, then the chat carries on
- [ ] With memory on, say a lasting preference: a reply offers to remember it, and Remember adds it to AI settings > Memory
- [ ] Save as a note into an Obsidian vault folder: the note opens in Obsidian with its front matter
- [ ] Link hints (Ctrl .) on a busy real site (GitHub, Wikipedia): letters on links and buttons, typing one clicks it, Shift on the last letter opens a link in the background
- [ ] QR code under the padlock: a phone's camera opens the page
- [ ] "Opens in" a workspace under the padlock: a link to that site from another app or a typed address lands in that workspace
- [ ] Ctrl and Shift click on side tabs, then right-click: group, move to a workspace, ask AI about them
- [ ] Tidy tab titles (tab menu, With AI) on ten real tabs
- [ ] The hidden sidebar (sc:design › Layout) on the real desktop, X11 and Wayland, at 100% and scaled: it slides smoothly both ways, comes out from the edge in a window and maximised, and with Show it over the page a playing video keeps playing beside it
- [ ] The new sidebar (sc://flags, New sidebar, then Restart): drag a tab onto New tab's row, the Reading list and Bookmarks buttons and another workspace's mark; swipe sideways with two fingers on a touchpad; each list at the foot, light and dark
- [ ] Ask AI about part of the page (page menu, Ask AI) on a chart, with a model that takes pictures
- [ ] A saved tab set with a timetable opens at its time, in its workspace
