import { deskPanelPorts, outletTarget } from "../../src/core/desk-panel";
import { loadLab707, patchPanel2s } from "../../src/core/lab-707";
import { resolveRef } from "../../src/core/project";
import { decodeProject } from "../../src/core/project-io";
import type { LabRoom } from "../../src/core/rack";
import { makeStore, ref } from "./support";

function lab() {
  const store = makeStore();
  loadLab707(store);
  /** "101 -> IDF70.1-PP B17" for every port that is not empty. */
  const panel = (deskID: string) =>
    deskPanelPorts(store.project, deskID).map((p) => {
      const found = p.target && resolveRef(store.project, p.target);
      return p.kind === "empty" ? "" : `${p.label} -> ${found ? `${found.device.hostname} ${found.port.name}` : "?"}`;
    });
  return { store, panel };
}

describe("panel on the desk", () => {
  test("double desk: 16 outlets, left PC, right PC", () => {
    const { store, panel } = lab();
    const ports = deskPanelPorts(store.project, "S6"); // PK7
    expect(ports.map((p) => p.port)).toEqual(Array.from({ length: 24 }, (_, i) => i + 1));
    expect(ports.map((p) => p.kind)).toEqual([...Array(16).fill("outlet"), ...Array(8).fill("pc")]);
    const text = panel("S6");
    expect(text[0]).toBe("70.089 -> IDF70.1-PP B5");
    expect(text[12]).toBe("70.101 -> IDF70.1-PP B17");
    expect(text.slice(15)).toEqual([
      "70.104 -> IDF70.1-PP B20",
      ...["PC11", "PC12"].flatMap((pc) => [`Rack -> ${pc} LAN2`, ...[1, 2, 3].map((n) => `COM${n} -> ${pc} COM${n}`)]),
    ]);
    expect(panel("S3").slice(7, 16)).toEqual(Array.from({ length: 9 }, (_, i) => `70.0${48 + i} -> IDF70.2-PP B${12 + i}`)); // the photo of PK4
  });

  test("the teacher's desk has one PC and 8 outlets", () => {
    const text = lab().panel("K1");
    expect(text[0]).toBe("70.001 -> IDF70.6-PP1 B1");
    expect(text[7]).toBe("70.008 -> IDF70.6-PP1 B8");
    expect(text.slice(8)).toEqual([...Array(8).fill(""), "Rack -> PC-UCITEL LAN2", "COM1 -> PC-UCITEL COM1", "COM2 -> PC-UCITEL COM2", "COM3 -> PC-UCITEL COM3", ...Array(4).fill("")]);
  });

  test("a deleted PC leaves empty ports, a missing panel leaves the outlets without a target", () => {
    const { store, panel } = lab();
    const id = (hostname: string) => store.project.devices.find((d) => d.hostname === hostname)!.id;
    store.removeDevices([id("PC11"), id("IDF70.6-PP1")]);
    expect(panel("S6").slice(16, 20)).toEqual(["", "", "", ""]);
    expect(panel("K1")[0]).toBe("70.001 -> ?");
    expect(panel("S1")[0]).toBe("70.009 -> IDF70.6-PP B5"); // the main panel is not affected
    expect(deskPanelPorts(store.project, "nope")).toEqual([]);
  });
});

test("an old project: two-digit outlets, its own map, PCs without serial ports", () => {
  const store = makeStore();
  const pc = store.addDevice("hyperv-host", { x: 0, y: 0 }, "PC01");
  const pp = store.addDeviceFromTemplate(patchPanel2s, { x: 0, y: 0 }, "IDF70.2-PP");
  const room: LabRoom = {
    formatVersion: 1,
    presetID: "lab-707",
    racks: [{ id: "IDF70.2", wall: "south", order: 1, heightU: 22, slots: [{ u: 1, deviceID: pp.id }], top: [] }],
    floorBoxes: [{ id: "PK2", outlets: ["70.17", "70.18"] }],
    desks: [{ id: "S1", x: 1, z: 5, rotation: 0, seats: [{ outlet: "70.17", deviceID: pc.id }, {}] }],
    outletMap: [1, 2].map((n) => ({ outlet: `70.${16 + n}`, rackID: "IDF70.2", panelPort: n, estimate: true })),
    spares: [],
  };
  store.setRoom(room);
  store.openText(store.serialize());
  expect(decodeProject(store.serialize()).room).toEqual(room);
  expect(outletTarget(store.project, "70.17")!.ref).toEqual(ref(store, "IDF70.2-PP", "B1"));
  const ports = deskPanelPorts(store.project, "S1");
  expect(ports.filter((p) => p.kind !== "empty").map((p) => [p.port, p.label, p.target])).toEqual([
    [1, "70.17", ref(store, "IDF70.2-PP", "B1")],
    [2, "70.18", ref(store, "IDF70.2-PP", "B2")],
    [17, "Rack", ref(store, "PC01", "NIC Rack")],
  ]);
});
