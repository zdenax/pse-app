// Geometry of the rack room 7.09 in metres. Pure numbers, no three.js: the scene, the tests and the
// future walking (phase 2: collisions) all read the same constants.
// Axes: x along the room (window at x = 0, door at x = length), z across (north wall z = 0,
// south wall z = width), y up. The aisle runs along x between the two rows of cabinets.

import type { LabRoom, Rack, RackSlot } from "../core/rack";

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
/** Camera: eye height and where it starts. */
export const eyeHeight = 1.65;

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

/** Obstacles for the walking of phase 2: every base cabinet (it carries the rack above it). */
export function collisionBoxes(room: LabRoom): Aabb[] {
  return rackPlacements(room).map((p) => p.base);
}
