import type { LevelData } from "../game/level";
import sandboxJson from "./sandbox.json";

// JSON imports widen tuples to number[], so cast through unknown. The Sim validates piece kinds on load.
export const sandbox = sandboxJson as unknown as LevelData;
