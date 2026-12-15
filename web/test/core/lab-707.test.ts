import { Catalog } from "../../src/core/catalog";
import { decodeProject, encodeProject } from "../../src/core/project-io";
import { outletTarget } from "../../src/core/desk-panel";
import { loadLab707, lab707EmptyRoom, lab707VMSwitchVLAN, patchPanel2s } from "../../src/core/lab-707";
import { unitHeight, validateRoom } from "../../src/core/rack";
import { ProjectStore } from "../../src/core/store";
import { deviceByHostname, emptyProject, resolveRef } from "../../src/core/project";

function loaded() {
  const store = new ProjectStore(new Catalog());
  const room = loadLab707(store);
  return { store, room };
}

describe("lab 7.07 preset", () => {
  test("counts", () => {
    const { store, room } = loaded();
    expect(room.racks.map((r) => r.id).sort()).toEqual(["IDF70.1", "IDF70.2", "IDF70.3", "IDF70.4", "IDF70.5", "IDF70.6"]);
    expect(room.racks.reduce((n, r) => n + r.slots.length, 0)).toBe(49);
    expect(room.desks.map((d) => `${d.id}:${d.seats.length}`)).toEqual(["K1:1", "S1:2", "S2:2", "S3:2", "S4:2", "S5:2", "S6:2"]);
    expect(room.desks.flatMap((d) => d.seats).every((s) => s.deviceID && s.outlet)).toBe(true);
    expect(room.floorBoxes.map((b) => b.outlets.length)).toEqual([8, 16, 16, 16, 16, 16, 16]);
    expect(room.outletMap).toHaveLength(104);
    expect(store.project.devices).toHaveLength(49 + 13);
    expect(store.project.devices.filter((d) => d.templateID === "lab-pc")).toHaveLength(13);
    for (const rack of room.racks) expect(rack.slots).toHaveLength(rack.id === "IDF70.6" ? 9 : 8); // the second panel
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
    const main = room.outletMap.filter((m) => m.panelDeviceID === undefined);
    for (const outlet of outlets) {
      const ref = outletTarget(store.project, outlet)!.ref!;
      expect(resolveRef(store.project, ref)!.port.name).toMatch(/^B\d+$/);
    }
    // Ports 5...20 of the main panel are the 16 outlets of one desk.
    const desk = (rackID: string) => room.floorBoxes.find((b) => b.outlets.includes(main.find((m) => m.rackID === rackID)!.outlet))!;
    expect(Object.fromEntries(room.racks.map((r) => [r.id, desk(r.id).id]))).toEqual({
      "IDF70.1": "PK7", "IDF70.2": "PK4", "IDF70.3": "PK6", "IDF70.4": "PK3", "IDF70.5": "PK5", "IDF70.6": "PK2",
    });
    for (const r of room.racks) {
      const own = main.filter((m) => m.rackID === r.id);
      expect(own.map((m) => m.panelPort)).toEqual(Array.from({ length: 16 }, (_, i) => i + 5));
      expect(own.map((m) => m.outlet)).toEqual(desk(r.id).outlets);
    }
    // Labels read on the real panels.
    const at = (outlet: string) => {
      const { device, port } = resolveRef(store.project, outletTarget(store.project, outlet)!.ref!)!;
      return `${device.hostname} ${port.name}`;
    };
    expect(["70.101", "70.057", "70.009", "70.001", "70.008"].map(at)).toEqual([
      "IDF70.1-PP B17", "IDF70.5-PP B5", "IDF70.6-PP B5", "IDF70.6-PP1 B1", "IDF70.6-PP1 B8",
    ]);
    const guessed = new Set(room.outletMap.filter((m) => m.estimate).map((m) => m.rackID));
    expect([...guessed].sort()).toEqual(["IDF70.4", "IDF70.6"]);
  });

  test("models by cabinet and the consoles wired to the panel", () => {
    const { store } = loaded();
    const templates = (suffix: string) => [1, 2, 3, 4, 5, 6].map((n) => deviceByHostname(store.project, `IDF70.${n}-${suffix}`)!.templateID);
    const [hp, netgear] = ["hp-procurve-2524", "netgear-fs726t"];
    expect(templates("VMSW")).toEqual([hp, hp, netgear, netgear, netgear, netgear]);
    const [old, isr] = ["cisco-2811", "cisco-isr-4321"];
    for (const r of ["R1", "R2", "R3"]) expect(templates(r)).toEqual([old, old, old, old, isr, isr]);
    const ends = store.project.links.map((l) => [l.a, l.b].map((r) => resolveRef(store.project, r)!).map((x) => `${x.device.hostname} ${x.port.name}`));
    expect(ends).toHaveLength(18);
    for (const n of [1, 2, 3]) expect(ends).toContainEqual([`IDF70.4-PP B${25 - n}`, `IDF70.4-SW${n} Console`]);
    expect(store.project.links.every((l) => l.cableType === "console")).toBe(true);
  });

  test("VLAN map of the VM switches from the papers on the cabinets", () => {
    expect([1, 9, 10, 11, 19, 20].map((p) => lab707VMSwitchVLAN(1, p))).toEqual([2011, 2019, 2010, 2021, 2029, 2020]);
    expect([1, 10, 20].map((p) => lab707VMSwitchVLAN(5, p))).toEqual([2091, 2090, 2100]);
    const { store } = loaded();
    for (const host of ["IDF70.1-VMSW", "IDF70.6-VMSW"]) {
      const sw = deviceByHostname(store.project, host)!;
      const text = new Map(sw.ports.map((p) => [p.name, p.vlan]));
      expect(text.get("Port 1")).toBe(host === "IDF70.1-VMSW" ? "access 2011" : "access 2111");
      expect([20, 21, 26].map((n) => text.get(`Port ${n}`))).toEqual([expect.stringMatching(/^access/), "trunk", "trunk"]);
      expect(sw.vlans).toHaveLength(20);
    }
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
    expect(validateRoom(lab707EmptyRoom(), new Set(), () => 1)).toEqual([]);
  });
});
