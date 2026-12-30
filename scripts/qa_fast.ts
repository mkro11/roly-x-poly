import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import {
  findFirstDivergence,
  isSafeScenarioId,
  runScenarioHeadless,
  type QaEventRecord,
  type QaScenario,
  type QaTracePoint,
} from "../src/dev/scenarioCore";
import { buildGymWorld } from "../src/world/gymMap";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCENARIOS_DIR = path.join(ROOT, "qa", "scenarios");
const DEFAULT_BASELINE_DIR = path.join(ROOT, "qa", "baselines");

interface BaselineManifest {
  schemaVersion: number;
  scenarios: Record<
    string,
    {
      id: string;
      seed: number;
      totalTicks: number;
      endState: { x: number; y: number; speed: number; animState: string };
      peakSpeed: number;
      uniqueEvents: string[];
      traceFile?: string;
      tolerances?: { posPx?: number; endSpeed?: number; peakSpeed?: number };
    }
  >;
}

function parseArgs(argv: string[]) {
  const opts = {
    scenarios: [] as string[],
    filter: null as string | null,
    includeSoak: false,
    checkBaseline: false,
    baselineDir: DEFAULT_BASELINE_DIR,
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
    } else if (a === "--check-baseline") {
      opts.checkBaseline = true;
    } else if (a === "--baseline-dir" && argv[i + 1]) {
      opts.baselineDir = path.resolve(argv[++i]);
    } else {
      console.error(`Unknown argument: ${a}`);
      process.exit(2);
    }
  }
  return opts;
}

function loadScenarios(opts: ReturnType<typeof parseArgs>): QaScenario[] {
  const files: string[] = [];
  if (opts.scenarios.length > 0) {
    for (const s of opts.scenarios) files.push(path.resolve(ROOT, s));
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
  if (files.length === 0) throw new Error("No QA scenarios matched.");

  const seen = new Set<string>();
  return files.map((fp) => {
    const data = JSON.parse(fs.readFileSync(fp, "utf8")) as QaScenario;
    if (!isSafeScenarioId(data.id)) {
      throw new Error(`Invalid scenario id "${String(data.id)}" in ${fp}`);
    }
    if (seen.has(data.id)) {
      throw new Error(`Duplicate scenario id "${data.id}" in ${fp}`);
    }
    seen.add(data.id);
    return data;
  });
}

function main(): void {
  const tStart = performance.now();
  const opts = parseArgs(process.argv.slice(2));
  const scenarios = loadScenarios(opts);
  const world = buildGymWorld();

  let baselines: BaselineManifest | null = null;
  if (opts.checkBaseline) {
    const mp = path.join(opts.baselineDir, "baselines.json");
    if (!fs.existsSync(mp)) {
      console.error(`Missing baseline manifest: ${mp}. Run npm run qa:golden:update first.`);
      process.exit(1);
    }
    baselines = JSON.parse(fs.readFileSync(mp, "utf8")) as BaselineManifest;
  }

  let passCount = 0;
  for (const sc of scenarios) {
    const res = runScenarioHeadless(sc, world);
    const failures = [...res.failures];
    let divNote = "";

    if (baselines) {
      const base = baselines.scenarios[sc.id];
      if ((baselines.schemaVersion ?? 0) < 3) {
        failures.push(`baseline manifest schemaVersion ${baselines.schemaVersion} < 3`);
      }
      if (!base) {
        failures.push(`missing golden baseline for ${sc.id}`);
      } else {
        const scSeed = sc.seed ?? 1337;
        if (scSeed !== base.seed) {
          failures.push(`seed ${scSeed} vs golden ${base.seed}`);
        }
        const posTol = base.tolerances?.posPx ?? 1.0;
        const spdTol = base.tolerances?.peakSpeed ?? 0.15;
        const endSpdTol = base.tolerances?.endSpeed ?? 0.15;
        if (Math.abs(res.endState.x - base.endState.x) > posTol) {
          failures.push(`end.x ${res.endState.x} vs golden ${base.endState.x}`);
        }
        if (Math.abs(res.endState.y - base.endState.y) > posTol) {
          failures.push(`end.y ${res.endState.y} vs golden ${base.endState.y}`);
        }
        if (Math.abs(res.endState.speed - base.endState.speed) > endSpdTol) {
          failures.push(`end.speed ${res.endState.speed} vs golden ${base.endState.speed}`);
        }
        if (Math.abs(res.peakSpeed - base.peakSpeed) > spdTol) {
          failures.push(`peakSpeed ${res.peakSpeed} vs golden ${base.peakSpeed}`);
        }
        if (res.endState.animState !== base.endState.animState) {
          failures.push(`endAnimState ${res.endState.animState} vs golden ${base.endState.animState}`);
        }

        const traceRel = base.traceFile;
        if (!traceRel) {
          failures.push(`missing traceFile entry in golden baseline for ${sc.id}`);
        } else {
          const tracePath = path.join(opts.baselineDir, traceRel);
          if (!fs.existsSync(tracePath)) {
            failures.push(`missing baseline trace file: ${traceRel}`);
          } else {
            const baseTraceData = JSON.parse(fs.readFileSync(tracePath, "utf8")) as {
              trace: QaTracePoint[];
              events: QaEventRecord[];
            };
            const div = findFirstDivergence(
              baseTraceData.trace,
              res.trace,
              baseTraceData.events,
              res.events,
              { expectedTotalTicks: Math.max(0, Math.floor(sc.totalTicks)) }
            );
            if (div) {
              failures.push(`first divergence at tick ${div.tick} (${div.fields.join(",")})`);
              const lines = div.window.map(
                (w) =>
                  `      t=${w.t}: base=${w.a ? `(${w.a.x},${w.a.y} v=${w.a.v} ${w.a.anim})` : "none"} ev=[${w.eventsA.join(",")}] | cur=${w.b ? `(${w.b.x},${w.b.y} v=${w.b.v} ${w.b.anim})` : "none"} ev=[${w.eventsB.join(",")}]`
              );
              divNote = "\n" + lines.join("\n");
            }
          }
        }
      }
    }

    const ok = failures.length === 0;
    if (ok) passCount += 1;
    console.log(
      `${ok ? "PASS" : "FAIL"} ${sc.id} | t=${sc.totalTicks} | end=(${res.endState.x},${res.endState.y}) | peak=${res.peakSpeed.toFixed(2)} | ev=${res.uniqueEvents.join(",") || "—"}${failures.length ? " | " + failures.join("; ") : ""}${divNote}`
    );
  }

  const elapsedMs = (performance.now() - tStart).toFixed(1);
  console.log(`\nqa:fast complete: ${passCount}/${scenarios.length} passed in ${elapsedMs}ms (0 image tokens)`);
  process.exit(passCount === scenarios.length ? 0 : 1);
}

main();
