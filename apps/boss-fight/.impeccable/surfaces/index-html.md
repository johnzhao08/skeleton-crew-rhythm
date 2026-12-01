---
version: 1
slug: "index-html"
primary_target: "index.html"
related_targets: []
---

# Boss fight arena

Scope: apps/boss-fight, the whole page. Mode: Experience (the player is inside the fight; the interface recedes).
Audience: rhythm-game players on a desktop keyboard. Job: read each attack's direction from the music and the screen, parry with the matching arrow key, see honest timing feedback.
Constraints: everything drawn is a function of song time; calibration, results and hitch replay stay reachable; keyboard-first; reduced motion respected.

## Direction contract

THESIS: The song is the boss. Every shape on screen breathes on the beat and every attack is a lane of light that fills toward you on the music. It refuses the category default of a character sprite over a gradient with a settings form beneath.

OWN-WORLD: Just Shapes & Beats grammar. Near-black violet ground, flat shapes, no outlines, no gradients, no glow. Purple is the only danger colour; orange is only the player and the player's power. Unbounded for display words, Martian Mono for numbers.

STORY: The player sees the Drum Lich, learns that a purple lane means "press that arrow", and feels on-time parries throw orange back at the boss. Settings sit in a side drawer.

FIRST VIEWPORT: Full-bleed canvas. The spiked purple boss sits upper centre under a "THE DRUM LICH" nameplate, with its damage counter beside it that pops on every parry and fades back. The orange square sits in the middle with its combo; the player health bar with a damage ghost runs along the bottom. A game title card on the left: lockup, song plate, arrow keycaps, a chunky orange START FIGHT with an Enter hint. A Setup button sits top right. The fight opens on a 3 2 1 FIGHT countdown on the beat and ends on a VICTORY or DEFEATED scene where the grade stamps in.

FORM: seed: none (pinned) — "The boss should have a similar style to just shapes and beats", "use purple instead of pink", "make the player block orange instead of cyan", "make the damage taken pop and then fade slowly", "make the ui for both games look like an actual game".

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
