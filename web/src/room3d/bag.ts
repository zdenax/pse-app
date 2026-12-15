// Collects everything that owns GPU memory (geometries, materials, textures) so one call frees it.

export interface Disposable {
  dispose(): void;
}

export class Bag {
  private items = new Set<Disposable>();

  /** Registers the object and returns it. */
  add<T extends Disposable>(item: T): T {
    this.items.add(item);
    return item;
  }

  get size(): number {
    return this.items.size;
  }

  dispose(): void {
    for (const item of this.items) item.dispose();
    this.items.clear();
  }
}
