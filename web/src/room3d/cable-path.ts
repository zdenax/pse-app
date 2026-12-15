// Where a cable runs between two connectors, and where a ray meets the front of a rack. Pure
// numbers (metres, axes of layout.ts); every position comes from the layout or from the anchors.
//
// In a rack a cable leaves the port forward, runs to the side of the rack and up or down along it, so
// it never crosses a device. Between racks it goes over the rod above them. In the classroom a cord
// within one panel of a desk is a loop on the desk; everything else goes over the edge of the desk
// to the floor and passes to the other room through the door.

import { classroom, deskSize, doorBetween, rackFrame, rod, roomSize, slotExtent, topOfUnits, unitM, type DeskPlacement, type RackPlacement } from "./layout";

export type Vec = [number, number, number];

/** One end of a cable: in a rack, on the panel of a desk, or near the floor (the player's hand). */
export interface Anchor {
  pos: Vec;
  /** Unit vector out of the connector. */
  normal: Vec;
  rack?: RackPlacement;
  desk?: Pick<DeskPlacement, "id" | "x" | "z" | "facing">;
}

/** A stable number of the link id: the same cable keeps its colour and its lane. */
export function hashOf(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
}

const add = (a: Vec, n: Vec, k: number): Vec => [a[0] + n[0] * k, a[1] + n[1] * k, a[2] + n[2] * k];
const mix = (a: Vec, b: Vec, t: number): Vec => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const dist = (a: Vec, b: Vec): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Cables lie this high above the floor. */
const floorY = 0.008;
const inClassroom = (p: Vec): boolean => p[2] > roomSize.width;

/** A hanging piece between two points: a parabola `depth` deep (without its end points). */
function sag(a: Vec, b: Vec, depth: number): Vec[] {
  return [0.2, 0.35, 0.5, 0.65, 0.8].map((t) => add(mix(a, b, t), [0, -1, 0], depth * 4 * t * (1 - t)));
}

/** The lane of a cable: neighbours get different ones, so they do not run through each other. */
interface Lane {
  /** Distance in front of the faces. */
  out: number;
  /** Distance of the vertical part from the middle of the rack (beside the devices, within the frame). */
  side: number;
  /** Small offset on the rod, on the floor and in the door. */
  shift: number;
}
function lane(seed: number): Lane {
  const a = (seed % 11) / 10;
  const b = (Math.floor(seed / 11) % 7) / 6;
  return { out: 0.028 + 0.022 * b, side: rackFrame.mountWidth / 2 + 0.008 + 0.045 * a, shift: (a - 0.5) * 0.12 };
}

const sidePoint = (p: RackPlacement, side: number, y: number, l: Lane): Vec => [p.centerX + side * l.side, y, p.frontZ + p.facing * l.out];

/** From the port to the side of the rack, at the height of the port. */
const toSide = (a: Anchor, p: RackPlacement, side: number, l: Lane): Vec[] => {
  const out = add(a.pos, a.normal, l.out);
  const end = sidePoint(p, side, a.pos[1] - 0.004, l);
  return [a.pos, out, ...sag(out, end, 0.01), end];
};

/** Above the rack, on the rod. */
const onRod = (p: RackPlacement, side: number, l: Lane): Vec => [
  p.centerX + side * l.side,
  rod.y + rod.radius + 0.004,
  p.frontZ + p.facing * -rod.behindFront,
];

/** From the side of the rack down in front of its base cabinet to the floor. */
const toFloor = (p: RackPlacement, side: number, l: Lane): Vec[] => {
  const z = (p.facing === 1 ? p.base.maxZ : p.base.minZ) + p.facing * 0.02;
  const x = p.centerX + side * l.side;
  return [[x, p.bottomY + 0.03, p.frontZ + p.facing * l.out], [x, p.bottomY + 0.02, z], [x, floorY, z]];
};

/** Cables lie this high on a desk. */
const onDeskY = deskSize.h + 0.004;

/** From an end outside the racks down to the floor; `toward` is the place the cable continues to. */
function dropToFloor(a: Anchor, toward: Vec, l: Lane): Vec[] {
  if (a.desk) {
    // Over the desk between the monitors and the keyboards, then over its side edge.
    const { x, z, facing } = a.desk;
    const side = Math.sign(toward[0] - x) || 1;
    const lineZ = z - facing * (0.01 + l.shift * 0.5);
    const edge = x + side * (deskSize.w / 2 + 0.015);
    return [a.pos, add(a.pos, a.normal, 0.04), [a.pos[0] + side * 0.05, onDeskY, lineZ], [edge - side * 0.03, onDeskY, lineZ], [edge, onDeskY - 0.03, lineZ], [edge, floorY, lineZ]];
  }
  const out = add(a.pos, a.normal, 0.035);
  const flat = Math.hypot(toward[0] - out[0], toward[2] - out[2]) || 1;
  const step = Math.min(0.12, flat / 3) / flat;
  return [a.pos, out, [out[0] + (toward[0] - out[0]) * step, floorY, out[2] + (toward[2] - out[2]) * step]];
}

/** A cord between two ports of one desk panel: a loop lying on the desk in front of it, the longer the further apart. */
function deskLoop(a: Anchor, b: Anchor, facing: 1 | -1, l: Lane): Vec[] {
  const [pa, pb] = [add(a.pos, a.normal, 0.034), add(b.pos, b.normal, 0.034)];
  const reach = facing * Math.min(0.2, 0.06 + 0.35 * dist(pa, pb) + l.shift * 0.25);
  const y = onDeskY + (l.out - 0.028) * 0.3;
  const at = (t: number, k: number): Vec => [pa[0] + (pb[0] - pa[0]) * t, y, pa[2] + reach * k];
  return [a.pos, pa, at(0.08, 0.5), at(0.28, 0.9), at(0.5, 1), at(0.72, 0.9), at(0.92, 0.5), pb, b.pos];
}

/** The points on the floor of the open door, when the two places are in different rooms. */
function throughDoor(from: Vec, to: Vec, l: Lane): Vec[] {
  if (inClassroom(from) === inClassroom(to)) return [];
  const x = doorBetween.centerX + l.shift * 4;
  const points: Vec[] = [[x, floorY, roomSize.width - 0.15], [x, floorY, classroom.minZ + 0.15]];
  return inClassroom(from) ? points.reverse() : points;
}

/** The way of the cable as a polyline; the first and the last point are the connectors. */
export function cablePath(a: Anchor, b: Anchor, seed: number): Vec[] {
  const l = lane(seed);
  if (a.rack && b.rack) return clean(inRacks(a, a.rack, b, b.rack, seed, l));
  if (a.desk && a.desk.id === b.desk?.id) return clean(deskLoop(a, b, a.desk.facing, l));
  if (b.rack) return cablePath(b, a, seed).reverse();
  if (a.rack) {
    const side = Math.sign(b.pos[0] - a.rack.centerX) || 1;
    const down = toFloor(a.rack, side, l);
    const foot = down[down.length - 1];
    const door = throughDoor(foot, b.pos, l);
    return clean([...toSide(a, a.rack, side, l), ...down, ...door, ...dropToFloor(b, door[door.length - 1] ?? foot, l).reverse()]);
  }
  const door = throughDoor(a.pos, b.pos, l);
  const start = dropToFloor(a, door[0] ?? b.pos, l);
  const end = dropToFloor(b, door[door.length - 1] ?? a.pos, l).reverse();
  if (door.length > 0) return clean([...start, ...door, ...end]);
  // A slight bow on the floor: a cable is never pulled straight.
  const [p, q] = [start[start.length - 1], end[0]];
  const bow: Vec = add(mix(p, q, 0.5), [q[2] - p[2], 0, p[0] - q[0]], 0.12 + l.shift);
  return clean([...start, bow, ...end]);
}

function inRacks(a: Anchor, p: RackPlacement, b: Anchor, q: RackPlacement, seed: number, l: Lane): Vec[] {
  if (p.id === q.id) {
    const [pa, pb] = [add(a.pos, a.normal, l.out), add(b.pos, b.normal, l.out)];
    if (Math.abs(a.pos[1] - b.pos[1]) < unitM * 2.5) {
      return [a.pos, pa, ...sag(pa, pb, 0.02 + 0.12 * dist(pa, pb)), pb, b.pos];
    }
    const side = Math.sign(a.pos[0] + b.pos[0] - 2 * p.centerX) || 1;
    return [...toSide(a, p, side, l), ...toSide(b, p, side, l).reverse()];
  }
  const toward = Math.sign(q.centerX - p.centerX);
  const sideA = toward || (seed % 2 ? 1 : -1);
  const sideB = toward ? -toward : sideA;
  const [ra, rb] = [onRod(p, sideA, l), onRod(q, sideB, l)];
  // Along one wall the cable lies on the rod; across the aisle it hangs between the two.
  const between = p.facing === q.facing ? [] : sag(ra, rb, 0.06);
  return [
    ...toSide(a, p, sideA, l), sidePoint(p, sideA, rod.y - 0.12, l), ra,
    ...between,
    rb, sidePoint(q, sideB, rod.y - 0.12, l), ...toSide(b, q, sideB, l).reverse(),
  ];
}

/** Drops points closer than 1 mm: a curve through doubled points has no direction there. */
function clean(points: Vec[]): Vec[] {
  return points.filter((p, i) => i === 0 || dist(p, points[i - 1]) > 0.001);
}

/** Replaces sharp corners by arcs (radius up to `r`), for a smooth tube. The ends stay where they are. */
export function roundCorners(points: Vec[], r = 0.04): Vec[] {
  const result: Vec[] = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const [p, c, n] = [points[i - 1], points[i], points[i + 1]];
    const [dp, dn] = [dist(p, c), dist(c, n)];
    const from = mix(c, p, Math.min(r, dp * 0.45) / dp);
    const to = mix(c, n, Math.min(r, dn * 0.45) / dn);
    for (const t of [0, 0.33, 0.67, 1]) result.push(mix(mix(from, c, t), mix(c, to, t), t));
  }
  result.push(points[points.length - 1]);
  return clean(result);
}

/** A started cable: from its port to the player's hand, or to the aimed port. */
export function livePath(a: Anchor, hand: Vec, seed: number): Vec[] {
  if (inClassroom(a.pos) === inClassroom(hand) && dist(a.pos, hand) < 1.6) {
    const out = add(a.pos, a.normal, lane(seed).out);
    return clean([a.pos, out, ...sag(out, hand, 0.04 + 0.1 * dist(out, hand)), hand]);
  }
  return cablePath(a, { pos: hand, normal: [0, 0, 0] }, seed);
}

// MARK: Rack under the ray

export interface RackAim {
  rackID: string;
  /** Height of the hit in units from the top edge of unit 1; negative above it. */
  at: number;
  distance: number;
  point: Vec;
}

/** Height above a rack that still counts as "its top" when aiming. */
const topReach = 0.35;

/** The nearest rack front (or the space just above a rack) the ray enters from the aisle. */
export function rackAim(origin: Vec, dir: Vec, racks: RackPlacement[], far = Infinity): RackAim | null {
  let best: RackAim | null = null;
  for (const p of racks) {
    if (dir[2] * p.facing >= -1e-6) continue; // looking at the back
    const distance = (p.frontZ - origin[2]) / dir[2];
    if (distance <= 0 || distance > far || (best && distance >= best.distance)) continue;
    const point = add(origin, dir, distance);
    const outerTop = p.bottomY + p.outerHeight;
    if (Math.abs(point[0] - p.centerX) > rackFrame.outerWidth / 2 || point[1] < p.bottomY || point[1] > outerTop + topReach) continue;
    best = { rackID: p.id, at: point[1] > outerTop ? -1 : Math.max(0, (topOfUnits(p) - point[1]) / unitM), distance, point };
  }
  return best;
}

/** Vertical extent of a device lying on top of the rack above `below` units of other devices. */
export function topExtent(p: RackPlacement, below: number, sizeU: number): { bottom: number; top: number; centerY: number } {
  const { top, bottom } = slotExtent(p, { u: 1 }, sizeU);
  const lift = p.bottomY + p.outerHeight + below * unitM + 0.001 - bottom;
  return { bottom: bottom + lift, top: top + lift, centerY: (top + bottom) / 2 + lift };
}
