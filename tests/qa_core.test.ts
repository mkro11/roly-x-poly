import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  evaluateScenarioAssertions,
  findFirstDivergence,
  isSafeScenarioId,
  reconcileWarpedAnimAndPose,
  runScenarioHeadless,
  type QaScenario,
} from "../src/dev/scenarioCore";
import { createPlayer } from "../src/sim/player";
import { buildGymWorld } from "../src/world/gymMap";

const SCENARIOS_DIR = path.resolve(process.cwd(), "qa", "scenarios");

describe("QA harness pure-TS core", () => {
  it("runs and passes all non-soak declarative scenarios deterministically", () => {
    const world = buildGymWorld();
    const files = fs
      .readdirSync(SCENARIOS_DIR)
      .filter((f) => f.endsWith(".json") && f !== "manifest.json" && !f.startsWith("soak_"))
      .sort();
    expect(files.length).toBeGreaterThanOrEqual(12);

    for (const f of files) {
      const sc = JSON.parse(fs.readFileSync(path.join(SCENARIOS_DIR, f), "utf8")) as QaScenario;
      const resA = runScenarioHeadless(sc, world);
      expect(resA.passed, `${sc.id}: ${resA.failures.join("; ")}`).toBe(true);
      const resB = runScenarioHeadless(sc, world);
      expect(
        findFirstDivergence(resA.trace, resB.trace, resA.events, resB.events),
        `${sc.id} must be bit-for-bit deterministic`
      ).toBeNull();
    }
  });

  it("completes scenarios cleanly even when respawnPressed resets player.ticks", () => {
    const world = buildGymWorld();
    const sc: QaScenario = {
      schemaVersion: 1,
      id: "respawn_monotonic_test",
      title: "Respawn monotonic tick test",
      start: { section: "01_runway", snapToGround: true },
      totalTicks: 5,
      inputs: [{ startTick: 0, endTick: 0, input: { respawnPressed: true } }],
    };
    const res = runScenarioHeadless(sc, world);
    const respawns = res.events.filter((e) => e.type === "respawn");
    expect(respawns.length).toBe(1);
    expect(res.runMetrics.harnessTicks).toBe(5);
  });

  it("detects exact first divergence tick and changed fields between two traces", () => {
    const world = buildGymWorld();
    const scA: QaScenario = {
      schemaVersion: 1,
      id: "div_a",
      title: "Div A",
      start: { section: "01_runway", snapToGround: true },
      totalTicks: 30,
      inputs: [{ startTick: 0, endTick: 29, input: { right: true } }],
    };
    const scB: QaScenario = {
      ...scA,
      id: "div_b",
      inputs: [
        { startTick: 0, endTick: 29, input: { right: true } },
        { startTick: 12, endTick: 12, input: { jumpHeld: true } },
      ],
    };
    const resA = runScenarioHeadless(scA, world);
    const resB = runScenarioHeadless(scB, world);
    const div = findFirstDivergence(resA.trace, resB.trace, resA.events, resB.events);
    expect(div).not.toBeNull();
    expect(div!.tick).toBe(13);
    expect(div!.fields).toContain("events");
    expect(div!.window.length).toBe(3);
  });

  it("rejects dot, staging, trailing-dot, double-dot, and untrimmed scenario ids", () => {
    for (const bad of [".", "..", ".staging_a", "a.", "foo..bar", " 01", "01 ", "", "a/b", "a\\b"]) {
      expect(isSafeScenarioId(bad), `expected reject for ${JSON.stringify(bad)}`).toBe(false);
    }
    for (const good of ["a", "01_run_slope_roll", "v1.2_repro", "repro_2026-12-30T21-36-08-182Z"]) {
      expect(isSafeScenarioId(good), `expected accept for ${JSON.stringify(good)}`).toBe(true);
    }
  });

  it("detects vx/vy sign flips at identical speed and position", () => {
    const tA = [{ t: 0, x: 100, y: 200, vx: 5, vy: 0, v: 5, g: true, anim: "RUN" }];
    const tB = [{ t: 0, x: 100, y: 200, vx: -5, vy: 0, v: 5, g: true, anim: "RUN" }];
    const div = findFirstDivergence(tA, tB, [], []);
    expect(div).not.toBeNull();
    expect(div!.tick).toBe(0);
    expect(div!.fields).toContain("vx");
  });

  it("emits jumpReleased on gap ticks after a one-tick jump span", () => {
    const world = buildGymWorld();
    const sc: QaScenario = {
      schemaVersion: 1,
      id: "gap_release_test",
      title: "Gap release test",
      start: { section: "01_runway", snapToGround: true },
      totalTicks: 12,
      inputs: [{ startTick: 0, endTick: 0, input: { jumpHeld: true } }],
    };
    const res = runScenarioHeadless(sc, world);
    expect(res.uniqueEvents).toContain("jump");
    expect(res.endState.y).toBeGreaterThan(200);
  });

  it("checks expectedEnd and maxRenderP95Ms in evaluateScenarioAssertions", () => {
    const sc: QaScenario = {
      schemaVersion: 1,
      id: "assert_test",
      title: "Assert test",
      start: { section: "01_runway", snapToGround: true },
      totalTicks: 10,
      inputs: [],
      expectedEnd: { x: 100, y: 200, speed: 0, animState: "IDLE" },
      assertions: { maxRenderP95Ms: 35 },
    };
    const emptyMetrics = { harnessTicks: 10, peakSpeed: 0, nonFiniteTicks: [], stallEvents: [] };
    expect(
      evaluateScenarioAssertions(
        sc,
        { x: 100, y: 200, speed: 0, animState: "IDLE", brokenBarrierCount: 0 },
        [],
        emptyMetrics,
        { frameMs: { p95: 10 }, renderMs: { p95: 12 }, simMs: { p95: 1 } }
      )
    ).toEqual([]);

    const fails = evaluateScenarioAssertions(
      sc,
      { x: 150, y: 200, speed: 2, animState: "RUN", brokenBarrierCount: 0 },
      [],
      emptyMetrics,
      { frameMs: { p95: 50 }, renderMs: { p95: 42 }, simMs: { p95: 1 } }
    );
    expect(fails.some((f) => f.includes("renderP95"))).toBe(true);
    expect(fails.some((f) => f.includes("expectedEnd.x"))).toBe(true);
    expect(fails.some((f) => f.includes("expectedEnd.speed"))).toBe(true);
    expect(fails.some((f) => f.includes("expectedEnd.animState"))).toBe(true);
  });

  it("fails 05_glider_dive_swoop if Aux glider inputs are removed", () => {
    const world = buildGymWorld();
    const raw = JSON.parse(
      fs.readFileSync(path.join(SCENARIOS_DIR, "05_glider_dive_swoop.json"), "utf8")
    ) as QaScenario;
    const stripped: QaScenario = {
      ...raw,
      inputs: raw.inputs.map((s) => ({
        ...s,
        input: { ...s.input, auxHeld: false, auxPressed: false },
      })),
    };
    const res = runScenarioHeadless(stripped, world);
    expect(res.passed).toBe(false);
    expect(res.failures.some((f) => f.includes("glide_start"))).toBe(true);
    expect(res.failures.some((f) => f.includes("glide_swoop_snap"))).toBe(true);
  });

  it("flags missing vx, non-finite vy, empty traces, and missing expected tick 0", () => {
    const tA = [{ t: 0, x: 10, y: 20, vx: 3, vy: 0, v: 3, g: true, anim: "RUN" }];
    const missingVx = [{ t: 0, x: 10, y: 20, v: 3, g: true, anim: "RUN" } as never];
    const divVx = findFirstDivergence(tA, missingVx, [], []);
    expect(divVx).not.toBeNull();
    expect(divVx!.fields).toContain("vx");

    const nanVy = [{ t: 0, x: 10, y: 20, vx: 3, vy: Number.NaN, v: 3, g: true, anim: "RUN" }];
    const divVy = findFirstDivergence(tA, nanVy, [], []);
    expect(divVy).not.toBeNull();
    expect(divVy!.fields).toContain("vy");

    const divEmpty = findFirstDivergence([], tA, [], []);
    expect(divEmpty!.fields).toContain("empty_trace");

    const missingZero = [{ t: 1, x: 10, y: 20, vx: 3, vy: 0, v: 3, g: true, anim: "RUN" }];
    const divZero = findFirstDivergence(missingZero, missingZero, [], [], { expectedTotalTicks: 1 });
    expect(divZero).not.toBeNull();
    expect(divZero!.tick).toBe(0);
    expect(divZero!.fields).toContain("missing_tick");

    const dupInvalid = [
      { t: 0, x: 10, y: 20, vx: null, vy: 0, v: 3, g: true, anim: "RUN" } as never,
      { t: 0, x: 10, y: 20, vx: 3, vy: 0, v: 3, g: true, anim: "RUN" },
    ];
    const divDupInvalid = findFirstDivergence(tA, dupInvalid, [], []);
    expect(divDupInvalid).not.toBeNull();
    expect(divDupInvalid!.fields).toContain("vx");

    const dupValid = [
      { t: 0, x: 10, y: 20, vx: 3, vy: 0, v: 3, g: true, anim: "RUN" },
      { t: 0, x: 10, y: 20, vx: 3, vy: 0, v: 3, g: true, anim: "RUN" },
    ];
    const divDup = findFirstDivergence(tA, dupValid, [], []);
    expect(divDup).not.toBeNull();
    expect(divDup!.fields).toContain("duplicate_tick");

    const fracTick = [{ t: 0.5, x: 10, y: 20, vx: 3, vy: 0, v: 3, g: true, anim: "RUN" }];
    const divFrac = findFirstDivergence(tA, fracTick, [], []);
    expect(divFrac).not.toBeNull();
    expect(divFrac!.fields).toContain("invalid_tick");
  });

  it("reconciles warped player animation and pose for grounded and airborne starts", () => {
    const p = createPlayer();
    p.grounded = true;
    p.animState = "JUMP_RISE";
    p.vx = 0;
    p.vy = 0;
    p.groundSpeed = 0;
    reconcileWarpedAnimAndPose(p);
    expect(p.animState).toBe("IDLE");

    p.vx = 10.5;
    p.groundSpeed = 10.5;
    reconcileWarpedAnimAndPose(p);
    expect(p.animState).toBe("MACH");

    p.grounded = false;
    p.vy = -2;
    p.gravDir = 1;
    p.spriteAngle = 0.7;
    reconcileWarpedAnimAndPose(p);
    expect(p.animState).toBe("JUMP_RISE");
    expect(p.spriteAngle).toBe(0);

    p.vy = 2;
    reconcileWarpedAnimAndPose(p);
    expect(p.animState).toBe("JUMP_FALL");
  });
});
