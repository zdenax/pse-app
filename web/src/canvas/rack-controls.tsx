// Keyboard and screen-reader access to the cards: one button per card, laid exactly over the card
// that the SVG draws. The mouse goes through the canvas (hit testing), so the buttons ignore it.

import { cardSummary, type RackCard } from "./rack-view";
import type { CanvasViewportLike } from "./input";
import "./rack-view.css";

const kindName = { rack: "Skříň ", desk: "", spares: "" } as const;

export function CardButtons({
  cards,
  viewport,
  onToggle,
  onFocus,
  onEscape,
}: {
  cards: RackCard[];
  viewport: CanvasViewportLike;
  onToggle: (id: string) => void;
  onFocus: (card: RackCard) => void;
  onEscape: () => void;
}) {
  return (
    <div className="ns-card-buttons" role="group" aria-label="Skříně a stoly">
      {cards.map((card) => {
        const frame = viewport.viewRect(card.frame);
        const { id, title, kind } = card.group;
        return (
          <button
            key={id}
            type="button"
            className="ns-card-button"
            data-card-button={id}
            aria-expanded={card.expanded}
            aria-label={`${kindName[kind]}${title}, ${cardSummary(card)}`}
            style={{ left: frame.x, top: frame.y, width: frame.width, height: frame.height }}
            onClick={() => onToggle(id)}
            onFocus={() => onFocus(card)}
            onKeyDown={(event) => {
              if (event.key === "Escape") onEscape();
            }}
          />
        );
      })}
    </div>
  );
}
