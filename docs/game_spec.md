# ROLY X POLY: Game Design & Core Movement Specification

> **Single Source of Truth:** See [`docs/LOCKED_DECISIONS.md`](LOCKED_DECISIONS.md) for the authoritative locked design specification and explicit TBDs.
> **Game Title:** **ROLY X POLY** — 2D High-Momentum Space-Marine Bug Roguelike (*Space-Marine Bugs Helldiving into Enemy Asteroid Hives*)
> **Flagship Protagonist:** **ROLY** (Armored Pillbug — 1 of 16 playable space-bugs across `8 Mobility Archetypes × 8 Base Auto-Weapons × 8 Base Modules`)
> **Target Render Resolution:** **`960×540`** (Hi-Bit HD-Pixel, `2×` integer scale to `1080p`), decoupled from 60Hz simulation units.
> **Current Milestone:** Movement Gym v4 Complete (`39/39` passing tests); Backend Refactor & Stage Blueprints next.

---

## 1. High Concept & Pillars

### Elevator Pitch
You are **ROLY** (or any of 16 space-marine bug archetypes) helldiving into hostile alien asteroid hives to cause destructive chaos. Carve slopes, quarter-pipes, vertical shafts, and 360° loops to climb a 4-tier velocity ladder, plow straight through swarms and destructible bulkheads at Hyper-Speed, aim your **detached 360° upper body / weapon arm** with `LMB` to fire your bug's **Core Skill-Shot Weapon**, and pair your boosted native mobility with a distinct **Aux Mobility Gear** (`RMB`/`Shift`), **2 Auto-Fire Weapons**, **3 Modules**, **non-destructive Synergies**, and **Augments**.

### Reference DNA Breakdown

| Reference Game | Core Ingredient Retained | Adaptation for This Game |
| :--- | :--- | :--- |
| **2D Sonic** | Scalar `groundSpeed`, asymmetric slope physics (`2.5×` downhill roll), 360° loops, quarter-pipes, Drop-Curl, High/Low Road layout | **Never stall momentum:** Rolling cleaves killed fodder (target-only hitstop). HP hits apply a mild `-15%` speed tax with no knockback pinball; Shields/Barriers absorb hits with `0%` speed loss. Even horizontal stages emphasize far more vertical movement than classic Sonic. |
| **Vampire Survivors** | Effortless auto-fire, magnetic XP trails with ascending pitch cascades, level-up drafts, screen-clearing chaos | **Speed fuels weapons:** Odometer Haste accelerates cooldowns with velocity, XP pull speed always outpaces max player speed, and paired pieces unlock additive, upgradeable **Synergies (`Lv. 1–3`)** without replacing items. |
| **Megabonk** | Slope-sliding/jump-preserving movement tech, scattered map POIs, greed shrines, Boss timing, `0:00` endless swarm | **Zero-stop POIs:** Stand-still circles are replaced by **Kinetic Dynamos** and impact-cracked **Supply Capsules**. Stackable pickups (**Augments**) stay strictly plain unnamed stat boosts (**Rare Augments** = bigger bonus from a single box). |
| **Risk of Rain 1** | Multi-tier 2D readability, 3-level pick-1-of-2 run structure, escalating difficulty timer, credit-based AI Director, `proc_coeff` + `proc_chain_mask` | **Wrapping stages on L1 (horizontal) & L2 (vertical)** and **no wrap on L3** (L3 structural identity TBD). Teleporter summons a **time-scaled boss fought across the whole stage**. |

### Tone, Gore & Naming Guardrails
- **Theme:** Space-marine bugs helldiving into enemy asteroid hives and causing destructive chaos. *(Specific per-stage art themes/biomes are TBD.)*
- **Gore & Environmental Particles:** Heavy, visceral carnage—bugs splatter, guts explode, bugs get **sliced cleanly in half (bisection)**, and constant environmental interaction particles fly off every skid, slam, wall-ricochet, and barrier smash. Features **per-enemy alien ichor colors**, **persistent terrain splatter decals** across laps, and future **character ichor splatter** (deferred).
- **Strict Terminology & Plain Archetype Names:** Every progression object falls into one of six exact categories. Base **Auto-Weapons** and **Modules** use **plain archetype names** so wild/evocative names stay reserved for **Synergies** and **Core Skill-Shot Weapons**:
  1. **Core Skill-Shot Weapon + Native Mobility** (`1` locked per bug; `LMB` manual 360° aim; weapon levels `Lv. 1–5` & forms Synergies)
  2. **Aux Mobility Gear** (`1` swappable on `RMB` / `Shift`; weaker random pickup; **does not level up directly**, boosted via Augments; No-Duplicate rule)
  3. **Auto-Fire Weapons** (`2` drafted slots alongside the 1 Core Weapon = **`3` Weapon Slots total**, `Lv. 1–5`; drawn from **8 Base Auto-Weapons**; No-Duplicate rule)
  4. **Modules** (`3` slots, `Lv. 1–5`, drawn from **8 Base Modules**; global passives & Synergy catalysts, never consumed)
  5. **Synergies** (`Lv. 1–3`, additive non-destructive combos unlocked at `Lv. 2+` pairs)
  6. **Augments** (`∞` stackable pickups, **plain unnamed stat boosts only**; **Rare Augments** = bigger bonus from a single box, including Aux-Mobility boosts)

---

## 2. Core Gameplay Loop

### A. 15-Second Micro-Loop ("The Flow Engine")

```mermaid
flowchart LR
    A["Build Speed (Downhill Roll / Drop-Curl / Loop)"] --> B["Cleave & Skill-Shot (Shell Impact + LMB Aim + Auto-Fire)"]
    B --> C["Vacuum & Draft (Speed-Scaled XP Trail -> Levels & Synergies)"]
    C --> D["Route & Crack (Secrets / Rare Augments / POIs)"]
    D --> A
```

1. **Build Speed:** Curl downhill, chain a **Drop-Curl**, or launch off slopes/vertical conduits to climb the 4-tier velocity ladder.
2. **Cleave & Skill-Shot:** Plow through fodder in ball-form (`proc_coeff = 1.0`), pop upright/airborne to snap-fire your detached-arm **`LMB` Core Skill-Shot Weapon**, and let your **2 Auto-Weapons** melt packs faster via **Odometer Haste**.
3. **Vacuum & Draft:** High speed widens your magnet radius; Bio-Shards whip behind you in a comet tail feeding XP drafts for your **3 Weapons**, **3 Modules**, and **Synergies**.
4. **Route & Crack:** Chain native + Aux mobility across high/low lanes to crack **2–4 multi-solution secret pockets** (for **Rare Augments**), smash **Capsules**, and hit **POIs**.

### B. 3-Level Macro-Loop (~15–20 Minutes Total)

```mermaid
flowchart LR
    A["Level 1 (1 of 2 Stages — Horizontal Wrap + High Verticality)"] --> B["Level 2 (1 of 2 Stages — Vertical Wrap)"]
    B --> C["Level 3 (1 of 2 Stages — No Wrap, Identity TBD)"]
    C --> D["Defeat L3 Boss -> Teleporter Exit -> Victory (Run Ends)"]
```

Per stage:
- **Stage Timer:** Continuously scales mob difficulty, spawns a **halfway sub-boss**, and triggers the endless **Void Swarm** at `0:00`.
- **Teleporter & Boss:** Player interacts (`E`/`F`) with the **teleporter** whenever ready to summon the **time-scaled stage boss** (fought **across the whole stage**). Pulling early = lower-scaled (still challenging) boss; pulling late = tougher boss. Defeating the boss unlocks the teleporter exit.

### C. Flow Gauge (3 Momentum Tiers)
A buffered `speedRatio` (`|speed| / topRunSpeed`) with a **`2.0s` decay grace** after slowing down so brief turns, landings, or jump arcs never unfairly dump your tier.

| Flow Tier | Speed Threshold | Odometer Haste | Contact & Visual Feedback |
| :--- | :--- | :--- | :--- |
| **Cruise** | `< 1.0× topRunSpeed` | `1.00× – 1.25×` | Standard trail; roll damages fodder cleanly. |
| **Overdrive** | `1.0× – 1.6× topRunSpeed` | `1.25× – 1.60×` | Bright amber shell trail, soft wind hum, `+25%` magnet radius. |
| **Mach** | `>= 1.6× topRunSpeed` | `1.60× – 2.20×` | White-hot slipstream ring, camera zoom-out, `+60%` magnet radius, `+15%` proc coefficient bonus, rolling cleaves light armor without slowing. |

---

## 3. Controls, Camera & 2D Momentum Physics Spec

### Control Map (Keyboard Legs + Mouse 360° Detached Upper Body/Arm)

| Input | Action | Notes |
| :--- | :--- | :--- |
| `A` / `D` (`←` / `→`) | Move / Air Steer | Full air control at all times (classic roll-jump air lock is **removed**). |
| `Space` / `Z` | Jump / Wall-Jump / **Drop-Curl** | Variable jump height. Holding in air primes ROLY **Drop-Curl**. |
| `S` / `↓` | **Slide / ROLY Curl-Roll / Spin-Rev** | Double-tap on one-way catwalk drops through. ROLY permanently replaces Slide with boosted Armored Roll. |
| **Mouse + `LMB`** | **Core Skill-Shot Weapon** | Detached upper body/arm rotates **smoothly 360°** toward cursor. *(No shooting while curled in a ball-roll for now.)* |
| **`RMB` / `Shift`** | **Aux Mobility Gear** | Cursor-aimed secondary movement verb (`W`/`↑` reels in Pulse Grapple). |
| **`E` (or `F`)** | **Interact** | Activate Teleporter (summon boss / exit) and interactive POIs. |

### Lean Physics Architecture (~250 LOC)
Avoid Genesis 16×16 tile heightmaps, 6-sensor raycasts, and discrete 90° quadrant modes. Use **polyline splines + continuous `-N` normal-snapping**:

1. **Terrain Representation:** Author hills, bowls, ramps, and loops as Bezier/Catmull-Rom splines baked at load into dense polyline segments (`8–16 px` spacing) with precomputed unit tangent `T` and outward normal `N`.
2. **4 Movement States:** `GroundedRun`, `GroundedRoll`, `SpinRevCharge`, `Airborne`. (Damage i-frames and active Barriers are overlaid timers/flags, never movement-locking states.)
3. **Grounded Solver (1 Center Probe along `-N`):**
   - Track scalar `groundSpeed` (`gsp`) along surface tangent `T`, projecting to world velocity each tick: `vx = gsp * cos(θ)`, `vy = -gsp * sin(θ)` (Y-down).
   - **Soft Speed Cap:** Holding Left/Right accelerates only up to `topRunSpeed` (`1.0×`). It **never clamps `gsp` down** when slopes, rolling, springs, or Aux Gear push you faster.
   - **Asymmetric Slope Factor:** Apply `gsp -= slopeFactor * sin(θ)` each tick.
     - Running (up or down): `1.0×` baseline
     - Rolling **uphill**: `0.62×` baseline (carries farther up climbs)
     - Rolling **downhill**: **`2.5×`** baseline (gravity turbocharger)
     - Rolling friction: **`0.5×`** running friction; max roll cap: `2.5× topRunSpeed`
   - Cast 1 ray along `-N` (`length = playerRadius + 14px`).
     - Hit & `angleDiff(N_old, N_new) < 45°`: snap `pos = hitPoint + N_new * playerRadius`, update `N`, `T`.
     - Miss (launched off ramp/lip) OR (`|gsp| < 0.4× topRunSpeed` and `|θ| > 60°`): detach to `Airborne` with `vel = T * gsp`.
4. **Airborne Solver (Dot-Product Landing):**
   - Integrate gravity, full horizontal steering, variable jump cutoff, `100ms` coyote time, and `120ms` jump buffer.
   - Swept circle-cast along `vel * dt`. On hit: enter `Grounded` with **`gsp = dot(vel, T)`**, turning fall speed into forward slope speed automatically.
   - If holding `Space` on landing (Drop-Curl): force `GroundedRoll` with `gsp = sign(facing) * max(|gsp|, 1.5× topRunSpeed)`.
5. **360° Loops (Two-Layer Normal-Snapping):**
   - Split each loop into two overlapping polyline chains: `Layer A` (entry + right wall + ceiling) and `Layer B` (ceiling + left wall + exit). An apex trigger swaps active collision mask `A <-> B` based on travel direction; entry/exit triggers reset to `Default`.
   - Uses the exact same `-N` solver, supporting mid-loop jumps and natural drop-outs below `0.4× topRunSpeed`.
   - *Fallback:* If loop seams stall prototype progress >0.5 day, lock onto a parametric spline arc `P(s)` above entry speed, still integrating `gsp -= g * sin(θ)`.
6. **Horizontal World Wrap:** Seamless modulo coordinate wrapping across `WORLD_WIDTH = 6400px` for player, enemies, projectiles, and camera projection (always evaluate shortest wrapped delta `dx`).

### Baseline Tuning Ratios (`topRunSpeed = 1.0`)
| Parameter | Ratio / Value |
| :--- | :--- |
| `maxRollSpeed` | `2.5×` |
| `spinRevLaunch` / `dropCurlSpeed` | `1.35× – 1.8×` |
| `rollDownhillSlope` / `rollUphillSlope` | `2.5×` / `0.62×` run slope |
| `rollFriction` | `0.5×` run friction |
| `loopFallThreshold` | `0.4×` |
| `coyoteTime` / `jumpBuffer` | `100ms` / `120ms` |

### Momentum-Preserving Combat Collision
- **Ball-Form Cleave/Pierce:** Rolling, Spin-Rev, and Drop-Curl pierce cleanly through enemies killed on contact (damage scales with `|gsp|`).
- **Target-Only Hitstop:** Freeze only the struck enemy/VFX for `25ms` on heavy impacts—**never freeze the player**.
- **Deflect vs. Stall:** Surviving heavy/armored enemies deflect you while preserving speed magnitude and refreshing Drop-Curl.
- **Damage Rules:**
  - **Barrier / Shield absorbs hit:** **`0%` speed loss**.
  - **HP takes damage:** `0.85s` i-frames, brief flash/SFX, at most **`-15%` `gsp` speed tax**—never zero or reverse velocity (reserve knockback solely for telegraphed boss slams).

### Camera Spec
- **Velocity Look-Ahead:** `leadX = clamp(vx * 0.35, -maxLead, maxLead)` with gentle turnaround damping to prevent whip.
- **Speed Zoom-Out:** Smoothly interpolate zoom from `1.0×` (idle/slow) down to **`0.72×`** (Mach / high airborne) so high-speed landings always have `>= 0.6s` reaction runway.
- **Vertical Deadzone:** Gentle deadzone while grounded so undulating hills do not jitter the horizon.

### Modular Movement Architecture (Universal Base + 8 Archetypes × 2 Characters = 16 Bugs)
- **Universal Base Kit (all characters):** `A`/`D` Move, `Space`/`Z` Upright Jump + Wall-Slide & Auto-Kick Wall-Jump, `S`/`↓` Ground/Slope Slide (double-tap on one-way catwalk = drop-through).
- **4-Tier Velocity Ladder:** Tier 1 Base Run (`0–5.0 px/f`, never triggers `MACH`), Tier 2 Overdrive/Mach (`5.6–9.5 px/f`), Tier 3 Hyper-Speed/Slipstream (`9.5–16.0 px/f`), Tier 4 Endgame Upgrade Ceiling (`16.0–24.0 px/f`).
- **Clean Landing / Slope Catch Tech:** Timing `S` within ~6 frames of touchdown (or landing smoothly onto a matching downslope) preserves 100% velocity and awards a `+1.2 px/f` Clean Catch burst.
- **No-Duplicate Loot Rule (Both Aux & Auto-Weapons):** Each character owns one of the 8 Mobility Archetypes AND starts with a Core Skill-Shot Weapon fused from `(Mobility × 1 of 8 Base Auto-Weapons)`. Characters never roll their own archetype's **Aux Mobility Gear** AND never roll the **Base Auto-Weapon** their Core Weapon is built from.
- **Destructible Environmental Barriers:** Cracked crystal/chitin bulkheads and breakable slabs act as solid walls/floors (wall-slideable) to slow movement, while specific mobility tools interact asymmetrically:
  - **Phase-Blink (`Phase Thorax`):** Phases through cleanly with **0% speed loss** without destroying the barrier.
  - **High-Speed Roll (`ROLY` / `Gyro-Shell` `>= 6.8 px/f` or Dive-Curl):** Smashes & destroys the barrier, retaining `~80%` speed (slight tactile slowdown).
  - **Sub-Drill (`Chitin Drill`):** Destroys the barrier while keeping **100% momentum** and blasting forward **shrapnel projectiles** that damage enemies behind it.

### Locked 8-Archetype / 16-Character Roster & Core Skill-Shot Weapons

| # | Mobility Archetype | Base Aux Mobility Gear *(`RMB` / `Shift`)* | Character A *(Species Twist + Core `LMB` Skill-Shot)* | Character B *(Species Twist + Core `LMB` Skill-Shot)* |
| :-: | :--- | :--- | :--- | :--- |
| **1** | **Ball / Roll** | **Gyro-Shell:** Full Ball/Roll tech tree (`Spin-Rev`, `Drop-Curl`, `Dive-Curl`, `Wall-Ricochet`, `Carapace Drive`) at standard Aux tuning. *(Hidden for ROLY/DUNGER.)* | **ROLY** *(Armored Pillbug)* — Boosted native full roll tree on `S` (higher contact cleave, curl armor, faster bursts) · **Gyro-Ripper** *(Roll × Ricochet Disc)*. | **DUNGER** *(Orbital Scarab)* — Growing kinetic slag-orb (ride or kick-launch) · **Slag Mortar** *(Roll × Mortar)*. |
| **2** | **Grapple / Tether** | **Pulse Grapple:** Always-fire physical hook (`SWING` overhead / `ZIP`-Pull low); retracts cleanly on miss. | **WEAVER** *(Orb-Spider)* — Quick-Chain, wall/ceiling run, midair silk anchor · **Tether-Saw** *(Grapple × Saw Ring)*. | **SCOURGE** *(Whip-Scorpion)* — Latches enemies/bosses (tap yank / hold Zip-Slam) · **Whip-Glaive** *(Grapple × Sword)*. |
| **3** | **Glide / Flight** | **Chitin Glider:** Hold airborne for mouse-pitched Dive-Charge → **Swoop-Snap** lift + **Air-Brake Flare**. | **SOLARIS** *(Comet Moth)* — 2× Wing-Snaps + Super-Lift thermal arcs · **Solar Spear** *(Glide × Lightning)*. | **VESPA** *(Strike Wasp)* — 360° hover-strafe + Dart-Dive ricochet · **Stinger Rail** *(Glide × Sniper)*. |
| **4** | **Antigrav / Flux** | **Mag-Flux Core:** Tap = Instant Flux Flip (`+1` ↔ `-1`) · Hold midair = **Zero-G Velocity Lock**. | **ORBIS** *(Void Tardigrade)* — 4-way surface-orbit + Zero-G Drift · **Void Aegis** *(Antigrav × Shield: full-body force field reflecting shots along cursor + active directional pulse)*. | **ATLAS** *(Hercules Beetle)* — Heavy Flux-Flip Grav-Pulse + ceiling slam · **Grav-Scatter** *(Antigrav × Shotgun)*. |
| **5** | **Phase-Blink** | **Phase Thorax:** 360° cursor blink with i-frames, ghost pass-through barriers, diagonal **Slope Wave-Dash**. | **MANTIX** *(Stalker Mantis)* — 2 Blink charges; slice-through refunds charge · **Phase-Blade** *(Phase-Blink × Sword)*. | **CICADA** *(Echo Cicada)* — Taunting Chitin Husk decoy (detonate/snap-back) · **Echo-Slicer** *(Phase-Blink × Ricochet Disc)*. |
| **6** | **Recoil-Lance** | **Piston Lance:** Directional kinetic blast opposite cursor; near surfaces triggers **`1.45×` Surface Super-Pogo**. | **FLINT** *(Click-Beetle)* — 2 Piston charges; stacking Super-Pogo bounce multiplier · **Kick-Blaster** *(Recoil-Lance × Shotgun)*. | **HOPPER** *(Star Locust)* — Charged hydraulic catapult & stomp · **Thunder-Spike** *(Recoil-Lance × Lightning)*. |
| **7** | **Sub-Drill** | **Chitin Drill:** Terrain swim toward cursor on fuel, **Apex Breach**, `100%`-speed barrier shatter + 6 shrapnel. | **TALPA** *(Mole-Cricket)* — Deep tunnel steering, thin-wall drills, breach shrapnel · **Auger Ripper** *(Sub-Drill × Saw Ring)*. | **MYRMA** *(Antlion)* — Shallow surface-skim funneling swarms inward · **Breach Bulwark** *(Sub-Drill × Shield)*. |
| **8** | **Ion Thruster** | **Ion Thruster:** Cursor fuel jet (works from standstill) + `0%`-fuel **Overburn Pop**. | **SKIMMER** *(Water-Strider — Ion Hoverboard)* — 6px hover skim, slope tricks refill fuel · **Ion Carbine** *(Ion Thruster × Sniper)*. | **PYROX** *(Bombardier Beetle)* — Twin-nozzle plasma exhaust wake + Overburn blast · **Afterburn Mortar** *(Ion Thruster × Mortar)*. |

---

## 4. Loadout, Progression & Synergy System (`3 + 3 + 1`)

### Slot Budget Summary

| Category | Slots | Level Cap | Acquisition | Notes |
| :--- | :---: | :---: | :--- | :--- |
| **Core Skill-Shot Weapon + Native Mobility** | `1` *(Locked)* | `Lv. 1–5` *(weapon)* | Starting character | Manual `LMB` 360° detached-arm skill shot (`Mobility × Auto-Weapon`). Levels up & forms Synergies. *(No shooting while ball-rolling.)* |
| **Auto-Fire Weapons** | `2` *(Drafted)* | `Lv. 1–5` | XP Level-Ups | `3` total weapon slots (`1 Core + 2 Auto`). Drawn from **8 Base Auto-Weapons** (No-Duplicate rule). |
| **Modules** | `3` | `Lv. 1–5` | XP Level-Ups | Drawn from **8 Base Modules**. Global stat passives & Synergy catalysts. **Never consumed.** |
| **Aux Mobility Gear** | `1` *(Swappable)* | Fixed *(boosted via Augments)* | Mobility Pods / Pickups | Cursor-aimed `RMB`/`Shift` gear from **8 Base Aux Gears** (No-Duplicate rule). Does **not** level up directly. |
| **Synergies** | *(Dynamic)* | `Lv. 1–3` | Unlock at `Lv. 2+` pair or Elite Pod | Additive non-destructive combos. Wild names reserved for Synergies & Core Weapons. |
| **Augments** | `∞` *(Stackable)* | Uncapped | Chests, POIs, Secrets, Bosses | **Plain, unnamed stat boosts ONLY** (including Aux-Mobility boosts). **Rare Augments** (secrets) = bigger single-box bonus. |

### The 8 Base Auto-Weapons *(Plain Archetype Names, Slots 2–3, `Lv. 1–5`)*
*Flat unguided horizontal projectiles and static behind-the-player ground puddles are intentionally excluded because slopes and high horizontal speed cause them to miss.*

| # | Auto-Weapon | Role | Automatic Behavior & Speed/Terrain Fit |
| :-: | :--- | :--- | :--- |
| **1** | **Sword** | Close Cleave | Auto-sweeps wide plasma-blade arcs around travel/facing vector; slices bugs cleanly in half. |
| **2** | **Sniper** | Precision Pierce | Auto-locks high-priority/lined-up targets with a piercing hyper-velocity rail beam; bisects lines. |
| **3** | **Saw Ring** | Orbital Shred | Spinning orbital buzzsaws around player; RPM and orbit radius scale with `|gsp|`. |
| **4** | **Ricochet Disc** | Terrain Bank-Shot | Velocity-inheriting spinning discs bouncing off slopes, walls, ceilings, and loops; bonus discs per distance rolled. |
| **5** | **Lightning** | Sky-Strike / Chain | Vertical plasma arcs striking anywhere on screen; airtime banks extra bolts released on landing. |
| **6** | **Shotgun** | Close Cone Burst | Heavy close-range cone of hot armor-piercing shrapnel; explodes swarms into guts & ichor. |
| **7** | **Mortar** | Arcing Ordnance | Gravity-arcing explosive shells lobbed over hills into bowls, splitting into cluster detonations. |
| **8** | **Shield** | Defensive / Reflect | Orbiting kinetic buckler that blocks & reflects enemy shots, bashes bugs on contact (speed-scaled), and pulses a shockwave when absorbing hits. |

### The 8 Base Modules *(Plain Archetype Names, Slots 1–3, `Lv. 1–5`, Never Consumed)*

| # | Module | Core Stat Identity (`Lv. 1–5`) | Synergy Catalyst Flavor |
| :-: | :--- | :--- | :--- |
| **1** | **Plating** | `+Armor`, `+Max Barrier`, faster Barrier regen (`0%` speed loss on Barrier hits). | Projectile shredding, armored cleave, shield-break shockwaves. |
| **2** | **Thruster** | `+Move Speed`, faster Roll/Aux charge rate, higher **Odometer Haste** multiplier. | Mach splits, boost trails, speed-to-damage/crit chains. |
| **3** | **Siphon** | `+Max HP`, `+Lifesteal`, `+Pickup Radius`, HP regen while moving fast. | Healing bio-sparks, overheal bolts, gore-drain vacuum bursts. |
| **4** | **Overclock** | `+Attack Speed`, `-Cooldown`, faster `LMB` skill-shot charge & rechamber. | Double-slashes, barrage bursts, rapid cycling. |
| **5** | **Optics** | `+Crit Chance`, `+Crit Damage`, skill-shot/weakspot multiplier *(>100% crit scales crit dmg)*. | Guaranteed bisection crits, sniper/sword executions. |
| **6** | **Payload** | `+Damage`, `+Weapon Size / Area / Cleave Width / Blast Radius`. | Giant Saw Rings, huge Sword arcs, colossal Mortar craters, mega Shield domes. |
| **7** | **Splitter** | `+Projectile / Strike Count`, `+Pierce`, `+Bounce`. | Splitting Discs, twin Sniper beams, multi-cluster Mortars, extra lightning chains. |
| **8** | **Volatile** | On-kill / heavy-hit **Gore Detonation** chance & blast damage (corpse-pop + ichor splash). | Chain-exploding gut bombs, reactive armor blasts, scorched ichor trails. |

### Synergy System & Initial Examples (`Lv. 1 → Lv. 3`)
*(Full expanded Synergy matrix across all `8 Aux × 8 Auto-Weapons × 8 Modules × 16 Core Weapons` is TBD; below are the initial vertical-slice reference examples.)*

- **Unlock Rule:** When any two compatible pieces **both reach `Lv. 2+`**, their **Synergy** unlocks at `Lv. 1` on the next level-up draft or immediately from an Elite Pod chest.
- **Non-Destructive Rule:** Neither paired piece is replaced, merged, or consumed. Both continue leveling independently up to `Lv. 5` alongside the new Synergy.
- **Upgrading (`Lv. 1 → Lv. 3`):** Once unlocked, the Synergy joins the level-up and Elite Pod draft pool for two qualitative upgrades.
- **HUD Signifier:** A glowing connector arc links the two paired slots so active Synergies read at a glance.

| Paired Pieces | Synergy Name | Lv. 1 Effect (Unlock) | Lv. 2 Effect | Lv. 3 Effect |
| :--- | :--- | :--- | :--- | :--- |
| **Curl-Roll + Plating** | **Meteor Shell** | Rolling at Overdrive/Mach leaves a superheated trail and restores `+6` Barrier per roll kill. | Cleaves straight through armored enemies without slowing down. | Landing a Drop-Curl at Mach speed detonates a wide seismic shockwave. |
| **Pulse Grapple + Saw Ring** | **Buzz-Tether** | Active grapple cable becomes an electrified saw-line slicing enemies it crosses. | Releasing Grapple fires a heavy piercing Saw along your launch vector. | Peak swing speed doubles Saw Ring RPM and radius for `2.5s`. |
| **Chitin Glider + Lightning** | **Storm Glider** | Gliding continuously rains vertical bolts onto enemies beneath you. | Glider bolts chain to `2` additional nearby targets. | Diving from a glide into terrain discharges a wide storm nova. |
| **Mag-Flux Core + Ricochet Disc** | **Gravity Blender** | Flipping gravity yanks nearby discs and light enemies along the new gravity vector. | Affected discs split into `1` extra mini-disc on flip. | Hard-landing back onto a floor/ceiling sends out a radial impact wave. |
| **Saw Ring + Plating** | **Projectile Shredder** | Orbiting saws destroy small incoming enemy projectiles on contact. | Destroyed projectiles reflect outward as piercing shards. | Breaking your Barrier bursts a spinning blade ring outward (`360°`). |
| **Ricochet Disc + Thruster** | **Split-Disc Overdrive** | At Mach speed, discs split into `2` mini-discs on their first slope/wall bounce. | Discs gain `+2` enemy pierce while moving fast. | Split discs leave brief velocity burn trails along surfaces. |
| **Lightning + Siphon** | **Storm Siphon** | Bolts pull healing bio-sparks back to you (`+2 HP` per spark). | Bolts gain `+2` chain bounces between dense clusters. | Overhealing beyond max HP discharges bonus random bolts nearby. |

### Augments (Plain, Unnamed Stat Boosts Only — Normal & Rare)
Dropped by **Supply Capsules / Chests**, **POIs**, **Secret Areas**, and **Bosses**. Displayed on the bottom HUD strip strictly as compact stat icons + stacked values (`+30% DMG`, `+2 JUMPS`, etc.)—**never given individual item names**.
- **Aux-Boosting Augments:** Augments can also grant flat/percentage boosts to your equipped **Aux Mobility Gear** (range, fuel, cooldown, recharge, blast power).
- **Rare Augments (Secret Area Reward):** Grant a **bigger stat bonus from a single box** (still plain unnamed stat boosts).

| Augment Stat | Per Stack (Normal) | Stacking Rule | Cap / Notes |
| :--- | :---: | :--- | :--- |
| **Damage** | `+10%` | Linear | Applies globally to Weapons, Core Skill Shots, contact, and Synergies. |
| **Attack Speed** | `+12%` | Linear | Stacks multiplicatively with Odometer Haste. |
| **Move Speed** | `+10%` | Linear | Raises `topRunSpeed` & soft roll acceleration. |
| **Max HP** | `+20` | Linear | Immediately heals `+20` on pickup. |
| **Armor** | `+8` | Hyperbolic | `DR = armor / (armor + 100)` (never reaches `100%`). |
| **Max Barrier** | `+15` | Linear | Fast-regenerating shield layer protecting momentum (`0%` speed loss on hit). |
| **Lifesteal** | `+5%` | Hyperbolic | `eff = 1 - 1 / (1 + 0.05 * stacks)` chance/ratio on hit & kill. |
| **Crit Chance** | `+8%` | Linear | Default crit multiplier `2.0×`; excess `>100%` scales crit damage. |
| **Air Jump** | `+1` | Linear | Extra mid-air jump charge; refreshes on ground contact or bounce kill. |
| **Pickup Range** | `+20%` | Linear | Scales base magnet radius before speed-tier multiplier. |
| **Aux Mobility Stat** | *Scaled* | Linear | Boosts Aux fuel/range/cooldown/power (since Aux Gear does not level up directly). |

### Core Combat & Economy Formulas
- **Odometer Haste:** Weapon cooldown timers advance at `effectiveDt = dt * (1 + clamp(speedRatio, 0, 1.6) * 0.75 * thrusterMult)`.
- **Velocity-Compensated XP Pull:** Bio-Shards do a `70ms` reverse hop on entering magnet range, then chase at `pullSpeed = max(260, playerSpeed * 1.65 + accel * elapsed)` so high-speed rolls create a trailing comet ribbon instead of outrunning loot.
- **XP Pickup Audio:** Ascending pentatonic pitch ladder (`+4%` pitch per shard, resets after `300ms` silence); throttle hit-tick SFX to 1 trigger per `35–50ms` per channel.
- **Armor Damage Reduction:** `damageTaken = rawDamage * (100 / (100 + armor))`.
- **Proc Coefficients & Anti-Loop Rule:**
  - Every damage source carries `proc_coeff` (`0.0–1.0`) and a `proc_chain_mask` bitmask of already-fired Synergy/proc IDs so any given proc triggers **at most once per chain** (zero infinite loops).

---

## 5. Stage Architecture, POIs, Enemies & Boss

### 3-Level Run Structure (~15–20 Minutes Total, 6 Stage Blueprints)
- **Pool & Selection:** 3 levels per run, **2 distinct stages per level** (6 total stage blueprints), randomly picking **1 of 2** per level. Run **ends cleanly** after Level 3.
- **Wrapping by Level:**
  - **Level 1:** **Horizontal wrap** *(designed with much more vertical movement than classic 2D Sonic)*.
  - **Level 2:** **Vertical wrap**.
  - **Level 3:** **No wrap** *(structural identity is TBD)*.
- **Stage Contrast & Mobility Parity:** Stage A vs. Stage B within each level play noticeably differently. Every stage must feel satisfying across all 8 movement archetypes.
- **Sockets vs. Fixed Authored Layout:**
  - **Randomized via sockets:** Player spawn, teleporter location, chests, and POIs.
  - **Fixed / authored:** Core terrain splines, Destructible Environmental Barriers, and **stage-specific** toys/hazards.
- **Pits & Fall Punishment:** Map-dependent (earlier maps deal damage and bounce you back out rather than instant death).
- **Multi-Solution Secrets:** **2–4 secret pockets** per stage gated to compatible subsets of bugs/mobility verbs, rewarding **Rare Augments** (bigger single-box stat bonus).
- **Themes:** Specific per-stage art themes are TBD.

### Stage Flow, AI Director & Boss Rules
- **Stage Timer & Escalation:** Continuously scales mob difficulty over time, triggers a **halfway sub-boss spawn**, and triggers the endless **Void Swarm** at `0:00`.
- **Teleporter & Whole-Stage Boss:** Player **interacts (`E`/`F`) with the teleporter** whenever ready to summon the **stage boss**, which **scales with elapsed time** (earlier = lower-scaled but still tough; you must out-scale the clock). The boss is fought **across the entire stage**. Defeating the boss unlocks the teleporter exit to the next level (or ends the run after Level 3).
- **Credit-Based AI Director:** Accumulates a regenerating credit wallet (scaling with Difficulty) and spends it in bursts (clusters of fodder or heavy/Elite packs).

### Initial Reference Enemy Roster *(Placeholder Vertical-Slice Examples — Full Roster TBD)*

| Enemy | Silhouette / Role | Counterplay & Speed Interaction |
| :--- | :--- | :--- |
| **Mite Swarmer** | Tiny, dense ground fodder (pools in Valley Bowl). | Cleaved cleanly in ball-form; primary XP & Barrier-on-kill fuel. |
| **Void Gnat** | Small erratic flyer hovering mid/high lanes. | Pressures air routes; cleanly deleted by Arc Relay & airborne ricochets. |
| **Armored Beetle** | Heavy ground charger with high-contrast shell + wind-up telegraph. | Deflects un-synergized rolls (preserving speed magnitude); pierced once **Meteor Shell Lv. 2** is online. |
| **Acid Grub** | Medium ranged lobber firing slow, clearly glowing arc projectiles. | Forces lane switches/jumps; shots erased by **Projectile Shredder**. |
| **Elite: Solar** | Burning tint + fiery surface trail. | Drops high Scrap + Elite Pod roll. Trails deter lazy backtracking. |
| **Elite: Voltaic** | Blue aura + regenerating shield layer. | Priority target; drops Elite Pod roll & high XP cluster. |

### Stage Boss — **Mantis Mech** *(Warp Gate Encounter)*
Sized large enough to dominate the Warp Gate ramp arena with clear wind-up glows and audio cues:
1. **Twin Scythe Sweep:** Wide horizontal slash across the floor tier—telegraphed `0.7s` glow; jump to high-road catwalk or roll over via quarter-pipe.
2. **Orbital Leap Slam:** Jumps high and slams onto the player's last predicted spot with a ground shockwave—dodge laterally at Overdrive speed, then punish with Drop-Curl or Grapple release.
3. **Shard Fan Barrage:** Fires a spaced radial spread of bright energy bolts—creates weaving gaps for Glider/Antigrav and feeds **Projectile Shredder** if owned.

---

## 6. UI, Readability & Audio-Visual Spec

### Visual Hierarchy (Readable at Mach Speed)
- **Background:** Desaturated deep-space starfield, distant asteroid belts, and faint glass dome framing.
- **Terrain:** High-contrast bright top-edge trim (`3–4px`) along all walkable slopes, loops, and one-way catwalks.
- **Additive VFX Layer:** Weapon trails, discs, arcs, and explosions render *behind* the player outline so screen melt never hides the character.
- **Player Silhouette:** Bright, high-contrast core + crisp outline + color-coded Flow Tier aura (`White` Cruise → `Amber` Overdrive → `Cyan-White` Mach).
- **Enemies & Damage Numbers:** Thin local HP bars only on *damaged* enemies. Floating numbers: white (normal), yellow (crit/Mach), cyan (Synergy proc).

### HUD Layout (Minimal, Zero Clutter)
- **Top-Left:** Classic **HP bar** + regenerating **Barrier overlay** + compact Flow Tier pip bar.
- **Top-Center / Top-Right:** Stage Clock (`6:00` countdown -> `VOID SWARM` flash at `0:00`), Difficulty badge, Scrap counter, discovered POI edge-arrow markers.
- **Bottom-Center:**
  - `[Species Kit Lv]` + `[Aux Mobility Gear Lv + CD Ring]`
  - `3 Weapon Slots [Lv]` above `3 Module Slots [Lv]`
  - Glowing **connector arcs** between paired slots displaying active **Synergy Lv (1–3)** badges.
- **Bottom Strip:** Compact horizontal row of **Augment** plain stat-boost icons with stack counters (`DMG +30%`, `SPD +20%`, `AIR +1`, etc.).

### Audio Juice
- Rising harmonic pitch ladder on Bio-Shard pickup ribbons (pentatonic scale).
- Subtle continuous wind/shell hum pitching up smoothly across Cruise → Overdrive → Mach.
- Heavy bass thump + brief `25ms` target-only hitstop on Drop-Curl slams, Armored breaks, Capsule smashes, and Synergy unlocks.
- **Polyphony Throttle:** Cap per-channel hit-tick sounds at 1 trigger per `35–50ms` to avoid clipping during dense waves.

---

## 7. Vertical Slice Data Model & Build Milestones

### Engine-Agnostic Core Schemas (Pseudocode)

```ts
interface PlayerPhysicsState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  groundSpeed: number;
  surfaceAngle: number;       // tangent angle theta (radians)
  normal: { x: number; y: number };
  state: 'GroundedRun' | 'GroundedRoll' | 'SpinRevCharge' | 'Airborne';
  loopLayer: 'Default' | 'LayerA' | 'LayerB';
  gravitySign: 1 | -1;        // flipped by Antigrav Aux Gear
  coyoteTimer: number;
  jumpBufferTimer: number;
  airJumpsLeft: number;
  flowTier: 'Cruise' | 'Overdrive' | 'Mach';
  flowGraceTimer: number;     // 2.0s decay grace
  invulnTimer: number;        // 0.85s after HP damage
}

interface SlotItem {
  id: string;
  kind: 'Species' | 'AuxGear' | 'Weapon' | 'Module';
  level: number;              // 1..5
  cooldownTimer?: number;
}

interface ActiveSynergy {
  id: string;
  pairA: string;
  pairB: string;
  level: number;              // 1..3
}

interface AugmentStats {
  damagePct: number;          // +0.10 per stack
  attackSpeedPct: number;     // +0.12 per stack
  moveSpeedPct: number;       // +0.10 per stack
  maxHpFlat: number;          // +20 per stack
  armorFlat: number;          // +8 per stack (hyperbolic DR)
  maxBarrierFlat: number;     // +15 per stack
  lifestealStacks: number;    // hyperbolic
  critChancePct: number;      // +0.08 per stack
  extraAirJumps: number;      // +1 per stack
  pickupRangePct: number;     // +0.20 per stack
}

interface DamageEvent {
  amount: number;
  sourceId: string;
  procCoeff: number;          // 0.0..1.0
  procChainMask: number;      // bitmask preventing infinite loops
  isCrit: boolean;
}

interface DirectorState {
  stageClockRemaining: number; // starts at 360s (6:00)
  difficultyCoeff: number;     // scales with time + Swarm Beacons
  creditWallet: number;
  burstCooldown: number;
  voidSwarmActive: boolean;
  warpGateState: 'Idle' | 'Charging' | 'Ready';
  warpGateCharge: number;      // 0..1
}
```

### 4 Incremental Vertical Slice Milestones

1. **M1 — Physics & Flow Sandbox**
   - Bake `6,400px` wrapping polyline Bio-Dome (valley bowl, undulating mid hills, 1× 360° two-layer loop, 2× quarter-pipes, high-road one-way catwalks).
   - Implement `PlayerPhysicsState` solver, PIL-0 (`Curl-Roll`, `Spin-Rev`, `Drop-Curl`), Flow Gauge, dynamic zoom/look-ahead camera, and debug speed overlay.
   - *Exit test:* Rolling downhill into the 360° loop, launching up a quarter-pipe, and Drop-Curling back into the bowl feels effortlessly crisp.
2. **M2 — Combat, XP & AI Director**
   - Add 3 Weapons (`Saw Ring`, `Ricochet Discs`, `Arc Relay`), 3 Modules (`Plating`, `Thruster`, `Siphon`), Odometer Haste, `proc_coeff` + `proc_chain_mask`, velocity-compensated XP trail, level-up draft cards, HP/Barrier/Armor math, and Credit-Based AI Director with 4 enemy archetypes + 2 Elites.
   - *Exit test:* Clearing valley swarms at Mach speed feels rewarding, Barriers preserve velocity on hit, and level-up cadence hits early spikes naturally.
3. **M3 — POIs, Aux Mobility & Synergies**
   - Add Breakable Pods, Smash-Capsules, Kinetic Dynamos, Swarm Beacons, Magnet Relay, plain-stat **Augments**, all 3 **Aux Mobility Gears** (`Grapple`, `Glider`, `Antigrav`), and all 7 **Synergies (`Lv. 1–3`)** with HUD connector arcs.
   - *Exit test:* Every `Shift` gear dramatically alters traversal, and unlocking/leveling at least 2 Synergies changes both visuals and build power cleanly without removing base pieces.
4. **M4 — Warp Gate Boss, Void Swarm & Polish**
   - Add **Mantis Mech** boss encounter in the Warp Gate arena (Kinetic Charge `2×` at speed), `0:00` **Void Swarm**, run summary/restart loop, pentatonic shard audio, polyphony-throttled hit ticks, and visual polish.
   - *Exit test:* Complete 6-minute run plays start-to-finish with clear tension between greed (Swarm Beacons / Capsules) and pulling the Warp Gate before the Void Swarm arrives.
