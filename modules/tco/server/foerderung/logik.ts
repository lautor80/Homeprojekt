/**
 * Förderung von Projekten (docs/tco/foerderung.md): Förderstellen, Förderungen je Projekt mit Stand, Beträgen und Fristen,
 * Textbausteine am Projekt. Der bewilligte (sonst beantragte) Betrag steht als Zuschussposition in „Kosten und
 * Finanzierung“ – eine Zahl, kein zweiter Betrag. Die Frist für den Verwendungsnachweis ist eine Aufgabe des Projekts
 * (Meine Aufgaben, Glocke). Vor Auftragsvergabe ohne Bewilligung oder genehmigten vorzeitigen Beginn wird gewarnt.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import { dat, heute, runden } from '../format.js';
import type { Db } from '../verein.js';
import { projektThema } from '../projekte/vorgaenge.js';
import { schrittAendern, schrittAnlegen, statusSetzen, type Zugriff } from '../vorstand/schritte.js';

export const FOE_STATUS = ['GEPLANT', 'BEANTRAGT', 'BEWILLIGT', 'NACHWEIS', 'AUSGEZAHLT', 'ABGELEHNT'] as const;
export type FoeStatus = (typeof FOE_STATUS)[number];
export const FOE_STATUS_TEXT: Record<FoeStatus, string> = {
  GEPLANT: 'geplant', BEANTRAGT: 'beantragt', BEWILLIGT: 'bewilligt', NACHWEIS: 'Nachweis eingereicht', AUSGEZAHLT: 'ausgezahlt', ABGELEHNT: 'abgelehnt',
};
export const VORZEITIG = ['NEIN', 'BEANTRAGEN', 'BEANTRAGT', 'GENEHMIGT'] as const;
export type Vorzeitig = (typeof VORZEITIG)[number];
export const VORZEITIG_TEXT: Record<Vorzeitig, string> = { NEIN: 'nicht nötig', BEANTRAGEN: 'im Antrag erbitten', BEANTRAGT: 'beantragt', GENEHMIGT: 'genehmigt' };
export const TEXTE = { anlass: 'Anlass und Ziel der Maßnahme', baubeschreibung: 'Baubeschreibung', finanzierung: 'Erläuterung der Finanzierung', kommentierung: 'Kommentierung der Abweichungen' } as const;
export type TextKey = keyof typeof TEXTE;

export interface Stelle {
  id: number; name: string; abteilung: string | null; anrede: '' | 'HERR' | 'FRAU'; ansprechpartner: string | null;
  strasse: string | null; plz_ort: string | null; email: string | null; telefon: string | null; notiz: string | null; aktiv: boolean; verwendet: number;
}
export interface Foerderung {
  id: number; projekt_id: number; stelle_id: number; stelle: string; programm: string | null; aktenzeichen: string | null;
  status: FoeStatus; status_text: string; beantragt: number | null; bewilligt: number | null; ausgezahlt: number | null;
  beantragt_am: string | null; bescheid_am: string | null; vorzeitig: Vorzeitig; vorzeitig_am: string | null; vergabe_geplant: string | null;
  frist_nachweis: string | null; nachweis_am: string | null; ausgezahlt_am: string | null;
  unterzeichner_adrnr: string | null; unterzeichner: string | null; antwort_privat: boolean; helfer_namen: boolean; brutto: boolean; zuschuss_position: boolean;
  frist_schritt_id: number | null; frist_status: string | null; notiz: string | null;
  schreiben: { id: number; titel: string; art: string; format: 'PDF' | 'WORD'; datum: string; erstellt_am: string; erstellt_von: string | null; paperless_id: number | null; abgelegt_am: string | null }[];
  /** Hinweise der Prüfung (z. B. Auftrag vor Bewilligung) */
  hinweise: { art: 'Critical' | 'Negative' | 'Information'; text: string }[];
}

const leer = (s: string | null | undefined) => (s && s.trim() ? s.trim() : null);
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

export async function stellenLesen(db: Db): Promise<Stelle[]> {
  const r = await db`select s.*, (select count(*) from tco.foe_foerderung f where f.stelle_id = s.id)::int as verwendet from tco.foe_stellen s order by s.aktiv desc, lower(s.name), lower(coalesce(s.abteilung, ''))`;
  return r.map((s) => ({
    id: Number(s.id), name: s.name as string, abteilung: (s.abteilung as string) ?? null, anrede: (s.anrede ?? '') as Stelle['anrede'], ansprechpartner: (s.ansprechpartner as string) ?? null,
    strasse: (s.strasse as string) ?? null, plz_ort: (s.plz_ort as string) ?? null, email: (s.email as string) ?? null, telefon: (s.telefon as string) ?? null,
    notiz: (s.notiz as string) ?? null, aktiv: !!s.aktiv, verwendet: Number(s.verwendet),
  }));
}

export type StelleEingabe = { name: string; anrede?: Stelle['anrede']; aktiv?: boolean } & Partial<Record<'abteilung' | 'ansprechpartner' | 'strasse' | 'plz_ort' | 'email' | 'telefon' | 'notiz', string | null>>;
export async function stelleSichern(tx: Db, id: number | null, e: StelleEingabe, wer: string): Promise<number> {
  const w = { name: e.name.trim(), abteilung: leer(e.abteilung), anrede: e.anrede ?? '', ansprechpartner: leer(e.ansprechpartner), strasse: leer(e.strasse), plz_ort: leer(e.plz_ort),
    email: leer(e.email), telefon: leer(e.telefon), notiz: leer(e.notiz), aktiv: e.aktiv !== false };
  if (!w.name) throw new BusinessError('Bitte den Namen der Förderstelle angeben.');
  const [doppelt] = await tx`select id from tco.foe_stellen where lower(btrim(name)) = lower(${w.name}) and lower(coalesce(btrim(abteilung), '')) = lower(${w.abteilung ?? ''}) and id <> ${id ?? 0}`;
  if (doppelt) throw new BusinessError('Diese Förderstelle gibt es schon.');
  if (id) {
    const [r] = await tx`update tco.foe_stellen set name = ${w.name}, abteilung = ${w.abteilung}, anrede = ${w.anrede}, ansprechpartner = ${w.ansprechpartner}, strasse = ${w.strasse},
                           plz_ort = ${w.plz_ort}, email = ${w.email}, telefon = ${w.telefon}, notiz = ${w.notiz}, aktiv = ${w.aktiv}, geaendert_am = now(), geaendert_von = ${wer}
                         where id = ${id} returning id`;
    if (!r) throw new BusinessError('Die Förderstelle gibt es nicht (mehr).', 404);
    return id;
  }
  const [r] = await tx`insert into tco.foe_stellen (name, abteilung, anrede, ansprechpartner, strasse, plz_ort, email, telefon, notiz, aktiv, geaendert_von)
                       values (${w.name}, ${w.abteilung}, ${w.anrede}, ${w.ansprechpartner}, ${w.strasse}, ${w.plz_ort}, ${w.email}, ${w.telefon}, ${w.notiz}, ${w.aktiv}, ${wer}) returning id`;
  return Number(r.id);
}

export async function stelleLoeschen(tx: Db, id: number): Promise<string> {
  const [s] = await tx`select name, (select count(*) from tco.foe_foerderung where stelle_id = ${id})::int as n from tco.foe_stellen where id = ${id}`;
  if (!s) throw new BusinessError('Die Förderstelle gibt es nicht (mehr).', 404);
  if (s.n) throw new BusinessError(`„${s.name}“ ist bei ${s.n} Förderung${s.n === 1 ? '' : 'en'} eingetragen – bitte stattdessen auf „nicht mehr aktiv“ setzen.`);
  await tx`delete from tco.foe_stellen where id = ${id}`;
  return s.name as string;
}

/** Förderungen eines Projekts mit Schreiben und Prüfhinweisen */
export async function foerderungenLesen(db: Db, projektId: number): Promise<Foerderung[]> {
  const r = await db`
    select f.*, f.beantragt::float8 as b1, f.bewilligt::float8 as b2, f.ausgezahlt::float8 as b3,
           f.beantragt_am::text as t1, f.bescheid_am::text as t2, f.vorzeitig_am::text as t3, f.frist_nachweis::text as t4, f.nachweis_am::text as t5, f.ausgezahlt_am::text as t6,
           s.name as stelle, s.abteilung, coalesce(nullif(btrim(concat_ws(' ', m.vorname, m.nachname)), ''), null) as unterzeichner, sc.status as frist_status
      from tco.foe_foerderung f join tco.foe_stellen s on s.id = f.stelle_id
      left join tco.mitglieder m on m.adrnr = f.unterzeichner_adrnr left join tco.vs_schritte sc on sc.id = f.frist_schritt_id
     where f.projekt_id = ${projektId} order by f.id`;
  if (!r.length) return [];
  const ids = r.map((x) => Number(x.id));
  const sch = await db`select id, foerderung_id, titel, art, format, datum::text as datum, erstellt_am::text as erstellt_am, erstellt_von, paperless_id, abgelegt_am::text as abgelegt_am
                         from tco.foe_schreiben where foerderung_id = any(${ids}) order by erstellt_am desc, id desc`;
  const vergabe = await auftragsbeginn(db, projektId);
  return r.map((x) => {
    const f: Foerderung = {
      id: Number(x.id), projekt_id: Number(x.projekt_id), stelle_id: Number(x.stelle_id), stelle: [x.stelle, x.abteilung].filter(Boolean).join(', '),
      programm: x.programm ?? null, aktenzeichen: x.aktenzeichen ?? null, status: x.status as FoeStatus, status_text: FOE_STATUS_TEXT[x.status as FoeStatus],
      beantragt: num(x.b1), bewilligt: num(x.b2), ausgezahlt: num(x.b3), beantragt_am: x.t1 ?? null, bescheid_am: x.t2 ?? null,
      vorzeitig: x.vorzeitig as Vorzeitig, vorzeitig_am: x.t3 ?? null, vergabe_geplant: x.vergabe_geplant ?? null, frist_nachweis: x.t4 ?? null, nachweis_am: x.t5 ?? null,
      ausgezahlt_am: x.t6 ?? null, unterzeichner_adrnr: x.unterzeichner_adrnr ?? null, unterzeichner: x.unterzeichner ?? null, antwort_privat: !!x.antwort_privat,
      helfer_namen: !!x.helfer_namen, brutto: !!x.brutto, zuschuss_position: !!x.zuschuss_position, frist_schritt_id: num(x.frist_schritt_id), frist_status: x.frist_status ?? null,
      notiz: x.notiz ?? null,
      schreiben: sch.filter((s) => Number(s.foerderung_id) === Number(x.id)).map((s) => ({
        id: Number(s.id), titel: s.titel as string, art: s.art as string, format: (s.format === 'PDF' ? 'PDF' : 'WORD') as 'PDF' | 'WORD', datum: s.datum as string, erstellt_am: s.erstellt_am as string, erstellt_von: (s.erstellt_von as string) ?? null,
        paperless_id: num(s.paperless_id), abgelegt_am: (s.abgelegt_am as string) ?? null,
      })),
      hinweise: [],
    };
    f.hinweise = pruefen(f, vergabe, heute());
    return f;
  });
}

/** Frühester Hinweis auf eine Auftragsvergabe: erste Ausgabe in der Buchhaltung oder erstes beschafftes Material (ohne Datum: nur Buchung) */
export async function auftragsbeginn(db: Db, projektId: number): Promise<{ datum: string; text: string } | null> {
  const [b] = await db`
    select min(b.datum)::text as datum from tco.fibuchungen b join tco.hh_projekt p on trim(b.projekt) = trim(p.projektnr)
     where p.id = ${projektId} and coalesce(trim(p.projektnr), '') <> '' and coalesce(b.soll, 0) > 0`;
  return b?.datum ? { datum: b.datum as string, text: `erste Ausgabe gebucht am ${dat(b.datum as string)}` } : null;
}

/**
 * Prüfhinweise einer Förderung: Auftrag vor Bewilligung bzw. genehmigtem vorzeitigem Beginn (häufigster Grund für eine
 * Rückforderung), Frist des Verwendungsnachweises überschritten oder nah, bewilligt ohne Bescheiddatum.
 */
export function pruefen(f: Pick<Foerderung, 'status' | 'bescheid_am' | 'vorzeitig' | 'vorzeitig_am' | 'frist_nachweis' | 'nachweis_am' | 'bewilligt'>,
  vergabe: { datum: string; text: string } | null, h: string): Foerderung['hinweise'] {
  const out: Foerderung['hinweise'] = [];
  if (f.status === 'ABGELEHNT') return out;
  const frei = [f.vorzeitig === 'GENEHMIGT' ? f.vorzeitig_am : null, ['BEWILLIGT', 'NACHWEIS', 'AUSGEZAHLT'].includes(f.status) ? f.bescheid_am : null]
    .filter(Boolean).sort()[0] as string | undefined;
  if (vergabe) {
    if (!frei) out.push({ art: 'Negative', text: `Achtung: ${vergabe.text}, aber die Förderung ist noch nicht bewilligt und ein vorzeitiger Beginn nicht genehmigt. Förderstellen fordern dann oft alles zurück.` });
    else if (vergabe.datum < frei) out.push({ art: 'Negative', text: `Achtung: ${vergabe.text} – vor der Freigabe am ${dat(frei)} (Bewilligung bzw. vorzeitiger Beginn).` });
    else out.push({ art: 'Information', text: `In Ordnung: ${vergabe.text}, freigegeben seit ${dat(frei)}.` });
  } else if (!frei && f.status !== 'GEPLANT') {
    out.push({ art: 'Information', text: 'Aufträge erst nach Bewilligung oder genehmigtem vorzeitigem Beginn vergeben.' });
  }
  if (['BEWILLIGT', 'NACHWEIS', 'AUSGEZAHLT'].includes(f.status) && !f.bescheid_am) out.push({ art: 'Critical', text: 'Bewilligt, aber das Datum des Bescheids fehlt.' });
  if (['BEWILLIGT', 'NACHWEIS', 'AUSGEZAHLT'].includes(f.status) && f.bewilligt == null) out.push({ art: 'Critical', text: 'Bewilligt, aber der bewilligte Betrag fehlt.' });
  if (f.frist_nachweis && !f.nachweis_am && f.status === 'BEWILLIGT') {
    const tage = Math.round((Date.parse(f.frist_nachweis) - Date.parse(h)) / 86_400_000);
    if (tage < 0) out.push({ art: 'Negative', text: `Die Frist für den Verwendungsnachweis ist seit ${-tage} Tag${tage === -1 ? '' : 'en'} abgelaufen (${dat(f.frist_nachweis)}).` });
    else if (tage <= 30) out.push({ art: 'Critical', text: `Verwendungsnachweis in ${tage} Tag${tage === 1 ? '' : 'en'} fällig (${dat(f.frist_nachweis)}).` });
  }
  return out;
}

export interface FoerderungEingabe {
  stelle_id: number; programm?: string | null; aktenzeichen?: string | null; status: FoeStatus;
  beantragt?: number | null; bewilligt?: number | null; ausgezahlt?: number | null;
  beantragt_am?: string | null; bescheid_am?: string | null; vorzeitig: Vorzeitig; vorzeitig_am?: string | null; vergabe_geplant?: string | null;
  frist_nachweis?: string | null; nachweis_am?: string | null; ausgezahlt_am?: string | null;
  unterzeichner_adrnr?: string | null; antwort_privat?: boolean; helfer_namen?: boolean; brutto?: boolean; zuschuss_position?: boolean; notiz?: string | null;
}

/** Förderung anlegen oder ändern; Zuschussposition und Frist-Aufgabe ziehen mit */
export async function foerderungSichern(tx: Db, projektId: number, id: number | null, e: FoerderungEingabe, wer: { name: string; userId: string | null }, darfGenehmigen: boolean): Promise<number> {
  const [p] = await tx`select id, status, bezeichnung, verantwortlich from tco.hh_projekt where id = ${projektId} for update`;
  if (!p) throw new BusinessError(`Projekt ${projektId} nicht gefunden.`, 404);
  const [st] = await tx`select id, name, aktiv from tco.foe_stellen where id = ${e.stelle_id}`;
  if (!st) throw new BusinessError('Bitte eine Förderstelle wählen.');
  if (e.unterzeichner_adrnr) {
    const [m] = await tx`select adrnr from tco.mitglieder where adrnr = ${e.unterzeichner_adrnr}`;
    if (!m) throw new BusinessError(`Das Mitglied ${e.unterzeichner_adrnr} gibt es nicht.`);
  }
  if (e.vorzeitig === 'GENEHMIGT' && !e.vorzeitig_am) throw new BusinessError('Bitte angeben, wann der vorzeitige Beginn genehmigt wurde.');
  const w = {
    programm: leer(e.programm), aktenzeichen: leer(e.aktenzeichen), beantragt: e.beantragt == null ? null : runden(e.beantragt), bewilligt: e.bewilligt == null ? null : runden(e.bewilligt),
    ausgezahlt: e.ausgezahlt == null ? null : runden(e.ausgezahlt), vergabe_geplant: leer(e.vergabe_geplant), notiz: leer(e.notiz), unterzeichner_adrnr: leer(e.unterzeichner_adrnr),
  };
  let fid: number;
  if (id) {
    const [r] = await tx`
      update tco.foe_foerderung set stelle_id = ${e.stelle_id}, programm = ${w.programm}, aktenzeichen = ${w.aktenzeichen}, status = ${e.status}, beantragt = ${w.beantragt},
             bewilligt = ${w.bewilligt}, ausgezahlt = ${w.ausgezahlt}, beantragt_am = ${e.beantragt_am || null}, bescheid_am = ${e.bescheid_am || null}, vorzeitig = ${e.vorzeitig},
             vorzeitig_am = ${e.vorzeitig === 'GENEHMIGT' ? e.vorzeitig_am || null : null}, vergabe_geplant = ${w.vergabe_geplant}, frist_nachweis = ${e.frist_nachweis || null},
             nachweis_am = ${e.nachweis_am || null}, ausgezahlt_am = ${e.ausgezahlt_am || null}, unterzeichner_adrnr = ${w.unterzeichner_adrnr},
             antwort_privat = ${!!e.antwort_privat}, helfer_namen = ${e.helfer_namen !== false}, brutto = ${!!e.brutto}, zuschuss_position = ${e.zuschuss_position !== false},
             notiz = ${w.notiz}, geaendert_am = now(), geaendert_von = ${wer.name}
       where id = ${id} and projekt_id = ${projektId} returning id`;
    if (!r) throw new BusinessError('Die Förderung gibt es nicht (mehr).', 404);
    fid = id;
  } else {
    const [r] = await tx`
      insert into tco.foe_foerderung (projekt_id, stelle_id, programm, aktenzeichen, status, beantragt, bewilligt, ausgezahlt, beantragt_am, bescheid_am, vorzeitig, vorzeitig_am,
             vergabe_geplant, frist_nachweis, nachweis_am, ausgezahlt_am, unterzeichner_adrnr, antwort_privat, helfer_namen, brutto, zuschuss_position, notiz, erstellt_von, geaendert_von)
      values (${projektId}, ${e.stelle_id}, ${w.programm}, ${w.aktenzeichen}, ${e.status}, ${w.beantragt}, ${w.bewilligt}, ${w.ausgezahlt}, ${e.beantragt_am || null}, ${e.bescheid_am || null},
             ${e.vorzeitig}, ${e.vorzeitig === 'GENEHMIGT' ? e.vorzeitig_am || null : null}, ${w.vergabe_geplant}, ${e.frist_nachweis || null}, ${e.nachweis_am || null}, ${e.ausgezahlt_am || null},
             ${w.unterzeichner_adrnr}, ${!!e.antwort_privat}, ${e.helfer_namen !== false}, ${!!e.brutto}, ${e.zuschuss_position !== false}, ${w.notiz}, ${wer.name}, ${wer.name})
      returning id`;
    fid = Number(r.id);
  }
  await zuschussAbgleichen(tx, fid, p.status as string, darfGenehmigen);
  await fristAbgleichen(tx, fid, wer);
  return fid;
}

/**
 * Zuschussposition der Förderung in der Kostenplanung: Betrag = bewilligt, sonst beantragt (abgelehnt = 0 bzw. weg).
 * Ab „beantragt“ ändert die Kostenplanung nur, wer genehmigen darf – sonst bleibt die Position und es gibt einen Hinweis.
 */
async function zuschussAbgleichen(tx: Db, fid: number, projektStatus: string, darfGenehmigen: boolean) {
  const [f] = await tx`select f.projekt_id, f.status, f.beantragt::float8 as b1, f.bewilligt::float8 as b2, f.zuschuss_position, s.name
                         from tco.foe_foerderung f join tco.foe_stellen s on s.id = f.stelle_id where f.id = ${fid}`;
  const betrag = f.status === 'ABGELEHNT' || !f.zuschuss_position ? null : (f.b2 ?? f.b1 ?? null);
  const [pos] = await tx`select id, betrag::float8 as betrag, bezeichnung from tco.hh_projekt_position where foerderung_id = ${fid}`;
  const bez = `Zuschuss ${f.name}`.slice(0, 200);
  const gleich = pos ? (betrag !== null && Number(pos.betrag) === runden(betrag) && pos.bezeichnung === bez) : betrag === null;
  if (gleich) return;
  if (projektStatus !== 'IDEE' && projektStatus !== 'ZURUECKGESTELLT' && !darfGenehmigen) {
    throw new BusinessError('Das Projekt ist beantragt oder entschieden – den Zuschuss in der Kostenplanung ändert jetzt nur, wer Projekte genehmigen darf. '
      + 'Ohne dieses Recht bitte „als Zuschuss in Kosten und Finanzierung führen“ abwählen.');
  }
  if (betrag === null) { if (pos) await tx`delete from tco.hh_projekt_position where id = ${pos.id}`; return; }
  if (pos) await tx`update tco.hh_projekt_position set betrag = ${runden(betrag)}, bezeichnung = ${bez} where id = ${pos.id}`;
  else await tx`insert into tco.hh_projekt_position (projekt_id, art, bezeichnung, betrag, verteilung, foerderung_id) values (${f.projekt_id}, 'ZUSCHUSS', ${bez}, ${runden(betrag)}, 'GLEICH', ${fid})`;
}

/** Aufgabe „Verwendungsnachweis einreichen“ am Projekt (Meilenstein in Termine, Meine Aufgaben des Verantwortlichen) */
async function fristAbgleichen(tx: Db, fid: number, wer: { name: string; userId: string | null }) {
  const [f] = await tx`select f.projekt_id, f.frist_nachweis::text as frist, f.nachweis_am, f.status, f.frist_schritt_id, f.unterzeichner_adrnr, s.name as stelle,
                              sc.id as sc_id, sc.status as sc_status, sc.faellig::text as sc_faellig, sc.adrnr as sc_adrnr, sc.verantwortlich as sc_verantwortlich, sc.beschreibung as sc_beschreibung
                         from tco.foe_foerderung f join tco.foe_stellen s on s.id = f.stelle_id left join tco.vs_schritte sc on sc.id = f.frist_schritt_id where f.id = ${fid}`;
  const z: Zugriff = { name: wer.name, userId: wer.userId, alle: true };
  const h = heute();
  const titel = `Verwendungsnachweis einreichen (${f.stelle})`.slice(0, 200);
  const erledigt = !!f.nachweis_am || f.status === 'NACHWEIS' || f.status === 'AUSGEZAHLT';
  if (f.sc_id) {
    if (f.frist && f.sc_faellig !== f.frist && (f.sc_status === 'OFFEN' || f.sc_status === 'IN_ARBEIT')) {
      await schrittAendern(tx, Number(f.sc_id), {
        titel, faellig: f.frist, beschreibung: f.sc_beschreibung ?? null,
        ...(f.sc_adrnr ? { adrnr: f.sc_adrnr as string } : { extern: f.sc_verantwortlich as string }),
      }, z, h);
      await tx`update tco.vs_schritte set beginn = ${f.frist} where id = ${f.sc_id}`;
    }
    if (erledigt && (f.sc_status === 'OFFEN' || f.sc_status === 'IN_ARBEIT')) {
      await statusSetzen(tx, Number(f.sc_id), 'ERLEDIGT', wer, 'PFLEGE');
      await tx`update tco.vs_schritte set fertig = 100 where id = ${f.sc_id}`;
    }
    if (f.status === 'ABGELEHNT' && (f.sc_status === 'OFFEN' || f.sc_status === 'IN_ARBEIT')) await statusSetzen(tx, Number(f.sc_id), 'ENTFAELLT', wer, 'PFLEGE');
    return;
  }
  if (!f.frist || erledigt || f.status === 'ABGELEHNT') return;
  const thema = await projektThema(tx, Number(f.projekt_id), wer);
  const [{ pos }] = await tx`select coalesce(max(projekt_pos), 0)::int + 1 as pos from tco.vs_schritte where projekt_id = ${f.projekt_id}`;
  const person = f.unterzeichner_adrnr ? { adrnr: f.unterzeichner_adrnr as string, extern: null } : { adrnr: null, extern: null as string | null };
  if (!person.adrnr) {
    const [p] = await tx`select verantwortlich from tco.hh_projekt where id = ${f.projekt_id}`;
    person.extern = leer(p?.verantwortlich as string | null) ?? wer.name;
  }
  const sid = await schrittAnlegen(tx, thema, {
    titel, faellig: f.frist, ...person, projekt_id: Number(f.projekt_id),
    beschreibung: 'Aus der Förderung im Projekt: Verwendungsnachweis mit Kostenaufstellung, Rechnungen, Überweisungsbelegen und Helferstunden einreichen. '
      + 'Das Schreiben erstellt das Portal im Reiter „Förderung“.',
  }, z, h);
  await tx`update tco.vs_schritte set projekt_pos = ${pos}, dauer = 0, beginn = ${f.frist} where id = ${sid}`;
  await tx`update tco.foe_foerderung set frist_schritt_id = ${sid} where id = ${fid}`;
}

export async function foerderungLoeschen(tx: Db, projektId: number, id: number, darfGenehmigen: boolean): Promise<void> {
  const [f] = await tx`select f.id, p.status, (select count(*) from tco.foe_schreiben s where s.foerderung_id = f.id and s.paperless_id is not null)::int as abgelegt
                         from tco.foe_foerderung f join tco.hh_projekt p on p.id = f.projekt_id where f.id = ${id} and f.projekt_id = ${projektId}`;
  if (!f) throw new BusinessError('Die Förderung gibt es nicht (mehr).', 404);
  if (f.abgelegt) throw new BusinessError('Zu dieser Förderung liegen Schreiben in Paperless – bitte auf „abgelehnt“ setzen statt zu löschen.');
  const [pos] = await tx`select id from tco.hh_projekt_position where foerderung_id = ${id}`;
  if (pos && f.status !== 'IDEE' && f.status !== 'ZURUECKGESTELLT' && !darfGenehmigen) {
    throw new BusinessError('Die Förderung steht als Zuschuss in der Kostenplanung eines beantragten Projekts – löschen darf das nur, wer Projekte genehmigen darf.');
  }
  if (pos) await tx`delete from tco.hh_projekt_position where id = ${pos.id}`;
  await tx`delete from tco.foe_foerderung where id = ${id}`;
}

/** Textbausteine des Projekts */
export async function texteLesen(db: Db, projektId: number): Promise<Record<TextKey, string>> {
  const [p] = await db`select foerdertexte from tco.hh_projekt where id = ${projektId}`;
  const t = (p?.foerdertexte ?? {}) as Record<string, string>;
  return Object.fromEntries(Object.keys(TEXTE).map((k) => [k, t[k] ?? ''])) as Record<TextKey, string>;
}
export async function texteSichern(tx: Db, projektId: number, texte: Partial<Record<TextKey, string>>): Promise<void> {
  const alt = await texteLesen(tx, projektId);
  const neu = { ...alt };
  for (const k of Object.keys(TEXTE) as TextKey[]) if (texte[k] !== undefined) neu[k] = (texte[k] ?? '').trim();
  const [r] = await tx`update tco.hh_projekt set foerdertexte = ${tx.json(neu as never)} where id = ${projektId} returning id`;
  if (!r) throw new BusinessError(`Projekt ${projektId} nicht gefunden.`, 404);
}

/** Beträge im Text, z. B. „1.500,00 €“ */
export { betragText } from '../../../../server/src/zahlen.js';
