export type Vec3 = [number, number, number];

export type WeightClass = "light" | "medium" | "heavy";

/** Mass in kg for each weight class. Tuned against GRIP_MAX_FORCE so light = 1 carrier, medium = 2, heavy = 3. */
export const WEIGHT_MASS: Record<WeightClass, number> = {
  light: 18,
  medium: 55,
  heavy: 130,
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
  /** Slots that must be filled before this one accepts a piece (walls rest on floors, etc.). */
  restsOn?: string[];
}

export interface LevelData {
  name: string;
  /** Show ghost outlines of empty slots. */
  ghosts: boolean;
  kinds: Record<string, PieceKind>;
  pieces: PieceDef[];
  slots: SlotDef[];
}
