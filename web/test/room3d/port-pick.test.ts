import { loadLab707 } from "../../src/core/lab-707";
import { cablePath, hashOf, livePath, rackAim, roundCorners, topExtent, type Anchor, type Vec } from "../../src/room3d/cable-path";
import { classroom, deskPanel, deskPlacements, deskSize, doorBetween, rackFrame, rackPlacements, rod, roomSize, slotExtent, unitM } from "../../src/room3d/layout";
import { panelFace } from "../../src/room3d/device-face";
import { deskPanelFace, faceOf, portAtUV, rectOnFace } from "../../src/room3d/port-pick";
import { makeStore } from "../core/support";

const store = makeStore();
loadLab707(store);
const racks = rackPlacements(store.project.room!);
const rack = (id: string) => racks.find((p) => p.id === id)!;

describe("port from a point on the front", () => {
  test.each(["cisco-catalyst-2960-24", "cisco-catalyst-2960-48", "cisco-2811", "netgear-fs726t", "hp-procurve-2524", "cisco-catalyst-3750-48ps", "generic-server"])(
    "every port of %s is hit at its centre",
    (templateID) => {
      const device = makeStore().addDevice(templateID, { x: 0, y: 0 });
      const face = faceOf(device);
      expect(face.ports.length).toBe(device.ports.length);
      for (const port of face.ports) {
        const u = (port.x + port.w / 2) / face.width;
        const v = 1 - (port.y + port.h / 2) / face.height;
        expect(portAtUV(face, u, v)?.id).toBe(port.id);
        // The same point in metres lies on the front, so the marker sits on the hit port.
        const r = rectOnFace(face, port, rackFrame.mountWidth, unitM);
        expect(r.x / rackFrame.mountWidth + 0.5).toBeCloseTo(u);
        expect(r.y / unitM + 0.5).toBeCloseTo(v);
      }
      expect(portAtUV(face, 0.05, 0.5)).toBeNull(); // the hostname
    },
  );

  test("two rows: the upper port is the odd one", () => {
    const face = faceOf(makeStore().addDevice("cisco-catalyst-2960-24", { x: 0, y: 0 }));
    const [first, second] = face.ports;
    const u = (first.x + first.w / 2) / face.width;
    expect(portAtUV(face, u, 0.75)?.name).toBe(first.name);
    expect(portAtUV(face, u, 0.25)?.name).toBe(second.name);
  });

  test("a patch panel offers front ports only", () => {
    const panel = store.project.devices.find((d) => d.hostname === "IDF70.1-PP")!;
    const face = faceOf(panel);
    const names = new Set<string>();
    for (let u = 0; u <= 1; u += 0.002) for (const v of [0.2, 0.4]) names.add(portAtUV(face, u, v)?.name ?? "");
    names.delete("");
    expect(names.size).toBe(24);
    expect([...names].every((name) => name.startsWith("F"))).toBe(true);
  });

  test("panel on a desk: port n is hit at its centre, the labels do not move the ports", () => {
    const { width, height, ports } = deskPanelFace;
    expect(ports.map((p) => p.id)).toEqual(Array.from({ length: 24 }, (_, i) => String(i + 1)));
    for (const p of ports) expect(portAtUV(deskPanelFace, (p.x + p.w / 2) / width, 1 - (p.y + p.h / 2) / height)?.id).toBe(p.id);
    const labelled = panelFace(ports, ports.map((_, i) => (i % 3 === 0 ? null : `70.${100 + i}`)));
    expect(labelled.ports.map(({ x, y, w, h }) => [x, y, w, h])).toEqual(ports.map(({ x, y, w, h }) => [x, y, w, h]));
    expect(portAtUV(deskPanelFace, 0.5, 0.95)).toBeNull(); // the label strip is not a port
  });
});

describe("rack under the ray", () => {
  const p = rack("IDF70.5");
  const eye: Vec = [p.centerX, 1.65, p.frontZ + 1];
  const to = (y: number): Vec => [0, y - eye[1], -1];

  test("height of the hit is in units from the top", () => {
    const { centerY } = slotExtent(p, { u: 4 }, 1);
    expect(rackAim(eye, to(centerY), racks)).toMatchObject({ rackID: "IDF70.5", at: expect.closeTo(3.5, 5) });
    expect(rackAim(eye, to(p.bottomY + p.outerHeight + 0.1), racks)!.at).toBe(-1);
    expect(rackAim(eye, to(0.3), racks)).toBeNull();
    expect(rackAim(eye, [0, 0, 1], [p])).toBeNull();
    expect(rackAim(eye, to(centerY), racks, 0.5)).toBeNull();
  });

  test("devices on top lie above the rack, one on another", () => {
    const first = topExtent(p, 0, 1);
    const second = topExtent(p, 1, 2);
    expect(first.bottom).toBeGreaterThan(p.bottomY + p.outerHeight);
    expect(second.bottom).toBeCloseTo(first.top);
    expect(second.top - second.bottom).toBeCloseTo(2 * unitM);
  });
});

describe("cable path", () => {
  const port = (id: string, u: number, dx = 0): Anchor => {
    const p = rack(id);
    return { pos: [p.centerX + dx, slotExtent(p, { u }, 1).centerY, p.frontZ], normal: [0, 0, p.facing], rack: p };
  };
  const pc: Anchor = { pos: [2, 0.2, classroom.minZ + 3], normal: [0, 0, 1] };
  const desk = deskPlacements(store.project.room!).find((d) => d.id === "S6")!;
  /** Port of the panel on desk S6, `dx` from its middle. */
  const onDesk = (dx: number): Anchor => ({ pos: [desk.x + dx, deskSize.h + 0.03, desk.z + desk.facing * deskPanel.z], normal: [0, 0, desk.facing], desk });
  const outlet = onDesk(0.05);
  const seeds = [0, 5, 77, 1234, hashOf("a cable"), hashOf("another")];

  test("both ends sit on the ports, also after smoothing", () => {
    for (const seed of seeds) {
      for (const [a, b] of [[port("IDF70.5", 1), port("IDF70.5", 2)], [port("IDF70.5", 1), port("IDF70.5", 9)], [port("IDF70.5", 1), port("IDF70.4", 4)], [port("IDF70.5", 1), port("IDF70.2", 4)], [pc, outlet], [onDesk(-0.15), onDesk(0.1)], [outlet, port("IDF70.1", 3)], [pc, port("IDF70.2", 3)], [port("IDF70.2", 3), pc]]) {
        const path = cablePath(a, b, seed);
        expect(path[0]).toEqual(a.pos);
        expect(path.at(-1)).toEqual(b.pos);
        const smooth = roundCorners(path);
        expect(smooth[0]).toEqual(a.pos);
        expect(smooth.at(-1)).toEqual(b.pos);
        expect(smooth.flat().every(Number.isFinite)).toBe(true);
      }
    }
  });

  test("within a rack it stays in front of the faces and goes down beside the devices", () => {
    for (const seed of seeds) {
      const [a, b] = [port("IDF70.5", 1, -0.1), port("IDF70.5", 9, -0.05)];
      const p = a.rack!;
      const path = roundCorners(cablePath(a, b, seed));
      for (const [x, y, z] of path.slice(1, -1)) {
        expect((z - p.frontZ) * p.facing).toBeGreaterThan(0);
        const beside = Math.abs(x - p.centerX) > rackFrame.mountWidth / 2;
        const atPort = Math.min(Math.abs(y - a.pos[1]), Math.abs(y - b.pos[1])) < 0.05;
        expect(beside || atPort).toBe(true);
        expect(Math.abs(x - p.centerX)).toBeLessThan(rackFrame.outerWidth / 2);
      }
    }
  });

  test("between racks it goes over the rod", () => {
    for (const [from, to] of [["IDF70.1", "IDF70.5"], ["IDF70.3", "IDF70.4"], ["IDF70.5", "IDF70.2"]]) {
      const path = cablePath(port(from, 3), port(to, 3), 42);
      expect(path.filter((p) => p[1] > rod.y + rod.radius).length).toBeGreaterThanOrEqual(2);
    }
  });

  test("to the other room it goes through the door, on the floor", () => {
    const through = (path: Vec[]) => path.filter(([x, y, z]) => Math.abs(x - doorBetween.centerX) < doorBetween.width / 2 && y < 0.05 && z > roomSize.width - 0.2 && z < classroom.minZ + 0.2);
    expect(through(cablePath(pc, port("IDF70.2", 3), 9))).toHaveLength(2);
    expect(through(livePath(port("IDF70.2", 3), [3, 1.4, classroom.minZ + 4], 9))).toHaveLength(2);
    expect(through(cablePath(outlet, port("IDF70.1", 3), 9))).toHaveLength(2);
    expect(through(cablePath(pc, outlet, 9))).toHaveLength(0);
  });

  test("from a desk panel over the side edge of the desk; within one panel a loop on the desk in front of it", () => {
    const over = (path: Vec[]) => path.filter(([x, y, z]) => Math.abs(x - desk.x) < deskSize.w / 2 && Math.abs(z - desk.z) < deskSize.d / 2 && y < deskSize.h);
    for (const seed of seeds) {
      expect(over(cablePath(outlet, port("IDF70.1", 3), seed))).toEqual([]);
      expect(over(cablePath(pc, outlet, seed))).toEqual([]);
      const loop = cablePath(onDesk(-0.15), onDesk(0.1), seed);
      for (const [x, y, z] of loop) {
        expect(y).toBeGreaterThanOrEqual(deskSize.h);
        expect((z - outlet.pos[2]) * desk.facing).toBeGreaterThanOrEqual(0);
        expect(Math.abs(x - desk.x)).toBeLessThan(0.2);
      }
    }
  });

  test("a started cable ends in the hand", () => {
    const a = port("IDF70.5", 3);
    for (const hand of [[a.pos[0] + 0.2, 1.5, a.pos[2] + 0.6], [5, 1.4, 1.2]] as Vec[]) expect(livePath(a, hand, 3).at(-1)).toEqual(hand);
  });
});
