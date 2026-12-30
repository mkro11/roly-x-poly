import { CAMERA, NATIVE_H, NATIVE_W } from "../constants";
import type { GymWorld } from "../world/geometry";
import type { PlayerState } from "./player";

export interface CameraState {
  x: number; // top-left world X
  y: number; // top-left world Y
  focalX: number; // center world X
  focalY: number; // center world Y
  lookahead: number;
  zoom: number;
}

export function createCamera(p: PlayerState, world: GymWorld): CameraState {
  const cam: CameraState = {
    x: 0,
    y: 0,
    focalX: p.x,
    focalY: p.y - CAMERA.baseOffsetY,
    lookahead: 0,
    zoom: CAMERA.zoomBase,
  };
  snapCamera(cam, p, world);
  return cam;
}

export function snapCamera(cam: CameraState, p: PlayerState, world: GymWorld): void {
  cam.lookahead = 0;
  cam.zoom = CAMERA.zoomBase;
  cam.focalX = p.x;
  cam.focalY = p.y - CAMERA.baseOffsetY;
  const viewW = NATIVE_W / cam.zoom;
  const viewH = NATIVE_H / cam.zoom;
  cam.x = Math.max(world.bounds.minX, Math.min(world.bounds.maxX - viewW, cam.focalX - viewW * 0.5));
  cam.y = Math.max(world.bounds.minY, Math.min(world.bounds.maxY - viewH, cam.focalY - viewH * 0.5));
}

/**
 * Sonic Mania focal camera box + subtle dynamic zoom-out:
 * - Slight 0.88x baseline zoom-out for wider map visibility, easing smoothly to 0.78x at Tier 3/4 Hyper-Speed
 * - 16px horizontal deadzone + smooth high-speed lookahead (+48..74px)
 * - ±32px vertical deadzone tightening smoothly toward 0 when moving fast on ground
 * - max 22px/f pan speed (instant snap only on respawn)
 */
export function updateCamera(cam: CameraState, p: PlayerState, world: GymWorld): void {
  // Smooth speed-coupled zoom-out (0.88x base -> 0.78x at Hyper-Speed)
  const absSpeed = Math.hypot(p.vx, p.vy);
  const speedT = Math.max(0, Math.min(1, (absSpeed - 6.0) / 8.0));
  const targetZoom = CAMERA.zoomBase - (CAMERA.zoomBase - CAMERA.zoomHyper) * speedT;
  cam.zoom += (targetZoom - cam.zoom) * CAMERA.zoomLerp;

  // Dynamic horizontal lookahead: widens smoothly from 48px (Overdrive) to 74px (Hyper-Speed)!
  let targetLook = 0;
  const speedX = p.vx;
  const maxLook = absSpeed >= 9.5 ? CAMERA.lookaheadHyperMax : CAMERA.lookaheadBaseMax;
  if (Math.abs(speedX) > CAMERA.lookaheadThreshold) {
    targetLook =
      Math.sign(speedX) *
      Math.min(maxLook, ((Math.abs(speedX) - CAMERA.lookaheadThreshold) / 4.5) * maxLook);
  }
  if (cam.lookahead < targetLook) {
    cam.lookahead = Math.min(targetLook, cam.lookahead + CAMERA.lookaheadRate);
  } else if (cam.lookahead > targetLook) {
    cam.lookahead = Math.max(targetLook, cam.lookahead - CAMERA.lookaheadRate);
  }

  // Horizontal deadzone box
  const desiredX = p.x + cam.lookahead;
  const dx = desiredX - cam.focalX;
  if (dx > CAMERA.hDeadzone) {
    cam.focalX += Math.min(CAMERA.maxSpeed, dx - CAMERA.hDeadzone);
  } else if (dx < -CAMERA.hDeadzone) {
    cam.focalX += Math.max(-CAMERA.maxSpeed, dx + CAMERA.hDeadzone);
  }

  // Vertical deadzone box (tightens cleanly at high ground speed!)
  const desiredY = p.y - (p.gravDir === 1 ? CAMERA.baseOffsetY : -CAMERA.baseOffsetY);
  const dy = desiredY - cam.focalY;
  const vDead = p.grounded
    ? Math.max(4, CAMERA.vDeadzone * (1 - Math.min(1, Math.abs(p.groundSpeed) / 6.0)))
    : CAMERA.vDeadzone;

  if (dy > vDead) {
    cam.focalY += Math.min(CAMERA.maxSpeed, dy - vDead);
  } else if (dy < -vDead) {
    cam.focalY += Math.max(-CAMERA.maxSpeed, dy + vDead);
  }

  // Clamp camera smoothly inside gym world bounds using zoomed viewport dimensions
  const viewW = NATIVE_W / cam.zoom;
  const viewH = NATIVE_H / cam.zoom;
  cam.x = Math.max(world.bounds.minX, Math.min(world.bounds.maxX - viewW, cam.focalX - viewW * 0.5));
  cam.y = Math.max(world.bounds.minY, Math.min(world.bounds.maxY - viewH, cam.focalY - viewH * 0.5));
}
