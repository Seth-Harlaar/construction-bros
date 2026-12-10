import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { SlotDef, Vec3 } from "./level";
import { eulerDegrees } from "./piece";
import { boxSymmetries, findSnapSlot, nearestFit, snapDistance } from "./snapping";

const deg = THREE.MathUtils.radToDeg;

/** Angle in degrees between a rotation and the nearest orientation of a box this size that fits the slot. */
function offBy(rotation: [number, number, number], size: Vec3): number {
  return deg(nearestFit(eulerDegrees(rotation), new THREE.Quaternion(), size).angle);
}

describe("orientations that fit", () => {
  const plank: Vec3 = [3, 2, 0.15];
  const square: Vec3 = [3, 0.2, 3];
  const cube: Vec3 = [1, 1, 1];

  it("counts how many ways each shape fits", () => {
    expect(boxSymmetries(plank)).toHaveLength(4);
    expect(boxSymmetries(square)).toHaveLength(8);
    expect(boxSymmetries(cube)).toHaveLength(24);
  });

  it("lets any box be flipped upside down or turned end to end", () => {
    for (const shape of [plank, square, cube]) {
      expect(offBy([180, 0, 0], shape)).toBeCloseTo(0, 3);
      expect(offBy([0, 0, 180], shape)).toBeCloseTo(0, 3);
      expect(offBy([0, 180, 0], shape)).toBeCloseTo(0, 3);
    }
  });

  it("lets a square panel face any of four directions, but not a plank", () => {
    expect(offBy([0, 90, 0], square)).toBeCloseTo(0, 3);
    expect(offBy([180, 90, 0], square)).toBeCloseTo(0, 3);
    expect(offBy([0, 90, 0], plank)).toBeCloseTo(90, 3);
  });

  it("lets a cube sit on any face", () => {
    expect(offBy([90, 0, 0], cube)).toBeCloseTo(0, 3);
    expect(offBy([0, 0, 90], cube)).toBeCloseTo(0, 3);
    expect(offBy([90, 90, 0], cube)).toBeCloseTo(0, 3);
  });

  it("measures small tilts from the nearest fit", () => {
    expect(offBy([0, 190, 0], plank)).toBeCloseTo(10, 3);
    expect(offBy([0, 100, 0], square)).toBeCloseTo(10, 3);
  });
});

describe("snapDistance", () => {
  it("scales with the piece's longest side, with a minimum", () => {
    expect(snapDistance([3, 0.2, 3])).toBeCloseTo(1.5);
    expect(snapDistance([0.5, 0.5, 0.5])).toBeCloseTo(0.6);
  });
});

describe("findSnapSlot", () => {
  /** A small plank: snaps within 0.6 m. */
  const near: Vec3 = [1.2, 0.2, 0.6];
  const slots: SlotDef[] = [
    { id: "floor", kind: "floor", position: [0, 0.1, 0] },
    { id: "wall", kind: "wall", position: [0, 1.2, 1.4], restsOn: ["floor"] },
  ];
  const upright = new THREE.Quaternion();

  it("snaps a piece that is close and lined up", () => {
    const target = findSnapSlot("floor", near, new THREE.Vector3(0.2, 0.3, -0.1), upright, slots, () => false);
    expect(target?.slot.id).toBe("floor");
  });

  it("ignores slots of other kinds", () => {
    expect(findSnapSlot("roof", near, new THREE.Vector3(0, 0.1, 0), upright, slots, () => false)).toBeNull();
  });

  it("ignores pieces that are too far or too twisted", () => {
    expect(findSnapSlot("floor", near, new THREE.Vector3(1, 0.1, 0), upright, slots, () => false)).toBeNull();
    expect(findSnapSlot("floor", near, new THREE.Vector3(0, 0.1, 0), eulerDegrees([0, 50, 0]), slots, () => false)).toBeNull();
  });

  it("waits until everything the slot rests on is placed", () => {
    const atWall = new THREE.Vector3(0, 1.2, 1.4);
    expect(findSnapSlot("wall", near, atWall, upright, slots, () => false)).toBeNull();
    expect(findSnapSlot("wall", near, atWall, upright, slots, (id) => id === "floor")?.slot.id).toBe("wall");
  });

  it("snaps upside down, keeping the way round it arrived", () => {
    const flipped = eulerDegrees([180, 5, 0]);
    const target = findSnapSlot("floor", near, new THREE.Vector3(0, 0.1, 0), flipped, slots, () => false);
    expect(target?.slot.id).toBe("floor");
    expect(deg(target!.rotation.angleTo(eulerDegrees([180, 0, 0])))).toBeCloseTo(0, 3);
  });

  it("skips slots that are already filled", () => {
    expect(findSnapSlot("floor", near, new THREE.Vector3(0, 0.1, 0), upright, slots, (id) => id === "floor")).toBeNull();
  });
});
