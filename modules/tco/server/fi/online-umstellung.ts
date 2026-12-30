import { BusinessError } from '../../../../server/src/errors.js';
import { withChange } from '../../../../server/src/db.js';
import { DB, type Db } from '../verein.js';
import { dat, heute, runden } from '../format.js';
import { belegeZuordnen, notizAnlegen, sollGleichHaben, type Position } from './buchen.js';
import { ausgleichsPosten, einbuchungen, KONTO_VERRECHNUNG, ozLesen, ozZuCodes, verrechnungskonto, vormerkungBuchen, type OzKern } from './onlineposten.js';
import { sumupRechnungsDoks } from './sumup-auszahlung.js';

/**
 * Bisherige Online-Zahlungen auf einzelne Posten umstellen (Torsten, 30.12.2026: „korrigierst du … alle bisherigen Buchungen und bringst
 * sie über die Onlinezahlungen auf den korrekten Stand“). Läuft im Job „Online-Zahlungen prüfen“, erledigt jeden Fall einmal:
 *
 *  1. bezahlt, aber nur vorgemerkt (frühere Einstellung „erst mit der Auszahlung“) → Verrechnungskonto an Erlös am Tag der Zahlung,
 *  2. Erlös direkt in der SumUp-Auszahlung gebucht → dieselbe Einbuchung nachholen; in der Auszahlung steht statt des Erlöses der
 *     Ausgleich auf dem Verrechnungskonto,
 *  3. Sammelzeile „SumUp Online-Zahlungen (Ausgleich …)“ oder von Hand gebuchter Ausgleich auf dem Verrechnungskonto → je enthaltener
 *     Zahlung und Rechnung eine Zeile.
 *
 * Konten, Beträge und Datum der Auszahlung bleiben gleich, nur die Aufteilung ändert sich; Erlöse und Bankbestand stimmen also danach
 * wie davor. Änderungsbeleg und Notiz halten fest, was war. Nicht angefasst werden abgeschlossene Perioden, stornierte Belege und
 * Belege, deren Sammelzeile nicht genau die Summe der enthaltenen Zahlungen ergibt – sie meldet der Job.
 */
const WER = 'Umstellung Online-Zahlungen';
const SAMMEL = 'SumUp Online-Zahlungen (Ausgleich%';
const cent = (b: number) => Math.round(b * 100);
type Log = (t: string) => void;

export async function onlineUmstellen(o: { log?: Log } = {}): Promise<{ zahlungen: number; auszahlungen: number }> {
  const out = { zahlungen: 0, auszahlungen: 0 };
  const versuche = async (was: string, fn: (tx: Db) => Promise<string>) => {
    try {
      const text = await withChange({ userId: null, username: WER, action: 'OZ_UMSTELLUNG', reason: was }, (tx) => fn(tx as unknown as Db));
      o.log?.(text);
      return true;
    } catch (e) {
      o.log?.(`${was} nicht umgestellt: ${(e as Error).message}`);
      return false;
    }
  };

  const offen = await DB`select distinct z.id, z.referenz from tco.oz_vormerkung v join tco.oz_zahlungen z on z.id = v.oz_id
                          where v.internenr is null and z.status = 'BEZAHLT' order by z.id`;
  for (const r of offen) {
    if (await versuche(r.referenz as string, async (tx) => {
      const z = (await ozLesen(tx, [Number(r.id)])).get(Number(r.id))!;
      const nrn = await vormerkungBuchen(tx, z, heute(), WER);
      for (const nr of nrn) await notizAnlegen(tx, nr, `${z.referenz}: bezahlt am ${dat(z.bezahlt ?? heute())}, hier auf dem Verrechnungskonto nachgebucht.`, WER);
      return `${z.referenz}: auf dem Verrechnungskonto nachgebucht (Beleg ${nrn.join(', ')}).`;
    })) out.zahlungen++;
  }

  for (const r of await alteAuszahlungen(DB)) if (await versuche(`Beleg ${r}`, (tx) => auszahlungUmstellen(tx, r))) out.auszahlungen++;
  return out;
}

/** Konten, auf denen Online-Zahlungen von SumUp ausgeglichen wurden */
const ausgleichskonten = async (db: Db) => [...new Set([KONTO_VERRECHNUNG, await verrechnungskonto(db, 'SUMUP')])];

/** gebuchte Auszahlungen mit Sammelzeile (auch von Hand gebucht) oder direkt gebuchtem Erlös einer Online-Zahlung, nicht storniert, in offener Periode */
async function alteAuszahlungen(db: Db): Promise<string[]> {
  return (await db`
    select distinct b.internenr from tco.fibuchungen b
     where b.internenr in (select internenr from tco.su_auszahlungen where internenr is not null) and b.oz_id is null and b.storno_zu is null
       and (b.text like ${SAMMEL} or b.text ~ '^TCO-OZ-[0-9]{6}'
            -- von Hand gebuchter Ausgleich: nur wenn die Auszahlung Online-Zahlungen enthält und noch keine einzeln ausgewiesen ist
            or (b.konto = any(${await ausgleichskonten(db)}) and b.haben > 0
                and not exists (select 1 from tco.fibuchungen o where o.internenr = b.internenr and o.oz_id is not null)
                and exists (select 1 from tco.su_auszahlungen a join tco.oz_zahlungen z on z.transaktion = a.code and z.anbieter = 'SUMUP' and z.status = 'BEZAHLT'
                             where a.internenr = b.internenr and a.typ = 'PAYOUT')))
       and not exists (select 1 from tco.fibuchungen s where s.storno_zu = b.internenr)
       and not exists (select 1 from tco.fiperioden p where p.jahr = b.jahr and p.monat = b.monat)
     order by b.internenr`).map((r) => r.internenr as string);
}

async function auszahlungUmstellen(tx: Db, internenr: string): Promise<string> {
  await tx`select pg_advisory_xact_lock(hashtext('tco.fibuchungen'))`;
  const rows = await tx`select *, datum::text as tag, soll::float8 as s, haben::float8 as h from tco.fibuchungen where internenr = ${internenr} order by konto, posnr for update`;
  const bank = rows.find((r) => r.posnr === 0 && Number(r.s) > 0 && !r.oz_id && !String(r.text).startsWith('TCO-OZ-') && rows.every((x) => x === r || x.gkonto === r.konto));
  if (!bank) throw new BusinessError('Die Zeile des Bankkontos ist nicht eindeutig, bitte von Hand prüfen.');
  const codes = (await tx`select code from tco.su_auszahlungen where internenr = ${internenr} and typ = 'PAYOUT' and code is not null`).map((r) => r.code as string);
  const enthalten = [...(await ozZuCodes(tx, codes)).values()];
  const refVon = (t: unknown) => /^TCO-OZ-\d{6}/.exec(String(t ?? ''))?.[0];
  const erloes = rows.filter((r) => !r.oz_id && refVon(r.text));
  const konten = await ausgleichskonten(tx);
  const sammel = rows.filter((r) => !r.oz_id && !refVon(r.text) && (String(r.text ?? '').startsWith(SAMMEL.slice(0, -1)) || (konten.includes(r.konto as string) && r.h > 0)));

  // alles prüfen, bevor etwas geändert wird
  const direkt = new Map<OzKern, typeof erloes>();
  for (const r of erloes) {
    const z = enthalten.find((x) => x.referenz === refVon(r.text));
    if (!z) throw new BusinessError(`${refVon(r.text)} gehört laut SumUp nicht zu dieser Auszahlung.`);
    direkt.set(z, [...(direkt.get(z) ?? []), r] as typeof erloes);
  }
  for (const [z, l] of direkt) {
    if (cent(l.reduce((s, r) => s + r.h - r.s, 0)) !== cent(z.betrag)) throw new BusinessError(`${z.referenz}: Der gebuchte Erlös entspricht nicht der Zahlung.`);
    if ((await einbuchungen(tx, z.id)).length) throw new BusinessError(`${z.referenz} ist schon auf dem Verrechnungskonto gebucht.`);
  }
  const gesammelt = enthalten.filter((z) => !direkt.has(z));
  if (sammel.length && cent(sammel.reduce((s, r) => s + r.h - r.s, 0)) !== cent(gesammelt.reduce((s, z) => s + z.betrag, 0))) {
    throw new BusinessError('Die Ausgleichszeile auf dem Verrechnungskonto ergibt nicht die Summe der enthaltenen Online-Zahlungen.');
  }

  await tx`select set_config('app.fi_online_ausgleich', ${internenr}, true)`;
  for (const r of [...erloes, ...sammel]) {
    await tx`delete from tco.zuw_merkmal where internenr = ${internenr} and konto = ${r.konto} and posnr = ${r.posnr}`;
    await tx`delete from tco.fibuchungen where internenr = ${internenr} and konto = ${r.konto} and posnr = ${r.posnr}`;
  }
  // hing eine Rechnung an der ganzen Auszahlung (von Hand gebucht), steht sie künftig nur an ihrer Zeile
  const online = [...erloes.map((r) => (r.rgnr_txt as string | null)?.trim()), ...(await Promise.all(enthalten.map((z) => einbuchungen(tx, z.id)))).flat().map((p) => p.rgnr)].filter((x): x is string => !!x);
  await tx`update tco.fibuchungen set rgnr_txt = null where internenr = ${internenr} and oz_id is null and trim(rgnr_txt) = any(${online}::text[])`;
  // direkt gebuchte Zahlungen: Rechnung von der Auszahlung lösen (sie bleibt bezahlt) und am Tag der Zahlung einbuchen
  const teile: string[] = [];
  for (const [z, l] of direkt) {
    const nrn = [...new Set(l.map((r) => (r.rgnr_txt as string | null)?.trim()).filter((x): x is string => !!x))];
    await tx`delete from tco.rgtz where fibeleg = ${internenr} and rgnr_txt = any(${nrn})`;
    await tx`delete from tco.oz_vormerkung where oz_id = ${z.id}`;
    for (const r of l) {
      await tx`insert into tco.oz_vormerkung (oz_id, gkonto, betrag, text, rgnr) values (${z.id}, ${r.konto}, ${runden(r.h - r.s)}, ${r.text}, ${(r.rgnr_txt as string | null)?.trim() || null})`;
    }
    const neu = await vormerkungBuchen(tx, z, bank.tag as string, WER);
    for (const nr of neu) await notizAnlegen(tx, nr, `${z.referenz}: bisher direkt in der Auszahlung ${internenr} als Erlös gebucht, jetzt über das Verrechnungskonto.`, WER);
    teile.push(`${z.referenz}${nrn.length ? ` (Rechnung ${nrn.join(', ')})` : ''} über das Verrechnungskonto gebucht, Einbuchung ${neu.join(', ')}`);
  }
  const zeilen: Position[] = [];
  for (const z of enthalten) if (direkt.has(z) || sammel.length) zeilen.push(...await ausgleichsPosten(tx, z, z.betrag));
  const posnr = new Map<string, number>();
  for (const r of await tx`select konto, max(posnr)::int as n from tco.fibuchungen where internenr = ${internenr} group by konto`) posnr.set(r.konto as string, Number(r.n));
  for (const p of zeilen) {
    const n = (posnr.get(p.gkonto) ?? -1) + 1;
    posnr.set(p.gkonto, n);
    await tx`insert into tco.fibuchungen (internenr, konto, posnr, jahr, monat, datum, text, betrag, soll, haben, belnr, gkonto, erfasst_von, rgnr_txt, oz_id, oz_art)
             values (${internenr}, ${p.gkonto}, ${n}, ${bank.jahr}, ${bank.monat}, ${bank.tag}, ${p.text!}, ${p.betrag}, 0, ${p.betrag}, ${bank.belnr}, ${bank.konto}, ${WER}, ${p.rgnr ?? null}, ${p.oz!}, 'AUSZAHLUNG')`;
  }
  const jetzt = await tx`select konto, soll::float8 as soll, haben::float8 as haben from tco.fibuchungen where internenr = ${internenr}`;
  const gegen = jetzt.filter((r) => r.konto !== bank.konto);
  if (!gegen.some((r) => r.konto === bank.gkonto)) {
    const haupt = [...gegen].sort((a, b) => Math.abs(b.haben - b.soll) - Math.abs(a.haben - a.soll))[0];
    await tx`update tco.fibuchungen set gkonto = ${haupt.konto} where internenr = ${internenr} and konto = ${bank.konto} and posnr = ${bank.posnr}`;
  }
  await tx`select set_config('app.fi_online_ausgleich', '', true)`;
  sollGleichHaben(jetzt as unknown as { soll: number; haben: number }[], `Beleg ${internenr}`);
  await belegeZuordnen(tx, internenr, await sumupRechnungsDoks(tx, internenr));
  if (sammel.length) teile.unshift(`Ausgleich auf ${gesammelt.map((z) => z.referenz).join(', ')} aufgeteilt`);
  const text = `Online-Zahlungen einzeln ausgewiesen: ${teile.join('; ')}.`;
  await notizAnlegen(tx, internenr, text, WER);
  return `Beleg ${internenr}: ${text}`;
}
