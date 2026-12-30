import { Application, Assets, Spritesheet, TextureStyle } from "pixi.js";
import { SynthSfx } from "./audio/sfx";
import { FIXED_DT, NATIVE_H, NATIVE_W } from "./constants";
import { InputManager, type AuxSlot, type InputSnapshot } from "./input";
import { HudRenderer } from "./render/hud";
import { MapRenderer } from "./render/mapRenderer";
import { PlayerRenderer } from "./render/playerRenderer";
import { getAuxName } from "./sim/auxMobility";
import { createCamera, snapCamera, updateCamera, type CameraState } from "./sim/camera";
import { createPlayer, snapPlayerToGround, stepPlayer, type PlayerState } from "./sim/player";
import { buildGymWorld } from "./world/gymMap";

interface RolyDebugAPI {
  getState: () => {
    x: number;
    y: number;
    vx: number;
    vy: number;
    groundSpeed: number;
    grounded: boolean;
    rolling: boolean;
    gyroRollActive: boolean;
    diveCurling: boolean;
    sliding: boolean;
    wallSliding: boolean;
    crouching: boolean;
    facing: number;
    speciesMode: string;
    rollMode: string;
    speedUpgradeStacks: number;
    animState: string;
    loopLayer: number;
    gravDir: number;
    activeAux: number;
    grappleActive: boolean;
    grappleShotState: string | null;
    grappleMode: string;
    grappleTargetKind: string | null;
    grapplePreviewKind: string | null;
    glideActive: boolean;
    glideDiveCharge: number;
    glideBraking: boolean;
    zeroGActive: boolean;
    blinkActive: boolean;
    drillActive: boolean;
    thrusterActive: boolean;
    shrapnelCount: number;
    brokenBarrierCount: number;
    dropCurlActive: boolean;
    ticks: number;
    camX: number;
    camY: number;
    camZoom: number;
    activeChainId: string | null;
    normalY: number;
  };
  toggleDebugHud: () => void;
}

declare global {
  interface Window {
    __ROLY_DEBUG__?: RolyDebugAPI;
  }
}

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

  window.__ROLY_DEBUG__ = {
    getState: () => ({
      x: Number(player.x.toFixed(2)),
      y: Number(player.y.toFixed(2)),
      vx: Number(player.vx.toFixed(3)),
      vy: Number(player.vy.toFixed(3)),
      groundSpeed: Number(player.groundSpeed.toFixed(3)),
      grounded: player.grounded,
      rolling: player.rolling,
      gyroRollActive: player.gyroRollActive,
      diveCurling: player.diveCurling,
      sliding: player.sliding,
      wallSliding: player.wallSliding,
      crouching: player.crouching,
      facing: player.facing,
      speciesMode: player.speciesMode,
      rollMode: player.rollMode,
      speedUpgradeStacks: player.speedUpgradeStacks,
      animState: player.animState,
      loopLayer: player.loopLayer,
      gravDir: player.gravDir,
      activeAux: player.activeAux,
      grappleActive: player.grappleActive,
      grappleShotState: player.grappleShot?.state ?? null,
      grappleMode: player.grappleMode,
      grappleTargetKind: player.grappleTarget?.kind ?? null,
      grapplePreviewKind: player.grapplePreview?.kind ?? null,
      glideActive: player.glideActive,
      glideDiveCharge: Number(player.glideDiveCharge.toFixed(2)),
      glideBraking: player.glideBraking,
      zeroGActive: player.zeroGActive,
      blinkActive: player.blinkActive,
      drillActive: player.drillActive,
      thrusterActive: player.thrusterActive,
      shrapnelCount: player.shrapnel.length,
      brokenBarrierCount: Object.values(player.brokenBarriers).filter((t) => t > 0).length,
      dropCurlActive: player.dropCurlActive,
      ticks: player.ticks,
      camX: Number(camera.x.toFixed(1)),
      camY: Number(camera.y.toFixed(1)),
      camZoom: Number(camera.zoom.toFixed(3)),
      activeChainId: player.activeChainId,
      normalY: Number(player.normalY.toFixed(3)),
    }),
    toggleDebugHud: () => hud.toggleDebug(),
  };

  let accumulator = 0;
  let elapsedSec = 0;
  let lastTime = performance.now();
  let lastSnap: InputSnapshot | undefined;
  let prevAux: AuxSlot = player.activeAux;

  const frameLoop = (now: number) => {
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;
    accumulator += dt;
    elapsedSec += dt;

    while (accumulator >= FIXED_DT) {
      const snap = input.consumeTick(camera.x, camera.y, camera.zoom);
      lastSnap = snap;
      if (snap.mutePressed) sfx.toggleMute();
      if (snap.debugTogglePressed) hud.toggleDebug();

      const events = stepPlayer(player, snap, world);
      input.setCurrentSlot(player.activeAux, player.speciesMode === "ROLY" ? 7 : 8);
      if (player.activeAux !== prevAux) {
        prevAux = player.activeAux;
        hud.showToast(`[${player.activeAux}] ${getAuxName(player.activeAux)}`);
      }
      if (events.some((e) => e.type === "species_toggle")) {
        hud.showToast(player.speciesMode === "ROLY" ? "ROLY: ROLL (1-7)" : "BASE: SLIDE (1-8)");
      }
      if (events.some((e) => e.type === "roll_mode_toggle")) {
        hud.showToast(`ROLL: ${player.rollMode}`);
      }
      if (events.some((e) => e.type === "speed_upgrade_cycle")) {
        hud.showToast(`SPEED: +${player.speedUpgradeStacks}`);
      }
      playerRenderer.handleEvents(events);
      sfx.playEvents(events);

      if (events.some((e) => e.type === "respawn")) {
        snapCamera(camera, player, world);
      } else {
        updateCamera(camera, player, world);
      }
      accumulator -= FIXED_DT;
    }

    mapRenderer.update(camera, player, elapsedSec, lastSnap);
    playerRenderer.update(player, elapsedSec, lastSnap);
    hud.update(player, lastSnap);

    requestAnimationFrame(frameLoop);
  };

  requestAnimationFrame(frameLoop);
}

boot().catch((err) => {
  console.error("ROLY X POLY boot failed:", err);
});
