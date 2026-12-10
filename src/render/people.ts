import * as THREE from "three";
import { MarchingCubes } from "three/examples/jsm/objects/MarchingCubes.js";
import type { PartName, Ragdoll } from "../physics/ragdoll";

/** Shirt colours handed out to players in turn. */
const SHIRTS = [0xf2b134, 0x3aa0ff, 0xe0604a, 0x5cc46b, 0xb070e0, 0xf08cc0, 0x40c8c8, 0xf0f0f0];
const PANTS = new THREE.Color(0x34405a);
const SKIN = new THREE.Color(0xf0c8a0);
const BOOTS = new THREE.Color(0x4a3426);
const HAT = 0xffcc22;

/*
 * Each person is one smooth blob: every frame, spheres are laid along each ragdoll part and melted
 * together with marching cubes, so the limbs flow into the body instead of being separate pieces.
 */

/** Half the size of the cube the blob is built in (m), centred on the chest. Must fit outstretched arms. */
const BLOB_HALF_SIZE = 1;
const BLOB_RESOLUTION = 36;
/** Field strength below the surface level; higher = tighter blending between nearby spheres. */
const BLOB_SUBTRACT = 30;
const BLOB_ISOLATION = 80;

type Paint = "shirt" | "pants" | "skin";

/** How each part is drawn: colour and how much fatter than its physics shape. */
const LOOK: Record<PartName, { paint: Paint; scale: number }> = {
  pelvis: { paint: "pants", scale: 1.05 },
  chest: { paint: "shirt", scale: 1.05 },
  head: { paint: "skin", scale: 1 },
  upperArmL: { paint: "shirt", scale: 1.2 },
  forearmL: { paint: "skin", scale: 1.15 },
  upperArmR: { paint: "shirt", scale: 1.2 },
  forearmR: { paint: "skin", scale: 1.15 },
  thighL: { paint: "pants", scale: 1.2 },
  shinL: { paint: "pants", scale: 1.15 },
  thighR: { paint: "pants", scale: 1.2 },
  shinR: { paint: "pants", scale: 1.15 },
};

export function shirtColor(playerIndex: number): number {
  return SHIRTS[playerIndex % SHIRTS.length];
}

/** A sphere of the blob, in world space. */
interface Ball {
  position: THREE.Vector3;
  radius: number;
  color: THREE.Color;
  /** Part of a chain of spheres along a limb, which add up and so are drawn weaker. */
  chained: boolean;
}

/** Face and hard hat, kept as separate meshes that follow the head. */
function createHeadGear(radius: number): THREE.Group {
  const group = new THREE.Group();
  const eye = new THREE.SphereGeometry(radius * 0.13, 10, 8);
  const eyeMaterial = new THREE.MeshStandardMaterial({ color: 0x222222 });
  for (const x of [-0.35, 0.35]) {
    const e = new THREE.Mesh(eye, eyeMaterial);
    e.position.set(x * radius, radius * 0.1, -radius * 0.97);
    group.add(e);
  }

  const hatMaterial = new THREE.MeshStandardMaterial({ color: HAT, roughness: 0.5 });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(radius * 1.1, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), hatMaterial);
  dome.position.y = radius * 0.22;
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(radius * 1.28, radius * 1.28, radius * 0.08, 24), hatMaterial);
  brim.position.set(0, radius * 0.24, -radius * 0.12);
  for (const m of [dome, brim]) m.castShadow = true;
  group.add(dome, brim);
  return group;
}

export class BlobPerson {
  readonly root = new THREE.Group();
  private readonly blob: MarchingCubes;
  private readonly headGear: THREE.Group;
  private readonly colors: Record<Paint, THREE.Color>;
  private readonly center = new THREE.Vector3();

  constructor(private readonly ragdoll: Ragdoll, shirt: number) {
    this.colors = { shirt: new THREE.Color(shirt), pants: PANTS, skin: SKIN };
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 });
    this.blob = new MarchingCubes(BLOB_RESOLUTION, material, false, true, 20000);
    this.blob.isolation = BLOB_ISOLATION;
    this.blob.scale.setScalar(BLOB_HALF_SIZE);
    this.blob.castShadow = true;
    this.blob.receiveShadow = true;
    // The geometry is rebuilt every frame, so its bounds are never up to date.
    this.blob.frustumCulled = false;

    const head = ragdoll.part("head").shape;
    this.headGear = createHeadGear(head.radius);
    this.root.add(this.blob, this.headGear);
  }

  private balls(): Ball[] {
    const balls: Ball[] = [];
    const q = new THREE.Quaternion();
    const axis = new THREE.Vector3();
    for (const part of this.ragdoll.parts.values()) {
      const t = part.body.translation();
      const r = part.body.rotation();
      const centre = new THREE.Vector3(t.x, t.y, t.z);
      const { paint, scale } = LOOK[part.name];
      const color = this.colors[paint];
      const radius = part.shape.radius * scale;

      if (part.shape.type === "ball") {
        balls.push({ position: centre, radius, color, chained: false });
        continue;
      }
      // Spheres along the capsule's axis, close enough to read as one smooth limb.
      q.set(r.x, r.y, r.z, r.w);
      axis.set(0, 1, 0).applyQuaternion(q);
      const half = part.shape.halfHeight;
      const steps = Math.max(1, Math.ceil((2 * half) / (radius * 0.8)));
      for (let i = 0; i <= steps; i++) {
        const along = -half + (2 * half * i) / steps;
        balls.push({ position: centre.clone().addScaledVector(axis, along), radius, color, chained: true });
      }

      // Hands and boots get a rounder end.
      if (part.name === "forearmL" || part.name === "forearmR") {
        balls.push({ position: centre.clone().addScaledVector(axis, -half - radius * 0.6), radius: radius * 1.25, color: SKIN, chained: true });
      } else if (part.name === "shinL" || part.name === "shinR") {
        balls.push({ position: centre.clone().addScaledVector(axis, -half - radius * 0.3), radius: radius * 1.3, color: BOOTS, chained: true });
      }
    }
    return balls;
  }

  update(): void {
    const chest = this.ragdoll.part("chest").body.translation();
    this.center.set(chest.x, chest.y, chest.z);
    this.blob.position.copy(this.center);

    this.blob.reset();
    // Grid coordinates run 0..1 across the cube; the surface sits where strength / d² − subtract = isolation.
    const span = 2 * BLOB_HALF_SIZE;
    const balls = this.balls();
    for (const ball of balls) {
      const d = ball.radius / span;
      // Neighbouring spheres along a limb add up, so each one is weaker than a lone sphere.
      const strength = d * d * (BLOB_ISOLATION + BLOB_SUBTRACT) * (ball.chained ? 0.55 : 1);
      const u = (ball.position.x - this.center.x) / span + 0.5;
      const v = (ball.position.y - this.center.y) / span + 0.5;
      const w = (ball.position.z - this.center.z) / span + 0.5;
      this.blob.addBall(u, v, w, strength, BLOB_SUBTRACT, ball.color);
    }
    this.blob.update();

    const head = this.ragdoll.part("head").body;
    const ht = head.translation();
    const hr = head.rotation();
    this.headGear.position.set(ht.x, ht.y, ht.z);
    this.headGear.quaternion.set(hr.x, hr.y, hr.z, hr.w);
  }
}
