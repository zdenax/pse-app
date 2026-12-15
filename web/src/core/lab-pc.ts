// The PC of the classroom: an end device with three serial ports, two network cards and Hyper-V. Each
// card has its own external virtual switch; a virtual machine is an ordinary device whose network card
// is linked to a port of one of them. The tag of the machine is the VLAN text of that port ("access 2011").

import type { Device, DeviceTemplate, Port, PortRef, Project } from "./model";
import { makePanelLayout, makePanelSection } from "./panel-layout";
import { linksOfDevice, otherEnd, resolveRef } from "./project";
import type { Seat } from "./rack";
import type { ProjectStoreAPI } from "./store-api";
import { makeTemplate, type CatalogTemplate } from "./template";

export const labPCID = "lab-pc";

// shortcut: 8 virtual network cards per virtual switch, raise it when one PC runs more machines.
const virtualPorts = 8;

/** Web only, not in devices.json. Unlike `hyperv-host` its virtual switches are simulated. */
export const labPC: CatalogTemplate = makeTemplate({
  id: labPCID,
  vendor: "Microsoft",
  model: "Počítač v učebně (Windows, Hyper-V)",
  category: "server",
  verified: false,
  note: "COM1 až COM3 a LAN2 (na panelu „Rack“) vedou na panel na stole. LAN1 = karta Internet, LAN2 = karta do racku; každá má svůj virtuální přepínač, do kterého se připojují virtuální počítače.",
  portGroups: [
    { names: ["COM1", "COM2", "COM3"], speed: "", connector: "console", label: "Sériové porty" },
    { names: ["LAN1", "LAN2"], speed: "1G", connector: "RJ45", label: "Síťové karty" },
    { prefix: "vSwitch Internet ", rangeStart: 1, rangeEnd: virtualPorts, speed: "1G", connector: "RJ45", label: "Virtuální" },
    { prefix: "vSwitch Rack ", rangeStart: 1, rangeEnd: virtualPorts, speed: "1G", connector: "RJ45", label: "Virtuální" },
  ],
  layout: makePanelLayout(2, [
    makePanelSection([0, 1], { arrangement: "topRowThenBottomRow", label: "COM / LAN" }),
    makePanelSection([2, 3], { arrangement: "topRowThenBottomRow", label: "Virtuální: nahoře Internet, dole Rack" }),
  ]),
});

// MARK: Virtual switches

export type VMNetwork = "internet" | "rack";

/** The port group with the virtual switch of the network; the card is LAN1 or LAN2. */
const switchGroup: Record<VMNetwork, number> = { internet: 2, rack: 3 };

/** The network card behind a virtual port of a lab PC, or the card itself; undefined for any other port. */
export function vSwitchCard(device: Device, port: Port): Port | undefined {
  if (device.templateID !== labPCID || port.groupIndex === 0) return undefined;
  return port.groupIndex === 1 ? port : device.ports.filter((item) => item.groupIndex === 1)[port.groupIndex - 2];
}

/** True for a port of a virtual switch inside a lab PC: no cable of the room can reach it. */
export function isVirtualPort(device: Device, port: Port): boolean {
  return device.templateID === labPCID && port.groupIndex >= 2;
}

/** The 802.1q tag of a virtual port; null = untagged. */
export function virtualPortTag(port: Port): number | null {
  const tag = /^access (\d+)$/.exec(port.vlan);
  return tag ? Number(tag[1]) : null;
}

// MARK: Virtual machines

/** Templates that make sense as a virtual machine (the PC has the Windows command line, OPNsense routes). */
export const vmTemplateIDs = ["generic-pc", "generic-server", "opnsense-vm"] as const;

export interface VirtualNIC {
  port: Port;
  /** The virtual switch it is plugged into; null = unplugged (or cabled elsewhere by hand). */
  network: VMNetwork | null;
  /** 802.1q tag; null = untagged. */
  vlan: number | null;
}

export interface VirtualMachine {
  device: Device;
  nics: VirtualNIC[];
}

export interface VMConnection {
  network: VMNetwork;
  /** 1...4094; left out = untagged. */
  vlan?: number;
}

const seatOf = (project: Project, match: (seat: Seat) => boolean) => project.room?.desks.flatMap((desk) => desk.seats).find(match);

/** The machines of the PC, in the order they were added. */
export function virtualMachines(project: Project, hostID: string): VirtualMachine[] {
  return (seatOf(project, (seat) => seat.deviceID === hostID)?.vms ?? []).flatMap((id) => {
    const device = project.devices.find((item) => item.id === id);
    if (!device) return []; // deleted in 2D
    const nics = device.ports.map((port): VirtualNIC => {
      const socket = socketOf(project, { deviceID: id, portID: port.id }, hostID);
      if (!socket) return { port, network: null, vlan: null };
      return { port, network: socket.port.groupIndex === switchGroup.internet ? "internet" : "rack", vlan: virtualPortTag(socket.port) };
    });
    return [{ device, nics }];
  });
}

/** The virtual port of the PC the network card of a machine is plugged into. */
function socketOf(project: Project, nic: PortRef, hostID: string) {
  for (const link of linksOfDevice(project, hostID)) {
    const far = otherEnd(link, nic);
    const found = far && resolveRef(project, far);
    if (found && isVirtualPort(found.device, found.port)) return { link, port: found.port };
  }
  return undefined;
}

/**
 * Starts a virtual machine on a PC at a desk and plugs its FIRST network card into the virtual switch
 * of the given network; the other cards stay unplugged (`connectVirtualNIC`). One undo step.
 * Throws an Error with a Czech sentence and changes nothing when it cannot.
 */
export function addVirtualMachine(store: ProjectStoreAPI, hostID: string, templateID: string, connection: VMConnection): Device {
  const host = store.project.devices.find((device) => device.id === hostID);
  const { room } = store.project;
  if (!host || !room || !seatOf(store.project, (seat) => seat.deviceID === hostID)) throw new Error("Virtuální počítač jde spustit jen na počítači u stolu v učebně.");
  const template: DeviceTemplate | undefined = (vmTemplateIDs as readonly string[]).includes(templateID) ? store.catalog.template(templateID) : undefined;
  if (!template) throw new Error(`Šablona ${templateID} není virtuální počítač.`);
  const names = new Set(store.project.devices.map((device) => device.hostname));
  let n = 1;
  while (names.has(`${host.hostname}-VM${n}`)) n++;
  return oneStep(store, () => {
    const vm = store.addDeviceFromTemplate(template, { x: host.position.x + (n - 1) * 120, y: host.position.y + 110 }, `${host.hostname}-VM${n}`);
    store.setRoom({
      ...room,
      desks: room.desks.map((desk) => ({
        ...desk,
        seats: desk.seats.map((seat) => (seat.deviceID === hostID ? { ...seat, vms: [...(seat.vms ?? []), vm.id] } : seat)),
      })),
    });
    connectVirtualNIC(store, { deviceID: vm.id, portID: vm.ports[0].id }, connection);
    return vm;
  });
}

/** Plugs a network card of a virtual machine into a virtual switch of its PC, or changes its network and tag. One undo step. */
export function connectVirtualNIC(store: ProjectStoreAPI, nic: PortRef, { network, vlan }: VMConnection): void {
  if (vlan !== undefined && !(Number.isInteger(vlan) && vlan >= 1 && vlan <= 4094)) throw new Error("Číslo VLAN musí být 1 až 4094.");
  const hostID = seatOf(store.project, (seat) => !!seat.vms?.includes(nic.deviceID))?.deviceID;
  const host = store.project.devices.find((device) => device.id === hostID);
  if (!host) throw new Error("Zařízení není virtuální počítač na žádném stole.");
  if (host.templateID !== labPCID) throw new Error(`${host.hostname} je ze starší verze učebny a virtuální přepínače nemá. Načtěte učebnu znovu.`);
  oneStep(store, () => {
    unplug(store, nic, host.id);
    const free = host.ports.find((port) => port.groupIndex === switchGroup[network] && !store.isPortUsed({ deviceID: host.id, portID: port.id }));
    if (!free) throw new Error(`Virtuální přepínač má všech ${virtualPorts} portů obsazených.`);
    const socket = { deviceID: host.id, portID: free.id };
    store.setPortVLAN(socket, vlan === undefined ? "" : `access ${vlan}`);
    store.connect(nic, socket, "straight");
  });
}

/** Deletes the machine with its cables. One undo step. */
export function removeVirtualMachine(store: ProjectStoreAPI, vmID: string): void {
  const { room } = store.project;
  const hostID = seatOf(store.project, (seat) => !!seat.vms?.includes(vmID))?.deviceID;
  const vm = store.project.devices.find((device) => device.id === vmID);
  if (!room || !vm) throw new Error("Virtuální počítač už v projektu není.");
  oneStep(store, () => {
    if (hostID) for (const port of vm.ports) unplug(store, { deviceID: vmID, portID: port.id }, hostID);
    store.removeDevices([vmID]);
    store.setRoom({
      ...room,
      desks: room.desks.map((desk) => ({
        ...desk,
        seats: desk.seats.map((seat) => (seat.vms?.includes(vmID) ? { ...seat, vms: seat.vms.filter((id) => id !== vmID) } : seat)),
      })),
    });
  });
}

/** Pulls the card out of the virtual switch and forgets the tag of that port. */
function unplug(store: ProjectStoreAPI, nic: PortRef, hostID: string): void {
  const socket = socketOf(store.project, nic, hostID);
  if (!socket) return;
  store.removeLink(socket.link.id);
  store.setPortVLAN({ deviceID: hostID, portID: socket.port.id }, "");
}

function oneStep<T>(store: ProjectStoreAPI, body: () => T): T {
  store.beginUndoGroup();
  let result: T;
  try {
    result = body();
  } catch (error) {
    store.cancelUndoGroup();
    throw error;
  }
  store.endUndoGroup();
  return result;
}
