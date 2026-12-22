/**
 * Zahlungslauf mit Freigabe (Konzept docs/tco/konzept-zahlungslauf-erechnung-pauschalen.md, Entscheidungen 21.12.2026):
 * offene Auszahlungen sammeln, Lauf zusammenstellen, Freigaberegeln prüfen, SEPA-Überweisungsdatei (pain.001) erzeugen,
 * nach der Ausführung die Quellen als bezahlt kennzeichnen.
 *
 * Quellen: JT = Trainerentgelt aus der Abrechnung Jugendtraining (freigegebener, noch nicht bezahlter Zeitnachweis),
 * BELEG = Erstattung an den Einreicher (FI-Belege → Überweisung an Einreicher), RECHNUNG = E-Rechnung aus dem
 * Dokumenteneingang (XRechnung/ZUGFeRD mit Bankverbindung des Lieferanten), FREI = freie Position.
 *
 * Freigaberegeln:
 *  - Vier-Augen-Prinzip für Menschen einschaltbar (Standard aus); Grenzen je Position und je Lauf; freigabefreie Quellen.
 *  - Angelegt über einen API-Schlüssel (Claude/MCP): Freigabe durch einen Menschen immer Pflicht – fest verdrahtet.
 *  - Wer freigibt, darf den Lauf nicht angelegt haben. Freigeben, Datei erzeugen und „ausgeführt“ nur in einer
 *    Anmeldung mit Kennwort, nie über einen API-Schlüssel.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import { ibanGueltig, normalisieren, pain001, type Meldung } from '../../../../server/src/lib/sepa.js';
import { condense } from '../format.js';
import type { Db } from '../verein.js';

export type Quelle = 'JT' | 'BELEG' | 'RECHNUNG' | 'FREI';
export type Status = 'FREIGABE_OFFEN' | 'FREIGEGEBEN' | 'EXPORTIERT' | 'AUSGEFUEHRT' | 'STORNIERT';
export type Verguetungsart = 'UL' | 'EA' | 'GUTSCHRIFT' | 'RECHNUNG';
export const QUELLEN: Record<Quelle, string> = { JT: 'Jugendtraining', BELEG: 'Erstattung an Einreicher', RECHNUNG: 'E-Rechnung', FREI: 'Freie Position' };
export const VERGUETUNG: Record<Verguetungsart, string> = {
  UL: 'Übungsleiterpauschale', EA: 'Ehrenamtspauschale', GUTSCHRIFT: 'Gutschrift (Abrechnung durch den Verein)', RECHNUNG: 'Rechnung (schreibt selbst)',
};

export interface Konfig {
  freigabe_aktiv: boolean; grenze_position: number | null; grenze_lauf: number | null; freigabefrei: Quelle[];
  ul_grenze: number; ea_grenze: number; warnung_prozent: number;
}

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const runden = (n: number) => Math.round(n * 100) / 100;
const euro = (n: number) => `${n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const monatText = (m: string) => `${m.slice(4, 6)}/${m.slice(0, 4)}`;

export async function konfigLesen(db: Db): Promise<Konfig> {
  const [c] = await db`select * from tco.zahlungslauf_cfg where id = 1`;
  return {
    freigabe_aktiv: !!c?.freigabe_aktiv, grenze_position: num(c?.grenze_position), grenze_lauf: num(c?.grenze_lauf),
    freigabefrei: (c?.freigabefrei ?? ['JT']) as Quelle[], ul_grenze: Number(c?.ul_grenze ?? 3300), ea_grenze: Number(c?.ea_grenze ?? 960),
    warnung_prozent: Number(c?.warnung_prozent ?? 80),
  };
}

export async function konfigSpeichern(tx: Db, k: Konfig, benutzer: string): Promise<void> {
  await tx`insert into tco.zahlungslauf_cfg (id) values (1) on conflict do nothing`;
  await tx`update tco.zahlungslauf_cfg set freigabe_aktiv = ${k.freigabe_aktiv}, grenze_position = ${k.grenze_position}, grenze_lauf = ${k.grenze_lauf},
             freigabefrei = ${k.freigabefrei}, ul_grenze = ${k.ul_grenze}, ea_grenze = ${k.ea_grenze}, warnung_prozent = ${k.warnung_prozent},
             geaendert_von = ${benutzer}, geaendert_am = now() where id = 1`;
}

// ---------------------------------------------------------------- offene Auszahlungen
export interface Offen {
  quelle: Quelle; ref: string; adrnr: string | null; empfaenger: string; iban: string | null; bic: string | null;
  betrag: number; zweck: string; verguetungsart: Verguetungsart | null; datum: string | null; hinweis: string | null;
}

/** Referenzen, die schon in einem Lauf stehen, der nicht storniert ist */
async function belegt(db: Db): Promise<Set<string>> {
  const r = await db`select p.quelle, p.quelle_ref from tco.zahlungslauf_positionen p join tco.zahlungslaeufe l on l.id = p.lauf_id
                      where l.status <> 'STORNIERT' and p.quelle <> 'FREI'`;
  return new Set(r.map((x) => `${x.quelle}:${x.quelle_ref}`));
}

/** Bankverbindung und Name aus dem Mitgliederstamm (abweichender Kontoinhaber vor dem Namen) */
export async function bankLesen(db: Db, adrnrs: string[]): Promise<Map<string, { name: string; iban: string | null; bic: string | null; art: Verguetungsart | null }>> {
  if (!adrnrs.length) return new Map();
  const rows = await db`select m.adrnr, m.vorname, m.nachname, m.iban1, m.bic1, m.abwkontoinh, a.verguetungsart
                          from tco.mitglieder m left join tco.mitgliedera a on a.adrnr = m.adrnr where m.adrnr = any(${adrnrs})`;
  return new Map(rows.map((r) => [r.adrnr as string, {
    name: condense(String(r.abwkontoinh ?? '').trim() || `${r.vorname ?? ''} ${r.nachname ?? ''}`),
    iban: normalisieren(r.iban1 as string | null) || null, bic: normalisieren(r.bic1 as string | null) || null,
    art: (r.verguetungsart ?? null) as Verguetungsart | null,
  }]));
}

/** freigegebene, noch nicht (vollständig) bezahlte Zeitnachweise des Jugendtrainings */
export async function offeneTrainerentgelte(db: Db): Promise<Offen[]> {
  const rows = await db`
    select d.adrnr, d.monat, coalesce(d.betrag, 0)::float8 as betrag, coalesce(d.bezahlt_betrag, 0)::float8 as bezahlt,
           to_char(d.freigegeben_am at time zone 'Europe/Berlin', 'YYYY-MM-DD') as freigegeben, d.belegnr,
           -- Pauschale ohne Jahreserklärung bzw. Gutschrift ohne Vereinbarung → Hinweis (kein Hindernis)
           (a.verguetungsart in ('UL', 'EA') and not exists (select 1 from tco.pauschale_erklaerung e
              where e.adrnr = d.adrnr and e.jahr = substr(d.monat, 1, 4)::int)) as ohne_erklaerung,
           (a.verguetungsart = 'GUTSCHRIFT' and a.gutschrift_vereinbart_am is null) as ohne_vereinbarung
      from tco.jt_doku d left join tco.mitgliedera a on a.adrnr = d.adrnr
     where d.freigegeben_am is not null and d.doc_id is not null and coalesce(d.betrag, 0) > coalesce(d.bezahlt_betrag, 0)
       and not (d.bezahlt_am is not null and coalesce(d.bezahlt_betrag, 0) = 0)
     order by d.monat, d.adrnr`;
  const bank = await bankLesen(db, [...new Set(rows.map((r) => r.adrnr as string))]);
  return rows.map((r) => {
    const b = bank.get(r.adrnr);
    const offen = runden(Number(r.betrag) - Number(r.bezahlt));
    return {
      quelle: 'JT' as const, ref: `${r.adrnr}|${r.monat}`, adrnr: r.adrnr, empfaenger: b?.name || r.adrnr, iban: b?.iban ?? null, bic: b?.bic ?? null,
      betrag: offen, zweck: `Trainerentgelt Jugendtraining ${monatText(r.monat)}${r.belegnr ? ` ${r.belegnr}` : ''}`, verguetungsart: b?.art ?? null,
      datum: r.freigegeben,
      hinweis: [
        b?.iban ? null : 'Im Mitgliederstamm ist keine IBAN hinterlegt.',
        r.ohne_erklaerung ? `Jahreserklärung ${String(r.monat).slice(0, 4)} zur Pauschale fehlt.` : null,
        r.ohne_vereinbarung ? 'Gutschrift gewählt, aber keine Vereinbarung hinterlegt – Nachweis ist keine Gutschrift.' : null,
      ].filter(Boolean).join(' ') || null,
    };
  });
}

/** offene E-Rechnungen aus dem Dokumenteneingang (Bankverbindung und Betrag aus der Rechnung; Gutschriften nicht) */
export async function offeneERechnungen(db: Db): Promise<Offen[]> {
  const rows = await db`
    select id, nummer, lieferant, coalesce(kontoinhaber, '') as kontoinhaber, iban, bic, zahlbetrag::float8 as betrag, verwendungszweck,
           to_char(coalesce(faellig_am, rechnungsdatum), 'YYYY-MM-DD') as datum, waehrung, art
      from tco.erechnungen where status = 'OFFEN' order by coalesce(faellig_am, rechnungsdatum), id`;
  return rows.filter((r) => r.art !== 'Gutschrift').map((r) => {
    const hinweis = !r.iban ? 'Die Rechnung enthält keine Bankverbindung (z. B. Lastschrift) – bitte „Nicht über Zahlungslauf“ wählen.'
      : r.waehrung !== 'EUR' ? `Währung ${r.waehrung} – SEPA-Überweisungen nur in Euro.`
        : !(Number(r.betrag) > 0) ? 'Kein zu zahlender Betrag in der Rechnung.' : null;
    return {
      quelle: 'RECHNUNG' as const, ref: String(r.id), adrnr: null, empfaenger: condense(String(r.kontoinhaber || r.lieferant)).slice(0, 70),
      iban: hinweis ? null : normalisieren(r.iban as string), bic: normalisieren(r.bic as string | null) || null, betrag: runden(Number(r.betrag ?? 0)),
      zweck: condense(String(r.verwendungszweck || `Rechnung ${r.nummer}`)).slice(0, 140), verguetungsart: null, datum: r.datum as string | null, hinweis,
    };
  });
}

/** offene E-Rechnungen aus dem Dokumenteneingang (Bankverbindung und Betrag aus der Rechnung; Gutschriften nicht) */
export async function offeneERechnungen(db: Db): Promise<Offen[]> {
  const rows = await db`
    select id, nummer, lieferant, coalesce(kontoinhaber, '') as kontoinhaber, iban, bic, zahlbetrag::float8 as betrag, verwendungszweck,
           to_char(coalesce(faellig_am, rechnungsdatum), 'YYYY-MM-DD') as datum, waehrung, art
      from tco.erechnungen where status = 'OFFEN' order by coalesce(faellig_am, rechnungsdatum), id`;
  return rows.filter((r) => r.art !== 'Gutschrift').map((r) => {
    const hinweis = !r.iban ? 'Die Rechnung enthält keine Bankverbindung (z. B. Lastschrift) – bitte „Nicht über Zahlungslauf“ wählen.'
      : r.waehrung !== 'EUR' ? `Währung ${r.waehrung} – SEPA-Überweisungen nur in Euro.`
        : !(Number(r.betrag) > 0) ? 'Kein zu zahlender Betrag in der Rechnung.' : null;
    return {
      quelle: 'RECHNUNG' as const, ref: String(r.id), adrnr: null, empfaenger: condense(String(r.kontoinhaber || r.lieferant)).slice(0, 70),
      iban: hinweis ? null : normalisieren(r.iban as string), bic: normalisieren(r.bic as string | null) || null, betrag: runden(Number(r.betrag ?? 0)),
      zweck: condense(String(r.verwendungszweck || `Rechnung ${r.nummer}`)).slice(0, 140), verguetungsart: null, datum: r.datum as string | null, hinweis,
    };
  });
}

/** alle offenen Auszahlungen, die noch in keinem Lauf stehen; die Belege liefert der Aufrufer (Paperless) */
export async function offeneLesen(db: Db, belege: Offen[]): Promise<Offen[]> {
  const b = await belegt(db);
  return [...await offeneTrainerentgelte(db), ...belege, ...await offeneERechnungen(db)].filter((o) => !b.has(`${o.quelle}:${o.ref}`));
}

/** E-Rechnung als bezahlt bzw. „nicht über den Zahlungslauf“ kennzeichnen (oder wieder öffnen) */
export async function eRechnungStatus(tx: Db, id: number, status: 'OFFEN' | 'BEZAHLT' | 'IGNORIERT', grund: string | null, wer: string): Promise<string> {
  const [r] = await tx`select id, nummer, lieferant, status from tco.erechnungen where id = ${id} for update`;
  if (!r) throw new BusinessError('E-Rechnung nicht gefunden.', 404);
  if (status === 'OFFEN') {
    const [imLauf] = await tx`select l.id from tco.zahlungslauf_positionen p join tco.zahlungslaeufe l on l.id = p.lauf_id
                               where p.quelle = 'RECHNUNG' and p.quelle_ref = ${String(id)} and l.status = 'AUSGEFUEHRT'`;
    if (imLauf) throw new BusinessError(`Die Rechnung wurde mit Zahlungslauf ${imLauf.id} bezahlt und kann nicht wieder geöffnet werden.`);
  }
  await tx`update tco.erechnungen set status = ${status}, status_grund = ${grund}, status_von = ${wer}, status_am = now() where id = ${id}`;
  const was = status === 'OFFEN' ? 'wieder offen' : status === 'BEZAHLT' ? 'als bezahlt gekennzeichnet' : 'wird nicht über den Zahlungslauf bezahlt';
  return `Rechnung ${r.nummer} von ${r.lieferant} ${was}.`;
}

// ---------------------------------------------------------------- Pauschalen
export interface Jahressumme { adrnr: string; jahr: number; art: Verguetungsart; grenze: number; bezahlt: number; geplant: number }

/**
 * Summe je Person und Kalenderjahr: bezahlte Trainerentgelte (Zahldatum im Jahr) und Positionen offener Läufe (Ausführung im Jahr).
 * Nur für Übungsleiter- und Ehrenamtspauschale; andere Vergütungsarten haben keine Grenze.
 */
export async function jahressummen(db: Db, k: Konfig, adrnrs: string[], jahr: number, ohneLauf: number | null = null): Promise<Map<string, Jahressumme>> {
  const out = new Map<string, Jahressumme>();
  if (!adrnrs.length) return out;
  const arten = await db`select adrnr, verguetungsart from tco.mitgliedera where adrnr = any(${adrnrs}) and verguetungsart in ('UL', 'EA')`;
  if (!arten.length) return out;
  const ids = arten.map((a) => a.adrnr as string);
  const bez = await db`select adrnr, sum(case when coalesce(bezahlt_betrag, 0) > 0 then bezahlt_betrag else coalesce(betrag, 0) end)::float8 as s
                         from tco.jt_doku where adrnr = any(${ids}) and bezahlt_am is not null and extract(year from bezahlt_am) = ${jahr} group by adrnr`;
  const gep = await db`select p.adrnr, sum(p.betrag)::float8 as s from tco.zahlungslauf_positionen p join tco.zahlungslaeufe l on l.id = p.lauf_id
                        where p.adrnr = any(${ids}) and l.status in ('FREIGABE_OFFEN', 'FREIGEGEBEN', 'EXPORTIERT') and extract(year from l.ausfuehrung_am) = ${jahr}
                          and l.id <> ${ohneLauf ?? 0} group by p.adrnr`;
  for (const a of arten) {
    const art = a.verguetungsart as Verguetungsart;
    out.set(a.adrnr, {
      adrnr: a.adrnr, jahr, art, grenze: art === 'UL' ? k.ul_grenze : k.ea_grenze,
      bezahlt: runden(Number(bez.find((x) => x.adrnr === a.adrnr)?.s ?? 0)), geplant: runden(Number(gep.find((x) => x.adrnr === a.adrnr)?.s ?? 0)),
    });
  }
  return out;
}

/** Hinweis zur Jahresgrenze, wenn der Betrag dazukommt: ab warnung_prozent Hinweis, darüber Warnung mit dem übersteigenden Betrag */
export function pauschalenHinweis(s: Jahressumme | undefined, betrag: number, prozent: number): { schwere: 'W' | 'E'; text: string } | null {
  if (!s) return null;
  const nach = runden(s.bezahlt + s.geplant + betrag);
  const name = s.art === 'UL' ? 'Übungsleiterpauschale' : 'Ehrenamtspauschale';
  if (nach > s.grenze) return { schwere: 'E', text: `${name} ${s.jahr} überschritten: ${euro(nach)} von ${euro(s.grenze)} – ${euro(runden(nach - s.grenze))} darüber sind steuer- und ggf. sozialversicherungspflichtig.` };
  if (nach >= (s.grenze * prozent) / 100) return { schwere: 'W', text: `${name} ${s.jahr}: ${euro(nach)} von ${euro(s.grenze)} erreicht (${Math.round((nach / s.grenze) * 100)} %).` };
  return null;
}

// ---------------------------------------------------------------- Freigabe
export interface NeuPosition { quelle: Quelle; ref: string; adrnr: string | null; empfaenger: string; iban: string; bic: string | null; betrag: number; zweck: string; verguetungsart: Verguetungsart | null; hinweis: string | null }

/** Freigabe je Position und für den Lauf; über Claude (API-Schlüssel) immer */
export function freigabePruefen(k: Konfig, pos: { quelle: Quelle; betrag: number }[], ueberClaude: boolean): { lauf: boolean; grund: string | null; je: boolean[] } {
  if (ueberClaude) return { lauf: true, grund: 'Über Claude angelegt – Freigabe durch einen Menschen ist immer Pflicht.', je: pos.map(() => true) };
  if (!k.freigabe_aktiv) return { lauf: false, grund: null, je: pos.map(() => false) };
  const je = pos.map((p) => !k.freigabefrei.includes(p.quelle) && !(k.grenze_position !== null && p.betrag <= k.grenze_position));
  const summe = runden(pos.reduce((s, p) => s + p.betrag, 0));
  const ueberLauf = k.grenze_lauf !== null && summe > k.grenze_lauf && pos.some((p) => !k.freigabefrei.includes(p.quelle));
  const gruende: string[] = [];
  const n = je.filter(Boolean).length;
  if (n) gruende.push(k.grenze_position !== null ? `${n} Position${n === 1 ? '' : 'en'} über ${euro(k.grenze_position)}` : `${n} Position${n === 1 ? '' : 'en'}`);
  if (ueberLauf) gruende.push(`Summe ${euro(summe)} über der Laufgrenze ${euro(k.grenze_lauf!)}`);
  return { lauf: n > 0 || ueberLauf, grund: gruende.length ? `Freigabe nötig: ${gruende.join(', ')}.` : null, je };
}

export interface Wer { name: string; id: string | null; claude: boolean }

export async function laufAnlegen(tx: Db, k: Konfig, a: { ausfuehrung: string; bezeichnung: string | null; positionen: NeuPosition[] }, wer: Wer): Promise<{ id: number; status: Status; text: string }> {
  if (!a.positionen.length) throw new BusinessError('Bitte mindestens eine Position wählen.');
  const b = await belegt(tx);
  for (const p of a.positionen) {
    if (p.quelle !== 'FREI' && b.has(`${p.quelle}:${p.ref}`)) throw new BusinessError(`„${p.zweck}“ steht bereits in einem anderen Zahlungslauf.`);
    if (!ibanGueltig(p.iban)) throw new BusinessError(`Für ${p.empfaenger} fehlt eine gültige IBAN.`);
    if (!(p.betrag > 0)) throw new BusinessError(`Der Betrag für ${p.empfaenger} muss größer 0 sein.`);
  }
  const f = freigabePruefen(k, a.positionen, wer.claude);
  const status: Status = f.lauf ? 'FREIGABE_OFFEN' : 'FREIGEGEBEN';
  const summe = runden(a.positionen.reduce((s, p) => s + p.betrag, 0));
  const [l] = await tx`insert into tco.zahlungslaeufe (status, ausfuehrung_am, bezeichnung, summe, freigabe_noetig, freigabe_grund, erstellt_von, erstellt_von_id, erstellt_ueber)
                       values (${status}, ${a.ausfuehrung}, ${a.bezeichnung}, ${summe}, ${f.lauf}, ${f.grund}, ${wer.name}, ${wer.id}, ${wer.claude ? 'CLAUDE' : 'PORTAL'}) returning id`;
  let frei = 0;
  for (const [i, p] of a.positionen.entries()) {
    const ref = p.quelle === 'FREI' ? `${l.id}-${++frei}` : p.ref;
    await tx`insert into tco.zahlungslauf_positionen (lauf_id, quelle, quelle_ref, adrnr, empfaenger, iban, bic, betrag, zweck, verguetungsart, freigabe_noetig, hinweis)
             values (${l.id}, ${p.quelle}, ${ref}, ${p.adrnr}, ${p.empfaenger}, ${normalisieren(p.iban)}, ${p.bic ? normalisieren(p.bic) : null}, ${runden(p.betrag)},
                     ${p.zweck}, ${p.verguetungsart}, ${f.je[i]}, ${p.hinweis})`;
  }
  return {
    id: l.id, status,
    text: `Zahlungslauf ${l.id} angelegt (${a.positionen.length} Positionen, ${euro(summe)}). ${f.lauf ? f.grund ?? 'Freigabe nötig.' : 'Keine Freigabe nötig – die Datei kann erzeugt werden.'}`,
  };
}

export async function laufLesen(db: Db, id: number) {
  const [l] = await db`select id, status, to_char(ausfuehrung_am, 'YYYY-MM-DD') as ausfuehrung_am, bezeichnung, summe::float8 as summe, freigabe_noetig, freigabe_grund,
                              erstellt_von, erstellt_von_id::text as erstellt_von_id, erstellt_ueber, to_char(erstellt_am, 'YYYY-MM-DD HH24:MI') as erstellt_am,
                              freigegeben_von, to_char(freigegeben_am, 'YYYY-MM-DD HH24:MI') as freigegeben_am, exportiert_von, to_char(exportiert_am, 'YYYY-MM-DD HH24:MI') as exportiert_am,
                              ausgefuehrt_von, to_char(ausgefuehrt_am, 'YYYY-MM-DD HH24:MI') as ausgefuehrt_am, storniert_von, to_char(storniert_am, 'YYYY-MM-DD HH24:MI') as storniert_am, storno_grund,
                              xml is not null as hat_datei
                         from tco.zahlungslaeufe where id = ${id}`;
  if (!l) throw new BusinessError(`Zahlungslauf ${id} nicht gefunden.`, 404);
  const pos = await db`select id, quelle, quelle_ref, adrnr, empfaenger, iban, bic, betrag::float8 as betrag, zweck, verguetungsart, freigabe_noetig, hinweis
                         from tco.zahlungslauf_positionen where lauf_id = ${id} order by id`;
  return { ...l, positionen: pos };
}

export async function laeufeLesen(db: Db) {
  return db`select l.id, l.status, to_char(l.ausfuehrung_am, 'YYYY-MM-DD') as ausfuehrung_am, l.bezeichnung, l.summe::float8 as summe, l.freigabe_noetig,
                   l.erstellt_von, l.erstellt_ueber, to_char(l.erstellt_am, 'YYYY-MM-DD HH24:MI') as erstellt_am, l.freigegeben_von,
                   (select count(*)::int from tco.zahlungslauf_positionen p where p.lauf_id = l.id) as anzahl
              from tco.zahlungslaeufe l order by l.id desc limit 200`;
}

/** Status prüfen und sperren */
async function laufSperren(tx: Db, id: number) {
  const [l] = await tx`select id, status, erstellt_von_id::text as erstellt_von_id, erstellt_ueber, freigabe_noetig from tco.zahlungslaeufe where id = ${id} for update`;
  if (!l) throw new BusinessError(`Zahlungslauf ${id} nicht gefunden.`, 404);
  return l as { id: number; status: Status; erstellt_von_id: string | null; erstellt_ueber: 'PORTAL' | 'CLAUDE'; freigabe_noetig: boolean };
}

const nurMensch = (wer: Wer, was: string) => {
  if (wer.claude) throw new BusinessError(`${was} kann nur ein Mensch mit eigener Anmeldung – nicht über einen API-Schlüssel (Claude).`, 403);
};

export async function laufFreigeben(tx: Db, id: number, wer: Wer): Promise<string> {
  nurMensch(wer, 'Einen Zahlungslauf freigeben');
  const l = await laufSperren(tx, id);
  if (l.status !== 'FREIGABE_OFFEN') throw new BusinessError('Der Zahlungslauf wartet nicht auf eine Freigabe.');
  if (l.erstellt_von_id && wer.id && l.erstellt_von_id === wer.id) {
    throw new BusinessError('Vier-Augen-Prinzip: Den Lauf muss ein anderes Vorstandsmitglied freigeben als das, das ihn angelegt hat.', 403);
  }
  await tx`update tco.zahlungslaeufe set status = 'FREIGEGEBEN', freigegeben_von = ${wer.name}, freigegeben_von_id = ${wer.id}, freigegeben_am = now() where id = ${id}`;
  return `Zahlungslauf ${id} freigegeben.`;
}

export async function laufDatei(tx: Db, id: number, auftraggeber: { name: string; iban: string; bic: string | null }, jetzt: { heute: string; zeit: string }, wer: Wer)
  : Promise<{ xml: string | null; meldungen: Meldung[] }> {
  nurMensch(wer, 'Die Überweisungsdatei erzeugen');
  const l = await laufSperren(tx, id);
  if (l.status === 'FREIGABE_OFFEN') throw new BusinessError('Der Zahlungslauf ist noch nicht freigegeben.');
  if (l.status === 'STORNIERT') throw new BusinessError('Der Zahlungslauf ist storniert.');
  const [alt] = await tx`select xml, to_char(ausfuehrung_am, 'YYYY-MM-DD') as ausf from tco.zahlungslaeufe where id = ${id}`;
  if (l.status !== 'FREIGEGEBEN' && alt?.xml) return { xml: alt.xml as string, meldungen: [] };
  const pos = await tx`select id, empfaenger, iban, bic, betrag::float8 as betrag, zweck from tco.zahlungslauf_positionen where lauf_id = ${id} order by id`;
  const r = pain001({
    auftraggeber, ausfuehrung: alt.ausf as string, heute: jetzt.heute, zeit: jetzt.zeit, nachrichtenId: `TCOZL${id}T${jetzt.heute.replace(/-/g, '')}${jetzt.zeit.replace(/:/g, '')}`,
    posten: pos.map((p) => ({ empfaengerNr: String(p.id), name: p.empfaenger, iban: p.iban, bic: p.bic, betrag: Number(p.betrag), zweck: p.zweck, endToEndId: `TCOZL${id}-${p.id}` })),
  });
  if (!r.xml) return { xml: null, meldungen: r.meldungen };
  await tx`update tco.zahlungslaeufe set status = 'EXPORTIERT', xml = ${r.xml}, exportiert_von = ${wer.name}, exportiert_am = now() where id = ${id}`;
  return { xml: r.xml, meldungen: r.meldungen };
}

export async function laufStornieren(tx: Db, id: number, grund: string, wer: Wer): Promise<string> {
  const l = await laufSperren(tx, id);
  if (l.status === 'AUSGEFUEHRT') throw new BusinessError('Der Zahlungslauf ist bereits ausgeführt und kann nicht mehr storniert werden.');
  if (l.status === 'STORNIERT') throw new BusinessError('Der Zahlungslauf ist bereits storniert.');
  if (l.status === 'EXPORTIERT') nurMensch(wer, 'Einen Lauf mit erzeugter Datei stornieren');
  await tx`update tco.zahlungslaeufe set status = 'STORNIERT', storniert_von = ${wer.name}, storniert_am = now(), storno_grund = ${grund} where id = ${id}`;
  return `Zahlungslauf ${id} storniert – die Positionen sind wieder offen.${l.status === 'EXPORTIERT' ? ' Wurde die Datei schon im Online-Banking hochgeladen, dort bitte ebenfalls löschen.' : ''}`;
}

/** Lauf als ausgeführt kennzeichnen; die Quellen kennzeichnet der Aufrufer (Paperless) je Position */
export async function laufAusgefuehrt(tx: Db, id: number, wer: Wer): Promise<{ ausfuehrung: string; positionen: { id: number; quelle: Quelle; quelle_ref: string; betrag: number }[] }> {
  nurMensch(wer, 'Einen Zahlungslauf als ausgeführt kennzeichnen');
  const l = await laufSperren(tx, id);
  if (l.status !== 'EXPORTIERT') throw new BusinessError('Erst die Datei erzeugen und im Online-Banking hochladen, dann als ausgeführt kennzeichnen.');
  await tx`update tco.zahlungslaeufe set status = 'AUSGEFUEHRT', ausgefuehrt_von = ${wer.name}, ausgefuehrt_am = now() where id = ${id}`;
  const [d] = await tx`select to_char(ausfuehrung_am, 'YYYY-MM-DD') as d from tco.zahlungslaeufe where id = ${id}`;
  const pos = await tx`select id, quelle, quelle_ref, betrag::float8 as betrag from tco.zahlungslauf_positionen where lauf_id = ${id} order by id`;
  return { ausfuehrung: d.d as string, positionen: pos.map((p) => ({ id: p.id, quelle: p.quelle, quelle_ref: p.quelle_ref, betrag: Number(p.betrag) })) };
}
