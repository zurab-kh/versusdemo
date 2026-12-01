# WRECKLINE design system — "pit wall at dusk"

## Product
WRECKLINE is a browser multiplayer combat-racing game by the studio Kyneta. Up to 8 armoured cars race two laps of a
street circuit at golden-hour dusk and shoot each other. Every car starts with a machine gun ("Vulcan"); weapon crates
lend a laser (charged beam), scattergun or autocannon for 10–12 s; rockets and mines unlock through level-up upgrades
chosen mid-race. Players earn XP for damage and kills. A demo prize pool (equal buy-in, winner takes the pot minus a
10% house rake) is shown in demo credits only.

Screens: title menu, lobby with garage (chassis + starting tune), race HUD over the live 3D view, results.
The race HUD must stay readable at speed and never cover the road ahead: information lives in the corners and the
bottom edge; the centre third of the screen is the driving view.

## Visual language
Motorsport timing-wall graphics, not sci-fi neon. Opaque graphite plates, one signal accent (amber, the colour of
tracer fire and marshal lights), red only for danger. Real-world broadcast-graphics restraint.

### Colours (hard constraint)
- Background #0c0d0f; plate #15171b (rgba(21,23,27,0.94) over the 3D view); raised #1d2025
- Hairline rgba(239,234,224,0.13); text #efeae0 (warm off-white); muted #8d939c
- Accent amber #ffb000 (single accent); gold #ffc94a for money/XP highlights
- Danger red #e8402f (damage, kills, incoming missile); healthy green #3ccf7e
- Laser / shield blue #6fb6ff, #7fd0ff (only for laser pick-up and shield)
- No purple, no pink, no cyan neon, no gradients except the hull bar (red → amber → green)

### Type
- Saira Condensed (600–900) for every number, name and heading: lap times, positions, speed, driver names
- Saira (400–700) for labels and body text
- Sentence case; only the WRECKLINE logo is all caps. Tabular numerals.

### Shape & depth
- Radius 2–3px. Plates carry a 3px amber stripe on the left inner edge.
- Buttons/tabs are slanted parallelograms (10px slant). Bars and gauges are square, flat, no glow.
- Shadow 0 14px 34px rgba(0,0,0,0.5). No glassmorphism/blur.

### Motion
- Only state changes move: upgrade strip slides up 10px on open, lock-on brackets snap in, toasts fade.
- Warnings blink in two steps; nothing pulses decoratively.

### Layout (race HUD at 1280x720)
- Top-left: position, lap, race time plates. Top-right: standings tower (8 rows). Right edge under it: kill feed.
- Left middle: prize-pool slip (demo). Bottom-left: vitals plate (hull bar, nitro bar, gun heat/charge gauge,
  4 weapon slots SPACE/E/Q/AUTO). Bottom-centre: level + XP bar; upgrade choices dock directly above it.
- Bottom-right: circular speedometer (km/h) with a minimap above it. Centre: countdown digits and short messages.
- Rocket lock-on reticle floats over the target car (corner brackets, rotating dashed ring, red name tag).
