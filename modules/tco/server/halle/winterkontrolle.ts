import type { Db } from '../verein.js';
import type { SbDaten } from '../sport/spielbericht-logik.js';
import { anteileVerteilen, eigeneSeiten, einsaetzeZaehlen, istJugend, istWinterhallenrunde, konkurrenzAusLiga } from './spieltag-anteile.js';
import { eigenerVerein, gegnerSpieler, spielberichtText } from './sammel.js';
import { vereinLesen } from '../verein.js';

/**
 * Kontrolle Winterhallenrunde (docs/tco/winterhallenrunde-kontrolle.md): alle eingesetzten Spieler der eigenen Mannschaften
 * (auch Nichtmitglieder; ohne Gegner und ohne Jugend) je Spieltag – mit Rechnung, Rechnungsempfänger und Stand.
 *
 * Woher der Stand kommt:
 *  1. `tco.sb_verrechnung` – beim Buchen aus dem Dialog „Rechnungen ohne Hallenbuchung“ geschrieben (abgerechnet/ausgelassen).
 *  2. Ältere Abrechnungen ohne diese Verknüpfung: Rechnungspositionen mit dem Text des Spielberichts, dem Spieler über
 *     „für <Name>“ bzw. den Rechnungsempfänger zugeordnet (`quelle: 'TEXT'`, im Bericht als „über Text zugeordnet“).
 *  3. Positionen der Person auf dem Erlöskonto der Winterhallenrunde (8009) im Zeitraum der Runde – auch wenn der Text anders
 *     lautet oder der Spieltag nicht über „Aus Spielbericht“ abgerechnet wurde (`quelle: 'KONTO'`). Person = Rechnungsempfänger
 *     (Name bzw. Adressnummer) oder „für <Name>“ auf der Rechnung eines Hauptzahlers. Je Spieltag: erst die Position, deren Text
 *     das Datum des Spieltags nennt, sonst die älteste noch freie ab dem Spieltag, sonst die älteste freie überhaupt.
 *  4. Spieltage, die nur über Rechnungen bekannt sind (kein Spieltag unter Spielberichte, z. B. vor dem Import aus nuLiga): jede noch freie
 *     Position der Saison mit „Winterhallenrunde“ und einem Datum im Text – egal auf welchem Konto (früher 8003 mit Produkt 093) – wird
 *     zu einem Spieltag dieses Datums zusammengefasst (`ausRechnung`, `quelle: 'RECHNUNG'`). Einzel/Doppel sind dann nicht bekannt.
 *     Jugend (Text) zählt nie, Daten mit Spielbericht bleiben bei ihrem Spieltag.
 *
 * Preis ohne Rechnung (`richtpreis`, Torsten 14.12.2026): Für jeden Einsatz ohne Rechnung – offen, ausgelassen, keine Rechnung gefunden –
 * steht der Preis, den der Spieler nach den Hallenpreisen zu tragen hätte: Preis des Produkts für Spieltage der Winterhallenrunde
 * (Einstellungen, Vorgabe 400) am Tag des Spiels, verteilt nach Einsätzen auf alle Spieler des Spieltags wie bei „Aus Spielbericht“.
 * Hilft den Mannschaftsführern auch bei Mannschaften, die nicht über den Verein abgerechnet werden. Zählt nie zu „Betrag“/„bezahlt“.
 *
 *  5. Nichts gefunden: Spieltag verrechnet → „keine Rechnung gefunden“ (UNKLAR; mit Verknüpfung abgerechnet → ausgelassen,
 *     die Zeile wurde im Dialog entfernt), sonst offen.
 */
export type KontrollStand = 'ABGERECHNET' | 'OFFEN' | 'AUSGELASSEN' | 'UNKLAR';

export interface KontrollEinsatz {
  /** Schlüssel des Spielers im Spielbericht */
  key: string; name: string; einzel: number; doppel: number;
  stand: KontrollStand;
  betrag: number | null; rgnr: string | null; rgStatus: string | null; bezahlt: string | null;
  /** Rechnungsempfänger und ob er ein Hauptzahler (nicht der Spieler selbst) ist */
  an: string | null; hauptzahler: boolean;
  /** Kunde der Rechnung, wie in der App „Rechnungen verwalten“ (Absprung /tco/halle?kunde=…&rgnr=…) */
  kunde: string | null;
  grund: string | null;
  /** Preis ohne Rechnung: Anteil am Hallenpreis des Spieltags nach Einsätzen – nur gesetzt, wenn der Einsatz nicht abgerechnet ist */
  richtpreis?: number | null;
  /** LINK = beim Buchen gespeichert, TEXT = über den Positionstext, KONTO = über das Erlöskonto der Winterhallenrunde und den Namen zugeordnet,
   *  RECHNUNG = Spieltag ohne Spielbericht, nur aus der Rechnungsposition („Winterhallenrunde <Datum>“) bekannt */
  quelle: 'LINK' | 'TEXT' | 'KONTO' | 'RECHNUNG' | null;
}
export interface KontrollSpieltag {
  id: number; datum: string; liga: string; mannschaft: string; heim: string; gast: string; verrechnet: boolean;
  /** nur aus Rechnungspositionen bekannt (kein Spielbericht) – id ist dann negativ (−JJJJMMTT), kein Absprung zum Spielbericht */
  ausRechnung?: boolean;
  einsaetze: KontrollEinsatz[];
}
export interface KontrollSpieler {
  key: string; name: string; mitglied: boolean; mannschaften: string[];
  einzel: number; doppel: number; spieltage: number;
  /** Spieltage je Stand und Summen */
  abgerechnet: number; offen: number; ausgelassen: number; unklar: number; betrag: number; bezahlt: number;
  /** Summe der Preise ohne Rechnung (richtpreis) */
  richt: number;
}
export interface Winterkontrolle {
  saison: string | null; saisons: string[];
  spieltage: KontrollSpieltag[]; spieler: KontrollSpieler[];
  /** gespielte Spieltage eigener Mannschaften ohne Spielbericht – ohne Bericht sind die Einsätze nicht bekannt, sie fehlen sonst unbemerkt */
  ohneBericht: { id: number; datum: string; mannschaft: string; heim: string; gast: string; auswaerts: boolean }[];
  summe: { spieler: number; einsaetze: number; abgerechnet: number; offen: number; ausgelassen: number; unklar: number; betrag: number; bezahlt: number; richt: number };
  /** Produkt, aus dem der Preis ohne Rechnung kommt (Schlüssel und Text) – null: keines eingestellt */
  richtProdukt: string | null;
}

/** Name als sortierte Wortmenge – „Eins, Anton“ und „ANTON EINS“ sind dieselbe Person */
export const nameSchluessel = (s: string) => s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean).sort().join(' ');

/** Datum im Positionstext („7.11.2026“, „Sa. 24.10.2026“, „14.11.2026 16:30“) als JJJJ-MM-TT */
export function datumAusText(text: string): string | null {
  const m = /(?<!\d)(\d{1,2})\.(\d{1,2})\.(\d{4})(?!\d)/.exec(text);
  if (!m) return null;
  const [t, mo, j] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (t < 1 || t > 31 || mo < 1 || mo > 12) return null;
  return `${j}-${String(mo).padStart(2, '0')}-${String(t).padStart(2, '0')}`;
}

/** Mannschaft aus dem Positionstext („HE40“, „HE 30“, „DA“, „Damen 30“, „Herren“) – sonst null */
export function mannschaftAusText(text: string): string | null {
  const k = /\b(HE|HR|H|DA|D|Herren|Damen)\s?(\d{2})?\b/i.exec(text.replace(/Winterhallenrunde/gi, ''));
  if (!k) return null;
  const art = /^(d|da|damen)$/i.test(k[1]) ? 'Damen' : 'Herren';
  if (!k[2] && /^(h|d)$/i.test(k[1])) return null; // einzelnes „H“/„D“ ohne Altersklasse ist zu unsicher
  return k[2] ? `${art} ${k[2]}` : art;
}

const ROEMISCH = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
/**
 * Mannschaft mit Nummer der eigenen Mannschaft (Torsten 14.12.2026: „auch nach 1er und 2ter Mannschaft“): Konkurrenz aus der Liga
 * plus die Nummer aus dem eigenen Mannschaftsnamen in römischen Ziffern – „Herren 30 VL“ + „SG Altenk./Oberthal 2“ → „Herren 30 II“.
 * Ohne Nummer im Namen nur die Konkurrenz.
 */
export function mannschaftMitNummer(liga: string, eigeneMannschaft: string | undefined): string {
  const konkurrenz = konkurrenzAusLiga(liga);
  const nr = Number(/\s(\d{1,2})\s*$/.exec(eigeneMannschaft ?? '')?.[1] ?? 0);
  return nr > 0 && nr < ROEMISCH.length ? `${konkurrenz} ${ROEMISCH[nr]}` : konkurrenz;
}

const KEINE_RECHNUNG = 'Spieltag ist abgerechnet, aber für diesen Spieler wurde keine Rechnung gefunden';
const runden = (n: number) => Math.round(n * 100) / 100;

/** Erlöskonto der Winterhallenrunde (Sonstige Erlöse) – Torsten 14.12.2026: seit 01.10.2026 liegt dort alles zur Runde, über den Namen eindeutig */
export const WINTER_KONTO = '8009';

export async function winterKontrolle(db: Db, saisonWahl?: string): Promise<Winterkontrolle> {
  const verein = await eigenerVerein(db);
  const alle = await db`select s.id, s.saison, s.datum::text as datum, s.liga, s.heim, s.gast, s.verrechnet_am, b.daten, (b.spieltag_id is not null) as bericht,
                               (s.datum <= current_date) as gespielt
                          from tco.sb_spieltage s left join tco.sb_berichte b on b.spieltag_id = s.id
                         order by s.datum, s.uhrzeit nulls last, s.id`;
  const winter = alle.filter((r) => istWinterhallenrunde(r.datum as string) && !istJugend(r.liga as string) && eigeneSeiten(r.heim as string, r.gast as string, verein).length > 0);
  const saisons = [...new Set(winter.map((r) => r.saison as string))].sort().reverse();
  const saison = saisonWahl && saisons.includes(saisonWahl) ? saisonWahl : saisons[0] ?? null;
  // ohne Spielbericht bzw. mit leerem Bericht (keine Spieler der eigenen Seite): nur bereits gespielte Termine
  /** Name der eigenen Mannschaft (bei einem Vereinsderby die Heimmannschaft) */
  const eigene = (r: (typeof winter)[number]) => (eigeneSeiten(r.heim as string, r.gast as string, verein)[0] === 'b' ? r.gast : r.heim) as string;
  const ohne = (r: (typeof winter)[number]) => ({ id: r.id as number, datum: r.datum as string, mannschaft: mannschaftMitNummer(r.liga as string, eigene(r)), heim: r.heim as string, gast: r.gast as string,
    auswaerts: !eigeneSeiten(r.heim as string, r.gast as string, verein).includes('a') });
  const ohneBericht = winter.filter((r) => r.saison === saison && !r.bericht && r.gespielt).map(ohne);
  const rows = winter.filter((r) => r.saison === saison && r.bericht);
  const leer: Winterkontrolle = { saison, saisons, spieltage: [], spieler: [], ohneBericht, summe: { spieler: 0, einsaetze: 0, abgerechnet: 0, offen: 0, ausgelassen: 0, unklar: 0, betrag: 0, bezahlt: 0, richt: 0 }, richtProdukt: null };
  if (!saison) return leer;
  // Beginn der Runde (1.10.): aus dem Namen der Saison („Winter 2026/27“), sonst aus dem ersten Spieltag
  const ersterTag = (rows[0] ?? winter.find((r) => r.saison === saison))?.datum as string | undefined;
  const startJahr = Number(/(\d{4})/.exec(saison)?.[1] ?? 0)
    || (ersterTag ? Number(ersterTag.slice(0, 4)) - (Number(ersterTag.slice(5, 7)) >= 10 ? 0 : 1) : new Date().getFullYear());

  const ids = rows.map((r) => r.id as number);
  // 1. gespeicherte Verknüpfungen samt Rechnung; eine gelöschte Position (p.rgpos fehlt) gilt nicht mehr als abgerechnet
  const links = await db`
    select v.spieltag_id, v.spieler_key, v.stand, v.grund, v.adrnr, v.zahler_adrnr, v.rgnr_txt, v.rgpos, v.betrag::float8 as betrag,
           p.rgpos as pos_da, k.status, k.bezahlt::text as bezahlt, k.kunde
      from tco.sb_verrechnung v
      left join tco.rgpos p on p.rgnr_txt = v.rgnr_txt and p.rgpos = v.rgpos
      left join tco.rgkopf k on k.rgnr_txt = v.rgnr_txt
     where v.spieltag_id = any(${ids}::int[])`;
  const link = new Map(links.map((l) => [`${l.spieltag_id}|${l.spieler_key}`, l]));
  /** Spieltage, die schon mit Verknüpfung abgerechnet wurden */
  const mitLink = new Set(links.map((l) => l.spieltag_id as number));

  // 2. Positionen mit dem Text eines Spielberichts (für Abrechnungen vor der Verknüpfung)
  const texte = await db`
    select p.rgnr_txt, p.rgpos, p.description, (p.preis * case when p.dauer ~ '^[0-9]+([.,][0-9]+)?$' then replace(p.dauer, ',', '.')::numeric else 1 end)::float8 as betrag,
           k.status, k.bezahlt::text as bezahlt, k.kunde
      from tco.rgpos p join tco.rgkopf k on k.rgnr_txt = p.rgnr_txt
     where p.description like '%Spielbericht %'`;

  // 3. Positionen auf dem Erlöskonto der Winterhallenrunde im Zeitraum der Runde (1.10. bis 30.9. des Folgejahres – auch späte Rechnungen)
  const konto = await db`
    select p.rgnr_txt, p.rgpos, p.description, coalesce(p.datum, k.angelegt_am)::text as datum,
           (p.preis * case when p.dauer ~ '^[0-9]+([.,][0-9]+)?$' then replace(p.dauer, ',', '.')::numeric else 1 end)::float8 as betrag,
           k.status, k.bezahlt::text as bezahlt, k.kunde, k.adrnr
      from tco.rgpos p join tco.rgkopf k on k.rgnr_txt = p.rgnr_txt
     where p.preis > 0
       and coalesce(p.datum, k.angelegt_am) between ${`${startJahr}-10-01`}::date and ${`${startJahr + 1}-09-30`}::date
       and coalesce(nullif(trim(p.erloeskonto), ''), nullif(trim((select pr.erloeskonto from tco.produkte pr where pr.prod_key = p.prod_key
             order by (coalesce(p.datum, current_date) between pr.valid_from and pr.valid_to) desc, pr.valid_to desc limit 1)), '')) = ${WINTER_KONTO}
     order by 4, p.rgnr_txt, p.rgpos`;
  /** bereits einem Einsatz zugeordnete Positionen (Rechnung|Position) – jede zählt nur einmal */
  const benutzt = new Set<string>();

  // Mitglied: über die nuLiga-ID-Nr., sonst über den Namen
  const mitglieder = await db`select m.adrnr, m.vorname, m.nachname, a.id_nr from tco.mitglieder m left join tco.mitgliedera a on a.adrnr = m.adrnr`;
  const mitId = new Set(mitglieder.map((m) => String(m.id_nr ?? '').trim()).filter(Boolean));
  const mitName = new Set(mitglieder.map((m) => nameSchluessel(`${m.vorname ?? ''} ${m.nachname ?? ''}`)));
  const adrId = new Map(mitglieder.filter((m) => String(m.id_nr ?? '').trim()).map((m) => [String(m.id_nr).trim(), m.adrnr as string]));
  const adrName = new Map(mitglieder.map((m) => [nameSchluessel(`${m.vorname ?? ''} ${m.nachname ?? ''}`), m.adrnr as string]));

  const titel = (kunde: string | null) => String(kunde ?? '').toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase());
  const spieltage: KontrollSpieltag[] = [];
  const spieler = new Map<string, KontrollSpieler>();
  for (const r of rows) {
    const seiten = eigeneSeiten(r.heim as string, r.gast as string, verein);
    if (!seiten.length) continue;
    const einsaetze = einsaetzeZaehlen(r.daten as SbDaten, seiten, 'beide', await gegnerSpieler(db, r as never, seiten));
    if (!einsaetze.length) { if (r.gespielt) ohneBericht.push(ohne(r)); continue; }
    const mannschaft = mannschaftMitNummer(r.liga as string, eigene(r));
    const verrechnet = !!r.verrechnet_am;
    // Text bis einschließlich der Heimmannschaft genügt (der Positionstext ist auf 80 Zeichen gekürzt, ggf. mit „für <Name> – “ davor)
    const sbText = spielberichtText(r.datum as string, r.heim as string, r.gast as string).slice(0, 45);
    const zumSpieltag = texte.filter((t) => String(t.description).includes(sbText));
    const zeilen: KontrollEinsatz[] = einsaetze.map((e) => {
      const basis = { key: e.key, name: e.name, einzel: e.einzel, doppel: e.doppel };
      const nichts = { betrag: null, rgnr: null, rgStatus: null, bezahlt: null, an: null, hauptzahler: false, kunde: null, grund: null, quelle: null };
      const l = link.get(`${r.id}|${e.key}`);
      if (l?.stand === 'X') return { ...basis, ...nichts, stand: 'AUSGELASSEN', grund: (l.grund as string | null) ?? null, quelle: 'LINK' };
      if (l?.stand === 'A' && l.pos_da !== null) {
        benutzt.add(`${l.rgnr_txt}|${l.rgpos}`);
        return { ...basis, stand: 'ABGERECHNET', betrag: l.betrag as number | null, rgnr: l.rgnr_txt as string, rgStatus: l.status as string, bezahlt: (l.bezahlt ?? null) as string | null,
          an: titel(l.kunde as string | null), hauptzahler: !!l.zahler_adrnr, kunde: (l.kunde ?? null) as string | null, grund: null, quelle: 'LINK' };
      }
      if (l?.stand === 'A') return { ...basis, ...nichts, stand: 'OFFEN', grund: `Position auf Rechnung ${l.rgnr_txt} wurde gelöscht` };
      const ns = nameSchluessel(e.name);
      const t = zumSpieltag.find((x) => {
        if (benutzt.has(`${x.rgnr_txt}|${x.rgpos}`)) return false;
        const fuer = /^für (.+?) – /.exec(String(x.description));
        return fuer ? nameSchluessel(fuer[1]) === ns : nameSchluessel(String(x.kunde ?? '')) === ns;
      });
      if (t) {
        benutzt.add(`${t.rgnr_txt}|${t.rgpos}`);
        return { ...basis, stand: 'ABGERECHNET', betrag: t.betrag as number, rgnr: t.rgnr_txt as string, rgStatus: t.status as string, bezahlt: (t.bezahlt ?? null) as string | null,
          an: titel(t.kunde as string | null), hauptzahler: String(t.description).startsWith('für '), kunde: (t.kunde ?? null) as string | null, grund: null, quelle: 'TEXT' };
      }
      if (verrechnet && mitLink.has(r.id as number)) return { ...basis, ...nichts, stand: 'AUSGELASSEN', grund: 'bei der Abrechnung aus der Liste entfernt' };
      if (verrechnet) return { ...basis, ...nichts, stand: 'UNKLAR', grund: KEINE_RECHNUNG };
      return { ...basis, ...nichts, stand: 'OFFEN' };
    });
    spieltage.push({ id: r.id as number, datum: r.datum as string, liga: r.liga as string, mannschaft, heim: r.heim as string, gast: r.gast as string, verrechnet, einsaetze: zeilen });
  }

  // 3. Stufe: Konto der Winterhallenrunde und Name – nach den Stufen 1 und 2 für alle Spieltage, damit keine Position doppelt zählt
  const gehoert = (x: (typeof konto)[number], ns: string, adrnr: string | undefined) => {
    const fuer = /^für (.+?) – /.exec(String(x.description));
    if (fuer) return nameSchluessel(fuer[1]) === ns;
    return nameSchluessel(String(x.kunde ?? '')) === ns || (!!adrnr && x.adrnr === adrnr);
  };
  // Positionen „Winterhallenrunde <Datum>“ der Saison, egal auf welchem Konto (vor 8009 oft 8003, Produkt 093) – für Stufe 3a und 4
  const ausRechnungen = await db`
    select p.rgnr_txt, p.rgpos, p.description, coalesce(p.datum, k.angelegt_am)::text as datum,
           (p.preis * case when p.dauer ~ '^[0-9]+([.,][0-9]+)?$' then replace(p.dauer, ',', '.')::numeric else 1 end)::float8 as betrag,
           k.status, k.bezahlt::text as bezahlt, k.kunde, k.adrnr
      from tco.rgpos p join tco.rgkopf k on k.rgnr_txt = p.rgnr_txt
     where p.preis > 0 and p.description ilike '%winterhallenrunde%'
       and coalesce(p.datum, k.angelegt_am) between ${`${startJahr}-10-01`}::date and ${`${startJahr + 1}-09-30`}::date
     order by p.rgnr_txt, p.rgpos`;
  // zwei Durchgänge: zuerst Positionen, deren Text den Spieltag nennt (z. B. „… 28.11.“), danach der Reihe nach die
  // älteste freie Position ab dem Spieltag, sonst die älteste freie überhaupt
  for (const mitDatum of [true, false]) {
    for (const t of spieltage) {
      const tag = `${t.datum.slice(8, 10)}.${t.datum.slice(5, 7)}.`;
      t.einsaetze = t.einsaetze.map((z) => {
        // nur, wo noch nichts feststeht: offen, „keine Rechnung gefunden“ oder nicht übernommen – nie bewusst Ausgelassene
        if (z.stand === 'ABGERECHNET' || z.quelle === 'LINK') return z;
        const ns = nameSchluessel(z.name);
        const adrnr = (z.key.startsWith('id:') ? adrId.get(z.key.slice(3)) : undefined) ?? adrName.get(ns);
        const frei = konto.filter((x) => !benutzt.has(`${x.rgnr_txt}|${x.rgpos}`) && gehoert(x, ns, adrnr));
        // ohne Datum im Text nur Positionen, die keinen anderen Spieltag nennen (die gehören zu ihrem eigenen Tag, notfalls Stufe 4)
        const passend = mitDatum ? frei : frei.filter((y) => { const d = datumAusText(String(y.description ?? '')); return !d || d === t.datum; });
        const x = mitDatum ? frei.find((y) => String(y.description ?? '').includes(tag) || datumAusText(String(y.description ?? '')) === t.datum)
          : passend.find((y) => String(y.datum) >= t.datum) ?? passend[0];
        if (!x) return z;
        benutzt.add(`${x.rgnr_txt}|${x.rgpos}`);
        return { ...z, stand: 'ABGERECHNET' as const, betrag: x.betrag as number, rgnr: x.rgnr_txt as string, rgStatus: x.status as string, bezahlt: (x.bezahlt ?? null) as string | null,
          an: titel(x.kunde as string | null), hauptzahler: String(x.description).startsWith('für '), kunde: (x.kunde ?? null) as string | null, grund: null, quelle: 'KONTO' as const };
      });
    }
  }

  // 3a. (nach Konto 8009) Spieltag mit Bericht, Position nennt genau dieses Datum („Winterhallenrunde HE40 7.11.2026“) – auch auf 8003 (Torsten 14.12.2026)
  for (const t of spieltage) {
    t.einsaetze = t.einsaetze.map((z) => {
      if (z.stand === 'ABGERECHNET' || z.quelle === 'LINK') return z;
      const ns = nameSchluessel(z.name);
      const adrnr = (z.key.startsWith('id:') ? adrId.get(z.key.slice(3)) : undefined) ?? adrName.get(ns);
      const x = ausRechnungen.find((y) => !benutzt.has(`${y.rgnr_txt}|${y.rgpos}`) && datumAusText(String(y.description ?? '')) === t.datum && gehoert(y as never, ns, adrnr));
      if (!x) return z;
      benutzt.add(`${x.rgnr_txt}|${x.rgpos}`);
      return { ...z, stand: 'ABGERECHNET' as const, betrag: x.betrag as number, rgnr: x.rgnr_txt as string, rgStatus: x.status as string, bezahlt: (x.bezahlt ?? null) as string | null,
        an: titel(x.kunde as string | null), hauptzahler: String(x.description).startsWith('für '), kunde: (x.kunde ?? null) as string | null, grund: null, quelle: 'TEXT' as const };
    });
  }
  // 4. Stufe: Spieltage ohne Spielbericht, nur über Rechnungspositionen „Winterhallenrunde <Datum>“ bekannt (Konto egal; Abfrage oben)
  /** Spieler-Schlüssel und Mannschaften aus den Spieltagen mit Bericht – dieselbe Person bekommt denselben Schlüssel */
  const bekannt = new Map<string, { key: string; mannschaften: string[] }>();
  for (const t of spieltage) for (const z of t.einsaetze) {
    const b = bekannt.get(nameSchluessel(z.name)) ?? { key: z.key, mannschaften: [] };
    b.mannschaften.push(t.mannschaft);
    bekannt.set(nameSchluessel(z.name), b);
  }
  const mitBericht = new Set(spieltage.map((t) => t.datum));
  const neu = new Map<string, { datum: string; texte: string[]; einsaetze: KontrollEinsatz[] }>();
  for (const x of ausRechnungen) {
    if (benutzt.has(`${x.rgnr_txt}|${x.rgpos}`)) continue;
    const text = String(x.description ?? '');
    const datum = datumAusText(text);
    if (!datum || !istWinterhallenrunde(datum) || istJugend(text) || mitBericht.has(datum)) continue;
    if (datum < `${startJahr}-10-01` || datum > `${startJahr + 1}-04-30`) continue;
    benutzt.add(`${x.rgnr_txt}|${x.rgpos}`);
    const fuer = /^für (.+?) – /.exec(text);
    const name = fuer ? fuer[1].trim() : titel(x.kunde as string | null);
    const ns = nameSchluessel(name);
    const key = bekannt.get(ns)?.key ?? (adrName.get(ns) ? `adr:${adrName.get(ns)}` : `n:${ns}`);
    const g = neu.get(datum) ?? { datum, texte: [], einsaetze: [] };
    g.texte.push(text);
    g.einsaetze.push({ key, name, einzel: 0, doppel: 0, stand: 'ABGERECHNET', betrag: x.betrag as number, rgnr: x.rgnr_txt as string, rgStatus: x.status as string,
      bezahlt: (x.bezahlt ?? null) as string | null, an: titel(x.kunde as string | null), hauptzahler: !!fuer, kunde: (x.kunde ?? null) as string | null,
      grund: null, quelle: 'RECHNUNG' });
    neu.set(datum, g);
  }
  for (const g of neu.values()) {
    // Mannschaft: aus dem Text (z. B. „HE40“), sonst die häufigste Mannschaft der Spieler in Spieltagen mit Bericht, sonst ein passender Termin ohne Bericht
    const ausText0 = [...new Set(g.texte.map(mannschaftAusText).filter((m): m is string => !!m))];
    const zaehl = new Map<string, number>();
    for (const e of g.einsaetze) for (const m of new Set(bekannt.get(nameSchluessel(e.name))?.mannschaften ?? [])) zaehl.set(m, (zaehl.get(m) ?? 0) + 1);
    const max = Math.max(0, ...zaehl.values());
    const ausSpielern = [...zaehl].filter(([, n]) => n === max && n > 0).map(([m]) => m).sort();
    // Text nennt nur die Konkurrenz („HE40“): Nummer aus den Mannschaften der Spieler ergänzen, wenn sie eindeutig ist
    const ausText = ausText0.map((m) => {
      const mitNr = [...new Set([...zaehl.keys()].filter((k) => k.startsWith(`${m} `) && /^[IVX]+$/.test(k.slice(m.length + 1))))];
      return mitNr.length === 1 ? mitNr[0] : m;
    });
    const termin = ohneBericht.filter((o) => o.datum === g.datum);
    const t1 = termin.length === 1 ? termin[0] : undefined;
    const mannschaft = ausText.length ? ausText.join(' / ') : t1?.mannschaft ?? (ausSpielern.length ? ausSpielern.join(' / ') : 'unbekannt');
    spieltage.push({ id: -Number(g.datum.replace(/-/g, '')), datum: g.datum, liga: '', mannschaft, heim: t1?.heim ?? 'ohne Spielbericht', gast: t1?.gast ?? 'aus Rechnungen',
      verrechnet: true, ausRechnung: true, einsaetze: g.einsaetze });
  }
  spieltage.sort((a, b) => a.datum.localeCompare(b.datum)); // stabil: innerhalb eines Tages bleibt die Reihenfolge (Uhrzeit)

  // Preis ohne Rechnung: Hallenpreis des Spieltags (Produkt aus den Einstellungen, Preis am Spieltag) nach Einsätzen auf alle Spieler verteilt
  const prodKey = ((await vereinLesen()).halle_spieltag_produkt ?? '').trim();
  const preise = prodKey ? await db`select text, preis::float8 as preis, valid_from::text as ab, valid_to::text as bis from tco.produkte where prod_key = ${prodKey} and preis is not null order by valid_from` : [];
  const richtProdukt = preise.length ? `${prodKey} ${String(preise[preise.length - 1].text ?? '').trim()}`.trim() : null;
  for (const t of spieltage) {
    if (t.ausRechnung) continue; // ohne Spielbericht sind die Einsätze nicht bekannt
    // Preis am Spieltag; liegt der Spieltag vor dem ersten Gültigkeitsbeginn des Produkts (neu angelegt), gilt dessen erster Preis, danach der letzte
    const preis = (preise.find((x) => (x.ab as string) <= t.datum && (x.bis as string) >= t.datum)
      ?? (t.datum < (preise[0]?.ab as string) ? preise[0] : preise[preise.length - 1]))?.preis as number | undefined;
    if (!preis || preis <= 0) continue;
    const cent = anteileVerteilen(Math.round(preis * 100), t.einsaetze.map((z) => z.einzel + z.doppel));
    t.einsaetze = t.einsaetze.map((z, i) => (z.stand === 'ABGERECHNET' ? z : { ...z, richtpreis: cent[i] / 100 }));
  }

  for (const t of spieltage) {
    const mannschaft = t.mannschaft;
    const zeilen = t.einsaetze;
    for (const z of zeilen) {
      const s = spieler.get(z.key) ?? {
        key: z.key, name: z.name, mitglied: z.key.startsWith('id:') ? mitId.has(z.key.slice(3)) || mitName.has(nameSchluessel(z.name)) : mitName.has(nameSchluessel(z.name)),
        mannschaften: [], einzel: 0, doppel: 0, spieltage: 0, abgerechnet: 0, offen: 0, ausgelassen: 0, unklar: 0, betrag: 0, bezahlt: 0, richt: 0,
      };
      if (!s.mannschaften.includes(mannschaft)) s.mannschaften.push(mannschaft);
      s.einzel += z.einzel; s.doppel += z.doppel; s.spieltage++;
      s.richt = runden(s.richt + (z.richtpreis ?? 0));
      if (z.stand === 'ABGERECHNET') { s.abgerechnet++; s.betrag = runden(s.betrag + (z.betrag ?? 0)); if (z.rgStatus === '4') s.bezahlt = runden(s.bezahlt + (z.betrag ?? 0)); }
      else if (z.stand === 'OFFEN') s.offen++;
      else if (z.stand === 'UNKLAR') s.unklar++;
      else s.ausgelassen++;
      spieler.set(z.key, s);
    }
  }
  const liste = [...spieler.values()].sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const alleEinsaetze = spieltage.flatMap((s) => s.einsaetze);
  return {
    saison, saisons, spieltage, spieler: liste, richtProdukt, ohneBericht: ohneBericht.sort((a, b) => a.datum.localeCompare(b.datum)),
    summe: {
      spieler: liste.length, einsaetze: alleEinsaetze.length,
      abgerechnet: alleEinsaetze.filter((z) => z.stand === 'ABGERECHNET').length, offen: alleEinsaetze.filter((z) => z.stand === 'OFFEN').length,
      ausgelassen: alleEinsaetze.filter((z) => z.stand === 'AUSGELASSEN').length, unklar: alleEinsaetze.filter((z) => z.stand === 'UNKLAR').length,
      betrag: runden(liste.reduce((x, s) => x + s.betrag, 0)), bezahlt: runden(liste.reduce((x, s) => x + s.bezahlt, 0)),
      richt: runden(liste.reduce((x, s) => x + s.richt, 0)),
    },
  };
}

/**
 * Spieltage als abgerechnet kennzeichnen, zu denen schon eine Rechnungsposition gehört (Torsten 20.12.2026: „Jede Übernahme in die
 * Rechnungen gilt als abgerechnet“) – auch wenn sie nicht über „Aus Spielbericht“ gebucht wurde (Positionstext, Erlöskonto 8009 und
 * Name, „Winterhallenrunde <Datum>“; Zuordnung wie in der Kontrolle). Ein Einsatz mit Rechnung genügt. Setzt `verrechnet_am`, damit der
 * Spieltag im Dialog nicht mehr angeboten, im Spielbericht vermerkt und vom nuLiga-Abgleich nicht mehr überschrieben wird.
 * Liefert die Zahl der neu gekennzeichneten Spieltage.
 */
export async function abgerechneteErkennen(db: Db, wer = 'über Rechnung erkannt'): Promise<number> {
  const erste = await winterKontrolle(db);
  let n = 0;
  for (const saison of erste.saisons) {
    const k = saison === erste.saison ? erste : await winterKontrolle(db, saison);
    for (const t of k.spieltage) {
      if (t.verrechnet || t.ausRechnung || t.id <= 0) continue;
      const rgnr = [...new Set(t.einsaetze.filter((z) => z.stand === 'ABGERECHNET' && z.rgnr).map((z) => z.rgnr as string))].sort();
      if (!rgnr.length) continue;
      const r = await db`update tco.sb_spieltage set verrechnet_am = now(), verrechnet_von = ${wer}, verrechnet_rgnr = ${rgnr}
                          where id = ${t.id} and verrechnet_am is null returning id`;
      n += r.length;
    }
  }
  return n;
}
