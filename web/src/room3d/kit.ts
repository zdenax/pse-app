// Collects many small shapes and merges them into ONE mesh per material, so a whole room costs a
// handful of draw calls. Colours are baked into the vertices; UVs of boxes and planes are in metres
// (tiled textures keep their scale) unless a plane asks for the plain 0..1 picture mapping.

import {
  BoxGeometry,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  Euler,
  Float32BufferAttribute,
  Matrix3,
  Matrix4,
  Mesh,
  PlaneGeometry,
  Quaternion,
  TubeGeometry,
  Vector3,
  type Material,
  type Object3D,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { Bag } from "./bag";

interface Buffers {
  position: number[];
  normal: number[];
  uv: number[];
  color: number[];
  index: number[];
}

type V3 = [number, number, number];
const up = new Vector3(0, 1, 0);
const one = new Vector3(1, 1, 1);

export class Kit {
  private readonly buffers = new Map<Material, Buffers>();
  private frame = new Matrix4();
  private readonly color = new Color();

  /** Runs `build` in a local frame moved to (x, y, z) and turned by `ry`. */
  at(x: number, y: number, z: number, ry: number, build: () => void): void {
    const outer = this.frame;
    this.frame = outer.clone().multiply(new Matrix4().makeRotationY(ry).setPosition(x, y, z));
    build();
    this.frame = outer;
  }

  /** A point of the current local frame in the room, for a mesh that is not part of the kit. */
  place(x: number, y: number, z: number): Matrix4 {
    return this.frame.clone().multiply(new Matrix4().makeTranslation(x, y, z));
  }

  box(m: Material, color: number, w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, alpha = 1): void {
    const g = new BoxGeometry(w, h, d);
    const uv = g.attributes.uv;
    const sizes: [number, number][] = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]]; // +x -x +y -y +z -z
    for (let i = 0; i < uv.count; i++) {
      const [su, sv] = sizes[Math.floor(i / 4)];
      uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
    }
    this.add(m, color, g, x, y, z, rx, ry, rz, alpha);
  }

  /** A box with rounded edges (cushions, monitors, plastic covers). */
  round(m: Material, color: number, w: number, h: number, d: number, r: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): void {
    this.add(m, color, new RoundedBoxGeometry(w, h, d, 2, r), x, y, z, rx, ry, rz);
  }

  /** A straight round bar between two points. */
  bar(m: Material, color: number, a: V3, b: V3, r: number, segments = 8, rEnd = r): void {
    const from = new Vector3(...a);
    const dir = new Vector3(...b).sub(from);
    const len = dir.length();
    const g = new CylinderGeometry(rEnd, r, len, segments);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * len);
    const turn = new Quaternion().setFromUnitVectors(up, dir.clone().normalize());
    this.push(m, color, 1, g, new Matrix4().compose(from.addScaledVector(dir, 0.5), turn, one));
  }

  /** A bent tube through the points (cables, ducts). */
  tube(m: Material, color: number, points: V3[], r: number, steps = 14, segments = 5): void {
    const curve = new CatmullRomCurve3(points.map((p) => new Vector3(...p)), false, "centripetal");
    const g = new TubeGeometry(curve, steps, r, segments);
    const uv = g.attributes.uv;
    const len = curve.getLength();
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i), uv.getX(i) * len);
    this.push(m, color, 1, g, new Matrix4());
  }

  /** A rectangle facing +z before the rotation. `uv`: metres (tiled), or a [u0, v0, u1, v1] part of a picture. */
  plane(m: Material, color: number, w: number, h: number, x: number, y: number, z: number, rx = 0, ry = 0, uv: "m" | [number, number, number, number] = "m", alpha = 1): void {
    const g = new PlaneGeometry(w, h);
    const a = g.attributes.uv;
    const [u0, v0, u1, v1] = uv === "m" ? [0, 0, w, h] : uv;
    for (let i = 0; i < a.count; i++) a.setXY(i, u0 + a.getX(i) * (u1 - u0), v0 + a.getY(i) * (v1 - v0));
    this.add(m, color, g, x, y, z, rx, ry, 0, alpha);
  }

  add(m: Material, color: number, g: BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, alpha = 1): void {
    const turn = new Quaternion().setFromEuler(new Euler(rx, ry, rz, "YXZ"));
    this.push(m, color, alpha, g, new Matrix4().compose(new Vector3(x, y, z), turn, one));
  }

  private push(m: Material, color: number, alpha: number, g: BufferGeometry, local: Matrix4): void {
    let b = this.buffers.get(m);
    if (!b) this.buffers.set(m, (b = { position: [], normal: [], uv: [], color: [], index: [] }));
    const matrix = this.frame.clone().multiply(local);
    const normalMatrix = new Matrix3().getNormalMatrix(matrix);
    const { position, normal, uv } = g.attributes;
    const base = b.position.length / 3;
    const v = new Vector3();
    this.color.setHex(color);
    for (let i = 0; i < position.count; i++) {
      v.fromBufferAttribute(position, i).applyMatrix4(matrix);
      b.position.push(v.x, v.y, v.z);
      v.fromBufferAttribute(normal, i).applyMatrix3(normalMatrix).normalize();
      b.normal.push(v.x, v.y, v.z);
      b.uv.push(uv.getX(i), uv.getY(i));
      b.color.push(this.color.r, this.color.g, this.color.b, alpha);
    }
    const count = g.index ? g.index.count : position.count;
    for (let i = 0; i < count; i++) b.index.push(base + (g.index ? g.index.getX(i) : i));
  }

  /** One mesh per material, added to `parent`; the geometries belong to `bag`. The kit is empty afterwards. */
  build(parent: Object3D, bag: Bag): Mesh[] {
    const meshes: Mesh[] = [];
    for (const [material, b] of this.buffers) {
      const g = bag.add(new BufferGeometry());
      g.setAttribute("position", new Float32BufferAttribute(b.position, 3));
      g.setAttribute("normal", new Float32BufferAttribute(b.normal, 3));
      g.setAttribute("uv", new Float32BufferAttribute(b.uv, 2));
      g.setAttribute("color", new Float32BufferAttribute(b.color, 4));
      g.setIndex(b.index);
      const mesh = new Mesh(g, material);
      mesh.matrixAutoUpdate = false;
      parent.add(mesh);
      meshes.push(mesh);
    }
    this.buffers.clear();
    return meshes;
  }
}
