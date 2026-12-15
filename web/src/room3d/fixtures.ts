// The room itself as something to operate: lights, the door between the rooms, windows, locked doors. Pure state (no
// three.js, no React): the meshes are in fixtures-mesh.ts, other modules listen with `onFixture`.
//
// It belongs to the screen, not to the project: nothing is saved, undo does not know it. The one instance
// `fixtures` lives as long as the page, so the room stays as it was left after a trip to 2D.

import type { Outcome } from "./interaction";
import { doorBoxes } from "./layout";
import { blocked, type Pos } from "./walk";

export type FixtureKind = "light" | "door" | "window" | "locked" | "tv" | "camera";
export interface Fixture {
  kind: FixtureKind;
  /** Lights: "7.07", "7.09". Door: "7.07-7.09". Windows: "7.09", "7.07-1" (north), "7.07-2". TV and camera: "7.07". Locked: see `names`. */
  id: string;
}
/** `on`: the light is on, the door is open, the window is tilted, the TV is on, the camera is turned to the wall; always false for a locked door. Sent when it starts to move. */
export type FixtureListener = (kind: FixtureKind, id: string, on: boolean) => void;

const names: Record<string, string> = {
  "7.07-7.09": "Dveře mezi 7.07 a 7.09",
  "7.07-corridor": "Dveře na chodbu",
  "7.09-corridor": "Dveře na chodbu",
  "7.09-electro": "Dveře do elektrolabu",
};

export class Fixtures {
  /** Keys of the fixtures that are not as at the start (lights on, door open, windows closed, TV off, camera watching the room). */
  private readonly changed = new Set<string>();
  private readonly listeners = new Set<FixtureListener>();

  isOn({ kind, id }: Fixture): boolean {
    return (kind === "light" || kind === "door") !== this.changed.has(`${kind}:${id}`);
  }

  /** Switches, opens, closes or tries the handle. `player` = where the player stands (null = nobody is in the room). */
  use({ kind, id }: Fixture, player: Pos | null): Outcome {
    if (kind === "locked") {
      this.emit(kind, id, false);
      return { ok: false, message: "Zamčeno." };
    }
    const on = this.isOn({ kind, id });
    if (kind === "door" && player && blocked(player, [doorBoxes.moving])) {
      return { ok: false, message: on ? "Stojíte ve dveřích." : "Dveře se otevírají k vám, ustupte." };
    }
    const key = `${kind}:${id}`;
    if (!this.changed.delete(key)) this.changed.add(key);
    this.emit(kind, id, !on);
    return { ok: true, message: "" };
  }

  /** Calls `listener` after every use; the result ends it. */
  subscribe(listener: FixtureListener): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  private emit(...event: Parameters<FixtureListener>): void {
    for (const listener of this.listeners) listener(...event);
  }
}

export const fixtures = new Fixtures();
export const tvFixture: Fixture = { kind: "tv", id: "7.07" };
export const onFixture = (listener: FixtureListener): (() => void) => fixtures.subscribe(listener);

/** Texts: the name for the tooltip and what a click does now. */
export function fixtureText({ kind, id }: Fixture, on: boolean): { name: string; action: string } {
  switch (kind) {
    case "light":
      return { name: `Světla ${id}`, action: on ? "zhasnout světla" : "rozsvítit světla" };
    case "door":
      return { name: names[id], action: on ? "zavřít dveře" : "otevřít dveře" };
    case "window":
      return { name: `Okno ${id.slice(0, 4)}`, action: on ? "zavřít okno" : "vyklopit okno" };
    case "tv":
      return { name: "Televize (obraz PC učitele)", action: on ? "vypnout televizi" : "zapnout televizi" };
    case "camera":
      return { name: on ? "Kamera (otočená ke zdi)" : "Kamera", action: on ? "otočit kameru do učebny" : "otočit kameru ke zdi" };
    case "locked":
      return { name: names[id], action: "zkusit kliku" };
  }
}
