import { AnimatedSprite, Container, Graphics, Sprite, Spritesheet } from "pixi.js";
import { PHYSICS } from "../constants";
import type { InputSnapshot } from "../input";
import { getActiveAuxStatus } from "../sim/auxMobility";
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

interface AfterimageSlot {
  sprite: Sprite;
  active: boolean;
  life: number;
  maxLife: number;
  baseAlpha: number;
  animKey: string;
  frameIdx: number;
  age: number;
}

export interface PlayerVisualSnapshot {
  currentAnim: string;
  animPhase: number;
  animFrameIdx: number;
  rngState: number;
  particles: Particle[];
  afterimages: Array<{
    x: number;
    y: number;
    anchorX: number;
    anchorY: number;
    scaleX: number;
    scaleY: number;
    rotation: number;
    tint: number;
    alpha: number;
    baseAlpha: number;
    life: number;
    maxLife: number;
    animKey: string;
    frameIdx: number;
    age: number;
  }>;
}

const MAX_AFTERIMAGES = 32;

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
  private animPhase = 0;
  private animFrameIdx = 0;
  private rngState = 1337;
  private particles: Particle[] = [];
  private afterimagePool: AfterimageSlot[] = [];
  private afterimageSeq = 0;

  constructor(sheet: Spritesheet) {
    this.sheet = sheet;
    const idleFrames = sheet.animations["idle"];
    this.sprite = new AnimatedSprite(idleFrames);
    this.sprite.anchor.set(32 / 64, 46 / 48);
    this.sprite.stop();
    this.sprite.gotoAndStop(0);

    for (let i = 0; i < MAX_AFTERIMAGES; i++) {
      const ghost = new Sprite(idleFrames[0]);
      ghost.visible = false;
      this.afterimageLayer.addChild(ghost);
      this.afterimagePool.push({
        sprite: ghost,
        active: false,
        life: 0,
        maxLife: 1,
        baseAlpha: 0.42,
        animKey: "idle",
        frameIdx: 0,
        age: 0,
      });
    }

    this.container.addChild(this.afterimageLayer);
    this.container.addChild(this.tetherGfx);
    this.container.addChild(this.sprite);
    this.container.addChild(this.fxGfx);
  }

  private nextRand(): number {
    this.rngState = (this.rngState + 0x6d2b79f5) >>> 0;
    let t = Math.imul(this.rngState ^ (this.rngState >>> 15), 1 | this.rngState);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  public clearTransientFx(p?: PlayerState): void {
    this.particles.length = 0;
    for (const slot of this.afterimagePool) {
      slot.active = false;
      slot.life = 0;
      slot.sprite.visible = false;
    }
    this.tetherGfx.clear();
    this.fxGfx.clear();
    if (p) {
      this.syncSpritePose(p);
    }
  }

  public reset(seed = 1337): void {
    this.rngState = Math.floor(seed) >>> 0;
    this.currentAnim = "idle";
    this.animPhase = 0;
    this.animFrameIdx = 0;
    const idleFrames = this.sheet.animations["idle"];
    this.sprite.textures = idleFrames;
    this.sprite.gotoAndStop(0);
    this.sprite.anchor.set(32 / 64, 46 / 48);
    this.afterimageSeq = 0;
    this.clearTransientFx();
  }

  public captureVisualState(): PlayerVisualSnapshot {
    return {
      currentAnim: this.currentAnim,
      animPhase: this.animPhase,
      animFrameIdx: this.animFrameIdx,
      rngState: this.rngState,
      particles: this.particles.map((pt) => ({ ...pt })),
      afterimages: this.afterimagePool
        .filter((s) => s.active)
        .map((s) => ({
          x: s.sprite.x,
          y: s.sprite.y,
          anchorX: s.sprite.anchor.x,
          anchorY: s.sprite.anchor.y,
          scaleX: s.sprite.scale.x,
          scaleY: s.sprite.scale.y,
          rotation: s.sprite.rotation,
          tint: Number(s.sprite.tint),
          alpha: s.sprite.alpha,
          baseAlpha: s.baseAlpha,
          life: s.life,
          maxLife: s.maxLife,
          animKey: s.animKey,
          frameIdx: s.frameIdx,
          age: s.age,
        })),
    };
  }

  public restoreVisualState(snap: PlayerVisualSnapshot, p: PlayerState): void {
    this.rngState = snap.rngState >>> 0;
    const animFrames = this.sheet.animations[snap.currentAnim] ?? this.sheet.animations["idle"];
    this.currentAnim = this.sheet.animations[snap.currentAnim] ? snap.currentAnim : "idle";
    this.animPhase = snap.animPhase;
    this.animFrameIdx = Math.max(0, Math.min(Math.max(0, animFrames.length - 1), snap.animFrameIdx));
    this.sprite.textures = animFrames;
    this.sprite.gotoAndStop(this.animFrameIdx);

    this.particles = snap.particles.map((pt) => ({ ...pt }));

    for (const slot of this.afterimagePool) {
      slot.active = false;
      slot.life = 0;
      slot.sprite.visible = false;
    }
    const ordered = [...snap.afterimages].sort((a, b) => a.age - b.age);
    let maxAge = this.afterimageSeq;
    for (let i = 0; i < Math.min(ordered.length, this.afterimagePool.length); i++) {
      const src = ordered[i];
      const slot = this.afterimagePool[i];
      const frames = this.sheet.animations[src.animKey] ?? this.sheet.animations["idle"];
      const fIdx = Math.max(0, Math.min(Math.max(0, frames.length - 1), src.frameIdx));
      slot.sprite.texture = frames[fIdx];
      slot.sprite.anchor.set(src.anchorX, src.anchorY);
      slot.sprite.x = src.x;
      slot.sprite.y = src.y;
      slot.sprite.scale.set(src.scaleX, src.scaleY);
      slot.sprite.rotation = src.rotation;
      slot.sprite.tint = src.tint;
      slot.sprite.alpha = src.alpha;
      slot.sprite.visible = true;
      slot.active = true;
      slot.baseAlpha = src.baseAlpha;
      slot.life = src.life;
      slot.maxLife = src.maxLife;
      slot.animKey = src.animKey;
      slot.frameIdx = fIdx;
      slot.age = src.age;
      if (src.age > maxAge) maxAge = src.age;
      this.afterimageLayer.setChildIndex(slot.sprite, this.afterimageLayer.children.length - 1);
    }
    this.afterimageSeq = maxAge;
    this.syncSpritePose(p);
  }

  public getCounts(): { activeParticles: number; activeAfterimages: number } {
    let activeAfterimages = 0;
    for (let i = 0; i < this.afterimagePool.length; i++) {
      if (this.afterimagePool[i].active) activeAfterimages++;
    }
    return {
      activeParticles: this.particles.length,
      activeAfterimages,
    };
  }

  private spawnBurst(x: number, y: number, count: number, color: number, spread: number, upBias = 0): void {
    for (let i = 0; i < count; i++) {
      const ang = this.nextRand() * Math.PI * 2;
      const spd = 0.5 + this.nextRand() * spread;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - upBias,
        life: 12 + Math.floor(this.nextRand() * 10),
        maxLife: 22,
        size: this.nextRand() > 0.5 ? 2 : 3,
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
        case "aux_overheat":
          this.spawnBurst(ev.x, ev.y, 10, 0xff5a52, 2.2, 0.5);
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

  private syncSpritePose(p: PlayerState): void {
    const animKey = ANIM_MAP[p.animState];
    if (this.currentAnim !== animKey) {
      const animFrames = this.sheet.animations[animKey] ?? this.sheet.animations["idle"];
      this.currentAnim = animKey;
      this.animPhase = 0;
      this.animFrameIdx = 0;
      this.sprite.textures = animFrames;
      this.sprite.gotoAndStop(0);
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
    if (p.blinkActive) {
      // Phase-Blink warp silhouette: translucent violet-stretched form (NO windmilling MACH legs!)
      this.sprite.scale.set(visualFlip * 1.18, 0.84);
      this.sprite.rotation = Math.atan2(p.blinkDirY, Math.abs(p.blinkDirX)) * 0.45 * visualFlip;
      this.sprite.tint = 0xd49eff;
      this.sprite.alpha = 0.34;
    } else if (p.thrusterActive && !p.grounded) {
      // Ion Thruster crisp tilt along jet vector
      this.sprite.scale.set(visualFlip, 1);
      this.sprite.rotation = Math.atan2(p.thrusterDirY, Math.max(0.25, Math.abs(p.thrusterDirX))) * 0.42 * visualFlip;
      this.sprite.tint = 0xffffff;
      this.sprite.alpha = 1.0;
    } else {
      this.sprite.scale.set(visualFlip, 1);
      this.sprite.rotation = p.spriteAngle;
      this.sprite.tint = 0xffffff;
      this.sprite.alpha = p.drillActive ? 0.38 : 1.0;
    }
  }

  public stepVisualTick(p: PlayerState): void {
    const animKey = ANIM_MAP[p.animState];
    const animFrames = this.sheet.animations[animKey] ?? this.sheet.animations["idle"];
    const absSpd = Math.abs(p.groundSpeed);
    let animSpeed = 0.12;
    switch (p.animState) {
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
        animSpeed = Math.max(0.18, Math.min(0.68, 0.16 + Math.hypot(p.vx, p.vy) * 0.045));
        break;
      case "SPIN_REV":
        animSpeed = 0.42;
        break;
      default:
        animSpeed = 0.12;
        break;
    }

    if (this.currentAnim !== animKey) {
      this.currentAnim = animKey;
      this.animPhase = 0;
      this.sprite.textures = animFrames;
    } else {
      this.animPhase += animSpeed;
    }
    const frameCount = Math.max(1, animFrames.length);
    const frameIdx = Math.floor(this.animPhase) % frameCount;
    this.animFrameIdx = frameIdx;
    this.sprite.gotoAndStop(frameIdx);
    this.syncSpritePose(p);

    const totalSpd = Math.hypot(p.vx, p.vy);
    const isHyper = totalSpd >= PHYSICS.hyperSpeedThreshold;
    if ((totalSpd >= 6.4 || p.blinkActive) && (p.blinkActive || p.ticks % 2 === 0)) {
      let slot = this.afterimagePool.find((s) => !s.active);
      if (!slot) {
        slot = this.afterimagePool.reduce((oldest, cur) => (cur.age < oldest.age ? cur : oldest));
      }
      const ghost = slot.sprite;
      ghost.texture = this.sprite.texture;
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
      const startAlpha = p.blinkActive ? 0.58 : isHyper ? 0.54 : 0.4;
      ghost.alpha = startAlpha;
      ghost.visible = true;
      slot.active = true;
      slot.life = isHyper ? 12 : 10;
      slot.maxLife = isHyper ? 12 : 10;
      slot.baseAlpha = 0.42;
      slot.animKey = this.currentAnim;
      slot.frameIdx = this.animFrameIdx;
      slot.age = ++this.afterimageSeq;
      this.afterimageLayer.setChildIndex(ghost, this.afterimageLayer.children.length - 1);
    }

    for (let i = 0; i < this.afterimagePool.length; i++) {
      const a = this.afterimagePool[i];
      if (!a.active) continue;
      a.life--;
      a.sprite.alpha = (a.life / a.maxLife) * a.baseAlpha;
      if (a.life <= 0) {
        a.active = false;
        a.sprite.visible = false;
      }
    }

    if (p.drillActive && p.ticks % 2 === 0) {
      const dx = p.drillDirX || p.facing;
      const dy = p.drillDirY || 0;
      this.spawnBurst(p.x - dx * 6, p.y - dy * 6, 1, 0xe8ac3e, 1.4, 0.2);
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.x += pt.vx;
      pt.y += pt.vy;
      pt.vy += 0.04;
      pt.life--;
      if (pt.life <= 0) {
        this.particles.splice(i, 1);
      }
    }
  }

  update(p: PlayerState, timeSec: number, input?: InputSnapshot): void {
    this.syncSpritePose(p);

    const totalSpd = Math.hypot(p.vx, p.vy);
    const isHyper = totalSpd >= PHYSICS.hyperSpeedThreshold;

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

    // Phase-Blink warp streak & portal rings
    if (p.blinkActive) {
      this.tetherGfx
        .moveTo(p.blinkStartX, p.blinkStartY)
        .lineTo(p.x, p.y)
        .stroke({ width: 7, color: 0xb678ff, alpha: 0.45 });
      this.tetherGfx
        .moveTo(p.blinkStartX, p.blinkStartY)
        .lineTo(p.x, p.y)
        .stroke({ width: 2, color: 0xc4ffff, alpha: 0.98 });
      this.tetherGfx.circle(p.blinkStartX, p.blinkStartY, 10).stroke({ width: 1.5, color: 0xc48cff, alpha: 0.7 });
      this.tetherGfx.circle(p.x, p.y, 12).stroke({ width: 1.5, color: 0x6cf2ff, alpha: 0.9 });
    }

    this.fxGfx.clear();

    // Tier 3 Hyper-Speed Slipstream shockwave arc (>= 9.5 px/f)
    if (isHyper && !p.drillActive && !p.blinkActive) {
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

    // Recoil-Lance / Kinetic Pogo directional blast shockwave (double golden ring on Surface Super-Pogo!)
    if (p.pogoFlashTimer > 0) {
      const ratio = p.pogoFlashTimer / 14;
      const bx = p.x + p.pogoBlastDirX * 14;
      const by = p.y + p.pogoBlastDirY * 14;
      const px = -p.pogoBlastDirY;
      const py = p.pogoBlastDirX;
      const mainCol = p.pogoWasSuper ? 0xfff2b2 : 0xff9a3c;
      this.fxGfx
        .moveTo(bx + px * 11, by + py * 11)
        .lineTo(p.x + p.pogoBlastDirX * 26, p.y + p.pogoBlastDirY * 26)
        .lineTo(bx - px * 11, by - py * 11)
        .stroke({ width: p.pogoWasSuper ? 2.5 : 2, color: mainCol, alpha: ratio });
      this.fxGfx.circle(bx, by, 7 + (1 - ratio) * 12).stroke({ width: 1.5, color: mainCol, alpha: ratio });
      if (p.pogoWasSuper) {
        this.fxGfx.circle(bx, by, 13 + (1 - ratio) * 16).stroke({ width: 1.5, color: 0x6cf2ff, alpha: ratio * 0.85 });
      }
    }

    // Sub-Drill spinning nosecone + glowing seismic underground burrow halo!
    if (p.drillActive || p.drillSpinning) {
      const dx = p.drillDirX || p.facing;
      const dy = p.drillDirY || 0;
      const px = -dy;
      const py = dx;
      const tipX = p.x + dx * 21;
      const tipY = p.y + dy * 21;
      const baseX = p.x + dx * 7;
      const baseY = p.y + dy * 7;
      this.fxGfx
        .poly([baseX + px * 8, baseY + py * 8, tipX, tipY, baseX - px * 8, baseY - py * 8])
        .fill({ color: 0xffd666, alpha: 0.85 });
      this.fxGfx
        .poly([baseX + px * 8, baseY + py * 8, tipX, tipY, baseX - px * 8, baseY - py * 8])
        .stroke({ width: 1, color: 0xffffff, alpha: 0.95 });
      if (p.drillActive) {
        const pulseR = 15 + Math.sin(timeSec * 28) * 2.5;
        this.fxGfx.circle(p.x, p.y, pulseR).stroke({ width: 2, color: 0x6cf2ff, alpha: 0.95 });
        this.fxGfx.circle(p.x, p.y, pulseR - 4).stroke({ width: 1, color: 0xffd666, alpha: 0.7 });
      }
    }

    // Ion Thruster glowing jet exhaust plume (shifts cyan -> amber -> coral-white near Overburn!)
    if (p.thrusterActive) {
      const ex = -p.thrusterDirX;
      const ey = -p.thrusterDirY;
      const px = -ey;
      const py = ex;
      const fuelRatio = p.thrusterFuel / PHYSICS.thrusterMaxFuel;
      const outerCol = fuelRatio < 0.18 ? 0xff5a52 : fuelRatio < 0.42 ? 0xff9a3c : 0x6cf2ff;
      const coreCol = fuelRatio < 0.18 ? 0xffffff : 0xfff2b2;
      const flick = 18 + Math.sin(timeSec * 48) * 5;
      this.fxGfx
        .poly([
          p.x + px * 5 + ex * 6,
          p.y + py * 5 + ey * 6,
          p.x + ex * (flick + 9),
          p.y + ey * (flick + 9),
          p.x - px * 5 + ex * 6,
          p.y - py * 5 + ey * 6,
        ])
        .fill({ color: outerCol, alpha: 0.88 });
      this.fxGfx
        .poly([
          p.x + px * 3 + ex * 6,
          p.y + py * 3 + ey * 6,
          p.x + ex * flick,
          p.y + ey * flick,
          p.x - px * 3 + ex * 6,
          p.y - py * 3 + ey * 6,
        ])
        .fill({ color: coreCol, alpha: 0.96 });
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

    // Subtle Near-Player Diegetic Resource Micro-Gauge (auto-hides when 100% full & idle!)
    const auxSt = getActiveAuxStatus(p);
    const showMicro =
      auxSt.overheated ||
      auxSt.active ||
      auxSt.ratio < 0.99 ||
      (auxSt.maxCharges !== undefined && (auxSt.charges ?? 0) < auxSt.maxCharges) ||
      (auxSt.cooldownRatio ?? 0) > 0.02;
    if (showMicro) {
      const gx = Math.round(p.x - 9);
      const gy = Math.round(p.y + (p.gravDir === 1 ? 20 : -23));
      const hotFlash = (p.ticks >> 2) % 2 === 0;
      const barCol = auxSt.overheated
        ? hotFlash
          ? 0xff5a52
          : 0xff9a3c
        : (auxSt.secondaryRatio ?? 0) >= PHYSICS.glideSwoopSnapThreshold
          ? 0xffd666
          : auxSt.ratio > 0.25
            ? 0x6cf2ff
            : 0xff9a3c;
      this.fxGfx.rect(gx, gy, 18, 3).fill({ color: 0x080d1b, alpha: 0.86 });
      const w = Math.max(0, Math.round(16 * Math.max(0, Math.min(1, auxSt.ratio))));
      if (w > 0) {
        this.fxGfx.rect(gx + 1, gy + 1, w, 1).fill(barCol);
      }
      if (auxSt.maxCharges && auxSt.maxCharges > 0) {
        const ready = auxSt.charges ?? 0;
        for (let c = 0; c < auxSt.maxCharges; c++) {
          const px = gx + 1 + c * 5;
          const py = gy - 3;
          this.fxGfx.rect(px, py, 4, 2).fill(c < ready ? 0xfff2b2 : 0x1d2b4c);
        }
      }
    }

    for (let i = 0; i < this.particles.length; i++) {
      const pt = this.particles[i];
      const alpha = Math.max(0, pt.life / pt.maxLife);
      this.fxGfx.rect(Math.round(pt.x), Math.round(pt.y), pt.size, pt.size).fill({ color: pt.color, alpha });
    }
  }
}
