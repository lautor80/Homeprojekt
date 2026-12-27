import { BusinessError } from '../../../../server/src/errors.js';
import { DB, type Db } from '../verein.js';
import { heute, runden } from '../format.js';
import { rechnungAufteilung } from '../halle/daten.js';
import { istGeldkonto } from '../fi/daten.js';
import { stornieren, umsaetzeBuchen } from '../fi/buchen.js';

/**
 * Gutscheine auf einem Bestandskonto (z. B. 1360 Geldtransit): Der Verkauf liegt dort, bis die Stunden genutzt sind. Mit einer
 * Restzahlung bucht der Bankimport die Einlösung aus (rechnungAufteilung). Deckt das Guthaben die ganze Rechnung, gibt es keine
 * Zahlung – dann bucht das Portal mit dem Versand selbst um: Bestandskonto an Erlös. Bei Gutscheinen auf einem Erlöskonto ist
 * nichts zu tun (der Verkauf war schon Erlös).
 */
const WER = 'Gutschein-Einlösung';

/** Umbuchung zu einer durch Guthaben ausgeglichenen Rechnung; lehnt FI sie ab (Konto, Periode), bleibt sie als OFFEN vorgemerkt */
export async function einloesungUmbuchen(tx: Db, rgnr: string): Promise<string | null> {
  const teile = await rechnungAufteilung(tx, rgnr);
  const bestand = new Set((await tx`select konto, kennzahl from tco.fikonten where konto = any(${teile.map((t) => t.konto)})`)
    .filter((k) => istGeldkonto(k.kennzahl as string | null)).map((k) => k.konto as string));
  const kopf = teile.find((t) => bestand.has(t.konto) && t.betrag < 0);
  if (!kopf) return null;
  const text = `Gutschein eingelöst, Rechnung ${rgnr}`;
  const [rg] = await tx`select doknr from tco.rgkopf where rgnr_txt = ${rgnr}`;
  const beleg = Number(rg?.doknr);
  let nr = 'OFFEN';
  try {
    nr = await tx.savepoint(async (sp) => (await umsaetzeBuchen(sp as unknown as Db, [{
      konto: kopf.konto, datum: heute(), text, betrag: runden(-kopf.betrag),
      positionen: teile.filter((t) => t !== kopf).map((t) => ({ gkonto: t.konto, betrag: t.betrag, text })),
      belege: Number.isInteger(beleg) && beleg > 0 ? [beleg] : [],
    }], WER))[0].internenr);
  } catch (e) {
    if (!(e instanceof BusinessError)) throw e;
  }
  await tx`update tco.rgkopf set gs_umbuchung = ${nr} where rgnr_txt = ${rgnr}`;
  return nr;
}

/** Rechnung wieder eröffnet: Umbuchung stornieren (wenn nicht schon in FI geschehen) – mit dem nächsten Versand entsteht sie neu */
export async function einloesungZuruecknehmen(tx: Db, rgnr: string): Promise<void> {
  const [k] = await tx`select gs_umbuchung as nr from tco.rgkopf where rgnr_txt = ${rgnr}`;
  if (!k?.nr) return;
  if (k.nr !== 'OFFEN') {
    const [schon] = await tx`select 1 from tco.fibuchungen where storno_zu = ${k.nr} limit 1`;
    if (!schon) await stornieren(tx, k.nr as string, `Rechnung ${rgnr} wieder eröffnet`, WER);
  }
  await tx`update tco.rgkopf set gs_umbuchung = null where rgnr_txt = ${rgnr}`;
}

/** Job: ausstehende Umbuchungen nachholen */
export async function einloesungenNachholen(log?: (t: string) => void): Promise<number> {
  let n = 0;
  for (const r of await DB`select rgnr_txt from tco.rgkopf where gs_umbuchung = 'OFFEN' and status = '4' order by rgnr_txt`) {
    try {
      const nr = await DB.begin((tx) => einloesungUmbuchen(tx as unknown as Db, r.rgnr_txt as string)) as string | null;
      if (nr && nr !== 'OFFEN') { n++; log?.(`Rechnung ${r.rgnr_txt}: Gutschein-Einlösung umgebucht (FI-Beleg ${nr})`); }
      else log?.(`Rechnung ${r.rgnr_txt}: Gutschein-Einlösung lässt sich noch nicht umbuchen – Konten und FI-Periode prüfen`);
    } catch (e) { log?.(`Rechnung ${r.rgnr_txt}: ${(e as Error).message}`); }
  }
  return n;
}
