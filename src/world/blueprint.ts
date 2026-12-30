/**
 * Neutral Stage Blueprint schema (pure TypeScript, JSON-serializable).
 *
 * Strictly reflects locked architectural rules in docs/LOCKED_DECISIONS.md.
 * Extensible fields (toys, solutionTags, params, decalSurface, visualLayerRef)
 * remain generic so no unapproved hazards, biomes, enemies, or Level 3
 * structures are baked into the schema.
 */

export type WrapMode = "HORIZONTAL" | "VERTICAL" | "NONE";

export type TerrainKind = "SOLID" | "ONEWAY";

export type SocketKind = "spawn" | "teleporter" | "chest" | "poi";

export interface Vec2 {
  x: number;
  y: number;
}

export interface WorldBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface TerrainChain {
  id: string;
  kind: TerrainKind;
  points: Vec2[];
  closed?: boolean;
  decalSurface?: string;
  visualLayerRef?: string;
}

export interface FixedBarrier {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  kind?: string;
  tags?: string[];
}

export interface StageToy {
  id: string;
  kind: string;
  x: number;
  y: number;
  params?: Record<string, unknown>;
}

export interface PitZone {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  mode: "damage_bounce" | string;
  bounceTarget?: Vec2;
  params?: Record<string, unknown>;
}

export interface SecretZone {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  solutionTags: string[];
  rewardTag?: string;
}

export interface StageSocket {
  id: string;
  kind: SocketKind;
  x: number;
  y: number;
  radius?: number;
  tags?: string[];
}

export interface StageBlueprint {
  schemaVersion: 1;
  id: string;
  label: string;
  wrapMode: WrapMode;
  bounds: WorldBounds;
  viewportRef?: {
    w: number;
    h: number;
  };
  terrain: TerrainChain[];
  barriers: FixedBarrier[];
  toys: StageToy[];
  pitZones: PitZone[];
  secrets: SecretZone[];
  sockets: StageSocket[];
}
