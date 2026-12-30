import type { AuxSlot } from "../input";
import { GYM_SECTIONS, type QaHarnessHandle, type QaScenario } from "./qaHarness";

interface ScenarioManifestEntry {
  id: string;
  file: string;
  title: string;
  description?: string;
}

export interface QaOverlayController {
  toggle: () => void;
  show: () => void;
  hide: () => void;
  isVisible: () => boolean;
  update: () => void;
  triggerSaveRepro: () => Promise<void>;
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function blurOnClick(btn: HTMLButtonElement, fn: () => void): void {
  btn.addEventListener("click", () => {
    btn.blur();
    fn();
  });
}

function makeButton(label: string, title?: string): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.textContent = label;
  if (title) btn.title = title;
  Object.assign(btn.style, {
    background: "#1a2540",
    color: "#d9e6ff",
    border: "1px solid #355086",
    borderRadius: "4px",
    padding: "4px 6px",
    fontSize: "11px",
    fontFamily: "monospace",
    cursor: "pointer",
  });
  return btn;
}

export function createQaOverlay(
  canvas: HTMLCanvasElement,
  harness: QaHarnessHandle
): QaOverlayController {
  const panel = document.createElement("aside");
  panel.id = "roly-qa-drawer";
  Object.assign(panel.style, {
    position: "fixed",
    top: "12px",
    right: "12px",
    width: "272px",
    maxHeight: "calc(100vh - 24px)",
    overflowY: "auto",
    background: "rgba(9, 14, 28, 0.92)",
    border: "1px solid #33528f",
    borderRadius: "8px",
    padding: "10px",
    color: "#dce8ff",
    fontFamily: "monospace",
    fontSize: "11px",
    lineHeight: "1.35",
    zIndex: "9999",
    display: "none",
    boxShadow: "0 10px 28px rgba(0, 0, 0, 0.5)",
    backdropFilter: "blur(6px)",
  });

  // Stop click/key propagation inside panel where appropriate
  panel.addEventListener("mousedown", (e) => e.stopPropagation());
  panel.addEventListener("pointerdown", (e) => e.stopPropagation());
  panel.addEventListener("wheel", (e) => e.stopPropagation());
  panel.addEventListener("keydown", (e) => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "SELECT" || tag === "INPUT" || tag === "TEXTAREA") {
      e.stopPropagation();
    }
  });

  const header = document.createElement("div");
  Object.assign(header.style, {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    borderBottom: "1px solid #253861",
    paddingBottom: "6px",
    marginBottom: "8px",
  });
  const titleEl = document.createElement("strong");
  titleEl.textContent = "QA STUDIO (F4)";
  titleEl.style.color = "#6cf2ff";
  const closeBtn = makeButton("×", "Hide QA Drawer (F4)");
  closeBtn.style.padding = "1px 6px";
  blurOnClick(closeBtn, () => hide());
  header.append(titleEl, closeBtn);
  panel.appendChild(header);

  const sectionLabel = (text: string): HTMLDivElement => {
    const el = document.createElement("div");
    el.textContent = text;
    Object.assign(el.style, {
      fontSize: "10px",
      color: "#7ea2db",
      textTransform: "uppercase",
      letterSpacing: "0.06em",
      margin: "8px 0 4px",
    });
    return el;
  };

  // 1. Live telemetry bar
  const telemetry = document.createElement("div");
  Object.assign(telemetry.style, {
    background: "#0d152a",
    border: "1px solid #23375e",
    borderRadius: "4px",
    padding: "6px",
    whiteSpace: "pre",
    fontSize: "10px",
    color: "#c8e3ff",
  });
  panel.appendChild(telemetry);

  // 2. Time controls
  panel.appendChild(sectionLabel("Time Controls"));
  const timeRow = document.createElement("div");
  Object.assign(timeRow.style, { display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "4px" });
  const pauseBtn = makeButton("Pause");
  const step1Btn = makeButton("+1f");
  const step5Btn = makeButton("+5f");
  const step15Btn = makeButton("+15f");
  blurOnClick(pauseBtn, () => {
    if (harness.api.isPaused()) harness.api.resume();
    else harness.api.pause();
    refresh();
  });
  blurOnClick(step1Btn, () => {
    harness.api.pause();
    harness.api.stepTicks(1, undefined, { useLiveInput: true });
    refresh();
  });
  blurOnClick(step5Btn, () => {
    harness.api.pause();
    harness.api.stepTicks(5, undefined, { useLiveInput: true });
    refresh();
  });
  blurOnClick(step15Btn, () => {
    harness.api.pause();
    harness.api.stepTicks(15, undefined, { useLiveInput: true });
    refresh();
  });
  timeRow.append(pauseBtn, step1Btn, step5Btn, step15Btn);
  panel.appendChild(timeRow);

  const slowRow = document.createElement("div");
  Object.assign(slowRow.style, {
    display: "grid",
    gridTemplateColumns: "repeat(5, 1fr)",
    gap: "4px",
    marginTop: "4px",
  });
  const s025 = makeButton("0.25×");
  const s05 = makeButton("0.5×");
  const s1 = makeButton("1×");
  const resetBtn = makeButton("Reset");
  const f3Btn = makeButton("F3");
  blurOnClick(s025, () => {
    harness.api.setTimeScale(0.25);
    refresh();
  });
  blurOnClick(s05, () => {
    harness.api.setTimeScale(0.5);
    refresh();
  });
  blurOnClick(s1, () => {
    harness.api.setTimeScale(1);
    refresh();
  });
  blurOnClick(resetBtn, () => {
    harness.api.resetRun();
    refresh();
  });
  blurOnClick(f3Btn, () => {
    harness.api.toggleDebugHud();
  });
  const takeCtrlBtn = makeButton("Take Ctrl", "Cancel scenario playback and regain live control");
  takeCtrlBtn.style.width = "100%";
  takeCtrlBtn.style.marginTop = "4px";
  takeCtrlBtn.style.display = "none";
  blurOnClick(takeCtrlBtn, () => {
    harness.api.takeControl();
    refresh();
  });
  slowRow.append(s025, s05, s1, resetBtn, f3Btn);
  panel.appendChild(slowRow);
  panel.appendChild(takeCtrlBtn);

  // 3. Quick warp grid
  panel.appendChild(sectionLabel("Quick Warp"));
  const warpGrid = document.createElement("div");
  Object.assign(warpGrid.style, { display: "grid", gridTemplateColumns: "1fr 1fr", gap: "4px" });
  for (const sec of GYM_SECTIONS) {
    const btn = makeButton(sec.label);
    btn.style.fontSize = "10px";
    btn.style.textAlign = "left";
    blurOnClick(btn, () => {
      harness.api.warpToSection(sec.id);
      refresh();
    });
    warpGrid.appendChild(btn);
  }
  panel.appendChild(warpGrid);

  // 4. Loadout / Mode toggles
  panel.appendChild(sectionLabel("Aux / Mode"));
  const auxRow = document.createElement("div");
  Object.assign(auxRow.style, { display: "grid", gridTemplateColumns: "repeat(8, 1fr)", gap: "3px" });
  const auxButtons: HTMLButtonElement[] = [];
  for (let i = 1; i <= 8; i++) {
    const slot = i as AuxSlot;
    const btn = makeButton(`${i}`);
    btn.style.padding = "3px 0";
    blurOnClick(btn, () => {
      harness.api.setAux(slot);
      refresh();
    });
    auxButtons.push(btn);
    auxRow.appendChild(btn);
  }
  panel.appendChild(auxRow);

  const modeRow = document.createElement("div");
  Object.assign(modeRow.style, {
    display: "grid",
    gridTemplateColumns: "repeat(3, 1fr)",
    gap: "4px",
    marginTop: "4px",
  });
  const speciesBtn = makeButton("ROLY/BASE");
  const rollModeBtn = makeButton("ROLL");
  const speedBtn = makeButton("SPD +0");
  blurOnClick(speciesBtn, () => {
    const s = harness.api.getState();
    const next = s.speciesMode === "ROLY" ? "BASE" : "ROLY";
    harness.api.setSpeciesMode(next);
    refresh();
  });
  blurOnClick(rollModeBtn, () => {
    const s = harness.api.getState();
    const next = s.rollMode === "HOLD" ? "TOGGLE" : "HOLD";
    harness.api.setRollMode(next);
    refresh();
  });
  blurOnClick(speedBtn, () => {
    const s = harness.api.getState();
    const next = s.speedUpgradeStacks === 0 ? 2 : s.speedUpgradeStacks === 2 ? 5 : 0;
    harness.api.setSpeedUpgradeStacks(next);
    refresh();
  });
  modeRow.append(speciesBtn, rollModeBtn, speedBtn);
  panel.appendChild(modeRow);

  // 5. Repro & Recording
  panel.appendChild(sectionLabel("Repro & Footage"));
  const statusEl = document.createElement("div");
  statusEl.style.fontSize = "10px";
  statusEl.style.color = "#ffd666";
  statusEl.style.minHeight = "14px";
  statusEl.style.marginBottom = "4px";
  panel.appendChild(statusEl);

  const recRow = document.createElement("div");
  Object.assign(recRow.style, { display: "grid", gridTemplateColumns: "1fr 1fr", gap: "4px" });
  const saveReproBtn = makeButton("Save Repro (F8)");
  const recWebmBtn = makeButton("Rec WebM");

  const triggerSaveRepro = async () => {
    const repro = harness.api.exportReproScenario();
    const filename = `${repro.id}.json`;
    try {
      const resp = await fetch("/__qa/save-repro", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(repro),
      });
      if (resp.ok) {
        const data = (await resp.json()) as { ok: boolean; path?: string; command?: string };
        if (data.ok && data.command) {
          try {
            await navigator.clipboard.writeText(data.command);
            statusEl.textContent = `Saved repro (cmd copied)`;
          } catch {
            statusEl.textContent = `Saved ${data.path ?? filename}`;
          }
          return;
        }
      }
    } catch {
      // Fall back to browser download outside Vite dev server
    }
    const blob = new Blob([JSON.stringify(repro, null, 2) + "\n"], { type: "application/json" });
    downloadBlob(blob, filename);
    statusEl.textContent = `Downloaded ${filename}`;
  };
  blurOnClick(saveReproBtn, () => {
    void triggerSaveRepro();
  });

  let mediaRecorder: MediaRecorder | null = null;
  let recorderBusy = false;
  blurOnClick(recWebmBtn, () => {
    if (recorderBusy) return;
    if (mediaRecorder && mediaRecorder.state === "recording") {
      recorderBusy = true;
      mediaRecorder.stop();
      return;
    }
    if (typeof canvas.captureStream !== "function" || typeof MediaRecorder === "undefined") {
      statusEl.textContent = "MediaRecorder unsupported.";
      return;
    }
    let stream: MediaStream | null = null;
    try {
      stream = canvas.captureStream(60);
      const mimeCandidates = [
        "video/webm;codecs=vp9",
        "video/webm;codecs=vp8",
        "video/webm",
        "video/mp4",
      ];
      const chosenMime = mimeCandidates.find((m) => {
        try {
          return MediaRecorder.isTypeSupported(m);
        } catch {
          return false;
        }
      });
      const rec = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime })
        : new MediaRecorder(stream);
      const sessionChunks: Blob[] = [];
      const sessionStream = stream;
      const ext = chosenMime?.includes("mp4") ? "mp4" : "webm";
      const blobType = chosenMime?.split(";")[0] ?? "video/webm";

      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) sessionChunks.push(ev.data);
      };
      rec.onerror = () => {
        sessionStream.getTracks().forEach((t) => t.stop());
        sessionChunks.length = 0;
        mediaRecorder = null;
        recorderBusy = false;
        recWebmBtn.textContent = "Rec WebM";
        recWebmBtn.style.borderColor = "#355086";
        statusEl.textContent = "Recording error.";
      };
      rec.onstop = () => {
        try {
          const blob = new Blob(sessionChunks, { type: blobType });
          const stamp = new Date().toISOString().replace(/[:.]/g, "-");
          const name = `roly_clip_${stamp}.${ext}`;
          downloadBlob(blob, name);
          statusEl.textContent = `Saved ${name}`;
        } finally {
          sessionChunks.length = 0;
          sessionStream.getTracks().forEach((t) => t.stop());
          mediaRecorder = null;
          recorderBusy = false;
          recWebmBtn.textContent = "Rec WebM";
          recWebmBtn.style.borderColor = "#355086";
        }
      };
      rec.start();
      mediaRecorder = rec;
      recWebmBtn.textContent = "Stop Rec";
      recWebmBtn.style.borderColor = "#ff6b6b";
      statusEl.textContent = `Recording 60fps (${ext})...`;
    } catch (err) {
      if (stream) stream.getTracks().forEach((t) => t.stop());
      mediaRecorder = null;
      recorderBusy = false;
      statusEl.textContent = `Rec error: ${(err as Error).message}`;
    }
  });
  recRow.append(saveReproBtn, recWebmBtn);
  panel.appendChild(recRow);

  // Built-in scenario dropdown (populated from Vite dev server /qa/scenarios/manifest.json)
  const scenarioRow = document.createElement("div");
  Object.assign(scenarioRow.style, {
    display: "grid",
    gridTemplateColumns: "1fr auto",
    gap: "4px",
    marginTop: "4px",
  });
  const scenarioSelect = document.createElement("select");
  Object.assign(scenarioSelect.style, {
    background: "#0d152a",
    color: "#d9e6ff",
    border: "1px solid #355086",
    borderRadius: "4px",
    fontSize: "10px",
    fontFamily: "monospace",
    padding: "3px 4px",
  });
  const defaultOpt = document.createElement("option");
  defaultOpt.value = "";
  defaultOpt.textContent = "Select scenario...";
  scenarioSelect.appendChild(defaultOpt);

  const playSelectedBtn = makeButton("Play");
  blurOnClick(playSelectedBtn, () => {
    const file = scenarioSelect.value;
    if (!file) return;
    fetch(`/${file.replace(/^\/+/, "")}`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<QaScenario>;
      })
      .then((scenario) => {
        harness.api.playScenario(scenario);
        statusEl.textContent = `Playing ${scenario.id}`;
        refresh();
      })
      .catch((err) => {
        statusEl.textContent = `Load failed: ${(err as Error).message}`;
      });
  });
  scenarioRow.append(scenarioSelect, playSelectedBtn);
  panel.appendChild(scenarioRow);

  const fileInput = document.createElement("input");
  fileInput.type = "file";
  fileInput.accept = ".json,application/json";
  fileInput.style.display = "none";
  fileInput.addEventListener("change", () => {
    const f = fileInput.files?.[0];
    if (!f) return;
    f.text()
      .then((text) => {
        const scenario = JSON.parse(text) as QaScenario;
        harness.api.playScenario(scenario);
        statusEl.textContent = `Playing ${scenario.id}`;
        refresh();
      })
      .catch((err) => {
        statusEl.textContent = `Invalid JSON: ${(err as Error).message}`;
      })
      .finally(() => {
        fileInput.value = "";
      });
  });
  const loadFileBtn = makeButton("Load & Play Scenario JSON...");
  loadFileBtn.style.width = "100%";
  loadFileBtn.style.marginTop = "4px";
  blurOnClick(loadFileBtn, () => fileInput.click());
  panel.append(loadFileBtn, fileInput);

  // 6. Recent events feed
  panel.appendChild(sectionLabel("Recent Events"));
  const eventsEl = document.createElement("div");
  Object.assign(eventsEl.style, {
    background: "#0d152a",
    border: "1px solid #23375e",
    borderRadius: "4px",
    padding: "5px 6px",
    fontSize: "10px",
    minHeight: "64px",
    whiteSpace: "pre",
    color: "#9fd8cb",
  });
  panel.appendChild(eventsEl);

  document.body.appendChild(panel);

  // Best-effort manifest fetch when served by Vite dev server
  let manifestLoaded = false;
  const loadManifestOnce = () => {
    if (manifestLoaded) return;
    manifestLoaded = true;
    fetch("/qa/scenarios/manifest.json")
      .then((res) => (res.ok ? (res.json() as Promise<{ scenarios: ScenarioManifestEntry[] }>) : null))
      .then((data) => {
        if (!data?.scenarios) return;
        for (const s of data.scenarios) {
          const opt = document.createElement("option");
          opt.value = s.file;
          opt.textContent = s.title;
          scenarioSelect.appendChild(opt);
        }
      })
      .catch(() => {
        // Ignore when running outside dev server
      });
  };

  let visible = false;
  let frameCounter = 0;

  const refresh = () => {
    const s = harness.api.getState();
    const perf = harness.api.getPerf();
    telemetry.textContent =
      `tick: ${s.ticks}  spd: ${s.speed.toFixed(2)}\n` +
      `pos : (${s.x.toFixed(1)}, ${s.y.toFixed(1)})\n` +
      `anim: ${s.animState}  aux: ${s.activeAux}\n` +
      `p95 : ${perf.frameMs.p95.toFixed(2)}ms  scale: ${s.timeScale}x`;

    pauseBtn.textContent = s.paused ? "Play" : "Pause";
    pauseBtn.style.borderColor = s.paused ? "#ffd666" : "#355086";
    takeCtrlBtn.style.display = s.scenarioActive ? "block" : "none";
    speciesBtn.textContent = s.speciesMode;
    rollModeBtn.textContent = s.rollMode;
    speedBtn.textContent = `SPD +${s.speedUpgradeStacks}`;

    const maxSlots = s.speciesMode === "ROLY" ? 7 : 8;
    auxButtons.forEach((btn, idx) => {
      const slot = idx + 1;
      const enabled = slot <= maxSlots;
      btn.disabled = !enabled;
      btn.style.opacity = enabled ? "1" : "0.35";
      btn.style.cursor = enabled ? "pointer" : "not-allowed";
      const active = slot === s.activeAux;
      btn.style.borderColor = active ? "#6cf2ff" : "#355086";
      btn.style.color = active ? "#fff2b2" : "#d9e6ff";
    });

    const recent = harness.getRecentEvents(6);
    eventsEl.textContent =
      recent.length === 0
        ? "(no events yet)"
        : recent.map((e) => `t=${e.tick} ${e.type}`).join("\n");
  };

  const show = () => {
    visible = true;
    panel.style.display = "block";
    loadManifestOnce();
    refresh();
  };

  const hide = () => {
    visible = false;
    panel.style.display = "none";
  };

  return {
    toggle: () => {
      if (visible) hide();
      else show();
    },
    show,
    hide,
    isVisible: () => visible,
    update: () => {
      if (!visible) return;
      frameCounter += 1;
      if (frameCounter % 6 === 0) refresh();
    },
    triggerSaveRepro,
  };
}
