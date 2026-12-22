import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { neuerCode } from './anwesenheit-code.js';
import { abstimmenMoeglich, standAus, type QrStimme } from './beschluss-qr-regeln.js';
import { anwesend, type Ich } from './signatur.js';
import { beschlussHash, ergebnisAus, type Stimme } from './signatur-regeln.js';

/**
 * Abstimmung über einen Beschluss per QR-Code (Migration 205) – direkt aus dem Dialog „Neuer Beschluss“.
 *
 * Ablauf: Der Dialog legt beim Öffnen eine Abstimmung an (abstimmungAnlegen) und zeigt deren QR-Code. Den Wortlaut speichert er
 * laufend als Entwurf (textSetzen) – ab der ersten Stimme ist er gesperrt. Anwesende scannen, melden sich an und stimmen ab
 * (scanStimme); die Sitzungsleitung trägt Anwesende ohne Handy von Hand ein (handStimme). Der Dialog fragt alle paar Sekunden den
 * Stand ab (standLesen, nur Neues seit der letzten Version). Beim Sichern des Beschlusses schließt abschliessen() die Abstimmung,
 * übernimmt die Stimmen samt Kommentar in die digitalen Stimmen des Beschlusses (tco.vs_stimmen) und setzt Ja/Nein/Enthaltung.
 * „Abbrechen“ verwirft die Abstimmung mit allen Stimmen (verwerfen).
 *
 * Abgestimmt wird immer für die Person der Anmeldung; wer abstimmen darf, entscheidet dieselbe Regel wie bei den digitalen Stimmen
 * (signatur.ts anwesend: Teilnehmerliste ohne entschuldigt/fehlt oder Anwesenheitsliste).
 */

interface Abstimmung { id: number; code: string; top_id: number; eintrag_id: number | null; text: string; status: 'OFFEN' | 'GESCHLOSSEN'; version: number;
  sitzung_id: number; sitzung_status: string; sitzung_titel: string; datum: string; top_titel: string; beschluss_nr: string | null }

async function lesen(db: Db, code: string, sperren = false): Promise<Abstimmung> {
  // gleichzeitige Stimmen und das Schließen nacheinander abarbeiten
  if (sperren) await db`select id from tco.vs_abstimmungen where code = ${code} for update`;
  const [r] = await db`
    select a.id, a.code, a.top_id, a.eintrag_id, a.text, a.status, a.version, t.sitzung_id, t.titel as top_titel,
           s.status as sitzung_status, s.titel as sitzung_titel, s.datum::text as datum,
           case when x.nr_jahr is not null then x.nr_lfd || '/' || x.nr_jahr end as beschluss_nr
      from tco.vs_abstimmungen a join tco.vs_tops t on t.id = a.top_id join tco.vs_sitzungen s on s.id = t.sitzung_id
      left join tco.vs_eintraege x on x.id = a.eintrag_id
     where a.code = ${code}`;
  if (!r) throw new BusinessError('Diese Abstimmung gibt es nicht (mehr). Bitte den aktuellen QR-Code scannen.', 404);
  return { id: Number(r.id), code: r.code as string, top_id: Number(r.top_id), eintrag_id: r.eintrag_id == null ? null : Number(r.eintrag_id), text: r.text as string,
    status: r.status as Abstimmung['status'], version: Number(r.version), sitzung_id: Number(r.sitzung_id), sitzung_status: r.sitzung_status as string,
    sitzung_titel: r.sitzung_titel as string, datum: r.datum as string, top_titel: r.top_titel as string, beschluss_nr: (r.beschluss_nr as string | null) ?? null };
}

async function stimmenLesen(db: Db, id: number): Promise<QrStimme[]> {
  return (await db`select adrnr, name, stimme, kommentar, weg, geaendert_am from tco.vs_abstimmung_stimmen where abstimmung_id = ${id} order by geaendert_am, adrnr`)
    .map((r) => ({ adrnr: r.adrnr as string, name: r.name as string, stimme: r.stimme as Stimme, kommentar: (r.kommentar as string | null) ?? null,
      weg: r.weg as QrStimme['weg'], zeit: new Date(r.geaendert_am as string).toISOString() }));
}

/** Stimmberechtigt: Anwesende der Sitzung (Teilnehmerliste ohne entschuldigt/fehlt, Anwesenheitsliste) */
export async function berechtigteLesen(db: Db, sitzungId: number): Promise<{ adrnr: string; name: string }[]> {
  const rows = await db`
    select adrnr, name from tco.vs_teilnehmer where sitzung_id = ${sitzungId} and adrnr is not null and status in ('ANWESEND', 'OFFEN')
    union all
    select a.adrnr, trim(concat_ws(' ', m.vorname, m.nachname)) from tco.vs_anwesenheit a join tco.mitglieder m on m.adrnr = a.adrnr where a.sitzung_id = ${sitzungId}`;
  const m = new Map<string, string>();
  for (const r of rows) if (!m.has(r.adrnr as string)) m.set(r.adrnr as string, (r.name as string) || (r.adrnr as string));
  return [...m].map(([adrnr, name]) => ({ adrnr, name })).sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

const pruefeOffen = (a: Abstimmung) => {
  if (a.status !== 'OFFEN') throw new BusinessError('Die Abstimmung ist beendet – der Beschluss ist gesichert.');
  if (!abstimmenMoeglich(a.sitzung_status)) throw new BusinessError('Abgestimmt wird, während die Sitzung läuft (bis zur Freigabe des Protokolls).');
};
const hoch = (tx: Db, id: number) => tx`update tco.vs_abstimmungen set version = version + 1 where id = ${id}`;

/**
 * Abstimmung zu einem Tagesordnungspunkt anlegen (Dialog öffnet). `eintragId` bei einem bestehenden Beschluss. Liefert den Code.
 * Alte Entwürfe ohne Stimmen räumt sie dabei weg (Dialog geschlossen, ohne zu sichern oder abzubrechen).
 */
export async function abstimmungAnlegen(tx: Db, topId: number, o: { text: string; eintragId: number | null }, wer: string): Promise<string> {
  const [t] = await tx`select t.id, s.status from tco.vs_tops t join tco.vs_sitzungen s on s.id = t.sitzung_id where t.id = ${topId} for update of s`;
  if (!t) throw new BusinessError('Den Tagesordnungspunkt gibt es nicht (mehr).', 404);
  if (!abstimmenMoeglich(t.status as string)) throw new BusinessError('Die Abstimmung per QR-Code ist möglich, während die Sitzung läuft oder das Protokoll im Entwurf ist.');
  if (o.eintragId != null) {
    const [e] = await tx`select art, top_id from tco.vs_eintraege where id = ${o.eintragId}`;
    if (!e || Number(e.top_id) !== topId || e.art !== 'BESCHLUSS') throw new BusinessError('Den Beschluss gibt es nicht (mehr).', 404);
  }
  await tx`delete from tco.vs_abstimmungen a where a.status = 'OFFEN' and a.erstellt_am < now() - interval '12 hours'
             and not exists (select 1 from tco.vs_abstimmung_stimmen s where s.abstimmung_id = a.id)`;
  const code = neuerCode();
  await tx`insert into tco.vs_abstimmungen (code, top_id, eintrag_id, text, erstellt_von) values (${code}, ${topId}, ${o.eintragId}, ${o.text.trim()}, ${wer})`;
  return code;
}

/** Stand für den Dialog; mit `seit` = bekannte Version nur `unveraendert`, wenn sich nichts getan hat */
export async function standLesen(db: Db, code: string, seit?: number | null) {
  const a = await lesen(db, code);
  if (seit != null && seit === a.version) return { version: a.version, unveraendert: true as const };
  const stimmen = await stimmenLesen(db, a.id);
  const berechtigte = await berechtigteLesen(db, a.sitzung_id);
  return { version: a.version, unveraendert: false as const, status: a.status, text: a.text, stimmen, ...standAus(stimmen, berechtigte),
    moeglich: abstimmenMoeglich(a.sitzung_status) };
}

/** Wortlaut des Entwurfs übernehmen – gesperrt, sobald jemand abgestimmt hat */
export async function textSetzen(tx: Db, code: string, text: string): Promise<void> {
  const a = await lesen(tx, code, true);
  if (a.status !== 'OFFEN') throw new BusinessError('Die Abstimmung ist beendet.');
  if (beschlussHash(a.text) === beschlussHash(text)) return;
  const [n] = await tx`select count(*)::int as n from tco.vs_abstimmung_stimmen where abstimmung_id = ${a.id}`;
  if (Number(n.n) > 0) throw new BusinessError('Es wurde bereits abgestimmt – der Wortlaut lässt sich nicht mehr ändern. Zum Ändern die Abstimmung verwerfen (Abbrechen) und neu beginnen.');
  await tx`update tco.vs_abstimmungen set text = ${text.trim()}, version = version + 1 where id = ${a.id}`;
}

async function stimmeSetzen(tx: Db, a: Abstimmung, p: { adrnr: string; name: string }, stimme: Stimme, kommentar: string | null, weg: 'QR' | 'HAND', wer: string, userId: string | null) {
  if (!a.text.trim()) throw new BusinessError('Der Wortlaut des Beschlusses fehlt noch – bitte einen Moment warten und neu laden.');
  await tx`insert into tco.vs_abstimmung_stimmen (abstimmung_id, adrnr, name, stimme, kommentar, weg, erfasst_von, erstellt_von_user)
           values (${a.id}, ${p.adrnr}, ${p.name}, ${stimme}, ${kommentar}, ${weg}, ${wer}, ${userId})
           on conflict (abstimmung_id, adrnr) do update set stimme = excluded.stimme, kommentar = excluded.kommentar, weg = excluded.weg,
             geaendert_am = now(), erfasst_von = excluded.erfasst_von, erstellt_von_user = excluded.erstellt_von_user`;
  await hoch(tx, a.id);
}

/** Sitzungsleitung trägt für eine anwesende Person ein (ohne Handy); `stimme` null nimmt die Stimme zurück */
export async function handStimme(tx: Db, code: string, adrnr: string, stimme: Stimme | null, kommentar: string | null, wer: string): Promise<string> {
  const a = await lesen(tx, code, true);
  pruefeOffen(a);
  if (stimme == null) {
    await tx`delete from tco.vs_abstimmung_stimmen where abstimmung_id = ${a.id} and adrnr = ${adrnr}`;
    await hoch(tx, a.id);
    return 'Stimme entfernt.';
  }
  const p = await anwesend(tx, a.sitzung_id, adrnr);
  if (!p) throw new BusinessError('Von Hand eintragen lassen sich nur Anwesende dieser Sitzung.');
  await stimmeSetzen(tx, a, { adrnr, name: p.name }, stimme, kommentar, 'HAND', wer, null);
  return `Stimme von ${p.name} eingetragen.`;
}

/** Seite nach dem Scannen: Sitzung, Wortlaut, eigene Stimme */
export async function scanLesen(db: Db, code: string, ich: Ich | null) {
  const a = await lesen(db, code);
  const darf = ich ? !!(await anwesend(db, a.sitzung_id, ich.adrnr)) : false;
  const [m] = ich ? await db`select stimme, kommentar from tco.vs_abstimmung_stimmen where abstimmung_id = ${a.id} and adrnr = ${ich.adrnr}` : [];
  return {
    sitzung: { titel: a.sitzung_titel, datum: a.datum }, top: a.top_titel, text: a.text, status: a.status, beschluss_nr: a.beschluss_nr,
    moeglich: a.status === 'OFFEN' && abstimmenMoeglich(a.sitzung_status), mitglied: ich?.name ?? null, darf,
    meine: m ? { stimme: m.stimme as Stimme, kommentar: (m.kommentar as string | null) ?? null } : null,
  };
}

/** Eigene Stimme per QR-Code – `ich` kommt aus der Anmeldung; bis zum Schließen änderbar */
export async function scanStimme(tx: Db, code: string, ich: Ich, stimme: Stimme, kommentar: string | null): Promise<string> {
  const a = await lesen(tx, code, true);
  pruefeOffen(a);
  const p = await anwesend(tx, a.sitzung_id, ich.adrnr);
  if (!p) throw new BusinessError('Abstimmen können nur Anwesende dieser Sitzung – bitte zuerst die Anwesenheit bestätigen oder bei der Sitzungsleitung melden.', 403);
  const [vorher] = await tx`select 1 from tco.vs_abstimmung_stimmen where abstimmung_id = ${a.id} and adrnr = ${ich.adrnr}`;
  await stimmeSetzen(tx, a, { adrnr: ich.adrnr, name: p.name || ich.name }, stimme, kommentar, 'QR', ich.name, ich.userId);
  const t = stimme === 'JA' ? 'Ja' : stimme === 'NEIN' ? 'Nein' : 'Enthaltung';
  return vorher ? `Deine Stimme ist geändert: „${t}“.` : `Danke – deine Stimme „${t}“ ist gezählt.`;
}

/** Abbrechen im Dialog: Abstimmung samt Stimmen verwerfen (nur solange sie offen ist) */
export async function verwerfen(tx: Db, code: string): Promise<void> {
  await tx`delete from tco.vs_abstimmungen where code = ${code} and status = 'OFFEN'`;
}

/**
 * Beim Sichern des Beschlusses: Abstimmung schließen, Stimmen in die digitalen Stimmen des Beschlusses übernehmen und die Zahlen
 * setzen. `ergebnis` = Auswahl im Dialog (leer = aus den Stimmen). Ohne Stimmen bleibt es bei den Zahlen aus dem Dialog.
 */
export async function abschliessen(tx: Db, code: string, eintragId: number, ergebnis: 'ANGENOMMEN' | 'ABGELEHNT' | null | undefined, wer: string)
  : Promise<{ ja: number; nein: number; enthaltung: number } | null> {
  const a = await lesen(tx, code, true);
  if (a.status !== 'OFFEN') throw new BusinessError('Diese Abstimmung ist bereits abgeschlossen.');
  const [e] = await tx`select id, top_id, art, text from tco.vs_eintraege where id = ${eintragId}`;
  if (!e || Number(e.top_id) !== a.top_id || e.art !== 'BESCHLUSS' || (a.eintrag_id != null && a.eintrag_id !== eintragId)) {
    throw new BusinessError('Die Abstimmung gehört zu einem anderen Beschluss.');
  }
  const stimmen = await stimmenLesen(tx, a.id);
  if (!stimmen.length) {
    await tx`delete from tco.vs_abstimmungen where id = ${a.id}`;
    return null;
  }
  const h = beschlussHash(e.text as string);
  if (beschlussHash(a.text) !== h) {
    throw new BusinessError('Der Wortlaut wurde geändert, nachdem schon abgestimmt wurde. Bitte den abgestimmten Wortlaut sichern oder die Abstimmung verwerfen.');
  }
  for (const s of stimmen) {
    await tx`insert into tco.vs_stimmen (eintrag_id, adrnr, name, stimme, text_hash, weg, kommentar)
             values (${eintragId}, ${s.adrnr}, ${s.name}, ${s.stimme}, ${h}, ${s.weg}, ${s.kommentar})`;
  }
  const n = (x: Stimme) => stimmen.filter((s) => s.stimme === x).length;
  const z = { ja: n('JA'), nein: n('NEIN'), enthaltung: n('ENTHALTUNG') };
  await tx`update tco.vs_eintraege set ja = ${z.ja}, nein = ${z.nein}, enthaltung = ${z.enthaltung}, ergebnis = ${ergebnis ?? ergebnisAus(z.ja, z.nein)} where id = ${eintragId}`;
  await tx`update tco.vs_abstimmungen set status = 'GESCHLOSSEN', eintrag_id = ${eintragId}, geschlossen_am = now(), geschlossen_von = ${wer}, version = version + 1 where id = ${a.id}`;
  return z;
}
