/**
 * „Offene Rechnungen“ im Zahlungslauf (Torsten, 01.01.2027): alle Eingangsrechnungen aus Paperless, die noch keiner Buchung zugeordnet
 * sind, mit Zahlungsart und Termin. Lastschrift = Merkposten bis zur Abbuchung, Überweisung = „Neue Überweisung“ mit vorbelegten Daten.
 * Gebucht wird hier nichts, und überwiesen wird nur, was ein Mensch auswählt.
 *
 * Vorschlag der Zahlungsart: zuerst das Dokument, dann die gemerkte Wahl für den Absender. Widersprechen sie sich, entscheidet der Mensch.
 * Erledigt ist eine Rechnung, sobald ihr Beleg an einer Buchung hängt (fipapermap) – wird das gelöst, ist sie wieder offen.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import { addTage, condense, heute, runden } from '../format.js';
import { belegAus, offeneDokumente, type OffenerBeleg } from '../fi/belege.js';
import { nenntAbsender } from '../fi/belegauto.js';
import { folgeText } from '../fi/ueberweisung-regeln.js';
import { plAktiv, type Db, type Verein } from '../verein.js';
import { belegVorschlag, type Vorschlag } from './beleg-lesen.js';
import { eRechnungStatus, type Wer } from './logik.js';
import { lastschriftImText, schonBezahltImText, terminImText, ueberweisungImText } from './rechnung-lesen.js';
import { ausgeblieben, bankStand, ZIEL_TAGE } from './rechnung-stand.js';
import { felder, nochOffen, vereinsBeleg, vereinsRechnungen, vereinsRechnungStatus } from './vereinsrechnung.js';

export type Weg = 'LASTSCHRIFT' | 'UEBERWEISUNG' | 'NICHTS';
export const WEG_TEXT: Record<Weg, string> = { LASTSCHRIFT: 'Lastschrift', UEBERWEISUNG: 'Überweisung', NICHTS: 'nichts zu zahlen' };
export type Stand = 'ENTSCHEIDEN' | 'ERWARTET' | 'AUSGEBLIEBEN' | 'UEBERWEISEN' | 'BEREIT' | 'IM_LAUF' | 'BEZAHLT' | 'NICHTS';
export interface OffeneRechnung {
  /** DOK = Beleg aus dem Lesestand, VEREIN = nur als Überweisung geführt (negative Nummer = ohne Beleg), ERE = E-Rechnung, die nicht in Paperless liegt */
  art: 'DOK' | 'VEREIN' | 'ERE'; id: number; absender: string; titel: string; datum: string | null; betrag: number | null;
  stand: Stand; weg: Weg | null; vorschlag: { weg: Weg | null; grund: string } | null;
  /** erwartete Abbuchung bzw. Fälligkeit; `geschaetzt`: steht weder im Beleg noch wurde sie eingetragen */
  termin: string | null; geschaetzt: boolean; lauf: number | null; grund: string | null; erechnung: number | null;
  /** der Beleg hängt schon an einer Buchung */
  gebucht?: boolean;
}
export interface Zahlung { datum: string; betrag: number; text: string }

/** so viele neue Belege liest ein Aufruf ganz (Datei holen, QR-Code suchen); der Rest folgt beim nächsten */
const LESEN_JE_LAUF = 10;
const absenderKey = (s: string) => condense(s).toLowerCase();

/** Zahlungsart laut Dokument; eine Abbuchung geht vor, weil eine Überweisung dann doppelt wäre */
export function wegAusBeleg(text: string, v: Pick<Vorschlag, 'quelle' | 'daten' | 'hinweise'>): { weg: Weg | null; grund: string | null } {
  if (v.hinweise.some((h) => /Gutschrift/.test(h.text))) return { weg: 'NICHTS', grund: 'Das Dokument ist eine Gutschrift.' };
  if (lastschriftImText(text)) return { weg: 'LASTSCHRIFT', grund: 'Laut Beleg wird der Betrag abgebucht.' };
  if (schonBezahltImText(text)) return { weg: 'NICHTS', grund: 'Laut Beleg ist die Rechnung schon bezahlt.' };
  if (v.quelle === 'ERECHNUNG') return { weg: 'UEBERWEISUNG', grund: 'Die E-Rechnung nennt ein Konto für die Überweisung.' };
  if (v.quelle === 'QR') return { weg: 'UEBERWEISUNG', grund: 'Auf dem Beleg steht ein QR-Code zum Überweisen.' };
  if (v.daten.iban && ueberweisungImText(text)) return { weg: 'UEBERWEISUNG', grund: 'Der Beleg bittet um eine Überweisung.' };
  return { weg: null, grund: null };
}

/** Vorschlag aus Dokument und gemerkter Wahl; bei Widerspruch ohne Zahlungsart, aber mit beiden Angaben */
export function vorschlagen(beleg: { weg: Weg | null; grund: string | null }, gemerkt: Weg | null): { weg: Weg | null; grund: string } | null {
  if (beleg.weg && gemerkt && beleg.weg !== gemerkt) return { weg: null, grund: `${beleg.grund} Für diesen Absender gemerkt ist aber: ${WEG_TEXT[gemerkt]}.` };
  if (beleg.weg) return { weg: beleg.weg, grund: beleg.grund ?? '' };
  return gemerkt ? { weg: gemerkt, grund: `Für diesen Absender gemerkt: ${WEG_TEXT[gemerkt]}.` } : null;
}

/** nächste Abbuchung nach dem Muster des Vorjahres: frühester Zahltag + 1 Jahr, der 5 Tage vor bis 100 Tage nach dem Beleg liegt */
export function terminAusHistorie(datum: string, zahlungen: Zahlung[]): string | null {
  return zahlungen.map((z) => `${Number(z.datum.slice(0, 4)) + 1}${z.datum.slice(4)}`.replace(/-02-29$/, '-02-28'))
    .filter((t) => t >= addTage(datum, -5) && t <= addTage(datum, 100)).sort()[0] ?? null;
}

/** eigene Ausgangsrechnung („2026_164_Name“, „2026.164“), wenn es die Nummer im Portal gibt */
export function eigeneRechnung(titel: string, nummern: Set<string>): boolean {
  const m = /^\s*(20\d{2})[_.\s-]?(\d{1,4})(?!\d)/.exec(titel);
  return !!m && nummern.has(`${m[1]}_${m[2].padStart(3, '0')}`);
}

/** Kontoauszug (auch einer, den der Bankimport noch nicht kennt): nie eine Rechnung, obwohl er Überweisungen und IBANs nennt */
export const istKontoauszug = (titel: string): boolean => /(?<!\p{L})Kontoausz[uü]g/iu.test(titel);

/** Abbuchungen und Überweisungen der letzten gut zwei Jahre, neueste zuerst; stornierte und doppelte nicht */
async function zahlungenLesen(db: Db): Promise<Zahlung[]> {
  const rows = await db`
    select b.datum::text as datum, (b.haben - coalesce(b.soll, 0))::float8 as betrag, b.text from tco.fibuchungen b join tco.fikonten k on k.konto = b.konto and k.kennzahl = 'BA'
     where b.posnr = 0 and coalesce(b.haben, 0) > coalesce(b.soll, 0) and b.datum >= current_date - 800 and b.storno_zu is null
       and not exists (select 1 from tco.fibuchungen s where s.storno_zu = b.internenr) order by b.datum desc`;
  const schon = new Set<string>();
  return rows.map((r) => ({ datum: r.datum as string, betrag: runden(Number(r.betrag)), text: (r.text as string | null) ?? '' }))
    .filter((z) => { const k = `${z.datum}|${z.betrag}|${z.text}`; if (schon.has(k)) return false; schon.add(k); return true; });
}
const vonAbsender = (alle: Zahlung[], absender: string) => (absender ? alle.filter((z) => nenntAbsender(absender, z.text)) : []);

export interface Ausgeblendet { eigene: number; gutschriften: number; andere: number }

/** Lesestand aus Paperless auffrischen: neue Belege lesen, erledigte abmelden. `ausgeblendet`: was keine Eingangsrechnung zum Zahlen ist */
export async function rechnungenAuffrischen(v: Verein, db: Db, eigeneKonten: string[]): Promise<{ offen: number; gelesen: number; ausgeblendet: Ausgeblendet }> {
  const f = await felder(v);
  const docs = await offeneDokumente(v);
  const nummern = new Set((await db`select rgnr_txt from tco.rgkopf`).map((r) => r.rgnr_txt as string));
  const fremd = new Set((await db`
    select ltrim(doknr, '0') as d from tco.rgkopf where doknr is not null union select doc_id::text from tco.jt_doku where doc_id is not null union select doc_id::text from tco.bank_auszug where doc_id is not null
    union select doc_id::text from tco.vz_belege where doc_id is not null union select doc_id::text from tco.fikassensturz where doc_id is not null`).map((r) => r.d as string));
  const gebucht = new Set((await db`select ltrim(doknr, '0') as d from tco.fipapermap`).map((r) => r.d as string));
  const stand = new Map((await db`select doc_id, text_laenge from tco.rechnung_gelesen`).map((r) => [r.doc_id as number, r.text_laenge as number | null]));
  const aus: Ausgeblendet = { eigene: 0, gutschriften: 0, andere: 0 };
  const offen: number[] = [];
  let gelesen = 0;
  for (const d of docs) {
    const b: OffenerBeleg = await belegAus(v, d);
    if (gebucht.has(String(b.id))) continue;
    if (eigeneRechnung(b.titel, nummern)) { aus.eigene++; continue; }
    if (istKontoauszug(b.titel)) { aus.andere++; continue; }
    if (b.betrag !== null && b.betrag < 0) { aus.gutschriften++; continue; }
    const folge = f.folge ? folgeText(await f.pl.feldWert(d, String(f.folge.id)), f.folge.extra_data?.select_options ?? []) : '';
    // Zeitnachweise, Kontoauszüge …; Erstattungen laufen über „Überweisung an Einreicher“; „gezahlt“ ist erledigt
    if (fremd.has(String(b.id)) || /überweisung\s+an\s+einreicher/i.test(folge) || !await nochOffen(v, f, d)) { aus.andere++; continue; }
    offen.push(b.id);
    const absender = condense(b.korrespondent);
    await db`insert into tco.rechnung_gelesen (doc_id, absender, titel, datum, betrag, offen) values (${b.id}, ${absender}, ${b.titel}, ${b.datum}, ${b.betrag || null}, true)
             on conflict (doc_id) do update set absender = excluded.absender, titel = excluded.titel, datum = excluded.datum, betrag = coalesce(excluded.betrag, tco.rechnung_gelesen.betrag), offen = true, stand_am = now()`;
    const text = String(d.content ?? '');
    if (stand.get(b.id) === text.length || gelesen >= LESEN_JE_LAUF) continue;
    gelesen++;
    const datei = await vereinsBeleg(f, b.id).catch(() => null);
    const g = await belegVorschlag(datei, eigeneKonten, { text, betrag: b.betrag || null, lieferant: absender, titel: b.titel });
    const w = wegAusBeleg(text, g);
    const termin = terminImText(text, b.datum, w.weg === 'LASTSCHRIFT') ?? g.faellig ?? null;
    // ohne Datei (Paperless antwortet gerade nicht) beim nächsten Mal noch einmal lesen
    await db`update tco.rechnung_gelesen set weg = ${w.weg}, grund = ${w.grund}, termin = ${termin}, betrag = coalesce(betrag, ${g.daten.betrag && g.daten.betrag > 0 ? g.daten.betrag : null}),
                    text_laenge = ${datei ? text.length : null} where doc_id = ${b.id}`;
  }
  await db`update tco.rechnung_gelesen set offen = false, stand_am = now() where offen and not (doc_id = any(${offen}))`;
  return { offen: offen.length, gelesen, ausgeblendet: aus };
}

/** Liste „Offene Rechnungen“: Belege aus dem Lesestand, Überweisungen und E-Rechnungen; zuletzt Erledigtes (180 Tage) */
export async function offeneRechnungenLesen(v: Verein, db: Db): Promise<{ rechnungen: OffeneRechnung[]; fehler: string | null }> {
  let fehler: string | null = null;
  const vr = new Map((await vereinsRechnungen(v, db).catch((e: Error) => { fehler = e.message; return []; })).map((r) => [r.id, r]));
  const rows = await db`
    select g.doc_id as id, g.absender, g.titel, g.datum::text as datum, g.betrag::float8 as betrag, g.weg as beleg_weg, g.grund as beleg_grund, g.termin::text as beleg_termin, g.offen,
           z.weg, z.betrag::float8 as z_betrag, z.termin::text as z_termin, a.weg as gemerkt,
           (select min(b.datum)::text from tco.fipapermap m join tco.fibuchungen b on b.internenr = m.internenr where ltrim(m.doknr, '0') = g.doc_id::text) as gebucht
      from tco.rechnung_gelesen g left join tco.rechnung_zahlweg z on z.doc_id = g.doc_id left join tco.rechnung_absender a on a.absender = lower(g.absender)
     where g.offen or g.doc_id = any(${[...vr.keys()]}) or (z.doc_id is not null and g.stand_am > now() - interval '180 days')`;
  const ere = await db`select e.id, e.nummer, e.art, e.lieferant, coalesce(e.faellig_am, e.rechnungsdatum)::text as termin, e.rechnungsdatum::text as datum, e.zahlbetrag::float8 as betrag,
                              e.iban is not null and e.waehrung = 'EUR' and coalesce(e.zahlbetrag, 0) > 0 as mit_bank, e.status, e.status_grund, d.paperless_id,
                              (select max(l.id) from tco.zahlungslauf_positionen p join tco.zahlungslaeufe l on l.id = p.lauf_id where p.quelle = 'RECHNUNG' and p.quelle_ref = e.id::text and l.status <> 'STORNIERT') as lauf
                         from tco.erechnungen e left join tco.eing_dokumente d on d.id = e.dokument_id
                        where e.status = 'OFFEN' or e.status_am > now() - interval '180 days' order by e.id`;
  const ereJe = new Map(ere.filter((e) => e.paperless_id).map((e) => [Number(e.paperless_id), e]));
  const zahlungen = await zahlungenLesen(db);
  const bankBis = await bankStand(db);
  const h = heute();
  const out: OffeneRechnung[] = [];
  const ereDa = new Set<number>();

  for (const r of rows) {
    const id = Number(r.id);
    const x = vr.get(id);
    const e = ereJe.get(id);
    vr.delete(id);
    if (e) ereDa.add(Number(e.id));
    const vorschlag = vorschlagen({ weg: r.beleg_weg, grund: r.beleg_grund }, r.gemerkt as Weg | null);
    const lauf = x?.lauf ?? (e?.lauf ? Number(e.lauf) : null);
    // beim Hochladen als „Zahlung durch Verein“ gekennzeichnet heißt: überweisen
    const weg: Weg | null = r.weg ?? (x?.status === 'PRUEFEN' || x?.status === 'GEPRUEFT' ? 'UEBERWEISUNG' : null);
    let stand: Stand;
    let grund: string | null = x?.status_grund ?? null;
    // „Nichts zu zahlen“ gilt auch, wenn der Beleg an einer Buchung hängt (z. B. Entgelte der Bank)
    if (r.gebucht && x?.status === 'IGNORIERT' && !r.weg) stand = 'NICHTS';
    else if (r.gebucht) { stand = 'BEZAHLT'; grund = `Gebucht am ${(r.gebucht as string).split('-').reverse().join('.')}`; }
    else if (x?.status === 'BEZAHLT' || e?.status === 'BEZAHLT') { stand = 'BEZAHLT'; grund ??= e?.status_grund ?? null; }
    else if (!r.offen && !x) continue;
    else if (r.weg === 'LASTSCHRIFT') { stand = ausgeblieben(r.z_termin, bankBis, h) ? 'AUSGEBLIEBEN' : 'ERWARTET'; grund = null; }
    else if (x?.status === 'IGNORIERT' || (e?.status === 'IGNORIERT' && !x && !r.weg)) { stand = 'NICHTS'; grund ??= e?.status_grund ?? null; }
    else if (lauf) stand = 'IM_LAUF';
    else if (weg === 'UEBERWEISUNG') stand = x?.status === 'GEPRUEFT' || (e?.status === 'OFFEN' && e.mit_bank) ? 'BEREIT' : 'UEBERWEISEN';
    else if (r.gemerkt === 'NICHTS') { stand = 'NICHTS'; grund = 'Für diesen Absender gemerkt: nichts zu zahlen'; }
    else stand = 'ENTSCHEIDEN';
    const artWeg = weg ?? vorschlag?.weg ?? null;
    const ausMuster = !r.z_termin && !r.beleg_termin && artWeg === 'LASTSCHRIFT' && r.datum ? terminAusHistorie(r.datum, vonAbsender(zahlungen, r.absender)) : null;
    const termin = r.z_termin ?? r.beleg_termin ?? ausMuster ?? (artWeg && artWeg !== 'NICHTS' && r.datum ? addTage(r.datum, ZIEL_TAGE) : null);
    out.push({
      art: 'DOK', id, absender: r.absender || x?.lieferant || '', titel: r.titel, datum: r.datum, betrag: (r.weg === 'LASTSCHRIFT' ? r.z_betrag : x?.daten?.betrag) ?? r.betrag,
      stand, weg, vorschlag: stand === 'ENTSCHEIDEN' ? vorschlag : null, termin, geschaetzt: !r.z_termin && !r.beleg_termin, lauf, grund, gebucht: !!r.gebucht, erechnung: e ? Number(e.id) : null,
    });
  }
  // gekennzeichnete Rechnungen mit anderem Dokumenttyp, Überweisungen ohne Beleg, früher Erledigtes
  for (const x of vr.values()) {
    const e = ereJe.get(x.id);
    if (e) ereDa.add(Number(e.id));
    out.push({
      art: 'VEREIN', id: x.id, absender: x.daten?.empfaenger || x.lieferant, titel: x.titel, datum: x.datum, betrag: x.betrag,
      stand: x.status === 'BEZAHLT' ? 'BEZAHLT' : x.status === 'IGNORIERT' ? 'NICHTS' : x.lauf ? 'IM_LAUF' : x.status === 'GEPRUEFT' ? 'BEREIT' : 'UEBERWEISEN',
      weg: 'UEBERWEISUNG', vorschlag: null, termin: null, geschaetzt: false, lauf: x.lauf, grund: x.status_grund, erechnung: e ? Number(e.id) : null,
    });
  }
  for (const e of ere.filter((y) => !ereDa.has(Number(y.id)) && y.art !== 'Gutschrift')) {
    out.push({
      art: 'ERE', id: Number(e.id), absender: e.lieferant, titel: `E-Rechnung ${e.nummer}`, datum: e.datum, betrag: e.betrag,
      stand: e.status === 'BEZAHLT' ? 'BEZAHLT' : e.status === 'IGNORIERT' ? 'NICHTS' : e.lauf ? 'IM_LAUF' : e.mit_bank ? 'BEREIT' : 'ENTSCHEIDEN',
      weg: e.mit_bank ? 'UEBERWEISUNG' : null, vorschlag: null, termin: e.termin, geschaetzt: false, lauf: e.lauf ? Number(e.lauf) : null, grund: e.status_grund, erechnung: Number(e.id),
    });
  }
  const rang: Record<Stand, number> = { AUSGEBLIEBEN: 0, ENTSCHEIDEN: 1, UEBERWEISEN: 2, BEREIT: 2, IM_LAUF: 2, ERWARTET: 3, BEZAHLT: 4, NICHTS: 4 };
  out.sort((a, b) => rang[a.stand] - rang[b.stand] || (rang[a.stand] === 4 ? (b.datum ?? '').localeCompare(a.datum ?? '') : (a.termin ?? a.datum ?? '9').localeCompare(b.termin ?? b.datum ?? '9')));
  return { rechnungen: out, fehler };
}

/** darf der Beleg im Zahlungslauf geöffnet werden? Er steht (oder stand) in der Liste der Buchhaltungsbelege */
export const inListe = async (db: Db, id: number): Promise<boolean> => !!(await db`select 1 from tco.rechnung_gelesen where doc_id = ${id}`).length;

/** für den Dialog: frühere Zahlungen an den Absender und der Tag, an dem eine Abbuchung zu erwarten ist */
export async function rechnungDetail(db: Db, id: number): Promise<{ zahlungen: Zahlung[]; abbuchung: string | null; herkunft: 'BELEG' | 'MUSTER' | 'ZIEL' | null; grund: string | null; bekannt: Weg | null }> {
  const [r] = await db`select g.absender, g.datum::text as datum, g.termin::text as termin, g.grund, a.weg as bekannt
                         from tco.rechnung_gelesen g left join tco.rechnung_absender a on a.absender = lower(g.absender) where g.doc_id = ${id}`;
  if (!r) throw new BusinessError('Diese Rechnung steht nicht in der Liste.', 404);
  const zahlungen = vonAbsender(await zahlungenLesen(db), r.absender as string);
  const muster = r.datum ? terminAusHistorie(r.datum as string, zahlungen) : null;
  const abbuchung = (r.termin as string | null) ?? muster ?? (r.datum ? addTage(r.datum as string, ZIEL_TAGE) : null);
  return { zahlungen: zahlungen.slice(0, 4), abbuchung, herkunft: r.termin ? 'BELEG' : muster ? 'MUSTER' : abbuchung ? 'ZIEL' : null, grund: r.grund as string | null, bekannt: r.bekannt as Weg | null };
}

export interface Entscheidung { weg: Weg | 'BEZAHLT' | 'OFFEN'; betrag: number | null; termin: string | null; grund: string | null; merken: boolean }

/** Zahlungsart festlegen, als bezahlt kennzeichnen oder zurücknehmen (`OFFEN`) */
export async function entscheiden(v: Verein, tx: Db, id: number, e: Entscheidung, wer: Wer): Promise<string> {
  if (wer.claude) throw new BusinessError('Die Zahlungsart legt ein Mensch mit eigener Anmeldung fest, nicht ein API-Schlüssel (Claude).', 403);
  const [g] = await tx`select absender, titel, offen, datum::text as datum, betrag::float8 as betrag from tco.rechnung_gelesen where doc_id = ${id} for update`;
  if (!g) throw new BusinessError('Diese Rechnung steht nicht in der Liste. Bitte neu laden.', 404);
  const name = (g.absender || g.titel) as string;
  const [gebucht] = await tx`select 1 from tco.fipapermap where ltrim(doknr, '0') = ${String(id)} limit 1`;
  // entscheiden geht auch dann (Torsten, 01.01.2027); nur eine Überweisung wäre eine zweite Zahlung
  if (gebucht && e.weg === 'UEBERWEISUNG') throw new BusinessError('Der Beleg hängt schon an einer Buchung, eine Überweisung wäre doppelt. Ist noch etwas zu überweisen, löse zuerst dort die Zuordnung.');
  const [er] = await tx`select e.id, e.status from tco.erechnungen e join tco.eing_dokumente d on d.id = e.dokument_id where d.paperless_id = ${id} limit 1`;
  const [ereLauf] = er ? await tx`select l.id from tco.zahlungslauf_positionen p join tco.zahlungslaeufe l on l.id = p.lauf_id where p.quelle = 'RECHNUNG' and p.quelle_ref = ${String(er.id)} and l.status <> 'STORNIERT'` : [];
  if (ereLauf) throw new BusinessError(`Die Rechnung steht in Zahlungslauf ${ereLauf.id}. Bitte erst den Lauf stornieren.`);
  const [vr] = await tx`select status from tco.vereinsrechnungen where doc_id = ${id}`;
  const status = (s: 'OFFEN' | 'BEZAHLT' | 'IGNORIERT', grund: string | null) => vereinsRechnungStatus(v, tx, id, s, grund, wer, async () => true);
  const ereStatus = async (s: 'OFFEN' | 'BEZAHLT' | 'IGNORIERT', grund: string | null) => { if (er && er.status !== s) await eRechnungStatus(tx, Number(er.id), s, grund, wer.name); };
  const wegSpeichern = (weg: 'LASTSCHRIFT' | 'UEBERWEISUNG', betrag: number | null, termin: string | null) => tx`
    insert into tco.rechnung_zahlweg (doc_id, weg, betrag, termin, von) values (${id}, ${weg}, ${betrag}, ${termin}, ${wer.name})
    on conflict (doc_id) do update set weg = excluded.weg, betrag = excluded.betrag, termin = excluded.termin, von = excluded.von, am = now()`;

  if (e.merken && g.absender && e.weg !== 'BEZAHLT' && e.weg !== 'OFFEN') {
    await tx`insert into tco.rechnung_absender (absender, weg, von) values (${absenderKey(g.absender)}, ${e.weg}, ${wer.name})
             on conflict (absender) do update set weg = excluded.weg, von = excluded.von, am = now()`;
  }
  if (e.weg === 'LASTSCHRIFT') {
    if (!e.betrag || !e.termin) throw new BusinessError('Bitte den erwarteten Betrag und den Tag der Abbuchung angeben.');
    await status('IGNORIERT', 'Lastschrift');
    await ereStatus('IGNORIERT', 'Lastschrift');
    await wegSpeichern('LASTSCHRIFT', runden(e.betrag), e.termin);
    return `Merkposten angelegt: ${name} bucht um den ${e.termin.split('-').reverse().join('.')} ab.`;
  }
  if (e.weg === 'NICHTS') {
    await status('IGNORIERT', e.grund || 'Nichts zu zahlen');
    await ereStatus('IGNORIERT', e.grund || 'Nichts zu zahlen');
    await tx`delete from tco.rechnung_zahlweg where doc_id = ${id}`;
    return `${name}: nichts zu zahlen.`;
  }
  if (e.weg === 'BEZAHLT') {
    await status('BEZAHLT', e.grund || 'von Hand gekennzeichnet');
    await ereStatus('BEZAHLT', e.grund || 'von Hand gekennzeichnet');
    return `${name} als bezahlt gekennzeichnet.`;
  }
  if (gebucht) {
    // nur die Entscheidung zurücknehmen: offen ist der Beleg erst wieder, wenn die Buchung ihn freigibt
    await tx`delete from tco.vereinsrechnungen where doc_id = ${id} and status = 'IGNORIERT'`;
    await tx`delete from tco.rechnung_zahlweg where doc_id = ${id}`;
    await tx`delete from tco.rechnung_absender where absender = ${absenderKey(g.absender)} and weg = 'NICHTS'`;
    return `${name}: Entscheidung zurückgenommen. Der Beleg hängt weiter an der Buchung.`;
  }
  if (vr && vr.status !== 'GEPRUEFT') await status('OFFEN', null);
  await ereStatus('OFFEN', null);
  if (e.weg === 'UEBERWEISUNG') { await wegSpeichern('UEBERWEISUNG', null, e.termin); return `${name} wird überwiesen.`; }
  if (vr?.status === 'GEPRUEFT') throw new BusinessError('Die Zahlungsdaten sind schon geprüft. Bitte „Lastschrift“ oder „Nichts zu zahlen“ wählen, wenn nicht überwiesen wird.');
  await tx`delete from tco.rechnung_zahlweg where doc_id = ${id}`;
  // die gemerkte Wahl „nichts zu zahlen“ würde die Rechnung gleich wieder ausblenden
  await tx`delete from tco.rechnung_absender where absender = ${absenderKey(g.absender)} and weg = 'NICHTS'`;
  return `${name} ist wieder offen.`;
}

// ---------------------------------------------------------------- Bankimport
export interface Merkposten { dok: number; absender: string; betrag: number; termin: string }

/** offene Merkposten (erwartete Abbuchungen) für den Belegvorschlag im Bankimport */
export async function merkpostenLesen(db: Db): Promise<Merkposten[]> {
  return (await db`select z.doc_id, g.absender, z.betrag::float8 as betrag, z.termin::text as termin from tco.rechnung_zahlweg z join tco.rechnung_gelesen g on g.doc_id = z.doc_id
                    where z.weg = 'LASTSCHRIFT' and g.offen and not exists (select 1 from tco.fipapermap m where ltrim(m.doknr, '0') = z.doc_id::text)`)
    .map((r) => ({ dok: r.doc_id as number, absender: r.absender as string, betrag: Number(r.betrag), termin: r.termin as string }));
}

const MERK_VOR = 30, MERK_NACH = 45;
/**
 * Merkposten zu einer Abbuchung: gleicher Betrag im Zeitfenster (bei mehreren entscheidet der Name), sonst derselbe Absender mit
 * abweichendem Betrag (höchstens die Hälfte mehr oder weniger) – dann mit Hinweis. Nicht eindeutig → kein Vorschlag.
 */
export function merkpostenFinden(l: Merkposten[], x: { datum: string; betrag: number; text: string }): { merk: Merkposten; abweichung: boolean } | null {
  if (x.betrag >= 0) return null;
  const b = runden(-x.betrag);
  const nah = l.filter((m) => x.datum >= addTage(m.termin, -MERK_VOR) && x.datum <= addTage(m.termin, MERK_NACH));
  const name = (m: Merkposten) => !!m.absender && nenntAbsender(m.absender, x.text);
  const gleich = nah.filter((m) => runden(m.betrag) === b);
  const gleichName = gleich.filter(name);
  if (gleichName.length === 1) return { merk: gleichName[0], abweichung: false };
  if (gleich.length) return gleich.length === 1 ? { merk: gleich[0], abweichung: false } : null;
  const anders = nah.filter((m) => name(m) && Math.abs(m.betrag - b) <= m.betrag / 2);
  return anders.length === 1 ? { merk: anders[0], abweichung: true } : null;
}

/** für Job und Liste: auffrischen, wenn Paperless eingerichtet ist */
export async function auffrischenWennMoeglich(v: Verein, db: Db, eigeneKonten: string[]) {
  return plAktiv(v) ? rechnungenAuffrischen(v, db, eigeneKonten) : null;
}
