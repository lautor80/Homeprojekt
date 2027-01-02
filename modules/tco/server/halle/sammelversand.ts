import { BusinessError } from '../../../../server/src/errors.js';
import { type Db, type Verein } from '../verein.js';
import { condense } from '../format.js';
import { kontaktLesen, type Kontakt, type MailAbsender } from '../kommunikation.js';
import { adrnrErmitteln, positionenLesen, rechnungenLesen } from './daten.js';
import { mailTexte, mailVersand, NICHTS_ZU_ZAHLEN, ohneZahlbetrag, type Schreiber } from './versand.js';
import { rechnungenPerLastschrift } from './lastschrift.js';
import { sammelVorlageEigen } from './mailtext.js';

/**
 * Sammelversand von Hallenrechnungen (#29): alle Rechnungen „In Bearbeitung“ werden vorgeschlagen,
 * je Empfänger ist ersichtlich, ob eine E-Mail-Adresse gepflegt ist. Nach Auswahl und Freigabe wird
 * je Empfänger gedruckt (Ablage in Paperless) und per E-Mail versendet – mit den bestehenden Funktionen
 * des Einzelversands (mailVersand). Versandweg ist ausschließlich E-Mail.
 */

export interface VersandVorschlag {
  rgnr: string;
  kunde: string;
  name: string;
  adrnr: string | null;
  betrag: number;
  positionen: number;
  angelegt_am: string | null;
  /** gepflegte E-Mail-Adresse des Empfängers – leer, wenn keine vorhanden ist */
  email: string;
  vorname: string;
  /** war schon einmal versendet und wurde wieder eröffnet */
  wiedereroeffnet: boolean;
  /** Grund, weshalb die Rechnung nicht versendet werden kann (sonst null) */
  hinweis: string | null;
  /** Empfänger ist vom automatischen Versand (Job) ausgenommen – im Dialog weiter versendbar */
  sperre: boolean;
}

// ---------------------------------------------------------------- Sperre je Kunde: „nie automatisch versenden“ (Issue 680)
export interface VersandSperre { adrnr: string; name: string; grund: string; gesperrt_am: string; gesperrt_von: string | null }

export async function versandSperren(db: Db): Promise<VersandSperre[]> {
  return await db`select adrnr, name, grund, to_char(gesperrt_am at time zone 'Europe/Berlin', 'YYYY-MM-DD') as gesperrt_am, gesperrt_von
                    from tco.halle_versand_sperre order by name, adrnr` as unknown as VersandSperre[];
}

/** Sperre setzen (mit Grund) oder aufheben; der Name kommt aus dem Mitglieder- bzw. Kundenstamm */
export async function versandSperreSetzen(tx: Db, d: { adrnr: string; gesperrt: boolean; grund?: string; benutzer: string }): Promise<{ text: string }> {
  if (!d.gesperrt) {
    await tx`delete from tco.halle_versand_sperre where adrnr = ${d.adrnr}`;
    return { text: 'Sperre aufgehoben – der Job versendet wieder automatisch' };
  }
  const k = await kontaktLesen(tx, d.adrnr);
  if (!k) throw new BusinessError('Zu dieser Adressnummer gibt es weder ein Mitglied noch einen Kunden');
  const name = condense(`${k.vorname} ${k.nachname}`);
  await tx`insert into tco.halle_versand_sperre (adrnr, name, grund, gesperrt_von) values (${d.adrnr}, ${name}, ${d.grund?.trim() ?? ''}, ${d.benutzer})
           on conflict (adrnr) do update set name = excluded.name, grund = excluded.grund, gesperrt_am = now(), gesperrt_von = excluded.gesperrt_von`;
  return { text: `${name}: wird vom Job nicht mehr automatisch versendet` };
}

/** alle Rechnungen im Status „In Bearbeitung“ mit Empfänger und E-Mail-Adresse */
export async function versandVorschlag(db: Db): Promise<VersandVorschlag[]> {
  const rechnungen = await rechnungenLesen(db, { status: ['1'], druckVon: null, druckBis: null, buchungen: false });
  const kontakte = new Map<string, Kontakt | null>();
  const sperren = new Set((await db`select adrnr from tco.halle_versand_sperre`).map((x) => x.adrnr as string));
  const out: VersandVorschlag[] = [];
  for (const r of rechnungen) {
    const adrnr = r.adrnr ?? await adrnrErmitteln(db, r.kunde);
    if (adrnr && !kontakte.has(adrnr)) kontakte.set(adrnr, await kontaktLesen(db, adrnr));
    const k = adrnr ? kontakte.get(adrnr) ?? null : null;
    const email = k?.email?.trim() ?? '';
    const hinweis = !k ? 'Keine Kundendaten – der Name passt zu keinem Mitglied und keinem Kunden'
      : !r.anzahl ? 'Rechnung hat keine Positionen'
        : !email ? 'Keine E-Mail-Adresse gepflegt'
          : null;
    out.push({
      rgnr: r.rgnr_txt, kunde: r.kunde, name: k ? condense(`${k.vorname} ${k.nachname}`) || r.kunde : r.kunde, adrnr: adrnr ?? null,
      betrag: Number(r.betrag), positionen: r.anzahl, angelegt_am: r.angelegt_am, email, vorname: k?.vorname ?? '',
      wiedereroeffnet: r.wiedereroeffnet, hinweis, sperre: !!adrnr && sperren.has(adrnr),
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, 'de') || a.rgnr.localeCompare(b.rgnr));
}

/** Platzhalter im Text der Sammel-E-Mail – je Empfänger ersetzt */
export const MAIL_PLATZHALTER = { vorname: '{Vorname}', nummer: '{Rechnungsnummer}' } as const;

/** Standardtext der Sammel-E-Mail als Vorlage mit Platzhaltern */
export const sammelMailVorlage = (v: Verein) => mailTexte(v, MAIL_PLATZHALTER.vorname, [MAIL_PLATZHALTER.nummer]);
/** Vorlage für den Dialog: der unter Einstellungen → E-Mail-Texte festgelegte Text des Vereins, sonst der Standardtext */
export const sammelMailVorlageLesen = async (db: Db, v: Verein) => (await sammelVorlageEigen(db)) ?? sammelMailVorlage(v);

const fuellen = (s: string, vorname: string, rgnrs: string[]) =>
  s.replaceAll(MAIL_PLATZHALTER.vorname, vorname || 'zusammen').replaceAll(MAIL_PLATZHALTER.nummer, rgnrs.join(', '));
const gleich = (a: string, b: string) => a.replace(/\r\n/g, '\n').trim() === b.replace(/\r\n/g, '\n').trim();

export interface VersandZeile { quelle: string; ok: boolean; text: string; rgnrs: string[] }

/**
 * Freigegebene Rechnungen drucken und per E-Mail versenden – je Empfänger eine E-Mail mit allen
 * seinen gewählten Rechnungen. Fehler eines Empfängers halten die übrigen nicht auf; das Ergebnis
 * ist ein Protokoll je Empfänger. Betreff und Text kommen als Vorlage mit Platzhaltern aus dem Dialog; unverändert
 * (oder ohne Angabe) gilt der Standardtext mit Einzahl/Mehrzahl je nach Anzahl der Rechnungen.
 * `absender` (Job, Issue 680): fester Absender statt des angemeldeten Benutzers.
 */
export async function sammelversand(db: Db, v: Verein, w: Schreiber, d: { rgnrs: string[]; benutzer: string; betreff?: string; text?: string; absender?: MailAbsender }): Promise<VersandZeile[]> {
  // Text des Vereins (Einstellungen → E-Mail-Texte) gilt wie ein im Dialog geänderter Text: je Empfänger gefüllt, ohne Einzahl/Mehrzahl
  const vereinstext = await sammelVorlageEigen(db);
  const vorlage = vereinstext ?? sammelMailVorlage(v);
  const eigen = { betreff: d.betreff ?? vorlage.betreff, text: d.text ?? vorlage.text };
  const geaendert = !!vereinstext || !gleich(eigen.betreff, vorlage.betreff) || !gleich(eigen.text, vorlage.text);
  const gewaehlt = [...new Set(d.rgnrs)];
  const vorschlag = new Map((await versandVorschlag(db)).map((x) => [x.rgnr, x]));
  const zeilen: VersandZeile[] = [];
  const gruppen = new Map<string, VersandVorschlag[]>();
  for (const rgnr of gewaehlt) {
    const x = vorschlag.get(rgnr);
    if (!x) {
      zeilen.push({ quelle: rgnr, ok: false, text: `Rechnung ${rgnr} ist nicht (mehr) im Status „In Bearbeitung“ – nicht versendet`, rgnrs: [rgnr] });
    } else if (x.hinweis) {
      zeilen.push({ quelle: `${x.name} (${rgnr})`, ok: false, text: `${x.hinweis} – nicht versendet`, rgnrs: [rgnr] });
    } else {
      const key = `${x.adrnr}|${x.email.toLowerCase()}`;
      gruppen.set(key, [...(gruppen.get(key) ?? []), x]);
    }
  }
  for (const liste of gruppen.values()) {
    const rgnrs = liste.map((x) => x.rgnr);
    const { name, email, vorname } = liste[0];
    const quelle = `${name} (${rgnrs.join(', ')})`;
    try {
      // Positionen müssen druckbar sein, bevor die erste Rechnung des Empfängers gedruckt wird
      for (const rgnr of rgnrs) {
        if (!(await positionenLesen(db, rgnr)).length) throw new Error(`Rechnung ${rgnr} hat keine Positionen`);
      }
      const nichts = await ohneZahlbetrag(db, rgnrs);
      const { betreff, text } = geaendert
        ? { betreff: fuellen(eigen.betreff, vorname, rgnrs), text: fuellen(eigen.text, vorname, rgnrs) + (nichts ? `\n\n${NICHTS_ZU_ZAHLEN}` : '') }
        : mailTexte(v, vorname, rgnrs, null, null, await rechnungenPerLastschrift(db, v, rgnrs), nichts);
      const r = await mailVersand(db, v, w, { rgnrs, an: email, betreff, text, neudruck: true, entwurf: false, benutzer: d.benutzer, absender: d.absender });
      zeilen.push({ quelle, ok: r.status === 'gesendet', text: [r.text, ...r.warnungen].join(' · '), rgnrs });
    } catch (e) {
      zeilen.push({ quelle, ok: false, text: (e as Error).message, rgnrs });
    }
  }
  return zeilen;
}
