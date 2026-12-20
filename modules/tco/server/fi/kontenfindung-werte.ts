import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { condense } from '../format.js';

/**
 * Konten der Kontenfindung, die keine eigene Einstellung haben (Tabelle tco.fi_kontenfindung, Migration 234).
 * Gepflegt im Kapitel Einstellungen → Kontenfindung (fi/kontenfindung.ts). Ohne Eintrag gilt die Vorgabe.
 */
export type KfSchluessel = 'THEKE_KARTE' | 'SUMUP_GEBUEHR' | 'TEILNAHME';
export const KF_VORGABE: Record<KfSchluessel, string | null> = { THEKE_KARTE: '8005', SUMUP_GEBUEHR: '4970', TEILNAHME: null };

export async function kfKonto(db: Db, s: KfSchluessel): Promise<string | null> {
  const [r] = await db`select konto from tco.fi_kontenfindung where schluessel = ${s}`;
  return r ? (condense(r.konto ?? '') || null) : KF_VORGABE[s];
}

export async function kfSichern(tx: Db, s: KfSchluessel, konto: string | null, wer: string): Promise<void> {
  await tx`insert into tco.fi_kontenfindung (schluessel, konto, geaendert_am, geaendert_von) values (${s}, ${konto}, now(), ${wer})
           on conflict (schluessel) do update set konto = excluded.konto, geaendert_am = now(), geaendert_von = excluded.geaendert_von`;
}

/** Konto muss im Kontenstamm stehen (leer nur, wenn erlaubt) */
export async function kontoPruefen(db: Db, konto: string | null | undefined, was: string, pflicht: boolean): Promise<string | null> {
  const k = condense(konto ?? '') || null;
  if (!k) {
    if (pflicht) throw new BusinessError(`${was}: Bitte ein Konto angeben.`);
    return null;
  }
  const [da] = await db`select 1 from tco.fikonten where konto = ${k}`;
  if (!da) throw new BusinessError(`${was}: Konto ${k} gibt es im Kontenstamm nicht.`);
  return k;
}

/** Erlöskonto einer Teilnahmegebühr: das der Veranstaltung, sonst das Standardkonto der Kontenfindung */
export async function teilnahmeKonto(db: Db, eigenes: string | null | undefined): Promise<string | null> {
  return condense(eigenes ?? '') || (await kfKonto(db, 'TEILNAHME'));
}
