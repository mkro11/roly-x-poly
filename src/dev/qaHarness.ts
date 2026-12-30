import { Container, Graphics, RenderTexture, Sprite, type Application, type Spritesheet } from "pixi.js";
import type { SynthSfx } from "../audio/sfx";
import { NATIVE_H, NATIVE_W, PHYSICS } from "../constants";
import { createEmptyInput, type AuxSlot, type InputManager, type InputSnapshot } from "../input";
import type { HudRenderer } from "../render/hud";
import type { MapRenderer } from "../render/mapRenderer";
import type { PlayerRenderer } from "../render/playerRenderer";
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
import { closestPointOnSegment, isChainActiveForLayer, type GymWorld } from "../world/geometry";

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

export interface QaEventRecord {
  tick: number;
  playerTick: number;
  type: string;
  x: number;
  y: number;
  intensity?: number;
  toyId?: string;
}

export interface QaPercentileStats {
  p50: number;
  p95: number;
  p99: number;
}

export interface QaPerfSnapshot {
  samples: number;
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

export interface QaRunMetrics {
  harnessTicks: number;
  peakSpeed: number;
  nonFiniteTicks: number[];
  stallEvents: Array<{ tick: number; x: number; y: number; durationTicks: number }>;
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
    opts?: { useLiveInput?: boolean }
  ) => { ticks: number; events: QaEventRecord[]; state: QaStateSnapshot };
  enqueueInputs: (spans: QaInputSpan[]) => void;
  clearQueuedInputs: () => void;
  takeControl: () => void;
  warp: (x: number, y: number, opts?: QaWarpOptions) => QaStateSnapshot;
  warpToSection: (sectionId: string, opts?: QaWarpOptions) => QaStateSnapshot;
  listSections: () => GymSectionPreset[];
  setStageClock: (secondsRemaining: number) => void;
  getEventLog: (opts?: { sinceTick?: number; clear?: boolean; limit?: number }) => QaEventRecord[];
  getPerf: () => QaPerfSnapshot;
  getRunMetrics: () => QaRunMetrics;
  setPerfStress: (spec: QaPerfStressSpec) => QaPerfSnapshot;
  resetRun: () => QaStateSnapshot;
  exportReproScenario: (opts?: { id?: string; title?: string; ticks?: number }) => QaScenario;
  playScenario: (scenario: QaScenario) => void;
}

interface ReproRecord {
  tick: number;
  checkpoint: QaCheckpoint;
  input: InputSnapshot;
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
const PERF_RING_MAX = 300;
const REPRO_BUFFER_MAX = 600;

function round2(n: number): number {
  return Number(n.toFixed(2));
}

function round3(n: number): number {
  return Number(n.toFixed(3));
}

function computePercentiles(values: number[]): QaPercentileStats {
  if (values.length === 0) return { p50: 0, p95: 0, p99: 0 };
  const sorted = [...values].sort((a, b) => a - b);
  const pick = (q: number) => {
    const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * q)));
    return round2(sorted[idx]);
  };
  return { p50: pick(0.5), p95: pick(0.95), p99: pick(0.99) };
}

function cloneSnapshot(snap: InputSnapshot): InputSnapshot {
  return { ...snap };
}

function payloadsEqual(a: QaInputPayload, b: QaInputPayload): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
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

  // Deterministic edge synthesis for queued/override inputs
  let prevSyntheticJump = false;
  let prevSyntheticAux = false;
  let prevSyntheticDown = false;

  // Per-tick run metrics (independent of screenshot stride!)
  let peakSpeed = 0;
  let stallTicks = 0;
  let stallAnchorX = player.x;
  let stallAnchorY = player.y;
  const nonFiniteTicks: number[] = [];
  const stallEvents: Array<{ tick: number; x: number; y: number; durationTicks: number }> = [];

  const eventLog: QaEventRecord[] = [];
  const reproRing: ReproRecord[] = [];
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
    prevSyntheticJump = false;
    prevSyntheticAux = false;
    prevSyntheticDown = false;
  };

  const resolveQueuedPayload = (tick: number): QaInputPayload | null => {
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
  };

  const materializeSyntheticInput = (payload: QaInputPayload): InputSnapshot => {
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

    if (direct.jumpPressed === undefined && base.jumpHeld && !prevSyntheticJump) {
      base.jumpPressed = true;
    }
    if (direct.jumpReleased === undefined && !base.jumpHeld && prevSyntheticJump) {
      base.jumpReleased = true;
    }
    if (direct.auxPressed === undefined && base.auxHeld && !prevSyntheticAux) {
      base.auxPressed = true;
    }
    if (direct.auxReleased === undefined && !base.auxHeld && prevSyntheticAux) {
      base.auxReleased = true;
    }
    if (direct.downPressed === undefined && base.down && !prevSyntheticDown) {
      base.downPressed = true;
    }
    if (direct.downReleased === undefined && !base.down && prevSyntheticDown) {
      base.downReleased = true;
    }

    prevSyntheticJump = base.jumpHeld;
    prevSyntheticAux = base.auxHeld;
    prevSyntheticDown = base.down;
    return base;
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

    // 2D movement stall watchdog (avoids false positives on vertical climbs!)
    const holdingMove = (snap.left || snap.right) && !snap.down;
    if (holdingMove && !player.crouching && !player.drillActive && !player.grappleActive) {
      const disp = Math.hypot(player.x - stallAnchorX, player.y - stallAnchorY);
      if (disp < 4) {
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

  const stepSingleTick = (
    liveInput: InputSnapshot,
    opts?: { muteAudio?: boolean; overrideInput?: QaInputPayload }
  ): SimEvent[] => {
    const queued = resolveQueuedPayload(harnessTick);
    let snap: InputSnapshot;
    if (opts?.overrideInput !== undefined) {
      snap = materializeSyntheticInput(opts.overrideInput);
    } else if (queued !== null) {
      snap = materializeSyntheticInput(queued);
    } else if (scenarioActive) {
      // Zero live-input bleed during scenario playback!
      snap = materializeSyntheticInput({});
    } else {
      resetSyntheticEdges();
      snap = liveInput;
    }

    // Capture lossless checkpoint + exact InputSnapshot before advancing tick
    reproRing.push({
      tick: harnessTick,
      checkpoint: {
        player: structuredClone(player),
        camera: structuredClone(camera),
        elapsedSec,
        prevSyntheticJump,
        prevSyntheticAux,
        prevSyntheticDown,
      },
      input: cloneSnapshot(snap),
    });
    if (reproRing.length > REPRO_BUFFER_MAX) reproRing.shift();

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

    if (playbackStopTick !== null && harnessTick >= playbackStopTick) {
      playbackStopTick = null;
      scenarioActive = false;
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
    clearQueuedInputs();
    paused = false;
    hud.showToast("LIVE CONTROL");
  };

  const snapToNearestGround = (targetX: number, targetY: number): boolean => {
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
  };

  const applyNonDestructiveAuxClamp = () => {
    const maxSlots = player.speciesMode === "ROLY" ? 7 : 8;
    if (player.activeAux > maxSlots) {
      player.activeAux = maxSlots as AuxSlot;
    }
    prevAux = player.activeAux;
    input.setCurrentSlot(player.activeAux, maxSlots);
  };

  const warp = (x: number, y: number, opts?: QaWarpOptions): QaStateSnapshot => {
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
    if (opts?.speciesMode !== undefined) {
      player.speciesMode = opts.speciesMode;
    }
    if (opts?.rollMode !== undefined) {
      player.rollMode = opts.rollMode;
    }
    if (opts?.speedUpgradeStacks !== undefined) {
      player.speedUpgradeStacks = opts.speedUpgradeStacks;
    }
    if (opts?.activeAux !== undefined) {
      player.activeAux = opts.activeAux;
    }
    applyNonDestructiveAuxClamp();
    if (opts?.facing !== undefined) {
      player.facing = opts.facing;
    }

    if (opts?.snapToGround) {
      const savedVx = player.vx;
      const savedVy = player.vy;
      const savedGs = player.groundSpeed;
      const snapped = snapToNearestGround(x, y);
      if (!snapped) {
        player.x = x;
        player.y = y - PHYSICS.standRadius;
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

    snapCamera(camera, player, world);
    stallAnchorX = player.x;
    stallAnchorY = player.y;
    peakSpeed = Math.max(peakSpeed, Math.hypot(player.vx, player.vy));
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
    reproRing.length = 0;
    frameRing.length = 0;
    simRing.length = 0;
    renderRing.length = 0;
    clearQueuedInputs();
    stageClockSec = 0;
    elapsedSec = 0;
    harnessTick = 0;
    lastSnap = undefined;
    resetRunMetrics();
    renderNow();
    return buildState();
  };

  const exportReproScenario = (opts?: {
    id?: string;
    title?: string;
    ticks?: number;
  }): QaScenario => {
    const maxTicks = Math.max(1, Math.min(REPRO_BUFFER_MAX, opts?.ticks ?? REPRO_BUFFER_MAX));
    const slice = reproRing.slice(-maxTicks);
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const id = opts?.id ?? `repro_${stamp}`;
    const title = opts?.title ?? `Recorded repro (${slice.length} ticks)`;

    if (slice.length === 0) {
      return {
        schemaVersion: 1,
        id,
        title,
        seed,
        start: {
          checkpoint: {
            player: structuredClone(player),
            camera: structuredClone(camera),
            elapsedSec,
            prevSyntheticJump,
            prevSyntheticAux,
            prevSyntheticDown,
          },
        },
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

    const first = slice[0];
    const spans: QaInputSpan[] = [];
    let spanStart = 0;
    let spanInput: QaInputPayload = first.input;

    for (let i = 1; i < slice.length; i++) {
      if (!payloadsEqual(slice[i].input, spanInput)) {
        spans.push({ startTick: spanStart, endTick: i - 1, input: spanInput });
        spanStart = i;
        spanInput = slice[i].input;
      }
    }
    spans.push({ startTick: spanStart, endTick: slice.length - 1, input: spanInput });

    return {
      schemaVersion: 1,
      id,
      title,
      description: "Lossless checkpoint + per-tick input repro exported from F8.",
      seed,
      start: {
        checkpoint: structuredClone(first.checkpoint),
      },
      totalTicks: slice.length,
      inputs: spans,
      expectedEnd: {
        x: round2(player.x),
        y: round2(player.y),
        speed: round3(Math.hypot(player.vx, player.vy)),
        animState: player.animState,
      },
    };
  };

  const applyScenarioStart = (start: QaScenarioStart) => {
    if (start.checkpoint) {
      Object.assign(player, structuredClone(start.checkpoint.player));
      Object.assign(camera, structuredClone(start.checkpoint.camera));
      elapsedSec = start.checkpoint.elapsedSec;
      prevSyntheticJump = start.checkpoint.prevSyntheticJump;
      prevSyntheticAux = start.checkpoint.prevSyntheticAux;
      prevSyntheticDown = start.checkpoint.prevSyntheticDown;
      applyNonDestructiveAuxClamp();
      resetRunMetrics();
      renderNow();
      return;
    }
    if (start.section) {
      warpToSection(start.section, start);
    } else if (start.x !== undefined && start.y !== undefined) {
      warp(start.x, start.y, start);
    }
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
      player.activeAux = clamped;
      applyNonDestructiveAuxClamp();
      hud.showToast(`[${player.activeAux}] ${getAuxName(player.activeAux)}`);
      renderNow();
      return buildState();
    },
    setSpeciesMode: (mode: SpeciesMode) => {
      player.speciesMode = mode;
      applyNonDestructiveAuxClamp();
      hud.showToast(mode === "ROLY" ? "ROLY: ROLL (1-7)" : "BASE: SLIDE (1-8)");
      renderNow();
      return buildState();
    },
    setRollMode: (mode: RollControlMode) => {
      player.rollMode = mode;
      hud.showToast(`ROLL: ${mode}`);
      renderNow();
      return buildState();
    },
    setSpeedUpgradeStacks: (stacks: SpeedUpgradeStacks) => {
      player.speedUpgradeStacks = stacks;
      hud.showToast(`SPEED: +${stacks}`);
      renderNow();
      return buildState();
    },
    stepTicks: (count: number, overrideInput?: QaInputPayload, opts?: { useLiveInput?: boolean }) => {
      const clamped = Math.max(0, Math.min(3600, Math.floor(count)));
      const collected: QaEventRecord[] = [];
      let lastSimMs = 0;

      for (let i = 0; i < clamped; i++) {
        if (playbackStopTick !== null && harnessTick >= playbackStopTick) {
          break;
        }
        const tickInput =
          opts?.useLiveInput && !scenarioActive && overrideInput === undefined
            ? input.consumeTick(camera.x, camera.y, camera.zoom)
            : createEmptyInput();
        const t0 = performance.now();
        const events = stepSingleTick(tickInput, {
          muteAudio: !opts?.useLiveInput,
          ...(overrideInput !== undefined ? { overrideInput } : {}),
        });
        const tickSimMs = performance.now() - t0;
        lastSimMs = tickSimMs;
        pushPerfSample(simRing, tickSimMs);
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
      }

      const r0 = performance.now();
      renderNow();
      const renderMs = performance.now() - r0;
      pushPerfSample(renderRing, renderMs);
      pushPerfSample(frameRing, lastSimMs + renderMs);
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
      if (opts?.sinceTick !== undefined) {
        items = items.filter((e) => e.tick >= opts.sinceTick!);
      }
      if (opts?.limit !== undefined && opts.limit >= 0) {
        items = items.slice(-opts.limit);
      } else {
        items = [...items];
      }
      if (opts?.clear) {
        eventLog.length = 0;
      }
      return items;
    },
    getPerf: () => {
      const mem = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
      const prCounts = playerRenderer.getCounts();
      return {
        samples: frameRing.length,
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
    exportReproScenario,
    playScenario: (scenario: QaScenario) => {
      if (scenario.seed !== undefined) {
        seed = Math.floor(scenario.seed) >>> 0;
      }
      resetRun();
      applyScenarioStart(scenario.start);
      if (scenario.stress) {
        configurePerfStress({ enabled: true, ...scenario.stress });
      }
      if (scenario.inputs.length > 0 || scenario.totalTicks > 0) {
        scenarioActive = true;
        enqueueInputs(scenario.inputs);
        playbackStopTick = harnessTick + Math.max(0, scenario.totalTicks);
      }
      paused = false;
      hud.showToast(`PLAY: ${scenario.id}`);
    },
  };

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
