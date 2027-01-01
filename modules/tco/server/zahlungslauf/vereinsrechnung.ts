/**
 * Zahlung durch Verein: Lieferantenrechnungen (PDF, Scan, Foto) in Paperless mit der Folgeaktion „Zahlung durch Verein“ als Quelle
 * VEREIN des Zahlungslaufs. Gelistet wird, was in Paperless so gekennzeichnet, noch keiner Buchung zugeordnet (Feld „SAP“ leer)
 * und nicht „gezahlt“ ist. Die Zahlungsdaten schlägt das Portal vor (eingebettete E-Rechnung, sonst Text der Rechnung); in einen
 * Lauf darf nur, was ein Mensch neben dem Beleg geprüft hat (tco.vereinsrechnungen). „Neue Überweisung“ legt dort auch Zahlungen
 * ohne Beleg ab (negative Nummer), damit Doppelprüfung, Vormerken und Zahlungslauf für alle denselben Weg gehen.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import { bicGueltig, ibanGueltig, normalisieren } from '../../../../server/src/lib/sepa.js';
import { belegAus } from '../fi/belege.js';
import { statusGezahltSetzen, STATUS_FELD } from '../fi/ueberweisung.js';
import { betragVorschlag, folgeText, sapLeer, statusOffen } from '../fi/ueberweisung-regeln.js';
import { condense } from '../format.js';
import { folgeaktionEintragen, FOLGEAKTION_FELD, FOLGEAKTION_VEREIN, istZahlungVerein } from '../upload/logik.js';
import { paperless, plAktiv, type Db, type Verein } from '../verein.js';
import { belegVorschlag, textHinweise, type VrDaten, type VrHinweis, type Vorschlag } from './beleg-lesen.js';
import type { Offen, Wer } from './logik.js';
import { rechnungLesen } from './rechnung-lesen.js';

export type VrStatus = 'PRUEFEN' | 'GEPRUEFT' | 'BEZAHLT' | 'IGNORIERT';
export interface VrZeile {
  id: number; titel: string; lieferant: string; datum: string | null; betrag: number | null; status: VrStatus; status_grund: string | null; status_von: string | null;
  daten: VrDaten | null; lauf: number | null;
}
export type { VrDaten, VrHinweis };
/** ohne Beleg von Hand erfasst: negative Nummer statt der Paperless-Nummer */
export const ohneBeleg = (id: number) => id < 0;

const euro = (n: number) => `${n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const tag = (iso: string) => iso.split('-').reverse().join('.');

/** Paperless-Felder, die über die Zugehörigkeit entscheiden */
export async function felder(v: Verein) {
  const pl = paperless(v);
  const folge = await pl.feldDetails(FOLGEAKTION_FELD);
  const status = await pl.feldDetails(STATUS_FELD);
  return { pl, folge, status };
}
type Felder = Awaited<ReturnType<typeof felder>>;

const gekennzeichnet = async (f: Felder, d: Record<string, any>) =>
  !!f.folge && istZahlungVerein(folgeText(await f.pl.feldWert(d, String(f.folge.id)), f.folge.extra_data?.select_options ?? []));
/** noch zu zahlen: keiner Buchung zugeordnet und Status leer oder „Offen“ */
export async function nochOffen(v: Verein, f: Felder, d: Record<string, any>): Promise<boolean> {
  if (!sapLeer(await f.pl.feldWert(d, v.fi_feld_sap))) return false;
  const s = f.status ? folgeText(await f.pl.feldWert(d, String(f.status.id)), f.status.extra_data?.select_options ?? []) : '';
  return !s.trim() || statusOffen(s);
}

const datenAus = (r: Record<string, any> | undefined): VrDaten | null => (r?.iban ? {
  empfaenger: r.empfaenger, iban: r.iban, bic: r.bic ?? null, betrag: Number(r.betrag), zweck: r.zweck, rechnungsnr: r.rechnungsnr ?? null,
} : null);

/** Lauf je Dokument, in dem die Rechnung steht (nicht storniert) */
async function laeufeJe(db: Db, ids: number[]): Promise<Map<number, number>> {
  if (!ids.length) return new Map();
  const r = await db`select p.quelle_ref, l.id from tco.zahlungslauf_positionen p join tco.zahlungslaeufe l on l.id = p.lauf_id
                      where p.quelle = 'VEREIN' and l.status <> 'STORNIERT' and p.quelle_ref = any(${ids.map(String)}) order by l.id`;
  return new Map(r.map((x) => [Number(x.quelle_ref), Number(x.id)]));
}

/** offene gekennzeichnete Rechnungen aus Paperless, dazu die zuletzt erledigten aus dem Portal */
export async function vereinsRechnungen(v: Verein, db: Db): Promise<VrZeile[]> {
  const f = plAktiv(v) ? await felder(v) : null;
  const docs: Record<string, any>[] = [];
  if (f?.folge) {
    for (const d of await f.pl.dokumenteSuchen({ custom_field_query: JSON.stringify([f.folge.id, 'exists', true]), ordering: '-created' })) {
      if (await gekennzeichnet(f, d) && await nochOffen(v, f, d)) docs.push(d);
    }
  }
  const ids = docs.map((d) => Number(d.id));
  const rows = await db`select doc_id, lieferant, rechnungsnr, empfaenger, iban, bic, betrag::float8 as betrag, zweck, status, status_grund, status_von,
                               to_char(status_am, 'YYYY-MM-DD') as am
                          from tco.vereinsrechnungen where doc_id = any(${ids}) or (doc_id < 0 and status = 'GEPRUEFT') or (status <> 'GEPRUEFT' and status_am > now() - interval '180 days')
                         order by status_am desc`;
  const je = new Map(rows.map((r) => [Number(r.doc_id), r]));
  const laeufe = await laeufeJe(db, [...new Set([...ids, ...je.keys()])]);
  const out: VrZeile[] = [];
  for (const d of docs) {
    const b = await belegAus(v, d);
    const r = je.get(b.id);
    je.delete(b.id);
    const daten = datenAus(r);
    out.push({
      id: b.id, titel: b.titel || `Beleg ${b.id}`, lieferant: b.korrespondent || (r?.lieferant as string | undefined) || '', datum: b.datum,
      betrag: daten?.betrag ?? betragVorschlag(null, b.betrag), status: (r?.status as VrStatus | undefined) ?? 'PRUEFEN', status_grund: r?.status_grund ?? null,
      status_von: r?.status_von ?? null, daten, lauf: laeufe.get(b.id) ?? null,
    });
  }
  // Überweisungen ohne Beleg und erledigte Rechnungen, die Paperless nicht mehr als offen liefert
  for (const [id, r] of je) {
    out.push({ id, titel: (r.zweck as string | null) ?? (ohneBeleg(id) ? 'Überweisung ohne Beleg' : `Beleg ${id}`), lieferant: r.lieferant, datum: r.am, betrag: r.betrag === null ? null : Number(r.betrag), status: r.status,
      status_grund: r.status_grund, status_von: r.status_von, daten: datenAus(r), lauf: laeufe.get(id) ?? null });
  }
  return out;
}

/** offene Auszahlungen für den Zahlungslauf: ungeprüfte ohne IBAN (nicht auswählbar), geprüfte mit den gespeicherten Daten */
export const alsOffen = (l: VrZeile[]): Offen[] => l.filter((r) => r.status === 'PRUEFEN' || r.status === 'GEPRUEFT').map((r) => ({
  quelle: 'VEREIN' as const, ref: String(r.id), adrnr: null, empfaenger: r.daten?.empfaenger || r.lieferant || r.titel, iban: r.daten?.iban ?? null, bic: r.daten?.bic ?? null,
  betrag: r.betrag ?? 0, zweck: r.daten?.zweck || r.titel, verguetungsart: null, datum: r.datum,
  hinweis: r.status === 'PRUEFEN' ? 'Zahlungsdaten noch prüfen.' : null,
}));

/** darf der Benutzer dieses noch nicht gekennzeichnete Dokument sehen (Suchbereiche der Dokumentensuche)? */
export type Sichtbar = (id: number) => Promise<boolean>;

/**
 * Dokument lesen – Schutz für Vorschau und Zahlungsdaten: gekennzeichnete Dokumente, andere nur, wenn der Benutzer sie in der
 * Dokumentensuche finden darf („Aus Paperless“ in der neuen Überweisung).
 */
export async function vereinsDokument(v: Verein, id: number, sichtbar?: Sichtbar): Promise<{ f: Felder; d: Record<string, any>; markiert: boolean }> {
  const f = await felder(v);
  let d: Record<string, any>;
  try { d = await f.pl.dokument(id); } catch (e) {
    throw new BusinessError((e as { status?: number }).status === 404 ? `Dokument ${id} wurde in Paperless nicht gefunden.` : (e as Error).message, 404);
  }
  const markiert = await gekennzeichnet(f, d);
  if (!markiert && !await sichtbar?.(id)) throw new BusinessError(`Dokument ${id} hat nicht die Folgeaktion „${FOLGEAKTION_VEREIN}“.`, 403);
  return { f, d, markiert };
}

/** Was vor dem Überweisen auffällt: andere IBAN als bisher, doppelte Rechnung, schon überwiesen */
export async function hinweiseLesen(db: Db, id: number, lieferant: string, z: { iban: string | null; betrag: number | null; rechnungsnr: string | null }): Promise<VrHinweis[]> {
  const out: VrHinweis[] = [];
  const iban = normalisieren(z.iban) || null;
  const name = condense(lieferant).toLowerCase();
  if (iban && name) {
    const bekannt = await db`
      select iban from tco.vereinsrechnungen where lower(lieferant) = ${name} and doc_id <> ${id} and iban is not null and status <> 'IGNORIERT'
      union select iban from tco.erechnungen where lower(lieferant) = ${name} and iban is not null and status <> 'IGNORIERT'
      union select partner_iban from tco.bank_umsatz where lower(name) = ${name} and betrag < 0 and partner_iban is not null`;
    if (bekannt.length && !bekannt.some((b) => normalisieren(b.iban as string) === iban)) {
      out.push({ schwere: 'W', text: `Die IBAN weicht von den bisherigen Zahlungen an ${lieferant} ab (bisher …${normalisieren(bekannt[0].iban as string).slice(-4)}). Bitte beim Lieferanten nachfragen, aber nicht über die Kontaktdaten auf dieser Rechnung.` });
    } else if (!bekannt.length) out.push({ schwere: 'I', text: `Erste Zahlung an ${lieferant} über das Portal. Bitte die IBAN mit dem Beleg vergleichen.` });
  }
  if (z.rechnungsnr) {
    const nr = z.rechnungsnr.trim().toLowerCase();
    const doppelt = await db`select doc_id, status from tco.vereinsrechnungen where doc_id <> ${id} and lower(rechnungsnr) = ${nr} and status <> 'IGNORIERT'
                                and (lower(lieferant) = ${name} or iban = ${iban}) limit 1`;
    if (doppelt.length) out.push({ schwere: 'W', text: `Rechnung ${z.rechnungsnr} gibt es schon ${ohneBeleg(doppelt[0].doc_id as number) ? 'als Überweisung ohne Beleg' : `als Dokument ${doppelt[0].doc_id}`} (${doppelt[0].status === 'BEZAHLT' ? 'bezahlt' : 'geprüft'}).` });
    const er = await db`select status from tco.erechnungen where lower(nummer) = ${nr} and status <> 'IGNORIERT' and (lower(lieferant) = ${name} or iban = ${iban}) limit 1`;
    if (er.length) out.push({ schwere: 'W', text: `Rechnung ${z.rechnungsnr} steht schon unter „E-Rechnungen“ (${er[0].status === 'BEZAHLT' ? 'bezahlt' : 'offen'}).` });
  }
  if (iban && z.betrag) {
    const [u] = await db`select to_char(datum, 'YYYY-MM-DD') as datum from tco.bank_umsatz where partner_iban = ${iban} and betrag = ${-z.betrag}
                            and datum > current_date - 60 order by datum desc limit 1`;
    if (u) out.push({ schwere: 'W', text: `Am ${tag(u.datum as string)} wurden schon ${euro(z.betrag)} an diese IBAN überwiesen.` });
  }
  return out.map((h) => ({ ...h, neu: true as const }));
}

/** Beleg als Datei: das Original, bei Bildern im Format HEIC u. ä. Paperless’ PDF-Fassung */
export async function vereinsBeleg(f: Felder, id: number): Promise<{ name: string; mime: string; daten: Buffer }> {
  const o = await f.pl.download(id, true);
  const lesbar = o.data.subarray(0, 5).toString('latin1') === '%PDF-' || /xml|jpe?g|png/i.test(o.contentType);
  const d = lesbar ? o : await f.pl.download(id);
  return { name: d.filename, mime: d.contentType, daten: d.data };
}

/**
 * Vorschlag zu einer Rechnung: gespeicherte Daten, sonst aus dem Beleg (E-Rechnung, QR-Code, Text aus Paperless). `neu` liest den
 * Beleg anders ein („Mit KI neu lesen“) und geht auch gespeicherten Daten vor.
 */
export async function vereinsRechnungLesen(v: Verein, db: Db, id: number, eigene: (string | null | undefined)[], sichtbar?: Sichtbar, neu?: (datei: Buffer) => Promise<Vorschlag>) {
  const [r] = await db`select lieferant, rechnungsnr, empfaenger, iban, bic, betrag::float8 as betrag, zweck, status, to_char(status_am, 'YYYY-MM-DD') as am
                         from tco.vereinsrechnungen where doc_id = ${id}`;
  const lauf = (await laeufeJe(db, [id])).get(id) ?? null;
  const status = (r?.status as VrStatus | undefined) ?? 'PRUEFEN';
  const alt = datenAus(r);
  if (ohneBeleg(id)) {
    if (!r || !alt) throw new BusinessError('Diese Überweisung gibt es nicht.', 404);
    return { id, titel: alt.zweck, lieferant: r.lieferant as string, datum: r.am as string, status, lauf, quelle: 'GEPRUEFT' as const, ibans: [alt.iban], daten: alt, hinweise: await hinweiseLesen(db, id, r.lieferant, alt) };
  }
  const { f, d } = await vereinsDokument(v, id, sichtbar);
  const b = await belegAus(v, d);
  const text = String(d.content ?? '');
  let g: Vorschlag;
  if (neu) g = await neu((await vereinsBeleg(f, id)).daten);
  else if (alt) g = { quelle: 'GEPRUEFT', daten: alt, ibans: [...new Set([alt.iban, ...rechnungLesen(text, eigene).ibans])], hinweise: textHinweise(rechnungLesen(text)) };
  else {
    const datei = await vereinsBeleg(f, id).catch(() => null);
    g = await belegVorschlag(datei, eigene, { text: text.trim() ? text : undefined, betrag: betragVorschlag(null, b.betrag), lieferant: b.korrespondent, titel: b.titel });
  }
  return {
    id, titel: b.titel || `Beleg ${id}`, lieferant: b.korrespondent, datum: b.datum, status, lauf, ...g,
    hinweise: [...g.hinweise, ...await hinweiseLesen(db, id, b.korrespondent || g.daten.empfaenger || '', g.daten)],
  };
}

const nurMensch = (wer: Wer) => {
  if (wer.claude) throw new BusinessError('Zahlungsdaten prüft ein Mensch mit eigener Anmeldung, nicht ein API-Schlüssel (Claude).', 403);
};

async function nichtImLauf(tx: Db, id: number): Promise<void> {
  const n = (await laeufeJe(tx, [id])).get(id);
  if (n) throw new BusinessError(`Die Rechnung steht in Zahlungslauf ${n}. Bitte erst den Lauf stornieren.`);
}

/** Eingabe prüfen und vereinheitlichen; die Prüfziffer der IBAN schützt vor Tippfehlern */
function datenPruefen(e: VrDaten): VrDaten {
  const iban = normalisieren(e.iban);
  if (!ibanGueltig(iban)) throw new BusinessError('Die IBAN ist ungültig (Prüfziffer). Bitte mit dem Beleg vergleichen.');
  const bic = normalisieren(e.bic) || null;
  if (bic && !bicGueltig(bic)) throw new BusinessError('Die BIC ist ungültig. Bei deutschen IBANs kann sie leer bleiben.');
  return { ...e, iban, bic, rechnungsnr: e.rechnungsnr?.trim() || null };
}
const unbestaetigt = (h: VrHinweis[], bestaetigt: string[]) => h.some((x) => x.schwere === 'W' && !bestaetigt.includes(x.text));
const NACHFRAGE = 'Bitte zuerst die Auffälligkeiten prüfen.';

async function datenSpeichern(tx: Db, id: number, lieferant: string, e: VrDaten, wer: Wer): Promise<void> {
  await tx`insert into tco.vereinsrechnungen (doc_id, lieferant, rechnungsnr, empfaenger, iban, bic, betrag, zweck, status, status_von, geprueft_von, geprueft_am)
           values (${id}, ${lieferant}, ${e.rechnungsnr}, ${e.empfaenger}, ${e.iban}, ${e.bic}, ${e.betrag}, ${e.zweck}, 'GEPRUEFT', ${wer.name}, ${wer.name}, now())
           on conflict (doc_id) do update set lieferant = excluded.lieferant, rechnungsnr = excluded.rechnungsnr, empfaenger = excluded.empfaenger, iban = excluded.iban,
             bic = excluded.bic, betrag = excluded.betrag, zweck = excluded.zweck, status = 'GEPRUEFT', status_grund = null, status_von = excluded.status_von, status_am = now(),
             geprueft_von = excluded.geprueft_von, geprueft_am = excluded.geprueft_am`;
}

export interface VrErgebnis { ok: boolean; id: number | null; text: string; hinweise: VrHinweis[] }

/** Hinweise zu einer neuen Überweisung, bevor etwas abgelegt oder gespeichert wird */
export async function neueUeberweisungPruefen(db: Db, e: VrDaten, bestaetigt: string[], wer: Wer): Promise<{ daten: VrDaten; hinweise: VrHinweis[]; ok: boolean }> {
  nurMensch(wer);
  const daten = datenPruefen(e);
  const hinweise = await hinweiseLesen(db, 0, daten.empfaenger, daten);
  return { daten, hinweise, ok: !unbestaetigt(hinweise, bestaetigt) };
}

/** Überweisung ohne Beleg vormerken bzw. ändern (id leer = neu) */
export async function ohneBelegSpeichern(tx: Db, id: number | null, e: VrDaten, bestaetigt: string[], wer: Wer): Promise<VrErgebnis> {
  nurMensch(wer);
  const d = datenPruefen(e);
  if (id !== null) {
    await nichtImLauf(tx, id);
    const [vorher] = await tx`select status from tco.vereinsrechnungen where doc_id = ${id} for update`;
    if (vorher?.status !== 'GEPRUEFT') throw new BusinessError('Diese Überweisung ist nicht mehr offen.');
  }
  const hinweise = await hinweiseLesen(tx, id ?? 0, d.empfaenger, d);
  if (unbestaetigt(hinweise, bestaetigt)) return { ok: false, id, text: NACHFRAGE, hinweise };
  const nr = id ?? -Number((await tx`select nextval('tco.vereinsrechnungen_ohne_beleg') as n`)[0].n);
  await datenSpeichern(tx, nr, d.empfaenger, d, wer);
  return { ok: true, id: nr, text: `${d.empfaenger}, ${euro(d.betrag)}: für den Zahlungslauf vorgemerkt.`, hinweise };
}

/** im Hintergrund (Paperless war langsam): Der Mensch hat alles bestätigt, jetzt gibt es auch die Dokumentnummer */
export async function belegNachtragen(tx: Db, id: number, e: VrDaten, wer: Wer): Promise<void> {
  nurMensch(wer);
  await datenSpeichern(tx, id, e.empfaenger, datenPruefen(e), wer);
}

/**
 * Geprüfte Zahlungsdaten speichern. Auffälligkeiten (Schwere W) müssen bestätigt sein: `bestaetigt` nennt die Texte, die der Benutzer
 * gesehen hat – kommt durch geänderte Angaben eine neue dazu, wird nichts gespeichert und sie kommt zurück.
 */
export async function vereinsRechnungPruefen(v: Verein, tx: Db, id: number, e: VrDaten, bestaetigt: string[], wer: Wer, sichtbar?: Sichtbar): Promise<VrErgebnis> {
  if (ohneBeleg(id)) return ohneBelegSpeichern(tx, id, e, bestaetigt, wer);
  nurMensch(wer);
  const { f, d, markiert } = await vereinsDokument(v, id, sichtbar);
  if (!await nochOffen(v, f, d)) throw new BusinessError(`Dokument ${id} ist in Paperless schon bezahlt oder einer Buchung zugeordnet.`);
  await nichtImLauf(tx, id);
  const [er] = await tx`select l.id from tco.erechnungen e join tco.eing_dokumente d on d.id = e.dokument_id join tco.zahlungslauf_positionen p on p.quelle = 'RECHNUNG' and p.quelle_ref = e.id::text
                          join tco.zahlungslaeufe l on l.id = p.lauf_id where d.paperless_id = ${id} and l.status <> 'STORNIERT' limit 1`;
  if (er) throw new BusinessError(`Die Rechnung steht als E-Rechnung in Zahlungslauf ${er.id}. Bitte erst den Lauf stornieren.`);
  const daten = datenPruefen(e);
  const [vorher] = await tx`select status from tco.vereinsrechnungen where doc_id = ${id} for update`;
  if (vorher?.status === 'BEZAHLT') throw new BusinessError('Die Rechnung ist schon bezahlt.');
  const lieferant = (await belegAus(v, d)).korrespondent || daten.empfaenger;
  const hinweise = [...textHinweise(rechnungLesen(String(d.content ?? ''))), ...await hinweiseLesen(tx, id, lieferant, daten)];
  if (unbestaetigt(hinweise, bestaetigt)) return { ok: false, id, text: NACHFRAGE, hinweise };
  const warnungen = markiert ? [] : await vereinsRechnungMarkieren(v, id);
  await datenSpeichern(tx, id, lieferant, daten, wer);
  // dieselbe Rechnung nicht zusätzlich als E-Rechnung anbieten: sonst ließe sie sich zweimal in einen Lauf übernehmen
  await tx`update tco.erechnungen e set status = 'IGNORIERT', status_grund = ${`Überweisung zu Beleg ${id}`}, status_von = ${wer.name}, status_am = now()
            from tco.eing_dokumente d where d.id = e.dokument_id and d.paperless_id = ${id} and e.status = 'OFFEN'`;
  return { ok: true, id, text: `${daten.empfaenger}, ${euro(daten.betrag)}: geprüft und bereit für den Zahlungslauf.${warnungen.length ? ` ${warnungen.join(' · ')}` : ''}`, hinweise };
}

const uploadErledigt = (tx: Db, id: number, wer: string) => tx`update tco.upload_folge set erledigt_am = now(), erledigt_von = ${wer}
  where dok_id = ${id} and erledigt_am is null and folgeaktion ~* 'zahlung[[:space:]]+durch[[:space:]]+(den[[:space:]]+)?verein'`;

async function statusSpeichern(tx: Db, id: number, status: 'BEZAHLT' | 'IGNORIERT', grund: string, lieferant: string, wer: Wer) {
  await tx`insert into tco.vereinsrechnungen (doc_id, lieferant, status, status_grund, status_von) values (${id}, ${lieferant}, ${status}, ${grund}, ${wer.name})
           on conflict (doc_id) do update set status = excluded.status, status_grund = excluded.status_grund, status_von = excluded.status_von, status_am = now()`;
  await uploadErledigt(tx, id, wer.name);
}

/** im Zahlungslauf ausgeführt: Paperless-Status „gezahlt“, Rechnung und Arbeitsvorrat erledigt */
export async function vereinsRechnungBezahlt(v: Verein, tx: Db, id: number, lauf: number, wer: Wer): Promise<string[]> {
  await statusSpeichern(tx, id, 'BEZAHLT', `Zahlungslauf ${lauf}`, '', wer);
  if (ohneBeleg(id)) return [];
  return (await felder(v)).status ? statusGezahltSetzen(v, id) : [];
}

/** von Hand: schon bezahlt, nicht überweisen (Lastschrift, storniert …) oder wieder öffnen */
export async function vereinsRechnungStatus(v: Verein, tx: Db, id: number, status: 'OFFEN' | 'BEZAHLT' | 'IGNORIERT', grund: string | null, wer: Wer, sichtbar?: Sichtbar): Promise<string> {
  nurMensch(wer);
  await nichtImLauf(tx, id);
  if (ohneBeleg(id)) {
    const r = await tx`update tco.vereinsrechnungen set status = ${status === 'OFFEN' ? 'GEPRUEFT' : status}, status_grund = ${grund}, status_von = ${wer.name}, status_am = now()
                        where doc_id = ${id} returning empfaenger`;
    if (!r.length) throw new BusinessError('Diese Überweisung gibt es nicht.', 404);
    return `Überweisung an ${r[0].empfaenger} ${status === 'OFFEN' ? 'ist wieder offen' : status === 'BEZAHLT' ? 'als bezahlt gekennzeichnet' : 'wird nicht ausgeführt'}.`;
  }
  const { f, d } = await vereinsDokument(v, id, sichtbar);
  if (status === 'OFFEN') {
    if (!await nochOffen(v, f, d)) throw new BusinessError(`Dokument ${id} ist in Paperless auf „gezahlt“ gesetzt oder einer Buchung zugeordnet. Bitte zuerst dort ändern.`);
    // geprüfte Daten verfallen: beim Wiederöffnen wird neu geprüft
    const r = await tx`delete from tco.vereinsrechnungen where doc_id = ${id} and status in ('BEZAHLT', 'IGNORIERT') returning doc_id`;
    if (!r.length) throw new BusinessError('Die Rechnung ist schon offen.');
    return `Rechnung ${id} ist wieder offen.`;
  }
  await statusSpeichern(tx, id, status, grund ?? '', (await belegAus(v, d)).korrespondent, wer);
  if (status === 'BEZAHLT' && f.status) await statusGezahltSetzen(v, id);
  return status === 'BEZAHLT' ? `Rechnung ${id} als bezahlt gekennzeichnet.` : `Rechnung ${id} wird nicht überwiesen.`;
}

/** vorhandenes Paperless-Dokument nachträglich mit „Zahlung durch Verein“ kennzeichnen */
export async function vereinsRechnungMarkieren(v: Verein, id: number): Promise<string[]> {
  const f = await felder(v);
  const d = await f.pl.dokument(id);
  const jetzt = f.folge ? folgeText(await f.pl.feldWert(d, String(f.folge.id)), f.folge.extra_data?.select_options ?? []) : '';
  if (/überweisung\s+an\s+einreicher/i.test(jetzt)) throw new BusinessError(`Dokument ${id} ist als Erstattung an den Einreicher gekennzeichnet. Bitte zuerst in Paperless die Folgeaktion ändern.`);
  if (!await nochOffen(v, f, d)) throw new BusinessError(`Dokument ${id} ist schon bezahlt oder einer Buchung zugeordnet.`);
  if (istZahlungVerein(jetzt)) return [];
  const warnungen = await folgeaktionEintragen(f.pl, id, FOLGEAKTION_VEREIN);
  // ohne Kennzeichen stünde die Rechnung nirgends – dann ist es ein Fehler, keine Warnung
  if (!await gekennzeichnet(await felder(v), await paperless(v).dokument(id))) throw new BusinessError(warnungen.join(' · ') || 'Das Kennzeichen ließ sich in Paperless nicht setzen.');
  return warnungen;
}
