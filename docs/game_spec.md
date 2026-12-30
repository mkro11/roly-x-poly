> **NOTICE:** This document is a historical/older spec and may contain stale details.
> [`docs/LOCKED_DECISIONS.md`](LOCKED_DECISIONS.md) is the single source of truth and **supersedes** any conflicting details below.
> Do not implement older conflicting sections without checking `docs/LOCKED_DECISIONS.md` first.

# ROLY X POLY: Game Design & Core Movement Specification

> **Game Title:** **ROLY X POLY** — 2D Momentum-Platformer × Horde-Survivor Roguelike (*Bugs in Space*)
> **Flagship Protagonist:** **ROLY** (Armored Pillbug — 1 of 16 playable space-bugs across 8 mobility archetypes)
> **Current Milestone:** Movement Lock-In Gym (ROLY + all 8 Base Mobility Archetypes + Destructible Environmental Barriers + 4-Tier Speed Architecture)

---

## 1. High Concept & Pillars

### Elevator Pitch
You are **ROLY** (or any of 16 space-faring insect archetypes) dropped into wrapping orbital ring stages crawling with alien swarms. Carve slopes, quarter-pipes, and 360° glass hull loops to climb a 4-tier velocity ladder, plow straight through swarms and destructible bulkheads at Hyper-Speed, and pair your Species Kit with a distinct **Aux Mobility Gear** to chain effortless movement into deep, high-ceiling survival techs.

### Reference DNA Breakdown

| Reference Game | Core Ingredient Retained | Adaptation for This Game |
| :--- | :--- | :--- |
| **2D Sonic** | Scalar `groundSpeed`, asymmetric slope physics (`2.5×` downhill roll), 360° loops, quarter-pipes, Drop-Curl, High/Low Road layout | **Never stall momentum:** Rolling cleaves killed fodder (target-only hitstop). HP hits apply a mild `-15%` speed tax with no knockback pinball; Shields/Barriers absorb hits with `0%` speed loss. |
| **Vampire Survivors** | Effortless auto-fire, magnetic XP trails with ascending pitch cascades, level-up drafts, screen-clearing chaos | **Speed fuels weapons:** Odometer Haste accelerates cooldowns with velocity, XP pull speed always outpaces max player speed, and paired pieces unlock additive, upgradeable **Synergies (`Lv. 1–3`)** instead of replacing items. |
| **Megabonk** | Slope-sliding/jump-preserving movement tech, scattered map POIs, greed shrines, Boss Portal timing, `0:00` endless swarm | **Zero-stop POIs:** Stand-still circles are replaced by **Kinetic Dynamos** (half-pipe/bowl charge zones) and **Supply Capsules** (crack open on high-speed impact). Uncapped pickups are kept strictly plain stat boosts (**Augments**). |
| **Risk of Rain 1** | Multi-tier 2D readability, escalating difficulty timer, credit-based AI Director, Scrap-to-Capsule economy, `proc_coeff` + `proc_chain_mask` | **Wrapping Bio-Dome stage** eliminates dead-end walls; the **Warp Gate** sits in a wide multi-tier ramp arena so boss fights stay fast and airborne. |

### Tone & Naming Guardrails
- **Setting:** A damaged orbital terrarium / asteroid bio-dome drifting through deep space—curving glass hull rings (natural 360° loops), mossy titanium half-pipes, glowing nectar conduits, and desaturated starfield parallax behind crisp, high-contrast terrain trim.
- **Tone:** Clean pulp sci-fi meets tactile entomology. Playfulness comes from **absurd velocity, physics chains, and screen-wide combos**—never from internet memes, gag references, or cutesy bug-anatomy puns.
- **Strict Terminology:** Every progression object falls into one of six exact categories:
  1. **Species Kit** (`1`, locked per bug, `Lv. 1–5`)
  2. **Aux Mobility Gear** (`1`, swappable active gadget on `Shift` / `RMB`, `Lv. 1–5`)
  3. **Weapons** (`3`, auto-firing arsenal, `Lv. 1–5`)
  4. **Modules** (`3`, global passives & Synergy catalysts, `Lv. 1–5`, never consumed)
  5. **Synergies** (`Lv. 1–3`, additive combo effects layered onto two compatible `Lv. 2+` pieces without replacing either)
  6. **Augments** (`∞` stackable pickups, **plain unnamed stat boosts only**—never named items)

---

## 2. Core Gameplay Loop

### A. 15-Second Micro-Loop ("The Flow Engine")

```mermaid
flowchart LR
    A["Build Speed (Downhill Roll / Drop-Curl / Loop)"] --> B["Cleave & Fuel (Shell Impact + Odometer Haste)"]
    B --> C["Vacuum & Draft (Speed-Scaled XP Trail -> Levels)"]
    C --> D["Launch & Route (High Road POIs / Kinetic Dynamos)"]
    D --> A
```

1. **Build Speed:** Curl downhill, chain a **Drop-Curl** (hold `Space` airborne -> burst on landing), or launch off quarter-pipes to climb the **Flow Gauge**.
2. **Cleave & Fuel:** Plowing through fodder in ball-form deals speed-scaled contact damage (`proc_coeff = 1.0`), triggers on-hit/on-kill procs, and ticks auto-weapon cooldowns faster via **Odometer Haste**.
3. **Vacuum & Draft:** High speed widens your magnet radius; Bio-Shards whip behind you in a comet tail with an ascending pentatonic pickup arpeggio, feeding quick XP drafts for **Species Kit**, **Aux Mobility Gear**, **Weapons**, **Modules**, and **Synergies**.
4. **Launch & Route:** Use quarter-pipes and 360° loops to vault from the enemy-dense **Low Road (Valley Bowl)** up to the **High Road (Catwalks & Loops)** to smash **Pods**, crack **Supply Capsules**, hit **Swarm Beacons**, and pump **Kinetic Dynamos**.

### B. 6-Minute Macro-Loop (Tension & Climax)

```mermaid
flowchart LR
    A["0:00 - 2:30: Route & Ramp (Fast Levels, Smash Pods, Capsules)"] --> B["2:30 - 5:00: Synergy Spike & Portal Timing (Lv. 2+ Pairs, Greed Beacons)"]
    B --> C["Warp Gate Pull (Boss + Director Surge in Multi-Tier Arena)"]
    C --> D{"Stage Clock at 0:00?"}
    D -- "No" --> E["Clear Boss & Exit -> Stage 2 / Endless Loop"]
    D -- "Yes" --> F["Void Swarm Climax (Dual-Direction Endless Ghosts)"]
    F --> E
```

### C. Flow Gauge (3 Momentum Tiers)
A buffered `speedRatio` (`|speed| / topRunSpeed`) with a **`2.0s` decay grace** after slowing down so brief turns, landings, or jump arcs never unfairly dump your tier.

| Flow Tier | Speed Threshold | Odometer Haste | Contact & Visual Feedback |
| :--- | :--- | :--- | :--- |
| **Cruise** | `< 1.0× topRunSpeed` | `1.00× – 1.25×` | Standard trail; roll damages fodder cleanly. |
| **Overdrive** | `1.0× – 1.6× topRunSpeed` | `1.25× – 1.60×` | Bright amber shell trail, soft wind hum, `+25%` magnet radius. |
| **Mach** | `>= 1.6× topRunSpeed` | `1.60× – 2.20×` | White-hot slipstream ring, full camera zoom-out (`0.72×`), `+60%` magnet radius, `+15%` proc coefficient bonus, rolling cleaves light armor without slowing. |

---

## 3. Controls, Camera & 2D Momentum Physics Spec (MVP)

### Control Map (Zero Aiming — 4 Inputs)

| Input | Action | Notes |
| :--- | :--- | :--- |
| `A` / `D` (Left / Right) | Move / Air Steer | Full air control at all times (classic roll-jump air lock is **removed**). |
| `Space` (Jump) | Jump / **Hold in Air = Drop-Curl** | Variable jump height (release early to cut `vy`). Holding in air primes Roly-Poly **Drop-Curl**; landing fires an instant rolling speed burst. |
| `S` (Down) | **Curl-Roll / Spin-Rev** | Moving: tucks into armored ball-form. Stationary/slow: `S` + tap `Space` revs and releases **Spin-Rev** burst. Drop-through on one-way catwalks when unrolled and tapping `Space`. |
| `Shift` / `RMB` | **Aux Mobility Gear** | Fires equipped gadget (`Grapple`, `Glider`, or `Antigrav`). |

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
- **No-Duplicate Loot Rule:** Each character's Species Kit owns one of the 8 archetypes (deep body/passive tech tree); their single Mouse-Aimed **Aux Mobility Gear** slot never rolls their own archetype's base item, guaranteeing every loadout pairs two distinct movement verbs.
- **Destructible Environmental Barriers:** Cracked crystal/chitin bulkheads and breakable slabs act as solid walls/floors (wall-slideable) to slow movement, while specific mobility tools interact asymmetrically:
  - **Phase-Blink (`Phase Thorax`):** Phases through cleanly with **0% speed loss** without destroying the barrier.
  - **High-Speed Roll (`ROLY` / `Gyro-Shell` `>= 6.8 px/f` or Dive-Curl):** Smashes & destroys the barrier, retaining `~80%` speed (slight tactile slowdown).
  - **Sub-Drill (`Chitin Drill`):** Destroys the barrier while keeping **100% momentum** and blasting forward **shrapnel projectiles** that damage enemies behind it.

### Locked 8-Archetype / 16-Character Roster

| # | Mobility Archetype | Base Aux Mobility Gear *(Mouse + LMB Core Verb)* | Character A *(Species Twist)* | Character B *(Species Twist)* |
| :-: | :--- | :--- | :--- | :--- |
| **1** | **Ball / Roll** | **Gyro-Shell:** Slope-conserving ball-roll + basic Tuck-Burst. *(Hidden for ROLY/DUNGER.)* | **ROLY** *(Armored Pillbug)* — Replaces Slide permanently; Active Carapace Drive, Spin-Rev, Drop-Curl, Meteor Dive-Curl + Shell Bounce, Wall-Ricochet, Mach armor graze. | **DUNGER** *(Orbital Scarab)* — Always rolls a growing kinetic slag-orb; rides it for crush momentum or kick-launches it along cursor to bowl swarms & bounce. |
| **2** | **Grapple / Tether** | **Pulse Grapple:** Always-fire physical projectile hook; latches mid-flight on any surface/anchor (`SWING` overhead / `ZIP`-Pull ground/low); retracts cleanly on miss. | **WEAVER** *(Orb-Spider)* — Zero-CD Quick-Chain on Mach release, free wall/ceiling cling & run, 1 temporary midair silk anchor. | **SCOURGE** *(Whip-Scorpion)* — Latches onto enemies & bosses too; tap to yank light bugs in, hold to Zip-Slam straight through targets. |
| **3** | **Glide / Flight** | **Chitin Glider:** Hold LMB airborne for mouse-pitched Dive-Charge → **Swoop-Snap** lift bonus + cursor-behind **Air-Brake Flare** stall. | **SOLARIS** *(Comet Moth)* — 2× Powered Wing-Snaps (reset on Swoop/graze) + Super-Lift thermal arcs climbing higher than entry height. | **VESPA** *(Strike Wasp)* — 360° Hover-Strafe skirmishing + missile-speed cursor Dart-Dive with auto-ricochet off targets. |
| **4** | **Antigrav / Flux** | **Mag-Flux Core:** **Tap LMB** = Instant Flux Flip (`+1` ↔ `-1` with crisp velocity cancel/impulse) · **Hold LMB** midair = **Zero-G Velocity Lock** (rechargeable flux gauge). | **ORBIS** *(Void Tardigrade)* — 4-Way Surface-Orbit gravity (snaps onto walls too, 360° island loops) + extended cursor-steered Zero-G Drift. | **ATLAS** *(Hercules Beetle)* — Massive Flux-Flip impulse with radial Grav-Pulse (lifts ground bugs) + ceiling-to-floor slam shockwaves. |
| **5** | **Phase-Blink** | **Phase Thorax:** 360° cursor blink with brief i-frames, ghost pass-through Destructible Barriers, + diagonal down-forward **Slope Wave-Dash** into Hyper-Speed. | **MANTIX** *(Stalker Mantis)* — 2 Blink Charges; phasing through enemies slices & instantly refunds a charge. | **CICADA** *(Echo Cicada)* — Leaves a taunting Chitin Husk decoy on blink; re-trigger to detonate or snap-back with stored speed. |
| **6** | **Recoil-Lance** | **Piston Lance:** Fires directional kinetic blast **opposite** cursor; firing near any surface/barrier triggers **1.5× Surface Super-Pogo** + fast recharge. | **FLINT** *(Click-Beetle)* — 2 Piston Charges; consecutive Super-Pogos stack a bounce-speed multiplier with spring shockwaves. | **HOPPER** *(Star Locust)* — Hold-to-charge hydraulic legs while moving/wall-sliding for a single colossal directional catapult & stomp. |
| **7** | **Sub-Drill** | **Chitin Drill:** Hold LMB near/into solid terrain to swim underground toward cursor on recharging fuel; **Apex Breach** launches at Hyper-Speed; shatters Destructible Barriers at 100% speed + forward shrapnel. | **TALPA** *(Mole-Cricket)* — Deep fuel tank, crisp deep-tunnel steering, shrapnel eruption breaches, drills through thin walls/pillars. | **MYRMA** *(Antlion)* — High-speed shallow surface-skimming funnels nearby ground bugs inward before erupting beneath them. |
| **8** | **Ion Thruster** | **Ion Thruster:** Hold LMB to burn fast-recharging fuel pushing directly along cursor (works from standstill) + **Overburn Pop** burst on final fuel. | **SKIMMER** *(Space Water-Strider — **Ion Hoverboard**)* — Surfs 6px above terrain (zero uphill drag, skims hazards/low bugs), aerial board carves, refills fuel via slope tricks & Clean Catches. | **PYROX** *(Bombardier Beetle)* — Heavy twin-nozzle Afterburner leaving a scorching plasma exhaust wake + 0%-fuel Overburn rocket detonation. |

---

## 4. Loadout, Progression & Synergy System

### Slot Budget Summary

| Category | Slots | Level Cap | Acquisition | Notes |
| :--- | :---: | :---: | :--- | :--- |
| **Species Kit** | `1` *(Locked)* | `Lv. 1–5` | Starting character | Native movement verb + contact attack. Can form Synergies. |
| **Aux Mobility Gear** | `1` *(Swappable)* | `Lv. 1–5` | Mobility Pods / Level-Ups | Mouse-aimed active gear on `LMB` (never duplicates own species archetype). Can form Synergies. |
| **Weapons** | `3` | `Lv. 1–5` | XP Level-Ups *(1 starter + 2 drafted)* | Auto-firing weapons optimized for 2D slopes & speed. |
| **Modules** | `3` | `Lv. 1–5` | XP Level-Ups | Global stat passives & Synergy catalysts. **Never consumed.** |
| **Synergies** | *(Dynamic)* | `Lv. 1–3` | Unlock at `Lv. 2+` pair or Elite Pod | Additive combo layer. Neither paired piece is replaced or lost. |
| **Augments** | `∞` *(Stackable)* | Uncapped | Supply Capsules, Kinetic Dynamos, Bosses | **Plain, unnamed stat boosts ONLY.** |

### Species Kit Example (`Lv. 1–5`)

| Species Kit | Role | Lv. 1 Base | Lv. 2–5 Progression Highlights |
| :--- | :--- | :--- | :--- |
| **Curl-Roll** *(ROLY — Armored Pillbug)* | High-speed ball-form cleave, Spin-Rev, Drop-Curl, Dive-Curl, Wall-Ricochet | Contact dmg scales with `|gsp|`; `proc_coeff = 1.0` | Increases contact damage scalar, Spin-Rev launch burst, Drop-Curl/Shell-Bounce shockwave width, and Armor while curled. |

### Weapons (`3` Slots, Auto-Firing, `Lv. 1–5`)
*Flat unguided horizontal projectiles and static behind-the-player ground puddles are intentionally excluded because slopes and high horizontal speed cause them to miss.*

| Weapon | Archetype | Momentum Synergy | Lv. 1–5 Scaling |
| :--- | :--- | :--- | :--- |
| **Saw Ring** *(Starter)* | Orbital | Spinning blades orbit player; RPM and orbit radius scale with `|gsp|`. | More blades (`2 → 5`), faster RPM, wider radius, higher damage (`proc_coeff = 0.45`). |
| **Ricochet Discs** | Terrain Bounce | Fast energy discs inherit player velocity and bounce off slopes, floors, ceilings, and loops; fires bonus disc every `300px` rolled. | More discs per volley, extra bounces (`3 → 6`), faster projectile speed (`proc_coeff = 0.5`). |
| **Arc Relay** | Sky-Strike | Vertical plasma arcs strike enemies anywhere on screen; airtime banks extra bolts, and Drop-Curl / hard landings unleash banked bolts. | More targets per volley (`2 → 5`), lower base CD, higher damage & arc width (`proc_coeff = 0.6`). |

### Modules (`3` Slots, Global Passives & Catalysts, `Lv. 1–5`)

| Module | Stat Identity | Lv. 1–5 Per-Level Scaling (Global) |
| :--- | :--- | :--- |
| **Plating Module** | Survivability (Tank / Flow Protection) | `+6 Armor`, `+12 Max Barrier`, faster Barrier regen delay (`-0.3s` per level, min `2.0s`). Barrier absorbs hits with `0%` speed loss. |
| **Thruster Module** | Mobility & Fire-Rate | `+8% topRunSpeed`, `+10%` Spin-Rev / Aux Gear charge rate, `+0.12×` Odometer Haste multiplier. |
| **Siphon Module** | Sustain & Economy | `+15 Max HP`, `+4% Lifesteal` (on kills/crits), `+20%` base Pickup Radius, `+1.5 HP/s` regen while moving above `0.8× topRunSpeed`. |

### Synergy System & Matrix (`Lv. 1 → Lv. 3`)

- **Unlock Rule:** When any two compatible pieces **both reach `Lv. 2+`**, their **Synergy** unlocks at `Lv. 1` on the next level-up draft or immediately from an Elite Pod chest.
- **Non-Destructive Rule:** Neither paired piece is replaced, merged, or consumed. Both continue leveling independently up to `Lv. 5` alongside the new Synergy.
- **Upgrading (`Lv. 1 → Lv. 3`):** Once unlocked, the Synergy joins the level-up and Supply/Elite Pod draft pool for two qualitative upgrades.
- **HUD Signifier:** A glowing connector arc links the two paired slots so active Synergies read at a glance.

| Paired Pieces | Synergy Name | Lv. 1 Effect (Unlock) | Lv. 2 Effect | Lv. 3 Effect |
| :--- | :--- | :--- | :--- | :--- |
| **Curl-Roll + Plating Module** | **Meteor Shell** | Rolling at Overdrive/Mach leaves a superheated trail and restores `+6` Barrier per roll kill. | Cleaves straight through armored enemies without slowing down. | Landing a Drop-Curl at Mach speed detonates a wide seismic shockwave. |
| **Grapple + Saw Ring** | **Buzz-Tether** | Active grapple cable becomes an electrified saw-line slicing enemies it crosses. | Releasing Grapple fires a heavy piercing Saw along your launch vector. | Peak swing speed doubles Saw Ring RPM and radius for `2.5s`. |
| **Glider + Arc Relay** | **Storm Glider** | Gliding continuously rains vertical bolts onto enemies beneath you. | Glider bolts chain to `2` additional nearby targets. | Diving from a glide into terrain discharges a wide storm nova. |
| **Antigrav + Ricochet Discs** | **Gravity Blender** | Flipping gravity yanks nearby discs and light enemies along the new gravity vector. | Affected discs split into `1` extra mini-disc on flip. | Hard-landing back onto a floor/ceiling sends out a radial impact wave. |
| **Saw Ring + Plating Module** | **Projectile Shredder** | Orbiting saws destroy small incoming enemy projectiles on contact. | Destroyed projectiles reflect outward as piercing shards. | Breaking your Barrier bursts a spinning blade ring outward (`360°`). |
| **Ricochet Discs + Thruster Module** | **Split-Disc Overdrive** | At Mach speed, discs split into `2` mini-discs on their first slope/wall bounce. | Discs gain `+2` enemy pierce while moving fast. | Split discs leave brief velocity burn trails along surfaces. |
| **Arc Relay + Siphon Module** | **Storm Siphon** | Bolts pull healing bio-sparks back to you (`+2 HP` per spark). | Bolts gain `+2` chain bounces between dense clusters. | Overhealing beyond max HP discharges bonus random bolts nearby. |

### Augments (Plain, Unnamed Stat Boosts Only)
Dropped by **Supply Capsules**, **Kinetic Dynamos**, and **Bosses**. Displayed on the bottom HUD strip strictly as compact stat icons + stacked values (`+30% DMG`, `+2 JUMPS`, etc.)—**never given individual item names**.

| Augment Stat | Per Stack | Stacking Rule | Cap / Notes |
| :--- | :---: | :--- | :--- |
| **Damage** | `+10%` | Linear | Applies globally to Weapons, Species contact, and Synergies. |
| **Attack Speed** | `+12%` | Linear | Stacks multiplicatively with Odometer Haste. |
| **Move Speed** | `+10%` | Linear | Raises `topRunSpeed` & soft roll acceleration. |
| **Max HP** | `+20` | Linear | Immediately heals `+20` on pickup. |
| **Armor** | `+8` | Hyperbolic | `DR = armor / (armor + 100)` (never reaches `100%`). |
| **Max Barrier** | `+15` | Linear | Fast-regenerating shield layer protecting momentum (`0%` speed loss on hit). |
| **Lifesteal** | `+5%` | Hyperbolic | `eff = 1 - 1 / (1 + 0.05 * stacks)` chance/ratio on hit & kill. |
| **Crit Chance** | `+8%` | Linear | Default crit multiplier `2.0×`; excess `>100%` scales crit damage. |
| **Air Jump** | `+1` | Linear | Extra mid-air jump charge; refreshes on ground contact or bounce kill. |
| **Pickup Range** | `+20%` | Linear | Scales base magnet radius before speed-tier multiplier. |

### Core Combat & Economy Formulas
- **Odometer Haste:** Weapon cooldown timers advance at `effectiveDt = dt * (1 + clamp(speedRatio, 0, 1.6) * 0.75 * thrusterMult)`.
- **Velocity-Compensated XP Pull:** Bio-Shards do a `70ms` reverse hop on entering magnet range, then chase at `pullSpeed = max(260, playerSpeed * 1.65 + accel * elapsed)` so high-speed rolls create a trailing comet ribbon instead of outrunning loot.
- **XP Pickup Audio:** Ascending pentatonic pitch ladder (`+4%` pitch per shard, resets after `300ms` silence); throttle hit-tick SFX to 1 trigger per `35–50ms` per channel.
- **Armor Damage Reduction:** `damageTaken = rawDamage * (100 / (100 + armor))`.
- **Proc Coefficients & Anti-Loop Rule:**
  - Every damage source carries `proc_coeff` (`0.0–1.0`): Species Roll = `1.0`, Arc Relay = `0.6`, Ricochet Disc = `0.5`, Saw Ring = `0.45`, secondary synergy procs = `0.0–0.3`.
  - Every hit carries a `proc_chain_mask` bitmask of already-fired Synergy/proc IDs. Any given proc can trigger **at most once per chain**, guaranteeing flashy cascades with zero infinite-loop frame drops.
- **Compressed 6-Minute XP Cadence:** `reqXP = round(5 + level * 6 + max(0, level - 12)^1.5 * 3)`.
  - `0:00–1:30`: level-ups every `6–12s` (draft 3 Weapons + early Modules).
  - `1:30–4:00`: level-ups every `15–25s` (push pairs to `Lv. 2+`, unlock first 1–2 Synergies).
  - `4:00–6:00`: high-density wave clears feed `Lv. 2–3` Synergies and Aux Gear scaling.

---

## 5. Stage Topology, POIs, Enemies & Boss

### Horizontally Wrapping Bio-Dome (`6,400px` Wide)
- **High Road (Upper Catwalks & Sky Rings):** Sparse fodder, long sightlines, one-way pass-through platforms. Hosts high-value **Supply Capsules**, **Swarm Beacons**, and floating **Kinetic Dynamos**.
- **Mid Road (Flowing Hills & Loop Highways):** Undulating spline hills connecting **`1× 360° Glass Hull Loop`** and **`2× Quarter-Pipe Half-Pipes`** for rapid elevation swaps.
- **Low Road (Valley Bowl):** Deep concave floor with steep curved entry walls. Ground swarms naturally funnel here alongside dense clusters of **Breakable Pods**, setting up massive dive-roll cleaves.

### Map Points of Interest (6 Types)

| POI | Count / Map | Interaction (Flow-Preserving) | Reward / Consequence |
| :--- | :---: | :--- | :--- |
| **Breakable Pods** | `24–30` | Shatter mid-roll / contact. | Drops Scrap, Bio-Shards (XP), and rare small HP restores. |
| **Supply Capsules** | `8–10` | **Smash-Chest:** Burst open on high-speed impact while holding enough Scrap (cost scales per capsule). | Drops `1` **Augment** (plain stat boost) or upgrades a random owned piece. |
| **Kinetic Dynamos** | `3` | Placed inside curved half-pipes / bowls; charges faster when carving back-and-forth or looping inside the zone at speed. | Pick `1` of `3` **Augments** (`+Barrier`, `+Damage`, `+Air Jump`, `+Move Speed`, etc.). |
| **Swarm Beacons** | `2` | Instant smash/trigger (risk-reward greed opt-in). | Permanently adds **`+25%` enemy density & Difficulty**, drops an instant **Scrap burst**, and spawns `+1` extra Boss/Elite Capsule at the Warp Gate. |
| **Magnet Relay** | `1` | Smash to activate. | Pulls every dropped Bio-Shard on the entire map into the player in one stream. |
| **Warp Gate** | `1` | Wide multi-tier ramp arena with launch springs. Activating starts the Boss encounter & Director surge. | Charges `2×` faster while holding Overdrive/Mach or scoring kills. At `100%` + Boss dead, opens Stage 2 / Endless Loop. |

### Credit-Based AI Director & Difficulty Clock
- A continuous **Difficulty Coefficient** climbs smoothly over the 6-minute stage clock (`+25%` per activated Swarm Beacon).
- **Combat Director:** Accumulates a regenerating credit wallet (scaling with Difficulty) and spends it in randomized bursts—either large clusters of cheap fodder or `1–2` expensive heavies/Elites. Creates natural peaks and valleys instead of rigid flat wave scripts.
- **Elite Timed Drops:** Guarantees an **Elite Pod** (prioritizing unlocking an eligible `Lv. 2+` **Synergy** or upgrading an active one) roughly every `90s`.
- **Stage Clock `0:00` — Void Swarm:** If the player has not cleared the Warp Gate by `0:00`, endless hyper-scaling translucent void insects close in from **both** directions of the wrapping map, accelerating toward the player until the boss falls and the gate is entered (or the run ends).

### Vertical Slice Enemy Roster (`4` Archetypes + `2` Elites + `1` Boss)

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
