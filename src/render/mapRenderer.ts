import { Container, Graphics, Text, TextStyle } from "pixi.js";
import { NATIVE_H, NATIVE_W } from "../constants";
import type { InputSnapshot } from "../input";
import type { CameraState } from "../sim/camera";
import type { PlayerState } from "../sim/player";
import type { GymWorld, SurfaceChain } from "../world/geometry";

interface Star {
  x: number;
  y: number;
  layer: 0 | 1;
  size: number;
  alpha: number;
  color: number;
}

export class MapRenderer {
  public readonly bgContainer = new Container();
  public readonly worldContainer = new Container();
  private readonly starGfx = new Graphics();
  private readonly gridGfx = new Graphics();
  private readonly anchorOverlay = new Graphics();
  private readonly ringGfx = new Graphics();
  private readonly toyGfx = new Graphics();
  private readonly stars: Star[] = [];
  private readonly world: GymWorld;

  constructor(world: GymWorld) {
    this.world = world;
    this.buildBackdrop();
    this.buildWorldGeometry();
    this.worldContainer.addChild(this.toyGfx);
    this.worldContainer.addChild(this.ringGfx);
    this.worldContainer.addChild(this.anchorOverlay);
  }

  private buildBackdrop(): void {
    // Deep space-indigo stepped pixel gradient bands
    const sky = new Graphics();
    const bands = [
      { y: 0, h: 48, color: 0x0b1021 },
      { y: 48, h: 48, color: 0x0f162c },
      { y: 96, h: 48, color: 0x131d38 },
      { y: 144, h: 48, color: 0x172445 },
      { y: 192, h: 48, color: 0x1b2b52 },
    ];
    for (const b of bands) {
      sky.rect(0, b.y, NATIVE_W, b.h).fill(b.color);
    }
    this.bgContainer.addChild(sky);

    // Deterministic parallax starfield
    let seed = 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < 90; i++) {
      const layer = i % 3 === 0 ? 1 : 0;
      const palette = [0x8cc8f8, 0xffffff, 0x6cf2ff, 0xffd666];
      this.stars.push({
        x: Math.floor(rand() * NATIVE_W),
        y: Math.floor(rand() * NATIVE_H),
        layer,
        size: layer === 1 && rand() > 0.6 ? 2 : 1,
        alpha: layer === 1 ? 0.85 : 0.45,
        color: palette[Math.floor(rand() * palette.length)],
      });
    }
    this.bgContainer.addChild(this.starGfx);
    this.bgContainer.addChild(this.gridGfx);
  }

  private styleColor(style: SurfaceChain["style"]): { main: number; hi: number } {
    switch (style) {
      case "ACCENT":
        return { main: 0xe8ac3e, hi: 0xfff2b2 };
      case "LOOP":
        return { main: 0xffd666, hi: 0xffffff };
      case "CATWALK":
        return { main: 0x52f0ff, hi: 0xe0ffff };
      case "SHAFT":
        return { main: 0x6ba6f2, hi: 0xc4ffff };
      default:
        return { main: 0x4da6ff, hi: 0xa6d4ff };
    }
  }

  private buildWorldGeometry(): void {
    const fillGfx = new Graphics();
    const edgeGfx = new Graphics();

    // 1. Visual backing blocks (loop floor base, shaft walls)
    for (const blk of this.world.visualBlocks) {
      fillGfx.rect(blk.x, blk.y, blk.w, blk.h).fill(0x1b2640);
      // Subtle 24x24 architectural blueprint grid inside placeholder terrain
      for (let gx = Math.ceil(blk.x / 24) * 24; gx < blk.x + blk.w; gx += 24) {
        fillGfx.moveTo(gx, blk.y).lineTo(gx, blk.y + blk.h).stroke({ width: 1, color: 0x25355a });
      }
      for (let gy = Math.ceil(blk.y / 24) * 24; gy < blk.y + blk.h; gy += 24) {
        fillGfx.moveTo(blk.x, gy).lineTo(blk.x + blk.w, gy).stroke({ width: 1, color: 0x25355a });
      }
    }

    // Solid floor backing underneath Section 09 Wall Shaft bay (leaving shaft room itself open sky!)
    fillGfx.rect(5680, 380, 420, 140).fill(0x1b2640);
    for (let gx = 5688; gx < 6100; gx += 24) {
      fillGfx.moveTo(gx, 380).lineTo(gx, 520).stroke({ width: 1, color: 0x25355a });
    }
    for (let gy = 404; gy < 520; gy += 24) {
      fillGfx.moveTo(5680, gy).lineTo(6100, gy).stroke({ width: 1, color: 0x25355a });
    }

    // 2. Filled solid terrain chains (skip SHAFT curves and loop arcs — drawn as clean architectural bands!)
    for (const ch of this.world.chains) {
      if (ch.kind === "SOLID" && ch.style !== "SHAFT" && ch.fillBottomY !== undefined) {
        const pts: number[] = [];
        for (const p of ch.points) {
          pts.push(p.x, p.y);
        }
        const last = ch.points[ch.points.length - 1];
        const first = ch.points[0];
        pts.push(last.x, ch.fillBottomY, first.x, ch.fillBottomY);
        fillGfx.poly(pts).fill(0x1b2640);

        // Crisp 24px vertical + horizontal architectural grid inside solid terrain for high-speed motion reference
        const minYFill = Math.min(...ch.points.map((pt) => pt.y));
        for (let gy = Math.ceil((minYFill + 8) / 24) * 24; gy < ch.fillBottomY; gy += 24) {
          // Draw faint horizontal tick segments where clearly below surface
          for (let i = 0; i < ch.segments.length; i++) {
            const seg = ch.segments[i];
            if (seg.maxY + 6 < gy) {
              fillGfx.moveTo(seg.minX, gy).lineTo(seg.maxX, gy).stroke({ width: 1, color: 0x233354 });
            }
          }
        }
        for (let i = 0; i < ch.segments.length; i++) {
          const seg = ch.segments[i];
          const xStart = Math.ceil(seg.minX / 24) * 24;
          for (let x = xStart; x <= seg.maxX; x += 24) {
            const t = Math.abs(seg.bx - seg.ax) > 1e-4 ? (x - seg.ax) / (seg.bx - seg.ax) : 0;
            const sy = seg.ay + (seg.by - seg.ay) * Math.max(0, Math.min(1, t));
            if (sy < ch.fillBottomY) {
              fillGfx.moveTo(x, sy + 4).lineTo(x, ch.fillBottomY).stroke({ width: 1, color: 0x25355a });
            }
          }
        }
      }
    }

    // 3. Catwalk / Floating Island architectural girders with glowing cyan Antigrav undersides
    for (const cw of this.world.catwalkVisuals) {
      fillGfx.rect(cw.x, cw.y, cw.w, cw.h).fill(0x202e4e);
      for (let x = cw.x + 8; x < cw.x + cw.w - 4; x += 16) {
        fillGfx
          .moveTo(x - 6, cw.y + cw.h - 2)
          .lineTo(x + 2, cw.y + 2)
          .lineTo(x + 8, cw.y + cw.h - 2)
          .stroke({ width: 1, color: 0x2f4370 });
      }
      edgeGfx.moveTo(cw.x, cw.y + 1).lineTo(cw.x + cw.w, cw.y + 1).stroke({ width: 2, color: 0x4da6ff });
      edgeGfx.moveTo(cw.x, cw.y).lineTo(cw.x + cw.w, cw.y).stroke({ width: 1, color: 0xa6d4ff });
      edgeGfx
        .moveTo(cw.x, cw.y + cw.h - 1)
        .lineTo(cw.x + cw.w, cw.y + cw.h - 1)
        .stroke({ width: 2, color: 0x52f0ff });
    }

    // 4. Crisp high-contrast edge crust on all surface chains
    for (const ch of this.world.chains) {
      if (ch.kind === "CEILING") continue;
      if (ch.id === "left_boundary") {
        // Subtle architectural bulkhead frame instead of blazing bright laser line
        edgeGfx.moveTo(ch.points[0].x, ch.points[0].y).lineTo(ch.points[1].x, ch.points[1].y).stroke({ width: 2, color: 0x25355a });
        continue;
      }
      const col = this.styleColor(ch.style);
      if (ch.kind === "LOOP_A" || ch.kind === "LOOP_B") {
        for (const s of ch.segments) {
          if (Math.abs(s.ay - 380) < 0.5 && Math.abs(s.by - 380) < 0.5) continue;
          const ox = -s.nx * 8;
          const oy = -s.ny * 8;
          edgeGfx
            .moveTo(s.ax + ox * 0.5, s.ay + oy * 0.5)
            .lineTo(s.bx + ox * 0.5, s.by + oy * 0.5)
            .stroke({ width: 10, color: ch.kind === "LOOP_A" ? 0x223257 : 0x2a3d66 });
          edgeGfx
            .moveTo(s.ax + ox, s.ay + oy)
            .lineTo(s.bx + ox, s.by + oy)
            .stroke({ width: 1, color: 0x4764a0 });
        }
      } else if (ch.id === "wall_shaft_right") {
        // Crisp outward architectural backing band for the curved vertical wall-shaft & ceiling arch!
        for (const s of ch.segments) {
          const ox = -s.nx * 14;
          const oy = -s.ny * 14;
          edgeGfx
            .moveTo(s.ax + ox * 0.5, s.ay + oy * 0.5)
            .lineTo(s.bx + ox * 0.5, s.by + oy * 0.5)
            .stroke({ width: 14, color: 0x1e2c4c });
        }
      }
      edgeGfx.moveTo(ch.points[0].x, ch.points[0].y);
      for (let i = 1; i < ch.points.length; i++) {
        edgeGfx.lineTo(ch.points[i].x, ch.points[i].y);
      }
      edgeGfx.stroke({ width: 3, color: col.main });
      edgeGfx.moveTo(ch.points[0].x, ch.points[0].y);
      for (let i = 1; i < ch.points.length; i++) {
        edgeGfx.lineTo(ch.points[i].x, ch.points[i].y);
      }
      edgeGfx.stroke({ width: 1, color: col.hi });
    }

    // Minimal crisp architectural zone signs
    const labelStyle = new TextStyle({
      fontFamily: "monospace",
      fontSize: 8,
      fontWeight: "bold",
      fill: 0x6ba6f2,
      letterSpacing: 1,
    });
    const labelsLayer = new Container();
    labelsLayer.alpha = 0.65;
    for (const sign of this.world.zoneSigns) {
      const txt = new Text({ text: sign.label, style: labelStyle });
      txt.x = Math.round(sign.x);
      txt.y = Math.round(sign.y);
      labelsLayer.addChild(txt);
    }

    // Subtle start spawn chevron marker
    const spawnMarker = new Graphics();
    spawnMarker.moveTo(96, 250).lineTo(104, 256).lineTo(96, 260).stroke({ width: 1, color: 0x52f0ff, alpha: 0.4 });
    labelsLayer.addChild(spawnMarker);

    this.worldContainer.addChild(fillGfx);
    this.worldContainer.addChild(edgeGfx);
    this.worldContainer.addChild(labelsLayer);
  }

  update(cam: CameraState, p: PlayerState, timeSec: number, input?: InputSnapshot): void {
    // Parallax starfield & faint architectural space grid
    this.starGfx.clear();
    for (const s of this.stars) {
      const factor = s.layer === 1 ? 0.14 : 0.06;
      const sx = (((s.x - cam.x * factor) % NATIVE_W) + NATIVE_W) % NATIVE_W;
      const sy = (((s.y - cam.y * factor) % NATIVE_H) + NATIVE_H) % NATIVE_H;
      const twinkle = 0.75 + 0.25 * Math.sin(timeSec * 3.0 + s.x * 0.13);
      this.starGfx.rect(Math.floor(sx), Math.floor(sy), s.size, s.size).fill({
        color: s.color,
        alpha: s.alpha * twinkle,
      });
    }

    this.gridGfx.clear();
    const gSize = 48;
    const ox = -(((cam.x * 0.25) % gSize) + gSize) % gSize;
    const oy = -(((cam.y * 0.25) % gSize) + gSize) % gSize;
    for (let x = ox; x <= NATIVE_W; x += gSize) {
      this.gridGfx.moveTo(Math.round(x), 0).lineTo(Math.round(x), NATIVE_H).stroke({ width: 1, color: 0x22335e, alpha: 0.22 });
    }
    for (let y = oy; y <= NATIVE_H; y += gSize) {
      this.gridGfx.moveTo(0, Math.round(y)).lineTo(NATIVE_W, Math.round(y)).stroke({ width: 1, color: 0x22335e, alpha: 0.22 });
    }

    // --- Interactive Map Toys (Boost Pads, Kinetic Springs, Mouse-Aimed Launch Rings) ---
    this.toyGfx.clear();

    // 1. Floor & Ceiling Speed Boost Pads
    for (const pad of this.world.boostPads) {
      const py = pad.onCeiling ? pad.y + 3 : pad.y - 3;
      const triggered = (p.toyCooldowns[pad.id] ?? 0) > 0;
      const halfW = pad.width * 0.5;
      this.toyGfx
        .rect(pad.x - halfW, py - 2, pad.width, 4)
        .fill({ color: triggered ? 0xffffff : 0x162442, alpha: 0.95 });
      this.toyGfx
        .rect(pad.x - halfW, py - 2, pad.width, 4)
        .stroke({ width: 1, color: triggered ? 0xfff2b2 : 0x52f0ff });

      // Animated scrolling chevrons pointing in pad.dirX
      const scroll = ((timeSec * 42) % 12) * pad.dirX;
      const chevCol = triggered ? 0xfff2b2 : 0xffd666;
      for (let cx = pad.x - halfW + 6; cx <= pad.x + halfW - 6; cx += 12) {
        let px = cx + scroll;
        if (px > pad.x + halfW - 4) px -= pad.width - 8;
        if (px < pad.x - halfW + 4) px += pad.width - 8;
        this.toyGfx
          .moveTo(px - pad.dirX * 3, py - 2)
          .lineTo(px + pad.dirX * 2, py)
          .lineTo(px - pad.dirX * 3, py + 2)
          .stroke({ width: 1.5, color: chevCol });
      }
    }

    // 2. Kinetic Springs (Vertical & 45-deg Diagonal)
    for (const sp of this.world.springs) {
      const cd = p.toyCooldowns[sp.id] ?? 0;
      const ext = cd > 0 ? 5 * (cd / 14) : 0;
      const dx = sp.dirX;
      const dy = sp.dirY;
      const px = -dy;
      const py = dx;
      const baseX = sp.x - dx * 4;
      const baseY = sp.y - dy * 4;
      const padX = sp.x + dx * (3 + ext);
      const padY = sp.y + dy * (3 + ext);

      // Steel base plate
      this.toyGfx
        .moveTo(baseX - px * 8, baseY - py * 8)
        .lineTo(baseX + px * 8, baseY + py * 8)
        .stroke({ width: 3, color: 0x3b5998 });
      // Spring coil strut
      this.toyGfx
        .moveTo(baseX - px * 3, baseY - py * 3)
        .lineTo(padX + px * 3, padY + py * 3)
        .moveTo(baseX + px * 3, baseY + py * 3)
        .lineTo(padX - px * 3, padY - py * 3)
        .stroke({ width: 1.5, color: 0xc4d4ee });
      // High-contrast coral-gold bumper cap
      this.toyGfx
        .moveTo(padX - px * 10, padY - py * 10)
        .lineTo(padX + px * 10, padY + py * 10)
        .stroke({ width: 4, color: cd > 0 ? 0xffffff : 0xff6b3d });
      this.toyGfx
        .moveTo(padX - px * 8, padY - py * 8)
        .lineTo(padX + px * 8, padY + py * 8)
        .stroke({ width: 1.5, color: 0xffd666 });
    }

    // 3. Mouse-Aimed Directional Launch Rings
    for (const lr of this.world.launchRings) {
      const cd = p.toyCooldowns[lr.id] ?? 0;
      const near = Math.hypot(p.x - lr.x, p.y - lr.y) <= 240;
      let aimX = lr.defaultDirX;
      let aimY = lr.defaultDirY;
      if (near && input?.hasMouse) {
        const mx = input.mouseWorldX - lr.x;
        const my = input.mouseWorldY - lr.y;
        const ml = Math.hypot(mx, my);
        if (ml > 6) {
          aimX = mx / ml;
          aimY = my / ml;
        }
      }
      const pulse = 0.72 + 0.22 * Math.sin(timeSec * 5.2);
      const rOuter = cd > 0 ? lr.radius + 4 : lr.radius;
      this.toyGfx
        .circle(lr.x, lr.y, rOuter)
        .stroke({ width: 2.5, color: cd > 0 ? 0xffffff : near ? 0x6cf2ff : 0xb678ff, alpha: pulse });
      this.toyGfx
        .circle(lr.x, lr.y, lr.radius - 4)
        .stroke({ width: 1, color: 0xfff2b2, alpha: pulse * 0.85 });

      // Live directional aim chevron showing exact launch vector!
      const px = -aimY;
      const py = aimX;
      const tipX = lr.x + aimX * (lr.radius + 8);
      const tipY = lr.y + aimY * (lr.radius + 8);
      const backX = lr.x + aimX * (lr.radius + 1);
      const backY = lr.y + aimY * (lr.radius + 1);
      this.toyGfx
        .moveTo(backX + px * 5, backY + py * 5)
        .lineTo(tipX, tipY)
        .lineTo(backX - px * 5, backY - py * 5)
        .stroke({ width: 2, color: cd > 0 ? 0xffffff : near ? 0xffd666 : 0x6cf2ff });
      this.toyGfx.circle(lr.x, lr.y, 3).fill({ color: cd > 0 ? 0xffffff : 0x6cf2ff, alpha: 0.9 });
    }

    // 4. Destructible Environmental Barriers (Crystal & Chitin bulkheads + regen outline)
    for (const b of this.world.barriers) {
      const brokenCd = p.brokenBarriers[b.id] ?? 0;
      if (brokenCd > 0) {
        // Subtle regenerating hologram outline (pulses brighter right before respawn!)
        const regenAlpha = brokenCd < 45 ? 0.35 + 0.25 * Math.sin(timeSec * 22) : 0.18;
        this.toyGfx
          .rect(b.x, b.y, b.w, b.h)
          .stroke({ width: 1, color: b.kind === "CRYSTAL" ? 0xc48cff : 0xe8ac3e, alpha: regenAlpha });
        continue;
      }
      const isCrystal = b.kind === "CRYSTAL";
      const fillCol = isCrystal ? 0x3b2a58 : 0x452b1d;
      const rimCol = isCrystal ? 0xc48cff : 0xe8ac3e;
      const crackCol = isCrystal ? 0x6cf2ff : 0xfff2b2;

      this.toyGfx.rect(b.x, b.y, b.w, b.h).fill({ color: fillCol, alpha: 0.94 });
      this.toyGfx.rect(b.x, b.y, b.w, b.h).stroke({ width: 1.5, color: rimCol });

      // Crisp diagonal fault/crack lines signifying destructibility!
      if (b.orientation === "VERTICAL") {
        for (let cy = b.y + 10; cy < b.y + b.h - 6; cy += 14) {
          this.toyGfx
            .moveTo(b.x + 2, cy)
            .lineTo(b.x + b.w * 0.55, cy + 4)
            .lineTo(b.x + b.w - 2, cy - 2)
            .stroke({ width: 1, color: crackCol, alpha: 0.85 });
        }
      } else {
        for (let cx = b.x + 8; cx < b.x + b.w - 6; cx += 14) {
          this.toyGfx
            .moveTo(cx, b.y + 2)
            .lineTo(cx + 4, b.y + b.h * 0.55)
            .lineTo(cx - 2, b.y + b.h - 2)
            .stroke({ width: 1, color: crackCol, alpha: 0.85 });
        }
      }
    }

    // Glide Valley interactive Slipstream Hoops (Section 08)
    this.ringGfx.clear();
    for (let i = 0; i < this.world.guideRings.length; i++) {
      const gr = this.world.guideRings[i];
      const cd = p.toyCooldowns[gr.id] ?? 0;
      const pulse = cd > 0 ? 1.0 : 0.52 + 0.2 * Math.sin(timeSec * 3.2 + i * 0.9);
      const rx = cd > 0 ? 9 : 7;
      const ry = cd > 0 ? gr.radius + 3 : gr.radius;
      this.ringGfx.ellipse(gr.x, gr.y, rx, ry).stroke({ width: 2, color: cd > 0 ? 0xffffff : 0xffd666, alpha: pulse });
      this.ringGfx
        .ellipse(gr.x, gr.y, rx - 2, ry - 2)
        .stroke({ width: 1, color: cd > 0 ? 0x6cf2ff : 0xfff2b2, alpha: pulse * 0.85 });
    }

    // Grapple Anchor rings + active lock-on highlight
    this.anchorOverlay.clear();
    for (const a of this.world.grappleAnchors) {
      const isTarget = p.grapplePreview?.kind === "anchor" && p.grapplePreview.anchorId === a.id;
      const isLatched = p.grappleActive && p.grappleTarget?.anchorId === a.id;
      const col = isLatched ? 0xffffff : isTarget ? 0x6cf2ff : 0x26c8f0;

      // Outer ring + inner diamond core
      this.anchorOverlay.circle(a.x, a.y, a.radius).stroke({ width: 2, color: col, alpha: isTarget || isLatched ? 1.0 : 0.8 });
      this.anchorOverlay.circle(a.x, a.y, 4).fill(col);
    }

    // Apply subtle speed-coupled zoom and pixel-snapped camera transform!
    this.worldContainer.scale.set(cam.zoom);
    this.worldContainer.x = -Math.round(cam.x * cam.zoom);
    this.worldContainer.y = -Math.round(cam.y * cam.zoom);
  }
}
