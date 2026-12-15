import { patchPanel2s } from "../../src/core/lab-707";
import type { PortRef } from "../../src/core/model";
import { ProjectStore } from "../../src/core/store";
import { collapsePatchPanels } from "../../src/cli/sim/patch-panels";
import { IPv4 } from "../../src/cli/sim/ipv4";
import { NetworkSimulator } from "../../src/cli/sim/network-simulator";
import { CLISession } from "../../src/cli/session";
import { device, ref, makeStore, run } from "./support";

function panel(store: ProjectStore, name: string) {
  store.addDeviceFromTemplate(patchPanel2s, { x: 0, y: 0 }, name);
}
const p = (store: ProjectStore, host: string, port: string): PortRef => ref(store, host, port);

function base() {
  const store = makeStore();
  store.addDevice("cisco-catalyst-2960-24", { x: 0, y: 0 }, "SW1");
  store.addDevice("hyperv-host", { x: 0, y: 0 }, "PC1");
  store.addDevice("generic-pc", { x: 0, y: 0 }, "PC2");
  store.addDevice("generic-pc", { x: 0, y: 0 }, "PC3");
  panel(store, "PP1");
  return store;
}

describe("collapsePatchPanels", () => {
  test("simple pass-through gives one link", () => {
    const store = base();
    store.connect(p(store, "PC1", "NIC Rack"), p(store, "PP1", "B5"));
    store.connect(p(store, "PP1", "F5"), p(store, "SW1", "Fa0/1"));
    const out = collapsePatchPanels(store.project);
    expect(out.links).toHaveLength(1);
    const ends = [out.links[0].a, out.links[0].b].map((e) => `${e.deviceID}|${e.portID}`).sort();
    const want = [p(store, "PC1", "NIC Rack"), p(store, "SW1", "Fa0/1")].map((e) => `${e.deviceID}|${e.portID}`).sort();
    expect(ends).toEqual(want);
    expect(store.project.links).toHaveLength(2); // the input is untouched
  });

  test("chain of two panels", () => {
    const store = base();
    panel(store, "PP2");
    store.connect(p(store, "PC1", "NIC Rack"), p(store, "PP1", "B1"));
    store.connect(p(store, "PP1", "F1"), p(store, "PP2", "B1"));
    store.connect(p(store, "PP2", "F1"), p(store, "SW1", "Fa0/1"));
    const out = collapsePatchPanels(store.project);
    expect(out.links).toHaveLength(1);
    expect(out.links[0].a.deviceID === device(store, "SW1").id || out.links[0].b.deviceID === device(store, "SW1").id).toBe(true);
  });

  test("incomplete pair gives no link; unrelated links stay", () => {
    const store = base();
    store.connect(p(store, "PC1", "NIC Rack"), p(store, "PP1", "B5"));
    store.connect(p(store, "PC2", "eth0"), p(store, "SW1", "Fa0/2"));
    const out = collapsePatchPanels(store.project);
    expect(out.links).toHaveLength(1);
    store.connect(p(store, "PP1", "F6"), p(store, "SW1", "Fa0/1")); // wrong number: front 6 vs back 5
    expect(collapsePatchPanels(store.project).links).toHaveLength(1);
  });

  test("a panel with front ports only is left alone", () => {
    const store = makeStore();
    const front = { ...patchPanel2s, id: "front-only", portGroups: patchPanel2s.portGroups.slice(0, 1), layout: undefined };
    store.addDeviceFromTemplate(front, { x: 0, y: 0 }, "OLD");
    store.addDevice("cisco-catalyst-2960-24", { x: 0, y: 0 }, "SW1");
    store.connect(ref(store, "OLD", "F1"), ref(store, "SW1", "Fa0/1"));
    expect(collapsePatchPanels(store.project)).toBe(store.project);
  });
});

describe("simulation through a patch panel", () => {
  function lab() {
    const store = base();
    store.connect(p(store, "PC1", "NIC Rack"), p(store, "PP1", "B7"));
    store.connect(p(store, "PP1", "F7"), p(store, "SW1", "Fa0/1"));
    store.connect(p(store, "PC2", "eth0"), p(store, "SW1", "Fa0/2"));
    store.setAddress(device(store, "PC1").id, `port:${p(store, "PC1", "NIC Rack").portID}`, "10.0.0.1/24");
    store.setAddress(device(store, "PC2").id, `port:${p(store, "PC2", "eth0").portID}`, "10.0.0.2/24");
    return store;
  }

  test("ping passes the panel", () => {
    const store = lab();
    const sim = new NetworkSimulator(store.project);
    expect(sim.ping(device(store, "PC1").id, IPv4.parse("10.0.0.2")!).success).toBe(true);
  });

  test("ping fails when the back cable is missing", () => {
    const store = lab();
    store.removeLink(store.project.links.find((l) => l.a.portID === p(store, "PC1", "NIC Rack").portID)!.id);
    const sim = new NetworkSimulator(store.project);
    expect(sim.ping(device(store, "PC1").id, IPv4.parse("10.0.0.2")!).success).toBe(false);
  });

  test("CDP through the panel shows nothing (a panel is passive, no neighbor)", () => {
    const store = lab();
    const cli = new CLISession(store, device(store, "SW1").id);
    run(cli, "enable");
    expect(run(cli, "show cdp neighbors")).not.toContain("PP1");
  });
});
