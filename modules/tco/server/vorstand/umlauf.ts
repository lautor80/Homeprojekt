import { BusinessError } from '../../../../server/src/errors.js';
import type { Aufgabe } from '../../../../server/src/lib/arbeitsvorrat.js';
import { addTage, dat, heute } from '../format.js';
import type { Db } from '../verein.js';
import { systemEintrag, type Wer } from './anmerkungen.js';
import { beruehren, cfgLesen, naechsteBeschlussNr, sitzungFuerAenderung, vorstandLesen } from './logik.js';
import { beschlussNr, sitzungNr } from './regeln.js';
import { schrittAnlegen } from './schritte.js';
import type { Ich } from './signatur.js';
import { themaAnlegen, themaStand } from './themen.js';
import {
  auswerten, betragFehler, fristFehler, fristVorbei, letzteStimmen, ohneZugangFehler, protokollZeile, gvUmlaufBlock, gvUmlaufEinsetzen, gvUmlaufZeitraum, UMLAUF_GV_TOP, UMLAUF_STATUS_TEXT, UMLAUF_STIMME_TEXT, UMLAUF_TOP,
  umlaufHash, umlaufPfad, zaehlen, type Auswertung, type Berechtigter, type UmlaufRegel, type UmlaufStatus, type UmlaufStimme, type UmlaufStimmZeile, type Zaehlung,
} from './umlauf-regeln.js';

/**
 * Umlaufbeschluss: Online-Freigabe von Kleinigkeiten zwischen den Sitzungen (Konzept docs/tco/vorstand-umlaufbeschluss.md).
 *
 *  - Ein Umlauf hängt immer an einem Thema des Themenparkplatzes – vorhanden (geparkt) oder beim Anlegen neu angelegt. Dort stehen
 *    Beschreibung, Anlagen und Rückfragen (Anmerkungen); der Verlauf des Themas vermerkt Start und Ergebnis.
 *  - Berechtigt sind die Mitglieder der Umlauf-Gruppe (Einstellung, sonst die Vorstandsgruppe) beim Start. Jeder stimmt nur für sich
 *    (Person aus der Anmeldung, nie aus der Anfrage); Stimmen sind unveränderlich, die letzte gilt bis zum Abschluss.
 *  - Abschluss sofort, sobald das Ergebnis feststeht, sonst nach Fristende (Job tco.vorstand.umlauf). Angenommen: Beschlussnummer
 *    aus der gemeinsamen Reihe, Folgeaufgabe als Schritt, Thema abgeschlossen. Sonst bleibt das Thema geparkt („In Sitzung
 *    besprechen“: Priorität hoch). Danach Übertrag in die nächste geplante Vorstandssitzung (TOP „Umlaufbeschlüsse …“).
 */

export interface UmlaufCfg {
  regel: UmlaufRegel; grundlage: string | null; betrag_max: number | null; frist_tage: number;
  /** Gruppe für Umlaufbeschlüsse; leer = Vorstandsgruppe der Sitzungen */
  gruppe_id: number | null; gruppe: string | null;
  /** Zuständigkeiten (Issue 687): bis zu diesem Betrag entscheidet ein Ressort allein; leer = wie betrag_max (ressort-regeln.ts) */
  ressort_betrag_max: number | null;
}

const leer = (s: string | null | undefined) => (s && s.trim() ? s.trim() : null);
const zeit = (z: unknown) => (z ? new Date(z as string).toISOString() : null);
const anzeige = (m: { vorname?: string; nachname?: string; name?: string }) => [m.vorname, m.nachname].filter((x) => x && x.trim()).join(' ') || m.name || '';

export async function umlaufCfgLesen(db: Db): Promise<UmlaufCfg> {
  const [c] = await db`select c.umlauf_regel, c.umlauf_grundlage, c.umlauf_betrag_max, c.umlauf_frist_tage, c.umlauf_gruppe_id, c.ressort_betrag_max, g.name
                         from tco.vs_cfg c left join tco.kal_gruppen g on g.id = c.umlauf_gruppe_id where c.id = 1`;
  return {
    regel: (c?.umlauf_regel as UmlaufRegel) ?? 'EINSTIMMIG', grundlage: (c?.umlauf_grundlage as string) ?? null,
    betrag_max: c?.umlauf_betrag_max == null ? null : Number(c.umlauf_betrag_max), frist_tage: Number(c?.umlauf_frist_tage ?? 7),
    gruppe_id: c?.umlauf_gruppe_id == null ? null : Number(c.umlauf_gruppe_id), gruppe: (c?.name as string) ?? null,
    ressort_betrag_max: c?.ressort_betrag_max == null ? null : Number(c.ressort_betrag_max),
  };
}

export async function umlaufCfgSpeichern(tx: Db, c: Omit<UmlaufCfg, 'gruppe' | 'ressort_betrag_max'> & { ressort_betrag_max?: number | null }) {
  if (c.regel === 'MEHRHEIT' && !leer(c.grundlage)) {
    throw new BusinessError('Mehrheit im Umlauf geht nur, wenn die Satzung oder eine Geschäftsordnung des Vorstands es erlaubt – bitte die Stelle angeben (z. B. „§ 12 Abs. 4 Satzung“).');
  }
  if (c.gruppe_id != null) {
    const [g] = await tx`select 1 from tco.kal_gruppen where id = ${c.gruppe_id}`;
    if (!g) throw new BusinessError('Die Mitgliedergruppe gibt es nicht (mehr).');
  }
  await tx`update tco.vs_cfg set umlauf_regel = ${c.regel}, umlauf_grundlage = ${leer(c.grundlage)}, umlauf_betrag_max = ${c.betrag_max},
                                 umlauf_frist_tage = ${c.frist_tage}, umlauf_gruppe_id = ${c.gruppe_id} where id = 1`;
  // Ressortgrenze: nie über der Umlaufgrenze (darüber entscheidet die Sitzung); undefined = unverändert
  if (c.ressort_betrag_max !== undefined) {
    if (c.ressort_betrag_max != null && c.betrag_max != null && c.ressort_betrag_max > c.betrag_max) {
      throw new BusinessError('Die Grenze „Ressort entscheidet allein“ darf nicht über der Betragsgrenze für Umlaufbeschlüsse liegen – darüber entscheidet der Vorstand in der Sitzung.');
    }
    await tx`update tco.vs_cfg set ressort_betrag_max = ${c.ressort_betrag_max} where id = 1`;
  }
  // eigene Grenzen der Ressorts an eine gesenkte Umlaufgrenze angleichen
  if (c.betrag_max != null) await tx`update tco.vs_ressorts set betrag_max = ${c.betrag_max} where betrag_max > ${c.betrag_max}`;
}

/** Berechtigte heute: Mitglieder der Umlauf-Gruppe (sonst Vorstandsgruppe) mit „Vorname Nachname“ und ob sie einen Portalzugang haben */
export async function berechtigteLesen(db: Db, cfg?: UmlaufCfg): Promise<(Berechtigter & { login: boolean })[]> {
  const c = cfg ?? await umlaufCfgLesen(db);
  const vs = await vorstandLesen(db, c.gruppe_id ?? (await cfgLesen(db)).gruppe_id);
  if (!vs.length) return [];
  const login = new Set((await db`select distinct adrnr from tco.mitglied_benutzer where adrnr = any(${vs.map((m) => m.adrnr)})`).map((r) => r.adrnr as string));
  return vs.map((m) => ({ adrnr: m.adrnr, name: anzeige(m), rolle: m.rolle, login: login.has(m.adrnr) }));
}

// ---------------------------------------------------------------- Lesen

export interface UmlaufPerson extends Berechtigter { stimme: UmlaufStimme | null; stimme_text: string | null; kommentar: string | null; am: string | null }
export interface Umlauf {
  id: number; thema_id: number; thema_titel: string; titel: string; text: string; begruendung: string | null; betrag: number | null;
  regel: UmlaufRegel; grundlage: string | null; frist: string; status: UmlaufStatus; status_text: string; ergebnis_text: string | null;
  nr: string | null; antragsteller: string; eigenes: boolean; erstellt_am: string; abgeschlossen_am: string | null; abgeschlossen_von: string | null;
  folge: { titel: string; adrnr: string | null; name: string | null; faellig: string | null; schritt_id: number | null } | null;
  sitzung: { id: number; nr: string } | null; paperless_id: number | null; paperless_fehler: string | null;
  zaehlung: Zaehlung; personen: UmlaufPerson[];
  /** Verlauf aller Stimmen (auch überholte) */
  verlauf: (UmlaufStimmZeile & { stimme_text: string })[];
  /** eigene gültige Stimme des Angemeldeten bzw. ob er abstimmen darf */
  meine: UmlaufStimme | null; darf_abstimmen: boolean; frist_vorbei: boolean;
}

async function stimmenLesen(db: Db, ids: number[]): Promise<Map<number, UmlaufStimmZeile[]>> {
  const m = new Map<number, UmlaufStimmZeile[]>();
  if (!ids.length) return m;
  for (const r of await db`select id, umlauf_id, adrnr, name, stimme, kommentar, weg, erstellt_am from tco.vs_umlauf_stimmen where umlauf_id = any(${ids}) order by erstellt_am, id`) {
    const l = m.get(Number(r.umlauf_id)) ?? [];
    l.push({ id: Number(r.id), adrnr: r.adrnr as string, name: r.name as string, stimme: r.stimme as UmlaufStimme, kommentar: (r.kommentar as string) ?? null,
      erstellt_am: zeit(r.erstellt_am)!, weg: r.weg as string });
    m.set(Number(r.umlauf_id), l);
  }
  return m;
}

export interface UmlaufFilter { ids?: number[]; status?: UmlaufStatus | 'ABGESCHLOSSEN' | null; jahr?: number | null; thema_id?: number | null; suche?: string | null }

export async function umlaeufeLesen(db: Db, f: UmlaufFilter, o: { adrnr?: string | null; userId?: string | null; heute: string }): Promise<Umlauf[]> {
  const q = leer(f.suche) ? `%${f.suche!.trim()}%` : null;
  const rows = await db`
    select u.*, u.frist::text as frist_t, th.titel as thema_titel, s.jahr as s_jahr, s.lfd as s_lfd, s.reihe as s_reihe,
           trim(concat_ws(' ', fm.vorname, fm.nachname)) as folge_name
      from tco.vs_umlauf u join tco.vs_themen th on th.id = u.thema_id
      left join tco.vs_sitzungen s on s.id = u.sitzung_id left join tco.mitglieder fm on fm.adrnr = u.folge_adrnr
     where (${f.ids ?? null}::int[] is null or u.id = any(${f.ids ?? null}::int[]))
       and (${f.thema_id ?? null}::int is null or u.thema_id = ${f.thema_id ?? null}::int)
       and (${f.status ?? null}::text is null or u.status = ${f.status ?? null}::text or (${f.status ?? null}::text = 'ABGESCHLOSSEN' and u.status <> 'OFFEN'))
       and (${f.jahr ?? null}::int is null or extract(year from u.erstellt_am at time zone 'Europe/Berlin')::int = ${f.jahr ?? null}::int)
       and (${q}::text is null or u.titel ilike ${q} or u.text ilike ${q} or coalesce(u.begruendung, '') ilike ${q})
     order by (u.status <> 'OFFEN'), case when u.status = 'OFFEN' then u.frist end, u.id desc`;
  const st = await stimmenLesen(db, rows.map((r) => Number(r.id)));
  return rows.map((r) => {
    const berechtigte = r.berechtigte as Berechtigter[];
    const stimmen = st.get(Number(r.id)) ?? [];
    const letzte = letzteStimmen(stimmen);
    const status = r.status as UmlaufStatus;
    const frist = r.frist_t as string;
    const ichBerechtigt = !!o.adrnr && berechtigte.some((b) => b.adrnr === o.adrnr);
    const meine = o.adrnr ? letzte.get(o.adrnr)?.stimme ?? null : null;
    return {
      id: Number(r.id), thema_id: Number(r.thema_id), thema_titel: r.thema_titel as string, titel: r.titel as string, text: r.text as string,
      begruendung: (r.begruendung as string) ?? null, betrag: r.betrag == null ? null : Number(r.betrag), regel: r.regel as UmlaufRegel,
      grundlage: (r.grundlage as string) ?? null, frist, status, status_text: UMLAUF_STATUS_TEXT[status], ergebnis_text: (r.ergebnis_text as string) ?? null,
      nr: r.nr_lfd ? beschlussNr(Number(r.nr_jahr), Number(r.nr_lfd)) : null, antragsteller: r.antragsteller as string,
      eigenes: !!o.userId && r.antragsteller_user === o.userId, erstellt_am: zeit(r.erstellt_am)!, abgeschlossen_am: zeit(r.abgeschlossen_am),
      abgeschlossen_von: (r.abgeschlossen_von as string) ?? null,
      folge: r.folge_titel ? { titel: r.folge_titel as string, adrnr: (r.folge_adrnr as string) ?? null, name: (r.folge_name as string) || null,
        faellig: (r.folge_faellig as string) ?? null, schritt_id: r.folge_schritt_id == null ? null : Number(r.folge_schritt_id) } : null,
      sitzung: r.sitzung_id ? { id: Number(r.sitzung_id), nr: `${r.s_reihe === 'GV' ? 'GV' : 'VS'} ${r.s_jahr}/${String(r.s_lfd).padStart(2, '0')}` } : null,
      paperless_id: r.paperless_id == null ? null : Number(r.paperless_id), paperless_fehler: (r.paperless_fehler as string) ?? null,
      zaehlung: zaehlen(berechtigte, stimmen),
      personen: berechtigte.map((b) => {
        const s = letzte.get(b.adrnr);
        return { ...b, stimme: s?.stimme ?? null, stimme_text: s ? UMLAUF_STIMME_TEXT[s.stimme] : null, kommentar: s?.kommentar ?? null, am: s?.erstellt_am ?? null };
      }),
      verlauf: stimmen.map((s) => ({ ...s, stimme_text: UMLAUF_STIMME_TEXT[s.stimme] })),
      meine, darf_abstimmen: ichBerechtigt && status === 'OFFEN' && !fristVorbei(frist, o.heute), frist_vorbei: fristVorbei(frist, o.heute),
    };
  });
}

export async function umlaufLesen(db: Db, id: number, o: { adrnr?: string | null; userId?: string | null; heute: string }): Promise<Umlauf> {
  const [u] = await umlaeufeLesen(db, { ids: [id] }, o);
  if (!u) throw new BusinessError('Den Umlaufbeschluss gibt es nicht (mehr).', 404);
  return u;
}

/** Anzahl laufender Umläufe und davon ohne eigene Stimme (Reiter, Kennzahl) */
export async function umlaufZaehler(db: Db, adrnr: string | null): Promise<{ offen: number; meine: number; uebertrag: number }> {
  const [r] = await db`
    select count(*) filter (where u.status = 'OFFEN')::int as offen,
           count(*) filter (where u.status = 'OFFEN' and ${adrnr}::text is not null and u.berechtigte @> jsonb_build_array(jsonb_build_object('adrnr', ${adrnr}::text))
                              and not exists (select 1 from tco.vs_umlauf_stimmen s where s.umlauf_id = u.id and s.adrnr = ${adrnr}::text))::int as meine,
           count(*) filter (where u.status not in ('OFFEN', 'ZURUECKGEZOGEN') and u.sitzung_id is null)::int as uebertrag
      from tco.vs_umlauf u`;
  return { offen: Number(r.offen), meine: Number(r.meine), uebertrag: Number(r.uebertrag) };
}

// ---------------------------------------------------------------- Anlegen, zurückziehen

export interface UmlaufEingabe {
  thema_id?: number | null; titel: string; text: string; begruendung?: string | null; betrag?: number | null; frist: string;
  /** je Umlauf (Issue 689): einstimmig oder Mehrheit – leer = Vorgabe aus den Einstellungen. Mehrheit braucht eine Grundlage */
  regel?: UmlaufRegel | null; grundlage?: string | null;
  folge_titel?: string | null; folge_adrnr?: string | null; folge_faellig?: string | null;
}

/** Umlauf starten; ohne Thema entsteht eines im Parkplatz. Ergebnis: Id und Hinweise (z. B. Mitglieder ohne Portalzugang) */
export async function umlaufAnlegen(tx: Db, e: UmlaufEingabe, wer: Wer & { alle: boolean }, heute: string): Promise<{ id: number; thema_id: number; hinweise: string[] }> {
  const vorgabe = await umlaufCfgLesen(tx);
  // Regel je Umlauf: Mehrheit nur mit Grundlage (Satzung/Geschäftsordnung) – sonst gilt § 32 Abs. 3 BGB: alle müssen zustimmen
  const regel: UmlaufRegel = e.regel ?? vorgabe.regel;
  const cfg = { ...vorgabe, regel, grundlage: regel === 'MEHRHEIT' ? leer(e.grundlage) ?? vorgabe.grundlage : null };
  const titel = leer(e.titel), text = leer(e.text);
  if (!titel) throw new BusinessError('Bitte den Umlaufbeschluss benennen.');
  if (!text) throw new BusinessError('Bitte den Wortlaut des Beschlusses angeben – über genau diesen Text wird abgestimmt.');
  const ff = fristFehler(e.frist, heute);
  if (ff) throw new BusinessError(ff);
  const bf = betragFehler(e.betrag ?? null, cfg.betrag_max);
  if (bf) throw new BusinessError(bf);
  if (cfg.regel === 'MEHRHEIT' && !cfg.grundlage) {
    throw new BusinessError('„Mehrheit reicht“ geht nur mit einer Grundlage (Satzung bzw. Geschäftsordnung) – ohne sie müssen nach § 32 Abs. 3 BGB alle zustimmen.');
  }
  const alle = await berechtigteLesen(tx, cfg);
  if (!alle.length) throw new BusinessError('Es gibt keine Vorstandsmitglieder für den Umlauf – bitte die Gruppe in den Einstellungen prüfen.');
  const ohne = alle.filter((b) => !b.login).map((b) => b.name);
  const oz = ohneZugangFehler(cfg.regel, ohne);
  if (oz) throw new BusinessError(oz);
  const hinweise = ohne.length ? [`Ohne Portalzugang (können nicht online abstimmen): ${ohne.join(', ')}.`] : [];
  if (e.folge_titel && !e.folge_adrnr) throw new BusinessError('Bitte für die Folgeaufgabe angeben, wer sie übernimmt.');

  let themaId = e.thema_id ?? null;
  if (themaId) {
    const [t] = await tx`select th.id, th.titel, th.einreicher_user, th.abgeschlossen_am, th.zusammengefuehrt_in, tp.status as top_status
                           from tco.vs_themen th left join tco.vs_tops tp on tp.id = th.top_id where th.id = ${themaId} for update of th`;
    if (!t) throw new BusinessError('Das Thema gibt es nicht (mehr).', 404);
    if (!wer.alle && (!wer.userId || t.einreicher_user !== wer.userId)) throw new BusinessError('Einen Umlauf zum Thema startet der Einreicher oder wer Vorstandssitzungen pflegt.', 403);
    const stand = themaStand({ abgeschlossen: !!t.abgeschlossen_am, top_status: (t.top_status as 'OFFEN' | 'ERLEDIGT' | 'VERTAGT' | null) ?? null, zusammengefuehrt: t.zusammengefuehrt_in != null });
    if (stand !== 'GEPARKT') throw new BusinessError('Ein Umlauf geht nur für ein geparktes Thema (nicht eingeplant, nicht abgeschlossen).');
    const [offen] = await tx`select 1 from tco.vs_umlauf where thema_id = ${themaId} and status = 'OFFEN'`;
    if (offen) throw new BusinessError('Zu diesem Thema läuft schon ein Umlaufbeschluss.');
  } else {
    themaId = await themaAnlegen(tx, { titel, beschreibung: leer(e.begruendung), prioritaet: 2, einreicher: wer.name, von: heute, bis: addTage(e.frist, 30) }, wer);
  }
  const berechtigte: Berechtigter[] = alle.map(({ adrnr, name, rolle }) => ({ adrnr, name, rolle }));
  const [r] = await tx`
    insert into tco.vs_umlauf (thema_id, titel, text, begruendung, betrag, regel, grundlage, frist, berechtigte, text_hash, antragsteller, antragsteller_user,
                               folge_titel, folge_adrnr, folge_faellig, erstellt_von, geaendert_von)
    values (${themaId}, ${titel.slice(0, 200)}, ${text}, ${leer(e.begruendung)}, ${e.betrag ?? null}, ${cfg.regel}, ${cfg.grundlage}, ${e.frist},
            ${tx.json(berechtigte as never)}, ${umlaufHash(text)}, ${wer.name}, ${wer.userId}, ${leer(e.folge_titel)}, ${e.folge_titel ? e.folge_adrnr ?? null : null},
            ${e.folge_titel ? e.folge_faellig || null : null}, ${wer.name}, ${wer.name})
    returning id`;
  const id = Number(r.id);
  await systemEintrag(tx, themaId, `Umlaufbeschluss gestartet: „${titel}“ – abstimmen bis ${dat(e.frist)} (${cfg.regel === 'EINSTIMMIG' ? 'einstimmig' : 'Mehrheit'}, ${berechtigte.length} Vorstandsmitglieder)`, wer);
  return { id, thema_id: themaId, hinweise };
}

async function umlaufFuerAenderung(tx: Db, id: number) {
  const [u] = await tx`select *, frist::text as frist_t from tco.vs_umlauf where id = ${id} for update`;
  if (!u) throw new BusinessError('Den Umlaufbeschluss gibt es nicht (mehr).', 404);
  return u;
}

export async function umlaufZurueckziehen(tx: Db, id: number, grund: string | null, wer: Wer & { alle: boolean }): Promise<string> {
  const u = await umlaufFuerAenderung(tx, id);
  if (u.status !== 'OFFEN') throw new BusinessError(`Der Umlauf ist schon abgeschlossen (${UMLAUF_STATUS_TEXT[u.status as UmlaufStatus]}).`);
  if (!wer.alle && (!wer.userId || u.antragsteller_user !== wer.userId)) throw new BusinessError('Zurückziehen kann, wer den Umlauf gestartet hat, oder wer Vorstandssitzungen pflegt.', 403);
  const g = leer(grund);
  await tx`update tco.vs_umlauf set status = 'ZURUECKGEZOGEN', ergebnis_text = ${g ? `Zurückgezogen: ${g}` : 'Zurückgezogen.'}, abgeschlossen_am = now(),
                                    abgeschlossen_von = ${wer.name}, geaendert_am = now(), geaendert_von = ${wer.name} where id = ${id}`;
  await systemEintrag(tx, Number(u.thema_id), `Umlaufbeschluss „${u.titel}“ zurückgezogen${g ? `: ${g}` : ''}`, wer);
  return 'Der Umlauf ist zurückgezogen – das Thema liegt wieder im Parkplatz.';
}

// ---------------------------------------------------------------- Abstimmen, abschließen

export interface Abschluss { id: number; status: UmlaufStatus; text: string; sitzung_id: number | null }

/** Eigene Stimme abgeben – `ich` kommt aus der Anmeldung; steht danach das Ergebnis fest, wird der Umlauf abgeschlossen */
export async function umlaufAbstimmen(tx: Db, id: number, ich: Ich, stimme: UmlaufStimme, kommentar: string | null, weg: 'PORTAL' | 'HANDY', heute: string):
  Promise<{ text: string; abschluss: Abschluss | null }> {
  const u = await umlaufFuerAenderung(tx, id);
  if (u.status !== 'OFFEN') throw new BusinessError(`Der Umlauf ist abgeschlossen (${UMLAUF_STATUS_TEXT[u.status as UmlaufStatus]}) – abstimmen geht nicht mehr.`);
  if (fristVorbei(u.frist_t as string, heute)) throw new BusinessError(`Die Frist ist am ${dat(u.frist_t as string)} abgelaufen – abstimmen geht nicht mehr.`);
  const b = (u.berechtigte as Berechtigter[]).find((x) => x.adrnr === ich.adrnr);
  if (!b) throw new BusinessError('Abstimmen können nur die Vorstandsmitglieder, die beim Start dabei waren – und nur für sich selbst.', 403);
  const k = (kommentar ?? '').replace(/\r\n/g, '\n').trim() || null;
  if (k && k.length > 2000) throw new BusinessError('Der Kommentar ist zu lang (höchstens 2.000 Zeichen).');
  if (stimme === 'SITZUNG' && !k) throw new BusinessError('Bitte kurz begründen, warum das Thema in die Sitzung soll.');
  await tx`insert into tco.vs_umlauf_stimmen (umlauf_id, adrnr, name, stimme, kommentar, text_hash, weg, erstellt_von_user)
           values (${id}, ${ich.adrnr}, ${b.name || ich.name}, ${stimme}, ${k}, ${u.text_hash}, ${weg}, ${ich.userId})`;
  if (k) await systemEintrag(tx, Number(u.thema_id), `${b.name} zum Umlauf „${u.titel}“ (${UMLAUF_STIMME_TEXT[stimme]}): ${k}`, { name: b.name, userId: ich.userId });
  const abschluss = await pruefen(tx, id, heute, { name: b.name, userId: ich.userId });
  return {
    text: abschluss ? `Danke – Ihre Stimme „${UMLAUF_STIMME_TEXT[stimme]}“ ist gezählt. ${abschluss.text}` : `Danke – Ihre Stimme „${UMLAUF_STIMME_TEXT[stimme]}“ ist gezählt.`,
    abschluss,
  };
}

/** Stand auswerten und – wenn entschieden – abschließen; null = läuft weiter */
export async function pruefen(tx: Db, id: number, heute: string, wer: Wer): Promise<Abschluss | null> {
  const u = await umlaufFuerAenderung(tx, id);
  if (u.status !== 'OFFEN') return null;
  const stimmen = (await stimmenLesen(tx, [id])).get(id) ?? [];
  const z = zaehlen(u.berechtigte as Berechtigter[], stimmen);
  const a = auswerten(u.regel as UmlaufRegel, z, fristVorbei(u.frist_t as string, heute));
  if (a.status === 'OFFEN') return null;
  return abschliessen(tx, u, a, z, wer, heute);
}

async function abschliessen(tx: Db, u: Record<string, unknown>, a: Auswertung, z: Zaehlung, wer: Wer, heute: string): Promise<Abschluss> {
  const id = Number(u.id), themaId = Number(u.thema_id);
  let nr: { jahr: number; lfd: number } | null = null;
  if (a.status === 'ANGENOMMEN') {
    const jahr = Number(heute.slice(0, 4));
    nr = { jahr, lfd: await naechsteBeschlussNr(tx, jahr) };
  }
  await tx`update tco.vs_umlauf set status = ${a.status}, ergebnis_text = ${a.text}, ja = ${z.zustimmung}, nein = ${z.ablehnung}, enthaltung = ${z.enthaltung},
                                    nr_jahr = ${nr?.jahr ?? null}, nr_lfd = ${nr?.lfd ?? null}, abgeschlossen_am = now(), abgeschlossen_von = ${wer.name},
                                    geaendert_am = now(), geaendert_von = ${wer.name} where id = ${id}`;
  const nrText = nr ? beschlussNr(nr.jahr, nr.lfd) : null;
  if (a.status === 'ANGENOMMEN') {
    if (u.folge_titel && u.folge_adrnr) {
      const sid = await schrittAnlegen(tx, themaId, { titel: u.folge_titel as string, adrnr: u.folge_adrnr as string, faellig: (u.folge_faellig as string) ?? null,
        beschreibung: `Umsetzung des Umlaufbeschlusses ${nrText}: ${u.text as string}` }, { name: wer.name, userId: wer.userId, alle: true }, heute);
      await tx`update tco.vs_umlauf set folge_schritt_id = ${sid} where id = ${id}`;
    }
    await systemEintrag(tx, themaId, `Umlaufbeschluss ${nrText} „${u.titel as string}“ angenommen – ${a.text}`, wer);
    // Thema ist entschieden: abgeschlossen (eine Folgeaufgabe bleibt abzuhaken, siehe statusSetzen in schritte.ts)
    await tx`update tco.vs_themen set abgeschlossen_am = now(), abgeschlossen_von = ${wer.name}, abschluss_grund = ${`Umlaufbeschluss ${nrText}`},
                                      geaendert_am = now(), geaendert_von = ${wer.name} where id = ${themaId} and abgeschlossen_am is null`;
  } else {
    await systemEintrag(tx, themaId, `Umlaufbeschluss „${u.titel as string}“: ${UMLAUF_STATUS_TEXT[a.status]} – ${a.text} Das Thema bleibt im Parkplatz.`, wer);
    // in die nächste Sitzung: Zeitraum ab heute, mindestens 60 Tage; „In Sitzung besprechen“ mit hoher Priorität
    await tx`update tco.vs_themen set von = least(von, ${heute}::date), bis = greatest(bis, ${addTage(heute, 60)}::date),
                                      prioritaet = case when ${a.status === 'SITZUNG'} then 1 else prioritaet end, geaendert_am = now(), geaendert_von = ${wer.name}
              where id = ${themaId}`;
  }
  // gleich ins Protokoll der nächsten geplanten Vorstandssitzung, sonst beim Anlegen der nächsten (Tagesordnung vorschlagen)
  const s = await naechsteSitzung(tx, heute);
  if (s) await umlaeufeUebertragen(tx, s, wer.name);
  return { id, status: a.status, text: nrText ? `Der Umlauf ist abgeschlossen: ${UMLAUF_STATUS_TEXT[a.status]} als ${nrText}.` : `Der Umlauf ist abgeschlossen: ${UMLAUF_STATUS_TEXT[a.status]}.`, sitzung_id: s };
}

/** Umläufe, deren Frist abgelaufen ist (Job) */
export async function abgelaufene(db: Db, heute: string): Promise<number[]> {
  return (await db`select id from tco.vs_umlauf where status = 'OFFEN' and frist < ${heute}::date order by frist, id`).map((r) => Number(r.id));
}
/** Umläufe am letzten Tag der Frist, an die noch nicht erinnert wurde (Job) */
export async function erinnerungFaellig(db: Db, heute: string): Promise<number[]> {
  return (await db`select id from tco.vs_umlauf where status = 'OFFEN' and frist = ${heute}::date and erinnert_am is null order by id`).map((r) => Number(r.id));
}

// ---------------------------------------------------------------- Übertrag ins Protokoll

/** nächste geplante bzw. laufende Vorstandssitzung ab heute (ohne Generalversammlung) */
export async function naechsteSitzung(db: Db, heute: string): Promise<number | null> {
  const [s] = await db`
    select s.id from tco.vs_sitzungen s left join tco.kal_events e on e.id = s.event_id
     where s.reihe = 'VS' and s.status in ('GEPLANT', 'LAEUFT') and coalesce((e.beginn at time zone 'Europe/Berlin')::date, s.datum) >= ${heute}::date
     order by coalesce((e.beginn at time zone 'Europe/Berlin')::date, s.datum), s.id limit 1`;
  return s ? Number(s.id) : null;
}

/** abgeschlossene Umläufe, die noch in kein Protokoll übertragen sind (zurückgezogene nicht) */
export async function offeneUebertraege(db: Db): Promise<number[]> {
  return (await db`select id from tco.vs_umlauf where status not in ('OFFEN', 'ZURUECKGEZOGEN') and sitzung_id is null order by abgeschlossen_am, id`).map((r) => Number(r.id));
}

/**
 * Abgeschlossene Umläufe in das Protokoll einer Sitzung übertragen: TOP „Umlaufbeschlüsse seit der letzten Sitzung“ (nach der
 * Genehmigung des letzten Protokolls bzw. nach dem ersten Punkt) mit je einer Zeile im Text; angenommene als Beschluss mit
 * ihrer Nummer und den Stimmen, die übrigen als Info. Ergebnis: Anzahl.
 */
export async function umlaeufeUebertragen(tx: Db, sitzungId: number, wer: string): Promise<number> {
  const s = await sitzungFuerAenderung(tx, sitzungId);
  const [k] = await tx`select reihe from tco.vs_sitzungen where id = ${sitzungId}`;
  if (k.reihe !== 'VS') throw new BusinessError('Umlaufbeschlüsse gehören in das Protokoll einer Vorstandssitzung, nicht der Generalversammlung.');
  const ids = await offeneUebertraege(tx);
  if (!ids.length) return 0;
  const l = await umlaeufeLesen(tx, { ids }, { heute: heute() });
  // TOP suchen oder anlegen
  let [top] = await tx`select id, text from tco.vs_tops where sitzung_id = ${sitzungId} and titel = ${UMLAUF_TOP} limit 1`;
  if (!top) {
    const tops = await tx`select id, pos, titel from tco.vs_tops where sitzung_id = ${sitzungId} order by pos, id`;
    const nach = tops.find((t) => /^genehmigung des protokolls/i.test(String(t.titel))) ?? tops[0];
    const pos = nach ? Number(nach.pos) + 1 : 0;
    await tx`update tco.vs_tops set pos = pos + 1 where sitzung_id = ${sitzungId} and pos >= ${pos}`;
    [top] = await tx`insert into tco.vs_tops (sitzung_id, pos, titel, verantwortlich, text) values (${sitzungId}, ${pos}, ${UMLAUF_TOP}, null, null) returning id, text`;
  }
  const topId = Number(top.id);
  const zeilen: string[] = [];
  for (const u of l) {
    const [p] = await tx`select coalesce(max(pos), -1) + 1 as p from tco.vs_eintraege where top_id = ${topId}`;
    const [jahrLfd] = await tx`select nr_jahr, nr_lfd from tco.vs_umlauf where id = ${u.id}`;
    const [e] = u.status === 'ANGENOMMEN'
      ? await tx`insert into tco.vs_eintraege (top_id, pos, art, text, nr_jahr, nr_lfd, ja, nein, enthaltung, ergebnis, erstellt_von)
                 values (${topId}, ${Number(p.p)}, 'BESCHLUSS', ${u.text}, ${jahrLfd.nr_jahr}, ${jahrLfd.nr_lfd}, ${u.zaehlung.zustimmung}, ${u.zaehlung.ablehnung},
                         ${u.zaehlung.enthaltung}, 'ANGENOMMEN', ${wer}) returning id`
      : await tx`insert into tco.vs_eintraege (top_id, pos, art, text, erstellt_von)
                 values (${topId}, ${Number(p.p)}, 'INFO', ${`Umlauf „${u.titel}“: ${u.status_text}. ${u.ergebnis_text ?? ''} Das Thema liegt im Themenparkplatz.`.trim()}, ${wer}) returning id`;
    await tx`update tco.vs_umlauf set sitzung_id = ${sitzungId}, eintrag_id = ${e.id}, geaendert_am = now(), geaendert_von = ${wer} where id = ${u.id}`;
    zeilen.push(protokollZeile({
      nr: u.nr, titel: u.titel, status: u.status, start: u.erstellt_am.slice(0, 10), ende: (u.abgeschlossen_am ?? u.erstellt_am).slice(0, 10), regel: u.regel,
      ergebnis_text: u.ergebnis_text, stimmen: u.personen.filter((x) => x.stimme).map((x) => ({ name: x.name, stimme: x.stimme!, am: x.am! })), paperless_id: u.paperless_id,
    }));
  }
  const text = [leer(top.text as string), ...zeilen].filter(Boolean).join('\n\n');
  await tx`update tco.vs_tops set text = ${text} where id = ${topId}`;
  await beruehren(tx, s.id, wer);
  return l.length;
}

// ---------------------------------------------------------------- Generalversammlung

/** Stand der Liste für eine ordentliche GV: Zeitraum, erwarteter Block und ob der Punkt ihn schon so enthält */
export async function gvUmlaufStand(db: Db, sitzungId: number) {
  const [s] = await db`select art, datum::text as datum from tco.vs_sitzungen where id = ${sitzungId}`;
  if (!s || s.art !== 'GV') return null;
  const [vor] = await db`select max(datum)::text as d from tco.vs_sitzungen where art = 'GV' and id <> ${sitzungId} and datum < ${s.datum}::date`;
  const z = gvUmlaufZeitraum(s.datum as string, (vor?.d as string) ?? null);
  const rows = await db`
    select u.titel, u.nr_jahr, u.nr_lfd, (u.abgeschlossen_am at time zone 'Europe/Berlin')::date::text as ende, x.jahr as s_jahr, x.lfd as s_lfd
      from tco.vs_umlauf u left join tco.vs_sitzungen x on x.id = u.sitzung_id
     where u.status = 'ANGENOMMEN' and (u.abgeschlossen_am at time zone 'Europe/Berlin')::date between ${z.von}::date and ${z.bis}::date
     order by u.abgeschlossen_am, u.id`;
  const l = rows.map((r) => ({
    nr: beschlussNr(Number(r.nr_jahr), Number(r.nr_lfd)), titel: r.titel as string, ende: r.ende as string,
    sitzung: r.s_jahr == null ? null : sitzungNr(Number(r.s_jahr), Number(r.s_lfd)),
  }));
  const block = gvUmlaufBlock(z, l);
  const [top] = await db`select id, text from tco.vs_tops where sitzung_id = ${sitzungId} and titel = ${UMLAUF_GV_TOP} limit 1`;
  return { zeitraum: z, anzahl: l.length, block, top_id: top ? Number(top.id) : null, aktuell: !!top && String(top.text ?? '').includes(block) };
}

/**
 * Ordentliche GV: Punkt „Umlaufbeschlüsse des Vorstands seit der letzten Generalversammlung“ nach dem Bericht des Präsidenten
 * anlegen bzw. seine Liste erneuern (eigener Block im Text, übriger Text bleibt). Optional: nur auf Knopfdruck in der GV
 * (Torsten 12.12.2026 – Umlaufbeschlüsse sind vor allem für die nächste Vorstandssitzung wichtig).
 */
export async function umlaeufeFuerGv(tx: Db, sitzungId: number, wer: string): Promise<number> {
  const st = await gvUmlaufStand(tx, sitzungId);
  if (!st) throw new BusinessError('Die Liste der Umlaufbeschlüsse gibt es nur für die ordentliche Generalversammlung.');
  const s = await sitzungFuerAenderung(tx, sitzungId);
  let topId = st.top_id;
  let text: string | null = null;
  if (topId == null) {
    const tops = await tx`select id, pos, titel from tco.vs_tops where sitzung_id = ${sitzungId} order by pos, id`;
    const nach = tops.find((t) => /^bericht des pr(ä|ae)sident/i.test(String(t.titel))) ?? tops[0];
    const pos = nach ? Number(nach.pos) + 1 : 0;
    await tx`update tco.vs_tops set pos = pos + 1 where sitzung_id = ${sitzungId} and pos >= ${pos}`;
    const [t] = await tx`insert into tco.vs_tops (sitzung_id, pos, titel, verantwortlich) values (${sitzungId}, ${pos}, ${UMLAUF_GV_TOP}, 'Präsident') returning id`;
    topId = Number(t.id);
  } else {
    const [t] = await tx`select text from tco.vs_tops where id = ${topId}`;
    text = (t?.text as string) ?? null;
  }
  await tx`update tco.vs_tops set text = ${gvUmlaufEinsetzen(text, st.block)} where id = ${topId}`;
  await beruehren(tx, s.id, wer);
  return st.anzahl;
}

// ---------------------------------------------------------------- Meine Aufgaben, Arbeitsvorrat

/** Arbeitsvorrat: laufende Umläufe, bei denen das Mitglied noch nicht abgestimmt hat; für die Pflege: Übertrag ausstehend */
export async function aufgaben(db: Db, o: { adrnr: string | null; pflege: boolean; heute: string }): Promise<Aufgabe[]> {
  const out: Aufgabe[] = [];
  if (o.adrnr) {
    const offen = (await umlaeufeLesen(db, { status: 'OFFEN' }, { adrnr: o.adrnr, heute: o.heute })).filter((u) => u.darf_abstimmen && !u.meine);
    for (const u of offen) {
      out.push({
        key: `VS_UMLAUF:${u.id}`, bereich: 'Meine Aufgaben', icon: 'approvals', state: u.frist <= addTage(o.heute, 1) ? 'Negative' : 'Critical',
        titel: `Abstimmen: ${u.titel.length > 70 ? `${u.titel.slice(0, 69)}…` : u.titel}`,
        text: `Umlaufbeschluss von ${u.antragsteller} · Frist ${dat(u.frist)} · ${u.zaehlung.abgegeben} von ${u.zaehlung.berechtigt} haben abgestimmt`,
        datum: u.frist, pfad: umlaufPfad(u.id),
      });
    }
  }
  if (o.pflege) {
    const n = (await offeneUebertraege(db)).length;
    if (n) {
      out.push({
        key: 'VS_UMLAUF_UEBERTRAG', bereich: 'Vorstand', icon: 'move', state: 'Information',
        titel: `${n} Umlaufbeschl${n === 1 ? 'uss' : 'üsse'} noch nicht im Protokoll`,
        text: 'Kommt mit der nächsten Vorstandssitzung automatisch in die Tagesordnung – oder in einer geplanten Sitzung „Umlaufbeschlüsse übernehmen“.',
        datum: o.heute, pfad: '/tco/vorstand?tab=umlauf',
      });
    }
  }
  return out;
}
