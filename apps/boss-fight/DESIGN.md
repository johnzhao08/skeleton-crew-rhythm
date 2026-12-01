---
name: The Drum Lich
description: A rhythm boss fight in flat shapes — purple is danger, orange is you, the beat moves everything.
colors:
  ink: "#0c0814"
  ink-2: "#150e22"
  ink-3: "#1f1531"
  hairline: "#3a2a58"
  danger-purple: "#8f45ff"
  danger-purple-hi: "#c3a0ff"
  player-orange: "#ff8a1f"
  player-orange-hi: "#ffa954"
  bone: "#f3ecff"
  mute: "#b1a3cc"
typography:
  display:
    fontFamily: "Unbounded, system-ui, sans-serif"
    fontSize: "clamp(44px, 5.6vw, 88px)"
    fontWeight: 800
    lineHeight: 0.92
    letterSpacing: "-0.03em"
  verdict:
    fontFamily: "Unbounded, system-ui, sans-serif"
    fontSize: "30px"
    fontWeight: 800
  label:
    fontFamily: "Unbounded, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 600
  body:
    fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.5
  numbers:
    fontFamily: "Martian Mono, ui-monospace, monospace"
    fontSize: "12px"
    fontWeight: 500
rounded:
  block: "4px"
  sheet: "8px"
components:
  button-go:
    backgroundColor: "{colors.player-orange}"
    textColor: "{colors.ink}"
    rounded: "{rounded.block}"
    padding: "16px 30px"
  button:
    backgroundColor: "{colors.ink-3}"
    textColor: "{colors.bone}"
    rounded: "{rounded.block}"
    padding: "10px 14px"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.bone}"
    rounded: "{rounded.block}"
    padding: "10px 14px"
  drawer:
    backgroundColor: "{colors.ink-2}"
    textColor: "{colors.bone}"
    width: "440px"
---

# Design System: The Drum Lich

## Overview

This is a Just Shapes & Beats style arena on a violet-black ground. Everything is flat geometry with no outlines, gradients or glow. The boss is a spiked purple star with one eye. Attacks are purple lanes that fill from the screen edge toward the player on the beat. The player is an orange block, and an on-time parry throws an orange square back at the boss. Everything drawn on the canvas is a function of song time: beat pulse, attacks, shield flash, shake and feedback.

## Colors

### Primary
- **Danger purple** `#8f45ff` is the only colour of threat: the boss, attack lanes and the boss health line. The lighter `#c3a0ff` marks a lane's leading edge, the MISS word, focus rings and sub-heads.

### Secondary
- **Player orange** `#ff8a1f` is only the player and the player's power: the block, its shield, parry bolts, the player health line, ON TIME, Start fight, Fight again and the won headline.

### Neutral
- Ink `#0c0814` is the ground. Ink-2 `#150e22` is the drawer, and ink-3 `#1f1531` is buttons and keycaps.
- Hairline `#3a2a58` is for borders.
- Bone `#f3ecff` is for text and the hurt flash, and mute `#b1a3cc` for secondary text.

### Named Rules
- **Two colours, two sides.** Purple is the boss's and orange is yours. Never put orange on chrome such as sliders, focus or tables, and never put purple on the player.

## Typography

### Hierarchy
- **Title and outcome:** Unbounded 800, fluid up to 88px, tracked -0.03em.
- **Verdict:** Unbounded 800, drawn on the canvas, with the signed error under it in Martian Mono.
- **Labels and buttons:** Unbounded 600, 13 to 16px.
- **Body and fine print:** system UI.
- **Numbers on the HUD and in tables:** Martian Mono.

## Layout

- The canvas fills the viewport. The boss sits at 24% height and the player at 60%.
- Attack lanes are 62 units wide and run from each edge to the player.
- Health lines are hairlines at the very top and bottom.
- The title and end cards sit at the left on desktop, clear of the lanes. Below 860px they become an opaque sheet near the bottom, and a keyboard note replaces the keycaps.
- Setup is a right-hand drawer.
- Verdict text sits on the diagonal below and to the right of the player, where no lane runs.

## Elevation & Depth

The arena is flat. Only the drawer casts a soft shadow, `-24px 0 48px rgb(0 0 0 / .45)`, over the arena.

## Shapes

- Blocks and buttons use a 4px radius, and the mobile sheet uses 8px.
- The boss is a 9-point star with a hexagonal socket, and three squares orbit it.

## Components

### Buttons
- **Go:** orange, the player's action.
- **Default:** ink-3.
- **Ghost:** transparent with a hairline.
- **Disabled:** mute at 0.5 opacity.

### Keycaps
- The arrow layout is drawn SVG triangles with the WASD letter in the corner.

### Drawer
- The drawer holds calibration, chart loading, a table of every attack, and the hitch replay.

## Do's and Don'ts

### Do:
- Derive any new canvas motion from song time (`v.t`), never wall time.
- Honour `prefers-reduced-motion`: no shake, a smaller pulse.

### Don't:
- Add outlines, gradients or glow to arena shapes.
- Add a third hue to the arena.
