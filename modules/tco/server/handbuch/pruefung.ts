/**
 * Vereinshandbuch, Stufe H4 (Issue 715): Prüfung der Kapitel als Aufgabe.
 *
 * Ein Kapitel, das schon einmal geprüft wurde, wird nach seinem Prüfabstand (pruef_monate) wieder fällig. VORLAUF_TAGE vorher
 * legt der Job „tco.handbuch.pruefung“ eine Aufgabe „Handbuchkapitel … prüfen“ an – bei der Person, die das verantwortliche
 * Ressort gerade führt (bei Abwesenheit die Vertretung), ohne Ressort beim Ressort „Vorsitz“. Die Aufgabe ist eine gewöhnliche
 * Aufgabe ohne Thema (checklisten-aufgaben.ts → freieAufgabe): Meine Aufgaben, Benachrichtigung, Erinnerung und
 * Kapazitätsplanung gelten wie für jede andere. „Als geprüft vermerken“ im Handbuch hakt sie ab.
 *
 * Kapitel im Entwurf (noch nie geprüft, z. B. die Startkapitel) bekommen keine Aufgabe – sonst entstünden beim Einschalten
 * alle auf einmal. Je Prüfung höchstens eine Aufgabe (hb_kapitel.pruef_aufgabe_id).
 */
import { withChange } from '../../../../server/src/db.js';
import { addTage, dat } from '../format.js';
import { DB, type Db } from '../verein.js';
import { freieAufgabe } from '../vorstand/checklisten-aufgaben.js';
import { systemEintrag } from '../vorstand/anmerkungen.js';
import { ressortsLesen, type Ressort } from '../vorstand/ressorts.js';
import { istOffen, type SchrittStatus } from '../vorstand/schritte-regeln.js';
import { statusSetzen, type Zugriff } from '../vorstand/schritte.js';
import { TEILE } from './logik.js';

/** so viele Tage vor der nächsten Prüfung entsteht die Aufgabe */
export const VORLAUF_TAGE = 30;
/** Ersatz, wenn das Kapitel kein Ressort hat */
export const ERSATZ_RESSORT = 'Vorsitz';

export interface FaelligesKapitel { id: number; teil: number; titel: string; ressort_id: number | null; pruefen_bis: string }

/** Kapitel, für die heute eine Prüfaufgabe anzulegen ist */
export async function pruefungFaellig(db: Db, stichtag: string): Promise<FaelligesKapitel[]> {
  const rows = await db`
    select id, teil, titel, ressort_id, (geprueft_am + make_interval(months => pruef_monate))::date::text as bis
      from tco.hb_kapitel
     where not entwurf and geprueft_am is not null and pruef_aufgabe_id is null
       and (geprueft_am + make_interval(months => pruef_monate))::date <= ${addTage(stichtag, VORLAUF_TAGE)}::date
     order by teil, position, id`;
  return rows.map((r) => ({ id: Number(r.id), teil: Number(r.teil), titel: r.titel as string, ressort_id: r.ressort_id == null ? null : Number(r.ressort_id), pruefen_bis: r.bis as string }));
}

/** wer prüft: das Ressort des Kapitels, sonst „Vorsitz“ – jeweils die Person, die gerade handelt */
export function pruefer(k: Pick<FaelligesKapitel, 'ressort_id'>, ressorts: Ressort[]): { ressort: Ressort | null; adrnr: string | null } {
  const eigen = k.ressort_id ? ressorts.find((r) => r.id === k.ressort_id) ?? null : null;
  const ersatz = ressorts.find((r) => r.name.trim().toLowerCase() === ERSATZ_RESSORT.toLowerCase()) ?? null;
  if (eigen?.handelt_adrnr) return { ressort: eigen, adrnr: eigen.handelt_adrnr };
  if (ersatz?.handelt_adrnr) return { ressort: eigen ?? ersatz, adrnr: ersatz.handelt_adrnr };
  return { ressort: eigen ?? ersatz, adrnr: null };
}

export interface PruefLauf { aufgaben: number; ids: number[]; hinweise: string[] }

/** Lauf des Jobs: je fälligem Kapitel eine Aufgabe (eine Transaktion je Kapitel) */
export async function pruefAufgabenLauf(von: { name: string; userId: string | null }, stichtag: string, log: (t: string, stufe?: 'info' | 'warnung') => void): Promise<PruefLauf> {
  const erg: PruefLauf = { aufgaben: 0, ids: [], hinweise: [] };
  const faellig = await pruefungFaellig(DB, stichtag);
  if (!faellig.length) return erg;
  const ressorts = await ressortsLesen(DB, { stichtag });
  const z: Zugriff = { name: von.name, userId: von.userId, alle: true };
  const ctx = { userId: von.userId, username: von.name, action: 'HB_KAPITEL' };
  for (const k of faellig) {
    const p = pruefer(k, ressorts);
    if (!p.adrnr) {
      erg.hinweise.push(`„${k.titel}“: niemand zuständig – bitte dem Kapitel ein Ressort mit zuständiger Person geben oder das Ressort „${ERSATZ_RESSORT}“ besetzen.`);
      continue;
    }
    try {
      const id = await withChange(ctx, async (tx) => {
        const [frei] = await tx`select pruef_aufgabe_id from tco.hb_kapitel where id = ${k.id} for update`;
        if (!frei || frei.pruef_aufgabe_id != null) return null;
        const a = await freieAufgabe(tx, {
          titel: `Handbuchkapitel „${k.titel}“ prüfen`,
          beschreibung: `Das Kapitel „${k.titel}“ (Teil ${k.teil} ${TEILE[k.teil]}) im Vereinshandbuch ist bis ${dat(k.pruefen_bis)} zu prüfen: Stimmen Namen, Abläufe und Telefonnummern noch? `
            + 'Danach im Vereinshandbuch „Als geprüft vermerken“ – das hakt diese Aufgabe ab.',
          faellig: k.pruefen_bis < stichtag ? addTage(stichtag, 14) : k.pruefen_bis,
          adrnr: p.adrnr,
        }, z, stichtag);
        await tx`update tco.vs_themen set beschreibung = ${`Prüfung des Vereinshandbuchs, Kapitel „${k.titel}“.`}, ressort_id = ${p.ressort?.id ?? null} where id = ${a.thema_id}`;
        await tx`update tco.hb_kapitel set pruef_aufgabe_id = ${a.id} where id = ${k.id}`;
        return a.id;
      });
      if (id) {
        erg.aufgaben++;
        erg.ids.push(id);
        log(`„${k.titel}“: Prüfaufgabe bis ${dat(k.pruefen_bis)} angelegt${p.ressort ? ` (Ressort ${p.ressort.name})` : ''}.`);
      }
    } catch (e) {
      erg.hinweise.push(`„${k.titel}“: ${(e as Error).message}`);
    }
  }
  for (const h of erg.hinweise) log(h, 'warnung');
  return erg;
}

/** „Als geprüft vermerken“: offene Prüfaufgabe abhaken, Kapitel für die nächste Prüfung freigeben */
export async function pruefAufgabeErledigen(tx: Db, kapitelId: number, wer: { name: string; userId: string | null }): Promise<boolean> {
  const [k] = await tx`
    select k.titel, s.id, s.status, s.thema_id, th.abgeschlossen_am
      from tco.hb_kapitel k join tco.vs_schritte s on s.id = k.pruef_aufgabe_id join tco.vs_themen th on th.id = s.thema_id
     where k.id = ${kapitelId}`;
  await tx`update tco.hb_kapitel set pruef_aufgabe_id = null where id = ${kapitelId} and pruef_aufgabe_id is not null`;
  if (!k || k.abgeschlossen_am || !istOffen(k.status as SchrittStatus)) return false;
  await statusSetzen(tx, Number(k.id), 'ERLEDIGT', wer, 'PFLEGE');
  await systemEintrag(tx, Number(k.thema_id), `Kapitel „${k.titel}“ im Vereinshandbuch als geprüft vermerkt – Aufgabe erledigt`, wer, { schritt_id: Number(k.id) });
  return true;
}
