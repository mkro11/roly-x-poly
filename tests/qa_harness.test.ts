import { beforeEach, describe, expect, it, vi } from "vitest";
import { createEmptyInput, type InputSnapshot } from "../src/input";
import { createCamera } from "../src/sim/camera";
import { createPlayer, snapPlayerToGround } from "../src/sim/player";
import { runScenarioHeadless, type QaScenario } from "../src/dev/scenarioCore";
import { buildGymWorld } from "../src/world/gymMap";

vi.mock("pixi.js", () => {
  class MockContainer {
    public visible = true;
    public children: unknown[] = [];
    public addChild(c: unknown) {
      this.children.push(c);
      return c;
    }
    public addChildAt(c: unknown, idx: number) {
      this.children.splice(idx, 0, c);
      return c;
    }
    public removeChild(c: unknown) {
      const i = this.children.indexOf(c);
      if (i !== -1) this.children.splice(i, 1);
      return c;
    }
  }
  class MockGraphics extends MockContainer {
    public parent: unknown = null;
    public clear() { return this; }
    public rect() { return this; }
    public fill() { return this; }
    public circle() { return this; }
  }
  class MockSprite extends MockContainer {
    public anchor = { set() {} };
    public scale = { set() {} };
    public x = 0;
    public y = 0;
    public rotation = 0;
    public alpha = 1;
    public tint = 0xffffff;
    public destroy() {}
  }
  class MockRenderTexture {
    public static create() {
      return new MockRenderTexture();
    }
    public destroy() {}
  }
  return {
    Container: MockContainer,
    Graphics: MockGraphics,
    Sprite: MockSprite,
    RenderTexture: MockRenderTexture,
  };
});

import { attachQaHarness } from "../src/dev/qaHarness";

function createTestHarness() {
  const g = globalThis as unknown as { window?: Record<string, unknown> };
  if (!g.window) g.window = {};

  const world = buildGymWorld();
  const player = createPlayer();
  snapPlayerToGround(player, world);
  const camera = createCamera(player, world);

  const liveQueue: InputSnapshot[] = [];
  const recordedInputs: InputSnapshot[] = [];

  const mockVisualState = () => ({
    currentAnim: "idle",
    animPhase: 0,
    animFrameIdx: 0,
    rngState: 1337,
    particles: [],
    afterimages: [],
  });
  let visualSnap = mockVisualState();
  let hudSnap = { toastText: "", toastTimer: 0, debugVisible: false };
  let lastRenderCount = 0;

  const harness = attachQaHarness({
    app: {
      renderer: {
        width: 848,
        height: 480,
        resize() {},
        render() {
          lastRenderCount += 1;
        },
      },
      stage: { children: [], scale: { set() {} } },
      canvas: {
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 848, height: 480 }),
      },
    } as never,
    sheet: { animations: { idle: [{}], roll: [{}] } } as never,
    world,
    player,
    camera,
    mapRenderer: {
      worldContainer: { addChildAt() {} },
      update() {},
    } as never,
    playerRenderer: {
      handleEvents() {},
      stepVisualTick() {},
      update() {},
      reset() {
        visualSnap = mockVisualState();
      },
      clearTransientFx() {},
      captureVisualState: () => structuredClone(visualSnap),
      restoreVisualState: (s: typeof visualSnap) => {
        visualSnap = structuredClone(s);
      },
      getCounts: () => ({ activeParticles: 0, activeAfterimages: 0 }),
    } as never,
    hud: {
      toggleDebug() {
        hudSnap.debugVisible = !hudSnap.debugVisible;
      },
      showToast(msg: string) {
        hudSnap.toastText = msg;
        hudSnap.toastTimer = 110;
      },
      clearToast() {
        hudSnap.toastText = "";
        hudSnap.toastTimer = 0;
      },
      stepTick() {
        if (hudSnap.toastTimer > 0) hudSnap.toastTimer -= 1;
      },
      reset() {
        hudSnap = { toastText: "", toastTimer: 0, debugVisible: false };
      },
      captureState: () => ({ ...hudSnap }),
      restoreState: (s: typeof hudSnap) => {
        hudSnap = { ...s };
      },
      update() {},
    } as never,
    sfx: { toggleMute() {}, playEvents() {} } as never,
    input: {
      setCurrentSlot() {},
      consumeTick: () => liveQueue.shift() ?? createEmptyInput(),
    } as never,
    onToggleQaOverlay() {},
  });

  const origStep = harness.stepSingleTick;
  const wrappedStep = (snap: InputSnapshot) => {
    recordedInputs.push({ ...snap });
    return origStep(snap, { muteAudio: true });
  };

  return {
    harness,
    api: harness.api,
    world,
    player,
    liveQueue,
    recordedInputs,
    wrappedStep,
    getRenderCount: () => lastRenderCount,
  };
}

describe("QA harness state machine", () => {
  beforeEach(() => {
    (globalThis as unknown as { window?: Record<string, unknown> }).window = {};
  });

  it("rewinds -1 to exact tick 9 and exports lossless branched repros", () => {
    const { api, world } = createTestHarness();
    api.stepTicks(10, { right: true });
    expect(api.getState().harnessTick).toBe(10);

    const rewound = api.rewindTicks(1);
    expect(rewound.harnessTick).toBe(9);
    expect(api.getReproBufferInfo().currentTick).toBe(9);

    // Branch from tick 9 with jump instead of continuing right
    api.stepTicks(1, { jumpHeld: true });
    expect(api.getState().harnessTick).toBe(10);
    expect(api.getTrace().every((pt) => pt.t <= 10)).toBe(true);

    const repro = api.exportReproScenario({ id: "branch_repro" });
    expect(repro.totalTicks).toBe(10);
    const replay = runScenarioHeadless(repro, world);
    expect(replay.passed, replay.failures.join("; ")).toBe(true);
    expect(replay.endState.x).toBe(api.getState().x);
    expect(replay.endState.y).toBe(api.getState().y);
  });

  it("starts clean repro segments across warp, setAux, setSpeciesMode, and jumpToBookmark", () => {
    const { api, world } = createTestHarness();
    api.stepTicks(5, { right: true });
    const bm = api.saveBookmark("before_warp");
    const seg0 = api.getReproBufferInfo().segmentId;

    api.warpToSection("07_grapple_lane");
    expect(api.getReproBufferInfo().segmentId).toBeGreaterThan(seg0);
    api.stepTicks(6, { right: true });
    const warpRepro = api.exportReproScenario({ id: "after_warp" });
    expect(warpRepro.totalTicks).toBe(6);
    expect(runScenarioHeadless(warpRepro, world).passed).toBe(true);

    const seg1 = api.getReproBufferInfo().segmentId;
    api.setAux(2);
    expect(api.getReproBufferInfo().segmentId).toBeGreaterThan(seg1);
    api.stepTicks(4, { left: true });
    expect(runScenarioHeadless(api.exportReproScenario({ id: "after_aux" }), world).passed).toBe(true);

    const seg2 = api.getReproBufferInfo().segmentId;
    api.setSpeciesMode("BASE");
    expect(api.getReproBufferInfo().segmentId).toBeGreaterThan(seg2);

    const seg3 = api.getReproBufferInfo().segmentId;
    api.jumpToBookmark(bm.id);
    expect(api.getReproBufferInfo().segmentId).toBeGreaterThan(seg3);
    expect(api.getState().harnessTick).toBe(5);
  });

  it("derives trimmed export expectedEnd from endTick, not live player state", () => {
    const { api, world } = createTestHarness();
    api.stepTicks(10, { right: true });
    const liveX = api.getState().x;
    const trimmed = api.exportReproScenario({ id: "trimmed", startTick: 2, endTick: 5 });
    expect(trimmed.totalTicks).toBe(3);
    expect(trimmed.expectedEnd!.x).toBeLessThan(liveX);
    const replay = runScenarioHeadless(trimmed, world);
    expect(replay.passed, replay.failures.join("; ")).toBe(true);
    expect(replay.endState.x).toBe(trimmed.expectedEnd!.x);
  });

  it("stops playScenario without overshoot and clears queued inputs on resumeFromScrub", () => {
    const { api } = createTestHarness();
    const sc: QaScenario = {
      schemaVersion: 1,
      id: "two_tick_stop",
      title: "Two tick stop",
      start: { section: "01_runway", snapToGround: true },
      totalTicks: 2,
      inputs: [{ startTick: 0, endTick: 1, input: { right: true } }],
    };
    api.playScenario(sc);
    const stepRes = api.stepTicks(5);
    expect(stepRes.state.harnessTick).toBe(2);
    expect(stepRes.state.scenarioActive).toBe(false);
    expect(stepRes.state.paused).toBe(true);

    api.playScenario({ ...sc, totalTicks: 10, inputs: [{ startTick: 0, endTick: 9, input: { right: true } }] });
    api.stepTicks(4);
    api.rewindTicks(2);
    api.resumeFromScrub();
    expect(api.getState().scenarioActive).toBe(false);
    const beforeVx = api.getState().vx;
    api.stepTicks(3, undefined, { useLiveInput: true });
    expect(api.getState().vx).toBeLessThanOrEqual(beforeVx);
    const afterRepro = api.exportReproScenario({ id: "after_branch" });
    expect(afterRepro.inputs[afterRepro.inputs.length - 1].input.right).toBe(false);
  });

  it("matches qa:fast bit-for-bit on gap-tick falling-edge scenarios via prepareScenario", () => {
    const { api, world } = createTestHarness();
    const sc: QaScenario = {
      schemaVersion: 1,
      id: "gap_parity_test",
      title: "Gap parity test",
      start: { section: "01_runway", snapToGround: true },
      totalTicks: 12,
      inputs: [{ startTick: 0, endTick: 0, input: { jumpHeld: true } }],
    };
    const fast = runScenarioHeadless(sc, world);
    api.prepareScenario(sc, { paused: true });
    api.stepTicks(12);
    expect(api.getState().x).toBe(fast.endState.x);
    expect(api.getState().y).toBe(fast.endState.y);
    expect(api.getState().vy).toBe(fast.endState.vy);
  });

  it("emits sticky virtual input rising edge once and falling edge on clear", () => {
    const { api } = createTestHarness();
    api.stepTicks(5, undefined, { useLiveInput: true, stickyInput: { jumpHeld: true } });
    const jumps = api.getEventLog().filter((e) => e.type === "jump");
    expect(jumps.length).toBe(1);

    // Clear sticky jump; should not re-trigger jump and should release cleanly
    api.stepTicks(2, undefined, { useLiveInput: true });
    expect(api.getEventLog().filter((e) => e.type === "jump").length).toBe(1);
    const releasedSnap = api.exportReproScenario({ id: "sticky_check" }).inputs;
    expect(releasedSnap[0].input.jumpPressed).toBe(true);
    expect(releasedSnap.slice(1).every((s) => !s.input.jumpPressed)).toBe(true);
    expect(releasedSnap.some((s) => s.input.jumpReleased)).toBe(true);
  });

  it("cancels active drill on setAux and clears posture flags on setSpeciesMode", () => {
    const { api, player } = createTestHarness();
    api.setAux(6);
    player.drillActive = true;
    player.vx = 3.5;
    api.setAux(1);
    expect(player.drillActive).toBe(false);
    expect(player.vx).toBe(3.5);

    api.setSpeciesMode("BASE");
    api.setAux(8);
    player.rolling = true;
    player.gyroRollActive = true;
    api.setSpeciesMode("ROLY");
    expect(player.rolling).toBe(false);
    expect(player.gyroRollActive).toBe(false);
    expect(player.activeAux).toBe(1);
  });

  it("records one render and frame sample per tick when renderEveryTick is true", () => {
    const { api } = createTestHarness();
    api.stepTicks(20, { right: true }, { renderEveryTick: true });
    const perf = api.getPerf();
    expect(perf.simSamples).toBe(20);
    expect(perf.renderSamples).toBe(20);
    expect(perf.frameSamples).toBe(20);
  });

  it("takeControl truncates abandoned future history before resuming live play", () => {
    const { api, world } = createTestHarness();
    api.stepTicks(200, { right: true });
    api.rewindTicks(50);
    expect(api.getState().harnessTick).toBe(150);

    api.takeControl();
    api.stepTicks(1, undefined, { useLiveInput: true });
    expect(api.getState().harnessTick).toBe(151);

    const repro = api.exportReproScenario({ id: "take_ctrl_branch" });
    expect(repro.totalTicks).toBe(151);
    const replay = runScenarioHeadless(repro, world);
    expect(replay.passed, replay.failures.join("; ")).toBe(true);
    expect(replay.endState.x).toBe(api.getState().x);
  });

  it("truncates future traces/events on rewind + setAux and restores full state on jumpToBookmark", () => {
    const { api } = createTestHarness();
    api.stepTicks(3, { right: true });
    const bm = api.saveBookmark("t3");
    api.stepTicks(1, { jumpHeld: true });
    api.stepTicks(14, { right: true });
    expect(api.getEventLog().some((e) => e.type === "jump")).toBe(true);

    api.rewindTicks(15); // tick 3
    expect(api.getState().harnessTick).toBe(3);
    api.setAux(2);
    api.resumeFromScrub();
    api.stepTicks(1, { right: true });
    expect(api.getTrace().map((pt) => pt.t)).toEqual([0, 1, 2, 3, 4]);
    expect(api.getEventLog().some((e) => e.type === "jump")).toBe(false);

    // Jump again on tick 4, then restore bookmark from tick 3
    api.stepTicks(1, { jumpHeld: true });
    expect(api.getEventLog().some((e) => e.type === "jump")).toBe(true);
    api.jumpToBookmark(bm.id);
    expect(api.getState().harnessTick).toBe(3);
    expect(api.getEventLog().some((e) => e.type === "jump")).toBe(false);
    expect(api.getTrace().map((pt) => pt.t)).toEqual([0, 1, 2, 3]);
  });

  it("clears lingering spans on scenario end, clears scenarioActive on Play Here, and pauses 0-tick playScenario", () => {
    const { api } = createTestHarness();
    const sc: QaScenario = {
      schemaVersion: 1,
      id: "lingering_span",
      title: "Lingering span",
      start: { section: "01_runway", snapToGround: true },
      totalTicks: 2,
      inputs: [{ startTick: 0, endTick: 5, input: { right: true } }],
    };
    api.playScenario(sc);
    api.stepTicks(2);
    expect(api.getState().scenarioActive).toBe(false);
    api.stepTicks(1, undefined, { useLiveInput: true });
    const afterRepro = api.exportReproScenario({ id: "post_done" });
    expect(afterRepro.inputs[afterRepro.inputs.length - 1].input.right).toBe(false);

    api.playScenario({ ...sc, totalTicks: 10 });
    api.pause();
    api.resumeFromScrub(); // no prior scrub
    expect(api.getState().scenarioActive).toBe(false);

    api.playScenario({ ...sc, totalTicks: 0, inputs: [] });
    expect(api.getState().paused).toBe(true);
  });

  it("handles mixed sticky + live jump edges and releases cleanly on live resume", () => {
    const { api, liveQueue, wrappedStep } = createTestHarness();
    api.stepTicks(1, undefined, { useLiveInput: true, stickyInput: { jumpHeld: true } });
    liveQueue.push({ ...createEmptyInput(), jumpHeld: true, jumpPressed: true });
    api.stepTicks(1, undefined, { useLiveInput: true, stickyInput: { jumpHeld: true } });

    const twoSteps = api.exportReproScenario({ id: "mixed_sticky" }).inputs;
    expect(twoSteps[0].input.jumpPressed).toBe(true);
    expect(twoSteps.slice(1).every((s) => !s.input.jumpPressed)).toBe(true);

    // Resume live neutral frame after sticky-held tick -> must emit jumpReleased
    wrappedStep(createEmptyInput());
    const withRelease = api.exportReproScenario({ id: "sticky_live_release" }).inputs;
    expect(withRelease[withRelease.length - 1].input.jumpReleased).toBe(true);
  });

  it("reconciles animState immediately when warping from airborne jump to runway", () => {
    const { api } = createTestHarness();
    api.stepTicks(6, { jumpHeld: true });
    expect(api.getState().grounded).toBe(false);
    const warped = api.warpToSection("01_runway");
    expect(warped.grounded).toBe(true);
    expect(warped.animState).toBe("IDLE");
  });

  it("retains initial tick 0 across a full 7200-tick trace", () => {
    const { api } = createTestHarness();
    api.stepTicks(3600, {});
    api.stepTicks(3600, {});
    const trace = api.getTrace();
    expect(trace.length).toBe(7201);
    expect(trace[0].t).toBe(0);
    expect(trace[trace.length - 1].t).toBe(7200);
  });

  it("filters abandoned future history when saving a bookmark while rewound", () => {
    const { api } = createTestHarness();
    api.stepTicks(3, { right: true });
    api.stepTicks(1, { jumpHeld: true });
    api.stepTicks(14, { right: true });
    expect(api.getState().harnessTick).toBe(18);

    api.rewindTicks(15); // tick 3
    expect(api.getState().harnessTick).toBe(3);
    const bm = api.saveBookmark("rewound_t3");
    api.setAux(2);
    api.jumpToBookmark(bm.id);

    expect(api.getTrace().map((pt) => pt.t)).toEqual([0, 1, 2, 3]);
    expect(api.getEventLog().some((e) => e.type === "jump")).toBe(false);
    expect(api.getRunMetrics().peakSpeed).toBeLessThan(1.0);
  });
});