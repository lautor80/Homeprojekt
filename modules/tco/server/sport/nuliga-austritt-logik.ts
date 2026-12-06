/**
 * nuLiga-Austritte – reine Text- und Bewertungslogik (ohne Datenbank, für Tests ohne Datenbank).
 *
 * Regeln (Vorgabe Vorstand, gelernt beim Bereinigen im Dezember 2026):
 *  - Quelle ist das Portal: Kandidat ist, wessen Austrittsdatum überschritten ist.
 *  - Wer in einer namentlichen Mannschaftsmeldung der laufenden oder einer kommenden Saison steht – beim TC Oberthal oder in
 *    der SG Altenkessel/Oberthal –, wird nicht angefasst (nuLiga verweigert das Löschen ohnehin, die Lizenz wäre aber weg).
 *  - Lizenzanträge und -löschungen nimmt nuLiga nur vom 1. Dezember bis 15. März an; ohne gelöschte Lizenz wird das Mitglied
 *    nur „zur Löschung vorgemerkt“.
 *  - Abgleich über die DTB-ID-Nr.; ohne ID-Nr. nur über Name und Geburtsdatum (zur Auswahl, aber gekennzeichnet).
 */
import { htmlText } from '../kalender/nuliga-spielplan.js';

export const NULIGA_POOLS = 'https://stb.liga.nu/cgi-bin/WebObjects/nuLigaTENDE.woa/wa/clubPools';
/** interne nuLiga-Nummern: TC Oberthal (VNr. 128) und SG Altenkessel/Oberthal (VNr. 835) */
export const MELDE_VEREINE: { club: string; name: string }[] = [
  { club: '223', name: 'TC Oberthal' },
  { club: '42232', name: 'SG Altenkessel/Oberthal' },
];

/** abgeschlossene Ergebnisse – das Mitglied erscheint nicht mehr als Kandidat */
export const ABGESCHLOSSEN = ['geloescht', 'nicht_gefunden', 'erledigt'] as const;
export type Ergebnis = 'geloescht' | 'vorgemerkt' | 'gemeldet' | 'nicht_gefunden' | 'uebersprungen' | 'fehler' | 'erledigt';
export const ERGEBNIS_TEXT: Record<Ergebnis, string> = {
  geloescht: 'in nuLiga gelöscht', vorgemerkt: 'nur zur Löschung vorgemerkt', gemeldet: 'in einer Meldung – nicht gelöscht',
  nicht_gefunden: 'in nuLiga nicht gefunden', uebersprungen: 'übersprungen', fehler: 'Fehler', erledigt: 'von Hand erledigt',
};

/** Name für Vergleiche: klein, Umlaute aufgelöst, ohne Akzente, Apostrophe und Sonderzeichen */
export function namensKey(s: string): string {
  return s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/-/g, ' ').replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim();
}

/** Lösch- und Lizenzzeitraum in nuLiga: 1. Dezember bis 15. März */
export function imLoeschzeitraum(heute: string): boolean {
  const md = heute.slice(5, 10);
  return md >= '12-01' || md <= '03-15';
}

/** Saison noch nicht vorbei? „Winter 2026/2027“ zählt bis Ende 2027, „Sommer 2027“ bis Ende 2027 */
export function saisonAktuell(saison: string, heute: string): boolean {
  const jahr = Number(heute.slice(0, 4));
  const w = /winter\s+(\d{4})\s*\/\s*(\d{2,4})/i.exec(saison);
  if (w) { const bis = w[2].length === 2 ? Number(w[1].slice(0, 2) + w[2]) : Number(w[2]); return bis >= jahr; }
  const s = /sommer\s+(\d{4})/i.exec(saison);
  if (s) return Number(s[1]) >= jahr;
  // unbekannte Bezeichnung: lieber berücksichtigen
  return true;
}

export interface PoolLink { saison: string; konkurrenz: string; url: string }
/** Übersicht „Namentliche Mannschaftsmeldung“ eines Vereins: Links mit seasonName und contestType */
export function poolUebersichtLesen(html: string, basis = NULIGA_POOLS): PoolLink[] {
  const out: PoolLink[] = [];
  const gesehen = new Set<string>();
  for (const m of html.matchAll(/href="([^"]*clubPools\?[^"]*)"/gi)) {
    const href = m[1].replace(/&amp;/g, '&');
    const q = new URLSearchParams(href.slice(href.indexOf('?') + 1));
    const saison = q.get('seasonName'), konkurrenz = q.get('contestType'), club = q.get('club');
    if (!saison || !konkurrenz || !club) continue;
    const url = `${basis}?club=${encodeURIComponent(club)}&seasonName=${encodeURIComponent(saison)}&contestType=${encodeURIComponent(konkurrenz)}`;
    if (gesehen.has(url)) continue;
    gesehen.add(url);
    out.push({ saison, konkurrenz, url });
  }
  return out;
}

export interface GemeldeterSpieler { id_nr: string | null; nachname: string; vorname: string; jahrgang: number | null; verein: string; saison: string; konkurrenz: string }
/**
 * Namentliche Meldung einer Konkurrenz: Zeilen „Rang | LK | ID-Nummer | Name, Vorname (Jahrgang) | Nation | Spieler-Nr. | Info | SG | MF“.
 * Erkannt wird jede Zeile, deren erste Zelle eine Zahl ist und die einen Namen „Nachname, Vorname (JJJJ)“ enthält.
 */
export function poolLesen(html: string, verein: string, saison: string, konkurrenz: string): GemeldeterSpieler[] {
  const out: GemeldeterSpieler[] = [];
  for (const tr of html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const zellen = [...tr[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((z) => htmlText(z[1]));
    if (zellen.length < 3 || !/^\d+$/.test(zellen[0])) continue;
    const name = zellen.map((z) => /^(.+?),\s*(.+?)\s*\((\d{4})\)/.exec(z)).find(Boolean);
    if (!name) continue;
    const id = zellen.find((z) => /^\d{7,8}$/.test(z)) ?? null;
    out.push({ id_nr: id && Number(id) > 0 ? id : null, nachname: name[1].trim(), vorname: name[2].trim(), jahrgang: Number(name[3]), verein, saison, konkurrenz });
  }
  return out;
}

export interface Kandidat {
  adrnr: string; nachname: string; vorname: string; geburtsdatum: string | null; austritt: string; id_nr: string | null; mitglnrn: string;
  letztes?: { ergebnis: Ergebnis; lizenz: string | null; text: string | null; am: string; von: string } | null;
}
export type Status = 'bereit' | 'ohne_id' | 'gemeldet' | 'zeitraum';
export const STATUS_TEXT: Record<Status, string> = {
  bereit: 'bereit', ohne_id: 'ohne ID-Nr. – Abgleich über Name und Geburtsdatum', gemeldet: 'in einer Mannschaftsmeldung', zeitraum: 'außerhalb des Löschzeitraums (1.12.–15.3.)',
};
export interface Bewertet extends Kandidat { status: Status; meldung: string | null; auswaehlbar: boolean }

/** gleiche Person? ID-Nr. – sonst Name und Geburtsjahr */
export function gleichePerson(k: Pick<Kandidat, 'id_nr' | 'nachname' | 'vorname' | 'geburtsdatum'>, s: GemeldeterSpieler): boolean {
  if (k.id_nr && s.id_nr) return k.id_nr === s.id_nr;
  const jahr = k.geburtsdatum ? Number(k.geburtsdatum.slice(0, 4)) : null;
  if (jahr && s.jahrgang && jahr !== s.jahrgang) return false;
  return namensKey(k.nachname) === namensKey(s.nachname) && namensKey(k.vorname).split(' ')[0] === namensKey(s.vorname).split(' ')[0];
}

/** Status je Kandidat: gemeldet › außerhalb des Löschzeitraums › ohne ID-Nr. › bereit */
export function bewerten(kandidaten: Kandidat[], gemeldet: GemeldeterSpieler[], heute: string): Bewertet[] {
  const zeitraum = imLoeschzeitraum(heute);
  return kandidaten.map((k) => {
    const g = gemeldet.find((s) => gleichePerson(k, s));
    const status: Status = g ? 'gemeldet' : !zeitraum ? 'zeitraum' : k.id_nr ? 'bereit' : 'ohne_id';
    return { ...k, status, meldung: g ? `${g.verein}: ${g.konkurrenz} (${g.saison})` : null, auswaehlbar: status === 'bereit' || status === 'ohne_id' };
  });
}

/** namentliche Meldungen der laufenden und kommenden Saisons (TC Oberthal, SG Altenkessel/Oberthal) */
export async function meldungenAbrufen(heute: string, lesen: (url: string) => Promise<string>) {
  const spieler: GemeldeterSpieler[] = [];
  const listen: string[] = [];
  for (const v of MELDE_VEREINE) {
    const uebersicht = await lesen(`${NULIGA_POOLS}?club=${v.club}`);
    // ohne diese Überschrift ist die Seite nicht die erwartete – lieber abbrechen als jemanden für „nicht gemeldet“ halten
    if (!/Namentliche Mannschaftsmeldung/i.test(uebersicht)) throw new Error(`Übersicht der Meldungen (${v.name}) nicht lesbar.`);
    const links = poolUebersichtLesen(uebersicht).filter((l) => saisonAktuell(l.saison, heute));
    for (const l of links) {
      const s = poolLesen(await lesen(l.url), v.name, l.saison, l.konkurrenz);
      if (!s.length) throw new Error(`Meldeliste ${v.name} ${l.konkurrenz} (${l.saison}) ohne lesbare Spieler.`);
      spieler.push(...s);
      listen.push(`${v.name}: ${l.konkurrenz} (${l.saison}, ${s.length})`);
    }
  }
  return { spieler, listen };
}
