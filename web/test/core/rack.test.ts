import type { LabRoom, Rack } from "../../src/core/rack";
import { freeSlots, placeInRack, takeFromRack, unitHeight, validateRoom } from "../../src/core/rack";

const sizes: Record<string, number> = { a: 1, b: 2, c: 1 };
const heightOf = (id: string) => sizes[id] ?? 1;
const rack = (over: Partial<Rack> = {}): Rack => ({ id: "R", wall: "north", order: 0, heightU: 6, slots: [], top: [], ...over });
const room = (r: Rack = rack()): LabRoom => ({
  formatVersion: 1, presetID: "t", racks: [r], floorBoxes: [], desks: [], outletMap: [], spares: [],
});

describe("rack model", () => {
  test("place, take and move", () => {
    let r = placeInRack(room(), "R", 1, "a", 1, heightOf);
    r = placeInRack(r, "R", 2, "b", 2, heightOf);
    expect(r.racks[0].slots).toEqual([{ u: 1, deviceID: "a" }, { u: 2, deviceID: "b" }]);
    expect(freeSlots(r.racks[0], heightOf)).toEqual([{ u: 4, sizeU: 3 }]);
    r = takeFromRack(r, "a");
    expect(r.spares).toEqual(["a"]);
    expect(r.racks[0].slots).toEqual([{ u: 2, deviceID: "b" }]);
    r = placeInRack(r, "R", 6, "a", 1, heightOf); // from the inventory into a slot
    expect(r.spares).toEqual([]);
    expect(placeInRack(r, "R", 5, "a", 1, heightOf).racks[0].slots.length).toBe(2); // moved, not copied
  });

  test("collisions and overflow throw", () => {
    const r = placeInRack(room(), "R", 2, "b", 2, heightOf);
    expect(() => placeInRack(r, "R", 3, "c", 1, heightOf)).toThrow(); // inside b
    expect(() => placeInRack(r, "R", 1, "c", 2, heightOf)).toThrow(); // runs into b
    expect(() => placeInRack(r, "R", 6, "c", 2, heightOf)).toThrow(); // past the bottom
    expect(() => placeInRack(r, "R", 0, "c", 1, heightOf)).toThrow();
    expect(() => placeInRack(r, "X", 1, "c", 1, heightOf)).toThrow();
    expect(placeInRack(r, "R", 4, "c", 1, heightOf).racks[0].slots.length).toBe(2); // touching is fine
  });

  test("validateRoom", () => {
    const ok = placeInRack(room(), "R", 1, "b", 2, heightOf);
    expect(validateRoom(ok, new Set(["b"]), heightOf)).toEqual([]);
    expect(validateRoom(ok, new Set(), heightOf)).toHaveLength(1); // device missing in the project
    const overlap = room(rack({ slots: [{ u: 1, deviceID: "b" }, { u: 2, deviceID: "c" }] }));
    expect(validateRoom(overlap, new Set(["b", "c"]), heightOf)).toHaveLength(1);
    const over = room(rack({ slots: [{ u: 6, deviceID: "b" }] }));
    expect(validateRoom(over, new Set(["b"]), heightOf)[0]).toContain("přesahuje");
    const twice = { ...ok, spares: ["b"] };
    expect(validateRoom(twice, new Set(["b"]), heightOf)).toHaveLength(1);
  });

  test("heights default to 1U, servers 2U, Cisco 2811 is 1U", () => {
    expect(unitHeight({ templateID: "cisco-2811", category: "router" })).toBe(1);
    expect(unitHeight({ templateID: "x", category: "switch" })).toBe(1);
    expect(unitHeight({ templateID: "x", category: "server" })).toBe(2);
  });
});
