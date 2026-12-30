import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { resolveArtifactsRoot } from "./artifacts_dir.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const VITE_BIN = path.join(ROOT, "node_modules", "vite", "bin", "vite.js");
const SCENARIOS_DIR = path.join(ROOT, "qa", "scenarios");
const ARTIFACTS_ROOT = resolveArtifactsRoot();
const QA_ARTIFACTS_ROOT = path.join(ARTIFACTS_ROOT, "qa");
const HISTORY_PATH = path.join(QA_ARTIFACTS_ROOT, "history.json");
const SAFE_ID_RE = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,126}[A-Za-z0-9_-])?$/;

function stripAnsi(str) {
  return str.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "");
}

function makeTimestamp() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

function detectPythonWithPillow() {
  const candidates = [];
  for (const venvRel of [".venv/bin/python", ".venv/Scripts/python.exe"]) {
    const abs = path.join(ROOT, venvRel);
    if (fs.existsSync(abs)) candidates.push(abs);
  }
  candidates.push("python3", "python");

  for (const bin of candidates) {
    const ver = spawnSync(bin, ["--version"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    if (ver.error || ver.status !== 0) continue;
    const pil = spawnSync(bin, ["-c", "import PIL"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    if (!pil.error && pil.status === 0) return bin;
  }
  return null;
}

function hasFfmpeg() {
  const res = spawnSync("ffmpeg", ["-version"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  return !res.error && res.status === 0;
}

function parseArgs(argv) {
  const opts = {
    scenarios: [],
    filter: null,
    includeSoak: false,
    updateBaseline: false,
    checkBaseline: false,
    maxKeyframes: 12,
    stride: 6,
    videoMode: "auto", // auto | on | off
    keepRaw: false,
    outDir: null,
    tag: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--") continue;
    if (a === "--scenario" && argv[i + 1]) {
      opts.scenarios.push(argv[++i]);
    } else if (a === "--filter" && argv[i + 1]) {
      opts.filter = argv[++i];
    } else if (a === "--include-soak") {
      opts.includeSoak = true;
    } else if (a === "--update-baseline") {
      opts.updateBaseline = true;
    } else if (a === "--check-baseline") {
      opts.checkBaseline = true;
    } else if (a === "--max-keyframes" && argv[i + 1]) {
      opts.maxKeyframes = Math.max(2, Number(argv[++i]) || 12);
    } else if (a === "--stride" && argv[i + 1]) {
      opts.stride = Math.max(1, Number(argv[++i]) || 6);
    } else if (a === "--video") {
      opts.videoMode = "on";
    } else if (a === "--no-video") {
      opts.videoMode = "off";
    } else if (a === "--keep-raw") {
      opts.keepRaw = true;
    } else if (a === "--out" && argv[i + 1]) {
      opts.outDir = path.resolve(argv[++i]);
    } else if (a === "--tag" && argv[i + 1]) {
      opts.tag = argv[++i];
    } else {
      console.error(`Unknown argument: ${a}`);
      process.exit(2);
    }
  }
  return opts;
}

function loadScenarios(opts) {
  const files = [];
  if (opts.scenarios.length > 0) {
    for (const s of opts.scenarios) {
      files.push(path.resolve(ROOT, s));
    }
  } else {
    const entries = fs
      .readdirSync(SCENARIOS_DIR)
      .filter((f) => f.endsWith(".json") && f !== "manifest.json")
      .sort();
    for (const f of entries) {
      const isSoak = f.startsWith("soak_");
      const filterMatchesSoak = Boolean(opts.filter && opts.filter.toLowerCase().includes("soak"));
      if (isSoak && !opts.includeSoak && !filterMatchesSoak) continue;
      if (opts.filter && !f.toLowerCase().includes(opts.filter.toLowerCase())) continue;
      files.push(path.join(SCENARIOS_DIR, f));
    }
  }

  if (files.length === 0) {
    throw new Error("No QA scenarios matched.");
  }

  const seenIds = new Set();
  return files.map((filePath) => {
    const raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
    const id = raw.id;
    if (typeof id !== "string" || id !== id.trim() || !SAFE_ID_RE.test(id) || id.includes("..")) {
      throw new Error(`Invalid scenario id "${String(id)}" in ${filePath}.`);
    }
    if (seenIds.has(id)) {
      throw new Error(`Duplicate scenario id "${id}" in ${filePath}.`);
    }
    seenIds.add(id);
    return { filePath, data: raw };
  });
}

function stopChild(child) {
  if (!child || child.exitCode !== null || child.killed) return;
  try {
    child.kill("SIGTERM");
  } catch {
    // Ignore
  }
}

function startViteServer(onSpawn) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [VITE_BIN, "--host", "127.0.0.1", "--port", "0"],
      {
        cwd: ROOT,
        stdio: ["ignore", "pipe", "pipe"],
      }
    );
    onSpawn(child);

    let settled = false;
    let combined = "";

    const append = (chunk) => {
      combined += chunk.toString("utf8");
      if (combined.length > 16384) {
        combined = combined.slice(-16384);
      }
    };

    const timeout = setTimeout(() => {
      if (!settled) {
        settled = true;
        stopChild(child);
        reject(new Error(`Timed out waiting for Vite.\n${combined}`));
      }
    }, 20000);

    const onChunk = (chunk) => {
      append(chunk);
      if (settled) return;
      const clean = stripAnsi(combined);
      const match = clean.match(/http:\/\/127\.0\.0\.1:(\d+)/);
      if (match) {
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
        reject(new Error(`Vite exited early (${code}).\n${combined}`));
      }
    });
  });
}

async function analyzePngBuffer(page, pngBuffer) {
  const b64 = pngBuffer.toString("base64");
  return page.evaluate(async (base64Png) => {
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error("PNG decode failed"));
      img.src = `data:image/png;base64,${base64Png}`;
    });
    const canvas = document.createElement("canvas");
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0);
    const { data, width, height } = ctx.getImageData(0, 0, img.width, img.height);
    let count = 0;
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let sumR2 = 0;
    let sumG2 = 0;
    let sumB2 = 0;
    const colors = new Set();
    for (let y = 0; y < height; y += 4) {
      for (let x = 0; x < width; x += 4) {
        const i = (y * width + x) * 4;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        count += 1;
        sumR += r;
        sumG += g;
        sumB += b;
        sumR2 += r * r;
        sumG2 += g * g;
        sumB2 += b * b;
        if (colors.size < 256) colors.add(((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2));
      }
    }
    const meanR = sumR / count;
    const meanG = sumG / count;
    const meanB = sumB / count;
    const variance =
      (Math.max(0, sumR2 / count - meanR * meanR) +
        Math.max(0, sumG2 / count - meanG * meanG) +
        Math.max(0, sumB2 / count - meanB * meanB)) /
      3;
    return { variance: Number(variance.toFixed(2)), distinctColorBuckets: colors.size };
  }, b64);
}

function evaluateScenario(scenario, samples, allEvents, runMetrics, perf, heap, anomalies, checks) {
  const failures = [...anomalies];
  const lastSample = samples[samples.length - 1];
  const eventTypes = new Set(allEvents.map((e) => e.type));
  const peakSpeed = runMetrics.peakSpeed;

  for (const t of runMetrics.nonFiniteTicks) {
    failures.push(`NaN/Infinity detected at harnessTick=${t}`);
  }
  for (const st of runMetrics.stallEvents) {
    failures.push(
      `Potential 2D stall: moved <4px across ${st.durationTicks} ticks around (${st.x},${st.y}) at t=${st.tick}`
    );
  }
  if (checks.consoleErrors > 0) failures.push(`consoleErrors=${checks.consoleErrors}`);
  if (checks.pageErrors > 0) failures.push(`pageErrors=${checks.pageErrors}`);
  if (checks.webglLost) failures.push("webglContextLost=true");

  const a = scenario.assertions ?? {};
  if (a.minX !== undefined && lastSample.x < a.minX) failures.push(`end.x=${lastSample.x} < minX=${a.minX}`);
  if (a.maxX !== undefined && lastSample.x > a.maxX) failures.push(`end.x=${lastSample.x} > maxX=${a.maxX}`);
  if (a.minY !== undefined && lastSample.y < a.minY) failures.push(`end.y=${lastSample.y} < minY=${a.minY}`);
  if (a.maxY !== undefined && lastSample.y > a.maxY) failures.push(`end.y=${lastSample.y} > maxY=${a.maxY}`);
  if (a.minPeakSpeed !== undefined && peakSpeed < a.minPeakSpeed) {
    failures.push(`peakSpeed=${peakSpeed.toFixed(2)} < minPeakSpeed=${a.minPeakSpeed}`);
  }
  if (a.mustEmitEvents) {
    for (const evType of a.mustEmitEvents) {
      if (!eventTypes.has(evType)) failures.push(`missing required event "${evType}"`);
    }
  }
  if (a.forbidEvents) {
    for (const evType of a.forbidEvents) {
      if (eventTypes.has(evType)) failures.push(`emitted forbidden event "${evType}"`);
    }
  }
  if (a.mustNotRespawn && eventTypes.has("respawn")) {
    failures.push("unexpected respawn event");
  }
  if (a.minBrokenBarriers !== undefined && lastSample.brokenBarrierCount < a.minBrokenBarriers) {
    failures.push(
      `brokenBarrierCount=${lastSample.brokenBarrierCount} < minBrokenBarriers=${a.minBrokenBarriers}`
    );
  }
  if (a.maxFrameP95Ms !== undefined && perf.frameMs.p95 > a.maxFrameP95Ms) {
    failures.push(`frameP95=${perf.frameMs.p95}ms > maxFrameP95Ms=${a.maxFrameP95Ms}ms`);
  }
  if (a.maxRenderP95Ms !== undefined && perf.renderMs.p95 > a.maxRenderP95Ms) {
    failures.push(`renderP95=${perf.renderMs.p95}ms > maxRenderP95Ms=${a.maxRenderP95Ms}ms`);
  }
  if (a.maxSimP95Ms !== undefined && perf.simMs.p95 > a.maxSimP95Ms) {
    failures.push(`simP95=${perf.simMs.p95}ms > maxSimP95Ms=${a.maxSimP95Ms}ms`);
  }
  if (a.maxHeapDeltaMB !== undefined && heap.deltaMB !== null && heap.deltaMB > a.maxHeapDeltaMB) {
    failures.push(`heapDelta=${heap.deltaMB}MB > maxHeapDeltaMB=${a.maxHeapDeltaMB}MB`);
  }
  if (a.endAnimState !== undefined && lastSample.animState !== a.endAnimState) {
    failures.push(`endAnimState=${lastSample.animState} != ${a.endAnimState}`);
  }
  if (scenario.expectedEnd) {
    const exp = scenario.expectedEnd;
    if (Math.abs(lastSample.x - exp.x) > 0.1) {
      failures.push(`expectedEnd.x=${exp.x} != actual ${lastSample.x}`);
    }
    if (Math.abs(lastSample.y - exp.y) > 0.1) {
      failures.push(`expectedEnd.y=${exp.y} != actual ${lastSample.y}`);
    }
    if (Math.abs(lastSample.speed - exp.speed) > 0.05) {
      failures.push(`expectedEnd.speed=${exp.speed} != actual ${lastSample.speed}`);
    }
    if (lastSample.animState !== exp.animState) {
      failures.push(`expectedEnd.animState=${exp.animState} != actual ${lastSample.animState}`);
    }
  }

  return {
    passed: failures.length === 0,
    failures,
    peakSpeed: Number(peakSpeed.toFixed(3)),
    endState: lastSample,
    uniqueEvents: [...eventTypes].sort(),
  };
}

function appendHistory(entry) {
  let history = [];
  if (fs.existsSync(HISTORY_PATH)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(HISTORY_PATH, "utf8"));
      if (Array.isArray(parsed)) history = parsed;
    } catch {
      history = [];
    }
  }
  history.push(entry);
  if (history.length > 20) history = history.slice(-20);
  fs.mkdirSync(path.dirname(HISTORY_PATH), { recursive: true });
  fs.writeFileSync(HISTORY_PATH, JSON.stringify(history, null, 2) + "\n", "utf8");
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const scenarios = loadScenarios(opts);
  const pythonBin = detectPythonWithPillow();
  if (!pythonBin) {
    throw new Error("No Python interpreter with Pillow installed found (.venv, python3, or python).");
  }

  const useVideo = opts.videoMode === "on" || (opts.videoMode === "auto" && hasFfmpeg());
  const outDir = opts.outDir ?? path.join(QA_ARTIFACTS_ROOT, makeTimestamp());
  fs.mkdirSync(outDir, { recursive: true });

  let serverChild = null;
  let browser = null;

  const cleanup = async () => {
    if (browser) {
      const b = browser;
      browser = null;
      await b.close().catch(() => {});
    }
    if (serverChild) {
      const c = serverChild;
      serverChild = null;
      stopChild(c);
    }
  };

  const onSignal = (sig) => {
    console.error(`\nReceived ${sig}, shutting down QA runner...`);
    cleanup().finally(() => process.exit(130));
  };
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);

  let rawPath = null;
  let rawResults = [];
  let startupErrors = [];
  let rawPayload = null;

  try {
    const server = await startViteServer((child) => {
      serverChild = child;
    });
    console.log(
      `Artifacts root: ${ARTIFACTS_ROOT}\nStarted Vite at ${server.url} | scenarios=${scenarios.length} | stride=${opts.stride} | video=${useVideo}`
    );

    browser = await chromium.launch({
      headless: true,
      args: [
        "--use-gl=angle",
        "--use-angle=swiftshader",
        "--enable-unsafe-swiftshader",
        "--ignore-gpu-blocklist",
        "--enable-precise-memory-info",
      ],
    });

    const context = await browser.newContext({ viewport: { width: 848, height: 480 } });
    const page = await context.newPage();

    const consoleErrors = [];
    const pageErrors = [];
    await page.addInitScript(() => {
      window.__ROLY_WEBGL_CONTEXT_LOST__ = false;
      const markLost = () => {
        window.__ROLY_WEBGL_CONTEXT_LOST__ = true;
      };
      window.addEventListener("webglcontextlost", markLost, true);
      document.addEventListener("webglcontextlost", markLost, true);
    });
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      pageErrors.push(String(err));
    });

    await page.goto(server.url, { waitUntil: "networkidle", timeout: 30000 });
    await page.waitForFunction(
      () =>
        Boolean(window.__ROLY_DEBUG__) &&
        typeof window.__ROLY_DEBUG__.stepTicks === "function",
      null,
      { timeout: 15000 }
    );

    if (consoleErrors.length > 0 || pageErrors.length > 0) {
      startupErrors = [
        ...consoleErrors.map((e) => `startup console error: ${e}`),
        ...pageErrors.map((e) => `startup page error: ${e}`),
      ];
    }

    const canvas = page.locator("canvas").first();

    for (const { filePath, data: scenario } of scenarios) {
      const errStartConsole = consoleErrors.length;
      const errStartPage = pageErrors.length;
      const frameDir = path.join(outDir, "_frames", scenario.id);
      fs.mkdirSync(frameDir, { recursive: true });

      const targetVp = scenario.viewport ?? { w: 848, h: 480 };
      await page.setViewportSize({ width: targetVp.w, height: targetVp.h });

      await page.evaluate((sc) => {
        window.__ROLY_DEBUG__.prepareScenario(sc, { paused: true });
      }, scenario);

      const heapStartMB = await page.evaluate(() => window.__ROLY_DEBUG__.getPerf().jsHeapMB);

      const samples = [];
      const allEvents = [];
      const anomalies = [];
      const rawTotal = Number(scenario.totalTicks);
      const totalTicks = Number.isFinite(rawTotal) ? Math.max(0, Math.floor(rawTotal)) : 120;
      const stride = opts.stride;
      const renderEveryTick = Boolean(scenario.stress || scenario.id.startsWith("soak_"));
      const totalFramesExpected = Math.ceil(totalTicks / stride) + 1;
      const midIdx = Math.floor(totalFramesExpected / 2);

      let firstBuf = null;
      let midBuf = null;
      let lastBuf = null;
      let frameIndex = 0;
      let elapsedTicks = 0;

      const captureSample = async (stepEvents) => {
        const st = await page.evaluate(() => window.__ROLY_DEBUG__.getState());
        const fileName = `frame_${String(frameIndex).padStart(4, "0")}.png`;
        const pngPath = path.join(frameDir, fileName);
        const buf = await canvas.screenshot({ path: pngPath, type: "png" });

        if (frameIndex === 0) firstBuf = buf;
        if (frameIndex === midIdx) midBuf = buf;
        lastBuf = buf;

        const sample = {
          frameIndex,
          file: fileName,
          tick: st.harnessTick,
          playerTick: st.ticks,
          relTick: elapsedTicks,
          x: st.x,
          y: st.y,
          vx: st.vx,
          vy: st.vy,
          speed: st.speed,
          grounded: st.grounded,
          animState: st.animState,
          activeAux: st.activeAux,
          brokenBarrierCount: st.brokenBarrierCount,
          events: stepEvents,
        };
        samples.push(sample);
        for (const ev of stepEvents) allEvents.push(ev);
        frameIndex += 1;
        return st;
      };

      await captureSample([]);

      while (elapsedTicks < totalTicks) {
        const stepCount = Math.min(stride, totalTicks - elapsedTicks);
        const stepRes = await page.evaluate(
          ({ n, everyTick }) => window.__ROLY_DEBUG__.stepTicks(n, undefined, { renderEveryTick: everyTick }),
          { n: stepCount, everyTick: renderEveryTick }
        );
        elapsedTicks += stepCount;
        await captureSample(stepRes.events);
      }

      const varianceTargets = [
        { label: "first", buf: firstBuf },
        { label: "mid", buf: midBuf },
        { label: "last", buf: lastBuf },
      ].filter((t) => t.buf !== null);

      for (const target of varianceTargets) {
        const stats = await analyzePngBuffer(page, target.buf);
        if (stats.variance <= 10 || stats.distinctColorBuckets < 10) {
          anomalies.push(
            `Low-variance/blank frame (${target.label}): var=${stats.variance}, colors=${stats.distinctColorBuckets}`
          );
        }
      }

      const perf = await page.evaluate(() => window.__ROLY_DEBUG__.getPerf());
      const runMetrics = await page.evaluate(() => window.__ROLY_DEBUG__.getRunMetrics());
      const trace = await page.evaluate(() => window.__ROLY_DEBUG__.getTrace());
      const heapEndMB = perf.jsHeapMB;
      const heap = {
        startMB: heapStartMB,
        endMB: heapEndMB,
        available: heapStartMB !== null && heapEndMB !== null,
        deltaMB:
          heapStartMB !== null && heapEndMB !== null
            ? Number((heapEndMB - heapStartMB).toFixed(2))
            : null,
      };
      const webglLost = await page.evaluate(() => Boolean(window.__ROLY_WEBGL_CONTEXT_LOST__));
      const checks = {
        consoleErrors: consoleErrors.length - errStartConsole,
        pageErrors: pageErrors.length - errStartPage,
        webglLost,
      };
      const evalResult = evaluateScenario(
        scenario,
        samples,
        allEvents,
        runMetrics,
        perf,
        heap,
        anomalies,
        checks
      );

      if (scenario.stress) {
        await page.evaluate(() => window.__ROLY_DEBUG__.setPerfStress({ enabled: false }));
      }
      if (scenario.viewport) {
        await page.setViewportSize({ width: 848, height: 480 });
      }

      console.log(
        `${evalResult.passed ? "PASS" : "FAIL"} ${scenario.id} | ${perf.rendererWidth}x${perf.rendererHeight} | frames=${samples.length} | end=(${evalResult.endState.x},${evalResult.endState.y}) | peak=${evalResult.peakSpeed.toFixed(2)} | p95=${perf.simMs.p95}/${perf.renderMs.p95}/${perf.frameMs.p95}ms | heapΔ=${heap.deltaMB ?? "N/A"}MB${evalResult.failures.length ? " | " + evalResult.failures.join("; ") : ""}`
      );

      rawResults.push({
        id: scenario.id,
        title: scenario.title ?? scenario.id,
        description: scenario.description ?? "",
        sourceFile: path.relative(ROOT, filePath).replaceAll("\\", "/"),
        seed: scenario.seed ?? 1337,
        totalTicks,
        stride,
        mustEmitEvents: scenario.assertions?.mustEmitEvents ?? [],
        frameDir,
        samples,
        events: allEvents,
        trace,
        perf,
        heap,
        checks,
        passed: evalResult.passed,
        failures: evalResult.failures,
        peakSpeed: evalResult.peakSpeed,
        endState: evalResult.endState,
        uniqueEvents: evalResult.uniqueEvents,
      });
    }

    rawPayload = {
      generatedAt: new Date().toISOString(),
      tag: opts.tag ?? null,
      artifactsRoot: ARTIFACTS_ROOT,
      outDir,
      stride: opts.stride,
      fps: Number((60 / opts.stride).toFixed(2)),
      maxKeyframes: opts.maxKeyframes,
      videoRequested: useVideo,
      keepRaw: opts.keepRaw,
      startupErrors,
      consoleErrors,
      pageErrors,
      scenarios: rawResults,
    };
    rawPath = path.join(outDir, "raw_run.json");
    fs.writeFileSync(rawPath, JSON.stringify(rawPayload, null, 2) + "\n", "utf8");
  } finally {
    process.removeListener("SIGINT", onSignal);
    process.removeListener("SIGTERM", onSignal);
    // Close Chromium + Vite BEFORE packing/encoding to free ~400MB RAM
    await cleanup();
  }

  const packArgs = [
    path.join(ROOT, "scripts", "qa_pack.py"),
    rawPath,
    "--max-keyframes",
    String(opts.maxKeyframes),
  ];
  if (useVideo) packArgs.push("--video");
  if (opts.keepRaw) packArgs.push("--keep-raw");
  if (opts.updateBaseline) packArgs.push("--update-baseline");
  if (opts.checkBaseline) packArgs.push("--check-baseline");

  const packRes = spawnSync(pythonBin, packArgs, { stdio: "inherit", cwd: ROOT });
  const packFailed = packRes.status !== 0;
  if (packFailed && !opts.checkBaseline && !opts.updateBaseline) {
    throw new Error(`qa_pack.py exited with status ${packRes.status}`);
  }

  const summaryPath = path.join(outDir, "summary.json");
  let authoritativePassed = startupErrors.length === 0 && rawResults.every((r) => r.passed) && !packFailed;
  let authoritativeFailedCount = rawResults.filter((r) => !r.passed).length;
  if (fs.existsSync(summaryPath)) {
    try {
      const summary = JSON.parse(fs.readFileSync(summaryPath, "utf8"));
      authoritativePassed = Boolean(summary.aggregatePassed) && !packFailed;
      if (Array.isArray(summary.scenarios)) {
        authoritativeFailedCount = summary.scenarios.filter((s) => !s.effectivePassed).length;
      }
    } catch {
      authoritativePassed = false;
    }
  }
  appendHistory({
    timestamp: rawPayload.generatedAt,
    tag: opts.tag ?? null,
    outDir,
    passed: authoritativePassed,
    scenarioCount: rawResults.length,
    failedCount: authoritativeFailedCount,
    scenarios: rawResults.map((r) => r.id),
  });

  console.log(`\nQA Digest : ${path.join(outDir, "digest.md")}`);
  console.log(`QA Gallery: ${path.join(outDir, "report.html")}`);
  process.exitCode = authoritativePassed ? 0 : 1;
}

main().catch((err) => {
  console.error("qa:run failed:", err);
  process.exit(1);
});
