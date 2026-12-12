/** Reine Hilfen für das Namensfeld der Vorstandssitzung (NamenFeld.tsx, Issue 667) – ohne Oberfläche, damit testbar */
/** „Nachname, Vorname“ aus der Teilnehmerliste → „Vorname Nachname“ (wie die Verantwortlichen im Protokoll) */
export const vorNach = (n: string) => (n.includes(',') ? n.split(',').map((x) => x.trim()).reverse().join(' ') : n);

/** Teil des Felds, nach dem gesucht wird: bei mehreren Namen („Anna Alt, Bernd B“) der Name nach dem letzten Komma */
export function suchbegriff(wert: string): { vorne: string; begriff: string } {
  const i = wert.lastIndexOf(',');
  return i < 0 ? { vorne: '', begriff: wert.trim() } : { vorne: `${wert.slice(0, i + 1).trimEnd()} `, begriff: wert.slice(i + 1).trim() };
}
