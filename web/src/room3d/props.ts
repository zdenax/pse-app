// Furniture and fittings made of simple shapes: monitors, chairs, lamps, ducts, cable bundles.
// Each function adds the thing to a Kit in its current local frame.

import { BoxGeometry, CatmullRomCurve3, Matrix4, Vector3 } from "three";
import type { Kit } from "./kit";
import { monitorSize, pictureSize } from "./layout";
import type { Materials } from "./materials";
import { selfLit } from "./room-light";
import { colors, floorShadow } from "./shell";

type V3 = [number, number, number];

/**
 * Monitor on a silver stand, switched off; the screen looks to +z, (x, y, z) = middle of the foot on the desk.
 * Returns the middle of the screen: the picture of a used PC goes there (monitors.ts).
 */
export function monitor(kit: Kit, m: Materials, x: number, y: number, z: number, ry: number): Matrix4 {
  const { w, h, d } = monitorSize;
  let screen = new Matrix4();
  kit.at(x, y, z, ry, () => {
    const mid = 0.15 + h / 2;
    kit.round(m.metal, 0x83878c, 0.24, 0.012, 0.18, 0.005, 0, 0.006, 0);
    kit.round(m.metal, 0x9a9da1, 0.065, 0.36, 0.02, 0.008, 0, 0.19, -0.045);
    kit.round(m.satin, 0x1d1e21, w, h, d, 0.008, 0, mid, 0);
    kit.round(m.satin, 0x26272b, w * 0.6, h * 0.62, 0.03, 0.012, 0, mid - 0.03, -0.026); // bulge at the back
    kit.plane(m.monitorOff, colors.white, pictureSize.w, pictureSize.h, 0, mid + 0.006, d / 2 + 0.001, 0, 0, [0, 0, 1, 1]);
    screen = kit.place(0, mid + 0.006, d / 2 + 0.002);
    // Round logo on the stand and the inventory sticker.
    kit.bar(m.matte, 0x3b3d41, [0, 0.33, -0.0555], [0, 0.33, -0.057], 0.026, 20);
    kit.bar(m.metal, 0xb4b7bb, [0, 0.33, -0.0565], [0, 0.33, -0.058], 0.021, 20);
    kit.box(m.matte, 0xf0f0ee, 0.06, 0.02, 0.001, 0.05, mid + h * 0.4, -d / 2 - 0.001);
  });
  return screen;
}

export function keyboardAndMouse(kit: Kit, m: Materials, x: number, y: number, z: number, ry = 0): void {
  kit.at(x, y, z, ry, () => {
    kit.round(m.satin, 0x1b1c1f, 0.44, 0.016, 0.13, 0.005, 0, 0.011, 0);
    for (let r = 0; r < 5; r++) kit.box(m.matte, 0x2c2e32, 0.415, 0.006, 0.019, 0, 0.021, -0.048 + r * 0.024);
    kit.round(m.satin, 0x1e1f22, 0.06, 0.03, 0.1, 0.014, 0.31, 0.017, 0.01);
  });
}

/** Black meeting chair on a chrome wire frame; the person looks to -z, (x, z) = middle of the seat. */
export function chair(kit: Kit, m: Materials, x: number, z: number, ry: number): void {
  kit.at(x, 0, z, ry, () => {
    const black = 0x1a1b1f;
    kit.round(m.matte, black, 0.45, 0.035, 0.43, 0.016, 0, 0.455, 0);
    // The back: one panel bent around the person.
    const back = new BoxGeometry(0.45, 0.34, 0.02, 8, 1, 1);
    const p = back.attributes.position;
    for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i), p.getY(i) * (1 - p.getX(i) ** 2 * 1.2), p.getZ(i) - p.getX(i) ** 2 * 1.1);
    back.computeVertexNormals();
    kit.add(m.matte, black, back, 0, 0.68, 0.25, -0.1);
    const c = 0xbfc3c7;
    for (const s of [-1, 1]) {
      const sx = s * 0.21;
      const line = (a: V3, b: V3) => kit.bar(m.metal, c, a, b, 0.0075, 6);
      line([sx, 0.44, -0.17], [sx * 1.12, 0.01, -0.22]);
      line([sx * 1.12, 0.01, -0.22], [sx * 1.12, 0.01, 0.25]);
      line([sx * 1.12, 0.01, 0.25], [sx, 0.44, 0.17]);
      line([sx * 0.9, 0.44, 0.18], [sx * 0.9, 0.62, 0.25]);
    }
    floorShadow(kit, m, 0, 0.02, 0.75, 0.75, 0.3);
  });
}

/** Blue office chair with armrests on a chrome five-star foot. */
export function officeChair(kit: Kit, m: Materials, x: number, z: number, ry: number): void {
  kit.at(x, 0, z, ry, () => {
    const blue = 0x24506f;
    kit.round(m.matte, blue, 0.49, 0.08, 0.47, 0.035, 0, 0.48, 0);
    kit.round(m.matte, blue, 0.45, 0.56, 0.06, 0.028, 0, 0.83, 0.25, -0.12);
    kit.round(m.matte, 0x17181b, 0.4, 0.5, 0.03, 0.012, 0, 0.82, 0.285, -0.12);
    kit.box(m.matte, 0x17181b, 0.07, 0.3, 0.03, 0, 0.5, 0.265, -0.1);
    for (const s of [-1, 1]) {
      kit.bar(m.matte, 0x17181b, [s * 0.26, 0.46, 0.06], [s * 0.29, 0.69, 0.04], 0.016);
      kit.round(m.matte, 0x17181b, 0.075, 0.03, 0.25, 0.012, s * 0.29, 0.7, 0);
    }
    kit.bar(m.metal, 0x8d9196, [0, 0.12, 0], [0, 0.45, 0], 0.024, 12);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.3;
      const p: V3 = [Math.cos(a) * 0.29, 0.065, Math.sin(a) * 0.29];
      kit.bar(m.metal, 0xb9bdc1, [0, 0.13, 0], p, 0.021, 8, 0.013);
      kit.bar(m.matte, 0x141517, [p[0] - 0.018, 0.028, p[2]], [p[0] + 0.018, 0.028, p[2]], 0.028, 12);
    }
    floorShadow(kit, m, 0, 0, 0.95, 0.95, 0.35);
  });
}

/** Hanging lamp: white frame, glowing underside, four wires up to the ceiling; long side along x. */
export function panelLamp(kit: Kit, m: Materials, x: number, y: number, z: number, ceilingY: number): void {
  const w = 1.5;
  const d = 0.3;
  kit.box(m.satin, colors.trim, w, 0.028, d, x, y, z);
  kit.plane(m.lamp, 0xfdfdfb, w - 0.03, d - 0.03, x, y - 0.0145, z, Math.PI / 2);
  for (const sx of [-1, 1]) {
    const top: V3 = [x + sx * 0.52, ceilingY, z];
    for (const sz of [-1, 1]) kit.bar(m.matte, 0x8a8b88, [x + sx * 0.6, y, z + sz * 0.13], top, 0.0022, 4);
  }
  kit.tube(m.satin, 0xd8d8d4, [[x + 0.1, y, z], [x + 0.14, y + 0.2, z + 0.05], [x + 0.05, ceilingY, z + 0.03]], 0.0045, 8, 4);
}

/** White chilled ceiling panel along x: perforated middle, dark slots beside it, joints every 1.6 m. */
export function coolingPanel(kit: Kit, m: Materials, fromX: number, toX: number, y: number, z: number, width: number, ceilingY: number): void {
  const len = toX - fromX;
  const cx = (fromX + toX) / 2;
  kit.box(m.satin, 0xeeede9, len, 0.07, width, cx, y + 0.035, z);
  kit.plane(m.grille, colors.white, len - 0.03, width * 0.4, cx, y - 0.003, z, Math.PI / 2);
  for (const s of [-1, 1]) {
    // Folded lips on both sides of the grille and the open slot behind the outer plate.
    kit.box(m.satin, 0xf4f3f0, len, 0.035, 0.05, cx, y - 0.012, z + s * width * 0.235);
    kit.plane(m.matte, 0x57544d, len - 0.02, 0.022, cx, y - 0.002, z + s * width * 0.28, Math.PI / 2);
  }
  const parts = Math.round(len / 1.6);
  for (let i = 0; i <= parts; i++) kit.box(m.satin, 0xd7d6d1, 0.012, 0.012, width, fromX + (len * i) / parts, y - 0.006, z);
  kit.box(m.satin, 0xe1e0dc, len - 0.1, 0.14, width * 0.4, cx, y + 0.14, z);
  for (let i = 0; i <= parts; i++) for (const s of [-1, 1]) {
    const x = fromX + 0.15 + ((len - 0.3) * i) / parts;
    kit.bar(m.metal, 0x777b80, [x, y + 0.07, z + s * width * 0.4], [x, ceilingY, z + s * width * 0.4], 0.005, 5);
  }
}

/** Round spiral duct through the points; elbows come from the curve. */
export function duct(kit: Kit, m: Materials, points: V3[], r: number): void {
  kit.tube(m.duct, 0xccd2d7, points, r, Math.max(12, points.length * 8), 16);
}

export function flange(kit: Kit, m: Materials, at: V3, dir: V3, r: number): void {
  kit.bar(m.matte, 0x111214, at, [at[0] + dir[0] * 0.02, at[1] + dir[1] * 0.02, at[2] + dir[2] * 0.02], r, 24);
}

/** Patch cables hung over a rod that runs along x at (y, z). `out` = the direction of the aisle. */
export function cableBundle(
  kit: Kit,
  m: Materials,
  rand: () => number,
  o: { x: number; y: number; z: number; out: 1 | -1; count: number; width: number; drop: [number, number]; colors: number[]; radius?: number; straight?: boolean; plug?: number },
): void {
  const r = o.radius ?? 0.003;
  const wild = o.straight ? 0.25 : 1;
  for (let i = 0; i < o.count; i++) {
    const x = o.x + (rand() - 0.5) * o.width;
    const color = o.colors[Math.floor(rand() * o.colors.length)];
    const lift = 0.014 + rand() * 0.03;
    for (const side of [1, -1]) {
      const drop = Math.min(side === 1 ? Infinity : 1.03, o.drop[0] + (o.straight ? rand() : rand() ** 1.7) * (o.drop[1] - o.drop[0]));
      // Toward the aisle they must hang in front of the cabinets, at the back they end on top of them.
      const z = o.z + side * o.out * (side === 1 ? 0.045 + rand() * 0.04 : 0.02 + rand() * 0.03);
      const j = (k: number) => (rand() - 0.5) * k * wild;
      const zAt = (k: number) => (side === 1 ? Math.abs(j(k)) : j(k)) * o.out;
      const end: V3 = [x + j(0.16), o.y - drop, z + zAt(0.1)];
      kit.tube(m.cable, color, [
        [x, o.y + lift, o.z],
        [x + j(0.01), o.y - 0.03, z],
        [x + j(0.07), o.y - drop * 0.3, z + zAt(0.06)],
        [x + j(0.12), o.y - drop * 0.5, z + zAt(0.07)],
        [x + j(0.1), o.y - drop * 0.75, z + zAt(0.09)],
        end,
      ], r, 18, 4);
      kit.box(m.cable, o.plug ?? 0xc6c6c0, 0.012, 0.03, 0.011, end[0], end[1] - 0.012, end[2], j(0.6), 0, j(0.8));
    }
  }
}

/** A slightly untidy cable lying or hanging between two points. */
export function cord(kit: Kit, m: Materials, color: number, points: V3[], r = 0.004): void {
  kit.tube(m.cable, color, points, r, 14, 5);
}

export const deskCableColors = { blue: 0x2c86b8, yellow: 0xe0bd1c, grey: 0xc9c7c0, red: 0xc8321f, black: 0x141518 };

/** Black strip of 9 type-E sockets along x; the red rocker switch and the lead are at its `end` (+1 / -1). */
export function powerStrip(kit: Kit, m: Materials, x: number, y: number, z: number, end: 1 | -1): void {
  const len = 0.488;
  const h = 0.044;
  kit.round(m.satin, 0x1b1c20, len, h, h, 0.003, x, y + h / 2, z);
  for (let i = 0; i < 9; i++) {
    const sx = x - end * (len / 2 - 0.028 - i * 0.0455);
    const top = y + h;
    kit.bar(m.satin, 0x34363b, [sx, top, z], [sx, top + 0.0008, z], 0.0205, 14);
    kit.bar(m.matte, 0x030304, [sx, top, z], [sx, top + 0.0014, z], 0.0178, 14);
    kit.bar(m.metal, 0xc9ccd0, [sx, top, z - 0.009], [sx, top + 0.003, z - 0.009], 0.0024, 6); // earth pin
  }
  const tip = x + end * len / 2;
  kit.box(m.satin, 0xd8412a, 0.028, 0.006, 0.02, tip - end * 0.026, y + h, z, 0, 0, end * 0.1, selfLit);
  kit.box(m.matte, 0x1f55b5, 0.0014, 0.02, 0.034, tip, y + 0.026, z);
  kit.box(m.satin, 0x1b1c20, 0.03, 0.003, 0.04, tip + end * 0.012, y + 0.0025, z); // mounting ear
}

/** White ribbed cable guide along the points with the yellow cables showing between the ribs. */
export function cableSnake(kit: Kit, m: Materials, points: V3[]): void {
  kit.tube(m.cable, deskCableColors.yellow, points, 0.023, 24, 8);
  const curve = new CatmullRomCurve3(points.map((p) => new Vector3(...p)), false, "centripetal");
  const n = Math.round(curve.getLength() / 0.034);
  for (let i = 0; i < n; i++) {
    const [a, b] = [curve.getPointAt(i / n), curve.getPointAt((i + 0.8) / n)];
    kit.bar(m.satin, 0xe4e3df, [a.x, a.y, a.z], [b.x, b.y, b.z], 0.031, 12);
  }
}

/** A patch cord left lying on a desk, coiled up, both plugs loose: nobody can take it for a connection. */
export function coiledCord(kit: Kit, m: Materials, color: number, x: number, y: number, z: number, rand: () => number): void {
  const points: V3[] = [];
  const turn = rand() * 6;
  for (let i = 0; i <= 22; i++) {
    const a = turn + i * 0.62;
    const r = 0.045 + 0.006 * Math.sin(i * 2.1) + (i < 2 || i > 20 ? 0.035 : 0);
    points.push([x + Math.cos(a) * r * 1.25, y + 0.003 + (i % 5) * 0.0016, z + Math.sin(a) * r]);
  }
  kit.tube(m.cable, color, points, 0.0027, 90, 5);
  for (const [p, q] of [[points[0], points[1]], [points[22], points[21]]]) {
    kit.box(m.cable, 0xdfe3e6, 0.011, 0.008, 0.022, p[0], p[1] + 0.001, p[2], 0, Math.atan2(p[0] - q[0], p[2] - q[2]));
  }
}

/** Black desk phone with a handset on its left side. */
export function phone(kit: Kit, m: Materials, x: number, y: number, z: number, ry: number): void {
  kit.at(x, y, z, ry, () => {
    const black = 0x17181b;
    kit.round(m.satin, black, 0.18, 0.03, 0.19, 0.008, 0, 0.032, 0, 0.22);
    kit.box(m.matte, 0x5d6b6a, 0.07, 0.002, 0.035, 0.03, 0.062, -0.055, 0.22);
    for (let i = 0; i < 12; i++) kit.box(m.matte, 0x3a3c41, 0.016, 0.004, 0.011, 0.008 + (i % 3) * 0.023, 0.054 - Math.floor(i / 3) * 0.0038, -0.01 + Math.floor(i / 3) * 0.019, 0.22);
    kit.round(m.satin, black, 0.042, 0.028, 0.2, 0.012, -0.065, 0.066, 0, 0.22);
  });
}
