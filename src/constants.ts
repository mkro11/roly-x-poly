// Locked first-principles 4-Tier Sonic Mania × Megabonk 60Hz physics & camera constants

export const NATIVE_W = 424;
export const NATIVE_H = 240;

export const FIXED_DT = 1 / 60;

export const PHYSICS = {
  // --- 4-Tier Speed Architecture (px/frame @ 60Hz) ---
  // Tier 1 (Base Run): 0 .. 5.0 (clean WALK -> RUN; never triggers MACH just from holding D!)
  // Tier 2 (Overdrive/Mach): 5.6 .. 9.5 (Roll-pump, downhill, Spin-Rev, Drop-Curl, Slide, Grapple, Glider)
  // Tier 3 (Hyper-Speed / Slipstream): 9.5 .. 16.0 (chained tricks, Launch Rings, Boost Pads, Dive-Slopes)
  // Tier 4 (Upgrade Ceiling): 16.0 .. 24.0 (Move Speed upgrade stacks + endgame momentum chains)
  topRunSpeed: 5.0,
  overdriveThreshold: 5.6,
  machSpeedThreshold: 5.8,
  hyperSpeedThreshold: 9.5,
  maxRollSpeed: 24.0,

  runAccel: 0.052,
  runUphillAssist: 0.095,
  runFriction: 0.046875,
  skidDecel: 0.5,

  // ROLY Armored Ball-Roll (active, punchy, useful everywhere!)
  rollFriction: 0.02,
  rollDecel: 0.125,
  rollEnterMinSpeed: 0.8,
  rollExitMinSpeed: 0.5,
  rollTuckBoost: 1.4,
  rollTuckCooldown: 32,
  rollDriveAccel: 0.032,
  rollDriveCap: 6.6, // Active roll-pumping beats base run speed!
  rollWallRicochetMin: 6.5,

  // ROLY Midair Meteor Dive-Curl & Shell Bounce
  diveCurlGravity: 0.45,
  diveCurlMaxVy: 13.5,
  shellBounceMinVy: 5.0,
  shellBounceVy: 7.4,

  // Universal Ground/Slope Slide (BASE species; ROLY replaces Slide with Roll)
  slideEnterMinSpeed: 1.2,
  slideEnterBoost: 1.6,
  slideFlatMax: 7.4,
  slideFriction: 0.075,
  slideSlopeDown: 0.22,
  slideSlopeUp: 0.11,
  slideExitMinSpeed: 1.1,
  slideCooldownFrames: 16,
  slideJumpBoost: 1.06,

  // Slopes (applied as slopeFactor * tangentY)
  slopeRun: 0.125,
  slopeRollUp: 0.075,
  slopeRollDown: 0.34,

  // Air & Jump
  gravity: 0.21875,
  maxFallSpeed: 18.0,
  jumpForce: 6.5,
  jumpReleaseCap: -4.0,
  airAccel: 0.09375,
  airDragThreshold: 4.0,
  airDragFactor: 0.96875,
  coyoteFrames: 6,
  jumpBufferFrames: 7,
  auxBufferFrames: 6,
  dropThroughFrames: 12,

  // Universal Wall-Slide & Snappy Auto-Kick Wall-Jump
  wallSlideMaxFall: 1.65,
  wallJumpVx: 5.6,
  wallJumpVy: 6.4,
  wallJumpLockFrames: 8,
  wallCoyoteFrames: 6,

  // Spin-Rev (stationary crouch + jump taps, ROLY only)
  spinRevBase: 8.5,
  spinRevStep: 0.55,
  spinRevChargeAdd: 2.0,
  spinRevMax: 8.0,
  spinRevMaxGroundSpeed: 0.5,

  // Drop-Curl (Mania Drop Dash — midair 2nd-press+hold, ROLY only)
  dropCurlMinFrames: 14,
  dropCurlLaunchSpeed: 8.5,

  // Loop / Wall stickiness
  loopFallSpeed: 2.5,
  controlLockFrames: 30,

  // Player collision radii
  standRadius: 15,
  rollRadius: 15,
  widthRadius: 10,

  // Clean Landing / Slope Catch Tech (timing S right on touchdown or matching downslope!)
  cleanCatchWindowFrames: 7,
  cleanCatchBoost: 1.2,

  // Aux 1: Always-Fire Projectile Grapple (2 Tether Charges + Swing Overhead vs. Zip-Pull Ground/Low!)
  grappleRange: 235,
  grappleShotSpeed: 22.0,
  grappleRetractSpeed: 28.0,
  grappleMinLength: 28,
  grappleMaxLength: 220,
  grappleReelSpeed: 2.6,
  grapplePumpAccel: 0.16,
  grappleDamping: 0.999,
  grappleReleaseBoost: 2.1,
  grappleMaxCharges: 2,
  grappleChargeRechargeFrames: 75,
  grappleCooldownFrames: 8,
  grappleMissCooldownFrames: 12,
  grappleZipAngleRad: 0.38, // <= ~22° above horizontal triggers Kinetic Zip-Pull instead of ground-stalling pendulum
  grappleZipAccel: 0.56,
  grappleZipMaxSpeed: 13.0,
  grappleZipReleaseDist: 28,
  grappleZipExitBoost: 1.7,

  // Aux 2: Chitin Glider (Wing Stamina + Mouse-Pitch Dive-Charge -> Swoop-Snap + Air-Brake Flare!)
  glideMinSpeed: 3.2,
  glideMaxSpeed: 12.8,
  glideInitialSpeed: 4.8,
  glidePitchAccel: 0.085,
  glidePitchRate: 0.14,
  glideDivePitchMax: 1.08,
  glideClimbPitchMax: -0.78,
  glideDiveGravityGain: 0.32,
  glideClimbSpeedCost: 0.15,
  glideStallSpeed: 2.3,
  glideBaseDrag: 0.006,
  glideDiveChargeRate: 0.032,
  glideSwoopSnapThreshold: 0.35,
  glideSwoopSnapLift: 2.2,
  glideBrakeDecel: 0.36,
  glideMaxStamina: 180,
  glideStaminaDrain: 0.72,
  glideDiveStaminaGain: 0.42,
  glideSwoopStaminaRefund: 28,
  glideGroundRecharge: 3.0,
  glideAirRecharge: 0.45,
  glideOverheatFrames: 45,

  // Aux 3: Mag-Flux Core / Antigrav (2 Air Flips + Hold Zero-G Velocity Lock w/ Overheat!)
  antigravMaxFlips: 2,
  antigravFlipRechargeFrames: 72,
  antigravCooldownFrames: 12,
  antigravAutoRevertY: -70,
  antigravFlipImpulse: 4.4,
  antigravHoldDelayFrames: 8,
  antigravZeroGMaxFuel: 84,
  antigravZeroGSteer: 0.085,
  antigravZeroGRecharge: 1.8,
  antigravZeroGRechargeDelay: 20,
  antigravOverheatFrames: 55,

  // Aux 4: Phase Thorax (2 Blink Charges, Ghosts Destructible Barriers, Slope Wave-Dash 50% Refund!)
  blinkDistance: 96,
  blinkDurationFrames: 6,
  blinkExitSpeed: 8.4,
  blinkWaveDashSpeed: 12.2,
  blinkMaxCharges: 2,
  blinkChargeRechargeFrames: 54,
  blinkCooldownFrames: 14,
  blinkWaveDashCooldown: 10,

  // Aux 5: Piston Lance / Recoil-Pogo (2 Kinetic Shells; Surface Super-Pogo = 1.45x + 65% Shell Refund!)
  pogoPower: 8.6,
  pogoSuperMult: 1.45,
  pogoSurfaceRadius: 38,
  pogoMaxCharges: 2,
  pogoChargeRechargeFrames: 56,
  pogoCooldownFrames: 16,
  pogoSuperCooldownFrames: 10,

  // Aux 6: Chitin Drill / Sub-Drill (Verified Solid Entry + Breach Lockout + Overheat!)
  drillSpeed: 8.6,
  drillTurnRate: 0.22,
  drillBreachBoost: 11.4,
  drillMaxFuel: 96,
  drillFuelRecharge: 1.5,
  drillRechargeDelayFrames: 18,
  drillBreachCooldownFrames: 20,
  drillOverheatFrames: 68,
  drillEntryReach: 28,

  // Aux 7: Ion Thruster (Dedicated Flight Physics + Clean Liftoff + Single Overburn Pop + Overheat!)
  thrusterAccel: 0.44,
  thrusterGroundAccel: 0.36,
  thrusterMaxSpeed: 10.2,
  thrusterMaxFuel: 80,
  thrusterGroundRecharge: 2.0,
  thrusterAirRecharge: 0.45,
  thrusterRechargeDelayFrames: 20,
  thrusterOverheatFrames: 75,
  thrusterOverburnBoost: 3.2,

  // Aux 8: Gyro-Shell (BASE species only — core slope ball-roll w/ tracked Tuck-Burst CD!)
  gyroRollTuckBoost: 1.0,
  gyroRollMaxFlat: 5.8,
  gyroTuckCooldownFrames: 24,

  // Destructible Environmental Barriers & Shrapnel
  barrierRollBreakSpeed: 6.8,
  barrierRollSpeedRetain: 0.80,
  barrierRespawnFrames: 360,
  shrapnelSpeed: 13.5,
  shrapnelLifeFrames: 34,

  // Interactive Map Toys
  springPowerVertical: 11.2,
  springPowerDiag: 11.8,
  launchRingSpeed: 13.5,
  boostPadSpeed: 11.5,
  glideHoopBoost: 2.2,
} as const;

export const CAMERA = {
  hDeadzone: 16,
  vDeadzone: 32,
  lookaheadBaseMax: 48,
  lookaheadHyperMax: 74, // Wider sightlines at Hyper-Speed!
  lookaheadRate: 1.8,
  lookaheadThreshold: 2.0,
  maxSpeed: 22,
  baseOffsetY: 16,
  zoomBase: 0.88, // Slight baseline zoom-out (~14% more map visible at rest)
  zoomHyper: 0.78, // Smooth extra zoom-out at Tier 3/4 Hyper-Speed!
  zoomLerp: 0.045,
} as const;

export const WORLD = {
  spawnX: 96,
  spawnY: 260,
  minX: 0,
  maxX: 6280,
  minY: -120,
  maxY: 500,
  respawnPitY: 560,
} as const;
