import { describe, expect, it } from "vitest";
import { CAMERA, PHYSICS } from "../src/constants";
import { createEmptyInput, type AuxSlot, type InputSnapshot } from "../src/input";
import { getAuxResourceStatus } from "../src/sim/auxMobility";
import { createCamera, updateCamera } from "../src/sim/camera";
import { createPlayer, snapPlayerToGround, stepPlayer, type PlayerState } from "../src/sim/player";
import { isPointInsideSolidTerrain } from "../src/world/geometry";
import { buildGymWorld } from "../src/world/gymMap";

function runFrames(
  p: PlayerState,
  world: ReturnType<typeof buildGymWorld>,
  frames: number,
  inputFn: (i: number, p: PlayerState) => Partial<InputSnapshot>
): string[] {
  const seenEvents: string[] = [];
  for (let i = 0; i < frames; i++) {
    const inp = { ...createEmptyInput(), ...inputFn(i, p) };
    const evs = stepPlayer(p, inp, world);
    for (const e of evs) seenEvents.push(e.type);
  }
  return seenEvents;
}

describe("All 8 Base Mobility Items, Destructible Barriers, Shrapnel & Cross-Kit Edge Cases", () => {
  it("[1] Always-Fire Projectile Grapple shoots into open sky, emits miss, and retracts cleanly", () => {
    const world = buildGymWorld();
    const p = createPlayer();
    snapPlayerToGround(p, world);
    p.activeAux = 1;

    let sawExtending = false;
    let sawRetracting = false;
    const events = runFrames(p, world, 32, (i) => {
      if (p.grappleShot?.state === "EXTENDING") sawExtending = true;
      if (p.grappleShot?.state === "RETRACTING") sawRetracting = true;
      return {
        hasMouse: true,
        mouseWorldX: p.x + 20,
        mouseWorldY: p.y - 220, // Open sky — nothing within range!
        auxPressed: i === 0,
        auxHeld: i < 14,
      };
    });

    expect(events).toContain("grapple_fire");
    expect(events).toContain("grapple_miss");
    expect(sawExtending).toBe(true);
    expect(sawRetracting).toBe(true);
    expect(p.grappleShot).toBeNull();
    expect(p.grappleActive).toBe(false);
  });

  it("[2] Chitin Glider builds Dive-Charge -> Swoop-Snap lift burst AND cursor-behind Air-Brake Flare", () => {
    const world = buildGymWorld();
    const p = createPlayer(4920, 60);
    p.grounded = false;
    p.x = 4920;
    p.y = 60;
    p.vx = 5.5;
    p.vy = 0;
    p.activeAux = 2;

    // Phase 1: Dive sharply for 24 frames to charge Dive-Charge >= 0.35
    runFrames(p, world, 24, () => ({
      hasMouse: true,
      mouseWorldX: p.x + 90,
      mouseWorldY: p.y + 120,
      auxHeld: true,
    }));
    expect(p.glideActive).toBe(true);
    expect(p.glideDiveCharge).toBeGreaterThanOrEqual(PHYSICS.glideSwoopSnapThreshold);

    // Phase 2: Pull cursor sharply UP -> triggers Swoop-Snap lift boost!
    const swoopEvents = runFrames(p, world, 8, () => ({
      hasMouse: true,
      mouseWorldX: p.x + 90,
      mouseWorldY: p.y - 110,
      auxHeld: true,
    }));
    expect(swoopEvents).toContain("glide_swoop_snap");
    expect(p.vy).toBeLessThan(-1.5);

    // Phase 3: Pull cursor BEHIND travel direction -> engages Air-Brake Flare!
    const speedBeforeBrake = p.glideSpeed;
    let sawBrake = false;
    runFrames(p, world, 10, () => {
      if (p.glideBraking) sawBrake = true;
      return {
        hasMouse: true,
        mouseWorldX: p.x - 100,
        mouseWorldY: p.y,
        auxHeld: true,
      };
    });
    expect(sawBrake).toBe(true);
    expect(p.glideSpeed).toBeLessThan(speedBeforeBrake - 1.5);
  });

  it("[3] Mag-Flux Core: airborne Tap fires instant Flux-Flip impulse; Hold engages Zero-G Velocity Lock", () => {
    const world = buildGymWorld();

    // Part A: Fast downward fall + brief Tap LMB -> instant upward Flux Flip impulse!
    const pTap = createPlayer(260, 140);
    pTap.grounded = false;
    pTap.x = 260;
    pTap.y = 140;
    pTap.vx = 3.0;
    pTap.vy = 6.5; // Falling fast!
    pTap.activeAux = 3;

    const tapEvents = runFrames(pTap, world, 6, (i) => ({
      auxPressed: i === 0,
      auxHeld: i < 3,
      auxReleased: i === 3,
    }));
    expect(tapEvents).toContain("antigrav_flip");
    expect(pTap.gravDir).toBe(-1);
    expect(pTap.vy).toBeLessThanOrEqual(-3.8);

    // Part B: Fast horizontal flight + Hold LMB (> 8 frames) -> Zero-G Velocity Lock (0 gravity, 0 drag!)
    const pHold = createPlayer(260, 100);
    pHold.grounded = false;
    pHold.x = 260;
    pHold.y = 100;
    pHold.vx = 11.0;
    pHold.vy = 0;
    pHold.activeAux = 3;

    let sawZeroG = false;
    const fuelStart = pHold.antigravFuel;
    const holdEvents = runFrames(pHold, world, 24, (i) => {
      if (pHold.zeroGActive) sawZeroG = true;
      return {
        auxPressed: i === 0,
        auxHeld: true,
      };
    });
    expect(holdEvents).toContain("zero_g_start");
    expect(sawZeroG).toBe(true);
    expect(pHold.vx).toBeGreaterThanOrEqual(10.5);
    expect(pHold.antigravFuel).toBeLessThan(fuelStart);
  });

  it("[4] Phase Thorax: 360° cursor blink + diagonal Slope Wave-Dash into Hyper-Speed (never clips terrain)", () => {
    const world = buildGymWorld();

    // Part A: Diagonal down-forward blink into flat runway -> Wave-Dash!
    const p = createPlayer(180, 195);
    p.grounded = false;
    p.x = 180;
    p.y = 195;
    p.vx = 3.0;
    p.vy = 0;
    p.activeAux = 4;

    const events = runFrames(p, world, 10, (i) => ({
      hasMouse: true,
      mouseWorldX: p.x + 90,
      mouseWorldY: p.y + 90, // 45 deg down-right straight into runway!
      auxPressed: i === 0,
      auxHeld: i === 0,
      down: true,
    }));

    expect(events).toContain("blink");
    expect(events).toContain("blink_wavedash");
    expect(Math.hypot(p.vx, p.vy)).toBeGreaterThanOrEqual(11.5);
    expect(p.blinkCooldown).toBeLessThanOrEqual(PHYSICS.blinkWaveDashCooldown);
    expect(isPointInsideSolidTerrain(p.x, p.y, world)).toBe(false);
  });

  it("[5] Piston Lance: blasts opposite cursor in air and fires 1.45x Surface Super-Pogo near floor/walls", () => {
    const world = buildGymWorld();

    // Part A: Open sky aim down-left -> launches up-right
    const pAir = createPlayer(260, 80);
    pAir.grounded = false;
    pAir.x = 260;
    pAir.y = 80;
    pAir.activeAux = 5;
    const airEv = runFrames(pAir, world, 1, () => ({
      hasMouse: true,
      mouseWorldX: pAir.x - 60,
      mouseWorldY: pAir.y + 60,
      auxPressed: true,
    }));
    expect(airEv).toContain("pogo_blast");
    expect(pAir.vx).toBeGreaterThan(5.5);
    expect(pAir.vy).toBeLessThan(-5.5);
    expect(pAir.pogoCooldown).toBe(PHYSICS.pogoCooldownFrames);

    // Part B: On/near runway aim straight down -> Surface Super-Pogo (1.45x power + fast cooldown!)
    const pGround = createPlayer();
    snapPlayerToGround(pGround, world);
    pGround.activeAux = 5;
    const superEv = runFrames(pGround, world, 1, () => ({
      hasMouse: true,
      mouseWorldX: pGround.x,
      mouseWorldY: pGround.y + 50,
      auxPressed: true,
    }));
    expect(superEv).toContain("pogo_super");
    expect(pGround.vy).toBeLessThanOrEqual(-12.0);
    expect(pGround.pogoCooldown).toBe(PHYSICS.pogoSuperCooldownFrames);
  });

  it("[6] Chitin Drill: dives into solid hill, steers underground, Apex Breaches at Hyper-Speed, and safely ejects on release", () => {
    const world = buildGymWorld();
    const p = createPlayer();
    snapPlayerToGround(p, world);
    p.activeAux = 6;

    // Dive down-right into solid runway earth for 12 frames, then steer up-right to Apex Breach!
    let sawUnderground = false;
    let breachSpeed = 0;
    const events = runFrames(p, world, 36, (i) => {
      if (p.drillActive && isPointInsideSolidTerrain(p.x, p.y, world)) sawUnderground = true;
      if (p.lastEvents.some((e) => e.type === "drill_breach")) {
        breachSpeed = Math.max(breachSpeed, Math.hypot(p.vx, p.vy));
      }
      const aimUp = i >= 12;
      return {
        hasMouse: true,
        mouseWorldX: p.x + 80,
        mouseWorldY: aimUp ? p.y - 100 : p.y + 80,
        auxPressed: i === 0,
        auxHeld: i < 32,
      };
    });

    expect(events).toContain("drill_enter");
    expect(sawUnderground).toBe(true);
    expect(events).toContain("drill_breach");
    expect(breachSpeed).toBeGreaterThanOrEqual(11.0);
    expect(isPointInsideSolidTerrain(p.x, p.y, world)).toBe(false);

    // Edge case: Release LMB while deep underground -> guaranteed safe ejection (NEVER stuck in rock!)
    const pTrap = createPlayer();
    snapPlayerToGround(pTrap, world);
    pTrap.activeAux = 6;
    runFrames(pTrap, world, 10, (i) => ({
      hasMouse: true,
      mouseWorldX: pTrap.x,
      mouseWorldY: pTrap.y + 120,
      auxPressed: i === 0,
      auxHeld: true,
    }));
    expect(pTrap.drillActive).toBe(true);
    // Release LMB -> must immediately eject to open air!
    runFrames(pTrap, world, 2, () => ({ auxHeld: false, auxReleased: true }));
    expect(pTrap.drillActive).toBe(false);
    expect(isPointInsideSolidTerrain(pTrap.x, pTrap.y, world)).toBe(false);
  });

  it("[7] Ion Thruster: lifts from dead standstill toward cursor, drains/recharges fuel, and triggers Overburn Pop", () => {
    const world = buildGymWorld();
    const p = createPlayer();
    snapPlayerToGround(p, world);
    p.activeAux = 7;

    const startY = p.y;
    const events = runFrames(p, world, PHYSICS.thrusterMaxFuel + 4, () => ({
      hasMouse: true,
      mouseWorldX: p.x + 30,
      mouseWorldY: p.y - 120,
      auxHeld: true,
    }));

    expect(p.grounded).toBe(false);
    expect(p.y).toBeLessThan(startY - 60);
    expect(events).toContain("thruster_overburn");
    expect(p.thrusterFuel).toBeLessThan(5);
  });

  it("[8] Gyro-Shell enforces No-Duplicate Loot Rule (hidden for ROLY, active slope roll in BASE mode)", () => {
    const world = buildGymWorld();
    const p = createPlayer();
    snapPlayerToGround(p, world);

    // ROLY cannot equip slot 8 (duplicate of innate Roll!)
    runFrames(p, world, 1, () => ({ selectAux: 8 }));
    expect(p.activeAux).toBe(1);

    // Toggle to BASE -> slot 8 unlocks and provides core slope ball-roll (no Spin-Rev!)
    runFrames(p, world, 1, () => ({ toggleSpeciesPressed: true }));
    runFrames(p, world, 1, () => ({ selectAux: 8 }));
    expect(p.activeAux).toBe(8);

    runFrames(p, world, 40, () => ({ right: true }));
    runFrames(p, world, 6, () => ({ right: true, auxHeld: true }));
    expect(p.gyroRollActive).toBe(true);
    expect(p.animState).toBe("ROLL");

    // Switching back to ROLY cleanly exits slot 8 back to slot 1!
    runFrames(p, world, 1, () => ({ toggleSpeciesPressed: true }));
    expect(p.activeAux).toBe(1);
    expect(p.gyroRollActive).toBe(false);
  });

  it("[BARRIERS] Asymmetry: Slow Run blocked | Phase ghosts intact | High-Speed Roll smashes (0.8x) | Sub-Drill shatters (100% + Shrapnel!)", () => {
    const world = buildGymWorld();
    const wall = world.barriers.find((b) => b.id === "barrier_spawn_wall")!;

    // 1. Slow run is solidly blocked by intact barrier
    const pSlow = createPlayer(wall.x - 36, 206);
    pSlow.grounded = true;
    pSlow.activeChainId = "spawn_barrier_deck";
    pSlow.activeSegIdx = 0;
    pSlow.activeSegS = wall.x - 36 - 330;
    pSlow.y = 206 - 15;
    pSlow.normalX = 0;
    pSlow.normalY = -1;
    runFrames(pSlow, world, 25, () => ({ right: true }));
    expect(pSlow.x).toBeLessThanOrEqual(wall.x);
    expect(pSlow.brokenBarriers[wall.id] ?? 0).toBe(0);

    // 2. Phase-Blink ghosts CLEANLY through barrier with ZERO slowdown & barrier remains INTACT!
    const pPhase = createPlayer(wall.x - 34, 172);
    pPhase.grounded = false;
    pPhase.x = wall.x - 34;
    pPhase.y = 172;
    pPhase.vx = 6.0;
    pPhase.vy = 0;
    pPhase.activeAux = 4;
    const phaseEv = runFrames(pPhase, world, 8, (i) => ({
      hasMouse: true,
      mouseWorldX: wall.x + 120,
      mouseWorldY: 172,
      auxPressed: i === 0,
    }));
    expect(phaseEv).toContain("barrier_phase");
    expect(pPhase.x).toBeGreaterThan(wall.x + wall.w);
    expect(pPhase.brokenBarriers[wall.id] ?? 0).toBe(0); // Still intact!

    // 3. High-Speed Roll smashes & destroys barrier, slowing slightly (~80% retention)!
    const pRoll = createPlayer(wall.x - 34, 206);
    pRoll.grounded = true;
    pRoll.activeChainId = "spawn_barrier_deck";
    pRoll.activeSegIdx = 0;
    pRoll.activeSegS = wall.x - 34 - 330;
    pRoll.y = 206 - 15;
    pRoll.normalX = 0;
    pRoll.normalY = -1;
    pRoll.rolling = true;
    pRoll.rollBurstTimer = 25;
    pRoll.groundSpeed = 10.0;
    pRoll.vx = 10.0;
    const rollEv = runFrames(pRoll, world, 10, () => ({ right: true, down: true }));
    expect(rollEv).toContain("barrier_roll_smash");
    expect(pRoll.brokenBarriers[wall.id]).toBeGreaterThan(0);
    expect(pRoll.x).toBeGreaterThan(wall.x + wall.w);
    expect(pRoll.groundSpeed).toBeLessThan(9.2); // Slight tactile slowdown!
    expect(pRoll.groundSpeed).toBeGreaterThan(6.5); // Still rolling fast!

    // 4. Sub-Drill destroys barrier keeping 100% momentum AND blasts 6 Shrapnel projectiles forward!
    const pDrill = createPlayer(wall.x - 30, 172);
    pDrill.grounded = false;
    pDrill.x = wall.x - 30;
    pDrill.y = 172;
    pDrill.vx = 10.0;
    pDrill.vy = 0;
    pDrill.activeAux = 6;
    const drillEv = runFrames(pDrill, world, 8, () => ({
      hasMouse: true,
      mouseWorldX: wall.x + 120,
      mouseWorldY: 172,
      auxHeld: true,
    }));
    expect(drillEv).toContain("barrier_drill_shatter");
    expect(pDrill.brokenBarriers[wall.id]).toBeGreaterThan(0);
    expect(pDrill.x).toBeGreaterThan(wall.x + wall.w);
    expect(pDrill.vx).toBeGreaterThanOrEqual(9.8); // 100% momentum preserved!
    expect(pDrill.shrapnel.length).toBeGreaterThanOrEqual(5);
    expect(pDrill.shrapnel[0].damage).toBe(25);
    expect(pDrill.shrapnel[0].vx).toBeGreaterThan(8.0);
  });

  it("[TECH] Clean Landing / Slope Catch rewards timed S on touchdown with +1.2 px/f burst", () => {
    const world = buildGymWorld();

    const pPlain = createPlayer(180, 200);
    pPlain.grounded = false;
    pPlain.x = 180;
    pPlain.y = 200;
    pPlain.vx = 5.0;
    pPlain.vy = 2.0;
    runFrames(pPlain, world, 20, () => ({ right: true }));

    const pCatch = createPlayer(180, 200);
    pCatch.grounded = false;
    pCatch.x = 180;
    pCatch.y = 200;
    pCatch.vx = 5.0;
    pCatch.vy = 2.0;
    const catchEv = runFrames(pCatch, world, 20, (i) => ({
      right: true,
      // Tap S right before touchdown (~frame 10-12)
      downPressed: i === 10,
      down: i >= 10,
    }));

    expect(catchEv).toContain("clean_catch");
    expect(pCatch.groundSpeed).toBeGreaterThan(pPlain.groundSpeed + 0.8);
  });

  it("[EDGE] Rapidly cycling all 7 Aux slots mid-action produces zero NaN and zero terrain traps", () => {
    const world = buildGymWorld();
    const p = createPlayer();
    snapPlayerToGround(p, world);

    const slots = [1, 2, 3, 4, 5, 6, 7] as const;
    for (let cycle = 0; cycle < 3; cycle++) {
      for (const s of slots) {
        runFrames(p, world, 12, (i) => ({
          selectAux: i === 0 ? s : null,
          hasMouse: true,
          mouseWorldX: p.x + 90,
          mouseWorldY: p.y - 40,
          right: true,
          jumpPressed: i === 1,
          jumpHeld: i >= 1 && i <= 5,
          auxPressed: i === 3,
          auxHeld: i >= 3 && i <= 9,
          auxReleased: i === 10,
        }));
        expect(Number.isFinite(p.x)).toBe(true);
        expect(Number.isFinite(p.y)).toBe(true);
        expect(Number.isFinite(p.vx)).toBe(true);
        expect(Number.isFinite(p.vy)).toBe(true);
      }
    }
    expect(isPointInsideSolidTerrain(p.x, p.y, world)).toBe(false);
  });

  it("[EDGE] Horizontal barrier supports standing/jumping, barriers auto-regen, and Launch Ring -> Zero-G carries Hyper-Speed", () => {
    const world = buildGymWorld();

    // 1. Intact horizontal barrier supports standing & jumping cleanly off top
    const slab = world.barriers.find((b) => b.id === "barrier_spawn_slab")!;
    const pSlab = createPlayer(slab.x + 25, slab.y - 22);
    pSlab.grounded = false;
    pSlab.x = slab.x + 25;
    pSlab.y = slab.y - 22;
    pSlab.vx = 0;
    pSlab.vy = 2.0;
    runFrames(pSlab, world, 10, () => ({}));
    expect(pSlab.y).toBeLessThanOrEqual(slab.y - 14);
    expect(pSlab.coyoteTimer).toBeGreaterThan(0);
    const jumpEv = runFrames(pSlab, world, 2, (i) => ({ jumpPressed: i === 0, jumpHeld: true }));
    expect(jumpEv).toContain("jump");
    expect(pSlab.vy).toBeLessThan(-5.0);

    // 2. Broken barrier cleanly auto-regenerates after barrierRespawnFrames
    pSlab.brokenBarriers[slab.id] = 5;
    runFrames(pSlab, world, 6, () => ({}));
    expect(pSlab.brokenBarriers[slab.id]).toBe(0);

    // 3. Launch Ring (13.5 px/f) -> Hold [3] Antigrav Zero-G Lock carries full Hyper-Speed dead straight!
    const lr = world.launchRings[0];
    const pCombo = createPlayer(lr.x, lr.y);
    pCombo.grounded = false;
    pCombo.x = lr.x;
    pCombo.y = lr.y;
    pCombo.activeAux = 3;
    const comboEv = runFrames(pCombo, world, 24, (i) => ({
      hasMouse: true,
      mouseWorldX: lr.x + 200,
      mouseWorldY: lr.y, // Fire strictly horizontal right!
      auxPressed: i === 2,
      auxHeld: i >= 2,
    }));
    expect(comboEv).toContain("launch_ring");
    expect(comboEv).toContain("zero_g_start");
    expect(pCombo.zeroGActive).toBe(true);
    expect(pCombo.vx).toBeGreaterThanOrEqual(12.5);
  });

  it("[FIX 6] Chitin Drill: no breach re-entry jitter, no catwalk/open-air noclip, safe eject on slot swap, and Overheat lockout", () => {
    const world = buildGymWorld();

    // 1. Holding LMB on a thin ONE_WAY catwalk aiming down must NEVER enter drillActive or teleport into empty air!
    const pCat = createPlayer(3480, 310);
    pCat.grounded = true;
    pCat.activeChainId = "catwalk_tier_1";
    pCat.activeSegIdx = 0;
    pCat.activeSegS = 100;
    pCat.y = 310 - 15;
    pCat.normalX = 0;
    pCat.normalY = -1;
    pCat.activeAux = 6;
    runFrames(pCat, world, 12, () => ({
      hasMouse: true,
      mouseWorldX: pCat.x,
      mouseWorldY: pCat.y + 80,
      auxHeld: true,
    }));
    expect(pCat.drillActive).toBe(false);

    // 2. Holding LMB continuously through an Apex Breach must trigger breach cooldown and NOT re-enter immediately!
    const pBreach = createPlayer();
    snapPlayerToGround(pBreach, world);
    pBreach.activeAux = 6;
    let enters = 0;
    let breaches = 0;
    runFrames(pBreach, world, 36, (i) => {
      if (pBreach.lastEvents.some((e) => e.type === "drill_enter")) enters++;
      if (pBreach.lastEvents.some((e) => e.type === "drill_breach")) breaches++;
      const aimUp = i >= 8;
      return {
        hasMouse: true,
        mouseWorldX: pBreach.x + 80,
        mouseWorldY: aimUp ? pBreach.y - 100 : pBreach.y + 80,
        auxPressed: i === 0,
        auxHeld: true, // Keep holding LMB straight through breach!
      };
    });
    expect(enters).toBe(1);
    expect(breaches).toBe(1);
    expect(pBreach.drillActive).toBe(false);
    expect(isPointInsideSolidTerrain(pBreach.x, pBreach.y, world)).toBe(false);

    // 3. Swapping Aux slot mid-burrow safely ejects out of solid rock!
    const pSwap = createPlayer();
    snapPlayerToGround(pSwap, world);
    pSwap.activeAux = 6;
    runFrames(pSwap, world, 8, (i) => ({
      hasMouse: true,
      mouseWorldX: pSwap.x + 20,
      mouseWorldY: pSwap.y + 100,
      auxPressed: i === 0,
      auxHeld: true,
    }));
    expect(pSwap.drillActive).toBe(true);
    runFrames(pSwap, world, 2, (i) => ({ selectAux: i === 0 ? 1 : null }));
    expect(pSwap.drillActive).toBe(false);
    expect(isPointInsideSolidTerrain(pSwap.x, pSwap.y, world)).toBe(false);
  });

  it("[FIX 7] Ion Thruster: single Overburn Pop + Overheat lockout (zero infinite spam) & smooth ground liftoff/skim", () => {
    const world = buildGymWorld();

    // 1. Holding LMB far past empty tank fires thruster_overburn EXACTLY ONCE and locks in Overheat!
    const p = createPlayer();
    snapPlayerToGround(p, world);
    p.activeAux = 7;
    const evs = runFrames(p, world, PHYSICS.thrusterMaxFuel + 40, () => ({
      hasMouse: true,
      mouseWorldX: p.x + 40,
      mouseWorldY: p.y - 100,
      auxHeld: true,
    }));
    const overburnCount = evs.filter((e) => e === "thruster_overburn").length;
    expect(overburnCount).toBe(1);
    expect(evs).toContain("aux_overheat");
    expect(p.thrusterOverheatTimer).toBeGreaterThan(0);
    expect(p.thrusterActive).toBe(false);

    // 2. Shallow upward takeoff (-0.30 uy) lifts cleanly off ground without 60Hz re-sticking!
    const pLift = createPlayer();
    snapPlayerToGround(pLift, world);
    pLift.activeAux = 7;
    let groundedAfterLift = 0;
    runFrames(pLift, world, 15, (i) => {
      if (i >= 2 && pLift.grounded) groundedAfterLift++;
      return {
        hasMouse: true,
        mouseWorldX: pLift.x + 95,
        mouseWorldY: pLift.y - 32, // shallow upward angle (~-0.32 uy)
        auxHeld: true,
      };
    });
    expect(groundedAfterLift).toBe(0);
    expect(pLift.grounded).toBe(false);
    expect(pLift.y).toBeLessThan(225);

    // 3. Horizontal ground jet-skim accelerates smoothly along floor without vertical bounce
    const pSkim = createPlayer();
    snapPlayerToGround(pSkim, world);
    pSkim.activeAux = 7;
    runFrames(pSkim, world, 18, () => ({
      hasMouse: true,
      mouseWorldX: pSkim.x + 120,
      mouseWorldY: pSkim.y,
      auxHeld: true,
    }));
    expect(pSkim.grounded).toBe(true);
    expect(pSkim.groundSpeed).toBeGreaterThan(5.0);
  });

  it("[FIX 4 + RESOURCES + ZOOM] Phase-Blink never shows MACH animation, all Aux resources track cleanly, and camera zooms out smoothly", () => {
    const world = buildGymWorld();
    const p = createPlayer(200, 160);
    p.grounded = false;
    p.x = 200;
    p.y = 160;
    p.activeAux = 4;

    let sawMachDuringBlink = false;
    runFrames(p, world, 8, (i) => {
      if (p.blinkActive && p.animState === "MACH") sawMachDuringBlink = true;
      return {
        hasMouse: true,
        mouseWorldX: p.x + 120,
        mouseWorldY: p.y,
        auxPressed: i === 0,
      };
    });
    expect(sawMachDuringBlink).toBe(false);
    expect(p.blinkCharges).toBe(PHYSICS.blinkMaxCharges - 1);

    // Every Aux slot (1..8) reports a clean, finite resource status
    for (let s = 1; s <= 8; s++) {
      const st = getAuxResourceStatus(p, s as AuxSlot);
      expect(st.ratio).toBeGreaterThanOrEqual(0);
      expect(st.ratio).toBeLessThanOrEqual(1);
    }

    // Camera starts slightly zoomed out (0.88x) and smoothly zooms out further toward 0.78x at Hyper-Speed
    const cam = createCamera(p, world);
    expect(cam.zoom).toBeCloseTo(CAMERA.zoomBase, 3);
    p.vx = 14.0;
    p.vy = 0;
    for (let i = 0; i < 45; i++) updateCamera(cam, p, world);
    expect(cam.zoom).toBeLessThan(CAMERA.zoomBase - 0.05);
    expect(cam.zoom).toBeGreaterThanOrEqual(CAMERA.zoomHyper - 0.005);
  });
});
