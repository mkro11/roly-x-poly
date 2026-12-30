/**
 * Pure-TS shared scenario execution, assertion, checkpoint, and first-divergence
 * core used by BOTH the in-browser QA Studio/harness (src/dev/qaHarness.ts) and
 * the sub-50ms headless CLI runner (scripts/qa_fast.ts) + Vitest suite.
 *
 * ZERO pixi.js, ZERO DOM, ZERO Math.random(), ZERO performance.now().
 */
import { NATIVE_H, NATIVE_W, PHYSICS } from "../constants";
import { createEmptyInput, type AuxSlot, type InputSnapshot } from "../input";
import { createCamera, snapCamera, updateCamera, type CameraState } from "../sim/camera";
import {
  createPlayer,
  snapPlayerToGround,
  stepPlayer,
  type PlayerState,
  type RollControlMode,
  type SpeciesMode,
  type SpeedUpgradeStacks,
} from "../sim/player";
import { closestPointOnSegment, isChainActiveForLayer, type GymWorld } from "../world/geometry";
import { buildGymWorld } from "../world/gymMap";

export interface GymSectionPreset {
  id: string;
  label: string;
  x: number;
  y: number;
  snapToGround: boolean;
}

export const GYM_SECTIONS: readonly GymSectionPreset[] = [
  { id: "01_runway", label: "01 Runway", x: 96, y: 260, snapToGround: true },
  { id: "barrier_deck", label: "Barrier Deck", x: 380, y: 206, snapToGround: true },
  { id: "02_slopes", label: "02 Slopes", x: 760, y: 280, snapToGround: true },
  { id: "03_quarter_pipe", label: "03 Quarter-Pipe", x: 1320, y: 380, snapToGround: true },
  { id: "04_loop", label: "04 360 Loop", x: 1880, y: 380, snapToGround: true },
  { id: "05_half_pipe", label: "05 Half-Pipe", x: 2860, y: 360, snapToGround: true },
  { id: "06_catwalks", label: "06 Catwalks", x: 3480, y: 310, snapToGround: true },
  { id: "07_grapple_lane", label: "07 Grapple Lane", x: 4010, y: 310, snapToGround: true },
  { id: "08_glide_tower", label: "08 Glide Tower", x: 4830, y: 80, snapToGround: true },
  { id: "09_wall_shaft", label: "09 Wall Shaft", x: 5840, y: 380, snapToGround: true },
];

export const SAFE_SCENARIO_ID_RE = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,126}[A-Za-z0-9_-])?$/;

export interface QaInputPayload extends Partial<InputSnapshot> {
  aimOffset?: { dx: number; dy: number };
  mouseWorld?: { x: number; y: number };
  mouseScreen?: { x: number; y: number };
}

export interface QaInputSpan {
  startTick?: number;
  endTick?: number;
  tickOffset?: number;
  input: QaInputPayload;
}

export interface QaCheckpoint {
  player: PlayerState;
  camera: CameraState;
  elapsedSec: number;
  prevSyntheticJump: boolean;
  prevSyntheticAux: boolean;
  prevSyntheticDown: boolean;
}

export interface QaWarpOptions {
  snapToGround?: boolean;
  resetVelocity?: boolean;
  resetAux?: boolean;
  vx?: number;
  vy?: number;
  groundSpeed?: number;
  facing?: 1 | -1;
  activeAux?: AuxSlot;
  speciesMode?: SpeciesMode;
  rollMode?: RollControlMode;
  speedUpgradeStacks?: SpeedUpgradeStacks;
}

export interface QaScenarioStart extends QaWarpOptions {
  section?: string;
  x?: number;
  y?: number;
  checkpoint?: QaCheckpoint;
}

export interface QaAssertionSpec {
  minX?: number;
  maxX?: number;
  minY?: number;
  maxY?: number;
  minPeakSpeed?: number;
  mustEmitEvents?: string[];
  forbidEvents?: string[];
  mustNotRespawn?: boolean;
  minBrokenBarriers?: number;
  maxFrameP95Ms?: number;
  maxRenderP95Ms?: number;
  maxSimP95Ms?: number;
  maxHeapDeltaMB?: number;
  endAnimState?: string;
}

export interface QaPerfStressSpec {
  enabled: boolean;
  sprites?: number;
  particles?: number;
  decalChunks?: number;
  renderWidth?: number;
  renderHeight?: number;
}

export interface QaScenario {
  schemaVersion: 1;
  id: string;
  title: string;
  description?: string;
  seed?: number;
  viewport?: { w: number; h: number };
  stress?: Omit<QaPerfStressSpec, "enabled">;
  start: QaScenarioStart;
  totalTicks: number;
  inputs: QaInputSpan[];
  expectedEnd?: { x: number; y: number; speed: number; animState: string };
  assertions?: QaAssertionSpec;
}

export interface QaEventRecord {
  tick: number;
  playerTick: number;
  type: string;
  x: number;
  y: number;
  intensity?: number;
  toyId?: string;
}

export interface QaRunMetrics {
  harnessTicks: number;
  peakSpeed: number;
  nonFiniteTicks: number[];
  stallEvents: Array<{ tick: number; x: number; y: number; durationTicks: number }>;
}

export interface QaTracePoint {
  t: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  v: number;
  g: boolean;
  anim: string;
}

export interface QaEdgeState {
  jump: boolean;
  aux: boolean;
  down: boolean;
}

export interface QaDivergenceReport {
  tick: number;
  fields: string[];
  window: Array<{
    t: number;
    a: QaTracePoint | null;
    b: QaTracePoint | null;
    eventsA: string[];
    eventsB: string[];
  }>;
}

export interface QaHeadlessResult {
  id: string;
  passed: boolean;
  failures: string[];
  peakSpeed: number;
  endState: {
    x: number;
    y: number;
    vx: number;
    vy: number;
    speed: number;
    grounded: boolean;
    animState: string;
    brokenBarrierCount: number;
  };
  uniqueEvents: string[];
  events: QaEventRecord[];
  trace: QaTracePoint[];
  runMetrics: QaRunMetrics;
}

export function round2(n: number): number {
  return Number(n.toFixed(2));
}

export function round3(n: number): number {
  return Number(n.toFixed(3));
}

export function isSafeScenarioId(id: unknown): id is string {
  return (
    typeof id === "string" &&
    id === id.trim() &&
    id.length > 0 &&
    SAFE_SCENARIO_ID_RE.test(id) &&
    !id.includes("..")
  );
}

/** Deterministic PRNG helper reserved for future seeded sim hooks. */
export function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function snapPlayerToNearestGround(
  player: PlayerState,
  world: GymWorld,
  targetX: number,
  targetY: number
): boolean {
  let bestDist = Infinity;
  let bestChainId: string | null = null;
  let bestSegIdx = 0;
  let bestHit: ReturnType<typeof closestPointOnSegment> | null = null;
  let bestSeg: GymWorld["chains"][number]["segments"][number] | null = null;

  for (const ch of world.chains) {
    if (ch.kind !== "SOLID" && ch.kind !== "ONE_WAY" && ch.kind !== "LOOP_A") continue;
    if (!isChainActiveForLayer(ch, 0)) continue;
    for (let i = 0; i < ch.segments.length; i++) {
      const seg = ch.segments[i];
      if (seg.ny >= -0.45) continue;
      const hit = closestPointOnSegment(targetX, targetY, seg);
      if (hit.dist < bestDist) {
        bestDist = hit.dist;
        bestChainId = ch.id;
        bestSegIdx = i;
        bestHit = hit;
        bestSeg = seg;
      }
    }
  }

  if (!bestChainId || !bestHit || !bestSeg || bestDist > 180) {
    return false;
  }

  player.grounded = true;
  player.activeChainId = bestChainId;
  player.activeSegIdx = bestSegIdx;
  player.activeSegS = bestHit.s;
  player.loopLayer = 0;
  player.x = bestHit.x + bestSeg.nx * PHYSICS.standRadius;
  player.y = bestHit.y + bestSeg.ny * PHYSICS.standRadius;
  player.normalX = bestSeg.nx;
  player.normalY = bestSeg.ny;
  player.surfaceAngle = bestSeg.angle;
  player.spriteAngle = bestSeg.angle;
  return true;
}

export function resolveQueuedPayload(
  queuedSpans: Array<{ startAbs: number; endAbs: number; input: QaInputPayload }>,
  tick: number
): QaInputPayload | null {
  let found = false;
  const merged: QaInputPayload = {};
  for (let i = queuedSpans.length - 1; i >= 0; i--) {
    if (queuedSpans[i].endAbs < tick) {
      queuedSpans.splice(i, 1);
    }
  }
  for (const span of queuedSpans) {
    if (tick >= span.startAbs && tick <= span.endAbs) {
      Object.assign(merged, span.input);
      found = true;
    }
  }
  return found ? merged : null;
}

export function materializeSyntheticInput(
  payload: QaInputPayload,
  player: PlayerState,
  camera: CameraState,
  edgeState: QaEdgeState
): InputSnapshot {
  const base = createEmptyInput();
  const { aimOffset, mouseWorld, mouseScreen, ...direct } = payload;
  Object.assign(base, direct);

  const invZoom = camera.zoom > 0.05 ? 1 / camera.zoom : 1;

  if (aimOffset) {
    base.hasMouse = true;
    base.mouseWorldX = player.x + aimOffset.dx;
    base.mouseWorldY = player.y + aimOffset.dy;
    base.mouseScreenX = (base.mouseWorldX - camera.x) * camera.zoom;
    base.mouseScreenY = (base.mouseWorldY - camera.y) * camera.zoom;
  } else if (mouseWorld) {
    base.hasMouse = true;
    base.mouseWorldX = mouseWorld.x;
    base.mouseWorldY = mouseWorld.y;
    base.mouseScreenX = (mouseWorld.x - camera.x) * camera.zoom;
    base.mouseScreenY = (mouseWorld.y - camera.y) * camera.zoom;
  } else if (mouseScreen) {
    base.hasMouse = true;
    base.mouseScreenX = mouseScreen.x;
    base.mouseScreenY = mouseScreen.y;
    base.mouseWorldX = camera.x + mouseScreen.x * invZoom;
    base.mouseWorldY = camera.y + mouseScreen.y * invZoom;
  } else if (base.hasMouse && direct.mouseWorldX === undefined && direct.mouseScreenX === undefined) {
    base.mouseScreenX = NATIVE_W * 0.5;
    base.mouseScreenY = NATIVE_H * 0.5;
    base.mouseWorldX = camera.x + base.mouseScreenX * invZoom;
    base.mouseWorldY = camera.y + base.mouseScreenY * invZoom;
  }

  if (direct.jumpPressed === undefined && base.jumpHeld && !edgeState.jump) {
    base.jumpPressed = true;
  }
  if (direct.jumpReleased === undefined && !base.jumpHeld && edgeState.jump) {
    base.jumpReleased = true;
  }
  if (direct.auxPressed === undefined && base.auxHeld && !edgeState.aux) {
    base.auxPressed = true;
  }
  if (direct.auxReleased === undefined && !base.auxHeld && edgeState.aux) {
    base.auxReleased = true;
  }
  if (direct.downPressed === undefined && base.down && !edgeState.down) {
    base.downPressed = true;
  }
  if (direct.downReleased === undefined && !base.down && edgeState.down) {
    base.downReleased = true;
  }

  edgeState.jump = base.jumpHeld;
  edgeState.aux = base.auxHeld;
  edgeState.down = base.down;
  return base;
}

export function evaluateScenarioAssertions(
  scenario: QaScenario,
  endState: {
    x: number;
    y: number;
    speed?: number;
    animState: string;
    brokenBarrierCount: number;
  },
  events: QaEventRecord[],
  runMetrics: QaRunMetrics,
  perf?: { frameMs: { p95: number }; renderMs?: { p95: number }; simMs: { p95: number } },
  heap?: { deltaMB: number | null }
): string[] {
  const failures: string[] = [];
  const eventTypes = new Set(events.map((e) => e.type));

  for (const t of runMetrics.nonFiniteTicks) {
    failures.push(`NaN/Infinity detected at harnessTick=${t}`);
  }
  for (const st of runMetrics.stallEvents) {
    failures.push(
      `Potential 2D stall: moved <4px across ${st.durationTicks} ticks around (${st.x},${st.y}) at t=${st.tick}`
    );
  }

  const a = scenario.assertions ?? {};
  if (a.minX !== undefined && endState.x < a.minX) failures.push(`end.x=${endState.x} < minX=${a.minX}`);
  if (a.maxX !== undefined && endState.x > a.maxX) failures.push(`end.x=${endState.x} > maxX=${a.maxX}`);
  if (a.minY !== undefined && endState.y < a.minY) failures.push(`end.y=${endState.y} < minY=${a.minY}`);
  if (a.maxY !== undefined && endState.y > a.maxY) failures.push(`end.y=${endState.y} > maxY=${a.maxY}`);
  if (a.minPeakSpeed !== undefined && runMetrics.peakSpeed < a.minPeakSpeed) {
    failures.push(`peakSpeed=${runMetrics.peakSpeed.toFixed(2)} < minPeakSpeed=${a.minPeakSpeed}`);
  }
  if (a.mustEmitEvents) {
    for (const evType of a.mustEmitEvents) {
      if (!eventTypes.has(evType)) failures.push(`missing required event "${evType}"`);
    }
  }
  if (a.forbidEvents) {
    for (const evType of a.forbidEvents) {
      if (eventTypes.has(evType)) failures.push(`emitted forbidden event "${evType}"`);
    }
  }
  if (a.mustNotRespawn && eventTypes.has("respawn")) {
    failures.push("unexpected respawn event");
  }
  if (a.minBrokenBarriers !== undefined && endState.brokenBarrierCount < a.minBrokenBarriers) {
    failures.push(
      `brokenBarrierCount=${endState.brokenBarrierCount} < minBrokenBarriers=${a.minBrokenBarriers}`
    );
  }
  if (perf && a.maxFrameP95Ms !== undefined && perf.frameMs.p95 > a.maxFrameP95Ms) {
    failures.push(`frameP95=${perf.frameMs.p95}ms > maxFrameP95Ms=${a.maxFrameP95Ms}ms`);
  }
  if (perf?.renderMs && a.maxRenderP95Ms !== undefined && perf.renderMs.p95 > a.maxRenderP95Ms) {
    failures.push(`renderP95=${perf.renderMs.p95}ms > maxRenderP95Ms=${a.maxRenderP95Ms}ms`);
  }
  if (perf && a.maxSimP95Ms !== undefined && perf.simMs.p95 > a.maxSimP95Ms) {
    failures.push(`simP95=${perf.simMs.p95}ms > maxSimP95Ms=${a.maxSimP95Ms}ms`);
  }
  if (heap && a.maxHeapDeltaMB !== undefined && heap.deltaMB !== null && heap.deltaMB > a.maxHeapDeltaMB) {
    failures.push(`heapDelta=${heap.deltaMB}MB > maxHeapDeltaMB=${a.maxHeapDeltaMB}MB`);
  }
  if (a.endAnimState !== undefined && endState.animState !== a.endAnimState) {
    failures.push(`endAnimState=${endState.animState} != ${a.endAnimState}`);
  }
  if (scenario.expectedEnd) {
    const exp = scenario.expectedEnd;
    if (Math.abs(endState.x - exp.x) > 0.1) {
      failures.push(`expectedEnd.x=${exp.x} != actual ${endState.x}`);
    }
    if (Math.abs(endState.y - exp.y) > 0.1) {
      failures.push(`expectedEnd.y=${exp.y} != actual ${endState.y}`);
    }
    if (endState.speed !== undefined && Math.abs(endState.speed - exp.speed) > 0.05) {
      failures.push(`expectedEnd.speed=${exp.speed} != actual ${endState.speed}`);
    }
    if (endState.animState !== exp.animState) {
      failures.push(`expectedEnd.animState=${exp.animState} != actual ${endState.animState}`);
    }
  }

  return failures;
}

function validateTracePointFields(pt: unknown): string[] {
  if (typeof pt !== "object" || pt === null || Array.isArray(pt)) {
    return ["invalid_point"];
  }
  const rec = pt as Record<string, unknown>;
  const bad: string[] = [];
  if (typeof rec.t !== "number" || !Number.isInteger(rec.t) || rec.t < 0) {
    bad.push("invalid_tick");
  }
  for (const key of ["x", "y", "vx", "vy", "v"] as const) {
    const v = rec[key];
    if (typeof v !== "number" || !Number.isFinite(v)) bad.push(key);
  }
  if (typeof rec.g !== "boolean") bad.push("grounded");
  if (typeof rec.anim !== "string") bad.push("anim");
  return bad;
}

export function findFirstDivergence(
  traceA: QaTracePoint[],
  traceB: QaTracePoint[],
  eventsA: QaEventRecord[],
  eventsB: QaEventRecord[],
  tolerances?: { posPx?: number; speed?: number; expectedTotalTicks?: number }
): QaDivergenceReport | null {
  if (!Array.isArray(traceA) || !Array.isArray(traceB) || traceA.length === 0 || traceB.length === 0) {
    return { tick: 0, fields: ["empty_trace"], window: [] };
  }
  const posTol = tolerances?.posPx ?? 0.05;
  const spdTol = tolerances?.speed ?? 0.02;

  const mapA = new Map<number, QaTracePoint>();
  const mapB = new Map<number, QaTracePoint>();

  for (const [src, targetMap] of [
    [traceA, mapA],
    [traceB, mapB],
  ] as const) {
    for (const pt of src) {
      const bad = validateTracePointFields(pt);
      const rawT =
        typeof pt === "object" && pt !== null && typeof (pt as { t?: unknown }).t === "number" && Number.isFinite((pt as { t: number }).t)
          ? (pt as { t: number }).t
          : 0;
      if (bad.length > 0) {
        return {
          tick: rawT,
          fields: bad,
          window: [
            {
              t: rawT,
              a: src === traceA ? (pt ?? null) : (mapA.get(rawT) ?? null),
              b: src === traceB ? (pt ?? null) : (mapB.get(rawT) ?? null),
              eventsA: [],
              eventsB: [],
            },
          ],
        };
      }
      if (targetMap.has(pt.t)) {
        return {
          tick: pt.t,
          fields: ["duplicate_tick"],
          window: [],
        };
      }
      targetMap.set(pt.t, pt);
    }
  }

  const evMapA = new Map<number, string[]>();
  const evMapB = new Map<number, string[]>();
  for (const ev of eventsA) {
    const arr = evMapA.get(ev.tick) ?? [];
    arr.push(ev.type);
    evMapA.set(ev.tick, arr);
  }
  for (const ev of eventsB) {
    const arr = evMapB.get(ev.tick) ?? [];
    arr.push(ev.type);
    evMapB.set(ev.tick, arr);
  }

  const tickSet = new Set<number>([...mapA.keys(), ...mapB.keys(), ...evMapA.keys(), ...evMapB.keys()]);
  if (tolerances?.expectedTotalTicks !== undefined && Number.isFinite(tolerances.expectedTotalTicks)) {
    const maxExpected = Math.max(0, Math.floor(tolerances.expectedTotalTicks));
    for (let t = 0; t <= maxExpected; t++) {
      tickSet.add(t);
    }
  }
  const allTicks = [...tickSet].sort((a, b) => a - b);

  const checkNum = (
    a: QaTracePoint,
    b: QaTracePoint,
    key: "x" | "y" | "vx" | "vy" | "v",
    tol: number,
    fields: string[]
  ) => {
    const av = a[key];
    const bv = b[key];
    if (
      typeof av !== "number" ||
      !Number.isFinite(av) ||
      typeof bv !== "number" ||
      !Number.isFinite(bv) ||
      Math.abs(av - bv) > tol
    ) {
      fields.push(key);
    }
  };

  for (const t of allTicks) {
    const a = mapA.get(t) ?? null;
    const b = mapB.get(t) ?? null;
    const ea = [...(evMapA.get(t) ?? [])].sort();
    const eb = [...(evMapB.get(t) ?? [])].sort();
    const fields: string[] = [];

    if (!a || !b) {
      fields.push("missing_tick");
    } else {
      checkNum(a, b, "x", posTol, fields);
      checkNum(a, b, "y", posTol, fields);
      checkNum(a, b, "vx", spdTol, fields);
      checkNum(a, b, "vy", spdTol, fields);
      checkNum(a, b, "v", spdTol, fields);
      if (typeof a.g !== "boolean" || typeof b.g !== "boolean" || a.g !== b.g) fields.push("grounded");
      if (typeof a.anim !== "string" || typeof b.anim !== "string" || a.anim !== b.anim) fields.push("anim");
    }
    if (ea.join(",") !== eb.join(",")) {
      fields.push("events");
    }

    if (fields.length > 0) {
      const windowTicks = [t - 1, t, t + 1].filter((wt) => wt >= 0);
      return {
        tick: t,
        fields,
        window: windowTicks.map((wt) => ({
          t: wt,
          a: mapA.get(wt) ?? null,
          b: mapB.get(wt) ?? null,
          eventsA: evMapA.get(wt) ?? [],
          eventsB: evMapB.get(wt) ?? [],
        })),
      };
    }
  }

  return null;
}

export function reconcileWarpedAnimAndPose(player: PlayerState): void {
  if (!player.grounded) {
    player.normalX = 0;
    player.normalY = -1;
    player.surfaceAngle = 0;
    player.spriteAngle = 0;
    player.animState = player.vy * player.gravDir < 0 ? "JUMP_RISE" : "JUMP_FALL";
    return;
  }
  const absSpd = Math.max(Math.abs(player.groundSpeed), Math.hypot(player.vx, player.vy));
  if (absSpd >= PHYSICS.overdriveThreshold) {
    player.animState = "MACH";
  } else if (absSpd >= 2.2) {
    player.animState = "RUN";
  } else if (absSpd >= 0.25) {
    player.animState = "WALK";
  } else {
    player.animState = "IDLE";
  }
}

export function applyScenarioStartToState(
  player: PlayerState,
  camera: CameraState,
  world: GymWorld,
  start: QaScenarioStart,
  edgeState: QaEdgeState,
  scenarioId = "scenario"
): number | null {
  if (start.checkpoint) {
    Object.assign(player, structuredClone(start.checkpoint.player));
    Object.assign(camera, structuredClone(start.checkpoint.camera));
    edgeState.jump = start.checkpoint.prevSyntheticJump;
    edgeState.aux = start.checkpoint.prevSyntheticAux;
    edgeState.down = start.checkpoint.prevSyntheticDown;
    const maxSlots = player.speciesMode === "ROLY" ? 7 : 8;
    if (player.activeAux > maxSlots) player.activeAux = maxSlots as AuxSlot;
    return start.checkpoint.elapsedSec;
  }

  let targetX = start.x;
  let targetY = start.y;
  let snap = start.snapToGround ?? false;
  if (start.section) {
    const preset = GYM_SECTIONS.find((s) => s.id === start.section);
    if (!preset) {
      throw new Error(`Unknown gym section "${start.section}" in scenario "${scenarioId}".`);
    }
    targetX = preset.x;
    targetY = preset.y;
    snap = start.snapToGround ?? preset.snapToGround;
  }

  if (targetX !== undefined && targetY !== undefined) {
    player.x = targetX;
    player.y = targetY;
    player.gravDir = 1;
    player.wallSliding = false;
    player.crouching = false;
    player.rolling = false;
    player.sliding = false;
    player.diveCurling = false;
    player.dropCurlActive = false;
    player.activeChainId = null;
    player.loopLayer = 0;

    if (start.resetVelocity !== false) {
      player.vx = 0;
      player.vy = 0;
      player.groundSpeed = 0;
    }
    if (start.speciesMode !== undefined) player.speciesMode = start.speciesMode;
    if (start.rollMode !== undefined) player.rollMode = start.rollMode;
    if (start.speedUpgradeStacks !== undefined) player.speedUpgradeStacks = start.speedUpgradeStacks;
    if (start.activeAux !== undefined) player.activeAux = start.activeAux;
    const maxSlots = player.speciesMode === "ROLY" ? 7 : 8;
    if (player.activeAux > maxSlots) player.activeAux = maxSlots as AuxSlot;
    if (start.facing !== undefined) player.facing = start.facing;

    if (snap) {
      if (!snapPlayerToNearestGround(player, world, targetX, targetY)) {
        player.x = targetX;
        player.y = targetY - PHYSICS.standRadius;
        player.grounded = false;
      }
    } else {
      player.grounded = false;
    }
    if (start.vx !== undefined) player.vx = start.vx;
    if (start.vy !== undefined) player.vy = start.vy;
    if (start.groundSpeed !== undefined) player.groundSpeed = start.groundSpeed;
    reconcileWarpedAnimAndPose(player);
    snapCamera(camera, player, world);
  }
  return null;
}

export function runScenarioHeadless(
  scenario: QaScenario,
  providedWorld?: GymWorld
): QaHeadlessResult {
  const world = providedWorld ?? buildGymWorld();
  const player = createPlayer();
  snapPlayerToGround(player, world);
  const camera = createCamera(player, world);
  const edgeState: QaEdgeState = { jump: false, aux: false, down: false };

  applyScenarioStartToState(player, camera, world, scenario.start, edgeState, scenario.id);

  const queuedSpans = (scenario.inputs ?? []).map((span) => {
    const startOffset = span.startTick ?? span.tickOffset ?? 0;
    const endOffset = span.endTick ?? span.tickOffset ?? startOffset;
    return {
      startAbs: Math.max(0, startOffset),
      endAbs: Math.max(startOffset, endOffset),
      input: span.input,
    };
  });

  const totalTicks = Math.max(0, Math.floor(scenario.totalTicks));
  const events: QaEventRecord[] = [];
  const trace: QaTracePoint[] = [
    {
      t: 0,
      x: round2(player.x),
      y: round2(player.y),
      vx: round3(player.vx),
      vy: round3(player.vy),
      v: round3(Math.hypot(player.vx, player.vy)),
      g: player.grounded,
      anim: player.animState,
    },
  ];

  let peakSpeed = Math.hypot(player.vx, player.vy);
  let stallTicks = 0;
  let stallAnchorX = player.x;
  let stallAnchorY = player.y;
  const nonFiniteTicks: number[] = [];
  const stallEvents: Array<{ tick: number; x: number; y: number; durationTicks: number }> = [];

  for (let tick = 0; tick < totalTicks; tick++) {
    const queued = resolveQueuedPayload(queuedSpans, tick);
    const snap = materializeSyntheticInput(queued ?? {}, player, camera, edgeState);
    const stepEvents = stepPlayer(player, snap, world);
    const nextTick = tick + 1;

    const spd = Math.hypot(player.vx, player.vy);
    if (Number.isFinite(spd) && spd > peakSpeed) peakSpeed = spd;
    if (
      !Number.isFinite(player.x) ||
      !Number.isFinite(player.y) ||
      !Number.isFinite(player.vx) ||
      !Number.isFinite(player.vy)
    ) {
      nonFiniteTicks.push(nextTick);
    }

    const holdingMove = (snap.left || snap.right) && !snap.down;
    if (holdingMove && !player.crouching && !player.drillActive && !player.grappleActive) {
      if (Math.hypot(player.x - stallAnchorX, player.y - stallAnchorY) < 4) {
        stallTicks += 1;
        if (stallTicks >= 48) {
          stallEvents.push({
            tick: nextTick,
            x: round2(player.x),
            y: round2(player.y),
            durationTicks: stallTicks,
          });
          stallTicks = 0;
          stallAnchorX = player.x;
          stallAnchorY = player.y;
        }
      } else {
        stallTicks = 0;
        stallAnchorX = player.x;
        stallAnchorY = player.y;
      }
    } else {
      stallTicks = 0;
      stallAnchorX = player.x;
      stallAnchorY = player.y;
    }

    for (const ev of stepEvents) {
      events.push({
        tick: nextTick,
        playerTick: player.ticks,
        type: ev.type,
        x: round2(ev.x),
        y: round2(ev.y),
        ...(ev.intensity !== undefined ? { intensity: round3(ev.intensity) } : {}),
        ...(ev.toyId !== undefined ? { toyId: ev.toyId } : {}),
      });
    }

    if (stepEvents.some((e) => e.type === "respawn")) {
      snapCamera(camera, player, world);
    } else {
      updateCamera(camera, player, world);
    }

    trace.push({
      t: nextTick,
      x: round2(player.x),
      y: round2(player.y),
      vx: round3(player.vx),
      vy: round3(player.vy),
      v: round3(Math.hypot(player.vx, player.vy)),
      g: player.grounded,
      anim: player.animState,
    });
  }

  const endState = {
    x: round2(player.x),
    y: round2(player.y),
    vx: round3(player.vx),
    vy: round3(player.vy),
    speed: round3(Math.hypot(player.vx, player.vy)),
    grounded: player.grounded,
    animState: player.animState,
    brokenBarrierCount: Object.values(player.brokenBarriers).filter((t) => t > 0).length,
  };
  const runMetrics: QaRunMetrics = {
    harnessTicks: totalTicks,
    peakSpeed: round3(peakSpeed),
    nonFiniteTicks,
    stallEvents,
  };
  const failures = evaluateScenarioAssertions(scenario, endState, events, runMetrics);
  const uniqueEvents = [...new Set(events.map((e) => e.type))].sort();

  return {
    id: scenario.id,
    passed: failures.length === 0,
    failures,
    peakSpeed: runMetrics.peakSpeed,
    endState,
    uniqueEvents,
    events,
    trace,
    runMetrics,
  };
}
