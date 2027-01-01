import type { Verein } from '../verein.js';
import { liste, paperless, type Db } from '../verein.js';
import type { Zuordnung } from '../../../../server/src/lib/paperless-mapping.js';

/** Paperless-Belege für FI (GET_UNASSIGNEDDOCUMENTS, UPDATE_CUSTOM_FIELDS) */

export interface OffenerBeleg {
  id: number;
  titel: string;
  korrespondent: string;
  datum: string | null;
  betrag: number | null;
}

function betragAus(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(String(v).replace(/^[A-Z]{3}/, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

export async function belegAus(v: Verein, d: Record<string, any>): Promise<OffenerBeleg> {
  const pl = paperless(v);
  return {
    id: d.id,
    titel: d.title ?? '',
    korrespondent: await pl.korrespondentName(d.correspondent),
    datum: (d.created_date ?? d.created ?? '').slice(0, 10) || null,
    betrag: betragAus(await pl.feldWert(d, v.fi_feld_betrag)),
  };
}

/** Nicht zugeordnete Belege als Paperless-Dokumente (mit Text): Typen aus den Einstellungen, Speicherpfad Buchhaltung, Feld „SAP“ leer */
export async function offeneDokumente(v: Verein): Promise<Record<string, any>[]> {
  const pl = paperless(v);
  const feld = await pl.feld(v.fi_feld_sap);
  if (!feld) throw new Error(`Custom Field „${v.fi_feld_sap}“ fehlt in Paperless`);
  const filter: Record<string, string> = {
    custom_field_query: JSON.stringify([feld.id, 'isnull', true]),
    ordering: '-created',
  };
  const typen = await pl.ids('document_types', liste(v.fi_beleg_typen));
  if (typen.length) filter.document_type__id__in = typen.join(',');
  const pfade = await pl.ids('storage_paths', liste(v.fi_beleg_pfad));
  if (pfade.length) filter.storage_path__id__in = pfade.join(',');
  return pl.dokumenteSuchen(filter);
}

export async function offeneBelege(v: Verein): Promise<OffenerBeleg[]> {
  const out: OffenerBeleg[] = [];
  for (const d of await offeneDokumente(v)) out.push(await belegAus(v, d));
  return out.sort((a, b) => a.korrespondent.localeCompare(b.korrespondent) || (b.datum ?? '').localeCompare(a.datum ?? ''));
}

export async function belegLesen(v: Verein, id: number): Promise<OffenerBeleg> {
  return belegAus(v, await paperless(v).dokument(id));
}

/**
 * Zuordnung an Paperless melden: Feld „Belegnummer“ = interne Nummer, Feld „SAP“ = true.
 * `nurWennLeer`: Belegnummer nur setzen, wenn noch keine eingetragen ist (Dauerbelege, Übernahme).
 * Liefert Warnungen statt sie zu verschlucken (E15).
 */
export async function zuordnungMelden(v: Verein, doks: number[], internenr: string, nurWennLeer = false): Promise<string[]> {
  const pl = paperless(v);
  const warn: string[] = [];
  for (const id of doks) {
    try {
      let felder: Record<string, string | number | null> = { [v.fi_feld_sap]: true as never };
      if (nurWennLeer) {
        const alt = await pl.feldWert(await pl.dokument(id), v.fi_feld_beleg);
        if (!alt) felder[v.fi_feld_beleg] = internenr;
      } else {
        felder = { [v.fi_feld_beleg]: internenr, ...felder };
      }
      warn.push(...(await pl.metadatenSetzen(id, { customFields: felder })).map((w) => `Beleg ${id}: ${w}`));
    } catch (e) {
      warn.push(`Paperless-Update für Beleg ${id} fehlgeschlagen: ${(e as Error).message}`);
    }
  }
  return warn;
}

/**
 * Dokumente, die nie auf eine Buchung warten (Kontoauszug, Kassensturz, Schlüsselbeleg): Feld „SAP“ schon bei der Ablage = true,
 * sonst stünden sie in Paperless dauerhaft unter „Nicht zugeordnete SAP Belege“. Für `ueberschreiben` von kontextAblegen/-Aktualisieren.
 */
export function sapErledigt(v: Verein): Partial<Zuordnung> {
  return v.fi_feld_sap ? { customFields: { [v.fi_feld_sap]: true as never } } : {};
}

/** „SAP“ = true an einem schon vorhandenen Dokument nachtragen (z. B. Auszug lag schon in Paperless) */
export async function sapErledigtSetzen(v: Verein, dok: number): Promise<string[]> {
  if (!v.fi_feld_sap) return [];
  try {
    return (await paperless(v).metadatenSetzen(dok, { customFields: { [v.fi_feld_sap]: true as never } })).map((w) => `Beleg ${dok}: ${w}`);
  } catch (e) {
    return [`Paperless-Update für Beleg ${dok} fehlgeschlagen: ${(e as Error).message}`];
  }
}

/** Gehört das Dokument zu einem Auszug, Kassensturz oder Schlüsselvorgang? Dann bleibt „SAP“ auch ohne Buchung gesetzt. */
export async function ohneBuchungErledigt(db: Db, dok: number): Promise<boolean> {
  const [r] = await db`select 1 as da where exists (select 1 from tco.bank_auszug where doc_id = ${dok})
                          or exists (select 1 from tco.fikassensturz where doc_id = ${dok})
                          or exists (select 1 from tco.schluessel_vorgang where doc_id = ${dok})`;
  return !!r;
}

/** Zuordnung aufgehoben: ist der Beleg keiner Buchung mehr zugeordnet, Felder in Paperless leeren (`sapBehalten`: nur die Belegnummer) */
export async function zuordnungLoesen(v: Verein, dok: number, sapBehalten = false): Promise<string[]> {
  try {
    return await paperless(v).metadatenSetzen(dok, { customFields: sapBehalten ? { [v.fi_feld_beleg]: null } : { [v.fi_feld_beleg]: null, [v.fi_feld_sap]: null } });
  } catch (e) {
    return [`Paperless-Update für Beleg ${dok} fehlgeschlagen: ${(e as Error).message}`];
  }
}

/**
 * Mehrere gebuchte Umsätze an Paperless melden. Hängt ein Dokument an mehreren Buchungen eines Laufs (Clubhausabrechnung), bleibt
 * dort die erste Belegnummer stehen.
 */
export async function belegeMelden(v: Verein, gebucht: { internenr: string; belege: number[] }[]): Promise<string[]> {
  const warn: string[] = [];
  const gemeldet = new Set<number>();
  for (const g of gebucht) {
    for (const schon of [false, true]) {
      const doks = g.belege.filter((d) => gemeldet.has(d) === schon);
      if (doks.length) warn.push(...(await zuordnungMelden(v, doks, g.internenr, schon)));
    }
    g.belege.forEach((d) => gemeldet.add(d));
  }
  return warn;
}
