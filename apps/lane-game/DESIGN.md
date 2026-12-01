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

<!-- impeccable:design-map -->
Name: Night Lanes
Colors: primary: pink #ff4fa3; secondary: cyan #4fe3ff; tertiary: gold #ffd84f; neutral: ground #07061a; primary: pink-hover #ff6db4; neutral: sky #120f33; neutral: lane #100e2c (+8 more in the sidecar)
Fonts: Saira Condensed (rank, logo, score, title, stat, readout, button, label, keycap); Saira (body, fine)
Spacing: xs 6px, sm 8px, md 10px, lg 14px, xl 18px, edge 24px, card 28px, section 32px, scene 48px
Radius: chip 2px, key 5px, field 6px, button 8px, play 10px, plate 12px, card 16px
North Star: "The Night Highway"
Rules:
- The Grade Light Rule. Each grade owns one light everywhere it appears: PERFECT gold, GREAT pink, GOOD cyan, BAD dull lavender, MISS red.
- The Gold Centre Rule. Gold marks the centre lane and the best results only.
- The Written Grade Rule. Colour never carries a grade alone.
- The Heavy Number Rule. Any number or grade the player reads mid-song or on results is Saira Condensed 800.
- The Tabular Rule. Numbers are tabular (`font-variant-numeric: tabular-nums` on the root), so rolling digits never shift.
- The Skew Rule. The -10° skew is the game's shout: the logo, the judgement word, GO, and the result badges.
- The Additive Light Rule. Anything that emits light on the stage is drawn with additive compositing: rails, judge-line glow, key beams, beat rings, the moon, held-hold glow and hit bursts.
- The No-Shadow Rule. DOM plates float on translucency and a hairline, never on a box-shadow.
Don't:
- Don't add box-shadows to DOM plates; separate them with translucent fills and a divider hairline.
- Don't use gold for anything but the centre lane, PERFECT, S, All perfect and combo milestones.
- Don't let a grade be shown by colour alone.
- Don't use Saira regular for numbers or grades.
Do:
- Do draw everything on the stage as a function of song time, including every pop, fade and pulse.
- Do composite stage light additively (`lighter`) and keep non-emitting surfaces flat.
- Do give each grade its one colour everywhere: PERFECT gold, GREAT pink, GOOD cyan, BAD dull lavender, MISS red.
- Do write every grade as a word or letter beside its colour.
- Do set numbers and grades in Saira Condensed 800 with tabular figures, and stroke canvas text with a dark ground outline.
- (+4 more)
Full: .impeccable/design-full.md (read a section when you need its detail)
