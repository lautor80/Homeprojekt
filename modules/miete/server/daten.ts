import { sql } from '../../../server/src/db.js';
import {
  abrechnen, monateDesJahres, monateImZeitraum, monatsErster, monatsLetzter, r2, sollMonat, verteilen, zeitraumFuer,
  type Abrechnung, type Einheit, type Kosten, type Kostenart, type Verteilung, type Vertrag, type Zaehler, type Zeitraum,
} from './logik.js';
import { heute as tagHeute } from '../../../server/src/datum.js';
import { kostenMitVersorgung, type Versorgung } from './versorgung.js';

/** Lesezugriffe der Vermietung – Zahlen als number, Datum als JJJJ-MM-TT */

export async function einheitenLesen(): Promise<(Einheit & { bezeichnung: string; sort: number })[]> {
  return (await sql`select id, kuerzel, bezeichnung, flaeche::float8 as flaeche, personen::float8 as personen, eigennutzung, sort
                      from miete.einheiten order by sort, kuerzel`) as any;
}

export interface VertragZeile extends Vertrag {
  nummer: string; email: string | null; telefon: string | null; anschrift: string | null; notiz: string | null; einheit: string;
}

export async function vertraegeLesen(): Promise<VertragZeile[]> {
  const vs = (await sql`select v.id, v.nummer, v.einheit_id, e.kuerzel as einheit, v.name, v.email, v.telefon, v.anschrift, v.notiz,
                               v.beginn::text as beginn, v.ende::text as ende, v.personen::float8 as personen
                          from miete.vertraege v join miete.einheiten e on e.id = v.einheit_id
                         order by v.beginn desc, v.nummer`) as any as VertragZeile[];
  const ks = await sql`select id, vertrag_id, gueltig_ab::text as gueltig_ab, kaltmiete::float8 as kaltmiete, nk_abschlag::float8 as nk_abschlag
                         from miete.konditionen order by gueltig_ab`;
  for (const v of vs) v.konditionen = ks.filter((k) => k.vertrag_id === v.id) as any;
  return vs;
}

export async function kostenartenLesen(nurAktive = false): Promise<(Kostenart & { sort: number; aktiv: boolean })[]> {
  const rows = await sql`select id, bezeichnung, umlagefaehig, schluessel, zaehler_id, grundanteil::float8 as grundanteil, rest_einheit_id, gemeinsam_schluessel, anteile, p35a, sort, aktiv
                           from miete.kostenarten ${nurAktive ? sql`where aktiv` : sql``} order by sort, bezeichnung`;
  return rows.map((r) => ({ ...r, anteile: Object.fromEntries(Object.entries(r.anteile ?? {}).map(([k, v]) => [Number(k), Number(v)])) })) as any;
}

export async function zaehlerLesen(): Promise<(Zaehler & { nummer: string | null; art: string; masseinheit: string; aktiv: boolean })[]> {
  const zs = (await sql`select id, bezeichnung, nummer, art, masseinheit, einheit_id, haupt_id, aktiv from miete.zaehler order by haupt_id nulls first, bezeichnung`) as any[];
  const as = await sql`select id, zaehler_id, datum::text as datum, stand::float8 as stand, notiz from miete.ablesungen order by datum`;
  for (const z of zs) z.ablesungen = as.filter((a) => a.zaehler_id === z.id);
  return zs;
}

/** Kosten, die einen Zeitraum berühren (Belegdatum oder Leistungszeitraum) */
export async function kostenLesen(von: string, bis: string): Promise<(Kosten & Record<string, unknown>)[]> {
  return (await sql`
    select k.id, k.kostenart_id, a.bezeichnung as kostenart, a.umlagefaehig, k.datum::text as datum, k.von::text as von, k.bis::text as bis,
           k.betrag::float8 as betrag, k.lieferant, k.belegnr, k.einheit_id, k.paperless_id, k.notiz
      from miete.kosten k join miete.kostenarten a on a.id = k.kostenart_id
     where (k.von is null and k.datum between ${von} and ${bis}) or (k.von is not null and k.von <= ${bis} and k.bis >= ${von})
     order by k.datum desc, k.id desc`) as any;
}

export interface VersorgungZeile extends Versorgung {
  vertragsnummer: string | null; kundennummer: string | null; marktlokation: string | null; notiz: string | null;
  /** Online-Zugang zum Kundenportal; das Passwort selbst nur über GET /versorgung/:id/zugang (Pflegerecht) */
  zugang_url: string | null; zugang_benutzer: string | null; zugang_passwort_gesetzt: boolean;
  zaehler: string; zaehlernummer: string | null; kostenart: string | null;
}

/** Versorgungsverträge mit Preisen (Strom, Wärmepumpe) – je Zähler ein liefernder Vertrag zur Zeit */
export async function versorgungLesen(): Promise<VersorgungZeile[]> {
  const vs = (await sql`select v.id, v.zaehler_id, z.bezeichnung as zaehler, z.nummer as zaehlernummer, v.kostenart_id, k.bezeichnung as kostenart,
                               v.status, v.anbieter, v.tarif, v.vertragsnummer, v.kundennummer, v.marktlokation,
                               v.beginn::text as beginn, v.ende::text as ende, v.mindestlaufzeit_monate, v.frist_wert, v.frist_einheit,
                               v.verlaengerung_monate, v.preisgarantie_bis::text as preisgarantie_bis, v.bonus::float8 as bonus, v.vorkasse, v.notiz,
                               v.zugang_url, v.zugang_benutzer, (v.zugang_passwort is not null) as zugang_passwort_gesetzt
                          from miete.versorgung v join miete.zaehler z on z.id = v.zaehler_id left join miete.kostenarten k on k.id = v.kostenart_id
                         order by z.bezeichnung, v.beginn desc`) as any as VersorgungZeile[];
  const ps = await sql`select id, versorgung_id, gueltig_ab::text as gueltig_ab, arbeitspreis::float8 as arbeitspreis, grundpreis::float8 as grundpreis,
                              abschlag::float8 as abschlag from miete.versorgung_preise order by gueltig_ab`;
  for (const v of vs) v.preise = ps.filter((p) => p.versorgung_id === v.id) as any;
  return vs;
}

/** Kosten eines Zeitraums samt der aus den Versorgungsverträgen berechneten (ersetzen Belege derselben Kostenart) */
export function kostenMitVertraegen(kosten: Kosten[], versorgung: Versorgung[], zaehler: Zaehler[], von: string, bis: string) {
  return kostenMitVersorgung(kosten, versorgung, zaehler, von, bis);
}

/** Verteilung aller Kosten eines Zeitraums auf Einheiten und Mieter */
export async function verteilungFuer(von: string, bis: string): Promise<Verteilung> {
  const [einheiten, vertraege, kostenarten, belege, zaehler, versorgung] = await Promise.all([einheitenLesen(), vertraegeLesen(), kostenartenLesen(), kostenLesen(von, bis), zaehlerLesen(), versorgungLesen()]);
  const { kosten, hinweise } = kostenMitVertraegen(belege, versorgung, zaehler, von, bis);
  const v = verteilen({ von, bis, einheiten, vertraege, kostenarten, kosten, zaehler });
  return hinweise.length ? { ...v, hinweise: [...hinweise, ...v.hinweise] } : v;
}

/** geleistete Nebenkosten-Abschläge je Mietverhältnis (Leistungsmonat im Zeitraum) */
export async function vorauszahlungen(von: string, bis: string): Promise<Map<number, number>> {
  const rows = await sql`select vertrag_id, sum(anteil_nk)::float8 as nk from miete.zahlungen where monat between ${von} and ${bis} group by vertrag_id`;
  return new Map(rows.map((r) => [r.vertrag_id as number, r.nk as number]));
}

export interface AbrechnungVorschau extends Abrechnung { nummer: string; name: string; einheit: string; sollNk: number }

/** hinterlegte Abrechnungszeiträume (Jahre ohne Eintrag = Kalenderjahr) */
export async function zeitraeumeLesen(): Promise<Zeitraum[]> {
  return (await sql`select jahr, von::text as von, bis::text as bis from miete.abrechnungszeitraeume order by jahr`) as any;
}

/** Abrechnungszeitraum eines Jahres: hinterlegtes Start- und Enddatum, sonst 01.01.–31.12. */
export async function zeitraumLesen(jahr: number): Promise<Zeitraum> {
  return zeitraumFuer(jahr, await zeitraeumeLesen());
}

/**
 * Nebenkostenabrechnung eines Jahres für alle Mietverhältnisse, die den Abrechnungszeitraum berühren (berechnet, nicht
 * gespeichert). Kosten, Zählerverbrauch und Vorauszahlungen zählen nur innerhalb des Zeitraums.
 */
export async function abrechnungJahr(jahr: number): Promise<{ zeitraum: Zeitraum; verteilung: Verteilung; abrechnungen: AbrechnungVorschau[] }> {
  const zeitraum = await zeitraumLesen(jahr);
  const { von, bis } = zeitraum;
  const [verteilung, vertraege, vz] = await Promise.all([verteilungFuer(von, bis), vertraegeLesen(), vorauszahlungen(monatsErster(von), bis)]);
  const monate = monateImZeitraum(von, bis);
  const abrechnungen = vertraege
    .filter((v) => v.beginn <= bis && (!v.ende || v.ende >= von))
    .map((v) => ({
      ...abrechnen(verteilung, v, vz.get(v.id) ?? 0), nummer: v.nummer, name: v.name, einheit: v.einheit,
      sollNk: r2(monate.reduce((s, m) => s + sollMonat(v, m).nk, 0)),
    }));
  return { zeitraum, verteilung, abrechnungen };
}

/** Monatsübersicht: Soll/Ist je Monat, Kosten (zeitanteilig) und der auf die Mieter entfallende Teil */
export async function uebersicht(jahr: number) {
  const von = `${jahr}-01-01`, bis = `${jahr}-12-31`;
  const [vertraege, einheiten, kostenarten, belege, zaehler, versorgung] = await Promise.all([vertraegeLesen(), einheitenLesen(), kostenartenLesen(), kostenLesen(von, bis), zaehlerLesen(), versorgungLesen()]);
  const ist = await sql`select vertrag_id, monat::text as monat, sum(anteil_miete)::float8 as miete, sum(anteil_nk)::float8 as nk, sum(betrag)::float8 as betrag
                          from miete.zahlungen where monat between ${von} and ${bis} group by vertrag_id, monat`;
  const heute = tagHeute();
  const monate = monateDesJahres(jahr).map((m) => {
    const mBis = monatsLetzter(m);
    // Versorgungsverträge je Monat: Verbrauch des Monats × Preis (Belege derselben Kostenart werden ersetzt)
    const { kosten } = kostenMitVertraegen(belege, versorgung, zaehler, m, mBis);
    const v = verteilen({ von: m, bis: mBis, einheiten, vertraege, kostenarten, kosten, zaehler });
    const soll = vertraege.map((x) => sollMonat(x, m));
    const im = ist.filter((x) => x.monat === m);
    const kostenGesamt = r2(v.positionen.reduce((s, p) => s + p.gesamt, 0));
    const umlagefaehig = r2(v.positionen.filter((p) => p.umlagefaehig).reduce((s, p) => s + p.gesamt, 0));
    const mieteranteil = r2(v.positionen.filter((p) => p.umlagefaehig).flatMap((p) => p.anteile).filter((a) => a.art === 'miete').reduce((s, a) => s + a.betrag, 0));
    const istMiete = r2(im.reduce((s, x) => s + x.miete, 0));
    const istNk = r2(im.reduce((s, x) => s + x.nk, 0));
    return {
      monat: m,
      vergangen: m <= heute,
      sollMiete: r2(soll.reduce((s, x) => s + x.miete, 0)),
      sollNk: r2(soll.reduce((s, x) => s + x.nk, 0)),
      istMiete, istNk,
      kosten: kostenGesamt,
      umlagefaehig,
      nichtUmlagefaehig: r2(kostenGesamt - umlagefaehig),
      mieteranteil,
      /** Abschläge der Mieter abzüglich ihres Kostenanteils: positiv = voraussichtlich Guthaben des Mieters */
      nkSaldo: r2(istNk - mieteranteil),
      /** Einnahmen abzüglich aller Kosten des Hauses */
      ergebnis: r2(istMiete + istNk - kostenGesamt),
    };
  });
  // offene Beträge je Mietverhältnis bis heute (bzw. Jahresende)
  const stichtag = bis < heute ? bis : heute;
  const offen = vertraege
    .filter((v) => v.beginn <= bis && (!v.ende || v.ende >= von))
    .map((v) => {
      const ms = monateDesJahres(jahr).filter((m) => m <= stichtag);
      const soll = ms.reduce((s, m) => { const x = sollMonat(v, m); return s + x.miete + x.nk; }, 0);
      const bezahlt = ist.filter((x) => x.vertrag_id === v.id && x.monat <= stichtag).reduce((s, x) => s + x.betrag, 0);
      return { vertrag_id: v.id, nummer: v.nummer, name: v.name, einheit: v.einheit, soll: r2(soll), ist: r2(bezahlt), offen: r2(soll - bezahlt) };
    });
  return { jahr, monate, offen };
}
