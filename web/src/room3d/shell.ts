// Parts of the building shared by both rooms: walls with openings, skirting, soft corner shadows,
// windows with the view behind them, and doors. Everything goes into a Kit (merged meshes).

import type { Material } from "three";
import type { Kit } from "./kit";
import { roomSize, wallThickness, windowParts, windowX, windowY, type Aabb } from "./layout";
import { shadowBlob, shadowEdge, type Materials } from "./materials";

export const colors = { white: 0xffffff, wall: 0xf6f0ee, trim: 0xf3f2ef, skirting: 0x17171a, steel: 0xc3c8cd, dark: 0x1b1c1f };

/** A hole in a wall: `from ... to` along the wall, `bottom ... top` in height. */
export interface Opening {
  from: number;
  to: number;
  bottom: number;
  top: number;
}

/** Which way the wall looks: "n" faces -z, "s" faces +z, "w" faces -x, "e" faces +x. */
type Facing = "n" | "s" | "w" | "e";
const turn: Record<Facing, number> = { s: 0, n: Math.PI, e: Math.PI / 2, w: -Math.PI / 2 };

/** A wall plane at `at` from `from` to `to` (along x for n/s, along z for e/w) with holes, skirting and shaded edges. */
export function wall(kit: Kit, m: Materials, facing: Facing, at: number, from: number, to: number, openings: Opening[] = [], material: Material = m.wall, skirting = true): void {
  const H = roomSize.height;
  const alongX = facing === "n" || facing === "s";
  const off = facing === "s" || facing === "e" ? 1 : -1;
  const put = (mat: Material, color: number, a0: number, a1: number, y0: number, y1: number, uv?: [number, number, number, number], lift = 0, alpha = 1) => {
    if (a1 - a0 < 1e-4 || y1 - y0 < 1e-4) return;
    const mid = (a0 + a1) / 2;
    const p = at + off * lift;
    kit.plane(mat, color, a1 - a0, y1 - y0, alongX ? mid : p, (y0 + y1) / 2, alongX ? p : mid, 0, turn[facing], uv, alpha);
  };
  const holes = [...openings].sort((a, b) => a.from - b.from);
  let a = from;
  const floorRuns: [number, number][] = [];
  let run = from;
  for (const o of holes) {
    put(material, colors.wall, a, o.from, 0, H);
    put(material, colors.wall, o.from, o.to, 0, o.bottom);
    put(material, colors.wall, o.from, o.to, o.top, H);
    a = o.to;
    if (o.bottom === 0) {
      floorRuns.push([run, o.from]);
      run = o.to;
    }
  }
  put(material, colors.wall, a, to, 0, H);
  floorRuns.push([run, to]);
  for (const [r0, r1] of floorRuns) {
    if (r1 - r0 < 0.02) continue;
    if (skirting) {
      const mid = (r0 + r1) / 2;
      kit.box(m.matte, colors.skirting, alongX ? r1 - r0 : 0.014, 0.08, alongX ? 0.014 : r1 - r0, alongX ? mid : at + off * 0.007, 0.04, alongX ? at + off * 0.007 : mid);
    }
    put(m.shadow, 0x000000, r0, r1, 0, 0.35, shadowEdge, 0.004, 0.16);
  }
  // Darker toward the ceiling.
  const flip: [number, number, number, number] = [shadowEdge[0], shadowEdge[3], shadowEdge[2], shadowEdge[1]];
  if (!holes.some((o) => o.top > 2.6)) put(m.shadow, 0x1a1408, from, to, H - 0.6, H, flip, 0.004, 0.3);
}

/** Soft dark blob on the floor (or another level) under a piece of furniture. */
export function floorShadow(kit: Kit, m: Materials, x: number, z: number, w: number, d: number, alpha: number, y = 0.003): void {
  kit.plane(m.shadow, 0x000000, w, d, x, y, z, -Math.PI / 2, 0, shadowBlob, alpha);
}

/** Shadow along the edges of the floor and of the ceiling. */
export function floorAndCeiling(kit: Kit, m: Materials, b: Aabb, floor: Material): void {
  const H = roomSize.height;
  const w = b.maxX - b.minX;
  const d = b.maxZ - b.minZ;
  const cx = (b.minX + b.maxX) / 2;
  const cz = (b.minZ + b.maxZ) / 2;
  kit.plane(floor, colors.white, w, d, cx, 0, cz, -Math.PI / 2);
  kit.plane(m.ceiling, colors.white, w, d, cx, H, cz, Math.PI / 2);
  const s = 0.45;
  const flip: [number, number, number, number] = [shadowEdge[0], shadowEdge[3], shadowEdge[2], shadowEdge[1]];
  for (const [y, rx, alpha] of [[0.002, -Math.PI / 2, 0.22], [H - 0.003, Math.PI / 2, 0.35]] as const) {
    // For the floor the dark edge (v = 0) is at +z, for the ceiling at -z.
    kit.plane(m.shadow, 0x000000, w, s, cx, y, b.maxZ - s / 2, rx, 0, rx < 0 ? shadowEdge : flip, alpha);
    kit.plane(m.shadow, 0x000000, w, s, cx, y, b.minZ + s / 2, rx, 0, rx < 0 ? flip : shadowEdge, alpha);
  }
}

/** The west wall: concrete, with white parapets and windows in the openings. */
export function windowWall(kit: Kit, m: Materials, from: number, to: number, windows: [number, number][]): void {
  const { sill, top } = windowY;
  wall(kit, m, "e", 0, from, to, windows.map(([a, b]) => ({ from: a, to: b, bottom: 0, top })), m.concrete);
  for (const [a, b] of windows) {
    const mid = (a + b) / 2;
    const w = b - a;
    const depth = -windowX;
    // White parapet, sill and the sides of the niche.
    kit.plane(m.wall, colors.wall, w, sill, 0.002, sill / 2, mid, 0, Math.PI / 2);
    kit.box(m.matte, colors.trim, 0.016, 0.06, w, 0.01, 0.03, mid);
    kit.box(m.satin, colors.trim, depth + 0.05, 0.03, w, -depth / 2 + 0.025, sill + 0.015, mid);
    for (const [z, ry] of [[a, 0], [b, Math.PI]] as const) kit.plane(m.concrete, colors.white, depth, top - sill, -depth / 2, (sill + top) / 2, z, 0, ry);
    kit.plane(m.concrete, colors.white, depth, w, -depth / 2, top, mid, Math.PI / 2);
    windowUnit(kit, m, a, b);
  }
}

/** White frame with the fixed wide part, glass and the brick reveal outside; the narrow sash moves (fixtures-mesh.ts). */
function windowUnit(kit: Kit, m: Materials, a: number, b: number): void {
  const { sill, top } = windowY;
  const x = windowX;
  const { post, y0, y1, fixed, opening } = windowParts([a, b]);
  const bottom = sill + 0.03;
  const h = top - bottom;
  const midY = (bottom + top) / 2;
  const white = (w: number, hh: number, y: number, z: number, d = 0.07) => kit.box(m.satin, colors.trim, d, hh, w, x, y, z);
  white(0.07, h, midY, a + 0.035);
  white(0.07, h, midY, b - 0.035);
  white(0.16, h, midY, post);
  white(b - a, 0.07, bottom + 0.035, (a + b) / 2);
  white(b - a, 0.06, top - 0.03, (a + b) / 2);
  kit.at(x, y0, (fixed[0] + fixed[1]) / 2, 0, () => windowSash(kit, m, fixed[1] - fixed[0], y1 - y0));
  // Dark blind box at the top, outside.
  for (const [z0, z1] of [opening, fixed]) kit.box(m.matte, 0x3c3a38, 0.02, 0.1, z1 - z0, x - 0.12, y1 - 0.1, (z0 + z1) / 2);
  // Outer reveal of grey bricks.
  for (const [z, ry] of [[a, 0], [b, Math.PI]] as const) {
    kit.plane(m.matte, 0x8d8780, 0.34, h, x - 0.21, midY, z, 0, ry);
    for (let y = bottom + 0.07; y < top; y += 0.07) kit.plane(m.matte, 0x5f5b56, 0.34, 0.01, x - 0.21, y, z + (ry === 0 ? 0.002 : -0.002), 0, ry);
  }
  kit.plane(m.matte, 0x2e2c2a, 0.34, b - a, x - 0.21, top, (a + b) / 2, Math.PI / 2);
  kit.plane(m.matte, 0x8f908f, 0.34, b - a, x - 0.21, bottom, (a + b) / 2, -Math.PI / 2);
}

/** Sash `w` x `h` with its black seal and the pane; it lies in the YZ plane, the origin is the middle of its lower edge. */
export function windowSash(kit: Kit, m: Materials, w: number, h: number): void {
  const t = 0.05;
  for (const s of [-1, 1]) {
    kit.box(m.satin, 0xeceae6, 0.085, h, t, 0, h / 2, s * (w / 2 - t / 2));
    kit.box(m.satin, 0x22252a, 0.03, h - 2 * t, 0.012, 0, h / 2, s * (w / 2 - t / 2 - 0.031));
    kit.box(m.satin, 0xeceae6, 0.085, t, w, 0, h / 2 + s * (h / 2 - t / 2), 0);
    kit.box(m.satin, 0x22252a, 0.03, 0.012, w - 2 * t, 0, h / 2 + s * (h / 2 - t / 2 - 0.031), 0);
  }
  kit.plane(m.glass, 0x9fb4c0, w - 2 * t, h - 2 * t, 0, h / 2, 0, 0, Math.PI / 2, "m", 0.12);
}

/** Picture behind all windows, far enough to move when you walk. */
export function backdrop(kit: Kit, m: Materials): void {
  kit.plane(m.view, colors.white, 44, 22, -9, 2, 4.5, 0, Math.PI / 2, [0, 0, 1, 1]);
}

/** Frame around an opening in a wall of thickness `wallThickness` that runs along x; `z` = the middle of the wall. */
export function doorFrame(kit: Kit, mat: Material, color: number, centerX: number, z: number, width: number, height: number, depth = wallThickness + 0.03): void {
  const b = 0.07;
  for (const s of [-1, 1]) kit.box(mat, color, b, height + b, depth, centerX + s * (width / 2 + b / 2 - 0.02), (height + b) / 2, z);
  kit.box(mat, color, width, b, depth, centerX, height + b / 2 - 0.01, z);
}

/** Rosette and lock of a handle, on the face of a leaf lying in the XY plane. */
export function rosettes(kit: Kit, m: Materials, x: number, z: number, out: 1 | -1): void {
  for (const y of [leverY, leverY - 0.1]) kit.bar(m.metal, colors.steel, [x, y, z], [x, y, z + out * 0.012], 0.026, 14);
}
export const leverY = 1.05;

/** The lever itself, its spindle in the origin along z; `side` = where it points (x). */
export function lever(kit: Kit, m: Materials, side: 1 | -1, out: 1 | -1): void {
  kit.bar(m.metal, colors.steel, [0, 0, 0], [0, 0, out * 0.05], 0.009);
  kit.bar(m.metal, colors.steel, [-side * 0.005, 0, out * 0.05], [side * 0.125, 0, out * 0.05], 0.0095);
}
