import { NATIVE_H, NATIVE_W } from "./constants";

export type AuxSlot = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export interface InputSnapshot {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  downPressed: boolean;
  downReleased: boolean;
  dropThroughPressed: boolean;
  jumpHeld: boolean;
  jumpPressed: boolean;
  jumpReleased: boolean;
  auxHeld: boolean;
  auxPressed: boolean;
  auxReleased: boolean;
  reelInHeld: boolean;
  selectAux: AuxSlot | null;
  toggleSpeciesPressed: boolean;
  toggleRollModePressed: boolean;
  cycleSpeedUpgradePressed: boolean;
  respawnPressed: boolean;
  mutePressed: boolean;
  debugTogglePressed: boolean;
  hasMouse: boolean;
  mouseScreenX: number;
  mouseScreenY: number;
  mouseWorldX: number;
  mouseWorldY: number;
}

export function createEmptyInput(): InputSnapshot {
  return {
    left: false,
    right: false,
    up: false,
    down: false,
    downPressed: false,
    downReleased: false,
    dropThroughPressed: false,
    jumpHeld: false,
    jumpPressed: false,
    jumpReleased: false,
    auxHeld: false,
    auxPressed: false,
    auxReleased: false,
    reelInHeld: false,
    selectAux: null,
    toggleSpeciesPressed: false,
    toggleRollModePressed: false,
    cycleSpeedUpgradePressed: false,
    respawnPressed: false,
    mutePressed: false,
    debugTogglePressed: false,
    hasMouse: false,
    mouseScreenX: NATIVE_W * 0.5,
    mouseScreenY: NATIVE_H * 0.5,
    mouseWorldX: 0,
    mouseWorldY: 0,
  };
}

/**
 * Keyboard + mouse input manager strictly separating persistent `held` state
 * from per-tick edge buffers (`pressed`/`released`).
 * - Jump: Space / Z (W / ArrowUp unbound so they cleanly reel in Grapple & never fight Antigrav)
 * - Roll/Slide/Crouch: S / ArrowDown (double-tap S on one-way catwalk drops through!)
 * - Aux Mobility: Mouse Left-Click (aimed at cursor) + E / X / Shift / K fallback
 * - Grapple Reel-In: W / ArrowUp / Right-Click
 * - Switch Aux: Scroll Wheel / 1-7 (1-8 in BASE mode) / clicking bottom-left HUD icon
 * - Gym Toggles: Tab (ROLY vs BASE), C (Roll HOLD vs TOGGLE), U (Speed Upgrade +0/+2/+5)
 */
export class InputManager {
  private held = new Set<string>();
  private pressedEdge = new Set<string>();
  private releasedEdge = new Set<string>();
  private pendingAuxSlot: AuxSlot | null = null;
  private currentSlotTracker: AuxSlot = 1;
  private maxSlots = 7;
  private lastDownPressMs = 0;
  private pendingDropThrough = false;

  private hasMouse = false;
  private mouseScreenX = NATIVE_W * 0.5;
  private mouseScreenY = NATIVE_H * 0.5;
  private mouseLeftHeld = false;
  private mouseLeftPressed = false;
  private mouseLeftReleased = false;
  private mouseRightHeld = false;

  private canvas: HTMLCanvasElement | null = null;
  private targetWin: Window | null = null;

  private onKeyDownBound: (e: KeyboardEvent) => void;
  private onKeyUpBound: (e: KeyboardEvent) => void;
  private onBlurBound: () => void;
  private onPointerMoveBound: (e: PointerEvent) => void;
  private onPointerDownBound: (e: PointerEvent) => void;
  private onPointerUpBound: (e: PointerEvent) => void;
  private onPointerLeaveBound: () => void;
  private onWheelBound: (e: WheelEvent) => void;
  private onContextMenuBound: (e: MouseEvent) => void;

  private readonly preventDefaultCodes = new Set([
    "ArrowLeft",
    "ArrowRight",
    "ArrowUp",
    "ArrowDown",
    "Space",
    "Tab",
  ]);

  constructor() {
    this.onKeyDownBound = (e) => this.handleKeyDown(e);
    this.onKeyUpBound = (e) => this.handleKeyUp(e);
    this.onBlurBound = () => {
      this.held.clear();
      this.mouseLeftHeld = false;
      this.mouseRightHeld = false;
    };
    this.onPointerMoveBound = (e) => this.updateMousePos(e);
    this.onPointerDownBound = (e) => this.handlePointerDown(e);
    this.onPointerUpBound = (e) => this.handlePointerUp(e);
    this.onPointerLeaveBound = () => {
      this.hasMouse = false;
    };
    this.onWheelBound = (e) => this.handleWheel(e);
    this.onContextMenuBound = (e) => e.preventDefault();
  }

  setCurrentSlot(slot: AuxSlot, maxSlots = 7): void {
    this.currentSlotTracker = slot;
    this.maxSlots = maxSlots;
  }

  attach(target: Window = window, canvas?: HTMLCanvasElement): void {
    this.targetWin = target;
    target.addEventListener("keydown", this.onKeyDownBound, { passive: false });
    target.addEventListener("keyup", this.onKeyUpBound);
    target.addEventListener("blur", this.onBlurBound);
    target.addEventListener("pointerup", this.onPointerUpBound);
    if (canvas) {
      this.canvas = canvas;
      canvas.addEventListener("pointermove", this.onPointerMoveBound);
      canvas.addEventListener("pointerdown", this.onPointerDownBound);
      canvas.addEventListener("pointerleave", this.onPointerLeaveBound);
      canvas.addEventListener("wheel", this.onWheelBound, { passive: false });
      canvas.addEventListener("contextmenu", this.onContextMenuBound);
    }
  }

  detach(): void {
    if (this.targetWin) {
      this.targetWin.removeEventListener("keydown", this.onKeyDownBound);
      this.targetWin.removeEventListener("keyup", this.onKeyUpBound);
      this.targetWin.removeEventListener("blur", this.onBlurBound);
      this.targetWin.removeEventListener("pointerup", this.onPointerUpBound);
    }
    if (this.canvas) {
      this.canvas.removeEventListener("pointermove", this.onPointerMoveBound);
      this.canvas.removeEventListener("pointerdown", this.onPointerDownBound);
      this.canvas.removeEventListener("pointerleave", this.onPointerLeaveBound);
      this.canvas.removeEventListener("wheel", this.onWheelBound);
      this.canvas.removeEventListener("contextmenu", this.onContextMenuBound);
    }
  }

  private updateMousePos(e: PointerEvent): void {
    if (!this.canvas) return;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    this.mouseScreenX = Math.max(0, Math.min(NATIVE_W, ((e.clientX - rect.left) / rect.width) * NATIVE_W));
    this.mouseScreenY = Math.max(0, Math.min(NATIVE_H, ((e.clientY - rect.top) / rect.height) * NATIVE_H));
    this.hasMouse = true;
  }

  private hitHudSlot(sx: number, sy: number): AuxSlot | null {
    for (let i = 0; i < this.maxSlots; i++) {
      const bx = 8 + i * 19;
      const by = NATIVE_H - 24;
      if (sx >= bx && sx <= bx + 16 && sy >= by && sy <= by + 16) {
        return (i + 1) as AuxSlot;
      }
    }
    return null;
  }

  private handlePointerDown(e: PointerEvent): void {
    this.updateMousePos(e);
    if (e.button === 2) {
      this.mouseRightHeld = true;
      return;
    }
    if (e.button === 0) {
      const hitSlot = this.hitHudSlot(this.mouseScreenX, this.mouseScreenY);
      if (hitSlot !== null) {
        this.pendingAuxSlot = hitSlot;
        this.currentSlotTracker = hitSlot;
        return;
      }
      if (!this.mouseLeftHeld) {
        this.mouseLeftHeld = true;
        this.mouseLeftPressed = true;
      }
    }
  }

  private handlePointerUp(e: PointerEvent): void {
    if (e.button === 2) {
      this.mouseRightHeld = false;
      return;
    }
    if (e.button === 0 && this.mouseLeftHeld) {
      this.mouseLeftHeld = false;
      this.mouseLeftReleased = true;
    }
  }

  private handleWheel(e: WheelEvent): void {
    e.preventDefault();
    if (Math.abs(e.deltaY) < 1) return;
    const step = e.deltaY > 0 ? 1 : -1;
    const count = this.maxSlots;
    const next = ((((this.currentSlotTracker - 1 + step) % count) + count) % count) + 1;
    this.currentSlotTracker = next as AuxSlot;
    this.pendingAuxSlot = next as AuxSlot;
  }

  private handleKeyDown(e: KeyboardEvent): void {
    const code = e.code;
    if (this.preventDefaultCodes.has(code)) {
      e.preventDefault();
    }
    if (!this.held.has(code)) {
      this.held.add(code);
      this.pressedEdge.add(code);
      if (code === "KeyS" || code === "ArrowDown") {
        const now = performance.now();
        if (now - this.lastDownPressMs < 280) {
          this.pendingDropThrough = true;
          this.lastDownPressMs = 0;
        } else {
          this.lastDownPressMs = now;
        }
      }
      if (code.startsWith("Digit") && code.length === 6) {
        const n = Number(code[5]);
        if (n >= 1 && n <= this.maxSlots) {
          this.pendingAuxSlot = n as AuxSlot;
          this.currentSlotTracker = n as AuxSlot;
        }
      }
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    const code = e.code;
    if (this.held.has(code)) {
      this.held.delete(code);
      this.releasedEdge.add(code);
    }
  }

  private anyHeld(codes: string[]): boolean {
    for (const c of codes) {
      if (this.held.has(c)) return true;
    }
    return false;
  }

  private anyEdge(edgeSet: Set<string>, codes: string[]): boolean {
    for (const c of codes) {
      if (edgeSet.has(c)) return true;
    }
    return false;
  }

  consumeTick(camX = 0, camY = 0, camZoom = 1): InputSnapshot {
    const jumpCodes = ["Space", "KeyZ"];
    const downCodes = ["ArrowDown", "KeyS"];
    const kbAuxCodes = ["KeyE", "KeyX", "ShiftLeft", "ShiftRight", "KeyK"];

    const auxHeld = this.mouseLeftHeld || this.anyHeld(kbAuxCodes);
    const auxPressed = this.mouseLeftPressed || this.anyEdge(this.pressedEdge, kbAuxCodes);
    const auxReleased =
      (this.mouseLeftReleased && !this.anyHeld(kbAuxCodes)) ||
      (this.anyEdge(this.releasedEdge, kbAuxCodes) && !this.mouseLeftHeld);

    const upHeld = this.anyHeld(["ArrowUp", "KeyW"]);
    const invZoom = camZoom > 0.05 ? 1 / camZoom : 1;

    const snap: InputSnapshot = {
      left: this.anyHeld(["ArrowLeft", "KeyA"]),
      right: this.anyHeld(["ArrowRight", "KeyD"]),
      up: upHeld,
      down: this.anyHeld(downCodes),
      downPressed: this.anyEdge(this.pressedEdge, downCodes),
      downReleased: this.anyEdge(this.releasedEdge, downCodes),
      dropThroughPressed: this.pendingDropThrough,
      jumpHeld: this.anyHeld(jumpCodes),
      jumpPressed: this.anyEdge(this.pressedEdge, jumpCodes),
      jumpReleased: this.anyEdge(this.releasedEdge, jumpCodes),
      auxHeld,
      auxPressed,
      auxReleased,
      reelInHeld: upHeld || this.mouseRightHeld,
      selectAux: this.pendingAuxSlot,
      toggleSpeciesPressed: this.pressedEdge.has("Tab"),
      toggleRollModePressed: this.pressedEdge.has("KeyC"),
      cycleSpeedUpgradePressed: this.pressedEdge.has("KeyU"),
      respawnPressed: this.pressedEdge.has("KeyR"),
      mutePressed: this.pressedEdge.has("KeyM"),
      debugTogglePressed: this.pressedEdge.has("F3"),
      hasMouse: this.hasMouse,
      mouseScreenX: this.mouseScreenX,
      mouseScreenY: this.mouseScreenY,
      mouseWorldX: camX + this.mouseScreenX * invZoom,
      mouseWorldY: camY + this.mouseScreenY * invZoom,
    };

    this.pressedEdge.clear();
    this.releasedEdge.clear();
    this.mouseLeftPressed = false;
    this.mouseLeftReleased = false;
    this.pendingAuxSlot = null;
    this.pendingDropThrough = false;
    return snap;
  }
}
