# Obrazovka PC v 3D učebně

## Co to je

Ve 3D učebně se u počítače na stole (šablona `hyperv-host`, později `lab-pc`) stiskne **C** a místo
okna konzole se „sedne“ k monitoru: malá plocha podobná Windows se třemi programy.

- **PuTTY**: okno *PuTTY Configuration* (strom kategorií, Session s přepínáním Host Name/Port a
  Serial line/Speed, uložené relace v `localStorage`, Close window on exit, About/Help/Open/Cancel,
  panel Serial 9600 8N1 XON/XOFF, Appearance a Colours se projeví v terminálu) a terminál
  `COM1 - PuTTY` (scrollback, označení = kopírování, pravé tlačítko = vložení, Ctrl+C/Ctrl+Z jdou do
  zařízení, systémová nabídka, „(inactive)“, chybová okna). Volby, které nic nedělají, jsou šedé.
- **Správce technologie Hyper-V**: seznam virtuálních počítačů, panel Akce, průvodce *Nový
  virtuální počítač* (název, šablona, síť Internet/Rack, VLAN 1–4094 s nápovědou, na kterém portu
  switche pro VM značka vyjde), nastavení síťové karty, připojení ke konzoli VM.
- **Příkazový řádek**: konzole počítače (`ipconfig`, `ping` …) v okně podobném Windows Terminálu.

Odchod: **Z** (když se nepíše), tlačítko *Odejít od PC* nebo **Esc** na prázdné ploše. Esc v okně
zavře dialog, v terminálu jde do zařízení. Relace zůstávají, i když hráč odejde a vrátí se.

Kód: `web/src/pc/` (vlastní chunk, načítá se líně z `room3d/Room3DHost.tsx`). Ukázka bez 3D:
`npm run dev`, pak `/pc-demo.html` (jen pro vývoj, do buildu nejde; běží na `mock-backend.ts`).

## Monitor ve 3D

Monitor počítače, u kterého ještě nikdo neseděl, je vypnutý (černé sklo, jeden materiál pro všechny). Po odchodu od PC ukazuje
jeho skutečnou obrazovku: okna na svých místech a ve svém pořadí, lištu a poslední řádky terminálů ve správných barvách.
Správce Hyper-V a PuTTY Configuration jsou zjednodušené, malé dialogy (průvodce, písmo, nápověda) mají jen titulek.

- `pc/screen-picture.ts`: `ScreenPicture` maluje do canvasu 1920 × 1080 ze stejného stavu jako `PcScreen` (`LabPC`,
  `TerminalModel`, rozepsaná nastavení PuTTY), ve stejných rozměrech jako `pc.css`. Co je v okně, pozná podle typu prvku, který
  vrací `content`. **Kdo změní vzhled v `pc.css` nebo přidá okno, ať upraví i tady.**
- `room3d/monitors.ts`: jednou za 250 ms porovná verze oken a terminálů a přemaluje jen to, co se změnilo. Samo nic nekreslí
  průběžně. Použitý monitor = jedno volání kreslení navíc a asi 11 MB textury (s mipmapami); malování trvá pod 1 ms.
- `MeshBasicMaterial`: obraz nezávisí na světle v místnosti.
- Použité počítače vrací `usedPCs(store)`. Stav žije jen s relacemi: v projektu ani v krocích zpět není. Smazaný počítač
  zhasne, po vrácení zpět se rozsvítí s původními relacemi.
- Při přiblížení na polovinu úhlu a víc se nad svítícím monitorem schová popisek, aby nezakrýval text.

## PcBackend

Obrazovka mluví se světem jen přes rozhraní `PcBackend` (`web/src/pc/backend.ts`). Nemá v sobě
žádnou logiku zařízení; tu dodá backend. Rozhraní nezávisí na přenosu: volání vrací `Promise`,
výstup a změny přicházejí jako události.

```ts
interface PcBackend {
  readonly hostname: string;
  serialPorts(): Promise<{ name: string; note: string }[]>;
  openSerial(port: string, settings: SerialSettings, events: SessionEvents): Promise<TerminalSession>;
  openNetwork(target: NetworkTarget, events: SessionEvents): Promise<TerminalSession>;   // SSH, Telnet …
  openCommandPrompt(events: SessionEvents): Promise<TerminalSession>;
  readonly vms: VmBackend;   // list, templates, subscribe, create, setNetwork, start, stop, remove, openConsole
}
interface TerminalSession { write(data: string): void; resize?(cols: number, rows: number): void; close(): void }
interface SessionEvents { data(text: string): void; close(): void; error(message: string): void }
```

Chyba = odmítnutý `Promise` s `Error`, jehož text se ukáže uživateli (u PuTTY anglicky jako ve
skutečném programu, jinak česky).

### Jak připojit skutečný backend

NetLab bude mít simulaci v Go (jádro přeložené do WASM v prohlížeči a Go API s REST + SSE). Simulované
sériové linky a virtuální počítače dodá tento backend (vlastní ho backend tým) přes totéž rozhraní:

- **WASM v prohlížeči**: `PcBackend` je tenká vrstva, která volá funkce jádra a jeho zpětná volání
  předává do `SessionEvents`.
- **REST + SSE**: každé volání je jeden POST (`openSerial`, `write`, `create` …); otevřená relace má
  jeden SSE proud s událostmi `data` / `close` / `error`, změny VM jeden proud, na který se navěsí
  `vms.subscribe`. `write` nečeká na odpověď, selhání přijde jako `error`.

Implementaci předá `labPCScreen(store, deviceID, make)` / `<PcScreen makeBackend={…}>`.

### Napojení na jádro NetSketche

`web/src/pc/netsketch-backend.ts` obaluje dnešní konzole (`CLISession`) a bere funkce jádra jako
vložené závislosti (`CoreFunctions`); výchozí `coreFunctions` jsou ty z jádra:

```ts
import { serialPeer } from "../cli/sim/serial";
import { addVirtualMachine, connectVirtualNIC, removeVirtualMachine, virtualMachines, vmTemplateIDs } from "../core/lab-pc";
export const coreFunctions: CoreFunctions = { serialPeer, vmTemplateIDs, virtualMachines, addVirtualMachine, connectVirtualNIC, removeVirtualMachine };
```

`labCore()` z nich udělá: COM port → `serialPeer` (konec `console` = konzole toho zařízení, jinak
tichá linka a věta do lišty), Hyper-V → seznam, vytvoření (+ přejmenování), změna sítě/VLAN,
odstranění. Lab konzole běží na 9600 8N1; jiná rychlost, počet bitů nebo parita dají
deterministicky „rozsypané“ znaky.

## Co zatím není skutečné

- Bez jádra (`labCore(store, {})`, např. pro jiný backend): COM porty se otevřou, ale jsou tiché (jako
  nezapojený kabel); Hyper-V řekne, že virtuální počítače zatím neumí.
- SSH, Telnet, Rlogin, Raw: odmítne se s vysvětlením (NetSketch síťové relace nesimuluje).
- Virtuální počítače nemají stav zapnuto/vypnuto: v jádře VM existuje = běží. Spustit a Vypnout to
  řeknou, nic nepředstírají. Jádro VM pojmenuje samo (`PC01-VM1`), název z průvodce je druhý krok undo.
- Terminál umí jen podmnožinu VT100, kterou používají konzole síťových prvků (bez scroll regionů a
  alternativní obrazovky). Logging, proxy, SSH klíče, X11, tunely jsou jen šedé volby.
- Schránka: prohlížeč může čtení odmítnout; pak se vkládá to, co se naposledy zkopírovalo na této
  obrazovce.
