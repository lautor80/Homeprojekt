/**
 * Aufgaben aus Checklisten (Issue 713) und jährliche Pflichttermine (Issue 688).
 *
 * Eine Aufgabe ist ein Schritt eines Themas (schritte.ts). Entsteht sie nur aus einer Checkliste – von Hand in der App
 * Checklisten („Als Aufgabe anlegen“) oder durch den Job –, liegt sie an einem **Checklistenthema** (vs_themen.nur_checkliste):
 * wie das Projektthema (projekte/vorgaenge.ts) steht es nicht im Themenparkplatz, trägt aber Verlauf und Dateien.
 *
 *  - Ein Punkt ohne Unterpunkte wird eine Aufgabe; bei einem Knoten werden seine Unterpunkte die Schritte der Aufgabe –
 *    der Knoten gibt dem Checklistenthema den Namen. Texte, Dokumente und Links gehen mit.
 *  - Für einen Termin der Checkliste (Bezug) gibt es ein Checklistenthema je Termin; je Punkt und Termin höchstens eine
 *    Aufgabe. Aufgabe und Haken in der Checkliste halten sich gegenseitig aktuell (statusSetzen bzw. hakenZurAufgabe).
 *  - „In den Themenparkplatz“ (themaEinblenden) macht aus dem Checklistenthema ein gewöhnliches Thema – es kann dann wie
 *    jedes Thema Tagesordnungspunkt einer Sitzung werden. Die Aufgaben bleiben, wo sie sind.
 *  - Der Job „tco.checklisten.aufgaben“ (aufgabenLauf) legt für jährliche Checklisten rechtzeitig den Termin des Jahres an
 *    und aus offenen Punkten Aufgaben, sobald die Fälligkeit näher rückt als die Frist der Checkliste (aufgaben_tage).
 */
import { BusinessError } from '../../../../server/src/errors.js';
import { withChange } from '../../../../server/src/db.js';
import { addTage, dat } from '../format.js';
import { DB, type Db } from '../verein.js';
import { faelligAm, jahresTermine, terminZuordnen } from '../checklisten/logik.js';
import { anlagenZurAufgabe } from '../checklisten/anlagen.js';
import { systemEintrag, type Wer } from './anmerkungen.js';
import { istOffen, type SchrittStatus } from './schritte-regeln.js';
import { schrittAnlegen, statusSetzen, themaFuerSchritte, vorlageUebernehmen, type SchrittEingabe, type Zugriff } from './schritte.js';

/** Punkte, die länger als so viele Tage überfällig sind, bekommen keine automatische Aufgabe mehr (kein Schwall beim Einschalten) */
export const ALT_TAGE = 30;
/** der Termin des Folgejahres entsteht so viele Tage vor der ersten Aufgabenanlage */
export const JAHR_VORLAUF = 14;

const leer = (s: string | null | undefined) => (s && s.trim() ? s.trim() : null);

interface BezugKurz { id: number; checkliste_id: number; titel: string; termin: string; abgesagt: boolean }
async function bezugLesen(tx: Db, id: number): Promise<BezugKurz | null> {
  const [b] = await tx`
    select b.id, b.checkliste_id, coalesce(e.titel, nullif(b.bezeichnung, ''), 'Termin') as titel,
           coalesce((e.beginn at time zone 'Europe/Berlin')::date, b.termin)::text as termin, coalesce(e.abgesagt, false) as abgesagt
      from tco.cl_bezuege b left join tco.kal_events e on e.id = b.event_id where b.id = ${id}`;
  return b ? { id: Number(b.id), checkliste_id: Number(b.checkliste_id), titel: b.titel as string, termin: b.termin as string, abgesagt: !!b.abgesagt } : null;
}

/**
 * Checklistenthema: je Termin (Bezug) eines – auch wenn es inzwischen im Themenparkplatz steht –, ohne Termin jedes Mal ein
 * neues. Rückgabe: Thema und ob es neu ist.
 */
async function checklistenThema(tx: Db, o: { checkliste: { id: number; titel: string; verantwortlich: string | null }; bezug: BezugKurz | null; titel: string; bis: string },
  wer: { name: string; userId: string | null }, heute: string): Promise<{ id: number; neu: boolean; abgeschlossen: boolean }> {
  if (o.bezug) {
    const [t] = await tx`select id, abgeschlossen_am, zusammengefuehrt_in from tco.vs_themen where cl_bezug_id = ${o.bezug.id} for update`;
    if (t) return { id: Number(t.id), neu: false, abgeschlossen: !!t.abgeschlossen_am || t.zusammengefuehrt_in != null };
  }
  const bis = o.bis >= heute ? o.bis : heute;
  const [n] = await tx`
    insert into tco.vs_themen (titel, beschreibung, prioritaet, einreicher, einreicher_user, von, bis, nur_checkliste, checkliste_id, cl_bezug_id, erstellt_von, geaendert_von, ressort_id)
    values (${o.titel.slice(0, 200)}, ${`Aus der Checkliste „${o.checkliste.titel}“${o.bezug ? ` für „${o.bezug.titel}“ am ${dat(o.bezug.termin)}` : ''}.`}, 2,
            ${wer.userId ? wer.name : (leer(o.checkliste.verantwortlich) ?? 'Vorstand')}, ${wer.userId}, ${heute}, ${bis}, true, ${o.checkliste.id}, ${o.bezug?.id ?? null}, ${wer.name}, ${wer.name},
            (select ressort_id from tco.cl_checklisten where id = ${o.checkliste.id}))
    returning id`;
  const id = Number(n.id);
  // Dokumente und Links der ganzen Checkliste stehen am Thema
  await anlagenZurAufgabe(tx, o.checkliste.id, null, id, null, wer.name);
  return { id, neu: true, abgeschlossen: false };
}

export interface AusPunkt {
  /** Punkt oder Knoten – oder ohne Punkt die ganze Checkliste (checkliste_id) */
  punkt_id?: number | null; checkliste_id?: number | null; bezug_id?: number | null; ziel?: string | null;
  /** eigener Name und Beschreibung der Aufgabe (Dialog „Neue Aufgabe“); ohne: Name des Punkts bzw. der Checkliste */
  titel?: string | null; beschreibung?: string | null;
  /** verantwortlich für Punkte, bei denen weder Punkt noch Checkliste jemanden nennen */
  ersatz_adrnr?: string | null;
}

/**
 * Aus einem Checklistenpunkt – oder der ganzen Checkliste – Aufgaben anlegen, die zu keinem Thema und keinem
 * Tagesordnungspunkt gehören: ein Punkt ohne Unterpunkte wird eine Aufgabe, bei einem Knoten bzw. der ganzen Checkliste
 * werden es die Unterpunkte (Schritte). Zieldatum: der Termin (Bezug), sonst `ziel` – nötig, sobald ein Punkt „x Tage
 * vorher“ fällig ist. Texte, Dokumente und Links gehen mit (vorlageUebernehmen).
 */
export async function aufgabenAusPunkt(tx: Db, e: AusPunkt, z: Zugriff, heute: string): Promise<{ thema_id: number; ids: number[]; titel: string }> {
  const [p] = e.punkt_id
    ? await tx`select s.id, s.titel, c.id as cid, c.titel as ctitel, c.verantwortlich
                 from tco.cl_schritte s join tco.cl_checklisten c on c.id = s.checkliste_id where s.id = ${e.punkt_id}`
    : await tx`select null::int as id, c.titel, c.id as cid, c.titel as ctitel, c.verantwortlich from tco.cl_checklisten c where c.id = ${e.checkliste_id ?? 0}`;
  if (!p) throw new BusinessError(e.punkt_id ? 'Den Checklistenpunkt gibt es nicht (mehr).' : 'Die Checkliste gibt es nicht (mehr).', 404);
  if (e.punkt_id && e.checkliste_id && Number(p.cid) !== e.checkliste_id) throw new BusinessError('Der Punkt gehört nicht zu dieser Checkliste.');
  const bezug = e.bezug_id ? await bezugLesen(tx, e.bezug_id) : null;
  if (e.bezug_id && (!bezug || bezug.checkliste_id !== Number(p.cid))) throw new BusinessError('Der Termin gehört nicht zu dieser Checkliste.');
  if (e.ziel && !/^\d{4}-\d{2}-\d{2}$/.test(e.ziel)) throw new BusinessError('Zieldatum im Format JJJJ-MM-TT.');
  const ziel = bezug?.termin ?? e.ziel ?? null;
  if (!ziel) {
    const [r] = await tx`
      with recursive baum as (
        select id from tco.cl_schritte where checkliste_id = ${Number(p.cid)} and (case when ${e.punkt_id ?? null}::int is null then parent_id is null else id = ${e.punkt_id ?? null}::int end)
        union all select s.id from tco.cl_schritte s join baum b on s.parent_id = b.id)
      select exists (select 1 from baum b join tco.cl_schritte s on s.id = b.id where s.tage_vor is not null) as relativ`;
    if (r.relativ) throw new BusinessError('Die Termine der Punkte beziehen sich auf einen Termin („x Tage vorher“) – bitte einen Termin der Checkliste wählen oder ein Zieldatum angeben.');
  }
  const c = { id: Number(p.cid), titel: p.ctitel as string, verantwortlich: (p.verantwortlich as string) ?? null };
  const titel = leer(e.titel) ?? (bezug ? `${c.titel} – ${bezug.titel}` : (p.titel as string));
  const thema = await checklistenThema(tx, { checkliste: c, bezug, titel, bis: ziel ?? heute }, z, heute);
  if (thema.abgeschlossen) throw new BusinessError('Das Thema zu diesem Termin ist abgeschlossen – bitte erst wieder öffnen (Vorstandssitzungen → Themenparkplatz).');
  if (thema.neu && leer(e.beschreibung)) await tx`update tco.vs_themen set beschreibung = ${leer(e.beschreibung)} || E'\n\n' || beschreibung where id = ${thema.id}`;
  const ids = await vorlageUebernehmen(tx, thema.id, c.id, ziel ?? heute, thema.neu ? { ...z, alle: true } : z, heute,
    { punkt_id: e.punkt_id ?? null, bezug_id: bezug?.id ?? null, ersatz_adrnr: e.ersatz_adrnr ?? null });
  return { thema_id: thema.id, ids, titel };
}

/**
 * Aufgabe ohne Thema: sie liegt an einem eigenen, nicht im Themenparkplatz sichtbaren Thema gleichen Namens (dasselbe
 * Kennzeichen nur_checkliste, aber ohne Checkliste) – so behält sie Verlauf, Dateien und Links wie jede Aufgabe und kann
 * später mit „In den Themenparkplatz aufnehmen“ zum Thema einer Sitzung werden. Anlegen darf, wer Themen einreichen darf.
 */
export async function freieAufgabe(tx: Db, e: SchrittEingabe, z: Zugriff, heute: string): Promise<{ thema_id: number; id: number }> {
  const titel = leer(e.titel);
  if (!titel) throw new BusinessError('Bitte die Aufgabe benennen.');
  if (e.faellig && !/^\d{4}-\d{2}-\d{2}$/.test(e.faellig)) throw new BusinessError('Termin im Format JJJJ-MM-TT.');
  const bis = e.faellig && e.faellig >= heute ? e.faellig : addTage(heute, 365);
  const [n] = await tx`
    insert into tco.vs_themen (titel, beschreibung, prioritaet, einreicher, einreicher_user, von, bis, nur_checkliste, erstellt_von, geaendert_von)
    values (${titel.slice(0, 200)}, 'Aufgabe ohne Thema.', 2, ${z.name}, ${z.userId}, ${heute}, ${bis}, true, ${z.name}, ${z.name})
    returning id`;
  const thema_id = Number(n.id);
  // das Thema gehört dem Anleger: schrittAnlegen prüft das Recht wie bei jedem eigenen Thema
  const id = await schrittAnlegen(tx, thema_id, { ...e, projekt_id: e.projekt_id ?? null }, z, heute);
  return { thema_id, id };
}

/** Checklistenthema in den Themenparkplatz aufnehmen: ab dann ein gewöhnliches Thema (kann Tagesordnungspunkt werden) */
export async function themaEinblenden(tx: Db, themaId: number, z: Zugriff) {
  await themaFuerSchritte(tx, themaId, z, { auchAbgeschlossen: true });
  const r = await tx`update tco.vs_themen set nur_checkliste = false, geaendert_am = now(), geaendert_von = ${z.name} where id = ${themaId} and nur_checkliste returning id`;
  if (!r.length) throw new BusinessError('Das Thema steht schon im Themenparkplatz.');
  await systemEintrag(tx, themaId, 'In den Themenparkplatz aufgenommen (vorher Aufgabe ohne Thema bzw. aus einer Checkliste)', z);
}

/**
 * Haken in der Checkliste gesetzt oder entfernt: die Aufgabe zu Punkt und Termin folgt (erledigt bzw. wieder offen).
 * Ohne Aufgabe, bei abgeschlossenem Thema oder „entfällt“ geschieht nichts.
 */
export async function hakenZurAufgabe(tx: Db, bezug: number, schritt: number, erledigt: boolean, wer: Wer): Promise<boolean> {
  const [v] = await tx`
    select v.id, v.status, th.abgeschlossen_am from tco.vs_schritte v join tco.vs_themen th on th.id = v.thema_id
     where v.cl_bezug_id = ${bezug} and v.cl_schritt_id = ${schritt}`;
  if (!v || v.abgeschlossen_am) return false;
  const status = v.status as SchrittStatus;
  if (erledigt && istOffen(status)) { await statusSetzen(tx, Number(v.id), 'ERLEDIGT', wer, 'PFLEGE'); return true; }
  if (!erledigt && status === 'ERLEDIGT') { await statusSetzen(tx, Number(v.id), 'OFFEN', wer, 'PFLEGE'); return true; }
  return false;
}

// ---------------------------------------------------------------- Job

export interface FaelligerPunkt { checkliste_id: number; checkliste: string; bezug_id: number; bezug: string; termin: string; schritt_id: number; titel: string; faellig: string }

/** Offene Punkte, für die heute eine Aufgabe anzulegen ist: Fälligkeit minus Frist erreicht, nicht älter als ALT_TAGE */
export async function aufgabenFaellig(db: Db, stichtag: string): Promise<FaelligerPunkt[]> {
  const rows = await db`
    select c.id as cid, c.titel as ctitel, c.aufgaben_tage, c.jaehrlich, b.id as bid, coalesce(e.titel, nullif(b.bezeichnung, ''), 'Termin') as btitel,
           coalesce((e.beginn at time zone 'Europe/Berlin')::date, b.termin)::text as termin, s.id as sid, s.titel, s.tage_vor, s.faellig::text as faellig
      from tco.cl_checklisten c
      join tco.cl_bezuege b on b.checkliste_id = c.id left join tco.kal_events e on e.id = b.event_id
      join tco.cl_schritte s on s.checkliste_id = c.id
     where c.aufgaben_tage is not null and not coalesce(e.abgesagt, false) and b.adrnr is null
       and not exists (select 1 from tco.cl_schritte u where u.parent_id = s.id)
       and not exists (select 1 from tco.cl_erledigt x where x.bezug_id = b.id and x.schritt_id = s.id)
       and not exists (select 1 from tco.vs_schritte v where v.cl_bezug_id = b.id and v.cl_schritt_id = s.id)
     order by b.id, s.id`;
  const l: FaelligerPunkt[] = [];
  for (const r of rows) {
    const f = faelligAm({ tage_vor: r.tage_vor == null ? null : Number(r.tage_vor), faellig: (r.faellig as string) ?? null }, r.termin as string, !!r.jaehrlich);
    if (!f || addTage(f, -Number(r.aufgaben_tage)) > stichtag || f < addTage(stichtag, -ALT_TAGE)) continue;
    l.push({ checkliste_id: Number(r.cid), checkliste: r.ctitel as string, bezug_id: Number(r.bid), bezug: r.btitel as string, termin: r.termin as string,
      schritt_id: Number(r.sid), titel: r.titel as string, faellig: f });
  }
  return l;
}

/** Jährliche Checklisten: fehlende Termine (Bezüge) des laufenden und – rechtzeitig – des nächsten Jahres anlegen */
export async function jahresTermineAnlegen(tx: Db, stichtag: string, wer: string): Promise<{ checkliste: string; termin: string }[]> {
  const neu: { checkliste: string; termin: string }[] = [];
  for (const c of await tx`select id, titel, jaehrlich, aufgaben_tage from tco.cl_checklisten where jaehrlich is not null order by id for update`) {
    const blaetter = await tx`
      select s.tage_vor, s.faellig::text as faellig from tco.cl_schritte s
       where s.checkliste_id = ${c.id} and not exists (select 1 from tco.cl_schritte u where u.parent_id = s.id)`;
    const termine = jahresTermine(c.jaehrlich as string, blaetter.map((s) => ({ tage_vor: s.tage_vor == null ? null : Number(s.tage_vor), faellig: (s.faellig as string) ?? null })),
      stichtag, Number(c.aufgaben_tage ?? 0) + JAHR_VORLAUF);
    for (const termin of termine) {
      const [da] = await tx`select 1 from tco.cl_bezuege where checkliste_id = ${c.id} and event_id is null and extract(year from termin) = ${Number(termin.slice(0, 4))}`;
      if (da) continue;
      await terminZuordnen(tx, Number(c.id), { termin, bezeichnung: `Jahr ${termin.slice(0, 4)}` }, wer);
      neu.push({ checkliste: c.titel as string, termin });
    }
  }
  return neu;
}

export interface AufgabenLauf { termine: number; aufgaben: number; ids: number[]; hinweise: string[] }

/** Lauf des Jobs: Jahrestermine anlegen, dann je Termin die fälligen Punkte als Aufgaben (eine Transaktion je Termin) */
export async function aufgabenLauf(von: { name: string; userId: string | null }, stichtag: string, log: (t: string, stufe?: 'info' | 'warnung') => void): Promise<AufgabenLauf> {
  const erg: AufgabenLauf = { termine: 0, aufgaben: 0, ids: [], hinweise: [] };
  const ctx = { userId: von.userId, username: von.name, action: 'CL_AUFGABEN' };
  for (const t of await withChange(ctx, (tx) => jahresTermineAnlegen(tx, stichtag, von.name))) {
    erg.termine++;
    log(`„${t.checkliste}“: Termin ${dat(t.termin)} für das Jahr ${t.termin.slice(0, 4)} angelegt.`);
  }
  const jeBezug = new Map<number, FaelligerPunkt[]>();
  for (const p of await aufgabenFaellig(DB, stichtag)) jeBezug.set(p.bezug_id, [...(jeBezug.get(p.bezug_id) ?? []), p]);
  const z: Zugriff = { name: von.name, userId: von.userId, alle: true };
  for (const [bezugId, punkte] of jeBezug) {
    const k = punkte[0];
    try {
      const ids = await withChange(ctx, async (tx) => {
        const [c] = await tx`select id, titel, verantwortlich from tco.cl_checklisten where id = ${k.checkliste_id}`;
        const bezug = await bezugLesen(tx, bezugId);
        if (!c || !bezug) return [];
        const thema = await checklistenThema(tx, { checkliste: { id: Number(c.id), titel: c.titel as string, verantwortlich: (c.verantwortlich as string) ?? null }, bezug,
          titel: `${c.titel} – ${bezug.titel}`, bis: bezug.termin }, { name: von.name, userId: null }, stichtag);
        if (thema.abgeschlossen) {
          erg.hinweise.push(`„${k.checkliste}“ (${k.bezug}): Das Thema ist abgeschlossen – ${punkte.length} fällige Punkte bleiben ohne Aufgabe.`);
          return [];
        }
        const neu = await vorlageUebernehmen(tx, thema.id, k.checkliste_id, bezug.termin, z, stichtag, { bezug_id: bezugId, nur: punkte.map((p) => p.schritt_id), still: true });
        await systemEintrag(tx, thema.id, `${neu.length} Aufgabe${neu.length === 1 ? '' : 'n'} automatisch aus der Checkliste „${c.titel}“ angelegt (${punkte.map((p) => `„${p.titel}“ bis ${dat(p.faellig)}`).join(', ').slice(0, 1500)})`, z);
        return neu;
      });
      erg.aufgaben += ids.length;
      erg.ids.push(...ids);
      if (ids.length) log(`„${k.checkliste}“ (${k.bezug}, ${dat(k.termin)}): ${ids.length} Aufgabe${ids.length === 1 ? '' : 'n'} angelegt – ${punkte.map((p) => p.titel).join(', ').slice(0, 500)}.`);
    } catch (e) {
      erg.hinweise.push(`„${k.checkliste}“ (${k.bezug}): ${(e as Error).message}`);
    }
  }
  for (const h of erg.hinweise) log(h, 'warnung');
  return erg;
}
