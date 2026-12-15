import * as THREE from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";
import { loadCharacterModel } from "../render/character";

/** Turntable speed in radians per second. */
const SPIN = 0.6;

/** A small 3D view of one character model playing its idle animation on a slow turntable. */
export class CharacterPreview {
  readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  private readonly turntable = new THREE.Group();
  private readonly loaded = new Map<string, Promise<GLTF>>();
  private mixer: THREE.AnimationMixer | null = null;
  /** The model asked for most recently, so a slow load can't replace a newer pick. */
  private wanted: string | null = null;

  constructor() {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.canvas = this.renderer.domElement;
    this.canvas.className = "character-preview";

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 2));
    const sun = new THREE.DirectionalLight(0xffffff, 2);
    sun.position.set(2, 4, 3);
    this.scene.add(sun, this.turntable);

    const clock = new THREE.Clock();
    this.renderer.setAnimationLoop(() => {
      const dt = clock.getDelta();
      this.fit();
      this.turntable.rotation.y += SPIN * dt;
      this.mixer?.update(dt);
      this.renderer.render(this.scene, this.camera);
    });
  }

  /** Show this model, or nothing for null (a random pick). */
  async show(name: string | null): Promise<void> {
    this.wanted = name;
    if (!name) {
      this.setModel(null);
      return;
    }
    let gltf = this.loaded.get(name);
    if (!gltf) {
      gltf = loadCharacterModel(name);
      this.loaded.set(name, gltf);
    }
    try {
      const result = await gltf;
      if (this.wanted === name) this.setModel(result);
    } catch (err) {
      console.error(`Couldn't load character ${name}`, err);
    }
  }

  dispose(): void {
    this.renderer.setAnimationLoop(null);
    this.renderer.dispose();
  }

  private setModel(gltf: GLTF | null): void {
    this.turntable.clear();
    this.mixer = null;
    if (!gltf) return;

    const model = SkeletonUtils.clone(gltf.scene);
    // Frame the model: feet on the floor, camera back far enough to fit it all.
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    model.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
    this.turntable.add(model);
    const distance = (size.y * 0.75) / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    this.camera.position.set(0, size.y * 0.55, distance);
    this.camera.lookAt(0, size.y * 0.45, 0);

    const idle = gltf.animations.find((clip) => clip.name === "Idle");
    if (idle) {
      this.mixer = new THREE.AnimationMixer(model);
      this.mixer.clipAction(idle).play();
    }
  }

  /** Match the drawing buffer to the canvas's laid-out size. */
  private fit(): void {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h) return;
    const size = this.renderer.getSize(new THREE.Vector2());
    if (size.x === w && size.y === h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }
}
