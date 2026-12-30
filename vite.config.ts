import fs from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";

const HDD_VOLUME = "/Volumes/KraneArchive1";
const HDD_ARTIFACTS_DIR = path.join(HDD_VOLUME, "roly-x-poly-artifacts");
const SAFE_ID_RE = /^[A-Za-z0-9._-]+$/;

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
          res.statusCode = 405;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ ok: false, error: "Method not allowed" }));
          return;
        }
        const chunks: Buffer[] = [];
        req.on("data", (chunk: Buffer) => chunks.push(chunk));
        req.on("end", () => {
          try {
            const raw = Buffer.concat(chunks).toString("utf8");
            const payload = JSON.parse(raw) as { id?: unknown };
            const rawId = typeof payload.id === "string" ? payload.id.trim() : "";
            if (!SAFE_ID_RE.test(rawId) || rawId.includes("..")) {
              res.statusCode = 400;
              res.setHeader("Content-Type", "application/json");
              res.end(JSON.stringify({ ok: false, error: "Invalid repro id" }));
              return;
            }
            const reproDir = path.resolve(resolveServerArtifactsRoot(), "qa", "repros");
            fs.mkdirSync(reproDir, { recursive: true });
            const outPath = path.resolve(reproDir, `${rawId}.json`);
            if (!outPath.startsWith(reproDir + path.sep)) {
              res.statusCode = 400;
              res.setHeader("Content-Type", "application/json");
              res.end(JSON.stringify({ ok: false, error: "Path escape rejected" }));
              return;
            }
            fs.writeFileSync(outPath, JSON.stringify(payload, null, 2) + "\n", "utf8");
            const command = `npm run qa:run -- --scenario "${outPath}"`;
            res.statusCode = 200;
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ ok: true, path: outPath, command }));
          } catch (err) {
            res.statusCode = 400;
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ ok: false, error: (err as Error).message }));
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
