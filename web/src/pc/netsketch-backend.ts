// The lab PC inside NetSketch: the consoles of src/cli behind the PcBackend interface.

import { CLISession } from "../cli";
import type { Device, Port, PortRef, Project } from "../core/model";
import type { ProjectStoreAPI } from "../core/store-api";
import type { PcBackend, SerialSettings, SessionEvents, TerminalSession, VmBackend, VmInfo, VmNetwork, VmSpec, VmTemplate } from "./backend";
import { garble, LineConsole } from "./line-console";

/** Where a serial cable ends. `message` is a Czech sentence for the taskbar. */
export interface SerialEnd {
  /** The device whose console answers; null = nobody (no cable, a panel that leads nowhere, a network port). */
  deviceID: string | null;
  message: string;
}

/** Virtual machines of the project. Functions may throw an Error with a Czech sentence. */
export interface VmCore {
  templates: VmTemplate[];
  list(hostID: string): VmInfo[];
  add(hostID: string, spec: VmSpec): void;
  setNetwork(vmID: string, network: VmNetwork): void;
  remove(vmID: string): void;
  /** Left out when machines cannot be switched off: then they run from `add` to `remove`. */
  setPower?(vmID: string, on: boolean): void;
}

/** What the screen of the PC needs from core and the simulation, beyond the consoles. */
export interface LabCore {
  resolveSerial?(deviceID: string, port: string): SerialEnd;
  vms?: VmCore;
}

// MARK: The core functions, as the branch feat/3d-stoly-konzole has them

type VMNetworkName = "internet" | "rack";
interface CoreVMConnection {
  network: VMNetworkName;
  vlan?: number;
}

/**
 * The shapes of `serialPeer` (src/cli/sim/serial.ts) and of the VM functions of src/core/lab-pc.ts, written
 * out here so this file builds without them. Every function is optional; what is missing stays honest.
 */
export interface CoreFunctions {
  serialPeer?(project: Project, ref: PortRef): { kind: "console" | "none" | "open" | "notConsole" | "com"; at?: PortRef; message: string };
  vmTemplateIDs?: readonly string[];
  virtualMachines?(project: Project, hostID: string): { device: Device; nics: { port: Port; network: VMNetworkName | null; vlan: number | null }[] }[];
  addVirtualMachine?(store: ProjectStoreAPI, hostID: string, templateID: string, connection: CoreVMConnection): Device;
  connectVirtualNIC?(store: ProjectStoreAPI, nic: PortRef, connection: CoreVMConnection): void;
  removeVirtualMachine?(store: ProjectStoreAPI, vmID: string): void;
}

/**
 * PLUG IN HERE once the core branch is merged:
 *
 *   import { serialPeer } from "../cli/sim/serial";
 *   import { addVirtualMachine, connectVirtualNIC, removeVirtualMachine, virtualMachines, vmTemplateIDs } from "../core/lab-pc";
 *   export const coreFunctions: CoreFunctions = { serialPeer, vmTemplateIDs, virtualMachines, addVirtualMachine, connectVirtualNIC, removeVirtualMachine };
 *
 * Until then a serial port behaves as unplugged and Hyper-V says it has no machines.
 */
export const coreFunctions: CoreFunctions = {};

const connection = ({ network, vlan }: VmNetwork): CoreVMConnection => (vlan === null ? { network } : { network, vlan });

/** The thin glue from the core functions to what the screen asks for. */
export function labCore(store: ProjectStoreAPI, core: CoreFunctions = coreFunctions): LabCore {
  const { serialPeer, vmTemplateIDs, virtualMachines, addVirtualMachine, connectVirtualNIC, removeVirtualMachine } = core;
  const device = (id: string) => store.project.devices.find((item) => item.id === id);
  const lab: LabCore = {};
  if (serialPeer) {
    lab.resolveSerial = (deviceID, name) => {
      const port = device(deviceID)?.ports.find((item) => item.name === name);
      if (!port) return { deviceID: null, message: `${name} na tomto počítači v projektu není, chová se jako nezapojený.` };
      const peer = serialPeer(store.project, { deviceID, portID: port.id });
      return { deviceID: peer.kind === "console" && peer.at ? peer.at.deviceID : null, message: peer.message };
    };
  }
  if (vmTemplateIDs && virtualMachines && addVirtualMachine && connectVirtualNIC && removeVirtualMachine) {
    lab.vms = {
      templates: vmTemplateIDs.map((id) => ({ id, name: store.catalog.template(id)?.model ?? id })),
      list: (hostID) =>
        virtualMachines(store.project, hostID).map(({ device: vm, nics }) => ({
          id: vm.id,
          name: vm.hostname,
          // The core has no power state: a machine that exists runs.
          state: "running",
          template: vm.model,
          network: nics[0]?.network ?? null,
          vlan: nics[0]?.vlan ?? null,
        })),
      add(hostID, spec) {
        const vm = addVirtualMachine(store, hostID, spec.template, connection(spec));
        // shortcut: the core names machines PCxx-VMn; the rename is a second undo step.
        const name = spec.name.trim();
        if (name && name !== vm.hostname) store.renameDevice(vm.id, name);
      },
      setNetwork(vmID, network) {
        const nic = device(vmID)?.ports[0];
        if (!nic) throw new Error("Virtuální počítač nemá síťovou kartu.");
        connectVirtualNIC(store, { deviceID: vmID, portID: nic.id }, connection(network));
      },
      remove: (vmID) => removeVirtualMachine(store, vmID),
    };
  }
  return lab;
}

const unresolved = (port: string) => `NetSketch zatím neumí zjistit, kam kabel z ${port} vede. Port se chová jako nezapojený.`;
const noNetwork = "Vzdálené připojení po síti NetSketch zatím nesimuluje. K zařízení se připojte přes sériovou linku (Serial, COM1).";

/**
 * The console of a device is one line with one state: whoever plugs in next finds it as it was left,
 * from any PC. Dropped with the project.
 */
const consoles = new WeakMap<ProjectStoreAPI, Map<string, LineConsole>>();

function consoleOf(store: ProjectStoreAPI, deviceID: string): LineConsole {
  let map = consoles.get(store);
  if (!map) consoles.set(store, (map = new Map()));
  let line = map.get(deviceID);
  if (!line) {
    line = new LineConsole(() => new CLISession(store, deviceID), () => hostnameOf(store, deviceID));
    map.set(deviceID, line);
  }
  return line;
}

const hostnameOf = (store: ProjectStoreAPI, id: string) => store.project.devices.find((device) => device.id === id)?.hostname ?? "PC";

export function createNetsketchBackend(store: ProjectStoreAPI, deviceID: string, core: LabCore = labCore(store)): PcBackend {
  const inUse = new Set<string>();
  const endOf = (port: string): SerialEnd => core.resolveSerial?.(deviceID, port) ?? { deviceID: null, message: unresolved(port) };
  /** COM ports of the device; a PC of an older room has none in the model, the real one has two. */
  const portNames = () => {
    const named = store.project.devices.find((device) => device.id === deviceID)?.ports.map((port) => port.name).filter((name) => /^COM\d+$/.test(name));
    return named?.length ? named : ["COM1", "COM2"];
  };

  return {
    get hostname() {
      return hostnameOf(store, deviceID);
    },

    async serialPorts() {
      return portNames().map((name) => ({ name, note: endOf(name).message }));
    },

    async openSerial(name, settings, events) {
      const port = name.trim().toUpperCase();
      if (!portNames().includes(port)) throw new Error("Unable to open serial port: Error 2: The system cannot find the file specified.");
      if (inUse.has(port)) throw new Error("Unable to open serial port: Error 5: Access is denied.");
      inUse.add(port);
      return {
        write(data) {
          // The cable is followed on every key: the player may leave the PC and replug it.
          const { deviceID: far } = endOf(port);
          if (!far) return;
          const line = consoleOf(store, far);
          const answer = matches(settings) ? line.write(data) : garble(data === "\r" ? `\r\n${line.prompt || hostnameOf(store, far)}` : data, settings.speed);
          if (answer) events.data(answer);
        },
        close: () => void inUse.delete(port),
      };
    },

    async openNetwork() {
      throw new Error(noNetwork);
    },

    async openCommandPrompt(events) {
      const name = hostnameOf(store, deviceID);
      const intro = `Příkazový řádek počítače ${name}\r\nPříkazy vypíše help. Ping a tracert jdou po kabelech projektu.\r\n\r\n`;
      return openLine(new LineConsole(() => new CLISession(store, deviceID), () => name), events, intro);
    },

    vms: core.vms ? vmBackend(store, deviceID, core.vms) : noVms,
  };
}

/** Consoles of the lab run at 9600 8N1. A second stop bit does no harm. */
const matches = ({ speed, dataBits, parity }: SerialSettings) => speed === 9600 && dataBits === 8 && parity === "None";

/** A session that talks from the start and ends with `exit`. */
function openLine(line: LineConsole, events: SessionEvents, intro = ""): TerminalSession {
  events.data(intro + line.wake());
  return {
    write(data) {
      const answer = line.write(data);
      if (answer) events.data(answer);
      if (!line.isAwake) events.close();
    },
    close() {},
  };
}

// MARK: Virtual machines

const noVmsReason = "NetSketch zatím virtuální počítače neumí. Okno je připravené, seznam se naplní, až je simulace dostane.";
const refuse = async (): Promise<never> => {
  throw new Error(noVmsReason);
};
const noVms: VmBackend = {
  unavailable: noVmsReason,
  templates: async () => [],
  list: async () => [],
  subscribe: () => () => {},
  create: refuse,
  setNetwork: refuse,
  start: refuse,
  stop: refuse,
  remove: refuse,
  openConsole: refuse,
};

function vmBackend(store: ProjectStoreAPI, hostID: string, core: VmCore): VmBackend {
  const power = async (id: string, on: boolean) => {
    if (!core.setPower) throw new Error("Virtuální počítače v NetSketchi nejdou vypínat ani zapínat. Běží od vytvoření do odstranění.");
    core.setPower(id, on);
  };
  return {
    unavailable: null,
    templates: async () => core.templates,
    list: async () => core.list(hostID),
    subscribe: (listener) => store.subscribe(listener),
    create: async (spec) => core.add(hostID, spec),
    setNetwork: async (id, network) => core.setNetwork(id, network),
    start: (id) => power(id, true),
    stop: (id) => power(id, false),
    remove: async (id) => core.remove(id),
    openConsole: async (id, events) => {
      if (!store.project.devices.some((device) => device.id === id)) throw new Error("Virtuální počítač už v projektu není.");
      return openLine(new LineConsole(() => new CLISession(store, id), () => hostnameOf(store, id)), events);
    },
  };
}
