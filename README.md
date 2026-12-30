# ROLY X POLY

**ROLY X POLY** is a 2D high-momentum space-bug roguelike blending *Sonic Mania* slope physics with *Vampire Survivors* / *Megabonk* build crafting and *Risk of Rain 1* vertical-and-horizontal orbital stage exploration.

## Current Milestone: Movement Gym v4

Built with **PixiJS v8**, **TypeScript**, **Vite**, and **Vitest**, this milestone locks down the core movement bedrock, sprite presentation, map interactivity, destructible barriers, and all **8 base mobility archetypes** inside a single playable Movement Gym.

### Highlights
- **36-Frame Pixel Sprite Sheet (`ROLY`)**: Lossless 29-color PNG sprite sheet (`public/assets/roly_sheet.png`, `512×240`, `64×48` cells) covering idle, walk, run, mach sprint, roll/curl, air, jump, wall-slide, and auxiliary stance frames.
- **4-Tier Velocity Ladder**:
  - **Tier 1 (Base Run, `0–5.0 px/f`)**: Crisp, controllable platforming speed — never triggers Mach.
  - **Tier 2 (Overdrive / Mach, `5.6–9.5 px/f`)**: Unlocked via Active Carapace Drive, slopes, Clean Landing catches, Spin-Rev, or map toys.
  - **Tier 3 (Hyper-Speed / Slipstream, `9.5–16.0 px/f`)**: Unlocked via chained terrain/aux techs, Launch Rings, Boost Pads, and Slipstream Hoops.
  - **Tier 4 (Endgame Upgrade Ceiling, `16.0–24.0 px/f`)**: Scaled via movement upgrades (testable in the gym with `U`: `+0 / +2 / +5`).
- **All 8 Base Aux Mobility Items**:
  1. **Pulse Grapple** (`1`) — Always-fire tether (`SWING` / `ZIP` modes via `G`).
  2. **Chitin Glider** (`2`) — Mouse-pitch thermal swoop + Dive-Charge→Swoop-Snap + Air-Brake.
  3. **Mag-Flux Core** (`3`) — Tap Flux-Flip + Hold Zero-G Velocity Lock + inverted ceiling roll/run.
  4. **Phase Thorax** (`4`) — 360° cursor blink + Slope Wave-Dash + clean barrier ghosting.
  5. **Piston Lance** (`5`) — Opposite-cursor recoil blast + `1.45×` Surface Super-Pogo.
  6. **Chitin Drill** (`6`) — Terrain swim + Hyper-Speed Apex Breach + Barrier Shrapnel burst.
  7. **Ion Thruster** (`7`) — Active cursor fuel jet + Overburn Pop.
  8. **Gyro-Shell** (`8`) — Non-roller universal Roll Surge / armored shell mode.
- **Destructible Environmental Barriers**: Crystal bulkheads and Chitin hatches with distinct interactions for normal movement (blocked / wall-slideable), **Phase-Blink** (clean ghost-through), **High-Speed Roll** (smash with slight speed cost), and **Sub-Drill** (obliterate with 100% momentum + 6 forward Shrapnel projectiles).
- **Automated Physics Test Suite**: `39/39` passing Vitest tests across `tests/movement.test.ts`, `tests/aux.test.ts`, and `tests/aux_and_barriers.test.ts`.

## Controls (Movement Gym)

| Input | Action |
| :--- | :--- |
| `A` / `D` or `←` / `→` | Run / air steer |
| `Space` / `Z` / `W` | Jump / Wall-Jump (from wall-slide) |
| `S` / `↓` | Armored Roll (Hold default; toggle mode with `C`) / Drop-Curl / Double-tap to drop through catwalks |
| `Left Click` (Aim with Mouse) | Fire / activate equipped Aux Mobility Gear |
| `1`–`8` | Swap equipped Aux Mobility Gear |
| `G` | Toggle Pulse Grapple `SWING` / `ZIP` mode |
| `U` | Cycle Upgrade Tier (`+0` / `+2` / `+5` Endgame Speed Ceiling) |
| `R` | Reset position to gym spawn |

## Development

```bash
npm install
npm run dev      # Start Vite dev server
npm test         # Run Vitest physics & edge-case suite (39 tests)
npm run build    # Type-check + production bundle
```

## Documentation
- [Game Specification](docs/game_spec.md) — Locked 8-Archetype / 16-Character space-bug roster, progression/synergy architecture, and roadmap.
- [Sonic Mania Benchmark](SONIC_MANIA_BENCHMARK.md) — Physics and visual feel reference targets.
