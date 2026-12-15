import * as THREE from "three";
import type { LevelData, Vec3 } from "../game/level";

const SVG_NS = "http://www.w3.org/2000/svg";
/** Space left round the edge of the map, in metres. */
const MARGIN = 1.5;

interface Footprint {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** The box's outline seen from above, as an axis-aligned rectangle. */
function footprint(size: Vec3, position: Vec3, rotation?: Vec3): Footprint {
  const r = rotation ?? [0, 0, 0];
  const q = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(...r.map((d) => THREE.MathUtils.degToRad(d)) as Vec3, "XYZ"),
  );
  const box = new THREE.Box3();
  for (const sx of [-1, 1])
    for (const sy of [-1, 1])
      for (const sz of [-1, 1]) {
        const corner = new THREE.Vector3((sx * size[0]) / 2, (sy * size[1]) / 2, (sz * size[2]) / 2);
        box.expandByPoint(corner.applyQuaternion(q).add(new THREE.Vector3(...position)));
      }
  return { minX: box.min.x, maxX: box.max.x, minZ: box.min.z, maxZ: box.max.z };
}

function rect(parent: SVGElement, f: Footprint, attrs: Record<string, string>): void {
  const node = document.createElementNS(SVG_NS, "rect");
  node.setAttribute("x", String(f.minX));
  node.setAttribute("y", String(f.minZ));
  node.setAttribute("width", String(f.maxX - f.minX));
  node.setAttribute("height", String(f.maxZ - f.minZ));
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  parent.appendChild(node);
}

/** A top-down site plan of a level: terrain, where the building goes, and where the pieces start. */
export function levelPreview(level: LevelData): SVGSVGElement {
  const terrain = (level.terrain ?? []).map((t) => ({ f: footprint(t.size, t.position, t.rotation), color: t.color }));
  const slots = level.slots.map((s) => footprint(level.kinds[s.kind].size, s.position, s.rotation));
  const pieces = level.pieces.map((p) => ({
    f: footprint(level.kinds[p.kind].size, p.position, p.rotation),
    color: level.kinds[p.kind].color,
  }));

  const all = [...terrain.map((t) => t.f), ...slots, ...pieces.map((p) => p.f)];
  const minX = Math.min(...all.map((f) => f.minX)) - MARGIN;
  const minZ = Math.min(...all.map((f) => f.minZ)) - MARGIN;
  const width = Math.max(...all.map((f) => f.maxX)) + MARGIN - minX;
  const height = Math.max(...all.map((f) => f.maxZ)) + MARGIN - minZ;

  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", `${minX} ${minZ} ${width} ${height}`);
  svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
  svg.classList.add("level-preview");
  for (const t of terrain) rect(svg, t.f, { class: "plan-terrain", ...(t.color ? { fill: t.color } : {}) });
  for (const f of slots) rect(svg, f, { class: "plan-slot" });
  for (const p of pieces) rect(svg, p.f, { class: "plan-piece", fill: p.color });
  return svg;
}
