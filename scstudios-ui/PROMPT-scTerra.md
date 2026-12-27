# Task: apply the scStudios UI to scTerra

scTerra is our desktop browser. It is its own product, not part of scSuite (our web apps). scTerminal is a feature inside scTerra.

Read `scstudios-ui/SCSTUDIOS-UI.md` first and open both example pages. They are the source of truth. Do not add features.

If an earlier version of this style is already in the repo (a `scsuite-ui` folder, or one that uses the Onest font and pill shapes), this folder replaces it. The class names are the same, but the font, text sizes and corners have changed: swap the files, remove Onest, then check every restyled page for awkward wrapping.

## Rules

- First list the UI stack, where styles live now, the files each phase touches, and anything below that's already done. Wait for my OK before editing.
- Use a new branch, with one commit per phase. After each phase, show before/after screenshots and wait for my OK.
- Use `scstudios.css`. If the stack can't load it directly, port the values exactly.
- Ship the font and icons inside the app. Load nothing from the internet.
- Do not change the new tab page, browser toolbar, tabs, shortcuts, saved data or browsing behaviour.
- Ask before adding a dependency, or designing anything listed under "Not designed yet".
- Before any change that costs something (a lost feature, extra click, slower load), tell me the cost.

## Phase 0: Assistant code runs

- A run on my Downloads folder stopped at "Ran 2 commands" with no result, progress indicator or stop button. Find the cause and fix it.
- Every run must show one clear state: running (with a stop button), finished (with a list of files created, moved, changed or deleted), or failed (with the reason).
- Report, but do not change, what Auto-edit with Sandbox off can do in a folder that isn't a Git repo.

## Phase 1: shared style and sidebar

- Add `scstudios.css`, the Familjen Grotesk font and the icons, then restyle the sidebar on all `sc://` pages. The sidebar shows the scTerra mark beside the name, as in `example-focus-timer.html`.
- Replace the app icon with the files in `logos/scterra/desktop/` for macOS, Windows and Linux, and the favicon of `sc://` pages with `logos/scterra/favicon.svg`. Show me the icon in the dock or taskbar on each system we build for.
- Keep scTerminal, Task Manager and Flags at the bottom of the sidebar. Do not add links to scSuite apps.
- Remove the corner glows and the small labels above page titles.
- Suggest a clearer name for the "AI" item inside the "AI" section.

## Phase 2: Focus timer

- Match `example-focus-timer.html`, using real data.
- Move the stat cards, bar chart and heatmap to a linked "Focus stats" page. Show "Last 7 days" once, and rename "Days studied" to "Days focused".
- With no sessions yet, Focus stats shows one sentence and one button.

## Phase 3: Settings and Assistant

- Settings: keep every setting and its order. Replace each bordered card with a panel, and use the new controls.
- Assistant: use the new controls. Show model and permissions only in the message box.

## Phase 4: other sc:// pages

- Apply the same components to the remaining pages, one commit each. In scTerminal, restyle only the page around the text area.

## Check every phase

- Test empty and full data, and 1280px and 2560px widths.
- Text contrast is at least 4.5:1 and keyboard focus is visible.
- No colour, size or corner values are written outside `scstudios.css`. Every shape has its square top-left corner.
- Existing tests pass.
