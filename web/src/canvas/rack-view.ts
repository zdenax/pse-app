// Cabinets and desks of a lab room (`Project.room`) on the physical canvas: which device belongs to
// which card, how big a folded or unfolded card is, where the cards stand and where the devices of
// an unfolded card go. Pure functions; what is unfolded is UI state (rack-folding.ts).
//
// The cards flow in rows like text: an unfolded card pushes the rest of its row to the right and
// the rows below it down, so cards can never overlap. Devices outside the room keep the position
// from the file and the cards step aside for them.

import type { Device, DeviceCategory, Project } from "../core/model";
import { isRackMountable, unitHeight } from "../core/rack";
import { freePlace } from "../core/rack-moves";
import { czechPlural } from "../core/util";
import { containsPoint, inset, intersects, maxX, maxY, union, type Point, type Rect, type Size } from "./geom";
import { NodeGeometry, PanelGeometry, rackPanelGap, type RackSpot } from "./panel-geometry";
import { TextStyles, textWidth } from "./text";

export interface RoomGroup {
  /** "rack:IDF70.1", "desk:S1", "spares". */
  id: string;
  kind: "rack" | "desk" | "spares";
  title: string;
  /** Height of a cabinet in U; 0 for desks and the inventory. */
  heightU: number;
  /** Top to bottom; `u` is null for devices outside the slots (on a cabinet, on a desk). */
  items: { device: Device; u: number | null; sizeU: number }[];
}

/** One line of a card: a unit (free when `category` is null) or a device without a unit. */
export interface UnitRow {
  u: number | null;
  category: DeviceCategory | null;
  rect: Rect;
}

export interface RackCard {
  group: RoomGroup;
  expanded: boolean;
  frame: Rect;
  /** The fold / unfold button. */
  toggle: Rect;
  /** Cables with at least one end in the group. */
  cableCount: number;
  /** Folded: the sketch of the cabinet. Unfolded: the rows with the devices and the free units. */
  units: UnitRow[];
}

export interface RackView {
  cards: RackCard[];
  /** The card of every device of the room. */
  cardOf: ReadonlyMap<string, RackCard>;
  /** Places of the devices in unfolded cards. */
  spots: ReadonlyMap<string, RackSpot>;
}

export const rackCardMetrics = {
  origin: { x: 80, y: 80 } as Point,
  padding: 14,
  header: 48,
  deskHeader: 34,
  toggle: 24,
  rackGap: 48,
  deskGap: 16,
  /** Folded cabinet. */
  rackWidth: 280,
  sketchWidth: 124,
  sketchUnit: 7,
  /** Folded desk. */
  deskWidth: 120,
  deskLine: 18,
  /** Unfolded cabinet: free unit, space around a device, column with the unit numbers. */
  freeUnit: 13,
  rowGap: 18,
  gutter: 30,
} as const;
const M = rackCardMetrics;

// MARK: Membership

/** Cards of the room in rows: cabinets by the north and the south wall, then desks and the inventory. */
export function roomGroups(project: Project): RoomGroup[][] {
  const room = project.room;
  if (!room) return [];
  const left = new Map(project.devices.map((device) => [device.id, device]));
  // A device belongs to the first place that names it; ids of deleted devices are skipped.
  const take = (id: string | undefined, u: number | null = null): RoomGroup["items"] => {
    const device = id === undefined ? undefined : left.get(id);
    if (!device) return [];
    left.delete(device.id);
    return [{ device, u, sizeU: unitHeight(device) }];
  };
  const wall = (side: "north" | "south"): RoomGroup[] =>
    room.racks
      .filter((rack) => rack.wall === side)
      .sort((a, b) => a.order - b.order)
      .map((rack) => ({
        id: `rack:${rack.id}`,
        kind: "rack",
        title: rack.id,
        heightU: rack.heightU,
        items: [
          ...rack.top.flatMap((id) => take(id)),
          ...[...rack.slots].sort((a, b) => a.u - b.u).flatMap((slot) => take(slot.deviceID, slot.u)),
        ],
      }));
  const racks = [wall("north"), wall("south")];
  const small: RoomGroup[] = room.desks.map((desk) => ({
    id: `desk:${desk.id}`,
    kind: "desk",
    title: `Stůl ${desk.id}`,
    heightU: 0,
    items: desk.seats.flatMap((seat) => [...take(seat.deviceID), ...(seat.vms ?? []).flatMap((id) => take(id))]),
  }));
  const spares = room.spares.flatMap((id) => take(id));
  if (spares.length > 0) small.push({ id: "spares", kind: "spares", title: "Inventář", heightU: 0, items: spares });
  // Desks wrap at the width of the folded cabinets, so unfolding never moves a desk to another row.
  const widest = Math.max(3, ...racks.map((row) => row.length));
  const width = widest * M.rackWidth + (widest - 1) * M.rackGap;
  const perRow = Math.floor((width + M.deskGap) / (M.deskWidth + M.deskGap));
  const rows = [...racks];
  for (let i = 0; i < small.length; i += perRow) rows.push(small.slice(i, i + perRow));
  return rows.filter((row) => row.length > 0);
}

// MARK: Size and content of one card (its top-left corner at 0, 0)

interface CardBody {
  size: Size;
  units: UnitRow[];
  spots: Map<string, RackSpot>;
}

function foldedBody(group: RoomGroup): CardBody {
  const units: UnitRow[] = [];
  if (group.kind !== "rack") {
    const height = M.deskHeader + Math.max(group.items.length, 1) * M.deskLine + 10;
    return { size: { width: M.deskWidth, height }, units, spots: new Map() };
  }
  const row = (u: number | null, category: DeviceCategory | null, sizeU: number) => {
    const y = units.length === 0 ? M.header : maxY(units[units.length - 1].rect);
    units.push({ u, category, rect: { x: M.padding, y, width: M.sketchWidth, height: M.sketchUnit * sizeU } });
  };
  walkUnits(group, row);
  const bottom = units.length === 0 ? M.header : maxY(units[units.length - 1].rect);
  return { size: { width: M.rackWidth, height: bottom + M.padding }, units, spots: new Map() };
}

/** Every device and every free unit of a group, top to bottom. */
function walkUnits(
  group: RoomGroup,
  visit: (u: number | null, category: DeviceCategory | null, sizeU: number, device?: Device) => void,
): void {
  let next = 1;
  for (const { device, u, sizeU } of group.items) {
    if (u !== null) {
      for (; next < u; next++) visit(next, null, 1);
      next = Math.max(next, u + sizeU);
    }
    visit(u, device.category, sizeU, device);
  }
  for (; next <= group.heightU; next++) visit(next, null, 1);
}

function expandedBody(group: RoomGroup): CardBody {
  const devices = group.items.map((item) => item.device);
  const icon = NodeGeometry.physicalIconSize;
  const panels = new Map(devices.map((device) => [device.id, PanelGeometry.localLayout(device).frame]));
  const panelWidth = Math.max(160, ...[...panels.values()].map((frame) => frame.width));
  const nameWidth = Math.max(
    124,
    ...devices.map((device) => Math.ceil(textWidth(device.hostname, TextStyles.hostname)) + 6 + NodeGeometry.warningSize),
  );
  const left = group.kind === "rack" ? M.gutter : M.padding;
  const rowWidth = icon + 8 + nameWidth + rackPanelGap + panelWidth;
  const units: UnitRow[] = [];
  const spots = new Map<string, RackSpot>();
  let y = M.header;
  walkUnits(group, (u, category, sizeU, device) => {
    let height: number = M.freeUnit;
    if (device) {
      height = Math.max(panels.get(device.id)!.height + M.rowGap, 2 * M.freeUnit * sizeU);
      spots.set(device.id, { x: left, y, height, nameWidth, panelWidth });
    }
    units.push({ u, category, rect: { x: left, y, width: rowWidth, height } });
    y += height;
  });
  if (units.length === 0) y += 24;
  return { size: { width: left + rowWidth + M.padding, height: y + 8 }, units, spots };
}

// MARK: Layout

/** Devices of the project that belong to no card (added from the palette). */
export function looseDevices(project: Project): Device[] {
  const inRoom = new Set(roomGroups(project).flatMap((row) => row.flatMap((group) => group.items.map((i) => i.device.id))));
  return project.devices.filter((device) => !inRoom.has(device.id));
}

/**
 * Cards of the room with the groups in `expanded` unfolded. `obstacles` are the frames of the loose
 * devices: a card that would cover one moves to the right of it.
 */
export function rackView(project: Project, expanded: ReadonlySet<string>, obstacles: readonly Rect[] = []): RackView {
  const cards: RackCard[] = [];
  const cardOf = new Map<string, RackCard>();
  const spots = new Map<string, RackSpot>();
  let y: number = M.origin.y;
  const rows = roomGroups(project);
  rows.forEach((row, index) => {
    const gap = row[0].kind === "rack" ? M.rackGap : M.deskGap;
    let x: number = M.origin.x;
    let height = 0;
    for (const group of row) {
      const isExpanded = expanded.has(group.id);
      const body = isExpanded ? expandedBody(group) : foldedBody(group);
      const frame: Rect = { x, y, ...body.size };
      for (;;) {
        const hit = obstacles.find((rect) => intersects(inset(rect, -M.deskGap), frame));
        if (!hit) break;
        frame.x = maxX(hit) + M.deskGap + 1;
      }
      const move = <T extends Point>(item: T): T => ({ ...item, x: item.x + frame.x, y: item.y + frame.y });
      const header = isExpanded || group.kind === "rack" ? M.header : M.deskHeader;
      const toggleInset = (header - M.toggle) / 2;
      const card: RackCard = {
        group,
        expanded: isExpanded,
        frame,
        toggle: {
          x: maxX(frame) - M.toggle - Math.min(toggleInset, M.padding),
          y: frame.y + toggleInset,
          width: M.toggle,
          height: M.toggle,
        },
        cableCount: 0,
        units: body.units.map((unit) => ({ ...unit, rect: move(unit.rect) })),
      };
      cards.push(card);
      for (const { device } of group.items) cardOf.set(device.id, card);
      for (const [id, spot] of body.spots) spots.set(id, move(spot));
      x = maxX(frame) + gap;
      height = Math.max(height, frame.height);
    }
    y += height + (rows[index + 1]?.[0].kind === row[0].kind ? gap : M.rackGap);
  });
  for (const link of project.links) {
    for (const card of new Set([cardOf.get(link.a.deviceID), cardOf.get(link.b.deviceID)])) {
      if (card) card.cableCount += 1;
    }
  }
  return { cards, cardOf, spots };
}

/** Where a device dragged over a cabinet would go. */
export interface RackDrop {
  rackID: string;
  /** First unit; null = there is no free place for it. */
  u: number | null;
  sizeU: number;
  /** What to highlight: the units, or the whole card when it is full. */
  rect: Rect;
}

/** The free place nearest to the pointer in the cabinet under it; null beside the cabinets and for what no rack holds. */
export function rackDropAt(
  project: Project,
  cards: readonly RackCard[],
  point: Point,
  device: { id?: string; templateID: string; category: DeviceCategory },
): RackDrop | null {
  const card = cards.find(({ group, frame }) => group.kind === "rack" && containsPoint(frame, point));
  if (!card || !isRackMountable(device)) return null;
  const rows = card.units.flatMap(({ u, rect }) => (u === null ? [] : [{ u, rect, sizeU: card.group.items.find((item) => item.u === u)?.sizeU ?? 1 }]));
  const aimed = rows.find((row) => point.y < maxY(row.rect));
  const at = aimed ? aimed.u - 1 + Math.max(0, (point.y - aimed.rect.y) / aimed.rect.height) * aimed.sizeU : card.group.heightU;
  const sizeU = unitHeight(device);
  const rackID = card.group.title;
  const u = freePlace(project, rackID, at, { id: device.id, sizeU });
  const hit = u === null ? [] : rows.filter((row) => row.u < u + sizeU && row.u + row.sizeU > u);
  return { rackID, u, sizeU, rect: hit.length > 0 ? hit.map((row) => row.rect).reduce(union) : card.frame };
}

/**
 * How far right a device put down beside a cabinet moves, so that it does not push away the card it overlaps.
 * Cards further right still step aside for it.
 */
export function shiftBesideCard(cards: readonly RackCard[], frame: Rect): number {
  const hit = cards.find((card) => card.frame.x <= frame.x && intersects(inset(card.frame, -M.deskGap), frame));
  return hit ? maxX(hit.frame) + M.deskGap + 1 - frame.x : 0;
}

/** "8 zařízení · 3 kabely". */
export function cardSummary(card: RackCard): string {
  const cables = `${card.cableCount} ${czechPlural(card.cableCount, "kabel", "kabely", "kabelů")}`;
  return `${card.group.items.length} zařízení · ${cables}`;
}

/** How far to pan so that `rect` (view coordinates) is visible; the top-left corner of a big one wins. */
export function panToShow(rect: Rect, view: Size, margin = 24): Point {
  const axis = (from: number, size: number, total: number): number =>
    from < margin ? margin - from : Math.min(0, Math.max(total - margin - (from + size), margin - from));
  return { x: axis(rect.x, rect.width, view.width), y: axis(rect.y, rect.height, view.height) };
}

/** A spot for a new object near `point` that is on no card: below all of them when it would be. */
export function spotBesideCards(view: RackView, point: Point): Point {
  const reach = { x: -140, y: -90 };
  if (!view.cards.some((card) => containsPoint(inset(card.frame, reach.x, reach.y), point))) return point;
  const bounds = view.cards.map((card) => card.frame).reduce(union);
  return { x: bounds.x + 140, y: maxY(bounds) + 120 };
}
