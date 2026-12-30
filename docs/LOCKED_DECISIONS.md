# ROLY X POLY — Locked Design Decisions (Single Source of Truth)

> This document supersedes conflicting details in older docs (`docs/game_spec.md`, `SONIC_MANIA_BENCHMARK.md`, `README.md`) and older prototype code. Do **NOT** invent or assume any unapproved mechanics, weapons, hazards, enemies, level themes, biome names, or Level 3 structures. Items marked **TBD** must remain explicitly marked **TBD**.

---

## Locked Design Truth

### Engine & Render
- **Stack:** PixiJS v8 + TypeScript + Vite + Vitest.
- **Persistence:** Client-side only for now (`SaveStore` adapter over `localStorage`/IndexedDB; no server backend required).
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

### Loadout (`3 + 3 + 1`) & Naming Rules
- **`3` Weapons (`Lv. 1–5`):** `1` starter **Core Skill-Shot Weapon** (`LMB` manual aim; levels up + participates in Synergies) + `2` drafted **Auto-Fire Weapons** (drawn from the **8 Base Auto-Weapons**).
- **`3` Modules (`Lv. 1–5`):** Drawn from the **8 Base Modules**; levelable global passives & Synergy catalysts, never consumed.
- **`1` Aux Mobility Gear:** Weaker random pickup from the **8 Base Aux Mobility Gears** paired with the character's boosted native mobility; does **not** level up directly, boosted via **Augments**.
- **No-Duplicate Loot Rule (Both Aux & Auto-Weapons):**
  - Characters never roll their own native Mobility Archetype's Aux Gear.
  - Characters never roll the **Base Auto-Weapon** their Core Skill-Shot Weapon is built from.
- **Naming Convention:** Base **Auto-Weapons** and **Modules** use **plain archetype names**; wild/evocative names are reserved strictly for **Synergies** and **Core Skill-Shot Weapons**.
- **Synergies & Augments:** Non-destructive **Synergies (`Lv. 1–3`)** + uncapped plain-stat **Augments** (**Rare Augments** = bigger stat bonus from a single box, including Aux-Mobility-boosting Augments).

---

## Locked `8 × 8 × 8` Core Arsenal & 16-Bug Roster

### 1. The 8 Base Aux Mobility Gears (`RMB` / `Shift`)
1. **Gyro-Shell** *(Ball / Roll)* — Unlocks the **full Ball/Roll tech tree** (`Spin-Rev`, `Drop-Curl`, `Dive-Curl`, `Wall-Ricochet`, `Carapace Drive`) for non-roller bugs at standard Aux tuning. *(ROLY keeps the full tree natively on `S` with boosted contact-cleave damage, curl armor, and faster charge/burst numbers, leaving `RMB` open for a 2nd mobility verb.)*
2. **Pulse Grapple** *(Grapple / Tether)* — Always-fire physical hook (`SWING` overhead / `ZIP`-pull low) with release boost; retracts cleanly on miss.
3. **Chitin Glider** *(Glide / Flight)* — Hold midair for mouse-pitched Dive-Charge → Swoop-Snap lift burst + Air-Brake Flare.
4. **Mag-Flux Core** *(Antigrav / Flux)* — Tap for instant Flux-Flip (`+1` ↔ `-1` gravity + ceiling skating); hold midair for Zero-G Velocity Lock.
5. **Phase Thorax** *(Phase-Blink)* — 360° cursor blink with brief i-frames, clean ghost pass-through on Destructible Barriers (`0%` speed loss), and diagonal Slope Wave-Dash.
6. **Piston Lance** *(Recoil-Lance)* — Directional kinetic blast opposite cursor; firing near surfaces triggers `1.45×` Surface Super-Pogo + fast cooldown.
7. **Chitin Drill** *(Sub-Drill)* — Terrain swim toward cursor on fuel, Hyper-Speed Apex Breach, and `100%`-speed Destructible Barrier shatter + 6 forward shrapnel shots.
8. **Ion Thruster** *(Ion Thruster)* — Cursor-directed fuel jet (works from standstill) + `0%`-fuel Overburn Pop burst.

### 2. The 8 Base Auto-Weapons (Slots 2–3, Plain Archetype Names, `Lv. 1–5`)
1. **Sword** — Auto-sweeping wide plasma-blade arcs around travel/facing vector (clean bisection).
2. **Sniper** — Auto-locked high-velocity piercing rail beam through lined-up targets (line bisection).
3. **Saw Ring** — Orbital spinning buzzsaws scaling RPM & radius with speed (shred + slice).
4. **Ricochet Disc** — Velocity-inheriting spinning discs bouncing off slopes, walls, ceilings, and loops (bank-shot slicing).
5. **Lightning** — Vertical plasma sky-strikes & chains; airtime banks extra bolts released on landing.
6. **Shotgun** — Close-range wide cone of hot armor-piercing shrapnel (explosive gut splatters).
7. **Mortar** — Gravity-arcing explosive shells lobbed over hills into bowls, splitting into clusters (gore craters).
8. **Shield** — Orbiting kinetic buckler that blocks & reflects enemy shots, bashes bugs on contact (speed-scaled), and pulses a shockwave when absorbing hits.

### 3. The 8 Base Modules (Slots 1–3, Plain Archetype Names, `Lv. 1–5`)
1. **Plating** — `+Armor`, `+Max Barrier`, faster Barrier regen (`0%` speed loss on Barrier hits).
2. **Thruster** — `+Move Speed`, faster Roll/Aux charge rate, higher **Odometer Haste** multiplier.
3. **Siphon** — `+Max HP`, `+Lifesteal`, `+Pickup Radius`, HP regen while moving fast.
4. **Overclock** — `+Attack Speed`, `-Cooldown`, faster `LMB` skill-shot charge & rechamber.
5. **Optics** — `+Crit Chance`, `+Crit Damage`, skill-shot/weakspot multiplier *(>100% crit scales crit dmg)*.
6. **Payload** — `+Damage`, `+Weapon Size / Area / Cleave Width / Blast Radius`.
7. **Splitter** — `+Projectile / Strike Count`, `+Pierce`, `+Bounce`.
8. **Volatile** — On-kill / heavy-hit **Gore Detonation** chance & blast damage (corpse-pop + ichor splash/burn).

### 4. All 16 Space-Bugs & Core Skill-Shot Weapons (`Mobility × Auto-Weapon`, Manual `LMB`)
Every Mobility Archetype appears **2×** and every Base Auto-Weapon appears **2×** with zero duplicate pairs.

| Bug | Native Mobility Twist | Fusion (`Mobility × Weapon`) | Core Skill-Shot Weapon (`LMB`) |
| :--- | :--- | :--- | :--- |
| **ROLY** *(Armored Pillbug)* | Boosted native Ball/Roll tech tree on `S` | Ball/Roll × **Ricochet Disc** | **Gyro-Ripper** — Heavy serrated disc inheriting velocity & bouncing off slopes/loops (gains size/dmg/pierce per bounce); uncurling from Mach roll supercharges launch. |
| **DUNGER** *(Orbital Scarab)* | Rolls a growing kinetic slag-orb; rides or kick-launches it | Ball/Roll × **Mortar** | **Slag Mortar** — Rolling molten bomb accelerating downhill before cluster detonation; shooting own slag-orb superheats & splits it. |
| **WEAVER** *(Orb-Spider)* | Quick-Chain grapple, wall/ceiling run, midair silk anchor | Grapple × **Saw Ring** | **Tether-Saw** — Silk-wired buzzsaw fired to cursor that spins in place, then whips back on release/re-click (stretching line cuts). |
| **SCOURGE** *(Whip-Scorpion)* | Grapples enemies/bosses (tap yank / hold Zip-Slam) | Grapple × **Sword** | **Whip-Glaive** — Long-range cursor-aimed energy lash-blade; outer tip sweet-spot crits, bisects & yanks chunks/light bugs. |
| **SOLARIS** *(Comet Moth)* | 2× Powered Wing-Snaps + Super-Lift thermal arcs | Glide × **Lightning** | **Solar Spear** — Hold-to-charge lightning javelin; firing during Swoop-Snap or thermal arc rains chain bolts underneath flight path. |
| **VESPA** *(Strike Wasp)* | 360° hover-strafe + Dart-Dive with auto-ricochet | Glide × **Sniper** | **Stinger Rail** — Hover-aimed piercing rail-needle; mid-air/high-speed crit shaves cooldown & marks target for Dart-Dive ricochet bonus. |
| **ORBIS** *(Void Tardigrade)* | 4-way surface-orbit gravity + extended Zero-G drift | Antigrav × **Shield** | **Void Aegis** — Full-body kinetic force field blocking & reflecting enemy shots back along cursor as piercing counters; tapping/releasing `LMB` also fires an active directional kinetic force-pulse along cursor (supercharged by absorbed shots) + Zero-G ram splatters. |
| **ATLAS** *(Hercules Beetle)* | Heavy Flux-Flip Grav-Pulse (lifts swarms) + ceiling slam | Antigrav × **Shotgun** | **Grav-Scatter** — Concussive flak blast slamming lifted swarms into ceilings/walls for impact detonations. |
| **MANTIX** *(Stalker Mantis)* | 2 Blink charges; phasing through enemies slices & refunds | Phase-Blink × **Sword** | **Phase-Blade** — Instant cursor-aimed dimensional slash cutting through a line; firing right after Phase-Blink triggers wider armored echo-slash. |
| **CICADA** *(Echo Cicada)* | Sheds taunting Chitin Husk decoy on blink (detonate/snap) | Phase-Blink × **Ricochet Disc** | **Echo-Slicer** — Phase-splitting disc bouncing off walls **and** off your Chitin Husk decoy into twin crossfire discs. |
| **FLINT** *(Click-Beetle)* | 2 Piston charges; stacking Super-Pogo bounce multiplier | Recoil-Lance × **Shotgun** | **Kick-Blaster** — Point-blank heavy flak blast that shreds packs & kicks you opposite cursor into Super-Pogo chains. |
| **HOPPER** *(Star Locust)* | Charged hydraulic catapult & heavy ground stomp | Recoil-Lance × **Lightning** | **Thunder-Spike** — Aimed high-voltage harpoon adding hydraulic recoil while planting an arc pylon under your catapult stomp. |
| **TALPA** *(Mole-Cricket)* | Deep tunnel steering, thin-wall drills, breach shrapnel | Sub-Drill × **Saw Ring** | **Auger Ripper** — Forward-boring drill-saw chewing through armor & barriers; over-spins after Apex Breach. |
| **MYRMA** *(Antlion)* | Shallow surface-skimming funneling ground bugs inward | Sub-Drill × **Shield** | **Breach Bulwark** — Aimed frontal carapace plow-shield blocking fire & scooping funneled swarms, charging into a crushing directional shock-ram. |
| **SKIMMER** *(Water-Strider)* | Ion Hoverboard (6px skim, zero uphill drag, slope tricks) | Ion Thruster × **Sniper** | **Ion Carbine** — Piercing rail-sniper charging faster at high board speed; multi-kill pierces refill fuel & boost speed tier. |
| **PYROX** *(Bombardier Beetle)* | Twin-nozzle plasma exhaust wake + Overburn pop | Ion Thruster × **Mortar** | **Afterburn Mortar** — Pressurized incendiary shells that chain-ignite your thruster plasma wake into cascading cluster blasts. |

---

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
- Level art themes / biome identities
- Level 3 structural identity (beyond having no wrap and ending the run)
- Full expanded Synergy matrix across all `8 Aux × 8 Auto-Weapons × 8 Modules × 16 Core Weapons`
- Full enemy, halfway sub-boss, and Level 1–3 stage boss rosters beyond vertical-slice reference examples

---

## Stale Docs & Known Migration Debt

### Stale Docs
| File | Status | Why Stale / Conflict Summary |
| :--- | :--- | :--- |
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
