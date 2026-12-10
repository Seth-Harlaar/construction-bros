import * as THREE from "three";
import { cameraPose } from "../game/camera";
import type { Sim, SimEvent, SimPlayer } from "../game/sim";
import { Avatar, characterFor, type AnimationState, type CharacterAssets } from "./character";
import { createGhostMesh, createPieceMesh } from "./pieces";

const FLASH_MS = 400;
const WHITE = new THREE.Color(0xffffff);
const LOCKED_TINT = new THREE.Color(0xb8c4d0);
const RUN_THRESHOLD = 5;
const WALK_THRESHOLD = 0.5;

interface PlayerVisual {
  root: THREE.Group;
  placeholder: THREE.Object3D;
  avatar: Avatar | null;
}

function animationState(player: SimPlayer): AnimationState {
  const working = player.input.interact && !player.interactSpent ? player.aim?.piece.state : undefined;
  if (working === "snapped") return "hammer";
  if (working === "locked") return "pry";
  if (!player.body.grounded) return "air";
  const speed = player.body.speed;
  if (player.grip) return speed > WALK_THRESHOLD ? "carryWalk" : "carry";
  if (speed > RUN_THRESHOLD) return "run";
  if (speed > WALK_THRESHOLD) return "walk";
  return "idle";
}

/** Placeholder until the character models load: a capsule with a nose so facing is visible. */
function createPlaceholder(): THREE.Object3D {
  const material = new THREE.MeshStandardMaterial({ color: 0xf2b134 });
  const group = new THREE.Group();
  const capsule = new THREE.Mesh(new THREE.CapsuleGeometry(0.35, 1.0, 4, 12), material);
  capsule.position.y = 0.85;
  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.15, 0.3), material);
  nose.position.set(0, 1.4, -0.35);
  for (const m of [capsule, nose]) m.castShadow = true;
  group.add(capsule, nose);
  return group;
}

/** Draws the Sim. Reads state only; never changes it. */
export class GameView {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(65, 1, 0.1, 500);
  private readonly players = new Map<string, PlayerVisual>();
  private characterAssets: CharacterAssets | null = null;
  private readonly clock = new THREE.Clock();
  private readonly pieceMeshes = new Map<string, THREE.Mesh>();
  private readonly ghostMeshes = new Map<string, THREE.Mesh>();
  /** Pieces currently flashing, with the time the flash started. */
  private readonly flashes = new Map<string, { start: number; color: THREE.Color }>();
  private readonly feet = new THREE.Vector3();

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

  /** Swap every player's placeholder for an animated character once the models have loaded. */
  setCharacterAssets(assets: CharacterAssets): void {
    this.characterAssets = assets;
    for (const [id, visual] of this.players) this.attachAvatar(id, visual);
  }

  private attachAvatar(id: string, visual: PlayerVisual): void {
    if (!this.characterAssets || visual.avatar) return;
    visual.avatar = new Avatar(this.characterAssets, characterFor(id));
    visual.root.remove(visual.placeholder);
    visual.root.add(visual.avatar.root);
  }

  private playerVisual(id: string): PlayerVisual {
    let visual = this.players.get(id);
    if (!visual) {
      const placeholder = createPlaceholder();
      const root = new THREE.Group();
      root.add(placeholder);
      this.scene.add(root);
      visual = { root, placeholder, avatar: null };
      this.attachAvatar(id, visual);
      this.players.set(id, visual);
    }
    return visual;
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
      const visual = this.playerVisual(player.id);
      player.body.feet(visual.root.position);
      visual.root.rotation.y = player.input.yaw;
      visual.avatar?.update(dt, animationState(player));
    }

    const local = this.sim.players.get(this.localPlayerId);
    if (local) {
      const pose = cameraPose(local.body.feet(this.feet), local.input.yaw, local.input.pitch);
      this.camera.position.copy(pose.position);
      this.camera.lookAt(pose.position.clone().add(pose.direction));
    }

    this.renderer.render(this.scene, this.camera);
  }
}
