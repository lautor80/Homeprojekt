/**
 * Vorstandssitzungen – reine Regeln ohne Datenbank (Nummern, Abstimmung, Beschlussfähigkeit, Namen, Datum).
 * Wird von der Logik, dem Markdown-Import und den Tests genutzt.
 */

export type Status = 'GEPLANT' | 'LAEUFT' | 'ENTWURF' | 'FREIGEGEBEN';
export type Teilnahme = 'OFFEN' | 'ANWESEND' | 'ENTSCHULDIGT' | 'FEHLT';
export type Ergebnis = 'ANGENOMMEN' | 'ABGELEHNT';

export const STATUS_TEXT: Record<Status, string> = {
  GEPLANT: 'Geplant', LAEUFT: 'Sitzung läuft', ENTWURF: 'Protokoll im Entwurf', FREIGEGEBEN: 'Freigegeben',
};
export const TEILNAHME_TEXT: Record<Teilnahme, string> = { OFFEN: 'offen', ANWESEND: 'anwesend', ENTSCHULDIGT: 'entschuldigt', FEHLT: 'fehlt' };
export const ARTEN = ['VORSTAND', 'ERWEITERT', 'GV', 'AO_GV'] as const;
export type Art = (typeof ARTEN)[number];
export const ART_TEXT: Record<Art, string> = {
  VORSTAND: 'Vorstandssitzung', ERWEITERT: 'Erweiterte Vorstandssitzung', GV: 'Generalversammlung', AO_GV: 'Außerordentliche Generalversammlung',
};
/** Nummernreihe: Vorstandssitzungen „VS <jahr>/<lfd>“, Generalversammlungen „GV <jahr>“ */
export type Reihe = 'VS' | 'GV';
export const istGv = (art: string | null | undefined) => art === 'GV' || art === 'AO_GV';
export const reiheVon = (art: string | null | undefined): Reihe => (istGv(art) ? 'GV' : 'VS');

/** erlaubte Statuswechsel; zurück aus „Freigegeben“ nur mit dem Recht zur Freigabe (prüft die Route) */
export const UEBERGAENGE: Record<Status, Status[]> = {
  GEPLANT: ['LAEUFT', 'ENTWURF'],
  LAEUFT: ['GEPLANT', 'ENTWURF'],
  ENTWURF: ['LAEUFT', 'FREIGEGEBEN'],
  FREIGEGEBEN: ['ENTWURF'],
};

/** Nummer der Sitzung; Generalversammlungen: „GV 2027“, eine weitere im selben Jahr „GV 2027/2“ */
export const sitzungNr = (jahr: number, lfd: number, reihe: string | null = 'VS') =>
  reihe === 'GV' ? `GV ${jahr}${lfd > 1 ? `/${lfd}` : ''}` : `VS ${jahr}/${String(lfd).padStart(2, '0')}`;
export const beschlussNr = (jahr: number, lfd: number) => `B ${jahr}/${String(lfd).padStart(3, '0')}`;

/**
 * Beschlussfähig, wenn mehr als die Hälfte der Vorstandsmitglieder anwesend ist (Gäste zählen nicht).
 * Ohne Vorstandsmitglieder (z. B. alte, importierte Protokolle ohne Zuordnung) gibt es keine Aussage.
 */
export function beschlussfaehig(t: { art: 'VORSTAND' | 'GAST'; status: Teilnahme }[]): { anwesend: number; gesamt: number; ok: boolean | null } {
  const v = t.filter((x) => x.art === 'VORSTAND');
  const anwesend = v.filter((x) => x.status === 'ANWESEND').length;
  return { anwesend, gesamt: v.length, ok: v.length ? anwesend * 2 > v.length : null };
}

/** Ergebnis aus den Stimmen: mehr Ja- als Nein-Stimmen = angenommen */
export const ergebnisAus = (ja: number | null | undefined, nein: number | null | undefined): Ergebnis | null =>
  ja == null && nein == null ? null : (ja ?? 0) > (nein ?? 0) ? 'ANGENOMMEN' : 'ABGELEHNT';

export interface Abstimmung { ja: number | null; nein: number | null; enthaltung: number | null; ergebnis: Ergebnis | null }

/**
 * Abstimmung aus freiem Text: „6/0/1“, „6:0:1“, „5 Ja, 1 Nein, 0 Enthaltungen“, „einstimmig“, „angenommen“, „abgelehnt“.
 * null = nichts erkannt.
 */
export function abstimmungLesen(s: string): Abstimmung | null {
  const t = s.toLowerCase();
  const drei = /(?<![\d.])(\d{1,3})\s*[/:]\s*(\d{1,3})\s*[/:]\s*(\d{1,3})(?![\d.])/.exec(t);
  if (drei) {
    const [ja, nein, enthaltung] = [Number(drei[1]), Number(drei[2]), Number(drei[3])];
    return { ja, nein, enthaltung, ergebnis: ergebnisAus(ja, nein) };
  }
  const zahl = (re: RegExp) => { const m = re.exec(t); return m ? Number(m[1]) : null; };
  const ja = zahl(/(\d{1,3})\s*(?:x\s*)?(?:ja\b|dafür|für\b)/);
  const nein = zahl(/(\d{1,3})\s*(?:x\s*)?(?:nein\b|dagegen|gegen\b)/);
  const enthaltung = zahl(/(\d{1,3})\s*(?:x\s*)?enthaltung/);
  const einstimmig = /\beinstimmig\b/.test(t);
  if (ja != null || nein != null || enthaltung != null) {
    const n = nein ?? (einstimmig ? 0 : null);
    return { ja, nein: n, enthaltung, ergebnis: einstimmig && ja == null ? 'ANGENOMMEN' : ergebnisAus(ja, n) };
  }
  if (einstimmig) return { ja: null, nein: 0, enthaltung: null, ergebnis: /abgelehnt/.test(t) ? 'ABGELEHNT' : 'ANGENOMMEN' };
  if (/\babgelehnt\b/.test(t)) return { ja: null, nein: null, enthaltung: null, ergebnis: 'ABGELEHNT' };
  if (/\bangenommen\b|\bbeschlossen\b/.test(t)) return { ja: null, nein: null, enthaltung: null, ergebnis: 'ANGENOMMEN' };
  return null;
}

export function abstimmungText(a: { ja: number | null; nein: number | null; enthaltung: number | null; ergebnis: Ergebnis | null }): string {
  const z = [a.ja != null && `Ja ${a.ja}`, a.nein != null && `Nein ${a.nein}`, a.enthaltung != null && `Enthaltung ${a.enthaltung}`].filter(Boolean).join(' · ');
  const e = a.ergebnis === 'ANGENOMMEN' ? 'angenommen' : a.ergebnis === 'ABGELEHNT' ? 'abgelehnt' : '';
  return [z, e].filter(Boolean).join(' – ');
}

const gueltig = (y: number, m: number, d: number) => {
  const x = new Date(Date.UTC(y, m - 1, d));
  return x.getUTCFullYear() === y && x.getUTCMonth() === m - 1 && x.getUTCDate() === d;
};
const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/**
 * Datum aus Text: 2025-12-03, 03.12.2025, 3.12.25, „3. Dezember 2025“; ohne Jahr („bis 10.12.“) mit dem Bezugsdatum –
 * liegt der Tag davor, ist das Folgejahr gemeint. null = kein (gültiges) Datum.
 */
export function datumLesen(s: string, bezug?: string | null): string | null {
  let m = /(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return gueltig(+m[1], +m[2], +m[3]) ? iso(+m[1], +m[2], +m[3]) : null;
  m = /(?<!\d)(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4}|\d{2})?(?!\d)/.exec(s);
  if (m) {
    const d = +m[1], mo = +m[2];
    let y = m[3] ? +m[3] : NaN;
    if (m[3] && m[3].length === 2) y += 2000;
    if (!m[3]) {
      if (!bezug) return null;
      y = +bezug.slice(0, 4);
      if (gueltig(y, mo, d) && iso(y, mo, d) < bezug) y++;
    }
    return gueltig(y, mo, d) ? iso(y, mo, d) : null;
  }
  const MONATE = ['januar', 'februar', 'märz', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember'];
  m = /(?<!\d)(\d{1,2})\.?\s+(januar|februar|märz|maerz|april|mai|juni|juli|august|september|oktober|november|dezember)\s+(\d{4})/i.exec(s);
  if (m) {
    const mo = MONATE.indexOf(m[2].toLowerCase().replace('maerz', 'märz')) + 1;
    return gueltig(+m[3], mo, +m[1]) ? iso(+m[3], mo, +m[1]) : null;
  }
  // „August 13, 2026“ (englische Schreibweise aus Exporten, auch mit englischen Monatsnamen)
  const ENGLISCH = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  m = /\b([a-zäö]+)\s+(\d{1,2}),?\s+(\d{4})\b/i.exec(s);
  if (m) {
    const name = m[1].toLowerCase().replace('maerz', 'märz');
    const mo = (ENGLISCH.indexOf(name) + 1) || (MONATE.indexOf(name) + 1);
    if (mo) return gueltig(+m[3], mo, +m[2]) ? iso(+m[3], mo, +m[2]) : null;
  }
  return null;
}

/** Uhrzeit(en) aus Text: „19:30“, „19.30 Uhr“, „19:30–21:45“ */
export function zeitenLesen(s: string): { beginn: string | null; ende: string | null } {
  const z = [...s.matchAll(/(?<![\d.])([01]?\d|2[0-3])[:.]([0-5]\d)(?![\d.]*\.\d{2,4})/g)].map((m) => `${m[1].padStart(2, '0')}:${m[2]}`);
  return { beginn: z[0] ?? null, ende: z[1] ?? null };
}

/** Vergleichsform eines Namens: klein, ohne Akzente, ß = ss, Bindestriche und Punkte als Leerzeichen */
const norm = (s: string) => s.toLowerCase().replace(/ß/g, 'ss').replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[.\-_]+/g, ' ').replace(/\s+/g, ' ').trim();

export interface Person { adrnr: string; vorname: string; nachname: string }

/**
 * Namen aus einem Protokoll einer Person zuordnen: „Nachname, Vorname“, „Vorname Nachname“, „V. Nachname“ oder nur
 * der Nachname bzw. Vorname, wenn er unter den Personen eindeutig ist. null = keine eindeutige Zuordnung.
 */
export function personZuordnen(name: string, personen: Person[]): Person | null {
  const roh = name.replace(/\(.*?\)/g, ' ');
  const teile = roh.includes(',') ? roh.split(',').map(norm).reverse().join(' ') : norm(roh);
  const w = teile.split(' ').filter(Boolean);
  if (!w.length) return null;
  const voll = personen.filter((p) => {
    const vn = norm(p.vorname).split(' ')[0] ?? '', nn = norm(p.nachname);
    if (!nn) return false;
    const nnTeile = nn.split(' ');
    const hatNn = nnTeile.every((x) => w.includes(x));
    return hatNn && w.some((x) => x === vn || (x.length === 1 && vn.startsWith(x)));
  });
  if (voll.length === 1) return voll[0];
  if (voll.length > 1) return null;
  if (w.length !== 1) return null;
  const nur = personen.filter((p) => norm(p.nachname) === w[0]);
  if (nur.length === 1) return nur[0];
  const vor = personen.filter((p) => (norm(p.vorname).split(' ')[0] ?? '') === w[0]);
  return !nur.length && vor.length === 1 ? vor[0] : null;
}

/**
 * Namensliste aus einer Zeile: Trenner Semikolon, sonst Komma. Stehen nur einzelne Wörter mit Komma dazwischen
 * („Laub, Torsten, Müller, Hans“), sind es Paare „Nachname, Vorname“. Zusätze in Klammern bleiben am Namen.
 */
export function namenLesen(s: string): string[] {
  const t = s.replace(/\*\*|__/g, '').trim();
  if (!t || /^[-–—]$|^keine?$/i.test(t)) return [];
  const teile = (t.includes(';') ? t.split(';') : t.split(/,(?![^(]*\))/)).flatMap((x) => x.split(/\s+und\s+|\s+&\s+/)).map((x) => x.trim()).filter(Boolean);
  if (!t.includes(';') && teile.length >= 2 && teile.length % 2 === 0 && teile.every((x) => /^[\p{L}'’-]+$/u.test(x))) {
    const paare: string[] = [];
    for (let i = 0; i < teile.length; i += 2) paare.push(`${teile[i]}, ${teile[i + 1]}`);
    return paare;
  }
  return teile;
}

/** Anzeigeform einer Person: „Vorname Nachname“ */
export const personName = (p: Pick<Person, 'vorname' | 'nachname'>) => `${p.vorname} ${p.nachname}`.replace(/\s+/g, ' ').trim();

/**
 * Verantwortliche immer mit Vornamen: „weiß, kas, laub“ → „Jan Weißing, Christian Kasper, Torsten Laub“.
 * Erst der ganze Text als eine Person („Laub, Torsten“), sonst je Teil (Trenner , ; / & + „und“): voller Name, eindeutiger
 * Nach- oder Vorname, dann eindeutiger Anfang (ab 2 Buchstaben) von Nach- oder Vorname. Was nicht eindeutig ist, bleibt,
 * wie es eingegeben wurde.
 */
export function verantwortlicheAnzeigen(text: string | null | undefined, personen: Person[]): string | null {
  const t = (text ?? '').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  // eine Person, auch als „Nachname, Vorname“ – nur wenn höchstens ein Komma und sonst kein Trenner vorkommt
  const ganz = /^[^,;/&+]+(?:,[^,;/&+]+)?$/.test(t) && !/\s+und\s+/i.test(t) ? personZuordnen(t, personen) : null;
  if (ganz) return personName(ganz);
  const teile = t.split(/\s*[,;/&+]\s*|\s+und\s+/i).map((x) => x.trim()).filter(Boolean);
  const namen = teile.map((x) => {
    const p = personZuordnen(x, personen);
    if (p) return personName(p);
    const w = norm(x);
    if (w.length < 2 || w.includes(' ')) return x;
    const treffer = personen.filter((q) => norm(q.nachname).startsWith(w) || (norm(q.vorname).split(' ')[0] ?? '').startsWith(w));
    // kein Name fängt so an: zwei Buchstaben als Kürzel „Vorname Nachname“ („kn“ = Klaus Neumann)
    const kuerzel = !treffer.length && w.length === 2
      ? personen.filter((q) => (norm(q.vorname)[0] ?? '') === w[0] && (norm(q.nachname)[0] ?? '') === w[1]) : treffer;
    const eindeutig = [...new Map(kuerzel.map((q) => [personName(q), q])).values()];
    return eindeutig.length === 1 ? personName(eindeutig[0]) : x;
  });
  return [...new Set(namen)].join(', ');
}

// ---------------------------------------------------------------- Verlauf eines Themas über mehrere Sitzungen

/** Reihenfolge im Verlauf: Datum der Sitzung, dann Sitzung, dann Punkt */
export function verlaufOrdnung(a: { datum: string; sitzung_id: number; top_id: number }, b: { datum: string; sitzung_id: number; top_id: number }) {
  return a.datum.localeCompare(b.datum) || a.sitzung_id - b.sitzung_id || a.top_id - b.top_id;
}

/**
 * Verlauf aus Sicht eines Punkts: frühere Behandlungen (vorher) und spätere (nachher), jeweils chronologisch;
 * der Punkt selbst und weitere Punkte derselben Sitzung zählen nach ihrer Id.
 */
export function verlaufTeilen<T extends { datum: string; sitzung_id: number; top_id: number }>(liste: T[], hier: { datum: string; sitzung_id: number; top_id: number }) {
  const sortiert = liste.filter((x) => x.top_id !== hier.top_id).sort(verlaufOrdnung);
  return { vorher: sortiert.filter((x) => verlaufOrdnung(x, hier) < 0), nachher: sortiert.filter((x) => verlaufOrdnung(x, hier) > 0) };
}

/** Stichwort für Titelvergleiche (automatische Verkettung gleichnamiger Punkte) */
export const titelSchluessel = (t: string) => t.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();

export const TOP_STATUS_TEXT = { OFFEN: 'offen', ERLEDIGT: 'abgeschlossen', VERTAGT: 'vertagt' } as const;

/** Verlauf in einer Zeile (Protokoll-PDF): „VS 2026/12 vom 21.11.2026 (vertagt); VS 2027/01 vom 09.01.2027 (offen)“ */
export function verlaufKurz(l: { sitzung_nr: string; datum: string; status: keyof typeof TOP_STATUS_TEXT }[]): string {
  const d = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
  return l.map((v) => `${v.sitzung_nr} vom ${d(v.datum)} (${TOP_STATUS_TEXT[v.status]})`).join('; ');
}

// ---------------------------------------------------------------- Generalversammlung

export interface Wahlturnus { wahl_letzte: number; wahl_turnus: number }

/** Wahljahr: im Turnus ab dem Jahr der letzten Wahl (zuletzt 2026, alle 3 Jahre → 2029, 2032 …) */
export function istWahljahr(jahr: number, w: Wahlturnus): boolean {
  const t = Math.max(1, Math.trunc(w.wahl_turnus));
  return (((jahr - w.wahl_letzte) % t) + t) % t === 0;
}

/** nächstes Wahljahr ab `jahr` (dieses Jahr eingeschlossen) */
export function naechstesWahljahr(jahr: number, w: Wahlturnus): number {
  let j = jahr;
  while (!istWahljahr(j, w)) j++;
  return j;
}

export const TOP_NEUWAHLEN = 'Neuwahlen';
export const TOP_EHRUNGEN = 'Ehrungen, Verschiedenes, Wünsche, Anträge';

/** Tagesordnung einer Generalversammlung; „Neuwahlen“ nur im Wahljahr. Außerordentliche: nur Rahmen, Punkte nach Anlass. */
export function gvTagesordnung(art: 'GV' | 'AO_GV', jahr: number, w: Wahlturnus): { titel: string; verantwortlich: string | null }[] {
  const eroeffnung = { titel: 'Begrüßung, Eröffnung und Genehmigung der Tagesordnung', verantwortlich: 'Präsident' };
  if (art === 'AO_GV') return [eroeffnung, { titel: 'Verschiedenes, Wünsche, Anträge', verantwortlich: null }];
  return [
    eroeffnung,
    { titel: 'Bericht des Präsidenten / Vizepräsidenten', verantwortlich: 'Präsident / Vizepräsident' },
    { titel: 'Bericht des Kassenwartes', verantwortlich: 'Kassenwart' },
    { titel: 'Bericht des Kassenprüfers', verantwortlich: 'Kassenprüfer' },
    { titel: 'Bericht des Sportwartes', verantwortlich: 'Sportwart' },
    { titel: 'Bericht des Jugendwartes', verantwortlich: 'Jugendwart' },
    { titel: 'Antrag auf Entlastung des Vorstandes', verantwortlich: null },
    ...(istWahljahr(jahr, w) ? [{ titel: TOP_NEUWAHLEN, verantwortlich: 'Wahlleiter' }] : []),
    { titel: TOP_EHRUNGEN, verantwortlich: 'Präsident' },
  ];
}

/** Tagesordnungspunkt für die Ehrungen (erster, dessen Titel mit „Ehrung“ beginnt) */
export const istEhrungsTop = (titel: string) => /^\s*ehrung/i.test(titel);

/**
 * Zeitraum für die Ehrungsvorschläge: Jubiläen nach der letzten Generalversammlung bis einschließlich dieser.
 * Ohne frühere Generalversammlung im Portal: das Jahr vor dieser (Vortag des Vorjahrestags + 1).
 */
export function ehrungsZeitraum(datum: string, letzteGv: string | null): { von: string; bis: string } {
  if (letzteGv && letzteGv < datum) return { von: tagDanach(letzteGv), bis: datum };
  const vj = Number(datum.slice(0, 4)) - 1;
  const vorjahr = datum.slice(5) === '02-29' ? `${vj}-02-28` : `${vj}${datum.slice(4)}`;
  return { von: tagDanach(vorjahr), bis: datum };
}

function tagDanach(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

export interface EhrungVorschlag { adrnr: string; name: string; mitglnrn: string; jahre: number; datum: string; eintritt: string; geehrt_am: string | null }

const datText = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;

export const EHRUNG_ANFANG = '<!-- Ehrungsvorschlag -->';
export const EHRUNG_ENDE = '<!-- /Ehrungsvorschlag -->';

/** Block mit den zu Ehrenden für den Protokolltext (zwischen Markierungen, damit er sich erneuern lässt) */
export function ehrungsBlock(l: EhrungVorschlag[], z: { von: string; bis: string }): string {
  const kopf = `**Ehrungen – Vereinsjubiläen vom ${datText(z.von)} bis ${datText(z.bis)}:**`;
  const zeilen = l.length
    ? [...l].sort((a, b) => b.jahre - a.jahre || a.name.localeCompare(b.name, 'de')).map((e) => `- ${e.name} – ${e.jahre} Jahre Mitglied (seit ${datText(e.eintritt)})`)
    : ['- keine Vereinsjubiläen in diesem Zeitraum'];
  return [EHRUNG_ANFANG, kopf, '', ...zeilen, EHRUNG_ENDE].join('\n');
}

/** Block im Text ersetzen bzw. vorn einfügen – übriger Protokolltext bleibt */
export function blockEinsetzen(text: string | null | undefined, block: string): string {
  const t = text ?? '';
  const a = t.indexOf(EHRUNG_ANFANG);
  const e = t.indexOf(EHRUNG_ENDE);
  if (a >= 0 && e > a) return `${t.slice(0, a)}${block}${t.slice(e + EHRUNG_ENDE.length)}`;
  return t.trim() ? `${block}\n\n${t}` : block;
}

const WOCHENTAG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
export const wochentag = (iso: string) => WOCHENTAG[new Date(`${iso}T12:00:00Z`).getUTCDay()];

/** Vorschlag für Betreff und Text der Einladung (Platzhalter {Anrede}, {Verein} setzt das Rundschreiben je Empfänger ein) */
export function einladungVorschlag(s: { art: Art; datum: string; beginn: string | null; ort: string | null; titel: string; online_link?: string | null }, tops: string[]): { betreff: string; text: string } {
  const gv = istGv(s.art);
  const was = ART_TEXT[s.art];
  const wann = `${wochentag(s.datum)}, ${datText(s.datum)}${s.beginn ? `, ${s.beginn} Uhr` : ''}`;
  const zeilen = [
    '{Anrede},',
    '',
    gv ? `hiermit laden wir dich herzlich zur ${s.art === 'AO_GV' ? 'außerordentlichen' : 'ordentlichen'} Generalversammlung des {Verein} ein.`
      : `hiermit lade ich dich herzlich zur ${was} ein.`,
    '',
    `Termin: ${wann}`,
    ...(s.ort ? [`Ort: ${s.ort}`] : []),
    ...(s.online_link ? [`Online teilnehmen: ${s.online_link}`] : []),
    '',
    'Tagesordnung:',
    ...tops.map((t, i) => `${i + 1}. ${t}`),
    '',
    ...(gv ? ['Anträge zur Generalversammlung bitten wir rechtzeitig vor der Versammlung schriftlich beim Vorstand einzureichen.', '', 'Mit sportlichen Grüßen', 'Der Vorstand']
      : ['Viele Grüße']),
  ];
  return { betreff: `Einladung: ${gv ? was : s.titel} am ${datText(s.datum)}`, text: zeilen.join('\n') };
}

/** Prüft den Versandzeitpunkt der Einladung: Warnung, wenn die Einladungsfrist vor einer Generalversammlung unterschritten wird */
export function fristHinweis(art: Art, datum: string, versand: string, fristTage: number): string | null {
  if (!istGv(art) || fristTage <= 0) return null;
  const tage = Math.round((Date.parse(`${datum}T12:00:00Z`) - Date.parse(`${versand.slice(0, 10)}T12:00:00Z`)) / 86_400_000);
  return tage < fristTage
    ? `Zwischen Versand (${datText(versand.slice(0, 10))}) und Versammlung liegen nur ${tage} Tag${tage === 1 ? '' : 'e'} – die Einladungsfrist beträgt ${fristTage} Tage (Einstellungen).`
    : null;
}

/**
 * Kennzahlen der Übersicht (Kacheln) – unabhängig von Suche und Jahresfilter der Liste: nächste Sitzung (ab heute, nicht
 * freigegeben), Protokolle im Entwurf, offene Aufgaben aus Protokollen; nur die Beschlüsse zählen im gewählten Jahr.
 */
export interface KennzahlSitzung { id: number; datum: string; status: Status; beschluesse: number; aufgaben_offen: number }
export function kennzahlenUebersicht<T extends KennzahlSitzung>(alle: T[], f: { heute: string; jahr?: number | null }) {
  const naechste = alle.filter((s) => s.datum >= f.heute && s.status !== 'FREIGEGEBEN')
    .sort((a, b) => a.datum.localeCompare(b.datum) || a.id - b.id)[0] ?? null;
  return {
    naechste,
    entwurf: alle.filter((s) => s.status === 'ENTWURF').length,
    aufgaben_offen: alle.reduce((n, s) => n + s.aufgaben_offen, 0),
    beschluesse: alle.filter((s) => !f.jahr || Number(s.datum.slice(0, 4)) === f.jahr).reduce((n, s) => n + s.beschluesse, 0),
  };
}
