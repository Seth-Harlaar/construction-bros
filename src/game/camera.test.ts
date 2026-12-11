import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { cameraPose, lookDirection } from "./camera";

describe("cameraPose", () => {
  it("never goes below the player's feet when looking up", () => {
    const feet = new THREE.Vector3(2, 1, -3);
    for (const pitch of [0, 0.6, 1.2]) {
      expect(cameraPose(feet, 0.4, pitch).position.y).toBeGreaterThanOrEqual(feet.y + 0.3 - 1e-6);
    }
  });

  it("keeps the crosshair direction when pulled in", () => {
    const pose = cameraPose(new THREE.Vector3(), 0.4, 1.2);
    expect(pose.direction.distanceTo(lookDirection(0.4, 1.2))).toBeCloseTo(0, 6);
  });
});
