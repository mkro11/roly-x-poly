import { Application, Assets, Spritesheet, TextureStyle } from "pixi.js";
import { SynthSfx } from "./audio/sfx";
import { FIXED_DT, NATIVE_H, NATIVE_W } from "./constants";
import { attachQaHarness } from "./dev/qaHarness";
import { createQaOverlay, type QaOverlayController } from "./dev/qaOverlay";
import { InputManager } from "./input";
import { HudRenderer } from "./render/hud";
import { MapRenderer } from "./render/mapRenderer";
import { PlayerRenderer } from "./render/playerRenderer";
import { createCamera, type CameraState } from "./sim/camera";
import { createPlayer, snapPlayerToGround, type PlayerState } from "./sim/player";
import { buildGymWorld } from "./world/gymMap";

async function boot(): Promise<void> {
  TextureStyle.defaultOptions.scaleMode = "nearest";

  const root = document.getElementById("game-root");
  if (!root) throw new Error("#game-root missing");

  const app = new Application();
  await app.init({
    width: NATIVE_W,
    height: NATIVE_H,
    backgroundColor: 0x0b1021,
    antialias: false,
    roundPixels: true,
    resolution: 1,
    autoDensity: false,
    preference: "webgl",
  });

  app.canvas.style.cursor = "none";
  app.canvas.tabIndex = 0;
  root.appendChild(app.canvas);

  const resizeCanvas = () => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const scale = Math.max(1, Math.min(vw / NATIVE_W, vh / NATIVE_H));
    app.canvas.style.width = `${Math.floor(NATIVE_W * scale)}px`;
    app.canvas.style.height = `${Math.floor(NATIVE_H * scale)}px`;
  };
  resizeCanvas();
  window.addEventListener("resize", resizeCanvas);

  const sheet = await Assets.load<Spritesheet>("/assets/roly_sheet.json");

  const world = buildGymWorld();
  const player: PlayerState = createPlayer();
  snapPlayerToGround(player, world);
  const camera: CameraState = createCamera(player, world);

  const mapRenderer = new MapRenderer(world);
  const playerRenderer = new PlayerRenderer(sheet);
  const hud = new HudRenderer();
  const sfx = new SynthSfx();
  const input = new InputManager();
  input.attach(window, app.canvas);

  const unlockOnce = () => {
    sfx.unlock();
    window.removeEventListener("keydown", unlockOnce);
    window.removeEventListener("pointerdown", unlockOnce);
  };
  window.addEventListener("keydown", unlockOnce);
  window.addEventListener("pointerdown", unlockOnce);

  mapRenderer.worldContainer.addChild(playerRenderer.container);
  app.stage.addChild(mapRenderer.bgContainer);
  app.stage.addChild(mapRenderer.worldContainer);
  app.stage.addChild(hud.container);

  const qaModeParam = new URLSearchParams(window.location.search).get("qa") === "1";
  let qaOverlay: QaOverlayController | null = null;

  const harness = attachQaHarness({
    app,
    sheet,
    world,
    player,
    camera,
    mapRenderer,
    playerRenderer,
    hud,
    sfx,
    input,
    onToggleQaOverlay: () => qaOverlay?.toggle(),
  });
  qaOverlay = createQaOverlay(app.canvas, harness);
  if (qaModeParam) {
    qaOverlay.show();
  }

  const isDev = Boolean((import.meta as ImportMeta & { env?: { DEV?: boolean } }).env?.DEV);

  window.addEventListener("keydown", (e) => {
    if (e.repeat) return;
    if (e.code === "F4") {
      e.preventDefault();
      qaOverlay?.toggle();
    } else if (e.code === "F8" && (isDev || qaOverlay?.isVisible() || qaModeParam)) {
      e.preventDefault();
      void qaOverlay?.triggerSaveRepro();
    }
  });

  let accumulator = 0;
  let lastTime = performance.now();

  const frameLoop = (now: number) => {
    const rawDt = Math.min(0.05, (now - lastTime) / 1000);
    const frameStart = performance.now();
    lastTime = now;

    // Keep OS cursor visible while paused so the human never loses their pointer
    app.canvas.style.cursor = harness.isPaused() ? "default" : "none";

    const simStart = performance.now();
    if (!harness.isPaused()) {
      accumulator += rawDt * harness.getTimeScale();
      while (accumulator >= FIXED_DT) {
        if (harness.isPaused()) {
          accumulator = 0;
          break;
        }
        const snap = input.consumeTick(camera.x, camera.y, camera.zoom);
        harness.stepSingleTick(snap);
        accumulator -= FIXED_DT;
      }
    } else {
      accumulator = 0;
    }
    const simMs = performance.now() - simStart;

    const renderStart = performance.now();
    const lastSnap = harness.getLastInput();
    const elapsedSec = harness.getElapsedSec();
    mapRenderer.update(camera, player, elapsedSec, lastSnap);
    playerRenderer.update(player, elapsedSec, lastSnap);
    hud.update(player, lastSnap);
    const renderMs = performance.now() - renderStart;

    harness.recordLiveFrame(performance.now() - frameStart, simMs, renderMs);
    qaOverlay?.update();

    requestAnimationFrame(frameLoop);
  };

  requestAnimationFrame(frameLoop);
}

boot().catch((err) => {
  console.error("ROLY X POLY boot failed:", err);
});
