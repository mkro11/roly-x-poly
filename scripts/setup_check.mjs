import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function runCmd(cmd, args) {
  const res = spawnSync(cmd, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    cwd: ROOT,
  });
  if (res.error || res.status !== 0) {
    return null;
  }
  const out = (res.stdout || res.stderr || "").trim();
  return out.split(/\r?\n/)[0] || "found";
}

function detectPython() {
  for (const bin of ["python3", "python"]) {
    const version = runCmd(bin, ["--version"]);
    if (version) return { bin, version };
  }
  return null;
}

function checkPythonModule(pythonBin, moduleName, expr) {
  const res = spawnSync(pythonBin, ["-c", expr], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    cwd: ROOT,
  });
  if (res.error || res.status !== 0) return null;
  const out = (res.stdout || "").trim();
  return out || `${moduleName} installed`;
}

function readPackageVersion(pkgName) {
  try {
    const pkgPath = require.resolve(`${pkgName}/package.json`, { paths: [ROOT] });
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
    return pkg.version || "installed";
  } catch {
    return null;
  }
}

async function checkPlaywright() {
  const version = readPackageVersion("playwright");
  if (!version) {
    return { ok: false, detail: "npm package missing (run npm install)" };
  }
  try {
    const pw = await import("playwright");
    const execPath = pw.chromium.executablePath();
    if (execPath && fs.existsSync(execPath)) {
      return { ok: true, detail: `${version} (chromium: ${execPath})` };
    }
    return {
      ok: false,
      detail: `${version} (chromium missing — run npx playwright install chromium)`,
    };
  } catch (err) {
    return { ok: false, detail: `${version} (import error: ${err.message})` };
  }
}

async function main() {
  const rows = [];
  const python = detectPython();

  rows.push({
    tool: "node",
    kind: "required",
    status: "OK",
    detail: process.version,
  });

  const npmBin = process.platform === "win32" ? "npm.cmd" : "npm";
  const npmVer = runCmd(npmBin, ["--version"]);
  rows.push({
    tool: "npm",
    kind: "required",
    status: npmVer ? "OK" : "MISSING",
    detail: npmVer ?? "not found on PATH",
  });

  const gitVer = runCmd("git", ["--version"]);
  rows.push({
    tool: "git",
    kind: "required",
    status: gitVer ? "OK" : "MISSING",
    detail: gitVer ?? "not found on PATH",
  });

  rows.push({
    tool: "python",
    kind: "required",
    status: python ? "OK" : "MISSING",
    detail: python ? `${python.version} (${python.bin})` : "neither python3 nor python found",
  });

  if (python) {
    const pillowVer = checkPythonModule(
      python.bin,
      "Pillow",
      "import PIL; print(PIL.__version__)"
    );
    rows.push({
      tool: "Pillow",
      kind: "required",
      status: pillowVer ? "OK" : "MISSING",
      detail: pillowVer ?? "install via: pip install -r requirements-dev.txt",
    });
  } else {
    rows.push({
      tool: "Pillow",
      kind: "required",
      status: "MISSING",
      detail: "python required first",
    });
  }

  const pwCheck = await checkPlaywright();
  rows.push({
    tool: "playwright",
    kind: "required",
    status: pwCheck.ok ? "OK" : "MISSING",
    detail: pwCheck.detail,
  });

  const tsxVer = readPackageVersion("tsx");
  rows.push({
    tool: "tsx",
    kind: "required",
    status: tsxVer ? "OK" : "MISSING",
    detail: tsxVer ?? "npm package missing (run npm install)",
  });

  // Optional tools (never fail setup:check)
  if (python) {
    const numpyVer = checkPythonModule(
      python.bin,
      "numpy",
      "import numpy; print(numpy.__version__)"
    );
    rows.push({
      tool: "numpy",
      kind: "optional",
      status: numpyVer ? "OK" : "NOT FOUND",
      detail: numpyVer ?? "optional (scripts are pure Pillow)",
    });
  } else {
    rows.push({
      tool: "numpy",
      kind: "optional",
      status: "NOT FOUND",
      detail: "optional (scripts are pure Pillow)",
    });
  }

  const ffmpegVer = runCmd("ffmpeg", ["-version"]);
  rows.push({
    tool: "ffmpeg",
    kind: "optional",
    status: ffmpegVer ? "OK" : "NOT FOUND",
    detail: ffmpegVer ?? "optional",
  });

  const asepriteVer = runCmd("aseprite", ["--version"]);
  rows.push({
    tool: "aseprite",
    kind: "optional",
    status: asepriteVer ? "OK" : "NOT FOUND",
    detail: asepriteVer ?? "optional",
  });

  const wTool = Math.max(4, ...rows.map((r) => r.tool.length));
  const wKind = Math.max(8, ...rows.map((r) => r.kind.length));
  const wStatus = Math.max(6, ...rows.map((r) => r.status.length));

  const header = `${"Tool".padEnd(wTool)}  ${"Type".padEnd(wKind)}  ${"Status".padEnd(wStatus)}  Version / Detail`;
  const sep = `${"-".repeat(wTool)}  ${"-".repeat(wKind)}  ${"-".repeat(wStatus)}  ----------------`;
  console.log(header);
  console.log(sep);
  for (const r of rows) {
    console.log(
      `${r.tool.padEnd(wTool)}  ${r.kind.padEnd(wKind)}  ${r.status.padEnd(wStatus)}  ${r.detail}`
    );
  }

  const missingRequired = rows.filter((r) => r.kind === "required" && r.status !== "OK");
  if (missingRequired.length > 0) {
    console.error(
      `\nSetup check failed: missing ${missingRequired.length} required tool(s): ${missingRequired
        .map((r) => r.tool)
        .join(", ")}`
    );
    process.exit(1);
  }
  console.log("\nSetup check passed: all required tools are installed.");
}

main().catch((err) => {
  console.error("setup:check failed:", err);
  process.exit(1);
});
