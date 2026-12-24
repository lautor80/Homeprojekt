/**
 * Medenspiele aus nuLiga (stb.liga.nu): Die öffentliche Seite „Begegnungen“ des Vereins (ohne Anmeldung) wird gelesen –
 * Mannschaften aus der Auswahlliste (mit Spielstärke „(4er)“), Begegnungen aus der Ergebnistabelle.
 *
 * Diese Datei hat bewusst keine Importe aus Datenbank oder Routen – reine Text- und Planungslogik (Tests ohne Datenbank).
 *
 * Regeln (Vorgabe Vorstand):
 *  - Kalender: alle Spiele des ganzen Jahres (Sommer und Winter), Heim- und Auswärtsspiele,
 *  - Platzsperre nur bei Heimspielen auf der eigenen Anlage, nur im Sommer (1. Mai bis 30. September) und nur auf den Freiplätzen (nie die Halle),
 *  - 4er-Mannschaft: 2 Plätze für 5 Stunden, 6er-Mannschaft: 3 Plätze für 6 Stunden,
 *  - Sperre mit der Altersklasse als Text („Medenspiel Damen 40“), der Kalendereintrag zeigt die Platzzuordnung.
 */

export const NULIGA_BASIS = 'https://stb.liga.nu/cgi-bin/WebObjects/nuLigaTENDE.woa/wa/clubMeetings';
/** interne nuLiga-Nummer des TC Oberthal (nicht die Vereinsnummer 128) */
export const NULIGA_CLUB = '223';

/**
 * Zu lesende nuLiga-Vereine aus der Einstellung (Vereinskalender → „nuLiga-Vereine“): interne nuLiga-Nummern (club=…),
 * getrennt durch Komma, Semikolon, Leerzeichen oder Zeilenumbruch; eine eingefügte nuLiga-Adresse zählt mit ihrer
 * club-Nummer. Doppelte fallen weg. Leer oder nichts Lesbares: nur der TC Oberthal.
 */
export function nuligaVereine(text: string | null | undefined): string[] {
  const out: string[] = [];
  for (const t of String(text ?? '').split(/[\s,;]+/)) {
    const nr = /[?&]club=(\d+)/i.exec(t)?.[1] ?? (/^\d{1,9}$/.test(t) ? t : null);
    if (nr && !out.includes(String(Number(nr)))) out.push(String(Number(nr)));
  }
  return out.length ? out : [NULIGA_CLUB];
}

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
  /** Mannschaftsportrait in nuLiga (Team-Id und Runde aus dem Link der Mannschaft), sonst null */
  heimTeam?: NuTeamLink | null;
  gastTeam?: NuTeamLink | null;
  /** nuLiga-Nummer des Spielberichts (Link „anzeigen“ in der Spalte „Spielbericht“) – nur wenn schon ein Ergebnis eingetragen ist */
  meeting?: string;
  /** Platzadresse des Gastgebers aus dem Link „Routenplan“ in der Zelle der Heimmannschaft (Ziel der Route) */
  heimAdresse?: NuAdresse | null;
  /** Adresse aus einem Link „Routenplan“ in der Zelle Spielort/Halle (falls nuLiga dort einen setzt) */
  ortAdresse?: NuAdresse | null;
}

/** Adresse aus nuLiga (Routenplan-Link oder Vereinsseite) */
export interface NuAdresse { strasse: string | null; plz: string | null; ort: string | null }

/** Wert eines Parameters aus einem (oft unsauber kodierten) Link: Leerzeichen und Umlaute stehen roh oder %-kodiert */
function linkParameter(href: string, name: string): string | null {
  const q = htmlText(href);   // Entitäten (&amp;, &szlig; …) auflösen
  const m = new RegExp(`[?&]${name}=([^&]*)`, 'i').exec(q);
  if (!m) return null;
  let v = m[1].replace(/\+/g, ' ');
  try { v = decodeURIComponent(v); } catch { /* roh lassen */ }
  return v.trim() || null;
}

/**
 * Zieladresse aus dem Link „Routenplan“ einer Zelle (route.web.de/?…&tocity=…&toplz=…&tostreet=…). nuLiga baut die Route
 * vom eigenen Verein zur Platzadresse des anderen Vereins. Ohne Ort und PLZ: null.
 */
export function routenplanAdresse(html: string): NuAdresse | null {
  for (const a of html.matchAll(/href\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
    const href = a[1] ?? a[2] ?? '';
    if (!/tocity=|toplz=/i.test(href)) continue;
    const ort = linkParameter(href, 'tocity'), plz = linkParameter(href, 'toplz'), strasse = linkParameter(href, 'tostreet');
    if (!ort && !plz) continue;
    return { strasse, plz: plz && /^\d{5}$/.test(plz) ? plz : null, ort };
  }
  return null;
}

export interface NuTeamLink { team: string; championship: string }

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
  // Gruppenseiten haben vor dem Spielplan die Tabelle der Mannschaften (gleiche Klasse) – die erste Tabelle mit Begegnungen zählt
  for (const tab of html.matchAll(/<table[^>]*class="[^"]*result-set[^"]*"[^>]*>([\s\S]*?)<\/table>/gi)) {
    const b = begegnungenAusTabelle(tab[1]);
    if (b.length) return b;
  }
  return [];
}

function begegnungenAusTabelle(tabelle: string): NuBegegnung[] {
  const zeilen = [...tabelle.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((r) => [...r[1].matchAll(/<t([hd])([^>]*)>([\s\S]*?)<\/t[hd]>/gi)]
    .map((c) => ({ kopf: c[1].toLowerCase() === 'h', span: Number(/colspan="?(\d+)/i.exec(c[2])?.[1] ?? 1), text: htmlText(c[3]), html: c[3] })));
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
    const link = (f: string) => (pos.has(f) ? teamLink(z[pos.get(f)!]?.html ?? '') : null);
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
      heimTeam: link('heim'), gastTeam: link('gast'),
      ...(meetingNr(z.map((c) => c.html).join(' ')) ? { meeting: meetingNr(z.map((c) => c.html).join(' '))! } : {}),
      ...adressen(pos.has('heim') ? z[pos.get('heim')!]?.html : '', pos.has('ort') ? z[pos.get('ort')!]?.html : ''),
    });
  }
  return out;
}

/** Routenplan-Adressen einer Zeile (nur vorhandene) */
function adressen(heimHtml = '', ortHtml = ''): Pick<NuBegegnung, 'heimAdresse' | 'ortAdresse'> {
  const heimAdresse = routenplanAdresse(heimHtml), ortAdresse = routenplanAdresse(ortHtml);
  return { ...(heimAdresse ? { heimAdresse } : {}), ...(ortAdresse ? { ortAdresse } : {}) };
}

/** nuLiga-Nummer des Spielberichts aus dem Link „meetingReport?…meeting=…“ einer Zeile */
export function meetingNr(html: string): string | null {
  for (const a of html.matchAll(/href="([^"]*meetingReport[^"]*)"/gi)) {
    const q = a[1].replace(/&amp;/g, '&');
    const nr = new URLSearchParams(q.slice(q.indexOf('?') + 1)).get('meeting');
    if (nr && /^\d{1,12}$/.test(nr)) return nr;
  }
  return null;
}

/** Team-Id und Runde aus dem Link „teamPortrait?…team=…&championship=…“ einer Zelle */
export function teamLink(html: string): NuTeamLink | null {
  for (const a of html.matchAll(/href="([^"]*teamPortrait[^"]*)"/gi)) {
    const q = a[1].replace(/&amp;/g, '&');
    const p = new URLSearchParams(q.slice(q.indexOf('?') + 1));
    const team = p.get('team'), championship = p.get('championship');
    if (team && /^\d+$/.test(team) && championship) return { team, championship };
  }
  return null;
}

/** Adresse des Mannschaftsportraits – immer selbst gebaut (nie einer Adresse aus der Seite folgen) */
export const portraitUrl = (t: NuTeamLink) =>
  `${NULIGA_BASIS.replace(/clubMeetings$/, 'teamPortrait')}?federation=STB&region=DE.SW.STB&team=${encodeURIComponent(t.team)}&championship=${encodeURIComponent(t.championship)}`;

export interface NuSpieler {
  rang: number; lk: number | null; id_nr: string | null; nachname: string; vorname: string; nation: string;
  /** nur wenn die Tabelle eine Spalte „Mannschaft“ hat */
  mannschaft?: number | null;
}
export interface NuPortrait {
  /** „SG Niedtal“ (ohne Vereinsnummer) */
  verein: string;
  /** „Damen“, „Herren 40“ */
  konkurrenz: string;
  nr: number;
  /** „Winter 2026/2027“ */
  saison: string;
  /** „Damen Landesliga LL 2“ */
  liga: string;
  spieler: NuSpieler[];
  /** Vereinsmeldeliste dieser Konkurrenz (Link „Namentliche Mannschaftsmeldung“ im Portrait) – alle Spieler des Vereins */
  meldung: NuMeldungLink | null;
  /** interne nuLiga-Nummer des Vereins (Link „clubInfoDisplay?…club=…“) – für dessen Adressen (Platz, Halle) */
  club?: string | null;
}

/** interne nuLiga-Vereinsnummer aus dem Link zur Vereinsseite (clubInfoDisplay) */
export function vereinsLink(html: string): string | null {
  for (const a of html.matchAll(/href="([^"]*clubInfoDisplay[^"]*)"/gi)) {
    const nr = /[?&](?:amp;)?club=(\d{1,9})/i.exec(a[1])?.[1];
    if (nr) return nr;
  }
  return null;
}

/** Adresse der Vereinsseite (Adressen) – selbst gebaut */
export const vereinsSeiteUrl = (club: string) =>
  `${NULIGA_BASIS.replace(/clubMeetings$/, 'clubInfoDisplay')}?federation=STB&region=DE.SW.STB&targetFed=STB&club=${encodeURIComponent(club)}&tab=4`;

/** Adresse „Straße 1, 66649 Ort, Deutschland (Clubhaus …)“ zerlegen; ohne PLZ und Ort: null */
export function adresseZerlegen(text: string): NuAdresse | null {
  const t = text.replace(/https?:\/\/\S+|www\.\S+/gi, ' ').replace(/\(.*?\)/g, ' ').replace(/,?\s*Deutschland\b.*$/i, '').replace(/\s+/g, ' ').trim();
  const m = /^(?:(.*?)[,\s]\s*)?(\d{5})\s+([^,]+?)\s*(?:,.*)?$/.exec(t);
  if (!m) return null;
  return { strasse: m[1]?.trim() || null, plz: m[2], ort: m[3].trim() };
}

/** Platz- und Hallenadresse von der Vereinsseite (Reiter „Adressen“); fehlende Angaben: null */
export function vereinsAdressenLesen(html: string): { platz: NuAdresse | null; halle: NuAdresse | null } {
  const t = htmlText(html);
  const feld = (label: string) => {
    const m = new RegExp(`${label}\\s*:?\\s*(.*?)(?=Platzadresse|Hallenadresse|Anlagenadresse|Postadresse|Postanschrift|Routenplaner|Plätze|Kontakt|$)`, 'i').exec(t);
    return m ? adresseZerlegen(m[1]) : null;
  };
  return { platz: feld('Platzadresse') ?? feld('Anlagenadresse'), halle: feld('Hallenadresse') };
}

/** nuLiga-Vereinsnummer (intern), Saison und Konkurrenz der namentlichen Mannschaftsmeldung eines Vereins */
export interface NuMeldungLink { club: string; saison: string; konkurrenz: string }

/** Link „clubPools?…club=…&seasonName=…&contestType=…“ aus einer Seite (Mannschaftsportrait) */
export function meldungLink(html: string): NuMeldungLink | null {
  for (const a of html.matchAll(/href="([^"]*clubPools\?[^"]*)"/gi)) {
    const q = a[1].replace(/&amp;/g, '&');
    const p = new URLSearchParams(q.slice(q.indexOf('?') + 1));
    const club = p.get('club'), saison = p.get('seasonName'), konkurrenz = p.get('contestType');
    if (club && /^\d+$/.test(club) && saison && konkurrenz) return { club, saison, konkurrenz };
  }
  return null;
}

/** Adresse der Vereinsmeldeliste – selbst gebaut (nie einer Adresse aus der Seite folgen) */
export const meldungUrl = (m: NuMeldungLink) =>
  `${NULIGA_BASIS.replace(/clubMeetings$/, 'clubPools')}?federation=STB&region=DE.SW.STB&club=${encodeURIComponent(m.club)}`
  + `&seasonName=${encodeURIComponent(m.saison)}&contestType=${encodeURIComponent(m.konkurrenz)}`;

const lkWert = (v: string): number | null => {
  const m = /(\d{1,2})(?:[.,](\d))?/.exec(v.replace(/\s/g, ''));
  if (!m) return null;
  const n = Number(`${m[1]}.${m[2] ?? '0'}`);
  return n >= 1 && n <= 25 ? n : null;
};

/**
 * Spielertabelle (Mannschaftsportrait oder Vereinsmeldeliste): erste Tabelle mit den Spalten „Rang“ und „Name…“
 * (Rang | LK | ID-Nummer | Name, Vorname [(Jahrgang)] | Nation | …). In der Namenszelle zählt nur der erste Link.
 */
export function spielerTabelle(html: string): NuSpieler[] {
  const spieler: NuSpieler[] = [];
  for (const tab of html.matchAll(/<table[^>]*>([\s\S]*?)<\/table>/gi)) {
    const zeilen = [...tab[1].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((r) => [...r[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((c) => c[1]));
    const kopf = zeilen.findIndex((z) => z.some((c) => /^rang$/i.test(htmlText(c))) && z.some((c) => /^name/i.test(htmlText(c))));
    if (kopf < 0) continue;
    const k = zeilen[kopf].map((c) => htmlText(c).toLowerCase());
    const i = { rang: k.indexOf('rang'), lk: k.indexOf('lk'), id: k.findIndex((x) => x.startsWith('id')), name: k.findIndex((x) => x.startsWith('name')), nation: k.indexOf('nation'), ms: k.findIndex((x) => /^(mannschaft|mannsch\.?|ms)$/.test(x)) };
    for (const z of zeilen.slice(kopf + 1)) {
      const rang = Number(htmlText(z[i.rang] ?? ''));
      if (!Number.isInteger(rang) || rang < 1 || rang > 999) continue;
      const zelle = z[i.name] ?? '';
      const erster = /<a[^>]*>([\s\S]*?)<\/a>/i.exec(zelle);
      const name = (erster ? htmlText(erster[1]) : htmlText(zelle)).replace(/https?:\S+/g, '').replace(/\(\d{4}\)/g, '').trim();
      if (!name) continue;
      const [nachname, ...vor] = name.split(',');
      const id = htmlText(z[i.id] ?? '').replace(/\s/g, '');
      spieler.push({
        rang, lk: i.lk >= 0 ? lkWert(htmlText(z[i.lk] ?? '')) : null, id_nr: /^\d{5,12}$/.test(id) ? id : null,
        nachname: nachname.trim(), vorname: vor.join(',').trim(), nation: i.nation >= 0 ? htmlText(z[i.nation] ?? '').slice(0, 10) : '',
        ...(i.ms >= 0 ? { mannschaft: /^\d{1,2}$/.test(htmlText(z[i.ms] ?? '')) ? Number(htmlText(z[i.ms] ?? '')) : null } : {}),
      });
    }
    break;
  }
  return spieler;
}

/** Mannschaftsnummer je Rang aus den Portraits eines Vereins und einer Konkurrenz (Rang gilt vereinsweit) */
export function mannschaftenZuRang(portraits: Pick<NuPortrait, 'nr' | 'spieler'>[]): Map<number, number> {
  const m = new Map<number, number>();
  for (const p of [...portraits].sort((a, b) => a.nr - b.nr)) for (const x of p.spieler) if (!m.has(x.rang)) m.set(x.rang, p.nr);
  return m;
}

/** Vereinsmeldeliste (namentliche Mannschaftsmeldung einer Konkurrenz): alle Spieler des Vereins mit Rang */
export const meldungLesen = (html: string): NuSpieler[] => spielerTabelle(html);

/**
 * Mannschaftsportrait lesen: Überschrift „SG Niedtal (800) Damen 1, Winter 2026/2027“, Zeile „Liga“ und die Tabelle
 * „Spieler“ (Rang | LK | ID-Nummer | Name, Vorname | Nation | …). In der Namenszelle zählt nur der erste Link (Name);
 * Profil-Links und Jahrgang werden weggelassen.
 */
export function portraitLesen(html: string): NuPortrait | null {
  const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
  const t = h1 ? /^(.+?)\s*\(\d+\)\s+(.+?)\s+(\d{1,2}),\s*(.+)$/.exec(htmlText(h1[1])) : null;
  if (!t) return null;
  const ligaZelle = /<t[hd][^>]*>\s*(?:<[^>]+>\s*)*Liga\s*(?:<\/[^>]+>\s*)*<\/t[hd]>\s*<td[^>]*>([\s\S]*?)<\/td>/i.exec(html);
  const spieler = spielerTabelle(html);
  return { verein: t[1].trim(), konkurrenz: t[2].trim(), nr: Number(t[3]), saison: t[4].trim(), liga: ligaZelle ? htmlText(ligaZelle[1]) : '', spieler, meldung: meldungLink(html), club: vereinsLink(html) };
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

/** gepflegter Spielort für die Texte (Vereinskalender → Spielorte, spielorte.ts) */
export interface SpielortText { name: string; /** Google-Maps-Route (mit Koordinaten punktgenau) */ route: string; eigen: boolean }

/** Texte für Kalendereintrag und Sperre; mit gepflegtem Spielort stehen dessen Name und Route (Koordinaten) im Eintrag */
export function medenTexte(b: NuBegegnung, m: Pick<NuMannschaft, 'altersklasse' | 'name' | 'groesse'>, plaetze: string, sperre: { von: string; bis: string } | null,
  heim = true, spielort: SpielortText | null = null): MedenEvent {
  const begegnung = `${b.heim} – ${b.gast}`;
  const platzZeile = plaetze ? `Plätze: ${plaetze}${sperre ? ` (gesperrt ${sperre.von}–${sperre.bis} Uhr)` : ''}` : '';
  // Auswärts: Spielort aus nuLiga, sonst die Anlage des Gastgebers; dazu ein Link zur Karte
  const gastgeber = b.heim.replace(/\s+(\d{1,2}|[IVX]{1,4})\.?$/i, '').trim();
  const auswaertsOrt = b.ort || gastgeber;
  const hallenPlaetze = b.platz ? ` | Plätze ${b.platz}` : '';
  // Anfahrt: immer, wenn nicht auf der eigenen Anlage gespielt wird (auch Heimspiele der Winterhallenrunde in fremder Halle)
  const anfahrt = spielort
    ? (spielort.eigen ? '' : `${heim ? 'Spielort' : `Auswärtsspiel bei ${gastgeber}`}: ${spielort.name} – Anfahrt: ${spielort.route}`)
    : (heim ? '' : `Auswärtsspiel bei ${gastgeber} – Anfahrt: https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(auswaertsOrt)}`);
  return {
    titel: `Medenspiel ${m.altersklasse}${heim ? '' : ' (auswärts)'}: ${begegnung}`.slice(0, 120),
    ort: (plaetze && heim
      ? `TC Oberthal | ${plaetze}`
      : spielort
        ? `${spielort.eigen ? 'TC Oberthal' : spielort.name}${hallenPlaetze}`
        : heim ? `${b.ort || 'TC Oberthal'}${hallenPlaetze}` : `${auswaertsOrt}${hallenPlaetze}`).slice(0, 120),
    beschreibung: [
      platzZeile, `${m.name} (${m.groesse}er) · ${b.liga} · Spiel-Nr. ${b.nr}`, b.bemerkung ? `nuLiga: ${b.bemerkung}` : '',
      anfahrt,
      'Automatisch aus nuLiga übernommen.',
    ].filter(Boolean).join('\n'),
    bezeichnung: `Medenspiel ${m.altersklasse}`.slice(0, 80),
    hinweis: `${begegnung} · ${b.liga} · Spiel-Nr. ${b.nr}`,
  };
}

/**
 * Suchzeitraum bis 30.09. des Folgejahres (ganzes Jahr; gesperrt wird nur im Sommer). Beginn mit Rückblick: ab dem
 * Monatsersten, mindestens aber 14 Tage zurück – damit die Spiele des laufenden Monats (Spielberichte) dabei sind.
 */
export function suchzeitraum(heute: string): { von: string; bis: string } {
  const j = Number(heute.slice(0, 4));
  const vor14 = new Date(`${heute}T12:00:00Z`);
  vor14.setUTCDate(vor14.getUTCDate() - 14);
  const v = vor14.toISOString().slice(0, 10);
  const monat = `${heute.slice(0, 8)}01`;
  return { von: v < monat ? v : monat, bis: `${j + 1}-09-30` };
}
export const deDatum = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
