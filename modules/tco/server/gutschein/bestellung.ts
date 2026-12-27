import QRCode from 'qrcode';
import { BusinessError } from '../../../../server/src/errors.js';
import { paperless, plAktiv, vereinLesen, type Db, type Verein } from '../verein.js';
import { heute } from '../format.js';
import { girocode } from '../pdf/layout.js';
import { rechnungAnlegen } from '../halle/daten.js';
import { paperlessNotiz, rechnungDrucken, type Schreiber } from '../halle/versand.js';
import { anPerson, ausstellen, einstellungLesen, sperren, zehnerkarteVorgaben } from './logik.js';
import { ZEHNERKARTE_STUNDEN, artText } from './regeln.js';

/**
 * Gutschein bestellen und überweisen (Mein Bereich → Meine Gutscheine → Gutschein kaufen, Weg „Überweisung“).
 *
 *  1. bestellen: Gutschein mit Stand BESTELLT (gilt noch nicht: kein Code, kein PDF, nicht einlösbar) und im Hintergrund eine
 *     Rechnung über den Kaufpreis – versendet, Zahlart Überweisung, eine Position auf dem Erlöskonto des Gutscheins bzw. der
 *     Zehnerkarte. Der Käufer bekommt Empfänger, IBAN, Betrag, Verwendungszweck (mit der Rechnungsnummer) und den GiroCode.
 *  2. Zahlungseingang: Der Bankimport erkennt die Rechnungsnummer im Verwendungszweck und schlägt die Rechnung vor; mit der
 *     Zuordnung im FI-Beleg ist die Rechnung bezahlt und der Gutschein gültig (fi/buchen.ts → bestellungBezahlt) – „für mich“
 *     gleich als eingelöstes Guthaben des Käufers. Wird die Zuordnung zurückgenommen, ist er wieder nur bestellt (solange
 *     nichts davon verbraucht ist).
 *  3. Keine Zahlung: Die Verwaltung storniert die Bestellung – die Rechnung wird ausgebucht. Gemahnt wird eine Bestellung nicht.
 *
 * Paperless (wie bei Hallenrechnungen, Kontext „Hallenrechnung“ – Dokumenttyp, Speicherpfad, Korrespondent, Felder Betrag und
 * DOKID): Die Rechnung wird direkt nach der Bestellung gedruckt und abgelegt (rechnungAblegen); beim Zahlungseingang verknüpft
 * die FI-Zuordnung das Dokument und meldet Belegnummer und SAP – keine neue Version. Storno: Begründung als Notiz am Dokument,
 * Feld „SAP“ = true, damit es nicht mehr als offener Beleg vorgeschlagen wird (stornoMelden).
 */

export interface Bestellwunsch { art: 'WERT' | 'STUNDEN'; wert?: number | null; fuer?: string | null; von?: string | null; widmung?: string | null; fuer_mich?: boolean }
export interface Kaeufer { benutzerId: string; adrnr: string; name: string; kunde: string }
export interface Ueberweisung { nummer: string; rgnr: string; betrag: number; empfaenger: string; iban: string; bic: string | null; zweck: string; qr: string }

/** Verwendungszweck: die Rechnungsnummer erkennt der Bankimport (keine Gutscheinnummer – „G-2026-004“ sähe aus wie Rechnung 2026_004) */
export const zweckText = (rgnr: string) => `Rechnung ${rgnr} Gutschein TC Oberthal`;

/** Überweisungsdaten mit GiroCode für eine Bestellung */
export async function ueberweisung(db: Db, g: { nummer: string; rgnr: string; betrag: number }): Promise<Ueberweisung> {
  const v = await vereinLesen(db);
  if (!v.iban) throw new BusinessError('Die Bankverbindung des Vereins fehlt (Stammdaten) – bitte beim Verein melden.');
  const zweck = zweckText(g.rgnr);
  const epc = girocode(v, g.betrag, zweck);
  return {
    nummer: g.nummer, rgnr: g.rgnr, betrag: g.betrag, empfaenger: v.name, iban: v.iban, bic: v.bic, zweck,
    qr: await QRCode.toDataURL(epc, { errorCorrectionLevel: 'M', margin: 2, width: 360 }),
  };
}

/** Bestellung anlegen: Gutschein BESTELLT + Rechnung im Hintergrund. Grenzen für den Wert aus den Einstellungen. */
export async function bestellen(tx: Db, w: Bestellwunsch, k: Kaeufer, grenzen: { min: number; max: number }): Promise<{ id: number; text: string; ueberweisung: Ueberweisung }> {
  let wert: number, preis: number, konto: string, prodKey: string | null = null;
  if (w.art === 'STUNDEN') {
    const z = await zehnerkarteVorgaben(tx);
    wert = ZEHNERKARTE_STUNDEN; preis = z.preis; konto = z.konto;
    const [c] = await tx`select zehnerkarte_prod_key as k from tco.gs_cfg where id = 1`;
    prodKey = (c?.k as string | null) ?? null;
  } else {
    wert = Number(w.wert);
    if (!Number.isFinite(wert) || wert <= 0 || wert % 1 !== 0) throw new BusinessError('Bitte den Wert des Gutscheins in ganzen Euro angeben.');
    if (wert < grenzen.min || wert > grenzen.max) throw new BusinessError(`Gutscheine gibt es von ${grenzen.min.toLocaleString('de-DE')} bis ${grenzen.max.toLocaleString('de-DE')} €.`);
    const e = await einstellungLesen(tx);
    if (!e.konto) throw new BusinessError('Gutscheine können gerade nicht bestellt werden (Erlöskonto fehlt) – bitte beim Verein melden.');
    preis = wert; konto = e.konto;
  }
  if (!(preis > 0)) throw new BusinessError('Der Gutschein hat keinen Preis – bitte beim Verein melden.');

  const id = await ausstellen(tx, {
    art: w.art, wert, preis, konto, fuer: w.fuer, von: w.von, widmung: w.widmung, zahlart: 'UEBERWEISUNG', kaeufer_id: k.benutzerId,
    adrnr: w.fuer_mich ? k.adrnr : null, bestellt: true,
  }, k.name || 'Bestellung');
  const [g] = await tx`select nummer from tco.gs_gutscheine where id = ${id}`;
  const nummer = g.nummer as string;

  // Rechnung im Hintergrund: gleich „versendet“ (nicht mehr änderbar, keine Verrechnung von Guthaben), Zahlart Überweisung
  const rgnr = await rechnungAnlegen(tx, k.kunde || k.name.toUpperCase());
  const text = `${artText(w.art, wert)} ${nummer}${w.art === 'WERT' ? ` über ${wert} €` : ''}`.slice(0, 120);
  await tx`insert into tco.rgpos (rgnr_txt, rgpos, datum, dauer, prod_key, preis, description, erloeskonto)
           values (${rgnr}, 1, ${heute()}, '1', ${prodKey}, ${preis}, ${text}, ${konto})`;
  await tx`update tco.rgkopf set betrag = ${preis}, adrnr = ${k.adrnr}, status = '3', versendet = ${heute()}, zahlart = 'UEBERWEISUNG' where rgnr_txt = ${rgnr}`;
  await tx`update tco.gs_gutscheine set rgnr_txt = ${rgnr} where id = ${id}`;

  return {
    id, text: `${artText(w.art, wert)} ${nummer} bestellt – gültig wird er, sobald deine Überweisung eingegangen ist.`,
    ueberweisung: await ueberweisung(tx, { nummer, rgnr, betrag: preis }),
  };
}

/**
 * Zahlungseingang: Rechnung im Hintergrund ist bezahlt (Zuordnung im FI-Beleg) → Gutschein gültig. Für den Käufer selbst bestellt
 * („für mich“): gleich eingelöst und mit seinen offenen Rechnungen verrechnet. Liefert einen Hinweis für die Meldung.
 */
export async function bestellungBezahlt(tx: Db, rgnr: string, datum: string): Promise<string | null> {
  const [x] = await tx`select id from tco.gs_gutscheine where rgnr_txt = ${rgnr} and status = 'BESTELLT'`;
  if (!x) return null;
  const g = (await sperren(tx, { id: Number(x.id) }))!;
  const fuer = g.adrnr as string | null;
  await tx`update tco.gs_gutscheine set status = 'AUSGESTELLT', adrnr = null, bezahlt_am = ${datum} where id = ${g.id}`;
  if (fuer) await anPerson(tx, { ...g, status: 'AUSGESTELLT', adrnr: null }, fuer, 'Zahlungseingang');
  await (await import('./mail.js')).gueltigVormerken(tx, Number(g.id));
  return `Gutschein ${g.nummer} ist bezahlt und jetzt gültig${fuer ? ' (dem Käufer gutgeschrieben)' : ''}.`;
}

/** Zuordnung zurückgenommen (Storno im FI): wieder nur bestellt – nicht, wenn vom Guthaben schon etwas verbraucht ist */
export async function bestellungOffen(tx: Db, rgnr: string): Promise<void> {
  const [g] = await tx`select id, status, adrnr, (select count(*) from tco.gs_bewegungen b where b.gutschein_id = g.id)::int as n
                         from tco.gs_gutscheine g where rgnr_txt = ${rgnr} and status in ('AUSGESTELLT', 'EINGELOEST')`;
  if (!g || g.n > 0) return;
  await tx`update tco.gs_gutscheine set status = 'BESTELLT', bezahlt_am = null, mail_ab = null, inhaber = null, eingeloest_am = null, eingeloest_von = null where id = ${g.id}`;
}

/**
 * Rechnung im Hintergrund drucken und in Paperless ablegen – wie eine Hallenrechnung (rechnungDrucken: Kontext „Hallenrechnung“,
 * Felder Betrag und DOKID, Dokumentnummer an der Rechnung). Scheitert Paperless, bleibt die Bestellung gültig; die Rechnung lässt
 * sich dann unter Hallenrechnungen erneut drucken. Liefert Warnungen.
 */
export async function rechnungAblegen(db: Db, rgnr: string, w: Schreiber, v?: Verein): Promise<string[]> {
  try {
    const r = await rechnungDrucken(db, v ?? await vereinLesen(db), rgnr, w);
    return r.docId || !plAktiv(v ?? await vereinLesen(db)) ? r.warnungen : [...r.warnungen, r.message];
  } catch (e) {
    return [`Rechnung ${rgnr} nicht nach Paperless übertragen (unter Hallenrechnungen erneut drucken): ${(e as Error).message}`];
  }
}

/**
 * Gutschein mit Rechnung im Hintergrund storniert: Begründung als Notiz am Paperless-Dokument der Rechnung und Feld „SAP“ = true
 * (kein Vorschlag mehr als offener Beleg). Ohne Rechnung bzw. ohne Dokument nichts zu tun. Liefert Warnungen.
 */
export async function stornoMelden(db: Db, id: number, grund: string, wer: string): Promise<string[]> {
  const [g] = await db`select g.nummer, g.rgnr_txt, k.doknr from tco.gs_gutscheine g join tco.rgkopf k on k.rgnr_txt = g.rgnr_txt where g.id = ${id}`;
  if (!g?.doknr) return [];
  const v = await vereinLesen(db);
  if (!plAktiv(v)) return [];
  const warn: string[] = [];
  const n = await paperlessNotiz(v, g.doknr, `Gutschein ${g.nummer} storniert am ${heute().split('-').reverse().join('.')} durch ${wer}. Begründung: ${grund.trim()}`);
  if (n) warn.push(n);
  try {
    warn.push(...(await paperless(v).metadatenSetzen(Number(g.doknr), { customFields: { [v.fi_feld_sap]: true as never } })));
  } catch (e) {
    warn.push(`Paperless-Feld „${v.fi_feld_sap}“ nicht gesetzt: ${(e as Error).message}`);
  }
  return warn;
}
