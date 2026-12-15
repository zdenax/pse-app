# 3D učebna (NetSketch)

Plán a cíle: `netsketch-3d-plan/PLAN.md` (mimo repo). Tento dokument se po fázích 1–5 rozšíří
o popis scény a návod „jak přidat zařízení / místnost“ (viz plán, fáze 5).

## Návrh (fáze 0)

Odkazy jsou `soubor:řádek` v `web/` (pokud není uvedeno jinak). Repo nemá `graphify-out/` ani
`CLAUDE.md`, takže průzkum šel přes grep.

### 1. Patch panel v simulaci: průchod NEEXISTUJE

- Katalog: `Sources/NetSketchCore/Resources/devices.json:668` šablona `patch-panel-24-cat6a`,
  kategorie `patch panel`, **jedna** skupina `names` s 24 porty RJ45 (názvy jako „5 70.089“,
  „22 SW3“), layout 1 řada. Sdílený se Swiftem; web ho importuje přímo
  (`src/core/catalog.ts:12`, `bundledCatalog`). 34 šablon, 29 kB.
- Simulace: `isSwitching` = jen switch / L3 switch / AP (`src/cli/sim/network-simulator.ts:304`).
  Všechno ostatní, tedy i patch panel, je „routed“ (`isRouted :314`) a `channels()` (`:324`) dá každému
  jeho portu vlastní izolovaný uzel `port|dev|port`. Dva kabely do dvou různých portů panelu se
  tedy nespojí; panel je slepá ulička.
- Jeden port = jeden kabel: `store.connect` odmítne obsazený port (`src/core/store.ts:669-670`,
  `portInUse`) a oba konce na jednom zařízení (`:668`, `sameDevice`). „Dva linky přes jeden port“
  nejde. Proto potřebujeme zadní stranu. (Kabel oběma konci v jednom průchozím panelu je od té doby povolený,
  viz Zapojení učebny.)
- CDP/LLDP: `cabledNeighbors` panel záměrně přeskakuje (`src/cli/ios-show.ts:509`), takže
  switch za panelem sousedy nevidí. Konzole panelu není (`src/cli/session.ts:80`).
- Testy panel simulují jen přes katalog (`test/core/support.ts:52`); chování průchodu nehlídá nic.

**Navržené řešení (minimální, jen web, bez zásahu do Swiftu):**

1. Nová web-only šablona `patch-panel-24-cat6a-2s` ve `core/lab-707.ts` (ne v `devices.json`,
   ten patří zmrazenému Swiftu; `store.addDeviceFromTemplate` bere šablonu mimo katalog,
   `src/core/store.ts:425`). Dvě skupiny po 24: skupina 0 „Přední“ (patch kabel ke switchi,
   názvy jako dnes), skupina 1 „Zadní“ (pevná kabeláž ke zásuvce). Port N přední ↔ port N zadní.
2. Průchod v simulaci: před `buildInterfaces` (`network-simulator.ts:277`) nahradit řetěz
   `X – panel.přední N` + `panel.zadní N – Y` jedním virtuálním linkem `X – Y`
   (čistá funkce `collapsePatchPanels(project)` v `core/`). Projdou tak všechny kanály včetně
   VLAN trunků a nic dalšího v simulátoru se nemění. Panel jinak než 2×N skupin (starý 1×24) se
   nezmění.
3. Totéž pro `portPeer` (`src/cli/model-access.ts:145`) / `PeerSnapshot` (`:192`), aby CDP a
   stav linku viděly skutečného souseda. Volitelné, viz otevřené otázky.

**Co by to rozbilo:** nic u starých souborů (staré panely mají 1 skupinu, dál izolované).
Riziko: `layer2Path` animace paketů vrací id virtuálního (= prvního) linku, takže se animace
nad panelem „zkrátí“; u linku se stavem/latencí platí hodnoty prvního kabelu. Kdo upraví
`links` přímo v simulátoru, musí počítat s kopií projektu. Nový test: PC – panel – switch – PC
pingne, 2 panely za sebou, nezapojená zadní strana = bez spojení.

### 2. Store, undo, app-model

- Přidání zařízení: `store.addDevice(templateID, at, hostname?)` (`src/core/store.ts:418`) /
  `addDeviceFromTemplate` (`:425`); UI cesta `app.addDevice` (`src/ui/app-model.ts:429`).
  Poloha 2D se ve 3D ignoruje (použije se `freeSpot`).
- Linky: `store.connect(a, b, cable?)` (`:662`), `clickPort` dvoukliková varianta (`:687`),
  `removeLink(id)` (`:718`), `removeDevices` (`:438`, smaže i kabely).
- Undo: každý `mutate` (`:898`) = jeden krok, snapshot celého `Project` (`pushUndo :929`);
  skupina `beginUndoGroup/endUndoGroup` (`:304/:314`) slučuje víc operací do jednoho kroku
  (použít pro „vyndat + zapojit“). `restore` (`:937`) zachová jen `viewMode`; všechno ostatní
  včetně nového pole `room` se tedy vrací undo automaticky.
- UI čte store přes `useObservable`/`useStoreVersion` (`src/ui/store-context.tsx:24`); 3D
  scéna se má přihlásit přes `store.subscribe` a překreslit podle `store.version`.
- `app-model` = `src/ui/app-model.ts:99` (`class AppModel`, vlastní `version`/`subscribe`/
  `changed()`, `:155-166`). Stav „3D režim“ se přidá jako `private _room3d = false` + getter/setter
  podle vzoru `paletteVisible` (`:183`); **neukládá se**, `ViewMode` (`src/core/model.ts:21`) se
  nemění. Kamera a inventář jsou stav 3D modulu, ne projektu.
- Klávesy: `App.tsx:112-122` má globální `keydown` (Delete/Backspace = smazat výběr, Alt+T =
  konzole, Cmd+Z/S…). Ve 3D režimu musí `onKeyDown` při `app.room3d` Delete/Backspace
  ignorovat (nechceme smazat zařízení omylem), Alt+T a undo nechat.

### 3. Volitelné pole `room` v projektu

- `Project` (`src/core/model.ts:160`) dostane `room?: LabRoom` (volitelné, jako `protocols?`
  u `Device`, `:122`).
- Čtení: `readProject` (`src/core/project-io.ts:94`) přidat
  `room: optional(c, "room", path, readRoom)` jen když klíč existuje (neukládat `undefined`).
- Zápis: `projectJSON` (`:259`) přidat `room: project.room ? roomJSON(project.room) : undefined`;
  `writeJSON` klíče s `undefined` vynechá (`src/core/json-writer.ts:43`), takže projekt bez 3D
  dat je bajtově stejný jako dnes. Swift klíč `room` při čtení ignoruje (Codable) a při uložení
  ho zahodí; to je přijatelné, zdokumentovat.
- Testy, které to hlídají: `test/core/examples-roundtrip.test.ts` (4 soubory z `examples/`
  decode+encode bajtově) a `test/core/serialization.test.ts` (round trip, „files without new
  fields still decode“ `:103`). Přidat: soubor s `room` round trip, a assert, že projekt bez
  `room` neobsahuje řetězec `"room"`.
- `repairProject` (`project-io.ts:443`) při `...project` pole `room` zachová; doplnit, aby zahodil
  sloty a `spares` s neexistujícím `deviceID` (a `validateProject` to hlásil).
- Store potřebuje `setRoom(room | undefined)` (mutate, 1 undo krok) v `store-api.ts`, `store.ts`
  a v `FakeStore` (`test/ui/fakes.ts:104`), jinak typecheck selže.

### 4. Přepínač, vykreslení, konzole

- Přepínač: `src/ui/Toolbar.tsx:48-53` (segment „Fyzický/Logický“, `:127-142`). Přidat vedle
  samostatné tlačítko „Učebna 3D“ (`aria-pressed={app.room3d}`), ne třetí `ViewMode`.
- Vykreslení: `App.tsx:139-160`, `<main className="canvas-area">` obsahuje `<CanvasHost>`
  (`src/ui/CanvasHost.tsx:21`). Při `app.room3d` se místo něj vykreslí `<Room3DHost>` přes
  `React.lazy(() => import("../room3d/Room3DHost"))` + `Suspense`. Viewport (`app.viewport`)
  žije v `AppModel`, takže přepnutí zpět zachová pohled. `vite.config.ts` nic nemění
  (Rollup dělí chunk u `import()`; `three` se tak do hlavního bundlu nedostane).
  Základ: `dist/assets/index-*.js` 820 kB (nezgzipováno), `export-*.js` 74 kB; po fázi 1
  porovnat `npm run build`.
- Konzole: `app.openConsole(deviceID)` (`app-model.ts:510`; okno řeší `ConsoleManager.open`,
  `src/ui/console-manager.ts:133`, vykresluje `<ConsoleWindows/>` `App.tsx:160`, plovoucí
  okna nad vším). Ve 3D stačí zaměřené zařízení vybrat (`store.selection`) a volat
  `app.openConsole`; Alt+T to už dělá. Před otevřením `app.consoleUnavailableReason(device)`
  (patch panel konzoli nemá). Pointer lock je nutné před otevřením pustit (`document.exitPointerLock()`).

### 5. Čelo zařízení

- `devicePanelGrid(device)` (`src/core/panel-layout.ts:248`) vrací `PanelGrid` v buňkách
  (`rows`, `width`, `slots[i]` = `{portIndex,row,x}` pro `device.ports[i]`, `sections` s popisky
  a prázdnými sloty HWIC/NME). Použít přímo; `Device.layout` je snapshot šablony.
  Texturu čela kreslit z `PanelGeometry` (`src/canvas/panel-geometry.ts:162`, `PanelMetrics :30`)
  jen pokud ji lze použít bez DOM (ověřit ve fázi 1), jinak vlastní kreslení do `OffscreenCanvas`
  podle gridu (porty = obdélníky, popisek = `port.name`, barva podle `connector`).
- Šablony nenesou rozměr ani výšku v U. Navrhuji tabulku v `core/rack.ts`:

```ts
export const unitHeightByTemplate: Record<string, number> = {
  "patch-panel-24-cat6a": 1, "patch-panel-24-cat6a-2s": 1, "netgear-fs726t": 1,
  "hp-procurve-2524": 1, "cisco-catalyst-2960-24": 1, "cisco-catalyst-2960-48": 1,
  "cisco-catalyst-3750-48ps": 1, "cisco-catalyst-3550-48": 1, "cisco-2811": 1,
  "dell-s3048-on": 1, "cisco-isr-4321": 1, "mikrotik-crs326-24g-2s": 1,
};
export const unitHeightByCategory = { /* výchozí */ "patch panel": 1, switch: 1, "L3 switch": 1,
  router: 1, server: 2, AP: 1, PC: 1 };
export function unitHeight(d: { templateID: string; category: DeviceCategory }): number
```

  PC (`lab-pc`, dřív `hyperv-host`) nepatří do racku, jen na stůl; ve slotu ho `validate` odmítne.
  Přesnost výšek (3750-48PS a 3560 jsou 1U) je z výrobců, ověřit u jiných modelů.

### 6. Katalog pro základ skříně a stoly

| Role | Šablona (`devices.json`) | Porty |
|---|---|---|
| patch panel | `patch-panel-24-cat6a` (:668) → nově `-2s` (web-only) | 24 (+24 zadních) |
| switch pro VM | `netgear-fs726t` (24×100M + 2×Gi/SFP sdílené, bez konzole) | 26 + 2 SFP |
| switch pro VM | `hp-procurve-2524` (24 + 2 mini-GBIC + Console) | 27 |
| Switch 1–3 | `cisco-catalyst-2960-24` (24 Fa + 2 Gi + Console) | 27 |
| Cisco 2811 ×3 | `cisco-2811` (2 Fa, HWIC/NME jen prázdné pozice, Console, Aux) | 4 |
| PC na stole | `lab-pc` (web-only, `core/lab-pc.ts`: COM1–COM3, LAN1, LAN2 + virtuální přepínače, kategorie `server`) | 5 + 16 vnitřních |

V `devices.json` není panel `-2s` a PC `lab-pc`. Routery jsou v 70.5 a 70.6 `cisco-isr-4321`. Na 6 skříní: 7 panelů,
6 switchů VM, 18× 2960, 12× 2811, 6× ISR 4321 a 13 PC = 62 zařízení.
Výkon 2D plátna při tolika zařízeních ověřit už ve fázi 1 (`Načíst učebnu` = jedna undo skupina).

### Datový model (`web/src/core/rack.ts`)

```ts
import type { DeviceCategory } from "./model";

/** Volitelné pole `room` v projektu. Čisté JSON, žádné odkazy; deviceID = Device.id. */
export interface LabRoom {
  formatVersion: 1;
  presetID: string;                 // "lab-707" – podle něj se najde geometrie místnosti
  racks: Rack[];
  floorBoxes: FloorBox[];
  desks: Desk[];
  outletMap: OutletMapping[];       // celé mapování na jednom místě, viz estimate
  spares: string[];                 // inventář: zařízení v projektu bez slotu
}
export interface Rack {
  id: string;                       // "IDF70.1"
  wall: "north" | "south";
  order: number;                    // pořadí zleva ve zdi
  heightU: number;                  // odhad 22, ověřit z fotek
  slots: RackSlot[];
  top: string[];                    // volná zařízení na vrchu skříně (deviceID)
}
export interface RackSlot { u: number; deviceID: string }   // u = 1 nahoře; výška z unitHeight()
export interface FloorBox { id: string; outlets: string[] }  // "PK1", ["70.001", …]
export interface Desk { id: string; x: number; z: number; rotation: number; seats: Seat[] }
export interface Seat { outlet?: string; deviceID?: string; vms?: string[] }   // vms = virtuální počítače toho PC
export interface OutletMapping { outlet: string; rackID: string; panelPort: number; estimate: boolean;
                                 panelDeviceID?: string }  // jen zásuvky druhého panelu skříně

export const unitHeight: (d: { templateID: string; category: DeviceCategory }) => number;
export function validateRoom(room: LabRoom, deviceIDs: ReadonlySet<string>,
                             heightOf: (id: string) => number): string[]; // Czech sentences
export function freeSlots(rack: Rack, heightOf: (id: string) => number): { u: number; sizeU: number }[];
export function placeInRack(room: LabRoom, rackID: string, u: number, deviceID: string, sizeU: number): LabRoom;
export function takeFromRack(room: LabRoom, deviceID: string): LabRoom;   // → spares
```

Funkce jsou čisté (vrací nový `LabRoom`), zápis do projektu přes `store.setRoom` uvnitř
`beginUndoGroup`. `deviceID` zařízení, které je v projektu, ale ve slotu není, = `spares`.
`panelPort` je číslo portu N (přední i zadní). Zásuvka → PC kabel = `Link` PC(LAN2) ↔
zadní port panelu N; patch kabel = `Link` přední port N ↔ switch.

### Soubory fází

| Fáze | Nové | Změněné |
|---|---|---|
| 1 | `core/rack.ts`, `core/lab-707.ts` (data, šablona `-2s`), `room3d/Room3DHost.tsx`, `room3d/scene.ts`, `room3d/front-texture.ts`, `test/core/rack.test.ts`, `test/core/lab-707.test.ts` | `core/model.ts` (`room?`), `core/project-io.ts` (read/write/repair), `core/store.ts` + `store-api.ts` (`setRoom`), `test/ui/fakes.ts`, `core/index.ts` (export), `ui/app-model.ts` (`room3d`), `ui/Toolbar.tsx`, `ui/App.tsx` (lazy), `package.json` + lock (`three`, `@types/three`), `test/core/serialization.test.ts`, `cli/sim/network-simulator.ts` + `core/patch-panels.ts` (collapse) + test |
| 2 | `room3d/walk.ts`, `room3d/room-geometry.ts`, `room3d/desks.ts` | `lab-707.ts` (geometrie, stoly, PK), `scene.ts` |
| 3 | `room3d/inventory.ts`, `room3d/Inventory.tsx` | `rack.ts`, `scene.ts`, `Room3DHost.tsx`, `ui/App.tsx` (klávesy) |
| 4 | `room3d/cabling.ts`, `room3d/cables.ts` | `scene.ts`, `Room3DHost.tsx`, případně `cli/model-access.ts` (`portPeer` přes panel) |
| 5 | screenshoty, README odkaz | `docs/3d-ucebna.md` (zbytek kapitol) |

### Rizika

- Velikost: `three` ~0,6 MB min; musí zůstat v lazy chunku (kontrola `npm run build`).
- Pointer lock + globální `keydown` v `App.tsx` + `CanvasView` (`src/canvas/CanvasView.tsx:279`): při 3D se
  `CanvasView` odpojí, ale Delete musí ošetřit i `App`. Pointer lock nejde v testech (jsdom není).
- ~152 zařízení v jednom projektu: 2D plátno i simulace (`NetworkSimulator` se staví z celého
  projektu) mohou zpomalit; měřit.
- Projekt vytvořený ve 3D otevřený ve Swiftu ztratí `room` při uložení.
- `Device.templateID` `-2s` není v katalogu: ověřit Inspector/`device-editor` (`grep templateID`
  v `src/ui` nic kritického nenašel, ale nezkoušeno v UI).
- Odhad mapy zásuvek je v `outletMap` označený `estimate: true`.

### Otevřené otázky

1. Přijmout dvě skupiny portů panelu (přední/zadní) a kolaps linků v simulátoru? Má se `-2s`
   nabízet i v běžné paletě 2D (přidat do `devices.json` až po souhlasu se zásahem do Swiftu)?
2. Má panel „vidět“ v CDP skutečného souseda (reálně ano), tj. změnit `ios-show.ts:509`?
3. Je Cisco 2811 opravdu 1U ve skříni (modelová řada 2801/2811 je 1RU)? A výška skříní 22U?
4. Smí Swift app při uložení zahodit pole `room`, nebo má dostat stejnou podporu?
5. Kolik zařízení smí „Načíst učebnu 7.07“ vytvořit najednou (152) — nemá se základ vytvářet
   líně (jen zobrazené skříně)?
6. Hyper-V PC: vyřešeno, viz Virtuální počítače v kapitole Zapojení učebny.

## Fáze 1a: implementace (data, preset, průchozí panel)

Hotovo: `core/rack.ts`, `core/lab-707.ts`, `cli/sim/patch-panels.ts`, `Project.room?`, `store.setRoom`,
menu Soubor → „Načíst učebnu 7.07“ (nový projekt + základ, vše 1 undo krok, pak `viewport.fit()`).
Bez nové závislosti; 3D scéna a přepínač až ve fázi 1b.

### Odchylky od návrhu

- `placeInRack(room, rackID, u, deviceID, sizeU, heightOf)` má navíc `heightOf`: kolizi s ostatními
  zařízeními ve skříni nejde zjistit bez jejich výšky (room ukládá jen `u`).
  Zařízení, které už v místnosti je (slot, vrch, inventář), se přesune, ne zduplikuje.
- `collapsePatchPanels` je v `cli/sim/patch-panels.ts` (ne v `core/`) a volá se na JEDNOM místě,
  v konstruktoru `NetworkSimulator`. Platí tedy pro ping, traceroute i animaci.
- Rozpoznání dvoustranného panelu: kategorie `patch panel`, skupina 0 a skupina 1 stejně velké,
  port N skupiny 0 ↔ port N skupiny 1 (podle pořadí, ne podle názvu). Starý panel (1 skupina) se nemění.
- `validateRoom` neodmítá PC ve skříni (`lab-pc` má kategorii `server`, výška 2 U); kontrola
  „co patří do racku“ přijde s vyndáváním ve fázi 3.
- `repairProject` zatím slotům/spares s neexistujícím `deviceID` nesahá (`validateRoom` je ale hlásí).
  Swift `room` při uložení zahodí (jak bylo v návrhu).

### Zásuvka v simulaci

Zásuvka není zařízení. Kabel PC → zásuvka se v projektu uloží jako `Link` PC (LAN2) → ZADNÍ port
panelu `B_N`, kde N = `OutletMapping.panelPort` zásuvky (zásuvka je jen 3D „zkratka“ k tomuto portu).
Na panelu na stole vypadá stejný kabel jako propoj Rack → 101, viz Zapojení učebny.
Patch kabel = `Link` přední port `F_N` → switch. `collapsePatchPanels` pak z dvojice udělá jeden
link PC – switch. Řetěz přes víc panelů funguje; nekompletní dvojice = žádný link; stav linku:
konec u PC z prvního kabelu, konec u switche z posledního; typ kabelu, poznámka, zpoždění a ztráta z prvního.
Preset zakládá jen pevné konzole switchů na panel (18 linků); ostatní kabeláž dělá hráč.

### CDP / sousedé přes panel

`portPeer` a CDP čtou skutečné linky, takže switch má za sousedy panel a ten se v `ios-show.ts:509`
přeskakuje: **přes panel se CDP nezobrazí vůbec nikdo** (ani PC, ani druhý switch). Tak to zůstává
(panel je pasivní; v reálu CDP proudí skrz, ale PC/server CDP stejně nevysílá). Hlídá test
`test/cli/patch-panels.test.ts`. Stavy portů (up/down) fungují, protože sousedem je panel.

### Rozmístění na 2D plátně

Skříně jsou sloupce po 480 bodech (pořadí 70.1, 70.3, 70.5, 70.2, 70.4, 70.6), zařízení shora dolů po 130;
pod nimi PC-UCITEL a 12 PC studentů ve dvou řadách po 6 (stejně jako řady stolů v učebně).

## Three.js (fáze 1b)

Přepínač „Učebna 3D“ v panelu nástrojů (nebo Cmd/Ctrl+3) nahradí plátno 3D pohledem na rackovou místnost 7.09 a učebnu 7.07.
Stav je `AppModel.room3d` (jen UI, neukládá se, `ViewMode` se nemění). Bez `project.room` ukáže hlášku a
tlačítko „Načíst učebnu 7.07“ (stejná akce jako v menu; hláška je v `App.tsx`, takže se kvůli ní three nenačítá).

### Proč three

WebGL přímo je zbytečně dlouhé (kamera, materiály, raycast, ovladání). `three` je standard, má `OrbitControls`
a `CanvasTexture`, a díky lazy importu neplatí 2D část nic. Používáme: `WebGLRenderer` (ACES tone mapping), `PerspectiveCamera`,
`Scene`, základní geometrie (Box/Plane/Cylinder/Tube), `MeshStandardMaterial`/`MeshBasicMaterial`,
`CanvasTexture`, `Raycaster`, `LineLoop` (obrys), světla (Hemisphere/Directional + `scene.environment`),
`OrbitControls` a `RoundedBoxGeometry` z `three/examples/jsm`.

### Struktura `web/src/room3d/`

| Soubor | Role | Test |
|---|---|---|
| `layout.ts` | Rozměry obou místností, dveře, okna, skříně, nábytek, kolize (`walkObstacles`), start, meze rozhledu (`clampOrbit`), U → výška `y` (`slotExtent`) | ano |
| `walk.ts` | Chůze jako čisté funkce: klávesy + úhel + dt → nová poloha, klouzání podél překážek | ano |
| `device-face.ts` | Čelo zařízení: `layoutFace(device)` spočítá obdélníky portů z `devicePanelGrid`, `faceStyle` barvy, `drawFace(ctx, layout)` jen maluje | výpočet ano, malování ne |
| `bag.ts` | `Bag`: sbírá vše, co drží paměť GPU, a jedním voláním to uvolní | – |
| `kit.ts` | `Kit`: skládá drobné tvary a sloučí je do JEDNOHO meshe na materiál (barvy ve vrcholech) | ne (WebGL) |
| `materials.ts` | Materiály a všechny procedurální textury (beton, dlažba, dřevo, výhled, odlesky, stíny) | ne |
| `shell.ts` | Stěny s otvory, sokl, stíny v rozích, okna, zárubně, kliky | ne |
| `props.ts` | Nábytek a vybavení: monitor, židle, světla, chladicí panel, potrubí, svazky kabelů | ne |
| `rack-mesh.ts` | Skříně, štítky, list „port – zásuvka“ na boku (z `outletMap`), box zařízení s texturou čela | ne |
| `rack-room-mesh.ts` | Místnost 7.09 | ne |
| `fixtures.ts` | Stav světel, dveří, oken, televize a kamery, odmítnutí, texty, `onFixture` (viz Světla, dveře, okna, televize a kamera) | ano |
| `fixtures-mesh.ts` | Pohyblivé díly místnosti a jejich animace | zaměření a pohyb ano, vzhled ne |
| `room-light.ts` | Ztlumení místnosti se zhasnutými světly (doplněk shaderů) | ne (WebGL) |
| `classroom-mesh.ts` | Učebna 7.07: místnost (`buildClassroom`) a nábytek s PC a panelem na stole (`buildFurniture`) | ne |
| `monitors.ts` | `MonitorLayer`: obraz na monitorech použitých počítačů (viz `3d-obrazovka-pc.md`) | ano |
| `sound.ts` | `RoomSound`: zvuky místnosti (viz Zvuky) | ano |
| `scene.ts` | `RoomScene`: složí místnosti, zařízení, světla, obrysy hover/výběr, `pick` | ne |
| `Room3DHost.tsx` | React obal: renderer, kamera, chůze (pointer lock), `OrbitControls`, tooltip, úklid. `default export` pro `React.lazy` | ne |

Testy (`test/room3d/`) jsou čisté a WebGL nepotřebují.

### Jak vzniká čelo zařízení

`layoutFace`: zóna vlevo (16 %) je pro hostname, zbytek pro porty. Buňka gridu (`PanelGrid`) se přepočte
na pixely tak, aby se vešel celý grid na šířku i výšku, porty jsou obdélníky (RJ45 tmavé s kontakty,
SFP/SFP+ žluté, console/mgmt modré), prázdné moduly (HWIC/NME) jsou tmavé desky. Patch panel `-2s` ukazuje jen
přední řadu F1–F24 (zadní B vedou do zásuvek a kreslí se na panelu stolu) jako skutečný panel (`panelFace`): bílý pruh
s popisky nad porty, čísla pod nimi, po šesti, odznak „6A“. Popisky počítá `panelLabels` (`core/desk-panel.ts`) ze zapojení:
nad 1–4 „IDF7.1“–„IDF7.4“ (páteř, **odhad**, štítky nebyly čitelné), nad zásuvkami „70.101“, nad portem s pevným kabelem
konzole „SW1“ až „SW3“. Druhý panel `PP1` v 70.6 má 8 zásuvek a zbytek slepé kryty (ty nejdou zaměřit).
Patch panely mají dvojnásobnou texturu (2048 px), aby šly popisky přečíst zblízka. Textura má 1024 px na šířku a 94 px na 1 U
(poměr skutečného 19" × 1 U, aby porty nebyly zkreslené; 1U = 1024 × 94 px, tj. cca 380 kB v GPU s mipmapami).
Každé zařízení má vlastní texturu (hostname je v ní); 48 zařízení se rebuilduje jen při změně slotů,
hostname, šablony nebo počtu portů (`RoomScene.sync` porovnává podpis).

### Jak přidat

- **Barvy / vzhled modelu:** řádek v `faceStyle` (`device-face.ts`), první shoda vyhrává.
- **Výška zařízení v U:** `unitHeightByTemplate` v `core/rack.ts` (3D ji jen čte).
- **Posun skříní, dveří, oken:** konstanty v `layout.ts` (viz kapitola Místnosti a chůze).
- **Posun stolů:** `lab707DeskSpots` v `core/lab-707.ts`.
- **Nový typ objektu ve scéně:** funkce v `props.ts` nad `Kit` (materiál z `materials.ts`), volání v souboru
  místnosti, a má-li překážet, obdélník do `rackRoomBoxes` / `walkObstacles` v `layout.ts`.

### Úklid (dispose)

Všechno, co drží GPU paměť, se registruje do `Bag`: `RoomScene` má `shell` (místnosti, materiály, sdílené geometrie)
a `dynamic` (skříně, nábytek, štítky, textury a materiály zařízení; vyprázdní se při každém přestavění).
Při unmountu `Room3DHost` zruší rAF, odhlásí store, `ResizeObserver` a pointer události, zavolá
`controls.dispose()`, `room.dispose()`, `renderer.dispose()` a `forceContextLoss()` a odstraní canvas.

### Velikost bundlu

| Chunk | Před (po fázi 1a) | Po fázi 1b | Po fázi 2 |
|---|---|---|---|
| hlavní `index-*.js` | 823,31 kB / 241,09 kB gzip | 824,19 kB / 241,39 kB gzip (+0,9 kB) | 824,43 kB / 241,49 kB gzip |
| nový `Room3DHost-*.js` (three + 3D kód, líně) | – | 562,62 kB / 140,83 kB gzip | 623,01 kB / 162,62 kB gzip |

(Před fází 1a: 817,6 kB / 238,7 kB gzip.) three se stahuje až po prvním zapnutí 3D pohledu.

## Místnosti a chůze (fáze 2)

Dvě místnosti: racková 7.09 a učebna 7.07, spojené dveřmi, které jdou zavřít. Ostatní dveře (chodba, elektrolab) jsou
zamčené, nic za nimi není. Osy: x = 0 okna, x = 7,8 chodba, z roste na jih (7.09 je z 0–2,6, učebna 2,8–8,2), y nahoru.

### Odkud jsou rozměry a kde se mění

Z průchodu Matterportem (měřítko z jeho měřicího nástroje) a SLP výkresu: místnosti ±0,2 m, nábytek a skříně
odečtené okem ±0,3 m. TV, tabule, katedra a řady stolů jsou v této toleranci dorovnané podle perspektivy snímků.

| Co | Kde |
|---|---|
| Místnosti, dveře, okna, skříně (každá stěna má vlastní x), skříňky, TV, tabule, umyvadlo | `room3d/layout.ts` |
| Stoly (pozice v metrech, počet míst) a které krabici patří | `lab707DeskSpots` v `core/lab-707.ts`; ukládá se do `room.desks` |
| Barvy, textury, světla | `materials.ts`, `light()` v `scene.ts`, expozice v `Room3DHost.tsx` |

Stoly: katedra K1 (1 PC `PC-UCITEL`, krabice PK1) a S1–S6 po dvou místech (PK2–PK7, od oken k chodbě, přední řada
první). Každé místo má vlastní PC (`PC01`–`PC12`) a vlastní zásuvku ze skupiny stolu. Celkem 13 PC, 62 zařízení.
Projekt si veze vlastní místnost, takže starší uložený soubor dál funguje se starou mapou zásuvek, starými názvy
a PC bez sériových portů. Nové zapojení dostane až po „Načíst učebnu 7.07“. Podlahové krabice ve skutečnosti zásuvky
nemají (jsou na panelu na stole); `floorBoxes` v datech je teď prostě „skupina zásuvek stolu“.

### Co je odhad nebo chybí

- Výška skříní 22 U, hloubka zařízení (0,4 m), co přesně visí na tyčích a leží na skříních.
- Dolní polovina skříní je prázdná, protože v projektu tam nic není (ve skutečnosti je plná).
- Kabely na tyčích, na stolech a u PC, věci na skříních, PC periferie a televize jsou dekorace, ne data projektu.
- Dveře z 7.07 do chodby jsou na snímcích otevřené, tady zamčené (za nimi není kam jít).

### Chůze a rozhled

Start v 7.07 u dveří do chodby, pohled k oknům. Klik zamkne myš (pointer lock), WASD/šipky chodí, Shift zrychlí,
Esc pustí myš, E nebo klik vybere zařízení v zaměřovači nebo obslouží vypínač, dveře a okno (dosah 4 m), O přepíná rozhled (`OrbitControls`). Hráč je čtverec
se stranou 0,5 m, kolize jsou obdélníky (`walkObstacles`): zdi, skříňky, šachta, křídlo dveří, stoly, katedra, umyvadlo.
Židle nepřekáží. Rozhled drží kameru v jedné ze dvou místností (`clampOrbit`). Hover: tenký rámeček kolem čela a tooltip.

Testy (`test/room3d/walk.test.ts`) hlídají, že nic nepřečnívá ani se nepřekrývá, že se dá projít dveřmi a že
se od startu dojde ke každé skříni a každému místu (flood fill po 10 cm).

### Vzhled a výkon

Žádné stažené textury ani snímky z Matterportu, vše se maluje do canvasů při otevření. Kontaktní stíny jsou průhledné
plochy (žádná shadow mapa), plošné světlo a odlesky dává malý malovaný panorama obrázek v `scene.environment`.
Drobné tvary slučuje `Kit`, box zařízení má 2 skupiny místo 6. Čela panelů všech stolů jsou pod sebou v jednom obrázku
(jedno volání kreslení). Naměřeno `renderer.info.render.calls` z pohledů referenčních fotek: 36–126 podle pohledu
(před přestavbou stolů 36–128; pohyblivé díly místnosti přidávají 7–15, ve tmě svit LED jedno), do 290 tisíc trojúhelníků (dřív 220 tisíc; přibyly zásuvkové lišty, husí krky, kabely u PC). Kreslí se jen při změně nebo chůzi.

## Interakce (fáze 3 a 4)

Vše, co hráč ve 3D udělá, je obyčejná úprava projektu přes store (`setRoom`, `connect`, `removeLink`,
`addDeviceFromTemplate`), takže 2D schéma, simulace, uložení i undo fungují beze změny.

### Klávesy

| Klávesa | Co dělá |
|---|---|
| klik | podle toho, na co hráč míří: port = začít / dokončit kabel, počítač nebo panel stolu mimo port = seznam portů (zvětšený), vypínač, dveře nebo okno = obsloužit, skříň se zařízením v ruce = vložit, jinak vybrat |
| F | vzít zařízení / vložit ho do skříně nebo odložit na ni |
| X | odpojit kabel z portu nebo zásuvky; se zařízením v ruce ho odloží do skladu |
| C | konzole zaměřeného zařízení; u počítače jeho obrazovka (viz `3d-obrazovka-pc.md`) |
| Tab nebo I | sklad (Tab jen když je hráč ve scéně, jinak patří stránce) |
| Z (nebo Esc) | o krok zpět, jeden stisk = jeden krok: zavřít sklad nebo seznam portů, jinak zrušit rozdělaný kabel, jinak pustit myš; zařízení v ruce zůstane |
| pravé tlačítko | zrušit rozdělaný kabel, nebo odložit zařízení z ruky do skladu |
| E | vybrat zařízení (inspektor); u vypínače, dveří a okna totéž co klik |
| kolečko, štípnutí na touchpadu | přiblížení při chůzi (až asi 6×) k zaměřovači, s volnou myší ke kurzoru; zpět kolečkem dolů |
| M | zapnout / vypnout zvuky |
| O | chůze / rozhled, interakce funguje v obou (v rozhledu míří kurzor) |
| Cmd/Ctrl+Z, Shift+Cmd/Ctrl+Z | zpět / znovu |

**Z místo Esc:** Safari na Esc ukazuje banner a ukončuje celou obrazovku, proto texty uvádějí Z. Porovnává se
napsané písmeno (`event.key`), protože na české QWERTZ je Z na fyzické klávese `KeyY`; ostatní písmena jsou tam na
stejných místech. Při psaní (konzole, hledání, inspektor) Z jen píše. Sklad se proto otevírá s výběrem v seznamu
a do hledání vede H nebo klik. Esc za zamčené myši si bere prohlížeč: pustí ji hned a kabel se zruší zároveň.
Odmítne-li prohlížeč myš krátce po uvolnění, zkusí se zamknout ještě jednou po 1,3 s.

Řádek dole ukazuje jen to, co jde právě teď, a jeho položky jsou i tlačítka (v rozhledu pak platí pro vybrané
zařízení). Delete a Backspace ve 3D nic nemažou. Dialog i konzole myš pustí; po zavření dialogu se chůze obnoví
sama (nedovolí-li to prohlížeč, stačí kliknout), po konzoli klikem do učebny.

### Pravidla

- V ruce je nejvýš jedno zařízení, nebo jeden rozdělaný kabel. Zařízení v ruce je v projektu bez místa
  (`room.spares`); „v ruce“ je jen stav obrazovky (`Interaction.held`).
- **Zapojené zařízení** se vyndá až druhým stiskem F, protože kabel bez zařízení nemá kam vést. Odpojení kabelů
  a vyndání je jeden krok undo. Pohled jinam otázku zruší. Vložení je samostatný krok.
- Cílová pozice se přichytí na volné místo nejvýš o 1 U vedle, jinak je obrys červený a vložení se odmítne.
- Na vrch skříně se míří těsně nad ni; zařízení tam leží na sobě (`Rack.top`) a štítek skříně stojí na nich.
- Na počítač se míří i přes jeho monitor; samotné PC visí pod deskou a od židle není vidět.
- Konzole switchů na panel vede za skříní: ve 3D se nekreslí, říká ji popisek F22–F24 a pruh „SW1“–„SW3“. Mezi kabely
  zařízení se nepočítá (switch jen s ní se vyndá prvním F) a odejde se switchem ve stejném kroku undo (`isFixedConsoleLink`).
  Vložení Cisco switche do skříně ji zapojí zpátky ve stejném kroku jako vložení (`consoleWiring`): na vlastní port „SWn“
  podle hostname, je-li volný, jinak na první volný z B24, B23, B22, který nevede do zásuvky; jsou-li všechny obsazené,
  nezapojí nic. Totéž po vložení panelu pro všechny switche té skříně. Na vrch skříně se nezapojuje.
- Počítače na stolech se nepřenášejí. Sklad nabízí jen to, co patří do skříně (`isRackMountable`), a místo
  jednostranného patch panelu ten dvoustranný, kterým kabely procházejí.

### Kabel do zásuvky v datech

Zásuvka není zařízení. Zapojit PC do zásuvky 70.101 znamená `Link` z portu PC do ZADNÍHO portu `B_N` patch panelu
ve skříni, kam zásuvka podle `outletMap` vede (70.101 → IDF70.1, port 17 → `IDF70.1-PP B17`). Převod dělá
`outletTarget` v `core/desk-panel.ts`, zpátky `outletBehind` v `port-info.ts`. Panel skříně = nejvyšší dvoustranný,
který není druhým panelem (`panelDeviceID`); panel, který už vzadu
kabely má, si roli nechá, i když se nad něj vloží další. Bez panelu zásuvka nikam nevede. Cesta PC → zásuvka →
`F_N` → switch je v simulaci jeden link (`collapsePatchPanels`).

Ve 3D se zadní port za zásuvkou i port PC (COM1–COM3, LAN2) kreslí na portu panelu svého stolu (`deskPortOf`), ne u PC
ani na podlaze. Kabel mezi dvěma porty jednoho panelu je krátká smyčka před ním (foto 92), jinak vede po desce mezi monitory
a klávesnicemi k boční hraně a dolů. S kabelem v ruce z portu zásuvky řádek dole ukáže druhý konec pevného vedení
(„V racku: IDF70.1, port 17“), z předního portu panelu ve skříni naopak „Na stole: 70.101, stůl S6 (PK7)“ (`otherSide`).

### Moduly

| Soubor | Role |
|---|---|
| `interaction.ts` | ruce: vzít, vložit, kabel, sklad, nápověda; bez three a Reactu |
| `port-pick.ts` | bod na čele ↔ port (i na panelu stolu, `deskPanelFace`); počítá z `layoutFace` / `panelFace` a ze stejných obdélníků, jaké se malují |
| `port-info.ts` | české popisky portů a zásuvek |
| `cable-path.ts` | trasa kabelu (bok skříně, přes tyč, ze stolu přes boční hranu na podlahu a dveřmi, smyčka na stole mezi dvěma porty jednoho panelu), zásah skříně paprskem |
| `cables-mesh.ts` | kabely, konektory, LED, značka portu; mění se jen kabel, kterému se změnil konec nebo typ |
| `held-mesh.ts` | zařízení v ruce a obrys cíle |
| `RoomHud.tsx`, `Storage.tsx` | texty přes obraz, dialogy Sklad a výběr portu |

Rozdělaný kabel je `store.pendingPort`, tedy stejný jako ve 2D. LED svítí zeleně podle
`NetworkSimulator.isLinkUp` (`cli/sim/live-ports.ts`) a nepravidelně bliká jako při provozu (`led.ts`; jen do 6 m od
hráče a ne při omezeném pohybu nastaveném v systému). Je to vzhled, ne skutečné rámce. Nefunkční spojení LED nemá, port
blokovaný STP svítí oranžově bez blikání; patch panel LED nemá.
Barva kabelu: řada podle typu, odstín podle id linku.

## Světla, dveře, okna, televize a kamera

Míří se na ně stejně jako na zařízení (dosah 4 m, v rozhledu kurzorem), nejbližší věc vyhrává, takže portům nic nezakrývají.
Je to jen stav obrazovky: neukládá se, nedělá krok zpět, přežije přepnutí do 2D a zpět, obnovení stránky ho vynuluje.
S rozdělaným kabelem i se zařízením v ruce fungují taky a kabel ani zařízení se tím neztratí.

| Co | Jak |
|---|---|
| Světla 7.07 | vypínač vedle dveří do 7.09 a druhý vedle proskleného dílu dveří na chodbu (fotky 84, 86) |
| Světla 7.09 | vypínač vedle dveří na chodbu a druhý mezi skříňkami a dveřmi do 7.07 (fotky 06, 81) |
| Dveře 7.07–7.09 | klik na křídlo, 0,6 s. Zavřené jsou zeď pro chůzi i míření. Neprojdou hráčem: „Stojíte ve dveřích.“, při otevírání „Dveře se otevírají k vám, ustupte.“ |
| Okna | v každém ze tří se vyklápí úzké křídlo (8°, dole na pantech, klička nahoru); široká část je na fotkách pevná |
| Televize | zapne a vypne se klikem na ni. Ukazuje stejný obraz jako monitor PC učitele (stejná textura, 1:1); nesedí-li u něj ještě nikdo, zapne ho. Bez PC učitele v projektu svítí modře |
| Kamera v rohu u okna | otočí se ke zdi a zpět (0,9 s) |
| Dveře na chodbu a do elektrolabu | klička cukne, „Zamčeno.“ |

- **Kabel ve dveřích** nevadí: leží na podlaze a projde mezerou 14 mm pod křídlem (`doorLeaf.gap`, hlídá test). Tou mezerou je
  vidět i proužek světla z druhé místnosti.
- **Kolize:** `doorBoxes` v `layout.ts`. Během pohybu blokuje celý prostor, kterým křídlo projde. Protože se pohyb bez volného
  prostoru nespustí, hráč v něm nikdy neuvázne.
- **Zhasnutí** (`room-light.ts`): scéna má jedna společná světla, jejich výsledek se v shaderu násobí podle toho, do které místnosti
  plocha patří (souřadnice z a normála) a co na ni dopadá z oken, z chodby a otevřenými dveřmi. Mění se jen jedna uniforma,
  takže přepnutí nic nekompiluje a nepřibývá žádné světlo; s rozsvícenými světly se násobí jedničkou, obraz je stejný jako dřív.
  Skutečné světlo (PointLight, SpotLight) na každou lampu by stálo výkon v každém pixelu a zeď by ho nezastavila.
- **Co svítí dál:** `emissive` (monitory), `MeshBasicMaterial` (LED portů, výhled) a díly Kitu s `selfLit` (červené vypínače lišt).
  Kolem LED je ve tmě slabý svit. Nový `MeshStandardMaterial` ve scéně se ztlumí sám (`RoomLight.addAll` po každém přestavění),
  materiál přidaný později je třeba předat `room.lamps.add`.
- **Nový pohyblivý díl:** metoda ve `FixturesLayer` (tvar, neviditelný kvádr pro míření, `apply(0…1)`), texty ve `fixtureText`.

Události pro další moduly (zvuky), posílají se na začátku pohybu:

```ts
import { onFixture } from "./fixtures";
const stop = onFixture((kind, id, on) => {});   // vrací odhlášení
// "light"  "7.07" | "7.09"                                     on = svítí
// "door"   "7.07-7.09"                                         on = otevřené
// "window" "7.09" | "7.07-1" (severní) | "7.07-2"              on = vyklopené
// "locked" "7.07-corridor" | "7.09-corridor" | "7.09-electro"  on = vždy false
// délky pohybů v sekundách: fixtureSeconds ve fixtures-mesh.ts
```

Odmítnuté zavření dveří událost neposílá.

## Zvuky

Vše vyrábí `sound.ts` přes Web Audio za běhu, žádné soubory ani knihovny. `AudioContext` vznikne až při první klávese nebo
kliknutí (dřív to prohlížeč nedovolí), na skryté kartě a po vypnutí se uspí, se zavřením 3D pohledu se zruší.
Výchozí stav je zapnuto, potichu; vypíná se tlačítkem „Zvuky“ vpravo nahoře nebo M a pamatuje se v `localStorage`
(`netsketch.room3d.sound`).

- **Hučení skříní:** šum a pět tónů, hlasitost podle vzdálenosti ke skříním, ve kterých něco je (`humAt`). Do učebny jde jen
  dveřmi, proto je tam tišší a dutější.
- **Efekty:** `soundOfChange` porovná projekt před úpravou a po ní: jeden kabel navíc = cvaknutí, jeden pryč = tišší
  cvaknutí, jedno zařízení do skříně nebo ven = kov po kovu. Platí i pro zpět a znovu; větší změny (otevření souboru) mlčí.
  Kroky se počítají z ušlých metrů. U obrazovky PC zůstane jen ztlumené hučení.
- **Nový efekt:** řádek v tabulce `effects` (kousky šumu a tónů) a jeho jméno v `SoundName`.

```ts
const sound = new RoomSound({ on });      // wake() v obsluze klávesy nebo kliknutí, dispose() na konci
sound.play(name);                         // plug, unplug, slide-in, slide-out, step, switch, door-open, door-close, locked, window
sound.setMuffled(closed);                 // dveře mezi místnostmi jsou zavřené: v učebně hučí jen dutě
```

`switch`, `door-*`, `locked` a `window` spouští `onFixture` (`soundOfFixture`), zavřené dveře mezi místnostmi ztlumí i hučení.

Naměřeno v `OfflineAudioContext` (dBFS): hučení u skříně −41 RMS, v učebně −53 až −62, špičky efektů −19 až −40, nejhorší
souběh −20. Nic se neořezává a smyčka šumu nemá slyšitelný šev.

## Zapojení učebny

Zdroj: štítky ve skutečné učebně (`netsketch-3d-plan/MISTNOSTI.md`, oddíl ZAPOJENÍ). Data jsou v `core/lab-707.ts`.

| Skříň | Stěna, od oken | Zásuvky na portech 5–20 | Switch pro VM | Routery R1–R3 |
|---|---|---|---|---|
| 70.1 | sever, 1. | PK7 = stůl S6, 70.089–104 | HP ProCurve 2524 | 2811 |
| 70.3 | sever, 2. | PK6 = S5, 70.073–088 | Netgear FS726T | 2811 |
| 70.5 | sever, 3. | PK5 = S4, 70.057–072 | Netgear FS726T | ISR 4321 |
| 70.2 | jih, 1. | PK4 = S3, 70.041–056 | HP ProCurve 2524 | 2811 |
| 70.4 | jih, 2. | PK3 = S2, 70.025–040 (**odhad**) | Netgear FS726T | 2811 |
| 70.6 | jih, 3. | PK2 = S1, 70.009–024 (**odhad**) | Netgear FS726T | ISR 4321 |

- **Panel `PP`:** 1–4 páteř školy (nezapojené), 5–20 zásuvky, 21 prázdný, 22 = konzole SW3, 23 = SW2, 24 = SW1 (pevné
  linky `B24` ↔ `SW1 Console` atd.). V 70.6 je nahoře druhý panel `PP1`, porty 1–8 = 70.001–008 katedry (**odhad**).
- **Switch pro VM:** porty 1–20 access, 21–26 trunk se všemi VLAN („All“). Základ = 2010 + 20 × (číslo skříně − 1); port 1–9
  a 11–19 = základ + port, port 10 = základ, port 20 = základ + 10. Tedy v 70.1 je port 1 = VLAN 2011. Papíry visí na 70.1,
  70.5 a 70.6, u ostatních je vzorec **odhad**. Uloženo běžně v `Port.vlan` (`access 2011`, `trunk`) a `Device.vlans`, takže to
  simulace dodržuje a konzole switche ukáže i změní. Syntaxe té konzole je obecná (jako IOS), ne skutečné HP nebo Netgear.
- **Panel na stole** není zařízení. Rozdělení 24 portů podle fotek panelu PK4: 1–16 zásuvky, 17–20 Rack (LAN2), COM1, COM2,
  COM3 jednoho PC, 21–24 totéž druhého (**odhad**: 17–20 je levé). LAN1 (Internet) na panelu není, vede do školní sítě
  zvlášť. Popisek PC je páska nalepená na víku. Katedra (**odhad**): 1–8 zásuvky, 17–20 PC. Ve 3D je to černá plechová
  krabice uprostřed severní hrany stolu mezi monitory, porty ke studentům. Najetí na port ukáže popisek a co v něm je
  („70.101 → IDF70.1 port 17“, „COM1 – PC11“), klik bere konec kabelu jako port ve skříni; cílem je `target` z
  `deskPanelPorts`. Port bez cíle řekne proč (počítač z místa v projektu není, ve skříni není patch panel, nic tam
  vyvedené není). Klik na krabici mimo porty otevře zvětšený seznam portů. Kolem: zásuvkové lišty (9 zásuvek typu E,
  červený vypínač na vnějším konci), bílý husí krk se žlutými kabely do dvou průchodek v podlaze a vedle zavřený
  rámeček podlahové krabice (jen kulisa).
- **Kabel oběma konci v jednom panelu** (101 → 24) store povoluje jen u průchozího panelu. Swift tento stav nezná a při
  otevření souboru takový kabel zahodí.

### Konzole přes COM port

COM1 na panelu stolu → 101, ve skříni 101 → 24 a PC má konzoli SW1. V datech jsou to linky `PC11 COM1` ↔ `IDF70.1-PP B17`,
`F17` ↔ `F24` a pevný `B24` ↔ `SW1 Console`. Typ kabelu nerozhoduje. Sériová linka nepřenáší rámce a síťovému portu na druhém
konci nerozsvítí LED. Výpisy stavu portů v konzoli (`show interfaces status`) dál vidí jen první kabel, tedy panel.

### Virtuální počítače

`lab-pc` má pro každou kartu vlastní virtuální přepínač (LAN1 = Internet, LAN2 = Rack) s 8 porty. VM je obyčejné zařízení
zapojené do portu přepínače, tag je VLAN toho portu (`access 2011`). Bez tagu je VM ve stejné síti jako karta PC, s tagem
odejdou rámce z karty tagované. Cesta VM s tagem 2011: LAN2 → zásuvka → panel → port 21–26 switche → port 1 bez tagu.
Komu VM patří, drží `Seat.vms`; ve 2D stojí na kartě stolu. Starý `hyperv-host` zůstal bez simulace přepínačů.
Privátní přepínač (jen mezi VM) není: VM na něj jde ve 2D zapojit přes `hyperv-vswitch`.

### API pro 3D stoly a obrazovku PC

Vše jsou funkce nad `Project` nebo store, bez three.js a Reactu. Chyby jsou `Error` s českou větou pro uživatele.

```ts
// core/desk-panel.ts
deskPanelPorts(project, deskID): DeskPanelPort[]   // vždy 24 (neznámý stůl = [])
// { port: 1..24, label: "70.101" | "COM1" | "", kind: "outlet" | "pc" | "empty", target?: PortRef }
outletTarget(project, outlet): { mapping, ref: PortRef | null } | null

// cli/sim/serial.ts
serialPeer(project, comPort: PortRef): SerialPeer
// { kind: "console" | "none" | "open" | "notConsole" | "com", at?: PortRef, message: string }   at chybí jen u "none"

// core/lab-pc.ts
vmTemplateIDs                                      // "generic-pc", "generic-server", "opnsense-vm"
virtualMachines(project, hostID): { device, nics: { port, network: "internet" | "rack" | null, vlan: number | null }[] }[]
addVirtualMachine(store, hostID, templateID, { network, vlan? }): Device    // zapojí první kartu
connectVirtualNIC(store, { deviceID, portID }, { network, vlan? }): void    // další karty, změna sítě nebo tagu
removeVirtualMachine(store, vmID): void
```

- Propoj na panelu stolu = `store.connect(a.target, b.target)`, ve 3D `hands.clickPort(target)`. Port se zásuvkou bez `target` nemá
  ve skříni panel. Obsazenost portu: `linkAt(project, target)`.
- Je-li `serialPeer(...).kind === "console"`, otevřete konzoli zařízení `at.deviceID` (`app.openConsole` nebo `CLISession`),
  jinak ukažte `message`. Výsledek se mění s kabeláží, počítejte ho při každé změně projektu.
- VM je pro konzoli běžné zařízení: `new CLISession(store, vm.id)`. `generic-pc` a `generic-server` mají příkazový řádek
  Windows, `opnsense-vm` směruje a má obecnou konzoli. Samotné PC také (`ipconfig` ukáže jen LAN1 a LAN2).
- Vytvoření, přepojení i smazání VM je po jednom kroku zpět.

## Skříně ve 2D

Má-li projekt `room`, kreslí fyzický pohled místo volně ležících zařízení karty: 6 skříní ve dvou řadách podle
stěn (70.1, 70.3, 70.5 a 70.2, 70.4, 70.6), pod nimi karta za každý stůl (PC a jeho virtuální počítače) a případně karta „Inventář“ (`spares`).
Projekt bez `room` se kreslí beze změny (hlídá test).

- **Rozbalení a zabalení:** dvojklik na kartu, tlačítko se šipkou, Enter nebo mezerník na vybrané kartě (klik ji
  vybere, Tab přechází mezi kartami), kontextové menu, vlevo dole „Rozbalit vše“ a „Zabalit vše“. Rozbalená skříň
  ukazuje zařízení podle U na stejně širokých panelech, volná U jako úzké řádky. S porty se pracuje jako dřív.
- **Přidání a přesun:** zařízení z palety, volné zařízení i zařízení z jiného slotu, skříně nebo inventáře se přetáhne
  na skříň (i zabalenou). Zvýrazní se nejbližší volná U pod kurzorem, plná skříň odmítne. Zařízení ze skříně jde
  vytáhnout i ven na plátno, uhne vedle karty. Kabely zůstávají zapojené (na rozdíl od 3D, kde se při vyndání odpojí),
  pevný konzolový kabel vzadu se řídí skříní. Dvojklik v paletě při vybraném zařízení ve skříni přidá nové pod něj.
  PC, AP a virtuální počítače do skříně nejdou. Společná pravidla s 3D jsou v `core/rack-moves.ts`. Pozice v logickém
  pohledu se vložením do skříně nemění.
- **Uspořádání:** karty tečou v řádcích. Rozbalená karta odsune zbytek řady doprava a další řady dolů, takže se
  karty z principu nepřekryjí. Vyhrazené místo by bylo skoro pořád prázdné a po načtení by se nic nedalo přečíst.
  Zařízením mimo místnost (z palety) se karty vyhnou doprava; během tažení zařízení stojí. Poznámky leží nad kartami.
- **Kabely:** konec v zabalené kartě je na jejím okraji. Kabely mezi dvěma zabalenými kartami jsou jedna čára
  s počtem (najetí je vypíše, kliknutí vybere všechny), kabel uvnitř zabalené karty se nekreslí.
- **Výběr odjinud** (3D, inspektor): jedno vybrané zařízení svou skříň rozbalí a plátno na něj najede. Při větším
  výběru se karty se skrytým výběrem zvýrazní. Zabalením se skrytá zařízení z výběru odeberou, aby je Delete nesmazal
  bez vědomí uživatele.
- **Stav** je v `AppModel.folding` (`RackFolding`): neukládá se, nedělá krok zpět, přežije přepnutí do 3D a nový nebo
  otevřený soubor ho vynuluje.
- **Logický pohled** karty nemá: kreslí topologii a všechna zařízení na uložených pozicích jako dřív. Zařízení
  přidané ve fyzickém pohledu tam proto může ležet přes jiné. Po přepnutí pohledu se obsah přizpůsobí oknu.
- **Export** PNG, PDF a SVG odpovídá plátnu včetně toho, co je rozbalené (bez tlačítek).

Kód: `canvas/rack-view.ts` (členství, rozměry, rozmístění, čisté funkce), `canvas/rack-folding.ts` (stav),
`canvas/scene.ts` (`cardStrands` = sloučené kabely, zásahy myší), `canvas/render/racks.tsx` (kreslení),
`canvas/rack-controls.tsx` (neviditelná tlačítka pro klávesnici a čtečky), test `test/canvas/rack-view.test.ts`.

Panel `-2s` má jednu sekci s rozložením `topRowThenBottomRow`: F1–F24 nahoře, B1–B24 pod nimi. Sekce s různým
`row` by stály vedle sebe, `panelGrid` je skládá vždy zleva doprava. 3D čelo bere dál jen horní řadu. Projekty uložené
se starou šablonou si nesou původní široké rozložení.

## Převzetí změn z NetLabu

Učebna a obrazovka PC se vyvíjejí v NetLabu (`netlab-web`, `verze4/web`). Složky `room3d/` a `pc/` a soubory
`core/{desk-panel,lab-707,lab-pc,rack,rack-moves}.ts` a `cli/sim/{live-ports,patch-panels,serial}.ts` jsou v obou projektech
stejné (tady navíc `pc/demo.tsx` a `pc/mock-backend.ts`). Nová verze se převezme skriptem:

```sh
web/scripts/from-netlab.sh <cesta k netlab-web>   # zkopíruje, spustí typecheck a testy
git diff                                          # toto repo je veřejné, projít, co přibylo
```

Úpravy těchto souborů proto dělat v NetLabu, jinak je další převzetí přepíše. Štítek „Navíc“ z NetLabu je tady prázdná
komponenta `ui/Extra.tsx`. Co společné soubory potřebují odjinud (`core/store-api.ts`, `ui/components.tsx`, `ui/app-model.ts` …),
má každý projekt svoje; když tam něco chybí, ohlásí to typecheck.
