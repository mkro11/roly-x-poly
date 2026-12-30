import { AnimatedSprite, Container, Graphics, Sprite, Spritesheet } from "pixi.js";
import { PHYSICS } from "../constants";
import type { InputSnapshot } from "../input";
import type { AnimState, PlayerState, SimEvent } from "../sim/player";

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: number;
}

interface Afterimage {
  sprite: Sprite;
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

export class PlayerRenderer {
  public readonly container = new Container();
  private readonly afterimageLayer = new Container();
  private readonly tetherGfx = new Graphics();
  private readonly fxGfx = new Graphics();
  private readonly sprite: AnimatedSprite;
  private readonly sheet: Spritesheet;
  private currentAnim = "idle";
  private particles: Particle[] = [];
  private afterimages: Afterimage[] = [];

  constructor(sheet: Spritesheet) {
    this.sheet = sheet;
    const idleFrames = sheet.animations["idle"];
    this.sprite = new AnimatedSprite(idleFrames);
    this.sprite.anchor.set(32 / 64, 46 / 48);
    this.sprite.animationSpeed = 0.1;
    this.sprite.play();

    this.container.addChild(this.afterimageLayer);
    this.container.addChild(this.tetherGfx);
    this.container.addChild(this.sprite);
    this.container.addChild(this.fxGfx);
  }

  private spawnBurst(x: number, y: number, count: number, color: number, spread: number, upBias = 0): void {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.5 + Math.random() * spread;
      this.particles.push({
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
  }

  handleEvents(events: SimEvent[]): void {
    for (const ev of events) {
      switch (ev.type) {
        case "skid":
          this.spawnBurst(ev.x, ev.y + 12, 2, 0xc4d4ee, 0.8, 0.4);
          break;
        case "slide":
          this.spawnBurst(ev.x, ev.y + 12, 2, 0xffd666, 1.1, 0.5);
          break;
        case "wall_slide":
          this.spawnBurst(ev.x, ev.y + 6, 2, 0xfff2b2, 0.8, 0.7);
          break;
        case "wall_jump":
          this.spawnBurst(ev.x, ev.y, 7, 0x6cf2ff, 2.2, 0.4);
          break;
        case "wall_ricochet":
          this.spawnBurst(ev.x, ev.y, 11, 0xffd666, 3.0, 0.3);
          break;
        case "dive_curl":
          this.spawnBurst(ev.x, ev.y - 6, 6, 0x6cf2ff, 2.0, -0.5);
          break;
        case "shell_bounce":
          this.spawnBurst(ev.x, ev.y + 12, 9, 0xfff2b2, 2.4, 0.9);
          break;
        case "spring":
          this.spawnBurst(ev.x, ev.y, 10, 0xff9a3c, 2.8, 0.8);
          break;
        case "launch_ring":
          this.spawnBurst(ev.x, ev.y, 14, 0x6cf2ff, 3.4, 0.2);
          break;
        case "boost_pad":
          this.spawnBurst(ev.x, ev.y, 9, 0xffd666, 2.6, 0.3);
          break;
        case "hoop_boost":
          this.spawnBurst(ev.x, ev.y, 9, 0xfff2b2, 2.5, 0);
          break;
        case "clean_catch":
          this.spawnBurst(ev.x, ev.y + 12, 8, 0xfff2b2, 2.4, 0.7);
          break;
        case "grapple_fire":
          this.spawnBurst(ev.x, ev.y, 3, 0x6cf2ff, 1.4, 0);
          break;
        case "grapple_miss":
          this.spawnBurst(ev.x, ev.y, 3, 0xa6d4ff, 1.1, 0);
          break;
        case "glide_swoop_snap":
          this.spawnBurst(ev.x, ev.y, 10, 0x6cf2ff, 2.8, 0.5);
          break;
        case "zero_g_start":
          this.spawnBurst(ev.x, ev.y, 8, 0xc4ffff, 2.2, 0);
          break;
        case "blink":
          this.spawnBurst(ev.x, ev.y, 9, 0xc48cff, 2.6, 0);
          break;
        case "blink_wavedash":
          this.spawnBurst(ev.x, ev.y + 10, 12, 0x6cf2ff, 3.2, 0.4);
          break;
        case "pogo_blast":
          this.spawnBurst(ev.x, ev.y, 9, 0xff9a3c, 2.6, 0);
          break;
        case "pogo_super":
          this.spawnBurst(ev.x, ev.y, 14, 0xfff2b2, 3.4, 0.2);
          break;
        case "drill_enter":
          this.spawnBurst(ev.x, ev.y, 10, 0xe8ac3e, 2.5, 0.5);
          break;
        case "drill_breach":
          this.spawnBurst(ev.x, ev.y, 14, 0xffd666, 3.4, 0.8);
          break;
        case "thruster_overburn":
          this.spawnBurst(ev.x, ev.y, 14, 0xff6b3d, 3.4, 0);
          break;
        case "barrier_phase":
          this.spawnBurst(ev.x, ev.y, 7, 0xc48cff, 2.0, 0);
          break;
        case "barrier_roll_smash":
          this.spawnBurst(ev.x, ev.y, 14, 0xffd666, 3.2, 0.4);
          break;
        case "barrier_drill_shatter":
          this.spawnBurst(ev.x, ev.y, 18, 0x6cf2ff, 3.8, 0.5);
          break;
        case "spin_rev_charge":
          this.spawnBurst(ev.x, ev.y + 12, 4, 0xffd666, 1.5, 0.8);
          break;
        case "spin_rev_release":
          this.spawnBurst(ev.x, ev.y + 12, 8, 0x6cf2ff, 2.5, 0.6);
          break;
        case "drop_curl_charge":
          this.spawnBurst(ev.x, ev.y, 6, 0x6cf2ff, 2.0, 0);
          break;
        case "drop_curl_release":
          this.spawnBurst(ev.x, ev.y + 12, 10, 0xc4ffff, 2.8, 0.8);
          break;
        case "grapple_latch":
          this.spawnBurst(ev.x, ev.y, 5, 0x6cf2ff, 1.8, 0);
          break;
        case "antigrav_flip":
          this.spawnBurst(ev.x, ev.y, 10, 0xb678ff, 2.4, 0);
          break;
        case "land":
          if ((ev.intensity ?? 0) > 0.4) {
            this.spawnBurst(ev.x, ev.y + 13, 3, 0xa6d4ff, 1.1, 0.4);
          }
          break;
        default:
          break;
      }
    }
  }

  update(p: PlayerState, timeSec: number, input?: InputSnapshot): void {
    const animKey = ANIM_MAP[p.animState];
    const animFrames = this.sheet.animations[animKey] ?? this.sheet.animations["idle"];
    if (this.currentAnim !== animKey) {
      this.currentAnim = animKey;
      this.sprite.textures = animFrames;
      this.sprite.gotoAndPlay(0);
    }

    const absSpd = Math.abs(p.groundSpeed);
    switch (p.animState) {
      case "IDLE":
        this.sprite.animationSpeed = 0.045;
        break;
      case "WALK":
        this.sprite.animationSpeed = 0.09 + absSpd * 0.045;
        break;
      case "RUN":
        this.sprite.animationSpeed = 0.16 + Math.max(0, absSpd - 2.0) * 0.05;
        break;
      case "MACH":
        this.sprite.animationSpeed = 0.36;
        break;
      case "ROLL":
      case "DROP_CURL":
        this.sprite.animationSpeed = Math.max(0.18, Math.min(0.68, 0.16 + Math.hypot(p.vx, p.vy) * 0.045));
        break;
      case "SPIN_REV":
        this.sprite.animationSpeed = 0.42;
        break;
      default:
        this.sprite.animationSpeed = 0.12;
        break;
    }

    const footX = p.x - p.normalX * (p.grounded ? PHYSICS.standRadius : 0);
    const footY = p.y - p.normalY * (p.grounded ? PHYSICS.standRadius : 0);

    if (p.grounded) {
      this.sprite.anchor.set(32 / 64, 46 / 48);
      this.sprite.x = Math.round(footX);
      this.sprite.y = Math.round(footY);
    } else {
      this.sprite.anchor.set(32 / 64, 31 / 48);
      this.sprite.x = Math.round(p.x);
      this.sprite.y = Math.round(p.y);
    }

    // Wall-slide sprite is already drawn bracing against LEFT wall looking RIGHT (matches facing = wallNx = +1)
    const visualFlip = p.wallSliding ? p.facing : p.gravDir === -1 ? -p.facing : p.facing;
    this.sprite.scale.set(visualFlip, 1);
    this.sprite.rotation = p.spriteAngle;
    this.sprite.alpha = p.blinkActive ? 0.55 : p.drillActive ? 0.88 : 1.0;

    const totalSpd = Math.hypot(p.vx, p.vy);
    const isHyper = totalSpd >= PHYSICS.hyperSpeedThreshold;
    if ((totalSpd >= 6.4 || p.blinkActive) && p.ticks % 2 === 0) {
      const ghost = new Sprite(this.sprite.texture);
      ghost.anchor.copyFrom(this.sprite.anchor);
      ghost.x = this.sprite.x;
      ghost.y = this.sprite.y;
      ghost.scale.copyFrom(this.sprite.scale);
      ghost.rotation = this.sprite.rotation;
      ghost.tint = p.blinkActive
        ? 0xc48cff
        : isHyper
          ? 0xc4ffff
          : p.glideActive
            ? 0x6cf2ff
            : p.gravDir === -1 || p.zeroGActive
              ? 0xb678ff
              : 0x4780da;
      ghost.alpha = p.blinkActive ? 0.65 : isHyper ? 0.54 : 0.4;
      this.afterimageLayer.addChild(ghost);
      this.afterimages.push({ sprite: ghost, life: isHyper ? 12 : 10, maxLife: isHyper ? 12 : 10 });
    }

    for (let i = this.afterimages.length - 1; i >= 0; i--) {
      const a = this.afterimages[i];
      a.life--;
      a.sprite.alpha = (a.life / a.maxLife) * 0.42;
      if (a.life <= 0) {
        this.afterimageLayer.removeChild(a.sprite);
        a.sprite.destroy();
        this.afterimages.splice(i, 1);
      }
    }

    this.tetherGfx.clear();

    // Dotted Grapple aim preview line & live surface/anchor reticle (Gold = ZIP, Cyan = SWING)
    if (p.activeAux === 1 && !p.grappleActive && !p.grappleShot && p.grapplePreview) {
      const gx = p.x + p.facing * 12;
      const gy = p.y - 6;
      const tx = p.grapplePreview.x;
      const ty = p.grapplePreview.y;
      const upElevAngle = Math.atan2(-(ty - p.y) * p.gravDir, Math.max(1, Math.abs(tx - p.x)));
      const willZip = p.grapplePreview.kind !== "anchor" && upElevAngle <= PHYSICS.grappleZipAngleRad;
      const dotCol = willZip ? 0xffd666 : 0x6cf2ff;

      const dx = tx - gx;
      const dy = ty - gy;
      const dist = Math.hypot(dx, dy);
      const steps = Math.max(2, Math.floor(dist / 10));
      for (let i = 1; i < steps; i++) {
        const t = i / steps;
        this.tetherGfx.rect(Math.round(gx + dx * t), Math.round(gy + dy * t), 1, 1).fill({ color: dotCol, alpha: 0.5 });
      }
      const rr = p.grapplePreview.kind === "anchor" ? 13 : 6;
      const m = 3;
      this.tetherGfx
        .moveTo(tx - rr, ty - rr + m).lineTo(tx - rr, ty - rr).lineTo(tx - rr + m, ty - rr)
        .moveTo(tx + rr - m, ty - rr).lineTo(tx + rr, ty - rr).lineTo(tx + rr, ty - rr + m)
        .moveTo(tx - rr, ty + rr - m).lineTo(tx - rr, ty + rr).lineTo(tx - rr + m, ty + rr)
        .moveTo(tx + rr - m, ty + rr).lineTo(tx + rr, ty + rr).lineTo(tx + rr, ty + rr - m)
        .stroke({ width: 1, color: willZip ? 0xffd666 : 0xfff2b2 });
      this.tetherGfx.circle(tx, ty, 2).fill(dotCol);
    }

    // In-flight Always-Fire Grapple Projectile Hook (extending or retracting on miss!)
    if (p.grappleShot) {
      const gx = p.x + p.facing * 12;
      const gy = p.y - 8 * p.gravDir;
      const sx = p.grappleShot.x;
      const sy = p.grappleShot.y;
      const isExt = p.grappleShot.state === "EXTENDING";
      this.tetherGfx.moveTo(gx, gy).lineTo(sx, sy).stroke({ width: 3, color: isExt ? 0x26c8f0 : 0x6ba6f2, alpha: 0.5 });
      this.tetherGfx.moveTo(gx, gy).lineTo(sx, sy).stroke({ width: 1.5, color: isExt ? 0xc4ffff : 0xa6d4ff, alpha: 0.95 });
      this.tetherGfx.circle(sx, sy, 3.2).fill(isExt ? 0xfff2b2 : 0xa6d4ff);
    }

    // Active Grapple energy tether beam (ZIP = golden winch beam, SWING = electric cyan pendulum beam)
    if (p.grappleActive && p.grappleTarget) {
      const gx = p.x + p.facing * 14;
      const gy = p.y - 10;
      const ax = p.grappleTarget.x;
      const ay = p.grappleTarget.y;
      const isZip = p.grappleMode === "ZIP";
      this.tetherGfx.moveTo(gx, gy).lineTo(ax, ay).stroke({ width: 4, color: isZip ? 0xe8ac3e : 0x26c8f0, alpha: 0.5 });
      this.tetherGfx.moveTo(gx, gy).lineTo(ax, ay).stroke({ width: 2, color: isZip ? 0xfff2b2 : 0xc4ffff, alpha: 1.0 });
      this.tetherGfx.circle(ax, ay, 3.5).fill(isZip ? 0xffd666 : 0xfff2b2);
      const t = (timeSec * (isZip ? 6.5 : 4.0)) % 1;
      this.tetherGfx.circle(gx + (ax - gx) * t, gy + (ay - gy) * t, 2.5).fill(0xffffff);
    }

    // Glider mouse-pitch arrow + Dive-Charge glow + Air-Brake flare fins
    if (p.glideActive) {
      if (input?.hasMouse) {
        const dx = input.mouseWorldX - p.x;
        const dy = input.mouseWorldY - p.y;
        const len = Math.hypot(dx, dy);
        if (len > 14) {
          const ux = dx / len;
          const uy = dy / len;
          const ax = p.x + ux * 28;
          const ay = p.y + uy * 28;
          this.tetherGfx
            .moveTo(p.x + ux * 16, p.y + uy * 16)
            .lineTo(ax, ay)
            .stroke({ width: 1.5, color: p.glideBraking ? 0xff9a3c : 0x6cf2ff, alpha: 0.8 });
          this.tetherGfx.circle(ax, ay, 2).fill({ color: 0xfff2b2, alpha: 0.9 });
        }
      }
      if (p.glideDiveCharge >= PHYSICS.glideSwoopSnapThreshold) {
        this.tetherGfx.circle(p.x, p.y, 17).stroke({ width: 1.5, color: 0xffd666, alpha: 0.55 + p.glideDiveCharge * 0.4 });
      }
      if (p.glideBraking) {
        this.tetherGfx
          .moveTo(p.x - p.glideDir * 14, p.y - 11).lineTo(p.x - p.glideDir * 18, p.y + 11)
          .stroke({ width: 2, color: 0xff9a3c, alpha: 0.85 });
      }
    }

    // Phase-Blink warp streak
    if (p.blinkActive) {
      this.tetherGfx
        .moveTo(p.blinkStartX, p.blinkStartY)
        .lineTo(p.x, p.y)
        .stroke({ width: 6, color: 0xb678ff, alpha: 0.4 });
      this.tetherGfx
        .moveTo(p.blinkStartX, p.blinkStartY)
        .lineTo(p.x, p.y)
        .stroke({ width: 2, color: 0xc4ffff, alpha: 0.95 });
    }

    this.fxGfx.clear();

    // Tier 3 Hyper-Speed Slipstream shockwave arc (>= 9.5 px/f)
    if (isHyper && !p.drillActive) {
      const ux = p.vx / totalSpd;
      const uy = p.vy / totalSpd;
      const px = -uy;
      const py = ux;
      const pulse = 0.65 + 0.25 * Math.sin(timeSec * 18);
      this.fxGfx
        .moveTo(p.x - ux * 10 + px * 15, p.y - uy * 10 + py * 15)
        .lineTo(p.x + ux * 17, p.y + uy * 17)
        .lineTo(p.x - ux * 10 - px * 15, p.y - uy * 10 - py * 15)
        .stroke({ width: 1.5, color: 0xc4ffff, alpha: pulse });
      this.fxGfx
        .moveTo(p.x - ux * 6 + px * 11, p.y - uy * 6 + py * 11)
        .lineTo(p.x + ux * 14, p.y + uy * 14)
        .lineTo(p.x - ux * 6 - px * 11, p.y - uy * 6 - py * 11)
        .stroke({ width: 1, color: 0xffffff, alpha: pulse * 0.9 });
    }

    // Meteor Dive-Curl vertical speed lines
    if (p.diveCurling && !p.grounded) {
      const dir = p.gravDir;
      this.fxGfx
        .moveTo(p.x - 10, p.y - dir * 18).lineTo(p.x - 10, p.y + dir * 6)
        .moveTo(p.x + 10, p.y - dir * 18).lineTo(p.x + 10, p.y + dir * 6)
        .stroke({ width: 1, color: 0x6cf2ff, alpha: 0.75 });
    }

    // Antigrav inverted aura OR Zero-G Velocity Lock gyro-rings
    if (p.gravDir === -1 || p.antigravFlashTimer > 0 || p.zeroGActive) {
      const alpha = p.zeroGActive ? 0.9 : p.antigravFlashTimer > 0 ? 0.95 : 0.48 + 0.14 * Math.sin(timeSec * 7);
      const r = p.zeroGActive ? 19 : p.antigravFlashTimer > 0 ? 22 + (18 - p.antigravFlashTimer) * 0.8 : 20;
      this.fxGfx.circle(Math.round(p.x), Math.round(p.y), r).stroke({ width: 1.5, color: p.zeroGActive ? 0x6cf2ff : 0xb678ff, alpha });
      if (p.zeroGActive) {
        this.fxGfx.circle(Math.round(p.x), Math.round(p.y), 14).stroke({ width: 1, color: 0xb678ff, alpha: 0.85 });
      } else {
        this.fxGfx.ellipse(Math.round(p.x), Math.round(p.y + (p.gravDir === -1 ? -16 : 16)), 12, 3).stroke({
          width: 1,
          color: 0x6cf2ff,
          alpha: alpha * 0.9,
        });
      }
    }

    // Recoil-Lance / Kinetic Pogo directional blast shockwave
    if (p.pogoFlashTimer > 0) {
      const ratio = p.pogoFlashTimer / 12;
      const bx = p.x + p.pogoBlastDirX * 14;
      const by = p.y + p.pogoBlastDirY * 14;
      const px = -p.pogoBlastDirY;
      const py = p.pogoBlastDirX;
      this.fxGfx
        .moveTo(bx + px * 11, by + py * 11)
        .lineTo(p.x + p.pogoBlastDirX * 26, p.y + p.pogoBlastDirY * 26)
        .lineTo(bx - px * 11, by - py * 11)
        .stroke({ width: 2, color: 0xffd666, alpha: ratio });
      this.fxGfx.circle(bx, by, 7 + (1 - ratio) * 10).stroke({ width: 1.5, color: 0xfff2b2, alpha: ratio });
    }

    // Sub-Drill spinning nosecone + bright underground radar ring!
    if (p.drillActive || p.drillSpinning) {
      const dx = p.drillActive ? p.drillDirX : p.facing;
      const dy = p.drillActive ? p.drillDirY : 0;
      const px = -dy;
      const py = dx;
      const tipX = p.x + dx * 21;
      const tipY = p.y + dy * 21;
      const baseX = p.x + dx * 7;
      const baseY = p.y + dy * 7;
      this.fxGfx
        .poly([baseX + px * 8, baseY + py * 8, tipX, tipY, baseX - px * 8, baseY - py * 8])
        .fill({ color: 0xffd666, alpha: 0.78 });
      this.fxGfx
        .poly([baseX + px * 8, baseY + py * 8, tipX, tipY, baseX - px * 8, baseY - py * 8])
        .stroke({ width: 1, color: 0xffffff, alpha: 0.95 });
      if (p.drillActive) {
        this.fxGfx.circle(p.x, p.y, 17 + Math.sin(timeSec * 24) * 2).stroke({ width: 2, color: 0x6cf2ff, alpha: 0.9 });
      }
    }

    // Ion Thruster glowing jet exhaust plume
    if (p.thrusterActive) {
      const ex = -p.thrusterDirX;
      const ey = -p.thrusterDirY;
      const px = -ey;
      const py = ex;
      const flick = 18 + Math.sin(timeSec * 45) * 5;
      this.fxGfx
        .poly([
          p.x + px * 5 + ex * 6,
          p.y + py * 5 + ey * 6,
          p.x + ex * (flick + 8),
          p.y + ey * (flick + 8),
          p.x - px * 5 + ex * 6,
          p.y - py * 5 + ey * 6,
        ])
        .fill({ color: 0x6cf2ff, alpha: 0.85 });
      this.fxGfx
        .poly([
          p.x + px * 3 + ex * 6,
          p.y + py * 3 + ey * 6,
          p.x + ex * flick,
          p.y + ey * flick,
          p.x - px * 3 + ex * 6,
          p.y - py * 3 + ey * 6,
        ])
        .fill({ color: 0xfff2b2, alpha: 0.95 });
    }

    // Clean Landing / Slope Catch expanding kinetic spark ring
    if (p.cleanCatchTimer > 0) {
      const t = 1 - p.cleanCatchTimer / 18;
      this.fxGfx
        .ellipse(Math.round(p.x), Math.round(p.y + 12 * p.gravDir), 10 + t * 18, 4 + t * 4)
        .stroke({ width: 1.5, color: 0xfff2b2, alpha: 1 - t });
    }

    // Live Drill Shrapnel projectiles (sharp glowing shards!)
    for (const s of p.shrapnel) {
      const alpha = Math.min(1, s.life / 12);
      const col = s.kind === "CRYSTAL" ? 0x6cf2ff : 0xffd666;
      this.fxGfx
        .moveTo(s.x - s.vx * 0.7, s.y - s.vy * 0.7)
        .lineTo(s.x, s.y)
        .stroke({ width: 2, color: col, alpha });
      this.fxGfx.rect(Math.round(s.x - 1), Math.round(s.y - 1), 3, 3).fill({ color: 0xffffff, alpha });
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.x += pt.vx;
      pt.y += pt.vy;
      pt.vy += 0.04;
      pt.life--;
      if (pt.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      const alpha = pt.life / pt.maxLife;
      this.fxGfx.rect(Math.round(pt.x), Math.round(pt.y), pt.size, pt.size).fill({ color: pt.color, alpha });
    }
  }
}
