import * as THREE from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";
import type { PartName, Ragdoll } from "../physics/ragdoll";

/*
 * A rigged character model posed by the ragdoll every frame: each mapped bone copies the rotation of its
 * ragdoll part, so the model flops, bends and climbs exactly like the physics body. The model's own
 * animation clips aren't used for movement (they'd fight the physics).
 */

/** Every model in public/models/characters (a test checks this matches the folder). */
export const CHARACTER_MODELS = [
  "BaseCharacter",
  "BlueSoldier_Female",
  "BlueSoldier_Male",
  "Casual2_Female",
  "Casual2_Male",
  "Casual3_Female",
  "Casual3_Male",
  "Casual_Bald",
  "Casual_Female",
  "Casual_Male",
  "Chef_Female",
  "Chef_Hat",
  "Chef_Male",
  "Cow",
  "Cowboy_Female",
  "Cowboy_Hair",
  "Cowboy_Male",
  "Doctor_Female_Old",
  "Doctor_Female_Young",
  "Doctor_Male_Old",
  "Doctor_Male_Young",
  "Elf",
  "Goblin_Female",
  "Goblin_Male",
  "Kimono_Female",
  "Kimono_Male",
  "Knight_Golden_Female",
  "Knight_Golden_Male",
  "Knight_Male",
  "Ninja_Female",
  "Ninja_Male",
  "Ninja_Male_Hair",
  "Ninja_Sand",
  "Ninja_Sand_Female",
  "OldClassy_Female",
  "OldClassy_Male",
  "Pirate_Female",
  "Pirate_Male",
  "Pug",
  "Soldier_Female",
  "Soldier_Male",
  "Suit_Female",
  "Suit_Male",
  "VikingHelmet",
  "Viking_Female",
  "Viking_Male",
  "Witch",
  "Wizard",
  "Worker_Female",
  "Worker_Male",
  "Zombie_Female",
  "Zombie_Male",
] as const;

/** A random character for this game. */
export function randomCharacterModel(): string {
  return CHARACTER_MODELS[Math.floor(Math.random() * CHARACTER_MODELS.length)];
}

/** Bone driven by each ragdoll part. Names are as three.js loads them (dots removed). */
const BONE_FOR_PART: Record<PartName, string> = {
  pelvis: "Hips",
  chest: "Torso",
  head: "Head",
  upperArmL: "UpperArmL",
  forearmL: "LowerArmL",
  upperArmR: "UpperArmR",
  forearmR: "LowerArmR",
  thighL: "UpperLegL",
  shinL: "LowerLegL",
  thighR: "UpperLegR",
  shinR: "LowerLegR",
};

/** For limb bones: the joint each one points at, used to line the bone up with its ragdoll part. */
const LIMB_END: Partial<Record<PartName, string>> = {
  upperArmL: "LowerArmL",
  forearmL: "FistL",
  upperArmR: "LowerArmR",
  forearmR: "FistR",
  thighL: "LowerLegL",
  shinL: "FootL",
  thighR: "LowerLegR",
  shinR: "FootR",
};

/** Feet hang off the skeleton root (they were IK targets in Blender), so they're placed at the shin ends. */
const FEET: [shin: string, foot: string][] = [
  ["LowerLegL", "FootL"],
  ["LowerLegR", "FootR"],
];

/** Ragdoll hip joint to sole; the model is scaled so its legs are the same length. */
const RAGDOLL_LEG_LENGTH = 0.5;
/** Ragdoll hip joints sit this far below the pelvis centre. */
const HIP_BELOW_PELVIS = 0.05;
/** Ragdoll limbs hang along -Y of their part at rest. */
const LIMB_AXIS = new THREE.Vector3(0, -1, 0);
/** The models face +Z; players face -Z. */
const FLIP = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);

export async function loadCharacterModel(name: string): Promise<GLTF> {
  return new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/characters/${name}.glb`);
}

interface DrivenBone {
  part: PartName;
  bone: THREE.Object3D;
  /** Bone world rotation relative to its part's world rotation. */
  offset: THREE.Quaternion;
}

interface DrivenFoot {
  shin: THREE.Object3D;
  foot: THREE.Object3D;
  /** Foot position in the shin's local space. */
  local: THREE.Vector3;
  /** Foot world rotation relative to the shin's. */
  offset: THREE.Quaternion;
}

export class RagdollCharacter {
  readonly root: THREE.Object3D;
  private readonly driven: DrivenBone[] = [];
  private readonly feet: DrivenFoot[] = [];
  /** Midpoint of the model's hip joints in root space (before scaling). */
  private readonly hipMid: THREE.Vector3;

  constructor(gltf: GLTF, private readonly ragdoll: Ragdoll) {
    this.root = SkeletonUtils.clone(gltf.scene);
    const bone = (name: string) => {
      const found = this.root.getObjectByName(name);
      if (!found) throw new Error(`Character model has no bone "${name}"`);
      return found;
    };

    // Measure the model as loaded, then scale it so its legs are as long as the ragdoll's. The rest pose
    // has bent legs, so measure along the bones (hip, knee, ankle) plus the ankle's height off the ground.
    this.root.updateMatrixWorld(true);
    const at = (name: string) => bone(name).getWorldPosition(new THREE.Vector3());
    const hipL = at("UpperLegL");
    this.hipMid = hipL.clone().add(at("UpperLegR")).multiplyScalar(0.5);
    const legLength = hipL.distanceTo(at("LowerLegL")) + at("LowerLegL").distanceTo(at("FootL")) + at("FootL").y;
    this.root.scale.setScalar(RAGDOLL_LEG_LENGTH / legLength);

    // Bind with the model facing the ragdoll's rest direction (every ragdoll part's rotation is identity).
    this.root.quaternion.copy(FLIP);
    this.root.updateMatrixWorld(true);

    const worldQuat = (o: THREE.Object3D) => o.getWorldQuaternion(new THREE.Quaternion());
    for (const [part, name] of Object.entries(BONE_FOR_PART) as [PartName, string][]) {
      const b = bone(name);
      const offset = worldQuat(b);
      const endName = LIMB_END[part];
      if (endName) {
        // Turn the bone so it points the way the ragdoll limb hangs.
        const from = b.getWorldPosition(new THREE.Vector3());
        const to = bone(endName).getWorldPosition(new THREE.Vector3());
        const align = new THREE.Quaternion().setFromUnitVectors(to.sub(from).normalize(), LIMB_AXIS);
        offset.premultiply(align);
      }
      this.driven.push({ part, bone: b, offset });
    }
    // Parents before children, so each bone's parent is already posed when it's set.
    this.driven.sort((a, b) => depth(a.bone) - depth(b.bone));

    for (const [shinName, footName] of FEET) {
      const shin = bone(shinName);
      const foot = bone(footName);
      const local = shin.worldToLocal(foot.getWorldPosition(new THREE.Vector3()));
      const offset = worldQuat(shin).invert().multiply(worldQuat(foot));
      this.feet.push({ shin, foot, local, offset });
    }

    this.root.traverse((o) => {
      const mesh = o as THREE.SkinnedMesh;
      if (mesh.isMesh) {
        mesh.castShadow = true;
        // Bones move far from the bind pose, so the precomputed bounds are no use for culling.
        mesh.frustumCulled = false;
      }
    });
  }

  update(): void {
    const quat = (name: PartName) => {
      const r = this.ragdoll.part(name).body.rotation();
      return new THREE.Quaternion(r.x, r.y, r.z, r.w);
    };

    // Root follows the pelvis, placed so the model's hip joints sit on the ragdoll's.
    const pelvisQuat = quat("pelvis");
    const p = this.ragdoll.part("pelvis").body.translation();
    const hips = new THREE.Vector3(0, -HIP_BELOW_PELVIS, 0).applyQuaternion(pelvisQuat).add(new THREE.Vector3(p.x, p.y, p.z));
    this.root.quaternion.copy(pelvisQuat).multiply(FLIP);
    const hipOffset = this.hipMid.clone().multiply(this.root.scale).applyQuaternion(this.root.quaternion);
    this.root.position.copy(hips).sub(hipOffset);
    this.root.updateMatrixWorld(true);

    const parentWorld = new THREE.Quaternion();
    for (const { part, bone, offset } of this.driven) {
      const target = quat(part).multiply(offset);
      bone.parent!.getWorldQuaternion(parentWorld);
      bone.quaternion.copy(parentWorld.invert().multiply(target));
      bone.updateMatrixWorld(true);
    }

    for (const { shin, foot, local, offset } of this.feet) {
      const position = shin.localToWorld(local.clone());
      const rotation = shin.getWorldQuaternion(new THREE.Quaternion()).multiply(offset);
      foot.parent!.updateWorldMatrix(true, false);
      foot.position.copy(foot.parent!.worldToLocal(position));
      foot.quaternion.copy(foot.parent!.getWorldQuaternion(parentWorld).invert().multiply(rotation));
      foot.updateMatrixWorld(true);
    }
  }
}

function depth(o: THREE.Object3D): number {
  let d = 0;
  for (let p = o.parent; p; p = p.parent) d++;
  return d;
}
