# Development Contracts (Next Backend Milestone)

> Specification only — these interfaces are **not** yet implemented inside `src/sim/`, `src/render/`, or `src/audio/`. Consult [`docs/LOCKED_DECISIONS.md`](LOCKED_DECISIONS.md) for locked design rules.

---

## 1. Deterministic `__ROLY_DEBUG__` & Perf Hook Contract

Extends `window.__ROLY_DEBUG__` so automated Playwright tests and gore/horde soak tests can control simulation time deterministically without waiting 15–20 real minutes.

```ts
export interface RolyDebugContract {
  getState: () => Readonly<Record<string, unknown>>;
  toggleDebugHud: () => void;

  // Determinism & replay control
  setSeed: (seed: number) => void;
  pause: () => void;
  resume: () => void;
  stepTicks: (count: number) => void;
  enqueueInputs: (frames: Array<{ tickOffset: number; input: Partial<Record<string, unknown>> }>) => void;

  // Stage & run clock control
  warp: (x: number, y: number, opts?: { resetVelocity?: boolean }) => void;
  setStageClock: (secondsRemaining: number) => void; // Tests scaling curve, halfway sub-boss, boss scaling, 0:00 Void Swarm

  // Observability & 60fps gore/horde soak profiling
  getEventLog: (opts?: { clear?: boolean; limit?: number }) => Array<{ tick: number; type: string; payload?: unknown }>;
  getPerf: () => {
    frameMs: { p50: number; p95: number; p99: number };
    simMs: { p50: number; p95: number; p99: number };
    renderMs: { p50: number; p95: number; p99: number };
    drawCalls: number;
    activeSprites: number;
    activeParticles: number;
    activeGibs: number;
    activeDecalChunks: number;
    jsHeapMB: number | null;
  };
}
```

### Verification Expectations
- `setSeed` seeds the pure-TS PRNG inside `src/sim/` so identical inputs produce identical `getEventLog()` streams and final state hashes.
- `setStageClock` must trigger timer-driven events cleanly (difficulty scaling, halfway sub-boss spawn, time-scaled boss summon via teleporter, and `0:00` Void Swarm).
- `getPerf()` backs a future 60fps horde/gore soak test at `960×540` internal render resolution.

---

## 2. Atlas v2 Contract (Hi-Bit `960×540` & 2-Part 360° Rig)

Replaces the current single-part, `0px`-padding `public/assets/roly_sheet.png` atlas:

- **Cell Extrusion / Padding:** Minimum **`2px`** transparent padding + **`2px`** edge extrusion around every packed frame to eliminate texture-bleed seams under camera pan, zoom, and rotation.
- **Per-Frame Anchor & Pivot Sockets:**
  - `anchor`: normalized foot-center pivot for lower-body / grounded alignment.
  - `sockets.hipPivot`: pixel coordinate inside source frame where detached upper body/weapon arm attaches.
  - `sockets.shoulderPivot`: pixel coordinate on upper-body frame for smooth 360° cursor rotation pivot.
  - `sockets.muzzleSocket`: pixel coordinate on upper-body frame for Core Skill-Shot projectile spawn & muzzle flash origin.
- **Enemy Gore Metadata (Per-Enemy):**
  - `ichorPalette`: ordered hex ramp for splatters, exploding guts, and persistent terrain decals.
  - `bisection`: optional split-plane / half-sprite references for sliced-in-half deaths.
- **Player Ichor Splatter Hook (Deferred):**
  - Renderer exposes a no-op hook (e.g., `applyCharacterIchorOverlay(enemyIchorColor, hitDir)`) so future splatter accumulation on the player sprite drops in cleanly without refactoring combat events.

---

## 3. Audio Pipeline Contract

Replaces the unthrottled oscillator calls in `src/audio/sfx.ts`:

- **WebAudio Gain Buses:** Dedicated sub-buses routed to a master limiter/gain:
  - `SFX` (movement, weapons, impacts, interactions)
  - `Gore` (splatters, bisection, guts bursts)
  - `Music`
  - `Ambience`
  - `UI`
- **Per-Channel Polyphony Throttling:** Cap simultaneous active voices per sound key/category with minimum retrigger cooldowns (preventing horde/gore clipping and browser audio starvation).
- **Future Dev Lab (`?dev=lab`):** Browser-only turntable and audio audition mode for inspecting Atlas v2 animations, 2-part 360° pivot rotation sweeps, enemy ichor palettes, and WebAudio bus/throttle mixes.
