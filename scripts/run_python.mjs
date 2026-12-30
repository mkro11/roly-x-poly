import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function probePython(bin, requirePillow) {
  const versionProbe = spawnSync(bin, ["--version"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (versionProbe.error || versionProbe.status !== 0) return false;
  if (!requirePillow) return true;
  const pilProbe = spawnSync(bin, ["-c", "import PIL"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  return !pilProbe.error && pilProbe.status === 0;
}

function detectPython() {
  const candidates = [];
  for (const venvRel of [".venv/bin/python", ".venv/Scripts/python.exe"]) {
    const abs = path.join(ROOT, venvRel);
    if (fs.existsSync(abs)) candidates.push(abs);
  }
  candidates.push("python3", "python");

  for (const bin of candidates) {
    if (probePython(bin, true)) return bin;
  }
  for (const bin of candidates) {
    if (probePython(bin, false)) return bin;
  }
  return null;
}

const args = process.argv.slice(2);
if (args.length === 0) {
  console.error("Usage: node scripts/run_python.mjs <script.py> [args...]");
  process.exit(2);
}

const python = detectPython();
if (!python) {
  console.error("Error: No working Python interpreter found (.venv, python3, or python).");
  process.exit(1);
}

const result = spawnSync(python, args, { stdio: "inherit" });
if (result.error) {
  console.error(`Error launching ${python}: ${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);
