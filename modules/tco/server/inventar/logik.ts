/**
 * Inventar des Vereins – Datenzugriff: Gegenstände pflegen, aussondern (statt löschen), Ausleihe und Rückgabe,
 * Übersicht mit abgeleitetem Status, CSV-Export und Einträge für den Arbeitsvorrat. Die Regeln stehen in ./regeln.ts.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import type { Aufgabe } from '../../../../server/src/lib/arbeitsvorrat.js';
import { dat } from '../format.js';
import type { Db } from '../verein.js';
import {
  anzahlFehler, ausleiheFehler, aussondernFehler, csvSchreiben, inventarNummer, pruefung, rueckgabeFehler, status, ueberfaellig, verfuegbar,
  zustandNachRueckgabe, type Zeile, type Zustand,
} from './regeln.js';

export const P_INV = { display: 'tco.inventar:display', edit: 'tco.inventar:edit' };

export interface Ich { id: string | null; name: string }
export interface Stamm {
  bezeichnung: string; kategorie: string; anlage_id: number | null; anzahl: number; anschaffung_am: string | null; anschaffungswert: number | null;
  zustand: Zustand; seriennummer: string | null; notiz: string | null; pruefung_am: string | null;
}
export interface Ausleihe {
  id: number; gegenstand_id: number; menge: number; adrnr: string | null; name: string; ausgegeben_am: string; rueckgabe_geplant: string | null;
  notiz: string | null; ausgegeben_von: string; zurueck_am: string | null; zurueck_zustand: Zustand | null; zurueck_notiz: string | null;
  zurueck_von: string | null; ueberfaellig: boolean;
}
type Roh = Omit<Zeile, 'offen' | 'verfuegbar' | 'status' | 'pruefung' | 'ueberfaellig' | 'entleiher' | 'naechste_rueckgabe'>;

const AUSLEIHE_SPALTEN = `id::int as id, gegenstand_id, menge, adrnr, name, ausgegeben_am, rueckgabe_geplant, notiz, ausgegeben_von,
                          zurueck_am, zurueck_zustand, zurueck_notiz, zurueck_von`;

/** Übersicht: alle Gegenstände (oder einer) mit Standort, ausgeliehener Menge, Status, Prüfung und überfälligen Ausleihen */
export async function listeLesen(db: Db, heute: string, id: number | null = null): Promise<Zeile[]> {
  const rows = await db`
    select g.id, g.nummer, g.bezeichnung, g.kategorie, g.anlage_id, g.anzahl, g.anschaffung_am, g.anschaffungswert::float8 as anschaffungswert,
           g.zustand, g.seriennummer, g.notiz, g.pruefung_am, g.ausgesondert_am, g.aussonderung_grund,
           coalesce(case when a.gruppe <> '' then a.gruppe || ' · ' else '' end || a.bezeichnung, '') as standort
      from tco.inv_gegenstand g left join tco.ih_anlage a on a.id = g.anlage_id
     where ${id}::int is null or g.id = ${id}::int
     order by g.nummer` as unknown as Roh[];
  const offene = await db`
    select gegenstand_id, menge, name, rueckgabe_geplant, zurueck_am from tco.inv_ausleihe
     where zurueck_am is null and (${id}::int is null or gegenstand_id = ${id}::int)
     order by ausgegeben_am, id` as unknown as { gegenstand_id: number; menge: number; name: string; rueckgabe_geplant: string | null; zurueck_am: null }[];
  const je = new Map<number, typeof offene>();
  for (const o of offene) je.set(o.gegenstand_id, [...(je.get(o.gegenstand_id) ?? []), o]);
  return rows.map((g) => {
    const l = je.get(g.id) ?? [];
    const offen = l.reduce((s, o) => s + o.menge, 0);
    const termine = l.map((o) => o.rueckgabe_geplant).filter((t): t is string => !!t).sort();
    return {
      ...g, offen, verfuegbar: verfuegbar(g.anzahl, offen), status: status(g, offen), pruefung: pruefung(g, heute),
      ueberfaellig: l.filter((o) => ueberfaellig(o, heute)).length,
      entleiher: l.map((o) => `${o.name}${g.anzahl > 1 ? ` (${o.menge})` : ''}${o.rueckgabe_geplant ? ` bis ${dat(o.rueckgabe_geplant)}` : ''}`).join(', '),
      naechste_rueckgabe: termine[0] ?? null,
    };
  });
}

/** ein Gegenstand mit dem Verlauf seiner Ausleihen (offene zuerst, dann die jüngsten) */
export async function detailLesen(db: Db, id: number, heute: string): Promise<Zeile & { ausleihen: Ausleihe[] }> {
  const [g] = await listeLesen(db, heute, id);
  if (!g) throw new BusinessError('Gegenstand nicht gefunden.', 404);
  const ausleihen = (await db`
    select ${db.unsafe(AUSLEIHE_SPALTEN)} from tco.inv_ausleihe where gegenstand_id = ${id}
     order by (zurueck_am is null) desc, ausgegeben_am desc, id desc` as unknown as Omit<Ausleihe, 'ueberfaellig'>[])
    .map((a) => ({ ...a, ueberfaellig: ueberfaellig(a, heute) }));
  return { ...g, ausleihen };
}

/** Standorte: die Orte der Instandhaltung (Stammdaten dort) – inaktive nur, wenn sie noch verwendet werden */
export async function orteLesen(db: Db): Promise<{ id: number; text: string; aktiv: boolean }[]> {
  return (await db`
    select a.id, case when a.gruppe <> '' then a.gruppe || ' · ' else '' end || a.bezeichnung as text, a.aktiv
      from tco.ih_anlage a
     where a.aktiv or exists (select 1 from tco.inv_gegenstand g where g.anlage_id = a.id)
     order by a.gruppe, a.sort, a.bezeichnung`) as unknown as { id: number; text: string; aktiv: boolean }[];
}

/** bereits verwendete Kategorien (Vorschläge für das freie Feld) */
export async function kategorienLesen(db: Db): Promise<string[]> {
  return (await db`select distinct kategorie from tco.inv_gegenstand where kategorie <> '' order by 1`).map((r) => r.kategorie as string);
}

/** Mitglieder für die Ausgabe (nicht ausgetreten) */
export async function personenLesen(db: Db): Promise<{ adrnr: string; name: string }[]> {
  return (await db`
    select adrnr, trim(coalesce(vorname, '') || ' ' || coalesce(nachname, '')) as name from tco.mitglieder
     where austritt is null or austritt >= current_date
     order by nachname, vorname`) as unknown as { adrnr: string; name: string }[];
}

async function ortPruefen(tx: Db, anlageId: number | null): Promise<void> {
  if (anlageId == null) return;
  const [a] = await tx`select 1 from tco.ih_anlage where id = ${anlageId}`;
  if (!a) throw new BusinessError('Der Standort ist nicht (mehr) vorhanden – Orte pflegt die Instandhaltung (Stammdaten).');
}

export async function gegenstandAnlegen(tx: Db, b: Stamm): Promise<{ id: number; nummer: string; text: string }> {
  await ortPruefen(tx, b.anlage_id);
  const [{ n }] = await tx`select core.next_number('INVENTAR', 0)::int as n`;
  const nummer = inventarNummer(n);
  const [r] = await tx`
    insert into tco.inv_gegenstand (nummer, bezeichnung, kategorie, anlage_id, anzahl, anschaffung_am, anschaffungswert, zustand, seriennummer, notiz, pruefung_am)
    values (${nummer}, ${b.bezeichnung}, ${b.kategorie}, ${b.anlage_id}, ${b.anzahl}, ${b.anschaffung_am}, ${b.anschaffungswert}, ${b.zustand},
            ${b.seriennummer}, ${b.notiz}, ${b.pruefung_am})
    returning id`;
  return { id: r.id, nummer, text: `${nummer} ${b.bezeichnung} angelegt.` };
}

/** Gegenstand sperren und mit offen ausgeliehener Menge lesen (Teilausleihe: zwei Ausgaben gleichzeitig) */
async function sperren(tx: Db, id: number) {
  const [g] = await tx`select id, nummer, bezeichnung, anzahl, zustand, ausgesondert_am from tco.inv_gegenstand where id = ${id} for update`;
  if (!g) throw new BusinessError('Gegenstand nicht gefunden.', 404);
  const [o] = await tx`select coalesce(sum(menge), 0)::int as offen from tco.inv_ausleihe where gegenstand_id = ${id} and zurueck_am is null`;
  return { id: g.id as number, nummer: g.nummer as string, bezeichnung: g.bezeichnung as string, anzahl: g.anzahl as number, zustand: g.zustand as Zustand,
    ausgesondert_am: g.ausgesondert_am as string | null, offen: o.offen as number };
}

export async function gegenstandAendern(tx: Db, id: number, b: Stamm): Promise<{ text: string }> {
  const g = await sperren(tx, id);
  if (g.ausgesondert_am) throw new BusinessError('Der Gegenstand ist ausgesondert – bitte zuerst wieder aufnehmen.');
  const fehler = anzahlFehler(b.anzahl, g.offen);
  if (fehler) throw new BusinessError(fehler);
  await ortPruefen(tx, b.anlage_id);
  await tx`
    update tco.inv_gegenstand set bezeichnung = ${b.bezeichnung}, kategorie = ${b.kategorie}, anlage_id = ${b.anlage_id}, anzahl = ${b.anzahl},
           anschaffung_am = ${b.anschaffung_am}, anschaffungswert = ${b.anschaffungswert}, zustand = ${b.zustand}, seriennummer = ${b.seriennummer},
           notiz = ${b.notiz}, pruefung_am = ${b.pruefung_am}
     where id = ${id}`;
  return { text: `${g.nummer} ${b.bezeichnung} gesichert.` };
}

export async function aussondern(tx: Db, id: number, b: { datum: string; grund: string }, heute: string): Promise<{ text: string }> {
  const g = await sperren(tx, id);
  const fehler = aussondernFehler(g, b.datum, b.grund, heute);
  if (fehler) throw new BusinessError(fehler);
  await tx`update tco.inv_gegenstand set ausgesondert_am = ${b.datum}, aussonderung_grund = ${b.grund.trim()} where id = ${id}`;
  return { text: `${g.nummer} ${g.bezeichnung} ausgesondert.` };
}

/** Aussonderung zurücknehmen (z. B. versehentlich ausgesondert) */
export async function wiederAufnehmen(tx: Db, id: number): Promise<{ text: string }> {
  const g = await sperren(tx, id);
  if (!g.ausgesondert_am) throw new BusinessError('Der Gegenstand ist nicht ausgesondert.');
  await tx`update tco.inv_gegenstand set ausgesondert_am = null, aussonderung_grund = null where id = ${id}`;
  return { text: `${g.nummer} ${g.bezeichnung} wieder aufgenommen.` };
}

export interface AusgabeEingabe { menge: number; adrnr: string | null; name: string | null; ausgegeben_am: string; rueckgabe_geplant: string | null; notiz: string | null }

/** Gegenstand (oder Teilmenge) an ein Mitglied oder einen frei eingetragenen Namen ausgeben */
export async function ausgeben(tx: Db, id: number, b: AusgabeEingabe, ich: Ich, heute: string): Promise<{ id: number; text: string }> {
  const g = await sperren(tx, id);
  let name = (b.name ?? '').trim();
  if (b.adrnr) {
    const [m] = await tx`select trim(coalesce(vorname, '') || ' ' || coalesce(nachname, '')) as name from tco.mitglieder where adrnr = ${b.adrnr}`;
    if (!m) throw new BusinessError('Das Mitglied wurde nicht gefunden.');
    name = m.name as string;
  }
  const fehler = ausleiheFehler(g, { menge: b.menge, ausgegeben_am: b.ausgegeben_am, rueckgabe_geplant: b.rueckgabe_geplant, name }, heute);
  if (fehler) throw new BusinessError(fehler);
  const [r] = await tx`
    insert into tco.inv_ausleihe (gegenstand_id, menge, adrnr, name, ausgegeben_am, rueckgabe_geplant, notiz, ausgegeben_von)
    values (${id}, ${b.menge}, ${b.adrnr}, ${name}, ${b.ausgegeben_am}, ${b.rueckgabe_geplant}, ${b.notiz}, ${ich.name})
    returning id::int as id`;
  return { id: r.id, text: `${g.nummer} ${g.bezeichnung}${g.anzahl > 1 ? ` (${b.menge} Stück)` : ''} an ${name} ausgegeben.` };
}

/** Rückgabe einer Ausleihe mit Datum und Zustand; kommt der ganze Posten zurück, gilt der Zustand für den Gegenstand */
export async function zuruecknehmen(tx: Db, ausleiheId: number, b: { datum: string; zustand: Zustand; notiz: string | null }, ich: Ich, heute: string): Promise<{ text: string }> {
  const [vor] = await tx`select gegenstand_id from tco.inv_ausleihe where id = ${ausleiheId}`;
  if (!vor) throw new BusinessError('Ausleihe nicht gefunden.', 404);
  const g = await sperren(tx, vor.gegenstand_id);
  const [a] = await tx`select menge, name, ausgegeben_am, zurueck_am from tco.inv_ausleihe where id = ${ausleiheId} for update`;
  const fehler = rueckgabeFehler(a as { ausgegeben_am: string; zurueck_am: string | null }, b.datum, heute);
  if (fehler) throw new BusinessError(fehler);
  await tx`update tco.inv_ausleihe set zurueck_am = ${b.datum}, zurueck_zustand = ${b.zustand}, zurueck_notiz = ${b.notiz}, zurueck_von = ${ich.name} where id = ${ausleiheId}`;
  const neu = zustandNachRueckgabe(g.zustand, b.zustand, a.menge, g.anzahl);
  if (neu !== g.zustand) await tx`update tco.inv_gegenstand set zustand = ${neu} where id = ${g.id}`;
  return { text: `Rückgabe von ${a.name} erfasst: ${g.nummer} ${g.bezeichnung}.` };
}

/** CSV der Übersicht; `ids` = Auswahl der Oberfläche (leer = alle Gegenstände) */
export async function exportCsv(db: Db, ids: number[], heute: string): Promise<string> {
  const alle = await listeLesen(db, heute);
  const wahl = new Set(ids);
  return csvSchreiben(ids.length ? alle.filter((z) => wahl.has(z.id)) : alle);
}

/**
 * Einträge im Arbeitsvorrat (Bereich „Instandhaltung“): je überfälliger Ausleihe „Rückgabe überfällig“, je Gegenstand
 * mit fälliger oder überfälliger Prüfung/Wartung ein Hinweis. Aus dem aktuellen Stand berechnet – der Eintrag
 * verschwindet mit der Rückgabe bzw. mit dem neuen Prüftermin.
 */
export async function aufgaben(db: Db, heute: string): Promise<Aufgabe[]> {
  const out: Aufgabe[] = [];
  const ziel = (id: number) => `/tco/inventar?id=${id}`;
  const offene = await db`
    select a.id::int as id, a.gegenstand_id, a.menge, a.name, a.ausgegeben_am, a.rueckgabe_geplant, a.zurueck_am, g.nummer, g.bezeichnung, g.anzahl
      from tco.inv_ausleihe a join tco.inv_gegenstand g on g.id = a.gegenstand_id
     where a.zurueck_am is null and a.rueckgabe_geplant < ${heute}::date
     order by a.rueckgabe_geplant, a.id`;
  for (const a of offene) {
    if (!ueberfaellig(a as unknown as { zurueck_am: string | null; rueckgabe_geplant: string | null }, heute)) continue;
    out.push({
      key: `INVENTAR_RUECKGABE:${a.id}`, bereich: 'Instandhaltung', icon: 'inventory', state: 'Critical',
      titel: `Rückgabe überfällig: ${a.bezeichnung} – seit ${dat(a.rueckgabe_geplant)}`,
      text: `${a.nummer} · ausgeliehen an ${a.name}${a.anzahl > 1 ? ` (${a.menge} Stück)` : ''} seit ${dat(a.ausgegeben_am)}`,
      datum: a.rueckgabe_geplant, pfad: ziel(a.gegenstand_id),
    });
  }
  for (const g of await listeLesen(db, heute)) {
    if (!g.pruefung || !g.pruefung_am) continue;
    const vorbei = g.pruefung === 'UEBERFAELLIG';
    out.push({
      key: `INVENTAR_PRUEFUNG:${g.id}`, bereich: 'Instandhaltung', icon: 'inventory', state: vorbei ? 'Critical' : 'Information',
      titel: `Prüfung/Wartung ${vorbei ? 'überfällig' : 'fällig'}: ${g.bezeichnung} – ${vorbei ? 'seit' : 'am'} ${dat(g.pruefung_am)}`,
      text: [g.nummer, g.standort, g.kategorie].filter(Boolean).join(' · '),
      datum: g.pruefung_am, pfad: ziel(g.id),
    });
  }
  return out;
}
