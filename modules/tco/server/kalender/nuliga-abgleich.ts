/**
 * Medenspiele aus nuLiga übernehmen (Job „tco.kalender.nuliga“): Heimspiele im Sommer werden als Vereinskalender-Einträge
 * (Art „Mannschaft / Spieltag“) angelegt bzw. nachgeführt und die nötigen Freiplätze als Sperrzeit „Medenspiel <Altersklasse>“
 * in der Platzverwaltung geblockt (feste Belegung, Quelle NULIGA, Schlüssel = Liga + Spiel-Nr.).
 *
 * - Abruf ohne Anmeldung von der öffentlichen Seite „Begegnungen“ (je Sommer-Mannschaft, nur Heimspiele).
 * - Wintertermine werden nicht angefasst (sie werden von Hand gepflegt).
 * - Verlegt: Kalendereintrag und Sperre wandern mit. Zurückgezogen oder nicht mehr im Spielplan: Eintrag abgesagt, Sperre inaktiv.
 * - Von Hand geänderte Plätze einer Sperre bleiben, solange es genug sind und sie nicht anderweitig belegt sind.
 * - Bestehende Buchungen werden nie storniert – Konflikte stehen im Laufprotokoll.
 */
import type { Db } from '../verein.js';
import { belegungLesen, plaetzeLesen } from '../platz/logik.js';
import { gruppenLesen } from './logik.js';
import { gruppeZurLiga } from './spielplan.js';
import {
  NULIGA_BASIS, NULIGA_CLUB, bedarf, begegnungSchluessel, begegnungenLesen, deDatum, eigeneAnlage, imSommer, mannschaftenLesen, medenTexte,
  plaetzeZuordnen, platzText, sperrEnde, suchzeitraum, type NuBegegnung, type NuMannschaft,
} from './nuliga-spielplan.js';

export const QUELLE_NULIGA = 'NULIGA';

async function holen(init?: { method?: string; body?: URLSearchParams; headers?: Record<string, string> }): Promise<string> {
  const res = await fetch(`${NULIGA_BASIS}?club=${NULIGA_CLUB}`, {
    ...init, headers: { 'User-Agent': 'TC-Oberthal-Vereinsportal', ...(init?.headers ?? {}) }, signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`nuLiga antwortet mit HTTP ${res.status}.`);
  const charset = /charset=([\w-]+)/i.exec(res.headers.get('content-type') ?? '')?.[1]?.toLowerCase() ?? 'utf-8';
  const buf = new Uint8Array(await res.arrayBuffer());
  return new TextDecoder(/8859|latin|1252/.test(charset) ? 'windows-1252' : 'utf-8').decode(buf);
}

export interface NuligaStand { mannschaften: NuMannschaft[]; spiele: { m: NuMannschaft; b: NuBegegnung }[]; vollstaendig: boolean; fehler: string[] }

/** Sommer-Mannschaften und ihre Heimspiele im Zeitraum abrufen (je Mannschaft eine Anfrage, kurze Pause dazwischen) */
export async function nuligaAbrufen(von: string, bis: string, log: (t: string) => void = () => {}): Promise<NuligaStand> {
  const mannschaften = mannschaftenLesen(await holen()).filter((m) => /^sommer/i.test(m.saison));
  const spiele: NuligaStand['spiele'] = [];
  const fehler: string[] = [];
  for (const m of mannschaften) {
    const body = new URLSearchParams({
      club: NULIGA_CLUB, searchType: '1', searchTimeRangeFrom: deDatum(von), searchTimeRangeTo: deDatum(bis), selectedTeamId: m.id,
      onlyHomeMeetings: 'true', searchMeetings: 'Suchen',
    });
    try {
      const html = await holen({ method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
      const bs = begegnungenLesen(html);
      for (const b of bs) spiele.push({ m, b });
      log(`${m.saison}: ${m.name} (${m.groesse}er) – ${bs.length} Heimspiel(e)`);
    } catch (e) {
      fehler.push(`${m.name}: ${(e as Error).message}`);
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  return { mannschaften, spiele, vollstaendig: !fehler.length, fehler };
}

const isoWt = (iso: string) => String(((new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7) + 1);
const minuten = (hhmm: string) => (hhmm === '24:00' ? 1440 : Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5)));

export interface AbgleichErgebnis {
  neu: number; geaendert: number; unveraendert: number; abgesagt: number; gesperrt: number; ohneSperre: number; warnungen: string[]; protokoll: string[];
}

/** Begegnungen in Kalender und Platzverwaltung übernehmen */
export async function medenspieleAbgleichen(tx: Db, stand: NuligaStand, heute: string, wer: string): Promise<AbgleichErgebnis> {
  const r: AbgleichErgebnis = { neu: 0, geaendert: 0, unveraendert: 0, abgesagt: 0, gesperrt: 0, ohneSperre: 0, warnungen: [], protokoll: [] };
  const alle = await plaetzeLesen(tx, true);
  const frei = alle.filter((p) => p.art === 'FREI');
  const gruppen = (await gruppenLesen(tx)).filter((g) => g.aktiv);
  const gesehen = new Set<string>();
  const spiele = [...stand.spiele].sort((a, b) => `${a.b.datum}${a.b.uhrzeit}`.localeCompare(`${b.b.datum}${b.b.uhrzeit}`));

  for (const { m, b } of spiele) {
    if (b.datum < heute || !imSommer(b.datum)) continue;           // Winter und Vergangenes: nicht anfassen
    const key = begegnungSchluessel(b);
    if (gesehen.has(key)) continue;
    gesehen.add(key);
    const tag = `${deDatum(b.datum)}${b.uhrzeit ? ` ${b.uhrzeit}` : ''} ${m.altersklasse}`;
    const [block] = await tx`select id, plaetze, aktiv, datum_von::text as datum, to_char(zeit_von, 'HH24:MI') as von from tco.platzbelegungen
                              where quelle = ${QUELLE_NULIGA} and ext_id = ${key}`;
    let [ev] = await tx`select id, abgesagt from tco.kal_events where nuliga_id = ${key}`;

    if (b.entfaellt) {
      if (ev && !ev.abgesagt) { await tx`update tco.kal_events set abgesagt = true where id = ${ev.id}`; r.abgesagt++; r.protokoll.push(`${tag}: in nuLiga zurückgezogen – Eintrag abgesagt`); }
      if (block?.aktiv) await tx`update tco.platzbelegungen set aktiv = false where id = ${block.id}`;
      continue;
    }

    // Sperre: nur auf der eigenen Anlage und mit Uhrzeit
    const n = bedarf(m.groesse);
    let sperre: { von: string; bis: string } | null = null;
    let zuordnung: number[] = [];
    if (eigeneAnlage(b) && b.uhrzeit && frei.length) {
      sperre = { von: b.uhrzeit, bis: sperrEnde(b.uhrzeit, n.stunden) };
      const belegt = (await belegungLesen(tx, frei, b.datum, b.datum))
        .filter((x) => !x.reserviert && x.datum === b.datum)
        .map((x) => ({ platzId: x.platzId, von: x.von, bis: x.bis, eigen: !!block && x.fest?.id === block.id }));
      const bisher = block && block.datum === b.datum && block.von === b.uhrzeit ? (block.plaetze ?? []).map(Number) : [];
      const z = plaetzeZuordnen(frei, n.plaetze, sperre.von, sperre.bis, belegt, bisher);
      zuordnung = z.plaetze;
      if (z.konflikt.length) r.warnungen.push(`${tag}: ${z.konflikt.join(', ')} ist zur Sperrzeit bereits belegt (Buchung oder andere Belegung) – bitte klären.`);
      if (z.fehlen) r.warnungen.push(`${tag}: ${n.plaetze} Plätze nötig, nur ${zuordnung.length} vorhanden.`);
      const werte = {
        bezeichnung: '', art: 'SPERRE', plaetze: zuordnung, wochentage: isoWt(b.datum), datum_von: b.datum, datum_bis: b.datum,
        zeit_von: sperre.von, zeit_bis: sperre.bis === '24:00' ? '00:00' : sperre.bis, hinweis: '', aktiv: true, quelle: QUELLE_NULIGA, ext_id: key,
      };
      const t = medenTexte(b, m, platzText(zuordnung, frei), sperre);
      werte.bezeichnung = t.bezeichnung;
      werte.hinweis = t.hinweis;
      if (block) await tx`update tco.platzbelegungen set ${tx(werte as never)} where id = ${block.id}`;
      else await tx`insert into tco.platzbelegungen ${tx(werte as never)}`;
      r.gesperrt++;
    } else {
      r.ohneSperre++;
      if (block?.aktiv) await tx`update tco.platzbelegungen set aktiv = false where id = ${block.id}`;
      if (eigeneAnlage(b) && !b.uhrzeit) r.warnungen.push(`${tag}: keine Uhrzeit in nuLiga – Plätze nicht gesperrt.`);
    }

    // Kalendereintrag
    const t = medenTexte(b, m, sperre ? platzText(zuordnung, frei) : '', sperre);
    const zeit = b.uhrzeit ?? '00:00';
    const ende = b.uhrzeit ? minuten(sperrEnde(b.uhrzeit, n.stunden)) - minuten(b.uhrzeit) : 0;
    if (!ev) {
      // bisher von Hand angelegt (Massenanlage aus dem Spielplan): gleicher Beginn, Art Mannschaft, gleiche Spiel-Nr. → übernehmen
      [ev] = await tx`select id, abgesagt from tco.kal_events
                       where nuliga_id is null and kategorie = 'MANNSCHAFT' and beginn = (${b.datum}::date + ${zeit}::time) at time zone 'Europe/Berlin'
                         and coalesce(beschreibung, '') ~ ${`Spiel-Nr\\.? ${b.nr}\\y`} limit 1`;
      if (ev) await tx`update tco.kal_events set nuliga_id = ${key} where id = ${ev.id}`;
    }
    const werte = (s: Db) => s`
      titel = ${t.titel}, ort = ${t.ort}, beschreibung = ${t.beschreibung}, ganztags = ${!b.uhrzeit}, abgesagt = false,
      beginn = (${b.datum}::date + ${zeit}::time) at time zone 'Europe/Berlin',
      ende = case when ${ende}::int > 0 then ((${b.datum}::date + ${zeit}::time) at time zone 'Europe/Berlin') + make_interval(mins => ${ende}::int) end`;
    if (ev) {
      const [alt] = await tx`select titel, ort, beschreibung, beginn, abgesagt from tco.kal_events where id = ${ev.id}`;
      await tx`update tco.kal_events set ${werte(tx)} where id = ${ev.id}`;
      const [neu] = await tx`select titel, ort, beschreibung, beginn, abgesagt from tco.kal_events where id = ${ev.id}`;
      if (JSON.stringify(alt) === JSON.stringify(neu)) r.unveraendert++;
      else { r.geaendert++; r.protokoll.push(`${tag}: aktualisiert${t.ort ? ` (${t.ort})` : ''}`); }
    } else {
      const gruppe = gruppeZurLiga(m.name, gruppen) ?? gruppeZurLiga(m.altersklasse, gruppen);
      await tx`insert into tco.kal_events (titel, ort, beschreibung, kategorie, beginn, ende, ganztags, anmeldung, gruppen, erstellt_von, nuliga_id)
               values (${t.titel}, ${t.ort}, ${t.beschreibung}, 'MANNSCHAFT', (${b.datum}::date + ${zeit}::time) at time zone 'Europe/Berlin',
                       case when ${ende}::int > 0 then ((${b.datum}::date + ${zeit}::time) at time zone 'Europe/Berlin') + make_interval(mins => ${ende}::int) end,
                       ${!b.uhrzeit}, true, ${gruppe ? [gruppe.id] : []}::int[], ${wer}, ${key})`;
      r.neu++;
      r.protokoll.push(`${tag}: angelegt${t.ort ? ` (${t.ort})` : ''}`);
    }
  }

  // nicht mehr im Spielplan (nur wenn alle Mannschaften gelesen wurden): künftige Einträge absagen, Sperren lösen
  if (stand.vollstaendig) {
    const weg = await tx`select id, ext_id from tco.platzbelegungen where quelle = ${QUELLE_NULIGA} and aktiv and datum_von >= ${heute}
                          and not (ext_id = any(${[...gesehen]}::text[]))`;
    for (const w of weg) await tx`update tco.platzbelegungen set aktiv = false where id = ${w.id}`;
    const ev = await tx`update tco.kal_events set abgesagt = true
                         where nuliga_id is not null and not abgesagt and beginn >= ${heute}::date and not (nuliga_id = any(${[...gesehen]}::text[]))
                         returning titel`;
    for (const e of ev) { r.abgesagt++; r.protokoll.push(`${e.titel}: nicht mehr im nuLiga-Spielplan – abgesagt`); }
  }
  return r;
}

/** Job: abrufen und übernehmen; Text fürs Laufprotokoll */
export async function nuligaLauf(
  heute: string, wer: string, imTx: <T>(fn: (tx: Db) => Promise<T>) => Promise<T>, log: (t: string, stufe?: 'info' | 'warnung') => void,
): Promise<string> {
  const z = suchzeitraum(heute);
  const stand = await nuligaAbrufen(z.von, z.bis, (t) => log(t));
  if (!stand.mannschaften.length) throw new Error('In nuLiga wurden keine Sommer-Mannschaften des TC Oberthal gefunden (Seite geändert?).');
  for (const f of stand.fehler) log(`Abruf fehlgeschlagen – ${f}`, 'warnung');
  const r = await imTx((tx) => medenspieleAbgleichen(tx, stand, heute, wer));
  for (const p of r.protokoll) log(p);
  for (const w of r.warnungen) log(w, 'warnung');
  const sommer = stand.spiele.filter((s) => imSommer(s.b.datum) && s.b.datum >= heute).length;
  return `${sommer} Sommer-Heimspiel(e) in nuLiga: ${r.neu} neu, ${r.geaendert} geändert, ${r.unveraendert} unverändert, ${r.abgesagt} abgesagt; `
    + `${r.gesperrt} mit Platzsperre${r.ohneSperre ? `, ${r.ohneSperre} ohne` : ''}${r.warnungen.length ? ` – ${r.warnungen.length} Hinweis(e) im Protokoll` : ''}.`;
}
