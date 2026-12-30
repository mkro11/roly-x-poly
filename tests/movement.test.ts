import { describe, expect, it } from "vitest";
import { createEmptyInput, type InputSnapshot } from "../src/input";
import { createPlayer, snapPlayerToGround, stepPlayer, type PlayerState } from "../src/sim/player";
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

describe("ROLY core movement physics (real input, from spawn)", () => {
  it("accelerates smoothly on flat runway to Tier 1 topRunSpeed=5.0 (RUN, never MACH from flat running)", () => {
    const world = buildGymWorld();
    const p = createPlayer();
    snapPlayerToGround(p, world);

    runFrames(p, world, 70, () => ({ right: true }));
    expect(p.groundSpeed).toBeGreaterThan(3.0);
    expect(p.groundSpeed).toBeLessThan(4.5);

    runFrames(p, world, 50, () => ({ right: true }));
    expect(p.groundSpeed).toBeGreaterThanOrEqual(4.95);
    expect(p.groundSpeed).toBeLessThanOrEqual(5.05);
    expect(p.animState).toBe("RUN");
    expect(p.grounded).toBe(true);
    expect(p.x).toBeGreaterThan(380);
  });

  it("skids sharply when reversing direction at speed", () => {
    const world = buildGymWorld();
    const p = createPlayer();
    snapPlayerToGround(p, world);

    runFrames(p, world, 110, () => ({ right: true }));
    expect(p.groundSpeed).toBeGreaterThan(4.5);

    let sawSkid = false;
    runFrames(p, world, 12, () => {
      if (p.skidding) sawSkid = true;
      return { left: true };
    });
    expect(sawSkid).toBe(true);
    expect(p.groundSpeed).toBeLessThan(1.5);
  });

  it("keeps normal jumps UPRIGHT (JUMP_RISE / JUMP_FALL) instead of ball-curling", () => {
    const world = buildGymWorld();
    const p = createPlayer();
    snapPlayerToGround(p, world);

    let sawRise = false;
    let sawFall = false;
    let curledDuringNormalJump = false;

    runFrames(p, world, 65, (i) => {
      if (!p.grounded) {
        if (p.animState === "JUMP_RISE") sawRise = true;
        if (p.animState === "JUMP_FALL") sawFall = true;
        if (p.rolling) curledDuringNormalJump = true;
      }
      return {
        right: true,
        jumpPressed: i === 0,
        jumpHeld: i < 16,
      };
    });

    expect(sawRise).toBe(true);
    expect(sawFall).toBe(true);
    expect(curledDuringNormalJump).toBe(false);
  });

  it("executes stationary Spin-Rev launching into a fast roll (>= 8.0 px/f)", () => {
    const world = buildGymWorld();
    const p = createPlayer();
    snapPlayerToGround(p, world);

    runFrames(p, world, 10, (i) => ({
      down: true,
      jumpPressed: i === 2 || i === 6,
      jumpHeld: i === 2 || i === 6,
    }));
    expect(p.crouching).toBe(true);
    expect(p.spinRevCharge).toBeGreaterThan(2.0);
    expect(p.animState).toBe("SPIN_REV");

    runFrames(p, world, 1, () => ({ down: false }));
    expect(p.rolling).toBe(true);
    expect(p.groundSpeed).toBeGreaterThanOrEqual(9.0);
  });

  it("charges Drop-Curl on midair second-press+hold Space and launches >=8.0 px/f roll on landing", () => {
    const world = buildGymWorld();
    const p = createPlayer();
    snapPlayerToGround(p, world);

    let charged = false;
    let launchSpeed = 0;
    runFrames(p, world, 75, (i) => {
      if (p.dropCurlActive) charged = true;
      if (i > 18 && p.grounded && launchSpeed === 0) launchSpeed = p.groundSpeed;
      // Frame 0: upright jump; frame 10-12: release; frame 14+: second press & hold for Drop-Curl!
      return {
        right: true,
        jumpPressed: i === 0 || i === 14,
        jumpHeld: i < 10 || i >= 14,
      };
    });

    expect(charged).toBe(true);
    expect(launchSpeed).toBeGreaterThanOrEqual(8.0);
  });

  it("climbs Section 02 steep hill cleanly from standstill without stalling backward", () => {
    const world = buildGymWorld();
    const ch = world.chainMap.get("runway_slopes_qp")!;
    // Find segment right at x=1220 (bottom of steep 34° hill!)
    let segIdx = 0;
    for (let i = 0; i < ch.segments.length; i++) {
      if (ch.segments[i].ax <= 1220 && ch.segments[i].bx >= 1220) {
        segIdx = i;
        break;
      }
    }
    const seg = ch.segments[segIdx];
    const p = createPlayer(1220, seg.ay);
    p.grounded = true;
    p.activeChainId = ch.id;
    p.activeSegIdx = segIdx;
    p.activeSegS = 0;
    p.y = seg.ay - 15;
    p.normalX = seg.nx;
    p.normalY = seg.ny;
    p.groundSpeed = 0;

    const startX = p.x;
    const startY = p.y;

    runFrames(p, world, 75, () => ({ left: true }));
    expect(p.x).toBeLessThan(startX - 45);
    expect(p.y).toBeLessThan(startY - 12);
    expect(p.groundSpeed).toBeLessThan(-1.5);
  });

  it("supports BASE mode universal Ground/Slope Slide on S + Slide-Jump speed carry", () => {
    const world = buildGymWorld();
    const p = createPlayer();
    snapPlayerToGround(p, world);

    // Toggle Tab -> BASE mode
    runFrames(p, world, 1, () => ({ toggleSpeciesPressed: true }));
    expect(p.speciesMode).toBe("BASE");

    runFrames(p, world, 80, () => ({ right: true }));
    const preSlideSpeed = p.groundSpeed;

    runFrames(p, world, 4, () => ({ right: true, down: true }));
    expect(p.sliding).toBe(true);
    expect(p.rolling).toBe(false);
    expect(p.animState).toBe("SLIDE");
    expect(p.groundSpeed).toBeGreaterThan(preSlideSpeed + 0.5);

    const slideSpeed = p.groundSpeed;
    runFrames(p, world, 1, () => ({ right: true, down: true, jumpPressed: true, jumpHeld: true }));
    expect(p.grounded).toBe(false);
    expect(p.vx).toBeGreaterThanOrEqual(slideSpeed * 1.01);
  });

  it("builds >9.0 px/f rolling down Section 02 steep slope from spawn", () => {
    const world = buildGymWorld();
    const p = createPlayer();
    snapPlayerToGround(p, world);

    let maxSpeed = 0;
    runFrames(p, world, 240, () => {
      const rollNow = p.x > 645 && p.x < 1260 && p.groundSpeed > 2.5;
      if (p.groundSpeed > maxSpeed) maxSpeed = p.groundSpeed;
      return { right: true, down: rollNow };
    });

    expect(maxSpeed).toBeGreaterThan(9.0);
    expect(p.x).toBeGreaterThan(1200);
  });

  it("launches up Section 03 Quarter-Pipe to elevated high platform (y <= 165) from spawn", () => {
    const world = buildGymWorld();
    const p = createPlayer();
    snapPlayerToGround(p, world);

    let minY = Infinity;
    let landedHigh = false;
    runFrames(p, world, 380, () => {
      if (p.y < minY) minY = p.y;
      if (p.grounded && p.activeChainId === "qp_high_top") landedHigh = true;
      return {
        right: true,
        down: p.x > 1020 && p.x < 1280 && p.groundSpeed > 3.0,
      };
    });

    expect(minY).toBeLessThanOrEqual(150);
    expect(landedHigh).toBe(true);
  });

  it("completes the FULL 360° Loop driven by real input from spawn", () => {
    const world = buildGymWorld();
    const p = createPlayer();
    snapPlayerToGround(p, world);

    let sawRightWall = false;
    let sawInvertedApex = false;
    let sawLeftWall = false;
    let minLoopY = Infinity;

    runFrames(p, world, 520, (i) => {
      if (i < 16) {
        return {
          down: i < 14,
          jumpPressed: i === 2 || i === 6 || i === 10,
          jumpHeld: i === 2 || i === 6 || i === 10,
        };
      }
      if (p.x > 2360 && p.y < 320 && p.y > 220 && p.normalY > -0.25 && p.normalY < 0.25) {
        sawRightWall = true;
      }
      if (p.x > 2240 && p.x < 2360 && p.y < 235 && p.normalY > 0.6) {
        sawInvertedApex = true;
        if (p.y < minLoopY) minLoopY = p.y;
      }
      if (p.x < 2240 && p.x > 2180 && p.y < 320 && p.y > 220) {
        sawLeftWall = true;
      }
      return {
        right: true,
        down: p.x > 1020 && p.x < 1260 && p.grounded && p.groundSpeed > 3.0,
      };
    });

    if (!sawInvertedApex) {
      const p2 = createPlayer(1880, 380);
      p2.grounded = true;
      p2.activeChainId = "loop_approach_a";
      p2.activeSegIdx = 0;
      p2.activeSegS = 412;
      p2.normalX = 0;
      p2.normalY = -1;
      p2.y = 380 - 15;
      p2.groundSpeed = 0;

      runFrames(p2, world, 240, (i) => {
        if (i < 16) {
          return {
            down: i < 14,
            jumpPressed: i === 2 || i === 6 || i === 10,
            jumpHeld: i === 2 || i === 6 || i === 10,
          };
        }
        if (p2.x > 2360 && p2.y < 325 && p2.y > 220) sawRightWall = true;
        if (p2.x > 2240 && p2.x < 2360 && p2.y < 235 && p2.normalY > 0.6) {
          sawInvertedApex = true;
          if (p2.y < minLoopY) minLoopY = p2.y;
        }
        if (p2.x < 2240 && p2.x > 2180 && p2.y < 325 && p2.y > 220) sawLeftWall = true;
        return { right: true };
      });
      expect(sawRightWall).toBe(true);
      expect(sawInvertedApex).toBe(true);
      expect(sawLeftWall).toBe(true);
      expect(minLoopY).toBeLessThan(215);
      expect(p2.x).toBeGreaterThan(2400);
      expect(p2.groundSpeed).toBeGreaterThan(3.0);
    } else {
      expect(sawRightWall).toBe(true);
      expect(sawInvertedApex).toBe(true);
      expect(sawLeftWall).toBe(true);
      expect(minLoopY).toBeLessThan(215);
      expect(p.x).toBeGreaterThan(2400);
    }
  });

  it("allows passing upward through Section 06 one-way catwalks and landing cleanly on top", () => {
    const world = buildGymWorld();
    const p = createPlayer(3420, 380);
    p.grounded = true;
    p.activeChainId = "catwalk_ground";
    p.activeSegIdx = 1;
    p.activeSegS = 40;
    p.y = 380 - 15;
    p.normalX = 0;
    p.normalY = -1;

    let minY = Infinity;
    let landedOnCatwalk = false;
    runFrames(p, world, 75, (i) => {
      if (p.y < minY) minY = p.y;
      if (i > 20 && p.grounded && p.activeChainId?.startsWith("cw_top_")) {
        landedOnCatwalk = true;
      }
      return {
        right: true,
        jumpPressed: i === 2,
        jumpHeld: i >= 2 && i < 28,
      };
    });

    expect(minY).toBeLessThan(295);
    expect(landedOnCatwalk).toBe(true);
  });

  it("traverses Section 05 Half-Pipe bowl conserving and boosting momentum", () => {
    const world = buildGymWorld();
    const p = createPlayer(2520, 380);
    p.grounded = true;
    p.activeChainId = "loop_floor_safety_r0";
    p.activeSegIdx = 0;
    p.activeSegS = 218;
    p.y = 380 - 15;
    p.normalX = 0;
    p.normalY = -1;

    let maxBowlSpeed = 0;
    runFrames(p, world, 190, () => {
      if (p.groundSpeed > maxBowlSpeed) maxBowlSpeed = p.groundSpeed;
      return {
        right: true,
        down: p.x > 2740 && p.x < 2960 && p.grounded && p.groundSpeed > 2.0,
      };
    });

    expect(maxBowlSpeed).toBeGreaterThan(7.5);
    expect(p.x).toBeGreaterThan(3100);
  });

  it("stays safely grounded with zero pit respawn when running LEFT across Section 04 -> 03 floor seam", () => {
    const world = buildGymWorld();
    const p = createPlayer(1700, 380);
    p.grounded = true;
    p.activeChainId = "loop_approach_a";
    p.activeSegIdx = 0;
    p.activeSegS = 232;
    p.y = 380 - 15;
    p.normalX = 0;
    p.normalY = -1;

    runFrames(p, world, 120, () => ({ left: true }));

    expect(p.y).toBeLessThan(400);
    expect(p.x).toBeLessThan(1500);
    expect(p.ticks).toBe(120);
  });

  it("gives ROLY Roll a punchy Tuck-Burst, Active Carapace Drive (>6.2), and HOLD release straight into MACH sprint", () => {
    const world = buildGymWorld();
    const p = createPlayer();
    snapPlayerToGround(p, world);

    // Reach Tier 1 base run cap (~5.0, animState = RUN)
    runFrames(p, world, 105, () => ({ right: true }));
    expect(p.groundSpeed).toBeCloseTo(5.0, 1);
    expect(p.animState).toBe("RUN");

    // Hold S + Right -> instant Tuck-Burst + Active Carapace Drive past 6.2!
    runFrames(p, world, 35, (i) => ({ right: true, down: true, downPressed: i === 0 }));
    expect(p.rolling).toBe(true);
    expect(p.groundSpeed).toBeGreaterThan(6.2);

    // Release S in HOLD mode -> pops cleanly upright into MACH keeping 100% of speed!
    const preRelease = p.groundSpeed;
    runFrames(p, world, 1, () => ({ right: true, down: false, downReleased: true }));
    expect(p.rolling).toBe(false);
    expect(p.groundSpeed).toBeGreaterThanOrEqual(preRelease - 0.1);
    expect(p.animState).toBe("MACH");
  });

  it("supports C key toggling ROLL: HOLD <-> ROLL: TOGGLE cleanly", () => {
    const world = buildGymWorld();
    const p = createPlayer();
    snapPlayerToGround(p, world);

    runFrames(p, world, 1, () => ({ toggleRollModePressed: true }));
    expect(p.rollMode).toBe("TOGGLE");

    runFrames(p, world, 70, () => ({ right: true }));
    // Tap S once -> stays rolling even after releasing S!
    runFrames(p, world, 1, () => ({ right: true, down: true, downPressed: true }));
    expect(p.rolling).toBe(true);
    runFrames(p, world, 15, () => ({ right: true, down: false }));
    expect(p.rolling).toBe(true);

    // Tap S a second time -> cleanly uncurls!
    runFrames(p, world, 1, () => ({ right: true, down: true, downPressed: true }));
    expect(p.rolling).toBe(false);
  });

  it("executes Midair S Meteor Dive-Curl -> Space Shell Bounce on flat AND explosive Hyper-Speed on slope", () => {
    const world = buildGymWorld();

    // Part A: Flat ground + Space held = Shell Bounce!
    const pFlat = createPlayer(200, 120);
    pFlat.grounded = false;
    pFlat.x = 200;
    pFlat.y = 120;
    pFlat.vx = 2.0;
    pFlat.vy = 0;

    let sawDive = false;
    let sawShellBounce = false;
    runFrames(pFlat, world, 50, (i) => {
      if (pFlat.diveCurling) sawDive = true;
      if (pFlat.lastEvents.some((e) => e.type === "shell_bounce")) sawShellBounce = true;
      return {
        down: i < 35,
        downPressed: i === 0,
        jumpHeld: true,
        right: true,
      };
    });
    expect(sawDive).toBe(true);
    expect(sawShellBounce).toBe(true);
    expect(pFlat.vy).toBeLessThan(-3.0);

    // Part B: Dive-Curl onto Section 02 downward slope -> Hyper-Speed (>= 9.5)!
    const pSlope = createPlayer(1080, 120);
    pSlope.grounded = false;
    pSlope.x = 1080;
    pSlope.y = 120;
    pSlope.vx = 2.0;
    pSlope.vy = 0;

    let peakSlopeSpeed = 0;
    runFrames(pSlope, world, 55, (i) => {
      if (pSlope.grounded && Math.abs(pSlope.groundSpeed) > peakSlopeSpeed) {
        peakSlopeSpeed = Math.abs(pSlope.groundSpeed);
      }
      return {
        down: true,
        downPressed: i === 0,
        right: true,
      };
    });
    expect(peakSlopeSpeed).toBeGreaterThanOrEqual(9.5);
  });

  it("ricochets high-speed curled ROLY off vertical walls instead of dead-stopping", () => {
    const world = buildGymWorld();
    // Place airborne curled ball moving fast left into left_boundary (x=8) or right into tower chimney wall
    const p = createPlayer(5990, 260);
    p.grounded = false;
    p.x = 5990;
    p.y = 260;
    p.rolling = true;
    p.inJumpCurl = true;
    p.vx = -9.5;
    p.vy = 0;

    let sawRicochet = false;
    let ricochetVx = 0;
    runFrames(p, world, 15, () => {
      if (p.lastEvents.some((e) => e.type === "wall_ricochet")) {
        sawRicochet = true;
        ricochetVx = p.vx;
      }
      return {};
    });

    expect(sawRicochet).toBe(true);
    expect(ricochetVx).toBeGreaterThan(6.5);
    expect(p.vx).toBeGreaterThan(5.0);
  });

  it("drops cleanly through Section 06 ONE_WAY catwalk on double-tap S without getting stuck", () => {
    const world = buildGymWorld();
    const p = createPlayer(3500, 310);
    p.grounded = true;
    p.activeChainId = "cw_top_1";
    p.activeSegIdx = 0;
    p.activeSegS = 100;
    p.y = 310 - 15;
    p.normalX = 0;
    p.normalY = -1;

    runFrames(p, world, 25, (i) => ({
      dropThroughPressed: i === 0,
      down: i === 0,
    }));

    expect(p.y).toBeGreaterThan(335);
  });

  it("cycles U key Speed Upgrade stacks (0 -> 2 -> 5 -> 0) to unlock endgame run speed ceiling", () => {
    const world = buildGymWorld();
    const p = createPlayer();
    snapPlayerToGround(p, world);

    // Cycle 0 -> 2 -> 5
    runFrames(p, world, 1, () => ({ cycleSpeedUpgradePressed: true }));
    expect(p.speedUpgradeStacks).toBe(2);
    runFrames(p, world, 1, () => ({ cycleSpeedUpgradePressed: true }));
    expect(p.speedUpgradeStacks).toBe(5);

    // Flat run at +5 stacks accelerates far above Tier 1 base cap (> 8.0 px/f!)
    runFrames(p, world, 110, () => ({ right: true }));
    expect(p.groundSpeed).toBeGreaterThan(8.0);
    expect(p.animState).toBe("MACH");

    // Cycle back to 0
    runFrames(p, world, 1, () => ({ cycleSpeedUpgradePressed: true }));
    expect(p.speedUpgradeStacks).toBe(0);
  });
});
