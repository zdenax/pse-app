import { describe, expect, test } from "vitest";
import type { SessionEvents } from "../../src/pc/backend";
import { Desktop } from "../../src/pc/desktop";
import { createNetsketchBackend, labCore, type CoreFunctions } from "../../src/pc/netsketch-backend";
import { defaultSettings } from "../../src/pc/putty-settings";
import { TerminalModel } from "../../src/pc/terminal-model";
import { ProjectStore } from "../../src/core/store";
import { makeStore, ref } from "../core/support";
import { loadLab707 } from "../../src/core/lab-707";
import { deskPanelPorts } from "../../src/core/desk-panel";

function setup(core?: CoreFunctions) {
  const store = makeStore();
  const pc = store.addDevice("hyperv-host", { x: 0, y: 0 }, "PC01");
  const sw = store.addDevice("cisco-catalyst-2960-24", { x: 200, y: 0 }, "SW1");
  return { store, pc, sw, backend: createNetsketchBackend(store, pc.id, labCore(store, core ?? {})) }; // {} = without the core
}

function listen() {
  const out: string[] = [];
  const events: SessionEvents & { out: string[]; closed: boolean } = { out, closed: false, data: (text) => void out.push(text), close: () => void (events.closed = true), error: (message) => void out.push(`!${message}`) };
  return events;
}

const serial = { ...defaultSettings, protocol: "serial" as const };

describe("NetSketch backend", () => {
  test("without the core a COM port opens and stays silent, like an unplugged cable", async () => {
    const { backend } = setup();
    const events = listen();
    const session = await backend.openSerial("COM1", serial, events);
    session.write("\r");
    expect(events.out).toEqual([]);
    expect((await backend.serialPorts())[0].note).toContain("nezapojený");
  });

  test("a port is held by one window; a missing one does not open", async () => {
    const { backend } = setup();
    const first = await backend.openSerial("com1", serial, listen());
    await expect(backend.openSerial("COM1", serial, listen())).rejects.toThrow("Access is denied");
    await expect(backend.openSerial("COM7", serial, listen())).rejects.toThrow("cannot find the file");
    first.close();
    await expect(backend.openSerial("COM1", serial, listen())).resolves.toBeDefined();
  });

  test("serialPeer plugs in: RETURN wakes the console of the switch, a wrong speed garbles", async () => {
    const { store, pc, sw } = setup();
    // A PC with a COM port, as lab-pc of the core branch has it.
    const project = { ...store.project, devices: store.project.devices.map((d) => (d.id === pc.id ? { ...d, ports: [...d.ports, { ...d.ports[0], id: "com1", name: "COM1" }] } : d)) };
    const lab = new ProjectStore(store.catalog, project);
    const asked: string[] = [];
    const core: CoreFunctions = {
      serialPeer(_project, ref) {
        asked.push(ref.portID);
        return { kind: "console", at: { deviceID: sw.id, portID: "console" }, message: "COM1 je připojený na konzoli zařízení SW1." };
      },
    };
    const backend = createNetsketchBackend(lab, pc.id, labCore(lab, core));
    expect(await backend.serialPorts()).toEqual([{ name: "COM1", note: "COM1 je připojený na konzoli zařízení SW1." }]);
    const events = listen();
    const session = await backend.openSerial("COM1", serial, events);
    expect(events.out).toEqual([]);
    session.write("\r");
    expect(events.out.join("")).toContain("SW1>");
    session.write("enable\r");
    expect(events.out.join("")).toContain("SW1#");
    expect(asked).toContain("com1");
    session.close();

    const wrong = listen();
    const fast = await backend.openSerial("COM1", { ...serial, speed: 115200 }, wrong);
    fast.write("\r");
    const text = wrong.out.join("");
    expect(text).not.toContain("SW1");
    expect(text.length).toBeGreaterThan(0);
  });

  test("the VM functions of the core plug in through labCore", async () => {
    const added: unknown[] = [];
    const connected: unknown[] = [];
    let vmIDs: string[] = [];
    const core: CoreFunctions = {
      vmTemplateIDs: ["generic-pc"],
      virtualMachines: (project) =>
        project.devices.filter((device) => vmIDs.includes(device.id)).map((device) => ({ device, nics: [{ port: device.ports[0], network: "rack" as const, vlan: 2047 }] })),
      addVirtualMachine(store, hostID, templateID, connection) {
        added.push([hostID, templateID, connection]);
        const vm = store.addDevice(templateID, { x: 0, y: 0 }, "PC01-VM1");
        vmIDs = [vm.id];
        return vm;
      },
      connectVirtualNIC: (_store, nic, connection) => void connected.push([nic.deviceID, connection]),
      removeVirtualMachine: () => void (vmIDs = []),
    };
    const { store, pc, backend: plain } = setup();
    expect(plain.vms.unavailable).not.toBeNull();
    const backend = createNetsketchBackend(store, pc.id, labCore(store, core));
    expect(backend.vms.unavailable).toBeNull();
    expect((await backend.vms.templates())[0].id).toBe("generic-pc");
    await backend.vms.create({ name: "Router VM", template: "generic-pc", network: "rack", vlan: 2047 });
    expect(added).toEqual([[pc.id, "generic-pc", { network: "rack", vlan: 2047 }]]);
    const [vm] = await backend.vms.list();
    expect(vm).toMatchObject({ name: "Router VM", state: "running", network: "rack", vlan: 2047 });
    await backend.vms.setNetwork(vm.id, { network: "internet", vlan: null });
    expect(connected).toEqual([[vm.id, { network: "internet" }]]);
    // No power state in the core: said, not faked.
    await expect(backend.vms.stop(vm.id)).rejects.toThrow("nejdou vypínat");
    await backend.vms.remove(vm.id);
    expect(await backend.vms.list()).toEqual([]);
  });

  test("network sessions are refused with a Czech reason", async () => {
    const { backend } = setup();
    await expect(backend.openNetwork({ protocol: "ssh", host: "10.0.0.1", port: 22, user: "" }, listen())).rejects.toThrow("nesimuluje");
  });

  test("the command prompt talks at once and closes on exit", async () => {
    const { backend } = setup();
    const events = listen();
    const session = await backend.openCommandPrompt(events);
    expect(events.out.join("")).toContain("PC01");
    session.write("exit\r");
    expect(events.closed).toBe(true);
  });

  test("without VM functions Hyper-V says so and refuses honestly", async () => {
    const { backend } = setup();
    expect(backend.vms.unavailable).toContain("zatím");
    expect(await backend.vms.list()).toEqual([]);
    await expect(backend.vms.create({ name: "a", template: "generic-pc", network: "rack", vlan: null })).rejects.toThrow("zatím");
  });
});

describe("terminal window", () => {
  test("an open that fails leaves the window inactive and reports it once", async () => {
    const failures: string[] = [];
    const model = new TerminalModel(serial, async () => Promise.reject(new Error("Unable to open serial port")), {
      changed() {},
      failed: (_, message, fatal) => void failures.push(`${fatal}:${message}`),
      ended() {},
    });
    expect(model.title).toBe("COM1 - PuTTY");
    await model.connect();
    expect(model.state).toBe("inactive");
    expect(model.title).toBe("COM1 - PuTTY (inactive)");
    expect(failures).toEqual(["false:Unable to open serial port"]);
    model.send("x"); // an inactive window takes no keys
  });

  test("output of a restarted session's predecessor is ignored", async () => {
    let first: SessionEvents | null = null;
    const model = new TerminalModel(serial, async (events) => {
      first ??= events;
      return { write() {}, close() {} };
    }, { changed() {}, failed() {}, ended() {} });
    await model.connect();
    await model.connect();
    first!.data("old");
    expect(model.term.allText()).not.toContain("old");
  });
});

describe("desktop", () => {
  const spec = (title: string, owner?: number) => ({ title, icon: "none" as const, width: 300, height: 200, owner, content: () => null });

  test("a dialog stays over its window and takes the focus", () => {
    const desktop = new Desktop();
    desktop.setArea(1000, 600);
    const a = desktop.open(spec("A"));
    const b = desktop.open(spec("B"));
    const dialog = desktop.open(spec("dialog", a));
    expect(desktop.isBlocked(a)).toBe(true);
    desktop.focus(b);
    desktop.focus(a);
    expect(desktop.active?.id).toBe(dialog);
    expect(desktop.windows.map((w) => w.title)).toEqual(["B", "A", "dialog"]);
    desktop.close(dialog);
    expect(desktop.active?.id).toBe(a);
  });

  test("taskbar toggle minimises the front window and brings back the others", () => {
    const desktop = new Desktop();
    desktop.setArea(1000, 600);
    const a = desktop.open(spec("A"));
    const b = desktop.open(spec("B"));
    desktop.toggle(b);
    expect(desktop.get(b)?.minimized).toBe(true);
    expect(desktop.active?.id).toBe(a);
    desktop.toggle(b);
    expect(desktop.active?.id).toBe(b);
  });

  test("closing asks the window first; closing a window closes its dialogs", () => {
    const desktop = new Desktop();
    let closed = 0;
    const a = desktop.open({ ...spec("A"), onClose: () => false, onClosed: () => void closed++ });
    desktop.open({ ...spec("dialog", a), onClosed: () => void closed++ });
    desktop.requestClose(a); // blocked by the dialog: only focuses it
    expect(desktop.windows).toHaveLength(2);
    desktop.close(a);
    expect(desktop.windows).toHaveLength(0);
    expect(closed).toBe(2);
  });

  test("windows stay reachable when the screen shrinks; a hidden screen changes nothing", () => {
    const desktop = new Desktop();
    desktop.setArea(1200, 700);
    const a = desktop.open({ ...spec("A"), width: 900 });
    desktop.setFrame(a, { x: 1000, y: 650, width: 900, height: 200 });
    desktop.setArea(0, 0);
    expect(desktop.get(a)?.width).toBe(900);
    desktop.setArea(600, 400);
    const frame = desktop.get(a)!;
    expect(frame.width).toBe(600);
    expect(frame.x + frame.width).toBeLessThanOrEqual(600);
    expect(frame.y).toBeLessThanOrEqual(400 - frame.height);
  });
});

describe("NetSketch backend on the lab 7.07", () => {
  test("PuTTY on COM1 of PC11: COM1 -> 70.101 on the desk, F17 -> F24 in IDF70.1 gives the prompt of IDF70.1-SW1", async () => {
    const store = makeStore();
    loadLab707(store);
    const pc = store.project.devices.find((d) => d.hostname === "PC11")!;
    const ports = deskPanelPorts(store.project, "S6");
    const backend = createNetsketchBackend(store, pc.id);
    const events = listen();
    const session = await backend.openSerial("COM1", serial, events);
    session.write("\r");
    expect(events.out.join("")).not.toContain("IDF70.1-SW1"); // nothing plugged in yet
    store.connect(ports[17].target!, ports[12].target!); // COM1 and 70.101
    store.connect(ref(store, "IDF70.1-PP", "F17"), ref(store, "IDF70.1-PP", "F24"));
    session.write("\r");
    expect(events.out.join("")).toContain("IDF70.1-SW1");
    session.close();
  });
});
