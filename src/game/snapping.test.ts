import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { SlotDef } from "./level";
import { eulerDegrees } from "./piece";
import { boxAngleBetween, findSnapSlot, knockedOut, snapDistance } from "./snapping";

const deg = THREE.MathUtils.radToDeg;

describe("boxAngleBetween", () => {
  it("treats half turns about any axis as aligned", () => {
    const identity = new THREE.Quaternion();
    for (const rotation of [
      [180, 0, 0],
      [0, 180, 0],
      [0, 0, 180],
    ] as const) {
      expect(deg(boxAngleBetween(eulerDegrees([...rotation]), identity))).toBeCloseTo(0, 3);
    }
  });

  it("measures a quarter turn as 90 degrees", () => {
    expect(deg(boxAngleBetween(eulerDegrees([0, 90, 0]), new THREE.Quaternion()))).toBeCloseTo(90, 3);
  });

  it("measures small tilts near a flipped orientation", () => {
    expect(deg(boxAngleBetween(eulerDegrees([0, 190, 0]), new THREE.Quaternion()))).toBeCloseTo(10, 3);
  });
});

describe("snapDistance", () => {
  it("scales with the piece's longest side, with a minimum", () => {
    expect(snapDistance([3, 0.2, 3])).toBeCloseTo(1.5);
    expect(snapDistance([0.5, 0.5, 0.5])).toBeCloseTo(0.6);
  });
});

describe("findSnapSlot", () => {
  const near = 0.6;
  const slots: SlotDef[] = [
    { id: "floor", kind: "floor", position: [0, 0.1, 0] },
    { id: "wall", kind: "wall", position: [0, 1.2, 1.4], restsOn: ["floor"] },
  ];
  const upright = new THREE.Quaternion();

  it("snaps a piece that is close and lined up", () => {
    const slot = findSnapSlot("floor", near, new THREE.Vector3(0.2, 0.3, -0.1), upright, slots, () => false);
    expect(slot?.id).toBe("floor");
  });

  it("ignores slots of other kinds", () => {
    expect(findSnapSlot("roof", near, new THREE.Vector3(0, 0.1, 0), upright, slots, () => false)).toBeNull();
  });

  it("ignores pieces that are too far or too twisted", () => {
    expect(findSnapSlot("floor", near, new THREE.Vector3(1, 0.1, 0), upright, slots, () => false)).toBeNull();
    expect(findSnapSlot("floor", near, new THREE.Vector3(0, 0.1, 0), eulerDegrees([0, 45, 0]), slots, () => false)).toBeNull();
  });

  it("waits until everything the slot rests on is placed", () => {
    const atWall = new THREE.Vector3(0, 1.2, 1.4);
    expect(findSnapSlot("wall", near, atWall, upright, slots, () => false)).toBeNull();
    expect(findSnapSlot("wall", near, atWall, upright, slots, (id) => id === "floor")?.id).toBe("wall");
  });

  it("skips slots that are already filled", () => {
    expect(findSnapSlot("floor", near, new THREE.Vector3(0, 0.1, 0), upright, slots, (id) => id === "floor")).toBeNull();
  });
});

describe("knockedOut", () => {
  const slot: SlotDef = { id: "floor", kind: "floor", position: [0, 0.1, 0] };

  it("stays snapped through small nudges", () => {
    expect(knockedOut(new THREE.Vector3(0.1, 0.1, 0), eulerDegrees([0, 10, 0]), slot)).toBe(false);
  });

  it("comes loose when pushed out", () => {
    expect(knockedOut(new THREE.Vector3(0.5, 0.1, 0), new THREE.Quaternion(), slot)).toBe(true);
    expect(knockedOut(new THREE.Vector3(0, 0.1, 0), eulerDegrees([40, 0, 0]), slot)).toBe(true);
  });
});
