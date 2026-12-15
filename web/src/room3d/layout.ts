// Geometry of the rack room 7.09 and the classroom 7.07 in metres. Pure numbers, no three.js: the
// scene, the walking (collisions) and the tests all read the same constants. Sources: a 3D scan
// (rooms +-0.2 m, furniture +-0.3 m read by eye). The desks themselves are in core/lab-707.ts.
// Axes: x = 0 is the window wall, x = 7.8 the corridor wall; z grows to the south (7.09 first, then
// 7.07); y up. Both rooms share the window and the corridor wall.

import type { LabRoom, Rack, RackSlot } from "../core/rack";

/** One rack unit. */
export const unitM = 0.04445;
/** Rack room 7.09. */
export const roomSize = { length: 7.8, width: 2.6, height: 3.2 };
/** Thickness of the wall between the two rooms (and of every outer wall). */
export const wallThickness = 0.2;
/** Classroom 7.07, behind the south wall of 7.09. */
export const classroom = { minX: 0, maxX: 7.8, minZ: 2.8, maxZ: 8.2, height: 3.2 };
/** Camera: eye height. */
export const eyeHeight = 1.6;
/** Vertical field of view of the camera (degrees); the same as in the reference photos. */
export const cameraFov = 74.5;

export interface Aabb {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Optional name for debugging and later "what did I hit". */
  id?: string;
}

// MARK: Doors and windows

/** The door between 7.09 and 7.07 (white frame); the open leaf stands in 7.09 beside the cabinets. */
export const doorBetween = { centerX: 6.6, width: 0.9, height: 2.1 };
/** Locked doors (solid, nothing behind them): 7.09 to the electro lab (north wall) and to the corridor (east wall). */
export const electroDoor = { centerX: 6.1, width: 0.8, height: 2.1 };
export const rackRoomCorridorDoor = { z: 1.4, width: 0.9, height: 2.1 };
/** Closed door of 7.07 to the corridor with a glazed part south of the leaf. */
export const classroomCorridorDoor = { z: 3.7, width: 0.9, height: 2.25, glassToZ: 4.75 };
/** Window openings in the west wall (z ranges); between them is bare concrete. */
export const windowY = { sill: 0.95, top: 3.1 };
export const rackRoomWindow: [number, number] = [0.75, 2.5];
export const classroomWindows: [number, number][] = [[3.5, 5.2], [6.1, 7.8]];
/** Plane of the windows, in the niche of the wall. */
export const windowX = -0.24;

/** A window opening: the post in it and the glazing of both parts, in metres along z and in height. */
export function windowParts([a, b]: [number, number]) {
  const post = a + (b - a) * 0.4;
  return {
    post,
    y0: windowY.sill + 0.1,
    y1: windowY.top - 0.06,
    /** The narrow part to the north opens, the wide one is fixed. */
    opening: [a + 0.07, post - 0.08] as [number, number],
    fixed: [post + 0.08, b - 0.07] as [number, number],
  };
}

export type RoomID = "7.07" | "7.09";
/** Light switches: the middle of the plate, `ry` = where it faces (0 = south), one or two rockers side by side. */
export const switches: { room: RoomID; x: number; y: number; z: number; ry: number; w: number; h: number; rockers: 1 | 2 }[] = [
  { room: "7.09", x: roomSize.length, y: 1.12, z: 2, ry: -Math.PI / 2, w: 0.075, h: 0.14, rockers: 1 },
  { room: "7.09", x: 6.052, y: 1.12, z: roomSize.width, ry: Math.PI, w: 0.08, h: 0.08, rockers: 1 },
  { room: "7.07", x: 5.95, y: 1.1, z: classroom.minZ, ry: 0, w: 0.15, h: 0.08, rockers: 2 },
  { room: "7.07", x: classroom.maxX, y: 1.15, z: 4.93, ry: -Math.PI / 2, w: 0.08, h: 0.15, rockers: 1 },
];

// MARK: Rack room furniture

/** Continuous white cabinets along both walls, the racks stand on them. */
export const counter = { height: 0.9, depth: 0.6, fromX: 0.3, northToX: 5.6, southToX: 6 };
/** Wall rack: 19" mounting width, the frame around it and the depth of the box. */
export const rackFrame = { mountWidth: 0.4826, outerWidth: 0.6, depth: 0.6, border: 0.05 };
/** Depth of a device in the rack (the front sits just behind the front plane of the rack). */
export const deviceDepth = 0.4;
/** Rack centres along x, by `Rack.order` (0 is by the window). */
const rackCenters: Record<Rack["wall"], number[]> = { north: [0.8, 2.9, 4.9], south: [1.6, 3.5, 5.3] };
export const rackX = (wall: Rack["wall"], order: number): number => rackCenters[wall][order];
/** Rods with hanging cables between the racks. */
export const rod = { y: 1.97, radius: 0.014, behindFront: 0.02 };
/** White shaft in the corner by the corridor. */
export const shaft: Aabb = { id: "shaft", minX: 7.4, maxX: 7.8, minZ: 0, maxZ: 0.6 };

// MARK: Classroom furniture

/** Double desk for two people (the teacher's desk has the same size). */
export const deskSize = { w: 1.6, d: 0.8, h: 0.74 };
/**
 * The black box with the 24-port panel in the middle of the desk edge opposite to the people. Local frame of the
 * desk (they sit at +z): `z` = the face with the ports, `back` = the plate behind the edge, `tilt` = the face leans
 * back so it can be read from above.
 */
export const deskPanel = { w: rackFrame.mountWidth, h: unitM - 0.001, boxW: 0.5, boxH: 0.058, z: -0.205, back: -0.435, tilt: 0.16 };
/** PC hanging under the desk top: size, distance from the middle of the desk and height of its bottom. */
export const pcSize = { w: 0.18, h: 0.4, d: 0.42 };
export const pcOffsetX = 0.62;
export const pcBottomY = 0.28;
export const monitorSize = { w: 0.55, h: 0.33, d: 0.035 };
/** The lit part of a monitor. */
export const pictureSize = { w: 0.53, h: 0.295 };
/** Monitors stand on both sides of the panel: distance from the middle of the desk, z of the foot (local frame). */
export const monitorOffsetX = { student: 0.5, teacher: 0.53 };
export const monitorZ = -0.17;
/** TV on the front (north) wall, whiteboard on the back (south) wall. */
export const tv = { x: 3.95, y: 1.5, w: 1.8, h: 1.1 };
/** The lit part of the TV: 16:9 like the screens of the PCs, `z` just in front of the dark glass. */
export const tvPicture = { w: tv.w - 0.07, h: ((tv.w - 0.07) * 9) / 16, y: tv.y + 0.02, z: classroom.minZ + 0.127 };
/** Camera on the front wall by the window: the joint it turns around. */
export const roomCamera = { x: 0.22, y: 2.53, z: classroom.minZ + 0.1 };
export const whiteboard = { x: 3.4, y: 1.55, w: 2.9, h: 1.2 };
export const sink: Aabb = { id: "sink", minX: 7.2, maxX: 7.8, minZ: 2.8, maxZ: 3.2 };

export interface SeatPlacement {
  deviceID?: string;
  /** Centre line of the seat (monitor, keyboard, chair). */
  x: number;
  /** Centre of the PC under the desk. */
  pcX: number;
  pcZ: number;
}

export interface DeskPlacement {
  id: string;
  boxID: string;
  teacher: boolean;
  /** Centre of the desk top. */
  x: number;
  z: number;
  /** The side where the people sit: +1 = south (students, facing the TV), -1 = north (the teacher). */
  facing: 1 | -1;
  aabb: Aabb;
  seats: SeatPlacement[];
}

/** Desk `i` has outlet group `i`. */
export function deskPlacements(room: Pick<LabRoom, "floorBoxes" | "desks">): DeskPlacement[] {
  return room.desks.map((desk, i) => {
    const facing = desk.rotation === 180 ? -1 : 1;
    const { w, d } = deskSize;
    return {
      id: desk.id,
      boxID: room.floorBoxes[i]?.id ?? "",
      teacher: facing === -1,
      x: desk.x,
      z: desk.z,
      facing,
      aabb: { id: desk.id, minX: desk.x - w / 2, maxX: desk.x + w / 2, minZ: desk.z - d / 2, maxZ: desk.z + d / 2 },
      seats: desk.seats.map((seat, n) => {
        const side = desk.seats.length === 1 ? 0 : n === 0 ? -1 : 1;
        // The teacher's monitor and PC are at the window end (the drawers are at the other one), the PC close to the chair.
        const x = desk.x + (side === 0 ? -monitorOffsetX.teacher : side * monitorOffsetX.student);
        return { ...seat, x, pcX: desk.x + (side || -1) * pcOffsetX, pcZ: desk.z + facing * (side === 0 ? 0.16 : -0.11) };
      }),
    };
  });
}

/** The PC of the teacher, shown on the TV; null when the project has none. */
export function teacherPC(room: LabRoom | undefined): string | null {
  const desk = room && deskPlacements(room).find((d) => d.teacher);
  return desk?.seats.find((seat) => seat.deviceID)?.deviceID ?? null;
}

/** Where the camera starts: in 7.07 by the corridor door, looking west over the classroom. */
export const startPose = { x: 6.5, z: 3.8, yaw: Math.PI / 2, pitch: 0 };

// MARK: Racks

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
  /** Y of the bottom of the rack frame (top of the cabinets). */
  bottomY: number;
  /** Outer height of the rack frame. */
  outerHeight: number;
  /** Footprint of the rack. */
  base: Aabb;
}

export function rackPlacement(rack: Pick<Rack, "id" | "wall" | "order" | "heightU">): RackPlacement {
  const north = rack.wall === "north";
  const centerX = rackX(rack.wall, rack.order);
  const frontZ = north ? rackFrame.depth : roomSize.width - rackFrame.depth;
  return {
    id: rack.id,
    wall: rack.wall,
    order: rack.order,
    heightU: rack.heightU,
    centerX,
    frontZ,
    facing: north ? 1 : -1,
    bottomY: counter.height,
    outerHeight: rack.heightU * unitM + 2 * rackFrame.border,
    base: {
      id: rack.id,
      minX: centerX - rackFrame.outerWidth / 2,
      maxX: centerX + rackFrame.outerWidth / 2,
      minZ: north ? 0 : frontZ,
      maxZ: north ? frontZ : roomSize.width,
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

// MARK: Collisions

/** Floor rectangle of 7.09 (inside the walls). */
export const roomBounds: Aabb = { minX: 0, maxX: roomSize.length, minZ: 0, maxZ: roomSize.width };

/** Solid things of 7.09: the two rows of cabinets (the racks stand on them), the shaft. */
export const rackRoomBoxes: Aabb[] = [
  { id: "counter-north", minX: counter.fromX, maxX: counter.northToX, minZ: 0, maxZ: counter.depth },
  { id: "counter-south", minX: counter.fromX, maxX: counter.southToX, minZ: roomSize.width - counter.depth, maxZ: roomSize.width },
  shaft,
];

const t = wallThickness;
const doorMinX = doorBetween.centerX - doorBetween.width / 2;
const doorMaxX = doorBetween.centerX + doorBetween.width / 2;
/**
 * The leaf of the door between the rooms. It turns by 90 degrees around `hinge` (x, z): open it stands in 7.09 beside
 * the cabinets, closed it fills the frame. `gap` under it lets the cables on the floor through.
 */
export const doorLeaf = { hinge: { x: 6.145, z: 2.625 }, fromHinge: 0.026, width: 0.858, front: 0.035, back: -0.005, gap: 0.014 };
export type DoorState = "open" | "closed" | "moving";
const leafEnd = doorLeaf.fromHinge + doorLeaf.width;
/** What the leaf blocks. While it moves, everything it passes over: the player is never in there (see fixtures.ts). */
export const doorBoxes: Record<DoorState, Aabb> = {
  open: { id: "door-leaf", minX: doorMinX - 0.04, maxX: doorMinX, minZ: doorLeaf.hinge.z - leafEnd, maxZ: roomSize.width },
  closed: { id: "door-leaf", minX: doorMinX, maxX: doorMaxX, minZ: doorLeaf.hinge.z - doorLeaf.front, maxZ: doorLeaf.hinge.z - doorLeaf.back },
  moving: { id: "door-leaf", minX: doorMinX - 0.04, maxX: doorMaxX, minZ: doorLeaf.hinge.z - leafEnd, maxZ: doorLeaf.hinge.z - doorLeaf.back },
};
/** Walls as thick boxes, so the player cannot stand in them; the door between the rooms is the only gap (its leaf: `doorBoxes`). */
export const wallBoxes: Aabb[] = [
  { id: "west", minX: -t, maxX: 0, minZ: -t, maxZ: classroom.maxZ + t },
  { id: "north", minX: 0, maxX: roomSize.length, minZ: -t, maxZ: 0 },
  { id: "between-w", minX: 0, maxX: doorMinX, minZ: roomSize.width, maxZ: classroom.minZ },
  { id: "between-e", minX: doorMaxX, maxX: roomSize.length, minZ: roomSize.width, maxZ: classroom.minZ },
  { id: "south", minX: 0, maxX: classroom.maxX, minZ: classroom.maxZ, maxZ: classroom.maxZ + t },
  { id: "east", minX: classroom.maxX, maxX: classroom.maxX + t, minZ: -t, maxZ: classroom.maxZ + t },
];

/** Everything the player cannot walk through: walls, cabinets, the sink and the desks (chairs do not block). */
export function walkObstacles(room: LabRoom, door: DoorState = "open"): Aabb[] {
  return [...wallBoxes, ...rackRoomBoxes, doorBoxes[door], sink, ...deskPlacements(room).map((d) => d.aabb)];
}

/** Orbit camera limits: either the aisle of 7.09 or the free space of 7.07 (cannot fly through walls). */
export function clampOrbit(x: number, y: number, z: number): [number, number, number] {
  const cl = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  const xx = cl(x, 0.25, roomSize.length - 0.25);
  const yy = cl(y, 0.35, 2.7);
  // Between the rooms: whichever side of the middle of the wall the point is on.
  if (z < (roomSize.width + classroom.minZ) / 2) return [xx, yy, cl(z, counter.depth + 0.1, roomSize.width - counter.depth - 0.1)];
  return [xx, yy, cl(z, classroom.minZ + 0.2, classroom.maxZ - 0.25)];
}
