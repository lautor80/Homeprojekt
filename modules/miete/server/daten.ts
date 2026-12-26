import { dauerName, kostenAusDauer, spannenText, type Dauerkosten } from './dauerkosten.js';
import { sql } from '../../../server/src/db.js';
import {
  abrechnen, monateDesJahres, monateImZeitraum, monatsErster, monatsLetzter, r2, sollMonat, verteilen, zeitraumFuer,
  type Abrechnung, type Einheit, type Kosten, type Kostenart, type Verteilung, type Vertrag, type Zaehler, type Zeitraum,
} from './logik.js';
import { heute as tagHeute } from '../../../server/src/datum.js';
import { kostenMitVersorgung, type Versorgung } from './versorgung.js';

/** Lesezugriffe der Vermietung – Zahlen als number, Datum als JJJJ-MM-TT */

export interface Haus {
  id: number; bezeichnung: string; nutzung: 'vermietet' | 'eigen'; strasse: string | null; plz: string | null; ort: string | null;
  vermieter: string | null; vermieter_anschrift: string | null; iban: string | null; paperless_tag: string; sort: number;
  /** Mieter sehen die voraussichtlichen Nebenkosten (Meine Wohnung) */
  nk_prognose: boolean;
  /** Balkonkraftwerk vorhanden, in Betrieb seit, abgebaut am (Einstellungen des Hauses) */
  pv: boolean; pv_seit: string | null; pv_bis: string | null;
}

/** alle Häuser (vermietet oder selbst bewohnt) */
export async function haeuserLesen(): Promise<Haus[]> {
  return (await sql`select id, bezeichnung, nutzung, strasse, plz, ort, vermieter, vermieter_anschrift, iban, paperless_tag, sort, nk_prognose, pv, pv_seit::text as pv_seit, pv_bis::text as pv_bis
                      from miete.objekt order by sort, id`) as any;
}

export async function hausLesen(o: number): Promise<Haus | null> {
  return ((await haeuserLesen()).find((h) => h.id === o)) ?? null;
}

export async function einheitenLesen(o: number): Promise<(Einheit & { bezeichnung: string; sort: number })[]> {
  return (await sql`select id, kuerzel, bezeichnung, flaeche::float8 as flaeche, personen::float8 as personen, eigennutzung, sort
                      from miete.einheiten where objekt_id = ${o} order by sort, kuerzel`) as any;
}

export interface VertragZeile extends Vertrag {
  nummer: string; email: string | null; telefon: string | null; anschrift: string | null; notiz: string | null; einheit: string;
  /** erster Monat, in dem die Miete automatisch gebucht wird; null = aus */
  auto_ab: string | null;
}

export async function vertraegeLesen(o: number): Promise<VertragZeile[]> {
  const vs = (await sql`select v.id, v.nummer, v.einheit_id, e.kuerzel as einheit, v.name, v.email, v.telefon, v.anschrift, v.notiz,
                               v.beginn::text as beginn, v.ende::text as ende, v.personen::float8 as personen, v.auto_ab::text as auto_ab
                          from miete.vertraege v join miete.einheiten e on e.id = v.einheit_id
                         where e.objekt_id = ${o}
                         order by v.beginn desc, v.nummer`) as any as VertragZeile[];
  const ks = await sql`select id, vertrag_id, gueltig_ab::text as gueltig_ab, kaltmiete::float8 as kaltmiete, nk_abschlag::float8 as nk_abschlag
                         from miete.konditionen where vertrag_id = any(${vs.map((v) => v.id)}::int[]) order by gueltig_ab`;
  for (const v of vs) v.konditionen = ks.filter((k) => k.vertrag_id === v.id) as any;
  return vs;
}

export async function kostenartenLesen(o: number, nurAktive = false): Promise<(Kostenart & { sort: number; aktiv: boolean })[]> {
  const rows = await sql`select id, bezeichnung, umlagefaehig, schluessel, zaehler_id, grundanteil::float8 as grundanteil, rest_einheit_id, gemeinsam_schluessel, anteile, p35a, sort, aktiv
                           from miete.kostenarten where objekt_id = ${o} ${nurAktive ? sql`and aktiv` : sql``} order by sort, bezeichnung`;
  return rows.map((r) => ({ ...r, anteile: Object.fromEntries(Object.entries(r.anteile ?? {}).map(([k, v]) => [Number(k), Number(v)])) })) as any;
}

export async function zaehlerLesen(o: number): Promise<(Zaehler & { nummer: string | null; art: string; masseinheit: string; aktiv: boolean; brennwert: number | null; zustandszahl: number | null })[]> {
  const zs = (await sql`select id, bezeichnung, nummer, art, masseinheit, einheit_id, haupt_id, aktiv, brennwert::float8 as brennwert, zustandszahl::float8 as zustandszahl from miete.zaehler where objekt_id = ${o} order by haupt_id nulls first, bezeichnung`) as any[];
  const as = await sql`select a.id, a.zaehler_id, a.datum::text as datum, a.stand::float8 as stand, a.notiz, a.art, a.foto is not null as "hatFoto", u.display_name as "erfasstVon"
                         from miete.ablesungen a left join core.users u on u.id = a.erfasst_von
                        where a.zaehler_id = any(${zs.map((z) => z.id)}::int[]) order by a.datum`;
  for (const z of zs) z.ablesungen = as.filter((a) => a.zaehler_id === z.id);
  return zs;
}

/** Kosten, die einen Zeitraum berühren (Belegdatum oder Leistungszeitraum) */
export async function kostenLesen(o: number, von: string, bis: string): Promise<(Kosten & Record<string, unknown>)[]> {
  return (await sql`
    select k.id, k.kostenart_id, a.bezeichnung as kostenart, a.umlagefaehig, k.datum::text as datum, k.von::text as von, k.bis::text as bis,
           k.betrag::float8 as betrag, k.lieferant, k.belegnr, k.einheit_id, k.paperless_id, k.notiz, k.dauerkosten_id
      from miete.kosten k join miete.kostenarten a on a.id = k.kostenart_id
     where k.objekt_id = ${o}
       and ((k.von is null and k.datum between ${von} and ${bis}) or (k.von is not null and k.von <= ${bis} and k.bis >= ${von}))
     order by k.datum desc, k.id desc`) as any;
}

export interface VersorgungZeile extends Versorgung {
  vertragsnummer: string | null; kundennummer: string | null; marktlokation: string | null; notiz: string | null;
  /** Online-Zugang zum Kundenportal; das Passwort selbst nur über GET /versorgung/:id/zugang (Pflegerecht) */
  zugang_url: string | null; zugang_benutzer: string | null; zugang_passwort_gesetzt: boolean;
  zaehler: string; zaehlernummer: string | null; kostenart: string | null;
}

/** Versorgungsverträge mit Preisen (Strom, Wärmepumpe) – je Zähler ein liefernder Vertrag zur Zeit */
export async function versorgungLesen(o: number): Promise<VersorgungZeile[]> {
  const vs = (await sql`select v.id, v.zaehler_id, z.bezeichnung as zaehler, z.nummer as zaehlernummer, v.kostenart_id, k.bezeichnung as kostenart,
                               v.status, v.anbieter, v.tarif, v.vertragsnummer, v.kundennummer, v.marktlokation,
                               v.beginn::text as beginn, v.ende::text as ende, v.mindestlaufzeit_monate, v.frist_wert, v.frist_einheit,
                               v.verlaengerung_monate, v.preisgarantie_bis::text as preisgarantie_bis, v.bonus::float8 as bonus, v.vorkasse, v.notiz, v.verbrauch_plan::float8 as verbrauch_plan,
                               v.zugang_url, v.zugang_benutzer, (v.zugang_passwort is not null) as zugang_passwort_gesetzt
                          from miete.versorgung v join miete.zaehler z on z.id = v.zaehler_id left join miete.kostenarten k on k.id = v.kostenart_id
                         where z.objekt_id = ${o}
                         order by z.bezeichnung, v.beginn desc`) as any as VersorgungZeile[];
  const ps = await sql`select id, versorgung_id, gueltig_ab::text as gueltig_ab, arbeitspreis::float8 as arbeitspreis, grundpreis::float8 as grundpreis,
                              abschlag::float8 as abschlag from miete.versorgung_preise where versorgung_id = any(${vs.map((v) => v.id)}::int[]) order by gueltig_ab`;
  for (const v of vs) v.preise = ps.filter((p) => p.versorgung_id === v.id) as any;
  return vs;
}

export interface DauerkostenZeile extends Dauerkosten {
  objekt_id: number; kostenart: string; umlagefaehig: boolean; vertragsnummer: string | null; notiz: string | null; betraege: (Dauerkosten['betraege'][number] & { id: number })[];
}
/** wiederkehrende Kosten eines Hauses mit ihren Beträgen ab Stichtag */
export async function dauerkostenLesen(o: number): Promise<DauerkostenZeile[]> {
  const ds = (await sql`select d.id, d.objekt_id, d.kostenart_id, k.bezeichnung as kostenart, k.umlagefaehig, d.einheit_id, d.bezeichnung, d.anbieter, d.vertragsnummer, d.geschaetzt, d.rhythmus,
                               d.beginn::text as beginn, d.ende::text as ende, d.kuendbar, d.mindestlaufzeit_monate, d.frist_wert, d.frist_einheit, d.verlaengerung_monate, d.notiz
                          from miete.dauerkosten d join miete.kostenarten k on k.id = d.kostenart_id where d.objekt_id = ${o} order by k.sort, d.bezeichnung, d.beginn`) as any as DauerkostenZeile[];
  const bs = await sql`select id, dauerkosten_id, gueltig_ab::text as gueltig_ab, betrag::float8 as betrag from miete.dauerkosten_betraege
                        where dauerkosten_id = any(${ds.map((d) => d.id)}::int[]) order by gueltig_ab`;
  for (const d of ds) d.betraege = bs.filter((b) => b.dauerkosten_id === d.id).map(({ id, gueltig_ab, betrag }) => ({ id, gueltig_ab, betrag }) as any);
  return ds;
}

/** Kosten eines Zeitraums samt wiederkehrender Kosten (soweit kein Beleg vorliegt) und der aus den Versorgungsverträgen berechneten (ersetzen Belege derselben Kostenart) */
export function kostenMitVertraegen(kosten: Kosten[], versorgung: Versorgung[], zaehler: Zaehler[], von: string, bis: string, dauer: DauerkostenZeile[] = []) {
  const d = kostenAusDauer(dauer, kosten, von, bis);
  const v = kostenMitVersorgung([...kosten, ...d.kosten], versorgung, zaehler, von, bis);
  return { ...v, hinweise: [...d.offen.map((x) => `${dauerName(x.d)}: Rechnung ${spannenText(x.spannen)} fehlt – geschätzter Betrag übernommen.`), ...v.hinweise],
    offen: d.offen.map((x) => x.d as DauerkostenZeile) };
}

/** Verteilung aller Kosten eines Zeitraums auf Einheiten und Mieter */
export async function verteilungFuer(o: number, von: string, bis: string): Promise<Verteilung> {
  const [einheiten, vertraege, kostenarten, belege, zaehler, versorgung, dauer] = await Promise.all([einheitenLesen(o), vertraegeLesen(o), kostenartenLesen(o), kostenLesen(o, von, bis), zaehlerLesen(o), versorgungLesen(o), dauerkostenLesen(o)]);
  const { kosten, hinweise } = kostenMitVertraegen(belege, versorgung, zaehler, von, bis, dauer);
  const v = verteilen({ von, bis, einheiten, vertraege, kostenarten, kosten, zaehler });
  return hinweise.length ? { ...v, hinweise: [...hinweise, ...v.hinweise] } : v;
}

/** geleistete Nebenkosten-Abschläge je Mietverhältnis (Leistungsmonat im Zeitraum) */
export async function vorauszahlungen(o: number, von: string, bis: string): Promise<Map<number, { nk: number; angenommen: number }>> {
  const rows = await sql`select z.vertrag_id, sum(z.anteil_nk)::float8 as nk, coalesce(sum(z.anteil_nk) filter (where z.angenommen), 0)::float8 as angenommen
                           from miete.zahlungen z join miete.vertraege v on v.id = z.vertrag_id join miete.einheiten e on e.id = v.einheit_id
                          where e.objekt_id = ${o} and z.monat between ${von} and ${bis} group by z.vertrag_id`;
  return new Map(rows.map((r) => [r.vertrag_id as number, { nk: r.nk as number, angenommen: r.angenommen as number }]));
}

export interface AbrechnungVorschau extends Abrechnung { nummer: string; name: string; einheit: string; sollNk: number;
  /** Teil der Vorauszahlungen, der nur angenommen ist (automatisch gebucht, nicht bestätigt) – sperrt das Festschreiben */
  angenommenNk: number }

/** hinterlegte Abrechnungszeiträume (Jahre ohne Eintrag = Kalenderjahr) */
export async function zeitraeumeLesen(o: number): Promise<Zeitraum[]> {
  return (await sql`select jahr, von::text as von, bis::text as bis from miete.abrechnungszeitraeume where objekt_id = ${o} order by jahr`) as any;
}

/** Abrechnungszeitraum eines Jahres: hinterlegtes Start- und Enddatum, sonst 01.01.–31.12. */
export async function zeitraumLesen(o: number, jahr: number): Promise<Zeitraum> {
  return zeitraumFuer(jahr, await zeitraeumeLesen(o));
}

/**
 * Nebenkostenabrechnung eines Jahres für alle Mietverhältnisse, die den Abrechnungszeitraum berühren (berechnet, nicht
 * gespeichert). Kosten, Zählerverbrauch und Vorauszahlungen zählen nur innerhalb des Zeitraums.
 */
export async function abrechnungJahr(o: number, jahr: number): Promise<{ zeitraum: Zeitraum; verteilung: Verteilung; abrechnungen: AbrechnungVorschau[] }> {
  const zeitraum = await zeitraumLesen(o, jahr);
  const { von, bis } = zeitraum;
  const [verteilung, vertraege, vz] = await Promise.all([verteilungFuer(o, von, bis), vertraegeLesen(o), vorauszahlungen(o, monatsErster(von), bis)]);
  const monate = monateImZeitraum(von, bis);
  const abrechnungen = vertraege
    .filter((v) => v.beginn <= bis && (!v.ende || v.ende >= von))
    .map((v) => ({
      ...abrechnen(verteilung, v, vz.get(v.id)?.nk ?? 0), angenommenNk: r2(vz.get(v.id)?.angenommen ?? 0), nummer: v.nummer, name: v.name, einheit: v.einheit,
      sollNk: r2(monate.reduce((s, m) => s + sollMonat(v, m).nk, 0)),
    }));
  return { zeitraum, verteilung, abrechnungen };
}

/** Monatsübersicht: Soll/Ist je Monat, Kosten (zeitanteilig) und der auf die Mieter entfallende Teil */
export async function uebersicht(o: number, jahr: number) {
  const von = `${jahr}-01-01`, bis = `${jahr}-12-31`;
  const [vertraege, einheiten, kostenarten, belege, zaehler, versorgung, dauer] = await Promise.all([vertraegeLesen(o), einheitenLesen(o), kostenartenLesen(o), kostenLesen(o, von, bis), zaehlerLesen(o), versorgungLesen(o), dauerkostenLesen(o)]);
  const ist = await sql`select z.vertrag_id, z.monat::text as monat, sum(z.anteil_miete)::float8 as miete, sum(z.anteil_nk)::float8 as nk, sum(z.betrag)::float8 as betrag,
                               coalesce(sum(z.betrag) filter (where z.angenommen), 0)::float8 as angenommen
                          from miete.zahlungen z join miete.vertraege v on v.id = z.vertrag_id join miete.einheiten e on e.id = v.einheit_id
                         where e.objekt_id = ${o} and z.monat between ${von} and ${bis} group by z.vertrag_id, z.monat`;
  const heute = tagHeute();
  const monate = monateDesJahres(jahr).map((m) => {
    const mBis = monatsLetzter(m);
    // Versorgungsverträge je Monat: Verbrauch des Monats × Preis (Belege derselben Kostenart werden ersetzt)
    const { kosten } = kostenMitVertraegen(belege, versorgung, zaehler, m, mBis, dauer);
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
      /** davon nur angenommen (automatisch gebucht, noch nicht bestätigt) */
      angenommen: r2(im.reduce((s, x) => s + x.angenommen, 0)),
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
      const zeilen = ist.filter((x) => x.vertrag_id === v.id && x.monat <= stichtag);
      const bezahlt = zeilen.reduce((s, x) => s + x.betrag, 0);
      return { vertrag_id: v.id, nummer: v.nummer, name: v.name, einheit: v.einheit, soll: r2(soll), ist: r2(bezahlt), offen: r2(soll - bezahlt),
        angenommen: r2(zeilen.reduce((s, x) => s + x.angenommen, 0)),
        /** Eingang des laufenden Monats – vor dem 6. gilt dessen Miete noch nicht als offen */
        istMonat: r2(zeilen.filter((x) => x.monat === monatsErster(heute)).reduce((s, x) => s + x.betrag, 0)) };
    });
  return { jahr, monate, offen };
}

/** umlagefähige wiederkehrende Kosten, für die im Zeitraum die Rechnung fehlt (nur geschätzt) – vor dem Festschreiben zu erfassen */
export async function fehlendeRechnungen(o: number, von: string, bis: string): Promise<string[]> {
  const [dauer, belege] = await Promise.all([dauerkostenLesen(o), kostenLesen(o, von, bis)]);
  return kostenAusDauer(dauer.filter((d) => d.umlagefaehig), belege, von, bis).offen.map((x) => `${dauerName(x.d)} (${spannenText(x.spannen)})`);
}
