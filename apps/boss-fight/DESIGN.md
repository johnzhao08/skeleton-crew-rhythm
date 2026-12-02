---
name: The Drum Star
description: A rhythm boss fight in flat shapes. Each boss has one danger colour (purple for the Drum Star, green for the Phantom Maestro), orange is you, the beat moves everything.
colors:
  ink: "#0c0814"
  ink-2: "#150e22"
  ink-3: "#1f1531"
  hairline: "#3a2a58"
  danger-purple: "#8f45ff"
  danger-purple-hi: "#c3a0ff"
  maestro-ink: "#07110b"
  maestro-ink-2: "#0c1a12"
  maestro-ink-3: "#12261a"
  maestro-hairline: "#24442f"
  danger-green: "#3ee07a"
  danger-green-hi: "#b2ffc9"
  maestro-bone: "#eefff3"
  maestro-mute: "#9dbfa9"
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

# Design System: The Drum Star

<!-- impeccable:design-map -->
Name: The Drum Star
Colors: primary: danger-purple #8f45ff; secondary: player-orange #ff8a1f; neutral: ink #0c0814; primary: danger-purple-hi #c3a0ff; secondary: player-orange-hi #ffa954; neutral: ink-2 #150e22 (+4 more in the sidecar)
Fonts: Unbounded (display, banner, grade, countdown, hud-number, verdict, stat, hud-label, label); system-ui (body); Martian Mono (numbers)
Radius: key 3px, block 4px, sheet 8px
North Star: "The song is the boss"
Rules:
- The Two Sides Rule. The boss's danger colour belongs to the boss and orange to the player, on every boss.
- One Palette Per Boss. The Drum Star is purple on violet black; the Phantom Maestro is green on green black. `data-boss` on `<html>` swaps the CSS tokens and `src/bosses.ts` holds each theme for the canvas. Orange never changes.
- The Steady Digits Rule. A number that changes is drawn with tabular figures: `font-variant-numeric: tabular-nums` in HTML, and every digit in a "0"-wide cell on the canvas.
- The Flat Fill Rule. Every arena shape is a solid fill.
Elevation:
- Drawer: -24px 0 48px rgb(0 0 0 / .45)
Don't:
- Don't add outlines, gradients or glow to arena shapes.
- Don't add a third hue to the arena: one danger colour for the boss in view, plus orange.
- Don't put orange on the boss's side or on chrome, or a danger colour on the player.
Do:
- Do derive any new canvas motion during a fight from visual song time (`v.t`) and events stamped in it, never wall time.
- Do make HUD numbers punch on their event and settle back, using the shared `punch` and `fadeAfter` curves.
- Do honour `prefers-reduced-motion`: CSS animations and transitions off, no shake, the beat pulse at 0.4, punches capped at 1.1×, no judgement lift and no count-up.
- Do use the ease-out curve `cubic-bezier(0.16, 1, 0.3, 1)` for cards, the drawer and button state, and keep the back ease `cubic-bezier(0.34, 1.56, 0.64, 1)` for the grade stamp alone.
Full: .impeccable/design-full.md (read a section when you need its detail)
