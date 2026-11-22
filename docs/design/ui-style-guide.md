# UI style guide

Near-black background, lighter rounded cards, white for the selected tab, lime for the main
action. Built to be read outdoors, in gloves, at a glance. The phone app and the web dashboard
share this palette; only the sizes differ.

The tokens below are the phone app's (`unity/GPMaintenanceAR/Assets/_Project/UI/Theme/Theme.uss`).
The dashboard's equivalents are in [Web dashboard](#web-dashboard) at the end.

## Colour tokens

| Token | Value | Use |
|---|---|---|
| `--gp-color-bg` | `#09090A` | Every screen background |
| `--gp-color-surface` | `#111214` | Tab bar, text inputs, meter track |
| `--gp-color-card` | `#1C1D20` | Cards, list rows, metric tiles, idle buttons |
| `--gp-color-raised` | `#2A2B2F` | Pressed rows and buttons, chips, rows inside a card |
| `--gp-color-border` | `#26282C` | Card, tile and input outlines |
| `--gp-color-border-strong` | `#34363B` | Button and meter outlines |
| `--gp-color-outline` | `#6E7178` | Edges that must be seen to be used: text boxes, the tick box (3.4:1 on a card) |
| `--gp-color-accent` | `#D6F36A` | The lime: primary button fill, input focus, AR cue text, signal meter |
| `--gp-color-accent-ink` | `#141608` | Text on lime |
| `--gp-color-text` | `#F4F4F5` | Body text |
| `--gp-color-text-muted` | `#A3A5AA` | Secondary text, labels, section titles |
| `--gp-color-success` | `#74DC95` | Available, Reached |
| `--gp-color-warning` | `#F4B852` | In use |
| `--gp-color-danger` | `#FF7A72` | Damaged, the outline of an error notice |
| `--gp-color-selected` | `#FFFFFF` | Fill of the open tab and the selected filter chip |
| `--gp-color-selected-ink` | `#0B0B0C` | Text on the selected tab or chip |

Contrast on the background (WCAG 2.1): lime 16.0:1, body text 18.1:1, muted text 8.1:1,
success 11.8:1, warning 11.2:1, danger 7.8:1. On a card (`#1C1D20`): body text 15.3:1, muted 6.8:1,
danger 6.6:1. All pass AA for normal text. *(Computed from the hex values with the WCAG
relative-luminance formula.)*

## Size and shape tokens

| Token | Unity (px at ~1080 wide) | Web | Use |
|---|---|---|---|
| `--gp-border-width` | 2px | 1px | Outlines |
| `--gp-radius-sm` / `--gp-radius` | 20 / 32 | `--radius-sm` 12 / `--radius` 14 | Buttons, inputs, tiles / cards, AR cue |
| `--gp-space-xs/sm/md/lg` | 6 / 12 / 24 / 36 | 4 / 8 / 16 / 24 | Padding and gaps |
| `--gp-font-xs/sm/md/lg` | 28 / 32 / 36 / 52 | `--font-sm` 14 px / `--font-md` 16 px; other sizes set per rule | Section title / secondary / body / screen title |
| `--gp-touch-min` | 96px (≈48dp) | 48px | Smallest tappable height |

Phone sizes are about 2.5x the web ones because they are screen pixels on a 1080-wide phone.
Nothing on the phone is smaller than 28px (about 14sp) and nothing to tap is lower than 96px
(about 48dp), filter chips and tab buttons included: the app is used by older workers too.

## Components

| Component | Class | Variants / states |
|---|---|---|
| Button | `.gp-button` | `--primary` (lime fill, dark text), `--inline`, `--large`; hover/focus lift to raised, active shrinks to 0.97, disabled fades |
| Card | `.gp-card` | Card fill with a 2px border; a list row inside a card is raised |
| Notice | `.gp-notice` | A tinted box for what went wrong and what to do next, placed where the person is looking (above the buttons); `--info` is the plain box for good news ("Note saved.") |
| Metric tile | `.gp-metric` | Four buttons in a row on Home, each opens the tool list on that group; `--active` / `--idle` / `--maintenance` colour the number |
| Text field | `.gp-input` | Name above the box, visible outline, lime outline when focused; `--multiline` for a note |
| Tick box | `.gp-toggle` | A 56px box left of its words, the whole row tappable; fills lime with a dark tick when on |
| Badge | `.gp-badge` | Coloured text, no pill: `--available`, `--issued`, `--damaged`. Always text plus colour; `.gp-badge-row` lines them up under a tool's name |
| Status dot | `.gp-row-dot` | `--available`, `--issued`, `--damaged`; next to each list row |
| State line | `.gp-state` | Short note with a dot: `--ok`, `--warn`, `--off` (Bluetooth, Location, tools nearby). A problem always comes with what to do, and with a button where the app can fix it ("Allow Bluetooth") |
| Filter chip | `.gp-chip` | `--selected` fills white with dark bold text |
| Tab bar | `.gp-tabbar` / `.gp-tab` | `--active` fills white with dark bold text |
| AR cue | `.gp-cue` | Lime text on a translucent dark panel; `--long` for sentences; `--reached` turns green |
| Closeness bar | `.gp-meter-track` / `.gp-meter-fill` | Lime bar that fills as the phone gets closer to the tool |
| Finder | `.gp-signal`, `.gp-finder-*` | "How close you are": a word, a rough distance and the bar |

## Rules

- Never rely on colour alone. Every status has a word ("In use", "Damaged"), and the dots on the
  room map carry a word too ("Tool", "You").
- One set of words on the phone: tools are In use, Available or Damaged; a tool has a "tag", never
  a "beacon"; nothing on screen mentions receivers, signal strength or ids from the database.
- One primary (filled) button per screen at most. Where a tool's page has no main button, a line
  says why (for example that the tool is damaged).
- No dead ends: every empty, failed or refused state has a button that leads on (Try again, Show
  all tools, Allow Bluetooth, Open phone settings).
- Sentence case, no exclamation marks, short everyday words. A button says what it does while it
  works ("Borrowing…") and the page says when it worked.
- Error messages say what happened and what to do next, in plain words, and never reveal
  whether an email address exists. Never show the database's own error text.
- Anything that changes custody asks first (dashboard "Take back"), and every condition change
  needs a short note, so the phone never shows "Damaged" without saying why. On the phone, marking
  a tool damaged or working again, and signing out, ask once more before they happen.
- Every list has a loading state, an empty state and an error state.
- Keyboard: every action is a real button; Escape closes an open form; focus returns to where the
  person was.
- The AR overlay keeps the middle of the screen clear so the user can see where they walk.

## Web dashboard

`dashboard/src/styles/`: `theme.css` (tokens, text, controls, shared blocks), `feedback.css` (loading,
message boxes, "are you sure?"), `shell.css` (navigation, top bar, banners, sign-in) and `pages.css`
(the pages). Same palette as the phone, with unprefixed
names: near-black background (`--bg #09090A`), panels and cards a step lighter (`--panel`, `--card`),
1px borders and rounded corners (12 to 24 px). Lime (`--accent #D6F36A`) marks the main action, the
selected card and the logo only.

Built to be read by anyone, older eyes included:

- Text is 16 px, and nothing is smaller than 14 px (`--font-sm`). The dimmest text (`--text-3 #8E9196`)
  is 5.3:1 on a card. Anything you type in or press has an edge of at least 3:1 (`--field-border`).
- Everything you press is at least 48 px tall (`--touch-min`); links inside a line of text are 44 px.
- The navigation always shows names, never icons alone: a labelled list on a computer, icons over
  names on a tablet, a bar along the bottom on a phone. The open page is white with dark bold text.
- One set of words everywhere: In use, Available, Needs repair; Workers, Technicians, Admins.
- No status depends on colour: every badge is a word, a stale dot on a room plan also has a dashed
  ring and a key, and the selected card has a thicker edge.
- Under 1100 px a chosen tool opens as a full-screen sheet with "Back to list" at the top.
- Wording: sentence case, short everyday words, no exclamation marks. A failure says what happened
  and what to do next. No setup words (database, server, permission, index) reach the page; those
  go to the browser console.

Status colours mean the same as on the phone: green available / working / repaired, amber in use
and borrowing timers, red needs repair and taking a tool back. Workers, technicians and admins are
blue, violet and amber on the People board.

Motion follows `emil-design-eng`: one strong ease-out curve (`--ease-out`), 120 to 200 ms, only
opacity and transform, buttons press to `scale(0.97)`, hover effects only on real pointers, and
under `prefers-reduced-motion` the movement goes and only fades stay. The navigation and top bar
never animate on page changes; only the page content fades in.
