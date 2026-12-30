import { spawnSync } from "node:child_process";

function detectPython() {
  for (const candidate of ["python3", "python"]) {
    const probe = spawnSync(candidate, ["--version"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    if (probe.status === 0) return candidate;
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
  console.error("Error: Neither 'python3' nor 'python' was found on PATH.");
  process.exit(1);
}

const result = spawnSync(python, args, { stdio: "inherit" });
if (result.error) {
  console.error(`Error launching ${python}: ${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);
