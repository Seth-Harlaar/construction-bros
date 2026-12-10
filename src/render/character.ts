import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";

const CHARACTER_NAMES = ["Knight", "Barbarian", "Mage", "Ranger", "Rogue", "Rogue_Hooded"] as const;
const ANIMATION_FILES = ["Rig_Medium_MovementBasic", "Rig_Medium_General", "Rig_Medium_Tools"];
/** Scale models so they stand this tall, matching the physics capsule. */
const TARGET_HEIGHT = 1.75;
const FADE_SECONDS = 0.2;

export type AnimationState = "idle" | "walk" | "run" | "air" | "carry" | "carryWalk" | "hammer" | "pry";

/** Which KayKit clip plays for each state. */
const CLIPS: Record<AnimationState, string> = {
  idle: "Idle_A",
  walk: "Walking_A",
  run: "Running_A",
  air: "Jump_Idle",
  carry: "Holding_A",
  carryWalk: "Walking_B",
  hammer: "Hammering",
  pry: "Lockpicking",
};

export interface CharacterAssets {
  models: Map<string, THREE.Object3D>;
  clips: Map<string, THREE.AnimationClip>;
}

export async function loadCharacterAssets(): Promise<CharacterAssets> {
  const loader = new GLTFLoader();
  const base = `${import.meta.env.BASE_URL}models`;
  const [models, animations] = await Promise.all([
    Promise.all(CHARACTER_NAMES.map((name) => loader.loadAsync(`${base}/characters/${name}.glb`))),
    Promise.all(ANIMATION_FILES.map((file) => loader.loadAsync(`${base}/animations/${file}.glb`))),
  ]);

  const clips = new Map<string, THREE.AnimationClip>();
  for (const gltf of animations) for (const clip of gltf.animations) if (!clips.has(clip.name)) clips.set(clip.name, clip);
  return {
    models: new Map(models.map((gltf, i) => [CHARACTER_NAMES[i], gltf.scene])),
    clips,
  };
}

/** Pick a character model for a player id, so each player keeps the same look. */
export function characterFor(playerId: string): string {
  let hash = 0;
  for (const ch of playerId) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
  return CHARACTER_NAMES[Math.abs(hash) % CHARACTER_NAMES.length];
}

/** One animated character in the scene. */
export class Avatar {
  readonly root = new THREE.Group();
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions = new Map<AnimationState, THREE.AnimationAction>();
  private current: AnimationState | null = null;

  constructor(assets: CharacterAssets, modelName: string) {
    const model = SkeletonUtils.clone(assets.models.get(modelName)!);
    model.traverse((node) => {
      if ((node as THREE.Mesh).isMesh) node.castShadow = true;
    });

    const height = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3()).y;
    model.scale.setScalar(TARGET_HEIGHT / height);
    // KayKit characters face +Z; players face -Z at yaw 0.
    model.rotation.y = Math.PI;
    this.root.add(model);

    this.mixer = new THREE.AnimationMixer(model);
    for (const [state, clipName] of Object.entries(CLIPS) as [AnimationState, string][]) {
      const clip = assets.clips.get(clipName);
      if (clip) this.actions.set(state, this.mixer.clipAction(clip));
    }
  }

  update(dt: number, state: AnimationState): void {
    if (state !== this.current) {
      const next = this.actions.get(state);
      const previous = this.current && this.actions.get(this.current);
      if (next) {
        next.reset().fadeIn(FADE_SECONDS).play();
        previous?.fadeOut(FADE_SECONDS);
      }
      this.current = state;
    }
    this.mixer.update(dt);
  }
}
