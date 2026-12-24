/**
 * Vorgänge eines Projekts = Aufgaben (tco.vs_schritte) mit diesem Projekt (Issue 692, Stufe 2). Es gibt nur einen
 * Datensatz: Was in der Projektplanung als Vorgang angelegt wird, ist eine Aufgabe (Meine Aufgaben, Erinnerungen,
 * Verlauf, Dateien); eine Aufgabe aus einem Tagesordnungspunkt mit diesem Projekt ist ein Vorgang im Projekt.
 *
 * Neue Vorgänge liegen am Projektthema (vs_themen.nur_projekt, eins je Projekt, nicht im Themenparkplatz). Aufgaben aus
 * Sitzungen bleiben an ihrem Thema. Entfernen im Projekt: am Projektthema löschen (geht nicht mehr, wenn schon Verlauf,
 * Dateien oder eine Benachrichtigung dran hängen – dann „entfällt“), an einem Sitzungsthema nur vom Projekt lösen.
 * Status und Fortschritt sind gekoppelt: 100 % = erledigt, mehr als 0 % = in Arbeit.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import { heute } from '../format.js';
import type { Db } from '../verein.js';
import { schrittAendern, schrittAnlegen, statusSetzen, type Zugriff } from '../vorstand/schritte.js';
import type { SchrittStatus } from '../vorstand/schritte-regeln.js';

export interface VorgangEingabe {
  key: string; bezeichnung: string; beginn?: string | null; dauer: number; fertig: number;
  /** Mitglied (Live-Suche) – sonst Name als Freitext (extern); leer = bisheriger bzw. Projektverantwortlicher */
  adrnr?: string | null; verantwortlich?: string | null;
  /** Beschreibung des Vorgangs */
  notiz?: string | null;
  /** „spätestens am“ = Fälligkeit der Aufgabe */
  faellig?: string | null;
  vorgaenger: { key: string; abstand: number }[];
}

export interface VorgangZeile {
  id: number; pos: number | null; titel: string; beschreibung: string | null; beginn: string | null; dauer: number | null; fertig: number;
  faellig: string | null; status: SchrittStatus; adrnr: string | null; verantwortlich: string; art: string;
  thema: { id: number; titel: string; nur_projekt: boolean; top_id: number | null };
}

const leer = (s: string | null | undefined) => (s && s.trim() ? s.trim() : null);
const offen = (s: SchrittStatus) => s === 'OFFEN' || s === 'IN_ARBEIT';

/** Dauer einer noch nicht geplanten Aufgabe: mit Termin ein Meilenstein, sonst ein Tag */
export const vorgabeDauer = (faellig: string | null) => (faellig ? 0 : 1);

/** Projektthema des Projekts – wird beim ersten Vorgang angelegt */
export async function projektThema(tx: Db, projektId: number, wer: { name: string; userId: string | null }): Promise<number> {
  const [t] = await tx`select id from tco.vs_themen where projekt_id = ${projektId} and nur_projekt`;
  if (t) return Number(t.id);
  const [p] = await tx`select bezeichnung, verantwortlich, beginn::text as beginn, ende::text as ende from tco.hh_projekt where id = ${projektId}`;
  if (!p) throw new BusinessError(`Projekt ${projektId} nicht gefunden.`, 404);
  const bis = String(p.ende) >= String(p.beginn) ? p.ende : p.beginn;
  const [n] = await tx`
    insert into tco.vs_themen (titel, prioritaet, einreicher, einreicher_user, von, bis, projekt_id, nur_projekt, erstellt_von, geaendert_von)
    values (${`Projekt: ${p.bezeichnung}`.slice(0, 200)}, 2, ${leer(p.verantwortlich as string | null) ?? wer.name}, ${wer.userId}, ${p.beginn}, ${bis},
            ${projektId}, true, ${wer.name}, ${wer.name})
    returning id`;
  return Number(n.id);
}

export async function vorgaengeLesen(db: Db, projektId: number): Promise<{ zeilen: VorgangZeile[]; vor: { schritt_id: number; vorgaenger_id: number; abstand: number }[] }> {
  const r = await db`
    select s.id, s.projekt_pos, s.titel, s.beschreibung, s.beginn::text as beginn, s.dauer, s.fertig, s.faellig::text as faellig, s.status, s.adrnr,
           s.verantwortlich, s.art, th.id as th_id, th.titel as th_titel, th.nur_projekt, th.top_id
      from tco.vs_schritte s join tco.vs_themen th on th.id = s.thema_id
     where s.projekt_id = ${projektId}
     order by s.projekt_pos nulls last, s.faellig nulls last, s.id`;
  const ids = r.map((x) => Number(x.id));
  const vor = ids.length ? await db`select schritt_id, vorgaenger_id, abstand from tco.vs_schritte_vor where schritt_id = any(${ids}) and vorgaenger_id = any(${ids}) order by vorgaenger_id` : [];
  return {
    zeilen: r.map((x) => {
      const status = x.status as SchrittStatus;
      return {
        id: Number(x.id), pos: x.projekt_pos == null ? null : Number(x.projekt_pos), titel: x.titel as string, beschreibung: (x.beschreibung as string) ?? null,
        beginn: (x.beginn as string) ?? null, dauer: x.dauer == null ? null : Number(x.dauer), fertig: offen(status) ? Math.min(Number(x.fertig), 99) : 100,
        faellig: (x.faellig as string) ?? null, status, adrnr: (x.adrnr as string) ?? null, verantwortlich: x.verantwortlich as string, art: x.art as string,
        thema: { id: Number(x.th_id), titel: x.th_titel as string, nur_projekt: !!x.nur_projekt, top_id: x.top_id == null ? null : Number(x.top_id) },
      };
    }),
    vor: vor.map((v) => ({ schritt_id: Number(v.schritt_id), vorgaenger_id: Number(v.vorgaenger_id), abstand: Number(v.abstand) })),
  };
}

/** Status aus dem Fortschritt (entfällt bleibt) */
function zielStatus(ist: SchrittStatus, fertig: number): SchrittStatus | null {
  if (ist === 'ENTFAELLT') return null;
  if (fertig >= 100) return ist === 'ERLEDIGT' ? null : 'ERLEDIGT';
  if (ist === 'ERLEDIGT') return fertig > 0 ? 'IN_ARBEIT' : 'OFFEN';
  if (fertig > 0 && ist === 'OFFEN') return 'IN_ARBEIT';
  return null;
}

/**
 * Vorgänge des Projekts als Ganzes sichern (Reihenfolge = Nummer). Rückgabe: key → Aufgaben-ID für Vorgänger, Arbeit und
 * Material. Wer planen darf (tco.projekte:edit), darf die Vorgänge ändern – auch an Themen aus Sitzungen.
 */
export async function vorgaengeSichern(tx: Db, projektId: number, eingaben: VorgangEingabe[], wer: { name: string; userId: string | null },
  loesen: number[] = []): Promise<Map<string, number>> {
  const z: Zugriff = { name: wer.name, userId: wer.userId, alle: true };
  const h = heute();
  const [p] = await tx`select verantwortlich from tco.hh_projekt where id = ${projektId}`;
  const alt = new Map((await tx`
    select s.id, s.titel, s.beschreibung, s.faellig::text as faellig, s.status, s.adrnr, s.verantwortlich, s.art, s.fertig, s.dauer, s.benachrichtigt_am, th.nur_projekt,
           (select count(*) from tco.vs_anmerkungen a where a.schritt_id = s.id)::int as notizen,
           (select count(*) from tco.vs_themen_anlagen a where a.schritt_id = s.id)::int as anlagen
      from tco.vs_schritte s join tco.vs_themen th on th.id = s.thema_id
     where s.projekt_id = ${projektId} for update of s`).map((r) => [Number(r.id), r]));
  const bleibt = new Set(eingaben.map((v) => Number(v.key)).filter((n) => alt.has(n)));

  // entfernt: am Projektthema löschen (oder „entfällt“). Aufgaben aus Sitzungsthemen nur, wenn ausdrücklich gelöst
  // (loesen) – so geht eine Aufgabe, die gerade in einer Sitzung dazukam, beim Sichern einer offenen Planung nicht verloren.
  const loesenSet = new Set(loesen);
  for (const [id, a] of alt) {
    if (bleibt.has(id)) continue;
    if (!a.nur_projekt && !loesenSet.has(id)) continue;
    await tx`update tco.hh_projekt_zeit set vorgang_id = null where vorgang_id = ${id}`;
    await tx`delete from tco.vs_schritte_vor where schritt_id = ${id} or vorgaenger_id = ${id}`;
    if (a.nur_projekt && !a.notizen && !a.anlagen && !a.benachrichtigt_am && a.status === 'OFFEN') {
      await tx`delete from tco.vs_schritte where id = ${id}`;
      continue;
    }
    if (a.nur_projekt && offen(a.status as SchrittStatus)) await statusSetzen(tx, id, 'ENTFAELLT', wer, 'PFLEGE');
    await tx`update tco.vs_schritte set projekt_id = null, projekt_pos = null where id = ${id}`;
  }
  await tx`delete from tco.vs_schritte_vor where schritt_id = any(${[...bleibt]}::int[])`;

  let thema: number | null = null;
  const ids = new Map<string, number>();
  for (const [i, v] of eingaben.entries()) {
    const a = alt.get(Number(v.key));
    const titel = v.bezeichnung.trim().slice(0, 200);
    const beschreibung = leer(v.notiz);
    const faellig = v.faellig || null;
    // Verantwortlicher: Mitglied, Freitext (extern) oder – leer – wie bisher bzw. der Projektverantwortliche
    const text = leer(v.verantwortlich);
    let person: { adrnr: string | null; extern: string | null };
    if (leer(v.adrnr)) person = { adrnr: leer(v.adrnr), extern: null };
    else if (a && (!text || (a.adrnr && text === a.verantwortlich && v.adrnr === undefined))) person = { adrnr: (a.adrnr as string) ?? null, extern: a.adrnr ? null : a.verantwortlich as string };
    else person = { adrnr: null, extern: text ?? leer(p?.verantwortlich as string | null) ?? wer.name };

    let id: number;
    if (a) {
      id = Number(a.id);
      const geaendert = titel !== a.titel || beschreibung !== (a.beschreibung ?? null) || faellig !== (a.faellig ?? null)
        || (person.adrnr ?? null) !== (a.adrnr ?? null) || (!person.adrnr && person.extern !== a.verantwortlich);
      if (geaendert) await schrittAendern(tx, id, { titel, beschreibung, faellig, ...person }, z, h);
    } else {
      thema ??= await projektThema(tx, projektId, wer);
      id = await schrittAnlegen(tx, thema, { titel, beschreibung, faellig, ...person, projekt_id: projektId }, z, h);
    }
    const ist = (a?.status as SchrittStatus | undefined) ?? 'OFFEN';
    const ziel = zielStatus(ist, v.fertig);
    if (ziel) await statusSetzen(tx, id, ziel, wer, 'PFLEGE');
    // noch nicht geplant (z. B. aus einer Sitzung): der angezeigte Vorgabewert wird nicht zur gespeicherten Dauer, sonst
    // verlöre der Meilenstein seinen Termin und spränge auf den Projektbeginn
    const dauer = a && a.dauer == null && v.dauer === vorgabeDauer(a.faellig as string | null) ? null : v.dauer;
    await tx`update tco.vs_schritte set projekt_pos = ${i + 1}, beginn = ${v.beginn || null}, dauer = ${dauer}, fertig = ${v.fertig} where id = ${id}`;
    ids.set(v.key, id);
  }
  for (const v of eingaben) {
    const gesehen = new Set<string>();
    for (const x of v.vorgaenger) {
      if (gesehen.has(x.key)) continue;
      gesehen.add(x.key);
      await tx`insert into tco.vs_schritte_vor (schritt_id, vorgaenger_id, abstand) values (${ids.get(v.key)!}, ${ids.get(x.key)!}, ${x.abstand})`;
    }
  }
  return ids;
}
