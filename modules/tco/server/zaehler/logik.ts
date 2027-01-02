/**
 * Zählerstände (Bereich Instandhaltung): reine Rechenregeln ohne Datenbank – Verbrauch, Verteilung auf Monate/Jahre,
 * Kennzahlen, Plausibilitätsprüfung einer Ablesung sowie CSV lesen und schreiben. Getestet in server/test/tco_zaehler.test.ts.
 *
 * Grundsätze:
 *  - Ein Stand gilt zu Beginn seines Tages. Der Abschnitt zwischen zwei aufeinanderfolgenden Ständen deckt also die Tage
 *    [Datum a, Datum b) ab – Ablesungen jeweils am Monatsersten ergeben genau den Monatsverbrauch.
 *  - Verbrauch eines Abschnitts = (b − a) × Faktor. Ist b ein EINBAU (Zählerwechsel), beginnt ein neuer Zähler: kein Verbrauch.
 *    Ist b kleiner als a und die Stellenzahl des Zählwerks bekannt, wird ein Überlauf (999999 → 000000) angenommen, wenn
 *    der übergelaufene Verbrauch höchstens ein Zehntel des Zählbereichs ausmacht.
 *  - Für Monate/Jahre wird jeder Abschnitt gleichmäßig auf seine Tage verteilt (lineare Interpolation). Perioden ohne
 *    Abdeckung durch einen Abschnitt haben keinen Wert (null), teilweise abgedeckte den anteiligen.
 *  - Der Stichtag wird immer übergeben (nicht „heute“ im Code) – so sind Kennzahlen und Prüfung testbar.
 */
import type { Kennzahlen, ZaehlerStamm } from '../../web/zaehler/typen.js';
import { abschnitte, datumGueltig, imFenster, tagesdurchschnitt, isoAus, plusTage, r2, r3, sortieren, tagNr, zahlDe, type Abschnitt, type StandArt, type Stand, type ZaehlerRechnen } from '../../../../server/src/zaehlerstand.js';

// Verbrauch, Überlauf, Ø je Tag und Plausibilitätsprüfung gelten für alle Zähler-Apps (server/src/zaehlerstand.ts)
export * from '../../../../server/src/zaehlerstand.js';

const TAG = 86_400_000;
const dat = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;

export const MEDIEN_KEYS = ['STROM', 'GAS', 'WASSER', 'WAERME', 'PV', 'OEL', 'SONSTIGES'] as const;

// ---------------------------------------------------------------- Verteilung auf Perioden

export type Raster = 'monat' | 'jahr';
const periodeVon = (nr: number, raster: Raster) => (raster === 'jahr' ? isoAus(nr).slice(0, 4) : isoAus(nr).slice(0, 7));
/** erster Tag der nächsten Periode nach dem Tag nr */
function naechstePeriode(nr: number, raster: Raster): number {
  const d = isoAus(nr);
  const j = +d.slice(0, 4), m = +d.slice(5, 7);
  return raster === 'jahr' ? Math.round(Date.UTC(j + 1, 0, 1) / TAG) : Math.round(Date.UTC(j, m, 1) / TAG);
}

/**
 * Verbrauch je Periode (YYYY-MM bzw. YYYY): jeder Abschnitt gleichmäßig auf seine Tage [von, bis) verteilt. Ein Abschnitt
 * ohne Tage (zwei Stände am selben Tag) zählt ganz zu diesem Tag. In der Map stehen nur abgedeckte Perioden.
 */
export function verteilen(ab: Abschnitt[], raster: Raster): Map<string, number> {
  const out = new Map<string, number>();
  const add = (p: string, v: number) => out.set(p, (out.get(p) ?? 0) + v);
  for (const a of ab) {
    if (a.verbrauch == null) continue;
    const s = tagNr(a.von.datum), e = tagNr(a.bis.datum);
    if (e <= s) { add(periodeVon(s, raster), a.verbrauch); continue; }
    const jeTag = a.verbrauch / (e - s);
    for (let cur = s; cur < e;) {
      const ende = Math.min(naechstePeriode(cur, raster), e);
      add(periodeVon(cur, raster), jeTag * (ende - cur));
      cur = ende;
    }
  }
  for (const [k, v] of out) out.set(k, r3(v));
  return out;
}

/** Perioden von … bis (einschließlich): YYYY-MM bzw. YYYY */
export function perioden(von: string, bis: string, raster: Raster): string[] {
  const out: string[] = [];
  if (raster === 'jahr') {
    for (let j = +von.slice(0, 4); j <= +bis.slice(0, 4); j++) out.push(String(j));
    return out;
  }
  let j = +von.slice(0, 4), m = +von.slice(5, 7);
  const ende = +bis.slice(0, 4) * 12 + +bis.slice(5, 7);
  while (j * 12 + m <= ende) {
    out.push(`${j}-${String(m).padStart(2, '0')}`);
    if (++m > 12) { m = 1; j++; }
  }
  return out;
}

/** Verbrauch je Periode als Reihe (null = keine Daten) */
export function reihe(staende: Stand[], z: ZaehlerRechnen, liste: string[], raster: Raster): (number | null)[] {
  const v = verteilen(abschnitte(staende, z), raster);
  return liste.map((p) => (v.has(p) ? v.get(p)! : null));
}


// ---------------------------------------------------------------- Kennzahlen

type ZaehlerKennzahlen = Pick<ZaehlerStamm, 'faktor' | 'stellen' | 'intervall_tage' | 'arbeitspreis' | 'grundpreis_monat' | 'jahresziel' | 'aktiv'>;

/**
 * Kennzahlen eines Zählers zum Stichtag (YYYY-MM-DD). `o.prognose` = Hochrechnung nach Saison (vertraege.ts), sonst Ist + Ø je Tag;
 * `o.kosten` = Kosten aus den Versorgungsverträgen, sonst Preise der Stammdaten.
 */
export function kennzahlen(z: ZaehlerKennzahlen, staende: Stand[], stichtag: string, o: { prognose?: number | null; kosten?: (prognose: number) => number | null } = {}): Kennzahlen {
  const s = sortieren(staende);
  const letzte = s.length ? s[s.length - 1] : null;
  const faelligAm = letzte && z.intervall_tage ? plusTage(letzte.datum, z.intervall_tage) : null;
  const ab = abschnitte(s, z);
  const td = tagesdurchschnitt(s, z);
  const jahr = +stichtag.slice(0, 4);
  const jahrAnfang = tagNr(`${jahr}-01-01`), jahrEnde = tagNr(`${jahr + 1}-01-01`);
  const lfd = imFenster(ab, jahrAnfang, jahrEnde);
  const vj = imFenster(ab, tagNr(`${jahr - 1}-01-01`), jahrAnfang);
  const verbrauchJahr = lfd.abgedeckt ? r3(lfd.summe) : null;
  const verbrauchVorjahr = vj.abgedeckt ? r3(vj.summe) : null;

  // Hochrechnung: Ist bis zur letzten Ablesung + Ø je Tag × verbleibende Tage bis 31.12.
  let prognoseJahr: number | null = o.prognose == null ? null : r3(o.prognose);
  if (prognoseJahr == null && td != null && letzte) {
    const ab0 = Math.min(Math.max(tagNr(letzte.datum), jahrAnfang), jahrEnde);
    prognoseJahr = r3((verbrauchJahr ?? 0) + td * (jahrEnde - ab0));
  }
  const ohnePreis = z.arbeitspreis == null && z.grundpreis_monat == null;
  const kostenPrognoseJahr = o.kosten && prognoseJahr != null ? o.kosten(prognoseJahr) : ohnePreis || prognoseJahr == null ? null : r2((z.arbeitspreis ?? 0) * prognoseJahr + 12 * (z.grundpreis_monat ?? 0));
  const veraenderungProzent = prognoseJahr != null && verbrauchVorjahr ? Math.round(((prognoseJahr - verbrauchVorjahr) / verbrauchVorjahr) * 1000) / 10 : null;
  return {
    letzteAblesung: letzte ? { datum: letzte.datum, stand: letzte.stand } : null,
    faelligAm,
    ueberfaellig: !!(z.aktiv && faelligAm && faelligAm < stichtag),
    tagesdurchschnitt: td,
    verbrauchJahr, verbrauchVorjahr, prognoseJahr, kostenPrognoseJahr, veraenderungProzent,
    zielUeberschritten: z.jahresziel != null && prognoseJahr != null && prognoseJahr > z.jahresziel,
  };
}

/** Monatsverbrauch der letzten 12 vollen Monate vor dem Monat des Stichtags (ältester zuerst; ohne Daten 0) */
export function verlauf12(staende: Stand[], z: ZaehlerRechnen, stichtag: string): number[] {
  const bis = isoAus(tagNr(`${stichtag.slice(0, 7)}-01`) - 1).slice(0, 7);
  const j = +bis.slice(0, 4), m = +bis.slice(5, 7);
  const von = m === 12 ? `${j}-01` : `${j - 1}-${String(m + 1).padStart(2, '0')}`;
  return reihe(staende, z, perioden(von, bis, 'monat'), 'monat').map((v) => v ?? 0);
}

/** Monatsverbrauch je Kalenderjahr – bis zu 5 Jahre mit Daten, neuestes zuletzt */
export function jahresvergleich(staende: Stand[], z: ZaehlerRechnen, anzahl = 5): { jahr: number; monate: (number | null)[]; summe: number }[] {
  const v = verteilen(abschnitte(staende, z), 'monat');
  const jahre = [...new Set([...v.keys()].map((k) => +k.slice(0, 4)))].sort((a, b) => a - b).slice(-anzahl);
  return jahre.map((jahr) => {
    const monate = Array.from({ length: 12 }, (_, i) => v.get(`${jahr}-${String(i + 1).padStart(2, '0')}`) ?? null);
    return { jahr, monate, summe: r3(monate.reduce<number>((n, x) => n + (x ?? 0), 0)) };
  });
}

// ---------------------------------------------------------------- CSV

export interface CsvZeile { zeile: number; zaehler: string; datum: string; stand: number; art: StandArt; notiz: string | null; fehler: string | null }

/** eine CSV-Zeile in Felder zerlegen (Anführungszeichen, verdoppelte Anführungszeichen) */
function felder(zeile: string, trenner: string): string[] {
  const out: string[] = [];
  let f = '', q = false;
  for (let i = 0; i < zeile.length; i++) {
    const c = zeile[i];
    if (q) {
      if (c === '"' && zeile[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c;
    } else if (c === '"') q = true;
    else if (c === trenner) { out.push(f); f = ''; } else f += c;
  }
  out.push(f);
  return out.map((x) => x.trim());
}

/** Datum TT.MM.JJJJ (auch T.M.JJJJ) oder JJJJ-MM-TT → JJJJ-MM-TT; null, wenn ungültig */
export function datumLesen(t: string): string | null {
  let iso: string | null = null;
  const de = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(t.trim());
  if (de) iso = `${de[3]}-${de[2].padStart(2, '0')}-${de[1].padStart(2, '0')}`;
  else if (/^\d{4}-\d{2}-\d{2}$/.test(t.trim())) iso = t.trim();
  return iso && datumGueltig(iso) ? iso : null;
}

/** Zahl lesen: mit Komma deutsch (Punkte = Tausender), sonst mit Dezimalpunkt; null, wenn keine Zahl */
export function zahlLesen(t: string): number | null {
  let s = t.trim().replace(/\s/g, '');
  if (!s) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  return Number(s);
}

const ART_TEXTE: Record<string, StandArt> = {
  '': 'ABLESUNG', ABLESUNG: 'ABLESUNG', A: 'ABLESUNG', SCHAETZUNG: 'SCHAETZUNG', 'SCHÄTZUNG': 'SCHAETZUNG', S: 'SCHAETZUNG',
  AUSBAU: 'AUSBAU', EINBAU: 'EINBAU',
};
export const ART_TEXT: Record<StandArt, string> = { ABLESUNG: 'Ablesung', SCHAETZUNG: 'Schätzung', AUSBAU: 'Ausbau', EINBAU: 'Einbau' };

/**
 * CSV-Import lesen: Trenner „;“ oder „,“ (nach der ersten Zeile), Kopfzeile mit den Spalten Zähler ; Datum ; Stand ;
 * Art (optional) ; Notiz (optional) – Spalten werden über die Kopfzeile erkannt, ohne Kopfzeile gilt diese Reihenfolge.
 * Zähler = Nummer, Zählernummer oder Bezeichnung (aufgelöst in den Routen).
 */
export function csvLesen(text: string): CsvZeile[] {
  const saetze = csvSaetze(text.replace(/^\uFEFF/, ''));
  const erste = saetze.find((z) => z.text.trim())?.text ?? '';
  const anzahl = (c: string) => erste.split(c).length - 1;
  const trenner = anzahl('\t') > 0 ? '\t' : anzahl(';') > 0 && anzahl(';') >= anzahl(',') ? ';' : anzahl(',') > 0 ? ',' : ';';
  let spalten = { zaehler: 0, datum: 1, stand: 2, art: 3, notiz: 4 };
  const out: CsvZeile[] = [];
  let erstGelesen = false;
  saetze.forEach(({ text: roh, zeile }) => {
    if (!roh.trim()) return;
    const f = felder(roh, trenner);
    if (!erstGelesen) {
      erstGelesen = true;
      // Kopfzeile: Spalten über ihre Namen erkennen (Umlaute als ae/oe/ue)
      const namen = f.map((x) => x.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z]/g, ''));
      const exakt = (...n: string[]) => namen.findIndex((x) => n.includes(x));
      if (exakt('datum') >= 0 && exakt('stand', 'zaehlerstand') >= 0) {
        spalten = {
          zaehler: Math.max(0, exakt('zaehler', 'nummer', 'zaehlernummer', 'bezeichnung')), datum: exakt('datum'),
          stand: exakt('stand', 'zaehlerstand'), art: exakt('art'), notiz: exakt('notiz', 'bemerkung'),
        };
        return;
      }
      // Kopfzeile mit anderen Namen (keine Ziffer im Datum, kein Stand): überspringen; Reihenfolge Zähler ; Datum ; Stand ; Art ; Notiz
      if (!/\d/.test(f[1] ?? '') && zahlLesen(f[2] ?? '') == null) return;
    }
    const zaehler = f[spalten.zaehler] ?? '';
    const datumRoh = f[spalten.datum] ?? '';
    const datum = datumLesen(datumRoh);
    const stand = zahlLesen(f[spalten.stand] ?? '');
    const artRoh = spalten.art >= 0 ? (f[spalten.art] ?? '').toUpperCase() : '';
    const art = ART_TEXTE[artRoh];
    const notiz = spalten.notiz >= 0 ? (f[spalten.notiz] ?? '').slice(0, 500) || null : null;
    const fehler = !zaehler ? 'Zähler fehlt.'
      : !datum ? `Datum „${datumRoh}“ ungültig (TT.MM.JJJJ oder JJJJ-MM-TT).`
      : stand == null || stand < 0 ? `Stand „${f[spalten.stand] ?? ''}“ ist keine Zahl ab 0.`
      : !art ? `Art „${f[spalten.art]}“ unbekannt (Ablesung, Schätzung, Ausbau, Einbau).` : null;
    out.push({ zeile, zaehler, datum: datum ?? datumRoh, stand: stand ?? 0, art: art ?? 'ABLESUNG', notiz, fehler });
  });
  return out;
}

/** CSV in Datensätze teilen: Zeilenumbrüche innerhalb von Anführungszeichen gehören zum Feld (mehrzeilige Notiz); zeile = Zeilennummer des Satzanfangs */
function csvSaetze(text: string): { text: string; zeile: number }[] {
  const out: { text: string; zeile: number }[] = [];
  let akt = '', start = 1, nr = 1, inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') inQ = !inQ;
    if (!inQ && (c === '\n' || (c === '\r' && text[i + 1] === '\n'))) {
      if (c === '\r') i++;
      out.push({ text: akt, zeile: start });
      akt = ''; nr++; start = nr;
      continue;
    }
    if (c === '\n') nr++;
    akt += c;
  }
  if (akt) out.push({ text: akt, zeile: start });
  return out;
}

/** CSV-Feld: in Anführungszeichen, wenn nötig */
const feld = (v: string) => (/[;"\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

export interface CsvExportZeile {
  nummer: string; bezeichnung: string; zaehlernummer: string | null; medium: string; einheit: string;
  datum: string; stand: number; art: StandArt; verbrauch: number | null; notiz: string | null;
}
/** CSV-Export der Stände: Semikolon, deutsches Zahlenformat, TT.MM.JJJJ, UTF-8 mit BOM – wieder einlesbar (Spalten Zähler, Datum, Stand, Art, Notiz) */
export function csvSchreiben(zeilen: CsvExportZeile[]): string {
  const kopf = ['Zähler', 'Bezeichnung', 'Zählernummer', 'Medium', 'Einheit', 'Datum', 'Stand', 'Art', 'Verbrauch', 'Notiz'];
  const daten = zeilen.map((z) => [
    z.nummer, z.bezeichnung, z.zaehlernummer ?? '', z.medium, z.einheit, dat(z.datum), zahlDe(z.stand), ART_TEXT[z.art],
    z.verbrauch == null ? '' : zahlDe(z.verbrauch), z.notiz ?? '',
  ].map(feld).join(';'));
  return `\uFEFF${[kopf.join(';'), ...daten].join('\r\n')}\r\n`;
}
