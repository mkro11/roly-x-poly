import { PHYSICS } from "../constants";
import {
  buildChain,
  type BoostPad,
  type DestructibleBarrier,
  type GrappleAnchor,
  type GuideRing,
  type GymWorld,
  type KineticSpring,
  type LaunchRing,
  type LoopSensor,
  type SolidBlock,
  type SurfaceChain,
  type Vec2,
  type ZoneSign,
} from "./geometry";

function sampleArc(cx: number, cy: number, r: number, startDeg: number, endDeg: number, steps: number): Vec2[] {
  const pts: Vec2[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const rad = ((startDeg + (endDeg - startDeg) * t) * Math.PI) / 180;
    pts.push({ x: cx + Math.cos(rad) * r, y: cy + Math.sin(rad) * r });
  }
  return pts;
}

function sampleCosine(x0: number, y0: number, x1: number, y1: number, steps: number): Vec2[] {
  const pts: Vec2[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = x0 + (x1 - x0) * t;
    const y = y0 + (y1 - y0) * (0.5 - 0.5 * Math.cos(Math.PI * t));
    pts.push({ x, y });
  }
  return pts;
}

function dedupe(pts: Vec2[]): Vec2[] {
  const out: Vec2[] = [];
  for (const p of pts) {
    const prev = out[out.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) > 0.25) {
      out.push(p);
    }
  }
  return out;
}

/**
 * Handcrafted 9-Piece Movement Test Map ("Chunk Piece Gym").
 * Every piece connects smoothly left-to-right with zero dead-end traps:
 *  01 RUNWAY       (x: 0..640, y: 260)
 *  02 SLOPES       (x: 640..1360)
 *  03 QUARTER-PIPE (x: 1360..1920)
 *  04 360 LOOP     (x: 1920..2640, center (2300, 284), r=96)
 *  05 HALF-PIPE    (x: 2640..3240)
 *  06 CATWALKS     (x: 3240..3960, 3 tiers + Antigrav undersides)
 *  07 GRAPPLE LANE (x: 3960..4680, 3 spaced anchor rings)
 *  08 GLIDE TOWER  (x: 4680..5680, launch tower y=80 -> 750px valley)
 *  09 WALL SHAFT   (x: 5680..6240, curved vertical shaft + ceiling arch)
 */
export function buildGymWorld(): GymWorld {
  const chains: SurfaceChain[] = [];
  const loopSensors: LoopSensor[] = [];
  const grappleAnchors: GrappleAnchor[] = [];
  const guideRings: GuideRing[] = [];
  const springs: KineticSpring[] = [];
  const launchRings: LaunchRing[] = [];
  const boostPads: BoostPad[] = [];
  const barriers: DestructibleBarrier[] = [];
  const zoneSigns: ZoneSign[] = [];
  const visualBlocks: SolidBlock[] = [];
  const catwalkVisuals: { x: number; y: number; w: number; h: number }[] = [];

  const FLOOR_BASE_Y = 520;

  // --- 01 RUNWAY + 02 SLOPES + 03 QUARTER-PIPE APPROACH (continuous seamless spline!) ---
  // Flat spawn runway (0..640 @ y=260), gentle 18° downhill roller (640..840 -> y=325),
  // smooth hill up (840..1040 -> y=260), steep ~35° downhill blast (1040..1240 -> y=380),
  // flat runoff (1240..1460 @ y=380), smooth 90° Quarter-Pipe curving straight up!
  const section12Pts: Vec2[] = dedupe([
    { x: 0, y: 260 },
    { x: 640, y: 260 },
    ...sampleCosine(640, 260, 840, 325, 16), // gentle ~18° downhill
    ...sampleCosine(840, 325, 1020, 260, 14), // roller crest back up
    ...sampleCosine(1020, 260, 1230, 380, 18), // steep ~34° downhill
    { x: 1470, y: 380 }, // approach runoff to quarter-pipe
    // Quarter-pipe arc: center (1470, 240), r=140, angle 90° (bottom) -> 6° (crisp vertical launch lip!)
    ...sampleArc(1470, 240, 140, 90, 6, 22),
  ]);
  chains.push(
    buildChain("runway_slopes_qp", section12Pts, "SOLID", "ANY", "DEFAULT", {
      fillBottomY: FLOOR_BASE_Y,
    })
  );

  // Left boundary wall at x=16
  chains.push(
    buildChain(
      "left_boundary",
      [
        { x: 16, y: -100 },
        { x: 16, y: 260 },
      ],
      "WALL",
      "ANY",
      "SHAFT"
    )
  );

  // --- 03 QUARTER-PIPE HIGH PLATFORM & LOWER SAFETY RUNWAY ---
  // High platform (x: 1625..1920 @ y=162) with thin underside for Antigrav skating
  chains.push(
    buildChain(
      "qp_high_top",
      [
        { x: 1625, y: 162 },
        { x: 1920, y: 162 },
      ],
      "ONE_WAY",
      "ANY",
      "ACCENT"
    )
  );
  chains.push(
    buildChain(
      "qp_high_bottom",
      [
        { x: 1920, y: 176 },
        { x: 1625, y: 176 },
      ],
      "CEILING",
      "ANY",
      "CATWALK"
    )
  );
  catwalkVisuals.push({ x: 1625, y: 162, w: 295, h: 14 });

  // Lower safety deck continuing under high platform into Section 04 360° Loop approach
  const loopCX = 2300;
  const loopR = 96;
  const loopCY = 380 - loopR; // 284 (bottom of loop exactly touches y=380!)

  // Seamless approach + LOOP_A (layer 0): runs flat from 1468..2300, climbs CCW right arc -> apex -> slightly past
  const loopApproachAndA: Vec2[] = dedupe([
    { x: 1468, y: 380 },
    { x: 1920, y: 380 },
    { x: 2040, y: 380 },
    { x: loopCX, y: 380 },
    // CCW around loop in screen Y-down: +90 (bottom) -> 0 (right) -> -90 (top) -> -125 (past apex on left)
    ...sampleArc(loopCX, loopCY, loopR, 90, -125, 42),
  ]);
  chains.push(
    buildChain("loop_approach_a", loopApproachAndA, "LOOP_A", 0, "LOOP", {
      fillBottomY: FLOOR_BASE_Y,
    })
  );

  // LOOP_B + Seamless Exit (layer 1): starts slightly before apex (-55°), curves down left wall (-180°),
  // hits bottom (+90° -> 2300, 380), then exits flat to x=2680!
  // NOTE: in screen Y-down, going from -55° through -90° (top) to -270° (+90°, bottom) is CCW!
  const loopBAndExit: Vec2[] = dedupe([
    ...sampleArc(loopCX, loopCY, loopR, -55, -270, 42),
    { x: 2680, y: 380 },
  ]);
  chains.push(
    buildChain("loop_b_exit", loopBAndExit, "LOOP_B", 1, "LOOP", {
      fillBottomY: FLOOR_BASE_Y,
    })
  );

  // Flat floor for layer 0 past loop entrance right (so jumping over the loop never drops through floor)
  // AND flat floor for layer 1 left of loop (so walking back works cleanly!)
  chains.push(
    buildChain(
      "loop_floor_safety_l0",
      [
        { x: 1468, y: 380 },
        { x: loopCX - 2, y: 380 },
      ],
      "SOLID",
      1,
      "DEFAULT",
      { fillBottomY: FLOOR_BASE_Y }
    )
  );
  chains.push(
    buildChain(
      "loop_floor_safety_r0",
      [
        { x: loopCX + 2, y: 380 },
        { x: 2680, y: 380 },
      ],
      "SOLID",
      0,
      "DEFAULT",
      { fillBottomY: FLOOR_BASE_Y }
    )
  );
  // Visual solid base under loop area
  visualBlocks.push({ x: 1468, y: 380, w: 1212, h: FLOOR_BASE_Y - 380, style: "DEFAULT" });

  // Slight speed-assist ramp down from quarter-pipe high platform toward loop (fun bonus line!)
  chains.push(
    buildChain(
      "qp_drop_ramp",
      [
        { x: 1920, y: 162 },
        ...sampleCosine(1920, 162, 2140, 380, 16),
      ],
      "ONE_WAY",
      "ANY",
      "ACCENT"
    )
  );

  // Loop Layer Sensors
  loopSensors.push(
    {
      id: "loop_apex_switch",
      x: loopCX,
      y: loopCY - loopR + 12,
      radius: 42,
      setLayer: 1,
      requireLayer: 0,
    },
    {
      id: "loop_exit_reset_r",
      x: loopCX + loopR + 58,
      y: 356,
      radius: 40,
      setLayer: 0,
      requireLayer: 1,
    },
    {
      id: "loop_exit_reset_l",
      x: loopCX - loopR - 58,
      y: 356,
      radius: 40,
      setLayer: 0,
      requireLayer: 1,
    }
  );

  // --- 05 HALF-PIPE BOWL (x: 2680..3260) ---
  // Smooth continuous raised-cosine bowl with ZERO tangent kinks!
  const hpPts: Vec2[] = dedupe([
    { x: 2680, y: 380 },
    { x: 2740, y: 380 },
    ...sampleCosine(2740, 380, 2940, 456, 18), // silky deep drop into bowl
    { x: 2980, y: 456 },
    ...sampleCosine(2980, 456, 3190, 310, 22), // silky sweep up right wall lip
    { x: 3260, y: 310 },
  ]);
  chains.push(
    buildChain("half_pipe_bowl", hpPts, "SOLID", "ANY", "ACCENT", {
      fillBottomY: FLOOR_BASE_Y,
    })
  );

  // --- 06 STACKED FLOATING ISLANDS & ONE-WAY CATWALKS (x: 3240..3960) ---
  // Continuous main floor below
  chains.push(
    buildChain(
      "catwalk_ground",
      [
        { x: 3260, y: 310 },
        ...sampleCosine(3260, 310, 3380, 380, 10),
        { x: 3980, y: 380 },
      ],
      "SOLID",
      "ANY",
      "DEFAULT",
      { fillBottomY: FLOOR_BASE_Y }
    )
  );

  // 3 Vertical Tiers of One-Way Catwalks (with glowing cyan undersides for [3] Antigrav!)
  const catwalks = [
    // Tier 1 (y=310)
    { x: 3360, y: 306, w: 170, h: 12 },
    { x: 3600, y: 306, w: 190, h: 12 },
    // Tier 2 (y=236)
    { x: 3440, y: 236, w: 220, h: 12 },
    { x: 3710, y: 236, w: 88, h: 12 },
    // Tier 3 (y=166)
    { x: 3320, y: 166, w: 260, h: 12 },
    { x: 3630, y: 166, w: 168, h: 12 },
  ];
  for (let i = 0; i < catwalks.length; i++) {
    const cw = catwalks[i];
    chains.push(
      buildChain(
        `cw_top_${i}`,
        [
          { x: cw.x, y: cw.y },
          { x: cw.x + cw.w, y: cw.y },
        ],
        "ONE_WAY",
        "ANY",
        "CATWALK"
      )
    );
    chains.push(
      buildChain(
        `cw_bot_${i}`,
        [
          { x: cw.x + cw.w, y: cw.y + cw.h },
          { x: cw.x, y: cw.y + cw.h },
        ],
        "CEILING",
        "ANY",
        "CATWALK"
      )
    );
    catwalkVisuals.push(cw);
  }

  // Long overhead ceiling beam spanning Catwalk section for pure Antigrav sprint testing!
  chains.push(
    buildChain(
      "catwalk_sky_ceiling",
      [
        { x: 3920, y: 92 },
        { x: 3300, y: 92 },
      ],
      "CEILING",
      "ANY",
      "CATWALK"
    )
  );
  catwalkVisuals.push({ x: 3300, y: 78, w: 620, h: 14 });

  // Elevated twin vertical Wall-Jump chimney pillars in Section 06 (98px clearance above floor)
  const cwWalls = [
    { id: "cw_chimney_l", x: 3810, y0: 112, y1: 282 },
    { id: "cw_chimney_r", x: 3925, y0: 112, y1: 282 },
  ];
  for (const w of cwWalls) {
    chains.push(
      buildChain(
        w.id,
        [
          { x: w.x, y: w.y0 },
          { x: w.x, y: w.y1 },
        ],
        "WALL",
        "ANY",
        "SHAFT"
      )
    );
    visualBlocks.push({ x: w.x - 6, y: w.y0, w: 12, h: w.y1 - w.y0, style: "SHAFT" });
  }

  // --- 07 GRAPPLE ANCHOR LANE (x: 3980..4680) ---
  // Raised launch lip on left (y=310), low forgiving chasm floor (y=446) with return slope up to Tower base!
  chains.push(
    buildChain(
      "grapple_launch_lip",
      [
        { x: 3940, y: 310 },
        { x: 4040, y: 310 },
      ],
      "ONE_WAY",
      "ANY",
      "ACCENT"
    )
  );
  catwalkVisuals.push({ x: 3940, y: 310, w: 100, h: 14 });
  chains.push(
    buildChain(
      "grapple_launch_bot",
      [
        { x: 4040, y: 324 },
        { x: 3940, y: 324 },
      ],
      "CEILING",
      "ANY",
      "CATWALK"
    )
  );

  // Forgiving low floor underneath chasm
  chains.push(
    buildChain(
      "grapple_safety_floor",
      [
        { x: 3980, y: 380 },
        ...sampleCosine(3980, 380, 4080, 444, 10),
        { x: 4540, y: 444 },
        ...sampleCosine(4540, 444, 4680, 380, 12),
      ],
      "SOLID",
      "ANY",
      "DEFAULT",
      { fillBottomY: FLOOR_BASE_Y }
    )
  );

  // 3 spaced Grapple Anchor rings overhead across the chasm
  grappleAnchors.push(
    { id: "anchor_lane_1", x: 4160, y: 196, radius: 10 },
    { id: "anchor_lane_2", x: 4330, y: 184, radius: 10 },
    { id: "anchor_lane_3", x: 4500, y: 196, radius: 10 }
  );

  // Right landing deck of Grapple Lane (clean 10px gap before tower_step_0 at x=4690)
  chains.push(
    buildChain(
      "grapple_end_plat",
      [
        { x: 4580, y: 300 },
        { x: 4680, y: 300 },
      ],
      "ONE_WAY",
      "ANY",
      "ACCENT"
    )
  );
  catwalkVisuals.push({ x: 4580, y: 300, w: 100, h: 14 });

  // --- 08 GLIDE TOWER & 750PX SCENIC VALLEY (x: 4680..5680) ---
  // Valley floor
  chains.push(
    buildChain(
      "glide_valley_floor",
      [
        { x: 4680, y: 380 },
        { x: 5680, y: 380 },
      ],
      "SOLID",
      "ANY",
      "DEFAULT",
      { fillBottomY: FLOOR_BASE_Y }
    )
  );

  // Stepped ascent tower up to launch lip at y=80 (x: 4740..4860)
  const towerSteps = [
    { x: 4690, y: 310, w: 90, h: 12 },
    { x: 4730, y: 240, w: 90, h: 12 },
    { x: 4710, y: 165, w: 90, h: 12 },
    { x: 4740, y: 80, w: 140, h: 14 }, // Launch lip!
  ];
  for (let i = 0; i < towerSteps.length; i++) {
    const st = towerSteps[i];
    chains.push(
      buildChain(
        `tower_step_${i}`,
        [
          { x: st.x, y: st.y },
          { x: st.x + st.w, y: st.y },
        ],
        "ONE_WAY",
        "ANY",
        i === towerSteps.length - 1 ? "ACCENT" : "CATWALK"
      )
    );
    chains.push(
      buildChain(
        `tower_step_bot_${i}`,
        [
          { x: st.x + st.w, y: st.y + st.h },
          { x: st.x, y: st.y + st.h },
        ],
        "CEILING",
        "ANY",
        "CATWALK"
      )
    );
    catwalkVisuals.push(st);
  }

  // Also a fast Grapple anchor right beside the Glide Tower for instant zip to the top!
  grappleAnchors.push({ id: "anchor_tower_boost", x: 4820, y: 155, radius: 10 });

  // Interactive Slipstream Hoops across Section 08 750px valley (flying through boosts speed +2.2 px/f!)
  guideRings.push(
    { id: "hoop_1", x: 4990, y: 150, radius: 18, boost: PHYSICS.glideHoopBoost },
    { id: "hoop_2", x: 5130, y: 225, radius: 18, boost: PHYSICS.glideHoopBoost },
    { id: "hoop_3", x: 5280, y: 185, radius: 18, boost: PHYSICS.glideHoopBoost },
    { id: "hoop_4", x: 5440, y: 135, radius: 18, boost: PHYSICS.glideHoopBoost },
    { id: "hoop_5", x: 5580, y: 180, radius: 18, boost: PHYSICS.glideHoopBoost }
  );

  // Far landing balcony above Valley entrance to Wall Shaft
  chains.push(
    buildChain(
      "glide_landing_plat",
      [
        { x: 5500, y: 240 },
        { x: 5680, y: 240 },
      ],
      "ONE_WAY",
      "ANY",
      "ACCENT"
    )
  );
  catwalkVisuals.push({ x: 5500, y: 240, w: 180, h: 14 });

  // --- 09 CURVED VERTICAL WALL-SHAFT BAY (x: 5680..6240) ---
  const shaftFloorAndRight: Vec2[] = dedupe([
    { x: 5680, y: 380 },
    { x: 5980, y: 380 },
    ...sampleArc(5980, 260, 120, 90, 0, 18),
    { x: 6100, y: 120 },
    ...sampleArc(5980, 120, 120, 0, -90, 16),
    { x: 5760, y: 0 },
  ]);
  chains.push(
    buildChain("wall_shaft_right", shaftFloorAndRight, "SOLID", "ANY", "SHAFT", {
      fillBottomY: FLOOR_BASE_Y,
    })
  );

  visualBlocks.push({ x: 6100, y: -40, w: 180, h: FLOOR_BASE_Y + 40, style: "SHAFT" });
  visualBlocks.push({ x: 5760, y: -40, w: 420, h: 40, style: "SHAFT" });

  chains.push(
    buildChain(
      "wall_shaft_left",
      [
        { x: 5720, y: 30 },
        { x: 5720, y: 165 },
      ],
      "WALL",
      "ANY",
      "SHAFT"
    )
  );
  visualBlocks.push({ x: 5704, y: 30, w: 16, h: 135, style: "SHAFT" });

  chains.push(
    buildChain(
      "wall_shaft_inner",
      [
        { x: 5970, y: 92 },
        { x: 5970, y: 288 },
      ],
      "WALL",
      "ANY",
      "SHAFT"
    )
  );
  visualBlocks.push({ x: 5964, y: 92, w: 12, h: 196, style: "SHAFT" });

  const shaftCats = [
    { x: 5780, y: 268, w: 150, h: 12 },
    { x: 5830, y: 168, w: 120, h: 12 },
  ];
  for (let i = 0; i < shaftCats.length; i++) {
    const sc = shaftCats[i];
    chains.push(
      buildChain(
        `shaft_cw_top_${i}`,
        [
          { x: sc.x, y: sc.y },
          { x: sc.x + sc.w, y: sc.y },
        ],
        "ONE_WAY",
        "ANY",
        "CATWALK"
      )
    );
    chains.push(
      buildChain(
        `shaft_cw_bot_${i}`,
        [
          { x: sc.x + sc.w, y: sc.y + sc.h },
          { x: sc.x, y: sc.y + sc.h },
        ],
        "CEILING",
        "ANY",
        "CATWALK"
      )
    );
    catwalkVisuals.push(sc);
  }

  grappleAnchors.push(
    { id: "anchor_shaft_low", x: 5920, y: 230, radius: 10 },
    { id: "anchor_shaft_high", x: 5890, y: 100, radius: 10 }
  );

  // --- INTERACTIVE KINETIC SPRINGS (vertical + 45° diagonal) ---
  springs.push(
    { id: "spring_qp_up", x: 1660, y: 374, dirX: 0, dirY: -1, power: PHYSICS.springPowerVertical, radius: 14 },
    { id: "spring_hp_diag", x: 3220, y: 304, dirX: 0.707, dirY: -0.707, power: PHYSICS.springPowerDiag, radius: 14 },
    { id: "spring_tower_up", x: 4705, y: 374, dirX: 0, dirY: -1, power: 13.0, radius: 14 },
    { id: "spring_shaft_up", x: 5880, y: 374, dirX: 0, dirY: -1, power: PHYSICS.springPowerVertical, radius: 14 }
  );

  // --- MOUSE-AIMED DIRECTIONAL LAUNCH RINGS (fire straight toward cursor at Hyper-Speed!) ---
  launchRings.push(
    { id: "ring_slopes_crest", x: 1020, y: 192, radius: 16, defaultDirX: 0.94, defaultDirY: -0.34, speed: PHYSICS.launchRingSpeed },
    { id: "ring_loop_exit", x: 2585, y: 318, radius: 16, defaultDirX: 0.94, defaultDirY: -0.34, speed: PHYSICS.launchRingSpeed },
    { id: "ring_catwalk_sky", x: 3650, y: 126, radius: 16, defaultDirX: 0.96, defaultDirY: -0.28, speed: PHYSICS.launchRingSpeed },
    { id: "ring_chasm_mid", x: 4330, y: 272, radius: 16, defaultDirX: 0.92, defaultDirY: -0.39, speed: PHYSICS.launchRingSpeed }
  );

  // --- FLOOR & CEILING SPEED BOOST PADS (chevron kickers into Tier 3 Hyper-Speed!) ---
  boostPads.push(
    { id: "pad_loop_entry", x: 2040, y: 380, width: 34, dirX: 1, minSpeed: PHYSICS.boostPadSpeed },
    { id: "pad_catwalk_ceiling", x: 3440, y: 92, width: 34, dirX: 1, minSpeed: PHYSICS.boostPadSpeed, onCeiling: true },
    { id: "pad_shaft_entry", x: 5760, y: 380, width: 34, dirX: 1, minSpeed: PHYSICS.boostPadSpeed }
  );

  // --- SPAWN BARRIER TEST DECK (elevated one-way catwalk right above Section 01 runway for instant Phase/Roll/Drill testing!) ---
  chains.push(
    buildChain(
      "spawn_barrier_deck",
      [
        { x: 330, y: 206 },
        { x: 510, y: 206 },
      ],
      "ONE_WAY",
      "ANY",
      "CATWALK"
    )
  );
  chains.push(
    buildChain(
      "spawn_barrier_deck_bot",
      [
        { x: 510, y: 218 },
        { x: 330, y: 218 },
      ],
      "CEILING",
      "ANY",
      "CATWALK"
    )
  );
  catwalkVisuals.push({ x: 330, y: 206, w: 180, h: 12 });

  // --- DESTRUCTIBLE ENVIRONMENTAL BARRIERS (Solid to slow movement; Phase ghosts cleanly; Roll smashes w/ slight tax; Sub-Drill obliterates at 100% speed + Shrapnel!) ---
  barriers.push(
    // 1. Right above spawn runway on test deck (vertical crystal wall — instant test from spawn!)
    { id: "barrier_spawn_wall", x: 454, y: 138, w: 16, h: 68, orientation: "VERTICAL", kind: "CRYSTAL" },
    // 2. Horizontal breakable chitin hatch extending test deck (test Dive-Curl / Sub-Drill / Phase-Blink vertically!)
    { id: "barrier_spawn_slab", x: 510, y: 206, w: 60, h: 14, orientation: "HORIZONTAL", kind: "CHITIN" },
    // 3. Section 02/03 high shortcut bulkhead (vertical crystal wall)
    { id: "barrier_slope_gate", x: 1356, y: 212, w: 16, h: 76, orientation: "VERTICAL", kind: "CRYSTAL" },
    // 4. Section 04 -> 05 loop exit vault bulkhead (smash right through with 360° Loop exit speed!)
    { id: "barrier_loop_exit", x: 2510, y: 296, w: 16, h: 84, orientation: "VERTICAL", kind: "CHITIN" },
    // 5. Section 06 catwalk divider bulkhead (Phase / Wall-Jump / Drill shrapnel)
    { id: "barrier_catwalk_gate", x: 3560, y: 236, w: 16, h: 70, orientation: "VERTICAL", kind: "CRYSTAL" },
    // 6. Section 08 Glide Valley tall crystal pillar (aerial Phase-Blink / Dive-Roll / Drill test)
    { id: "barrier_valley_pillar", x: 5210, y: 108, w: 18, h: 124, orientation: "VERTICAL", kind: "CRYSTAL" },
    // 7. Section 09 Wall-Shaft horizontal chitin plug
    { id: "barrier_shaft_plug", x: 5780, y: 168, w: 50, h: 14, orientation: "HORIZONTAL", kind: "CHITIN" }
  );

  zoneSigns.push(
    { x: 96, y: 184, label: "01 RUNWAY" },
    { x: 360, y: 118, label: "BARRIER DECK" },
    { x: 760, y: 210, label: "02 SLOPES" },
    { x: 1470, y: 118, label: "03 QUARTER-PIPE" },
    { x: 2260, y: 128, label: "04 360 LOOP" },
    { x: 2900, y: 232, label: "05 HALF-PIPE" },
    { x: 3560, y: 56, label: "06 CATWALKS" },
    { x: 4260, y: 128, label: "07 GRAPPLE LANE" },
    { x: 4780, y: 40, label: "08 GLIDE TOWER" },
    { x: 5860, y: -24, label: "09 WALL SHAFT" }
  );

  const chainMap = new Map<string, SurfaceChain>();
  for (const ch of chains) {
    chainMap.set(ch.id, ch);
  }

  return {
    chains,
    chainMap,
    loopSensors,
    grappleAnchors,
    guideRings,
    springs,
    launchRings,
    boostPads,
    barriers,
    zoneSigns,
    visualBlocks,
    catwalkVisuals,
    bounds: { minX: 0, maxX: 6260, minY: -90, maxY: 510 },
  };
}
