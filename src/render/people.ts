import * as THREE from "three";
import type { PartName, PartShape, Ragdoll } from "../physics/ragdoll";

/** Shirt colours handed out to players in turn. */
const SHIRTS = [0xf2b134, 0x3aa0ff, 0xe0604a, 0x5cc46b, 0xb070e0, 0xf08cc0, 0x40c8c8, 0xf0f0f0];
const PANTS = 0x34405a;
const SKIN = 0xf0c8a0;
const HAT = 0xffcc22;

const PART_COLORS: Record<PartName, "shirt" | "pants" | "skin"> = {
  pelvis: "pants",
  chest: "shirt",
  head: "skin",
  upperArmL: "shirt",
  forearmL: "skin",
  upperArmR: "shirt",
  forearmR: "skin",
  thighL: "pants",
  shinL: "pants",
  thighR: "pants",
  shinR: "pants",
};

export function shirtColor(playerIndex: number): number {
  return SHIRTS[playerIndex % SHIRTS.length];
}

function geometryFor(shape: PartShape): THREE.BufferGeometry {
  return shape.type === "ball"
    ? new THREE.SphereGeometry(shape.radius, 20, 14)
    : new THREE.CapsuleGeometry(shape.radius, shape.halfHeight * 2, 6, 14);
}

/** Face and hard hat, attached to the head so it's clear which way a person is facing. */
function decorateHead(head: THREE.Mesh, radius: number): void {
  const eye = new THREE.SphereGeometry(radius * 0.13, 10, 8);
  const eyeMaterial = new THREE.MeshStandardMaterial({ color: 0x222222 });
  for (const x of [-0.35, 0.35]) {
    const e = new THREE.Mesh(eye, eyeMaterial);
    e.position.set(x * radius, radius * 0.1, -radius * 0.93);
    head.add(e);
  }

  const hatMaterial = new THREE.MeshStandardMaterial({ color: HAT, roughness: 0.5 });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(radius * 1.08, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), hatMaterial);
  dome.position.y = radius * 0.2;
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(radius * 1.25, radius * 1.25, radius * 0.08, 24), hatMaterial);
  brim.position.set(0, radius * 0.22, -radius * 0.12);
  for (const m of [dome, brim]) m.castShadow = true;
  head.add(dome, brim);
}

/** One mesh per ragdoll part. The view copies each part's physics transform onto its mesh every frame. */
export function createPersonMeshes(ragdoll: Ragdoll, shirt: number): Map<PartName, THREE.Mesh> {
  const materials = {
    shirt: new THREE.MeshStandardMaterial({ color: shirt, roughness: 0.7 }),
    pants: new THREE.MeshStandardMaterial({ color: PANTS, roughness: 0.8 }),
    skin: new THREE.MeshStandardMaterial({ color: SKIN, roughness: 0.6 }),
  };
  const meshes = new Map<PartName, THREE.Mesh>();
  for (const part of ragdoll.parts.values()) {
    const mesh = new THREE.Mesh(geometryFor(part.shape), materials[PART_COLORS[part.name]]);
    mesh.castShadow = true;
    if (part.name === "head" && part.shape.type === "ball") decorateHead(mesh, part.shape.radius);
    meshes.set(part.name, mesh);
  }
  return meshes;
}
