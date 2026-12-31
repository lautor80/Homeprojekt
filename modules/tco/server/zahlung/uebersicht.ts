import type { Db } from '../verein.js';
import { verbindungLesen } from '../../../../server/src/lib/verbindungen.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { addTage, dat, heute } from '../format.js';
import { ANBIETER_TEXT, SU_ART, SU_STATUS, SU_WEG, VERBINDUNG, sumupAuszahlungen, sumupTransaktionen, type SumupTransaktion } from './anbieter.js';
import { ZIEL_TEXT, type Ziel } from './regeln.js';
import { sumupNachverknuepfen } from '../fi/sumup-auszahlung.js';
import { kartenleserBelege, kartenleserBuchen } from '../fi/kartenleser.js';

/**
 * App „Onlinezahlungen“ (Finanzen → Onlinezahlungen): alle Kartenzahlungen und Online-Zahlungen des Vereins in einer Tabelle, abgeglichen
 * mit den Belegen im Portal.
 *
 *  - SumUp: die Transaktionshistorie des SumUp-Kontos (Kartenleser an der Theke, „Jetzt bezahlen“, Zahlungslinks), gespeichert in
 *    tco.su_transaktionen. Abgeholt vom Job „SumUp-Zahlungen abholen“ (stündlich, die letzten Tage) und über „Von SumUp abholen“
 *    in der App (gewählter Zeitraum); bekannte Transaktionen bekommen dabei ihren neuen Stand.
 *  - Portal: bezahlte Online-Zahlungen (tco.oz_zahlungen, SumUp und PayPal) und an der Theke mit Karte oder PayPal kassierte
 *    Belege (tco.vz_belege).
 *
 * Abgleich (rein, ohne Datenbank – Tests: server/test/tco_zahlung_uebersicht.test.ts):
 *  1. SumUp-Transaktion mit dem Transaktionscode einer Online-Zahlung des Portals → zugeordnet.
 *  2. Übrige erfolgreiche Kartenzahlung am Terminal → Thekenbeleg „Karte“ mit gleichem Betrag am selben Tag (je Beleg höchstens
 *     einmal, frühester zuerst) → zugeordnet.
 *  3. Übrige erfolgreiche Zahlungen → „nur bei SumUp“ (im Portal kein Beleg); Thekenbelege „Karte“ ohne Gegenstück →
 *     „nur im Portal“ (an der Theke als Karte kassiert, bei SumUp nicht gefunden).
 *     Liegen beide höchstens drei Tage auseinander (Beleg später erfasst), bleiben beide zu klären, das Geld zählt aber nur einmal (doppelteMarkieren).
 *  4. Vor der ersten gespeicherten SumUp-Transaktion wird nicht gegen SumUp geprüft („nicht geprüft“, abgleichenAb).
 *  5. Bezahlte Online-Zahlung mit offenem Klärungsfall (nicht verbucht) → „zu klären“ statt „zugeordnet“.
 *  PayPal wird nicht beim Anbieter abgefragt: Online-Zahlungen über PayPal hat PayPal beim Bezahlen bestätigt.
 */

export type Quelle = 'SUMUP' | 'PAYPAL' | 'THEKE';
export type Abgleich = 'ZUGEORDNET' | 'NUR_SUMUP' | 'NUR_PORTAL' | 'BESTAETIGT' | 'UNGEPRUEFT' | 'OHNE' | 'TERMINAL' | 'KLAEREN' | 'ERLEDIGT';
export const ABGLEICH_TEXT: Record<Abgleich, string> = {
  ZUGEORDNET: 'zugeordnet', NUR_SUMUP: 'nur bei SumUp', NUR_PORTAL: 'nur im Portal', BESTAETIGT: 'vom Anbieter bestätigt',
  UNGEPRUEFT: 'nicht geprüft', OHNE: '–', TERMINAL: 'Kartenterminal Clubheim', KLAEREN: 'bezahlt – zu klären', ERLEDIGT: 'von Hand erledigt',
};
/** Klärfälle: „Zu klären“ in „Onlinezahlungen“ */
export const OFFENE_ABGLEICHE: ReadonlySet<Abgleich> = new Set<Abgleich>(['NUR_SUMUP', 'NUR_PORTAL', 'KLAEREN']);
const QUELLE_TEXT: Record<Quelle, string> = { SUMUP: 'SumUp', PAYPAL: 'PayPal', THEKE: 'Theke' };

/** bezahlte Online-Zahlung des Portals */
export interface PortalZahlung {
  referenz: string; anbieter: 'SUMUP' | 'PAYPAL'; ziel: string; bezug: string | null; name: string | null; betrag: number;
  bezahlt_am: string | null; transaktion: string | null; ergebnis: string | null; internenr: string | null;
  /** Grund eines offenen Klärungsfalls (bezahlt, aber nicht verbucht); erledigte Fälle leer */
  klaerung?: string | null;
}
/** an der Theke mit Karte oder PayPal kassierter Beleg; `betrag` = der so bezahlte Teil (ohne Gutschein) */
export interface ThekeBeleg { rgnr: string; name: string | null; tag: string; betrag: number; zahlart: 'KARTE' | 'PAYPAL' }

/** von Hand erledigter Klärfall (tco.su_klaerung): Kartenzahlung einem Thekenbeleg zugeordnet (`beleg`) oder mit Grund abgehakt */
export interface Klaerung { zeile: string; beleg: string | null; grund: string | null; von: string | null; am: string }

/** wofür bezahlt wurde: Ziel der Online-Zahlung, Theke oder ohne Beleg im Portal (für die Auswertung, zahlung/auswertung.ts) */
export type Zweck = Ziel | 'THEKE' | 'OHNE';
export const ZWECK_TEXT: Record<Zweck, string> = { ...ZIEL_TEXT, THEKE: 'Theke', OHNE: 'ohne Beleg im Portal' };

export interface Zeile {
  id: string; zweck: Zweck; quelle: Quelle; quelle_text: string; zeitpunkt: string | null; tag: string | null;
  art_text: string; weg_text: string; karte: string | null; benutzer: string | null;
  /** Zahlungen positiv, Erstattungen und Rückbuchungen negativ */
  betrag: number; status: string; status_text: string; code: string | null;
  wofuer: string | null; beleg: string | null; fi: string | null; abgleich: Abgleich; abgleich_text: string; hinweis: string | null;
  /** SumUp-Gebühr und Tag der Auszahlung aufs Bankkonto (Payouts-API, tco.su_auszahlungen) – null, solange nicht ausgezahlt */
  gebuehr?: number | null; ausgezahlt?: string | null;
  /** Thekenbeleg, dessen Kartenzahlung an einem Nachbartag schon als „nur bei SumUp“ dasteht: zählt nicht in Summen */
  doppelt?: boolean;
  /** von Hand zugeordnet oder abgehakt (tco.su_klaerung) */
  klaerung?: Klaerung;
}

/** Kalendertag in Deutschland zu einem Zeitpunkt (ISO) */
// ein Formatierer für alle Zeilen – je Aufruf neu angelegt kostet er bei tausenden Zahlungen Sekunden
const TAG_BERLIN = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' });
export const tagBerlin = (ts: string | null) => (ts ? TAG_BERLIN.format(new Date(ts)) : null);
const cent = (b: number) => Math.round(b * 100);
const zielText = (p: PortalZahlung) => p.ergebnis ?? `${ZIEL_TEXT[p.ziel as Ziel] ?? p.ziel}${p.bezug ? ` ${p.bezug}` : ''}`;

const klaerHinweis = (p: PortalZahlung) => (p.klaerung ? `${p.klaerung} – im Reiter „Online-Zahlungen“ klären` : null);

/** so viele Tage dürfen Kartenzahlung und Thekenbeleg auseinanderliegen, um als dasselbe Geld zu gelten */
const NACHBARTAGE = 3;
const tageAbstand = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;
/**
 * Kartenzahlung am Terminal ohne Beleg und Thekenbeleg „Karte“ gleichen Betrags an einem Nachbartag sind vermutlich dasselbe Geld.
 * Beide bleiben zu klären (sicher ist es nicht), aber nur die SumUp-Zahlung zählt in den Summen. Je Zahlung höchstens ein Beleg, der nächste Tag zuerst.
 */
function doppelteMarkieren(zeilen: Zeile[], terminal: ReadonlySet<string>) {
  const frei = zeilen.filter((z) => z.quelle === 'SUMUP' && z.abgleich === 'NUR_SUMUP' && z.betrag > 0 && terminal.has(z.id) && z.tag);
  const belege = zeilen.filter((z) => z.quelle === 'THEKE' && z.abgleich === 'NUR_PORTAL' && z.tag);
  const paare = belege.flatMap((b) => frei.filter((s) => cent(s.betrag) === cent(b.betrag))
    .map((s) => ({ b, s, tage: tageAbstand(b.tag!, s.tag!) }))).filter((p) => p.tage <= NACHBARTAGE).sort((x, y) => x.tage - y.tage);
  const vergeben = new Set<Zeile>();
  for (const { b, s } of paare) {
    if (vergeben.has(b) || vergeben.has(s)) continue;
    vergeben.add(b); vergeben.add(s);
    b.doppelt = true;
    b.hinweis = `Vermutlich die Kartenzahlung vom ${dat(s.tag!)} (gleicher Betrag, anderer Tag) – zählt deshalb nicht noch einmal in den Summen`;
    s.hinweis = `Vermutlich Thekenbeleg ${b.beleg} vom ${dat(b.tag!)} (gleicher Betrag, anderer Tag)`;
  }
}

/**
 * terminalBis: erster Tag mit einem Thekenbeleg „Karte“ im Portal (thekeAbLesen). Davor wurde am Clubheim nur mit dem mobilen
 * Kartenterminal kassiert, ohne Beleg im Portal: solche Terminalzahlungen sind Theke-Erlös und nichts zu klären (20.12.2026).
 * null: kein solcher Zeitraum – jede Terminalzahlung braucht einen Thekenbeleg.
 */
export function abgleichen(su: SumupTransaktion[] | null, portal: PortalZahlung[], theke: ThekeBeleg[], terminalBis: string | null = null, hand: Klaerung[] = []): Zeile[] {
  const zeilen: Zeile[] = [];
  const nachCode = new Map(portal.filter((p) => p.anbieter === 'SUMUP' && p.transaktion).map((p) => [p.transaktion as string, p]));
  const benutztPortal = new Set<string>();
  const benutztTheke = new Set<string>();
  const vonHand = new Map(hand.map((h) => [h.zeile, h]));
  // von Hand zugeordnete Belege sind für den automatischen Abgleich vergeben
  const reserviert = new Set(hand.map((h) => h.beleg).filter((b): b is string => !!b));

  // frühere zuerst, damit der früheste Thekenbeleg zur frühesten Kartenzahlung des Tages kommt
  const sortiert = [...(su ?? [])].sort((a, b) => String(a.zeitpunkt ?? '').localeCompare(String(b.zeitpunkt ?? '')));
  for (const t of sortiert) {
    const ok = t.status === 'SUCCESSFUL';
    const tag = tagBerlin(t.zeitpunkt);
    const z: Zeile = {
      id: `su-${t.id || t.code}`, zweck: 'OHNE', quelle: 'SUMUP', quelle_text: QUELLE_TEXT.SUMUP, zeitpunkt: t.zeitpunkt, tag,
      art_text: t.art_text, weg_text: t.weg_text, karte: t.karte, benutzer: t.benutzer,
      betrag: t.art === 'PAYMENT' ? t.betrag : -t.betrag, status: t.status, status_text: t.status_text, code: t.code,
      wofuer: t.beschreibung, beleg: null, fi: null, abgleich: 'OHNE', abgleich_text: ABGLEICH_TEXT.OHNE, hinweis: null,
    };
    const p = t.code ? nachCode.get(t.code) : undefined;
    if (p) {
      benutztPortal.add(p.referenz);
      Object.assign(z, { zweck: p.ziel as Zweck, wofuer: zielText(p), beleg: p.referenz, fi: p.internenr, abgleich: (p.klaerung ? 'KLAEREN' : 'ZUGEORDNET') as Abgleich, hinweis: klaerHinweis(p) });
      if (p.name) z.wofuer = `${z.wofuer} · ${p.name}`;
    } else if (ok && t.art === 'PAYMENT') {
      const h = vonHand.get(z.id);
      const b = h?.beleg ? theke.find((x) => x.rgnr === h.beleg)
        : t.weg === 'POS' || t.weg === '' ? theke.find((x) => x.zahlart === 'KARTE' && !reserviert.has(x.rgnr) && !benutztTheke.has(x.rgnr) && x.tag === tag && cent(x.betrag) === cent(t.betrag)) : undefined;
      if (b) {
        benutztTheke.add(b.rgnr);
        Object.assign(z, { zweck: 'THEKE' as Zweck, wofuer: `Theke${b.name ? ` · ${b.name}` : ''}`, beleg: b.rgnr, abgleich: 'ZUGEORDNET' as Abgleich, ...(h?.beleg ? { klaerung: h } : {}) });
      } else if ((t.weg === 'POS' || t.weg === '') && terminalBis && tag && tag < terminalBis) {
        Object.assign(z, { zweck: 'THEKE' as Zweck, wofuer: 'Clubheim (Kartenterminal)', abgleich: 'TERMINAL' as Abgleich,
          hinweis: 'Am Kartenterminal kassiert, bevor die Theke im Portal genutzt wurde – Erlös Theke, nichts zu klären' });
      } else {
        Object.assign(z, { abgleich: 'NUR_SUMUP' as Abgleich, hinweis: t.weg === 'POS' ? 'Kartenzahlung ohne Thekenbeleg gleichen Betrags an diesem Tag' : 'Zahlung ohne Beleg im Portal' });
      }
    } else if (ok) {
      Object.assign(z, { abgleich: 'NUR_SUMUP' as Abgleich, hinweis: `${t.art_text} – im Portal von Hand erfassen` });
    }
    z.abgleich_text = ABGLEICH_TEXT[z.abgleich];
    zeilen.push(z);
  }

  for (const p of portal) {
    if (benutztPortal.has(p.referenz)) continue;
    const sumupDa = su !== null;
    const abgleich: Abgleich = p.klaerung ? 'KLAEREN' : p.anbieter === 'PAYPAL' ? 'BESTAETIGT' : sumupDa ? 'NUR_PORTAL' : 'UNGEPRUEFT';
    zeilen.push({
      id: `oz-${p.referenz}`, zweck: p.ziel as Zweck, quelle: p.anbieter, quelle_text: QUELLE_TEXT[p.anbieter], zeitpunkt: p.bezahlt_am, tag: tagBerlin(p.bezahlt_am),
      art_text: 'Zahlung', weg_text: 'Online (Jetzt bezahlen)', karte: null, benutzer: null,
      betrag: p.betrag, status: 'SUCCESSFUL', status_text: 'erfolgreich', code: p.transaktion,
      wofuer: `${zielText(p)}${p.name ? ` · ${p.name}` : ''}`, beleg: p.referenz, fi: p.internenr, abgleich, abgleich_text: ABGLEICH_TEXT[abgleich],
      hinweis: abgleich === 'NUR_PORTAL' ? 'Im Portal als von SumUp bezahlt gebucht, in der SumUp-Liste nicht gefunden' : klaerHinweis(p),
    });
  }

  for (const b of theke) {
    if (benutztTheke.has(b.rgnr)) continue;
    const abgleich: Abgleich = b.zahlart === 'KARTE' && su !== null ? 'NUR_PORTAL' : 'UNGEPRUEFT';
    zeilen.push({
      id: `vz-${b.rgnr}`, zweck: 'THEKE', quelle: 'THEKE', quelle_text: QUELLE_TEXT.THEKE, zeitpunkt: null, tag: b.tag,
      art_text: 'Zahlung', weg_text: b.zahlart === 'KARTE' ? 'Karte (Theke)' : 'PayPal (Theke)', karte: null, benutzer: null,
      betrag: b.betrag, status: 'SUCCESSFUL', status_text: 'kassiert', code: null,
      wofuer: `Theke${b.name ? ` · ${b.name}` : ''}`, beleg: b.rgnr, fi: null, abgleich, abgleich_text: ABGLEICH_TEXT[abgleich],
      hinweis: abgleich === 'NUR_PORTAL' ? 'An der Theke als Karte kassiert, bei SumUp keine Zahlung gleichen Betrags an diesem Tag' : null,
    });
  }

  doppelteMarkieren(zeilen, new Set((su ?? []).filter((t) => t.weg === 'POS' || t.weg === '').map((t) => `su-${t.id || t.code}`)));
  for (const z of zeilen) {
    const h = vonHand.get(z.id);
    if (h && !h.beleg && (z.abgleich === 'NUR_SUMUP' || z.abgleich === 'NUR_PORTAL')) {
      Object.assign(z, { klaerung: h, abgleich: 'ERLEDIGT' as Abgleich, abgleich_text: ABGLEICH_TEXT.ERLEDIGT, hinweis: `${h.grund}${h.von ? ` (${h.von})` : ''}` });
    }
  }

  // neueste zuerst; Thekenbelege ohne Uhrzeit ans Ende ihres Tages
  const schluessel = (z: Zeile) => z.zeitpunkt ? `${z.tag}|${z.zeitpunkt}` : `${z.tag ?? ''}|~`;
  return zeilen.sort((a, b) => schluessel(b).localeCompare(schluessel(a)));
}

/**
 * Abgleich mit Datenstand: vor `sumupAb` (erste gespeicherte SumUp-Transaktion) gibt es nichts, wogegen geprüft werden könnte –
 * dort „nicht geprüft“ statt „nur im Portal“. Online-Zahlungen mit gespeichertem Transaktionscode gehören immer zu SumUp.
 * `su` null: SumUp gar nicht da (nicht eingerichtet, nichts gespeichert) – alles „nicht geprüft“.
 */
export function abgleichenAb(su: SumupTransaktion[] | null, portal: PortalZahlung[], theke: ThekeBeleg[], sumupAb: string | null, terminalBis: string | null = null, hand: Klaerung[] = []): Zeile[] {
  if (su === null || !sumupAb) return abgleichen(su === null || !su.length ? null : su, portal, theke, terminalBis, hand);
  const codes = new Set(su.map((t) => t.code).filter(Boolean));
  const handBeleg = new Set(hand.map((h) => h.beleg).filter(Boolean));
  const vorher = (tag: string | null) => !tag || tag < sumupAb;
  const portalVor = portal.filter((p) => vorher(tagBerlin(p.bezahlt_am)) && !(p.transaktion && codes.has(p.transaktion)));
  const portalNach = portal.filter((p) => !portalVor.includes(p));
  const zeilen = [...abgleichen(null, portalVor, theke.filter((t) => vorher(t.tag) && !handBeleg.has(t.rgnr)), null, hand), ...abgleichen(su, portalNach, theke.filter((t) => !vorher(t.tag) || handBeleg.has(t.rgnr)), terminalBis, hand)];
  const schluessel = (z: Zeile) => z.zeitpunkt ? `${z.tag}|${z.zeitpunkt}` : `${z.tag ?? ''}|~`;
  return zeilen.sort((a, b) => schluessel(b).localeCompare(schluessel(a)));
}

/** erster Tag mit einem bezahlten Thekenbeleg „Karte“ – ab dann gehört zu jeder Terminalzahlung ein Beleg; ohne Beleg: offen in die Zukunft */
export async function thekeAbLesen(db: Db): Promise<string> {
  const [r] = await db`select to_char(min(bezahlt_am), 'YYYY-MM-DD') as ab from tco.vz_belege where status = 'BEZAHLT' and zahlart = 'KARTE'`;
  return (r?.ab as string | null) ?? '9999-12-31';
}

/** erster Kalendertag (Deutschland) mit gespeicherter SumUp-Transaktion */
export async function sumupAbLesen(db: Db): Promise<string | null> {
  const [r] = await db`select to_char(min(zeitpunkt at time zone 'Europe/Berlin'), 'YYYY-MM-DD') as ab from tco.su_transaktionen`;
  return (r?.ab as string | null) ?? null;
}

/** halle/theke/sonstige: erfolgreiche Zahlungen (abzüglich Erstattungen) nach Zweck – wie die Sammelgutschrift sie aufteilt:
 *  Halle = Hallenrechnung und Vorkasse (Erlös Halle, 8003), Theke = Theke-Belege und SumUp ohne Portal-Beleg (Kartenleser, 8005),
 *  sonstige = Teilnahmegebühren und Gutschein-Käufe (eigene Erlöskonten) */
export interface Summen { eingang: number; erstattet: number; netto: number; zugeordnet: number; offen: number; gebuehren: number; halle: number; theke: number; sonstige: number }
export type Gruppe = 'halle' | 'theke' | 'sonstige';
export const ZWECK_GRUPPE: Record<Zweck, Gruppe> = { RECHNUNG: 'halle', BUCHUNG: 'halle', THEKE: 'theke', OHNE: 'theke', VERANSTALTUNG: 'sonstige', GUTSCHEIN: 'sonstige' };
export function summen(zeilen: Zeile[]): Summen {
  const ok = zeilen.filter((z) => z.status === 'SUCCESSFUL' && !z.doppelt);
  const r = (n: number) => Math.round(n * 100) / 100;
  const eingang = r(ok.filter((z) => z.betrag > 0).reduce((s, z) => s + z.betrag, 0));
  const erstattet = r(-ok.filter((z) => z.betrag < 0).reduce((s, z) => s + z.betrag, 0));
  const gruppe = (g: 'halle' | 'theke' | 'sonstige') => r(ok.filter((z) => ZWECK_GRUPPE[z.zweck] === g).reduce((s, z) => s + z.betrag, 0));
  return {
    halle: gruppe('halle'), theke: gruppe('theke'), sonstige: gruppe('sonstige'),
    eingang, erstattet, netto: r(eingang - erstattet), gebuehren: r(zeilen.reduce((x, z) => x + (z.gebuehr ?? 0), 0)),
    zugeordnet: zeilen.filter((z) => z.abgleich === 'ZUGEORDNET').length,
    offen: zeilen.filter((z) => OFFENE_ABGLEICHE.has(z.abgleich)).length,
  };
}

/** Transaktionen des SumUp-Kontos im Zeitraum (ISO-Zeitpunkte) abholen und speichern – neue einfügen, bekannte aktualisieren */
export async function sumupAbholen(db: Db, z: { von: string; bis: string }, wer: string): Promise<{ text: string; neu: number; geaendert: number; mehr: boolean }> {
  const v = await verbindungLesen(VERBINDUNG.SUMUP);
  if (!v.geheimnis?.trim()) throw new BusinessError('SumUp ist nicht eingerichtet (Administration → Schnittstellen → Online-Zahlung).');
  const r = await sumupTransaktionen(v, z);
  let neu = 0, geaendert = 0;
  for (const t of r.transaktionen) {
    if (!t.id) continue;
    const [x] = await db`
      insert into tco.su_transaktionen (id, code, zeitpunkt, betrag, waehrung, status, art, weg, karte, benutzer, beschreibung, haendler)
      values (${t.id}, ${t.code}, ${t.zeitpunkt}, ${t.betrag}, ${t.waehrung}, ${t.status}, ${t.art}, ${t.weg}, ${t.karte}, ${t.benutzer}, ${t.beschreibung}, ${r.haendler})
      on conflict (id) do update set code = excluded.code, zeitpunkt = excluded.zeitpunkt, betrag = excluded.betrag, waehrung = excluded.waehrung,
        status = excluded.status, art = excluded.art, weg = excluded.weg, karte = excluded.karte, benutzer = excluded.benutzer,
        beschreibung = excluded.beschreibung, haendler = excluded.haendler, geaendert_am = now()
      where (tco.su_transaktionen.status, tco.su_transaktionen.betrag, tco.su_transaktionen.art) is distinct from (excluded.status, excluded.betrag, excluded.art)
      returning (xmax = 0) as eingefuegt`;
    if (x?.eingefuegt) neu++; else if (x) geaendert++;
  }
  // Auszahlungen mit Gebühren: vom ersten Tag bis heute (SumUp zahlt einige Tage nach der Zahlung aus)
  let auszahlung: string;
  try {
    const a = await sumupAuszahlungen(v, { von: z.von.slice(0, 10), bis: heute() });
    for (const x of a) {
      await db`insert into tco.su_auszahlungen (id, typ, code, datum, betrag, gebuehr, waehrung, status, referenz)
               values (${x.id}, ${x.typ}, ${x.code}, ${x.datum}, ${x.betrag}, ${x.gebuehr}, ${x.waehrung}, ${x.status}, ${x.referenz})
               on conflict (id) do update set typ = excluded.typ, code = excluded.code, datum = excluded.datum, betrag = excluded.betrag,
                 gebuehr = excluded.gebuehr, status = excluded.status, referenz = excluded.referenz, abgeholt_am = now()`;
    }
    auszahlung = ` ${a.length} Auszahlungseinträge mit Gebühren.`;
  } catch (e) {
    auszahlung = ` Auszahlungen nicht abgeholt: ${(e as Error).message} (der API-Schlüssel braucht das Recht für Auszahlungen, payouts.read).`;
  }
  // Gutschriften, die vor ihren Auszahlungsdaten gebucht wurden, bekommen jetzt ihre Verknüpfung
  const verknuepft = await sumupNachverknuepfen(db);
  if (verknuepft) auszahlung += ` ${verknuepft} ${verknuepft === 1 ? 'Auszahlung' : 'Auszahlungen'} mit dem FI-Beleg verknüpft.`;
  // Zahlungen am Kartenleser am Zahltag auf dem Verrechnungskonto buchen – erst jetzt ist bekannt, was schon ausgezahlt ist
  const kl = await kartenleserBuchen(db);
  if (kl.gebucht) auszahlung += ` ${kl.gebucht} ${kl.gebucht === 1 ? 'Kartenzahlung' : 'Kartenzahlungen'} gebucht.`;
  if (kl.storniert) auszahlung += ` ${kl.storniert} abgebrochene storniert.`;
  if (kl.fehler.length) auszahlung += ` Nicht gebucht: ${kl.fehler.slice(0, 3).join('; ')}${kl.fehler.length > 3 ? ' …' : ''}`;
  const text = `SumUp: ${r.transaktionen.length} Transaktionen abgeholt, ${neu} neu, ${geaendert} mit neuem Stand.${r.mehr ? ' Es gibt noch mehr – bitte einen kürzeren Zeitraum abholen.' : ''}${auszahlung}`;
  await db`update tco.su_abholung set zuletzt_am = now(), zuletzt_von = ${wer}, ergebnis = ${text} where id = 1`;
  return { text, neu, geaendert, mehr: r.mehr };
}

/** für den Job: ab der jüngsten gespeicherten Transaktion (3 Tage Überlappung für geänderte Stände), beim ersten Mal 90 Tage */
export async function sumupAbholenJob(db: Db): Promise<string | null> {
  const v = await verbindungLesen(VERBINDUNG.SUMUP);
  if (!v.geheimnis?.trim()) return null;
  const [m] = await db`select to_char(max(zeitpunkt) at time zone 'UTC', 'YYYY-MM-DD') as tag from tco.su_transaktionen`;
  const von = m?.tag ? addTage(m.tag as string, -3) : addTage(heute(), -90);
  return (await sumupAbholen(db, { von: `${von}T00:00:00Z`, bis: new Date().toISOString().replace(/\.\d+Z$/, 'Z') }, 'Job')).text;
}

const alsSumup = (r: Record<string, any>): SumupTransaktion => ({
  id: r.id, code: r.code, zeitpunkt: r.zeitpunkt, betrag: Number(r.betrag), waehrung: r.waehrung,
  status: r.status, status_text: SU_STATUS[r.status] ?? (String(r.status).toLowerCase() || '–'),
  art: r.art, art_text: SU_ART[r.art] ?? r.art, weg: r.weg, weg_text: SU_WEG[r.weg] ?? (r.weg || '–'),
  karte: r.karte, benutzer: r.benutzer, beschreibung: r.beschreibung,
});

const thekeLesen = async (db: Db, wo: any): Promise<ThekeBeleg[]> => (await db`
    select b.rgnr, coalesce(nullif(b.gast_name, ''), nullif(trim(concat_ws(' ', m.vorname, m.nachname)), '')) as name,
           to_char(b.bezahlt_am, 'YYYY-MM-DD') as tag, (b.betrag - coalesce(b.gutschein_betrag, 0))::float8 as betrag, b.zahlart
      from tco.vz_belege b left join tco.mitglieder m on m.adrnr = b.adrnr
     where b.status = 'BEZAHLT' and b.zahlart in ('KARTE', 'PAYPAL') ${wo}
       and b.betrag - coalesce(b.gutschein_betrag, 0) > 0
     order by b.bezahlt_am, b.rgnr`) as unknown as ThekeBeleg[];

/** Rohdaten im Zeitraum (Kalendertage in Deutschland): gespeicherte SumUp-Transaktionen, bezahlte Online-Zahlungen, Thekenbelege mit Karte/PayPal */
export async function quellenLesen(db: Db, z: { von: string; bis: string }): Promise<{ su: SumupTransaktion[]; portal: PortalZahlung[]; theke: ThekeBeleg[]; hand: Klaerung[] }> {
  const su = (await db`
    select id, code, to_char(zeitpunkt at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as zeitpunkt, betrag::float8 as betrag, waehrung, status, art, weg,
           karte, benutzer, beschreibung
      from tco.su_transaktionen
     where (zeitpunkt at time zone 'Europe/Berlin')::date between ${z.von} and ${z.bis}
     order by zeitpunkt`).map(alsSumup);
  const portal = (await db`
    select referenz, anbieter, ziel, bezug, name, betrag::float8 as betrag, to_char(bezahlt_am at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as bezahlt_am,
           transaktion, ergebnis, internenr, case when geklaert_am is null then klaerung end as klaerung
      from tco.oz_zahlungen
     where status = 'BEZAHLT' and ziel <> 'KARTENLESER' and (bezahlt_am at time zone 'Europe/Berlin')::date between ${z.von} and ${z.bis}
     order by bezahlt_am`) as unknown as PortalZahlung[];
  // SumUp-Zahlungen des Portals, die knapp außerhalb des Zeitraums als bezahlt vermerkt sind, aber im Zeitraum bei SumUp stehen
  const codes = su.map((t) => t.code).filter((c): c is string => !!c && !portal.some((p) => p.transaktion === c));
  if (codes.length) {
    portal.push(...(await db`
      select referenz, anbieter, ziel, bezug, name, betrag::float8 as betrag, to_char(bezahlt_am at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as bezahlt_am,
             transaktion, ergebnis, internenr, case when geklaert_am is null then klaerung end as klaerung
        from tco.oz_zahlungen where anbieter = 'SUMUP' and ziel <> 'KARTENLESER' and transaktion = any(${codes}::text[])`) as unknown as PortalZahlung[]);
  }
  const theke = await thekeLesen(db, db`and b.bezahlt_am between ${z.von} and ${z.bis}`);
  const hand = (await db`select zeile, beleg, grund, erledigt_von as von, to_char(erledigt_am at time zone 'Europe/Berlin', 'YYYY-MM-DD') as am from tco.su_klaerung`) as unknown as Klaerung[];
  // von Hand zugeordnet: der Beleg gehört zur Zahlung, auch wenn er knapp außerhalb des Zeitraums liegt – und fehlt, wenn die Zahlung außerhalb liegt
  const suIds = new Set(su.map((t) => `su-${t.id || t.code}`));
  const fremd = new Set(hand.filter((h) => h.beleg && !suIds.has(h.zeile)).map((h) => h.beleg));
  const fehlend = hand.filter((h) => h.beleg && suIds.has(h.zeile) && !theke.some((t) => t.rgnr === h.beleg)).map((h) => h.beleg as string);
  const nachgeladen = fehlend.length ? await thekeLesen(db, db`and b.rgnr = any(${fehlend}::text[])`) : [];
  return { su, portal, theke: [...theke.filter((t) => !fremd.has(t.rgnr)), ...nachgeladen], hand };
}

/** Gebühr und Auszahlungstag je SumUp-Zahlung aus den gespeicherten Auszahlungen (über den Transaktionscode) */
export async function gebuehrenErgaenzen(db: Db, zeilen: Zeile[]): Promise<Zeile[]> {
  const codes = [...new Set(zeilen.map((z) => z.code).filter((c): c is string => !!c))];
  if (!codes.length) return zeilen.map((z) => ({ ...z, gebuehr: null, ausgezahlt: null }));
  const a = await db`select code, sum(gebuehr)::float8 as gebuehr, to_char(max(datum), 'YYYY-MM-DD') as datum
                       from tco.su_auszahlungen where code = any(${codes}::text[]) and typ = 'PAYOUT' and status <> 'FAILED' group by code`;
  // am Kartenleser bezahlt: FI-Beleg der Einbuchung auf dem Verrechnungskonto
  const leser = await kartenleserBelege(db, codes);
  const m = new Map(a.map((x) => [x.code as string, { gebuehr: Number(x.gebuehr), datum: x.datum as string }]));
  return zeilen.map((z) => {
    const x = z.code && (z.quelle === 'SUMUP' || z.quelle === 'THEKE' || z.quelle === 'PAYPAL') ? m.get(z.code) : undefined;
    return { ...z, fi: z.fi ?? (z.code && z.betrag > 0 ? leser.get(z.code) ?? null : null), gebuehr: x ? x.gebuehr : null, ausgezahlt: x ? x.datum : null };
  });
}

/** Alles für die App: gespeicherte SumUp-Transaktionen, Portal-Zahlungen und Thekenbelege im Zeitraum (Kalendertage in Deutschland) */
export async function uebersichtLesen(db: Db, z: { von: string; bis: string }) {
  const v = await verbindungLesen(VERBINDUNG.SUMUP);
  const [ab] = await db`select to_char(zuletzt_am at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as zuletzt_am, zuletzt_von, ergebnis from tco.su_abholung where id = 1`;
  const { su: gespeichert, portal, theke, hand } = await quellenLesen(db, z);
  const eingerichtet = !!v.geheimnis?.trim();
  const sumupAb = await sumupAbLesen(db);
  // ohne SumUp-Zugang und ohne gespeicherte Daten kein Abgleich gegen SumUp
  const su = eingerichtet || gespeichert.length ? gespeichert : null;
  const hinweis = !eingerichtet && !gespeichert.length && !sumupAb ? 'SumUp ist nicht eingerichtet (Administration → Schnittstellen → Online-Zahlung) – es stehen nur die Zahlungen aus dem Portal da.'
    : eingerichtet && !ab?.zuletzt_am ? 'Noch nichts von SumUp abgeholt – „Von SumUp abholen“ wählen oder auf den Job warten (stündlich).'
      : eingerichtet && /Auszahlungen nicht abgeholt/.test((ab?.ergebnis as string | null) ?? '') ? `Der SumUp-API-Schlüssel darf die Auszahlungen nicht lesen (Recht payouts.read fehlt oder SumUp lehnt ab) – ohne sie fehlen Gebühren, und der Bankimport kann die Sammelgutschrift nur geschätzt in Halle und Theke aufteilen. Letzte Abholung: ${(ab?.ergebnis as string).replace(/^.*Auszahlungen nicht abgeholt: /, '')}`
      : sumupAb && z.von < sumupAb ? `SumUp-Transaktionen sind erst ab ${dat(sumupAb)} gespeichert – davor wird nicht gegen SumUp abgeglichen („nicht geprüft“). Ältere Zeiträume mit „Von SumUp abholen“ nachholen (je höchstens ein Jahr).` : null;
  const zeilen = await gebuehrenErgaenzen(db, abgleichenAb(su, portal, theke, sumupAb, await thekeAbLesen(db), hand));
  return {
    von: z.von, bis: z.bis, sumup: su !== null, sumupAb, eingerichtet, hinweis, zeilen, summen: summen(zeilen), anbieter: ANBIETER_TEXT,
    abholung: ab?.zuletzt_am ? { am: ab.zuletzt_am as string, von: ab.zuletzt_von as string | null, ergebnis: ab.ergebnis as string | null } : null,
  };
}

const csvFeld = (v: string) => {
  const t = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[";\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};
/** CSV für Excel: Semikolon, deutsches Zahlenformat, UTF-8 mit BOM */
export function csvSchreiben(zeilen: Zeile[]): string {
  const kopf = ['Tag', 'Uhrzeit', 'Quelle', 'Art', 'Weg', 'Karte', 'Betrag', 'Gebühr', 'Ausgezahlt am', 'Stand', 'Transaktion', 'Wofür', 'Beleg im Portal', 'FI-Beleg', 'Abgleich', 'Hinweis'];
  const de = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '');
  const uhr = (ts: string | null) => (ts ? new Date(ts).toLocaleTimeString('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' }) : '');
  const daten = zeilen.map((z) => [
    de(z.tag), uhr(z.zeitpunkt), z.quelle_text, z.art_text, z.weg_text, z.karte ?? '', z.betrag.toFixed(2).replace('.', ','),
    z.gebuehr == null ? '' : z.gebuehr.toFixed(2).replace('.', ','), de(z.ausgezahlt ?? null), z.status_text, z.code ?? '',
    z.wofuer ?? '', z.beleg ?? '', z.fi ? String(Number(z.fi)) : '', z.abgleich_text, z.hinweis ?? '',
  ].map((x, i) => (i === 6 || i === 7 ? x : csvFeld(x))).join(';'));
  return `\uFEFF${[kopf.join(';'), ...daten].join('\r\n')}\r\n`;
}
