// The lit monitors: a PC somebody has sat at shows its real screen, every other monitor stays the black
// glass that is part of the furniture. One plane and one texture per used PC; the picture itself is
// painted in src/pc (own chunk), from the programs running there.

import { CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from "three";
import type { ProjectStoreAPI } from "../core/store-api";
import type { ScreenPicture } from "../pc/screen-picture";
import { pictureSize } from "./layout";
import type { RoomScene } from "./scene";

/** The chunk of the PC screen, as far as it is needed here. */
export type PcScreens = Pick<typeof import("../pc/PcScreen"), "usedPCs" | "ScreenPicture">;

interface Lit {
  mesh: Mesh<PlaneGeometry, MeshBasicMaterial>;
  texture: CanvasTexture;
  picture: ScreenPicture;
}

export class MonitorLayer {
  private readonly lit = new Map<string, Lit>();
  private readonly plane = new PlaneGeometry(pictureSize.w, pictureSize.h);

  constructor(private readonly room: RoomScene, private readonly store: ProjectStoreAPI, private readonly anisotropy: number) {}

  /** Brings the monitors up to date; `force` paints all of them again. Returns true when there is something new to draw. */
  refresh({ usedPCs, ScreenPicture }: PcScreens, force = false): boolean {
    let changed = false;
    const used = usedPCs(this.store);
    const { pictures } = this.room;
    for (const [id, { picture }] of this.lit) {
      if (used.get(id) === picture.pc && pictures.has(id)) continue;
      this.remove(id);
      changed = true;
    }
    for (const [id, pc] of used) {
      const place = pictures.get(id);
      if (!place) continue; // not on a desk
      let lit = this.lit.get(id);
      if (!lit) {
        const picture = new ScreenPicture(pc);
        const texture = new CanvasTexture(picture.canvas);
        texture.colorSpace = SRGBColorSpace;
        texture.anisotropy = this.anisotropy;
        // Its own light: the same picture whether the lamps in the room are on or off.
        const mesh = new Mesh(this.plane, new MeshBasicMaterial({ map: texture, toneMapped: false }));
        mesh.matrixAutoUpdate = false;
        this.room.scene.add(mesh);
        this.lit.set(id, (lit = { mesh, texture, picture }));
      }
      if (!lit.mesh.matrix.equals(place)) {
        lit.mesh.matrix.copy(place);
        lit.mesh.matrixWorldNeedsUpdate = true;
        changed = true;
      }
      if (lit.picture.update(force)) {
        lit.texture.needsUpdate = true;
        changed = true;
      }
    }
    return changed;
  }

  isLit(id: string): boolean {
    return this.lit.has(id);
  }

  private remove(id: string): void {
    const { mesh, texture, picture } = this.lit.get(id)!;
    this.room.scene.remove(mesh);
    mesh.material.dispose();
    texture.dispose();
    picture.dispose();
    this.lit.delete(id);
  }

  dispose(): void {
    for (const id of [...this.lit.keys()]) this.remove(id);
    this.plane.dispose();
  }
}
