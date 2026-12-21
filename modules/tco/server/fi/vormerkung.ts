import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { runden } from '../format.js';
import { bestellungBezahlt } from '../gutschein/bestellung.js';

/**
 * Vorgemerkte FI-Buchungen von SumUp-Zahlungen (Einstellung Online-Zahlung „Buchung in FI: mit der SumUp-Auszahlung“, 20.12.2026).
 *
 * Bei „bezahlt“ erledigt das Portal das Ziel sofort – die Hallenrechnung ist bezahlt (keine Mahnung, kein Lastschrifteinzug,
 * kein zweites „Jetzt bezahlen“), der Gutschein gilt, die Teilnahmegebühr ist bezahlt –, bucht aber noch nichts in FI. Die
 * Positionen stehen in tco.oz_vormerkung. Der Bankimport schlägt sie mit der SumUp-Sammelgutschrift vor (fi/sumup-auszahlung.ts);
 * beim Buchen trägt umsaetzeBuchen die FI-Belegnummer ein (über die Referenz TCO-OZ-nnnnnn im Positionstext).
 */
export interface VormerkPosition { gkonto: string; betrag: number; rgnr?: string | null; text: string }

const REF = /TCO-OZ-(\d{6})/;

export async function vormerken(tx: Db, z: { id: number; referenz: string }, datum: string, positionen: VormerkPosition[]): Promise<void> {
  const jeRechnung = new Map<string, number>();
  for (const p of positionen) if (p.rgnr) jeRechnung.set(p.rgnr, runden((jeRechnung.get(p.rgnr) ?? 0) + p.betrag));
  for (const [rgnr, betrag] of jeRechnung) await rechnungVorgemerktBezahlt(tx, rgnr, betrag, datum);
  for (const p of positionen) {
    await tx`insert into tco.oz_vormerkung (oz_id, gkonto, betrag, text, rgnr)
             values (${z.id}, ${p.gkonto}, ${runden(p.betrag)}, ${`${z.referenz} ${p.text}`.slice(0, 60)}, ${p.rgnr ?? null})`;
  }
}

/** Hallenrechnung ohne FI-Buchung als bezahlt markieren – nur bei voller Zahlung des offenen Betrags */
async function rechnungVorgemerktBezahlt(tx: Db, rgnr: string, betrag: number, datum: string) {
  const [rg] = await tx`select betrag::float8 as betrag, status from tco.rgkopf where rgnr_txt = ${rgnr} for update`;
  if (!rg) throw new BusinessError(`Rechnung ${rgnr} gibt es nicht mehr – bitte von Hand buchen oder erstatten.`);
  if (rg.status === '7') throw new BusinessError(`Rechnung ${rgnr} ist in eine andere Rechnung zusammengefasst – bitte von Hand der aufnehmenden Rechnung zuordnen.`);
  if (rg.status === '4' || rg.status === '6') throw new BusinessError(`Rechnung ${rgnr} ist bereits abgeschlossen – doppelt bezahlt, bitte erstatten.`);
  const [t] = await tx`select coalesce(sum(betrag), 0)::float8 as s from tco.rgtz where rgnr_txt = ${rgnr}`;
  const offen = runden(Number(rg.betrag) - Number(t.s));
  if (betrag < offen - 0.004) throw new BusinessError(`Rechnung ${rgnr}: Zahlung ${betrag.toFixed(2)} € deckt den offenen Betrag ${offen.toFixed(2)} € nicht – bitte von Hand verbuchen.`);
  await tx`update tco.rgkopf set status = '4', bezahlt = ${datum} where rgnr_txt = ${rgnr}`;
  await bestellungBezahlt(tx, rgnr, datum);
}

/** Rechnung wartet auf die Buchung mit der SumUp-Auszahlung (bezahlt, aber noch nicht in FI) */
export async function rechnungVorgemerkt(tx: Db, rgnr: string): Promise<boolean> {
  const [x] = await tx`select 1 from tco.oz_vormerkung where rgnr = ${rgnr} and internenr is null limit 1`;
  return !!x;
}

/** nach dem Buchen: Vormerkungen, deren Referenz in den Positionstexten steht, sind mit diesem FI-Beleg gebucht */
export async function vormerkungVerbucht(tx: Db, internenr: string, texte: (string | null | undefined)[]): Promise<void> {
  const ids = [...new Set(texte.map((t) => REF.exec(t ?? '')?.[1]).filter((x): x is string => !!x).map(Number))];
  if (!ids.length) return;
  await tx`update tco.oz_vormerkung set internenr = ${internenr} where oz_id = any(${ids}::int[]) and internenr is null`;
  await tx`update tco.oz_zahlungen set internenr = ${internenr} where id = any(${ids}::int[]) and internenr is null`;
}

/** Storno eines FI-Belegs: seine Vormerkungen warten wieder auf die Auszahlung (die Rechnungen bleiben bezahlt) */
export async function vormerkungZurueck(tx: Db, internenr: string): Promise<string[]> {
  const r = await tx`update tco.oz_vormerkung set internenr = null where internenr = ${internenr} returning oz_id, rgnr`;
  if (r.length) await tx`update tco.oz_zahlungen set internenr = null where id = any(${[...new Set(r.map((x) => Number(x.oz_id)))]}::int[]) and internenr = ${internenr}`;
  return [...new Set(r.map((x) => x.rgnr as string | null).filter((x): x is string => !!x))];
}

/** offene Vormerkungen zu SumUp-Transaktionscodes – für die Vorbelegung der Sammelgutschrift */
export async function vormerkungenZuCodes(db: Db, codes: string[]): Promise<Map<string, VormerkPosition[]>> {
  if (!codes.length) return new Map();
  const rows = await db`select z.transaktion, v.gkonto, v.betrag::float8 as betrag, v.text, v.rgnr
                          from tco.oz_vormerkung v join tco.oz_zahlungen z on z.id = v.oz_id
                         where v.internenr is null and z.anbieter = 'SUMUP' and z.transaktion = any(${codes}::text[]) order by v.id`;
  const m = new Map<string, VormerkPosition[]>();
  for (const r of rows) m.set(r.transaktion as string, [...(m.get(r.transaktion as string) ?? []), { gkonto: r.gkonto, betrag: Number(r.betrag), text: r.text, rgnr: r.rgnr }]);
  return m;
}
