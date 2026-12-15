// The terminal window of PuTTY (and, in other colours, of the command prompt): draws the visible rows,
// takes the keys, selects with the mouse. Selecting copies, the right button pastes.

import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { useIsomorphicLayoutEffect, useObservable } from "../ui/store-context";
import { copyText, readText } from "./clipboard";
import { keySequence, pasted } from "./keys";
import { ansiColour, type PuttySettings } from "./putty-settings";
import { ordered, type Place, type Run } from "./terminal";
import type { TerminalModel } from "./terminal-model";

const scrollbarWidth = 16;
const fallbackFonts = '"Liberation Mono", "DejaVu Sans Mono", monospace';

export const fontOf = ({ font, fontSize }: PuttySettings) => ({ family: `"${font}", ${fallbackFonts}`, px: Math.round((fontSize * 4) / 3) });

let canvas: CanvasRenderingContext2D | null = null;
export function cellSize(settings: PuttySettings): { width: number; height: number } {
  const { family, px } = fontOf(settings);
  canvas ??= document.createElement("canvas").getContext("2d");
  if (canvas) canvas.font = `${px}px ${family}`;
  return { width: canvas?.measureText("W").width || px * 0.6, height: Math.round(px * 1.2) };
}

/** Size of the text area that shows exactly the rows and columns of the settings. */
export function terminalSize(settings: PuttySettings): { width: number; height: number } {
  const cell = cellSize(settings);
  return {
    width: Math.ceil(settings.cols * cell.width) + 2 * settings.gap + (settings.scrollbar ? scrollbarWidth : 0),
    height: settings.rows * cell.height + 2 * settings.gap,
  };
}

export function runStyle({ style }: Run, colours: string[]): CSSProperties | undefined {
  const { fg, bg, bold, inverse } = style;
  const front = fg === null ? colours[bold ? 1 : 0] : colours[ansiColour(bold && fg < 8 ? fg + 8 : fg)];
  const back = bg === null ? colours[2] : colours[ansiColour(bg)];
  if (inverse) return { color: back, background: front };
  return fg === null && bg === null && !bold ? undefined : { color: front, background: bg === null ? undefined : back };
}

export function TerminalView({ model, active, onMenu }: { model: TerminalModel; active: boolean; onMenu: (x: number, y: number) => void }) {
  const version = useObservable(model);
  const { term, settings } = model;
  const { colours, gap } = settings;
  const cell = cellSize(settings);
  const { family, px } = fontOf(settings);

  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  /** The view follows the newest row; false while the user looks back. */
  const follows = useRef(true);
  const [scrolledTo, setScrolledTo] = useState(0);
  const [selection, setSelection] = useState<[Place, Place] | null>(null);
  const anchor = useRef<[Place, Place] | null>(null);
  const [flash, setFlash] = useState(false);

  const bottom = term.lineCount - term.rows;
  const first = follows.current ? bottom : Math.max(0, Math.min(scrolledTo, bottom));

  const toBottom = useCallback(() => {
    follows.current = true;
    const element = scroller.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, []);

  // New output: stay at the bottom, or jump there when the settings say so.
  const printed = term.dropped + term.lineCount;
  useIsomorphicLayoutEffect(() => {
    if (settings.scrollOnOutput || follows.current) toBottom();
  }, [printed, version, toBottom]);

  // The window decides how many rows and columns there are.
  useEffect(() => {
    const element = scroller.current!;
    const fit = () => {
      if (element.clientWidth === 0) return; // minimised
      model.resize(
        Math.max(2, Math.floor((element.clientWidth - 2 * gap + 0.5) / cell.width)),
        Math.max(1, Math.floor((element.clientHeight - 2 * gap) / cell.height)),
      );
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, [model, gap, cell.width, cell.height, settings.scrollbar]);

  const { bells } = term;
  const heard = useRef(bells);
  useEffect(() => {
    if (bells === heard.current) return;
    heard.current = bells;
    if (settings.bell !== "visual") return;
    setFlash(true);
    const timer = window.setTimeout(() => setFlash(false), 90);
    return () => {
      window.clearTimeout(timer);
      setFlash(false);
    };
  }, [bells, settings.bell]);

  const send = (data: string) => {
    if (settings.scrollOnKey) toBottom();
    model.send(data);
  };
  const paste = async () => send(pasted(await readText()));

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing || event.key === "Dead") return;
    if (event.shiftKey && (event.key === "PageUp" || event.key === "PageDown")) {
      event.preventDefault();
      scroller.current?.scrollBy({ top: (event.key === "PageUp" ? -1 : 1) * (term.rows - 1) * cell.height });
      return;
    }
    if (event.shiftKey && event.key === "Insert") {
      event.preventDefault();
      void paste();
      return;
    }
    const data = keySequence(event, settings);
    if (data === null) return;
    event.preventDefault();
    setSelection(null);
    send(data);
  };

  // MARK: Mouse
  const placeAt = (event: { clientX: number; clientY: number }, round = Math.round): Place => {
    const box = scroller.current!.getBoundingClientRect();
    const row = first + Math.floor((event.clientY - box.top - gap) / cell.height);
    const col = round((event.clientX - box.left - gap) / cell.width);
    return { row: term.dropped + Math.max(0, Math.min(row, term.lineCount - 1)), col: Math.max(0, Math.min(col, term.cols)) };
  };
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    const isScrollbar = event.clientX > scroller.current!.getBoundingClientRect().left + scroller.current!.clientWidth;
    if (isScrollbar) return;
    event.preventDefault();
    input.current?.focus({ preventScroll: true });
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const at = placeAt(event);
    anchor.current = [at, at];
    setSelection(null);
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!anchor.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const box = scroller.current!.getBoundingClientRect();
    if (event.clientY < box.top) scroller.current!.scrollTop -= cell.height;
    if (event.clientY > box.bottom) scroller.current!.scrollTop += cell.height;
    const [from, to] = ordered(anchor.current[0], placeAt(event));
    setSelection(from.row === to.row && from.col === to.col ? null : [from, to]);
  };
  const onPointerUp = () => {
    if (anchor.current && selection) copyText(term.text(...selection));
    anchor.current = null;
  };
  const onDoubleClick = (event: MouseEvent) => {
    const word = term.wordAt(placeAt(event, Math.floor));
    setSelection(word);
    copyText(term.text(...word));
  };

  const rows = [];
  for (let i = 0; i < term.rows; i++) {
    const runs = term.runs(first + i);
    rows.push(
      <div key={i} className="pc-term-row" style={{ height: cell.height }}>
        {runs.map((run, k) => {
          const style = runStyle(run, colours);
          return style ? (
            <span key={k} style={style}>
              {run.text}
            </span>
          ) : (
            run.text
          );
        })}
      </div>,
    );
  }

  const marks = [];
  if (selection) {
    const [from, to] = selection;
    for (let row = Math.max(from.row, term.dropped + first); row <= Math.min(to.row, term.dropped + first + term.rows - 1); row++) {
      const start = row === from.row ? from.col : 0;
      const end = row === to.row ? to.col : term.cols;
      marks.push(
        <div
          key={row}
          className="pc-term-mark"
          style={{ left: start * cell.width, width: (end - start) * cell.width, top: (row - term.dropped - first) * cell.height, height: cell.height }}
        />,
      );
    }
  }

  const { row, col, char } = term.cursor;
  const cursorClass = ["pc-term-cursor", settings.cursor, active ? "" : "hollow", settings.cursorBlinks ? "blinks" : ""].filter(Boolean).join(" ");
  return (
    <div
      className={flash ? "pc-term flash" : "pc-term"}
      style={
        {
          "--term-fg": colours[0],
          "--term-bg": colours[2],
          "--term-cursor": colours[5],
          "--term-cursor-text": colours[4],
          fontFamily: family,
          fontSize: px,
          lineHeight: `${cell.height}px`,
        } as CSSProperties
      }
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={onDoubleClick}
      onContextMenu={(event) => {
        event.preventDefault();
        if (settings.mouse === "windows" || event.ctrlKey) onMenu(event.clientX, event.clientY);
        else void paste();
      }}
    >
      <div
        ref={scroller}
        className={settings.scrollbar ? "pc-term-scroll" : "pc-term-scroll bare"}
        tabIndex={-1}
        onScroll={(event) => {
          const { scrollTop, scrollHeight, clientHeight } = event.currentTarget;
          follows.current = scrollTop >= scrollHeight - clientHeight - 2;
          setScrolledTo(Math.round(scrollTop / cell.height));
        }}
      >
        <div style={{ height: term.lineCount * cell.height + 2 * gap }}>
          <div className="pc-term-page" style={{ height: term.rows * cell.height + 2 * gap, padding: gap }} role="log" aria-live="off" aria-label={`Obrazovka ${model.title}`}>
            <div className="pc-term-grid">
              {rows}
              {marks}
              {row >= first && row < first + term.rows && (
                <div className={cursorClass} style={{ left: col * cell.width, top: (row - first) * cell.height, width: cell.width, height: cell.height }}>
                  {char}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
      <textarea
        ref={input}
        className="pc-term-input"
        data-autofocus
        aria-label={`Klávesnice ${model.title}`}
        spellCheck={false}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        rows={1}
        style={{ left: gap + col * cell.width, top: gap + Math.max(0, row - first) * cell.height, height: cell.height }}
        onKeyDown={onKeyDown}
        onPaste={(event) => {
          event.preventDefault();
          send(pasted(event.clipboardData.getData("text/plain")));
        }}
        // Characters made of a dead key (ř, ě) come here whole.
        onInput={(event) => {
          if ((event.nativeEvent as InputEvent).isComposing) return;
          send(event.currentTarget.value);
          event.currentTarget.value = "";
        }}
        onCompositionEnd={(event) => {
          send(event.data);
          event.currentTarget.value = "";
        }}
      />
    </div>
  );
}
