// Preset of the classrooms 7.09 (rack room) and 7.07 (desks with a patch panel on each).
// Sources: the labels on the cabinets and panels, a drawing and a 3D scan of the rooms. Everything marked "estimate"
// is a guess to be corrected here, in one place.

import { makePanelLayout, makePanelSection } from "./panel-layout";
import { makeTemplate, type CatalogTemplate } from "./template";
import { labPC } from "./lab-pc";
import type { Device, DeviceTemplate } from "./model";
import { refOfPortNamed } from "./project";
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

// MARK: Models

/**
 * Catalog templates of the preset, the only table with concrete models. After the switch to generic
 * devices (docs/dokumentace/plan-genericka-zarizeni.md) only these ids change.
 */
export const lab707Models = {
  vmSwitchA: "hp-procurve-2524",
  vmSwitchB: "netgear-fs726t",
  switch: "cisco-catalyst-2960-24",
  router: "cisco-2811",
  newRouter: "cisco-isr-4321",
} as const;
const models = lab707Models;

// MARK: Room data

interface RackPreset {
  id: string;
  wall: Rack["wall"];
  order: number;
  /** The desk (outlet group) whose 16 outlets end in ports 5...20 of the main panel. */
  box: string;
  /** True when the labels of those outlets could not be read. */
  estimate: boolean;
  vmSwitch: string;
  router: string;
}

/** Order from the windows: 70.1, 70.3, 70.5 along the north wall, 70.2, 70.4, 70.6 along the south one. */
const rackPresets: RackPreset[] = [
  { id: "IDF70.1", wall: "north", order: 0, box: "PK7", estimate: false, vmSwitch: models.vmSwitchA, router: models.router },
  { id: "IDF70.3", wall: "north", order: 1, box: "PK6", estimate: false, vmSwitch: models.vmSwitchB, router: models.router },
  { id: "IDF70.5", wall: "north", order: 2, box: "PK5", estimate: false, vmSwitch: models.vmSwitchB, router: models.newRouter },
  { id: "IDF70.2", wall: "south", order: 0, box: "PK4", estimate: false, vmSwitch: models.vmSwitchA, router: models.router },
  { id: "IDF70.4", wall: "south", order: 1, box: "PK3", estimate: true, vmSwitch: models.vmSwitchB, router: models.router },
  { id: "IDF70.6", wall: "south", order: 2, box: "PK2", estimate: true, vmSwitch: models.vmSwitchB, router: models.newRouter },
];
/** The teacher's outlets end in ports 1...8 of a second panel at the very top of this rack (estimate). */
const teacherBox = { box: "PK1", rackID: "IDF70.6" };

/** The first outlet in port 5; ports 1...4 lead to the school backbone (not connected here), 22...24 are the consoles. */
const firstOutletPort = 5;
/** Labels of ports 1...4. ESTIMATE: they were not readable. */
export const backbonePanelLabels = ["IDF7.1", "IDF7.2", "IDF7.3", "IDF7.4"];
/** Ports of the main panel with the console of SW1, SW2 and SW3 at the back. */
export const consolePanelPorts = [24, 23, 22];

const boxRanges: [string, number, number][] = [
  ["PK1", 1, 8], ["PK2", 9, 24], ["PK3", 25, 40], ["PK4", 41, 56], ["PK5", 57, 72], ["PK6", 73, 88], ["PK7", 89, 104],
];

export function lab707FloorBoxes(): FloorBox[] {
  return boxRanges.map(([id, from, to]) => ({
    id,
    outlets: Array.from({ length: to - from + 1 }, (_, i) => `70.${String(from + i).padStart(3, "0")}`),
  }));
}

/** The fixed wiring outlet -> panel. `teacherPanelID` is the device id of the second panel of IDF70.6. */
export function lab707OutletMap(teacherPanelID = ""): OutletMapping[] {
  const outletsOf = new Map(lab707FloorBoxes().map((box) => [box.id, box.outlets]));
  return [
    ...outletsOf.get(teacherBox.box)!.map((outlet, i) => ({ outlet, rackID: teacherBox.rackID, panelPort: i + 1, panelDeviceID: teacherPanelID, estimate: true })),
    ...rackPresets.flatMap(({ id, box, estimate }) =>
      outletsOf.get(box)!.map((outlet, i) => ({ outlet, rackID: id, panelPort: firstOutletPort + i, estimate })),
    ),
  ];
}

/**
 * VLAN of port 1...20 of the VM switch in cabinet IDF70.`rack` (papers on the sides of 70.1, 70.5 and 70.6;
 * the others are an ESTIMATE by the same formula). Ports 21...26 carry all VLANs.
 */
export function lab707VMSwitchVLAN(rack: number, port: number): number {
  const base = 2010 + 20 * (rack - 1);
  return port === 10 ? base : port === 20 ? base + 10 : base + port;
}

/** The other way round: where a tag leaves the VM switch; null for a tag without a port of its own. */
export function lab707VMSwitchPort(vlan: number): { rack: string; port: number } | null {
  for (let rack = 1; rack <= rackPresets.length; rack++) {
    for (let port = 1; port <= 20; port++) if (lab707VMSwitchVLAN(rack, port) === vlan) return { rack: `70.${rack}`, port };
  }
  return null;
}

/**
 * Where the desks really stand in 7.07 (metres, the axes of room3d/layout.ts: x = 0 windows, z to the
 * south; read off a 3D scan, +-0.3 m). Desk `i` has outlet group `i`. `rotation` in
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
    racks: rackPresets.map(({ id, wall, order }) => ({ id, wall, order, heightU: defaultRackHeightU, slots: [], top: [] })),
    floorBoxes,
    desks: lab707Desks(floorBoxes),
    outletMap: lab707OutletMap(),
    spares: [],
  };
}

// MARK: Loading into a project

/** Adds the base of every cabinet with its fixed wiring and a PC to every seat as ONE undo step, and sets `project.room`. */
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
    let teacherPanelID = "";
    room = {
      ...room,
      racks: room.racks.map((rack, index) => {
        const x = rackX(index);
        const preset = rackPresets[index];
        const plan: [DeviceTemplate, string][] = [
          ...(rack.id === teacherBox.rackID ? [[patchPanel2s, "PP1"] as [DeviceTemplate, string]] : []),
          [patchPanel2s, "PP"],
          [need(preset.vmSwitch), "VMSW"],
          ...[1, 2, 3].map((n): [DeviceTemplate, string] => [need(models.switch), `SW${n}`]),
          ...[1, 2, 3].map((n): [DeviceTemplate, string] => [need(preset.router), `R${n}`]),
        ];
        const placed = new Map<string, Device>();
        let u = 1; // top to bottom, in U
        const slots = plan.map(([tpl, suffix], i) => {
          const device = add(tpl, x, 100 + i * 130, `${rack.id}-${suffix}`);
          placed.set(suffix, device);
          if (suffix === "VMSW") presetVMSwitch(store, device, Number(rack.id.slice(-1)));
          if (suffix === "PP1") teacherPanelID = device.id;
          const slot = { u, deviceID: device.id };
          u += unitHeight(device);
          return slot;
        });
        consolePanelPorts.forEach((port, i) => {
          store.connect(refOfPortNamed(placed.get("PP")!, `B${port}`)!, refOfPortNamed(placed.get(`SW${i + 1}`)!, "Console")!, "console");
        });
        return { ...rack, slots };
      }),
    };
    let student = 0;
    room = {
      ...room,
      outletMap: lab707OutletMap(teacherPanelID),
      // Below the cabinets like in the room: the teacher on the left, then the two rows of desks.
      desks: room.desks.map((desk, i) => ({
        ...desk,
        seats: desk.seats.map((seat) => {
          if (i === 0) return { ...seat, deviceID: add(labPC, 120, 1300, "PC-UCITEL").id };
          const n = student++;
          const device = add(labPC, 120 + (n % 6) * 420, 1520 + Math.floor(n / 6) * 220, `PC${String(n + 1).padStart(2, "0")}`);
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

/** VLANs of the VM switch: ports 1...20 access, the rest (with the shared SFP slots) trunks with all VLANs. */
function presetVMSwitch(store: ProjectStoreAPI, device: Device, rack: number): void {
  const vlans: number[] = [];
  for (const port of device.ports) {
    if (port.connector === "console") continue;
    const n = Number(/\d+$/.exec(port.name)?.[0]);
    const vlan = n <= 20 ? lab707VMSwitchVLAN(rack, n) : null;
    if (vlan !== null) vlans.push(vlan);
    store.setPortVLAN({ deviceID: device.id, portID: port.id }, vlan === null ? "trunk" : `access ${vlan}`);
  }
  store.setVLANs(device.id, vlans.map((id) => ({ id, name: "" })));
}
