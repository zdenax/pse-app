// A lab that is not there yet, for tests and the demo (`npm run dev`, then #pc-demo in the address):
// COM1 of every PC leads to the first Cisco switch and virtual machines live only in memory.

import type { ProjectStoreAPI } from "../core/store-api";
import type { PcBackend, SessionEvents, VmBackend, VmInfo } from "./backend";
import { createNetsketchBackend } from "./netsketch-backend";

export function createMockVms(): VmBackend {
  const templates = [
    { id: "windows", name: "Windows 11" },
    { id: "debian", name: "Debian 12" },
    { id: "opnsense", name: "OPNsense" },
  ];
  let vms: VmInfo[] = [];
  let count = 0;
  const listeners = new Set<() => void>();
  const set = (next: VmInfo[]) => {
    vms = next;
    for (const listener of [...listeners]) listener();
  };
  const change = (id: string, part: Partial<VmInfo>) => set(vms.map((vm) => (vm.id === id ? { ...vm, ...part } : vm)));
  return {
    unavailable: null,
    templates: async () => templates,
    list: async () => vms,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    async create({ name, template, network, vlan }) {
      if (vms.some((vm) => vm.name === name)) throw new Error(`Počítač ${name} už existuje.`);
      set([...vms, { id: `vm${++count}`, name, state: "off", template: templates.find((item) => item.id === template)?.name ?? template, network, vlan }]);
    },
    setNetwork: async (id, network) => change(id, network),
    async start(id) {
      change(id, { state: "starting" });
      setTimeout(() => vms.some((vm) => vm.id === id && vm.state === "starting") && change(id, { state: "running" }), 1200);
    },
    stop: async (id) => change(id, { state: "off" }),
    remove: async (id) => set(vms.filter((vm) => vm.id !== id)),
    async openConsole(id, events: SessionEvents) {
      const name = vms.find((vm) => vm.id === id)?.name ?? id;
      events.data(`Ukázka: ${name} jen opisuje, co píšete.\r\n$ `);
      return { write: (data) => events.data(data.replace(/\r/g, "\r\n$ ").replace(/\x7f/g, "\b \b")), close() {} };
    },
  };
}

export function createDemoBackend(store: ProjectStoreAPI, deviceID: string): PcBackend {
  const backend = createNetsketchBackend(store, deviceID, {
    resolveSerial(_, port) {
      const device = port === "COM1" ? store.project.devices.find((item) => item.category === "switch" && item.vendor === "Cisco") : undefined;
      return device
        ? { deviceID: device.id, message: `Ukázka: ${port} je připojený na konzoli zařízení ${device.hostname}.` }
        : { deviceID: null, message: `Do ${port} není zapojený žádný kabel.` };
    },
  });
  return Object.defineProperty(backend, "vms", { value: createMockVms() });
}
