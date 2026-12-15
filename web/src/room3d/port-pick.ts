// From a point on a surface to what is there, and back: ports on the front of a device and outlets
// on a floor box. Pure numbers; the rectangles of the ports come from `layoutFace`, the same
// computation that paints the texture, so what the player sees is what the ray hits.

import type { Device } from "../core/model";
import { layoutFace, type FaceLayout, type FacePort, type FaceRect } from "./device-face";

const faces = new WeakMap<Device, FaceLayout>();

/** The face layout of the device (computed once per version of the device). */
export function faceOf(device: Device): FaceLayout {
  let face = faces.get(device);
  if (!face) faces.set(device, (face = layoutFace(device)));
  return face;
}

/** The nearest rectangle that contains the point once enlarged by `grow` of its size on every side. */
function nearest<T extends FaceRect>(rects: T[], x: number, y: number, grow: number): T | null {
  let best: T | null = null;
  let bestDistance = Infinity;
  for (const r of rects) {
    const dx = Math.abs(x - r.x - r.w / 2);
    const dy = Math.abs(y - r.y - r.h / 2);
    if (dx > r.w * (0.5 + grow) || dy > r.h * (0.5 + grow)) continue;
    const distance = Math.hypot(dx, dy);
    if (distance < bestDistance) [best, bestDistance] = [r, distance];
  }
  return best;
}

/** The port at texture coordinates (u to the right, v UP, both 0...1) of the device front, or null. */
export function portAtUV(face: FaceLayout, u: number, v: number): FacePort | null {
  return nearest(face.ports, u * face.width, (1 - v) * face.height, 0.25);
}

/** A rectangle on the front face in metres, relative to the centre of a front `w` x `h` (y up). */
export function rectOnFace(face: FaceLayout, rect: FaceRect, w: number, h: number): FaceRect {
  return {
    x: ((rect.x + rect.w / 2) / face.width - 0.5) * w,
    y: (0.5 - (rect.y + rect.h / 2) / face.height) * h,
    w: (rect.w / face.width) * w,
    h: (rect.h / face.height) * h,
  };
}

// MARK: Floor box

/** Width of the painted top of a floor box in pixels; the outlets are a grid of 8 columns, 2 rows at most. */
export const boxWidthPx = 512;
export const maxBoxOutlets = 16;

/** Outlet `index` in the pixels of the box top, as it is drawn (before the top is turned by 180 degrees). */
export function outletRect(index: number): FaceRect {
  const cell = (boxWidthPx - 68) / 8;
  return { x: 38 + (index % 8) * cell, y: 112 + Math.floor(index / 8) * cell * 0.95, w: cell - 8, h: cell * 0.75 };
}

/** Index of the outlet at texture coordinates of the box top (`aspect` = depth / width of the box), or null. */
export function outletAtUV(count: number, u: number, v: number, aspect: number): number | null {
  const rects = Array.from({ length: Math.min(count, maxBoxOutlets) }, (_, index) => ({ ...outletRect(index), index }));
  // The canvas is drawn upside down, so both axes are mirrored.
  return nearest(rects, (1 - u) * boxWidthPx, v * boxWidthPx * aspect, 0.06)?.index ?? null;
}

/** Centre and size of an outlet on the top of a box `w` x `d` metres, relative to its centre (local x, z). */
export function outletOnBox(index: number, w: number, d: number): { x: number; z: number; w: number; d: number } {
  const r = outletRect(Math.min(index, maxBoxOutlets - 1));
  const k = w / boxWidthPx;
  return { x: w / 2 - (r.x + r.w / 2) * k, z: d / 2 - (r.y + r.h / 2) * k, w: r.w * k, d: r.h * k };
}
