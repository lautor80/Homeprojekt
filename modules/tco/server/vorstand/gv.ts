/**
 * Generalversammlung (Sitzungsart GV/AO_GV der App „Vorstandssitzungen“) und Einladung zu einer Sitzung:
 *
 * - Ehrungen: Vorschlag aller Vereinsjubiläen (Stufen aus der App „Geburtstage und Jubiläen“) seit der letzten
 *   Generalversammlung bis einschließlich dieser; Übernahme in den Tagesordnungspunkt „Ehrungen …“ und – nach der
 *   Versammlung – „als geehrt vermerken“ (tco.ehrungen).
 * - Checkliste: die Checkliste aus den Einstellungen ist der Versammlung zugeordnet (cl_bezuege, Termin = Tag der
 *   Versammlung); Schritte lassen sich in der Sitzung abhaken.
 * - Einladung per E-Mail: legt ein Rundschreiben an (Empfänger: alle aktiven Mitglieder bzw. Teilnehmer der Sitzung),
 *   sendet es sofort oder zu einem festen Zeitpunkt (Job „tco.rundschreiben.wiederaufnahme“). Versand, Protokoll je
 *   Empfänger und Anhänge laufen über die App „Rundschreiben“.
 */
import { dauerText, zeitplan } from './zeitplan.js';
import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { checklisteLesen, abhaken, type BezugSchritt, type Schritt } from '../checklisten/logik.js';
import { cfgLesen as jubCfgLesen, ehrungAnlegen, personenLesen } from '../jubilaeen/logik.js';
import { vereinsjubilaeen } from '../jubilaeen/regeln.js';
import { AUSWAHL_LEER, type Auswahl } from '../rundschreiben/empfaenger.js';
import { empfaengerOhneGesperrte, versandAusloesen, versandPlanen, zaehlerLesen, type Ausloeser } from '../rundschreiben/versand.js';
import { cfgLesen, sitzungFuerAenderung } from './logik.js';
import {
  blockEinsetzen, ehrungsBlock, ehrungsZeitraum, einladungVorschlag, fristHinweis, istEhrungsTop, istGv, sitzungNr, TOP_EHRUNGEN,
  type Art, type EhrungVorschlag,
} from './regeln.js';

async function sitzungKurz(db: Db, id: number) {
  // Datum, Beginn und Ort: bei verknüpfter Veranstaltung deren Angaben (wie in der Sitzung)
  const [s] = await db`
    select s.id, s.art, s.titel, s.jahr, s.lfd, s.reihe, s.status, s.leitung, s.einladung_rs_id, s.checkliste_bezug_id,
           coalesce((e.beginn at time zone 'Europe/Berlin')::date, s.datum)::text as datum,
           to_char(case when e.id is not null and not e.ganztags then (e.beginn at time zone 'Europe/Berlin')::time else s.beginn end, 'HH24:MI') as beginn,
           coalesce(e.ort, s.ort) as ort, coalesce(e.online_link, s.online_link) as online_link
      from tco.vs_sitzungen s left join tco.kal_events e on e.id = s.event_id where s.id = ${id}`;
  if (!s) throw new BusinessError('Die Sitzung gibt es nicht (mehr).', 404);
  return {
    id: Number(s.id), art: s.art as Art, titel: s.titel as string, nr: sitzungNr(Number(s.jahr), Number(s.lfd), s.reihe as string), status: s.status as string,
    leitung: (s.leitung as string) ?? null, datum: s.datum as string, beginn: (s.beginn as string) ?? null, ort: (s.ort as string) ?? null, online_link: (s.online_link as string) ?? null,
    einladung_rs_id: s.einladung_rs_id == null ? null : Number(s.einladung_rs_id), checkliste_bezug_id: s.checkliste_bezug_id == null ? null : Number(s.checkliste_bezug_id),
  };
}

// ---------------------------------------------------------------- Ehrungen

export interface Ehrungen {
  zeitraum: { von: string; bis: string };
  /** letzte (ordentliche) Generalversammlung vor dieser – Beginn des Zeitraums */
  letzte_gv: { id: number; nr: string; datum: string } | null;
  vorschlaege: EhrungVorschlag[];
  /** „als geehrt vermerken“ geht erst ab dem Tag der Versammlung */
  vermerkbar: boolean;
}

/**
 * Vereinsjubiläen seit der letzten (ordentlichen) Generalversammlung vor dieser Sitzung bis einschließlich ihres Tages –
 * für jede Sitzungsart (auch Folien „Personen“ in Vorstandssitzungen). Ohne frühere GV: ein Jahr zurück.
 */
export async function jubilareSeitGv(db: Db, id: number, heute: string) {
  const s = await sitzungKurz(db, id);
  const [vor] = await db`
    select x.id, x.jahr, x.lfd, x.reihe, x.d::text as datum from (
      select s.id, s.jahr, s.lfd, s.reihe, coalesce((e.beginn at time zone 'Europe/Berlin')::date, s.datum) as d
        from tco.vs_sitzungen s left join tco.kal_events e on e.id = s.event_id where s.art = 'GV' and s.id <> ${id}) x
     where x.d < ${s.datum}::date order by x.d desc, x.id desc limit 1`;
  const zeitraum = ehrungsZeitraum(s.datum, (vor?.datum as string) ?? null);
  const stufen = await jubCfgLesen(db);
  const personen = await personenLesen(db);
  const anlaesse = [];
  for (let j = Number(zeitraum.von.slice(0, 4)); j <= Number(zeitraum.bis.slice(0, 4)); j++) {
    anlaesse.push(...vereinsjubilaeen(personen, j, stufen, heute).filter((a) => a.datum >= zeitraum.von && a.datum <= zeitraum.bis));
  }
  return {
    sitzung: s, zeitraum, anlaesse,
    letzte_gv: vor ? { id: Number(vor.id), nr: sitzungNr(Number(vor.jahr), Number(vor.lfd), vor.reihe as string), datum: vor.datum as string } : null,
  };
}

export async function ehrungenLesen(db: Db, id: number, heute: string): Promise<Ehrungen> {
  const { sitzung: s, zeitraum, anlaesse, letzte_gv } = await jubilareSeitGv(db, id, heute);
  if (!istGv(s.art)) throw new BusinessError('Ehrungsvorschläge gibt es nur für Generalversammlungen.');
  const geehrt = new Map((await db`select adrnr, zahl, geehrt_am::text as geehrt_am from tco.ehrungen where art = 'JUBILAEUM'`)
    .map((r) => [`${r.adrnr}|${r.zahl}`, r.geehrt_am as string]));
  return {
    zeitraum, letzte_gv,
    vorschlaege: anlaesse.map((a) => ({
      adrnr: a.adrnr, name: a.name, mitglnrn: a.mitglnrn, jahre: a.zahl, datum: a.datum, eintritt: a.basis, geehrt_am: geehrt.get(`${a.adrnr}|${a.zahl}`) ?? null,
    })),
    vermerkbar: s.datum <= heute,
  };
}

/** Vorschläge in den Tagesordnungspunkt „Ehrungen …“ übernehmen (Block wird erneuert, übriger Text bleibt); fehlt er, wird er angehängt */
export async function ehrungenInTop(tx: Db, id: number, heute: string, wer: string): Promise<{ top_id: number; anzahl: number }> {
  await sitzungFuerAenderung(tx, id);
  const e = await ehrungenLesen(tx, id, heute);
  const tops = await tx`select id, titel, text from tco.vs_tops where sitzung_id = ${id} order by pos, id`;
  let top = tops.find((t) => istEhrungsTop(t.titel as string));
  if (!top) {
    const [n] = await tx`insert into tco.vs_tops (sitzung_id, pos, titel, verantwortlich)
                         values (${id}, (select coalesce(max(pos), -1) + 1 from tco.vs_tops where sitzung_id = ${id}), ${TOP_EHRUNGEN}, 'Präsident') returning id, titel, text`;
    top = n;
  }
  const offen = e.vorschlaege.filter((v) => !v.geehrt_am);
  await tx`update tco.vs_tops set text = ${blockEinsetzen(top.text as string | null, ehrungsBlock(offen, e.zeitraum))} where id = ${top.id}`;
  await tx`update tco.vs_sitzungen set geaendert_am = now(), geaendert_von = ${wer} where id = ${id}`;
  return { top_id: Number(top.id), anzahl: offen.length };
}

/** nach der Versammlung: gewählte Vorschläge als geehrt festhalten (App „Geburtstage und Jubiläen“, Datum = Tag der Versammlung) */
export async function ehrungenVermerken(tx: Db, id: number, adrnrs: string[], heute: string, wer: string): Promise<number> {
  const s = await sitzungKurz(tx, id);
  const e = await ehrungenLesen(tx, id, heute);
  if (!e.vermerkbar) throw new BusinessError('Als geehrt vermerken geht erst ab dem Tag der Versammlung.');
  let n = 0;
  for (const v of e.vorschlaege.filter((x) => adrnrs.includes(x.adrnr) && !x.geehrt_am)) {
    await ehrungAnlegen(tx, { adrnr: v.adrnr, art: 'JUBILAEUM', zahl: v.jahre, anlass: '', geehrt_am: s.datum, geehrt_von: s.leitung ?? '', notiz: `${s.nr} (${s.titel})` }, wer, heute, false);
    n++;
  }
  return n;
}

// ---------------------------------------------------------------- Checkliste

export interface SitzungCheckliste {
  checkliste_id: number; titel: string; bezug_id: number;
  schritte: (Pick<Schritt, 'id' | 'titel' | 'beschreibung' | 'verantwortlich' | 'termin_text' | 'ebene' | 'nr' | 'blatt'> & Pick<BezugSchritt, 'faellig' | 'stand' | 'erledigt'>)[];
  fortschritt: { erledigt: number; gesamt: number };
}

export async function sitzungChecklisteLesen(db: Db, id: number): Promise<SitzungCheckliste | null> {
  const s = await sitzungKurz(db, id);
  if (!s.checkliste_bezug_id) return null;
  const [b] = await db`select checkliste_id from tco.cl_bezuege where id = ${s.checkliste_bezug_id}`;
  if (!b) return null;
  const c = await checklisteLesen(db, Number(b.checkliste_id));
  const bezug = c.bezuege.find((x) => x.id === s.checkliste_bezug_id);
  if (!bezug) return null;
  const stand = new Map(bezug.schritte.map((x) => [x.schritt_id, x]));
  const schritte = c.schritte.map((x) => {
    const z = stand.get(x.id);
    return {
      id: x.id, titel: x.titel, beschreibung: x.beschreibung, verantwortlich: x.verantwortlich, termin_text: x.termin_text, ebene: x.ebene, nr: x.nr, blatt: x.blatt,
      faellig: z?.faellig ?? null, stand: z?.stand ?? 'OFFEN', erledigt: z?.erledigt ?? null,
    } as SitzungCheckliste['schritte'][number];
  });
  const blaetter = schritte.filter((x) => x.blatt);
  return {
    checkliste_id: c.id, titel: c.titel, bezug_id: bezug.id, schritte,
    fortschritt: { erledigt: blaetter.filter((x) => x.erledigt).length, gesamt: blaetter.length },
  };
}

export async function sitzungSchrittAbhaken(tx: Db, id: number, schritt: number, erledigt: boolean, wer: string): Promise<void> {
  const s = await sitzungKurz(tx, id);
  if (!s.checkliste_bezug_id) throw new BusinessError('Dieser Sitzung ist keine Checkliste zugeordnet.');
  await abhaken(tx, s.checkliste_bezug_id, schritt, { erledigt }, wer);
}

/** Checkliste nachträglich zuordnen (z. B. nach Änderung der Einstellung), sonst wie beim Anlegen */
export async function sitzungChecklisteZuordnen(tx: Db, id: number, wer: string): Promise<void> {
  const s = await sitzungKurz(tx, id);
  if (s.checkliste_bezug_id) return;
  const cfg = await cfgLesen(tx);
  if (!cfg.gv_checkliste_id) throw new BusinessError('In den Einstellungen ist keine Checkliste für Generalversammlungen gewählt.');
  const [b] = await tx`insert into tco.cl_bezuege (checkliste_id, termin, bezeichnung) values (${cfg.gv_checkliste_id}, ${s.datum}, ${s.titel.slice(0, 200)}) returning id`;
  await tx`update tco.vs_sitzungen set checkliste_bezug_id = ${b.id}, geaendert_am = now(), geaendert_von = ${wer} where id = ${id}`;
}

// ---------------------------------------------------------------- Einladung

export type An = 'MITGLIEDER' | 'TEILNEHMER';

export interface EinladungStand {
  id: number; betreff: string; status: string; hinweis: string | null; geplant_am: string | null; geplant_von: string | null;
  gesendet_am: string | null; gesendet_von: string | null;
  zaehler: { gesamt: number; gesendet: number; offen: number; fehler: number; ohne_mail: number } | null;
}

export interface Einladung {
  vorschlag: { betreff: string; text: string; an: An };
  rundschreiben: EinladungStand | null;
  /** Einladungsfrist vor einer Generalversammlung (Tage, Einstellungen) */
  frist_tage: number;
  datum: string;
}

export async function einladungLesen(db: Db, id: number): Promise<Einladung> {
  const s = await sitzungKurz(db, id);
  const cfg = await cfgLesen(db);
  const zeilen = await db`select titel, dauer_min from tco.vs_tops where sitzung_id = ${id} order by pos, id`;
  // mit geplanter Dauer: voraussichtliche Uhrzeit und Dauer je Punkt (hilft Gästen, die nur zu einem Punkt kommen)
  const plan = zeitplan(s.beginn, null, zeilen.map((t) => (t.dauer_min == null ? null : Number(t.dauer_min))));
  const tops = zeilen.map((t, i) => `${t.titel as string}${plan.start[i] && t.dauer_min ? ` (ca. ${plan.start[i]} Uhr, ${dauerText(Number(t.dauer_min))})` : ''}`);
  let rundschreiben: EinladungStand | null = null;
  if (s.einladung_rs_id) {
    const [r] = await db`select id, betreff, status, hinweis, geplant_am, geplant_von, gesendet_am, gesendet_von from tco.rundschreiben where id = ${s.einladung_rs_id}`;
    if (r) {
      const z = (await zaehlerLesen(db, [Number(r.id)])).get(Number(r.id));
      rundschreiben = {
        id: Number(r.id), betreff: r.betreff as string, status: r.status as string, hinweis: (r.hinweis as string) ?? null,
        geplant_am: r.geplant_am ? new Date(r.geplant_am as string).toISOString() : null, geplant_von: (r.geplant_von as string) ?? null,
        gesendet_am: r.gesendet_am ? new Date(r.gesendet_am as string).toISOString() : null, gesendet_von: (r.gesendet_von as string) ?? null,
        zaehler: z ?? null,
      };
    }
  }
  return { vorschlag: { ...einladungVorschlag(s, tops), an: istGv(s.art) ? 'MITGLIEDER' : 'TEILNEHMER' }, rundschreiben, frist_tage: cfg.gv_frist_tage, datum: s.datum };
}

/** Empfänger: alle aktiven Mitglieder bzw. Vorstandsgruppe und die Teilnehmer der Sitzung (auch Gäste mit Adressnummer) */
async function auswahlFuer(db: Db, id: number, an: An): Promise<Auswahl> {
  if (an === 'MITGLIEDER') return { ...AUSWAHL_LEER, alle: true };
  const cfg = await cfgLesen(db);
  const dazu = (await db`select adrnr from tco.vs_teilnehmer where sitzung_id = ${id} and adrnr is not null`).map((r) => r.adrnr as string);
  return { ...AUSWAHL_LEER, gruppen: cfg.gruppe_id ? [cfg.gruppe_id] : [], dazu };
}

export interface EinladungEingabe { an: An; betreff: string; text: string; versand: 'ENTWURF' | 'SOFORT' | 'GEPLANT'; zeitpunkt?: string | null }

/**
 * Einladung anlegen bzw. den noch nicht gesendeten Entwurf ändern; Versand sofort, zu einem Zeitpunkt oder nur als Entwurf
 * (dann in der App „Rundschreiben“ prüfen und senden). Ist die Einladung schon gesendet, entsteht eine neue (z. B. Erinnerung).
 */
export async function einladungSpeichern(tx: Db, id: number, b: EinladungEingabe, wer: Ausloeser, heute: string): Promise<{ rs_id: number; mails: number; hinweis: string | null; text: string }> {
  const s = await sitzungKurz(tx, id);
  if (!b.betreff.trim()) throw new BusinessError('Bitte einen Betreff angeben.');
  if (!b.text.trim()) throw new BusinessError('Bitte einen Text eingeben.');
  if (s.datum < heute) throw new BusinessError('Die Sitzung liegt in der Vergangenheit – eine Einladung ergibt keinen Sinn mehr.');
  const auswahl = await auswahlFuer(tx, id, b.an);
  let rsId = s.einladung_rs_id;
  if (rsId) {
    const [r] = await tx`select status from tco.rundschreiben where id = ${rsId} for update`;
    if (!r || r.status !== 'ENTWURF') rsId = null;
  }
  if (rsId) {
    await tx`update tco.rundschreiben set betreff = ${b.betreff.trim()}, text = ${b.text}, auswahl = ${tx.json(auswahl as never)}, hinweis = null,
                                          geaendert_am = now(), geaendert_von = ${wer.name} where id = ${rsId}`;
  } else {
    const [n] = await tx`insert into tco.rundschreiben (betreff, text, auswahl, erstellt_von, geaendert_von)
                         values (${b.betreff.trim()}, ${b.text}, ${tx.json(auswahl as never)}, ${wer.name}, ${wer.name}) returning id`;
    rsId = Number(n.id);
    await tx`update tco.vs_sitzungen set einladung_rs_id = ${rsId}, geaendert_am = now(), geaendert_von = ${wer.name} where id = ${id}`;
  }
  const erg = await empfaengerOhneGesperrte(tx, auswahl);
  const cfg = await cfgLesen(tx);
  let hinweis: string | null = null;
  if (b.versand === 'SOFORT') {
    hinweis = fristHinweis(s.art, s.datum, new Date().toISOString(), cfg.gv_frist_tage);
    await versandAusloesen(tx, rsId, wer, erg.empfaenger.length);
    return { rs_id: rsId, mails: erg.empfaenger.length, hinweis, text: `Die Einladung geht an ${erg.empfaenger.length} E-Mail-Adresse${erg.empfaenger.length === 1 ? '' : 'n'} – der Versand läuft im Hintergrund.` };
  }
  if (b.versand === 'GEPLANT') {
    if (!b.zeitpunkt) throw new BusinessError('Bitte den Versandzeitpunkt angeben.');
    if (b.zeitpunkt.slice(0, 10) > s.datum) throw new BusinessError('Der Versandzeitpunkt liegt nach der Sitzung.');
    if (!erg.empfaenger.length) throw new BusinessError('Kein Empfänger mit E-Mail-Adresse – bitte die Empfänger prüfen.');
    hinweis = fristHinweis(s.art, s.datum, b.zeitpunkt, cfg.gv_frist_tage);
    await versandPlanen(tx, rsId, b.zeitpunkt, wer);
    const z = new Date(b.zeitpunkt).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'medium', timeStyle: 'short' });
    return { rs_id: rsId, mails: erg.empfaenger.length, hinweis, text: `Einladung terminiert: ${z} Uhr an derzeit ${erg.empfaenger.length} E-Mail-Adresse${erg.empfaenger.length === 1 ? '' : 'n'}.` };
  }
  await versandPlanen(tx, rsId, null, wer);
  return { rs_id: rsId, mails: erg.empfaenger.length, hinweis: null, text: `Einladung als Rundschreiben ${rsId} (Entwurf) gesichert.` };
}

/** Terminierung aufheben – die Einladung bleibt als Entwurf */
export async function einladungPlanAufheben(tx: Db, id: number, wer: Ausloeser): Promise<void> {
  const s = await sitzungKurz(tx, id);
  if (!s.einladung_rs_id) throw new BusinessError('Zu dieser Sitzung gibt es keine Einladung.');
  await versandPlanen(tx, s.einladung_rs_id, null, wer);
}
