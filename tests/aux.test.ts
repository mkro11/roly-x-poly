import { describe, expect, it } from "vitest";
import { createEmptyInput, type InputSnapshot } from "../src/input";
import { createPlayer, stepPlayer, type PlayerState } from "../src/sim/player";
import { buildGymWorld } from "../src/world/gymMap";

function runFrames(
  p: PlayerState,
  world: ReturnType<typeof buildGymWorld>,
  frames: number,
  inputFn: (i: number, p: PlayerState) => Partial<InputSnapshot>
): void {
  for (let i = 0; i < frames; i++) {
    const inp = { ...createEmptyInput(), ...inputFn(i, p) };
    stepPlayer(p, inp, world);
  }
}

describe("ROLY Aux Mobility (Mouse Aim), Antigrav Roll/Run & Wall-Jump", () => {
  it("[1] Grapple latches ANY solid surface (catwalk underside) via mouse aim without needing a ring", () => {
    const world = buildGymWorld();
    const ch = world.chainMap.get("catwalk_ground")!;
    const flatIdx = ch.segments.length - 1;
    const p = createPlayer(3480, 380);
    p.grounded = true;
    p.activeChainId = "catwalk_ground";
    p.activeSegIdx = flatIdx;
    p.activeSegS = 3480 - ch.segments[flatIdx].ax;
    p.y = 380 - 15;
    p.normalX = 0;
    p.normalY = -1;
    p.activeAux = 1;

    // Aim mouse straight up-right at Tier 1 catwalk underside (NO anchor ring here!)
    runFrames(p, world, 1, () => ({
      hasMouse: true,
      mouseWorldX: 3500,
      mouseWorldY: 310,
    }));
    expect(p.grapplePreview?.kind).toBe("surface");

    runFrames(p, world, 25, (i) => ({
      hasMouse: true,
      mouseWorldX: 3500,
      mouseWorldY: 310,
      auxPressed: i === 0,
      auxHeld: true,
      reelInHeld: true,
      right: true,
    }));
    expect(p.grappleActive).toBe(true);
    expect(p.grappleTarget?.kind).toBe("surface");
    expect(p.y).toBeLessThan(355);
  });

  it("[1] Grapple also latches floating anchor rings and chains across Section 07 chasm", () => {
    const world = buildGymWorld();
    const p = createPlayer(4010, 310);
    p.grounded = true;
    p.activeChainId = "grapple_launch_lip";
    p.activeSegIdx = 0;
    p.activeSegS = 70;
    p.y = 310 - 15;
    p.normalX = 0;
    p.normalY = -1;
    p.activeAux = 1;

    const anchors = world.grappleAnchors.filter((a) => a.id.startsWith("anchor_lane_"));
    let latches = 0;
    let wasGrappling = false;
    const latchedIds = new Set<string>();

    runFrames(p, world, 220, (i) => {
      if (p.grappleActive && !wasGrappling) {
        latches++;
        if (p.grappleTarget?.anchorId) latchedIds.add(p.grappleTarget.anchorId);
      }
      wasGrappling = p.grappleActive;

      const next = anchors.find((a) => a.x > p.x + 20) ?? anchors[anchors.length - 1];
      const swingForward = p.grappleActive && p.grappleTarget && p.x > p.grappleTarget.x + 24 && p.vy < 1.2;
      const shouldPressAux =
        !p.grappleActive && !p.grappleShot && !p.grounded && p.grapplePreview?.kind === "anchor" && p.grappleCooldown === 0;

      return {
        hasMouse: true,
        mouseWorldX: next.x,
        mouseWorldY: next.y,
        right: true,
        jumpPressed: i === 0,
        jumpHeld: i < 12,
        auxPressed: shouldPressAux,
        auxHeld: (p.grappleActive || Boolean(p.grappleShot) || shouldPressAux) && !swingForward,
        auxReleased: Boolean(swingForward),
      };
    });

    expect(latches).toBeGreaterThanOrEqual(2);
    expect(latchedIds.size).toBeGreaterThanOrEqual(2);
    expect(p.x).toBeGreaterThan(4420);
  });

  it("[2] Glider uses MOUSE PITCH: cursor below dives (>8.0 spd), cursor above swoops (vy < -0.8), flies >550px", () => {
    const world = buildGymWorld();
    const startX = 4830;
    const p = createPlayer(startX, 80);
    p.grounded = true;
    p.activeChainId = "tower_step_3";
    p.activeSegIdx = 0;
    p.activeSegS = 90;
    p.y = 80 - 15;
    p.normalX = 0;
    p.normalY = -1;
    p.activeAux = 2;

    let peakGlideSpeed = 0;
    let sawDiveAnim = false;
    let sawSwoopLift = false;
    let airborneStart = -1;

    runFrames(p, world, 210, (i) => {
      if (p.glideActive) {
        if (p.glideSpeed > peakGlideSpeed) peakGlideSpeed = p.glideSpeed;
        if (p.animState === "GLIDE_DIVE") sawDiveAnim = true;
        if (p.vy < -0.8) sawSwoopLift = true;
      }

      if (!p.grounded && p.x > 4885 && airborneStart === -1) airborneStart = i;
      if (airborneStart === -1) return { right: true };

      const gt = i - airborneStart;
      const diving = (gt % 60) < 30;
      return {
        hasMouse: true,
        mouseWorldX: p.x + 120,
        mouseWorldY: diving ? p.y + 110 : p.y - 110,
        auxHeld: true,
      };
    });

    expect(sawDiveAnim).toBe(true);
    expect(peakGlideSpeed).toBeGreaterThan(8.0);
    expect(sawSwoopLift).toBe(true);
    expect(p.x - startX).toBeGreaterThan(550);
  });

  it("[3] Antigrav runs upside-down with full RUN/WALK animations AND rolls upside-down with S", () => {
    const world = buildGymWorld();
    const p = createPlayer(3450, 380);
    p.grounded = true;
    p.activeChainId = "catwalk_ground";
    p.activeSegIdx = 1;
    p.activeSegS = 70;
    p.y = 380 - 15;
    p.normalX = 0;
    p.normalY = -1;
    p.activeAux = 3;

    let sawUpsideDownWalkOrRun = false;
    let sawUpsideDownRoll = false;
    let attachedInverted = false;
    let flippedBack = false;

    runFrames(p, world, 160, (i) => {
      if (p.grounded && p.gravDir === -1 && p.normalY > 0.7) {
        attachedInverted = true;
        if (p.animState === "WALK" || p.animState === "RUN" || p.animState === "MACH") {
          sawUpsideDownWalkOrRun = true;
        }
        if (p.rolling && p.animState === "ROLL") {
          sawUpsideDownRoll = true;
        }
      }
      if (i > 140 && p.gravDir === 1) flippedBack = true;

      return {
        auxPressed: i === 2 || i === 135,
        right: i >= 22 && i < 120,
        down: i >= 72 && i < 115,
      };
    });

    expect(attachedInverted).toBe(true);
    expect(sawUpsideDownWalkOrRun).toBe(true);
    expect(sawUpsideDownRoll).toBe(true);
    expect(flippedBack).toBe(true);
  });

  it("[WALL] Section 09 chimney supports Wall-Slide descent cap and snappy ping-pong Wall-Jumps", () => {
    const world = buildGymWorld();
    const p = createPlayer(6025, 220);
    p.grounded = false;
    p.vx = -2.2;
    p.vy = 2.0;

    let sawWallSlide = false;
    let wallJumps = 0;
    let minWallY = Infinity;
    let pushDir: -1 | 1 = -1; // steer into left wall first, then bounce to right wall!
    let prevWallJump = false;

    runFrames(p, world, 110, () => {
      if (p.wallSliding) sawWallSlide = true;
      if (p.y < minWallY) minWallY = p.y;
      const shouldWallJump = p.wallSliding && !prevWallJump;
      prevWallJump = p.wallSliding;
      if (shouldWallJump) {
        wallJumps++;
        pushDir = p.wallNormalX === 1 ? 1 : -1;
      }
      return {
        left: pushDir === -1,
        right: pushDir === 1,
        jumpPressed: shouldWallJump,
        jumpHeld: true,
      };
    });

    expect(sawWallSlide).toBe(true);
    expect(wallJumps).toBeGreaterThanOrEqual(2);
    expect(minWallY).toBeLessThan(150);
  });

  it("[1] Ground Grapple triggers Kinetic ZIP-Pull, accelerates forward (>7.5), and auto-releases without backward yank", () => {
    const world = buildGymWorld();
    const p = createPlayer(120, 260);
    p.grounded = true;
    p.activeChainId = "runway_slopes_qp";
    p.activeSegIdx = 0;
    p.activeSegS = 120;
    p.y = 260 - 15;
    p.normalX = 0;
    p.normalY = -1;
    p.activeAux = 1;

    // Aim mouse forward & slightly down onto the flat runway ahead (<= 22 deg elevation -> ZIP!)
    runFrames(p, world, 1, () => ({
      hasMouse: true,
      mouseWorldX: 300,
      mouseWorldY: 262,
    }));
    expect(p.grapplePreview?.kind).toBe("surface");

    let sawZipMode = false;
    let autoReleased = false;
    let peakVx = 0;
    let minVxAfterZip = Infinity;

    runFrames(p, world, 45, (i) => {
      if (p.grappleActive && p.grappleMode === "ZIP") sawZipMode = true;
      if (sawZipMode && !p.grappleActive) autoReleased = true;
      if (p.vx > peakVx) peakVx = p.vx;
      if (sawZipMode && p.vx < minVxAfterZip) minVxAfterZip = p.vx;
      return {
        hasMouse: true,
        mouseWorldX: 300,
        mouseWorldY: 262,
        auxPressed: i === 0,
        auxHeld: true,
        right: true,
      };
    });

    expect(sawZipMode).toBe(true);
    expect(autoReleased).toBe(true);
    expect(peakVx).toBeGreaterThan(7.5);
    // Must NEVER yank backward!
    expect(minVxAfterZip).toBeGreaterThan(0);
    expect(p.x).toBeGreaterThan(300);
  });

  it("[2] Glider preserves full 2D Quarter-Pipe launch speed AND transitions seamlessly into Roll when holding S", () => {
    const world = buildGymWorld();
    const p = createPlayer(1520, 290);
    p.grounded = false;
    p.vx = 1.5;
    p.vy = -8.2; // High vertical launch off Quarter-Pipe!
    p.facing = 1;
    p.activeAux = 2;

    // Engage Glider mid-ascent -> must preserve full 2D launch vector (~8.3 px/f)
    runFrames(p, world, 2, () => ({
      hasMouse: true,
      mouseWorldX: p.x + 120,
      mouseWorldY: p.y - 40,
      auxPressed: true,
      auxHeld: true,
    }));
    expect(p.glideActive).toBe(true);
    expect(p.glideSpeed).toBeGreaterThan(7.2);

    // Now test Glider Dive + holding S landing straight into a fast Roll on flat runway!
    const p2 = createPlayer(220, 175);
    p2.grounded = false;
    p2.vx = 7.5;
    p2.vy = 2.0;
    p2.facing = 1;
    p2.activeAux = 2;
    p2.glideActive = true;
    p2.glideSpeed = 8.4;
    p2.glidePitch = 0.48;

    let landedIntoRoll = false;
    let rollSpeed = 0;
    runFrames(p2, world, 40, () => {
      if (p2.grounded && !landedIntoRoll) {
        landedIntoRoll = p2.rolling;
        rollSpeed = Math.abs(p2.groundSpeed);
      }
      return {
        hasMouse: true,
        mouseWorldX: p2.x + 100,
        mouseWorldY: p2.y + 80,
        auxHeld: !p2.grounded,
        down: true,
        right: true,
      };
    });

    expect(landedIntoRoll).toBe(true);
    expect(rollSpeed).toBeGreaterThan(6.5);
  });

  it("[TOYS] Kinetic Springs, Mouse-Aimed Launch Rings, Floor/Ceiling Boost Pads, and Slipstream Hoops fire cleanly", () => {
    const world = buildGymWorld();

    // 1. Kinetic Spring (vertical launch)
    const sp = world.springs[0];
    const pSpring = createPlayer(sp.x, sp.y);
    pSpring.grounded = false;
    pSpring.x = sp.x;
    pSpring.y = sp.y;
    const spEv = stepPlayer(pSpring, createEmptyInput(), world);
    expect(spEv.some((e) => e.type === "spring")).toBe(true);
    expect(pSpring.vy).toBeLessThanOrEqual(-10.5);

    // 2. Mouse-Aimed Directional Launch Ring fires strictly toward cursor at Hyper-Speed
    const lr = world.launchRings[0];
    const pRing = createPlayer(lr.x, lr.y);
    pRing.grounded = false;
    pRing.x = lr.x;
    pRing.y = lr.y;
    const aimDx = 100;
    const aimDy = -100; // 45 deg up-right
    const lrEv = stepPlayer(
      pRing,
      { ...createEmptyInput(), hasMouse: true, mouseWorldX: lr.x + aimDx, mouseWorldY: lr.y + aimDy },
      world
    );
    expect(lrEv.some((e) => e.type === "launch_ring")).toBe(true);
    const launchSpd = Math.hypot(pRing.vx, pRing.vy);
    expect(launchSpd).toBeGreaterThanOrEqual(13.0);
    // Direction dot product with cursor aim vector must be > 0.98
    const invAim = 1 / Math.hypot(aimDx, aimDy);
    const dot = (pRing.vx / launchSpd) * (aimDx * invAim) + (pRing.vy / launchSpd) * (aimDy * invAim);
    expect(dot).toBeGreaterThan(0.98);

    // 3. Ceiling Speed Boost Pad boosts inverted Antigrav ROLY to Hyper-Speed
    const ceilPad = world.boostPads.find((b) => b.onCeiling)!;
    const pPad = createPlayer(ceilPad.x, ceilPad.y + 15);
    pPad.grounded = true;
    pPad.gravDir = -1;
    pPad.activeChainId = "catwalk_sky_ceiling";
    pPad.activeSegIdx = 0;
    pPad.activeSegS = 3920 - ceilPad.x;
    pPad.x = ceilPad.x;
    pPad.y = ceilPad.y + 15;
    pPad.normalX = 0;
    pPad.normalY = 1;
    pPad.groundSpeed = -2.0; // moving right on right->left ceiling chain
    const padEv = stepPlayer(pPad, { ...createEmptyInput(), right: true }, world);
    expect(padEv.some((e) => e.type === "boost_pad")).toBe(true);
    expect(Math.abs(pPad.groundSpeed)).toBeGreaterThanOrEqual(11.0);

    // 4. Section 08 Slipstream Hoop boosts airborne / gliding speed
    const hoop = world.guideRings[0];
    const pHoop = createPlayer(hoop.x, hoop.y);
    pHoop.grounded = false;
    pHoop.activeAux = 2;
    pHoop.x = hoop.x;
    pHoop.y = hoop.y;
    pHoop.vx = 6.5;
    pHoop.vy = 0;
    pHoop.glideActive = true;
    pHoop.glideSpeed = 6.5;
    const hoopEv = stepPlayer(pHoop, { ...createEmptyInput(), auxHeld: true }, world);
    expect(hoopEv.some((e) => e.type === "hoop_boost")).toBe(true);
    expect(pHoop.glideSpeed).toBeGreaterThanOrEqual(8.2);
  });
});
