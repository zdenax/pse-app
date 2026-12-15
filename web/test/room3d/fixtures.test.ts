import { loadLab707 } from "../../src/core/lab-707";
import { type Anchor, cablePath, hashOf } from "../../src/room3d/cable-path";
import { Fixtures, fixtureText, type Fixture } from "../../src/room3d/fixtures";
import { hintsFor, Interaction } from "../../src/room3d/interaction";
import { classroom, doorBetween, doorBoxes, doorLeaf, rackPlacements, roomSize, startPose, switches } from "../../src/room3d/layout";
import { blocked } from "../../src/room3d/walk";
import { makeStore, ref } from "../core/support";

const door: Fixture = { kind: "door", id: "7.07-7.09" };
const light = (id: string): Fixture => ({ kind: "light", id });

test("at the start the lights are on, the door is open, the windows are closed", () => {
  const f = new Fixtures();
  expect([light("7.07"), light("7.09"), door, { kind: "window", id: "7.09" } as Fixture].map((x) => f.isOn(x))).toEqual([true, true, true, false]);
});

test("using toggles only that one and tells the listeners the new state; a locked door stays locked", () => {
  const f = new Fixtures();
  const events: unknown[] = [];
  const stop = f.subscribe((...event) => events.push(event));
  expect(f.use(light("7.09"), null)).toEqual({ ok: true, message: "" });
  expect(f.isOn(light("7.09"))).toBe(false);
  expect(f.isOn(light("7.07"))).toBe(true);
  f.use({ kind: "window", id: "7.07-1" }, null);
  f.use(light("7.09"), null);
  expect(f.use({ kind: "locked", id: "7.09-electro" }, null)).toEqual({ ok: false, message: "Zamčeno." });
  expect(events).toEqual([["light", "7.09", false], ["window", "7.07-1", true], ["light", "7.09", true], ["locked", "7.09-electro", false]]);
  stop();
  f.use(door, null);
  expect(events).toHaveLength(4);
});

test("the door does not move through the player", () => {
  const f = new Fixtures();
  const events: unknown[] = [];
  f.subscribe((...event) => events.push(event));
  const inDoorway = { x: doorBetween.centerX, z: 2.7 };
  expect(f.use(door, inDoorway)).toEqual({ ok: false, message: "Stojíte ve dveřích." });
  expect(f.isOn(door)).toBe(true);
  // From the classroom it closes; then it opens towards whoever stands right behind it in 7.09.
  expect(f.use(door, { x: 6.6, z: classroom.minZ + 0.3 }).ok).toBe(true);
  expect(f.use(door, { x: 6.6, z: 2.2 })).toMatchObject({ ok: false, message: expect.stringContaining("ustupte") });
  expect(f.use(door, { x: 6.6, z: 1.4 }).ok).toBe(true);
  expect(f.isOn(door)).toBe(true);
  expect(events).toHaveLength(2);
  expect(blocked(startPose, [doorBoxes.moving])).toBe(false);
});

test("the sweep of the door covers both its ends", () => {
  for (const box of [doorBoxes.open, doorBoxes.closed]) {
    expect(box.minX).toBeGreaterThanOrEqual(doorBoxes.moving.minX);
    expect(box.maxX).toBeLessThanOrEqual(doorBoxes.moving.maxX);
    expect(box.minZ).toBeGreaterThanOrEqual(doorBoxes.moving.minZ);
    expect(box.maxZ).toBeLessThanOrEqual(doorBoxes.moving.maxZ);
  }
});

test("a cable through the doorway lies on the floor and passes under the closed leaf", () => {
  const store = makeStore();
  const room = loadLab707(store);
  const rack = rackPlacements(room)[0];
  const a: Anchor = { pos: [rack.centerX, 1.5, rack.frontZ], normal: [0, 0, rack.facing], rack };
  for (const id of ["a", "b", "c", "d"]) {
    const path = cablePath(a, { pos: [3.7, 0.75, 4.8], normal: [0, 0, 1], desk: { id: "S2", x: 3.7, z: 5, facing: 1 } }, hashOf(id));
    const i = path.findIndex((p) => p[2] > roomSize.width);
    for (const [x, y] of [path[i - 1], path[i]]) {
      expect(y + 0.0026).toBeLessThan(doorLeaf.gap);
      expect(Math.abs(x - doorBetween.centerX)).toBeLessThan(doorBetween.width / 2 - 0.03);
    }
  }
});

test("every room has its switches inside it, within reach of a door", () => {
  expect(new Set(switches.map((s) => s.room))).toEqual(new Set(["7.07", "7.09"]));
  for (const s of switches) expect(s.room === "7.09" ? s.z <= roomSize.width : s.z >= classroom.minZ).toBe(true);
});

test("hints: the action of the aimed thing, also with a started cable or a device in the hands", () => {
  const store = makeStore();
  loadLab707(store);
  const hands = new Interaction(store);
  const hints = (fixture: Fixture, on: boolean) => hintsFor(store.project, hands, { kind: "fixture", fixture, on }, () => false);
  expect(hints(light("7.07"), true)[0]).toEqual({ key: "E / klik", label: "zhasnout světla", action: "primary" });
  expect(fixtureText(door, false).action).toBe("otevřít dveře");

  hands.clickPort(ref(store, "IDF70.1-SW1", "Fa0/1"));
  const before = store.project;
  expect(hints(door, true).map((h) => h.label)).toEqual(["zavřít dveře", "zrušit kabel"]);
  new Fixtures().use(door, null);
  expect(hands.pending).not.toBeNull();
  expect(store.project).toBe(before);
  hands.cancel();

  hands.take(store.project.devices.find((d) => d.hostname === "IDF70.1-R1")!.id);
  expect(hints(door, false)[0].label).toBe("otevřít dveře");
  expect(hints(door, false).some((h) => h.label.includes("namiřte"))).toBe(false);
});
