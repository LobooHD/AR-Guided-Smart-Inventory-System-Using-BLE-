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
| `--gp-color-border-strong` | `#34363B` | Button and meter outlines, toggle box |
| `--gp-color-accent` | `#D6F36A` | The lime: primary button fill, input focus, AR cue text, signal meter |
| `--gp-color-accent-ink` | `#141608` | Text on lime |
| `--gp-color-text` | `#F4F4F5` | Body text |
| `--gp-color-text-muted` | `#A3A5AA` | Secondary text, labels, section titles |
| `--gp-color-success` | `#74DC95` | Available, Good, Idle, Reached |
| `--gp-color-warning` | `#F4B852` | In use, Active |
| `--gp-color-danger` | `#FF7A72` | Damaged, Maintenance, errors |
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
| `--gp-radius-sm` / `--gp-radius` | 20 / 32 | `--radius-sm` 10 / `--radius` 14 | Buttons, inputs, tiles / cards, AR cue |
| `--gp-space-xs/sm/md/lg` | 6 / 12 / 24 / 36 | 4 / 8 / 16 / 24 | Padding and gaps |
| `--gp-font-xs/sm/md/lg` | 24 / 28 / 34 / 52 | (no tokens; sizes set per rule) | Section title / secondary / body / screen title |
| `--gp-touch-min` | 96px (≈48dp) | 44px | Smallest tappable height |

Phone sizes are about 2.5x the web ones because they are screen pixels on a 1080-wide phone.

## Components

| Component | Class | Variants / states |
|---|---|---|
| Button | `.gp-button` | `--primary` (lime fill, dark text), `--inline`, `--large`; hover/focus lift to raised, active shrinks to 0.97, disabled fades |
| Card | `.gp-card` | Card fill with a 2px border; a list row inside a card is raised |
| Metric tile | `.gp-metric` | Four in a row on Home; `--active` / `--idle` / `--maintenance` colour the number |
| Text field | `.gp-input` | Label above the box, full width; surface fill, border idle, lime border when focused. Password: `.gp-field-row` puts "Show" beside the box |
| Toggle | `.gp-toggle` | One 48 dp row: words on the left, a 20 dp box on the right with a light grey edge; lime with a dark tick when checked |
| Badge | `.gp-badge` | Coloured text, no pill: `--available`, `--issued`, `--good`, `--damaged`. Always text plus colour |
| Status dot | `.gp-row-dot` | `--available`, `--issued`, `--damaged`; next to each list row |
| State line | `.gp-state` | One-line note with a dot: `--ok`, `--warn`, `--off` (Bluetooth, location, beacons heard) |
| Filter chip | `.gp-chip` | `--selected` fills white with dark bold text |
| Text button | `.gp-text-button`, `.gp-back` | No box, left aligned, full touch height ("Chats"). `.gp-back` adds a drawn chevron (`BackChevron`) |
| Round button | `.gp-icon-button` | One sign in a raised circle, touch-sized ("+" for a new chat; tooltip names it) |
| Suggestion | `.gp-suggestion` | One-line outlined pill, fixed height, radius half of it (`--gp-radius-touch`) |
| Bottom bar | `.gp-dock`, `.gp-button-pair` | Buttons at the foot of a page on the surface colour with a thin top line; `BottomDock` keeps the page's end clear of it. A pair sits side by side; one alone takes the row |
| Tab bar | `.gp-tabbar` / `.gp-tab` | `--active` fills white with dark bold text |
| AR cue | `.gp-cue` | Lime text on a translucent dark panel; `--long` for sentences; `--reached` turns green |
| Signal meter | `.gp-meter-track` / `.gp-meter-fill` | Lime bar that fills as the beacon gets closer |
| Finder | `.gp-signal`, `.gp-finder-*` | Big distance and proximity text when tracking by beacon alone |

## Rules

- Pills: UI Toolkit rounds each corner to at most half the width and half the height on its own,
  so a radius bigger than half the height draws an oval. Give a pill a fixed height and a radius
  of half of it (`--gp-radius-touch` for touch-high ones); `--gp-radius-pill` is for circles only.
- Small fixed-size things in a row (dots, round buttons, badges) get `flex-shrink: 0`, or long
  text next to them squeezes them.
- Never rely on colour alone. Every status has a word ("In use", "Damaged").
- One primary (filled) button per screen at most.
- Error messages say what happened and what to do next, in plain words, and never reveal
  whether an email address exists. Never show the database's own error text.
- Anything that changes custody asks first (dashboard "Take back"), and every condition change
  needs a short note, so the phone never shows "Damaged" without saying why.
- Every list has a loading state, an empty state and an error state.
- Keyboard: every action is a real button; Escape closes an open form; focus returns to where the
  person was.
- The AR overlay keeps the middle of the screen clear so the user can see where they walk.

## Web dashboard

`dashboard/src/styles/theme.css`. Same palette as the phone, with unprefixed names: near-black
background (`--bg #09090A`), panels and cards a step lighter (`--panel`, `--card`), 1px borders,
rounded corners (10 to 24 px), and a narrow sidebar of round icon buttons where the open page turns
white with a dark icon. Lime (`--accent #D6F36A`) marks the main action and the logo only.

Status colours mean the same as on the phone: green available / working / repaired, amber in use
and session timers, red damaged and destructive actions, grey unknown (beacon status). Employees,
technicians and admins are blue, violet and amber on the users board.

Motion follows `emil-design-eng`: one strong ease-out curve (`--ease-out`), 120 to 220 ms, only
opacity and transform, buttons press to `scale(0.97)`, hover effects only on real pointers, and
under `prefers-reduced-motion` the movement goes and only fades stay. The sidebar and top bar never
animate on page changes; only the page content fades in.
