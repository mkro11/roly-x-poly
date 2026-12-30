> **NOTICE:** This document is a historical M0 benchmark note and may contain stale details (`424×240`, `48×48`, 3-aux scope).
> [`docs/LOCKED_DECISIONS.md`](docs/LOCKED_DECISIONS.md) is the single source of truth and **supersedes** any conflicting details below.
> Do not implement older conflicting sections without checking `docs/LOCKED_DECISIONS.md` first.

# ROLY X POLY — Sonic Mania Movement Benchmark Lock (M0)

## Scope
First-principles Movement Lock-In build for **ROLY X POLY**.
- **In Scope:** *Sonic Mania*–grade ROLY PNG sprite sheet & animations, clean architectural placeholder map art, ultra-clean minimal HUD (speed bar + 3-icon Aux bar), 9-piece handcrafted Movement Test Map, ROLY core movement physics + Mania focal camera box, 3 Aux Mobility items (`[1]` Grapple, `[2]` Glider, `[3]` Antigrav), optional subtle synth SFX (`M` mute), and real input-driven 60Hz + live browser verification.
- **Out of Scope:** Procedural stage generator, ring wrapping, enemies, combat, weapons, modules, synergies, augments, draft popups, title screens.

## Display & Hero Scale
- **Native Render Resolution:** `424 × 240` (16:9 *Sonic Mania* native pixel space)
- **Scaling:** Integer/aspect-fit nearest-neighbor (`scaleMode: 'nearest'`, CSS `image-rendering: pixelated`)
- **Sprite Cell Size:** `48 × 48 px`
- **Standing Hero Height:** `~38–40 px` (`~16%` of `240 px` viewport height)
- **Foot Anchor:** `(24, 46)` centered horizontally, bottom of feet locked to `y = 46`
- **Curled Roll Wheel:** `~30 × 30 px` centered at `(24, 31)` so curling transitions have zero vertical pop

## 60Hz Fixed-Timestep Physics Constants (Sonic Physics Guide / Mania)
| Constant | Value | Unit | Notes |
|---|---:|---|---|
| `topRunSpeed` | `6.0` | px/f | `360 px/s` standard max running speed |
| `maxRollSpeed` | `16.0` | px/f | Hard speed cap (rolling, slopes, drop-curl) |
| `runAccel` | `0.046875` | px/f² | ~128f (2.13s) deliberate ramp from 0 to 6.0 |
| `runFriction` | `0.046875` | px/f² | Natural coast deceleration |
| `skidDecel` | `0.5` | px/f² | Opposite-direction braking deceleration |
| `rollFriction` | `0.0234375` | px/f² | Half of run friction |
| `rollDecel` | `0.125` | px/f² | Braking while rolling |
| `slopeRun` | `0.125` | px/f² | Normal running slope factor (`* sin(angle)`) |
| `slopeRollUp` | `0.078125` | px/f² | Rolling uphill (`groundSpeed * ty < 0`) |
| `slopeRollDown` | `0.3125` | px/f² | Rolling downhill (`groundSpeed * ty > 0`) |
| `gravity` | `0.21875` | px/f² | Airborne gravity per 60Hz tick |
| `maxFallSpeed` | `16.0` | px/f | Terminal fall velocity |
| `jumpForce` | `6.5` | px/f | Slope-perpendicular jump impulse |
| `jumpReleaseCap` | `-4.0` | px/f | Variable jump height cap on early release |
| `airAccel` | `0.09375` | px/f² | Full air control (no Genesis roll-jump lock) |
| `airDragThreshold` | `4.0` | px/f | Upward velocity threshold for Sonic air drag |
| `coyoteFrames` | `6` | frames | `100ms` grace after leaving a ledge |
| `jumpBufferFrames` | `7` | frames | `120ms` pre-land jump buffer |
| `spinRevBase` | `8.0` | px/f | Minimum Spin-Rev release speed |
| `spinRevStep` | `0.5` | px/f | Per integer unit of `spinRev` (max 8 → 12.0 px/f) |
| `spinRevChargeAdd` | `2.0` | units | Added per jump tap while crouched |
| `spinRevMax` | `8.0` | units | Max Spin-Rev charge |
| `dropCurlMinFrames` | `20` | frames | Airborne hold threshold (~333ms) |
| `dropCurlLaunchSpeed` | `8.0` | px/f | Min roll speed on landing (preserves faster) |
| `loopFallSpeed` | `2.5` | px/f | Detach threshold when `ny > -0.5` (`|angle| > 60°`) |
| `controlLockFrames` | `30` | frames | Brief lock on wall/ceiling detachment |

## Sonic Mania Focal Camera Box
- **Horizontal Deadzone:** `16 px` around focal center
- **Horizontal Lookahead:** Smoothly shifts up to `+48 px` ahead of facing/velocity at high speed
- **Vertical Deadzone (Grounded):** `±32 px`, tightening smoothly toward `0 px` when `|groundSpeed| >= 6.0`
- **Vertical Deadzone (Airborne):** `±32 px`
- **Max Camera Speed:** `16 px/f` (instant snap on respawn only)

## Aux Mobility Items
1. **`[1]` Grapple (Kinetic Tether):** Auto-targets nearest anchor within `185 px` (forward/upward bias). Pendulum swing preserving tangential momentum, subtle `Left/Right` pumping + reel-in, and `+1.8 px/f` tangential sling boost on release or jump.
2. **`[2]` Glider (Ray-Style Dive-and-Swoop):** Deploy elytra wings midair with `Aux`. Press forward to pitch down and accelerate (up to `11.0 px/f`); press opposite to pull up and convert speed into upward lift (`vy < 0`). Aerodynamic stall prevents infinite midair hovering.
3. **`[3]` Antigrav (180° Ceiling Skating):** Toggle `gravDir` (`+1` ↔ `-1`) with `12 f` cooldown. Supports inverted landing, running, rolling, Spin-Rev, and downward jumps on ceilings and catwalk undersides. Safe auto-revert if `y < -60` with no overhead surface.

## Acceptance Criteria
1. Crisp *Sonic Mania*–style ROLY PNG sprite sheet with consistent ~38–40px standing scale, aligned `y = 46` baseline, zero magenta fringe, 4-frame rotating roll wheel, unmistakable elytra glide wings.
2. Ultra-clean minimal HUD (speed bar + 3-icon Aux bar only), zero popups/modals on boot.
3. Real input-driven 60Hz Vitest tests passing 100% from spawn (no teleport cheats for traversal tests).
4. Live Chrome DevTools real-keyboard multi-frame filmstrips visually audited with `view_file` for core movement and all 3 Aux items.
5. Exact port `5173` dev server responding HTTP 200 with 0 console/WebGL errors.
