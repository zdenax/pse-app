// Which cabinets and desks of the room are unfolded on the canvas. UI state only: it is never
// saved and never makes an undo step. Framework-free and observable like the viewport.

import type { ProjectStoreAPI } from "../core/store-api";
import { roomGroups } from "./rack-view";

export class RackFolding {
  private _expanded: ReadonlySet<string> = new Set();
  private _version = 0;
  private listeners = new Set<() => void>();

  constructor(private readonly store: ProjectStoreAPI) {}

  get version(): number {
    return this._version;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Ids of the unfolded groups (`RoomGroup.id`). A new set after every change. */
  get expanded(): ReadonlySet<string> {
    return this._expanded;
  }

  toggle(id: string): void {
    const next = new Set(this._expanded);
    if (!next.delete(id)) next.add(id);
    this.set(next);
  }

  expandAll(): void {
    this.set(new Set(this.groups().map((group) => group.id)));
  }

  collapseAll(): void {
    this.set(new Set());
  }

  /** Unfolds the group of the device. False when it was visible already. */
  reveal(deviceID: string): boolean {
    const group = this.groups().find((candidate) => candidate.items.some((item) => item.device.id === deviceID));
    if (!group || this._expanded.has(group.id)) return false;
    this.toggle(group.id);
    return true;
  }

  private groups() {
    return roomGroups(this.store.project).flat();
  }

  private set(next: ReadonlySet<string>): void {
    const folded = this.groups().filter((group) => this._expanded.has(group.id) && !next.has(group.id));
    this._expanded = next;
    this._version += 1;
    if (folded.length > 0) this.deselectHidden(folded.map((group) => new Set(group.items.map((i) => i.device.id))));
    for (const listener of [...this.listeners]) listener();
  }

  /** What just disappeared into a card leaves the selection, so Delete cannot remove it unseen. */
  private deselectHidden(folded: Set<string>[]): void {
    const { store } = this;
    const links = new Map(store.project.links.map((link) => [link.id, link]));
    const kept = store.selection.filter((item) => {
      if (item.kind === "device") return !folded.some((ids) => ids.has(item.id));
      const link = item.kind === "link" ? links.get(item.id) : undefined;
      return !link || !folded.some((ids) => ids.has(link.a.deviceID) && ids.has(link.b.deviceID));
    });
    if (kept.length !== store.selection.length) store.selection = kept;
  }
}
