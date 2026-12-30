import { PHYSICS, WORLD } from "../constants";
import type { AuxSlot, InputSnapshot } from "../input";
import {
  closestPointOnSegment,
  isChainActiveForLayer,
  isPointInsideSolidTerrain,
  pointOnChain,
  type DestructibleBarrier,
  type GrappleHit,
  type GymWorld,
  type Segment,
  type SurfaceChain,
} from "../world/geometry";
import {
  activeAuxOwnsPhysics,
  cancelAllAux,
  stepActiveAuxPhysics,
  updateAuxMobility,
  type AuxEvent,
} from "./auxMobility";

export type SpeciesMode = "ROLY" | "BASE";
export type RollControlMode = "HOLD" | "TOGGLE";
export type SpeedUpgradeStacks = 0 | 2 | 5;
export type GrappleMode = "SWING" | "ZIP";

export interface GrappleShot {
  state: "EXTENDING" | "RETRACTING";
  x: number;
  y: number;
  dirX: number;
  dirY: number;
  dist: number;
}

export interface ShrapnelPiece {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  damage: number;
  kind: "CRYSTAL" | "CHITIN";
  bouncesLeft: number;
}

export type AnimState =
  | "IDLE"
  | "WALK"
  | "RUN"
  | "MACH"
  | "SKID"
  | "CROUCH"
  | "SPIN_REV"
  | "ROLL"
  | "SLIDE"
  | "WALL_SLIDE"
  | "JUMP_RISE"
  | "JUMP_FALL"
  | "DROP_CURL"
  | "GRAPPLE"
  | "GLIDE_SWOOP"
  | "GLIDE_DIVE"
  | "ANTIGRAV";

export interface SimEvent {
  type:
    | "jump"
    | "wall_jump"
    | "wall_slide"
    | "wall_ricochet"
    | "land"
    | "clean_catch"
    | "skid"
    | "roll"
    | "dive_curl"
    | "shell_bounce"
    | "slide"
    | "spin_rev_charge"
    | "spin_rev_release"
    | "drop_curl_charge"
    | "drop_curl_release"
    | "spring"
    | "launch_ring"
    | "boost_pad"
    | "hoop_boost"
    | "barrier_roll_smash"
    | "barrier_drill_shatter"
    | "barrier_phase"
    | "species_toggle"
    | "roll_mode_toggle"
    | "speed_upgrade_cycle"
    | "respawn"
    | AuxEvent["type"];
  x: number;
  y: number;
  intensity?: number;
  toyId?: string;
}

export interface PlayerState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  groundSpeed: number;
  facing: 1 | -1;
  speciesMode: SpeciesMode;
  rollMode: RollControlMode;
  speedUpgradeStacks: SpeedUpgradeStacks;

  grounded: boolean;
  rolling: boolean;
  rollTuckCooldown: number;
  rollBurstTimer: number;
  diveCurling: boolean;
  sliding: boolean;
  slideCooldown: number;
  crouching: boolean;
  skidding: boolean;
  activeChainId: string | null;
  activeSegIdx: number;
  activeSegS: number;
  normalX: number;
  normalY: number;
  surfaceAngle: number;
  spriteAngle: number;
  loopLayer: 0 | 1;

  // Air / Jump / Wall-Slide / Clean Catch helpers
  coyoteTimer: number;
  jumpBufferTimer: number;
  controlLockTimer: number;
  dropThroughTimer: number;
  downPressBuffer: number;
  cleanCatchTimer: number;
  inJumpCurl: boolean;
  airJumpReleasedOnce: boolean;
  spinRevCharge: number;
  dropCurlCharge: number;
  dropCurlActive: boolean;

  wallSliding: boolean;
  wallNormalX: 1 | -1 | 0;
  wallCoyoteTimer: number;
  wallCoyoteNormalX: 1 | -1 | 0;
  wallJumpLockTimer: number;

  // Gravity & Aux Mobility (all 8 base items!)
  gravDir: 1 | -1;
  activeAux: AuxSlot;
  auxBufferTimer: number;

  // [1] Grapple (2 Tether Charges + Always-Fire Projectile + SWING/ZIP)
  grapplePreview: GrappleHit | null;
  grappleTarget: GrappleHit | null;
  grappleShot: GrappleShot | null;
  grappleActive: boolean;
  grappleMode: GrappleMode;
  grappleLength: number;
  grappleCooldown: number;
  grappleCharges: number;
  grappleRechargeTimer: number;

  // [2] Glider (Wing Stamina + Dive-Charge -> Swoop-Snap + Air-Brake Flare)
  glideActive: boolean;
  glideDir: 1 | -1;
  glideSpeed: number;
  glidePitch: number;
  glideDiveCharge: number;
  glideBraking: boolean;
  glideStamina: number;
  glideOverheatTimer: number;

  // [3] Antigrav (2 Air Flips + Hold Zero-G Velocity Lock w/ Overheat)
  antigravCooldown: number;
  antigravFlashTimer: number;
  antigravHoldTimer: number;
  antigravFuel: number;
  antigravRechargeDelay: number;
  antigravOverheatTimer: number;
  antigravFlips: number;
  antigravFlipRechargeTimer: number;
  zeroGActive: boolean;

  // [4] Phase-Blink (2 Charges + 360° Cursor Blink + Ghost Barriers + Wave-Dash)
  blinkActive: boolean;
  blinkTimer: number;
  blinkGraceTimer: number;
  blinkCooldown: number;
  blinkCharges: number;
  blinkRechargeTimer: number;
  blinkDirX: number;
  blinkDirY: number;
  blinkEntrySpeed: number;
  blinkStartX: number;
  blinkStartY: number;

  // [5] Recoil-Lance / Kinetic Pogo (2 Shells + Surface Super-Pogo Refund)
  pogoCooldown: number;
  pogoCharges: number;
  pogoRechargeTimer: number;
  pogoFlashTimer: number;
  pogoWasSuper: boolean;
  pogoBlastDirX: number;
  pogoBlastDirY: number;

  // [6] Sub-Drill / Burrow (Fuel + Breach Lockout + Overheat)
  drillActive: boolean;
  drillSpinning: boolean;
  drillFuel: number;
  drillRechargeDelay: number;
  drillBreachCooldown: number;
  drillOverheatTimer: number;
  drillDirX: number;
  drillDirY: number;
  drillTicksInGround: number;

  // [7] Ion Thruster (Fuel + Liftoff Grace + Recharge Delay + Overheat)
  thrusterActive: boolean;
  thrusterFuel: number;
  thrusterRechargeDelay: number;
  thrusterOverheatTimer: number;
  thrusterTakeoffGrace: number;
  thrusterDirX: number;
  thrusterDirY: number;

  // [8] Gyro-Shell (BASE species only + Tuck-Burst Cooldown)
  gyroRollActive: boolean;
  gyroCooldown: number;

  // Map toy cooldowns, Destructible Barrier respawn timers, and live Shrapnel projectiles
  toyCooldowns: Record<string, number>;
  brokenBarriers: Record<string, number>;
  shrapnel: ShrapnelPiece[];

  // Visual / Telemetry
  animState: AnimState;
  ticks: number;
  lastEvents: SimEvent[];
}

export function getEffectiveTopRunSpeed(p: PlayerState): number {
  return PHYSICS.topRunSpeed * (1 + p.speedUpgradeStacks * 0.14);
}

export function getEffectiveRunAccel(p: PlayerState): number {
  return PHYSICS.runAccel * (1 + p.speedUpgradeStacks * 0.18);
}

export function getEffectiveRollDriveCap(p: PlayerState): number {
  return PHYSICS.rollDriveCap * (1 + p.speedUpgradeStacks * 0.14);
}

export function createPlayer(spawnX: number = WORLD.spawnX, spawnY: number = WORLD.spawnY): PlayerState {
  return {
    x: spawnX,
    y: spawnY - PHYSICS.standRadius,
    vx: 0,
    vy: 0,
    groundSpeed: 0,
    facing: 1,
    speciesMode: "ROLY",
    rollMode: "HOLD",
    speedUpgradeStacks: 0,

    grounded: false,
    rolling: false,
    rollTuckCooldown: 0,
    rollBurstTimer: 0,
    diveCurling: false,
    sliding: false,
    slideCooldown: 0,
    crouching: false,
    skidding: false,
    activeChainId: null,
    activeSegIdx: 0,
    activeSegS: 0,
    normalX: 0,
    normalY: -1,
    surfaceAngle: 0,
    spriteAngle: 0,
    loopLayer: 0,

    coyoteTimer: 0,
    jumpBufferTimer: 0,
    controlLockTimer: 0,
    dropThroughTimer: 0,
    downPressBuffer: 0,
    cleanCatchTimer: 0,
    inJumpCurl: false,
    airJumpReleasedOnce: false,
    spinRevCharge: 0,
    dropCurlCharge: 0,
    dropCurlActive: false,

    wallSliding: false,
    wallNormalX: 0,
    wallCoyoteTimer: 0,
    wallCoyoteNormalX: 0,
    wallJumpLockTimer: 0,

    gravDir: 1,
    activeAux: 1,
    auxBufferTimer: 0,

    grapplePreview: null,
    grappleTarget: null,
    grappleShot: null,
    grappleActive: false,
    grappleMode: "SWING",
    grappleLength: 0,
    grappleCooldown: 0,
    grappleCharges: PHYSICS.grappleMaxCharges,
    grappleRechargeTimer: 0,

    glideActive: false,
    glideDir: 1,
    glideSpeed: 0,
    glidePitch: 0,
    glideDiveCharge: 0,
    glideBraking: false,
    glideStamina: PHYSICS.glideMaxStamina,
    glideOverheatTimer: 0,

    antigravCooldown: 0,
    antigravFlashTimer: 0,
    antigravHoldTimer: 0,
    antigravFuel: PHYSICS.antigravZeroGMaxFuel,
    antigravRechargeDelay: 0,
    antigravOverheatTimer: 0,
    antigravFlips: PHYSICS.antigravMaxFlips,
    antigravFlipRechargeTimer: 0,
    zeroGActive: false,

    blinkActive: false,
    blinkTimer: 0,
    blinkGraceTimer: 0,
    blinkCooldown: 0,
    blinkCharges: PHYSICS.blinkMaxCharges,
    blinkRechargeTimer: 0,
    blinkDirX: 1,
    blinkDirY: 0,
    blinkEntrySpeed: 0,
    blinkStartX: spawnX,
    blinkStartY: spawnY,

    pogoCooldown: 0,
    pogoCharges: PHYSICS.pogoMaxCharges,
    pogoRechargeTimer: 0,
    pogoFlashTimer: 0,
    pogoWasSuper: false,
    pogoBlastDirX: 0,
    pogoBlastDirY: 1,

    drillActive: false,
    drillSpinning: false,
    drillFuel: PHYSICS.drillMaxFuel,
    drillRechargeDelay: 0,
    drillBreachCooldown: 0,
    drillOverheatTimer: 0,
    drillDirX: 1,
    drillDirY: 0,
    drillTicksInGround: 0,

    thrusterActive: false,
    thrusterFuel: PHYSICS.thrusterMaxFuel,
    thrusterRechargeDelay: 0,
    thrusterOverheatTimer: 0,
    thrusterTakeoffGrace: 0,
    thrusterDirX: 1,
    thrusterDirY: 0,

    gyroRollActive: false,
    gyroCooldown: 0,

    toyCooldowns: {},
    brokenBarriers: {},
    shrapnel: [],

    animState: "IDLE",
    ticks: 0,
    lastEvents: [],
  };
}

export function snapPlayerToGround(p: PlayerState, world: GymWorld): void {
  const startChain = world.chainMap.get("runway_slopes_qp");
  if (!startChain) return;
  const hit = closestPointOnSegment(p.x, p.y, startChain.segments[0]);
  p.grounded = true;
  p.activeChainId = startChain.id;
  p.activeSegIdx = 0;
  p.activeSegS = hit.s;
  p.x = hit.x + startChain.segments[0].nx * PHYSICS.standRadius;
  p.y = hit.y + startChain.segments[0].ny * PHYSICS.standRadius;
  p.normalX = startChain.segments[0].nx;
  p.normalY = startChain.segments[0].ny;
  p.surfaceAngle = startChain.segments[0].angle;
  p.spriteAngle = 0;
  p.vx = 0;
  p.vy = 0;
  p.groundSpeed = 0;
}

export function respawnPlayer(p: PlayerState, world: GymWorld): void {
  const keepAux = p.activeAux;
  const keepSpecies = p.speciesMode;
  const keepRollMode = p.rollMode;
  const keepSpeedStacks = p.speedUpgradeStacks;
  const fresh = createPlayer(WORLD.spawnX, WORLD.spawnY);
  Object.assign(p, fresh);
  p.activeAux = keepAux;
  p.speciesMode = keepSpecies;
  p.rollMode = keepRollMode;
  p.speedUpgradeStacks = keepSpeedStacks;
  snapPlayerToGround(p, world);
  p.lastEvents = [{ type: "respawn", x: p.x, y: p.y }];
}

function isSurfaceCompatible(chain: SurfaceChain, seg: Segment, p: PlayerState): boolean {
  if (!isChainActiveForLayer(chain, p.loopLayer)) return false;
  if (chain.kind === "ONE_WAY") return p.gravDir === 1 && seg.ny < -0.5 && p.dropThroughTimer === 0;
  if (chain.kind === "CEILING") return p.gravDir === -1 && seg.ny > 0.5;
  if (chain.kind === "WALL") return false;
  return true;
}

function checkLoopSensors(p: PlayerState, world: GymWorld): void {
  for (const sensor of world.loopSensors) {
    if (sensor.requireLayer !== undefined && p.loopLayer !== sensor.requireLayer) continue;
    const dist = Math.hypot(p.x - sensor.x, p.y - sensor.y);
    if (dist > sensor.radius) continue;

    if (sensor.setLayer === 1 && p.loopLayer === 0) {
      p.loopLayer = 1;
      if (p.grounded && p.activeChainId === "loop_approach_a") {
        const targetChain = world.chainMap.get("loop_b_exit");
        if (targetChain) {
          let bestIdx = 0;
          let bestS = 0;
          let bestD = Infinity;
          for (const seg of targetChain.segments) {
            const c = closestPointOnSegment(p.x, p.y, seg);
            if (c.dist < bestD) {
              bestD = c.dist;
              bestIdx = seg.index;
              bestS = c.s;
            }
          }
          const seg = targetChain.segments[bestIdx];
          p.activeChainId = targetChain.id;
          p.activeSegIdx = bestIdx;
          p.activeSegS = bestS;
          p.normalX = seg.nx;
          p.normalY = seg.ny;
          p.surfaceAngle = seg.angle;
          p.x = seg.ax + seg.tx * bestS + seg.nx * PHYSICS.standRadius;
          p.y = seg.ay + seg.ty * bestS + seg.ny * PHYSICS.standRadius;
        }
      }
    } else if (sensor.setLayer === 0 && p.loopLayer === 1) {
      p.loopLayer = 0;
      if (p.grounded && p.activeChainId === "loop_b_exit") {
        const target = world.chainMap.get("loop_floor_safety_r0");
        if (target && p.x > 2310) {
          const c = closestPointOnSegment(p.x, p.y, target.segments[0]);
          p.activeChainId = target.id;
          p.activeSegIdx = 0;
          p.activeSegS = c.s;
        }
      }
    }
  }
}

function checkMapToys(p: PlayerState, input: InputSnapshot, world: GymWorld, events: SimEvent[]): void {
  // 1. Kinetic Springs (vertical & diagonal bounce pads — preserve higher speeds!)
  for (const sp of world.springs) {
    if ((p.toyCooldowns[sp.id] ?? 0) > 0) continue;
    if (Math.hypot(p.x - sp.x, p.y - sp.y) <= sp.radius + PHYSICS.standRadius * 0.75) {
      p.toyCooldowns[sp.id] = 14;
      const curSpd = Math.hypot(p.vx, p.vy);
      const launchSpd = Math.min(PHYSICS.maxRollSpeed, Math.max(sp.power, curSpd * 0.9 + 2.5));
      if (Math.abs(sp.dirX) < 0.1) {
        // Vertical spring preserves horizontal velocity!
        p.vy = sp.dirY * launchSpd;
      } else {
        p.vx = sp.dirX * launchSpd;
        p.vy = sp.dirY * launchSpd;
        p.facing = sp.dirX >= 0 ? 1 : -1;
      }
      p.grounded = false;
      p.activeChainId = null;
      p.grappleActive = false;
      p.grappleTarget = null;
      p.glideActive = false;
      p.crouching = false;
      p.sliding = false;
      p.diveCurling = false;
      p.wallSliding = false;
      p.airJumpReleasedOnce = true;
      p.dropCurlCharge = 0;
      p.dropCurlActive = false;
      events.push({ type: "spring", x: sp.x, y: sp.y, toyId: sp.id });
    }
  }

  // 2. Mouse-Aimed Directional Launch Rings (always fires toward mouse cursor, or ring axis if no mouse!)
  for (const ring of world.launchRings) {
    if ((p.toyCooldowns[ring.id] ?? 0) > 0) continue;
    if (Math.hypot(p.x - ring.x, p.y - ring.y) <= ring.radius + PHYSICS.standRadius * 0.8) {
      p.toyCooldowns[ring.id] = 18;
      let dx = ring.defaultDirX;
      let dy = ring.defaultDirY;
      if (input.hasMouse) {
        const mdx = input.mouseWorldX - ring.x;
        const mdy = input.mouseWorldY - ring.y;
        const mlen = Math.hypot(mdx, mdy);
        if (mlen > 8) {
          dx = mdx / mlen;
          dy = mdy / mlen;
        }
      }
      const curSpd = Math.hypot(p.vx, p.vy);
      const launchSpd = Math.min(PHYSICS.maxRollSpeed, Math.max(ring.speed, curSpd + 2.0));
      p.x = ring.x + dx * 6;
      p.y = ring.y + dy * 6;
      p.vx = dx * launchSpd;
      p.vy = dy * launchSpd;
      p.groundSpeed = launchSpd;
      if (Math.abs(dx) > 0.1) p.facing = dx >= 0 ? 1 : -1;
      p.grounded = false;
      p.activeChainId = null;
      cancelAllAux(p, [], world);
      p.crouching = false;
      p.sliding = false;
      p.diveCurling = false;
      p.wallSliding = false;
      p.airJumpReleasedOnce = true;
      p.dropCurlCharge = 0;
      p.dropCurlActive = false;
      events.push({ type: "launch_ring", x: ring.x, y: ring.y, toyId: ring.id });
    }
  }

  // 3. Floor & Ceiling Boost Pads (blasts into Tier 3 Hyper-Speed!)
  for (const pad of world.boostPads) {
    if ((p.toyCooldowns[pad.id] ?? 0) > 0) continue;
    if (!p.grounded) continue;
    if (Boolean(pad.onCeiling) !== (p.gravDir === -1)) continue;
    const withinX = Math.abs(p.x - pad.x) <= pad.width * 0.5 + 8;
    const withinY = Math.abs(p.y - (pad.y - (pad.onCeiling ? -PHYSICS.standRadius : PHYSICS.standRadius))) <= 18;
    if (withinX && withinY) {
      p.toyCooldowns[pad.id] = 20;
      const tangentDir = p.gravDir === 1 ? pad.dirX : -pad.dirX;
      const curMag = Math.sign(p.groundSpeed) === tangentDir ? Math.abs(p.groundSpeed) : 0;
      const targetSpd = Math.min(PHYSICS.maxRollSpeed, Math.max(pad.minSpeed, curMag + 2.5));
      p.groundSpeed = targetSpd * tangentDir;
      p.facing = pad.dirX;
      events.push({ type: "boost_pad", x: pad.x, y: pad.y, toyId: pad.id });
    }
  }

  // 4. Interactive Slipstream Hoops (Section 08 Glide Valley — flying through boosts speed +2.2 px/f!)
  for (const hoop of world.guideRings) {
    if ((p.toyCooldowns[hoop.id] ?? 0) > 0) continue;
    if (Math.hypot(p.x - hoop.x, p.y - hoop.y) <= hoop.radius + 10) {
      p.toyCooldowns[hoop.id] = 24;
      if (p.glideActive) {
        p.glideSpeed = Math.min(PHYSICS.maxRollSpeed, p.glideSpeed + hoop.boost);
      } else {
        const spd = Math.hypot(p.vx, p.vy);
        if (spd > 0.5) {
          const next = Math.min(PHYSICS.maxRollSpeed, spd + hoop.boost);
          p.vx = (p.vx / spd) * next;
          p.vy = (p.vy / spd) * next;
        } else {
          p.vx += p.facing * hoop.boost;
        }
      }
      events.push({ type: "hoop_boost", x: hoop.x, y: hoop.y, toyId: hoop.id });
    }
  }
}

function spawnDrillShrapnel(
  p: PlayerState,
  b: DestructibleBarrier,
  dirX: number,
  dirY: number
): void {
  const cx = b.x + b.w * 0.5;
  const cy = b.y + b.h * 0.5;
  const baseAng = Math.atan2(dirY, dirX);
  const spreadOffsets = [-0.36, -0.22, -0.08, 0.08, 0.22, 0.36];
  for (let i = 0; i < spreadOffsets.length; i++) {
    const ang = baseAng + spreadOffsets[i];
    const spd = PHYSICS.shrapnelSpeed * (0.88 + (i % 3) * 0.12);
    p.shrapnel.push({
      x: cx + Math.cos(ang) * 8,
      y: cy + Math.sin(ang) * 8,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd,
      life: PHYSICS.shrapnelLifeFrames,
      maxLife: PHYSICS.shrapnelLifeFrames,
      damage: 25,
      kind: b.kind,
      bouncesLeft: 1,
    });
  }
}

/**
 * Resolves player collision with Destructible Environmental Barriers:
 *  - Phase-Blink (blinkActive / blinkGraceTimer): ghosts cleanly through with 0% speed loss & barrier INTACT!
 *  - Sub-Drill (drillActive / drillSpinning): destroys barrier keeping 100% momentum + fires lethal forward Shrapnel!
 *  - High-Speed Roll (ROLY or Gyro-Shell >= barrierRollBreakSpeed, or Dive-Curl): destroys barrier with slight slowdown (0.80x)!
 *  - Slow movement / normal run / jump: solid wall/slab (supports Wall-Slide & Wall-Jump on vertical barriers!).
 */
function resolveDestructibleBarriers(
  p: PlayerState,
  world: GymWorld,
  allowSlideDetect: boolean,
  events: SimEvent[]
): 1 | -1 | 0 {
  const rx = PHYSICS.widthRadius;
  const ry = PHYSICS.standRadius;
  const isPhasing = p.blinkActive || p.blinkGraceTimer > 0;
  const isDrilling = p.drillActive || p.drillSpinning;
  const totalSpeed = Math.max(Math.abs(p.groundSpeed), Math.hypot(p.vx, p.vy));
  const isFastRoll = (p.rolling || p.gyroRollActive || p.diveCurling) && totalSpeed >= PHYSICS.barrierRollBreakSpeed;

  let touchedWallNormal: 1 | -1 | 0 = 0;

  for (const b of world.barriers) {
    if ((p.brokenBarriers[b.id] ?? 0) > 0) continue;

    // AABB overlap test against player box [p.x - rx, p.x + rx] x [p.y - ry, p.y + ry]
    const overlapX = Math.min(p.x + rx, b.x + b.w) - Math.max(p.x - rx, b.x);
    const overlapY = Math.min(p.y + ry, b.y + b.h) - Math.max(p.y - ry, b.y);
    const nearX = Math.min(p.x + rx + 3, b.x + b.w) - Math.max(p.x - rx - 3, b.x);

    if (overlapX <= 0 || overlapY <= 0) {
      if (allowSlideDetect && !isPhasing && nearX > 0 && overlapY > 4 && b.orientation === "VERTICAL") {
        touchedWallNormal = p.x >= b.x + b.w * 0.5 ? 1 : -1;
      }
      continue;
    }

    // 1. PHASE-BLINK: ghost cleanly through intact barrier with ZERO speed loss!
    if (isPhasing) {
      if ((p.toyCooldowns[`phase_${b.id}`] ?? 0) === 0) {
        p.toyCooldowns[`phase_${b.id}`] = 14;
        events.push({ type: "barrier_phase", x: b.x + b.w * 0.5, y: b.y + b.h * 0.5, toyId: b.id });
      }
      continue;
    }

    // 2. SUB-DRILL: obliterate barrier keeping 100% momentum + spray Shrapnel!
    if (isDrilling) {
      p.brokenBarriers[b.id] = PHYSICS.barrierRespawnFrames;
      const spd = Math.hypot(p.vx, p.vy);
      const dx = spd > 0.5 ? p.vx / spd : p.drillDirX || p.facing;
      const dy = spd > 0.5 ? p.vy / spd : p.drillDirY || 0;
      spawnDrillShrapnel(p, b, dx, dy);
      events.push({ type: "barrier_drill_shatter", x: b.x + b.w * 0.5, y: b.y + b.h * 0.5, toyId: b.id, intensity: 1.0 });
      continue;
    }

    // 3. HIGH-SPEED ROLL: smash barrier into fragments, retaining ~80% speed (slight tactile slowdown)!
    if (isFastRoll) {
      p.brokenBarriers[b.id] = PHYSICS.barrierRespawnFrames;
      p.vx *= PHYSICS.barrierRollSpeedRetain;
      p.vy *= PHYSICS.barrierRollSpeedRetain;
      p.groundSpeed *= PHYSICS.barrierRollSpeedRetain;
      events.push({ type: "barrier_roll_smash", x: b.x + b.w * 0.5, y: b.y + b.h * 0.5, toyId: b.id, intensity: 0.9 });
      continue;
    }

    // 4. SOLID BLOCKER: push player cleanly out along minimum penetration axis
    if (overlapX < overlapY) {
      const pushDir: 1 | -1 = p.x >= b.x + b.w * 0.5 ? 1 : -1;
      p.x = pushDir === 1 ? b.x + b.w + rx : b.x - rx;
      if (p.vx * pushDir < 0) p.vx = 0;
      if (p.grounded && p.groundSpeed * (p.gravDir === 1 ? pushDir : -pushDir) < 0) {
        p.groundSpeed = 0;
      }
      if (allowSlideDetect && b.orientation === "VERTICAL") {
        touchedWallNormal = pushDir;
      }
    } else {
      const pushY: 1 | -1 = p.y >= b.y + b.h * 0.5 ? 1 : -1;
      p.y = pushY === 1 ? b.y + b.h + ry : b.y - ry;
      if (p.vy * pushY < 0) p.vy = 0;
      if (b.orientation === "HORIZONTAL" && pushY === -p.gravDir) {
        // Solid footing on top of intact breakable floor slab -> can jump cleanly off it!
        p.coyoteTimer = PHYSICS.coyoteFrames;
        p.airJumpReleasedOnce = false;
      }
    }
  }

  return touchedWallNormal;
}

function stepShrapnel(p: PlayerState, world: GymWorld): void {
  for (let i = p.shrapnel.length - 1; i >= 0; i--) {
    const s = p.shrapnel[i];
    s.x += s.vx;
    s.y += s.vy;
    s.vy += 0.14;
    s.life--;
    if (s.life <= 0) {
      p.shrapnel.splice(i, 1);
      continue;
    }
    if (isPointInsideSolidTerrain(s.x, s.y, world)) {
      if (s.bouncesLeft > 0) {
        s.bouncesLeft--;
        s.y -= s.vy;
        s.vy = -Math.abs(s.vy) * 0.65 - 1.5;
        s.vx *= 0.82;
      } else {
        p.shrapnel.splice(i, 1);
      }
    }
  }
}

function trySeamlessChainTransfer(
  p: PlayerState,
  world: GymWorld,
  currentChain: SurfaceChain,
  fromEnd: boolean
): boolean {
  const endPt = fromEnd
    ? currentChain.points[currentChain.points.length - 1]
    : currentChain.points[0];
  const currentSeg = fromEnd
    ? currentChain.segments[currentChain.segments.length - 1]
    : currentChain.segments[0];

  let bestChain: SurfaceChain | null = null;
  let bestIdx = 0;
  let bestS = 0;
  let bestDist = 14;

  for (const ch of world.chains) {
    if (ch.id === currentChain.id) continue;
    if (!isChainActiveForLayer(ch, p.loopLayer)) continue;
    if (ch.kind === "WALL") continue;
    if (ch.kind === "ONE_WAY" && (p.gravDir !== 1 || p.dropThroughTimer > 0)) continue;
    if (ch.kind === "CEILING" && p.gravDir !== -1) continue;

    if (
      endPt.x < ch.bounds.minX - 18 ||
      endPt.x > ch.bounds.maxX + 18 ||
      endPt.y < ch.bounds.minY - 18 ||
      endPt.y > ch.bounds.maxY + 18
    ) {
      continue;
    }

    for (const seg of ch.segments) {
      const dotT = seg.tx * currentSeg.tx + seg.ty * currentSeg.ty;
      if (dotT < 0.82) continue;
      const c = closestPointOnSegment(endPt.x, endPt.y, seg);
      if (c.dist < bestDist) {
        bestDist = c.dist;
        bestChain = ch;
        bestIdx = seg.index;
        bestS = c.s;
      }
    }
  }

  if (!bestChain) return false;
  const seg = bestChain.segments[bestIdx];
  p.activeChainId = bestChain.id;
  p.activeSegIdx = bestIdx;
  p.activeSegS = bestS;
  p.normalX = seg.nx;
  p.normalY = seg.ny;
  p.surfaceAngle = seg.angle;
  return true;
}

function resolveWallsAndDetectSlide(
  p: PlayerState,
  world: GymWorld,
  allowSlideDetect: boolean,
  events?: SimEvent[]
): 1 | -1 | 0 {
  const r = PHYSICS.widthRadius;
  const probeR = r + 3;
  let touchedWallNormal: 1 | -1 | 0 = 0;

  for (const ch of world.chains) {
    const isWallChain = ch.kind === "WALL";
    if (!isWallChain && ch.kind !== "SOLID") continue;
    if (!isChainActiveForLayer(ch, p.loopLayer)) continue;

    for (const seg of ch.segments) {
      if (!isWallChain && Math.abs(seg.nx) <= 0.78) continue;

      const c = closestPointOnSegment(p.x, p.y, seg);
      const verticalClear = p.y >= seg.minY - 4 && p.y <= seg.maxY + 4;
      if (!verticalClear) continue;

      const pushDir: 1 | -1 = isWallChain ? (p.x >= c.x ? 1 : -1) : seg.nx >= 0 ? 1 : -1;

      if (c.dist < r) {
        const incomingVx = p.vx;
        p.x = c.x + pushDir * r;

        // High-Speed ROLY Ball Wall-Ricochet!
        if (
          !p.grounded &&
          p.speciesMode === "ROLY" &&
          p.rolling &&
          incomingVx * pushDir < -PHYSICS.rollWallRicochetMin
        ) {
          p.vx = pushDir * Math.max(5.8, Math.abs(incomingVx) * 0.78);
          p.vy = p.gravDir === 1 ? Math.min(p.vy, -4.4) : Math.max(p.vy, 4.4);
          p.facing = pushDir;
          p.wallCoyoteTimer = PHYSICS.wallCoyoteFrames;
          p.wallCoyoteNormalX = pushDir;
          events?.push({ type: "wall_ricochet", x: c.x, y: p.y });
          return 0;
        }

        if (p.vx * pushDir < 0) p.vx = 0;
        if (p.grounded && p.activeChainId && p.normalY * p.gravDir < -0.5) {
          p.groundSpeed = 0;
        }
        if (allowSlideDetect) touchedWallNormal = pushDir;
      } else if (allowSlideDetect && c.dist < probeR) {
        touchedWallNormal = pushDir;
      }
    }
  }
  return touchedWallNormal;
}

function executeJump(p: PlayerState, events: SimEvent[]): void {
  const wasRolling = p.rolling;
  const wasSliding = p.sliding;
  const nx = p.grounded ? p.normalX : 0;
  const ny = p.grounded ? p.normalY : -p.gravDir;

  if (p.grounded) {
    const chainSegTx = -ny;
    const chainSegTy = nx;
    const boost = wasSliding ? PHYSICS.slideJumpBoost : 1.0;
    p.vx = p.groundSpeed * chainSegTx * boost + nx * PHYSICS.jumpForce;
    p.vy = p.groundSpeed * chainSegTy * boost + ny * PHYSICS.jumpForce;
  } else {
    p.vy = ny * PHYSICS.jumpForce;
  }

  p.grounded = false;
  p.activeChainId = null;
  p.crouching = false;
  p.skidding = false;
  p.sliding = false;
  p.diveCurling = false;
  p.wallSliding = false;
  // Normal standing/running jumps stay UPRIGHT; jumping out of Roll stays curled!
  p.rolling = wasRolling && p.speciesMode === "ROLY";
  p.inJumpCurl = p.rolling;
  p.airJumpReleasedOnce = false;
  p.coyoteTimer = 0;
  p.jumpBufferTimer = 0;
  p.dropCurlCharge = 0;
  p.dropCurlActive = false;
  events.push({ type: "jump", x: p.x, y: p.y });
}

function executeWallJump(p: PlayerState, wallNx: 1 | -1, events: SimEvent[]): void {
  // Never slow an existing faster upward launch (e.g. Quarter-Pipe / Spring grazing a wall)!
  p.vx = wallNx * Math.max(PHYSICS.wallJumpVx, Math.abs(p.vx) * 0.85);
  if (p.gravDir === 1) {
    p.vy = Math.min(-PHYSICS.wallJumpVy, p.vy - 1.5);
  } else {
    p.vy = Math.max(PHYSICS.wallJumpVy, p.vy + 1.5);
  }
  p.facing = wallNx;
  p.grounded = false;
  p.activeChainId = null;
  p.rolling = false;
  p.sliding = false;
  p.diveCurling = false;
  p.inJumpCurl = false;
  p.airJumpReleasedOnce = false;
  p.dropCurlCharge = 0;
  p.dropCurlActive = false;
  p.wallSliding = false;
  p.wallCoyoteTimer = 0;
  p.wallJumpLockTimer = PHYSICS.wallJumpLockFrames;
  p.jumpBufferTimer = 0;
  events.push({ type: "wall_jump", x: p.x, y: p.y });
}

function stepGrounded(p: PlayerState, input: InputSnapshot, world: GymWorld, events: SimEvent[]): void {
  const chain = p.activeChainId ? world.chainMap.get(p.activeChainId) : undefined;
  if (!chain) {
    p.grounded = false;
    return;
  }

  // Double-tap S on a thin ONE_WAY catwalk drops cleanly through without ever fighting Spin-Rev!
  if (input.dropThroughPressed && chain.kind === "ONE_WAY" && p.gravDir === 1) {
    p.dropThroughTimer = PHYSICS.dropThroughFrames;
    p.grounded = false;
    p.activeChainId = null;
    p.crouching = false;
    p.rolling = false;
    p.sliding = false;
    p.y += 4;
    p.vy = Math.max(p.vy, 1.8);
    return;
  }

  let seg = chain.segments[p.activeSegIdx];
  const worldDir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  const tangentInput = p.gravDir === 1 ? worldDir : -worldDir;
  if (worldDir !== 0 && p.controlLockTimer === 0 && !p.crouching) {
    p.facing = worldDir > 0 ? 1 : -1;
  }

  const isRoly = p.speciesMode === "ROLY";
  const effTopRun = getEffectiveTopRunSpeed(p);
  const effAccel = getEffectiveRunAccel(p);
  const effRollDriveCap = getEffectiveRollDriveCap(p);

  // --- Stationary Crouch (and Spin-Rev for ROLY only) ---
  const canCrouch =
    input.down &&
    !p.rolling &&
    !p.sliding &&
    Math.abs(p.groundSpeed) < PHYSICS.spinRevMaxGroundSpeed &&
    seg.ny * p.gravDir < -0.7;

  if (canCrouch || (p.crouching && input.down)) {
    p.crouching = true;
    p.skidding = false;
    p.groundSpeed = 0;
    if (isRoly) {
      if (p.spinRevCharge > 0) {
        p.spinRevCharge = Math.max(
          0,
          p.spinRevCharge - Math.floor(p.spinRevCharge / 0.125) / 256
        );
      }
      if (input.jumpPressed) {
        p.spinRevCharge = Math.min(PHYSICS.spinRevMax, p.spinRevCharge + PHYSICS.spinRevChargeAdd);
        p.jumpBufferTimer = 0;
        events.push({ type: "spin_rev_charge", x: p.x, y: p.y, intensity: p.spinRevCharge / PHYSICS.spinRevMax });
      }
      p.animState = p.spinRevCharge > 0 ? "SPIN_REV" : "CROUCH";
    } else {
      if (p.jumpBufferTimer > 0) {
        p.crouching = false;
        executeJump(p, events);
        return;
      }
      p.animState = "CROUCH";
    }
    p.vx = 0;
    p.vy = 0;
    return;
  }

  // Release crouch -> ROLY Spin-Rev LAUNCH!
  if (p.crouching && !input.down) {
    p.crouching = false;
    if (isRoly && p.spinRevCharge > 0) {
      const launchSpeed = PHYSICS.spinRevBase + Math.floor(p.spinRevCharge) * PHYSICS.spinRevStep;
      const launchSign = p.gravDir === 1 ? p.facing : -p.facing;
      p.groundSpeed = launchSpeed * launchSign;
      p.rolling = true;
      p.rollBurstTimer = 28;
      p.spinRevCharge = 0;
      p.jumpBufferTimer = 0;
      events.push({ type: "spin_rev_release", x: p.x, y: p.y, intensity: launchSpeed / 12 });
    }
  }

  // --- Species S-Key Action: ROLY = Punchy Roll (HOLD or TOGGLE via C) | BASE = Universal Slide ---
  if (isRoly) {
    p.sliding = false;
    const triggerRollEnter = () => {
      p.rolling = true;
      // Tuck-Burst kinetic kick on Roll entry so flat-ground rolling feels punchy immediately!
      if (p.rollTuckCooldown === 0) {
        const sgn = Math.sign(p.groundSpeed) || (p.gravDir === 1 ? p.facing : -p.facing);
        if (Math.abs(p.groundSpeed) < effRollDriveCap + 1.0) {
          p.groundSpeed = sgn * Math.min(effRollDriveCap + 1.0, Math.abs(p.groundSpeed) + PHYSICS.rollTuckBoost);
        }
        p.rollTuckCooldown = PHYSICS.rollTuckCooldown;
      }
      events.push({ type: "roll", x: p.x, y: p.y });
    };

    if (p.rollMode === "HOLD") {
      if (input.down && !p.rolling && Math.abs(p.groundSpeed) >= PHYSICS.rollEnterMinSpeed) {
        triggerRollEnter();
      } else if (
        p.rolling &&
        (Math.abs(p.groundSpeed) < PHYSICS.rollExitMinSpeed || (!input.down && p.rollBurstTimer === 0))
      ) {
        // Releasing S pops cleanly into upright high-speed sprint preserving 100% of groundSpeed!
        p.rolling = false;
      }
    } else {
      // TOGGLE mode: tap S while moving to toggle Roll ON/OFF cleanly
      if (input.downPressed) {
        if (p.rolling) {
          p.rolling = false;
        } else if (Math.abs(p.groundSpeed) >= PHYSICS.rollEnterMinSpeed) {
          triggerRollEnter();
        }
      }
      if (p.rolling && Math.abs(p.groundSpeed) < PHYSICS.rollExitMinSpeed) {
        p.rolling = false;
      }
    }
  } else {
    p.rolling = false;
    if (input.down && !p.sliding && Math.abs(p.groundSpeed) >= PHYSICS.slideEnterMinSpeed) {
      p.sliding = true;
      if (p.slideCooldown === 0) {
        const sgn = Math.sign(p.groundSpeed) || (p.gravDir === 1 ? p.facing : -p.facing);
        if (Math.abs(p.groundSpeed) < PHYSICS.slideFlatMax) {
          p.groundSpeed = sgn * Math.min(PHYSICS.slideFlatMax, Math.abs(p.groundSpeed) + PHYSICS.slideEnterBoost);
        }
        p.slideCooldown = PHYSICS.slideCooldownFrames;
      }
      events.push({ type: "slide", x: p.x, y: p.y });
    } else if (p.sliding && (!input.down || Math.abs(p.groundSpeed) < PHYSICS.slideExitMinSpeed)) {
      p.sliding = false;
    }
  }

  // Slope gravity factor along tangent
  const isBallRolling = p.rolling || p.gyroRollActive;
  const sinSlope = seg.ty * p.gravDir;
  if (Math.abs(sinSlope) > 0.01) {
    let slopeFactor: number = PHYSICS.slopeRun;
    if (isBallRolling) {
      const goingUphill = p.groundSpeed * sinSlope < 0;
      slopeFactor = goingUphill ? PHYSICS.slopeRollUp : PHYSICS.slopeRollDown;
    } else if (p.sliding) {
      const goingUphill = p.groundSpeed * sinSlope < 0;
      slopeFactor = goingUphill ? PHYSICS.slideSlopeUp : PHYSICS.slideSlopeDown;
    }
    p.groundSpeed += slopeFactor * sinSlope;
  }

  // Acceleration / Active Carapace Drive (ROLY only!) / Skid / Friction
  p.skidding = false;
  if (isBallRolling) {
    if (p.controlLockTimer === 0 && tangentInput !== 0) {
      if (Math.sign(tangentInput) === -Math.sign(p.groundSpeed) && Math.abs(p.groundSpeed) > 0.1) {
        p.groundSpeed += tangentInput * PHYSICS.rollDecel;
      } else if (p.rolling && Math.abs(p.groundSpeed) < effRollDriveCap) {
        // ROLY Species Exclusive: Active Carapace Drive (Roll-Pumping beats base run speed on flats!)
        p.groundSpeed += tangentInput * PHYSICS.rollDriveAccel;
        if (Math.abs(p.groundSpeed) > effRollDriveCap) {
          p.groundSpeed = Math.sign(p.groundSpeed) * effRollDriveCap;
        }
      }
    }
    const f = PHYSICS.rollFriction;
    if (Math.abs(p.groundSpeed) <= f) p.groundSpeed = 0;
    else p.groundSpeed -= Math.sign(p.groundSpeed) * f;
  } else if (p.sliding) {
    if (p.controlLockTimer === 0 && tangentInput !== 0) {
      if (Math.sign(tangentInput) === -Math.sign(p.groundSpeed) && Math.abs(p.groundSpeed) > 0.1) {
        p.groundSpeed += tangentInput * PHYSICS.rollDecel;
      }
    }
    const f = PHYSICS.slideFriction;
    if (Math.abs(p.groundSpeed) <= f) p.groundSpeed = 0;
    else p.groundSpeed -= Math.sign(p.groundSpeed) * f;
    if (p.ticks % 5 === 0) events.push({ type: "slide", x: p.x, y: p.y });
  } else {
    if (p.controlLockTimer === 0 && tangentInput !== 0) {
      if (p.groundSpeed * tangentInput < 0 && Math.abs(p.groundSpeed) >= 0.4) {
        p.groundSpeed += tangentInput * PHYSICS.skidDecel;
        if (Math.abs(p.groundSpeed) >= 2.2) {
          p.skidding = true;
          if (p.ticks % 6 === 0) events.push({ type: "skid", x: p.x, y: p.y });
        }
      } else if (Math.abs(p.groundSpeed) < effTopRun) {
        const pushingUphill = tangentInput * sinSlope < -0.05 && Math.abs(p.groundSpeed) < 4.5;
        const accel = pushingUphill
          ? effAccel + PHYSICS.runUphillAssist * Math.abs(sinSlope)
          : effAccel;
        p.groundSpeed += tangentInput * accel;
        if (Math.abs(p.groundSpeed) > effTopRun) {
          p.groundSpeed = Math.sign(p.groundSpeed) * effTopRun;
        }
      } else if (Math.abs(p.groundSpeed) > effTopRun) {
        // Soft speed cap: preserve earned Overdrive / Hyper-Speed with ultra-gentle aerodynamic bleed!
        p.groundSpeed -= Math.sign(p.groundSpeed) * 0.012;
      }
    } else {
      const f = PHYSICS.runFriction;
      if (Math.abs(p.groundSpeed) <= f) p.groundSpeed = 0;
      else p.groundSpeed -= Math.sign(p.groundSpeed) * f;
    }
  }

  p.groundSpeed = Math.max(-PHYSICS.maxRollSpeed, Math.min(PHYSICS.maxRollSpeed, p.groundSpeed));

  if (p.jumpBufferTimer > 0) {
    executeJump(p, events);
    return;
  }

  const onSteepOrCeiling = seg.ny * p.gravDir > -0.5;
  if (onSteepOrCeiling && Math.abs(p.groundSpeed) < PHYSICS.loopFallSpeed) {
    p.vx = p.groundSpeed * seg.tx;
    p.vy = p.groundSpeed * seg.ty;
    p.grounded = false;
    p.activeChainId = null;
    p.controlLockTimer = PHYSICS.controlLockFrames;
    return;
  }

  // Advance arc-length along chain segments cleanly
  let remaining = p.groundSpeed;
  let safety = 0;
  while (Math.abs(remaining) > 1e-5 && safety++ < 32) {
    const ch = world.chainMap.get(p.activeChainId!);
    if (!ch) break;
    seg = ch.segments[p.activeSegIdx];
    const nextS = p.activeSegS + remaining;

    if (nextS > seg.length) {
      remaining = nextS - seg.length;
      if (p.activeSegIdx < ch.segments.length - 1) {
        p.activeSegIdx++;
        p.activeSegS = 0;
      } else {
        if (!trySeamlessChainTransfer(p, world, ch, true)) {
          const endPt = pointOnChain(ch, ch.segments.length - 1, seg.length);
          p.x = endPt.x + seg.nx * PHYSICS.standRadius + seg.tx * remaining;
          p.y = endPt.y + seg.ny * PHYSICS.standRadius + seg.ty * remaining;
          p.vx = p.groundSpeed * seg.tx;
          p.vy = p.groundSpeed * seg.ty;
          p.grounded = false;
          p.activeChainId = null;
          p.coyoteTimer = PHYSICS.coyoteFrames;
          return;
        }
      }
    } else if (nextS < 0) {
      remaining = nextS;
      if (p.activeSegIdx > 0) {
        p.activeSegIdx--;
        p.activeSegS = ch.segments[p.activeSegIdx].length;
      } else {
        if (!trySeamlessChainTransfer(p, world, ch, false)) {
          const startPt = pointOnChain(ch, 0, 0);
          p.x = startPt.x + seg.nx * PHYSICS.standRadius + seg.tx * remaining;
          p.y = startPt.y + seg.ny * PHYSICS.standRadius + seg.ty * remaining;
          p.vx = p.groundSpeed * seg.tx;
          p.vy = p.groundSpeed * seg.ty;
          p.grounded = false;
          p.activeChainId = null;
          p.coyoteTimer = PHYSICS.coyoteFrames;
          return;
        }
      }
    } else {
      p.activeSegS = nextS;
      remaining = 0;
    }
  }

  const finalChain = p.activeChainId ? world.chainMap.get(p.activeChainId) : undefined;
  if (!finalChain) {
    p.grounded = false;
    return;
  }
  const fSeg = finalChain.segments[p.activeSegIdx];
  const pt = pointOnChain(finalChain, p.activeSegIdx, p.activeSegS);
  p.x = pt.x + fSeg.nx * PHYSICS.standRadius;
  p.y = pt.y + fSeg.ny * PHYSICS.standRadius;
  p.normalX = fSeg.nx;
  p.normalY = fSeg.ny;
  p.surfaceAngle = fSeg.angle;
  p.vx = p.groundSpeed * fSeg.tx;
  p.vy = p.groundSpeed * fSeg.ty;
  p.coyoteTimer = PHYSICS.coyoteFrames;

  // Full animation ladder in BOTH normal gravity AND upside-down Antigrav!
  // MACH only triggers once earning Overdrive speed (>= 5.8 px/f) — never from Base Run!
  const absSpd = Math.abs(p.groundSpeed);
  if (p.rolling || p.gyroRollActive) p.animState = "ROLL";
  else if (p.sliding) p.animState = "SLIDE";
  else if (p.skidding) p.animState = "SKID";
  else if (absSpd >= PHYSICS.machSpeedThreshold) p.animState = "MACH";
  else if (absSpd >= 2.0) p.animState = "RUN";
  else if (absSpd >= 0.12) p.animState = "WALK";
  else p.animState = "IDLE";
}

function stepAirborne(p: PlayerState, input: InputSnapshot, world: GymWorld, events: SimEvent[]): void {
  const moveDir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  const isRoly = p.speciesMode === "ROLY";
  const effTopRun = getEffectiveTopRunSpeed(p);

  if (p.jumpBufferTimer > 0) {
    if (p.wallSliding && p.wallNormalX !== 0) {
      executeWallJump(p, p.wallNormalX, events);
      return;
    }
    if (p.wallCoyoteTimer > 0 && p.wallCoyoteNormalX !== 0) {
      executeWallJump(p, p.wallCoyoteNormalX, events);
      return;
    }
    if (p.coyoteTimer > 0) {
      executeJump(p, events);
      return;
    }
  }

  if (!input.jumpHeld) {
    p.airJumpReleasedOnce = true;
    p.dropCurlCharge = 0;
    p.dropCurlActive = false;
  }

  if (input.jumpReleased) {
    if (p.gravDir === 1 && p.vy < PHYSICS.jumpReleaseCap) {
      p.vy = PHYSICS.jumpReleaseCap;
    } else if (p.gravDir === -1 && p.vy > -PHYSICS.jumpReleaseCap) {
      p.vy = -PHYSICS.jumpReleaseCap;
    }
  }

  if (moveDir !== 0 && p.controlLockTimer === 0 && p.wallJumpLockTimer === 0) {
    p.facing = moveDir > 0 ? 1 : -1;
    if (Math.sign(moveDir) !== Math.sign(p.vx) || Math.abs(p.vx) < effTopRun) {
      p.vx += moveDir * PHYSICS.airAccel;
      if (
        Math.abs(p.vx) > effTopRun &&
        Math.sign(moveDir) === Math.sign(p.vx) &&
        Math.abs(p.vx) - PHYSICS.airAccel < effTopRun
      ) {
        p.vx = moveDir * effTopRun;
      }
    }
  }

  if (p.vy * p.gravDir < 0 && Math.abs(p.vy) < PHYSICS.airDragThreshold && Math.abs(p.vx) > 0.125) {
    p.vx *= PHYSICS.airDragFactor;
  }

  // ROLY Midair Meteor Dive-Curl (S in air!) -> converts fall height into explosive slope speed OR Shell Bounce!
  if (isRoly && !p.wallSliding && input.down && (p.vy * p.gravDir > -2.5 || input.downPressed)) {
    if (!p.diveCurling) {
      p.diveCurling = true;
      p.rolling = true;
      events.push({ type: "dive_curl", x: p.x, y: p.y });
    }
    p.vy += PHYSICS.diveCurlGravity * p.gravDir;
    if (Math.abs(p.vy) > PHYSICS.diveCurlMaxVy) {
      p.vy = Math.sign(p.vy) * PHYSICS.diveCurlMaxVy;
    }
  } else if (!input.down) {
    p.diveCurling = false;
  }

  // ROLY Drop-Curl charging (2nd midair Space press+hold OR jumping out of a roll while holding Space)
  if (isRoly && !p.wallSliding && !p.diveCurling) {
    if (!p.inJumpCurl && p.airJumpReleasedOnce && input.jumpPressed) {
      p.inJumpCurl = true;
      p.rolling = true;
      p.dropCurlCharge = 0;
    }
    if (p.inJumpCurl && p.rolling && input.jumpHeld) {
      p.dropCurlCharge++;
      if (p.dropCurlCharge === PHYSICS.dropCurlMinFrames) {
        p.dropCurlActive = true;
        events.push({ type: "drop_curl_charge", x: p.x, y: p.y });
      }
    }
  }

  // Standard gravity (if not already accelerating faster via Dive-Curl)
  if (!p.diveCurling) {
    p.vy += PHYSICS.gravity * p.gravDir;
  }
  p.vy = Math.max(-PHYSICS.maxFallSpeed, Math.min(PHYSICS.maxFallSpeed, p.vy));
  p.vx = Math.max(-PHYSICS.maxRollSpeed, Math.min(PHYSICS.maxRollSpeed, p.vx));

  const prevX = p.x;
  const prevY = p.y;
  p.x += p.vx;
  p.y += p.vy;

  tryLandOnSurface(p, world, prevX, prevY, input, events);
  if (p.grounded) return;

  const wallNxChain = resolveWallsAndDetectSlide(p, world, p.wallJumpLockTimer === 0, events);
  const wallNxBarrier = resolveDestructibleBarriers(p, world, p.wallJumpLockTimer === 0, events);
  const wallNx: 1 | -1 | 0 = wallNxChain !== 0 ? wallNxChain : wallNxBarrier;

  const approachingForRicochet =
    p.speciesMode === "ROLY" && p.rolling && wallNx !== 0 && p.vx * wallNx <= -PHYSICS.rollWallRicochetMin;
  const fallingTowardWall = wallNx !== 0 && (moveDir * wallNx < 0 || p.vy * p.gravDir >= -0.3);
  if (wallNx !== 0 && !approachingForRicochet && fallingTowardWall && p.vy * p.gravDir > -0.35) {
    p.wallSliding = true;
    p.wallNormalX = wallNx;
    p.wallCoyoteTimer = PHYSICS.wallCoyoteFrames;
    p.wallCoyoteNormalX = wallNx;
    p.facing = wallNx;
    p.rolling = false;
    p.diveCurling = false;
    p.inJumpCurl = false;
    p.dropCurlCharge = 0;
    p.dropCurlActive = false;
    if (p.vy * p.gravDir > PHYSICS.wallSlideMaxFall) {
      p.vy = PHYSICS.wallSlideMaxFall * p.gravDir;
    }
    if (p.ticks % 5 === 0) {
      events.push({ type: "wall_slide", x: p.x - wallNx * 10, y: p.y });
    }
    p.animState = "WALL_SLIDE";
  } else {
    p.wallSliding = false;
    p.wallNormalX = 0;
    if (p.drillSpinning || p.dropCurlActive || p.diveCurling) p.animState = "DROP_CURL";
    else if (p.rolling) p.animState = "ROLL";
    else if (p.vy * p.gravDir < 0) p.animState = "JUMP_RISE";
    else p.animState = "JUMP_FALL";
  }
}

export function tryLandOnSurface(
  p: PlayerState,
  world: GymWorld,
  prevX: number,
  prevY: number,
  input: InputSnapshot,
  events: SimEvent[]
): void {
  const radius = PHYSICS.standRadius;
  let bestChain: SurfaceChain | null = null;
  let bestSeg: Segment | null = null;
  let bestS = 0;
  let bestPenetration = -Infinity;

  for (const ch of world.chains) {
    if (ch.kind === "WALL") continue;
    if (!isChainActiveForLayer(ch, p.loopLayer)) continue;

    if (
      p.x < ch.bounds.minX - radius - 8 ||
      p.x > ch.bounds.maxX + radius + 8 ||
      p.y < ch.bounds.minY - radius - 8 ||
      p.y > ch.bounds.maxY + radius + 8
    ) {
      continue;
    }

    for (const seg of ch.segments) {
      if (!isSurfaceCompatible(ch, seg, p)) continue;

      const cur = closestPointOnSegment(p.x, p.y, seg);
      const prev = closestPointOnSegment(prevX, prevY, seg);
      const sweptCross =
        prev.signedDist >= radius - 4 &&
        cur.signedDist <= radius + 0.5 &&
        cur.s > 0 &&
        cur.s < seg.length &&
        cur.dist <= radius + Math.hypot(p.vx, p.vy) + 2;
      if (cur.dist > radius + 1.5 && !sweptCross) continue;

      const approachVel = p.vx * seg.nx + p.vy * seg.ny;

      if (ch.kind === "ONE_WAY") {
        if (p.vy < -0.1) continue;
        if (Math.abs(seg.tx) > 0.9 && (p.x < seg.minX - 1 || p.x > seg.maxX + 1)) continue;
        if (prev.signedDist < radius - 4.5) continue;
      } else if (ch.kind === "CEILING") {
        if (p.vy > 0.2) continue;
        if (Math.abs(seg.tx) > 0.9 && (p.x < seg.minX - 1 || p.x > seg.maxX + 1)) continue;
        if (prev.signedDist < radius - 6.0) continue;
      } else {
        if (ch.kind !== "LOOP_A" && ch.kind !== "LOOP_B" && Math.abs(seg.nx) > 0.82) continue;
        if (approachVel > 0.8 && prev.signedDist > radius + 2) continue;
        if (prev.signedDist < -4.0) continue;
      }

      const pen = radius - cur.signedDist;
      if (pen > bestPenetration && cur.signedDist <= radius + 0.5) {
        bestPenetration = pen;
        bestChain = ch;
        bestSeg = seg;
        bestS = cur.s;
      }
    }
  }

  if (!bestChain || !bestSeg) return;

  const impactVy = p.vy;
  const impactVx = p.vx;
  const wasDropCurl = p.dropCurlActive;
  const wasDiveCurl = p.diveCurling;
  const wasGliding = p.glideActive;

  const hitPt = pointOnChain(bestChain, bestSeg.index, bestS);
  p.x = hitPt.x + bestSeg.nx * radius;
  p.y = hitPt.y + bestSeg.ny * radius;

  // --- ROLY Shell Bounce (Meteor Dive-Curl onto flat ground while holding Space!) ---
  if (
    wasDiveCurl &&
    p.speciesMode === "ROLY" &&
    input.jumpHeld &&
    Math.abs(impactVy) >= PHYSICS.shellBounceMinVy &&
    Math.abs(bestSeg.ty) < 0.22
  ) {
    const bounceVy = Math.max(PHYSICS.shellBounceVy, Math.min(11.5, Math.abs(impactVy) * 0.82));
    p.vy = -bounceVy * p.gravDir;
    p.grounded = false;
    p.activeChainId = null;
    p.diveCurling = false;
    p.rolling = true;
    p.inJumpCurl = true;
    p.airJumpReleasedOnce = false;
    p.jumpBufferTimer = 0;
    events.push({ type: "shell_bounce", x: p.x, y: p.y, intensity: bounceVy / 10 });
    return;
  }

  p.grounded = true;
  p.wallSliding = false;
  p.wallNormalX = 0;
  p.wallCoyoteTimer = 0;
  p.activeChainId = bestChain.id;
  p.activeSegIdx = bestSeg.index;
  p.activeSegS = bestS;
  p.normalX = bestSeg.nx;
  p.normalY = bestSeg.ny;
  p.surfaceAngle = bestSeg.angle;

  let projectedSpeed = impactVx * bestSeg.tx + impactVy * bestSeg.ty;
  if (Math.abs(bestSeg.tx) > 0.9 && Math.abs(impactVy) > 4.0 && Math.abs(impactVx) < 0.8) {
    projectedSpeed = impactVx;
  }
  p.groundSpeed = Math.max(-PHYSICS.maxRollSpeed, Math.min(PHYSICS.maxRollSpeed, projectedSpeed));

  p.inJumpCurl = false;
  p.airJumpReleasedOnce = false;
  p.glideActive = false;
  p.glideBraking = false;
  p.glideDiveCharge = 0;
  p.zeroGActive = false;
  p.antigravFlips = PHYSICS.antigravMaxFlips;
  p.antigravFlipRechargeTimer = 0;
  p.diveCurling = false;
  p.dropCurlCharge = 0;
  p.dropCurlActive = false;

  if (wasDropCurl) {
    const dir = p.gravDir === 1 ? p.facing : -p.facing;
    const preserved = Math.sign(p.groundSpeed) === dir ? Math.abs(p.groundSpeed) : 0;
    const launch = Math.min(PHYSICS.maxRollSpeed, Math.max(PHYSICS.dropCurlLaunchSpeed, preserved));
    p.groundSpeed = launch * dir;
    p.rolling = true;
    p.rollBurstTimer = 28;
    events.push({ type: "drop_curl_release", x: p.x, y: p.y, intensity: launch / 12 });
  } else if (wasDiveCurl && Math.abs(impactVy) >= PHYSICS.shellBounceMinVy) {
    // Meteor Dive-Curl impact -> explosive slope speed conversion (or flat roll burst)!
    const slopeSign = Math.abs(bestSeg.ty) > 0.14 ? Math.sign(bestSeg.ty * p.gravDir) : p.gravDir === 1 ? p.facing : -p.facing;
    const slopeBonus = Math.abs(bestSeg.ty) > 0.14 ? Math.abs(impactVy) * 1.18 : Math.max(8.2, Math.abs(impactVy) * 0.85);
    const preserved = Math.sign(p.groundSpeed) === slopeSign ? Math.abs(p.groundSpeed) : 0;
    p.groundSpeed = Math.min(PHYSICS.maxRollSpeed, Math.max(preserved, slopeBonus)) * slopeSign;
    p.rolling = true;
    p.rollBurstTimer = 28;
    events.push({ type: "drop_curl_release", x: p.x, y: p.y, intensity: 1.0 });
  } else if (wasGliding && input.down) {
    // Seamless Glider Dive -> blazing Roll (ROLY) or Slide (BASE) keeping 100% of dive velocity!
    const dir = p.gravDir === 1 ? p.facing : -p.facing;
    const diveSpeed = Math.max(Math.abs(p.groundSpeed), Math.hypot(impactVx, impactVy) * 0.92);
    p.groundSpeed = Math.min(PHYSICS.maxRollSpeed, diveSpeed) * dir;
    if (p.speciesMode === "ROLY") {
      p.rolling = true;
      events.push({ type: "roll", x: p.x, y: p.y });
    } else {
      p.sliding = true;
      events.push({ type: "slide", x: p.x, y: p.y });
    }
  } else if (p.speciesMode === "ROLY" && input.down && Math.abs(p.groundSpeed) >= PHYSICS.rollEnterMinSpeed) {
    p.rolling = true;
    events.push({ type: "roll", x: p.x, y: p.y });
  } else if (p.speciesMode === "BASE" && input.down && Math.abs(p.groundSpeed) >= PHYSICS.slideEnterMinSpeed) {
    p.sliding = true;
    events.push({ type: "slide", x: p.x, y: p.y });
  } else {
    p.rolling = false;
    events.push({ type: "land", x: p.x, y: p.y, intensity: Math.min(1, Math.abs(impactVy) / 10) });
  }

  // --- CLEAN LANDING / SLOPE CATCH TECH ---
  // Reward timing S right on touchdown (within 7 frames) OR landing smoothly onto a matching downslope!
  const timedRollCatch = p.downPressBuffer > 0 && Math.abs(p.groundSpeed) >= 2.2;
  const matchingDownslope =
    Math.abs(bestSeg.ty) > 0.16 &&
    Math.hypot(impactVx, impactVy) >= 3.2 &&
    Math.sign(p.groundSpeed) * Math.sign(bestSeg.ty * p.gravDir) > 0;

  if (timedRollCatch || matchingDownslope) {
    const dir = Math.sign(p.groundSpeed) || (p.gravDir === 1 ? p.facing : -p.facing);
    const fullCarry = Math.max(Math.abs(p.groundSpeed), Math.hypot(impactVx, impactVy) * 0.96);
    p.groundSpeed = dir * Math.min(PHYSICS.maxRollSpeed, fullCarry + PHYSICS.cleanCatchBoost);
    p.downPressBuffer = 0;
    p.cleanCatchTimer = 18;
    events.push({ type: "clean_catch", x: p.x, y: p.y, intensity: 1.0 });
  }

  p.vx = p.groundSpeed * bestSeg.tx;
  p.vy = p.groundSpeed * bestSeg.ty;
}

export function stepPlayer(p: PlayerState, input: InputSnapshot, world: GymWorld): SimEvent[] {
  const events: SimEvent[] = [];
  p.ticks++;

  if (input.respawnPressed) {
    respawnPlayer(p, world);
    return p.lastEvents;
  }

  if (input.toggleSpeciesPressed) {
    p.speciesMode = p.speciesMode === "ROLY" ? "BASE" : "ROLY";
    p.rolling = false;
    p.rollBurstTimer = 0;
    p.gyroRollActive = false;
    p.sliding = false;
    p.diveCurling = false;
    p.spinRevCharge = 0;
    p.dropCurlCharge = 0;
    p.dropCurlActive = false;
    events.push({ type: "species_toggle", x: p.x, y: p.y });
  }

  if (input.toggleRollModePressed) {
    p.rollMode = p.rollMode === "HOLD" ? "TOGGLE" : "HOLD";
    events.push({ type: "roll_mode_toggle", x: p.x, y: p.y });
  }

  if (input.cycleSpeedUpgradePressed) {
    p.speedUpgradeStacks = p.speedUpgradeStacks === 0 ? 2 : p.speedUpgradeStacks === 2 ? 5 : 0;
    events.push({ type: "speed_upgrade_cycle", x: p.x, y: p.y });
  }

  // Tick down timers, map toy cooldowns, and Destructible Barrier regeneration timers
  if (p.antigravFlashTimer > 0) p.antigravFlashTimer--;
  if (p.controlLockTimer > 0) p.controlLockTimer--;
  if (p.rollTuckCooldown > 0) p.rollTuckCooldown--;
  if (p.rollBurstTimer > 0) p.rollBurstTimer--;
  if (p.slideCooldown > 0) p.slideCooldown--;
  if (p.dropThroughTimer > 0) p.dropThroughTimer--;
  if (p.downPressBuffer > 0) p.downPressBuffer--;
  if (input.downPressed) p.downPressBuffer = PHYSICS.cleanCatchWindowFrames;
  if (p.cleanCatchTimer > 0) p.cleanCatchTimer--;
  if (p.wallJumpLockTimer > 0) p.wallJumpLockTimer--;
  if (p.wallCoyoteTimer > 0 && !p.wallSliding) p.wallCoyoteTimer--;
  if (p.coyoteTimer > 0 && !p.grounded) p.coyoteTimer--;
  if (p.jumpBufferTimer > 0) p.jumpBufferTimer--;
  if (input.jumpPressed) p.jumpBufferTimer = PHYSICS.jumpBufferFrames;
  if (p.auxBufferTimer > 0) p.auxBufferTimer--;
  if (input.auxPressed) p.auxBufferTimer = PHYSICS.auxBufferFrames;
  for (const id of Object.keys(p.toyCooldowns)) {
    if (p.toyCooldowns[id] > 0) p.toyCooldowns[id]--;
  }
  for (const id of Object.keys(p.brokenBarriers)) {
    if (p.brokenBarriers[id] > 0) p.brokenBarriers[id]--;
  }

  // Modular Aux Mobility update (all 8 base items!)
  const auxEvents = updateAuxMobility(p, input, world);
  for (const ae of auxEvents) {
    events.push({ type: ae.type, x: ae.x ?? p.x, y: ae.y ?? p.y, intensity: ae.intensity });
  }

  // Main physics branch — cleanly delegates to plug-in Aux module when it owns motion!
  if (activeAuxOwnsPhysics(p)) {
    const prevX = p.x;
    const prevY = p.y;
    const stepEv: AuxEvent[] = [];
    stepActiveAuxPhysics(p, input, world, stepEv);
    for (const se of stepEv) {
      events.push({ type: se.type, x: se.x ?? p.x, y: se.y ?? p.y, intensity: se.intensity });
    }

    if (p.grappleActive) {
      resolveWallsAndDetectSlide(p, world, false);
      resolveDestructibleBarriers(p, world, false, events);
      // Keep low swings/zips skimming above solid floors cleanly without clipping
      for (const ch of world.chains) {
        if (ch.kind !== "SOLID" || !isChainActiveForLayer(ch, p.loopLayer)) continue;
        if (p.x < ch.bounds.minX - 16 || p.x > ch.bounds.maxX + 16 || p.y < ch.bounds.minY - 24 || p.y > ch.bounds.maxY + 24) continue;
        for (const seg of ch.segments) {
          if (seg.ny >= -0.5) continue;
          const c = closestPointOnSegment(p.x, p.y, seg);
          if (c.signedDist < PHYSICS.standRadius && c.signedDist > -18 && c.dist < PHYSICS.standRadius + 16) {
            p.x = c.x + seg.nx * PHYSICS.standRadius;
            p.y = c.y + seg.ny * PHYSICS.standRadius;
            const vn = p.vx * seg.nx + p.vy * seg.ny;
            if (vn < 0) {
              p.vx -= vn * seg.nx;
              p.vy -= vn * seg.ny;
            }
          }
        }
      }
    } else if (p.glideActive || p.zeroGActive || p.thrusterActive) {
      if (!p.thrusterActive || p.thrusterTakeoffGrace === 0) {
        tryLandOnSurface(p, world, prevX, prevY, input, events);
      }
      resolveWallsAndDetectSlide(p, world, false);
      resolveDestructibleBarriers(p, world, false, events);
    } else if (p.blinkActive || p.drillActive) {
      // Blink ghosts barriers (barrier_phase); Drill shatters barriers at 100% speed + Shrapnel!
      resolveDestructibleBarriers(p, world, false, events);
    }
  } else if (p.grounded) {
    stepGrounded(p, input, world, events);
    resolveWallsAndDetectSlide(p, world, false);
    resolveDestructibleBarriers(p, world, false, events);
  } else {
    stepAirborne(p, input, world, events);
  }

  checkLoopSensors(p, world);
  checkMapToys(p, input, world, events);
  stepShrapnel(p, world);

  // Smooth Antigrav upper-sky safety auto-revert
  if (p.gravDir === -1 && p.y < PHYSICS.antigravAutoRevertY) {
    p.gravDir = 1;
    p.grounded = false;
    p.activeChainId = null;
    p.zeroGActive = false;
    p.antigravFlashTimer = 16;
    p.vy = 1.5;
    events.push({ type: "antigrav_flip", x: p.x, y: p.y });
  }

  // Arena horizontal safety clamp
  if (p.x < WORLD.minX + 16) {
    p.x = WORLD.minX + 16;
    if (p.vx < 0) p.vx = 0;
  } else if (p.x > WORLD.maxX - 16) {
    p.x = WORLD.maxX - 16;
    if (p.vx > 0) p.vx = 0;
  }

  // Safety pit respawn (skip while Sub-Drill is actively tunneling safely!)
  if (!p.drillActive && p.y > WORLD.respawnPitY) {
    respawnPlayer(p, world);
    return p.lastEvents;
  }

  // Snappy slope-hugging visual sprite angle
  let targetAngle = 0;
  if (p.grounded) {
    targetAngle = p.surfaceAngle;
  } else if (p.glideActive) {
    targetAngle = p.glideDir === 1 ? p.glidePitch * 0.5 : -p.glidePitch * 0.5;
  } else if (p.drillActive) {
    targetAngle = Math.atan2(p.drillDirY, p.drillDirX);
  } else {
    targetAngle = p.gravDir === -1 ? Math.PI : 0;
  }
  let diff = targetAngle - p.spriteAngle;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  if (p.grounded && Math.abs(diff) < 0.03) {
    p.spriteAngle = targetAngle;
  } else {
    p.spriteAngle += diff * (p.grounded ? 0.62 : 0.25);
  }

  p.lastEvents = events;
  return events;
}
