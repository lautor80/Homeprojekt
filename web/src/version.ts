/**
 * Aktive Version des Portals in der Kopfzeile neben dem Logo: Uhrzeit des Codes (Commit), aus dem das laufende Image
 * gebaut wurde – setzt die CI (Dockerfile: BUILD_ZEIT, BUILD_SHA), geliefert in /api/auth/me.
 */
/** Start des Portals – Version 0.1 ist diese Kalenderwoche, jede weitere Woche zählt eins hoch (wie scripts/versionen.mjs, docs/versionen.md) */
export const VERSION_START = '2026-11-07';

/** Versionsnummer „0.n“ zum Datum JJJJ-MM-TT: n = Kalenderwochen (Mo–So) seit der Startwoche + 1 */
export function versionNummer(datum: string, start = VERSION_START): string {
  const montag = (t: string) => { const d = new Date(`${t}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.getTime(); };
  return `0.${Math.max(1, Math.floor((montag(datum) - montag(start)) / (7 * 86400000)) + 1)}`;
}

/** „v0.2 · Stand 14.11. 20:03“ aus der Uhrzeit des Commits (Ortszeit), Titel mit Datum, Jahr und Kennung; null ohne Angabe */
export function versionText(v?: { zeit: string | null; sha: string | null }, zone = 'Europe/Berlin'): { text: string; titel: string } | null {
  if (!v?.zeit) return null;
  const d = new Date(v.zeit);
  if (Number.isNaN(d.getTime())) return null;
  const tag = d.toLocaleDateString('de-DE', { timeZone: zone, day: '2-digit', month: '2-digit' });
  const uhr = d.toLocaleTimeString('de-DE', { timeZone: zone, hour: '2-digit', minute: '2-digit' });
  const v_ = versionNummer(d.toLocaleDateString('sv-SE', { timeZone: zone }));
  return { text: `v${v_} · Stand ${tag} ${uhr}`, titel: `Aktive Version ${v_}: Code vom ${d.toLocaleString('de-DE', { timeZone: zone })}${v.sha ? ` (${v.sha})` : ''}` };
}

/**
 * Menüeintrag „Version 0.6“ im Benutzermenü – immer sichtbar: Nummer aus der Uhrzeit des Commits (CI-Bau), sonst aus
 * web/src/version-stand.json (beim Bau erzeugt von scripts/versionen.mjs). Zusatz: „Stand 07.12. 12:51“ bzw. „Stand 07.12.2026“.
 */
export function versionMenue(v: { zeit: string | null; sha: string | null } | undefined, stand: { version: string; stand: string }, zone = 'Europe/Berlin'):
  { nummer: string; text: string; zusatz: string; titel: string } {
  const bau = versionText(v, zone);
  if (bau) {
    const nummer = bau.text.slice(1, bau.text.indexOf(' '));
    return { nummer, text: `Version ${nummer}`, zusatz: bau.text.slice(bau.text.indexOf('Stand')), titel: bau.titel };
  }
  const [j, m, t] = stand.stand.split('-');
  return { nummer: stand.version, text: `Version ${stand.version}`, zusatz: `Stand ${t}.${m}.${j}`, titel: `Aktive Version ${stand.version} – letzte Änderung vom ${t}.${m}.${j}` };
}
