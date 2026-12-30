import fs from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";

const HDD_VOLUME = "/Volumes/KraneArchive1";
const HDD_ARTIFACTS_DIR = path.join(HDD_VOLUME, "roly-x-poly-artifacts");
const SAFE_ID_RE = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,126}[A-Za-z0-9_-])?$/;
const MAX_REPRO_BODY_BYTES = 2 * 1024 * 1024;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isValidTickBound(v: unknown): boolean {
  return v === undefined || (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 7200);
}

const INPUT_BOOL_KEYS = new Set([
  "left",
  "right",
  "up",
  "down",
  "downPressed",
  "downReleased",
  "dropThroughPressed",
  "jumpHeld",
  "jumpPressed",
  "jumpReleased",
  "auxHeld",
  "auxPressed",
  "auxReleased",
  "reelInHeld",
  "toggleSpeciesPressed",
  "toggleRollModePressed",
  "cycleSpeedUpgradePressed",
  "respawnPressed",
  "mutePressed",
  "debugTogglePressed",
  "hasMouse",
]);
const INPUT_NUM_KEYS = new Set(["mouseScreenX", "mouseScreenY", "mouseWorldX", "mouseWorldY"]);

function isFiniteNum(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function isNonNegInt(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= 0;
}

function isValidInputPayload(input: Record<string, unknown>): boolean {
  for (const [k, v] of Object.entries(input)) {
    if (INPUT_BOOL_KEYS.has(k)) {
      if (typeof v !== "boolean") return false;
    } else if (INPUT_NUM_KEYS.has(k)) {
      if (!isFiniteNum(v)) return false;
    } else if (k === "selectAux") {
      if (v !== null && (!isNonNegInt(v) || v < 1 || v > 8)) return false;
    } else if (k === "aimOffset") {
      if (!isPlainObject(v) || !isFiniteNum(v.dx) || !isFiniteNum(v.dy)) return false;
    } else if (k === "mouseWorld" || k === "mouseScreen") {
      if (!isPlainObject(v) || !isFiniteNum(v.x) || !isFiniteNum(v.y)) return false;
    } else {
      return false;
    }
  }
  return true;
}

export function isValidScenarioPayload(payload: Record<string, unknown>): boolean {
  if (payload.schemaVersion !== 1) return false;
  if (typeof payload.title !== "string" || payload.title.length > 200) return false;
  if (!isNonNegInt(payload.totalTicks) || payload.totalTicks > 7200) {
    return false;
  }
  if (!isPlainObject(payload.start)) return false;
  if (payload.start.checkpoint !== undefined) {
    const cp = payload.start.checkpoint;
    if (!isPlainObject(cp) || !isPlainObject(cp.player) || !isPlainObject(cp.camera)) return false;
    if (!isFiniteNum(cp.elapsedSec)) return false;
    if (
      typeof cp.prevSyntheticJump !== "boolean" ||
      typeof cp.prevSyntheticAux !== "boolean" ||
      typeof cp.prevSyntheticDown !== "boolean"
    ) {
      return false;
    }
    const pl = cp.player;
    if (
      !isFiniteNum(pl.x) ||
      !isFiniteNum(pl.y) ||
      !isFiniteNum(pl.vx) ||
      !isFiniteNum(pl.vy) ||
      !isFiniteNum(pl.groundSpeed) ||
      !isNonNegInt(pl.ticks) ||
      typeof pl.grounded !== "boolean" ||
      typeof pl.animState !== "string" ||
      !isNonNegInt(pl.activeAux) ||
      pl.activeAux < 1 ||
      pl.activeAux > 8 ||
      (pl.facing !== 1 && pl.facing !== -1) ||
      (pl.speciesMode !== "ROLY" && pl.speciesMode !== "BASE") ||
      (pl.rollMode !== "HOLD" && pl.rollMode !== "TOGGLE")
    ) {
      return false;
    }
    const cam = cp.camera;
    if (!isFiniteNum(cam.x) || !isFiniteNum(cam.y) || !isFiniteNum(cam.zoom) || cam.zoom <= 0) {
      return false;
    }
  }
  if (!Array.isArray(payload.inputs)) return false;
  for (const span of payload.inputs) {
    if (!isPlainObject(span) || !isPlainObject(span.input)) return false;
    if (!isValidTickBound(span.startTick) || !isValidTickBound(span.endTick) || !isValidTickBound(span.tickOffset)) {
      return false;
    }
    if (
      typeof span.startTick === "number" &&
      typeof span.endTick === "number" &&
      span.endTick < span.startTick
    ) {
      return false;
    }
    if (!isValidInputPayload(span.input)) return false;
  }
  if (payload.seed !== undefined && !isFiniteNum(payload.seed)) {
    return false;
  }
  if (payload.expectedEnd !== undefined) {
    const ee = payload.expectedEnd;
    if (
      !isPlainObject(ee) ||
      !isFiniteNum(ee.x) ||
      !isFiniteNum(ee.y) ||
      !isFiniteNum(ee.speed) ||
      typeof ee.animState !== "string"
    ) {
      return false;
    }
  }
  return true;
}

function isSafeId(id: unknown): id is string {
  return (
    typeof id === "string" &&
    id === id.trim() &&
    id.length > 0 &&
    SAFE_ID_RE.test(id) &&
    !id.includes("..")
  );
}

function sendJson(res: { statusCode: number; setHeader: (k: string, v: string) => void; end: (b: string) => void }, code: number, body: Record<string, unknown>): void {
  res.statusCode = code;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(body));
}

function resolveServerArtifactsRoot(): string {
  const envDir = process.env.ROLY_ARTIFACTS_DIR?.trim();
  if (envDir) return path.resolve(envDir);
  if (process.platform === "darwin") {
    try {
      if (fs.existsSync(HDD_VOLUME)) {
        fs.accessSync(HDD_VOLUME, fs.constants.W_OK);
        return HDD_ARTIFACTS_DIR;
      }
    } catch {
      // Fallback to local artifacts directory
    }
  }
  return path.resolve(process.cwd(), "artifacts");
}

function qaSaveReproPlugin(): Plugin {
  return {
    name: "roly-qa-save-repro",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/__qa/save-repro", (req, res) => {
        if (req.method !== "POST") {
          sendJson(res, 405, { ok: false, error: "Method not allowed" });
          return;
        }
        const host = req.headers.host;
        if (typeof host !== "string" || host.length === 0) {
          sendJson(res, 403, { ok: false, error: "Missing Host header" });
          return;
        }
        const fetchSite = req.headers["sec-fetch-site"];
        if (typeof fetchSite === "string" && fetchSite !== "same-origin") {
          sendJson(res, 403, { ok: false, error: "Cross-site request rejected" });
          return;
        }
        const origin = req.headers.origin;
        if (typeof origin !== "string" || origin.length === 0) {
          sendJson(res, 403, { ok: false, error: "Origin header required" });
          return;
        }
        try {
          const parsed = new URL(origin);
          if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || parsed.host !== host) {
            sendJson(res, 403, { ok: false, error: "Untrusted origin rejected" });
            return;
          }
        } catch {
          sendJson(res, 403, { ok: false, error: "Invalid origin header" });
          return;
        }
        const mediaType = String(req.headers["content-type"] ?? "")
          .split(";")[0]
          .trim()
          .toLowerCase();
        if (mediaType !== "application/json") {
          sendJson(res, 415, { ok: false, error: "Content-Type must be application/json" });
          return;
        }

        const chunks: Buffer[] = [];
        let totalBytes = 0;
        let aborted = false;
        req.on("data", (chunk: Buffer) => {
          if (aborted) return;
          totalBytes += chunk.length;
          if (totalBytes > MAX_REPRO_BODY_BYTES) {
            aborted = true;
            sendJson(res, 413, { ok: false, error: "Payload exceeds 2 MiB limit" });
            req.destroy();
            return;
          }
          chunks.push(chunk);
        });
        req.on("end", () => {
          if (aborted) return;
          try {
            const raw = Buffer.concat(chunks).toString("utf8");
            const payload = JSON.parse(raw) as Record<string, unknown>;
            if (!isSafeId(payload.id)) {
              sendJson(res, 400, { ok: false, error: "Invalid repro id" });
              return;
            }
            if (!isValidScenarioPayload(payload)) {
              sendJson(res, 400, { ok: false, error: "Invalid scenario payload schema" });
              return;
            }
            const rawId = payload.id;
            const reproDir = path.resolve(resolveServerArtifactsRoot(), "qa", "repros");
            fs.mkdirSync(reproDir, { recursive: true });
            const serialized = JSON.stringify(payload, null, 2) + "\n";
            let outPath = "";
            let wrote = false;
            for (let suffix = 1; suffix <= 99; suffix++) {
              const name = suffix === 1 ? `${rawId}.json` : `${rawId}-${suffix}.json`;
              const candidate = path.resolve(reproDir, name);
              if (!candidate.startsWith(reproDir + path.sep)) {
                sendJson(res, 400, { ok: false, error: "Path escape rejected" });
                return;
              }
              try {
                fs.writeFileSync(candidate, serialized, { encoding: "utf8", flag: "wx" });
                outPath = candidate;
                wrote = true;
                break;
              } catch (err) {
                if ((err as NodeJS.ErrnoException).code === "EEXIST") continue;
                throw err;
              }
            }
            if (!wrote) {
              sendJson(res, 409, { ok: false, error: "Too many colliding repro filenames" });
              return;
            }
            const command = `npm run qa:run -- --scenario "${outPath}"`;
            sendJson(res, 200, { ok: true, path: outPath, command });
          } catch (err) {
            sendJson(res, 400, { ok: false, error: (err as Error).message });
          }
        });
      });
    },
  };
}

const allowedHostsEnv = process.env.VITE_ALLOWED_HOSTS?.trim();
const allowedHosts = allowedHostsEnv
  ? allowedHostsEnv
      .split(",")
      .map((host) => host.trim())
      .filter(Boolean)
  : undefined;

export default defineConfig({
  plugins: [qaSaveReproPlugin()],
  server: {
    host: process.env.VITE_HOST ?? "127.0.0.1",
    port: Number(process.env.VITE_PORT ?? 5173),
    strictPort: process.env.VITE_STRICT_PORT === "true",
    ...(allowedHosts && allowedHosts.length > 0 ? { allowedHosts } : {}),
  },
  build: {
    target: "es2022",
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
});
