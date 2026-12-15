// Geometry of the rack room 7.09 and the classroom 7.07 in metres. Pure numbers, no three.js: the
// scene, the walking (collisions) and the tests all read the same constants. All sizes of 7.07 and
// the desk layout are ESTIMATES (change them here, nothing else needs to know).
// Axes: x along the room (window at x = 0, door at x = length), z across (north wall z = 0,
// south wall z = width), y up. The aisle runs along x between the two rows of cabinets.

import type { Desk, LabRoom, Rack, RackSlot } from "../core/rack";

/** One rack unit. */
export const unitM = 0.04445;
/** Estimated room size (to be corrected from measurements). */
export const roomSize = { length: 6, width: 2.4, height: 3 };
/** Low white cabinet under a rack. */
export const baseCabinet = { width: 0.7, depth: 0.55, height: 0.9 };
/** Wall rack: 19" mounting width, the frame around it and the depth of the box. */
export const rackFrame = { mountWidth: 0.4826, outerWidth: 0.6, depth: 0.45, border: 0.04 };
/** Depth of a device in the rack (the front sits on the front plane of the rack). */
export const deviceDepth = 0.3;
/** Rack centres along x: order 0 is by the window. */
export const rackX = (order: number): number => 1.3 + order * 1.6;
/** Horizontal rod above the racks (cables hang on it later). */
export const rod = { y: 2.3, radius: 0.012, fromX: 0.4, toX: 5.6, wallDistance: 0.4 };
/** Camera: eye height. */
export const eyeHeight = 1.65;

// MARK: Classroom 7.07
// 7.07 lies behind the SOUTH wall of 7.09 (z grows into it), joined by a door near the east end of 7.09.

/** Thickness of the wall between the two rooms (and of every outer wall). */
export const wallThickness = 0.2;
/** Estimated interior of 7.07: 7 m (x) by 9 m (z), the windows are at the far end (z = maxZ). */
export const classroom = {
  minX: 0,
  maxX: 7,
  minZ: roomSize.width + wallThickness,
  maxZ: roomSize.width + wallThickness + 9,
  height: 3,
};
/** The open door between 7.09 and 7.07, hinged on its east side; the leaf stands open in 7.09 along the east jamb. */
export const doorBetween = { centerX: 5.45, width: 0.9, height: 2.05 };
/** Door of 7.09 to the corridor (a prop only: east wall, solid). */
export const corridorDoor = { z: roomSize.width / 2, width: 0.9, height: 2.05 };
/** White desk, floor box, and a free strip left around them. */
export const deskSize = { w: 1.5, d: 0.7, h: 0.74 };
export const floorBoxSize = { w: 0.36, d: 0.26 };
/** Boxes in two rows (PK1...PK4 near 7.09, PK5...PK7 further): row 0 first. Centre of box `index`. */
export const boxRowSizes = [4, 3];
const boxSpacing = 1.75;
const boxRowZ = [2.6, 5.6]; // from classroom.minZ
export function floorBoxPosition(index: number): { x: number; z: number; row: number } {
  const row = index < boxRowSizes[0] ? 0 : 1;
  const col = index - (row === 0 ? 0 : boxRowSizes[0]);
  const x = (classroom.minX + classroom.maxX) / 2 + (col - (boxRowSizes[row] - 1) / 2) * boxSpacing;
  return { x, z: classroom.minZ + boxRowZ[row], row };
}
/** Distance of the centre line of each desk of a pair from the box (the two desks face each other). */
const deskOffsetZ = 0.5;

export interface DeskPlacement {
  id: string;
  boxID: string;
  /** 0 = on the 7.09 side of the box, 1 = on the far side. */
  side: 0 | 1;
  /** Centre of the tabletop. */
  x: number;
  z: number;
  /** Direction the monitor and the PC front look to (toward the student): -1 = toward -z, +1 = toward +z. */
  facing: 1 | -1;
  aabb: Aabb;
  deviceID?: string;
}

/** Desk `i` belongs to floor box `floor(i / 2)`; the two desks of a box sit on either side of it. */
export function deskPlacements(room: Pick<LabRoom, "floorBoxes" | "desks">): DeskPlacement[] {
  const result: DeskPlacement[] = [];
  room.desks.forEach((desk: Desk, i) => {
    const boxIndex = Math.floor(i / 2);
    const box = room.floorBoxes[boxIndex];
    if (!box) return;
    const side = (i % 2) as 0 | 1;
    const c = floorBoxPosition(boxIndex);
    const z = c.z + (side === 0 ? -deskOffsetZ : deskOffsetZ);
    result.push({
      id: desk.id,
      boxID: box.id,
      side,
      x: c.x,
      z,
      facing: side === 0 ? -1 : 1,
      aabb: { id: desk.id, minX: c.x - deskSize.w / 2, maxX: c.x + deskSize.w / 2, minZ: z - deskSize.d / 2, maxZ: z + deskSize.d / 2 },
      deviceID: desk.seats[0]?.deviceID,
    });
  });
  return result;
}

/** PC under the desk: size and its centre (toward the "far" end of the desk from the monitor). */
export const pcSize = { w: 0.2, h: 0.42, d: 0.42 };
export const pcOffsetX = 0.5;
export const monitorSize = { w: 0.56, h: 0.34, d: 0.04 };

/** Where the camera starts when walking: the aisle of 7.09 by the door, looking along it to the window. */
export const startPose = { x: 5.35, z: roomSize.width / 2, yaw: Math.PI / 2, pitch: 0 };

export interface Aabb {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Optional name for debugging and later "what did I hit". */
  id?: string;
}

export interface RackPlacement {
  id: string;
  wall: Rack["wall"];
  order: number;
  heightU: number;
  centerX: number;
  /** Z of the front plane of the rack (where the device faces are). */
  frontZ: number;
  /** Direction of the front: +1 faces +z (north wall racks), -1 faces -z (south wall racks). */
  facing: 1 | -1;
  /** Y of the bottom of the rack frame (top of the base cabinet). */
  bottomY: number;
  /** Outer height of the rack frame. */
  outerHeight: number;
  /** Footprint of the base cabinet (the wider one), for collisions. */
  base: Aabb;
}

export function rackPlacement(rack: Pick<Rack, "id" | "wall" | "order" | "heightU">): RackPlacement {
  const north = rack.wall === "north";
  const centerX = rackX(rack.order);
  const baseMinZ = north ? 0 : roomSize.width - baseCabinet.depth;
  return {
    id: rack.id,
    wall: rack.wall,
    order: rack.order,
    heightU: rack.heightU,
    centerX,
    frontZ: north ? rackFrame.depth : roomSize.width - rackFrame.depth,
    facing: north ? 1 : -1,
    bottomY: baseCabinet.height,
    outerHeight: rack.heightU * unitM + 2 * rackFrame.border,
    base: {
      id: rack.id,
      minX: centerX - baseCabinet.width / 2,
      maxX: centerX + baseCabinet.width / 2,
      minZ: baseMinZ,
      maxZ: baseMinZ + baseCabinet.depth,
    },
  };
}

export function rackPlacements(room: LabRoom): RackPlacement[] {
  return room.racks.map(rackPlacement);
}

/** Y of the top edge of unit 1 (the highest usable position). */
export const topOfUnits = (p: RackPlacement): number => p.bottomY + p.outerHeight - rackFrame.border;

/** Vertical extent of a device in units `u ... u + sizeU - 1` (u = 1 at the top). */
export function slotExtent(p: RackPlacement, slot: Pick<RackSlot, "u">, sizeU: number): { top: number; bottom: number; centerY: number } {
  const top = topOfUnits(p) - (slot.u - 1) * unitM;
  const bottom = top - sizeU * unitM;
  return { top, bottom, centerY: (top + bottom) / 2 };
}

/** Walkable floor rectangle (inside the walls). */
export const roomBounds: Aabb = { minX: 0, maxX: roomSize.length, minZ: 0, maxZ: roomSize.width };

/** Every base cabinet (it carries the rack above it). */
export function collisionBoxes(room: LabRoom): Aabb[] {
  return rackPlacements(room).map((p) => p.base);
}

const t = wallThickness;
const doorMinX = doorBetween.centerX - doorBetween.width / 2;
const doorMaxX = doorBetween.centerX + doorBetween.width / 2;
const outerZ = classroom.maxZ;
/** Walls as thick boxes, so the player cannot stand in them; the door between the rooms is a gap. */
export const wallBoxes: Aabb[] = [
  { id: "west", minX: -t, maxX: 0, minZ: -t, maxZ: outerZ + t },
  { id: "north", minX: 0, maxX: roomSize.length + t, minZ: -t, maxZ: 0 },
  { id: "east-709", minX: roomSize.length, maxX: roomSize.length + t, minZ: 0, maxZ: classroom.minZ },
  { id: "between-w", minX: 0, maxX: doorMinX, minZ: roomSize.width, maxZ: classroom.minZ },
  { id: "between-e", minX: doorMaxX, maxX: classroom.maxX + t, minZ: roomSize.width, maxZ: classroom.minZ },
  { id: "east-707", minX: classroom.maxX, maxX: classroom.maxX + t, minZ: classroom.minZ, maxZ: outerZ + t },
  { id: "south", minX: 0, maxX: classroom.maxX, minZ: outerZ, maxZ: outerZ + t },
  // The open door leaf, standing in 7.09 beside the opening.
  { id: "door-leaf", minX: doorMaxX - 0.02, maxX: doorMaxX + 0.04, minZ: roomSize.width - doorBetween.width, maxZ: roomSize.width },
];

/** Everything the player cannot walk through: walls, base cabinets and the desks. */
export function walkObstacles(room: LabRoom): Aabb[] {
  return [...wallBoxes, ...collisionBoxes(room), ...deskPlacements(room).map((d) => d.aabb)];
}

/** Orbit camera limits: either the aisle of 7.09 or the free space of 7.07 (cannot fly through walls). */
export function clampOrbit(x: number, y: number, z: number): [number, number, number] {
  const cl = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  const yy = cl(y, 0.35, 2.8);
  if (z < roomSize.width + 0.05) return [cl(x, 0.25, roomSize.length - 0.25), yy, cl(z, 0.7, roomSize.width - 0.7)];
  return [cl(x, 0.25, classroom.maxX - 0.25), yy, cl(z, classroom.minZ + 0.2, classroom.maxZ - 0.25)];
}
