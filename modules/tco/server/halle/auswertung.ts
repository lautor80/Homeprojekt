/**
 * Hallenauswertung (Stufe 2): liest Buchungen, feste Belegungen, Hallenplätze und Vormerkungen einer Saison und der Vorsaison
 * und rechnet mit auswertung-regeln.ts. Hallenbuchungen sind alle Buchungen, die nicht auf einem Freiplatz liegen (wie die
 * Belegungsquote in dashboard/kpi.ts). Betrag = Preis der Buchung, sonst die Preisteile (Job „Hallenstunden je Preisklasse“);
 * der Preis eines Abos gilt einmal für die Serie und ist gleichmäßig auf ihre nicht stornierten Termine verteilt;
 * Jugendtraining (EP3-Benutzer „Jugendtraining“) hat keinen Betrag. Feste Belegungen je Hallenplatz; jede Platzstunde zählt
 * nur einmal (einmalZaehlen), auch wenn das Jugendtraining zugleich gebucht und als feste Belegung hinterlegt ist.
 */
import type { Db } from '../verein.js';
import { JUGEND_KUNDE } from '../dashboard/charts.js';
import { auswerten, einmalZaehlen, minutenVon, plusTage, saison, saisonVon, vollHinweise, vorhersagen, wtIndex, type HbArt, type HbAuswertung, type HbBuchung, type HbPlatz, type HbVorhersage } from './auswertung-regeln.js';
import { freieTage } from '../platz/belegungen.js';

const ART: Record<string, HbArt> = { '1': 'EINZEL', '5': 'EINZEL', '3': 'ABO', '2': 'STORNO', '4': 'ENTFALLEN' };

async function freiNamen(db: Db): Promise<string[]> {
  return (await db`select name, aliase from tco.plaetze where art = 'FREI'`)
    .flatMap((p) => [p.name, ...String(p.aliase ?? '').split(',')].map((x: string) => x.trim().toUpperCase()).filter(Boolean));
}

/** Buchungen der Halle im Zeitraum (EP3 und Portal) samt festen Belegungen als „Training“ */
export async function hallenBuchungen(db: Db, von: string, bis: string): Promise<HbBuchung[]> {
  const frei = await freiNamen(db);
  const halle = await db`select id, name, aliase, gueltig_bis::text as gb from tco.plaetze where art = 'HALLE'`;
  const platzId = new Map<string, number>();
  for (const p of halle) for (const n of [p.name, ...String(p.aliase ?? '').split(',')]) if (String(n ?? '').trim()) platzId.set(String(n).trim().toUpperCase(), p.id);
  const rows = await db`
    select b.datum::text as datum, upper(trim(coalesce(b.platz, ''))) as platz, to_char(b.time_start, 'HH24:MI') as s, to_char(b.time_ende, 'HH24:MI') as e, coalesce(b.kunde, '') as kunde,
           coalesce(b.status, '') as status, upper(coalesce(b.kunde, '')) like ${JUGEND_KUNDE} as jugend, b.gruppe_id is not null as mannschaft,
           -- Abo als Serie: Der Preis gilt einmal für die ganze Serie (halle/daten.ts), steht aber an jedem Termin → auf die Termine verteilen.
           -- Fester Betrag (Rest der Saison): am Termin steht schon der Einzelpreis. Einzelabrechnung: am Termin kann der Serienpreis
           -- stehen → Preisteile, die dafür den Einzelpreis führen.
           case when b.status = '3' and coalesce(ch.status_abw, '') = '1' then coalesce(pt.betrag, 0)
                when b.status = '3' and ch.festpreis is not null then coalesce(nullif(b.preis, 0), ch.festpreis / se.termine, 0)
                when b.status = '3' then coalesce(nullif(b.preis, 0), pt.betrag, 0) / se.termine
                else coalesce(nullif(b.preis, 0), pt.betrag, 0) end::float8 as betrag,
           coalesce((b.erstellt_um at time zone 'Europe/Berlin')::date, b.erstellt)::text as gebucht
      from tco.bookings b
      left join (select bid, datum, sum(betrag) as betrag from tco.halle_preisteile group by bid, datum) pt on pt.bid = b.bid and pt.datum = b.datum
      left join tco.bookings_ch ch on ch.bid = b.bid
      left join (select bid, count(*) as termine from tco.bookings where status = '3' group by bid) se on se.bid = b.bid
     where b.datum between ${von} and ${bis} and b.time_start is not null and b.time_ende is not null
       and not (upper(trim(coalesce(b.platz, ''))) = any(${frei}))`;
  const out: HbBuchung[] = rows.map((r) => {
    const art: HbArt = ART[r.status] === 'STORNO' || ART[r.status] === 'ENTFALLEN' ? ART[r.status] : r.jugend ? 'JUGEND' : ART[r.status] ?? 'EINZEL';
    return {
      datum: r.datum, von: minutenVon(r.s), bis: minutenVon(r.e, true), kunde: String(r.kunde).trim(), art,
      betrag: r.jugend ? 0 : Number(r.betrag) || 0, gebucht: r.gebucht ?? null, mannschaft: !!r.mannschaft,
      platz: platzId.get(r.platz) ?? null, jugend: !!r.jugend,
    };
  }).filter((b) => b.bis > b.von);

  // feste Belegungen (Training, Schnuppertraining, Veranstaltung) auf Hallenplätzen; leere Platzliste = alle Hallenplätze
  if (!halle.length) return out;
  const fest = await db`select id, bezeichnung, quelle, ext_id, plaetze, wochentage, ferien_frei, datum_von::text as dv, datum_bis::text as db,
                               to_char(zeit_von, 'HH24:MI') as von, to_char(zeit_bis, 'HH24:MI') as bis
                          from tco.platzbelegungen where aktiv and art in ('TRAINING', 'SCHNUPPER', 'VERANSTALTUNG') and datum_bis >= ${von} and datum_von <= ${bis}`;
  const ausfall = new Set((await db`select schluessel, platz_id, datum::text as datum from tco.platzbelegung_ausfall where datum between ${von} and ${bis}`)
    .map((a) => `${a.schluessel}|${a.platz_id}|${a.datum}`));
  // trainingsfreie Tage laut Trainingsplan (nur nötig, wenn eine Belegung in den Ferien freigegeben ist)
  const ferien = fest.some((f) => f.ferien_frei) ? await freieTage(db, von, bis) : new Set<string>();
  for (const f of fest) {
    const k = f.quelle === 'EP3' && f.ext_id ? `EP3:${f.ext_id}` : String(f.id);
    const ziel = f.plaetze?.length ? halle.filter((p) => f.plaetze.includes(p.id)) : halle;
    const a = minutenVon(f.von), e = minutenVon(f.bis, true);
    if (!ziel.length || e <= a) continue;
    for (let d = f.dv > von ? f.dv : von; d <= (f.db < bis ? f.db : bis); d = plusTage(d, 1)) {
      if (f.ferien_frei && f.dv !== f.db && ferien.has(d)) continue; // Ferienfreigabe: kein Training, Platz war buchbar
      // einmalige Belegung (von = bis) gilt an ihrem Tag unabhängig von den Wochentagen (#672)
      if (f.dv !== f.db && !String(f.wochentage).includes(String(wtIndex(d) + 1))) continue;
      for (const p of ziel) {
        if ((p.gb && d > p.gb) || ausfall.has(`${k}|${p.id}|${d}`)) continue;
        out.push({ datum: d, von: a, bis: e, kunde: '', art: 'TRAINING', betrag: 0, gebucht: null, platz: p.id, titel: String(f.bezeichnung ?? '').trim() });
      }
    }
  }
  return einmalZaehlen(out);
}

/** Saisons mit Hallenbuchungen (Startjahre, neueste zuerst) – mindestens die laufende */
export async function hallenSaisons(db: Db, heute: string): Promise<number[]> {
  const [r] = await db`select min(datum)::text as von from tco.bookings`;
  const jetzt = saisonVon(heute);
  const erste = r?.von ? Math.max(jetzt - 15, saisonVon(r.von)) : jetzt;
  const out: number[] = [];
  for (let j = jetzt; j >= erste; j--) out.push(j);
  return out;
}

export async function hallenAuswertung(db: Db, o: { start: number; heute: string; namen: boolean }): Promise<HbAuswertung & { saisons: number[]; vorhersage: HbVorhersage | null }> {
  const s = saison(o.start), vs = saison(o.start - 1);
  const plaetze: HbPlatz[] = (await db`select wochentage, to_char(zeit_von, 'HH24:MI') as von, to_char(zeit_bis, 'HH24:MI') as bis, gueltig_bis::text as gb
                                          from tco.plaetze where art = 'HALLE' and aktiv`)
    .map((p) => ({ wochentage: String(p.wochentage), von: minutenVon(p.von), bis: minutenVon(p.bis, true), gueltigBis: p.gb }));
  const vormerkungen = (await db`select v.datum::text as datum, to_char(v.von, 'HH24:MI') as von from tco.platz_vormerkung v join tco.plaetze p on p.id = v.platz_id
                                  where p.art = 'HALLE' and v.datum between ${s.von} and ${s.bis}`).map((v) => ({ datum: v.datum, von: minutenVon(v.von) }));
  const [buchungen, vorsaison, saisons] = [await hallenBuchungen(db, s.von, s.bis), await hallenBuchungen(db, vs.von, vs.bis), await hallenSaisons(db, o.heute)];
  const a = auswerten({ start: o.start, heute: o.heute, buchungen, vorsaison, plaetze, vormerkungen, namen: o.namen });
  // Vorhersage (Stufe 3) nur für eine Saison, die noch läuft oder bevorsteht – mit bis zu drei Vorsaisons
  let vorhersage: HbVorhersage | null = null;
  if (o.heute < s.bis) {
    const frueher = [{ start: o.start - 1, buchungen: vorsaison }];
    for (const j of [o.start - 2, o.start - 3]) { const x = saison(j); frueher.push({ start: j, buchungen: await hallenBuchungen(db, x.von, x.bis) }); }
    vorhersage = vorhersagen({ start: o.start, heute: o.heute, buchungen, frueher });
  }
  return { ...a, saisons, vorhersage };
}

/** Hinweise „meist n Tage vorher voll“ für Platz buchen – je Tag einmal gerechnet (laufende Saison bis heute) */
let hinweisCache: { tag: string; liste: ReturnType<typeof vollHinweise> } | null = null;
export async function platzHinweise(db: Db, heute: string): Promise<ReturnType<typeof vollHinweise>> {
  if (hinweisCache?.tag === heute) return hinweisCache.liste;
  const s = saison(saisonVon(heute));
  const plaetze: HbPlatz[] = (await db`select wochentage, to_char(zeit_von, 'HH24:MI') as von, to_char(zeit_bis, 'HH24:MI') as bis, gueltig_bis::text as gb
                                          from tco.plaetze where art = 'HALLE' and aktiv`)
    .map((p) => ({ wochentage: String(p.wochentage), von: minutenVon(p.von), bis: minutenVon(p.bis, true), gueltigBis: p.gb }));
  // außerhalb der Saison: die zuletzt beendete
  const a = auswerten({ start: s.start, heute, buchungen: await hallenBuchungen(db, s.von, s.bis), vorsaison: [], plaetze, vormerkungen: [], namen: false });
  hinweisCache = { tag: heute, liste: vollHinweise(a) };
  return hinweisCache.liste;
}

/** „Meine Hallensaison“: eigene Stunden, Buchungen und häufigste Zeit der laufenden Saison (nur die eigenen Zahlen) */
export async function meineHallensaison(db: Db, heute: string, ich: { benutzerId: string; kunde: string }) {
  const s = saison(saisonVon(heute));
  const r = await db`select b.datum::text as datum, extract(hour from b.time_start)::int as h,
                            extract(epoch from (b.time_ende - b.time_start))::int / 60 as min
                       from tco.bookings b join tco.plaetze p on upper(p.name) = upper(trim(coalesce(b.platz, ''))) and p.art = 'HALLE'
                      where b.datum between ${s.von} and ${heute} and coalesce(b.status, '') in ('1', '3', '5')
                        and (b.benutzer_id = ${ich.benutzerId} or (${ich.kunde} <> '' and upper(trim(coalesce(b.kunde, ''))) = ${ich.kunde}))`;
  const zeit = new Map<string, number>();
  let min = 0;
  for (const x of r) {
    min += Math.max(0, Number(x.min));
    const k = `${['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'][wtIndex(x.datum)]} ${x.h} Uhr`;
    zeit.set(k, (zeit.get(k) ?? 0) + 1);
  }
  return { saison: s.text, stunden: Math.round((min / 60) * 10) / 10, buchungen: r.length, meist: [...zeit].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null };
}
