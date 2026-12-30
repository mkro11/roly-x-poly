# ROLY X POLY — Locked Design Decisions (Single Source of Truth)

> This document supersedes conflicting details in older docs (`docs/game_spec.md`, `SONIC_MANIA_BENCHMARK.md`, `README.md`) and older prototype code. Do **NOT** invent or assume any unapproved mechanics, weapons, hazards, enemies, level themes, biome names, or Level 3 structures. Items marked **TBD** must remain explicitly marked **TBD**.

---

## Locked Design Truth

### Engine & Render
- **Stack:** PixiJS v8 + TypeScript + Vite + Vitest.
- **Simulation Invariant:** Pure-TS deterministic 60Hz `src/sim/` with zero `pixi.js`, DOM, unseeded `Math.random()`, or wall-clock `performance.now()` calls.
- **Target Internal Render Resolution:** **`960×540`** (Hi-Bit HD-Pixel, `2×` integer scale to 1080p), decoupled from physics world units.

### Theme & Gore
- Space-marine bugs helldiving into enemy asteroid hives and causing destructive chaos.
- Heavy gore: splatters, exploding guts, bugs sliced in half / bisection.
- Constant environmental interaction particles.
- Per-enemy alien ichor colors.
- Persistent terrain splatter decals.
- Future ichor splatter on the player character (**deferred** — leave renderer hook only).

### Character Rig & Controls
- **Keyboard (`WASD` / `Space`):** legs, slopes, jumps, native character mobility.
- **Mouse Aim + `LMB`:** Character's **Core Skill-Shot Weapon** via a detached upper body/weapon arm with **smooth 360° cursor rotation**. *(No shooting while curled in ball-roll for now.)*
- **`RMB` / `Shift`:** **Aux Mobility Gear** (cursor-aimed; `W` / `ArrowUp` handles Grapple reel-in).
- **`E` (or `F`):** Interact (teleporter / POIs).

### Loadout (`3 + 3 + 1`)
- **`3` Weapons:** `1` starter **Core Skill-Shot Weapon** (levels up + participates in Synergies) + `2` **Auto-Fire Weapons**.
- **`3` Modules:** levelable passives & Synergy catalysts, never consumed.
- **`1` Aux Mobility Gear:** weaker random pickup paired with character's boosted native mobility; does **not** level up directly, boosted via Augments; **No-Duplicate Loot Rule** across the 8 archetypes / 16 space-bugs.
- **Synergies & Augments:** Non-destructive **Synergies (`Lv. 1–3`)** + uncapped plain-stat **Augments** (**Rare Augments** = bigger stat bonus from a single box, including Aux-Mobility-boosting Augments).

### Run & Stage Architecture
- **Run Structure:** 3 levels per run (~15–20 min total), 2 stages per level (6 total maps), randomly picking 1 of 2 per level. Run **ends** after Level 3.
- **Wrapping by Level:**
  - **Level 1:** **Horizontal wrap** (with much more vertical movement than classic Sonic).
  - **Level 2:** **Vertical wrap**.
  - **Level 3:** **No wrap** *(Level 3 structural identity is **TBD**)*.
- **Stage Variety:** Stage A vs. Stage B within each level play noticeably differently. Every stage must feel great with all 8 movement archetypes.
- **Sockets vs. Fixed Layout:** Player spawn, teleporter, chests, and POIs are randomized via sockets; core terrain, destructible barriers, and stage-specific toys/hazards are fixed/authored.
- **Fall / Pit Punishment:** Map-dependent (earlier maps deal damage + bounce you back out).
- **Secrets:** 2–4 multi-solution mobility-gated secret areas per stage rewarding **Rare Augments**.
- **Stage Flow:** Stage timer scales mob difficulty + triggers a **halfway sub-boss** + triggers **Void Swarm** at `0:00`. Player interacts with the **teleporter** to summon the **time-scaled stage boss** (fought across the whole stage) → defeat boss → teleporter exits.

### Explicitly TBD (Do Not Invent)
- Level art themes
- Level 3 structural identity
- Core Skill-Shot weapons for the 16 bugs

---

## Stale Docs & Known Migration Debt

### Stale Docs
| File | Status | Why Stale / Conflict Summary |
| :--- | :--- | :--- |
| `docs/game_spec.md` | Stale | Older bio-dome framing and pre-lock controls/loadout assumptions conflict with `LOCKED_DECISIONS.md`. |
| `SONIC_MANIA_BENCHMARK.md` | Stale | Documents `424×240` resolution, `48×48` cells, and M0 3-aux scope rather than `960×540` Hi-Bit target and locked 8-archetype / gore / control spec. |
| `README.md` | Stale | Reflects Movement Gym v4 baseline (`LMB` = Aux, `424×240`, orbital bio-dome wording). |

### Known Code Debt (Upcoming Backend Refactor — Untouched in Setup Pass)
| Location | Debt Item | Planned Migration Direction |
| :--- | :--- | :--- |
| `src/constants.ts` | `NATIVE_W = 424`, `NATIVE_H = 240` | Decouple `960×540` internal render resolution from physics world units. |
| `src/input.ts` | `LMB` mapped to Aux instead of Core Skill-Shot; line `240` uses wall-clock `performance.now()` for double-tap drop-through | Rebind `LMB` to Core Skill-Shot, `RMB`/`Shift` to Aux Mobility, `E`/`F` to Interact; replace wall-clock double-tap timing with deterministic tick counters. |
| `src/world/geometry.ts:391` | Hardcoded Movement Gym Section 09 shaft floor backing block (`x: 5680..6100, y: 380..520`) | Move solid backing geometry into stage/blueprint data instead of hardcoded world coordinates. |
| `src/sim/player.ts:1651-1674` | Hardcoded `PHYSICS.antigravAutoRevertY`, `WORLD.minX`/`WORLD.maxX` horizontal clamp, and `WORLD.respawnPitY` pit respawn | Drive bounds, wrap mode (`HORIZONTAL` / `VERTICAL` / `NONE`), and map-dependent pit behavior from stage metadata. |
| `public/assets/roly_sheet.png` | Single-part rig without upper-body pivot sockets (`2px` cell extrusion applied) | Migrate to Atlas v2 (`hip`/`shoulder`/`muzzle` pivot sockets) per `docs/DEV_CONTRACTS.md`. |
| `src/render/playerRenderer.ts` | Per-frame `new Sprite()` afterimage allocations & unpooled particles | Replace with pre-allocated object pools for particles, gibs, projectiles, and afterimages. |
| `src/audio/sfx.ts` | No polyphony throttle or WebAudio gain buses | Add `SFX`/`Gore`/`Music`/`Ambience`/`UI` buses and per-channel polyphony throttling per `docs/DEV_CONTRACTS.md`. |
| `src/standaloneEntry.ts` | **LEGACY / FROZEN** Canvas2D standalone fork | Do **not** expand; keep frozen pending archive/delete decision. |
