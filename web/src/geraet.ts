import { useEffect, useState } from 'react';
import { addCustomCSS } from '@ui5/webcomponents-base/dist/Theming.js';

/**
 * Bildschirmbreiten des Portals (Geräte-Prüfung 08.12.2026) – an einer Stelle statt achtmal kopiert. Dieselben Werte stehen
 * im CSS (web/src/styles.css, Abschnitt „Geräte“); dort bitte nur diese Stufen verwenden:
 *
 *   480 px  sehr kleines Handy
 *   600 px  Handy hochkant       – Dialoge im Vollbild, Menü schließt nach dem Antippen, Titel kleiner
 *   700 px  Handy, auch quer     – Tabellen als Karten (ResponsiveTable), Dialoge mit `stretch`
 *   900 px  Tablet hochkant      – Navigation startet eingeklappt, Raster einspaltig
 *  1024 px  Tablet quer          – Liste/Objekt (MasterDetail) untereinander
 *
 * Ausnahmen nur, wo ein Raster eine feste Mindestbreite braucht (z. B. Baukasten 1100 px, Eigene Werte 1400 px).
 */
export const BREITE = { sehrKlein: 480, handy: 600, klein: 700, tablet: 900, tabletQuer: 1024 } as const;

const bis = (px: number) => `(max-width: ${px}px)`;

/** gerade höchstens `px` breit (Standard: Handy, auch quer) – für einmalige Entscheidungen, z. B. `stretch` eines Dialogs */
export function istKlein(px: number = BREITE.klein): boolean {
  return typeof window !== 'undefined' && (window.matchMedia?.(bis(px)).matches ?? false);
}

/** wie istKlein, reagiert aber auf Drehen und Größenänderung */
export function useKlein(px: number = BREITE.klein): boolean {
  const q = bis(px);
  const [k, setK] = useState(() => istKlein(px));
  useEffect(() => {
    const m = window.matchMedia?.(q);
    if (!m) return;
    const f = () => setK(m.matches);
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, [q]);
  return k;
}

/**
 * Dialogbreiten am Rechner (Geräte-Prüfung 08.12.2026): fünf feste Größen statt rund 60 verschiedener Werte von Hand.
 * Auf dem Handy (bis 600 px) wird jeder Dialog ohnehin Vollbild (styles.css, Abschnitt „Dialoge auf dem Handy“).
 *
 *   S    34 rem  kurze Eingaben, ein bis drei Felder
 *   M    40 rem  übliches Formular
 *   L    52 rem  Formular mit zwei Spalten oder kleiner Tabelle
 *   XL   64 rem  Tabelle oder Vorschau
 *   XXL  84 rem  breite Tabellen (Bankimport, Belege, PDF)
 *
 * Verwendung: `<Dialog style={{ width: DIALOG_BREITE.M }}>`. Ein Prüftest (server/test/dialog_breiten.test.ts) hält das ein.
 */
export const DIALOG_BREITE = {
  S: 'min(34rem, 96vw)',
  M: 'min(40rem, 96vw)',
  L: 'min(52rem, 96vw)',
  XL: 'min(64rem, 96vw)',
  XXL: 'min(84rem, 96vw)',
} as const;

/**
 * Seitentitel auf dem Handy (12.12.2026): Die Knöpfe rechts im Titel (Importieren, Hauptaktion, Hilfe – sie wandern bewusst nie
 * ins „…“-Menü) beanspruchen ihre volle Breite; die DynamicPage ließ dem Titel daneben nur den Rest – „Vorstandssitzungen“
 * stand mit einem Buchstaben je Zeile. Bis 600 px steht der Titel jetzt über die volle Breite, darunter der Untertitel,
 * darunter die Knöpfe. Die Bereiche liegen im Shadow DOM ohne „part“ – daher über die offizielle UI5-Schnittstelle addCustomCSS.
 */
export function seitentitelAnpassen() {
  reiterInhaltNichtRollen();
  addCustomCSS('ui5-dynamic-page-title', `
@media (max-width: ${BREITE.handy}px) {
  .ui5-dynamic-page-title--wrapper { display: contents; }
  .ui5-dynamic-page-title--heading { order: 1; width: 100%; }
  .ui5-dynamic-page-title--subheading { order: 2; max-width: 100%; }
  .ui5-dynamic-page-title--content { order: 3; padding-left: 0; }
  .ui5-dynamic-page-title--actions { order: 4; min-width: 0 !important; margin-top: 0.25rem; }
  ::slotted([ui5-toolbar][slot="actionsBar"]) { padding-left: 0; }
}`);
  // Knöpfe, die nie ins „…“-Menü wandern (Hauptaktion, Importieren, Hilfe), passten auf dem Handy nicht immer in eine Zeile – die
  // Leiste ragte links aus dem Bild („Neue Checkliste“, „Zählerstand erfassen“ halb abgeschnitten, 22.12.2026). Jetzt umbrechen.
  addCustomCSS('ui5-toolbar', `
@media (max-width: ${BREITE.handy}px) {
  :host([slot="actionsBar"]:not([hidden])) { height: auto; min-height: var(--_ui5-toolbar-height); }
  :host([slot="actionsBar"]) .ui5-tb-items { flex-wrap: wrap; row-gap: 0.25rem; }
}`);
}

/**
 * Reiter (TabContainer) auf Handy und Tablet hochkant (17.12.2026, „Scrollen im Vereinskalender hängt zeitweise“): UI5 gibt dem
 * Inhalt eines Reiters `overflow: auto`. Dort rollt aber die ganze Seite (styles.css, „Nur ein Rollbereich“ greift erst ab 901 px
 * Breite und 34,0625rem Höhe). Ragte der Inhalt nur ein paar Pixel über (Vereinskalender: 12 px durch einen Außenabstand), war der
 * Reiter ein zweiter Rollbereich in der Seite. Auf dem iPhone fängt er dann das Wischen ab: Die Seite bleibt stehen, bis man neu
 * ansetzt. Unterhalb der Grenze rollt der Reiterinhalt deshalb nie selbst, nur die Seite.
 * `min-width: 0` (22.12.2026): Ohne `overflow: auto` wuchs der Reiterinhalt (Flex-Element) auf die Breite seines Inhalts – breite
 * Tabellen (Schadensmeldungen 1.600 px, Kontenstamm, Platzverwaltung, Spielberichte) ragten rechts aus dem Bild und ließen sich
 * nicht mehr seitlich rollen. So bleibt der Reiter bildschirmbreit, die Tabelle rollt in sich.
 */
function reiterInhaltNichtRollen() {
  addCustomCSS('ui5-tabcontainer', `
@media not all and (min-width: ${BREITE.tablet + 1}px) and (min-height: 34.0625rem) {
  .ui5-tc__contentItem { overflow: visible; min-width: 0; }
}`);
}
