export const RELEASES_URL = 'https://github.com/sc-simpledev/scTerra/releases/latest'

export type UpdatePhase =
  | 'idle'
  | 'checking'
  | 'current'
  | 'available'
  | 'downloading'
  /** Downloaded, and waiting for a restart. */
  | 'ready'
  /** Restarting into the new version. */
  | 'installing'
  /** A newer version exists, but it has to be installed by hand. */
  | 'manual'
  | 'error'

export interface UpdateState {
  phase: UpdatePhase
  /** The newer version, once one has been found. */
  version: string | null
  percent: number | null
  error: string | null
  /** False where this copy can't replace itself, such as a development build. */
  supported: boolean
  /** A downloaded update goes in by itself when the browser closes. A .deb needs a password, so it doesn't, unless admin rights are kept. */
  installsOnQuit: boolean
  /** This version, when it arrived by an update and its notes haven't been seen yet. */
  whatsNew: string | null
}

export const IDLE_UPDATE: UpdateState = { phase: 'idle', version: null, percent: null, error: null, supported: false, installsOnQuit: false, whatsNew: null }

export interface ReleaseNotes {
  version: string
  date: string
  items: string[]
}

/**
 * What each version brought, shipped inside the app so it shows with no network, newest first.
 * Shown once after an update, and kept in Settings under About.
 */
export const WHATS_NEW: ReleaseNotes[] = [
  {
    version: '1.3.0',
    date: '2026-12-28',
    items: [
      'The Design Update. Make scTerra look how you like at sc:design: its colour, font, buttons, corners, icons, panels, new tab, assistant, briefs and the layout of its own pages. Every change shows straight away in every window, and it opens from the pages’ sidebar, the menu, Ctrl K or Customise on a new tab.',
      'Eight looks to put on with one press: scSpace, which is how scTerra has always looked and still does until you change it, and Paper, Pebble, Console, Graphite, Aurora, Glass and Clear. Undo takes one off again, and you can save up to twelve of your own.',
      'Any colour can be your tint now, and there are seven more fonts, among them one made to be easy to read and your computer’s own. Words stay readable whatever you pick.',
      'Appearance has moved out of Settings to sc:design, along with where your tabs, bookmarks and toolbar buttons go. sc:appearance and your old links open it, and searching Settings still finds everything.',
      'Pick another search engine from the magnifying glass and its icon takes the glass’s place, in the address bar and on a new tab.',
      'Menus, lists and sets of choices work from the keyboard all the way through: arrows, Home, End, the first letter of a row, and Escape, which goes back to the button you came from. Arrows move along the tabs too, where Enter opens one and Delete closes it, and F6 goes to a question a site is asking.',
      'Settings is in smaller groups. Default browser is under General, backing up your settings is under Your data, and privacy and AI are parted by what they’re about. scTerminal is under More tools in the menu.',
      'Fixed: a long answer that arrived all at once left its end out of sight, in the assistant and Terra Code. Colours in the terminals are readable in light, and Windows’ contrast themes show which switches are on.'
    ]
  },
  {
    version: '1.2.4',
    date: '2026-12-27',
    items: [
      'Site colours have moved into Settings › Appearance, with more reach. The toolbar can take the colour of the site you’re on, or the whole window can: tabs, sidebar, assistant and menus. Words stay easy to read whatever the colour. If you had the old flag on, you still have it on the toolbar.',
      'A new tab shows what’s playing in your other tabs, under the search box: play or pause it, float a video, change its speed or go to it. With three or more it shows one, and the rest open under it. Settings › Appearance changes how many.',
      'Press the magnifying glass in the address bar, or in a new tab’s search box, to send that search to another engine, or to a site such as YouTube or Wikipedia. Your usual engine stays as it is. Backspace in the empty box takes your pick back.',
      'scTerra has a new logo, on its icon, in its setup and around its own pages.',
      'The logo is on a new tab, where the clock and date were. A new tab you had changed stays as you left it: Customise adds the logo, or brings the clock back.',
      'Fixed: the address bar shows the page’s address again after Paste and go, and after an empty @bookmarks or @history is left behind.'
    ]
  },
  {
    version: '1.2.3',
    date: '2026-12-26',
    items: [
      'Claude or ChatGPT in the side panel. Press the arrow by the assistant’s name and pick one: it opens there as its own website, signed in with your own account, and stays until you pick another. scTerra sends it nothing from your pages.',
      'Adverts and trackers are blocked on the page as well as on the way in. Adverts are hidden as they’re drawn, advert windows close, and a page that needs an advert’s script gets a harmless stand-in so it carries on working. The lists renew every few days, Settings › Privacy has ones for other languages and room for your own rules, and Strict also clears away cookie notices and newsletter boxes.',
      'New, to try: a new topbar, for tabs across the top. Turn on New topbar at sc://flags, with no restart. Tab groups sit on cards, pinned tabs are tiles, and buttons open Today, your bookmarks, reading list, history and chats over the page. It’s this or the new sidebar.',
      'Start typing on a new tab and it goes straight to the search box, with nothing to click. Turn it off in Settings › Search.',
      'Private windows go through the VPN while it’s on for just scTerra. If your main window closes, their pages wait until you choose to carry on without it. You can turn this off on the VPN page.',
      'Double-click a picture with a QR code in it, or right-click it, and scTerra reads the code. It shows where the address leads before anything opens. A site that uses the double-click for itself keeps it, and you can turn it off in Settings.',
      'Always for this app: when the assistant asks to open an app such as your file manager, you can say yes for good. Settings › AI lists them, to be asked again. Password managers always ask.',
      'A project can have its own model and reply style, for all the chats in it.',
      'Fixed: the screensaver’s clock stays in the middle of the screen, with seconds or without.'
    ]
  },
  {
    version: '1.2.2',
    date: '2026-12-24',
    items: [
      'Printing a PDF prints only the pages you choose, each at its own size. It used to print extra pages and make some of them bigger or smaller. Print on both sides now says which edge to flip on, long or short, and what each is for.',
      'Drop a link, a button that’s a script or a tab on the bookmarks to keep it, in the bar, the sidebar or the Bookmarks page. Drop one bookmark on another and both go in a new folder, ready to name. Hold a tab over another and the two become a group.',
      'The assistant tries again by itself when the AI provider is busy or fails, up to three times. It says why it’s waiting, what it wrote before stays until the new reply takes over, and Stop ends the wait.',
      'New, to try: a screensaver. Turn on Screensaver at sc://flags and restart, then press Ctrl K on a new tab. The new tab’s background fills the screen, with the time if you like (Customise), and any key or click ends it.',
      'Tidier menus. Customise, workspaces, the assistant’s style menu, a tab group’s menu and Settings › About show less until you ask for more. In the new sidebar, New tab sits under your tabs.',
      'Fixed, PDFs: pages of different sizes each keep their shape, Ctrl F finds words on every page, and Ctrl + and Ctrl - zoom the pages and keep your place, and links work. Chinese, Japanese and Korean letters and more kinds of scan are drawn. A PDF a form sends you opens.',
      'Fixed: Stay signed in after closing works again. Since a change in Chromium it kept nothing.',
      'Fixed, privacy: sites can’t list the names of your cameras and microphones until you let them use one. What you type for search suggestions, calls in the side panel, pages from link previews and new extensions go through the VPN like the rest. Forgetting a site takes its tabs out of Recently closed, and translating a page no longer sends Google’s cookies along.',
      'Fixed: Restart brings scTerra back on Linux, a link opened while scTerra starts or closes isn’t lost, and private windows follow your flags. The side panel and link previews ask for a password where a page wants one, and say when a page doesn’t load.',
      'Fixed, tabs: a link that turns out to be a download leaves no empty tab, a tab with words you’ve typed or a recording under way isn’t put to sleep, split view keeps its sides and comes back with its workspace, and renaming a group to another’s name joins them.',
      'Fixed, address bar: addresses with spaces, file paths, names on your network such as nas:5000, very long addresses and domains in other alphabets open instead of being searched for.',
      'Fixed, focus: a site already open when Focus Mode starts is blocked as you move around it, a rule from 00:00 to 00:00 blocks all day, and the stopwatch doesn’t count while the computer sleeps.',
      'Fixed, your data: History shows pages older than the newest 200 and finds words in any order, a login’s note keeps its lines, changing a password on a site offers to save the new one, dates in an attached spreadsheet are read as dates, and words typed just before a tab closes are saved.',
      'Fixed, the assistant: a chat open in the side panel and in a tab no longer loses what was said in the other, long chats with many sources are saved, and more chats are listed and found. Reports as slides leave nothing out, and a quiz saved as a PDF has its answers.',
      'Fixed, Terra Code: it never writes over a file you changed while it was asking, undo keeps files moved in from ignored folders, a stopped command really ends, a long paste no longer freezes the terminal, and a separate copy has its own terminal and files. A very long session goes on being saved.'
    ]
  },
  {
    version: '1.2.1',
    date: '2026-12-23',
    items: [
      'New, to try: a new sidebar. Turn on New sidebar at sc://flags and restart. Tab groups sit on cards in their own colour, and pinned tabs and New tab stay in reach. A row of buttons at its foot opens Today, your bookmarks, reading list, history and chats without leaving the page. Drop a tab on them, or on another workspace, to pin it, save it or move it.',
      'Shorter menus: the More menu, a tab’s menu and a page’s right-click menu fit on the screen without scrolling. What you use most is still at the top, and the rest is one step in, under what it’s about: This page, Group, Move or send, Put away, Save for later, Copy or share.',
      'With the sidebar set to hide, it now slides in and out instead of jumping, and the page moves along with it. It’s also easier to reach in a window that isn’t maximised, and it stays while you rename a group in it, drag its edge or drag a tab from it.',
      'New: the hidden sidebar can go over the page instead of moving it, so the page stays exactly where it is. Settings › Tabs and bookmarks › Show it over the page. Not on a Mac yet, which can’t show part of a page.',
      'Fixed: the right side of the window could be out of sight. Panels left wide on a big screen now fit a small one, and on Windows scTerra corrects its size when it opens on a screen with a different scale.',
      'Fixed: opening a link while scTerra was starting could lose the tabs from last time. If its saved data is damaged, scTerra now opens with what it could still read, where it used to show no window.',
      'Fixed: a tab a website had opened went blank when you closed the one it came from, and a call or a song paused in the background was put to sleep.',
      'Fixed: a download that broke off part way can be carried on or removed. Highlights and the words a citation points at are marked on the page again, and dragging a tab onto the page opens it beside the one you’re on.',
      'Fixed, privacy: Forget this site and “forget when its last tab closes” clear everything a site keeps. Act on page no longer types into a password or card field through the box around it. Pages on sites you keep away from AI are left out of a reading list brief and of Act on page’s plan.',
      'Fixed, VPN: choosing another server while one was still connecting could leave the VPN off, with pages loading without it, and it could come back on just after you turned it off.',
      'Fixed, Terra Code on Windows: commands with quotes or several lines run as written, programs such as VS Code and formatters are found, opening a script shows it instead of running it, and Auto asks before Windows’ dangerous commands too.',
      'Fixed, Terra Code: a rule that blocks a command covers every part of a longer one, looking at changes with git can no longer overwrite a file, and a refused push in a cloud run no longer prints the run’s GitHub token in its log.',
      'Fixed: Stop works at once while the assistant waits for a page, a search or an app connection. A model that never answers no longer holds up every brief. OpenAI’s GPT-5 and o-series models are asked in the way they accept.',
      'Fixed: a watched site that’s down for a moment no longer counts as a change, a site in the side panel can ask for permissions, and several password boxes from one page became one. A long chat’s name was cut off beside an open report, and a citation showed its raw code for a moment while a reply arrived.'
    ]
  },
  {
    version: '1.2.0',
    date: '2026-12-23',
    items: [
      'A new look, everywhere: one typeface, bigger text and buttons, solid panels instead of boxes and lines, and one square corner on every shape. Your accent colour now means “on” or “do this”. Pages sit flush with the window, and the toolbar, tabs and menus are redrawn to match, in light, in dark and in every accent.',
      'scTerra’s own pages share one layout, with a new sidebar, clear titles and tidier lists: Settings, History, Bookmarks, Passwords, VPN and the rest. AI is now called AI setup, and AI Briefs is Briefs.',
      'The Focus timer is redesigned, and what it adds up to has a page of its own: Focus stats.',
      'The assistant, its side panel and Terra Code look and work alike. The model is named once, by the message box, search is always above your chats, a chat opens at its newest message, and in a small window a report covers the chat instead of squeezing it.',
      'Act on page clicks with a real mouse and types with a real keyboard, so buttons that ignore pretend clicks now work, as do ones inside web components and frames from the same site. It can also press Enter, Escape or the arrow keys, open menus, scroll lists, go back a page and wait for one to load, for up to 30 steps.',
      'Deleting a VPN group, saved address details or an AI provider asks first, and says what goes with it.',
      'Terra Code: pictures, files and tabs you send while it’s working now reach it, every run ends by saying what it changed, and a file it moved counts as one change.',
      'Fixed: changing a saved password erased that login’s note. In Terra Code, undo could lose files that had been moved or linked, commits could fail or take in files you had staged yourself, and a reopened session showed steps you allowed as declined.',
      'Fixed: a web search with a document attached looked up the document’s words instead of your question, and a chat’s summary could end up in another chat. Reloading the assistant in the middle of a reply lost your question.',
      'Fixed: closing a tab that was still loading could, now and then, close the whole browser. The AppImage didn’t come back after Restart or after installing itself. Closing many tabs woke the sleeping ones first, importing a lot of bookmarks froze the window, and History’s search box vanished after a search with no results.',
      'Fixed: pressing Stop while the assistant searched the web could leave the chat waiting, unlocking passwords while a login was saved could lose it, and a message that couldn’t be sent now says so.'
    ]
  },
  {
    version: '1.1.7',
    date: '2026-12-13',
    items: [
      'Full auto, a new last choice under the assistant’s box: it doesn’t ask first. It opens any app, risky ones included, and sends, buys and deletes on its own. It still asks before anything with a password, code or card number, in a password manager, and before admin commands such as sudo. A red warning says all of this before it’s on, a red bar stays above the box while it is, and it goes back to Auto when scTerra closes. Admin and password prompts in apps, password and card fields on pages, and scTerra’s own windows stay out of reach in every mode.',
      'Try again with another model: the arrow beside Try again lists the models you’ve set up, for that one reply. The chat keeps its own model.',
      'A long job asks “Keep going?” after 25 rounds of tools instead of stopping, up to 100 in all. In Full auto it keeps going by itself.',
      'Save a chat as PDF from its title menu, and an artifact as PDF from its card, beside Markdown and Word.',
      'A notification when a reply is ready, or waits for your yes, while you’re in another tab or app. Clicking it brings the chat back. Settings › AI › Notifications.',
      'Downloads: Pause all and Resume all when two or more are going. Bookmarks: a folder’s menu sorts it by name or by date added.',
      'Settings › Appearance lists the sites you zoomed, each with its zoom, and puts one back with a press.',
      'Ctrl+/ opens the keyboard shortcuts, which now list the assistant’s keys too. Ctrl+K starts a new or temporary chat, opens Artifacts and Projects, and turns hiding the toolbar on or off.',
      'scTerminal: web addresses the shell prints open in a new tab with Ctrl+click, long ones that wrap onto the next line too, and the tab’s address follows the folder you cd to, so it reopens there.',
      'Fixed: Terra Code’s model and Thinking menus could run off the right edge of the window. Watched pages is tidier when empty. Quick answers in the address bar and on the New Tab page only read and look things up, so they never wait on a question they can’t show.'
    ]
  },
  {
    version: '1.1.6',
    date: '2026-12-11',
    items: [
      'scTerra AI’s daily limits are three times what they were. Make scTerra your default browser for five times that, and join the scSpace Discord from scTerra for ten times (the invitation works until 1 January 2027). Settings › AI › More scTerra AI. On Windows, scTerra is now listed in Default apps.',
      'VPN: if the server you’re on stops answering, scTerra moves to the quickest server in the same group within about 5 seconds. It’s on for everyone who hadn’t turned it off; the switch is on the VPN page and in Settings › Privacy and security.',
      'Remember admin rights now works on Windows too: after one Windows prompt, the whole-computer VPN starts without asking again. Settings › About.',
      'On Linux, the assistant no longer needs xdotool to use apps: scTerra does it itself, so there’s nothing to install. Where gio isn’t there, apps open from their own menu entry.',
      'Fixed: on a small or scaled Windows screen, scTerra could open bigger than the screen, with buttons out of reach. It now fits the screen it’s on, and opens maximised when it wouldn’t fit. A risky app’s warning showed in code type.',
      'scTerra AI can now use tools, as models from your own key do: web search, reading pages and tabs, reports, questions back to you, folders you hand over, desktop apps and Terra Code’s own tools, in the app and in cloud runs.',
      'scTerra AI can see photos you add and pictures of apps it works in, once its server says it can. If it can’t right now, the photos button says so.',
      'scTerra asks scTerra AI’s server what it can do at most once an hour, so a change there reaches you without an update. A server that doesn’t say gets no tools, as before.',
      'Plan only, a new first choice under the box: the assistant reads and looks, and says what it would do, but changes nothing in your tabs, folder or apps.',
      'A reply that changed several files in your folder can put back one of them on its own, from the arrow beside it. Recent folders in the + menu can be taken off the list.',
      'Pick out words in a reply and press Ask about this to quote them in the box. Replies can be read aloud, and show the model that wrote them, also in a saved chat.',
      'A paste longer than a few pages goes with the message as a document, which can be put back in the box. A big message says about how many tokens it is before it goes, in red when it’s too much for the model.',
      'In the side panel: ↑ in the empty box brings your last message back to change, each chat keeps what you’d typed in it, the steps a reply took fold into one line, and moving to another page says so, with a new chat about it one press away.',
      'Fixed: one request a model turned down could stop the assistant using tools with it until scTerra restarted. Terra Code gave up its tools on a conversation that was only too long, and now tries again without pictures a model won’t take. When a model turns a message down, its own reason is shown. Starting a new chat or deleting one while a step waited for approval, or a summing-up was under way, could leave the side panel stuck.'
    ]
  },
  {
    version: '1.1.5',
    date: '2026-12-10',
    items: [
      'scTerminal: a terminal in a tab (cmd on Windows), from sc:terminal, Ctrl+Shift+` or the AI menu. It follows the folder you cd to, keeps Ctrl keys for the shell, and Terra Code’s own terminal is the same shell.',
      'In scTerminal, type terra, or press Ask Terra Code, to open Terra Code in that folder with your words, or what you piped in, waiting in its box. Nothing is sent until you send it.',
      'On Linux, with Remember admin rights on, sudo in scTerminal can run through scTerra as root, in the folder you’re in: with no password, after a yes, or with a password of its own. You can also turn sudo off there, or keep your computer’s own. Settings › About › scTerminal.',
      'The assistant can open risky apps, such as terminals, file managers, system settings, code editors and password managers, after a warning that says what they can reach. It never opens admin prompts.',
      'One reply can use several apps, in the chat and in Terra Code, and take as many steps as the task needs. Esc stops it, in an app or anywhere on the assistant page, the side panel and Terra Code.',
      'Fixed: trackers on a page you opened from a new tab could get through while it loaded. Retry on a download that redirects now takes the failed one’s place, and pressing Retry twice no longer fetches it twice. Changing the master password just as the vault was reset brought it back, and a login saved during the change could be lost. Two bookmark folders with the same name were moved, with their bookmarks, at every sync, and a sync cut short could bring back what you’d deleted elsewhere. A deleted Terra Code chat could come back if a run was stopped as it was deleted. Quitting while VPN servers were being checked left a core running.',
      'Search suggestions are no longer asked for addresses with a path, query or sign-in, or for local and file addresses, as in Chrome and Firefox. A PDF from a site that gives no size is read up to 64 MB.'
    ]
  },
  {
    version: '1.1.4',
    date: '2026-12-09',
    items: [
      'The side panel can think before it answers: pick a level from the reply style button under its box (the same level as the assistant page). Its reasoning shows folded above the reply.',
      'Temporary chats in the side panel too, from the dashed bubble at its top.',
      'Long messages you send fold after a dozen lines, with Show more. Esc stops a reply that’s coming in, going to another chat and back keeps what you’d typed, and the side panel has a button back to the newest message.',
      'A chat saved as Markdown lists the files each reply changed in its folder.',
      'Models that can’t see pictures can now open an app for you and leave it to you. When the assistant can’t use apps, it says why and where to turn them on.',
      'Fixed: using apps, turned on in 1.1.3, was off again after a restart, and another computer with apps off could turn them off here through sync. A chat begun on the assistant page and carried on in the side panel lost its Undo list. Very long chats stopped saving. Deleting a saved login now asks first.',
      'The assistant’s file tools no longer reach a key folder through a link, keep a private file private when they change it, and won’t write files that start a program or add-in. RTF documents in any language read correctly.'
    ]
  },
  {
    version: '1.1.3',
    date: '2026-12-09',
    items: [
      'Work with files in the chat: pick a folder with the + in the box and the assistant can read, write, rename and sort the files in it, and only there. It asks before it deletes anything, which goes to the bin. What it changed shows under the reply with Open, Show in folder and Undo.',
      'Attach documents to a message: PDF, Word, PowerPoint, Excel, RTF and text files, up to five at a time.',
      'Temporary chats, from the dashed bubble at the top: not saved and with memory off. Branch into a new chat from any reply.',
      'Reports and other artifacts can be copied as Markdown or saved as a Word document from their card.',
      'Using apps is now on by default. The first reply says what it can do and how to turn it off in Settings › AI. On Wayland, apps run through XWayland (Linux still needs xdotool).',
      'Fixed: scterra --admin-rights from a root terminal stopped with “Missing X server”, and an “&” in a name was lost in scTerra’s menus.'
    ]
  },
  {
    version: '1.1.2',
    date: '2026-12-09',
    items: [
      'The assistant can open an app on your computer and work in it when you ask, in the chat or in Terra Code: write a letter in LibreOffice, fill in a spreadsheet. It’s off until you turn it on in Settings › AI, asks before it opens each app, works only in that app’s own window while it’s in front, and can’t open terminals, settings, file managers, password managers, other browsers or code editors. Mail, chat, shopping and payment apps ask before every step. A bar at the top of the screen shows while it works, with Stop, and Ctrl+Alt+Shift+S stops it from anywhere. Very capable models can, rarely, try to get around limits like these, so watch it while it works. On Linux it needs an X11 session and xdotool.',
      'Choose how hard the assistant thinks, from Auto to Max, beside the permissions under the box. Its reasoning shows folded above the reply.',
      'Attach photos with the + in the box, or by pasting or dropping them, when the chosen model can see them.',
      'Longer jobs: the assistant can read your other open tabs, and take up to 25 steps in one reply. A job of several steps keeps a plan that ticks off as it goes, and Continue in Terra Code hands the job over with its plan.',
      'A link opened in a new tab is an ordinary tab again, not nested under the page that opened it. This also ends the tabs that sometimes stopped working until closed and opened again.',
      'Also: “@” in the box picks tabs or a whole group, Group by site, Ask about these tabs from a group’s menu, Copy as Markdown link, Try again on a failed download, “/” to search History, Bookmarks, Highlights and Archived tabs, Forget a site from History, and Terra Code’s changes copied or saved as a patch.'
    ]
  },
  {
    version: '1.1.1',
    date: '2026-12-08',
    items: [
      'The assistant can do things in your browser, not only talk about it: list, open, switch to, group and close tabs, add bookmarks and reading list items, and act on a page. A picker under the box says how much it may do without asking, as in Claude: Ask first, Auto-edit (opens, arranges and saves on its own) or Auto. Passwords, payments, buying and sending things to other people always ask.',
      'The assistant looks more like Claude’s: a light greeting with the mark beside it, a + in the box for a report layout, tabs and web search, and the model beside Send. Web search shows in the box while it’s on. The sidebar starts with a plain New chat, its empty list is one quiet line, and recent chats aren’t listed twice on the start screen.',
      'Briefs open on a screen of their own, set like an article with their sources at the foot and the next brief a press away. A chat beside each one answers questions about it, searches the web for more when asked, and changes the brief when you ask (shorter, a part added, a different tone), with Undo.',
      'Terra Code’s start is calmer: a lighter heading, a shorter line, and its starters as one row.',
      'On Linux, admin rights can be turned on or off from a terminal: scterra --admin-rights on (or off) asks for your password through sudo and says what it did.',
      'Tool calls hold up better: a tool call cut off or sent back malformed by a model is caught and answered, rather than ending the reply.'
    ]
  },
  {
    version: '1.1.0',
    date: '2026-12-08',
    items: [
      'A page that stops responding can start again where it was, with its history: a bar offers Restart page, Reload does the same, and the tab’s menu has Restart page for a page that only looks stuck. No more closing the tab and opening it again.',
      'On Linux, Settings › About can remember admin rights: give your password once, and updates install and the whole-computer VPN starts without asking again. It’s off to begin with, and turning it off takes the rights away.',
      'A calmer look across scTerra’s own pages, closer to the scFlow style: smaller page titles, labels in plain case, one list style for History, Bookmarks, Downloads, Archived tabs and Passwords, and a lighter sidebar. Each page opens with where it sits, its name and one line on what it’s for, with its buttons to the right of the name rather than scattered down the page.',
      'Settings, AI, Passwords, VPN, Site blocker, AI Briefs, Flags and Task Manager group their options in cards, each with its name and a line on what it holds. Settings’ search sits beside the page’s name, the open page is marked in teal in the sidebar, and the password options are switches like the rest of Settings.',
      'The assistant looks and works more like the Claude desktop app. Chat and Code switch at the top of its sidebar. A new chat starts with a greeting and the box in the middle, with topics under it that open a few starters. The box has its own model picker. A saved chat’s title is a menu for starring, renaming, saving as Markdown, moving to a project and deleting. A button takes you back down to the newest reply.',
      'Terra Code’s box holds its mode, model and effort, as the chat’s does, and its sidebar matches the chat’s.',
      'On Windows and Linux, right-click menus, the tab menu and the More menu are drawn by scTerra, in the same look as the rest, with each row’s keys beside it and submenus that open from the keyboard. Use system menus in sc://flags brings back the system’s own.',
      'The side tab list is lighter: the open tab and pinned sites sit on softly frosted tiles, and bookmarks in the sidebar fold away under their own heading.',
      'Links and teal words are a deeper teal that’s easier to read on light and dark, and text you select is highlighted in teal.',
      'The command palette shows its shortcuts as keys, and buttons you can’t use yet are lighter.',
      'Smaller tidy-ups: Use memory sits with the memory it controls on the AI page, History’s Recap with AI buttons sit together, and Site blocker loses a heading it repeated.',
      'Import from another browser finds Chrome, Edge, Brave, Chromium and Firefox on a Mac, and Firefox profiles kept in a folder of your choosing.',
      'Links in reader view can’t open scTerra’s own pages, as the article is the website’s own.',
      'Describing a page to History as from before a day now searches up to that day’s midnight, including days the clocks change.',
      'A Terra Code terminal that can’t start says so and finishes, rather than waiting for good, and closing one on Windows ends what it was running.',
      'Quitting no longer leaves an update download, a page check, the privacy counts, sync or the crash log working against the closed database.',
      'Fixes: the site blocker also catches an address written with a dot at the end, an AI reply that fails partway says so rather than ending empty, Lock after for passwords counts from when you last used them rather than the last page you opened, Clear for all time clears every download, sync turned off during a sync stays off, Try again works for a file that couldn’t open, removing a workspace no longer opens a stray tab, and a page can’t draw a mouse gesture with made-up mouse moves.',
      'More fixes: a chat with Claude no longer breaks for good after one empty reply (on the free AI service too). Terra Code passes an MCP tool’s own “name” setting on, checks for keys before every push including a repository’s first, asks before starting a language server that comes with the project, and asks before reading outside the folder however the command spells the path. A second Terra Code task started while one runs is refused with a note rather than hiding the Stop button. Agent mode can pick from a list and carries on after one failed step. A double press on the microphone no longer leaves a recording running. An edited message gets its own “Remember this?” offer. One extension’s bad side panel no longer breaks the extensions menu.',
      'Safer admin rights and VPN: the admin helper copies an update so nothing else can change it once checked, and checks it before reading it. Setup, and the whole-computer VPN on Mac and Windows, check the VPN core and its settings where nothing else can swap them. Going back a version is no longer promised for when you close scTerra when it can only go in with your password. Saved passwords are only filled while the page is still on their site.'
    ]
  },
  {
    version: '1.0.7',
    date: '2026-12-06',
    items: [
      'On Windows, setup is scTerra’s own window from start to finish, in place of the Windows wizard: one page that says where it goes (with Change), a thin bar while it installs, and Open scTerra at the end. It follows Windows’ light or dark setting and stays sharp at any display scale, and removing scTerra uses the same window.',
      'On Linux, the AppImage’s install window has the same plain look: where it comes from and goes, what it adds, and Install. Enter installs and Escape is Not now.',
      'The page’s right-click menu is shorter: Hide part of this page, Change how it looks with AI and Forget this site are together under This site.'
    ]
  },
  {
    version: '1.0.6',
    date: '2026-12-06',
    items: [
      'A site’s permission question goes away when you leave its page, and asks again next time, rather than staying up over the next site.',
      'The closed-tab note’s Reopen brings back the tab it names, not whichever closed last.',
      'Tabs sent from another device open only once the sync folder has them marked as received, so a sync that fails can’t open them twice.',
      'Site blocker shows sites as unblocked as soon as a timed focus session ends.',
      'Import on the welcome page runs once, and says Importing… while it works.',
      'After going back to an earlier version, the next update check returns to the normal releases.',
      'Pages hidden behind the update screen stay hidden when you switch tabs, and the side panel no longer shows while something else still hides it.',
      'Terra Code’s copies of a project keep the project’s deny rules, and it asks before printenv, as the environment is where keys and tokens usually are.',
      'The assistant stops reading a page at 1.5 MB when the site doesn’t say how big it is.'
    ]
  },
  {
    version: '1.0.5',
    date: '2026-12-06',
    items: [
      'A new installer look on every system: on Windows, the installer has scTerra’s own pictures and plain words from start to finish; on a Mac, the disk image shows where to drag it.',
      'On Linux, the AppImage offers to install itself the first time it runs: it moves to ~/Applications, joins your apps menu with its icon, and opens again from there, where it keeps itself up to date. Not now is remembered.',
      'New profiles start with the aurora behind the new tab, so a first window isn’t bare. Turn it off in Flags.',
      'Ctrl D adds the page and opens its bookmark editor, as the star does, instead of quietly removing a bookmark that was already there.',
      'The tab menu and the More menu leave out what can’t be used just then, rather than showing it greyed.',
      'Typing Japanese, Chinese or Korean in the address bar, tab search, the palette or find no longer sends half a word when Enter picks the characters.',
      'A bug sweep across the app: split view keeps its other side when a tab sleeps or closes, the vault can’t be left with a lost key if the system keyring refuses one, a window saved on an unplugged screen opens where it can be reached, a project chat no longer mixes two replies, Terra Code’s Carry on in a copy sends new messages to the copy, notes typed just before closing a new tab are kept, and more.',
      'Terra Code asks before commands that read outside the project or delete branches, and a link pointing out of the project can no longer be written through.',
      'Polish from screenshots of every menu: one quiet list of widgets in the new tab’s Customise panel, the padlock’s two “Forget this site” controls told apart, and a workspace’s schedule days shown faintly until it’s switched on.'
    ]
  },
  {
    version: '1.0.4',
    date: '2026-12-01',
    items: [
      'Tab groups: the number beside a group’s name is gone. A folded group shows its first tabs’ icons instead, and a group can take a quiet colour from its menu, shown as a dot by its name and down its tabs.',
      'Closing a group, other tabs, the tabs below or duplicates now says so with Reopen, which brings them all back in their place.',
      'Tab search also finds tabs you closed, archived or snoozed, under the open ones, and opens them again.',
      'The command palette lists the commands you use most first. A setting changed from it can be undone from the note it shows.',
      'Search chats opens a chat on the message that matched, with the words marked.',
      'Add a page to a project from the tab menu, and copy or save a page’s highlights as Markdown or add them to a project.',
      'Watched pages show what changed inside a line, word by word, and the notification opens on it.',
      'Read aloud marks the sentence it’s reading and keeps it in view; click a sentence to read from there.',
      'Sign-in forms inside a frame (some banks, single sign-on) can be filled from the key menu with the login saved for the frame’s own site.',
      'The downloads panel shows a small picture of images and the icon of other files, and a picture can be copied from it.',
      'In Terra Code’s terminal, a file and line it prints (src/app.ts:12) is a link that attaches the file to the box.',
      'Split view puts the divider back where you left it for the same two sites.',
      'Dark pages per site from the padlock’s Site settings, at once and without a restart, so a site that’s dark already can be left alone.',
      'Settings’ Changed only starts with the settings you changed lately, newest first, each with Reset.',
      'A polish pass from screenshots of every menu: a leaner Terra Code More menu before a session starts, roomier rows in the padlock’s Site settings, clearer keys such as Ctrl `, and no empty or greyed rows where there’s nothing to do yet.'
    ]
  },
  {
    version: '1.0.3',
    date: '2026-12-01',
    items: [
      'Terra Code looks and works more like Claude’s desktop app: a plain message box with a + for pictures, files and commands, and the mode, model and thinking as small menus under it. Press ? in an empty box for its keys.',
      'A command palette for Terra Code (Ctrl Shift P) reaches every action, mode and session, and All sessions shows them as a board: what needs you, what’s working, and the rest.',
      'A Files tab in Terra Code’s panel: attach a file, or pin it to go with every message. Drop text files from your desktop into the box, and see a change side by side in Review.',
      'Terra Code names new sessions for you, starts work from a GitHub issue, shows test results with a Fix it button, and puts a dot on the toolbar when a session needs you.',
      'Commit only some of a session’s files, see the branch’s recent commits (with Explain and Revert), try the last message again with another model, and save a session as a web page.',
      'From any page: right-click code to try it in Terra Code, and send a local app’s console errors to it.',
      'Downloads show as they happen, as in Firefox: the button appears with the first one, a ring fills while they come in, and a panel opens under it with each file’s progress, speed and time left. Open a file when it’s done, drag a finished one out, or clear the finished ones from the panel.',
      'Hide the toolbar (with tabs down the side) so the page gets the whole window; it comes down when the pointer reaches the top or with Ctrl L, and the window’s buttons move to the top of the sidebar.',
      'A terminal in Terra Code (Ctrl `): a real shell in the project folder under the conversation, with Send to Terra Code for what it printed.',
      'Archive chats out of the list, and drop files on a project to add them.',
      'Projects and Artifacts in the assistant, as Claude has them: a project keeps related chats together, with instructions and files every chat in it uses, and Artifacts gathers every report, file and app your chats made.',
      'The assistant’s sidebar is laid out like Claude’s: new chat, search (titles and what was said), Projects and Artifacts at the top, starred chats, then the rest by when. Each chat’s menu stars, renames, moves it to a project or deletes it.',
      'The assistant beside a page shows the page it’s about, its starters and your recent chats, and opens in a tab of its own.',
      'On GitHub, a button in the address bar opens the repository, issue or pull request in Terra Code, cloning it first if it isn’t on this computer. Send a tab to another of your computers through sync, from the tab’s menu. Sites that ask to send notifications as they load get a crossed bell in the address bar instead of a popup.',
      'The chat starts with more to go on: your open tabs to ask about (Summarise sends one), your recent chats, and a few ways to begin.',
      'Settings is easier to find your way around: General comes first, Site permissions and Extensions have pages of their own, each page says what it holds, and bookmarks settings sit with tabs.',
      'Bookmarks can be searched, folders fold away, and moving or renaming is in each row’s menu. Pinned side tabs are tiles, and a group’s tabs sit in under its name.',
      'Forget a site when its last tab closes: pick it under Forget this site in the padlock, and its cookies and data go once no tab is left on it. Terra Code’s palette also finds what was said in earlier sessions.',
      'Closed a tab by mistake? A note offers it back. Keep a site awake, or reload a tab every few minutes, from the tab’s menu. Always show full addresses is in Settings, and the padlock shows who issued a site’s certificate and how many cookies it keeps.',
      'Fixed: a project with no remote showed every commit as waiting to be pushed; its branch menu now offers to publish it to GitHub. Also fixed: an invisible Copy button could catch clicks meant for the step below a reply.',
      'A cleaner look throughout: steadier pages, quieter scrollbars, softer shadows, and buttons, menus and notices that match.'
    ]
  },
  {
    version: '1.0.2',
    date: '2026-11-28',
    items: [
      'Autoplay can be allowed or blocked for one site, from the padlock’s Site settings, whatever Settings says for the rest. Block autoplay also holds sound a page starts muted and then unmutes by itself.',
      'Ctrl Shift D bookmarks all your tabs into a new folder.',
      'Name a Terra Code session with /rename, or rename any chat from its list.',
      'Fixed: Terra Code’s review numbered a change’s lines one off, and showed an empty line after the end of a file.',
      'Fixed: the menus in Terra Code’s bar opened behind the session panel in narrow windows, and trying a pull request again after it failed couldn’t make its branch.',
      'A tidier look, closer to scSpace: teal only marks focus, progress and what’s on, sidebars are a little smaller and set apart from the page, and addresses scTerra doesn’t have get a proper page.'
    ]
  },
  {
    version: '1.0.1',
    date: '2026-11-28',
    items: [
      'Fixed: choosing Dark in Settings did nothing on Linux. scTerra’s own pages and toolbar now follow the theme you pick, and switch at once.',
      'Netflix, Spotify and other protected streaming now play on Windows and macOS too, not just Linux.',
      'A quieter look throughout: popups are solid instead of see-through, selected rows are a neutral grey, and pages read at a slightly larger size.',
      'Close tabs below (or to the right, with tabs across the top) from a tab’s menu.',
      'Bookmark all tabs into a new folder, from the tab menu, More › Bookmarks or Ctrl K.',
      'Export your bookmarks as a file any browser can import, and import one another browser saved, on the Bookmarks page.',
      'Block autoplay, in Settings › Browsing: video and sound wait until you press play.'
    ]
  },
  {
    version: '1.0.0',
    date: '2026-11-27',
    items: [
      'Netflix, Spotify, Disney+ and other services that protect their video and music now play. scTerra downloads Google’s Widevine the first time it starts; Settings, Privacy shows how it stands.',
      'Terra Code does git for you: the branch button pushes, pulls, opens a pull request with a description written for you, and merges it, then switches back and tidies up. Commit and push, or commit and open a pull request, in one click. /push, /pull, /sync, /pr, /merge and /branch do the same.',
      'When a merge or pull stops on conflicts, Terra Code can resolve them for you, or give the merge up.',
      'Terra Code’s new Auto mode changes files and runs commands without asking, and still asks before risky ones such as sudo, pushing or deleting outside the project.',
      'Terra Code plugins: add Claude Code plugins (commands, agents, skills, hooks and MCP servers) from a Git address, after seeing everything in them.',
      'Terra Code can read and edit another folder too (/add-dir), shows your own status line command, reads your own CLAUDE.md and TERRA.md for every project, and follows @imports in them.',
      'Terra Code hooks: Stop hooks can keep it going, Notification hooks show on your desktop, and prompt and session-start hooks can add to what it reads.',
      'Block JavaScript, images, every pop-up or protected content for one site, from the padlock’s Site settings.',
      'Notifications from sites are listed under More, Notifications, and can be held during focus sessions or always (Do not disturb).',
      'Mark up a screenshot: boxes, arrows, highlights and blur, then copy or save it (More, Screenshot and mark up).',
      'Summarise a link from its Shift-click preview, without opening it.',
      'Speak to the assistant with the microphone button, through the AI service you set up.',
      'The assistant can look through your history when you ask about something you read before (titles and addresses only).',
      'Links from other apps can open in a little window of their own (Settings, Tabs), and Act on page can show its plan first (Settings, AI).'
    ]
  },
  {
    version: '0.9.3',
    date: '2026-11-27',
    items: [
      'Fixed: Discord asked you to sign in again after its tab slept, after closing and reopening it, and after restarting scTerra. Pages now get to save what they keep as they close, as in other browsers, which helps any site that holds its sign-in that way.',
      'A pop-up blocker: sites can only open new windows when you click something. The address bar shows what was stopped, to open it or always allow that site.',
      'Change any keyboard shortcut in Settings, under Keyboard shortcuts. Menus and the command palette show your keys.',
      'Clear browsing data with Ctrl Shift Delete: pick how far back, and whether history, downloads, cookies or the cache go.',
      'Ctrl S saves the whole page with its pictures, or as one .mhtml file.',
      'A Home button and Alt Home, a home page of your choice, and startup pages that open each time.',
      'One page zoom for every site, a text size and a smallest text size, in Appearance.',
      'Ctrl Tab can go through tabs in the order you last used them (Tabs and toolbar).',
      'Global Privacy Control tells sites not to sell or share your data. It’s on, under Privacy.',
      'Find in page can match case, and pages of JSON show as a tree that folds, with Raw and Copy.',
      'Resting on a tab shows a small picture of its page, with tabs down the side or across the top.',
      'From the tab menu: close duplicate tabs, copy the links of your tabs, move a tab to another window, and mute a whole site.',
      'Scroll with the middle mouse button, and mouse gestures with the right button. Both are off until you turn them on, in Browsing.',
      'Reader view has text size, font, line width and light, sepia or dark colours, from the Aa button in the address bar.',
      'Drag a finished download from Downloads into another app.',
      'Terra Code: /memory opens TERRA.md, /resume picks a saved session, /cost shows usage, /release-notes shows this list.',
      'Fixed: tabs across the top showed only their icons, whatever the room.'
    ]
  },
  {
    version: '0.9.2',
    date: '2026-11-27',
    items: [
      'Terra Code can run a task on a computer of your own over SSH, not just on GitHub Actions: choose Your server under Runs on. Your folder goes as it is, uncommitted changes too, it carries on with this computer off, and the work comes back as a branch you fetch.',
      'A cloud run that stops now says why on its card, in the model’s own words, and a reply the free scTerra AI cuts short is tried again.',
      'In Terra Code, type ! and a command to run it yourself, and Terra Code sees what it printed. Type # and a note to add it to TERRA.md.',
      'New Terra Code commands: /context shows what fills the model’s memory, /doctor checks your setup, /style makes it explain its choices or leave small pieces for you to write, plus /security-review and /pr-comments.',
      'With a language server installed, Terra Code hears about errors in a file right after it edits it, the way your editor underlines them. Changed files open in your editor from the session panel.',
      'The assistant has a status line with the chat’s tokens, cost and how full the model’s memory is, and /compact sums up a long chat so it can keep going.',
      'Save an answer as a Markdown note, straight into a folder you choose (an Obsidian vault works), from the button under each reply.',
      'With memory on, the assistant may offer to remember a preference you mention. Nothing is kept unless you click Remember.',
      'Link hints: press Ctrl . and type the letters on a link or button to click it, without the mouse.',
      'A QR code for the page, under the padlock or in the page menu, to open it on your phone. It’s made on this computer.',
      'A site can always open in one workspace: choose where under the padlock.',
      'Ctrl or Shift click tabs to pick several, then right-click to close, group, move, mute or ask AI about them together.',
      'Tidy tab titles shortens long titles with AI, keeping the full one on hover (tab menu, With AI).',
      'Ask AI about part of the page: drag a box over a chart or picture, from the page menu.',
      'Saved tab sets can open by themselves at a time on the days you pick, in a workspace of your choice, from Archived tabs.',
      'The Task Manager lists what’s working in the background: briefs being written, Terra Code, runs on GitHub or your server, and downloads.',
      'Fixed: an address you were typing in a new tab disappeared when you switched to another tab. It now waits for you when you come back.'
    ]
  },
  {
    version: '0.9.1',
    date: '2026-11-26',
    items: [
      'Importing from Chrome, Edge, Brave or Firefox now brings your bookmark folders, not just the bookmarks.',
      'Bookmarks Tidy up no longer calls every link dead when you’re offline, and a site that’s just down isn’t offered for removal.',
      'The new tab’s Customise panel shows each widget by its whole name, with its menus underneath.',
      'Error pages say what went wrong in plain words, like “The site’s address couldn’t be found”, with the technical name underneath.',
      'Reader view names the article once, with its site and reading time.',
      'Now playing lets go of a player paused more than half an hour ago, and its menu can hide one until it plays again.',
      'In a narrow window, the full-page assistant and Terra Code start with their chat list folded, and Terra Code’s floating session panel steps aside for a commit it starts.',
      'Fixed: saved chats called anything under 24 hours old “Today”; the reading list mixed up pages that differ only after the “?”; the privacy week could skip a day when the clocks changed; “Close other tabs” was offered with no other tabs; find in all tabs re-read every page on each key; and a few errors when a page or the app closed at the wrong moment.'
    ]
  },
  {
    version: '0.9.0',
    date: '2026-11-25',
    items: [
      'Now playing: when a tab you aren’t looking at plays sound or video, a small control under the tabs (or in the toolbar) plays and pauses it, floats it in picture in picture, changes its speed or takes you back to it. Videos can also float by themselves when you switch tabs, in Settings.',
      'Search keywords: type yt, wiki, gh, maps or ddg, a space and your search in the address bar to search that site. Tab after the keyword adds the space, and you can add your own in Settings.',
      'Tab search (Ctrl Shift E) also finds words inside your open pages, and opens the tab with them found.',
      'Right-click an image to ask the AI about it, or paste or drop a picture into the assistant’s box.',
      'Reply styles for the assistant: Normal, Concise, Explanatory or Step by step, from the pen under its box.',
      'Save a chat as a Markdown file, from the side assistant or the full-page one.',
      'A skill gallery on the AI page: ready-made skills like Find the catch, Draft a reply and Quiz me, one click each.',
      'Clean links: tracking tags like utm_source and fbclid come off addresses as pages open. Right-click a link for “Copy clean link”, or selected words for “Copy link to highlight”.',
      'The new tab search box offers your open tabs and Ask rows, like the address bar.',
      'Reading list: pages remember how far down you read, show it on their card, and open there again. “Read something in” offers to finish a half-read page first.',
      'AI Briefs can keep your follow-up questions and answers with each brief, if you turn that on.',
      'With tabs across the top, the focus timer can sit in the toolbar with its own play button.',
      'Sync now carries the order of your bookmarks and folders.',
      'Fixed: scTerra had no icon in the Linux app menu or on a pinned taskbar button. Smaller things: the find bar says when nothing matches, tab search marks the words it found, and the Task Manager names the popup layer.'
    ]
  },
  {
    version: '0.8.0',
    date: '2026-11-23',
    items: [
      'Remove VPN: one switch in Settings, or the card at the end of the VPN page, turns the VPN off and takes away its button, menu rows and Xray core. Install VPN brings it back, with your connections if you kept them.',
      'Sign in to GitHub with a button in Terra Code, with no CLI or token to sort out.',
      'Connecting a project to GitHub goes in three steps: your account, this project, and what Terra Code may do. A folder that isn’t on GitHub yet can get a new repository (pushed for you) or be linked to one you have. The start screen explains when to choose a folder and when to clone.',
      'Focus timer: Space starts and stops, B takes a break. Pick a sound for the end of a round (Chime, Bell, Soft or none) and its volume. Tries at blocked sites show as ticks on the Today timeline.',
      'AI Briefs you’ve read fold to one line, so the new ones stand out.',
      'Right-click a shortcut on the new tab page to pin it in place or remove it. Shortcuts get their own letter and colour.',
      'History folds many visits to one site in a day under a single row, and keeps the day’s date in view as you scroll.',
      'Bookmarks can be tidied: find pages saved twice and pages that are gone, and remove them when you say.',
      'Settings: click a search result’s name to jump to it on its page, where it lights up for a moment. Each page can be put back to its defaults. Ctrl , opens Settings.',
      'Menus show their keyboard shortcuts, and the command palette offers to ask scAI when no command matches.',
      'Easier to see and to use: every control shows the keyboard focus ring, faint text is a little darker in both themes, and the system’s “reduce motion” setting turns animations off without Performance Mode. Empty pages and searches with no results all look the same.'
    ]
  },
  {
    version: '0.7.4',
    date: '2026-11-20',
    items: [
      'Terra Code’s first-run card sets a project up in one go: commands it may run, MCP servers that fit, and its notes file.',
      'Clone a GitHub repository from Terra Code’s start screen, without a terminal.',
      'On GitHub: start Terra Code from an @terra comment, or on a schedule, through a workflow installed with one pull request.',
      '/fix-ci and /review #12, language servers for definitions and references, Claude Code’s settings and hooks, a token budget per session, and a check for keys and passwords before each commit.',
      'scterra code -p "task" runs Terra Code without a window, for scripts. Sandboxes on Mac and in dev containers.',
      'Chat can search the web, read pages, look at the page you share, and use your MCP servers. Edit a sent message to try again from there.',
      'The assistant reads the whole page in order: headings, tables, forms and what’s on screen.',
      'Tabs down the side can hide until the pointer reaches the edge, and the sidebar can take a colour.',
      'Fixed: MCP servers started with npx or uvx could time out on their first run, or not be found when scTerra was opened from a menu.'
    ]
  },
  {
    version: '0.7.3',
    date: '2026-11-20',
    items: [
      'Terra Code’s checklist is yours to change: tick, edit, add and remove steps, and it hears about it.',
      'Terra Code can ask you questions with choices, and so can scAI in chat.',
      'Connect GitHub to let Terra Code read issues, pull requests and Actions runs, and with your yes, open them.',
      'Cloud runs: hand a task to GitHub Actions, which carries on with your computer off and pushes a branch or pull request.'
    ]
  },
  {
    version: '0.7.2',
    date: '2026-11-19',
    items: [
      'Terra Code’s settings open in place in the session panel: click a setting to change it there.',
      'Plans can be approved: after a plan, start it as it is or edit it first, asking before each change or not.',
      'Leave comments on lines in Review and send them to Terra Code to deal with.',
      'Terra Code sessions are grouped by project, marked when working or waiting for you, and can be searched, pinned and archived.',
      'Rewind the code only, the conversation only, or both, and undo or redo a single step.',
      'Edited files are formatted with the project’s own formatter (Prettier, Biome, Ruff, Black, gofmt, rustfmt), once you allow it.',
      'Add common MCP servers in a click, and sign in to remote ones that need it.',
      'A tidier look across the AI pages: softer tables and a copy button on code in replies, quieter message boxes, a simpler AI Briefs header, Quick AI as one line on the new tab page.',
      'Fixed: typing a “/” over the address bar’s completion could lose it.'
    ]
  },
  {
    version: '0.7.1',
    date: '2026-11-19',
    items: [
      'A session panel beside Terra Code, as in Claude: the folder and branch, model and thinking level, how full its memory is, tokens used, the checklist, helpers, changed files and what it has done.',
      'Choose how hard the model thinks from the brain button or /effort: Low to Max, five levels, with Auto as Medium for coding.',
      'See the model’s reasoning, folded above each step (Claude, DeepSeek, Qwen and others that give it). Turn it off in Terra Code settings.',
      'Helpers: Terra Code can hand work to a general agent or send explore off to read around, several side by side, each shown as a card with its steps and report.',
      'The checklist shows the step it’s on, and stays open above the box while it works.',
      'Shift+Tab switches mode, Esc stops, the up arrow brings back earlier messages, replies have a Copy button, and a Latest button jumps back down.',
      'Fixed: with Claude, the thinking behind each tool call is now sent back with it, as the API expects.'
    ]
  },
  {
    version: '0.7.0',
    date: '2026-11-19',
    items: [
      'Terra Code connects to MCP servers: your own, kept encrypted, and a project’s, once you allow them. It asks before using each tool.',
      'Type / in Terra Code for commands such as /init, /review, /compact and /undo, plus your project’s own. Type @ to attach a file or an open tab, and paste pictures in.',
      'Rewind to before any message you sent: the files and the conversation go back together.',
      '“Always allow npm test* here” remembers a command for the project. Commands that only look never ask, and you can block others in Terra Code settings.',
      'Dev servers can keep running in the background, and command output shows as it arrives, with a Stop for each command.',
      'Terra Code can open your dev server in a tab beside yours, read it, catch console errors, take a screenshot, and click or type with your OK.',
      'Long sessions are summarised before the model’s memory fills, and a small meter shows how full it is.',
      'Choose the model and how hard it thinks for each session, commit with a written message, and work in a separate git copy that merges back.',
      'Project agents, skills and hooks from .terra/, a Linux sandbox for commands, notifications, and scterra code "task" from a terminal.'
    ]
  },
  {
    version: '0.6.5',
    date: '2026-11-19',
    items: [
      'The address bar fills in the rest of a site you’ve bookmarked or visited as you type. Backspace takes it away.',
      'Type a sum like 7*8, or a conversion like 5 km in miles or 30 c to f, and the answer shows in the list. Picking it copies it.',
      'Suggestions show the part you typed in bold, and bookmarked sites with their own icons.',
      'Type @bookmarks, @history, @tabs or @ai to search just that. Backspace on an empty box goes back.',
      'Shift+Delete removes the chosen history row. Ctrl+Enter turns a word into www.word.com.',
      'Right-click the address bar for Paste and go, and rest the pointer on a cut-off address to see all of it.',
      'Recently closed lists the last ten tabs you closed, beside Reopen closed tab.',
      'Side tabs show a card with the whole title, the site and its memory when the pointer rests on them.',
      'Fold a branch of the tab tree from its icon or the tab menu. Picking a folded tab opens the branch again.',
      'Drag a tab onto the page to open it beside the one you’re on. Double-click the split view divider to even it out.'
    ]
  },
  {
    version: '0.6.3',
    date: '2026-11-14',
    items: [
      'The focus timer has a new look: a ring that fills towards your goal, activities beside it, today on a timeline, and its settings folded away.',
      'Show the focus timer under your side tabs, from Settings or the timer’s own settings. It’s off unless you turn it on.',
      'Watched prices keep a history, drawn as a small chart with the lowest and highest.',
      'Snooze a tab until you next open its site, or snooze a whole tab group from its menu.',
      'Split view comes back when you return to either of its tabs, and a split can be saved as a pair to open again.',
      'The command palette shows your recent commands first and offers matching skills.',
      'The reading list shows how long each page takes to read, and picks something that fits the minutes you have.',
      'A blocked site offers “One more minute” after a short wait that grows each time that day.',
      'Recap your week from History or the palette.',
      'Send highlights to your new tab notes, or get a weekly brief on what’s new about them.',
      'A workspace can turn the VPN on while it’s open.',
      'New tab widgets can show only in the morning, the daytime or the evening.',
      'The More menu and the tab menu are grouped, with AI, Focus, Library and More tools in their own sections.'
    ]
  },
  {
    version: '0.6.2',
    date: '2026-11-14',
    items: [
      'A focus timer for any kind of work: a stopwatch or countdown rounds per activity, a daily goal, a week of bars and a 12-week calendar. It pauses when you step away.',
      'AI Briefs have a new look, today’s briefs as one edition with Listen to all, followed stories, briefs from your reading list or your focus week, and Save as PDF, Markdown or to your notes.',
      'Workspaces can switch in and out by themselves at set hours.',
      'VPN pings show one round trip through the server, so they match other ping tools.'
    ]
  },
  {
    version: '0.6.1',
    date: '2026-11-13',
    items: [
      'Briefs: ask a follow-up question under any brief, listen to it read aloud, always include sites you choose, and ask for only what’s new since the last one.',
      'A brief’s first run no longer comes back empty when the model spends its reply thinking.',
      'Snooze a tab from its menu, and it comes back by itself in an hour, this evening, tomorrow morning or next Monday.',
      'Type /tweak in the assistant to change how a site looks, like “/tweak hide the sidebar”. /tweak undo takes it back.',
      'Watched pages say what changed in a sentence, and a watched price can tell you only when it goes above or below a figure.',
      'Split view can open the left side’s links on the right.',
      'Type a sentence in the command palette, like “close all YouTube tabs”, and scAI does it. Closing always asks first.',
      'Recap yesterday, from the History page or the palette.',
      'Side tabs are a tree: a tab opened from a link sits under the tab it came from. Turn it off in Settings, under Tabs.',
      'A Privacy this week widget for the new tab page.',
      'Fixed: tabs going to sleep on Linux when memory was fine, tab groups splitting when a tab was dragged, full screen getting stuck after closing a tab, and history search and screenshots using the wrong day.'
    ]
  },
  {
    version: '0.6.0',
    date: '2026-11-11',
    items: [
      'AI Briefs: pick a topic and a time, and scAI searches the web and writes you a short, medium or long brief every day, every 2 days or every week.',
      'New briefs wait in the toolbar, on every new tab and in a Briefs menu beside Customise, and open by themselves the first time you start scTerra after one is written.',
      'Google is the search engine for new profiles. You can pick another during setup or in Settings.',
      'Tabs across the top have a new look: the open tab joins the toolbar, and a row with many tabs now scrolls instead of hiding the New tab button.',
      'Split view shows each page in its own card, with buttons to swap sides, keep just one tab, or close it.',
      'Setup suggests a few things to start with, and the new tab page has a Get started list for your first days.',
      'Lists with nothing in them yet say what goes there, and section headings match across scTerra’s pages.'
    ]
  },
  {
    version: '0.5.5',
    date: '2026-11-11',
    items: [
      'A report appears beside the chat while it is being written, filling in section by section.',
      'A reply that hits its length limit offers Continue, and the two halves become one reply and one report.',
      'A report that comes back unreadable is asked for once more by itself. Any newest reply has a Try again button.',
      'Present a report as slides inside scTerra, from the report\'s ⋮ menu, with speaker notes from your AI on request.',
      'Jump between a long report\'s sections from the list button beside its title.',
      'See what changed between two versions of a report: added parts are marked green, removed ones red.',
      'Save a report\'s quiz as cards for Anki or Quizlet, from Download.',
      'Select text on a page, right-click, Ask AI, Make study notes from this.',
      'With your own API key, reports are written through the provider\'s tool calling where it has it, which keeps their format valid.',
      'More report shapes are understood, a renamed report stays with its earlier versions, and the report gallery no longer squeezes the conversation.'
    ]
  },
  {
    version: '0.5.4',
    date: '2026-11-10',
    items: [
      'Reports open as reports even when the AI miscounts its brackets, which is what left study notes showing as a block of code.',
      'A reply that was cut off part-way still shows everything written up to that point as a report.',
      'If a report truly can\'t be read, the chat says so plainly and keeps what was written a click away.',
      'Stopping a reply before it starts no longer leaves it thinking for ever, and a reply that hit its length limit says so on the Assistant page too.',
      'Scrollbars are slim and match the theme on every page.',
      'The lines of a Notebook callout sit under its text.'
    ]
  },
  {
    version: '0.5.3',
    date: '2026-11-10',
    items: [
      'Reports always show as reports, whatever shape the AI writes them in, such as slides or sections.',
      'Download a report as slides for PowerPoint, Keynote or Google Slides.',
      'Edit a report\'s text in place with the pencil button, and the change is saved with the chat.',
      'Study notes end with practice questions. Press Quiz me to go through them one at a time.',
      'Reports list the pages they drew on, in the side page and in every download.',
      'Each report remembers the design you picked for it.',
      'Make one report from a tab group or all your tabs, from the tab menu.',
      'Summarise everything unread on the reading list at once.',
      'Text pasted with stray codes in it, such as &#39; where an apostrophe should be, is tidied up as it goes in.',
      'Updates try again by themselves when a download fails or stalls, and can wait until you close the browser.',
      'Whole-computer VPN (TUN) on Windows sets up the network adapter properly, says what went wrong if it can\'t start, and checks that other apps really go through it.',
      'Slides can come with speaker notes your AI writes, and quizzes print as a worksheet with the answers at the back.',
      'Quiz questions come back on a schedule: ones you miss sooner, ones you know later.',
      'While editing a report, add one of your highlights as a quote.',
      'Save a report\'s layout as your own template, under Make a report.',
      'Make a report from a YouTube video; its times jump to that moment.',
      'Ask a question about the open report and get the answer beside it.',
      'Go back to the previous version from Settings if an update misbehaves.',
      'Study sessions: four rounds of 25 minutes of focus with 5-minute breaks, from the command palette.'
    ]
  }
]


/** The public list of releases, which needs no token. */
export const RELEASES_API_URL = 'https://api.github.com/repos/sc-simpledev/scTerra/releases?per_page=20'
export const releaseDownloadBase = (version: string) => `https://github.com/sc-simpledev/scTerra/releases/download/v${version}`

const parts = (version: string) => version.split('.').map((part) => Number.parseInt(part, 10) || 0)
export function compareVersions(a: string, b: string): number {
  const [x, y] = [parts(a), parts(b)]
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0)
  return 0
}

/** The newest published release older than this one, to go back to if this one misbehaves. */
export function previousRelease(releases: unknown, current: string): string | null {
  if (!Array.isArray(releases)) return null
  const versions = releases.flatMap((release) => {
    const { tag_name: tag, draft, prerelease } = (release ?? {}) as Record<string, unknown>
    return typeof tag === 'string' && /^v\d+\.\d+\.\d+$/.test(tag) && draft !== true && prerelease !== true ? [tag.slice(1)] : []
  })
  return versions.filter((version) => compareVersions(version, current) < 0).sort(compareVersions).at(-1) ?? null
}
