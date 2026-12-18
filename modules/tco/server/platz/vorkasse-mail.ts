/**
 * Vorkasse (#558) → Nachrichten an den Buchenden (Wunsch Torsten 18.12.2026, Mockup Konzepte/vorkasse-sumup):
 *
 *  - reserviert: direkt nach dem Buchen – nur vorläufig reserviert, Betrag, „bitte bis … bezahlen“, Weg zum Bezahlen
 *  - bezahlt:    nach dem Zahlungseingang – verbindlich gebucht, Kalendereintrag und Rechnung (PDF, Vermerk „bezahlt“);
 *                ersetzt die normale Buchungsbestätigung (eine Mail statt zwei)
 *  - verfallen:  Frist ohne Zahlung abgelaufen – Stunde wieder frei, Kalendereintrag als Absage
 *  - zu spät:    Zahlung kam an, ließ sich aber nicht mehr zuordnen (Klärungsfall: verfallen, storniert, Betrag passt nicht) –
 *                nicht gebucht, der Kassenwart erstattet
 *
 * Weg: Einstellung „Vorkasse“ unter Platzbuchung: Benachrichtigungen (Vorgabe E-Mail). Alles nicht kritisch: Fehler werden
 * verschluckt (E-Mail-Fehler stehen im E-Mail-Protokoll), die Buchung bzw. Zahlung ist davon unberührt.
 */
import { portalUrl } from '../../../../server/src/kennwort.js';
import { icsKalender } from '../../../../server/src/lib/ics.js';
import type { MailAnhang } from '../kommunikation.js';
import { eur } from '../format.js';
import { vereinLesen, type Db } from '../verein.js';
import { ANBIETER_TEXT, type Anbieter } from '../zahlung/anbieter.js';
import { empfaengerVon, kurz, senden, termineLesen, terminIcs, type Termin } from './benachrichtigung.js';
import { uhrzeit } from './vorkasse.js';

type Ergebnis = { push: number; mail: boolean } | null;

const PFAD_MEINE = '/tco/platz-buchen?ansicht=meine';

/** Termin einer Buchung (auch storniert): mit Datum, sonst der jüngste Termin der Buchung */
async function terminVon(db: Db, bid: string, datum?: string | null): Promise<Termin | null> {
  const d = datum ?? (await db`select datum::text as d from tco.bookings where bid = ${bid} order by datum desc limit 1`)[0]?.d as string | undefined;
  if (!d) return null;
  const [t] = await termineLesen(db, [{ bid, datum: d }]);
  return t ?? null;
}

async function ics(db: Db, t: Termin, abgesagt: boolean): Promise<string> {
  const v = await vereinLesen(db);
  const url = await portalUrl().catch(() => null);
  return icsKalender([terminIcs(v, t, { abgesagt, url: url ? `${url}/tco/platz-buchen?datum=${t.datum}` : null })], { methode: abgesagt ? 'CANCEL' : 'PUBLISH' });
}

/** Text der Nachricht „reserviert“ (auch für Tests) */
export function reserviertText(t: Pick<Termin, 'datum' | 'von' | 'bis' | 'platz'>, betrag: number, bis: string): { betreff: string; text: string } {
  return {
    betreff: `Platz reserviert – bitte bis ${bis} Uhr bezahlen`,
    text: [
      `Deine Hallenstunde ist vorläufig reserviert: ${kurz(t)}.`,
      'Verbindlich gebucht ist sie erst, wenn deine Zahlung eingegangen ist.',
      '',
      `Betrag: ${eur(betrag)}`,
      `Bezahlen bis: ${bis} Uhr`,
      '',
      'So bezahlst du: im Portal „Platz buchen“ → „Meine Buchungen“ die Buchung antippen → „Jetzt bezahlen“.',
      `Ohne Zahlung bis ${bis} Uhr wird die Stunde automatisch wieder freigegeben.`,
    ].join('\n'),
  };
}

/** Direkt nach dem Buchen: vorläufig reserviert, bitte bezahlen */
export async function reserviertMelden(db: Db, bid: string): Promise<Ergebnis> {
  const [v] = await db`select datum::text as datum, betrag::float8 as betrag, frist, status from tco.platz_vorkasse where bid = ${bid}`;
  if (!v || v.status !== 'OFFEN') return null;
  const t = await terminVon(db, bid, v.datum);
  const an = t && await empfaengerVon(db, t);
  if (!t || !an) return null;
  return senden(db, 'vorkasse', an, { ...reserviertText(t, Number(v.betrag), uhrzeit(new Date(v.frist))), pfad: PFAD_MEINE });
}

/**
 * Nach dem Zahlungseingang: verbindlich gebucht – mit Kalendereintrag und Rechnung (Vermerk „bezahlt“). `halleZu`: Der Kunde hat am Tag
 * keinen Hallenschlüssel, der Hallenwart ist informiert.
 */
export async function bezahltMelden(db: Db, bid: string, o: { halleZu?: boolean } = {}): Promise<Ergebnis> {
  const [v] = await db`
    select v.datum::text as datum, v.rgnr_txt, z.referenz, z.anbieter, z.betrag::float8 as betrag
      from tco.platz_vorkasse v left join tco.oz_zahlungen z on z.id = v.oz_id
     where v.bid = ${bid} and v.status = 'BEZAHLT'`;
  if (!v) return null;
  const t = await terminVon(db, bid, v.datum);
  const an = t && await empfaengerVon(db, t);
  if (!t || !an) return null;
  const anhaenge: MailAnhang[] = [];
  if (v.rgnr_txt) {
    try {
      const { rechnungPdfErzeugen } = await import('../halle/versand.js');
      const { pdf } = await rechnungPdfErzeugen(db, await vereinLesen(db), v.rgnr_txt);
      anhaenge.push({ dateiname: `Rechnung-${v.rgnr_txt}.pdf`, mime: 'application/pdf', inhalt: pdf });
    } catch { /* ohne Rechnung: die Bestätigung geht trotzdem; die Rechnung steht unter „Meine Rechnungen“ */ }
  }
  const weg = ANBIETER_TEXT[v.anbieter as Anbieter] ?? 'online';
  return senden(db, 'vorkasse', an, {
    betreff: `Zahlung erhalten – Platz gebucht: ${kurz(t)}`,
    text: [
      `Danke, deine Zahlung ist eingegangen. Deine Hallenstunde ist jetzt verbindlich gebucht: ${kurz(t)}.`,
      '',
      ...(v.betrag != null ? [`Bezahlt: ${eur(Number(v.betrag))} über ${weg}${v.referenz ? ` (Referenz ${v.referenz})` : ''}`] : []),
      ...(v.rgnr_txt ? [`Rechnung: ${v.rgnr_txt}`] : []),
      '',
      anhaenge.length ? 'Im Anhang findest du den Termin für deinen Kalender und die Rechnung (bezahlt).' : 'Im Anhang findest du den Termin für deinen Kalender.',
      ...(o.halleZu ? ['Die Halle ist verschlossen – der Hallenwart ist informiert und sperrt rechtzeitig auf.'] : []),
    ].join('\n'),
    ics: await ics(db, t, false), anhaenge, pfad: `/tco/platz-buchen?datum=${t.datum}`,
  });
}

/** Frist ohne Zahlung abgelaufen (nach vorkasseFreigeben): Stunde wieder frei. Ergebnis: Anzahl benachrichtigter Personen. */
export async function verfallenMelden(db: Db, buchungen: { bid: string; datum: string }[]): Promise<number> {
  let n = 0;
  for (const b of buchungen) {
    try {
      const [v] = await db`select frist from tco.platz_vorkasse where bid = ${b.bid}`;
      const t = await terminVon(db, b.bid, b.datum);
      const an = t && await empfaengerVon(db, t);
      if (!t || !an) continue;
      const bis = v ? uhrzeit(new Date(v.frist)) : null;
      const r = await senden(db, 'vorkasse', an, {
        betreff: `Reservierung verfallen: ${kurz(t)}`,
        text: [
          `Für deine Reservierung ist${bis ? ` bis ${bis} Uhr` : ''} keine Zahlung eingegangen. Die Stunde ist deshalb wieder frei und nicht mehr für dich gebucht: ${kurz(t)}.`,
          '',
          'Du kannst gern neu buchen, solange die Zeit noch frei ist.',
        ].join('\n'),
        ics: await ics(db, t, true), pfad: `/tco/platz-buchen?datum=${t.datum}`,
      });
      if (r.mail || r.push) n++;
    } catch { /* nicht kritisch */ }
  }
  return n;
}

/** Zahlung für eine Vorkasse kam an, ließ sich aber nicht zuordnen (Klärungsfall): nicht gebucht, der Verein erstattet */
export async function zuSpaetMelden(db: Db, ozId: number): Promise<Ergebnis> {
  const [z] = await db`select bezug, betrag::float8 as betrag, referenz, anbieter, benutzer_id::text as benutzer_id, name, klaerung
                         from tco.oz_zahlungen where id = ${ozId} and ziel = 'BUCHUNG' and status = 'BEZAHLT'`;
  if (!z?.bezug || !z.klaerung) return null;
  const [v] = await db`select datum::text as datum, status from tco.platz_vorkasse where bid = ${z.bezug}`;
  const t = await terminVon(db, z.bezug, v?.datum);
  const an = await empfaengerVon(db, { benutzer_id: t?.benutzer_id ?? z.benutzer_id ?? null, kunde: t?.kunde ?? z.name ?? null });
  if (!an) return null;
  const weg = ANBIETER_TEXT[z.anbieter as Anbieter] ?? 'online';
  const wann = t ? kurz(t) : 'deine Hallenbuchung';
  const verfallen = v?.status === 'VERFALLEN';
  return senden(db, 'vorkasse', an, {
    betreff: verfallen ? 'Zahlung erhalten – deine Reservierung war schon verfallen' : 'Zahlung erhalten – wir müssen sie klären',
    text: [
      `Deine Zahlung über ${eur(Number(z.betrag))} (${weg}, Referenz ${z.referenz}) ist eingegangen${verfallen ? ` – leider erst, nachdem die Reservierung verfallen war (${wann})` : ` (${wann})`}.`,
      '',
      verfallen
        ? 'Die Stunde ist deshalb nicht gebucht. Der Kassenwart erstattet dir den Betrag oder meldet sich bei dir.'
        : 'Wir konnten sie nicht automatisch deiner Buchung zuordnen. Der Kassenwart prüft das und meldet sich bei dir.',
    ].join('\n'),
    pfad: PFAD_MEINE,
  });
}
