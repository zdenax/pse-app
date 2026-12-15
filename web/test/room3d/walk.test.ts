import { Catalog } from "../../src/core/catalog";
import { loadLab707 } from "../../src/core/lab-707";
import { ProjectStore } from "../../src/core/store";
import {
  classroom,
  clampOrbit,
  counter,
  deskPlacements,
  deskSize,
  doorBetween,
  doorBoxes,
  electroDoor,
  deskPanel,
  monitorSize,
  rackPlacements,
  rackRoomCorridorDoor,
  roomSize,
  sink,
  startPose,
  wallBoxes,
  walkObstacles,
  type Aabb,
} from "../../src/room3d/layout";
import { blocked, maxStep, moveWithCollision, noKeys, walkDelta, walkKeyOf, walkSpeed, runSpeed, walkStep, zoomFov } from "../../src/room3d/walk";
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
    let p = { x: 3, z: 1.3 };
    for (let i = 0; i < 200; i++) p = walkStep(p, { ...noKeys, forward: true, right: true }, 0, 0.05, obstacles);
    expect(blocked(p, obstacles)).toBe(false);
    expect(p.z).toBeGreaterThan(0);
    expect(p.x).toBeGreaterThan(3.5); // slid
  });

  test("cannot walk through the cabinets or a desk", () => {
    let p = { x: 2, z: 1.3 };
    for (let i = 0; i < 100; i++) p = walkStep(p, { ...noKeys, forward: true }, 0, 0.05, obstacles);
    expect(p.z).toBeGreaterThanOrEqual(counter.depth + 0.25 - 1e-9);
    // From the TV wall straight at the middle desk of the front row.
    const desk = deskPlacements(room).find((d) => d.id === "S2")!;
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

  test("the closed door is a wall from both sides, also for a run; nobody can step into a moving one", () => {
    for (const state of ["closed", "moving"] as const) {
      const boxes = walkObstacles(room, state);
      for (const [z, yaw] of [[1.2, Math.PI], [3.6, 0]]) {
        for (const x of [doorBetween.centerX - 0.15, doorBetween.centerX + 0.15]) {
          let p = { x, z };
          for (let i = 0; i < 100; i++) p = walkStep(p, { ...noKeys, forward: true, run: true }, yaw, 0.05, boxes);
          expect(p.z < roomSize.width).toBe(z < roomSize.width);
          expect(blocked(p, [doorBoxes.moving])).toBe(state === "closed" && z < roomSize.width);
        }
      }
    }
  });

  test("a fast run cannot tunnel through a wall", () => {
    let p = { x: 3, z: 1.2 };
    for (let i = 0; i < 300; i++) p = walkStep(p, { ...noKeys, forward: true, run: true }, 0, 1, obstacles);
    expect(p.z).toBeGreaterThan(0);
  });

  test("the doors to the corridor and to the electro lab are closed", () => {
    let p = { x: 6.9, z: rackRoomCorridorDoor.z };
    for (let i = 0; i < 60; i++) p = walkStep(p, { ...noKeys, forward: true }, -Math.PI / 2, 0.05, obstacles); // to the east
    expect(p.x).toBeLessThan(roomSize.length);
    let q = { x: electroDoor.centerX, z: 1.2 };
    for (let i = 0; i < 60; i++) q = walkStep(q, { ...noKeys, forward: true }, 0, 0.05, obstacles); // to the north
    expect(q.z).toBeGreaterThan(0);
  });

  test("the start is free, in 7.07 by the corridor, looking at the windows", () => {
    expect(blocked(startPose, obstacles)).toBe(false);
    expect(startPose.z).toBeGreaterThan(classroom.minZ);
    expect(startPose.x).toBeGreaterThan(classroom.maxX - 2);
    expect(walkDelta({ ...noKeys, forward: true }, startPose.yaw, 0.05).x).toBeLessThan(0);
  });

  test("orbit limits keep the camera in one of the two rooms", () => {
    const [, , z1] = clampOrbit(3, 1, 2.4);
    expect(z1).toBeLessThanOrEqual(roomSize.width - counter.depth);
    const [x2, y2, z2] = clampOrbit(99, 99, 99);
    expect(x2).toBeLessThan(classroom.maxX);
    expect(y2).toBeLessThan(classroom.height);
    expect(z2).toBeLessThan(classroom.maxZ);
    expect(clampOrbit(3, 1, 2.75)[2]).toBeGreaterThan(classroom.minZ);
    expect(clampOrbit(3, 1, -5)[2]).toBeGreaterThan(0);
  });
});

describe("everything is reachable on foot", () => {
  const step = 0.1;
  const key = (i: number, j: number) => `${i},${j}`;
  const reached = new Set<string>();
  const queue: [number, number][] = [[Math.round(startPose.x / step), Math.round(startPose.z / step)]];
  while (queue.length) {
    const [i, j] = queue.pop()!;
    if (reached.has(key(i, j)) || blocked({ x: i * step, z: j * step }, obstacles)) continue;
    reached.add(key(i, j));
    queue.push([i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]);
  }
  /** Some reached spot at most `far` from the point. */
  const near = (x: number, z: number, far: number) => [...reached].some((k) => {
    const [i, j] = k.split(",").map(Number);
    return Math.hypot(i * step - x, j * step - z) <= far;
  });

  test("the flood fill stays inside the two rooms", () => {
    expect(reached.size).toBeGreaterThan(500);
    for (const k of reached) {
      const [i, j] = k.split(",").map(Number);
      expect(i * step).toBeGreaterThan(0);
      expect(i * step).toBeLessThan(classroom.maxX);
      expect(j * step).toBeGreaterThan(0);
      expect(j * step).toBeLessThan(classroom.maxZ);
    }
  });

  test("the front of every rack, every seat and the sink", () => {
    for (const r of rackPlacements(room)) expect(near(r.centerX, r.frontZ + r.facing * 0.4, 0.25)).toBe(true);
    for (const d of deskPlacements(room)) {
      for (const seat of d.seats) expect(near(seat.x, d.z + d.facing * (deskSize.d / 2 + 0.35), 0.25)).toBe(true);
      // The floor box at the north edge; the teacher's desk stands right in front of S1 (as in reality), so PK2 is reached from the aisle.
      expect(near(d.x, d.aabb.minZ - 0.35, d.id === "S1" ? 1.2 : 0.3)).toBe(true);
    }
    expect(near((sink.minX + sink.maxX) / 2, sink.maxZ + 0.35, 0.3)).toBe(true);
  });
});

describe("classroom 7.07 layout", () => {
  const desks = deskPlacements(room);
  const students = desks.filter((d) => !d.teacher);

  test("teacher's desk with 1 PC and two rows of 3 double desks, from the windows to the corridor", () => {
    expect(desks.map((d) => d.id)).toEqual(["K1", "S1", "S2", "S3", "S4", "S5", "S6"]);
    expect(desks.map((d) => d.boxID)).toEqual(["PK1", "PK2", "PK3", "PK4", "PK5", "PK6", "PK7"]);
    expect(desks.map((d) => d.seats.length)).toEqual([1, 2, 2, 2, 2, 2, 2]);
    for (const row of [students.slice(0, 3), students.slice(3)]) {
      expect(new Set(row.map((d) => d.z)).size).toBe(1);
      expect(row[0].x).toBeLessThan(row[1].x);
      expect(row[1].x).toBeLessThan(row[2].x);
    }
    expect(students[3].z).toBeGreaterThan(students[0].z);
    expect(desks[0].z).toBeLessThan(students[0].z);
    expect(desks[0].x).toBeLessThan(classroom.maxX / 2);
  });

  test("students face the TV (sit on the south side), the teacher faces them", () => {
    expect(students.every((d) => d.facing === 1)).toBe(true);
    expect(desks[0].facing).toBe(-1);
  });

  test("seats: own PC, within the desk, not overlapping", () => {
    expect(new Set(desks.flatMap((d) => d.seats.map((s) => s.deviceID))).size).toBe(13);
    for (const d of desks) {
      for (const s of d.seats) {
        for (const x of [s.x, s.pcX]) {
          expect(x).toBeGreaterThan(d.aabb.minX + 0.1);
          expect(x).toBeLessThan(d.aabb.maxX - 0.1);
        }
      }
      if (d.seats.length === 2) expect(d.seats[1].x - d.seats[0].x).toBeGreaterThan(0.6);
    }
  });

  test("furniture lies inside 7.07 and nothing overlaps", () => {
    const furniture = [...desks.map((d) => d.aabb), sink];
    for (const f of furniture) {
      expect(f.minX).toBeGreaterThanOrEqual(classroom.minX);
      expect(f.maxX).toBeLessThanOrEqual(classroom.maxX);
      expect(f.minZ).toBeGreaterThanOrEqual(classroom.minZ);
      expect(f.maxZ).toBeLessThanOrEqual(classroom.maxZ);
      for (const g of furniture) if (f !== g) expect(overlap(f, g)).toBe(false);
      for (const w of wallBoxes) expect(overlap(f, w)).toBe(false);
    }
  });

  test("the panel box stands at the edge away from the people, the monitors beside it do not hide its ports", () => {
    expect(deskPanel.back).toBeLessThan(-deskSize.d / 2); // its back plate is behind the edge
    expect(deskPanel.z).toBeGreaterThan(-deskSize.d / 2);
    for (const d of desks) {
      // The sockets take 7...93 % of the panel width (device-face.ts).
      for (const seat of d.seats) expect(Math.abs(seat.x - d.x) - monitorSize.w / 2).toBeGreaterThan(deskPanel.w * 0.43);
    }
  });
});

describe("patch panel face", () => {
  test("each front port carries its number 1..24", () => {
    const pp = store.project.devices.find((d) => d.hostname === "IDF70.1-PP")!;
    const ports = layoutFace(pp).ports;
    expect(ports.map((p) => p.number)).toEqual(Array.from({ length: 24 }, (_, i) => String(i + 1)));
  });
});

test("zoom: the wheel narrows the view between its limits, whatever device sends it", () => {
  const wheel = (deltaY: number, deltaMode = 0, ctrlKey = false) => ({ deltaY, deltaMode, ctrlKey });
  const once = zoomFov(74.5, 74.5, wheel(-100));
  expect(once).toBeLessThan(65);
  expect(zoomFov(once, 74.5, wheel(100))).toBeCloseTo(74.5);
  expect(zoomFov(74.5, 74.5, wheel(-3, 1))).toBeCloseTo(once, 0); // lines (Firefox)
  expect(zoomFov(74.5, 74.5, wheel(-10, 0, true))).toBeLessThan(70); // pinch
  expect(zoomFov(74.5, 74.5, wheel(500))).toBe(74.5);
  let fov = 74.5;
  for (let i = 0; i < 50; i++) fov = zoomFov(fov, 74.5, wheel(-5000));
  expect(fov).toBe(14);
});
