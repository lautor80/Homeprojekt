/**
 * Medenspiele aus nuLiga (stb.liga.nu): Die öffentliche Seite „Begegnungen“ des Vereins (ohne Anmeldung) wird gelesen –
 * Mannschaften aus der Auswahlliste (mit Spielstärke „(4er)“), Begegnungen aus der Ergebnistabelle.
 *
 * Diese Datei hat bewusst keine Importe aus Datenbank oder Routen – reine Text- und Planungslogik (Tests ohne Datenbank).
 *
 * Regeln (Vorgabe Vorstand):
 *  - nur Heimspiele auf der eigenen Anlage, nur im Sommer (1. Mai bis 30. September); Wintertermine werden nicht angefasst,
 *  - 4er-Mannschaft: 2 Plätze für 5 Stunden, 6er-Mannschaft: 3 Plätze für 6 Stunden,
 *  - Sperre mit der Altersklasse als Text („Medenspiel Damen 40“), der Kalendereintrag zeigt die Platzzuordnung.
 */

export const NULIGA_BASIS = 'https://stb.liga.nu/cgi-bin/WebObjects/nuLigaTENDE.woa/wa/clubMeetings';
/** interne nuLiga-Nummer des TC Oberthal (nicht die Vereinsnummer 128) */
export const NULIGA_CLUB = '223';

export interface NuMannschaft {
  /** nuLiga-Id der Mannschaft (selectedTeamId) */
  id: string;
  saison: string;
  /** „Damen 40 1“ */
  name: string;
  /** „Damen 40“ – Name ohne laufende Nummer */
  altersklasse: string;
  /** 4 oder 6 – „(4er)“ in der Auswahlliste, sonst 6er */
  groesse: 4 | 6;
}

export interface NuBegegnung {
  /** JJJJ-MM-TT */
  datum: string;
  /** HH:MM oder null */
  uhrzeit: string | null;
  nr: string;
  /** Spielort bzw. Halle; leer = eigene Anlage */
  ort: string;
  platz: string;
  liga: string;
  heim: string;
  gast: string;
  bemerkung: string;
  /** zurückgezogen / abgesetzt */
  entfaellt: boolean;
}

const ENTITAETEN: Record<string, string> = {
  nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß',
  eacute: 'é', egrave: 'è', raquo: '»', laquo: '«', ndash: '–', mdash: '—',
};
export function htmlText(s: string): string {
  return s
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === '#') return String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
      return ENTITAETEN[e] ?? m;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

/** Mannschaften aus der Auswahlliste „Mannschaft“ (select selectedTeamId) */
export function mannschaftenLesen(html: string): NuMannschaft[] {
  const sel = /<select[^>]*name="selectedTeamId"[^>]*>([\s\S]*?)<\/select>/i.exec(html);
  if (!sel) return [];
  const out: NuMannschaft[] = [];
  for (const m of sel[1].matchAll(/<option[^>]*value="([^"]*)"[^>]*>([\s\S]*?)<\/option>/gi)) {
    const id = m[1].trim();
    const text = htmlText(m[2]);
    const t = /^(.+?):\s*(.+?)(?:\s*\((\d)er\))?$/.exec(text);
    if (!/^\d+$/.test(id) || !t) continue;
    const name = t[2].trim();
    out.push({ id, saison: t[1].trim(), name, altersklasse: name.replace(/\s+\d+$/, ''), groesse: t[3] === '4' ? 4 : 6 });
  }
  return out;
}

const SPALTE: [keyof NuBegegnung | 'datum', RegExp][] = [
  ['datum', /^datum$/i], ['nr', /^nr\.?$/i], ['ort', /^(spielort|halle)$/i], ['platz', /^platz$/i], ['liga', /^liga$/i],
  ['heim', /^heimmannschaft$/i], ['gast', /^gastmannschaft$/i], ['bemerkung', /^bem\.?$/i],
];

/**
 * Begegnungen aus der Ergebnistabelle (table.result-set). Spalten über die Kopfzeile (Sommer „Spielort“, Winter „Halle“ und
 * „Platz“); „Datum“ umfasst drei Zellen (Tag, Datum + Uhrzeit, Kennzeichen). Folgezeilen am selben Termin haben leere Datumszellen.
 */
export function begegnungenLesen(html: string): NuBegegnung[] {
  const tab = /<table[^>]*class="[^"]*result-set[^"]*"[^>]*>([\s\S]*?)<\/table>/i.exec(html);
  if (!tab) return [];
  const zeilen = [...tab[1].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((r) => [...r[1].matchAll(/<t([hd])([^>]*)>([\s\S]*?)<\/t[hd]>/gi)]
    .map((c) => ({ kopf: c[1].toLowerCase() === 'h', span: Number(/colspan="?(\d+)/i.exec(c[2])?.[1] ?? 1), text: htmlText(c[3]) })));
  const kopf = zeilen.find((z) => z.length && z.every((c) => c.kopf));
  if (!kopf) return [];
  const pos = new Map<string, number>();
  let i = 0;
  for (const c of kopf) {
    const f = SPALTE.find(([, re]) => re.test(c.text));
    if (f && !pos.has(f[0])) pos.set(f[0], f[0] === 'datum' ? i + 1 : i);   // Datum: zweite der drei Zellen
    i += c.span;
  }
  const out: NuBegegnung[] = [];
  let datum = '', uhrzeit: string | null = null;
  for (const z of zeilen) {
    if (z === kopf || z.every((c) => c.kopf) || z.length < 6) continue;
    const w = (f: string) => (pos.has(f) ? z[pos.get(f)!]?.text ?? '' : '');
    const d = /(\d{2})\.(\d{2})\.(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/.exec(w('datum'));
    if (d) { datum = `${d[3]}-${d[2]}-${d[1]}`; uhrzeit = d[4] ? `${d[4].padStart(2, '0')}:${d[5]}` : null; }
    if (!datum) continue;
    const nr = w('nr');
    if (!/^\d+$/.test(nr)) continue;
    const ganz = z.map((c) => c.text).join(' ');
    const ohneRoute = (s: string) => s.replace(/\[?Routenplan\]?/gi, '').replace(/\s+/g, ' ').trim();
    out.push({
      datum, uhrzeit, nr, ort: w('ort'), platz: w('platz'), liga: w('liga'), heim: ohneRoute(w('heim')), gast: ohneRoute(w('gast')),
      bemerkung: w('bemerkung'), entfaellt: /zurückgezogen|abgesetzt|annulliert|ausgefallen/i.test(ganz),
    });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------- Planung

export const SOMMER = { von: '05-01', bis: '09-30' } as const;
/** liegt der Tag im Sommer (1. Mai bis 30. September)? */
export const imSommer = (datum: string) => datum.slice(5) >= SOMMER.von && datum.slice(5) <= SOMMER.bis;
/** Heimspiel auf der eigenen Anlage: Spielort leer oder „Oberthal“ */
export const eigeneAnlage = (b: Pick<NuBegegnung, 'ort'>) => !b.ort.trim() || /oberthal/i.test(b.ort);

/** Spielstärke → Plätze und Dauer: 4er 2 Plätze / 5 Stunden, 6er 3 Plätze / 6 Stunden */
export function bedarf(groesse: 4 | 6): { plaetze: number; stunden: number } {
  return groesse === 4 ? { plaetze: 2, stunden: 5 } : { plaetze: 3, stunden: 6 };
}

/** Ende der Sperre (HH:MM, höchstens 24:00) */
export function sperrEnde(uhrzeit: string, stunden: number): string {
  const [h, m] = uhrzeit.split(':').map(Number);
  const ende = Math.min(h * 60 + m + stunden * 60, 1440);
  return `${String(Math.floor(ende / 60)).padStart(2, '0')}:${String(ende % 60).padStart(2, '0')}`;
}

/** eindeutiger Schlüssel einer Begegnung: Liga + Spiel-Nr. (die Nummer allein wiederholt sich je Liga) */
export const begegnungSchluessel = (b: Pick<NuBegegnung, 'liga' | 'nr'>) => `${b.liga.replace(/\s+/g, ' ').trim()}#${b.nr}`;

export interface Belegt { platzId: number; von: number; bis: number; /** feste Belegung, die dieser Lauf selbst verwaltet – zählt nicht */ eigen?: boolean }

const min = (hhmm: string) => (hhmm === '24:00' ? 1440 : Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5)));

/**
 * Plätze zuordnen: zuerst die bisher zugeordneten (wenn es genug sind und keiner anderweitig belegt ist), dann freie Plätze
 * in Sortierreihenfolge, zuletzt – mit Warnung – belegte. Rückgabe der Platz-Ids und der Konflikte.
 */
export function plaetzeZuordnen(
  freiplaetze: { id: number; name: string }[], anzahl: number, von: string, bis: string, belegt: Belegt[], bisher: number[] = [],
): { plaetze: number[]; konflikt: string[]; fehlen: number } {
  const v = min(von), b = min(bis);
  const besetzt = (id: number) => belegt.some((x) => !x.eigen && x.platzId === id && x.von < b && x.bis > v);
  const bekannt = new Set(freiplaetze.map((p) => p.id));
  if (bisher.length === anzahl && bisher.every((id) => bekannt.has(id) && !besetzt(id))) return { plaetze: [...bisher], konflikt: [], fehlen: 0 };
  const frei = freiplaetze.filter((p) => !besetzt(p.id));
  const gewaehlt = frei.slice(0, anzahl).map((p) => p.id);
  const konflikt: string[] = [];
  for (const p of freiplaetze) {
    if (gewaehlt.length >= anzahl) break;
    if (gewaehlt.includes(p.id)) continue;
    gewaehlt.push(p.id);
    konflikt.push(p.name);
  }
  return { plaetze: gewaehlt, konflikt, fehlen: anzahl - gewaehlt.length };
}

/** Platzliste für den Kalender: „Platz 1, Platz 2“ */
export const platzText = (ids: number[], plaetze: { id: number; name: string }[]) =>
  ids.map((id) => plaetze.find((p) => p.id === id)?.name ?? `#${id}`).join(', ');

export interface MedenEvent { titel: string; ort: string; beschreibung: string; bezeichnung: string; hinweis: string }

/** Texte für Kalendereintrag und Sperre */
export function medenTexte(b: NuBegegnung, m: Pick<NuMannschaft, 'altersklasse' | 'name' | 'groesse'>, plaetze: string, sperre: { von: string; bis: string } | null): MedenEvent {
  const begegnung = `${b.heim} – ${b.gast}`;
  const platzZeile = plaetze ? `Plätze: ${plaetze}${sperre ? ` (gesperrt ${sperre.von}–${sperre.bis} Uhr)` : ''}` : '';
  return {
    titel: `Medenspiel ${m.altersklasse}: ${begegnung}`.slice(0, 120),
    ort: (plaetze ? `TC Oberthal | ${plaetze}` : b.ort || 'TC Oberthal').slice(0, 120),
    beschreibung: [
      platzZeile, `${m.name} (${m.groesse}er) · ${b.liga} · Spiel-Nr. ${b.nr}`, b.bemerkung ? `nuLiga: ${b.bemerkung}` : '',
      'Automatisch aus nuLiga übernommen.',
    ].filter(Boolean).join('\n'),
    bezeichnung: `Medenspiel ${m.altersklasse}`.slice(0, 80),
    hinweis: `${begegnung} · ${b.liga} · Spiel-Nr. ${b.nr}`,
  };
}

/** Suchzeitraum: ab heute bis 30.09. des Folgejahres, nur sommerliche Termine werden verarbeitet */
export function suchzeitraum(heute: string): { von: string; bis: string } {
  const j = Number(heute.slice(0, 4));
  return { von: heute, bis: `${j + 1}-09-30` };
}
export const deDatum = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
