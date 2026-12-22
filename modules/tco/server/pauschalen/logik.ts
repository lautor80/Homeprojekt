/**
 * Übungsleiter- und Ehrenamtspauschale – Daten: wer hat im Jahr wie viel bekommen, wie viel ist noch frei.
 * Quellen: bezahlte Zeitnachweise Jugendtraining (tco.jt_doku, Tag der Zahlung) als Übungsleiterpauschale und von Hand
 * erfasste Auszahlungen (tco.pauschale_zahlung). Regeln: regeln.ts.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import { eur } from '../../../../server/src/zahlen.js';
import type { Aufgabe } from '../../../../server/src/lib/arbeitsvorrat.js';
import type { Db } from '../verein.js';
import { ARTEN, auswerten, grenzeFuer, hinweis, type Art, type Auswertung } from './regeln.js';

export interface Grenze { jahr: number; uebungsleiter: number; ehrenamt: number }
export interface Zahlung { id: number | null; quelle: 'JT' | 'HAND'; datum: string; betrag: number; text: string; erfasst_von: string | null }
export interface Erklaerung { anderweitig: number; eingang: string | null; bemerkung: string }
export interface Zeile extends Auswertung {
  key: string; adrnr: string; name: string; art: Art; art_text: string; grenze: number; anderweitig: number; gezahlt: number;
  erklaerung: Erklaerung | null; zahlungen: Zahlung[]; hinweis: string;
}

export async function grenzenLesen(db: Db): Promise<Grenze[]> {
  const r = await db`select jahr, uebungsleiter::float8 as uebungsleiter, ehrenamt::float8 as ehrenamt from tco.pauschale_grenze order by jahr`;
  return r as unknown as Grenze[];
}

export async function grenzeSichern(db: Db, g: Grenze) {
  await db`insert into tco.pauschale_grenze (jahr, uebungsleiter, ehrenamt) values (${g.jahr}, ${g.uebungsleiter}, ${g.ehrenamt})
           on conflict (jahr) do update set uebungsleiter = excluded.uebungsleiter, ehrenamt = excluded.ehrenamt`;
}

const name = (r: { vorname: string | null; nachname: string | null; adrnr: string }) =>
  [r.vorname, r.nachname].filter(Boolean).join(' ').trim() || `Adressnummer ${r.adrnr}`;

/** Übersicht eines Jahres: je Person und Pauschale eine Zeile (nur wer etwas bekommen hat oder eine Erklärung abgegeben hat) */
export async function uebersicht(db: Db, jahr: number): Promise<{ jahr: number; grenzen: { UL: number; EA: number }; zeilen: Zeile[] }> {
  const grenzen = await grenzenLesen(db);
  const von = `${jahr}-01-01`, bis = `${jahr}-12-31`;
  const jt = await db`select adrnr, monat, to_char(bezahlt_am, 'YYYY-MM-DD') as datum,
                             (case when coalesce(bezahlt_betrag, 0) > 0 then bezahlt_betrag else coalesce(betrag, 0) end)::float8 as betrag
                        from tco.jt_doku where bezahlt_am between ${von} and ${bis}`;
  const hand = await db`select id, adrnr, art, to_char(datum, 'YYYY-MM-DD') as datum, betrag::float8 as betrag, text, erfasst_von
                          from tco.pauschale_zahlung where datum between ${von} and ${bis} order by datum, id`;
  const erkl = await db`select adrnr, art, anderweitig::float8 as anderweitig, to_char(eingang, 'YYYY-MM-DD') as eingang, bemerkung
                          from tco.pauschale_erklaerung where jahr = ${jahr}`;
  const m = new Map<string, { adrnr: string; art: Art; zahlungen: Zahlung[]; erklaerung: Erklaerung | null }>();
  const eintrag = (adrnr: string, art: Art) => {
    const k = `${adrnr}|${art}`;
    let e = m.get(k);
    if (!e) { e = { adrnr, art, zahlungen: [], erklaerung: null }; m.set(k, e); }
    return e;
  };
  for (const r of jt) {
    if (Number(r.betrag) <= 0) continue;
    const mon = String(r.monat);
    eintrag(r.adrnr, 'UL').zahlungen.push({ id: null, quelle: 'JT', datum: r.datum, betrag: Number(r.betrag),
      text: `Jugendtraining ${mon.slice(4, 6)}/${mon.slice(0, 4)}`, erfasst_von: null });
  }
  for (const r of hand) eintrag(r.adrnr, r.art as Art).zahlungen.push({ id: r.id, quelle: 'HAND', datum: r.datum, betrag: Number(r.betrag), text: r.text, erfasst_von: r.erfasst_von });
  for (const r of erkl) eintrag(r.adrnr, r.art as Art).erklaerung = { anderweitig: Number(r.anderweitig), eingang: r.eingang, bemerkung: r.bemerkung };

  const adrnrn = [...new Set([...m.values()].map((e) => e.adrnr))];
  const namen = new Map<string, string>();
  if (adrnrn.length) {
    for (const r of await db`select adrnr, vorname, nachname from tco.mitglieder where adrnr = any(${adrnrn})`) namen.set(r.adrnr, name(r as never));
  }
  const zeilen: Zeile[] = [...m.values()].map((e) => {
    const grenze = grenzeFuer(grenzen, jahr, e.art);
    const gezahlt = Math.round(e.zahlungen.reduce((s, z) => s + z.betrag, 0) * 100) / 100;
    const anderweitig = e.erklaerung?.anderweitig ?? 0;
    const a = auswerten({ grenze, anderweitig, gezahlt });
    e.zahlungen.sort((x, y) => x.datum.localeCompare(y.datum));
    return {
      key: `${e.adrnr}|${e.art}`, adrnr: e.adrnr, name: namen.get(e.adrnr) ?? `Adressnummer ${e.adrnr}`, art: e.art, art_text: ARTEN[e.art],
      grenze, anderweitig, gezahlt, erklaerung: e.erklaerung, zahlungen: e.zahlungen, ...a, hinweis: hinweis(a, e.art, eur),
    };
  }).sort((x, y) => y.anteil - x.anteil || x.name.localeCompare(y.name));
  return { jahr, grenzen: { UL: grenzeFuer(grenzen, jahr, 'UL'), EA: grenzeFuer(grenzen, jahr, 'EA') }, zeilen };
}

/** Personen zur Auswahl: aktive Mitglieder und alle, die schon einmal eine Pauschale bekommen haben */
export async function personen(db: Db) {
  const r = await db`select adrnr, vorname, nachname, ort from tco.mitglieder
                      where austritt is null or austritt >= current_date - interval '2 years'
                         or adrnr in (select adrnr from tco.pauschale_zahlung) or adrnr in (select adrnr from tco.jt_doku)
                      order by nachname, vorname`;
  return r.map((x) => ({ key: x.adrnr as string, text: name(x as never), zusatz: (x.ort as string) ?? '' }));
}

export interface ZahlungNeu { adrnr: string; art: Art; datum: string; betrag: number; text: string }

export async function zahlungAnlegen(db: Db, z: ZahlungNeu, wer: string): Promise<number> {
  const [p] = await db`select 1 from tco.mitglieder where adrnr = ${z.adrnr}`;
  if (!p) throw new BusinessError('Diese Person gibt es im Mitgliederstamm nicht.');
  const [r] = await db`insert into tco.pauschale_zahlung (adrnr, art, datum, betrag, text, erfasst_von)
                       values (${z.adrnr}, ${z.art}, ${z.datum}, ${z.betrag}, ${z.text}, ${wer}) returning id`;
  return Number(r.id);
}

export async function zahlungAendern(db: Db, id: number, z: ZahlungNeu) {
  const r = await db`update tco.pauschale_zahlung set adrnr = ${z.adrnr}, art = ${z.art}, datum = ${z.datum}, betrag = ${z.betrag}, text = ${z.text}
                      where id = ${id}`;
  if (!r.count) throw new BusinessError('Auszahlung nicht gefunden.');
}

export async function zahlungLoeschen(db: Db, id: number) {
  const r = await db`delete from tco.pauschale_zahlung where id = ${id}`;
  if (!r.count) throw new BusinessError('Auszahlung nicht gefunden.');
}

export async function erklaerungSichern(db: Db, e: { adrnr: string; jahr: number; art: Art; anderweitig: number; eingang: string | null; bemerkung: string }) {
  await db`insert into tco.pauschale_erklaerung (adrnr, jahr, art, anderweitig, eingang, bemerkung)
           values (${e.adrnr}, ${e.jahr}, ${e.art}, ${e.anderweitig}, ${e.eingang}, ${e.bemerkung})
           on conflict (adrnr, jahr, art) do update set anderweitig = excluded.anderweitig, eingang = excluded.eingang, bemerkung = excluded.bemerkung`;
}

/**
 * Arbeitsvorrat Kassenwart: Pauschale überschritten (rot) oder zu 80 % genutzt (gelb); Erklärung fehlt bei jemandem, der im
 * laufenden Jahr schon etwas bekommen hat (Hinweis).
 */
export async function aufgaben(db: Db, jahr: number): Promise<Aufgabe[]> {
  const u = await uebersicht(db, jahr);
  const out: Aufgabe[] = [];
  for (const z of u.zeilen) {
    const pfad = `/tco/pauschalen?jahr=${jahr}&person=${encodeURIComponent(z.key)}`;
    if (z.stand !== 'OK') {
      out.push({
        key: `PAUSCHALE:${z.key}:${jahr}`, bereich: 'Kassenwart', icon: 'lead', state: z.stand === 'UEBER' ? 'Negative' : 'Critical',
        titel: `${z.art_text} ${z.name}: ${z.stand === 'UEBER' ? 'überschritten' : 'bald erreicht'}`, text: z.hinweis,
        datum: z.zahlungen.at(-1)?.datum ?? null, pfad, betrag: z.gezahlt,
      });
    }
    if (!z.erklaerung && z.gezahlt > 0) {
      out.push({
        key: `PAUSCHALE_ERKL:${z.key}:${jahr}`, bereich: 'Kassenwart', icon: 'signature', state: 'Information',
        titel: `${z.art_text} ${z.name}: Erklärung fehlt`,
        text: `Es fehlt die Erklärung, ob ${z.name} den Freibetrag ${jahr} schon anderswo nutzt. Ohne sie kann der Verein nicht sicher steuerfrei zahlen.`,
        datum: z.zahlungen[0]?.datum ?? null, pfad,
      });
    }
  }
  return out;
}
