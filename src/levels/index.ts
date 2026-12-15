import type { LevelData } from "../game/level";
import busStopJson from "./busStop.json";
import gardenShedJson from "./gardenShed.json";
import sandboxJson from "./sandbox.json";

// JSON imports widen tuples to number[], so cast through unknown. The Sim validates piece kinds on load.
export const sandbox = sandboxJson as unknown as LevelData;
export const gardenShed = gardenShedJson as unknown as LevelData;
export const busStop = busStopJson as unknown as LevelData;

export interface LevelEntry {
  id: string;
  data: LevelData;
  /** Test levels are for trying things out rather than part of the real run of levels. */
  test?: boolean;
}

/** Every level that can be picked in the game setup, in the order they're listed. */
export const LEVELS: LevelEntry[] = [
  { id: "sandbox", data: sandbox, test: true },
  { id: "garden-shed", data: gardenShed },
  { id: "bus-stop", data: busStop },
];
