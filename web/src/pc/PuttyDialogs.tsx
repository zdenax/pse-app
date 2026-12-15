// The small windows of PuTTY: messages, font, event log, about and help.

import { useState } from "react";
import { defaultSettings, fonts } from "./putty-settings";

export type MessageButton = "OK" | "Cancel" | "Ano" | "Ne";

export function MessageBox({
  text,
  kind,
  buttons,
  onPress,
}: {
  text: string;
  kind: "error" | "question" | "info";
  buttons: MessageButton[];
  onPress: (button: MessageButton) => void;
}) {
  return (
    <div className="w32 w32-message">
      <div className="w32-message-body">
        <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
          <circle cx="16" cy="16" r="14" fill={kind === "error" ? "#c42b1c" : "#0f6cbd"} />
          {kind === "error" && <path d="M11 11l10 10M21 11L11 21" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" />}
          {kind === "question" && (
            <>
              <path d="M12 12.6c.3-2.2 1.9-3.6 4.1-3.6 2.4 0 4 1.4 4 3.4 0 3-4 3-4 6" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" />
              <circle cx="16.1" cy="22.8" r="1.6" fill="#fff" />
            </>
          )}
          {kind === "info" && (
            <>
              <circle cx="16" cy="10" r="1.7" fill="#fff" />
              <path d="M16 14.6v8" stroke="#fff" strokeWidth="2.8" strokeLinecap="round" />
            </>
          )}
        </svg>
        <p role="alert">{text}</p>
      </div>
      <div className="w32-message-actions">
        {buttons.map((button, i) => (
          <button key={button} type="button" className={i === 0 ? "w32-button default" : "w32-button"} data-autofocus={i === 0 || undefined} onClick={() => onPress(button)}>
            {button}
          </button>
        ))}
      </div>
    </div>
  );
}

const sizes = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24];

export function FontDialog({ font, size, onPick, onCancel }: { font: string; size: number; onPick: (font: string, size: number) => void; onCancel: () => void }) {
  const [family, setFamily] = useState(font);
  const [points, setPoints] = useState(size);
  return (
    <form
      className="w32 w32-font"
      onSubmit={(event) => {
        event.preventDefault();
        onPick(family, points);
      }}
    >
      <div className="w32-columns">
        <label className="w32-stack">
          Font:
          <select size={7} value={family} data-autofocus onChange={(event) => setFamily(event.target.value)}>
            {fonts.map((name) => (
              <option key={name} style={{ fontFamily: `"${name}", monospace` }}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className="w32-stack narrow">
          Size:
          <select size={7} value={points} onChange={(event) => setPoints(Number(event.target.value))}>
            {[...new Set([...sizes, size])].sort((a, b) => a - b).map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </label>
      </div>
      <fieldset className="w32-group">
        <legend>Sample</legend>
        <div className="w32-sample" style={{ fontFamily: `"${family}", monospace`, fontSize: (points * 4) / 3 }}>
          SW1&gt; enable
        </div>
      </fieldset>
      <div className="w32-actions">
        <button type="submit" className="w32-button default">
          OK
        </button>
        <button type="button" className="w32-button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export function EventLog({ lines, onClose }: { lines: string[]; onClose: () => void }) {
  return (
    <div className="w32 w32-log">
      <ol tabIndex={0} aria-label="Event Log">
        {lines.map((line, i) => (
          <li key={i}>{line}</li>
        ))}
      </ol>
      <div className="w32-message-actions">
        <button type="button" className="w32-button default" data-autofocus onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}

export function AboutPutty({ onClose }: { onClose: () => void }) {
  return (
    <div className="w32 w32-about">
      <strong>PuTTY v podání NetSketche</strong>
      <p>Napodobenina pro výuku: vypadá a ovládá se jako PuTTY, ale jeho kód neobsahuje.</p>
      <p>Skutečný PuTTY napsal Simon Tatham se spolupracovníky a je volně ke stažení na webu chiark.greenend.org.uk.</p>
      <div className="w32-message-actions">
        <button type="button" className="w32-button default" data-autofocus onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}

const { speed, dataBits, stopBits } = defaultSettings;

export function PuttyHelp() {
  return (
    <div className="w32-help" tabIndex={0} data-autofocus>
      <h3>Připojení na konzoli switche nebo routeru</h3>
      <ol>
        <li>Kabelem spojte COM1 počítače s konzolí zařízení.</li>
        <li>
          V panelu Session zvolte <b>Serial</b>, Serial line <b>COM1</b>, Speed <b>{speed}</b>.
        </li>
        <li>
          V panelu Connection &gt; Serial nechte {dataBits} datových bitů, {stopBits} stop bit a paritu None.
        </li>
        <li>Stiskněte Open a v okně Enter. Teprve pak se zařízení ozve.</li>
      </ol>
      <h3>Když se nic neděje</h3>
      <ul>
        <li>Prázdná obrazovka: kabel nevede na konzoli. Kam vede, ukáže ikona konektoru vpravo dole na liště.</li>
        <li>Nesmyslné znaky: jiná rychlost, počet bitů nebo parita, než má zařízení.</li>
        <li>„Access is denied“: port už drží jiné okno PuTTY.</li>
        <li>Nic se nevypisuje a před tím ano: Ctrl+S výpis zastaví, Ctrl+Q ho pustí dál.</li>
      </ul>
      <h3>Myš a klávesy</h3>
      <ul>
        <li>Označení myší kopíruje, pravé tlačítko vkládá.</li>
        <li>Ctrl+C a Ctrl+Z jdou do zařízení.</li>
        <li>Shift+Page Up a Shift+Page Down listují zpět.</li>
        <li>Klik na ikonu v titulku (nebo Alt+mezerník) otevře nabídku okna.</li>
      </ul>
    </div>
  );
}
