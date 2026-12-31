import { randomBytes } from 'node:crypto';
import { BusinessError } from '../../../../server/src/errors.js';
import { withChange } from '../../../../server/src/db.js';
import { portalUrl } from '../../../../server/src/kennwort.js';
import { verbindungLesen, type Verbindung } from '../../../../server/src/lib/verbindungen.js';
import { DB, type Db } from '../verein.js';
import { condense, heute } from '../format.js';
import { umsaetzeBuchen } from '../fi/buchen.js';
import { teilnahmeKonto } from '../fi/kontenfindung-werte.js';
import { nachbuchungsDatum, zahlungsUmsaetze } from '../fi/onlineposten.js';
import { eventLesen } from '../kalender/logik.js';
import { ausstellen, einstellungLesen as gsEinstellung, zehnerkarteVorgaben } from '../gutschein/logik.js';
import { ZEHNERKARTE_STUNDEN, artText } from '../gutschein/regeln.js';
import { ANBIETER_TEXT, VERBINDUNG, adapter, type Abruf, type Anbieter } from './anbieter.js';
import {
  AUFGEBEN_STUNDEN, FEHLVERSUCH_TEXT, NACHFASSEN_TAGE, STATUS_TEXT, ZIEL_TEXT, buchungstext, cent, gutscheinWertFehler, nurFehlversuch, referenz, sitzungLaeuft, standAuswerten, vorkasseVerfallen,
  type Status, type VorkasseArt, type Ziel,
} from './regeln.js';
import { folgebuchungSuchen, nachZahlung, vorkasseFreigeben, vorkasseRechnung } from '../platz/vorkasse.js';

/**
 * Online-Zahlung (Echtzeit) über SumUp und PayPal – Datenbank und Ablauf.
 *
 *  1. starten: prüft, was bezahlt werden soll (eigene Rechnung, eigene Teilnahmegebühr, Gutschein-Kauf), legt die Zahlung beim
 *     Anbieter an und liefert die Adresse seiner Bezahlseite. Je Rechnung bzw. Gebühr läuft höchstens eine Bezahlseite.
 *  2. pruefen: fragt den Stand beim Anbieter ab (Rücksprung, Webhook, Job „Online-Zahlungen prüfen“) – nie gilt der Rücksprung
 *     selbst als Zahlung. Bezahlt nur mit genau dem Betrag in EUR.
 *  3. abschliessen (bei „bezahlt“, in derselben Transaktion): Buchung in FI auf das Verrechnungskonto des Anbieters – je Rechnung
 *     eine Buchung mit Rechnungsnummer und Referenz TCO-OZ-…, ausgeglichen mit der Auszahlung (fi/onlineposten.ts) – gegen
 *     – Rechnung: Hallenmiete mit Rechnungsbezug (die Buchung teilt nach den Erlöskonten auf, Rechnung „bezahlt“),
 *     – Teilnahmegebühr: Erlöskonto der Veranstaltung, Forderung „bezahlt“ (Zahlweg ONLINE) – auch ohne vorher gestellte Forderung,
 *     – Gutschein-Kauf: Erlöskonto des Gutscheins; der Gutschein wird ausgestellt (Zahlart ONLINE), der Käufer sieht Code und PDF.
 *     Geht das nicht (Rechnung inzwischen anders bezahlt, Periode abgeschlossen …), bleibt die Zahlung „bezahlt“ mit einem
 *     Klärungsgrund – der Kassenwart bucht von Hand oder erstattet beim Anbieter.
 */

export interface Cfg {
  sumup_aktiv: boolean; paypal_aktiv: boolean; konto_sumup: string | null; konto_paypal: string | null;
  rechnung: boolean; gutschein: boolean; veranstaltung: boolean; gutschein_min: number; gutschein_max: number; hinweis: string | null;
  /** Gutschein-Kauf per Bestellung mit Überweisung (GiroCode) – unabhängig von SumUp/PayPal */
  gutschein_ueberweisung: boolean;
  /** E-Mails an den Käufer: Zahlungsdaten nach der Bestellung, Gutschein nach dem Zahlungseingang (gutschein/mail.ts) */
  gutschein_mail: boolean;
  /** Vorkasse für Hallenbuchungen von Hallennutzern ohne Mitgliedschaft (platz/vorkasse.ts) und Zahlungsfrist in Minuten */
  vorkasse: VorkasseArt; vorkasse_minuten: number;
  /** Vorkasse für alle Buchenden (auch Mitglieder), die in diesem Zeitraum buchen – beide leer = aus (Tage als JJJJ-MM-TT) */
  vorkasse_alle_von: string | null; vorkasse_alle_bis: string | null;
  /** „gleich online bezahlen“ bei jeder Hallenbuchung als Option neben der Rechnung anbieten */
  vorkasse_wahl: boolean;
}
export const ANBIETER: Anbieter[] = ['SUMUP', 'PAYPAL'];

export async function cfgLesen(db: Db): Promise<Cfg> {
  const [c] = await db`select sumup_aktiv, paypal_aktiv, konto_sumup, konto_paypal, rechnung, gutschein, veranstaltung, gutschein_ueberweisung, gutschein_mail,
                              vorkasse, vorkasse_minuten, vorkasse_alle_von::text as vorkasse_alle_von, vorkasse_alle_bis::text as vorkasse_alle_bis, vorkasse_wahl, gutschein_min::float8 as gutschein_min, gutschein_max::float8 as gutschein_max, hinweis from tco.oz_cfg where id = 1`;
  return {
    sumup_aktiv: !!c?.sumup_aktiv, paypal_aktiv: !!c?.paypal_aktiv, konto_sumup: condense(c?.konto_sumup ?? '') || null, konto_paypal: condense(c?.konto_paypal ?? '') || null,
    rechnung: c?.rechnung ?? true, gutschein: c?.gutschein ?? false, veranstaltung: c?.veranstaltung ?? true, gutschein_ueberweisung: c?.gutschein_ueberweisung ?? true, gutschein_mail: !!c?.gutschein_mail,
    gutschein_min: Number(c?.gutschein_min ?? 10), gutschein_max: Number(c?.gutschein_max ?? 300), hinweis: c?.hinweis ?? null,
    vorkasse: (c?.vorkasse as VorkasseArt | undefined) ?? 'AUS', vorkasse_minuten: Number(c?.vorkasse_minuten ?? 30),
    vorkasse_alle_von: c?.vorkasse_alle_von ?? null, vorkasse_alle_bis: c?.vorkasse_alle_bis ?? null, vorkasse_wahl: !!c?.vorkasse_wahl,
  };
}

const kontoDa = async (tx: Db, k: string | null, was: string) => {
  if (!k) return;
  const [da] = await tx`select 1 from tco.fikonten where konto = ${k}`;
  if (!da) throw new BusinessError(`${was}: Konto ${k} gibt es im Kontenstamm nicht.`);
};

export async function cfgSichern(tx: Db, c: Cfg): Promise<void> {
  const konto_sumup = condense(c.konto_sumup ?? '') || null, konto_paypal = condense(c.konto_paypal ?? '') || null;
  await kontoDa(tx, konto_sumup, 'SumUp'); await kontoDa(tx, konto_paypal, 'PayPal');
  if (c.sumup_aktiv && !konto_sumup) throw new BusinessError('Bitte für SumUp das Verrechnungskonto angeben – sonst lässt sich die Zahlung nicht buchen.');
  if (c.paypal_aktiv && !konto_paypal) throw new BusinessError('Bitte für PayPal das Verrechnungskonto angeben – sonst lässt sich die Zahlung nicht buchen.');
  for (const [k, name] of [[konto_sumup, 'SumUp'], [konto_paypal, 'PayPal']] as const) {
    if (k === KONTO_HALLENMIETE) {
      throw new BusinessError(`Das Verrechnungskonto für ${name} darf nicht das Erlöskonto Hallenmiete (${KONTO_HALLENMIETE}) sein – üblich ist der Geldtransit 1360.`);
    }
  }
  if (!(c.gutschein_min > 0) || c.gutschein_max < c.gutschein_min) throw new BusinessError('Bitte Mindest- und Höchstwert der Gutscheine prüfen.');
  const vorkasse: VorkasseArt = c.vorkasse ?? 'AUS';
  const minuten = Math.round(Number(c.vorkasse_minuten ?? 30));
  if (!(minuten >= 10 && minuten <= 1440)) throw new BusinessError('Die Zahlungsfrist der Vorkasse muss zwischen 10 und 1440 Minuten liegen.');
  const alleVon = c.vorkasse_alle_von || null, alleBis = c.vorkasse_alle_bis || null, wahl = !!c.vorkasse_wahl;
  if (alleVon && alleBis && alleBis < alleVon) throw new BusinessError('Vorkasse für alle: „bis“ liegt vor „von“ – bitte den Zeitraum prüfen.');
  if ((vorkasse !== 'AUS' || alleVon || alleBis || wahl) && !c.sumup_aktiv && !c.paypal_aktiv) throw new BusinessError('Vorkasse braucht einen eingeschalteten Anbieter (SumUp oder PayPal) – sonst kann niemand bezahlen.');
  await tx`update tco.oz_cfg set sumup_aktiv = ${c.sumup_aktiv}, paypal_aktiv = ${c.paypal_aktiv}, konto_sumup = ${konto_sumup}, konto_paypal = ${konto_paypal},
             rechnung = ${c.rechnung}, gutschein = ${c.gutschein}, veranstaltung = ${c.veranstaltung}, gutschein_ueberweisung = ${c.gutschein_ueberweisung}, gutschein_mail = ${!!c.gutschein_mail},
             gutschein_min = ${c.gutschein_min}, gutschein_max = ${c.gutschein_max}, hinweis = ${c.hinweis?.trim() || null},
             vorkasse = ${vorkasse}, vorkasse_minuten = ${minuten}, vorkasse_alle_von = ${alleVon}, vorkasse_alle_bis = ${alleBis}, vorkasse_wahl = ${wahl} where id = 1`;
}

/** Gegenkonto der Hallenrechnung (das Buchen teilt nach den Erlöskonten der Rechnung auf) – nie zugleich Verrechnungskonto */
export const KONTO_HALLENMIETE = '8003';
/**
 * Bezahlt, aber die Buchung in FI ging nicht (Verrechnungskonto fehlt oder ist das Erlöskonto, Periode geschlossen …): Das liegt
 * nicht am Kunden. Das Portal holt die Verbuchung selbst nach, sobald sie möglich ist (buchungenNachholen).
 */
export class BuchungFehler extends BusinessError {}
export const kontoVon = (c: Cfg, a: Anbieter) => (a === 'SUMUP' ? c.konto_sumup : c.konto_paypal);
const aktivVon = (c: Cfg, a: Anbieter) => (a === 'SUMUP' ? c.sumup_aktiv : c.paypal_aktiv);
/** Zugangsdaten vollständig? (SumUp: Schlüssel und Händlercode, PayPal: Client-ID und Secret) */
export const zugangDa = (a: Anbieter, v: Verbindung) =>
  a === 'SUMUP' ? !!v.geheimnis?.trim() && !!String(v.einstellungen?.merchant_code ?? '').trim() : !!v.auth_user?.trim() && !!v.geheimnis?.trim();

/** Anbieter, mit denen heute bezahlt werden kann: eingeschaltet, mit Verrechnungskonto und Zugangsdaten */
export async function bereiteAnbieter(c: Cfg): Promise<Anbieter[]> {
  const out: Anbieter[] = [];
  for (const a of ANBIETER) if (aktivVon(c, a) && kontoVon(c, a) && zugangDa(a, await verbindungLesen(VERBINDUNG[a]))) out.push(a);
  return out;
}
// BUCHUNG: eine offene Vorkasse ist immer bezahlbar – sie entsteht auch bei Einstellung „aus“ (Kennzeichen „immer“, Mahnung)
const zielAn = (c: Cfg, z: Ziel) => (z === 'RECHNUNG' ? c.rechnung : z === 'VERANSTALTUNG' ? c.veranstaltung : z === 'BUCHUNG' ? true : c.gutschein);
/** Für die Oberfläche: Anbieter je Ziel (leer = kein „Jetzt bezahlen“) */
export async function angebot(db: Db): Promise<Record<Ziel, Anbieter[]> & { bereit: Anbieter[]; hinweis: string | null; gutschein_min: number; gutschein_max: number; gutschein_ueberweisung: boolean }> {
  const c = await cfgLesen(db);
  const a = await bereiteAnbieter(c);
  // Bestellung mit Überweisung braucht die Bankverbindung des Vereins (GiroCode)
  const [v] = c.gutschein_ueberweisung ? await db`select nullif(trim(iban), '') as iban from tco.verein where id = 1` : [];
  return {
    RECHNUNG: c.rechnung ? a : [], VERANSTALTUNG: c.veranstaltung ? a : [], GUTSCHEIN: c.gutschein ? a : [],
    // Vorkasse gilt auch bei „aus“ (Kennzeichen „immer“, Mahnung) – bezahlbar ist sie, sobald ein Anbieter bereitsteht
    BUCHUNG: a, bereit: a,
    hinweis: c.hinweis, gutschein_min: c.gutschein_min, gutschein_max: c.gutschein_max, gutschein_ueberweisung: c.gutschein_ueberweisung && !!v?.iban,
  };
}

// ---------------------------------------------------------------- Was wird bezahlt?

export interface Person { benutzerId: string; adrnr: string; name: string; kunde: string }
export interface GutscheinWunsch { art: 'WERT' | 'STUNDEN'; wert?: number | null; fuer?: string | null; von?: string | null; widmung?: string | null; fuer_mich?: boolean }
interface Vorhaben { bezug: string | null; betrag: number; text: string; daten: Record<string, unknown> }

/** offener Betrag einer Hallenrechnung (abzüglich Teilzahlungen) */
async function rechnungOffen(db: Db, rgnr: string) {
  const [k] = await db`select rgnr_txt, kunde, adrnr, status, laufid, betrag::float8 as betrag,
                              coalesce((select sum(t.betrag) from tco.rgtz t where t.rgnr_txt = k.rgnr_txt), 0)::float8 as gezahlt
                         from tco.rgkopf k where rgnr_txt = ${rgnr}`;
  if (!k) return null;
  return {
    adrnr: (k.adrnr as string | null) ?? null, kunde: (k.kunde as string | null) ?? null, status: k.status as string, laufid: (k.laufid as string | null) ?? null,
    offen: cent(Number(k.betrag) - (k.status === '5' ? Number(k.gezahlt) : 0)),
  };
}

async function vorhaben(db: Db, c: Cfg, ziel: Ziel, bezug: string | null, w: GutscheinWunsch | null, p: Person): Promise<Vorhaben> {
  if (ziel === 'RECHNUNG') {
    const k = bezug ? await rechnungOffen(db, bezug) : null;
    const eigene = k && (k.adrnr === p.adrnr || (p.kunde && String(k.kunde ?? '').trim().toUpperCase() === p.kunde));
    if (!k || !eigene) throw new BusinessError('Rechnung nicht gefunden.', 404);
    if (k.status === '1') throw new BusinessError('Die Rechnung ist noch nicht gestellt – bezahlen geht, sobald sie versendet ist.');
    if (k.status === '7') throw new BusinessError(`Die Rechnung ${bezug} ist in eine andere Rechnung zusammengefasst – bitte diese bezahlen.`);
    if (k.status === '4' || k.status === '6') throw new BusinessError(`Die Rechnung ${bezug} ist bereits ${k.status === '4' ? 'bezahlt' : 'abgeschlossen'}.`);
    if (k.laufid) throw new BusinessError(`Die Rechnung ${bezug} wird per Lastschrift eingezogen – bitte nicht zusätzlich online bezahlen.`);
    if (!(k.offen > 0)) throw new BusinessError(`Auf der Rechnung ${bezug} ist nichts offen.`);
    return { bezug, betrag: k.offen, text: `TC Oberthal – Hallenrechnung ${bezug}`, daten: {} };
  }
  if (ziel === 'BUCHUNG') {
    // Vorkasse einer eigenen Hallenbuchung (platz/vorkasse.ts): offen und Frist noch nicht abgelaufen
    const [v] = bezug ? await db`select v.status, v.frist, v.betrag::float8 as betrag, v.datum::text as datum, to_char(b.time_start, 'HH24:MI') as von, b.platz, v.mahn
                                   from tco.platz_vorkasse v join tco.bookings b on b.bid = v.bid and b.datum = v.datum
                                  where v.bid = ${bezug} and v.benutzer_id = ${p.benutzerId}` : [];
    if (!v) throw new BusinessError('Buchung nicht gefunden.', 404);
    if (v.status !== 'OFFEN') throw new BusinessError(v.status === 'BEZAHLT' || v.status === 'BESTAETIGT' ? 'Die Buchung ist bereits bezahlt.' : 'Die Reservierung ist abgelaufen oder storniert – bitte neu buchen.');
    if (new Date(v.frist).getTime() <= Date.now()) throw new BusinessError('Die Zahlungsfrist ist abgelaufen – bitte neu buchen.');
    const tag = `${String(v.datum).slice(8, 10)}.${String(v.datum).slice(5, 7)}.`;
    // Vorkasse wegen Mahnung: die angemahnten Hallenrechnungen werden mitbezahlt – mit dem heute noch offenen Betrag; inzwischen
    // bezahlte, abgeschlossene oder im Lastschrifteinzug stehende fallen heraus
    const rechnungen: { rgnr: string; betrag: number }[] = [];
    for (const m of (Array.isArray(v.mahn) ? v.mahn : []) as { nr: string }[]) {
      const k = await rechnungOffen(db, m.nr);
      if (k && !['1', '4', '6', '7'].includes(k.status) && !k.laufid && k.offen > 0) rechnungen.push({ rgnr: m.nr, betrag: k.offen });
    }
    const summe = cent(Number(v.betrag) + rechnungen.reduce((s, r) => s + r.betrag, 0));
    const zusatz = rechnungen.length ? ` + Rechnung ${rechnungen.map((r) => r.rgnr).join(', ')}` : '';
    return { bezug, betrag: summe, text: `TC Oberthal – ${v.platz ?? 'Halle'} ${tag} ${v.von ?? ''} Uhr${zusatz}`.trim().slice(0, 100), daten: { stunde: cent(Number(v.betrag)), rechnungen } };
  }
  if (ziel === 'VERANSTALTUNG') {
    const e = await eventLesen(db, Number(bezug));
    if (e.abgesagt) throw new BusinessError('Die Veranstaltung ist abgesagt.');
    const konto = await teilnahmeKonto(db, e.gebuehr_konto);
    if (!e.gebuehr || !konto) throw new BusinessError('Für diese Veranstaltung gibt es keine Teilnahmegebühr, die online bezahlt werden kann.');
    const [f] = await db`select id, betrag::float8 as betrag, status, laufid from tco.soll_forderungen
                          where quelle = 'VERANSTALTUNG' and bezug = ${String(e.id)} and adrnr = ${p.adrnr} and status <> 'STORNIERT'`;
    if (f?.status === 'BEZAHLT') throw new BusinessError('Die Teilnahmegebühr ist bereits bezahlt.');
    if (f?.laufid) throw new BusinessError('Die Teilnahmegebühr wird per Lastschrift eingezogen – bitte nicht zusätzlich online bezahlen.');
    let betrag: number;
    if (f) betrag = Number(f.betrag);
    else {
      const [a] = await db`select begleitung from tco.kal_anmeldungen where event_id = ${e.id} and adrnr = ${p.adrnr} and status = 'ZUSAGE'`;
      if (!a) throw new BusinessError('Bitte zuerst zusagen – bezahlt wird die Teilnahme.');
      betrag = cent(Number(e.gebuehr) * (1 + Math.max(0, Number(a.begleitung ?? 0))));
    }
    return { bezug: String(e.id), betrag, text: `TC Oberthal – Teilnahme ${e.titel}`.slice(0, 100), daten: { titel: e.titel, konto } };
  }
  // Gutschein-Kauf: Wert frei (ganze Euro in den Grenzen der Einstellungen) oder Zehnerkarte zum Produktpreis
  if (!w) throw new BusinessError('Bitte angeben, welcher Gutschein gekauft wird.');
  const gs = await gsEinstellung(db);
  let betrag: number, wert: number;
  if (w.art === 'STUNDEN') {
    const z = await zehnerkarteVorgaben(db);
    betrag = z.preis; wert = ZEHNERKARTE_STUNDEN;
    if (!(betrag > 0)) throw new BusinessError('Die Zehnerkarte hat keinen Preis – bitte beim Verein melden.');
  } else {
    wert = Number(w.wert);
    const f = gutscheinWertFehler(wert, c.gutschein_min, c.gutschein_max);
    if (f) throw new BusinessError(f);
    if (!gs.konto) throw new BusinessError('Gutscheine können gerade nicht online gekauft werden (Erlöskonto fehlt) – bitte beim Verein melden.');
    betrag = wert;
  }
  const art = artText(w.art, wert);
  return {
    bezug: null, betrag, text: `TC Oberthal – ${art}${w.art === 'WERT' ? ` über ${wert} €` : ''}`,
    daten: { art: w.art, wert, fuer: condense(w.fuer ?? '') || null, von: condense(w.von ?? '') || null, widmung: w.widmung?.trim() || null, fuer_mich: !!w.fuer_mich },
  };
}

// ---------------------------------------------------------------- Starten

/** Ist die Rechnung der Person angemahnt mit Folge „Vorkasse“ (Mahnwesen)? Dann darf sie immer online bezahlt werden. */
export async function rechnungGemahnt(adrnr: string, rgnr: string): Promise<boolean> {
  if (!adrnr) return false;
  const { mahnVorkasseLesen } = await import('../mahnung/lauf.js');
  return (await mahnVorkasseLesen(DB, [adrnr])).some((p) => p.nr === rgnr);
}

export interface Zeile {
  id: number; token: string; referenz: string; anbieter: Anbieter; ziel: Ziel; bezug: string | null; adrnr: string | null; benutzer_id: string | null; name: string | null;
  betrag: number; text: string; daten: Record<string, any>; status: Status; extern_id: string | null; url: string | null; transaktion: string | null;
  angelegt_am: Date; bezahlt_am: Date | null; internenr: string | null; ergebnis: string | null; klaerung: string | null; geklaert_am: Date | null; fehler: string | null;
  /** 'BUCHUNG' = nur die Buchung in FI ging nicht – wird nachgeholt */
  klaerung_art: 'BUCHUNG' | null;
}
const zeileAus = (r: Record<string, any>): Zeile => ({ ...(r as Zeile), id: Number(r.id), betrag: Number(r.betrag), daten: r.daten ?? {} });
const ZEILE = (db: Db) => db`id, token, referenz, anbieter, ziel, bezug, adrnr, benutzer_id, name, betrag::float8 as betrag, text, daten, status, extern_id, url,
  transaktion, angelegt_am, bezahlt_am, internenr, ergebnis, klaerung, geklaert_am, fehler, klaerung_art`;

async function basisUrl(): Promise<string> {
  const u = await portalUrl();
  if (!u) throw new BusinessError('Die Adresse des Portals ist nicht eingetragen (Administration → Einstellungen) – ohne sie findet der Anbieter nicht zurück.');
  return u;
}

/**
 * Zahlung starten → Adresse der Bezahlseite. Läuft für dasselbe Ziel schon eine Bezahlseite desselben Anbieters, kommt deren
 * Adresse zurück (kein zweiter Vorgang); mit einem anderen Anbieter geht es erst, wenn sie abgelaufen ist.
 */
export async function starten(e: { ziel: Ziel; bezug: string | null; anbieter: Anbieter; gutschein?: GutscheinWunsch | null }, p: Person, o: { abruf?: Abruf } = {}): Promise<{ url: string; id: number }> {
  const c = await cfgLesen(DB);
  // angemahnte Hallenrechnung mit Folge „Vorkasse“: online bezahlbar, auch wenn „Hallenrechnungen“ ausgeschaltet ist
  if (!zielAn(c, e.ziel) && !(e.ziel === 'RECHNUNG' && e.bezug && await rechnungGemahnt(p.adrnr, e.bezug))) {
    throw new BusinessError(`Online bezahlen ist für ${ZIEL_TEXT[e.ziel]} nicht eingeschaltet.`);
  }
  if (!(await bereiteAnbieter(c)).includes(e.anbieter)) throw new BusinessError(`${ANBIETER_TEXT[e.anbieter]} steht gerade nicht zur Verfügung.`);
  const basis = await basisUrl();
  const neu = await withChange({ userId: p.benutzerId, username: p.name || 'Online-Zahlung', action: 'OZ_START' }, async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext('tco.oz_zahlungen'))`;
    const v = await vorhaben(tx, c, e.ziel, e.bezug, e.gutschein ?? null, p);
    if (v.bezug) {
      const laufend = (await tx`select ${ZEILE(tx)} from tco.oz_zahlungen where ziel = ${e.ziel} and bezug = ${v.bezug} and coalesce(adrnr, '') = ${p.adrnr}
                                  and status in ('NEU', 'OFFEN') order by id desc`).map(zeileAus).filter((z) => sitzungLaeuft(new Date(z.angelegt_am)));
      const gleich = laufend.find((z) => z.anbieter === e.anbieter && z.url && cent(z.betrag) === cent(v.betrag));
      if (gleich) return { wieder: gleich, id: gleich.id };
      if (laufend.length) throw new BusinessError(`Es läuft bereits eine Zahlung über ${ANBIETER_TEXT[laufend[0].anbieter]} – bitte dort abschließen oder in einer halben Stunde neu versuchen.`);
    }
    const token = randomBytes(24).toString('base64url');
    const [r] = await tx`insert into tco.oz_zahlungen (token, referenz, anbieter, ziel, bezug, adrnr, benutzer_id, name, betrag, text, daten)
                         values (${token}, ${`tmp-${token}`}, ${e.anbieter}, ${e.ziel}, ${v.bezug}, ${p.adrnr}, ${p.benutzerId}, ${p.name || null}, ${v.betrag}, ${v.text}, ${tx.json(v.daten as never)})
                         returning id`;
    const id = Number(r.id);
    await tx`update tco.oz_zahlungen set referenz = ${referenz(id)} where id = ${id}`;
    return { id, token, referenz: referenz(id), betrag: v.betrag, text: v.text };
  });
  if ('wieder' in neu && neu.wieder) return { url: neu.wieder.url!, id: neu.wieder.id };
  if (!('token' in neu)) throw new BusinessError('Zahlung konnte nicht angelegt werden.');

  const zurueck = `${basis}/api/m/tco/zahlung/zurueck/${neu.token}`;
  try {
    const a = await adapter(e.anbieter, await verbindungLesen(VERBINDUNG[e.anbieter]), o.abruf).anlegen({
      referenz: neu.referenz, betrag: neu.betrag, text: neu.text, zurueck, abbruch: `${zurueck}?abbruch=1`,
      webhook: `${basis}/api/m/tco/zahlung/webhook/${e.anbieter.toLowerCase()}`,
    });
    await DB`update tco.oz_zahlungen set status = 'OFFEN', extern_id = ${a.extern_id}, url = ${a.url} where id = ${neu.id}`;
    return { url: a.url, id: neu.id };
  } catch (err) {
    await DB`update tco.oz_zahlungen set status = 'FEHLGESCHLAGEN', fehler = ${(err as Error).message.slice(0, 500)} where id = ${neu.id}`;
    throw err;
  }
}

// ---------------------------------------------------------------- Prüfen und abschließen

export async function zeileLesen(db: Db, s: { id: number } | { token: string } | { extern: string; anbieter: Anbieter }): Promise<Zeile | null> {
  const [r] = 'id' in s ? await db`select ${ZEILE(db)} from tco.oz_zahlungen where id = ${s.id}`
    : 'token' in s ? await db`select ${ZEILE(db)} from tco.oz_zahlungen where token = ${s.token}`
      : await db`select ${ZEILE(db)} from tco.oz_zahlungen where anbieter = ${s.anbieter} and extern_id = ${s.extern}`;
  return r ? zeileAus(r) : null;
}

/**
 * Stand beim Anbieter abfragen und übernehmen. `abbruch` = Käufer kam über „Abbrechen“ zurück (PayPal): Ist dann noch nichts
 * bezahlt, gilt die Zahlung als abgebrochen. `erneut` = auch eine schon beendete (fehlgeschlagen, abgelaufen, abgebrochen) noch einmal
 * nachfragen; sie ändert sich nur, wenn der Anbieter sie jetzt als bezahlt meldet. Liefert die Zeile mit dem neuen Stand.
 */
export async function pruefen(id: number, o: { abbruch?: boolean; erneut?: boolean; abruf?: Abruf; jetzt?: Date } = {}): Promise<Zeile> {
  const z = await zeileLesen(DB, { id });
  if (!z) throw new BusinessError('Zahlung nicht gefunden.', 404);
  const beendet = z.status !== 'NEU' && z.status !== 'OFFEN';
  if (beendet && (z.status === 'BEZAHLT' || !o.erneut || !z.extern_id)) return z;
  const jetzt = o.jetzt ?? new Date();
  const alt = jetzt.getTime() - new Date(z.angelegt_am).getTime() > AUFGEBEN_STUNDEN * 3600_000;
  let status: Status = z.status, fehler: string | null = null, transaktion: string | null = null;
  if (!z.extern_id) status = alt || o.abbruch ? 'ABGEBROCHEN' : z.status;
  else {
    try {
      const a = await adapter(z.anbieter, await verbindungLesen(VERBINDUNG[z.anbieter]), o.abruf).abfragen(z.extern_id, { einziehen: !o.abbruch && !beendet, referenz: z.referenz });
      const s = standAuswerten(z.betrag, a);
      status = s.status; fehler = s.fehler; transaktion = a.transaktion;
    } catch (e) {
      fehler = (e as Error).message;
    }
    if (beendet && status !== 'BEZAHLT') {
      await DB`update tco.oz_zahlungen set geprueft_am = now() where id = ${id}`;
      if (fehler) throw new BusinessError(fehler);
      return z;
    }
    const versuch = nurFehlversuch(z.anbieter, status, new Date(z.angelegt_am), jetzt);
    if (versuch) status = 'OFFEN';
    if (status === 'OFFEN' && o.abbruch && !fehler) status = 'ABGEBROCHEN';
    else if (versuch) fehler = FEHLVERSUCH_TEXT;
    if (status === 'OFFEN' && alt) status = 'ABGELAUFEN';
  }
  let jetztBezahlt = false;
  const neu = await withChange({ userId: null, username: `Online-Zahlung ${ANBIETER_TEXT[z.anbieter]}`, action: 'OZ_PRUEFEN', reason: z.referenz }, async (tx) => {
    const [r] = await tx`select status from tco.oz_zahlungen where id = ${id} for update`;
    if (r.status !== z.status && r.status !== 'NEU' && r.status !== 'OFFEN') return (await zeileLesen(tx, { id }))!;
    jetztBezahlt = status === 'BEZAHLT';
    await tx`update tco.oz_zahlungen set status = ${status}, fehler = ${fehler?.slice(0, 500) ?? null}, transaktion = coalesce(${transaktion}, transaktion), geprueft_am = now(),
               bezahlt_am = ${status === 'BEZAHLT' ? tx`now()` : null} where id = ${id}`;
    if (status === 'BEZAHLT') {
      const zeile = await folgebuchungUebernehmen(tx, (await zeileLesen(tx, { id }))!, beendet);
      try {
        const r2 = await tx.savepoint((sp) => abschliessen(sp as unknown as Db, zeile));
        await tx`update tco.oz_zahlungen set internenr = ${r2.internenr}, ergebnis = ${r2.ergebnis} where id = ${id}`;
        await belegVormerken(tx, zeile);
      } catch (e) {
        if (!(e instanceof BusinessError)) throw e;
        await tx`update tco.oz_zahlungen set klaerung = ${e.message.slice(0, 500)}, klaerung_art = ${e instanceof BuchungFehler ? 'BUCHUNG' : null} where id = ${id}`;
      }
    }
    return (await zeileLesen(tx, { id }))!;
  });
  if (jetztBezahlt && !neu.klaerung) belegeAblegen(id);
  // Vorkasse bezahlt: jetzt ist die Hallenbuchung verbindlich – Bestätigung und ggf. „Halle aufsperren“ (nicht kritisch)
  if (jetztBezahlt && neu.ziel === 'BUCHUNG' && !neu.klaerung && neu.bezug) {
    nachZahlung(DB, neu.bezug).catch(() => {});
    // läuft für dieselbe Stunde noch eine zweite Bezahlseite, soll dort niemand mehr zahlen
    await buchungZahlungAbbrechen(neu.bezug, { abruf: o.abruf });
  }
  // Vorkasse bezahlt, aber nicht zuzuordnen (z. B. schon verfallen): der Kunde erfährt, dass nicht gebucht ist und erstattet wird.
  // Ging nur die Buchung in FI nicht (klaerung_art), bleibt die Stunde reserviert und das Portal holt die Verbuchung nach – keine Absage.
  if (jetztBezahlt && neu.ziel === 'BUCHUNG' && neu.klaerung && !neu.klaerung_art) {
    import('../platz/vorkasse-mail.js').then((m) => m.zuSpaetMelden(DB, neu.id)).catch(() => {});
  }
  return neu;
}

/**
 * Zahlung für eine schon freigegebene Vorkasse: Hat dieselbe Person dieselbe Stunde inzwischen neu gebucht (oder die Platzverwaltung
 * für sie), gilt das Geld dieser Buchung – statt „bitte erstatten“, während die neue Buchung auf ihr Geld wartet. `verspaetet`: Das
 * Portal hatte die Zahlung schon abgeschrieben; eine zwischenzeitliche Bestätigung von Hand gilt dann genau dieser Zahlung.
 */
async function folgebuchungUebernehmen(tx: Db, z: Zeile, verspaetet: boolean): Promise<Zeile> {
  if (z.ziel !== 'BUCHUNG' || !z.bezug) return z;
  const neu = await folgebuchungSuchen(tx, z.bezug);
  if (!neu && !verspaetet) return z;
  const daten = { nachgeholt: true, ...(neu ? { urspruenglich: z.bezug } : {}) };
  await tx`update tco.oz_zahlungen set bezug = ${neu ?? z.bezug}, daten = daten || ${tx.json(daten as never)} where id = ${z.id}`;
  return (await zeileLesen(tx, { id: z.id }))!;
}

/** Rechnung der Zahlung soll als Beleg an die FI-Buchung (fi/rechnungsbeleg.ts) – erledigt gleich danach, sonst holt der Job es nach */
async function belegVormerken(tx: Db, z: Zeile): Promise<void> {
  if (z.ziel === 'RECHNUNG' || z.ziel === 'BUCHUNG') await tx`update tco.oz_zahlungen set daten = daten || '{"beleg_offen": true}' where id = ${z.id}`;
}
/** im Hintergrund: Paperless braucht einige Sekunden, der Käufer soll darauf nicht warten */
function belegeAblegen(id: number): void {
  import('../fi/rechnungsbeleg.js').then((m) => m.zahlungsBelegeAblegen({ id })).catch(() => {});
}

/** Bezahlt: verbuchen und das Ziel erledigen (in einem Sicherungspunkt – wirft BusinessError, wenn es von Hand geklärt werden muss) */
async function abschliessen(tx: Db, z: Zeile, o: { nachtrag?: boolean; ersatz?: string } = {}): Promise<{ internenr: string | null; ergebnis: string }> {
  const c = await cfgLesen(tx);
  const konto = kontoVon(c, z.anbieter);
  if (!konto) throw new BuchungFehler(`Kein Verrechnungskonto für ${ANBIETER_TEXT[z.anbieter]} – bitte in den Einstellungen eintragen, das Portal bucht dann nach.`);
  // nachträglich: am Tag der Zahlung; ist die Periode abgeschlossen, am Ersatztag (Auszahlung bzw. heute) mit Notiz
  const bezahlt = z.bezahlt_am ? new Date(z.bezahlt_am).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' }) : null;
  const tag = await nachbuchungsDatum(tx, o.nachtrag ? bezahlt : null, o.ersatz ?? heute());
  const datum = tag.datum;
  const text = buchungstext(z.anbieter, z.ziel, z.bezug, z.name);
  const notiz = [`${ANBIETER_TEXT[z.anbieter]} ${z.referenz}${z.transaktion ? `, Transaktion ${z.transaktion}` : ''}`, tag.notiz].filter(Boolean).join('. ');
  const wer = `Online-Zahlung ${ANBIETER_TEXT[z.anbieter]}`;
  /** Verrechnungskonto an Erlös, je Rechnung eine Buchung; liefert den ersten FI-Beleg */
  const fi = async (positionen: { gkonto: string; betrag: number; rgnr?: string | null; text?: string | null }[]): Promise<{ internenr: string }> => {
    try {
      return (await umsaetzeBuchen(tx, zahlungsUmsaetze(z, konto, datum, text, positionen, notiz), wer))[0];
    } catch (e) {
      // die Buchung selbst wurde abgelehnt (Konten, Periode) – kein fachlicher Klärungsfall
      if (e instanceof BusinessError) throw new BuchungFehler(e.message);
      throw e;
    }
  };

  if (z.ziel === 'RECHNUNG') {
    const k = await rechnungOffen(tx, z.bezug!);
    if (!k) throw new BusinessError(`Rechnung ${z.bezug} gibt es nicht mehr – bitte von Hand buchen oder erstatten.`);
    if (k.status === '4' || k.status === '6') throw new BusinessError(`Rechnung ${z.bezug} war beim Zahlungseingang schon ${k.status === '4' ? 'bezahlt' : 'abgeschlossen'} – doppelt bezahlt, bitte erstatten oder als Guthaben verwenden.`);
    // eine Position auf Hallenmiete mit Rechnungsbezug: das Buchen teilt nach den Erlöskonten der Rechnung auf und setzt die Rechnung auf bezahlt
    const g = await fi([{ gkonto: '8003', betrag: z.betrag, rgnr: z.bezug }]);
    const [s] = await tx`select status from tco.rgkopf where rgnr_txt = ${z.bezug}`;
    return { internenr: g.internenr, ergebnis: `Rechnung ${z.bezug} ${s?.status === '4' ? 'bezahlt' : 'teilbezahlt'}` };
  }

  if (z.ziel === 'BUCHUNG') {
    // Vorkasse: Rechnung mit genau dieser Buchung anlegen, dann wie „Jetzt bezahlen“ einer Hallenrechnung buchen
    // Vorkasse wegen Mahnung: zusätzlich die angemahnten Rechnungen (je eine Position mit Rechnungsbezug → bezahlt)
    const mit = (Array.isArray(z.daten?.rechnungen) ? z.daten.rechnungen : []) as { rgnr: string; betrag: number }[];
    for (const m of mit) {
      const k = await rechnungOffen(tx, m.rgnr);
      if (!k || ['4', '6', '7'].includes(k.status) || k.laufid || cent(k.offen) !== cent(m.betrag)) {
        throw new BusinessError(`Die mitbezahlte Rechnung ${m.rgnr} war beim Zahlungseingang nicht mehr mit ${m.betrag.toFixed(2)} € offen – bitte von Hand verbuchen bzw. erstatten.`);
      }
    }
    const stunde = cent(z.betrag - mit.reduce((s, m) => s + m.betrag, 0));
    const r = await vorkasseRechnung(tx, z.bezug!, z.id, stunde, { bezahltAm: o.nachtrag ? z.bezahlt_am : null, nachgeholt: !!z.daten?.nachgeholt });
    const positionen = [{ gkonto: '8003', betrag: stunde, rgnr: r.rgnr }, ...mit.map((m) => ({ gkonto: '8003', betrag: cent(m.betrag), rgnr: m.rgnr }))];
    const g = await fi(positionen);
    const zusatz = mit.length ? `, angemahnte Rechnung${mit.length === 1 ? '' : 'en'} ${mit.map((m) => m.rgnr).join(', ')} bezahlt` : '';
    return { internenr: g.internenr, ergebnis: `Hallenbuchung ${r.datum.slice(8, 10)}.${r.datum.slice(5, 7)}. bezahlt (Rechnung ${r.rgnr})${zusatz}` };
  }

  if (z.ziel === 'VERANSTALTUNG') {
    const eventId = Number(z.bezug);
    const e = await eventLesen(tx, eventId);
    const gk = condense(e.gebuehr_konto ?? String(z.daten.konto ?? '')) || (await teilnahmeKonto(tx, null));
    if (!gk) throw new BusinessError('Die Veranstaltung hat kein Erlöskonto mehr – bitte von Hand buchen.');
    await tx`select pg_advisory_xact_lock(hashtext('tco.soll_forderungen'))`;
    const [f] = await tx`select id, status, laufid, betrag::float8 as betrag from tco.soll_forderungen
                          where quelle = 'VERANSTALTUNG' and bezug = ${String(eventId)} and adrnr = ${z.adrnr} and status <> 'STORNIERT' for update`;
    if (f?.status === 'BEZAHLT') throw new BusinessError('Die Teilnahmegebühr war schon bezahlt – doppelt bezahlt, bitte erstatten.');
    if (f?.laufid) throw new BusinessError(`Die Teilnahmegebühr steht im Lastschriftlauf ${Number(f.laufid)} – bitte den Einzug zurücknehmen oder erstatten.`);
    const g = await fi([{ gkonto: gk, betrag: z.betrag, text: `Teilnahme ${e.titel}`.slice(0, 60) }]);
    if (f) {
      await tx`update tco.soll_forderungen set status = 'BEZAHLT', zahlweg = 'ONLINE', bezahlt_am = ${datum}, betrag = ${z.betrag}, geaendert_am = now() where id = ${f.id}`;
    } else {
      await tx`insert into tco.soll_forderungen (adrnr, quelle, bezug, text, betrag, konto, status, bezahlt_am, zahlweg, erfasst_von)
               values (${z.adrnr}, 'VERANSTALTUNG', ${String(eventId)}, ${`Teilnahme ${e.titel}`.slice(0, 60)}, ${z.betrag}, ${gk}, 'BEZAHLT', ${datum}, 'ONLINE', ${wer})`;
    }
    return { internenr: g.internenr, ergebnis: `Teilnahmegebühr „${e.titel}“ bezahlt` };
  }

  // Gutschein-Kauf: ausstellen, dann den Verkauf auf das Erlöskonto des Gutscheins buchen
  const d = z.daten as { art: 'WERT' | 'STUNDEN'; wert: number; fuer: string | null; von: string | null; widmung: string | null; fuer_mich: boolean };
  const id = await ausstellen(tx, {
    art: d.art, wert: d.wert, preis: z.betrag, fuer: d.fuer, von: d.von, widmung: d.widmung, bezahlt_am: datum, zahlart: 'ONLINE',
    adrnr: d.fuer_mich ? z.adrnr : null, kaeufer_id: z.benutzer_id,
  }, z.name || wer);
  const [gs] = await tx`select nummer, konto, preis::float8 as preis from tco.gs_gutscheine where id = ${id}`;
  if (cent(Number(gs.preis)) !== cent(z.betrag)) {
    // Preis der Zehnerkarte hat sich zwischen Start und Zahlung geändert: es gilt, was bezahlt wurde
    await tx`update tco.gs_gutscheine set preis = ${z.betrag} where id = ${id}`;
  }
  const g = await fi([{ gkonto: gs.konto as string, betrag: z.betrag, text: `Verkauf ${gs.nummer}` }]);
  await tx`update tco.oz_zahlungen set daten = daten || ${tx.json({ gutschein_id: id } as never)} where id = ${z.id}`;
  await (await import('../gutschein/mail.js')).gueltigVormerken(tx, id);
  return { internenr: g.internenr, ergebnis: `${artText(d.art, d.wert)} ${gs.nummer} ausgestellt` };
}

/**
 * Storno einer Hallenbuchung mit offener Vorkasse: laufende Bezahlseiten sofort beenden. Erst beim Anbieter nachfragen – wer genau jetzt
 * bezahlt hat, wird wie eine späte Zahlung zum Klärungsfall (erstatten) –, sonst „abgebrochen“ und bei SumUp den Checkout deaktivieren,
 * damit niemand mehr für eine stornierte Stunde zahlt. Nicht kritisch: Fehler landen nur im Ergebnis.
 */
export async function buchungZahlungAbbrechen(bid: string, o: { abruf?: Abruf } = {}): Promise<{ abgebrochen: number; bezahlt: number; fehler: string[] }> {
  const ids = (await DB`select id from tco.oz_zahlungen where ziel = 'BUCHUNG' and bezug = ${bid} and status in ('NEU', 'OFFEN') order by id`).map((r) => Number(r.id));
  const out = { abgebrochen: 0, bezahlt: 0, fehler: [] as string[] };
  for (const id of ids) {
    try {
      const z = await pruefen(id, { abbruch: true, abruf: o.abruf });
      if (z.status === 'BEZAHLT') { out.bezahlt++; continue; }
      if (z.status === 'OFFEN' || z.status === 'NEU') {
        // Anbieter nicht erreichbar: trotzdem als abgebrochen führen – kommt doch noch eine Zahlung, wird sie Klärungsfall
        await DB`update tco.oz_zahlungen set status = 'ABGEBROCHEN', geprueft_am = now() where id = ${id} and status in ('NEU', 'OFFEN')`;
      }
      out.abgebrochen++;
      if (z.extern_id) {
        const a = adapter(z.anbieter, await verbindungLesen(VERBINDUNG[z.anbieter]), o.abruf);
        await a.abbrechen?.(z.extern_id).catch((e: Error) => { out.fehler.push(e.message); });
      }
    } catch (e) {
      out.fehler.push((e as Error).message);
    }
  }
  return out;
}

/**
 * Klärungsfall erneut verbuchen: dieselbe Verbuchung wie beim Zahlungseingang (Rechnung anlegen bzw. bezahlen, FI-Buchung). Klappt sie, ist der Fall erledigt – bei einer Vorkasse gilt die Buchung und der Kunde bekommt „Zahlung erhalten“.
 * Klappt sie nicht, bleibt der Fall mit dem neuen Grund stehen.
 */
export async function erneutVerbuchen(id: number, wer: string): Promise<{ zeile: Zeile; verbucht: boolean }> {
  let verbucht = false, vorher: Zeile['klaerung_art'] = null;
  const zeile = await withChange({ userId: null, username: wer, action: 'OZ_NACHBUCHEN', reason: String(id) }, async (tx) => {
    const [r] = await tx`select status, klaerung, klaerung_art, geklaert_am, internenr from tco.oz_zahlungen where id = ${id} for update`;
    if (!r) throw new BusinessError('Zahlung nicht gefunden.', 404);
    if (r.status !== 'BEZAHLT' || !r.klaerung || r.geklaert_am || r.internenr) throw new BusinessError('Diese Zahlung ist nicht (mehr) zu klären.');
    vorher = r.klaerung_art;
    try {
      await tx.savepoint((sp) => zahlungVerbuchen(sp as unknown as Db, id));
      verbucht = true;
    } catch (e) {
      if (!(e instanceof BusinessError)) throw e;
      await tx`update tco.oz_zahlungen set klaerung = ${e.message.slice(0, 500)}, klaerung_art = ${e instanceof BuchungFehler ? 'BUCHUNG' : null} where id = ${id}`;
    }
    return (await zeileLesen(tx, { id }))!;
  });
  if (verbucht) await nachVerbuchung(zeile);
  // bisher nur ein Buchungsproblem, jetzt nicht mehr zuzuordnen (z. B. Stunde inzwischen storniert): der Kunde erfährt es
  else if (zeile.ziel === 'BUCHUNG' && zeile.bezug && vorher === 'BUCHUNG' && !zeile.klaerung_art) import('../platz/vorkasse-mail.js').then((m) => m.zuSpaetMelden(DB, zeile.id)).catch(() => {});
  return { zeile, verbucht };
}

/** Ziel und FI-Buchung einer bezahlten Zahlung nachholen; wirft BusinessError, wenn es nicht geht */
async function zahlungVerbuchen(tx: Db, id: number, ersatz?: string): Promise<void> {
  const z = await folgebuchungUebernehmen(tx, (await zeileLesen(tx, { id }))!, false);
  const r = await abschliessen(tx, z, { nachtrag: true, ersatz });
  await tx`update tco.oz_zahlungen set internenr = ${r.internenr}, ergebnis = ${`${r.ergebnis} (nachträglich verbucht)`}, klaerung = null, klaerung_art = null where id = ${id}`;
  await belegVormerken(tx, z);
}

/** nach dem Verbuchen (außerhalb der Transaktion): Rechnung als Beleg, Bestätigung an den Kunden, zweite Bezahlseite beenden */
async function nachVerbuchung(z: Zeile): Promise<void> {
  belegeAblegen(z.id);
  if (z.ziel !== 'BUCHUNG' || !z.bezug) return;
  nachZahlung(DB, z.bezug).catch(() => {});
  await buchungZahlungAbbrechen(z.bezug);
}

/**
 * Bankimport: Die Auszahlung enthält eine Zahlung, deren Buchung bisher scheiterte. Verbucht sie in der laufenden Transaktion; was
 * danach kommt (Bestätigung an den Kunden), erledigt der Job „Online-Zahlungen prüfen“. Liefert die FI-Belege.
 */
export async function zahlungNachbuchen(tx: Db, id: number, ersatz: string): Promise<string[]> {
  await zahlungVerbuchen(tx, id, ersatz);
  await tx`update tco.oz_zahlungen set daten = daten || '{"nachlauf": true}' where id = ${id}`;
  return (await tx`select distinct internenr from tco.fibuchungen where oz_id = ${id} and oz_art = 'ZAHLUNG' order by internenr`).map((r) => r.internenr as string);
}

/**
 * Bezahlte Zahlungen, bei denen nur die Buchung in FI nicht ging, nachholen (Job und nach dem Sichern der Einstellungen) –
 * ohne Zutun des Kassenwarts, sobald z. B. das Verrechnungskonto stimmt.
 */
export async function buchungenNachholen(o: { log?: (t: string) => void } = {}): Promise<{ versucht: number; verbucht: number }> {
  const ids = (await DB`select id from tco.oz_zahlungen where status = 'BEZAHLT' and klaerung_art = 'BUCHUNG' and geklaert_am is null and internenr is null order by id`).map((r) => Number(r.id));
  let verbucht = 0;
  for (const id of ids) {
    try {
      const r = await erneutVerbuchen(id, 'Online-Zahlung (Nachbuchung)');
      if (r.verbucht) { verbucht++; o.log?.(`${r.zeile.referenz}: nachträglich verbucht – ${r.zeile.ergebnis ?? ''}`); }
      else o.log?.(`${r.zeile.referenz}: weiter zu klären – ${r.zeile.klaerung ?? ''}`);
    } catch (e) {
      o.log?.(`Zahlung ${id}: ${(e as Error).message}`);
    }
  }
  // im Bankimport nachgebuchte Zahlungen: Bestätigung an den Kunden
  for (const r of await DB`update tco.oz_zahlungen set daten = daten - 'nachlauf' where daten ->> 'nachlauf' = 'true' returning id`) {
    const z = await zeileLesen(DB, { id: Number(r.id) });
    if (z) await nachVerbuchung(z).catch((e) => o.log?.(`${z.referenz}: ${(e as Error).message}`));
  }
  return { versucht: ids.length, verbucht };
}

/**
 * Offene Zahlungen nachprüfen (Job): alles, was älter als zwei Minuten und noch nicht abgeschlossen ist – dazu beendete SumUp-Zahlungen
 * der letzten Tage höchstens stündlich (NACHFASSEN_TAGE), falls das Geld doch noch angekommen ist.
 */
export async function offeneNachpruefen(o: { abruf?: Abruf; log?: (t: string) => void } = {}): Promise<{ geprueft: number; bezahlt: number; beendet: number }> {
  const ids = (await DB`select id from tco.oz_zahlungen where status in ('NEU', 'OFFEN') and angelegt_am < now() - interval '2 minutes' order by id`).map((r) => Number(r.id));
  const nachfassen = (await DB`select id from tco.oz_zahlungen where anbieter = 'SUMUP' and extern_id is not null and status in ('FEHLGESCHLAGEN', 'ABGELAUFEN', 'ABGEBROCHEN')
                                 and angelegt_am > now() - ${NACHFASSEN_TAGE} * interval '1 day' and coalesce(geprueft_am, angelegt_am) < now() - interval '1 hour' order by id`).map((r) => Number(r.id));
  let bezahlt = 0, beendet = 0, nachgeholt = 0;
  for (const id of nachfassen) {
    try {
      const z = await pruefen(id, { erneut: true, abruf: o.abruf });
      if (z.status === 'BEZAHLT') { bezahlt++; nachgeholt++; o.log?.(`${z.referenz}: doch noch bezahlt – ${z.ergebnis ?? z.klaerung ?? ''}`); }
    } catch { /* SumUp kennt den Checkout nicht mehr oder ist nicht erreichbar – in einer Stunde wieder */ }
  }
  for (const id of ids) {
    try {
      const z = await pruefen(id, { abruf: o.abruf });
      if (z.status === 'BEZAHLT') { bezahlt++; o.log?.(`${z.referenz}: bezahlt – ${z.ergebnis ?? z.klaerung ?? ''}`); }
      else if (z.status !== 'OFFEN' && z.status !== 'NEU') { beendet++; o.log?.(`${z.referenz}: ${STATUS_TEXT[z.status]}`); }
    } catch (e) {
      o.log?.(`Zahlung ${id}: ${(e as Error).message}`);
    }
  }
  // nachgefasste zählen nur, wenn sich etwas getan hat – sonst wäre jeder Lauf „gearbeitet“
  return { geprueft: ids.length + nachgeholt, bezahlt, beendet };
}

/**
 * Vorkasse (Job, nach offeneNachpruefen): offene Vorkassen nach Ablauf der Frist freigeben – laufende Zahlungen werden vorher
 * beim Anbieter abgefragt (eine Zahlung kurz vor Fristende zählt), und solange die Bezahlseite noch gültig ist, bleibt die Stunde reserviert.
 */
export async function vorkasseNachpruefen(o: { abruf?: Abruf; log?: (t: string) => void; jetzt?: Date } = {}): Promise<{ freigegeben: number }> {
  const jetzt = o.jetzt ?? new Date();
  const faellig = await DB`select bid, frist from tco.platz_vorkasse where status = 'OFFEN' and frist <= ${jetzt}`;
  const frei: string[] = [];
  for (const v of faellig) {
    const laufend = (await DB`select id, angelegt_am from tco.oz_zahlungen where ziel = 'BUCHUNG' and bezug = ${v.bid} and status in ('NEU', 'OFFEN') order by id desc`);
    let seit: Date | null = null;
    for (const z of laufend) {
      try {
        const n = await pruefen(Number(z.id), { abruf: o.abruf, jetzt });
        if (n.status === 'NEU' || n.status === 'OFFEN') seit = seit ?? new Date(z.angelegt_am);
      } catch (e) { o.log?.(`Vorkasse ${v.bid}: ${(e as Error).message}`); seit = seit ?? new Date(z.angelegt_am); }
    }
    // bezahlt, nur die Buchung in FI steht noch aus: das Geld ist da – die Stunde bleibt reserviert, bis nachgebucht oder geklärt ist
    const [wartet] = await DB`select 1 from tco.oz_zahlungen where ziel = 'BUCHUNG' and bezug = ${v.bid} and status = 'BEZAHLT' and klaerung_art = 'BUCHUNG' and geklaert_am is null limit 1`;
    if (wartet) { o.log?.(`Hallenbuchung ${v.bid}: bezahlt, Verbuchung steht noch aus – bleibt reserviert.`); continue; }
    if (vorkasseVerfallen(new Date(v.frist), seit, jetzt)) frei.push(v.bid as string);
  }
  if (!frei.length) return { freigegeben: 0 };
  const r = await withChange({ userId: null, username: 'Vorkasse', action: 'PLATZ_VORKASSE_FREI' }, (tx) => vorkasseFreigeben(tx, { bids: frei, jetzt }));
  for (const b of r) o.log?.(`Hallenbuchung ${b.bid} (${b.datum}) nicht bezahlt – wieder frei.`);
  const { verfallenMelden } = await import('../platz/vorkasse-mail.js');
  await verfallenMelden(DB, r).catch(() => 0);
  return { freigegeben: r.length };
}

// ---------------------------------------------------------------- Lesen

export interface Ausgabe {
  id: number; referenz: string; anbieter: Anbieter; anbieter_text: string; ziel: Ziel; ziel_text: string; bezug: string | null; name: string | null; betrag: number;
  text: string; status: Status; status_text: string; angelegt_am: string; bezahlt_am: string | null; internenr: string | null; ergebnis: string | null;
  klaerung: string | null; geklaert: boolean; fehler: string | null; transaktion: string | null; gutschein_id: number | null;
  /** nur die Buchung in FI ging nicht – das Portal bucht selbst nach */
  nachbuchung: boolean;
}
export const ausgabe = (z: Zeile): Ausgabe => ({
  id: z.id, referenz: z.referenz, anbieter: z.anbieter, anbieter_text: ANBIETER_TEXT[z.anbieter], ziel: z.ziel, ziel_text: ZIEL_TEXT[z.ziel], bezug: z.bezug, name: z.name,
  betrag: z.betrag, text: z.text, status: z.status, status_text: STATUS_TEXT[z.status], angelegt_am: new Date(z.angelegt_am).toISOString(),
  bezahlt_am: z.bezahlt_am ? new Date(z.bezahlt_am).toISOString() : null, internenr: z.internenr, ergebnis: z.ergebnis, klaerung: z.klaerung, geklaert: !!z.geklaert_am,
  fehler: z.fehler, transaktion: z.transaktion, gutschein_id: z.daten?.gutschein_id ? Number(z.daten.gutschein_id) : null,
  nachbuchung: z.klaerung_art === 'BUCHUNG' && !z.geklaert_am,
});

export async function liste(db: Db, f: { von: string; bis: string; status?: string | null }): Promise<Ausgabe[]> {
  return (await db`select ${ZEILE(db)} from tco.oz_zahlungen where ziel <> 'KARTENLESER' and angelegt_am::date between ${f.von} and ${f.bis}
                    ${f.status === 'KLAEREN' ? db`and klaerung is not null and geklaert_am is null` : f.status ? db`and status = ${f.status}` : db``}
                    order by id desc limit 1000`).map(zeileAus).map(ausgabe);
}
/** alle Zahlversuche – für die Liste der App „Onlinezahlungen“ (zahlung/vorgaenge.ts) */
export const alleLesen = async (db: Db): Promise<Ausgabe[]> => (await db`select ${ZEILE(db)} from tco.oz_zahlungen where ziel <> 'KARTENLESER' order by id desc`).map(zeileAus).map(ausgabe);
export async function meineLesen(db: Db, benutzerId: string): Promise<Ausgabe[]> {
  return (await db`select ${ZEILE(db)} from tco.oz_zahlungen where benutzer_id = ${benutzerId} and status <> 'NEU' order by id desc limit 50`).map(zeileAus).map(ausgabe);
}
export async function klaerenVermerken(tx: Db, id: number, wer: string): Promise<string> {
  const r = await tx`update tco.oz_zahlungen set geklaert_am = now(), geklaert_von = ${wer} where id = ${id} and klaerung is not null and geklaert_am is null returning referenz`;
  if (!r.length) throw new BusinessError('Zahlung nicht gefunden oder nichts zu klären.', 404);
  return `${r[0].referenz} als geklärt vermerkt.`;
}
