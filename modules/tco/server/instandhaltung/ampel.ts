/**
 * Platzampel, Zustandsmeldung, Sperre bis „geplant bis“ und Wiedereinplanen abgesagter Termine (Issue #805).
 *
 * - Ampel je Platz: abgeleitet aus den offenen Meldungen der Instandhaltung an Orten mit Platz. Rot = Sicherheitsrisiko,
 *   unbespielbar oder durch eine Meldung gesperrt; Gelb = eingeschränkt nutzbar; sonst Grün. Abgelaufene
 *   Zustandsmeldungen zählen nicht mehr (der Job schließt sie).
 * - Zustandsmeldung: Meldungsart ZUSTAND (Nässe, Frost …) ohne Foto und Zuständigkeit, je Platz eine Meldung, Pflichtdatum
 *   „geplant bis“.
 * - Sperre: Wer Schadensmeldungen bearbeiten darf (Platzwart), sperrt sofort; sonst entsteht ein Sperrvorschlag, den der
 *   Vorstand (dasselbe Recht) annimmt oder ablehnt. Die Sperre läuft bis „geplant bis“ (ohne Datum bis auf Weiteres) und
 *   folgt dem Datum, wenn es sich ändert. Alle Termine auf dem Platz in dieser Zeit werden abgesagt – Buchungen, Abo-Termine
 *   und Termine fester Belegungen (Training, Medenspiel) – und mit der Meldung festgehalten (tco.platz_absage).
 * - Wiedereinplanen: Endet die Sperre früher, lassen sich abgesagte, noch kommende Termine wieder anbieten. Die Zeit ist dann
 *   für den Buchenden reserviert, bis er annimmt oder ablehnt; das Angebot gilt n Stunden, höchstens bis m Stunden vor Beginn.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { addTage, dat, heute } from '../format.js';
import { festeAbsagen, festeSpeichern, festeLoeschen } from '../platz/belegungen.js';
import { belegungLesen, geschlossen, jetzt, plaetzeLesen, verwaltungStornieren } from '../platz/logik.js';
import { minuten } from '../halle/preis.js';
import { einstellungenLesen, kopfLesen, protokoll, type Ich } from './logik.js';
import { AUSWIRKUNG, STATUS_OFFEN, kurz, type Auswirkung } from './regeln.js';

export type Farbe = 'GRUEN' | 'GELB' | 'ROT';

/** Ampelfarbe aus den offenen Meldungen eines Platzes */
export function farbeAus(meldungen: { auswirkung: string; gesperrt: boolean }[]): Farbe {
  if (meldungen.some((m) => m.gesperrt || m.auswirkung === 'SICHERHEIT' || m.auswirkung === 'UNBESPIELBAR')) return 'ROT';
  if (meldungen.some((m) => m.auswirkung === 'EINGESCHRAENKT')) return 'GELB';
  return 'GRUEN';
}

/** Ende des Angebots (ms): n Stunden ab jetzt, höchstens bis m Stunden vor Beginn; null = zu kurzfristig */
export function angebotsFrist(beginnMs: number, jetztMs: number, stunden: number, vorlaufStd: number): number | null {
  const spaetestens = beginnMs - vorlaufStd * 3_600_000;
  if (spaetestens <= jetztMs) return null;
  return Math.min(jetztMs + stunden * 3_600_000, spaetestens);
}

const SPERRE_TAGE = 365;
const hhmm = (min: number) => (min >= 1440 ? '24:00' : `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`);

// ---------------------------------------------------------------- Ampel

export interface AmpelPlatz {
  platzId: number; platz: string; art: string; farbe: Farbe; grund: string | null; bis: string | null;
  meldungId: number | null; nummer: string | null; gesperrt: boolean; vorschlag: boolean; zustand: boolean;
  /** heute nicht geöffnet: Begründung aus der Verfügbarkeit des Platzes (z. B. „buchbar ab 01.04.2027“), sonst null */
  geschlossen: string | null;
}

export async function ampelLesen(db: Db): Promise<AmpelPlatz[]> {
  const h = heute();
  const plaetze = await plaetzeLesen(db, true);
  const rows = await db`
    select m.id, m.nummer, m.art, m.auswirkung, m.beschreibung, m.geplant_bis::text as geplant_bis, a.platz_id,
           (s.id is not null and s.datum_von <= ${h} and s.datum_bis >= ${h}) as gesperrt,
           exists (select 1 from tco.platz_sperrvorschlag v where v.meldung_id = m.id and v.status = 'OFFEN') as vorschlag
      from tco.ih_meldung m
      join tco.ih_anlage a on a.id = m.anlage_id and a.platz_id is not null
      left join tco.platzbelegungen s on s.id = m.sperre_id
     where m.status = any(${STATUS_OFFEN}) and m.auswirkung <> 'OPTISCH'
       and not (m.art = 'ZUSTAND' and m.geplant_bis < ${h})
     order by m.eingang desc`;
  const rang = (r: Record<string, unknown>) => (r.gesperrt ? 0 : r.auswirkung === 'SICHERHEIT' ? 1 : r.auswirkung === 'UNBESPIELBAR' ? 2 : 3);
  return plaetze.map((p) => {
    const ms = rows.filter((r) => r.platz_id === p.id);
    const top = [...ms].sort((a, b) => rang(a) - rang(b))[0];
    return {
      platzId: p.id, platz: p.name, art: p.art, farbe: farbeAus(ms as never), grund: top ? kurz(String(top.beschreibung), 160) : null,
      bis: top?.geplant_bis ?? null, meldungId: top?.id ?? null, nummer: top?.nummer ?? null,
      gesperrt: ms.some((m) => m.gesperrt), vorschlag: ms.some((m) => m.vorschlag), zustand: top?.art === 'ZUSTAND',
      // heute nicht geöffnet (Verfügbarkeit der Platzverwaltung: Gültigkeit, Wochentage) – Platz buchen und Kachel lassen ihn weg
      geschlossen: geschlossen(p, h),
    };
  });
}

// ---------------------------------------------------------------- Sperre

export interface SperrErgebnis { text: string; storniert: { bid: string; datum: string }[]; fest: string[] }

/** alle Termine auf dem Platz im Zeitraum absagen (ab jetzt) und mit der Meldung festhalten */
async function termineAbsagen(tx: Db, m: Record<string, unknown>, von: string, bis: string, ich: Ich): Promise<Omit<SperrErgebnis, 'text'>> {
  const platz = (await plaetzeLesen(tx)).find((p) => p.id === m.platz_id);
  if (!platz) return { storniert: [], fest: [] };
  const j = jetzt();
  const grund = `Platzsperre ${m.nummer}: ${kurz(String(m.beschreibung), 120)}`;
  const storniert: SperrErgebnis['storniert'] = [];
  const fest: string[] = [];
  for (const b of await belegungLesen(tx, [platz], von, bis)) {
    if (b.reserviert) continue;
    if (b.datum === j.datum && b.von <= j.min) continue;           // läuft schon bzw. vorbei
    if (b.fest) {
      if (b.fest.art === 'SPERRE') continue;
      await festeAbsagen(tx, b.fest.id, platz.id, b.datum, { grund, wer: ich.name });
      await tx`insert into tco.platz_absage (meldung_id, platz_id, datum, zeit_von, zeit_bis, art, beleg_id, bezeichnung, von)
               values (${m.id}, ${platz.id}, ${b.datum}, ${hhmm(b.von)}, ${hhmm(b.bis)}, 'FEST', ${b.fest.id}, ${b.fest.bezeichnung}, ${ich.name})`;
      fest.push(`${b.fest.bezeichnung} ${dat(b.datum)} ${hhmm(b.von)}–${hhmm(b.bis)}`);
      continue;
    }
    if (!b.bid) continue;
    await verwaltungStornieren(tx, b.bid, b.datum, grund);
    await tx`insert into tco.platz_absage (meldung_id, platz_id, datum, zeit_von, zeit_bis, art, bid, status_alt, bezeichnung, benutzer_id, von)
             values (${m.id}, ${platz.id}, ${b.datum}, ${hhmm(b.von)}, ${hhmm(b.bis)}, ${b.status === '3' ? 'ABO' : 'EINZEL'}, ${b.bid},
                     ${b.status}, ${b.kunde || 'Buchung'}, ${b.benutzer_id}, ${ich.name})`;
    storniert.push({ bid: b.bid, datum: b.datum });
  }
  return { storniert, fest };
}

const anzahlText = (e: Omit<SperrErgebnis, 'text'>) => {
  const n = e.storniert.length + e.fest.length;
  return n ? ` ${n} Termin${n === 1 ? '' : 'e'} abgesagt${e.fest.length ? ` (davon ${e.fest.length} Training/Medenspiel/Veranstaltung)` : ''}.` : ' Keine Termine betroffen.';
};

/** Platz sperren bis „geplant bis“ (ohne Datum bis auf Weiteres) und alle Termine darin absagen */
export async function sperren(tx: Db, id: number, ich: Ich): Promise<SperrErgebnis> {
  const m = await kopfLesen(tx, id);
  if (!m.platz_id) throw new BusinessError(`„${m.anlage}“ ist mit keinem Platz der Platzbuchung verknüpft (Instandhaltung → Stammdaten).`);
  if (m.sperre_id) throw new BusinessError(`${m.platz} ist für diese Meldung bereits gesperrt.`);
  if (!m.offen) throw new BusinessError('Die Meldung ist abgeschlossen – eine Sperre ist nicht mehr nötig.');
  const h = heute();
  const bis = m.geplant_bis && m.geplant_bis >= h ? m.geplant_bis as string : addTage(h, SPERRE_TAGE);
  const erg = await termineAbsagen(tx, m, h, bis, ich);
  const s = await festeSpeichern(tx, null, {
    bezeichnung: `${m.art === 'ZUSTAND' ? 'Unbespielbar' : `Schaden: ${m.kategorie}`}`.slice(0, 80), art: 'SPERRE', plaetze: [m.platz_id as number],
    wochentage: '1234567', datum_von: h, datum_bis: bis, zeit_von: '00:00', zeit_bis: '24:00', hinweis: `${m.nummer}: ${kurz(String(m.beschreibung), 200)}`, aktiv: true,
  });
  await tx`update tco.ih_meldung set sperre_id = ${s.id}, geaendert_am = now(), geaendert_von = ${ich.name} where id = ${id}`;
  await tx`update tco.platz_sperrvorschlag set status = 'ANGENOMMEN', entschieden_von = ${ich.name}, entschieden_am = now()
            where meldung_id = ${id} and status = 'OFFEN'`;
  const wann = m.geplant_bis && m.geplant_bis >= h ? `bis ${dat(bis)}` : 'bis auf Weiteres';
  await protokoll(tx, id, ich, 'SPERRE', `${m.platz} gesperrt (ab ${dat(h)} ${wann}).${anzahlText(erg)}`, { fuerMelder: true });
  return { text: `${m.platz} ist ab heute ${wann} gesperrt.${anzahlText(erg)}`, ...erg };
}

/** Sperre an „geplant bis“ anpassen: verlängert = weitere Termine absagen, verkürzt = früher frei */
export async function sperreAnpassen(tx: Db, id: number, ich: Ich): Promise<SperrErgebnis | null> {
  const m = await kopfLesen(tx, id);
  if (!m.sperre_id || !m.sperre_bis) return null;
  const h = heute();
  const neu = m.geplant_bis ? m.geplant_bis as string : addTage(h, SPERRE_TAGE);
  const alt = m.sperre_bis as string;
  if (neu === alt) return null;
  if (neu < h) return { text: await sperreAufheben(tx, id, ich), storniert: [], fest: [] };
  let erg: Omit<SperrErgebnis, 'text'> = { storniert: [], fest: [] };
  if (neu > alt) erg = await termineAbsagen(tx, m, addTage(alt, 1) > h ? addTage(alt, 1) : h, neu, ich);
  await tx`update tco.platzbelegungen set datum_bis = ${neu < String(m.sperre_von) ? m.sperre_von : neu} where id = ${m.sperre_id}`;
  const text = `Sperre von ${m.platz} angepasst: bis ${dat(neu)}${neu > alt ? `.${anzahlText(erg)}` : ' – abgesagte Termine danach lassen sich wieder anbieten.'}`;
  await protokoll(tx, id, ich, 'SPERRE', text, { fuerMelder: true });
  return { text, ...erg };
}

/** Sperre beenden: ab heute wieder buchbar (heute angelegte Sperre wird gelöscht) */
export async function sperreAufheben(tx: Db, id: number, ich: Ich): Promise<string> {
  const m = await kopfLesen(tx, id);
  if (!m.sperre_id) throw new BusinessError('Für diese Meldung ist kein Platz gesperrt.');
  const h = heute();
  if (!m.sperre_von || m.sperre_von >= h) await festeLoeschen(tx, m.sperre_id as number);
  else await tx`update tco.platzbelegungen set datum_bis = ${addTage(h, -1)} where id = ${m.sperre_id}`;
  await tx`update tco.ih_meldung set sperre_id = null, geaendert_am = now(), geaendert_von = ${ich.name} where id = ${id}`;
  const [n] = await tx`select count(*)::int as n from tco.platz_absage where meldung_id = ${id} and status = 'ABGESAGT' and datum >= ${h}`;
  await protokoll(tx, id, ich, 'SPERRE_AUF', `Sperre von ${m.platz} aufgehoben – ab heute wieder buchbar`, { fuerMelder: true });
  return `${m.platz} ist ab heute wieder buchbar.${n.n ? ` ${n.n} abgesagte Termin${n.n === 1 ? '' : 'e'} lassen sich unter „Abgesagte Termine“ wieder anbieten.` : ''}`;
}

// ---------------------------------------------------------------- Sperrvorschlag

export async function vorschlagAnlegen(tx: Db, id: number, ich: Ich, grund: string | null): Promise<string> {
  const m = await kopfLesen(tx, id);
  if (!m.platz_id) throw new BusinessError(`„${m.anlage}“ ist mit keinem Platz verknüpft.`);
  if (m.sperre_id) throw new BusinessError(`${m.platz} ist bereits gesperrt.`);
  const [offen] = await tx`select 1 from tco.platz_sperrvorschlag where meldung_id = ${id} and status = 'OFFEN'`;
  if (offen) throw new BusinessError('Für diese Meldung ist bereits eine Sperre beantragt.');
  await tx`insert into tco.platz_sperrvorschlag (meldung_id, grund, von) values (${id}, ${grund?.trim() || null}, ${ich.name})`;
  await protokoll(tx, id, ich, 'SPERRE', `Sperre von ${m.platz} beim Vorstand beantragt${grund?.trim() ? `: ${grund.trim()}` : ''}`, { fuerMelder: true });
  return `Sperre von ${m.platz} beantragt – der Vorstand entscheidet.`;
}

/** Vorstand entscheidet: annehmen = sperren; ablehnen (Begründung Pflicht) – Ampel auf Gelb (eingeschränkt) oder Grün (erledigt) */
export async function vorschlagEntscheiden(tx: Db, id: number, ich: Ich, e: { annehmen: boolean; begruendung?: string | null; danach?: 'GELB' | 'GRUEN' }): Promise<SperrErgebnis> {
  const [v] = await tx`select id from tco.platz_sperrvorschlag where meldung_id = ${id} and status = 'OFFEN' for update`;
  if (!v) throw new BusinessError('Für diese Meldung liegt kein offener Sperrvorschlag vor.');
  if (e.annehmen) return sperren(tx, id, ich);
  if (!e.begruendung?.trim()) throw new BusinessError('Bitte begründen, warum der Platz nicht gesperrt wird.');
  await tx`update tco.platz_sperrvorschlag set status = 'ABGELEHNT', entschieden_von = ${ich.name}, entschieden_am = now(), begruendung = ${e.begruendung.trim()}
            where id = ${v.id}`;
  const m = await kopfLesen(tx, id);
  if (e.danach === 'GRUEN') {
    await tx`update tco.ih_meldung set status = 'ERLEDIGT', erledigung = ${e.begruendung.trim()}, status_am = now(), erledigt_am = now(), ende_ist = ${heute()},
                    geaendert_am = now(), geaendert_von = ${ich.name} where id = ${id}`;
  } else if (e.danach === 'GELB') {
    await tx`update tco.ih_meldung set auswirkung = 'EINGESCHRAENKT', geaendert_am = now(), geaendert_von = ${ich.name} where id = ${id}`;
  }
  const folge = e.danach === 'GRUEN' ? ' – Meldung erledigt, Ampel grün' : e.danach === 'GELB' ? ' – Ampel gelb (eingeschränkt nutzbar)' : '';
  await protokoll(tx, id, ich, 'SPERRE', `Sperrvorschlag abgelehnt: ${e.begruendung.trim()}${folge}`, { fuerMelder: true, ...(e.danach === 'GRUEN' ? { status: 'ERLEDIGT' as const } : {}) });
  return { text: `Sperre von ${m.platz} abgelehnt${folge}.`, storniert: [], fest: [] };
}

// ---------------------------------------------------------------- Zustandsmeldung

export interface ZustandEingabe { anlagen: number[]; auswirkung: 'UNBESPIELBAR' | 'EINGESCHRAENKT'; beschreibung: string; geplant_bis: string; sperren: boolean }

async function zustandKategorie(tx: Db): Promise<number> {
  const [k] = await tx`select id from tco.ih_kategorie where lower(bezeichnung) = 'platzzustand'`;
  if (k) return k.id;
  const [n] = await tx`insert into tco.ih_kategorie (bezeichnung, sort) values ('Platzzustand', 950) returning id`;
  return n.id;
}

/** je Platz eine Zustandsmeldung; unbespielbar: sofort sperren (darfSperren) bzw. Sperre beantragen */
export async function zustandMelden(tx: Db, e: ZustandEingabe, ich: Ich, darfSperren: boolean): Promise<SperrErgebnis & { ids: number[] }> {
  const anlagen = [...new Set(e.anlagen)];
  if (!anlagen.length) throw new BusinessError('Bitte mindestens einen Platz wählen.');
  if (!e.beschreibung.trim()) throw new BusinessError('Bitte kurz beschreiben, warum (z. B. „nass nach Regen“).');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.geplant_bis) || e.geplant_bis < heute()) throw new BusinessError('Bitte „geplant bis“ angeben (heute oder später).');
  const kat = await zustandKategorie(tx);
  const orte = await tx`select id, bezeichnung, platz_id from tco.ih_anlage where id = any(${anlagen}) and aktiv and platz_id is not null`;
  if (orte.length !== anlagen.length) throw new BusinessError('Zustandsmeldungen gibt es nur für Plätze der Platzbuchung.');
  const ids: number[] = [];
  const out: SperrErgebnis = { text: '', storniert: [], fest: [] };
  const texte: string[] = [];
  for (const o of orte) {
    const [r] = await tx`
      insert into tco.ih_meldung (nummer, art, anlage_id, kategorie_id, beschreibung, auswirkung, prioritaet, melder_id, melder_name, geplant_bis, status)
      values ('neu-' || gen_random_uuid()::text, 'ZUSTAND', ${o.id}, ${kat}, ${e.beschreibung.trim()}, ${e.auswirkung},
              ${e.auswirkung === 'UNBESPIELBAR' ? 'HOCH' : 'MITTEL'}, ${ich.id}, ${ich.name}, ${e.geplant_bis}, 'GESICHTET')
      returning id, extract(year from eingang at time zone 'Europe/Berlin')::int as jahr`;
    const nummer = `ZM-${r.jahr}-${String(r.id).padStart(4, '0')}`;
    await tx`update tco.ih_meldung set nummer = ${nummer} where id = ${r.id}`;
    await protokoll(tx, r.id, ich, 'ANGELEGT', `Zustand gemeldet: ${o.bezeichnung} – ${AUSWIRKUNG[e.auswirkung as Auswirkung]} bis ${dat(e.geplant_bis)}`, { status: 'GESICHTET', fuerMelder: true });
    ids.push(r.id);
    if (e.auswirkung !== 'UNBESPIELBAR') { texte.push(`${o.bezeichnung}: gelb bis ${dat(e.geplant_bis)}`); continue; }
    if (e.sperren && darfSperren) {
      const s = await sperren(tx, r.id, ich);
      out.storniert.push(...s.storniert); out.fest.push(...s.fest);
      texte.push(s.text);
    } else {
      texte.push(await vorschlagAnlegen(tx, r.id, ich, null));
    }
  }
  return { ...out, ids, text: `${ids.length === 1 ? 'Zustandsmeldung' : `${ids.length} Zustandsmeldungen`} angelegt. ${texte.join(' ')}` };
}

// ---------------------------------------------------------------- Abgesagte Termine und Wiedereinplanen

export interface Absage {
  id: number; platz_id: number; platz: string; datum: string; zeit_von: string; zeit_bis: string; art: 'EINZEL' | 'ABO' | 'FEST';
  bezeichnung: string; status: string; angebot_bis: string | null; entschieden_von: string | null;
  /** kann jetzt angeboten werden; sonst Grund in `hinweis` */
  moeglich: boolean; hinweis: string | null;
}

/** abgesagte Termine einer Meldung mit Stand, ob sie wieder angeboten werden können */
export async function absagenLesen(db: Db, meldungId: number): Promise<Absage[]> {
  const cfg = await einstellungenLesen(db);
  const rows = await db`
    select x.id, x.platz_id, p.name as platz, x.datum::text as datum, x.zeit_von, x.zeit_bis, x.art, x.bezeichnung, x.status,
           x.angebot_bis, x.entschieden_von,
           extract(epoch from ((x.datum + x.zeit_von::time) at time zone 'Europe/Berlin'))::float8 * 1000 as beginn,
           (s.id is not null and s.datum_von <= x.datum and s.datum_bis >= x.datum) as gesperrt
      from tco.platz_absage x
      join tco.plaetze p on p.id = x.platz_id
      left join tco.ih_meldung m on m.id = x.meldung_id
      left join tco.platzbelegungen s on s.id = m.sperre_id
     where x.meldung_id = ${meldungId}
     order by x.datum, x.zeit_von, p.name`;
  const out: Absage[] = [];
  const plaetze = await plaetzeLesen(db);
  for (const r of rows) {
    let hinweis: string | null = null;
    if (r.status === 'ABGESAGT') {
      if (angebotsFrist(Number(r.beginn), Date.now(), cfg.angebot_stunden, cfg.angebot_vorlauf) === null) hinweis = 'zu kurzfristig';
      else if (r.gesperrt) hinweis = 'Platz an diesem Tag noch gesperrt';
      else if (await belegt(db, plaetze.find((p) => p.id === r.platz_id)!, r.datum, r.zeit_von, r.zeit_bis)) hinweis = 'Zeit inzwischen anders belegt';
    }
    out.push({
      id: r.id, platz_id: r.platz_id, platz: r.platz, datum: r.datum, zeit_von: r.zeit_von, zeit_bis: r.zeit_bis, art: r.art, bezeichnung: r.bezeichnung,
      status: r.status, angebot_bis: r.angebot_bis ? new Date(r.angebot_bis).toISOString() : null, entschieden_von: r.entschieden_von,
      moeglich: r.status === 'ABGESAGT' && !hinweis, hinweis,
    });
  }
  return out;
}

async function belegt(db: Db, platz: Parameters<typeof belegungLesen>[1][number], datum: string, von: string, bis: string) {
  const v = minuten(von);
  const b = bis === '24:00' ? 1440 : minuten(bis);
  return (await belegungLesen(db, [platz], datum, datum)).some((x) => x.von < b && x.bis > v);
}

/** abgesagte Termine wieder anbieten: Zeit reservieren, Frist setzen; Ergebnis mit den Buchungen zum Benachrichtigen */
export async function anbieten(tx: Db, meldungId: number, ids: number[], ich: Ich): Promise<{ text: string; angeboten: { id: number; bid: string | null; benutzer_id: string | null; bezeichnung: string; datum: string; zeit_von: string; platz: string; bis: string }[] }> {
  const cfg = await einstellungenLesen(tx);
  const liste = (await absagenLesen(tx, meldungId)).filter((a) => ids.includes(a.id));
  if (!liste.length) throw new BusinessError('Bitte mindestens einen abgesagten Termin wählen.');
  const angeboten: Awaited<ReturnType<typeof anbieten>>['angeboten'] = [];
  const nicht: string[] = [];
  for (const a of liste) {
    if (!a.moeglich) { nicht.push(`${a.platz} ${dat(a.datum)} ${a.zeit_von}: ${a.hinweis ?? 'nicht möglich'}`); continue; }
    const [r] = await tx`
      select x.bid, x.benutzer_id::text as benutzer_id,
             extract(epoch from ((x.datum + x.zeit_von::time) at time zone 'Europe/Berlin'))::float8 * 1000 as beginn
        from tco.platz_absage x where x.id = ${a.id} for update`;
    const frist = angebotsFrist(Number(r.beginn), Date.now(), cfg.angebot_stunden, cfg.angebot_vorlauf)!;
    await tx`update tco.platz_absage set status = 'ANGEBOTEN', angebot_bis = ${new Date(frist)}, angeboten_von = ${ich.name} where id = ${a.id}`;
    angeboten.push({ id: a.id, bid: r.bid, benutzer_id: r.benutzer_id, bezeichnung: a.bezeichnung, datum: a.datum, zeit_von: a.zeit_von, platz: a.platz, bis: new Date(frist).toISOString() });
  }
  if (angeboten.length) {
    await protokoll(tx, meldungId, ich, 'SPERRE', `${angeboten.length} abgesagte Termin${angeboten.length === 1 ? '' : 'e'} wieder angeboten: `
      + angeboten.map((x) => `${x.platz} ${dat(x.datum)} ${x.zeit_von} (${x.bezeichnung})`).join(', '));
  }
  return {
    text: `${angeboten.length} Termin${angeboten.length === 1 ? '' : 'e'} angeboten – die Zeit ist reserviert, bis angenommen oder abgelehnt wird.`
      + (nicht.length ? `\nNicht angeboten: ${nicht.join('; ')}` : ''),
    angeboten,
  };
}

/** Antwort auf ein Angebot: annehmen = Termin gilt wieder wie vorher; ablehnen = bleibt abgesagt */
export async function antworten(tx: Db, absageId: number, ich: Ich, annehmen: boolean, darfVerwalten: boolean): Promise<string> {
  const [a] = await tx`select x.*, x.datum::text as datum, x.benutzer_id::text as benutzer, p.name as platz
                         from tco.platz_absage x join tco.plaetze p on p.id = x.platz_id where x.id = ${absageId} for update of x`;
  if (!a) throw new BusinessError('Angebot nicht gefunden.', 404);
  if (a.status !== 'ANGEBOTEN' || !a.angebot_bis || new Date(a.angebot_bis).getTime() <= Date.now()) throw new BusinessError('Das Angebot gilt nicht mehr.');
  const eigen = !!ich.id && a.benutzer === ich.id;
  if (!eigen && !darfVerwalten) throw new BusinessError('Nur der Buchende bzw. die Platzverwaltung kann das Angebot annehmen oder ablehnen.', 403);
  if (a.art === 'FEST' && !darfVerwalten) throw new BusinessError('Termine von Training und Medenspiel nimmt die Platzverwaltung an.', 403);
  const was = `${a.platz} am ${dat(a.datum)} ${a.zeit_von}–${a.zeit_bis} Uhr`;
  if (annehmen) {
    if (a.art === 'FEST') {
      await festeAbsagen(tx, a.beleg_id, a.platz_id, a.datum, { wer: ich.name, zuruecknehmen: true });
    } else {
      const r = await tx`update tco.bookings set status = ${a.status_alt ?? '1'}, storno_portal = null, storno_grund = null, geaendert = ${heute()}
                          where bid = ${a.bid} and datum = ${a.datum} and status = '2'`;
      if (!r.count) throw new BusinessError('Die Buchung lässt sich nicht wiederherstellen (inzwischen geändert).');
    }
  }
  await tx`update tco.platz_absage set status = ${annehmen ? 'ANGENOMMEN' : 'ABGELEHNT'}, entschieden_am = now(), entschieden_von = ${ich.name} where id = ${absageId}`;
  if (a.meldung_id) await protokoll(tx, a.meldung_id, ich, 'SPERRE', `Angebot ${annehmen ? 'angenommen' : 'abgelehnt'}: ${was} (${a.bezeichnung})`);
  return annehmen ? `${was} gilt wieder.` : `${was} bleibt abgesagt.`;
}

/** offene Angebote an einen Benutzer („Meine Buchungen“) */
export async function meineAngebote(db: Db, benutzerId: string) {
  return db`
    select x.id, p.name as platz, x.datum::text as datum, x.zeit_von, x.zeit_bis, x.angebot_bis, x.bezeichnung
      from tco.platz_absage x join tco.plaetze p on p.id = x.platz_id
     where x.status = 'ANGEBOTEN' and x.angebot_bis > now() and x.benutzer_id = ${benutzerId}
     order by x.datum, x.zeit_von`;
}

/** Job (stündlich, mit dem Lauf der Instandhaltung): abgelaufene Angebote verfallen, abgelaufene Zustandsmeldungen schließen */
export async function ampelLauf(tx: Db): Promise<{ verfallen: number; geschlossen: string[] }> {
  const v = await tx`update tco.platz_absage set status = 'VERFALLEN' where status = 'ANGEBOTEN' and angebot_bis <= now() returning meldung_id`;
  const sys: Ich = { id: null, name: 'system' };
  const h = heute();
  const ab = await tx`select id, nummer, geplant_bis::text as geplant_bis from tco.ih_meldung
                       where art = 'ZUSTAND' and status = any(${STATUS_OFFEN}) and geplant_bis < ${h}`;
  for (const m of ab) {
    await tx`update tco.ih_meldung set status = 'ERLEDIGT', erledigung = coalesce(erledigung, 'Zeitraum abgelaufen'), status_am = now(), erledigt_am = now(),
                    ende_ist = ${m.geplant_bis}, sperre_id = null, geaendert_am = now(), geaendert_von = 'system' where id = ${m.id}`;
    await protokoll(tx, m.id, sys, 'STATUS', `Zustand bis ${dat(m.geplant_bis)} – automatisch erledigt, Ampel wieder grün`, { status: 'ERLEDIGT', fuerMelder: true });
  }
  return { verfallen: v.length, geschlossen: ab.map((m) => String(m.nummer)) };
}
