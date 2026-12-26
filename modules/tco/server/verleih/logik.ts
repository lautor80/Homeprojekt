/**
 * Verleih an Mitglieder (Issue #810): Reservieren, Ausleihe und Rückgabe per QR-Code, Gebühr in der App „Rechnungen verwalten“.
 *
 *  - Ausleihbar sind Inventargegenstände mit dem Schalter „für Mitglieder ausleihbar“ (inv_gegenstand.ausleihbar), mit Ablageort,
 *    Produkt (Preis 0 oder höher, zeitabhängig über Produkte und Preise) und Standarddauer.
 *  - Nur Mitglieder: der Benutzer muss einem aktiven Mitglied zugeordnet sein.
 *  - Abholen (Scan): eigene Reservierung ab 30 Minuten vor Beginn, sonst spontan, wenn gerade frei – legt die Ausleihe im
 *    Inventar an (inv_ausleihe). Rückgabe (Scan): beendet sie; „defekt“ legt eine Schadensmeldung an und sperrt den Verleih.
 *  - Gebühr: Preis > 0 → nach der Rückgabe Position auf der offenen Hallenrechnung des Mitglieds (sonst neue Rechnung).
 */
import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { condense, heute } from '../format.js';
import { ausgeben, zuruecknehmen } from '../inventar/logik.js';
import { meldungAnlegen } from '../instandhaltung/logik.js';
import { STATUS_OFFEN } from '../instandhaltung/regeln.js';
import { manuellePosition, rechnungAnlegen, rgAenderbar } from '../halle/daten.js';
import { abholbar, frei, gebuehr, reservierFehler, STATUS, type Belegung, type Status } from './regeln.js';

export interface Ich { id: string | null; name: string }
export interface Mitglied { adrnr: string; name: string; benutzer: string | null }

const berlinTag = (d: Date) => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
const zeit = (d: Date) => d.toLocaleString('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'short', timeStyle: 'short' });

/** nur Mitglieder: Benutzer → aktives Mitglied, sonst 403 */
export async function mitgliedLesen(db: Db, benutzer: string | null): Promise<Mitglied> {
  const [m] = benutzer ? await db`
    select m.adrnr, trim(coalesce(m.vorname, '') || ' ' || coalesce(m.nachname, '')) as name
      from tco.mitglied_benutzer b join tco.mitglieder m on m.adrnr = b.adrnr
     where b.benutzer_id = ${benutzer} and (m.austritt is null or m.austritt >= current_date)
     order by b.angelegt_am limit 1` : [];
  if (!m) throw new BusinessError('Ausleihen können nur Mitglieder – dein Zugang ist keinem aktiven Mitglied zugeordnet.', 403);
  return { adrnr: m.adrnr, name: m.name, benutzer };
}

async function preisHeute(db: Db, prodKey: string | null): Promise<number | null> {
  if (!prodKey) return null;
  const [p] = await db`select preis::float8 as preis from tco.produkte where prod_key = ${prodKey} and valid_from <= current_date and valid_to >= current_date order by valid_from desc limit 1`;
  return p ? Number(p.preis ?? 0) : null;
}

interface GRow { id: number; nummer: string; bezeichnung: string; anzahl: number; ablageort: string | null; verleih_minuten: number; verleih_prod_key: string | null; ausleihbar: boolean; gesperrt: boolean; ausgesondert: boolean }
async function gegenstandRow(db: Db, where: { id?: number; nummer?: string }, sperre = false): Promise<GRow> {
  const rows = await db<GRow[]>`
    select g.id, g.nummer, g.bezeichnung, g.anzahl, g.ablageort, g.verleih_minuten, g.verleih_prod_key, g.ausleihbar, g.ausgesondert_am is not null as ausgesondert,
           (g.verleih_gesperrt or exists (select 1 from tco.ih_meldung m where m.id = g.verleih_meldung_id and m.status = any(${STATUS_OFFEN}::text[]))) as gesperrt
      from tco.inv_gegenstand g
     where ${where.id ? db`g.id = ${where.id}` : db`upper(g.nummer) = ${String(where.nummer).toUpperCase()}`}
     ${sperre ? db`for update of g` : db``}`;
  const g = rows[0];
  if (!g || g.ausgesondert) throw new BusinessError('Gegenstand nicht gefunden.', 404);
  return g;
}

/** Belegungen eines Gegenstands und dauerhaft (ohne Reservierung im Inventar) ausgegebene Stücke */
async function belegungen(db: Db, gid: number): Promise<{ liste: Belegung[]; dauerhaft: number }> {
  const liste = (await db`select menge, von, bis, status from tco.verleih_reservierung where gegenstand_id = ${gid} and status in ('RESERVIERT', 'AUSGELIEHEN')`)
    .map((r) => ({ menge: Number(r.menge), von: new Date(r.von), bis: new Date(r.bis), status: r.status as Status }));
  const [d] = await db`select coalesce(sum(a.menge), 0)::int as n from tco.inv_ausleihe a where a.gegenstand_id = ${gid} and a.zurueck_am is null
                         and not exists (select 1 from tco.verleih_reservierung r where r.ausleihe_id = a.id)`;
  return { liste, dauerhaft: Number(d.n) };
}

export interface Gegenstand {
  id: number; nummer: string; bezeichnung: string; anzahl: number; ablageort: string | null; minuten: number; preis: number | null;
  gesperrt: boolean; frei_jetzt: number; frei: number | null;
  belegt: { von: string; bis: string; menge: number }[];
}

/** ausleihbare Gegenstände; mit Zeitraum: frei in diesem Zeitraum */
export async function gegenstaendeLesen(db: Db, o: { von?: Date; bis?: Date; jetzt?: Date } = {}): Promise<Gegenstand[]> {
  const jetzt = o.jetzt ?? new Date();
  const ids = await db`select id from tco.inv_gegenstand where ausleihbar and ausgesondert_am is null order by bezeichnung, nummer`;
  const out: Gegenstand[] = [];
  for (const { id } of ids) {
    const g = await gegenstandRow(db, { id: Number(id) });
    const b = await belegungen(db, g.id);
    out.push({
      id: g.id, nummer: g.nummer, bezeichnung: g.bezeichnung, anzahl: g.anzahl, ablageort: g.ablageort, minuten: g.verleih_minuten,
      preis: await preisHeute(db, g.verleih_prod_key), gesperrt: g.gesperrt,
      frei_jetzt: g.gesperrt ? 0 : frei(g.anzahl, b.liste, jetzt, new Date(jetzt.getTime() + g.verleih_minuten * 60_000), b.dauerhaft),
      frei: o.von && o.bis ? (g.gesperrt ? 0 : frei(g.anzahl, b.liste, o.von, o.bis, b.dauerhaft)) : null,
      belegt: b.liste.filter((x) => x.bis > jetzt || x.status === 'AUSGELIEHEN').sort((x, y) => +x.von - +y.von).slice(0, 30)
        .map((x) => ({ von: x.von.toISOString(), bis: x.bis.toISOString(), menge: x.menge })),
    });
  }
  return out;
}

async function verlauf(tx: Db, rid: number, von: string, aktion: string, text: string) {
  await tx`insert into tco.verleih_verlauf (reservierung_id, von, aktion, text) values (${rid}, ${von}, ${aktion}, ${text})`;
}

export async function reservieren(tx: Db, gid: number, r: { menge: number; von: Date; bis: Date; bid?: string | null }, m: Mitglied, jetzt = new Date()): Promise<{ id: number; text: string }> {
  const g = await gegenstandRow(tx, { id: gid }, true);
  const b = await belegungen(tx, g.id);
  const fehler = reservierFehler(r, { anzahl: g.anzahl, gesperrt: g.gesperrt, ausleihbar: g.ausleihbar }, frei(g.anzahl, b.liste, r.von, r.bis, b.dauerhaft), jetzt);
  if (fehler) throw new BusinessError(fehler);
  const [x] = await tx`insert into tco.verleih_reservierung (gegenstand_id, menge, adrnr, benutzer_id, name, von, bis, bid)
                       values (${g.id}, ${r.menge}, ${m.adrnr}, ${m.benutzer}, ${m.name}, ${r.von}, ${r.bis}, ${r.bid ?? null}) returning id`;
  await verlauf(tx, x.id, m.name, 'RESERVIERT', `${g.bezeichnung}${r.menge > 1 ? ` (${r.menge} Stück)` : ''} reserviert: ${zeit(r.von)} bis ${zeit(r.bis)}${r.bid ? ` (zur Platzbuchung ${r.bid})` : ''}`);
  return { id: Number(x.id), text: `${g.bezeichnung} ist für dich reserviert (${zeit(r.von)} bis ${zeit(r.bis)}).` };
}

async function resSperren(tx: Db, rid: number) {
  const [r] = await tx`select * from tco.verleih_reservierung where id = ${rid} for update`;
  if (!r) throw new BusinessError('Reservierung nicht gefunden.', 404);
  return r;
}

export async function stornieren(tx: Db, rid: number, m: Mitglied | null, ich: Ich): Promise<string> {
  const r = await resSperren(tx, rid);
  if (m && r.adrnr !== m.adrnr) throw new BusinessError('Reservierung nicht gefunden.', 404);
  if (r.status !== 'RESERVIERT') throw new BusinessError(`Die Reservierung ist ${STATUS[r.status as Status]}.`);
  await tx`update tco.verleih_reservierung set status = 'STORNIERT' where id = ${rid}`;
  await verlauf(tx, rid, ich.name, 'STORNIERT', 'Reservierung storniert');
  return 'Reservierung storniert.';
}

/** Abholen per Scan: eigene Reservierung (rid) oder spontan, wenn gerade frei (Standarddauer) */
export async function abholen(tx: Db, nummer: string, o: { rid?: number | null; menge?: number }, m: Mitglied, ich: Ich, jetzt = new Date()): Promise<{ id: number; text: string }> {
  const g = await gegenstandRow(tx, { nummer }, true);
  let rid = o.rid ?? null;
  if (rid) {
    const r = await resSperren(tx, rid);
    if (r.adrnr !== m.adrnr || Number(r.gegenstand_id) !== g.id) throw new BusinessError('Reservierung nicht gefunden.', 404);
    if (g.gesperrt) throw new BusinessError('Der Gegenstand ist gesperrt (defekt gemeldet).');
    if (!abholbar({ status: r.status, von: new Date(r.von), bis: new Date(r.bis) }, jetzt)) {
      throw new BusinessError(r.status !== 'RESERVIERT' ? `Die Reservierung ist ${STATUS[r.status as Status]}.` : `Abholen geht ab ${zeit(new Date(new Date(r.von).getTime() - 30 * 60_000))} Uhr.`);
    }
  } else {
    // spontan: ab jetzt für die Standarddauer
    const bis = new Date(jetzt.getTime() + g.verleih_minuten * 60_000);
    rid = (await reservieren(tx, g.id, { menge: o.menge ?? 1, von: jetzt, bis }, m, jetzt)).id;
  }
  const [r] = await tx`select menge, bis from tco.verleih_reservierung where id = ${rid}`;
  // Inventar läuft mit: Ausleihe an das Mitglied
  const a = await ausgeben(tx, g.id, { menge: Number(r.menge), adrnr: m.adrnr, name: null, ausgegeben_am: heute(), rueckgabe_geplant: berlinTag(new Date(r.bis)) < heute() ? heute() : berlinTag(new Date(r.bis)), notiz: `Verleih (Reservierung ${rid})` }, ich, heute());
  await tx`update tco.verleih_reservierung set status = 'AUSGELIEHEN', ausleihe_id = ${a.id}, abgeholt_am = ${jetzt} where id = ${rid}`;
  await verlauf(tx, rid, ich.name, 'AUSGELIEHEN', 'Abgeholt (Scan)');
  return { id: rid, text: `Viel Spaß! Bitte bis ${zeit(new Date(r.bis))} Uhr zurückbringen${g.ablageort ? ` (${g.ablageort})` : ''} und dabei den QR-Code wieder scannen.` };
}

/** Kategorie für die Schadensmeldung aus dem Verleih: am Ort erlaubt, bevorzugt Gerät/Inventar/Sonstiges */
async function meldungKategorie(tx: Db, anlageId: number): Promise<number | null> {
  const [k] = await tx`select k.id from tco.ih_kategorie k join tco.ih_anlage_kategorie ak on ak.kategorie_id = k.id and ak.anlage_id = ${anlageId}
                        where k.aktiv order by case when k.bezeichnung ~* 'ger[äa]t|inventar' then 0 when k.bezeichnung ~* 'sonstig' then 1 else 2 end, k.id limit 1`;
  return k ? Number(k.id) : null;
}

/**
 * Rückgabe: Mitglied (eigene Ausleihe, per Scan) oder Verwalter. Zustand OK oder DEFEKT (mit Beschreibung → Schadensmeldung,
 * Sperre bis zur Erledigung). Danach die Gebühr, wenn der Preis > 0 ist.
 */
export async function zurueckgeben(tx: Db, rid: number, d: { zustand: 'OK' | 'DEFEKT'; beschreibung: string | null }, o: { mitglied: Mitglied | null; ich: Ich }, jetzt = new Date()): Promise<{ text: string; meldung: string | null; rgnr: string | null }> {
  const r = await resSperren(tx, rid);
  if (o.mitglied && r.adrnr !== o.mitglied.adrnr) throw new BusinessError('Ausleihe nicht gefunden.', 404);
  if (r.status !== 'AUSGELIEHEN') throw new BusinessError(`Die Reservierung ist ${STATUS[r.status as Status]}.`);
  const beschreibung = condense(d.beschreibung ?? '');
  if (d.zustand === 'DEFEKT' && beschreibung.length < 3) throw new BusinessError('Bitte kurz beschreiben, was defekt ist.');
  const [g] = await tx`select id, nummer, bezeichnung, anlage_id, verleih_prod_key from tco.inv_gegenstand where id = ${r.gegenstand_id} for update`;
  if (r.ausleihe_id) {
    await zuruecknehmen(tx, Number(r.ausleihe_id), { datum: heute(), zustand: d.zustand === 'DEFEKT' ? 'DEFEKT' : 'GUT', notiz: beschreibung || null }, o.ich, heute());
  }
  let meldung: string | null = null, meldungId: number | null = null;
  if (d.zustand === 'DEFEKT') {
    const kat = g.anlage_id ? await meldungKategorie(tx, Number(g.anlage_id)) : null;
    if (g.anlage_id && kat) {
      const x = await meldungAnlegen(tx, { anlage_id: Number(g.anlage_id), kategorie_id: kat, auswirkung: 'EINGESCHRAENKT', fotos: [],
        beschreibung: `${g.nummer} ${g.bezeichnung} bei der Rückgabe (Verleih) als defekt gemeldet: ${beschreibung}` }, o.ich);
      meldung = x.nummer; meldungId = x.id;
      await tx`update tco.inv_gegenstand set verleih_meldung_id = ${x.id} where id = ${g.id}`;
    } else {
      await tx`update tco.inv_gegenstand set verleih_gesperrt = true where id = ${g.id}`;
    }
  }
  // Gebühr erst nach der Rückgabe – nur bei Preis > 0
  const betrag = gebuehr(await preisHeute(tx, g.verleih_prod_key), Number(r.menge));
  let rgnr: string | null = null, rgpos: number | null = null;
  if (betrag > 0) {
    const [m] = await tx`select trim(coalesce(vorname, '') || ' ' || coalesce(nachname, '')) as name from tco.mitglieder where adrnr = ${r.adrnr}`;
    const [offen] = await tx`select rgnr_txt, status, versendet::text from tco.rgkopf where adrnr = ${r.adrnr} and status = '1' order by rgnr_txt desc limit 1`;
    if (offen && rgAenderbar(offen as never)) rgnr = offen.rgnr_txt as string;
    else {
      rgnr = await rechnungAnlegen(tx, condense(String(m?.name ?? r.name)).toUpperCase());
      await tx`update tco.rgkopf set adrnr = ${r.adrnr} where rgnr_txt = ${rgnr}`;
    }
    const p = await manuellePosition(tx, rgnr, { prod_key: g.verleih_prod_key, menge: Number(r.menge),
      beschreibung: `Verleih ${g.bezeichnung} am ${new Date(r.abgeholt_am ?? r.von).toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin' })}` });
    rgpos = p.rgpos;
  }
  await tx`update tco.verleih_reservierung set status = 'ZURUECK', zurueck_am = ${jetzt}, zustand = ${d.zustand}, meldung_id = ${meldungId}, rgnr_txt = ${rgnr}, rgpos = ${rgpos} where id = ${rid}`;
  await verlauf(tx, rid, o.ich.name, 'ZURUECK', `Zurückgegeben – ${d.zustand === 'OK' ? 'alles in Ordnung' : `defekt: ${beschreibung}${meldung ? ` (Schadensmeldung ${meldung})` : ' (für den Verleih gesperrt)'}`}`);
  if (rgnr) await verlauf(tx, rid, o.ich.name, 'RECHNUNG', `Gebühr ${betrag.toFixed(2).replace('.', ',')} € auf Rechnung ${rgnr}`);
  return {
    text: `Danke, ${g.bezeichnung} ist zurück.${d.zustand === 'DEFEKT' ? ' Der Schaden ist gemeldet.' : ''}${rgnr ? ` Die Gebühr (${betrag.toFixed(2).replace('.', ',')} €) kommt auf deine Hallenrechnung.` : ''}`,
    meldung, rgnr,
  };
}

/** Scan-Seite: Gegenstand mit meinen Reservierungen bzw. meiner Ausleihe */
export async function scanLesen(db: Db, nummer: string, m: Mitglied, jetzt = new Date()) {
  const g = await gegenstandRow(db, { nummer });
  if (!g.ausleihbar) throw new BusinessError('Dieser Gegenstand ist nicht für Mitglieder ausleihbar.', 404);
  const b = await belegungen(db, g.id);
  const meine = (await db`select id, menge, von, bis, status from tco.verleih_reservierung where gegenstand_id = ${g.id} and adrnr = ${m.adrnr}
                           and status in ('RESERVIERT', 'AUSGELIEHEN') order by von`)
    .map((r) => ({ id: Number(r.id), menge: Number(r.menge), von: new Date(r.von).toISOString(), bis: new Date(r.bis).toISOString(), status: r.status as Status,
      abholbar: abholbar({ status: r.status, von: new Date(r.von), bis: new Date(r.bis) }, jetzt) }));
  return {
    gegenstand: { id: g.id, nummer: g.nummer, bezeichnung: g.bezeichnung, anzahl: g.anzahl, ablageort: g.ablageort, minuten: g.verleih_minuten, gesperrt: g.gesperrt,
      preis: await preisHeute(db, g.verleih_prod_key) },
    frei_jetzt: g.gesperrt ? 0 : frei(g.anzahl, b.liste, jetzt, new Date(jetzt.getTime() + g.verleih_minuten * 60_000), b.dauerhaft),
    meine,
  };
}

export async function meineLesen(db: Db, adrnr: string) {
  return (await db`select r.id, r.menge, r.von, r.bis, r.status, r.zustand, r.rgnr_txt, g.nummer, g.bezeichnung, g.ablageort
                     from tco.verleih_reservierung r join tco.inv_gegenstand g on g.id = r.gegenstand_id
                    where r.adrnr = ${adrnr} and (r.status in ('RESERVIERT', 'AUSGELIEHEN') or r.von > now() - interval '60 days')
                    order by (r.status in ('RESERVIERT', 'AUSGELIEHEN')) desc, r.von desc limit 100`)
    .map((r) => ({ id: Number(r.id), menge: Number(r.menge), von: new Date(r.von).toISOString(), bis: new Date(r.bis).toISOString(), status: r.status as Status,
      status_text: STATUS[r.status as Status], zustand: r.zustand ?? null, rgnr: r.rgnr_txt ?? null, nummer: r.nummer, bezeichnung: r.bezeichnung, ablageort: r.ablageort ?? null }));
}

/** Verwalter (Inventar): alle Reservierungen mit Verlauf, ab gestern */
export async function alleLesen(db: Db) {
  const rows = await db`select r.id, r.menge, r.von, r.bis, r.status, r.zustand, r.rgnr_txt, r.name, r.bid, g.nummer, g.bezeichnung
                          from tco.verleih_reservierung r join tco.inv_gegenstand g on g.id = r.gegenstand_id
                         where r.status in ('RESERVIERT', 'AUSGELIEHEN') or r.bis > now() - interval '30 days' order by r.von desc limit 300`;
  const ids = rows.map((r) => Number(r.id));
  const v = ids.length ? await db`select reservierung_id, am, von, aktion, text from tco.verleih_verlauf where reservierung_id = any(${ids}::int[]) order by am, id` : [];
  return rows.map((r) => ({
    id: Number(r.id), menge: Number(r.menge), von: new Date(r.von).toISOString(), bis: new Date(r.bis).toISOString(), status: r.status as Status, status_text: STATUS[r.status as Status],
    zustand: r.zustand ?? null, rgnr: r.rgnr_txt ?? null, name: r.name, bid: r.bid ?? null, nummer: r.nummer, bezeichnung: r.bezeichnung,
    ueberfaellig: r.status === 'AUSGELIEHEN' && new Date(r.bis) < new Date(),
    verlauf: v.filter((x) => Number(x.reservierung_id) === Number(r.id)).map((x) => ({ am: new Date(x.am).toISOString(), von: x.von, aktion: x.aktion, text: x.text })),
  }));
}

/** Verwalter: Sperre ohne Schadensmeldung aufheben (mit Meldung hebt sie deren Erledigung auf) */
export async function sperreAufheben(tx: Db, gid: number): Promise<string> {
  await tx`update tco.inv_gegenstand set verleih_gesperrt = false, verleih_meldung_id = null where id = ${gid}`;
  return 'Der Gegenstand ist wieder ausleihbar.';
}

/** Job: Reservierungen ohne Abholung verfallen lassen; überfällige Ausleihen einmal am Tag erinnern */
export async function lauf(tx: Db, jetzt = new Date()): Promise<{ verfallen: number; erinnern: { adrnr: string; benutzer: string | null; text: string; nummer: string }[] }> {
  const verf = await tx`update tco.verleih_reservierung set status = 'VERFALLEN' where status = 'RESERVIERT' and bis < ${jetzt} returning id`;
  for (const v of verf) await verlauf(tx, Number(v.id), 'System', 'VERFALLEN', 'Nicht abgeholt – Reservierung verfallen');
  const ueber = await tx`update tco.verleih_reservierung r set erinnert_am = ${jetzt}
                          from tco.inv_gegenstand g
                         where g.id = r.gegenstand_id and r.status = 'AUSGELIEHEN' and r.bis < ${jetzt}
                           and (r.erinnert_am is null or r.erinnert_am < ${new Date(jetzt.getTime() - 20 * 3_600_000)})
                     returning r.id, r.adrnr, r.benutzer_id, r.bis, g.nummer, g.bezeichnung`;
  for (const u of ueber) await verlauf(tx, Number(u.id), 'System', 'ERINNERT', 'Überfällig – Erinnerung an Mitglied und Verwalter');
  return {
    verfallen: verf.length,
    erinnern: ueber.map((u) => ({ adrnr: u.adrnr, benutzer: u.benutzer_id ?? null, nummer: u.nummer, text: `${u.bezeichnung} sollte bis ${zeit(new Date(u.bis))} Uhr zurück sein – bitte zurückbringen und den QR-Code scannen.` })),
  };
}
