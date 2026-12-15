import { Catalog } from "../../src/core/catalog";
import { decodeProject, encodeProject } from "../../src/core/project-io";
import { loadLab707, lab707EmptyRoom, patchPanel2s } from "../../src/core/lab-707";
import { unitHeight, validateRoom } from "../../src/core/rack";
import { ProjectStore } from "../../src/core/store";
import { emptyProject } from "../../src/core/project";

function loaded() {
  const store = new ProjectStore(new Catalog());
  const room = loadLab707(store);
  return { store, room };
}

describe("lab 7.07 preset", () => {
  test("counts", () => {
    const { store, room } = loaded();
    expect(room.racks.map((r) => r.id).sort()).toEqual(["IDF70.1", "IDF70.2", "IDF70.3", "IDF70.4", "IDF70.5", "IDF70.6"]);
    expect(room.racks.reduce((n, r) => n + r.slots.length, 0)).toBe(48);
    expect(room.desks.map((d) => `${d.id}:${d.seats.length}`)).toEqual(["K1:1", "S1:2", "S2:2", "S3:2", "S4:2", "S5:2", "S6:2"]);
    expect(room.desks.flatMap((d) => d.seats).every((s) => s.deviceID && s.outlet)).toBe(true);
    expect(room.floorBoxes.map((b) => b.outlets.length)).toEqual([8, 16, 16, 16, 16, 16, 16]);
    expect(room.outletMap).toHaveLength(104);
    expect(store.project.devices).toHaveLength(48 + 13);
    expect(store.project.devices.filter((d) => d.templateID === "hyperv-host")).toHaveLength(13);
    for (const rack of room.racks) expect(rack.slots).toHaveLength(8);
  });

  test("every seat has its own PC and its own outlet of the floor box under the desk", () => {
    const { store, room } = loaded();
    const seats = room.desks.flatMap((d) => d.seats);
    expect(new Set(seats.map((s) => s.deviceID)).size).toBe(13);
    expect(new Set(seats.map((s) => s.outlet)).size).toBe(13);
    room.desks.forEach((d, i) => d.seats.forEach((s) => expect(room.floorBoxes[i].outlets).toContain(s.outlet)));
    const hostname = (id?: string) => store.project.devices.find((d) => d.id === id)!.hostname;
    expect(seats.map((s) => hostname(s.deviceID))).toEqual(["PC-UCITEL", ...Array.from({ length: 12 }, (_, i) => `PC${String(i + 1).padStart(2, "0")}`)]);
  });

  test("rack content from the top and 14 free U", () => {
    const { store, room } = loaded();
    const byID = new Map(store.project.devices.map((d) => [d.id, d]));
    const rack = room.racks.find((r) => r.id === "IDF70.3")!;
    expect(rack.slots.map((s) => byID.get(s.deviceID)!.hostname)).toEqual(
      ["PP", "VMSW", "SW1", "SW2", "SW3", "R1", "R2", "R3"].map((s) => `IDF70.3-${s}`),
    );
    expect(byID.get(rack.slots[0].deviceID)!.templateID).toBe(patchPanel2s.id);
    expect(rack.slots.map((s) => s.u)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(rack.heightU - 8).toBe(14);
    const heightOf = (id: string) => unitHeight(byID.get(id)!);
    expect(validateRoom(room, new Set(byID.keys()), heightOf)).toEqual([]);
  });

  test("every outlet maps to an existing back port, none twice", () => {
    const { store, room } = loaded();
    const outlets = room.floorBoxes.flatMap((b) => b.outlets);
    expect(new Set(outlets).size).toBe(104);
    expect(new Set(room.outletMap.map((m) => m.outlet))).toEqual(new Set(outlets));
    expect(new Set(room.outletMap.map((m) => `${m.rackID}/${m.panelPort}`)).size).toBe(104);
    const byID = new Map(store.project.devices.map((d) => [d.id, d]));
    for (const m of room.outletMap) {
      const rack = room.racks.find((r) => r.id === m.rackID)!;
      const panel = byID.get(rack.slots[0].deviceID)!;
      expect(panel.ports.some((p) => p.name === `B${m.panelPort}`)).toBe(true);
      expect(m.estimate).toBe(true);
    }
    // IDF70.3 and IDF70.6 are interleaved.
    expect(room.outletMap.filter((m) => m.rackID === "IDF70.3")).toHaveLength(20);
    expect(room.outletMap.filter((m) => m.rackID === "IDF70.6")).toHaveLength(20);
  });

  test("loading is one undo step; the room survives a round trip", () => {
    const { store, room } = loaded();
    const text = encodeProject(store.project);
    expect(decodeProject(text).room).toEqual(room);
    expect(encodeProject(decodeProject(text))).toBe(text);
    store.undo();
    expect(store.project.devices).toHaveLength(0);
    expect(store.project.room).toBeUndefined();
  });

  test("a project without room is written without the key", () => {
    expect(encodeProject(emptyProject())).not.toContain('"room"');
    expect(decodeProject(encodeProject(emptyProject())).room).toBeUndefined();
    expect(lab707EmptyRoom().racks[0].slots).toEqual([]);
  });
});
