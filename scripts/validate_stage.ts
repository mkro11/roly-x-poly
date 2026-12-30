import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type {
  FixedBarrier,
  PitZone,
  SecretZone,
  SocketKind,
  StageBlueprint,
  StageSocket,
  TerrainChain,
  TerrainKind,
  Vec2,
  WrapMode,
} from "../src/world/blueprint";

export interface ValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  summary: {
    id: string;
    wrapMode: string;
    terrainChains: number;
    barriers: number;
    toys: number;
    pitZones: number;
    secrets: number;
    sockets: number;
  };
}

interface SeamEndpoint {
  chainId: string;
  kind: TerrainKind;
  point: Vec2;
  tangent: Vec2;
  side: "min" | "max";
}

const VALID_WRAP_MODES = new Set<WrapMode>(["HORIZONTAL", "VERTICAL", "NONE"]);
const VALID_TERRAIN_KINDS = new Set<TerrainKind>(["SOLID", "ONEWAY"]);
const VALID_SOCKET_KINDS = new Set<SocketKind>(["spawn", "teleporter", "chest", "poi"]);

const EPS_LEN = 1e-3;
const SEAM_POS_TOL = 1.0;
const SEAM_MATCH_TOL = 2.0;
const SEAM_TANGENT_DOT_MIN = 0.95;
const DEFAULT_SOCKET_RADIUS = 12;

function isFiniteNum(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function isNonEmptyStr(v: unknown): v is string {
  return typeof v === "string" && v.trim().length > 0;
}

function isValidVec2(v: unknown): v is Vec2 {
  if (!v || typeof v !== "object") return false;
  const obj = v as Record<string, unknown>;
  return isFiniteNum(obj.x) && isFiniteNum(obj.y);
}

function normalize(dx: number, dy: number): Vec2 {
  const len = Math.hypot(dx, dy);
  if (len < EPS_LEN) return { x: 0, y: 0 };
  return { x: dx / len, y: dy / len };
}

function aabbOverlaps(
  ax: number,
  ay: number,
  aw: number,
  ah: number,
  bx: number,
  by: number,
  bw: number,
  bh: number
): boolean {
  return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
}

function circleOverlapsRect(
  cx: number,
  cy: number,
  r: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number
): boolean {
  const closestX = Math.max(rx, Math.min(cx, rx + rw));
  const closestY = Math.max(ry, Math.min(cy, ry + rh));
  const dx = cx - closestX;
  const dy = cy - closestY;
  return dx * dx + dy * dy < r * r;
}

export function validateStageBlueprint(input: unknown): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!input || typeof input !== "object") {
    return {
      valid: false,
      errors: ["Blueprint root must be a JSON object."],
      warnings,
      summary: {
        id: "<invalid>",
        wrapMode: "<invalid>",
        terrainChains: 0,
        barriers: 0,
        toys: 0,
        pitZones: 0,
        secrets: 0,
        sockets: 0,
      },
    };
  }

  const bp = input as Partial<StageBlueprint>;
  const idLabel = isNonEmptyStr(bp.id) ? bp.id : "<missing-id>";

  if (bp.schemaVersion !== 1) {
    errors.push(`schemaVersion must be 1 (got ${String(bp.schemaVersion)}).`);
  }
  if (!isNonEmptyStr(bp.id)) {
    errors.push("Blueprint id must be a non-empty string.");
  }
  if (!isNonEmptyStr(bp.label)) {
    errors.push("Blueprint label must be a non-empty string.");
  }
  if (!bp.wrapMode || !VALID_WRAP_MODES.has(bp.wrapMode)) {
    errors.push(
      `wrapMode must be one of HORIZONTAL | VERTICAL | NONE (got ${String(bp.wrapMode)}).`
    );
  }

  const bounds = bp.bounds;
  const boundsValid =
    Boolean(bounds) &&
    isFiniteNum(bounds?.minX) &&
    isFiniteNum(bounds?.minY) &&
    isFiniteNum(bounds?.maxX) &&
    isFiniteNum(bounds?.maxY) &&
    bounds!.maxX > bounds!.minX &&
    bounds!.maxY > bounds!.minY;

  if (!boundsValid) {
    errors.push("bounds must have finite numbers with maxX > minX and maxY > minY.");
  }

  const seenIds = new Map<string, string>();
  const registerId = (id: unknown, group: string, idx: number) => {
    if (!isNonEmptyStr(id)) {
      errors.push(`${group}[${idx}].id must be a non-empty string.`);
      return;
    }
    if (seenIds.has(id)) {
      errors.push(`Duplicate id "${id}" in ${group}[${idx}] (already used in ${seenIds.get(id)}).`);
    } else {
      seenIds.set(id, `${group}[${idx}]`);
    }
  };

  const inBounds = (x: number, y: number, tol = 0): boolean => {
    if (!boundsValid || !bounds) return true;
    return (
      x >= bounds.minX - tol &&
      x <= bounds.maxX + tol &&
      y >= bounds.minY - tol &&
      y <= bounds.maxY + tol
    );
  };

  const terrain: TerrainChain[] = Array.isArray(bp.terrain) ? bp.terrain : [];
  if (!Array.isArray(bp.terrain)) {
    errors.push("terrain must be an array.");
  }

  const barriers: FixedBarrier[] = Array.isArray(bp.barriers) ? bp.barriers : [];
  if (!Array.isArray(bp.barriers)) {
    errors.push("barriers must be an array.");
  }

  const toys = Array.isArray(bp.toys) ? bp.toys : [];
  if (!Array.isArray(bp.toys)) {
    errors.push("toys must be an array.");
  }

  const pitZones: PitZone[] = Array.isArray(bp.pitZones) ? bp.pitZones : [];
  if (!Array.isArray(bp.pitZones)) {
    errors.push("pitZones must be an array.");
  }

  const secrets: SecretZone[] = Array.isArray(bp.secrets) ? bp.secrets : [];
  if (!Array.isArray(bp.secrets)) {
    errors.push("secrets must be an array.");
  }

  const sockets: StageSocket[] = Array.isArray(bp.sockets) ? bp.sockets : [];
  if (!Array.isArray(bp.sockets)) {
    errors.push("sockets must be an array.");
  }

  // Terrain checks + collect wrap seam endpoints
  const seamMin: SeamEndpoint[] = [];
  const seamMax: SeamEndpoint[] = [];

  for (let i = 0; i < terrain.length; i++) {
    const ch = terrain[i];
    registerId(ch?.id, "terrain", i);
    if (!ch || !VALID_TERRAIN_KINDS.has(ch.kind)) {
      errors.push(`terrain[${i}].kind must be SOLID or ONEWAY.`);
      continue;
    }
    if (!Array.isArray(ch.points) || ch.points.length < 2) {
      errors.push(`terrain[${i}] (${ch.id}) must have at least 2 points.`);
      continue;
    }

    let ptsValid = true;
    for (let j = 0; j < ch.points.length; j++) {
      const pt = ch.points[j];
      if (!isValidVec2(pt)) {
        errors.push(`terrain[${i}].points[${j}] contains non-finite/NaN coordinates.`);
        ptsValid = false;
        continue;
      }
      if (!inBounds(pt.x, pt.y, 0.001)) {
        errors.push(
          `terrain[${i}].points[${j}] (${pt.x}, ${pt.y}) lies outside world bounds.`
        );
      }
    }
    if (!ptsValid) continue;

    const segCount = ch.closed ? ch.points.length : ch.points.length - 1;
    for (let j = 0; j < segCount; j++) {
      const a = ch.points[j];
      const b = ch.points[(j + 1) % ch.points.length];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (!Number.isFinite(len) || len < EPS_LEN) {
        errors.push(
          `terrain[${i}] (${ch.id}) segment ${j} is degenerate (length=${len}).`
        );
      }
    }

    // Collect open-chain endpoints sitting on wrap seams
    if (!ch.closed && boundsValid && bounds) {
      const first = ch.points[0];
      const second = ch.points[1];
      const last = ch.points[ch.points.length - 1];
      const prev = ch.points[ch.points.length - 2];

      const startDir = normalize(second.x - first.x, second.y - first.y);
      const endDir = normalize(last.x - prev.x, last.y - prev.y);

      if (bp.wrapMode === "HORIZONTAL") {
        if (Math.abs(first.x - bounds.minX) <= SEAM_POS_TOL) {
          seamMin.push({ chainId: ch.id, kind: ch.kind, point: first, tangent: startDir, side: "min" });
        } else if (Math.abs(first.x - bounds.maxX) <= SEAM_POS_TOL) {
          seamMax.push({
            chainId: ch.id,
            kind: ch.kind,
            point: first,
            tangent: { x: -startDir.x, y: -startDir.y },
            side: "max",
          });
        }

        if (Math.abs(last.x - bounds.minX) <= SEAM_POS_TOL) {
          seamMin.push({
            chainId: ch.id,
            kind: ch.kind,
            point: last,
            tangent: { x: -endDir.x, y: -endDir.y },
            side: "min",
          });
        } else if (Math.abs(last.x - bounds.maxX) <= SEAM_POS_TOL) {
          seamMax.push({ chainId: ch.id, kind: ch.kind, point: last, tangent: endDir, side: "max" });
        }
      } else if (bp.wrapMode === "VERTICAL") {
        if (Math.abs(first.y - bounds.minY) <= SEAM_POS_TOL) {
          seamMin.push({ chainId: ch.id, kind: ch.kind, point: first, tangent: startDir, side: "min" });
        } else if (Math.abs(first.y - bounds.maxY) <= SEAM_POS_TOL) {
          seamMax.push({
            chainId: ch.id,
            kind: ch.kind,
            point: first,
            tangent: { x: -startDir.x, y: -startDir.y },
            side: "max",
          });
        }

        if (Math.abs(last.y - bounds.minY) <= SEAM_POS_TOL) {
          seamMin.push({
            chainId: ch.id,
            kind: ch.kind,
            point: last,
            tangent: { x: -endDir.x, y: -endDir.y },
            side: "min",
          });
        } else if (Math.abs(last.y - bounds.maxY) <= SEAM_POS_TOL) {
          seamMax.push({ chainId: ch.id, kind: ch.kind, point: last, tangent: endDir, side: "max" });
        }
      }
    }
  }

  // Wrap-seam continuity check
  if (boundsValid && (bp.wrapMode === "HORIZONTAL" || bp.wrapMode === "VERTICAL")) {
    const axisLabel = bp.wrapMode === "HORIZONTAL" ? "Y" : "X";
    if (seamMin.length === 0 || seamMax.length === 0) {
      errors.push(
        `${bp.wrapMode} wrap requires at least 1 matching seam endpoint pair (min=${seamMin.length}, max=${seamMax.length}).`
      );
    } else if (seamMin.length !== seamMax.length) {
      errors.push(
        `${bp.wrapMode} wrap seam endpoint count mismatch (min=${seamMin.length}, max=${seamMax.length}).`
      );
    } else {
      const usedMax = new Set<number>();
      for (const a of seamMin) {
        const aCoord = bp.wrapMode === "HORIZONTAL" ? a.point.y : a.point.x;
        let bestIdx = -1;
        let bestDiff = Infinity;
        for (let k = 0; k < seamMax.length; k++) {
          if (usedMax.has(k)) continue;
          const b = seamMax[k];
          if (b.kind !== a.kind) continue;
          const bCoord = bp.wrapMode === "HORIZONTAL" ? b.point.y : b.point.x;
          const diff = Math.abs(aCoord - bCoord);
          if (diff <= SEAM_MATCH_TOL && diff < bestDiff) {
            bestDiff = diff;
            bestIdx = k;
          }
        }
        if (bestIdx === -1) {
          errors.push(
            `${bp.wrapMode} wrap seam endpoint ${a.chainId} (${a.kind}, ${axisLabel}=${aCoord.toFixed(
              2
            )}) has no matching opposite-seam endpoint within ${SEAM_MATCH_TOL} units.`
          );
          continue;
        }
        usedMax.add(bestIdx);
        const match = seamMax[bestIdx];
        const dot = a.tangent.x * match.tangent.x + a.tangent.y * match.tangent.y;
        if (dot < SEAM_TANGENT_DOT_MIN) {
          errors.push(
            `${bp.wrapMode} wrap seam tangent discontinuity between ${a.chainId} and ${
              match.chainId
            } (dot=${dot.toFixed(3)} < ${SEAM_TANGENT_DOT_MIN}).`
          );
        }
      }
    }
  }

  // Barriers: positive dims, inside bounds, pairwise non-overlapping
  for (let i = 0; i < barriers.length; i++) {
    const b = barriers[i];
    registerId(b?.id, "barriers", i);
    if (!b || !isFiniteNum(b.x) || !isFiniteNum(b.y) || !isFiniteNum(b.w) || !isFiniteNum(b.h)) {
      errors.push(`barriers[${i}] must have finite x, y, w, h.`);
      continue;
    }
    if (b.w <= 0 || b.h <= 0) {
      errors.push(`barriers[${i}] (${b.id}) must have w > 0 and h > 0.`);
    }
    if (!inBounds(b.x, b.y) || !inBounds(b.x + b.w, b.y + b.h)) {
      errors.push(`barriers[${i}] (${b.id}) extends outside world bounds.`);
    }
  }
  for (let i = 0; i < barriers.length; i++) {
    const a = barriers[i];
    if (!a || !isFiniteNum(a.x) || !isFiniteNum(a.y) || !isFiniteNum(a.w) || !isFiniteNum(a.h)) {
      continue;
    }
    for (let j = i + 1; j < barriers.length; j++) {
      const b = barriers[j];
      if (!b || !isFiniteNum(b.x) || !isFiniteNum(b.y) || !isFiniteNum(b.w) || !isFiniteNum(b.h)) {
        continue;
      }
      if (aabbOverlaps(a.x, a.y, a.w, a.h, b.x, b.y, b.w, b.h)) {
        errors.push(`Barriers "${a.id}" and "${b.id}" overlap.`);
      }
    }
  }

  // Toys: generic string kind, finite coords inside bounds
  for (let i = 0; i < toys.length; i++) {
    const t = toys[i];
    registerId(t?.id, "toys", i);
    if (!t || !isNonEmptyStr(t.kind)) {
      errors.push(`toys[${i}].kind must be a non-empty string.`);
    }
    if (!t || !isFiniteNum(t.x) || !isFiniteNum(t.y)) {
      errors.push(`toys[${i}] must have finite x, y coordinates.`);
    } else if (!inBounds(t.x, t.y)) {
      errors.push(`toys[${i}] (${t.id}) lies outside world bounds.`);
    }
  }

  // Pit zones
  for (let i = 0; i < pitZones.length; i++) {
    const p = pitZones[i];
    registerId(p?.id, "pitZones", i);
    if (!p || !isFiniteNum(p.x) || !isFiniteNum(p.y) || !isFiniteNum(p.w) || !isFiniteNum(p.h)) {
      errors.push(`pitZones[${i}] must have finite x, y, w, h.`);
      continue;
    }
    if (p.w <= 0 || p.h <= 0) {
      errors.push(`pitZones[${i}] (${p.id}) must have w > 0 and h > 0.`);
    }
    if (!isNonEmptyStr(p.mode)) {
      errors.push(`pitZones[${i}] (${p.id}) mode must be a non-empty string.`);
    }
    if (p.bounceTarget !== undefined && !isValidVec2(p.bounceTarget)) {
      errors.push(`pitZones[${i}] (${p.id}) bounceTarget must have finite x, y.`);
    }
  }

  // Secrets: 2-4 per stage, each >= 2 unique non-empty solutionTags
  if (secrets.length < 2 || secrets.length > 4) {
    errors.push(`Stage must contain 2–4 secrets (got ${secrets.length}).`);
  }
  for (let i = 0; i < secrets.length; i++) {
    const s = secrets[i];
    registerId(s?.id, "secrets", i);
    if (!s || !isFiniteNum(s.x) || !isFiniteNum(s.y) || !isFiniteNum(s.w) || !isFiniteNum(s.h)) {
      errors.push(`secrets[${i}] must have finite x, y, w, h.`);
      continue;
    }
    if (s.w <= 0 || s.h <= 0) {
      errors.push(`secrets[${i}] (${s.id}) must have w > 0 and h > 0.`);
    }
    if (!inBounds(s.x, s.y) || !inBounds(s.x + s.w, s.y + s.h)) {
      errors.push(`secrets[${i}] (${s.id}) extends outside world bounds.`);
    }
    const tags = Array.isArray(s.solutionTags)
      ? s.solutionTags.filter((tag) => isNonEmptyStr(tag)).map((tag) => tag.trim())
      : [];
    const uniqueTags = new Set(tags);
    if (uniqueTags.size < 2) {
      errors.push(
        `secrets[${i}] (${s.id}) must list at least 2 unique non-empty solutionTags (got ${uniqueTags.size}).`
      );
    }
  }

  // Sockets: non-empty spawn/teleporter pools, inside bounds, disjoint from barriers & each other
  let spawnCount = 0;
  let teleporterCount = 0;
  const validSockets: Array<{ s: StageSocket; r: number }> = [];

  for (let i = 0; i < sockets.length; i++) {
    const s = sockets[i];
    registerId(s?.id, "sockets", i);
    if (!s || !VALID_SOCKET_KINDS.has(s.kind)) {
      errors.push(`sockets[${i}].kind must be spawn | teleporter | chest | poi.`);
      continue;
    }
    if (s.kind === "spawn") spawnCount += 1;
    if (s.kind === "teleporter") teleporterCount += 1;

    const r = s.radius ?? DEFAULT_SOCKET_RADIUS;
    if (!isFiniteNum(s.x) || !isFiniteNum(s.y) || !isFiniteNum(r) || r <= 0) {
      errors.push(`sockets[${i}] (${s.id}) must have finite x, y and positive radius.`);
      continue;
    }
    if (!inBounds(s.x, s.y)) {
      errors.push(`sockets[${i}] (${s.id}) lies outside world bounds.`);
    }

    for (const b of barriers) {
      if (!b || !isFiniteNum(b.x) || !isFiniteNum(b.y) || !isFiniteNum(b.w) || !isFiniteNum(b.h)) {
        continue;
      }
      if (circleOverlapsRect(s.x, s.y, r, b.x, b.y, b.w, b.h)) {
        errors.push(`Socket "${s.id}" overlaps barrier "${b.id}".`);
      }
    }

    validSockets.push({ s, r });
  }

  for (let i = 0; i < validSockets.length; i++) {
    const a = validSockets[i];
    for (let j = i + 1; j < validSockets.length; j++) {
      const b = validSockets[j];
      const dist = Math.hypot(a.s.x - b.s.x, a.s.y - b.s.y);
      if (dist < a.r + b.r) {
        errors.push(
          `Sockets "${a.s.id}" and "${b.s.id}" overlap (dist=${dist.toFixed(1)} < ${(
            a.r + b.r
          ).toFixed(1)}).`
        );
      }
    }
  }

  if (spawnCount < 1) {
    errors.push("Socket pool must contain at least 1 'spawn' socket.");
  }
  if (teleporterCount < 1) {
    errors.push("Socket pool must contain at least 1 'teleporter' socket.");
  }

  if (bp.viewportRef && (bp.viewportRef.w !== 960 || bp.viewportRef.h !== 540)) {
    warnings.push(
      `viewportRef is ${bp.viewportRef.w}x${bp.viewportRef.h} (locked target is 960x540).`
    );
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    summary: {
      id: idLabel,
      wrapMode: String(bp.wrapMode ?? "<missing>"),
      terrainChains: terrain.length,
      barriers: barriers.length,
      toys: toys.length,
      pitZones: pitZones.length,
      secrets: secrets.length,
      sockets: sockets.length,
    },
  };
}

function runCli(): void {
  const args = process.argv.slice(2).filter((arg) => arg !== "--");
  if (args.length === 0) {
    console.error("Usage: npm run validate:stages -- <blueprint.json> [more.json...]");
    process.exit(2);
  }

  let hasFailure = false;
  for (const arg of args) {
    const filePath = path.resolve(arg);
    if (!fs.existsSync(filePath)) {
      console.error(`FAIL ${arg}: file not found (${filePath})`);
      hasFailure = true;
      continue;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    } catch (err) {
      console.error(`FAIL ${arg}: invalid JSON (${(err as Error).message})`);
      hasFailure = true;
      continue;
    }

    const result = validateStageBlueprint(parsed);
    const s = result.summary;
    if (result.valid) {
      console.log(
        `PASS ${arg} (${s.id}, wrap=${s.wrapMode}, terrain=${s.terrainChains}, barriers=${s.barriers}, toys=${s.toys}, pits=${s.pitZones}, secrets=${s.secrets}, sockets=${s.sockets})`
      );
    } else {
      hasFailure = true;
      console.error(`FAIL ${arg} (${s.id}):`);
      for (const e of result.errors) {
        console.error(`  - ${e}`);
      }
    }
    for (const w of result.warnings) {
      console.warn(`  WARN: ${w}`);
    }
  }

  process.exit(hasFailure ? 1 : 0);
}

const invokedDirectly =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (invokedDirectly) {
  runCli();
}
