// Everything written over the 3D picture: crosshair, the line with the actions possible right now, a
// short message after an action and the walk / look-around switch. The state comes from Room3DHost.

import { Icon } from "../ui/icons";
import type { ActionID, Hint } from "./interaction";

export interface HudState {
  walking: boolean;
  /** The mouse steers the view. */
  locked: boolean;
  /** Sounds are on. */
  sound: boolean;
  /** "V ruce: SW1", "Kabel z: SW1 Fa0/1" or "". */
  hands: string;
  hints: Hint[];
  toast: { text: string; bad: boolean } | null;
}

const walkHelp = "Klikněte do učebny a choďte: WASD nebo šipky, Shift rychleji, kolečko přiblíží, Z pustí myš, O rozhled.";
const orbitHelp = "Rozhled: myš otáčí, kolečko přibližuje, pravé tlačítko posouvá, O chůze.";

export function RoomHud({ state, onAction, onMode, onSound }: { state: HudState; onAction: (id: ActionID) => void; onMode: () => void; onSound: () => void }) {
  const { walking, locked, sound, hands, hints, toast } = state;
  return (
    <>
      {locked && <div className="room3d-crosshair" aria-hidden="true" />}
      <div className="room3d-top">
        <button type="button" aria-pressed={sound} title={sound ? "Vypne zvuky (M)" : "Zapne zvuky (M)"} onClick={onSound}>
          <Icon name={sound ? "sound" : "soundOff"} size={16} /> Zvuky
        </button>
        <button type="button" className="room3d-mode" aria-pressed={!walking} title="Přepne chůzi a rozhled (O)" onClick={onMode}>
          {walking ? "Chůze" : "Rozhled"}
        </button>
      </div>
      <div className="room3d-bottom">
        <div className={toast?.bad ? "room3d-toast bad" : "room3d-toast"} role="status">
          {toast && (
            <>
              <Icon name={toast.bad ? "warning" : "check"} size={16} />
              {toast.text}
            </>
          )}
        </div>
        <div className="room3d-hints">
          {hands && <strong className="room3d-hands">{hands}</strong>}
          {hints.map((hint) =>
            hint.action ? (
              <button key={hint.key + hint.label} type="button" onClick={() => onAction(hint.action!)}>
                <kbd>{hint.key}</kbd> {hint.label}
              </button>
            ) : (
              <span key={hint.key + hint.label}>
                {hint.key && <kbd>{hint.key}</kbd>} {hint.label}
              </span>
            ),
          )}
        </div>
        {!locked && <div className="room3d-help">{walking ? walkHelp : orbitHelp}</div>}
      </div>
    </>
  );
}
