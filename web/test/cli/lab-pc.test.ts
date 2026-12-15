// The PC of the classroom as an end device: the serial console through the panels, and virtual machines
// behind its virtual switches with 802.1q tags.

import { CLISession } from "../../src/cli/session";
import { livePorts } from "../../src/cli/sim/live-ports";
import { IPv4 } from "../../src/cli/sim/ipv4";
import { NetworkSimulator } from "../../src/cli/sim/network-simulator";
import { serialPeer } from "../../src/cli/sim/serial";
import { roomGroups } from "../../src/canvas/rack-view";
import { deskPanelPorts } from "../../src/core/desk-panel";
import { addVirtualMachine, connectVirtualNIC, removeVirtualMachine, virtualMachines } from "../../src/core/lab-pc";
import { loadLab707 } from "../../src/core/lab-707";
import { validateProject } from "../../src/core/project-io";
import { placeOf } from "../../src/room3d/interaction";
import { makeStore, ref } from "../core/support";

function lab() {
  const store = makeStore();
  loadLab707(store);
  const at = (hostname: string, port: string) => ref(store, hostname, port);
  const id = (hostname: string) => store.project.devices.find((d) => d.hostname === hostname)!.id;
  /** A cord on the panel of the desk, between two of its labels. */
  const cord = (deskID: string, a: string, b: string) => {
    const target = (label: string) => deskPanelPorts(store.project, deskID).find((p) => p.label === label)!.target!;
    store.connect(target(a), target(b), "straight");
  };
  const address = (hostname: string, port: string, cidr: string) => store.setAddress(id(hostname), `port:${at(hostname, port).portID}`, cidr);
  const ping = (from: string, to: string) => new NetworkSimulator(store.project).ping(id(from), IPv4.parse(to)!).success;
  return { store, at, id, cord, address, ping };
}

describe("serial console", () => {
  test("COM1 -> 70.101 at the desk of PK7, 101 -> 24 in the cabinet: the console of SW1", () => {
    const { store, at, id, cord } = lab();
    const com = at("PC11", "COM1");
    expect(serialPeer(store.project, com)).toMatchObject({ kind: "none", message: "Do COM1 není zapojený žádný kabel." });
    cord("S6", "COM1", "70.101");
    expect(serialPeer(store.project, com)).toEqual({
      kind: "open",
      at: at("IDF70.1-PP", "F17"),
      message: "Kabel z COM1 končí na panelu IDF70.1-PP v portu F17, ze kterého nic dál nevede.",
    });
    store.connect(at("IDF70.1-PP", "F17"), at("IDF70.1-PP", "F24"), "straight"); // both ends on one panel
    const peer = serialPeer(store.project, com);
    expect(peer).toEqual({ kind: "console", at: at("IDF70.1-SW1", "Console"), message: "COM1 je připojený na konzoli zařízení IDF70.1-SW1." });
    expect(new CLISession(store, id("IDF70.1-SW1")).prompt).toContain(">");
    expect(livePorts(store.project).size).toBe(0);
    expect(validateProject(store.project)).toEqual([]);
  });

  test("a path through two panels, the way back, and the file keeps the cord within one panel", () => {
    const { store, at, cord } = lab();
    cord("S5", "COM2", "70.073");
    store.connect(at("IDF70.3-PP", "F5"), at("IDF70.2-PP", "F23"), "straight");
    expect(serialPeer(store.project, at("PC09", "COM2"))).toMatchObject({ kind: "console", at: at("IDF70.2-SW2", "Console") });
    expect(serialPeer(store.project, at("IDF70.2-SW2", "Console"))).toMatchObject({ kind: "com", at: at("PC09", "COM2") });
    store.connect(at("IDF70.1-PP", "F17"), at("IDF70.1-PP", "F24"), "straight");
    const links = store.project.links;
    store.openText(store.serialize());
    expect(store.openIssues).toEqual([]);
    expect(store.project.links).toEqual(links);
    expect(() => store.connect(at("IDF70.1-SW1", "Fa0/1"), at("IDF70.1-SW1", "Fa0/2"))).toThrow("stejného zařízení");
  });

  test("a serial line in Fa0/10 or in another COM port is not a console, and no link comes up", () => {
    const { store, at, cord } = lab();
    cord("S6", "COM1", "70.101");
    store.connect(at("IDF70.1-PP", "F17"), at("IDF70.1-SW1", "Fa0/10"), "straight");
    const peer = serialPeer(store.project, at("PC11", "COM1"));
    expect(peer).toMatchObject({ kind: "notConsole", at: at("IDF70.1-SW1", "Fa0/10") });
    expect(peer.message).toBe("Kabel z COM1 končí v IDF70.1-SW1 Fa0/10, a to je síťový port. Sériová linka funguje jen s portem Console, ne se síťovým.");
    expect(livePorts(store.project).size).toBe(0);
    store.connect(at("PC01", "COM1"), at("PC02", "COM2"));
    expect(serialPeer(store.project, at("PC01", "COM1"))).toMatchObject({ kind: "com", at: at("PC02", "COM2") });
  });
});

describe("virtual machines", () => {
  /** PC11 (desk of PK7) with LAN2 -> 70.104 -> port 21 ("All") of the VM switch, a router in its port 1. */
  function wired() {
    const l = lab();
    l.cord("S6", "LAN2", "70.104");
    l.store.connect(l.at("IDF70.1-PP", "F20"), l.at("IDF70.1-VMSW", "Port 21"));
    l.store.connect(l.at("IDF70.1-R1", "Fa0/0"), l.at("IDF70.1-VMSW", "Port 1"));
    l.address("IDF70.1-R1", "Fa0/0", "10.1.1.1/24");
    return l;
  }

  test("tag 2011 leaves the PC tagged and reaches port 1 of the VM switch untagged; another tag does not", () => {
    const { store, id, at, address, ping } = wired();
    const vm = addVirtualMachine(store, id("PC11"), "generic-pc", { network: "rack", vlan: 2011 });
    expect(vm.hostname).toBe("PC11-VM1");
    address("PC11-VM1", "eth0", "10.1.1.5/24");
    expect(ping("PC11-VM1", "10.1.1.1")).toBe(true);
    expect(ping("IDF70.1-R1", "10.1.1.5")).toBe(true);
    // The same from the command line of the machine, along the real cables.
    expect(new CLISession(store, vm.id).execute("ping 10.1.1.1")).toContain("Reply from 10.1.1.1");
    const route = new NetworkSimulator(store.project).ping(vm.id, IPv4.parse("10.1.1.1")!).forward.segments[0].links;
    expect(route.map((step) => step.toDevice)).toEqual([id("PC11"), id("IDF70.1-VMSW"), id("IDF70.1-R1")]);

    const nic = at("PC11-VM1", "eth0");
    for (const [connection, works] of [
      [{ network: "rack", vlan: 2012 }, false],
      [{ network: "rack" }, false],
      [{ network: "internet", vlan: 2011 }, false],
      [{ network: "rack", vlan: 2011 }, true],
    ] as const) {
      connectVirtualNIC(store, nic, connection);
      expect(ping("PC11-VM1", "10.1.1.1")).toBe(works);
    }
    store.removeLink(store.project.links.find((l) => l.a.portID === at("IDF70.1-PP", "F20").portID)!.id);
    expect(ping("PC11-VM1", "10.1.1.1")).toBe(false);
  });

  test("untagged machines share the network with the card of the PC; a machine in an access port needs no tag", () => {
    const { store, id, at, cord, address, ping } = lab();
    cord("S6", "LAN2", "70.104");
    store.connect(at("IDF70.1-PP", "F20"), at("IDF70.1-VMSW", "Port 2"));
    store.connect(at("IDF70.1-R1", "Fa0/0"), at("IDF70.1-VMSW", "Port 21"));
    addVirtualMachine(store, id("PC11"), "generic-pc", { network: "rack" });
    addVirtualMachine(store, id("PC11"), "generic-server", { network: "rack" });
    address("PC11", "LAN2", "10.2.2.1/24");
    address("PC11-VM1", "eth0", "10.2.2.2/24");
    address("PC11-VM2", "eth0", "10.2.2.3/24");
    expect([ping("PC11-VM1", "10.2.2.1"), ping("PC11-VM1", "10.2.2.3"), ping("PC11", "10.2.2.3")]).toEqual([true, true, true]);
    expect(livePorts(store.project).has(`${id("PC11")}|${at("PC11", "LAN2").portID}`)).toBe(true);
    // The command line of the PC shows its two cards only.
    const ipconfig = new CLISession(store, id("PC11")).execute("ipconfig");
    expect(ipconfig.match(/adapter .*:/g)).toEqual(["adapter LAN1:", "adapter LAN2:"]);
  });

  test("one undo step each; the machine belongs to its PC after saving and stands on its desk", () => {
    const { store, id } = lab();
    const before = store.project;
    const vm = addVirtualMachine(store, id("PC11"), "opnsense-vm", { network: "internet", vlan: 5 });
    connectVirtualNIC(store, { deviceID: vm.id, portID: vm.ports[1].id }, { network: "rack", vlan: 2011 });
    store.openText(store.serialize());
    const [machine] = virtualMachines(store.project, id("PC11"));
    expect(machine.device.hostname).toBe("PC11-VM1");
    expect(machine.nics.map((nic) => [nic.port.name, nic.network, nic.vlan])).toEqual([
      ["hn0 WAN", "internet", 5], ["hn1 LAN", "rack", 2011], ["hn2 OPT1", null, null],
    ]);
    expect(placeOf(store.project.room!, vm.id)).toBe("desk");
    const card = roomGroups(store.project).flat().find((group) => group.id === "desk:S6")!;
    expect(card.items.map((item) => item.device.hostname)).toEqual(["PC11", "PC11-VM1", "PC12"]);
    const running = store.project;
    removeVirtualMachine(store, vm.id);
    expect(virtualMachines(store.project, id("PC11"))).toEqual([]);
    expect(store.project.devices).toEqual(before.devices); // the tags are gone from the virtual switch, too
    expect(store.project.links).toEqual(before.links);
    store.undo();
    expect(store.project).toEqual(running);
  });

  test("refused in Czech, nothing changes", () => {
    const { store, id } = lab();
    const before = store.project;
    const add = (host: string, template: string, vlan?: number) => () => addVirtualMachine(store, host, template, { network: "rack", vlan });
    expect(add(id("IDF70.1-SW1"), "generic-pc")).toThrow("jen na počítači u stolu");
    expect(add(id("PC01"), "cisco-2811")).toThrow("není virtuální počítač");
    expect(add(id("PC01"), "generic-pc", 4095)).toThrow("1 až 4094");
    expect(store.project).toEqual(before);
    for (let i = 0; i < 8; i++) add(id("PC01"), "generic-pc")();
    expect(add(id("PC01"), "generic-pc")).toThrow("portů obsazených");
    expect(virtualMachines(store.project, id("PC01"))).toHaveLength(8);
  });
});
