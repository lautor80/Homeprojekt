import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { condense, zahl } from '../format.js';
import { teilnahmeKonto } from '../fi/kontenfindung-werte.js';
import { anmeldungOffen, meineGruppen, type Event } from './logik.js';
import { GEBUEHR_TEXT, gebuehrPlanen, type GebuehrForderung } from './regeln.js';

/**
 * Vereinskalender – Teilnahmegebühr und Helferplan.
 *
 * Teilnahmegebühr: Betrag je Person an der Veranstaltung (Begleitpersonen zählen mit). „Stellen“ macht aus jeder Zusage eine
 * sonstige Forderung (tco.soll_forderungen, Quelle VERANSTALTUNG, Bezug = Nummer der Veranstaltung) – eingezogen wird sie mit
 * dem nächsten Lauf der Sollstellung (Haken „Sonstige Forderungen“). Hier wird nichts gebucht.
 *
 * Helferplan: Aufgaben bzw. Schichten mit der Zahl der gesuchten Helfer. Mitglieder, für die die Veranstaltung gilt, tragen
 * sich selbst ein und wieder aus; die Pflege trägt auch andere ein.
 */

const QUELLE = 'VERANSTALTUNG';
const personName = (m: { vorname?: string | null; nachname?: string | null }) => condense(`${m.vorname ?? ''} ${m.nachname ?? ''}`);

// ---------------------------------------------------------------- Teilnahmegebühr

/** Gebühr und Erlöskonto der Veranstaltung sichern (leer = keine Gebühr) */
export async function gebuehrSichern(tx: Db, eventId: number, gebuehr: number | null, konto: string | null) {
  const k = condense(konto ?? '') || null;
  if (gebuehr != null && !(gebuehr > 0 && gebuehr <= 10000)) throw new BusinessError('Bitte die Teilnahmegebühr je Person angeben (leer = keine Gebühr).');
  if (k) {
    const [da] = await tx`select 1 from tco.fikonten where konto = ${k}`;
    if (!da) throw new BusinessError(`Das Erlöskonto ${k} gibt es im Kontenstamm nicht.`);
  }
  await tx`update tco.kal_events set gebuehr = ${gebuehr}, gebuehr_konto = ${gebuehr != null ? k : null} where id = ${eventId}`;
}

async function forderungenLesen(db: Db, eventId: number): Promise<GebuehrForderung[]> {
  return (await db`select id, adrnr, betrag::float8 as betrag, status, laufid from tco.soll_forderungen
                    where quelle = ${QUELLE} and bezug = ${String(eventId)} and status <> 'STORNIERT'`)
    .map((r) => ({ id: Number(r.id), adrnr: r.adrnr as string, betrag: Number(r.betrag), status: r.status as GebuehrForderung['status'], laufid: (r.laufid as string | null) ?? null }));
}

async function planLesen(db: Db, e: Event) {
  const zusagen = (await db`select a.adrnr, a.begleitung, m.vorname, m.nachname from tco.kal_anmeldungen a left join tco.mitglieder m on m.adrnr = a.adrnr
                             where a.event_id = ${e.id} and a.status = 'ZUSAGE' order by lower(m.nachname), lower(m.vorname), a.adrnr`)
    .map((r) => ({ adrnr: r.adrnr as string, name: personName(r) || (r.adrnr as string), begleitung: Number(r.begleitung) }));
  const forderungen = await forderungenLesen(db, e.id);
  const fremd = forderungen.filter((f) => !zusagen.some((z) => z.adrnr === f.adrnr)).map((f) => f.adrnr);
  const namen = new Map((await db`select adrnr, vorname, nachname from tco.mitglieder where adrnr = any(${fremd}::text[])`).map((m) => [m.adrnr as string, personName(m)]));
  return gebuehrPlanen(e.gebuehr ?? 0, zusagen, forderungen, namen);
}

/** Stand der Teilnahmegebühren einer Veranstaltung */
export async function gebuehrenLesen(db: Db, e: Event) {
  const zeilen = e.gebuehr ? await planLesen(db, e) : [];
  const neu = zeilen.filter((z) => z.status === 'NEU');
  return {
    gebuehr: e.gebuehr ?? null, konto: e.gebuehr_konto ?? null, anmeldung_laeuft: anmeldungOffen(e) === null,
    zeilen: zeilen.map((z) => ({ ...z, status_text: GEBUEHR_TEXT[z.status] })), neu: neu.length, neu_betrag: Math.round(neu.reduce((s, z) => s + z.betrag, 0) * 100) / 100,
  };
}

/**
 * Teilnahmegebühren stellen: je Zusage ohne Forderung eine Forderung. Solange die Anmeldung noch läuft, nur mit
 * ausdrücklicher Bestätigung (es können sich noch Personen an- oder abmelden).
 */
export async function gebuehrenStellen(tx: Db, e: Event, bestaetigt: boolean, benutzer: string): Promise<{ anzahl: number; summe: number; text: string }> {
  if (!e.gebuehr) throw new BusinessError('Für diese Veranstaltung ist keine Teilnahmegebühr festgelegt.');
  // ohne eigenes Erlöskonto gilt das Standardkonto der Kontenfindung
  const konto = await teilnahmeKonto(tx, e.gebuehr_konto);
  if (!konto) throw new BusinessError('Bitte zuerst in der Veranstaltung das Erlöskonto der Teilnahmegebühr festlegen (oder das Standardkonto in Einstellungen → Kontenfindung).');
  if (e.abgesagt) throw new BusinessError('Die Veranstaltung ist abgesagt – es wird keine Gebühr gestellt.');
  if (anmeldungOffen(e) === null && !bestaetigt) throw new BusinessError('Die Anmeldung läuft noch – es können sich noch Personen an- oder abmelden. Bitte ausdrücklich bestätigen, dass trotzdem gestellt werden soll.');
  await tx`select pg_advisory_xact_lock(hashtext('tco.soll_forderungen'))`;
  const neu = (await planLesen(tx, e)).filter((z) => z.status === 'NEU');
  if (!neu.length) throw new BusinessError('Es gibt keine Teilnahmegebühren, die noch gestellt werden können.');
  const text = `Teilnahme ${e.titel}`.slice(0, 60);
  for (const z of neu) {
    await tx`insert into tco.soll_forderungen (adrnr, quelle, bezug, text, betrag, konto, erfasst_von)
             values (${z.adrnr}, ${QUELLE}, ${String(e.id)}, ${text}, ${z.betrag}, ${konto}, ${benutzer})`;
  }
  const summe = Math.round(neu.reduce((s, z) => s + z.betrag, 0) * 100) / 100;
  return { anzahl: neu.length, summe, text: `${neu.length} Teilnahmegebühr${neu.length === 1 ? '' : 'en'} über zusammen ${zahl(summe)} € gestellt – sie stehen im Vorschlag der nächsten Sollstellung („Sonstige Forderungen“).` };
}

/** Gestellte Gebühr zurücknehmen (abgesagt, Begleitung geändert) – nur, solange sie in keinem Lauf steht und nicht bezahlt ist */
export async function gebuehrZuruecknehmen(tx: Db, eventId: number, forderungId: number): Promise<string> {
  const [f] = await tx`select status, laufid from tco.soll_forderungen where id = ${forderungId} and quelle = ${QUELLE} and bezug = ${String(eventId)} for update`;
  if (!f || f.status === 'STORNIERT') throw new BusinessError('Forderung nicht gefunden.', 404);
  if (f.laufid) throw new BusinessError(`Die Forderung steht im Lastschriftlauf ${Number(f.laufid)} – bitte zuerst den Lauf in der Sollstellung stornieren.`);
  if (f.status === 'BEZAHLT') throw new BusinessError('Die Forderung ist bereits bezahlt.');
  await tx`update tco.soll_forderungen set status = 'STORNIERT', geaendert_am = now() where id = ${forderungId}`;
  return 'Teilnahmegebühr zurückgenommen.';
}

// ---------------------------------------------------------------- Helferplan

export interface HelferAufgabe {
  id: number; titel: string; zeit: string | null; anzahl: number; besetzt: number;
  /** Namen der Eingetragenen – leer, wenn Mitglieder die Teilnehmer nicht sehen dürfen */
  namen: string[];
  /** ich selbst bin eingetragen */
  ich: boolean;
  /** nur mit Pflegerecht: Eingetragene mit Adressnummer */
  helfer: { adrnr: string; name: string }[];
}

export async function helferLesen(db: Db, e: Event, o: { adrnr: string | null; alles: boolean }): Promise<HelferAufgabe[]> {
  const aufgaben = await db`select id, titel, zeit, anzahl from tco.kal_helfer_aufgaben where event_id = ${e.id} order by sortierung, id`;
  if (!aufgaben.length) return [];
  const helfer = await db`select h.aufgabe_id, h.adrnr, m.vorname, m.nachname from tco.kal_helfer h left join tco.mitglieder m on m.adrnr = h.adrnr
                           where h.aufgabe_id = any(${aufgaben.map((a) => Number(a.id))}::int[]) order by h.eingetragen_am, h.adrnr`;
  return aufgaben.map((a) => {
    const h = helfer.filter((x) => Number(x.aufgabe_id) === Number(a.id)).map((x) => ({ adrnr: x.adrnr as string, name: personName(x) || (x.adrnr as string) }));
    return {
      id: Number(a.id), titel: a.titel as string, zeit: (a.zeit as string | null) ?? null, anzahl: Number(a.anzahl), besetzt: h.length,
      namen: o.alles || e.teilnehmer_sichtbar ? h.map((x) => x.name) : [], ich: !!o.adrnr && h.some((x) => x.adrnr === o.adrnr), helfer: o.alles ? h : [],
    };
  });
}

/** Aufgaben des Helferplans sichern: vorhandene (mit id) ändern, neue anlegen, fehlende löschen – samt ihren Einträgen */
export async function helferAufgabenSichern(tx: Db, eventId: number, liste: { id?: number | null; titel: string; zeit?: string | null; anzahl: number }[]): Promise<string> {
  const vorhanden = new Set((await tx`select id from tco.kal_helfer_aufgaben where event_id = ${eventId} for update`).map((r) => Number(r.id)));
  const bleibt = new Set<number>();
  let n = 0;
  for (const a of liste) {
    const titel = condense(a.titel);
    if (!titel) throw new BusinessError('Bitte jeder Aufgabe einen Titel geben.');
    if (!Number.isInteger(a.anzahl) || a.anzahl < 1 || a.anzahl > 200) throw new BusinessError(`„${titel}“: Bitte die Zahl der gesuchten Helfer angeben (1 bis 200).`);
    const zeit = condense(a.zeit ?? '') || null;
    if (a.id) {
      if (!vorhanden.has(a.id)) throw new BusinessError('Aufgabe nicht gefunden.', 404);
      await tx`update tco.kal_helfer_aufgaben set titel = ${titel}, zeit = ${zeit}, anzahl = ${a.anzahl}, sortierung = ${n} where id = ${a.id}`;
      bleibt.add(a.id);
    } else {
      await tx`insert into tco.kal_helfer_aufgaben (event_id, titel, zeit, anzahl, sortierung) values (${eventId}, ${titel}, ${zeit}, ${a.anzahl}, ${n})`;
    }
    n++;
  }
  const weg = [...vorhanden].filter((id) => !bleibt.has(id));
  if (weg.length) await tx`delete from tco.kal_helfer_aufgaben where id = any(${weg}::int[])`;
  return liste.length ? `Helferplan gesichert (${liste.length} Aufgabe${liste.length === 1 ? '' : 'n'}).` : 'Helferplan entfernt.';
}

/** Als Helfer eintragen oder austragen – Mitglied selbst oder die Pflege für ein Mitglied */
export async function helferSetzen(tx: Db, e: Event, aufgabeId: number, adrnr: string, dabei: boolean, wer: string, pflege: boolean): Promise<string> {
  const [a] = await tx`select id, titel, anzahl from tco.kal_helfer_aufgaben where id = ${aufgabeId} and event_id = ${e.id} for update`;
  if (!a) throw new BusinessError('Aufgabe nicht gefunden.', 404);
  if (!dabei) {
    await tx`delete from tco.kal_helfer where aufgabe_id = ${aufgabeId} and adrnr = ${adrnr}`;
    return `Aus „${a.titel}“ ausgetragen.`;
  }
  if (!pflege) {
    if (e.abgesagt) throw new BusinessError('Die Veranstaltung ist abgesagt.');
    if (new Date(e.ende ?? e.beginn) < new Date()) throw new BusinessError('Die Veranstaltung ist vorbei.');
    if (e.gruppen.length && !(await meineGruppen(tx, adrnr)).some((g) => e.gruppen.includes(g))) throw new BusinessError('Diese Veranstaltung ist nur für Mitglieder bestimmter Gruppen.', 403);
  }
  const [m] = await tx`select 1 from tco.mitglieder where adrnr = ${adrnr}`;
  if (!m) throw new BusinessError('Mitglied nicht gefunden.');
  const [s] = await tx`select count(*)::int as n from tco.kal_helfer where aufgabe_id = ${aufgabeId} and adrnr <> ${adrnr}`;
  if (Number(s.n) >= Number(a.anzahl) && !pflege) throw new BusinessError(`„${a.titel}“ ist schon besetzt – danke! Vielleicht passt eine andere Aufgabe.`);
  await tx`insert into tco.kal_helfer (aufgabe_id, adrnr, eingetragen_von) values (${aufgabeId}, ${adrnr}, ${wer}) on conflict do nothing`;
  return `Für „${a.titel}“ eingetragen – danke!`;
}
