export interface Vec2 {
  x: number;
  y: number;
}

export type ChainKind = "SOLID" | "ONE_WAY" | "CEILING" | "WALL" | "LOOP_A" | "LOOP_B";

export type ChainLayer = "ANY" | 0 | 1;

export type ChainStyle = "DEFAULT" | "ACCENT" | "CATWALK" | "LOOP" | "SHAFT";

export interface Segment {
  index: number;
  chainId: string;
  ax: number;
  ay: number;
  bx: number;
  by: number;
  tx: number;
  ty: number;
  /** Outward normal = (ty, -tx): UP for left->right floors, DOWN for right->left ceilings, INWARD for CCW loops. */
  nx: number;
  ny: number;
  length: number;
  angle: number; // atan2(ty, tx)
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface SurfaceChain {
  id: string;
  kind: ChainKind;
  layer: ChainLayer;
  style: ChainStyle;
  points: Vec2[];
  segments: Segment[];
  /** Optional smooth closed/open visual thickness for placeholder geometry blocks. */
  fillBottomY?: number;
  fillTopY?: number;
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
}

export interface LoopSensor {
  id: string;
  x: number;
  y: number;
  radius: number;
  setLayer: 0 | 1;
  /** Optional direction condition: only trigger when moving right/left/up/down or matching current layer */
  requireLayer?: 0 | 1;
  minVx?: number;
  maxVx?: number;
}

export interface GrappleAnchor {
  id: string;
  x: number;
  y: number;
  radius: number;
}

export interface GuideRing {
  id: string;
  x: number;
  y: number;
  radius: number;
  boost: number;
}

export interface KineticSpring {
  id: string;
  x: number;
  y: number;
  dirX: number;
  dirY: number;
  power: number;
  radius: number;
}

export interface LaunchRing {
  id: string;
  x: number;
  y: number;
  radius: number;
  defaultDirX: number;
  defaultDirY: number;
  speed: number;
}

export interface BoostPad {
  id: string;
  x: number;
  y: number;
  width: number;
  dirX: 1 | -1;
  minSpeed: number;
  onCeiling?: boolean;
}

export interface DestructibleBarrier {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  orientation: "VERTICAL" | "HORIZONTAL";
  kind: "CRYSTAL" | "CHITIN";
}

export interface ZoneSign {
  x: number;
  y: number;
  label: string;
}

export interface SolidBlock {
  x: number;
  y: number;
  w: number;
  h: number;
  style?: ChainStyle;
}

export interface GymWorld {
  chains: SurfaceChain[];
  chainMap: Map<string, SurfaceChain>;
  loopSensors: LoopSensor[];
  grappleAnchors: GrappleAnchor[];
  guideRings: GuideRing[];
  springs: KineticSpring[];
  launchRings: LaunchRing[];
  boostPads: BoostPad[];
  barriers: DestructibleBarrier[];
  zoneSigns: ZoneSign[];
  visualBlocks: SolidBlock[];
  catwalkVisuals: { x: number; y: number; w: number; h: number }[];
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
}

export function buildChain(
  id: string,
  points: Vec2[],
  kind: ChainKind,
  layer: ChainLayer = "ANY",
  style: ChainStyle = "DEFAULT",
  extras?: { fillBottomY?: number; fillTopY?: number }
): SurfaceChain {
  const segments: Segment[] = [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    if (length < 1e-5) continue;
    const tx = dx / length;
    const ty = dy / length;
    // Screen Y-down: (ty, -tx) points UP for left->right, DOWN for right->left, INWARD for CCW loop
    const nx = ty;
    const ny = -tx;
    segments.push({
      index: segments.length,
      chainId: id,
      ax: a.x,
      ay: a.y,
      bx: b.x,
      by: b.y,
      tx,
      ty,
      nx,
      ny,
      length,
      angle: Math.atan2(ty, tx),
      minX: Math.min(a.x, b.x),
      maxX: Math.max(a.x, b.x),
      minY: Math.min(a.y, b.y),
      maxY: Math.max(a.y, b.y),
    });
  }

  return {
    id,
    kind,
    layer,
    style,
    points,
    segments,
    fillBottomY: extras?.fillBottomY,
    fillTopY: extras?.fillTopY,
    bounds: { minX, maxX, minY, maxY },
  };
}

export function isChainActiveForLayer(chain: SurfaceChain, loopLayer: 0 | 1): boolean {
  if (chain.layer === "ANY") return true;
  return chain.layer === loopLayer;
}

export interface ClosestPointResult {
  chain: SurfaceChain;
  seg: Segment;
  s: number; // distance along segment [0, seg.length]
  x: number;
  y: number;
  dist: number;
  signedDist: number; // dot(p - closest, n)
}

export function closestPointOnSegment(px: number, py: number, seg: Segment): { s: number; x: number; y: number; dist: number; signedDist: number } {
  const vx = px - seg.ax;
  const vy = py - seg.ay;
  let s = vx * seg.tx + vy * seg.ty;
  if (s < 0) s = 0;
  else if (s > seg.length) s = seg.length;
  const x = seg.ax + seg.tx * s;
  const y = seg.ay + seg.ty * s;
  const dx = px - x;
  const dy = py - y;
  const dist = Math.hypot(dx, dy);
  const signedDist = dx * seg.nx + dy * seg.ny;
  return { s, x, y, dist, signedDist };
}

export function pointOnChain(chain: SurfaceChain, segIndex: number, s: number): { x: number; y: number; seg: Segment } {
  const seg = chain.segments[Math.max(0, Math.min(chain.segments.length - 1, segIndex))];
  const clampedS = Math.max(0, Math.min(seg.length, s));
  return {
    x: seg.ax + seg.tx * clampedS,
    y: seg.ay + seg.ty * clampedS,
    seg,
  };
}

export interface GrappleHit {
  x: number;
  y: number;
  dist: number;
  kind: "surface" | "anchor";
  anchorId?: string;
}

/**
 * Cast a ray from (ox, oy) along (dirX, dirY) up to maxRange.
 * Hits ANY active surface segment (SOLID, ONE_WAY, CEILING, WALL, LOOP_A, LOOP_B)
 * as well as optional Grapple Anchor rings (snapping cleanly to center within radius + 16px).
 */
export function raycastGrappleTarget(
  ox: number,
  oy: number,
  dirX: number,
  dirY: number,
  maxRange: number,
  world: GymWorld,
  loopLayer: 0 | 1,
  brokenBarriers?: Record<string, number>,
  minT = 14
): GrappleHit | null {
  const len = Math.hypot(dirX, dirY);
  if (len < 1e-4) return null;
  const rx = dirX / len;
  const ry = dirY / len;

  let bestSurface: GrappleHit | null = null;
  let bestT = maxRange;

  const rMinX = Math.min(ox, ox + rx * maxRange) - 4;
  const rMaxX = Math.max(ox, ox + rx * maxRange) + 4;
  const rMinY = Math.min(oy, oy + ry * maxRange) - 4;
  const rMaxY = Math.max(oy, oy + ry * maxRange) + 4;

  const testSegment = (ax: number, ay: number, bx: number, by: number) => {
    const sx = bx - ax;
    const sy = by - ay;
    const denom = rx * sy - ry * sx;
    if (Math.abs(denom) < 1e-6) return;
    const qpx = ax - ox;
    const qpy = ay - oy;
    const t = (qpx * sy - qpy * sx) / denom;
    const u = (qpx * ry - qpy * rx) / denom;
    if (t >= minT && t <= bestT && u >= 0 && u <= 1) {
      bestT = t;
      bestSurface = {
        x: ox + rx * t,
        y: oy + ry * t,
        dist: t,
        kind: "surface",
      };
    }
  };

  for (const ch of world.chains) {
    if (!isChainActiveForLayer(ch, loopLayer)) continue;
    if (
      rMaxX < ch.bounds.minX ||
      rMinX > ch.bounds.maxX ||
      rMaxY < ch.bounds.minY ||
      rMinY > ch.bounds.maxY
    ) {
      continue;
    }
    for (const seg of ch.segments) {
      testSegment(seg.ax, seg.ay, seg.bx, seg.by);
    }
  }

  // Also test intact Destructible Barriers (all 4 box edges)
  for (const b of world.barriers) {
    if (brokenBarriers && (brokenBarriers[b.id] ?? 0) > 0) continue;
    if (rMaxX < b.x || rMinX > b.x + b.w || rMaxY < b.y || rMinY > b.y + b.h) continue;
    testSegment(b.x, b.y, b.x + b.w, b.y);
    testSegment(b.x + b.w, b.y, b.x + b.w, b.y + b.h);
    testSegment(b.x + b.w, b.y + b.h, b.x, b.y + b.h);
    testSegment(b.x, b.y + b.h, b.x, b.y);
  }

  // Also test floating Grapple Anchor rings (prefer anchor if within generous cone + closer than surface + 12px)
  let bestAnchor: GrappleHit | null = null;
  let bestAnchorDist = bestSurface !== null ? bestT + 12 : maxRange;

  for (const a of world.grappleAnchors) {
    const ax = a.x - ox;
    const ay = a.y - oy;
    const proj = ax * rx + ay * ry;
    if (proj < minT || proj > maxRange) continue;
    const perp = Math.abs(ax * ry - ay * rx);
    if (perp > a.radius + 16) continue;
    const dist = Math.hypot(ax, ay);
    if (dist < minT || dist > maxRange) continue;
    if (dist <= bestAnchorDist) {
      bestAnchorDist = dist;
      bestAnchor = {
        x: a.x,
        y: a.y,
        dist,
        kind: "anchor",
        anchorId: a.id,
      };
    }
  }

  return bestAnchor ?? bestSurface;
}

/**
 * Checks if world point (x, y) lies strictly inside solid earth / terrain blocks.
 * Used by Sub-Drill (Burrow) to swim seamlessly through hills & walls and breach cleanly into open air,
 * and by Phase-Blink to guarantee the player can never teleport inside solid ground!
 */
export function isPointInsideSolidTerrain(x: number, y: number, world: GymWorld): boolean {
  // 1. Check solid terrain chains with fillBottomY (floors, slopes, half-pipe, quarter-pipe!)
  for (const ch of world.chains) {
    if (ch.kind !== "SOLID" || ch.style === "SHAFT" || ch.fillBottomY === undefined) continue;
    if (x < ch.bounds.minX || x > ch.bounds.maxX || y > ch.fillBottomY || y < ch.bounds.minY) continue;
    for (const seg of ch.segments) {
      if (seg.nx * 0 + seg.ny >= -0.15) continue; // Only top-facing ground surface segments
      const minX = Math.min(seg.ax, seg.bx);
      const maxX = Math.max(seg.ax, seg.bx);
      if (x >= minX && x <= maxX && Math.abs(seg.bx - seg.ax) > 1e-4) {
        const t = (x - seg.ax) / (seg.bx - seg.ax);
        const surfY = seg.ay + (seg.by - seg.ay) * t;
        if (y >= surfY && y <= ch.fillBottomY) {
          return true;
        }
      }
    }
  }

  // 2. Check solid architectural blocks (chimney walls, loop base, shaft walls)
  for (const blk of world.visualBlocks) {
    if (x >= blk.x && x <= blk.x + blk.w && y >= blk.y && y <= blk.y + blk.h) {
      return true;
    }
  }

  // 3. Section 09 shaft floor backing
  if (x >= 5680 && x <= 6100 && y >= 380 && y <= 520) {
    return true;
  }

  return false;
}

/**
 * Returns the nearest solid terrain surface normal/point within maxRadius, or null if open air.
 * Used by Piston Lance (Surface Super-Pogo) and Chitin Drill (terrain entry / safe breach).
 */
export function findNearestSurface(
  x: number,
  y: number,
  maxRadius: number,
  world: GymWorld,
  loopLayer: 0 | 1,
  brokenBarriers?: Record<string, number>,
  solidOnly = false
): { x: number; y: number; nx: number; ny: number; dist: number } | null {
  let best: { x: number; y: number; nx: number; ny: number; dist: number } | null = null;
  let bestDist = maxRadius;

  for (const ch of world.chains) {
    if (!isChainActiveForLayer(ch, loopLayer)) continue;
    if (solidOnly && ch.kind !== "SOLID" && ch.kind !== "WALL") continue;
    if (
      x < ch.bounds.minX - maxRadius ||
      x > ch.bounds.maxX + maxRadius ||
      y < ch.bounds.minY - maxRadius ||
      y > ch.bounds.maxY + maxRadius
    ) {
      continue;
    }
    for (const seg of ch.segments) {
      const c = closestPointOnSegment(x, y, seg);
      if (c.dist < bestDist) {
        bestDist = c.dist;
        best = { x: c.x, y: c.y, nx: seg.nx, ny: seg.ny, dist: c.dist };
      }
    }
  }

  if (!solidOnly) {
    for (const b of world.barriers) {
      if (brokenBarriers && (brokenBarriers[b.id] ?? 0) > 0) continue;
      const cx = Math.max(b.x, Math.min(b.x + b.w, x));
      const cy = Math.max(b.y, Math.min(b.y + b.h, y));
      const dx = x - cx;
      const dy = y - cy;
      const d = Math.hypot(dx, dy);
      if (d < bestDist) {
        bestDist = d;
        const inv = d > 1e-4 ? 1 / d : 0;
        best = {
          x: cx,
          y: cy,
          nx: d > 1e-4 ? dx * inv : 0,
          ny: d > 1e-4 ? dy * inv : -1,
          dist: d,
        };
      }
    }
  }

  return best;
}

