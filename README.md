# Lantern Vale

Lantern Vale is a TypeScript-first, browser-based third-person dark-fantasy action RPG slice. It uses Vite, Babylon.js, Havok, local GLB models, and a custom HTML/CSS UI; it does not use React, Three.js, or a hosted game engine.

## Run locally

Requirements: Node.js 22+ and npm.

```bash
npm install
npm run dev
```

Vite prints the local development URL. To create and serve a production build:

```bash
npm run typecheck
npm test
npm run build
npm run preview
```

The scene is rendered with Babylon.js and Havok. Models are loaded from `public/assets/models/` and are not hotlinked. See [`docs/ASSET_MANIFEST.md`](docs/ASSET_MANIFEST.md) and [`public/assets/licenses/Quaternius-CC0-1.0.md`](public/assets/licenses/Quaternius-CC0-1.0.md) for provenance, pack licenses, attribution, and exact source files.

## PC controls

Lantern Vale is designed for keyboard and mouse. Keyboard bindings shown in the HUD are configurable from **Settings → Controls**; prompts update to match the saved bindings. The default layout is:

| Input | Action |
| --- | --- |
| `W A S D` | Move relative to camera |
| Mouse | Look; pointer lock is requested on entry when the browser allows it, or click the world to capture. Drag-to-look is also available in Settings. |
| Mouse wheel | Adjust third-person camera distance; scroll the world map to zoom. |
| `Shift` | Sprint |
| `Space` | Dodge roll |
| `C` | Jump |
| Left mouse / `J` | Light attack |
| Hold and release `H` | Charge and release a heavy attack |
| Right mouse / `G` | Guard |
| `F` | Timed parry |
| `T` | Lock on / unlock (Tab stays available for normal focus traversal) |
| `Z` / `X` | Cycle lock-on target |
| `L` | Toggle the Wayfarer's Lantern |
| `Q` | Lantern pulse |
| `V` | Use the equipped active Lantern skill |
| `E` | Collect a revealed trace or rest at a checkpoint |
| `R` | Use a Gloam Draught |
| `M` | Open the Wayfarer's Ledger |
| `Escape` | Pause / close a menu / resume and release pointer lock |

Menus support normal `Tab` / `Shift+Tab` focus traversal, arrow-key navigation in grouped lists and tabs, `Home` / `End` within a group, and `Enter` / `Space` to activate focused controls. Confirmation dialogs keep focus inside the prompt. The world-map zoom controls work with mouse clicks or keyboard focus; wheel zoom is optional.

A standard gamepad remains available as secondary input, but it is not required and controller prompts are hidden by default. Mouse-look and overall camera sensitivity are separate settings. Browser display resolution is controlled by the viewport; fullscreen uses the browser Fullscreen API. A host desktop wrapper may optionally provide window-resolution and quit integration, but exclusive fullscreen is not exposed by the browser renderer.

## Current slice

- Region 01 is a connected, procedurally terrain-painted valley with Wicker Crossing, settlements and landmarks, two lantern checkpoints, lantern-discovered traces, and a revealed causeway.
- The Wayfarer has a third-person Havok character controller, stamina, light/heavy attacks, jumping, dodge invulnerability, guard, parry, healing, checkpoints, and local save data.
- The adaptive HUD keeps location and lantern context legible during exploration, then brings combat resources, engaged enemy health, and boss health forward while danger is near.
- The full-screen Wayfarer's Ledger contains Inventory, Equipment, Lantern Skills, World Map, Bestiary, Wayfarer overview, and Settings. Inventory/resources and map discoveries are bound to current game/save data. The starting equipment is the only equipment set available in Region 01; no alternate gear is fabricated as loot.
- Three flexible Lantern Skill Paths—Offense, Defense, and Utility—each have prerequisite-linked passives and active techniques. Wolves and the Region 01 boss award Lantern Skill Points. Skills can be mixed across paths; passive effects change combat/exploration, while attuned active skills are usable in-game with `V`.
- Bestiary names and field records unlock through encounters; weaknesses and lantern traces are revealed through defeats or nearby lantern pulses. Entries are concealed until discovered, and Minokawa remains the original avian guardian of Region 01—not the final boss of the full game.
- Settings persist locally and apply graphics quality/render scale, browser fullscreen and host-dependent resolution, interface scale, separate mouse/camera sensitivities, pointer-lock or drag-to-look, audio levels for generated ambience/UI tones, keyboard bindings, HUD visibility, captions, damage numbers, combat indicators, reduced motion, and higher-contrast text.
- Vale Wolves use the local animated wolf model with chase, wind-up, bite, recovery, stagger, death, lock-on, and combat rewards. Minokawa, the Drowned Sun, is an original procedural avian boss with telegraphed swoops and talon sweeps, a lantern-triggered crash/vulnerability loop, phases, and a completion reward.

## Scope and verification notes

This repository began without a JavaScript game source tree; the application and test code are TypeScript rather than a direct port of an existing JavaScript game. The current work is a Region 01 slice, not a full open-world campaign. The interface has passed TypeScript checks, automated tests, and a production build, but these do not replace a real browser playthrough. No measured frame rate or device-by-device performance profile has been recorded; the current slice also has no authored soundtrack or voiced dialogue. Asset provenance and rigging caveats remain in the asset manifest and license record.
