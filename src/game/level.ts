export type Vec3 = [number, number, number];

export type WeightClass = "light" | "medium" | "heavy";

/**
 * Mass in kg for each weight class. Tuned against HAND_STRENGTH (two hands per player) so that
 * light = 1 player, medium = 2, heavy = 3.
 */
export const WEIGHT_MASS: Record<WeightClass, number> = {
  light: 18,
  medium: 110,
  heavy: 190,
};

/** A shape of piece. Pieces of the same kind are interchangeable and fit the same slots. */
export interface PieceKind {
  /** Full box size in metres. */
  size: Vec3;
  weight: WeightClass;
  color: string;
}

export interface PieceDef {
  id: string;
  /** Code stamped on the piece and shown on the drawings, e.g. "W3". */
  label: string;
  kind: string;
  /** Where it starts in the material yard. Rotation is Euler XYZ in degrees. */
  position: Vec3;
  rotation?: Vec3;
}

/** A place in the finished building where a piece of a given kind belongs. */
export interface SlotDef {
  id: string;
  kind: string;
  position: Vec3;
  rotation?: Vec3;
}

/** Fixed scenery: a box that can be walked on, climbed and grabbed. */
export interface TerrainBlock {
  /** Full box size in metres. */
  size: Vec3;
  position: Vec3;
  /** Euler XYZ in degrees, e.g. tilted about X for a ramp. */
  rotation?: Vec3;
  color?: string;
}

export interface LevelData {
  name: string;
  /** One or two lines shown on the level select. */
  description?: string;
  /** Show ghost outlines of empty slots. */
  ghosts: boolean;
  kinds: Record<string, PieceKind>;
  pieces: PieceDef[];
  slots: SlotDef[];
  terrain?: TerrainBlock[];
  /** Middle of the line players start on, side by side along x, facing -z. Default [0, 0, 6]. */
  spawn?: Vec3;
}
