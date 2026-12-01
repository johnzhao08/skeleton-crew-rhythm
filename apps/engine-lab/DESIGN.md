---
name: Skeleton Crew tools (cue editor and engine lab)
description: A club-night flyer for working with the music — one purple band, hairline panes, day-glo for "now".
colors:
  sheet: "#110f15"
  well: "#0a090d"
  raise: "#1e1a26"
  hairline: "#2d2838"
  ink: "#eeeaf4"
  ink-muted: "#a8a0b8"
  band-purple: "#6a2ee6"
  accent-purple: "#a06bff"
  now-dayglo: "#d7ff3c"
  on-now: "#121014"
  wave: "#5f5870"
  onset-low: "#ff6b5a"
  onset-mid: "#ffc23d"
  onset-high: "#3ad6e0"
  verdict-ok: "#5fe39a"
  verdict-early: "#6aa8ff"
  verdict-late: "#ffb347"
  verdict-miss: "#ff5a6e"
typography:
  app-title:
    fontFamily: "Big Shoulders Display, system-ui, sans-serif"
    fontSize: "34px"
    fontWeight: 800
    lineHeight: 1
    letterSpacing: "0.01em"
  section-head:
    fontFamily: "Big Shoulders Display, system-ui, sans-serif"
    fontSize: "20px"
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: "0.03em"
  time-readout:
    fontFamily: "Big Shoulders Display, system-ui, sans-serif"
    fontSize: "34px"
    fontWeight: 800
    lineHeight: 1
  body:
    fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.5
  data:
    fontFamily: "Red Hat Mono, ui-monospace, Menlo, monospace"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.5
  table-head:
    fontFamily: "system-ui, sans-serif"
    fontSize: "11px"
    fontWeight: 700
    letterSpacing: "0.06em"
rounded:
  control: "3px"
spacing:
  row-gap: "8px"
  pane-x: "24px"
  pane-y: "18px"
components:
  button:
    backgroundColor: "{colors.raise}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "8px 12px"
  button-primary:
    backgroundColor: "{colors.now-dayglo}"
    textColor: "{colors.on-now}"
    rounded: "{rounded.control}"
    padding: "8px 12px"
  input:
    backgroundColor: "{colors.well}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "6px 8px"
  header-band:
    backgroundColor: "{colors.band-purple}"
    textColor: "#ffffff"
    padding: "14px 24px 12px"
---

# Design System: Skeleton Crew tools

## Overview

The cue editor and the engine lab are working screens for creators and developers. They borrow four things from a club-night flyer: a committed purple band, condensed billing type, a dense layout, and one signature move. The signature move is the playhead time, set big in day-glo like the date line on a flyer. Layout, navigation and controls stay standard web controls. The engine lab follows this file too; its stylesheet shares the same base block.

## Colors

### Primary
- **Band purple** `#6a2ee6` fills the header band. This is the Kiro-aligned brand colour.
- **Accent purple** `#a06bff` is for hover borders, range and checkbox accents, and fade spans on the waveform.

### Secondary
- **Day-glo** `#d7ff3c` means "now": the playhead line, the `#time` readout, the focus ring, and the one primary action per screen.

### Neutral
- The sheet `#110f15` is the ground. The well `#0a090d` sits behind canvases and inputs, and raise `#1e1a26` is for buttons and keycaps.
- Hairline `#2d2838` divides panes.
- Ink `#eeeaf4` is for text, and muted `#a8a0b8` for help text and labels.

### Data
- Onsets by band: low coral `#ff6b5a`, mid amber `#ffc23d`, high cyan `#3ad6e0`. Beats are drawn in ink.
- Verdicts: on-time green, early blue, late orange, miss red.

### Named Rules
- **One job for day-glo.** Day-glo marks only what is happening now and the single primary action. Never use it for decoration, a heading or a second button.
- **Canvases read tokens.** `waveform.ts` reads `--wave`, `--beat`, `--low`, `--mid`, `--high`, `--now` and the verdict tokens from CSS, so a token change recolours the canvas.

## Typography

### Hierarchy
- **App title:** Big Shoulders Display 800, 34px, uppercase, on the band.
- **Section heads (h2):** Big Shoulders 700, 20px, uppercase. **Sub-heads (h3):** Big Shoulders 700, 15px, uppercase, muted.
- **Body:** system UI 14px. Help text is 13px, capped at 75ch.
- **Data:** Red Hat Mono for times, IDs, tables and stats, with tabular numerals.
- **Table heads:** 11px bold uppercase, tracked 0.06em.

### Named Rules
- **Rank by weight and case.** Labels and table heads rank by weight and case. Only the time readout and the band title grow in size.

## Layout

- The page is one full-width sheet: the band, then panes in a grid with a 440px minimum column.
- Panes have no radius and no fill. Each pane has a bottom hairline, and side-by-side panes share a left hairline.
- Pane padding is 18px top, 20px bottom and 24px on the sides. Rows use an 8px gap.
- Below 560px the grid becomes one column and tables scroll sideways.

## Elevation & Depth

The design uses none. Depth comes from the well, sheet and raise surfaces and from hairlines, never from shadows.

## Shapes

Controls use a 3px radius. Panes and canvases are square.

## Components

### Buttons
- **Default:** raise fill, 1px hairline border, 600 weight at 13px. Hover turns the border accent purple.
- **Disabled:** transparent, muted, 0.55 opacity.
- **Primary:** day-glo with dark text, one per screen ("Load demo track").
- **Icons:** drawn inline SVG in `currentColor`. The rewind button is one example.

### Inputs / Fields
- Number, text and select fields use well fill, hairline border and Red Hat Mono at 13px.
- Range inputs and checkboxes take the purple accent colour.

### Navigation
- The header band holds the app name, a one-line description and, in the lab, a diagnostics line.

### Time readout (signature)
- `#time` is Big Shoulders 800 at 34px in day-glo, with tabular numerals, next to the transport buttons.

## Do's and Don'ts

### Do:
- Divide new panes with hairlines on the shared sheet.
- Put new numeric data in Red Hat Mono with tabular numerals.

### Don't:
- Bring back rounded floating cards, or nest panes.
- Use day-glo for anything that is not "now" or the primary action.
- Use Unicode glyphs as icons.
