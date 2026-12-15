// Cards of the cabinets and desks of a lab room. A folded card shows what is inside, an unfolded
// one is the frame with the unit numbers behind its devices (the devices themselves are ordinary
// nodes). Keyboard focus is handled by the invisible buttons of rack-controls.tsx.

import { memo } from "react";
import type { DeviceCategory } from "../../core/model";
import { inset, maxX, maxY, midY, offset, type Rect } from "../geom";
import { fillOf, strokeOf, tileColor, type Palette } from "../palette";
import { cardSummary, rackCardMetrics as M, type RackCard } from "../rack-view";
import { TextStyles, truncated } from "../text";
import { DeviceIconSVG, SvgText } from "./primitives";
import { lineD, n, roundedRectD } from "./svg";

const radius = 6;

/** The fold / unfold button: a chevron in a square, like the disclosure buttons of the shell. */
function Toggle({ card, hovered, palette }: { card: RackCard; hovered: boolean; palette: Palette }) {
  const r = card.toggle;
  const cx = r.x + r.width / 2;
  const cy = midY(r);
  const up = card.expanded ? -1 : 1;
  return (
    <g>
      <path
        d={roundedRectD(r, 3)}
        {...fillOf(hovered ? palette.hover : palette.panelFill, hovered ? 0.16 : 1)}
        {...strokeOf(hovered ? palette.hover : palette.panelStroke)}
        strokeWidth={1}
      />
      <path
        d={`M${n(cx - 5)} ${n(cy - 2.5 * up)}L${n(cx)} ${n(cy + 2.5 * up)}L${n(cx + 5)} ${n(cy - 2.5 * up)}`}
        fill="none"
        {...strokeOf(palette.ink)}
        strokeWidth={1.7}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </g>
  );
}

/** Kinds of devices in the order they appear, with their number. */
function countByCategory(card: RackCard): [DeviceCategory, number][] {
  const counts = new Map<DeviceCategory, number>();
  for (const { device } of card.group.items) counts.set(device.category, (counts.get(device.category) ?? 0) + 1);
  return [...counts];
}

function RackSketch({ card, palette }: { card: RackCard; palette: Palette }) {
  if (card.units.length === 0) return null;
  const first = card.units[0].rect;
  const last = card.units[card.units.length - 1].rect;
  const frame: Rect = { ...first, height: maxY(last) - first.y };
  const legendX = maxX(frame) + 14;
  const legend = countByCategory(card);
  return (
    <g>
      <path d={roundedRectD(frame, 1)} fill="none" {...strokeOf(palette.panelStroke)} strokeWidth={1} />
      <path
        d={card.units
          .filter((unit) => unit.category === null)
          .map((unit) => lineD({ x: unit.rect.x + 4, y: midY(unit.rect) }, { x: maxX(unit.rect) - 4, y: midY(unit.rect) }))
          .join("")}
        fill="none"
        {...strokeOf(palette.panelStroke, 0.45)}
        strokeWidth={1}
      />
      {card.units.map((unit, index) =>
        unit.category === null ? null : (
          <path key={index} d={roundedRectD(inset(unit.rect, 3, 0.75), 1)} {...fillOf(tileColor(unit.category, palette))} />
        ),
      )}
      {legend.map(([category, count], index) => (
        <g key={category}>
          <rect
            x={n(legendX)}
            y={n(frame.y + index * 20 + 4)}
            width={9}
            height={9}
            rx={1.5}
            {...fillOf(tileColor(category, palette))}
          />
          <SvgText
            text={`${count}× ${category}`}
            style={TextStyles.cardText}
            at={{ x: legendX + 16, y: frame.y + index * 20 + 8.5 }}
            v="center"
            color={palette.ink}
          />
        </g>
      ))}
      {legend.length === 0 && (
        <SvgText
          text="Prázdná skříň"
          style={TextStyles.cardText}
          at={{ x: legendX, y: frame.y + 8.5 }}
          v="center"
          color={palette.secondaryInk}
        />
      )}
    </g>
  );
}

function DeskContent({ card, palette }: { card: RackCard; palette: Palette }) {
  const { x, y } = card.frame;
  const line = (index: number) => y + M.deskHeader + (index + 0.5) * M.deskLine;
  if (card.group.items.length === 0) {
    return (
      <SvgText
        text="Žádné zařízení"
        style={TextStyles.cardText}
        at={{ x: x + 10, y: line(0) }}
        v="center"
        color={palette.secondaryInk}
      />
    );
  }
  return (
    <g>
      {card.group.items.map(({ device }, index) => (
        <g key={device.id}>
          <DeviceIconSVG
            category={device.category}
            rect={{ x: x + 10, y: line(index) - 7, width: 14, height: 14 }}
            palette={palette}
          />
          <SvgText
            text={truncated(device.hostname, TextStyles.cardText, card.frame.width - 40)}
            style={TextStyles.cardText}
            at={{ x: x + 30, y: line(index) }}
            v="center"
            color={palette.ink}
          />
        </g>
      ))}
    </g>
  );
}

function UnitRows({ card, palette }: { card: RackCard; palette: Palette }) {
  return (
    <g>
      {card.units.map((unit, index) => (
        <g key={index}>
          {unit.category === null && (
            <path
              d={roundedRectD(inset(unit.rect, 0, 1.5), 1.5)}
              fill="none"
              {...strokeOf(palette.panelStroke, 0.45)}
              strokeWidth={0.8}
            />
          )}
          {unit.u !== null && (
            <SvgText
              text={String(unit.u)}
              style={TextStyles.cardUnit}
              at={{ x: unit.rect.x - 8, y: midY(unit.rect) }}
              h="trailing"
              v="center"
              color={palette.secondaryInk}
            />
          )}
        </g>
      ))}
      {card.group.items.length === 0 && card.group.kind !== "rack" && (
        <SvgText
          text="Žádné zařízení"
          style={TextStyles.cardText}
          at={{ x: card.frame.x + M.padding, y: card.frame.y + M.header + 12 }}
          v="center"
          color={palette.secondaryInk}
        />
      )}
    </g>
  );
}

const Card = memo(function Card({
  card,
  palette,
  selected,
  toggleHovered,
  isExport,
}: {
  card: RackCard;
  palette: Palette;
  selected: boolean;
  toggleHovered: boolean;
  isExport: boolean;
}) {
  const { frame, expanded, group } = card;
  const compact = !expanded && group.kind !== "rack";
  const left = frame.x + (compact ? 10 : M.padding);
  return (
    <g data-card={group.id}>
      {selected && (
        <path
          d={roundedRectD(inset(frame, -5), radius + 4)}
          {...fillOf(palette.selection, 0.09)}
          {...strokeOf(palette.selection)}
          strokeWidth={1.8}
        />
      )}
      {!expanded && <path d={roundedRectD(offset(frame, 0, 2), radius)} {...fillOf(palette.panelShadow)} />}
      {expanded && <path d={roundedRectD(frame, radius)} {...fillOf(palette.canvas)} />}
      <path
        d={roundedRectD(frame, radius)}
        {...(expanded ? fillOf(palette.secondaryInk, 0.1) : fillOf(palette.panelFill))}
        {...strokeOf(palette.panelStroke)}
        strokeWidth={1}
      />
      {compact ? (
        <SvgText
          text={truncated(group.title, TextStyles.hostname, frame.width - 48)}
          style={TextStyles.hostname}
          at={{ x: left, y: midY(card.toggle) }}
          v="center"
          color={palette.ink}
        />
      ) : (
        <>
          <SvgText text={group.title} style={TextStyles.cardTitle} at={{ x: left, y: frame.y + 8 }} color={palette.ink} />
          <SvgText
            text={cardSummary(card)}
            style={TextStyles.cardText}
            at={{ x: left, y: frame.y + 26 }}
            color={palette.secondaryInk}
          />
        </>
      )}
      {expanded ? (
        <UnitRows card={card} palette={palette} />
      ) : group.kind === "rack" ? (
        <RackSketch card={card} palette={palette} />
      ) : (
        <DeskContent card={card} palette={palette} />
      )}
      {!isExport && <Toggle card={card} hovered={toggleHovered} palette={palette} />}
    </g>
  );
});

/** The folded or the unfolded cards (they lie above and below the cables). */
export function CardLayer({
  cards,
  expanded,
  palette,
  selectedCards,
  hoverToggle,
  isExport,
}: {
  cards: RackCard[];
  expanded: boolean;
  palette: Palette;
  selectedCards: ReadonlySet<string>;
  /** Card whose toggle is under the pointer. */
  hoverToggle: string | null;
  isExport: boolean;
}) {
  return (
    <g>
      {cards
        .filter((card) => card.expanded === expanded)
        .map((card) => (
          <Card
            key={card.group.id}
            card={card}
            palette={palette}
            selected={!isExport && !expanded && selectedCards.has(card.group.id)}
            toggleHovered={hoverToggle === card.group.id}
            isExport={isExport}
          />
        ))}
    </g>
  );
}
