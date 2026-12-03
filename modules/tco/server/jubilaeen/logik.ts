import { BusinessError } from '../../../../server/src/errors.js';
import { condense, dat } from '../format.js';
import type { Db } from '../verein.js';
import {
  anlassJahr, anlassSchluessel, anlassText, filtern, geburtstageDemnaechst, gueltigesDatum, MAX_STUFE, rundeGeburtstage, stufenText, vereinsjubilaeen, VORGABE,
  type Anlass, type Art, type Person, type Stufen,
} from './regeln.js';

/**
 * Geburtstage, Vereinsjubiläen und Ehrungen: Lesen aus dem Mitgliederstamm (tco.mitglieder – Geburtsdatum, Eintritt, Austritt),
 * Ehrungen in tco.ehrungen, Stufen in tco.jubilaeen_cfg. Gerechnet wird in regeln.ts.
 *
 * Geburtsdaten (Listen „Runde Geburtstage“ und „Demnächst“, Ehrungen zu Geburtstagen – das Alter verrät das Geburtsjahr)
 * liefert der Server nur, wenn `mitGeburtsdatum` gesetzt ist (Recht „Mitglieder anzeigen“, wie in der Mitgliederverwaltung).
 */

export const TAGE_DEMNAECHST = 30;
export const LISTEN = ['geburtstage', 'jubilaeen', 'demnaechst'] as const;
export type Liste = typeof LISTEN[number];
export const LISTE_TEXT: Record<Liste, string> = { geburtstage: 'Runde Geburtstage', jubilaeen: 'Vereinsjubiläen', demnaechst: `Geburtstage der nächsten ${TAGE_DEMNAECHST} Tage` };

export interface EhrungKurz { id: number; geehrt_am: string; geehrt_von: string; notiz: string }
export interface Ehrung extends EhrungKurz { adrnr: string; name: string; art: Art; zahl: number | null; jahr: number; anlass: string; text: string; erfasst_von: string }
export type Zeile = Anlass & { ehrung: EhrungKurz | null };
export interface Uebersicht {
  jahr: number; heute: string; stufen: Stufen; tage: number;
  /** false = Geburtsdaten ausgeblendet (Recht „Mitglieder anzeigen“ fehlt) */
  geburtsdatum: boolean;
  geburtstage: Zeile[]; jubilaeen: Zeile[]; demnaechst: Zeile[]; ehrungen: Ehrung[];
}

const leer = (s: unknown) => (s == null ? '' : String(s).trim());
const nameVon = (r: { vorname?: unknown; nachname?: unknown; adrnr?: unknown }) => condense(`${leer(r.vorname)} ${leer(r.nachname)}`) || leer(r.adrnr);

// ---------------------------------------------------------------- Einstellungen (Stufen)

export async function cfgLesen(db: Db): Promise<Stufen> {
  const [c] = await db`select geburtstage, ab_jaehrlich, jubilaeen from tco.jubilaeen_cfg where id = 1`;
  if (!c) return VORGABE;
  return { geburtstage: (c.geburtstage as number[]).map(Number), ab_jaehrlich: c.ab_jaehrlich == null ? null : Number(c.ab_jaehrlich), jubilaeen: (c.jubilaeen as number[]).map(Number) };
}

export async function cfgSichern(tx: Db, s: Stufen): Promise<string> {
  const sauber = (l: number[]) => [...new Set(l)].sort((a, b) => a - b);
  for (const n of [...s.geburtstage, ...s.jubilaeen, ...(s.ab_jaehrlich == null ? [] : [s.ab_jaehrlich])]) {
    if (!Number.isInteger(n) || n < 1 || n > MAX_STUFE) throw new BusinessError(`Stufen sind ganze Zahlen von 1 bis ${MAX_STUFE}.`);
  }
  const g = sauber(s.geburtstage), j = sauber(s.jubilaeen);
  if (!g.length && s.ab_jaehrlich == null) throw new BusinessError('Bitte mindestens eine Stufe für die Geburtstage angeben.');
  if (!j.length) throw new BusinessError('Bitte mindestens eine Stufe für die Vereinsjubiläen angeben.');
  await tx`insert into tco.jubilaeen_cfg (id, geburtstage, ab_jaehrlich, jubilaeen) values (1, ${g}::int[], ${s.ab_jaehrlich}, ${j}::int[])
           on conflict (id) do update set geburtstage = excluded.geburtstage, ab_jaehrlich = excluded.ab_jaehrlich, jubilaeen = excluded.jubilaeen, updated_at = now()`;
  return `Gesichert: Geburtstage ${stufenText(g, s.ab_jaehrlich)} · Jubiläen ${stufenText(j)} Jahre.`;
}

// ---------------------------------------------------------------- Lesen

/** alle Personen mit Eintrittsdatum (Kunden, Eltern und Schnupperkinder haben keines) */
export async function personenLesen(db: Db): Promise<Person[]> {
  const rows = await db`select adrnr, vorname, nachname, mitglnrn, geburtsdatum, eintritt, austritt from tco.mitglieder where eintritt is not null`;
  return rows.map((r) => ({ adrnr: r.adrnr, name: nameVon(r), mitglnrn: leer(r.mitglnrn), geburtsdatum: r.geburtsdatum, eintritt: r.eintritt, austritt: r.austritt }));
}

async function ehrungenLesen(db: Db): Promise<Ehrung[]> {
  const rows = await db`select e.*, m.vorname, m.nachname from tco.ehrungen e left join tco.mitglieder m on m.adrnr = e.adrnr order by e.geehrt_am, e.id`;
  return rows.map((r) => ({
    id: Number(r.id), adrnr: r.adrnr, name: nameVon(r), art: r.art as Art, zahl: r.zahl == null ? null : Number(r.zahl), jahr: Number(r.jahr), anlass: r.anlass,
    text: anlassText(r.art as Art, r.zahl == null ? null : Number(r.zahl), r.anlass), geehrt_am: r.geehrt_am, geehrt_von: r.geehrt_von, notiz: r.notiz, erfasst_von: r.erfasst_von,
  }));
}

export async function uebersicht(db: Db, jahr: number, heute: string, mitGeburtsdatum: boolean): Promise<Uebersicht> {
  const [stufen, personen, ehrungen] = [await cfgLesen(db), await personenLesen(db), await ehrungenLesen(db)];
  const zu = new Map(ehrungen.map((e) => [anlassSchluessel(e.adrnr, e.art, e.zahl), e]));
  const mit = (l: Anlass[]): Zeile[] => l.map((a) => {
    const e = zu.get(anlassSchluessel(a.adrnr, a.art, a.zahl));
    return { ...a, ehrung: e ? { id: e.id, geehrt_am: e.geehrt_am, geehrt_von: e.geehrt_von, notiz: e.notiz } : null };
  });
  return {
    jahr, heute, stufen, tage: TAGE_DEMNAECHST, geburtsdatum: mitGeburtsdatum,
    geburtstage: mitGeburtsdatum ? mit(rundeGeburtstage(personen, jahr, stufen, heute)) : [],
    jubilaeen: mit(vereinsjubilaeen(personen, jahr, stufen, heute)),
    demnaechst: mitGeburtsdatum ? mit(geburtstageDemnaechst(personen, heute, stufen, TAGE_DEMNAECHST)) : [],
    ehrungen: ehrungen.filter((e) => e.jahr === jahr && (mitGeburtsdatum || e.art !== 'GEBURTSTAG')),
  };
}

/** aktive Mitglieder zur Auswahl (sonstige Ehrung) – nur Name und Nummer */
export async function mitgliederAuswahl(db: Db): Promise<{ adrnr: string; name: string; mitglnrn: string }[]> {
  const rows = await db`select adrnr, vorname, nachname, mitglnrn from tco.mitglieder where eintritt is not null and austritt is null
                         order by lower(nachname), lower(vorname), adrnr`;
  return rows.map((r) => ({ adrnr: r.adrnr, name: condense(`${leer(r.nachname)}, ${leer(r.vorname)}`).replace(/^, |, $/g, '') || r.adrnr, mitglnrn: leer(r.mitglnrn) }));
}

// ---------------------------------------------------------------- Listen für CSV und Druck

export interface Auswahl { liste: Liste; suche?: string; offen?: boolean }

export function listeWaehlen(u: Uebersicht, a: Auswahl): { titel: string; zeilen: Zeile[] } {
  if (a.liste !== 'jubilaeen' && !u.geburtsdatum) throw new BusinessError('Geburtsdaten sehen nur Benutzer mit dem Recht „Mitglieder anzeigen“.', 403);
  const titel = a.liste === 'demnaechst' ? `${LISTE_TEXT.demnaechst} ab ${dat(u.heute)}` : `${LISTE_TEXT[a.liste]} ${u.jahr}`;
  return { titel: a.offen ? `${titel} – noch nicht geehrt` : titel, zeilen: filtern(u[a.liste], a) };
}

export function listeCsv(u: Uebersicht, a: Auswahl): { name: string; csv: string } {
  const { titel, zeilen } = listeWaehlen(u, a);
  const q = (v: unknown) => { const s = String(v ?? ''); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const jub = a.liste === 'jubilaeen';
  const kopf = ['Datum', 'Name', 'Mitgl.-Nr.', 'Adr.-Nr.', jub ? 'Mitgliedsjahre' : 'Alter', 'Anlass', jub ? 'Eintritt' : 'Geburtsdatum', 'Stand', 'Geehrt am', 'Geehrt durch', 'Notiz'];
  const daten = zeilen.map((z) => [dat(z.datum), z.name, z.mitglnrn, z.adrnr, z.zahl, anlassText(z.art, z.zahl), dat(z.basis), z.ehrung ? 'geehrt' : 'offen',
    z.ehrung ? dat(z.ehrung.geehrt_am) : '', z.ehrung?.geehrt_von ?? '', z.ehrung?.notiz ?? '']);
  return { name: titel, csv: `﻿${[kopf, ...daten].map((z) => z.map(q).join(';')).join('\r\n')}\r\n` };
}

// ---------------------------------------------------------------- Ehrungen festhalten

export interface EhrungEingabe { adrnr: string; art: Art; zahl: number | null; anlass: string; geehrt_am: string; geehrt_von: string; notiz: string }

function datumPruefen(geehrtAm: string, heute: string) {
  if (!gueltigesDatum(geehrtAm)) throw new BusinessError('Bitte das Datum der Ehrung angeben.');
  if (geehrtAm > heute) throw new BusinessError('„Geehrt am“ liegt in der Zukunft – festgehalten wird, was schon stattgefunden hat.');
}

export async function ehrungAnlegen(tx: Db, b: EhrungEingabe, wer: string, heute: string, mitGeburtsdatum: boolean): Promise<{ id: number; text: string }> {
  datumPruefen(b.geehrt_am, heute);
  const [m] = await tx`select adrnr, vorname, nachname, geburtsdatum, eintritt from tco.mitglieder where adrnr = ${b.adrnr}`;
  if (!m) throw new BusinessError('Dieses Mitglied gibt es nicht.');
  let zahl: number | null = null, jahr = Number(b.geehrt_am.slice(0, 4)), anlass = '';
  if (b.art === 'SONSTIGES') {
    anlass = b.anlass.trim();
    if (!anlass) throw new BusinessError('Bitte den Anlass der Ehrung angeben (z. B. Ehrenmitgliedschaft).');
  } else {
    if (b.art === 'GEBURTSTAG' && !mitGeburtsdatum) throw new BusinessError('Geburtsdaten sehen nur Benutzer mit dem Recht „Mitglieder anzeigen“.', 403);
    const basis: string | null = b.art === 'GEBURTSTAG' ? m.geburtsdatum : m.eintritt;
    if (!gueltigesDatum(basis)) throw new BusinessError(b.art === 'GEBURTSTAG' ? 'Zu diesem Mitglied ist kein Geburtsdatum hinterlegt.' : 'Zu diesem Mitglied ist kein Eintrittsdatum hinterlegt.');
    if (b.zahl == null) throw new BusinessError(b.art === 'GEBURTSTAG' ? 'Bitte das Alter angeben.' : 'Bitte die Mitgliedsjahre angeben.');
    zahl = b.zahl;
    jahr = anlassJahr(basis, zahl);
    const [da] = await tx`select id from tco.ehrungen where adrnr = ${b.adrnr} and art = ${b.art} and zahl = ${zahl}`;
    if (da) throw new BusinessError(`Die Ehrung „${anlassText(b.art, zahl)}“ ist für ${nameVon(m)} schon festgehalten.`);
  }
  const [neu] = await tx`
    insert into tco.ehrungen (adrnr, art, zahl, jahr, anlass, geehrt_am, geehrt_von, notiz, erfasst_von)
    values (${b.adrnr}, ${b.art}, ${zahl}, ${jahr}, ${anlass}, ${b.geehrt_am}, ${b.geehrt_von.trim() || wer}, ${b.notiz.trim()}, ${wer})
    returning id`;
  return { id: Number(neu.id), text: `Ehrung festgehalten: ${nameVon(m)}, ${anlassText(b.art, zahl, anlass)}.` };
}

/** geändert werden Datum, „durch wen“, Notiz und – bei sonstigen Ehrungen – der Anlass; Mitglied und Anlass bleiben */
export async function ehrungAendern(tx: Db, id: number, b: Pick<EhrungEingabe, 'anlass' | 'geehrt_am' | 'geehrt_von' | 'notiz'>, heute: string, mitGeburtsdatum: boolean): Promise<string> {
  datumPruefen(b.geehrt_am, heute);
  const [e] = await tx`select id, art, anlass, jahr from tco.ehrungen where id = ${id} for update`;
  if (!e) throw new BusinessError('Diese Ehrung gibt es nicht (mehr) – bitte neu laden.', 404);
  if (e.art === 'GEBURTSTAG' && !mitGeburtsdatum) throw new BusinessError('Geburtsdaten sehen nur Benutzer mit dem Recht „Mitglieder anzeigen“.', 403);
  const sonst = e.art === 'SONSTIGES';
  if (sonst && !b.anlass.trim()) throw new BusinessError('Bitte den Anlass der Ehrung angeben (z. B. Ehrenmitgliedschaft).');
  await tx`update tco.ehrungen set geehrt_am = ${b.geehrt_am}, geehrt_von = ${b.geehrt_von.trim()}, notiz = ${b.notiz.trim()},
                  anlass = ${sonst ? b.anlass.trim() : e.anlass}, jahr = ${sonst ? Number(b.geehrt_am.slice(0, 4)) : Number(e.jahr)}, updated_at = now()
            where id = ${id}`;
  return 'Gesichert.';
}

/** Ehrung zurücknehmen (versehentlich festgehalten) – der Anlass steht danach wieder als offen in der Liste */
export async function ehrungLoeschen(tx: Db, id: number, mitGeburtsdatum: boolean): Promise<string> {
  const [e] = await tx`select id, art from tco.ehrungen where id = ${id} for update`;
  if (!e) throw new BusinessError('Diese Ehrung gibt es nicht (mehr) – bitte neu laden.', 404);
  if (e.art === 'GEBURTSTAG' && !mitGeburtsdatum) throw new BusinessError('Geburtsdaten sehen nur Benutzer mit dem Recht „Mitglieder anzeigen“.', 403);
  await tx`delete from tco.ehrungen where id = ${id}`;
  return 'Ehrung zurückgenommen – der Anlass ist wieder offen.';
}
