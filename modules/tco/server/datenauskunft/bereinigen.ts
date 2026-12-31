/**
 * Bereinigung nach dem Austritt (Torsten, 23.12.2026; docs/tco/datenauskunft.md):
 *
 *   Schritt 1  Kontakt- und Bankdaten entfernen, sobald nichts mehr offen ist. Name, Mitgliedsnummer, Ein- und Austritt bleiben für die
 *              Rechnungen. Der Datensatz ist danach gesperrt: Mitgliederliste und Stammsatz zeigen ihn nur noch der Buchhaltung.
 *   Schritt 2  Nach Ablauf der Aufbewahrungsfrist auch Name und Nummer anonymisieren.
 *
 * Beides läuft nur auf Knopfdruck und ist endgültig. Rechnungen als PDF, Buchungstexte, Belege in Paperless und Datensicherungen
 * bleiben unberührt. Die alten Werte verschwinden auch aus den Änderungsbelegen – sonst stünde die Anschrift dort weiter lesbar.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import { heute } from '../format.js';
import type { Db } from '../verein.js';
import { cfgLesen, fristenLesen } from './logik.js';
import { datText } from './anzeige.js';
import type { FristZeile } from './regeln.js';

/** Schritt 1: Felder des Stammsatzes, die geleert werden */
export const STAMM_FELDER = ['anrede', 'strasse', 'plz', 'ort', 'telefon', 'telefon6', 'email', 'geschlecht', 'geburtsdatum', 'bank1', 'blz1', 'konto1', 'iban1', 'bic1',
  'zahlungsart', 'zahlungsweise', 'abwkontoinh', 'adrnrkih', 'mandatsrefenz', 'einzuglastmandliegtvor', 'strassekih', 'plzkih', 'ortkih', 'emailkih',
  'checkbox1', 'checkbox2', 'checkbox3', 'email_unzustellbar_seit', 'email_unzustellbar_grund', 'email_unzustellbar_adresse', 'email_unzustellbar_quelle'];
/** Schritt 1: Tabellen (Spalte adrnr), deren Zeilen der Person entfallen */
export const LOESCHEN = ['tco.sepa', 'tco.halle_zahlart', 'tco.kommpref', 'tco.vorkasse_person', 'tco.mgnotiz', 'tco.mitglieder_lk', 'tco.sp_profile',
  'tco.kal_gruppe_mitglieder', 'tco.kal_gruppe_ausschluesse', 'tco.kein_glueckwunsch', 'tco.bild_einwilligung_anfrage', 'tco.bild_einwilligung_link'];
/** Schritt 1: Kontaktfelder in anderen Tabellen (Spalte adrnr) */
export const KONTAKT: Record<string, string[]> = {
  'tco.turnier_teilnehmer': ['email', 'telefon'], 'tco.umfrage_teilnahme': ['email'], 'tco.vz_belege': ['email', 'mobil'], 'tco.vs_sitzung_erinnerung': ['email'],
};
/** Schritt 2: mitgeschriebene Namen und Bankdaten – [Tabelle, Spalte mit der Adressnummer, Felder] */
export const NAMEN: [string, string, string[]][] = [
  ['tco.rgkopf', 'adrnr', ['kunde']], ['tco.rgtz', 'adrnr', ['nachname', 'vorname']],
  ['tco.soll_pos', 'adrnr', ['mitglied_name', 'mitglnr']], ['tco.soll_pos', 'zahler_adrnr', ['zahler_name', 'fi_name', 'iban', 'bic', 'mandatsref']],
  ['tco.oz_zahlungen', 'adrnr', ['name']], ['tco.platz_vorkasse', 'adrnr', ['kunde']], ['tco.abo_wunsch', 'adrnr', ['name']],
  ['tco.turnier_teilnehmer', 'adrnr', ['vorname', 'nachname']], ['tco.umfrage_teilnahme', 'adrnr', ['name']], ['tco.inv_ausleihe', 'adrnr', ['name']],
  ['tco.verleih_reservierung', 'adrnr', ['name']], ['tco.sb_verrechnung', 'adrnr', ['spieler']], ['tco.da_protokoll', 'adrnr', ['name']],
  ['tco.bild_einwilligung', 'adrnr', ['von']], ['tco.zuw_kopf', 'adrnr', ['spender_name', 'spender_anschrift', 'spender_email']],
];
export const ANONYM = 'Anonymisiert';

export type SchrittStatus = 'BEREIT' | 'WARTET' | 'HINDERNIS' | 'ERLEDIGT';
export interface Bereinigung { schritt1: SchrittStatus; gruende1: string[]; ab1: string; bereinigt_am: string | null; schritt2: SchrittStatus; gruende2: string[]; anonymisiert_am: string | null }
export type Zeile = FristZeile & Bereinigung;

/** Datum + n Monate (Monatsende wird gehalten) */
export function plusMonate(d: string, n: number): string {
  const [j, m, t] = d.split('-').map(Number);
  const ziel = new Date(Date.UTC(j, m - 1 + n, 1));
  const letzter = new Date(Date.UTC(ziel.getUTCFullYear(), ziel.getUTCMonth() + 1, 0)).getUTCDate();
  return `${ziel.getUTCFullYear()}-${String(ziel.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(t, letzter)).padStart(2, '0')}`;
}
const zahl = (n: number, eins: string, viele: string) => (n ? [`${n} ${n === 1 ? eins : viele}`] : []);

/** Übersicht: Fristen und beide Schritte je ausgetretenem Mitglied */
export async function bereinigungLesen(db: Db, h = heute()) {
  const f = await fristenLesen(db, h);
  const { wartezeit_monate } = await cfgLesen(db);
  const rows = await db`
    with b as (select mb.adrnr, mb.benutzer_id from tco.mitglied_benutzer mb)
    select m.adrnr, to_char(d.bereinigt_am at time zone 'Europe/Berlin', 'YYYY-MM-DD') as bereinigt, to_char(d.anonymisiert_am at time zone 'Europe/Berlin', 'YYYY-MM-DD') as anonym,
           (select count(*) from tco.soll_forderungen x where x.adrnr = m.adrnr and x.status = 'OFFEN')::int as forderungen,
           (select count(*) from tco.platz_vorkasse x where x.adrnr = m.adrnr and x.status = 'OFFEN')::int as vorkasse,
           (select count(*) from tco.mitglieder x where x.adrnrkih = m.adrnr and x.adrnr <> m.adrnr and (x.austritt is null or x.austritt >= ${h}::date))::int as zahlt_fuer,
           (select count(*) from b join tco.bookings k on k.benutzer_id = b.benutzer_id where b.adrnr = m.adrnr and k.datum >= ${h}::date and coalesce(k.status, '') not in ('2', '4')
              and not exists (select 1 from b y join tco.mitglieder z on z.adrnr = y.adrnr where y.benutzer_id = b.benutzer_id and z.austritt is null))::int as buchungen,
           (select count(*) from b join core.user_roles r on r.user_id = b.benutzer_id where b.adrnr = m.adrnr and r.role_id not in ('MITGLIED', 'HALLENNUTZER')
              and not exists (select 1 from b y join tco.mitglieder z on z.adrnr = y.adrnr where y.benutzer_id = b.benutzer_id and z.austritt is null))::int as rollen,
           (select count(*) from tco.spo_sponsoren x where x.adrnr = m.adrnr and x.aktiv)::int as sponsor,
           coalesce((select a.trainer from tco.mitgliedera a where a.adrnr = m.adrnr), false) as trainer,
           greatest((select max(jahr) from tco.rgkopf x where x.adrnr = m.adrnr), (select max(extract(year from datum)) from tco.vz_belege x where x.adrnr = m.adrnr),
                    (select max(jahr) from tco.zuw_kopf x where x.adrnr = m.adrnr))::int as beleg_jahr
      from tco.mitglieder m left join tco.da_bereinigt d on d.adrnr = m.adrnr where m.adrnr = any(${f.zeilen.map((z) => z.adrnr)})`;
  const zu = new Map(rows.map((r) => [r.adrnr as string, r]));
  const jahr = Number(h.slice(0, 4));
  const zeilen: Zeile[] = f.zeilen.map((z) => {
    const r = zu.get(z.adrnr)!;
    const ab1 = plusMonate(z.austritt, wartezeit_monate);
    const gruende1 = [...z.hindernisse, ...zahl(r.forderungen, 'offene Forderung', 'offene Forderungen'), ...zahl(r.vorkasse, 'offene Vorkasse', 'offene Vorkassen'),
      ...zahl(r.zahlt_fuer, 'aktives Mitglied, für das die Person zahlt', 'aktive Mitglieder, für die die Person zahlt'), ...zahl(r.buchungen, 'künftige Platzbuchung', 'künftige Platzbuchungen'),
      ...(r.rollen ? ['Portal-Benutzer mit weiteren Rollen'] : []), ...(r.sponsor ? ['als Sponsor verknüpft'] : []), ...(r.trainer ? ['als Trainer hinterlegt'] : [])];
    const schritt1: SchrittStatus = r.bereinigt ? 'ERLEDIGT' : gruende1.length ? 'HINDERNIS' : h < ab1 ? 'WARTET' : 'BEREIT';
    const belegFrei = r.beleg_jahr ? r.beleg_jahr + f.frist_jahre + 1 : 0;
    const gruende2 = [...(r.bereinigt ? [] : ['Kontaktdaten noch nicht entfernt']), ...(z.abgelaufen && belegFrei > jahr ? [`Rechnung oder Beleg aus ${r.beleg_jahr}, aufzubewahren bis 31.12.${belegFrei - 1}`] : [])];
    const schritt2: SchrittStatus = r.anonym ? 'ERLEDIGT' : !z.abgelaufen ? 'WARTET' : gruende2.length || gruende1.length ? 'HINDERNIS' : 'BEREIT';
    return { ...z, schritt1, gruende1, ab1, bereinigt_am: r.bereinigt ?? null, schritt2, gruende2, anonymisiert_am: r.anonym ?? null };
  });
  return { ...f, wartezeit_monate, zeilen, bereit: { schritt1: zeilen.filter((z) => z.schritt1 === 'BEREIT').length, schritt2: zeilen.filter((z) => z.schritt2 === 'BEREIT').length } };
}

const paar = (t: string) => { const [s, n] = t.split('.'); return { s, n }; };
/** alte und neue Werte aus Änderungsbelegen entfernen; dass und wann geändert wurde, bleibt stehen. felder null = alle */
async function belegwerteLoeschen(tx: Db, tabelle: string, schluessel: string[], felder: string[] | null) {
  await tx`select set_config('app.allow_audit_purge', 'on', true)`;
  await tx`delete from core.change_item i using core.change_header h where h.id = i.header_id and h.table_name = ${tabelle} and h.object_key = any(${schluessel})
             and (${felder === null} or i.field = any(${felder ?? []}))`;
  await tx`select set_config('app.allow_audit_purge', 'off', true)`;
}

/**
 * Dasselbe für Tabellen, deren Beleg nicht an der Adressnummer hängt (Turnier, Lauf …): an den Objekten dieser Transaktion alle
 * Belegwerte, die gerade ersetzte Werte der Person zeigen. Werte anderer Personen am selben Objekt bleiben stehen.
 */
async function ersetzteWerteLoeschen(tx: Db, tabelle: string, felder: string[]) {
  await tx`select set_config('app.allow_audit_purge', 'on', true)`;
  await tx`with neu as (select h.object_key, i.field, i.old_value from core.change_header h join core.change_item i on i.header_id = h.id
                         where h.tx_id = txid_current() and h.table_name = ${tabelle} and i.field = any(${felder}) and i.old_value is not null)
           delete from core.change_item i using core.change_header h, neu
            where h.id = i.header_id and h.table_name = ${tabelle} and h.object_key = neu.object_key and i.field = neu.field
              and (i.old_value = neu.old_value or i.new_value = neu.old_value)`;
  await tx`select set_config('app.allow_audit_purge', 'off', true)`;
}

export async function bereinigen(tx: Db, schritt: 1 | 2, adrnrs: string[], von: string): Promise<string> {
  // Prüfung und Löschung in einer Transaktion; niemand ändert die Datensätze dazwischen
  await tx`select adrnr from tco.mitglieder where adrnr = any(${adrnrs}) order by adrnr for update`;
  const stand = new Map((await bereinigungLesen(tx)).zeilen.map((z) => [z.adrnr, z]));
  for (const a of adrnrs) {
    const z = stand.get(a);
    if (!z) throw new BusinessError(`${a} ist kein ausgetretenes Mitglied.`);
    const s = schritt === 1 ? z.schritt1 : z.schritt2, g = schritt === 1 ? z.gruende1 : [...z.gruende2, ...z.gruende1];
    if (s !== 'BEREIT') throw new BusinessError(`${z.name}: ${s === 'ERLEDIGT' ? 'schon erledigt' : s === 'WARTET' ? `erst ab ${datText(schritt === 1 ? z.ab1 : z.abgelaufen_ab)} möglich` : g.join(', ')}. Es wurde nichts geändert.`);
    await (schritt === 1 ? kontaktEntfernen(tx, a, von) : anonymisieren(tx, a, von));
  }
  const n = `${adrnrs.length} ${adrnrs.length === 1 ? 'Mitglied' : 'Mitglieder'}`;
  return schritt === 1 ? `${n}: Kontakt- und Bankdaten entfernt.` : `${n} anonymisiert.`;
}

/** Portal-Benutzer, die nur ausgetretenen Personen gehören (Familienkonten aktiver Mitglieder bleiben) */
const nurEigene = async (tx: Db, a: string) => (await tx`select u.id::text as id, u.username from tco.mitglied_benutzer b join core.users u on u.id = b.benutzer_id
    where b.adrnr = ${a} and not u.hauptadmin
      and not exists (select 1 from tco.mitglied_benutzer y join tco.mitglieder z on z.adrnr = y.adrnr where y.benutzer_id = b.benutzer_id and y.adrnr <> ${a} and z.austritt is null)`)
  .map((r) => ({ id: r.id as string, username: r.username as string }));

async function kontaktEntfernen(tx: Db, a: string, von: string) {
  const benutzer = await nurEigene(tx, a), ids = benutzer.map((b) => b.id);
  const leer = Object.fromEntries(STAMM_FELDER.map((f) => [f, null]));
  await tx`update tco.mitglieder set ${tx(leer)} where adrnr = ${a}`;
  await belegwerteLoeschen(tx, 'tco.mitglieder', [a], STAMM_FELDER);
  await tx`update tco.mitgliedera set lk = null, lk_stand = null, id_nr = null where adrnr = ${a}`;
  await tx`delete from tco.familienverknuepfungen where adrnr_a = ${a} or adrnr_b = ${a}`;
  for (const t of LOESCHEN) { const { s, n } = paar(t); await tx`delete from ${tx(s)}.${tx(n)} where adrnr = ${a}`; await belegwerteLoeschen(tx, t, [a], null); }
  for (const [t, felder] of Object.entries(KONTAKT)) {
    const { s, n } = paar(t);
    await tx`update ${tx(s)}.${tx(n)} set ${tx(Object.fromEntries(felder.map((f) => [f, null])))} where adrnr = ${a}`;
    await ersetzteWerteLoeschen(tx, t, felder);
  }
  // Kundenstammsatz der Hallenbuchung und Registrierung
  await tx`update tco.kunden set email = null, strasse = null, plz = null, wohnort = null, telefonnummer = null, geschlecht = null, pw_hash = null
            where benutzer_id = any(${ids}::uuid[]) or zuid = (select nullif(zuid, '') from tco.mitgliedera where adrnr = ${a})`;
  await tx`delete from tco.registrierungen where benutzer_id = any(${ids}::uuid[])`;
  await tx`update core.users set active = false, email = null where id = any(${ids}::uuid[])`;
  // Sperren zu Adressen, die niemand mehr hat
  await tx`delete from tco.email_sperren s
            where not exists (select 1 from tco.mitglieder m where s.adresse in (lower(btrim(m.email)), lower(btrim(m.emailkih))))
              and not exists (select 1 from tco.kunden k where lower(btrim(k.email)) = s.adresse)
              and not exists (select 1 from core.users u where lower(btrim(u.email)) = s.adresse)`;
  await tx`delete from core.sessions where user_id = any(${ids}::uuid[])`;
  await tx`delete from core.push_geraete where user_id = any(${ids}::uuid[])`;
  // Anmeldename = E-Mail-Adresse: auch der Name geht
  for (const b of benutzer.filter((x) => x.username.includes('@'))) await tx`update core.users set username = ${`ehemalig-${b.id.slice(0, 8)}`} where id = ${b.id}::uuid`;
  await belegwerteLoeschen(tx, 'core.users', benutzer.flatMap((b) => [b.username, `ehemalig-${b.id.slice(0, 8)}`]), ['email', 'username']);
  // Belege unter der bisherigen Adresse findet Schritt 2 nicht mehr – dort auch den Anzeigenamen entfernen
  await belegwerteLoeschen(tx, 'core.users', benutzer.map((b) => b.username).filter((x) => x.includes('@')), ['display_name']);
  await tx`insert into tco.da_bereinigt (adrnr, bereinigt_von) values (${a}, ${von})`;
}

async function anonymisieren(tx: Db, a: string, von: string) {
  const benutzer = await nurEigene(tx, a), ids = benutzer.map((b) => b.id);
  for (const [t, spalte, felder] of NAMEN) {
    const { s, n } = paar(t);
    await tx`update ${tx(s)}.${tx(n)} set ${tx(Object.fromEntries(felder.map((f) => [f, ANONYM])))} where ${tx(spalte)} = ${a}`;
  }
  await tx`update tco.rundschreiben_empfaenger set email = null, namen = ${ANONYM}, anrede = null, vorname = null, nachname = null where adrnrs = array[${a}]`;
  await tx`update tco.bookings set kunde = ${ANONYM}, spieler = null where benutzer_id = any(${ids}::uuid[])`;
  await tx`update tco.kunden set zalias = 'anonym-' || zuid, vorname = null, nachname = ${ANONYM}, firma = null
            where benutzer_id = any(${ids}::uuid[]) or zuid = (select nullif(zuid, '') from tco.mitgliedera where adrnr = ${a})`;
  await tx`update tco.mitgliedera set zuid = null, steuernummer = null, ust_id = null where adrnr = ${a}`;
  await tx`update tco.mitglieder set vorname = null, nachname = ${ANONYM}, mitglnrn = null, alphabet = null where adrnr = ${a}`;
  for (const b of benutzer) await tx`update core.users set username = ${`anonym-${b.id.slice(0, 8)}`}, display_name = ${ANONYM} where id = ${b.id}::uuid`;
  await tx`update tco.da_bereinigt set anonymisiert_am = now(), anonymisiert_von = ${von} where adrnr = ${a}`;
  for (const t of ['tco.mitglieder', 'tco.mitgliedera']) await belegwerteLoeschen(tx, t, [a], null);
  await belegwerteLoeschen(tx, 'core.users', [...benutzer.map((b) => b.username), ...benutzer.map((b) => `anonym-${b.id.slice(0, 8)}`)], null);
  for (const [t, , felder] of NAMEN) await ersetzteWerteLoeschen(tx, t, felder);
}
