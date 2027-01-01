import { BusinessError } from '../../../../server/src/errors.js';
import { csvParse, dekodieren } from '../../../../server/src/lib/sapcsv.js';
import type { Db } from '../verein.js';
import { addTage, eur, runden } from '../format.js';
import { kontenLesen, kontostand, offeneRechnungen } from './daten.js';
import type { Position } from './buchen.js';
import { laufZuZahlung, offeneLaeufe, type OffenerLauf } from '../soll/logik.js';
import { merkpostenFinden, merkpostenLesen } from '../zahlungslauf/offene-rechnungen.js';
import { abgleichen, namensTeile, rechnungsNummern, type VorhandeneBuchung } from './abgleich.js';
import { lsKonfigLesen, rueckKandidaten, rueckPositionen, rueckZuUmsatz } from '../halle/lastschrift.js';
import { ERLOES_STANDARD, positionenLesen, rechnungAufteilung, zahlungAufteilen } from '../halle/daten.js';
import { kontierungsVorschlag, vorbelegung } from './vorbelegung.js';
import { sumupErsatz, sumupVorbelegung } from './sumup-auszahlung.js';
import { sicherPruefen } from './sicher.js';
import { umsatzSchluessel } from './entwurf.js';
import { kfKonto } from './kontenfindung-werte.js';
import { trefferAuffaellig, type Quelle } from './treffer.js';
import { offenePostenLesen, postenZumBetrag, zahlerIban, zahlerLesen, zahlerText } from './zahler.js';
import { betragLesen as betrag } from '../../../../server/src/zahlen.js';
import { bankformat, camtLesen, mt940Lesen, zusammenfuehren, type Kontoauszug } from '../../../../server/src/lib/kontoauszug.js';
import { entpacken, istZip } from '../../../../server/src/lib/zip.js';

/** Bankimport (BANK_FILE_READ, BANK_MATCH_EXISTING, BANK_PROPOSE_ACCOUNTS, BANK_PROPOSE_DOCS) */

export interface BankUmsatz {
  id: number;
  datum: string;
  valuta: string | null;
  name: string;
  zweck: string;
  buchungstext: string;
  betrag: number;
  saldo: number | null;
  status: 'neu' | 'gebucht';
  statusText: string;
  /** Vorbelegung */
  positionen: Position[];
  herkunft: string;            // Herkunft der Vorbelegung
  art: 'regel' | 'historie' | 'keine';
  belegVorschlag: { doks: number[]; text: string } | null;
  buchungsText: string;        // Text der Buchung („Name Verwendungszweck“)
  laufid: string | null;       // Sollstellung (Sammelgutschrift)
  /** Rücklastschrift einer Hallen-Lastschrift: Positionen kommen beim Buchen aus dem Lauf */
  rueck: { laufid: string; e2e: string; rechnungen: string[]; gebuehr: number; aufRechnung: number } | null;
  /** IBAN des Zahlungsbeteiligten (normalisiert, nur gültige) – wird an der Buchung gespeichert (#813) */
  zahlerIban: string | null;
  /** über die IBAN erkannter Zahler (Mitglied bzw. Hallennutzer) */
  zahler: { adrnr: string; name: string } | null;
  /** Hinweis zum erkannten Zahler mit seinen offenen Posten */
  zahlerText: string | null;
  /** Quelle des Kontierungsvorschlags (Schlüssel, siehe treffer.ts) – für die Trefferqualität (#815) */
  quelle: Quelle | null;
  /** eindeutiger Zahlungseingang zu offenen Hallenrechnungen – darf ohne Nachsehen gebucht werden (fi/sicher.ts) */
  sicher: boolean;
  /** warum sicher bzw. warum nicht (nur bei erkannten Hallenrechnungen) */
  sicherGrund: string | null;
  /** Schlüssel des Umsatzes (fi/entwurf.ts): derselbe Umsatz wird nur einmal gebucht */
  schluessel?: string;
  /** offene Zeile eines abgelegten Kontoauszugs (fi/auszug-buchen.ts): wird beim Buchen mit ihr verknüpft */
  auszug?: AuszugBezug;
}
export interface AuszugBezug {
  id: number; pos: number;
  /** passt vielleicht zu einer vorhandenen Buchung – nie ohne Nachsehen buchen */
  hinweis: string | null;
  /** Entgelt der Bank: bisheriges Gegenkonto solcher Entgelte */
  entgeltKonto: string | null;
}

export interface BankDatei {
  konto: string;
  info: string;
  iban: string | null;
  von: string;
  bis: string;
  endsaldo: number | null;
  saldoFi: number;              // Kontostand lt. FI zum letzten Buchungstag (ohne neue Umsätze)
  umsaetze: BankUmsatz[];
  hinweise: string[];
  laeufe: OffenerLauf[];       // offene Sollstellungen zur manuellen Zuordnung
}

const DATUM = /^(\d{2})\.(\d{2})\.(\d{4})$/;
const datum = (s: string) => {
  const m = DATUM.exec(s.trim());
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
};
export function betragLesen(s: string): number {
  const n = betrag(s);   // gemeinsame Regel (server/src/zahlen.ts)
  return n === null || Number.isNaN(n) ? 0 : n;
}

/** „Name Verwendungszweck“ ohne technische SEPA-Anhänge (BANK_SHORT_TEXT) */
export function kurzText(name: string, zweck: string, max = 60): string {
  const z = zweck.replace(/\b(EREF|MREF|CRED|KREF|ABWA|ABWE|IBAN|BIC|SVWZ|PURP)[:+].*$/i, '').replace(/\s+/g, ' ').trim();
  const t = [name.trim(), z].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max) : t;
}

/** Schlüssel für Muster (Historie, Belegvorschlag): Name max. 25 Zeichen bzw. ohne Namen die ersten 14 des Zwecks */
function musterSchluessel(name: string, zweck: string): string {
  const k = (name.trim() ? name.trim().slice(0, 25) : zweck.trim().slice(0, 14)).toUpperCase();
  return k.length >= 3 ? k : '';
}

interface HistorieZeile { internenr: string; text: string; gkonto: string | null; datum: string; betrag: number; zahler_iban: string | null }
/** Kontoauszug: Name und Zweck stehen in einem Text – es zählt der längste gemeinsame Anfang aus ganzen Wörtern (mindestens zwei, ab 8 Zeichen) */
export function auszugHistorie<H extends { text: string; gkonto: string | null; betrag: number }>(historie: H[], x: { name: string; betrag: number }): H[] {
  const worte = x.name.toUpperCase().split(/\s+/).filter(Boolean);
  const kand = historie.filter((h) => h.gkonto && Math.sign(h.betrag) === Math.sign(x.betrag));
  for (let n = Math.min(worte.length, 6); n >= Math.min(2, worte.length); n--) {
    const anfang = worte.slice(0, n).join(' ');
    if (anfang.length < 8) break;
    const t = kand.filter((h) => h.text === anfang || h.text.startsWith(`${anfang} `));
    if (t.length) return t;
  }
  return [];
}

/** Paperless-Dokument einer Hallenrechnung (rgkopf.doknr, ggf. mit führenden Nullen) */
export function rechnungsDok(doknr: unknown): number | null {
  const t = String(doknr ?? '').trim();
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  return n > 0 ? n : null;
}

/**
 * Offene Hallenrechnung zu einer Gutschrift ohne Rechnungsnummer im Text (RGNR_BY_AMOUNT):
 * offener Betrag = Gutschrift. Gibt es mehrere, gewinnt die einzige, deren Kunde zum Namen des Zahlers passt;
 * sonst kein Vorschlag.
 */
export function rechnungAmBetrag<R extends { rgnr_txt: string; kunde: string; offen: number }>(offene: R[], betrag: number, name: string): (R & { name: boolean }) | null {
  const kand = offene.filter((r) => runden(r.offen) === runden(betrag));
  if (!kand.length) return null;
  const zahler = new Set(namensTeile(name));
  const mitName = kand.filter((r) => { const t = namensTeile(r.kunde); return t.length > 0 && t.every((x) => zahler.has(x)); });
  if (mitName.length === 1) return { ...mitName[0], name: true };
  if (kand.length === 1) return { ...kand[0], name: false };
  return null;
}

/** gelesene Bankdatei: Umsätze ohne Ergebnis des Abgleichs */
export type DateiUmsatz = Omit<BankUmsatz, 'status' | 'statusText' | 'positionen' | 'herkunft' | 'art' | 'belegVorschlag' | 'buchungsText' | 'laufid' | 'rueck' | 'zahler' | 'zahlerText' | 'quelle' | 'sicher' | 'sicherGrund'>;
export interface GeleseneDatei {
  umsaetze: DateiUmsatz[];
  iban: string | null;
  info: string;
  /** offene Zeilen abgelegter Kontoauszüge: schon mit den Buchungen abgeglichen, jede mit eigenem Schlüssel; Stand = Ende des letzten Auszugs */
  auszugBis?: string;
  /** Schlusssaldo laut Bank (camt/MT940); null = aus „Saldo nach Buchung“ der CSV-Datei */
  endsaldo: number | null;
  hinweise: string[];
}

/** Kontoauszug (camt/MT940, auch aus FinTS) in die Zeilen des Bankimports übernehmen */
export function auszugUebernehmen(k: Kontoauszug, format = k.format === 'CAMT' ? 'camt' : 'MT940'): GeleseneDatei {
  if (!k.umsaetze.length) throw new BusinessError(`In der ${format}-Datei wurden keine gebuchten Umsätze erkannt.`);
  let id = 0;
  return {
    umsaetze: k.umsaetze.map((u) => ({
      id: ++id, datum: u.datum, valuta: u.valuta, name: u.name, zweck: u.zweck, buchungstext: u.buchungstext.toUpperCase(),
      betrag: u.betrag, saldo: null, zahlerIban: zahlerIban(u.iban),
    })),
    iban: k.iban, info: k.info, endsaldo: k.endsaldo,
    hinweise: k.vorgemerkt ? [`${k.vorgemerkt} vorgemerkte Umsätze sind noch nicht gebucht und wurden nicht übernommen.`] : [],
  };
}

/**
 * Bankdatei lesen (IF-09): CSV-Umsatzexport, camt.052/.053 (XML, auch mehrere Dateien als ZIP) oder MT940. Das Format
 * wird am Inhalt erkannt.
 */
export function bankDateiLesen(buf: Buffer): GeleseneDatei {
  if (istZip(buf)) {
    const dateien = entpacken(buf).filter((d) => d.inhalt.length && !d.name.endsWith('/'));
    if (!dateien.length) throw new BusinessError('Das ZIP-Archiv ist leer.');
    const teile = dateien.map((d) => {
      const t = d.inhalt.toString('utf8');
      const f = bankformat(t);
      if (f === 'CSV') throw new BusinessError(`${d.name}: Im ZIP-Archiv werden nur camt- und MT940-Dateien gelesen.`);
      return f === 'CAMT' ? camtLesen(t) : mt940Lesen(d.inhalt.toString('latin1'));
    });
    return auszugUebernehmen(fehlerText(() => zusammenfuehren(teile)));
  }
  const roh = buf.toString('utf8');
  const f = bankformat(roh);
  if (f === 'CAMT') return auszugUebernehmen(fehlerText(() => camtLesen(roh)));
  if (f === 'MT940') return auszugUebernehmen(fehlerText(() => mt940Lesen(dekodieren(buf))));
  return csvLesen(buf);
}

/** Fehler der Leser als fachliche Meldung */
function fehlerText<T>(f: () => T): T {
  try { return f(); } catch (e) { throw e instanceof BusinessError ? e : new BusinessError((e as Error).message); }
}

/** CSV-Umsatzexport der Bank lesen (Spalten wie im Export der Volksbank) */
function csvLesen(buf: Buffer): GeleseneDatei {
  const text = dekodieren(buf).replace(/^sep=.\r?\n/i, '');
  const rows = csvParse(text, ';');
  if (!rows.length) throw new BusinessError('Die Datei enthält keine Umsätze.');
  const kopf = rows[0].map((h) => h.trim().toLowerCase());
  const sp = (n: string) => kopf.indexOf(n.toLowerCase());
  const c = {
    tag: sp('Buchungstag'), valuta: sp('Valutadatum'), name: sp('Name Zahlungsbeteiligter'), iban: sp('IBAN Zahlungsbeteiligter'),
    text: sp('Buchungstext'), zweck: sp('Verwendungszweck'), betrag: sp('Betrag'), saldo: sp('Saldo nach Buchung'),
    kto: sp('Bezeichnung Auftragskonto'), ktoIban: sp('IBAN Auftragskonto'), bank: sp('Bankname Auftragskonto'),
  };
  if (c.tag < 0 || c.zweck < 0 || c.betrag < 0) {
    throw new BusinessError(`Keine Bankdatei: Spalten Buchungstag/Verwendungszweck/Betrag nicht gefunden. Erste Zeile: "${rows[0].join(';').slice(0, 120)}"`);
  }
  const f = (r: string[], i: number) => (i >= 0 ? (r[i] ?? '').replace(/\s*\n\s*/g, ' ').trim() : '');
  const umsaetze: DateiUmsatz[] = [];
  let id = 0;
  for (const r of rows.slice(1)) {
    const d = datum(f(r, c.tag));
    if (!d) continue;
    umsaetze.push({
      id: ++id, datum: d, valuta: datum(f(r, c.valuta)), name: f(r, c.name), zweck: f(r, c.zweck),
      buchungstext: f(r, c.text).toUpperCase(), betrag: betragLesen(f(r, c.betrag)),
      saldo: c.saldo >= 0 && f(r, c.saldo) ? betragLesen(f(r, c.saldo)) : null,
      zahlerIban: zahlerIban(f(r, c.iban)),
    });
  }
  if (!umsaetze.length) throw new BusinessError('In der Datei wurden keine Umsätze erkannt.');
  const erste = rows[1] ?? [];
  const iban = f(erste, c.ktoIban).replace(/\s/g, '').toUpperCase() || null;
  const info = [f(erste, c.kto), iban, f(erste, c.bank)].filter(Boolean).join(' · ');
  return { umsaetze, iban, info, endsaldo: null, hinweise: [] };
}

/** Endsaldo des letzten Buchungstags über die Kette „Saldo nach Buchung“ */
function endsaldo(u: { datum: string; betrag: number; saldo: number | null }[], bis: string): number | null {
  const tag = u.filter((x) => x.datum === bis && x.saldo !== null);
  if (!tag.length) return u.find((x) => x.saldo !== null)?.saldo ?? null;
  const vorher = new Set(tag.map((x) => runden(x.saldo! - x.betrag)));
  const letzte = tag.filter((x) => !vorher.has(runden(x.saldo!)) || tag.length === 1);
  return (letzte[0] ?? tag[0]).saldo;
}

/**
 * Dauerbelege (Vertrag, Versicherungsschein …): Paperless-Dokumente, die an mindestens zwei gültigen Vorbuchungen des
 * Musters hängen – in mindestens zwei verschiedenen Monaten und zuletzt innerhalb von 13 Monaten vor dem Umsatz.
 * Stornierte Buchungen zählen nicht (wie beim Abgleich „bereits gebucht“). So gilt ein Monatsnachweis, der storniert und
 * neu gebucht oder im selben Monat auf zwei Buchungen verteilt wurde, nicht als Dauerbeleg, und alte Belege fallen heraus.
 */
export async function dauerbelege(db: Db, konto: string, internenr: string[], datum: string): Promise<{ dok: number; n: number }[]> {
  if (!internenr.length) return [];
  return (await db`
    select ltrim(m.doknr, '0')::int as dok, count(distinct m.internenr)::int as n
      from tco.fipapermap m
      join tco.fibuchungen b on b.internenr = m.internenr and b.konto = ${konto} and b.posnr = 0
     where m.internenr = any(${internenr}) and ltrim(m.doknr, '0') ~ '^[0-9]+$'
       -- ein Kontoauszug belegt die Gebühren seines Monats, nicht die der nächsten
       and not exists (select 1 from tco.bank_auszug a where a.doc_id::text = ltrim(m.doknr, '0'))
       and b.storno_zu is null
       and not exists (select 1 from tco.fibuchungen s where s.storno_zu = b.internenr)
     group by 1
    having count(distinct m.internenr) >= 2
       and count(distinct date_trunc('month', b.datum)) >= 2
       and max(b.datum) >= ${addTage(datum, -396)}::date
     order by n desc, dok`) as unknown as { dok: number; n: number }[];
}

/**
 * Datei verarbeiten: Abgleich mit vorhandenen Buchungen, Vorbelegung, Belegvorschlag.
 * `offeneBelege`: nicht zugeordnete Paperless-Belege (für den Vorschlag „offener Beleg mit gleichem Betrag“).
 */
export async function bankAbgleich(db: Db, konto: string, quelle: Buffer | GeleseneDatei,
  offeneBelege: { id: number; datum: string | null; betrag: number | null }[]): Promise<BankDatei> {
  const d = Buffer.isBuffer(quelle) ? bankDateiLesen(quelle) : quelle;
  const laeufe = await offeneLaeufe(db);
  const hinweise: string[] = [...d.hinweise];

  // IBAN-Prüfung gegen das FI-Konto (E13)
  if (d.iban) {
    const [k] = await db`select iban from tco.fibankiban where konto = ${konto}`;
    if (k && k.iban !== d.iban) {
      throw new BusinessError(`Die Datei gehört zur IBAN ${d.iban}, Konto ${konto} ist mit IBAN ${k.iban} verknüpft. Bitte das richtige Konto wählen.`);
    }
    const [andere] = await db`select konto from tco.fibankiban where iban = ${d.iban} and konto <> ${konto}`;
    if (andere) throw new BusinessError(`Die Datei gehört zu Konto ${andere.konto} (IBAN ${d.iban}), nicht zu Konto ${konto}.`);
    if (!k) hinweise.push(`IBAN ${d.iban} wird beim Buchen mit Konto ${konto} verknüpft.`);
  }

  const datumListe = d.umsaetze.map((x) => x.datum).sort();
  const von = datumListe[0];
  const bis = d.auszugBis ?? datumListe[datumListe.length - 1];
  const u: BankUmsatz[] = d.umsaetze.map((x) => ({
    ...x, status: 'neu', statusText: 'neu', positionen: [], herkunft: '', art: 'keine', belegVorschlag: null,
    // Kontoauszug: der Zweck ist nur die Art des Vorgangs (z. B. „Lastschrift“)
    buchungsText: kurzText(x.name, x.auszug ? '' : x.zweck), laufid: null, rueck: null, zahler: null, zahlerText: null, quelle: null, sicher: false, sicherGrund: null,
  }));

  // ---- Abgleich: zuerst nach Zahler, dann nach Betrag/Datum, zuletzt Sammelpositionen (jede Buchung höchstens einmal).
  // Stornierte Buchungen und Storno-Belege sind keine Bankbewegungen und zählen nicht.
  const vorhanden = d.auszugBis ? [] : (await db`
    select b.internenr, min(b.datum)::text as datum, sum(coalesce(b.soll, 0) - coalesce(b.haben, 0))::float8 as betrag,
           split_part(min(coalesce(b.belnr, '')), ',', 1) as belnr,
           coalesce(min(b.text) filter (where b.posnr = 0), min(b.text), '') as text,
           min(b.rgnr_txt) as rgnr, min(b.bank_schluessel) as schluessel
      from tco.fibuchungen b
     where b.konto = ${konto} and b.datum between ${addTage(von, -12)} and ${addTage(bis, 12)}
       and b.storno_zu is null
       and not exists (select 1 from tco.fibuchungen s where s.storno_zu = b.internenr)
     group by b.internenr`) as unknown as VorhandeneBuchung[];
  const schluessel = umsatzSchluessel(u);
  u.forEach((x, i) => { x.schluessel ??= schluessel[i]; });
  abgleichen(u, vorhanden);

  // ---- Vorbelegung Gegenkonto
  const jahr = Number(bis.slice(0, 4));
  const gk = new Set((await kontenLesen(db, jahr)).filter((k) => k.aktiv && k.konto !== konto).map((k) => k.konto));
  const rgnrDa = new Map((await db`select rgnr_txt, status, betrag::float8 as betrag, doknr, zusammengefasst_in from tco.rgkopf`).map((r) => [r.rgnr_txt as string, r]));
  const offeneRg = (await offeneRechnungen(db) as unknown as { rgnr_txt: string; kunde: string; offen: number; status: string }[]).filter((r) => r.offen > 0);
  const rgVergeben = new Set<string>();
  /** erkannte Hallenrechnung je Umsatz (auch bereits abgeschlossene) – ihr PDF wird als Beleg vorgeschlagen */
  const rgZuUmsatz = new Map<BankUmsatz, string>();
  const historie = await db`
    select internenr, upper(coalesce(text, '')) as text, gkonto, datum::text as datum, zahler_iban,
           (coalesce(soll, 0) - coalesce(haben, 0))::float8 as betrag
      from tco.fibuchungen
     where konto = ${konto} and posnr = 0 and datum >= ${addTage(bis, -730)} and storno_zu is null
     order by datum desc`;

  const setze = (x: BankUmsatz, gkonto: string, herkunft: string, art: 'regel' | 'historie', quelle: Quelle, extra: Partial<Position> = {}) => {
    if (!gk.has(gkonto)) {
      x.herkunft = `${herkunft} – Konto ${gkonto} ist ${jahr} nicht in Verwendung`;
      return false;
    }
    x.positionen = [{ gkonto, betrag: x.betrag, text: null, rgnr: null, ...extra }];
    x.herkunft = herkunft;
    x.art = art;
    x.quelle = quelle;
    return true;
  };

  /**
   * Kontierungsvorschlag einer erkannten Hallenrechnung: alle Rechnungspositionen lesen und je Erlöskonto verdichten –
   * je Konto eine Position mit Summe und Rechnungsnummer. Das gilt auch für Rechnungen mit nur einem Erlöskonto, das
   * nicht die Hallenmiete ist (Winterhallenrunde auf 8009 wurde auf 8003 vorgeschlagen). Teil- und Überzahlungen werden
   * anteilig auf die Erlöskonten verteilt. `verknuepfen = false`: Rechnung bereits abgeschlossen – Konten ohne Rechnungsbezug.
   */
  const rgVorschlag = async (x: BankUmsatz, rgnr: string, herkunft: string, verknuepfen: boolean, quelle: Quelle): Promise<boolean> => {
    const teile = await rechnungAufteilung(db, rgnr);
    const ziel = zahlungAufteilen(x.betrag, teile);
    const fehlt = ziel.filter((t) => !gk.has(t.konto)).map((t) => t.konto);
    if (fehlt.length) {
      x.herkunft = `${herkunft} – Konto ${fehlt.join(', ')} ist ${jahr} nicht in Verwendung`;
      return false;
    }
    const pos = teile.length ? (await positionenLesen(db, rgnr)).map((p) => ({ konto: p.konto, beschreibung: p.beschreibung, betrag: p.betrag })) : [];
    x.positionen = kontierungsVorschlag(rgnr, ziel, pos, ERLOES_STANDARD, verknuepfen);
    x.herkunft = herkunft + (ziel.length > 1 ? ' · Aufteilung aus den Rechnungspositionen'
      : ziel[0].konto !== ERLOES_STANDARD ? ` · Erlöskonto ${ziel[0].konto} aus den Rechnungspositionen` : '');
    x.art = 'regel';
    x.quelle = quelle;
    return true;
  };

  /**
   * Zahlung mehrerer Hallenrechnungen (über die IBAN erkannt, Summe passt): je Rechnung ihr offener Betrag, verteilt auf
   * deren Erlöskonten – je Rechnung und Konto eine Position mit Rechnungsbezug.
   */
  const rgVorschlagMehrere = async (x: BankUmsatz, wahl: { nr: string; offen: number }[], herkunft: string): Promise<boolean> => {
    if (wahl.length === 1) return rgVorschlag(x, wahl[0].nr, herkunft, true, 'RECHNUNG_IBAN');
    const pos: BankUmsatz['positionen'] = [];
    for (const w of wahl) {
      const ziel = zahlungAufteilen(w.offen, await rechnungAufteilung(db, w.nr));
      const fehlt = ziel.filter((t) => !gk.has(t.konto)).map((t) => t.konto);
      if (fehlt.length) { x.herkunft = `${herkunft} – Konto ${fehlt.join(', ')} ist ${jahr} nicht in Verwendung`; return false; }
      const rp = (await positionenLesen(db, w.nr)).map((p) => ({ konto: p.konto, beschreibung: p.beschreibung, betrag: p.betrag }));
      pos.push(...vorbelegung(w.nr, ziel, rp, ERLOES_STANDARD).map((p) => ({ gkonto: p.gkonto, betrag: p.betrag, text: p.text, rgnr: p.rgnr })));
    }
    x.positionen = pos;
    x.herkunft = `${herkunft} · Aufteilung auf ${wahl.length} Rechnungen`;
    x.art = 'regel';
    x.quelle = 'RECHNUNG_IBAN';
    return true;
  };

  // Zahler über die IBAN (#813): Mitglied bzw. Hallennutzer und die Personen, für die er zahlt
  const zahler = await zahlerLesen(db, u.filter((y) => y.status === 'neu' && y.betrag > 0).map((y) => y.zahlerIban ?? ''));
  const laufVergeben = new Set<string>();
  /** alle offenen Posten des Zahlers je Umsatz – für die Prüfung „sicherer Treffer“ */
  const postenZu = new Map<BankUmsatz, Awaited<ReturnType<typeof offenePostenLesen>>>();
  const rueckOffen = await rueckKandidaten(db);
  const rueckGebuehr = (await lsKonfigLesen(db)).gebuehr;
  for (const x of u.filter((y) => y.status === 'neu')) {
    const nz = `${x.name} ${x.zweck}`;
    const zx = x.betrag > 0 && x.zahlerIban ? zahler.get(x.zahlerIban) : undefined;
    const zAlle = zx ? await offenePostenLesen(db, zx.fuer) : [];
    const zPosten = zAlle.filter((p) => !(p.art === 'halle' && rgVergeben.has(p.nr)));
    if (zx) {
      x.zahler = { adrnr: zx.adrnr, name: zx.name };
      x.zahlerText = zahlerText(zx, zPosten);
      postenZu.set(x, zAlle);
    }
    // Rücklastschrift einer Hallen-Lastschrift (End-to-End-Referenz im Verwendungszweck)
    if (x.betrag < 0) {
      const rk = rueckZuUmsatz(rueckOffen, x);
      if (rk) {
        rueckOffen.splice(rueckOffen.indexOf(rk), 1);
        const r = await rueckPositionen(db, rk.laufid, rk.e2e, x.betrag);
        const auf = runden(rueckGebuehr ?? r.gebuehr);
        x.positionen = r.positionen;
        x.rueck = { laufid: rk.laufid, e2e: rk.e2e, rechnungen: r.rechnungen, gebuehr: r.gebuehr, aufRechnung: auf };
        x.art = 'regel';
        x.quelle = 'RUECKLASTSCHRIFT';
        x.herkunft = `Regel: Rücklastschrift Hallen-Lastschrift Lauf ${Number(rk.laufid)} (${rk.e2e}) – Hallenrechnung ${r.rechnungen.join(', ')} wird wieder offen`
          + (auf > 0 ? `, Gebühr ${auf.toFixed(2).replace('.', ',')} € kommt auf die Rechnung` : '');
        x.buchungsText = kurzText(`Rücklastschrift ${r.rechnungen.join(' ')}`, x.name);
        continue;
      }
    }
    // Sammelgutschrift einer Sollstellung (Summe passt, Fälligkeit ±14 Tage)
    if (x.betrag > 0) {
      const l = laufZuZahlung(laeufe.filter((y) => !laufVergeben.has(y.laufid)), x.betrag, x.datum);
      if (l && setze(x, l.konto, `Regel: ${l.text} – wird je Position aufgeteilt`, 'regel', 'SOLLSTELLUNG')) {
        x.laufid = l.laufid;
        laufVergeben.add(l.laufid);
        x.buchungsText = `SEPA-Sammeleinzug ${l.sollper.slice(4, 6)}/${l.sollper.slice(0, 4)} Lauf ${Number(l.laufid)}`;
        continue;
      }
    }
    const zweckU = x.zweck.toUpperCase();
    if (konto === '654' && /teilzahlung darlehen/i.test(nz)) { setze(x, '1360', 'Regel: Teilzahlung Darlehen', 'regel', 'DARLEHEN_TILGUNG'); continue; }
    if (konto === '654' && /abschluss per/i.test(nz)) { setze(x, '2100', 'Regel: Darlehenszinsen', 'regel', 'DARLEHEN_ZINS'); continue; }
    if (x.betrag > 0) {
      const m = [...nz.matchAll(/(?<!\d)(20\d{2})\D{0,4}(\d{3})(?!\d)/g)].map((y) => `${y[1]}_${y[2]}`).find((n) => rgnrDa.has(n));
      if (m) {
        // zusammengefasste Rechnung (Status 7): gezahlt wird auf die Rechnung, die sie aufgenommen hat
        const zs = rgnrDa.get(m)!.status === '7' && rgnrDa.has(rgnrDa.get(m)!.zusammengefasst_in) ? rgnrDa.get(m)!.zusammengefasst_in as string : null;
        const nr = zs ?? m;
        const rg = rgnrDa.get(nr)!;
        const offen = !['4', '6', '7'].includes(rg.status);
        await rgVorschlag(x, nr, `Regel: Hallenrechnung ${m} im Text${zs ? ` (zusammengefasst in ${zs})` : ''}${offen ? '' : ' (bereits abgeschlossen)'}`, offen, 'RECHNUNG_TEXT');
        if (offen) rgVergeben.add(nr);
        rgZuUmsatz.set(x, m);
        continue;
      }
      // Zahler über die IBAN erkannt: offene Hallenrechnung(en), deren offener Betrag (bzw. Summe) zur Gutschrift passt
      if (zx) {
        const wahl = postenZumBetrag(zPosten.filter((p) => p.art === 'halle' && !rgVergeben.has(p.nr)), x.betrag);
        const nrn = wahl.map((w) => w.nr).join(', ');
        if (wahl.length && await rgVorschlagMehrere(x, wahl, `Regel: IBAN von ${zx.name} – offene Hallenrechnung${wahl.length > 1 ? 'en' : ''} ${nrn}`)) {
          for (const w of wahl) rgVergeben.add(w.nr);
          rgZuUmsatz.set(x, wahl[0].nr);
          continue;
        }
      }
      if (/sumup/i.test(nz)) {
        // Sammelgutschrift von SumUp: mit den gespeicherten Auszahlungen (Payouts-API) in Theke, online und Gebühren aufteilen
        const a = await sumupVorbelegung(db, x.datum, x.betrag);
        const fehlt = a ? a.positionen.map((p) => p.gkonto).filter((k) => !gk.has(k)) : [];
        if (a && !fehlt.length) {
          x.positionen = a.positionen;
          x.herkunft = a.herkunft;
          x.art = 'regel';
          x.quelle = 'SUMUP';
          continue;
        }
        // ohne passende Auszahlung: bekannten Online-Anteil (Halle) herausrechnen, Rest Theke – sonst alles auf den Theke-Erlös, Gebühr von Hand
        const e = a || fehlt.length ? null : await sumupErsatz(db, x.datum, x.betrag);
        if (e && e.positionen.every((p) => gk.has(p.gkonto))) {
          x.positionen = e.positionen;
          x.herkunft = e.herkunft;
          x.art = 'regel';
          x.quelle = 'SUMUP';
          continue;
        }
        // Gebühr wird positiv erfasst und abgezogen: Einzahlung = Erlös Theke (8005) − Kosten des Geldverkehrs (4970)
        const theke = (await kfKonto(db, 'THEKE_KARTE')) ?? '8005';
        const hinweis = fehlt.length ? ` (Konto ${fehlt.join(', ')} ist ${jahr} nicht in Verwendung)`
          : ' – Auszahlung nicht gefunden: in Finanzen → Onlinezahlungen „Von SumUp abholen“, Gebühren sonst bitte eintragen';
        if (setze(x, theke, `Regel: SumUp-Auszahlung${hinweis}`, 'regel', 'SUMUP')) {
          x.positionen.push({ gkonto: (await kfKonto(db, 'SUMUP_GEBUEHR')) ?? '4970', betrag: 0, text: 'SumUp Gebühren', rgnr: null, abzug: true });
        }
        continue;
      }
    }
    if (x.auszug?.entgeltKonto) { setze(x, x.auszug.entgeltKonto, 'Regel: Entgelt der Bank, der Kontoauszug ist der Beleg', 'regel', 'KONTOABSCHLUSS'); continue; }
    if (zweckU.startsWith('ABSCHLUSS PER') || x.buchungstext.includes('ABSCHLUSS')) { setze(x, '4970', 'Regel: Kontoabschluss', 'regel', 'KONTOABSCHLUSS'); continue; }
    if (x.buchungstext.includes('EINR.-LASTSCHRIFT')) {
      const mon = Number(x.datum.slice(5, 7));
      setze(x, mon === 1 || mon === 7 ? '8002' : '8006', 'Regel: Sammeleinzug (Lastschrift) – Sollstellung bereits verbucht?', 'regel', 'SAMMELEINZUG');
      continue;
    }
    if (x.buchungstext.includes('RETOURE') && zweckU.includes('JUGENDTR')) { setze(x, '8006', 'Regel: Rücklastschrift Jugendtraining', 'regel', 'RUECK_JUGEND'); continue; }

    // Hallenrechnung am Betrag: offener Betrag gleich der Gutschrift – bei mehreren entscheidet der Name des Zahlers
    if (x.betrag > 0) {
      const rg = rechnungAmBetrag(offeneRg.filter((r) => !rgVergeben.has(r.rgnr_txt)), x.betrag, x.name);
      if (rg && await rgVorschlag(x, rg.rgnr_txt, `Vorschlag: offene Hallenrechnung ${rg.rgnr_txt} (${rg.kunde}) mit gleichem Betrag${rg.name ? ' und Namen' : ' – bitte prüfen'}`, true, 'RECHNUNG_BETRAG')) {
        rgVergeben.add(rg.rgnr_txt);
        rgZuUmsatz.set(x, rg.rgnr_txt);
        continue;
      }
    }

    // Historie: zuerst über die IBAN des Zahlers (#813), sonst über den Namen
    const key = musterSchluessel(x.name, x.zweck);
    const perIban = x.zahlerIban
      ? historie.filter((h) => h.zahler_iban === x.zahlerIban && Math.sign(h.betrag) === Math.sign(x.betrag) && h.gkonto) : [];
    const treffer = perIban.length ? perIban
      : x.auszug ? auszugHistorie(historie as unknown as HistorieZeile[], x)
      : key ? historie.filter((h) => h.text.startsWith(key) && Math.sign(h.betrag) === Math.sign(x.betrag) && h.gkonto) : [];
    if (!treffer.length) continue;
    const anz = new Map<string, { n: number; zuletzt: string }>();
    for (const h of treffer) {
      const a = anz.get(h.gkonto) ?? { n: 0, zuletzt: '' };
      a.n++;
      if (h.datum > a.zuletzt) a.zuletzt = h.datum;
      anz.set(h.gkonto, a);
    }
    const [best] = [...anz].sort((a, b) => b[1].n - a[1].n || b[1].zuletzt.localeCompare(a[1].zuletzt));
    setze(x, best[0], `Historie${perIban.length ? ' (IBAN)' : ''}: ${best[1].n}× auf ${best[0]} gebucht`, 'historie', perIban.length ? 'HISTORIE_IBAN' : 'HISTORIE_NAME');
  }

  // ---- Belegvorschlag
  const vergeben = new Set<number>();
  // Merkposten aus „Offene Rechnungen“: nur, solange der Beleg noch offen ist
  const merk = offeneBelege.length ? (await merkpostenLesen(db)).filter((m) => offeneBelege.some((b) => b.id === m.dok)) : [];
  for (const x of u.filter((y) => y.status === 'neu' && !y.laufid && !y.rueck)) {
    // Hallenrechnung erkannt: das Rechnungs-PDF in Paperless ist der Beleg (unabhängig von der Historie des Zahlers)
    const rgnr = rgZuUmsatz.get(x);
    const dok = rgnr ? rechnungsDok(rgnrDa.get(rgnr)?.doknr) : null;
    if (rgnr && dok) {
      vergeben.add(dok);
      x.belegVorschlag = { doks: [dok], text: `Beleg-Vorschlag: Rechnung ${rgnr} (Paperless ${dok})` };
      continue;
    }
    const m = merkpostenFinden(merk.filter((y) => !vergeben.has(y.dok)), { datum: x.datum, betrag: x.betrag, text: `${x.name} ${x.zweck}` });
    if (m) {
      vergeben.add(m.merk.dok);
      x.belegVorschlag = { doks: [m.merk.dok], text: m.abweichung
        ? `Merkposten ${m.merk.absender} (Paperless ${m.merk.dok}): Betrag weicht ab, erwartet waren ${eur(m.merk.betrag)} €. Bitte prüfen`
        : `Beleg-Vorschlag: Merkposten ${m.merk.absender} (Paperless ${m.merk.dok}), Betrag stimmt` };
      continue;
    }
    // Offener Paperless-Beleg mit genau gleichem Betrag im Fenster −60/+10 Tage ist der genaueste Treffer und geht vor
    // dem Dauerbeleg aus der Historie (Monatsnachweise wie „2026_12_TCO_YK“ wurden sonst von alten Nachweisen verdrängt).
    const passend = offeneBelege.filter((b) => b.betrag !== null && runden(Math.abs(b.betrag)) === runden(Math.abs(x.betrag))
      && b.datum && b.datum >= addTage(x.datum, -60) && b.datum <= addTage(x.datum, 10) && !vergeben.has(b.id));
    if (passend.length === 1) {
      vergeben.add(passend[0].id);
      x.belegVorschlag = { doks: [passend[0].id], text: `Beleg-Vorschlag: offener Beleg ${passend[0].id} mit gleichem Betrag` };
      continue;
    }
    const key = musterSchluessel(x.name, x.zweck);
    if (!key) continue;
    const gkonto = x.positionen[0]?.gkonto ?? null;
    const muster = historie.filter((h) => h.text.startsWith(key) && Math.sign(h.betrag) === Math.sign(x.betrag) && (!gkonto || h.gkonto === gkonto));
    if (!muster.length) continue;
    const dauer = await dauerbelege(db, konto, muster.map((m) => m.internenr as string), x.datum);
    if (dauer.length) {
      x.belegVorschlag = { doks: dauer.map((r) => r.dok), text: `Beleg-Vorschlag: Dauerbeleg (bis ${dauer[0].n}× bei Vorbuchungen verknüpft)` };
    }
  }

  // Trefferqualität (#815): Vorschläge, die oft geändert werden, im Import kennzeichnen
  const auffaellig = await trefferAuffaellig(db);
  const gestellt = new Map(offeneRg.filter((r) => ['2', '3', '5'].includes(r.status)).map((r) => [r.rgnr_txt, r.offen]));
  const jeRechnung = new Map<string, number>();
  for (const x of u.filter((y) => y.status === 'neu')) {
    for (const n of new Set(x.positionen.map((p) => p.rgnr).filter(Boolean) as string[])) jeRechnung.set(n, (jeRechnung.get(n) ?? 0) + 1);
  }
  const mehrfach = new Set([...jeRechnung].filter(([, n]) => n > 1).map(([n]) => n));
  for (const x of u) {
    const a = x.quelle ? auffaellig.get(x.quelle) : undefined;
    const s = sicherPruefen(x, {
      offen: gestellt, mehrfach, auffaellig: !!a, posten: postenZu.get(x) ?? [],
      nummern: rechnungsNummern(`${x.name} ${x.zweck}`).filter((n) => rgnrDa.has(n)),
    });
    x.sicher = s.sicher && !x.auszug?.hinweis;
    x.sicherGrund = x.auszug?.hinweis ?? s.grund;
    if (a) x.herkunft += ` · wird oft geändert (${a.quote} % von ${a.n})`;
  }

  return {
    konto, info: d.info, iban: d.iban, von, bis, endsaldo: d.endsaldo ?? endsaldo(u, bis),
    saldoFi: await kontostand(db, konto, bis), umsaetze: u, hinweise, laeufe,
  };
}
