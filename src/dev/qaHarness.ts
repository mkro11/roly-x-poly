import { Container, Graphics, RenderTexture, Sprite, type Application, type Spritesheet } from "pixi.js";
import type { SynthSfx } from "../audio/sfx";
import { NATIVE_H, NATIVE_W } from "../constants";
import { createEmptyInput, type AuxSlot, type InputManager, type InputSnapshot } from "../input";
import type { HudRenderer, HudVisualSnapshot } from "../render/hud";
import type { MapRenderer } from "../render/mapRenderer";
import type { PlayerRenderer, PlayerVisualSnapshot } from "../render/playerRenderer";
import { cancelAllAux, getAuxName } from "../sim/auxMobility";
import { snapCamera, updateCamera, type CameraState } from "../sim/camera";
import {
  createPlayer,
  snapPlayerToGround,
  stepPlayer,
  type PlayerState,
  type RollControlMode,
  type SimEvent,
  type SpeciesMode,
  type SpeedUpgradeStacks,
} from "../sim/player";
import type { GymWorld } from "../world/geometry";
import {
  GYM_SECTIONS,
  applyScenarioStartToState,
  createMulberry32,
  materializeSyntheticInput,
  reconcileWarpedAnimAndPose,
  resolveQueuedPayload,
  round2,
  round3,
  snapPlayerToNearestGround,
  type GymSectionPreset,
  type QaCheckpoint,
  type QaEdgeState,
  type QaEventRecord,
  type QaInputPayload,
  type QaInputSpan,
  type QaPerfStressSpec,
  type QaRunMetrics,
  type QaScenario,
  type QaScenarioStart,
  type QaTracePoint,
  type QaWarpOptions,
} from "./scenarioCore";

export { GYM_SECTIONS };
export type {
  GymSectionPreset,
  QaCheckpoint,
  QaEventRecord,
  QaInputPayload,
  QaInputSpan,
  QaPerfStressSpec,
  QaRunMetrics,
  QaScenario,
  QaScenarioStart,
  QaTracePoint,
  QaWarpOptions,
};

export interface QaBookmark {
  id: number;
  tick: number;
  label: string;
}

export interface QaReproBufferInfo {
  segmentId: number;
  count: number;
  cursor: number;
  currentTick: number;
  minTick: number;
  maxTick: number;
  bookmarks: QaBookmark[];
}

export interface QaStateSnapshot {
  x: number;
  y: number;
  vx: number;
  vy: number;
  speed: number;
  groundSpeed: number;
  grounded: boolean;
  rolling: boolean;
  gyroRollActive: boolean;
  diveCurling: boolean;
  sliding: boolean;
  wallSliding: boolean;
  crouching: boolean;
  facing: number;
  speciesMode: string;
  rollMode: string;
  speedUpgradeStacks: number;
  animState: string;
  loopLayer: number;
  gravDir: number;
  activeAux: number;
  grappleActive: boolean;
  grappleShotState: string | null;
  grappleMode: string;
  grappleTargetKind: string | null;
  grapplePreviewKind: string | null;
  glideActive: boolean;
  glideDiveCharge: number;
  glideBraking: boolean;
  zeroGActive: boolean;
  blinkActive: boolean;
  drillActive: boolean;
  thrusterActive: boolean;
  shrapnelCount: number;
  brokenBarrierCount: number;
  dropCurlActive: boolean;
  ticks: number;
  harnessTick: number;
  camX: number;
  camY: number;
  camZoom: number;
  activeChainId: string | null;
  normalY: number;
  seed: number;
  paused: boolean;
  scenarioActive: boolean;
  timeScale: number;
  stageClockSec: number;
}

export interface QaPercentileStats {
  p50: number;
  p95: number;
  p99: number;
}

export interface QaPerfSnapshot {
  samples: number;
  simSamples: number;
  renderSamples: number;
  frameSamples: number;
  frameMs: QaPercentileStats;
  simMs: QaPercentileStats;
  renderMs: QaPercentileStats;
  rendererWidth: number;
  rendererHeight: number;
  stageChildren: number;
  activeSprites: number;
  activeParticles: number;
  activeAfterimages: number;
  activeDecalChunks: number;
  jsHeapMB: number | null;
  stressActive: boolean;
  stressSprites: number;
  stressParticles: number;
  stressDecalChunks: number;
}

export interface RolyDebugAPI {
  getState: () => QaStateSnapshot;
  toggleDebugHud: () => void;
  toggleQaOverlay: () => void;
  setSeed: (seed: number) => void;
  pause: () => void;
  resume: () => void;
  isPaused: () => boolean;
  setTimeScale: (scale: number) => void;
  getTimeScale: () => number;
  setAux: (slot: AuxSlot) => QaStateSnapshot;
  setSpeciesMode: (mode: SpeciesMode) => QaStateSnapshot;
  setRollMode: (mode: RollControlMode) => QaStateSnapshot;
  setSpeedUpgradeStacks: (stacks: SpeedUpgradeStacks) => QaStateSnapshot;
  stepTicks: (
    count: number,
    overrideInput?: QaInputPayload,
    opts?: { useLiveInput?: boolean; stickyInput?: QaInputPayload; renderEveryTick?: boolean }
  ) => { ticks: number; events: QaEventRecord[]; state: QaStateSnapshot };
  enqueueInputs: (spans: QaInputSpan[]) => void;
  clearQueuedInputs: () => void;
  takeControl: () => void;
  warp: (x: number, y: number, opts?: QaWarpOptions) => QaStateSnapshot;
  warpToSection: (sectionId: string, opts?: QaWarpOptions) => QaStateSnapshot;
  listSections: () => GymSectionPreset[];
  setStageClock: (secondsRemaining: number) => void;
  getEventLog: (opts?: { sinceTick?: number; clear?: boolean; limit?: number }) => QaEventRecord[];
  getTrace: () => QaTracePoint[];
  getPerf: () => QaPerfSnapshot;
  getRunMetrics: () => QaRunMetrics;
  setPerfStress: (spec: QaPerfStressSpec) => QaPerfSnapshot;
  resetRun: () => QaStateSnapshot;
  getReproBufferInfo: () => QaReproBufferInfo;
  scrubToBufferIndex: (index: number) => QaStateSnapshot;
  rewindTicks: (n: number) => QaStateSnapshot;
  resumeFromScrub: () => void;
  saveBookmark: (label?: string) => QaBookmark;
  jumpToBookmark: (id: number) => QaStateSnapshot;
  screenToWorld: (clientX: number, clientY: number) => { x: number; y: number };
  exportReproScenario: (opts?: {
    id?: string;
    title?: string;
    ticks?: number;
    startTick?: number;
    endTick?: number;
    startIndex?: number;
    endIndex?: number;
  }) => QaScenario;
  prepareScenario: (scenario: QaScenario, opts?: { paused?: boolean }) => QaStateSnapshot;
  playScenario: (scenario: QaScenario) => void;
}

interface ReproVisualState {
  player: PlayerVisualSnapshot;
  hud: HudVisualSnapshot;
}

interface ReproStateNode {
  tick: number;
  checkpoint: QaCheckpoint;
  visual: ReproVisualState;
  lastSnap?: InputSnapshot;
}

interface ReproInputEdge {
  tick: number;
  input: InputSnapshot;
}

interface StoredBookmark extends QaBookmark {
  checkpoint: QaCheckpoint;
  visual: ReproVisualState;
  lastSnap?: InputSnapshot;
  trace: QaTracePoint[];
  events: QaEventRecord[];
  peakSpeed: number;
  nonFiniteTicks: number[];
  stallEvents: Array<{ tick: number; x: number; y: number; durationTicks: number }>;
}

interface QaHarnessContext {
  app: Application;
  sheet: Spritesheet;
  world: GymWorld;
  player: PlayerState;
  camera: CameraState;
  mapRenderer: MapRenderer;
  playerRenderer: PlayerRenderer;
  hud: HudRenderer;
  sfx: SynthSfx;
  input: InputManager;
  onToggleQaOverlay: () => void;
}

export interface QaHarnessHandle {
  api: RolyDebugAPI;
  stepSingleTick: (liveInput: InputSnapshot, opts?: { muteAudio?: boolean }) => SimEvent[];
  recordLiveFrame: (frameMs: number, simMs: number, renderMs: number) => void;
  getRecentEvents: (limit?: number) => QaEventRecord[];
  isPaused: () => boolean;
  isScenarioActive: () => boolean;
  getTimeScale: () => number;
  renderNow: () => void;
  getLastInput: () => InputSnapshot | undefined;
  getElapsedSec: () => number;
}

const EVENT_LOG_MAX = 4000;
const TRACE_MAX = 7201;
const PERF_RING_MAX = 600;
const REPRO_BUFFER_MAX = 600;

function computePercentiles(values: number[]): QaPercentileStats {
  if (values.length === 0) return { p50: 0, p95: 0, p99: 0 };
  const sorted = [...values].sort((a, b) => a - b);
  const pick = (q: number) => {
    const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * q)));
    return round2(sorted[idx]);
  };
  return { p50: pick(0.5), p95: pick(0.95), p99: pick(0.99) };
}

function payloadsEqual(a: QaInputPayload, b: QaInputPayload): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function mergeStickyWithEdges(
  live: InputSnapshot,
  sticky: QaInputPayload | undefined,
  prevCombined: QaEdgeState
): InputSnapshot {
  const merged: InputSnapshot = { ...live };
  const stickyJump = Boolean(sticky?.jumpHeld);
  const stickyAux = Boolean(sticky?.auxHeld);
  const stickyDown = Boolean(sticky?.down);
  if (sticky?.left) merged.left = true;
  if (sticky?.right) merged.right = true;
  if (sticky?.up) merged.up = true;
  if (stickyDown) merged.down = true;
  if (stickyJump) merged.jumpHeld = true;
  if (stickyAux) merged.auxHeld = true;
  if (sticky?.reelInHeld) merged.reelInHeld = true;

  merged.jumpPressed =
    (!prevCombined.jump && (merged.jumpHeld || live.jumpPressed)) ||
    (prevCombined.jump && !stickyJump && live.jumpReleased && live.jumpPressed);
  merged.jumpReleased =
    (!merged.jumpHeld && prevCombined.jump) ||
    (!stickyJump && live.jumpPressed && live.jumpReleased);

  merged.auxPressed =
    (!prevCombined.aux && (merged.auxHeld || live.auxPressed)) ||
    (prevCombined.aux && !stickyAux && live.auxReleased && live.auxPressed);
  merged.auxReleased =
    (!merged.auxHeld && prevCombined.aux) ||
    (!stickyAux && live.auxPressed && live.auxReleased);

  merged.downPressed =
    (!prevCombined.down && (merged.down || live.downPressed)) ||
    (prevCombined.down && !stickyDown && live.downReleased && live.downPressed);
  merged.downReleased =
    (!merged.down && prevCombined.down) ||
    (!stickyDown && live.downPressed && live.downReleased);

  prevCombined.jump = merged.jumpHeld;
  prevCombined.aux = merged.auxHeld;
  prevCombined.down = merged.down;
  return merged;
}

export function attachQaHarness(ctx: QaHarnessContext): QaHarnessHandle {
  const { app, sheet, world, player, camera, mapRenderer, playerRenderer, hud, sfx, input } = ctx;

  let seed = 1337;
  let paused = false;
  let scenarioActive = false;
  let timeScale = 1;
  let stageClockSec = 0;
  let elapsedSec = 0;
  let harnessTick = 0;
  let lastSnap: InputSnapshot | undefined;
  let prevAux: AuxSlot = player.activeAux;
  let playbackStopTick: number | null = null;
  let scrubCursor = -1;
  let segmentId = 0;
  let nextBookmarkId = 1;

  const edgeState: QaEdgeState = { jump: false, aux: false, down: false };
  const liveCombinedEdge: QaEdgeState = { jump: false, aux: false, down: false };

  let peakSpeed = 0;
  let stallTicks = 0;
  let stallAnchorX = player.x;
  let stallAnchorY = player.y;
  const nonFiniteTicks: number[] = [];
  const stallEvents: Array<{ tick: number; x: number; y: number; durationTicks: number }> = [];

  const eventLog: QaEventRecord[] = [];
  const traceRing: QaTracePoint[] = [];
  const reproStates: ReproStateNode[] = [];
  const reproInputs: ReproInputEdge[] = [];
  const bookmarks: StoredBookmark[] = [];
  const frameRing: number[] = [];
  const simRing: number[] = [];
  const renderRing: number[] = [];
  const queuedSpans: Array<{ startAbs: number; endAbs: number; input: QaInputPayload }> = [];

  // Neutral synthetic render-stress layer (for 60fps soak testing only)
  const stressLayer = new Container();
  stressLayer.visible = false;
  const stressParticleGfx = new Graphics();
  const stressSpritesPool: Array<{
    sprite: Sprite;
    baseOx: number;
    baseOy: number;
    phase: number;
    speed: number;
  }> = [];
  const stressParticlesPool: Array<{
    ox: number;
    oy: number;
    vx: number;
    vy: number;
    size: number;
    color: number;
  }> = [];
  const stressDecalChunks: Array<{ sprite: Sprite; texture: RenderTexture }> = [];
  let stressActive = false;
  let currentRenderW = NATIVE_W;
  let currentRenderH = NATIVE_H;
  mapRenderer.worldContainer.addChildAt(stressLayer, 0);

  const restoreNativeRenderTarget = () => {
    if (currentRenderW !== NATIVE_W || currentRenderH !== NATIVE_H) {
      app.renderer.resize(NATIVE_W, NATIVE_H);
      app.stage.scale.set(1, 1);
      currentRenderW = NATIVE_W;
      currentRenderH = NATIVE_H;
    }
  };

  const destroyStressLayer = () => {
    for (const item of stressSpritesPool) {
      stressLayer.removeChild(item.sprite);
      item.sprite.destroy();
    }
    stressSpritesPool.length = 0;
    stressParticlesPool.length = 0;
    stressParticleGfx.clear();
    if (stressParticleGfx.parent === stressLayer) {
      stressLayer.removeChild(stressParticleGfx);
    }
    for (const chunk of stressDecalChunks) {
      stressLayer.removeChild(chunk.sprite);
      chunk.sprite.destroy();
      chunk.texture.destroy(true);
    }
    stressDecalChunks.length = 0;
    stressLayer.visible = false;
    stressActive = false;
    restoreNativeRenderTarget();
  };

  const updateStressVisuals = () => {
    if (!stressActive) return;
    const t = harnessTick;
    for (let i = 0; i < stressSpritesPool.length; i++) {
      const s = stressSpritesPool[i];
      s.sprite.x = Math.round(camera.x + s.baseOx + Math.sin(t * s.speed + s.phase) * 26);
      s.sprite.y = Math.round(camera.y + s.baseOy + Math.cos(t * s.speed * 0.8 + s.phase) * 14);
      s.sprite.rotation = Math.sin(t * 0.04 + s.phase) * 0.4;
    }

    stressParticleGfx.clear();
    const wrapW = NATIVE_W + 120;
    const wrapH = NATIVE_H + 80;
    for (let i = 0; i < stressParticlesPool.length; i++) {
      const pt = stressParticlesPool[i];
      const px = camera.x - 40 + ((((pt.ox + t * pt.vx) % wrapW) + wrapW) % wrapW);
      const py = camera.y - 30 + ((((pt.oy + t * pt.vy) % wrapH) + wrapH) % wrapH);
      stressParticleGfx.rect(Math.round(px), Math.round(py), pt.size, pt.size).fill({
        color: pt.color,
        alpha: 0.55,
      });
    }

    for (let i = 0; i < stressDecalChunks.length; i++) {
      stressDecalChunks[i].sprite.x = Math.round(camera.x - 32 + i * 192);
      stressDecalChunks[i].sprite.y = Math.round(camera.y + NATIVE_H - 170);
    }
  };

  const configurePerfStress = (spec: QaPerfStressSpec): QaPerfSnapshot => {
    destroyStressLayer();
    if (!spec.enabled) {
      renderNow();
      return api.getPerf();
    }

    if (
      spec.renderWidth &&
      spec.renderHeight &&
      spec.renderWidth >= NATIVE_W &&
      spec.renderHeight >= NATIVE_H
    ) {
      app.renderer.resize(spec.renderWidth, spec.renderHeight);
      app.stage.scale.set(spec.renderWidth / NATIVE_W, spec.renderHeight / NATIVE_H);
      currentRenderW = spec.renderWidth;
      currentRenderH = spec.renderHeight;
    }

    const rng = createMulberry32(seed ^ 0x9e3779b9);
    const spriteCount = Math.max(0, Math.min(1000, Math.floor(spec.sprites ?? 0)));
    const particleCount = Math.max(0, Math.min(2000, Math.floor(spec.particles ?? 0)));
    const decalCount = Math.max(0, Math.min(12, Math.floor(spec.decalChunks ?? 0)));

    const texPool = sheet.animations["roll"] ?? sheet.animations["idle"];
    const basePalette = [0x4780da, 0x26c8f0, 0xffd666, 0xb678ff];

    for (let i = 0; i < decalCount; i++) {
      const rt = RenderTexture.create({ width: 256, height: 256 });
      const brush = new Graphics();
      const tint = basePalette[i % basePalette.length];
      for (let d = 0; d < 28; d++) {
        brush
          .circle(16 + rng() * 224, 16 + rng() * 224, 4 + rng() * 14)
          .fill({ color: tint, alpha: 0.28 + rng() * 0.2 });
      }
      app.renderer.render({ container: brush, target: rt });
      brush.destroy();
      const tile = new Sprite(rt);
      tile.alpha = 0.6;
      stressLayer.addChild(tile);
      stressDecalChunks.push({ sprite: tile, texture: rt });
    }

    for (let i = 0; i < spriteCount; i++) {
      const sp = new Sprite(texPool[i % texPool.length]);
      sp.anchor.set(0.5, 0.5);
      sp.scale.set(0.55 + (i % 3) * 0.12);
      sp.alpha = 0.35;
      sp.tint = basePalette[i % basePalette.length];
      stressLayer.addChild(sp);
      stressSpritesPool.push({
        sprite: sp,
        baseOx: rng() * (NATIVE_W + 80) - 40,
        baseOy: rng() * (NATIVE_H + 40) - 20,
        phase: rng() * Math.PI * 2,
        speed: 0.02 + rng() * 0.05,
      });
    }

    stressLayer.addChild(stressParticleGfx);
    for (let i = 0; i < particleCount; i++) {
      stressParticlesPool.push({
        ox: rng() * (NATIVE_W + 120),
        oy: rng() * (NATIVE_H + 80),
        vx: -2.0 + rng() * 4.0,
        vy: -1.5 + rng() * 3.0,
        size: rng() > 0.5 ? 2 : 3,
        color: basePalette[i % basePalette.length],
      });
    }

    stressActive = true;
    stressLayer.visible = true;
    updateStressVisuals();
    renderNow();
    return api.getPerf();
  };

  const pushTracePoint = () => {
    traceRing.push({
      t: harnessTick,
      x: round2(player.x),
      y: round2(player.y),
      vx: round3(player.vx),
      vy: round3(player.vy),
      v: round3(Math.hypot(player.vx, player.vy)),
      g: player.grounded,
      anim: player.animState,
    });
    if (traceRing.length > TRACE_MAX) traceRing.shift();
  };

  const pushEvent = (rec: QaEventRecord) => {
    eventLog.push(rec);
    if (eventLog.length > EVENT_LOG_MAX) {
      eventLog.splice(0, eventLog.length - EVENT_LOG_MAX);
    }
  };

  const pushPerfSample = (ring: number[], ms: number) => {
    if (!Number.isFinite(ms) || ms < 0) return;
    ring.push(ms);
    if (ring.length > PERF_RING_MAX) ring.shift();
  };

  const makeCheckpoint = (): QaCheckpoint => ({
    player: structuredClone(player),
    camera: structuredClone(camera),
    elapsedSec,
    prevSyntheticJump: edgeState.jump,
    prevSyntheticAux: edgeState.aux,
    prevSyntheticDown: edgeState.down,
  });

  const applyCheckpoint = (cp: QaCheckpoint, visual?: ReproVisualState) => {
    Object.assign(player, structuredClone(cp.player));
    Object.assign(camera, structuredClone(cp.camera));
    elapsedSec = cp.elapsedSec;
    edgeState.jump = cp.prevSyntheticJump;
    edgeState.aux = cp.prevSyntheticAux;
    edgeState.down = cp.prevSyntheticDown;
    const maxSlots = player.speciesMode === "ROLY" ? 7 : 8;
    if (player.activeAux > maxSlots) {
      player.activeAux = maxSlots as AuxSlot;
    }
    prevAux = player.activeAux;
    input.setCurrentSlot(player.activeAux, maxSlots);
    if (visual) {
      playerRenderer.restoreVisualState(visual.player, player);
      hud.restoreState(visual.hud);
    } else {
      playerRenderer.clearTransientFx(player);
    }
  };

  const captureStateNode = (): ReproStateNode => ({
    tick: harnessTick,
    checkpoint: makeCheckpoint(),
    visual: {
      player: playerRenderer.captureVisualState(),
      hud: hud.captureState(),
    },
    ...(lastSnap ? { lastSnap: { ...lastSnap } } : {}),
  });

  const startNewReproSegment = () => {
    segmentId += 1;
    reproStates.length = 0;
    reproInputs.length = 0;
    scrubCursor = -1;
    reproStates.push(captureStateNode());
  };

  const getCurrentStateIndex = (): number =>
    scrubCursor === -1 ? Math.max(0, reproStates.length - 1) : scrubCursor;

  const truncateFutureAtScrub = () => {
    if (scrubCursor === -1) return;
    if (scrubCursor < reproStates.length - 1) {
      reproStates.splice(scrubCursor + 1);
      reproInputs.splice(scrubCursor);
    }
    while (traceRing.length > 0 && traceRing[traceRing.length - 1].t > harnessTick) {
      traceRing.pop();
    }
    if (traceRing.length === 0 || traceRing[traceRing.length - 1].t !== harnessTick) {
      pushTracePoint();
    }
    while (eventLog.length > 0 && eventLog[eventLog.length - 1].tick > harnessTick) {
      eventLog.pop();
    }
    for (let i = nonFiniteTicks.length - 1; i >= 0; i--) {
      if (nonFiniteTicks[i] > harnessTick) nonFiniteTicks.splice(i, 1);
    }
    for (let i = stallEvents.length - 1; i >= 0; i--) {
      if (stallEvents[i].tick > harnessTick) stallEvents.splice(i, 1);
    }
    peakSpeed = Math.hypot(player.vx, player.vy);
    for (const pt of traceRing) {
      if (Number.isFinite(pt.v) && pt.v > peakSpeed) peakSpeed = pt.v;
    }
    stallTicks = 0;
    stallAnchorX = player.x;
    stallAnchorY = player.y;
    clearQueuedInputs();
    scrubCursor = -1;
  };

  const buildState = (): QaStateSnapshot => ({
    x: round2(player.x),
    y: round2(player.y),
    vx: round3(player.vx),
    vy: round3(player.vy),
    speed: round3(Math.hypot(player.vx, player.vy)),
    groundSpeed: round3(player.groundSpeed),
    grounded: player.grounded,
    rolling: player.rolling,
    gyroRollActive: player.gyroRollActive,
    diveCurling: player.diveCurling,
    sliding: player.sliding,
    wallSliding: player.wallSliding,
    crouching: player.crouching,
    facing: player.facing,
    speciesMode: player.speciesMode,
    rollMode: player.rollMode,
    speedUpgradeStacks: player.speedUpgradeStacks,
    animState: player.animState,
    loopLayer: player.loopLayer,
    gravDir: player.gravDir,
    activeAux: player.activeAux,
    grappleActive: player.grappleActive,
    grappleShotState: player.grappleShot?.state ?? null,
    grappleMode: player.grappleMode,
    grappleTargetKind: player.grappleTarget?.kind ?? null,
    grapplePreviewKind: player.grapplePreview?.kind ?? null,
    glideActive: player.glideActive,
    glideDiveCharge: round2(player.glideDiveCharge),
    glideBraking: player.glideBraking,
    zeroGActive: player.zeroGActive,
    blinkActive: player.blinkActive,
    drillActive: player.drillActive,
    thrusterActive: player.thrusterActive,
    shrapnelCount: player.shrapnel.length,
    brokenBarrierCount: Object.values(player.brokenBarriers).filter((t) => t > 0).length,
    dropCurlActive: player.dropCurlActive,
    ticks: player.ticks,
    harnessTick,
    camX: Number(camera.x.toFixed(1)),
    camY: Number(camera.y.toFixed(1)),
    camZoom: round3(camera.zoom),
    activeChainId: player.activeChainId,
    normalY: round3(player.normalY),
    seed,
    paused,
    scenarioActive,
    timeScale,
    stageClockSec,
  });

  const renderNow = () => {
    updateStressVisuals();
    mapRenderer.update(camera, player, elapsedSec, lastSnap);
    playerRenderer.update(player, elapsedSec, lastSnap);
    hud.update(player, lastSnap);
    app.renderer.render(app.stage);
  };

  const resetSyntheticEdges = () => {
    edgeState.jump = false;
    edgeState.aux = false;
    edgeState.down = false;
  };

  const resetLiveCombinedEdge = (snap?: InputSnapshot) => {
    liveCombinedEdge.jump = Boolean(snap?.jumpHeld);
    liveCombinedEdge.aux = Boolean(snap?.auxHeld);
    liveCombinedEdge.down = Boolean(snap?.down);
  };

  const resetRunMetrics = () => {
    peakSpeed = Math.hypot(player.vx, player.vy);
    stallTicks = 0;
    stallAnchorX = player.x;
    stallAnchorY = player.y;
    nonFiniteTicks.length = 0;
    stallEvents.length = 0;
  };

  const recordPerTickMetrics = (snap: InputSnapshot) => {
    const spd = Math.hypot(player.vx, player.vy);
    if (Number.isFinite(spd) && spd > peakSpeed) {
      peakSpeed = spd;
    }
    if (
      !Number.isFinite(player.x) ||
      !Number.isFinite(player.y) ||
      !Number.isFinite(player.vx) ||
      !Number.isFinite(player.vy)
    ) {
      nonFiniteTicks.push(harnessTick);
    }

    const holdingMove = (snap.left || snap.right) && !snap.down;
    if (holdingMove && !player.crouching && !player.drillActive && !player.grappleActive) {
      if (Math.hypot(player.x - stallAnchorX, player.y - stallAnchorY) < 4) {
        stallTicks += 1;
        if (stallTicks >= 48) {
          stallEvents.push({
            tick: harnessTick,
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
  };

  const applyNonDestructiveAuxClamp = () => {
    const maxSlots = player.speciesMode === "ROLY" ? 7 : 8;
    if (player.activeAux > maxSlots) {
      player.activeAux = maxSlots as AuxSlot;
    }
    prevAux = player.activeAux;
    input.setCurrentSlot(player.activeAux, maxSlots);
  };

  const stepSingleTick = (
    liveInput: InputSnapshot,
    opts?: { muteAudio?: boolean; overrideInput?: QaInputPayload; liveAlreadyMerged?: boolean }
  ): SimEvent[] => {
    truncateFutureAtScrub();

    const beforeTick = harnessTick;
    const queued = resolveQueuedPayload(queuedSpans, harnessTick);
    let snap: InputSnapshot;
    if (opts?.overrideInput !== undefined) {
      snap = materializeSyntheticInput(opts.overrideInput, player, camera, edgeState);
      resetLiveCombinedEdge();
    } else if (queued !== null) {
      snap = materializeSyntheticInput(queued, player, camera, edgeState);
      resetLiveCombinedEdge();
    } else if (scenarioActive) {
      snap = materializeSyntheticInput({}, player, camera, edgeState);
      resetLiveCombinedEdge();
    } else {
      resetSyntheticEdges();
      snap = opts?.liveAlreadyMerged
        ? liveInput
        : mergeStickyWithEdges(liveInput, undefined, liveCombinedEdge);
    }

    lastSnap = snap;
    if (snap.mutePressed) sfx.toggleMute();
    if (snap.debugTogglePressed) hud.toggleDebug();

    const events = stepPlayer(player, snap, world);
    input.setCurrentSlot(player.activeAux, player.speciesMode === "ROLY" ? 7 : 8);

    if (player.activeAux !== prevAux) {
      prevAux = player.activeAux;
      hud.showToast(`[${player.activeAux}] ${getAuxName(player.activeAux)}`);
    }
    if (events.some((e) => e.type === "species_toggle")) {
      hud.showToast(player.speciesMode === "ROLY" ? "ROLY: ROLL (1-7)" : "BASE: SLIDE (1-8)");
    }
    if (events.some((e) => e.type === "roll_mode_toggle")) {
      hud.showToast(`ROLL: ${player.rollMode}`);
    }
    if (events.some((e) => e.type === "speed_upgrade_cycle")) {
      hud.showToast(`SPEED: +${player.speedUpgradeStacks}`);
    }

    harnessTick += 1;
    elapsedSec += 1 / 60;
    recordPerTickMetrics(snap);

    for (const ev of events) {
      pushEvent({
        tick: harnessTick,
        playerTick: player.ticks,
        type: ev.type,
        x: round2(ev.x),
        y: round2(ev.y),
        ...(ev.intensity !== undefined ? { intensity: round3(ev.intensity) } : {}),
        ...(ev.toyId !== undefined ? { toyId: ev.toyId } : {}),
      });
    }

    playerRenderer.handleEvents(events);
    playerRenderer.stepVisualTick(player);
    hud.stepTick();
    if (!opts?.muteAudio) {
      sfx.playEvents(events);
    }

    if (events.some((e) => e.type === "respawn")) {
      snapCamera(camera, player, world);
    } else {
      updateCamera(camera, player, world);
    }

    pushTracePoint();
    reproInputs.push({ tick: beforeTick, input: { ...snap } });
    reproStates.push(captureStateNode());
    while (reproInputs.length > REPRO_BUFFER_MAX) {
      reproInputs.shift();
      reproStates.shift();
    }
    scrubCursor = -1;

    if (playbackStopTick !== null && harnessTick >= playbackStopTick) {
      clearQueuedInputs();
      paused = true;
      hud.showToast("SCENARIO DONE");
    }
    return events;
  };

  const enqueueInputs = (spans: QaInputSpan[]) => {
    const baseTick = harnessTick;
    for (const span of spans) {
      const startOffset = span.startTick ?? span.tickOffset ?? 0;
      const endOffset = span.endTick ?? span.tickOffset ?? startOffset;
      queuedSpans.push({
        startAbs: baseTick + Math.max(0, startOffset),
        endAbs: baseTick + Math.max(startOffset, endOffset),
        input: span.input,
      });
    }
  };

  const clearQueuedInputs = () => {
    queuedSpans.length = 0;
    resetSyntheticEdges();
    playbackStopTick = null;
    scenarioActive = false;
  };

  const takeControl = () => {
    truncateFutureAtScrub();
    clearQueuedInputs();
    paused = false;
    hud.showToast("LIVE CONTROL");
  };

  const warp = (x: number, y: number, opts?: QaWarpOptions): QaStateSnapshot => {
    clearQueuedInputs();
    if (opts?.resetAux !== false) {
      cancelAllAux(player, [], world);
    }
    player.x = x;
    player.y = y;
    player.gravDir = 1;
    player.wallSliding = false;
    player.crouching = false;
    player.rolling = false;
    player.sliding = false;
    player.diveCurling = false;
    player.dropCurlActive = false;
    player.activeChainId = null;
    player.loopLayer = 0;

    if (opts?.resetVelocity !== false) {
      player.vx = 0;
      player.vy = 0;
      player.groundSpeed = 0;
    }
    if (opts?.speciesMode !== undefined) player.speciesMode = opts.speciesMode;
    if (opts?.rollMode !== undefined) player.rollMode = opts.rollMode;
    if (opts?.speedUpgradeStacks !== undefined) player.speedUpgradeStacks = opts.speedUpgradeStacks;
    if (opts?.activeAux !== undefined) player.activeAux = opts.activeAux;
    applyNonDestructiveAuxClamp();
    if (opts?.facing !== undefined) player.facing = opts.facing;

    if (opts?.snapToGround) {
      const savedVx = player.vx;
      const savedVy = player.vy;
      const savedGs = player.groundSpeed;
      const snapped = snapPlayerToNearestGround(player, world, x, y);
      if (!snapped) {
        player.x = x;
        player.y = y - 15;
        player.grounded = false;
      }
      if (opts.vx !== undefined) player.vx = opts.vx;
      else if (opts.resetVelocity === false) player.vx = savedVx;
      if (opts.vy !== undefined) player.vy = opts.vy;
      else if (opts.resetVelocity === false) player.vy = savedVy;
      if (opts.groundSpeed !== undefined) player.groundSpeed = opts.groundSpeed;
      else if (opts.resetVelocity === false) player.groundSpeed = savedGs;
    } else {
      player.grounded = false;
      if (opts?.vx !== undefined) player.vx = opts.vx;
      if (opts?.vy !== undefined) player.vy = opts.vy;
      if (opts?.groundSpeed !== undefined) player.groundSpeed = opts.groundSpeed;
    }

    reconcileWarpedAnimAndPose(player);
    snapCamera(camera, player, world);
    playerRenderer.clearTransientFx(player);
    resetLiveCombinedEdge();
    eventLog.length = 0;
    resetRunMetrics();
    traceRing.length = 0;
    pushTracePoint();
    startNewReproSegment();
    renderNow();
    return buildState();
  };

  const warpToSection = (sectionId: string, opts?: QaWarpOptions): QaStateSnapshot => {
    const preset = GYM_SECTIONS.find((s) => s.id === sectionId);
    if (!preset) {
      throw new Error(`Unknown gym section "${sectionId}".`);
    }
    return warp(preset.x, preset.y, {
      snapToGround: preset.snapToGround,
      ...opts,
    });
  };

  const resetRun = (): QaStateSnapshot => {
    destroyStressLayer();
    const fresh = createPlayer();
    Object.assign(player, fresh);
    snapPlayerToGround(player, world);
    snapCamera(camera, player, world);
    playerRenderer.reset(seed);
    hud.reset();
    prevAux = player.activeAux;
    input.setCurrentSlot(player.activeAux, player.speciesMode === "ROLY" ? 7 : 8);
    eventLog.length = 0;
    traceRing.length = 0;
    frameRing.length = 0;
    simRing.length = 0;
    renderRing.length = 0;
    scrubCursor = -1;
    clearQueuedInputs();
    resetLiveCombinedEdge();
    stageClockSec = 0;
    elapsedSec = 0;
    harnessTick = 0;
    lastSnap = undefined;
    resetRunMetrics();
    pushTracePoint();
    startNewReproSegment();
    renderNow();
    return buildState();
  };

  const scrubToBufferIndex = (index: number): QaStateSnapshot => {
    if (reproStates.length === 0) return buildState();
    const clamped = Math.max(0, Math.min(reproStates.length - 1, Math.floor(index)));
    paused = true;
    clearQueuedInputs();
    scrubCursor = clamped;
    const node = reproStates[clamped];
    applyCheckpoint(node.checkpoint, node.visual);
    harnessTick = node.tick;
    lastSnap = node.lastSnap ? { ...node.lastSnap } : undefined;
    resetLiveCombinedEdge(lastSnap);
    renderNow();
    return buildState();
  };

  const rewindTicks = (n: number): QaStateSnapshot => {
    if (reproStates.length === 0) return buildState();
    const baseIdx = getCurrentStateIndex();
    return scrubToBufferIndex(baseIdx - Math.max(1, Math.floor(n)));
  };

  const resumeFromScrub = () => {
    truncateFutureAtScrub();
    clearQueuedInputs();
    paused = false;
    hud.showToast(`RESUME t=${harnessTick}`);
  };

  const saveBookmark = (label?: string): QaBookmark => {
    const id = nextBookmarkId++;
    const keptTrace = traceRing.filter((pt) => pt.t <= harnessTick).map((pt) => ({ ...pt }));
    const keptEvents = eventLog.filter((ev) => ev.tick <= harnessTick).map((ev) => ({ ...ev }));
    const keptNonFinite = nonFiniteTicks.filter((t) => t <= harnessTick);
    const keptStalls = stallEvents.filter((st) => st.tick <= harnessTick).map((st) => ({ ...st }));
    let bmPeak = Math.hypot(player.vx, player.vy);
    for (const pt of keptTrace) {
      if (Number.isFinite(pt.v) && pt.v > bmPeak) bmPeak = pt.v;
    }
    const bm: StoredBookmark = {
      id,
      tick: harnessTick,
      label: label?.trim() || `BM #${id} (t=${harnessTick})`,
      checkpoint: makeCheckpoint(),
      visual: {
        player: playerRenderer.captureVisualState(),
        hud: hud.captureState(),
      },
      ...(lastSnap ? { lastSnap: { ...lastSnap } } : {}),
      trace: keptTrace,
      events: keptEvents,
      peakSpeed: bmPeak,
      nonFiniteTicks: keptNonFinite,
      stallEvents: keptStalls,
    };
    bookmarks.push(bm);
    if (bookmarks.length > 20) bookmarks.shift();
    hud.showToast(`SAVED ${bm.label}`);
    return { id: bm.id, tick: bm.tick, label: bm.label };
  };

  const jumpToBookmark = (id: number): QaStateSnapshot => {
    const found = bookmarks.find((b) => b.id === id);
    if (!found) {
      throw new Error(`Bookmark #${id} not found.`);
    }
    paused = true;
    clearQueuedInputs();
    applyCheckpoint(found.checkpoint, found.visual);
    harnessTick = found.tick;
    lastSnap = found.lastSnap ? { ...found.lastSnap } : undefined;
    resetLiveCombinedEdge(lastSnap);
    traceRing.length = 0;
    for (const pt of found.trace) traceRing.push({ ...pt });
    if (traceRing.length === 0 || traceRing[traceRing.length - 1].t !== harnessTick) {
      pushTracePoint();
    }
    eventLog.length = 0;
    for (const ev of found.events) eventLog.push({ ...ev });
    peakSpeed = found.peakSpeed;
    nonFiniteTicks.length = 0;
    for (const t of found.nonFiniteTicks) nonFiniteTicks.push(t);
    stallEvents.length = 0;
    for (const st of found.stallEvents) stallEvents.push({ ...st });
    stallTicks = 0;
    stallAnchorX = player.x;
    stallAnchorY = player.y;
    startNewReproSegment();
    hud.showToast(`JUMP ${found.label}`);
    renderNow();
    return buildState();
  };

  const screenToWorld = (clientX: number, clientY: number): { x: number; y: number } => {
    const rect = app.canvas.getBoundingClientRect();
    const normX = rect.width > 0 ? (clientX - rect.left) / rect.width : 0.5;
    const normY = rect.height > 0 ? (clientY - rect.top) / rect.height : 0.5;
    const screenX = normX * NATIVE_W;
    const screenY = normY * NATIVE_H;
    const invZoom = camera.zoom > 0.05 ? 1 / camera.zoom : 1;
    return {
      x: round2(camera.x + screenX * invZoom),
      y: round2(camera.y + screenY * invZoom),
    };
  };

  const findStateIndexForTick = (tick: number, fallbackIdx: number): number => {
    if (reproStates.length === 0) return 0;
    const idx = reproStates.findIndex((s) => s.tick === tick);
    if (idx !== -1) return idx;
    if (tick <= reproStates[0].tick) return 0;
    if (tick >= reproStates[reproStates.length - 1].tick) return reproStates.length - 1;
    return fallbackIdx;
  };

  const exportReproScenario = (opts?: {
    id?: string;
    title?: string;
    ticks?: number;
    startTick?: number;
    endTick?: number;
    startIndex?: number;
    endIndex?: number;
  }): QaScenario => {
    const maxStateIdx = Math.max(0, reproStates.length - 1);
    const curStateIdx = getCurrentStateIndex();
    let startStateIdx = 0;
    let endStateIdx = curStateIdx;

    if (reproStates.length > 0) {
      if (opts?.startTick !== undefined || opts?.endTick !== undefined) {
        endStateIdx =
          opts.endTick !== undefined ? findStateIndexForTick(Math.floor(opts.endTick), curStateIdx) : curStateIdx;
        startStateIdx =
          opts.startTick !== undefined ? findStateIndexForTick(Math.floor(opts.startTick), 0) : 0;
        if (startStateIdx > endStateIdx) {
          startStateIdx = endStateIdx;
        }
      } else if (opts?.startIndex !== undefined || opts?.endIndex !== undefined) {
        startStateIdx = Math.max(0, Math.min(maxStateIdx, Math.floor(opts.startIndex ?? 0)));
        endStateIdx = Math.max(startStateIdx, Math.min(maxStateIdx, Math.floor(opts.endIndex ?? curStateIdx)));
      } else {
        const maxTicks = Math.max(1, Math.min(REPRO_BUFFER_MAX, opts?.ticks ?? REPRO_BUFFER_MAX));
        endStateIdx = curStateIdx;
        startStateIdx = Math.max(0, endStateIdx - maxTicks);
      }
    }

    const edgeSlice = reproInputs.slice(startStateIdx, endStateIdx);
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const id = opts?.id ?? `repro_${stamp}`;
    const title = opts?.title ?? `Recorded repro (${edgeSlice.length} ticks)`;

    if (reproStates.length === 0) {
      return {
        schemaVersion: 1,
        id,
        title,
        seed,
        start: { checkpoint: makeCheckpoint() },
        totalTicks: 0,
        inputs: [],
        expectedEnd: {
          x: round2(player.x),
          y: round2(player.y),
          speed: round3(Math.hypot(player.vx, player.vy)),
          animState: player.animState,
        },
      };
    }

    const startNode = reproStates[startStateIdx];
    const endNode = reproStates[endStateIdx];
    const endPlayer = endNode.checkpoint.player;
    const spans: QaInputSpan[] = [];
    if (edgeSlice.length > 0) {
      let spanStart = 0;
      let spanInput: QaInputPayload = edgeSlice[0].input;
      for (let i = 1; i < edgeSlice.length; i++) {
        if (!payloadsEqual(edgeSlice[i].input, spanInput)) {
          spans.push({ startTick: spanStart, endTick: i - 1, input: spanInput });
          spanStart = i;
          spanInput = edgeSlice[i].input;
        }
      }
      spans.push({ startTick: spanStart, endTick: edgeSlice.length - 1, input: spanInput });
    }

    return {
      schemaVersion: 1,
      id,
      title,
      description: "Lossless checkpoint + per-tick input repro exported from QA Studio (F8).",
      seed,
      start: { checkpoint: structuredClone(startNode.checkpoint) },
      totalTicks: edgeSlice.length,
      inputs: spans,
      expectedEnd: {
        x: round2(endPlayer.x),
        y: round2(endPlayer.y),
        speed: round3(Math.hypot(endPlayer.vx, endPlayer.vy)),
        animState: endPlayer.animState,
      },
    };
  };

  const prepareScenario = (
    scenario: QaScenario,
    opts?: { paused?: boolean }
  ): QaStateSnapshot => {
    seed = Math.floor(scenario.seed ?? 1337) >>> 0;
    resetRun();
    const cpElapsed = applyScenarioStartToState(
      player,
      camera,
      world,
      scenario.start,
      edgeState,
      scenario.id
    );
    if (cpElapsed !== null) elapsedSec = cpElapsed;
    applyNonDestructiveAuxClamp();
    playerRenderer.clearTransientFx(player);
    resetRunMetrics();
    traceRing.length = 0;
    pushTracePoint();

    if (scenario.stress) {
      configurePerfStress({
        enabled: true,
        ...scenario.stress,
        ...(scenario.viewport
          ? {
              renderWidth: scenario.stress.renderWidth ?? scenario.viewport.w,
              renderHeight: scenario.stress.renderHeight ?? scenario.viewport.h,
            }
          : {}),
      });
    }

    const rawTotal = Number(scenario.totalTicks);
    const totalTicks = Number.isFinite(rawTotal) ? Math.max(0, Math.floor(rawTotal)) : 0;
    if (totalTicks > 0) {
      scenarioActive = true;
      enqueueInputs(scenario.inputs ?? []);
      playbackStopTick = harnessTick + totalTicks;
      paused = opts?.paused ?? false;
    } else {
      scenarioActive = false;
      playbackStopTick = null;
      paused = true;
    }
    startNewReproSegment();
    renderNow();
    return buildState();
  };

  const api: RolyDebugAPI = {
    getState: buildState,
    toggleDebugHud: () => hud.toggleDebug(),
    toggleQaOverlay: () => ctx.onToggleQaOverlay(),
    setSeed: (nextSeed: number) => {
      seed = Math.floor(nextSeed) >>> 0;
      if (harnessTick === 0) {
        playerRenderer.reset(seed);
      }
    },
    pause: () => {
      paused = true;
    },
    resume: () => {
      paused = false;
    },
    isPaused: () => paused,
    setTimeScale: (scale: number) => {
      timeScale = Math.max(0.1, Math.min(4, Number.isFinite(scale) ? scale : 1));
    },
    getTimeScale: () => timeScale,
    setAux: (slot: AuxSlot) => {
      const maxSlots = player.speciesMode === "ROLY" ? 7 : 8;
      const clamped = Math.max(1, Math.min(maxSlots, Math.floor(slot))) as AuxSlot;
      if (clamped !== player.activeAux) {
        truncateFutureAtScrub();
        cancelAllAux(player, [], world);
        player.grapplePreview = null;
        player.auxBufferTimer = 0;
        player.activeAux = clamped;
        prevAux = clamped;
        input.setCurrentSlot(clamped, maxSlots);
        startNewReproSegment();
      }
      hud.showToast(`[${player.activeAux}] ${getAuxName(player.activeAux)}`);
      renderNow();
      return buildState();
    },
    setSpeciesMode: (mode: SpeciesMode) => {
      if (mode !== player.speciesMode) {
        truncateFutureAtScrub();
        cancelAllAux(player, [], world);
        player.speciesMode = mode;
        player.rolling = false;
        player.rollBurstTimer = 0;
        player.gyroRollActive = false;
        player.sliding = false;
        player.diveCurling = false;
        player.spinRevCharge = 0;
        player.dropCurlCharge = 0;
        player.dropCurlActive = false;
        player.grapplePreview = null;
        player.auxBufferTimer = 0;
        if (mode === "ROLY" && player.activeAux > 7) {
          player.activeAux = 1;
        }
        prevAux = player.activeAux;
        input.setCurrentSlot(player.activeAux, mode === "ROLY" ? 7 : 8);
        startNewReproSegment();
      }
      hud.showToast(mode === "ROLY" ? "ROLY: ROLL (1-7)" : "BASE: SLIDE (1-8)");
      renderNow();
      return buildState();
    },
    setRollMode: (mode: RollControlMode) => {
      if (mode !== player.rollMode) {
        truncateFutureAtScrub();
        player.rollMode = mode;
        startNewReproSegment();
      }
      hud.showToast(`ROLL: ${mode}`);
      renderNow();
      return buildState();
    },
    setSpeedUpgradeStacks: (stacks: SpeedUpgradeStacks) => {
      if (stacks !== player.speedUpgradeStacks) {
        truncateFutureAtScrub();
        player.speedUpgradeStacks = stacks;
        startNewReproSegment();
      }
      hud.showToast(`SPEED: +${stacks}`);
      renderNow();
      return buildState();
    },
    stepTicks: (count, overrideInput, opts) => {
      const clamped = Math.max(0, Math.min(3600, Math.floor(count)));
      const collected: QaEventRecord[] = [];
      let lastSimMs = 0;
      let ranTicks = 0;

      for (let i = 0; i < clamped; i++) {
        if (playbackStopTick !== null && harnessTick >= playbackStopTick) {
          break;
        }
        const wasScenario = scenarioActive;
        const usingLive = Boolean(opts?.useLiveInput && !scenarioActive && overrideInput === undefined);
        const tickInput = usingLive
          ? mergeStickyWithEdges(input.consumeTick(camera.x, camera.y, camera.zoom), opts?.stickyInput, liveCombinedEdge)
          : createEmptyInput();
        const t0 = performance.now();
        const events = stepSingleTick(tickInput, {
          muteAudio: !opts?.useLiveInput,
          liveAlreadyMerged: usingLive,
          ...(overrideInput !== undefined ? { overrideInput } : {}),
        });
        const tickSimMs = performance.now() - t0;
        lastSimMs = tickSimMs;
        ranTicks += 1;
        pushPerfSample(simRing, tickSimMs);
        if (opts?.renderEveryTick) {
          const rt0 = performance.now();
          renderNow();
          const tickRenderMs = performance.now() - rt0;
          pushPerfSample(renderRing, tickRenderMs);
          pushPerfSample(frameRing, tickSimMs + tickRenderMs);
        }
        for (const ev of events) {
          collected.push({
            tick: harnessTick,
            playerTick: player.ticks,
            type: ev.type,
            x: round2(ev.x),
            y: round2(ev.y),
            ...(ev.intensity !== undefined ? { intensity: round3(ev.intensity) } : {}),
            ...(ev.toyId !== undefined ? { toyId: ev.toyId } : {}),
          });
        }
        if (wasScenario && !scenarioActive) {
          break;
        }
      }

      if (!opts?.renderEveryTick) {
        const r0 = performance.now();
        renderNow();
        const renderMs = performance.now() - r0;
        if (ranTicks > 0) {
          pushPerfSample(renderRing, renderMs);
          pushPerfSample(frameRing, lastSimMs + renderMs);
        }
      }
      return { ticks: harnessTick, events: collected, state: buildState() };
    },
    enqueueInputs,
    clearQueuedInputs,
    takeControl,
    warp,
    warpToSection,
    listSections: () => GYM_SECTIONS.map((s) => ({ ...s })),
    setStageClock: (secondsRemaining: number) => {
      stageClockSec = Math.max(0, secondsRemaining);
      pushEvent({
        tick: harnessTick,
        playerTick: player.ticks,
        type: "stage_clock_set",
        x: round2(player.x),
        y: round2(player.y),
        intensity: stageClockSec,
      });
    },
    getEventLog: (opts) => {
      let items = eventLog;
      if (opts?.sinceTick !== undefined) items = items.filter((e) => e.tick >= opts.sinceTick!);
      if (opts?.limit !== undefined && opts.limit >= 0) items = items.slice(-opts.limit);
      else items = [...items];
      if (opts?.clear) eventLog.length = 0;
      return items;
    },
    getTrace: () => [...traceRing],
    getPerf: () => {
      const mem = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
      const prCounts = playerRenderer.getCounts();
      return {
        samples: frameRing.length,
        simSamples: simRing.length,
        renderSamples: renderRing.length,
        frameSamples: frameRing.length,
        frameMs: computePercentiles(frameRing),
        simMs: computePercentiles(simRing),
        renderMs: computePercentiles(renderRing),
        rendererWidth: app.renderer.width,
        rendererHeight: app.renderer.height,
        stageChildren: app.stage.children.length,
        activeSprites: stressSpritesPool.length + prCounts.activeAfterimages + 1,
        activeParticles: stressParticlesPool.length + prCounts.activeParticles,
        activeAfterimages: prCounts.activeAfterimages,
        activeDecalChunks: stressDecalChunks.length,
        jsHeapMB: mem ? round2(mem.usedJSHeapSize / (1024 * 1024)) : null,
        stressActive,
        stressSprites: stressSpritesPool.length,
        stressParticles: stressParticlesPool.length,
        stressDecalChunks: stressDecalChunks.length,
      };
    },
    getRunMetrics: () => ({
      harnessTicks: harnessTick,
      peakSpeed: round3(peakSpeed),
      nonFiniteTicks: [...nonFiniteTicks],
      stallEvents: [...stallEvents],
    }),
    setPerfStress: configurePerfStress,
    resetRun,
    getReproBufferInfo: () => ({
      segmentId,
      count: reproStates.length,
      cursor: getCurrentStateIndex(),
      currentTick: harnessTick,
      minTick: reproStates.length > 0 ? reproStates[0].tick : harnessTick,
      maxTick: reproStates.length > 0 ? reproStates[reproStates.length - 1].tick : harnessTick,
      bookmarks: bookmarks.map((b) => ({ id: b.id, tick: b.tick, label: b.label })),
    }),
    scrubToBufferIndex,
    rewindTicks,
    resumeFromScrub,
    saveBookmark,
    jumpToBookmark,
    screenToWorld,
    exportReproScenario,
    prepareScenario,
    playScenario: (scenario: QaScenario) => {
      prepareScenario(scenario, { paused: false });
      hud.showToast(`PLAY: ${scenario.id}`);
    },
  };

  pushTracePoint();
  startNewReproSegment();
  (window as unknown as { __ROLY_DEBUG__?: RolyDebugAPI }).__ROLY_DEBUG__ = api;

  return {
    api,
    stepSingleTick: (liveInput, opts) => stepSingleTick(liveInput, opts),
    recordLiveFrame: (frameMs, simMs, renderMs) => {
      if (paused) return;
      pushPerfSample(frameRing, frameMs);
      pushPerfSample(simRing, simMs);
      pushPerfSample(renderRing, renderMs);
    },
    getRecentEvents: (limit = 6) => eventLog.slice(-limit),
    isPaused: () => paused,
    isScenarioActive: () => scenarioActive,
    getTimeScale: () => timeScale,
    renderNow,
    getLastInput: () => lastSnap,
    getElapsedSec: () => elapsedSec,
  };
}
