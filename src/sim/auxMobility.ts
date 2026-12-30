import { PHYSICS } from "../constants";
import type { AuxSlot, InputSnapshot } from "../input";
import {
  findNearestSurface,
  isPointInsideSolidTerrain,
  raycastGrappleTarget,
  type GymWorld,
} from "../world/geometry";
import type { PlayerState } from "./player";

export interface AuxEvent {
  type:
    | "grapple_fire"
    | "grapple_miss"
    | "grapple_latch"
    | "grapple_release"
    | "glide_start"
    | "glide_swoop_snap"
    | "glide_end"
    | "antigrav_flip"
    | "zero_g_start"
    | "zero_g_end"
    | "blink"
    | "blink_wavedash"
    | "pogo_blast"
    | "pogo_super"
    | "drill_enter"
    | "drill_breach"
    | "thruster_overburn"
    | "gyro_roll"
    | "aux_overheat";
  x?: number;
  y?: number;
  intensity?: number;
}

export interface AuxResourceStatus {
  kind: "CHARGES" | "FUEL" | "STAMINA" | "COOLDOWN";
  /** 0..1 primary bar fill (fuel/stamina/ready fraction, or next-charge recharge progress) */
  ratio: number;
  /** Discrete charges/shots remaining (for charge-based items) */
  charges?: number;
  /** Max discrete charges/shots */
  maxCharges?: number;
  /** 0..1 remaining cooldown or overheat sweep overlay (0 = ready, 1 = just locked) */
  cooldownRatio?: number;
  /** True while locked out in Overheat */
  overheated?: boolean;
  /** True while actively firing / burning / gliding / drilling */
  active?: boolean;
  /** Optional secondary indicator (e.g., Glider Dive-Charge readiness) */
  secondaryRatio?: number;
}

export interface AuxModule {
  slot: AuxSlot;
  name: string;
  update(p: PlayerState, input: InputSnapshot, world: GymWorld, events: AuxEvent[]): void;
  ownsPhysics(p: PlayerState): boolean;
  stepPhysics?(p: PlayerState, input: InputSnapshot, world: GymWorld, events: AuxEvent[]): void;
  cancel(p: PlayerState, events: AuxEvent[], world?: GymWorld): void;
  getStatus(p: PlayerState): AuxResourceStatus;
}

function getCursorUnitDir(
  p: PlayerState,
  input: InputSnapshot,
  fallbackX: number,
  fallbackY: number
): { ux: number; uy: number } {
  if (input.hasMouse) {
    const dx = input.mouseWorldX - p.x;
    const dy = input.mouseWorldY - p.y;
    const len = Math.hypot(dx, dy);
    if (len > 4) return { ux: dx / len, uy: dy / len };
  }
  const fl = Math.hypot(fallbackX, fallbackY) || 1;
  return { ux: fallbackX / fl, uy: fallbackY / fl };
}

function refundCharge(
  charges: number,
  maxCharges: number,
  timer: number,
  rechargeFrames: number,
  refundFraction: number
): { charges: number; timer: number } {
  if (charges >= maxCharges) return { charges: maxCharges, timer: 0 };
  const add = Math.round(rechargeFrames * refundFraction);
  const nextTimer = timer + add;
  if (nextTimer >= rechargeFrames) {
    const nextCharges = Math.min(maxCharges, charges + 1);
    return {
      charges: nextCharges,
      timer: nextCharges >= maxCharges ? 0 : nextTimer - rechargeFrames,
    };
  }
  return { charges, timer: nextTimer };
}

export function releaseGrapple(p: PlayerState, withJumpBoost: boolean): AuxEvent | null {
  if (!p.grappleActive) return null;
  const target = p.grappleTarget;
  const mode = p.grappleMode;
  p.grappleActive = false;
  p.grappleTarget = null;
  p.grappleCooldown = PHYSICS.grappleCooldownFrames;

  if (target) {
    const dx = p.x - target.x;
    const dy = p.y - target.y;
    const dist = Math.max(1, Math.hypot(dx, dy));

    if (mode === "ZIP") {
      // Kinetic Zip-Pull slingshot release: carry forward along current velocity (never yank backward!)
      const spd = Math.hypot(p.vx, p.vy);
      if (spd > 0.2) {
        const ux = p.vx / spd;
        const uy = p.vy / spd;
        const nextSpd = Math.min(PHYSICS.maxRollSpeed, spd + PHYSICS.grappleZipExitBoost);
        p.vx = ux * nextSpd;
        p.vy = uy * nextSpd - (withJumpBoost ? 3.2 : 1.4) * p.gravDir;
      } else {
        const ux = (target.x - p.x) / dist;
        p.vx = ux * (PHYSICS.topRunSpeed + PHYSICS.grappleZipExitBoost);
        p.vy = -(withJumpBoost ? 3.2 : 1.4) * p.gravDir;
      }
      if (Math.abs(p.vx) > 0.2) p.facing = p.vx >= 0 ? 1 : -1;
    } else {
      // Overhead Pendulum Swing release: preserve tangential velocity + gravity-aware sling lift!
      const tx = -dy / dist;
      const ty = dx / dist;
      const tVel = p.vx * tx + p.vy * ty;
      const dir = tVel >= 0 ? 1 : -1;
      p.vx += tx * dir * PHYSICS.grappleReleaseBoost;
      p.vy += ty * dir * PHYSICS.grappleReleaseBoost - (withJumpBoost ? 2.6 : 1.0) * p.gravDir;
      if (Math.abs(p.vx) > 0.2) p.facing = p.vx >= 0 ? 1 : -1;
    }

    // Skill Reward: Mach-speed release (>= 8.5 px/f) refunds 40% of a tether charge!
    if (Math.hypot(p.vx, p.vy) >= 8.5) {
      const ref = refundCharge(
        p.grappleCharges,
        PHYSICS.grappleMaxCharges,
        p.grappleRechargeTimer,
        PHYSICS.grappleChargeRechargeFrames,
        0.4
      );
      p.grappleCharges = ref.charges;
      p.grappleRechargeTimer = ref.timer;
    }
  }

  return { type: "grapple_release" };
}

function latchGrappleHit(
  p: PlayerState,
  hit: { x: number; y: number; dist: number; kind: "surface" | "anchor"; anchorId?: string },
  events: AuxEvent[]
): void {
  const toX = hit.x - p.x;
  const toY = hit.y - p.y;
  const dist = Math.max(1, Math.hypot(toX, toY));
  const upElevAngle = Math.atan2(-toY * p.gravDir, Math.max(1, Math.abs(toX)));
  const isZip = hit.kind !== "anchor" && upElevAngle <= PHYSICS.grappleZipAngleRad;

  p.grappleShot = null;
  p.grappleActive = true;
  p.grappleMode = isZip ? "ZIP" : "SWING";
  p.grappleTarget = { ...hit, dist };
  p.grappleLength = Math.max(PHYSICS.grappleMinLength, Math.min(PHYSICS.grappleMaxLength, dist));
  p.grappleCharges = Math.max(0, p.grappleCharges - 1);
  p.grounded = false;
  p.activeChainId = null;
  p.glideActive = false;
  p.zeroGActive = false;
  p.drillActive = false;
  p.drillSpinning = false;
  p.thrusterActive = false;
  p.rolling = false;
  p.sliding = false;
  p.diveCurling = false;
  p.wallSliding = false;
  p.crouching = false;

  if (isZip) {
    const ux = toX / dist;
    const uy = toY / dist;
    const currentAlong = p.vx * ux + p.vy * uy;
    const kick = Math.max(currentAlong + 2.4, PHYSICS.topRunSpeed + 1.8);
    p.vx = ux * kick;
    p.vy = uy * kick - 0.85 * p.gravDir;
    if (Math.abs(ux) > 0.1) p.facing = ux >= 0 ? 1 : -1;
  } else {
    const rx = (p.x - hit.x) / dist;
    const ry = (p.y - hit.y) / dist;
    const tx = -ry;
    const ty = rx;
    const tangSpeed = p.vx * tx + p.vy * ty;
    if (Math.abs(tangSpeed) < 3.6) {
      const sign = p.facing * (ty >= 0 ? 1 : -1) || p.facing;
      p.vx += tx * sign * 2.2;
      p.vy += ty * sign * 2.2;
    }
  }
  events.push({ type: "grapple_latch", x: hit.x, y: hit.y });
}

// ============================================================================
// [1] PULSE GRAPPLE — 2 Tether Charges + Always-Fire Projectile (SWING / ZIP)
// ============================================================================
const grappleModule: AuxModule = {
  slot: 1,
  name: "PULSE GRAPPLE",
  update(p, input, world, events) {
    // Live aim preview whenever idle
    if (!p.grappleActive && !p.grappleShot) {
      const dir = getCursorUnitDir(p, input, p.facing, -0.82 * p.gravDir);
      p.grapplePreview = raycastGrappleTarget(
        p.x,
        p.y,
        dir.ux,
        dir.uy,
        PHYSICS.grappleRange,
        world,
        p.loopLayer,
        p.brokenBarriers
      );
    } else {
      p.grapplePreview = null;
    }

    // ALWAYS fire physical projectile hook on LMB press (with 6f input buffer) when a charge is ready!
    let justLatched = false;
    const wantsFire = input.auxPressed || p.auxBufferTimer > 0;
    if (!p.grappleActive && !p.grappleShot && wantsFire && p.grappleCooldown === 0 && p.grappleCharges > 0) {
      p.auxBufferTimer = 0;
      const dir = getCursorUnitDir(p, input, p.facing, -0.82 * p.gravDir);
      if (Math.abs(dir.ux) > 0.15) p.facing = dir.ux >= 0 ? 1 : -1;
      p.grappleShot = {
        state: "EXTENDING",
        x: p.x,
        y: p.y,
        dirX: dir.ux,
        dirY: dir.uy,
        dist: 0,
      };
      events.push({ type: "grapple_fire", x: p.x, y: p.y });
    }

    // Step in-flight grapple projectile (extending -> mid-flight latch OR clean retract on miss!)
    if (p.grappleShot) {
      const shot = p.grappleShot;
      if (shot.state === "EXTENDING") {
        if (input.auxReleased && shot.dist > 36) {
          shot.state = "RETRACTING";
        } else {
          const stepDist = PHYSICS.grappleShotSpeed;
          const hit = raycastGrappleTarget(
            shot.x,
            shot.y,
            shot.dirX,
            shot.dirY,
            stepDist + 6,
            world,
            p.loopLayer,
            p.brokenBarriers,
            0
          );
          if (hit) {
            latchGrappleHit(p, hit, events);
            justLatched = true;
          } else {
            shot.x += shot.dirX * stepDist;
            shot.y += shot.dirY * stepDist;
            shot.dist += stepDist;
            if (shot.dist >= PHYSICS.grappleRange) {
              shot.state = "RETRACTING";
              events.push({ type: "grapple_miss", x: shot.x, y: shot.y });
            }
          }
        }
      } else {
        const gx = p.x + p.facing * 10;
        const gy = p.y - 6 * p.gravDir;
        const dx = gx - shot.x;
        const dy = gy - shot.y;
        const d = Math.hypot(dx, dy);
        if (d <= PHYSICS.grappleRetractSpeed) {
          p.grappleShot = null;
          p.grappleCooldown = PHYSICS.grappleMissCooldownFrames;
        } else {
          shot.x += (dx / d) * PHYSICS.grappleRetractSpeed;
          shot.y += (dy / d) * PHYSICS.grappleRetractSpeed;
        }
      }
    }

    // Release active grapple on button up or jump kick-off (never on the exact latch frame!)
    if (p.grappleActive && !justLatched) {
      if (input.auxReleased || !input.auxHeld) {
        const ev = releaseGrapple(p, false);
        if (ev) events.push(ev);
      } else if (input.jumpPressed) {
        const ev = releaseGrapple(p, true);
        if (ev) events.push(ev);
      }
    }
  },
  ownsPhysics: (p) => p.grappleActive,
  stepPhysics(p, input, _world, events) {
    const ev = stepGrapplePhysics(p, input);
    if (ev) events.push(ev);
  },
  cancel(p, events) {
    p.grappleShot = null;
    if (p.grappleActive) {
      const ev = releaseGrapple(p, false);
      if (ev) events.push(ev);
    }
  },
  getStatus(p) {
    const cdRatio =
      p.grappleCharges === 0
        ? Math.max(0, 1 - p.grappleRechargeTimer / PHYSICS.grappleChargeRechargeFrames)
        : p.grappleCooldown > 0
          ? p.grappleCooldown / PHYSICS.grappleMissCooldownFrames
          : 0;
    return {
      kind: "CHARGES",
      charges: p.grappleCharges,
      maxCharges: PHYSICS.grappleMaxCharges,
      ratio:
        p.grappleCharges >= PHYSICS.grappleMaxCharges
          ? 1
          : p.grappleRechargeTimer / PHYSICS.grappleChargeRechargeFrames,
      cooldownRatio: cdRatio,
      active: p.grappleActive || p.grappleShot !== null,
    };
  },
};

export function stepGrapplePhysics(p: PlayerState, input: InputSnapshot): AuxEvent | null {
  const target = p.grappleTarget;
  if (!target) {
    p.grappleActive = false;
    return null;
  }

  if (p.grappleMode === "ZIP") {
    const toX = target.x - p.x;
    const toY = target.y - p.y;
    const dist = Math.hypot(toX, toY);

    if (dist <= PHYSICS.grappleZipReleaseDist) {
      return releaseGrapple(p, false);
    }

    const ux = toX / dist;
    const uy = toY / dist;
    const reelBonus = input.reelInHeld ? 1.35 : 1.0;

    p.vx += ux * PHYSICS.grappleZipAccel * reelBonus;
    p.vy += uy * PHYSICS.grappleZipAccel * reelBonus + PHYSICS.gravity * 0.25 * p.gravDir;

    const spd = Math.hypot(p.vx, p.vy);
    const cap = Math.max(PHYSICS.grappleZipMaxSpeed, spd);
    if (spd > cap) {
      p.vx = (p.vx / spd) * cap;
      p.vy = (p.vy / spd) * cap;
    }

    const nextX = p.x + p.vx;
    const nextY = p.y + p.vy;
    const nextToX = target.x - nextX;
    const nextToY = target.y - nextY;
    const passedAnchor = nextToX * ux + nextToY * uy <= PHYSICS.grappleZipReleaseDist * 0.5;

    p.x = nextX;
    p.y = nextY;
    if (Math.abs(p.vx) > 0.2) p.facing = p.vx >= 0 ? 1 : -1;
    p.animState = "GRAPPLE";

    if (passedAnchor) {
      return releaseGrapple(p, false);
    }
    return null;
  }

  // --- OVERHEAD PENDULUM SWING ---
  p.vy += PHYSICS.gravity * p.gravDir;

  const moveDir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  if (moveDir !== 0) {
    p.facing = moveDir > 0 ? 1 : -1;
  }

  const dx0 = p.x - target.x;
  const dy0 = p.y - target.y;
  const dist0 = Math.max(1, Math.hypot(dx0, dy0));
  const rx0 = dx0 / dist0;
  const ry0 = dy0 / dist0;
  const tx0 = -ry0;
  const ty0 = rx0;

  if (moveDir !== 0) {
    const horizSign = tx0 >= 0 ? 1 : -1;
    const pump = moveDir * horizSign * PHYSICS.grapplePumpAccel;
    p.vx += tx0 * pump;
    p.vy += ty0 * pump;
  }

  if (input.reelInHeld && p.grappleLength > PHYSICS.grappleMinLength) {
    p.grappleLength = Math.max(PHYSICS.grappleMinLength, p.grappleLength - PHYSICS.grappleReelSpeed);
    p.vx -= rx0 * 0.55;
    p.vy -= ry0 * 0.55;
  }

  p.x += p.vx;
  p.y += p.vy;

  const dx = p.x - target.x;
  const dy = p.y - target.y;
  const dist = Math.max(1, Math.hypot(dx, dy));
  if (dist > p.grappleLength) {
    const rx = dx / dist;
    const ry = dy / dist;
    p.x = target.x + rx * p.grappleLength;
    p.y = target.y + ry * p.grappleLength;
    const radialVel = p.vx * rx + p.vy * ry;
    if (radialVel > 0) {
      p.vx -= radialVel * rx;
      p.vy -= radialVel * ry;
    }
  }

  p.vx *= PHYSICS.grappleDamping;
  p.vy *= PHYSICS.grappleDamping;
  p.animState = "GRAPPLE";
  return null;
}

// ============================================================================
// [2] CHITIN GLIDER — Wing Stamina + Mouse-Pitch Dive-Charge -> Swoop-Snap + Brake
// ============================================================================
const gliderModule: AuxModule = {
  slot: 2,
  name: "CHITIN GLIDER",
  update(p, input, _world, events) {
    const canGlide = !p.grounded && input.auxHeld && p.glideOverheatTimer === 0 && p.glideStamina > 2;
    if (canGlide) {
      if (!p.glideActive) {
        p.glideActive = true;
        p.glideBraking = false;
        p.glideDiveCharge = 0;
        p.grappleActive = false;
        p.zeroGActive = false;
        p.thrusterActive = false;
        p.rolling = false;
        p.sliding = false;
        p.diveCurling = false;
        p.wallSliding = false;
        p.inJumpCurl = false;
        p.dropCurlCharge = 0;
        p.dropCurlActive = false;
        if (p.gravDir === -1) p.gravDir = 1;

        const fullSpeed = Math.hypot(p.vx, p.vy);
        if (Math.abs(p.vx) > 0.6) {
          p.glideDir = p.vx >= 0 ? 1 : -1;
        } else if (input.hasMouse && Math.abs(input.mouseWorldX - p.x) > 10) {
          p.glideDir = input.mouseWorldX >= p.x ? 1 : -1;
        } else {
          p.glideDir = p.facing;
        }
        p.facing = p.glideDir;
        p.glideSpeed = Math.min(PHYSICS.maxRollSpeed, Math.max(PHYSICS.glideInitialSpeed, fullSpeed));
        const initPitch = Math.atan2(p.vy, Math.max(1.2, Math.abs(p.vx)));
        p.glidePitch = Math.max(PHYSICS.glideClimbPitchMax, Math.min(PHYSICS.glideDivePitchMax, initPitch));
        events.push({ type: "glide_start", x: p.x, y: p.y });
      }
    } else if (p.glideActive) {
      p.glideActive = false;
      p.glideBraking = false;
      p.glideDiveCharge = 0;
      events.push({ type: "glide_end", x: p.x, y: p.y });
    }
  },
  ownsPhysics: (p) => p.glideActive,
  stepPhysics(p, input, _world, events) {
    stepGlidePhysics(p, input, events);
  },
  cancel(p, events) {
    if (p.glideActive) {
      p.glideActive = false;
      p.glideBraking = false;
      p.glideDiveCharge = 0;
      events.push({ type: "glide_end", x: p.x, y: p.y });
    }
  },
  getStatus(p) {
    const overheated = p.glideOverheatTimer > 0;
    return {
      kind: "STAMINA",
      ratio: p.glideStamina / PHYSICS.glideMaxStamina,
      cooldownRatio: overheated ? p.glideOverheatTimer / PHYSICS.glideOverheatFrames : 0,
      overheated,
      active: p.glideActive,
      secondaryRatio: p.glideActive ? p.glideDiveCharge : 0,
    };
  },
};

export function stepGlidePhysics(p: PlayerState, input: InputSnapshot, events?: AuxEvent[]): void {
  const moveDir = (input.right ? 1 : 0) - (input.left ? 1 : 0);

  let braking = false;
  let targetPitch = 0.06;

  if (input.hasMouse) {
    const dx = input.mouseWorldX - p.x;
    const dy = input.mouseWorldY - p.y;
    if (dx * p.glideDir < -28 && Math.abs(dy) < 95) {
      braking = true;
      targetPitch = -0.32;
    } else if (Math.hypot(dx, dy) > 10) {
      const horiz = Math.max(16, Math.abs(dx));
      const rawAngle = Math.atan2(dy, horiz);
      targetPitch = Math.max(PHYSICS.glideClimbPitchMax, Math.min(PHYSICS.glideDivePitchMax, rawAngle));
      if (Math.abs(dx) > 48 && p.glideSpeed < 4.4) {
        p.glideDir = dx > 0 ? 1 : -1;
        p.facing = p.glideDir;
      }
    }
  } else {
    const wantsDive = (p.glideDir === 1 && input.right) || (p.glideDir === -1 && input.left) || input.down;
    const wantsClimb = (p.glideDir === 1 && input.left) || (p.glideDir === -1 && input.right);
    if (wantsDive) targetPitch = PHYSICS.glideDivePitchMax;
    else if (wantsClimb) targetPitch = PHYSICS.glideClimbPitchMax;
  }

  p.glideBraking = braking;

  if (braking) {
    p.glidePitch += (targetPitch - p.glidePitch) * 0.22;
    p.glideSpeed = Math.max(1.4, p.glideSpeed - PHYSICS.glideBrakeDecel);
    p.glideDiveCharge = Math.max(0, p.glideDiveCharge - 0.04);
    p.glideStamina = Math.max(0, p.glideStamina - PHYSICS.glideStaminaDrain * 1.15);
    p.vx = p.glideDir * p.glideSpeed * 0.72;
    p.vy = p.vy * 0.8 + 0.14;
    p.x += p.vx;
    p.y += p.vy;
    p.animState = "GLIDE_SWOOP";
    if (p.glideStamina <= 0) {
      p.glideActive = false;
      p.glideBraking = false;
      p.glideOverheatTimer = PHYSICS.glideOverheatFrames;
      events?.push({ type: "aux_overheat", x: p.x, y: p.y });
      events?.push({ type: "glide_end", x: p.x, y: p.y });
    }
    return;
  }

  // Swoop-Snap: pulling sharply UP after building Dive-Charge launches into an exhilarating climb arc + refunds Stamina!
  if (targetPitch < -0.15 && p.glideDiveCharge >= PHYSICS.glideSwoopSnapThreshold) {
    const charge = p.glideDiveCharge;
    p.glideDiveCharge = 0;
    p.glideSpeed = Math.min(PHYSICS.maxRollSpeed, p.glideSpeed + charge * 2.0);
    p.glidePitch = Math.min(p.glidePitch, -0.45 - charge * 0.22);
    p.vy -= PHYSICS.glideSwoopSnapLift * charge;
    p.glideStamina = Math.min(PHYSICS.glideMaxStamina, p.glideStamina + PHYSICS.glideSwoopStaminaRefund * charge);
    events?.push({ type: "glide_swoop_snap", x: p.x, y: p.y, intensity: charge });
  }

  p.glidePitch += (targetPitch - p.glidePitch) * PHYSICS.glidePitchRate;

  if (moveDir !== 0 && moveDir !== p.glideDir && p.glideSpeed < 3.6 && !input.hasMouse) {
    p.glideDir = moveDir > 0 ? 1 : -1;
    p.facing = p.glideDir;
  }

  const sinP = Math.sin(p.glidePitch);
  if (sinP > 0) {
    p.glideSpeed += sinP * PHYSICS.glideDiveGravityGain;
    if (p.glidePitch > 0.25) {
      p.glideDiveCharge = Math.min(1, p.glideDiveCharge + PHYSICS.glideDiveChargeRate * sinP * 1.4);
      // Steep diving recovers wing stamina (rewards rollercoaster dive-swoop chains!)
      p.glideStamina = Math.min(PHYSICS.glideMaxStamina, p.glideStamina + PHYSICS.glideDiveStaminaGain * sinP);
    } else {
      p.glideStamina = Math.max(0, p.glideStamina - PHYSICS.glideStaminaDrain * 0.65);
    }
  } else {
    p.glideSpeed += sinP * PHYSICS.glideClimbSpeedCost;
    p.glideDiveCharge = Math.max(0, p.glideDiveCharge - 0.015);
    p.glideStamina = Math.max(0, p.glideStamina - PHYSICS.glideStaminaDrain);
  }
  p.glideSpeed -= PHYSICS.glideBaseDrag;

  if (p.glideSpeed < PHYSICS.glideStallSpeed) {
    p.glidePitch = Math.min(PHYSICS.glideDivePitchMax, p.glidePitch + 0.12);
    p.glideSpeed = PHYSICS.glideStallSpeed;
  } else if (p.glideSpeed > PHYSICS.glideMaxSpeed) {
    p.glideSpeed = Math.max(PHYSICS.glideMaxSpeed, p.glideSpeed - 0.018);
  }

  p.vx = Math.cos(p.glidePitch) * p.glideSpeed * p.glideDir;
  p.vy = Math.sin(p.glidePitch) * p.glideSpeed + (p.glidePitch > -0.05 ? 0.14 : 0);

  p.x += p.vx;
  p.y += p.vy;
  p.animState = p.glidePitch > 0.28 ? "GLIDE_DIVE" : "GLIDE_SWOOP";

  if (p.glideStamina <= 0) {
    p.glideActive = false;
    p.glideBraking = false;
    p.glideDiveCharge = 0;
    p.glideOverheatTimer = PHYSICS.glideOverheatFrames;
    events?.push({ type: "aux_overheat", x: p.x, y: p.y });
    events?.push({ type: "glide_end", x: p.x, y: p.y });
  }
}

// ============================================================================
// [3] MAG-FLUX CORE (ANTIGRAV) — 2 Air Flips + Hold Zero-G Lock w/ Overheat
// ============================================================================
function performAntigravFlip(p: PlayerState, input: InputSnapshot, events: AuxEvent[]): void {
  const newGrav: 1 | -1 = p.gravDir === 1 ? -1 : 1;
  const keepRoll = p.speciesMode === "ROLY" && (p.rolling || input.down);
  p.gravDir = newGrav;
  p.antigravCooldown = PHYSICS.antigravCooldownFrames;
  p.antigravFlashTimer = 18;
  p.zeroGActive = false;
  p.auxBufferTimer = 0;

  if (p.grounded) {
    p.grounded = false;
    p.activeChainId = null;
    p.y += newGrav * 5;
    p.vy = newGrav * PHYSICS.antigravFlipImpulse;
  } else {
    // Midair flip consumes 1 Air Flip charge (refreshes instantly upon touching floor/ceiling!)
    p.antigravFlips = Math.max(0, p.antigravFlips - 1);
    if (p.vy * newGrav < PHYSICS.antigravFlipImpulse) {
      p.vy = newGrav * PHYSICS.antigravFlipImpulse;
    } else {
      p.vy += newGrav * 1.8;
    }
  }
  p.rolling = keepRoll;
  p.sliding = false;
  p.diveCurling = false;
  p.crouching = false;
  p.wallSliding = false;
  p.glideActive = false;
  p.grappleActive = false;
  p.thrusterActive = false;
  events.push({ type: "antigrav_flip", x: p.x, y: p.y });
}

const antigravModule: AuxModule = {
  slot: 3,
  name: "MAG-FLUX CORE",
  update(p, input, _world, events) {
    if (p.grounded) {
      p.antigravHoldTimer = 0;
      p.antigravFlips = PHYSICS.antigravMaxFlips;
      p.antigravFlipRechargeTimer = 0;
      if (p.zeroGActive) {
        p.zeroGActive = false;
        p.antigravRechargeDelay = PHYSICS.antigravZeroGRechargeDelay;
        events.push({ type: "zero_g_end", x: p.x, y: p.y });
      }
      if ((input.auxPressed || p.auxBufferTimer > 0) && p.antigravCooldown === 0) {
        performAntigravFlip(p, input, events);
      }
      return;
    }

    // Airborne: Tap (<= 8 frames) = Instant Flux Flip (uses 1 Air Flip); Hold (> 8 frames) = Zero-G Velocity Lock!
    if (input.auxPressed) {
      if (!input.auxHeld && p.antigravCooldown === 0 && p.antigravFlips > 0) {
        performAntigravFlip(p, input, events);
        return;
      }
      p.antigravHoldTimer = 1;
    } else if (input.auxHeld && p.antigravHoldTimer > 0) {
      p.antigravHoldTimer++;
      if (
        p.antigravHoldTimer >= PHYSICS.antigravHoldDelayFrames &&
        !p.zeroGActive &&
        p.antigravOverheatTimer === 0 &&
        p.antigravFuel > 4
      ) {
        p.zeroGActive = true;
        p.diveCurling = false;
        p.wallSliding = false;
        events.push({ type: "zero_g_start", x: p.x, y: p.y });
      }
    }

    if (input.auxReleased || !input.auxHeld) {
      if (p.zeroGActive) {
        p.zeroGActive = false;
        p.antigravRechargeDelay = PHYSICS.antigravZeroGRechargeDelay;
        events.push({ type: "zero_g_end", x: p.x, y: p.y });
      } else if (
        p.antigravHoldTimer > 0 &&
        p.antigravHoldTimer < PHYSICS.antigravHoldDelayFrames &&
        p.antigravCooldown === 0 &&
        p.antigravFlips > 0
      ) {
        performAntigravFlip(p, input, events);
      }
      p.antigravHoldTimer = 0;
    }
  },
  ownsPhysics: (p) => p.zeroGActive,
  stepPhysics(p, input, _world, events) {
    // Pure Zero-G Velocity Lock: ZERO gravity, ZERO drag, subtle cursor micro-steering!
    p.antigravFuel = Math.max(0, p.antigravFuel - 1);
    p.antigravRechargeDelay = PHYSICS.antigravZeroGRechargeDelay;
    const spd = Math.hypot(p.vx, p.vy);
    if (input.hasMouse && spd > 0.4) {
      const dir = getCursorUnitDir(p, input, p.facing, 0);
      p.vx += dir.ux * PHYSICS.antigravZeroGSteer;
      p.vy += dir.uy * PHYSICS.antigravZeroGSteer;
      const newSpd = Math.hypot(p.vx, p.vy);
      const keepSpd = Math.max(spd, Math.min(PHYSICS.maxRollSpeed, newSpd));
      p.vx = (p.vx / newSpd) * keepSpd;
      p.vy = (p.vy / newSpd) * keepSpd;
    } else if (spd < 3.0) {
      const dir = getCursorUnitDir(p, input, p.facing, 0);
      p.vx += dir.ux * 0.14;
      p.vy += dir.uy * 0.14;
    }
    p.x += p.vx;
    p.y += p.vy;
    if (Math.abs(p.vx) > 0.2) p.facing = p.vx >= 0 ? 1 : -1;
    p.animState = "ANTIGRAV";

    if (p.antigravFuel <= 0) {
      p.zeroGActive = false;
      p.antigravOverheatTimer = PHYSICS.antigravOverheatFrames;
      events.push({ type: "aux_overheat", x: p.x, y: p.y });
      events.push({ type: "zero_g_end", x: p.x, y: p.y });
    }
  },
  cancel(p, events) {
    p.antigravHoldTimer = 0;
    if (p.zeroGActive) {
      p.zeroGActive = false;
      p.antigravRechargeDelay = PHYSICS.antigravZeroGRechargeDelay;
      events.push({ type: "zero_g_end", x: p.x, y: p.y });
    }
  },
  getStatus(p) {
    const overheated = p.antigravOverheatTimer > 0;
    return {
      kind: "FUEL",
      ratio: p.antigravFuel / PHYSICS.antigravZeroGMaxFuel,
      charges: p.antigravFlips,
      maxCharges: PHYSICS.antigravMaxFlips,
      cooldownRatio: overheated
        ? p.antigravOverheatTimer / PHYSICS.antigravOverheatFrames
        : p.antigravCooldown > 0
          ? p.antigravCooldown / PHYSICS.antigravCooldownFrames
          : 0,
      overheated,
      active: p.zeroGActive,
    };
  },
};

// ============================================================================
// [4] PHASE THORAX (PHASE-BLINK) — 2 Charges, Warp Silhouette (No MACH legs!), Wave-Dash Refund
// ============================================================================
const phaseBlinkModule: AuxModule = {
  slot: 4,
  name: "PHASE THORAX",
  update(p, input, _world, events) {
    const wantsBlink = input.auxPressed || p.auxBufferTimer > 0;
    if (wantsBlink && p.blinkCharges > 0 && p.blinkCooldown === 0 && !p.blinkActive) {
      p.auxBufferTimer = 0;
      const dir = getCursorUnitDir(p, input, p.facing, 0);
      const entrySpd = Math.hypot(p.vx, p.vy);
      p.blinkActive = true;
      p.blinkTimer = PHYSICS.blinkDurationFrames;
      p.blinkGraceTimer = PHYSICS.blinkDurationFrames + 4;
      p.blinkDirX = dir.ux;
      p.blinkDirY = dir.uy;
      p.blinkEntrySpeed = Math.max(entrySpd, PHYSICS.blinkExitSpeed);
      p.blinkStartX = p.x;
      p.blinkStartY = p.y;
      p.blinkCharges = Math.max(0, p.blinkCharges - 1);
      p.blinkCooldown = PHYSICS.blinkCooldownFrames;

      p.grounded = false;
      p.activeChainId = null;
      p.crouching = false;
      p.wallSliding = false;
      p.diveCurling = false;
      p.thrusterActive = false;
      if (Math.abs(dir.ux) > 0.15) p.facing = dir.ux >= 0 ? 1 : -1;
      events.push({ type: "blink", x: p.x, y: p.y });
    }
  },
  ownsPhysics: (p) => p.blinkActive,
  stepPhysics(p, input, world, events) {
    const stepPerFrame = PHYSICS.blinkDistance / PHYSICS.blinkDurationFrames;
    const subSteps = 4;
    const subDist = stepPerFrame / subSteps;
    let hitSolid = false;

    for (let s = 0; s < subSteps; s++) {
      const nx = p.x + p.blinkDirX * subDist;
      const ny = p.y + p.blinkDirY * subDist;
      // Ghost CLEANLY through Destructible Barriers, stop safely before clipping solid terrain!
      if (isPointInsideSolidTerrain(nx, ny, world)) {
        hitSolid = true;
        break;
      }
      p.x = nx;
      p.y = ny;
    }

    p.blinkTimer--;
    p.vx = p.blinkDirX * stepPerFrame;
    p.vy = p.blinkDirY * stepPerFrame;
    // Use tucked ANTIGRAV phase silhouette (NEVER windmilling MACH running legs!)
    p.animState = "ANTIGRAV";

    // Wave-Dash detection! Diagonal downward blink into floor/slope -> Hyper-Speed + 50% Charge Refund!
    if (hitSolid && p.blinkDirY > 0.22 && Math.abs(p.blinkDirX) > 0.22) {
      const hSign = p.blinkDirX >= 0 ? 1 : -1;
      const waveSpd = Math.min(PHYSICS.maxRollSpeed, Math.max(p.blinkEntrySpeed + 1.8, PHYSICS.blinkWaveDashSpeed));
      p.blinkActive = false;
      p.blinkTimer = 0;
      p.blinkCooldown = Math.min(p.blinkCooldown, PHYSICS.blinkWaveDashCooldown);
      const ref = refundCharge(
        p.blinkCharges,
        PHYSICS.blinkMaxCharges,
        p.blinkRechargeTimer,
        PHYSICS.blinkChargeRechargeFrames,
        0.5
      );
      p.blinkCharges = ref.charges;
      p.blinkRechargeTimer = ref.timer;

      p.vx = hSign * waveSpd;
      p.vy = input.jumpHeld ? -PHYSICS.jumpForce * 0.85 * p.gravDir : 0.8 * p.gravDir;
      p.facing = hSign;
      if (p.speciesMode === "ROLY" && input.down) {
        p.rolling = true;
        p.rollBurstTimer = 20;
      }
      events.push({ type: "blink_wavedash", x: p.x, y: p.y, intensity: 1.0 });
      return;
    }

    if (hitSolid || p.blinkTimer <= 0) {
      p.blinkActive = false;
      p.blinkTimer = 0;
      const exitSpd = Math.min(PHYSICS.maxRollSpeed, p.blinkEntrySpeed);
      p.vx = p.blinkDirX * exitSpd;
      p.vy = p.blinkDirY * exitSpd;
      if (hitSolid) {
        p.x -= p.blinkDirX * 2;
        p.y -= p.blinkDirY * 2;
      }
    }
  },
  cancel(p) {
    p.blinkActive = false;
    p.blinkTimer = 0;
  },
  getStatus(p) {
    const cdRatio =
      p.blinkCharges === 0
        ? Math.max(0, 1 - p.blinkRechargeTimer / PHYSICS.blinkChargeRechargeFrames)
        : p.blinkCooldown > 0
          ? p.blinkCooldown / PHYSICS.blinkCooldownFrames
          : 0;
    return {
      kind: "CHARGES",
      charges: p.blinkCharges,
      maxCharges: PHYSICS.blinkMaxCharges,
      ratio:
        p.blinkCharges >= PHYSICS.blinkMaxCharges
          ? 1
          : p.blinkRechargeTimer / PHYSICS.blinkChargeRechargeFrames,
      cooldownRatio: cdRatio,
      active: p.blinkActive,
    };
  },
};

// ============================================================================
// [5] PISTON LANCE (RECOIL-POGO) — 2 Kinetic Shells + 1.45x Surface Super-Pogo Refund
// ============================================================================
const recoilPogoModule: AuxModule = {
  slot: 5,
  name: "PISTON LANCE",
  update(p, input, world, events) {
    const wantsFire = input.auxPressed || p.auxBufferTimer > 0;
    if (wantsFire && p.pogoCharges > 0 && p.pogoCooldown === 0) {
      p.auxBufferTimer = 0;
      const aim = getCursorUnitDir(p, input, 0, 1 * p.gravDir);
      const bx = -aim.ux;
      const by = -aim.uy;

      const nearSurf = findNearestSurface(
        p.x,
        p.y,
        PHYSICS.pogoSurfaceRadius,
        world,
        p.loopLayer,
        p.brokenBarriers,
        false
      );
      const isSuper = p.grounded || p.wallSliding || nearSurf !== null;
      const power = isSuper ? PHYSICS.pogoPower * PHYSICS.pogoSuperMult : PHYSICS.pogoPower;

      const along = p.vx * bx + p.vy * by;
      const finalSpd = Math.min(PHYSICS.maxRollSpeed, Math.max(power, along + power * 0.55));
      p.vx = bx * finalSpd;
      p.vy = by * finalSpd;
      p.groundSpeed = finalSpd;
      if (Math.abs(bx) > 0.12) p.facing = bx >= 0 ? 1 : -1;

      p.pogoCharges = Math.max(0, p.pogoCharges - 1);
      if (isSuper) {
        // Skill Reward: Surface Super-Pogo refunds 65% of a Kinetic Shell!
        const ref = refundCharge(
          p.pogoCharges,
          PHYSICS.pogoMaxCharges,
          p.pogoRechargeTimer,
          PHYSICS.pogoChargeRechargeFrames,
          0.65
        );
        p.pogoCharges = ref.charges;
        p.pogoRechargeTimer = ref.timer;
      }

      p.grounded = false;
      p.activeChainId = null;
      p.crouching = false;
      p.sliding = false;
      p.diveCurling = false;
      p.wallSliding = false;
      p.inJumpCurl = false;
      p.thrusterActive = false;
      p.airJumpReleasedOnce = true;
      p.pogoFlashTimer = 14;
      p.pogoWasSuper = isSuper;
      p.pogoBlastDirX = aim.ux;
      p.pogoBlastDirY = aim.uy;
      p.pogoCooldown = isSuper ? PHYSICS.pogoSuperCooldownFrames : PHYSICS.pogoCooldownFrames;
      events.push({ type: isSuper ? "pogo_super" : "pogo_blast", x: p.x, y: p.y, intensity: isSuper ? 1.0 : 0.7 });
    }
  },
  ownsPhysics: () => false,
  cancel(p) {
    p.pogoFlashTimer = 0;
  },
  getStatus(p) {
    const cdRatio =
      p.pogoCharges === 0
        ? Math.max(0, 1 - p.pogoRechargeTimer / PHYSICS.pogoChargeRechargeFrames)
        : p.pogoCooldown > 0
          ? p.pogoCooldown / PHYSICS.pogoCooldownFrames
          : 0;
    return {
      kind: "CHARGES",
      charges: p.pogoCharges,
      maxCharges: PHYSICS.pogoMaxCharges,
      ratio:
        p.pogoCharges >= PHYSICS.pogoMaxCharges
          ? 1
          : p.pogoRechargeTimer / PHYSICS.pogoChargeRechargeFrames,
      cooldownRatio: cdRatio,
      active: p.pogoFlashTimer > 0,
    };
  },
};

// ============================================================================
// [6] CHITIN DRILL (SUB-DRILL) — Verified Solid Entry + Breach Lockout + Safe Eject + Overheat
// ============================================================================
function isColliderClearOfTerrain(x: number, y: number, world: GymWorld): boolean {
  const r = PHYSICS.widthRadius - 1;
  return (
    !isPointInsideSolidTerrain(x, y, world) &&
    !isPointInsideSolidTerrain(x + r, y, world) &&
    !isPointInsideSolidTerrain(x - r, y, world) &&
    !isPointInsideSolidTerrain(x, y + r, world) &&
    !isPointInsideSolidTerrain(x, y - r, world)
  );
}

function findSolidDrillEntry(
  p: PlayerState,
  aimX: number,
  aimY: number,
  world: GymWorld
): { x: number; y: number } | null {
  // Strictly require an ACTUAL verified solid terrain sample along the aim ray (never teleports into empty air under catwalks!)
  for (let d = 10; d <= PHYSICS.drillEntryReach; d += 4) {
    const cx = p.x + aimX * d;
    const cy = p.y + aimY * d;
    if (isPointInsideSolidTerrain(cx, cy, world)) {
      return { x: cx, y: cy };
    }
  }
  return null;
}

export function safeEjectFromTerrain(p: PlayerState, world: GymWorld, loopLayer: 0 | 1): void {
  if (isColliderClearOfTerrain(p.x, p.y, world)) return;
  const near = findNearestSurface(p.x, p.y, 180, world, loopLayer, undefined, true);
  if (near) {
    for (const extra of [PHYSICS.standRadius + 2, PHYSICS.standRadius + 8, PHYSICS.standRadius + 14]) {
      const candX = near.x + near.nx * extra;
      const candY = near.y + near.ny * extra;
      if (isColliderClearOfTerrain(candX, candY, world)) {
        p.x = candX;
        p.y = candY;
        return;
      }
    }
  }
  // Guaranteed fallback: scan straight up in 6px increments until full collider clears rock!
  for (let step = 1; step <= 64; step++) {
    const testY = p.y - step * 6;
    if (isColliderClearOfTerrain(p.x, testY, world)) {
      p.y = testY;
      return;
    }
  }
}

const subDrillModule: AuxModule = {
  slot: 6,
  name: "CHITIN DRILL",
  update(p, input, world, events) {
    const canOperate = input.auxHeld && p.drillOverheatTimer === 0 && p.drillFuel > 1;

    if (canOperate) {
      const aim = getCursorUnitDir(p, input, p.facing, 0.5);
      p.drillSpinning = true;
      p.drillDirX = aim.ux;
      p.drillDirY = aim.uy;

      if (!p.drillActive) {
        // Open-air drill spin allows cleanly shattering Destructible Barriers (no broken midair jetpack!)
        p.drillFuel = Math.max(0, p.drillFuel - 0.35);
        p.drillRechargeDelay = PHYSICS.drillRechargeDelayFrames;

        if (p.drillFuel <= 0) {
          p.drillSpinning = false;
          p.drillOverheatTimer = PHYSICS.drillOverheatFrames;
          events.push({ type: "aux_overheat", x: p.x, y: p.y });
          return;
        }

        // Only dive underground if NOT in post-breach lockout and aim ray hits VERIFIED solid terrain!
        if (p.drillBreachCooldown === 0 && p.drillFuel >= 10) {
          const entry = findSolidDrillEntry(p, aim.ux, aim.uy, world);
          if (entry) {
            p.drillActive = true;
            p.drillTicksInGround = 1;
            const entrySpd = Math.min(PHYSICS.maxRollSpeed, Math.max(PHYSICS.drillSpeed, Math.hypot(p.vx, p.vy)));
            p.drillDirX = aim.ux;
            p.drillDirY = aim.uy;
            p.vx = aim.ux * entrySpd;
            p.vy = aim.uy * entrySpd;
            p.x = entry.x;
            p.y = entry.y;
            p.grounded = false;
            p.activeChainId = null;
            p.crouching = false;
            p.sliding = false;
            p.wallSliding = false;
            p.rolling = true;
            events.push({ type: "drill_enter", x: p.x, y: p.y });
          }
        }
      }
    } else {
      p.drillSpinning = false;
      if (p.drillActive) {
        // Released LMB or overheated underground -> cleanly eject to clear air with post-breach lockout!
        p.drillActive = false;
        p.drillBreachCooldown = PHYSICS.drillBreachCooldownFrames;
        p.drillRechargeDelay = PHYSICS.drillRechargeDelayFrames;
        safeEjectFromTerrain(p, world, p.loopLayer);
        const curSpd = Math.hypot(p.vx, p.vy);
        const breachSpd = Math.min(PHYSICS.maxRollSpeed, Math.max(curSpd, PHYSICS.drillBreachBoost * 0.85));
        const bLen = Math.hypot(p.drillDirX, p.drillDirY) || 1;
        p.vx = (p.drillDirX / bLen) * breachSpd;
        p.vy = Math.min(-4.5, (p.drillDirY / bLen) * breachSpd);
        events.push({ type: "drill_breach", x: p.x, y: p.y, intensity: 0.9 });
      }
    }
  },
  ownsPhysics: (p) => p.drillActive,
  stepPhysics(p, input, world, events) {
    p.drillFuel = Math.max(0, p.drillFuel - 1);
    p.drillRechargeDelay = PHYSICS.drillRechargeDelayFrames;
    const aim = getCursorUnitDir(p, input, p.drillDirX || p.facing, p.drillDirY || 0);

    // Smooth steering underground toward cursor
    p.drillDirX += (aim.ux - p.drillDirX) * PHYSICS.drillTurnRate;
    p.drillDirY += (aim.uy - p.drillDirY) * PHYSICS.drillTurnRate;
    const dLen = Math.hypot(p.drillDirX, p.drillDirY) || 1;
    p.drillDirX /= dLen;
    p.drillDirY /= dLen;

    const swimSpd = Math.min(PHYSICS.maxRollSpeed, Math.max(PHYSICS.drillSpeed, Math.hypot(p.vx, p.vy)));
    p.vx = p.drillDirX * swimSpd;
    p.vy = p.drillDirY * swimSpd;

    // 4 sub-steps per frame so exiting ANY thin wall or hillside triggers a crisp Apex Breach cleanly!
    const subSteps = 4;
    const svx = p.vx / subSteps;
    const svy = p.vy / subSteps;
    let exitedTerrain = false;

    for (let s = 0; s < subSteps; s++) {
      let nx = p.x + svx;
      let ny = p.y + svy;

      // Never allow tunneling below world floor into abyss — curve smoothly upward!
      if (ny > 488) {
        ny = 488;
        if (p.drillDirY > -0.25) {
          p.drillDirY = -0.35;
          const nl = Math.hypot(p.drillDirX, p.drillDirY) || 1;
          p.drillDirX /= nl;
          p.drillDirY /= nl;
        }
      }

      p.x = nx;
      p.y = ny;

      if (isPointInsideSolidTerrain(p.x, p.y, world)) {
        p.drillTicksInGround++;
      } else {
        exitedTerrain = true;
        break;
      }
    }

    if (Math.abs(p.vx) > 0.2) p.facing = p.vx >= 0 ? 1 : -1;
    p.animState = "DROP_CURL";

    if (exitedTerrain) {
      // APEX BREACH! Rocket cleanly out of terrain with 20f lockout so holding LMB NEVER re-enters!
      p.drillActive = false;
      p.drillSpinning = false;
      p.drillBreachCooldown = PHYSICS.drillBreachCooldownFrames;
      p.drillRechargeDelay = PHYSICS.drillRechargeDelayFrames;
      // Push collider cleanly clear of surface lip along exit direction
      p.x += p.drillDirX * 8;
      p.y += p.drillDirY * 8;
      safeEjectFromTerrain(p, world, p.loopLayer);

      const breachSpd = Math.min(PHYSICS.maxRollSpeed, Math.max(swimSpd, PHYSICS.drillBreachBoost));
      p.vx = p.drillDirX * breachSpd;
      p.vy = p.drillDirY * breachSpd;
      p.rolling = p.speciesMode === "ROLY";
      events.push({ type: "drill_breach", x: p.x, y: p.y, intensity: 1.0 });
      return;
    }

    if (p.drillFuel <= 0) {
      p.drillActive = false;
      p.drillSpinning = false;
      p.drillBreachCooldown = PHYSICS.drillBreachCooldownFrames;
      p.drillOverheatTimer = PHYSICS.drillOverheatFrames;
      safeEjectFromTerrain(p, world, p.loopLayer);
      p.vy = -5.8;
      events.push({ type: "aux_overheat", x: p.x, y: p.y });
      events.push({ type: "drill_breach", x: p.x, y: p.y, intensity: 0.7 });
    }
  },
  cancel(p, events, world) {
    p.drillSpinning = false;
    if (p.drillActive) {
      p.drillActive = false;
      p.drillBreachCooldown = PHYSICS.drillBreachCooldownFrames;
      if (world) safeEjectFromTerrain(p, world, p.loopLayer);
      events.push({ type: "drill_breach", x: p.x, y: p.y, intensity: 0.5 });
    }
  },
  getStatus(p) {
    const overheated = p.drillOverheatTimer > 0;
    return {
      kind: "FUEL",
      ratio: p.drillFuel / PHYSICS.drillMaxFuel,
      cooldownRatio: overheated
        ? p.drillOverheatTimer / PHYSICS.drillOverheatFrames
        : p.drillBreachCooldown > 0
          ? p.drillBreachCooldown / PHYSICS.drillBreachCooldownFrames
          : 0,
      overheated,
      active: p.drillActive || p.drillSpinning,
    };
  },
};

// ============================================================================
// [7] ION THRUSTER — Dedicated Flight Physics + Clean Takeoff + Single Overburn + Overheat
// ============================================================================
const ionThrusterModule: AuxModule = {
  slot: 7,
  name: "ION THRUSTER",
  update(p, input, _world, events) {
    const canThrust = input.auxHeld && p.thrusterOverheatTimer === 0 && p.thrusterFuel > 0;

    if (canThrust) {
      const aim = getCursorUnitDir(p, input, p.facing, -0.5);
      p.thrusterActive = true;
      p.thrusterDirX = aim.ux;
      p.thrusterDirY = aim.uy;
      p.thrusterRechargeDelay = PHYSICS.thrusterRechargeDelayFrames;

      // Grounded takeoff vs smooth horizontal jet-skim (ZERO 60Hz ground re-stick stutter!)
      if (p.grounded) {
        if (aim.uy * p.gravDir < -0.22) {
          // Crisp upward liftoff with 6f takeoff grace so floor-snap never pulls you back down!
          p.grounded = false;
          p.activeChainId = null;
          p.y -= 6 * p.gravDir;
          p.thrusterTakeoffGrace = 6;
          const liftVy = -Math.max(3.6, Math.abs(aim.uy) * 5.2) * p.gravDir;
          p.vy = p.gravDir === 1 ? Math.min(p.vy, liftVy) : Math.max(p.vy, liftVy);
          p.vx += aim.ux * 1.4;
          p.crouching = false;
          p.sliding = false;
          p.rolling = false;
        } else {
          // Smooth horizontal ground jet-skimmer boost along current chain!
          const sgn = aim.ux >= 0 ? 1 : -1;
          const tDir = p.gravDir === 1 ? sgn : -sgn;
          if (Math.abs(p.groundSpeed) < PHYSICS.thrusterMaxSpeed || Math.sign(p.groundSpeed) !== tDir) {
            p.groundSpeed += tDir * PHYSICS.thrusterGroundAccel;
          }
          p.facing = sgn;

          // Burn fuel on grounded jet-skim (airborne burn happens in stepPhysics!)
          p.thrusterFuel = Math.max(0, p.thrusterFuel - 1);
          if (p.thrusterFuel === 0) {
            p.thrusterActive = false;
            p.thrusterOverheatTimer = PHYSICS.thrusterOverheatFrames;
            const nextGsp = Math.min(PHYSICS.maxRollSpeed, Math.abs(p.groundSpeed) + PHYSICS.thrusterOverburnBoost);
            p.groundSpeed = nextGsp * tDir;
            events.push({ type: "thruster_overburn", x: p.x, y: p.y, intensity: 1.0 });
            events.push({ type: "aux_overheat", x: p.x, y: p.y });
          }
        }
      }
    } else {
      p.thrusterActive = false;
    }
  },
  ownsPhysics: (p) => p.thrusterActive && !p.grounded,
  stepPhysics(p, input, _world, events) {
    // Dedicated, ultra-smooth airborne jet propulsion (never fights stepAirborne gravity/airDrag!)
    const aim = getCursorUnitDir(p, input, p.thrusterDirX || p.facing, p.thrusterDirY || -0.35);
    p.thrusterDirX = aim.ux;
    p.thrusterDirY = aim.uy;

    const prevSpd = Math.hypot(p.vx, p.vy);

    // Gentle gravity + responsive cursor jet thrust + subtle perpendicular drift stabilization
    p.vx += aim.ux * PHYSICS.thrusterAccel;
    p.vy += aim.uy * PHYSICS.thrusterAccel + PHYSICS.gravity * 0.34 * p.gravDir;

    // Damp velocity opposing the jet slightly so sharp direction changes feel crisp & locked-in
    const along = p.vx * aim.ux + p.vy * aim.uy;
    const perpX = p.vx - aim.ux * along;
    const perpY = p.vy - aim.uy * along;
    p.vx = aim.ux * along + perpX * 0.96;
    p.vy = aim.uy * along + perpY * 0.96;

    const newSpd = Math.hypot(p.vx, p.vy);
    const cap = Math.min(PHYSICS.maxRollSpeed, Math.max(PHYSICS.thrusterMaxSpeed, prevSpd));
    if (newSpd > cap && newSpd > 0.01) {
      p.vx = (p.vx / newSpd) * cap;
      p.vy = (p.vy / newSpd) * cap;
    }

    p.x += p.vx;
    p.y += p.vy;
    if (Math.abs(aim.ux) > 0.15) p.facing = aim.ux >= 0 ? 1 : -1;
    p.animState = "JUMP_RISE";

    p.thrusterFuel = Math.max(0, p.thrusterFuel - 1);
    p.thrusterRechargeDelay = PHYSICS.thrusterRechargeDelayFrames;

    // Single Overburn Pop on emptying the tank -> hard Overheat lockout (impossible to spam!)
    if (p.thrusterFuel === 0) {
      p.thrusterActive = false;
      p.thrusterOverheatTimer = PHYSICS.thrusterOverheatFrames;
      const curSpd = Math.hypot(p.vx, p.vy);
      const boostVx = p.vx + aim.ux * PHYSICS.thrusterOverburnBoost;
      const boostVy = p.vy + aim.uy * PHYSICS.thrusterOverburnBoost;
      const boostSpd = Math.hypot(boostVx, boostVy);
      const maxSpd = Math.min(PHYSICS.maxRollSpeed, Math.max(curSpd + PHYSICS.thrusterOverburnBoost, PHYSICS.thrusterMaxSpeed + 2.4));
      if (boostSpd > maxSpd && boostSpd > 0.01) {
        p.vx = (boostVx / boostSpd) * maxSpd;
        p.vy = (boostVy / boostSpd) * maxSpd;
      } else {
        p.vx = boostVx;
        p.vy = boostVy;
      }
      events.push({ type: "thruster_overburn", x: p.x, y: p.y, intensity: 1.0 });
      events.push({ type: "aux_overheat", x: p.x, y: p.y });
    }
  },
  cancel(p) {
    p.thrusterActive = false;
  },
  getStatus(p) {
    const overheated = p.thrusterOverheatTimer > 0;
    return {
      kind: "FUEL",
      ratio: p.thrusterFuel / PHYSICS.thrusterMaxFuel,
      cooldownRatio: overheated ? p.thrusterOverheatTimer / PHYSICS.thrusterOverheatFrames : 0,
      overheated,
      active: p.thrusterActive,
    };
  },
};

// ============================================================================
// [8] GYRO-SHELL (BASE SPECIES ONLY) — Core Slope Ball-Roll + Tuck-Burst CD
// ============================================================================
const gyroShellModule: AuxModule = {
  slot: 8,
  name: "GYRO-SHELL",
  update(p, input, _world, events) {
    if (p.speciesMode !== "BASE") {
      p.gyroRollActive = false;
      return;
    }
    if (p.grounded && input.auxHeld && Math.abs(p.groundSpeed) >= PHYSICS.rollEnterMinSpeed) {
      if (!p.gyroRollActive) {
        p.gyroRollActive = true;
        p.sliding = false;
        if (p.gyroCooldown === 0) {
          const sgn = Math.sign(p.groundSpeed) || (p.gravDir === 1 ? p.facing : -p.facing);
          if (Math.abs(p.groundSpeed) < PHYSICS.gyroRollMaxFlat) {
            p.groundSpeed = sgn * Math.min(PHYSICS.gyroRollMaxFlat, Math.abs(p.groundSpeed) + PHYSICS.gyroRollTuckBoost);
          }
          p.gyroCooldown = PHYSICS.gyroTuckCooldownFrames;
        }
        events.push({ type: "gyro_roll", x: p.x, y: p.y });
      }
    } else {
      p.gyroRollActive = false;
    }
  },
  ownsPhysics: () => false,
  cancel(p) {
    p.gyroRollActive = false;
  },
  getStatus(p) {
    const cd = p.gyroCooldown / PHYSICS.gyroTuckCooldownFrames;
    return {
      kind: "COOLDOWN",
      ratio: Math.max(0, 1 - cd),
      cooldownRatio: cd,
      active: p.gyroRollActive,
    };
  },
};

// ============================================================================
// PLUG-IN REGISTRY & DISPATCHER
// ============================================================================
export const AUX_MODULES: Record<AuxSlot, AuxModule> = {
  1: grappleModule,
  2: gliderModule,
  3: antigravModule,
  4: phaseBlinkModule,
  5: recoilPogoModule,
  6: subDrillModule,
  7: ionThrusterModule,
  8: gyroShellModule,
};

export function getAuxName(slot: AuxSlot): string {
  return AUX_MODULES[slot].name;
}

export function getAuxResourceStatus(p: PlayerState, slot: AuxSlot): AuxResourceStatus {
  return AUX_MODULES[slot].getStatus(p);
}

export function getActiveAuxStatus(p: PlayerState): AuxResourceStatus {
  return AUX_MODULES[p.activeAux].getStatus(p);
}

export function getActiveAuxGauge(p: PlayerState): number | null {
  return AUX_MODULES[p.activeAux].getStatus(p).ratio;
}

export function cancelAllAux(p: PlayerState, events: AuxEvent[], world?: GymWorld): void {
  AUX_MODULES[p.activeAux].cancel(p, events, world);
  p.grappleActive = false;
  p.grappleShot = null;
  p.grappleTarget = null;
  p.glideActive = false;
  p.glideBraking = false;
  p.zeroGActive = false;
  p.blinkActive = false;
  p.drillActive = false;
  p.drillSpinning = false;
  p.thrusterActive = false;
  p.gyroRollActive = false;
}

export function activeAuxOwnsPhysics(p: PlayerState): boolean {
  return AUX_MODULES[p.activeAux].ownsPhysics(p);
}

export function stepActiveAuxPhysics(
  p: PlayerState,
  input: InputSnapshot,
  world: GymWorld,
  events: AuxEvent[]
): void {
  AUX_MODULES[p.activeAux].stepPhysics?.(p, input, world, events);
}

function tickAllAuxResources(p: PlayerState): void {
  // Snap cooldowns & lockouts
  if (p.grappleCooldown > 0) p.grappleCooldown--;
  if (p.antigravCooldown > 0) p.antigravCooldown--;
  if (p.blinkCooldown > 0) p.blinkCooldown--;
  if (p.blinkGraceTimer > 0) p.blinkGraceTimer--;
  if (p.pogoCooldown > 0) p.pogoCooldown--;
  if (p.pogoFlashTimer > 0) p.pogoFlashTimer--;
  if (p.drillBreachCooldown > 0) p.drillBreachCooldown--;
  if (p.thrusterTakeoffGrace > 0) p.thrusterTakeoffGrace--;
  if (p.gyroCooldown > 0) p.gyroCooldown--;

  // [1] Grapple Charge Recharge (1.5x faster on ground)
  if (!p.grappleActive && p.grappleCharges < PHYSICS.grappleMaxCharges) {
    p.grappleRechargeTimer += p.grounded ? 1.5 : 1.0;
    if (p.grappleRechargeTimer >= PHYSICS.grappleChargeRechargeFrames) {
      p.grappleCharges = Math.min(PHYSICS.grappleMaxCharges, p.grappleCharges + 1);
      p.grappleRechargeTimer = p.grappleCharges >= PHYSICS.grappleMaxCharges ? 0 : p.grappleRechargeTimer - PHYSICS.grappleChargeRechargeFrames;
    }
  } else if (p.grappleCharges >= PHYSICS.grappleMaxCharges) {
    p.grappleRechargeTimer = 0;
  }

  // [2] Glider Wing Stamina & Overheat
  if (p.glideOverheatTimer > 0) {
    p.glideOverheatTimer--;
    const coolTarget = PHYSICS.glideMaxStamina * 0.48;
    p.glideStamina = Math.min(coolTarget, p.glideStamina + coolTarget / PHYSICS.glideOverheatFrames);
  } else if (!p.glideActive) {
    const rate = p.grounded ? PHYSICS.glideGroundRecharge : PHYSICS.glideAirRecharge;
    p.glideStamina = Math.min(PHYSICS.glideMaxStamina, p.glideStamina + rate);
  }

  // [3] Antigrav Air Flips + Zero-G Fuel & Overheat
  if (!p.grounded && p.antigravFlips < PHYSICS.antigravMaxFlips) {
    p.antigravFlipRechargeTimer++;
    if (p.antigravFlipRechargeTimer >= PHYSICS.antigravFlipRechargeFrames) {
      p.antigravFlips = Math.min(PHYSICS.antigravMaxFlips, p.antigravFlips + 1);
      p.antigravFlipRechargeTimer = 0;
    }
  }
  if (p.antigravOverheatTimer > 0) {
    p.antigravOverheatTimer--;
    const coolTarget = PHYSICS.antigravZeroGMaxFuel * 0.5;
    p.antigravFuel = Math.min(coolTarget, p.antigravFuel + coolTarget / PHYSICS.antigravOverheatFrames);
  } else if (!p.zeroGActive) {
    if (p.antigravRechargeDelay > 0) {
      p.antigravRechargeDelay--;
    } else {
      const rate = p.grounded ? PHYSICS.antigravZeroGRecharge : 0.45;
      p.antigravFuel = Math.min(PHYSICS.antigravZeroGMaxFuel, p.antigravFuel + rate);
    }
  }

  // [4] Phase-Blink Charge Recharge
  if (!p.blinkActive && p.blinkCharges < PHYSICS.blinkMaxCharges) {
    p.blinkRechargeTimer += p.grounded ? 1.25 : 1.0;
    if (p.blinkRechargeTimer >= PHYSICS.blinkChargeRechargeFrames) {
      p.blinkCharges = Math.min(PHYSICS.blinkMaxCharges, p.blinkCharges + 1);
      p.blinkRechargeTimer = p.blinkCharges >= PHYSICS.blinkMaxCharges ? 0 : p.blinkRechargeTimer - PHYSICS.blinkChargeRechargeFrames;
    }
  } else if (p.blinkCharges >= PHYSICS.blinkMaxCharges) {
    p.blinkRechargeTimer = 0;
  }

  // [5] Piston Lance Kinetic Shell Reload (1.5x faster on ground)
  if (p.pogoCharges < PHYSICS.pogoMaxCharges) {
    p.pogoRechargeTimer += p.grounded ? 1.5 : 1.0;
    if (p.pogoRechargeTimer >= PHYSICS.pogoChargeRechargeFrames) {
      p.pogoCharges = Math.min(PHYSICS.pogoMaxCharges, p.pogoCharges + 1);
      p.pogoRechargeTimer = p.pogoCharges >= PHYSICS.pogoMaxCharges ? 0 : p.pogoRechargeTimer - PHYSICS.pogoChargeRechargeFrames;
    }
  } else {
    p.pogoRechargeTimer = 0;
  }

  // [6] Chitin Drill Fuel & Overheat
  if (p.drillOverheatTimer > 0) {
    p.drillOverheatTimer--;
    const coolTarget = PHYSICS.drillMaxFuel * 0.5;
    p.drillFuel = Math.min(coolTarget, p.drillFuel + coolTarget / PHYSICS.drillOverheatFrames);
  } else if (!p.drillActive && !p.drillSpinning) {
    if (p.drillRechargeDelay > 0) {
      p.drillRechargeDelay--;
    } else {
      p.drillFuel = Math.min(PHYSICS.drillMaxFuel, p.drillFuel + PHYSICS.drillFuelRecharge);
    }
  }

  // [7] Ion Thruster Fuel & Overheat
  if (p.thrusterOverheatTimer > 0) {
    p.thrusterOverheatTimer--;
    const coolTarget = PHYSICS.thrusterMaxFuel * 0.5;
    p.thrusterFuel = Math.min(coolTarget, p.thrusterFuel + coolTarget / PHYSICS.thrusterOverheatFrames);
  } else if (!p.thrusterActive) {
    if (p.thrusterRechargeDelay > 0) {
      p.thrusterRechargeDelay--;
    } else {
      const rate = p.grounded ? PHYSICS.thrusterGroundRecharge : PHYSICS.thrusterAirRecharge;
      p.thrusterFuel = Math.min(PHYSICS.thrusterMaxFuel, p.thrusterFuel + rate);
    }
  }
}

export function updateAuxMobility(
  p: PlayerState,
  input: InputSnapshot,
  world: GymWorld
): AuxEvent[] {
  const events: AuxEvent[] = [];

  tickAllAuxResources(p);

  // Enforce No-Duplicate Loot Rule: ROLY has slots 1..7, BASE has slots 1..8
  const maxSlot = p.speciesMode === "ROLY" ? 7 : 8;
  if (p.activeAux > maxSlot) {
    AUX_MODULES[p.activeAux].cancel(p, events, world);
    p.activeAux = 1;
  }

  // Switch active Aux slot cleanly (passing world so underground drill safely ejects!)
  if (input.selectAux !== null && input.selectAux <= maxSlot && input.selectAux !== p.activeAux) {
    AUX_MODULES[p.activeAux].cancel(p, events, world);
    p.grapplePreview = null;
    p.auxBufferTimer = 0;
    p.activeAux = input.selectAux;
  }

  // Dispatch to active plug-in module!
  AUX_MODULES[p.activeAux].update(p, input, world, events);

  return events;
}
