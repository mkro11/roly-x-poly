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
    if (e.code === "F4" || e.code === "F8") return;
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

  // 2. Time controls + Rewind
  panel.appendChild(sectionLabel("Time & Rewind"));
  const timeRow = document.createElement("div");
  Object.assign(timeRow.style, { display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: "2px" });
  const rw15Btn = makeButton("-15", "Rewind 15 ticks");
  const rw5Btn = makeButton("-5", "Rewind 5 ticks");
  const rw1Btn = makeButton("-1", "Rewind 1 tick");
  const pauseBtn = makeButton("||", "Pause / Play");
  const step1Btn = makeButton("+1", "Step +1 tick (uses live + sticky inputs)");
  const step5Btn = makeButton("+5", "Step +5 ticks");
  const step15Btn = makeButton("+15", "Step +15 ticks");
  for (const b of [rw15Btn, rw5Btn, rw1Btn, pauseBtn, step1Btn, step5Btn, step15Btn]) {
    b.style.padding = "3px 0";
    b.style.fontSize = "10px";
  }

  const sticky: Record<"left" | "right" | "up" | "down" | "jumpHeld" | "auxHeld" | "reelInHeld", boolean> = {
    left: false,
    right: false,
    up: false,
    down: false,
    jumpHeld: false,
    auxHeld: false,
    reelInHeld: false,
  };
  const getStickyPayload = () => {
    const out: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(sticky)) {
      if (v) out[k] = true;
    }
    return Object.keys(out).length > 0 ? out : undefined;
  };

  blurOnClick(rw15Btn, () => {
    harness.api.rewindTicks(15);
    refresh();
  });
  blurOnClick(rw5Btn, () => {
    harness.api.rewindTicks(5);
    refresh();
  });
  blurOnClick(rw1Btn, () => {
    harness.api.rewindTicks(1);
    refresh();
  });
  blurOnClick(pauseBtn, () => {
    if (harness.api.isPaused()) harness.api.resume();
    else harness.api.pause();
    refresh();
  });
  blurOnClick(step1Btn, () => {
    harness.api.pause();
    harness.api.stepTicks(1, undefined, { useLiveInput: true, stickyInput: getStickyPayload() });
    refresh();
  });
  blurOnClick(step5Btn, () => {
    harness.api.pause();
    harness.api.stepTicks(5, undefined, { useLiveInput: true, stickyInput: getStickyPayload() });
    refresh();
  });
  blurOnClick(step15Btn, () => {
    harness.api.pause();
    harness.api.stepTicks(15, undefined, { useLiveInput: true, stickyInput: getStickyPayload() });
    refresh();
  });
  timeRow.append(rw15Btn, rw5Btn, rw1Btn, pauseBtn, step1Btn, step5Btn, step15Btn);
  panel.appendChild(timeRow);

  // 10-second rewind scrub bar + tick-based trim markers + bookmarks
  let trimInTick: number | null = null;
  let trimOutTick: number | null = null;
  let trimSegmentId: number | null = null;
  let lastBookmarksKey = "";
  const scrubRow = document.createElement("div");
  Object.assign(scrubRow.style, {
    display: "flex",
    alignItems: "center",
    gap: "6px",
    marginTop: "5px",
  });
  const scrubRange = document.createElement("input");
  scrubRange.type = "range";
  scrubRange.min = "0";
  scrubRange.max = "0";
  scrubRange.value = "0";
  scrubRange.style.flex = "1";
  const scrubLabel = document.createElement("span");
  scrubLabel.style.fontSize = "10px";
  scrubLabel.style.color = "#8fb3e8";
  scrubLabel.textContent = "t=0";
  scrubRange.addEventListener("input", () => {
    harness.api.scrubToBufferIndex(Number(scrubRange.value));
    refresh();
  });
  scrubRow.append(scrubRange, scrubLabel);
  panel.appendChild(scrubRow);

  const trimRow = document.createElement("div");
  Object.assign(trimRow.style, {
    display: "grid",
    gridTemplateColumns: "repeat(4, 1fr)",
    gap: "3px",
    marginTop: "3px",
  });
  const resumeHereBtn = makeButton("Play Here", "Truncate future buffer and resume live from scrubbed frame");
  const setInBtn = makeButton("In", "Set repro trim start at current frame");
  const setOutBtn = makeButton("Out", "Set repro trim end at current frame");
  const clearTrimBtn = makeButton("Clr Trim", "Clear trim markers");
  for (const b of [resumeHereBtn, setInBtn, setOutBtn, clearTrimBtn]) {
    b.style.fontSize = "9px";
    b.style.padding = "3px 2px";
  }
  blurOnClick(resumeHereBtn, () => {
    harness.api.resumeFromScrub();
    refresh();
  });
  blurOnClick(setInBtn, () => {
    const info = harness.api.getReproBufferInfo();
    if (trimSegmentId !== info.segmentId) {
      trimInTick = null;
      trimOutTick = null;
      trimSegmentId = info.segmentId;
    }
    trimInTick = info.currentTick;
    if (trimOutTick !== null && trimOutTick < trimInTick) trimOutTick = trimInTick;
    statusEl.textContent = `Trim: t=${trimInTick}..${trimOutTick ?? "end"}`;
    refresh();
  });
  blurOnClick(setOutBtn, () => {
    const info = harness.api.getReproBufferInfo();
    if (trimSegmentId !== info.segmentId) {
      trimInTick = null;
      trimOutTick = null;
      trimSegmentId = info.segmentId;
    }
    trimOutTick = info.currentTick;
    if (trimInTick !== null && trimInTick > trimOutTick) trimInTick = trimOutTick;
    statusEl.textContent = `Trim: t=${trimInTick ?? info.minTick}..${trimOutTick}`;
    refresh();
  });
  blurOnClick(clearTrimBtn, () => {
    trimInTick = null;
    trimOutTick = null;
    statusEl.textContent = "Trim cleared";
    refresh();
  });
  trimRow.append(resumeHereBtn, setInBtn, setOutBtn, clearTrimBtn);
  panel.appendChild(trimRow);

  const bmRow = document.createElement("div");
  Object.assign(bmRow.style, {
    display: "grid",
    gridTemplateColumns: "auto 1fr auto",
    gap: "3px",
    marginTop: "3px",
  });
  const addBmBtn = makeButton("+Bm", "Save checkpoint bookmark");
  addBmBtn.style.fontSize = "10px";
  const bmSelect = document.createElement("select");
  Object.assign(bmSelect.style, {
    background: "#0d152a",
    color: "#d9e6ff",
    border: "1px solid #355086",
    borderRadius: "4px",
    fontSize: "10px",
    fontFamily: "monospace",
    padding: "2px 4px",
  });
  const goBmBtn = makeButton("Go", "Jump to selected bookmark");
  goBmBtn.style.fontSize = "10px";
  blurOnClick(addBmBtn, () => {
    const bm = harness.api.saveBookmark();
    refresh();
    bmSelect.value = String(bm.id);
  });
  blurOnClick(goBmBtn, () => {
    const id = Number(bmSelect.value);
    if (Number.isFinite(id) && id > 0) {
      try {
        harness.api.jumpToBookmark(id);
      } catch (err) {
        statusEl.textContent = (err as Error).message;
      }
      refresh();
    }
  });
  bmRow.append(addBmBtn, bmSelect, goBmBtn);
  panel.appendChild(bmRow);

  // Sticky virtual input pills for frame-stepping
  const stickyRow = document.createElement("div");
  Object.assign(stickyRow.style, {
    display: "grid",
    gridTemplateColumns: "repeat(8, 1fr)",
    gap: "2px",
    marginTop: "4px",
  });
  const stickyDefs: Array<[keyof typeof sticky, string]> = [
    ["left", "L"],
    ["right", "R"],
    ["up", "U"],
    ["down", "D"],
    ["jumpHeld", "J"],
    ["auxHeld", "A"],
    ["reelInHeld", "Rl"],
  ];
  const stickyBtns: Array<{ key: keyof typeof sticky; btn: HTMLButtonElement }> = [];
  for (const [key, label] of stickyDefs) {
    const b = makeButton(label, `Sticky ${key} for frame-step`);
    b.style.padding = "2px 0";
    b.style.fontSize = "9px";
    blurOnClick(b, () => {
      sticky[key] = !sticky[key];
      refresh();
    });
    stickyBtns.push({ key, btn: b });
    stickyRow.appendChild(b);
  }
  const clrStickyBtn = makeButton("×", "Clear sticky inputs");
  clrStickyBtn.style.padding = "2px 0";
  clrStickyBtn.style.fontSize = "9px";
  blurOnClick(clrStickyBtn, () => {
    for (const k of Object.keys(sticky) as Array<keyof typeof sticky>) sticky[k] = false;
    refresh();
  });
  stickyRow.appendChild(clrStickyBtn);
  panel.appendChild(stickyRow);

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
    const info = harness.api.getReproBufferInfo();
    if (trimSegmentId !== null && trimSegmentId !== info.segmentId) {
      trimInTick = null;
      trimOutTick = null;
      trimSegmentId = info.segmentId;
    }
    const repro = harness.api.exportReproScenario(
      trimInTick !== null || trimOutTick !== null
        ? { startTick: trimInTick ?? undefined, endTick: trimOutTick ?? undefined }
        : undefined
    );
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
  let recorderSessionSeq = 0;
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
      const sessionId = ++recorderSessionSeq;
      let sessionFailed = false;
      const sessionChunks: Blob[] = [];
      const sessionStream = stream;
      const ext = chosenMime?.includes("mp4") ? "mp4" : "webm";
      const blobType = chosenMime?.split(";")[0] ?? "video/webm";

      rec.ondataavailable = (ev) => {
        if (!sessionFailed && sessionId === recorderSessionSeq && ev.data.size > 0) {
          sessionChunks.push(ev.data);
        }
      };
      rec.onerror = () => {
        sessionFailed = true;
        sessionStream.getTracks().forEach((t) => t.stop());
        sessionChunks.length = 0;
        if (sessionId === recorderSessionSeq) {
          mediaRecorder = null;
          recorderBusy = false;
          recWebmBtn.textContent = "Rec WebM";
          recWebmBtn.style.borderColor = "#355086";
          statusEl.textContent = "Recording error.";
        }
      };
      rec.onstop = () => {
        try {
          if (!sessionFailed && sessionId === recorderSessionSeq && sessionChunks.length > 0) {
            const blob = new Blob(sessionChunks, { type: blobType });
            const stamp = new Date().toISOString().replace(/[:.]/g, "-");
            const name = `roly_clip_${stamp}.${ext}`;
            downloadBlob(blob, name);
            statusEl.textContent = `Saved ${name}`;
          } else if (!sessionFailed && sessionId === recorderSessionSeq) {
            statusEl.textContent = "Recording empty (nothing saved).";
          }
        } finally {
          sessionChunks.length = 0;
          sessionStream.getTracks().forEach((t) => t.stop());
          if (sessionId === recorderSessionSeq) {
            mediaRecorder = null;
            recorderBusy = false;
            recWebmBtn.textContent = "Rec WebM";
            recWebmBtn.style.borderColor = "#355086";
          }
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

  // Alt+Click canvas teleport in capture phase so InputManager never receives Aux fire/release
  let altWarpPointerId: number | null = null;
  window.addEventListener(
    "pointerdown",
    (e) => {
      if (!visible || !e.altKey || e.button !== 0 || e.target !== canvas) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      e.stopPropagation();
      altWarpPointerId = e.pointerId;
      const worldPt = harness.api.screenToWorld(e.clientX, e.clientY);
      harness.api.warp(worldPt.x, worldPt.y, {
        snapToGround: !e.shiftKey,
        resetVelocity: !e.shiftKey,
      });
      statusEl.textContent = `Warped (${worldPt.x}, ${worldPt.y})`;
      refresh();
    },
    { capture: true }
  );
  window.addEventListener(
    "pointerup",
    (e) => {
      if (altWarpPointerId === null || e.pointerId !== altWarpPointerId) return;
      altWarpPointerId = null;
      e.preventDefault();
      e.stopImmediatePropagation();
      e.stopPropagation();
    },
    { capture: true }
  );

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

    pauseBtn.textContent = s.paused ? ">" : "||";
    pauseBtn.style.borderColor = s.paused ? "#ffd666" : "#355086";
    takeCtrlBtn.style.display = s.scenarioActive ? "block" : "none";
    speciesBtn.textContent = s.speciesMode;
    rollModeBtn.textContent = s.rollMode;
    speedBtn.textContent = `SPD +${s.speedUpgradeStacks}`;

    const info = harness.api.getReproBufferInfo();
    if (trimSegmentId !== info.segmentId) {
      trimInTick = null;
      trimOutTick = null;
      trimSegmentId = info.segmentId;
    }
    if (trimInTick !== null) {
      if (trimInTick < info.minTick) trimInTick = info.minTick;
      if (trimInTick > info.maxTick) trimInTick = info.maxTick;
    }
    if (trimOutTick !== null) {
      if (trimOutTick < info.minTick) trimOutTick = info.minTick;
      if (trimOutTick > info.maxTick) trimOutTick = info.maxTick;
    }

    const bmKey = info.bookmarks.map((b) => `${b.id}:${b.label}`).join("|");
    if (bmKey !== lastBookmarksKey) {
      lastBookmarksKey = bmKey;
      const prevVal = bmSelect.value;
      bmSelect.innerHTML = "";
      for (const bm of info.bookmarks) {
        const opt = document.createElement("option");
        opt.value = String(bm.id);
        opt.textContent = bm.label;
        bmSelect.appendChild(opt);
      }
      if (info.bookmarks.some((b) => String(b.id) === prevVal)) {
        bmSelect.value = prevVal;
      } else if (info.bookmarks.length > 0) {
        bmSelect.value = String(info.bookmarks[info.bookmarks.length - 1].id);
      }
    }
    goBmBtn.disabled = info.bookmarks.length === 0;
    goBmBtn.style.opacity = info.bookmarks.length === 0 ? "0.45" : "1";

    scrubRange.max = String(Math.max(0, info.count - 1));
    scrubRange.value = String(Math.max(0, info.cursor));
    scrubLabel.textContent = `t=${s.harnessTick}`;

    for (const { key, btn } of stickyBtns) {
      btn.style.borderColor = sticky[key] ? "#6cf2ff" : "#355086";
      btn.style.background = sticky[key] ? "#1f3a6b" : "#1a2540";
    }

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
