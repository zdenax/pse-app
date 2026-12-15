// Game-like walking as pure functions (no three.js, no DOM): keys + yaw + dt -> new position, with
// sliding collisions against axis-aligned boxes. Yaw 0 looks toward -z; turning left raises yaw.

import type { Aabb } from "./layout";

export interface WalkKeys {
  forward: boolean;
  back: boolean;
  left: boolean;
  right: boolean;
  run: boolean;
}

export interface Pos {
  x: number;
  z: number;
}

export const walkSpeed = 1.6; // m/s
export const runSpeed = 3.2;
/** The player is a square of half-side `playerRadius`. */
export const playerRadius = 0.25;
/** One step is never longer than this, so a fast step cannot tunnel through a wall. */
export const maxStep = 0.05;

export const noKeys: WalkKeys = { forward: false, back: false, left: false, right: false, run: false };

/** Maps a KeyboardEvent.code to a walk key. */
export function walkKeyOf(code: string): keyof WalkKeys | null {
  switch (code) {
    case "KeyW": case "ArrowUp": return "forward";
    case "KeyS": case "ArrowDown": return "back";
    case "KeyA": case "ArrowLeft": return "left";
    case "KeyD": case "ArrowRight": return "right";
    case "ShiftLeft": case "ShiftRight": return "run";
    default: return null;
  }
}

/** Displacement for `dt` seconds (a diagonal is not faster than a straight line). */
export function walkDelta(keys: WalkKeys, yaw: number, dt: number): Pos {
  const f = (keys.forward ? 1 : 0) - (keys.back ? 1 : 0);
  const r = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  const len = Math.hypot(f, r);
  if (len === 0) return { x: 0, z: 0 };
  const speed = (keys.run ? runSpeed : walkSpeed) * Math.min(dt, maxStep);
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  // forward = (-sin, -cos), right = (cos, -sin)
  return { x: ((-sin * f + cos * r) / len) * speed, z: ((-cos * f - sin * r) / len) * speed };
}

export function blocked(p: Pos, boxes: Aabb[], radius = playerRadius): boolean {
  return boxes.some((b) => p.x > b.minX - radius && p.x < b.maxX + radius && p.z > b.minZ - radius && p.z < b.maxZ + radius);
}

/** Moves by (dx, dz); when the full move is blocked tries each axis alone, so the player slides along a wall. */
export function moveWithCollision(pos: Pos, dx: number, dz: number, boxes: Aabb[], radius = playerRadius): Pos {
  const full = { x: pos.x + dx, z: pos.z + dz };
  if (!blocked(full, boxes, radius)) return full;
  const alongX = { x: pos.x + dx, z: pos.z };
  if (dx !== 0 && !blocked(alongX, boxes, radius)) return alongX;
  const alongZ = { x: pos.x, z: pos.z + dz };
  if (dz !== 0 && !blocked(alongZ, boxes, radius)) return alongZ;
  return pos;
}

export function walkStep(pos: Pos, keys: WalkKeys, yaw: number, dt: number, boxes: Aabb[]): Pos {
  const d = walkDelta(keys, yaw, dt);
  return d.x === 0 && d.z === 0 ? pos : moveWithCollision(pos, d.x, d.z, boxes);
}

/** Narrowest view of the zoom, in degrees: about six times closer. */
const minFov = 14;

/**
 * Angle of view after one wheel event, between `full` (no zoom) and `minFov`. Wheels, touchpads and the pinch
 * gesture (it comes as a wheel with Ctrl and small steps) report very different amounts.
 */
export function zoomFov(fov: number, full: number, wheel: { deltaY: number; deltaMode: number; ctrlKey: boolean }): number {
  const pixels = wheel.deltaY * (wheel.deltaMode === 1 ? 33 : wheel.deltaMode === 2 ? 400 : 1) * (wheel.ctrlKey ? 6 : 1);
  return Math.min(full, Math.max(minFov, fov * Math.exp(Math.min(240, Math.max(-240, pixels)) * 0.0018)));
}

export const anyWalkKey = (k: WalkKeys): boolean => k.forward || k.back || k.left || k.right;
