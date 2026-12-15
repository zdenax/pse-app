// Cabinets of the lab room on the 2D canvas: membership, layout without overlaps, joined cables,
// folding as UI state, and a project without a room staying as it was.

import { Catalog } from "../../src/core/catalog";
import { loadLab707, patchPanel2s } from "../../src/core/lab-707";
import type { Device } from "../../src/core/model";
import { devicePanelGrid } from "../../src/core/panel-layout";
import { findDevice } from "../../src/core/project";
import { ProjectStore } from "../../src/core/store";
import { diagramSVG, exportPage } from "../../src/canvas/export";
import { containsPoint, intersects, maxX, maxY, type Rect } from "../../src/canvas/geom";
import { CanvasInput } from "../../src/canvas/input";
import { buildPacketPlan } from "../../src/canvas/packet-animation";
import { RackFolding } from "../../src/canvas/rack-folding";
import { looseDevices, panToShow, rackView, roomGroups, spotBesideCards } from "../../src/canvas/rack-view";
import { DiagramScene, SceneCache, looseFrames } from "../../src/canvas/scene";
import { tooltipLines } from "../../src/canvas/strings";
import { approximateMeasurer, setTextMeasurer } from "../../src/canvas/text";
import { Viewport } from "../../src/ui/viewport";
import { addSwitch, makeStore, port } from "./support";

beforeAll(() => setTextMeasurer(approximateMeasurer));

function lab() {
  const store = new ProjectStore(new Catalog());
  store.snapToGrid = false;
  loadLab707(store);
  const device = (hostname: string): Device => store.project.devices.find((d) => d.hostname === hostname)!;
  const connect = (a: string, pa: string, b: string, pb: string) => store.connect(port(device(a), pa), port(device(b), pb));
  const scene = (...expanded: string[]) =>
    new DiagramScene(
      store.project,
      "physical",
      undefined,
      rackView(store.project, new Set(expanded), looseFrames(store.project)),
    );
  return { store, device, connect, scene };
}

const ids = (store: ProjectStore) => roomGroups(store.project).flat().map((group) => group.id);

function overlaps(frames: Rect[]): number {
  let count = 0;
  frames.forEach((a, i) => frames.slice(i + 1).forEach((b) => (count += intersects(a, b) ? 1 : 0)));
  return count;
}

describe("membership", () => {
  test("rows follow the room: north wall, south wall, desks; every device of the preset once", () => {
    const { store } = lab();
    const rows = roomGroups(store.project);
    expect(rows[0].map((g) => g.title)).toEqual(["IDF70.1", "IDF70.3", "IDF70.5"]);
    expect(rows[1].map((g) => g.title)).toEqual(["IDF70.2", "IDF70.4", "IDF70.6"]);
    const desks = rows.slice(2).flat();
    expect(desks.map((g) => g.id)).toEqual(store.project.room!.desks.map((d) => `desk:${d.id}`));
    const members = rows.flat().flatMap((g) => g.items.map((i) => i.device.id));
    expect(new Set(members).size).toBe(members.length);
    expect(members.length).toBe(store.project.devices.length);
    expect(looseDevices(store.project)).toEqual([]);
  });

  test("several seats per desk, the inventory, deleted and added devices", () => {
    const { store, device } = lab();
    const room = store.project.room!;
    const [first, second, ...others] = room.desks;
    const taken = room.racks[0].slots[7]; // IDF70.1-R3
    store.setRoom({
      ...room,
      desks: [{ ...first, seats: [...first.seats, ...second.seats, {}] }, ...others],
      racks: room.racks.map((rack, i) => (i === 0 ? { ...rack, slots: rack.slots.filter((s) => s !== taken) } : rack)),
      spares: [taken.deviceID, "gone"],
    });
    store.removeDevices([device("IDF70.5-SW2").id]);
    const added = store.addDevice("cisco-2811", { x: 3000, y: 100 });
    const groups = new Map(roomGroups(store.project).flat().map((g) => [g.id, g]));
    const seated = [...first.seats, ...second.seats].flatMap((seat) => seat.deviceID ?? []);
    expect(seated.length).toBeGreaterThan(1);
    expect(groups.get(`desk:${first.id}`)!.items.map((i) => i.device.id)).toEqual(seated);
    expect(groups.get("spares")!.items.map((i) => i.device.id)).toEqual([taken.deviceID]);
    expect(groups.get("rack:IDF70.5")!.items).toHaveLength(7);
    expect(looseDevices(store.project).map((d) => d.id)).toEqual([added.id]);
  });
});

describe("layout", () => {
  test("no two cards overlap and no card covers a loose device, whatever is unfolded", () => {
    const { store } = lab();
    store.addDevice("cisco-catalyst-2960-24", { x: 700, y: 900 });
    store.addDevice("cisco-2811", { x: 300, y: 300 });
    const all = ids(store);
    const racks = all.filter((id) => id.startsWith("rack:"));
    const desks = all.filter((id) => !id.startsWith("rack:"));
    const obstacles = looseFrames(store.project);
    for (let mask = 0; mask < 64; mask++) {
      const expanded = new Set([...racks.filter((_, i) => mask & (1 << i)), ...desks.filter((_, i) => (mask * 7 + i) % 3 === 0)]);
      const view = rackView(store.project, expanded, obstacles);
      expect(view.cards).toHaveLength(all.length);
      expect(overlaps([...view.cards.map((c) => c.frame), ...obstacles])).toBe(0);
    }
  });

  test("an unfolded cabinet: one row per device and free unit, equal panels, all inside the frame", () => {
    const { store, scene } = lab();
    const s = scene("rack:IDF70.3");
    const card = s.card("rack:IDF70.3")!;
    expect(card.units.map((u) => u.u)).toEqual(Array.from({ length: 22 }, (_, i) => i + 1));
    expect(s.nodes.map((n) => n.hostname)).toEqual(
      ["PP", "VMSW", "SW1", "SW2", "SW3", "R1", "R2", "R3"].map((x) => `IDF70.3-${x}`),
    );
    expect(new Set(s.nodes.map((n) => n.bodyRect.width)).size).toBe(1);
    expect(new Set(s.nodes.map((n) => n.bodyRect.x)).size).toBe(1);
    expect(overlaps(s.nodes.map((n) => n.bounds))).toBe(0);
    for (const { bounds } of s.nodes) {
      expect(containsPoint(card.frame, bounds)).toBe(true);
      expect(maxX(bounds)).toBeLessThan(maxX(card.frame));
      expect(maxY(bounds)).toBeLessThan(maxY(card.frame));
    }
    // The stored positions are untouched.
    expect(store.project.devices[0].position).toEqual({ x: 120, y: 100 });
  });

  test("helpers: bringing a card into view and a spot for a new device", () => {
    const view = { width: 1000, height: 800 };
    expect(panToShow({ x: 100, y: 100, width: 200, height: 200 }, view)).toEqual({ x: 0, y: 0 });
    expect(panToShow({ x: 900, y: -50, width: 200, height: 200 }, view)).toEqual({ x: -124, y: 74 });
    expect(panToShow({ x: 100, y: 100, width: 5000, height: 10 }, view)).toEqual({ x: -76, y: 0 });
    const { store } = lab();
    const racks = rackView(store.project, new Set());
    const spot = spotBesideCards(racks, { x: 400, y: 300 });
    expect(racks.cards.some((c) => containsPoint(c.frame, spot))).toBe(false);
    expect(spotBesideCards(racks, { x: 5000, y: 0 })).toEqual({ x: 5000, y: 0 });
  });
});

describe("cables of folded cards", () => {
  function cabled() {
    const l = lab();
    const inside = l.connect("IDF70.1-SW1", "Gi0/1", "IDF70.1-SW2", "Gi0/1");
    const first = l.connect("IDF70.1-SW1", "Gi0/2", "IDF70.3-SW1", "Gi0/2");
    const reversed = l.connect("IDF70.3-SW2", "Gi0/2", "IDF70.1-SW2", "Gi0/2");
    const far = l.connect("IDF70.1-SW3", "Gi0/1", "IDF70.5-SW3", "Gi0/1");
    return { ...l, inside, first, reversed, far };
  }

  test("joined per pair with a number; inner cables are not drawn; ends lie on the frames", () => {
    const { scene, first, reversed, far } = cabled();
    const s = scene();
    expect(s.links.map((l) => l.memberIDs)).toEqual([[first.id, reversed.id], [far.id]]);
    expect(s.links.map((l) => l.count?.text)).toEqual(["2×", undefined]);
    expect(s.links[0].start.x).toBeCloseTo(maxX(s.card("rack:IDF70.1")!.frame));
    expect(s.links[0].end.x).toBeCloseTo(s.card("rack:IDF70.3")!.frame.x);
    expect(s.cards.some((c) => intersects(c.frame, s.links[0].count!.rect))).toBe(false);
    // The line to IDF70.5 runs in another lane than the one to IDF70.3.
    expect(Math.abs(s.links[1].start.y - s.links[0].start.y)).toBeGreaterThanOrEqual(12);
    expect(s.cards.map((c) => c.cableCount).slice(0, 3)).toEqual([4 + 3, 2 + 3, 1 + 3]); // and 3 consoles wired to the panel in each
    expect(s.hitTest(s.links[0].count!.center, 5)).toEqual({ kind: "link", ids: [first.id, reversed.id] });
  });

  test("one end unfolded: the cable goes from its port to the edge of the card", () => {
    const { scene, device, first, inside } = cabled();
    const s = scene("rack:IDF70.1");
    const line = s.links.find((l) => l.id === first.id)!;
    expect(line.memberIDs).toEqual([first.id]);
    expect(line.start).toEqual(s.portCenter(port(device("IDF70.1-SW1"), "Gi0/2")));
    expect(line.end.x).toBeCloseTo(s.card("rack:IDF70.3")!.frame.x);
    expect([line.labelA?.text, line.labelB]).toEqual(["Gi0/2", null]);
    expect(s.links.some((l) => l.id === inside.id)).toBe(true);
    expect(s.links.every((l) => l.count === undefined)).toBe(true);
  });

  test("tooltip lists the cables; a packet runs along the joined line in the right direction", () => {
    const { store, scene, device, first, reversed } = cabled();
    expect(tooltipLines({ kind: "link", ids: [first.id, reversed.id] }, store.project)).toEqual([
      "2 kabely",
      "IDF70.1-SW1 Gi0/2 – IDF70.3-SW1 Gi0/2",
      "IDF70.3-SW2 Gi0/2 – IDF70.1-SW2 Gi0/2",
    ]);
    const s = scene();
    const from = device("IDF70.3-SW2").id;
    const to = device("IDF70.1-SW2").id;
    const step = { linkID: reversed.id, fromDevice: from, toDevice: to };
    const trace = { kind: "ping", deviceID: from, forward: [{ fromDevice: from, toDevice: to, links: [step] }], back: [] };
    const plan = buildPacketPlan(s, store.project, { ...trace, success: true, failedAt: null })!;
    expect(plan.legs[0].from).toEqual(s.links[0].end);
    expect(plan.legs[0].to).toEqual(s.links[0].start);
    const lost = buildPacketPlan(s, store.project, { ...trace, forward: [], success: false, failedAt: from })!;
    expect(containsPoint(s.card("rack:IDF70.3")!.frame, lost.failure!)).toBe(true);
  });
});

describe("canvas input with cabinets", () => {
  function setup() {
    const l = lab();
    const folding = new RackFolding(l.store);
    const cache = new SceneCache();
    const viewport = new Viewport();
    viewport.setViewSize({ width: 3000, height: 3000 });
    let now = 0;
    const input: CanvasInput = new CanvasInput({
      store: l.store,
      viewport,
      scene: () =>
        cache.scene(l.store.project, l.store.viewMode, folding.expanded, input.interaction.kind === "draggingItems"),
      scheduler: { now: () => now, later: () => () => {} },
      host: { toggleCard: (id) => folding.toggle(id) },
    });
    const click = (at: { x: number; y: number }, clickCount = 1) => {
      now += 1000;
      input.pointerDown(at, { clickCount, extending: false, panModifier: false });
      input.pointerUp(at);
    };
    const portAt = (host: string, name: string) => input.scene.portCenter(port(l.device(host), name))!;
    const inCard = (id: string) => {
      const { frame } = input.scene.card(id)!;
      return { x: frame.x + 100, y: maxY(frame) - 5 };
    };
    return { ...l, folding, input, click, portAt, inCard };
  }

  test("double-click, the button and the menu fold and unfold; no undo step, nothing saved", () => {
    const { store, folding, input, click, inCard } = setup();
    const before = store.serialize();
    click(inCard("rack:IDF70.6"), 2);
    expect([...folding.expanded]).toEqual(["rack:IDF70.6"]);
    const { toggle } = input.scene.card("rack:IDF70.6")!;
    const button = { x: toggle.x + 5, y: toggle.y + 5 };
    click(button);
    expect(folding.expanded.size).toBe(0);
    const menu = input.contextMenu(inCard("desk:S1"))!;
    expect(menu[0]).toMatchObject({ kind: "item", label: "Rozbalit" });
    (menu[0] as { action: () => void }).action();
    expect([...folding.expanded]).toEqual(["desk:S1"]);
    expect(store.serialize()).toBe(before);
    store.undo();
    expect(store.project.devices).toEqual([]);
  });

  test("a double-click on the button toggles once", () => {
    const { folding, input } = setup();
    const { toggle } = input.scene.card("rack:IDF70.6")!;
    const at = { x: toggle.x + 5, y: toggle.y + 5 };
    for (const clickCount of [1, 2]) {
      input.pointerDown(at, { clickCount, extending: false, panModifier: false });
      input.pointerUp(at);
    }
    expect(folding.expanded.size).toBe(1);
  });

  test("a cable between two unfolded cabinets, port to port", () => {
    const { store, folding, input, click, portAt, device } = setup();
    folding.toggle("rack:IDF70.6");
    folding.toggle("rack:IDF70.2");
    click(portAt("IDF70.6-SW1", "Fa0/5"));
    expect(store.pendingPort).toEqual(port(device("IDF70.6-SW1"), "Fa0/5"));
    click(portAt("IDF70.2-PP", "F3"));
    expect(store.project.links.at(-1)).toMatchObject({
      a: port(device("IDF70.6-SW1"), "Fa0/5"),
      b: port(device("IDF70.2-PP"), "F3"),
    });
    const line = input.scene.links.find((l) => l.id === store.project.links.at(-1)!.id)!;
    expect(line.start).toEqual(portAt("IDF70.6-SW1", "Fa0/5"));
    expect(line.end).toEqual(portAt("IDF70.2-PP", "F3"));
  });

  describe("putting devices into cabinets", () => {
    const slots = (l: ReturnType<typeof setup>, rackID: string) =>
      Object.fromEntries(
        l.store.project.room!.racks.find((r) => r.id === rackID)!.slots.map((s) => [l.store.project.devices.find((d) => d.id === s.deviceID)!.hostname, s.u]),
      );
    const iconOf = (l: ReturnType<typeof setup>, id: string) => {
      const { iconRect } = l.input.scene.node(id)!;
      return { x: iconRect.x + 5, y: iconRect.y + 5 };
    };
    const rowOf = (l: ReturnType<typeof setup>, rackID: string, u: number) => {
      const { rect } = l.input.scene.card(`rack:${rackID}`)!.units.find((unit) => unit.u === u)!;
      return { x: rect.x + 60, y: rect.y + rect.height / 2 };
    };
    const drag = (l: ReturnType<typeof setup>, from: { x: number; y: number }, to: { x: number; y: number }, drop = true) => {
      l.input.pointerDown(from, { clickCount: 1, extending: false, panModifier: false });
      l.input.pointerDragged({ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 });
      l.input.pointerDragged(to);
      if (drop) l.input.pointerUp(to);
    };
    const free = 12; // PP, VM switch, 3 switches and 3 routers are in U1...U8

    test("from the palette: the unit under the pointer, folded or not, one undo step", () => {
      const l = setup();
      const { store, input, folding } = l;
      const before = store.project;
      folding.toggle("rack:IDF70.1");
      input.dragOver(rowOf(l, "IDF70.1", free), "cisco-2811");
      expect(input.rackDrop).toMatchObject({ rackID: "IDF70.1", u: free });
      expect(input.dropGhost).toBeNull();
      expect(input.drop(rowOf(l, "IDF70.1", free), "cisco-2811")).toBe(true);
      const added = store.project.devices.at(-1)!;
      expect(slots(l, "IDF70.1")[added.hostname]).toBe(free);
      expect(store.selection).toEqual([{ kind: "device", id: added.id }]);
      expect(input.rackDrop).toBeNull();
      store.undo();
      expect(store.project).toEqual(before);

      // An occupied unit gives way to the nearest free one; a server takes two units.
      input.drop(rowOf(l, "IDF70.1", 1), "generic-server");
      expect(slots(l, "IDF70.1")[store.project.devices.at(-1)!.hostname]).toBe(9);
      const folded = input.scene.card("rack:IDF70.2")!.frame;
      input.drop({ x: folded.x + 100, y: folded.y + 10 }, "cisco-2811");
      expect(slots(l, "IDF70.2")[store.project.devices.at(-1)!.hostname]).toBe(9);
    });

    test("a full cabinet refuses; a PC goes beside the cards as before", () => {
      const l = setup();
      const { store, input } = l;
      const room = store.project.room!;
      store.setRoom({ ...room, racks: room.racks.map((r) => ({ ...r, heightU: 8 })) });
      const at = l.inCard("rack:IDF70.1");
      input.dragOver(at, "cisco-2811");
      expect(input.rackDrop!.u).toBeNull();
      const before = store.project;
      expect(input.drop(at, "cisco-2811")).toBe(false);
      expect(input.feedback).toContain("není 1 U volného místa");
      expect(store.project).toBe(before);
      const cards = input.scene.cards.map((card) => card.frame);
      expect(input.drop(at, "generic-pc")).toBe(true);
      expect(store.project.room).toBe(before.room);
      // It lands right of IDF70.1, which stays where it was.
      expect(input.scene.cards[0].frame).toEqual(cards[0]);
      expect(input.scene.node(store.project.devices.at(-1)!.id)!.bounds.x).toBeGreaterThan(maxX(cards[0]));
    });

    test("a loose device is dragged in, keeps its cables and its place of the logical view", () => {
      const l = setup();
      const { store, input, folding, device } = l;
      const loose = store.addDevice("cisco-2811", { x: 2500, y: 300 });
      store.connect(port(loose, "Fa0/0"), port(device("IDF70.1-SW1"), "Fa0/1"));
      folding.toggle("rack:IDF70.1");
      const before = store.project;
      drag(l, iconOf(l, loose.id), rowOf(l, "IDF70.1", free));
      expect(slots(l, "IDF70.1")[loose.hostname]).toBe(free);
      expect(store.project.links).toEqual(before.links);
      expect(findDevice(store.project, loose.id)!.position).toEqual(loose.position);
      store.undo();
      expect(store.project).toEqual(before);
      drag(l, iconOf(l, loose.id), { x: 2535, y: 345 });
      expect(slots(l, "IDF70.1")[loose.hostname]).toBeUndefined();
      expect(input.interaction.kind).toBe("idle");
    });

    test("a switch moves within its cabinet, to another one and out; its fixed console cable follows", () => {
      const l = setup();
      const { store, folding, device } = l;
      folding.toggle("rack:IDF70.1");
      folding.toggle("rack:IDF70.3");
      const sw = device("IDF70.1-SW1");
      const console = () => {
        const link = store.project.links.find((x) => [x.a, x.b].some((e) => e.deviceID === sw.id && e.portID === port(sw, "Console").portID));
        const far = link && (link.a.deviceID === sw.id ? link.b : link.a);
        return far && store.project.devices.find((d) => d.id === far.deviceID)!.hostname;
      };
      const links = store.project.links;
      drag(l, iconOf(l, sw.id), rowOf(l, "IDF70.1", free));
      expect(slots(l, "IDF70.1")[sw.hostname]).toBe(free);
      expect(store.project.links).toEqual(links);

      // IDF70.3 has its own three switches on the panel: no console port is left there.
      store.removeDevices([device("IDF70.3-SW1").id]);
      drag(l, iconOf(l, sw.id), rowOf(l, "IDF70.3", free));
      expect(slots(l, "IDF70.3")[sw.hostname]).toBe(free);
      expect(console()).toBe("IDF70.3-PP");

      // Put down at the edge of the cabinet: the device makes way, not the cabinet.
      const before = store.project;
      const card = l.input.scene.card("rack:IDF70.3")!.frame;
      drag(l, iconOf(l, sw.id), { x: maxX(card) + 3, y: card.y + 300 });
      expect(l.input.scene.card("rack:IDF70.3")!.frame.x).toBe(card.x);
      expect(l.input.scene.node(sw.id)!.bounds.x).toBeGreaterThan(maxX(l.input.scene.card("rack:IDF70.3")!.frame));
      store.undo();
      expect(store.project).toEqual(before);

      drag(l, iconOf(l, sw.id), { x: 2700, y: 2700 });
      expect(store.project.room!.racks.flatMap((r) => r.slots).some((s) => s.deviceID === sw.id)).toBe(false);
      expect(findDevice(store.project, sw.id)!.position).toEqual(store.snap({ x: 2700, y: 2700 }));
      expect(console()).toBeUndefined();
      store.undo();
      expect(console()).toBe("IDF70.3-PP");
    });

    test("Esc, a desk and a click change nothing; a PC stays at its desk; arrows do not move what is in a cabinet", () => {
      const l = setup();
      const { store, input, folding, device, click } = l;
      folding.toggle("rack:IDF70.1");
      folding.toggle("desk:S1");
      const r1 = device("IDF70.1-R1");
      const before = store.project;
      click(iconOf(l, r1.id));
      drag(l, iconOf(l, r1.id), rowOf(l, "IDF70.1", free), false);
      expect(input.rackDrop!.u).toBe(free);
      input.cancelCurrentOperation();
      expect(input.rackDrop).toBeNull();
      input.pointerUp(rowOf(l, "IDF70.1", free));
      drag(l, iconOf(l, r1.id), l.inCard("desk:S2"));
      drag(l, iconOf(l, device("PC01").id), rowOf(l, "IDF70.1", free));
      store.select({ kind: "device", id: r1.id });
      expect(input.nudge(1, 0)).toBe(false);
      expect(store.project).toBe(before);
    });
  });

  test("folding deselects what it hides; a device selected elsewhere unfolds its cabinet", () => {
    const { store, folding, device } = setup();
    const id = device("IDF70.3-SW2").id;
    expect(folding.reveal(id)).toBe(true);
    expect(folding.reveal(id)).toBe(false);
    store.select({ kind: "device", id });
    folding.collapseAll();
    expect(store.selection).toEqual([]);
    folding.expandAll();
    expect([...folding.expanded]).toEqual(ids(store));
  });
});

describe("what does not change", () => {
  test("a project without a room draws the same scene and export", () => {
    const store = makeStore();
    const a = addSwitch(store, "SW1", { x: 400, y: 300 });
    const b = addSwitch(store, "SW2", { x: 400, y: 600 });
    store.connect(port(a, "Fa0/2"), port(b, "Fa0/1"));
    const plain = new DiagramScene(store.project, "physical");
    const scene = new SceneCache().scene(store.project, "physical", new Set(["rack:x"]));
    expect(scene.cards).toEqual([]);
    expect(scene.nodes).toEqual(plain.nodes);
    expect(scene.links).toEqual(plain.links);
    expect(scene.contentBounds).toEqual(plain.contentBounds);
    const page = exportPage(store.project, "physical", new Set());
    expect(diagramSVG(store.project, "physical", { page })).toBe(diagramSVG(store.project, "physical"));
  });

  test("the logical view and the export of a room", () => {
    const { store } = lab();
    const logical = new SceneCache().scene(store.project, "logical", new Set());
    expect(logical.cards).toEqual([]);
    expect(logical.nodes).toHaveLength(store.project.devices.length);
    const svg = diagramSVG(store.project, "physical", {
      page: exportPage(store.project, "physical", new Set(["rack:IDF70.6"])),
    });
    expect(svg).toContain("IDF70.6-SW1");
    expect(svg).toContain(">IDF70.5<");
    expect(svg).not.toContain("IDF70.5-SW1");
  });
});

test("patch panel: the back ports are under the front ones and the panel is one row wide", () => {
  const { device } = lab();
  const panel = device("IDF70.1-PP");
  expect(panel.templateID).toBe(patchPanel2s.id);
  const grid = devicePanelGrid(panel);
  for (let i = 0; i < 24; i++) {
    expect(panel.ports[i].name.slice(1)).toBe(panel.ports[i + 24].name.slice(1));
    expect([grid.slots[i].row, grid.slots[i + 24].row]).toEqual([0, 1]);
    expect(grid.slots[i].x).toBe(grid.slots[i + 24].x);
  }
  expect(grid.width).toBeLessThan(26);
  expect(grid.sections).toHaveLength(1);
});
