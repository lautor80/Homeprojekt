/**
 * App „Fundsachen“ (Issue #808): Daten und Abläufe.
 *
 *  - Melden: jeder mit „Fundsachen melden“ – Fotos (höchstens 3), Beschreibung, Fundort, Funddatum, Ablageort (fester Ort oder
 *    „bei Person …“, Pflicht), Wertsache.
 *  - Fundliste: alles, was noch im Verein liegt – ohne Ablageort (regeln.ts: ablageSichtbar). „Gehört mir“ meldet den Anspruch.
 *  - Verwalten: Fall übernehmen, bestätigen bzw. ablehnen, umlagern, Rückgabe/Übergabe vermerken, nach der Frist abschließen.
 *  - Lauf (Job): Erinnerung bei abgelaufener Frist (einmal je Fund), Fotos abgeschlossener Funde nach der Fotofrist löschen.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { addTage, condense, dat, heute } from '../format.js';
import { fotoLesen } from '../instandhaltung/regeln.js';
import {
  ABSCHLUSS, ablageSichtbar, fristAbgelaufen, fristEnde, fundNummer, nurUebergabe, selbstAbholen, STATUS, STATUS_LISTE, type Abschluss, type Status,
} from './regeln.js';

export interface Ich { id: string | null; name: string }

export async function cfgLesen(db: Db) {
  const [c] = await db`select frist_tage, foto_frist_tage from tco.fund_cfg where id = 1`;
  const orte = await db`select id, name, sort, aktiv from tco.fund_ablageort order by sort, name`;
  return {
    frist_tage: Number(c?.frist_tage ?? 60), foto_frist_tage: Number(c?.foto_frist_tage ?? 90),
    ablageorte: orte.map((o) => ({ id: Number(o.id), name: o.name as string, aktiv: !!o.aktiv })),
  };
}

export async function cfgSichern(tx: Db, c: { frist_tage: number; foto_frist_tage: number; ablageorte: { id?: number | null; name: string; aktiv: boolean }[] }): Promise<string> {
  await tx`update tco.fund_cfg set frist_tage = ${c.frist_tage}, foto_frist_tage = ${c.foto_frist_tage} where id = 1`;
  const namen = new Set<string>();
  let sort = 0;
  for (const o of c.ablageorte) {
    const name = condense(o.name);
    if (!name) throw new BusinessError('Bitte jedem Ablageort einen Namen geben.');
    if (namen.has(name.toLowerCase())) throw new BusinessError(`Den Ablageort „${name}“ gibt es doppelt.`);
    namen.add(name.toLowerCase());
    sort++;
    if (o.id) await tx`update tco.fund_ablageort set name = ${name}, aktiv = ${o.aktiv}, sort = ${sort} where id = ${o.id}`;
    else await tx`insert into tco.fund_ablageort (name, aktiv, sort) values (${name}, ${o.aktiv}, ${sort})`;
  }
  return 'Einstellungen der Fundsachen gesichert.';
}

/** Fundorte zur Auswahl: Orte der Instandhaltung (Clubhaus, Halle, Plätze …) */
export async function fundorte(db: Db): Promise<string[]> {
  return (await db`select bezeichnung from tco.ih_anlage where aktiv order by sort, bezeichnung`).map((r) => r.bezeichnung as string);
}

async function verlauf(tx: Db, fundId: number, ich: Ich, aktion: string, text: string) {
  await tx`insert into tco.fund_verlauf (fund_id, von, aktion, text) values (${fundId}, ${ich.name}, ${aktion}, ${text})`;
}

async function ablageText(db: Db, f: { ablage_id: number | null; ablage_person: string | null }) {
  if (f.ablage_person?.trim()) return `bei ${f.ablage_person.trim()}`;
  const [o] = f.ablage_id ? await db`select name from tco.fund_ablageort where id = ${f.ablage_id}` : [];
  return (o?.name as string) ?? '–';
}

async function ablagePruefen(db: Db, a: { ablage_id?: number | null; ablage_person?: string | null }) {
  const person = condense(a.ablage_person ?? '') || null;
  if (!person && !a.ablage_id) throw new BusinessError('Bitte angeben, wo die Sache jetzt liegt (Ablageort oder „bei Person …“).');
  if (person) return { ablage_id: null, ablage_person: person };
  const [o] = await db`select id from tco.fund_ablageort where id = ${a.ablage_id!} and aktiv`;
  if (!o) throw new BusinessError('Ablageort nicht gefunden.');
  return { ablage_id: Number(o.id), ablage_person: null };
}

export interface FundNeu {
  beschreibung: string; fundort: string; fund_datum: string; wertsache: boolean;
  ablage_id?: number | null; ablage_person?: string | null; fotos: { name: string; data: string }[];
}

export async function fundMelden(tx: Db, d: FundNeu, ich: Ich): Promise<{ id: number; nummer: string; text: string }> {
  const beschreibung = condense(d.beschreibung);
  const fundort = condense(d.fundort);
  if (!beschreibung) throw new BusinessError('Bitte beschreiben, was gefunden wurde.');
  if (!fundort) throw new BusinessError('Bitte den Fundort angeben.');
  if (d.fund_datum > heute()) throw new BusinessError('Das Funddatum liegt in der Zukunft.');
  if (d.fotos.length > 3) throw new BusinessError('Höchstens 3 Fotos.');
  const fotos = d.fotos.map((f) => { try { return { name: f.name.slice(0, 120) || 'foto', ...fotoLesen(f.data) }; } catch (e) { throw new BusinessError((e as Error).message); } });
  const ablage = await ablagePruefen(tx, d);
  const jahr = Number(heute().slice(0, 4));
  await tx`select pg_advisory_xact_lock(hashtext('tco.fund.nummer'))`;
  const [n] = await tx`select count(*)::int as n from tco.fund where nummer like ${`F-${jahr}-%`}`;
  const nummer = fundNummer(jahr, Number(n.n) + 1);
  const [f] = await tx`insert into tco.fund (nummer, beschreibung, fundort, fund_datum, wertsache, ablage_id, ablage_person, gemeldet_von, gemeldet_id)
                       values (${nummer}, ${beschreibung}, ${fundort}, ${d.fund_datum}, ${d.wertsache}, ${ablage.ablage_id}, ${ablage.ablage_person}, ${ich.name}, ${ich.id})
                       returning id`;
  for (const x of fotos) await tx`insert into tco.fund_foto (fund_id, name, mime, daten, groesse) values (${f.id}, ${x.name}, ${x.mime}, ${x.daten}, ${x.daten.length})`;
  await verlauf(tx, f.id, ich, 'GEMELDET', `Gefunden am ${dat(d.fund_datum)} (${fundort}), abgelegt: ${await ablageText(tx, ablage)}${d.wertsache ? ' – Wertsache' : ''}`);
  return { id: Number(f.id), nummer, text: `Danke! Fund ${nummer} ist gemeldet.` };
}

const SPALTEN = (db: Db) => db`
  f.id, f.nummer, f.beschreibung, f.fundort, to_char(f.fund_datum, 'YYYY-MM-DD') as fund_datum, f.wertsache, f.ablage_id, f.ablage_person, o.name as ablage_name,
  f.status, f.gemeldet_von, f.gemeldet_id, f.gemeldet_am, f.bearbeiter_id, f.bearbeiter_name, f.anspruch_id, f.anspruch_name, f.anspruch_am, f.bestaetigt_am,
  f.abschluss_am, f.abschluss_von, f.empfaenger, f.notiz,
  coalesce((select array_agg(x.id order by x.id) from tco.fund_foto x where x.fund_id = f.id), '{}') as fotos`;

export interface Fund {
  id: number; nummer: string; beschreibung: string; fundort: string; fund_datum: string; wertsache: boolean; status: Status; status_text: string;
  fotos: number[]; frist_ende: string; frist_abgelaufen: boolean;
  /** nur wer sie sehen darf (ablageSichtbar) */
  ablage: string | null; ablage_id: number | null; ablage_person: string | null; nur_uebergabe: boolean;
  mein_anspruch: boolean; selbst_abholen: boolean; angefragt: boolean;
  // nur Verwalter
  gemeldet_von?: string; gemeldet_am?: string; bearbeiter_name?: string | null; bearbeiter_ich?: boolean; anspruch_name?: string | null; anspruch_am?: string | null;
  abschluss_am?: string | null; abschluss_von?: string | null; empfaenger?: string | null; notiz?: string | null;
}

function zeile(r: Record<string, unknown>, frist: number, o: { verwalten: boolean; benutzer: string | null }, h: string): Fund {
  const f = { status: r.status as string, wertsache: !!r.wertsache, ablage_person: (r.ablage_person as string | null) ?? null, anspruch_id: (r.anspruch_id as string | null) ?? null };
  const sichtbar = ablageSichtbar(f, o);
  const out: Fund = {
    id: Number(r.id), nummer: r.nummer as string, beschreibung: r.beschreibung as string, fundort: r.fundort as string, fund_datum: r.fund_datum as string,
    wertsache: f.wertsache, status: f.status as Status, status_text: STATUS[f.status as Status] ?? f.status, fotos: (r.fotos as number[]).map(Number),
    frist_ende: fristEnde(r.fund_datum as string, frist), frist_abgelaufen: fristAbgelaufen(r.fund_datum as string, frist, h),
    ablage: sichtbar ? (f.ablage_person ? `bei ${f.ablage_person}` : (r.ablage_name as string | null) ?? null) : null,
    ablage_id: sichtbar ? (r.ablage_id as number | null) : null, ablage_person: sichtbar ? f.ablage_person : null,
    nur_uebergabe: nurUebergabe(f), mein_anspruch: !!o.benutzer && f.anspruch_id === o.benutzer, selbst_abholen: selbstAbholen(f, o.benutzer),
    angefragt: f.status !== 'OFFEN' && f.anspruch_id !== null,
  };
  if (o.verwalten) {
    Object.assign(out, {
      gemeldet_von: r.gemeldet_von, gemeldet_am: String(r.gemeldet_am), bearbeiter_name: r.bearbeiter_name ?? null, bearbeiter_ich: !!o.benutzer && r.bearbeiter_id === o.benutzer,
      anspruch_name: r.anspruch_name ?? null, anspruch_am: r.anspruch_am ? String(r.anspruch_am) : null,
      abschluss_am: r.abschluss_am ? String(r.abschluss_am) : null, abschluss_von: r.abschluss_von ?? null, empfaenger: r.empfaenger ?? null, notiz: r.notiz ?? null,
    });
  }
  return out;
}

/** Fundliste: was noch im Verein liegt (Mitglieder) bzw. mit `alle` auch Abgeschlossenes (Verwalter) */
export async function listeLesen(db: Db, o: { verwalten: boolean; benutzer: string | null; alle?: boolean }): Promise<Fund[]> {
  const { frist_tage } = await cfgLesen(db);
  const status = o.alle && o.verwalten ? Object.keys(STATUS) : STATUS_LISTE;
  const rows = await db`select ${SPALTEN(db)} from tco.fund f left join tco.fund_ablageort o on o.id = f.ablage_id
                         where f.status = any(${status}::text[]) order by f.fund_datum desc, f.id desc limit 500`;
  const h = heute();
  return rows.map((r) => zeile(r, frist_tage, o, h));
}

export async function fundLesen(db: Db, id: number, o: { verwalten: boolean; benutzer: string | null }) {
  const { frist_tage } = await cfgLesen(db);
  const [r] = await db`select ${SPALTEN(db)} from tco.fund f left join tco.fund_ablageort o on o.id = f.ablage_id where f.id = ${id}`;
  if (!r || (!o.verwalten && !STATUS_LISTE.includes(r.status as Status))) throw new BusinessError('Fund nicht gefunden.', 404);
  const fund = zeile(r, frist_tage, o, heute());
  const historie = o.verwalten ? (await db`select am, von, aktion, text from tco.fund_verlauf where fund_id = ${id} order by am, id`)
    .map((v) => ({ am: String(v.am), von: v.von as string, aktion: v.aktion as string, text: v.text as string })) : [];
  return { fund, historie };
}

interface FundZeile {
  id: number; nummer: string; beschreibung: string; status: Status; wertsache: boolean; ablage_id: number | null; ablage_person: string | null;
  anspruch_id: string | null; anspruch_name: string | null; fund_datum: Date | string;
}
async function sperren(tx: Db, id: number): Promise<FundZeile> {
  const [f] = await tx<FundZeile[]>`select id, nummer, beschreibung, status, wertsache, ablage_id, ablage_person, anspruch_id, anspruch_name, fund_datum from tco.fund where id = ${id} for update`;
  if (!f) throw new BusinessError('Fund nicht gefunden.', 404);
  return f;
}

/** „Gehört mir“ – Ergebnis: Text und Nummer für die Nachricht an die Verwalter */
export async function gehoertMir(tx: Db, id: number, ich: Ich): Promise<{ text: string; nummer: string; beschreibung: string }> {
  if (!ich.id) throw new BusinessError('Bitte anmelden.', 401);
  const f = await sperren(tx, id);
  if (f.status !== 'OFFEN') {
    if (f.anspruch_id === ich.id) throw new BusinessError('Du hast das schon gemeldet – ein Verantwortlicher meldet sich.');
    throw new BusinessError(STATUS_LISTE.includes(f.status) ? 'Für diesen Fund hat sich schon jemand gemeldet. Bitte wende dich an einen Verantwortlichen.' : 'Der Fund ist schon abgeschlossen.');
  }
  await tx`update tco.fund set status = 'ANGEFRAGT', anspruch_id = ${ich.id}, anspruch_name = ${ich.name}, anspruch_am = now() where id = ${id}`;
  await verlauf(tx, id, ich, 'ANSPRUCH', `„Gehört mir“ von ${ich.name}`);
  return { text: 'Danke! Die Verantwortlichen sind benachrichtigt und bestätigen dir, wo du die Sache bekommst.', nummer: f.nummer, beschreibung: f.beschreibung };
}

/** eigenen Anspruch zurückziehen */
export async function anspruchZurueck(tx: Db, id: number, ich: Ich): Promise<string> {
  const f = await sperren(tx, id);
  if (!ich.id || f.anspruch_id !== ich.id || !['ANGEFRAGT', 'BESTAETIGT'].includes(f.status)) throw new BusinessError('Kein offener Anspruch von dir.');
  await tx`update tco.fund set status = 'OFFEN', anspruch_id = null, anspruch_name = null, anspruch_am = null, bestaetigt_am = null where id = ${id}`;
  await verlauf(tx, id, ich, 'ANSPRUCH_ZURUECK', `${ich.name} hat „Gehört mir“ zurückgezogen`);
  return 'Zurückgezogen.';
}

export async function uebernehmen(tx: Db, id: number, ich: Ich, an: boolean): Promise<string> {
  const f = await sperren(tx, id);
  if (!STATUS_LISTE.includes(f.status)) throw new BusinessError('Der Fund ist schon abgeschlossen.');
  await tx`update tco.fund set bearbeiter_id = ${an ? ich.id : null}, bearbeiter_name = ${an ? ich.name : null} where id = ${id}`;
  await verlauf(tx, id, ich, 'FALL', an ? `Fall übernommen von ${ich.name}` : 'Fall wieder freigegeben');
  return an ? `Du kümmerst dich um ${f.nummer}.` : `${f.nummer} ist wieder frei.`;
}

/** Anspruch bestätigen oder ablehnen – Ergebnis für die Nachricht an den Besitzer */
export async function anspruchEntscheiden(tx: Db, id: number, ich: Ich, ok: boolean, grund: string | null): Promise<{ text: string; an: string | null; nachricht: string; nummer: string }> {
  const f = await sperren(tx, id);
  if (f.status !== 'ANGEFRAGT') throw new BusinessError('Es liegt kein „Gehört mir“ zur Entscheidung vor.');
  const an = f.anspruch_id as string | null;
  if (ok) {
    await tx`update tco.fund set status = 'BESTAETIGT', bestaetigt_am = now(), bearbeiter_id = coalesce(bearbeiter_id, ${ich.id}), bearbeiter_name = coalesce(bearbeiter_name, ${ich.name}) where id = ${id}`;
    await verlauf(tx, id, ich, 'BESTAETIGT', `Besitzer ${f.anspruch_name} bestätigt`);
    const nachricht = nurUebergabe(f)
      ? `${f.beschreibung}: Bitte mit ${ich.name} (bzw. einem Verantwortlichen) die Übergabe absprechen.`
      : `${f.beschreibung} liegt in „${await ablageText(tx, f)}“ – bitte abholen und in der App „Abgeholt“ tippen.`;
    return { text: `${f.anspruch_name} ist bestätigt und benachrichtigt.`, an, nachricht, nummer: f.nummer };
  }
  await tx`update tco.fund set status = 'OFFEN', anspruch_id = null, anspruch_name = null, anspruch_am = null where id = ${id}`;
  await verlauf(tx, id, ich, 'ABGELEHNT', `„Gehört mir“ von ${f.anspruch_name} abgelehnt${grund ? `: ${grund}` : ''}`);
  return { text: 'Abgelehnt – der Fund steht wieder in der Liste.', an, nachricht: `${f.beschreibung}: Die Sache konnte dir nicht zugeordnet werden${grund ? ` (${grund})` : ''}.`, nummer: f.nummer };
}

export async function umlagern(tx: Db, id: number, ich: Ich, a: { ablage_id?: number | null; ablage_person?: string | null }): Promise<string> {
  const f = await sperren(tx, id);
  if (!STATUS_LISTE.includes(f.status)) throw new BusinessError('Der Fund ist schon abgeschlossen.');
  const neu = await ablagePruefen(tx, a);
  const alt = await ablageText(tx, f);
  const jetzt = await ablageText(tx, neu);
  if (alt === jetzt) return 'Unverändert.';
  await tx`update tco.fund set ablage_id = ${neu.ablage_id}, ablage_person = ${neu.ablage_person} where id = ${id}`;
  await verlauf(tx, id, ich, 'UMGELAGERT', `Umgelagert: ${alt} → ${jetzt}`);
  return `${f.nummer} liegt jetzt: ${jetzt}.`;
}

export async function aendern(tx: Db, id: number, ich: Ich, d: { beschreibung: string; fundort: string; wertsache: boolean; notiz: string | null }): Promise<string> {
  const f = await sperren(tx, id);
  const beschreibung = condense(d.beschreibung), fundort = condense(d.fundort);
  if (!beschreibung || !fundort) throw new BusinessError('Bitte Beschreibung und Fundort angeben.');
  await tx`update tco.fund set beschreibung = ${beschreibung}, fundort = ${fundort}, wertsache = ${d.wertsache}, notiz = ${condense(d.notiz ?? '') || null} where id = ${id}`;
  if (!!f.wertsache !== d.wertsache) await verlauf(tx, id, ich, 'WERTSACHE', d.wertsache ? 'Als Wertsache gekennzeichnet' : 'Nicht mehr als Wertsache gekennzeichnet');
  return `${f.nummer} gesichert.`;
}

/**
 * Rückgabe vermerken: der bestätigte Besitzer selbst („Abgeholt“, wenn keine Übergabe nötig ist) oder ein Verantwortlicher
 * (Übergabe an den Besitzer oder einen anderen Empfänger).
 */
export async function zurueckgeben(tx: Db, id: number, ich: Ich, o: { verwalten: boolean; empfaenger: string | null }): Promise<string> {
  const f = await sperren(tx, id);
  if (!STATUS_LISTE.includes(f.status)) throw new BusinessError('Der Fund ist schon abgeschlossen.');
  let empfaenger: string;
  if (o.verwalten) {
    empfaenger = condense(o.empfaenger ?? '') || (f.anspruch_name as string | null) || '';
    if (!empfaenger) throw new BusinessError('Bitte angeben, wer die Sache bekommen hat.');
  } else {
    if (!selbstAbholen(f, ich.id)) throw new BusinessError(nurUebergabe(f) && f.anspruch_id === ich.id ? 'Diese Sache übergibt ein Verantwortlicher.' : 'Abholen kannst du erst nach der Bestätigung.', 403);
    empfaenger = ich.name;
  }
  await tx`update tco.fund set status = 'ZURUECK', empfaenger = ${empfaenger}, abschluss_am = now(), abschluss_von = ${ich.name} where id = ${id}`;
  await verlauf(tx, id, ich, 'ZURUECK', o.verwalten ? `Übergeben an ${empfaenger}` : `Abgeholt von ${empfaenger}`);
  return o.verwalten ? `${f.nummer} an ${empfaenger} übergeben.` : 'Schön, dass es wieder da ist!';
}

/** nach Ablauf der Frist abschließen: spenden, entsorgen oder in den Vereinsbestand übernehmen */
export async function abschliessen(tx: Db, id: number, ich: Ich, art: Abschluss, notiz: string | null): Promise<string> {
  const f = await sperren(tx, id);
  if (!STATUS_LISTE.includes(f.status)) throw new BusinessError('Der Fund ist schon abgeschlossen.');
  if (f.status !== 'OFFEN') throw new BusinessError('Für diesen Fund hat sich jemand gemeldet – bitte zuerst entscheiden.');
  const { frist_tage } = await cfgLesen(tx);
  const datum = f.fund_datum instanceof Date ? f.fund_datum.toISOString().slice(0, 10) : String(f.fund_datum).slice(0, 10);
  if (!fristAbgelaufen(datum, frist_tage, heute())) throw new BusinessError(`Die Aufbewahrungsfrist läuft noch bis ${dat(fristEnde(datum, frist_tage))}.`);
  const n = condense(notiz ?? '') || null;
  await tx`update tco.fund set status = ${art}, abschluss_am = now(), abschluss_von = ${ich.name}, notiz = coalesce(${n}, notiz) where id = ${id}`;
  await verlauf(tx, id, ich, art, `Abgeschlossen: ${ABSCHLUSS[art]}${n ? ` – ${n}` : ''}`);
  return `${f.nummer} abgeschlossen (${ABSCHLUSS[art]}).`;
}

/** Foto: Verwalter immer, alle anderen nur von Funden, die noch in der Liste stehen */
export async function fotoLesenDb(db: Db, fotoId: number, verwalten: boolean) {
  const [r] = await db`select x.mime, x.daten, f.status from tco.fund_foto x join tco.fund f on f.id = x.fund_id where x.id = ${fotoId}`;
  if (!r || (!verwalten && !STATUS_LISTE.includes(r.status as Status))) throw new BusinessError('Foto nicht gefunden.', 404);
  return { mime: r.mime as string, daten: r.daten as Buffer };
}

/** Job: Funde mit abgelaufener Frist (einmal melden), Fotos abgeschlossener Funde löschen */
export async function lauf(tx: Db, h = heute()): Promise<{ abgelaufen: { nummer: string; beschreibung: string }[]; fotosGeloescht: number }> {
  const { frist_tage, foto_frist_tage } = await cfgLesen(tx);
  const grenze = addTage(h, -frist_tage - 1);
  const abgelaufen = await tx`update tco.fund set frist_erinnert = true
                               where status = 'OFFEN' and not frist_erinnert and fund_datum <= ${grenze}::date returning nummer, beschreibung`;
  const fotoGrenze = addTage(h, -foto_frist_tage);
  const weg = await tx`delete from tco.fund_foto x using tco.fund f
                        where f.id = x.fund_id and f.abschluss_am is not null and f.abschluss_am < ${fotoGrenze}::date returning x.id`;
  return { abgelaufen: abgelaufen.map((r) => ({ nummer: r.nummer as string, beschreibung: r.beschreibung as string })), fotosGeloescht: weg.length };
}

/** Arbeitsvorrat (Bereich „Clubhaus“): „Gehört mir“ zu entscheiden, bestätigt und nicht abgeholt, Frist abgelaufen */
export async function aufgaben(db: Db) {
  const { frist_tage } = await cfgLesen(db);
  const h = heute();
  const rows = await db`select id, nummer, beschreibung, status, anspruch_name, bearbeiter_name, to_char(fund_datum, 'YYYY-MM-DD') as fund_datum,
                               to_char(coalesce(anspruch_am, gemeldet_am) at time zone 'Europe/Berlin', 'YYYY-MM-DD') as seit
                          from tco.fund where status = any(${STATUS_LISTE}::text[]) order by fund_datum`;
  const out = [];
  for (const r of rows) {
    const bei = r.bearbeiter_name ? ` · übernommen von ${r.bearbeiter_name}` : '';
    if (r.status === 'ANGEFRAGT') {
      out.push({ key: `FUND:${r.id}`, bereich: 'Clubhaus', icon: 'search', state: 'Critical' as const, titel: `Fundsache: „Gehört mir“ – ${r.nummer}`,
        text: `${r.anspruch_name} meldet: ${r.beschreibung}${bei}. Bitte bestätigen oder ablehnen.`, datum: r.seit, pfad: `/tco/fundsachen?id=${r.id}` });
    } else if (r.status === 'OFFEN' && fristAbgelaufen(r.fund_datum, frist_tage, h)) {
      out.push({ key: `FUND:${r.id}`, bereich: 'Clubhaus', icon: 'search', state: 'Information' as const, titel: `Fundsache: Frist abgelaufen – ${r.nummer}`,
        text: `${r.beschreibung} (gefunden ${dat(r.fund_datum)})${bei}. Spenden, entsorgen oder in den Vereinsbestand übernehmen.`, datum: fristEnde(r.fund_datum, frist_tage), pfad: `/tco/fundsachen?id=${r.id}` });
    }
  }
  return out;
}
