/**
 * Projekt aus einem Thema anlegen (Rückmeldung Torsten 14.12.2026): aus dem Thema im Vorstand entsteht ein Projekt
 * (Status Idee) – Bezeichnung und Beschreibung aus dem Thema, Verantwortlich = Einreicher (wenn Vorstand), Laufzeit von heute
 * bis zum spätesten Termin (Thema „spätestens bis“, Fälligkeiten der Aufgaben).
 *
 * Die Aufgaben des Themas werden Vorgänge des Projekts – es gibt nur einen Datensatz (Issue 692, vorgaenge.ts): sie bekommen
 * das Projekt und eine Reihenfolge. Die Anlagen bleiben am Thema (tco.vs_themen_anlagen); das Projekt zeigt sie über
 * projektDokumente als Referenz mit Herkunft „Thema …“ an. Gelöst wird die Verbindung wie bisher über das Feld Projekt am Thema.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { projektSichern, verantwortlicheLesen } from '../haushalt/projekte.js';
import { themaProjektSetzen } from '../vorstand/projekt.js';
import { themaFuerAenderung } from '../vorstand/themen.js';

export interface Wer { name: string; userId: string | null; alle: boolean }

export async function projektAusThema(tx: Db, themaId: number, o: { heute: string; wer: Wer; darfGenehmigen: boolean; bezeichnung?: string | null }):
  Promise<{ projekt_id: number; vorgaenge: number; anlagen: number }> {
  const t = await themaFuerAenderung(tx, themaId, o.wer);
  if (t.projekt_id != null) throw new BusinessError('Das Thema gehört schon zu einem Projekt – dort weiterplanen oder erst das Projekt am Thema lösen.');
  if (t.nur_projekt) throw new BusinessError('Das ist das interne Thema eines Projekts.');
  const [s] = await tx`select max(faellig)::text as faellig, count(*)::int as n from tco.vs_schritte where thema_id = ${themaId} and projekt_id is null`;
  const bis = [String(t.bis ?? '').slice(0, 10), s.faellig ?? '', o.heute].filter(Boolean).sort().at(-1)!;
  const einreicher = (t.einreicher as string | null)?.trim() || null;
  const verantwortlich = einreicher && (await verantwortlicheLesen(tx)).some((v) => v.name === einreicher) ? einreicher : null;
  const titel = String(t.titel).trim().slice(0, 120);
  const projektId = await projektSichern(tx, {
    bezeichnung: o.bezeichnung?.trim() || titel, beschreibung: (t.beschreibung as string | null) ?? null, verantwortlich,
    beginn: o.heute, ende: bis, positionen: [],
  }, o.wer.name, o.darfGenehmigen);
  // Aufgaben → Vorgänge: themaProjektSetzen nimmt die Aufgaben ohne Projekt mit
  await themaProjektSetzen(tx, themaId, projektId, o.wer);
  await tx`
    update tco.vs_schritte s set projekt_pos = x.pos
      from (select id, row_number() over (order by pos nulls last, faellig nulls last, id)::int as pos from tco.vs_schritte where thema_id = ${themaId} and projekt_id = ${projektId}) x
     where s.id = x.id and s.projekt_pos is null`;
  const [a] = await tx`select count(*)::int as n from tco.vs_themen_anlagen where thema_id = ${themaId}`;
  return { projekt_id: projektId, vorgaenge: Number(s.n), anlagen: Number(a.n) };
}
