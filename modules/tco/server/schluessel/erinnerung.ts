/**
 * Hallenschlüssel: an die Rückgabe erinnern (02.01.2027, Torsten) – einzeln und von Hand aus dem Vorgang.
 *
 *  - drei Vorlagen (ausgetreten, Hallennutzer, inaktives Mitglied), Standardtexte änderbar unter Einstellungen → E-Mail-Texte;
 *    vor dem Senden wählt der Absender die Vorlage und passt Betreff und Text an
 *  - der Satz zum Pfand steht nur im Text, wenn das Pfand nachweislich hinterlegt ist: nicht stornierte FI-Buchung am Vorgang
 *    oder bezahlte Hallenrechnung. Der Betrag am Vorgang allein reicht nicht.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import { mailVerfuegbar } from '../../../../server/src/lib/mail.js';
import { vornameAusAnzeigename } from '../../../../server/src/lib/name.js';
import { condense } from '../format.js';
import { istHalle } from '../halle/daten.js';
import { emailUnzustellbar, kontaktLesen, zuidAusAdrnr } from '../kommunikation.js';
import { mailtextFuellen } from '../mailtexte.js';
import type { Db, Verein } from '../verein.js';
import { vorgangLesen } from './logik.js';
import { ERINNERUNG, erinnerungVorschlag, pfandSatz, type ErinnerungArt } from './regeln.js';

export interface PfandStand { hinterlegt: boolean; betrag: number | null; grund: string }

/** Ist das Pfand zu dieser Ausgabe wirklich eingegangen? */
export async function pfandStand(db: Db, v: { pfand: number | null; internenr: string | null; rgnr: string | null }): Promise<PfandStand> {
  const betrag = Number(v.pfand ?? 0);
  if (!(betrag > 0)) return { hinterlegt: false, betrag: null, grund: 'kein Pfand am Vorgang' };
  if (v.internenr) {
    const [b] = await db`select 1 from tco.fibuchungen b where b.internenr = ${v.internenr} and b.storno_zu is null
                            and not exists (select 1 from tco.fibuchungen s where s.storno_zu = b.internenr) limit 1`;
    if (b) return { hinterlegt: true, betrag, grund: `FI-Buchung ${v.internenr}` };
  }
  if (v.rgnr) {
    // in eine andere Rechnung zusammengefasst (Status 7): maßgeblich ist die aufnehmende Rechnung
    const [r] = await db`select coalesce(z.rgnr_txt, k.rgnr_txt) as rgnr, coalesce(z.status, k.status) as status
                           from tco.rgkopf k left join tco.rgkopf z on k.status = '7' and z.rgnr_txt = k.zusammengefasst_in where k.rgnr_txt = ${v.rgnr}`;
    if (r?.status === '4') return { hinterlegt: true, betrag, grund: `Hallenrechnung ${r.rgnr} bezahlt` };
    return { hinterlegt: false, betrag, grund: `Hallenrechnung ${r?.rgnr ?? v.rgnr} ist noch nicht vollständig bezahlt` };
  }
  return { hinterlegt: false, betrag, grund: v.internenr ? `FI-Buchung ${v.internenr} ist storniert` : 'keine Zahlung gefunden' };
}

/** letzte (oder nächste geplante) Hallenbuchung der Person – Buchungen tragen den Namen, bei Kunden auch den EP3-Alias */
async function letzteBuchung(db: Db, v: Verein, adrnr: string, name: string): Promise<string | null> {
  const namen = [condense(name)];
  if (adrnr.startsWith('99')) namen.push(...(await db`select zalias from tco.kunden where zuid = ${zuidAusAdrnr(adrnr)}`).map((k) => condense(k.zalias as string)));
  // „ß“: EP3 schreibt teils „SS“, Postgres lässt es stehen – beide Schreibweisen suchen
  const suche = namen.flatMap((n) => [n, n.toUpperCase()]);
  const rows = await db`select platz, max(datum)::text as datum from tco.bookings
                         where coalesce(status, '') not in ('2', '4') and (upper(trim(kunde)) in (select upper(n) from unnest(${suche}::text[]) n) or upper(trim(spieler)) in (select upper(n) from unnest(${suche}::text[]) n)) group by platz`;
  // ältere Buchungen ohne Platz stammen aus der Hallenabrechnung
  return rows.filter((r) => !r.platz || istHalle(r.platz as string, v)).map((r) => r.datum as string).sort().pop() ?? null;
}

async function grundlage(db: Db, id: number) {
  const v = await vorgangLesen(db, id) as unknown as {
    nummer: string; adrnr: string; person: string; datum: string; pfand: number | null; internenr: string | null; rgnr: string | null; austritt: string | null; ausgegeben: boolean;
  };
  if (!v.ausgegeben) throw new BusinessError('Erinnern lässt sich nur an einen Schlüssel, der noch ausgegeben ist.');
  return { v, k: await kontaktLesen(db, v.adrnr) };
}

/** Vorbelegung des Dialogs: Empfänger, Pfand, letzte Hallenbuchung, letzte Erinnerung und die drei fertigen Texte */
export async function erinnerungLesen(db: Db, verein: Verein, id: number, absender: string) {
  const { v, k } = await grundlage(db, id);
  const pfand = await pfandStand(db, v);
  const werte = { Vorname: k?.vorname || v.person, Pfandsatz: pfand.hinterlegt ? pfandSatz(pfand.betrag!) : '', Absender: vornameAusAnzeigename(absender) };
  const vorlagen = [];
  for (const art of Object.keys(ERINNERUNG) as ErinnerungArt[]) {
    const t = await mailtextFuellen(db, verein, `schluessel.erinnerung.${art.toLowerCase()}`, werte);
    vorlagen.push({ art, name: ERINNERUNG[art], betreff: t.betreff, text: t.text.replace(/[ \t]+$/gm, '') });
  }
  const [letzte] = await db`select am, von from tco.schluessel_verlauf where vorgang_id = ${id} and aktion = 'ERINNERUNG' order by am desc, id desc limit 1`;
  const email = k?.email || null;
  const grund = !email ? 'Es ist keine E-Mail-Adresse hinterlegt.'
    : await emailUnzustellbar(db, email) ? `Die Adresse ${email} ist als unzustellbar vermerkt.`
      : !(await mailVerfuegbar()) ? 'Der E-Mail-Versand ist nicht eingerichtet (Administration → Schnittstellen).' : null;
  return {
    person: v.person, email, grund, pfand, vorlagen, vorschlag: erinnerungVorschlag(v),
    letzte_buchung: await letzteBuchung(db, verein, v.adrnr, k ? `${k.vorname} ${k.nachname}` : v.person),
    letzte_erinnerung: letzte ? { am: letzte.am as Date, von: letzte.von as string } : null,
  };
}

/** Empfänger beim Senden erneut prüfen – der Schlüssel kann inzwischen zurück sein */
export async function erinnerungEmpfaenger(db: Db, id: number): Promise<{ an: string; nummer: string; person: string }> {
  const { v, k } = await grundlage(db, id);
  if (!k?.email) throw new BusinessError(`Für ${v.person} ist keine E-Mail-Adresse hinterlegt.`);
  return { an: k.email, nummer: v.nummer, person: v.person };
}
