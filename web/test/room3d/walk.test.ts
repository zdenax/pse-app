import { Catalog } from "../../src/core/catalog";
import { loadLab707 } from "../../src/core/lab-707";
import { ProjectStore } from "../../src/core/store";
import {
  classroom,
  clampOrbit,
  deskPlacements,
  deskSize,
  doorBetween,
  floorBoxPosition,
  floorBoxSize,
  roomSize,
  startPose,
  wallBoxes,
  walkObstacles,
  type Aabb,
} from "../../src/room3d/layout";
import { blocked, maxStep, moveWithCollision, noKeys, walkDelta, walkKeyOf, walkSpeed, runSpeed, walkStep } from "../../src/room3d/walk";
import { layoutFace } from "../../src/room3d/device-face";

const store = new ProjectStore(new Catalog());
const room = loadLab707(store);
const obstacles = walkObstacles(room);
const overlap = (a: Aabb, b: Aabb) => a.minX < b.maxX && b.minX < a.maxX && a.minZ < b.maxZ && b.minZ < a.maxZ;

describe("walk step (pure)", () => {
  const dt = 0.05;
  test("W moves along the view direction: yaw 0 looks to -z, yaw PI to +z", () => {
    const a = walkDelta({ ...noKeys, forward: true }, 0, dt);
    expect(a.x).toBeCloseTo(0);
    expect(a.z).toBeCloseTo(-walkSpeed * dt);
    const b = walkDelta({ ...noKeys, forward: true }, Math.PI, dt);
    expect(b.z).toBeCloseTo(walkSpeed * dt);
  });

  test("D is to the right of the view, A to the left, S backwards", () => {
    expect(walkDelta({ ...noKeys, right: true }, 0, dt).x).toBeGreaterThan(0);
    expect(walkDelta({ ...noKeys, left: true }, 0, dt).x).toBeLessThan(0);
    expect(walkDelta({ ...noKeys, back: true }, 0, dt).z).toBeGreaterThan(0);
  });

  test("diagonal is not faster, Shift runs, dt is capped", () => {
    const d = walkDelta({ ...noKeys, forward: true, right: true }, 0.7, dt);
    expect(Math.hypot(d.x, d.z)).toBeCloseTo(walkSpeed * dt);
    const r = walkDelta({ ...noKeys, forward: true, run: true }, 0, dt);
    expect(Math.hypot(r.x, r.z)).toBeCloseTo(runSpeed * dt);
    expect(Math.hypot(...Object.values(walkDelta({ ...noKeys, forward: true }, 0, 5)))).toBeCloseTo(walkSpeed * maxStep);
    expect(walkDelta(noKeys, 1, dt)).toEqual({ x: 0, z: 0 });
  });

  test("walkStep without obstacles = position + delta; key codes", () => {
    const p = walkStep({ x: 3, z: 3 }, { ...noKeys, forward: true }, 0, dt, []);
    expect(p).toEqual({ x: 3 + 0, z: 3 - walkSpeed * dt });
    expect(walkKeyOf("KeyW")).toBe("forward");
    expect(walkKeyOf("ShiftLeft")).toBe("run");
    expect(walkKeyOf("KeyQ")).toBeNull();
  });
});

describe("collisions", () => {
  test("moving into a wall slides along it", () => {
    const wall: Aabb[] = [{ minX: 5, maxX: 6, minZ: 0, maxZ: 10 }];
    const start = { x: 4.7, z: 5 }; // 0.05 from the player's edge
    const p = moveWithCollision(start, 0.1, 0.1, wall);
    expect(p.x).toBe(start.x); // stopped by the wall
    expect(p.z).toBeCloseTo(5.1); // slid along it
    expect(moveWithCollision(start, 0.1, 0, wall)).toEqual(start);
  });

  test("walking at the north wall in 7.09 stops, sliding along x continues", () => {
    let p = { x: 3, z: 1.2 };
    for (let i = 0; i < 200; i++) p = walkStep(p, { ...noKeys, forward: true, right: true }, 0, 0.05, obstacles);
    expect(blocked(p, obstacles)).toBe(false);
    expect(p.z).toBeGreaterThan(0);
    expect(p.x).toBeGreaterThan(3.5); // slid
  });

  test("cannot walk through a rack cabinet or a desk", () => {
    // From the aisle straight at the cabinet of IDF70.6 (north wall, x = 1.3).
    let p = { x: 1.3, z: 1.2 };
    for (let i = 0; i < 100; i++) p = walkStep(p, { ...noKeys, forward: true }, 0, 0.05, obstacles);
    expect(p.z).toBeGreaterThanOrEqual(0.55 + 0.25 - 1e-9);
    // At a desk of 7.07 from the aisle between the rows.
    const desk = deskPlacements(room)[0];
    let q = { x: desk.x, z: desk.aabb.minZ - 0.8 };
    for (let i = 0; i < 100; i++) q = walkStep(q, { ...noKeys, forward: true }, Math.PI, 0.05, obstacles);
    expect(q.z).toBeLessThanOrEqual(desk.aabb.minZ - 0.25 + 1e-9);
  });

  test("the door between 7.09 and 7.07 can be walked through (and the wall beside it cannot)", () => {
    let p = { x: doorBetween.centerX, z: 1.5 };
    for (let i = 0; i < 40; i++) p = walkStep(p, { ...noKeys, forward: true }, Math.PI, 0.05, obstacles);
    expect(p.z).toBeGreaterThan(classroom.minZ + 0.5);
    let q = { x: 3, z: 1.5 }; // far from the door
    for (let i = 0; i < 100; i++) q = walkStep(q, { ...noKeys, forward: true }, Math.PI, 0.05, obstacles);
    expect(q.z).toBeLessThan(roomSize.width);
  });

  test("a fast run cannot tunnel through a wall", () => {
    let p = { x: 3, z: 1.2 };
    for (let i = 0; i < 300; i++) p = walkStep(p, { ...noKeys, forward: true, run: true }, 0, 1, obstacles);
    expect(p.z).toBeGreaterThan(0);
  });

  test("the start pose is free, in the aisle of 7.09", () => {
    expect(blocked(startPose, obstacles)).toBe(false);
    expect(startPose.z).toBeLessThan(roomSize.width);
  });

  test("orbit limits keep the camera in a room", () => {
    const [, , z1] = clampOrbit(3, 1, 2.0);
    expect(z1).toBeLessThanOrEqual(roomSize.width - 0.7);
    const [x2, , z2] = clampOrbit(99, 1, 99);
    expect(x2).toBeLessThan(classroom.maxX);
    expect(z2).toBeLessThan(classroom.maxZ);
  });
});

describe("classroom 7.07 layout", () => {
  const desks = deskPlacements(room);

  test("14 desks, 2 per floor box, 7 boxes in 2 rows (4 + 3)", () => {
    expect(desks).toHaveLength(14);
    expect(room.floorBoxes).toHaveLength(7);
    for (const box of room.floorBoxes) expect(desks.filter((d) => d.boxID === box.id)).toHaveLength(2);
    const boxes = room.floorBoxes.map((_, i) => floorBoxPosition(i));
    expect(boxes.filter((b) => b.row === 0)).toHaveLength(4);
    expect(boxes.filter((b) => b.row === 1)).toHaveLength(3);
    expect(Math.max(...boxes.filter((b) => b.row === 0).map((b) => b.z))).toBeLessThan(Math.min(...boxes.filter((b) => b.row === 1).map((b) => b.z)));
    expect(desks.every((d) => d.deviceID)).toBe(true);
  });

  test("desks and floor boxes lie inside 7.07 and nothing overlaps", () => {
    for (const d of desks) {
      expect(d.aabb.minX).toBeGreaterThanOrEqual(classroom.minX);
      expect(d.aabb.maxX).toBeLessThanOrEqual(classroom.maxX);
      expect(d.aabb.minZ).toBeGreaterThanOrEqual(classroom.minZ);
      expect(d.aabb.maxZ).toBeLessThanOrEqual(classroom.maxZ);
      expect(d.aabb.maxX - d.aabb.minX).toBeCloseTo(deskSize.w);
    }
    for (const a of desks) for (const b of desks) if (a !== b) expect(overlap(a.aabb, b.aabb)).toBe(false);
    const boxAabb = (i: number): Aabb => {
      const c = floorBoxPosition(i);
      return { minX: c.x - floorBoxSize.w / 2, maxX: c.x + floorBoxSize.w / 2, minZ: c.z - floorBoxSize.d / 2, maxZ: c.z + floorBoxSize.d / 2 };
    };
    const boxes = room.floorBoxes.map((_, i) => boxAabb(i));
    for (const a of boxes) for (const b of boxes) if (a !== b) expect(overlap(a, b)).toBe(false);
    for (const a of boxes) for (const d of desks) expect(overlap(a, d.aabb)).toBe(false);
    for (const d of desks) for (const w of wallBoxes) expect(overlap(d.aabb, w)).toBe(false);
  });

  test("the two desks of a box face each other, the aisle between rows is walkable", () => {
    const [a, b] = desks;
    expect(a.facing).toBe(-1);
    expect(b.facing).toBe(1);
    const row0 = Math.max(...desks.filter((d) => d.boxID <= "PK4").map((d) => d.aabb.maxZ));
    const row1 = Math.min(...desks.filter((d) => d.boxID > "PK4").map((d) => d.aabb.minZ));
    expect(row1 - row0).toBeGreaterThan(1);
  });
});

describe("patch panel face", () => {
  test("each front port carries its number 1..24", () => {
    const pp = store.project.devices.find((d) => d.hostname === "IDF70.1-PP")!;
    const ports = layoutFace(pp).ports;
    expect(ports.map((p) => p.number)).toEqual(Array.from({ length: 24 }, (_, i) => String(i + 1)));
  });
});
