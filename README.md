# Lantern Vale

Lantern Vale is a TypeScript-first, browser-based third-person dark-fantasy action RPG slice. It uses Vite, Babylon.js, Havok, local GLB models, and HTML/CSS UI; it does not use React, Three.js, or a hosted game engine.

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

## Controls

| Input | Action |
| --- | --- |
| `W A S D` | Move relative to camera |
| Mouse | Look; pointer lock starts on entry, or drag to look |
| `Shift` | Sprint |
| `Space` | Dodge roll |
| `C` | Jump |
| Left mouse / `J` | Light attack |
| Hold and release `H` | Charge and release a heavy attack |
| Right mouse / `G` | Guard |
| `F` | Timed parry |
| `Tab` | Lock on / unlock |
| `Z` / `X` | Cycle lock-on target |
| `L` | Toggle the Wayfarer's Lantern |
| `Q` | Lantern pulse |
| `E` | Collect a revealed trace or rest at a checkpoint |
| `R` | Use a Gloam Draught |
| `M` | Field notes and attribute ledger |
| `Escape` | Pause / resume |

## Current slice

- Region 01 is a connected, procedurally terrain-painted valley with a Wicker Crossing, several settlements and landmarks, two lantern checkpoints, lantern-discovered traces, and a revealed causeway.
- The Wayfarer has a third-person Havok character controller, stamina, light/heavy attacks, jumping, dodge invulnerability, guard, parry, healing, checkpoints, and local save data.
- Vale Wolves use the local animated wolf model with chase, wind-up, bite, recovery, stagger, death, lock-on, and combat rewards.
- Minokawa, the Drowned Sun, is an original procedural avian boss with telegraphed swoops and talon sweeps, a lantern-triggered crash/vulnerability loop, phases, and a completion reward. It is intentionally not described as an imported or licensed bird model.
- Progression, field notes, localStorage saves, and combat-math tests are implemented.

## Scope and verification notes

This repository began without a JavaScript game source tree; the project application and test code are TypeScript rather than a direct port of an existing JavaScript game. Verification is reported per milestone: `typecheck`, tests, and production build do not replace a real browser playthrough. No claim of measured frame rate, full content completion, external asset rigging, or audio implementation should be inferred from a successful build.
