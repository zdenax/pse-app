import { Catalog } from "../../src/core/catalog";
import { loadLab707 } from "../../src/core/lab-707";
import { unitHeight } from "../../src/core/rack";
import { ProjectStore } from "../../src/core/store";
import { faceHeightPerUnitPx, faceSize, faceStyle, faceWidthPx, layoutFace } from "../../src/room3d/device-face";
import { counter, rackFrame, rackPlacement, rackPlacements, rackRoomBoxes, roomBounds, roomSize, slotExtent, unitM } from "../../src/room3d/layout";
import { shortcutFor } from "../../src/ui/shortcuts";

function lab() {
  const store = new ProjectStore(new Catalog());
  const room = loadLab707(store);
  const device = (hostname: string) => store.project.devices.find((d) => d.hostname === hostname)!;
  return { store, room, device };
}

describe("room3d layout", () => {
  const { room } = lab();

  test("six racks, order from the preset, window racks at the lowest x", () => {
    const placements = rackPlacements(room);
    expect(placements).toHaveLength(6);
    const at = (id: string) => placements.find((p) => p.id === id)!;
    expect(at("IDF70.6").wall).toBe("north");
    expect(at("IDF70.3").wall).toBe("south");
    // Each wall has its own positions (estimates from the Matterport walk).
    expect(["IDF70.6", "IDF70.5", "IDF70.4"].map((id) => at(id).centerX)).toEqual([0.8, 2.9, 4.9]);
    expect(["IDF70.3", "IDF70.2", "IDF70.1"].map((id) => at(id).centerX)).toEqual([1.6, 3.5, 5.3]);
    expect(at("IDF70.6").centerX).toBeLessThan(at("IDF70.5").centerX);
    expect(at("IDF70.5").centerX).toBeLessThan(at("IDF70.4").centerX);
    expect(at("IDF70.6").facing).toBe(1);
    expect(at("IDF70.3").facing).toBe(-1);
    expect(at("IDF70.6").frontZ).toBeLessThan(at("IDF70.3").frontZ);
  });

  test("unit to height: U1 is at the top, every U is 44.45 mm", () => {
    const p = rackPlacement({ id: "x", wall: "north", order: 0, heightU: 22 });
    const first = slotExtent(p, { u: 1 }, 1);
    const second = slotExtent(p, { u: 2 }, 1);
    expect(first.top - first.bottom).toBeCloseTo(unitM);
    expect(first.bottom).toBeCloseTo(second.top);
    expect(second.centerY).toBeLessThan(first.centerY);
    expect(slotExtent(p, { u: 1 }, 2).bottom).toBeCloseTo(second.bottom);
    const last = slotExtent(p, { u: 22 }, 1);
    expect(last.bottom).toBeCloseTo(p.bottomY + rackFrame.border); // the frame border under unit 22
    expect(first.top).toBeLessThan(p.bottomY + p.outerHeight);
  });

  test("racks stand on the cabinets, inside the room, without overlapping", () => {
    const placements = rackPlacements(room);
    for (const p of placements) {
      const c = rackRoomBoxes.find((b) => b.id === `counter-${p.wall}`)!;
      expect(p.base.minX).toBeGreaterThanOrEqual(c.minX);
      expect(p.base.maxX).toBeLessThanOrEqual(c.maxX);
      expect(p.base.minZ).toBeGreaterThanOrEqual(c.minZ - 1e-9);
      expect(p.base.maxZ).toBeLessThanOrEqual(c.maxZ + 1e-9);
      expect(p.bottomY).toBe(counter.height);
      expect(p.bottomY + p.outerHeight).toBeLessThan(roomSize.height);
    }
    const overlap = (a: (typeof rackRoomBoxes)[0], b: (typeof rackRoomBoxes)[0]) => a.minX < b.maxX && b.minX < a.maxX && a.minZ < b.maxZ && b.minZ < a.maxZ;
    for (const set of [placements.map((p) => p.base), rackRoomBoxes]) {
      for (const a of set) for (const b of set) if (a !== b) expect(overlap(a, b)).toBe(false);
    }
    for (const b of rackRoomBoxes) {
      expect(b.minX).toBeGreaterThanOrEqual(roomBounds.minX);
      expect(b.maxX).toBeLessThanOrEqual(roomBounds.maxX);
      expect(b.minZ).toBeGreaterThanOrEqual(roomBounds.minZ);
      expect(b.maxZ).toBeLessThanOrEqual(roomBounds.maxZ);
    }
    // The aisle between the cabinets.
    expect(roomSize.width - 2 * counter.depth).toBeGreaterThan(1.2);
  });
});

describe("device face", () => {
  const { device } = lab();

  test("size follows the height in U", () => {
    const sw = device("IDF70.1-SW1");
    expect(faceSize(sw)).toEqual({ width: faceWidthPx, height: faceHeightPerUnitPx * unitHeight(sw) });
    expect(faceHeightPerUnitPx).toBeLessThanOrEqual(100);
  });

  test("a 2960 has one rect per port, inside the face", () => {
    const sw = device("IDF70.1-SW1");
    const layout = layoutFace(sw);
    expect(layout.ports).toHaveLength(sw.ports.length);
    for (const p of layout.ports) {
      expect(p.x).toBeGreaterThanOrEqual(layout.labelZone.x + layout.labelZone.w);
      expect(p.x + p.w).toBeLessThanOrEqual(layout.width);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y + p.h).toBeLessThanOrEqual(layout.height);
    }
    expect(layout.hostname).toBe("IDF70.1-SW1");
    expect(layout.style).toEqual(faceStyle(sw));
  });

  test("the 2-sided patch panel shows only its 24 front ports", () => {
    const pp = device("IDF70.1-PP");
    expect(pp.ports).toHaveLength(48);
    const layout = layoutFace(pp);
    expect(layout.ports).toHaveLength(24);
    expect(layout.ports.every((p) => p.name.startsWith("F"))).toBe(true);
    expect(new Set(layout.ports.map((p) => p.y)).size).toBe(1);
  });

  test("colours by model", () => {
    expect(faceStyle(device("IDF70.1-PP")).body).toBe("#1b1b1d");
    expect(faceStyle(device("IDF70.1-SW1")).body).toBe("#3c4858");
    expect(faceStyle(device("IDF70.1-R1")).body).toBe("#b8bdc5");
    expect(faceStyle(device("IDF70.1-VMSW")).body).toBe("#8c9096"); // HP ProCurve
    expect(faceStyle(device("IDF70.6-VMSW")).body).toBe("#1f3a6b"); // Netgear
  });
});

test("Cmd+3 toggles the 3D room", () => {
  const key = { key: "3", code: "Digit3", metaKey: true, ctrlKey: false, altKey: false, shiftKey: false };
  expect(shortcutFor(key, true, false)).toBe("room3d");
});
