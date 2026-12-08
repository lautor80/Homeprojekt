import { useEffect, useState } from 'react';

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
