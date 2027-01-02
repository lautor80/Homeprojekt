import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { addTage, condense, dat } from '../format.js';
import { minuten, preisBerechnen, preiseLesen, type Preise } from '../halle/preis.js';
import { adrnrAusZuid } from '../kommunikation.js';
import { familienAdrnrs } from '../mitglieder/familie.js';
import { festeLesen, festeTermine, type BelegungArt } from './belegungen.js';
import { mitgliedBenutzerVerknuepfen } from './registrierung.js';

/**
 * Platzbuchung (Freiplätze und Halle) – grob nach dem EP3-Buchungssystem:
 * Plätze mit Gültigkeit, Öffnungszeiten, Zeitraster, Mindest-/Höchstdauer, Vorlauf und Stornofrist.
 *
 * Buchungen stehen wie die EP3-Buchungen in tco.bookings (Status 1 Einzel, 2 storniert, 3 Abo),
 * damit die App „Rechnungen verwalten“ sie mit abrechnet. Portalbuchungen tragen quelle = 'PORTAL',
 * den buchenden Benutzer (benutzer_id) und eine BID aus eigenem Nummernkreis (9 + 9 Stellen),
 * die mit EP3-Nummern nicht kollidiert. Kostenfreie Plätze werden mit ASSIGNED = 'X' (ohne Rechnung) angelegt.
 */

import { wartelisteAngebote, wartelisteErledigt } from './frei.js';
import { JUGENDFREI_TEXT, jugendfreiPruefen } from './jugendfrei.js';
import { uhrzeit, vorkassenLesen, vorkasseStorniert, type VorkasseInfo } from './vorkasse.js';

export const QUELLE = 'PORTAL';
export const ARTEN = { HALLE: 'Halle', FREI: 'Freiplatz' } as const;

export interface Platz {
  id: number; name: string; art: 'HALLE' | 'FREI'; aliase: string; sort: number;
  gueltig_von: string; gueltig_bis: string; wochentage: string; zeit_von: string; zeit_bis: string;
  raster: number; dauer_min: number; dauer_max: number; vorlauf_min: number; vorlauf_max: number;
  storno_frist: number; max_offen: number; abrechnen: boolean; aktiv: boolean; hinweis: string | null;
}

export interface Ich { benutzerId: string; adrnr: string; name: string; kunde: string }

export const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const gross = (s: string | null | undefined) => condense(s ?? '').toUpperCase();
/** ISO-Wochentag 1 = Montag … 7 = Sonntag */
export const isoWochentag = (iso: string) => ((new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
const WT_LANG = ['', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
export const wochentagText = (iso: string) => WT_LANG[isoWochentag(iso)];
const tageZwischen = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);

/** aktuelle Zeit in Oberthal (Europe/Berlin) – unabhängig von der Zeitzone des Servers */
export function jetzt(d = new Date()): { datum: string; min: number } {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(d).map((x) => [x.type, x.value]));
  return { datum: `${p.year}-${p.month}-${p.day}`, min: Number(p.hour) * 60 + Number(p.minute) };
}
/** Minuten von jetzt bis zum Termin (negativ = vorbei) */
export const minutenBis = (datum: string, min: number, j = jetzt()) => tageZwischen(j.datum, datum) * 1440 + min - j.min;

// ---------------------------------------------------------------------------
// Plätze
// ---------------------------------------------------------------------------

export async function plaetzeLesen(db: Db, nurAktiv = false): Promise<Platz[]> {
  const rows = await db`
    select id, name, art, aliase, sort, gueltig_von::text, gueltig_bis::text, wochentage,
           to_char(zeit_von, 'HH24:MI') as zeit_von, to_char(zeit_bis, 'HH24:MI') as zeit_bis,
           raster, dauer_min, dauer_max, vorlauf_min, vorlauf_max, storno_frist, max_offen, abrechnen, aktiv, hinweis
      from tco.plaetze ${nurAktiv ? db`where aktiv` : db``}
     order by sort, name`;
  return rows as unknown as Platz[];
}

export async function platzLesen(db: Db, id: number): Promise<Platz> {
  const p = (await plaetzeLesen(db)).find((x) => x.id === id);
  if (!p) throw new BusinessError('Platz nicht gefunden.', 404);
  return p;
}

export type PlatzEingabe = Omit<Platz, 'id'>;

export function platzPruefen(p: PlatzEingabe) {
  if (!p.name.trim()) throw new BusinessError('Bitte eine Bezeichnung angeben.');
  if (p.gueltig_von > p.gueltig_bis) throw new BusinessError('„Gültig ab“ liegt nach „Gültig bis“.');
  if (!/^[1-7]{1,7}$/.test(p.wochentage)) throw new BusinessError('Bitte mindestens einen Wochentag wählen.');
  const von = minuten(p.zeit_von);
  const bis = minuten(p.zeit_bis);
  if (von >= bis) throw new BusinessError('Die Öffnungszeit endet vor ihrem Beginn.');
  if (von % p.raster || bis % p.raster) throw new BusinessError(`Öffnungszeiten müssen auf das Zeitraster von ${p.raster} Minuten fallen.`);
  if (p.dauer_min % p.raster || p.dauer_max % p.raster) throw new BusinessError(`Buchungsdauern müssen ein Vielfaches des Zeitrasters (${p.raster} Minuten) sein.`);
  if (p.dauer_min > p.dauer_max) throw new BusinessError('Die Mindestdauer ist größer als die Höchstdauer.');
  if (p.dauer_min > bis - von) throw new BusinessError('Die Mindestdauer ist länger als die Öffnungszeit.');
}

export async function platzSpeichern(tx: Db, id: number | null, p: PlatzEingabe): Promise<number> {
  platzPruefen(p);
  const name = condense(p.name);
  const [doppelt] = await tx`select id from tco.plaetze where upper(name) = ${name.toUpperCase()} and id is distinct from ${id}`;
  if (doppelt) throw new BusinessError(`Ein Platz „${name}“ existiert bereits.`);
  const aliase = p.aliase.split(',').map((x) => condense(x)).filter(Boolean).join(', ');
  const werte = {
    name, art: p.art, aliase, sort: p.sort, gueltig_von: p.gueltig_von, gueltig_bis: p.gueltig_bis, wochentage: [...new Set(p.wochentage)].sort().join(''),
    zeit_von: p.zeit_von, zeit_bis: p.zeit_bis, raster: p.raster, dauer_min: p.dauer_min, dauer_max: p.dauer_max,
    vorlauf_min: p.vorlauf_min, vorlauf_max: p.vorlauf_max, storno_frist: p.storno_frist, max_offen: p.max_offen,
    abrechnen: p.abrechnen, aktiv: p.aktiv, hinweis: p.hinweis?.trim() || null,
  };
  if (id === null) {
    const [r] = await tx`insert into tco.plaetze ${tx(werte)} returning id`;
    return r.id as number;
  }
  const [alt] = await tx`select name from tco.plaetze where id = ${id}`;
  if (!alt) throw new BusinessError('Platz nicht gefunden.', 404);
  await tx`update tco.plaetze set ${tx(werte)} where id = ${id}`;
  // Umbenennen: bestehende Portalbuchungen ziehen mit (EP3-Buchungen behalten ihre Bezeichnung – dafür gibt es die Aliase)
  if (alt.name !== name) await tx`update tco.bookings set platz = ${name} where quelle = ${QUELLE} and platz = ${alt.name}`;
  return id;
}

/** Felder, die per Massenänderung für mehrere Plätze gesetzt werden können (nicht: Bezeichnung, Aliase, Reihenfolge) */
export const MASSEN_FELDER = ['art', 'gueltig_von', 'gueltig_bis', 'wochentage', 'zeit_von', 'zeit_bis', 'raster', 'dauer_min', 'dauer_max',
  'vorlauf_min', 'vorlauf_max', 'storno_frist', 'max_offen', 'abrechnen', 'aktiv', 'hinweis'] as const;

/** Massenänderung: dieselben Werte für mehrere Plätze – alles oder nichts, jede Kombination wird geprüft */
export async function massenAendern(tx: Db, ids: number[], felder: Partial<PlatzEingabe>): Promise<string> {
  const werte = Object.fromEntries(Object.entries(felder).filter(([k, v]) => v !== undefined && (MASSEN_FELDER as readonly string[]).includes(k))) as Partial<PlatzEingabe>;
  if (!Object.keys(werte).length) throw new BusinessError('Keine Änderung angegeben.');
  const alle = await plaetzeLesen(tx);
  const ziele = ids.map((id) => alle.find((p) => p.id === id));
  if (!ziele.length || ziele.some((p) => !p)) throw new BusinessError('Platz nicht gefunden.', 404);
  const fehler: string[] = [];
  for (const p of ziele as Platz[]) {
    try { platzPruefen({ ...p, ...werte }); } catch (e) { fehler.push(`${p.name}: ${(e as Error).message}`); }
  }
  if (fehler.length) throw new BusinessError(`Nicht gespeichert – bitte prüfen:\n${fehler.join('\n')}`);
  for (const p of ziele as Platz[]) {
    const { id, ...rest } = p;
    await platzSpeichern(tx, id, { ...rest, ...werte });
  }
  return `${ziele.length} Platz/Plätze geändert (${Object.keys(werte).length} Feld(er)).`;
}

export async function platzLoeschen(tx: Db, id: number) {
  const p = await platzLesen(tx, id);
  const [b] = await tx`select 1 from tco.bookings where quelle = ${QUELLE} and platz = ${p.name} limit 1`;
  if (b) throw new BusinessError(`Für „${p.name}“ gibt es bereits Buchungen – bitte statt Löschen auf „inaktiv“ setzen.`);
  await tx`delete from tco.plaetze where id = ${id}`;
}

/** Namen, unter denen Buchungen dem Platz zugeordnet werden (Bezeichnung + Aliase) */
const namenVon = (p: Platz) => [p.name, ...p.aliase.split(',')].map(gross).filter(Boolean);

/** Ist der Platz an dem Tag geöffnet? Sonst Begründung */
export function geschlossen(p: Platz, datum: string): string | null {
  if (!p.aktiv) return 'Platz ist nicht aktiv';
  if (datum < p.gueltig_von) return `buchbar ab ${dat(p.gueltig_von)}`;
  if (datum > p.gueltig_bis) return `buchbar bis ${dat(p.gueltig_bis)}`;
  if (!p.wochentage.includes(String(isoWochentag(datum)))) return `${wochentagText(datum)}s geschlossen`;
  return null;
}

// ---------------------------------------------------------------------------
// Belegung
// ---------------------------------------------------------------------------

export interface Belegung {
  bid: string; datum: string; von: number; bis: number; kunde: string; status: string; platz: string; platzId: number;
  benutzer_id: string | null; quelle: string | null; assigned: string; text: string | null;
  /** Anlage der Buchung (#11): Zeitpunkt (bzw. nur Datum bei älteren), angelegt von (Benutzername), Benutzer der Buchung, geändert am */
  angelegt?: { am: string | null; um: string | null; von: string | null; benutzer: string | null; geaendert: string | null };
  /** kostenfreie Ferienstunde eines Trainingskinds: Adressnummer des Kindes (jugendfrei.ts) */
  jugend_adrnr?: string | null;
  /** gerade von einer anderen Sitzung ausgewählt (Sperre PLATZZEIT, noch nicht gebucht) */
  reserviert?: boolean;
  /** für ein Abo reserviert (#11): Bestätigung/Angebot läuft, das Abo ist noch nicht freigegeben – keine Einzelbuchung möglich */
  abo?: boolean;
  /** Abo-Reservierung: der Abo-Wunsch dahinter (Details in der Platzverwaltung) */
  wunsch?: AboWunschInfo;
  /** Warteliste: die Zeit ist jemandem angeboten und bis zu diesem Zeitpunkt für ihn reserviert (frei.ts) */
  warteliste?: Date;
  /** feste Belegung (Jugendtraining, Sperrzeit, Veranstaltung) – für alle mit Bezeichnung sichtbar */
  fest?: { id: number; art: BelegungArt; bezeichnung: string; hinweis: string | null; einmalig?: boolean; portal?: boolean };
}

/** Abo-Wunsch hinter einer Abo-Reservierung (Platzverwaltung: Details per Klick) */
export interface AboWunschInfo {
  id: number; art: 'BESTAETIGUNG' | 'BEWERBUNG'; status: string; name: string; mitglied: boolean; adrnr: string | null;
  saison: string; saison_von: string; saison_bis: string; angelegt: string | null; angeboten_am: string | null; vorjahr_bid: string | null;
}

/** Sperrobjekt für eine ausgewählte, noch nicht gesicherte Platzzeit (Schlüssel = Platz-ID, Zeitraum von/bis) */
export const PLATZZEIT = 'PLATZZEIT';

/**
 * aktive Buchungen (nicht storniert/entfallen) der Plätze im Zeitraum – dazu Zeiten, die eine ANDERE Sitzung gerade
 * ausgewählt hat (reserviert). Eigene Sitzung: Parameter sitzung, sonst die der Transaktion (app.sitzung).
 * Was der Warteliste angeboten ist, gilt als reserviert – außer für den Benutzer selbst (Parameter benutzerId, sonst app.user_id).
 */
export async function belegungLesen(db: Db, plaetze: Platz[], von: string, bis: string, sitzung?: string | null, benutzerId?: string | null): Promise<Belegung[]> {
  const zu = new Map<string, number>();
  for (const p of plaetze) for (const n of namenVon(p)) if (!zu.has(n)) zu.set(n, p.id);
  if (!zu.size) return [];
  // EP3-Buchungen ohne Platzangabe gehören zur Halle, wenn es genau einen aktiven Hallenplatz gibt
  const hallen = await db`select name from tco.plaetze where art = 'HALLE' and aktiv`;
  const ohnePlatz = hallen.length === 1 ? plaetze.find((p) => p.name === hallen[0].name) : undefined;
  const rows = await db`
    select b.bid, b.datum::text, to_char(b.time_start, 'HH24:MI') as von, to_char(b.time_ende, 'HH24:MI') as bis, b.kunde,
           b.status, b.platz, b.benutzer_id::text, b.quelle, coalesce(b.assigned, '') as assigned, coalesce(t.text, b.text) as text,
           b.erstellt::text as erstellt, to_char(b.erstellt_um at time zone 'Europe/Berlin', 'YYYY-MM-DD HH24:MI') as erstellt_um, b.erstellt_von,
           b.geaendert::text as geaendert, b.jugend_adrnr,
           case when u.id is null then null else u.display_name || ' (' || u.username || ')' end as benutzer
      from tco.bookings b
      left join tco.bookingstxt t on t.bid = b.bid
      left join core.users u on u.id = b.benutzer_id
     where b.datum between ${von} and ${bis}
       and coalesce(b.status, '') not in ('2', '4')
       and b.time_start is not null and b.time_ende is not null
       and (upper(trim(b.platz)) = any(${[...zu.keys()]}) ${ohnePlatz ? db`or coalesce(trim(b.platz), '') = ''` : db``})
     order by b.datum, b.time_start`;
  const out: Belegung[] = rows.map((r) => {
    const e = minuten(r.bis) || 1440; // Ende 00:00 = Mitternacht
    return {
      bid: r.bid, datum: r.datum, von: minuten(r.von), bis: e, kunde: r.kunde ?? '', status: r.status ?? '', platz: r.platz,
      platzId: (r.platz?.trim() ? zu.get(gross(r.platz)) : ohnePlatz?.id)!, benutzer_id: r.benutzer_id, quelle: r.quelle, assigned: r.assigned, text: r.text, jugend_adrnr: r.jugend_adrnr,
      angelegt: { am: r.erstellt ?? null, um: r.erstellt_um ?? null, von: r.erstellt_von ?? null, benutzer: r.benutzer ?? null, geaendert: r.geaendert ?? null },
    };
  });
  const res = await db`
    select schluessel, benutzer, to_char(von, 'YYYY-MM-DD') as datum, to_char(von, 'HH24:MI') as von,
           case when bis::date > von::date then '24:00' else to_char(bis, 'HH24:MI') end as bis
      from core.sperren
     where objekt = ${PLATZZEIT} and schluessel = any(${plaetze.map((p) => String(p.id))}::text[]) and ablauf > now()
       and von is not null and von::date between ${von}::date and ${bis}::date
       and sitzung <> coalesce(${sitzung ?? null}::text, nullif(current_setting('app.sitzung', true), ''), '')`;
  for (const f of festeTermine(await festeLesen(db, von, bis, true), plaetze.map((p) => p.id), von, bis)) {
    const p = plaetze.find((x) => x.id === f.platzId)!;
    out.push({
      bid: '', datum: f.datum, von: f.von, bis: f.bis, kunde: f.bezeichnung, status: 'F', platz: p.name, platzId: p.id,
      benutzer_id: null, quelle: 'FEST', assigned: '', text: f.hinweis, fest: { id: f.id, art: f.art, bezeichnung: f.bezeichnung, hinweis: f.hinweis, einmalig: f.einmalig, portal: f.portal },
    });
  }
  for (const r of res) {
    const p = plaetze.find((x) => String(x.id) === r.schluessel)!;
    out.push({
      bid: '', datum: r.datum, von: minuten(r.von), bis: minuten(r.bis) || 1440, kunde: r.benutzer, status: 'R', platz: p.name, platzId: p.id,
      benutzer_id: null, quelle: null, assigned: '', text: null, reserviert: true,
    });
  }
  // Abo-Reservierung (#11): Stunden, für die in der laufenden Abo-Saison eine Bestätigung aussteht, eine Bewerbung wartet bzw. ein Angebot läuft oder angenommen ist
  // (noch nicht freigegeben), sind für Einzelbuchungen gesperrt – ab heute bzw. Saisonbeginn bis Saisonende. Bestehende Buchungen bleiben.
  // Hat die Saison begonnen, sperren Vorjahres-Bestätigungen nicht mehr (20.12.2026); Bewerbungen und Angebote weiter.
  const heute = jetzt().datum;
  const wuensche = await db`
    select w.id, w.art, w.status, w.adrnr, w.mitglied, w.vorjahr_bid, w.angeboten_am::text as angeboten_am,
           to_char(w.angelegt at time zone 'Europe/Berlin', 'YYYY-MM-DD HH24:MI') as angelegt, s.name as saison,
           w.platz_id, w.wochentag, w.von, w.bis, w.name, s.von::text as s_von, s.bis::text as s_bis
      from tco.abo_wunsch w join tco.abo_saison s on s.id = w.saison_id and s.aktiv
     where w.status in ('OFFEN', 'BESTAETIGT', 'ANGEBOTEN', 'ANGENOMMEN', 'WARTET', 'VORGEMERKT', 'RESERVIERT') and w.platz_id = any(${plaetze.map((p) => p.id)}::int[])
       -- laufende Saison: offene bzw. bestätigte Vorjahres-Abos sperren nichts mehr – die Abos sind gebucht, die Bestätigung ist nur noch Formsache
       and not (w.art = 'BESTAETIGUNG' and s.von <= ${heute}::date)
       and s.bis >= ${von}::date and s.von <= ${bis}::date`;
  // Ausnahme: ein einzeln stornierter Termin eines Abos, das danach weiterläuft, ist wieder frei – die Stunde wurde für
  // diesen Tag bewusst freigegeben und wird nicht für den Abo-Wunsch (z. B. die Bestätigung desselben Abos) erneut reserviert.
  // Endet das Abo (kein späterer aktiver Termin der Serie), bleibt die Reservierung für den Wunsch bestehen.
  const freigegeben = wuensche.length ? (await db`
    select b.datum::text as datum, to_char(b.time_start, 'HH24:MI') as von, to_char(b.time_ende, 'HH24:MI') as bis, b.platz
      from tco.bookings b
     where b.datum between ${von} and ${bis} and b.status = '2'
       and b.time_start is not null and b.time_ende is not null
       and (upper(trim(b.platz)) = any(${[...zu.keys()]}) ${ohnePlatz ? db`or coalesce(trim(b.platz), '') = ''` : db``})
       and exists (select 1 from tco.bookings n where n.bid = b.bid and n.status = '3' and n.datum > b.datum)`)
    .map((r) => ({ datum: r.datum as string, von: minuten(r.von), bis: minuten(r.bis) || 1440, platzId: r.platz?.trim() ? zu.get(gross(r.platz)) : ohnePlatz?.id }))
    : [];
  for (const w of wuensche) {
    const p = plaetze.find((x) => x.id === w.platz_id)!;
    const start = [von, w.s_von as string, heute].sort().pop()!;
    const ende = bis < w.s_bis ? bis : (w.s_bis as string);
    for (let d = start; d <= ende; d = addTage(d, 1)) {
      if (isoWochentag(d) !== w.wochentag) continue;
      if (out.some((x) => x.platzId === p.id && x.datum === d && x.von < w.bis && x.bis > w.von)) continue;
      if (freigegeben.some((x) => x.platzId === p.id && x.datum === d && x.von < w.bis && x.bis > w.von)) continue;
      out.push({ bid: '', datum: d, von: w.von, bis: w.bis, kunde: w.name, status: 'R', platz: p.name, platzId: p.id,
        benutzer_id: null, quelle: null, assigned: '', text: null, reserviert: true, abo: true,
        wunsch: { id: w.id, art: w.art, status: w.status, name: w.name, mitglied: !!w.mitglied, adrnr: w.adrnr ?? null, saison: w.saison,
                  saison_von: w.s_von, saison_bis: w.s_bis, angelegt: w.angelegt ?? null, angeboten_am: w.angeboten_am ?? null, vorjahr_bid: w.vorjahr_bid ?? null } });
    }
  }
  // Platzsperre vorzeitig beendet (#805): wieder angebotene, abgesagte Termine sind für den Buchenden reserviert, bis er
  // annimmt oder ablehnt bzw. das Angebot verfällt (tco.platz_absage)
  const angebote = await db`
    select x.platz_id, x.datum::text as datum, x.zeit_von, x.zeit_bis, x.bezeichnung
      from tco.platz_absage x
     where x.status = 'ANGEBOTEN' and x.angebot_bis > now() and x.platz_id = any(${plaetze.map((p) => p.id)}::int[]) and x.datum between ${von} and ${bis}`;
  for (const a of angebote) {
    const p = plaetze.find((x) => x.id === a.platz_id)!;
    out.push({ bid: '', datum: a.datum, von: minuten(a.zeit_von), bis: a.zeit_bis === '24:00' ? 1440 : minuten(a.zeit_bis) || 1440, kunde: a.bezeichnung,
      status: 'R', platz: p.name, platzId: p.id, benutzer_id: null, quelle: null, assigned: '', text: 'wieder angeboten', reserviert: true });
  }
  // Warteliste (frei.ts): frei gewordene Zeit, die gerade jemandem angeboten ist
  const warteliste = await db`
    select v.angebot_platz_id as platz_id, v.datum::text as datum, to_char(v.angebot_von, 'HH24:MI') as von, to_char(v.angebot_bis, 'HH24:MI') as bis, v.angebot_frist,
           u.display_name as name
      from tco.platz_vormerkung v join core.users u on u.id = v.benutzer_id
     where v.status = 'ANGEBOTEN' and v.angebot_frist > now() and v.angebot_platz_id = any(${plaetze.map((p) => p.id)}::int[]) and v.datum between ${von} and ${bis}
       and v.benutzer_id::text <> coalesce(${benutzerId ?? null}::text, nullif(current_setting('app.user_id', true), ''), '')`;
  for (const a of warteliste) {
    const p = plaetze.find((x) => x.id === a.platz_id)!;
    out.push({ bid: '', datum: a.datum, von: minuten(a.von), bis: minuten(a.bis) || 1440, kunde: `Warteliste: ${a.name}`, status: 'R', platz: p.name, platzId: p.id,
      benutzer_id: null, quelle: null, assigned: '', text: null, reserviert: true, warteliste: new Date(a.angebot_frist) });
  }
  return out;
}

/** gehört die Buchung dem Mitglied? Portal: buchender Benutzer; EP3: gleicher Kundenname */
export const istEigen = (b: Pick<Belegung, 'benutzer_id' | 'quelle' | 'kunde' | 'fest' | 'reserviert'>, ich: Ich) =>
  !b.fest && !b.reserviert && (b.benutzer_id === ich.benutzerId || (b.quelle !== QUELLE && !!ich.kunde && gross(b.kunde) === ich.kunde));

// ---------------------------------------------------------------------------
// Preis
// ---------------------------------------------------------------------------

export interface Preis {
  betrag: number | null; kostenfrei: boolean; fehler: string | null; text: string;
  /** wie der Preis zustande kommt: Abschnitte je Preisklasse */
  teile: { text: string; von: string; bis: string; minuten: number; stundenpreis: number; betrag: number }[];
}

export function preisVon(p: Platz | undefined, datum: string, von: number, bis: number, status: '1' | '3', preise: Preise): Preis {
  if (p && !p.abrechnen) return { betrag: 0, kostenfrei: true, fehler: null, text: 'kostenfrei', teile: [] };
  const r = preisBerechnen({ datum, time_start: hhmm(von), time_ende: bis >= 1440 ? '24:00' : hhmm(bis), status }, preise);
  if (r.fehler) return { betrag: null, kostenfrei: false, fehler: r.fehler, text: 'Preis laut Hallenpreisen', teile: [] };
  const teile = (r.teile ?? []).map(({ prodKey: _k, ...t }) => t);
  const mehrere = new Set(teile.map((t) => t.text)).size > 1;
  return {
    betrag: r.betrag, kostenfrei: false, fehler: null, teile,
    text: mehrere ? `${status === '3' ? 'Abo' : 'Einzel'}: ${teile.length} Preisklassen` : `${teile[0]?.text ?? (status === '3' ? 'Abo-Preis' : 'Einzelpreis')} · ${teile[0] ? `${teile[0].stundenpreis.toLocaleString('de-DE', { minimumFractionDigits: 2 })} €/Std.` : ''}`,
  };
}

/** Preis der kostenfreien Ferienstunde eines Trainingskinds (jugendfrei.ts) */
export const JUGENDFREI: Preis = { betrag: 0, kostenfrei: false, fehler: null, text: JUGENDFREI_TEXT, teile: [] };
const istJugendfrei = (b: { jugend_adrnr?: unknown }) => !!b.jugend_adrnr;

/** Preis einer Einzelbuchung für eine Person: kostenfreie Ferienstunde oder laut Hallenpreisen */
async function einzelPreis(tx: Db, s: Slot, adrnr: string | null): Promise<{ preis: Preis; jugend: string | null }> {
  if ((await jugendfreiPruefen(tx, s.platz, s.datum, s.von, s.bis, adrnr)).frei) return { preis: JUGENDFREI, jugend: adrnr };
  return { preis: preisVon(s.platz, s.datum, s.von, s.bis, '1', await preiseLesen(tx)), jugend: null };
}

// ---------------------------------------------------------------------------
// Mitglied des angemeldeten Benutzers
// ---------------------------------------------------------------------------

export async function ichLesen(db: Db, benutzerId: string): Promise<Ich | null> {
  const [m] = await db`select a.adrnr, m.vorname, m.nachname from tco.mitglied_benutzer a join tco.mitglieder m on m.adrnr = a.adrnr
                        where a.benutzer_id = ${benutzerId}`;
  if (m) {
    const name = condense(`${m.vorname ?? ''} ${m.nachname ?? ''}`);
    return { benutzerId, adrnr: m.adrnr, name, kunde: name.toUpperCase() };
  }
  // kein Mitglied: EP3-Kunde bzw. im Portal registrierter Hallennutzer (Adressnummer 99 + ZUID)
  const [k] = await db`select zuid, zalias, vorname, nachname from tco.kunden where benutzer_id = ${benutzerId} order by zalias limit 1`;
  if (!k) return null;
  const name = condense(`${k.vorname ?? ''} ${k.nachname ?? ''}`) || k.zalias;
  return { benutzerId, adrnr: adrnrAusZuid(k.zuid), name, kunde: name.toUpperCase() };
}

/** Benutzer ↔ Mitglied (dieselbe Zuordnung wie bei „Meine Trainingszeiten“); null = Zuordnung des Benutzers lösen */
export async function benutzerZuordnen(tx: Db, benutzerId: string, adrnr: string | null) {
  const [u] = await tx`select display_name from core.users where id = ${benutzerId}`;
  if (!u) throw new BusinessError('Benutzer nicht gefunden.');
  if (adrnr) {
    const [m] = await tx`select vorname, nachname from tco.mitglieder where adrnr = ${adrnr}`;
    if (!m) throw new BusinessError('Mitglied nicht gefunden.');
  }
  // Ein Mitglied kann mehreren Benutzern zugeordnet sein (tco.mitglied_benutzer), ein Benutzer höchstens einem Mitglied
  if (!adrnr) await tx`delete from tco.mitglied_benutzer where benutzer_id = ${benutzerId}`;
  else {
    await mitgliedBenutzerVerknuepfen(tx, adrnr, benutzerId);
    // Abos, die die Platzverwaltung vor der Zuordnung für das Mitglied angelegt hat, gehören jetzt dem Benutzer
    const ich = await ichLesen(tx, benutzerId);
    if (ich) await tx`update tco.bookings set benutzer_id = ${benutzerId} where quelle = ${QUELLE} and benutzer_id is null and upper(kunde) = ${ich.kunde}`;
  }
}

// ---------------------------------------------------------------------------
// Prüfen und Buchen
// ---------------------------------------------------------------------------

interface Slot { platz: Platz; datum: string; von: number; bis: number }

/** Regeln eines Termins; admin = Verwaltung (ohne Dauer-/Vorlaufgrenzen) */
export function regelnPruefen(s: Slot, admin: boolean, j = jetzt()): string | null {
  const { platz: p, datum, von, bis } = s;
  // Kassen- und Hallenwart (Serie, Abo anlegen) dürfen alles buchen, was für Mitglieder gilt, ist für sie egal (18.12.2026):
  // Gültigkeitszeitraum und Wochentage des Platzes gelten nur für Mitglieder – vorher scheiterte z. B. ein Hallen-Abo in 2028
  // an „buchbar bis 31.12.2027“. Ein inaktiver Platz bleibt gesperrt.
  const zu = admin ? (p.aktiv ? null : 'Platz ist nicht aktiv') : geschlossen(p, datum);
  if (zu) return `${p.name}: ${zu}`;
  const auf = minuten(p.zeit_von);
  const ende = minuten(p.zeit_bis);
  if (von >= bis) return 'Das Ende liegt vor dem Beginn.';
  if (von < auf || bis > ende) return `${p.name} ist von ${p.zeit_von} bis ${p.zeit_bis} Uhr buchbar.`;
  if ((von - auf) % p.raster || (bis - von) % p.raster) return `Bitte im ${p.raster}-Minuten-Raster buchen.`;
  if (admin) return null;
  if (bis - von < p.dauer_min) return `Mindestdauer ${p.dauer_min} Minuten.`;
  if (bis - von > p.dauer_max) return `Höchstdauer ${p.dauer_max} Minuten.`;
  const vor = minutenBis(datum, von, j);
  if (vor < 0) return 'Der Termin liegt in der Vergangenheit.';
  if (vor < p.vorlauf_min * 60) return `Buchungen sind bis ${p.vorlauf_min} Stunde(n) vor Beginn möglich.`;
  if (tageZwischen(j.datum, datum) > p.vorlauf_max) return `Buchungen sind höchstens ${p.vorlauf_max} Tage im Voraus möglich (bis ${dat(addTage(j.datum, p.vorlauf_max))}).`;
  return null;
}

/** Sperre je Platz und Tag gegen gleichzeitige Doppelbuchung */
export async function sperren(tx: Db, platzId: number, datum: string) {
  await tx`select pg_advisory_xact_lock(hashtext(${`tco.platz|${platzId}|${datum}`}))`;
}

async function konflikt(tx: Db, s: Slot, ohneBid?: string): Promise<string | null> {
  const b = (await belegungLesen(tx, [s.platz], s.datum, s.datum))
    .find((x) => (x.reserviert || x.bid !== ohneBid) && x.von < s.bis && x.bis > s.von);
  if (b?.fest) return `${s.platz.name} ist am ${dat(s.datum)} von ${hhmm(b.von)} bis ${hhmm(b.bis)} Uhr durch „${b.fest.bezeichnung}“ belegt.`;
  if (b?.abo) return `${s.platz.name} ist am ${dat(s.datum)} von ${hhmm(b.von)} bis ${hhmm(b.bis)} Uhr für ein Abo reserviert. Bitte eine andere Zeit wählen.`;
  if (b?.warteliste) return `${s.platz.name} am ${dat(s.datum)} von ${hhmm(b.von)} bis ${hhmm(b.bis)} Uhr ist bis ${uhrzeit(b.warteliste)} Uhr jemandem von der Warteliste angeboten. Du kannst dich dahinter eintragen.`;
  if (b?.reserviert) return `${s.platz.name} am ${dat(s.datum)} von ${hhmm(b.von)} bis ${hhmm(b.bis)} Uhr wird gerade von jemand anderem gebucht. Bitte eine andere Zeit wählen.`;
  return b ? `${s.platz.name} ist am ${dat(s.datum)} von ${hhmm(b.von)} bis ${hhmm(b.bis)} Uhr bereits belegt.` : null;
}

const beschreibung = (s: Slot) => `${dat(s.datum)} von ${hhmm(s.von)} bis ${hhmm(s.bis)} Uhr`;

async function neueBid(tx: Db): Promise<string> {
  const [{ n }] = await tx`select core.next_number('TCO_PLATZ', 0)::bigint as n`;
  return `9${String(n).padStart(9, '0')}`;
}

export interface BuchungEingabe {
  platz_id: number; datum: string; von: string; bis: string; text?: string | null;
  /** Adressnummer der Person, für die gebucht wird (Familie) – leer = für mich */
  fuer?: string | null;
}

/** Person, für die ein Mitglied buchen darf: es selbst und seine Familie (mitglieder/familie.ts) */
export interface BuchungsPerson {
  adrnr: string; name: string; ich: boolean;
  /** wer die Rechnung bekommt: die Person selbst oder – wenn sie über jemanden zahlt – ihr abweichender Zahler */
  rechnung: string;
}

/**
 * Für wen der Benutzer buchen darf – er selbst zuerst, dann die Familie (gleicher Zahler oder Familienverknüpfung).
 * Hallennutzer ohne Mitgliedschaft buchen nur für sich.
 */
export async function buchungsPersonen(db: Db, ich: Ich): Promise<BuchungsPerson[]> {
  const fam = await familienAdrnrs(db, ich.adrnr);
  const rows = await db`
    select m.adrnr, m.vorname, m.nachname, z.adrnr as z_adrnr, z.vorname as z_vorname, z.nachname as z_nachname
      from tco.mitglieder m
      left join tco.mitglieder z on z.adrnr = case when coalesce(trim(m.adrnrkih), '') ~ '^0*$' then null else trim(m.adrnrkih) end and z.adrnr <> m.adrnr
     where m.adrnr = any(${fam}::text[]) and (m.adrnr = ${ich.adrnr} or m.austritt is null or m.austritt >= current_date)
     order by (m.adrnr = ${ich.adrnr}) desc, m.geburtsdatum nulls last, m.adrnr`;
  if (!rows.some((r) => r.adrnr === ich.adrnr)) return [{ adrnr: ich.adrnr, name: ich.name, ich: true, rechnung: ich.name }];
  const name = (v: unknown, n: unknown) => condense(`${v ?? ''} ${n ?? ''}`);
  return rows.map((r) => {
    const eigen = name(r.vorname, r.nachname) || (r.adrnr as string);
    return { adrnr: r.adrnr as string, name: eigen, ich: r.adrnr === ich.adrnr, rechnung: (r.z_adrnr && name(r.z_vorname, r.z_nachname)) || eigen };
  });
}

/**
 * Abweichender Zahler einer Person (tco.mitglieder.adrnrkih) – an ihn geht die Hallenrechnung (siehe buchungsPersonen).
 * null, wenn die Person selbst zahlt oder kein Mitglied ist.
 */
export async function zahlerVon(db: Db, adrnr: string): Promise<{ adrnr: string; name: string } | null> {
  const [z] = await db`
    select z.adrnr, z.vorname, z.nachname
      from tco.mitglieder m
      join tco.mitglieder z on z.adrnr = case when coalesce(trim(m.adrnrkih), '') ~ '^0*$' then null else trim(m.adrnrkih) end and z.adrnr <> m.adrnr
     where m.adrnr = ${adrnr}`;
  return z ? { adrnr: z.adrnr as string, name: condense(`${z.vorname ?? ''} ${z.nachname ?? ''}`) || (z.adrnr as string) } : null;
}

/** Notiz der Buchung mit „für <Spieler>“ davor – so steht an Buchung und Rechnung, wer gespielt hat */
export function notizMitSpieler(spieler: string | null | undefined, notiz: string | null | undefined): string | null {
  const n = (notiz ?? '').trim();
  if (!spieler) return n || null;
  const vorn = `für ${spieler}`;
  const rest = n.startsWith(vorn) ? n.slice(vorn.length).replace(/^\s*[–-]\s*/, '').trim() : n;
  return (rest ? `${vorn} – ${rest}` : vorn).slice(0, 250);
}

async function slotAus(tx: Db, e: BuchungEingabe): Promise<Slot> {
  const platz = await platzLesen(tx, e.platz_id);
  return { platz, datum: e.datum, von: minuten(e.von), bis: e.bis === '24:00' ? 1440 : minuten(e.bis) };
}

/** Hat der Benutzer auf dem Platz schon so viele kommende Buchungen, wie gleichzeitig erlaubt sind? */
export async function offenGrenze(db: Db, benutzerId: string, platz: Platz): Promise<boolean> {
  if (platz.max_offen <= 0) return false;
  const j = jetzt();
  const [{ n }] = await db`select count(distinct (bid, datum))::int as n from tco.bookings
                            where benutzer_id = ${benutzerId} and platz = ${platz.name} and status = '1'
                              and (datum > ${j.datum} or (datum = ${j.datum} and time_ende > ${hhmm(j.min)}::time))`;
  return n >= platz.max_offen;
}

/** Einzelbuchung des Mitglieds anlegen */
export async function einzelAnlegen(tx: Db, ich: Ich, e: BuchungEingabe): Promise<{ bid: string; text: string }> {
  const s = await slotAus(tx, e);
  await sperren(tx, s.platz.id, s.datum);
  const f = regelnPruefen(s, false) ?? await konflikt(tx, s);
  if (f) throw new BusinessError(f);
  if (await offenGrenze(tx, ich.benutzerId, s.platz)) {
    throw new BusinessError(`Auf ${s.platz.name} sind höchstens ${s.platz.max_offen} kommende Buchung(en) gleichzeitig möglich.`);
  }
  // Rechnung: an die Person, für die gebucht wird – zahlt sie über jemanden, an ihren abweichenden Zahler (kunde = Rechnungsempfänger)
  const person = (await buchungsPersonen(tx, ich)).find((p) => p.adrnr === (e.fuer || ich.adrnr));
  if (!person) throw new BusinessError('Für diese Person kannst du nicht buchen – sie gehört nicht zu deiner Familie.', 403);
  const selbst = person.ich && person.rechnung === person.name;
  const kunde = selbst ? ich.kunde : person.rechnung.toUpperCase();
  const spieler = selbst ? null : person.name;
  const { preis, jugend } = await einzelPreis(tx, s, person.adrnr);
  const bid = await neueBid(tx);
  await tx`insert into tco.bookings (bid, datum, time_start, time_ende, kunde, status, description, preis, erstellt, assigned, text, platz, benutzer_id, quelle, spieler, jugend_adrnr)
           values (${bid}, ${s.datum}, ${hhmm(s.von)}, ${hhmm(s.bis)}, ${kunde}, '1', ${beschreibung(s)}, ${preis.betrag}, ${jetzt().datum},
                   ${s.platz.abrechnen ? '' : 'X'}, ${notizMitSpieler(spieler, e.text)}, ${s.platz.name}, ${ich.benutzerId}, ${QUELLE}, ${spieler}, ${jugend})`;
  await wartelisteErledigt(tx, ich.benutzerId, s);
  const zusatz = `${person.ich ? '' : ` für ${person.name}`}${person.rechnung !== person.name && s.platz.abrechnen ? ` – die Rechnung geht an ${person.rechnung}` : ''}${jugend ? ' – 0 € Stundenbeitrag (Trainingstermin)' : ''}`;
  return { bid, text: `${s.platz.name} am ${beschreibung(s)} gebucht${zusatz}.` };
}

/** eigene Portal-Einzelbuchung lesen und Änderbarkeit prüfen; storno: eine per Vorkasse bezahlte (schon abgerechnete) Buchung darf storniert werden */
async function eigeneEinzel(tx: Db, ich: Ich, bid: string, storno = false) {
  const [b] = await tx`select bid, datum::text, to_char(time_start, 'HH24:MI') as von, to_char(time_ende, 'HH24:MI') as bis, status, platz,
                              coalesce(assigned, '') as assigned, spieler, jugend_adrnr as jugend
                         from tco.bookings where bid = ${bid} and benutzer_id = ${ich.benutzerId} and quelle = ${QUELLE}`;
  // fremde Buchungen: gleiche Meldung wie „nicht vorhanden“ – keine Rückschlüsse auf andere Mitglieder
  if (!b) throw new BusinessError('Buchung nicht gefunden.', 404);
  if (b.status === '3') throw new BusinessError('Abos werden über die Platzverwaltung geändert.');
  if (b.status !== '1') throw new BusinessError('Die Buchung ist bereits storniert.');
  if (b.assigned === 'Y' && !(storno && (await tx`select 1 from tco.platz_vorkasse where bid = ${bid} and status = 'BEZAHLT'`).length)) {
    throw new BusinessError('Die Buchung ist bereits abgerechnet.');
  }
  const platz = (await plaetzeLesen(tx)).find((p) => p.name === b.platz);
  const frist = (platz?.storno_frist ?? 0) * 60;
  if (minutenBis(b.datum, minuten(b.von)) < frist) {
    throw new BusinessError(frist ? `Ändern und Stornieren ist nur bis ${platz!.storno_frist} Stunde(n) vor Beginn möglich.` : 'Der Termin hat bereits begonnen.');
  }
  return b as { bid: string; datum: string; von: string; bis: string; platz: string; spieler: string | null; jugend: string | null };
}

/** Adressnummer der Person, für die eine eigene Buchung gilt: laut Spieler der Buchung (Name), sonst der Buchende */
export async function spielerAdrnr(db: Db, ich: Ich, spieler: string | null | undefined): Promise<string | null> {
  return spieler ? (await buchungsPersonen(db, ich)).find((p) => p.name === spieler)?.adrnr ?? null : ich.adrnr;
}

export async function einzelAendern(tx: Db, ich: Ich, bid: string, e: BuchungEingabe): Promise<string> {
  const alt = await eigeneEinzel(tx, ich, bid);
  const s = await slotAus(tx, e);
  await sperren(tx, s.platz.id, s.datum);
  const f = regelnPruefen(s, false) ?? await konflikt(tx, s, bid);
  if (f) throw new BusinessError(f);
  const { preis, jugend } = await einzelPreis(tx, s, await spielerAdrnr(tx, ich, alt.spieler));
  await tx`update tco.bookings
              set datum = ${s.datum}, time_start = ${hhmm(s.von)}, time_ende = ${hhmm(s.bis)}, platz = ${s.platz.name},
                  description = ${beschreibung(s)}, preis = ${preis.betrag}, geaendert = ${jetzt().datum},
                  assigned = ${s.platz.abrechnen ? '' : 'X'}, jugend_adrnr = ${jugend}, text = ${notizMitSpieler(alt.spieler, e.text)}
            where bid = ${bid} and datum = ${alt.datum}`;
  await wartelisteErledigt(tx, ich.benutzerId, s);
  const war = alt.jugend && !jugend ? ' Außerhalb der freigegebenen Trainingszeit kostet die Stunde den normalen Preis.' : '';
  return `Buchung geändert: ${s.platz.name} am ${beschreibung(s)}${jugend ? ' – 0 € Stundenbeitrag (Trainingstermin)' : ''}.${war}`;
}

export async function einzelStornieren(tx: Db, ich: Ich, bid: string): Promise<string> {
  const b = await eigeneEinzel(tx, ich, bid, true);
  await tx`update tco.bookings set status = '2', geaendert = ${jetzt().datum} where bid = ${bid} and datum = ${b.datum}`;
  // Vorkasse (#558): offen → erledigt; bezahlt → Klärungsfall für den Kassenwart (erstatten)
  const zusatz = await vorkasseStorniert(tx, bid, ich.name);
  return `Buchung am ${dat(b.datum)} von ${b.von} bis ${b.bis} Uhr storniert.${zusatz}`;
}

// ---------------------------------------------------------------------------
// Tagesansicht (Kalender): eigene Buchungen mit Details, fremde nur „belegt“
// ---------------------------------------------------------------------------

export interface TagPlatz {
  id: number; name: string; art: string; hinweis: string | null; zeit_von: string; zeit_bis: string; raster: number;
  dauer_min: number; dauer_max: number; vorlauf_min: number; vorlauf_max: number; storno_frist: number; abrechnen: boolean;
  geschlossen: string | null;
  belegt: {
    von: string; bis: string; eigen: boolean; reserviert?: boolean; abo?: boolean;
    /** Warteliste: bis wann die Zeit jemandem angeboten ist (Uhrzeit); angebot = mir angeboten (Nummer der Vormerkung) */
    warteliste?: string; angebot?: number;
    /** id/einmalig/portal nur in der Platzverwaltung: einzelne Termine ändern, alle kopieren (#11) */
    fest?: { art: BelegungArt; bezeichnung: string; hinweis: string | null; id?: number; einmalig?: boolean; portal?: boolean };
    bid?: string; art?: 'Einzel' | 'Abo'; betrag?: number | null; aenderbar?: boolean; kunde?: string; text?: string | null;
    /** Platzverwaltung: Portalbuchung (änderbar) bzw. bereits abgerechnet */
    portal?: boolean; abgerechnet?: boolean;
    /** Platzverwaltung (#11): wer/wann gebucht */
    angelegt?: Belegung['angelegt'];
    /** Platzverwaltung: Abo-Wunsch hinter einer Abo-Reservierung */
    wunsch?: AboWunschInfo;
  }[];
}

/**
 * sicht = 'admin' (Platzverwaltung) oder das Mitglied; `namen` (Recht tco.platzbuchung:verwalten, #11):
 * in „Platz buchen“ zusätzlich Name, Art und Notiz fremder Buchungen – die eigenen bleiben wie gewohnt änderbar.
 */
export async function tagLesen(db: Db, datum: string, sicht: Ich | 'admin', sitzung?: string | null, namen = false): Promise<TagPlatz[]> {
  // nur Plätze, die an diesem Tag freigegeben sind (aktiv, im Gültigkeitszeitraum, Wochentag geöffnet)
  const plaetze = (await plaetzeLesen(db, true)).filter((p) => !geschlossen(p, datum));
  const bel = await belegungLesen(db, plaetze, datum, datum, sitzung, sicht === 'admin' ? null : sicht.benutzerId);
  // mir angebotene Zeiten der Warteliste: für mich reserviert, antippen zum Buchen
  const angebote = sicht === 'admin' ? [] : await wartelisteAngebote(db, sicht.benutzerId, datum);
  const preise = await preiseLesen(db);
  const j = jetzt();
  return plaetze.map((p) => ({
    id: p.id, name: p.name, art: p.art, hinweis: p.hinweis, zeit_von: p.zeit_von, zeit_bis: p.zeit_bis, raster: p.raster,
    dauer_min: p.dauer_min, dauer_max: p.dauer_max, vorlauf_min: p.vorlauf_min, vorlauf_max: p.vorlauf_max, storno_frist: p.storno_frist,
    abrechnen: p.abrechnen, geschlossen: geschlossen(p, datum),
    belegt: [...angebote.filter((a) => a.platz_id === p.id).map((a) => ({ von: a.von, bis: a.bis, eigen: false, warteliste: a.frist_text, angebot: a.id })),
      ...bel.filter((b) => b.platzId === p.id).map((b) => {
      const zeit = { von: hhmm(b.von), bis: hhmm(b.bis) };
      // Jugendtraining/Sperrzeit/Veranstaltung: für alle mit Bezeichnung
      if (b.fest) {
        const f = { art: b.fest.art, bezeichnung: b.fest.bezeichnung, hinweis: b.fest.hinweis };
        return { ...zeit, eigen: false, fest: sicht === 'admin' ? { ...f, id: b.fest.id, einmalig: !!b.fest.einmalig, portal: !!b.fest.portal } : f };
      }
      // gerade in Auswahl bei jemand anderem: normale Nutzer ohne Namen
      if (b.warteliste) return { ...zeit, eigen: false, reserviert: true, warteliste: uhrzeit(b.warteliste), ...(sicht === 'admin' || namen ? { kunde: b.kunde } : {}) };
      if (b.reserviert) return sicht === 'admin' || namen ? { ...zeit, eigen: false, reserviert: true, abo: b.abo, kunde: b.kunde, ...(sicht === 'admin' && b.wunsch ? { wunsch: b.wunsch } : {}) } : { ...zeit, eigen: false, reserviert: true, abo: b.abo };
      const art = b.status === '3' ? 'Abo' as const : 'Einzel' as const;
      if (sicht === 'admin') return { ...zeit, eigen: false, bid: b.bid, art, kunde: b.kunde, text: b.text, portal: b.quelle === QUELLE, abgerechnet: b.assigned === 'Y', angelegt: b.angelegt };
      // fremde Buchung: nur Zeitraum – kein Name, keine Nummer, kein Text
      if (!istEigen(b, sicht)) return namen ? { ...zeit, eigen: false, bid: b.bid, art, kunde: b.kunde, text: b.text } : { ...zeit, eigen: false };
      return {
        ...zeit, eigen: true, bid: b.bid, art, text: b.text,
        betrag: istJugendfrei(b) ? 0 : preisVon(p, b.datum, b.von, b.bis, art === 'Abo' ? '3' : '1', preise).betrag,
        aenderbar: b.quelle === QUELLE && art === 'Einzel' && b.assigned !== 'Y' && minutenBis(b.datum, b.von, j) >= p.storno_frist * 60,
      };
    })],
  }));
}

// ---------------------------------------------------------------------------
// Meine Buchungen (Einzel und Abo)
// ---------------------------------------------------------------------------

export interface MeineEinzel {
  bid: string; datum: string; von: string; bis: string; platz: string; platz_id: number | null; art: string; status: string;
  preis: Preis; aenderbar: boolean; aenderbar_bis: string | null; quelle: string; text: string | null; abgerechnet: boolean;
  /** Vorkasse (#558): Zahlung offen bis …, bezahlt, bestätigt, verfallen – null ohne Vorkasse */
  vorkasse: VorkasseInfo | null;
}
export interface MeinAbo {
  bid: string; platz: string; wochentag: string; von: string; bis: string; erster: string; letzter: string;
  termine: number; kommend: number; naechster: string | null; preis: Preis; text: string | null; quelle: string;
  /** #83: Abo wird je Termin abgerechnet – einzelne Termine storniert der Nutzer selbst (nicht bei Abos aus der Abo-Saison) */
  einzelabrechnung: boolean; storniert: number; kommende_termine: MeinAboTermin[];
  /** Abo für den Rest der Saison: fester Betrag, einmalige Abrechnung, kein Storno einzelner Termine */
  festpreis: boolean;
}
export interface MeinAboTermin { datum: string; von: string; bis: string; storniert: boolean; stornierbar: boolean; stornierbar_bis: string | null; abgerechnet: boolean }

/** Stornofrist eines Termins: stornierbar und „bis“-Text (null ohne Frist) */
function frist(p: Platz | undefined, datum: string, von: number, j = jetzt()) {
  const f = (p?.storno_frist ?? 0) * 60;
  const ok = minutenBis(datum, von, j) >= f;
  const ende = new Date(Date.parse(`${datum}T00:00:00Z`) + (von - f) * 60_000);
  return { ok, bis: ok && f ? `${dat(ende.toISOString().slice(0, 10))} ${ende.toISOString().slice(11, 16)} Uhr` : null };
}

export async function meineLesen(db: Db, ich: Ich, zeitraum: 'kommend' | 'vergangen'): Promise<{ einzel: MeineEinzel[]; abos: MeinAbo[] }> {
  const j = jetzt();
  const plaetze = await plaetzeLesen(db);
  const zuPlatz = (name: string | null) => plaetze.find((p) => namenVon(p).includes(gross(name)));
  const rows = await db`
    select b.bid, b.datum::text, to_char(b.time_start, 'HH24:MI') as von, to_char(b.time_ende, 'HH24:MI') as bis, b.status, b.platz,
           b.quelle, coalesce(b.assigned, '') as assigned, coalesce(t.text, b.text) as text, b.benutzer_id::text, b.kunde, b.jugend_adrnr,
           coalesce(c.status_abw, '') = '1' as aboeinzel, c.festpreis::float8 as festpreis,
           exists (select 1 from tco.abo_wunsch w where w.abo_bid = b.bid) as abosaison
      from tco.bookings b
      left join tco.bookingstxt t on t.bid = b.bid
      left join tco.bookings_ch c on c.bid = b.bid
     where (b.benutzer_id = ${ich.benutzerId} or (b.quelle is distinct from ${QUELLE} and upper(trim(b.kunde)) = ${ich.kunde}))
       and b.time_start is not null and b.time_ende is not null
       and coalesce(b.status, '') in ('1', '2', '3')
       and b.datum between ${addTage(j.datum, -400)} and ${addTage(j.datum, 400)}
     order by b.datum, b.time_start`;
  const preise = await preiseLesen(db);
  const vorkassen = await vorkassenLesen(db, rows.filter((r) => r.status !== '3').map((r) => r.bid as string));
  const istKommend = (r: Record<string, unknown>) => minutenBis(String(r.datum), minuten(String(r.bis)), j) > 0;

  const einzel: MeineEinzel[] = [];
  const aboRows = new Map<string, typeof rows>();
  // stornierte Termine eines Abos gehören zum Abo, nicht zu den Einzelbuchungen (#83)
  const aboBids = new Set(rows.filter((r) => r.status === '3').map((r) => r.bid as string));
  const aboStorno = new Map<string, typeof rows>();
  for (const r of rows) {
    if (!istEigen(r as never, ich)) continue;
    if (r.status === '3') { aboRows.set(r.bid, [...(aboRows.get(r.bid) ?? []), r] as never); continue; }
    if (r.status === '2' && aboBids.has(r.bid)) { aboStorno.set(r.bid, [...(aboStorno.get(r.bid) ?? []), r] as never); continue; }
    if (istKommend(r) !== (zeitraum === 'kommend')) continue;
    if (r.status === '2' && zeitraum === 'vergangen') continue;
    const p = zuPlatz(r.platz);
    const von = minuten(r.von);
    const frist = (p?.storno_frist ?? 0) * 60;
    const vk = vorkassen.get(r.bid) ?? null;
    // per Vorkasse bezahlt (schon abgerechnet): nur noch stornierbar (Erstattung durch den Verein)
    const aenderbar = r.status === '1' && r.quelle === QUELLE && (r.assigned !== 'Y' || vk?.status === 'BEZAHLT') && minutenBis(r.datum, von, j) >= frist;
    const fristEnde = new Date(Date.parse(`${r.datum}T00:00:00Z`) + (von - frist) * 60_000);
    einzel.push({
      bid: r.bid, datum: r.datum, von: r.von, bis: r.bis, platz: r.platz ?? '–', platz_id: p?.id ?? null,
      art: p ? ARTEN[p.art] : '', status: r.status,
      preis: r.status === '2' ? { betrag: 0, kostenfrei: false, fehler: null, text: 'storniert', teile: [] } : istJugendfrei(r) ? JUGENDFREI : preisVon(p, r.datum, von, minuten(r.bis), '1', preise),
      aenderbar, aenderbar_bis: aenderbar && frist ? `${dat(fristEnde.toISOString().slice(0, 10))} ${fristEnde.toISOString().slice(11, 16)} Uhr` : null,
      quelle: r.quelle === QUELLE ? 'Portal' : 'EP3', text: r.text, abgerechnet: r.assigned === 'Y', vorkasse: vk,
    });
  }
  if (zeitraum === 'vergangen') einzel.reverse();

  const abos: MeinAbo[] = [];
  for (const [bid, termine] of aboRows) {
    const kommende = termine.filter((t) => istKommend(t));
    if ((zeitraum === 'kommend') !== (kommende.length > 0)) continue;
    const t0 = termine[0];
    const p = zuPlatz(t0.platz);
    const einzelabrechnung = !!t0.aboeinzel;
    // Rest der Saison zum festen Betrag (Abo-Saison, unterjährig): einmalige Abrechnung, kein Storno einzelner Termine
    const fest = !einzelabrechnung && t0.festpreis != null;
    const storno = aboStorno.get(bid) ?? [];
    // kommende Termine (aktive und stornierte) – nur bei Einzelabrechnung, dort einzeln stornierbar
    const kommendeTermine: MeinAboTermin[] = einzelabrechnung
      ? [...kommende, ...storno.filter((t) => istKommend(t))].sort((a, b) => String(a.datum).localeCompare(String(b.datum))).map((t) => {
        const f = frist(zuPlatz(t.platz), t.datum, minuten(t.von), j);
        const storniert = t.status === '2';
        // Abos aus der Abo-Saison gelten für die ganze (Rest-)Saison – einzelne Termine storniert nur der Verein
        const stornierbar = !storniert && t.assigned !== 'Y' && f.ok && !t0.abosaison;
        return { datum: t.datum, von: t.von, bis: t.bis, storniert, stornierbar, stornierbar_bis: stornierbar ? f.bis : null, abgerechnet: t.assigned === 'Y' };
      })
      : [];
    abos.push({
      bid, platz: t0.platz ?? '–', wochentag: wochentagText(t0.datum), von: t0.von, bis: t0.bis,
      erster: t0.datum, letzter: termine[termine.length - 1].datum, termine: termine.length, kommend: kommende.length,
      naechster: kommende[0]?.datum ?? null,
      preis: fest ? { betrag: Number(t0.festpreis), kostenfrei: false, fehler: null, text: 'fester Betrag für den Rest der Saison', teile: [] }
        : preisVon(p, t0.datum, minuten(t0.von), minuten(t0.bis), einzelabrechnung ? '1' : '3', preise),
      text: t0.text, quelle: t0.quelle === QUELLE ? 'Portal' : 'EP3',
      einzelabrechnung, storniert: storno.length, kommende_termine: kommendeTermine, festpreis: fest,
    });
  }
  return { einzel, abos };
}

/**
 * #83: einen Termin eines eigenen Abos mit Einzelabrechnung stornieren – das Abo bleibt bestehen.
 * Es gilt die Stornofrist des Platzes; auch Abos aus EP3 (der Import setzt den Termin nicht zurück, storno_portal).
 */
export async function aboTerminStornieren(tx: Db, ich: Ich, bid: string, datum: string): Promise<string> {
  const [b] = await tx`select b.bid, b.datum::text, to_char(b.time_start, 'HH24:MI') as von, to_char(b.time_ende, 'HH24:MI') as bis,
                              b.status, b.platz, b.quelle, b.kunde, b.benutzer_id::text, coalesce(b.assigned, '') as assigned,
                              coalesce(c.status_abw, '') = '1' as aboeinzel
                         from tco.bookings b left join tco.bookings_ch c on c.bid = b.bid
                        where b.bid = ${bid} and b.datum = ${datum}`;
  if (!b || !istEigen(b as never, ich)) throw new BusinessError('Buchung nicht gefunden.', 404);
  if (b.status === '2') throw new BusinessError('Der Termin ist bereits storniert.');
  if (b.status !== '3') throw new BusinessError('Das ist kein Abo-Termin.');
  if (!b.aboeinzel) throw new BusinessError('Termine dieses Abos werden mit dem Abo abgerechnet – einzelne Termine storniert der Verein (bitte beim Vorstand melden).');
  // Abo aus der Abo-Saison (auch für den Rest der laufenden Saison): gilt fest – kein Storno einzelner Stunden durch das Mitglied
  const [saison] = await tx`select 1 from tco.abo_wunsch where abo_bid = ${bid} limit 1`;
  if (saison) throw new BusinessError('Dieses Abo gilt fest für die Saison – einzelne Termine lassen sich nicht stornieren (bitte beim Vorstand melden).');
  if (b.assigned === 'Y') throw new BusinessError('Der Termin ist bereits abgerechnet.');
  const p = (await plaetzeLesen(tx)).find((x) => namenVon(x).includes(gross(b.platz)));
  if (!frist(p, b.datum, minuten(b.von)).ok) {
    throw new BusinessError(p?.storno_frist ? `Stornieren ist nur bis ${p.storno_frist} Stunde(n) vor Beginn möglich.` : 'Der Termin hat bereits begonnen.');
  }
  await tx`update tco.bookings set status = '2', geaendert = ${jetzt().datum}, storno_portal = now() where bid = ${bid} and datum = ${datum}`;
  return `Abo-Termin am ${dat(b.datum)} von ${b.von} bis ${b.bis} Uhr storniert – das Abo bleibt bestehen.`;
}

// ---------------------------------------------------------------------------
// Abos (nur Platzverwaltung im Portal)
// ---------------------------------------------------------------------------

/** kunde: Name für Portalnutzer, die kein Mitglied sind (Freigabe einer Abo-Bewerbung, #11) */
export interface AboEingabe { platz_id: number; adrnr: string; ab: string; bis_datum: string; von: string; bis: string; text?: string | null; kunde?: string | null }
export interface AboTermin { datum: string; konflikt: string | null }

export async function aboVorschau(db: Db, e: AboEingabe) {
  const platz = await platzLesen(db, e.platz_id);
  const [m] = await db`select vorname, nachname from tco.mitglieder where adrnr = ${e.adrnr}`;
  if (!m && !e.kunde?.trim()) throw new BusinessError('Mitglied nicht gefunden.');
  if (e.bis_datum < e.ab) throw new BusinessError('Das Ende der Serie liegt vor dem Beginn.');
  if (tageZwischen(e.ab, e.bis_datum) > 366) throw new BusinessError('Ein Abo umfasst höchstens ein Jahr.');
  const von = minuten(e.von);
  const bis = e.bis === '24:00' ? 1440 : minuten(e.bis);
  const daten: string[] = [];
  for (let d = e.ab; d <= e.bis_datum; d = addTage(d, 7)) daten.push(d);
  const bel = await belegungLesen(db, [platz], e.ab, e.bis_datum);
  const termine: AboTermin[] = daten.map((d) => {
    const f = regelnPruefen({ platz, datum: d, von, bis }, true);
    if (f) return { datum: d, konflikt: f };
    // Abo-Reservierungen (Bewerbungen, Angebote) stehen der Anlage eines Abos nicht im Weg – sie sperren nur Einzelbuchungen
    const b = bel.find((x) => !x.abo && x.datum === d && x.von < bis && x.bis > von);
    return { datum: d, konflikt: b ? `belegt ${hhmm(b.von)}–${hhmm(b.bis)} Uhr (${b.fest ? b.fest.bezeichnung : b.reserviert ? 'gerade in Auswahl' : b.status === '3' ? 'Abo' : 'Einzel'}${b.fest ? '' : `, ${b.kunde || 'ohne Namen'}`})` : null };
  });
  const preis = preisVon(platz, e.ab, von, bis, '3', await preiseLesen(db));
  return { platz: platz.name, kunde: m ? condense(`${m.vorname ?? ''} ${m.nachname ?? ''}`) : condense(e.kunde ?? ''), wochentag: wochentagText(e.ab), termine, preis };
}

export async function aboAnlegen(tx: Db, e: AboEingabe, ueberspringen: boolean): Promise<{ bid: string; text: string }> {
  await sperren(tx, e.platz_id, 'abo');
  const v = await aboVorschau(tx, e);
  const frei = v.termine.filter((t) => !t.konflikt);
  const belegt = v.termine.filter((t) => t.konflikt);
  if (belegt.length && !ueberspringen) {
    throw new BusinessError(`${belegt.length} Termin(e) nicht frei: ${belegt.slice(0, 5).map((t) => `${dat(t.datum)} (${t.konflikt})`).join('; ')}${belegt.length > 5 ? ' …' : ''}`);
  }
  if (!frei.length) throw new BusinessError('Kein freier Termin in diesem Zeitraum.');
  const platz = await platzLesen(tx, e.platz_id);
  const [lnk] = await tx`select benutzer_id::text from tco.mitglied_benutzer where adrnr = ${e.adrnr} order by angelegt_am, benutzer_id limit 1`;
  const bid = await neueBid(tx);
  const von = minuten(e.von);
  const bis = e.bis === '24:00' ? 1440 : minuten(e.bis);
  for (const t of frei) {
    await tx`insert into tco.bookings (bid, datum, time_start, time_ende, kunde, status, description, preis, erstellt, assigned, text, platz, benutzer_id, quelle)
             values (${bid}, ${t.datum}, ${hhmm(von)}, ${hhmm(bis)}, ${v.kunde.toUpperCase()}, '3', ${beschreibung({ platz, datum: t.datum, von, bis })},
                     ${v.preis.betrag}, ${jetzt().datum}, ${platz.abrechnen ? '' : 'X'}, ${e.text?.trim() || null}, ${platz.name}, ${lnk?.benutzer_id ?? null}, ${QUELLE})`;
  }
  return { bid, text: `Abo ${bid} für ${v.kunde} angelegt: ${frei.length} Termin(e) ${v.wochentag}s ${hhmm(von)}–${hhmm(bis)} Uhr auf ${platz.name}${belegt.length ? `, ${belegt.length} belegte Termin(e) ausgelassen` : ''}.` };
}

/** Vorabreservierung des Vereins (z. B. „VORABRESERVIERUNG HALLE“): nur von Belang, solange sie läuft oder bevorsteht */
export const istVorabreservierung = (kunde: string | null | undefined): boolean => /vorabreservierung/i.test(kunde ?? '');

/**
 * Abos der Platzverwaltung: im Portal angelegte und aus EP3 übernommene (EP3 gibt es nicht mehr, gepflegt wird hier).
 * Laufende zuerst; beendete nur, wenn ihr letzter Termin höchstens 180 Tage zurückliegt – beendete Vorabreservierungen gar nicht (27.12.2026).
 */
export async function abosLesen(db: Db) {
  const rows = await db`
    select b.bid, min(b.platz) as platz, min(b.kunde) as kunde, min(b.datum)::text as erster, max(b.datum)::text as letzter,
           to_char(min(b.time_start), 'HH24:MI') as von, to_char(max(b.time_ende), 'HH24:MI') as bis,
           count(*) filter (where b.status = '3')::int as termine, count(*) filter (where b.status = '3' and b.datum >= current_date)::int as kommend,
           count(*) filter (where b.assigned = 'Y')::int as abgerechnet, min(b.text) as text,
           case when bool_or(b.quelle = ${QUELLE}) then 'Portal' else 'EP3' end as quelle, min(b.gruppe_id) as gruppe_id
      from tco.bookings b
     where b.bid in (select bid from tco.bookings where status = '3' and datum >= current_date - 180)
     group by b.bid
     order by (count(*) filter (where b.status = '3' and b.datum >= current_date) > 0) desc, min(b.datum) desc, b.bid`;
  return rows.filter((r) => r.kommend > 0 || !istVorabreservierung(r.kunde)).map((r) => ({ ...r, wochentag: wochentagText(r.erster) }));
}

/** Termin eines Abos in der Platzverwaltung (Abos → Termine) */
export interface AboSerienTermin {
  datum: string; wochentag: string; von: string; bis: string; storniert: boolean; storno_grund: string | null; vergangen: boolean;
  /** in einer Hallenrechnung enthalten bzw. als abgerechnet gekennzeichnet – Storno nur mit Kommentar */
  abgerechnet: boolean; rechnung: string | null;
}

/**
 * Platzverwaltung → Abos → „Termine“: alle Termine einer Abo-Serie (aktive und stornierte), damit sich einzelne Termine
 * stornieren lassen, ohne das Abo zu beenden. Gilt für alle Abos – auch mit Einzelabrechnung und aus EP3 übernommene.
 */
export async function aboTermineLesen(db: Db, bid: string): Promise<{
  bid: string; kunde: string; platz: string; einzelabrechnung: boolean; quelle: 'Portal' | 'EP3'; termine: AboSerienTermin[];
}> {
  const rows = await db`
    select b.datum::text as datum, to_char(b.time_start, 'HH24:MI') as von, to_char(b.time_ende, 'HH24:MI') as bis, b.status, b.kunde, b.platz, b.quelle,
           coalesce(b.assigned, '') as assigned, b.storno_grund, (b.datum < current_date) as vergangen,
           (select max(r.rgnr_txt) from tco.rgpos r where r.bid = b.bid and (r.datum = b.datum or r.datum is null)) as rechnung,
           exists (select 1 from tco.bookings_ch c where c.bid = b.bid and c.status_abw = '1') as aboeinzel
      from tco.bookings b
     where b.bid = ${bid} and b.status in ('2', '3')
     order by b.datum`;
  // Abo: mindestens ein aktiver Abo-Termin – oder eine vollständig stornierte Serie (mehrere Termine unter einer Nummer)
  if (!rows.some((r) => r.status === '3') && rows.length < 2) throw new BusinessError('Abo nicht gefunden.', 404);
  const t0 = rows.find((r) => r.status === '3') ?? rows[0];
  return {
    bid, kunde: t0.kunde ?? '', platz: t0.platz ?? '–', einzelabrechnung: !!t0.aboeinzel,
    quelle: rows.some((r) => r.quelle === QUELLE) ? 'Portal' : 'EP3',
    termine: rows.map((r) => ({
      datum: r.datum, wochentag: wochentagText(r.datum), von: r.von, bis: r.bis, storniert: r.status === '2', storno_grund: r.storno_grund ?? null,
      vergangen: !!r.vergangen, abgerechnet: r.assigned === 'Y' || !!r.rechnung, rechnung: r.rechnung ?? null,
    })),
  };
}

/** Platzverwaltung → Abos → „Termine“: einen einzelnen Termin der Serie stornieren – das Abo läuft weiter */
export async function aboTerminVerwaltungStornieren(tx: Db, bid: string, datum: string, grund?: string | null): Promise<string> {
  const [b] = await tx`select status from tco.bookings where bid = ${bid} and datum = ${datum}`;
  if (!b) throw new BusinessError('Diesen Termin gibt es in dem Abo nicht.', 404);
  if (b.status === '2') throw new BusinessError('Der Termin ist bereits storniert.');
  if (b.status !== '3') throw new BusinessError('Das ist kein Abo-Termin.');
  const text = await verwaltungStornieren(tx, bid, datum, grund);
  const [rest] = await tx`select count(*)::int as n from tco.bookings where bid = ${bid} and status = '3' and datum >= current_date`;
  return `${text} Das Abo läuft weiter (${rest.n} kommende Termin(e)).`;
}

/**
 * Abo ab einem Datum beenden (Termine stornieren). Auch aus EP3 übernommene Abos; storno_portal: ein erneuter EP3-Import
 * setzt die Stornos nicht zurück. Bereits abgerechnete Termine (EP3-Abos werden als ganze Serie abgerechnet, alle Termine
 * sind dann gekennzeichnet) nur mit Kommentar – wie beim einzelnen Storno; die Rechnung selbst bleibt unverändert und muss
 * bei Bedarf in der App „Rechnungen verwalten“ korrigiert werden (Gutschrift).
 */
export async function aboBeenden(tx: Db, bid: string, ab: string, grund?: string | null): Promise<string> {
  const kommentar = grund?.trim() || null;
  const [z] = await tx`select count(*) filter (where coalesce(assigned, '') <> 'Y')::int as offen, count(*) filter (where assigned = 'Y')::int as abgerechnet
                         from tco.bookings where bid = ${bid} and status = '3' and datum >= ${ab}`;
  if (!z.offen && !z.abgerechnet) throw new BusinessError('Keine Abo-Termine ab diesem Datum.');
  if (z.abgerechnet && !kommentar) {
    throw new BusinessError(`${z.abgerechnet} Termin(e) ab ${dat(ab)} sind bereits abgerechnet – zum Beenden bitte einen Kommentar angeben.`);
  }
  const r = await tx`update tco.bookings set status = '2', geaendert = ${jetzt().datum}, storno_portal = now(), storno_grund = ${kommentar}
                      where bid = ${bid} and status = '3' and datum >= ${ab}
                      returning datum`;
  return `Abo ${bid}: ${r.length} Termin(e) ab ${dat(ab)} storniert.`
    + (z.abgerechnet ? ` ${z.abgerechnet} davon waren bereits abgerechnet – die Rechnung bitte in der App „Rechnungen verwalten“ prüfen.` : '');
}

/**
 * Verwaltung: einzelnen Termin stornieren – ohne Fristen, auch nachträglich und auch aus EP3 übernommene Buchungen
 * (storno_portal: der EP3-Import setzt sie nicht zurück). Storniert zählt nicht mehr in Statistiken und Abrechnung.
 * Auch abgerechnete Termine (in einer Hallenrechnung enthalten) – dann nur mit Kommentar; die Rechnung selbst bleibt
 * unverändert und muss bei Bedarf in der App „Rechnungen verwalten“ korrigiert werden (Gutschrift). Der Kommentar steht an der
 * Buchung (storno_grund).
 */
export async function verwaltungStornieren(tx: Db, bid: string, datum: string, grund?: string | null): Promise<string> {
  const [b] = await tx`select quelle, status, coalesce(assigned, '') as assigned from tco.bookings where bid = ${bid} and datum = ${datum}`;
  if (!b) throw new BusinessError('Buchung nicht gefunden.', 404);
  if (!['1', '3', '5'].includes(b.status)) throw new BusinessError('Die Buchung ist bereits storniert.');
  const [rg] = await tx`select rgnr_txt from tco.rgpos where bid = ${bid} and (datum = ${datum} or datum is null) order by rgnr_txt desc limit 1`;
  const abgerechnet = b.assigned === 'Y' || !!rg;
  const kommentar = grund?.trim() || null;
  if (abgerechnet && !kommentar) {
    throw new BusinessError(`Die Buchung ist ${rg ? `in der Rechnung ${rg.rgnr_txt}` : 'bereits abgerechnet'} enthalten – zum Stornieren bitte einen Kommentar angeben.`);
  }
  await tx`update tco.bookings set status = '2', geaendert = ${jetzt().datum}, storno_portal = now(), storno_grund = ${kommentar}
            where bid = ${bid} and datum = ${datum}`;
  return `Buchung ${bid} am ${dat(datum)} storniert${b.quelle !== QUELLE ? ' – bleibt auch beim nächsten EP3-Import storniert' : ''}.`
    + (abgerechnet ? ` Sie ist ${rg ? `in der Rechnung ${rg.rgnr_txt}` : 'bereits abgerechnet'} – die Rechnung bitte in der App „Rechnungen verwalten“ prüfen.` : '');
}

/** Buchung aus der Verwaltung: vereinsintern (ohne Rechnung) bleibt ohne Preis, sonst Preis laut Hallenpreisen */
const istIntern = (b: Record<string, unknown>) => b.assigned === 'X' && Number(b.preis ?? 0) === 0;

async function verwaltungsSlot(tx: Db, e: BuchungEingabe, ohneBid?: string): Promise<Slot> {
  const s = await slotAus(tx, e);
  if (s.bis <= s.von) throw new BusinessError('Die Endzeit liegt vor der Startzeit.');
  // Gültigkeitszeitraum des Platzes gilt nur für Mitglieder – wie bei Serie und Abo (regelnPruefen admin); inaktiv bleibt gesperrt
  if (!s.platz.aktiv) throw new BusinessError(`${s.platz.name} ist nicht aktiv.`);
  await sperren(tx, s.platz.id, s.datum);
  const f = await konflikt(tx, s, ohneBid);
  if (f) throw new BusinessError(f);
  return s;
}

/**
 * Verwaltung (#11): einen Portal-Termin (Einzel oder einzelner Abo-Termin) ändern – Platz, Tag, Uhrzeit, Notiz; ohne
 * Buchungsregeln (Vorlauf, Dauer), aber ohne Überschneidung. Der Preis wird neu berechnet (vereinsintern bleibt ohne Rechnung).
 */
export async function verwaltungAendern(tx: Db, bid: string, datumAlt: string, e: BuchungEingabe): Promise<string> {
  const [b] = await tx`select bid, status, quelle, coalesce(assigned, '') as assigned, preis, jugend_adrnr from tco.bookings where bid = ${bid} and datum = ${datumAlt}`;
  if (!b) throw new BusinessError('Buchung nicht gefunden.', 404);
  // auch aus EP3 übernommene Buchungen (EP3 gibt es nicht mehr) – portal_geaendert schützt sie vor einem erneuten Import
  if (b.assigned === 'Y') throw new BusinessError('Die Buchung ist bereits abgerechnet.');
  if (!['1', '3', '5'].includes(b.status)) throw new BusinessError('Die Buchung ist storniert.');
  const s = await verwaltungsSlot(tx, e, bid);
  if (s.datum !== datumAlt) {
    // Abo: je Serie und Tag ein Termin (BID + Datum)
    const [x] = await tx`select 1 from tco.bookings where bid = ${bid} and datum = ${s.datum}`;
    if (x) throw new BusinessError(`Die Serie hat am ${dat(s.datum)} bereits einen (ggf. stornierten) Termin – bitte stattdessen kopieren.`);
  }
  // kostenfreie Ferienstunde eines Trainingskinds: gilt auch am neuen Termin nur in einer freigegebenen Trainingszeit
  const kind = istJugendfrei(b) ? await einzelPreis(tx, s, b.jugend_adrnr) : null;
  const intern = !kind && istIntern(b);
  const preis = kind ? kind.preis.betrag : intern ? b.preis : preisVon(s.platz, s.datum, s.von, s.bis, b.status === '3' ? '3' : '1', await preiseLesen(tx)).betrag;
  await tx`update tco.bookings
              set datum = ${s.datum}, time_start = ${hhmm(s.von)}, time_ende = ${hhmm(s.bis)}, platz = ${s.platz.name}, description = ${beschreibung(s)},
                  preis = ${preis}, assigned = ${intern || !s.platz.abrechnen ? 'X' : ''}, jugend_adrnr = ${kind?.jugend ?? null}, text = ${e.text?.trim() || null}, geaendert = ${jetzt().datum},
                  portal_geaendert = now()
            where bid = ${bid} and datum = ${datumAlt}`;
  return `Termin geändert: ${s.platz.name} am ${beschreibung(s)}.`;
}

/**
 * Verwaltung (#11): Termin kopieren – neue Einzelbuchung für dieselbe Person bzw. denselben vereinsinternen Namen
 * (auch von Abo- und EP3-Terminen) auf Platz, Tag und Uhrzeit des Ziels.
 */
export async function verwaltungKopieren(tx: Db, bid: string, datumAlt: string, e: BuchungEingabe): Promise<{ bid: string; text: string }> {
  const [b] = await tx`select bid, status, kunde, benutzer_id, coalesce(assigned, '') as assigned, preis, text, jugend_adrnr from tco.bookings where bid = ${bid} and datum = ${datumAlt}`;
  if (!b) throw new BusinessError('Buchung nicht gefunden.', 404);
  const s = await verwaltungsSlot(tx, e);
  const kind = istJugendfrei(b) ? await einzelPreis(tx, s, b.jugend_adrnr) : null;
  const intern = !kind && istIntern(b);
  const preis = kind ? kind.preis.betrag : intern ? 0 : preisVon(s.platz, s.datum, s.von, s.bis, '1', await preiseLesen(tx)).betrag;
  const neu = await neueBid(tx);
  await tx`insert into tco.bookings (bid, datum, time_start, time_ende, kunde, status, description, preis, erstellt, assigned, text, platz, benutzer_id, quelle, jugend_adrnr)
           values (${neu}, ${s.datum}, ${hhmm(s.von)}, ${hhmm(s.bis)}, ${b.kunde}, '1', ${beschreibung(s)}, ${preis}, ${jetzt().datum},
                   ${intern || !s.platz.abrechnen ? 'X' : ''}, ${e.text === undefined ? b.text : e.text?.trim() || null}, ${s.platz.name}, ${b.benutzer_id}, ${QUELLE},
                   ${kind?.jugend ?? null})`;
  return { bid: neu, text: `Kopie angelegt: ${condense(b.kunde ?? '')} – ${s.platz.name} am ${beschreibung(s)}.` };
}

/** Verwaltung: Benutzer mit Mitgliedszuordnung und Mitglieder zur Auswahl */
export async function benutzerListe(db: Db) {
  const benutzer = await db`
    select u.id::text as id, u.display_name as name, u.username, a.adrnr,
           nullif(trim(coalesce(m.vorname, '') || ' ' || coalesce(m.nachname, '')), '') as mitglied
      from core.users u
      left join tco.mitglied_benutzer a on a.benutzer_id = u.id
      left join tco.mitglieder m on m.adrnr = a.adrnr
     where u.active
     order by u.display_name`;
  const mitglieder = await db`
    select adrnr, trim(coalesce(vorname, '') || ' ' || coalesce(nachname, '')) as name
      from tco.mitglieder where austritt is null or austritt >= current_date
     order by nachname, vorname`;
  return { benutzer, mitglieder };
}
