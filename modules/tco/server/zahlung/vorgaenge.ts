import type { Db } from '../verein.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { verbindungLesen } from '../../../../server/src/lib/verbindungen.js';
import { dat, eur, heute } from '../format.js';
import { vorkassenListe, type VorkasseZeile } from '../platz/vorkasse.js';
import { VERBINDUNG } from './anbieter.js';
import { bestandLesen } from './auswertung.js';
import { personenLesen } from './kontakt.js';
import { alleLesen, type Ausgabe } from './logik.js';
import {
  OFFENE_ABGLEICHE, ZWECK_GRUPPE, abgleichenAb, gebuehrenErgaenzen, quellenLesen, summen, tagBerlin, thekeAbLesen, type Gruppe, type Klaerung, type Summen, type Zeile,
} from './uebersicht.js';

/**
 * App „Onlinezahlungen“, Reiter „Zahlungen“ (29.12.2026, docs/tco/zahlungen.md): eine Liste statt der drei Listen „Alle Zahlungen“,
 * „Vorkasse Halle“ und „Online-Zahlungen“. Jeder Vorgang steht einmal da, mit einem Stand, dem nächsten Schritt und dem Weg des
 * Geldes (bezahlt → Beleg → Vereinskonto → FI).
 *
 *  - Rein (Tests: server/test/tco_zahlung_vorgaenge.test.ts): `vorgaenge()` führt den Abgleich (uebersicht.ts), die Zahlversuche
 *    (oz_zahlungen) und die Vorkassen zusammen.
 *  - Zu klären, wartend und unterwegs sind immer alle Vorgänge, unabhängig vom Zeitraum – sonst bliebe Älteres liegen.
 *  - Weg des Geldes: wurde bei der Zahlung schon gebucht (Geldtransit), steht FI vor dem Vereinskonto, sonst danach (30.12.2026).
 *  - Von Hand erledigen: Kartenzahlung einem Thekenbeleg zuordnen oder mit Grund abhaken (tco.su_klaerung), beides zurücknehmbar.
 */
export type Stand = 'KLAEREN' | 'WARTET' | 'UNTERWEGS' | 'FERTIG' | 'NICHT_BEZAHLT';
export interface Schritt { stand: 'ok' | 'offen' | 'fehlt'; titel: string; text: string }
export interface Kandidat { zeile: string; beleg: string; text: string }
export interface Vorgang {
  id: string; stand: Stand; stand_text: string; gruppe: Gruppe; tag: string | null; zeitpunkt: string | null;
  titel: string; info: string; weg: string; betrag: number;
  /** nächster Schritt in Klartext */
  schritt: string; schritt_text: string; geldweg: Schritt[];
  beleg: string | null; fi: string | null; gebuehr: number | null; ausgezahlt: string | null; karte: string | null; code: string | null; benutzer: string | null;
  /** Zahlversuch des Portals (Prüfen, Erneut verbuchen, Geklärt) */
  oz: { id: number; pruefen: boolean; verbuchen: boolean; geklaert: boolean } | null;
  /** offene Vorkasse (Zahlungseingang bestätigen) */
  vorkasse: { bid: string; datum: string; von: string | null; kunde: string; betrag: number } | null;
  /** mögliche Gegenstücke gleichen Betrags, das nächste zuerst */
  kandidaten: Kandidat[];
  /** darf mit Grund abgehakt werden / ist von Hand erledigt */
  abhaken: boolean; klaerung: Klaerung | null;
  /** vermutlich dasselbe Geld wie eine Kartenzahlung an einem Nachbartag – zählt nicht in Summen */
  doppelt?: boolean;
  /** Adressnummer der Person (Kontakt anzeigen, zahlung/kontakt.ts); fehlt am Kartenleser und bei Gästen */
  adrnr?: string;
}

/** so weit dürfen Kartenzahlung und Thekenbeleg für einen Vorschlag auseinanderliegen */
export const VORSCHLAG_TAGE = 14;
const tage = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;
const UHR = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' });
const uhr = (ts: string | null) => (ts ? UHR.format(new Date(ts)) : '');
const wann = (tag: string | null, ts: string | null) => `${tag ? dat(tag) : '–'}${ts ? `, ${uhr(ts)} Uhr` : ''}`;
const ohneVerein = (t: string) => t.replace(/^TC Oberthal\s*[–-]\s*/, '');
const cent = (b: number) => Math.round(b * 100);
const nr = (v: string) => String(Number(v) || v);

export interface Eingabe {
  zeilen: Zeile[]; oz: Ausgabe[]; vorkassen: VorkasseZeile[];
  /** erster Tag mit gespeicherter SumUp-Auszahlung – davor ist über die Auszahlung nichts bekannt */
  auszahlungAb: string | null;
  /** FI-Beleg der Sammelgutschrift je Transaktionscode */
  gutschrift: Map<string, string>;
}

export function vorgaenge({ zeilen, oz, vorkassen, auszahlungAb, gutschrift }: Eingabe): Vorgang[] {
  const ozNach = new Map(oz.map((o) => [o.referenz, o]));
  const terminal = (z: Zeile) => z.quelle === 'SUMUP' && z.abgleich === 'NUR_SUMUP' && z.betrag > 0 && !z.beleg && /^(Kartenterminal|–)/.test(z.weg_text);
  const freieZahlungen = zeilen.filter((z) => terminal(z) && z.tag);
  const freieBelege = zeilen.filter((z) => z.quelle === 'THEKE' && z.abgleich === 'NUR_PORTAL' && z.tag);
  const naechste = (z: Zeile, l: Zeile[]) => l.filter((x) => cent(x.betrag) === cent(z.betrag) && tage(x.tag!, z.tag!) <= VORSCHLAG_TAGE)
    .sort((a, b) => tage(a.tag!, z.tag!) - tage(b.tag!, z.tag!));

  const liste: Vorgang[] = zeilen.map((z) => {
    const o = z.beleg ? ozNach.get(z.beleg) : undefined;
    const ok = z.status === 'SUCCESSFUL';
    const erstattung = z.betrag < 0;
    const theke = z.zweck === 'THEKE' || z.zweck === 'OHNE';
    const fi = z.fi ?? (z.code ? gutschrift.get(z.code) ?? null : null);
    const ueberSumup = z.quelle === 'SUMUP';
    const kandidaten: Kandidat[] = !z.tag ? [] : terminal(z)
      ? naechste(z, freieBelege).map((b) => ({ zeile: z.id, beleg: b.beleg!, text: `${b.beleg} vom ${dat(b.tag!)}${b.wofuer ? `, ${b.wofuer}` : ''}` }))
      : freieBelege.includes(z) ? naechste(z, freieZahlungen).map((s) => ({ zeile: s.id, beleg: z.beleg!, text: `Kartenzahlung vom ${wann(s.tag, s.zeitpunkt)}` })) : [];

    let stand: Stand = 'FERTIG', stand_text = 'Erledigt', schritt = 'Alles erledigt', schritt_text = 'Hier ist nichts zu tun.';
    if (!ok) {
      stand = 'NICHT_BEZAHLT'; stand_text = z.status_text; schritt = 'Nichts zu tun'; schritt_text = 'Diese Zahlung kam nicht zustande.';
    } else if (OFFENE_ABGLEICHE.has(z.abgleich)) {
      stand = 'KLAEREN';
      if (z.abgleich === 'KLAEREN') {
        stand_text = o?.nachbuchung ? 'Buchung fehlt' : 'Nicht verbucht';
        schritt = o?.nachbuchung ? 'Einstellung für die Buchung berichtigen' : 'Zahlung verbuchen oder erstatten';
        schritt_text = `${o?.klaerung ?? z.hinweis ?? ''}${o?.nachbuchung ? ' Das Geld ist da. Das Portal bucht selbst nach, sobald die Einstellung stimmt.' : ''}`.trim();
      } else if (erstattung) {
        stand_text = 'Erstattung prüfen'; schritt = 'Erstattung prüfen und abhaken';
        schritt_text = 'Bei SumUp erstattet. Der Bankimport nimmt den Betrag mit der Auszahlung zurück. Prüfe, ob auch die Rechnung oder der Beleg stimmt.';
      } else if (kandidaten.length) {
        const k = kandidaten[0]!;
        stand_text = ueberSumup ? 'Beleg fehlt' : 'Zahlung fehlt';
        schritt = 'Passt vermutlich zusammen';
        schritt_text = `${ueberSumup ? 'Thekenbeleg ' : ''}${k.text}: gleicher Betrag, anderer Tag. Zuordnen klärt beide Fälle.`;
      } else if (ueberSumup) {
        stand_text = 'Beleg fehlt'; schritt = terminal(z) ? 'Thekenbeleg nacherfassen' : 'Beleg im Portal suchen';
        schritt_text = 'Bei SumUp bezahlt, im Portal gibt es dazu keinen Beleg.';
      } else {
        stand_text = 'Zahlung fehlt'; schritt = z.quelle === 'THEKE' ? 'Zahlart im Verzehrbuch prüfen' : 'Zahlung bei SumUp prüfen';
        schritt_text = z.quelle === 'THEKE' ? 'Als Karte kassiert, bei SumUp gibt es aber keine Zahlung über diesen Betrag. War es bar?' : 'Im Portal als bezahlt gebucht, bei SumUp nicht gefunden.';
      }
    } else if (ueberSumup && !erstattung && !z.ausgezahlt && auszahlungAb && z.tag && z.tag >= auszahlungAb) {
      stand = 'UNTERWEGS'; stand_text = 'Unterwegs zur Bank'; schritt = 'Nichts zu tun'; schritt_text = 'SumUp überweist den Betrag mit einer der nächsten Auszahlungen.';
    } else if (z.ausgezahlt && !fi) {
      stand_text = 'Ausgezahlt'; schritt = 'Gutschrift in FI buchen'; schritt_text = 'SumUp hat das Geld überwiesen. Gebucht wird es mit dem Bankimport in den FI-Belegen.';
    }
    if (z.klaerung) { schritt = z.klaerung.beleg ? 'Von Hand zugeordnet' : 'Von Hand erledigt'; schritt_text = `${z.klaerung.grund ? `${z.klaerung.grund} – ` : ''}${z.klaerung.von ?? ''}, ${dat(z.klaerung.am)}`; }

    const nichtGefunden = z.abgleich === 'NUR_PORTAL';
    const ohneBeleg = z.abgleich === 'NUR_SUMUP';
    // Sofort gebucht (Geldtransit bzw. PayPal-Konto): die FI-Buchung kommt vor dem Geldeingang. Sonst bucht erst die Gutschrift der Auszahlung.
    const sofortGebucht = !!z.fi && !(z.code && gutschrift.get(z.code) === z.fi);
    const konto: Schritt = { stand: z.ausgezahlt ? 'ok' : 'offen', titel: 'Auf dem Vereinskonto', text: z.ausgezahlt ? `ausgezahlt am ${dat(z.ausgezahlt)}` : ueberSumup ? 'noch kein Auszahlungstag bekannt' : z.quelle === 'PAYPAL' ? 'auf dem PayPal-Konto' : 'offen' };
    const inFi: Schritt = { stand: fi ? 'ok' : 'offen', titel: 'In FI gebucht', text: fi ? `FI-Beleg ${nr(fi)}` : theke || !ok ? 'mit dem Bankimport der Auszahlung' : 'noch nicht' };
    const geldweg: Schritt[] = [
      { stand: !ok || nichtGefunden ? 'fehlt' : 'ok', titel: erstattung ? 'Erstattet' : 'Bezahlt', text: !ok ? z.status_text : nichtGefunden ? 'bei SumUp nicht gefunden' : `${wann(z.tag, z.zeitpunkt)}, ${z.weg_text}` },
      { stand: ohneBeleg || z.abgleich === 'KLAEREN' ? 'fehlt' : !ok ? 'offen' : 'ok', titel: 'Beleg im Portal',
        text: z.beleg ? `${o?.ergebnis ?? z.wofuer ?? ''} (${z.beleg})`.trim() : ohneBeleg ? 'fehlt' : z.abgleich === 'TERMINAL' ? 'Kartenterminal Clubheim, kein Beleg nötig' : 'keiner' },
      ...(sofortGebucht ? [inFi, konto] : [konto, inFi]),
    ];
    return {
      id: z.id, stand, stand_text, gruppe: ZWECK_GRUPPE[z.zweck], tag: z.tag, zeitpunkt: z.zeitpunkt,
      titel: erstattung ? `Erstattung${o?.name ? ` · ${o.name}` : ''}` : o ? `${o.name ? `${o.name} · ` : ''}${o.ziel_text}` : z.wofuer && (z.beleg || theke && z.zweck === 'THEKE') ? z.wofuer : ueberSumup && z.weg_text.startsWith('Kartenterminal') ? 'Kartenleser' : z.wofuer ?? z.weg_text,
      info: o ? ohneVerein(o.ergebnis ?? o.text) : z.beleg ?? (z.karte ? `${z.karte}, ohne Beleg` : ohneBeleg ? 'ohne Beleg' : ''),
      weg: z.weg_text, betrag: z.betrag, schritt, schritt_text, geldweg,
      beleg: z.beleg, fi, gebuehr: z.gebuehr ?? null, ausgezahlt: z.ausgezahlt ?? null, karte: z.karte, code: z.code, benutzer: z.benutzer,
      oz: o && z.abgleich === 'KLAEREN' ? { id: o.id, pruefen: false, verbuchen: !o.internenr, geklaert: true } : null, vorkasse: null, kandidaten,
      abhaken: stand === 'KLAEREN' && z.abgleich !== 'KLAEREN', klaerung: z.klaerung ?? null, doppelt: z.doppelt,
    };
  });

  // Zahlversuche, die (noch) nicht bezahlt sind – mit der Vorkasse derselben Buchung in einer Zeile (der jüngste Versuch zählt)
  const vkNach = new Map(vorkassen.map((v) => [v.bid, v]));
  const mitVersuch = new Set<string>();
  for (const o of [...oz].sort((a, b) => b.id - a.id)) {
    if (o.status === 'BEZAHLT') { if (o.ziel === 'BUCHUNG' && o.bezug) mitVersuch.add(o.bezug); continue; }
    const v = o.ziel === 'BUCHUNG' && o.bezug ? vkNach.get(o.bezug) : undefined;
    const erster = !v || !mitVersuch.has(v.bid);
    if (v) mitVersuch.add(v.bid);
    const wartet = o.status === 'NEU' || o.status === 'OFFEN';
    liste.push(offenerVorgang(`oz-${o.referenz}`, o, erster ? v : undefined, wartet || (erster && v?.status === 'OFFEN')));
  }
  for (const v of vorkassen) {
    // online bezahlte stehen als Zahlung da
    if (mitVersuch.has(v.bid) || v.status === 'BEZAHLT') continue;
    liste.push(offenerVorgang(`vk-${v.bid}`, null, v, v.status === 'OFFEN'));
  }
  const key = (v: Vorgang) => `${v.tag ?? ''}|${v.zeitpunkt ?? '~'}`;
  return liste.sort((a, b) => key(b).localeCompare(key(a)));
}

function offenerVorgang(id: string, o: Ausgabe | null, v: VorkasseZeile | undefined, wartet: boolean): Vorgang {
  const zeitpunkt = o?.angelegt_am ?? v!.angelegt_am;
  const bar = v?.status === 'BESTAETIGT';
  const termin = v ? `Halle ${dat(v.datum)}${v.von ? `, ${v.von} Uhr` : ''}` : null;
  const frist = v?.status === 'OFFEN' ? `Reserviert bis ${v.bis} Uhr` : '';
  const stand: Stand = bar ? 'FERTIG' : wartet ? 'WARTET' : 'NICHT_BEZAHLT';
  const stand_text = bar ? 'Von Hand bestätigt' : wartet ? 'Wartet auf Zahlung' : v && v.status !== 'OFFEN' ? v.status_text : o?.status_text ?? '';
  return {
    id, stand, stand_text, gruppe: o ? ZWECK_GRUPPE[o.ziel] : 'halle', tag: tagBerlin(zeitpunkt), zeitpunkt,
    titel: `${(o?.name ?? v?.kunde) ? `${o?.name ?? v?.kunde} · ` : ''}${termin ?? o!.ziel_text}`,
    info: [frist, o?.fehler, bar ? v?.bemerkung : null].filter(Boolean).join(', ') || o?.referenz || `Buchung ${v?.bid}`,
    weg: o ? `Online (${o.anbieter_text})` : bar ? 'ohne Online-Zahlung' : 'Online', betrag: o?.betrag ?? v!.betrag,
    schritt: bar ? 'Alles erledigt' : wartet ? 'Wartet auf den Kunden' : 'Nichts zu tun',
    schritt_text: bar ? `Zahlungseingang bestätigt${v?.erledigt_von ? ` von ${v.erledigt_von}` : ''}. Die Stunde wird über „Rechnungen verwalten“ abgerechnet.`
      : wartet ? `${frist ? `${frist}, danach wird die Stunde wieder frei.` : 'Die Bezahlseite ist noch offen.'}${o?.fehler ? ` ${o.fehler}.` : ''}`
        : 'Nicht bezahlt. Hat der Kunde doch bezahlt, fragt „Prüfen“ den Stand beim Anbieter ab.',
    geldweg: [
      { stand: bar ? 'ok' : wartet ? 'offen' : 'fehlt', titel: 'Bezahlt', text: bar ? 'von Hand bestätigt' : wartet ? 'noch nicht' : stand_text },
      { stand: v?.rgnr ? 'ok' : 'offen', titel: 'Beleg im Portal', text: v?.rgnr ? `Rechnung ${v.rgnr}` : bar ? 'kommt mit der nächsten Hallenrechnung' : 'entsteht mit der Zahlung' },
      { stand: 'offen', titel: 'Auf dem Vereinskonto', text: 'offen' }, { stand: 'offen', titel: 'In FI gebucht', text: 'offen' },
    ],
    beleg: o?.referenz ?? null, fi: null, gebuehr: null, ausgezahlt: null, karte: null, code: o?.transaktion ?? null, benutzer: null,
    oz: o ? { id: o.id, pruefen: true, verbuchen: false, geklaert: false } : null,
    vorkasse: v?.status === 'OFFEN' ? { bid: v.bid, datum: v.datum, von: v.von, kunde: v.kunde, betrag: v.betrag } : null,
    kandidaten: [], abhaken: false, klaerung: null,
  };
}

async function abgeglichen(db: Db): Promise<{ zeilen: Zeile[]; sumupAb: string | null }> {
  const b = await bestandLesen(db);
  const q = await quellenLesen(db, { von: `${b.jahre.at(-1)}-01-01`, bis: b.heute });
  const eingerichtet = !!(await verbindungLesen(VERBINDUNG.SUMUP)).geheimnis?.trim();
  return { zeilen: abgleichenAb(eingerichtet || q.su.length ? q.su : null, q.portal, q.theke, b.sumupAb, await thekeAbLesen(db), q.hand), sumupAb: b.sumupAb };
}

export interface VorgaengeDaten {
  von: string; bis: string; heute: string; eingerichtet: boolean; hinweis: string | null; vorgaenge: Vorgang[]; summen: Summen;
  abholung: { am: string; von: string | null } | null;
}
/** Offene Vorgänge (zu klären, wartend, unterwegs) immer alle, dazu die übrigen im Zeitraum */
export async function vorgaengeLesen(db: Db, z: { von: string; bis: string }): Promise<VorgaengeDaten> {
  const a = await abgeglichen(db);
  const zeilen = await gebuehrenErgaenzen(db, a.zeilen);
  const [ab] = await db`select to_char(min(datum), 'YYYY-MM-DD') as ab from tco.su_auszahlungen where typ = 'PAYOUT' and status <> 'FAILED'`;
  const gutschrift = new Map((await db`select code, max(internenr) as internenr from tco.su_auszahlungen where internenr is not null and code is not null group by code`)
    .map((r) => [r.code as string, r.internenr as string]));
  const [holen] = await db`select to_char(zuletzt_am at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as am, zuletzt_von as von, ergebnis from tco.su_abholung where id = 1`;
  const eingerichtet = !!(await verbindungLesen(VERBINDUNG.SUMUP)).geheimnis?.trim();
  const alle = vorgaenge({ zeilen, oz: await alleLesen(db), vorkassen: await vorkassenListe(db, true), auszahlungAb: (ab?.ab as string | null) ?? null, gutschrift });
  const drin = (tag: string | null) => !!tag && tag >= z.von && tag <= z.bis;
  const hinweis = !eingerichtet && !a.sumupAb ? 'SumUp ist nicht eingerichtet (Administration → Schnittstellen → Online-Zahlung). Du siehst nur die Zahlungen aus dem Portal.'
    : eingerichtet && !holen?.am ? 'Noch nichts von SumUp abgeholt. Wähle „Von SumUp abholen“ oder warte auf den stündlichen Job.'
      : eingerichtet && /Auszahlungen nicht abgeholt/.test((holen?.ergebnis as string | null) ?? '') ? 'Der SumUp-API-Schlüssel darf die Auszahlungen nicht lesen (Recht payouts.read). Deshalb fehlen Gebühren und Auszahlungstage.'
        : a.sumupAb && z.von < a.sumupAb ? `SumUp-Zahlungen sind erst ab ${dat(a.sumupAb)} gespeichert. Davor wird nicht abgeglichen. Ältere holst du mit „Von SumUp abholen“ nach.` : null;
  const vorgaengeDrin = alle.filter((v) => v.stand === 'KLAEREN' || v.stand === 'WARTET' || v.stand === 'UNTERWEGS' || drin(v.tag));
  const personen = await personenLesen(db, vorgaengeDrin);
  return {
    ...z, heute: heute(), eingerichtet, hinweis, summen: summen(zeilen.filter((x) => drin(x.tag))),
    vorgaenge: vorgaengeDrin.map((v) => ({ ...v, adrnr: personen.get(v.id) })),
    abholung: holen?.am ? { am: holen.am as string, von: holen.von as string | null } : null,
  };
}

/** Kartenzahlung (su-…) einem Thekenbeleg gleichen Betrags zuordnen – beide müssen noch zu klären sein */
export async function klaerungZuordnen(tx: Db, zeile: string, beleg: string, wer: string): Promise<string> {
  const { zeilen } = await abgeglichen(tx);
  const s = zeilen.find((z) => z.id === zeile), b = zeilen.find((z) => z.quelle === 'THEKE' && z.beleg === beleg);
  if (!s || s.quelle !== 'SUMUP' || s.abgleich !== 'NUR_SUMUP' || s.betrag <= 0) throw new BusinessError('Diese Kartenzahlung ist nicht (mehr) zu klären.');
  if (!b || b.abgleich !== 'NUR_PORTAL') throw new BusinessError(`Der Thekenbeleg ${beleg} ist nicht (mehr) zu klären.`);
  if (cent(s.betrag) !== cent(b.betrag)) throw new BusinessError(`Die Beträge sind verschieden (${eur(s.betrag)} € und ${eur(b.betrag)} €).`);
  await tx`insert into tco.su_klaerung (zeile, beleg, erledigt_von) values (${zeile}, ${beleg}, ${wer})`;
  return `Kartenzahlung vom ${dat(s.tag)} dem Thekenbeleg ${beleg} zugeordnet.`;
}

/** Klärfall ohne Gegenstück mit Grund abhaken; Online-Zahlungen mit Klärungsfall erledigt „Geklärt“ (klaerenVermerken) */
export async function klaerungErledigen(tx: Db, zeile: string, grund: string, wer: string): Promise<string> {
  const z = (await abgeglichen(tx)).zeilen.find((x) => x.id === zeile);
  if (!z || (z.abgleich !== 'NUR_SUMUP' && z.abgleich !== 'NUR_PORTAL')) throw new BusinessError('Dieser Fall ist nicht (mehr) zu klären.');
  await tx`insert into tco.su_klaerung (zeile, grund, erledigt_von) values (${zeile}, ${grund}, ${wer})`;
  return 'Als erledigt abgehakt.';
}

export async function klaerungZuruecknehmen(tx: Db, zeile: string): Promise<string> {
  const r = await tx`delete from tco.su_klaerung where zeile = ${zeile} returning zeile`;
  if (!r.length) throw new BusinessError('Hier ist nichts zurückzunehmen.', 404);
  return 'Zurückgenommen. Der Fall ist wieder zu klären.';
}
