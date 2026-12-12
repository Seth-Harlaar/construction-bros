import * as THREE from "three";
import { cameraPose } from "../game/camera";
import type { Sim, SimEvent } from "../game/sim";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RagdollCharacter } from "./character";
import { BlobPerson, shirtColor } from "./people";
import { eulerDegrees } from "../game/piece";
import { createGhostMesh, createPieceMesh } from "./pieces";

const FLASH_MS = 400;
const WHITE = new THREE.Color(0xffffff);
const LOCKED_TINT = new THREE.Color(0xb8c4d0);
const TERRAIN_COLOR = 0xa3a29b;
/** How quickly the camera catches up with the player (per second). Smooths out ragdoll wobble. */
const CAMERA_FOLLOW = 12;

/** Draws the Sim. Reads state only; never changes it. */
export class GameView {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(65, 1, 0.1, 500);
  /** Each player is drawn as a blob until the character model has loaded, then as the model. */
  private readonly people = new Map<string, { blob: BlobPerson; character: RagdollCharacter | null }>();
  private characterModel: GLTF | null = null;
  private readonly pieceMeshes = new Map<string, THREE.Mesh>();
  private readonly ghostMeshes = new Map<string, THREE.Mesh>();
  /** Pieces currently flashing, with the time the flash started. */
  private readonly flashes = new Map<string, { start: number; color: THREE.Color }>();
  private readonly clock = new THREE.Clock();
  private cameraFocus: THREE.Vector3 | null = null;

  constructor(container: HTMLElement, private readonly sim: Sim, private readonly localPlayerId: string) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.scene.background = new THREE.Color(0x9fd3f0);
    this.scene.fog = new THREE.Fog(0x9fd3f0, 40, 90);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8a7a5a, 1.1));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(15, 25, 10);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, far: 80 });
    this.scene.add(sun);

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(100, 100).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0xc8a878 }),
    );
    ground.receiveShadow = true;
    this.scene.add(ground);

    for (const block of sim.level.terrain ?? []) {
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(...block.size),
        new THREE.MeshStandardMaterial({ color: block.color ?? TERRAIN_COLOR, roughness: 0.9 }),
      );
      mesh.position.set(...block.position);
      mesh.quaternion.copy(eulerDegrees(block.rotation));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.scene.add(mesh);
    }

    for (const piece of sim.pieces.values()) {
      const mesh = createPieceMesh(piece);
      this.pieceMeshes.set(piece.id, mesh);
      this.scene.add(mesh);
    }
    if (sim.level.ghosts) {
      for (const slot of sim.slots.values()) {
        const ghost = createGhostMesh(slot, sim.level.kinds[slot.kind]);
        this.ghostMeshes.set(slot.id, ghost);
        this.scene.add(ghost);
      }
    }

    this.resize();
    window.addEventListener("resize", () => this.resize());
  }

  private resize(): void {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }

  /** Swap players' blobs for the character model once it has loaded. */
  setCharacterModel(gltf: GLTF): void {
    this.characterModel = gltf;
  }

  handleEvents(events: SimEvent[]): void {
    const now = performance.now();
    for (const event of events) {
      const color = new THREE.Color(event.type === "snap" ? 0x66ddff : 0xff6644);
      this.flashes.set(event.pieceId, { start: now, color });
    }
  }

  private updateFlashes(): void {
    const now = performance.now();
    for (const [pieceId, flash] of this.flashes) {
      const t = (now - flash.start) / FLASH_MS;
      const materials = this.pieceMeshes.get(pieceId)!.material as THREE.MeshStandardMaterial[];
      for (const m of materials) m.emissive.copy(flash.color).multiplyScalar(Math.max(0, 1 - t) * 0.8);
      if (t >= 1) this.flashes.delete(pieceId);
    }
  }

  render(): void {
    const dt = Math.min(this.clock.getDelta(), 0.1);
    this.updateFlashes();
    for (const piece of this.sim.pieces.values()) {
      const mesh = this.pieceMeshes.get(piece.id)!;
      piece.position(mesh.position);
      piece.rotation(mesh.quaternion);
      const tint = piece.state === "locked" ? LOCKED_TINT : WHITE;
      for (const m of mesh.material as THREE.MeshStandardMaterial[]) m.color.copy(tint);
    }
    for (const [slotId, ghost] of this.ghostMeshes) ghost.visible = !this.sim.pieceInSlot(slotId);

    for (const player of this.sim.players.values()) {
      let person = this.people.get(player.id);
      if (!person) {
        person = { blob: new BlobPerson(player.ragdoll, shirtColor(this.people.size)), character: null };
        this.scene.add(person.blob.root);
        this.people.set(player.id, person);
      }
      if (!person.character && this.characterModel) {
        person.character = new RagdollCharacter(this.characterModel, player.ragdoll);
        this.scene.add(person.character.root);
        this.scene.remove(person.blob.root);
      }
      if (person.character) person.character.update();
      else person.blob.update();
    }

    const local = this.sim.players.get(this.localPlayerId);
    if (local) {
      const feet = local.ragdoll.feet();
      this.cameraFocus ??= feet.clone();
      this.cameraFocus.lerp(feet, 1 - Math.exp(-CAMERA_FOLLOW * dt));
      const pose = cameraPose(this.cameraFocus, local.input.yaw, local.input.pitch);
      this.camera.position.copy(pose.position);
      this.camera.lookAt(pose.position.clone().add(pose.direction));
    }

    this.renderer.render(this.scene, this.camera);
  }
}
