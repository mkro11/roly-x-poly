import { Container, Graphics, Text, TextStyle } from "pixi.js";
import { NATIVE_H, NATIVE_W, PHYSICS } from "../constants";
import type { AuxSlot, InputSnapshot } from "../input";
import { getActiveAuxStatus, getAuxName, getAuxResourceStatus } from "../sim/auxMobility";
import type { PlayerState } from "../sim/player";

/**
 * Ultra-clean minimal HUD locked strictly to two elements:
 *  - Top-left: Sleek segmented 4-tier speed/momentum bar (0..18 px/f)
 *  - Bottom-left: Compact 7-slot (8 in BASE mode) Aux Mobility bar with tracked
 *    shot pips, cooldown/overheat sweeps, and fuel/stamina bars
 * Plus a crisp pixel crosshair and brief fade toast on mode/slot changes.
 */
export interface HudVisualSnapshot {
  toastText: string;
  toastTimer: number;
  debugVisible: boolean;
}

export class HudRenderer {
  public readonly container = new Container();
  private readonly barGfx = new Graphics();
  private readonly slotsGfx = new Graphics();
  private readonly cursorGfx = new Graphics();
  private readonly slotLabels: Text[] = [];
  private readonly debugText: Text;
  private readonly toastText: Text;
  private toastTimer = 0;
  private debugVisible = false;

  constructor() {
    this.container.addChild(this.barGfx);
    this.container.addChild(this.slotsGfx);
    this.container.addChild(this.cursorGfx);

    const keyStyle = new TextStyle({
      fontFamily: "monospace",
      fontSize: 6,
      fontWeight: "bold",
      fill: 0x6ba6f2,
    });
    for (let i = 0; i < 8; i++) {
      const lbl = new Text({ text: `${i + 1}`, style: keyStyle });
      lbl.x = 14 + i * 19;
      lbl.y = NATIVE_H - 34;
      this.slotLabels.push(lbl);
      this.container.addChild(lbl);
    }

    this.debugText = new Text({
      text: "",
      style: new TextStyle({
        fontFamily: "monospace",
        fontSize: 7,
        fill: 0xc4ffff,
      }),
    });
    this.debugText.x = 8;
    this.debugText.y = 20;
    this.debugText.visible = false;
    this.container.addChild(this.debugText);

    this.toastText = new Text({
      text: "",
      style: new TextStyle({
        fontFamily: "monospace",
        fontSize: 7,
        fontWeight: "bold",
        fill: 0xfff2b2,
      }),
    });
    this.toastText.anchor.set(1, 1);
    this.toastText.x = NATIVE_W - 8;
    this.toastText.y = NATIVE_H - 10;
    this.toastText.alpha = 0;
    this.container.addChild(this.toastText);
  }

  toggleDebug(): void {
    this.debugVisible = !this.debugVisible;
    this.debugText.visible = this.debugVisible;
  }

  showToast(msg: string): void {
    this.toastText.text = msg;
    this.toastTimer = 110;
  }

  public clearToast(): void {
    this.toastTimer = 0;
    this.toastText.alpha = 0;
    this.toastText.text = "";
  }

  public stepTick(): void {
    if (this.toastTimer > 0) {
      this.toastTimer--;
    }
  }

  public reset(): void {
    this.clearToast();
    this.debugVisible = false;
    this.debugText.visible = false;
    this.debugText.text = "";
  }

  public captureState(): HudVisualSnapshot {
    return {
      toastText: this.toastText.text,
      toastTimer: this.toastTimer,
      debugVisible: this.debugVisible,
    };
  }

  public restoreState(snap: HudVisualSnapshot): void {
    this.toastText.text = snap.toastText;
    this.toastTimer = snap.toastTimer;
    this.toastText.alpha = snap.toastTimer > 0 ? Math.min(1, snap.toastTimer / 25) : 0;
    this.debugVisible = snap.debugVisible;
    this.debugText.visible = snap.debugVisible;
  }

  private drawIcon(slot: AuxSlot, cx: number, cy: number, active: boolean): void {
    const col = active ? 0xfff2b2 : 0x6ba6f2;
    const accent = active ? 0x6cf2ff : 0x3b5998;
    const g = this.slotsGfx;

    switch (slot) {
      case 1: // Grapple Hook
        g.moveTo(cx - 4, cy + 3).lineTo(cx + 2, cy - 3).stroke({ width: 1.5, color: accent });
        g.moveTo(cx, cy - 4).lineTo(cx + 4, cy - 4).lineTo(cx + 4, cy).stroke({ width: 1.5, color: col });
        g.rect(cx - 5, cy + 2, 2, 2).fill(col);
        break;
      case 2: // Chitin Glider
        g.poly([cx - 5, cy - 1, cx - 1, cy - 4, cx + 5, cy + 1, cx + 1, cy + 1]).fill(accent);
        g.poly([cx - 4, cy + 2, cx, cy, cx + 3, cy + 3]).fill(col);
        break;
      case 3: // Mag-Flux Antigrav
        g.circle(cx, cy, 3.5).stroke({ width: 1.5, color: active ? 0xb678ff : 0x5c4799 });
        g.moveTo(cx, cy - 5).lineTo(cx - 2, cy - 3).moveTo(cx, cy - 5).lineTo(cx + 2, cy - 3).stroke({ width: 1, color: col });
        g.moveTo(cx, cy + 5).lineTo(cx - 2, cy + 3).moveTo(cx, cy + 5).lineTo(cx + 2, cy + 3).stroke({ width: 1, color: col });
        break;
      case 4: // Phase-Blink Warp Bolt
        g.moveTo(cx - 4, cy + 4).lineTo(cx, cy - 1).lineTo(cx - 1, cy - 1).lineTo(cx + 4, cy - 4).stroke({ width: 1.5, color: active ? 0xc48cff : 0x5c4799 });
        g.circle(cx + 3, cy - 3, 2).fill(col);
        break;
      case 5: // Recoil-Lance / Kinetic Pogo
        g.moveTo(cx - 4, cy + 4).lineTo(cx + 3, cy - 3).stroke({ width: 1.5, color: col });
        g.moveTo(cx - 5, cy + 1).lineTo(cx - 1, cy + 5).stroke({ width: 2, color: active ? 0xff9a3c : 0x4764a0 });
        g.circle(cx + 3, cy - 3, 1.5).fill(accent);
        break;
      case 6: // Sub-Drill Cone
        g.poly([cx - 4, cy - 3, cx + 5, cy, cx - 4, cy + 3]).fill(active ? 0xffd666 : 0x4764a0);
        g.moveTo(cx - 2, cy - 2).lineTo(cx, cy + 2).stroke({ width: 1, color: 0x0b1021 });
        break;
      case 7: // Ion Thruster Flame
        g.poly([cx - 4, cy - 2, cx + 4, cy, cx - 4, cy + 2]).fill(accent);
        g.rect(cx - 5, cy - 3, 3, 6).fill(col);
        break;
      case 8: // Gyro-Shell Ball (BASE mode only)
        g.circle(cx, cy, 4).stroke({ width: 1.5, color: col });
        g.arc(cx, cy, 2, 0, Math.PI * 1.4).stroke({ width: 1, color: accent });
        break;
    }
  }

  update(p: PlayerState, input?: InputSnapshot): void {
    const g = this.barGfx;
    g.clear();
    const bx = 8;
    const by = 8;
    const bw = 74;
    const bh = 7;

    g.rect(bx - 1, by - 1, bw + 2, bh + 2).fill({ color: 0x080d1b, alpha: 0.92 });
    g.rect(bx - 1, by - 1, bw + 2, bh + 2).stroke({ width: 1, color: 0x2f5eb5 });

    const speed = Math.hypot(p.vx, p.vy);
    const ratio = Math.min(1, speed / 18.0);
    const segments = 12;
    const segW = 5;
    const filled = Math.round(ratio * segments);
    for (let i = 0; i < segments; i++) {
      const sx = bx + 1 + i * (segW + 1);
      if (i < filled) {
        const col = i >= 7 ? 0xffffff : i >= 4 ? 0xffd666 : 0x26c8f0;
        g.rect(sx, by + 1, segW, bh - 2).fill(col);
      } else {
        g.rect(sx, by + 1, segW, bh - 2).fill({ color: 0x1e2c4a, alpha: 0.65 });
      }
    }

    const maxSlots = p.speciesMode === "ROLY" ? 7 : 8;
    const sg = this.slotsGfx;
    sg.clear();
    const flashHot = (p.ticks >> 2) % 2 === 0;

    for (let i = 0; i < 8; i++) {
      const visible = i < maxSlots;
      this.slotLabels[i].visible = visible;
      if (!visible) continue;

      const s = (i + 1) as AuxSlot;
      const active = p.activeAux === s;
      const st = getAuxResourceStatus(p, s);
      const sx = 8 + i * 19;
      const sy = NATIVE_H - 25;

      const borderCol = st.overheated
        ? flashHot
          ? 0xff5a52
          : 0xff9a3c
        : active
          ? 0x6cf2ff
          : 0x2a3f6e;
      sg.rect(sx, sy, 16, 16).fill({
        color: st.overheated ? 0x38151d : active ? 0x1a2d54 : 0x0b1021,
        alpha: active ? 0.94 : 0.76,
      });
      this.drawIcon(s, sx + 8, sy + 7, active);

      // Vertical cooldown / overheat sweep overlay inside slot box
      const cd = Math.max(0, Math.min(1, st.cooldownRatio ?? 0));
      if (cd > 0.02) {
        const h = Math.max(1, Math.round(14 * cd));
        sg.rect(sx + 1, sy + 15 - h, 14, h).fill({
          color: st.overheated ? 0xff453a : 0x060914,
          alpha: st.overheated ? 0.42 : 0.56,
        });
      }

      // Crisp border on top of sweep
      sg.rect(sx, sy, 16, 16).stroke({ width: active ? 1.5 : 1, color: borderCol });

      // Discrete shot / charge pips along top-left edge for charge-based items!
      if (st.maxCharges && st.maxCharges > 0) {
        const ready = st.charges ?? 0;
        for (let c = 0; c < st.maxCharges; c++) {
          const px = sx + 2 + c * 4;
          const py = sy + 2;
          const filledPip = c < ready;
          sg.rect(px, py, 3, 2).fill(
            filledPip ? (active ? 0xfff2b2 : 0x6cf2ff) : 0x1b2847
          );
        }
      }

      // Integrated resource / recharge / fuel / overheat bar directly under slot!
      const isDepleted =
        st.overheated ||
        st.active ||
        st.ratio < 0.99 ||
        (st.maxCharges !== undefined && (st.charges ?? 0) < st.maxCharges);
      if (active || isDepleted) {
        const barY = sy + 18;
        const clamped = Math.max(0, Math.min(1, st.ratio));
        sg.rect(sx, barY, 16, 3).fill({ color: 0x080d1b, alpha: 0.92 });
        if (clamped > 0.02) {
          const fillCol = st.overheated
            ? flashHot
              ? 0xff5a52
              : 0xff9a3c
            : (st.secondaryRatio ?? 0) >= PHYSICS.glideSwoopSnapThreshold
              ? 0xffd666
              : st.kind === "CHARGES" && (st.charges ?? 0) === 0
                ? 0xff9a3c
                : clamped > 0.28
                  ? 0x6cf2ff
                  : 0xff9a3c;
          sg.rect(sx + 1, barY + 1, Math.max(1, Math.round(14 * clamped)), 1).fill(fillCol);
        }
      }
    }

    // Crisp minimal pixel aim crosshair at mouse position
    this.cursorGfx.clear();
    if (input?.hasMouse) {
      const mx = Math.round(input.mouseScreenX);
      const my = Math.round(input.mouseScreenY);
      this.cursorGfx
        .moveTo(mx - 4, my).lineTo(mx - 2, my)
        .moveTo(mx + 2, my).lineTo(mx + 4, my)
        .moveTo(mx, my - 4).lineTo(mx, my - 2)
        .moveTo(mx, my + 2).lineTo(mx, my + 4)
        .stroke({ width: 1, color: 0x6cf2ff, alpha: 0.85 });
      this.cursorGfx.rect(mx, my, 1, 1).fill(0xffffff);
    }

    if (this.toastTimer > 0) {
      this.toastText.alpha = Math.min(1, this.toastTimer / 25);
    } else {
      this.toastText.alpha = 0;
    }

    if (this.debugVisible) {
      const spd = Math.hypot(p.vx, p.vy);
      const tier = spd >= PHYSICS.hyperSpeedThreshold ? "HYPER" : spd >= PHYSICS.overdriveThreshold ? "MACH" : "BASE";
      const st = getActiveAuxStatus(p);
      const resStr = st.overheated
        ? "HEAT"
        : st.maxCharges !== undefined
          ? `${st.charges}/${st.maxCharges}`
          : `${Math.round(st.ratio * 100)}%`;
      this.debugText.text =
        `${p.speciesMode}(${p.rollMode}) +${p.speedUpgradeStacks} | ${tier} ${spd.toFixed(2)} | ` +
        `[${p.activeAux}] ${getAuxName(p.activeAux)} (${resStr}) | ${p.animState} | L${p.loopLayer} G${p.gravDir}`;
    }
  }
}
