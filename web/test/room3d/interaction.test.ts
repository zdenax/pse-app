import { livePorts } from "../../src/cli/sim/live-ports";
import { IPv4 } from "../../src/cli/sim/ipv4";
import { NetworkSimulator } from "../../src/cli/sim/network-simulator";
import { loadLab707, patchPanel2sID } from "../../src/core/lab-707";
import { backStep, hintsFor, Interaction, isBackKey, listedPorts, looseDevices, placeOf, rackTemplates, slotTarget, type Target } from "../../src/room3d/interaction";
import { outletTarget } from "../../src/core/desk-panel";
import { outletBehind, outletLines, portLines } from "../../src/room3d/port-info";
import { shortcutFor } from "../../src/ui/shortcuts";
import { makeStore, ref } from "../core/support";

function lab() {
  const store = makeStore();
  loadLab707(store);
  const id = (hostname: string) => store.project.devices.find((d) => d.hostname === hostname)!.id;
  const slots = (rackID: string) => store.project.room!.racks.find((r) => r.id === rackID)!.slots;
  const place = (hostname: string) => placeOf(store.project.room!, id(hostname));
  return { store, hands: new Interaction(store), id, slots, place };
}
const slot = (rackID: string, u: number, sizeU = 1): Target => ({ kind: "slot", rackID, u, sizeU, ok: true });

describe("hands: devices", () => {
  test("take and put elsewhere are one undo step each", () => {
    const { store, hands, id, slots, place } = lab();
    const before = store.project;
    expect(hands.take(id("IDF70.1-R1")).ok).toBe(true);
    expect(hands.held?.hostname).toBe("IDF70.1-R1");
    expect(store.project.room!.spares).toEqual([id("IDF70.1-R1")]);
    expect(hands.take(id("IDF70.1-R2")).message).toContain("už jedno zařízení");
    const inHands = store.project;
    expect(hands.place(slot("IDF70.2", 15)).ok).toBe(true);
    expect(hands.held).toBeNull();
    expect(slots("IDF70.2").at(-1)).toEqual({ u: 15, deviceID: id("IDF70.1-R1") });
    store.undo();
    expect(store.project).toEqual(inHands);
    store.undo();
    expect(store.project).toEqual(before);
    expect(place("IDF70.1-R1")).toBe("slot");
  });

  test("undo while holding empties the hands", () => {
    const { store, hands, id, place } = lab();
    hands.take(id("IDF70.1-R1"));
    store.undo();
    expect(hands.held).toBeNull();
    expect(place("IDF70.1-R1")).toBe("slot");
  });

  test("a cabled device needs a second press; cables and the device go in one undo step", () => {
    const { store, hands, id } = lab();
    store.connect(ref(store, "IDF70.1-SW1", "Fa0/1"), ref(store, "IDF70.1-SW2", "Fa0/1"));
    store.connect(ref(store, "IDF70.1-SW1", "Fa0/2"), ref(store, "IDF70.1-R1", "Fa0/0"));
    // The third cable is the fixed one from Console to the panel.
    const before = store.project;
    const first = hands.take(id("IDF70.1-SW1"));
    expect(first).toMatchObject({ ok: false });
    expect(first.message).toContain("3 kabely");
    expect(store.project).toBe(before);
    // Looking elsewhere withdraws the question.
    hands.aimChanged(null);
    expect(hands.take(id("IDF70.1-SW1")).ok).toBe(false);
    hands.aimChanged(id("IDF70.1-SW1"));
    expect(hands.take(id("IDF70.1-SW1")).ok).toBe(true);
    expect(store.project.links.some((l) => [l.a, l.b].some((end) => end.deviceID === id("IDF70.1-SW1")))).toBe(false);
    store.undo();
    expect(store.project).toEqual(before);
  });

  test("a collision is refused in Czech and the device stays in the hands", () => {
    const { store, hands, id } = lab();
    hands.take(id("IDF70.1-R1"));
    const before = store.project;
    const result = hands.place(slot("IDF70.1", 1));
    expect(result).toEqual({ ok: false, message: "Ve skříni IDF70.1 je od pozice 1 obsazeno." });
    expect(store.project).toEqual(before);
    expect(hands.held?.id).toBe(id("IDF70.1-R1"));
    expect(hands.place(null).ok).toBe(false);
  });

  test("on top of a rack and back, and cancelling leaves it in the storage", () => {
    const { store, hands, id, place } = lab();
    hands.take(id("IDF70.1-R1"));
    expect(hands.place({ kind: "top", rackID: "IDF70.4" }).ok).toBe(true);
    expect(place("IDF70.1-R1")).toBe("top");
    expect(hands.take(id("IDF70.1-R1")).ok).toBe(true);
    expect(hands.cancel().message).toContain("skladu");
    expect(hands.held).toBeNull();
    expect(looseDevices(store.project).map((d) => d.hostname)).toEqual(["IDF70.1-R1"]);
    expect(hands.hold(id("IDF70.1-R1")).ok).toBe(true);
  });

  test("desk PCs stay where they are", () => {
    const { hands, id } = lab();
    expect(hands.take(id("PC01"))).toEqual({ ok: false, message: "Počítače na stolech se nepřenášejí." });
  });

  test("a device from the catalog is created in the hands as one step", () => {
    const { store, hands } = lab();
    const before = store.project;
    const templates = rackTemplates(store.catalog.templates);
    expect(templates.map((t) => t.id)).toContain(patchPanel2sID);
    expect(templates.some((t) => ["hyperv-host", "generic-pc", "generic-ap", "patch-panel-24-cat6a"].includes(t.id))).toBe(false);
    expect(hands.create(templates.find((t) => t.id === "cisco-isr-4321")!).ok).toBe(true);
    expect(hands.held?.templateID).toBe("cisco-isr-4321");
    store.undo();
    expect(store.project).toEqual(before);
    expect(hands.held).toBeNull();
  });

  test("devices deleted in 2D do not block their old place", () => {
    const { store, hands, id } = lab();
    store.removeDevices([id("IDF70.1-R1")]);
    expect(hands.take(id("IDF70.1-R2")).ok).toBe(true);
    expect(hands.slotFor("IDF70.1", 5.5)).toMatchObject({ u: 6, ok: true });
    expect(hands.place(slot("IDF70.1", 6)).ok).toBe(true);
  });
});

describe("slotTarget", () => {
  const rack = { id: "R", wall: "north" as const, order: 0, heightU: 10, top: [], slots: [{ u: 1, deviceID: "a" }, { u: 2, deviceID: "a" }, { u: 5, deviceID: "a" }] };
  const one = () => 1;
  test("the aimed unit when free, the free neighbour when not, red further away", () => {
    expect(slotTarget(rack, 6.5, 1, one)).toEqual({ u: 7, ok: true });
    expect(slotTarget(rack, 1.6, 1, one)).toEqual({ u: 3, ok: true }); // unit 2 is taken
    expect(slotTarget(rack, 0.2, 1, one)).toEqual({ u: 1, ok: false });
  });
  test("two units need a free pair and stay inside the rack", () => {
    expect(slotTarget(rack, 4, 2, one)).toEqual({ u: 3, ok: true });
    expect(slotTarget(rack, 9.9, 2, one)).toEqual({ u: 9, ok: true });
    expect(slotTarget({ ...rack, heightU: 5 }, 4.9, 2, one)).toEqual({ u: 3, ok: true });
  });
});

describe("hands: cables", () => {
  test("PC -> outlet -> panel F -> switch, then ping", () => {
    const { store, hands, id } = lab();
    const outlet = outletTarget(store.project, "70.041")!;
    expect(outlet.mapping).toMatchObject({ rackID: "IDF70.2", panelPort: 5 });
    expect(outlet.ref).toEqual(ref(store, "IDF70.2-PP", "B5"));
    expect(outletLines(store.project, "70.041")).toEqual(["70.041 → IDF70.2 port 5", "volná"]);

    expect(listedPorts(store.project, id("PC03"))).toHaveLength(4); // COM1, COM2, LAN1, LAN2
    const nic = listedPorts(store.project, id("PC03")).find((p) => p.portID === ref(store, "PC03", "LAN2").portID)!;
    expect(hands.clickPort(nic)).toEqual({ ok: true, message: "" });
    expect(hands.pending).toEqual(nic);
    expect(hands.clickPort(outlet.ref!)).toEqual({ ok: true, message: "Zapojeno: PC03 LAN2 → zásuvka 70.041" });
    expect(livePorts(store.project).size).toBe(0); // no patch cord yet

    store.activeCableType = "crossover";
    hands.clickPort(ref(store, "IDF70.2-PP", "F5"));
    hands.clickPort(ref(store, "IDF70.2-SW1", "Fa0/3"));
    expect(store.project.links.at(-1)!.cableType).toBe("crossover");
    expect(outletLines(store.project, "70.041")[1]).toBe("zapojeno: PC03 LAN2");
    const panel = ref(store, "IDF70.2-PP", "F5");
    expect(outletBehind(store.project, panel)).toEqual({
      outlet: "70.041",
      boxID: store.project.room!.floorBoxes.find((box) => box.outlets.includes("70.041"))!.id,
      index: expect.any(Number),
    });
    expect(portLines(store.project, panel, new Set()).join("\n")).toContain("vede do zásuvky 70.041");
    const live = livePorts(store.project);
    const port = ref(store, "IDF70.2-SW1", "Fa0/3");
    expect(live).toEqual(new Set([`${nic.deviceID}|${nic.portID}`, `${port.deviceID}|${port.portID}`]));
    expect(portLines(store.project, port, live)[1]).toContain("linka běží");

    store.connect(ref(store, "PC04", "LAN2"), ref(store, "IDF70.2-SW1", "Fa0/4"));
    store.setAddress(id("PC03"), `port:${nic.portID}`, "10.0.0.3/24");
    store.setAddress(id("PC04"), `port:${ref(store, "PC04", "LAN2").portID}`, "10.0.0.4/24");
    const ping = () => new NetworkSimulator(store.project).ping(id("PC03"), IPv4.parse("10.0.0.4")!).success;
    expect(ping()).toBe(true);
    expect(hands.unplug(panel).ok).toBe(true);
    expect(ping()).toBe(false);
    store.undo();
    expect(ping()).toBe(true);
  });

  test("the fixed wiring is named on the front of the panel, a serial line has no link state", () => {
    const { store } = lab();
    expect(portLines(store.project, ref(store, "IDF70.1-PP", "F24"), new Set()).at(-1)).toBe("vzadu pevně zapojeno: IDF70.1-SW1 Console");
    expect(portLines(store.project, ref(store, "IDF70.1-SW1", "Console"), new Set())[1]).toBe("Konzole · → IDF70.1-PP B24 (konzolový kabel)");
    expect(outletBehind(store.project, ref(store, "IDF70.6-PP1", "F1"))).toMatchObject({ outlet: "70.001", boxID: "PK1" });
    expect(outletBehind(store.project, ref(store, "IDF70.6-PP", "F1"))).toBeNull();
    expect(outletBehind(store.project, ref(store, "IDF70.6-PP", "F5"))).toMatchObject({ outlet: "70.009", boxID: "PK2" });
  });

  test("errors of the store are Czech; the started cable stays in the hand", () => {
    const { store, hands } = lab();
    const [a, b, c] = [ref(store, "IDF70.1-SW1", "Fa0/1"), ref(store, "IDF70.1-SW2", "Fa0/1"), ref(store, "IDF70.1-SW1", "Fa0/2")];
    hands.clickPort(a);
    hands.clickPort(b);
    expect(hands.clickPort(a)).toMatchObject({ ok: false, message: expect.stringContaining("V portu už kabel je") });
    hands.clickPort(c);
    expect(hands.clickPort(b)).toMatchObject({ ok: false, message: expect.stringContaining("port Fa0/1 na zařízení IDF70.1-SW2") });
    expect(hands.clickPort(ref(store, "IDF70.1-SW1", "Fa0/3")).message).toContain("stejného zařízení");
    expect(hands.pending).toEqual(c);
    expect(hands.clickPort({ deviceID: "x", portID: "y" }).message).toContain("už v projektu není");
    expect(hands.cancel().message).toBe("Kabel zrušen.");
    expect(hands.pending).toBeNull();
    expect(hands.unplug(c).ok).toBe(false);
  });

  test("a cable and a device cannot be in the hands together", () => {
    const { store, hands, id } = lab();
    hands.clickPort(ref(store, "IDF70.1-R1", "Fa0/0"));
    expect(hands.take(id("IDF70.1-R2")).ok).toBe(false);
    expect(hands.hold(id("IDF70.1-R2")).ok).toBe(false);
    hands.cancel();
    hands.take(id("IDF70.1-R2"));
    expect(hands.clickPort(ref(store, "IDF70.1-R1", "Fa0/0")).ok).toBe(false);
  });

  test("an outlet goes nowhere while the rack has no panel, and a second panel does not steal its cables", () => {
    const { store, hands, id } = lab();
    const wired = outletTarget(store.project, "70.041")!.ref!;
    store.connect(ref(store, "PC03", "LAN2"), wired);
    hands.create(rackTemplates(store.catalog.templates)[0]);
    hands.place(slot("IDF70.2", 20));
    expect(outletTarget(store.project, "70.041")!.ref).toEqual(wired);
    const { room } = store.project;
    store.setRoom({ ...room!, racks: room!.racks.map((r) => ({ ...r, slots: r.slots.filter((s) => s.deviceID !== id("IDF70.1-PP")) })) });
    expect(outletTarget(store.project, "70.089")!.ref).toBeNull();
    expect(outletLines(store.project, "70.089")[1]).toBe("ve skříni není patch panel");
  });
});

test("hints name only what can be done now", () => {
  const { store, hands, id } = lab();
  const keys = (target: Target | null, console = true) => hintsFor(store.project, hands, target, () => console).map((h) => h.label);
  expect(keys(null)).toEqual(["sklad"]);
  expect(keys({ kind: "device", deviceID: id("IDF70.1-SW1") })).toEqual(["vzít", "konzole", "sklad"]);
  expect(keys({ kind: "device", deviceID: id("IDF70.1-PP") }, false)).toEqual(["vzít", "sklad"]);
  const port = ref(store, "IDF70.1-SW1", "Fa0/1");
  expect(keys({ kind: "port", ref: port })).toEqual(["začít kabel", "vzít", "konzole", "sklad"]);
  hands.clickPort(port);
  expect(keys({ kind: "port", ref: ref(store, "IDF70.1-SW2", "Fa0/1") })).toEqual(["zapojit kabel", "zrušit kabel"]);
  hands.clickPort(ref(store, "IDF70.1-SW2", "Fa0/1"));
  expect(keys({ kind: "port", ref: port })).toEqual(["odpojit kabel", "vzít", "konzole", "sklad"]);
  hands.take(id("IDF70.1-R1"));
  expect(keys({ kind: "slot", rackID: "IDF70.1", u: 12, sizeU: 1, ok: true })[0]).toBe("vložit do IDF70.1, U12");
  expect(keys({ kind: "slot", rackID: "IDF70.1", u: 1, sizeU: 1, ok: false })[0]).toBe("U1 je obsazené");
});

describe("stepping back with Z or Esc", () => {
  test("one press, one step: dialog, cable, mouse", () => {
    expect(backStep({ dialog: true, cable: true, locked: true })).toBe("dialog");
    expect(backStep({ dialog: false, cable: true, locked: true })).toBe("cable");
    expect(backStep({ dialog: false, cable: false, locked: true })).toBe("mouse");
    expect(backStep({ dialog: false, cable: false, locked: false })).toBeNull();
  });

  test("Z is the typed letter (QWERTZ has it on KeyY), alone; with Cmd or Ctrl it stays undo", () => {
    const press = (key: string, code: string, held = {}) => ({ key, code, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...held });
    expect(isBackKey(press("z", "KeyY"))).toBe(true); // Czech QWERTZ
    expect(isBackKey(press("y", "KeyZ"))).toBe(false);
    expect(isBackKey(press("z", "KeyZ"))).toBe(true); // QWERTY
    expect(isBackKey(press("Z", "KeyY", { shiftKey: true }))).toBe(true); // while running
    expect(isBackKey(press("Escape", "Escape"))).toBe(true);
    const undo = press("z", "KeyY", { metaKey: true });
    expect(isBackKey(undo)).toBe(false);
    expect(shortcutFor(undo, true, false)).toBe("undo");
    expect(shortcutFor(press("Z", "KeyY", { metaKey: true, shiftKey: true }), true, false)).toBe("redo");
    expect(isBackKey(press("z", "KeyY", { ctrlKey: true }))).toBe(false);
    expect(shortcutFor(press("z", "KeyY", { ctrlKey: true }), false, false)).toBe("undo");
    expect(shortcutFor(press("z", "KeyY"), true, false)).toBeNull();
  });
});
