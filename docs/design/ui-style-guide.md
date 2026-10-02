# UI style guide

Black background, cyan outlines. Built to be read outdoors, in gloves, at a glance.

The tokens below are defined twice with the same names: `Theme.uss` for Unity and
`dashboard/src/styles/theme.css` for the web. Change both together.

## Colour tokens

| Token | Value | Use |
|---|---|---|
| `--gp-color-bg` | `#000000` | Every screen background |
| `--gp-color-surface` | `#0A0F12` | Cards, pressed buttons |
| `--gp-color-accent` | `#00E5FF` | Outlines, titles, primary buttons (the cyan) |
| `--gp-color-accent-dim` | `#00838F` | Idle input borders, disabled outlines, dividers |
| `--gp-color-text` | `#E6FBFF` | Body text |
| `--gp-color-text-muted` | `#8FB3BA` | Secondary text, labels |
| `--gp-color-success` | `#00E676` | Available, Good, Reached |
| `--gp-color-warning` | `#FFD740` | In use |
| `--gp-color-danger` | `#FF5252` | Damaged, errors, destructive actions |
| `--gp-color-selected` | `#06222A` | Background of the selected row (plus a cyan bar on its left edge) |
| `--gp-color-divider` | `#12323A` | Lines between notes and history entries |

Contrast on black (WCAG 2.1): cyan 13.7:1, body text 19.6:1, muted text 9.3:1, danger 6.6:1,
success 12.6:1, warning 15.0:1, dim cyan 4.6:1. All pass AA for normal text. *(Computed from the hex values
with the WCAG relative-luminance formula.)*

## Size and shape tokens

| Token | Unity (px at 1080 wide) | Web | Use |
|---|---|---|---|
| `--gp-border-width` | 2px | 2px | Every outline |
| `--gp-radius` | 10px | 10px | Cards, buttons, inputs, badges |
| `--gp-space-xs/sm/md/lg` | 4 / 8 / 16 / 24 | same | Padding and gaps |
| `--gp-touch-min` | 96px (≈48dp) | 44px | Smallest tappable height |

## Components

| Component | Class | Variants / states |
|---|---|---|
| Button | `.gp-button` | `--primary` (cyan fill), `--danger`; hover, focus, active (inverts), disabled (dim) |
| Card | `.gp-card` | Cyan 2px outline on surface |
| Text field | `.gp-input` | Dim border idle, cyan when focused |
| Badge | `.gp-badge` | `--available`, `--issued`, `--good`, `--damaged`. Always text plus colour |
| Filter chip | `.gp-chip` | `--selected` fills cyan |
| Tab bar | `.gp-tabbar` / `.gp-tab` | `--active` |
| AR cue | `.gp-cue` | `--reached` turns green |

## Rules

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
