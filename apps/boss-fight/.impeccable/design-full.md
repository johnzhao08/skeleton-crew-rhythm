---
name: The Drum Lich
description: A rhythm boss fight in flat shapes. Purple is danger, orange is you, the beat moves everything.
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
  banner:
    fontFamily: "Unbounded, system-ui, sans-serif"
    fontSize: "clamp(44px, 4.6vw, 80px)"
    fontWeight: 800
    lineHeight: 0.9
    letterSpacing: "-0.035em"
  grade:
    fontFamily: "Unbounded, system-ui, sans-serif"
    fontSize: "160px"
    fontWeight: 900
    lineHeight: 0.8
    letterSpacing: "-0.04em"
  countdown:
    fontFamily: "Unbounded, system-ui, sans-serif"
    fontSize: "120px"
    fontWeight: 800
    letterSpacing: "-0.03em"
  hud-number:
    fontFamily: "Unbounded, system-ui, sans-serif"
    fontSize: "72px"
    fontWeight: 800
  verdict:
    fontFamily: "Unbounded, system-ui, sans-serif"
    fontSize: "30px"
    fontWeight: 800
  stat:
    fontFamily: "Unbounded, system-ui, sans-serif"
    fontSize: "34px"
    fontWeight: 800
    lineHeight: 1
  hud-label:
    fontFamily: "Unbounded, system-ui, sans-serif"
    fontSize: "11px"
    fontWeight: 700
    letterSpacing: "0.08em"
  label:
    fontFamily: "Unbounded, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 600
    lineHeight: 1
    letterSpacing: "0.01em"
  body:
    fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.5
  numbers:
    fontFamily: "Martian Mono, ui-monospace, monospace"
    fontSize: "12px"
    fontWeight: 500
    fontFeature: "tnum"
rounded:
  key: "3px"
  block: "4px"
  sheet: "8px"
components:
  button-go:
    backgroundColor: "{colors.player-orange}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.block}"
    padding: "20px 22px 20px 28px"
  button-go-hover:
    backgroundColor: "{colors.player-orange-hi}"
  button:
    backgroundColor: "{colors.ink-3}"
    textColor: "{colors.bone}"
    typography: "{typography.label}"
    rounded: "{rounded.block}"
    padding: "10px 14px"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.bone}"
    typography: "{typography.label}"
    rounded: "{rounded.block}"
    padding: "10px 14px"
  keycap:
    backgroundColor: "{colors.ink-3}"
    rounded: "{rounded.block}"
    size: "52px"
  kbd:
    backgroundColor: "{colors.ink-3}"
    textColor: "{colors.bone}"
    rounded: "{rounded.key}"
    padding: "1px 6px"
  input:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.bone}"
    typography: "{typography.numbers}"
    rounded: "{rounded.block}"
    padding: "8px 10px"
  notice:
    backgroundColor: "{colors.ink-3}"
    textColor: "{colors.bone}"
    rounded: "{rounded.block}"
    padding: "10px 16px"
  drawer:
    backgroundColor: "{colors.ink-2}"
    textColor: "{colors.bone}"
    width: "440px"
    padding: "24px 24px 40px"
  stage-sheet:
    backgroundColor: "{colors.ink-2}"
    rounded: "{rounded.sheet}"
    padding: "20px"
---

# Design System: The Drum Lich

## Overview

**Creative North Star: "The song is the boss"**

This is a Just Shapes & Beats style arena on a violet-black ground. Everything on the canvas is flat geometry with no outlines, gradients or glow. The boss is a spiked purple star with one eye. Attacks are purple lanes that fill from the screen edge toward the player on the beat. The player is an orange block, and an on-time parry throws an orange square back at the boss.

Everything drawn during the fight is a function of visual song time (`v.t`): the beat pulse, attacks, shield flash, shake, the damage counter and its chips, the health ghost, the combo, the countdown and the judgement. The HUD is drawn on the same canvas in the same two colours, so it reads as part of the game rather than a page laid over it. The HTML around the canvas (title scene, end scene, Setup drawer) uses the same palette and the same two typefaces.

**Key Characteristics:**
- Flat filled shapes only, on the canvas and in the SVG keycaps and song jacket.
- Two hues: purple for the boss's side, orange for the player's side, with bone and mute as neutrals.
- Motion from song time; numbers punch on events and settle.
- Unbounded for every display word and HUD label, Martian Mono for every number that changes.

## Colors

A violet-black ground carrying exactly two hues, one per side of the fight.

### Primary
- **Danger Purple** (`danger-purple`) is the only colour of threat: the boss and its orbiting squares, attack lanes, the death rings, the song-progress line, the bar under the nameplate, the beat tint over the arena and the notice border.
- **Pale Danger Purple** (`danger-purple-hi`) marks a lane's leading edge, the MISS word, the DEFEATED banner, the hits-taken tally, the arrows on the keycaps, focus rings, drawer sub-heads and hover borders.

### Secondary
- **Player Orange** (`player-orange`) is only the player and the player's power: the block, its shield bar, parry bolts, the player health bar, the low-health number, the combo, `+N` damage chips, the damage counter's hit flash, ON TIME, FIGHT, the go buttons, the VICTORY banner, the grade and the parries tally.
- **Hover Orange** (`player-orange-hi`) is the go button's hover.

### Neutral
- **Violet Ink** (`ink`) is the ground and the input fill. **Ink-2** (`ink-2`) is the drawer and the mobile stage sheet. **Ink-3** (`ink-3`) is buttons, keycaps, `kbd`, table heads and the notice.
- **Hairline** (`hairline`) is every border and table rule.
- **Bone** (`bone`) is text, the damage counter at rest, the health ghost, EARLY and LATE, the countdown digits and the hurt flash on the boss and the block.
- **Mute** (`mute`) is secondary text, the DMG and COMBO labels, tally labels and disabled buttons.

### Named Rules
**The Two Sides Rule.** Purple belongs to the boss and orange to the player. Orange never goes on chrome such as sliders, focus rings or tables, and purple never goes on the player. A neutral flash (bone) is allowed on either side.

## Typography

**Display Font:** Unbounded (with system-ui)
**Body Font:** system UI
**Label/Mono Font:** Martian Mono (with ui-monospace)

**Character:** Unbounded's wide heavy forms carry every word the player reads at speed. Martian Mono carries every number that changes, with tabular figures so nothing jitters.

### Hierarchy
- **Display** (800, fluid up to 88px, 0.92): the title, "The Drum Lich". 40px below 860px.
- **Banner** (800, fluid up to 80px, 0.9, uppercase): VICTORY or DEFEATED. 40px below 860px.
- **Grade** (900, 160px, 0.8): the stamped letter on a win, with its plus or minus as a superscript at 0.42em. 96px below 860px.
- **Countdown** (800, 120 arena units): 3, 2, 1, FIGHT on the canvas.
- **HUD number** (800, 72 arena units): the damage counter beside the boss. The `+N` chips are the same face at 24 units and the combo at 34 units.
- **Verdict** (800, 30 arena units): ON TIME, EARLY, LATE, MISS, with the signed error under it in Martian Mono 500 at 13 units.
- **Stat** (800, 34px): end-scene tally numbers; the damage dealt is 44px.
- **HUD label** (700, 10 to 14 units, tracked 0.08em, uppercase): THE DRUM LICH, DMG, YOU, COMBO, and the tally labels in HTML.
- **Label** (600, 13px): buttons. The go button is 800 at 18px, uppercase, tracked 0.04em.
- **Body** (400, 15px, 1.5): the lede (16px, 36ch), help text and fine print.
- **Numbers** (Martian Mono 500, 10 to 13px, tabular): the song clock, `hp / max`, sliders, inputs, tables and the song plate meta.

Canvas sizes are design sizes multiplied by the arena scale (`min(width, height) / 820`). Small HUD text never drops below three quarters of its design size.

### Named Rules
**The Steady Digits Rule.** A number that changes is drawn with tabular figures: `font-variant-numeric: tabular-nums` in HTML, and every digit in a "0"-wide cell on the canvas.

## Layout

- The canvas fills the viewport. The boss sits at 24% of the height with a radius of 10% of the short side; the player block sits at 60%.
- Attack lanes are 62 units wide and run from each screen edge to just short of the block.
- A song-progress line runs along the very top: a purple track at 0.2 alpha, 3 units thick (at least 2px), filled in solid purple as the song plays.
- The nameplate "THE DRUM LICH" sits top centre with a short purple bar under it and the song clock under that during a fight.
- The boss has no health bar. Its damage counter sits to the right of the orbiting squares, centred on the boss's height, with DMG above it. `+N` chips rise from just outside the boss's lower-right spikes, alternating between two columns.
- The player health bar runs along the bottom, 8 units thick, inset 28 units, with YOU at its left and `hp / max` at its right.
- The combo sits on the diagonal above-left of the player and the judgement on the diagonal below-right, where no lane runs. The countdown sits centred between the boss and the player.
- Fight actions (Stop fight, Setup) sit top right, 64px down, clear of the nameplate.
- The title and end scenes sit at the left on desktop, vertically centred, up to 460px wide. Below 860px they become an opaque sheet near the bottom, the keycaps are replaced by a keyboard note, and the end tally drops to two columns.
- Setup is a right-hand drawer, 440px wide.
- A notice sits centred 84px above the bottom.

## Elevation & Depth

The arena is flat: depth comes from draw order, with the HUD drawn after the lanes so it sits on top. The HTML is flat too, separated by tone (ink, ink-2, ink-3) and hairline borders.

### Shadow Vocabulary
- **Drawer** (`box-shadow: -24px 0 48px rgb(0 0 0 / .45)`): the Setup drawer over the arena. It is the only shadow.

## Shapes

- Blocks, buttons, keycaps, inputs and the notice use a 4px radius; `kbd` uses 3px; the mobile stage sheet uses 8px. The player block's corners are 4 arena units.
- The boss is a 9-point star with a hexagonal ink socket and a bone eye whose pupil looks toward the next attack. Three purple squares orbit it.
- Parry bolts and the player's shatter pieces are squares. The boss's death bursts it into its nine spikes and two filled rings.
- The song jacket and favicon repeat the same star, eye and orange square.

### Named Rules
**The Flat Fill Rule.** Every arena shape is a solid fill. Rings are filled annuli, never strokes.

## Components

### Buttons
- **Shape:** gently squared (4px).
- **Go:** orange with ink text, uppercase Unbounded 800 at 18px, with its Enter key inside as a hint keycap. Hover turns it hover orange; press drops it 2px; focus is a 3px pale purple ring offset 4px. Used for Start fight and Fight again.
- **Default:** ink-3 with a hairline border; hover turns the border pale purple; press drops it 1px.
- **Ghost:** transparent with a hairline border. Used for Setup, Stop fight, Close and Every attack.
- **Disabled:** mute text at 0.5 opacity.

### Hint keycap
- A small Martian Mono 600 label at 10px inside the go button, on a 14% ink tint with a 35% ink border and a 3px radius.

### Arrow keycaps
- 52px squares in an inverted-T, ink-3 with a hairline border, a pale purple SVG triangle in the centre and the WASD letter in mute at the bottom right.

### Inputs / Fields
- Ink fill, hairline border, 4px radius, Martian Mono 500 at 13px. Hover turns the border pale purple. Range sliders take `accent-color` pale purple.

### Damage counter
- Bone at rest and at 0.35 alpha. On each hit it pops to 1.45× and flashes from orange back to bone over 0.25 s, holds full opacity for 0.6 s, then fades over 2.4 s back to 0.35. Each hit also spawns a `+N` chip that rises and fades over 1.4 s.

### Player health bar
- Orange health on an orange track at 0.2 alpha. A bone ghost of the health just lost holds for 0.35 s, then drains to the new health by 0.9 s. At 25% health or less the bar blinks to 0.45 alpha on the second half of each beat and the number turns orange.

### Combo
- `×N` in orange, shown from 2 up, punching to 1.35× on each increment. At 25 and every 50 it flashes bone for 0.2 s.

### Judgement
- The verdict pops to 1.4×, rises 14 units and fades over 0.8 s. ON TIME is orange, EARLY and LATE bone, MISS pale purple. The signed error sits under it in bone.

### Countdown
- 3, 2, 1 in bone on the three beats before the first attack, then FIGHT in orange for 0.7 s. Each pops to 1.6× and fades over the last 30% of its beat.

### Title scene
- The title lockup, a song plate (64px jacket, song, artist, slam count and music credit), the arrow keycaps and the go button.

### End scene
- VICTORY in orange or DEFEATED in pale purple, a one-line outcome, the grade stamped in on a win, damage dealt counting up over 0.9 s, and a tally of parries (orange), glances, hits taken (pale purple) and max combo. The grade scales in from 2.2× on a back ease and then shakes 6px twice.

### Drawer
- Ink-2 with a hairline left border and the drawer shadow. Sections for calibration, authoring, chart loading, a table of every attack and the hitch replay, each under a pale purple Unbounded 700 13px sub-head.

### Screen-reader text
- A visually hidden utility carries text that is read but not drawn, such as the end-scene announcement.

## Do's and Don'ts

### Do:
- **Do** derive any new canvas motion during a fight from visual song time (`v.t`) and events stamped in it, never wall time. The outro (1400 ms) and the end-scene count-up run on the wall clock only because the song has stopped.
- **Do** make HUD numbers punch on their event and settle back, using the shared `punch` and `fadeAfter` curves.
- **Do** honour `prefers-reduced-motion`: CSS animations and transitions off, no shake, the beat pulse at 0.4, punches capped at 1.1×, no judgement lift and no count-up.
- **Do** use the ease-out curve `cubic-bezier(0.16, 1, 0.3, 1)` for cards, the drawer and button state, and keep the back ease `cubic-bezier(0.34, 1.56, 0.64, 1)` for the grade stamp alone.

### Don't:
- **Don't** add outlines, gradients or glow to arena shapes.
- **Don't** add a third hue to the arena.
- **Don't** put orange on the boss's side or on chrome, or purple on the player.
