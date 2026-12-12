import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { jointAngles } from "./ragdoll";

const rot = (x: number, y: number, z: number, order: THREE.EulerOrder = "XYZ") =>
  new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, order));

describe("jointAngles", () => {
  it("reads pure pitch, roll and twist", () => {
    const none = new THREE.Quaternion();
    expect(jointAngles(none, rot(0.5, 0, 0)).pitch).toBeCloseTo(0.5, 5);
    expect(jointAngles(none, rot(0, 0, -0.3)).roll).toBeCloseTo(-0.3, 5);
    expect(jointAngles(none, rot(0, 0.4, 0)).twist).toBeCloseTo(0.4, 5);
    expect(jointAngles(none, rot(-1.2, 0, 0)).pitch).toBeCloseTo(-1.2, 5);
  });

  it("is relative to the parent", () => {
    const parent = rot(0, 1.3, 0);
    const child = parent.clone().multiply(rot(0.7, 0, 0));
    const angles = jointAngles(parent, child);
    expect(angles.pitch).toBeCloseTo(0.7, 5);
    expect(angles.twist).toBeCloseTo(0, 5);
  });

  it("separates a twist from a swing", () => {
    // Swing forward, then twist about the limb's own length.
    const angles = jointAngles(new THREE.Quaternion(), rot(0.6, 0, 0).multiply(rot(0, 0.5, 0)));
    expect(angles.pitch).toBeCloseTo(0.6, 5);
    expect(angles.roll).toBeCloseTo(0, 5);
    expect(angles.twist).toBeCloseTo(0.5, 5);
  });
});
