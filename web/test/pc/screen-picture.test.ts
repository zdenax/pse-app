import { beforeEach, describe, expect, test, vi } from "vitest";
import { Matrix4, Scene, type Mesh, type MeshBasicMaterial } from "three";
import { loadLab707 } from "../../src/core/lab-707";
import { labPCScreen, usedPCs } from "../../src/pc/lab-pc-screen";
import { ScreenPicture } from "../../src/pc/screen-picture";
import { defaultSettings } from "../../src/pc/putty-settings";
import { MonitorLayer } from "../../src/room3d/monitors";
import type { RoomScene } from "../../src/room3d/scene";
import { makeStore } from "../core/support";

/** A canvas that only remembers the texts written on it, with their colours. */
const written: { text: string; color: string }[] = [];
function fakeCanvas() {
  const state: Record<string, unknown> = {};
  const gradient = { addColorStop() {} };
  const ctx = new Proxy(state, {
    get: (_, key) =>
      key === "measureText" ? (text: string) => ({ width: text.length * 7, fontBoundingBoxAscent: 10, fontBoundingBoxDescent: 3 })
      : key === "fillText" ? (text: string) => void written.push({ text, color: String(state.fillStyle) })
      : /Gradient$/.test(String(key)) ? () => gradient
      : key in state ? state[String(key)]
      : () => {},
  });
  return { width: 0, height: 0, getContext: () => ctx };
}

beforeEach(() => {
  written.length = 0;
  vi.stubGlobal("document", { createElement: fakeCanvas });
  vi.stubGlobal("Path2D", class { roundRect() {} arc() {} });
});

function setup() {
  const store = makeStore();
  loadLab707(store);
  const id = (hostname: string) => store.project.devices.find((d) => d.hostname === hostname)!.id;
  return { store, id, screen: (hostname: string) => labPCScreen(store, id(hostname)) };
}
const texts = () => written.map((item) => item.text);

describe("picture of a PC screen", () => {
  test("shows the windows back to front and the newest rows of a terminal in its colours", async () => {
    const pc = setup().screen("PC11");
    pc.openCmd();
    pc.openHyperV();
    await vi.waitFor(() => expect(pc.desktop.windows).toHaveLength(2));
    const cmd = pc.desktop.windows.find((item) => item.icon === "cmd")!;
    const { model } = (pc.desktop.get(cmd.id)!.content(cmd.id) as { props: { model: { term: { write(text: string): void } } } }).props;
    model.term.write("\x1b[2J\x1b[H" + Array.from({ length: 40 }, (_, i) => `row ${i}`).join("\r\n") + "\r\n\x1b[31mred");
    const picture = new ScreenPicture(pc);
    expect(picture.update()).toBe(true);
    expect(texts()).toContain("row 39");
    expect(texts()).not.toContain("row 3"); // scrolled away
    expect(written.find((item) => item.text === "red")!.color).toBe(defaultSettings.colours[8]);
    expect(texts().indexOf("Virtuální počítače")).toBeGreaterThan(texts().indexOf("row 39")); // Hyper-V is in front
    pc.desktop.focus(cmd.id);
    written.length = 0;
    picture.update();
    expect(texts().indexOf("Virtuální počítače")).toBeLessThan(texts().indexOf("row 39"));
    pc.desktop.minimize(cmd.id);
    written.length = 0;
    picture.update();
    expect(texts()).not.toContain("row 39");
    expect(texts()).toContain("Příkazový řádek"); // still in the taskbar
  });

  test("paints only when something changed", () => {
    const pc = setup().screen("PC11");
    const picture = new ScreenPicture(pc);
    expect(picture.update()).toBe(true);
    expect(picture.update()).toBe(false);
    expect(picture.update(true)).toBe(true);
    pc.openPutty();
    expect(picture.update()).toBe(true);
    expect(texts()).toContain("Host Name (or IP address)");
  });
});

describe("monitors in the room", () => {
  const chunk = { usedPCs, labPCScreen, ScreenPicture };
  type Picture = Mesh<never, MeshBasicMaterial>;

  test("only used PCs are lit; a removed one goes dark and its texture is freed", () => {
    const { store, id, screen } = setup();
    const scene = new Scene();
    const room = { scene, pictures: new Map(store.project.devices.map((d) => [d.id, new Matrix4()])) } as unknown as RoomScene;
    const layer = new MonitorLayer(room, store, 1);
    const lit = () => scene.children.filter((mesh) => mesh.visible) as Picture[]; // the TV is off
    expect(layer.refresh(chunk, false)).toBe(false);
    expect(lit()).toHaveLength(0);
    screen("PC11");
    screen("PC12");
    expect(layer.refresh(chunk, false)).toBe(true);
    expect(layer.refresh(chunk, false)).toBe(false);
    expect(lit()).toHaveLength(2);
    const freed = vi.fn();
    lit()[0].material.map!.addEventListener("dispose", freed);
    store.removeDevices([id("PC11")]);
    expect(layer.refresh(chunk, false)).toBe(true);
    expect(lit()).toHaveLength(1);
    expect(freed).toHaveBeenCalledOnce();
    layer.dispose();
    expect(scene.children).toHaveLength(0);
  });

  test("the TV shows the very picture of the teacher's monitor, turns that PC on, and is blue without it", () => {
    const { store, id } = setup();
    const scene = new Scene();
    const room = { scene, pictures: new Map(store.project.devices.map((d) => [d.id, new Matrix4()])) } as unknown as RoomScene;
    const layer = new MonitorLayer(room, store, 1);
    const [tv] = scene.children as Picture[];
    expect(layer.refresh(chunk, false)).toBe(false);
    expect(tv.visible).toBe(false);
    expect(layer.refresh(chunk, true)).toBe(true);
    expect(layer.isLit(id("PC-UCITEL"))).toBe(true);
    const monitor = scene.children[1] as Picture;
    expect(tv.visible).toBe(true);
    expect(tv.material.map).not.toBeNull();
    expect(tv.material.map).toBe(monitor.material.map);
    expect(layer.refresh(chunk, true)).toBe(false);
    expect(layer.refresh(chunk, false)).toBe(true);
    expect(tv.visible).toBe(false);
    expect(layer.isLit(id("PC-UCITEL"))).toBe(true);
    store.removeDevices([id("PC-UCITEL")]);
    layer.refresh(chunk, true);
    expect(tv.visible).toBe(true);
    expect(tv.material.map).toBeNull();
    layer.dispose();
    expect(scene.children).toHaveLength(0);
  });
});
