# AGENTS.md — ROLY X POLY Repository Guardrails

Single source of truth for all agents, T3 Code threads, and worktrees working inside `roly-x-poly`.

---

## 1. Zero Unapproved Design Creep
- Read [`docs/LOCKED_DECISIONS.md`](docs/LOCKED_DECISIONS.md) before designing, planning, or editing code, docs, maps, or schemas.
- `docs/LOCKED_DECISIONS.md` supersedes conflicting statements in `docs/game_spec.md`, `SONIC_MANIA_BENCHMARK.md`, `README.md`, and legacy code.
- Do **NOT** invent or assume unapproved mechanics, weapons, hazards, enemies, level themes, biome names, or Level 3 structures. Keep explicitly TBD items marked **TBD** and keep extensible data fields generic (`kind: string`).

## 2. Pure-TS Deterministic Simulation (`src/sim/`)
- `src/sim/` must remain pure TypeScript running at deterministic 60Hz fixed timestep.
- Zero `pixi.js` imports, zero DOM/browser APIs, zero unseeded `Math.random()`, and zero wall-clock `performance.now()` / `Date.now()` calls inside `src/sim/`.
- Seeded PRNG and tick-counter timing are required for replayable tests and deterministic verification hooks (see [`docs/DEV_CONTRACTS.md`](docs/DEV_CONTRACTS.md)).

## 3. Performance & Pooling Rules (`960×540` Gore & Hordes)
- Target internal render resolution is **`960×540`** (Hi-Bit HD-Pixel, `2×` integer scale to 1080p), decoupled from physics world units.
- Use **object pools** for particles, gibs, projectiles, and afterimages — avoid per-frame `new Sprite()` / `new Graphics()` allocations in hot loops.
- Render persistent terrain ichor decals via **chunked `RenderTexture` buffers** clipped to terrain geometry.
- Use a **spatial hash grid** for horde/projectile broadphase queries.
- Apply **viewport culling** to sprites, particles, decals, and world geometry outside the active camera frustum.
- Keep player-character ichor splatter **deferred** (renderer hook only until approved/scheduled).

## 4. Frozen Legacy Files & Reference Hygiene
- `src/standaloneEntry.ts` and `scripts/build_standalone_html.py` are **LEGACY / FROZEN** — do not expand them.
- Reference maps under `references/` (resolved via `ROLY_REFERENCES_DIR` → main git worktree `<common-dir>/../references` → `./references`) are for design study only. **Never** copy, commit, or bundle reference map images into `public/`, `src/`, or `dist/`.
- Never commit `artifacts/`, `test-results/`, `.playwright/`, `.venv/`, `__pycache__/`, or `.env*` files.

## 5. Mandatory Verification Gate
Before marking any task complete, run and report exact results:
- **Always:** `npm test`, `npm run typecheck`, `npm run build`
- **Visual, gameplay, rendering, or map edits:** also run `npm run verify:visual` (confirm `0` console errors, `0` page errors, no WebGL context loss, non-blank canvas variance pass)
- **Stage blueprint or validator edits:** also run `npm run validate:stages -- <blueprint.json>`
- **Python tooling edits:** also run `python3 -m py_compile` on modified scripts (pure Pillow — never add `numpy` as a required dependency).
