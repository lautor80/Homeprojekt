/**
 * Hallenrechnungen zusammenfassen: Die Positionen einer oder mehrerer Rechnungen (z. B. der Kinder) wandern auf die Rechnung
 * eines anderen Zahlers (Eltern, Geschwister). Auf der aufnehmenden Rechnung steht je Position „für <Name> – …“.
 *
 * Regeln (Konzept Rechnungen zusammenfassen, 20.12.2026):
 *  - Abgeben darf nur eine Rechnung, die noch nicht versendet ist und zu der kein Geld geflossen ist: Status 1 oder 2,
 *    keine Zahlung, keine FI-Buchung, kein Lastschriftlauf, keine Online-Zahlung oder Vorkasse, keine Sponsorenrechnung.
 *  - Die abgebende Rechnung behält ihre Nummer (keine Lücke im Nummernkreis): 0 €, Status 7 „Zusammengefasst“ mit Verweis.
 *    War sie schon gedruckt, bekommt das Dokument in Paperless eine Notiz, dass es ungültig ist.
 *  - Aufnehmen darf eine Rechnung, die noch Positionen aufnimmt (rgAenderbar) und in keinem Lastschriftlauf steht.
 *  - Gutscheine und Zehnerkarten der abgebenden Person werden dort zurückgenommen (das Guthaben bleibt ihr); auf der
 *    aufnehmenden Rechnung gilt das Guthaben des Zahlers.
 *  - Zurücknehmen geht, solange die aufnehmende Rechnung selbst noch abgeben dürfte (nicht versendet, kein Geld).
 *
 * Hauptzahler: der abweichende Zahler aus dem Mitgliederstamm (wie Platzbuchung und Sammelrechnung) – Vorgabe für „Rechnung an“
 * in der Zuordnung und in „Automatisch zuordnen“. Familie (mitglieder/familie.ts) ordnet die Vorschläge im Dialog.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { condense, heute, nameSchoen, runden } from '../format.js';
import { familienAdrnrs } from '../mitglieder/familie.js';
import { zahlerVon } from '../platz/logik.js';
import { adrnrPerson, gutscheineVerrechnen, kopfLesen, rechnungAnlegen, rgAenderbar, RG_STATUS } from './daten.js';

export interface Hauptzahler {
  adrnr: string;
  name: string;
  /** Name, unter dem die Rechnungen des Zahlers in der App „Rechnungen verwalten“ stehen */
  kunde: string;
  /** Rechnungen des Zahlers, die noch Positionen aufnehmen */
  rechnungen: { rgnr: string; status: string; betrag: number; positionen: number }[];
}

/** Hauptzahler (abweichender Zahler laut Mitgliederstamm) einer Person der App „Rechnungen verwalten“ – null, wenn sie selbst zahlt */
export async function hauptzahler(db: Db, kunde: string, adrnr?: string | null): Promise<Hauptzahler | null> {
  const a = adrnr ?? await adrnrPerson(db, kunde);
  if (!a) return null;
  const z = await zahlerVon(db, a);
  if (!z) return null;
  const zk = z.name.toUpperCase();
  const r = await db`select rgnr_txt, status, versendet::text, betrag::float8 as betrag,
                            (select count(*)::int from tco.rgpos p where p.rgnr_txt = k.rgnr_txt) as positionen from tco.rgkopf k
                      where (k.adrnr = ${z.adrnr} or (coalesce(k.adrnr, '') = '' and upper(trim(k.kunde)) = ${zk})) and k.status in ('1', '2', '5') and k.laufid is null
                      order by k.rgnr_txt desc`;
  // bestehende Rechnungen des Zahlers: unter dem Namen, unter dem er schon abgerechnet wurde
  const [k] = await db`select kunde from tco.rgkopf where adrnr = ${z.adrnr} order by rgnr_txt desc limit 1`;
  return {
    adrnr: z.adrnr, name: z.name, kunde: (k?.kunde as string | undefined) ?? zk,
    rechnungen: r.filter((x) => rgAenderbar(x as never)).map((x) => ({ rgnr: x.rgnr_txt as string, status: x.status as string, betrag: Number(x.betrag), positionen: Number(x.positionen) })),
  };
}

/** neue Rechnung an den Hauptzahler (Zuordnung „Neue Rechnung an …“) */
export async function rechnungAnZahler(tx: Db, z: Pick<Hauptzahler, 'adrnr' | 'kunde'>): Promise<string> {
  const rgnr = await rechnungAnlegen(tx, z.kunde);
  await tx`update tco.rgkopf set adrnr = ${z.adrnr} where rgnr_txt = ${rgnr}`;
  return rgnr;
}

/** Warum eine Rechnung nicht abgeben kann – null, wenn sie es kann */
export async function abgabeHindernis(db: Db, rgnr: string): Promise<string | null> {
  const [k] = await db`
    select k.status, k.versendet::text, k.laufid,
           exists (select 1 from tco.rgtz t where t.rgnr_txt = k.rgnr_txt) as zahlung,
           exists (select 1 from tco.fibuchungen f where f.rgnr_txt = k.rgnr_txt) as fi,
           exists (select 1 from tco.oz_zahlungen z where z.ziel = 'RECHNUNG' and z.bezug = k.rgnr_txt and z.status in ('NEU', 'OFFEN', 'BEZAHLT')) as online,
           exists (select 1 from tco.platz_vorkasse v where v.rgnr_txt = k.rgnr_txt) as vorkasse,
           exists (select 1 from tco.rgpos p where p.rgnr_txt = k.rgnr_txt and p.spo_vertrag_id is not null) as sponsor,
           exists (select 1 from tco.gs_gutscheine g where g.rgnr_txt = k.rgnr_txt) as gutschein
      from tco.rgkopf k where k.rgnr_txt = ${rgnr}`;
  if (!k) return 'nicht gefunden';
  if (k.status === '7') return 'bereits zusammengefasst';
  if (k.versendet) return 'bereits versendet';
  if (!['1', '2'].includes(k.status)) return `Status „${RG_STATUS[k.status] ?? k.status}“`;
  if (k.zahlung || k.fi) return 'Zahlung bzw. FI-Buchung vorhanden';
  if (k.laufid) return 'steht in einem Lastschriftlauf';
  if (k.online || k.vorkasse) return 'online bezahlt bzw. Vorkasse';
  if (k.sponsor) return 'Sponsorenrechnung';
  if (k.gutschein) return 'Rechnung über einen Gutscheinkauf';
  return null;
}

/** Warum eine Rechnung nichts aufnehmen kann – null, wenn sie es kann */
async function aufnahmeHindernis(db: Db, rgnr: string): Promise<string | null> {
  const [k] = await db`select status, versendet::text, laufid from tco.rgkopf where rgnr_txt = ${rgnr}`;
  if (!k) return 'nicht gefunden';
  if (k.status === '7') return 'selbst zusammengefasst';
  if (!rgAenderbar(k as never)) return 'nimmt keine Positionen mehr auf (versendet oder bezahlt)';
  if (k.laufid) return 'steht in einem Lastschriftlauf';
  return null;
}

export interface Kandidat {
  rgnr: string; kunde: string; name: string; adrnr: string | null; status: string; betrag: number; positionen: number;
  gedruckt: string | null; versendet: string | null;
  /** gehört zur Familie (Zahler oder Familienverknüpfung) der Ausgangsrechnung */
  familie: boolean;
  /** Rechnung des Hauptzahlers der Ausgangsrechnung */
  hauptzahler: boolean;
  /** darf abgeben bzw. aufnehmen – sonst der Grund */
  abgabe: string | null; aufnahme: string | null;
}

/**
 * Rechnungen für den Dialog „Zusammenfassen“ zu einer Ausgangsrechnung: alle nicht abgeschlossenen Rechnungen, Familie zuerst.
 * vorschlag: Zielrechnung – die des Hauptzahlers, sonst die Ausgangsrechnung selbst.
 */
export async function kandidaten(db: Db, rgnr: string) {
  const aus = await kopfLesen(db, rgnr);
  const adrnr = aus.adrnr || await adrnrPerson(db, aus.kunde);
  const familie = new Set(await familienAdrnrs(db, adrnr));
  const hz = await hauptzahler(db, aus.kunde, adrnr);
  const rows = await db`
    select k.rgnr_txt, k.kunde, k.adrnr, k.status, k.betrag::float8 as betrag, k.gedruckt::text, k.versendet::text,
           (select count(*)::int from tco.rgpos p where p.rgnr_txt = k.rgnr_txt) as positionen
      from tco.rgkopf k
     where k.status in ('1', '2', '3', '5')
     order by k.rgnr_txt desc
     limit 400`;
  const liste: Kandidat[] = [];
  for (const r of rows) {
    const status = r.status as string;
    // nur für Rechnungen, die überhaupt in Frage kommen, die Hindernisse einzeln prüfen
    const offenFuerAbgabe = ['1', '2'].includes(status) && !r.versendet;
    liste.push({
      rgnr: r.rgnr_txt, kunde: r.kunde, name: nameSchoen(r.kunde) || condense(r.kunde ?? ''), adrnr: r.adrnr ?? null, status,
      betrag: Number(r.betrag), positionen: Number(r.positionen), gedruckt: r.gedruckt ?? null, versendet: r.versendet ?? null,
      familie: !!r.adrnr && familie.has(r.adrnr), hauptzahler: !!hz && r.adrnr === hz.adrnr,
      abgabe: offenFuerAbgabe ? await abgabeHindernis(db, r.rgnr_txt) : r.versendet ? 'bereits versendet' : `Status „${RG_STATUS[status] ?? status}“`,
      aufnahme: rgAenderbar({ status, versendet: r.versendet ?? null }) ? await aufnahmeHindernis(db, r.rgnr_txt) : 'nimmt keine Positionen mehr auf (versendet oder bezahlt)',
    });
  }
  liste.sort((a, b) => Number(b.familie || b.rgnr === rgnr) - Number(a.familie || a.rgnr === rgnr) || b.rgnr.localeCompare(a.rgnr));
  const vorschlag = hz?.rechnungen.find((x) => x.rgnr !== rgnr && liste.some((l) => l.rgnr === x.rgnr && !l.aufnahme))?.rgnr ?? rgnr;
  return { rgnr, vorschlag, hauptzahler: hz ? { adrnr: hz.adrnr, name: hz.name } : null, rechnungen: liste };
}

/** Bezüge anderer Apps auf eine Position mitnehmen (Kontrolle Winterhallenrunde, Hallenschlüssel, Verleih, Preisteile, Gutscheinverkauf) */
async function bezuegeUmhaengen(tx: Db, von: { rgnr: string; rgpos: number }, nach: { rgnr: string; rgpos: number }) {
  await tx`update tco.sb_verrechnung set rgnr_txt = ${nach.rgnr}, rgpos = ${nach.rgpos} where rgnr_txt = ${von.rgnr} and rgpos = ${von.rgpos}`;
  await tx`update tco.schluessel_vorgang set rgnr = ${nach.rgnr}, rgpos = ${nach.rgpos} where rgnr = ${von.rgnr} and rgpos = ${von.rgpos}`;
  await tx`update tco.verleih_reservierung set rgnr_txt = ${nach.rgnr}, rgpos = ${nach.rgpos} where rgnr_txt = ${von.rgnr} and rgpos = ${von.rgpos}`;
  // Preisteile der Buchung (Auswertung Hallenbuchungen): je Buchung, nicht je Position
  await tx`update tco.halle_preisteile t set rgnr_txt = ${nach.rgnr}
             from tco.rgpos p where p.rgnr_txt = ${nach.rgnr} and p.rgpos = ${nach.rgpos} and p.bid is not null
              and t.bid = p.bid and t.datum = p.datum and t.rgnr_txt = ${von.rgnr}`;
}

export interface ZusammenfassenErgebnis { rgnr: string; /** Person der Rechnung rgnr (Rechnungen verwalten) */ kunde: string; betrag: number; text: string; notizen: { doknr: string; text: string }[]; warnungen: string[] }

/** Rechnungen `quellen` in die Rechnung `ziel` zusammenfassen */
export async function zusammenfassen(tx: Db, ziel: string, quellen: string[], benutzer: string): Promise<ZusammenfassenErgebnis> {
  const liste = [...new Set(quellen)].filter((q) => q !== ziel);
  if (!liste.length) throw new BusinessError('Bitte mindestens eine Rechnung wählen, die in die Zielrechnung kommt.');
  const z = await kopfLesen(tx, ziel);
  const zh = await aufnahmeHindernis(tx, ziel);
  if (zh) throw new BusinessError(`Rechnung ${ziel} kann nichts aufnehmen: ${zh}.`);
  const notizen: ZusammenfassenErgebnis['notizen'] = [];
  const warnungen: string[] = [];
  const namen: string[] = [];
  for (const q of liste.sort()) {
    const k = await kopfLesen(tx, q);
    const h = await abgabeHindernis(tx, q);
    if (h) throw new BusinessError(`Rechnung ${q} lässt sich nicht zusammenfassen: ${h}.`);
    const name = nameSchoen(k.kunde) || condense(k.kunde);
    const eigen = condense(k.kunde).toUpperCase() === condense(z.kunde).toUpperCase();
    namen.push(`${q} (${name})`);
    const [gs] = await tx`select count(*)::int as n from tco.rgpos where rgnr_txt = ${q} and gutschein_id is not null`;
    if (gs.n) warnungen.push(`Gutschein-Einlösung auf ${q} zurückgenommen – das Guthaben bleibt bei ${name}.`);
    // Einlösungen der abgebenden Rechnung entfernen (Guthaben zurück)
    await tx`delete from tco.gs_bewegungen where rgnr_txt = ${q}`;
    await tx`delete from tco.rgpos where rgnr_txt = ${q} and gutschein_id is not null`;
    const [{ m }] = await tx`select coalesce(max(rgpos), 0)::int as m from tco.rgpos where rgnr_txt = ${ziel}`;
    let nr = m + 1;
    const pos = await tx`select rgpos, fuer from tco.rgpos where rgnr_txt = ${q} order by datum nulls last, time_start nulls last, rgpos`;
    for (const p of pos) {
      const neu = nr++;
      await tx`update tco.rgpos set rgnr_txt = ${ziel}, rgpos = ${neu}, herkunft_rgnr = ${q}, herkunft_rgpos = ${p.rgpos}, herkunft_fuer = fuer,
                                    fuer = coalesce(fuer, ${eigen ? null : name})
                where rgnr_txt = ${q} and rgpos = ${p.rgpos}`;
      await bezuegeUmhaengen(tx, { rgnr: q, rgpos: Number(p.rgpos) }, { rgnr: ziel, rgpos: neu });
    }
    await tx`update tco.rgkopf set status = '7', betrag = 0, zusammengefasst_in = ${ziel} where rgnr_txt = ${q}`;
    if (k.doknr) notizen.push({ doknr: k.doknr, text: `Ungültig: Rechnung ${q} wurde am ${heute()} in Rechnung ${ziel} (${nameSchoen(z.kunde) || z.kunde}) zusammengefasst – Portal ${benutzer}.` });
    if (k.gedruckt && !k.doknr) warnungen.push(`${q} war schon gedruckt – bitte den Ausdruck vernichten.`);
  }
  const betrag = runden(await gutscheineVerrechnen(tx, ziel));
  if (z.gedruckt) warnungen.push(`${ziel} war schon gedruckt – bitte neu drucken.`);
  if (z.doknr) notizen.push({ doknr: z.doknr, text: `Zusammengefasst mit ${namen.join(', ')} am ${heute()} – Portal ${benutzer}. Bitte neu drucken.` });
  return { rgnr: ziel, kunde: z.kunde, betrag, notizen, warnungen, text: `${namen.join(', ')} in Rechnung ${ziel} zusammengefasst – neuer Betrag ${betrag.toLocaleString('de-DE', { minimumFractionDigits: 2 })} €.` };
}

/** Zusammenfassen zurücknehmen: die Positionen der Rechnung `quelle` gehen aus der aufnehmenden Rechnung zurück */
export async function zuruecknehmen(tx: Db, quelle: string, benutzer: string): Promise<ZusammenfassenErgebnis> {
  const k = await kopfLesen(tx, quelle);
  const [x] = await tx`select zusammengefasst_in from tco.rgkopf where rgnr_txt = ${quelle}`;
  const ziel = x?.zusammengefasst_in as string | null;
  if (k.status !== '7' || !ziel) throw new BusinessError(`Rechnung ${quelle} ist nicht zusammengefasst.`);
  const h = await abgabeHindernis(tx, ziel);
  if (h) throw new BusinessError(`Die Zusammenfassung lässt sich nicht mehr zurücknehmen – Rechnung ${ziel}: ${h}.`);
  const z = await kopfLesen(tx, ziel);
  const pos = await tx`select rgpos, herkunft_rgpos from tco.rgpos where rgnr_txt = ${ziel} and herkunft_rgnr = ${quelle} order by rgpos`;
  for (const p of pos) {
    await tx`update tco.rgpos set rgnr_txt = ${quelle}, rgpos = ${p.herkunft_rgpos}, fuer = herkunft_fuer,
                                  herkunft_rgnr = null, herkunft_rgpos = null, herkunft_fuer = null
              where rgnr_txt = ${ziel} and rgpos = ${p.rgpos}`;
    await bezuegeUmhaengen(tx, { rgnr: ziel, rgpos: Number(p.rgpos) }, { rgnr: quelle, rgpos: Number(p.herkunft_rgpos) });
  }
  await tx`update tco.rgkopf set status = case when gedruckt is null then '1' else '2' end, zusammengefasst_in = null where rgnr_txt = ${quelle}`;
  const betragQ = await gutscheineVerrechnen(tx, quelle);
  const betragZ = await gutscheineVerrechnen(tx, ziel);
  const notizen: ZusammenfassenErgebnis['notizen'] = [];
  if (k.doknr) notizen.push({ doknr: k.doknr, text: `Zusammenfassung in ${ziel} am ${heute()} zurückgenommen – Rechnung ${quelle} gilt wieder (bitte neu drucken). Portal ${benutzer}.` });
  if (z.doknr) notizen.push({ doknr: z.doknr, text: `Rechnung ${quelle} am ${heute()} wieder herausgelöst – bitte neu drucken. Portal ${benutzer}.` });
  const eur = (n: number) => n.toLocaleString('de-DE', { minimumFractionDigits: 2 });
  return {
    rgnr: quelle, kunde: k.kunde, betrag: betragQ, notizen, warnungen: [],
    text: `Zusammenfassung zurückgenommen: ${quelle} wieder ${eur(betragQ)} €, ${ziel} jetzt ${eur(betragZ)} €.`,
  };
}

/**
 * Hinweis in der Person der App „Rechnungen verwalten“: Hauptzahler und offene Rechnungen der Familie, in die sich die eigenen
 * zusammenfassen ließen (nur solange die Person selbst eine Rechnung hat, die abgeben darf).
 */
export async function familienHinweis(db: Db, kunde: string, adrnr: string | null, eigene: { rgnr_txt: string; status: string; versendet: string | null }[]) {
  const hz = await hauptzahler(db, kunde, adrnr);
  const abgebbar = eigene.filter((r) => ['1', '2'].includes(r.status) && !r.versendet).map((r) => r.rgnr_txt);
  let familie: { rgnr: string; name: string; betrag: number }[] = [];
  if (abgebbar.length && adrnr) {
    const fam = (await familienAdrnrs(db, adrnr)).filter((a) => a !== adrnr);
    if (fam.length) {
      const r = await db`select rgnr_txt, kunde, betrag::float8 as betrag, status, versendet::text from tco.rgkopf
                          where adrnr = any(${fam}::text[]) and status in ('1', '2') and versendet is null and laufid is null order by rgnr_txt desc`;
      familie = r.map((x) => ({ rgnr: x.rgnr_txt as string, name: nameSchoen(x.kunde) || condense(x.kunde ?? ''), betrag: Number(x.betrag) }));
    }
  }
  return {
    hauptzahler: hz ? { name: hz.name, rechnungen: hz.rechnungen } : null,
    familie,
    /** eigene Rechnungen, die sich zusammenfassen ließen */
    abgebbar,
  };
}

/** Vorschau „Automatisch zuordnen“ um den Hauptzahler ergänzen: Ziel ist seine offene Rechnung bzw. „ZAHLER“ (neue Rechnung an ihn) */
export async function autoMitZahler<K extends { kunde: string; ziele: string[]; zielInfo: { rgnr: string; status: string; positionen: number }[]; ziel: string }>(db: Db, liste: K[]) {
  return Promise.all(liste.map(async (k) => {
    const z = await hauptzahler(db, k.kunde);
    if (!z) return { ...k, zahler: null as string | null };
    const offen = z.rechnungen.find((r) => r.status === '1');
    return {
      ...k, zahler: z.name as string | null,
      ziele: [...k.ziele, ...z.rechnungen.map((r) => r.rgnr)],
      zielInfo: [...k.zielInfo, ...z.rechnungen.map((r) => ({ rgnr: r.rgnr, status: r.status, positionen: r.positionen, an: z.name }))],
      ziel: offen?.rgnr ?? 'ZAHLER',
    };
  }));
}

/** Ziel „ZAHLER“ in autoBuchen: neue Rechnung an den Hauptzahler – mehrere Kinder desselben Zahlers teilen sich in einem Lauf EINE */
export function zahlerRechnungJeLauf() {
  const jeZahler = new Map<string, string>();
  return async (tx: Db, kunde: string) => {
    const z = await hauptzahler(tx, kunde);
    if (!z) throw new BusinessError(`Für ${nameSchoen(kunde) || kunde} ist im Mitgliederstamm kein abweichender Zahler hinterlegt.`);
    const da = jeZahler.get(z.adrnr);
    if (da) return { rgnr: da, neu: false };
    const rgnr = await rechnungAnZahler(tx, z);
    jeZahler.set(z.adrnr, rgnr);
    return { rgnr, neu: true };
  };
}
