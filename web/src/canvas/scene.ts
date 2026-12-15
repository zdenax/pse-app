// Everything the canvas shows, laid out in canvas coordinates (port of DiagramScene.swift).
// Built from the project in one pass and shared by rendering, hit testing and export.
// Framework-free.

import type { Annotation, CableType, Device, Link, LinkBundle, LinkEnd, LinkStatus, PortRef, Project, ViewMode } from "../core/model";
import { devicePair, devicePairKey, refKey, type DevicePair } from "../core/project";
import { shortName } from "../core/port-naming";
import {
  center,
  clipInterval,
  containsPoint,
  distanceToSegment,
  exitParameter,
  inset,
  intersects,
  pointAt,
  rectAround,
  rectFromCorners,
  roundHalfAway,
  union,
  type Point,
  type Rect,
  type Size,
} from "./geom";
import { NodeGeometry, PanelMetrics, type PortGeometry, type RackSpot } from "./panel-geometry";
import { looseDevices, rackView, type RackCard, type RackView } from "./rack-view";
import { TextStyles, blockSize, textMeasurerGeneration, textSize } from "./text";

/** A text plate that sits on a cable (port name at a cable end). */
export interface LinkEndLabel {
  text: string;
  center: Point;
  /** Size of the plate (text plus padding). */
  size: Size;
  rect: Rect;
}

/**
 * One drawn cable. In the physical view this is exactly one `Link` between two port centers;
 * in the logical view a whole bundle collapses into one strand between two device icons.
 */
export interface LinkGeometry {
  /** Identity of the strand (the id of its first member link). */
  id: string;
  /** Links represented by this strand. */
  memberIDs: string[];
  cableType: CableType;
  /** End `a`. */
  start: Point;
  /** End `b`. */
  end: Point;
  /** Drawn as a double line (member of a LAG). */
  isBundled: boolean;
  statusA: LinkStatus;
  statusB: LinkStatus;
  /** Status dot centers; null in the logical view. */
  dotA: Point | null;
  dotB: Point | null;
  /** Port names at the ends; null in the logical view. */
  labelA: LinkEndLabel | null;
  labelB: LinkEndLabel | null;
  /** Several cables between the same two folded cards drawn as one: the plate with their number. */
  count?: LinkEndLabel;
  /** For such a line: the device of each member link that is in the card at `start`. */
  startDevices?: ReadonlyMap<string, string>;
}

export function linkMidpoint(link: LinkGeometry): Point {
  return { x: (link.start.x + link.end.x) / 2, y: (link.start.y + link.end.y) / 2 };
}

export function linkLength(link: LinkGeometry): number {
  return Math.hypot(link.end.x - link.start.x, link.end.y - link.start.y);
}

export function linkDot(link: LinkGeometry, end: LinkEnd): Point | null {
  return end === "a" ? link.dotA : link.dotB;
}

export function linkEndStatus(link: LinkGeometry, end: LinkEnd): LinkStatus {
  return end === "a" ? link.statusA : link.statusB;
}

/** Bounding box of the cable line. */
export function linkBox(link: LinkGeometry): Rect {
  return rectFromCorners(link.start, link.end);
}

/** Caption of a LAG and the tie that visually groups its member cables. */
export interface BundleGeometry {
  id: string;
  label: string;
  labelCenter: Point;
  /** Size of the caption plate. */
  labelSize: Size;
  labelRect: Rect;
  /** Midpoints of the member cables (physical view); the tie line runs through them. */
  tie: Point[];
  linkIDs: string[];
}

export interface AnnotationGeometry {
  id: string;
  text: string;
  /** Top-left corner of the text (`Annotation.position`). */
  textOrigin: Point;
  /** The note plate around the text. */
  frame: Rect;
}

export const annotationPadding = { x: 7, y: 4 } as const;

export function annotationGeometry(annotation: Annotation): AnnotationGeometry {
  const size = blockSize(annotation.text === "" ? " " : annotation.text, TextStyles.annotation);
  return {
    id: annotation.id,
    text: annotation.text,
    textOrigin: annotation.position,
    frame: {
      x: annotation.position.x - annotationPadding.x,
      y: annotation.position.y - annotationPadding.y,
      width: Math.max(size.width, 12) + 2 * annotationPadding.x,
      height: size.height + 2 * annotationPadding.y,
    },
  };
}

export const endLabelPadding = { width: 4, height: 1.5 } as const;
export const dotRadius = 4;
export const bundleLabelPadding = { width: 7, height: 2.5 } as const;

export function bundleLabelSize(label: string): Size {
  const size = textSize(label === "" ? " " : label, TextStyles.bundle);
  return {
    width: Math.ceil(size.width) + 2 * bundleLabelPadding.width,
    height: Math.ceil(size.height) + 2 * bundleLabelPadding.height,
  };
}

/**
 * Distance along the cable from `start` at which it is clear of its own device: out of the panel
 * and, when it runs on through the icon and name above the panel, past those too. Status dots
 * and port names go there instead of on top of the device's name.
 */
export function clearance(start: Point, end: Point, node: NodeGeometry): number {
  const length = Math.hypot(end.x - start.x, end.y - start.y);
  if (!(length > 1)) return 0;
  let distance = exitParameter(start, end, node.bodyRect) * length;
  const interval = clipInterval(start, end, inset(node.headerRect, -2, -2));
  if (interval) {
    const [enter, leave] = interval;
    if (enter * length <= distance + 12 && leave * length < length / 2) {
      distance = Math.max(distance, leave * length);
    }
  }
  return distance;
}

// MARK: Hit testing

/** What lies under a canvas point. */
export type CanvasHit =
  | { kind: "port"; ref: PortRef }
  | { kind: "statusDot"; linkID: string; end: LinkEnd }
  | { kind: "warning"; deviceID: string }
  /** The icon / name part of a device. */
  | { kind: "deviceHeader"; deviceID: string }
  /** The panel plate of a device (between ports). */
  | { kind: "devicePanel"; deviceID: string }
  | { kind: "annotation"; id: string }
  /** A cable; carries every link of the strand (a whole bundle in the logical view). */
  | { kind: "link"; ids: string[] }
  | { kind: "bundleLabel"; bundleID: string; linkIDs: string[] }
  /** The card of a cabinet or a desk; `toggle`: its fold / unfold button. */
  | { kind: "card"; id: string; toggle: boolean; expanded: boolean }
  | { kind: "empty" };

export const emptyHit: CanvasHit = { kind: "empty" };

export function hitDeviceID(hit: CanvasHit): string | null {
  switch (hit.kind) {
    case "port":
      return hit.ref.deviceID;
    case "warning":
    case "deviceHeader":
    case "devicePanel":
      return hit.deviceID;
    default:
      return null;
  }
}

export function hitsEqual(a: CanvasHit, b: CanvasHit): boolean {
  if (a === b) return true;
  switch (a.kind) {
    case "port":
      return b.kind === "port" && a.ref.deviceID === b.ref.deviceID && a.ref.portID === b.ref.portID;
    case "statusDot":
      return b.kind === "statusDot" && a.linkID === b.linkID && a.end === b.end;
    case "warning":
    case "deviceHeader":
    case "devicePanel":
      return b.kind === a.kind && b.deviceID === a.deviceID;
    case "annotation":
      return b.kind === "annotation" && a.id === b.id;
    case "link":
      return b.kind === "link" && a.ids.length === b.ids.length && a.ids.every((id, i) => id === b.ids[i]);
    case "bundleLabel":
      return (
        b.kind === "bundleLabel" &&
        a.bundleID === b.bundleID &&
        a.linkIDs.length === b.linkIDs.length &&
        a.linkIDs.every((id, i) => id === b.linkIDs[i])
      );
    case "card":
      return b.kind === "card" && a.id === b.id && a.toggle === b.toggle && a.expanded === b.expanded;
    case "empty":
      return b.kind === "empty";
  }
}

/** What a rubber band catches. */
export interface CaughtElements {
  devices: string[];
  links: string[];
  annotations: string[];
}

/** Builds node geometry for a device; lets a cache reuse the geometry of unchanged devices. */
export type NodeFactory = (device: Device, mode: ViewMode, spot?: RackSpot) => NodeGeometry;

const defaultNodeFactory: NodeFactory = (device, mode, spot) => new NodeGeometry(device, mode, PanelMetrics.standard, spot);

/** Frames of the devices outside the room; the cards step aside for them. */
export function looseFrames(project: Project, nodeFactory: NodeFactory = defaultNodeFactory): Rect[] {
  return looseDevices(project).map((device) => nodeFactory(device, "physical").bounds);
}

export class DiagramScene {
  readonly mode: ViewMode;
  /** Cards of the cabinets and desks; empty without a room. */
  readonly cards: RackCard[];
  /** Device nodes in project order (later = on top); devices in folded cards have none. */
  readonly nodes: NodeGeometry[];
  readonly links: LinkGeometry[];
  readonly bundles: BundleGeometry[];
  readonly annotations: AnnotationGeometry[];
  /** Ports that have a cable plugged in (keys from `refKey`). */
  readonly usedPorts: Set<string>;
  /** Used port ids per device, sorted (stable keys for memoized rendering). */
  readonly usedPortsByDevice: Map<string, string[]>;
  /** Bounding box of all content; null for an empty project. */
  readonly contentBounds: Rect | null;
  private readonly nodeIndex = new Map<string, number>();
  private readonly racks: RackView | null;

  /** `racks`: the cabinets of the room; without it every device stands at its own position. */
  constructor(
    project: Project,
    mode: ViewMode,
    nodeFactory: NodeFactory = defaultNodeFactory,
    racks: RackView | null = null,
  ) {
    this.mode = mode;
    this.racks = racks;
    this.cards = racks?.cards ?? [];
    const nodes = project.devices
      .filter((device) => !this.foldedCard(device.id))
      .map((device) => nodeFactory(device, mode, racks?.spots.get(device.id)));
    nodes.forEach((node, index) => {
      if (!this.nodeIndex.has(node.deviceID)) this.nodeIndex.set(node.deviceID, index);
    });
    this.nodes = nodes;

    const used = new Set<string>();
    const byDevice = new Map<string, string[]>();
    const markUsed = (ref: PortRef) => {
      used.add(refKey(ref));
      const list = byDevice.get(ref.deviceID);
      if (list) list.push(ref.portID);
      else byDevice.set(ref.deviceID, [ref.portID]);
    };
    for (const link of project.links) {
      markUsed(link.a);
      markUsed(link.b);
    }
    for (const list of byDevice.values()) list.sort();
    this.usedPorts = used;
    this.usedPortsByDevice = byDevice;
    this.annotations = project.annotations.map(annotationGeometry);

    const devicesByID = new Map<string, Device>();
    for (const device of project.devices) if (!devicesByID.has(device.id)) devicesByID.set(device.id, device);
    const bundleByID = new Map<string, LinkBundle>();
    for (const bundle of project.bundles) if (!bundleByID.has(bundle.id)) bundleByID.set(bundle.id, bundle);
    const isBundled = (link: Link) => link.bundleID !== undefined && bundleByID.has(link.bundleID);

    const links: LinkGeometry[] = [];
    const bundles: BundleGeometry[] = [];

    if (mode === "physical") {
      // Device names and panels are obstacles for cable-end labels.
      const occupied: Rect[] = nodes.map((node) => inset(node.headerRect, -2, -2));
      const panels = nodes.map((node) => node.bodyRect);

      for (const link of project.links) {
        const nodeA = this.node(link.a.deviceID);
        const nodeB = this.node(link.b.deviceID);
        const portA = nodeA?.panel?.port(link.a.portID);
        const portB = nodeB?.panel?.port(link.b.portID);
        const deviceA = devicesByID.get(link.a.deviceID);
        const deviceB = devicesByID.get(link.b.deviceID);
        // An end in a folded card is at the edge of the card and has no label.
        const cardA = this.foldedCard(link.a.deviceID);
        const cardB = this.foldedCard(link.b.deviceID);
        if (cardA && cardB) continue;
        if (!((nodeA && portA) || cardA) || !((nodeB && portB) || cardB) || !deviceA || !deviceB) continue;
        let start = portA?.center ?? center(cardA!.frame);
        let end = portB?.center ?? center(cardB!.frame);
        if (cardA) start = pointAt(start, end, exitParameter(start, end, cardA.frame));
        if (cardB) end = pointAt(end, start, exitParameter(end, start, cardB.frame));
        const length = Math.hypot(end.x - start.x, end.y - start.y);
        const nameA = portA && deviceA.ports[portA.index] ? shortName(deviceA.ports[portA.index].name) : "";
        const nameB = portB && deviceB.ports[portB.index] ? shortName(deviceB.ports[portB.index].name) : "";

        let dotA: Point | null = null;
        let dotB: Point | null = null;
        let labelA: LinkEndLabel | null = null;
        let labelB: LinkEndLabel | null = null;
        if (length > 1) {
          const ux = (end.x - start.x) / length;
          const uy = (end.y - start.y) / length;
          // Distances along the cable (from end a) at which it is clear of the two devices.
          let exitA = nodeA ? clearance(start, end, nodeA) : 0;
          let exitB = length - (nodeB ? clearance(end, start, nodeB) : 0);
          if (exitB - exitA < 4) {
            // Overlapping panels: fall back to fixed fractions of the whole cable.
            exitA = length * 0.12;
            exitB = length * 0.88;
          }
          const middle = (exitA + exitB) / 2;
          const dotOffset = Math.min(dotRadius + 4, Math.max((exitB - exitA) * 0.2, 0));
          if (nodeA) dotA = { x: start.x + ux * (exitA + dotOffset), y: start.y + uy * (exitA + dotOffset) };
          if (nodeB) dotB = { x: start.x + ux * (exitB - dotOffset), y: start.y + uy * (exitB - dotOffset) };

          const place = (name: string, exit: number, direction: number): LinkEndLabel | null => {
            if (name === "") return null;
            const textBox = textSize(name, TextStyles.cableEnd);
            const size: Size = {
              width: Math.ceil(textBox.width) + 2 * endLabelPadding.width,
              height: Math.ceil(textBox.height) + 2 * endLabelPadding.height,
            };
            const halfExtent = (Math.abs(ux) * size.width + Math.abs(uy) * size.height) / 2;
            const base = dotOffset + dotRadius + 3 + halfExtent;
            // Stay on the own half of the cable so the two end labels never swap sides.
            const limit = Math.max(Math.abs(middle - exit) - halfExtent - 1, Math.min(base, Math.abs(middle - exit)));
            const centerAt = (distance: number): Point => {
              const s = exit + direction * distance;
              return { x: roundHalfAway(start.x + ux * s), y: roundHalfAway(start.y + uy * s) };
            };
            const step = size.height + 2;
            let chosen = centerAt(Math.min(base, limit));
            for (let attempt = 0; attempt < 7; attempt++) {
              const distance = base + attempt * step;
              if (distance > limit) break;
              const candidate = centerAt(distance);
              const box = inset(rectAround(candidate, size), -1, -1);
              const blocked =
                occupied.some((rect) => intersects(rect, box)) || panels.some((rect) => intersects(rect, box));
              if (!blocked) {
                chosen = candidate;
                break;
              }
            }
            const label: LinkEndLabel = { text: name, center: chosen, size, rect: rectAround(chosen, size) };
            occupied.push(label.rect);
            return label;
          };
          labelA = place(nameA, exitA, 1);
          labelB = place(nameB, exitB, -1);
        }

        links.push({
          id: link.id,
          memberIDs: [link.id],
          cableType: link.cableType,
          start,
          end,
          isBundled: isBundled(link),
          statusA: link.statusA,
          statusB: link.statusB,
          dotA,
          dotB,
          labelA,
          labelB,
        });
      }

      const linkByID = new Map<string, LinkGeometry>();
      for (const link of links) if (!linkByID.has(link.id)) linkByID.set(link.id, link);
      for (const bundle of project.bundles) {
        const members = bundle.linkIDs
          .map((id) => linkByID.get(id))
          .filter((link): link is LinkGeometry => link !== undefined);
        if (members.length === 0) continue;
        const midpoints = members.map(linkMidpoint).sort((p, q) => (p.x !== q.x ? p.x - q.x : p.y - q.y));
        const centroid = {
          x: midpoints.reduce((sum, p) => sum + p.x, 0) / midpoints.length,
          y: midpoints.reduce((sum, p) => sum + p.y, 0) / midpoints.length,
        };
        const labelCenter = { x: roundHalfAway(centroid.x), y: roundHalfAway(centroid.y) };
        const labelSize = bundleLabelSize(bundle.label);
        bundles.push({
          id: bundle.id,
          label: bundle.label,
          labelCenter,
          labelSize,
          labelRect: rectAround(labelCenter, labelSize),
          tie: midpoints,
          linkIDs: members.map((link) => link.id),
        });
      }
      links.push(...this.cardStrands(project));
    } else {
      // Group parallel cables per device pair; a bundle is one strand, every other cable its own.
      interface Strand {
        members: Link[];
        bundle: LinkBundle | null;
      }
      const pairOrder: { key: string; pair: DevicePair }[] = [];
      const strandsByPair = new Map<string, Strand[]>();
      const strandOfBundle = new Map<string, { pairKey: string; index: number }>();
      for (const link of project.links) {
        if (link.a.deviceID === link.b.deviceID) continue;
        if (!this.node(link.a.deviceID) || !this.node(link.b.deviceID)) continue;
        const key = devicePairKey(link.a.deviceID, link.b.deviceID);
        let strands = strandsByPair.get(key);
        if (!strands) {
          strands = [];
          strandsByPair.set(key, strands);
          pairOrder.push({ key, pair: devicePair(link.a.deviceID, link.b.deviceID) });
        }
        const bundle = link.bundleID !== undefined ? bundleByID.get(link.bundleID) : undefined;
        if (link.bundleID !== undefined && bundle) {
          const existing = strandOfBundle.get(link.bundleID);
          if (existing && existing.pairKey === key) {
            strands[existing.index].members.push(link);
          } else {
            strandOfBundle.set(link.bundleID, { pairKey: key, index: strands.length });
            strands.push({ members: [link], bundle });
          }
        } else {
          strands.push({ members: [link], bundle: null });
        }
      }

      const spacing = 9;
      for (const { key, pair } of pairOrder) {
        const strands = strandsByPair.get(key);
        const first = this.node(pair.first);
        const second = this.node(pair.second);
        if (!strands || !first || !second) continue;
        const from = center(first.iconRect);
        const to = center(second.iconRect);
        const length = Math.hypot(to.x - from.x, to.y - from.y);
        if (!(length > 1)) continue;
        // Normal of the canonical direction, so parallel strands fan out consistently.
        const nx = -(to.y - from.y) / length;
        const ny = (to.x - from.x) / length;
        strands.forEach((strand, index) => {
          const lead = strand.members[0];
          if (!lead) return;
          const shift = (index - (strands.length - 1) / 2) * spacing;
          const p1 = { x: from.x + nx * shift, y: from.y + ny * shift };
          const p2 = { x: to.x + nx * shift, y: to.y + ny * shift };
          // A strand becomes visible where it has left the icon AND the name plate of its device.
          const hidden = (a: Point, b: Point, node: NodeGeometry): number => {
            let t = exitParameter(a, b, inset(node.iconRect, -3, -3));
            const interval = clipInterval(a, b, node.labelPlateRect);
            if (interval && interval[1] > t) t = interval[1];
            return t;
          };
          const t1 = hidden(p1, p2, first);
          const t2 = hidden(p2, p1, second);
          if (!(t1 + t2 < 1)) return;
          const visibleFirst = pointAt(p1, p2, t1);
          const visibleSecond = pointAt(p2, p1, t2);
          // Keep the a -> b orientation of the lead link.
          const leadStartsAtFirst = lead.a.deviceID === pair.first;
          const geometry: LinkGeometry = {
            id: lead.id,
            memberIDs: strand.members.map((link) => link.id),
            cableType: lead.cableType,
            start: leadStartsAtFirst ? visibleFirst : visibleSecond,
            end: leadStartsAtFirst ? visibleSecond : visibleFirst,
            isBundled: strand.bundle !== null,
            statusA: lead.statusA,
            statusB: lead.statusB,
            dotA: null,
            dotB: null,
            labelA: null,
            labelB: null,
          };
          links.push(geometry);
          if (strand.bundle) {
            const mid = linkMidpoint(geometry);
            const labelCenter = { x: roundHalfAway(mid.x), y: roundHalfAway(mid.y) };
            const labelSize = bundleLabelSize(strand.bundle.label);
            bundles.push({
              id: strand.bundle.id,
              label: strand.bundle.label,
              labelCenter,
              labelSize,
              labelRect: rectAround(labelCenter, labelSize),
              tie: [],
              linkIDs: strand.members.map((link) => link.id),
            });
          }
        });
      }
    }

    this.links = links;
    this.bundles = bundles;

    let bounds: Rect | null = null;
    const include = (rect: Rect) => {
      if (![rect.x, rect.y, rect.width, rect.height].every(Number.isFinite)) return;
      bounds = bounds ? union(bounds, rect) : rect;
    };
    this.cards.forEach((card) => include(card.frame));
    nodes.forEach((node) => include(node.bounds));
    this.annotations.forEach((annotation) => include(annotation.frame));
    for (const link of links) {
      if (link.labelA) include(link.labelA.rect);
      if (link.labelB) include(link.labelB.rect);
      include(linkBox(link));
    }
    bundles.forEach((bundle) => include(bundle.labelRect));
    this.contentBounds = bounds;
  }

  /** The folded card that hides the device. */
  foldedCard(deviceID: string): RackCard | undefined {
    const card = this.racks?.cardOf.get(deviceID);
    return card && !card.expanded ? card : undefined;
  }

  /** The card the device stands in, folded or not. */
  cardOf(deviceID: string): RackCard | undefined {
    return this.racks?.cardOf.get(deviceID);
  }

  card(id: string): RackCard | undefined {
    return this.cards.find((card) => card.group.id === id);
  }

  /** True when the place of the device is given by its cabinet, so it cannot be dragged. */
  isInRoom(deviceID: string): boolean {
    return this.racks?.cardOf.has(deviceID) ?? false;
  }

  /** One line per pair of folded cards, however many cables run between them. */
  private cardStrands(project: Project): LinkGeometry[] {
    const pairs = new Map<string, { from: RackCard; to: RackCard; members: Link[] }>();
    for (const link of project.links) {
      const from = this.foldedCard(link.a.deviceID);
      const to = this.foldedCard(link.b.deviceID);
      if (!from || !to || from === to) continue;
      const pair =
        pairs.get(`${from.group.id}|${to.group.id}`) ?? pairs.get(`${to.group.id}|${from.group.id}`);
      if (pair) pair.members.push(link);
      else pairs.set(`${from.group.id}|${to.group.id}`, { from, to, members: [link] });
    }
    const result: LinkGeometry[] = [];
    const plates: Rect[] = [];
    for (const { from, to, members } of pairs.values()) {
      const a = center(from.frame);
      const b = center(to.frame);
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      const normal = { x: -(b.y - a.y) / length, y: (b.x - a.x) / length };
      // Lines in one direction (70.6 - 70.5 and 70.6 - 70.4) would lie on each other: next lane.
      let start = a;
      let end = b;
      for (let lane = 0; lane < 6; lane++) {
        const p = { x: a.x + normal.x * lane * 22, y: a.y + normal.y * lane * 22 };
        const q = { x: b.x + normal.x * lane * 22, y: b.y + normal.y * lane * 22 };
        start = pointAt(p, q, exitParameter(p, q, from.frame));
        end = pointAt(q, p, exitParameter(q, p, to.frame));
        const taken = result.some((other) =>
          [other.start, other.end].some((point) => Math.min(Math.hypot(point.x - start.x, point.y - start.y), Math.hypot(point.x - end.x, point.y - end.y)) < 12),
        );
        if (!taken) break;
      }
      const lead = members[0];
      const strand: LinkGeometry = {
        id: lead.id,
        memberIDs: members.map((link) => link.id),
        cableType: lead.cableType,
        start,
        end,
        isBundled: false,
        statusA: lead.statusA,
        statusB: lead.statusB,
        dotA: null,
        dotB: null,
        labelA: null,
        labelB: null,
        startDevices: new Map(
          members.map((link) => [link.id, this.foldedCard(link.a.deviceID) === from ? link.a.deviceID : link.b.deviceID]),
        ),
      };
      if (members.length > 1) {
        const text = `${members.length}×`;
        const box = textSize(text, TextStyles.cableCount);
        const size = { width: Math.ceil(box.width) + 10, height: Math.ceil(box.height) + 4 };
        // The plate goes where no card hides the line, as close to the middle as possible.
        const spots = [0, ...Array.from({ length: 9 }, (_, i) => [(i + 1) * 0.05, -(i + 1) * 0.05]).flat()]
          .map((shift) => pointAt(start, end, 0.5 + shift));
        const isFree = (point: Point) => {
          const plate = rectAround(point, size);
          return ![...this.cards.map((card) => card.frame), ...plates].some((rect) => intersects(rect, plate));
        };
        const at = spots.find(isFree) ?? spots[0];
        strand.count = { text, center: at, size, rect: rectAround(at, size) };
        plates.push(strand.count.rect);
      }
      result.push(strand);
    }
    return result;
  }

  node(deviceID: string): NodeGeometry | undefined {
    const index = this.nodeIndex.get(deviceID);
    return index === undefined ? undefined : this.nodes[index];
  }

  /** Center of a port in the physical view. */
  portCenter(ref: PortRef): Point | undefined {
    return this.node(ref.deviceID)?.panel?.port(ref.portID)?.center;
  }

  /** Where the cable of a port is drawn: the port, or the middle of the folded card that hides it. */
  cableEnd(ref: PortRef): Point | undefined {
    const card = this.foldedCard(ref.deviceID);
    return card ? center(card.frame) : this.portCenter(ref);
  }

  portGeometry(ref: PortRef): PortGeometry | undefined {
    return this.node(ref.deviceID)?.panel?.port(ref.portID);
  }

  isPortUsed(ref: PortRef): boolean {
    return this.usedPorts.has(refKey(ref));
  }

  /** Topmost element at `point` (canvas coordinates). `tolerance` is the pick slop in canvas points. */
  hitTest(point: Point, tolerance: number): CanvasHit {
    // Drawing order is panels < cables < icons and names < cable decorations < bundles < annotations,
    // so test in reverse - except that ports win over the cable ends that sit on them, otherwise
    // a plugged port could not be clicked.
    for (let i = this.annotations.length - 1; i >= 0; i--) {
      const annotation = this.annotations[i];
      if (containsPoint(annotation.frame, point)) return { kind: "annotation", id: annotation.id };
    }
    const dotReach = dotRadius + Math.max(tolerance * 0.6, 2);
    for (let i = this.links.length - 1; i >= 0; i--) {
      const link = this.links[i];
      for (const end of ["a", "b"] as const) {
        const dot = linkDot(link, end);
        if (dot && Math.hypot(point.x - dot.x, point.y - dot.y) <= dotReach) {
          return { kind: "statusDot", linkID: link.id, end };
        }
      }
    }
    for (let i = this.bundles.length - 1; i >= 0; i--) {
      const bundle = this.bundles[i];
      if (containsPoint(bundle.labelRect, point)) {
        return { kind: "bundleLabel", bundleID: bundle.id, linkIDs: bundle.linkIDs };
      }
    }
    for (const link of this.links) {
      if (link.count && containsPoint(link.count.rect, point)) return { kind: "link", ids: link.memberIDs };
    }
    // Icons and name plates hide the cables running behind them (in both views).
    for (let i = this.nodes.length - 1; i >= 0; i--) {
      const node = this.nodes[i];
      if (node.warningRect && containsPoint(inset(node.warningRect, -3, -3), point)) {
        return { kind: "warning", deviceID: node.deviceID };
      }
      if (containsPoint(node.iconRect, point) || containsPoint(node.labelPlateRect, point)) {
        return { kind: "deviceHeader", deviceID: node.deviceID };
      }
    }
    // Folded cards cover the cables that pass behind them.
    const card = this.cards.find((candidate) => containsPoint(candidate.frame, point));
    const cardHit: CanvasHit | null = card
      ? { kind: "card", id: card.group.id, toggle: containsPoint(card.toggle, point), expanded: card.expanded }
      : null;
    // Only the topmost panel under the point counts: it hides the ports of the panels below it.
    let topmost: NodeGeometry | undefined;
    for (let i = this.nodes.length - 1; i >= 0; i--) {
      if (containsPoint(this.nodes[i].bodyRect, point)) {
        topmost = this.nodes[i];
        break;
      }
    }
    const port = topmost?.panel?.portAt(point);
    if (topmost && port) return { kind: "port", ref: { deviceID: topmost.deviceID, portID: port.portID } };

    if (cardHit && !topmost && (!card?.expanded || containsPoint(card.toggle, point))) return cardHit;

    // Cables are thin: prefer them over the plates they cross, but only close to the line.
    let best: { distance: number; link: LinkGeometry } | null = null;
    for (const link of this.links) {
      const distance = distanceToSegment(point, link.start, link.end);
      if (distance <= tolerance && distance < (best?.distance ?? Number.POSITIVE_INFINITY)) {
        best = { distance, link };
      }
    }
    if (best) return { kind: "link", ids: best.link.memberIDs };

    for (let i = this.nodes.length - 1; i >= 0; i--) {
      const node = this.nodes[i];
      if (containsPoint(inset(node.headerRect, -3, -3), point)) return { kind: "deviceHeader", deviceID: node.deviceID };
      if (containsPoint(node.bodyRect, point)) {
        return node.panel ? { kind: "devicePanel", deviceID: node.deviceID } : { kind: "deviceHeader", deviceID: node.deviceID };
      }
    }
    return cardHit ?? emptyHit;
  }

  /** Ids of everything whose frame intersects `rect` (rubber-band selection). */
  elementsIn(rect: Rect): CaughtElements {
    const devices = this.nodes
      .filter((node) => intersects(node.bodyRect, rect) || intersects(node.headerRect, rect))
      .map((node) => node.deviceID);
    const annotations = this.annotations.filter((note) => intersects(note.frame, rect)).map((note) => note.id);
    // A cable is caught when both of its ends are inside the rubber band.
    const links = this.links
      .filter((link) => containsPoint(rect, link.start) && containsPoint(rect, link.end))
      .flatMap((link) => link.memberIDs);
    return { devices, links, annotations };
  }
}

/**
 * Reuses node geometry of devices that did not change (projects are immutable values, so an
 * unchanged device keeps its object identity) and the whole scene while the project and the
 * view mode stay the same. Dragging one device of fifty re-lays out one node.
 */
export class SceneCache {
  private nodes: Record<ViewMode, WeakMap<Device, NodeGeometry>> = {
    physical: new WeakMap(),
    logical: new WeakMap(),
  };
  private generation = textMeasurerGeneration();
  private racked = new WeakMap<Device, { key: string; node: NodeGeometry }>();
  private last: {
    project: Project;
    mode: ViewMode;
    expanded: ReadonlySet<string> | undefined;
    hold: boolean;
    scene: DiagramScene;
  } | null = null;
  /** Frames the cards avoided in the last scene; kept while a device is being dragged. */
  private obstacles: Rect[] = [];
  private readonly metrics: PanelMetrics;

  constructor(metrics: PanelMetrics = PanelMetrics.standard) {
    this.metrics = metrics;
  }

  private checkGeneration(): void {
    const current = textMeasurerGeneration();
    if (current === this.generation) return;
    this.generation = current;
    this.nodes = { physical: new WeakMap(), logical: new WeakMap() };
    this.racked = new WeakMap();
    this.last = null;
  }

  node(device: Device, mode: ViewMode, spot?: RackSpot): NodeGeometry {
    this.checkGeneration();
    if (spot) {
      const key = `${spot.x},${spot.y},${spot.height},${spot.nameWidth},${spot.panelWidth}`;
      const known = this.racked.get(device);
      if (known?.key === key) return known.node;
      const racked = new NodeGeometry(device, mode, this.metrics, spot);
      this.racked.set(device, { key, node: racked });
      return racked;
    }
    const cache = this.nodes[mode];
    let node = cache.get(device);
    if (!node) {
      node = new NodeGeometry(device, mode, this.metrics);
      cache.set(device, node);
    }
    return node;
  }

  /**
   * `expanded`: unfolded groups of the room; without it (or without a room) there are no cards.
   * `hold`: the cards stay where they are while a loose device is dragged over them.
   */
  scene(project: Project, mode: ViewMode, expanded?: ReadonlySet<string>, hold = false): DiagramScene {
    this.checkGeneration();
    const last = this.last;
    if (last && last.project === project && last.mode === mode && last.expanded === expanded && last.hold === hold) {
      return last.scene;
    }
    const factory: NodeFactory = (device, viewMode, spot) => this.node(device, viewMode, spot);
    let racks: RackView | null = null;
    if (expanded && project.room && mode === "physical") {
      if (!hold) this.obstacles = looseFrames(project, factory);
      racks = rackView(project, expanded, this.obstacles);
    }
    const scene = new DiagramScene(project, mode, factory, racks);
    this.last = { project, mode, expanded, hold, scene };
    return scene;
  }
}
