import { describe, expect, it } from "vitest";
import { CHARACTER_MODELS, randomCharacterModel } from "./character";

describe("character models", () => {
  it("lists exactly the models in public/models/characters", () => {
    // Not imported, just listed: the keys are the file paths.
    const files = Object.keys(import.meta.glob("/public/models/characters/*.glb"))
      .map((path) => path.split("/").pop()!.replace(/\.glb$/, ""))
      .sort();
    expect([...CHARACTER_MODELS].sort()).toEqual(files);
  });

  it("picks one of them at random", () => {
    const picks = new Set(Array.from({ length: 200 }, randomCharacterModel));
    for (const pick of picks) expect(CHARACTER_MODELS).toContain(pick);
    expect(picks.size).toBeGreaterThan(10);
  });
});
