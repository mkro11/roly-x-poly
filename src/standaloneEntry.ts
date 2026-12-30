import { SynthSfx } from "./audio/sfx";
import { FIXED_DT, NATIVE_H, NATIVE_W, PHYSICS } from "./constants";
import { InputManager, type AuxSlot, type InputSnapshot } from "./input";
import { getActiveAuxStatus, getAuxName, getAuxResourceStatus } from "./sim/auxMobility";
import { createCamera, snapCamera, updateCamera, type CameraState } from "./sim/camera";
import {
  createPlayer,
  snapPlayerToGround,
  stepPlayer,
  type AnimState,
  type PlayerState,
  type SimEvent,
} from "./sim/player";
import type { GymWorld, SurfaceChain } from "./world/geometry";
import { buildGymWorld } from "./world/gymMap";

interface AtlasFrame {
  frame: { x: number; y: number; w: number; h: number };
}

interface StandalonePayload {
  pngDataUrl: string;
  atlas: {
    frames: Record<string, AtlasFrame>;
    animations: Record<string, string[]>;
  };
}

interface RolyDebugAPI {
  getState: () => {
    x: number;
    y: number;
    vx: number;
    vy: number;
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
    camX: number;
    camY: number;
    camZoom: number;
    activeChainId: string | null;
    normalY: number;
  };
  toggleDebugHud: () => void;
}

declare global {
  interface Window {
    __ROLY_STANDALONE__?: StandalonePayload;
    __ROLY_DEBUG__?: RolyDebugAPI;
  }
}

interface Star {
  x: number;
  y: number;
  layer: 0 | 1;
  size: number;
  alpha: number;
  color: string;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

interface Afterimage {
  frameKey: string;
  x: number;
  y: number;
  anchorX: number;
  anchorY: number;
  scaleX: number;
  rotation: number;
  tint: string;
  life: number;
  maxLife: number;
}

const ANIM_MAP: Record<AnimState, string> = {
  IDLE: "idle",
  WALK: "walk",
  RUN: "run",
  MACH: "mach",
  SKID: "skid",
  CROUCH: "crouch",
  SPIN_REV: "spin_rev",
  ROLL: "roll",
  SLIDE: "slide",
  WALL_SLIDE: "wall_slide",
  JUMP_RISE: "jump_rise",
  JUMP_FALL: "jump_fall",
  DROP_CURL: "drop_curl",
  GRAPPLE: "grapple",
  GLIDE_SWOOP: "glide_swoop",
  GLIDE_DIVE: "glide_dive",
  ANTIGRAV: "antigrav",
};

function styleColors(style: SurfaceChain["style"]): { main: string; hi: string } {
  switch (style) {
    case "ACCENT":
      return { main: "#e8ac3e", hi: "#fff2b2" };
    case "LOOP":
      return { main: "#ffd666", hi: "#ffffff" };
    case "CATWALK":
      return { main: "#52f0ff", hi: "#e0ffff" };
    case "SHAFT":
      return { main: "#6ba6f2", hi: "#c4ffff" };
    default:
      return { main: "#4da6ff", hi: "#a6d4ff" };
  }
}

function createStars(): Star[] {
  const stars: Star[] = [];
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  const palette = ["#8cc8f8", "#ffffff", "#6cf2ff", "#ffd666"];
  for (let i = 0; i < 90; i++) {
    const layer = i % 3 === 0 ? 1 : 0;
    stars.push({
      x: Math.floor(rand() * NATIVE_W),
      y: Math.floor(rand() * NATIVE_H),
      layer,
      size: layer === 1 && rand() > 0.6 ? 2 : 1,
      alpha: layer === 1 ? 0.85 : 0.45,
      color: palette[Math.floor(rand() * palette.length)],
    });
  }
  return stars;
}

function strokeLine(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, color: string, width = 1): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
}

function renderWorldStatic(ctx: CanvasRenderingContext2D, world: GymWorld, cam: CameraState): void {
  const viewW = NATIVE_W / cam.zoom;
  ctx.save();
  ctx.scale(cam.zoom, cam.zoom);
  ctx.translate(-cam.x, -cam.y);

  for (const blk of world.visualBlocks) {
    if (blk.x + blk.w < cam.x - 32 || blk.x > cam.x + viewW + 32) continue;
    ctx.fillStyle = "#1b2640";
    ctx.fillRect(blk.x, blk.y, blk.w, blk.h);
    ctx.strokeStyle = "#25355a";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let gx = Math.ceil(blk.x / 24) * 24; gx < blk.x + blk.w; gx += 24) {
      ctx.moveTo(gx + 0.5, blk.y);
      ctx.lineTo(gx + 0.5, blk.y + blk.h);
    }
    for (let gy = Math.ceil(blk.y / 24) * 24; gy < blk.y + blk.h; gy += 24) {
      ctx.moveTo(blk.x, gy + 0.5);
      ctx.lineTo(blk.x + blk.w, gy + 0.5);
    }
    ctx.stroke();
  }

  if (5680 <= cam.x + viewW + 32 && 6100 >= cam.x - 32) {
    ctx.fillStyle = "#1b2640";
    ctx.fillRect(5680, 380, 420, 140);
    ctx.strokeStyle = "#25355a";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let gx = 5688; gx < 6100; gx += 24) {
      ctx.moveTo(gx + 0.5, 380);
      ctx.lineTo(gx + 0.5, 520);
    }
    for (let gy = 404; gy < 520; gy += 24) {
      ctx.moveTo(5680, gy + 0.5);
      ctx.lineTo(6100, gy + 0.5);
    }
    ctx.stroke();
  }

  for (const ch of world.chains) {
    if (ch.kind !== "SOLID" || ch.style === "SHAFT" || ch.fillBottomY === undefined) continue;
    if (ch.bounds.maxX < cam.x - 32 || ch.bounds.minX > cam.x + viewW + 32) continue;

    ctx.fillStyle = "#1b2640";
    ctx.beginPath();
    ctx.moveTo(ch.points[0].x, ch.points[0].y);
    for (let i = 1; i < ch.points.length; i++) {
      ctx.lineTo(ch.points[i].x, ch.points[i].y);
    }
    const last = ch.points[ch.points.length - 1];
    ctx.lineTo(last.x, ch.fillBottomY);
    ctx.lineTo(ch.points[0].x, ch.fillBottomY);
    ctx.closePath();
    ctx.fill();

    const minYFill = Math.min(...ch.points.map((pt) => pt.y));
    ctx.strokeStyle = "#233354";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let gy = Math.ceil((minYFill + 8) / 24) * 24; gy < ch.fillBottomY; gy += 24) {
      for (const seg of ch.segments) {
        if (seg.maxY + 6 < gy) {
          ctx.moveTo(seg.minX, gy + 0.5);
          ctx.lineTo(seg.maxX, gy + 0.5);
        }
      }
    }
    ctx.stroke();

    ctx.strokeStyle = "#25355a";
    ctx.beginPath();
    for (const seg of ch.segments) {
      const xStart = Math.ceil(seg.minX / 24) * 24;
      for (let x = xStart; x <= seg.maxX; x += 24) {
        const t = Math.abs(seg.bx - seg.ax) > 1e-4 ? (x - seg.ax) / (seg.bx - seg.ax) : 0;
        const sy = seg.ay + (seg.by - seg.ay) * Math.max(0, Math.min(1, t));
        if (sy < ch.fillBottomY) {
          ctx.moveTo(x + 0.5, sy + 4);
          ctx.lineTo(x + 0.5, ch.fillBottomY);
        }
      }
    }
    ctx.stroke();
  }

  for (const cw of world.catwalkVisuals) {
    if (cw.x + cw.w < cam.x - 16 || cw.x > cam.x + viewW + 16) continue;
    ctx.fillStyle = "#202e4e";
    ctx.fillRect(cw.x, cw.y, cw.w, cw.h);

    ctx.strokeStyle = "#2f4370";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = cw.x + 8; x < cw.x + cw.w - 4; x += 16) {
      ctx.moveTo(x - 6, cw.y + cw.h - 2);
      ctx.lineTo(x + 2, cw.y + 2);
      ctx.lineTo(x + 8, cw.y + cw.h - 2);
    }
    ctx.stroke();

    strokeLine(ctx, cw.x, cw.y + 1, cw.x + cw.w, cw.y + 1, "#4da6ff", 2);
    strokeLine(ctx, cw.x, cw.y + 0.5, cw.x + cw.w, cw.y + 0.5, "#a6d4ff", 1);
    strokeLine(ctx, cw.x, cw.y + cw.h - 1, cw.x + cw.w, cw.y + cw.h - 1, "#52f0ff", 2);
  }

  for (const ch of world.chains) {
    if (ch.kind === "CEILING") continue;
    if (ch.bounds.maxX < cam.x - 32 || ch.bounds.minX > cam.x + viewW + 32) continue;

    if (ch.id === "left_boundary") {
      strokeLine(ctx, ch.points[0].x, ch.points[0].y, ch.points[1].x, ch.points[1].y, "#25355a", 2);
      continue;
    }

    const col = styleColors(ch.style);
    if (ch.kind === "LOOP_A" || ch.kind === "LOOP_B") {
      for (const s of ch.segments) {
        if (Math.abs(s.ay - 380) < 0.5 && Math.abs(s.by - 380) < 0.5) continue;
        const ox = -s.nx * 8;
        const oy = -s.ny * 8;
        strokeLine(ctx, s.ax + ox * 0.5, s.ay + oy * 0.5, s.bx + ox * 0.5, s.by + oy * 0.5, ch.kind === "LOOP_A" ? "#223257" : "#2a3d66", 10);
        strokeLine(ctx, s.ax + ox, s.ay + oy, s.bx + ox, s.by + oy, "#4764a0", 1);
      }
    } else if (ch.id === "wall_shaft_right") {
      for (const s of ch.segments) {
        const ox = -s.nx * 14;
        const oy = -s.ny * 14;
        strokeLine(ctx, s.ax + ox * 0.5, s.ay + oy * 0.5, s.bx + ox * 0.5, s.by + oy * 0.5, "#1e2c4c", 14);
      }
    }

    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(ch.points[0].x, ch.points[0].y);
    for (let i = 1; i < ch.points.length; i++) {
      ctx.lineTo(ch.points[i].x, ch.points[i].y);
    }
    ctx.strokeStyle = col.main;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.strokeStyle = col.hi;
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  ctx.save();
  ctx.globalAlpha = 0.65;
  ctx.fillStyle = "#6ba6f2";
  ctx.font = "bold 8px monospace";
  ctx.textBaseline = "top";
  for (const sign of world.zoneSigns) {
    if (sign.x + 120 < cam.x || sign.x > cam.x + viewW + 20) continue;
    ctx.fillText(sign.label, Math.round(sign.x), Math.round(sign.y));
  }
  ctx.globalAlpha = 0.4;
  ctx.strokeStyle = "#52f0ff";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(96, 250);
  ctx.lineTo(104, 256);
  ctx.lineTo(96, 260);
  ctx.stroke();
  ctx.restore();

  ctx.restore();
}

function drawAuxIcon(ctx: CanvasRenderingContext2D, slot: AuxSlot, cx: number, cy: number, active: boolean): void {
  const col = active ? "#fff2b2" : "#6ba6f2";
  const accent = active ? "#6cf2ff" : "#3b5998";
  if (slot === 1) {
    strokeLine(ctx, cx - 4, cy + 3, cx + 2, cy - 3, accent, 1.5);
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 4);
    ctx.lineTo(cx + 4, cy - 4);
    ctx.lineTo(cx + 4, cy);
    ctx.stroke();
    ctx.fillStyle = col;
    ctx.fillRect(cx - 5, cy + 2, 2, 2);
  } else if (slot === 2) {
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.moveTo(cx - 5, cy - 1);
    ctx.lineTo(cx - 1, cy - 4);
    ctx.lineTo(cx + 5, cy + 1);
    ctx.lineTo(cx + 1, cy + 1);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(cx - 4, cy + 2);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx + 3, cy + 3);
    ctx.closePath();
    ctx.fill();
  } else if (slot === 3) {
    ctx.strokeStyle = active ? "#b678ff" : "#5c4799";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, 3.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = col;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 5); ctx.lineTo(cx - 2, cy - 3);
    ctx.moveTo(cx, cy - 5); ctx.lineTo(cx + 2, cy - 3);
    ctx.moveTo(cx, cy + 5); ctx.lineTo(cx - 2, cy + 3);
    ctx.moveTo(cx, cy + 5); ctx.lineTo(cx + 2, cy + 3);
    ctx.stroke();
  } else if (slot === 4) {
    ctx.strokeStyle = active ? "#c48cff" : "#5c4799";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx - 4, cy + 4);
    ctx.lineTo(cx, cy - 1);
    ctx.lineTo(cx - 1, cy - 1);
    ctx.lineTo(cx + 4, cy - 4);
    ctx.stroke();
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(cx + 3, cy - 3, 2, 0, Math.PI * 2);
    ctx.fill();
  } else if (slot === 5) {
    strokeLine(ctx, cx - 4, cy + 4, cx + 3, cy - 3, col, 1.5);
    strokeLine(ctx, cx - 5, cy + 1, cx - 1, cy + 5, active ? "#ff9a3c" : "#4764a0", 2);
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(cx + 3, cy - 3, 1.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (slot === 6) {
    ctx.fillStyle = active ? "#ffd666" : "#4764a0";
    ctx.beginPath();
    ctx.moveTo(cx - 4, cy - 3);
    ctx.lineTo(cx + 5, cy);
    ctx.lineTo(cx - 4, cy + 3);
    ctx.closePath();
    ctx.fill();
    strokeLine(ctx, cx - 2, cy - 2, cx, cy + 2, "#0b1021", 1);
  } else if (slot === 7) {
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.moveTo(cx - 4, cy - 2);
    ctx.lineTo(cx + 4, cy);
    ctx.lineTo(cx - 4, cy + 2);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = col;
    ctx.fillRect(cx - 5, cy - 3, 3, 6);
  } else {
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, 4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, 2, 0, Math.PI * 1.4);
    ctx.stroke();
  }
}

async function boot(): Promise<void> {
  const payload = window.__ROLY_STANDALONE__;
  if (!payload) throw new Error("Standalone atlas payload missing");

  const img = new Image();
  img.src = payload.pngDataUrl;
  await img.decode();

  const frames = payload.atlas.frames;
  const animations = payload.atlas.animations;

  const root = document.getElementById("game-root");
  if (!root) throw new Error("#game-root missing");

  const canvas = document.createElement("canvas");
  canvas.width = NATIVE_W;
  canvas.height = NATIVE_H;
  canvas.tabIndex = 0;
  canvas.style.cursor = "none";
  root.appendChild(canvas);

  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("2D context unavailable");
  ctx.imageSmoothingEnabled = false;

  const tintCanvas = document.createElement("canvas");
  tintCanvas.width = 64;
  tintCanvas.height = 48;
  const tintCtx = tintCanvas.getContext("2d");
  if (!tintCtx) throw new Error("Offscreen 2D context unavailable");
  tintCtx.imageSmoothingEnabled = false;

  const focusHint = document.getElementById("focus-hint");
  const updateFocusHint = () => {
    if (!focusHint) return;
    focusHint.style.opacity = document.hasFocus() ? "0" : "1";
  };

  const resizeCanvas = () => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const scale = Math.max(0.5, Math.min(vw / NATIVE_W, vh / NATIVE_H));
    canvas.style.width = `${Math.floor(NATIVE_W * scale)}px`;
    canvas.style.height = `${Math.floor(NATIVE_H * scale)}px`;
  };
  resizeCanvas();
  window.addEventListener("resize", resizeCanvas);
  window.addEventListener("focus", updateFocusHint);
  window.addEventListener("blur", updateFocusHint);

  const world = buildGymWorld();
  const player: PlayerState = createPlayer();
  snapPlayerToGround(player, world);
  const camera: CameraState = createCamera(player, world);
  const stars = createStars();

  const sfx = new SynthSfx();
  const input = new InputManager();
  input.attach(window, canvas);

  canvas.addEventListener("pointerdown", () => {
    canvas.focus();
    sfx.unlock();
    updateFocusHint();
  });
  window.addEventListener(
    "keydown",
    () => {
      sfx.unlock();
      if (focusHint) focusHint.style.opacity = "0";
    },
    { passive: true }
  );
  canvas.focus();
  updateFocusHint();

  let currentAnim = "idle";
  let animCursor = 0;
  let debugVisible = false;
  let toastText = "";
  let toastTimer = 0;
  const particles: Particle[] = [];
  const afterimages: Afterimage[] = [];

  const spawnBurst = (x: number, y: number, count: number, color: string, spread: number, upBias = 0) => {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.5 + Math.random() * spread;
      particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - upBias,
        life: 12 + Math.floor(Math.random() * 10),
        maxLife: 22,
        size: Math.random() > 0.5 ? 2 : 3,
        color,
      });
    }
  };

  const handleEvents = (events: SimEvent[]) => {
    for (const ev of events) {
      switch (ev.type) {
        case "skid":
          spawnBurst(ev.x, ev.y + 12, 2, "#c4d4ee", 0.8, 0.4);
          break;
        case "slide":
          spawnBurst(ev.x, ev.y + 12, 2, "#ffd666", 1.1, 0.5);
          break;
        case "wall_slide":
          spawnBurst(ev.x, ev.y + 6, 2, "#fff2b2", 0.8, 0.7);
          break;
        case "wall_jump":
          spawnBurst(ev.x, ev.y, 7, "#6cf2ff", 2.2, 0.4);
          break;
        case "wall_ricochet":
          spawnBurst(ev.x, ev.y, 11, "#ffd666", 3.0, 0.3);
          break;
        case "dive_curl":
          spawnBurst(ev.x, ev.y - 6, 6, "#6cf2ff", 2.0, -0.5);
          break;
        case "shell_bounce":
          spawnBurst(ev.x, ev.y + 12, 9, "#fff2b2", 2.4, 0.9);
          break;
        case "spring":
          spawnBurst(ev.x, ev.y, 10, "#ff9a3c", 2.8, 0.8);
          break;
        case "launch_ring":
          spawnBurst(ev.x, ev.y, 14, "#6cf2ff", 3.4, 0.2);
          break;
        case "boost_pad":
          spawnBurst(ev.x, ev.y, 9, "#ffd666", 2.6, 0.3);
          break;
        case "hoop_boost":
          spawnBurst(ev.x, ev.y, 9, "#fff2b2", 2.5, 0);
          break;
        case "clean_catch":
          spawnBurst(ev.x, ev.y + 12, 8, "#fff2b2", 2.4, 0.7);
          break;
        case "grapple_fire":
          spawnBurst(ev.x, ev.y, 3, "#6cf2ff", 1.4, 0);
          break;
        case "grapple_miss":
          spawnBurst(ev.x, ev.y, 3, "#a6d4ff", 1.1, 0);
          break;
        case "glide_swoop_snap":
          spawnBurst(ev.x, ev.y, 10, "#6cf2ff", 2.8, 0.5);
          break;
        case "zero_g_start":
          spawnBurst(ev.x, ev.y, 8, "#c4ffff", 2.2, 0);
          break;
        case "blink":
          spawnBurst(ev.x, ev.y, 9, "#c48cff", 2.6, 0);
          break;
        case "blink_wavedash":
          spawnBurst(ev.x, ev.y + 10, 12, "#6cf2ff", 3.2, 0.4);
          break;
        case "pogo_blast":
          spawnBurst(ev.x, ev.y, 9, "#ff9a3c", 2.6, 0);
          break;
        case "pogo_super":
          spawnBurst(ev.x, ev.y, 14, "#fff2b2", 3.4, 0.2);
          break;
        case "drill_enter":
          spawnBurst(ev.x, ev.y, 10, "#e8ac3e", 2.5, 0.5);
          break;
        case "drill_breach":
          spawnBurst(ev.x, ev.y, 14, "#ffd666", 3.4, 0.8);
          break;
        case "thruster_overburn":
          spawnBurst(ev.x, ev.y, 14, "#ff6b3d", 3.4, 0);
          break;
        case "aux_overheat":
          spawnBurst(ev.x, ev.y, 10, "#ff5a52", 2.2, 0.5);
          break;
        case "barrier_phase":
          spawnBurst(ev.x, ev.y, 7, "#c48cff", 2.0, 0);
          break;
        case "barrier_roll_smash":
          spawnBurst(ev.x, ev.y, 14, "#ffd666", 3.2, 0.4);
          break;
        case "barrier_drill_shatter":
          spawnBurst(ev.x, ev.y, 18, "#6cf2ff", 3.8, 0.5);
          break;
        case "spin_rev_charge":
          spawnBurst(ev.x, ev.y + 12, 4, "#ffd666", 1.5, 0.8);
          break;
        case "spin_rev_release":
          spawnBurst(ev.x, ev.y + 12, 8, "#6cf2ff", 2.5, 0.6);
          break;
        case "drop_curl_charge":
          spawnBurst(ev.x, ev.y, 6, "#6cf2ff", 2.0, 0);
          break;
        case "drop_curl_release":
          spawnBurst(ev.x, ev.y + 12, 10, "#c4ffff", 2.8, 0.8);
          break;
        case "grapple_latch":
          spawnBurst(ev.x, ev.y, 5, "#6cf2ff", 1.8, 0);
          break;
        case "antigrav_flip":
          spawnBurst(ev.x, ev.y, 10, "#b678ff", 2.4, 0);
          break;
        case "species_toggle":
          toastText = player.speciesMode === "ROLY" ? "ROLY: ROLL (1-7)" : "BASE: SLIDE (1-8)";
          toastTimer = 110;
          break;
        case "roll_mode_toggle":
          toastText = `ROLL: ${player.rollMode}`;
          toastTimer = 110;
          break;
        case "speed_upgrade_cycle":
          toastText = `SPEED: +${player.speedUpgradeStacks}`;
          toastTimer = 110;
          break;
        case "land":
          if ((ev.intensity ?? 0) > 0.4) {
            spawnBurst(ev.x, ev.y + 13, 3, "#a6d4ff", 1.1, 0.4);
          }
          break;
        default:
          break;
      }
    }
  };

  const drawFrameSprite = (
    frameKey: string,
    x: number,
    y: number,
    anchorX: number,
    anchorY: number,
    scaleX: number,
    rotation: number,
    alpha: number,
    tint?: string,
    scaleY = 1
  ) => {
    const f = frames[frameKey]?.frame;
    if (!f) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rotation);
    ctx.scale(scaleX, scaleY);
    ctx.globalAlpha = alpha;
    if (tint) {
      tintCtx.clearRect(0, 0, f.w, f.h);
      tintCtx.globalCompositeOperation = "source-over";
      tintCtx.drawImage(img, f.x, f.y, f.w, f.h, 0, 0, f.w, f.h);
      tintCtx.globalCompositeOperation = "source-atop";
      tintCtx.fillStyle = tint;
      tintCtx.fillRect(0, 0, f.w, f.h);
      ctx.drawImage(tintCanvas, 0, 0, f.w, f.h, -anchorX * f.w, -anchorY * f.h, f.w, f.h);
    } else {
      ctx.drawImage(img, f.x, f.y, f.w, f.h, -anchorX * f.w, -anchorY * f.h, f.w, f.h);
    }
    ctx.restore();
  };

  const renderHud = (snap?: InputSnapshot) => {
    const bx = 8;
    const by = 8;
    const bw = 74;
    const bh = 7;
    ctx.save();
    ctx.globalAlpha = 0.92;
    ctx.fillStyle = "#080d1b";
    ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = "#2f5eb5";
    ctx.lineWidth = 1;
    ctx.strokeRect(bx - 0.5, by - 0.5, bw + 1, bh + 1);

    const speed = Math.hypot(player.vx, player.vy);
    const ratio = Math.min(1, speed / 18.0);
    const filled = Math.round(ratio * 12);
    for (let i = 0; i < 12; i++) {
      const sx = bx + 1 + i * 6;
      if (i < filled) {
        ctx.fillStyle = i >= 7 ? "#ffffff" : i >= 4 ? "#ffd666" : "#26c8f0";
        ctx.globalAlpha = 1;
      } else {
        ctx.fillStyle = "#1e2c4a";
        ctx.globalAlpha = 0.65;
      }
      ctx.fillRect(sx, by + 1, 5, bh - 2);
    }
    ctx.restore();

    const maxSlots = player.speciesMode === "ROLY" ? 7 : 8;
    const flashHot = (player.ticks >> 2) % 2 === 0;
    ctx.font = "bold 6px monospace";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    for (let i = 0; i < maxSlots; i++) {
      const s = (i + 1) as AuxSlot;
      const active = player.activeAux === s;
      const st = getAuxResourceStatus(player, s);
      const sx = 8 + i * 19;
      const sy = NATIVE_H - 25;
      ctx.fillStyle = "#6ba6f2";
      ctx.fillText(`${i + 1}`, 14 + i * 19, NATIVE_H - 34);

      ctx.save();
      ctx.globalAlpha = active ? 0.94 : 0.76;
      ctx.fillStyle = st.overheated ? "#38151d" : active ? "#1a2d54" : "#0b1021";
      ctx.fillRect(sx, sy, 16, 16);
      ctx.globalAlpha = 1;
      ctx.restore();
      drawAuxIcon(ctx, s, sx + 8, sy + 7, active);

      const cd = Math.max(0, Math.min(1, st.cooldownRatio ?? 0));
      if (cd > 0.02) {
        const h = Math.max(1, Math.round(14 * cd));
        ctx.save();
        ctx.globalAlpha = st.overheated ? 0.42 : 0.56;
        ctx.fillStyle = st.overheated ? "#ff453a" : "#060914";
        ctx.fillRect(sx + 1, sy + 15 - h, 14, h);
        ctx.restore();
      }

      ctx.save();
      ctx.strokeStyle = st.overheated ? (flashHot ? "#ff5a52" : "#ff9a3c") : active ? "#6cf2ff" : "#2a3f6e";
      ctx.lineWidth = active ? 1.5 : 1;
      ctx.strokeRect(sx, sy, 16, 16);
      ctx.restore();

      if (st.maxCharges && st.maxCharges > 0) {
        const ready = st.charges ?? 0;
        for (let c = 0; c < st.maxCharges; c++) {
          ctx.fillStyle = c < ready ? (active ? "#fff2b2" : "#6cf2ff") : "#1b2847";
          ctx.fillRect(sx + 2 + c * 4, sy + 2, 3, 2);
        }
      }

      const isDepleted =
        st.overheated ||
        st.active ||
        st.ratio < 0.99 ||
        (st.maxCharges !== undefined && (st.charges ?? 0) < st.maxCharges);
      if (active || isDepleted) {
        const barY = sy + 18;
        const clamped = Math.max(0, Math.min(1, st.ratio));
        ctx.fillStyle = "rgba(8, 13, 27, 0.92)";
        ctx.fillRect(sx, barY, 16, 3);
        if (clamped > 0.02) {
          ctx.fillStyle = st.overheated
            ? flashHot
              ? "#ff5a52"
              : "#ff9a3c"
            : (st.secondaryRatio ?? 0) >= PHYSICS.glideSwoopSnapThreshold
              ? "#ffd666"
              : st.kind === "CHARGES" && (st.charges ?? 0) === 0
                ? "#ff9a3c"
                : clamped > 0.28
                  ? "#6cf2ff"
                  : "#ff9a3c";
          ctx.fillRect(sx + 1, barY + 1, Math.max(1, Math.round(14 * clamped)), 1);
        }
      }
    }

    if (snap?.hasMouse) {
      const mx = Math.round(snap.mouseScreenX);
      const my = Math.round(snap.mouseScreenY);
      ctx.save();
      ctx.globalAlpha = 0.85;
      strokeLine(ctx, mx - 4, my + 0.5, mx - 2, my + 0.5, "#6cf2ff", 1);
      strokeLine(ctx, mx + 2, my + 0.5, mx + 4, my + 0.5, "#6cf2ff", 1);
      strokeLine(ctx, mx + 0.5, my - 4, mx + 0.5, my - 2, "#6cf2ff", 1);
      strokeLine(ctx, mx + 0.5, my + 2, mx + 0.5, my + 4, "#6cf2ff", 1);
      ctx.globalAlpha = 1;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(mx, my, 1, 1);
      ctx.restore();
    }

    if (toastTimer > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, toastTimer / 25);
      ctx.fillStyle = "#fff2b2";
      ctx.font = "bold 7px monospace";
      ctx.textAlign = "right";
      ctx.textBaseline = "bottom";
      ctx.fillText(toastText, NATIVE_W - 8, NATIVE_H - 10);
      ctx.restore();
    }

    if (debugVisible) {
      const spd = Math.hypot(player.vx, player.vy);
      const tier = spd >= PHYSICS.hyperSpeedThreshold ? "HYPER" : spd >= PHYSICS.overdriveThreshold ? "MACH" : "BASE";
      const st = getActiveAuxStatus(player);
      const resStr = st.overheated
        ? "HEAT"
        : st.maxCharges !== undefined
          ? `${st.charges}/${st.maxCharges}`
          : `${Math.round(st.ratio * 100)}%`;
      const txt =
        `${player.speciesMode}(${player.rollMode}) +${player.speedUpgradeStacks} | ${tier} ${spd.toFixed(2)} | ` +
        `[${player.activeAux}] ${getAuxName(player.activeAux)} (${resStr}) | ${player.animState} | L${player.loopLayer} G${player.gravDir}`;
      ctx.fillStyle = "#c4ffff";
      ctx.font = "7px monospace";
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(txt, 8, 20);
    }
  };

  window.__ROLY_DEBUG__ = {
    getState: () => ({
      x: Number(player.x.toFixed(2)),
      y: Number(player.y.toFixed(2)),
      vx: Number(player.vx.toFixed(3)),
      vy: Number(player.vy.toFixed(3)),
      groundSpeed: Number(player.groundSpeed.toFixed(3)),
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
      glideDiveCharge: Number(player.glideDiveCharge.toFixed(2)),
      glideBraking: player.glideBraking,
      zeroGActive: player.zeroGActive,
      blinkActive: player.blinkActive,
      drillActive: player.drillActive,
      thrusterActive: player.thrusterActive,
      shrapnelCount: player.shrapnel.length,
      brokenBarrierCount: Object.values(player.brokenBarriers).filter((t) => t > 0).length,
      dropCurlActive: player.dropCurlActive,
      ticks: player.ticks,
      camX: Number(camera.x.toFixed(1)),
      camY: Number(camera.y.toFixed(1)),
      camZoom: Number(camera.zoom.toFixed(3)),
      activeChainId: player.activeChainId,
      normalY: Number(player.normalY.toFixed(3)),
    }),
    toggleDebugHud: () => {
      debugVisible = !debugVisible;
    },
  };

  const skyBands = [
    { y: 0, h: 48, color: "#0b1021" },
    { y: 48, h: 48, color: "#0f162c" },
    { y: 96, h: 48, color: "#131d38" },
    { y: 144, h: 48, color: "#172445" },
    { y: 192, h: 48, color: "#1b2b52" },
  ];

  let accumulator = 0;
  let elapsedSec = 0;
  let lastTime = performance.now();
  let lastSnap: InputSnapshot | undefined;
  let prevAux: AuxSlot = player.activeAux;

  const frameLoop = (now: number) => {
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;
    accumulator += dt;
    elapsedSec += dt;

    while (accumulator >= FIXED_DT) {
      const snap = input.consumeTick(camera.x, camera.y, camera.zoom);
      lastSnap = snap;
      if (snap.mutePressed) sfx.toggleMute();
      if (snap.debugTogglePressed) debugVisible = !debugVisible;
      if (toastTimer > 0) toastTimer--;

      const events = stepPlayer(player, snap, world);
      input.setCurrentSlot(player.activeAux, player.speciesMode === "ROLY" ? 7 : 8);
      if (player.activeAux !== prevAux) {
        prevAux = player.activeAux;
        toastText = `[${player.activeAux}] ${getAuxName(player.activeAux)}`;
        toastTimer = 110;
      }
      handleEvents(events);
      sfx.playEvents(events);

      if (events.some((e) => e.type === "respawn")) {
        snapCamera(camera, player, world);
      } else {
        updateCamera(camera, player, world);
      }

      const animKey = ANIM_MAP[player.animState];
      if (currentAnim !== animKey) {
        currentAnim = animKey;
        animCursor = 0;
      }
      const absSpd = Math.abs(player.groundSpeed);
      let animSpeed = 0.12;
      switch (player.animState) {
        case "IDLE":
          animSpeed = 0.045;
          break;
        case "WALK":
          animSpeed = 0.09 + absSpd * 0.045;
          break;
        case "RUN":
          animSpeed = 0.16 + Math.max(0, absSpd - 2.0) * 0.05;
          break;
        case "MACH":
          animSpeed = 0.36;
          break;
        case "ROLL":
        case "DROP_CURL":
          animSpeed = Math.max(0.18, Math.min(0.68, 0.16 + Math.hypot(player.vx, player.vy) * 0.045));
          break;
        case "SPIN_REV":
          animSpeed = 0.42;
          break;
        default:
          animSpeed = 0.12;
          break;
      }
      const seq = animations[currentAnim] ?? animations["idle"];
      animCursor = (animCursor + animSpeed) % seq.length;
      const frameKey = seq[Math.floor(animCursor)];

      const totalSpd = Math.hypot(player.vx, player.vy);
      const isHyperTick = totalSpd >= PHYSICS.hyperSpeedThreshold;
      if ((totalSpd >= 6.4 || player.blinkActive) && (player.blinkActive || player.ticks % 2 === 0)) {
        const isGrounded = player.grounded;
        const ax = 32 / 64;
        const ay = isGrounded ? 46 / 48 : 31 / 48;
        const sx = Math.round(isGrounded ? player.x - player.normalX * PHYSICS.standRadius : player.x);
        const sy = Math.round(isGrounded ? player.y - player.normalY * PHYSICS.standRadius : player.y);
        afterimages.push({
          frameKey,
          x: sx,
          y: sy,
          anchorX: ax,
          anchorY: ay,
          scaleX: player.wallSliding ? player.facing : player.gravDir === -1 ? -player.facing : player.facing,
          rotation: player.spriteAngle,
          tint: player.blinkActive
            ? "#c48cff"
            : isHyperTick
              ? "#c4ffff"
              : player.glideActive
                ? "#6cf2ff"
                : player.gravDir === -1 || player.zeroGActive
                  ? "#b678ff"
                  : "#4780da",
          life: isHyperTick ? 12 : 10,
          maxLife: isHyperTick ? 12 : 10,
        });
      }

      for (let i = afterimages.length - 1; i >= 0; i--) {
        afterimages[i].life--;
        if (afterimages[i].life <= 0) afterimages.splice(i, 1);
      }

      for (let i = particles.length - 1; i >= 0; i--) {
        const pt = particles[i];
        pt.x += pt.vx;
        pt.y += pt.vy;
        pt.vy += 0.04;
        pt.life--;
        if (pt.life <= 0) particles.splice(i, 1);
      }

      accumulator -= FIXED_DT;
    }

    for (const b of skyBands) {
      ctx.fillStyle = b.color;
      ctx.fillRect(0, b.y, NATIVE_W, b.h);
    }

    for (const s of stars) {
      const factor = s.layer === 1 ? 0.14 : 0.06;
      const sx = (((s.x - camera.x * factor) % NATIVE_W) + NATIVE_W) % NATIVE_W;
      const sy = (((s.y - camera.y * factor) % NATIVE_H) + NATIVE_H) % NATIVE_H;
      const twinkle = 0.75 + 0.25 * Math.sin(elapsedSec * 3.0 + s.x * 0.13);
      ctx.globalAlpha = s.alpha * twinkle;
      ctx.fillStyle = s.color;
      ctx.fillRect(Math.floor(sx), Math.floor(sy), s.size, s.size);
    }
    ctx.globalAlpha = 1;

    const gSize = 48;
    const ox = -(((camera.x * 0.25) % gSize) + gSize) % gSize;
    const oy = -(((camera.y * 0.25) % gSize) + gSize) % gSize;
    ctx.save();
    ctx.globalAlpha = 0.22;
    ctx.strokeStyle = "#22335e";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = ox; x <= NATIVE_W; x += gSize) {
      ctx.moveTo(Math.round(x) + 0.5, 0);
      ctx.lineTo(Math.round(x) + 0.5, NATIVE_H);
    }
    for (let y = oy; y <= NATIVE_H; y += gSize) {
      ctx.moveTo(0, Math.round(y) + 0.5);
      ctx.lineTo(NATIVE_W, Math.round(y) + 0.5);
    }
    ctx.stroke();
    ctx.restore();

    renderWorldStatic(ctx, world, camera);

    const viewW = NATIVE_W / camera.zoom;
    ctx.save();
    ctx.scale(camera.zoom, camera.zoom);
    ctx.translate(-camera.x, -camera.y);

    // 1. Floor & Ceiling Speed Boost Pads
    for (const pad of world.boostPads) {
      const halfW = pad.width * 0.5;
      if (pad.x + halfW < camera.x - 16 || pad.x - halfW > camera.x + viewW + 16) continue;
      const py = pad.onCeiling ? pad.y + 3 : pad.y - 3;
      const triggered = (player.toyCooldowns[pad.id] ?? 0) > 0;
      ctx.save();
      ctx.globalAlpha = 0.95;
      ctx.fillStyle = triggered ? "#ffffff" : "#162442";
      ctx.fillRect(pad.x - halfW, py - 2, pad.width, 4);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = triggered ? "#fff2b2" : "#52f0ff";
      ctx.lineWidth = 1;
      ctx.strokeRect(pad.x - halfW, py - 2, pad.width, 4);

      const scroll = ((elapsedSec * 42) % 12) * pad.dirX;
      ctx.strokeStyle = triggered ? "#fff2b2" : "#ffd666";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let cx = pad.x - halfW + 6; cx <= pad.x + halfW - 6; cx += 12) {
        let px = cx + scroll;
        if (px > pad.x + halfW - 4) px -= pad.width - 8;
        if (px < pad.x - halfW + 4) px += pad.width - 8;
        ctx.moveTo(px - pad.dirX * 3, py - 2);
        ctx.lineTo(px + pad.dirX * 2, py);
        ctx.lineTo(px - pad.dirX * 3, py + 2);
      }
      ctx.stroke();
      ctx.restore();
    }

    // 2. Kinetic Springs (Vertical & 45-deg Diagonal)
    for (const sp of world.springs) {
      if (sp.x + 24 < camera.x || sp.x - 24 > camera.x + viewW) continue;
      const cd = player.toyCooldowns[sp.id] ?? 0;
      const ext = cd > 0 ? 5 * (cd / 14) : 0;
      const dx = sp.dirX;
      const dy = sp.dirY;
      const px = -dy;
      const py = dx;
      const baseX = sp.x - dx * 4;
      const baseY = sp.y - dy * 4;
      const padX = sp.x + dx * (3 + ext);
      const padY = sp.y + dy * (3 + ext);

      ctx.save();
      ctx.lineCap = "round";
      strokeLine(ctx, baseX - px * 8, baseY - py * 8, baseX + px * 8, baseY + py * 8, "#3b5998", 3);
      strokeLine(ctx, baseX - px * 3, baseY - py * 3, padX + px * 3, padY + py * 3, "#c4d4ee", 1.5);
      strokeLine(ctx, baseX + px * 3, baseY + py * 3, padX - px * 3, padY - py * 3, "#c4d4ee", 1.5);
      strokeLine(ctx, padX - px * 10, padY - py * 10, padX + px * 10, padY + py * 10, cd > 0 ? "#ffffff" : "#ff6b3d", 4);
      strokeLine(ctx, padX - px * 8, padY - py * 8, padX + px * 8, padY + py * 8, "#ffd666", 1.5);
      ctx.restore();
    }

    // 3. Mouse-Aimed Directional Launch Rings
    for (const lr of world.launchRings) {
      if (lr.x + 36 < camera.x || lr.x - 36 > camera.x + viewW) continue;
      const cd = player.toyCooldowns[lr.id] ?? 0;
      const near = Math.hypot(player.x - lr.x, player.y - lr.y) <= 240;
      let aimX = lr.defaultDirX;
      let aimY = lr.defaultDirY;
      if (near && lastSnap?.hasMouse) {
        const mx = lastSnap.mouseWorldX - lr.x;
        const my = lastSnap.mouseWorldY - lr.y;
        const ml = Math.hypot(mx, my);
        if (ml > 6) {
          aimX = mx / ml;
          aimY = my / ml;
        }
      }
      const pulse = 0.72 + 0.22 * Math.sin(elapsedSec * 5.2);
      const rOuter = cd > 0 ? lr.radius + 4 : lr.radius;
      ctx.save();
      ctx.globalAlpha = pulse;
      ctx.strokeStyle = cd > 0 ? "#ffffff" : near ? "#6cf2ff" : "#b678ff";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(lr.x, lr.y, rOuter, 0, Math.PI * 2);
      ctx.stroke();

      ctx.globalAlpha = pulse * 0.85;
      ctx.strokeStyle = "#fff2b2";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(lr.x, lr.y, lr.radius - 4, 0, Math.PI * 2);
      ctx.stroke();

      const px = -aimY;
      const py = aimX;
      const tipX = lr.x + aimX * (lr.radius + 8);
      const tipY = lr.y + aimY * (lr.radius + 8);
      const backX = lr.x + aimX * (lr.radius + 1);
      const backY = lr.y + aimY * (lr.radius + 1);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = cd > 0 ? "#ffffff" : near ? "#ffd666" : "#6cf2ff";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(backX + px * 5, backY + py * 5);
      ctx.lineTo(tipX, tipY);
      ctx.lineTo(backX - px * 5, backY - py * 5);
      ctx.stroke();

      ctx.globalAlpha = 0.9;
      ctx.fillStyle = cd > 0 ? "#ffffff" : "#6cf2ff";
      ctx.beginPath();
      ctx.arc(lr.x, lr.y, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 4. Destructible Environmental Barriers (Crystal & Chitin bulkheads + regen outline)
    for (const b of world.barriers) {
      if (b.x + b.w < camera.x - 16 || b.x > camera.x + viewW + 16) continue;
      const brokenCd = player.brokenBarriers[b.id] ?? 0;
      const isCrystal = b.kind === "CRYSTAL";
      if (brokenCd > 0) {
        ctx.save();
        ctx.globalAlpha = brokenCd < 45 ? 0.35 + 0.25 * Math.sin(elapsedSec * 22) : 0.18;
        ctx.strokeStyle = isCrystal ? "#c48cff" : "#e8ac3e";
        ctx.lineWidth = 1;
        ctx.strokeRect(b.x, b.y, b.w, b.h);
        ctx.restore();
        continue;
      }
      ctx.save();
      ctx.globalAlpha = 0.94;
      ctx.fillStyle = isCrystal ? "#3b2a58" : "#452b1d";
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = isCrystal ? "#c48cff" : "#e8ac3e";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(b.x, b.y, b.w, b.h);

      ctx.globalAlpha = 0.85;
      ctx.strokeStyle = isCrystal ? "#6cf2ff" : "#fff2b2";
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (b.orientation === "VERTICAL") {
        for (let cy = b.y + 10; cy < b.y + b.h - 6; cy += 14) {
          ctx.moveTo(b.x + 2, cy);
          ctx.lineTo(b.x + b.w * 0.55, cy + 4);
          ctx.lineTo(b.x + b.w - 2, cy - 2);
        }
      } else {
        for (let cx = b.x + 8; cx < b.x + b.w - 6; cx += 14) {
          ctx.moveTo(cx, b.y + 2);
          ctx.lineTo(cx + 4, b.y + b.h * 0.55);
          ctx.lineTo(cx - 2, b.y + b.h - 2);
        }
      }
      ctx.stroke();
      ctx.restore();
    }

    // 5. Interactive Slipstream Hoops (Section 08)
    for (let i = 0; i < world.guideRings.length; i++) {
      const gr = world.guideRings[i];
      if (gr.x + 20 < camera.x || gr.x - 20 > camera.x + viewW) continue;
      const cd = player.toyCooldowns[gr.id] ?? 0;
      const pulse = cd > 0 ? 1.0 : 0.52 + 0.2 * Math.sin(elapsedSec * 3.2 + i * 0.9);
      const rx = cd > 0 ? 9 : 7;
      const ry = cd > 0 ? gr.radius + 3 : gr.radius;
      ctx.save();
      ctx.globalAlpha = pulse;
      ctx.strokeStyle = cd > 0 ? "#ffffff" : "#ffd666";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(gr.x, gr.y, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = pulse * 0.85;
      ctx.strokeStyle = cd > 0 ? "#6cf2ff" : "#fff2b2";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(gr.x, gr.y, rx - 2, ry - 2, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    for (const a of world.grappleAnchors) {
      if (a.x + 24 < camera.x || a.x - 24 > camera.x + viewW) continue;
      const isTarget = player.grapplePreview?.kind === "anchor" && player.grapplePreview.anchorId === a.id;
      const isLatched = player.grappleActive && player.grappleTarget?.anchorId === a.id;
      const col = isLatched ? "#ffffff" : isTarget ? "#6cf2ff" : "#26c8f0";
      ctx.save();
      ctx.globalAlpha = isTarget || isLatched ? 1 : 0.8;
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(a.x, a.y, a.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(a.x, a.y, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    for (const a of afterimages) {
      drawFrameSprite(a.frameKey, a.x, a.y, a.anchorX, a.anchorY, a.scaleX, a.rotation, (a.life / a.maxLife) * 0.42, a.tint);
    }

    // Dotted Grapple aim preview & reticle on ANY surface or anchor (Gold = ZIP, Cyan = SWING)
    if (player.activeAux === 1 && !player.grappleActive && !player.grappleShot && player.grapplePreview) {
      const gx = player.x + player.facing * 12;
      const gy = player.y - 6;
      const tx = player.grapplePreview.x;
      const ty = player.grapplePreview.y;
      const upElevAngle = Math.atan2(-(ty - player.y) * player.gravDir, Math.max(1, Math.abs(tx - player.x)));
      const willZip = player.grapplePreview.kind !== "anchor" && upElevAngle <= PHYSICS.grappleZipAngleRad;
      const dotCol = willZip ? "#ffd666" : "#6cf2ff";

      const dx = tx - gx;
      const dy = ty - gy;
      const dist = Math.hypot(dx, dy);
      const steps = Math.max(2, Math.floor(dist / 10));
      ctx.fillStyle = willZip ? "rgba(255, 214, 102, 0.52)" : "rgba(108, 242, 255, 0.5)";
      for (let i = 1; i < steps; i++) {
        const t = i / steps;
        ctx.fillRect(Math.round(gx + dx * t), Math.round(gy + dy * t), 1, 1);
      }
      const rr = player.grapplePreview.kind === "anchor" ? 13 : 6;
      const m = 3;
      ctx.strokeStyle = willZip ? "#ffd666" : "#fff2b2";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(tx - rr, ty - rr + m); ctx.lineTo(tx - rr, ty - rr); ctx.lineTo(tx - rr + m, ty - rr);
      ctx.moveTo(tx + rr - m, ty - rr); ctx.lineTo(tx + rr, ty - rr); ctx.lineTo(tx + rr, ty - rr + m);
      ctx.moveTo(tx - rr, ty + rr - m); ctx.lineTo(tx - rr, ty + rr); ctx.lineTo(tx - rr + m, ty + rr);
      ctx.moveTo(tx + rr - m, ty + rr); ctx.lineTo(tx + rr, ty + rr); ctx.lineTo(tx + rr, ty + rr - m);
      ctx.stroke();
      ctx.fillStyle = dotCol;
      ctx.beginPath();
      ctx.arc(tx, ty, 2, 0, Math.PI * 2);
      ctx.fill();
    }

    // In-flight Always-Fire Grapple Projectile Hook (extending or retracting on miss!)
    if (player.grappleShot) {
      const gx = player.x + player.facing * 12;
      const gy = player.y - 8 * player.gravDir;
      const sx = player.grappleShot.x;
      const sy = player.grappleShot.y;
      const isExt = player.grappleShot.state === "EXTENDING";
      ctx.save();
      ctx.globalAlpha = 0.5;
      strokeLine(ctx, gx, gy, sx, sy, isExt ? "#26c8f0" : "#6ba6f2", 3);
      ctx.globalAlpha = 0.95;
      strokeLine(ctx, gx, gy, sx, sy, isExt ? "#c4ffff" : "#a6d4ff", 1.5);
      ctx.fillStyle = isExt ? "#fff2b2" : "#a6d4ff";
      ctx.beginPath();
      ctx.arc(sx, sy, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Active Grapple tether beam (Gold = ZIP winch, Cyan = SWING pendulum)
    if (player.grappleActive && player.grappleTarget) {
      const gx = player.x + player.facing * 14;
      const gy = player.y - 10;
      const ax = player.grappleTarget.x;
      const ay = player.grappleTarget.y;
      const isZip = player.grappleMode === "ZIP";
      ctx.save();
      ctx.globalAlpha = 0.5;
      strokeLine(ctx, gx, gy, ax, ay, isZip ? "#e8ac3e" : "#26c8f0", 4);
      ctx.globalAlpha = 1;
      strokeLine(ctx, gx, gy, ax, ay, isZip ? "#fff2b2" : "#c4ffff", 2);
      ctx.fillStyle = isZip ? "#ffd666" : "#fff2b2";
      ctx.beginPath();
      ctx.arc(ax, ay, 3.5, 0, Math.PI * 2);
      ctx.fill();
      const t = (elapsedSec * (isZip ? 6.5 : 4.0)) % 1;
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(gx + (ax - gx) * t, gy + (ay - gy) * t, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Glider mouse-pitch arrow + Dive-Charge glow + Air-Brake flare fins
    if (player.glideActive) {
      if (lastSnap?.hasMouse) {
        const dx = lastSnap.mouseWorldX - player.x;
        const dy = lastSnap.mouseWorldY - player.y;
        const len = Math.hypot(dx, dy);
        if (len > 14) {
          const ux = dx / len;
          const uy = dy / len;
          const ax = player.x + ux * 28;
          const ay = player.y + uy * 28;
          ctx.save();
          ctx.globalAlpha = 0.8;
          strokeLine(ctx, player.x + ux * 16, player.y + uy * 16, ax, ay, player.glideBraking ? "#ff9a3c" : "#6cf2ff", 1.5);
          ctx.globalAlpha = 0.9;
          ctx.fillStyle = "#fff2b2";
          ctx.beginPath();
          ctx.arc(ax, ay, 2, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
      if (player.glideDiveCharge >= PHYSICS.glideSwoopSnapThreshold) {
        ctx.save();
        ctx.globalAlpha = 0.55 + player.glideDiveCharge * 0.4;
        ctx.strokeStyle = "#ffd666";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(player.x, player.y, 17, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      if (player.glideBraking) {
        ctx.save();
        ctx.globalAlpha = 0.85;
        strokeLine(ctx, player.x - player.glideDir * 14, player.y - 11, player.x - player.glideDir * 18, player.y + 11, "#ff9a3c", 2);
        ctx.restore();
      }
    }

    // Phase-Blink warp streak & portal rings
    if (player.blinkActive) {
      ctx.save();
      ctx.globalAlpha = 0.45;
      strokeLine(ctx, player.blinkStartX, player.blinkStartY, player.x, player.y, "#b678ff", 7);
      ctx.globalAlpha = 0.98;
      strokeLine(ctx, player.blinkStartX, player.blinkStartY, player.x, player.y, "#c4ffff", 2);
      ctx.globalAlpha = 0.7;
      ctx.strokeStyle = "#c48cff";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(player.blinkStartX, player.blinkStartY, 10, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = "#6cf2ff";
      ctx.beginPath();
      ctx.arc(player.x, player.y, 12, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    const seq = animations[currentAnim] ?? animations["idle"];
    const curFrame = seq[Math.floor(animCursor)];
    const isGrounded = player.grounded;
    const visualFlip = player.wallSliding ? player.facing : player.gravDir === -1 ? -player.facing : player.facing;
    let drawScaleX = visualFlip;
    let drawScaleY = 1;
    let drawRot = player.spriteAngle;
    let spriteAlpha = player.drillActive ? 0.38 : 1;
    let spriteTint: string | undefined;

    if (player.blinkActive) {
      drawScaleX = visualFlip * 1.18;
      drawScaleY = 0.84;
      drawRot = Math.atan2(player.blinkDirY, Math.abs(player.blinkDirX)) * 0.45 * visualFlip;
      spriteAlpha = 0.34;
      spriteTint = "#d49eff";
    } else if (player.thrusterActive && !isGrounded) {
      drawRot = Math.atan2(player.thrusterDirY, Math.max(0.25, Math.abs(player.thrusterDirX))) * 0.42 * visualFlip;
    }

    if (isGrounded) {
      drawFrameSprite(
        curFrame,
        Math.round(player.x - player.normalX * PHYSICS.standRadius),
        Math.round(player.y - player.normalY * PHYSICS.standRadius),
        32 / 64,
        46 / 48,
        drawScaleX,
        drawRot,
        spriteAlpha,
        spriteTint,
        drawScaleY
      );
    } else {
      drawFrameSprite(
        curFrame,
        Math.round(player.x),
        Math.round(player.y),
        32 / 64,
        31 / 48,
        drawScaleX,
        drawRot,
        spriteAlpha,
        spriteTint,
        drawScaleY
      );
    }

    // Tier 3 Hyper-Speed Slipstream shockwave arc (>= 9.5 px/f)
    const curSpd = Math.hypot(player.vx, player.vy);
    if (curSpd >= PHYSICS.hyperSpeedThreshold && !player.drillActive && !player.blinkActive) {
      const ux = player.vx / curSpd;
      const uy = player.vy / curSpd;
      const px = -uy;
      const py = ux;
      const pulse = 0.65 + 0.25 * Math.sin(elapsedSec * 18);
      ctx.save();
      ctx.globalAlpha = pulse;
      ctx.strokeStyle = "#c4ffff";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(player.x - ux * 10 + px * 15, player.y - uy * 10 + py * 15);
      ctx.lineTo(player.x + ux * 17, player.y + uy * 17);
      ctx.lineTo(player.x - ux * 10 - px * 15, player.y - uy * 10 - py * 15);
      ctx.stroke();
      ctx.globalAlpha = pulse * 0.9;
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(player.x - ux * 6 + px * 11, player.y - uy * 6 + py * 11);
      ctx.lineTo(player.x + ux * 14, player.y + uy * 14);
      ctx.lineTo(player.x - ux * 6 - px * 11, player.y - uy * 6 - py * 11);
      ctx.stroke();
      ctx.restore();
    }

    // Meteor Dive-Curl vertical speed lines
    if (player.diveCurling && !player.grounded) {
      const dir = player.gravDir;
      ctx.save();
      ctx.globalAlpha = 0.75;
      strokeLine(ctx, player.x - 10, player.y - dir * 18, player.x - 10, player.y + dir * 6, "#6cf2ff", 1);
      strokeLine(ctx, player.x + 10, player.y - dir * 18, player.x + 10, player.y + dir * 6, "#6cf2ff", 1);
      ctx.restore();
    }

    // Antigrav inverted aura OR Zero-G Velocity Lock gyro-rings
    if (player.gravDir === -1 || player.antigravFlashTimer > 0 || player.zeroGActive) {
      const alpha = player.zeroGActive ? 0.9 : player.antigravFlashTimer > 0 ? 0.95 : 0.48 + 0.14 * Math.sin(elapsedSec * 7);
      const r = player.zeroGActive ? 19 : player.antigravFlashTimer > 0 ? 22 + (18 - player.antigravFlashTimer) * 0.8 : 20;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = player.zeroGActive ? "#6cf2ff" : "#b678ff";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(Math.round(player.x), Math.round(player.y), r, 0, Math.PI * 2);
      ctx.stroke();
      if (player.zeroGActive) {
        ctx.globalAlpha = 0.85;
        ctx.strokeStyle = "#b678ff";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(Math.round(player.x), Math.round(player.y), 14, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.globalAlpha = alpha * 0.9;
        ctx.strokeStyle = "#6cf2ff";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.ellipse(Math.round(player.x), Math.round(player.y + (player.gravDir === -1 ? -16 : 16)), 12, 3, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Recoil-Lance / Kinetic Pogo directional blast shockwave (double ring on Super-Pogo!)
    if (player.pogoFlashTimer > 0) {
      const ratio = player.pogoFlashTimer / 14;
      const bx = player.x + player.pogoBlastDirX * 14;
      const by = player.y + player.pogoBlastDirY * 14;
      const px = -player.pogoBlastDirY;
      const py = player.pogoBlastDirX;
      const mainCol = player.pogoWasSuper ? "#fff2b2" : "#ff9a3c";
      ctx.save();
      ctx.globalAlpha = ratio;
      ctx.strokeStyle = mainCol;
      ctx.lineWidth = player.pogoWasSuper ? 2.5 : 2;
      ctx.beginPath();
      ctx.moveTo(bx + px * 11, by + py * 11);
      ctx.lineTo(player.x + player.pogoBlastDirX * 26, player.y + player.pogoBlastDirY * 26);
      ctx.lineTo(bx - px * 11, by - py * 11);
      ctx.stroke();
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(bx, by, 7 + (1 - ratio) * 12, 0, Math.PI * 2);
      ctx.stroke();
      if (player.pogoWasSuper) {
        ctx.globalAlpha = ratio * 0.85;
        ctx.strokeStyle = "#6cf2ff";
        ctx.beginPath();
        ctx.arc(bx, by, 13 + (1 - ratio) * 16, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Sub-Drill spinning nosecone + glowing seismic underground burrow halo!
    if (player.drillActive || player.drillSpinning) {
      const dx = player.drillDirX || player.facing;
      const dy = player.drillDirY || 0;
      const px = -dy;
      const py = dx;
      const tipX = player.x + dx * 21;
      const tipY = player.y + dy * 21;
      const baseX = player.x + dx * 7;
      const baseY = player.y + dy * 7;
      ctx.save();
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = "#ffd666";
      ctx.beginPath();
      ctx.moveTo(baseX + px * 8, baseY + py * 8);
      ctx.lineTo(tipX, tipY);
      ctx.lineTo(baseX - px * 8, baseY - py * 8);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 0.95;
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1;
      ctx.stroke();
      if (player.drillActive) {
        const pulseR = 15 + Math.sin(elapsedSec * 28) * 2.5;
        ctx.globalAlpha = 0.95;
        ctx.strokeStyle = "#6cf2ff";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(player.x, player.y, pulseR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 0.7;
        ctx.strokeStyle = "#ffd666";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(player.x, player.y, pulseR - 4, 0, Math.PI * 2);
        ctx.stroke();
        if (player.ticks % 2 === 0) {
          spawnBurst(player.x - dx * 6, player.y - dy * 6, 1, "#e8ac3e", 1.4, 0.2);
        }
      }
      ctx.restore();
    }

    // Ion Thruster glowing jet exhaust plume (shifts cyan -> amber -> coral-white near Overburn!)
    if (player.thrusterActive) {
      const ex = -player.thrusterDirX;
      const ey = -player.thrusterDirY;
      const px = -ey;
      const py = ex;
      const fuelRatio = player.thrusterFuel / PHYSICS.thrusterMaxFuel;
      const outerCol = fuelRatio < 0.18 ? "#ff5a52" : fuelRatio < 0.42 ? "#ff9a3c" : "#6cf2ff";
      const coreCol = fuelRatio < 0.18 ? "#ffffff" : "#fff2b2";
      const flick = 18 + Math.sin(elapsedSec * 48) * 5;
      ctx.save();
      ctx.globalAlpha = 0.88;
      ctx.fillStyle = outerCol;
      ctx.beginPath();
      ctx.moveTo(player.x + px * 5 + ex * 6, player.y + py * 5 + ey * 6);
      ctx.lineTo(player.x + ex * (flick + 9), player.y + ey * (flick + 9));
      ctx.lineTo(player.x - px * 5 + ex * 6, player.y - py * 5 + ey * 6);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 0.96;
      ctx.fillStyle = coreCol;
      ctx.beginPath();
      ctx.moveTo(player.x + px * 3 + ex * 6, player.y + py * 3 + ey * 6);
      ctx.lineTo(player.x + ex * flick, player.y + ey * flick);
      ctx.lineTo(player.x - px * 3 + ex * 6, player.y - py * 3 + ey * 6);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Clean Landing / Slope Catch expanding kinetic spark ring
    if (player.cleanCatchTimer > 0) {
      const t = 1 - player.cleanCatchTimer / 18;
      ctx.save();
      ctx.globalAlpha = 1 - t;
      ctx.strokeStyle = "#fff2b2";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(Math.round(player.x), Math.round(player.y + 12 * player.gravDir), 10 + t * 18, 4 + t * 4, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Live Drill Shrapnel projectiles (sharp glowing shards!)
    for (const s of player.shrapnel) {
      const alpha = Math.min(1, s.life / 12);
      ctx.save();
      ctx.globalAlpha = alpha;
      strokeLine(ctx, s.x - s.vx * 0.7, s.y - s.vy * 0.7, s.x, s.y, s.kind === "CRYSTAL" ? "#6cf2ff" : "#ffd666", 2);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(Math.round(s.x - 1), Math.round(s.y - 1), 3, 3);
      ctx.restore();
    }

    // Subtle Near-Player Diegetic Resource Micro-Gauge (auto-hides when 100% full & idle!)
    const auxSt = getActiveAuxStatus(player);
    const showMicro =
      auxSt.overheated ||
      auxSt.active ||
      auxSt.ratio < 0.99 ||
      (auxSt.maxCharges !== undefined && (auxSt.charges ?? 0) < auxSt.maxCharges) ||
      (auxSt.cooldownRatio ?? 0) > 0.02;
    if (showMicro) {
      const gx = Math.round(player.x - 9);
      const gy = Math.round(player.y + (player.gravDir === 1 ? 20 : -23));
      const hotFlash = (player.ticks >> 2) % 2 === 0;
      const barCol = auxSt.overheated
        ? hotFlash
          ? "#ff5a52"
          : "#ff9a3c"
        : (auxSt.secondaryRatio ?? 0) >= PHYSICS.glideSwoopSnapThreshold
          ? "#ffd666"
          : auxSt.ratio > 0.25
            ? "#6cf2ff"
            : "#ff9a3c";
      ctx.fillStyle = "rgba(8, 13, 27, 0.86)";
      ctx.fillRect(gx, gy, 18, 3);
      const w = Math.max(0, Math.round(16 * Math.max(0, Math.min(1, auxSt.ratio))));
      if (w > 0) {
        ctx.fillStyle = barCol;
        ctx.fillRect(gx + 1, gy + 1, w, 1);
      }
      if (auxSt.maxCharges && auxSt.maxCharges > 0) {
        const ready = auxSt.charges ?? 0;
        for (let c = 0; c < auxSt.maxCharges; c++) {
          ctx.fillStyle = c < ready ? "#fff2b2" : "#1d2b4c";
          ctx.fillRect(gx + 1 + c * 5, gy - 3, 4, 2);
        }
      }
    }

    for (const pt of particles) {
      ctx.globalAlpha = pt.life / pt.maxLife;
      ctx.fillStyle = pt.color;
      ctx.fillRect(Math.round(pt.x), Math.round(pt.y), pt.size, pt.size);
    }
    ctx.globalAlpha = 1;

    ctx.restore();

    renderHud(lastSnap);

    requestAnimationFrame(frameLoop);
  };

  requestAnimationFrame(frameLoop);
}

boot().catch((err) => {
  console.error("ROLY X POLY standalone boot failed:", err);
});
