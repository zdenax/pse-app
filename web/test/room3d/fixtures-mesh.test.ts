import { Group, MeshBasicMaterial, Raycaster, Vector3 } from "three";
import { Bag } from "../../src/room3d/bag";
import { fixtures, type Fixture } from "../../src/room3d/fixtures";
import { FixturesLayer } from "../../src/room3d/fixtures-mesh";
import type { Materials } from "../../src/room3d/materials";
import { RoomLight } from "../../src/room3d/room-light";

const material = new MeshBasicMaterial();
const door: Fixture = { kind: "door", id: "7.07-7.09" };

function layer() {
  const parent = new Group();
  const bag = new Bag();
  const light = new RoomLight(material);
  const fx = new FixturesLayer(parent, { satin: material, metal: material, glass: material } as unknown as Materials, bag, light);
  /** The fixture a ray from `from` towards `to` meets first, and whether the leaf stops it before `to`. */
  const aim = (from: [number, number, number], to: [number, number, number]) => {
    parent.updateMatrixWorld(true);
    const origin = new Vector3(...from);
    const ray = new Raycaster(origin, new Vector3(...to).sub(origin).normalize(), 0, origin.distanceTo(new Vector3(...to)));
    return { hit: ray.intersectObjects(fx.hits, false)[0]?.object.userData.fixture as Fixture | undefined, stopped: ray.intersectObjects(fx.occluders, false).length > 0 };
  };
  return { fx, light, aim, bag };
}

test("the closed leaf stops the aim through the doorway, the open one is hit in 7.09; it moves in steps", () => {
  const { fx, light, aim } = layer();
  const through = () => aim([6.7, 1.5, 4], [6.7, 1.5, 1]);
  expect(through()).toEqual({ hit: undefined, stopped: false });
  expect(aim([6.9, 1.5, 3.4], [5.9, 1.3, 2])).toEqual({ hit: door, stopped: true });

  fixtures.use(door, null);
  expect(fx.moving).toBe(true);
  expect(fx.doorState).toBe("moving");
  fx.step(0.3);
  expect(fx.moving).toBe(true);
  fx.step(0.31);
  expect(fx.moving).toBe(false);
  expect(fx.doorState).toBe("closed");
  expect(through()).toEqual({ hit: door, stopped: true });
  expect(aim([6.7, 1.5, 1], [6.7, 1.5, 4]).hit).toEqual(door);

  // A new 3D view (after a trip to 2D) starts where the room was left, without a movement.
  const again = layer();
  expect(again.fx.doorState).toBe("closed");
  expect(again.fx.moving).toBe(false);
  fixtures.use(door, null);
  fx.step(Infinity);
  expect(fx.doorState).toBe("open");
  expect(light.lampsOf("7.07")).toBe(1);
});

test("switches, the narrow window sash and the locked doors can be aimed at; a handle returns by itself", () => {
  const { fx, light, aim, bag } = layer();
  expect(aim([6, 1.6, 4], [5.95, 1.1, 2.79]).hit).toEqual({ kind: "light", id: "7.07" });
  expect(aim([6, 1.6, 4], [5.5, 1.1, 2.79]).hit).toBeUndefined();
  expect(aim([7, 1.6, 1.5], [7.81, 1.12, 2]).hit).toEqual({ kind: "light", id: "7.09" });
  expect(aim([1.5, 1.6, 3.8], [-0.3, 2, 3.8]).hit).toEqual({ kind: "window", id: "7.07-1" });
  expect(aim([1.5, 1.6, 4.7], [-0.3, 2, 4.7]).hit).toBeUndefined(); // the wide part is fixed
  expect(aim([7, 1.6, 1.4], [7.81, 1.2, 1.4]).hit).toEqual({ kind: "locked", id: "7.09-corridor" });

  fixtures.use({ kind: "locked", id: "7.09-corridor" }, null);
  expect(fx.moving).toBe(true);
  fx.step(1);
  expect(fx.moving).toBe(false);

  fixtures.use({ kind: "light", id: "7.09" }, null);
  fx.step(0.1);
  expect(light.lampsOf("7.09")).toBeGreaterThan(0);
  expect(light.lampsOf("7.09")).toBeLessThan(1);
  fx.step(1);
  expect([light.lampsOf("7.09"), light.lampsOf("7.07")]).toEqual([0, 1]);
  fixtures.use({ kind: "light", id: "7.09" }, null);

  fx.dispose();
  expect(bag.size).toBeGreaterThan(0);
  bag.dispose();
});

test("the TV and the camera can be aimed at; the camera turns from the room to the wall and back", () => {
  const { fx, aim } = layer();
  const tv: Fixture = { kind: "tv", id: "7.07" };
  const camera: Fixture = { kind: "camera", id: "7.07" };
  expect(aim([3.9, 1.6, 5.5], [3.9, 1.5, 2.8]).hit).toEqual(tv);
  expect(aim([1.5, 1.6, 5], [0.22, 2.53, 2.9]).hit).toEqual(camera);
  expect([fixtures.isOn(tv), fixtures.isOn(camera)]).toEqual([false, false]);
  expect(fixtures.use(tv, null)).toEqual({ ok: true, message: "" });
  expect(fixtures.isOn(tv)).toBe(true);
  expect(fx.moving).toBe(false); // only the picture changes
  fixtures.use(camera, null);
  expect(fx.moving).toBe(true);
  fx.step(1);
  expect(fx.moving).toBe(false);
  fixtures.use(tv, null);
  fixtures.use(camera, null);
  fx.step(Infinity);
});
