import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { resolveArtifactsRoot } from "./artifacts_dir.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const VITE_BIN = path.join(ROOT, "node_modules", "vite", "bin", "vite.js");
const ARTIFACTS_ROOT = path.join(resolveArtifactsRoot(), "visual");

function stripAnsi(str) {
  return str.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "");
}

function makeTimestamp() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

function stopChild(child) {
  if (!child || child.exitCode !== null || child.killed) return;
  try {
    child.kill("SIGTERM");
  } catch {
    // Ignore if already exited
  }
}

function startViteServer() {
  return new Promise((resolve, reject) => {
    if (!fs.existsSync(VITE_BIN)) {
      reject(new Error(`Vite CLI not found at ${VITE_BIN}. Run npm install first.`));
      return;
    }

    const child = spawn(
      process.execPath,
      [VITE_BIN, "--host", "127.0.0.1", "--port", "0"],
      {
        cwd: ROOT,
        stdio: ["ignore", "pipe", "pipe"],
      }
    );

    let settled = false;
    let combined = "";

    const timeout = setTimeout(() => {
      if (!settled) {
        settled = true;
        stopChild(child);
        reject(new Error(`Timed out waiting for Vite dev server.\nOutput:\n${combined}`));
      }
    }, 20000);

    const onChunk = (chunk) => {
      const text = chunk.toString("utf8");
      combined += text;
      const clean = stripAnsi(combined);
      const match = clean.match(/http:\/\/127\.0\.0\.1:(\d+)/);
      if (match && !settled) {
        settled = true;
        clearTimeout(timeout);
        const port = Number(match[1]);
        resolve({ child, url: `http://127.0.0.1:${port}/`, port });
      }
    };

    child.stdout.on("data", onChunk);
    child.stderr.on("data", onChunk);
    child.on("error", (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timeout);
        reject(err);
      }
    });
    child.on("exit", (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timeout);
        reject(new Error(`Vite exited early with code ${code}.\nOutput:\n${combined}`));
      }
    });
  });
}

async function analyzePngVariance(page, pngBuffer) {
  const b64 = pngBuffer.toString("base64");
  return page.evaluate(async (base64Png) => {
    const img = new Image();
    const loaded = new Promise((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("Failed to decode screenshot PNG"));
    });
    img.src = `data:image/png;base64,${base64Png}`;
    await loaded;

    const canvas = document.createElement("canvas");
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not create 2D canvas for variance check");
    ctx.drawImage(img, 0, 0);

    const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const step = 4; // sample every 4th pixel across x and y for speed
    let count = 0;
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let sumR2 = 0;
    let sumG2 = 0;
    let sumB2 = 0;
    const bgR = data[0];
    const bgG = data[1];
    const bgB = data[2];
    let nonBgCount = 0;
    const colors = new Set();

    for (let y = 0; y < height; y += step) {
      for (let x = 0; x < width; x += step) {
        const idx = (y * width + x) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        count += 1;
        sumR += r;
        sumG += g;
        sumB += b;
        sumR2 += r * r;
        sumG2 += g * g;
        sumB2 += b * b;
        if (Math.abs(r - bgR) + Math.abs(g - bgG) + Math.abs(b - bgB) > 12) {
          nonBgCount += 1;
        }
        if (colors.size < 512) {
          colors.add(((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2));
        }
      }
    }

    const meanR = sumR / count;
    const meanG = sumG / count;
    const meanB = sumB / count;
    const varR = Math.max(0, sumR2 / count - meanR * meanR);
    const varG = Math.max(0, sumG2 / count - meanG * meanG);
    const varB = Math.max(0, sumB2 / count - meanB * meanB);
    const meanVariance = (varR + varG + varB) / 3;
    const stdDev = Math.sqrt(meanVariance);

    return {
      width,
      height,
      sampledPixels: count,
      variance: Number(meanVariance.toFixed(2)),
      stdDev: Number(stdDev.toFixed(2)),
      distinctColorBuckets: colors.size,
      nonBackgroundFraction: Number((nonBgCount / count).toFixed(4)),
    };
  }, b64);
}

async function main() {
  const outDir = path.join(ARTIFACTS_ROOT, makeTimestamp());
  fs.mkdirSync(outDir, { recursive: true });

  let server = null;
  let browser = null;

  const cleanup = async () => {
    if (browser) {
      const b = browser;
      browser = null;
      await b.close().catch(() => {});
    }
    if (server) {
      const s = server;
      server = null;
      stopChild(s.child);
    }
  };

  const onSignal = (sig) => {
    console.error(`\nReceived ${sig}, cleaning up visual verification harness...`);
    cleanup().finally(() => process.exit(130));
  };
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);

  const consoleErrors = [];
  const pageErrors = [];
  const screenshots = [];

  try {
    server = await startViteServer();
    console.log(`Started Vite dev server at ${server.url}`);

    browser = await chromium.launch({
      headless: true,
      args: [
        "--use-gl=angle",
        "--use-angle=swiftshader",
        "--enable-unsafe-swiftshader",
        "--ignore-gpu-blocklist",
      ],
    });

    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await context.newPage();

    await page.addInitScript(() => {
      window.__ROLY_WEBGL_CONTEXT_LOST__ = false;
      window.__ROLY_WEBGL_CONTEXT_LOST_COUNT__ = 0;
      const markLost = () => {
        window.__ROLY_WEBGL_CONTEXT_LOST__ = true;
        window.__ROLY_WEBGL_CONTEXT_LOST_COUNT__ += 1;
      };
      window.addEventListener("webglcontextlost", markLost, true);
      document.addEventListener("webglcontextlost", markLost, true);
    });

    page.on("console", (msg) => {
      if (msg.type() === "error") {
        consoleErrors.push(msg.text());
      }
    });
    page.on("pageerror", (err) => {
      pageErrors.push(String(err));
    });

    await page.goto(server.url, { waitUntil: "networkidle", timeout: 30000 });
    await page.waitForFunction(
      () =>
        Boolean(window.__ROLY_DEBUG__) &&
        typeof window.__ROLY_DEBUG__.getState === "function" &&
        window.__ROLY_DEBUG__.getState().ticks >= 10,
      null,
      { timeout: 15000 }
    );

    const canvas = page.locator("canvas").first();
    const box = await canvas.boundingBox();
    if (!box || box.width < 100 || box.height < 100) {
      throw new Error(`Canvas missing or collapsed: ${JSON.stringify(box)}`);
    }

    await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
    await page.waitForTimeout(150);

    const capture = async (name) => {
      const filePath = path.join(outDir, name);
      const buf = await page.screenshot({ path: filePath, type: "png" });
      const stats = await analyzePngVariance(page, buf);
      screenshots.push({ name, path: filePath, stats });
      console.log(
        `Captured ${name}: var=${stats.variance} std=${stats.stdDev} colors=${stats.distinctColorBuckets} nonBg=${stats.nonBackgroundFraction}`
      );
      return stats;
    };

    const stateSpawn = await page.evaluate(() => window.__ROLY_DEBUG__.getState());
    await capture("01_spawn.png");

    await page.keyboard.down("KeyD");
    await page.waitForTimeout(700);
    const stateRun = await page.evaluate(() => window.__ROLY_DEBUG__.getState());
    await capture("02_run_right.png");

    await page.keyboard.down("KeyS");
    await page.waitForTimeout(180);
    await page.keyboard.up("KeyS");
    await page.keyboard.down("Space");
    await page.waitForTimeout(120);
    await page.keyboard.up("Space");
    await page.waitForTimeout(230);
    const stateAir = await page.evaluate(() => window.__ROLY_DEBUG__.getState());
    await capture("03_roll_jump.png");
    await page.keyboard.up("KeyD");

    await page.keyboard.press("Digit1");
    const targetX = box.x + box.width * 0.68;
    const targetY = box.y + box.height * 0.25;
    await page.mouse.move(targetX, targetY);
    await page.mouse.down({ button: "left" });
    await page.waitForTimeout(250);
    const stateAux = await page.evaluate(() => window.__ROLY_DEBUG__.getState());
    await capture("04_aux_grapple.png");
    await page.mouse.up({ button: "left" });

    const webglLost = await page.evaluate(() => ({
      lost: Boolean(window.__ROLY_WEBGL_CONTEXT_LOST__),
      count: Number(window.__ROLY_WEBGL_CONTEXT_LOST_COUNT__ || 0),
    }));

    const failures = [];
    if (consoleErrors.length > 0) {
      failures.push(`Console errors (${consoleErrors.length}): ${consoleErrors.join(" | ")}`);
    }
    if (pageErrors.length > 0) {
      failures.push(`Page errors (${pageErrors.length}): ${pageErrors.join(" | ")}`);
    }
    if (webglLost.lost) {
      failures.push(`WebGL context lost (${webglLost.count} event(s))`);
    }
    for (const shot of screenshots) {
      if (shot.stats.variance <= 10 || shot.stats.distinctColorBuckets < 15) {
        failures.push(
          `Blank/low-variance screenshot ${shot.name}: var=${shot.stats.variance}, colors=${shot.stats.distinctColorBuckets}`
        );
      }
    }
    if (!(stateRun.x > stateSpawn.x + 20)) {
      failures.push(
        `Player did not move right as expected (spawn.x=${stateSpawn.x}, run.x=${stateRun.x})`
      );
    }
    if (!(stateAux.ticks > stateSpawn.ticks + 30)) {
      failures.push(
        `Simulation ticks did not advance sufficiently (spawn=${stateSpawn.ticks}, aux=${stateAux.ticks})`
      );
    }

    const report = {
      timestamp: new Date().toISOString(),
      url: server.url,
      outDir,
      canvasBox: box,
      consoleErrors,
      pageErrors,
      webglContextLost: webglLost,
      states: { stateSpawn, stateRun, stateAir, stateAux },
      screenshots,
      passed: failures.length === 0,
      failures,
    };
    const reportPath = path.join(outDir, "report.json");
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + "\n", "utf8");

    console.log(`\nReport saved: ${reportPath}`);
    console.log(
      `Checks: consoleErrors=${consoleErrors.length}, pageErrors=${pageErrors.length}, webglLost=${webglLost.lost}, dx=${(
        stateRun.x - stateSpawn.x
      ).toFixed(2)}, dticks=${stateAux.ticks - stateSpawn.ticks}`
    );

    if (failures.length > 0) {
      console.error("\nVISUAL VERIFICATION FAILED:");
      for (const f of failures) console.error(`  - ${f}`);
      process.exitCode = 1;
    } else {
      console.log("\nVISUAL VERIFICATION PASSED.");
    }
  } finally {
    process.removeListener("SIGINT", onSignal);
    process.removeListener("SIGTERM", onSignal);
    await cleanup();
  }
}

main().catch((err) => {
  console.error("verify:visual crashed:", err);
  process.exit(1);
});
