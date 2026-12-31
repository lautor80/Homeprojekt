import { BusinessError } from '../../../../server/src/errors.js';
import { portalUrl } from '../../../../server/src/kennwort.js';
import { mailSenden, type MailAnhang } from '../kommunikation.js';
import { dat, eur, heute } from '../format.js';
import { mailtextFuellen } from '../mailtexte.js';
import { empfaengerVon } from '../platz/benachrichtigung.js';
import { vereinLesen, type Db } from '../verein.js';
import { ueberweisung } from './bestellung.js';
import { gutscheinLesen } from './logik.js';
import { einloeseLink, gutscheinPdf, gutscheinTitel, wertText } from './pdf.js';

/**
 * E-Mails an den Käufer eines Gutscheins (27.12.2026, Wunsch Torsten), abschaltbar über oz_cfg.gutschein_mail (Vorgabe aus):
 *
 *  - bestellt: direkt nach der Bestellung – Zahlungsdaten und die Rechnung als PDF (mit GiroCode); von Hand je Gutschein auch bei
 *              ausgeschalteten E-Mails (Gutscheine → Detail → „Zahlungsdaten per E-Mail senden“), beliebig oft bis zur Zahlung
 *  - gültig:   nach dem Zahlungseingang (Überweisung zugeordnet oder online bezahlt) – Einlösecode und Gutschein als PDF; „für mich“
 *              gekauft: nur die Nachricht, dass das Guthaben bereitsteht. Der Vermerk „versendet“ wird dabei gesetzt.
 *
 * Die zweite Mail verschickt der Job „Online-Zahlungen prüfen“ frühestens WARTEN_MINUTEN nach der Zahlung: So fällt sie weg, wenn die
 * Zuordnung gleich wieder storniert wird, und ein hängender Mailserver hält das Buchen nicht auf. Texte: Einstellungen → E-Mail-Texte.
 * Nicht kritisch: Fehler stehen im E-Mail-Protokoll, der Gutschein gilt trotzdem und steht im Portal bereit.
 */
export const WARTEN_MINUTEN = 15;
const PFAD = '/tco/meine-gutscheine';

const eingeschaltet = async (db: Db): Promise<boolean> => !!(await db`select gutschein_mail as ja from tco.oz_cfg where id = 1`)[0]?.ja;

/** Gutschein ist bezahlt: Mail vormerken (in derselben Transaktion). Ging sie schon einmal hinaus, kommt sie nicht noch einmal. */
export async function gueltigVormerken(tx: Db, id: number): Promise<void> {
  if (!await eingeschaltet(tx)) return;
  await tx`update tco.gs_gutscheine set mail_ab = now() + make_interval(mins => ${WARTEN_MINUTEN}) where id = ${id} and kaeufer_id is not null and mail_am is null`;
}

type Post = { vorlage: 'gutschein.bestellt' | 'gutschein.gueltig'; objekt: string; werte: Record<string, string>; anhaenge: MailAnhang[] };

/** Ergebnis: Adresse, an die es ging, oder warum nicht */
async function senden(db: Db, kaeuferId: string, p: Post, benutzer = 'system'): Promise<{ an: string } | { fehler: string }> {
  const an = await empfaengerVon(db, { benutzer_id: kaeuferId, kunde: null });
  const v = await vereinLesen(db);
  if (!an?.email) return { fehler: 'Zum Käufer ist keine E-Mail-Adresse hinterlegt.' };
  if (!v.n8n_mail_url) return { fehler: 'Der E-Mail-Versand ist nicht eingerichtet (Administration → Schnittstellen).' };
  const t = await mailtextFuellen(db, v, p.vorlage, { Name: an.name, ...p.werte });
  const r = await mailSenden(v, {
    modus: 'senden', anwendung: 'Gutscheine', objekt: p.objekt, an: an.email, benutzer, persoenlich: false,
    betreff: t.betreff, text: t.text, anhaenge: p.anhaenge,
    // Bestellung = Rechnung: geht immer hinaus, auch an als unzustellbar vermerkte Adressen
    sperre_ignorieren: p.vorlage === 'gutschein.bestellt',
  });
  return r.status === 'fehler' ? { fehler: `Die E-Mail an ${an.email} ging nicht hinaus: ${r.fehler ?? 'siehe E-Mail-Protokoll'}` } : { an: an.email };
}

const kaeuferVon = async (db: Db, id: number) => (await db`select kaeufer_id::text as id from tco.gs_gutscheine where id = ${id}`)[0]?.id as string | undefined;

/** Direkt nach der Bestellung, wenn eingeschaltet: Zahlungsdaten und Rechnung */
export async function bestelltMelden(db: Db, id: number): Promise<void> {
  if (await eingeschaltet(db)) await bestellmailSenden(db, id);
}

/** Für das Detail in der Verwaltung: an wen die Zahlungsdaten gingen bzw. gehen und wann zuletzt */
export async function bestellmailStand(db: Db, id: number): Promise<{ an: string | null; am: string | null }> {
  const [g] = await db`select kaeufer_id::text as kaeufer, bestellmail_am from tco.gs_gutscheine where id = ${id}`;
  const an = g?.kaeufer ? await empfaengerVon(db, { benutzer_id: g.kaeufer as string, kunde: null }) : null;
  return { an: an?.email ?? null, am: g?.bestellmail_am ? new Date(g.bestellmail_am as string).toISOString() : null };
}

/** Zahlungsdaten und Rechnung an den Käufer – automatisch oder von Hand (`benutzer`). Liefert die Adresse. */
export async function bestellmailSenden(db: Db, id: number, benutzer?: string): Promise<string> {
  const kaeufer = await kaeuferVon(db, id);
  const g = await gutscheinLesen(db, id);
  if (g.status !== 'BESTELLT' || !g.rgnr) throw new BusinessError(`Zu ${gutscheinTitel(g)} ist keine Zahlung offen – die Zahlungsdaten werden nur für unbezahlte Bestellungen verschickt.`);
  if (!kaeufer) throw new BusinessError('Zu dieser Bestellung ist kein Käufer mit Portalzugang gespeichert.');
  const u = await ueberweisung(db, { nummer: g.nummer, rgnr: g.rgnr, betrag: g.preis });
  const anhaenge: MailAnhang[] = [];
  try {
    const { rechnungPdfErzeugen } = await import('../halle/versand.js');
    anhaenge.push({ dateiname: `Rechnung-${g.rgnr}.pdf`, mime: 'application/pdf', inhalt: (await rechnungPdfErzeugen(db, await vereinLesen(db), g.rgnr)).pdf });
  } catch { /* ohne Rechnung: die Zahlungsdaten stehen im Text */ }
  const url = await portalUrl().catch(() => null);
  const r = await senden(db, kaeufer, {
    vorlage: 'gutschein.bestellt', objekt: g.nummer, anhaenge,
    werte: {
      Gutschein: gutscheinTitel(g), Wert: wertText(g), Rechnungsnummer: g.rgnr,
      Zahlungsdaten: [`Empfänger: ${u.empfaenger}`, `IBAN: ${u.iban}`, ...(u.bic ? [`BIC: ${u.bic}`] : []), `Betrag: ${eur(u.betrag)}`, `Verwendungszweck: ${u.zweck}`].join('\n'),
      Rechnung: anhaenge.length ? 'Die Rechnung hängt als PDF an. Den QR-Code darauf kannst du mit deiner Banking-App scannen.' : '',
      Danach: await eingeschaltet(db) ? 'Dann bekommst du eine zweite E-Mail.' : 'Dann findest du ihn im Portal unter „Meine Gutscheine“.',
      Portal: url ? `Die Zahlungsdaten findest du auch im Portal: ${url}${PFAD}` : '',
    },
  }, benutzer);
  if ('fehler' in r) throw new BusinessError(r.fehler);
  await db`update tco.gs_gutscheine set bestellmail_am = now() where id = ${id}`;
  return r.an;
}

/** Nach dem Zahlungseingang: Code und PDF, bei „für mich“ nur die Nachricht über das Guthaben */
async function gueltigMelden(db: Db, id: number): Promise<{ an: string } | { fehler: string }> {
  const kaeufer = await kaeuferVon(db, id);
  const g = await gutscheinLesen(db, id);
  if (!kaeufer) return { fehler: 'kein Käufer mit Portalzugang' };
  const url = await portalUrl().catch(() => null);
  const verschenken = g.status === 'AUSGESTELLT';
  const anhaenge: MailAnhang[] = verschenken
    ? [{ dateiname: `${gutscheinTitel(g)}.pdf`, mime: 'application/pdf', inhalt: await gutscheinPdf(await vereinLesen(db), g, url) }] : [];
  return senden(db, kaeufer, {
    vorlage: 'gutschein.gueltig', objekt: g.nummer, anhaenge,
    werte: {
      Gutschein: gutscheinTitel(g), Wert: wertText(g), GueltigBis: dat(g.gueltig_bis),
      Einloesen: verschenken
        ? [`Einlösecode: ${g.code}`, '', 'Der Gutschein hängt als PDF an. Du kannst ihn ausdrucken oder weiterschicken.',
          'Wer den Code hat, kann den Gutschein einlösen. Gib ihn deshalb nur an die Person weiter, für die er gedacht ist.',
          ...(url ? ['', `Hier wird er eingelöst: ${einloeseLink(url, g.code)}`] : [])].join('\n')
        : 'Das Guthaben ist dir gutgeschrieben. Du musst nichts einlösen, es wird mit deinen Hallenrechnungen verrechnet.',
      Portal: url ? `Deine Gutscheine im Portal: ${url}${PFAD}` : '',
    },
  });
}

/** Job: fällige Mails „Gutschein ist gültig“ verschicken. Ergebnis: Anzahl der verschickten. */
export async function gueltigSenden(db: Db, log?: (t: string) => void): Promise<number> {
  const an = await eingeschaltet(db);
  let n = 0;
  for (const x of await db`select id, nummer from tco.gs_gutscheine where mail_ab <= now() order by id`) {
    // erst abhaken, dann senden: ein zweiter Lauf schickt nicht doppelt, auch wenn der Versand hängt
    const [g] = await db`update tco.gs_gutscheine set mail_ab = null where id = ${x.id} and mail_ab is not null returning status`;
    if (!an || !g || !['AUSGESTELLT', 'EINGELOEST'].includes(g.status as string)) continue;
    try {
      const r = await gueltigMelden(db, Number(x.id));
      if ('an' in r) {
        await db`update tco.gs_gutscheine set mail_am = now(), versendet_am = coalesce(versendet_am, ${heute()}) where id = ${x.id}`;
        n++;
      } else log?.(`Gutschein ${x.nummer}: keine E-Mail an den Käufer. ${r.fehler}`);
    } catch (e) { log?.(`Gutschein ${x.nummer}: E-Mail an den Käufer fehlgeschlagen: ${(e as Error).message}`); }
  }
  return n;
}
