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
    | "gyro_roll";
  x?: number;
  y?: number;
  intensity?: number;
}

export interface AuxModule {
  slot: AuxSlot;
  name: string;
  update(p: PlayerState, input: InputSnapshot, world: GymWorld, events: AuxEvent[]): void;
  ownsPhysics(p: PlayerState): boolean;
  stepPhysics?(p: PlayerState, input: InputSnapshot, world: GymWorld, events: AuxEvent[]): void;
  cancel(p: PlayerState, events: AuxEvent[]): void;
  getGaugeRatio(p: PlayerState): number | null;
}

function getCursorUnitDir(p: PlayerState, input: InputSnapshot, fallbackX: number, fallbackY: number): { ux: number; uy: number } {
  if (input.hasMouse) {
    const dx = input.mouseWorldX - p.x;
    const dy = input.mouseWorldY - p.y;
    const len = Math.hypot(dx, dy);
    if (len > 4) return { ux: dx / len, uy: dy / len };
  }
  const fl = Math.hypot(fallbackX, fallbackY) || 1;
  return { ux: fallbackX / fl, uy: fallbackY / fl };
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
  }

  return { type: "grapple_release" };
}

function latchGrappleHit(p: PlayerState, hit: { x: number; y: number; dist: number; kind: "surface" | "anchor"; anchorId?: string }, events: AuxEvent[]): void {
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
  p.grounded = false;
  p.activeChainId = null;
  p.glideActive = false;
  p.zeroGActive = false;
  p.drillActive = false;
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
// [1] PULSE GRAPPLE — Always-Fire Projectile Hook (SWING overhead / ZIP ground)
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

    // ALWAYS fire physical projectile hook on LMB press — even into open sky!
    let justLatched = false;
    if (!p.grappleActive && !p.grappleShot && input.auxPressed && p.grappleCooldown === 0) {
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
        // Early release retracts cleanly unless already latched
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
        // RETRACTING smoothly back to player emitter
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
  getGaugeRatio(p) {
    if (p.grappleCooldown > 0) return Math.max(0, 1 - p.grappleCooldown / PHYSICS.grappleCooldownFrames);
    return null;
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
// [2] CHITIN GLIDER — Mouse-Pitch Dive-Charge -> Swoop-Snap + Air-Brake Flare
// ============================================================================
const gliderModule: AuxModule = {
  slot: 2,
  name: "CHITIN GLIDER",
  update(p, input, _world, events) {
    if (!p.grounded && input.auxHeld) {
      if (!p.glideActive) {
        p.glideActive = true;
        p.glideBraking = false;
        p.glideDiveCharge = 0;
        p.grappleActive = false;
        p.zeroGActive = false;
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
  getGaugeRatio(p) {
    return p.glideActive || p.glideDiveCharge > 0.02 ? p.glideDiveCharge : null;
  },
};

export function stepGlidePhysics(p: PlayerState, input: InputSnapshot, events?: AuxEvent[]): void {
  const moveDir = (input.right ? 1 : 0) - (input.left ? 1 : 0);

  // Air-Brake Flare: aiming mouse cleanly BEHIND travel direction flares wings to stall & dodge!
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
    p.vx = p.glideDir * p.glideSpeed * 0.72;
    p.vy = p.vy * 0.8 + 0.14; // gentle flare hang!
    p.x += p.vx;
    p.y += p.vy;
    p.animState = "GLIDE_SWOOP";
    return;
  }

  // Swoop-Snap: pulling sharply UP after building Dive-Charge launches into an exhilarating climb arc!
  if (targetPitch < -0.15 && p.glideDiveCharge >= PHYSICS.glideSwoopSnapThreshold) {
    const charge = p.glideDiveCharge;
    p.glideDiveCharge = 0;
    p.glideSpeed = Math.min(PHYSICS.maxRollSpeed, p.glideSpeed + charge * 2.0);
    p.glidePitch = Math.min(p.glidePitch, -0.45 - charge * 0.22);
    p.vy -= PHYSICS.glideSwoopSnapLift * charge;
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
    }
  } else {
    p.glideSpeed += sinP * PHYSICS.glideClimbSpeedCost;
    p.glideDiveCharge = Math.max(0, p.glideDiveCharge - 0.015);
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
}

// ============================================================================
// [3] MAG-FLUX CORE (ANTIGRAV) — Tap = Instant Flux Flip, Hold = Zero-G Lock
// ============================================================================
function performAntigravFlip(p: PlayerState, input: InputSnapshot, events: AuxEvent[]): void {
  const newGrav: 1 | -1 = p.gravDir === 1 ? -1 : 1;
  const keepRoll = p.speciesMode === "ROLY" && (p.rolling || input.down);
  p.gravDir = newGrav;
  p.antigravCooldown = PHYSICS.antigravCooldownFrames;
  p.antigravFlashTimer = 18;
  p.zeroGActive = false;

  if (p.grounded) {
    p.grounded = false;
    p.activeChainId = null;
    p.y += newGrav * 5;
    p.vy = newGrav * PHYSICS.antigravFlipImpulse;
  } else {
    // Crisp Flux Impulse: cancels old fall velocity immediately into a punchy flip burst!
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
  events.push({ type: "antigrav_flip", x: p.x, y: p.y });
}

const antigravModule: AuxModule = {
  slot: 3,
  name: "MAG-FLUX CORE",
  update(p, input, _world, events) {
    // Recharge Zero-G flux gauge
    if (!p.zeroGActive) {
      const rate = p.grounded ? PHYSICS.antigravZeroGRecharge : 0.25;
      p.antigravFuel = Math.min(PHYSICS.antigravZeroGMaxFuel, p.antigravFuel + rate);
    }

    if (p.grounded) {
      p.antigravHoldTimer = 0;
      if (p.zeroGActive) {
        p.zeroGActive = false;
        events.push({ type: "zero_g_end", x: p.x, y: p.y });
      }
      // On ground: LMB press immediately flips gravity!
      if (input.auxPressed && p.antigravCooldown === 0) {
        performAntigravFlip(p, input, events);
      }
      return;
    }

    // Airborne: Tap (<= 8 frames) = Instant Flux Flip; Hold (> 8 frames) = Zero-G Velocity Lock!
    if (input.auxPressed) {
      if (!input.auxHeld && p.antigravCooldown === 0) {
        // Synthetic 1-tick tap (tests / rapid clicks) -> immediate Flux Flip!
        performAntigravFlip(p, input, events);
        return;
      }
      p.antigravHoldTimer = 1;
    } else if (input.auxHeld && p.antigravHoldTimer > 0) {
      p.antigravHoldTimer++;
      if (p.antigravHoldTimer >= PHYSICS.antigravHoldDelayFrames && !p.zeroGActive && p.antigravFuel > 4) {
        p.zeroGActive = true;
        p.diveCurling = false;
        p.wallSliding = false;
        events.push({ type: "zero_g_start", x: p.x, y: p.y });
      }
    }

    if (input.auxReleased || !input.auxHeld) {
      if (p.zeroGActive) {
        p.zeroGActive = false;
        events.push({ type: "zero_g_end", x: p.x, y: p.y });
      } else if (p.antigravHoldTimer > 0 && p.antigravHoldTimer < PHYSICS.antigravHoldDelayFrames && p.antigravCooldown === 0) {
        performAntigravFlip(p, input, events);
      }
      p.antigravHoldTimer = 0;
    }
  },
  ownsPhysics: (p) => p.zeroGActive,
  stepPhysics(p, input, _world, events) {
    // Pure Zero-G Velocity Lock: ZERO gravity, ZERO drag, subtle cursor micro-steering!
    p.antigravFuel = Math.max(0, p.antigravFuel - 1);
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
      events.push({ type: "zero_g_end", x: p.x, y: p.y });
    }
  },
  cancel(p, events) {
    p.antigravHoldTimer = 0;
    if (p.zeroGActive) {
      p.zeroGActive = false;
      events.push({ type: "zero_g_end", x: p.x, y: p.y });
    }
  },
  getGaugeRatio: (p) => p.antigravFuel / PHYSICS.antigravZeroGMaxFuel,
};

// ============================================================================
// [4] PHASE THORAX (PHASE-BLINK) — 360° Blink, Ghost Barriers, Slope Wave-Dash
// ============================================================================
const phaseBlinkModule: AuxModule = {
  slot: 4,
  name: "PHASE THORAX",
  update(p, input, _world, events) {
    if (input.auxPressed && p.blinkCooldown === 0 && !p.blinkActive) {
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
      p.blinkCooldown = PHYSICS.blinkCooldownFrames;

      p.grounded = false;
      p.activeChainId = null;
      p.crouching = false;
      p.wallSliding = false;
      p.diveCurling = false;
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
      // Ghost CLEANLY through Destructible Barriers (never checked here!),
      // but stop safely before clipping inside permanent solid rock!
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
    p.animState = "MACH";

    // Wave-Dash detection! Diagonal downward blink into floor/slope -> Tier 3 Hyper-Speed + reduced cooldown!
    if (hitSolid && p.blinkDirY > 0.22 && Math.abs(p.blinkDirX) > 0.22) {
      const hSign = p.blinkDirX >= 0 ? 1 : -1;
      const waveSpd = Math.min(PHYSICS.maxRollSpeed, Math.max(p.blinkEntrySpeed + 1.8, PHYSICS.blinkWaveDashSpeed));
      p.blinkActive = false;
      p.blinkTimer = 0;
      p.blinkCooldown = Math.min(p.blinkCooldown, PHYSICS.blinkWaveDashCooldown);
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
        // Gentle bounce out so player never ends glued to a solid wall
        p.x -= p.blinkDirX * 2;
        p.y -= p.blinkDirY * 2;
      }
    }
  },
  cancel(p) {
    p.blinkActive = false;
    p.blinkTimer = 0;
  },
  getGaugeRatio: (p) => Math.max(0, 1 - p.blinkCooldown / PHYSICS.blinkCooldownFrames),
};

// ============================================================================
// [5] PISTON LANCE (RECOIL-POGO) — Blast Opposite Cursor + Surface Super-Pogo
// ============================================================================
const recoilPogoModule: AuxModule = {
  slot: 5,
  name: "PISTON LANCE",
  update(p, input, world, events) {
    if (input.auxPressed && p.pogoCooldown === 0) {
      // Aim cursor -> blast strictly OPPOSITE! (Aim down-left -> rocket up-right!)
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

      // Preserve momentum if blasting in a compatible direction, otherwise crisp redirect!
      const along = p.vx * bx + p.vy * by;
      const finalSpd = Math.min(PHYSICS.maxRollSpeed, Math.max(power, along + power * 0.55));
      p.vx = bx * finalSpd;
      p.vy = by * finalSpd;
      p.groundSpeed = finalSpd;
      if (Math.abs(bx) > 0.12) p.facing = bx >= 0 ? 1 : -1;

      p.grounded = false;
      p.activeChainId = null;
      p.crouching = false;
      p.sliding = false;
      p.diveCurling = false;
      p.wallSliding = false;
      p.inJumpCurl = false;
      p.airJumpReleasedOnce = true;
      p.pogoFlashTimer = 12;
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
  getGaugeRatio: (p) => Math.max(0, 1 - p.pogoCooldown / PHYSICS.pogoCooldownFrames),
};

// ============================================================================
// [6] CHITIN DRILL (SUB-DRILL) — Terrain Swim + Hyper-Speed Breach + Barrier Shrapnel
// ============================================================================
function safeEjectFromTerrain(p: PlayerState, world: GymWorld, loopLayer: 0 | 1): void {
  if (!isPointInsideSolidTerrain(p.x, p.y, world)) return;
  const near = findNearestSurface(p.x, p.y, 180, world, loopLayer, undefined, true);
  if (near) {
    const candX = near.x + near.nx * (PHYSICS.standRadius + 2);
    const candY = near.y + near.ny * (PHYSICS.standRadius + 2);
    if (!isPointInsideSolidTerrain(candX, candY, world)) {
      p.x = candX;
      p.y = candY;
      return;
    }
  }
  // Guaranteed fallback: scan straight up in 6px increments until clear air
  for (let step = 1; step <= 48; step++) {
    const testY = p.y - step * 6;
    if (!isPointInsideSolidTerrain(p.x, testY, world)) {
      p.y = testY - PHYSICS.standRadius;
      return;
    }
  }
}

const subDrillModule: AuxModule = {
  slot: 6,
  name: "CHITIN DRILL",
  update(p, input, world, events) {
    if (!p.drillActive && !p.drillSpinning) {
      p.drillFuel = Math.min(PHYSICS.drillMaxFuel, p.drillFuel + PHYSICS.drillFuelRecharge);
    }

    if (input.auxHeld && p.drillFuel > 2) {
      const aim = getCursorUnitDir(p, input, p.facing, 0.5);
      // Spin nosecone while holding LMB (so you can drill straight through aerial/ground Destructible Barriers too!)
      p.drillSpinning = true;
      p.drillDirX = aim.ux;
      p.drillDirY = aim.uy;

      if (!p.drillActive) {
        p.drillFuel = Math.max(0, p.drillFuel - 0.35);
        // Gentle forward drill-nose lunge when spinning so drilling into vertical walls or aerial barriers feels punchy!
        if (!p.grounded) {
          p.vx += aim.ux * 0.24;
          p.vy += aim.uy * 0.24;
        }
        // Check if player is touching/aiming into solid terrain to dive underground!
        const probeX = p.x + aim.ux * PHYSICS.drillEntryReach;
        const probeY = p.y + aim.uy * PHYSICS.drillEntryReach;
        const nearSolid =
          isPointInsideSolidTerrain(probeX, probeY, world) ||
          (p.grounded && aim.uy > 0.25) ||
          (p.wallSliding && aim.ux * p.wallNormalX < -0.2);

        if (nearSolid && p.drillFuel > 8) {
          p.drillActive = true;
          p.drillTicksInGround = 0;
          const entrySpd = Math.min(PHYSICS.maxRollSpeed, Math.max(PHYSICS.drillSpeed, Math.hypot(p.vx, p.vy)));
          p.drillDirX = aim.ux;
          p.drillDirY = aim.uy;
          p.vx = aim.ux * entrySpd;
          p.vy = aim.uy * entrySpd;
          p.x = probeX;
          p.y = probeY;
          p.grounded = false;
          p.activeChainId = null;
          p.crouching = false;
          p.sliding = false;
          p.wallSliding = false;
          p.rolling = true;
          events.push({ type: "drill_enter", x: p.x, y: p.y });
        }
      }
    } else {
      p.drillSpinning = false;
      if (p.drillActive) {
        // Player released LMB or ran out of fuel underground -> safely breach out into open air!
        p.drillActive = false;
        safeEjectFromTerrain(p, world, p.loopLayer);
        const curSpd = Math.hypot(p.vx, p.vy);
        const breachSpd = Math.min(PHYSICS.maxRollSpeed, Math.max(curSpd, PHYSICS.drillBreachBoost * 0.85));
        const bLen = Math.hypot(p.drillDirX, p.drillDirY) || 1;
        p.vx = (p.drillDirX / bLen) * breachSpd;
        p.vy = Math.min(-4.2, (p.drillDirY / bLen) * breachSpd);
        events.push({ type: "drill_breach", x: p.x, y: p.y, intensity: 0.9 });
      }
    }
  },
  ownsPhysics: (p) => p.drillActive,
  stepPhysics(p, input, world, events) {
    p.drillFuel = Math.max(0, p.drillFuel - 1);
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
    p.x += p.vx;
    p.y += p.vy;

    // Keep safely within world vertical bounds so player never tunnels into the abyss!
    if (p.y > 492) {
      p.y = 492;
      if (p.drillDirY > 0) p.drillDirY = -0.35;
    }

    if (Math.abs(p.vx) > 0.2) p.facing = p.vx >= 0 ? 1 : -1;
    p.animState = "DROP_CURL";

    const inside = isPointInsideSolidTerrain(p.x, p.y, world);
    if (inside) {
      p.drillTicksInGround++;
    } else if (p.drillTicksInGround >= 2) {
      // APEX BREACH! Rocket out of solid terrain at Hyper-Speed!
      p.drillActive = false;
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
      safeEjectFromTerrain(p, world, p.loopLayer);
      p.vy = -5.8;
      events.push({ type: "drill_breach", x: p.x, y: p.y, intensity: 0.7 });
    }
  },
  cancel(p, events) {
    p.drillSpinning = false;
    if (p.drillActive) {
      p.drillActive = false;
      events.push({ type: "drill_breach", x: p.x, y: p.y, intensity: 0.5 });
    }
  },
  getGaugeRatio: (p) => p.drillFuel / PHYSICS.drillMaxFuel,
};

// ============================================================================
// [7] ION THRUSTER — Active Cursor Fuel Propulsion + Overburn Pop
// ============================================================================
const ionThrusterModule: AuxModule = {
  slot: 7,
  name: "ION THRUSTER",
  update(p, input, _world, events) {
    if (input.auxHeld && p.thrusterFuel > 0) {
      const aim = getCursorUnitDir(p, input, p.facing, -0.5);
      p.thrusterActive = true;
      p.thrusterDirX = aim.ux;
      p.thrusterDirY = aim.uy;

      // Lift cleanly off ground if thrusting upward or away from surface!
      if (p.grounded && aim.uy * p.gravDir < -0.15) {
        p.grounded = false;
        p.activeChainId = null;
        p.y -= 4 * p.gravDir;
      }

      if (p.grounded) {
        const sgn = aim.ux >= 0 ? 1 : -1;
        const tDir = p.gravDir === 1 ? sgn : -sgn;
        if (Math.abs(p.groundSpeed) < PHYSICS.thrusterMaxSpeed || Math.sign(p.groundSpeed) !== tDir) {
          p.groundSpeed += tDir * PHYSICS.thrusterAccel;
        }
        p.facing = sgn;
      } else {
        const prevSpd = Math.hypot(p.vx, p.vy);
        p.vx += aim.ux * PHYSICS.thrusterAccel;
        p.vy += aim.uy * PHYSICS.thrusterAccel - PHYSICS.gravity * 0.72 * p.gravDir;
        const newSpd = Math.hypot(p.vx, p.vy);
        const cap = Math.max(PHYSICS.thrusterMaxSpeed, prevSpd);
        if (newSpd > cap) {
          p.vx = (p.vx / newSpd) * cap;
          p.vy = (p.vy / newSpd) * cap;
        }
        if (Math.abs(aim.ux) > 0.15) p.facing = aim.ux >= 0 ? 1 : -1;
      }

      p.thrusterFuel = Math.max(0, p.thrusterFuel - 1);
      // Overburn Pop on emptying the tank!
      if (p.thrusterFuel === 0) {
        p.thrusterActive = false;
        if (p.grounded) {
          const sgn = aim.ux >= 0 ? 1 : -1;
          p.groundSpeed += (p.gravDir === 1 ? sgn : -sgn) * PHYSICS.thrusterOverburnBoost;
        } else {
          p.vx += aim.ux * PHYSICS.thrusterOverburnBoost;
          p.vy += aim.uy * PHYSICS.thrusterOverburnBoost;
        }
        events.push({ type: "thruster_overburn", x: p.x, y: p.y, intensity: 1.0 });
      }
    } else {
      p.thrusterActive = false;
      const recharge = p.grounded ? PHYSICS.thrusterGroundRecharge : PHYSICS.thrusterAirRecharge;
      p.thrusterFuel = Math.min(PHYSICS.thrusterMaxFuel, p.thrusterFuel + recharge);
    }
  },
  ownsPhysics: () => false,
  cancel(p) {
    p.thrusterActive = false;
  },
  getGaugeRatio: (p) => p.thrusterFuel / PHYSICS.thrusterMaxFuel,
};

// ============================================================================
// [8] GYRO-SHELL (BASE SPECIES ONLY) — Core Slope-Conserving Ball-Roll
// ============================================================================
const gyroShellModule: AuxModule = {
  slot: 8,
  name: "GYRO-SHELL",
  update(p, input, _world, events) {
    // Only available in BASE mode (ROLY already owns the full Ball tech tree!)
    if (p.speciesMode !== "BASE") {
      p.gyroRollActive = false;
      return;
    }
    if (p.grounded && input.auxHeld && Math.abs(p.groundSpeed) >= PHYSICS.rollEnterMinSpeed) {
      if (!p.gyroRollActive) {
        p.gyroRollActive = true;
        p.sliding = false;
        // Core Tuck-Burst (modest compared to ROLY; NO Spin-Rev, Drop-Curl, Dive-Curl, or Wall-Ricochet!)
        const sgn = Math.sign(p.groundSpeed) || (p.gravDir === 1 ? p.facing : -p.facing);
        if (Math.abs(p.groundSpeed) < PHYSICS.gyroRollMaxFlat) {
          p.groundSpeed = sgn * Math.min(PHYSICS.gyroRollMaxFlat, Math.abs(p.groundSpeed) + PHYSICS.gyroRollTuckBoost);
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
  getGaugeRatio: () => null,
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

export function getActiveAuxGauge(p: PlayerState): number | null {
  return AUX_MODULES[p.activeAux].getGaugeRatio(p);
}

export function cancelAllAux(p: PlayerState, events: AuxEvent[]): void {
  AUX_MODULES[p.activeAux].cancel(p, events);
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

export function updateAuxMobility(
  p: PlayerState,
  input: InputSnapshot,
  world: GymWorld
): AuxEvent[] {
  const events: AuxEvent[] = [];

  // Tick shared Aux timers & passive fuel recharges when not equipped
  if (p.grappleCooldown > 0) p.grappleCooldown--;
  if (p.antigravCooldown > 0) p.antigravCooldown--;
  if (p.blinkCooldown > 0) p.blinkCooldown--;
  if (p.blinkGraceTimer > 0) p.blinkGraceTimer--;
  if (p.pogoCooldown > 0) p.pogoCooldown--;
  if (p.pogoFlashTimer > 0) p.pogoFlashTimer--;

  if (p.activeAux !== 3 && !p.zeroGActive) {
    p.antigravFuel = Math.min(PHYSICS.antigravZeroGMaxFuel, p.antigravFuel + 0.6);
  }
  if (p.activeAux !== 6 && !p.drillActive) {
    p.drillFuel = Math.min(PHYSICS.drillMaxFuel, p.drillFuel + 0.8);
  }
  if (p.activeAux !== 7 && !p.thrusterActive) {
    p.thrusterFuel = Math.min(PHYSICS.thrusterMaxFuel, p.thrusterFuel + 0.8);
  }

  // Enforce No-Duplicate Loot Rule: ROLY has slots 1..7, BASE has slots 1..8
  const maxSlot = p.speciesMode === "ROLY" ? 7 : 8;
  if (p.activeAux > maxSlot) {
    AUX_MODULES[p.activeAux].cancel(p, events);
    p.activeAux = 1;
  }

  // Switch active Aux slot cleanly
  if (input.selectAux !== null && input.selectAux <= maxSlot && input.selectAux !== p.activeAux) {
    AUX_MODULES[p.activeAux].cancel(p, events);
    p.grapplePreview = null;
    p.activeAux = input.selectAux;
  }

  // Dispatch to active plug-in module!
  AUX_MODULES[p.activeAux].update(p, input, world, events);

  return events;
}
