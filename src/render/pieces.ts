import * as THREE from "three";
import type { PieceKind, SlotDef } from "../game/level";
import { eulerDegrees, type Piece } from "../game/piece";

const TEXELS_PER_METRE = 128;

/** Draws a face texture: the piece colour, a darker border, and the stamped label in the middle. */
function labelTexture(label: string, color: string, width: number, height: number): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(32, Math.round(width * TEXELS_PER_METRE));
  canvas.height = Math.max(32, Math.round(height * TEXELS_PER_METRE));
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = "rgba(0,0,0,0.25)";
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, canvas.width - 6, canvas.height - 6);

  const fontSize = Math.min(canvas.height * 0.5, canvas.width * 0.35, 96);
  if (fontSize >= 14) {
    ctx.fillStyle = "rgba(20,20,20,0.75)";
    ctx.font = `bold ${fontSize}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, canvas.width / 2, canvas.height / 2);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export function createPieceMesh(piece: Piece): THREE.Mesh {
  const [sx, sy, sz] = piece.kind.size;
  // BoxGeometry face order: +x, -x, +y, -y, +z, -z. Each face gets a texture sized to its own aspect.
  const faces: [number, number][] = [
    [sz, sy],
    [sz, sy],
    [sx, sz],
    [sx, sz],
    [sx, sy],
    [sx, sy],
  ];
  const materials = faces.map(
    ([w, h]) => new THREE.MeshStandardMaterial({ map: labelTexture(piece.def.label, piece.kind.color, w, h) }),
  );
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), materials);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export const GHOST_READY = new THREE.Color(0x3aa0ff);
/** Slot is waiting on something it rests on. */
export const GHOST_BLOCKED = new THREE.Color(0xe08a3a);

export function setGhostReady(ghost: THREE.Mesh, ready: boolean): void {
  const color = ready ? GHOST_READY : GHOST_BLOCKED;
  const fill = ghost.material as THREE.MeshBasicMaterial;
  const edges = (ghost.children[0] as THREE.LineSegments).material as THREE.LineBasicMaterial;
  fill.color.copy(color);
  fill.opacity = ready ? 0.18 : 0.08;
  edges.color.copy(color);
  edges.opacity = ready ? 0.7 : 0.35;
}

export function createGhostMesh(slot: SlotDef, kind: PieceKind): THREE.Mesh {
  const [sx, sy, sz] = kind.size;
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(sx, sy, sz),
    new THREE.MeshBasicMaterial({ color: 0x3aa0ff, transparent: true, opacity: 0.18, depthWrite: false }),
  );
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(mesh.geometry),
    new THREE.LineBasicMaterial({ color: 0x3aa0ff, transparent: true, opacity: 0.7 }),
  );
  mesh.add(edges);
  mesh.position.set(...slot.position);
  mesh.quaternion.copy(eulerDegrees(slot.rotation));
  return mesh;
}
