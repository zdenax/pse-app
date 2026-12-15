// Preset of the classrooms 7.09 (rack room) and 7.07 (desks with floor boxes).
// Sources: SLP drawing, photos. Everything marked "estimate" is a guess to be corrected here, in one place.

import { makePanelLayout, makePanelSection } from "./panel-layout";
import { makeTemplate, type CatalogTemplate } from "./template";
import type { Device, DeviceTemplate } from "./model";
import { defaultRackHeightU, panelPortCount, unitHeight, type Desk, type FloorBox, type LabRoom, type OutletMapping, type Rack } from "./rack";
import type { ProjectStoreAPI } from "./store-api";

export const lab707PresetID = "lab-707";
export const patchPanel2sID = "patch-panel-24-cat6a-2s";

/**
 * A pass-through patch panel (web only, not in devices.json): 24 front ports F1...F24 for patch
 * cables and 24 back ports B1...B24 for the fixed wiring. Front N is connected to back N.
 */
export const patchPanel2s: CatalogTemplate = makeTemplate({
  id: patchPanel2sID,
  vendor: "",
  model: "Patch panel 24x Cat6A (1U), přední a zadní strana",
  category: "patch panel",
  verified: false,
  note: "Průchozí panel: přední port F_N je pevně spojen se zadním B_N. Pasivní prvek, bez konzole.",
  portGroups: [
    { prefix: "F", rangeStart: 1, rangeEnd: panelPortCount, speed: "", connector: "RJ45", label: "Přední" },
    { prefix: "B", rangeStart: 1, rangeEnd: panelPortCount, speed: "", connector: "RJ45", label: "Zadní" },
  ],
  layout: makePanelLayout(2, [
    // One section, because sections always stand side by side: F1...F24 above B1...B24.
    makePanelSection([0, 1], { arrangement: "topRowThenBottomRow", blockColumns: 6, label: "Nahoře přední F1–F24, dole zadní B1–B24" }),
  ]),
});

// MARK: Room data

const rackOrder: { id: string; wall: Rack["wall"]; order: number }[] = [
  { id: "IDF70.6", wall: "north", order: 0 },
  { id: "IDF70.5", wall: "north", order: 1 },
  { id: "IDF70.4", wall: "north", order: 2 },
  { id: "IDF70.3", wall: "south", order: 0 },
  { id: "IDF70.2", wall: "south", order: 1 },
  { id: "IDF70.1", wall: "south", order: 2 },
];

const boxRanges: [string, number, number][] = [
  ["PK1", 1, 8], ["PK2", 9, 24], ["PK3", 25, 40], ["PK4", 41, 56], ["PK5", 57, 72], ["PK6", 73, 88], ["PK7", 89, 104],
];

const outletName = (n: number) => `70.${String(n).padStart(2, "0")}`;

export function lab707FloorBoxes(): FloorBox[] {
  return boxRanges.map(([id, from, to]) => ({
    id,
    outlets: Array.from({ length: to - from + 1 }, (_, i) => outletName(from + i)),
  }));
}

/**
 * ESTIMATE of the fixed wiring (the real one is unknown): outlets in numeric order fill the
 * panels IDF70.1, 70.2, 70.4, 70.5 (16 each), and the 40 remaining outlets are interleaved
 * between IDF70.3 and IDF70.6 (the two cabinets by the window are cross-wired): even
 * positions go to 70.3, odd ones to 70.6. Panel port = order within the cabinet.
 */
export function lab707OutletMap(): OutletMapping[] {
  const outlets = boxRanges.flatMap(([, from, to]) => Array.from({ length: to - from + 1 }, (_, i) => outletName(from + i)));
  const result: OutletMapping[] = [];
  const next = new Map<string, number>();
  const put = (outlet: string, rackID: string) => {
    const port = (next.get(rackID) ?? 0) + 1;
    next.set(rackID, port);
    result.push({ outlet, rackID, panelPort: port, estimate: true });
  };
  outlets.forEach((outlet, i) => {
    if (i < 64) put(outlet, ["IDF70.1", "IDF70.2", "IDF70.4", "IDF70.5"][Math.floor(i / 16)]);
    else put(outlet, (i - 64) % 2 === 0 ? "IDF70.3" : "IDF70.6");
  });
  return result;
}

/**
 * Where the desks really stand in 7.07 (metres, the axes of room3d/layout.ts: x = 0 windows, z to the
 * south; read off a Matterport walk, +-0.3 m). Desk `i` stands over floor box `i`. `rotation` in
 * degrees: 0 = the people sit on the south side and face the TV, 180 = the teacher, facing them.
 */
export const lab707DeskSpots: { id: string; x: number; z: number; rotation: number; seats: 1 | 2 }[] = [
  { id: "K1", x: 1.25, z: 4.3, rotation: 180, seats: 1 },
  ...[5.25, 7.1].flatMap((z, row) =>
    [1.2, 3.75, 6.2].map((x, col) => ({ id: `S${row * 3 + col + 1}`, x, z, rotation: 0, seats: 2 as const })),
  ),
];

/** The teacher's desk and 6 double desks; every seat has its own outlet (and gets its own PC). */
export function lab707Desks(boxes: FloorBox[]): Desk[] {
  return lab707DeskSpots.map(({ seats, ...desk }, i) => ({
    ...desk,
    seats: Array.from({ length: seats }, (_, n) => ({ outlet: boxes[i].outlets[n * Math.floor(boxes[i].outlets.length / 2)] })),
  }));
}

/** The room without any devices (racks empty). */
export function lab707EmptyRoom(): LabRoom {
  const floorBoxes = lab707FloorBoxes();
  return {
    formatVersion: 1,
    presetID: lab707PresetID,
    racks: rackOrder.map((r) => ({ ...r, heightU: defaultRackHeightU, slots: [], top: [] })),
    floorBoxes,
    desks: lab707Desks(floorBoxes),
    outletMap: lab707OutletMap(),
    spares: [],
  };
}

// MARK: Loading into a project

/** Adds the base of every cabinet and a PC to every seat as ONE undo step, and sets `project.room`. */
export function loadLab707(store: ProjectStoreAPI): LabRoom {
  const catalog = store.catalog;
  const need = (id: string) => {
    const template = catalog.template(id);
    if (!template) throw new Error(`Šablona ${id} chybí v katalogu.`);
    return template;
  };
  let room = lab707EmptyRoom();
  const rackX = (index: number) => 120 + index * 480;
  store.beginUndoGroup();
  try {
    const add = (tpl: DeviceTemplate, x: number, y: number, hostname: string): Device =>
      store.addDeviceFromTemplate(tpl, { x, y }, hostname);
    room = {
      ...room,
      racks: room.racks.map((rack, index) => {
        const x = rackX(index);
        // Estimate: which of the two VM switches stands in which cabinet.
        const vm = need(index % 2 === 0 ? "netgear-fs726t" : "hp-procurve-2524");
        const plan: [DeviceTemplate, string][] = [
          [patchPanel2s, "PP"],
          [vm, "VMSW"],
          ...[1, 2, 3].map((n): [DeviceTemplate, string] => [need("cisco-catalyst-2960-24"), `SW${n}`]),
          ...[1, 2, 3].map((n): [DeviceTemplate, string] => [need("cisco-2811"), `R${n}`]),
        ];
        let u = 1; // top to bottom, in U
        const slots = plan.map(([tpl, suffix], i) => {
          const device = add(tpl, x, 100 + i * 130, `${rack.id}-${suffix}`);
          if (suffix === "VMSW") store.setDeviceNote(device.id, "Typ switche pro VM v této skříni je odhad (Netgear FS726T / HP ProCurve 2524).");
          const slot = { u, deviceID: device.id };
          u += unitHeight(device);
          return slot;
        });
        return { ...rack, slots };
      }),
    };
    const pc = need("hyperv-host");
    let student = 0;
    room = {
      ...room,
      // Below the cabinets like in the room: the teacher on the left, then the two rows of desks.
      desks: room.desks.map((desk, i) => ({
        ...desk,
        seats: desk.seats.map((seat) => {
          if (i === 0) return { ...seat, deviceID: add(pc, 120, 1300, "PC-UCITEL").id };
          const n = student++;
          const device = add(pc, 120 + (n % 6) * 420, 1520 + Math.floor(n / 6) * 220, `PC${String(n + 1).padStart(2, "0")}`);
          return { ...seat, deviceID: device.id };
        }),
      })),
    };
    store.setRoom(room);
  } catch (error) {
    store.cancelUndoGroup();
    throw error;
  }
  store.endUndoGroup();
  return room;
}
