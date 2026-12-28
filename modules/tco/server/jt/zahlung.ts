/**
 * Abrechnung Jugendtraining: Überweisung an den Trainer mit QR-Code (GiroCode) für die Banking-App – nur zur Anzeige im Portal,
 * nicht auf dem Zeitnachweis. Betrag, Empfänger und Verwendungszweck sind dieselben wie im Zahlungslauf (`offeneTrainerentgelte`),
 * damit der Bankimport beide Wege gleich erkennt.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { giroDaten, type GiroDaten } from '../upload/zahlung.js';
import { jahressummen, konfigLesen, offeneTrainerentgelte, pauschalenHinweis } from '../zahlungslauf/logik.js';
import { monatsname } from './logik.js';
import { nachweisDaten } from './nachweis.js';

export interface JtZahlung extends GiroDaten {
  titel: string; empfaenger: string; bic: string | null; betrag: number; zweck: string;
  /** weitere Hinweise, die die Zahlung nicht verhindern (Jahreserklärung, Jahresgrenze der Pauschale) */
  hinweise: string[];
}

/** Zahlungsdaten zum freigegebenen, noch offenen Zeitnachweis; `jahr` = Kalenderjahr der Zahlung (Grenze der Pauschale) */
export async function jtZahlungLesen(db: Db, adrnr: string, monat: string, jahr: number): Promise<JtZahlung> {
  const ref = `${adrnr}|${monat}`;
  const o = (await offeneTrainerentgelte(db)).find((x) => x.ref === ref);
  if (!o) throw new BusinessError('Zu diesem Monat ist nichts zu überweisen – der Zeitnachweis ist noch nicht freigegeben oder schon bezahlt.');
  // „Bezahlt“ rechnet mit den aktuellen Stunden und Sätzen: weichen sie vom abgelegten Nachweis ab, passte der Betrag im Code nicht dazu
  const { kopf } = await nachweisDaten(db, adrnr, monat);
  if (Math.abs(kopf.betrag - kopf.bisher_gez - o.betrag) >= 0.005) {
    throw new BusinessError('Stunden oder Entgelt haben sich seit dem abgelegten Zeitnachweis geändert – bitte den Zeitnachweis zuerst neu nach Paperless übertragen.');
  }
  const [lauf] = await db`select l.id from tco.zahlungslauf_positionen p join tco.zahlungslaeufe l on l.id = p.lauf_id
                           where p.quelle = 'JT' and p.quelle_ref = ${ref} and l.status <> 'STORNIERT' order by l.id desc limit 1`;
  if (lauf) throw new BusinessError(`Dieser Zeitnachweis steht bereits im Zahlungslauf ${lauf.id} – bitte nicht zusätzlich überweisen.`);
  const giro = await giroDaten({ empfaenger: o.empfaenger, iban: o.iban, bic: o.bic, betrag: o.betrag, zweck: o.zweck });
  const k = await konfigLesen(db);
  const pauschale = pauschalenHinweis((await jahressummen(db, k, [adrnr], jahr)).get(adrnr), o.betrag, k.warnung_prozent);
  return {
    ...giro, titel: `Jugendtraining ${monatsname(monat)}`, empfaenger: o.empfaenger, bic: o.bic, betrag: o.betrag, zweck: o.zweck,
    // ohne IBAN nennt schon giro.hinweis den Grund
    hinweise: [o.iban ? o.hinweis : null, pauschale?.text ?? null].filter((x): x is string => !!x),
  };
}
