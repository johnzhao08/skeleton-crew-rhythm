---
name: Night Lanes
description: A seven-lane key game on a night highway, where light answers every press.
colors:
  ground: "#07061a"
  sky: "#120f33"
  lane: "#100e2c"
  lane-alt: "#141238"
  panel: "#0c0a24"
  divider: "#2b2766"
  pink: "#ff4fa3"
  pink-hover: "#ff6db4"
  cyan: "#4fe3ff"
  gold: "#ffd84f"
  bone: "#f6f4ff"
  mute: "#9b97cc"
  bad: "#8a86c4"
  miss: "#ff5b6e"
  ink: "#2a0018"
typography:
  rank:
    fontFamily: "Saira Condensed, Arial Narrow, sans-serif"
    fontSize: "220px"
    fontWeight: 800
    lineHeight: 0.86
  logo:
    fontFamily: "Saira Condensed, Arial Narrow, sans-serif"
    fontSize: "60px"
    fontWeight: 800
    lineHeight: 0.88
    letterSpacing: "-0.01em"
  score:
    fontFamily: "Saira Condensed, Arial Narrow, sans-serif"
    fontSize: "46px"
    fontWeight: 800
    lineHeight: 1
    letterSpacing: "0.03em"
    fontFeature: "tnum"
  title:
    fontFamily: "Saira Condensed, Arial Narrow, sans-serif"
    fontSize: "40px"
    fontWeight: 800
    lineHeight: 1
  stat:
    fontFamily: "Saira Condensed, Arial Narrow, sans-serif"
    fontSize: "26px"
    fontWeight: 800
    lineHeight: 1.1
    fontFeature: "tnum"
  readout:
    fontFamily: "Saira Condensed, Arial Narrow, sans-serif"
    fontSize: "20px"
    fontWeight: 600
    lineHeight: 1
    fontFeature: "tnum"
  button:
    fontFamily: "Saira Condensed, Arial Narrow, sans-serif"
    fontSize: "15px"
    fontWeight: 600
    lineHeight: 1
    letterSpacing: "0.06em"
  label:
    fontFamily: "Saira Condensed, Arial Narrow, sans-serif"
    fontSize: "13px"
    fontWeight: 600
    lineHeight: 1
    letterSpacing: "0.24em"
  keycap:
    fontFamily: "Saira Condensed, Arial Narrow, sans-serif"
    fontSize: "12px"
    fontWeight: 800
    lineHeight: 1.2
    letterSpacing: "0.04em"
  body:
    fontFamily: "Saira, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.5
  fine:
    fontFamily: "Saira, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.55
rounded:
  chip: "2px"
  key: "5px"
  field: "6px"
  button: "8px"
  play: "10px"
  plate: "12px"
  card: "16px"
spacing:
  xs: "6px"
  sm: "8px"
  md: "10px"
  lg: "14px"
  xl: "18px"
  edge: "24px"
  card: "28px"
  section: "32px"
  scene: "48px"
components:
  button:
    backgroundColor: "{colors.lane-alt}"
    textColor: "{colors.bone}"
    typography: "{typography.button}"
    rounded: "{rounded.button}"
    padding: "10px 14px"
  button-go:
    backgroundColor: "{colors.pink}"
    textColor: "{colors.ink}"
    typography: "{typography.button}"
    rounded: "{rounded.button}"
    padding: "10px 14px"
  button-go-hover:
    backgroundColor: "{colors.pink-hover}"
    textColor: "{colors.ink}"
  button-play:
    backgroundColor: "{colors.pink}"
    textColor: "{colors.ink}"
    rounded: "{rounded.play}"
    padding: "16px 26px 16px 32px"
  button-ghost:
    textColor: "{colors.bone}"
    typography: "{typography.button}"
    rounded: "{rounded.button}"
    padding: "8px 12px"
  keycap:
    textColor: "{colors.bone}"
    typography: "{typography.keycap}"
    rounded: "{rounded.key}"
    padding: "2px 6px"
  field:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.bone}"
    rounded: "{rounded.field}"
    padding: "7px 9px"
  song-card:
    rounded: "{rounded.card}"
    padding: "{spacing.card}"
  hud-plate:
    rounded: "{rounded.plate}"
    padding: "10px 18px 10px 10px"
  settings-panel:
    backgroundColor: "{colors.panel}"
    width: "420px"
    padding: "72px 28px 32px"
---

# Design System: Night Lanes

## Overview

**Creative North Star: "The Night Highway"**

Night Lanes plays the rhythm-game category straight, at the craft bar of Project Sekai, DJMAX Respect V and osu!mania's argon skin. The whole screen is a perspective highway at night. Seven lanes run from a pale moon at the vanishing point down to a pink judge line and a deck of drawn keycaps. Every press answers in light: a key beam climbs the lane, a burst rings out on the floor, the combo punches and the score rolls. Everything on the stage is drawn on one canvas as a function of song time.

The DOM sits over the canvas in a few dark, translucent plates: the song-select card, the in-play score plate, the results scene and the setup panel. These plates stay quiet so the highway carries the colour. Numbers and grades are set in a heavy condensed face, the way arcade HUDs set them, and plain UI text uses the same family's regular width.

Light is additive. Beams, bursts, rails, the moon's halo, the beat rings, held-hold glow and the judge line are composited with `lighter`, so overlapping light brightens rather than covers. Depth comes from that light and from the perspective, never from drop shadows.

**Key Characteristics:**
- A full-bleed canvas highway is the page; DOM plates float over it.
- Four light colours on a near-black indigo night: pink, cyan, gold and bone.
- Additive glow on everything that emits light; flat dark fills on everything that does not.
- Saira Condensed 800 for every headline number and grade; 600 for labels and secondary readouts; Saira for prose.
- A -10° italic skew marks the game's voice: the logo, the judgement word, GO, and the result badges.
- Motion is short and punchy, and every pop is removed under reduced motion.

## Colors

A near-black indigo night lit by three saturated lights and one pale bone white.

### Primary
- **Rail Pink** (pink): the game's own light. Side rails, the judge line, the progress bar, the key beam on six lanes, pressed keycaps, the GREAT grade, the SLOW tag, the A rank, the live rank, the PLAY and Retry buttons, link underlines, text selection and the accent colour of native controls.
- **Pressed Pink** (pink-hover): the pink buttons' hover fill only.

### Secondary
- **Hold Cyan** (cyan): notes and holds. Tap heads on six lanes, hold bodies, rails and end caps, the GOOD grade, the FAST tag, the B rank, the Full combo badge, and every focus ring and hover border.

### Tertiary
- **Perfect Gold** (gold): the centre lane and the best result. The Space lane's tint, beam, note heads and keycap label; the PERFECT grade; the S rank; the All perfect badge; the combo at each multiple of 50.

### Neutral
- **Night Ground** (ground): the page, the deepest sky, the key deck, text fields, and the dark outline under canvas text.
- **Horizon Indigo** (sky): the lighter band of night at the vanishing point.
- **Lane Indigo** (lane) and **Lane Indigo Alt** (lane-alt): alternating lane fills; lane-alt is also the default button and resting keycap fill.
- **Panel Indigo** (panel): the setup panel's solid fill, and the song card at 0.9 alpha.
- **Divider Violet** (divider): lane dividers and every hairline border on plates, buttons, keys and fields.
- **Bone** (bone): primary text, the moon, stars, note cores and the error bar's centre mark.
- **Haze Lavender** (mute): secondary text, labels, artist names and the EARLY/LATE marks.
- **Dull Lavender** (bad): the BAD grade and the error bar's outer band.
- **Miss Red** (miss): the MISS grade and the combo number as it drops away on a break.
- **Ink** (ink): text and keycaps set on pink.

### Named Rules
**The Grade Light Rule.** Each grade owns one light everywhere it appears: PERFECT gold, GREAT pink, GOOD cyan, BAD dull lavender, MISS red. The burst, the judgement word, the error-bar band, the breakdown row and the bar all use the grade's colour.

**The Gold Centre Rule.** Gold marks the centre lane and the best results only. Off-centre notes are cyan and off-centre beams are pink.

**The Written Grade Rule.** Colour never carries a grade alone. The grade is always also written as a word or a letter.

## Typography

**Display Font:** Saira Condensed (with Arial Narrow, sans-serif), self-hosted at weights 800 and 600
**Body Font:** Saira (with system-ui, sans-serif), self-hosted as a 100–900 variable face

**Character:** A tall, square-shouldered condensed face that reads at a glance in motion, paired with its own regular width for the few sentences the game has.

### Hierarchy
- **Rank** (800, 220px, 0.86): the result letter. 140px under 760px. A stopped run prints "Stopped" at 96px uppercase.
- **Logo** (800, 60px, 0.88, -0.01em, uppercase, skewed -10°): the Night Lanes lockup, with "Lanes" in pink. 44px under 760px.
- **Score** (800, 46px, 0.03em, tabular): the in-play score, seven zero-padded digits. The results score uses the same style at 68px.
- **Title** (800, 40px, 1): the song title on the card; 44px on results, 28px on the HUD plate.
- **Stat** (800, 26px, 1.1): the card's BPM, notes, holds and length; 30px on the results line; 22px for breakdown counts.
- **Readout** (600, 20px, 1): accuracy beside the score, the clock, and slider values.
- **Button** (600, 15px, 0.06em, uppercase): all buttons. PLAY is 30px with 0.08em tracking.
- **Label** (600, 12–13px, 0.2–0.24em, uppercase, mute): the word over a number (Score, BPM, Accuracy).
- **Keycap** (800, 12px, 0.04em, uppercase): inline keys; 18px on the card's key row.
- **Body** (400, 15px, 1.5): base text.
- **Fine** (400, 13px, 1.55, mute): setup instructions, the status line and the credit.

Canvas text uses the same faces sized from the stage's short side (u). The judgement word is 800 at 0.068u, skewed -10°. The combo is 800 at 0.12u. The countdown is 800 at 0.2u. Every canvas word is stroked with a dark outline (ground at 0.85) under its fill so it reads over notes and beams.

### Named Rules
**The Heavy Number Rule.** Any number or grade the player reads mid-song or on results is Saira Condensed 800. Secondary readouts and labels drop to 600. Saira regular is for sentences only.

**The Tabular Rule.** Numbers are tabular (`font-variant-numeric: tabular-nums` on the root), so rolling digits never shift.

**The Skew Rule.** The -10° skew is the game's shout: the logo, the judgement word, GO, and the result badges. Nothing else leans.

## Layout

The canvas fills the viewport (fixed, 100vw × 100vh) and the page never scrolls. The highway's far end sits at 18% of the height, the judge line sits 0.21u above the bottom, and the near width is min(94% of width, 0.95u). Notes travel on a squared depth curve, so they accelerate toward the line.

DOM plates are fixed to the corners and edges at a 24px inset (12px under 760px). The score plate sits top left, the score top right, the clock top centre, and Stop and Setup top right. The song card sits left of centre at max(24px, 6vw), vertically centred: a 240px jacket and an info column, 32px apart, at most 780px wide. Results is a three-column scene (song, rank, stats, at 0.9 : 1 : 1.3) with 48px gaps. The setup panel is a 420px right-hand drawer.

The spacing rhythm runs 6, 8, 10, 14, 18, 24, 28, 32 and 48px. There is one breakpoint at 760px: the card stacks to one column under a 112px jacket and scrolls inside itself, results stack to one column with the song on a single row, and the HUD shrinks.

## Elevation & Depth

The system has no drop shadows. Depth on the stage comes from the perspective, a fade into the night over the far 38% of the highway, and additive light. The DOM is separated from the stage by translucent dark fills (the song card at panel 0.9, the HUD plate at lane 0.78, the results scene at ground 0.86, ghost buttons at ground 0.55) and a one-pixel divider hairline. Keycaps get a small top-lit gradient (#1d1a4a to lane-alt), and drawn receptors get a 2px lit top edge. Both read as key faces.

### Named Rules
**The Additive Light Rule.** Anything that emits light on the stage is drawn with additive compositing: rails, judge-line glow, key beams, beat rings, the moon, held-hold glow and hit bursts. Anything that does not emit light is a flat fill.

**The No-Shadow Rule.** DOM plates float on translucency and a hairline, never on a box-shadow.

## Shapes

Corners are gently rounded and grow with the element: 2px grade chips, 5px keycaps, 6px fields, badges and HUD jackets, 8px buttons, 10px for PLAY and large jackets, 12px for the HUD plate, and 16px for the song card. On the stage, note heads are rounded bars (radius up to 6px) with a coloured rim and a bone core; holds are straight-sided cyan bodies with a rounded end cap; receptors are rounded keycaps (radius up to 8px). Hit bursts are a flat ellipse on the floor, a vertical flare and four square sparks. Borders are 1px divider hairlines; the badges use a 1.5px border in their own colour.

## Components

### Buttons
- **Shape:** gently rounded (8px).
- **Default:** lane-alt fill, bone text, 1px divider border, Saira Condensed 600 uppercase, 10px × 14px.
- **Go (PLAY, Retry):** pink fill and border, ink text, weight 800. The PLAY button is 30px type with 10px corners. A keycap inside a go button turns ink on a faint ink tint.
- **Ghost (Stop, Setup):** ground at 0.55 with a mute border at 0.4, 8px × 12px, 14px type.
- **Hover / Focus / Active:** hover turns the border cyan (go buttons lighten to pink-hover); focus is a 2px cyan outline offset 3px; press drops 1px. Colour transitions take 120ms and the press takes 80ms. Disabled is 0.4 opacity.

### Keycaps
- **Style:** a small top-lit key (gradient #1d1a4a to lane-alt), 1px divider border, 5px corners, Saira Condensed 800 uppercase. They label every key the game uses, inline in buttons and prose.
- **Key row:** on the song card, the S D F Space J K L row runs at 40px tall with 7px corners. The Space key is 112px wide with a gold label.

### Song-select card
The first view: a panel-indigo card at 0.9 alpha with a divider hairline and 16px corners. It holds the jacket art, the skewed logo, the title and artist, a stat row (BPM, notes, holds, length), the key row and the PLAY button with an Enter hint.

### HUD
The score plate holds a 64px jacket, the title, the artist and a meta line, on lane at 0.78 with 12px corners. The score sits top right: a tracked Score label, the seven-digit score, and the accuracy with the projected rank in pink. A 4px pink progress bar runs across the very top. The clock sits top centre.

### Judge-line feedback (signature)
All drawn on the canvas from song time:
- **Key beam:** a lane-wide column, pink (gold on the centre lane), from 0.55 alpha at the line to 0 at 42% depth. It stays lit while the key is held and fades over 0.18s after release.
- **Hit burst:** lasts 0.32s in the grade's colour. It shows a floor ring, a flare and four sparks, 15% larger on a PERFECT. A miss makes no burst.
- **Judgement word:** pops from 1.4× to 1× in 0.1s, holds, then fades between 0.35s and 0.6s. FAST (cyan) or SLOW (pink) appears under it when the hit falls outside the PERFECT window.
- **Combo:** shown from 2, punching 1.25× on each hit. It turns gold for 0.4s at every multiple of 50. On a break the old number drops and fades in miss red over 0.35s.
- **Hit-error bar:** nested window bands (bad, cyan, pink, gold, widest first) with a bone centre mark, EARLY and LATE labels, and the last 24 hits as ticks that fade over 4s.
- **Countdown:** 3, 2, 1 on the beats before the first note, then a skewed pink GO, each behind a thin ring that opens out.
- **Moon:** grows 3.5% and brightens on each beat, decaying as e^(-7t).

### Results scene
The rank stamps in from 2.4× to 1× over 450ms on a back-ease (cubic-bezier(0.34, 1.56, 0.64, 1)), and the rank column shakes for 260ms just after it lands. The rank's colour follows its letter: S gold, A pink, B cyan, C bone, D mute. The breakdown lists each grade with a 10px chip, its name, its count and a 6px bar. The bars grow over 700ms on the ease-out curve (cubic-bezier(0.16, 1, 0.3, 1)), each row starting 60ms after the one above. The Full combo (cyan) and All perfect (gold) badges are skewed, bordered in their colour on a 12% tint, and stamp in from 1.3× over 380ms after a 560ms delay.

### Setup panel and fields
The setup panel is a right-hand drawer in solid panel indigo with a divider left edge. Headings are Saira Condensed 800 19px uppercase at 0.14em; instructions are fine text. Sliders sit on a three-column grid (label, track, value), with the value in 600 condensed bone. Text fields are ground-filled with a divider border, 6px corners and a cyan border on focus.

## Do's and Don'ts

### Do:
- **Do** draw everything on the stage as a function of song time, including every pop, fade and pulse.
- **Do** composite stage light additively (`lighter`) and keep non-emitting surfaces flat.
- **Do** give each grade its one colour everywhere: PERFECT gold, GREAT pink, GOOD cyan, BAD dull lavender, MISS red.
- **Do** write every grade as a word or letter beside its colour.
- **Do** set numbers and grades in Saira Condensed 800 with tabular figures, and stroke canvas text with a dark ground outline.
- **Do** use the -10° skew only for the logo, the judgement word, GO and badges.
- **Do** reserve the back-ease stamp (cubic-bezier(0.34, 1.56, 0.64, 1)) for the rank and badges; use cubic-bezier(0.16, 1, 0.3, 1) for other eased reveals.
- **Do** drop every scale pop, the moon pulse, the countdown ring, the combo-break drop, the stamp, the shake, the badge entrance, the bar growth and the score roll under `prefers-reduced-motion`.
- **Do** put pink fills under ink text (#2a0018), never under bone.

### Don't:
- **Don't** add box-shadows to DOM plates; separate them with translucent fills and a divider hairline.
- **Don't** use gold for anything but the centre lane, PERFECT, S, All perfect and combo milestones.
- **Don't** let a grade be shown by colour alone.
- **Don't** use Saira regular for numbers or grades.
