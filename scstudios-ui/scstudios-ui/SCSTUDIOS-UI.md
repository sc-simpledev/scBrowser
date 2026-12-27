# scStudios UI

The shared interface for everything scStudios makes. Follow this file in every product.

| Product | What it is |
|---|---|
| **scTerra** | The browser. A product of its own, not part of scSuite. scTerminal is a feature inside it. |
| **scSuite** | The web apps: scFlow and scLearn. |
| **scSpace** | The website that brings them together, at scspace.app. |

Files in this folder: `scstudios.css` (values and components), `icons.svg`, `logos.svg`, the `logos` folder, `FamiljenGrotesk.woff2` and its licence `FamiljenGrotesk-OFL.txt`. Ship them with the product; load nothing from another company's server. Keep the licence file with the font. `example-focus-timer.html` and `example-today.html` show the exact markup; open them in a browser, but don't ship them.

## Rules

1. **One square corner.** The top-left corner of every panel, button, text box, checkbox and row is square, and the other three are round. Use `--sc-radius-control`, `--sc-radius-panel` and `--sc-radius-small`, never a number. Switches, progress bars and the ring are the only exceptions.
2. **Show what can be pressed.** Buttons are filled, text boxes are outlined, and links in a heading or sentence are teal and underlined. Nothing else may look like these.
3. **One panel per job.** Focus timer has one job, so it has one panel. Today has a list and its details, so it has two. Supporting content stays on the white page.
4. **Show each fact once.** If the goal is inside the ring, it isn't in a subtitle or a card as well.
5. **Teal means "on" or "do this".** Use it for the main button, the chosen option, links and progress. Never for decoration.
6. **White page, pale sidebar.** No gradients, glows, shadows or borders around sections. The scTerra new tab page keeps its aurora.

## Layout

- Put `class="sc-app"` on the page root.
- In Settings, each group of settings is a panel. Elsewhere, never more than two panels on a screen.
- Sidebar 220px on `--sc-sidebar`: logo and product name, then grouped items.
- Sidebar bottom: an scSuite app links to the other scSuite apps under the label "scSuite". scTerra shows its own tools: scTerminal, Task Manager and Flags. Neither links to the other.
- Page margin 32px, 24px between sections, 16px between panels.
- At narrow widths the sidebar goes above the content and panels stack.
- Page title is 38px, body is 16px, and nothing is smaller than 14px.

## Components

| Use | Class | State |
|---|---|---|
| Button | `sc-btn`, plus `sc-btn--primary` (one per page), `sc-btn--lg`, `sc-btn--text`, `sc-btn--danger` | `disabled` |
| Small row button | `sc-icon-btn`, `sc-icon-btn--primary` while running | needs `aria-label` |
| Pick one of 2 to 4 | `sc-seg` | `aria-pressed` |
| On or off | `sc-switch` with `role="switch"` | `aria-checked` |
| Task done | `sc-check` with `role="checkbox"` | `aria-checked` |
| Text box | `sc-label` and `sc-input`, `sc-error` below | `aria-invalid` |
| Sidebar | `sc-sidebar`, `sc-nav-label`, `sc-nav-item` | `aria-current="page"` |
| Panel | `sc-panel`, `sc-panel--list` around rows | |
| List row | `sc-row` with `sc-row__text`, `sc-row__title`, `sc-row__meta`, `sc-row__time` | `is-selected`, `is-done` |
| Week | `sc-days` | `aria-current="date"` |
| Progress ring | `sc-ring` with `sc-ring__track`, `sc-ring__value`, `sc-ring__text` | `stroke-dasharray="57 100"` is 57% |
| Small count, such as 1 of 3 | `sc-steps` with one `<span>` per step, beside the words | `is-done` |
| Link in a heading or sentence | `sc-link` | |
| Icon | `sc-icon`, as `<svg class="sc-icon"><use href="icons.svg#timer"/></svg>` | |

Icons: settings, history, bookmarks, downloads, reading, assistant, briefs, timer, stats, blocker, passwords, home, tasks, events, notes, streaks, timetable, calendar, progression, rewards, terminal, processes, flags, pause, play, plus, tick.

## Logos

scSpace, scFlow and scLearn each have their first letter, finished by one light tile. scTerra is a desktop browser, not a web app, so it has no letter: its mark is the square-corner shape as a planet, with land in the tile colour.

In the sidebar, the colours follow light and dark mode by themselves:

```html
<div class="sc-sidebar__app"><svg class="sc-logo" aria-hidden="true"><use href="logos.svg#scflow"/></svg>scFlow</div>
```

Each product has its own folder, such as `logos/scflow/`:

| File | Use |
|---|---|
| `logo.svg`, `logo-on-dark.svg` | Mark and name together |
| `mark.svg`, `mark-on-dark.svg` | The mark alone, at 24px or larger |
| `mark-one-colour.svg` | Print or stamps with one colour |
| `icon.svg` | App tile with the square corner |
| `favicon.svg`, `favicon.ico` | Browser tab, and anything under 24px |
| `apple-touch-icon.png`, `icon-192.png`, `icon-512.png` | Phone home screens |

Copy the last two rows to the site root, then add this to the page head:

```html
<link rel="icon" href="/favicon.ico" sizes="32x32">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
```

If the site has a web manifest, list `icon-192.png` and `icon-512.png` in it. They work as both `any` and `maskable`.

scTerra's website (terra.scspace.app) uses `logos/scterra/` like the others. The desktop app uses `logos/scterra/desktop/`:

| File | Use |
|---|---|
| `scterra.icns` | macOS app icon, 32 to 1024px, drawn on Apple's grid with space around the tile |
| `scterra.ico` | Windows app icon, 16 to 256px |
| `linux/scterra-16.png` to `linux/scterra-512.png` | Linux icon theme, one file per size |
| `scterra-1024.png` | Source for any build tool that makes its own icon files |

Keep clear space around a logo at least a quarter of its width. Never recolour, rotate or outline it, or put it on a photo or a mid-tone colour.

## Words

Sentence case. Buttons say what happens. Empty pages are one sentence and one button. No subtitle that repeats the title.

## Don't

- Write a colour, size or corner value in an app. Use the `--sc-` values.
- Round all four corners, or use a full pill.
- Add borders, shadows, gradients or glows. The scTerra new tab aurora is the one exception.
- Use `--sc-track` or `--sc-accent-soft` for text.
- Show empty charts or rows of zeros.

## Not designed yet

Menus, dialogs, notifications, tables, charts, loading, the scTerra toolbar and tabs, and the scTerminal text area. Ask before inventing one.

Dark mode is a draft: set `data-theme="dark"` on the root element.
