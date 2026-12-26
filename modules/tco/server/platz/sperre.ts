import { BusinessError } from '../../../../server/src/errors.js';
import { dat } from '../format.js';
import { minuten } from '../halle/preis.js';
import type { Db } from '../verein.js';
import { festeSpeichern } from './belegungen.js';
import { belegungLesen, hhmm, jetzt, plaetzeLesen, verwaltungStornieren } from './logik.js';

/**
 * Plätze sperren (z. B. Regen, Platzpflege): eine Sperrzeit für einen oder mehrere Plätze über einen oder mehrere Tage
 * eintragen und die Buchungen in dieser Zeit stornieren – die Buchenden erfahren es über die Benachrichtigung
 * „Absage durch den Verein“ (benachrichtigung.ts, absageMelden). Feste Belegungen (Training, Medenspiel) bleiben stehen.
 * Platzverwaltung → Belegung und Platz buchen (Hallenwart, tco.platzbuchung:verwalten).
 */
export interface SperreEingabe { plaetze: number[]; datum_von: string; datum_bis: string; von: string; bis: string; grund: string }

export interface Betroffen { bid: string; datum: string; von: string; bis: string; platz: string; kunde: string; art: 'Einzel' | 'Abo' }

async function pruefen(db: Db, e: SperreEingabe) {
  if (!e.plaetze.length) throw new BusinessError('Bitte mindestens einen Platz wählen.');
  if (e.datum_bis < e.datum_von) throw new BusinessError('Das Ende liegt vor dem Beginn.');
  if (e.datum_von < jetzt().datum) throw new BusinessError('Eine Platzsperre beginnt frühestens heute.');
  if (Math.round((Date.parse(e.datum_bis) - Date.parse(e.datum_von)) / 86_400_000) > 31) throw new BusinessError('Eine Platzsperre umfasst höchstens 31 Tage – längere bitte als Sperrzeit über „Feste Zeit anlegen“.');
  const von = minuten(e.von);
  const bis = e.bis === '24:00' ? 1440 : minuten(e.bis);
  if (bis <= von) throw new BusinessError('Die Endzeit liegt vor der Startzeit.');
  if (!e.grund.trim()) throw new BusinessError('Bitte einen Grund angeben – er steht in der Nachricht an die Buchenden.');
  const alle = await plaetzeLesen(db);
  const plaetze = alle.filter((p) => e.plaetze.includes(p.id));
  if (plaetze.length !== e.plaetze.length) throw new BusinessError('Platz nicht gefunden.', 404);
  return { plaetze, von, bis };
}

/** Buchungen (Einzel und Abo-Termine), die die Sperre träfe */
export async function sperreVorschau(db: Db, e: SperreEingabe): Promise<{ betroffen: Betroffen[] }> {
  const { plaetze, von, bis } = await pruefen(db, e);
  const bel = await belegungLesen(db, plaetze, e.datum_von, e.datum_bis);
  const betroffen = bel.filter((b) => b.bid && !b.fest && !b.reserviert && b.von < bis && b.bis > von)
    .map((b) => ({ bid: b.bid, datum: b.datum, von: hhmm(b.von), bis: b.bis >= 1440 ? '24:00' : hhmm(b.bis), platz: b.platz, kunde: b.kunde, art: b.status === '3' ? 'Abo' as const : 'Einzel' as const }));
  return { betroffen };
}

/** Sperrzeit eintragen und betroffene Buchungen stornieren; Ergebnis mit den stornierten Terminen (für die Benachrichtigung) */
export async function sperren(tx: Db, e: SperreEingabe): Promise<{ text: string; storniert: { bid: string; datum: string }[] }> {
  const { betroffen } = await sperreVorschau(tx, e);
  const grund = e.grund.trim();
  for (const b of betroffen) await verwaltungStornieren(tx, b.bid, b.datum, `Platzsperre: ${grund}`);
  const tage = e.datum_von === e.datum_bis ? 1 : Math.round((Date.parse(e.datum_bis) - Date.parse(e.datum_von)) / 86_400_000) + 1;
  await festeSpeichern(tx, null, {
    bezeichnung: `Gesperrt: ${grund}`.slice(0, 80), art: 'SPERRE', plaetze: e.plaetze, wochentage: '1234567',
    datum_von: e.datum_von, datum_bis: e.datum_bis, zeit_von: e.von, zeit_bis: e.bis, hinweis: grund, aktiv: true,
  });
  const wann = tage === 1 ? `am ${dat(e.datum_von)}` : `vom ${dat(e.datum_von)} bis ${dat(e.datum_bis)}`;
  return {
    text: `${e.plaetze.length === 1 ? 'Platz' : `${e.plaetze.length} Plätze`} ${wann} von ${e.von} bis ${e.bis} Uhr gesperrt`
      + (betroffen.length ? `, ${betroffen.length} Buchung(en) storniert.` : ' – keine Buchung betroffen.'),
    storniert: betroffen.map((b) => ({ bid: b.bid, datum: b.datum })),
  };
}

