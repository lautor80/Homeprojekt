/**
 * Eine Art Aufgabe (Zusammenspiel Themen/Checklisten/Projekte, 14.12.2026): „+ Aufgabe“ am Tagesordnungspunkt legt neben
 * der Protokollzeile (tco.vs_eintraege, Art AUFGABE – sie bleibt für Protokoll, PDF und Unterschrift, wie sie ist) immer
 * auch die vollwertige Aufgabe am Thema des Punkts an (tco.vs_schritte.eintrag_id → Eintrag). Beide laufen mit:
 * Text, Verantwortlicher und Termin folgen der Protokollzeile, solange das Protokoll offen ist; „erledigt“ gilt in beide
 * Richtungen (Aufgabe → Zeile in schritte.ts statusSetzen). Ausnahme: Aufgaben mit Verantwortlich „Präsentation“ sind
 * Anweisungen für die Folie und bleiben reine Protokollzeilen.
 */
import type { Db } from '../verein.js';
import { istPraesentation } from '../praesentation/folie.js';
import { aufgabeErledigt, namensPersonen } from './logik.js';
import { schrittAendern, schrittAnlegen, schrittLoeschen, statusSetzen, themaFuerTop, type SchrittEingabe, type Zugriff } from './schritte.js';
import { aufgabeTitel, ersterName } from './schritte-regeln.js';

interface Zeile { id: number; top_id: number; art: string; text: string; verantwortlich: string | null; faellig: string | null; erledigt_am: unknown; schritt_id: number | null; schritt_status: string | null }

async function zeileLesen(tx: Db, eintragId: number): Promise<Zeile | null> {
  const [r] = await tx`
    select x.id, x.top_id, x.art, x.text, x.verantwortlich, x.faellig::text as faellig, x.erledigt_am, sc.id as schritt_id, sc.status as schritt_status
      from tco.vs_eintraege x left join tco.vs_schritte sc on sc.eintrag_id = x.id
     where x.id = ${eintragId} order by sc.id limit 1`;
  return r ? { ...(r as unknown as Zeile), id: Number(r.id), top_id: Number(r.top_id), schritt_id: r.schritt_id == null ? null : Number(r.schritt_id) } : null;
}

/** Eingabe der Aufgabe aus der Protokollzeile: erste genannte Person als Mitglied, sonst der Text als „extern“ */
async function eingabeAus(tx: Db, e: Zeile, z: Zugriff): Promise<SchrittEingabe> {
  const { titel, beschreibung } = aufgabeTitel(e.text);
  const name = ersterName(e.verantwortlich);
  const p = name ? (await namensPersonen(tx)).find((x) => `${x.vorname} ${x.nachname}`.toLowerCase() === name.toLowerCase()) : null;
  let adrnr = p?.adrnr ?? null;
  if (adrnr) {
    // ausgetretene Mitglieder (alte Vorstände) nicht als Mitglied zuordnen – sonst lehnt die Aufgabe ab
    const [m] = await tx`select 1 from tco.mitglieder where adrnr = ${adrnr} and (austritt is null or austritt >= current_date)`;
    if (!m) adrnr = null;
  }
  return { titel, beschreibung, faellig: e.faellig, adrnr, extern: adrnr ? null : (e.verantwortlich?.trim() || z.name) };
}

/**
 * Nach dem Anlegen oder Ändern einer Protokollzeile: Aufgabe am Thema anlegen bzw. nachziehen. Liefert die Aufgabe
 * (null: keine Aufgabenzeile, „Präsentation“ oder Thema abgeschlossen).
 */
export async function aufgabeZurZeile(tx: Db, eintragId: number, z: Zugriff, heute: string): Promise<number | null> {
  const e = await zeileLesen(tx, eintragId);
  if (!e || e.art !== 'AUFGABE') return null;
  if (istPraesentation(e.verantwortlich)) return e.schritt_id;
  const eingabe = await eingabeAus(tx, e, z);
  if (e.schritt_id) {
    if (e.schritt_status !== 'ENTFAELLT') {
      const [t] = await tx`select th.abgeschlossen_am from tco.vs_schritte sc join tco.vs_themen th on th.id = sc.thema_id where sc.id = ${e.schritt_id}`;
      if (!t?.abgeschlossen_am) await schrittAendern(tx, e.schritt_id, eingabe, z, heute);
    }
    return e.schritt_id;
  }
  const t = await themaFuerTop(tx, e.top_id, z);
  const [th] = await tx`select abgeschlossen_am from tco.vs_themen where id = ${t.thema_id}`;
  if (th?.abgeschlossen_am) return null;
  const id = await schrittAnlegen(tx, t.thema_id, eingabe, z, heute, { sitzung_id: t.sitzung_id, eintrag_id: eintragId });
  if (e.erledigt_am) await statusSetzen(tx, id, 'ERLEDIGT', z, 'PFLEGE');
  return id;
}

/** Vor dem Löschen einer Protokollzeile: die Aufgabe geht mit – gelöscht, oder „entfällt“, wenn schon etwas an ihr hängt */
export async function aufgabeZurZeileEntfernen(tx: Db, eintragId: number, z: Zugriff): Promise<void> {
  const e = await zeileLesen(tx, eintragId);
  if (!e || e.art !== 'AUFGABE' || !e.schritt_id) return;
  const [a] = await tx`select (select count(*) from tco.vs_anmerkungen where schritt_id = ${e.schritt_id})::int as notizen,
                              (select count(*) from tco.vs_themen_anlagen where schritt_id = ${e.schritt_id})::int as anlagen,
                              sc.benachrichtigt_am, th.abgeschlossen_am
                         from tco.vs_schritte sc join tco.vs_themen th on th.id = sc.thema_id where sc.id = ${e.schritt_id}`;
  // dieselbe Regel wie schrittLoeschen: unberührt = löschen, sonst bleibt die Aufgabe ohne Protokollzeile und entfällt
  if (!a.abgeschlossen_am && !Number(a.notizen) && !Number(a.anlagen) && e.schritt_status === 'OFFEN' && !a.benachrichtigt_am) {
    await schrittLoeschen(tx, e.schritt_id, z);
    return;
  }
  await tx`update tco.vs_schritte set eintrag_id = null where id = ${e.schritt_id}`;
  if (!a.abgeschlossen_am && (e.schritt_status === 'OFFEN' || e.schritt_status === 'IN_ARBEIT')) await statusSetzen(tx, e.schritt_id, 'ENTFAELLT', z, 'PFLEGE');
}

/** Abhaken an der Protokollzeile: mit Aufgabe über deren Status (zieht die Zeile mit), sonst nur die Zeile */
export async function zeileErledigt(tx: Db, eintragId: number, erledigt: boolean, z: Zugriff): Promise<void> {
  const e = await zeileLesen(tx, eintragId);
  const ziel = erledigt ? 'ERLEDIGT' : 'OFFEN';
  if (e?.art === 'AUFGABE' && e.schritt_id && e.schritt_status !== 'ENTFAELLT' && e.schritt_status !== ziel && (erledigt || e.schritt_status === 'ERLEDIGT')) {
    const [t] = await tx`select th.abgeschlossen_am from tco.vs_schritte sc join tco.vs_themen th on th.id = sc.thema_id where sc.id = ${e.schritt_id}`;
    if (!t?.abgeschlossen_am) { await statusSetzen(tx, e.schritt_id, ziel, z, 'PFLEGE'); return; }
  }
  await aufgabeErledigt(tx, eintragId, erledigt, z.name);
}

/**
 * Protokollzeilen ohne Aufgabe (ältere bzw. importierte Protokolle) in vollwertige Aufgaben übernehmen – eine (id) oder
 * alle offenen. Das Protokoll selbst bleibt unverändert, deshalb geht das auch bei freigegebenen Sitzungen. Bewusst von
 * Hand und nicht als Migration: sonst bekämen Verantwortliche uralter Zeilen plötzlich Aufgaben und Erinnerungen.
 */
export async function zeilenUebernehmen(tx: Db, id: number | null, z: Zugriff, heute: string): Promise<{ angelegt: number; ohne: number }> {
  const rows = await tx`
    select x.id from tco.vs_eintraege x
     where x.art = 'AUFGABE' and (${id}::int is null and x.erledigt_am is null or x.id = ${id}::int)
       and not exists (select 1 from tco.vs_schritte sc where sc.eintrag_id = x.id)
     order by x.id`;
  let angelegt = 0;
  for (const r of rows) if (await aufgabeZurZeile(tx, Number(r.id), z, heute)) angelegt++;
  return { angelegt, ohne: rows.length - angelegt };
}
