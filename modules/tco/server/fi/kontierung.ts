/**
 * FI-Belege: Kontierung einer gebuchten Buchung ändern (Torsten, 27.12.2026; Anlass: Beleg 0000035228 aus der SAP-Übernahme,
 * auf dessen Gegenseite 87,52 € fehlen). Geändert werden nur die Gegenzeilen – Konto, Betrag und Text, weitere Positionen,
 * Entfernen. Die Zeile auf dem Geldkonto (Betrag, Datum, Belegnummer) bleibt, damit Kontostand, Kontoauszug, Belege, Notizen
 * und Projekt an derselben Buchung hängen bleiben.
 *
 * Enge Ausnahme von „FI-Belege sind unveränderlich“ (Trigger tco.fibuchungen_schutz, Migration 279): nur für diese eine Buchung
 * und nur in dieser Transaktion. Der Änderungsbeleg bleibt an (alt und neu in der Änderungshistorie), der Periodenschutz auch.
 * Gespeichert wird nur, wenn Soll und Haben danach gleich sind.
 */
import { createHash } from 'node:crypto';
import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { runden } from '../format.js';
import { notizAnlegen, sollGleichHaben, TEXT_MAX } from './buchen.js';
import { istGeldkonto, kontenLesen } from './daten.js';
import { periodenPruefen } from './perioden.js';

/** Gegenposition; betrag als Anteil an der Zahlung: positiv = läuft mit der Buchung, negativ = dagegen (z. B. Gebühr bei einem Eingang) */
export interface KontierungPosition { konto: string; posnr: number; betrag: number; text: string; /** Grund, warum die Zeile fest ist */ fest: string | null }
export interface KontierungEingabe {
  /** bestehende Zeile (Konto und Position), null = neue Position */
  zeile: { konto: string; posnr: number } | null;
  gkonto: string; betrag: number; text?: string | null;
}

const euro = (v: number) => `${Math.abs(v).toFixed(2).replace('.', ',')} €`;
const schluessel = (z: { konto: string; posnr: number }) => `${z.konto}|${z.posnr}`;

/** Zeilen der Buchung und warum sich die Kontierung ggf. nicht ändern lässt */
async function lesen(db: Db, internenr: string, sperren: boolean) {
  const rows = await db`
    select b.*, b.datum::text as tag, coalesce(b.soll, 0)::float8 as s, coalesce(b.haben, 0)::float8 as h, k.kennzahl, coalesce(k.name, '') as konto_name
      from tco.fibuchungen b left join tco.fikonten k on k.konto = b.konto
     where b.internenr = ${internenr} order by b.konto, b.posnr ${sperren ? db`for update of b` : db``}`;
  if (!rows.length) throw new BusinessError(`Buchung ${internenr} nicht gefunden`, 404);
  const geld = rows.filter((r) => istGeldkonto(r.kennzahl));
  const kopf = geld[0] ?? rows[0];
  // Eine SumUp-Auszahlung allein sperrt nicht (28.12.2026): Sie hängt am Betrag auf dem Bankkonto, nicht an der Aufteilung. Stecken
  // Online-Zahlungen darin, hängen Rechnungen und Vormerkungen an den Zeilen – die bleiben gesperrt.
  const [v] = await db`
    select exists (select 1 from tco.fibuchungen where storno_zu = ${internenr}) as storniert,
           exists (select 1 from tco.soll_pos where internenr = ${internenr}) as soll,
           exists (select 1 from tco.soll_pos where rueck_internenr = ${internenr}) as rueck,
           exists (select 1 from tco.fibuchungen where internenr = ${internenr} and oz_id is not null)
             or exists (select 1 from tco.oz_vormerkung where internenr = ${internenr})
             or exists (select 1 from tco.oz_zahlungen where internenr = ${internenr}) as online`;
  const zuwendung = new Map((await db`select konto, posnr, zbnr from tco.zuw_pos where internenr = ${internenr} and aktiv`)
    .map((z) => [schluessel(z as never), z.zbnr as string]));
  const gesperrt = v.storniert ? 'Die Buchung ist storniert.'
    : rows.some((r) => r.storno_zu) ? 'Die Buchung ist selbst ein Storno.'
      : geld.length > 1 ? 'Die Buchung ist eine Umbuchung zwischen Geldkonten. Bitte storniere sie und buche sie neu.'
        : !geld.length ? 'Die Buchung hat keine Zeile auf einem Geldkonto (Bank, Kasse, Kredit).'
          : v.soll ? 'Die Buchung ist die Sammelgutschrift einer Sollstellung. Ihre Aufteilung kommt aus dem Lauf.'
            : v.rueck ? 'Die Buchung ist eine Rücklastschrift. Ihre Aufteilung kommt aus dem Lauf.'
              : v.online ? 'Die Buchung enthält Online-Zahlungen. Ihre Aufteilung kommt von dort.' : null;
  const richtung = kopf.s - kopf.h < 0 ? -1 : 1;
  const gegen = rows.filter((r) => r !== kopf);
  const positionen: KontierungPosition[] = gegen.map((r) => ({
    konto: r.konto as string, posnr: Number(r.posnr), betrag: runden((r.h - r.s) * richtung), text: (r.text as string | null) ?? '',
    fest: r.rgnr_txt?.trim() ? `Hallenrechnung ${r.rgnr_txt.trim()}` : zuwendung.has(schluessel(r as never)) ? `Zuwendungsbestätigung ${zuwendung.get(schluessel(r as never))}` : null,
  }));
  // Stand der Zeilen: Hat inzwischen jemand anderes geändert, wird nicht überschrieben
  const stand = createHash('sha256').update(JSON.stringify(rows.map((r) => [r.konto, r.posnr, r.s, r.h, r.text, r.rgnr_txt]))).digest('hex').slice(0, 16);
  return { rows, kopf, gegen, positionen, gesperrt, richtung, stand };
}

export async function kontierungLesen(db: Db, internenr: string) {
  const { kopf, positionen, gesperrt, richtung, stand } = await lesen(db, internenr, false);
  const jahr = Number(kopf.jahr ?? String(kopf.tag).slice(0, 4));
  const [zu] = await db`select 1 from tco.fiperioden where jahr = ${jahr} and monat = ${kopf.monat ?? Number(String(kopf.tag).slice(5, 7))}`;
  const betrag = runden((kopf.s - kopf.h) * richtung);
  const belege = await db`select distinct ltrim(doknr, '0') as d from tco.fipapermap where internenr = ${internenr} order by 1`;
  return {
    internenr, datum: kopf.tag as string, text: (kopf.text as string | null) ?? '', belnr: ((kopf.belnr as string | null) ?? '').split(',')[0],
    konto: kopf.konto as string, konto_name: kopf.konto_name as string, eingang: richtung > 0,
    /** Betrag auf dem Geldkonto, immer positiv */ betrag, positionen,
    rest: runden(betrag - positionen.reduce((s, p) => s + p.betrag, 0)),
    gesperrt: gesperrt ?? (zu ? 'Die Periode ist abgeschlossen.' : null), stand,
    belege: belege.map((b) => Number(b.d)).filter(Boolean),
    // Geldkonten sind als Gegenkonto nicht möglich: das wäre eine Umbuchung und änderte einen zweiten Kontostand
    konten: (await kontenLesen(db, jahr)).filter((k) => !istGeldkonto(k.kennzahl)),
  };
}

/** Gegenzeilen einer Buchung neu fassen; alles oder nichts */
export async function kontierungAendern(tx: Db, e: { internenr: string; stand: string; grund: string; positionen: KontierungEingabe[] }, benutzer: string) {
  await tx`select pg_advisory_xact_lock(hashtext('tco.fibuchungen'))`;
  const grund = e.grund.trim();
  if (!grund) throw new BusinessError('Bitte einen Grund angeben.');
  const { kopf, gegen, positionen: alt, gesperrt, richtung, stand } = await lesen(tx, e.internenr, true);
  if (gesperrt) throw new BusinessError(gesperrt);
  if (stand !== e.stand) throw new BusinessError('Die Buchung wurde inzwischen geändert. Bitte öffne „Kontierung ändern“ erneut.', 409);
  const datum = kopf.tag as string;
  const jahr = Number(kopf.jahr ?? datum.slice(0, 4));
  await periodenPruefen(tx, [`${jahr}-${String(kopf.monat ?? Number(datum.slice(5, 7))).padStart(2, '0')}`], 'ändern');

  const zeilen = new Map(gegen.map((r) => [schluessel(r as never), r]));
  const fest = alt.filter((p) => p.fest);
  const festeKeys = new Set(fest.map(schluessel));
  const fehler: string[] = [];
  const genutzt = new Set<string>();
  e.positionen.forEach((p, i) => {
    const wo = `Position ${i + 1}`;
    if (!p.gkonto) fehler.push(`${wo}: Gegenkonto fehlt`);
    if (!runden(p.betrag)) fehler.push(`${wo}: Betrag fehlt`);
    if (!p.zeile) return;
    const k = schluessel(p.zeile);
    if (!zeilen.has(k) || genutzt.has(k)) fehler.push(`${wo}: Zeile ${p.zeile.konto}/${p.zeile.posnr} gibt es nicht oder doppelt`);
    if (festeKeys.has(k)) fehler.push(`${wo}: Die Zeile ist fest (${fest.find((f) => schluessel(f) === k)!.fest})`);
    genutzt.add(k);
  });
  if (!e.positionen.length && !fest.length) fehler.push('Mindestens ein Gegenkonto ist nötig');
  if (fehler.length) throw new BusinessError(`Bitte prüfen:\n${fehler.join('\n')}`);

  const betrag = runden((kopf.s - kopf.h) * richtung);
  const rest = runden(betrag - [...fest, ...e.positionen].reduce((s, p) => s + runden(p.betrag), 0));
  if (rest) throw new BusinessError(`Soll und Haben sind nicht gleich: ${euro(rest)} ${rest > 0 ? 'sind noch offen' : 'sind zu viel verteilt'}. Es wurde nichts geändert.`);

  // Konten wie beim Buchen: im Kontenstamm und im Jahr in Verwendung (bleibt ein Konto der Buchung unverändert, zählt sein heutiger Stand nicht)
  const neu = [...new Set(e.positionen.map((p) => p.gkonto).filter((k) => !gegen.some((r) => r.konto === k)))];
  if (neu.length) {
    const stamm = new Map((await kontenLesen(tx, jahr)).map((k) => [k.konto, k]));
    const fehlt = neu.filter((k) => !stamm.has(k));
    if (fehlt.length) throw new BusinessError(`Konto nicht im Kontenstamm: ${fehlt.join(', ')}`);
    const geld = neu.filter((k) => istGeldkonto(stamm.get(k)!.kennzahl));
    if (geld.length) throw new BusinessError(`Konto ${geld.join(', ')} ist ein Geldkonto. Für eine Umbuchung bitte stornieren und neu buchen.`);
    const aus = neu.filter((k) => !stamm.get(k)!.aktiv);
    if (aus.length) throw new BusinessError(`Konto im Kontenstamm für ${jahr} nicht in Verwendung: ${aus.join(', ')}. Bitte wähle ein anderes Konto oder gib die Verwendung unter Einstellungen → Kontenstamm frei.`);
  }

  const seiten = (b: number) => {
    const v = runden(b * richtung);
    return { betrag: Math.abs(v), soll: v < 0 ? -v : 0, haben: v > 0 ? v : 0 };
  };
  const posnr = new Map<string, number>();
  for (const r of gegen) posnr.set(r.konto, Math.max(posnr.get(r.konto) ?? -1, Number(r.posnr)));
  let geaendert = 0;
  const loeschen = new Set([...zeilen.keys()].filter((k) => !festeKeys.has(k)));
  const einfuegen: Record<string, unknown>[] = [];
  await tx`select set_config('app.fi_kontierung', ${e.internenr}, true)`;
  for (const p of e.positionen) {
    const r = p.zeile ? zeilen.get(schluessel(p.zeile)) : undefined;
    const text = ((p.text ?? '').trim() || String(r?.text ?? kopf.text ?? '')).slice(0, TEXT_MAX);
    const s = seiten(p.betrag);
    if (r && r.konto === p.gkonto) {
      loeschen.delete(schluessel(r as never));
      if (r.s === s.soll && r.h === s.haben && (r.text ?? '') === text) continue;
      await tx`update tco.fibuchungen set betrag = ${s.betrag}, soll = ${s.soll}, haben = ${s.haben}, text = ${text}
                where internenr = ${e.internenr} and konto = ${r.konto} and posnr = ${r.posnr}`;
      geaendert++;
      continue;
    }
    const n = (posnr.get(p.gkonto) ?? -1) + 1;
    posnr.set(p.gkonto, n);
    einfuegen.push({
      internenr: e.internenr, konto: p.gkonto, posnr: n, jahr: kopf.jahr, monat: kopf.monat, datum: kopf.datum, text, ...s, belnr: kopf.belnr,
      gkonto: kopf.konto, erfasst_von: benutzer, projekt: r?.projekt ?? kopf.projekt ?? null,
    });
  }
  for (const k of loeschen) {
    const r = zeilen.get(k)!;
    // Angaben zur Spende (Spender, Ausschluss) hängen an der Zeile und verfallen mit ihr
    await tx`delete from tco.zuw_merkmal where internenr = ${e.internenr} and konto = ${r.konto} and posnr = ${r.posnr}`;
    await tx`delete from tco.fibuchungen where internenr = ${e.internenr} and konto = ${r.konto} and posnr = ${r.posnr}`;
  }
  if (einfuegen.length) {
    await tx`insert into tco.fibuchungen ${tx(einfuegen as never, 'internenr', 'konto', 'posnr', 'jahr', 'monat', 'datum', 'text', 'betrag', 'soll', 'haben', 'belnr', 'gkonto', 'erfasst_von', 'projekt')}`;
  }
  if (!geaendert && !loeschen.size && !einfuegen.length) throw new BusinessError('Es wurde nichts geändert.');

  // Verweis des Geldkontos auf sein Gegenkonto nur nachziehen, wenn es das bisherige in der Buchung nicht mehr gibt
  const jetzt = await tx`select konto, posnr, coalesce(betrag, 0)::float8 as betrag, coalesce(soll, 0)::float8 as soll, coalesce(haben, 0)::float8 as haben
                           from tco.fibuchungen where internenr = ${e.internenr}`;
  const gegenJetzt = jetzt.filter((r) => r.konto !== kopf.konto);
  if (!gegenJetzt.some((r) => r.konto === kopf.gkonto)) {
    const haupt = [...gegenJetzt].sort((a, b) => b.betrag - a.betrag)[0];
    await tx`update tco.fibuchungen set gkonto = ${haupt.konto} where internenr = ${e.internenr} and konto = ${kopf.konto} and posnr = ${kopf.posnr}`;
  }
  await tx`select set_config('app.fi_kontierung', '', true)`;
  // letzte Prüfung am gespeicherten Stand – dieselbe wie beim Buchen
  sollGleichHaben(jetzt as unknown as { soll: number; haben: number }[], `Buchung ${e.internenr}`);
  await notizAnlegen(tx, e.internenr, `Kontierung geändert: ${grund}`, benutzer);
  return { text: `Kontierung von Buchung ${e.internenr} geändert: ${gegenJetzt.length === 1 ? '1 Gegenposition' : `${gegenJetzt.length} Gegenpositionen`}, Soll = Haben.` };
}
