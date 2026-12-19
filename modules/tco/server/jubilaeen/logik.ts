import { BusinessError } from '../../../../server/src/errors.js';
import { condense, dat } from '../format.js';
import type { Db } from '../verein.js';
import { PUSH, pushErreichbar } from '../push.js';
import { motivGueltig } from './grusskarte.js';
import {
  alleGeburtstage, anlassJahr, anlassSchluessel, anlassText, filtern, geburtstageDemnaechst, gueltigesDatum, MAX_STUFE, rundeGeburtstage, stufenText, vereinsjubilaeen, VORGABE,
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
export const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
export const LISTEN = ['alle', 'geburtstage', 'jubilaeen', 'demnaechst'] as const;
export type Liste = typeof LISTEN[number];
export const LISTE_TEXT: Record<Liste, string> = { alle: 'Alle Geburtstage', geburtstage: 'Runde Geburtstage', jubilaeen: 'Vereinsjubiläen', demnaechst: `Geburtstage der nächsten ${TAGE_DEMNAECHST} Tage` };

export interface EhrungKurz { id: number; geehrt_am: string; geehrt_von: string; notiz: string }
export interface Ehrung extends EhrungKurz { adrnr: string; name: string; art: Art; zahl: number | null; jahr: number; anlass: string; text: string; erfasst_von: string }
export interface GrussKurz { id: number; gesendet_am: string; gesendet_von: string; an: string }
/**
 * ehrung: festgehaltene Ehrung; gruss: letzter Glückwunsch per E-Mail; email: Adresse im Mitgliederstamm (nur mit Geburtsdaten-Recht);
 * keinGruss: das Mitglied möchte keinen Geburtstagsglückwunsch (tco.kein_glueckwunsch, nur bei Geburtstagen)
 */
export type Zeile = Anlass & { ehrung: EhrungKurz | null; gruss: GrussKurz | null; email: string; keinGruss: boolean;
  /** das Mitglied kann den Glückwunsch per Push empfangen (nur mit Geburtsdaten-Recht) */
  push: boolean };
export interface Uebersicht {
  jahr: number; heute: string; stufen: Stufen; tage: number;
  /** false = Geburtsdaten ausgeblendet (Recht „Mitglieder anzeigen“ fehlt) */
  geburtsdatum: boolean;
  alle: Zeile[];
  geburtstage: Zeile[]; jubilaeen: Zeile[]; demnaechst: Zeile[]; ehrungen: Ehrung[];
  /** im Jahr gesendete Glückwünsche (nach dem Jahr des Anlasses) – nur mit Geburtsdaten-Recht */
  glueckwuensche: Glueckwunsch[];
}
export interface Glueckwunsch { id: number; adrnr: string; name: string; art: 'GEBURTSTAG' | 'JUBILAEUM'; zahl: number; an: string; betreff: string; gesendet_am: string; gesendet_von: string }

const leer = (s: unknown) => (s == null ? '' : String(s).trim());
const nameVon = (r: { vorname?: unknown; nachname?: unknown; adrnr?: unknown }) => condense(`${leer(r.vorname)} ${leer(r.nachname)}`) || leer(r.adrnr);

// ---------------------------------------------------------------- Einstellungen (Stufen)

export async function cfgLesen(db: Db): Promise<Stufen> {
  const [c] = await db`select geburtstage, ab_jaehrlich, jubilaeen from tco.jubilaeen_cfg where id = 1`;
  if (!c) return VORGABE;
  return { geburtstage: (c.geburtstage as number[]).map(Number), ab_jaehrlich: c.ab_jaehrlich == null ? null : Number(c.ab_jaehrlich), jubilaeen: (c.jubilaeen as number[]).map(Number) };
}

/** Job „Geburtstagsglückwünsche per E-Mail und Push“: Unterschrift ({Absender}) und Bild; ohne Unterschrift sendet der Job nichts */
export interface JobCfg { job_absender: string; job_motiv: string }
export const JOB_VORGABE: JobCfg = { job_absender: '', job_motiv: 'konfetti' };

export async function jobCfgLesen(db: Db): Promise<JobCfg> {
  const [c] = await db`select job_absender, job_motiv from tco.jubilaeen_cfg where id = 1`;
  return c ? { job_absender: leer(c.job_absender), job_motiv: leer(c.job_motiv) } : JOB_VORGABE;
}

export async function cfgSichern(tx: Db, s: Stufen & Partial<JobCfg>): Promise<string> {
  const sauber = (l: number[]) => [...new Set(l)].sort((a, b) => a - b);
  for (const n of [...s.geburtstage, ...s.jubilaeen, ...(s.ab_jaehrlich == null ? [] : [s.ab_jaehrlich])]) {
    if (!Number.isInteger(n) || n < 1 || n > MAX_STUFE) throw new BusinessError(`Stufen sind ganze Zahlen von 1 bis ${MAX_STUFE}.`);
  }
  const g = sauber(s.geburtstage), j = sauber(s.jubilaeen);
  if (!g.length && s.ab_jaehrlich == null) throw new BusinessError('Bitte mindestens eine Stufe für die Geburtstage angeben.');
  if (!j.length) throw new BusinessError('Bitte mindestens eine Stufe für die Vereinsjubiläen angeben.');
  const alt = await jobCfgLesen(tx);
  const job: JobCfg = { job_absender: (s.job_absender ?? alt.job_absender).trim(), job_motiv: s.job_motiv ?? alt.job_motiv };
  if (!motivGueltig(job.job_motiv)) throw new BusinessError('Dieses Bild gibt es nicht.');
  await tx`insert into tco.jubilaeen_cfg (id, geburtstage, ab_jaehrlich, jubilaeen, job_absender, job_motiv)
           values (1, ${g}::int[], ${s.ab_jaehrlich}, ${j}::int[], ${job.job_absender}, ${job.job_motiv})
           on conflict (id) do update set geburtstage = excluded.geburtstage, ab_jaehrlich = excluded.ab_jaehrlich, jubilaeen = excluded.jubilaeen,
                                          job_absender = excluded.job_absender, job_motiv = excluded.job_motiv, updated_at = now()`;
  return `Gesichert: Geburtstage ${stufenText(g, s.ab_jaehrlich)} · Jubiläen ${stufenText(j)} Jahre.`;
}

// ---------------------------------------------------------------- Lesen

/** alle Personen mit Eintrittsdatum (Kunden, Eltern und Schnupperkinder haben keines) */
export async function personenLesen(db: Db): Promise<Person[]> {
  const rows = await db`select adrnr, vorname, nachname, mitglnrn, geburtsdatum, eintritt, austritt, email from tco.mitglieder where eintritt is not null`;
  return rows.map((r) => ({ adrnr: r.adrnr, name: nameVon(r), mitglnrn: leer(r.mitglnrn), geburtsdatum: r.geburtsdatum, eintritt: r.eintritt, austritt: r.austritt, email: leer(r.email) }));
}

async function ehrungenLesen(db: Db): Promise<Ehrung[]> {
  const rows = await db`select e.*, m.vorname, m.nachname from tco.ehrungen e left join tco.mitglieder m on m.adrnr = e.adrnr order by e.geehrt_am, e.id`;
  return rows.map((r) => ({
    id: Number(r.id), adrnr: r.adrnr, name: nameVon(r), art: r.art as Art, zahl: r.zahl == null ? null : Number(r.zahl), jahr: Number(r.jahr), anlass: r.anlass,
    text: anlassText(r.art as Art, r.zahl == null ? null : Number(r.zahl), r.anlass), geehrt_am: r.geehrt_am, geehrt_von: r.geehrt_von, notiz: r.notiz, erfasst_von: r.erfasst_von,
  }));
}

/** letzter Glückwunsch je Anlass (Schlüssel wie bei den Ehrungen) */
export async function gruesseLesen(db: Db): Promise<Map<string, GrussKurz>> {
  const rows = await db`select distinct on (adrnr, art, zahl) id, adrnr, art, zahl, gesendet_von, an,
                               to_char(gesendet_am at time zone 'Europe/Berlin', 'YYYY-MM-DD"T"HH24:MI') as gesendet_am
                        from tco.glueckwuensche order by adrnr, art, zahl, glueckwuensche.gesendet_am desc, id desc`;
  return new Map(rows.map((r) => [anlassSchluessel(r.adrnr, r.art as Art, Number(r.zahl)),
    { id: Number(r.id), gesendet_am: r.gesendet_am, gesendet_von: r.gesendet_von, an: r.an }]));
}

/** Mitglieder, die keinen Geburtstagsglückwunsch möchten */
export async function keinGrussLesen(db: Db): Promise<Set<string>> {
  return new Set((await db`select adrnr from tco.kein_glueckwunsch`).map((r) => r.adrnr as string));
}

/** möchte keinen Geburtstagsglückwunsch? */
export async function keinGruss(db: Db, adrnr: string): Promise<boolean> {
  return (await db`select 1 from tco.kein_glueckwunsch where adrnr = ${adrnr}`).length > 0;
}

/** in der Liste umschalten: gratulieren erwünscht (Eintrag weg) oder nicht (Eintrag mit Benutzer und Zeitpunkt) */
export async function grussWunschSetzen(tx: Db, adrnr: string, gratulieren: boolean, wer: string): Promise<string> {
  const [m] = await tx`select adrnr, vorname, nachname from tco.mitglieder where adrnr = ${adrnr}`;
  if (!m) throw new BusinessError('Dieses Mitglied gibt es nicht.', 404);
  if (gratulieren) await tx`delete from tco.kein_glueckwunsch where adrnr = ${adrnr}`;
  else {
    await tx`insert into tco.kein_glueckwunsch (adrnr, geaendert_von) values (${adrnr}, ${wer})
             on conflict (adrnr) do nothing`;
  }
  return gratulieren ? `${nameVon(m)} bekommt wieder Geburtstagsglückwünsche.` : `${nameVon(m)} möchte keinen Geburtstagsglückwunsch – vermerkt.`;
}

async function glueckwuenscheLesen(db: Db, jahr: number): Promise<Glueckwunsch[]> {
  const rows = await db`select g.id, g.adrnr, g.art, g.zahl, g.an, g.betreff, g.gesendet_von, m.vorname, m.nachname,
                               to_char(g.gesendet_am at time zone 'Europe/Berlin', 'YYYY-MM-DD"T"HH24:MI') as gesendet_am_text from tco.glueckwuensche g left join tco.mitglieder m on m.adrnr = g.adrnr
                        where g.jahr = ${jahr} order by g.gesendet_am desc, g.id desc`;
  return rows.map((r) => ({ id: Number(r.id), adrnr: r.adrnr, name: nameVon(r), art: r.art, zahl: Number(r.zahl), an: r.an, betreff: r.betreff,
    gesendet_am: r.gesendet_am_text, gesendet_von: r.gesendet_von }));
}

export async function uebersicht(db: Db, jahr: number, heute: string, mitGeburtsdatum: boolean): Promise<Uebersicht> {
  const push = mitGeburtsdatum ? await pushErreichbar(db, PUSH.glueckwunsch) : new Set<string>();
  const [stufen, personen, ehrungen, gruesse, ohne] = [await cfgLesen(db), await personenLesen(db), await ehrungenLesen(db), await gruesseLesen(db), await keinGrussLesen(db)];
  const zu = new Map(ehrungen.map((e) => [anlassSchluessel(e.adrnr, e.art, e.zahl), e]));
  const mail = new Map(personen.map((p) => [p.adrnr, p.email ?? '']));
  const mit = (l: Anlass[]): Zeile[] => l.map((a) => {
    const k = anlassSchluessel(a.adrnr, a.art, a.zahl);
    const e = zu.get(k);
    return { ...a, ehrung: e ? { id: e.id, geehrt_am: e.geehrt_am, geehrt_von: e.geehrt_von, notiz: e.notiz } : null,
      gruss: gruesse.get(k) ?? null, email: mitGeburtsdatum ? mail.get(a.adrnr) ?? '' : '', keinGruss: a.art === 'GEBURTSTAG' && ohne.has(a.adrnr), push: push.has(a.adrnr) };
  });
  return {
    jahr, heute, stufen, tage: TAGE_DEMNAECHST, geburtsdatum: mitGeburtsdatum,
    alle: mitGeburtsdatum ? mit(alleGeburtstage(personen, jahr, stufen, heute)) : [],
    geburtstage: mitGeburtsdatum ? mit(rundeGeburtstage(personen, jahr, stufen, heute)) : [],
    jubilaeen: mit(vereinsjubilaeen(personen, jahr, stufen, heute)),
    demnaechst: mitGeburtsdatum ? mit(geburtstageDemnaechst(personen, heute, stufen, TAGE_DEMNAECHST)) : [],
    ehrungen: ehrungen.filter((e) => e.jahr === jahr && (mitGeburtsdatum || e.art !== 'GEBURTSTAG')),
    glueckwuensche: mitGeburtsdatum ? await glueckwuenscheLesen(db, jahr) : [],
  };
}

/** aktive Mitglieder zur Auswahl (sonstige Ehrung) – nur Name und Nummer */
export async function mitgliederAuswahl(db: Db): Promise<{ adrnr: string; name: string; mitglnrn: string }[]> {
  const rows = await db`select adrnr, vorname, nachname, mitglnrn from tco.mitglieder where eintritt is not null and austritt is null
                         order by lower(nachname), lower(vorname), adrnr`;
  return rows.map((r) => ({ adrnr: r.adrnr, name: condense(`${leer(r.nachname)}, ${leer(r.vorname)}`).replace(/^, |, $/g, '') || r.adrnr, mitglnrn: leer(r.mitglnrn) }));
}

// ---------------------------------------------------------------- Listen für CSV und Druck

export interface Auswahl { liste: Liste; suche?: string; offen?: boolean; ungratuliert?: boolean; monat?: number | null }

export function listeWaehlen(u: Uebersicht, a: Auswahl): { titel: string; zeilen: Zeile[] } {
  if (a.liste !== 'jubilaeen' && !u.geburtsdatum) throw new BusinessError('Geburtsdaten sehen nur Benutzer mit dem Recht „Mitglieder anzeigen“.', 403);
  const monat = a.monat && a.liste !== 'demnaechst' ? `${MONATE[a.monat - 1]} ` : '';
  const titel = a.liste === 'demnaechst' ? `${LISTE_TEXT.demnaechst} ab ${dat(u.heute)}` : `${LISTE_TEXT[a.liste]} ${monat}${u.jahr}`;
  const zusatz = [a.offen ? 'noch nicht geehrt' : '', a.ungratuliert ? 'noch nicht gratuliert' : ''].filter(Boolean).join(', ');
  return { titel: zusatz ? `${titel} – ${zusatz}` : titel, zeilen: filtern(u[a.liste], { ...a, monat: a.liste === 'demnaechst' ? null : a.monat }) };
}

export function listeCsv(u: Uebersicht, a: Auswahl): { name: string; csv: string } {
  const { titel, zeilen } = listeWaehlen(u, a);
  const q = (v: unknown) => { const s = String(v ?? ''); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const jub = a.liste === 'jubilaeen';
  const kopf = ['Datum', 'Name', 'Mitgl.-Nr.', 'Adr.-Nr.', jub ? 'Mitgliedsjahre' : 'Alter', 'Anlass', jub ? 'Eintritt' : 'Geburtsdatum', 'Stand', 'Geehrt am', 'Geehrt durch', 'Notiz',
    'Glückwunsch gesendet am', 'Glückwunsch von', ...(jub ? [] : ['Glückwunsch erwünscht'])];
  const daten = zeilen.map((z) => [dat(z.datum), z.name, z.mitglnrn, z.adrnr, z.zahl, anlassText(z.art, z.zahl), dat(z.basis), z.ehrung ? 'geehrt' : 'offen',
    z.ehrung ? dat(z.ehrung.geehrt_am) : '', z.ehrung?.geehrt_von ?? '', z.ehrung?.notiz ?? '', z.gruss ? dat(z.gruss.gesendet_am.slice(0, 10)) : '', z.gruss?.gesendet_von ?? '',
    ...(jub ? [] : [z.keinGruss ? 'nein' : 'ja'])]);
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
